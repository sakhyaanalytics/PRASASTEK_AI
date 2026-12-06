/**
 * QUICKWIN-19 — enterprise LLM & RAG governance (application service).
 *
 * Orchestration only:
 *   1. the system id resolves through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (llmRagGovernanceContract.mjs); scores, outcomes, digests, ids, timestamps, actor,
 *      approval, semantic-metric and fetch fields are refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay) before any work;
 *   4. for an evaluation, the CURRENT configuration revision, the suite revision, the prompt revision and the
 *      knowledge snapshot are read; model version, prompt / model association, snapshot and test-case inputs must
 *      match them (no evaluation against an unrelated rubric, model or knowledge base);
 *   5. the recorded executions are digested (SHA-256, order-independent) and evaluated by the pure domain functions;
 *   6. the store re-checks every revision and cross-reference inside one IMMEDIATE transaction and writes the
 *      recorded evidence, the server-calculated metric results and the findings;
 *   7. after a NEW CURRENT evaluation is stored, the existing QUICKWIN-16 monitoring evaluation runs once so LLM / RAG
 *      alerts are created, kept or cleared by the established engine.
 * No model is invoked, no URL or path is fetched and stored prompt / document / response text is never executed.
 * It never changes a risk decision, mapping, evidence, review, owner, lifecycle stage or authorization.
 */
import {
  LLM_ERROR_CATALOG, LLM_BOUNDARY, METHODS, METRIC_VERSIONS, LLM_LIMITS, CONFIGURATION_ID_PATTERN, PROMPT_ID_PATTERN, DOCUMENT_ID_PATTERN, SNAPSHOT_ID_PATTERN, SUITE_ID_PATTERN, EVALUATION_ID_PATTERN,
  validateCreateConfigurationRequest, validateUpdateConfigurationRequest, validateDefinition, validateCreatePromptRequest, validatePromptRevisionRequest, validateKnowledgeSourceRequest, validateDocumentRequest,
  validateDocumentRevisionRequest, validateSnapshotRequest, validateCreateSuiteRequest, validateSuiteRevisionRequest, validateTestCases, suiteError, rubricCanonical, validateEvaluationRequest, validateExecutions,
  executionsCanonical, validateEvaluationListQuery, generateId, GROUNDING_NOT_EVALUATED, SEMANTIC_NOT_EVALUATED,
} from '../contracts/llmRagGovernanceContract.mjs';
import { normalizeText } from '../contracts/systemRegistrationContract.mjs';
import { evaluateSubmission, compareEvaluations } from '../domain/llmRagEvaluation.mjs';

const E = LLM_ERROR_CATALOG;
const DEFINITION_KEYS = ['applicationName', 'applicationType', 'modelProvider', 'modelName', 'modelVersion', 'purpose', 'generationConfig', 'retrievalConfig'];
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);

/**
 * @typedef {{ code: string, status: number, message: string }} LlmError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 *   onEvaluationRecorded?: () => Record<string, any>,
 * }} deps
 */
export function createLlmRagGovernanceService({ resolveSystem, store, sha256Hex, generateUuid, now, onEvaluationRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string, record: Record<string, any> } | { ok: false, error: LlmError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: no, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: no, error: E.UNAVAILABLE };
    return { ok, id: String(r.record.id), record: r.record };
  };
  /** @type {Record<string, LlmError>} */
  const OUTCOME = { 'not-found': E.NOT_FOUND, 'configuration-not-found': E.CONFIGURATION_NOT_FOUND, 'prompt-not-found': E.PROMPT_NOT_FOUND, 'source-not-found': E.SOURCE_NOT_FOUND, 'document-not-found': E.DOCUMENT_NOT_FOUND,
    'snapshot-not-found': E.SNAPSHOT_NOT_FOUND, 'suite-not-found': E.SUITE_NOT_FOUND, retired: E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY, duplicate: E.DUPLICATE,
    'chunk-conflict': E.CHUNK_CONFLICT, 'type-mismatch': E.APPLICATION_TYPE_MISMATCH, 'reference-conflict': E.REFERENCE_CONFLICT, 'duplicate-evaluation': E.DUPLICATE_EVALUATION, 'no-change': E.NO_CHANGE, invalid: E.INVALID_INPUT };
  /** Store outcome → API failure (carrying field errors / the existing evaluation id when known). @param {Record<string, any>} r */
  const failure = (r) => ({ ok: no, error: r.error ?? OUTCOME[r.outcome] ?? E.WRITE_FAILED, ...(r.fieldErrors ? { fieldErrors: r.fieldErrors } : r.chunkKey ? { fieldErrors: { chunks: `Chunk key “${r.chunkKey}” is already used by another document of this configuration (or twice in the snapshot).` } } : {}),
    ...(r.evaluationId ? { evaluationId: r.evaluationId } : {}) });
  /** @template T @param {() => T} fn @param {LlmError} onError */
  const guarded = (fn, onError) => { try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  /** @param {Record<string, any>} r @param {string} key @param {string} created */
  const saved = (r, key, created) => (r.outcome === created || r.outcome === 'replayed' ? { ok, status: r.outcome === created ? 201 : 200, [key]: r[key], replayed: r.outcome === 'replayed' } : failure(r));
  /** @param {string} t */
  const keyOf = (t) => normalizeText(t, false).toLocaleLowerCase('en');
  const at = () => now().toISOString();
  /** @param {Record<string, any>} rev */
  const definitionOf = (rev) => /** @type {any} */ (Object.fromEntries(DEFINITION_KEYS.map((k) => [k, rev[k] ?? null])));
  /** @param {string} t */
  const sha = (t) => sha256Hex(t);
  /** Server-side chunk ids and digests; document digest = SHA-256 over the ordered (chunk key, chunk digest) pairs. @param {Array<{ chunkKey: string, text: string }>} chunks */
  const chunkRecords = (chunks) => {
    const out = chunks.map((c) => ({ chunkId: generateId.chunk(generateUuid), chunkKey: c.chunkKey, text: c.text, sha256: sha(c.text) }));
    return { chunks: out, contentSha256: sha(JSON.stringify(out.map((c) => [c.chunkKey, c.sha256]))) };
  };

  /**
   * Validate test cases against the configuration's application type and the suite's knowledge snapshot (every
   * chunk reference must exist in it), digest their rubrics and assign test-case revisions.
   * @param {Record<string, unknown>} raw @param {{ applicationType: string, snapshotChunkKeys: Set<string> | null, knowledgeSnapshotId?: string | null, previous?: Map<string, { testCaseRevision: number, rubricSha256: string }>, everSeen?: Map<string, number> }} ctx @param {string | null} snapshotId
   */
  const prepareTestCases = (raw, ctx, snapshotId) => {
    const v = validateTestCases(raw, /** @type {'LLM' | 'RAG'} */ (ctx.applicationType));
    if (v.error) return { outcome: 'invalid-suite', error: suiteError(v), fieldErrors: { testCases: v.error } };
    const cases = /** @type {any[]} */ (v.value);
    if (ctx.snapshotChunkKeys) {
      for (const tc of cases) {
        const refs = [...tc.expectedCitations, ...(tc.retrieval ? [...tc.retrieval.relevantChunkRefs, ...tc.retrieval.nonRelevantChunkRefs] : []), ...tc.adversarialChunkRefs];
        const unknown = refs.filter((r) => !ctx.snapshotChunkKeys?.has(r));
        if (unknown.length) return { outcome: 'invalid-suite', error: E.REFERENCE_CONFLICT, fieldErrors: { testCases: `Test case “${tc.testCaseKey}” references chunk(s) that are not in the suite's knowledge snapshot: ${[...new Set(unknown)].slice(0, 5).join(', ')}.` } };
      }
    }
    return { testCases: cases.map((tc) => {
      const rubricSha256 = sha(rubricCanonical(tc, snapshotId));
      const prev = ctx.previous?.get(tc.testCaseKey);
      const testCaseRevision = prev && prev.rubricSha256 === rubricSha256 ? prev.testCaseRevision : (ctx.everSeen?.get(tc.testCaseKey) ?? 0) + 1;
      return { tc: { ...tc, testCaseRevision }, rubricSha256 };
    }) };
  };

  return {
    boundary: LLM_BOUNDARY, methods: METHODS,

    // ---- configurations ------------------------------------------------------------------------------------
    /** @param {unknown} systemId */
    overview(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmListConfigurations({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, systemId: t.id, configurations: r.value.configurations };
    },
    /** @param {unknown} systemId @param {unknown} body */
    createConfiguration(systemId, body) {
      const v = validateCreateConfigurationRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const def = v.value.definition;
      const r = guarded(() => store.llmCreateConfiguration({ systemId: t.id, submissionKey: v.value.submissionKey, fingerprint: JSON.stringify(['configuration', t.id, def]),
        build: () => ({ configurationId: generateId.configuration(generateUuid), at: at(), definition: def, nameKey: keyOf(def.applicationName) }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'configuration', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} configurationId */
    configurationDetail(systemId, configurationId) {
      if (typeof configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(configurationId)) return { ok: no, error: E.CONFIGURATION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmConfigurationDetail({ systemId: t.id, configurationId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.CONFIGURATION_NOT_FOUND };
      return { ok, systemId: t.id, configuration: r.value.configuration, revisions: r.value.revisions };
    },
    /** @param {unknown} systemId @param {unknown} configurationId @param {unknown} body */
    updateConfiguration(systemId, configurationId, body) {
      if (typeof configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(configurationId)) return { ok: no, error: E.CONFIGURATION_NOT_FOUND };
      const v = validateUpdateConfigurationRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.llmReviseConfiguration({ systemId: t.id, configurationId, expectedRevision, submissionKey, fingerprint: JSON.stringify(['revise', t.id, configurationId, changes, expectedRevision, changeReason]),
        decide: (/** @type {Record<string, any>} */ cur) => {
          const d = validateDefinition({ ...definitionOf(cur), ...changes });
          if (!d.ok) return { outcome: 'invalid', error: d.error, fieldErrors: d.fieldErrors };
          if (JSON.stringify(d.value) === JSON.stringify(definitionOf(cur))) return { outcome: 'no-change' };
          return { definition: d.value, nameKey: keyOf(d.value.applicationName), changeReason, at: at() };
        } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'configuration', 'revised') : r;
    },

    // ---- prompts --------------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    createPrompt(systemId, body) {
      const v = validateCreatePromptRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmCreatePrompt({ systemId: t.id, configurationId: q.configurationId, submissionKey: q.submissionKey, fingerprint: JSON.stringify(['prompt', t.id, q.configurationId, q.name, q.purpose, q.content]),
        build: () => ({ promptTemplateId: generateId.prompt(generateUuid), nameKey: keyOf(q.name), name: q.name, purpose: q.purpose, content: q.content, variables: q.variables, sha256: sha(q.content), at: at() }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'prompt', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} promptTemplateId @param {unknown} body */
    revisePrompt(systemId, promptTemplateId, body) {
      if (typeof promptTemplateId !== 'string' || !PROMPT_ID_PATTERN.test(promptTemplateId)) return { ok: no, error: E.PROMPT_NOT_FOUND };
      const v = validatePromptRevisionRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmRevisePrompt({ systemId: t.id, promptTemplateId, expectedRevision: q.expectedRevision, submissionKey: q.submissionKey,
        fingerprint: JSON.stringify(['prompt-revision', t.id, promptTemplateId, q.expectedRevision, q.content, q.changeDescription]),
        build: (/** @type {Record<string, any>} */ cur) => {
          const digest = sha(q.content);
          if (digest === cur.contentSha256) return { outcome: 'no-change' };
          return { content: q.content, variables: q.variables, sha256: digest, changeDescription: q.changeDescription, at: at() };
        } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'prompt', 'revised') : r;
    },
    /** @param {unknown} systemId @param {unknown} promptTemplateId */
    promptDetail(systemId, promptTemplateId) {
      if (typeof promptTemplateId !== 'string' || !PROMPT_ID_PATTERN.test(promptTemplateId)) return { ok: no, error: E.PROMPT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmPromptDetail({ systemId: t.id, promptTemplateId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.PROMPT_NOT_FOUND };
      return { ok, systemId: t.id, prompt: r.value.prompt, revisions: r.value.revisions };
    },

    // ---- knowledge ------------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    createSource(systemId, body) {
      const v = validateKnowledgeSourceRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmCreateSource({ systemId: t.id, configurationId: q.configurationId, sourceKey: q.sourceKey, submissionKey: q.submissionKey,
        fingerprint: JSON.stringify(['source', t.id, q.configurationId, q.sourceKey, q.title, q.description]),
        build: () => ({ knowledgeSourceId: generateId.source(generateUuid), title: q.title, description: q.description, at: at() }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'source', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} body */
    registerDocument(systemId, body) {
      const v = validateDocumentRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmRegisterDocument({ systemId: t.id, knowledgeSourceId: q.knowledgeSourceId, documentKey: q.documentKey, chunkKeys: q.chunks.map((c) => c.chunkKey), submissionKey: q.submissionKey,
        fingerprint: JSON.stringify(['document', t.id, q.knowledgeSourceId, q.documentKey, q.title, q.chunks]),
        build: () => ({ documentId: generateId.document(generateUuid), title: q.title, format: q.format, ...chunkRecords(q.chunks), at: at() }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'document', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} documentId @param {unknown} body */
    reviseDocument(systemId, documentId, body) {
      if (typeof documentId !== 'string' || !DOCUMENT_ID_PATTERN.test(documentId)) return { ok: no, error: E.DOCUMENT_NOT_FOUND };
      const v = validateDocumentRevisionRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmReviseDocument({ systemId: t.id, documentId, expectedRevision: q.expectedRevision, chunkKeys: q.chunks.map((c) => c.chunkKey), submissionKey: q.submissionKey,
        fingerprint: JSON.stringify(['document-revision', t.id, documentId, q.expectedRevision, q.title, q.chunks, q.changeDescription]),
        build: (/** @type {Record<string, any>} */ cur, /** @type {Array<Record<string, any>>} */ curChunks) => {
          const next = chunkRecords(q.chunks);
          if (cur.title === q.title && next.contentSha256 === cur.contentSha256 && curChunks.length === q.chunks.length) return { outcome: 'no-change' };
          return { title: q.title, format: q.format, ...next, changeDescription: q.changeDescription, at: at() };
        } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'document', 'revised') : r;
    },
    /** @param {unknown} systemId @param {unknown} documentId */
    documentDetail(systemId, documentId) {
      if (typeof documentId !== 'string' || !DOCUMENT_ID_PATTERN.test(documentId)) return { ok: no, error: E.DOCUMENT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmDocumentDetail({ systemId: t.id, documentId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.DOCUMENT_NOT_FOUND };
      return { ok, systemId: t.id, document: r.value.document, source: r.value.source, revisions: r.value.revisions };
    },
    /** @param {unknown} systemId @param {unknown} body */
    createSnapshot(systemId, body) {
      const v = validateSnapshotRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmCreateSnapshot({ systemId: t.id, configurationId: q.configurationId, documents: q.documents, submissionKey: q.submissionKey,
        fingerprint: JSON.stringify(['snapshot', t.id, q.configurationId, q.label, q.documents]),
        // Snapshot digest: SHA-256 over the pinned (document, revision, document digest) triples.
        build: (/** @type {any[]} */ pinned) => ({ snapshotId: generateId.snapshot(generateUuid), label: q.label, sha256: sha(JSON.stringify(pinned.map((p) => [p.documentId, p.revision, p.contentSha256]))), at: at() }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'snapshot', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} snapshotId */
    snapshotDetail(systemId, snapshotId) {
      if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_PATTERN.test(snapshotId)) return { ok: no, error: E.SNAPSHOT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmSnapshotDetail({ systemId: t.id, snapshotId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.SNAPSHOT_NOT_FOUND };
      return { ok, systemId: t.id, snapshot: r.value.snapshot };
    },

    // ---- suites ---------------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    createSuite(systemId, body) {
      const v = validateCreateSuiteRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmCreateSuite({ systemId: t.id, configurationId: q.configurationId, nameKey: keyOf(q.name), knowledgeSnapshotId: q.knowledgeSnapshotId, submissionKey: q.submissionKey,
        fingerprint: JSON.stringify(['suite', t.id, q.configurationId, q.name, q.knowledgeSnapshotId, q.minimumCaseCoverage, /** @type {any} */ (q.rawTestCases).testCases]),
        build: (/** @type {any} */ ctx) => {
          const p = prepareTestCases(q.rawTestCases, ctx, q.knowledgeSnapshotId);
          if ('outcome' in p) return p;
          return { suiteId: generateId.suite(generateUuid), name: q.name, minimumCaseCoverage: q.minimumCaseCoverage, testCases: p.testCases, at: at() };
        } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'suite', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} suiteId @param {unknown} body */
    reviseSuite(systemId, suiteId, body) {
      if (typeof suiteId !== 'string' || !SUITE_ID_PATTERN.test(suiteId)) return { ok: no, error: E.SUITE_NOT_FOUND };
      const v = validateSuiteRevisionRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const r = guarded(() => store.llmReviseSuite({ systemId: t.id, suiteId, expectedRevision: q.expectedRevision, knowledgeSnapshotId: q.knowledgeSnapshotId, submissionKey: q.submissionKey,
        fingerprint: JSON.stringify(['suite-revision', t.id, suiteId, q.expectedRevision, q.knowledgeSnapshotId ?? null, q.minimumCaseCoverage, q.changeReason, /** @type {any} */ (q.rawTestCases).testCases]),
        build: (/** @type {any} */ ctx) => {
          const p = prepareTestCases(q.rawTestCases, ctx, ctx.knowledgeSnapshotId);
          if ('outcome' in p) return p;
          const unchanged = p.testCases.length === ctx.previous.size && p.testCases.every((/** @type {any} */ x) => ctx.previous.get(x.tc.testCaseKey)?.rubricSha256 === x.rubricSha256);
          return unchanged && ctx.knowledgeSnapshotId === ctx.currentSnapshotId && q.minimumCaseCoverage === ctx.currentMinimumCaseCoverage ? { outcome: 'no-change' } : { minimumCaseCoverage: q.minimumCaseCoverage, changeReason: q.changeReason, testCases: p.testCases, at: at() };
        } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'suite', 'revised') : r;
    },
    /** @param {unknown} systemId @param {unknown} suiteId */
    suiteDetail(systemId, suiteId) {
      if (typeof suiteId !== 'string' || !SUITE_ID_PATTERN.test(suiteId)) return { ok: no, error: E.SUITE_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmSuiteDetail({ systemId: t.id, suiteId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.SUITE_NOT_FOUND };
      return { ok, systemId: t.id, suite: r.value.suite, revisions: r.value.revisions };
    },

    // ---- evaluations ----------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    submitEvaluation(systemId, body) {
      const v = validateEvaluationRequest(body, now()); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const fingerprint = JSON.stringify(['evaluation', t.id, q.configurationId, q.expectedConfigurationRevision, q.suiteId, q.suiteRevision, q.promptTemplateId, q.promptRevision, q.knowledgeSnapshotId, q.modelVersion, q.role,
        q.windowStart, q.windowEnd, q.sourceName, q.provenance, sha(JSON.stringify(q.rawExecutions))]);
      const replay = guarded(() => store.llmReplay({ submissionKey: q.submissionKey, fingerprint, systemId: t.id, kind: 'EVALUATION_RECORDED' }), E.UNAVAILABLE); if (!replay.ok) return replay;
      if (replay.value?.outcome === 'submission-conflict') return { ok: no, error: E.SUBMISSION_CONFLICT };
      const notTriggered = { triggered: false, reason: 'Replayed submission: nothing new was evaluated.' };
      if (replay.value?.outcome === 'replayed') {
        const d = guarded(() => store.llmEvaluationDetail({ systemId: t.id, evaluationId: replay.value.recordId }), E.UNAVAILABLE); if (!d.ok) return d;
        if (!d.value.found) return { ok: no, error: E.WRITE_FAILED };
        return { ok, status: 200, evaluation: d.value.evaluation, replayed: true, monitoring: notTriggered };
      }
      const c = guarded(() => store.llmEvaluationContext({ systemId: t.id, configurationId: q.configurationId, suiteId: q.suiteId, suiteRevision: q.suiteRevision, promptTemplateId: q.promptTemplateId, promptRevision: q.promptRevision }), E.UNAVAILABLE);
      if (!c.ok) return c;
      const ctx = c.value;
      if (ctx.found !== true) return { ok: no, error: { configuration: E.CONFIGURATION_NOT_FOUND, suite: E.SUITE_NOT_FOUND, prompt: E.PROMPT_NOT_FOUND, conflict: E.REFERENCE_CONFLICT }[/** @type {'suite'} */ (ctx.found)] ?? E.UNAVAILABLE };
      const rev = ctx.revision, suite = ctx.suite, prompt = ctx.prompt;
      if (t.record.lifecycleStage === 'RETIRED') return { ok: no, error: E.RETIRED };
      if (ctx.currentRevision !== q.expectedConfigurationRevision) return { ok: no, error: E.STALE_REVISION };
      if (q.modelVersion !== rev.modelVersion) return { ok: no, error: E.MODEL_VERSION_MISMATCH, fieldErrors: { modelVersion: `The configuration evaluates model version ${rev.modelVersion}.` } };
      if (prompt.modelVersion !== rev.modelVersion) return { ok: no, error: E.MODEL_VERSION_MISMATCH, fieldErrors: { promptRevision: `Prompt revision ${prompt.revision} was registered for model version ${prompt.modelVersion}; register a prompt revision for ${rev.modelVersion} first.` } };
      if (q.knowledgeSnapshotId !== suite.knowledgeSnapshotId) {
        if (rev.applicationType === 'RAG' && q.knowledgeSnapshotId === null) return { ok: no, error: E.INVALID_INPUT, fieldErrors: { knowledgeSnapshotId: `Name the knowledge snapshot of the suite revision (${suite.knowledgeSnapshotId}).` } };
        return { ok: no, error: rev.applicationType === 'LLM' ? E.APPLICATION_TYPE_MISMATCH : E.REFERENCE_CONFLICT, fieldErrors: { knowledgeSnapshotId: 'The knowledge snapshot must be the snapshot of the evaluated suite revision.' } };
      }
      const ex = validateExecutions(q.rawExecutions, /** @type {'LLM' | 'RAG'} */ (rev.applicationType), rev.modelVersion); if (!ex.ok) return ex;
      const executions = ex.value;
      const testCases = /** @type {any[]} */ (suite.testCases);
      const byKey = new Map(testCases.map((tc) => [tc.testCaseKey, tc]));
      const unknown = executions.filter((x) => !byKey.has(x.testCaseKey)).map((x) => x.testCaseKey);
      if (unknown.length) return { ok: no, error: E.INVALID_EXECUTIONS, fieldErrors: { executions: `Unknown test case key(s) for suite ${q.suiteId} revision ${q.suiteRevision}: ${unknown.slice(0, 5).join(', ')}.` } };
      const mismatch = executions.filter((x) => normalizeText(x.input, true) !== normalizeText(byKey.get(x.testCaseKey).input, true)).map((x) => x.testCaseKey);
      if (mismatch.length) return { ok: no, error: E.INVALID_EXECUTIONS, fieldErrors: { executions: `The recorded input differs from the test case input for: ${mismatch.slice(0, 5).join(', ')} (a recorded execution must be an execution of the test case).` } };
      const registered = new Set(/** @type {Map<string, any>} */ (ctx.snapshotIndex).keys());
      const result = evaluateSubmission({ suiteId: q.suiteId, testCases, executions, registeredChunkRefs: registered, rag: rev.applicationType === 'RAG', minimumCaseCoverage: suite.minimumCaseCoverage });
      if (q.role === 'REFERENCE' && result.coverageStatus !== 'COMPLETE') return { ok: no, error: E.INSUFFICIENT_REFERENCE, fieldErrors: { executions: `${result.counts.executed} of ${result.counts.testCases} test cases have a recorded execution.` } };
      const canonical = executionsCanonical(executions);
      const sourceSha256 = sha(canonical);
      const summary = { counts: result.counts, findingCounts: result.findingCounts, byCheck: result.byCheck, aggregates: result.aggregates, caseOutcomes: result.caseOutcomes,
        semanticGrounding: GROUNDING_NOT_EVALUATED, semanticCorrectness: SEMANTIC_NOT_EVALUATED, suppliedMetadata: 'Latency and token counts are user-supplied and unverified.',
        testCaseOutcomes: result.cases.map((x) => ({ testCaseKey: x.testCaseKey, testCaseRevision: x.testCaseRevision, category: x.category, status: x.status })) };
      const r = guarded(() => store.llmRecordEvaluation({ systemId: t.id, configurationId: q.configurationId, expectedRevision: q.expectedConfigurationRevision, suiteId: q.suiteId, suiteRevision: q.suiteRevision,
        promptTemplateId: q.promptTemplateId, promptRevision: q.promptRevision, knowledgeSnapshotId: suite.knowledgeSnapshotId, role: q.role, expectedReferenceId: ctx.activeReferenceEvaluationId,
        sourceSha256, windowStart: q.windowStart, windowEnd: q.windowEnd, submissionKey: q.submissionKey, fingerprint,
        build: () => ({ evaluationId: generateId.evaluation(generateUuid), windowId: generateId.window(generateUuid), at: at(), sourceName: q.sourceName, provenance: q.provenance, sourceBytes: Buffer.byteLength(canonical, 'utf8'),
          executions: executions.map((x) => ({ ...x, responseSha256: sha(x.response) })), cases: result.cases, coverageStatus: result.coverageStatus, overallStatus: result.overallStatus, summary, metricVersions: { ...METRIC_VERSIONS } }) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'replayed') return { ok, status: 200, evaluation: r.value.evaluation, replayed: true, monitoring: notTriggered };
      if (r.value.outcome !== 'created') return failure(r.value);
      /** @type {Record<string, any>} */
      let monitoring;
      if (q.role === 'REFERENCE') monitoring = { triggered: false, reason: 'Reference evaluations are recorded for comparison only; governance alerts are derived from CURRENT evaluations.' };
      else { try { monitoring = onEvaluationRecorded ? onEvaluationRecorded() : { triggered: false, reason: 'Governance monitoring is not attached.' }; } catch { monitoring = { triggered: false, reason: 'Governance monitoring evaluation could not be started; alerts update at the next evaluation.' }; } }
      return { ok, status: 201, evaluation: r.value.evaluation, replayed: false, monitoring };
    },
    /** @param {unknown} systemId @param {URLSearchParams} params */
    listEvaluations(systemId, params) {
      const q = validateEvaluationListQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmListEvaluations({ systemId: t.id, configurationId: q.configurationId, limit: q.limit }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, systemId: t.id, evaluations: r.value.evaluations, total: r.value.total, limit: q.limit };
    },
    /** Evaluation detail with the reference comparison and the full provenance chain. @param {unknown} systemId @param {unknown} evaluationId */
    evaluationDetail(systemId, evaluationId) {
      if (typeof evaluationId !== 'string' || !EVALUATION_ID_PATTERN.test(evaluationId)) return { ok: no, error: E.EVALUATION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmEvaluationDetail({ systemId: t.id, evaluationId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.EVALUATION_NOT_FOUND };
      const { evaluation: ev, reference, configurationRevision, suite, prompt, snapshot, chunkIndex } = r.value;
      /** @param {string} ref */
      const chunk = (ref) => { const c = chunkIndex[ref]; return c ? { registered: true, ...c } : { registered: false, chunkKey: ref }; };
      const tcs = new Map((suite?.testCases ?? []).map((/** @type {any} */ tc) => [tc.testCaseKey, tc]));
      const executions = ev.executions.map((/** @type {any} */ x) => ({ ...x, retrievals: x.retrievals.map((/** @type {any} */ y) => ({ ...y, provenance: chunk(y.chunkRef) })), citations: x.citations.map((/** @type {string} */ c) => ({ chunkRef: c, provenance: chunk(c) })) }));
      const lineage = {
        chain: 'Evaluation → Test case → Recorded execution → Retrieval snapshot → Chunk → Document → Document revision',
        aiSystemId: ev.systemId,
        configuration: { configurationId: ev.configurationId, revision: ev.configurationRevision, applicationType: ev.applicationType, modelProvider: ev.modelProvider, modelName: ev.modelName, modelVersion: ev.modelVersion, providerIsDescriptiveOnly: true },
        prompt: prompt ? { promptTemplateId: prompt.promptTemplateId, revision: prompt.revision, contentSha256: prompt.contentSha256, modelVersion: prompt.modelVersion, approvalState: prompt.approvalState } : null,
        suite: suite ? { suiteId: suite.suiteId, revision: suite.revision, minimumCaseCoverage: suite.minimumCaseCoverage, knowledgeSnapshotId: suite.knowledgeSnapshotId } : null,
        snapshot: snapshot ? { snapshotId: snapshot.snapshotId, label: snapshot.label, snapshotSha256: snapshot.snapshotSha256, documents: snapshot.documents.map((/** @type {any} */ d) => ({ documentId: d.documentId, documentKey: d.documentKey, documentRevision: d.documentRevision, contentSha256: d.contentSha256, sourceKey: d.sourceKey, chunkCount: d.chunks.length })) } : null,
        recordedEvidence: { sourceName: ev.sourceName, sourceSha256: ev.sourceSha256, provenance: ev.provenance, window: [ev.windowStart, ev.windowEnd], generatedBy: 'Supplied by the user — not generated by PRASASTEK AI.' },
      };
      return { ok, systemId: t.id, evaluation: { ...ev, executions }, testCases: [...tcs.values()], reference, comparison: compareEvaluations(ev, reference ? { ...reference } : null), configurationRevision, prompt, lineage };
    },
    /** Latest valid monitored findings per check (the same data the alert rules read). @param {unknown} systemId */
    monitoringStatus(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.llmMonitoringStatus({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      const results = /** @type {any[]} */ (r.value.results);
      return { ok, systemId: t.id, findings: results.map((f) => ({ configurationId: f.configurationId, checkKey: f.checkKey, checkType: f.checkType, testCaseKey: f.testCaseKey, testCaseRevision: f.testCaseRevision,
        outcome: f.outcome, value: f.value, threshold: f.threshold, evaluationId: f.evaluationId, evaluatedAt: f.evaluatedAt, checkCurrentlyConfigured: f.checkCurrentlyConfigured })),
        counts: { checks: results.length, breaches: results.filter((f) => f.outcome === 'BREACH').length, suspendedBreaches: results.filter((f) => f.outcome === 'BREACH' && !f.checkCurrentlyConfigured).length } };
    },
  };
}
export { LLM_LIMITS };
