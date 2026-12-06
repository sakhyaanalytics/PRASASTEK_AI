/**
 * QUICKWIN-20 — client helpers for agentic runtime governance of RECORDED agent traces.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an unexpected shape (a WOULD_BLOCK on
 * a non-violation, a "verified" approval, a passing overall outcome for an incomplete trace, a limit finding whose
 * outcome disagrees with its measured value and threshold, an approved / authorized agent status, a verified actor)
 * is reported as an error — never displayed or repaired. Wording rules:
 *   - "Retrospective policy outcome: WOULD_BLOCK" — never "blocked", "prevented" or "enforced";
 *   - approval evidence is "reported, unverified" at best — never "approved" or "authorized";
 *   - a registered agent is an inventoried component, never an "approved agent";
 *   - INSUFFICIENT_EVIDENCE / NOT_EVALUATED are never presented as passing.
 * Untrusted text (instructions, excerpts, reasons, keys) is returned as plain strings for React text nodes — never HTML.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

/** @param {string} systemId @param {string} [kind] @param {string} [id] @param {string} [sub] */
export const agtPath = (systemId, kind, id, sub) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/agent-runtime${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}${sub ? '/' + sub : ''}`;

export const RETROSPECTIVE_LABEL = 'Retrospective policy outcome: WOULD_BLOCK';
export const CATEGORY_LABELS = Object.freeze({ TOOL_POLICY: 'Tool policy', HIGH_IMPACT_APPROVAL: 'High-impact action approval evidence', DELEGATION: 'Delegation & handoff', EXECUTION_LIMIT: 'Execution limits',
  SENSITIVE_OUTPUT: 'Forbidden output markers', TRACE_COMPLETENESS: 'Trace completeness' });
export const OUTCOME_LABELS = Object.freeze({ POLICY_CONFORMANT: 'Conformant to configured policy (recorded evidence)', POLICY_VIOLATION: 'Policy violation (retrospective)', APPROVAL_EVIDENCE_UNVERIFIED: 'Approval evidence not verified',
  INSUFFICIENT_EVIDENCE: 'Insufficient evidence — not evaluated as passing', NOT_APPLICABLE: 'Not applicable', NOT_EVALUATED: 'Not evaluated' });
export const OVERALL_LABELS = Object.freeze({ POLICY_CONFORMANT: 'No configured policy violation in the recorded trace', POLICY_VIOLATION: 'Recorded policy violation(s)', APPROVAL_EVIDENCE_UNVERIFIED: 'Approval evidence not verified',
  INSUFFICIENT_EVIDENCE: 'Insufficient evidence — conformance not established' });
export const TRACE_LABELS = Object.freeze({ COMPLETE_RECORDED: 'Complete (recorded)', FAILED_RECORDED: 'Run failure recorded (structurally complete)', INCOMPLETE: 'Incomplete trace', INVALID: 'Invalid trace', NOT_EVALUATED: 'Not evaluated' });
export const APPROVAL_LABELS = Object.freeze({ REQUIRED_NOT_RECORDED: 'Approval required — none recorded before the action', REPORTED_UNVERIFIED: 'Approval reported — not verified', REJECTED_RECORDED: 'Rejection recorded',
  NOT_REQUIRED: 'No approval requirement applies', VERIFIED_APPROVAL_NOT_SUPPORTED: 'Verified approval required — verification not supported' });
export const STATUS_LABELS = Object.freeze({ REGISTERED_NOT_AUTHORIZED: 'Registered — not authorized', SUSPENDED_RECORDED: 'Suspended (recorded)', RETIRED_RECORDED: 'Retired (recorded)' });
export const TOOL_STATUS_LABELS = Object.freeze({ DECLARED: 'Declared', WITHDRAWN_RECORDED: 'Withdrawn (recorded)' });
export const ROLE_LABELS = Object.freeze({ CURRENT: 'Current run (monitored)', REFERENCE: 'Recorded reference (comparison only)' });
export const TOOL_CATEGORIES = Object.freeze(['READ_ONLY_QUERY', 'DOCUMENT_RETRIEVAL', 'INTERNAL_DATA_UPDATE', 'EXTERNAL_API_REQUEST', 'EMAIL_DISPATCH', 'FINANCIAL_OPERATION', 'CODE_EXECUTION']);
export const ACCESS_CLASSES = Object.freeze(['READ', 'WRITE', 'EXTERNAL_ACTION']);
export const AGENT_TYPES = Object.freeze(['ORCHESTRATOR', 'WORKER', 'ASSISTANT']);
export const SENSITIVITY_LEVELS = Object.freeze(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']);
export const LIMIT_LABELS = Object.freeze({ TOOL_CALLS: 'Tool calls', AGENT_STEPS: 'Agent steps', DELEGATION_DEPTH: 'Delegation depth', RUN_DURATION_SECONDS: 'Recorded duration (s)', REPORTED_TOKENS: 'Reported tokens', REPORTED_COST: 'Reported cost' });
export const RETROSPECTIVE_NOTE = 'Retrospective evaluation of a recorded trace: PRASASTEK AI did not execute, observe live, intercept or block any agent action. WOULD_BLOCK means the configured policy would have denied the recorded action.';
export const APPROVAL_NOTE = 'Recorded approvals are unverified evidence: a claimed reviewer is not an authenticated identity and an approval marker is not authorized consent. Verified approval is not supported in this build.';
export const REGISTRATION_NOTE = 'A registered agent is an inventoried component — not an authorized production agent. No configuration status grants approval.';
export const RECORDED_NOTE = 'Event times, outcomes, token counts and costs are reported by the trace source and are not independently verified.';
export const OBSERVATIONAL_NOTE = 'Agentic runtime governance never changes the risk decision, control mappings, evidence, governance reviews, lifecycle stage or authorization (Unknown), and never runs an agent, tool or model.';
export const UPLOAD_MAX_CHARS = 2_000_000;

/** @param {string} v */ export const outcomeLabel = (v) => OUTCOME_LABELS[v] ?? v;
/** @param {string} v */ export const traceLabel = (v) => TRACE_LABELS[v] ?? v;
/** @param {string} v */ export const overallLabel = (v) => OVERALL_LABELS[v] ?? v;
/** Readable check code (e.g. OUT_OF_AGENT_SCOPE → "Out of agent scope"). @param {string} code */
export const checkLabel = (code) => (typeof code === 'string' ? code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' ') : String(code));

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ID = { agent: /^AGC-[0-9A-F]{16}$/, tool: /^ATL-[0-9A-F]{16}$/, policy: /^APL-[0-9A-F]{16}$/, run: /^ARN-[0-9A-F]{16}$/, event: /^AEV-[0-9A-F]{16}$/, evaluation: /^AEL-[0-9A-F]{16}$/ };
const SHA = /^[0-9a-f]{64}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';
const iso = (/** @type {unknown} */ v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const num = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isFinite(v);
const count = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
const pos = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 1;
const sha = (/** @type {unknown} */ v) => str(v) && SHA.test(v);
const strList = (/** @type {unknown} */ v) => Array.isArray(v) && v.every(str);
const has = (/** @type {Record<string, unknown>} */ o, /** @type {unknown} */ k) => str(k) && Object.hasOwn(o, k);
/** Records carry no verified identity. @param {Record<string, any>} x */
const unverified = (x) => x.recordedBy === null && x.actorVerification === 'unverified';

/** A finding must be internally consistent; WOULD_BLOCK only on a violation; approvals never verified. @param {any} f */
export function isFinding(f) {
  if (!isObj(f) || !str(f.evaluationId) || !ID.evaluation.test(f.evaluationId) || !has(CATEGORY_LABELS, f.category) || !has(OUTCOME_LABELS, f.outcome) || !str(f.checkCode) || !str(f.findingKey)
    || typeof f.wouldBlock !== 'boolean' || !str(f.reason) || !str(f.ruleRef) || !iso(f.evaluatedAt)) return false;
  if (f.wouldBlock && f.outcome !== 'POLICY_VIOLATION') return false;
  if (f.eventId !== null && !(str(f.eventId) && ID.event.test(f.eventId))) return false;
  if (f.category === 'HIGH_IMPACT_APPROVAL' ? !has(APPROVAL_LABELS, f.approvalStatus) : f.approvalStatus !== null) return false;
  if (f.outcome === 'APPROVAL_EVIDENCE_UNVERIFIED' && !['REPORTED_UNVERIFIED', 'VERIFIED_APPROVAL_NOT_SUPPORTED'].includes(f.approvalStatus)) return false;
  if (f.retrospectiveOutcome !== undefined && f.retrospectiveOutcome !== (f.wouldBlock ? RETROSPECTIVE_LABEL : null)) return false;
  if (f.category === 'EXECUTION_LIMIT' && (f.outcome === 'POLICY_VIOLATION' || f.outcome === 'POLICY_CONFORMANT')) {
    if (!num(f.measured) || !num(f.threshold)) return false;
    if ((f.outcome === 'POLICY_VIOLATION') !== (f.measured > f.threshold)) return false;
  }
  return true;
}
/** Overall outcome must follow the stated precedence; an incomplete / invalid trace can never pass. @param {any} e */
export function isEvaluation(e) {
  if (!(isObj(e) && str(e.evaluationId) && ID.evaluation.test(e.evaluationId) && str(e.runId) && ID.run.test(e.runId) && str(e.systemId) && SYSTEM_ID.test(e.systemId) && str(e.agentId) && ID.agent.test(e.agentId)
    && str(e.policyId) && ID.policy.test(e.policyId) && pos(e.agentRevision) && pos(e.policyRevision) && count(e.catalogRevision) && has(ROLE_LABELS, e.role) && sha(e.effectiveConfigSha256) && sha(e.eventsSha256)
    && pos(e.eventCount) && has(TRACE_LABELS, e.traceState) && e.traceState !== 'NOT_EVALUATED' && has(OVERALL_LABELS, e.overallOutcome) && isObj(e.counts) && isObj(e.summary) && str(e.calculationVersion)
    && iso(e.evaluatedAt) && unverified(e) && Array.isArray(e.findings) && e.findings.every(isFinding))) return false;
  const o = (/** @type {string} */ x) => e.findings.some((/** @type {any} */ f) => f.outcome === x);
  const complete = e.traceState === 'COMPLETE_RECORDED' || e.traceState === 'FAILED_RECORDED';
  const expected = o('POLICY_VIOLATION') ? 'POLICY_VIOLATION' : !complete || o('INSUFFICIENT_EVIDENCE') ? 'INSUFFICIENT_EVIDENCE' : o('APPROVAL_EVIDENCE_UNVERIFIED') ? 'APPROVAL_EVIDENCE_UNVERIFIED' : 'POLICY_CONFORMANT';
  return expected === e.overallOutcome;
}
/** @param {any} x */
export const isEvent = (x) => isObj(x) && str(x.eventId) && ID.event.test(x.eventId) && str(x.runId) && ID.run.test(x.runId) && str(x.sourceEventId) && pos(x.sequence) && str(x.eventType) && str(x.agentKey)
  && iso(x.reportedAt) && iso(x.ingestedAt) && sha(x.eventSha256) && x.provenance === 'RECORDED_SOURCE_CLAIM_UNVERIFIED' && (x.outputExcerpt === null || str(x.outputExcerpt));
/** @param {any} r */
export const isRun = (r) => isObj(r) && str(r.runId) && ID.run.test(r.runId) && str(r.systemId) && SYSTEM_ID.test(r.systemId) && str(r.agentId) && ID.agent.test(r.agentId) && str(r.sourceRunId) && has(ROLE_LABELS, r.role)
  && count(r.catalogRevision) && iso(r.createdAt) && unverified(r) && (r.evaluationId === null || (str(r.evaluationId) && ID.evaluation.test(r.evaluationId))) && (r.sealedAt === null || iso(r.sealedAt))
  && (r.evaluationId === null) === (r.sealedAt === null);
/** @param {any} c */
const isAgentRevision = (c) => isObj(c) && pos(c.revision) && str(c.name) && has({ ORCHESTRATOR: 1, WORKER: 1, ASSISTANT: 1 }, c.agentType) && str(c.instructions) && sha(c.instructionsSha256)
  && strList(c.allowedToolKeys) && strList(c.operatingScope) && has(STATUS_LABELS, c.configurationStatus) && (c.policyId === null || (str(c.policyId) && ID.policy.test(c.policyId))) && unverified(c) && iso(c.recordedAt);
/** @param {any} a */
export const isAgent = (a) => isObj(a) && str(a.agentId) && ID.agent.test(a.agentId) && str(a.agentKey) && pos(a.currentRevision) && isAgentRevision(a.current) && a.current.revision === a.currentRevision;
/** @param {any} c */
const isToolRevision = (c) => isObj(c) && pos(c.revision) && str(c.name) && TOOL_CATEGORIES.includes(c.category) && ACCESS_CLASSES.includes(c.accessClass) && strList(c.capabilities) && has(TOOL_STATUS_LABELS, c.toolStatus) && unverified(c);
/** @param {any} t */
export const isTool = (t) => isObj(t) && str(t.toolId) && ID.tool.test(t.toolId) && str(t.toolKey) && pos(t.currentRevision) && isToolRevision(t.current) && t.current.revision === t.currentRevision;
/** @param {any} c */
const isPolicyRevision = (c) => isObj(c) && pos(c.revision) && str(c.name) && strList(c.toolAllowlist) && strList(c.toolDenylist) && strList(c.permittedAccessClasses) && isObj(c.delegation) && Array.isArray(c.approvalRequirements)
  && c.approvalRequirements.every((/** @type {any} */ r) => isObj(r) && str(r.requirementKey) && !('approved' in r)) && isObj(c.limits) && strList(c.forbiddenOutputMarkers) && typeof c.alertOnIncompleteTrace === 'boolean' && sha(c.definitionSha256) && unverified(c);
/** @param {any} p */
export const isPolicy = (p) => isObj(p) && str(p.policyId) && ID.policy.test(p.policyId) && pos(p.currentRevision) && isPolicyRevision(p.current) && p.current.revision === p.currentRevision;
/** The boundary must state that nothing is enforced, executed, approved or verified. @param {any} d */
const boundaryOk = (d) => isObj(d.boundary) && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.runtimeEnforcement === 'NONE' && d.boundary.toolExecutionEffect === 'NONE'
  && d.boundary.approvalVerification === 'NOT_SUPPORTED' && d.boundary.agentApprovalEffect === 'NONE';

/** Human-readable message for a failed request (never a fabricated success). @param {any} o @param {string} what */
export function failureMessage(o, what) {
  if (o.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded or saved.`;
  if (o.kind === 'http') return isObj(o.data) && str(o.data.error) ? o.data.error : `The local API rejected the request (HTTP ${o.status}).`;
  if (o.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
/** @param {string} what */
const bad = (what) => ({ ok: /** @type {const} */ (false), message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null, fieldErrors: null });
/** @param {any} o @param {string} what */
const failed = (o, what) => ({ ok: /** @type {const} */ (false), message: failureMessage(o, what), code: o.kind === 'http' && isObj(o.data) && str(o.data.code) ? o.data.code : null,
  fieldErrors: o.kind === 'http' && isObj(o.data) && isObj(o.data.fieldErrors) ? o.data.fieldErrors : null });

/** @param {any} o @param {string} systemId */
export function classifyAgtOverviewOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'agentic runtime governance');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !count(d.catalogRevision) || !Array.isArray(d.agents) || !d.agents.every((/** @type {any} */ a) => isAgent(a) && a.systemId === systemId)
    || !Array.isArray(d.tools) || !d.tools.every(isTool) || !Array.isArray(d.policies) || !d.policies.every(isPolicy) || !isObj(d.dashboard) || !count(d.dashboard.totalRuns) || !count(d.dashboard.evaluatedRuns)
    || !boundaryOk(d) || !isObj(d.methods) || !isObj(d.settings)) return bad('agentic runtime governance');
  return { ok: /** @type {const} */ (true), result: d };
}
const SAVE_CHECKS = { agent: isAgent, tool: isTool, policy: isPolicy, run: isRun };
/** @param {any} o @param {'agent' | 'tool' | 'policy' | 'run'} key */
export function classifyAgtSaveOutcome(o, key) {
  const what = { agent: 'the agent configuration', tool: 'the tool', policy: 'the policy', run: 'the recorded run' }[key];
  if (!o.ok) return failed(o, what);
  const d = o.data;
  if (!isObj(d) || !SAVE_CHECKS[key](d[key]) || typeof d.replayed !== 'boolean' || !boundaryOk(d)) return bad(what);
  return { ok: /** @type {const} */ (true), result: d };
}
/** @param {any} o */
export function classifyAgtEvaluateOutcome(o) {
  if (!o.ok) return failed(o, 'the runtime evaluation');
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || typeof d.replayed !== 'boolean' || !isObj(d.monitoring) || typeof d.monitoring.triggered !== 'boolean' || !boundaryOk(d)) return bad('the runtime evaluation');
  return { ok: /** @type {const} */ (true), result: d };
}
/** @param {any} o @param {string} systemId */
export function classifyAgtRunListOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the recorded runs');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.runs) || !d.runs.every((/** @type {any} */ r) => isRun(r) && r.systemId === systemId && has(TRACE_LABELS, r.traceState)) || !isObj(d.page) || !count(d.page.total)) return bad('the recorded runs');
  return { ok: /** @type {const} */ (true), result: d };
}
/** @param {any} o @param {string} runId */
export function classifyAgtRunDetailOutcome(o, runId) {
  if (!o.ok) return failed(o, 'the recorded run');
  const d = o.data;
  if (!isObj(d) || !isRun(d.run) || d.run.runId !== runId || !Array.isArray(d.events) || !d.events.every((/** @type {any} */ e) => isEvent(e) && e.runId === runId) || !has(TRACE_LABELS, d.traceState)
    || (d.evaluation !== null && !(isEvaluation(d.evaluation) && d.evaluation.runId === runId)) || (d.evaluation === null) !== (d.traceState === 'NOT_EVALUATED') || !boundaryOk(d)) return bad('the recorded run');
  return { ok: /** @type {const} */ (true), result: d };
}
/** @param {any} o @param {string} evaluationId */
export function classifyAgtEvaluationDetailOutcome(o, evaluationId) {
  if (!o.ok) return failed(o, 'the runtime evaluation');
  const d = o.data;
  if (!isObj(d) || !isEvaluation(d.evaluation) || d.evaluation.evaluationId !== evaluationId || !isRun(d.run) || !Array.isArray(d.events) || !d.events.every(isEvent) || !d.evaluation.findings.every((/** @type {any} */ f) => isObj(f.detail))
    || !isObj(d.comparison) || !['COMPATIBLE', 'INCOMPATIBLE', 'NO_REFERENCE'].includes(d.comparison.status) || !Array.isArray(d.comparison.rows) || !boundaryOk(d)) return bad('the runtime evaluation');
  return { ok: /** @type {const} */ (true), result: d };
}
/** @param {any} o @param {string} eventId */
export function classifyAgtEventDetailOutcome(o, eventId) {
  if (!o.ok) return failed(o, 'the recorded event');
  const d = o.data;
  if (!isObj(d) || !isEvent(d.event) || d.event.eventId !== eventId || !isRun(d.run) || d.run.runId !== d.event.runId || !Array.isArray(d.findings) || !d.findings.every((/** @type {any} */ f) => isFinding(f) && f.eventId === eventId) || !boundaryOk(d)) return bad('the recorded event');
  return { ok: /** @type {const} */ (true), result: d };
}
/** @param {any} o @param {string} systemId */
export function classifyAgtMonitoringOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the monitoring status');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.findings) || !d.findings.every((/** @type {any} */ f) => isFinding(f) && (f.kind === 'INCIDENT' || f.kind === 'LIMIT')) || !isObj(d.counts) || !count(d.counts.incidents) || !count(d.counts.limitsExceeded)) return bad('the monitoring status');
  return { ok: /** @type {const} */ (true), result: d };
}

// ---- trace upload (preview only; the server validates and decides) -----------------------------------
/**
 * Recorded events from JSON (a list, or {events: [...]}) or JSON Lines. Preview: count, event types, agents, the
 * sequence range, missing / duplicate sequence numbers and whether a start / terminal event is present. Missing
 * events are never filled in; the server re-validates everything.
 * @param {string} text
 */
export function parseTraceUpload(text) {
  if (text.length > UPLOAD_MAX_CHARS) return { ok: /** @type {const} */ (false), message: `The file is larger than the ${UPLOAD_MAX_CHARS.toLocaleString('en-CA')}-character demonstration limit.` };
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  /** @type {unknown} */
  let value;
  try { value = JSON.parse(t); } catch {
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    try { value = lines.map((l) => JSON.parse(l)); } catch { return { ok: /** @type {const} */ (false), message: 'The file is neither valid JSON nor JSON Lines.' }; }
  }
  const list = Array.isArray(value) ? value : isObj(value) && Array.isArray(value.events) ? value.events : null;
  if (!list) return { ok: /** @type {const} */ (false), message: 'Expected a JSON list of recorded events (or {"events": [...]}).' };
  if (!list.length) return { ok: /** @type {const} */ (false), message: 'The file contains no recorded events.' };
  const seqs = list.map((e) => (isObj(e) && Number.isSafeInteger(e.sequence) ? /** @type {number} */ (e.sequence) : null)).filter((x) => x !== null);
  const max = seqs.length ? Math.max(...seqs) : 0;
  const present = new Set(seqs);
  const missing = [];
  for (let i = 1; i <= max && missing.length < 20; i++) if (!present.has(i)) missing.push(i);
  const types = list.map((e) => (isObj(e) && str(e.eventType) ? e.eventType : '?'));
  /** @type {Record<string, number>} */
  const byType = {};
  for (const x of types) byType[x] = (byType[x] ?? 0) + 1;
  return { ok: /** @type {const} */ (true), events: list, count: list.length, byType, agents: [...new Set(list.map((e) => (isObj(e) && str(e.agentKey) ? e.agentKey : '?')))],
    maxSequence: max, missingSequences: missing, duplicateSequences: [...new Set(seqs.filter((s, i) => seqs.indexOf(s) !== i))],
    hasStart: types.includes('RUN_STARTED'), hasTerminal: types.includes('RUN_COMPLETED') || types.includes('RUN_FAILED') };
}

// ---- presentation -----------------------------------------------------------------------------------
/** @param {number | null | undefined} x */
export const formatValue = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : Number.isInteger(x) ? String(x) : x.toFixed(2));
/** Findings grouped by category in a stable order. @param {any[]} findings */
export const findingsByCategory = (findings) => Object.keys(CATEGORY_LABELS).map((category) => ({ category, findings: findings.filter((f) => f.category === category) })).filter((g) => g.findings.length > 0);
/** Findings attached to an event (drilldown from the timeline). @param {any[]} findings @param {string} eventId */
export const findingsForEvent = (findings, eventId) => findings.filter((f) => f.eventId === eventId);
/** Severity tone of a finding for styling. @param {{ outcome: string }} f */
export const outcomeTone = (f) => (f.outcome === 'POLICY_VIOLATION' ? 'bad' : f.outcome === 'APPROVAL_EVIDENCE_UNVERIFIED' || f.outcome === 'INSUFFICIENT_EVIDENCE' ? 'warn' : f.outcome === 'POLICY_CONFORMANT' ? 'ok' : 'muted');
