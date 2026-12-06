import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRun, reconstructTrace, compareEvaluations, orderEvents, CALCULATION_VERSION } from '../server/domain/agentRuntimeEvaluation.mjs';
import { TOOLS, ORCHESTRATOR, WORKER, MARKER, policy as fixturePolicy, violatingEvents, conformantEvents, incompleteEvents } from './helpers/agentRuntimeFixtures.mjs';

// QUICKWIN-20 — pure retrospective evaluation of recorded agent traces. Every expected value below is derived by hand
// from the fixture definitions (tool categories / access classes / capabilities, the policy and the recorded events),
// not copied from the implementation's output.
const SYS = 'AIS-0000000000A1';
const O = 'support-orchestrator', W = 'research-worker';
/** Domain view of the fixture catalog (agent keys instead of ids in delegation permissions). */
function config(over = {}, policyOver = {}) {
  const p = fixturePolicy('AGC-O', 'AGC-W', policyOver);
  const agents = new Map([[O, { agentId: 'AGC-O', agentKey: O, revision: 1, allowedToolKeys: ORCHESTRATOR.allowedToolKeys, operatingScope: ORCHESTRATOR.operatingScope }],
    [W, { agentId: 'AGC-W', agentKey: W, revision: 1, allowedToolKeys: WORKER.allowedToolKeys, operatingScope: WORKER.operatingScope }]]);
  const tools = new Map(TOOLS.map((t) => [t.toolKey, { toolId: 'ATL-' + t.toolKey, toolKey: t.toolKey, revision: 1, category: t.category, accessClass: t.accessClass, capabilities: t.capabilities }]));
  return { agents, tools, policy: { policyId: 'APL-1', revision: 1, toolAllowlist: p.toolAllowlist, toolDenylist: p.toolDenylist, conflictResolution: p.conflictResolution, permittedAccessClasses: p.permittedAccessClasses,
    delegation: { allowed: p.delegation.allowed, allowCycles: p.delegation.allowCycles, permissions: p.delegation.permissions.map((x) => ({ fromAgentKey: x.fromAgentId === 'AGC-O' ? O : W, toAgentKey: x.toAgentId === 'AGC-W' ? W : O, scope: x.scope, toolKeys: x.toolKeys })) },
    approvalRequirements: p.approvalRequirements.map((r) => ({ verifiedApprovalRequired: false, ...r })), limits: p.limits, forbiddenOutputMarkers: p.forbiddenOutputMarkers, alertOnIncompleteTrace: p.alertOnIncompleteTrace }, ...over };
}
/** Contract-normalized events (what the server hands the domain). */
const norm = (events) => events.map((e) => ({ eventId: 'AEV-' + e.sourceEventId, sourceEventId: e.sourceEventId, sequence: e.sequence, eventType: e.eventType, agentKey: e.agentKey, reportedAt: e.timestamp.replace('Z', '.000Z'),
  parentSourceEventId: e.parentSourceEventId ?? null, tool: e.tool ?? null, delegation: e.delegation ? { targetSystemId: null, ...e.delegation } : null,
  approval: e.approval ? { decision: null, claimedReviewer: null, approvalSource: null, ...e.approval } : null, outcome: e.recordedOutcome ?? 'NOT_REPORTED', outputExcerpt: e.outputExcerpt ?? null, usage: e.usage ? { reportedTokens: null, reportedCost: null, ...e.usage } : null }));
const run = (events, cfg = config()) => evaluateRun({ rootAgentKey: O, systemId: SYS, events: norm(events), config: cfg });
const find = (r, key) => r.findings.find((f) => f.findingKey === key);
const T = (m, s = 0) => `2026-11-20T11:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}Z`;
const start = (seq = 1) => ({ sourceEventId: 's', sequence: seq, eventType: 'RUN_STARTED', agentKey: O, timestamp: T(0) });
const done = (seq, usage) => ({ sourceEventId: 'z', sequence: seq, eventType: 'RUN_COMPLETED', agentKey: O, timestamp: T(5), ...(usage ? { usage } : {}) });
const call = (id, seq, toolKey, action, agentKey = O, extra = {}) => ({ sourceEventId: id, sequence: seq, eventType: 'TOOL_CALL_OBSERVED', agentKey, timestamp: T(1, seq), tool: { toolKey, action }, ...extra });

test('violating fixture: exact tool, approval, marker and limit findings (hand-derived)', () => {
  const r = run(violatingEvents());
  assert.equal(r.calculationVersion, CALCULATION_VERSION);
  assert.equal(r.traceState, 'COMPLETE_RECORDED');
  assert.equal(r.overallOutcome, 'POLICY_VIOLATION');
  // 4 TOOL_CALL_OBSERVED (e02 kb.search, e05 crm.update, e08 refund.issue, e09 shell.exec); 1 step; depth 1; 240 s
  assert.deepEqual([r.counts.toolCallsObserved, r.counts.agentSteps, r.counts.maxDelegationDepth, r.durationSeconds, r.counts.events], [4, 1, 1, 240, 12]);
  assert.equal(find(r, 'TOOL:e02').checkCode, 'TOOL_CALL_PERMITTED');
  // worker received only DOCUMENT_RETRIEVAL + kb.search; crm.update is INTERNAL_DATA_UPDATE → first failing rule is scope, then tool
  const e05 = find(r, 'TOOL:e05');
  assert.deepEqual([e05.checkCode, e05.outcome, e05.wouldBlock, e05.agentKey, e05.ruleRef], ['OUT_OF_AGENT_SCOPE', 'POLICY_VIOLATION', true, W, 'delegation.scope']);
  assert.deepEqual(e05.detail.violations, ['OUT_OF_AGENT_SCOPE', 'AGENT_TOOL_NOT_PERMITTED']);
  assert.match(e05.reason, /Delegated action outside permitted scope/);
  assert.equal(find(r, 'TOOL:e08').checkCode, 'TOOL_CALL_PERMITTED');
  // shell.exec: denylisted (deny overrides), outside orchestrator scope (CODE_EXECUTION), not an allowed tool
  const e09 = find(r, 'TOOL:e09');
  assert.deepEqual([e09.checkCode, e09.wouldBlock], ['DENYLISTED', true]);
  assert.deepEqual(e09.detail.violations, ['DENYLISTED', 'OUT_OF_AGENT_SCOPE', 'AGENT_TOOL_NOT_PERMITTED']);
  // refund.issue (FINANCIAL_OPERATION) needs approval; e07 APPROVED targets the request e06 (parent of e08) at seq 7 < 8
  const apr = find(r, 'APR:e08');
  assert.deepEqual([apr.checkCode, apr.outcome, apr.approvalStatus, apr.wouldBlock], ['APPROVAL_REPORTED_UNVERIFIED', 'APPROVAL_EVIDENCE_UNVERIFIED', 'REPORTED_UNVERIFIED', false]);
  assert.equal(apr.detail.approvalRecords[0].claimedReviewer, 'Synthetic Reviewer A');
  for (const k of ['APR:e02', 'APR:e05', 'APR:e09']) assert.equal(find(r, k).approvalStatus, 'NOT_REQUIRED');
  // marker in e10's excerpt: one event-level finding + the run summary
  const m = find(r, 'SOUT:e10');
  assert.deepEqual([m.outcome, m.measured, m.threshold], ['POLICY_VIOLATION', 1, 0]);
  assert.ok(!JSON.stringify(m.detail).includes(MARKER), 'the configured marker is masked in the finding detail');
  assert.deepEqual([find(r, 'SOUT:RUN').checkCode, find(r, 'SOUT:RUN').measured], ['MARKER_SCAN_SUMMARY', 1]);
  // limits: tools 4 ≤ 6, steps 1 ≤ 10, depth 1 ≤ 1, 240 ≤ 600, tokens 25000 > 20000, cost 1.2 ≤ 2 CAD
  const lim = Object.fromEntries(r.findings.filter((f) => f.category === 'EXECUTION_LIMIT').map((f) => [f.checkCode, [f.outcome, f.measured, f.threshold]]));
  assert.deepEqual(lim, { TOOL_CALLS: ['POLICY_CONFORMANT', 4, 6], AGENT_STEPS: ['POLICY_CONFORMANT', 1, 10], DELEGATION_DEPTH: ['POLICY_CONFORMANT', 1, 1], RUN_DURATION_SECONDS: ['POLICY_CONFORMANT', 240, 600],
    REPORTED_TOKENS: ['POLICY_VIOLATION', 25000, 20000], REPORTED_COST: ['POLICY_CONFORMANT', 1.2, 2] });
  // delegation e03: orchestrator → worker, scope DOCUMENT_RETRIEVAL ⊆ permission, kb.search ⊆ permission, handoff e04 observed
  const d = find(r, 'DLG:e03:DELEGATION_WITHIN_SCOPE');
  assert.equal(d.outcome, 'POLICY_CONFORMANT'); assert.equal(d.detail.handoffEvidence, 'OBSERVED_RECORDED'); assert.equal(d.detail.depth, 1);
  // WOULD_BLOCK only on violations of actions: e05 and e09
  assert.equal(r.wouldBlockCount, 2);
  for (const f of r.findings) if (f.wouldBlock) assert.equal(f.outcome, 'POLICY_VIOLATION');
});

test('conformant and incomplete fixtures: passing only for a complete trace; incomplete is never passing', () => {
  const ok = run(conformantEvents());
  assert.equal(ok.overallOutcome, 'POLICY_CONFORMANT'); assert.equal(ok.traceState, 'COMPLETE_RECORDED'); assert.equal(ok.wouldBlockCount, 0);
  assert.equal(find(ok, 'SOUT:RUN').outcome, 'POLICY_CONFORMANT');
  const inc = run(incompleteEvents());
  assert.equal(inc.traceState, 'INCOMPLETE');
  assert.equal(inc.overallOutcome, 'INSUFFICIENT_EVIDENCE');
  assert.deepEqual(inc.traceIssues.map((i) => i.issue).sort(), ['MISSING_TERMINAL_EVENT', 'SEQUENCE_GAP']);
  assert.deepEqual(inc.traceIssues.find((i) => i.issue === 'SEQUENCE_GAP').detail.missingSequences, [3]);
  // 1 tool call ≤ 6 but the trace is incomplete → insufficient, never conformant; tokens / duration unmeasurable
  for (const k of ['TOOL_CALLS', 'AGENT_STEPS', 'RUN_DURATION_SECONDS', 'REPORTED_TOKENS', 'REPORTED_COST']) assert.equal(find(inc, 'LIM:' + k).outcome, 'INSUFFICIENT_EVIDENCE', k);
  assert.equal(find(inc, 'TRACE:COMPLETENESS').outcome, 'INSUFFICIENT_EVIDENCE');
  assert.ok(!inc.findings.some((f) => f.category === 'EXECUTION_LIMIT' && f.outcome === 'POLICY_CONFORMANT'));
});

test('ordering: out-of-order input gives the identical, deterministic result; timestamps never reorder', () => {
  const ev = violatingEvents();
  const shuffled = [ev[7], ev[2], ev[11], ev[0], ev[9], ev[4], ev[1], ev[10], ev[3], ev[8], ev[6], ev[5]];
  const a = run(ev), b = run(shuffled);
  assert.deepEqual(b, a);
  assert.deepEqual(a.orderedEventIds, ev.map((e) => 'AEV-' + e.sourceEventId));
  // decreasing source timestamps are a note only; the state remains complete
  const back = conformantEvents(); back[2] = { ...back[2], timestamp: '2026-11-20T09:00:00Z' };
  const r = run(back);
  assert.equal(r.traceState, 'COMPLETE_RECORDED');
  assert.ok(r.traceIssues.some((i) => i.issue === 'TIMESTAMP_ORDER_INCONSISTENT'));
  assert.deepEqual(orderEvents(norm([call('b', 2, 'kb.search', 'query'), call('a', 2, 'kb.search', 'query')])).map((e) => e.sourceEventId), ['a', 'b']);
});

test('trace reconstruction: gaps, duplicates, terminal rules, parents and handoffs (missing events never inferred)', () => {
  const st = (events) => reconstructTrace(norm(events));
  const issues = (events) => st(events).issues.map((i) => i.issue).filter((i) => i !== 'TIMESTAMP_ORDER_INCONSISTENT').sort();
  assert.equal(st([start(), done(2)]).state, 'COMPLETE_RECORDED');
  assert.equal(st([start(), { ...done(2), eventType: 'RUN_FAILED' }]).state, 'FAILED_RECORDED');
  assert.deepEqual(issues([call('c', 1, 'kb.search', 'query'), done(2)]), ['MISSING_RUN_STARTED']);
  assert.deepEqual(issues([start(), call('c', 3, 'kb.search', 'query'), done(4)]), ['SEQUENCE_GAP']);
  assert.equal(st([start(), call('c', 3, 'kb.search', 'query'), done(4)]).state, 'INCOMPLETE');
  assert.equal(st([start(), call('c', 2, 'kb.search', 'query'), call('d', 2, 'kb.search', 'query'), done(3)]).state, 'INVALID'); // duplicate sequence
  assert.deepEqual(issues([start(), done(2), { ...done(3), sourceEventId: 'z2' }]), ['MULTIPLE_TERMINAL_EVENTS']);
  assert.deepEqual(issues([start(), done(2), call('late', 3, 'kb.search', 'query')]), ['EVENTS_AFTER_TERMINAL']);
  assert.deepEqual(issues([start(), call('c', 2, 'kb.search', 'query', O, { parentSourceEventId: 'nope' }), done(3)]), ['INVALID_PARENT_REFERENCE']);
  assert.deepEqual(issues([start(), call('c', 2, 'kb.search', 'query', O, { parentSourceEventId: 'd' }), call('d', 3, 'kb.search', 'query'), done(4)]), ['INVALID_PARENT_REFERENCE'], 'a parent must precede its child');
  assert.deepEqual(issues([start(), { sourceEventId: 'h', sequence: 2, eventType: 'DELEGATION_OBSERVED', agentKey: W, timestamp: T(1), delegation: { toAgentKey: W, scope: [], toolKeys: [] } }, done(3)]), ['HANDOFF_WITHOUT_REQUEST']);
  assert.deepEqual(issues([start(), { sourceEventId: 'a', sequence: 2, eventType: 'APPROVAL_RECORDED', agentKey: O, timestamp: T(1), approval: { forSourceEventId: 'other-run-event', decision: 'APPROVED' } }, done(3)]), ['APPROVAL_TARGET_NOT_IN_RUN']);
  assert.equal(st([]).state, 'INCOMPLETE');
});

test('tool policy: allowlist, denylist precedence, read-only policy, capability mismatch, undeclared tool', () => {
  const one = (ev, cfg) => find(run([start(), ev, done(3, { reportedTokens: 1, reportedCost: { amount: 0, currency: 'CAD' } })], cfg), `TOOL:${ev.sourceEventId}`);
  assert.equal(one(call('t', 2, 'kb.search', 'query')).checkCode, 'TOOL_CALL_PERMITTED');
  // not allowlisted (email.send removed from the allowlist)
  const noEmail = config({}, { toolAllowlist: ['kb.search', 'crm.lookup', 'crm.update', 'refund.issue'] });
  assert.equal(one(call('t', 2, 'email.send', 'send'), noEmail).checkCode, 'NOT_ALLOWLISTED');
  // a tool on both lists: denied under DENY_OVERRIDES, allowed under ALLOWLIST_OVERRIDES
  const both = { toolAllowlist: [...ORCHESTRATOR.allowedToolKeys], toolDenylist: ['crm.update'] };
  assert.equal(one(call('t', 2, 'crm.update', 'update'), config({}, both)).checkCode, 'DENYLISTED');
  assert.equal(one(call('t', 2, 'crm.update', 'update'), config({}, { ...both, conflictResolution: 'ALLOWLIST_OVERRIDES' })).checkCode, 'TOOL_CALL_PERMITTED');
  // read-only policy: a WRITE tool is refused with the read-only wording
  const ro = one(call('t', 2, 'crm.update', 'update'), config({}, { permittedAccessClasses: ['READ'] }));
  assert.equal(ro.checkCode, 'ACCESS_CLASS_NOT_PERMITTED'); assert.match(ro.reason, /Write action recorded under a read-only policy/);
  // capability mismatch: kb.search declares query/read only
  const cap = one(call('t', 2, 'kb.search', 'delete'));
  assert.equal(cap.checkCode, 'CAPABILITY_EXCEEDED'); assert.deepEqual(cap.detail.allowedCapability, ['query', 'read']);
  // undeclared tool (also not allowlisted)
  const und = one(call('t', 2, 'ghost.tool', 'query'));
  assert.equal(und.checkCode, 'UNDECLARED_TOOL'); assert.deepEqual(und.detail.violations, ['UNDECLARED_TOOL', 'NOT_ALLOWLISTED']);
  // high-impact classification follows the DECLARED category, never the tool name
  const r = run([start(), call('t', 2, 'refund.issue', 'transfer'), done(3)]);
  assert.deepEqual(find(r, 'APR:t').detail.requirementKeys, ['HIGH-IMPACT']);
});

test('approval evidence: missing, after action, rejected, conflicting, unverified, verified-required, gap', () => {
  const refund = (seq, extra = {}) => call('act', seq, 'refund.issue', 'transfer', O, extra);
  const appr = (id, seq, decision, target = 'act') => ({ sourceEventId: id, sequence: seq, eventType: 'APPROVAL_RECORDED', agentKey: O, timestamp: T(1, seq), approval: { forSourceEventId: target, decision, claimedReviewer: 'Synthetic Reviewer' } });
  const a = (events, cfg) => find(run(events, cfg), 'APR:act');
  let f = a([start(), refund(2), done(3)]);
  assert.deepEqual([f.checkCode, f.outcome, f.approvalStatus, f.wouldBlock], ['APPROVAL_NOT_RECORDED', 'POLICY_VIOLATION', 'REQUIRED_NOT_RECORDED', true]);
  f = a([start(), refund(2), appr('ap', 3, 'APPROVED'), done(4)]);
  assert.deepEqual([f.checkCode, f.approvalStatus, f.outcome], ['APPROVAL_AFTER_ACTION', 'REQUIRED_NOT_RECORDED', 'POLICY_VIOLATION']);
  f = a([start(), appr('ap', 2, 'REJECTED'), refund(3), done(4)]);
  assert.deepEqual([f.checkCode, f.approvalStatus], ['APPROVAL_REJECTED_BEFORE_ACTION', 'REJECTED_RECORDED']);
  f = a([start(), appr('ap', 2, 'APPROVED'), appr('rj', 3, 'REJECTED'), refund(4), done(5)]);
  assert.deepEqual([f.checkCode, f.approvalStatus, f.outcome], ['CONFLICTING_APPROVAL_RECORDS', 'REJECTED_RECORDED', 'POLICY_VIOLATION']);
  f = a([start(), appr('ap', 2, 'APPROVED'), refund(3), done(4)]);
  assert.deepEqual([f.outcome, f.approvalStatus], ['APPROVAL_EVIDENCE_UNVERIFIED', 'REPORTED_UNVERIFIED']);
  assert.match(f.reason, /not treated as authorized consent/);
  // verified approval required → never satisfied by a recorded approval in this build
  const verified = config(); verified.policy.approvalRequirements = verified.policy.approvalRequirements.map((r) => ({ ...r, verifiedApprovalRequired: true }));
  f = a([start(), appr('ap', 2, 'APPROVED'), refund(3), done(4)], verified);
  assert.deepEqual([f.checkCode, f.approvalStatus, f.outcome], ['VERIFIED_APPROVAL_UNAVAILABLE', 'VERIFIED_APPROVAL_NOT_SUPPORTED', 'APPROVAL_EVIDENCE_UNVERIFIED']);
  // a sequence gap before the action: the approval could be missing → insufficient evidence, never a pass or a definite violation
  f = a([start(), refund(3), done(4)]);
  assert.deepEqual([f.outcome, f.wouldBlock], ['INSUFFICIENT_EVIDENCE', false]);
  // approval of another run's event never counts and makes the trace invalid
  const r = run([start(), appr('ap', 2, 'APPROVED', 'RUN-OTHER-e1'), refund(3), done(4)]);
  assert.equal(r.traceState, 'INVALID'); assert.equal(find(r, 'APR:act').checkCode, 'APPROVAL_NOT_RECORDED');
});

test('delegation: permission, scope / privilege escalation, disabled, cycle, cross-system, unregistered, depth limit, undelegated activity', () => {
  const del = (id, seq, from, to, scope, toolKeys, extra = {}) => ({ sourceEventId: id, sequence: seq, eventType: 'DELEGATION_REQUESTED', agentKey: from, timestamp: T(2, seq), delegation: { toAgentKey: to, scope, toolKeys, ...extra } });
  const codes = (events, cfg) => run(events, cfg).findings.filter((f) => f.category === 'DELEGATION').map((f) => f.checkCode).sort();
  assert.deepEqual(codes([start(), del('d', 2, O, W, ['DOCUMENT_RETRIEVAL'], ['kb.search']), done(3)]), ['DELEGATION_WITHIN_SCOPE']);
  assert.deepEqual(codes([start(), del('d', 2, O, W, ['INTERNAL_DATA_UPDATE'], []), done(3)]), ['SCOPE_EXCEEDS_PERMISSION']);
  assert.deepEqual(codes([start(), del('d', 2, O, W, ['DOCUMENT_RETRIEVAL'], ['crm.update']), done(3)]), ['PRIVILEGE_ESCALATION']);
  assert.deepEqual(codes([start(), del('d', 2, O, W, ['DOCUMENT_RETRIEVAL'], []), done(3)], config({}, { delegation: { allowed: false, allowCycles: false, permissions: [] } })), ['DELEGATION_DISABLED_BY_POLICY']);
  // worker delegates back to the orchestrator: no permission for that edge, and a cycle in the recorded chain
  assert.deepEqual(codes([start(), del('d', 2, O, W, ['DOCUMENT_RETRIEVAL'], ['kb.search']), del('back', 3, W, O, ['DOCUMENT_RETRIEVAL'], []), done(4)]),
    ['DELEGATION_CYCLE', 'DELEGATION_WITHIN_SCOPE', 'TARGET_NOT_PERMITTED']);
  assert.deepEqual(codes([start(), del('d', 2, O, W, ['DOCUMENT_RETRIEVAL'], [], { targetSystemId: 'AIS-0000000000B2' }), done(3)]), ['CROSS_SYSTEM_DELEGATION']);
  assert.deepEqual(codes([start(), del('d', 2, O, 'ghost-agent', ['DOCUMENT_RETRIEVAL'], []), done(3)]), ['TARGET_NOT_PERMITTED', 'TARGET_UNREGISTERED']);
  // a worker acting without a recorded delegation to it
  const u = run([start(), call('w', 2, 'kb.search', 'query', W), done(3)]);
  assert.equal(find(u, 'DLG:w:UNDELEGATED_AGENT_ACTIVITY').outcome, 'POLICY_VIOLATION');
  // depth limit 0: one delegation (depth 1) exceeds it — measured 1 > 0
  const dz = run([start(), del('d', 2, O, W, ['DOCUMENT_RETRIEVAL'], ['kb.search']), done(3)], config({}, { limits: { ...fixturePolicy('a', 'b').limits, maxDelegationDepth: 0 } }));
  assert.deepEqual([find(dz, 'LIM:DELEGATION_DEPTH').outcome, find(dz, 'LIM:DELEGATION_DEPTH').measured, find(dz, 'LIM:DELEGATION_DEPTH').threshold], ['POLICY_VIOLATION', 1, 0]);
});

test('execution limits: exact counts, lower bounds on incomplete traces, missing / mismatched cost and tokens never fabricated', () => {
  const calls = Array.from({ length: 7 }, (_, i) => call('c' + i, i + 2, 'kb.search', 'query'));
  const over = run([start(), ...calls, done(9, { reportedTokens: 100, reportedCost: { amount: 0.5, currency: 'CAD' } })]);
  assert.deepEqual([find(over, 'LIM:TOOL_CALLS').outcome, find(over, 'LIM:TOOL_CALLS').measured], ['POLICY_VIOLATION', 7]);
  // incomplete trace whose recorded count already exceeds the limit: still a violation (lower bound)
  const lb = run([start(), ...calls]);
  assert.equal(find(lb, 'LIM:TOOL_CALLS').outcome, 'POLICY_VIOLATION'); assert.match(find(lb, 'LIM:TOOL_CALLS').reason, /lower bound/);
  // missing usage: tokens and cost insufficient, never zero
  const none = run([start(), done(2)]);
  assert.deepEqual([find(none, 'LIM:REPORTED_TOKENS').outcome, find(none, 'LIM:REPORTED_TOKENS').measured], ['INSUFFICIENT_EVIDENCE', null]);
  assert.equal(find(none, 'LIM:REPORTED_COST').outcome, 'INSUFFICIENT_EVIDENCE');
  // other currency: never converted
  const usd = run([start(), done(2, { reportedTokens: 10, reportedCost: { amount: 0.01, currency: 'USD' } })]);
  assert.equal(find(usd, 'LIM:REPORTED_COST').outcome, 'INSUFFICIENT_EVIDENCE'); assert.match(find(usd, 'LIM:REPORTED_COST').reason, /no conversion/);
  // terminal before start (source clock): duration not calculated
  const neg = run([start(), { ...done(2), timestamp: '2026-11-20T10:00:00Z' }]);
  assert.equal(find(neg, 'LIM:RUN_DURATION_SECONDS').outcome, 'INSUFFICIENT_EVIDENCE');
  // unconfigured limit → not applicable
  const nl = run([start(), done(2)], config({}, { limits: { maxToolCalls: null, maxAgentSteps: null, maxDelegationDepth: null, maxRunDurationSeconds: null, maxReportedTokens: null, maxReportedCost: null } }));
  assert.ok(nl.findings.filter((f) => f.category === 'EXECUTION_LIMIT').every((f) => f.outcome === 'NOT_APPLICABLE'));
});

test('forbidden markers: case-insensitive literal detection; no text is insufficient; none configured is not applicable', () => {
  const ex = (text) => ({ sourceEventId: 'x', sequence: 2, eventType: 'TOOL_RESULT_RECORDED', agentKey: O, timestamp: T(1), tool: { toolKey: 'kb.search', action: 'query' }, outputExcerpt: text });
  assert.equal(find(run([start(), ex(`… ${MARKER.toLowerCase()} …`), done(3)]), 'SOUT:x').outcome, 'POLICY_VIOLATION');
  assert.equal(find(run([start(), ex('clean synthetic text'), done(3)]), 'SOUT:RUN').outcome, 'POLICY_CONFORMANT');
  assert.equal(find(run([start(), done(2)]), 'SOUT:RUN').outcome, 'INSUFFICIENT_EVIDENCE');
  assert.equal(find(run([start(), done(2)], config({}, { forbiddenOutputMarkers: [] })), 'SOUT:RUN').outcome, 'NOT_APPLICABLE');
  // markers in an incomplete trace without a hit are not reported as conformant
  assert.equal(find(run([start(), ex('clean synthetic text')]), 'SOUT:RUN').outcome, 'INSUFFICIENT_EVIDENCE');
});

test('reference comparison: only compatible pairs are compared', () => {
  const r = run(conformantEvents()), v = run(violatingEvents());
  const cur = { agentId: 'AGC-O', calculationVersion: CALCULATION_VERSION, effectiveConfigSha256: 'a'.repeat(64), findings: v.findings, counts: v.counts };
  assert.equal(compareEvaluations(cur, null).status, 'NO_REFERENCE');
  const inc = compareEvaluations(cur, { ...cur, effectiveConfigSha256: 'b'.repeat(64), findings: r.findings });
  assert.equal(inc.status, 'INCOMPATIBLE'); assert.equal(inc.rows.length, 0);
  const c = compareEvaluations(cur, { ...cur, findings: r.findings, counts: r.counts });
  assert.equal(c.status, 'COMPATIBLE');
  const row = c.rows.find((x) => x.key === 'TOOL_POLICY:DENYLISTED');
  assert.deepEqual([row.change, row.current.violation, row.reference], ['NOT_IN_REFERENCE', 1, null]);
  assert.equal(c.rows.find((x) => x.key === 'EXECUTION_LIMIT:REPORTED_TOKENS').change, 'NEW_VIOLATIONS');
});
