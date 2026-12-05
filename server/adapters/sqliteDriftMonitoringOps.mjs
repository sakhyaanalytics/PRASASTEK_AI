/**
 * QUICKWIN-17 — drift monitoring persistence inside the AI system REGISTRY SQLite database.
 *
 * Tables (additive migration only): monitoring configurations, every configuration revision and its
 * explicit feature definitions, recorded monitoring baselines with their aggregate per-feature
 * distributions, monitoring windows (one evaluation each) with their per-feature/metric results, and
 * submission keys. All rows have real foreign keys to the registered system and to each other, so a
 * result always resolves: system → configuration revision → baseline → window → feature result.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay),
 *     the system (exists, not retired), the configuration revision (optimistic concurrency) and, for a
 *     window, that the referenced baseline is still the active one; any failure rolls everything back;
 *   - dataset parsing and statistics happen BEFORE the transaction (in the service); the store writes the
 *     server-calculated values and never accepts client-calculated ones;
 *   - revisions, feature definitions, baselines, distributions, windows, results and submission keys are
 *     never updated or deleted (triggers refuse it — defence in depth, not tamper-proofing);
 *   - individual data rows are never stored: only aggregates, counts and a SHA-256 of the submitted text.
 */
import {
  FEATURE_TYPES, OUTCOMES, VALID_OUTCOMES, EVALUATION_STATUSES, OVERALL_STATUSES, BASELINE_LABEL, DRIFT_LIMITS, METRICS, distributionMetricFor, IDENTITY_STATUS,
} from '../contracts/driftMonitoringContract.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const METRIC_IDS = Object.values(METRICS).map((m) => m.metricId);

export const DRIFT_MONITORING_SCHEMA = `
CREATE TABLE IF NOT EXISTS drift_monitoring_configurations (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  configuration_id     TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  model_name_key       TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  active_baseline_id   TEXT    REFERENCES drift_reference_baselines(baseline_id),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  created_by           TEXT    CHECK (created_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (system_id, model_name_key)
) STRICT;
CREATE TABLE IF NOT EXISTS drift_monitoring_configuration_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  configuration_id     TEXT    NOT NULL REFERENCES drift_monitoring_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  model_name           TEXT    NOT NULL,
  model_version        TEXT    NOT NULL,
  purpose              TEXT    NOT NULL,
  thresholds           TEXT    NOT NULL,
  minimum_samples      TEXT    NOT NULL,
  numeric_bins         INTEGER NOT NULL CHECK (numeric_bins BETWEEN 4 AND 20),
  method_versions      TEXT    NOT NULL,
  schema_fingerprint   TEXT    NOT NULL CHECK (length(schema_fingerprint) = 64),
  change_reason        TEXT,
  baseline_reset       INTEGER NOT NULL CHECK (baseline_reset IN (0, 1)),
  recorded_at          TEXT    NOT NULL,
  recorded_by          TEXT    CHECK (recorded_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (configuration_id, revision),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS drift_feature_definitions (
  configuration_id     TEXT    NOT NULL,
  revision             INTEGER NOT NULL,
  ordinal              INTEGER NOT NULL CHECK (ordinal >= 0),
  feature_name         TEXT    NOT NULL,
  feature_type         TEXT    NOT NULL CHECK (feature_type IN (${list(FEATURE_TYPES)})),
  distribution_metric  TEXT    NOT NULL CHECK (distribution_metric IN ('PSI', 'JSD')),
  PRIMARY KEY (configuration_id, revision, feature_name),
  FOREIGN KEY (configuration_id, revision) REFERENCES drift_monitoring_configuration_revisions(configuration_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS drift_reference_baselines (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  baseline_id          TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES drift_monitoring_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  baseline_version     INTEGER NOT NULL CHECK (baseline_version >= 1),
  model_version        TEXT    NOT NULL,
  schema_fingerprint   TEXT    NOT NULL CHECK (length(schema_fingerprint) = 64),
  label                TEXT    NOT NULL CHECK (label = '${BASELINE_LABEL}'),
  source_name          TEXT    NOT NULL,
  source_sha256        TEXT    NOT NULL CHECK (length(source_sha256) = 64),
  source_bytes         INTEGER NOT NULL CHECK (source_bytes >= 1),
  row_count            INTEGER NOT NULL CHECK (row_count >= 1),
  ignored_columns      TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL,
  recorded_by          TEXT    CHECK (recorded_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (configuration_id, baseline_version),
  FOREIGN KEY (configuration_id, configuration_revision) REFERENCES drift_monitoring_configuration_revisions(configuration_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS drift_baseline_distributions (
  baseline_id          TEXT    NOT NULL REFERENCES drift_reference_baselines(baseline_id),
  ordinal              INTEGER NOT NULL CHECK (ordinal >= 0),
  feature_name         TEXT    NOT NULL,
  feature_type         TEXT    NOT NULL CHECK (feature_type IN (${list(FEATURE_TYPES)})),
  kind                 TEXT    NOT NULL CHECK (kind IN ('NUMERIC', 'CATEGORICAL')),
  record_count         INTEGER NOT NULL CHECK (record_count >= 1),
  valid_count          INTEGER NOT NULL CHECK (valid_count >= 1),
  missing_count        INTEGER NOT NULL CHECK (missing_count >= 0),
  profile              TEXT    NOT NULL,
  PRIMARY KEY (baseline_id, feature_name),
  CHECK (valid_count + missing_count = record_count)
) STRICT;
CREATE TABLE IF NOT EXISTS drift_monitoring_windows (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  window_id            TEXT    NOT NULL UNIQUE,
  evaluation_id        TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES drift_monitoring_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  model_version        TEXT    NOT NULL,
  baseline_id          TEXT    NOT NULL REFERENCES drift_reference_baselines(baseline_id),
  window_start         TEXT    NOT NULL,
  window_end           TEXT    NOT NULL,
  source_name          TEXT    NOT NULL,
  source_sha256        TEXT    NOT NULL CHECK (length(source_sha256) = 64),
  source_bytes         INTEGER NOT NULL CHECK (source_bytes >= 1),
  record_count         INTEGER NOT NULL CHECK (record_count >= 0),
  ignored_columns      TEXT    NOT NULL,
  submitted_at         TEXT    NOT NULL,
  evaluation_status    TEXT    NOT NULL CHECK (evaluation_status IN (${list(EVALUATION_STATUSES)})),
  overall_status       TEXT    NOT NULL CHECK (overall_status IN (${list(OVERALL_STATUSES)})),
  summary              TEXT    NOT NULL,
  thresholds           TEXT    NOT NULL,
  minimum_samples      TEXT    NOT NULL,
  recorded_by          TEXT    CHECK (recorded_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (configuration_id, configuration_revision, baseline_id, source_sha256, window_start, window_end),
  FOREIGN KEY (configuration_id, configuration_revision) REFERENCES drift_monitoring_configuration_revisions(configuration_id, revision),
  CHECK (window_start < window_end)
) STRICT;
CREATE INDEX IF NOT EXISTS drift_monitoring_windows_by_system ON drift_monitoring_windows (system_id, seq);
CREATE TABLE IF NOT EXISTS drift_feature_results (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  evaluation_id        TEXT    NOT NULL REFERENCES drift_monitoring_windows(evaluation_id),
  window_id            TEXT    NOT NULL REFERENCES drift_monitoring_windows(window_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES drift_monitoring_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  baseline_id          TEXT    NOT NULL REFERENCES drift_reference_baselines(baseline_id),
  feature_name         TEXT    NOT NULL,
  feature_type         TEXT    NOT NULL CHECK (feature_type IN (${list(FEATURE_TYPES)})),
  metric_id            TEXT    NOT NULL CHECK (metric_id IN (${list(METRIC_IDS)})),
  metric_version       TEXT    NOT NULL,
  reference_count      INTEGER NOT NULL CHECK (reference_count >= 0),
  current_count        INTEGER NOT NULL CHECK (current_count >= 0),
  reference_missing_rate REAL  NOT NULL CHECK (reference_missing_rate BETWEEN 0 AND 1),
  current_missing_rate REAL    NOT NULL CHECK (current_missing_rate BETWEEN 0 AND 1),
  score                REAL,
  threshold            REAL    NOT NULL CHECK (threshold > 0),
  outcome              TEXT    NOT NULL CHECK (outcome IN (${list(OUTCOMES)})),
  reason               TEXT,
  detail               TEXT    NOT NULL,
  evaluated_at         TEXT    NOT NULL,
  UNIQUE (evaluation_id, feature_name, metric_id),
  CHECK ((outcome IN (${list(VALID_OUTCOMES)})) = (score IS NOT NULL)),
  CHECK ((outcome IN (${list(VALID_OUTCOMES)})) = (reason IS NULL)),
  CHECK (score IS NULL OR score >= 0),
  CHECK (outcome <> 'DRIFT_THRESHOLD_EXCEEDED' OR score >= threshold),
  CHECK (outcome <> 'NO_DRIFT_DETECTED' OR score < threshold)
) STRICT;
CREATE INDEX IF NOT EXISTS drift_feature_results_latest ON drift_feature_results (system_id, configuration_id, feature_name, metric_id, outcome, seq);
CREATE TABLE IF NOT EXISTS drift_monitoring_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL CHECK (kind IN ('CONFIGURATION_CREATED', 'CONFIGURATION_REVISED', 'BASELINE_RECORDED', 'WINDOW_EVALUATED')),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS drift_configurations_no_delete BEFORE DELETE ON drift_monitoring_configurations BEGIN SELECT RAISE(ABORT, 'drift monitoring configurations are retained'); END;
CREATE TRIGGER IF NOT EXISTS drift_revisions_no_update BEFORE UPDATE ON drift_monitoring_configuration_revisions BEGIN SELECT RAISE(ABORT, 'configuration revisions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_revisions_no_delete BEFORE DELETE ON drift_monitoring_configuration_revisions BEGIN SELECT RAISE(ABORT, 'configuration revisions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_features_no_update BEFORE UPDATE ON drift_feature_definitions BEGIN SELECT RAISE(ABORT, 'feature definitions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_features_no_delete BEFORE DELETE ON drift_feature_definitions BEGIN SELECT RAISE(ABORT, 'feature definitions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_baselines_no_update BEFORE UPDATE ON drift_reference_baselines BEGIN SELECT RAISE(ABORT, 'recorded baselines are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_baselines_no_delete BEFORE DELETE ON drift_reference_baselines BEGIN SELECT RAISE(ABORT, 'recorded baselines are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_distributions_no_update BEFORE UPDATE ON drift_baseline_distributions BEGIN SELECT RAISE(ABORT, 'baseline distributions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_distributions_no_delete BEFORE DELETE ON drift_baseline_distributions BEGIN SELECT RAISE(ABORT, 'baseline distributions are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_windows_no_update BEFORE UPDATE ON drift_monitoring_windows BEGIN SELECT RAISE(ABORT, 'monitoring windows are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_windows_no_delete BEFORE DELETE ON drift_monitoring_windows BEGIN SELECT RAISE(ABORT, 'monitoring windows are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_results_no_update BEFORE UPDATE ON drift_feature_results BEGIN SELECT RAISE(ABORT, 'drift results are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_results_no_delete BEFORE DELETE ON drift_feature_results BEGIN SELECT RAISE(ABORT, 'drift results are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_submissions_no_update BEFORE UPDATE ON drift_monitoring_submissions BEGIN SELECT RAISE(ABORT, 'submission keys are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS drift_submissions_no_delete BEFORE DELETE ON drift_monitoring_submissions BEGIN SELECT RAISE(ABORT, 'submission keys are retained unchanged'); END;
`;

/** @param {unknown} s */
const json = (s) => { try { return JSON.parse(String(s)); } catch { return null; } };
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);

const CONFIG_COLUMNS = 'c.configuration_id, c.system_id, c.current_revision, c.active_baseline_id, c.created_at, c.updated_at';
const REVISION_COLUMNS = 'configuration_id, system_id, revision, model_name, model_version, purpose, thresholds, minimum_samples, numeric_bins, method_versions, schema_fingerprint, change_reason, baseline_reset, recorded_at';
const BASELINE_COLUMNS = 'baseline_id, system_id, configuration_id, configuration_revision, baseline_version, model_version, schema_fingerprint, label, source_name, source_sha256, source_bytes, row_count, ignored_columns, recorded_at';
const WINDOW_COLUMNS = 'window_id, evaluation_id, system_id, configuration_id, configuration_revision, model_version, baseline_id, window_start, window_end, source_name, source_sha256, source_bytes, record_count, ignored_columns, submitted_at, evaluation_status, overall_status, summary, thresholds, minimum_samples';
const RESULT_COLUMNS = 'evaluation_id, window_id, system_id, configuration_id, configuration_revision, baseline_id, feature_name, feature_type, metric_id, metric_version, reference_count, current_count, reference_missing_rate, current_missing_rate, score, threshold, outcome, reason, detail, evaluated_at';

const identity = Object.freeze({ recordedBy: null, actorVerification: 'unverified', identityStatus: IDENTITY_STATUS });

/** @param {Record<string, unknown>} r @param {Array<Record<string, unknown>>} features */
const toRevision = (r, features) => {
  const v = {
    configurationId: String(r.configuration_id), systemId: String(r.system_id), revision: Number(r.revision), modelName: String(r.model_name), modelVersion: String(r.model_version), purpose: String(r.purpose),
    features: features.map((f) => ({ name: String(f.feature_name), type: String(f.feature_type), metricId: String(f.distribution_metric), metricVersion: distributionMetricFor(String(f.feature_type)).version,
      missingMetricId: METRICS.MISSING_RATE_SHIFT.metricId })),
    thresholds: json(r.thresholds), minimumSamples: json(r.minimum_samples), numericBins: Number(r.numeric_bins), methodVersions: json(r.method_versions), schemaFingerprint: String(r.schema_fingerprint),
    changeReason: r.change_reason === null ? null : String(r.change_reason), baselineReset: Number(r.baseline_reset) === 1, recordedAt: String(r.recorded_at), ...identity,
  };
  return isObj(v.thresholds) && isObj(v.minimumSamples) && isObj(v.methodVersions) && v.features.length > 0 ? v : null;
};
/** @param {Record<string, unknown>} r */
const toBaseline = (r) => {
  const ignored = json(r.ignored_columns);
  return Array.isArray(ignored) ? {
    baselineId: String(r.baseline_id), systemId: String(r.system_id), configurationId: String(r.configuration_id), configurationRevision: Number(r.configuration_revision), baselineVersion: Number(r.baseline_version),
    modelVersion: String(r.model_version), schemaFingerprint: String(r.schema_fingerprint), label: String(r.label), sourceName: String(r.source_name), sourceSha256: String(r.source_sha256),
    sourceBytes: Number(r.source_bytes), rowCount: Number(r.row_count), ignoredColumns: ignored, recordedAt: String(r.recorded_at), ...identity,
  } : null;
};
/** @param {Record<string, unknown>} r */
const toWindow = (r) => {
  const summary = json(r.summary), thresholds = json(r.thresholds), minimumSamples = json(r.minimum_samples), ignored = json(r.ignored_columns);
  if (!isObj(summary) || !isObj(thresholds) || !isObj(minimumSamples) || !Array.isArray(ignored)) return null;
  return {
    evaluationId: String(r.evaluation_id), windowId: String(r.window_id), systemId: String(r.system_id), configurationId: String(r.configuration_id), configurationRevision: Number(r.configuration_revision),
    modelVersion: String(r.model_version), baselineId: String(r.baseline_id), windowStart: String(r.window_start), windowEnd: String(r.window_end), sourceName: String(r.source_name),
    sourceSha256: String(r.source_sha256), sourceBytes: Number(r.source_bytes), recordCount: Number(r.record_count), ignoredColumns: ignored, submittedAt: String(r.submitted_at),
    evaluatedAt: String(r.submitted_at), evaluationStatus: String(r.evaluation_status), overallStatus: String(r.overall_status), summary, thresholds, minimumSamples, ...identity,
  };
};
/** @param {Record<string, unknown>} r @param {boolean} withDetail */
const toResult = (r, withDetail) => {
  const detail = json(r.detail);
  if (!isObj(detail)) return null;
  return {
    evaluationId: String(r.evaluation_id), windowId: String(r.window_id), featureName: String(r.feature_name), featureType: String(r.feature_type), metricId: String(r.metric_id), metricVersion: String(r.metric_version),
    referenceCount: Number(r.reference_count), currentCount: Number(r.current_count), referenceMissingRate: Number(r.reference_missing_rate), currentMissingRate: Number(r.current_missing_rate),
    score: r.score === null ? null : Number(r.score), threshold: Number(r.threshold), outcome: String(r.outcome), reason: r.reason === null ? null : String(r.reason), evaluatedAt: String(r.evaluated_at),
    ...(withDetail ? { detail } : {}),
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
export function createDriftMonitoringOps({ getDb, isAvailable, rollback, StoreError }) {
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let s = {};
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (!s.configById) {
      s = {
        system: db.prepare('SELECT system_id, lifecycle_stage FROM registered_ai_systems WHERE system_id = ?'),
        configsFor: db.prepare(`SELECT ${CONFIG_COLUMNS} FROM drift_monitoring_configurations c WHERE c.system_id = ? ORDER BY c.seq ASC LIMIT ?`),
        configCountFor: db.prepare('SELECT COUNT(*) AS n FROM drift_monitoring_configurations WHERE system_id = ?'),
        configById: db.prepare(`SELECT ${CONFIG_COLUMNS} FROM drift_monitoring_configurations c WHERE c.configuration_id = ?`),
        configNameTaken: db.prepare('SELECT configuration_id FROM drift_monitoring_configurations WHERE system_id = ? AND model_name_key = ?'),
        configInsert: db.prepare(`INSERT INTO drift_monitoring_configurations (configuration_id, system_id, model_name_key, current_revision, active_baseline_id, created_at, updated_at, created_by, actor_verification)
          VALUES (?, ?, ?, 1, NULL, ?, ?, NULL, 'unverified')`),
        configRevise: db.prepare(`UPDATE drift_monitoring_configurations SET current_revision = current_revision + 1, model_name_key = ?, active_baseline_id = ?, updated_at = ?
          WHERE configuration_id = ? AND system_id = ? AND current_revision = ?`),
        configSetBaseline: db.prepare('UPDATE drift_monitoring_configurations SET active_baseline_id = ?, updated_at = ? WHERE configuration_id = ? AND system_id = ? AND current_revision = ?'),
        revisionInsert: db.prepare(`INSERT INTO drift_monitoring_configuration_revisions (${REVISION_COLUMNS}, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
        revision: db.prepare(`SELECT ${REVISION_COLUMNS} FROM drift_monitoring_configuration_revisions WHERE configuration_id = ? AND revision = ?`),
        revisionsFor: db.prepare(`SELECT ${REVISION_COLUMNS} FROM drift_monitoring_configuration_revisions WHERE configuration_id = ? ORDER BY revision DESC LIMIT ?`),
        featureInsert: db.prepare('INSERT INTO drift_feature_definitions (configuration_id, revision, ordinal, feature_name, feature_type, distribution_metric) VALUES (?, ?, ?, ?, ?, ?)'),
        featuresOf: db.prepare('SELECT feature_name, feature_type, distribution_metric FROM drift_feature_definitions WHERE configuration_id = ? AND revision = ? ORDER BY ordinal ASC'),
        baselineInsert: db.prepare(`INSERT INTO drift_reference_baselines (${BASELINE_COLUMNS}, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
        baselineById: db.prepare(`SELECT ${BASELINE_COLUMNS} FROM drift_reference_baselines WHERE baseline_id = ?`),
        baselinesFor: db.prepare(`SELECT ${BASELINE_COLUMNS} FROM drift_reference_baselines WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        baselineCountFor: db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(baseline_version), 0) AS v FROM drift_reference_baselines WHERE configuration_id = ?'),
        distributionInsert: db.prepare('INSERT INTO drift_baseline_distributions (baseline_id, ordinal, feature_name, feature_type, kind, record_count, valid_count, missing_count, profile) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
        distributionsOf: db.prepare('SELECT feature_name, feature_type, kind, profile FROM drift_baseline_distributions WHERE baseline_id = ? ORDER BY ordinal ASC'),
        windowInsert: db.prepare(`INSERT INTO drift_monitoring_windows (${WINDOW_COLUMNS}, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
        windowByEvaluation: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM drift_monitoring_windows WHERE evaluation_id = ?`),
        windowDuplicate: db.prepare('SELECT evaluation_id FROM drift_monitoring_windows WHERE configuration_id = ? AND configuration_revision = ? AND baseline_id = ? AND source_sha256 = ? AND window_start = ? AND window_end = ?'),
        windowsFor: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM drift_monitoring_windows WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        windowsForConfig: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM drift_monitoring_windows WHERE system_id = ? AND configuration_id = ? ORDER BY seq DESC LIMIT ?`),
        windowCountFor: db.prepare('SELECT COUNT(*) AS n FROM drift_monitoring_windows WHERE system_id = ?'),
        windowCountForConfig: db.prepare('SELECT COUNT(*) AS n FROM drift_monitoring_windows WHERE configuration_id = ?'),
        latestWindowForConfig: db.prepare(`SELECT ${WINDOW_COLUMNS} FROM drift_monitoring_windows WHERE configuration_id = ? ORDER BY seq DESC LIMIT 1`),
        resultInsert: db.prepare(`INSERT INTO drift_feature_results (${RESULT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
        resultsOf: db.prepare(`SELECT ${RESULT_COLUMNS} FROM drift_feature_results WHERE evaluation_id = ? ORDER BY seq ASC`),
        // Latest VALID result per (configuration, feature, metric): insufficient/invalid/failed results are never used.
        latestValidFor: db.prepare(`SELECT ${RESULT_COLUMNS} FROM drift_feature_results WHERE seq IN (
          SELECT MAX(seq) FROM drift_feature_results WHERE system_id = ? AND outcome IN (${list(VALID_OUTCOMES)}) GROUP BY configuration_id, feature_name, metric_id) ORDER BY seq ASC`),
        submission: db.prepare('SELECT submission_key, kind, system_id, fingerprint, record_id FROM drift_monitoring_submissions WHERE submission_key = ?'),
        submissionInsert: db.prepare('INSERT INTO drift_monitoring_submissions (submission_key, kind, system_id, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)'),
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
    const v = toRevision(r, /** @type {any[]} */ (st().featuresOf.all(configurationId, revision)));
    if (!v) throw new StoreError('UNAVAILABLE');
    return v;
  };
  /** @param {string} baselineId @param {boolean} withDistributions */
  const readBaseline = (baselineId, withDistributions) => {
    const r = /** @type {Record<string, unknown> | undefined} */ (st().baselineById.get(baselineId));
    if (!r) return null;
    const b = toBaseline(r);
    if (!b) throw new StoreError('UNAVAILABLE');
    if (!withDistributions) return b;
    const distributions = st().distributionsOf.all(baselineId).map((d) => json(d.profile));
    if (distributions.some((d) => !isObj(d))) throw new StoreError('UNAVAILABLE');
    return { ...b, distributions };
  };
  /** Current view of one configuration: row + current revision + active baseline summary. @param {Record<string, unknown>} c */
  const configView = (c) => {
    const rev = readRevision(String(c.configuration_id), Number(c.current_revision));
    if (!rev) throw new StoreError('UNAVAILABLE');
    const active = c.active_baseline_id === null ? null : readBaseline(String(c.active_baseline_id), false);
    const latestRow = /** @type {Record<string, unknown> | undefined} */ (st().latestWindowForConfig.get(String(c.configuration_id)));
    const latest = latestRow ? toWindow(latestRow) : null;
    return {
      ...rev, revision: Number(c.current_revision), createdAt: String(c.created_at), updatedAt: String(c.updated_at), activeBaselineId: c.active_baseline_id === null ? null : String(c.active_baseline_id),
      activeBaseline: active, latestEvaluation: latest, windowCount: n(st().windowCountForConfig.get(String(c.configuration_id))),
    };
  };
  /** @param {string} systemId @param {string} configurationId */
  const configRow = (systemId, configurationId) => {
    const c = /** @type {Record<string, unknown> | undefined} */ (st().configById.get(configurationId));
    return c && c.system_id === systemId ? c : null;
  };
  /** @param {string} evaluationId @param {boolean} withDetail */
  const readEvaluation = (evaluationId, withDetail) => {
    const w = /** @type {Record<string, unknown> | undefined} */ (st().windowByEvaluation.get(evaluationId));
    if (!w) return null;
    const win = toWindow(w);
    if (!win) throw new StoreError('UNAVAILABLE');
    const results = st().resultsOf.all(evaluationId).map((r) => toResult(r, withDetail));
    if (results.some((r) => r === null)) throw new StoreError('UNAVAILABLE');
    return { ...win, results };
  };
  /**
   * @param {{ submissionKey: string, fingerprint: string, systemId: string, kind: string }} q
   * @returns {null | { outcome: 'submission-conflict' } | { outcome: 'replayed', recordId: string }}
   */
  const replayOf = ({ submissionKey, fingerprint, systemId, kind }) => {
    const prior = /** @type {Record<string, unknown> | undefined} */ (st().submission.get(submissionKey));
    if (!prior) return null;
    if (prior.fingerprint !== fingerprint || prior.system_id !== systemId || prior.kind !== kind) return { outcome: 'submission-conflict' };
    return { outcome: 'replayed', recordId: String(prior.record_id) };
  };
  /** @param {Record<string, any>} rev @param {string} configurationId @param {number} revision @param {string} at @param {string | null} reason @param {boolean} reset */
  const insertRevision = (rev, configurationId, revision, at, reason, reset) => {
    st().revisionInsert.run(configurationId, rev.systemId, revision, rev.modelName, rev.modelVersion, rev.purpose, JSON.stringify(rev.thresholds), JSON.stringify(rev.minimumSamples), rev.numericBins,
      JSON.stringify(rev.methodVersions), rev.schemaFingerprint, reason, reset ? 1 : 0, at);
    rev.features.forEach((/** @type {{ name: string, type: string }} */ f, /** @type {number} */ i) => st().featureInsert.run(configurationId, revision, i, f.name, f.type, distributionMetricFor(f.type).metricId));
  };
  /** Begin an IMMEDIATE transaction and check the system. @param {string} systemId */
  const beginFor = (systemId) => {
    const db = ready();
    try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
    const sys = /** @type {Record<string, unknown> | undefined} */ (st().system.get(systemId));
    return { db, sys };
  };
  /** @param {unknown} e */
  const fail = (e) => { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); };
  /** Read inside a deferred read transaction so every part comes from one snapshot. @template T @param {() => T} fn @returns {T} */
  const read = (fn) => {
    const db = ready();
    try { db.exec('BEGIN'); } catch { throw new StoreError('UNAVAILABLE'); }
    try { return fn(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('UNAVAILABLE'); } finally { rollback(); }
  };

  return {
    /** Replay lookup before any expensive work (re-checked inside the write transaction). @param {{ submissionKey: string, fingerprint: string, systemId: string, kind: string }} q */
    driftReplay(q) { return read(() => replayOf(q)); },

    /** @param {{ systemId: string }} q */
    driftListConfigurations({ systemId }) {
      return read(() => ({ configurations: st().configsFor.all(systemId, DRIFT_LIMITS.configurationsPerSystemMax).map((c) => configView(c)) }));
    },

    /** @param {{ systemId: string, configurationId: string }} q */
    driftConfigurationDetail({ systemId, configurationId }) {
      return read(() => {
        const c = configRow(systemId, configurationId);
        if (!c) return { found: /** @type {const} */ (false) };
        const revisions = st().revisionsFor.all(configurationId, DRIFT_LIMITS.revisionsPerConfigurationMax).map((r) => {
          const v = toRevision(r, /** @type {any[]} */ (st().featuresOf.all(configurationId, Number(r.revision))));
          if (!v) throw new StoreError('UNAVAILABLE');
          return v;
        });
        return { found: /** @type {const} */ (true), configuration: configView(c), revisions };
      });
    },

    /** Current definition and active baseline (with distributions) used by the service BEFORE calculating. @param {{ systemId: string, configurationId: string }} q */
    driftEvaluationContext({ systemId, configurationId }) {
      return read(() => {
        const c = configRow(systemId, configurationId);
        if (!c) return { found: /** @type {const} */ (false) };
        const rev = readRevision(configurationId, Number(c.current_revision));
        if (!rev) throw new StoreError('UNAVAILABLE');
        const baseline = c.active_baseline_id === null ? null : readBaseline(String(c.active_baseline_id), true);
        return { found: /** @type {const} */ (true), revision: rev, currentRevision: Number(c.current_revision), baseline };
      });
    },

    /**
     * @param {{ systemId: string, submissionKey: string, fingerprint: string, build: () => { configurationId: string, at: string, revision: Record<string, any>, modelNameKey: string } }} input
     */
    driftCreateConfiguration({ systemId, submissionKey, fingerprint, build }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'CONFIGURATION_CREATED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const c = configRow(systemId, replay.recordId); if (!c) throw new StoreError('WRITE_FAILED'); const v = configView(c); rollback(); return { outcome: 'replayed', configuration: v }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (n(st().configCountFor.get(systemId)) >= DRIFT_LIMITS.configurationsPerSystemMax) { rollback(); return { outcome: 'capacity' }; }
        const b = build();
        if (st().configNameTaken.get(systemId, b.modelNameKey)) { rollback(); return { outcome: 'duplicate-configuration' }; }
        st().configInsert.run(b.configurationId, systemId, b.modelNameKey, b.at, b.at);
        insertRevision({ ...b.revision, systemId }, b.configurationId, 1, b.at, null, false);
        st().submissionInsert.run(submissionKey, 'CONFIGURATION_CREATED', systemId, fingerprint, b.configurationId, b.at);
        const v = configView(/** @type {any} */ (st().configById.get(b.configurationId)));
        db.exec('COMMIT');
        return { outcome: 'created', configuration: v };
      } catch (e) { return fail(e); }
    },

    /**
     * New revision of a configuration. `decide` receives the current revision and returns the next one.
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, submissionKey: string, fingerprint: string,
     *   decide: (current: Record<string, any>) => ({ outcome: string } | { revision: Record<string, any>, modelNameKey: string, changeReason: string, resetBaseline: boolean, at: string }) }} input
     */
    driftReviseConfiguration({ systemId, configurationId, expectedRevision, submissionKey, fingerprint, decide }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'CONFIGURATION_REVISED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const c = configRow(systemId, configurationId); if (!c || replay.recordId !== configurationId) { rollback(); return { outcome: 'submission-conflict' }; } const v = configView(c); rollback(); return { outcome: 'replayed', configuration: v }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        const c = configRow(systemId, configurationId);
        if (!c) { rollback(); return { outcome: 'configuration-not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (Number(c.current_revision) !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
        if (Number(c.current_revision) >= DRIFT_LIMITS.revisionsPerConfigurationMax) { rollback(); return { outcome: 'capacity' }; }
        const current = readRevision(configurationId, expectedRevision);
        if (!current) throw new StoreError('WRITE_FAILED');
        const d = decide(current);
        if ('outcome' in d) { rollback(); return d; }
        const taken = /** @type {Record<string, unknown> | undefined} */ (st().configNameTaken.get(systemId, d.modelNameKey));
        if (taken && taken.configuration_id !== configurationId) { rollback(); return { outcome: 'duplicate-configuration' }; }
        const next = expectedRevision + 1;
        insertRevision({ ...d.revision, systemId }, configurationId, next, d.at, d.changeReason, d.resetBaseline);
        const res = st().configRevise.run(d.modelNameKey, d.resetBaseline ? null : /** @type {string | null} */ (c.active_baseline_id), d.at, configurationId, systemId, expectedRevision);
        if (Number(res.changes) !== 1) throw new StoreError('WRITE_FAILED');
        st().submissionInsert.run(submissionKey, 'CONFIGURATION_REVISED', systemId, fingerprint, configurationId, d.at);
        const v = configView(/** @type {any} */ (st().configById.get(configurationId)));
        db.exec('COMMIT');
        return { outcome: 'revised', configuration: v };
      } catch (e) { return fail(e); }
    },

    /**
     * Record a baseline (server-calculated distributions) and make it the configuration's active baseline.
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, schemaFingerprint: string, submissionKey: string, fingerprint: string,
     *   build: (version: number) => { baselineId: string, at: string, modelVersion: string, sourceName: string, sourceSha256: string, sourceBytes: number, rowCount: number, ignoredColumns: string[], profiles: Array<Record<string, any>> } }} input
     */
    driftRecordBaseline({ systemId, configurationId, expectedRevision, schemaFingerprint, submissionKey, fingerprint, build }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'BASELINE_RECORDED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const b = readBaseline(replay.recordId, true); if (!b) throw new StoreError('WRITE_FAILED'); rollback(); return { outcome: 'replayed', baseline: b }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        const c = configRow(systemId, configurationId);
        if (!c) { rollback(); return { outcome: 'configuration-not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (Number(c.current_revision) !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
        const rev = readRevision(configurationId, expectedRevision);
        if (!rev || rev.schemaFingerprint !== schemaFingerprint) { rollback(); return { outcome: 'stale' }; }
        const counts = /** @type {any} */ (st().baselineCountFor.get(configurationId));
        if (Number(counts.n) >= DRIFT_LIMITS.baselinesPerConfigurationMax) { rollback(); return { outcome: 'capacity' }; }
        const b = build(Number(counts.v) + 1);
        st().baselineInsert.run(b.baselineId, systemId, configurationId, expectedRevision, Number(counts.v) + 1, b.modelVersion, schemaFingerprint, BASELINE_LABEL, b.sourceName, b.sourceSha256, b.sourceBytes, b.rowCount,
          JSON.stringify(b.ignoredColumns), b.at);
        b.profiles.forEach((p, i) => st().distributionInsert.run(b.baselineId, i, p.featureName, p.featureType, p.kind, p.recordCount, p.validCount, p.missingCount, JSON.stringify(p)));
        if (Number(st().configSetBaseline.run(b.baselineId, b.at, configurationId, systemId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
        st().submissionInsert.run(submissionKey, 'BASELINE_RECORDED', systemId, fingerprint, b.baselineId, b.at);
        const stored = /** @type {any} */ (readBaseline(b.baselineId, true));
        if (!stored || stored.distributions.length !== b.profiles.length) throw new StoreError('WRITE_FAILED');
        db.exec('COMMIT');
        return { outcome: 'created', baseline: stored };
      } catch (e) { return fail(e); }
    },

    /**
     * Record one monitoring window and its server-calculated results (one evaluation).
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, baselineId: string, sourceSha256: string, windowStart: string, windowEnd: string, submissionKey: string, fingerprint: string,
     *   build: () => { windowId: string, evaluationId: string, at: string, modelVersion: string, sourceName: string, sourceBytes: number, recordCount: number, ignoredColumns: string[],
     *     summary: Record<string, any>, thresholds: Record<string, number>, minimumSamples: Record<string, number>, results: Array<Record<string, any>> } }} input
     */
    driftRecordWindow({ systemId, configurationId, expectedRevision, baselineId, sourceSha256, windowStart, windowEnd, submissionKey, fingerprint, build }) {
      const { db, sys } = beginFor(systemId);
      try {
        const replay = replayOf({ submissionKey, fingerprint, systemId, kind: 'WINDOW_EVALUATED' });
        if (replay) { if (replay.outcome === 'submission-conflict') { rollback(); return replay; } const ev = readEvaluation(replay.recordId, true); if (!ev) throw new StoreError('WRITE_FAILED'); rollback(); return { outcome: 'replayed', evaluation: ev }; }
        if (!sys) { rollback(); return { outcome: 'not-found' }; }
        const c = configRow(systemId, configurationId);
        if (!c) { rollback(); return { outcome: 'configuration-not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
        if (Number(c.current_revision) !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
        if (c.active_baseline_id !== baselineId) { rollback(); return { outcome: 'baseline-mismatch' }; }
        const dup = /** @type {Record<string, unknown> | undefined} */ (st().windowDuplicate.get(configurationId, expectedRevision, baselineId, sourceSha256, windowStart, windowEnd));
        if (dup) { rollback(); return { outcome: 'duplicate-window', evaluationId: String(dup.evaluation_id) }; }
        if (n(st().windowCountForConfig.get(configurationId)) >= DRIFT_LIMITS.windowsPerConfigurationMax) { rollback(); return { outcome: 'capacity' }; }
        const w = build();
        st().windowInsert.run(w.windowId, w.evaluationId, systemId, configurationId, expectedRevision, w.modelVersion, baselineId, windowStart, windowEnd, w.sourceName, sourceSha256, w.sourceBytes, w.recordCount,
          JSON.stringify(w.ignoredColumns), w.at, w.summary.evaluationStatus, w.summary.overallStatus, JSON.stringify(w.summary), JSON.stringify(w.thresholds), JSON.stringify(w.minimumSamples));
        for (const r of w.results) {
          st().resultInsert.run(w.evaluationId, w.windowId, systemId, configurationId, expectedRevision, baselineId, r.featureName, r.featureType, r.metricId, r.metricVersion, r.referenceCount, r.currentCount,
            r.referenceMissingRate, r.currentMissingRate, r.score, r.threshold, r.outcome, r.reason, JSON.stringify(r.detail), w.at);
        }
        st().submissionInsert.run(submissionKey, 'WINDOW_EVALUATED', systemId, fingerprint, w.evaluationId, w.at);
        const stored = readEvaluation(w.evaluationId, true);
        if (!stored || stored.results.length !== w.results.length) throw new StoreError('WRITE_FAILED');
        db.exec('COMMIT');
        return { outcome: 'created', evaluation: stored };
      } catch (e) { return fail(e); }
    },

    /** @param {{ systemId: string, limit: number }} q */
    driftListBaselines({ systemId, limit }) {
      return read(() => {
        const active = new Set(st().configsFor.all(systemId, DRIFT_LIMITS.configurationsPerSystemMax).map((c) => c.active_baseline_id).filter((x) => x !== null));
        const baselines = st().baselinesFor.all(systemId, limit).map((r) => { const b = toBaseline(r); if (!b) throw new StoreError('UNAVAILABLE'); return { ...b, active: active.has(b.baselineId) }; });
        return { baselines };
      });
    },

    /** @param {{ systemId: string, baselineId: string }} q */
    driftBaselineDetail({ systemId, baselineId }) {
      return read(() => {
        const b = readBaseline(baselineId, true);
        if (!b || b.systemId !== systemId) return { found: /** @type {const} */ (false) };
        const c = configRow(systemId, b.configurationId);
        return { found: /** @type {const} */ (true), baseline: { ...b, active: !!c && c.active_baseline_id === baselineId } };
      });
    },

    /** Newest-first bounded evaluation history (summaries + results without per-bin detail). @param {{ systemId: string, configurationId: string | null, limit: number }} q */
    driftListEvaluations({ systemId, configurationId, limit }) {
      return read(() => {
        const rows = configurationId ? st().windowsForConfig.all(systemId, configurationId, limit) : st().windowsFor.all(systemId, limit);
        const evaluations = rows.map((r) => { const ev = readEvaluation(String(r.evaluation_id), false); if (!ev) throw new StoreError('UNAVAILABLE'); return ev; });
        return { evaluations, total: n(st().windowCountFor.get(systemId)) };
      });
    },

    /** @param {{ systemId: string, evaluationId: string }} q */
    driftEvaluationDetail({ systemId, evaluationId }) {
      return read(() => {
        const ev = readEvaluation(evaluationId, true);
        if (!ev || ev.systemId !== systemId) return { found: /** @type {const} */ (false) };
        const baseline = readBaseline(ev.baselineId, false);
        const revision = readRevision(ev.configurationId, ev.configurationRevision);
        return { found: /** @type {const} */ (true), evaluation: ev, baseline, revision };
      });
    },

    /**
     * QUICKWIN-16 integration — called INSIDE the monitoring evaluation transaction. Returns, per
     * configuration and currently configured feature/metric, the latest VALID stored result (never
     * insufficient / invalid / failed ones) with the references an alert must retain. No dataset is read.
     * @param {string} systemId
     */
    driftStateForMonitoring(systemId) {
      const configs = st().configsFor.all(systemId, DRIFT_LIMITS.configurationsPerSystemMax);
      // QUICKWIN-18 hardening (QW17 provider): fail closed when the bounded read missed stored configurations —
      // their results would otherwise look "not configured" and their drift alerts would be cleared.
      // Configurations are never deleted, so any shortfall is unreadable state. Calculations are unchanged.
      if (n(st().configCountFor.get(systemId)) !== configs.length) throw new StoreError('UNAVAILABLE');
      /** @type {Map<string, Record<string, any>>} */
      const current = new Map();
      for (const c of configs) {
        const rev = readRevision(String(c.configuration_id), Number(c.current_revision));
        if (!rev) throw new StoreError('UNAVAILABLE');
        current.set(String(c.configuration_id), rev);
      }
      /** @type {Map<string, Record<string, any> | null>} */
      const windows = new Map();
      const results = [];
      for (const row of st().latestValidFor.all(systemId)) {
        const r = toResult(row, false);
        if (!r) throw new StoreError('UNAVAILABLE');
        const rev = current.get(String(row.configuration_id));
        if (!rev) throw new StoreError('UNAVAILABLE'); // QUICKWIN-18 hardening: a result of an unread configuration is never "no findings"
        if (!rev.features.some((/** @type {any} */ f) => f.name === r.featureName && f.type === r.featureType)) continue; // feature no longer configured (QW17 semantics, unchanged)
        if (!windows.has(r.evaluationId)) { const w = /** @type {Record<string, unknown> | undefined} */ (st().windowByEvaluation.get(r.evaluationId)); windows.set(r.evaluationId, w ? toWindow(w) : null); }
        const w = windows.get(r.evaluationId);
        if (!w) throw new StoreError('UNAVAILABLE');
        results.push({ ...r, configurationId: String(row.configuration_id), configurationRevision: Number(row.configuration_revision), baselineId: String(row.baseline_id),
          modelName: rev.modelName, modelVersion: w.modelVersion, windowStart: w.windowStart, windowEnd: w.windowEnd, sourceSha256: w.sourceSha256 });
      }
      return { results };
    },
  };
}
