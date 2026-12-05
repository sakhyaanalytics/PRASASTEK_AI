/**
 * QUICKWIN-18 — client helpers for model performance & subgroup fairness monitoring.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an unexpected shape (a value
 * without a valid outcome, an outcome that disagrees with its value and threshold, a "no breach" summary with
 * insufficient findings, a verified actor, an approved reference) is reported as an error — never displayed
 * or repaired. Wording rules:
 *   - "No configured threshold exceeded", never "fair", "bias free", "compliant", "approved" or "safe";
 *   - insufficient / not-evaluable results are never presented as passing;
 *   - a reference is a "Recorded Performance Reference", never approved, certified or validated;
 *   - outcome labels are supplied data and are not independently verified;
 *   - thresholds and minimum group sizes are internal monitoring settings, not legal tests.
 * The browser only PREVIEWS a dataset (header, row count, label and group coverage counts); every metric is
 * calculated by the server.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

/** @param {string} systemId @param {string} [kind] @param {string} [id] */
export const perfPath = (systemId, kind, id) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/performance-monitoring${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}`;
/** @param {string} systemId @param {string | null} [configurationId] */
export const perfEvaluationsPath = (systemId, configurationId) => perfPath(systemId, 'evaluations') + `?${configurationId ? `configurationId=${encodeURIComponent(configurationId)}&` : ''}limit=50`;

export const TASK_LABELS = Object.freeze({ BINARY_CLASSIFICATION: 'Binary classification', REGRESSION: 'Regression' });
export const METRIC_LABELS = Object.freeze({
  ACCURACY: 'Accuracy', PRECISION: 'Precision', RECALL: 'Recall (TPR)', SPECIFICITY: 'Specificity (TNR)', FALSE_POSITIVE_RATE: 'False positive rate', F1: 'F1 score', BALANCED_ACCURACY: 'Balanced accuracy',
  SELECTION_RATE: 'Selection rate', MAE: 'Mean absolute error (MAE)', MSE: 'Mean squared error (MSE)', RMSE: 'Root mean squared error (RMSE)',
});
export const METRIC_FORMULAS = Object.freeze({
  ACCURACY: '(TP + TN) / (TP + TN + FP + FN)', PRECISION: 'TP / (TP + FP)', RECALL: 'TP / (TP + FN)', SPECIFICITY: 'TN / (TN + FP)', FALSE_POSITIVE_RATE: 'FP / (FP + TN)', F1: '2TP / (2TP + FP + FN)',
  BALANCED_ACCURACY: '(TPR + TNR) / 2', SELECTION_RATE: '(TP + FP) / N', MAE: 'Σ |actual − predicted| / N', MSE: 'Σ (actual − predicted)² / N', RMSE: '√MSE',
  DP_DIFFERENCE: '|SelectionRate(group) − SelectionRate(reference group)|', DP_RATIO: 'SelectionRate(group) / SelectionRate(reference group)', EO_DIFFERENCE: '|TPR(group) − TPR(reference group)|',
  FPR_DIFFERENCE: '|FPR(group) − FPR(reference group)|',
});
export const CLASSIFICATION_METRICS = Object.freeze(['ACCURACY', 'PRECISION', 'RECALL', 'SPECIFICITY', 'FALSE_POSITIVE_RATE', 'F1', 'BALANCED_ACCURACY', 'SELECTION_RATE']);
export const CLASSIFICATION_MONITORED = Object.freeze(['ACCURACY', 'PRECISION', 'RECALL', 'SPECIFICITY', 'F1', 'BALANCED_ACCURACY']);
export const REGRESSION_METRICS = Object.freeze(['MAE', 'MSE', 'RMSE']);
export const FAIRNESS_LABELS = Object.freeze({ DP_DIFFERENCE: 'Demographic parity difference', DP_RATIO: 'Demographic parity ratio', EO_DIFFERENCE: 'Equal opportunity (TPR) difference', FPR_DIFFERENCE: 'False positive rate difference' });
export const RATE_LABELS = Object.freeze({ SELECTION_RATE: 'Selection rate', TRUE_POSITIVE_RATE: 'True positive rate', FALSE_POSITIVE_RATE: 'False positive rate' });
export const COMPARISON_LABELS = Object.freeze({ ABSOLUTE_DECREASE: 'decrease vs reference (points)', RELATIVE_INCREASE: 'relative increase vs reference', ABSOLUTE_MAX: 'current value vs absolute bound', ABSOLUTE_DIFFERENCE: 'absolute difference', RATIO_OUTSIDE_BAND: 'ratio vs band' });
export const FINDING_LABELS = Object.freeze({ NO_THRESHOLD_BREACH: 'No configured threshold exceeded', THRESHOLD_EXCEEDED: 'Threshold exceeded', INSUFFICIENT_DATA: 'Insufficient support', NOT_EVALUABLE: 'Not evaluated' });
export const OVERALL_LABELS = Object.freeze({
  NO_THRESHOLD_BREACH: 'No configured threshold exceeded', PERFORMANCE_THRESHOLD_EXCEEDED: 'Performance deterioration detected', FAIRNESS_THRESHOLD_EXCEEDED: 'Fairness metric threshold exceeded',
  PERFORMANCE_AND_FAIRNESS_THRESHOLDS_EXCEEDED: 'Performance deterioration and fairness threshold exceeded', PARTIALLY_EVALUATED: 'Partially evaluated — no breach among evaluable checks',
  INSUFFICIENT_DATA: 'Insufficient data', NOT_EVALUABLE: 'Not evaluated', NOT_CONFIGURED: 'Not configured',
});
export const METRIC_STATUS_LABELS = Object.freeze({ EVALUATED: 'Evaluated', NOT_EVALUABLE: 'Not evaluable', INSUFFICIENT_DATA: 'Insufficient data' });
export const VALID_FINDINGS = Object.freeze(['NO_THRESHOLD_BREACH', 'THRESHOLD_EXCEEDED']);
export const REFERENCE_LABEL_TEXT = 'Recorded Performance Reference';
export const LABEL_STATEMENT = 'Outcome labels are supplied evaluation data and have not been independently validated.';
export const THRESHOLD_NOTE = 'Thresholds and minimum group sizes are internal monitoring settings for this demonstration (illustrative defaults: 0.10 for parity, equal-opportunity and false-positive-rate differences; 30 observations per group; 20 actual positives / negatives per rate). They are not universal acceptable limits, statistical-significance levels or legal safe harbors.';
export const FAIRNESS_NOTE = 'Fairness definitions can conflict: similar selection rates can coexist with different error rates, and high overall accuracy can hide poor performance for a small group. A disparity is a recorded statistical finding, not proof of discrimination; the absence of a breach does not establish fairness, and no statistical significance is claimed.';
export const GROUP_NOTE = 'Groups are explicitly configured, user-supplied synthetic values. They are not inferred, not verified and not assumed to be legally protected characteristics. Do not use real protected-attribute data.';
export const OBSERVATIONAL_NOTE = 'Performance and fairness monitoring is observational: it never changes the risk decision, control mappings, evidence, governance reviews, owner, lifecycle stage or authorization (Unknown), and it never approves, retrains or deploys a model.';
export const DATASET_MAX_CHARS = 1_000_000;
export const DEFAULTS = Object.freeze({ classification: Object.freeze({ ACCURACY: '0.05', RECALL: '0.05', F1: '0.05' }), disparity: '0.1', groupObservations: '30', rateDenominator: '20', reference: '100', evaluation: '50', relative: '0.2' });
/** @param {string} v */ export const overallLabel = (v) => OVERALL_LABELS[v] ?? v;
/** @param {string} v */ export const findingLabel = (v) => FINDING_LABELS[v] ?? v;
/** @param {string} id */ export const metricLabel = (id) => METRIC_LABELS[id] ?? FAIRNESS_LABELS[id] ?? id;

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const CONFIG_ID = /^PMC-[0-9A-F]{16}$/;
const REF_ID = /^PMR-[0-9A-F]{16}$/;
const WINDOW_ID = /^PMW-[0-9A-F]{16}$/;
const EVAL_ID = /^PME-[0-9A-F]{16}$/;
const SHA = /^[0-9a-f]{64}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const iso = (v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const nNum = (v) => v === null || num(v);
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const pos = (v) => Number.isSafeInteger(v) && v >= 1;
const unverified = (x) => x.recordedBy === null && x.actorVerification === 'unverified';

/** @param {any} m */
export function isMetric(m) {
  if (!isObj(m) || !Object.hasOwn(METRIC_LABELS, m.metricId) || !str(m.metricVersion) || !Object.hasOwn(METRIC_STATUS_LABELS, m.status) || !str(m.unit) || !nNum(m.numerator) || !nNum(m.denominator)) return false;
  return m.status === 'EVALUATED' ? num(m.value) && m.reason === null : m.value === null && str(m.reason);
}
/** A finding must carry a value exactly when its outcome is valid, and that value must agree with the outcome. @param {any} f */
export function isFinding(f) {
  if (!isObj(f) || !['PERFORMANCE_COMPARISON', 'FAIRNESS_DISPARITY'].includes(f.checkType) || !str(f.checkKey) || !str(f.metricId) || !str(f.metricVersion) || !Object.hasOwn(COMPARISON_LABELS, f.comparison)
    || !num(f.threshold) || !Object.hasOwn(FINDING_LABELS, f.outcome) || !nNum(f.currentValue) || !nNum(f.referenceValue) || !nNum(f.thresholdUpper)) return false;
  if ((f.checkType === 'FAIRNESS_DISPARITY') !== (str(f.groupValue) && str(f.referenceGroup))) return false;
  if (!VALID_FINDINGS.includes(f.outcome)) return f.value === null && str(f.reason);
  if (!num(f.value) || f.reason !== null) return false;
  const exceeded = f.comparison === 'RATIO_OUTSIDE_BAND' ? num(f.thresholdUpper) && (f.value < f.threshold || f.value > f.thresholdUpper) : f.value > f.threshold;
  return (f.outcome === 'THRESHOLD_EXCEEDED') === exceeded;
}
/** @param {any} r */
function isRate(r) { return isObj(r) && ['EVALUATED', 'INSUFFICIENT_DATA', 'NOT_EVALUABLE'].includes(r.status) && count(r.numerator) && count(r.denominator) && (r.status === 'EVALUATED' ? num(r.value) : r.value === null); }
/** @param {any} g */
export function isGroup(g) {
  return isObj(g) && str(g.group) && typeof g.isReference === 'boolean' && count(g.observations) && isObj(g.confusion) && ['tp', 'tn', 'fp', 'fn'].every((k) => count(g.confusion[k]))
    && g.observations === g.confusion.tp + g.confusion.tn + g.confusion.fp + g.confusion.fn && isObj(g.rates) && Object.keys(RATE_LABELS).every((k) => isRate(g.rates[k]));
}
/** @param {any} r */
export function isReference(r) {
  return isObj(r) && str(r.referenceId) && REF_ID.test(r.referenceId) && str(r.configurationId) && CONFIG_ID.test(r.configurationId) && pos(r.configurationRevision) && pos(r.referenceVersion)
    && r.label === 'RECORDED_PERFORMANCE_REFERENCE' && str(r.modelVersion) && Object.hasOwn(TASK_LABELS, r.taskType) && iso(r.periodStart) && iso(r.periodEnd) && str(r.sourceSha256) && SHA.test(r.sourceSha256)
    && pos(r.recordCount) && pos(r.evaluatedCount) && r.evaluatedCount <= r.recordCount && isObj(r.summary) && isObj(r.thresholds) && Array.isArray(r.metrics) && r.metrics.every(isMetric) && iso(r.recordedAt) && unverified(r)
    && (r.groups === undefined || (Array.isArray(r.groups) && r.groups.every(isGroup)));
}
/** @param {any} e */
export function isEvaluation(e) {
  if (!(isObj(e) && str(e.evaluationId) && EVAL_ID.test(e.evaluationId) && str(e.windowId) && WINDOW_ID.test(e.windowId) && str(e.systemId) && SYSTEM_ID.test(e.systemId) && str(e.configurationId) && CONFIG_ID.test(e.configurationId)
    && pos(e.configurationRevision) && str(e.referenceId) && REF_ID.test(e.referenceId) && str(e.modelVersion) && Object.hasOwn(TASK_LABELS, e.taskType) && iso(e.periodStart) && iso(e.periodEnd) && e.periodStart < e.periodEnd
    && str(e.sourceSha256) && SHA.test(e.sourceSha256) && count(e.recordCount) && count(e.evaluatedCount) && e.evaluatedCount <= e.recordCount && num(e.labelCoverage) && iso(e.submittedAt)
    && Object.hasOwn(OVERALL_LABELS, e.overallStatus) && Object.hasOwn(OVERALL_LABELS, e.performanceStatus) && Object.hasOwn(OVERALL_LABELS, e.fairnessStatus) && isObj(e.summary) && isObj(e.thresholds)
    && Array.isArray(e.metrics) && e.metrics.every(isMetric) && Array.isArray(e.findings) && e.findings.every(isFinding) && unverified(e) && (e.groups === undefined || (Array.isArray(e.groups) && e.groups.every(isGroup))))) return false;
  const exceeded = e.findings.some((f) => f.outcome === 'THRESHOLD_EXCEEDED');
  // A "no breach" status is only possible when every finding was evaluated and none exceeded.
  if (e.overallStatus === 'NO_THRESHOLD_BREACH' && !(e.findings.length > 0 && e.findings.every((f) => f.outcome === 'NO_THRESHOLD_BREACH'))) return false;
  return exceeded === ['PERFORMANCE_THRESHOLD_EXCEEDED', 'FAIRNESS_THRESHOLD_EXCEEDED', 'PERFORMANCE_AND_FAIRNESS_THRESHOLDS_EXCEEDED'].includes(e.overallStatus);
}
/** @param {any} c */
export function isConfiguration(c) {
  return isObj(c) && str(c.configurationId) && CONFIG_ID.test(c.configurationId) && str(c.systemId) && SYSTEM_ID.test(c.systemId) && pos(c.revision) && str(c.modelName) && str(c.modelVersion) && Object.hasOwn(TASK_LABELS, c.taskType)
    && str(c.purpose) && str(c.dataSource) && isObj(c.fields) && str(c.fields.actual) && str(c.fields.prediction) && isObj(c.performanceThresholds) && isObj(c.minimumSamples) && pos(c.minimumSamples.reference) && pos(c.minimumSamples.evaluation)
    && (c.taskType === 'BINARY_CLASSIFICATION' ? isObj(c.labels) && str(c.labels.positive) && str(c.labels.negative) : str(c.outcomeUnit) && c.fairness === null)
    && (c.fairness === null || (isObj(c.fairness) && str(c.fairness.groupField) && Array.isArray(c.fairness.groups) && c.fairness.groups.includes(c.fairness.referenceGroup)))
    && iso(c.createdAt) && iso(c.updatedAt) && (c.activeReferenceId === null || (str(c.activeReferenceId) && REF_ID.test(c.activeReferenceId))) && (c.activeReference === null || isReference(c.activeReference))
    && (c.latestEvaluation === null || isEvaluation(c.latestEvaluation)) && count(c.windowCount) && unverified(c);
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
export function classifyPerfOverviewOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'performance monitoring');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.configurations) || !d.configurations.every((c) => isConfiguration(c) && c.systemId === systemId) || !isObj(d.boundary) || d.boundary.authorizationStatus !== 'UNKNOWN') return bad('performance monitoring');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyPerfConfigurationSaveOutcome(o) {
  if (!o.ok) return failed(o, 'the monitoring configuration');
  const d = o.data;
  if (!isObj(d) || !isConfiguration(d.configuration) || typeof d.replayed !== 'boolean') return bad('the monitoring configuration');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyReferenceSaveOutcome(o) {
  if (!o.ok) return failed(o, 'the performance reference');
  const d = o.data;
  if (!isObj(d) || !isReference(d.reference) || typeof d.replayed !== 'boolean') return bad('the performance reference');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyPerfWindowSaveOutcome(o) {
  if (!o.ok) return { ...failed(o, 'the evaluation'), evaluationId: o.kind === 'http' && isObj(o.data) && str(o.data.evaluationId) ? o.data.evaluationId : null };
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || typeof d.replayed !== 'boolean' || !isObj(d.monitoring)) return bad('the evaluation');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} systemId */
export function classifyPerfEvaluationListOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the evaluation history');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.evaluations) || !d.evaluations.every((e) => isEvaluation(e) && e.systemId === systemId) || !isObj(d.page) || !count(d.page.total)) return bad('the evaluation history');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} evaluationId */
export function classifyPerfEvaluationDetailOutcome(o, evaluationId) {
  if (!o.ok) return failed(o, 'the performance evaluation');
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || d.evaluation.evaluationId !== evaluationId || !Array.isArray(d.evaluation.groups) || !d.evaluation.findings.every((f) => isObj(f.detail)) || !isReference(d.reference)) return bad('the performance evaluation');
  return { ok: true, result: d };
}

// ---- drafts -----------------------------------------------------------------------------------------
const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
const MODEL_VERSION = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
/** Comma / newline separated group list from a text box. @param {string} text */
export const parseGroupList = (text) => text.split(/[,\n]/).map((g) => g.trim()).filter(Boolean);
/** @param {string} v @param {number} min @param {number} max */
const rng = (v, min, max) => { const x = Number(v); return v.trim() !== '' && Number.isFinite(x) && x >= min && x <= max; };
/** @param {string} v @param {number} min @param {number} max */
const int = (v, min, max) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;

/**
 * Client-side checks for immediate feedback only (the server validates again and decides).
 * @param {Record<string, any>} d
 */
export function validatePerfDraft(d) {
  /** @type {Record<string, string>} */
  const e = {};
  const binary = d.taskType === 'BINARY_CLASSIFICATION';
  if (d.modelName.trim().length < 2 || d.modelName.trim().length > 100) e.modelName = 'Enter a model name of 2–100 characters.';
  if (!MODEL_VERSION.test(d.modelVersion.trim())) e.modelVersion = 'Enter a model version of letters, digits and . _ + - (at most 40).';
  if (d.purpose.trim().length < 10 || d.purpose.trim().length > 500) e.purpose = 'Describe the monitoring purpose in 10–500 characters.';
  if (d.dataSource.trim().length < 5 || d.dataSource.trim().length > 300) e.dataSource = 'Describe the data source / provenance in 5–300 characters.';
  const cols = [d.actualField, d.predictionField, binary ? d.scoreField : '', d.recordIdField].map((x) => x.trim()).filter(Boolean);
  if (!FIELD.test(d.actualField.trim())) e.actualField = 'Actual outcome column: letters, digits and underscores, starting with a letter or underscore.';
  if (!FIELD.test(d.predictionField.trim())) e.predictionField = 'Prediction column: letters, digits and underscores, starting with a letter or underscore.';
  if (binary && d.scoreField.trim() && !FIELD.test(d.scoreField.trim())) e.scoreField = 'Score column: a valid column name or empty.';
  if (d.recordIdField.trim() && !FIELD.test(d.recordIdField.trim())) e.recordIdField = 'Record identifier column: a valid column name or empty.';
  if (new Set(cols.map((c) => c.toLowerCase())).size !== cols.length) e.predictionField = 'The outcome, prediction, score and identifier columns must all be different.';
  if (binary) {
    if (!d.positiveLabel.trim() || !d.negativeLabel.trim()) e.labels = 'Enter both the positive and the negative label values.';
    else if (d.positiveLabel.trim() === d.negativeLabel.trim()) e.labels = 'The positive and negative labels must be different.';
    for (const k of CLASSIFICATION_MONITORED) if (d.perf[k] && d.perf[k].trim() !== '' && !rng(d.perf[k], 0.001, 1)) e['perf_' + k] = `${METRIC_LABELS[k]} tolerance: 0.001–1 (absolute decrease) or empty.`;
    if (!CLASSIFICATION_MONITORED.some((k) => d.perf[k] && d.perf[k].trim() !== '')) e.perf = 'Monitor at least one performance metric.';
    if (d.fairnessEnabled) {
      const groups = parseGroupList(d.groups);
      if (!FIELD.test(d.groupField.trim())) e.groupField = 'Group column: a valid column name.';
      else if (cols.map((c) => c.toLowerCase()).includes(d.groupField.trim().toLowerCase())) e.groupField = 'The group column must differ from the outcome, prediction, score and identifier columns.';
      if (groups.length < 2 || groups.length > 10) e.groups = 'List 2–10 group values, separated by commas.';
      else if (new Set(groups.map((g) => g.toLowerCase())).size !== groups.length) e.groups = 'Each group value may appear only once.';
      else if (!groups.includes(d.referenceGroup.trim())) e.referenceGroup = 'The reference group must be one of the listed group values.';
      for (const k of ['dpDifference', 'eoDifference', 'fprDifference']) if (!rng(d[k], 0.001, 1)) e[k] = 'A difference threshold from 0.001 to 1.';
      if (d.dpRatioMin.trim() !== '' && !rng(d.dpRatioMin, 0.01, 0.99)) e.dpRatioMin = 'Empty (not thresholded) or 0.01–0.99.';
      if (!int(d.groupObservations, 10, 10000)) e.groupObservations = 'A whole number from 10 to 10000.';
      if (!int(d.rateDenominator, 5, 10000)) e.rateDenominator = 'A whole number from 5 to 10000.';
    }
  } else {
    if (!d.outcomeUnit.trim() || d.outcomeUnit.trim().length > 24) e.outcomeUnit = 'Enter the outcome unit (e.g. CAD, days), at most 24 characters.';
    let any = false;
    for (const k of ['maeRel', 'maeAbs', 'rmseRel', 'rmseAbs']) {
      const v = d[k].trim(); if (!v) continue; any = true;
      if (k.endsWith('Rel') ? !rng(v, 0.001, 10) : !rng(v, 1e-9, 1e15)) e[k] = k.endsWith('Rel') ? 'Relative increase: a fraction from 0.001 to 10 (0.2 = +20%).' : 'Absolute bound: a positive number in outcome units.';
    }
    if (!any) e.perf = 'Configure at least one MAE or RMSE tolerance or bound.';
  }
  if (!int(d.minReference, 30, 10000)) e.minReference = 'A whole number from 30 to 10000.';
  if (!int(d.minEvaluation, 30, 10000)) e.minEvaluation = 'A whole number from 30 to 10000.';
  return e;
}
/** Request body (definition fields) from a draft. @param {Record<string, any>} d */
export function perfDefinition(d) {
  const binary = d.taskType === 'BINARY_CLASSIFICATION';
  /** @type {Record<string, unknown>} */
  const fields = { actual: d.actualField.trim(), prediction: d.predictionField.trim() };
  if (binary && d.scoreField.trim()) fields.score = d.scoreField.trim();
  if (d.recordIdField.trim()) fields.recordId = d.recordIdField.trim();
  /** @type {Record<string, any>} */
  let performanceThresholds;
  if (binary) performanceThresholds = Object.fromEntries(CLASSIFICATION_MONITORED.filter((k) => d.perf[k] && d.perf[k].trim() !== '').map((k) => [k, Number(d.perf[k])]));
  else {
    performanceThresholds = {};
    for (const [m, rel, abs] of [['MAE', d.maeRel, d.maeAbs], ['RMSE', d.rmseRel, d.rmseAbs]]) {
      const o = {}; if (rel.trim()) o.maxRelativeIncrease = Number(rel); if (abs.trim()) o.absoluteMax = Number(abs);
      if (Object.keys(o).length) performanceThresholds[m] = o;
    }
  }
  return {
    modelName: d.modelName.trim(), modelVersion: d.modelVersion.trim(), taskType: d.taskType, purpose: d.purpose.trim(), dataSource: d.dataSource.trim(), fields,
    ...(binary ? { labels: { positive: d.positiveLabel.trim(), negative: d.negativeLabel.trim() } } : { outcomeUnit: d.outcomeUnit.trim() }),
    performanceThresholds,
    ...(binary && d.fairnessEnabled ? { fairness: { groupField: d.groupField.trim(), groups: parseGroupList(d.groups), referenceGroup: d.referenceGroup.trim(), unrecognizedGroupPolicy: d.policy,
      thresholds: { dpDifference: Number(d.dpDifference), eoDifference: Number(d.eoDifference), fprDifference: Number(d.fprDifference), dpRatioMin: d.dpRatioMin.trim() === '' ? null : Number(d.dpRatioMin) },
      minimumSupport: { groupObservations: Number(d.groupObservations), rateDenominator: Number(d.rateDenominator) } } } : {}),
    minimumSamples: { reference: Number(d.minReference), evaluation: Number(d.minEvaluation) },
  };
}
/**
 * PATCH body with only the top-level definition fields that differ from the current configuration.
 * @param {Record<string, any>} d @param {any} current @param {string} reason @param {string} submissionKey
 */
export function toPerfUpdateRequest(d, current, reason, submissionKey) {
  const next = perfDefinition(d);
  /** @type {Record<string, unknown>} */
  const body = {};
  const cur = { modelName: current.modelName, modelVersion: current.modelVersion, purpose: current.purpose, dataSource: current.dataSource,
    fields: Object.fromEntries(Object.entries(current.fields).filter(([, v]) => v !== null)), labels: current.labels ?? undefined, outcomeUnit: current.outcomeUnit ?? undefined,
    performanceThresholds: current.performanceThresholds, fairness: current.fairness ?? undefined, minimumSamples: current.minimumSamples };
  for (const k of Object.keys(cur)) {
    if (k === 'taskType') continue;
    const a = JSON.stringify(/** @type {any} */ (next)[k] ?? null), b = JSON.stringify(/** @type {any} */ (cur)[k] ?? null);
    if (a !== b) body[k] = /** @type {any} */ (next)[k] ?? null;
  }
  return { ...body, expectedRevision: current.revision, changeReason: reason.trim(), submissionKey };
}

/**
 * Preview of a selected CSV: header, data-row count, label coverage and group coverage COUNTS only (no metric is
 * calculated in the browser; quoted cells containing commas are not split, the server parses strictly).
 * @param {string} text @param {{ columns: string[], actual: string, groupField?: string | null, groups?: string[] }} o
 */
export function previewLabelledCsv(text, { columns, actual, groupField = null, groups = [] }) {
  if (text.length > DATASET_MAX_CHARS) return { ok: false, message: `The file is larger than the ${DATASET_MAX_CHARS.toLocaleString('en-CA')}-character demonstration limit.` };
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = body.split(/\r\n|\n|\r/);
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (!lines.length) return { ok: false, message: 'The file is empty.' };
  const header = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const missing = columns.filter((c) => !header.includes(c));
  const ai = header.indexOf(actual), gi = groupField ? header.indexOf(groupField) : -1;
  let labelled = 0;
  /** @type {Record<string, number>} */
  const groupCounts = Object.fromEntries(groups.map((g) => [g, 0]));
  let otherGroup = 0;
  for (const line of lines.slice(1)) {
    const cells = line.split(',');
    if (ai >= 0 && (cells[ai] ?? '').trim() !== '') labelled++;
    if (gi >= 0) { const g = (cells[gi] ?? '').trim(); if (Object.hasOwn(groupCounts, g)) groupCounts[g]++; else otherGroup++; }
  }
  const rows = lines.length - 1;
  return { ok: true, header, rows, missing, labelled, unlabelled: ai >= 0 ? rows - labelled : null, groupCounts: gi >= 0 ? groupCounts : null, otherGroup: gi >= 0 ? otherGroup : null };
}

/** 'YYYY-MM-DD' (date input) → UTC midnight ISO string, or null. @param {string} date */
export function dateToUtc(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const t = Date.parse(date + 'T00:00:00.000Z');
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== date ? null : new Date(t).toISOString();
}

// ---- presentation -----------------------------------------------------------------------------------
/** @param {number | null | undefined} x */
export const formatValue = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : Math.abs(x) >= 1000 ? x.toLocaleString('en-CA', { maximumFractionDigits: 2 }) : x.toFixed(4));
/** @param {number | null | undefined} x */
export const formatPct = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : (x * 100).toFixed(1) + '%');
/** Signed change for a reference comparison. @param {any} f */
export function comparisonText(f) {
  if (f.value === null) return '—';
  if (f.comparison === 'ABSOLUTE_DECREASE') return f.value > 0 ? `−${f.value.toFixed(4)} (decrease)` : f.value < 0 ? `+${(-f.value).toFixed(4)} (improvement)` : '0.0000 (no change)';
  if (f.comparison === 'RELATIVE_INCREASE') return `${f.value >= 0 ? '+' : ''}${(f.value * 100).toFixed(1)}% vs reference`;
  if (f.comparison === 'ABSOLUTE_MAX') return formatValue(f.value);
  return f.value.toFixed(4);
}
/** @param {any} f */
export function thresholdText(f) {
  if (f.comparison === 'ABSOLUTE_DECREASE') return `decrease > ${f.threshold}`;
  if (f.comparison === 'RELATIVE_INCREASE') return `increase > ${(f.threshold * 100).toFixed(1)}%`;
  if (f.comparison === 'ABSOLUTE_MAX') return `value > ${formatValue(f.threshold)}`;
  if (f.comparison === 'RATIO_OUTSIDE_BAND') return `outside [${f.threshold}, ${f.thresholdUpper}]`;
  return `difference > ${f.threshold}`;
}
/** Findings that exceeded, ranked by value ÷ threshold. @param {any[]} findings */
export const breachList = (findings) => findings.filter((f) => f.outcome === 'THRESHOLD_EXCEEDED').map((f) => ({ ...f, ratio: f.comparison === 'RATIO_OUTSIDE_BAND' ? Math.max(f.threshold / Math.max(f.value, 1e-12), f.value / f.thresholdUpper) : f.value / f.threshold })).sort((a, b) => b.ratio - a.ratio);
