/**
 * QUICKWIN-10 — local SQLite store for AI system registrations (built-in `node:sqlite`).
 *
 * Deliberately separate from the assessment-history store: its own database file and table, and
 * no knowledge of risk, approval or evidence. Narrow interface: register / list / status / close.
 *
 * Guarantees (single local database file):
 *   - register() runs its checks and the insert inside one IMMEDIATE transaction with
 *     synchronous=FULL; on any storage error it throws and nothing is reported as saved.
 *   - system_id, name_key and submission_key are UNIQUE. A generated id that collides is
 *     regenerated (bounded retries); a reused submission key returns the original record when the
 *     details match (idempotent replay) and is refused when they differ.
 *   - All SQL is parameterized. Rows that fail the record contract on read are skipped and counted,
 *     never "repaired" into invented records.
 * Not guaranteed: tamper-evidence, immutability, retention or audit status.
 */
import { DatabaseSync } from 'node:sqlite';
import { AI_SYSTEM_TYPES, LIFECYCLE_STAGES, isRegisteredSystemRecord } from '../contracts/systemRegistrationContract.mjs';

export class RegistryStoreError extends Error {
  /** @param {'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED'} code */
  constructor(code) { super(`AI system registry store: ${code}`); this.code = code; }
}

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const SCHEMA = `
CREATE TABLE IF NOT EXISTS registered_ai_systems (
  seq                    INTEGER PRIMARY KEY AUTOINCREMENT,
  system_id              TEXT    NOT NULL UNIQUE,
  schema_version         INTEGER NOT NULL,
  name                   TEXT    NOT NULL,
  name_key               TEXT    NOT NULL UNIQUE,
  purpose                TEXT    NOT NULL,
  owner                  TEXT    NOT NULL,
  system_type            TEXT    NOT NULL CHECK (system_type IN (${list(AI_SYSTEM_TYPES)})),
  domain                 TEXT    NOT NULL,
  lifecycle_stage        TEXT    NOT NULL CHECK (lifecycle_stage IN (${list(LIFECYCLE_STAGES)})),
  description            TEXT,
  registered_at          TEXT    NOT NULL,
  source                 TEXT    NOT NULL,
  registered_by          TEXT    CHECK (registered_by IS NULL),
  actor_verification     TEXT    NOT NULL,
  submission_key         TEXT    UNIQUE,
  submission_fingerprint TEXT
) STRICT;
`;
const COLUMNS = 'system_id, schema_version, name, purpose, owner, system_type, domain, lifecycle_stage, description, registered_at, source, registered_by, actor_verification, submission_fingerprint';
const MAX_ID_ATTEMPTS = 5;

/** @param {Record<string, unknown>} row */
function toRecord(row) {
  return {
    schemaVersion: row.schema_version,
    id: row.system_id,
    name: row.name,
    purpose: row.purpose,
    owner: row.owner,
    systemType: row.system_type,
    domain: row.domain,
    lifecycleStage: row.lifecycle_stage,
    description: row.description,
    registeredAt: row.registered_at,
    source: row.source,
    registeredBy: row.registered_by,
    actorVerification: row.actor_verification,
  };
}

/** @param {unknown} e @param {string} column */
const uniqueViolation = (e, column) => e instanceof Error && /UNIQUE constraint failed/i.test(e.message) && e.message.includes(`registered_ai_systems.${column}`);

/**
 * @param {{ filePath: string, capacity: number }} options
 */
export function createSqliteSystemRegistryStore({ filePath, capacity }) {
  /** @type {DatabaseSync | null} */
  let db = null;
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let stmt = {};
  let available = false;

  try {
    db = new DatabaseSync(filePath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 2000;');
    db.exec(SCHEMA);
    stmt = {
      insert: db.prepare(`INSERT INTO registered_ai_systems (system_id, schema_version, name, name_key, purpose, owner, system_type, domain, lifecycle_stage, description, registered_at, source, registered_by, actor_verification, submission_key, submission_fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`),
      byId: db.prepare(`SELECT ${COLUMNS} FROM registered_ai_systems WHERE system_id = ?`),
      bySubmission: db.prepare(`SELECT ${COLUMNS} FROM registered_ai_systems WHERE submission_key = ?`),
      nameTaken: db.prepare('SELECT 1 AS present FROM registered_ai_systems WHERE name_key = ?'),
      count: db.prepare('SELECT COUNT(*) AS n FROM registered_ai_systems'),
      all: db.prepare(`SELECT ${COLUMNS} FROM registered_ai_systems ORDER BY seq DESC LIMIT ?`),
    };
    available = true;
  } catch {
    available = false;
    try { db?.close(); } catch { /* never opened */ }
    db = null;
  }

  const rollback = () => { try { db?.exec('ROLLBACK'); } catch { /* no open transaction */ } };

  return {
    status() {
      if (!available) return { available: false, recordCount: 0 };
      try { return { available: true, recordCount: Number(/** @type {any} */ (stmt.count.get()).n) }; } catch { return { available: false, recordCount: 0 }; }
    },

    /**
     * Durably register one system.
     * @param {{ buildRecord: () => Record<string, any>, nameKey: string, submissionKey: string | null, fingerprint: string }} input
     *   buildRecord is called once per attempt so a colliding generated id is replaced.
     * @returns {{ outcome: 'created' | 'replayed', record: Record<string, any> } | { outcome: 'duplicate-name' | 'submission-conflict' | 'capacity' }}
     */
    register({ buildRecord, nameKey, submissionKey, fingerprint }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        const record = buildRecord();
        if (!isRegisteredSystemRecord(record)) throw new RegistryStoreError('INVALID_RECORD');
        try {
          db.exec('BEGIN IMMEDIATE');
        } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          if (submissionKey) {
            const prior = /** @type {Record<string, unknown> | undefined} */ (stmt.bySubmission.get(submissionKey));
            if (prior) {
              rollback();
              if (prior.submission_fingerprint !== fingerprint) return { outcome: 'submission-conflict' };
              const replay = toRecord(prior);
              if (!isRegisteredSystemRecord(replay)) throw new RegistryStoreError('WRITE_FAILED');
              return { outcome: 'replayed', record: replay };
            }
          }
          if (stmt.nameTaken.get(nameKey)) { rollback(); return { outcome: 'duplicate-name' }; }
          if (Number(/** @type {any} */ (stmt.count.get()).n) >= capacity) { rollback(); return { outcome: 'capacity' }; }
          stmt.insert.run(record.id, record.schemaVersion, record.name, nameKey, record.purpose, record.owner, record.systemType, record.domain, record.lifecycleStage, record.description, record.registeredAt, record.source, record.actorVerification, submissionKey, fingerprint);
          const row = stmt.byId.get(record.id);
          db.exec('COMMIT');
          const stored = row ? toRecord(row) : null;
          if (!isRegisteredSystemRecord(stored)) throw new RegistryStoreError('WRITE_FAILED');
          return { outcome: 'created', record: /** @type {Record<string, any>} */ (stored) };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (uniqueViolation(e, 'system_id')) continue; // generated id collided: try a fresh one
          if (uniqueViolation(e, 'name_key')) return { outcome: 'duplicate-name' };
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /** Newest-first, bounded by capacity. Malformed rows are skipped and counted. */
    list() {
      if (!available) throw new RegistryStoreError('UNAVAILABLE');
      let rows;
      try { rows = stmt.all.all(capacity); } catch { throw new RegistryStoreError('UNAVAILABLE'); }
      const records = [];
      let unreadable = 0;
      for (const row of rows) { const r = toRecord(row); if (isRegisteredSystemRecord(r)) records.push(r); else unreadable++; }
      return { records, unreadableRecords: unreadable };
    },

    close() {
      if (db) { try { db.close(); } catch { /* already closed */ } db = null; }
      available = false;
    },
  };
}
