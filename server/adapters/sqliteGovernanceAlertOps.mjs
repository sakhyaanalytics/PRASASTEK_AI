/**
 * QUICKWIN-16 — governance alert persistence inside the AI system REGISTRY SQLite database.
 *
 * Tables (additive migration): versioned monitoring rule definitions, evaluation runs, alert records
 * (one per correlation key — UNIQUE, so a condition can never have two alert records) and alert history
 * events. Alerts have real foreign keys to registered systems, rule versions and the evaluation run that
 * last changed them.
 *
 * Guarantees:
 *   - an evaluation reads every registered system, its registry context (mappings, evidence, latest
 *     recorded integrity results) and its open governance review INSIDE one IMMEDIATE transaction, lets
 *     the caller decide, and writes the run summary, alert changes and history events in that same
 *     transaction; any failure rolls everything back and nothing is reported as saved;
 *   - every alert UPDATE is guarded by the alert revision read in that transaction;
 *   - acknowledgment is one IMMEDIATE transaction with a UNIQUE submission key (idempotent replay);
 *   - triggers refuse UPDATE/DELETE of history events and rule definitions and DELETE of alerts and
 *     runs (defence in depth against application bugs — not tamper-proofing).
 * The latest risk assessment lives in a separate database and is supplied by the caller.
 */
import {
  ALERT_SEVERITIES, RULE_CATEGORIES, SOURCE_TYPES, CONDITION_STATES, ACK_STATES, EVALUATION_RESULTS, ALERT_EVENT_TYPES, ALERT_STATUSES, RUN_TRIGGERS, RUN_OUTCOMES,
  MONITORING_RULES, RULESET_VERSION, SEVERITY_RANK, ALERTS_MAX, isAlertRecord, isAlertEventRecord, isRunRecord, alertStatus,
} from '../contracts/governanceAlertContract.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');

const ALERT_TRIGGERS = `
CREATE TRIGGER IF NOT EXISTS governance_monitoring_rules_no_update BEFORE UPDATE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS governance_monitoring_runs_no_delete BEFORE DELETE ON governance_monitoring_runs BEGIN SELECT RAISE(ABORT, 'evaluation runs are retained'); END;
CREATE TRIGGER IF NOT EXISTS governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
CREATE TRIGGER IF NOT EXISTS governance_alert_events_no_update BEFORE UPDATE ON governance_alert_events BEGIN SELECT RAISE(ABORT, 'alert history is retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS governance_alert_events_no_delete BEFORE DELETE ON governance_alert_events BEGIN SELECT RAISE(ABORT, 'alert history is retained unchanged'); END;
`;

export const GOVERNANCE_ALERT_SCHEMA = `
CREATE TABLE IF NOT EXISTS governance_monitoring_rules (
  rule_id              TEXT    NOT NULL,
  rule_version         INTEGER NOT NULL CHECK (rule_version >= 1),
  ruleset_version      TEXT    NOT NULL,
  definition           TEXT    NOT NULL,
  PRIMARY KEY (rule_id, rule_version)
) STRICT;
CREATE TABLE IF NOT EXISTS governance_monitoring_runs (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id               TEXT    NOT NULL UNIQUE,
  ruleset_version      TEXT    NOT NULL,
  trigger_kind         TEXT    NOT NULL CHECK (trigger_kind IN (${list(RUN_TRIGGERS)})),
  started_at           TEXT    NOT NULL,
  completed_at         TEXT    NOT NULL,
  outcome              TEXT    NOT NULL CHECK (outcome IN (${list(RUN_OUTCOMES)})),
  systems_evaluated    INTEGER NOT NULL CHECK (systems_evaluated >= 0),
  records_evaluated    INTEGER NOT NULL CHECK (records_evaluated >= 0),
  rule_results         TEXT    NOT NULL,
  new_alerts           INTEGER NOT NULL CHECK (new_alerts >= 0),
  recurred_alerts      INTEGER NOT NULL CHECK (recurred_alerts >= 0),
  source_changes       INTEGER NOT NULL CHECK (source_changes >= 0),
  existing_active      INTEGER NOT NULL CHECK (existing_active >= 0),
  cleared_alerts       INTEGER NOT NULL CHECK (cleared_alerts >= 0),
  unavailable_alerts   INTEGER NOT NULL CHECK (unavailable_alerts >= 0),
  errors               TEXT    NOT NULL,
  changed              INTEGER NOT NULL CHECK (changed IN (0, 1)),
  repeat_count         INTEGER NOT NULL CHECK (repeat_count >= 1),
  last_repeated_at     TEXT,
  CHECK ((repeat_count = 1) = (last_repeated_at IS NULL))
) STRICT;
${alertsTableSql('governance_alerts')}
CREATE INDEX IF NOT EXISTS governance_alerts_by_system ON governance_alerts (system_id, seq);
CREATE TABLE IF NOT EXISTS governance_alert_events (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id             TEXT    NOT NULL UNIQUE,
  alert_id             TEXT    NOT NULL REFERENCES governance_alerts(alert_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(ALERT_EVENT_TYPES)})),
  previous_status      TEXT    CHECK (previous_status IS NULL OR previous_status IN (${list(ALERT_STATUSES)})),
  new_status           TEXT    NOT NULL CHECK (new_status IN (${list(ALERT_STATUSES)})),
  source_revision      TEXT,
  evaluation_id        TEXT    REFERENCES governance_monitoring_runs(run_id),
  note                 TEXT,
  recorded_at          TEXT    NOT NULL,
  resulting_revision   INTEGER NOT NULL CHECK (resulting_revision >= 1),
  recorded_by          TEXT    CHECK (recorded_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  submission_key       TEXT    UNIQUE,
  submission_fingerprint TEXT,
  CHECK ((event_type = 'ACKNOWLEDGED') = (submission_key IS NOT NULL) AND (submission_key IS NULL) = (submission_fingerprint IS NULL)),
  CHECK ((event_type = 'ACKNOWLEDGED') = (evaluation_id IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS governance_alert_events_by_alert ON governance_alert_events (alert_id, seq);
${ALERT_TRIGGERS}
`;

/**
 * DDL of the alerts table. QUICKWIN-17 extends the category / source-type CHECK lists (MODEL_DRIFT,
 * DRIFT_EVALUATION); databases created by QUICKWIN-16 are rebuilt row-for-row by rebuildAlertTableIfNeeded().
 * @param {string} name
 */
function alertsTableSql(name) {
  return `CREATE TABLE IF NOT EXISTS ${name} (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id             TEXT    NOT NULL UNIQUE,
  correlation_key      TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  rule_id              TEXT    NOT NULL,
  rule_version         INTEGER NOT NULL,
  severity             TEXT    NOT NULL CHECK (severity IN (${list(ALERT_SEVERITIES)})),
  category             TEXT    NOT NULL CHECK (category IN (${list(RULE_CATEGORIES)})),
  source_type          TEXT    NOT NULL CHECK (source_type IN (${list(SOURCE_TYPES)})),
  source_record_id     TEXT    NOT NULL,
  source_revision      TEXT    NOT NULL,
  title                TEXT    NOT NULL,
  description          TEXT    NOT NULL,
  context              TEXT    NOT NULL,
  condition_state      TEXT    NOT NULL CHECK (condition_state IN (${list(CONDITION_STATES)})),
  acknowledgment       TEXT    NOT NULL CHECK (acknowledgment IN (${list(ACK_STATES)})),
  acknowledged_at      TEXT,
  acknowledgment_note  TEXT,
  acknowledged_by      TEXT    CHECK (acknowledged_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  evaluation_result    TEXT    NOT NULL CHECK (evaluation_result IN (${list(EVALUATION_RESULTS)})),
  first_detected_at    TEXT    NOT NULL,
  occurrence           INTEGER NOT NULL CHECK (occurrence >= 1),
  occurrence_detected_at TEXT  NOT NULL,
  last_evaluated_at    TEXT    NOT NULL,
  last_evaluation_id   TEXT    NOT NULL REFERENCES governance_monitoring_runs(run_id),
  cleared_at           TEXT,
  clear_reason         TEXT,
  updated_at           TEXT    NOT NULL,
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  FOREIGN KEY (rule_id, rule_version) REFERENCES governance_monitoring_rules(rule_id, rule_version),
  CHECK ((acknowledgment = 'ACKNOWLEDGED') = (acknowledged_at IS NOT NULL) AND (acknowledged_at IS NULL) = (acknowledgment_note IS NULL)),
  CHECK ((condition_state = 'CLEARED') = (cleared_at IS NOT NULL) AND (cleared_at IS NULL) = (clear_reason IS NULL)),
  CHECK (condition_state <> 'CLEARED' OR evaluation_result = 'CONDITION_ABSENT')
) STRICT;`;
}

const ALERT_COLUMN_LIST = 'alert_id, correlation_key, system_id, rule_id, rule_version, severity, category, source_type, source_record_id, source_revision, title, description, context, condition_state, acknowledgment, acknowledged_at, acknowledgment_note, acknowledged_by, actor_verification, evaluation_result, first_detected_at, occurrence, occurrence_detected_at, last_evaluated_at, last_evaluation_id, cleared_at, clear_reason, updated_at, revision';

/**
 * QUICKWIN-17 migration (reused by QUICKWIN-18 for MODEL_PERFORMANCE / MODEL_FAIRNESS / PERFORMANCE_EVALUATION):
 * a governance_alerts table created by an earlier build has CHECK lists without the newer categories / source
 * types, and SQLite cannot alter a CHECK in place. The table is
 * rebuilt with SQLite's documented procedure (foreign keys off, copy every row with its seq, drop, rename,
 * recreate index and trigger, foreign_key_check, verify row count and content) in ONE transaction. Every alert
 * row, id, revision and sequence is preserved; alert history rows are not touched. Any failure rolls back and
 * leaves the original table unchanged; the connection's prior foreign-key setting is restored either way. Must
 * be called OUTSIDE any transaction.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{ rebuilt: boolean, rows: number }}
 */
export function rebuildAlertTableIfNeeded(db) {
  const row = /** @type {{ sql?: string } | undefined} */ (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'governance_alerts'").get());
  const sql = String(row?.sql ?? '');
  if (!sql || (RULE_CATEGORIES.every((c) => sql.includes(`'${c}'`)) && SOURCE_TYPES.every((t) => sql.includes(`'${t}'`)))) return { rebuilt: false, rows: 0 };
  const digest = (/** @type {string} */ table) => JSON.stringify(db.prepare(`SELECT seq, ${ALERT_COLUMN_LIST} FROM ${table} ORDER BY seq`).all());
  // QUICKWIN-18: remember the connection's foreign-key setting and restore exactly that afterwards.
  const priorForeignKeys = Number(/** @type {any} */ (db.prepare('PRAGMA foreign_keys').get())?.foreign_keys) === 1;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      const before = digest('governance_alerts');
      const count = Number(/** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM governance_alerts').get()).n);
      // QUICKWIN-18: also verify, inside the transaction, that no named index / trigger of the table is lost and
      // the AUTOINCREMENT counter never moves backwards (a lower counter could re-issue an earlier seq).
      const objects = () => /** @type {any[]} */ (db.prepare("SELECT type || ':' || name AS k FROM sqlite_master WHERE tbl_name = 'governance_alerts' AND type IN ('index', 'trigger') AND sql IS NOT NULL").all()).map((r) => String(r.k)).sort();
      const sequence = () => { const r = /** @type {any} */ (db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'governance_alerts'").get()); return r ? Number(r.seq) : null; };
      const objectsBefore = objects(), sequenceBefore = sequence();
      db.exec('DROP TABLE IF EXISTS governance_alerts_qw17_rebuild');
      db.exec(alertsTableSql('governance_alerts_qw17_rebuild'));
      db.exec(`INSERT INTO governance_alerts_qw17_rebuild (seq, ${ALERT_COLUMN_LIST}) SELECT seq, ${ALERT_COLUMN_LIST} FROM governance_alerts ORDER BY seq`);
      db.exec('DROP TABLE governance_alerts');
      db.exec('ALTER TABLE governance_alerts_qw17_rebuild RENAME TO governance_alerts');
      db.exec('CREATE INDEX IF NOT EXISTS governance_alerts_by_system ON governance_alerts (system_id, seq)');
      db.exec(ALERT_TRIGGERS);
      if (sequenceBefore !== null && (sequence() ?? -1) < sequenceBefore) {
        if (sequence() === null) db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('governance_alerts', ?)").run(sequenceBefore);
        else db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'governance_alerts'").run(sequenceBefore);
      }
      if (digest('governance_alerts') !== before) throw new Error('alert rows changed during rebuild');
      if (sequenceBefore !== null && sequence() !== sequenceBefore) throw new Error('alert sequence changed during rebuild');
      const objectsAfter = objects();
      if (!objectsBefore.every((k) => objectsAfter.includes(k))) throw new Error(`index or trigger lost during rebuild: ${objectsBefore.filter((k) => !objectsAfter.includes(k)).join(', ')}`);
      if (db.prepare('PRAGMA foreign_key_check').all().length > 0) throw new Error('foreign key check failed after rebuild');
      db.exec('COMMIT');
      return { rebuilt: true, rows: count };
    } catch (e) { try { db.exec('ROLLBACK'); } catch { /* none open */ } throw e; }
  } finally { db.exec(`PRAGMA foreign_keys = ${priorForeignKeys ? 'ON' : 'OFF'}`); }
}

/** Seed the versioned rule definitions (existing versions are never rewritten). @param {import('node:sqlite').DatabaseSync} db */
export function seedMonitoringRules(db) {
  const ins = db.prepare('INSERT INTO governance_monitoring_rules (rule_id, rule_version, ruleset_version, definition) VALUES (?, ?, ?, ?) ON CONFLICT(rule_id, rule_version) DO NOTHING');
  for (const r of MONITORING_RULES) ins.run(r.ruleId, r.version, RULESET_VERSION, JSON.stringify(r));
}

const ALERT_COLUMNS = 'alert_id, correlation_key, system_id, rule_id, rule_version, severity, category, source_type, source_record_id, source_revision, title, description, context, condition_state, acknowledgment, acknowledged_at, acknowledgment_note, acknowledged_by, actor_verification, evaluation_result, first_detected_at, occurrence, occurrence_detected_at, last_evaluated_at, last_evaluation_id, cleared_at, clear_reason, updated_at, revision';
const EVENT_COLUMNS = 'event_id, alert_id, system_id, event_type, previous_status, new_status, source_revision, evaluation_id, note, recorded_at, resulting_revision, recorded_by, actor_verification, submission_fingerprint';
const RUN_COLUMNS = 'run_id, ruleset_version, trigger_kind, started_at, completed_at, outcome, systems_evaluated, records_evaluated, rule_results, new_alerts, recurred_alerts, source_changes, existing_active, cleared_alerts, unavailable_alerts, errors, changed, repeat_count, last_repeated_at';

/** @param {unknown} s */
const json = (s) => { try { return JSON.parse(String(s)); } catch { return null; } };
/** @param {Record<string, unknown>} r */
const toAlert = (r) => ({
  alertId: r.alert_id, systemId: r.system_id, ruleId: r.rule_id, ruleVersion: r.rule_version, severity: r.severity, category: r.category, sourceType: r.source_type,
  sourceRecordId: r.source_record_id, sourceRevision: r.source_revision, title: r.title, description: r.description, context: json(r.context),
  conditionState: r.condition_state, acknowledgment: r.acknowledgment, acknowledgedAt: r.acknowledged_at, acknowledgmentNote: r.acknowledgment_note, acknowledgedBy: r.acknowledged_by,
  actorVerification: r.actor_verification, evaluationResult: r.evaluation_result, firstDetectedAt: r.first_detected_at, occurrence: r.occurrence, occurrenceDetectedAt: r.occurrence_detected_at,
  lastEvaluatedAt: r.last_evaluated_at, lastEvaluationId: r.last_evaluation_id, clearedAt: r.cleared_at, clearReason: r.clear_reason, updatedAt: r.updated_at, revision: r.revision,
});
/** @param {Record<string, unknown>} r */
const toEvent = (r) => ({
  eventId: r.event_id, alertId: r.alert_id, systemId: r.system_id, eventType: r.event_type, previousStatus: r.previous_status, newStatus: r.new_status, sourceRevision: r.source_revision,
  evaluationId: r.evaluation_id, note: r.note, recordedAt: r.recorded_at, resultingRevision: r.resulting_revision, recordedBy: r.recorded_by, actorVerification: r.actor_verification,
});
/** @param {Record<string, unknown>} r */
const toRun = (r) => ({
  runId: r.run_id, rulesetVersion: r.ruleset_version, trigger: r.trigger_kind, startedAt: r.started_at, completedAt: r.completed_at, outcome: r.outcome,
  systemsEvaluated: r.systems_evaluated, recordsEvaluated: r.records_evaluated, ruleResults: json(r.rule_results), newAlerts: r.new_alerts, recurredAlerts: r.recurred_alerts,
  sourceChanges: r.source_changes, existingActive: r.existing_active, clearedAlerts: r.cleared_alerts, unavailableAlerts: r.unavailable_alerts, errors: json(r.errors),
  repeatCount: r.repeat_count, lastRepeatedAt: r.last_repeated_at,
});

/**
 * QUICKWIN-18 hardening of the optional monitoring providers (drift, performance / fairness): the state is
 * available ONLY when the provider exists, does not throw and returns an object whose `results` is an array of
 * objects. Anything else is unavailable, so its rules are skipped and their alerts are never cleared.
 * @param {((systemId: string) => unknown) | undefined} provider @param {string} systemId
 * @returns {{ available: boolean, results: Array<Record<string, any>> }}
 */
export function providerState(provider, systemId) {
  if (typeof provider !== 'function') return { available: false, results: [] };
  let state;
  try { state = provider(systemId); } catch { return { available: false, results: [] }; }
  const results = state !== null && typeof state === 'object' ? /** @type {any} */ (state).results : undefined;
  if (!Array.isArray(results) || !results.every((r) => r !== null && typeof r === 'object' && !Array.isArray(r))) return { available: false, results: [] };
  return { available: true, results };
}
/**
 * QUICKWIN-21: the lineage provider additionally reports the latest COMPLETE AI-BOM snapshot alignment (null when no
 * snapshot exists). Same fail-closed rules: anything malformed is unavailable.
 * @param {((systemId: string) => unknown) | undefined} provider @param {string} systemId
 * @returns {{ available: boolean, results: Array<Record<string, any>>, snapshot: Record<string, any> | null, snapshotUnevaluable?: boolean }}
 */
export function lineageProviderState(provider, systemId) {
  if (typeof provider !== 'function') return { available: false, results: [], snapshot: null };
  let state;
  try { state = provider(systemId); } catch { return { available: false, results: [], snapshot: null }; }
  const base = providerState(() => state, systemId);
  const snapshot = state !== null && typeof state === 'object' ? /** @type {any} */ (state).snapshot : undefined;
  if (!base.available || !(snapshot === null || (typeof snapshot === 'object' && !Array.isArray(snapshot) && Array.isArray(snapshot.diffs)))) return { available: false, results: [], snapshot: null };
  return { available: true, results: base.results, snapshot, snapshotUnevaluable: /** @type {any} */ (state).snapshotUnevaluable === true };
}

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   readRegistryContext: (systemId: string) => any,
 *   reviewStateForMonitoring: (systemId: string) => { total: number, open: any[] },
 *   readDriftState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   readPerformanceState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   readLlmRagState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   readAgentRuntimeState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   readLineageState?: (systemId: string) => { results: Array<Record<string, any>>, snapshot: Record<string, any> | null, snapshotUnevaluable?: boolean },
 *   readThirdPartyState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   readRegulatoryState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   readIncidentState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   readOperatingModelState?: (systemId: string) => { results: Array<Record<string, any>> },
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 * }} deps
 */
export function createGovernanceAlertOps({ getDb, isAvailable, rollback, readRegistryContext, reviewStateForMonitoring, readDriftState, readPerformanceState, readLlmRagState, readAgentRuntimeState, readLineageState, readThirdPartyState, readRegulatoryState, readIncidentState, readOperatingModelState, StoreError }) {
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let s = {};
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (!s.alertById) {
      s = {
        systems: db.prepare('SELECT system_id FROM registered_ai_systems ORDER BY seq ASC LIMIT ?'),
        systemCount: db.prepare('SELECT COUNT(*) AS n FROM registered_ai_systems'),
        systemExists: db.prepare('SELECT 1 AS present FROM registered_ai_systems WHERE system_id = ?'),
        alertsAll: db.prepare(`SELECT ${ALERT_COLUMNS} FROM governance_alerts ORDER BY seq ASC LIMIT ?`),
        alertCount: db.prepare('SELECT COUNT(*) AS n FROM governance_alerts'),
        alertById: db.prepare(`SELECT ${ALERT_COLUMNS} FROM governance_alerts WHERE alert_id = ?`),
        alertInsert: db.prepare(`INSERT INTO governance_alerts (${ALERT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'UNACKNOWLEDGED', NULL, NULL, NULL, 'unverified', 'CONDITION_PRESENT', ?, 1, ?, ?, ?, NULL, NULL, ?, 1)`),
        alertUpdate: db.prepare(`UPDATE governance_alerts SET rule_version = ?, severity = ?, category = ?, source_type = ?, source_record_id = ?, source_revision = ?, title = ?, description = ?, context = ?,
          condition_state = ?, acknowledgment = ?, acknowledged_at = ?, acknowledgment_note = ?, evaluation_result = ?, occurrence = ?, occurrence_detected_at = ?, last_evaluated_at = ?, last_evaluation_id = ?,
          cleared_at = ?, clear_reason = ?, updated_at = ?, revision = ? WHERE alert_id = ? AND revision = ?`),
        alertTouch: db.prepare('UPDATE governance_alerts SET last_evaluated_at = ?, last_evaluation_id = ? WHERE alert_id = ? AND revision = ?'),
        alertAck: db.prepare(`UPDATE governance_alerts SET acknowledgment = 'ACKNOWLEDGED', acknowledged_at = ?, acknowledgment_note = ?, updated_at = ?, revision = revision + 1
          WHERE alert_id = ? AND revision = ? AND condition_state = 'ACTIVE' AND acknowledgment = 'UNACKNOWLEDGED'`),
        eventInsert: db.prepare(`INSERT INTO governance_alert_events (event_id, alert_id, system_id, event_type, previous_status, new_status, source_revision, evaluation_id, note, recorded_at, resulting_revision, recorded_by, actor_verification, submission_key, submission_fingerprint)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified', ?, ?)`),
        eventById: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_alert_events WHERE event_id = ?`),
        eventBySubmission: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_alert_events WHERE submission_key = ?`),
        eventsFor: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_alert_events WHERE alert_id = ? ORDER BY seq DESC LIMIT ?`),
        eventCount: db.prepare('SELECT COUNT(*) AS n FROM governance_alert_events WHERE alert_id = ?'),
        runInsert: db.prepare(`INSERT INTO governance_monitoring_runs (${RUN_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL)`),
        runRepeat: db.prepare('UPDATE governance_monitoring_runs SET repeat_count = repeat_count + 1, last_repeated_at = ? WHERE run_id = ? AND changed = 0'),
        runById: db.prepare(`SELECT ${RUN_COLUMNS} FROM governance_monitoring_runs WHERE run_id = ?`),
        runsRecent: db.prepare(`SELECT ${RUN_COLUMNS} FROM governance_monitoring_runs ORDER BY seq DESC LIMIT ?`),
        runLatestCompleted: db.prepare(`SELECT ${RUN_COLUMNS} FROM governance_monitoring_runs WHERE outcome = 'COMPLETED' ORDER BY seq DESC LIMIT 1`),
        runCount: db.prepare('SELECT COUNT(*) AS n FROM governance_monitoring_runs'),
      };
    }
    return s;
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);
  /** @param {string} id */
  const readAlert = (id) => { const r = /** @type {any} */ (st().alertById.get(id)); if (!r) return null; const a = toAlert(r); if (!isAlertRecord(a)) throw new StoreError('WRITE_FAILED'); return { correlationKey: String(r.correlation_key), alert: /** @type {Record<string, any>} */ (a) }; };
  /** @param {string} id */
  const readEvent = (id) => { const r = /** @type {any} */ (st().eventById.get(id)); const e = r ? toEvent(r) : null; if (!isAlertEventRecord(e)) throw new StoreError('WRITE_FAILED'); return /** @type {Record<string, any>} */ (e); };
  /** @param {string} id */
  const readRun = (id) => { const r = /** @type {any} */ (st().runById.get(id)); const v = r ? toRun(r) : null; if (!isRunRecord(v)) throw new StoreError('WRITE_FAILED'); return /** @type {Record<string, any>} */ (v); };
  /** All readable alerts (bounded) with their correlation keys; malformed rows counted. */
  const allAlerts = () => {
    const out = [];
    let bad = 0;
    for (const r of st().alertsAll.all(ALERTS_MAX)) { const a = toAlert(/** @type {any} */ (r)); if (isAlertRecord(a)) out.push({ correlationKey: String(r.correlation_key), alert: /** @type {Record<string, any>} */ (a) }); else bad++; }
    return { alerts: out, unreadable: bad + Math.max(0, n(st().alertCount.get()) - ALERTS_MAX) };
  };
  /** @param {Record<string, any>} ev @param {string | null} key @param {string | null} fp */
  const insertEvent = (ev, key, fp) => st().eventInsert.run(ev.eventId, ev.alertId, ev.systemId, ev.eventType, ev.previousStatus, ev.newStatus, ev.sourceRevision, ev.evaluationId, ev.note, ev.recordedAt, ev.resultingRevision, key, fp);

  return {
    /**
     * One evaluation: snapshot read, caller decision and all writes in ONE IMMEDIATE transaction.
     * @param {{ systemLimit: number, decide: (x: { systems: Array<{ systemId: string, registry: any, reviews: { available: boolean, total: number, open: any[] }, drift: { available: boolean, results: Array<Record<string, any>> }, performance: { available: boolean, results: Array<Record<string, any>> }, llmRag: { available: boolean, results: Array<Record<string, any>> } }>, existing: Array<{ correlationKey: string, alert: Record<string, any> }>, latestRun: Record<string, any> | null }) =>
     *   ({ outcome: string } | { run: Record<string, any>, coalesceInto: string | null, inserts: Array<{ alert: Record<string, any>, correlationKey: string, event: Record<string, any> }>, updates: Array<{ alertId: string, expectedRevision: number, next: Record<string, any>, event: Record<string, any> | null }> }) }} input
     */
    evaluate({ systemLimit, decide }) {
      const db = ready();
      try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
      try {
        if (n(st().systemCount.get()) > systemLimit) throw new StoreError('UNAVAILABLE');
        const systems = st().systems.all(systemLimit).map((row) => {
          const systemId = String(row.system_id);
          let registry;
          try { registry = readRegistryContext(systemId); } catch { registry = null; }
          /** @type {{ available: boolean, total: number, open: any[] }} */
          let reviews;
          try { reviews = { available: true, ...reviewStateForMonitoring(systemId) }; } catch { reviews = { available: false, total: 0, open: [] }; }
          // QUICKWIN-17: latest VALID stored drift results only (bounded; no dataset is read or re-evaluated here).
          // QUICKWIN-18 hardening: a MISSING provider, a provider that throws or one that returns anything other
          // than { results: [...] } is reported unavailable (never "available with no results"), so it can never
          // clear an existing drift alert.
          const drift = providerState(readDriftState, systemId);
          // QUICKWIN-18: latest VALID stored performance / fairness findings only (same rules).
          const performance = providerState(readPerformanceState, systemId);
          // QUICKWIN-19: latest VALID stored LLM / RAG test-case findings of CURRENT evaluations only (same rules).
          const llmRag = providerState(readLlmRagState, systemId);
          // QUICKWIN-20: stored agentic runtime findings of CURRENT retrospective evaluations only (same rules).
          const agentRuntime = providerState(readAgentRuntimeState, systemId);
          // QUICKWIN-21: declared lineage relationship conditions and AI-BOM snapshot alignment (same rules).
          const aiLineage = lineageProviderState(readLineageState, systemId);
          // QUICKWIN-22: declared supplier dependencies, latest assessment revisions and concentration (same rules).
          const thirdPartyRisk = providerState(readThirdPartyState, systemId);
          // QUICKWIN-23: recorded applicability / crosswalk state; fail-closed like every other provider.
          const regulatoryCrosswalk = providerState(readRegulatoryState, systemId);
          // QUICKWIN-24: recorded incident / action / reporting-review state of incidents whose primary system this is.
          const incidentManagement = providerState(readIncidentState, systemId);
          // QUICKWIN-25: operating-model records scoped to this system (assignments, schedules, actions, escalations); fail-closed.
          const operatingModel = providerState(readOperatingModelState, systemId);
          return { systemId, registry, reviews, drift, performance, llmRag, agentRuntime, aiLineage, thirdPartyRisk, regulatoryCrosswalk, incidentManagement, operatingModel };
        });
        const { alerts, unreadable } = allAlerts();
        if (unreadable) throw new StoreError('UNAVAILABLE');
        const latestRow = /** @type {any} */ (st().runsRecent.get(1));
        const latestRun = latestRow ? { ...toRun(latestRow), changed: Number(latestRow.changed) === 1 } : null;
        const plan = decide({ systems, existing: alerts, latestRun });
        if ('outcome' in plan) { rollback(); return plan; }
        const { run, coalesceInto, inserts, updates } = plan;
        const runId = coalesceInto ?? run.runId;
        if (coalesceInto) {
          if (inserts.length || updates.some((u) => u.event) || Number(st().runRepeat.run(run.completedAt, coalesceInto).changes) !== 1) throw new StoreError('INVALID_RECORD');
        } else {
          const changed = inserts.length > 0 || updates.some((u) => u.event !== null);
          if (!isRunRecord({ ...run, repeatCount: 1, lastRepeatedAt: null })) throw new StoreError('INVALID_RECORD');
          st().runInsert.run(run.runId, run.rulesetVersion, run.trigger, run.startedAt, run.completedAt, run.outcome, run.systemsEvaluated, run.recordsEvaluated, JSON.stringify(run.ruleResults),
            run.newAlerts, run.recurredAlerts, run.sourceChanges, run.existingActive, run.clearedAlerts, run.unavailableAlerts, JSON.stringify(run.errors), changed ? 1 : 0);
        }
        for (const { alert: a, correlationKey, event } of inserts) {
          if (!isAlertRecord(a) || !isAlertEventRecord(event) || a.lastEvaluationId !== runId || event.alertId !== a.alertId || event.eventType !== 'DETECTED' || event.evaluationId !== runId) throw new StoreError('INVALID_RECORD');
          st().alertInsert.run(a.alertId, correlationKey, a.systemId, a.ruleId, a.ruleVersion, a.severity, a.category, a.sourceType, a.sourceRecordId, a.sourceRevision, a.title, a.description, JSON.stringify(a.context),
            a.firstDetectedAt, a.occurrenceDetectedAt, a.lastEvaluatedAt, a.lastEvaluationId, a.updatedAt);
          insertEvent(event, null, null);
        }
        const byId = new Map(alerts.map((x) => [x.alert.alertId, x.alert]));
        for (const u of updates) {
          const prev = byId.get(u.alertId);
          const a = u.next;
          if (!prev || !isAlertRecord(a) || a.alertId !== prev.alertId || a.systemId !== prev.systemId || a.ruleId !== prev.ruleId || a.firstDetectedAt !== prev.firstDetectedAt) throw new StoreError('INVALID_RECORD');
          if (!u.event) {
            if (a.revision !== prev.revision || a.lastEvaluationId !== runId) throw new StoreError('INVALID_RECORD');
            if (Number(st().alertTouch.run(a.lastEvaluatedAt, a.lastEvaluationId, a.alertId, u.expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
            continue;
          }
          if (a.revision !== prev.revision + 1 || !isAlertEventRecord(u.event) || u.event.alertId !== a.alertId || u.event.resultingRevision !== a.revision || u.event.evaluationId !== runId || u.event.eventType === 'ACKNOWLEDGED') throw new StoreError('INVALID_RECORD');
          const res = st().alertUpdate.run(a.ruleVersion, a.severity, a.category, a.sourceType, a.sourceRecordId, a.sourceRevision, a.title, a.description, JSON.stringify(a.context),
            a.conditionState, a.acknowledgment, a.acknowledgedAt, a.acknowledgmentNote, a.evaluationResult, a.occurrence, a.occurrenceDetectedAt, a.lastEvaluatedAt, a.lastEvaluationId,
            a.clearedAt, a.clearReason, a.updatedAt, a.revision, a.alertId, u.expectedRevision);
          if (Number(res.changes) !== 1) throw new StoreError('WRITE_FAILED');
          insertEvent(u.event, null, null);
        }
        const stored = readRun(runId);
        db.exec('COMMIT');
        return { outcome: /** @type {const} */ ('applied'), run: stored, coalesced: coalesceInto !== null };
      } catch (e) {
        rollback();
        if (e instanceof StoreError) throw e;
        throw new StoreError('WRITE_FAILED');
      }
    },

    /**
     * Record a run that failed before any alert could be evaluated (best effort; may itself fail).
     * @param {Record<string, any>} run
     */
    recordFailedRun(run) {
      const db = ready();
      try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
      try {
        if (!isRunRecord({ ...run, repeatCount: 1, lastRepeatedAt: null }) || run.outcome !== 'FAILED') throw new StoreError('INVALID_RECORD');
        st().runInsert.run(run.runId, run.rulesetVersion, run.trigger, run.startedAt, run.completedAt, 'FAILED', 0, 0, JSON.stringify(run.ruleResults), 0, 0, 0, 0, 0, 0, JSON.stringify(run.errors), 0);
        const stored = readRun(run.runId);
        db.exec('COMMIT');
        return stored;
      } catch (e) { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); }
    },

    /** All readable alerts, sorted for display (active first, then severity, newest change first). */
    listAlerts() {
      ready();
      const { alerts, unreadable } = allAlerts();
      const order = (/** @type {any} */ a) => [a.conditionState === 'ACTIVE' ? 0 : 1, SEVERITY_RANK[/** @type {'INFO'} */ (a.severity)]];
      const sorted = alerts.map((x) => x.alert).sort((x, y) => { const a = order(x), b = order(y); return a[0] - b[0] || a[1] - b[1] || String(y.updatedAt).localeCompare(String(x.updatedAt)); });
      return { alerts: sorted, unreadableRecords: unreadable };
    },

    /** @param {{ alertId: string, eventLimit: number }} q */
    alertDetail({ alertId, eventLimit }) {
      const db = ready();
      try {
        db.exec('BEGIN');
        try {
          const found = readAlert(alertId);
          if (!found) return { found: /** @type {const} */ (false) };
          const events = [];
          let bad = 0;
          for (const r of st().eventsFor.all(alertId, eventLimit)) { const e = toEvent(/** @type {any} */ (r)); if (isAlertEventRecord(e) && e.alertId === alertId) events.push(e); else bad++; }
          return { found: /** @type {const} */ (true), alert: found.alert, events, totalEvents: n(st().eventCount.get(alertId)), unreadableRecords: bad };
        } finally { rollback(); }
      } catch { throw new StoreError('UNAVAILABLE'); }
    },

    /**
     * Acknowledge the current occurrence of an ACTIVE alert. Never changes the condition state.
     * @param {{ alertId: string, expectedRevision: number, submissionKey: string, fingerprint: string, historyCapacity: number, build: (alert: Record<string, any>) => { at: string, note: string, eventId: string } }} input
     */
    acknowledge({ alertId, expectedRevision, submissionKey, fingerprint, historyCapacity, build }) {
      const db = ready();
      try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
      try {
        const prior = /** @type {any} */ (st().eventBySubmission.get(submissionKey));
        if (prior) {
          if (prior.submission_fingerprint !== fingerprint || prior.alert_id !== alertId) { rollback(); return { outcome: 'submission-conflict' }; }
          const event = readEvent(String(prior.event_id));
          const cur = readAlert(alertId);
          if (!cur) throw new StoreError('WRITE_FAILED');
          rollback();
          return { outcome: 'replayed', alert: cur.alert, event };
        }
        const cur = readAlert(alertId);
        if (!cur) { rollback(); return { outcome: 'not-found' }; }
        const a = cur.alert;
        if (a.conditionState !== 'ACTIVE') { rollback(); return { outcome: 'cleared' }; }
        if (a.acknowledgment === 'ACKNOWLEDGED') { rollback(); return { outcome: 'already-acknowledged' }; }
        if (a.revision !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
        if (n(st().eventCount.get(alertId)) >= historyCapacity) { rollback(); return { outcome: 'capacity' }; }
        const { at, note, eventId } = build(a);
        if (Number(st().alertAck.run(at, note, at, alertId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
        const ev = { eventId, alertId, systemId: a.systemId, eventType: 'ACKNOWLEDGED', previousStatus: alertStatus(/** @type {any} */ (a)), newStatus: 'ACKNOWLEDGED', sourceRevision: a.sourceRevision,
          evaluationId: null, note, recordedAt: at, resultingRevision: a.revision + 1, recordedBy: null, actorVerification: 'unverified' };
        if (!isAlertEventRecord(ev)) throw new StoreError('INVALID_RECORD');
        insertEvent(ev, submissionKey, fingerprint);
        const after = readAlert(alertId);
        const event = readEvent(eventId);
        if (!after || after.alert.revision !== a.revision + 1 || after.alert.conditionState !== 'ACTIVE' || after.alert.acknowledgment !== 'ACKNOWLEDGED') throw new StoreError('WRITE_FAILED');
        db.exec('COMMIT');
        return { outcome: 'applied', alert: after.alert, event };
      } catch (e) {
        rollback();
        if (e instanceof StoreError) throw e;
        if (e instanceof Error && /UNIQUE constraint failed: governance_alert_events\.event_id/.test(e.message)) throw new StoreError('WRITE_FAILED');
        throw new StoreError('WRITE_FAILED');
      }
    },

    /** Newest runs (bounded) and the newest COMPLETED run. @param {number} limit */
    recentRuns(limit) {
      ready();
      const recent = [];
      for (const r of st().runsRecent.all(limit)) { const v = toRun(/** @type {any} */ (r)); if (isRunRecord(v)) recent.push(v); }
      const lc = /** @type {any} */ (st().runLatestCompleted.get());
      const latestCompleted = lc ? toRun(lc) : null;
      return { recent, latestCompleted: isRunRecord(latestCompleted) ? latestCompleted : null, total: n(st().runCount.get()) };
    },

    /** @param {string} systemId */
    systemExists(systemId) { ready(); return !!st().systemExists.get(systemId); },
  };
}
