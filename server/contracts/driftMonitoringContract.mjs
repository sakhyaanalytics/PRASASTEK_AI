/**
 * QUICKWIN-17 — model & data drift monitoring contract for locally registered AI systems.
 *
 * A drift monitoring CONFIGURATION names the monitored model and version and explicitly lists the
 * monitored columns: input features (Numeric / Categorical) and, optionally, recorded model predictions
 * (Numeric Prediction / Categorical Prediction). Nothing is inferred from column names: a column is a
 * prediction only when it is configured as one, and no column is ever classified as a protected
 * attribute or identifier. Configurations are revision-controlled; every revision is retained and every
 * baseline, window and result records the revision it was produced under, so a later change never
 * reinterprets an earlier result.
 *
 * A RECORDED MONITORING BASELINE is a bounded synthetic reference dataset (CSV text) whose per-feature
 * distributions are calculated by the server. It is "recorded", never "approved": no authenticated
 * approval exists in this build. Only aggregate distributions, counts and a SHA-256 digest of the
 * submitted text are stored — individual rows are not retained.
 *
 * A MONITORING WINDOW is a current dataset for a stated period. It is evaluated immediately against the
 * configuration's active baseline (PSI for numeric columns, Jensen–Shannon divergence for categorical
 * columns, missing-value rate shift for every column). Scores, outcomes, ids and timestamps are decided by
 * the server and can never be supplied.
 *
 * Drift monitoring is observational: it never changes a risk decision, control mapping, evidence record,
 * governance review, owner, lifecycle stage or authorization (which stays UNKNOWN), never retrains or
 * deploys anything and never claims noncompliance. Performance / concept drift is NOT evaluated because no
 * verified ground-truth outcomes exist.
 */
import { FORBIDDEN_CHARS, normalizeText, REGISTERED_ID_PATTERN, isRevision } from './systemRegistrationContract.mjs';
import { METRICS, OUTCOMES, VALID_OUTCOMES, NUMERIC_TYPES, CATEGORICAL_TYPES, PSI_ZERO_PROPORTION_FLOOR, JSD_LOG_BASE } from '../domain/driftStatistics.mjs';

export { METRICS, OUTCOMES, VALID_OUTCOMES, NUMERIC_TYPES, CATEGORICAL_TYPES };

export const FEATURE_TYPES = Object.freeze(['NUMERIC', 'CATEGORICAL', 'NUMERIC_PREDICTION', 'CATEGORICAL_PREDICTION']);
export const PREDICTION_TYPES = Object.freeze(['NUMERIC_PREDICTION', 'CATEGORICAL_PREDICTION']);
export const EVALUATION_STATUSES = Object.freeze(['COMPLETED', 'PARTIAL', 'NOT_EVALUABLE']);
export const OVERALL_STATUSES = Object.freeze(['NO_DRIFT_DETECTED', 'DRIFT_THRESHOLD_EXCEEDED', 'PARTIALLY_EVALUATED', 'INSUFFICIENT_DATA', 'INVALID_INPUT', 'EVALUATION_FAILED']);
export const BASELINE_LABEL = 'RECORDED_MONITORING_BASELINE';
export const IDENTITY_STATUS = 'NOT_RECORDED_UNVERIFIED';

/** Distribution metric of a feature type (missing-value rate shift applies to every type). @param {string} type */
export const distributionMetricFor = (type) => (NUMERIC_TYPES.includes(type) ? METRICS.PSI : METRICS.JSD);

export const DEFAULT_THRESHOLDS = Object.freeze({ psi: 0.2, jsd: 0.1, missingRateShift: 0.1 });
export const THRESHOLD_RANGES = Object.freeze({ psi: Object.freeze({ min: 0.01, max: 10 }), jsd: Object.freeze({ min: 0.001, max: 1 }), missingRateShift: Object.freeze({ min: 0.001, max: 1 }) });
export const DEFAULT_MINIMUM_SAMPLES = Object.freeze({ baseline: 100, window: 100 });
export const MINIMUM_SAMPLES_RANGE = Object.freeze({ min: 30, max: 10000 });
export const DEFAULT_NUMERIC_BINS = 10;
export const NUMERIC_BINS_RANGE = Object.freeze({ min: 4, max: 20 });

export const DRIFT_LIMITS = Object.freeze({
  featuresMax: 20,
  predictionFeaturesMax: 5,
  configurationsPerSystemMax: 5,
  revisionsPerConfigurationMax: 100,
  baselinesPerConfigurationMax: 50,
  windowsPerConfigurationMax: 500,
  datasetMaxChars: 1_000_000,
  datasetMaxRows: 10_000,
  datasetMaxColumns: 50,
  cellMaxChars: 200,
  categoryMax: 20,
  categoryMaxWindow: 50,
  unseenListMax: 20,
  evaluationListDefault: 20,
  evaluationListMax: 50,
  windowSpanMaxDays: 366,
  windowFutureToleranceMs: 24 * 60 * 60 * 1000,
});
/** Whole request body bound for dataset uploads, enforced BEFORE and WHILE the body is read. */
export const DRIFT_MAX_REQUEST_BYTES = DRIFT_LIMITS.datasetMaxChars * 2 + 16 * 1024;

export const CONFIGURATION_ID_PATTERN = /^DMC-[0-9A-F]{16}$/;
export const BASELINE_ID_PATTERN = /^DMB-[0-9A-F]{16}$/;
export const WINDOW_ID_PATTERN = /^DMW-[0-9A-F]{16}$/;
export const EVALUATION_ID_PATTERN = /^DME-[0-9A-F]{16}$/;
export const FEATURE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
export const MODEL_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WINDOW_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?Z$/;
const SOURCE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,95}\.csv$/i;
export const TEXT_LIMITS = Object.freeze({ modelName: Object.freeze({ min: 2, max: 100 }), purpose: Object.freeze({ min: 10, max: 500 }), changeReason: Object.freeze({ min: 5, max: 300 }) });

export const DRIFT_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  controlStatusEffect: 'NONE',
  evidenceEffect: 'NONE',
  reviewEffect: 'NONE',
  lifecycleEffect: 'NONE',
  retrainingEffect: 'NONE',
  deploymentEffect: 'NONE',
  actorIdentity: 'UNVERIFIED',
  meaning: 'A drift result reports that an internal distribution-comparison metric met or exceeded a configured demonstration threshold. It is not proof of model failure, unsafe behaviour, unfairness, concept drift, business impact or regulatory noncompliance.',
  thresholds: 'Thresholds are internal monitoring settings for this demonstration (illustrative defaults PSI ≥ 0.20, JSD ≥ 0.10, missing-rate shift ≥ 0.10). They are not universal statistical or regulatory standards and require calibration to the use case.',
  performanceDrift: 'Performance drift — Not evaluated: ground-truth outcomes unavailable',
  baseline: 'A Recorded Monitoring Baseline is a reference dataset recorded by an unverified local user. It is not a governance-approved baseline.',
});
export const PERFORMANCE_DRIFT = Object.freeze({ status: 'NOT_EVALUATED', label: DRIFT_BOUNDARY.performanceDrift, reason: 'ground-truth outcomes unavailable' });

export const METHODS = Object.freeze({
  PSI: Object.freeze({ ...METRICS.PSI, appliesTo: Object.freeze(['NUMERIC', 'NUMERIC_PREDICTION']), formula: 'PSI = Σ (current proportion − reference proportion) × ln(current proportion / reference proportion)',
    binning: 'Bins are derived from the recorded baseline only: one bin below the baseline minimum, up to N nearest-rank quantile bins covering [min, max], one bin above the baseline maximum. The same bins are reused for every window.',
    smoothing: `A zero proportion is replaced by ${PSI_ZERO_PROPORTION_FLOOR} in both factors of its term (no renormalisation), so the result is always finite.` }),
  JSD: Object.freeze({ ...METRICS.JSD, appliesTo: Object.freeze(['CATEGORICAL', 'CATEGORICAL_PREDICTION']), formula: 'JSD = ½ KL(P‖M) + ½ KL(Q‖M), M = ½ (P + Q), logarithm base 2, so 0 ≤ JSD ≤ 1',
    logBase: JSD_LOG_BASE, unseen: 'Categories absent from the baseline are kept as separate categories with a reference proportion of 0.' }),
  MISSING_RATE_SHIFT: Object.freeze({ ...METRICS.MISSING_RATE_SHIFT, appliesTo: FEATURE_TYPES, formula: 'Missing-rate shift = |current missing rate − baseline missing rate| (a missing value is an empty cell)' }),
});

export const DRIFT_PROVENANCE = Object.freeze({
  label: 'Model & Data Drift Monitoring',
  storage: 'local-sqlite-database',
  durability: 'Configurations (all revisions), recorded baselines, monitoring windows and per-feature results are written in single transactions to the local SQLite registry database and retained across API restarts.',
  retention: 'Only aggregate per-feature distributions, counts, statistics and a SHA-256 digest of each submitted dataset are stored. Individual data rows are not retained. Columns that are not configured are ignored and not stored. Use synthetic data only.',
  limitations: 'Statistics are calculated by the local API from the datasets supplied by an unverified local user; the data source is not verified. Ordinary SQLite history: not tamper-proof or audit-certified.',
});

export const DRIFT_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: Object.freeze({ code: 'DRIFT_MONITORING_INVALID_INPUT', status: 400, message: 'The drift monitoring request has invalid or missing fields.' }),
  INVALID_SYSTEM_ID: Object.freeze({ code: 'DRIFT_MONITORING_INVALID_SYSTEM_ID', status: 400, message: 'The AI system identifier is not a valid locally registered system identifier.' }),
  INVALID_DATASET: Object.freeze({ code: 'DRIFT_MONITORING_INVALID_DATASET', status: 400, message: 'The dataset could not be accepted. Nothing was recorded.' }),
  INSUFFICIENT_BASELINE: Object.freeze({ code: 'DRIFT_MONITORING_INSUFFICIENT_BASELINE_DATA', status: 400, message: 'The reference dataset does not contain enough valid values to record a monitoring baseline. Nothing was recorded.' }),
  SCHEMA_MISMATCH: Object.freeze({ code: 'DRIFT_MONITORING_SCHEMA_MISMATCH', status: 400, message: 'The dataset does not contain every configured feature column. Nothing was recorded.' }),
  RESULT_NOT_ACCEPTED: Object.freeze({ code: 'DRIFT_MONITORING_RESULT_NOT_ACCEPTED', status: 400, message: 'Drift scores, distributions, outcomes, identifiers and timestamps are calculated by the server from the supplied data and cannot be supplied.' }),
  ACTOR_NOT_ACCEPTED: Object.freeze({ code: 'DRIFT_MONITORING_ACTOR_NOT_ACCEPTED', status: 400, message: 'An actor identity cannot be supplied: no verified identity exists in this build, so drift monitoring records are unverified.' }),
  APPROVAL_NOT_ACCEPTED: Object.freeze({ code: 'DRIFT_MONITORING_APPROVAL_NOT_ACCEPTED', status: 400, message: 'Approval, authorization and verification fields cannot be supplied: a recorded monitoring baseline is not an approved baseline and drift monitoring never grants authorization.' }),
  LOCAL_ONLY: Object.freeze({ code: 'DRIFT_MONITORING_LOCAL_ONLY', status: 403, message: 'Drift monitoring is restricted to local loopback clients in this demonstration (no verified identity exists).' }),
  FIXTURE_READ_ONLY: Object.freeze({ code: 'DRIFT_MONITORING_FIXTURE_READ_ONLY', status: 403, message: 'Synthetic fixture systems are read-only; drift monitoring is available for locally registered systems only.' }),
  NOT_FOUND: Object.freeze({ code: 'DRIFT_MONITORING_SYSTEM_NOT_FOUND', status: 404, message: 'No locally registered AI system has this identifier.' }),
  CONFIGURATION_NOT_FOUND: Object.freeze({ code: 'DRIFT_MONITORING_CONFIGURATION_NOT_FOUND', status: 404, message: 'No drift monitoring configuration with this identifier exists for this AI system.' }),
  BASELINE_NOT_FOUND: Object.freeze({ code: 'DRIFT_MONITORING_BASELINE_NOT_FOUND', status: 404, message: 'No recorded monitoring baseline with this identifier exists for this AI system.' }),
  EVALUATION_NOT_FOUND: Object.freeze({ code: 'DRIFT_MONITORING_EVALUATION_NOT_FOUND', status: 404, message: 'No drift evaluation with this identifier exists for this AI system.' }),
  METHOD_NOT_ALLOWED: Object.freeze({ code: 'DRIFT_MONITORING_METHOD_NOT_ALLOWED', status: 405, message: 'This method is not supported for this resource.' }),
  STALE_REVISION: Object.freeze({ code: 'DRIFT_MONITORING_STALE_REVISION', status: 409, message: 'The monitoring configuration changed after you opened it. Review the latest configuration before trying again.' }),
  MODEL_VERSION_MISMATCH: Object.freeze({ code: 'DRIFT_MONITORING_MODEL_VERSION_MISMATCH', status: 409, message: 'The declared model version does not match the monitored model version of the current configuration. Nothing was evaluated.' }),
  NO_ACTIVE_BASELINE: Object.freeze({ code: 'DRIFT_MONITORING_NO_ACTIVE_BASELINE', status: 409, message: 'This configuration has no recorded monitoring baseline compatible with its current features and model version. Record a baseline first.' }),
  BASELINE_MISMATCH: Object.freeze({ code: 'DRIFT_MONITORING_BASELINE_MISMATCH', status: 409, message: 'The referenced baseline is not the active recorded baseline of this configuration. Nothing was evaluated.' }),
  DUPLICATE_WINDOW: Object.freeze({ code: 'DRIFT_MONITORING_DUPLICATE_WINDOW', status: 409, message: 'This dataset was already evaluated for the same period, configuration revision and baseline. The existing evaluation was kept.' }),
  DUPLICATE_CONFIGURATION: Object.freeze({ code: 'DRIFT_MONITORING_DUPLICATE_CONFIGURATION', status: 409, message: 'A drift monitoring configuration for this model name already exists for this AI system.' }),
  RETIRED: Object.freeze({ code: 'DRIFT_MONITORING_SYSTEM_RETIRED', status: 409, message: 'Retired AI systems are kept read-only; drift monitoring cannot be changed.' }),
  SUBMISSION_CONFLICT: Object.freeze({ code: 'DRIFT_MONITORING_SUBMISSION_CONFLICT', status: 409, message: 'This submission key was already used for a different request.' }),
  CAPACITY: Object.freeze({ code: 'DRIFT_MONITORING_CAPACITY', status: 409, message: 'The demonstration limit for drift monitoring records has been reached. Nothing was saved.' }),
  REQUEST_TOO_LARGE: Object.freeze({ code: 'DRIFT_MONITORING_REQUEST_TOO_LARGE', status: 413, message: `The request is larger than the demonstration limit (dataset at most ${DRIFT_LIMITS.datasetMaxChars} characters). Nothing was recorded.` }),
  UNSUPPORTED_MEDIA_TYPE: Object.freeze({ code: 'DRIFT_MONITORING_UNSUPPORTED_MEDIA_TYPE', status: 415, message: 'Requests must be sent as application/json.' }),
  UNAVAILABLE: Object.freeze({ code: 'DRIFT_MONITORING_UNAVAILABLE', status: 503, message: 'Drift monitoring storage is unavailable. Nothing was changed.' }),
  WRITE_FAILED: Object.freeze({ code: 'DRIFT_MONITORING_WRITE_FAILED', status: 503, message: 'The drift monitoring record could not be durably saved. Nothing was changed.' }),
});
const E = DRIFT_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} DriftErrorShape */

// ---- forged-field detection -----------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'role', 'actorVerification', 'actorIdentity', 'identityStatus'];
const APPROVAL_KEYS = ['approved', 'approvedBy', 'approval', 'approvalStatus', 'authorized', 'authorization', 'authorizationStatus', 'governanceApproved', 'verified', 'verification', 'certified', 'baselineApproved', 'label'];
const RESULT_KEYS = ['score', 'scores', 'psi', 'jsd', 'metricValue', 'metricValues', 'metrics', 'outcome', 'outcomes', 'result', 'results', 'evaluation', 'evaluations', 'evaluationId', 'evaluationStatus',
  'overallStatus', 'status', 'drift', 'driftDetected', 'driftScore', 'distribution', 'distributions', 'profile', 'profiles', 'statistics', 'summary', 'bins', 'histogram', 'categories', 'proportions',
  'windowId', 'configurationRevision', 'revision', 'createdAt', 'updatedAt', 'recordedAt', 'submittedAt', 'evaluatedAt', 'sha256', 'sourceSha256', 'rowCount', 'recordCount', 'methodVersions', 'schemaFingerprint', 'activeBaselineId', 'systemId'];

/**
 * @param {Record<string, unknown>} b @param {readonly string[]} allowed
 * @returns {{ error: DriftErrorShape, errors: Record<string, string> } | null}
 */
function refuseUnknown(b, allowed) {
  const unknown = Object.keys(b).filter((k) => !allowed.includes(k));
  if (!unknown.length) return null;
  if (unknown.some((k) => ACTOR_KEYS.includes(k))) return { error: E.ACTOR_NOT_ACCEPTED, errors: { actor: E.ACTOR_NOT_ACCEPTED.message } };
  if (unknown.some((k) => APPROVAL_KEYS.includes(k))) return { error: E.APPROVAL_NOT_ACCEPTED, errors: { approval: E.APPROVAL_NOT_ACCEPTED.message } };
  if (unknown.some((k) => RESULT_KEYS.includes(k))) return { error: E.RESULT_NOT_ACCEPTED, errors: { result: E.RESULT_NOT_ACCEPTED.message } };
  return { error: E.INVALID_INPUT, errors: { form: `Unsupported field(s): ${unknown.slice(0, 5).join(', ')}.` } };
}
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {Record<string, string>} errors @param {DriftErrorShape} [error] */
const invalid = (errors, error = E.INVALID_INPUT) => ({ ok: /** @type {const} */ (false), error, fieldErrors: errors });

/** @param {unknown} v @param {{ min: number, max: number }} lim @param {boolean} multiline @param {string} label */
function text(v, lim, multiline, label) {
  if (typeof v !== 'string') return { error: `${label} is required.` };
  if (v.length > lim.max * 4) return { error: `${label} must be at most ${lim.max} characters.` };
  if (FORBIDDEN_CHARS.test(v)) return { error: `${label} contains unsupported control characters.` };
  const t = normalizeText(v, multiline);
  if (t.length < lim.min) return { error: `${label} must be at least ${lim.min} characters.` };
  if (t.length > lim.max) return { error: `${label} must be at most ${lim.max} characters.` };
  return { value: t };
}

/** @param {unknown} v */
function validateFeatures(v) {
  if (!Array.isArray(v) || v.length === 0) return { error: 'At least one monitored feature is required.' };
  if (v.length > DRIFT_LIMITS.featuresMax) return { error: `At most ${DRIFT_LIMITS.featuresMax} monitored features are supported.` };
  /** @type {Array<{ name: string, type: string }>} */
  const out = [];
  const seen = new Set();
  for (let i = 0; i < v.length; i++) {
    const f = v[i];
    if (!isObj(f) || Object.keys(f).some((k) => k !== 'name' && k !== 'type')) return { error: `Feature ${i + 1} must contain only a name and a type (no inferred roles, scores or flags).` };
    const name = typeof f.name === 'string' ? f.name.trim() : '';
    if (!FEATURE_NAME_PATTERN.test(name)) return { error: `Feature ${i + 1}: the name must start with a letter or underscore and contain only letters, digits and underscores (at most 48).` };
    if (!FEATURE_TYPES.includes(/** @type {string} */ (f.type))) return { error: `Feature “${name}”: unsupported feature type. Supported: Numeric, Categorical, Numeric Prediction, Categorical Prediction.` };
    if (seen.has(name.toLowerCase())) return { error: `Feature “${name}” is defined more than once.` };
    seen.add(name.toLowerCase());
    out.push({ name, type: /** @type {string} */ (f.type) });
  }
  if (!out.some((f) => !PREDICTION_TYPES.includes(f.type))) return { error: 'At least one input feature (Numeric or Categorical) is required; prediction outputs alone are not monitored.' };
  if (out.filter((f) => PREDICTION_TYPES.includes(f.type)).length > DRIFT_LIMITS.predictionFeaturesMax) return { error: `At most ${DRIFT_LIMITS.predictionFeaturesMax} prediction outputs are supported.` };
  return { value: out };
}

/** @param {unknown} v */
function validateThresholds(v) {
  if (v === undefined) return { value: { ...DEFAULT_THRESHOLDS } };
  if (!isObj(v)) return { error: 'Thresholds must be an object with psi, jsd and missingRateShift.' };
  const t = /** @type {Record<string, unknown>} */ (v);
  if (Object.keys(t).some((k) => !['psi', 'jsd', 'missingRateShift'].includes(k))) return { error: 'Only psi, jsd and missingRateShift thresholds are supported.' };
  /** @type {Record<string, number>} */
  const out = {};
  for (const k of /** @type {const} */ (['psi', 'jsd', 'missingRateShift'])) {
    const x = t[k] === undefined ? DEFAULT_THRESHOLDS[k] : t[k];
    const r = THRESHOLD_RANGES[k];
    if (typeof x !== 'number' || !Number.isFinite(x) || x < r.min || x > r.max) return { error: `The ${k} threshold must be a number between ${r.min} and ${r.max}.` };
    out[k] = x;
  }
  return { value: /** @type {{ psi: number, jsd: number, missingRateShift: number }} */ (out) };
}

/** @param {unknown} v */
function validateMinimumSamples(v) {
  if (v === undefined) return { value: { ...DEFAULT_MINIMUM_SAMPLES } };
  if (!isObj(v)) return { error: 'Minimum samples must be an object with baseline and window.' };
  const m = /** @type {Record<string, unknown>} */ (v);
  if (Object.keys(m).some((k) => k !== 'baseline' && k !== 'window')) return { error: 'Only baseline and window minimum samples are supported.' };
  /** @type {Record<string, number>} */
  const out = {};
  for (const k of /** @type {const} */ (['baseline', 'window'])) {
    const x = m[k] === undefined ? DEFAULT_MINIMUM_SAMPLES[k] : m[k];
    if (!Number.isSafeInteger(x) || /** @type {number} */ (x) < MINIMUM_SAMPLES_RANGE.min || /** @type {number} */ (x) > MINIMUM_SAMPLES_RANGE.max) return { error: `The ${k} minimum sample size must be a whole number between ${MINIMUM_SAMPLES_RANGE.min} and ${MINIMUM_SAMPLES_RANGE.max}.` };
    out[k] = /** @type {number} */ (x);
  }
  return { value: /** @type {{ baseline: number, window: number }} */ (out) };
}

/** @param {unknown} v */
function validateBins(v) {
  if (v === undefined) return { value: DEFAULT_NUMERIC_BINS };
  if (!Number.isSafeInteger(v) || /** @type {number} */ (v) < NUMERIC_BINS_RANGE.min || /** @type {number} */ (v) > NUMERIC_BINS_RANGE.max) return { error: `The number of numeric bins must be a whole number between ${NUMERIC_BINS_RANGE.min} and ${NUMERIC_BINS_RANGE.max}.` };
  return { value: /** @type {number} */ (v) };
}

/** @param {unknown} v */
const modelVersion = (v) => (typeof v === 'string' && MODEL_VERSION_PATTERN.test(v) ? { value: v } : { error: 'Model version must be 1–40 characters: letters, digits and . _ + - (starting with a letter or digit).' });
/** @param {unknown} v */
const submissionKey = (v) => (typeof v === 'string' && SUBMISSION_KEY_PATTERN.test(v) ? { value: v } : { error: 'Submission key must be a lowercase UUID.' });

/**
 * @typedef {{ modelName: string, modelVersion: string, purpose: string, features: Array<{ name: string, type: string }>, thresholds: { psi: number, jsd: number, missingRateShift: number },
 *   minimumSamples: { baseline: number, window: number }, numericBins: number }} ConfigurationDefinition
 */

const CREATE_KEYS = ['modelName', 'modelVersion', 'purpose', 'features', 'thresholds', 'minimumSamples', 'numericBins', 'submissionKey'];
/** POST …/drift-monitoring/configurations. @param {unknown} body */
export function validateCreateConfigurationRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, CREATE_KEYS);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const name = text(b.modelName, TEXT_LIMITS.modelName, false, 'Model name');
  const version = modelVersion(b.modelVersion);
  const purpose = text(b.purpose, TEXT_LIMITS.purpose, true, 'Monitoring purpose');
  const features = validateFeatures(b.features);
  const thresholds = validateThresholds(b.thresholds);
  const samples = validateMinimumSamples(b.minimumSamples);
  const bins = validateBins(b.numericBins);
  const key = submissionKey(b.submissionKey);
  for (const [k, r] of /** @type {Array<[string, { error?: string }]>} */ (Object.entries({ modelName: name, modelVersion: version, purpose, features, thresholds, minimumSamples: samples, numericBins: bins, submissionKey: key }))) if (r.error) errors[k] = r.error;
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { definition: /** @type {ConfigurationDefinition} */ ({ modelName: /** @type {string} */ (name.value), modelVersion: /** @type {string} */ (version.value), purpose: /** @type {string} */ (purpose.value),
    features: /** @type {any} */ (features.value), thresholds: /** @type {any} */ (thresholds.value), minimumSamples: /** @type {any} */ (samples.value), numericBins: /** @type {number} */ (bins.value) }), submissionKey: /** @type {string} */ (key.value) } };
}

const UPDATE_FIELDS = ['modelName', 'modelVersion', 'purpose', 'features', 'thresholds', 'minimumSamples', 'numericBins'];
const UPDATE_KEYS = [...UPDATE_FIELDS, 'expectedRevision', 'changeReason', 'submissionKey'];
/**
 * PATCH …/configurations/{id}: a NEW revision with the supplied changes applied to the current definition.
 * @param {unknown} body
 */
export function validateUpdateConfigurationRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, UPDATE_KEYS);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  /** @type {Record<string, unknown>} */
  const changes = {};
  if (!UPDATE_FIELDS.some((k) => b[k] !== undefined)) errors.form = 'Provide at least one configuration change.';
  if (b.modelName !== undefined) { const r = text(b.modelName, TEXT_LIMITS.modelName, false, 'Model name'); if (r.error) errors.modelName = r.error; else changes.modelName = r.value; }
  if (b.modelVersion !== undefined) { const r = modelVersion(b.modelVersion); if (r.error) errors.modelVersion = r.error; else changes.modelVersion = r.value; }
  if (b.purpose !== undefined) { const r = text(b.purpose, TEXT_LIMITS.purpose, true, 'Monitoring purpose'); if (r.error) errors.purpose = r.error; else changes.purpose = r.value; }
  if (b.features !== undefined) { const r = validateFeatures(b.features); if (r.error) errors.features = r.error; else changes.features = r.value; }
  if (b.thresholds !== undefined) { const r = validateThresholds(b.thresholds); if (r.error) errors.thresholds = r.error; else changes.thresholds = r.value; }
  if (b.minimumSamples !== undefined) { const r = validateMinimumSamples(b.minimumSamples); if (r.error) errors.minimumSamples = r.error; else changes.minimumSamples = r.value; }
  if (b.numericBins !== undefined) { const r = validateBins(b.numericBins); if (r.error) errors.numericBins = r.error; else changes.numericBins = r.value; }
  if (!isRevision(b.expectedRevision)) errors.expectedRevision = 'The expected configuration revision is required.';
  const reason = text(b.changeReason, TEXT_LIMITS.changeReason, true, 'Change reason');
  if (reason.error) errors.changeReason = reason.error;
  const key = submissionKey(b.submissionKey);
  if (key.error) errors.submissionKey = key.error;
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { changes, expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value), submissionKey: /** @type {string} */ (key.value) } };
}

/** @param {unknown} v */
function sourceName(v) {
  if (v === undefined) return { value: 'dataset.csv' };
  if (typeof v !== 'string') return { error: 'The data source name must be text.' };
  // Display name only — reduced to its last path segment and never used as a filesystem path.
  const base = v.split(/[\\/]/).pop()?.trim() ?? '';
  if (!SOURCE_NAME_PATTERN.test(base) || base.includes('..')) return { error: 'The data source must be a .csv file name of letters, digits, spaces, dots, underscores or hyphens (at most 100 characters).' };
  return { value: base };
}
/** @param {unknown} v */
function dataset(v) {
  if (typeof v !== 'string' || v.length === 0) return { error: 'The dataset (CSV text) is required.' };
  if (v.length > DRIFT_LIMITS.datasetMaxChars) return { error: `The dataset must be at most ${DRIFT_LIMITS.datasetMaxChars} characters.`, tooLarge: true };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v)) return { error: 'The dataset contains binary or control characters; only plain CSV text is accepted.' };
  return { value: v };
}

const BASELINE_KEYS = ['configurationId', 'expectedConfigurationRevision', 'modelVersion', 'sourceName', 'dataset', 'submissionKey'];
/** POST …/drift-monitoring/baselines. @param {unknown} body */
export function validateBaselineRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, BASELINE_KEYS);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof b.configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(b.configurationId)) errors.configurationId = 'A valid monitoring configuration identifier is required.';
  if (!isRevision(b.expectedConfigurationRevision)) errors.expectedConfigurationRevision = 'The expected configuration revision is required.';
  const version = modelVersion(b.modelVersion); if (version.error) errors.modelVersion = version.error;
  const src = sourceName(b.sourceName); if (src.error) errors.sourceName = src.error;
  const data = dataset(b.dataset); if (data.error) errors.dataset = data.error;
  const key = submissionKey(b.submissionKey); if (key.error) errors.submissionKey = key.error;
  if (Object.keys(errors).length) return invalid(errors, data.tooLarge ? E.REQUEST_TOO_LARGE : E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { configurationId: /** @type {string} */ (b.configurationId), expectedConfigurationRevision: /** @type {number} */ (b.expectedConfigurationRevision),
    modelVersion: /** @type {string} */ (version.value), sourceName: /** @type {string} */ (src.value), dataset: /** @type {string} */ (data.value), submissionKey: /** @type {string} */ (key.value) } };
}

/**
 * Strict UTC timestamp (minutes, optional seconds and milliseconds) that must denote a real calendar time.
 * @param {unknown} v @returns {string | null} normalised ISO string with milliseconds
 */
export function parseWindowTime(v) {
  if (typeof v !== 'string') return null;
  const m = WINDOW_TIME_PATTERN.exec(v);
  if (!m) return null;
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  const iso = new Date(t).toISOString();
  // Reject impossible dates such as 2026-02-30 that Date would silently roll over.
  if (iso.slice(0, 16) !== `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`) return null;
  return iso;
}

const WINDOW_KEYS = ['configurationId', 'expectedConfigurationRevision', 'baselineId', 'modelVersion', 'windowStart', 'windowEnd', 'sourceName', 'dataset', 'submissionKey'];
/** POST …/drift-monitoring/windows. @param {unknown} body @param {Date} now */
export function validateWindowRequest(body, now) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, WINDOW_KEYS);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof b.configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(b.configurationId)) errors.configurationId = 'A valid monitoring configuration identifier is required.';
  if (!isRevision(b.expectedConfigurationRevision)) errors.expectedConfigurationRevision = 'The expected configuration revision is required.';
  if (typeof b.baselineId !== 'string' || !BASELINE_ID_PATTERN.test(b.baselineId)) errors.baselineId = 'The identifier of the recorded baseline to evaluate against is required.';
  const version = modelVersion(b.modelVersion); if (version.error) errors.modelVersion = version.error;
  const start = parseWindowTime(b.windowStart), end = parseWindowTime(b.windowEnd);
  if (!start) errors.windowStart = 'The monitoring window start must be a valid UTC date-time (e.g. 2026-11-01T00:00:00Z).';
  if (!end) errors.windowEnd = 'The monitoring window end must be a valid UTC date-time (e.g. 2026-11-08T00:00:00Z).';
  if (start && end) {
    const s = Date.parse(start), e = Date.parse(end);
    if (s >= e) errors.windowEnd = 'The monitoring window must end after it starts.';
    else if (e - s > DRIFT_LIMITS.windowSpanMaxDays * 86400000) errors.windowEnd = `A monitoring window may span at most ${DRIFT_LIMITS.windowSpanMaxDays} days.`;
    else if (s < Date.parse('2000-01-01T00:00:00.000Z')) errors.windowStart = 'The monitoring window must start in the year 2000 or later.';
    else if (e > now.getTime() + DRIFT_LIMITS.windowFutureToleranceMs) errors.windowEnd = 'The monitoring window cannot end more than one day in the future.';
  }
  const src = sourceName(b.sourceName); if (src.error) errors.sourceName = src.error;
  const data = dataset(b.dataset); if (data.error) errors.dataset = data.error;
  const key = submissionKey(b.submissionKey); if (key.error) errors.submissionKey = key.error;
  if (Object.keys(errors).length) return invalid(errors, data.tooLarge ? E.REQUEST_TOO_LARGE : E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { configurationId: /** @type {string} */ (b.configurationId), expectedConfigurationRevision: /** @type {number} */ (b.expectedConfigurationRevision), baselineId: /** @type {string} */ (b.baselineId),
    modelVersion: /** @type {string} */ (version.value), windowStart: /** @type {string} */ (start), windowEnd: /** @type {string} */ (end), sourceName: /** @type {string} */ (src.value), dataset: /** @type {string} */ (data.value), submissionKey: /** @type {string} */ (key.value) } };
}

/** GET …/evaluations query: optional configurationId and limit (1..50). @param {URLSearchParams} params */
export function validateEvaluationListQuery(params) {
  const bad = { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
  const keys = [...params.keys()];
  if (keys.some((k) => k !== 'configurationId' && k !== 'limit') || new Set(keys).size !== keys.length) return bad;
  const cid = params.get('configurationId');
  if (cid !== null && !CONFIGURATION_ID_PATTERN.test(cid)) return bad;
  const raw = params.get('limit');
  /** @type {number} */
  let limit = DRIFT_LIMITS.evaluationListDefault;
  if (raw !== null) { if (!/^[0-9]{1,2}$/.test(raw)) return bad; limit = Number(raw); if (limit < 1 || limit > DRIFT_LIMITS.evaluationListMax) return bad; }
  return { ok: /** @type {const} */ (true), configurationId: cid, limit };
}

/** Canonical text of the parts of a definition that determine baseline distributions (hashed by the service). @param {ConfigurationDefinition} d */
export const schemaCanonical = (d) => JSON.stringify({ modelVersion: d.modelVersion, numericBins: d.numericBins, features: d.features.map((f) => [f.name, f.type]) });
/** Server-side method versions recorded with every revision. */
export const METHOD_VERSIONS = Object.freeze({ numeric: METRICS.PSI.version, categorical: METRICS.JSD.version, missing: METRICS.MISSING_RATE_SHIFT.version });

// ---- ids --------------------------------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
/** @param {() => string} g */ export const generateConfigurationId = (g) => makeId('DMC', g);
/** @param {() => string} g */ export const generateBaselineId = (g) => makeId('DMB', g);
/** @param {() => string} g */ export const generateWindowId = (g) => makeId('DMW', g);
/** @param {() => string} g */ export const generateEvaluationId = (g) => makeId('DME', g);
export { REGISTERED_ID_PATTERN };
