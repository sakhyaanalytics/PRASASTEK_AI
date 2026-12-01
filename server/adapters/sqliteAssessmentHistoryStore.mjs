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
import {
  DECLARED_LEGAL_VALUES, DECLARED_CONTROL_VALUES, SERVER_AUTHORIZATION_STATUS, FACT_PROVENANCE, isRegisteredAssessmentRecord,
} from '../contracts/registeredAssessmentContract.mjs';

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

// QUICKWIN-12: the declared inputs, engine gate explanation and assessed-system snapshot of an
// assessment of a locally registered system. Same database file (no second assessment database);
// one row per assessment_events row, written in the same transaction. The authorization fact is
// constrained to UNKNOWN: no authorization record exists for registered systems.
const vals = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const REGISTERED_SCHEMA = `
CREATE TABLE IF NOT EXISTS registered_system_assessments (
  seq                    INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id               TEXT    NOT NULL UNIQUE REFERENCES assessment_events(event_id),
  ai_system_id           TEXT    NOT NULL,
  legal_applicability    TEXT    NOT NULL CHECK (legal_applicability IN (${vals(DECLARED_LEGAL_VALUES)})),
  control_status         TEXT    NOT NULL CHECK (control_status IN (${vals(DECLARED_CONTROL_VALUES)})),
  authorization_status   TEXT    NOT NULL CHECK (authorization_status = '${SERVER_AUTHORIZATION_STATUS}'),
  legal_gate             TEXT    NOT NULL,
  control_gate           TEXT    NOT NULL,
  authorization_gate     TEXT    NOT NULL,
  basis                  TEXT    NOT NULL,
  system_name            TEXT    NOT NULL,
  system_type            TEXT    NOT NULL,
  system_owner           TEXT    NOT NULL,
  system_domain          TEXT    NOT NULL,
  system_lifecycle_stage TEXT    NOT NULL,
  system_revision        INTEGER NOT NULL CHECK (system_revision >= 1),
  submission_key         TEXT    NOT NULL UNIQUE,
  submission_fingerprint TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS registered_system_assessments_by_system ON registered_system_assessments (ai_system_id, seq);
`;
const REGISTERED_COLUMNS = `e.sequence, e.event_id, e.ai_system_id, e.decision, e.policy_version, e.recorded_at, e.source, e.actor_verification,
  r.legal_applicability, r.control_status, r.authorization_status, r.legal_gate, r.control_gate, r.authorization_gate, r.basis,
  r.system_name, r.system_type, r.system_owner, r.system_domain, r.system_lifecycle_stage, r.system_revision, r.submission_fingerprint`;

/** @param {Record<string, unknown>} row */
function toRegisteredRecord(row) {
  return {
    eventId: row.event_id,
    sequence: row.sequence,
    aiSystemId: row.ai_system_id,
    decision: row.decision,
    policyVersion: row.policy_version,
    recordedAt: row.recorded_at,
    source: row.source,
    actorVerification: row.actor_verification,
    legalGate: row.legal_gate,
    controlGate: row.control_gate,
    authorizationGate: row.authorization_gate,
    facts: { legalApplicability: row.legal_applicability, controlStatus: row.control_status, authorizationStatus: row.authorization_status },
    factProvenance: { ...FACT_PROVENANCE },
    basis: row.basis,
    assessedSystem: { name: row.system_name, systemType: row.system_type, owner: row.system_owner, domain: row.system_domain, lifecycleStage: row.system_lifecycle_stage, revision: row.system_revision },
  };
}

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
    db.exec(REGISTERED_SCHEMA);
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
      regInsert: db.prepare(`INSERT INTO registered_system_assessments (event_id, ai_system_id, legal_applicability, control_status, authorization_status, legal_gate, control_gate, authorization_gate, basis,
        system_name, system_type, system_owner, system_domain, system_lifecycle_stage, system_revision, submission_key, submission_fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      regByEvent: db.prepare(`SELECT ${REGISTERED_COLUMNS} FROM registered_system_assessments r JOIN assessment_events e ON e.event_id = r.event_id WHERE r.event_id = ?`),
      regBySubmission: db.prepare(`SELECT ${REGISTERED_COLUMNS} FROM registered_system_assessments r JOIN assessment_events e ON e.event_id = r.event_id WHERE r.submission_key = ?`),
      regPage: db.prepare(`SELECT ${REGISTERED_COLUMNS} FROM registered_system_assessments r JOIN assessment_events e ON e.event_id = r.event_id
        WHERE r.ai_system_id = ? ORDER BY e.sequence DESC LIMIT ?`),
      regCount: db.prepare('SELECT COUNT(*) AS n FROM registered_system_assessments WHERE ai_system_id = ?'),
      regLatest: db.prepare(`SELECT ${REGISTERED_COLUMNS}, c.n AS assessment_count FROM registered_system_assessments r
        JOIN assessment_events e ON e.event_id = r.event_id
        JOIN (SELECT r2.ai_system_id AS sid, MAX(e2.sequence) AS latest, COUNT(*) AS n FROM registered_system_assessments r2 JOIN assessment_events e2 ON e2.event_id = r2.event_id GROUP BY r2.ai_system_id) c
          ON c.sid = r.ai_system_id AND c.latest = e.sequence
        ORDER BY e.sequence DESC LIMIT ?`),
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

    /**
     * QUICKWIN-12: the stored assessment for a submission key, with its request fingerprint, or null.
     * @param {string} submissionKey
     * @returns {{ record: Record<string, any>, fingerprint: string } | null}
     */
    findRegisteredSubmission(submissionKey) {
      if (!available) throw new HistoryStoreError('UNAVAILABLE');
      let row;
      try { row = /** @type {Record<string, unknown> | undefined} */ (stmt.regBySubmission.get(submissionKey)); } catch { throw new HistoryStoreError('UNAVAILABLE'); }
      if (!row) return null;
      const record = toRegisteredRecord(row);
      if (!isRegisteredAssessmentRecord(record)) throw new HistoryStoreError('UNAVAILABLE');
      return { record, fingerprint: String(row.submission_fingerprint) };
    },

    /**
     * QUICKWIN-14: one stored assessment of a registered system by its event id, or null. Read-only.
     * @param {string} eventId
     * @returns {Record<string, any> | null}
     */
    findRegistered(eventId) {
      if (!available) throw new HistoryStoreError('UNAVAILABLE');
      let row;
      try { row = /** @type {Record<string, unknown> | undefined} */ (stmt.regByEvent.get(eventId)); } catch { throw new HistoryStoreError('UNAVAILABLE'); }
      if (!row) return null;
      const record = toRegisteredRecord(row);
      if (!isRegisteredAssessmentRecord(record)) throw new HistoryStoreError('UNAVAILABLE');
      return /** @type {Record<string, any>} */ (record);
    },

    /** QUICKWIN-12: number of recorded assessments of one registered system. @param {string} systemId */
    countRegistered(systemId) {
      if (!available) throw new HistoryStoreError('UNAVAILABLE');
      try { return Number(/** @type {any} */ (stmt.regCount.get(systemId)).n); } catch { throw new HistoryStoreError('UNAVAILABLE'); }
    },

    /**
     * QUICKWIN-12: durably insert one assessment of a registered system — the structured history
     * event (unchanged record contract) and its declared inputs — in ONE IMMEDIATE transaction.
     * Any failure rolls both back and throws; nothing is reported as stored.
     * @param {Omit<AssessmentEventRecord, 'sequence'>} event
     * @param {{ facts: { legalApplicability: string, controlStatus: string, authorizationStatus: string },
     *   gates: { legalGate: string, controlGate: string, authorizationGate: string }, basis: string,
     *   assessedSystem: { name: string, systemType: string, owner: string, domain: string, lifecycleStage: string, revision: number },
     *   submissionKey: string, fingerprint: string }} detail
     * @returns {Record<string, any>} the stored, contract-checked assessment record
     */
    appendRegisteredAssessment(event, detail) {
      if (!available || !db) throw new HistoryStoreError('UNAVAILABLE');
      const conn = db;
      if (!isAssessmentEventRecord({ ...event, sequence: 1 })) throw new HistoryStoreError('INVALID_RECORD');
      const a = detail.assessedSystem;
      const candidate = toRegisteredRecord({
        sequence: 1, event_id: event.eventId, ai_system_id: event.aiSystemId, decision: event.decision, policy_version: event.policyVersion,
        recorded_at: event.recordedAt, source: event.source, actor_verification: event.actorVerification,
        legal_applicability: detail.facts.legalApplicability, control_status: detail.facts.controlStatus, authorization_status: detail.facts.authorizationStatus,
        legal_gate: detail.gates.legalGate, control_gate: detail.gates.controlGate, authorization_gate: detail.gates.authorizationGate, basis: detail.basis,
        system_name: a.name, system_type: a.systemType, system_owner: a.owner, system_domain: a.domain, system_lifecycle_stage: a.lifecycleStage, system_revision: a.revision,
      });
      if (!isRegisteredAssessmentRecord(candidate)) throw new HistoryStoreError('INVALID_RECORD');
      const rollback = () => { try { conn.exec('ROLLBACK'); } catch { /* no open transaction */ } };
      try { conn.exec('BEGIN IMMEDIATE'); } catch { throw new HistoryStoreError('WRITE_FAILED'); }
      try {
        stmt.insert.run(event.eventId, event.schemaVersion, event.eventType, event.aiSystemId, event.decision, event.policyVersion, event.recordedAt, event.source, event.actorVerification);
        stmt.regInsert.run(event.eventId, event.aiSystemId, detail.facts.legalApplicability, detail.facts.controlStatus, detail.facts.authorizationStatus,
          detail.gates.legalGate, detail.gates.controlGate, detail.gates.authorizationGate, detail.basis,
          a.name, a.systemType, a.owner, a.domain, a.lifecycleStage, a.revision, detail.submissionKey, detail.fingerprint);
        const row = stmt.regByEvent.get(event.eventId);
        const stored = row ? toRegisteredRecord(row) : null;
        const base = stmt.byId.get(event.eventId);
        if (!isRegisteredAssessmentRecord(stored) || !base || !isAssessmentEventRecord(toRecord(base))) throw new HistoryStoreError('WRITE_FAILED');
        conn.exec('COMMIT');
        return /** @type {Record<string, any>} */ (stored);
      } catch {
        rollback();
        throw new HistoryStoreError('WRITE_FAILED');
      }
    },

    /**
     * QUICKWIN-12: bounded newest-first assessments of one registered system. Malformed rows are
     * skipped and counted, never repaired.
     * @param {{ systemId: string, limit: number }} q
     */
    listRegistered({ systemId, limit }) {
      if (!available) throw new HistoryStoreError('UNAVAILABLE');
      let rows, total;
      try { rows = stmt.regPage.all(systemId, limit); total = Number(/** @type {any} */ (stmt.regCount.get(systemId)).n); } catch { throw new HistoryStoreError('UNAVAILABLE'); }
      const records = [];
      let unreadable = 0;
      for (const row of rows) { const r = toRegisteredRecord(row); if (isRegisteredAssessmentRecord(r) && r.aiSystemId === systemId) records.push(r); else unreadable++; }
      return { records, total, unreadableRecords: unreadable };
    },

    /**
     * QUICKWIN-12: latest recorded assessment and assessment count per registered system that has
     * at least one (bounded). Derived only from stored rows.
     * @param {number} max
     * @returns {Array<{ systemId: string, count: number, latest: Record<string, any> }>}
     */
    latestRegistered(max) {
      if (!available) throw new HistoryStoreError('UNAVAILABLE');
      let rows;
      try { rows = stmt.regLatest.all(max); } catch { throw new HistoryStoreError('UNAVAILABLE'); }
      const out = [];
      for (const row of rows) {
        const latest = toRegisteredRecord(row);
        if (isRegisteredAssessmentRecord(latest)) out.push({ systemId: String(latest.aiSystemId), count: Number(row.assessment_count), latest });
      }
      return out;
    },

    close() {
      if (db) { try { db.close(); } catch { /* already closed */ } db = null; }
      available = false;
    },
  };
}
