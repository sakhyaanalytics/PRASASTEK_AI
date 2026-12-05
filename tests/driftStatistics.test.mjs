import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCsv, extractColumns, parseNumericColumn, parseCategoricalColumn, referenceBins, binIndex, populationStabilityIndex, jensenShannonDivergence, missingRateShift, profileBaseline, evaluateWindow,
  summarizeResults, PSI_ZERO_PROPORTION_FLOOR,
} from '../server/domain/driftStatistics.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';

// QUICKWIN-17 — drift statistics against HAND-CALCULATED values. Expected numbers below were derived on paper
// from the formulas (natural log for PSI, log base 2 for JSD), not by calling the implementation.
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const LIM = { maxRows: 10000, maxColumns: 50, maxCellLength: 200 };
const RULES = { minimumBaselineRows: 100, numericBins: 4, categoryMax: 20 };
const WRULES = { minimumWindowRows: 100, categoryMaxWindow: 50, unseenListMax: 20 };
const TH = { psi: 0.2, jsd: 0.1, missingRateShift: 0.1 };
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('PSI matches the hand-calculated example [.25 ×4] → [.1,.2,.3,.4] = 0.2282174', () => {
  // (.1−.25)ln(.4) + (.2−.25)ln(.8) + (.3−.25)ln(1.2) + (.4−.25)ln(1.6) = .1374436 + .0111572 + .0091161 + .0705005
  const r = populationStabilityIndex([0.25, 0.25, 0.25, 0.25], [0.1, 0.2, 0.3, 0.4]);
  close(r.score, 0.2282174);
  close(r.contributions[0], 0.1374436); close(r.contributions[3], 0.0705005);
  close(populationStabilityIndex([0.3, 0.7], [0.3, 0.7]).score, 0);
});

test('PSI zero-proportion bins use the documented 0.0001 floor in both factors (finite result)', () => {
  assert.equal(PSI_ZERO_PROPORTION_FLOOR, 0.0001);
  // ref [.5,.5,0] cur [.5,.4,.1]: 0 + (.4−.5)ln(.8) + (.1−.0001)ln(.1/.0001) = .0223144 + .0999·6.9077553 = .7123992
  const r = populationStabilityIndex([0.5, 0.5, 0], [0.5, 0.4, 0.1]);
  close(r.score, 0.7123992);
  assert.equal(populationStabilityIndex([0.5, 0.5, 0], [0.5, 0.5, 0]).contributions[2], 0);
  assert.ok(Number.isFinite(populationStabilityIndex([1, 0], [0, 1]).score));
});

test('Jensen–Shannon divergence (log base 2): identical 0, disjoint 1, [.5,.5] vs [1,0] = 0.3112781', () => {
  close(jensenShannonDivergence([0.2, 0.8], [0.2, 0.8]).score, 0);
  close(jensenShannonDivergence([1, 0], [0, 1]).score, 1);
  // M = [.75,.25]; KL(P‖M) = .5·log2(.5/.75) + .5·log2(2) = .2075187; KL(Q‖M) = log2(4/3) = .4150375; mean = .3112781
  close(jensenShannonDivergence([0.5, 0.5], [1, 0]).score, 0.3112781);
  const sym = jensenShannonDivergence([0.1, 0.6, 0.3], [0.4, 0.4, 0.2]).score;
  close(sym, jensenShannonDivergence([0.4, 0.4, 0.2], [0.1, 0.6, 0.3]).score, 1e-12);
  assert.ok(sym > 0 && sym < 1);
});

test('missing-value rate shift = |current rate − baseline rate|', () => {
  const r = missingRateShift(5, 100, 30, 200);
  close(r.referenceRate, 0.05); close(r.currentRate, 0.15); close(r.score, 0.1);
  close(missingRateShift(10, 100, 0, 50).score, 0.1);
});

test('reference bins come from the baseline only: explicit below/above range bins, nearest-rank quantiles', () => {
  const sorted = seq(100, (i) => i + 1); // 1..100
  const bins = referenceBins(sorted, 4);
  assert.deepEqual(bins.map((b) => [b.kind, b.lower, b.upper]), [['BELOW_RANGE', null, 1], ['IN_RANGE', 1, 25], ['IN_RANGE', 25, 50], ['IN_RANGE', 50, 75], ['IN_RANGE', 75, 100], ['ABOVE_RANGE', 100, null]]);
  assert.equal(binIndex(0.5, bins), 0); assert.equal(binIndex(1, bins), 1); assert.equal(binIndex(25, bins), 1); assert.equal(binIndex(25.01, bins), 2);
  assert.equal(binIndex(100, bins), 4); assert.equal(binIndex(1000, bins), 5);
  // Constant feature: one exact-value bin between the range bins.
  assert.deepEqual(referenceBins([5, 5, 5], 10).map((b) => b.kind), ['BELOW_RANGE', 'IN_RANGE', 'ABOVE_RANGE']);
});

test('window PSI on real values reproduces the hand-calculated 0.2282174 and counts out-of-range values', () => {
  const f = [{ name: 'x', type: 'NUMERIC' }];
  const base = profileBaseline(f, new Map([['x', seq(100, (i) => String(i + 1))]]), 100, RULES);
  assert.equal(base.ok, true);
  const cur = [...seq(10, () => '5'), ...seq(20, () => '30'), ...seq(30, () => '60'), ...seq(40, () => '90')];
  const [psi, miss] = evaluateWindow(f, base.profiles, new Map([['x', cur]]), 100, TH, WRULES);
  close(psi.score, 0.2282174); assert.equal(psi.outcome, 'DRIFT_THRESHOLD_EXCEEDED'); assert.equal(psi.metricVersion, 'PSI-QUANTILE-BINS-v1');
  assert.equal(miss.metricId, 'MISSING_RATE_SHIFT'); assert.equal(miss.score, 0); assert.equal(miss.outcome, 'NO_DRIFT_DETECTED');
  const out = [...seq(10, () => '-3'), ...seq(80, () => '50'), ...seq(10, () => '250')];
  const r = evaluateWindow(f, base.profiles, new Map([['x', out]]), 100, TH, WRULES)[0];
  assert.equal(r.detail.belowRangeCount, 10); assert.equal(r.detail.aboveRangeCount, 10);
  assert.equal(r.detail.bins.reduce((s, b) => s + b.contribution, 0), r.score);
});

test('constant numeric baseline: same window PSI 0; half above the constant = 4.60432 (hand-calculated)', () => {
  const f = [{ name: 'c', type: 'NUMERIC' }];
  const base = profileBaseline(f, new Map([['c', seq(120, () => '5')]]), 120, RULES);
  assert.equal(base.ok, true); assert.equal(base.profiles[0].constant, true); assert.equal(base.profiles[0].stdDev, 0);
  close(evaluateWindow(f, base.profiles, new Map([['c', seq(100, () => '5')]]), 100, TH, WRULES)[0].score, 0);
  // in-range (.5−1)ln(.5) = .3465736; above (.5−.0001)ln(.5/.0001) = .4999·8.5171932 = 4.2577449; below 0 → 4.6043185
  const r = evaluateWindow(f, base.profiles, new Map([['c', [...seq(50, () => '5'), ...seq(50, () => '6')]]]), 100, TH, WRULES)[0];
  close(r.score, 4.6043185);
});

test('categorical: unseen categories are kept with reference 0; contributions sum to JSD', () => {
  const f = [{ name: 'k', type: 'CATEGORICAL' }];
  const base = profileBaseline(f, new Map([['k', [...seq(50, () => 'A'), ...seq(50, () => 'B')]]]), 100, RULES);
  const r = evaluateWindow(f, base.profiles, new Map([['k', seq(100, () => 'A')]]), 100, TH, WRULES)[0];
  close(r.score, 0.3112781); assert.equal(r.metricVersion, 'JSD-LOG2-v1'); assert.equal(r.detail.logBase, 2);
  const u = evaluateWindow(f, base.profiles, new Map([['k', [...seq(50, () => 'A'), ...seq(50, () => 'C')]]]), 100, TH, WRULES)[0];
  // P = [.5,.5,0], Q = [.5,0,.5] → JSD = .5 exactly (B and C each contribute .25)
  close(u.score, 0.5); assert.equal(u.detail.unseenCategoryCount, 1);
  assert.deepEqual(u.detail.categories.map((c) => [c.value, c.unseen]), [['A', false], ['B', false], ['C', true]]);
  close(u.detail.categories.reduce((s, c) => s + c.contribution, 0), u.score, 1e-12);
});

test('baseline validation: insufficient rows, all-missing column, invalid numbers, cardinality — nothing silently repaired', () => {
  const nf = [{ name: 'x', type: 'NUMERIC' }];
  const few = profileBaseline(nf, new Map([['x', seq(99, () => '1')]]), 99, RULES);
  assert.equal(few.ok, false); assert.equal(few.kind, 'INSUFFICIENT');
  const allMissing = profileBaseline(nf, new Map([['x', seq(150, () => '  ')]]), 150, RULES);
  assert.equal(allMissing.ok, false); assert.equal(allMissing.kind, 'INSUFFICIENT'); assert.match(allMissing.fieldErrors.x, /entirely missing/);
  const bad = profileBaseline(nf, new Map([['x', [...seq(149, () => '1'), '12abc']]]), 150, RULES);
  assert.equal(bad.ok, false); assert.equal(bad.kind, 'INVALID'); assert.match(bad.fieldErrors.x, /data rows 150/);
  const cat = profileBaseline([{ name: 'k', type: 'CATEGORICAL' }], new Map([['k', seq(210, (i) => 'v' + (i % 21))]]), 210, RULES);
  assert.equal(cat.ok, false); assert.match(cat.fieldErrors.k, /21 distinct categories/);
  // Missing values are counted explicitly (empty cells only).
  const mixed = profileBaseline(nf, new Map([['x', [...seq(110, (i) => String(i)), '', '']]]), 112, RULES);
  assert.equal(mixed.profiles[0].missingCount, 2); assert.equal(mixed.profiles[0].validCount, 110); close(mixed.profiles[0].missingRate, 2 / 112);
});

test('strict value parsing: formulas, "+5", NaN/Infinity and spaced numbers are invalid; empty cells are missing', () => {
  const n = parseNumericColumn(['1', '-2.5', '1e3', '.5', '', '+5', '=1+2', 'NaN', 'Infinity', '1 2', '0x10']);
  assert.deepEqual(n.values, [1, -2.5, 1000, 0.5]); assert.equal(n.missing, 1); assert.equal(n.invalid, 6);
  const c = parseCategoricalColumn(['Home', ' Grocery ', '', '=HYPERLINK("x")', '+cmd', '-x', '@SUM(A1)', 'x'.repeat(65)]);
  assert.deepEqual(c.values, ['Home', 'Grocery']); assert.equal(c.missing, 1); assert.equal(c.invalid, 5);
});

test('insufficient and invalid window data are never reported as a passing result', () => {
  const f = [{ name: 'x', type: 'NUMERIC' }, { name: 'k', type: 'CATEGORICAL' }];
  const base = profileBaseline(f, new Map([['x', seq(100, (i) => String(i))], ['k', seq(100, (i) => (i % 2 ? 'A' : 'B'))]]), 100, RULES);
  const few = evaluateWindow(f, base.profiles, new Map([['x', seq(40, () => '3')], ['k', seq(40, () => 'A')]]), 40, TH, WRULES);
  assert.ok(few.every((r) => r.outcome === 'INSUFFICIENT_DATA' && r.score === null && r.reason));
  assert.equal(summarizeResults(few).overallStatus, 'INSUFFICIENT_DATA'); assert.equal(summarizeResults(few).evaluationStatus, 'NOT_EVALUABLE');
  const invalid = evaluateWindow(f, base.profiles, new Map([['x', [...seq(119, () => '3'), 'oops']], ['k', seq(120, (i) => 'c' + i)]]), 120, TH, WRULES);
  assert.equal(invalid[0].outcome, 'INVALID_INPUT'); assert.equal(invalid[2].outcome, 'INVALID_INPUT'); assert.match(invalid[2].reason, /120 distinct categories/);
  assert.equal(invalid[1].outcome, 'NO_DRIFT_DETECTED');
  const s = summarizeResults(invalid);
  assert.equal(s.overallStatus, 'PARTIALLY_EVALUATED'); assert.notEqual(s.overallStatus, 'NO_DRIFT_DETECTED');
});

test('CSV reader: quoting, BOM, CRLF; structural errors and bounds are refused', () => {
  const ok = parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\r\n1,2', LIM);
  assert.equal(ok.ok, true); assert.deepEqual(ok.header, ['a', 'b']); assert.deepEqual(ok.rows, [['x, y', 'he said "hi"'], ['1', '2']]);
  for (const bad of ['', 'a,a\n1,2', 'a,b\n1', 'a,"b\n1,2', 'a,b\n1,x"y', 'a,b\n"1"x,2', ',b\n1,2']) assert.equal(parseCsv(bad, LIM).ok, false, JSON.stringify(bad));
  assert.equal(parseCsv('a\n' + '1\n'.repeat(11), { ...LIM, maxRows: 10 }).ok, false);
  assert.equal(parseCsv('a,b,c', { ...LIM, maxColumns: 2 }).ok, false);
  assert.equal(parseCsv('a\n' + 'x'.repeat(201), LIM).ok, false);
  const cols = extractColumns(/** @type {any} */ (parseCsv('id,x\n1,2', LIM)), [{ name: 'x' }, { name: 'y' }]);
  assert.equal(cols.ok, false); assert.deepEqual(cols.missing, ['y']);
});

test('deterministic: the same synthetic dataset gives byte-identical profiles and results', () => {
  const run = () => {
    const ref = parseCsv(syntheticCsv({ rows: 300, seed: 3, profile: 'reference' }), LIM);
    const cur = parseCsv(syntheticCsv({ rows: 200, seed: 4, profile: 'shifted' }), LIM);
    const rc = extractColumns(/** @type {any} */ (ref), DEMO_FEATURES), cc = extractColumns(/** @type {any} */ (cur), DEMO_FEATURES);
    const p = profileBaseline(DEMO_FEATURES, /** @type {any} */ (rc).columns, 300, { ...RULES, numericBins: 10 });
    return JSON.stringify(evaluateWindow(DEMO_FEATURES, /** @type {any} */ (p).profiles, /** @type {any} */ (cc).columns, 200, TH, WRULES));
  };
  assert.equal(run(), run());
  const results = JSON.parse(run());
  assert.ok(results.filter((r) => r.outcome === 'DRIFT_THRESHOLD_EXCEEDED').length >= 4, 'the shifted profile breaches numeric, categorical and prediction thresholds');
});
