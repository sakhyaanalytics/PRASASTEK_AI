/**
 * QUICKWIN-20 — enterprise agentic runtime governance (application service).
 *
 * Orchestration only:
 *   1. the system id resolves through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (agentRuntimeContract.mjs); scores, outcomes, run states, ids, digests, server
 *      timestamps, verified actors / approvals, executable operations, fetch instructions and credentials are refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay) before any work;
 *   4. instruction / policy / event / event-set / effective-configuration digests are calculated here (SHA-256);
 *   5. the store re-checks every revision and cross-reference inside one IMMEDIATE transaction; a run pins the catalog
 *      revision and its evaluation resolves the configuration AS OF that revision;
 *   6. the pure domain (agentRuntimeEvaluation.mjs) evaluates the recorded trace; the evaluation and its findings are
 *      stored immutably and the run is sealed;
 *   7. after a NEW CURRENT evaluation is stored, the existing QUICKWIN-16 monitoring evaluation runs once so agentic
 *      alerts are created, kept or cleared by the established engine.
 * No agent, tool, script or URL is executed or fetched, and nothing here changes a risk decision, mapping, evidence,
 * review, owner, lifecycle stage or authorization. Nothing is blocked at runtime — WOULD_BLOCK is retrospective.
 */
import {
  AGENT_ERROR_CATALOG, AGENT_BOUNDARY, METHODS, AGENT_LIMITS, AGENT_ID_PATTERN, TOOL_ID_PATTERN, POLICY_ID_PATTERN, RUN_ID_PATTERN, EVENT_ID_PATTERN, EVALUATION_ID_PATTERN, REVISABLE_FIELDS,
  validateCreateAgentRequest, validateAgentDefinition, validateCreateToolRequest, validateToolDefinition, validateCreatePolicyRequest, validatePolicyDefinition, validateRevisionRequest,
  validateCreateRunRequest, validateAppendEventsRequest, validateEvaluateRequest, validateRunListQuery, eventCanonical, generateId, CALCULATION_VERSION, RETROSPECTIVE_LABEL,
} from '../contracts/agentRuntimeContract.mjs';
import { normalizeText } from '../contracts/systemRegistrationContract.mjs';
import { evaluateRun, compareEvaluations } from '../domain/agentRuntimeEvaluation.mjs';

const E = AGENT_ERROR_CATALOG;
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);

/**
 * @typedef {{ code: string, status: number, message: string }} AgentError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 *   onEvaluationRecorded?: () => Record<string, any>,
 * }} deps
 */
export function createAgentRuntimeGovernanceService({ resolveSystem, store, sha256Hex, generateUuid, now, onEvaluationRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string, record: Record<string, any> } | { ok: false, error: AgentError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: no, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: no, error: E.UNAVAILABLE };
    return { ok, id: String(r.record.id), record: r.record };
  };
  /** @type {Record<string, AgentError>} */
  const OUTCOME = { 'not-found': E.NOT_FOUND, retired: E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY, duplicate: E.DUPLICATE, 'no-change': E.NO_CHANGE,
    'reference-conflict': E.REFERENCE_CONFLICT, 'llm-not-found': E.LLM_CONFIGURATION_NOT_FOUND, 'agent-not-found': E.AGENT_NOT_FOUND, 'tool-not-found': E.TOOL_NOT_FOUND, 'policy-not-found': E.POLICY_NOT_FOUND,
    'agent-reference': E.REFERENCE_CONFLICT, 'no-policy': E.POLICY_NOT_CONFIGURED, 'duplicate-run': E.DUPLICATE_RUN, 'conflicting-duplicate': E.CONFLICTING_DUPLICATE_EVENT, sealed: E.RUN_SEALED,
    'run-not-found': E.RUN_NOT_FOUND, 'no-events': E.NO_EVENTS, invalid: E.INVALID_INPUT };
  /** @param {Record<string, any>} r */
  const failure = (r) => ({ ok: no, error: r.error ?? OUTCOME[r.outcome] ?? E.WRITE_FAILED, ...(r.fieldErrors ? { fieldErrors: r.fieldErrors } : {}),
    ...(r.sourceEventId ? { fieldErrors: { events: `Event “${r.sourceEventId}” was already recorded with different content (conflicting duplicate).` } } : {}), ...(r.runId ? { runId: r.runId } : {}) });
  /** @template T @param {() => T} fn @param {AgentError} onError */
  const guarded = (fn, onError) => { try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  /** @param {Record<string, any>} r @param {string} key @param {string} created */
  const saved = (r, key, created) => (r.outcome === created || r.outcome === 'replayed' ? { ok, status: r.outcome === created ? 201 : 200, [key]: r[key], replayed: r.outcome === 'replayed', ...(r.ingest ? { ingest: r.ingest } : {}) } : failure(r));
  const keyOf = (/** @type {string} */ t) => normalizeText(t, false).toLocaleLowerCase('en');
  const at = () => now().toISOString();
  const sha = (/** @type {string} */ t) => sha256Hex(t);
  const pick = (/** @type {Record<string, any>} */ obj, /** @type {readonly string[]} */ keys) => Object.fromEntries(keys.map((k) => [k, obj[k] ?? null]));
  const sameJson = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
  /** Server-side batch preparation: event ids, canonical digests, excerpt digests. @param {{ events: Array<{ event: Record<string, any> }>, duplicatesInBatch: number }} batch */
  const prepareBatch = (batch) => {
    const events = batch.events.map((x) => ({ event: x.event, eventId: generateId.event(generateUuid), sha256: sha(eventCanonical(x.event)), excerptSha256: x.event.outputExcerpt ? sha(x.event.outputExcerpt) : null }));
    return { batchId: generateId.batch(generateUuid), at: at(), events, duplicatesInBatch: batch.duplicatesInBatch, submittedCount: events.length + batch.duplicatesInBatch, batchSha256: sha(JSON.stringify(events.map((e) => e.sha256))) };
  };
  /** Effective configuration digest: agents, tools and policy revision AS OF the pinned catalog revision. @param {Record<string, any>} resolved */
  const effectiveDigest = (resolved) => sha(JSON.stringify({
    calculationVersion: CALCULATION_VERSION, rootAgentId: resolved.root.agentId,
    agents: [...resolved.agents].sort((a, b) => (a.agentKey < b.agentKey ? -1 : 1)).map((a) => [a.agentId, a.agentKey, a.revision, a.allowedToolKeys, a.operatingScope, a.instructionsSha256, a.configurationStatus]),
    tools: [...resolved.tools].sort((a, b) => (a.toolKey < b.toolKey ? -1 : 1)).map((t) => [t.toolId, t.toolKey, t.revision, t.category, t.accessClass, t.capabilities, t.toolStatus]),
    policy: [resolved.policy.policyId, resolved.policy.revision, resolved.policy.definitionSha256],
  }));
  /** Domain view of the resolved configuration (withdrawn tools are not declared). @param {Record<string, any>} resolved */
  const domainConfig = (resolved) => {
    const p = resolved.policy;
    return {
      agents: new Map(resolved.agents.map((/** @type {any} */ a) => [a.agentKey, { agentId: a.agentId, agentKey: a.agentKey, revision: a.revision, allowedToolKeys: a.allowedToolKeys, operatingScope: a.operatingScope }])),
      tools: new Map(resolved.tools.filter((/** @type {any} */ t) => t.toolStatus !== 'WITHDRAWN_RECORDED').map((/** @type {any} */ t) => [t.toolKey, { toolId: t.toolId, toolKey: t.toolKey, revision: t.revision, category: t.category, accessClass: t.accessClass, capabilities: t.capabilities }])),
      policy: { policyId: p.policyId, revision: p.revision, toolAllowlist: p.toolAllowlist, toolDenylist: p.toolDenylist, conflictResolution: p.conflictResolution, permittedAccessClasses: p.permittedAccessClasses,
        delegation: { allowed: p.delegation.allowed, allowCycles: p.delegation.allowCycles, permissions: p.delegationPermissions.filter((/** @type {any} */ x) => x.fromAgentKey && x.toAgentKey).map((/** @type {any} */ x) => ({ fromAgentKey: x.fromAgentKey, toAgentKey: x.toAgentKey, scope: x.scope, toolKeys: x.toolKeys })) },
        approvalRequirements: p.approvalRequirements, limits: p.limits, forbiddenOutputMarkers: p.forbiddenOutputMarkers, alertOnIncompleteTrace: p.alertOnIncompleteTrace },
    };
  };
  /** @param {Record<string, any>} e */
  const domainEvent = (e) => ({ eventId: e.eventId, sourceEventId: e.sourceEventId, sequence: e.sequence, eventType: e.eventType, agentKey: e.agentKey, reportedAt: e.reportedAt, parentSourceEventId: e.parentSourceEventId,
    tool: e.tool ? { toolKey: e.tool.toolKey, action: e.tool.action } : null, delegation: e.delegation ? { toAgentKey: e.delegation.toAgentKey, scope: e.delegation.scope, toolKeys: e.delegation.toolKeys, targetSystemId: e.delegation.targetSystemId ?? null } : null,
    approval: e.approval ? { forSourceEventId: e.approval.forSourceEventId, decision: e.approval.decision ?? null, claimedReviewer: e.approval.claimedReviewer ?? null, approvalSource: e.approval.approvalSource ?? null } : null,
    outcome: e.recordedOutcome, outputExcerpt: e.outputExcerpt, usage: e.usage });
  /** @param {string} kind @param {RegExp} pattern @param {unknown} id */
  const validId = (kind, pattern, id) => typeof id === 'string' && pattern.test(id);
  const monitor = () => (onEvaluationRecorded ? onEvaluationRecorded() : { triggered: false, reason: 'Monitoring is not attached.' });
  /** Decorate an evaluation for display: WOULD_BLOCK is labelled as a retrospective outcome. @param {Record<string, any>} ev */
  const decorate = (ev) => ({ ...ev, findings: ev.findings.map((/** @type {any} */ f) => ({ ...f, retrospectiveOutcome: f.wouldBlock ? RETROSPECTIVE_LABEL : null })) });

  /**
   * Shared revise flow (agent / tool / policy): merge changes, validate, refuse no-op.
   * @param {Record<string, any>} cur @param {Record<string, unknown>} changes @param {readonly string[]} fields @param {(b: Record<string, unknown>) => any} validate
   */
  const merged = (cur, changes, fields, validate) => {
    const v = validate({ ...pick(cur, fields), ...changes });
    if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
    if (sameJson(pick(cur, fields), v.value)) return { outcome: 'no-change' };
    return { value: v.value };
  };

  return {
    boundary: AGENT_BOUNDARY, methods: METHODS,

    // ---- overview / reads ---------------------------------------------------------------------------------
    /** @param {unknown} systemId */
    overview(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtOverview({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, systemId: t.id, ...r.value };
    },
    /** @param {unknown} systemId @param {unknown} agentId */
    agentDetail(systemId, agentId) {
      if (!validId('agent', AGENT_ID_PATTERN, agentId)) return { ok: no, error: E.AGENT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtAgentDetail({ systemId: t.id, agentId }), E.UNAVAILABLE); if (!r.ok) return r;
      return r.value.found ? { ok, systemId: t.id, agent: r.value.agent, revisions: r.value.revisions } : { ok: no, error: E.AGENT_NOT_FOUND };
    },
    /** @param {unknown} systemId @param {unknown} toolId */
    toolDetail(systemId, toolId) {
      if (!validId('tool', TOOL_ID_PATTERN, toolId)) return { ok: no, error: E.TOOL_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtToolDetail({ systemId: t.id, toolId }), E.UNAVAILABLE); if (!r.ok) return r;
      return r.value.found ? { ok, systemId: t.id, tool: r.value.tool, revisions: r.value.revisions } : { ok: no, error: E.TOOL_NOT_FOUND };
    },
    /** @param {unknown} systemId @param {unknown} policyId */
    policyDetail(systemId, policyId) {
      if (!validId('policy', POLICY_ID_PATTERN, policyId)) return { ok: no, error: E.POLICY_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtPolicyDetail({ systemId: t.id, policyId }), E.UNAVAILABLE); if (!r.ok) return r;
      return r.value.found ? { ok, systemId: t.id, policy: r.value.policy, revisions: r.value.revisions } : { ok: no, error: E.POLICY_NOT_FOUND };
    },

    // ---- agents -----------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    createAgent(systemId, body) {
      const v = validateCreateAgentRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const d = v.value.definition;
      const r = guarded(() => store.agtCreateAgent({ systemId: t.id, submissionKey: v.value.submissionKey, fingerprint: JSON.stringify(['agent', t.id, v.value.agentKey, d]), agentKey: v.value.agentKey, nameKey: keyOf(d.name), definition: d,
        build: () => ({ agentId: generateId.agent(generateUuid), at: at(), instructionsSha256: sha(d.instructions) }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'agent', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} agentId @param {unknown} body */
    reviseAgent(systemId, agentId, body) {
      if (!validId('agent', AGENT_ID_PATTERN, agentId)) return { ok: no, error: E.AGENT_NOT_FOUND };
      const v = validateRevisionRequest(body, REVISABLE_FIELDS.agent); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.agtReviseAgent({ systemId: t.id, agentId, expectedRevision, submissionKey, fingerprint: JSON.stringify(['revise-agent', t.id, agentId, changes, expectedRevision, changeReason]),
        decide: (/** @type {Record<string, any>} */ cur) => {
          const m = merged(cur, changes, REVISABLE_FIELDS.agent, validateAgentDefinition); if (!m.value) return m;
          return { definition: m.value, nameKey: keyOf(m.value.name), instructionsSha256: sha(m.value.instructions), changeReason, at: at() };
        } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'agent', 'revised') : r;
    },

    // ---- tools ------------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    createTool(systemId, body) {
      const v = validateCreateToolRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const d = v.value.definition;
      const r = guarded(() => store.agtCreateTool({ systemId: t.id, submissionKey: v.value.submissionKey, fingerprint: JSON.stringify(['tool', t.id, v.value.toolKey, d]), toolKey: v.value.toolKey, definition: d,
        build: () => ({ toolId: generateId.tool(generateUuid), at: at() }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'tool', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} toolId @param {unknown} body */
    reviseTool(systemId, toolId, body) {
      if (!validId('tool', TOOL_ID_PATTERN, toolId)) return { ok: no, error: E.TOOL_NOT_FOUND };
      const v = validateRevisionRequest(body, REVISABLE_FIELDS.tool); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.agtReviseTool({ systemId: t.id, toolId, expectedRevision, submissionKey, fingerprint: JSON.stringify(['revise-tool', t.id, toolId, changes, expectedRevision, changeReason]),
        decide: (/** @type {Record<string, any>} */ cur) => { const m = merged(cur, changes, REVISABLE_FIELDS.tool, validateToolDefinition); if (!m.value) return m; return { definition: m.value, changeReason, at: at() }; } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'tool', 'revised') : r;
    },

    // ---- policies ---------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    createPolicy(systemId, body) {
      const v = validateCreatePolicyRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const d = v.value.definition;
      const r = guarded(() => store.agtCreatePolicy({ systemId: t.id, submissionKey: v.value.submissionKey, fingerprint: JSON.stringify(['policy', t.id, d]), nameKey: keyOf(d.name), definition: d,
        build: () => ({ policyId: generateId.policy(generateUuid), at: at(), definitionSha256: sha(JSON.stringify(d)) }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'policy', 'created') : r;
    },
    /** A new policy revision (tool rules, delegation permissions, approval requirements, limits, markers). Earlier revisions and results are kept. @param {unknown} systemId @param {unknown} policyId @param {unknown} body */
    revisePolicy(systemId, policyId, body) {
      if (!validId('policy', POLICY_ID_PATTERN, policyId)) return { ok: no, error: E.POLICY_NOT_FOUND };
      const v = validateRevisionRequest(body, REVISABLE_FIELDS.policy); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.agtRevisePolicy({ systemId: t.id, policyId, expectedRevision, submissionKey, fingerprint: JSON.stringify(['revise-policy', t.id, policyId, changes, expectedRevision, changeReason]),
        decide: (/** @type {Record<string, any>} */ cur) => {
          const m = merged(cur, changes, REVISABLE_FIELDS.policy, validatePolicyDefinition); if (!m.value) return m;
          return { definition: m.value, nameKey: keyOf(m.value.name), definitionSha256: sha(JSON.stringify(m.value)), changeReason, at: at() };
        } }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'policy', 'revised') : r;
    },

    // ---- runs and events --------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    createRun(systemId, body) {
      const t0 = resolve(systemId); if (!t0.ok) return t0;
      const v = validateCreateRunRequest(body, now(), t0.id); if (!v.ok) return v;
      const x = v.value;
      const batch = x.batch ? prepareBatch(x.batch) : null;
      const r = guarded(() => store.agtCreateRun({ systemId: t0.id, agentId: x.agentId, sourceRunId: x.sourceRunId, role: x.role, expectedCatalogRevision: x.expectedCatalogRevision, submissionKey: x.submissionKey,
        fingerprint: JSON.stringify(['run', t0.id, x.agentId, x.sourceRunId, x.role, x.sourceName, x.provenance, x.expectedCatalogRevision ?? null, batch ? batch.events.map((e) => e.sha256) : null]),
        build: (/** @type {Record<string, any>} */ resolved) => ({ runId: generateId.run(generateUuid), at: at(), effectiveConfigSha256: effectiveDigest(resolved), sourceName: x.sourceName, provenance: x.provenance, batch }) }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'run', 'created') : r;
    },
    /** @param {unknown} systemId @param {unknown} runId @param {unknown} body */
    appendEvents(systemId, runId, body) {
      if (!validId('run', RUN_ID_PATTERN, runId)) return { ok: no, error: E.RUN_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const src = guarded(() => store.agtRunSource({ systemId: t.id, runId }), E.UNAVAILABLE); if (!src.ok) return src;
      if (!src.value.found) return { ok: no, error: E.RUN_NOT_FOUND };
      if (src.value.sealed) return { ok: no, error: E.RUN_SEALED };
      const v = validateAppendEventsRequest(body, now(), t.id, src.value.sourceRunId); if (!v.ok) return v;
      const batch = prepareBatch(v.value.batch);
      const r = guarded(() => store.agtAppendEvents({ systemId: t.id, runId, submissionKey: v.value.submissionKey, fingerprint: JSON.stringify(['events', t.id, runId, batch.events.map((e) => e.sha256)]), batch }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'run', 'appended') : r;
    },
    /** Evaluate a recorded run once (idempotent; seals the run). @param {unknown} systemId @param {unknown} runId @param {unknown} body */
    evaluateRun(systemId, runId, body) {
      if (!validId('run', RUN_ID_PATTERN, runId)) return { ok: no, error: E.RUN_NOT_FOUND };
      const v = validateEvaluateRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtEvaluateRun({ systemId: t.id, runId, submissionKey: v.value.submissionKey, fingerprint: JSON.stringify(['evaluate', t.id, runId]),
        evaluate: (/** @type {{ run: Record<string, any>, events: Array<Record<string, any>>, resolved: Record<string, any> }} */ c) => {
          const cfg = domainConfig(c.resolved);
          const result = evaluateRun({ rootAgentKey: c.resolved.root.agentKey, systemId: t.id, events: c.events.map(domainEvent), config: /** @type {any} */ (cfg) });
          const summary = { byCategory: result.byCategory, traceIssues: result.traceIssues, delegations: result.delegations, durationSeconds: result.durationSeconds, durationBasis: result.durationBasis,
            reportedUsage: result.reportedUsage, orderedEventIds: result.orderedEventIds, wouldBlockCount: result.wouldBlockCount, recordedOutcomeClaim: 'UNVERIFIED_SOURCE_CLAIM', enforcement: 'NONE — retrospective evaluation only' };
          return { evaluationId: generateId.evaluation(generateUuid), at: at(), eventsSha256: sha(JSON.stringify(c.events.map((e) => [e.sourceEventId, e.eventSha256]))), result, summary, alertable: cfg.policy.alertOnIncompleteTrace };
        } }), E.WRITE_FAILED);
      if (!r.ok) return r;
      const o = r.value;
      if (o.outcome === 'already-evaluated') return { ok, status: 200, evaluation: decorate(o.evaluation), replayed: true, monitoring: { triggered: false, reason: 'The run was already evaluated; the stored evaluation is returned unchanged.' } };
      const s = saved(o, 'evaluation', 'created'); if (!s.ok) return s;
      const fresh = o.outcome === 'created';
      const monitoring = fresh && o.evaluation.role === 'CURRENT' ? monitor() : { triggered: false, reason: fresh ? 'Reference runs are recorded for comparison only and are not monitored.' : 'Replayed request; no new evaluation.' };
      return { ...s, evaluation: decorate(/** @type {any} */ (s).evaluation), monitoring };
    },
    /** @param {unknown} systemId @param {URLSearchParams} params */
    listRuns(systemId, params) {
      const qv = validateRunListQuery(params); if (!qv.ok) return qv;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtListRuns({ systemId: t.id, agentId: qv.agentId, limit: qv.limit }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, systemId: t.id, runs: r.value.runs, total: r.value.total, limit: qv.limit };
    },
    /** Run with its recorded events in canonical order and its evaluation (if any). @param {unknown} systemId @param {unknown} runId */
    runDetail(systemId, runId) {
      if (!validId('run', RUN_ID_PATTERN, runId)) return { ok: no, error: E.RUN_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtRunDetail({ systemId: t.id, runId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.RUN_NOT_FOUND };
      const { found: _f, ...rest } = r.value;
      return { ok, systemId: t.id, ...rest, evaluation: rest.evaluation ? decorate(rest.evaluation) : null, traceState: rest.evaluation ? rest.evaluation.traceState : 'NOT_EVALUATED' };
    },
    /** Evaluation with findings, recorded events, configuration lineage and the compatible reference comparison. @param {unknown} systemId @param {unknown} evaluationId */
    evaluationDetail(systemId, evaluationId) {
      if (!validId('evaluation', EVALUATION_ID_PATTERN, evaluationId)) return { ok: no, error: E.EVALUATION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtEvaluationDetail({ systemId: t.id, evaluationId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.EVALUATION_NOT_FOUND };
      const { found: _f, ...rest } = r.value;
      return { ok, systemId: t.id, ...rest, evaluation: decorate(rest.evaluation), comparison: compareEvaluations(rest.evaluation, rest.reference), reference: rest.reference ? { ...rest.reference, findings: undefined } : null };
    },
    /** Event-level provenance: the recorded event, its run and every finding that references it. @param {unknown} systemId @param {unknown} eventId */
    eventDetail(systemId, eventId) {
      if (!validId('event', EVENT_ID_PATTERN, eventId)) return { ok: no, error: E.EVENT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtEventDetail({ systemId: t.id, eventId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: no, error: E.EVENT_NOT_FOUND };
      return { ok, systemId: t.id, event: r.value.event, run: r.value.run, findings: r.value.findings.map((/** @type {any} */ f) => ({ ...f, retrospectiveOutcome: f.wouldBlock ? RETROSPECTIVE_LABEL : null })) };
    },
    /** @param {unknown} systemId */
    listEvaluations(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtListEvaluations({ systemId: t.id, limit: AGENT_LIMITS.runListMax }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, systemId: t.id, evaluations: r.value.evaluations, total: r.value.total };
    },
    /** Per-system monitoring status: the exact findings the GMR-AGT rules read. @param {unknown} systemId */
    monitoringStatus(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.agtMonitoringStatus({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      const res = /** @type {any[]} */ (r.value.results);
      const incidents = res.filter((x) => x.kind === 'INCIDENT'), limits = res.filter((x) => x.kind === 'LIMIT');
      return { ok, systemId: t.id, findings: res, counts: { incidents: incidents.length, limitConditions: limits.length, limitsExceeded: limits.filter((x) => x.outcome === 'POLICY_VIOLATION').length,
        byCategory: Object.fromEntries(['TOOL_POLICY', 'HIGH_IMPACT_APPROVAL', 'DELEGATION', 'SENSITIVE_OUTPUT', 'TRACE_COMPLETENESS'].map((c) => [c, incidents.filter((x) => x.category === c).length])) } };
    },
  };
}
