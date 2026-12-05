import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCreateConfigurationRequest, validateUpdateConfigurationRequest, validateReferenceRequest, validateWindowRequest, validateEvaluationListQuery, validateDefinition, schemaCanonical, configuredCheckKeys,
  PERF_ERROR_CATALOG as E, PERF_BOUNDARY, REFERENCE_LABEL, DEFAULT_MINIMUM_SUPPORT, DEFAULT_FAIRNESS_THRESHOLDS, generateConfigurationId, generateEvaluationId, LABEL_STATEMENT,
} from '../server/contracts/performanceMonitoringContract.mjs';
import { BINARY_CONFIG, REGRESSION_CONFIG } from './helpers/performanceDatasets.mjs';

// QUICKWIN-18 — performance & fairness monitoring contract: explicit task types, field mappings, labels and
// groups (nothing inferred), threshold ranges, forged metrics / outcomes / actors / approvals refused, bounded
// datasets and periods, stable ids and the non-authorizing boundary.

const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const NOW = new Date('2026-12-04T12:00:00.000Z');
const create = (over = {}) => validateCreateConfigurationRequest({ ...structuredClone(BINARY_CONFIG), submissionKey: KEY, ...over });
const fe = (r) => JSON.stringify(r.fieldErrors ?? {});

test('valid binary-classification and regression configurations; defaults are documented internal settings', () => {
  const b = create();
  assert.equal(b.ok, true, fe(b));
  assert.equal(b.value.definition.taskType, 'BINARY_CLASSIFICATION'); assert.deepEqual(b.value.definition.labels, { positive: '1', negative: '0' });
  assert.equal(b.value.definition.fairness.referenceGroup, 'Segment_A'); assert.equal(b.value.definition.fairness.thresholds.dpRatioMin, null);
  assert.equal(b.value.definition.fields.score, null);
  const r = validateCreateConfigurationRequest({ ...structuredClone(REGRESSION_CONFIG), submissionKey: KEY });
  assert.equal(r.ok, true, fe(r)); assert.equal(r.value.definition.outcomeUnit, 'CAD'); assert.equal(r.value.definition.fairness, null); assert.equal(r.value.definition.labels, null);
  const d = create({ performanceThresholds: undefined, fairness: { groupField: 'customer_segment', groups: ['A', 'B'], referenceGroup: 'A' }, minimumSamples: undefined });
  assert.deepEqual(d.value.definition.performanceThresholds, { ACCURACY: 0.05, RECALL: 0.05, F1: 0.05 });
  assert.deepEqual(d.value.definition.fairness.minimumSupport, DEFAULT_MINIMUM_SUPPORT); assert.deepEqual(d.value.definition.fairness.thresholds, DEFAULT_FAIRNESS_THRESHOLDS);
  assert.equal(d.value.definition.fairness.unrecognizedGroupPolicy, 'REJECT');
  assert.match(PERF_BOUNDARY.thresholds, /not universal acceptable limits, statistical-significance levels or legal safe harbors/);
});

test('unsupported task types and task-incompatible settings are rejected', () => {
  for (const t of ['MULTICLASS', 'RANKING', 'LLM', 'binary', undefined]) assert.match(create({ taskType: t }).fieldErrors.taskType, /Unsupported model task type/, String(t));
  const regFair = validateCreateConfigurationRequest({ ...structuredClone(REGRESSION_CONFIG), fairness: BINARY_CONFIG.fairness, submissionKey: KEY });
  assert.match(regFair.fieldErrors.fairness, /binary classification only/);
  assert.match(validateCreateConfigurationRequest({ ...structuredClone(REGRESSION_CONFIG), labels: { positive: '1', negative: '0' }, submissionKey: KEY }).fieldErrors.labels, /binary classification only/);
  assert.match(create({ outcomeUnit: 'CAD' }).fieldErrors.outcomeUnit, /regression only/);
  assert.match(validateCreateConfigurationRequest({ ...structuredClone(REGRESSION_CONFIG), fields: { actual: 'a', prediction: 'p', score: 's' }, submissionKey: KEY }).fieldErrors.fields, /binary classification only/);
  assert.match(validateCreateConfigurationRequest({ ...structuredClone(REGRESSION_CONFIG), outcomeUnit: undefined, submissionKey: KEY }).fieldErrors.outcomeUnit, /required/);
});

test('field mappings: required, valid names, never duplicate or ambiguous', () => {
  assert.match(create({ fields: { actual: 'actual_outcome' } }).fieldErrors.fields, /Prediction column/);
  assert.match(create({ fields: { actual: 'actual outcome', prediction: 'p' } }).fieldErrors.fields, /column name/);
  assert.match(create({ fields: { actual: 'outcome', prediction: 'OUTCOME' } }).fieldErrors.fields, /must all be different/);
  assert.match(create({ fields: { actual: 'a', prediction: 'p', score: 'a' } }).fieldErrors.fields, /must all be different/);
  assert.match(create({ fields: { actual: 'a', prediction: 'p', protected: 'x' } }).fieldErrors.fields, /Unsupported field mapping/);
  assert.match(create({ fields: { actual: 'actual_outcome', prediction: 'predicted_outcome' }, fairness: { ...BINARY_CONFIG.fairness, groupField: 'predicted_outcome' } }).fieldErrors.fairness, /must be different/);
});

test('positive-label definitions: explicit, distinct, bounded and never formula-like', () => {
  assert.match(create({ labels: undefined }).fieldErrors.labels, /explicit positive and negative/);
  assert.match(create({ labels: { positive: 'yes', negative: 'yes' } }).fieldErrors.labels, /different/);
  assert.match(create({ labels: { positive: '=1', negative: '0' } }).fieldErrors.labels, /formula/);
  assert.match(create({ labels: { positive: '', negative: '0' } }).fieldErrors.labels, /1–64/);
  assert.match(create({ labels: { positive: 'a,b', negative: '0' } }).fieldErrors.labels, /commas/);
  assert.match(create({ labels: { positive: 'approved', negative: 'declined', neutral: 'x' } }).fieldErrors.labels, /only positive and negative/);
  assert.equal(create({ labels: { positive: ' approved ', negative: 'declined' } }).value.definition.labels.positive, 'approved');
});

test('subgroup definitions and reference groups: explicit, bounded, unambiguous; groups never declared protected', () => {
  const f = BINARY_CONFIG.fairness;
  assert.match(create({ fairness: { ...f, groups: ['Only'] } }).fieldErrors.fairness, /between 2 and 10/);
  assert.match(create({ fairness: { ...f, groups: Array.from({ length: 11 }, (_, i) => `G${i}`) } }).fieldErrors.fairness, /between 2 and 10/);
  assert.match(create({ fairness: { ...f, groups: ['Segment_A', 'segment_a'] } }).fieldErrors.fairness, /more than once/);
  assert.match(create({ fairness: { ...f, referenceGroup: 'Segment_C' } }).fieldErrors.fairness, /must be one of the configured group values/);
  assert.match(create({ fairness: { ...f, groups: ['@A', 'B'], referenceGroup: 'B' } }).fieldErrors.fairness, /formula/);
  assert.match(create({ fairness: { ...f, unrecognizedGroupPolicy: 'IGNORE' } }).fieldErrors.fairness, /REJECT or EXCLUDE/);
  const prot = create({ fairness: { ...f, legallyProtected: true } });
  assert.equal(prot.ok, false); assert.equal(prot.error, E.APPROVAL_NOT_ACCEPTED); assert.match(prot.fieldErrors.fairness, /cannot be declared legally protected/);
  assert.match(PERF_BOUNDARY.groups, /not assumed to be legally protected/);
});

test('thresholds and minimum support: bounded ranges, absolute vs relative semantics, no unsupported metrics', () => {
  assert.match(create({ performanceThresholds: { RECALL: 0 } }).fieldErrors.performanceThresholds, /absolute decrease/);
  assert.match(create({ performanceThresholds: { RECALL: 5 } }).fieldErrors.performanceThresholds, /between 0.001 and 1/);
  assert.match(create({ performanceThresholds: { SELECTION_RATE: 0.1 } }).fieldErrors.performanceThresholds, /cannot be monitored/);
  assert.match(create({ performanceThresholds: {} }).fieldErrors.performanceThresholds, /at least one/);
  assert.match(create({ performanceThresholds: { RECALL: NaN } }).fieldErrors.performanceThresholds, /RECALL/);
  const f = BINARY_CONFIG.fairness;
  assert.match(create({ fairness: { ...f, thresholds: { dpDifference: 0 } } }).fieldErrors.fairness, /dpDifference/);
  assert.match(create({ fairness: { ...f, thresholds: { dpRatioMin: 1.2 } } }).fieldErrors.fairness, /ratio band/);
  assert.match(create({ fairness: { ...f, thresholds: { significance: 0.05 } } }).fieldErrors.fairness, /Only dpDifference/);
  assert.match(create({ fairness: { ...f, minimumSupport: { groupObservations: 2 } } }).fieldErrors.fairness, /groupObservations/);
  assert.match(create({ fairness: { ...f, minimumSupport: { rateDenominator: 2.5 } } }).fieldErrors.fairness, /rateDenominator/);
  const reg = (t) => validateCreateConfigurationRequest({ ...structuredClone(REGRESSION_CONFIG), performanceThresholds: t, submissionKey: KEY });
  assert.match(reg({ MSE: { maxRelativeIncrease: 0.2 } }).fieldErrors.performanceThresholds, /MSE is reported in squared units only/);
  assert.match(reg({ MAE: {} }).fieldErrors.performanceThresholds, /relative-increase tolerance or an absolute bound/);
  assert.match(reg({ MAE: { maxRelativeIncrease: 20 } }).fieldErrors.performanceThresholds, /0.2 = \+20%/);
  assert.match(reg({ RMSE: { absoluteMax: -1 } }).fieldErrors.performanceThresholds, /positive number/);
  assert.match(create({ minimumSamples: { reference: 10 } }).fieldErrors.minimumSamples, /between 30 and 10000/);
});

test('forged actors, approvals, metric values and outcomes are refused before anything is processed', () => {
  for (const k of ['actor', 'recordedBy', 'userId', 'actorVerification']) assert.equal(create({ [k]: 'alice' }).error, E.ACTOR_NOT_ACCEPTED, k);
  for (const k of ['approved', 'certified', 'labelsVerified', 'referenceApproved', 'compliant', 'authorizationStatus']) assert.equal(create({ [k]: true }).error, E.APPROVAL_NOT_ACCEPTED, k);
  for (const [k, v] of [['accuracy', 0.99], ['confusionMatrix', { tp: 1 }], ['fairnessResults', []], ['biasFree', true], ['overallStatus', 'NO_THRESHOLD_BREACH'], ['findings', []], ['evaluationId', 'PME-0000000000000000']]) {
    assert.equal(create({ [k]: v }).error, E.RESULT_NOT_ACCEPTED, k);
  }
  const base = { configurationId: 'PMC-0123456789ABCDEF', expectedConfigurationRevision: 1, referenceId: 'PMR-0123456789ABCDEF', modelVersion: '3.2.0', periodStart: '2026-11-01T00:00:00Z', periodEnd: '2026-11-08T00:00:00Z', dataset: 'a,b\n1,0\n', submissionKey: KEY };
  for (const [k, v] of [['recall', 0.9], ['disparities', {}], ['fairnessStatus', 'NO_THRESHOLD_BREACH'], ['tp', 5], ['metrics', []]]) assert.equal(validateWindowRequest({ ...base, [k]: v }, NOW).error, E.RESULT_NOT_ACCEPTED, k);
  assert.equal(validateWindowRequest({ ...base, approvedBy: 'x' }, NOW).error, E.APPROVAL_NOT_ACCEPTED);
  const { referenceId: _r, ...refBase } = base;
  assert.equal(validateReferenceRequest({ ...refBase, label: REFERENCE_LABEL }, NOW).error, E.APPROVAL_NOT_ACCEPTED);
  assert.equal(validateReferenceRequest({ ...refBase, independentlyValidated: true }, NOW).error, E.APPROVAL_NOT_ACCEPTED);
});

test('reference and window requests: ids, revisions, model version, bounded periods and datasets, safe file names', () => {
  const base = { configurationId: 'PMC-0123456789ABCDEF', expectedConfigurationRevision: 1, referenceId: 'PMR-0123456789ABCDEF', modelVersion: '3.2.0', periodStart: '2026-11-01T00:00:00Z', periodEnd: '2026-11-08T00:00:00Z', sourceName: 'C:\\data\\..\\current.csv', dataset: 'a,b\n1,0\n', submissionKey: KEY };
  const ok = validateWindowRequest({ ...base, sourceName: 'C:\\data\\current.csv' }, NOW);
  assert.equal(ok.ok, true, fe(ok)); assert.equal(ok.value.sourceName, 'current.csv'); assert.equal(ok.value.periodStart, '2026-11-01T00:00:00.000Z');
  assert.equal(validateWindowRequest({ ...base, sourceName: '../../etc/passwd' }, NOW).ok, false);
  assert.match(fe(validateWindowRequest({ ...base, referenceId: 'DMB-0123456789ABCDEF' }, NOW)), /recorded performance reference/);
  assert.match(fe(validateWindowRequest({ ...base, periodEnd: '2026-10-01T00:00:00Z' }, NOW)), /end after it starts/);
  assert.match(fe(validateWindowRequest({ ...base, periodEnd: '2027-06-01T00:00:00Z' }, NOW)), /future/);
  assert.match(fe(validateWindowRequest({ ...base, periodStart: '2026-02-30T00:00:00Z' }, NOW)), /valid UTC/);
  assert.match(fe(validateWindowRequest({ ...base, expectedConfigurationRevision: 0 }, NOW)), /revision/);
  assert.match(fe(validateWindowRequest({ ...base, dataset: 'a,b\n\u0000\n' }, NOW)), /binary or control/);
  const big = validateWindowRequest({ ...base, dataset: 'x'.repeat(1_000_001) }, NOW);
  assert.equal(big.error, E.REQUEST_TOO_LARGE); assert.equal(E.REQUEST_TOO_LARGE.status, 413);
  assert.equal(validateEvaluationListQuery(new URLSearchParams('configurationId=PMC-0123456789ABCDEF&limit=50')).ok, true);
  for (const q of ['limit=51', 'limit=0', 'configurationId=DMC-0123456789ABCDEF', 'x=1', 'limit=1&limit=2']) assert.equal(validateEvaluationListQuery(new URLSearchParams(q)).ok, false, q);
});

test('configuration revisions: task type immutable, stale/at-least-one-change rules, schema fingerprint excludes thresholds', () => {
  assert.match(fe(validateUpdateConfigurationRequest({ taskType: 'REGRESSION', expectedRevision: 1, changeReason: 'Switch task', submissionKey: KEY })), /cannot be changed/);
  assert.match(fe(validateUpdateConfigurationRequest({ expectedRevision: 1, changeReason: 'Nothing', submissionKey: KEY })), /at least one/);
  assert.match(fe(validateUpdateConfigurationRequest({ purpose: 'New purpose text', changeReason: 'Update', submissionKey: KEY })), /expected configuration revision/);
  assert.equal(validateUpdateConfigurationRequest({ performanceThresholds: { RECALL: 0.1 }, expectedRevision: 2, changeReason: 'Tune recall', submissionKey: KEY }).ok, true);
  const d = validateDefinition(structuredClone(BINARY_CONFIG)).value;
  const t = validateDefinition({ ...structuredClone(BINARY_CONFIG), performanceThresholds: { RECALL: 0.2 } }).value;
  assert.equal(schemaCanonical(d), schemaCanonical(t), 'threshold changes keep the reference comparable');
  const g = validateDefinition({ ...structuredClone(BINARY_CONFIG), fairness: { ...BINARY_CONFIG.fairness, referenceGroup: 'Segment_B' } }).value;
  assert.notEqual(schemaCanonical(d), schemaCanonical(g), 'a reference-group change invalidates the reference');
  assert.notEqual(schemaCanonical(d), schemaCanonical({ ...d, modelVersion: '3.3.0' }));
  assert.deepEqual([...configuredCheckKeys(d)].sort(), ['ACCURACY:ABSOLUTE_DECREASE', 'DP_DIFFERENCE:Segment_B', 'EO_DIFFERENCE:Segment_B', 'F1:ABSOLUTE_DECREASE', 'FPR_DIFFERENCE:Segment_B', 'RECALL:ABSOLUTE_DECREASE']);
  const r = validateDefinition(structuredClone(REGRESSION_CONFIG)).value;
  assert.deepEqual([...configuredCheckKeys(r)].sort(), ['MAE:RELATIVE_INCREASE', 'RMSE:ABSOLUTE_MAX', 'RMSE:RELATIVE_INCREASE']);
});

test('ids, labels and boundary: server ids, recorded (never approved) reference, labels not independently verified, observational only', () => {
  assert.match(generateConfigurationId(() => '0123456789abcdef0123456789abcdef'), /^PMC-0123456789ABCDEF$/);
  assert.match(generateEvaluationId(() => 'fedcba9876543210fedcba9876543210'), /^PME-FEDCBA9876543210$/);
  assert.equal(REFERENCE_LABEL, 'RECORDED_PERFORMANCE_REFERENCE');
  assert.equal(LABEL_STATEMENT, 'Outcome labels are supplied evaluation data and have not been independently validated.');
  for (const k of ['riskDecisionEffect', 'authorizationEffect', 'controlStatusEffect', 'evidenceEffect', 'reviewEffect', 'lifecycleEffect', 'retrainingEffect', 'deploymentEffect', 'legalDeterminationEffect']) assert.equal(PERF_BOUNDARY[k], 'NONE', k);
  assert.equal(PERF_BOUNDARY.authorizationStatus, 'UNKNOWN');
  const text = JSON.stringify(PERF_BOUNDARY);
  for (const banned of ['Bias Free', 'Certified Fair', 'Legally Compliant', 'Model Approved', 'Safe for Production']) assert.equal(text.includes(banned), false, banned);
  assert.match(PERF_BOUNDARY.fairness, /absence of a threshold breach does not establish fairness/);
});
