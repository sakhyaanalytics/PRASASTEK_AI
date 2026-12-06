import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agtPath, isFinding, isEvaluation, isEvent, isRun, classifyAgtEvaluateOutcome, classifyAgtRunDetailOutcome, classifyAgtSaveOutcome, classifyAgtMonitoringOutcome, parseTraceUpload, formatValue, findingsByCategory,
  findingsForEvent, outcomeTone, checkLabel, RETROSPECTIVE_LABEL, CATEGORY_LABELS, OUTCOME_LABELS, OVERALL_LABELS, APPROVAL_LABELS, STATUS_LABELS, TRACE_LABELS, RETROSPECTIVE_NOTE, APPROVAL_NOTE, REGISTRATION_NOTE,
  RECORDED_NOTE, OBSERVATIONAL_NOTE, UPLOAD_MAX_CHARS,
} from '../src/agentRuntimeClient.mjs';
import { CATEGORY_LABELS as ALERT_CATEGORIES, SOURCE_LABELS, SECTION_LABELS, contextFacts } from '../src/governanceAlertClient.mjs';
import { violatingEvents, conformantEvents, incompleteEvents } from './helpers/agentRuntimeFixtures.mjs';

// QUICKWIN-20 — agentic runtime client helpers: strict response shapes (WOULD_BLOCK only on a violation; approvals never
// verified; a limit outcome must agree with measured vs threshold; an incomplete trace can never pass; overall outcome
// follows the stated precedence; actors unverified; the boundary states nothing is enforced / executed / approved),
// precise wording without unsupported claims, trace-upload previews that only count, and the GMR-AGT alert labels.

const SYS = 'AIS-00000000AAAA';
const AT = '2026-11-20T10:05:00.000Z';
const SHA = 'a'.repeat(64);
const EVAL = 'AEL-0000000000000001', RUN = 'ARN-0000000000000001', EVT = 'AEV-0000000000000001';
const BOUNDARY = { boundary: { authorizationStatus: 'UNKNOWN', runtimeEnforcement: 'NONE', toolExecutionEffect: 'NONE', approvalVerification: 'NOT_SUPPORTED', agentApprovalEffect: 'NONE' } };
const finding = (over = {}) => ({ evaluationId: EVAL, runId: RUN, agentId: 'AGC-0000000000000001', policyId: 'APL-0000000000000001', policyRevision: 1, role: 'CURRENT', findingKey: 'TOOL:e09', category: 'TOOL_POLICY',
  checkCode: 'DENYLISTED', outcome: 'POLICY_VIOLATION', wouldBlock: true, approvalStatus: null, eventId: EVT, sourceEventId: 'e09', toolKey: 'shell.exec', agentKey: 'support-orchestrator', ruleRef: 'toolDenylist',
  measured: null, threshold: null, thresholdUnit: null, reason: 'Tool “shell.exec” is on the policy denylist.', evaluatedAt: AT, detail: {}, retrospectiveOutcome: RETROSPECTIVE_LABEL, ...over });
const limit = (measured, threshold, outcome) => finding({ findingKey: 'LIM:REPORTED_TOKENS', category: 'EXECUTION_LIMIT', checkCode: 'REPORTED_TOKENS', outcome, wouldBlock: false, eventId: null, sourceEventId: null, toolKey: null,
  ruleRef: 'limits.maxReportedTokens', measured, threshold, retrospectiveOutcome: null });
const evaluation = (over = {}) => ({ evaluationId: EVAL, runId: RUN, systemId: SYS, agentId: 'AGC-0000000000000001', agentRevision: 2, policyId: 'APL-0000000000000001', policyRevision: 1, catalogRevision: 10, role: 'CURRENT',
  effectiveConfigSha256: SHA, eventsSha256: SHA, eventCount: 12, traceState: 'COMPLETE_RECORDED', overallOutcome: 'POLICY_VIOLATION', counts: {}, summary: {}, calculationVersion: 'agt-eval-v1', evaluatedAt: AT,
  recordedBy: null, actorVerification: 'unverified', findings: [finding(), limit(25000, 20000, 'POLICY_VIOLATION')], ...over });
const event = (over = {}) => ({ eventId: EVT, runId: RUN, sourceEventId: 'e09', sequence: 9, eventType: 'TOOL_CALL_OBSERVED', agentKey: 'support-orchestrator', reportedAt: AT, ingestedAt: AT, eventSha256: SHA,
  provenance: 'RECORDED_SOURCE_CLAIM_UNVERIFIED', outputExcerpt: null, ...over });
const run = (over = {}) => ({ runId: RUN, systemId: SYS, agentId: 'AGC-0000000000000001', sourceRunId: 'RUN-SYN-001', role: 'CURRENT', catalogRevision: 10, createdAt: AT, recordedBy: null, actorVerification: 'unverified',
  evaluationId: EVAL, sealedAt: AT, ...over });
const s = (data, status = 200) => ({ ok: true, kind: 'success', status, data });

test('paths and wording: retrospective only; never blocked, enforced, approved, authorized, verified, certified or safe', () => {
  assert.equal(agtPath(SYS), `/registry/systems/${SYS}/agent-runtime`);
  assert.equal(agtPath(SYS, 'runs', RUN, 'evaluate'), `/registry/systems/${SYS}/agent-runtime/runs/${RUN}/evaluate`);
  assert.equal(agtPath('a/b', 'events', 'x y'), '/registry/systems/a%2Fb/agent-runtime/events/x%20y');
  assert.match(RETROSPECTIVE_LABEL, /WOULD_BLOCK/); assert.match(RETROSPECTIVE_NOTE, /did not execute/);
  assert.match(APPROVAL_NOTE, /unverified/); assert.match(REGISTRATION_NOTE, /not an authorized production agent/); assert.match(RECORDED_NOTE, /not independently verified/);
  assert.match(OBSERVATIONAL_NOTE, /never changes the risk decision/);
  const visible = JSON.stringify([CATEGORY_LABELS, OUTCOME_LABELS, OVERALL_LABELS, APPROVAL_LABELS, STATUS_LABELS, TRACE_LABELS, RETROSPECTIVE_LABEL]);
  assert.doesNotMatch(visible, /\b(was blocked|prevented|enforced|certified|guaranteed|safe agent|approved agent|authorized agent|compliant)\b/i);
  for (const l of Object.values(APPROVAL_LABELS)) if (/verifi/i.test(l)) assert.match(l, /not (verified|supported)/, l);
  assert.ok(!Object.values(STATUS_LABELS).some((l) => /^(approved|authorized)/i.test(l)));
  assert.equal(checkLabel('OUT_OF_AGENT_SCOPE'), 'Out of agent scope');
  assert.deepEqual([formatValue(25000), formatValue(1.2), formatValue(null), formatValue(Number.NaN)], ['25000', '1.20', '—', '—']);
});

test('finding invariants: WOULD_BLOCK only on violations; approvals never verified; limit outcome agrees with measured vs threshold', () => {
  assert.equal(isFinding(finding()), true);
  assert.equal(isFinding(finding({ outcome: 'POLICY_CONFORMANT' })), false, 'WOULD_BLOCK on a non-violation');
  assert.equal(isFinding(finding({ retrospectiveOutcome: 'BLOCKED' })), false);
  assert.equal(isFinding(finding({ wouldBlock: false })), false, 'label without WOULD_BLOCK');
  assert.equal(isFinding(finding({ approvalStatus: 'REPORTED_UNVERIFIED' })), false, 'approval status outside the approval category');
  const apr = (over) => finding({ findingKey: 'APR:e08', category: 'HIGH_IMPACT_APPROVAL', checkCode: 'APPROVAL_REPORTED_UNVERIFIED', outcome: 'APPROVAL_EVIDENCE_UNVERIFIED', wouldBlock: false, retrospectiveOutcome: null, approvalStatus: 'REPORTED_UNVERIFIED', ...over });
  assert.equal(isFinding(apr({})), true);
  assert.equal(isFinding(apr({ approvalStatus: 'VERIFIED' })), false, 'a verified approval status is never accepted');
  assert.equal(isFinding(apr({ approvalStatus: 'NOT_REQUIRED' })), false);
  assert.equal(isFinding(limit(25000, 20000, 'POLICY_VIOLATION')), true);
  assert.equal(isFinding(limit(20000, 20000, 'POLICY_CONFORMANT')), true, 'equal to the threshold is within it');
  assert.equal(isFinding(limit(20000, 20000, 'POLICY_VIOLATION')), false);
  assert.equal(isFinding(limit(25000, 20000, 'POLICY_CONFORMANT')), false);
  assert.equal(isFinding(limit(null, 20000, 'POLICY_CONFORMANT')), false, 'a passing limit needs a measured value');
  assert.equal(isFinding(limit(null, 20000, 'INSUFFICIENT_EVIDENCE')), true, 'missing usage is insufficient evidence, not a pass');
  assert.equal(isFinding(finding({ eventId: "AEV-1' OR 1=1" })), false);
});

test('evaluation invariants: overall precedence; an incomplete trace never passes; actors are unverified', () => {
  assert.equal(isEvaluation(evaluation()), true);
  assert.equal(isEvaluation(evaluation({ overallOutcome: 'POLICY_CONFORMANT' })), false, 'violations hidden behind a passing overall outcome');
  const okFindings = [finding({ outcome: 'POLICY_CONFORMANT', checkCode: 'TOOL_CALL_PERMITTED', wouldBlock: false, retrospectiveOutcome: null }), limit(1200, 20000, 'POLICY_CONFORMANT')];
  assert.equal(isEvaluation(evaluation({ findings: okFindings, overallOutcome: 'POLICY_CONFORMANT' })), true);
  assert.equal(isEvaluation(evaluation({ findings: okFindings, overallOutcome: 'POLICY_CONFORMANT', traceState: 'INCOMPLETE' })), false, 'incomplete trace presented as passing');
  assert.equal(isEvaluation(evaluation({ findings: okFindings, overallOutcome: 'INSUFFICIENT_EVIDENCE', traceState: 'INCOMPLETE' })), true);
  assert.equal(isEvaluation(evaluation({ findings: [...okFindings, limit(null, 20000, 'INSUFFICIENT_EVIDENCE')], overallOutcome: 'POLICY_CONFORMANT' })), false);
  const unv = finding({ findingKey: 'APR:e08', category: 'HIGH_IMPACT_APPROVAL', checkCode: 'APPROVAL_REPORTED_UNVERIFIED', outcome: 'APPROVAL_EVIDENCE_UNVERIFIED', wouldBlock: false, retrospectiveOutcome: null, approvalStatus: 'REPORTED_UNVERIFIED' });
  assert.equal(isEvaluation(evaluation({ findings: [...okFindings, unv], overallOutcome: 'APPROVAL_EVIDENCE_UNVERIFIED' })), true);
  assert.equal(isEvaluation(evaluation({ findings: [...okFindings, unv], overallOutcome: 'POLICY_CONFORMANT' })), false, 'unverified approval presented as passing');
  assert.equal(isEvaluation(evaluation({ actorVerification: 'verified' })), false);
  assert.equal(isEvaluation(evaluation({ recordedBy: 'admin@example.com' })), false);
  assert.equal(isEvaluation(evaluation({ traceState: 'NOT_EVALUATED' })), false);
  assert.equal(isEvent(event()), true); assert.equal(isEvent(event({ provenance: 'VERIFIED' })), false); assert.equal(isEvent(event({ outputExcerpt: 42 })), false);
  assert.equal(isRun(run()), true); assert.equal(isRun(run({ sealedAt: null })), false, 'evaluated run must be sealed'); assert.equal(isRun(run({ actorVerification: 'verified' })), false);
});

test('classification: malformed, verified or enforcing responses are refused; failures never look like success', () => {
  const resp = { evaluation: evaluation(), replayed: false, monitoring: { triggered: true }, ...BOUNDARY };
  assert.equal(classifyAgtEvaluateOutcome(s(resp, 201)).ok, true);
  for (const tamper of [{ boundary: { ...BOUNDARY.boundary, runtimeEnforcement: 'ENFORCED' } }, { boundary: { ...BOUNDARY.boundary, approvalVerification: 'VERIFIED' } }, { boundary: { ...BOUNDARY.boundary, authorizationStatus: 'AUTHORIZED' } },
    { boundary: { ...BOUNDARY.boundary, toolExecutionEffect: 'EXECUTED' } }, { replayed: 'no' }, { monitoring: null }, { evaluation: evaluation({ overallOutcome: 'POLICY_CONFORMANT' }) }]) {
    const r = classifyAgtEvaluateOutcome(s({ ...resp, ...tamper }, 201));
    assert.equal(r.ok, false, JSON.stringify(tamper)); assert.match(r.message, /unexpected shape/);
  }
  const net = classifyAgtEvaluateOutcome({ ok: false, kind: 'network' });
  assert.equal(net.ok, false); assert.match(net.message, /could not be reached/);
  const http = classifyAgtSaveOutcome({ ok: false, kind: 'http', status: 409, data: { error: 'This run has been evaluated and is sealed.', code: 'AGENT_RT_RUN_SEALED' } }, 'run');
  assert.deepEqual([http.ok, http.code, http.message], [false, 'AGENT_RT_RUN_SEALED', 'This run has been evaluated and is sealed.']);
  const detail = { run: run(), events: [event()], traceState: 'COMPLETE_RECORDED', evaluation: evaluation(), ...BOUNDARY };
  assert.equal(classifyAgtRunDetailOutcome(s(detail), RUN).ok, true);
  assert.equal(classifyAgtRunDetailOutcome(s(detail), 'ARN-0000000000000002').ok, false, 'a different run is refused');
  assert.equal(classifyAgtRunDetailOutcome(s({ ...detail, evaluation: null }), RUN).ok, false, 'trace state without an evaluation');
  assert.equal(classifyAgtRunDetailOutcome(s({ ...detail, events: [event({ runId: 'ARN-0000000000000009' })] }), RUN).ok, false, 'events from another run');
  const mon = { systemId: SYS, findings: [{ ...finding(), kind: 'INCIDENT' }], counts: { incidents: 1, limitConditions: 0, limitsExceeded: 0, byCategory: {} } };
  assert.equal(classifyAgtMonitoringOutcome(s(mon), SYS).ok, true);
  assert.equal(classifyAgtMonitoringOutcome(s({ ...mon, findings: [{ ...finding(), kind: 'OTHER' }] }), SYS).ok, false);
  assert.equal(classifyAgtMonitoringOutcome(s(mon), 'AIS-00000000BBBB').ok, false);
});

test('trace upload preview only counts; missing events are reported, never filled in', () => {
  const v = parseTraceUpload(JSON.stringify(violatingEvents()));
  assert.equal(v.ok, true);
  assert.deepEqual([v.count, v.maxSequence, v.missingSequences, v.duplicateSequences, v.hasStart, v.hasTerminal], [12, 12, [], [], true, true]);
  assert.deepEqual(v.agents.sort(), ['research-worker', 'support-orchestrator']);
  assert.equal(v.byType.TOOL_CALL_OBSERVED, 4);
  const wrapped = parseTraceUpload(JSON.stringify({ events: conformantEvents() }));
  assert.equal(wrapped.ok, true); assert.equal(wrapped.count, 6);
  const jsonl = parseTraceUpload('﻿' + incompleteEvents().map((e) => JSON.stringify(e)).join('\r\n') + '\n');
  assert.equal(jsonl.ok, true);
  assert.deepEqual([jsonl.count, jsonl.missingSequences, jsonl.hasTerminal], [3, [3], false]);
  const dup = parseTraceUpload(JSON.stringify([...conformantEvents(), conformantEvents()[1]]));
  assert.deepEqual(dup.duplicateSequences, [2]);
  for (const bad of ['', 'not json', '{"a":1}', '[]', '{"events": []}']) assert.equal(parseTraceUpload(bad).ok, false, bad);
  assert.equal(parseTraceUpload('x'.repeat(UPLOAD_MAX_CHARS + 1)).ok, false);
});

test('presentation helpers and GMR-AGT alert labels', () => {
  const fs = [finding(), limit(25000, 20000, 'POLICY_VIOLATION'), finding({ findingKey: 'TOOL:e02', eventId: 'AEV-0000000000000002', outcome: 'POLICY_CONFORMANT', wouldBlock: false, retrospectiveOutcome: null })];
  assert.deepEqual(findingsByCategory(fs).map((g) => [g.category, g.findings.length]), [['TOOL_POLICY', 2], ['EXECUTION_LIMIT', 1]]);
  assert.deepEqual(findingsForEvent(fs, EVT).map((f) => f.findingKey), ['TOOL:e09']);
  assert.deepEqual(fs.map(outcomeTone), ['bad', 'bad', 'ok']);
  assert.equal(outcomeTone({ outcome: 'INSUFFICIENT_EVIDENCE' }), 'warn'); assert.equal(outcomeTone({ outcome: 'NOT_APPLICABLE' }), 'muted');
  assert.equal(ALERT_CATEGORIES.AGENT_RUNTIME, 'Agentic runtime');
  assert.ok(SOURCE_LABELS.AGENT_RUNTIME_EVALUATION); assert.equal(SECTION_LABELS.agentRuntime, 'agentic runtime governance');
  const facts = contextFacts({ findingCategory: 'EXECUTION_LIMIT', findingKey: 'LIM:REPORTED_TOKENS', checkCode: 'REPORTED_TOKENS', outcome: 'POLICY_VIOLATION', measured: 25000, threshold: 20000, catalogRevision: 10 });
  const text = JSON.stringify(facts);
  assert.match(text, /Pinned catalog revision/); assert.match(text, /Retrospective policy outcome/); assert.match(text, /25000/);
  assert.doesNotMatch(text, /blocked|enforced|verified approval/i);
});
