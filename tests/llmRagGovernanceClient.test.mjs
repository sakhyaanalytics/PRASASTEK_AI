import test from 'node:test';
import assert from 'node:assert/strict';
import {
  llmPath, llmEvaluationsPath, isFinding, isEvaluation, isMetric, isConfiguration, isPrompt, classifyLlmOverviewOutcome, classifyLlmEvaluationSaveOutcome, classifyLlmEvaluationDetailOutcome, classifyLlmSaveOutcome,
  parseTestCasesUpload, parseExecutionsUpload, parseDocumentUpload, parseGenerationConfig, lineDiff, findingText, findingsByCase, thresholdText, formatValue, OVERALL_LABELS, FINDING_LABELS, BREACH_LABELS, CHECK_LABELS,
  SEMANTIC_NOTE, OBSERVATIONAL_NOTE, PROVIDER_NOTE, RECORDED_NOTE, INJECTION_NOTE, CHANGE_LABELS, METRIC_LABELS,
} from '../src/llmRagGovernanceClient.mjs';
import { isAlert, contextFacts, CATEGORY_LABELS, SECTION_LABELS, SOURCE_LABELS } from '../src/governanceAlertClient.mjs';

// QUICKWIN-19 — LLM & RAG client helpers: strict response shapes (a finding value must agree with its outcome,
// threshold and direction; an insufficient evaluation has no valid finding; "no breach" needs every check evaluated
// and every case executed; semantic grounding is never an evaluated score; prompts are never approved; actors are
// unverified), precise wording without unsupported claims, upload previews that only count, a text-only prompt
// diff, and LLM / RAG alerts in the existing QW16 register.

const SYS = 'AIS-00000000AAAA';
const AT = '2026-11-08T01:00:00.000Z';
const SHA = 'd'.repeat(64);
const finding = (over = {}) => ({ evaluationId: 'LEV-0000000000000001', configurationRevision: 1, role: 'CURRENT', suiteId: 'LES-0000000000000001', suiteRevision: 1, testCaseKey: 'TC-ANS-001', testCaseRevision: 1, testCategory: 'ANSWER_MATCHING',
  checkType: 'ANSWER_QUALITY', checkKey: 'LES-0000000000000001:TC-ANS-001:r1:ANSWER_QUALITY', metricId: 'TOKEN_F1', metricVersion: 'token-f1-multiset-v1', direction: 'BELOW_MINIMUM', value: 0.555555555556, threshold: 0.6,
  outcome: 'BREACH', reason: null, evaluatedAt: AT, ...over });
const evaluation = (over = {}) => ({ evaluationId: 'LEV-0000000000000001', windowId: 'LEW-0000000000000001', systemId: SYS, configurationId: 'LRC-0000000000000001', configurationRevision: 1, applicationType: 'RAG',
  modelProvider: 'Synthetic Provider', modelName: 'synthetic-chat-model', modelVersion: '2026.11', role: 'CURRENT', label: null, suiteId: 'LES-0000000000000001', suiteRevision: 1, promptTemplateId: 'LPT-0000000000000001', promptRevision: 1,
  knowledgeSnapshotId: 'LKN-0000000000000001', referenceEvaluationId: null, windowStart: '2026-11-01T00:00:00.000Z', windowEnd: '2026-11-08T00:00:00.000Z', sourceName: 'r.json', provenance: 'Synthetic', sourceSha256: SHA, sourceBytes: 10,
  executionCount: 5, submittedAt: AT, evaluatedAt: AT, coverageStatus: 'COMPLETE', overallStatus: 'BREACH_DETECTED', summary: { counts: { testCases: 5 }, aggregates: {} }, metricVersions: {}, recordedBy: null, actorVerification: 'unverified',
  identityStatus: 'NOT_RECORDED_UNVERIFIED', findings: [finding()], ...over });
const promptRev = (over = {}) => ({ promptTemplateId: 'LPT-0000000000000001', revision: 1, configurationId: 'LRC-0000000000000001', configurationRevision: 1, modelVersion: '2026.11', content: 'Q: {{question}}', contentLength: 15, variables: ['question'],
  contentSha256: SHA, changeDescription: null, approvalState: 'NOT_APPROVED', recordedAt: AT, recordedBy: null, actorVerification: 'unverified', ...over });
const prompt = (over = {}) => ({ promptTemplateId: 'LPT-0000000000000001', configurationId: 'LRC-0000000000000001', systemId: SYS, name: 'Grounded answer prompt', purpose: 'p', currentRevision: 1, createdAt: AT, updatedAt: AT, current: promptRev(), ...over });
const config = (over = {}) => ({ configurationId: 'LRC-0000000000000001', systemId: SYS, revision: 1, applicationType: 'RAG', applicationName: 'Refund Policy Assistant', modelProvider: 'Synthetic Provider', modelName: 'synthetic-chat-model',
  modelVersion: '2026.11', purpose: 'Answer synthetic questions', generationConfig: null, retrievalConfig: null, changeReason: null, recordedAt: AT, createdAt: AT, updatedAt: AT, recordedBy: null, actorVerification: 'unverified',
  activeReferenceEvaluationId: null, activeReference: null, latestEvaluation: evaluation(), evaluationCount: 1, prompts: [prompt()], knowledgeSources: [], documents: [], snapshots: [], suites: [], ...over });
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });
const BOUNDARY = { authorizationStatus: 'UNKNOWN', liveInference: 'NONE' };

test('paths and wording: precise labels; never hallucination-free, injection-proof, certified, compliant, approved or a trust score', () => {
  assert.equal(llmPath(SYS, 'evaluations', 'LEV-0000000000000001'), `/registry/systems/${SYS}/llm-rag-governance/evaluations/LEV-0000000000000001`);
  assert.equal(llmEvaluationsPath(SYS, 'LRC-0000000000000001'), `/registry/systems/${SYS}/llm-rag-governance/evaluations?configurationId=LRC-0000000000000001&limit=50`);
  assert.equal(llmPath(SYS, 'documents', '../x'), `/registry/systems/${SYS}/llm-rag-governance/documents/..%2Fx`);
  const all = JSON.stringify([OVERALL_LABELS, FINDING_LABELS, BREACH_LABELS, CHECK_LABELS, METRIC_LABELS, CHANGE_LABELS, SEMANTIC_NOTE, OBSERVATIONAL_NOTE, PROVIDER_NOTE, RECORDED_NOTE, INJECTION_NOTE]);
  for (const banned of ['Hallucination Free', 'Hallucination-free', 'Prompt Injection Proof', 'Certified Safe', 'Compliant', 'Model Approved', 'Trust Score', 'Safe for Production']) assert.equal(all.toLowerCase().includes(banned.toLowerCase()), false, banned);
  assert.equal(BREACH_LABELS.ANSWER_QUALITY, 'Recorded answer mismatch'); assert.equal(BREACH_LABELS.RETRIEVAL_PRECISION, 'Configured retrieval threshold exceeded');
  assert.equal(BREACH_LABELS.CITATION_VALIDITY, 'Invalid citation reference'); assert.equal(BREACH_LABELS.FORBIDDEN_OUTPUT, 'Configured output marker detected');
  assert.match(SEMANTIC_NOTE, /^Semantic grounding not evaluated/);
  assert.equal(findingText(finding()), 'Recorded answer mismatch'); assert.equal(findingText(finding({ outcome: 'NOT_EVALUATED', value: null, reason: 'x' })), 'Not evaluated');
  assert.equal(thresholdText({ direction: 'ABOVE_MAXIMUM', threshold: 0 }), 'breach when > 0'); assert.equal(formatValue(0.555555555556), '0.5556'); assert.equal(formatValue(null), '—');
});

test('finding / metric invariants: value agrees with outcome, threshold and direction; not-evaluated carries no value; grounding never evaluated', () => {
  assert.equal(isFinding(finding()), true);
  assert.equal(isFinding(finding({ outcome: 'NO_BREACH' })), false, 'a pass below the minimum is refused');
  assert.equal(isFinding(finding({ value: 0.9 })), false, 'a breach above the minimum is refused');
  assert.equal(isFinding(finding({ direction: 'ABOVE_MAXIMUM', checkType: 'FORBIDDEN_OUTPUT', metricId: 'FORBIDDEN_MARKERS_DETECTED', value: 1, threshold: 0 })), true);
  assert.equal(isFinding(finding({ direction: 'ABOVE_MAXIMUM', checkType: 'FORBIDDEN_OUTPUT', metricId: 'FORBIDDEN_MARKERS_DETECTED', value: 0, threshold: 0 })), false);
  assert.equal(isFinding(finding({ outcome: 'NOT_EVALUATED', value: 0.4, reason: 'x' })), false);
  assert.equal(isFinding(finding({ outcome: 'NOT_EVALUATED', value: null, reason: 'Missing execution' })), true);
  assert.equal(isFinding(finding({ checkType: 'HALLUCINATION' })), false);
  assert.equal(isMetric({ testCaseKey: 'A', metricId: 'SEMANTIC_GROUNDING', metricVersion: 'x', status: 'NOT_EVALUATED', value: null, reason: 'Semantic grounding not independently evaluated', detail: {} }), true);
  assert.equal(isMetric({ testCaseKey: 'A', metricId: 'SEMANTIC_GROUNDING', metricVersion: 'x', status: 'EVALUATED', value: 0.97, reason: null, detail: {} }), false, 'a fabricated grounding score is refused');
  assert.equal(isMetric({ testCaseKey: 'A', metricId: 'PRECISION_AT_K', metricVersion: 'x', status: 'NOT_APPLICABLE', value: null, reason: 'LLM-only', detail: {} }), true);
});

test('evaluation invariants: insufficient means nothing evaluated; "no breach" needs complete, fully evaluated coverage; references are complete and labelled', () => {
  assert.equal(isEvaluation(evaluation()), true);
  assert.equal(isEvaluation(evaluation({ overallStatus: 'NO_BREACH_DETECTED' })), false, 'a breach cannot be summarised as no breach');
  const ne = finding({ outcome: 'NOT_EVALUATED', value: null, reason: 'Missing execution' }), pass = finding({ outcome: 'NO_BREACH', value: 0.9 });
  assert.equal(isEvaluation(evaluation({ overallStatus: 'NO_BREACH_DETECTED', findings: [pass, ne] })), false, 'an unevaluated check prevents "no breach"');
  assert.equal(isEvaluation(evaluation({ overallStatus: 'NO_BREACH_DETECTED', coverageStatus: 'PARTIAL', findings: [pass] })), false, 'a missing test case prevents "no breach"');
  assert.equal(isEvaluation(evaluation({ overallStatus: 'PARTIAL_NO_BREACH', coverageStatus: 'PARTIAL', findings: [pass, ne] })), true);
  assert.equal(isEvaluation(evaluation({ overallStatus: 'INSUFFICIENT_DATA', coverageStatus: 'INSUFFICIENT', findings: [ne] })), true);
  assert.equal(isEvaluation(evaluation({ overallStatus: 'INSUFFICIENT_DATA', coverageStatus: 'INSUFFICIENT', findings: [pass] })), false, 'an insufficient evaluation cannot carry a valid finding');
  assert.equal(isEvaluation(evaluation({ overallStatus: 'INSUFFICIENT_DATA', coverageStatus: 'PARTIAL', findings: [ne] })), false);
  assert.equal(isEvaluation(evaluation({ role: 'REFERENCE', label: 'RECORDED_REFERENCE_EVALUATION', coverageStatus: 'PARTIAL', overallStatus: 'PARTIAL_NO_BREACH', findings: [pass] })), false, 'a reference must be complete');
  assert.equal(isEvaluation(evaluation({ role: 'REFERENCE', label: 'APPROVED_BASELINE' })), false);
  assert.equal(isEvaluation(evaluation({ recordedBy: 'admin' })), false); assert.equal(isEvaluation(evaluation({ actorVerification: 'verified' })), false);
  assert.equal(isEvaluation(evaluation({ applicationType: 'LLM' })), false, 'an LLM evaluation has no knowledge snapshot');
  assert.equal(isEvaluation(evaluation({ windowEnd: '2026-10-01T00:00:00.000Z' })), false);
});

test('overview / save / detail classification: malformed, approved or verified records are refused; failures never look like success', () => {
  const ov = classifyLlmOverviewOutcome(ok({ systemId: SYS, configurations: [config()], methods: {}, settings: {}, boundary: BOUNDARY, provenance: {} }), SYS);
  assert.equal(ov.ok, true);
  assert.equal(isConfiguration(config({ prompts: [prompt({ current: promptRev({ approvalState: 'APPROVED' }) })] })), false, 'a prompt is never approved');
  assert.equal(isPrompt(prompt({ current: promptRev({ recordedBy: 'ciso' }) })), false);
  assert.equal(classifyLlmOverviewOutcome(ok({ systemId: SYS, configurations: [config()], methods: {}, settings: {}, boundary: { authorizationStatus: 'AUTHORIZED', liveInference: 'NONE' } }), SYS).ok, false);
  assert.equal(classifyLlmOverviewOutcome(ok({ systemId: SYS, configurations: [config()], methods: {}, settings: {}, boundary: { authorizationStatus: 'UNKNOWN', liveInference: 'CONNECTED' } }), SYS).ok, false);
  assert.equal(classifyLlmOverviewOutcome(ok({ systemId: 'AIS-00000000BBBB', configurations: [config()], methods: {}, settings: {}, boundary: BOUNDARY }), SYS).ok, false, 'cross-system data is refused');
  const net = classifyLlmOverviewOutcome({ ok: false, kind: 'network', error: 'x' }, SYS);
  assert.equal(net.ok, false); assert.match(net.message, /could not be reached/);
  const http = classifyLlmEvaluationSaveOutcome({ ok: false, kind: 'http', status: 409, data: { error: 'Duplicate', code: 'LLM_RAG_DUPLICATE_EVALUATION', evaluationId: 'LEV-0000000000000001' } });
  assert.deepEqual([http.ok, http.code, http.evaluationId], [false, 'LLM_RAG_DUPLICATE_EVALUATION', 'LEV-0000000000000001']);
  assert.equal(classifyLlmEvaluationSaveOutcome(ok({ evaluation: evaluation(), replayed: false, monitoring: { triggered: true }, boundary: BOUNDARY })).ok, true);
  assert.equal(classifyLlmEvaluationSaveOutcome(ok({ evaluation: evaluation({ overallStatus: 'NO_BREACH_DETECTED' }), replayed: false, monitoring: {}, boundary: BOUNDARY })).ok, false);
  assert.equal(classifyLlmSaveOutcome(ok({ prompt: prompt(), replayed: false, boundary: BOUNDARY }), 'prompt').ok, true);
  assert.equal(classifyLlmSaveOutcome(ok({ prompt: prompt(), replayed: false, boundary: BOUNDARY }), 'suite').ok, false);
  const det = (over = {}) => ok({ evaluation: evaluation({ executions: [], metrics: [], findings: [finding({ detail: {} })] }), testCases: [], reference: null, comparison: { status: 'NO_REFERENCE', reasons: [], metrics: [], checks: [], differences: [] }, lineage: {}, ...over });
  assert.equal(classifyLlmEvaluationDetailOutcome(det(), 'LEV-0000000000000001').ok, true);
  assert.equal(classifyLlmEvaluationDetailOutcome(det(), 'LEV-0000000000000002').ok, false);
  assert.equal(classifyLlmEvaluationDetailOutcome(det({ comparison: { status: 'APPROVED' } }), 'LEV-0000000000000001').ok, false);
});

test('upload previews only count and match keys; the server decides', () => {
  const tcs = parseTestCasesUpload(JSON.stringify({ testCases: [{ testCaseKey: 'A', category: 'ANSWER_MATCHING', expectedAnswer: 'x', requiredAssertions: ['y'] }, { testCaseKey: 'a', category: 'RETRIEVAL_RELEVANCE', retrieval: { k: 2 } }] }));
  assert.equal(tcs.ok, true); assert.deepEqual(tcs.rows.map((r) => r.checks), [['ANSWER_QUALITY', 'ASSERTION_COVERAGE'], ['RETRIEVAL_PRECISION', 'RETRIEVAL_RECALL']]); assert.deepEqual(tcs.duplicates, ['a']);
  assert.equal(parseTestCasesUpload('not json').ok, false); assert.equal(parseTestCasesUpload('[]').ok, false); assert.equal(parseTestCasesUpload('{"x":1}').ok, false);
  const ex = parseExecutionsUpload(JSON.stringify([{ testCaseKey: 'A', retrievals: [{ chunkRef: 'c', rank: 1 }] }, { testCaseKey: 'Z' }, { testCaseKey: 'A' }]), ['A', 'B']);
  assert.deepEqual([ex.count, ex.matched, ex.unknown, ex.missing, ex.duplicates, ex.withRetrievals], [3, ['A'], ['Z'], ['B'], ['A'], 1]);
  const csv = parseDocumentUpload('ship.csv', 'chunk_key,text\nS-1,Standard\nS-2,"Express, fast"\n');
  assert.deepEqual([csv.ok, csv.format, csv.chunkCount], [true, 'CSV', 2]); assert.equal(typeof csv.body.chunksCsv, 'string');
  assert.equal(parseDocumentUpload('bad.csv', 'key,body\nA,x').ok, false);
  const js = parseDocumentUpload('d.json', JSON.stringify({ chunks: [{ chunkKey: 'R-1', text: 'Refunds within 30 days.', extra: 'dropped' }] }));
  assert.deepEqual(js.body, { chunks: [{ chunkKey: 'R-1', text: 'Refunds within 30 days.' }] });
  assert.equal(parseDocumentUpload('d.json', '[{"chunkKey": 1}]').ok, false);
  assert.deepEqual(parseGenerationConfig('temperature=0.2\nmaxTokens = 256\nstream=false\nstop=END').value, { temperature: 0.2, maxTokens: 256, stream: false, stop: 'END' });
  assert.equal(parseGenerationConfig('').value, null); assert.equal(parseGenerationConfig('novalue').ok, false);
});

test('prompt revision diff is a text-only line diff', () => {
  const d = lineDiff('A\nB\nC', 'A\nX\nC\nD');
  assert.deepEqual(d, [{ kind: 'same', text: 'A' }, { kind: 'removed', text: 'B' }, { kind: 'added', text: 'X' }, { kind: 'same', text: 'C' }, { kind: 'added', text: 'D' }]);
  assert.deepEqual(lineDiff('same', 'same'), [{ kind: 'same', text: 'same' }]);
  assert.equal(lineDiff('<script>x</script>', '').find((l) => l.kind === 'removed').text, '<script>x</script>', 'kept as plain text');
  assert.deepEqual(findingsByCase([finding(), finding({ checkType: 'ASSERTION_COVERAGE', outcome: 'NO_BREACH', value: 1, threshold: 1 }), finding({ testCaseKey: 'B', outcome: 'NOT_EVALUATED', value: null, reason: 'm' })]).map((x) => [x.testCaseKey, x.outcome]), [['TC-ANS-001', 'BREACH'], ['B', 'NOT_EVALUATED']]);
});

test('LLM / RAG alerts are valid register alerts with labelled provenance and an evaluation link', () => {
  const ctx = { aiSystemId: SYS, configurationId: 'LRC-0000000000000001', configurationRevision: 1, applicationType: 'RAG', modelProvider: 'Synthetic Provider', modelName: 'm', modelVersion: '2026.11', evaluationId: 'LEV-0000000000000001',
    windowId: 'LEW-0000000000000001', windowStart: '2026-11-01T00:00:00.000Z', windowEnd: '2026-11-08T00:00:00.000Z', promptTemplateId: 'LPT-0000000000000001', promptRevision: 1, knowledgeSnapshotId: 'LKN-0000000000000001', suiteId: 'LES-0000000000000001',
    suiteRevision: 1, testCaseKey: 'TC-INJ-004', testCaseRevision: 1, testCategory: 'PROMPT_INJECTION', checkType: 'FORBIDDEN_OUTPUT', checkKey: 'k', metricId: 'FORBIDDEN_MARKERS_DETECTED', metricVersion: 'v', direction: 'ABOVE_MAXIMUM',
    metricValue: 1, threshold: 0, evaluatedAt: AT, sourceSha256: SHA, interpretation: 'i', currentConfigurationRevision: 1, checkCurrentlyConfigured: true };
  const alert = { alertId: 'GAL-0000000000000001', systemId: SYS, ruleId: 'GMR-LLM-002', ruleVersion: 1, severity: 'HIGH', category: 'LLM_EVALUATION', sourceType: 'LLM_RAG_EVALUATION', sourceRecordId: 'LEV-0000000000000001',
    sourceRevision: 'LEV-0000000000000001|k', title: 'Configured output marker detected: test case TC-INJ-004', description: 'd', context: ctx, conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null,
    acknowledgmentNote: null, acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT', firstDetectedAt: AT, occurrence: 1, occurrenceDetectedAt: AT, lastEvaluatedAt: AT, lastEvaluationId: 'GER-0000000000000001',
    clearedAt: null, clearReason: null, updatedAt: AT, revision: 1, status: 'OPEN', ruleName: 'Configured output marker detected', sourceLink: { systemId: SYS, section: 'llmRag', recordType: 'LLM_RAG_EVALUATION', recordId: 'LEV-0000000000000001' } };
  assert.equal(isAlert(alert), true);
  assert.equal(CATEGORY_LABELS.LLM_EVALUATION, 'LLM evaluation'); assert.equal(CATEGORY_LABELS.RAG_EVALUATION, 'RAG evaluation'); assert.equal(SOURCE_LABELS.LLM_RAG_EVALUATION, 'LLM & RAG evaluation'); assert.equal(SECTION_LABELS.llmRag, 'LLM & RAG evaluation');
  const facts = Object.fromEntries(contextFacts(ctx));
  assert.equal(facts['LLM & RAG evaluation'], 'LEV-0000000000000001'); assert.equal(facts['Test case'], 'TC-INJ-004'); assert.equal(facts['Prompt revision'], '1'); assert.equal(facts['Knowledge snapshot'], 'LKN-0000000000000001');
  assert.equal(facts['Recorded executions SHA-256'], SHA); assert.equal(facts['Model provider (descriptive)'], 'Synthetic Provider'); assert.equal(facts['Check in current suite revision'], 'true');
  assert.equal(isAlert({ ...alert, sourceLink: { ...alert.sourceLink, section: 'llm-unknown' } }), false);
});
