// QUICKWIN-18: deterministic SYNTHETIC labelled datasets for performance & fairness monitoring tests and the
// browser demonstration. No real data, no randomness in the counts: every dataset is built from EXACT per-group
// confusion-matrix counts (TP, FN, FP, TN), so the expected metrics are known in closed form. Rows are
// interleaved deterministically (seeded shuffle) so no metric depends on row order.

/** @param {number} seed */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const BINARY_FIELDS = Object.freeze({ actual: 'actual_outcome', prediction: 'predicted_outcome', group: 'customer_segment', id: 'record_ref', score: 'risk_score' });

/**
 * Binary-classification CSV from exact counts per group.
 * @param {{ groups: Record<string, { tp: number, fn: number, fp: number, tn: number }>, seed?: number, missingActual?: number, missingPrediction?: number,
 *   missingGroup?: { tp?: number, fn?: number, fp?: number, tn?: number }, unrecognized?: Record<string, { tp?: number, fn?: number, fp?: number, tn?: number }>, withScore?: boolean, withId?: boolean, labels?: [string, string] }} o
 * @returns {string}
 */
export function binaryCsv({ groups, seed = 1, missingActual = 0, missingPrediction = 0, missingGroup, unrecognized = {}, withScore = false, withId = true, labels = ['1', '0'] }) {
  const [P, N] = labels;
  /** @type {Array<{ a: string, p: string, g: string }>} */
  const rows = [];
  const push = (/** @type {string} */ g, /** @type {{ tp?: number, fn?: number, fp?: number, tn?: number }} */ c) => {
    for (let i = 0; i < (c.tp ?? 0); i++) rows.push({ a: P, p: P, g });
    for (let i = 0; i < (c.fn ?? 0); i++) rows.push({ a: P, p: N, g });
    for (let i = 0; i < (c.fp ?? 0); i++) rows.push({ a: N, p: P, g });
    for (let i = 0; i < (c.tn ?? 0); i++) rows.push({ a: N, p: N, g });
  };
  for (const [g, c] of Object.entries(groups)) push(g, c);
  if (missingGroup) push('', missingGroup);
  for (const [g, c] of Object.entries(unrecognized)) push(g, c);
  const first = Object.keys(groups)[0];
  for (let i = 0; i < missingActual; i++) rows.push({ a: '', p: P, g: first });
  for (let i = 0; i < missingPrediction; i++) rows.push({ a: N, p: '', g: first });
  const r = rng(seed);
  for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  const F = BINARY_FIELDS;
  const header = [...(withId ? [F.id] : []), F.actual, F.prediction, F.group, ...(withScore ? [F.score] : []), 'note'];
  const lines = [header.join(',')];
  rows.forEach((x, i) => {
    const score = x.p === P ? (0.6 + 0.3 * r()).toFixed(3) : (0.1 + 0.3 * r()).toFixed(3);
    lines.push([...(withId ? [`SYN-${String(i + 1).padStart(5, '0')}`] : []), x.a, x.p, x.g, ...(withScore ? [x.p === '' ? '' : score] : []), 'synthetic'].join(','));
  });
  return lines.join('\n') + '\n';
}

/** Totals of a counts map. @param {Record<string, { tp: number, fn: number, fp: number, tn: number }>} groups */
export function totals(groups) {
  const t = { tp: 0, fn: 0, fp: 0, tn: 0 };
  for (const c of Object.values(groups)) { t.tp += c.tp; t.fn += c.fn; t.fp += c.fp; t.tn += c.tn; }
  return t;
}

// ---- named demonstration scenarios (two synthetic segments, reference group "Segment_A") ----------------
/** Reference period: similar behaviour in both segments. */
export const REFERENCE_GROUPS = Object.freeze({ Segment_A: { tp: 40, fn: 10, fp: 10, tn: 40 }, Segment_B: { tp: 40, fn: 10, fp: 10, tn: 40 } });
/** Current period with overall deterioration (recall 0.8 → 0.5) but no subgroup disparity. */
export const DETERIORATED_GROUPS = Object.freeze({ Segment_A: { tp: 25, fn: 25, fp: 10, tn: 40 }, Segment_B: { tp: 25, fn: 25, fp: 10, tn: 40 } });
/** Current period with deliberate subgroup disparities (B: lower TPR, higher FPR, higher selection rate). */
export const DISPARITY_GROUPS = Object.freeze({ Segment_A: { tp: 40, fn: 10, fp: 5, tn: 45 }, Segment_B: { tp: 25, fn: 25, fp: 35, tn: 15 } });
/** Current period where Segment_B has too few observations for any rate (insufficient group support). */
export const INSUFFICIENT_GROUPS = Object.freeze({ Segment_A: { tp: 40, fn: 10, fp: 10, tn: 40 }, Segment_B: { tp: 4, fn: 4, fp: 3, tn: 3 } });
/** Current period with no configured breach (recovered). */
export const RECOVERED_GROUPS = Object.freeze({ Segment_A: { tp: 41, fn: 9, fp: 9, tn: 41 }, Segment_B: { tp: 40, fn: 10, fp: 10, tn: 40 } });

/**
 * Regression CSV with deterministic, exactly known errors: for each row the prediction is actual + error,
 * errors cycling through the supplied list.
 * @param {{ rows: number, errors: number[], base?: number, seed?: number, missingActual?: number }} o
 */
export function regressionCsv({ rows, errors, base = 1000, seed = 3, missingActual = 0 }) {
  const r = rng(seed);
  const lines = ['claim_ref,actual_amount,predicted_amount'];
  for (let i = 0; i < rows; i++) {
    const actual = base + Math.round(r() * 5000);
    const e = errors[i % errors.length];
    lines.push([`CLM-${String(i + 1).padStart(5, '0')}`, String(actual), String(actual + e)].join(','));
  }
  for (let i = 0; i < missingActual; i++) lines.push([`CLM-M${i}`, '', '1000'].join(','));
  return lines.join('\n') + '\n';
}
/** Expected MAE / MSE / RMSE for rows cycling through `errors`. @param {number} rows @param {number[]} errors */
export function expectedRegression(rows, errors) {
  let abs = 0, sq = 0;
  for (let i = 0; i < rows; i++) { const e = errors[i % errors.length]; abs += Math.abs(e); sq += e * e; }
  return { mae: abs / rows, mse: sq / rows, rmse: Math.sqrt(sq / rows) };
}

export const BINARY_CONFIG = Object.freeze({
  modelName: 'Synthetic Loan Pre-Approval', modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION', purpose: 'Monitor performance and subgroup disparities of the synthetic pre-approval classifier',
  dataSource: 'Synthetic labelled outcomes generated for the QUICKWIN-18 demonstration',
  fields: { actual: 'actual_outcome', prediction: 'predicted_outcome', recordId: 'record_ref' }, labels: { positive: '1', negative: '0' },
  performanceThresholds: { ACCURACY: 0.05, RECALL: 0.05, F1: 0.05 },
  fairness: { groupField: 'customer_segment', groups: ['Segment_A', 'Segment_B'], referenceGroup: 'Segment_A', unrecognizedGroupPolicy: 'REJECT', thresholds: { dpDifference: 0.1, eoDifference: 0.1, fprDifference: 0.1 }, minimumSupport: { groupObservations: 30, rateDenominator: 20 } },
  minimumSamples: { reference: 100, evaluation: 50 },
});
export const REGRESSION_CONFIG = Object.freeze({
  modelName: 'Synthetic Claim Cost Estimator', modelVersion: '1.4.0', taskType: 'REGRESSION', purpose: 'Monitor error of the synthetic claim cost regression model',
  dataSource: 'Synthetic claim amounts generated for the QUICKWIN-18 demonstration', fields: { actual: 'actual_amount', prediction: 'predicted_amount', recordId: 'claim_ref' }, outcomeUnit: 'CAD',
  performanceThresholds: { MAE: { maxRelativeIncrease: 0.2 }, RMSE: { maxRelativeIncrease: 0.2, absoluteMax: 400 } }, minimumSamples: { reference: 100, evaluation: 50 },
});
