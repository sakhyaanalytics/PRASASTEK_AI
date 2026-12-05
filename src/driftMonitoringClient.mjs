/**
 * QUICKWIN-17 — client helpers for model & data drift monitoring.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an unexpected shape (a
 * score without a valid outcome, a verified actor, an "approved" baseline) is reported as an error, never
 * displayed or repaired. Wording rules:
 *   - a result is "No threshold breach detected", never "healthy" or "compliant";
 *   - insufficient / invalid / failed evaluations are never presented as passing;
 *   - a baseline is a "Recorded Monitoring Baseline", never an approved one;
 *   - thresholds are internal monitoring settings, not regulatory standards;
 *   - performance drift is not evaluated (no ground-truth outcomes).
 * The browser only PREVIEWS a dataset (header and row count); every statistic is calculated by the server.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

/** @param {string} systemId @param {string} [kind] @param {string} [id] */
export const driftPath = (systemId, kind, id) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/drift-monitoring${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}`;
/** @param {string} systemId @param {string | null} [configurationId] */
export const evaluationsPath = (systemId, configurationId) => driftPath(systemId, 'evaluations') + `?${configurationId ? `configurationId=${encodeURIComponent(configurationId)}&` : ''}limit=50`;

export const FEATURE_TYPE_LABELS = Object.freeze({ NUMERIC: 'Numeric', CATEGORICAL: 'Categorical', NUMERIC_PREDICTION: 'Numeric Prediction', CATEGORICAL_PREDICTION: 'Categorical Prediction' });
export const FEATURE_TYPES = Object.freeze(Object.keys(FEATURE_TYPE_LABELS));
export const PREDICTION_TYPES = Object.freeze(['NUMERIC_PREDICTION', 'CATEGORICAL_PREDICTION']);
export const METRIC_LABELS = Object.freeze({ PSI: 'Population Stability Index (PSI)', JSD: 'Jensen–Shannon divergence (JSD, log₂)', MISSING_RATE_SHIFT: 'Missing-value rate shift' });
export const METRIC_SHORT = Object.freeze({ PSI: 'PSI', JSD: 'JSD', MISSING_RATE_SHIFT: 'Missing-rate shift' });
export const OUTCOME_LABELS = Object.freeze({
  NO_DRIFT_DETECTED: 'No threshold breach detected', DRIFT_THRESHOLD_EXCEEDED: 'Drift threshold exceeded', INSUFFICIENT_DATA: 'Insufficient data', INVALID_INPUT: 'Invalid input', EVALUATION_FAILED: 'Evaluation failed',
});
export const OVERALL_LABELS = Object.freeze({
  ...OUTCOME_LABELS, PARTIALLY_EVALUATED: 'Partially evaluated — no breach among evaluable features',
});
export const EVALUATION_STATUS_LABELS = Object.freeze({ COMPLETED: 'All features evaluated', PARTIAL: 'Some features not evaluable', NOT_EVALUABLE: 'Not evaluable' });
export const VALID_OUTCOMES = Object.freeze(['NO_DRIFT_DETECTED', 'DRIFT_THRESHOLD_EXCEEDED']);
export const BASELINE_LABEL_TEXT = 'Recorded Monitoring Baseline';
export const PERFORMANCE_DRIFT_TEXT = 'Performance drift — Not evaluated: ground-truth outcomes unavailable';
export const THRESHOLD_NOTE = 'Thresholds are internal monitoring settings for this demonstration (illustrative defaults PSI ≥ 0.20, JSD ≥ 0.10, missing-rate shift ≥ 0.10). They are not universal statistical or regulatory standards and require calibration to the use case.';
export const INTERPRETATION_LIMITS = 'Drift is a change in a distribution. It is not necessarily model failure, it is not automatically concept drift, prediction drift is not proof of unfairness, and PSI / JSD do not by themselves show significant business impact. Results need context, calibrated thresholds and expert interpretation.';
export const OBSERVATIONAL_NOTE = 'Drift monitoring is observational: it never changes the risk decision, control mappings, evidence, governance reviews, owner, lifecycle stage or authorization (Unknown), and it never retrains or deploys a model.';
export const DATASET_MAX_CHARS = 1_000_000;
export const DEFAULT_THRESHOLDS = Object.freeze({ psi: 0.2, jsd: 0.1, missingRateShift: 0.1 });
export const DEFAULT_MINIMUM_SAMPLES = Object.freeze({ baseline: 100, window: 100 });
export const DEFAULT_NUMERIC_BINS = 10;
/** @param {string} type */
export const metricForType = (type) => (type === 'NUMERIC' || type === 'NUMERIC_PREDICTION' ? 'PSI' : 'JSD');
export const outcomeLabel = (v) => OUTCOME_LABELS[v] ?? v;
export const overallLabel = (v) => OVERALL_LABELS[v] ?? v;

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const CONFIG_ID = /^DMC-[0-9A-F]{16}$/;
const BASELINE_ID = /^DMB-[0-9A-F]{16}$/;
const WINDOW_ID = /^DMW-[0-9A-F]{16}$/;
const EVAL_ID = /^DME-[0-9A-F]{16}$/;
const SHA = /^[0-9a-f]{64}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const iso = (v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const pos = (v) => Number.isSafeInteger(v) && v >= 1;
const unverified = (x) => x.recordedBy === null && x.actorVerification === 'unverified';

/** @param {any} f */
const isFeature = (f) => isObj(f) && str(f.name) && Object.hasOwn(FEATURE_TYPE_LABELS, f.type) && (f.metricId === 'PSI' || f.metricId === 'JSD');
/** @param {any} b */
export function isBaseline(b) {
  return isObj(b) && str(b.baselineId) && BASELINE_ID.test(b.baselineId) && str(b.configurationId) && CONFIG_ID.test(b.configurationId) && pos(b.configurationRevision) && pos(b.baselineVersion)
    && b.label === 'RECORDED_MONITORING_BASELINE' && str(b.modelVersion) && str(b.sourceName) && str(b.sourceSha256) && SHA.test(b.sourceSha256) && pos(b.sourceBytes) && pos(b.rowCount)
    && Array.isArray(b.ignoredColumns) && iso(b.recordedAt) && unverified(b) && (b.distributions === undefined || (Array.isArray(b.distributions) && b.distributions.every(isProfile)));
}
/** @param {any} p */
function isProfile(p) {
  if (!isObj(p) || !str(p.featureName) || !Object.hasOwn(FEATURE_TYPE_LABELS, p.featureType) || !pos(p.recordCount) || !pos(p.validCount) || !count(p.missingCount)) return false;
  if (p.kind === 'NUMERIC') return num(p.min) && num(p.max) && num(p.mean) && num(p.median) && num(p.stdDev) && Array.isArray(p.bins) && p.bins.every((x) => isObj(x) && count(x.count) && num(x.proportion));
  if (p.kind === 'CATEGORICAL') return pos(p.cardinality) && Array.isArray(p.categories) && p.categories.every((c) => isObj(c) && str(c.value) && count(c.count) && num(c.proportion));
  return false;
}
/** @param {any} r */
export function isResult(r) {
  if (!isObj(r) || !str(r.featureName) || !Object.hasOwn(FEATURE_TYPE_LABELS, r.featureType) || !Object.hasOwn(METRIC_LABELS, r.metricId) || !str(r.metricVersion)
    || !count(r.referenceCount) || !count(r.currentCount) || !num(r.referenceMissingRate) || !num(r.currentMissingRate) || !num(r.threshold) || !Object.hasOwn(OUTCOME_LABELS, r.outcome)) return false;
  const valid = VALID_OUTCOMES.includes(r.outcome);
  // A valid outcome needs a score that agrees with it; any other outcome must carry no score and a reason.
  if (valid) return num(r.score) && r.score >= 0 && (r.outcome === 'DRIFT_THRESHOLD_EXCEEDED') === (r.score >= r.threshold) && r.reason === null;
  return r.score === null && str(r.reason);
}
/** @param {any} e */
export function isEvaluation(e) {
  return isObj(e) && str(e.evaluationId) && EVAL_ID.test(e.evaluationId) && str(e.windowId) && WINDOW_ID.test(e.windowId) && str(e.systemId) && SYSTEM_ID.test(e.systemId)
    && str(e.configurationId) && CONFIG_ID.test(e.configurationId) && pos(e.configurationRevision) && str(e.baselineId) && BASELINE_ID.test(e.baselineId) && str(e.modelVersion)
    && iso(e.windowStart) && iso(e.windowEnd) && e.windowStart < e.windowEnd && str(e.sourceSha256) && SHA.test(e.sourceSha256) && count(e.recordCount) && iso(e.submittedAt)
    && Object.hasOwn(EVALUATION_STATUS_LABELS, e.evaluationStatus) && Object.hasOwn(OVERALL_LABELS, e.overallStatus) && isObj(e.summary) && isObj(e.thresholds)
    && Array.isArray(e.results) && e.results.every(isResult) && unverified(e)
    // A "no breach" overall status is only possible when every result is valid and none exceeded.
    && (e.overallStatus !== 'NO_DRIFT_DETECTED' || e.results.every((r) => r.outcome === 'NO_DRIFT_DETECTED'))
    && (e.overallStatus === 'DRIFT_THRESHOLD_EXCEEDED') === e.results.some((r) => r.outcome === 'DRIFT_THRESHOLD_EXCEEDED');
}
/** @param {any} c */
export function isConfiguration(c) {
  return isObj(c) && str(c.configurationId) && CONFIG_ID.test(c.configurationId) && str(c.systemId) && SYSTEM_ID.test(c.systemId) && pos(c.revision) && str(c.modelName) && str(c.modelVersion)
    && str(c.purpose) && Array.isArray(c.features) && c.features.length > 0 && c.features.every(isFeature) && isObj(c.thresholds) && num(c.thresholds.psi) && num(c.thresholds.jsd) && num(c.thresholds.missingRateShift)
    && isObj(c.minimumSamples) && pos(c.minimumSamples.baseline) && pos(c.minimumSamples.window) && pos(c.numericBins) && isObj(c.methodVersions) && iso(c.createdAt) && iso(c.updatedAt)
    && (c.activeBaselineId === null || (str(c.activeBaselineId) && BASELINE_ID.test(c.activeBaselineId))) && (c.activeBaseline === null || isBaseline(c.activeBaseline))
    && (c.latestEvaluation === null || (isObj(c.latestEvaluation) && Object.hasOwn(OVERALL_LABELS, c.latestEvaluation.overallStatus))) && count(c.windowCount) && unverified(c);
}

/** Human-readable message for a failed request (never a fabricated success). @param {any} o @param {string} what */
export function failureMessage(o, what) {
  if (o.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded or saved.`;
  if (o.kind === 'http') return isObj(o.data) && str(o.data.error) ? o.data.error : `The local API rejected the request (HTTP ${o.status}).`;
  if (o.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
const bad = (what) => ({ ok: false, message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null, fieldErrors: null });
const failed = (o, what) => ({ ok: false, message: failureMessage(o, what), code: o.kind === 'http' && isObj(o.data) && str(o.data.code) ? o.data.code : null,
  fieldErrors: o.kind === 'http' && isObj(o.data) && isObj(o.data.fieldErrors) ? o.data.fieldErrors : null, status: o.kind === 'http' ? o.status : null });

/** @param {any} o @param {string} systemId */
export function classifyOverviewOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'drift monitoring');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.configurations) || !d.configurations.every((c) => isConfiguration(c) && c.systemId === systemId) || !isObj(d.boundary) || d.boundary.authorizationStatus !== 'UNKNOWN') return bad('drift monitoring');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyConfigurationSaveOutcome(o) {
  if (!o.ok) return failed(o, 'the monitoring configuration');
  const d = o.data;
  if (!isObj(d) || !isConfiguration(d.configuration) || typeof d.replayed !== 'boolean') return bad('the monitoring configuration');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyBaselineSaveOutcome(o) {
  if (!o.ok) return failed(o, 'the baseline');
  const d = o.data;
  if (!isObj(d) || !isBaseline(d.baseline) || !Array.isArray(d.baseline.distributions) || typeof d.replayed !== 'boolean') return bad('the baseline');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyWindowSaveOutcome(o) {
  if (!o.ok) return { ...failed(o, 'the evaluation'), evaluationId: o.kind === 'http' && isObj(o.data) && str(o.data.evaluationId) ? o.data.evaluationId : null };
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || typeof d.replayed !== 'boolean' || !isObj(d.monitoring)) return bad('the evaluation');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} systemId */
export function classifyEvaluationListOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the evaluation history');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.evaluations) || !d.evaluations.every((e) => isEvaluation(e) && e.systemId === systemId) || !isObj(d.page) || !count(d.page.total)) return bad('the evaluation history');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} evaluationId */
export function classifyEvaluationDetailOutcome(o, evaluationId) {
  if (!o.ok) return failed(o, 'the drift evaluation');
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || d.evaluation.evaluationId !== evaluationId || !d.evaluation.results.every((r) => isObj(r.detail)) || !isBaseline(d.baseline)) return bad('the drift evaluation');
  return { ok: true, result: d };
}

// ---- drafts -----------------------------------------------------------------------------------------
const FEATURE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
const MODEL_VERSION = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
/**
 * Client-side checks for immediate feedback only (the server validates again and decides).
 * @param {{ modelName: string, modelVersion: string, purpose: string, features: Array<{ name: string, type: string }>, psi: string, jsd: string, missingRateShift: string, minBaseline: string, minWindow: string, numericBins: string }} d
 */
export function validateConfigurationDraft(d) {
  /** @type {Record<string, string>} */
  const e = {};
  const name = d.modelName.trim();
  if (name.length < 2 || name.length > 100) e.modelName = 'Enter a model name of 2–100 characters.';
  if (!MODEL_VERSION.test(d.modelVersion.trim())) e.modelVersion = 'Enter a model version of letters, digits and . _ + - (at most 40).';
  const purpose = d.purpose.trim();
  if (purpose.length < 10 || purpose.length > 500) e.purpose = 'Describe the monitoring purpose in 10–500 characters.';
  const seen = new Set();
  if (d.features.length === 0) e.features = 'Add at least one monitored feature.';
  for (const f of d.features) {
    const n = f.name.trim();
    if (!FEATURE_NAME.test(n)) { e.features = `“${n || '(empty)'}” is not a valid column name (letters, digits, underscores; starting with a letter or underscore).`; break; }
    if (seen.has(n.toLowerCase())) { e.features = `“${n}” is listed more than once.`; break; }
    seen.add(n.toLowerCase());
  }
  if (!e.features && !d.features.some((f) => !PREDICTION_TYPES.includes(f.type))) e.features = 'At least one input feature (Numeric or Categorical) is required.';
  const rng = (v, min, max) => { const x = Number(v); return v.trim() !== '' && Number.isFinite(x) && x >= min && x <= max; };
  if (!rng(d.psi, 0.01, 10)) e.psi = 'PSI threshold: a number from 0.01 to 10.';
  if (!rng(d.jsd, 0.001, 1)) e.jsd = 'JSD threshold: a number from 0.001 to 1.';
  if (!rng(d.missingRateShift, 0.001, 1)) e.missingRateShift = 'Missing-rate shift threshold: a number from 0.001 to 1.';
  const int = (v, min, max) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;
  if (!int(d.minBaseline, 30, 10000)) e.minBaseline = 'Baseline minimum: a whole number from 30 to 10000.';
  if (!int(d.minWindow, 30, 10000)) e.minWindow = 'Window minimum: a whole number from 30 to 10000.';
  if (!int(d.numericBins, 4, 20)) e.numericBins = 'Numeric bins: a whole number from 4 to 20.';
  return e;
}
/** @param {Parameters<typeof validateConfigurationDraft>[0]} d */
export const draftDefinition = (d) => ({
  modelName: d.modelName.trim(), modelVersion: d.modelVersion.trim(), purpose: d.purpose.trim(), features: d.features.map((f) => ({ name: f.name.trim(), type: f.type })),
  thresholds: { psi: Number(d.psi), jsd: Number(d.jsd), missingRateShift: Number(d.missingRateShift) }, minimumSamples: { baseline: Number(d.minBaseline), window: Number(d.minWindow) }, numericBins: Number(d.numericBins),
});
/** @param {Parameters<typeof validateConfigurationDraft>[0]} d @param {string} submissionKey */
export const toCreateConfigurationRequest = (d, submissionKey) => ({ ...draftDefinition(d), submissionKey });
/**
 * PATCH body containing only the fields that differ from the current configuration.
 * @param {Parameters<typeof validateConfigurationDraft>[0]} d @param {any} current @param {string} reason @param {string} submissionKey
 */
export function toUpdateConfigurationRequest(d, current, reason, submissionKey) {
  const next = draftDefinition(d);
  /** @type {Record<string, unknown>} */
  const body = {};
  const curFeatures = current.features.map((f) => ({ name: f.name, type: f.type }));
  if (next.modelName !== current.modelName) body.modelName = next.modelName;
  if (next.modelVersion !== current.modelVersion) body.modelVersion = next.modelVersion;
  if (next.purpose !== current.purpose) body.purpose = next.purpose;
  if (JSON.stringify(next.features) !== JSON.stringify(curFeatures)) body.features = next.features;
  if (JSON.stringify(next.thresholds) !== JSON.stringify(current.thresholds)) body.thresholds = next.thresholds;
  if (JSON.stringify(next.minimumSamples) !== JSON.stringify(current.minimumSamples)) body.minimumSamples = next.minimumSamples;
  if (next.numericBins !== current.numericBins) body.numericBins = next.numericBins;
  return { ...body, expectedRevision: current.revision, changeReason: reason.trim(), submissionKey };
}

/**
 * Preview of a selected CSV (header and data-row count only — no statistics are calculated in the browser).
 * @param {string} text @param {Array<{ name: string }>} features
 */
export function previewCsv(text, features) {
  if (text.length > DATASET_MAX_CHARS) return { ok: false, message: `The file is larger than the ${DATASET_MAX_CHARS.toLocaleString('en-CA')}-character demonstration limit.` };
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = body.split(/\r\n|\n|\r/);
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (!lines.length) return { ok: false, message: 'The file is empty.' };
  const header = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const missing = features.map((f) => f.name).filter((n) => !header.includes(n));
  const configured = new Set(features.map((f) => f.name));
  return { ok: true, header, rows: lines.length - 1, missing, ignored: header.filter((h) => !configured.has(h)) };
}

/** 'YYYY-MM-DD' (date input) → UTC midnight ISO string, or null. @param {string} date */
export function dateToUtc(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const t = Date.parse(date + 'T00:00:00.000Z');
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== date ? null : new Date(t).toISOString();
}

// ---- presentation -----------------------------------------------------------------------------------
/** @param {number | null} x */
export const formatScore = (x) => (x === null || !Number.isFinite(x) ? '—' : x.toFixed(4));
/** @param {number} x */
export const formatRate = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) + '%' : '—');
/** @param {number} x */
const short = (x) => { const a = Math.abs(x); return a >= 1e5 || (a > 0 && a < 0.01) ? x.toExponential(2) : Number(x.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : 3)).toString(); };
/** Bin label from recorded bounds. @param {{ kind: string, lower: number | null, upper: number | null, lowerInclusive: boolean }} b */
export function binLabel(b) {
  if (b.kind === 'BELOW_RANGE') return `< ${short(/** @type {number} */ (b.upper))} (below baseline)`;
  if (b.kind === 'ABOVE_RANGE') return `> ${short(/** @type {number} */ (b.lower))} (above baseline)`;
  if (b.lower === b.upper) return `= ${short(/** @type {number} */ (b.lower))}`;
  return `${b.lowerInclusive ? '[' : '('}${short(/** @type {number} */ (b.lower))}, ${short(/** @type {number} */ (b.upper))}]`;
}
/**
 * Rows of a distribution comparison (bins or categories) for the chart and its table view.
 * @param {any} result
 * @returns {Array<{ label: string, reference: number, current: number, referenceCount: number, currentCount: number, contribution: number | null, unseen: boolean }>}
 */
export function distributionRows(result) {
  const d = result.detail ?? {};
  if (Array.isArray(d.bins)) return d.bins.map((b) => ({ label: binLabel(b), reference: b.referenceProportion, current: b.currentProportion, referenceCount: b.referenceCount, currentCount: b.currentCount, contribution: b.contribution, unseen: false }));
  if (Array.isArray(d.categories)) {
    const rows = d.categories.map((c) => ({ label: c.unseen ? `${c.value} (not in baseline)` : c.value, reference: c.referenceProportion, current: c.currentProportion, referenceCount: c.referenceCount, currentCount: c.currentCount, contribution: c.contribution, unseen: !!c.unseen }));
    if (isObj(d.unlistedUnseen)) rows.push({ label: `${d.unlistedUnseen.categories} further unseen values`, reference: 0, current: result.currentCount ? d.unlistedUnseen.currentCount / result.currentCount : 0, referenceCount: 0, currentCount: d.unlistedUnseen.currentCount, contribution: d.unlistedUnseen.contribution, unseen: true });
    return rows;
  }
  return [];
}
/** Features ranked by their contribution to a breach (largest score/threshold ratio first). @param {any[]} results */
export function breachRanking(results) {
  return results.filter((r) => r.outcome === 'DRIFT_THRESHOLD_EXCEEDED').map((r) => ({ ...r, ratio: r.score / r.threshold })).sort((a, b) => b.ratio - a.ratio);
}
