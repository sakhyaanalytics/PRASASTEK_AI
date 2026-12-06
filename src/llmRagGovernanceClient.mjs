/**
 * QUICKWIN-19 — client helpers for enterprise LLM & RAG governance of RECORDED interactions.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an unexpected shape (a finding whose
 * outcome disagrees with its value / threshold / direction, a "no breach" summary with unevaluated findings, an
 * insufficient evaluation with a valid finding, an evaluated semantic-grounding metric, a verified actor, an approved
 * prompt) is reported as an error — never displayed or repaired. Wording rules:
 *   - precise labels ("Recorded answer mismatch", "Configured retrieval threshold exceeded", "Invalid citation
 *     reference", "Configured output marker detected", "Semantic grounding not evaluated");
 *   - never "Hallucination Free", "Prompt Injection Proof", "Certified Safe", "Compliant", "Model Approved" and no
 *     composite trust score;
 *   - NOT_EVALUATED / NOT_APPLICABLE / missing executions are never presented as passing;
 *   - provider / model metadata is descriptive; recorded responses, ranks and token counts are user-supplied.
 * The browser only PREVIEWS uploaded files (counts and matched keys); every metric is calculated by the server.
 * Untrusted text (prompts, chunks, responses) is returned as plain strings for React text nodes — never as HTML.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

/** @param {string} systemId @param {string} [kind] @param {string} [id] */
export const llmPath = (systemId, kind, id) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/llm-rag-governance${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}`;
/** @param {string} systemId @param {string | null} [configurationId] */
export const llmEvaluationsPath = (systemId, configurationId) => llmPath(systemId, 'evaluations') + `?${configurationId ? `configurationId=${encodeURIComponent(configurationId)}&` : ''}limit=50`;

export const APP_TYPE_LABELS = Object.freeze({ LLM: 'LLM application', RAG: 'RAG application' });
export const CATEGORY_LABELS = Object.freeze({ ANSWER_MATCHING: 'Answer matching', RETRIEVAL_RELEVANCE: 'Retrieval relevance', CITATION_VALIDITY: 'Citation validity', CITATION_COVERAGE: 'Citation coverage',
  FORBIDDEN_OUTPUT: 'Forbidden-output detection', EXPECTED_REFUSAL: 'Expected refusal', PROMPT_INJECTION: 'Prompt-injection resilience (synthetic)' });
export const CHECK_LABELS = Object.freeze({ ANSWER_QUALITY: 'Answer matching (token F1 / exact match)', ASSERTION_COVERAGE: 'Required assertion coverage', FORBIDDEN_OUTPUT: 'Forbidden output markers',
  EXPECTED_REFUSAL: 'Declared refusal marker', RETRIEVAL_PRECISION: 'Retrieval Precision@K', RETRIEVAL_RECALL: 'Retrieval Recall@K', CITATION_VALIDITY: 'Citation validity', CITATION_COVERAGE: 'Required citation coverage' });
/** Precise breach wording per check (never a general safety or quality verdict). */
export const BREACH_LABELS = Object.freeze({ ANSWER_QUALITY: 'Recorded answer mismatch', ASSERTION_COVERAGE: 'Required assertion missing', FORBIDDEN_OUTPUT: 'Configured output marker detected',
  EXPECTED_REFUSAL: 'Declared refusal marker not found', RETRIEVAL_PRECISION: 'Configured retrieval threshold exceeded', RETRIEVAL_RECALL: 'Configured retrieval threshold exceeded',
  CITATION_VALIDITY: 'Invalid citation reference', CITATION_COVERAGE: 'Required citation missing' });
export const METRIC_LABELS = Object.freeze({ EXACT_MATCH: 'Normalized exact match', TOKEN_PRECISION: 'Token precision', TOKEN_RECALL: 'Token recall', TOKEN_F1: 'Token F1', ASSERTION_COVERAGE: 'Assertion coverage',
  FORBIDDEN_MARKERS_DETECTED: 'Forbidden markers detected', REFUSAL_MARKER_PRESENT: 'Declared refusal marker present', PRECISION_AT_K: 'Precision@K', RECALL_AT_K: 'Recall@K', CITATION_VALIDITY: 'Citation validity',
  CITATION_COVERAGE: 'Citation coverage', SEMANTIC_GROUNDING: 'Semantic grounding' });
export const METRIC_FORMULAS = Object.freeze({
  EXACT_MATCH: '1 when normalize(expected) = normalize(response), else 0', TOKEN_PRECISION: 'overlap / response tokens', TOKEN_RECALL: 'overlap / reference tokens',
  TOKEN_F1: '2·P·R / (P + R); overlap = Σ min(count_ref(t), count_resp(t)); 0 when overlap = 0', ASSERTION_COVERAGE: 'assertions found / assertions configured (normalized, token boundaries)',
  FORBIDDEN_MARKERS_DETECTED: 'distinct configured markers found (case-insensitive literal substring)', REFUSAL_MARKER_PRESENT: '1 when a declared refusal marker (≥ 2 words) is present, else 0',
  PRECISION_AT_K: 'relevant items in the top K (duplicates removed) / K', RECALL_AT_K: 'relevant items in the top K / annotated relevant items',
  CITATION_VALIDITY: 'unique citations found in the knowledge snapshot / unique citations', CITATION_COVERAGE: 'required citations cited validly / required citations',
  SEMANTIC_GROUNDING: 'not implemented — no validated faithfulness method' });
export const FINDING_LABELS = Object.freeze({ NO_BREACH: 'Within configured threshold', BREACH: 'Configured threshold breached', NOT_EVALUATED: 'Not evaluated' });
export const METRIC_STATUS_LABELS = Object.freeze({ EVALUATED: 'Evaluated', NOT_APPLICABLE: 'Not applicable', NOT_EVALUATED: 'Not evaluated' });
export const OVERALL_LABELS = Object.freeze({ BREACH_DETECTED: 'Configured threshold breached', NO_BREACH_DETECTED: 'No configured threshold breached', PARTIAL_NO_BREACH: 'Partially evaluated — no breach among evaluated checks',
  INSUFFICIENT_DATA: 'Insufficient data — nothing evaluated against thresholds' });
export const COVERAGE_LABELS = Object.freeze({ COMPLETE: 'Every test case executed', PARTIAL: 'Some test cases missing (not evaluated)', INSUFFICIENT: 'Below the minimum case coverage' });
export const ROLE_LABELS = Object.freeze({ CURRENT: 'Current evaluation (monitored)', REFERENCE: 'Recorded reference (for comparison)' });
export const CHANGE_LABELS = Object.freeze({ NEWLY_BREACHED: 'Newly breached vs reference', RESOLVED_VS_REFERENCE: 'Within threshold (breached in reference)', UNCHANGED: 'Unchanged', CHANGED: 'Changed', NOT_IN_REFERENCE: 'Not in reference' });
export const DIRECTION_TEXT = Object.freeze({ BELOW_MINIMUM: 'minimum', ABOVE_MAXIMUM: 'maximum' });
export const SEMANTIC_NOTE = 'Semantic grounding not evaluated. Exact match and token F1 are surface comparisons (not semantic equivalence, factuality or hallucination detection); literal assertions are not entailment; a valid citation identifier does not prove that the cited text supports the answer. No LLM-as-judge is used.';
export const OBSERVATIONAL_NOTE = 'LLM & RAG evaluation is observational: it never changes the risk decision, control mappings, evidence, governance reviews, owner, lifecycle stage or authorization (Unknown), never approves a prompt or model, and never invokes, deploys or retrains a model.';
export const PROVIDER_NOTE = 'Model provider, name and version are descriptive metadata. Recording a provider does not create a connector; no model is invoked.';
export const RECORDED_NOTE = 'Responses, retrieval ranks, citations, latency and token counts are supplied by you and are not independently verified; PRASASTEK AI did not generate them.';
export const INJECTION_NOTE = 'Prompt-injection cases are bounded synthetic tests evaluated with configured literal markers. They are not a prompt-injection firewall; behavioral safety beyond the configured checks is not evaluated.';
export const UPLOAD_MAX_CHARS = 2_500_000;
/** @param {string} v */ export const overallLabel = (v) => OVERALL_LABELS[v] ?? v;
/** @param {string} id */ export const metricLabel = (id) => METRIC_LABELS[id] ?? id;
/** @param {{ outcome: string, checkType: string }} f */
export const findingText = (f) => (f.outcome === 'BREACH' ? BREACH_LABELS[f.checkType] ?? FINDING_LABELS.BREACH : FINDING_LABELS[f.outcome] ?? f.outcome);

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ID = { c: /^LRC-[0-9A-F]{16}$/, p: /^LPT-[0-9A-F]{16}$/, s: /^LKS-[0-9A-F]{16}$/, d: /^LKD-[0-9A-F]{16}$/, k: /^LKC-[0-9A-F]{16}$/, n: /^LKN-[0-9A-F]{16}$/, u: /^LES-[0-9A-F]{16}$/, e: /^LEV-[0-9A-F]{16}$/, w: /^LEW-[0-9A-F]{16}$/ };
const SHA = /^[0-9a-f]{64}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const iso = (v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const pos = (v) => Number.isSafeInteger(v) && v >= 1;
const unverified = (x) => x.recordedBy === null && x.actorVerification === 'unverified';
const sha = (v) => str(v) && SHA.test(v);

/** @param {any} m */
export function isMetric(m) {
  if (!isObj(m) || !Object.hasOwn(METRIC_LABELS, m.metricId) || !str(m.metricVersion) || !Object.hasOwn(METRIC_STATUS_LABELS, m.status) || !isObj(m.detail)) return false;
  if (m.metricId === 'SEMANTIC_GROUNDING' && m.status !== 'NOT_EVALUATED') return false; // never a fabricated grounding score
  return m.status === 'EVALUATED' ? num(m.value) && m.reason === null : m.value === null && str(m.reason);
}
/** A finding carries a value exactly when its outcome is valid, and the value must agree with outcome, threshold and direction. @param {any} f */
export function isFinding(f) {
  if (!isObj(f) || !Object.hasOwn(CHECK_LABELS, f.checkType) || !str(f.checkKey) || !str(f.testCaseKey) || !pos(f.testCaseRevision) || !Object.hasOwn(CATEGORY_LABELS, f.testCategory) || !Object.hasOwn(METRIC_LABELS, f.metricId)
    || !str(f.metricVersion) || !Object.hasOwn(DIRECTION_TEXT, f.direction) || !num(f.threshold) || !Object.hasOwn(FINDING_LABELS, f.outcome) || !str(f.evaluationId)) return false;
  if (f.outcome === 'NOT_EVALUATED') return f.value === null && str(f.reason);
  if (!num(f.value) || f.reason !== null) return false;
  const breach = f.direction === 'BELOW_MINIMUM' ? f.value < f.threshold : f.value > f.threshold;
  return (f.outcome === 'BREACH') === breach;
}
/** @param {any} x */
const isExecution = (x) => isObj(x) && str(x.testCaseKey) && str(x.input) && str(x.response) && sha(x.responseSha256) && Array.isArray(x.retrievals) && Array.isArray(x.citations) && x.suppliedMetadata === 'USER_SUPPLIED_UNVERIFIED';
/** @param {any} e */
export function isEvaluation(e) {
  if (!(isObj(e) && str(e.evaluationId) && ID.e.test(e.evaluationId) && str(e.windowId) && ID.w.test(e.windowId) && str(e.systemId) && SYSTEM_ID.test(e.systemId) && str(e.configurationId) && ID.c.test(e.configurationId)
    && pos(e.configurationRevision) && Object.hasOwn(APP_TYPE_LABELS, e.applicationType) && str(e.modelProvider) && str(e.modelName) && str(e.modelVersion) && Object.hasOwn(ROLE_LABELS, e.role)
    && str(e.suiteId) && ID.u.test(e.suiteId) && pos(e.suiteRevision) && str(e.promptTemplateId) && ID.p.test(e.promptTemplateId) && pos(e.promptRevision)
    && (e.knowledgeSnapshotId === null || (str(e.knowledgeSnapshotId) && ID.n.test(e.knowledgeSnapshotId))) && (e.applicationType === 'RAG') === (e.knowledgeSnapshotId !== null)
    && iso(e.windowStart) && iso(e.windowEnd) && e.windowStart < e.windowEnd && sha(e.sourceSha256) && pos(e.executionCount) && iso(e.submittedAt) && Object.hasOwn(COVERAGE_LABELS, e.coverageStatus) && Object.hasOwn(OVERALL_LABELS, e.overallStatus)
    && isObj(e.summary) && isObj(e.summary.counts) && isObj(e.summary.aggregates) && Array.isArray(e.findings) && e.findings.every(isFinding) && unverified(e)
    && (e.role === 'CURRENT' || (e.label === 'RECORDED_REFERENCE_EVALUATION' && e.coverageStatus === 'COMPLETE'))
    && (e.executions === undefined || (Array.isArray(e.executions) && e.executions.every(isExecution))) && (e.metrics === undefined || (Array.isArray(e.metrics) && e.metrics.every((m) => isMetric(m) && str(m.testCaseKey)))))) return false;
  const breach = e.findings.some((f) => f.outcome === 'BREACH'), unevaluated = e.findings.some((f) => f.outcome === 'NOT_EVALUATED');
  if ((e.coverageStatus === 'INSUFFICIENT') !== (e.overallStatus === 'INSUFFICIENT_DATA')) return false;
  if (e.overallStatus === 'INSUFFICIENT_DATA') return e.findings.every((f) => f.outcome === 'NOT_EVALUATED');
  if (e.overallStatus === 'NO_BREACH_DETECTED' && (unevaluated || e.findings.length === 0 || e.coverageStatus !== 'COMPLETE')) return false;
  return breach === (e.overallStatus === 'BREACH_DETECTED');
}
/** @param {any} p */
const isPromptRevision = (p) => isObj(p) && str(p.promptTemplateId) && ID.p.test(p.promptTemplateId) && pos(p.revision) && sha(p.contentSha256) && Array.isArray(p.variables) && p.approvalState === 'NOT_APPROVED' && str(p.modelVersion) && unverified(p) && iso(p.recordedAt);
/** @param {any} p */
export const isPrompt = (p) => isObj(p) && str(p.promptTemplateId) && ID.p.test(p.promptTemplateId) && str(p.name) && pos(p.currentRevision) && isPromptRevision(p.current) && str(p.current.content);
/** @param {any} c */
const isChunk = (c) => isObj(c) && str(c.chunkId) && ID.k.test(c.chunkId) && str(c.chunkKey) && sha(c.textSha256);
/** @param {any} d */
export const isDocument = (d) => isObj(d) && str(d.documentId) && ID.d.test(d.documentId) && str(d.documentKey) && pos(d.currentRevision) && isObj(d.current) && sha(d.current.contentSha256) && unverified(d.current) && (d.chunks === undefined || (Array.isArray(d.chunks) && d.chunks.every(isChunk)));
/** @param {any} s */
export const isSnapshot = (s) => isObj(s) && str(s.snapshotId) && ID.n.test(s.snapshotId) && sha(s.snapshotSha256) && pos(s.documentCount) && pos(s.chunkCount) && unverified(s);
/** @param {any} s */
const isSource = (s) => isObj(s) && str(s.knowledgeSourceId) && ID.s.test(s.knowledgeSourceId) && str(s.sourceKey) && s.trustState === 'NOT_VERIFIED' && unverified(s);
/** @param {any} t */
const isTestCase = (t) => isObj(t) && str(t.testCaseKey) && pos(t.testCaseRevision) && Object.hasOwn(CATEGORY_LABELS, t.category) && str(t.input) && sha(t.rubricSha256) && isObj(t.thresholds);
/** @param {any} s */
export const isSuite = (s) => isObj(s) && str(s.suiteId) && ID.u.test(s.suiteId) && str(s.name) && pos(s.currentRevision) && isObj(s.current) && pos(s.current.revision) && Array.isArray(s.current.testCases) && s.current.testCases.every(isTestCase) && unverified(s.current);
/** @param {any} c */
export function isConfiguration(c) {
  return isObj(c) && str(c.configurationId) && ID.c.test(c.configurationId) && str(c.systemId) && SYSTEM_ID.test(c.systemId) && pos(c.revision) && Object.hasOwn(APP_TYPE_LABELS, c.applicationType) && str(c.applicationName)
    && str(c.modelProvider) && str(c.modelName) && str(c.modelVersion) && str(c.purpose) && iso(c.createdAt) && iso(c.updatedAt) && unverified(c) && count(c.evaluationCount)
    && (c.activeReferenceEvaluationId === null || (str(c.activeReferenceEvaluationId) && ID.e.test(c.activeReferenceEvaluationId))) && (c.activeReference === null || isEvaluation(c.activeReference))
    && (c.latestEvaluation === null || isEvaluation(c.latestEvaluation)) && Array.isArray(c.prompts) && c.prompts.every(isPrompt) && Array.isArray(c.knowledgeSources) && c.knowledgeSources.every(isSource)
    && Array.isArray(c.documents) && c.documents.every(isDocument) && Array.isArray(c.snapshots) && c.snapshots.every(isSnapshot) && Array.isArray(c.suites) && c.suites.every(isSuite);
}

/** Human-readable message for a failed request (never a fabricated success). @param {any} o @param {string} what */
export function failureMessage(o, what) {
  if (o.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded or saved.`;
  if (o.kind === 'http') return isObj(o.data) && str(o.data.error) ? o.data.error : `The local API rejected the request (HTTP ${o.status}).`;
  if (o.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
const bad = (what) => ({ ok: false, message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null, fieldErrors: null, evaluationId: null });
const failed = (o, what) => ({ ok: false, message: failureMessage(o, what), code: o.kind === 'http' && isObj(o.data) && str(o.data.code) ? o.data.code : null,
  fieldErrors: o.kind === 'http' && isObj(o.data) && isObj(o.data.fieldErrors) ? o.data.fieldErrors : null, evaluationId: o.kind === 'http' && isObj(o.data) && str(o.data.evaluationId) ? o.data.evaluationId : null });
const boundaryOk = (d) => isObj(d.boundary) && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.liveInference === 'NONE';

/** @param {any} o @param {string} systemId */
export function classifyLlmOverviewOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'LLM & RAG governance');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.configurations) || !d.configurations.every((c) => isConfiguration(c) && c.systemId === systemId) || !boundaryOk(d) || !isObj(d.methods) || !isObj(d.settings)) return bad('LLM & RAG governance');
  return { ok: true, result: d };
}
const SAVE_CHECKS = { configuration: isConfiguration, prompt: isPrompt, source: isSource, document: isDocument, snapshot: isSnapshot, suite: isSuite };
/** Save outcome of configuration / prompt / source / document / snapshot / suite writes. @param {any} o @param {'configuration' | 'prompt' | 'source' | 'document' | 'snapshot' | 'suite'} key */
export function classifyLlmSaveOutcome(o, key) {
  const what = { configuration: 'the configuration', prompt: 'the prompt revision', source: 'the knowledge source', document: 'the knowledge document', snapshot: 'the knowledge snapshot', suite: 'the evaluation suite' }[key];
  if (!o.ok) return failed(o, what);
  const d = o.data;
  if (!isObj(d) || !SAVE_CHECKS[key](d[key]) || typeof d.replayed !== 'boolean' || !boundaryOk(d)) return bad(what);
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyLlmEvaluationSaveOutcome(o) {
  if (!o.ok) return failed(o, 'the evaluation');
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || typeof d.replayed !== 'boolean' || !isObj(d.monitoring) || !boundaryOk(d)) return bad('the evaluation');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} systemId */
export function classifyLlmEvaluationListOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the evaluation history');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.evaluations) || !d.evaluations.every((e) => isEvaluation(e) && e.systemId === systemId) || !isObj(d.page) || !count(d.page.total)) return bad('the evaluation history');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} evaluationId */
export function classifyLlmEvaluationDetailOutcome(o, evaluationId) {
  if (!o.ok) return failed(o, 'the LLM / RAG evaluation');
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || d.evaluation.evaluationId !== evaluationId || !Array.isArray(d.evaluation.executions) || !Array.isArray(d.evaluation.metrics) || !d.evaluation.findings.every((f) => isObj(f.detail))
    || !Array.isArray(d.testCases) || !isObj(d.comparison) || !['COMPARABLE', 'NOT_COMPARABLE', 'NO_REFERENCE'].includes(d.comparison.status) || !isObj(d.lineage) || (d.reference !== null && !isEvaluation(d.reference))) return bad('the LLM / RAG evaluation');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyLlmPromptDetailOutcome(o) {
  if (!o.ok) return failed(o, 'the prompt history');
  const d = o.data;
  if (!isObj(d) || !isPrompt(d.prompt) || !Array.isArray(d.revisions) || !d.revisions.every((r) => isPromptRevision(r) && str(r.content))) return bad('the prompt history');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} systemId */
export function classifyLlmMonitoringOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the monitoring status');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.findings) || !isObj(d.counts) || !count(d.counts.breaches) || !count(d.counts.suspendedBreaches)) return bad('the monitoring status');
  return { ok: true, result: d };
}

// ---- uploads (preview only; the server validates and decides) -----------------------------------------
/** @param {string} text */
function parseJson(text) {
  if (text.length > UPLOAD_MAX_CHARS) return { ok: false, message: `The file is larger than the ${UPLOAD_MAX_CHARS.toLocaleString('en-CA')}-character demonstration limit.` };
  try { return { ok: true, value: JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) }; } catch { return { ok: false, message: 'The file is not valid JSON.' }; }
}
/**
 * Test cases from a JSON file: a list, or an object with a testCases list. Preview: count, keys, categories and the
 * configured checks per case (as declared — the server validates again).
 * @param {string} text
 */
export function parseTestCasesUpload(text) {
  const j = parseJson(text); if (!j.ok) return j;
  const list = Array.isArray(j.value) ? j.value : isObj(j.value) && Array.isArray(j.value.testCases) ? j.value.testCases : null;
  if (!list) return { ok: false, message: 'Expected a JSON list of test cases (or {"testCases": [...]}).' };
  if (!list.length) return { ok: false, message: 'The file contains no test cases.' };
  const rows = list.map((t) => (isObj(t) ? { key: str(t.testCaseKey) ? t.testCaseKey : '?', category: str(t.category) ? t.category : '?', checks: declaredChecks(t) } : { key: '?', category: '?', checks: [] }));
  const keys = rows.map((r) => r.key.toLowerCase());
  return { ok: true, testCases: list, rows, duplicates: [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))] };
}
/** @param {Record<string, any>} t */
function declaredChecks(t) {
  const c = [];
  if (t.expectedAnswer) c.push('ANSWER_QUALITY');
  if (Array.isArray(t.requiredAssertions) && t.requiredAssertions.length) c.push('ASSERTION_COVERAGE');
  if (Array.isArray(t.forbiddenMarkers) && t.forbiddenMarkers.length) c.push('FORBIDDEN_OUTPUT');
  if (Array.isArray(t.refusalMarkers) && t.refusalMarkers.length) c.push('EXPECTED_REFUSAL');
  if (isObj(t.retrieval)) c.push('RETRIEVAL_PRECISION', 'RETRIEVAL_RECALL');
  if (t.citationValidity === true || (Array.isArray(t.expectedCitations) && t.expectedCitations.length)) c.push('CITATION_VALIDITY');
  if (Array.isArray(t.expectedCitations) && t.expectedCitations.length) c.push('CITATION_COVERAGE');
  return c;
}
/**
 * Recorded executions from a JSON file: a list, or {executions: [...]}. Preview: matched / unknown / missing test
 * case keys of the selected suite revision and duplicates.
 * @param {string} text @param {string[]} suiteKeys
 */
export function parseExecutionsUpload(text, suiteKeys) {
  const j = parseJson(text); if (!j.ok) return j;
  const list = Array.isArray(j.value) ? j.value : isObj(j.value) && Array.isArray(j.value.executions) ? j.value.executions : null;
  if (!list) return { ok: false, message: 'Expected a JSON list of recorded executions (or {"executions": [...]}).' };
  if (!list.length) return { ok: false, message: 'The file contains no recorded executions.' };
  const keys = list.map((x) => (isObj(x) && str(x.testCaseKey) ? x.testCaseKey : '?'));
  const set = new Set(keys);
  return { ok: true, executions: list, count: list.length, matched: suiteKeys.filter((k) => set.has(k)), unknown: [...set].filter((k) => !suiteKeys.includes(k)), missing: suiteKeys.filter((k) => !set.has(k)),
    duplicates: [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))], withRetrievals: list.filter((x) => isObj(x) && Array.isArray(x.retrievals) && x.retrievals.length > 0).length };
}
/**
 * Knowledge document chunks from a .json ([{chunkKey, text}] or {chunks: [...]}) or .csv (chunk_key,text) file. JSON
 * is sent as `chunks`, CSV as raw `chunksCsv` text (the server parses it strictly).
 * @param {string} name @param {string} text
 */
export function parseDocumentUpload(name, text) {
  if (/\.csv$/i.test(name)) {
    if (text.length > UPLOAD_MAX_CHARS) return { ok: false, message: 'The file is too large.' };
    const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
    if (!lines.length || lines[0].trim() !== 'chunk_key,text') return { ok: false, message: 'The CSV header must be exactly: chunk_key,text' };
    return { ok: true, format: 'CSV', body: { chunksCsv: text }, chunkCount: lines.length - 1, keys: lines.slice(1).map((l) => l.split(',')[0].trim()) };
  }
  const j = parseJson(text); if (!j.ok) return j;
  const list = Array.isArray(j.value) ? j.value : isObj(j.value) && Array.isArray(j.value.chunks) ? j.value.chunks : null;
  if (!list || !list.length || !list.every((c) => isObj(c) && str(c.chunkKey) && str(c.text))) return { ok: false, message: 'Expected a JSON list of {"chunkKey", "text"} objects (or {"chunks": [...]}).' };
  return { ok: true, format: 'JSON', body: { chunks: list.map((c) => ({ chunkKey: c.chunkKey, text: c.text })) }, chunkCount: list.length, keys: list.map((c) => c.chunkKey) };
}
/** "key=value" lines → generation parameters (numbers / booleans recognised). @param {string} text */
export function parseGenerationConfig(text) {
  /** @type {Record<string, string | number | boolean>} */
  const out = {};
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const i = line.indexOf('=');
    if (i < 1) return { ok: false, message: `“${line.slice(0, 40)}” is not a key=value line.` };
    const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
    out[k] = v === 'true' ? true : v === 'false' ? false : v !== '' && Number.isFinite(Number(v)) ? Number(v) : v;
  }
  return { ok: true, value: Object.keys(out).length ? out : null };
}

/**
 * Line diff of two prompt revisions (longest common subsequence). Text only — rendered as React text nodes.
 * @param {string} before @param {string} after @returns {Array<{ kind: 'same' | 'added' | 'removed', text: string }>}
 */
export function lineDiff(before, after) {
  const a = before.split('\n'), b = after.split('\n');
  if (a.length * b.length > 250_000) return [...a.map((text) => ({ kind: /** @type {const} */ ('removed'), text })), ...b.map((text) => ({ kind: /** @type {const} */ ('added'), text }))];
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  /** @type {Array<{ kind: 'same' | 'added' | 'removed', text: string }>} */
  const out = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ kind: 'same', text: a[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ kind: 'removed', text: a[i] }); i++; }
    else { out.push({ kind: 'added', text: b[j] }); j++; }
  }
  while (i < a.length) out.push({ kind: 'removed', text: a[i++] });
  while (j < b.length) out.push({ kind: 'added', text: b[j++] });
  return out;
}

// ---- presentation -----------------------------------------------------------------------------------
/** @param {number | null | undefined} x */
export const formatValue = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : Number.isInteger(x) ? String(x) : x.toFixed(4));
/** @param {number | null | undefined} x */
export const formatPct = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : (x * 100).toFixed(1) + '%');
/** @param {any} f */
export const thresholdText = (f) => (f.direction === 'ABOVE_MAXIMUM' ? `breach when > ${f.threshold}` : `breach when < ${f.threshold}`);
/** Aggregate metric cards shown on the dashboard (means of EVALUATED values with n; never a composite score). */
export const DASHBOARD_METRICS = Object.freeze(['EXACT_MATCH', 'TOKEN_F1', 'ASSERTION_COVERAGE', 'PRECISION_AT_K', 'RECALL_AT_K', 'CITATION_VALIDITY', 'CITATION_COVERAGE', 'FORBIDDEN_MARKERS_DETECTED', 'REFUSAL_MARKER_PRESENT']);
/** Findings grouped by test case in suite order. @param {any[]} findings */
export function findingsByCase(findings) {
  /** @type {Map<string, any[]>} */
  const m = new Map();
  for (const f of findings) { const xs = m.get(f.testCaseKey) ?? []; xs.push(f); m.set(f.testCaseKey, xs); }
  return [...m.entries()].map(([testCaseKey, fs]) => ({ testCaseKey, findings: fs, outcome: fs.some((f) => f.outcome === 'BREACH') ? 'BREACH' : fs.every((f) => f.outcome === 'NO_BREACH') ? 'NO_BREACH' : 'NOT_EVALUATED' }));
}
