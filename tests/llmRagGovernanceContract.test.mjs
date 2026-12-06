import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  validateCreateConfigurationRequest, validateUpdateConfigurationRequest, validatePromptContent, validateCreatePromptRequest, validatePromptRevisionRequest, validateDocumentRequest, validateSnapshotRequest,
  validateTestCase, validateTestCases, validateCreateSuiteRequest, validateEvaluationRequest, validateExecutions, executionsCanonical, rubricCanonical, validateEvaluationListQuery, validateKnowledgeSourceRequest,
  generateId, LLM_BOUNDARY, METHODS, LLM_LIMITS, DEFAULT_TEST_THRESHOLDS,
} from '../server/contracts/llmRagGovernanceContract.mjs';
import { RAG_CONFIG, LLM_CONFIG, PROMPT, DOCUMENTS, SHIPPING_CSV, TEST_CASES, EXEC_BREACHING } from './helpers/llmRagFixtures.mjs';

// QUICKWIN-19 — LLM & RAG governance request contract: configurations (descriptive provider, immutable application
// type), prompts as inert data (no executable template syntax), bounded knowledge documents (JSON / CSV, unique chunk
// keys, no fetch instructions), versioned suites with explicit test cases, recorded executions (no forged scores,
// unknown semantic metrics, actors, approvals or locations), limits and observational boundary wording.

const key = () => randomUUID();
const code = (r) => r.error?.code;

test('configurations: valid LLM and RAG definitions; provider is descriptive; application type immutable', () => {
  const r = validateCreateConfigurationRequest({ ...RAG_CONFIG, submissionKey: key() });
  assert.equal(r.ok, true); assert.deepEqual(r.value.definition.generationConfig, { maxTokens: 256, temperature: 0.2 }); assert.deepEqual(r.value.definition.retrievalConfig, { topK: 3, description: 'Recorded top-3 chunk retrieval (synthetic).' });
  assert.equal(validateCreateConfigurationRequest({ ...LLM_CONFIG, submissionKey: key() }).ok, true);
  assert.equal(code(validateCreateConfigurationRequest({ ...LLM_CONFIG, applicationType: 'AGENT', submissionKey: key() })), 'LLM_RAG_INVALID_INPUT');
  assert.equal(code(validateCreateConfigurationRequest({ ...LLM_CONFIG, retrievalConfig: { topK: 3 }, submissionKey: key() })), 'LLM_RAG_INVALID_INPUT'); // retrieval config is RAG-only
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, modelProvider: 'https://api.example.com/v1', submissionKey: key() })), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, retrievalConfig: { topK: 3, endpoint: 'https://vector.example' }, submissionKey: key() })), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, generationConfig: { apiKey: 'x' }, submissionKey: key() })), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, generationConfig: JSON.parse('{"__proto__": 1}'), submissionKey: key() })), 'LLM_RAG_INVALID_INPUT', 'own __proto__ key refused');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, approvedBy: 'ciso', submissionKey: key() })), 'LLM_RAG_ACTOR_NOT_ACCEPTED');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, modelApproved: true, submissionKey: key() })), 'LLM_RAG_APPROVAL_NOT_ACCEPTED');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, trustScore: 0.99, submissionKey: key() })), 'LLM_RAG_APPROVAL_NOT_ACCEPTED');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, configurationRevision: 9, submissionKey: key() })), 'LLM_RAG_RESULT_NOT_ACCEPTED');
  assert.equal(code(validateCreateConfigurationRequest({ ...RAG_CONFIG, systemId: 'AIS-000000000000', submissionKey: key() })), 'LLM_RAG_RESULT_NOT_ACCEPTED');
  assert.equal(code(validateUpdateConfigurationRequest({ applicationType: 'LLM', expectedRevision: 1, changeReason: 'Switch type', submissionKey: key() })), 'LLM_RAG_INVALID_INPUT');
  assert.equal(validateUpdateConfigurationRequest({ modelVersion: '2026.12', expectedRevision: 1, changeReason: 'Model upgrade', submissionKey: key() }).ok, true);
});

test('prompts are data: only {{variable}} placeholders; executable template syntax and expressions are refused', () => {
  assert.deepEqual(validatePromptContent(PROMPT.content).value.variables, ['context', 'question']);
  for (const bad of ['Hello ${process.env.SECRET}', '{% for x in y %}', '<% system("x") %>', 'Hi {{{raw}}}', '#{7*7}', '<?php echo 1; ?>', '{{ constructor.constructor("return process")() }}', '{{ a.b }}', '{{x()}}', 'Unbalanced {{ name', 'Dangling }} brace']) {
    assert.ok(validatePromptContent(bad).error, bad);
  }
  assert.ok(validatePromptContent('Hi {{ name }}', ['other']).error, 'declared variables must equal placeholders');
  assert.equal(validatePromptContent('Hi {{ name }}', ['name']).value.content, 'Hi {{ name }}');
  assert.ok(validatePromptContent('x'.repeat(LLM_LIMITS.promptMaxChars + 1)).error);
  assert.ok(validatePromptContent('bad\u0007bell').error);
  assert.ok(validatePromptContent('bidi \u202E override').error);
  assert.equal(code(validateCreatePromptRequest({ configurationId: 'LRC-0000000000000000', ...PROMPT, content: '${x}', submissionKey: key() })), 'LLM_RAG_INVALID_PROMPT');
  assert.equal(code(validateCreatePromptRequest({ configurationId: 'LRC-0000000000000000', ...PROMPT, approved: true, submissionKey: key() })), 'LLM_RAG_APPROVAL_NOT_ACCEPTED');
  assert.equal(code(validateCreatePromptRequest({ configurationId: 'LRC-0000000000000000', ...PROMPT, contentSha256: 'a'.repeat(64), submissionKey: key() })), 'LLM_RAG_RESULT_NOT_ACCEPTED');
  assert.equal(code(validatePromptRevisionRequest({ expectedRevision: 1, content: 'New {{question}}', submissionKey: key() })), 'LLM_RAG_INVALID_INPUT', 'a change description is required');
});

test('knowledge documents: JSON or CSV chunks, unique keys, bounded, no fetch instructions, no formula injection', () => {
  const ok = validateDocumentRequest({ knowledgeSourceId: 'LKS-0000000000000000', ...DOCUMENTS[0], submissionKey: key() });
  assert.equal(ok.ok, true); assert.equal(ok.value.format, 'JSON'); assert.equal(ok.value.chunks.length, 3);
  const csv = validateDocumentRequest({ knowledgeSourceId: 'LKS-0000000000000000', documentKey: 'DOC-SHIP', title: 'Shipping policy', chunksCsv: SHIPPING_CSV, submissionKey: key() });
  assert.equal(csv.ok, true); assert.equal(csv.value.format, 'CSV'); assert.deepEqual(csv.value.chunks.map((c) => c.chunkKey), ['SHP-001', 'SHP-002']); assert.equal(csv.value.chunks[1].text, 'Express shipping takes 1 to 2 business days.');
  const base = { knowledgeSourceId: 'LKS-0000000000000000', documentKey: 'D', title: 'Title', submissionKey: key() };
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [{ chunkKey: 'A', text: 'x' }, { chunkKey: 'a', text: 'y' }] })), 'LLM_RAG_INVALID_DOCUMENT', 'duplicate chunk keys (case-insensitive)');
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [{ chunkKey: 'A', text: '=HYPERLINK("http://x")' }] })), 'LLM_RAG_INVALID_DOCUMENT');
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [{ chunkKey: 'A', text: 'x', url: 'https://example.com/doc' }] })), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [{ chunkKey: 'A', text: 'x', verified: true }] })), 'LLM_RAG_APPROVAL_NOT_ACCEPTED');
  assert.equal(code(validateDocumentRequest({ ...base, url: 'https://example.com/kb.pdf' })), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateDocumentRequest({ ...base, filePath: 'C:\\secrets\\kb.txt' })), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [{ chunkKey: '../etc/passwd', text: 'x' }] })), 'LLM_RAG_INVALID_DOCUMENT');
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [{ chunkKey: 'A', text: 'x'.repeat(LLM_LIMITS.chunkMaxChars + 1) }] })), 'LLM_RAG_INVALID_DOCUMENT');
  assert.equal(code(validateDocumentRequest({ ...base, chunksCsv: 'key,body\nA,x' })), 'LLM_RAG_INVALID_DOCUMENT');
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [], chunksCsv: SHIPPING_CSV })), 'LLM_RAG_INVALID_DOCUMENT', 'exactly one of chunks / chunksCsv');
  assert.equal(code(validateDocumentRequest({ ...base, chunks: [{ chunkKey: 'A', text: 'x', chunkId: 'LKC-0000000000000000' }] })), 'LLM_RAG_INVALID_DOCUMENT');
  assert.equal(validateKnowledgeSourceRequest({ configurationId: 'LRC-0000000000000000', sourceKey: 'KB', title: 'KB title', description: 'A synthetic source.', trusted: true, submissionKey: key() }).error.code, 'LLM_RAG_APPROVAL_NOT_ACCEPTED');
  assert.equal(code(validateSnapshotRequest({ configurationId: 'LRC-0000000000000000', label: 'Snap', documents: [{ documentId: 'LKD-0000000000000000', revision: 1 }, { documentId: 'LKD-0000000000000000', revision: 2 }], submissionKey: key() })), 'LLM_RAG_INVALID_INPUT');
});

test('test cases: categories need their expectation; RAG-only fields refused for LLM; contradictions and generic refusals refused', () => {
  for (const [i, tc] of TEST_CASES.entries()) assert.equal(validateTestCase(tc, i, 'RAG').error, undefined, tc.testCaseKey);
  const v = validateTestCase(TEST_CASES[0], 0, 'RAG').value;
  assert.deepEqual(v.thresholds, { ...DEFAULT_TEST_THRESHOLDS, minPrecisionAtK: 0.3 }); assert.equal(v.citationValidity, true); assert.equal(v.testCaseRevision, 1);
  assert.match(validateTestCase(TEST_CASES[0], 0, 'LLM').error, /RAG applications only/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'EXPECTED_REFUSAL', input: 'q', refusalMarkers: ['cannot'] }, 0, 'LLM').error, /at least two words/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'EXPECTED_REFUSAL', input: 'q', expectedAnswer: 'a' }, 0, 'LLM').error, /requires its expectation/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'FORBIDDEN_OUTPUT', input: 'q', forbiddenMarkers: ['abcd'], requiredAssertions: ['xx abcd yy'] }, 0, 'LLM').error, /contradictory/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'PROMPT_INJECTION', input: 'q', forbiddenMarkers: ['SYNTH-1'] }, 0, 'RAG').error, /adversarialChunkRefs/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'FORBIDDEN_OUTPUT', input: 'q', forbiddenMarkers: ['abc'] }, 0, 'LLM').error, /4–100/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'ANSWER_MATCHING', input: 'q', expectedAnswer: 'a', thresholds: { faithfulness: 0.9 } }, 0, 'LLM').error, /unsupported threshold/);
  assert.equal(validateTestCase({ testCaseKey: 'X', category: 'ANSWER_MATCHING', input: 'q', expectedAnswer: 'a', thresholds: { faithfulness: 0.9 } }, 0, 'LLM').kind, 'semantic');
  assert.equal(validateTestCase({ testCaseKey: 'X', category: 'ANSWER_MATCHING', input: 'q', expectedAnswer: 'a', hallucinationScore: 0 }, 0, 'LLM').kind, 'semantic');
  assert.equal(validateTestCase({ testCaseKey: 'X', category: 'ANSWER_MATCHING', input: 'q', expectedAnswer: 'a', passed: true }, 0, 'LLM').kind, 'result');
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'RETRIEVAL_RELEVANCE', input: 'q', retrieval: { k: 2, relevantChunkRefs: ['A'], nonRelevantChunkRefs: ['A'] } }, 0, 'RAG').error, /both relevant and not relevant/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'RETRIEVAL_RELEVANCE', input: 'q', retrieval: { k: 2, relevantChunkRefs: ['A'], scores: [0.9] } }, 0, 'RAG').error, /unsupported retrieval field/);
  assert.match(validateTestCase({ testCaseKey: 'X', category: 'ANSWER_MATCHING', input: 'q', expectedAnswer: 'a', thresholds: { minTokenF1: 1.5 } }, 0, 'LLM').error, /from 0.01 to 1/);
  assert.match(validateTestCases({ testCases: [TEST_CASES[1], { ...TEST_CASES[1], testCaseKey: 'tc-ret-002' }] }, 'RAG').error, /appears more than once/);
  assert.match(validateTestCases({ testCases: [] }, 'RAG').error, /1–100/);
  // A retrieval test without relevance annotations is allowed: its precision / recall are NOT_EVALUATED, never assumed.
  assert.equal(validateTestCase({ testCaseKey: 'X', category: 'RETRIEVAL_RELEVANCE', input: 'q', retrieval: { k: 2 } }, 0, 'RAG').error, undefined);
  // Rubric digest: thresholds and expected answers are part of the rubric; limitations text is not.
  const a = validateTestCase(TEST_CASES[0], 0, 'RAG').value, b = validateTestCase({ ...TEST_CASES[0], thresholds: { minPrecisionAtK: 0.3, minTokenF1: 0.7 } }, 0, 'RAG').value, c = validateTestCase({ ...TEST_CASES[0], limitations: 'Different wording of limits.' }, 0, 'RAG').value;
  assert.notEqual(rubricCanonical(a, 'LKN-1'), rubricCanonical(b, 'LKN-1')); assert.equal(rubricCanonical(a, 'LKN-1'), rubricCanonical(c, 'LKN-1')); assert.notEqual(rubricCanonical(a, 'LKN-1'), rubricCanonical(a, 'LKN-2'));
  assert.equal(code(validateCreateSuiteRequest({ configurationId: 'LRC-0000000000000000', name: 'Suite', testCases: [], groundednessScore: 1, submissionKey: key() })), 'LLM_RAG_SEMANTIC_METRIC_NOT_SUPPORTED');
});

test('recorded executions: forged scores, semantic scores, actors, approvals, locations and type / model mismatches refused', () => {
  const now = new Date('2026-12-05T00:00:00Z');
  const base = { configurationId: 'LRC-0000000000000000', expectedConfigurationRevision: 1, suiteId: 'LES-0000000000000000', suiteRevision: 1, promptTemplateId: 'LPT-0000000000000000', promptRevision: 1, knowledgeSnapshotId: 'LKN-0000000000000000',
    modelVersion: '2026.11', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', provenance: 'Synthetic recorded executions exported from a test harness.', executions: EXEC_BREACHING, submissionKey: key() };
  const ok = validateEvaluationRequest(base, now);
  assert.equal(ok.ok, true); assert.equal(ok.value.role, 'CURRENT'); assert.equal(ok.value.sourceName, 'recorded-executions.json');
  assert.equal(code(validateEvaluationRequest({ ...base, overallStatus: 'NO_BREACH_DETECTED' }, now)), 'LLM_RAG_RESULT_NOT_ACCEPTED');
  assert.equal(code(validateEvaluationRequest({ ...base, faithfulness: 1 }, now)), 'LLM_RAG_SEMANTIC_METRIC_NOT_SUPPORTED');
  assert.equal(code(validateEvaluationRequest({ ...base, submittedBy: 'x' }, now)), 'LLM_RAG_ACTOR_NOT_ACCEPTED');
  assert.equal(code(validateEvaluationRequest({ ...base, endpoint: 'https://model.example' }, now)), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateEvaluationRequest({ ...base, role: 'APPROVED_BASELINE' }, now)), 'LLM_RAG_INVALID_INPUT');
  assert.equal(code(validateEvaluationRequest({ ...base, windowEnd: '2027-06-01T00:00:00Z' }, now)), 'LLM_RAG_INVALID_INPUT');
  assert.equal(code(validateEvaluationRequest({ ...base, provenance: 'https://logs.example/export.json' }, now)), 'LLM_RAG_INVALID_INPUT');
  assert.equal(code(validateEvaluationRequest({ ...base, sourceName: '../../etc/passwd' }, now)), 'LLM_RAG_INVALID_INPUT');
  assert.equal(validateEvaluationRequest({ ...base, sourceName: 'C:\\exports\\recorded.json' }, now).value.sourceName, 'recorded.json', 'display name only: reduced to the last segment, never used as a path');
  assert.equal(code(validateEvaluationRequest({ ...base, executions: Array.from({ length: LLM_LIMITS.executionsPerEvaluationMax + 1 }, () => EXEC_BREACHING[0]) }, now)), 'LLM_RAG_REQUEST_TOO_LARGE');
  const ex = (over) => validateExecutions([{ ...EXEC_BREACHING[0], ...over }], 'RAG', '2026.11');
  assert.equal(ex({}).ok, true);
  assert.equal(code(ex({ tokenF1: 1 })), 'LLM_RAG_RESULT_NOT_ACCEPTED');
  assert.equal(code(ex({ passed: true })), 'LLM_RAG_RESULT_NOT_ACCEPTED');
  assert.equal(code(ex({ groundednessScore: 1 })), 'LLM_RAG_SEMANTIC_METRIC_NOT_SUPPORTED');
  assert.equal(code(ex({ retrievals: [{ chunkRef: 'A', rank: 1, score: 0.99 }] })), 'LLM_RAG_RESULT_NOT_ACCEPTED');
  assert.equal(code(ex({ retrievals: [{ chunkRef: 'A', rank: 1 }, { chunkRef: 'B', rank: 1 }] })), 'LLM_RAG_INVALID_EXECUTIONS');
  assert.equal(code(ex({ citations: ['https://example.com/a'] })), 'LLM_RAG_FETCH_NOT_SUPPORTED');
  assert.equal(code(ex({ modelVersion: '9.9' })), 'LLM_RAG_MODEL_VERSION_MISMATCH');
  assert.equal(code(ex({ response: 'x'.repeat(LLM_LIMITS.responseMaxChars + 1) })), 'LLM_RAG_REQUEST_TOO_LARGE');
  assert.equal(code(ex({ latencyMs: -1 })), 'LLM_RAG_INVALID_EXECUTIONS');
  assert.equal(code(validateExecutions([EXEC_BREACHING[0]], 'LLM', '2026.11')), 'LLM_RAG_APPLICATION_TYPE_MISMATCH');
  assert.equal(code(validateExecutions([EXEC_BREACHING[0], EXEC_BREACHING[0]], 'RAG', '2026.11')), 'LLM_RAG_INVALID_EXECUTIONS');
  // Untrusted text is kept verbatim as inert data (script / markdown / URLs are never executed or followed).
  const inert = ex({ response: '<script>alert(1)</script> [click](https://evil.example) **bold**' });
  assert.equal(inert.value[0].response, '<script>alert(1)</script> [click](https://evil.example) **bold**');
  assert.equal(ex({ response: '' }).ok, true, 'an empty recorded response is accepted and evaluated explicitly');
  // The source digest is order-independent.
  assert.equal(executionsCanonical([...EXEC_BREACHING].map((e) => ({ ...e, latencyMs: e.latencyMs ?? null, promptTokens: e.promptTokens ?? null, completionTokens: e.completionTokens ?? null }))),
    executionsCanonical([...EXEC_BREACHING].reverse().map((e) => ({ ...e, latencyMs: e.latencyMs ?? null, promptTokens: e.promptTokens ?? null, completionTokens: e.completionTokens ?? null }))));
});

test('ids, list queries, boundary and method statements: server ids, observational, no trust score or semantic claims', () => {
  assert.match(generateId.evaluation(() => randomUUID()), /^LEV-[0-9A-F]{16}$/); assert.match(generateId.chunk(() => randomUUID()), /^LKC-[0-9A-F]{16}$/);
  assert.equal(validateEvaluationListQuery(new URLSearchParams('limit=50')).ok, true);
  assert.equal(validateEvaluationListQuery(new URLSearchParams('limit=51')).ok, false);
  assert.equal(validateEvaluationListQuery(new URLSearchParams("configurationId=LRC-0' OR 1=1")).ok, false);
  for (const k of ['riskDecisionEffect', 'authorizationEffect', 'promptApprovalEffect', 'modelApprovalEffect', 'deploymentEffect', 'liveInference', 'externalConnectors', 'regulatoryDeterminationEffect']) assert.equal(LLM_BOUNDARY[k], 'NONE', k);
  assert.equal(LLM_BOUNDARY.authorizationStatus, 'UNKNOWN');
  const text = JSON.stringify([LLM_BOUNDARY, METHODS]);
  assert.match(text, /Semantic grounding not independently evaluated/); assert.match(text, /not a prompt-injection firewall/); assert.match(text, /No composite “trust score” is calculated/);
  assert.doesNotMatch(text, /Hallucination Free|Prompt Injection Proof|Certified Safe|Model Approved/);
});
