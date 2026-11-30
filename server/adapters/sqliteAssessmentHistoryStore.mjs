/**
 * QUICKWIN-07 — Persistent Local Governance History store (local SQLite file via built-in `node:sqlite`).
 *
 * Runtime note: on the declared engine floor / CI runtime (Node 22.12.0) `node:sqlite` requires the
 * `--experimental-sqlite` flag, so every script that starts the API passes it (the flag is accepted
 * as a no-op on later Node versions). No third-party package is added.
 *
 * Narrow interface (append / list / status / close), unchanged from the earlier file adapter, so the
 * application and HTTP layers do not know which storage engine is used.
 *
 * Guarantees (single local database file):
 *   - append() validates the record, then inserts it in one statement with synchronous=FULL; on any
 *     error it throws and nothing is reported as stored, so callers never report a false success.
 *   - eventId is UNIQUE (schema constraint); `sequence` is an AUTOINCREMENT key that defines
 *     newest-first order and is never reused.
 *   - All SQL is parameterized. Rows that fail the record contract on read are skipped and counted,
 *     never "repaired" into invented records.
 * Not guaranteed: tamper-evidence, immutability, retention or audit status.
 */
import { DatabaseSync } from 'node:sqlite';
import { isAssessmentEventRecord, ASSESSMENT_DECISIONS } from '../contracts/assessmentHistoryContract.mjs';

export class HistoryStoreError extends Error {
  /** @param {'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED'} code */
  constructor(code) { super(`Assessment history store: ${code}`); this.code = code; }
}

const decisionList = ASSESSMENT_DECISIONS.map((d) => `'${d}'`).join(',');
const SCHEMA = `
CREATE TABLE IF NOT EXISTS assessment_events (
  sequence           INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id           TEXT    NOT NULL UNIQUE,
  schema_version     INTEGER NOT NULL,
  event_type         TEXT    NOT NULL,
  ai_system_id       TEXT    NOT NULL,
  decision           TEXT    NOT NULL CHECK (decision IN (${decisionList})),
  policy_version     TEXT    NOT NULL,
  recorded_at        TEXT    NOT NULL,
  source             TEXT    NOT NULL,
  actor_subject      TEXT    CHECK (actor_subject IS NULL),
  actor_verification TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS assessment_events_system ON assessment_events (ai_system_id, sequence);
`;

const COLUMNS = 'sequence, event_id, schema_version, event_type, ai_system_id, decision, policy_version, recorded_at, source, actor_subject, actor_verification';

/** @param {Record<string, unknown>} row */
function toRecord(row) {
  return {
    schemaVersion: row.schema_version,
    eventId: row.event_id,
    sequence: row.sequence,
    eventType: row.event_type,
    aiSystemId: row.ai_system_id,
    decision: row.decision,
    policyVersion: row.policy_version,
    recordedAt: row.recorded_at,
    source: row.source,
    actorSubject: row.actor_subject,
    actorVerification: row.actor_verification,
  };
}

/**
 * @param {{ filePath: string }} options
 */
export function createSqliteAssessmentHistoryStore({ filePath }) {
  /** @typedef {import('../contracts/apiContracts.d.ts').AssessmentEventRecord} AssessmentEventRecord */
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
      insert: db.prepare(`INSERT INTO assessment_events (event_id, schema_version, event_type, ai_system_id, decision, policy_version, recorded_at, source, actor_subject, actor_verification)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`),
      byId: db.prepare(`SELECT ${COLUMNS} FROM assessment_events WHERE event_id = ?`),
      exists: db.prepare('SELECT 1 AS present FROM assessment_events WHERE event_id = ?'),
      page: db.prepare(`SELECT ${COLUMNS} FROM assessment_events
        WHERE (?1 IS NULL OR ai_system_id = ?1) AND (?2 IS NULL OR sequence < ?2)
        ORDER BY sequence DESC LIMIT ?3`),
      count: db.prepare('SELECT COUNT(*) AS n FROM assessment_events WHERE (?1 IS NULL OR ai_system_id = ?1)'),
      all: db.prepare(`SELECT ${COLUMNS} FROM assessment_events`),
    };
    available = true;
  } catch {
    available = false;
    try { db?.close(); } catch { /* never opened */ }
    db = null;
  }

  /** Rows present in the table that do not satisfy the record contract (e.g. edited outside the API). */
  function countUnreadable() {
    let bad = 0;
    for (const row of stmt.all.all()) if (!isAssessmentEventRecord(toRecord(row))) bad++;
    return bad;
  }

  return {
    status() {
      if (!available) return { available: false, recordCount: 0, unreadableRecords: 0 };
      try {
        const total = Number(/** @type {any} */ (stmt.count.get(null)).n);
        const unreadableRecords = countUnreadable();
        return { available: true, recordCount: total - unreadableRecords, unreadableRecords };
      } catch {
        return { available: false, recordCount: 0, unreadableRecords: 0 };
      }
    },

    /**
     * Durably insert one record; the database assigns `sequence`. Returns the stored record.
     * @param {Omit<AssessmentEventRecord, 'sequence'>} input
     * @returns {AssessmentEventRecord}
     */
    append(input) {
      if (!available || !db) throw new HistoryStoreError('UNAVAILABLE');
      // Validate the exact key set and values with a placeholder sequence before touching storage.
      if (!isAssessmentEventRecord({ ...input, sequence: 1 })) throw new HistoryStoreError('INVALID_RECORD');
      try { if (stmt.exists.get(input.eventId)) throw new HistoryStoreError('INVALID_RECORD'); } catch (e) {
        if (e instanceof HistoryStoreError) throw e;
        throw new HistoryStoreError('WRITE_FAILED');
      }
      let row;
      try {
        stmt.insert.run(input.eventId, input.schemaVersion, input.eventType, input.aiSystemId, input.decision, input.policyVersion, input.recordedAt, input.source, input.actorVerification);
        row = stmt.byId.get(input.eventId);
      } catch {
        throw new HistoryStoreError('WRITE_FAILED');
      }
      const record = row ? toRecord(row) : null;
      if (!isAssessmentEventRecord(record)) throw new HistoryStoreError('WRITE_FAILED');
      return record;
    },

    /**
     * Newest-first page. `before` is an exclusive sequence cursor; `nextBefore` continues the page.
     * @param {{ systemId?: string | null, limit: number, before?: number | null }} query
     */
    list({ systemId = null, limit, before = null }) {
      if (!available) throw new HistoryStoreError('UNAVAILABLE');
      let rows, total;
      try {
        // Fetch one extra row to know whether another page exists.
        rows = stmt.page.all(systemId, before, limit + 1);
        total = Number(/** @type {any} */ (stmt.count.get(systemId)).n);
      } catch {
        throw new HistoryStoreError('UNAVAILABLE');
      }
      const more = rows.length > limit;
      const window = rows.slice(0, limit);
      const records = /** @type {AssessmentEventRecord[]} */ (window.map(toRecord).filter(isAssessmentEventRecord));
      const lastSeq = window.length ? Number(window[window.length - 1].sequence) : null;
      return { records, total, nextBefore: more ? lastSeq : null };
    },

    close() {
      if (db) { try { db.close(); } catch { /* already closed */ } db = null; }
      available = false;
    },
  };
}
