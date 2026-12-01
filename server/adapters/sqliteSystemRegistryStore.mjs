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
import { AI_SYSTEM_TYPES, LIFECYCLE_STAGES, CHANGE_TYPES, isRegisteredSystemRecord, isChangeRecord } from '../contracts/systemRegistrationContract.mjs';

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
// QUICKWIN-11: change history in the same database file. `revision` (added to existing QUICKWIN-10
// databases by an additive migration, default 1) is the optimistic-concurrency token; every
// accepted change increments it in the same transaction that inserts the change row.
const CHANGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS registered_ai_system_changes (
  seq                    INTEGER PRIMARY KEY AUTOINCREMENT,
  change_id              TEXT    NOT NULL UNIQUE,
  system_id              TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  change_type            TEXT    NOT NULL CHECK (change_type IN (${list(CHANGE_TYPES)})),
  previous_value         TEXT    NOT NULL,
  new_value              TEXT    NOT NULL,
  reason                 TEXT    NOT NULL,
  changed_at             TEXT    NOT NULL,
  resulting_revision     INTEGER NOT NULL CHECK (resulting_revision >= 2),
  changed_by             TEXT    CHECK (changed_by IS NULL),
  actor_verification     TEXT    NOT NULL,
  submission_key         TEXT    NOT NULL UNIQUE,
  submission_fingerprint TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS registered_ai_system_changes_by_system ON registered_ai_system_changes (system_id, seq);
`;
const COLUMNS = 'system_id, schema_version, name, purpose, owner, system_type, domain, lifecycle_stage, description, registered_at, source, registered_by, actor_verification, submission_fingerprint';
const CHANGE_COLUMNS = 'change_id, system_id, change_type, previous_value, new_value, reason, changed_at, resulting_revision, changed_by, actor_verification, submission_fingerprint';
const MAX_ID_ATTEMPTS = 5;

/** @param {Record<string, unknown>} row */
function toChange(row) {
  return {
    changeId: row.change_id,
    systemId: row.system_id,
    changeType: row.change_type,
    previousValue: row.previous_value,
    newValue: row.new_value,
    reason: row.reason,
    changedAt: row.changed_at,
    resultingRevision: row.resulting_revision,
    changedBy: row.changed_by,
    actorVerification: row.actor_verification,
  };
}

/** Additive migration for QUICKWIN-10 databases: add `revision` when absent. @param {DatabaseSync} db */
function migrate(db) {
  const cols = /** @type {Array<{ name: string }>} */ (/** @type {unknown} */ (db.prepare('PRAGMA table_info(registered_ai_systems)').all()));
  if (!cols.some((c) => c.name === 'revision')) db.exec('ALTER TABLE registered_ai_systems ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1)');
  db.exec(CHANGE_SCHEMA);
}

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
    db.exec('BEGIN IMMEDIATE');
    try { migrate(db); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch { /* none open */ } throw e; }
    stmt = {
      systemForChange: db.prepare(`SELECT ${COLUMNS}, revision FROM registered_ai_systems WHERE system_id = ?`),
      // Separate fixed statements per field: no column name is ever derived from input.
      setOwner: db.prepare('UPDATE registered_ai_systems SET owner = ?, revision = revision + 1 WHERE system_id = ? AND revision = ?'),
      setStage: db.prepare('UPDATE registered_ai_systems SET lifecycle_stage = ?, revision = revision + 1 WHERE system_id = ? AND revision = ?'),
      insertChange: db.prepare(`INSERT INTO registered_ai_system_changes (change_id, system_id, change_type, previous_value, new_value, reason, changed_at, resulting_revision, changed_by, actor_verification, submission_key, submission_fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`),
      changeBySubmission: db.prepare(`SELECT ${CHANGE_COLUMNS} FROM registered_ai_system_changes WHERE submission_key = ?`),
      changeById: db.prepare(`SELECT ${CHANGE_COLUMNS} FROM registered_ai_system_changes WHERE change_id = ?`),
      changeCount: db.prepare('SELECT COUNT(*) AS n FROM registered_ai_system_changes WHERE system_id = ?'),
      changesFor: db.prepare(`SELECT ${CHANGE_COLUMNS} FROM registered_ai_system_changes WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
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

    /**
     * QUICKWIN-11: apply one ownership or lifecycle change and record it, atomically. Inside one
     * IMMEDIATE transaction: replay check (submission key), existence, optimistic revision check,
     * per-system history bound, the caller's decision against the *stored* current record, a
     * revision-guarded UPDATE of exactly one field, and the change-row INSERT. Any storage error
     * rolls everything back and throws; nothing is reported as saved.
     * @param {{
     *   systemId: string, changeType: 'OWNERSHIP' | 'LIFECYCLE', expectedRevision: number,
     *   submissionKey: string, fingerprint: string, historyCapacity: number,
     *   decide: (current: Record<string, any>) => { outcome: 'no-change' | 'invalid-transition' } | { previousValue: string, newValue: string },
     *   buildChange: (input: { previousValue: string, newValue: string, resultingRevision: number }) => Record<string, any>,
     * }} input
     * @returns {{ outcome: 'applied' | 'replayed', record: Record<string, any>, change: Record<string, any>, revision: number }
     *   | { outcome: 'not-found' | 'stale' | 'submission-conflict' | 'no-change' | 'invalid-transition' | 'capacity' }}
     */
    applyChange({ systemId, changeType, expectedRevision, submissionKey, fingerprint, historyCapacity, decide, buildChange }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      const current = () => {
        const row = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
        if (!row) return null;
        const record = toRecord(row);
        if (!isRegisteredSystemRecord(record) || !Number.isSafeInteger(row.revision)) throw new RegistryStoreError('WRITE_FAILED');
        return { record, revision: Number(row.revision) };
      };
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          const prior = /** @type {Record<string, unknown> | undefined} */ (stmt.changeBySubmission.get(submissionKey));
          if (prior) {
            if (prior.submission_fingerprint !== fingerprint) { rollback(); return { outcome: 'submission-conflict' }; }
            const change = toChange(prior);
            const now = current();
            rollback();
            if (!now || !isChangeRecord(change)) throw new RegistryStoreError('WRITE_FAILED');
            return { outcome: 'replayed', record: now.record, change, revision: now.revision };
          }
          const before = current();
          if (!before) { rollback(); return { outcome: 'not-found' }; }
          if (before.revision !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
          if (Number(/** @type {any} */ (stmt.changeCount.get(systemId)).n) >= historyCapacity) { rollback(); return { outcome: 'capacity' }; }
          const decision = decide(before.record);
          if ('outcome' in decision) { rollback(); return { outcome: decision.outcome }; }
          const resultingRevision = before.revision + 1;
          const change = buildChange({ previousValue: decision.previousValue, newValue: decision.newValue, resultingRevision });
          if (!isChangeRecord(change) || change.systemId !== systemId || change.changeType !== changeType) throw new RegistryStoreError('INVALID_RECORD');
          const update = changeType === 'OWNERSHIP' ? stmt.setOwner : stmt.setStage;
          const res = update.run(change.newValue, systemId, expectedRevision);
          if (Number(res.changes) !== 1) throw new RegistryStoreError('WRITE_FAILED');
          stmt.insertChange.run(change.changeId, systemId, changeType, change.previousValue, change.newValue, change.reason, change.changedAt, resultingRevision, change.actorVerification, submissionKey, fingerprint);
          const after = current();
          const storedRow = stmt.changeById.get(change.changeId);
          const stored = storedRow ? toChange(storedRow) : null;
          if (!after || after.revision !== resultingRevision || !isChangeRecord(stored)) throw new RegistryStoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'applied', record: after.record, change: /** @type {Record<string, any>} */ (stored), revision: after.revision };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (e instanceof Error && /UNIQUE constraint failed: registered_ai_system_changes\.change_id/i.test(e.message)) continue; // generated id collided
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /**
     * QUICKWIN-11: bounded, newest-first change history of one registered system, plus its current
     * revision. Malformed rows are skipped and counted, never repaired.
     * @param {{ systemId: string, limit: number }} q
     * @returns {{ found: false } | { found: true, record: Record<string, any>, revision: number, records: Record<string, any>[], total: number, unreadableRecords: number }}
     */
    listChanges({ systemId, limit }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          const row = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!row) return { found: false };
          const record = toRecord(row);
          if (!isRegisteredSystemRecord(record)) throw new RegistryStoreError('UNAVAILABLE');
          const rows = stmt.changesFor.all(systemId, limit);
          const total = Number(/** @type {any} */ (stmt.changeCount.get(systemId)).n);
          const records = [];
          let unreadable = 0;
          for (const r of rows) { const c = toChange(r); if (isChangeRecord(c) && c.systemId === systemId) records.push(c); else unreadable++; }
          return { found: true, record, revision: Number(row.revision), records, total, unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    close() {
      if (db) { try { db.close(); } catch { /* already closed */ } db = null; }
      available = false;
    },
  };
}
