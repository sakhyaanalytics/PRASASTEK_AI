/**
 * QUICKWIN-18 — performance & fairness monitoring persistence inside the AI system REGISTRY SQLite database.
 *
 * Tables (additive migration only): configurations, every configuration revision (full definition JSON plus
 * typed task type / model version / fingerprint) and its explicit subgroup definitions, Recorded Performance
 * References, evaluation windows (one evaluation each), typed overall metric results and per-group confusion
 * matrices (for references and evaluations), typed findings (reference comparisons and group disparities) and
 * submission keys. Every row has real foreign keys, so a finding always resolves:
 *   system → configuration revision → subgroup definition → reference → window/evaluation → metric / group / finding.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), the
 *     system (exists, not retired), the configuration revision (optimistic concurrency) and, for a window,
 *     that the referenced reference is still the active, compatible one; any failure rolls everything back;
 *   - dataset parsing and statistics happen BEFORE the transaction (in the service); the store writes the
 *     server-calculated values and the schema refuses a finding whose outcome disagrees with its value;
 *   - revisions, group definitions, references, windows, metrics, group results, findings and submission keys
 *     are never updated or deleted (triggers refuse it — defence in depth, not tamper-proofing);
 *   - individual data rows are never stored: only aggregates, counts and a SHA-256 of the submitted text.
 */
import {
  TASK_TYPES, METRICS, FAIRNESS_METRICS, OVERALL_STATUSES, PART_STATUSES, FINDING_OUTCOMES, VALID_FINDING_OUTCOMES, COMPARISONS, METRIC_STATUSES, REFERENCE_LABEL, PERF_LIMITS, IDENTITY_STATUS,
  configuredCheckKeys,
} from '../contracts/performanceMonitoringContract.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const METRIC_IDS = Object.keys(METRICS);
const FINDING_METRIC_IDS = [...Object.keys(METRICS), ...Object.keys(FAIRNESS_METRICS)];
const tables = ['performance_configuration_revisions', 'performance_group_definitions', 'performance_references', 'performance_evaluation_windows', 'performance_metric_results', 'performance_group_results', 'performance_findings', 'performance_monitoring_submissions'];

export const PERFORMANCE_MONITORING_SCHEMA = `
CREATE TABLE IF NOT EXISTS performance_monitoring_configurations (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  configuration_id     TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  model_name_key       TEXT    NOT NULL,
  task_type            TEXT    NOT NULL CHECK (task_type IN (${list(TASK_TYPES)})),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  active_reference_id  TEXT    REFERENCES performance_references(reference_id),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  created_by           TEXT    CHECK (created_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (system_id, model_name_key)
) STRICT;
CREATE TABLE IF NOT EXISTS performance_configuration_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  configuration_id     TEXT    NOT NULL REFERENCES performance_monitoring_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  task_type            TEXT    NOT NULL CHECK (task_type IN (${list(TASK_TYPES)})),
  model_name           TEXT    NOT NULL,
  model_version        TEXT    NOT NULL,
  definition           TEXT    NOT NULL,
  schema_fingerprint   TEXT    NOT NULL CHECK (length(schema_fingerprint) = 64),
  metric_versions      TEXT    NOT NULL,
  change_reason        TEXT,
  reference_reset      INTEGER NOT NULL CHECK (reference_reset IN (0, 1)),
  recorded_at          TEXT    NOT NULL,
  recorded_by          TEXT    CHECK (recorded_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (configuration_id, revision),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS performance_group_definitions (
  configuration_id     TEXT    NOT NULL,
  revision             INTEGER NOT NULL,
  ordinal              INTEGER NOT NULL CHECK (ordinal >= 0),
  group_field          TEXT    NOT NULL,
  group_value          TEXT    NOT NULL,
  is_reference         INTEGER NOT NULL CHECK (is_reference IN (0, 1)),
  PRIMARY KEY (configuration_id, revision, group_value),
  FOREIGN KEY (configuration_id, revision) REFERENCES performance_configuration_revisions(configuration_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS performance_references (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_id         TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES performance_monitoring_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  reference_version    INTEGER NOT NULL CHECK (reference_version >= 1),
  model_version        TEXT    NOT NULL,
  task_type            TEXT    NOT NULL CHECK (task_type IN (${list(TASK_TYPES)})),
  schema_fingerprint   TEXT    NOT NULL CHECK (length(schema_fingerprint) = 64),
  label                TEXT    NOT NULL CHECK (label = '${REFERENCE_LABEL}'),
  period_start         TEXT    NOT NULL,
  period_end           TEXT    NOT NULL,
  source_name          TEXT    NOT NULL,
  source_sha256        TEXT    NOT NULL CHECK (length(source_sha256) = 64),
  source_bytes         INTEGER NOT NULL CHECK (source_bytes >= 1),
  record_count         INTEGER NOT NULL CHECK (record_count >= 1),
  evaluated_count      INTEGER NOT NULL CHECK (evaluated_count >= 1 AND evaluated_count <= record_count),
  thresholds           TEXT    NOT NULL,
  summary              TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL,
  recorded_by          TEXT    CHECK (recorded_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (configuration_id, reference_version),
  FOREIGN KEY (configuration_id, configuration_revision) REFERENCES performance_configuration_revisions(configuration_id, revision),
  CHECK (period_start < period_end)
) STRICT;
CREATE TABLE IF NOT EXISTS performance_evaluation_windows (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  window_id            TEXT    NOT NULL UNIQUE,
  evaluation_id        TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES performance_monitoring_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  model_version        TEXT    NOT NULL,
  task_type            TEXT    NOT NULL CHECK (task_type IN (${list(TASK_TYPES)})),
  schema_fingerprint   TEXT    NOT NULL CHECK (length(schema_fingerprint) = 64),
  reference_id         TEXT    NOT NULL REFERENCES performance_references(reference_id),
  period_start         TEXT    NOT NULL,
  period_end           TEXT    NOT NULL,
  source_name          TEXT    NOT NULL,
  source_sha256        TEXT    NOT NULL CHECK (length(source_sha256) = 64),
  source_bytes         INTEGER NOT NULL CHECK (source_bytes >= 1),
  record_count         INTEGER NOT NULL CHECK (record_count >= 0),
  evaluated_count      INTEGER NOT NULL CHECK (evaluated_count >= 0 AND evaluated_count <= record_count),
  label_coverage       REAL    NOT NULL CHECK (label_coverage BETWEEN 0 AND 1),
  submitted_at         TEXT    NOT NULL,
  overall_status       TEXT    NOT NULL CHECK (overall_status IN (${list(OVERALL_STATUSES)})),
  performance_status   TEXT    NOT NULL CHECK (performance_status IN (${list(PART_STATUSES)})),
  fairness_status      TEXT    NOT NULL CHECK (fairness_status IN (${list(PART_STATUSES)})),
  summary              TEXT    NOT NULL,
  thresholds           TEXT    NOT NULL,
  minimum_samples      TEXT    NOT NULL,
  metric_versions      TEXT    NOT NULL,
  recorded_by          TEXT    CHECK (recorded_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (configuration_id, configuration_revision, reference_id, source_sha256, period_start, period_end),
  FOREIGN KEY (configuration_id, configuration_revision) REFERENCES performance_configuration_revisions(configuration_id, revision),
  CHECK (period_start < period_end)
) STRICT;
CREATE INDEX IF NOT EXISTS performance_windows_by_system ON performance_evaluation_windows (system_id, seq);
CREATE TABLE IF NOT EXISTS performance_metric_results (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_id         TEXT    REFERENCES performance_references(reference_id),
  evaluation_id        TEXT    REFERENCES performance_evaluation_windows(evaluation_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES performance_monitoring_configurations(configuration_id),
  metric_id            TEXT    NOT NULL CHECK (metric_id IN (${list(METRIC_IDS)})),
  metric_version       TEXT    NOT NULL,
  status               TEXT    NOT NULL CHECK (status IN (${list(METRIC_STATUSES)})),
  value                REAL,
  numerator            REAL,
  denominator          REAL,
  unit                 TEXT    NOT NULL,
  reason               TEXT,
  CHECK ((reference_id IS NULL) <> (evaluation_id IS NULL)),
  CHECK ((status = 'EVALUATED') = (value IS NOT NULL)),
  CHECK ((status = 'EVALUATED') = (reason IS NULL))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS performance_metric_results_ref ON performance_metric_results (reference_id, metric_id) WHERE reference_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS performance_metric_results_eval ON performance_metric_results (evaluation_id, metric_id) WHERE evaluation_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS performance_group_results (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_id         TEXT    REFERENCES performance_references(reference_id),
  evaluation_id        TEXT    REFERENCES performance_evaluation_windows(evaluation_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES performance_monitoring_configurations(configuration_id),
  group_field          TEXT    NOT NULL,
  group_value          TEXT    NOT NULL,
  is_reference         INTEGER NOT NULL CHECK (is_reference IN (0, 1)),
  observations         INTEGER NOT NULL CHECK (observations >= 0),
  tp                   INTEGER NOT NULL CHECK (tp >= 0),
  tn                   INTEGER NOT NULL CHECK (tn >= 0),
  fp                   INTEGER NOT NULL CHECK (fp >= 0),
  fn                   INTEGER NOT NULL CHECK (fn >= 0),
  rates                TEXT    NOT NULL,
  CHECK ((reference_id IS NULL) <> (evaluation_id IS NULL)),
  CHECK (observations = tp + tn + fp + fn)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS performance_group_results_ref ON performance_group_results (reference_id, group_value) WHERE reference_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS performance_group_results_eval ON performance_group_results (evaluation_id, group_value) WHERE evaluation_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS performance_findings (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  evaluation_id        TEXT    NOT NULL REFERENCES performance_evaluation_windows(evaluation_id),
  window_id            TEXT    NOT NULL REFERENCES performance_evaluation_windows(window_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES performance_monitoring_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  reference_id         TEXT    NOT NULL REFERENCES performance_references(reference_id),
  check_type           TEXT    NOT NULL CHECK (check_type IN ('PERFORMANCE_COMPARISON', 'FAIRNESS_DISPARITY')),
  check_key            TEXT    NOT NULL,
  metric_id            TEXT    NOT NULL CHECK (metric_id IN (${list(FINDING_METRIC_IDS)})),
  metric_version       TEXT    NOT NULL,
  comparison           TEXT    NOT NULL CHECK (comparison IN (${list(COMPARISONS)})),
  group_value          TEXT,
  reference_group      TEXT,
  value                REAL,
  current_value        REAL,
  reference_value      REAL,
  threshold            REAL    NOT NULL CHECK (threshold > 0),
  threshold_upper      REAL,
  outcome              TEXT    NOT NULL CHECK (outcome IN (${list(FINDING_OUTCOMES)})),
  reason               TEXT,
  detail               TEXT    NOT NULL,
  evaluated_at         TEXT    NOT NULL,
  UNIQUE (evaluation_id, check_key),
  CHECK ((outcome IN (${list(VALID_FINDING_OUTCOMES)})) = (value IS NOT NULL)),
  CHECK ((outcome IN (${list(VALID_FINDING_OUTCOMES)})) = (reason IS NULL)),
  CHECK ((check_type = 'FAIRNESS_DISPARITY') = (group_value IS NOT NULL AND reference_group IS NOT NULL)),
  CHECK ((comparison = 'RATIO_OUTSIDE_BAND') = (threshold_upper IS NOT NULL)),
  CHECK (value IS NULL OR comparison = 'RATIO_OUTSIDE_BAND' OR (outcome = 'THRESHOLD_EXCEEDED') = (value > threshold)),
  CHECK (value IS NULL OR comparison <> 'RATIO_OUTSIDE_BAND' OR (outcome = 'THRESHOLD_EXCEEDED') = (value < threshold OR value > threshold_upper))
) STRICT;
CREATE INDEX IF NOT EXISTS performance_findings_latest ON performance_findings (system_id, configuration_id, check_key, outcome, seq);
CREATE TABLE IF NOT EXISTS performance_monitoring_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL CHECK (kind IN ('CONFIGURATION_CREATED', 'CONFIGURATION_REVISED', 'REFERENCE_RECORDED', 'WINDOW_EVALUATED')),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS performance_configurations_no_delete BEFORE DELETE ON performance_monitoring_configurations BEGIN SELECT RAISE(ABORT, 'performance monitoring configurations are retained'); END;
${tables.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, 'performance monitoring history is retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, 'performance monitoring history is retained unchanged'); END;`).join('\n')}
`;

/** @param {unknown} s */
const json = (s) => { try { return JSON.parse(String(s)); } catch { return null; } };
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const nNum = (/** @type {unknown} */ v) => (v === null ? null : Number(v));

const CONFIG_COLUMNS = 'c.configuration_id, c.system_id, c.task_type, c.current_revision, c.active_reference_id, c.created_at, c.updated_at';
const REVISION_COLUMNS = 'configuration_id, system_id, revision, task_type, model_name, model_version, definition, schema_fingerprint, metric_versions, change_reason, reference_reset, recorded_at';
const REFERENCE_COLUMNS = 'reference_id, system_id, configuration_id, configuration_revision, reference_version, model_version, task_type, schema_fingerprint, label, period_start, period_end, source_name, source_sha256, source_bytes, record_count, evaluated_count, thresholds, summary, recorded_at';
const WINDOW_COLUMNS = 'window_id, evaluation_id, system_id, configuration_id, configuration_revision, model_version, task_type, schema_fingerprint, reference_id, period_start, period_end, source_name, source_sha256, source_bytes, record_count, evaluated_count, label_coverage, submitted_at, overall_status, performance_status, fairness_status, summary, thresholds, minimum_samples, metric_versions';
const METRIC_COLUMNS = 'metric_id, metric_version, status, value, numerator, denominator, unit, reason';
const GROUP_COLUMNS = 'group_field, group_value, is_reference, observations, tp, tn, fp, fn, rates';
const FINDING_COLUMNS = 'evaluation_id, window_id, system_id, configuration_id, configuration_revision, reference_id, check_type, check_key, metric_id, metric_version, comparison, group_value, reference_group, value, current_value, reference_value, threshold, threshold_upper, outcome, reason, detail, evaluated_at';

const identity = Object.freeze({ recordedBy: null, actorVerification: 'unverified', identityStatus: IDENTITY_STATUS });

/** @param {Record<string, unknown>} r @param {Array<Record<string, unknown>>} groups */
const toRevision = (r, groups) => {
  const def = json(r.definition), mv = json(r.metric_versions);
  if (!isObj(def) || !isObj(mv)) return null;
  return {
    configurationId: String(r.configuration_id), systemId: String(r.system_id), revision: Number(r.revision), ...def, taskType: String(r.task_type), modelName: String(r.model_name), modelVersion: String(r.model_version),
    schemaFingerprint: String(r.schema_fingerprint), metricVersions: mv, changeReason: r.change_reason === null ? null : String(r.change_reason), referenceReset: Number(r.reference_reset) === 1, recordedAt: String(r.recorded_at),
    subgroupDefinitions: groups.map((g) => ({ groupField: String(g.group_field), groupValue: String(g.group_value), isReference: Number(g.is_reference) === 1 })), ...identity,
  };
};
/** @param {Record<string, unknown>} r */
const toMetric = (r) => ({ metricId: String(r.metric_id), metricVersion: String(r.metric_version), status: String(r.status), value: nNum(r.value), numerator: nNum(r.numerator), denominator: nNum(r.denominator), unit: String(r.unit), reason: r.reason === null ? null : String(r.reason) });
/** @param {Record<string, unknown>} r */
const toGroup = (r) => {
  const rates = json(r.rates);
  if (!isObj(rates)) return null;
  const tp = Number(r.tp), tn = Number(r.tn), fp = Number(r.fp), fn = Number(r.fn);
  return { groupField: String(r.group_field), group: String(r.group_value), isReference: Number(r.is_reference) === 1, observations: Number(r.observations), confusion: { tp, tn, fp, fn },
    actualPositive: tp + fn, actualNegative: tn + fp, predictedPositive: tp + fp, predictedNegative: tn + fn, rates };
};
/** @param {Record<string, unknown>} r @param {boolean} withDetail */
const toFinding = (r, withDetail) => {
  const detail = json(r.detail);
  if (!isObj(detail)) return null;
  return {
    evaluationId: String(r.evaluation_id), windowId: String(r.window_id), configurationRevision: Number(r.configuration_revision), referenceId: String(r.reference_id), checkType: String(r.check_type), checkKey: String(r.check_key),
    metricId: String(r.metric_id), metricVersion: String(r.metric_version), comparison: String(r.comparison), groupValue: r.group_value === null ? null : String(r.group_value), referenceGroup: r.reference_group === null ? null : String(r.reference_group),
    value: nNum(r.value), currentValue: nNum(r.current_value), referenceValue: nNum(r.reference_value), threshold: Number(r.threshold), thresholdUpper: nNum(r.threshold_upper), outcome: String(r.outcome),
    reason: r.reason === null ? null : String(r.reason), evaluatedAt: String(r.evaluated_at), ...(withDetail ? { detail } : {}),
  };
};
/** @param {Record<string, unknown>} r */
const toReference = (r) => {
  const thresholds = json(r.thresholds), summary = json(r.summary);
  if (!isObj(thresholds) || !isObj(summary)) return null;
  return {
    referenceId: String(r.reference_id), systemId: String(r.system_id), configurationId: String(r.configuration_id), configurationRevision: Number(r.configuration_revision), referenceVersion: Number(r.reference_version),
    modelVersion: String(r.model_version), taskType: String(r.task_type), schemaFingerprint: String(r.schema_fingerprint), label: String(r.label), periodStart: String(r.period_start), periodEnd: String(r.period_end),
    sourceName: String(r.source_name), sourceSha256: String(r.source_sha256), sourceBytes: Number(r.source_bytes), recordCount: Number(r.record_count), evaluatedCount: Number(r.evaluated_count), thresholds, summary,
    recordedAt: String(r.recorded_at), ...identity,
  };
};
/** @param {Record<string, unknown>} r */
const toWindow = (r) => {
  const summary = json(r.summary), thresholds = json(r.thresholds), minimumSamples = json(r.minimum_samples), metricVersions = json(r.metric_versions);
  if (!isObj(summary) || !isObj(thresholds) || !isObj(minimumSamples) || !isObj(metricVersions)) return null;
  return {
    evaluationId: String(r.evaluation_id), windowId: String(r.window_id), systemId: String(r.system_id), configurationId: String(r.configuration_id), configurationRevision: Number(r.configuration_revision),
    modelVersion: String(r.model_version), taskType: String(r.task_type), schemaFingerprint: String(r.schema_fingerprint), referenceId: String(r.reference_id), periodStart: String(r.period_start), periodEnd: String(r.period_end),
    sourceName: String(r.source_name), sourceSha256: String(r.source_sha256), sourceBytes: Number(r.source_bytes), recordCount: Number(r.record_count), evaluatedCount: Number(r.evaluated_count), labelCoverage: Number(r.label_coverage),
    submittedAt: String(r.submitted_at), evaluatedAt: String(r.submitted_at), overallStatus: String(r.overall_status), performanceStatus: String(r.performance_status), fairnessStatus: String(r.fairness_status),
    summary, thresholds, minimumSamples, metricVersions, ...identity,
  };
};

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 * }} deps
 */
export function createPerformanceMonitoringOps({ getDb, isAvailable, rollback, StoreError }) {
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let s = {};
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (!s.configById) {
      s = {
        system: db.prepare('SELECT system_id, lifecycle_stage FROM registered_ai_systems WHERE system_id = ?'),
        configsFor: db.prepare(`SELECT ${CONFIG_COLUMNS} FROM performance_monitoring_configurations c WHERE c.system_id = ? ORDER BY c.seq ASC LIMIT ?`),
        configCountFor: db.prepare('SELECT COUNT(*) AS n FROM performance_monitoring_configurations WHERE system_id = ?'),
        configById: db.prepare(`SELECT ${CONFIG_COLUMNS} FROM performance_monitoring_configurations c WHERE c.configuration_id = ?`),
        configNameTaken: db.prepare('SELECT configuration_id FROM performance_monitoring_configurations WHERE system_id = ? AND model_name_key = ?'),
        configInsert: db.prepare(`INSERT INTO performance_monitoring_configurations (configuration_id, system_id, model_name_key, task_type, current_revision, active_reference_id, created_at, updated_at, created_by, actor_verification)
          VALUES (?, ?, ?, ?, 1, NULL, ?, ?, NULL, 'unverified')`),
        configRevise: db.prepare(`UPDATE performance_monitoring_configurations SET current_revision = current_revision + 1, model_name_key = ?, active_reference_id = ?, updated_at = ?
          WHERE configuration_id = ? AND system_id = ? AND current_revision = ?`),
        configSetReference: db.prepare('UPDATE performance_monitoring_configurations SET active_reference_id = ?, updated_at = ? WHERE configuration_id = ? AND system_id = ? AND current_revision = ?'),
        revisionInsert: db.prepare(`INSERT INTO performance_configuration_revisions (${REVISION_COLUMNS}, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
        revision: db.prepare(`SELECT ${REVISION_COLUMNS} FROM performance_configuration_revisions WHERE configuration_id = ? AND revision = ?`),
        revisionsFor: db.prepare(`SELECT ${REVISION_COLUMNS} FROM performance_configuration_revisions WHERE configuration_id = ? ORDER BY revision DESC LIMIT ?`),
        groupDefInsert: db.prepare('INSERT INTO performance_group_definitions (configuration_id, revision, ordinal, group_field, group_value, is_reference) VALUES (?, ?, ?, ?, ?, ?)'),
        groupDefsOf: db.prepare('SELECT group_field, group_value, is_reference FROM performance_group_definitions WHERE configuration_id = ? AND revision = ? ORDER BY ordinal ASC'),
        referenceInsert: db.prepare(`INSERT INTO performance_references (${REFERENCE_COLUMNS}, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
        referenceById: db.prepare(`SELECT ${REFERENCE_COLUMNS} FROM performance_references WHERE reference_id = ?`),
        referencesFor: db.prepare(`SELECT ${REFERENCE_COLUMNS} FROM performance_references WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        referenceCountFor: db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(reference_version), 0) AS v FROM performance_references WHERE configuration_id = ?'),
        metricInsert: db.prepare(`INSERT INTO performance_metric_results (reference_id, evaluation_id, system_id, configuration_id, ${METRIC_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
        metricsOfReference: db.prepare(`SELECT ${METRIC_COLUMNS} FROM performance_metric_results WHERE reference_id = ? ORDER BY seq ASC`),
        metricsOfEvaluation: db.prepare(`SELECT ${METRIC_COLUMNS} FROM performance_metric_results WHERE evaluation_id = ? ORDER BY seq ASC`),
        groupInsert: db.prepare(`INSERT INTO performance_group_results (reference_id, evaluation_id, system_id, configuration_id, ${GROUP_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
        groupsOfReference: db.prepare(`SELECT ${GROUP_COLUMNS} FROM performance_group_results WHERE reference_id = ? ORDER BY seq ASC`),
        groupsOfEvaluation: db.prepare(`SELECT ${GROUP_COLUMNS} FROM performance_group_results WHERE evaluation_id = ? ORDER BY seq ASC`),
        windowInsert: db.prepare(`INSERT INTO performance_evaluation_windows (${WINDOW_COLUMNS}, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
        windowByEvaluation: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM performance_evaluation_windows WHERE evaluation_id = ?`),
        windowDuplicate: db.prepare('SELECT evaluation_id FROM performance_evaluation_windows WHERE configuration_id = ? AND configuration_revision = ? AND reference_id = ? AND source_sha256 = ? AND period_start = ? AND period_end = ?'),
        windowsFor: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM performance_evaluation_windows WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        windowsForConfig: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM performance_evaluation_windows WHERE system_id = ? AND configuration_id = ? ORDER BY seq DESC LIMIT ?`),
        windowCountFor: db.prepare('SELECT COUNT(*) AS n FROM performance_evaluation_windows WHERE system_id = ?'),
        windowCountForConfig: db.prepare('SELECT COUNT(*) AS n FROM performance_evaluation_windows WHERE configuration_id = ?'),
        latestWindowForConfig: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM performance_evaluation_windows WHERE configuration_id = ? ORDER BY seq DESC LIMIT 1`),
        findingInsert: db.prepare(`INSERT INTO performance_findings (${FINDING_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
        findingsOf: db.prepare(`SELECT ${FINDING_COLUMNS} FROM performance_findings WHERE evaluation_id = ? ORDER BY seq ASC`),
        // Latest VALID finding per (configuration, check): insufficient / not-evaluable findings are never used.
        latestValidFor: db.prepare(`SELECT ${FINDING_COLUMNS} FROM performance_findings WHERE seq IN (
          SELECT MAX(seq) FROM performance_findings WHERE system_id = ? AND outcome IN (${list(VALID_FINDING_OUTCOMES)}) GROUP BY configuration_id, check_key) ORDER BY seq ASC`),
        submission: db.prepare('SELECT submission_key, kind, system_id, fingerprint, record_id FROM performance_monitoring_submissions WHERE submission_key = ?'),
        submissionInsert: db.prepare('INSERT INTO performance_monitoring_submissions (submission_key, kind, system_id, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)'),
      };
    }
    return s;
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);

  /** @param {string} configurationId @param {number} revision */
  const readRevision = (configurationId, revision) => {
    const r = /** @type {Record<string, unknown> | undefined} */ (st().revision.get(configurationId, revision));
    if (!r) return null;
    const v = toRevision(r, /** @type {any[]} */ (st().groupDefsOf.all(configurationId, revision)));
    if (!v) throw new StoreError('UNAVAILABLE');
    return /** @type {Record<string, any>} */ (v);
  };
  /** @param {any[]} rows */
  const metricsFrom = (rows) => rows.map((m) => toMetric(m));
  /** @param {any[]} rows */
  const groupsFrom = (rows) => { const g = rows.map((x) => toGroup(x)); if (g.some((x) => x === null)) throw new StoreError('UNAVAILABLE'); return g; };
  /** @param {string} referenceId @param {boolean} full */
  const readReference = (referenceId, full) => {
    const r = /** @type {Record<string, unknown> | undefined} */ (st().referenceById.get(referenceId));
    if (!r) return null;
    const ref = toReference(r);
    if (!ref) throw new StoreError('UNAVAILABLE');
    const metrics = metricsFrom(st().metricsOfReference.all(referenceId));
    return { ...ref, metrics, ...(full ? { groups: groupsFrom(st().groupsOfReference.all(referenceId)) } : {}) };
  };
  /** @param {string} evaluationId @param {boolean} full */
  const readEvaluation = (evaluationId, full) => {
    const w = /** @type {Record<string, unknown> | undefined} */ (st().windowByEvaluation.get(evaluationId));
    if (!w) return null;
    const win = toWindow(w);
    if (!win) throw new StoreError('UNAVAILABLE');
    const metrics = metricsFrom(st().metricsOfEvaluation.all(evaluationId));
    const findings = st().findingsOf.all(evaluationId).map((f) => toFinding(f, full));
    if (findings.some((f) => f === null)) throw new StoreError('UNAVAILABLE');
    return { ...win, metrics, findings, ...(full ? { groups: groupsFrom(st().groupsOfEvaluation.all(evaluationId)) } : {}) };
  };
  /** Current view of one configuration. @param {Record<string, unknown>} c */
  const configView = (c) => {
    const rev = readRevision(String(c.configuration_id), Number(c.current_revision));
    if (!rev) throw new StoreError('UNAVAILABLE');
    const active = c.active_reference_id === null ? null : readReference(String(c.active_reference_id), false);
    const latestRow = /** @type {Record<string, unknown> | undefined} */ (st().latestWindowForConfig.get(String(c.configuration_id)));
    const latest = latestRow ? readEvaluation(String(latestRow.evaluation_id), false) : null;
    return {
      ...rev, revision: Number(c.current_revision), createdAt: String(c.created_at), updatedAt: String(c.updated_at), activeReferenceId: c.active_reference_id === null ? null : String(c.active_reference_id),
      activeReference: active, latestEvaluation: latest, windowCount: n(st().windowCountForConfig.get(String(c.configuration_id))),
    };
  };
  /** @param {string} systemId @param {string} configurationId */
  const configRow = (systemId, configurationId) => {
    const c = /** @type {Record<string, unknown> | undefined} */ (st().configById.get(configurationId));
    return c && c.system_id === systemId ? c : null;
  };
  /** @param {{ submissionKey: string, fingerprint: string, systemId: string, kind: string }} q */
  const replayOf = ({ submissionKey, fingerprint, systemId, kind }) => {
    const prior = /** @type {Record<string, unknown> | undefined} */ (st().submission.get(submissionKey));
    if (!prior) return null;
    if (prior.fingerprint !== fingerprint || prior.system_id !== systemId || prior.kind !== kind) return /** @type {const} */ ({ outcome: 'submission-conflict' });
    return { outcome: /** @type {const} */ ('replayed'), recordId: String(prior.record_id) };
  };
  /** @param {Record<string, any>} rev @param {string} configurationId @param {number} revision @param {string} at @param {string | null} reason @param {boolean} reset */
  const insertRevision = (rev, configurationId, revision, at, reason, reset) => {
    st().revisionInsert.run(configurationId, rev.systemId, revision, rev.definition.taskType, rev.definition.modelName, rev.definition.modelVersion, JSON.stringify(rev.definition), rev.schemaFingerprint,
      JSON.stringify(rev.metricVersions), reason, reset ? 1 : 0, at);
    const f = rev.definition.fairness;
    if (f) f.groups.forEach((/** @type {string} */ g, /** @type {number} */ i) => st().groupDefInsert.run(configurationId, revision, i, f.groupField, g, g === f.referenceGroup ? 1 : 0));
  };
  /** @param {string | null} referenceId @param {string | null} evaluationId @param {string} systemId @param {string} configurationId @param {Array<Record<string, any>>} metrics @param {Record<string, any> | null} groups */
  const insertMeasures = (referenceId, evaluationId, systemId, configurationId, metrics, groups) => {
    for (const m of metrics) st().metricInsert.run(referenceId, evaluationId, systemId, configurationId, m.metricId, m.version, m.status, m.value, m.numerator, m.denominator, m.unit, m.reason);
    if (groups) for (const g of groups.groups) st().groupInsert.run(referenceId, evaluationId, systemId, configurationId, groups.field, g.group, g.isReference ? 1 : 0, g.observations, g.confusion.tp, g.confusion.tn, g.confusion.fp, g.confusion.fn, JSON.stringify(g.rates));
  };
  /** @param {string} systemId */
  const beginFor = (systemId) => {
    const db = ready();
    try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
    const sys = /** @type {Record<string, unknown> | undefined} */ (st().system.get(systemId));
    return { db, sys };
  };
  /** @param {unknown} e @returns {never} */
  const fail = (e) => { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); };
  /** @template T @param {() => T} fn @returns {T} */
  const read = (fn) => {
    const db = ready();
    try { db.exec('BEGIN'); } catch { throw new StoreError('UNAVAILABLE'); }
    try { return fn(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('UNAVAILABLE'); } finally { rollback(); }
  };

  return {
    /** @param {{ submissionKey: string, fingerprint: string, systemId: string, kind: string }} q */
    perfReplay(q) { return read(() => replayOf(q)); },

    /** @param {{ systemId: string }} q */
    perfListConfigurations({ systemId }) {
      return read(() => ({ configurations: st().configsFor.all(systemId, PERF_LIMITS.configurationsPerSystemMax).map((c) => configView(c)) }));
    },

    /** @param {{ systemId: string, configurationId: string }} q */
    perfConfigurationDetail({ systemId, configurationId }) {
      return read(() => {
        const c = configRow(systemId, configurationId);
        if (!c) return { found: /** @type {const} */ (false) };
        const revisions = st().revisionsFor.all(configurationId, PERF_LIMITS.revisionsPerConfigurationMax).map((r) => {
          const v = toRevision(r, /** @type {any[]} */ (st().groupDefsOf.all(configurationId, Number(r.revision))));
          if (!v) throw new StoreError('UNAVAILABLE');
          return v;
        });
        return { found: /** @type {const} */ (true), configuration: configView(c), revisions };
      });
    },

    /** Current revision and active reference (with metrics) used by the service BEFORE calculating. @param {{ systemId: string, configurationId: string }} q */
    perfEvaluationContext({ systemId, configurationId }) {
      return read(() => {
        const c = configRow(systemId, configurationId);
        if (!c) return { found: /** @type {const} */ (false) };
        const rev = readRevision(configurationId, Number(c.current_revision));
        if (!rev) throw new StoreError('UNAVAILABLE');
        const reference = c.active_reference_id === null ? null : readReference(String(c.active_reference_id), false);
        return { found: /** @type {const} */ (true), revision: rev, currentRevision: Number(c.current_revision), reference };
      });
    },

    /** @param {{ systemId: string, submissionKey: string, fingerprint: string, taskType: string, build: () => { configurationId: string, at: string, revision: Record<string, any>, modelNameKey: string } }} input */
    perfCreateConfiguration({ systemId, submissionKey, fingerprint, taskType, build }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'CONFIGURATION_CREATED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const c = configRow(systemId, replay.recordId); if (!c) throw new StoreError('WRITE_FAILED'); const v = configView(c); rollback(); return { outcome: 'replayed', configuration: v }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (n(st().configCountFor.get(systemId)) >= PERF_LIMITS.configurationsPerSystemMax) { rollback(); return { outcome: 'capacity' }; }
        const b = build();
        if (st().configNameTaken.get(systemId, b.modelNameKey)) { rollback(); return { outcome: 'duplicate-configuration' }; }
        st().configInsert.run(b.configurationId, systemId, b.modelNameKey, taskType, b.at, b.at);
        insertRevision({ ...b.revision, systemId }, b.configurationId, 1, b.at, null, false);
        st().submissionInsert.run(submissionKey, 'CONFIGURATION_CREATED', systemId, fingerprint, b.configurationId, b.at);
        const v = configView(/** @type {any} */ (st().configById.get(b.configurationId)));
        db.exec('COMMIT');
        return { outcome: 'created', configuration: v };
      } catch (e) { return fail(e); }
    },

    /**
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, submissionKey: string, fingerprint: string,
     *   decide: (current: Record<string, any>) => ({ outcome: string, fieldErrors?: Record<string, string> } | { revision: Record<string, any>, modelNameKey: string, changeReason: string, resetReference: boolean, at: string }) }} input
     */
    perfReviseConfiguration({ systemId, configurationId, expectedRevision, submissionKey, fingerprint, decide }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'CONFIGURATION_REVISED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const c = configRow(systemId, configurationId); if (!c || replay.recordId !== configurationId) { rollback(); return { outcome: 'submission-conflict' }; } const v = configView(c); rollback(); return { outcome: 'replayed', configuration: v }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        const c = configRow(systemId, configurationId);
        if (!c) { rollback(); return { outcome: 'configuration-not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (Number(c.current_revision) !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
        if (Number(c.current_revision) >= PERF_LIMITS.revisionsPerConfigurationMax) { rollback(); return { outcome: 'capacity' }; }
        const current = readRevision(configurationId, expectedRevision);
        if (!current) throw new StoreError('WRITE_FAILED');
        const d = decide(current);
        if ('outcome' in d) { rollback(); return d; }
        const taken = /** @type {Record<string, unknown> | undefined} */ (st().configNameTaken.get(systemId, d.modelNameKey));
        if (taken && taken.configuration_id !== configurationId) { rollback(); return { outcome: 'duplicate-configuration' }; }
        const next = expectedRevision + 1;
        insertRevision({ ...d.revision, systemId }, configurationId, next, d.at, d.changeReason, d.resetReference);
        const res = st().configRevise.run(d.modelNameKey, d.resetReference ? null : /** @type {string | null} */ (c.active_reference_id), d.at, configurationId, systemId, expectedRevision);
        if (Number(res.changes) !== 1) throw new StoreError('WRITE_FAILED');
        st().submissionInsert.run(submissionKey, 'CONFIGURATION_REVISED', systemId, fingerprint, configurationId, d.at);
        const v = configView(/** @type {any} */ (st().configById.get(configurationId)));
        db.exec('COMMIT');
        return { outcome: 'revised', configuration: v };
      } catch (e) { return fail(e); }
    },

    /**
     * Record a Recorded Performance Reference (server-calculated metrics) and make it the active reference.
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, schemaFingerprint: string, submissionKey: string, fingerprint: string,
     *   build: (version: number) => { referenceId: string, at: string, modelVersion: string, taskType: string, periodStart: string, periodEnd: string, sourceName: string, sourceSha256: string, sourceBytes: number,
     *     recordCount: number, evaluatedCount: number, thresholds: Record<string, any>, summary: Record<string, any>, metrics: Array<Record<string, any>>, groups: Record<string, any> | null } }} input
     */
    perfRecordReference({ systemId, configurationId, expectedRevision, schemaFingerprint, submissionKey, fingerprint, build }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'REFERENCE_RECORDED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const r = readReference(replay.recordId, true); if (!r) throw new StoreError('WRITE_FAILED'); rollback(); return { outcome: 'replayed', reference: r }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        const c = configRow(systemId, configurationId);
        if (!c) { rollback(); return { outcome: 'configuration-not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (Number(c.current_revision) !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
        const rev = readRevision(configurationId, expectedRevision);
        if (!rev || rev.schemaFingerprint !== schemaFingerprint) { rollback(); return { outcome: 'stale' }; }
        const counts = /** @type {any} */ (st().referenceCountFor.get(configurationId));
        if (Number(counts.n) >= PERF_LIMITS.referencesPerConfigurationMax) { rollback(); return { outcome: 'capacity' }; }
        const version = Number(counts.v) + 1;
        const b = build(version);
        st().referenceInsert.run(b.referenceId, systemId, configurationId, expectedRevision, version, b.modelVersion, b.taskType, schemaFingerprint, REFERENCE_LABEL, b.periodStart, b.periodEnd, b.sourceName, b.sourceSha256,
          b.sourceBytes, b.recordCount, b.evaluatedCount, JSON.stringify(b.thresholds), JSON.stringify(b.summary), b.at);
        insertMeasures(b.referenceId, null, systemId, configurationId, b.metrics, b.groups);
        if (Number(st().configSetReference.run(b.referenceId, b.at, configurationId, systemId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
        st().submissionInsert.run(submissionKey, 'REFERENCE_RECORDED', systemId, fingerprint, b.referenceId, b.at);
        const stored = readReference(b.referenceId, true);
        if (!stored || stored.metrics.length !== b.metrics.length) throw new StoreError('WRITE_FAILED');
        db.exec('COMMIT');
        return { outcome: 'created', reference: stored };
      } catch (e) { return fail(e); }
    },

    /**
     * Record one evaluation window with its server-calculated metrics, group matrices and findings.
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, schemaFingerprint: string, referenceId: string, sourceSha256: string, periodStart: string, periodEnd: string, submissionKey: string, fingerprint: string,
     *   build: () => { windowId: string, evaluationId: string, at: string, modelVersion: string, taskType: string, sourceName: string, sourceBytes: number, recordCount: number, evaluatedCount: number, labelCoverage: number,
     *     status: { overallStatus: string, performanceStatus: string, fairnessStatus: string }, summary: Record<string, any>, thresholds: Record<string, any>, minimumSamples: Record<string, number>, metricVersions: Record<string, any>,
     *     metrics: Array<Record<string, any>>, groups: Record<string, any> | null, findings: Array<Record<string, any>> } }} input
     */
    perfRecordWindow({ systemId, configurationId, expectedRevision, schemaFingerprint, referenceId, sourceSha256, periodStart, periodEnd, submissionKey, fingerprint, build }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'WINDOW_EVALUATED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const ev = readEvaluation(replay.recordId, true); if (!ev) throw new StoreError('WRITE_FAILED'); rollback(); return { outcome: 'replayed', evaluation: ev }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        const c = configRow(systemId, configurationId);
        if (!c) { rollback(); return { outcome: 'configuration-not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (Number(c.current_revision) !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
        const rev = readRevision(configurationId, expectedRevision);
        if (!rev || rev.schemaFingerprint !== schemaFingerprint) { rollback(); return { outcome: 'stale' }; }
        if (c.active_reference_id !== referenceId) { rollback(); return { outcome: 'reference-mismatch' }; }
        const ref = readReference(referenceId, false);
        if (!ref || ref.schemaFingerprint !== schemaFingerprint || ref.configurationId !== configurationId) { rollback(); return { outcome: 'reference-mismatch' }; }
        const dup = /** @type {Record<string, unknown> | undefined} */ (st().windowDuplicate.get(configurationId, expectedRevision, referenceId, sourceSha256, periodStart, periodEnd));
        if (dup) { rollback(); return { outcome: 'duplicate-window', evaluationId: String(dup.evaluation_id) }; }
        if (n(st().windowCountForConfig.get(configurationId)) >= PERF_LIMITS.windowsPerConfigurationMax) { rollback(); return { outcome: 'capacity' }; }
        const w = build();
        st().windowInsert.run(w.windowId, w.evaluationId, systemId, configurationId, expectedRevision, w.modelVersion, w.taskType, schemaFingerprint, referenceId, periodStart, periodEnd, w.sourceName, sourceSha256, w.sourceBytes,
          w.recordCount, w.evaluatedCount, w.labelCoverage, w.at, w.status.overallStatus, w.status.performanceStatus, w.status.fairnessStatus, JSON.stringify(w.summary), JSON.stringify(w.thresholds),
          JSON.stringify(w.minimumSamples), JSON.stringify(w.metricVersions));
        insertMeasures(null, w.evaluationId, systemId, configurationId, w.metrics, w.groups);
        for (const f of w.findings) {
          st().findingInsert.run(w.evaluationId, w.windowId, systemId, configurationId, expectedRevision, referenceId, f.checkType, f.checkKey, f.metricId, f.metricVersion, f.comparison, f.groupValue, f.referenceGroup,
            f.value, f.currentValue, f.referenceValue, f.threshold, f.thresholdUpper, f.outcome, f.reason, JSON.stringify(f.detail), w.at);
        }
        st().submissionInsert.run(submissionKey, 'WINDOW_EVALUATED', systemId, fingerprint, w.evaluationId, w.at);
        const stored = readEvaluation(w.evaluationId, true);
        if (!stored || stored.findings.length !== w.findings.length || stored.metrics.length !== w.metrics.length) throw new StoreError('WRITE_FAILED');
        db.exec('COMMIT');
        return { outcome: 'created', evaluation: stored };
      } catch (e) { return fail(e); }
    },

    /** @param {{ systemId: string, limit: number }} q */
    perfListReferences({ systemId, limit }) {
      return read(() => {
        const active = new Set(st().configsFor.all(systemId, PERF_LIMITS.configurationsPerSystemMax).map((c) => c.active_reference_id).filter((x) => x !== null));
        const references = st().referencesFor.all(systemId, limit).map((r) => { const ref = readReference(String(r.reference_id), false); if (!ref) throw new StoreError('UNAVAILABLE'); return { ...ref, active: active.has(ref.referenceId) }; });
        return { references };
      });
    },

    /** @param {{ systemId: string, referenceId: string }} q */
    perfReferenceDetail({ systemId, referenceId }) {
      return read(() => {
        const r = readReference(referenceId, true);
        if (!r || r.systemId !== systemId) return { found: /** @type {const} */ (false) };
        const c = configRow(systemId, r.configurationId);
        return { found: /** @type {const} */ (true), reference: { ...r, active: !!c && c.active_reference_id === referenceId } };
      });
    },

    /** Newest-first bounded evaluation history (metrics + findings without detail). @param {{ systemId: string, configurationId: string | null, limit: number }} q */
    perfListEvaluations({ systemId, configurationId, limit }) {
      return read(() => {
        const rows = configurationId ? st().windowsForConfig.all(systemId, configurationId, limit) : st().windowsFor.all(systemId, limit);
        const evaluations = rows.map((r) => { const ev = readEvaluation(String(r.evaluation_id), false); if (!ev) throw new StoreError('UNAVAILABLE'); return ev; });
        return { evaluations, total: n(st().windowCountFor.get(systemId)) };
      });
    },

    /** @param {{ systemId: string, evaluationId: string }} q */
    perfEvaluationDetail({ systemId, evaluationId }) {
      return read(() => {
        const ev = readEvaluation(evaluationId, true);
        if (!ev || ev.systemId !== systemId) return { found: /** @type {const} */ (false) };
        const reference = readReference(ev.referenceId, true);
        const revision = readRevision(ev.configurationId, ev.configurationRevision);
        return { found: /** @type {const} */ (true), evaluation: ev, reference, revision };
      });
    },

    /**
     * QUICKWIN-16 integration — called INSIDE the monitoring evaluation transaction. Returns, per configuration
     * and check, the latest VALID stored finding (never insufficient / not-evaluable ones). No dataset is read and
     * nothing is recalculated.
     * Clearance correctness: a finding is NOT dropped because a later configuration revision removed its check or
     * changed the schema (model version / fields / labels / groups). Dropping it would clear its alert although no
     * newer valid evaluation resolved the condition. Only a newer valid finding for the same (configuration,
     * check) supersedes it; whether the check is still configured is reported alongside, never used to clear.
     * @param {string} systemId
     */
    performanceStateForMonitoring(systemId) {
      const configs = st().configsFor.all(systemId, PERF_LIMITS.configurationsPerSystemMax);
      // Fail closed: a bounded read that missed stored configurations would make their findings look "no longer
      // configured" and clear their alerts. Configurations are never deleted, so any shortfall is unreadable state.
      if (n(st().configCountFor.get(systemId)) !== configs.length) throw new StoreError('UNAVAILABLE');
      /** @type {Map<string, { rev: Record<string, any>, keys: Set<string> }>} */
      const current = new Map();
      for (const c of configs) {
        const rev = readRevision(String(c.configuration_id), Number(c.current_revision));
        if (!rev) throw new StoreError('UNAVAILABLE');
        current.set(String(c.configuration_id), { rev, keys: configuredCheckKeys(/** @type {any} */ (rev)) });
      }
      /** @type {Map<string, Record<string, any> | null>} */
      const windows = new Map();
      const results = [];
      for (const row of st().latestValidFor.all(systemId)) {
        const f = toFinding(row, false);
        if (!f) throw new StoreError('UNAVAILABLE');
        const cur = current.get(String(row.configuration_id));
        if (!cur) throw new StoreError('UNAVAILABLE'); // a finding of an unreadable configuration: never "no findings"
        if (!windows.has(f.evaluationId)) { const w = /** @type {Record<string, unknown> | undefined} */ (st().windowByEvaluation.get(f.evaluationId)); windows.set(f.evaluationId, w ? toWindow(w) : null); }
        const w = windows.get(f.evaluationId);
        if (!w) throw new StoreError('UNAVAILABLE');
        const support = isObj(json(row.detail)) ? /** @type {Record<string, any>} */ (json(row.detail)) : {};
        results.push({ ...f, configurationId: String(row.configuration_id), modelName: cur.rev.modelName, modelVersion: w.modelVersion, taskType: w.taskType, periodStart: w.periodStart, periodEnd: w.periodEnd,
          sourceSha256: w.sourceSha256, recordCount: w.recordCount, evaluatedCount: w.evaluatedCount,
          currentConfigurationRevision: Number(cur.rev.revision), checkCurrentlyConfigured: cur.keys.has(f.checkKey), recordedUnderCurrentSchema: w.schemaFingerprint === cur.rev.schemaFingerprint,
          support: { groupObservations: support.groupObservations ?? null, referenceObservations: support.referenceObservations ?? null, groupDenominator: support.group?.denominator ?? null, referenceDenominator: support.reference?.denominator ?? null } });
      }
      return { results };
    },
  };
}
