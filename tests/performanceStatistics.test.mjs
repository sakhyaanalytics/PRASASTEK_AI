import test from 'node:test';
import assert from 'node:assert/strict';
import {
  binaryMetrics, regressionMetrics, groupResults, fairnessFindings, performanceFindings, evaluateDataset, summarizeEvaluation, parseCsv, parseBinaryColumn, parseNumericColumn, roundMetric, LABEL_STATEMENT,
} from '../server/domain/performanceFairnessStatistics.mjs';
import { binaryCsv, regressionCsv, expectedRegression, DISPARITY_GROUPS } from './helpers/performanceDatasets.mjs';

// QUICKWIN-18 — known-answer tests for the performance & fairness statistics. Every expected value below is
// derived by hand from the confusion-matrix counts or error lists (not from the implementation), and every
// zero-denominator case must be NOT_EVALUABLE with a reason — never NaN, Infinity or a silent 0.

const byId = (ms) => Object.fromEntries(ms.map((m) => [m.metricId, m]));
const val = (ms) => Object.fromEntries(ms.map((m) => [m.metricId, m.value]));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-12, `${msg}: ${a} vs ${b}`);
const LIMITS = { maxRows: 10000, maxColumns: 50, maxCellLength: 200 };
const FAIR = { groupField: 'customer_segment', groups: ['Segment_A', 'Segment_B'], referenceGroup: 'Segment_A', unrecognizedGroupPolicy: 'REJECT', thresholds: { dpDifference: 0.1, eoDifference: 0.1, fprDifference: 0.1, dpRatioMin: 0.8 }, minimumSupport: { groupObservations: 30, rateDenominator: 20 } };
const DEF = { taskType: 'BINARY_CLASSIFICATION', fields: { actual: 'actual_outcome', prediction: 'predicted_outcome', score: null, recordId: 'record_ref' }, labels: { positive: '1', negative: '0' }, outcomeUnit: null, fairness: FAIR };
const groupsFrom = (counts) => {
  const a = [], p = [], g = [];
  for (const [name, c] of Object.entries(counts)) {
    for (const [k, av, pv] of [['tp', 1, 1], ['fn', 1, 0], ['fp', 0, 1], ['tn', 0, 0]]) for (let i = 0; i < c[k]; i++) { a.push(av); p.push(pv); g.push(name); }
  }
  return groupResults(a, p, g, FAIR);
};

test('confusion-matrix metrics: perfect classification', () => {
  const m = val(binaryMetrics({ tp: 30, tn: 20, fp: 0, fn: 0 }));
  assert.deepEqual(m, { ACCURACY: 1, PRECISION: 1, RECALL: 1, SPECIFICITY: 1, FALSE_POSITIVE_RATE: 0, F1: 1, BALANCED_ACCURACY: 1, SELECTION_RATE: 0.6 });
});

test('confusion-matrix metrics: all-positive predictions (specificity is a justified 0, not a zero denominator)', () => {
  const m = byId(binaryMetrics({ tp: 30, tn: 0, fp: 20, fn: 0 }));
  assert.equal(m.ACCURACY.value, 0.6); assert.equal(m.PRECISION.value, 0.6); assert.equal(m.RECALL.value, 1);
  assert.equal(m.SPECIFICITY.value, 0); assert.equal(m.SPECIFICITY.denominator, 20); assert.equal(m.SPECIFICITY.status, 'EVALUATED');
  assert.equal(m.FALSE_POSITIVE_RATE.value, 1); assert.equal(m.F1.value, 0.75); assert.equal(m.BALANCED_ACCURACY.value, 0.5); assert.equal(m.SELECTION_RATE.value, 1);
});

test('confusion-matrix metrics: all-negative predictions → precision NOT_EVALUABLE (TP + FP = 0), F1 a justified 0', () => {
  const m = byId(binaryMetrics({ tp: 0, tn: 20, fp: 0, fn: 30 }));
  assert.equal(m.ACCURACY.value, 0.4); assert.equal(m.RECALL.value, 0); assert.equal(m.SPECIFICITY.value, 1); assert.equal(m.SELECTION_RATE.value, 0);
  assert.equal(m.PRECISION.status, 'NOT_EVALUABLE'); assert.equal(m.PRECISION.value, null); assert.equal(m.PRECISION.denominator, 0); assert.match(m.PRECISION.reason, /TP \+ FP = 0/);
  assert.equal(m.F1.status, 'EVALUATED'); assert.equal(m.F1.value, 0); assert.equal(m.F1.denominator, 30);
  assert.equal(m.BALANCED_ACCURACY.value, 0.5);
});

test('confusion-matrix metrics: zero true positives and zero false positives', () => {
  const z = val(binaryMetrics({ tp: 0, tn: 85, fp: 5, fn: 10 }));
  assert.equal(z.PRECISION, 0); assert.equal(z.RECALL, 0); assert.equal(z.F1, 0); assert.equal(z.ACCURACY, 0.85);
  const f = val(binaryMetrics({ tp: 10, tn: 85, fp: 0, fn: 5 }));
  assert.equal(f.PRECISION, 1); assert.equal(f.FALSE_POSITIVE_RATE, 0); assert.equal(f.SPECIFICITY, 1);
  near(f.RECALL, 10 / 15, 'recall'); near(f.F1, 20 / 25, 'F1 = 2TP/(2TP+FP+FN)');
});

test('confusion-matrix metrics: highly imbalanced classes (independent arithmetic, 12-dp rounding)', () => {
  const m = val(binaryMetrics({ tp: 2, tn: 990, fp: 5, fn: 3 }));
  assert.equal(m.ACCURACY, 0.992);
  assert.equal(m.PRECISION, 0.285714285714); // 2/7
  assert.equal(m.RECALL, 0.4); // 2/5
  assert.equal(m.SPECIFICITY, 0.994974874372); // 990/995
  assert.equal(m.F1, 0.333333333333); // 4/12
  assert.equal(m.BALANCED_ACCURACY, 0.697487437186); // (0.4 + 0.99497487437186)/2
  assert.equal(m.SELECTION_RATE, 0.007); // 7/1000
});

test('zero-denominator handling: no actual positives, no observations — never NaN / Infinity / silent 0', () => {
  const noPos = byId(binaryMetrics({ tp: 0, tn: 40, fp: 10, fn: 0 }));
  assert.equal(noPos.RECALL.status, 'NOT_EVALUABLE'); assert.equal(noPos.BALANCED_ACCURACY.status, 'NOT_EVALUABLE'); assert.equal(noPos.PRECISION.value, 0);
  const none = binaryMetrics({ tp: 0, tn: 0, fp: 0, fn: 0 });
  for (const x of none) { assert.equal(x.status, 'NOT_EVALUABLE', x.metricId); assert.equal(x.value, null); assert.ok(x.reason); }
  for (const x of [...binaryMetrics({ tp: 0, tn: 0, fp: 0, fn: 0 }), ...regressionMetrics([], [], 'CAD')]) assert.ok(x.value === null || Number.isFinite(x.value));
  assert.throws(() => roundMetric(NaN)); assert.throws(() => roundMetric(Infinity));
  assert.equal(roundMetric(0.55 - 0.45), 0.1); // representation noise removed before comparison
  assert.equal(Object.is(roundMetric(-0), -0), false);
});

test('regression: known MAE / MSE / RMSE and units', () => {
  const m = byId(regressionMetrics([100, 200, 300, 400], [110, 180, 330, 360], 'CAD')); // errors −10, 20, −30, 40
  assert.equal(m.MAE.value, 25); assert.equal(m.MSE.value, 750); assert.equal(m.RMSE.value, 27.386127875258); // √750
  assert.equal(m.MAE.unit, 'CAD'); assert.equal(m.MSE.unit, 'CAD²'); assert.equal(m.RMSE.unit, 'CAD');
  const exp = expectedRegression(200, [10, -20, 30, -40]);
  const r = evaluateDataset({ taskType: 'REGRESSION', fields: { actual: 'actual_amount', prediction: 'predicted_amount', score: null, recordId: 'claim_ref' }, labels: null, outcomeUnit: 'CAD', fairness: null },
    parseCsv(regressionCsv({ rows: 200, errors: [10, -20, 30, -40], missingActual: 3 }), LIMITS), { minimumRecords: 50 });
  assert.equal(r.ok, true);
  const v = val(r.result.metrics);
  near(v.MAE, exp.mae, 'MAE'); near(v.MSE, exp.mse, 'MSE'); near(v.RMSE, exp.rmse, 'RMSE');
  assert.equal(r.result.counts.evaluated, 200); assert.equal(r.result.counts.missingActual, 3); assert.equal(r.result.counts.excluded, 3);
  assert.ok(r.result.regression.actualRange.min >= 1000);
});

test('regression: non-finite and non-numeric values reject the dataset; no valid observations is insufficient', () => {
  for (const bad of ['NaN', 'Infinity', '-Infinity', '1e400', '1,5', '=1+2', '+5', '0x10']) {
    const p = parseNumericColumn(['10', bad, '']);
    assert.deepEqual(p.invalidRows, [2], bad); assert.equal(p.missing, 1);
  }
  const def = { taskType: 'REGRESSION', fields: { actual: 'a', prediction: 'p', score: null, recordId: null }, labels: null, outcomeUnit: 'days', fairness: null };
  const r = evaluateDataset(def, parseCsv('a,p\n1,2\nInfinity,3\n', LIMITS), { minimumRecords: 30 });
  assert.equal(r.ok, false); assert.equal(r.kind, 'INVALID'); assert.match(r.fieldErrors.a, /data rows 2/);
  const empty = evaluateDataset(def, parseCsv('a,p\n,2\n3,\n', LIMITS), { minimumRecords: 30 });
  assert.equal(empty.ok, true); assert.equal(empty.result.counts.evaluated, 0); assert.equal(empty.result.counts.sufficient, false);
  assert.ok(empty.result.metrics.every((m) => m.status === 'INSUFFICIENT_DATA' && m.value === null));
});

test('label parsing: exact configured labels only; missing is counted, other values are invalid; predictions never become ground truth', () => {
  const p = parseBinaryColumn(['1', '0', ' 1 ', '', 'yes', '=1', 'True'], { positive: '1', negative: '0' });
  assert.deepEqual(p.values, [1, 0, 1, null, null, null, null]); assert.equal(p.missing, 1); assert.deepEqual(p.invalidRows, [5, 6, 7]);
  const csv = 'record_ref,actual_outcome,predicted_outcome,customer_segment\nR1,,1,Segment_A\nR2,1,1,Segment_A\nR3,0,,Segment_B\n';
  const r = evaluateDataset(DEF, parseCsv(csv, LIMITS), { minimumRecords: 1 });
  assert.equal(r.result.counts.evaluated, 1); assert.equal(r.result.counts.missingActual, 1); assert.equal(r.result.counts.missingPrediction, 1);
  assert.deepEqual(r.result.confusion, { tp: 1, tn: 0, fp: 0, fn: 0 }, 'the row without an actual outcome is excluded, not scored with its prediction');
  assert.equal(r.result.counts.labelCoverage, 0.666666666667);
  assert.ok(r.result.limitations.includes(LABEL_STATEMENT));
  const invalid = evaluateDataset(DEF, parseCsv('record_ref,actual_outcome,predicted_outcome,customer_segment\nR1,approved,1,Segment_A\n', LIMITS), { minimumRecords: 1 });
  assert.equal(invalid.ok, false); assert.match(invalid.fieldErrors.actual_outcome, /exactly “1” or “0”/);
});

test('dataset validation: schema mismatch, duplicate record ids, unrecognized groups (REJECT vs EXCLUDE), score domain', () => {
  const schema = evaluateDataset(DEF, parseCsv('actual_outcome,predicted_outcome\n1,1\n', LIMITS), { minimumRecords: 1 });
  assert.equal(schema.ok, false); assert.equal(schema.kind, 'SCHEMA'); assert.deepEqual(schema.missing, ['record_ref', 'customer_segment']);
  const dup = evaluateDataset(DEF, parseCsv('record_ref,actual_outcome,predicted_outcome,customer_segment\nR1,1,1,Segment_A\nR1,0,0,Segment_A\n', LIMITS), { minimumRecords: 1 });
  assert.match(dup.fieldErrors.record_ref, /unique.*data rows 2/);
  const csv = binaryCsv({ groups: { Segment_A: { tp: 20, fn: 10, fp: 10, tn: 20 }, Segment_B: { tp: 20, fn: 10, fp: 10, tn: 20 } }, unrecognized: { Segment_Z: { tp: 3 } }, missingGroup: { tn: 2 } });
  const rej = evaluateDataset(DEF, parseCsv(csv, LIMITS), { minimumRecords: 50 });
  assert.equal(rej.ok, false); assert.match(rej.fieldErrors.customer_segment, /configured groups \(Segment_A, Segment_B\)/);
  const exc = evaluateDataset({ ...DEF, fairness: { ...FAIR, unrecognizedGroupPolicy: 'EXCLUDE' } }, parseCsv(csv, LIMITS), { minimumRecords: 50 });
  assert.equal(exc.ok, true); assert.equal(exc.result.groups.unrecognized, 3); assert.equal(exc.result.groups.missingGroup, 2); assert.equal(exc.result.groups.assigned, 120);
  assert.equal(exc.result.counts.evaluated, 125, 'rows outside any group still count towards overall performance');
  const withScore = { ...DEF, fields: { ...DEF.fields, score: 'risk_score' } };
  const sc = evaluateDataset(withScore, parseCsv('record_ref,actual_outcome,predicted_outcome,customer_segment,risk_score\nR1,1,1,Segment_A,1.5\n', LIMITS), { minimumRecords: 1 });
  assert.match(sc.fieldErrors.risk_score, /from 0 to 1/);
});

test('subgroup metrics: per-group confusion matrices, selection rates, TPR, FPR (unequal group sizes)', () => {
  const g = groupsFrom({ Segment_A: { tp: 60, fn: 20, fp: 10, tn: 110 }, Segment_B: { tp: 15, fn: 15, fp: 12, tn: 18 } });
  const [a, b] = g;
  assert.deepEqual(a.confusion, { tp: 60, tn: 110, fp: 10, fn: 20 }); assert.equal(a.observations, 200); assert.equal(a.isReference, true);
  assert.equal(a.rates.SELECTION_RATE.value, 0.35); assert.equal(a.rates.TRUE_POSITIVE_RATE.value, 0.75); assert.equal(a.rates.FALSE_POSITIVE_RATE.value, 0.083333333333);
  assert.deepEqual(b.confusion, { tp: 15, tn: 18, fp: 12, fn: 15 }); assert.equal(b.observations, 60); assert.equal(b.actualPositive, 30); assert.equal(b.actualNegative, 30); assert.equal(b.predictedPositive, 27);
  assert.equal(b.rates.SELECTION_RATE.value, 0.45); assert.equal(b.rates.TRUE_POSITIVE_RATE.value, 0.5); assert.equal(b.rates.FALSE_POSITIVE_RATE.value, 0.4);
});

test('fairness metrics: DP difference / ratio, EO difference, FPR difference, equalized-odds components (breach)', () => {
  const { findings, comparisons } = fairnessFindings(groupsFrom(DISPARITY_GROUPS), FAIR);
  const f = Object.fromEntries(findings.map((x) => [x.checkKey, x]));
  // A: SR 45/100, TPR 40/50, FPR 5/50.  B: SR 60/100, TPR 25/50, FPR 35/50.
  assert.equal(f['DP_DIFFERENCE:Segment_B'].value, 0.15); assert.equal(f['DP_DIFFERENCE:Segment_B'].outcome, 'THRESHOLD_EXCEEDED');
  assert.equal(f['DP_RATIO:Segment_B'].value, 1.333333333333); assert.equal(f['DP_RATIO:Segment_B'].thresholdUpper, 1.25); assert.equal(f['DP_RATIO:Segment_B'].outcome, 'THRESHOLD_EXCEEDED');
  assert.equal(f['EO_DIFFERENCE:Segment_B'].value, 0.3); assert.equal(f['EO_DIFFERENCE:Segment_B'].outcome, 'THRESHOLD_EXCEEDED');
  assert.equal(f['FPR_DIFFERENCE:Segment_B'].value, 0.6); assert.equal(f['FPR_DIFFERENCE:Segment_B'].outcome, 'THRESHOLD_EXCEEDED');
  assert.equal(f['EO_DIFFERENCE:Segment_B'].currentValue, 0.5); assert.equal(f['EO_DIFFERENCE:Segment_B'].referenceValue, 0.8);
  assert.equal(comparisons[0].EQUALIZED_ODDS_MAX.value, 0.6); assert.deepEqual(comparisons[0].EQUALIZED_ODDS_MAX.components, { EO_DIFFERENCE: 0.3, FPR_DIFFERENCE: 0.6 });
  assert.ok(findings.every((x) => x.groupValue === 'Segment_B' && x.referenceGroup === 'Segment_A'));
});

test('fairness metrics: no breach, strict threshold at exactly 0.10, similar selection rates with different error rates', () => {
  // SR A 0.45, SR B 0.55 → |diff| = 0.10 exactly (0.55 − 0.45 is 0.10000000000000003 in binary floating point).
  const edge = fairnessFindings(groupsFrom({ Segment_A: { tp: 40, fn: 10, fp: 5, tn: 45 }, Segment_B: { tp: 40, fn: 10, fp: 15, tn: 35 } }), { ...FAIR, thresholds: { ...FAIR.thresholds, dpRatioMin: null } });
  const dp = edge.findings.find((x) => x.metricId === 'DP_DIFFERENCE');
  assert.equal(dp.value, 0.1); assert.equal(dp.outcome, 'NO_THRESHOLD_BREACH', 'a value equal to the threshold does not exceed it');
  assert.equal(edge.findings.some((x) => x.metricId === 'DP_RATIO'), false, 'no ratio finding without a configured ratio band');
  assert.equal(edge.comparisons[0].DP_RATIO.thresholded, false);
  // Equal selection rates (0.5) but different error rates: DP passes while EO / FPR breach.
  const conflict = fairnessFindings(groupsFrom({ Segment_A: { tp: 40, fn: 10, fp: 10, tn: 40 }, Segment_B: { tp: 25, fn: 25, fp: 25, tn: 25 } }), FAIR);
  const c = Object.fromEntries(conflict.findings.map((x) => [x.metricId, x]));
  assert.equal(c.DP_DIFFERENCE.value, 0); assert.equal(c.DP_DIFFERENCE.outcome, 'NO_THRESHOLD_BREACH'); assert.equal(c.DP_RATIO.value, 1);
  assert.equal(c.EO_DIFFERENCE.value, 0.3); assert.equal(c.FPR_DIFFERENCE.value, 0.3); assert.equal(c.EO_DIFFERENCE.outcome, 'THRESHOLD_EXCEEDED');
});

test('fairness metrics: zero reference selection rate → ratio NOT_EVALUABLE, difference still evaluated', () => {
  const { findings } = fairnessFindings(groupsFrom({ Segment_A: { tp: 0, fn: 20, fp: 0, tn: 20 }, Segment_B: { tp: 10, fn: 10, fp: 5, tn: 15 } }), FAIR);
  const f = Object.fromEntries(findings.map((x) => [x.metricId, x]));
  assert.equal(f.DP_RATIO.outcome, 'NOT_EVALUABLE'); assert.equal(f.DP_RATIO.value, null); assert.match(f.DP_RATIO.reason, /selection rate of 0/);
  assert.equal(f.DP_DIFFERENCE.value, 0.375);
  assert.equal(f.EO_DIFFERENCE.value, 0.5); // TPR A 0/20, B 10/20
});

test('insufficient support: small groups, too few actual positives or negatives are INSUFFICIENT_DATA — never "no disparity"', () => {
  const small = fairnessFindings(groupsFrom({ Segment_A: { tp: 40, fn: 10, fp: 10, tn: 40 }, Segment_B: { tp: 4, fn: 4, fp: 3, tn: 3 } }), FAIR).findings;
  assert.ok(small.every((x) => x.outcome === 'INSUFFICIENT_DATA' && x.value === null && /at least/.test(x.reason)), JSON.stringify(small.map((x) => x.outcome)));
  // 60 observations but only 10 actual positives: SR evaluable, TPR insufficient; FPR evaluable.
  const pos = Object.fromEntries(fairnessFindings(groupsFrom({ Segment_A: { tp: 40, fn: 10, fp: 10, tn: 40 }, Segment_B: { tp: 5, fn: 5, fp: 10, tn: 40 } }), FAIR).findings.map((x) => [x.metricId, x]));
  assert.equal(pos.DP_DIFFERENCE.value, 0.25); assert.equal(pos.DP_DIFFERENCE.outcome, 'THRESHOLD_EXCEEDED'); // SR 15/60 vs 50/100
  assert.equal(pos.EO_DIFFERENCE.outcome, 'INSUFFICIENT_DATA'); assert.match(pos.EO_DIFFERENCE.reason, /10 actual positive/);
  assert.equal(pos.FPR_DIFFERENCE.value, 0); assert.equal(pos.FPR_DIFFERENCE.outcome, 'NO_THRESHOLD_BREACH'); // FPR 10/50 vs 10/50
  // 60 observations but only 8 actual negatives: FPR insufficient.
  const neg = Object.fromEntries(fairnessFindings(groupsFrom({ Segment_A: { tp: 40, fn: 10, fp: 10, tn: 40 }, Segment_B: { tp: 40, fn: 12, fp: 2, tn: 6 } }), FAIR).findings.map((x) => [x.metricId, x]));
  assert.equal(neg.FPR_DIFFERENCE.outcome, 'INSUFFICIENT_DATA'); assert.match(neg.FPR_DIFFERENCE.reason, /8 actual negative/);
  // An insufficient REFERENCE group blocks every comparison.
  const ref = fairnessFindings(groupsFrom({ Segment_A: { tp: 5, fn: 5, fp: 5, tn: 5 }, Segment_B: { tp: 40, fn: 10, fp: 10, tn: 40 } }), FAIR).findings;
  assert.ok(ref.every((x) => x.outcome === 'INSUFFICIENT_DATA'));
});

test('reference comparison: direction-aware deterioration, improvements, unevaluable references and regression relative / absolute checks', () => {
  const R = binaryMetrics({ tp: 40, fn: 10, fp: 10, tn: 40 }), C = binaryMetrics({ tp: 25, fn: 25, fp: 10, tn: 40 });
  const f = Object.fromEntries(performanceFindings('BINARY_CLASSIFICATION', R, C, { ACCURACY: 0.05, RECALL: 0.05, F1: 0.05, PRECISION: 0.2 }).map((x) => [x.metricId, x]));
  assert.equal(f.RECALL.value, 0.3); assert.equal(f.RECALL.outcome, 'THRESHOLD_EXCEEDED'); assert.equal(f.RECALL.comparison, 'ABSOLUTE_DECREASE');
  assert.equal(f.ACCURACY.value, 0.15); assert.equal(f.F1.value, 0.211764705882); // 0.8 − 50/85
  assert.equal(f.PRECISION.value, 0.085714285714); assert.equal(f.PRECISION.outcome, 'NO_THRESHOLD_BREACH'); // 0.8 − 25/35
  const better = performanceFindings('BINARY_CLASSIFICATION', C, R, { RECALL: 0.05 })[0];
  assert.equal(better.value, -0.3); assert.equal(better.outcome, 'NO_THRESHOLD_BREACH', 'an improvement is never a deterioration');
  const noPosRef = performanceFindings('BINARY_CLASSIFICATION', binaryMetrics({ tp: 0, fn: 0, fp: 10, tn: 90 }), R, { RECALL: 0.05 })[0];
  assert.equal(noPosRef.outcome, 'NOT_EVALUABLE'); assert.equal(noPosRef.value, null); assert.match(noPosRef.reason, /reference RECALL is not evaluable/);
  const RR = regressionMetrics([100, 100], [110, 90], 'CAD'), CR = regressionMetrics([100, 100], [115, 85], 'CAD'); // MAE 10 → 15
  const rf = performanceFindings('REGRESSION', RR, CR, { MAE: { maxRelativeIncrease: 0.2, absoluteMax: 12 }, RMSE: { maxRelativeIncrease: 0.6 } });
  const k = Object.fromEntries(rf.map((x) => [x.checkKey, x]));
  assert.equal(k['MAE:RELATIVE_INCREASE'].value, 0.5); assert.equal(k['MAE:RELATIVE_INCREASE'].outcome, 'THRESHOLD_EXCEEDED'); assert.equal(k['MAE:RELATIVE_INCREASE'].detail.absoluteChange, 5);
  assert.equal(k['MAE:ABSOLUTE_MAX'].value, 15); assert.equal(k['MAE:ABSOLUTE_MAX'].outcome, 'THRESHOLD_EXCEEDED'); assert.equal(k['MAE:ABSOLUTE_MAX'].referenceValue, null);
  assert.equal(k['RMSE:RELATIVE_INCREASE'].value, 0.5); assert.equal(k['RMSE:RELATIVE_INCREASE'].outcome, 'NO_THRESHOLD_BREACH');
  const zeroRef = performanceFindings('REGRESSION', regressionMetrics([5], [5], 'CAD'), CR, { MAE: { maxRelativeIncrease: 0.2 } })[0];
  assert.equal(zeroRef.outcome, 'NOT_EVALUABLE'); assert.match(zeroRef.reason, /relative change is undefined/);
});

test('evaluation status: insufficient data, partial evaluation and breaches are never summarised as passing', () => {
  const ok = { outcome: 'NO_THRESHOLD_BREACH' }, ex = { outcome: 'THRESHOLD_EXCEEDED' }, ins = { outcome: 'INSUFFICIENT_DATA' };
  assert.equal(summarizeEvaluation({ sufficient: true, performance: [ok], fairness: [ok], fairnessConfigured: true }).overallStatus, 'NO_THRESHOLD_BREACH');
  assert.equal(summarizeEvaluation({ sufficient: true, performance: [ok], fairness: [ins], fairnessConfigured: true }).overallStatus, 'PARTIALLY_EVALUATED');
  const s = summarizeEvaluation({ sufficient: true, performance: [ok], fairness: [ins, ins], fairnessConfigured: true });
  assert.equal(s.fairnessStatus, 'INSUFFICIENT_DATA'); assert.equal(s.performanceStatus, 'NO_THRESHOLD_BREACH');
  assert.equal(summarizeEvaluation({ sufficient: true, performance: [ex], fairness: [ok], fairnessConfigured: true }).overallStatus, 'PERFORMANCE_THRESHOLD_EXCEEDED');
  assert.equal(summarizeEvaluation({ sufficient: true, performance: [ex], fairness: [ex], fairnessConfigured: true }).overallStatus, 'PERFORMANCE_AND_FAIRNESS_THRESHOLDS_EXCEEDED');
  assert.equal(summarizeEvaluation({ sufficient: true, performance: [ok], fairness: [ex, ins], fairnessConfigured: true }).overallStatus, 'FAIRNESS_THRESHOLD_EXCEEDED');
  const insuf = summarizeEvaluation({ sufficient: false, performance: [ins], fairness: [], fairnessConfigured: true });
  assert.equal(insuf.overallStatus, 'INSUFFICIENT_DATA'); assert.equal(insuf.fairnessStatus, 'INSUFFICIENT_DATA');
  assert.equal(summarizeEvaluation({ sufficient: true, performance: [ok], fairness: [], fairnessConfigured: false }).fairnessStatus, 'NOT_CONFIGURED');
});

test('end-to-end dataset evaluation from CSV is deterministic and independent of row order', () => {
  const a = evaluateDataset(DEF, parseCsv(binaryCsv({ groups: DISPARITY_GROUPS, seed: 1 }), LIMITS), { minimumRecords: 50 });
  const b = evaluateDataset(DEF, parseCsv(binaryCsv({ groups: DISPARITY_GROUPS, seed: 99 }), LIMITS), { minimumRecords: 50 });
  assert.deepEqual(a.result.metrics, b.result.metrics); assert.deepEqual(a.result.fairnessFindings, b.result.fairnessFindings);
  assert.deepEqual(a.result.confusion, { tp: 65, tn: 60, fp: 40, fn: 35 });
  assert.equal(val(a.result.metrics).ACCURACY, 0.625);
  assert.ok(a.result.limitations.some((l) => /not proof of discrimination/.test(l)));
});
