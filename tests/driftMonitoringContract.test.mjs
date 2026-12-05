import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCreateConfigurationRequest, validateUpdateConfigurationRequest, validateBaselineRequest, validateWindowRequest, validateEvaluationListQuery, parseWindowTime, DRIFT_ERROR_CATALOG as E,
  DRIFT_BOUNDARY, PERFORMANCE_DRIFT, DEFAULT_THRESHOLDS, schemaCanonical,
} from '../server/contracts/driftMonitoringContract.mjs';
import { evaluateConditions, reconcileAlerts, driftRuleFor } from '../server/domain/governanceMonitoring.mjs';
import { ruleById } from '../server/contracts/governanceAlertContract.mjs';

const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CFG = { modelName: 'Credit Pre-Screen', modelVersion: '2.1.0', purpose: 'Monitor synthetic credit model input drift', features: [{ name: 'income', type: 'NUMERIC' }, { name: 'segment', type: 'CATEGORICAL' }, { name: 'score', type: 'NUMERIC_PREDICTION' }], submissionKey: KEY };
const NOW = new Date('2026-12-01T12:00:00.000Z');
const WIN = { configurationId: 'DMC-0123456789ABCDEF', expectedConfigurationRevision: 1, baselineId: 'DMB-0123456789ABCDEF', modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', dataset: 'income\n1\n', submissionKey: KEY };

test('configuration: valid request gets server defaults; model version and feature definitions are validated', () => {
  const ok = validateCreateConfigurationRequest(CFG);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value.definition.thresholds, DEFAULT_THRESHOLDS); assert.deepEqual(ok.value.definition.minimumSamples, { baseline: 100, window: 100 }); assert.equal(ok.value.definition.numericBins, 10);
  const bad = (over) => validateCreateConfigurationRequest({ ...CFG, ...over });
  assert.ok(bad({ modelVersion: '' }).fieldErrors.modelVersion); assert.ok(bad({ modelVersion: '../2' }).fieldErrors.modelVersion); assert.ok(bad({ modelVersion: 'v'.repeat(41) }).fieldErrors.modelVersion);
  assert.match(bad({ features: [{ name: 'x', type: 'TEXT' }] }).fieldErrors.features, /unsupported feature type/);
  assert.match(bad({ features: [{ name: 'income', type: 'NUMERIC' }, { name: 'INCOME', type: 'CATEGORICAL' }] }).fieldErrors.features, /more than once/);
  assert.match(bad({ features: [{ name: 'p', type: 'NUMERIC_PREDICTION' }] }).fieldErrors.features, /At least one input feature/);
  assert.match(bad({ features: [{ name: '=cmd', type: 'NUMERIC' }] }).fieldErrors.features, /must start with a letter/);
  assert.match(bad({ features: [{ name: 'x', type: 'NUMERIC', protected: true }] }).fieldErrors.features, /only a name and a type/);
  assert.ok(bad({ features: [] }).fieldErrors.features); assert.ok(bad({ features: Array.from({ length: 21 }, (_, i) => ({ name: 'f' + i, type: 'NUMERIC' })) }).fieldErrors.features);
});

test('configuration: thresholds, samples and bins are range-checked', () => {
  const bad = (over) => validateCreateConfigurationRequest({ ...CFG, ...over });
  for (const t of [{ psi: 0 }, { psi: -1 }, { psi: 11 }, { jsd: 1.5 }, { jsd: '0.1' }, { missingRateShift: 0 }, { psi: Number.NaN }, { extra: 1 }]) assert.ok(bad({ thresholds: t }).fieldErrors.thresholds, JSON.stringify(t));
  for (const m of [{ baseline: 10 }, { window: 10001 }, { window: 50.5 }]) assert.ok(bad({ minimumSamples: m }).fieldErrors.minimumSamples);
  for (const b of [3, 21, 7.5]) assert.ok(bad({ numericBins: b }).fieldErrors.numericBins);
  assert.equal(bad({ thresholds: { psi: 0.25 } }).value.definition.thresholds.jsd, 0.1);
});

test('forged identities, approvals and calculated results are refused with distinct codes', () => {
  assert.equal(validateCreateConfigurationRequest({ ...CFG, recordedBy: 'alice' }).error, E.ACTOR_NOT_ACCEPTED);
  assert.equal(validateCreateConfigurationRequest({ ...CFG, approved: true }).error, E.APPROVAL_NOT_ACCEPTED);
  assert.equal(validateBaselineRequest({ configurationId: WIN.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', dataset: 'x', submissionKey: KEY, label: 'Governance Approved Baseline' }).error, E.APPROVAL_NOT_ACCEPTED);
  for (const k of ['psi', 'score', 'outcome', 'results', 'driftDetected', 'distributions', 'evaluationId', 'sha256', 'overallStatus']) assert.equal(validateWindowRequest({ ...WIN, [k]: 0.01 }, NOW).error, E.RESULT_NOT_ACCEPTED, k);
  assert.equal(validateWindowRequest({ ...WIN, authorizationStatus: 'AUTHORIZED' }, NOW).error, E.APPROVAL_NOT_ACCEPTED);
});

test('update: needs a change, the expected revision and a reason', () => {
  const ok = validateUpdateConfigurationRequest({ thresholds: { psi: 0.25 }, expectedRevision: 1, changeReason: 'Calibrated PSI threshold', submissionKey: KEY });
  assert.equal(ok.ok, true); assert.equal(ok.value.changes.thresholds.psi, 0.25);
  assert.ok(validateUpdateConfigurationRequest({ expectedRevision: 1, changeReason: 'nothing', submissionKey: KEY }).fieldErrors.form);
  assert.ok(validateUpdateConfigurationRequest({ modelVersion: '2.2.0', changeReason: 'New model', submissionKey: KEY }).fieldErrors.expectedRevision);
  assert.ok(validateUpdateConfigurationRequest({ modelVersion: '2.2.0', expectedRevision: 1, submissionKey: KEY }).fieldErrors.changeReason);
});

test('windows: chronological, real calendar times, bounded span; dataset bounds; safe source names', () => {
  assert.equal(validateWindowRequest(WIN, NOW).ok, true);
  assert.equal(validateWindowRequest(WIN, NOW).value.windowStart, '2026-11-01T00:00:00.000Z');
  const bad = (over) => validateWindowRequest({ ...WIN, ...over }, NOW).fieldErrors ?? {};
  assert.ok(bad({ windowEnd: '2026-10-01T00:00:00Z' }).windowEnd); assert.ok(bad({ windowEnd: WIN.windowStart }).windowEnd);
  assert.ok(bad({ windowStart: '2026-02-30T00:00:00Z' }).windowStart); assert.ok(bad({ windowStart: '2026-11-01' }).windowStart); assert.ok(bad({ windowStart: '2026-11-01T00:00:00+02:00' }).windowStart);
  assert.ok(bad({ windowStart: '2024-01-01T00:00:00Z' }).windowEnd); assert.ok(bad({ windowEnd: '2026-12-05T00:00:00Z' }).windowEnd);
  assert.ok(bad({ baselineId: 'DMB-x' }).baselineId); assert.ok(bad({ dataset: '' }).dataset); assert.ok(bad({ dataset: 'a\u0000b' }).dataset);
  assert.equal(validateWindowRequest({ ...WIN, dataset: 'x'.repeat(1_000_001) }, NOW).error, E.REQUEST_TOO_LARGE);
  assert.equal(validateWindowRequest({ ...WIN, sourceName: 'C:\\data\\..\\window.csv' }, NOW).value.sourceName, 'window.csv', 'reduced to a display name; the path is never used');
  assert.ok(bad({ sourceName: '../..' }).sourceName);
  assert.equal(validateWindowRequest({ ...WIN, sourceName: 'C:\\data\\window 1.csv' }, NOW).value.sourceName, 'window 1.csv');
  assert.ok(bad({ sourceName: 'evil.exe' }).sourceName);
  assert.equal(parseWindowTime('2026-11-01T10:15Z'), '2026-11-01T10:15:00.000Z');
});

test('evaluation list query and boundary text', () => {
  assert.equal(validateEvaluationListQuery(new URLSearchParams('limit=5')).limit, 5);
  for (const q of ['limit=0', 'limit=51', 'x=1', 'configurationId=bad', 'limit=1&limit=2']) assert.equal(validateEvaluationListQuery(new URLSearchParams(q)).ok, false, q);
  assert.equal(DRIFT_BOUNDARY.authorizationStatus, 'UNKNOWN'); assert.equal(DRIFT_BOUNDARY.riskDecisionEffect, 'NONE'); assert.equal(DRIFT_BOUNDARY.retrainingEffect, 'NONE');
  assert.equal(PERFORMANCE_DRIFT.label, 'Performance drift — Not evaluated: ground-truth outcomes unavailable');
  assert.match(DRIFT_BOUNDARY.thresholds, /not universal statistical or regulatory standards/);
  // Thresholds are not part of the schema fingerprint (changing them keeps the baseline); versions and columns are.
  const d = validateCreateConfigurationRequest(CFG).value.definition;
  assert.equal(schemaCanonical({ ...d, thresholds: { psi: 1, jsd: 1, missingRateShift: 1 } }), schemaCanonical(d));
  assert.notEqual(schemaCanonical({ ...d, modelVersion: '2.2.0' }), schemaCanonical(d));
});

// ---- QUICKWIN-16 engine with drift results ---------------------------------------------------------
const SYS = 'AIS-00000000AAAA';
const res = (over) => ({ evaluationId: 'DME-0000000000000001', windowId: 'DMW-0000000000000001', configurationId: 'DMC-0000000000000001', configurationRevision: 1, baselineId: 'DMB-0000000000000001',
  modelName: 'M', modelVersion: '1', windowStart: '2026-11-01T00:00:00.000Z', windowEnd: '2026-11-08T00:00:00.000Z', sourceSha256: 'a'.repeat(64), featureName: 'income', featureType: 'NUMERIC',
  metricId: 'PSI', metricVersion: 'PSI-QUANTILE-BINS-v1', score: 0.5, threshold: 0.2, outcome: 'DRIFT_THRESHOLD_EXCEEDED', referenceCount: 100, currentCount: 100, referenceMissingRate: 0, currentMissingRate: 0, evaluatedAt: '2026-11-08T01:00:00.000Z', ...over });
const snap = (drift) => [{ system: { id: SYS, name: 'S', lifecycleStage: 'PRODUCTION', revision: 1 }, registry: { record: {}, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0 },
  assessment: { available: false, record: null }, reviews: { available: false, total: 0, open: [] }, drift }];
let n = 0;
const ids = { newAlertId: () => `GAL-${String(++n).padStart(16, '0')}`, newEventId: () => `GAH-${String(++n).padStart(16, '0')}` };

test('drift rules: rule chosen by configured type and metric; alerts keep every reference to the stored evaluation', () => {
  assert.equal(driftRuleFor({ metricId: 'PSI', featureType: 'NUMERIC' }), 'GMR-DRFT-001');
  assert.equal(driftRuleFor({ metricId: 'JSD', featureType: 'CATEGORICAL' }), 'GMR-DRFT-002');
  assert.equal(driftRuleFor({ metricId: 'PSI', featureType: 'NUMERIC_PREDICTION' }), 'GMR-DRFT-003');
  assert.equal(driftRuleFor({ metricId: 'JSD', featureType: 'CATEGORICAL_PREDICTION' }), 'GMR-DRFT-003');
  assert.equal(driftRuleFor({ metricId: 'MISSING_RATE_SHIFT', featureType: 'CATEGORICAL' }), 'GMR-DRFT-004');
  const ev = evaluateConditions(snap({ available: true, results: [res(), res({ featureName: 'seg', featureType: 'CATEGORICAL', metricId: 'JSD', score: 0.05, outcome: 'NO_DRIFT_DETECTED' })] }));
  const drift = ev.conditions.filter((c) => c.category === 'MODEL_DRIFT');
  assert.equal(drift.length, 1);
  const c = drift[0];
  assert.equal(c.ruleId, 'GMR-DRFT-001'); assert.equal(c.sourceType, 'DRIFT_EVALUATION'); assert.equal(c.sourceRecordId, 'DME-0000000000000001');
  assert.equal(c.correlationKey, `${SYS}|GMR-DRFT-001|DMC-0000000000000001:income`);
  for (const k of ['aiSystemId', 'configurationId', 'modelVersion', 'monitoringBaselineId', 'evaluationId', 'windowId', 'featureName', 'metricId', 'metricVersion', 'metricValue', 'threshold', 'evaluatedAt', 'windowSha256']) assert.ok(c.context[k] !== undefined, k);
  assert.match(c.description, /not proof of model failure/);
  assert.ok(ruleById('GMR-DRFT-004'));
});

test('drift alert lifecycle: no duplicate on repeat; newer valid result clears; unreadable drift source never clears', () => {
  const at = '2026-11-08T02:00:00.000Z';
  const first = evaluateConditions(snap({ available: true, results: [res()] }));
  const p1 = reconcileAlerts({ ...first, existing: [], at, evaluationId: 'GER-0000000000000001', ...ids });
  assert.equal(p1.inserts.length, 1);
  const existing = [{ correlationKey: p1.inserts[0].correlationKey, alert: p1.inserts[0].alert }];
  const again = reconcileAlerts({ ...evaluateConditions(snap({ available: true, results: [res()] })), existing, at, evaluationId: 'GER-0000000000000002', ...ids });
  assert.equal(again.inserts.length, 0); assert.ok(again.updates.every((u) => u.event === null), 'unchanged result → no new event');
  const unavailable = reconcileAlerts({ ...evaluateConditions(snap({ available: false, results: [] })), existing, at, evaluationId: 'GER-0000000000000003', ...ids });
  assert.equal(unavailable.summary.clearedAlerts, 0); assert.equal(unavailable.updates[0].next.evaluationResult, 'SOURCE_UNAVAILABLE');
  const cleared = reconcileAlerts({ ...evaluateConditions(snap({ available: true, results: [res({ evaluationId: 'DME-0000000000000002', score: 0.05, outcome: 'NO_DRIFT_DETECTED' })] })), existing, at, evaluationId: 'GER-0000000000000004', ...ids });
  assert.equal(cleared.summary.clearedAlerts, 1); assert.equal(cleared.updates[0].next.conditionState, 'CLEARED');
  const newer = reconcileAlerts({ ...evaluateConditions(snap({ available: true, results: [res({ evaluationId: 'DME-0000000000000003', score: 0.9 })] })), existing, at, evaluationId: 'GER-0000000000000005', ...ids });
  assert.equal(newer.summary.sourceChanges, 1); assert.equal(newer.updates[0].event.eventType, 'SOURCE_CHANGED');
});
