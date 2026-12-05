import test from 'node:test';
import assert from 'node:assert/strict';
import {
  driftPath, evaluationsPath, classifyOverviewOutcome, classifyWindowSaveOutcome, classifyEvaluationDetailOutcome, classifyBaselineSaveOutcome, classifyConfigurationSaveOutcome, isResult, isEvaluation,
  validateConfigurationDraft, toCreateConfigurationRequest, toUpdateConfigurationRequest, previewCsv, dateToUtc, binLabel, distributionRows, breachRanking, outcomeLabel, overallLabel, OUTCOME_LABELS,
  PERFORMANCE_DRIFT_TEXT, BASELINE_LABEL_TEXT, metricForType,
} from '../src/driftMonitoringClient.mjs';
import { isAlert, alertListPath, contextFacts, CATEGORY_LABELS, SECTION_LABELS } from '../src/governanceAlertClient.mjs';

// QUICKWIN-17 — drift monitoring client helpers: strict response shapes (a score must agree with its outcome,
// insufficient results carry no score, no verified actor, no approved baseline), honest wording, draft
// validation and request building, CSV preview without statistics, and drift alerts in the QW16 register.

const SYS = 'AIS-00000000AAAA';
const AT = '2026-11-08T01:00:00.000Z';
const SHA = 'a'.repeat(64);
const result = (over = {}) => ({ evaluationId: 'DME-0000000000000001', windowId: 'DMW-0000000000000001', featureName: 'income', featureType: 'NUMERIC', metricId: 'PSI', metricVersion: 'PSI-QUANTILE-BINS-v1',
  referenceCount: 490, currentCount: 330, referenceMissingRate: 0.02, currentMissingRate: 0.17, score: 1.33, threshold: 0.2, outcome: 'DRIFT_THRESHOLD_EXCEEDED', reason: null, evaluatedAt: AT, ...over });
const evaluation = (over = {}) => ({ evaluationId: 'DME-0000000000000001', windowId: 'DMW-0000000000000001', systemId: SYS, configurationId: 'DMC-0000000000000001', configurationRevision: 1, modelVersion: '2.1.0',
  baselineId: 'DMB-0000000000000001', windowStart: '2026-11-01T00:00:00.000Z', windowEnd: '2026-11-08T00:00:00.000Z', sourceName: 'w.csv', sourceSha256: SHA, sourceBytes: 100, recordCount: 400, ignoredColumns: [],
  submittedAt: AT, evaluatedAt: AT, evaluationStatus: 'COMPLETED', overallStatus: 'DRIFT_THRESHOLD_EXCEEDED', summary: { featuresMonitored: 1, featuresExceeding: 1, featuresUnevaluable: 0, resultCount: 1, byOutcome: {} },
  thresholds: { psi: 0.2, jsd: 0.1, missingRateShift: 0.1 }, minimumSamples: { baseline: 100, window: 100 }, results: [result()], recordedBy: null, actorVerification: 'unverified', ...over });
const baseline = (over = {}) => ({ baselineId: 'DMB-0000000000000001', systemId: SYS, configurationId: 'DMC-0000000000000001', configurationRevision: 1, baselineVersion: 1, modelVersion: '2.1.0', schemaFingerprint: SHA,
  label: 'RECORDED_MONITORING_BASELINE', sourceName: 'r.csv', sourceSha256: SHA, sourceBytes: 100, rowCount: 500, ignoredColumns: [], recordedAt: AT, recordedBy: null, actorVerification: 'unverified', identityStatus: 'NOT_RECORDED_UNVERIFIED', ...over });
const config = (over = {}) => ({ configurationId: 'DMC-0000000000000001', systemId: SYS, revision: 1, modelName: 'Credit', modelVersion: '2.1.0', purpose: 'Monitor drift', features: [{ name: 'income', type: 'NUMERIC', metricId: 'PSI', metricVersion: 'x', missingMetricId: 'MISSING_RATE_SHIFT' }],
  thresholds: { psi: 0.2, jsd: 0.1, missingRateShift: 0.1 }, minimumSamples: { baseline: 100, window: 100 }, numericBins: 10, methodVersions: {}, schemaFingerprint: SHA, changeReason: null, recordedAt: AT, createdAt: AT, updatedAt: AT,
  activeBaselineId: 'DMB-0000000000000001', activeBaseline: baseline(), latestEvaluation: evaluation(), windowCount: 1, recordedBy: null, actorVerification: 'unverified', identityStatus: 'NOT_RECORDED_UNVERIFIED', ...over });
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });

test('paths and labels never claim health, compliance or approval', () => {
  assert.equal(driftPath(SYS, 'evaluations', 'DME-1'), `/registry/systems/${SYS}/drift-monitoring/evaluations/DME-1`);
  assert.equal(evaluationsPath(SYS), `/registry/systems/${SYS}/drift-monitoring/evaluations?limit=50`);
  assert.equal(outcomeLabel('NO_DRIFT_DETECTED'), 'No threshold breach detected'); assert.equal(outcomeLabel('DRIFT_THRESHOLD_EXCEEDED'), 'Drift threshold exceeded');
  assert.equal(outcomeLabel('INSUFFICIENT_DATA'), 'Insufficient data'); assert.equal(outcomeLabel('EVALUATION_FAILED'), 'Evaluation failed');
  assert.match(overallLabel('PARTIALLY_EVALUATED'), /Partially evaluated/);
  for (const l of Object.values(OUTCOME_LABELS)) assert.doesNotMatch(l, /health|compliant|pass|approved/i);
  assert.equal(PERFORMANCE_DRIFT_TEXT, 'Performance drift — Not evaluated: ground-truth outcomes unavailable'); assert.equal(BASELINE_LABEL_TEXT, 'Recorded Monitoring Baseline');
  assert.equal(metricForType('CATEGORICAL_PREDICTION'), 'JSD'); assert.equal(metricForType('NUMERIC_PREDICTION'), 'PSI');
});

test('a score must agree with its outcome; unevaluable results carry no score', () => {
  assert.equal(isResult(result()), true);
  assert.equal(isResult(result({ score: 0.1 })), false, 'below threshold but marked exceeded');
  assert.equal(isResult(result({ outcome: 'NO_DRIFT_DETECTED', score: 0.5 })), false);
  assert.equal(isResult(result({ outcome: 'INSUFFICIENT_DATA', score: 0.5, reason: 'x' })), false, 'insufficient data cannot carry a score');
  assert.equal(isResult(result({ outcome: 'INSUFFICIENT_DATA', score: null, reason: '40 values' })), true);
  assert.equal(isResult(result({ outcome: 'HEALTHY' })), false);
  assert.equal(isEvaluation(evaluation({ overallStatus: 'NO_DRIFT_DETECTED' })), false, 'overall status must match its results');
  assert.equal(isEvaluation(evaluation({ recordedBy: 'alice' })), false);
});

test('response classifiers reject unexpected shapes and never fabricate success', () => {
  const ov = { systemId: SYS, configurations: [config()], boundary: { authorizationStatus: 'UNKNOWN' }, performanceDrift: {}, methods: {}, provenance: {} };
  assert.equal(classifyOverviewOutcome(ok(ov), SYS).ok, true);
  assert.equal(classifyOverviewOutcome(ok({ ...ov, boundary: { authorizationStatus: 'AUTHORIZED' } }), SYS).ok, false);
  assert.equal(classifyOverviewOutcome(ok({ ...ov, configurations: [config({ activeBaseline: baseline({ label: 'GOVERNANCE_APPROVED' }) })] }), SYS).ok, false);
  assert.equal(classifyOverviewOutcome(ok(ov), 'AIS-00000000BBBB').ok, false);
  const net = classifyOverviewOutcome({ ok: false, kind: 'network', error: 'x' }, SYS);
  assert.equal(net.ok, false); assert.match(net.message, /could not be reached/);
  const http = classifyWindowSaveOutcome({ ok: false, kind: 'http', status: 409, data: { error: 'dup', code: 'DRIFT_MONITORING_DUPLICATE_WINDOW', evaluationId: 'DME-0000000000000001' } });
  assert.equal(http.code, 'DRIFT_MONITORING_DUPLICATE_WINDOW'); assert.equal(http.evaluationId, 'DME-0000000000000001');
  assert.equal(classifyWindowSaveOutcome(ok({ evaluation: evaluation(), replayed: false, monitoring: { triggered: true } })).ok, true);
  const fe = classifyBaselineSaveOutcome({ ok: false, kind: 'http', status: 400, data: { error: 'bad', fieldErrors: { income: 'not valid numbers' } } });
  assert.deepEqual(fe.fieldErrors, { income: 'not valid numbers' });
  assert.equal(classifyBaselineSaveOutcome(ok({ baseline: baseline({ distributions: [] }), replayed: false })).ok, true);
  assert.equal(classifyConfigurationSaveOutcome(ok({ configuration: config(), replayed: false })).ok, true);
  const detail = ok({ evaluation: evaluation({ results: [result({ detail: { bins: [] } })] }), baseline: baseline() });
  assert.equal(classifyEvaluationDetailOutcome(detail, 'DME-0000000000000001').ok, true);
  assert.equal(classifyEvaluationDetailOutcome(detail, 'DME-0000000000000002').ok, false);
});

test('configuration drafts: validation and request building (PATCH sends only changed fields)', () => {
  const d = { modelName: 'Credit', modelVersion: '2.1.0', purpose: 'Monitor drift of the model', features: [{ name: 'income', type: 'NUMERIC' }, { name: 'p', type: 'NUMERIC_PREDICTION' }], psi: '0.2', jsd: '0.1', missingRateShift: '0.1', minBaseline: '100', minWindow: '100', numericBins: '10' };
  assert.deepEqual(validateConfigurationDraft(d), {});
  assert.ok(validateConfigurationDraft({ ...d, features: [{ name: 'p', type: 'NUMERIC_PREDICTION' }] }).features);
  assert.ok(validateConfigurationDraft({ ...d, features: [{ name: 'a', type: 'NUMERIC' }, { name: 'A', type: 'NUMERIC' }] }).features);
  assert.ok(validateConfigurationDraft({ ...d, psi: '0' }).psi); assert.ok(validateConfigurationDraft({ ...d, minWindow: '10' }).minWindow); assert.ok(validateConfigurationDraft({ ...d, modelVersion: 'a b' }).modelVersion);
  const body = toCreateConfigurationRequest(d, 'k');
  assert.deepEqual(body.thresholds, { psi: 0.2, jsd: 0.1, missingRateShift: 0.1 }); assert.equal(body.numericBins, 10); assert.equal(body.submissionKey, 'k');
  const cur = config();
  const patch = toUpdateConfigurationRequest({ ...d, features: [{ name: 'income', type: 'NUMERIC' }], psi: '0.25' }, cur, ' Calibrated ', 'k2');
  assert.deepEqual(patch, { purpose: 'Monitor drift of the model', thresholds: { psi: 0.25, jsd: 0.1, missingRateShift: 0.1 }, expectedRevision: 1, changeReason: 'Calibrated', submissionKey: 'k2' });
});

test('CSV preview reports header compatibility only; dates; bin labels; chart rows; breach ranking', () => {
  const p = previewCsv('﻿id,income,segment\n1,2,A\n3,4,B\n', [{ name: 'income' }, { name: 'risk' }]);
  assert.deepEqual(p, { ok: true, header: ['id', 'income', 'segment'], rows: 2, missing: ['risk'], ignored: ['id', 'segment'] });
  assert.equal(previewCsv('', []).ok, false); assert.equal(previewCsv('x'.repeat(1_000_001), []).ok, false);
  assert.equal(dateToUtc('2026-11-01'), '2026-11-01T00:00:00.000Z'); assert.equal(dateToUtc('2026-02-30'), null); assert.equal(dateToUtc('11/01/2026'), null);
  assert.equal(binLabel({ kind: 'BELOW_RANGE', lower: null, upper: 12.5, lowerInclusive: false }), '< 12.5 (below baseline)');
  assert.equal(binLabel({ kind: 'IN_RANGE', lower: 1, upper: 25, lowerInclusive: true }), '[1, 25]');
  assert.equal(binLabel({ kind: 'IN_RANGE', lower: 25, upper: 50, lowerInclusive: false }), '(25, 50]');
  const cat = result({ metricId: 'JSD', featureType: 'CATEGORICAL', score: 0.17, threshold: 0.1, detail: { categories: [{ value: 'A', referenceProportion: 0.5, currentProportion: 0.2, referenceCount: 5, currentCount: 2, contribution: 0.1, unseen: false }, { value: 'Z', referenceProportion: 0, currentProportion: 0.8, referenceCount: 0, currentCount: 8, contribution: 0.07, unseen: true }] } });
  assert.deepEqual(distributionRows(cat).map((r) => r.label), ['A', 'Z (not in baseline)']);
  const ranked = breachRanking([result({ featureName: 'a', score: 0.3 }), result({ featureName: 'b', score: 1.0 }), result({ featureName: 'c', outcome: 'NO_DRIFT_DETECTED', score: 0.1 })]);
  assert.deepEqual(ranked.map((r) => r.featureName), ['b', 'a']); assert.equal(ranked[0].ratio, 5);
});

test('drift alerts are accepted by the QW16 alert client, filterable by category and link to the evaluation', () => {
  const alert = { alertId: 'GAL-0000000000000001', systemId: SYS, ruleId: 'GMR-DRFT-001', ruleVersion: 1, ruleName: 'Numeric input data drift', severity: 'WARNING', category: 'MODEL_DRIFT', sourceType: 'DRIFT_EVALUATION',
    sourceRecordId: 'DME-0000000000000001', sourceRevision: 'DME-0000000000000001|income|PSI', title: 't', description: 'd', context: { featureName: 'income', metricId: 'PSI', metricValue: 1.33, threshold: 0.2, monitoringBaselineId: 'DMB-0000000000000001' },
    conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null, acknowledgmentNote: null, acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT',
    firstDetectedAt: AT, occurrence: 1, occurrenceDetectedAt: AT, lastEvaluatedAt: AT, lastEvaluationId: 'GER-0000000000000001', clearedAt: null, clearReason: null, updatedAt: AT, revision: 1, status: 'OPEN',
    sourceLink: { systemId: SYS, section: 'drift', recordType: 'DRIFT_EVALUATION', recordId: 'DME-0000000000000001' } };
  assert.equal(isAlert(alert), true);
  assert.equal(CATEGORY_LABELS.MODEL_DRIFT, 'Model & data drift'); assert.equal(SECTION_LABELS.drift, 'drift evaluation');
  assert.match(alertListPath({ category: 'MODEL_DRIFT', status: 'All' }), /category=MODEL_DRIFT/);
  const facts = Object.fromEntries(contextFacts(alert.context));
  assert.equal(facts['Metric value'], '1.33'); assert.equal(facts['Configured internal threshold'], '0.2'); assert.equal(facts['Recorded monitoring baseline'], 'DMB-0000000000000001');
});
