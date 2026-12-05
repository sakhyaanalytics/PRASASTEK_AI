import test from 'node:test';
import assert from 'node:assert/strict';
import {
  perfPath, perfEvaluationsPath, isFinding, isEvaluation, isReference, isConfiguration, isMetric, classifyPerfOverviewOutcome, classifyPerfWindowSaveOutcome, classifyPerfEvaluationDetailOutcome, classifyReferenceSaveOutcome,
  validatePerfDraft, perfDefinition, toPerfUpdateRequest, previewLabelledCsv, comparisonText, thresholdText, breachList, overallLabel, findingLabel, OVERALL_LABELS, FINDING_LABELS, LABEL_STATEMENT, FAIRNESS_NOTE,
  THRESHOLD_NOTE, GROUP_NOTE, OBSERVATIONAL_NOTE, REFERENCE_LABEL_TEXT, parseGroupList, dateToUtc,
} from '../src/performanceMonitoringClient.mjs';
import { isAlert, contextFacts, CATEGORY_LABELS, SECTION_LABELS, SOURCE_LABELS } from '../src/governanceAlertClient.mjs';

// QUICKWIN-18 — performance & fairness client helpers: strict response shapes (a value must agree with its outcome
// and threshold, insufficient findings carry no value, a "no breach" summary needs every finding evaluated, no
// verified actor, no approved reference), honest wording, draft validation / request building, a CSV preview that
// only counts, and performance / fairness alerts in the existing QW16 register.

const SYS = 'AIS-00000000AAAA';
const AT = '2026-11-08T01:00:00.000Z';
const SHA = 'c'.repeat(64);
const metric = (over = {}) => ({ metricId: 'RECALL', metricVersion: 'BINARY-CONFUSION-v1', status: 'EVALUATED', value: 0.5, numerator: 50, denominator: 100, unit: 'proportion', reason: null, ...over });
const finding = (over = {}) => ({ evaluationId: 'PME-0000000000000001', windowId: 'PMW-0000000000000001', configurationRevision: 1, referenceId: 'PMR-0000000000000001', checkType: 'FAIRNESS_DISPARITY', checkKey: 'EO_DIFFERENCE:B',
  metricId: 'EO_DIFFERENCE', metricVersion: 'GROUP-DISPARITY-ABS-v1', comparison: 'ABSOLUTE_DIFFERENCE', groupValue: 'B', referenceGroup: 'A', value: 0.3, currentValue: 0.5, referenceValue: 0.8, threshold: 0.1, thresholdUpper: null,
  outcome: 'THRESHOLD_EXCEEDED', reason: null, evaluatedAt: AT, ...over });
const evaluation = (over = {}) => ({ evaluationId: 'PME-0000000000000001', windowId: 'PMW-0000000000000001', systemId: SYS, configurationId: 'PMC-0000000000000001', configurationRevision: 1, modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION',
  schemaFingerprint: SHA, referenceId: 'PMR-0000000000000001', periodStart: '2026-11-01T00:00:00.000Z', periodEnd: '2026-11-08T00:00:00.000Z', sourceName: 'w.csv', sourceSha256: SHA, sourceBytes: 100, recordCount: 200, evaluatedCount: 200,
  labelCoverage: 1, submittedAt: AT, evaluatedAt: AT, overallStatus: 'FAIRNESS_THRESHOLD_EXCEEDED', performanceStatus: 'NO_THRESHOLD_BREACH', fairnessStatus: 'FAIRNESS_THRESHOLD_EXCEEDED', summary: { limitations: [] },
  thresholds: { performance: {}, fairness: null, minimumSupport: null }, minimumSamples: { reference: 100, evaluation: 50 }, metricVersions: {}, recordedBy: null, actorVerification: 'unverified', metrics: [metric()], findings: [finding()], ...over });
const reference = (over = {}) => ({ referenceId: 'PMR-0000000000000001', systemId: SYS, configurationId: 'PMC-0000000000000001', configurationRevision: 1, referenceVersion: 1, modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION', schemaFingerprint: SHA,
  label: 'RECORDED_PERFORMANCE_REFERENCE', periodStart: '2026-10-01T00:00:00.000Z', periodEnd: '2026-10-31T00:00:00.000Z', sourceName: 'r.csv', sourceSha256: SHA, sourceBytes: 100, recordCount: 200, evaluatedCount: 200, thresholds: {}, summary: {},
  recordedAt: AT, recordedBy: null, actorVerification: 'unverified', identityStatus: 'NOT_RECORDED_UNVERIFIED', metrics: [metric({ value: 0.8 })], ...over });
const config = (over = {}) => ({ configurationId: 'PMC-0000000000000001', systemId: SYS, revision: 1, modelName: 'Loan', modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION', purpose: 'Monitor', dataSource: 'Synthetic',
  fields: { actual: 'actual_outcome', prediction: 'predicted_outcome', score: null, recordId: null }, labels: { positive: '1', negative: '0' }, outcomeUnit: null, performanceThresholds: { RECALL: 0.05 },
  fairness: { groupField: 'seg', groups: ['A', 'B'], referenceGroup: 'A', unrecognizedGroupPolicy: 'REJECT', thresholds: { dpDifference: 0.1, eoDifference: 0.1, fprDifference: 0.1, dpRatioMin: null }, minimumSupport: { groupObservations: 30, rateDenominator: 20 } },
  minimumSamples: { reference: 100, evaluation: 50 }, schemaFingerprint: SHA, metricVersions: {}, changeReason: null, referenceReset: false, recordedAt: AT, subgroupDefinitions: [], createdAt: AT, updatedAt: AT,
  activeReferenceId: 'PMR-0000000000000001', activeReference: reference(), latestEvaluation: evaluation(), windowCount: 1, recordedBy: null, actorVerification: 'unverified', identityStatus: 'NOT_RECORDED_UNVERIFIED', ...over });
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });

test('paths and wording: never "fair", "bias free", "compliant", "approved" or "safe"; labels not independently verified', () => {
  assert.equal(perfPath(SYS, 'evaluations', 'PME-0000000000000001'), `/registry/systems/${SYS}/performance-monitoring/evaluations/PME-0000000000000001`);
  assert.equal(perfEvaluationsPath(SYS, 'PMC-0000000000000001'), `/registry/systems/${SYS}/performance-monitoring/evaluations?configurationId=PMC-0000000000000001&limit=50`);
  const all = JSON.stringify([OVERALL_LABELS, FINDING_LABELS, LABEL_STATEMENT, FAIRNESS_NOTE, THRESHOLD_NOTE, GROUP_NOTE, OBSERVATIONAL_NOTE, REFERENCE_LABEL_TEXT]);
  for (const banned of ['Bias Free', 'Bias-free', 'Certified Fair', 'Legally Compliant', 'Model Approved', 'Safe for Production', 'Healthy']) assert.equal(all.toLowerCase().includes(banned.toLowerCase()), false, banned);
  assert.equal(overallLabel('NO_THRESHOLD_BREACH'), 'No configured threshold exceeded'); assert.equal(findingLabel('INSUFFICIENT_DATA'), 'Insufficient support'); assert.equal(findingLabel('NOT_EVALUABLE'), 'Not evaluated');
  assert.equal(overallLabel('PERFORMANCE_THRESHOLD_EXCEEDED'), 'Performance deterioration detected'); assert.equal(overallLabel('FAIRNESS_THRESHOLD_EXCEEDED'), 'Fairness metric threshold exceeded');
  assert.equal(LABEL_STATEMENT, 'Outcome labels are supplied evaluation data and have not been independently validated.');
  assert.match(THRESHOLD_NOTE, /not universal acceptable limits/); assert.match(GROUP_NOTE, /not assumed to be legally protected/); assert.match(FAIRNESS_NOTE, /absence of a breach does not establish fairness/);
});

test('findings and metrics: a value must agree with its outcome and threshold; insufficient findings carry no value', () => {
  assert.equal(isFinding(finding()), true);
  assert.equal(isFinding(finding({ outcome: 'NO_THRESHOLD_BREACH' })), false, 'a forged pass with value > threshold is refused');
  assert.equal(isFinding(finding({ value: 0.05 })), false, 'a forged breach with value ≤ threshold is refused');
  assert.equal(isFinding(finding({ value: 0.1, outcome: 'NO_THRESHOLD_BREACH' })), true, 'equal to the threshold is not exceeded');
  assert.equal(isFinding(finding({ outcome: 'INSUFFICIENT_DATA', value: 0.3, reason: 'x' })), false);
  assert.equal(isFinding(finding({ outcome: 'INSUFFICIENT_DATA', value: null, reason: 'Group B has 12 observations' })), true);
  assert.equal(isFinding(finding({ outcome: 'INSUFFICIENT_DATA', value: null, reason: null })), false, 'insufficient needs a reason');
  assert.equal(isFinding(finding({ groupValue: null })), false);
  assert.equal(isFinding(finding({ comparison: 'RATIO_OUTSIDE_BAND', value: 1.4, threshold: 0.8, thresholdUpper: 1.25 })), true);
  assert.equal(isFinding(finding({ comparison: 'RATIO_OUTSIDE_BAND', value: 1.1, threshold: 0.8, thresholdUpper: 1.25 })), false);
  assert.equal(isMetric(metric()), true); assert.equal(isMetric(metric({ value: NaN })), false); assert.equal(isMetric(metric({ status: 'NOT_EVALUABLE', value: 0, reason: 'TP + FP = 0' })), false, 'a not-evaluable metric is never 0');
  assert.equal(isMetric(metric({ status: 'NOT_EVALUABLE', value: null, reason: 'TP + FP = 0' })), true);
});

test('evaluations, references and configurations: no impossible summaries, no verified actor, no approved reference', () => {
  assert.equal(isEvaluation(evaluation()), true);
  assert.equal(isEvaluation(evaluation({ overallStatus: 'NO_THRESHOLD_BREACH' })), false, 'cannot claim no breach while a finding exceeded');
  assert.equal(isEvaluation(evaluation({ overallStatus: 'NO_THRESHOLD_BREACH', findings: [finding({ outcome: 'INSUFFICIENT_DATA', value: null, reason: 'small group' })] })), false, 'insufficient support is never "no breach"');
  assert.equal(isEvaluation(evaluation({ overallStatus: 'PARTIALLY_EVALUATED', findings: [finding({ outcome: 'INSUFFICIENT_DATA', value: null, reason: 'small group' }), finding({ checkKey: 'x', value: 0.05, outcome: 'NO_THRESHOLD_BREACH' })] })), true);
  assert.equal(isEvaluation(evaluation({ recordedBy: 'alice' })), false); assert.equal(isEvaluation(evaluation({ actorVerification: 'verified' })), false);
  assert.equal(isEvaluation(evaluation({ evaluatedCount: 300 })), false, 'cannot evaluate more rows than were submitted');
  assert.equal(isReference(reference()), true); assert.equal(isReference(reference({ label: 'APPROVED_REFERENCE' })), false);
  assert.equal(isConfiguration(config()), true);
  assert.equal(isConfiguration(config({ fairness: { ...config().fairness, referenceGroup: 'C' } })), false);
  assert.equal(isConfiguration(config({ taskType: 'REGRESSION', labels: null, outcomeUnit: 'CAD' })), false, 'regression with fairness is not a valid shape');
});

test('classifiers surface server errors and refuse unexpected shapes', () => {
  assert.equal(classifyPerfOverviewOutcome(ok({ systemId: SYS, configurations: [config()], boundary: { authorizationStatus: 'UNKNOWN' } }), SYS).ok, true);
  assert.equal(classifyPerfOverviewOutcome(ok({ systemId: SYS, configurations: [config()], boundary: { authorizationStatus: 'AUTHORIZED' } }), SYS).ok, false);
  assert.equal(classifyPerfOverviewOutcome(ok({ systemId: SYS, configurations: [config({ systemId: 'AIS-00000000BBBB' })], boundary: { authorizationStatus: 'UNKNOWN' } }), SYS).ok, false, 'cross-system configuration refused');
  const err = classifyPerfWindowSaveOutcome({ ok: false, kind: 'http', status: 409, data: { error: 'Duplicate', code: 'PERFORMANCE_MONITORING_DUPLICATE_WINDOW', evaluationId: 'PME-0000000000000009' } });
  assert.equal(err.ok, false); assert.equal(err.code, 'PERFORMANCE_MONITORING_DUPLICATE_WINDOW'); assert.equal(err.evaluationId, 'PME-0000000000000009'); assert.equal(err.message, 'Duplicate');
  assert.match(classifyPerfWindowSaveOutcome({ ok: false, kind: 'network' }).message, /could not be reached/);
  assert.equal(classifyPerfWindowSaveOutcome(ok({ evaluation: evaluation(), replayed: false, monitoring: { triggered: true } })).ok, true);
  assert.equal(classifyPerfWindowSaveOutcome(ok({ evaluation: evaluation({ overallStatus: 'NO_THRESHOLD_BREACH' }), replayed: false, monitoring: {} })).ok, false);
  const detail = { evaluation: evaluation({ groups: [], findings: [finding({ detail: {} })] }), reference: reference() };
  assert.equal(classifyPerfEvaluationDetailOutcome(ok(detail), 'PME-0000000000000001').ok, true);
  assert.equal(classifyPerfEvaluationDetailOutcome(ok(detail), 'PME-0000000000000002').ok, false);
  assert.equal(classifyReferenceSaveOutcome(ok({ reference: reference({ recordedBy: 'admin' }), replayed: false })).ok, false);
});

test('drafts: client-side validation mirrors the contract; request bodies are explicit; edits send only changed fields', () => {
  const d = { modelName: 'Loan', modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION', purpose: 'Monitor the synthetic model', dataSource: 'Synthetic data', actualField: 'actual_outcome', predictionField: 'predicted_outcome',
    scoreField: '', recordIdField: 'record_ref', positiveLabel: '1', negativeLabel: '0', outcomeUnit: '', perf: { RECALL: '0.05', F1: '' }, maeRel: '', maeAbs: '', rmseRel: '', rmseAbs: '', fairnessEnabled: true,
    groupField: 'seg', groups: 'A, B', referenceGroup: 'A', policy: 'REJECT', dpDifference: '0.1', eoDifference: '0.1', fprDifference: '0.1', dpRatioMin: '', groupObservations: '30', rateDenominator: '20', minReference: '100', minEvaluation: '50' };
  assert.deepEqual(validatePerfDraft(d), {});
  assert.ok(validatePerfDraft({ ...d, predictionField: 'actual_outcome' }).predictionField);
  assert.ok(validatePerfDraft({ ...d, positiveLabel: '0' }).labels);
  assert.ok(validatePerfDraft({ ...d, referenceGroup: 'C' }).referenceGroup);
  assert.ok(validatePerfDraft({ ...d, groups: 'A' }).groups);
  assert.ok(validatePerfDraft({ ...d, groupField: 'actual_outcome' }).groupField);
  assert.ok(validatePerfDraft({ ...d, perf: { RECALL: '' } }).perf);
  assert.ok(validatePerfDraft({ ...d, dpRatioMin: '1.5' }).dpRatioMin);
  assert.ok(validatePerfDraft({ ...d, taskType: 'REGRESSION', outcomeUnit: '', maeRel: '', rmseRel: '' }).perf);
  const body = perfDefinition(d);
  assert.deepEqual(body.fields, { actual: 'actual_outcome', prediction: 'predicted_outcome', recordId: 'record_ref' });
  assert.deepEqual(body.performanceThresholds, { RECALL: 0.05 }); assert.deepEqual(body.labels, { positive: '1', negative: '0' });
  assert.deepEqual(body.fairness.groups, ['A', 'B']); assert.equal(body.fairness.thresholds.dpRatioMin, null); assert.equal('outcomeUnit' in body, false);
  const reg = perfDefinition({ ...d, taskType: 'REGRESSION', outcomeUnit: 'CAD', maeRel: '0.2', rmseAbs: '400' });
  assert.deepEqual(reg.performanceThresholds, { MAE: { maxRelativeIncrease: 0.2 }, RMSE: { absoluteMax: 400 } }); assert.equal('fairness' in reg, false); assert.equal('labels' in reg, false);
  const cur = config({ fields: { actual: 'actual_outcome', prediction: 'predicted_outcome', score: null, recordId: 'record_ref' }, fairness: { ...config().fairness, groups: ['A', 'B'] }, modelName: 'Loan', purpose: 'Monitor the synthetic model', dataSource: 'Synthetic data' });
  const upd = toPerfUpdateRequest({ ...d, perf: { RECALL: '0.1' } }, cur, ' Tighten recall ', 'k');
  assert.deepEqual(upd, { performanceThresholds: { RECALL: 0.1 }, expectedRevision: 1, changeReason: 'Tighten recall', submissionKey: 'k' });
  assert.deepEqual(parseGroupList('A, B,\nC ,'), ['A', 'B', 'C']);
  assert.equal(dateToUtc('2026-02-30'), null); assert.equal(dateToUtc('2026-11-01'), '2026-11-01T00:00:00.000Z');
});

test('CSV preview counts rows, label coverage and group coverage only (no metric in the browser)', () => {
  const csv = 'record_ref,actual_outcome,predicted_outcome,seg\nR1,1,1,A\nR2,,0,B\nR3,0,0,B\nR4,1,0,Z\n';
  const p = previewLabelledCsv(csv, { columns: ['actual_outcome', 'predicted_outcome', 'record_ref', 'seg'], actual: 'actual_outcome', groupField: 'seg', groups: ['A', 'B'] });
  assert.deepEqual(p, { ok: true, header: ['record_ref', 'actual_outcome', 'predicted_outcome', 'seg'], rows: 4, missing: [], labelled: 3, unlabelled: 1, groupCounts: { A: 1, B: 2 }, otherGroup: 1 });
  assert.equal(Object.keys(p).some((k) => /accuracy|recall|rate|metric/i.test(k)), false);
  assert.deepEqual(previewLabelledCsv('a,b\n1,2\n', { columns: ['actual_outcome', 'b'], actual: 'actual_outcome' }).missing, ['actual_outcome']);
  assert.equal(previewLabelledCsv('', { columns: [], actual: 'a' }).ok, false);
  assert.equal(previewLabelledCsv('x'.repeat(1_000_001), { columns: [], actual: 'a' }).ok, false);
});

test('presentation: absolute vs relative changes are never confused; breaches are ranked', () => {
  assert.equal(comparisonText(finding({ checkType: 'PERFORMANCE_COMPARISON', comparison: 'ABSOLUTE_DECREASE', value: 0.3, groupValue: null, referenceGroup: null })), '−0.3000 (decrease)');
  assert.equal(comparisonText(finding({ checkType: 'PERFORMANCE_COMPARISON', comparison: 'ABSOLUTE_DECREASE', value: -0.02, groupValue: null, referenceGroup: null })), '+0.0200 (improvement)');
  assert.equal(comparisonText(finding({ comparison: 'RELATIVE_INCREASE', value: 0.8 })), '+80.0% vs reference');
  assert.equal(thresholdText(finding({ comparison: 'ABSOLUTE_DECREASE', threshold: 0.05 })), 'decrease > 0.05');
  assert.equal(thresholdText(finding({ comparison: 'RELATIVE_INCREASE', threshold: 0.2 })), 'increase > 20.0%');
  assert.equal(thresholdText(finding({ comparison: 'RATIO_OUTSIDE_BAND', threshold: 0.8, thresholdUpper: 1.25 })), 'outside [0.8, 1.25]');
  assert.equal(comparisonText(finding({ outcome: 'INSUFFICIENT_DATA', value: null })), '—');
  const ranked = breachList([finding({ checkKey: 'a', value: 0.15 }), finding({ checkKey: 'b', value: 0.6 }), finding({ checkKey: 'c', value: 0.05, outcome: 'NO_THRESHOLD_BREACH' })]);
  assert.deepEqual(ranked.map((f) => f.checkKey), ['b', 'a']);
});

test('performance and fairness alerts in the QW16 register: categories, source, section, facts labelled as performance evaluation', () => {
  assert.equal(CATEGORY_LABELS.MODEL_PERFORMANCE, 'Model performance'); assert.equal(CATEGORY_LABELS.MODEL_FAIRNESS, 'Subgroup fairness');
  assert.equal(SOURCE_LABELS.PERFORMANCE_EVALUATION, 'Performance & fairness evaluation'); assert.equal(SECTION_LABELS.performance, 'performance & fairness evaluation');
  const alert = { alertId: 'GAL-0000000000000001', systemId: SYS, ruleId: 'GMR-FAIR-002', ruleVersion: 1, severity: 'WARNING', category: 'MODEL_FAIRNESS', sourceType: 'PERFORMANCE_EVALUATION', sourceRecordId: 'PME-0000000000000001',
    sourceRevision: 'PME-0000000000000001|EO_DIFFERENCE:B', title: 'Fairness metric threshold exceeded', description: 'd', context: { evaluationId: 'PME-0000000000000001', checkKey: 'EO_DIFFERENCE:B', groupId: 'B', referenceGroupId: 'A', metricValue: 0.3, threshold: 0.1, referenceEvaluationId: 'PMR-0000000000000001', interpretation: 'A recorded statistical disparity' },
    conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null, acknowledgmentNote: null, acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT', firstDetectedAt: AT, occurrence: 1,
    occurrenceDetectedAt: AT, lastEvaluatedAt: AT, lastEvaluationId: 'GER-0000000000000001', clearedAt: null, clearReason: null, updatedAt: AT, revision: 1, status: 'OPEN', ruleName: 'Equal opportunity disparity',
    sourceLink: { systemId: SYS, section: 'performance', recordType: 'PERFORMANCE_EVALUATION', recordId: 'PME-0000000000000001' } };
  assert.equal(isAlert(alert), true);
  const facts = Object.fromEntries(contextFacts(alert.context));
  assert.equal(facts['Performance & fairness evaluation'], 'PME-0000000000000001'); assert.equal(facts['Drift evaluation'], undefined);
  assert.equal(facts.Group, 'B'); assert.equal(facts['Reference group'], 'A'); assert.equal(facts['Recorded performance reference'], 'PMR-0000000000000001');
  assert.equal(Object.fromEntries(contextFacts({ evaluationId: 'DME-0000000000000001' }))['Drift evaluation'], 'DME-0000000000000001', 'drift alerts keep their label');
});
