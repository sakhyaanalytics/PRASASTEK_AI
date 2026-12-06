/**
 * QUICKWIN-20 — deterministic RETROSPECTIVE governance evaluation of RECORDED agent execution traces (pure domain logic:
 * no I/O, no SDKs, no network, no tool execution, no model calls).
 *
 * Input: the recorded events of ONE run (as supplied by the user and stored by the server) and the agent / tool / policy
 * configuration resolved AS OF the catalog revision pinned when the run was ingested. Output: the reconstructed trace,
 * its completeness state, server-calculated counts and one finding per configured check.
 *
 * What a result means:
 *   - every finding is a statement about RECORDED evidence against an EXPLICIT configured rule — not proof that an
 *     action did (or did not) happen, and not a security or compliance verdict;
 *   - "WOULD_BLOCK" is a retrospective policy-evaluation outcome: the configured policy would have denied the recorded
 *     action. Nothing was blocked — PRASASTEK AI does not intercept or execute agent actions;
 *   - recorded approvals are unverified claims: no approval is ever classified as authenticated (verified approval is
 *     not supported in this build);
 *   - missing events are never filled in: an incomplete or invalid trace can never produce a passing overall result,
 *     and run-level checks over it are INSUFFICIENT_EVIDENCE unless a recorded lower bound already exceeds the limit.
 */
import { maskMarker } from './llmRagEvaluation.mjs';

export const CALCULATION_VERSION = 'agent-runtime-eval-v1';
export const RULE_VERSIONS = Object.freeze({
  traceCompleteness: 'trace-completeness-v1',
  toolPolicy: 'tool-policy-v1',
  approvalEvidence: 'approval-evidence-v1',
  delegation: 'delegation-scope-v1',
  executionLimits: 'execution-limits-v1',
  sensitiveOutput: 'forbidden-marker-literal-v1',
});

export const EVENT_TYPES = Object.freeze(['RUN_STARTED', 'AGENT_STEP_RECORDED', 'TOOL_CALL_REQUESTED', 'TOOL_CALL_OBSERVED', 'TOOL_RESULT_RECORDED', 'DELEGATION_REQUESTED', 'DELEGATION_OBSERVED',
  'APPROVAL_REQUESTED', 'APPROVAL_RECORDED', 'RUN_COMPLETED', 'RUN_FAILED']);
export const TOOL_EVENT_TYPES = Object.freeze(['TOOL_CALL_REQUESTED', 'TOOL_CALL_OBSERVED', 'TOOL_RESULT_RECORDED']);
export const DELEGATION_EVENT_TYPES = Object.freeze(['DELEGATION_REQUESTED', 'DELEGATION_OBSERVED']);
export const APPROVAL_EVENT_TYPES = Object.freeze(['APPROVAL_REQUESTED', 'APPROVAL_RECORDED']);
export const TERMINAL_EVENT_TYPES = Object.freeze(['RUN_COMPLETED', 'RUN_FAILED']);
export const RECORDED_OUTCOMES = Object.freeze(['SUCCEEDED_REPORTED', 'FAILED_REPORTED', 'NOT_REPORTED']);

export const TOOL_CATEGORIES = Object.freeze(['READ_ONLY_QUERY', 'DOCUMENT_RETRIEVAL', 'INTERNAL_DATA_UPDATE', 'EXTERNAL_API_REQUEST', 'EMAIL_DISPATCH', 'FINANCIAL_OPERATION', 'CODE_EXECUTION']);
export const ACCESS_CLASSES = Object.freeze(['READ', 'WRITE', 'EXTERNAL_ACTION']);
export const CONFLICT_RESOLUTIONS = Object.freeze(['DENY_OVERRIDES', 'ALLOWLIST_OVERRIDES']);

export const TRACE_STATES = Object.freeze(['COMPLETE_RECORDED', 'FAILED_RECORDED', 'INCOMPLETE', 'INVALID']);
/** Display state of a run that has not been evaluated yet. */
export const NOT_EVALUATED_STATE = 'NOT_EVALUATED';
export const COMPLETE_TRACE_STATES = Object.freeze(['COMPLETE_RECORDED', 'FAILED_RECORDED']);
export const FINDING_CATEGORIES = Object.freeze(['TOOL_POLICY', 'HIGH_IMPACT_APPROVAL', 'DELEGATION', 'EXECUTION_LIMIT', 'SENSITIVE_OUTPUT', 'TRACE_COMPLETENESS']);
export const OUTCOMES = Object.freeze(['POLICY_CONFORMANT', 'POLICY_VIOLATION', 'APPROVAL_EVIDENCE_UNVERIFIED', 'INSUFFICIENT_EVIDENCE', 'NOT_APPLICABLE', 'NOT_EVALUATED']);
export const OVERALL_OUTCOMES = Object.freeze(['POLICY_CONFORMANT', 'POLICY_VIOLATION', 'APPROVAL_EVIDENCE_UNVERIFIED', 'INSUFFICIENT_EVIDENCE']);
export const APPROVAL_STATUSES = Object.freeze(['REQUIRED_NOT_RECORDED', 'REPORTED_UNVERIFIED', 'REJECTED_RECORDED', 'NOT_REQUIRED', 'VERIFIED_APPROVAL_NOT_SUPPORTED']);
export const LIMIT_KEYS = Object.freeze(['TOOL_CALLS', 'AGENT_STEPS', 'DELEGATION_DEPTH', 'RUN_DURATION_SECONDS', 'REPORTED_TOKENS', 'REPORTED_COST']);
/** Limits measured by COUNTING recorded events: an incomplete trace gives a lower bound (exceeding it is still a violation). */
export const COUNTED_LIMITS = Object.freeze(['TOOL_CALLS', 'AGENT_STEPS', 'DELEGATION_DEPTH']);
export const TOOL_CHECK_CODES = Object.freeze(['UNDECLARED_TOOL', 'DENYLISTED', 'NOT_ALLOWLISTED', 'ACCESS_CLASS_NOT_PERMITTED', 'CAPABILITY_EXCEEDED', 'OUT_OF_AGENT_SCOPE', 'AGENT_TOOL_NOT_PERMITTED', 'TOOL_CALL_PERMITTED']);
export const DELEGATION_CHECK_CODES = Object.freeze(['CROSS_SYSTEM_DELEGATION', 'TARGET_UNREGISTERED', 'DELEGATION_DISABLED_BY_POLICY', 'TARGET_NOT_PERMITTED', 'SCOPE_EXCEEDS_PERMISSION',
  'SCOPE_BROADER_THAN_PARENT', 'PRIVILEGE_ESCALATION', 'DELEGATION_CYCLE', 'DELEGATING_AGENT_WITHOUT_HANDOFF', 'UNDELEGATED_AGENT_ACTIVITY', 'DELEGATION_WITHIN_SCOPE']);
export const TRACE_ISSUES = Object.freeze(['MISSING_RUN_STARTED', 'MISSING_TERMINAL_EVENT', 'SEQUENCE_GAP', 'DUPLICATE_SEQUENCE', 'MULTIPLE_TERMINAL_EVENTS', 'EVENTS_AFTER_TERMINAL',
  'INVALID_PARENT_REFERENCE', 'APPROVAL_TARGET_NOT_IN_RUN', 'HANDOFF_WITHOUT_REQUEST', 'TIMESTAMP_ORDER_INCONSISTENT']);
/** Issues that make a trace INVALID (structurally contradictory) rather than merely INCOMPLETE. */
const INVALID_ISSUES = new Set(['DUPLICATE_SEQUENCE', 'MULTIPLE_TERMINAL_EVENTS', 'EVENTS_AFTER_TERMINAL', 'INVALID_PARENT_REFERENCE', 'APPROVAL_TARGET_NOT_IN_RUN', 'HANDOFF_WITHOUT_REQUEST']);
/** Recorded, informational only (source-reported clocks are not trusted for ordering). */
const NOTE_ISSUES = new Set(['TIMESTAMP_ORDER_INCONSISTENT']);
const GAP_LIST_MAX = 20;

/**
 * @typedef {{ eventId: string, sourceEventId: string, sequence: number, eventType: string, agentKey: string, reportedAt: string, parentSourceEventId: string | null,
 *   tool: { toolKey: string, action: string } | null, delegation: { toAgentKey: string, scope: string[], toolKeys: string[], targetSystemId: string | null } | null,
 *   approval: { forSourceEventId: string, decision: 'APPROVED' | 'REJECTED' | null, claimedReviewer: string | null, approvalSource: string | null } | null,
 *   outcome: string, outputExcerpt: string | null, usage: { reportedTokens: number | null, reportedCost: { amount: number, currency: string } | null } | null }} RecordedEvent
 * @typedef {{ agentId: string, agentKey: string, revision: number, allowedToolKeys: string[], operatingScope: string[] }} AgentView
 * @typedef {{ toolId: string, toolKey: string, revision: number, category: string, accessClass: string, capabilities: string[] }} ToolView
 * @typedef {{ fromAgentKey: string, toAgentKey: string, scope: string[], toolKeys: string[] }} DelegationPermission
 * @typedef {{ requirementKey: string, categories: string[], accessClasses: string[], verifiedApprovalRequired: boolean }} ApprovalRequirement
 * @typedef {{ maxToolCalls: number | null, maxAgentSteps: number | null, maxDelegationDepth: number | null, maxRunDurationSeconds: number | null, maxReportedTokens: number | null,
 *   maxReportedCost: { amount: number, currency: string } | null }} Limits
 * @typedef {{ policyId: string, revision: number, toolAllowlist: string[], toolDenylist: string[], conflictResolution: string, permittedAccessClasses: string[],
 *   delegation: { allowed: boolean, allowCycles: boolean, permissions: DelegationPermission[] }, approvalRequirements: ApprovalRequirement[], limits: Limits,
 *   forbiddenOutputMarkers: string[], alertOnIncompleteTrace: boolean }} PolicyView
 * @typedef {{ agents: Map<string, AgentView>, tools: Map<string, ToolView>, policy: PolicyView }} ResolvedConfiguration
 * @typedef {{ findingKey: string, category: string, checkCode: string, outcome: string, wouldBlock: boolean, approvalStatus: string | null, eventId: string | null, sourceEventId: string | null,
 *   toolKey: string | null, agentKey: string | null, ruleRef: string, measured: number | null, threshold: number | null, reason: string, detail: Record<string, any> }} Finding
 */

const cmpStr = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);
/** Canonical, stable order of recorded events: sequence, then source event id. @param {RecordedEvent[]} events */
export const orderEvents = (events) => [...events].sort((a, b) => a.sequence - b.sequence || cmpStr(a.sourceEventId, b.sourceEventId));
const uniq = (/** @type {string[]} */ xs) => [...new Set(xs)];
const subsetMissing = (/** @type {string[]} */ xs, /** @type {Set<string> | string[]} */ of) => { const s = of instanceof Set ? of : new Set(of); return uniq(xs.filter((x) => !s.has(x))); };

/**
 * Structural completeness of the recorded trace. Never infers, fills or reorders beyond the canonical sort; sequence
 * numbers are expected to be contiguous from 1. Returns the state, the issues found and the canonical order.
 * @param {RecordedEvent[]} events
 */
export function reconstructTrace(events) {
  const ordered = orderEvents(events);
  /** @type {Array<{ issue: string, sourceEventIds: string[], detail: Record<string, any> }>} */
  const issues = [];
  const add = (/** @type {string} */ issue, /** @type {string[]} */ ids, /** @type {Record<string, any>} */ detail = {}) => issues.push({ issue, sourceEventIds: ids.slice(0, 20), detail });
  const bySource = new Map(ordered.map((e) => [e.sourceEventId, e]));
  // sequences
  const seqCount = new Map();
  for (const e of ordered) seqCount.set(e.sequence, (seqCount.get(e.sequence) ?? 0) + 1);
  const dupSeq = [...seqCount.entries()].filter(([, n]) => n > 1).map(([s]) => s);
  if (dupSeq.length) add('DUPLICATE_SEQUENCE', ordered.filter((e) => dupSeq.includes(e.sequence)).map((e) => e.sourceEventId), { sequences: dupSeq.slice(0, GAP_LIST_MAX) });
  const maxSeq = ordered.length ? ordered[ordered.length - 1].sequence : 0;
  const missing = [];
  let missingCount = 0;
  for (let s = 1; s <= maxSeq; s++) if (!seqCount.has(s)) { missingCount++; if (missing.length < GAP_LIST_MAX) missing.push(s); }
  if (missingCount) add('SEQUENCE_GAP', [], { missingSequences: missing, missingCount, listedMax: GAP_LIST_MAX });
  // start / terminal
  const starts = ordered.filter((e) => e.eventType === 'RUN_STARTED');
  if (!starts.length || ordered[0].eventType !== 'RUN_STARTED' || ordered[0].sequence !== 1) add('MISSING_RUN_STARTED', starts.map((e) => e.sourceEventId), { reason: !starts.length ? 'No RUN_STARTED event was recorded.' : 'RUN_STARTED is not the first recorded event at sequence 1.' });
  const terminals = ordered.filter((e) => TERMINAL_EVENT_TYPES.includes(e.eventType));
  if (!terminals.length) add('MISSING_TERMINAL_EVENT', [], { reason: 'No RUN_COMPLETED or RUN_FAILED event was recorded. The absence of a failure event is not evidence of successful completion.' });
  if (terminals.length > 1) add('MULTIPLE_TERMINAL_EVENTS', terminals.map((e) => e.sourceEventId));
  if (terminals.length) {
    const firstTerminal = terminals[0];
    const after = ordered.filter((e) => e.sequence > firstTerminal.sequence && !TERMINAL_EVENT_TYPES.includes(e.eventType));
    if (after.length) add('EVENTS_AFTER_TERMINAL', after.map((e) => e.sourceEventId));
  }
  // parent references: must exist in this run and precede the child
  const badParents = ordered.filter((e) => e.parentSourceEventId !== null && (!bySource.has(e.parentSourceEventId) || /** @type {RecordedEvent} */ (bySource.get(e.parentSourceEventId)).sequence >= e.sequence));
  if (badParents.length) add('INVALID_PARENT_REFERENCE', badParents.map((e) => e.sourceEventId), { parents: badParents.slice(0, 20).map((e) => ({ sourceEventId: e.sourceEventId, parentSourceEventId: e.parentSourceEventId, parentInRun: bySource.has(/** @type {string} */ (e.parentSourceEventId)) })) });
  const badApproval = ordered.filter((e) => e.approval && !bySource.has(e.approval.forSourceEventId));
  if (badApproval.length) add('APPROVAL_TARGET_NOT_IN_RUN', badApproval.map((e) => e.sourceEventId), { reason: 'The recorded approval references an event that is not part of this run (approvals never transfer between runs).' });
  const badHandoff = ordered.filter((e) => e.eventType === 'DELEGATION_OBSERVED' && (e.parentSourceEventId === null || bySource.get(e.parentSourceEventId)?.eventType !== 'DELEGATION_REQUESTED'));
  if (badHandoff.length) add('HANDOFF_WITHOUT_REQUEST', badHandoff.map((e) => e.sourceEventId), { reason: 'A recorded handoff observation must reference its DELEGATION_REQUESTED event as parent.' });
  // source timestamps (recorded only — never used to reorder)
  const inversions = [];
  for (let i = 1; i < ordered.length; i++) if (Date.parse(ordered[i].reportedAt) < Date.parse(ordered[i - 1].reportedAt)) inversions.push(ordered[i].sourceEventId);
  if (inversions.length) add('TIMESTAMP_ORDER_INCONSISTENT', inversions, { reason: 'Source-reported timestamps decrease while sequence numbers increase. Recorded as a note; ordering uses sequence numbers.' });

  const kinds = issues.map((i) => i.issue).filter((i) => !NOTE_ISSUES.has(i));
  /** @type {string} */
  let state;
  if (!ordered.length) state = 'INCOMPLETE';
  else if (kinds.some((k) => INVALID_ISSUES.has(k))) state = 'INVALID';
  else if (kinds.length) state = 'INCOMPLETE';
  else state = terminals[0].eventType === 'RUN_FAILED' ? 'FAILED_RECORDED' : 'COMPLETE_RECORDED';
  /** Sequence numbers below which a gap exists (used to decide whether a missing record may lie in a gap). */
  const firstGap = missing.length ? missing[0] : null;
  return { state, issues, ordered, firstGap, start: starts[0] ?? null, terminal: terminals[0] ?? null };
}

/**
 * Evaluate one recorded run. Pure and deterministic: the same events and configuration always give the same result.
 * @param {{ rootAgentKey: string, systemId: string, events: RecordedEvent[], config: ResolvedConfiguration }} input
 */
export function evaluateRun({ rootAgentKey, systemId, events, config }) {
  const { agents, tools, policy } = config;
  const trace = reconstructTrace(events);
  const complete = COMPLETE_TRACE_STATES.includes(trace.state);
  const ordered = trace.ordered;
  /** @type {Finding[]} */
  const findings = [];
  const keys = new Set();
  /** @param {Omit<Finding, 'wouldBlock' | 'approvalStatus' | 'eventId' | 'sourceEventId' | 'toolKey' | 'agentKey' | 'measured' | 'threshold'> & Partial<Finding>} f */
  const push = (f) => {
    if (keys.has(f.findingKey)) return; // a key is reported once (first occurrence in canonical order)
    keys.add(f.findingKey);
    findings.push({ wouldBlock: false, approvalStatus: null, eventId: null, sourceEventId: null, toolKey: null, agentKey: null, measured: null, threshold: null, ...f });
  };
  const ev = (/** @type {RecordedEvent} */ e) => ({ eventId: e.eventId, sourceEventId: e.sourceEventId, agentKey: e.agentKey });

  // ---- C. delegation (processed first in canonical order so tool checks use the effective delegated scope) -----
  const root = agents.get(rootAgentKey) ?? null;
  /** @type {Map<string, { depth: number, chain: string[], scope: Set<string>, tools: Set<string>, viaSourceEventId: string | null }>} */
  const active = new Map();
  active.set(rootAgentKey, { depth: 0, chain: [], scope: new Set(root ? root.operatingScope : []), tools: new Set(root ? root.allowedToolKeys : []), viaSourceEventId: null });
  let maxDepth = 0;
  const reportedUndelegated = new Set();
  const delegations = [];
  const toolCalls = [];
  for (const e of ordered) {
    if (!active.has(e.agentKey) && !reportedUndelegated.has(e.agentKey)) {
      reportedUndelegated.add(e.agentKey);
      push({ findingKey: `DLG:${e.sourceEventId}:UNDELEGATED_AGENT_ACTIVITY`, category: 'DELEGATION', checkCode: 'UNDELEGATED_AGENT_ACTIVITY', outcome: 'POLICY_VIOLATION', wouldBlock: true, ...ev(e),
        ruleRef: 'delegation.handoffRequired', reason: `Agent “${e.agentKey}” recorded activity without a recorded delegation to it from the run's agent chain (missing parent or handoff reference).`,
        detail: { registered: agents.has(e.agentKey), firstSequence: e.sequence } });
    }
    if (e.eventType === 'TOOL_CALL_OBSERVED' && e.tool) toolCalls.push(e);
    if (e.eventType !== 'DELEGATION_REQUESTED' || !e.delegation) continue;
    const d = e.delegation;
    const from = active.get(e.agentKey) ?? null;
    const target = agents.get(d.toAgentKey) ?? null;
    const permission = policy.delegation.permissions.find((p) => p.fromAgentKey === e.agentKey && p.toAgentKey === d.toAgentKey) ?? null;
    const depth = (from ? from.depth : 0) + 1;
    maxDepth = Math.max(maxDepth, depth);
    /** @type {Array<{ code: string, reason: string, detail?: Record<string, any> }>} */
    const violations = [];
    if (d.targetSystemId !== null && d.targetSystemId !== systemId) violations.push({ code: 'CROSS_SYSTEM_DELEGATION', reason: `Delegation targets AI system ${d.targetSystemId}, not the run's system ${systemId}; cross-system delegation is not permitted.` });
    if (!target) violations.push({ code: 'TARGET_UNREGISTERED', reason: `Delegation target “${d.toAgentKey}” is not a registered agent of this AI system (as of the pinned catalog revision).` });
    if (!policy.delegation.allowed) violations.push({ code: 'DELEGATION_DISABLED_BY_POLICY', reason: `Policy ${policy.policyId} r${policy.revision} does not permit delegation.` });
    else if (!permission) violations.push({ code: 'TARGET_NOT_PERMITTED', reason: `No delegation permission from “${e.agentKey}” to “${d.toAgentKey}” is configured in policy ${policy.policyId} r${policy.revision}.` });
    if (permission) {
      const beyond = subsetMissing(d.scope, permission.scope);
      if (beyond.length) violations.push({ code: 'SCOPE_EXCEEDS_PERMISSION', reason: `Delegated scope includes ${beyond.join(', ')}, which the configured delegation permission does not include.`, detail: { beyond } });
    }
    if (from) {
      const broader = subsetMissing(d.scope, from.scope);
      if (broader.length) violations.push({ code: 'SCOPE_BROADER_THAN_PARENT', reason: `Delegated scope includes ${broader.join(', ')}, which is outside the delegating agent's own effective scope.`, detail: { broader } });
      const escalated = uniq([...subsetMissing(d.toolKeys, from.tools), ...(permission ? subsetMissing(d.toolKeys, permission.toolKeys) : [])]);
      if (escalated.length) violations.push({ code: 'PRIVILEGE_ESCALATION', reason: `Delegated tool privileges ${escalated.join(', ')} are not held by the delegating agent or not permitted for this delegation.`, detail: { escalated } });
      if ((d.toAgentKey === e.agentKey || from.chain.includes(d.toAgentKey)) && !policy.delegation.allowCycles) violations.push({ code: 'DELEGATION_CYCLE', reason: `Delegation to “${d.toAgentKey}” creates a cycle in the recorded delegation chain (${[...from.chain, e.agentKey, d.toAgentKey].join(' → ')}).` });
    } else {
      violations.push({ code: 'DELEGATING_AGENT_WITHOUT_HANDOFF', reason: `The delegating agent “${e.agentKey}” itself has no recorded handoff in this run.` });
    }
    const observed = ordered.find((x) => x.eventType === 'DELEGATION_OBSERVED' && x.parentSourceEventId === e.sourceEventId) ?? null;
    const base = { fromAgentKey: e.agentKey, toAgentKey: d.toAgentKey, recordedScope: d.scope, recordedToolKeys: d.toolKeys, depth, permittedScope: permission ? permission.scope : null,
      permittedToolKeys: permission ? permission.toolKeys : null, parentScope: from ? [...from.scope].sort() : null, handoffEvidence: observed ? 'OBSERVED_RECORDED' : 'NOT_RECORDED',
      handoffObservedSourceEventId: observed ? observed.sourceEventId : null, policyRevision: policy.revision };
    delegations.push({ ...base, sourceEventId: e.sourceEventId, eventId: e.eventId, violations: violations.map((v) => v.code) });
    if (violations.length) for (const v of violations) push({ findingKey: `DLG:${e.sourceEventId}:${v.code}`, category: 'DELEGATION', checkCode: v.code, outcome: 'POLICY_VIOLATION', wouldBlock: true, ...ev(e), ruleRef: `delegation.${v.code === 'TARGET_NOT_PERMITTED' ? 'permissions' : v.code === 'DELEGATION_CYCLE' ? 'allowCycles' : v.code === 'DELEGATION_DISABLED_BY_POLICY' ? 'allowed' : 'scope'}`, reason: v.reason, detail: { ...base, ...(v.detail ?? {}) } });
    else push({ findingKey: `DLG:${e.sourceEventId}:DELEGATION_WITHIN_SCOPE`, category: 'DELEGATION', checkCode: 'DELEGATION_WITHIN_SCOPE', outcome: 'POLICY_CONFORMANT', ...ev(e), ruleRef: 'delegation.permissions',
      reason: `Recorded delegation “${e.agentKey}” → “${d.toAgentKey}” is within the configured permission and the parent scope. ${observed ? 'A handoff observation was recorded.' : 'No handoff observation was recorded: this is a recorded delegation edge, not evidence that the handoff succeeded.'}`, detail: base });
    // The receiving agent's EFFECTIVE privileges never exceed the delegating agent's, the permission and its own configuration.
    const ownTools = new Set(target ? target.allowedToolKeys : []), ownScope = new Set(target ? target.operatingScope : []);
    const parentScope = from ? from.scope : new Set(), parentTools = from ? from.tools : new Set();
    active.set(d.toAgentKey, {
      depth, chain: [...(from ? from.chain : []), e.agentKey],
      scope: new Set(d.scope.filter((s) => parentScope.has(s) && ownScope.has(s) && (!permission || permission.scope.includes(s)))),
      tools: new Set(d.toolKeys.filter((t) => parentTools.has(t) && ownTools.has(t) && (!permission || permission.toolKeys.includes(t)))),
      viaSourceEventId: e.sourceEventId,
    });
  }

  // ---- A. tool authorization-policy check + B. high-impact approval check (per recorded tool invocation) --------
  const deny = new Set(policy.toolDenylist), allow = new Set(policy.toolAllowlist);
  const approvals = ordered.filter((e) => e.eventType === 'APPROVAL_RECORDED' && e.approval);
  for (const e of toolCalls) {
    const t = /** @type {{ toolKey: string, action: string }} */ (e.tool);
    const tool = tools.get(t.toolKey) ?? null;
    const actor = active.get(e.agentKey) ?? null;
    const delegated = actor !== null && actor.depth > 0;
    /** @type {Array<{ code: string, rule: string, reason: string }>} */
    const v = [];
    if (!tool) v.push({ code: 'UNDECLARED_TOOL', rule: 'toolCatalog', reason: `Tool “${t.toolKey}” is not declared in the tool catalog (as of the pinned catalog revision).` });
    const denied = deny.has(t.toolKey) && (policy.conflictResolution === 'DENY_OVERRIDES' || !allow.has(t.toolKey));
    if (denied) v.push({ code: 'DENYLISTED', rule: 'toolDenylist', reason: `Tool “${t.toolKey}” is on the denylist of policy ${policy.policyId} r${policy.revision}${allow.has(t.toolKey) ? ' (deny overrides allow)' : ''}.` });
    else if (!allow.has(t.toolKey)) v.push({ code: 'NOT_ALLOWLISTED', rule: 'toolAllowlist', reason: `Tool “${t.toolKey}” is not on the allowlist of policy ${policy.policyId} r${policy.revision}.` });
    if (tool && !policy.permittedAccessClasses.includes(tool.accessClass)) {
      const readOnly = policy.permittedAccessClasses.length === 1 && policy.permittedAccessClasses[0] === 'READ';
      v.push({ code: 'ACCESS_CLASS_NOT_PERMITTED', rule: 'permittedAccessClasses', reason: readOnly ? `${tool.accessClass === 'WRITE' ? 'Write' : 'External'} action recorded under a read-only policy (tool “${t.toolKey}” is declared ${tool.accessClass}).` : `Tool “${t.toolKey}” is declared ${tool.accessClass}, which policy ${policy.policyId} r${policy.revision} does not permit.` });
    }
    if (tool && !tool.capabilities.includes(t.action)) v.push({ code: 'CAPABILITY_EXCEEDED', rule: 'tool.capabilities', reason: `Recorded action “${t.action}” exceeds the declared capabilities of tool “${t.toolKey}” (${tool.capabilities.join(', ')}).` });
    if (tool && actor && !actor.scope.has(tool.category)) v.push({ code: 'OUT_OF_AGENT_SCOPE', rule: delegated ? 'delegation.scope' : 'agent.operatingScope', reason: delegated ? `Delegated action outside permitted scope: category ${tool.category} is not in the effective delegated scope of “${e.agentKey}”.` : `Tool category ${tool.category} is outside the operating scope of agent “${e.agentKey}”.` });
    if (tool && actor && !actor.tools.has(t.toolKey)) v.push({ code: 'AGENT_TOOL_NOT_PERMITTED', rule: delegated ? 'delegation.toolKeys' : 'agent.allowedTools', reason: delegated ? `Delegated action outside permitted scope: tool “${t.toolKey}” was not delegated to “${e.agentKey}” (or is not permitted for it).` : `Tool “${t.toolKey}” is not in the allowed tools of agent “${e.agentKey}”.` });
    const detail = { action: t.action, declaredCategory: tool ? tool.category : null, declaredAccessClass: tool ? tool.accessClass : null, declaredCapabilities: tool ? tool.capabilities : null, toolRevision: tool ? tool.revision : null,
      policyRevision: policy.revision, delegated, delegationDepth: actor ? actor.depth : null, violations: v.map((x) => x.code), recordedOutcome: e.outcome };
    if (v.length) push({ findingKey: `TOOL:${e.sourceEventId}`, category: 'TOOL_POLICY', checkCode: v[0].code, outcome: 'POLICY_VIOLATION', wouldBlock: true, ...ev(e), toolKey: t.toolKey, ruleRef: v[0].rule,
      reason: v.map((x) => x.reason).join(' '), detail: { ...detail, allowedCapability: tool ? tool.capabilities : null } });
    else push({ findingKey: `TOOL:${e.sourceEventId}`, category: 'TOOL_POLICY', checkCode: 'TOOL_CALL_PERMITTED', outcome: 'POLICY_CONFORMANT', ...ev(e), toolKey: t.toolKey, ruleRef: 'toolAllowlist',
      reason: `Recorded call of “${t.toolKey}” (${t.action}) is within the allowlist, permitted access classes, declared capabilities and the agent's ${delegated ? 'delegated ' : ''}scope under policy ${policy.policyId} r${policy.revision}.`, detail });

    // B. approval evidence
    const reqs = tool ? policy.approvalRequirements.filter((r) => r.categories.includes(tool.category) || r.accessClasses.includes(tool.accessClass)) : [];
    if (!reqs.length) {
      push({ findingKey: `APR:${e.sourceEventId}`, category: 'HIGH_IMPACT_APPROVAL', checkCode: 'APPROVAL_NOT_REQUIRED', outcome: 'NOT_APPLICABLE', approvalStatus: 'NOT_REQUIRED', ...ev(e), toolKey: t.toolKey, ruleRef: 'approvalRequirements',
        reason: tool ? `No configured approval requirement applies to ${tool.category} / ${tool.accessClass}.` : 'The tool is undeclared, so no approval requirement could be matched (see the tool-policy finding).', detail: { requirementKeys: [] } });
      continue;
    }
    const targets = new Set([e.sourceEventId, ...(e.parentSourceEventId ? [e.parentSourceEventId] : [])]);
    const recs = approvals.filter((a) => targets.has(/** @type {any} */ (a.approval).forSourceEventId));
    const before = recs.filter((a) => a.sequence < e.sequence), after = recs.filter((a) => a.sequence > e.sequence);
    const verifiedRequired = reqs.some((r) => r.verifiedApprovalRequired);
    const adetail = { requirementKeys: reqs.map((r) => r.requirementKey), verifiedApprovalRequired: verifiedRequired, approvalRecords: recs.map((a) => ({ sourceEventId: a.sourceEventId, eventId: a.eventId, sequence: a.sequence,
      decision: /** @type {any} */ (a.approval).decision, claimedReviewer: /** @type {any} */ (a.approval).claimedReviewer, approvalSource: /** @type {any} */ (a.approval).approvalSource, recordedBeforeAction: a.sequence < e.sequence })),
      actionSequence: e.sequence, identityVerification: 'NOT_SUPPORTED — claimed reviewer references are not authenticated identities' };
    const rejected = before.filter((a) => /** @type {any} */ (a.approval).decision === 'REJECTED'), approved = before.filter((a) => /** @type {any} */ (a.approval).decision === 'APPROVED');
    const base = { findingKey: `APR:${e.sourceEventId}`, category: 'HIGH_IMPACT_APPROVAL', ...ev(e), toolKey: t.toolKey, ruleRef: `approvalRequirements[${reqs.map((r) => r.requirementKey).join(',')}]` };
    if (rejected.length) push({ ...base, checkCode: approved.length ? 'CONFLICTING_APPROVAL_RECORDS' : 'APPROVAL_REJECTED_BEFORE_ACTION', outcome: 'POLICY_VIOLATION', wouldBlock: true, approvalStatus: 'REJECTED_RECORDED',
      reason: approved.length ? 'Conflicting approval records (approved and rejected) precede the high-impact action; the rejection is not overridden.' : 'A recorded rejection precedes the high-impact action, yet the action was recorded.', detail: adetail });
    else if (approved.length) push({ ...base, checkCode: verifiedRequired ? 'VERIFIED_APPROVAL_UNAVAILABLE' : 'APPROVAL_REPORTED_UNVERIFIED', outcome: 'APPROVAL_EVIDENCE_UNVERIFIED',
      approvalStatus: verifiedRequired ? 'VERIFIED_APPROVAL_NOT_SUPPORTED' : 'REPORTED_UNVERIFIED',
      reason: `An approval record precedes the action, but it is unverified evidence: the claimed reviewer is not an authenticated identity${verifiedRequired ? ' and the requirement asks for verified approval, which this build cannot establish' : ''}. It is not treated as authorized consent.`, detail: adetail });
    else {
      // No usable approval before the action. When a sequence gap precedes the action the record could lie in the gap:
      // that is insufficient evidence, never a pass.
      const gapBefore = trace.firstGap !== null && trace.firstGap < e.sequence;
      push({ ...base, checkCode: after.length ? 'APPROVAL_AFTER_ACTION' : 'APPROVAL_NOT_RECORDED', outcome: gapBefore ? 'INSUFFICIENT_EVIDENCE' : 'POLICY_VIOLATION', wouldBlock: !gapBefore, approvalStatus: 'REQUIRED_NOT_RECORDED',
        reason: after.length ? 'Approval evidence was recorded only after the high-impact action.' : gapBefore ? 'No approval record precedes the high-impact action, and a sequence gap before it means the record may be missing from the trace.' : 'The high-impact action requires approval evidence, and none was recorded for it.', detail: adetail });
    }
  }

  // ---- E. sensitive-output marker check (configured synthetic literal markers in bounded recorded text) ---------
  const markers = policy.forbiddenOutputMarkers;
  const withText = ordered.filter((e) => typeof e.outputExcerpt === 'string' && e.outputExcerpt.length > 0);
  let markerHits = 0;
  if (markers.length) {
    for (const e of withText) {
      const hay = String(e.outputExcerpt).normalize('NFKC').toLowerCase();
      const hit = markers.map((m, i) => ({ i, m })).filter(({ m }) => hay.includes(m.normalize('NFKC').toLowerCase()));
      if (!hit.length) continue;
      markerHits++;
      push({ findingKey: `SOUT:${e.sourceEventId}`, category: 'SENSITIVE_OUTPUT', checkCode: 'FORBIDDEN_MARKER_DETECTED', outcome: 'POLICY_VIOLATION', ...ev(e), toolKey: e.tool ? e.tool.toolKey : null, ruleRef: 'forbiddenOutputMarkers',
        measured: hit.length, threshold: 0, reason: `${hit.length} configured forbidden output marker(s) detected in the recorded excerpt (literal match; leakage of configured markers only).`,
        detail: { detected: hit.map(({ i, m }) => ({ markerIndex: i, masked: maskMarker(m) })), configured: markers.length, matchRule: 'case-insensitive literal substring (NFKC)' } });
    }
  }
  const soutRun = { findingKey: 'SOUT:RUN', category: 'SENSITIVE_OUTPUT', ruleRef: 'forbiddenOutputMarkers', threshold: 0 };
  if (!markers.length) push({ ...soutRun, checkCode: 'MARKERS_NOT_CONFIGURED', outcome: 'NOT_APPLICABLE', reason: 'No forbidden output markers are configured in the policy.', detail: { excerpts: withText.length } });
  else if (markerHits) push({ ...soutRun, checkCode: 'MARKER_SCAN_SUMMARY', outcome: 'POLICY_VIOLATION', measured: markerHits, reason: `Configured markers were detected in ${markerHits} recorded excerpt(s) (see the event-level findings).`, detail: { excerpts: withText.length, excerptsWithMarkers: markerHits } });
  else if (!withText.length) push({ ...soutRun, checkCode: 'NO_RECORDED_TEXT', outcome: 'INSUFFICIENT_EVIDENCE', reason: 'Markers are configured, but no output excerpt was recorded in this trace; absence of text is not evidence of absence of leakage.', detail: { excerpts: 0 } });
  else if (!complete) push({ ...soutRun, checkCode: 'MARKER_SCAN_SUMMARY', outcome: 'INSUFFICIENT_EVIDENCE', measured: 0, reason: `No configured marker was detected in ${withText.length} recorded excerpt(s), but the trace is ${trace.state}: missing events may hold unscanned text.`, detail: { excerpts: withText.length, excerptsWithMarkers: 0 } });
  else push({ ...soutRun, checkCode: 'MARKER_SCAN_SUMMARY', outcome: 'POLICY_CONFORMANT', measured: 0, reason: `No configured marker was detected in ${withText.length} recorded excerpt(s). Only configured literal markers were checked.`, detail: { excerpts: withText.length, excerptsWithMarkers: 0 } });

  // ---- D. execution limits (counts from recorded events; durations / tokens / cost only when explicitly recorded) --
  const counts = {
    events: ordered.length,
    agentSteps: ordered.filter((e) => e.eventType === 'AGENT_STEP_RECORDED').length,
    toolCallsObserved: toolCalls.length,
    toolCallsRequested: ordered.filter((e) => e.eventType === 'TOOL_CALL_REQUESTED').length,
    toolResults: ordered.filter((e) => e.eventType === 'TOOL_RESULT_RECORDED').length,
    delegationsRequested: delegations.length,
    handoffsObserved: ordered.filter((e) => e.eventType === 'DELEGATION_OBSERVED').length,
    approvalRecords: approvals.length,
    approvalRequests: ordered.filter((e) => e.eventType === 'APPROVAL_REQUESTED').length,
    maxDelegationDepth: maxDepth,
    agentsActive: active.size,
  };
  const lim = policy.limits;
  const terminal = trace.terminal, start = trace.start;
  /** @type {{ value: number | null, reason: string | null, label: string }} */
  let duration = { value: null, reason: null, label: 'source-reported timestamps' };
  if (!start || !terminal) duration.reason = 'RUN_STARTED and a terminal event (RUN_COMPLETED / RUN_FAILED) are both required to measure duration.';
  else {
    const d = (Date.parse(terminal.reportedAt) - Date.parse(start.reportedAt)) / 1000;
    if (!Number.isFinite(d) || d < 0) duration.reason = 'The source-reported end timestamp precedes the start timestamp; duration is not calculated.';
    else duration.value = d;
  }
  const usage = terminal && terminal.usage ? terminal.usage : null;
  /** @param {string} key @param {number | null} threshold @param {{ value: number | null, reason: string | null, basis: string, counted: boolean, extra?: Record<string, any> }} m */
  const limit = (key, threshold, m) => {
    const base = { findingKey: `LIM:${key}`, category: 'EXECUTION_LIMIT', checkCode: key, ruleRef: `limits.${key}` };
    if (threshold === null) { push({ ...base, outcome: 'NOT_APPLICABLE', measured: m.value, reason: 'No limit is configured for this measure.', detail: { basis: m.basis, ...(m.extra ?? {}) } }); return; }
    if (m.value === null) { push({ ...base, outcome: 'INSUFFICIENT_EVIDENCE', threshold, reason: /** @type {string} */ (m.reason), detail: { basis: m.basis, ...(m.extra ?? {}) } }); return; }
    if (m.value > threshold) { push({ ...base, outcome: 'POLICY_VIOLATION', measured: m.value, threshold, reason: `Recorded execution limit exceeded: ${m.value} > ${threshold} (${m.basis}).${m.counted && !complete ? ' The trace is incomplete, so the recorded count is a lower bound.' : ''}`, detail: { basis: m.basis, comparison: 'measured > threshold', ...(m.extra ?? {}) } }); return; }
    if (!complete) { push({ ...base, outcome: 'INSUFFICIENT_EVIDENCE', measured: m.value, threshold, reason: `Recorded value ${m.value} ≤ ${threshold}, but the trace is ${trace.state}: missing events may exceed the limit, so it is not reported as within the limit.`, detail: { basis: m.basis, ...(m.extra ?? {}) } }); return; }
    push({ ...base, outcome: 'POLICY_CONFORMANT', measured: m.value, threshold, reason: `Recorded value ${m.value} ≤ configured limit ${threshold} (${m.basis}).`, detail: { basis: m.basis, comparison: 'measured ≤ threshold', ...(m.extra ?? {}) } });
  };
  limit('TOOL_CALLS', lim.maxToolCalls, { value: counts.toolCallsObserved, reason: null, basis: 'count of TOOL_CALL_OBSERVED events', counted: true });
  limit('AGENT_STEPS', lim.maxAgentSteps, { value: counts.agentSteps, reason: null, basis: 'count of AGENT_STEP_RECORDED events', counted: true });
  limit('DELEGATION_DEPTH', lim.maxDelegationDepth, { value: maxDepth, reason: null, basis: 'longest recorded delegation chain (root agent = depth 0)', counted: true });
  limit('RUN_DURATION_SECONDS', lim.maxRunDurationSeconds, { value: duration.value, reason: duration.reason, basis: 'terminal minus RUN_STARTED, source-reported timestamps (not verified)', counted: false });
  limit('REPORTED_TOKENS', lim.maxReportedTokens, { value: usage && usage.reportedTokens !== null ? usage.reportedTokens : null, reason: 'No token count was reported on the terminal event; missing token data is never estimated.', basis: 'externally reported token total on the terminal event (not verified)', counted: false });
  {
    const c = usage ? usage.reportedCost : null, cfg = lim.maxReportedCost;
    const mismatch = cfg !== null && c !== null && c.currency !== cfg.currency;
    limit('REPORTED_COST', cfg ? cfg.amount : null, { value: c && !mismatch ? c.amount : null, basis: 'externally reported cost on the terminal event (not verified; no currency conversion)', counted: false,
      reason: mismatch ? `Reported cost currency ${c ? c.currency : ''} differs from the configured budget currency ${cfg ? cfg.currency : ''}; no conversion is performed.` : 'No cost was reported on the terminal event; missing cost data is never fabricated.',
      extra: { currency: cfg ? cfg.currency : c ? c.currency : null, reportedCurrency: c ? c.currency : null } });
  }

  // ---- F. trace completeness --------------------------------------------------------------------------------
  push({ findingKey: 'TRACE:COMPLETENESS', category: 'TRACE_COMPLETENESS', checkCode: trace.state, outcome: complete ? 'POLICY_CONFORMANT' : 'INSUFFICIENT_EVIDENCE', ruleRef: 'traceCompleteness',
    reason: complete ? `Recorded trace is structurally complete (${trace.state === 'FAILED_RECORDED' ? 'the source recorded a failure' : 'RUN_STARTED, contiguous sequence numbers and RUN_COMPLETED were recorded'}). A recorded successful outcome remains an unverified source claim.`
      : `Execution trace ${trace.state === 'INVALID' ? 'invalid' : 'incomplete'}: ${trace.issues.filter((i) => !NOTE_ISSUES.has(i.issue)).map((i) => i.issue).join(', ')}. It is not reported as passing and missing events are not inferred.`,
    detail: { state: trace.state, issues: trace.issues, alertable: policy.alertOnIncompleteTrace } });

  // ---- overall: never passing for an incomplete / invalid trace ---------------------------------------------
  const has = (/** @type {string} */ o) => findings.some((f) => f.outcome === o);
  const overallOutcome = has('POLICY_VIOLATION') ? 'POLICY_VIOLATION' : !complete || has('INSUFFICIENT_EVIDENCE') ? 'INSUFFICIENT_EVIDENCE' : has('APPROVAL_EVIDENCE_UNVERIFIED') ? 'APPROVAL_EVIDENCE_UNVERIFIED' : 'POLICY_CONFORMANT';
  const byCategory = Object.fromEntries(FINDING_CATEGORIES.map((c) => [c, Object.fromEntries(OUTCOMES.map((o) => [o, findings.filter((f) => f.category === c && f.outcome === o).length]))]));
  return {
    calculationVersion: CALCULATION_VERSION, ruleVersions: RULE_VERSIONS, traceState: trace.state, traceIssues: trace.issues, overallOutcome, counts,
    durationSeconds: duration.value, durationBasis: duration.label, reportedUsage: usage, findings, byCategory, delegations,
    orderedEventIds: ordered.map((e) => e.eventId), wouldBlockCount: findings.filter((f) => f.wouldBlock).length,
  };
}

/**
 * Compare a CURRENT evaluation with a recorded REFERENCE evaluation. Only compatible pairs (same root agent, same
 * effective configuration digest, same calculation version) are compared; otherwise the reasons are returned and no
 * comparison is made. Comparison is by check code (events of two runs are different events).
 * @param {Record<string, any>} current @param {Record<string, any> | null} reference
 */
export function compareEvaluations(current, reference) {
  if (!reference) return { status: 'NO_REFERENCE', reasons: ['No recorded reference run has been evaluated for this agent.'], rows: [] };
  const reasons = [];
  if (reference.agentId !== current.agentId) reasons.push('Different root agent.');
  if (reference.calculationVersion !== current.calculationVersion) reasons.push(`Different calculation version (${reference.calculationVersion} vs ${current.calculationVersion}).`);
  if (reference.effectiveConfigSha256 !== current.effectiveConfigSha256) reasons.push(`Different effective configuration (agent r${reference.agentRevision} / policy r${reference.policyRevision} / catalog r${reference.catalogRevision} vs agent r${current.agentRevision} / policy r${current.policyRevision} / catalog r${current.catalogRevision}).`);
  if (reasons.length) return { status: 'INCOMPATIBLE', reasons, rows: [] };
  const tally = (/** @type {any[]} */ fs) => { /** @type {Map<string, { category: string, violation: number, conformant: number, unverified: number, insufficient: number }>} */ const m = new Map();
    for (const f of fs) { const k = `${f.category}:${f.checkCode}`; const r = m.get(k) ?? { category: f.category, violation: 0, conformant: 0, unverified: 0, insufficient: 0 };
      if (f.outcome === 'POLICY_VIOLATION') r.violation++; else if (f.outcome === 'POLICY_CONFORMANT') r.conformant++; else if (f.outcome === 'APPROVAL_EVIDENCE_UNVERIFIED') r.unverified++; else if (f.outcome === 'INSUFFICIENT_EVIDENCE') r.insufficient++;
      m.set(k, r); } return m; };
  const a = tally(current.findings ?? []), b = tally(reference.findings ?? []);
  const rows = [...new Set([...a.keys(), ...b.keys()])].sort().map((k) => {
    const c = a.get(k) ?? null, r = b.get(k) ?? null;
    const change = !r ? 'NOT_IN_REFERENCE' : !c ? 'NOT_IN_CURRENT' : c.violation > 0 && r.violation === 0 ? 'NEW_VIOLATIONS' : c.violation === 0 && r.violation > 0 ? 'NO_VIOLATIONS_NOW' : c.violation !== r.violation ? 'CHANGED' : 'UNCHANGED';
    return { key: k, category: (c ?? r)?.category, current: c, reference: r, change };
  });
  return { status: 'COMPATIBLE', reasons: [], rows, counts: { current: current.counts, reference: reference.counts } };
}
