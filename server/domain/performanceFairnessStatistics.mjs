/**
 * QUICKWIN-18 — model performance & subgroup fairness statistics (pure domain logic: no I/O, no SDKs,
 * no randomness, no clock).
 *
 * Every value is calculated here from ACTUAL supplied labelled data; nothing is simulated, inferred or
 * accepted from a client. Ground truth is never substituted by predictions and no column is ever treated
 * as an outcome, prediction or group attribute unless it is explicitly configured as one.
 *
 * Binary classification (explicit positive / negative label strings, exact match after trimming):
 *   confusion matrix TP / TN / FP / FN over rows where BOTH the actual outcome and the prediction are
 *   present; Accuracy (TP+TN)/N, Precision TP/(TP+FP), Recall = TPR TP/(TP+FN), Specificity = TNR
 *   TN/(TN+FP), FPR FP/(FP+TN), F1 2TP/(2TP+FP+FN), Balanced accuracy (TPR+TNR)/2, Selection rate
 *   (TP+FP)/N. A zero denominator gives NOT_EVALUABLE with a reason — never NaN, Infinity or 0.
 * Regression: MAE Σ|a−p|/N, MSE Σ(a−p)²/N, RMSE √MSE over rows where both values are present
 *   (Neumaier-compensated sums in row order).
 * Subgroups (binary only, explicitly configured categorical attribute and value list, explicit reference
 *   group): per-group confusion matrices, selection rate, TPR, FPR; demographic-parity difference |SR(g) −
 *   SR(ref)| and ratio SR(g)/SR(ref); equal-opportunity difference |TPR(g) − TPR(ref)|; FPR difference
 *   |FPR(g) − FPR(ref)|; equalized-odds diagnostic max(EO difference, FPR difference). A rate is used only
 *   when its group meets the configured minimum support (internal demonstration settings), otherwise the
 *   comparison is INSUFFICIENT_DATA — never treated as "no disparity".
 *
 * Numerical precision: IEEE-754 double arithmetic; every reported ratio / difference / error is rounded to
 * METRIC_DECIMALS (12) decimal places (Number(x.toFixed(12))) BEFORE it is stored or compared with a
 * threshold, so a comparison never depends on binary representation noise (e.g. 0.6 − 0.5).
 * These are statistical descriptions of a supplied dataset — not legal tests, not proof of discrimination
 * or of its absence, and not statistical-significance results.
 */
import { parseCsv } from './driftStatistics.mjs';

export { parseCsv };

export const METRIC_DECIMALS = 12;
/** Deterministic rounding used for every stored value. @param {number} x */
export const roundMetric = (x) => {
  if (!Number.isFinite(x)) throw new Error('non-finite metric value');
  const v = Math.abs(x) < 1e21 ? Number(x.toFixed(METRIC_DECIMALS)) : x;
  return Object.is(v, -0) ? 0 : v;
};

export const TASK_TYPES = Object.freeze(['BINARY_CLASSIFICATION', 'REGRESSION']);
export const BINARY_VERSION = 'BINARY-CONFUSION-v1';
export const REGRESSION_VERSION = 'REGRESSION-ERROR-v1';
export const GROUP_RATE_VERSION = 'GROUP-RATE-v1';
export const DISPARITY_VERSION = 'GROUP-DISPARITY-ABS-v1';
export const RATIO_VERSION = 'GROUP-RATIO-v1';
export const EQUALIZED_ODDS_VERSION = 'EQUALIZED-ODDS-MAX-ABS-v1';
export const COMPARISON_VERSION = 'REFERENCE-COMPARISON-v1';

/** Overall metrics. `direction` decides what deterioration means for a reference comparison. */
export const METRICS = Object.freeze({
  ACCURACY: Object.freeze({ metricId: 'ACCURACY', version: BINARY_VERSION, name: 'Accuracy', formula: '(TP + TN) / (TP + TN + FP + FN)', direction: 'HIGHER_IS_BETTER', unit: 'proportion' }),
  PRECISION: Object.freeze({ metricId: 'PRECISION', version: BINARY_VERSION, name: 'Precision', formula: 'TP / (TP + FP)', direction: 'HIGHER_IS_BETTER', unit: 'proportion' }),
  RECALL: Object.freeze({ metricId: 'RECALL', version: BINARY_VERSION, name: 'Recall (true positive rate)', formula: 'TP / (TP + FN)', direction: 'HIGHER_IS_BETTER', unit: 'proportion' }),
  SPECIFICITY: Object.freeze({ metricId: 'SPECIFICITY', version: BINARY_VERSION, name: 'Specificity (true negative rate)', formula: 'TN / (TN + FP)', direction: 'HIGHER_IS_BETTER', unit: 'proportion' }),
  FALSE_POSITIVE_RATE: Object.freeze({ metricId: 'FALSE_POSITIVE_RATE', version: BINARY_VERSION, name: 'False positive rate', formula: 'FP / (FP + TN)', direction: 'LOWER_IS_BETTER', unit: 'proportion' }),
  F1: Object.freeze({ metricId: 'F1', version: BINARY_VERSION, name: 'F1 score', formula: '2TP / (2TP + FP + FN)', direction: 'HIGHER_IS_BETTER', unit: 'proportion' }),
  BALANCED_ACCURACY: Object.freeze({ metricId: 'BALANCED_ACCURACY', version: BINARY_VERSION, name: 'Balanced accuracy', formula: '(TPR + TNR) / 2', direction: 'HIGHER_IS_BETTER', unit: 'proportion' }),
  SELECTION_RATE: Object.freeze({ metricId: 'SELECTION_RATE', version: BINARY_VERSION, name: 'Selection rate', formula: '(TP + FP) / N', direction: 'NONE', unit: 'proportion' }),
  MAE: Object.freeze({ metricId: 'MAE', version: REGRESSION_VERSION, name: 'Mean absolute error', formula: 'Σ |actual − predicted| / N', direction: 'LOWER_IS_BETTER', unit: 'outcome unit' }),
  MSE: Object.freeze({ metricId: 'MSE', version: REGRESSION_VERSION, name: 'Mean squared error', formula: 'Σ (actual − predicted)² / N', direction: 'LOWER_IS_BETTER', unit: 'outcome unit²' }),
  RMSE: Object.freeze({ metricId: 'RMSE', version: REGRESSION_VERSION, name: 'Root mean squared error', formula: '√MSE', direction: 'LOWER_IS_BETTER', unit: 'outcome unit' }),
});
export const BINARY_METRIC_IDS = Object.freeze(['ACCURACY', 'PRECISION', 'RECALL', 'SPECIFICITY', 'FALSE_POSITIVE_RATE', 'F1', 'BALANCED_ACCURACY', 'SELECTION_RATE']);
export const REGRESSION_METRIC_IDS = Object.freeze(['MAE', 'MSE', 'RMSE']);
/** Metrics a classification reference comparison may monitor (absolute decrease in proportion points). */
export const CLASSIFICATION_MONITORED = Object.freeze(['ACCURACY', 'PRECISION', 'RECALL', 'SPECIFICITY', 'F1', 'BALANCED_ACCURACY']);
/** Metrics a regression reference comparison may monitor (relative increase and / or absolute bound). */
export const REGRESSION_MONITORED = Object.freeze(['MAE', 'RMSE']);

export const GROUP_RATES = Object.freeze({
  SELECTION_RATE: Object.freeze({ metricId: 'SELECTION_RATE', version: GROUP_RATE_VERSION, name: 'Group selection rate', formula: 'Predicted positive / group observations', support: 'groupObservations' }),
  TRUE_POSITIVE_RATE: Object.freeze({ metricId: 'TRUE_POSITIVE_RATE', version: GROUP_RATE_VERSION, name: 'Group true positive rate', formula: 'TP / (TP + FN) — requires actual positives', support: 'rateDenominator' }),
  FALSE_POSITIVE_RATE: Object.freeze({ metricId: 'FALSE_POSITIVE_RATE', version: GROUP_RATE_VERSION, name: 'Group false positive rate', formula: 'FP / (FP + TN) — requires actual negatives', support: 'rateDenominator' }),
});
export const FAIRNESS_METRICS = Object.freeze({
  DP_DIFFERENCE: Object.freeze({ metricId: 'DP_DIFFERENCE', version: DISPARITY_VERSION, name: 'Demographic parity difference', formula: '|SelectionRate(group) − SelectionRate(reference)|', comparison: 'ABSOLUTE_DIFFERENCE', rate: 'SELECTION_RATE' }),
  DP_RATIO: Object.freeze({ metricId: 'DP_RATIO', version: RATIO_VERSION, name: 'Demographic parity ratio', formula: 'SelectionRate(group) / SelectionRate(reference); not evaluable when the reference selection rate is 0', comparison: 'RATIO_OUTSIDE_BAND', rate: 'SELECTION_RATE' }),
  EO_DIFFERENCE: Object.freeze({ metricId: 'EO_DIFFERENCE', version: DISPARITY_VERSION, name: 'Equal opportunity difference', formula: '|TPR(group) − TPR(reference)|', comparison: 'ABSOLUTE_DIFFERENCE', rate: 'TRUE_POSITIVE_RATE' }),
  FPR_DIFFERENCE: Object.freeze({ metricId: 'FPR_DIFFERENCE', version: DISPARITY_VERSION, name: 'False positive rate difference', formula: '|FPR(group) − FPR(reference)|', comparison: 'ABSOLUTE_DIFFERENCE', rate: 'FALSE_POSITIVE_RATE' }),
  EQUALIZED_ODDS_MAX: Object.freeze({ metricId: 'EQUALIZED_ODDS_MAX', version: EQUALIZED_ODDS_VERSION, name: 'Equalized-odds diagnostic (maximum component)', formula: 'max(|TPR(group) − TPR(reference)|, |FPR(group) − FPR(reference)|) — diagnostic only, not thresholded', comparison: 'NONE', rate: null }),
});
export const COMPARISONS = Object.freeze(['ABSOLUTE_DECREASE', 'RELATIVE_INCREASE', 'ABSOLUTE_MAX', 'ABSOLUTE_DIFFERENCE', 'RATIO_OUTSIDE_BAND']);
export const FINDING_OUTCOMES = Object.freeze(['NO_THRESHOLD_BREACH', 'THRESHOLD_EXCEEDED', 'INSUFFICIENT_DATA', 'NOT_EVALUABLE']);
export const VALID_FINDING_OUTCOMES = Object.freeze(['NO_THRESHOLD_BREACH', 'THRESHOLD_EXCEEDED']);
export const METRIC_STATUSES = Object.freeze(['EVALUATED', 'NOT_EVALUABLE', 'INSUFFICIENT_DATA']);
export const OVERALL_STATUSES = Object.freeze(['NO_THRESHOLD_BREACH', 'PERFORMANCE_THRESHOLD_EXCEEDED', 'FAIRNESS_THRESHOLD_EXCEEDED', 'PERFORMANCE_AND_FAIRNESS_THRESHOLDS_EXCEEDED', 'PARTIALLY_EVALUATED', 'INSUFFICIENT_DATA', 'NOT_EVALUABLE']);
export const PART_STATUSES = Object.freeze(['NO_THRESHOLD_BREACH', 'PERFORMANCE_THRESHOLD_EXCEEDED', 'FAIRNESS_THRESHOLD_EXCEEDED', 'PARTIALLY_EVALUATED', 'INSUFFICIENT_DATA', 'NOT_EVALUABLE', 'NOT_CONFIGURED']);

export const LABEL_STATEMENT = 'Outcome labels are supplied evaluation data and have not been independently validated.';

/** Strict decimal number (same grammar as QUICKWIN-17): no '+', no spaces, no NaN / Infinity tokens. */
const NUMBER_PATTERN = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?$/;
export const NUMERIC_ABS_MAX = 1e15;
const ROW_LIST_MAX = 10;

// ---- column parsing --------------------------------------------------------------------------------

/** @param {number[]} rows */
const rowList = (rows) => rows.slice(0, ROW_LIST_MAX).join(', ') + (rows.length > ROW_LIST_MAX ? `, … (${rows.length} rows)` : '');

/**
 * Binary label column: empty → missing; exactly the positive / negative label → 1 / 0; anything else invalid.
 * @param {string[]} raw @param {{ positive: string, negative: string }} labels
 * @returns {{ values: Array<0 | 1 | null>, missing: number, invalidRows: number[] }}
 */
export function parseBinaryColumn(raw, labels) {
  /** @type {Array<0 | 1 | null>} */
  const values = [];
  const invalidRows = [];
  let missing = 0;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i].trim();
    if (v === '') { values.push(null); missing++; continue; }
    if (v === labels.positive) values.push(1);
    else if (v === labels.negative) values.push(0);
    else { values.push(null); invalidRows.push(i + 1); }
  }
  return { values, missing, invalidRows };
}

/**
 * Numeric column: empty → missing; strict finite decimal with |x| ≤ 1e15 otherwise invalid.
 * @param {string[]} raw @param {{ min?: number, max?: number }} [range]
 * @returns {{ values: Array<number | null>, missing: number, invalidRows: number[] }}
 */
export function parseNumericColumn(raw, range = {}) {
  /** @type {Array<number | null>} */
  const values = [];
  const invalidRows = [];
  let missing = 0;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i].trim();
    if (v === '') { values.push(null); missing++; continue; }
    const x = NUMBER_PATTERN.test(v) ? Number(v) : NaN;
    if (!Number.isFinite(x) || Math.abs(x) > NUMERIC_ABS_MAX || (range.min !== undefined && x < range.min) || (range.max !== undefined && x > range.max)) { values.push(null); invalidRows.push(i + 1); continue; }
    values.push(Object.is(x, -0) ? 0 : x);
  }
  return { values, missing, invalidRows };
}

// ---- metric helpers --------------------------------------------------------------------------------

/**
 * @typedef {{ metricId: string, version: string, status: 'EVALUATED' | 'NOT_EVALUABLE' | 'INSUFFICIENT_DATA', value: number | null, numerator: number | null, denominator: number | null, unit: string, reason: string | null }} MetricResult
 */
/** @param {string} id @param {number} num @param {number} den @param {string} zeroReason @returns {MetricResult} */
function ratio(id, num, den, zeroReason) {
  const m = /** @type {any} */ (METRICS)[id];
  if (den === 0) return { metricId: id, version: m.version, status: 'NOT_EVALUABLE', value: null, numerator: num, denominator: 0, unit: m.unit, reason: zeroReason };
  return { metricId: id, version: m.version, status: 'EVALUATED', value: roundMetric(num / den), numerator: num, denominator: den, unit: m.unit, reason: null };
}
/** @param {MetricResult} m @param {string} reason @returns {MetricResult} */
const insufficient = (m, reason) => ({ ...m, status: 'INSUFFICIENT_DATA', value: null, reason });

/**
 * Binary-classification metrics from a confusion matrix. @param {{ tp: number, tn: number, fp: number, fn: number }} c
 * @returns {MetricResult[]}
 */
export function binaryMetrics({ tp, tn, fp, fn }) {
  const n = tp + tn + fp + fn;
  const recall = ratio('RECALL', tp, tp + fn, 'No actual positive outcomes (TP + FN = 0): recall is undefined.');
  const spec = ratio('SPECIFICITY', tn, tn + fp, 'No actual negative outcomes (TN + FP = 0): specificity is undefined.');
  /** @type {MetricResult} */
  const balanced = recall.status === 'EVALUATED' && spec.status === 'EVALUATED'
    ? { metricId: 'BALANCED_ACCURACY', version: BINARY_VERSION, status: 'EVALUATED', value: roundMetric(((tp / (tp + fn)) + (tn / (tn + fp))) / 2), numerator: null, denominator: null, unit: 'proportion', reason: null }
    : { metricId: 'BALANCED_ACCURACY', version: BINARY_VERSION, status: 'NOT_EVALUABLE', value: null, numerator: null, denominator: null, unit: 'proportion', reason: 'Balanced accuracy needs both recall and specificity; at least one has a zero denominator.' };
  return [
    ratio('ACCURACY', tp + tn, n, 'No evaluated observations (N = 0).'),
    ratio('PRECISION', tp, tp + fp, 'No positive predictions (TP + FP = 0): precision is undefined.'),
    recall,
    spec,
    ratio('FALSE_POSITIVE_RATE', fp, fp + tn, 'No actual negative outcomes (FP + TN = 0): the false positive rate is undefined.'),
    ratio('F1', 2 * tp, 2 * tp + fp + fn, 'No positive predictions and no actual positives (2TP + FP + FN = 0): F1 is undefined.'),
    balanced,
    ratio('SELECTION_RATE', tp + fp, n, 'No evaluated observations (N = 0).'),
  ];
}

/** Neumaier-compensated running sum (deterministic for a fixed order). */
function compensatedSum() {
  let sum = 0, c = 0;
  return {
    /** @param {number} x */ add(x) { const t = sum + x; c += Math.abs(sum) >= Math.abs(x) ? (sum - t) + x : (x - t) + sum; sum = t; },
    value() { return sum + c; },
  };
}

/**
 * Regression metrics over paired values. @param {number[]} actual @param {number[]} predicted @param {string} unit
 * @returns {MetricResult[]}
 */
export function regressionMetrics(actual, predicted, unit) {
  const n = actual.length;
  if (n === 0) return REGRESSION_METRIC_IDS.map((id) => ({ metricId: id, version: REGRESSION_VERSION, status: /** @type {const} */ ('NOT_EVALUABLE'), value: null, numerator: null, denominator: 0, unit: id === 'MSE' ? `${unit}²` : unit, reason: 'No evaluated observations (N = 0).' }));
  const abs = compensatedSum(), sq = compensatedSum();
  for (let i = 0; i < n; i++) { const e = actual[i] - predicted[i]; abs.add(Math.abs(e)); sq.add(e * e); }
  const mse = sq.value() / n;
  return [
    { metricId: 'MAE', version: REGRESSION_VERSION, status: 'EVALUATED', value: roundMetric(abs.value() / n), numerator: roundMetric(abs.value()), denominator: n, unit, reason: null },
    { metricId: 'MSE', version: REGRESSION_VERSION, status: 'EVALUATED', value: roundMetric(mse), numerator: roundMetric(sq.value()), denominator: n, unit: `${unit}²`, reason: null },
    { metricId: 'RMSE', version: REGRESSION_VERSION, status: 'EVALUATED', value: roundMetric(Math.sqrt(mse)), numerator: null, denominator: n, unit, reason: null },
  ];
}

/**
 * @typedef {{ status: 'EVALUATED' | 'INSUFFICIENT_DATA' | 'NOT_EVALUABLE', value: number | null, numerator: number, denominator: number, required: number, reason: string | null }} GroupRate
 */
/** @param {number} num @param {number} den @param {number} required @param {string} group @param {string} what */
function groupRate(num, den, required, group, what) {
  /** @type {GroupRate} */
  const base = { status: 'EVALUATED', value: null, numerator: num, denominator: den, required, reason: null };
  if (den < required) return { ...base, status: den === 0 ? 'NOT_EVALUABLE' : 'INSUFFICIENT_DATA', reason: `Group “${group}” has ${den} ${what}; at least ${required} are required by the configured internal minimum support.` };
  if (den === 0) return { ...base, status: 'NOT_EVALUABLE', reason: `Group “${group}” has no ${what}.` };
  return { ...base, value: roundMetric(num / den) };
}

/**
 * Per-group confusion matrices and rates. @param {Array<0 | 1>} actual @param {Array<0 | 1>} predicted @param {Array<string | null>} group
 * @param {{ groups: string[], referenceGroup: string, minimumSupport: { groupObservations: number, rateDenominator: number } }} f
 */
export function groupResults(actual, predicted, group, f) {
  /** @type {Map<string, { tp: number, tn: number, fp: number, fn: number }>} */
  const cm = new Map(f.groups.map((g) => [g, { tp: 0, tn: 0, fp: 0, fn: 0 }]));
  for (let i = 0; i < actual.length; i++) {
    const g = group[i];
    if (g === null) continue;
    const c = cm.get(g);
    if (!c) continue;
    if (actual[i] === 1) { if (predicted[i] === 1) c.tp++; else c.fn++; } else if (predicted[i] === 1) c.fp++; else c.tn++;
  }
  const ms = f.minimumSupport;
  return f.groups.map((g) => {
    const c = /** @type {{ tp: number, tn: number, fp: number, fn: number }} */ (cm.get(g));
    const n = c.tp + c.tn + c.fp + c.fn;
    const actualPositive = c.tp + c.fn, actualNegative = c.tn + c.fp, predictedPositive = c.tp + c.fp, predictedNegative = c.tn + c.fn;
    return {
      group: g, isReference: g === f.referenceGroup, observations: n, confusion: { ...c }, actualPositive, actualNegative, predictedPositive, predictedNegative,
      rates: {
        SELECTION_RATE: groupRate(predictedPositive, n, ms.groupObservations, g, 'observation(s)'),
        TRUE_POSITIVE_RATE: groupRate(c.tp, actualPositive, ms.rateDenominator, g, 'actual positive outcome(s)'),
        FALSE_POSITIVE_RATE: groupRate(c.fp, actualNegative, ms.rateDenominator, g, 'actual negative outcome(s)'),
      },
    };
  });
}

/**
 * @typedef {{ checkType: 'PERFORMANCE_COMPARISON' | 'FAIRNESS_DISPARITY', checkKey: string, metricId: string, metricVersion: string, comparison: string, groupValue: string | null, referenceGroup: string | null,
 *   value: number | null, currentValue: number | null, referenceValue: number | null, threshold: number, thresholdUpper: number | null, outcome: string, reason: string | null, detail: Record<string, any> }} Finding
 */

/**
 * Disparities of every non-reference group against the reference group.
 * @param {ReturnType<typeof groupResults>} groups
 * @param {{ referenceGroup: string, thresholds: { dpDifference: number, eoDifference: number, fprDifference: number, dpRatioMin: number | null } }} f
 * @returns {{ findings: Finding[], comparisons: Array<Record<string, any>> }}
 */
export function fairnessFindings(groups, f) {
  const ref = groups.find((g) => g.isReference);
  /** @type {Finding[]} */
  const findings = [];
  /** @type {Array<Record<string, any>>} */
  const comparisons = [];
  if (!ref) return { findings, comparisons };
  for (const g of groups) {
    if (g.isReference) continue;
    /** @type {Record<string, any>} */
    const cmp = { group: g.group, referenceGroup: ref.group };
    /** @param {'DP_DIFFERENCE' | 'DP_RATIO' | 'EO_DIFFERENCE' | 'FPR_DIFFERENCE'} id @param {number} threshold @param {number | null} upper */
    const add = (id, threshold, upper) => {
      const def = FAIRNESS_METRICS[id];
      const rid = /** @type {'SELECTION_RATE'} */ (def.rate);
      const a = g.rates[rid], b = ref.rates[rid];
      const detail = { rate: rid, group: { value: a.value, numerator: a.numerator, denominator: a.denominator, status: a.status }, reference: { value: b.value, numerator: b.numerator, denominator: b.denominator, status: b.status },
        groupObservations: g.observations, referenceObservations: ref.observations, required: a.required, formula: def.formula };
      /** @type {Finding} */
      const base = { checkType: 'FAIRNESS_DISPARITY', checkKey: `${id}:${g.group}`, metricId: id, metricVersion: def.version, comparison: def.comparison, groupValue: g.group, referenceGroup: ref.group,
        value: null, currentValue: a.value, referenceValue: b.value, threshold, thresholdUpper: upper, outcome: 'INSUFFICIENT_DATA', reason: null, detail };
      if (a.status !== 'EVALUATED' || b.status !== 'EVALUATED') {
        const why = [a.status !== 'EVALUATED' ? a.reason : null, b.status !== 'EVALUATED' ? b.reason : null].filter(Boolean).join(' ');
        const outcome = a.status === 'NOT_EVALUABLE' || b.status === 'NOT_EVALUABLE' ? 'NOT_EVALUABLE' : 'INSUFFICIENT_DATA';
        findings.push({ ...base, outcome, reason: `${why} No disparity result was inferred.` });
        cmp[id] = { status: outcome, value: null };
        return null;
      }
      const av = /** @type {number} */ (a.value), bv = /** @type {number} */ (b.value);
      if (id === 'DP_RATIO') {
        if (bv === 0) { findings.push({ ...base, outcome: 'NOT_EVALUABLE', reason: `The reference group “${ref.group}” has a selection rate of 0, so the ratio is undefined. No disparity result was inferred.` }); cmp[id] = { status: 'NOT_EVALUABLE', value: null }; return null; }
        const value = roundMetric(av / bv);
        const exceeded = value < threshold || value > /** @type {number} */ (upper);
        findings.push({ ...base, value, outcome: exceeded ? 'THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH' });
        cmp[id] = { status: 'EVALUATED', value };
        return value;
      }
      const value = roundMetric(Math.abs(av - bv));
      findings.push({ ...base, value, outcome: value > threshold ? 'THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH' });
      cmp[id] = { status: 'EVALUATED', value };
      return value;
    };
    const t = f.thresholds;
    add('DP_DIFFERENCE', t.dpDifference, null);
    if (t.dpRatioMin !== null) add('DP_RATIO', t.dpRatioMin, roundMetric(1 / t.dpRatioMin));
    else {
      // Reported for information only (no ratio policy configured).
      const a = g.rates.SELECTION_RATE, b = ref.rates.SELECTION_RATE;
      cmp.DP_RATIO = a.status === 'EVALUATED' && b.status === 'EVALUATED' && b.value !== 0 ? { status: 'EVALUATED', value: roundMetric(/** @type {number} */ (a.value) / /** @type {number} */ (b.value)), thresholded: false } : { status: 'NOT_EVALUABLE', value: null, thresholded: false };
    }
    const eo = add('EO_DIFFERENCE', t.eoDifference, null);
    const fpr = add('FPR_DIFFERENCE', t.fprDifference, null);
    cmp.EQUALIZED_ODDS_MAX = eo !== null && fpr !== null ? { status: 'EVALUATED', value: Math.max(eo, fpr), components: { EO_DIFFERENCE: eo, FPR_DIFFERENCE: fpr } } : { status: 'NOT_EVALUABLE', value: null, components: { EO_DIFFERENCE: eo, FPR_DIFFERENCE: fpr } };
    comparisons.push(cmp);
  }
  return { findings, comparisons };
}

/**
 * Current-versus-reference comparison of overall metrics.
 * Classification: deterioration = reference − current (absolute, proportion points); breach when > tolerance.
 * Regression: relative increase = (current − reference) / reference (breach when > tolerance; undefined when the
 * reference error is 0) and / or an absolute bound on the current value (outcome units).
 * @param {string} taskType @param {MetricResult[]} reference @param {MetricResult[]} current @param {Record<string, any>} thresholds
 * @returns {Finding[]}
 */
export function performanceFindings(taskType, reference, current, thresholds) {
  const byId = (/** @type {MetricResult[]} */ xs) => new Map(xs.map((m) => [m.metricId, m]));
  const R = byId(reference), C = byId(current);
  /** @type {Finding[]} */
  const out = [];
  /** @param {string} id @param {string} comparison @param {number} threshold */
  const base = (id, comparison, threshold) => ({ checkType: /** @type {const} */ ('PERFORMANCE_COMPARISON'), checkKey: `${id}:${comparison}`, metricId: id, metricVersion: COMPARISON_VERSION, comparison, groupValue: null, referenceGroup: null,
    value: null, currentValue: C.get(id)?.value ?? null, referenceValue: R.get(id)?.value ?? null, threshold, thresholdUpper: null, outcome: 'NOT_EVALUABLE', reason: /** @type {string | null} */ (null),
    detail: { metric: (/** @type {any} */ (METRICS))[id]?.name ?? id, metricVersion: C.get(id)?.version ?? null, unit: C.get(id)?.unit ?? null, current: C.get(id) ?? null, reference: R.get(id) ?? null } });
  /** @param {string} id */
  const unusable = (id) => {
    const r = R.get(id), c = C.get(id);
    if (!c || c.status !== 'EVALUATED') return { outcome: c?.status === 'INSUFFICIENT_DATA' ? 'INSUFFICIENT_DATA' : 'NOT_EVALUABLE', reason: `The current ${id} is not evaluable${c?.reason ? `: ${c.reason}` : '.'} No deterioration result was inferred.` };
    if (!r || r.status !== 'EVALUATED') return { outcome: 'NOT_EVALUABLE', reason: `The recorded reference ${id} is not evaluable${r?.reason ? `: ${r.reason}` : '.'} No deterioration result was inferred.` };
    return null;
  };
  if (taskType === 'BINARY_CLASSIFICATION') {
    for (const id of CLASSIFICATION_MONITORED) {
      const t = thresholds[id];
      if (typeof t !== 'number') continue;
      const b = base(id, 'ABSOLUTE_DECREASE', t);
      const u = unusable(id);
      if (u) { out.push({ ...b, ...u }); continue; }
      const value = roundMetric(/** @type {number} */ (R.get(id)?.value) - /** @type {number} */ (C.get(id)?.value));
      out.push({ ...b, value, outcome: value > t ? 'THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH', detail: { ...b.detail, deterioration: value, signedChange: roundMetric(-value) } });
    }
    return out;
  }
  for (const id of REGRESSION_MONITORED) {
    const t = thresholds[id];
    if (!t) continue;
    if (typeof t.maxRelativeIncrease === 'number') {
      const b = base(id, 'RELATIVE_INCREASE', t.maxRelativeIncrease);
      const u = unusable(id);
      if (u) out.push({ ...b, ...u });
      else if (R.get(id)?.value === 0) out.push({ ...b, outcome: 'NOT_EVALUABLE', reason: `The recorded reference ${id} is 0, so a relative change is undefined. No deterioration result was inferred.` });
      else {
        const r = /** @type {number} */ (R.get(id)?.value), c = /** @type {number} */ (C.get(id)?.value);
        const value = roundMetric((c - r) / r);
        out.push({ ...b, value, outcome: value > t.maxRelativeIncrease ? 'THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH', detail: { ...b.detail, absoluteChange: roundMetric(c - r), relativeChange: value } });
      }
    }
    if (typeof t.absoluteMax === 'number') {
      const b = { ...base(id, 'ABSOLUTE_MAX', t.absoluteMax), referenceValue: null };
      const c = C.get(id);
      if (!c || c.status !== 'EVALUATED') out.push({ ...b, outcome: c?.status === 'INSUFFICIENT_DATA' ? 'INSUFFICIENT_DATA' : 'NOT_EVALUABLE', reason: `The current ${id} is not evaluable. No result was inferred.` });
      else out.push({ ...b, value: c.value, outcome: /** @type {number} */ (c.value) > t.absoluteMax ? 'THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH' });
    }
  }
  return out;
}

// ---- dataset evaluation ----------------------------------------------------------------------------

/**
 * @typedef {{ taskType: string, fields: { actual: string, prediction: string, score: string | null, recordId: string | null }, labels: { positive: string, negative: string } | null, outcomeUnit: string | null,
 *   fairness: null | { groupField: string, groups: string[], referenceGroup: string, unrecognizedGroupPolicy: 'REJECT' | 'EXCLUDE', thresholds: { dpDifference: number, eoDifference: number, fprDifference: number, dpRatioMin: number | null },
 *     minimumSupport: { groupObservations: number, rateDenominator: number } } }} EvaluationDefinition
 */

/** Configured column names (in a fixed order) that must be present in the dataset. @param {EvaluationDefinition} d */
export function configuredColumns(d) {
  return [d.fields.actual, d.fields.prediction, ...(d.fields.score ? [d.fields.score] : []), ...(d.fields.recordId ? [d.fields.recordId] : []), ...(d.fairness ? [d.fairness.groupField] : [])];
}

/**
 * Evaluate one labelled dataset. Invalid data (a value outside the configured domain) rejects the whole
 * dataset; missing values are excluded from metrics and counted (never imputed, never replaced by predictions).
 * @param {EvaluationDefinition} d
 * @param {{ header: string[], rows: string[][] }} parsed
 * @param {{ minimumRecords: number }} opts
 */
export function evaluateDataset(d, parsed, { minimumRecords }) {
  const cols = configuredColumns(d);
  const missingCols = cols.filter((c) => !parsed.header.includes(c));
  if (missingCols.length) return { ok: /** @type {const} */ (false), kind: /** @type {const} */ ('SCHEMA'), missing: missingCols };
  const col = (/** @type {string} */ name) => { const idx = parsed.header.indexOf(name); return parsed.rows.map((r) => r[idx]); };
  const configured = new Set(cols);
  const ignoredColumns = parsed.header.filter((h) => !configured.has(h));
  const records = parsed.rows.length;
  /** @type {Record<string, string>} */
  const errors = {};
  const binary = d.taskType === 'BINARY_CLASSIFICATION';
  const labels = /** @type {{ positive: string, negative: string }} */ (d.labels);
  const act = binary ? parseBinaryColumn(col(d.fields.actual), labels) : parseNumericColumn(col(d.fields.actual));
  const pred = binary ? parseBinaryColumn(col(d.fields.prediction), labels) : parseNumericColumn(col(d.fields.prediction));
  const domain = binary ? `exactly “${labels.positive}” or “${labels.negative}” (or empty for missing)` : 'finite numbers with |value| ≤ 1e15 (or empty for missing)';
  if (act.invalidRows.length) errors[d.fields.actual] = `Actual outcome values must be ${domain}; data rows ${rowList(act.invalidRows)} are not.`;
  if (pred.invalidRows.length) errors[d.fields.prediction] = `Predicted values must be ${domain}; data rows ${rowList(pred.invalidRows)} are not.`;
  const score = d.fields.score ? parseNumericColumn(col(d.fields.score), { min: 0, max: 1 }) : null;
  if (score && score.invalidRows.length) errors[/** @type {string} */ (d.fields.score)] = `Prediction scores must be numbers from 0 to 1 (or empty); data rows ${rowList(score.invalidRows)} are not.`;
  if (d.fields.recordId) {
    const ids = col(d.fields.recordId).map((v) => v.trim());
    const seen = new Map();
    /** @type {number[]} */
    const dup = [];
    /** @type {number[]} */
    const empty = [];
    ids.forEach((v, i) => { if (v === '') empty.push(i + 1); else if (seen.has(v)) dup.push(i + 1); else seen.set(v, i); });
    if (empty.length) errors[d.fields.recordId] = `Every observation needs a record identifier; data rows ${rowList(empty)} have none.`;
    else if (dup.length) errors[d.fields.recordId] = `Record identifiers must be unique so no observation is counted twice; data rows ${rowList(dup)} repeat an earlier identifier.`;
  }
  /** @type {Array<string | null>} */
  let group = [];
  let missingGroup = 0, unrecognized = 0;
  if (d.fairness) {
    const allowed = new Set(d.fairness.groups);
    const bad = [];
    for (const [i, raw] of col(d.fairness.groupField).entries()) {
      const v = raw.trim();
      if (v === '') { group.push(null); missingGroup++; continue; }
      if (allowed.has(v)) { group.push(v); continue; }
      group.push(null); unrecognized++; bad.push(i + 1);
    }
    if (bad.length && d.fairness.unrecognizedGroupPolicy === 'REJECT') errors[d.fairness.groupField] = `Group values must be one of the configured groups (${d.fairness.groups.join(', ')}) or empty; data rows ${rowList(bad)} are not. The configured policy rejects unrecognized group values.`;
  }
  if (Object.keys(errors).length) return { ok: /** @type {const} */ (false), kind: /** @type {const} */ ('INVALID'), fieldErrors: errors };

  // Rows used for metrics: both the actual outcome and the prediction are present.
  const idx = [];
  for (let i = 0; i < records; i++) if (act.values[i] !== null && pred.values[i] !== null) idx.push(i);
  const evaluated = idx.length;
  const sufficient = evaluated >= minimumRecords;
  const counts = { records, evaluated, excluded: records - evaluated, missingActual: act.missing, missingPrediction: pred.missing, labelCoverage: records ? roundMetric((records - act.missing) / records) : 0,
    minimumRecords, sufficient, ignoredColumns };
  const insufficientReason = `${evaluated} observation(s) have both an actual outcome and a prediction; at least ${minimumRecords} are required by the configuration. No result was inferred.`;
  /** @type {string[]} */
  const limitations = [LABEL_STATEMENT];
  if (counts.excluded > 0) limitations.push(`${counts.excluded} of ${records} row(s) were excluded because the actual outcome or the prediction was missing; they were not imputed and predictions were never used as ground truth.`);

  if (!binary) {
    const a = idx.map((i) => /** @type {number} */ (act.values[i])), p = idx.map((i) => /** @type {number} */ (pred.values[i]));
    const unit = /** @type {string} */ (d.outcomeUnit);
    let metrics = regressionMetrics(a, p, unit);
    if (!sufficient) metrics = metrics.map((m) => insufficient(m, insufficientReason));
    const range = (/** @type {number[]} */ xs) => (xs.length ? { min: Math.min(...xs), max: Math.max(...xs) } : null);
    limitations.push('Error metrics depend on how representative the supplied dataset is of the monitored population and period.');
    return { ok: /** @type {const} */ (true), result: { taskType: d.taskType, counts, confusion: null, support: null, metrics, score: null, regression: { unit, actualRange: range(a), predictionRange: range(p) }, groups: null, comparisons: [], fairnessFindings: [], limitations } };
  }

  const c = { tp: 0, tn: 0, fp: 0, fn: 0 };
  for (const i of idx) { if (act.values[i] === 1) { if (pred.values[i] === 1) c.tp++; else c.fn++; } else if (pred.values[i] === 1) c.fp++; else c.tn++; }
  const support = { actualPositive: c.tp + c.fn, actualNegative: c.tn + c.fp, predictedPositive: c.tp + c.fp, predictedNegative: c.tn + c.fn };
  let metrics = binaryMetrics(c);
  if (!sufficient) metrics = metrics.map((m) => insufficient(m, insufficientReason));
  if (evaluated > 0) {
    const prevalence = support.actualPositive / evaluated;
    if (prevalence < 0.1 || prevalence > 0.9) limitations.push(`Outcome prevalence is ${(prevalence * 100).toFixed(1)}% positive; with highly imbalanced classes accuracy can be high while recall or precision is poor.`);
  }
  /** @type {null | Record<string, any>} */
  let scoreSummary = null;
  if (score) {
    /** @type {number[]} */
    const pos = [];
    /** @type {number[]} */
    const neg = [];
    for (const i of idx) { const s = score.values[i]; if (s === null) continue; (act.values[i] === 1 ? pos : neg).push(s); }
    const mean = (/** @type {number[]} */ xs) => { if (!xs.length) return null; const s = compensatedSum(); for (const x of xs) s.add(x); return roundMetric(s.value() / xs.length); };
    scoreSummary = { field: d.fields.score, validCount: pos.length + neg.length, missing: score.missing, meanActualPositive: mean(pos), meanActualNegative: mean(neg), note: 'Scores are summarised only; no threshold is applied to them and they do not change any metric.' };
  }
  /** @type {null | Record<string, any>} */
  let groups = null;
  /** @type {Finding[]} */
  let fFindings = [];
  /** @type {Array<Record<string, any>>} */
  let comparisons = [];
  if (d.fairness) {
    const f = d.fairness;
    const per = groupResults(idx.map((i) => /** @type {0 | 1} */ (act.values[i])), idx.map((i) => /** @type {0 | 1} */ (pred.values[i])), idx.map((i) => group[i]), f);
    const assigned = per.reduce((s, g) => s + g.observations, 0);
    groups = { field: f.groupField, referenceGroup: f.referenceGroup, unrecognizedGroupPolicy: f.unrecognizedGroupPolicy, minimumSupport: f.minimumSupport, missingGroup, unrecognized, assigned, groups: per };
    if (sufficient) ({ findings: fFindings, comparisons } = fairnessFindings(per, f));
    else fFindings = []; // overall insufficiency: no disparity is calculated (reported as insufficient by the summary)
    const sizes = per.map((g) => g.observations).filter((n) => n > 0);
    if (sizes.length > 1 && Math.max(...sizes) / Math.min(...sizes) >= 5) limitations.push('Group sizes are strongly unequal; disparities for small groups are less stable.');
    if (per.some((g) => g.rates.SELECTION_RATE.status !== 'EVALUATED' || g.rates.TRUE_POSITIVE_RATE.status !== 'EVALUATED' || g.rates.FALSE_POSITIVE_RATE.status !== 'EVALUATED')) limitations.push('At least one group did not meet the configured minimum support for at least one rate; those comparisons are reported as insufficient, not as equal.');
    if (missingGroup + unrecognized > 0) limitations.push(`${missingGroup} row(s) had no group value and ${unrecognized} had an unrecognized value; they count towards overall performance but not towards any group.`);
    limitations.push('Group labels are user-supplied synthetic attributes; they are not verified and are not assumed to be legally protected characteristics. Fairness definitions can conflict and a disparity is not proof of discrimination; no statistical significance is claimed.');
  }
  return { ok: /** @type {const} */ (true), result: { taskType: d.taskType, counts, confusion: c, support, metrics, score: scoreSummary, regression: null, groups, comparisons, fairnessFindings: fFindings, limitations } };
}

/**
 * Overall / performance / fairness status of a stored current evaluation.
 * @param {{ sufficient: boolean, performance: Finding[], fairness: Finding[], fairnessConfigured: boolean }} x
 */
export function summarizeEvaluation({ sufficient, performance, fairness, fairnessConfigured }) {
  /** @param {Finding[]} fs @param {string} exceeded */
  const part = (fs, exceeded) => {
    if (!sufficient) return 'INSUFFICIENT_DATA';
    if (fs.some((f) => f.outcome === 'THRESHOLD_EXCEEDED')) return exceeded;
    const valid = fs.filter((f) => VALID_FINDING_OUTCOMES.includes(f.outcome)).length;
    if (fs.length === 0) return 'NOT_EVALUABLE';
    if (valid === fs.length) return 'NO_THRESHOLD_BREACH';
    if (valid > 0) return 'PARTIALLY_EVALUATED';
    return fs.some((f) => f.outcome === 'INSUFFICIENT_DATA') ? 'INSUFFICIENT_DATA' : 'NOT_EVALUABLE';
  };
  const performanceStatus = part(performance, 'PERFORMANCE_THRESHOLD_EXCEEDED');
  const fairnessStatus = fairnessConfigured ? part(fairness, 'FAIRNESS_THRESHOLD_EXCEEDED') : 'NOT_CONFIGURED';
  const all = [...performance, ...fairness];
  const byOutcome = Object.fromEntries(FINDING_OUTCOMES.map((o) => [o, all.filter((f) => f.outcome === o).length]));
  let overallStatus;
  const pEx = performanceStatus === 'PERFORMANCE_THRESHOLD_EXCEEDED', fEx = fairnessStatus === 'FAIRNESS_THRESHOLD_EXCEEDED';
  if (!sufficient) overallStatus = 'INSUFFICIENT_DATA';
  else if (pEx && fEx) overallStatus = 'PERFORMANCE_AND_FAIRNESS_THRESHOLDS_EXCEEDED';
  else if (pEx) overallStatus = 'PERFORMANCE_THRESHOLD_EXCEEDED';
  else if (fEx) overallStatus = 'FAIRNESS_THRESHOLD_EXCEEDED';
  else if (all.length > 0 && byOutcome.NO_THRESHOLD_BREACH === all.length) overallStatus = 'NO_THRESHOLD_BREACH';
  else if (byOutcome.NO_THRESHOLD_BREACH > 0) overallStatus = 'PARTIALLY_EVALUATED';
  else overallStatus = byOutcome.INSUFFICIENT_DATA > 0 ? 'INSUFFICIENT_DATA' : 'NOT_EVALUABLE';
  return { overallStatus, performanceStatus, fairnessStatus, findingCount: all.length, exceeding: byOutcome.THRESHOLD_EXCEEDED, unevaluable: byOutcome.INSUFFICIENT_DATA + byOutcome.NOT_EVALUABLE, byOutcome };
}
