/**
 * QUICKWIN-18 — model performance & subgroup fairness monitoring contract for locally registered AI systems.
 *
 * A performance monitoring CONFIGURATION names the monitored model, version and task type (binary
 * classification or regression) and EXPLICITLY maps the actual-outcome column, the prediction column, the
 * optional prediction-score and record-identifier columns, the positive / negative label strings (binary),
 * the outcome unit (regression) and — for binary classifiers only — one categorical group attribute with an
 * explicit list of group values and an explicit reference group. Nothing is inferred from column names: no
 * column becomes ground truth, a prediction or a group attribute unless configured as one, and a configured
 * group is never assumed to be a legally protected characteristic. Configurations are revision-controlled;
 * every reference and evaluation records the revision (and its thresholds) it was produced under, so a later
 * change never reinterprets an earlier result.
 *
 * A RECORDED PERFORMANCE REFERENCE is a labelled synthetic dataset whose metrics are calculated by the
 * server. It is "recorded", never "approved", "certified" or "independently validated".
 * An EVALUATION WINDOW is a labelled current dataset for a stated period, evaluated immediately against the
 * configuration's active reference and thresholds. Metric values, outcomes, ids and timestamps are decided by
 * the server and can never be supplied. Outcome labels are supplied data and are not independently verified.
 *
 * Monitoring is observational: it never changes a risk decision, control mapping, evidence record,
 * governance review, owner, lifecycle stage or authorization (which stays UNKNOWN), never approves, retrains
 * or deploys a model, and never determines legal discrimination or compliance.
 */
import { FORBIDDEN_CHARS, normalizeText, REGISTERED_ID_PATTERN, isRevision } from './systemRegistrationContract.mjs';
import { parseWindowTime } from './driftMonitoringContract.mjs';
import {
  TASK_TYPES, METRICS, FAIRNESS_METRICS, GROUP_RATES, CLASSIFICATION_MONITORED, REGRESSION_MONITORED, OVERALL_STATUSES, PART_STATUSES, FINDING_OUTCOMES, VALID_FINDING_OUTCOMES, COMPARISONS, METRIC_STATUSES,
  BINARY_VERSION, REGRESSION_VERSION, GROUP_RATE_VERSION, DISPARITY_VERSION, RATIO_VERSION, EQUALIZED_ODDS_VERSION, COMPARISON_VERSION, METRIC_DECIMALS, LABEL_STATEMENT,
} from '../domain/performanceFairnessStatistics.mjs';

export { TASK_TYPES, METRICS, FAIRNESS_METRICS, GROUP_RATES, OVERALL_STATUSES, PART_STATUSES, FINDING_OUTCOMES, VALID_FINDING_OUTCOMES, COMPARISONS, METRIC_STATUSES, LABEL_STATEMENT, parseWindowTime };

export const REFERENCE_LABEL = 'RECORDED_PERFORMANCE_REFERENCE';
export const IDENTITY_STATUS = 'NOT_RECORDED_UNVERIFIED';
export const METRIC_VERSIONS = Object.freeze({ binary: BINARY_VERSION, regression: REGRESSION_VERSION, groupRate: GROUP_RATE_VERSION, disparity: DISPARITY_VERSION, ratio: RATIO_VERSION, equalizedOdds: EQUALIZED_ODDS_VERSION, comparison: COMPARISON_VERSION, decimals: METRIC_DECIMALS });

export const DEFAULT_CLASSIFICATION_THRESHOLDS = Object.freeze({ ACCURACY: 0.05, RECALL: 0.05, F1: 0.05 });
export const DEFAULT_REGRESSION_THRESHOLDS = Object.freeze({ MAE: Object.freeze({ maxRelativeIncrease: 0.2 }), RMSE: Object.freeze({ maxRelativeIncrease: 0.2 }) });
export const DEFAULT_FAIRNESS_THRESHOLDS = Object.freeze({ dpDifference: 0.1, eoDifference: 0.1, fprDifference: 0.1, dpRatioMin: null });
export const DEFAULT_MINIMUM_SUPPORT = Object.freeze({ groupObservations: 30, rateDenominator: 20 });
export const DEFAULT_MINIMUM_SAMPLES = Object.freeze({ reference: 100, evaluation: 50 });
export const RANGES = Object.freeze({
  maxDecrease: Object.freeze({ min: 0.001, max: 1 }),
  maxRelativeIncrease: Object.freeze({ min: 0.001, max: 10 }),
  absoluteMax: Object.freeze({ min: 1e-9, max: 1e15 }),
  disparity: Object.freeze({ min: 0.001, max: 1 }),
  dpRatioMin: Object.freeze({ min: 0.01, max: 0.99 }),
  groupObservations: Object.freeze({ min: 10, max: 10000 }),
  rateDenominator: Object.freeze({ min: 5, max: 10000 }),
  minimumSamples: Object.freeze({ min: 30, max: 10000 }),
});

export const PERF_LIMITS = Object.freeze({
  configurationsPerSystemMax: 5,
  revisionsPerConfigurationMax: 100,
  referencesPerConfigurationMax: 50,
  windowsPerConfigurationMax: 500,
  groupsMin: 2,
  groupsMax: 10,
  labelMaxChars: 64,
  unitMaxChars: 24,
  datasetMaxChars: 1_000_000,
  datasetMaxRows: 10_000,
  datasetMaxColumns: 50,
  cellMaxChars: 200,
  evaluationListDefault: 20,
  evaluationListMax: 50,
  windowSpanMaxDays: 366,
  windowFutureToleranceMs: 24 * 60 * 60 * 1000,
});
/** Whole request body bound for dataset uploads, enforced BEFORE and WHILE the body is read. */
export const PERF_MAX_REQUEST_BYTES = PERF_LIMITS.datasetMaxChars * 2 + 16 * 1024;

export const CONFIGURATION_ID_PATTERN = /^PMC-[0-9A-F]{16}$/;
export const REFERENCE_ID_PATTERN = /^PMR-[0-9A-F]{16}$/;
export const WINDOW_ID_PATTERN = /^PMW-[0-9A-F]{16}$/;
export const EVALUATION_ID_PATTERN = /^PME-[0-9A-F]{16}$/;
export const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
export const MODEL_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SOURCE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,95}\.csv$/i;
/** A label / group value may not look like a spreadsheet formula and may not contain control characters. */
const FORMULA_START = /^[=+\-@]/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/;
export const TEXT_LIMITS = Object.freeze({ modelName: Object.freeze({ min: 2, max: 100 }), purpose: Object.freeze({ min: 10, max: 500 }), dataSource: Object.freeze({ min: 5, max: 300 }), changeReason: Object.freeze({ min: 5, max: 300 }) });

export const PERF_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  controlStatusEffect: 'NONE',
  evidenceEffect: 'NONE',
  reviewEffect: 'NONE',
  lifecycleEffect: 'NONE',
  retrainingEffect: 'NONE',
  deploymentEffect: 'NONE',
  legalDeterminationEffect: 'NONE',
  actorIdentity: 'UNVERIFIED',
  labels: LABEL_STATEMENT,
  meaning: 'A performance finding records that a server-calculated metric deteriorated beyond a configured internal tolerance relative to a Recorded Performance Reference. A fairness finding records a statistical disparity between configured groups under a stated configuration. Neither is a final governance decision, proof of model failure, discrimination, legal noncompliance or of their absence.',
  thresholds: 'Thresholds and minimum group sizes are internal monitoring settings for this demonstration (illustrative defaults: 0.10 for parity, equal-opportunity and false-positive-rate differences; 30 observations per group; 20 actual positives / negatives per rate). They are not universal acceptable limits, statistical-significance levels or legal safe harbors.',
  fairness: 'No single statistical metric captures every dimension of bias, and fairness definitions can conflict: similar selection rates can coexist with different error rates. The absence of a threshold breach does not establish fairness. Insufficient group support is never treated as fair.',
  groups: 'Group attributes are explicitly configured, user-supplied synthetic values. They are not inferred, not verified and not assumed to be legally protected characteristics. Real protected-attribute data is not authorized in this build.',
  reference: 'A Recorded Performance Reference is a labelled dataset recorded by an unverified local user. It is not approved, certified or independently validated.',
});

export const PERF_PROVENANCE = Object.freeze({
  label: 'Model Performance & Fairness Monitoring',
  storage: 'local-sqlite-database',
  durability: 'Configurations (all revisions), recorded performance references, evaluation windows, overall metrics, per-group confusion matrices and findings are written in single transactions to the local SQLite registry database and retained across API restarts.',
  retention: 'Only aggregate counts, metric values, per-group confusion matrices and a SHA-256 digest of each submitted dataset are stored. Individual rows, record identifiers and unconfigured columns are not retained. Use synthetic data only.',
  limitations: 'Metrics are calculated by the local API from datasets supplied by an unverified local user; outcome labels and data sources are not verified. Ordinary SQLite history: not tamper-proof or audit-certified.',
});

export const PERF_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: Object.freeze({ code: 'PERFORMANCE_MONITORING_INVALID_INPUT', status: 400, message: 'The performance monitoring request has invalid or missing fields.' }),
  INVALID_SYSTEM_ID: Object.freeze({ code: 'PERFORMANCE_MONITORING_INVALID_SYSTEM_ID', status: 400, message: 'The AI system identifier is not a valid locally registered system identifier.' }),
  INVALID_DATASET: Object.freeze({ code: 'PERFORMANCE_MONITORING_INVALID_DATASET', status: 400, message: 'The labelled dataset could not be accepted. Nothing was recorded.' }),
  INSUFFICIENT_REFERENCE: Object.freeze({ code: 'PERFORMANCE_MONITORING_INSUFFICIENT_REFERENCE_DATA', status: 400, message: 'The reference dataset does not contain enough labelled observations to record a performance reference. Nothing was recorded.' }),
  SCHEMA_MISMATCH: Object.freeze({ code: 'PERFORMANCE_MONITORING_SCHEMA_MISMATCH', status: 400, message: 'The dataset does not contain every configured column. Nothing was recorded.' }),
  RESULT_NOT_ACCEPTED: Object.freeze({ code: 'PERFORMANCE_MONITORING_RESULT_NOT_ACCEPTED', status: 400, message: 'Metric values, confusion matrices, fairness results, outcomes, identifiers and timestamps are calculated by the server from the supplied data and cannot be supplied.' }),
  ACTOR_NOT_ACCEPTED: Object.freeze({ code: 'PERFORMANCE_MONITORING_ACTOR_NOT_ACCEPTED', status: 400, message: 'An actor identity cannot be supplied: no verified identity exists in this build, so performance monitoring records are unverified.' }),
  APPROVAL_NOT_ACCEPTED: Object.freeze({ code: 'PERFORMANCE_MONITORING_APPROVAL_NOT_ACCEPTED', status: 400, message: 'Approval, certification, authorization and verification fields cannot be supplied: a recorded performance reference is not approved and monitoring never grants authorization.' }),
  LOCAL_ONLY: Object.freeze({ code: 'PERFORMANCE_MONITORING_LOCAL_ONLY', status: 403, message: 'Performance monitoring is restricted to local loopback clients in this demonstration (no verified identity exists).' }),
  FIXTURE_READ_ONLY: Object.freeze({ code: 'PERFORMANCE_MONITORING_FIXTURE_READ_ONLY', status: 403, message: 'Synthetic fixture systems are read-only; performance monitoring is available for locally registered systems only.' }),
  NOT_FOUND: Object.freeze({ code: 'PERFORMANCE_MONITORING_SYSTEM_NOT_FOUND', status: 404, message: 'No locally registered AI system has this identifier.' }),
  CONFIGURATION_NOT_FOUND: Object.freeze({ code: 'PERFORMANCE_MONITORING_CONFIGURATION_NOT_FOUND', status: 404, message: 'No performance monitoring configuration with this identifier exists for this AI system.' }),
  REFERENCE_NOT_FOUND: Object.freeze({ code: 'PERFORMANCE_MONITORING_REFERENCE_NOT_FOUND', status: 404, message: 'No recorded performance reference with this identifier exists for this AI system.' }),
  EVALUATION_NOT_FOUND: Object.freeze({ code: 'PERFORMANCE_MONITORING_EVALUATION_NOT_FOUND', status: 404, message: 'No performance evaluation with this identifier exists for this AI system.' }),
  METHOD_NOT_ALLOWED: Object.freeze({ code: 'PERFORMANCE_MONITORING_METHOD_NOT_ALLOWED', status: 405, message: 'This method is not supported for this resource.' }),
  STALE_REVISION: Object.freeze({ code: 'PERFORMANCE_MONITORING_STALE_REVISION', status: 409, message: 'The monitoring configuration changed after you opened it. Review the latest configuration before trying again.' }),
  MODEL_VERSION_MISMATCH: Object.freeze({ code: 'PERFORMANCE_MONITORING_MODEL_VERSION_MISMATCH', status: 409, message: 'The declared model version does not match the monitored model version of the current configuration. Nothing was evaluated.' }),
  NO_ACTIVE_REFERENCE: Object.freeze({ code: 'PERFORMANCE_MONITORING_NO_ACTIVE_REFERENCE', status: 409, message: 'This configuration has no recorded performance reference compatible with its current fields, labels, groups and model version. Record a reference first.' }),
  REFERENCE_MISMATCH: Object.freeze({ code: 'PERFORMANCE_MONITORING_REFERENCE_MISMATCH', status: 409, message: 'The referenced performance reference is not the active, compatible reference of this configuration. Nothing was evaluated.' }),
  DUPLICATE_WINDOW: Object.freeze({ code: 'PERFORMANCE_MONITORING_DUPLICATE_WINDOW', status: 409, message: 'This dataset was already evaluated for the same period, configuration revision and reference. The existing evaluation was kept.' }),
  DUPLICATE_CONFIGURATION: Object.freeze({ code: 'PERFORMANCE_MONITORING_DUPLICATE_CONFIGURATION', status: 409, message: 'A performance monitoring configuration for this model name already exists for this AI system.' }),
  RETIRED: Object.freeze({ code: 'PERFORMANCE_MONITORING_SYSTEM_RETIRED', status: 409, message: 'Retired AI systems are kept read-only; performance monitoring cannot be changed.' }),
  SUBMISSION_CONFLICT: Object.freeze({ code: 'PERFORMANCE_MONITORING_SUBMISSION_CONFLICT', status: 409, message: 'This submission key was already used for a different request.' }),
  CAPACITY: Object.freeze({ code: 'PERFORMANCE_MONITORING_CAPACITY', status: 409, message: 'The demonstration limit for performance monitoring records has been reached. Nothing was saved.' }),
  REQUEST_TOO_LARGE: Object.freeze({ code: 'PERFORMANCE_MONITORING_REQUEST_TOO_LARGE', status: 413, message: `The request is larger than the demonstration limit (dataset at most ${PERF_LIMITS.datasetMaxChars} characters). Nothing was recorded.` }),
  UNSUPPORTED_MEDIA_TYPE: Object.freeze({ code: 'PERFORMANCE_MONITORING_UNSUPPORTED_MEDIA_TYPE', status: 415, message: 'Requests must be sent as application/json.' }),
  UNAVAILABLE: Object.freeze({ code: 'PERFORMANCE_MONITORING_UNAVAILABLE', status: 503, message: 'Performance monitoring storage is unavailable. Nothing was changed.' }),
  WRITE_FAILED: Object.freeze({ code: 'PERFORMANCE_MONITORING_WRITE_FAILED', status: 503, message: 'The performance monitoring record could not be durably saved. Nothing was changed.' }),
});
const E = PERF_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} PerfErrorShape */

// ---- forged-field detection -----------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'role', 'actorVerification', 'actorIdentity', 'identityStatus'];
const APPROVAL_KEYS = ['approved', 'approvedBy', 'approval', 'approvalStatus', 'authorized', 'authorization', 'authorizationStatus', 'governanceApproved', 'verified', 'verification', 'certified', 'certification',
  'validated', 'independentlyValidated', 'labelsVerified', 'referenceApproved', 'label', 'legallyProtected', 'protectedAttribute', 'compliant', 'compliance'];
const RESULT_KEYS = ['accuracy', 'precision', 'recall', 'specificity', 'f1', 'balancedAccuracy', 'selectionRate', 'falsePositiveRate', 'truePositiveRate', 'mae', 'mse', 'rmse', 'confusion', 'confusionMatrix',
  'tp', 'tn', 'fp', 'fn', 'metrics', 'metricValue', 'metricValues', 'score', 'scores', 'value', 'values', 'disparity', 'disparities', 'demographicParity', 'equalOpportunity', 'fairnessResult', 'fairnessResults',
  'fair', 'biasFree', 'passed', 'outcome', 'outcomes', 'result', 'results', 'finding', 'findings', 'groupResults', 'evaluation', 'evaluations', 'evaluationId', 'windowId', 'evaluationStatus', 'overallStatus',
  'performanceStatus', 'fairnessStatus', 'status', 'summary', 'statistics', 'createdAt', 'updatedAt', 'recordedAt', 'submittedAt', 'evaluatedAt', 'sha256', 'sourceSha256', 'rowCount', 'recordCount',
  'configurationRevision', 'revision', 'methodVersions', 'metricVersions', 'schemaFingerprint', 'activeReferenceId', 'systemId'];

/**
 * @param {Record<string, unknown>} b @param {readonly string[]} allowed
 * @returns {{ error: PerfErrorShape, errors: Record<string, string> } | null}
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
/** @param {Record<string, string>} errors @param {PerfErrorShape} [error] */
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
/** @param {unknown} v @param {{ min: number, max: number }} r */
const inRange = (v, r) => typeof v === 'number' && Number.isFinite(v) && v >= r.min && v <= r.max;
/** @param {unknown} v @param {{ min: number, max: number }} r */
const intIn = (v, r) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= r.min && /** @type {number} */ (v) <= r.max;
/** A label / group value: trimmed, 1–64 chars, no control characters, not formula-like. @param {unknown} v @param {string} what */
function token(v, what) {
  if (typeof v !== 'string') return { error: `${what} must be text.` };
  const t = v.trim();
  if (t.length < 1 || t.length > PERF_LIMITS.labelMaxChars) return { error: `${what} must be 1–${PERF_LIMITS.labelMaxChars} characters.` };
  if (CONTROL.test(t) || t.includes(',') || t.includes('"')) return { error: `${what} may not contain control characters, commas or quotes.` };
  if (FORMULA_START.test(t)) return { error: `${what} may not start with =, +, - or @ (spreadsheet formula characters).` };
  return { value: t };
}
/** @typedef {{ actual: string, prediction: string, score: string | null, recordId: string | null }} FieldMap */
/** @param {unknown} v @param {string} what @returns {{ value?: string | null, error?: string }} */
const fieldName = (v, what) => (typeof v === 'string' && FIELD_NAME_PATTERN.test(v.trim()) ? { value: v.trim() } : { error: `${what}: a column name starting with a letter or underscore, using letters, digits and underscores (at most 48).` });

/** @param {unknown} v @param {string} taskType @returns {{ value?: FieldMap, error?: string }} */
function validateFields(v, taskType) {
  if (!isObj(v)) return { error: 'Field mappings must name the actual-outcome and prediction columns.' };
  const f = /** @type {Record<string, unknown>} */ (v);
  const allowed = taskType === 'BINARY_CLASSIFICATION' ? ['actual', 'prediction', 'score', 'recordId'] : ['actual', 'prediction', 'recordId'];
  // An explicit `score: null` means "no score column" — the normalised stored form of every definition carries it,
  // so a revision of a regression configuration re-validates it; only an actual score column is refused.
  const extra = Object.keys(f).filter((k) => !allowed.includes(k) && !(k === 'score' && f[k] === null));
  if (extra.length) return { error: taskType === 'REGRESSION' && extra.includes('score') ? 'A prediction-score column applies to binary classification only.' : `Unsupported field mapping(s): ${extra.slice(0, 5).join(', ')}.` };
  const actual = fieldName(f.actual, 'Actual outcome column'); if (actual.error) return { error: actual.error };
  const prediction = fieldName(f.prediction, 'Prediction column'); if (prediction.error) return { error: prediction.error };
  const score = f.score === undefined || f.score === null ? { value: null } : fieldName(f.score, 'Prediction score column'); if (score.error) return { error: score.error };
  const recordId = f.recordId === undefined || f.recordId === null ? { value: null } : fieldName(f.recordId, 'Record identifier column'); if (recordId.error) return { error: recordId.error };
  return { value: { actual: /** @type {string} */ (actual.value), prediction: /** @type {string} */ (prediction.value), score: /** @type {string | null} */ (score.value), recordId: /** @type {string | null} */ (recordId.value) } };
}

/** @param {unknown} v @param {string} taskType */
function validatePerformanceThresholds(v, taskType) {
  if (taskType === 'BINARY_CLASSIFICATION') {
    if (v === undefined) return { value: { ...DEFAULT_CLASSIFICATION_THRESHOLDS } };
    if (!isObj(v)) return { error: 'Performance thresholds must map monitored metrics to their maximum tolerated absolute decrease.' };
    const t = /** @type {Record<string, unknown>} */ (v);
    const keys = Object.keys(t);
    if (!keys.length) return { error: 'Monitor at least one performance metric.' };
    /** @type {Record<string, number>} */
    const out = {};
    for (const k of keys) {
      if (!CLASSIFICATION_MONITORED.includes(k)) return { error: `“${k}” cannot be monitored for binary classification. Supported: ${CLASSIFICATION_MONITORED.join(', ')}.` };
      if (!inRange(t[k], RANGES.maxDecrease)) return { error: `The ${k} tolerance must be an absolute decrease between ${RANGES.maxDecrease.min} and ${RANGES.maxDecrease.max} (proportion points, not a percentage change).` };
      out[k] = /** @type {number} */ (t[k]);
    }
    return { value: Object.fromEntries(CLASSIFICATION_MONITORED.filter((k) => k in out).map((k) => [k, out[k]])) };
  }
  if (v === undefined) return { value: { MAE: { ...DEFAULT_REGRESSION_THRESHOLDS.MAE }, RMSE: { ...DEFAULT_REGRESSION_THRESHOLDS.RMSE } } };
  if (!isObj(v)) return { error: 'Performance thresholds must map MAE / RMSE to a relative-increase tolerance and / or an absolute bound.' };
  const t = /** @type {Record<string, unknown>} */ (v);
  const keys = Object.keys(t);
  if (!keys.length) return { error: 'Monitor at least one error metric (MAE or RMSE).' };
  /** @type {Record<string, { maxRelativeIncrease?: number, absoluteMax?: number }>} */
  const out = {};
  for (const k of keys) {
    if (!REGRESSION_MONITORED.includes(k)) return { error: `“${k}” cannot be monitored for regression. Supported: MAE, RMSE (MSE is reported in squared units only).` };
    const m = t[k];
    if (!isObj(m) || Object.keys(/** @type {object} */ (m)).some((x) => x !== 'maxRelativeIncrease' && x !== 'absoluteMax')) return { error: `${k}: provide maxRelativeIncrease and / or absoluteMax only.` };
    const mm = /** @type {Record<string, unknown>} */ (m);
    if (mm.maxRelativeIncrease === undefined && mm.absoluteMax === undefined) return { error: `${k}: provide a relative-increase tolerance or an absolute bound.` };
    /** @type {{ maxRelativeIncrease?: number, absoluteMax?: number }} */
    const o = {};
    if (mm.maxRelativeIncrease !== undefined) { if (!inRange(mm.maxRelativeIncrease, RANGES.maxRelativeIncrease)) return { error: `${k}: the relative-increase tolerance must be a fraction between ${RANGES.maxRelativeIncrease.min} and ${RANGES.maxRelativeIncrease.max} (0.2 = +20% relative to the reference).` }; o.maxRelativeIncrease = /** @type {number} */ (mm.maxRelativeIncrease); }
    if (mm.absoluteMax !== undefined) { if (!inRange(mm.absoluteMax, RANGES.absoluteMax) || /** @type {number} */ (mm.absoluteMax) <= 0) return { error: `${k}: the absolute bound must be a positive number in outcome units (at most 1e15).` }; o.absoluteMax = /** @type {number} */ (mm.absoluteMax); }
    out[k] = o;
  }
  return { value: Object.fromEntries(REGRESSION_MONITORED.filter((k) => k in out).map((k) => [k, out[k]])) };
}

/**
 * @param {unknown} v @param {FieldMap} fields
 * @returns {{ value?: Record<string, any> | null, error?: string, approval?: boolean }}
 */
function validateFairness(v, fields) {
  if (v === undefined || v === null) return { value: null };
  if (!isObj(v)) return { error: 'Fairness monitoring must be an object with a group column, group values and a reference group.' };
  const f = /** @type {Record<string, unknown>} */ (v);
  const allowed = ['groupField', 'groups', 'referenceGroup', 'unrecognizedGroupPolicy', 'thresholds', 'minimumSupport'];
  const extra = Object.keys(f).filter((k) => !allowed.includes(k));
  if (extra.length) {
    if (extra.some((k) => APPROVAL_KEYS.includes(k))) return { error: 'Groups cannot be declared legally protected, verified or approved: configured groups are user-supplied synthetic attributes.', approval: true };
    return { error: `Unsupported fairness setting(s): ${extra.slice(0, 5).join(', ')}.` };
  }
  const groupField = fieldName(f.groupField, 'Group column'); if (groupField.error) return { error: groupField.error };
  const used = [fields.actual, fields.prediction, fields.score, fields.recordId].filter(Boolean).map((x) => String(x).toLowerCase());
  if (used.includes(String(groupField.value).toLowerCase())) return { error: 'The group column must be different from the outcome, prediction, score and record identifier columns.' };
  if (!Array.isArray(f.groups) || f.groups.length < PERF_LIMITS.groupsMin || f.groups.length > PERF_LIMITS.groupsMax) return { error: `Configure between ${PERF_LIMITS.groupsMin} and ${PERF_LIMITS.groupsMax} explicit group values.` };
  /** @type {string[]} */
  const groups = [];
  for (const [i, g] of f.groups.entries()) {
    const t = token(g, `Group value ${i + 1}`); if (t.error) return { error: t.error };
    if (groups.some((x) => x.toLowerCase() === String(t.value).toLowerCase())) return { error: `Group value “${t.value}” is listed more than once (groups are compared case-insensitively for ambiguity).` };
    groups.push(/** @type {string} */ (t.value));
  }
  const ref = token(f.referenceGroup, 'Reference group'); if (ref.error) return { error: ref.error };
  if (!groups.includes(/** @type {string} */ (ref.value))) return { error: `The reference group “${ref.value}” must be one of the configured group values.` };
  const policy = f.unrecognizedGroupPolicy === undefined ? 'REJECT' : f.unrecognizedGroupPolicy;
  if (policy !== 'REJECT' && policy !== 'EXCLUDE') return { error: 'The unrecognized-group policy must be REJECT or EXCLUDE.' };
  // thresholds
  /** @type {{ dpDifference: number, eoDifference: number, fprDifference: number, dpRatioMin: number | null }} */
  let th = { ...DEFAULT_FAIRNESS_THRESHOLDS };
  if (f.thresholds !== undefined) {
    if (!isObj(f.thresholds)) return { error: 'Fairness thresholds must be an object.' };
    const t = /** @type {Record<string, unknown>} */ (f.thresholds);
    if (Object.keys(t).some((k) => !['dpDifference', 'eoDifference', 'fprDifference', 'dpRatioMin'].includes(k))) return { error: 'Only dpDifference, eoDifference, fprDifference and dpRatioMin fairness thresholds are supported.' };
    for (const k of /** @type {const} */ (['dpDifference', 'eoDifference', 'fprDifference'])) {
      const x = t[k] === undefined ? DEFAULT_FAIRNESS_THRESHOLDS[k] : t[k];
      if (!inRange(x, RANGES.disparity)) return { error: `The ${k} threshold must be a number between ${RANGES.disparity.min} and ${RANGES.disparity.max} (absolute difference of rates).` };
      th = { ...th, [k]: /** @type {number} */ (x) };
    }
    const r = t.dpRatioMin === undefined ? null : t.dpRatioMin;
    if (r !== null && !inRange(r, RANGES.dpRatioMin)) return { error: `The demographic-parity ratio band must be null (not thresholded) or a number between ${RANGES.dpRatioMin.min} and ${RANGES.dpRatioMin.max}.` };
    th = { ...th, dpRatioMin: /** @type {number | null} */ (r) };
  }
  let ms = { ...DEFAULT_MINIMUM_SUPPORT };
  if (f.minimumSupport !== undefined) {
    if (!isObj(f.minimumSupport)) return { error: 'Minimum group support must be an object.' };
    const m = /** @type {Record<string, unknown>} */ (f.minimumSupport);
    if (Object.keys(m).some((k) => k !== 'groupObservations' && k !== 'rateDenominator')) return { error: 'Only groupObservations and rateDenominator minimum support are supported.' };
    for (const k of /** @type {const} */ (['groupObservations', 'rateDenominator'])) {
      const x = m[k] === undefined ? DEFAULT_MINIMUM_SUPPORT[k] : m[k];
      if (!intIn(x, RANGES[k])) return { error: `The ${k} minimum must be a whole number between ${RANGES[k].min} and ${RANGES[k].max}.` };
      ms = { ...ms, [k]: /** @type {number} */ (x) };
    }
  }
  return { value: { groupField: /** @type {string} */ (groupField.value), groups, referenceGroup: /** @type {string} */ (ref.value), unrecognizedGroupPolicy: /** @type {'REJECT' | 'EXCLUDE'} */ (policy), thresholds: th, minimumSupport: ms } };
}

/** @param {unknown} v */
function validateMinimumSamples(v) {
  if (v === undefined) return { value: { ...DEFAULT_MINIMUM_SAMPLES } };
  if (!isObj(v)) return { error: 'Minimum samples must be an object with reference and evaluation.' };
  const m = /** @type {Record<string, unknown>} */ (v);
  if (Object.keys(m).some((k) => k !== 'reference' && k !== 'evaluation')) return { error: 'Only reference and evaluation minimum samples are supported.' };
  /** @type {Record<string, number>} */
  const out = {};
  for (const k of /** @type {const} */ (['reference', 'evaluation'])) {
    const x = m[k] === undefined ? DEFAULT_MINIMUM_SAMPLES[k] : m[k];
    if (!intIn(x, RANGES.minimumSamples)) return { error: `The ${k} minimum sample size must be a whole number between ${RANGES.minimumSamples.min} and ${RANGES.minimumSamples.max}.` };
    out[k] = /** @type {number} */ (x);
  }
  return { value: /** @type {{ reference: number, evaluation: number }} */ (out) };
}

/** @param {unknown} v */
const modelVersion = (v) => (typeof v === 'string' && MODEL_VERSION_PATTERN.test(v) ? { value: v } : { error: 'Model version must be 1–40 characters: letters, digits and . _ + - (starting with a letter or digit).' });
/** @param {unknown} v */
const submissionKey = (v) => (typeof v === 'string' && SUBMISSION_KEY_PATTERN.test(v) ? { value: v } : { error: 'Submission key must be a lowercase UUID.' });

/**
 * @typedef {{ modelName: string, modelVersion: string, taskType: string, purpose: string, dataSource: string,
 *   fields: { actual: string, prediction: string, score: string | null, recordId: string | null }, labels: { positive: string, negative: string } | null, outcomeUnit: string | null,
 *   performanceThresholds: Record<string, any>, fairness: null | { groupField: string, groups: string[], referenceGroup: string, unrecognizedGroupPolicy: 'REJECT' | 'EXCLUDE',
 *     thresholds: { dpDifference: number, eoDifference: number, fprDifference: number, dpRatioMin: number | null }, minimumSupport: { groupObservations: number, rateDenominator: number } },
 *   minimumSamples: { reference: number, evaluation: number } }} PerformanceDefinition
 */

const DEFINITION_FIELDS = ['modelName', 'modelVersion', 'taskType', 'purpose', 'dataSource', 'fields', 'labels', 'outcomeUnit', 'performanceThresholds', 'fairness', 'minimumSamples'];

/**
 * Validate a complete definition (create, or the current definition with requested changes applied).
 * @param {Record<string, unknown>} b
 * @returns {{ ok: true, value: PerformanceDefinition } | { ok: false, error: PerfErrorShape, fieldErrors: Record<string, string> }}
 */
export function validateDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  const name = text(b.modelName, TEXT_LIMITS.modelName, false, 'Model name'); if (name.error) errors.modelName = name.error;
  const version = modelVersion(b.modelVersion); if (version.error) errors.modelVersion = version.error;
  const purpose = text(b.purpose, TEXT_LIMITS.purpose, true, 'Monitoring purpose'); if (purpose.error) errors.purpose = purpose.error;
  const source = text(b.dataSource, TEXT_LIMITS.dataSource, true, 'Data source / provenance description'); if (source.error) errors.dataSource = source.error;
  const taskType = typeof b.taskType === 'string' && TASK_TYPES.includes(b.taskType) ? b.taskType : null;
  if (!taskType) errors.taskType = 'Unsupported model task type. Supported: BINARY_CLASSIFICATION, REGRESSION (multiclass, ranking, LLM / RAG and agent evaluation are not supported).';
  if (Object.keys(errors).length || !taskType) return invalid(errors);
  const binary = taskType === 'BINARY_CLASSIFICATION';
  const fields = validateFields(b.fields, taskType);
  if (fields.error) errors.fields = fields.error;
  else {
    const v = /** @type {FieldMap} */ (fields.value);
    const names = [v.actual, v.prediction, v.score, v.recordId].filter(Boolean).map((x) => String(x).toLowerCase());
    if (new Set(names).size !== names.length) errors.fields = 'The actual-outcome, prediction, score and record identifier columns must all be different (duplicate or ambiguous mapping).';
  }
  /** @type {{ positive: string, negative: string } | null} */
  let labels = null;
  if (binary) {
    if (!isObj(b.labels)) errors.labels = 'Binary classification needs explicit positive and negative label values.';
    else {
      const l = /** @type {Record<string, unknown>} */ (b.labels);
      if (Object.keys(l).some((k) => k !== 'positive' && k !== 'negative')) errors.labels = 'Labels must contain only positive and negative.';
      else {
        const p = token(l.positive, 'Positive label'), n = token(l.negative, 'Negative label');
        if (p.error || n.error) errors.labels = /** @type {string} */ (p.error ?? n.error);
        else if (p.value === n.value) errors.labels = 'The positive and negative labels must be different.';
        else labels = { positive: /** @type {string} */ (p.value), negative: /** @type {string} */ (n.value) };
      }
    }
    if (b.outcomeUnit !== undefined && b.outcomeUnit !== null) errors.outcomeUnit = 'An outcome unit applies to regression only.';
  } else {
    if (b.labels !== undefined && b.labels !== null) errors.labels = 'Positive / negative labels apply to binary classification only.';
    if (b.fairness !== undefined && b.fairness !== null) errors.fairness = 'Subgroup fairness evaluation is implemented for binary classification only in this build.';
  }
  /** @type {string | null} */
  let unit = null;
  if (!binary) {
    const u = text(b.outcomeUnit, { min: 1, max: PERF_LIMITS.unitMaxChars }, false, 'Outcome unit');
    if (u.error) errors.outcomeUnit = u.error; else if (FORMULA_START.test(/** @type {string} */ (u.value))) errors.outcomeUnit = 'The outcome unit may not start with a formula character.'; else unit = /** @type {string} */ (u.value);
  }
  const perf = validatePerformanceThresholds(b.performanceThresholds, taskType); if (perf.error) errors.performanceThresholds = perf.error;
  /** @type {{ value?: Record<string, any> | null, error?: string, approval?: boolean }} */
  const fair = binary && fields.value ? validateFairness(b.fairness, fields.value) : { value: null };
  /** @type {PerfErrorShape} */
  let error = E.INVALID_INPUT;
  if (fair.error) { errors.fairness = fair.error; if (fair.approval) error = E.APPROVAL_NOT_ACCEPTED; }
  const samples = validateMinimumSamples(b.minimumSamples); if (samples.error) errors.minimumSamples = samples.error;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { modelName: /** @type {string} */ (name.value), modelVersion: /** @type {string} */ (version.value), taskType, purpose: /** @type {string} */ (purpose.value), dataSource: /** @type {string} */ (source.value),
    fields: /** @type {any} */ (fields.value), labels, outcomeUnit: unit, performanceThresholds: /** @type {any} */ (perf.value), fairness: /** @type {any} */ (fair.value ?? null), minimumSamples: /** @type {any} */ (samples.value) } };
}

const CREATE_KEYS = [...DEFINITION_FIELDS, 'submissionKey'];
/** POST …/performance-monitoring/configurations. @param {unknown} body */
export function validateCreateConfigurationRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, CREATE_KEYS);
  if (refused) return invalid(refused.errors, refused.error);
  const key = submissionKey(b.submissionKey);
  const d = validateDefinition(b);
  if (!d.ok) return key.error ? invalid({ ...d.fieldErrors, submissionKey: key.error }, d.error) : d;
  if (key.error) return invalid({ submissionKey: key.error });
  return { ok: /** @type {const} */ (true), value: { definition: d.value, submissionKey: /** @type {string} */ (key.value) } };
}

const UPDATE_KEYS = [...DEFINITION_FIELDS, 'expectedRevision', 'changeReason', 'submissionKey'];
/**
 * PATCH …/configurations/{id}: a NEW revision with the supplied top-level fields replacing the current ones.
 * The merged definition is validated again in full by the service (validateDefinition).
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
  for (const k of DEFINITION_FIELDS) if (b[k] !== undefined) changes[k] = b[k];
  if (!Object.keys(changes).length) errors.form = 'Provide at least one configuration change.';
  if (changes.taskType !== undefined) errors.taskType = 'The model task type cannot be changed; create a separate configuration for a different task type.';
  if (!isRevision(b.expectedRevision)) errors.expectedRevision = 'The expected configuration revision is required.';
  const reason = text(b.changeReason, TEXT_LIMITS.changeReason, true, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const key = submissionKey(b.submissionKey); if (key.error) errors.submissionKey = key.error;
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
  if (typeof v !== 'string' || v.length === 0) return { error: 'The labelled dataset (CSV text) is required.' };
  if (v.length > PERF_LIMITS.datasetMaxChars) return { error: `The dataset must be at most ${PERF_LIMITS.datasetMaxChars} characters.`, tooLarge: true };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v)) return { error: 'The dataset contains binary or control characters; only plain CSV text is accepted.' };
  return { value: v };
}
/**
 * @param {Record<string, unknown>} b @param {Date} now @param {Record<string, string>} errors
 * @returns {{ start: string | null, end: string | null }}
 */
function period(b, now, errors) {
  const start = parseWindowTime(b.periodStart), end = parseWindowTime(b.periodEnd);
  if (!start) errors.periodStart = 'The evaluation period start must be a valid UTC date-time (e.g. 2026-11-01T00:00:00Z).';
  if (!end) errors.periodEnd = 'The evaluation period end must be a valid UTC date-time (e.g. 2026-11-08T00:00:00Z).';
  if (start && end) {
    const s = Date.parse(start), e = Date.parse(end);
    if (s >= e) errors.periodEnd = 'The evaluation period must end after it starts.';
    else if (e - s > PERF_LIMITS.windowSpanMaxDays * 86400000) errors.periodEnd = `An evaluation period may span at most ${PERF_LIMITS.windowSpanMaxDays} days.`;
    else if (s < Date.parse('2000-01-01T00:00:00.000Z')) errors.periodStart = 'The evaluation period must start in the year 2000 or later.';
    else if (e > now.getTime() + PERF_LIMITS.windowFutureToleranceMs) errors.periodEnd = 'The evaluation period cannot end more than one day in the future (outcomes for a future period cannot be final).';
  }
  return { start, end };
}

const REFERENCE_KEYS = ['configurationId', 'expectedConfigurationRevision', 'modelVersion', 'periodStart', 'periodEnd', 'sourceName', 'dataset', 'submissionKey'];
/** POST …/performance-monitoring/references. @param {unknown} body @param {Date} now */
export function validateReferenceRequest(body, now) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, REFERENCE_KEYS);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof b.configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(b.configurationId)) errors.configurationId = 'A valid performance monitoring configuration identifier is required.';
  if (!isRevision(b.expectedConfigurationRevision)) errors.expectedConfigurationRevision = 'The expected configuration revision is required.';
  const version = modelVersion(b.modelVersion); if (version.error) errors.modelVersion = version.error;
  const { start, end } = period(b, now, errors);
  const src = sourceName(b.sourceName); if (src.error) errors.sourceName = src.error;
  const data = dataset(b.dataset); if (data.error) errors.dataset = data.error;
  const key = submissionKey(b.submissionKey); if (key.error) errors.submissionKey = key.error;
  if (Object.keys(errors).length) return invalid(errors, data.tooLarge ? E.REQUEST_TOO_LARGE : E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { configurationId: /** @type {string} */ (b.configurationId), expectedConfigurationRevision: /** @type {number} */ (b.expectedConfigurationRevision),
    modelVersion: /** @type {string} */ (version.value), periodStart: /** @type {string} */ (start), periodEnd: /** @type {string} */ (end), sourceName: /** @type {string} */ (src.value), dataset: /** @type {string} */ (data.value),
    submissionKey: /** @type {string} */ (key.value) } };
}

const WINDOW_KEYS = ['configurationId', 'expectedConfigurationRevision', 'referenceId', 'modelVersion', 'periodStart', 'periodEnd', 'sourceName', 'dataset', 'submissionKey'];
/** POST …/performance-monitoring/windows. @param {unknown} body @param {Date} now */
export function validateWindowRequest(body, now) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, WINDOW_KEYS);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof b.configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(b.configurationId)) errors.configurationId = 'A valid performance monitoring configuration identifier is required.';
  if (!isRevision(b.expectedConfigurationRevision)) errors.expectedConfigurationRevision = 'The expected configuration revision is required.';
  if (typeof b.referenceId !== 'string' || !REFERENCE_ID_PATTERN.test(b.referenceId)) errors.referenceId = 'The identifier of the recorded performance reference to compare with is required.';
  const version = modelVersion(b.modelVersion); if (version.error) errors.modelVersion = version.error;
  const { start, end } = period(b, now, errors);
  const src = sourceName(b.sourceName); if (src.error) errors.sourceName = src.error;
  const data = dataset(b.dataset); if (data.error) errors.dataset = data.error;
  const key = submissionKey(b.submissionKey); if (key.error) errors.submissionKey = key.error;
  if (Object.keys(errors).length) return invalid(errors, data.tooLarge ? E.REQUEST_TOO_LARGE : E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { configurationId: /** @type {string} */ (b.configurationId), expectedConfigurationRevision: /** @type {number} */ (b.expectedConfigurationRevision), referenceId: /** @type {string} */ (b.referenceId),
    modelVersion: /** @type {string} */ (version.value), periodStart: /** @type {string} */ (start), periodEnd: /** @type {string} */ (end), sourceName: /** @type {string} */ (src.value), dataset: /** @type {string} */ (data.value),
    submissionKey: /** @type {string} */ (key.value) } };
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
  let limit = PERF_LIMITS.evaluationListDefault;
  if (raw !== null) { if (!/^[0-9]{1,2}$/.test(raw)) return bad; limit = Number(raw); if (limit < 1 || limit > PERF_LIMITS.evaluationListMax) return bad; }
  return { ok: /** @type {const} */ (true), configurationId: cid, limit };
}

/**
 * Canonical text of the parts of a definition that determine whether a reference is comparable: model
 * version, task type, column mappings, labels, unit and group definitions (NOT thresholds or purpose).
 * @param {PerformanceDefinition} d
 */
export const schemaCanonical = (d) => JSON.stringify({ modelVersion: d.modelVersion, taskType: d.taskType, fields: [d.fields.actual, d.fields.prediction, d.fields.score, d.fields.recordId],
  labels: d.labels ? [d.labels.positive, d.labels.negative] : null, outcomeUnit: d.outcomeUnit,
  groups: d.fairness ? { field: d.fairness.groupField, values: d.fairness.groups, reference: d.fairness.referenceGroup, policy: d.fairness.unrecognizedGroupPolicy } : null });

/**
 * Check keys that the CURRENT revision monitors (a stored finding whose key is not listed is no longer configured).
 * @param {PerformanceDefinition} d
 */
export function configuredCheckKeys(d) {
  const keys = new Set();
  if (d.taskType === 'BINARY_CLASSIFICATION') for (const k of Object.keys(d.performanceThresholds)) keys.add(`${k}:ABSOLUTE_DECREASE`);
  else for (const [k, t] of Object.entries(d.performanceThresholds)) { if (typeof t.maxRelativeIncrease === 'number') keys.add(`${k}:RELATIVE_INCREASE`); if (typeof t.absoluteMax === 'number') keys.add(`${k}:ABSOLUTE_MAX`); }
  if (d.fairness) for (const g of d.fairness.groups) {
    if (g === d.fairness.referenceGroup) continue;
    keys.add(`DP_DIFFERENCE:${g}`); keys.add(`EO_DIFFERENCE:${g}`); keys.add(`FPR_DIFFERENCE:${g}`);
    if (d.fairness.thresholds.dpRatioMin !== null) keys.add(`DP_RATIO:${g}`);
  }
  return keys;
}

// ---- ids --------------------------------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
/** @param {() => string} g */ export const generateConfigurationId = (g) => makeId('PMC', g);
/** @param {() => string} g */ export const generateReferenceId = (g) => makeId('PMR', g);
/** @param {() => string} g */ export const generateWindowId = (g) => makeId('PMW', g);
/** @param {() => string} g */ export const generateEvaluationId = (g) => makeId('PME', g);
export { REGISTERED_ID_PATTERN };

export const METHODS = Object.freeze({
  metrics: METRICS, groupRates: GROUP_RATES, fairness: FAIRNESS_METRICS,
  precision: `Values are IEEE-754 doubles rounded to ${METRIC_DECIMALS} decimal places before they are stored or compared with a threshold.`,
  zeroDenominator: 'A metric whose denominator is zero is NOT_EVALUABLE with a reason; it is never reported as 0, NaN or Infinity.',
  missingValues: 'A row whose actual outcome or prediction is empty is excluded from every metric and counted; values are never imputed and predictions are never used as ground truth. Any other value outside the configured domain rejects the dataset.',
  comparison: 'Classification: deterioration = reference − current (absolute proportion points); a finding when it exceeds the configured tolerance. Regression: relative increase = (current − reference) / reference (fraction, undefined when the reference is 0) and / or current value above an absolute bound (outcome units). An unevaluable reference or current metric produces no deterioration finding.',
  support: 'A group rate is used only when the group meets the configured minimum support: observations for the selection rate, actual positives for the true positive rate, actual negatives for the false positive rate. Otherwise the comparison is INSUFFICIENT_DATA.',
  thresholdSemantics: 'A difference threshold is exceeded when the rounded absolute difference is strictly greater than the threshold. A configured parity-ratio band [m, 1/m] is exceeded when the rounded ratio falls outside it.',
});
