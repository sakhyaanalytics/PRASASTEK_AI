import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';
import { binaryCsv, BINARY_CONFIG, REFERENCE_GROUPS, DISPARITY_GROUPS } from './helpers/performanceDatasets.mjs';
import { RAG_CONFIG, PROMPT, SOURCE, DOCUMENTS, TEST_CASES, EXEC_BREACHING } from './helpers/llmRagFixtures.mjs';
import { TOOLS, ORCHESTRATOR, WORKER, MARKER, policy, violatingEvents, conformantEvents, incompleteEvents } from './helpers/agentRuntimeFixtures.mjs';
import { classifyAgtOverviewOutcome, classifyAgtSaveOutcome, classifyAgtEvaluateOutcome, classifyAgtRunListOutcome, classifyAgtRunDetailOutcome, classifyAgtEvaluationDetailOutcome, classifyAgtEventDetailOutcome, classifyAgtMonitoringOutcome } from '../src/agentRuntimeClient.mjs';
import { isAlert } from '../src/governanceAlertClient.mjs';

// QUICKWIN-20 — agentic runtime governance over HTTP against the real server process (own port range 53000–53999):
// tool catalog, agents, policy, recorded traces evaluated retrospectively by the server (exact, hand-derived values),
// GMR-AGT alerts created / acknowledged / kept / cleared / recurred by the QUICKWIN-16 engine, investigation drilldown
// (finding → rule → agent → run → event → evidence), preservation of risk decisions, mappings, evidence bytes, reviews,
// QW17 drift, QW18 performance / fairness and QW19 LLM / RAG records and Pulse state, the HTTP boundary (forged results,
// verified approvals, actors, executable actions, fetch locations, credentials, sizes, media type, origin, methods,
// cross-system ids, loopback) and a hard process kill + restart.
const REG = '/registry/systems';
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData/;
const ar = (id, rest = '') => `${REG}/${id}/agent-runtime${rest}`;
const children = new Set();
async function start(env) {
  const port = 53000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  children.add(child);
  child.on('exit', () => children.delete(child));
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) return { base, child, port }; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  throw new Error('API startup timed out');
}
async function stop(child, signal) { if (child.exitCode !== null || child.signalCode !== null) return; const exited = once(child, 'exit'); child.kill(signal); await exited; }
test.after(async () => { for (const c of [...children]) await stop(c); });
const call = async (base, p, body, { method, headers = {} } = {}) => {
  const r = await fetch(base + p, { method: method ?? (body !== undefined ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: json, text, headers: r.headers };
};
/** @param {{ status: number, body: any, text: string }} r @param {number} status @param {string} [code] */
function bad(r, status, code) { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body.code, code); assert.doesNotMatch(r.text, SAFE); }
const ok = (r, status = 201) => { assert.equal(r.status, status, r.text); return r.body; };
const register = async (base, name, systemType = 'AGENTIC_AI') => ok(await call(base, REG, { name, purpose: 'Synthetic agentic support system for QW20 tests', owner: 'AI Platform Team', systemType, domain: 'Retail', lifecycleStage: 'PRODUCTION' })).record;
async function buildCatalog(base, id) {
  const tools = [];
  for (const t of TOOLS) tools.push(ok(await call(base, ar(id, '/tools'), { ...t, submissionKey: randomUUID() })).tool);
  const orch = ok(await call(base, ar(id, '/agents'), { ...ORCHESTRATOR, submissionKey: randomUUID() })).agent;
  const work = ok(await call(base, ar(id, '/agents'), { ...WORKER, submissionKey: randomUUID() })).agent;
  const pol = ok(await call(base, ar(id, '/policies'), { ...policy(orch.agentId, work.agentId), submissionKey: randomUUID() })).policy;
  ok(await call(base, ar(id, `/agents/${orch.agentId}`), { changes: { policyId: pol.policyId }, expectedRevision: 1, changeReason: 'Attach the runtime policy', submissionKey: randomUUID() }, { method: 'PATCH' }));
  return { tools, orch, work, pol };
}
const recordRun = (base, id, agentId, sourceRunId, events, over = {}) => call(base, ar(id, '/runs'), { agentId, sourceRunId, sourceName: 'trace.json', provenance: 'Synthetic recorded trace exported from a QW20 test harness.', events, submissionKey: randomUUID(), ...over });
const evaluateRun = (base, id, runId, key = randomUUID()) => call(base, ar(id, `/runs/${runId}/evaluate`), { submissionKey: key });
const agtAlerts = async (base, q = '') => { const r = await call(base, `/governance/alerts?category=AGENT_RUNTIME&limit=200${q ? '&' + q : ''}`); assert.equal(r.status, 200, r.text); return r.body.alerts; };
const s200 = (data) => ({ ok: true, kind: 'success', status: 200, data });
const s201 = (data) => ({ ok: true, kind: 'success', status: 201, data });

test('end-to-end agentic runtime governance: exact findings, GMR-AGT alerts, drilldown, acknowledgment, no false clearance, recurrence, preservation and hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const stateBefore = (await call(base, '/state')).body;
  const sys = await register(base, 'Synthetic Support Agent');

  // Governance records agentic runtime evaluation must never change, plus QW17 drift, QW18 fairness and QW19 LLM / RAG records with alerts.
  const a1 = ok(await call(base, `${REG}/${sys.id}/risk-assessments`, { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic declaration for QW20 tests', expectedRevision: 1, submissionKey: randomUUID() })).assessment;
  await call(base, `${REG}/${sys.id}/control-mappings`, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Humans approve refunds', responsibleOwner: 'Support Ops', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() });
  const TXT = Buffer.from('Synthetic agent runbook v1\nNo real data.\n');
  const evd = (await call(base, `${REG}/${sys.id}/evidence`, { title: 'Agent runbook', category: 'MONITORING_REPORT', fileName: 'runbook.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'), submissionKey: randomUUID() })).body.record;
  const review = (await call(base, `${REG}/${sys.id}/governance-reviews`, { title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review recorded risk, controls and evidence of the agent', justification: 'First review after registration', submissionKey: randomUUID() })).body.review;
  const dc = ok(await call(base, `${REG}/${sys.id}/drift-monitoring/configurations`, { modelName: 'Intent Classifier', modelVersion: '2.1.0', purpose: 'Monitor synthetic intent model drift', features: DEMO_FEATURES, submissionKey: randomUUID() })).configuration;
  const dbl = ok(await call(base, `${REG}/${sys.id}/drift-monitoring/baselines`, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'r.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() })).baseline;
  const dw = ok(await call(base, `${REG}/${sys.id}/drift-monitoring/windows`, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, baselineId: dbl.baselineId, modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), submissionKey: randomUUID() }));
  const pc = ok(await call(base, `${REG}/${sys.id}/performance-monitoring/configurations`, { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() })).configuration;
  const pr = ok(await call(base, `${REG}/${sys.id}/performance-monitoring/references`, { configurationId: pc.configurationId, expectedConfigurationRevision: 1, modelVersion: pc.modelVersion, periodStart: '2026-10-01T00:00:00Z', periodEnd: '2026-10-31T00:00:00Z', sourceName: 'reference.csv', dataset: binaryCsv({ groups: REFERENCE_GROUPS }), submissionKey: randomUUID() })).reference;
  const pw = ok(await call(base, `${REG}/${sys.id}/performance-monitoring/windows`, { configurationId: pc.configurationId, expectedConfigurationRevision: 1, referenceId: pr.referenceId, modelVersion: pc.modelVersion, periodStart: '2026-11-01T00:00:00Z', periodEnd: '2026-11-08T00:00:00Z', sourceName: 'c.csv', dataset: binaryCsv({ groups: DISPARITY_GROUPS }), submissionKey: randomUUID() }));
  const lr = (rest) => `${REG}/${sys.id}/llm-rag-governance${rest}`;
  const lc = ok(await call(base, lr('/configurations'), { ...structuredClone(RAG_CONFIG), submissionKey: randomUUID() })).configuration;
  const lp = ok(await call(base, lr('/prompts'), { configurationId: lc.configurationId, ...PROMPT, submissionKey: randomUUID() })).prompt;
  const ls = ok(await call(base, lr('/knowledge-sources'), { configurationId: lc.configurationId, ...SOURCE, submissionKey: randomUUID() })).source;
  for (const d of DOCUMENTS) ok(await call(base, lr('/documents'), { knowledgeSourceId: ls.knowledgeSourceId, ...structuredClone(d), submissionKey: randomUUID() }));
  const lsn = ok(await call(base, lr('/snapshots'), { configurationId: lc.configurationId, label: 'Policy snapshot v1', submissionKey: randomUUID() })).snapshot;
  const lsu = ok(await call(base, lr('/suites'), { configurationId: lc.configurationId, name: 'Regression suite', knowledgeSnapshotId: lsn.snapshotId, testCases: structuredClone(TEST_CASES), submissionKey: randomUUID() })).suite;
  const le = ok(await call(base, lr('/evaluations'), { configurationId: lc.configurationId, expectedConfigurationRevision: 1, suiteId: lsu.suiteId, suiteRevision: 1, promptTemplateId: lp.promptTemplateId, promptRevision: 1, knowledgeSnapshotId: lsn.snapshotId, modelVersion: '2026.11',
    windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'recorded.json', provenance: 'Synthetic recorded executions for QW20 preservation.', executions: structuredClone(EXEC_BREACHING), submissionKey: randomUUID() }));
  const EARLIER = ['MODEL_DRIFT', 'MODEL_PERFORMANCE', 'MODEL_FAIRNESS', 'LLM_EVALUATION', 'RAG_EVALUATION'];
  const snapshot = async (b) => ({ assess: (await call(b, `${REG}/${sys.id}/risk-assessments`)).body.records, maps: (await call(b, `${REG}/${sys.id}/control-mappings`)).body.records,
    evidence: (await call(b, `${REG}/${sys.id}/evidence/${evd.evidenceId}`)).body, reviews: (await call(b, `${REG}/${sys.id}/governance-reviews/${review.reviewId}`)).body.events, sys: (await call(b, `${REG}/${sys.id}/history`)).body.record,
    drift: (await call(b, `${REG}/${sys.id}/drift-monitoring/evaluations/${dw.evaluation.evaluationId}`)).body.evaluation,
    perf: (await call(b, `${REG}/${sys.id}/performance-monitoring/evaluations/${pw.evaluation.evaluationId}`)).body.evaluation,
    llm: (await call(b, lr(`/evaluations/${le.evaluation.evaluationId}`))).body.evaluation, llmStatus: (await call(b, lr('/monitoring-status'))).body.counts,
    earlierAlerts: (await call(b, '/governance/alerts?limit=200')).body.alerts.filter((a) => EARLIER.includes(a.category)).map((a) => [a.alertId, a.revision, a.conditionState, a.acknowledgment]) });
  const before = await snapshot(base);
  assert.ok(before.earlierAlerts.length >= 15, String(before.earlierAlerts.length));

  // Overview before any configuration: boundary is explicit (no enforcement, no execution, approval verification not supported).
  const ov0 = ok(await call(base, ar(sys.id)), 200);
  assert.equal(ov0.catalogRevision, 0); assert.deepEqual([ov0.agents, ov0.tools, ov0.policies], [[], [], []]);
  assert.equal(ov0.boundary.runtimeEnforcement, 'NONE'); assert.equal(ov0.boundary.toolExecutionEffect, 'NONE'); assert.equal(ov0.boundary.agentApprovalEffect, 'NONE');
  assert.equal(ov0.boundary.approvalVerification, 'NOT_SUPPORTED'); assert.equal(ov0.boundary.authorizationStatus, 'UNKNOWN');
  const c = await buildCatalog(base, sys.id);
  assert.match(c.orch.agentId, /^AGC-[0-9A-F]{16}$/); assert.match(c.pol.policyId, /^APL-[0-9A-F]{16}$/);
  const ag = ok(await call(base, ar(sys.id, `/agents/${c.orch.agentId}`)), 200);
  assert.deepEqual(ag.revisions.map((r) => r.revision).sort(), [1, 2]);
  const ov1 = ok(await call(base, ar(sys.id)), 200);
  assert.equal(ov1.catalogRevision, 10); assert.equal(ov1.tools.length, 6); assert.equal(ov1.agents.length, 2); assert.equal(ov1.policies.length, 1);

  // 1. Violating recorded trace → exact findings (hand-derived from the fixture and policy).
  const run1Res = ok(await recordRun(base, sys.id, c.orch.agentId, 'RUN-SYN-001', violatingEvents())), run1 = run1Res.run;
  assert.deepEqual([run1.catalogRevision, run1.agentRevision, run1.policyRevision, run1.eventCount, run1.sealedAt], [10, 2, 1, 12, null]);
  const ev1 = ok(await evaluateRun(base, sys.id, run1.runId));
  const E1 = ev1.evaluation;
  assert.equal(E1.overallOutcome, 'POLICY_VIOLATION'); assert.equal(E1.traceState, 'COMPLETE_RECORDED'); assert.equal(E1.wouldBlockCount ?? E1.summary.wouldBlockCount, 2);
  const F = (k) => E1.findings.find((f) => f.findingKey === k);
  assert.deepEqual([F('TOOL:e05').checkCode, F('TOOL:e05').outcome, F('TOOL:e05').wouldBlock], ['OUT_OF_AGENT_SCOPE', 'POLICY_VIOLATION', true]);
  assert.deepEqual([F('TOOL:e09').checkCode, F('TOOL:e09').outcome, F('TOOL:e09').wouldBlock], ['DENYLISTED', 'POLICY_VIOLATION', true]);
  assert.match(F('TOOL:e09').retrospectiveOutcome, /WOULD_BLOCK/);
  assert.deepEqual([F('TOOL:e08').outcome, F('APR:e08').checkCode, F('APR:e08').outcome, F('APR:e08').approvalStatus, F('APR:e08').wouldBlock], ['POLICY_CONFORMANT', 'APPROVAL_REPORTED_UNVERIFIED', 'APPROVAL_EVIDENCE_UNVERIFIED', 'REPORTED_UNVERIFIED', false]);
  assert.deepEqual([F('SOUT:e10').checkCode, F('SOUT:e10').outcome], ['FORBIDDEN_MARKER_DETECTED', 'POLICY_VIOLATION']);
  assert.deepEqual([F('LIM:REPORTED_TOKENS').outcome, F('LIM:REPORTED_TOKENS').measured, F('LIM:REPORTED_TOKENS').threshold], ['POLICY_VIOLATION', 25000, 20000]);
  // Tool calls observed: e02, e05, e08, e09 = 4 (≤ 6); agent steps: e11 = 1; depth: 1; duration 10:00:00 → 10:04:00 = 240 s; cost 1.2 ≤ 2 CAD.
  assert.deepEqual([F('LIM:TOOL_CALLS').measured, F('LIM:AGENT_STEPS').measured, F('LIM:DELEGATION_DEPTH').measured, F('LIM:RUN_DURATION_SECONDS').measured, F('LIM:REPORTED_COST').measured], [4, 1, 1, 240, 1.2]);
  assert.ok(['LIM:TOOL_CALLS', 'LIM:AGENT_STEPS', 'LIM:DELEGATION_DEPTH', 'LIM:RUN_DURATION_SECONDS', 'LIM:REPORTED_COST'].every((k) => F(k).outcome === 'POLICY_CONFORMANT'));
  assert.equal(F('DLG:e03:DELEGATION_WITHIN_SCOPE').outcome, 'POLICY_CONFORMANT');
  assert.doesNotMatch(JSON.stringify(E1), /"(verified|approved|authorized)":\s*true/i);
  // Alerts on the QW16 engine (4 incidents + 1 limit), linked to the exact event and evaluation.
  let alerts = await agtAlerts(base, 'status=ACTIVE');
  assert.deepEqual(alerts.map((a) => a.ruleId).sort(), ['GMR-AGT-001', 'GMR-AGT-001', 'GMR-AGT-002', 'GMR-AGT-004', 'GMR-AGT-005']);
  for (const a of alerts) {
    assert.equal(a.sourceLink.section, 'agentRuntime'); assert.equal(a.sourceLink.systemId, sys.id);
    assert.equal(a.context.evaluationId, E1.evaluationId); assert.equal(a.context.runId, run1.runId); assert.equal(a.context.eventsSha256, E1.eventsSha256);
    const f = F(a.context.findingKey); assert.ok(f, a.context.findingKey);
    assert.equal(a.context.outcome, f.outcome); assert.equal(a.sourceLink.recordId, f.eventId ?? E1.evaluationId);
    assert.equal(isAlert(a), true, a.ruleId);
  }
  const lim = alerts.find((a) => a.ruleId === 'GMR-AGT-004');
  assert.equal(lim.severity, 'WARNING'); assert.equal(lim.context.measured, 25000); assert.equal(lim.context.threshold, 20000);
  assert.match(lim.title, /support-orchestrator run RUN-SYN-001/);
  // 2. Drilldown: finding → rule → agent → run → event → evidence (recorded excerpt, inert).
  const marker = alerts.find((a) => a.ruleId === 'GMR-AGT-005');
  const evt = ok(await call(base, ar(sys.id, `/events/${marker.sourceLink.recordId}`)), 200);
  assert.equal(evt.event.sourceEventId, 'e10'); assert.equal(evt.run.runId, run1.runId); assert.match(evt.event.outputExcerpt, new RegExp(MARKER));
  assert.ok(evt.findings.some((f) => f.findingKey === 'SOUT:e10'));
  const rules = ok(await call(base, '/governance/monitoring/rules'), 200);
  assert.equal(rules.rulesetVersion, '2026.12-qw25.1'); // QUICKWIN-21..25 extend the ruleset (the 29 earlier rule definitions are pinned unchanged)
  assert.ok(rules.rules.find((r) => r.ruleId === 'GMR-AGT-005'));
  const det = ok(await call(base, ar(sys.id, `/evaluations/${E1.evaluationId}`)), 200);
  assert.equal(det.comparison.status, 'NO_REFERENCE');
  const rd = ok(await call(base, ar(sys.id, `/runs/${run1.runId}`)), 200);
  assert.deepEqual(rd.events.map((e) => e.sourceEventId), violatingEvents().map((e) => e.sourceEventId)); assert.notEqual(rd.run.sealedAt, null);
  // 3. Replay of evaluate: 200, identical evaluation; appending to the sealed run is refused.
  const rep = ok(await evaluateRun(base, sys.id, run1.runId), 200);
  assert.equal(rep.replayed, true); assert.equal(rep.evaluation.evaluationId, E1.evaluationId);
  bad(await call(base, ar(sys.id, `/runs/${run1.runId}/events`), { events: [{ sourceEventId: 'e13', sequence: 13, eventType: 'AGENT_STEP_RECORDED', agentKey: 'support-orchestrator', timestamp: '2026-11-20T10:05:00Z' }], submissionKey: randomUUID() }), 409, 'AGENT_RT_RUN_SEALED');
  // 4. Unauthorized delegation (scope beyond the permission) → GMR-AGT-003.
  const T = (s) => `2026-11-20T11:00:${String(s).padStart(2, '0')}Z`;
  const dlg = [{ sourceEventId: 'd1', sequence: 1, eventType: 'RUN_STARTED', agentKey: 'support-orchestrator', timestamp: T(0) },
    { sourceEventId: 'd2', sequence: 2, eventType: 'DELEGATION_REQUESTED', agentKey: 'support-orchestrator', timestamp: T(5), delegation: { toAgentKey: 'research-worker', scope: ['INTERNAL_DATA_UPDATE'], toolKeys: [] } },
    { sourceEventId: 'd3', sequence: 3, eventType: 'TOOL_RESULT_RECORDED', agentKey: 'support-orchestrator', timestamp: T(8), tool: { toolKey: 'kb.search', action: 'query' }, outputExcerpt: 'Nothing sensitive here.' },
    { sourceEventId: 'd4', sequence: 4, eventType: 'RUN_COMPLETED', agentKey: 'support-orchestrator', timestamp: T(10) }]; // no reported usage
  const rd2 = ok(await recordRun(base, sys.id, c.orch.agentId, 'RUN-SYN-DLG', dlg)).run;
  const ed = ok(await evaluateRun(base, sys.id, rd2.runId)).evaluation;
  assert.equal(ed.findings.find((f) => f.findingKey === 'DLG:d2:SCOPE_EXCEEDS_PERMISSION').outcome, 'POLICY_VIOLATION');
  assert.equal((await agtAlerts(base, 'ruleId=GMR-AGT-003')).length, 1);
  // Missing reported usage is INSUFFICIENT_EVIDENCE for the token limit: it can neither raise nor clear the limit alert.
  assert.equal(ed.findings.find((f) => f.findingKey === 'LIM:REPORTED_TOKENS').outcome, 'INSUFFICIENT_EVIDENCE');
  assert.equal((await call(base, `/governance/alerts/${lim.alertId}`)).body.alert.conditionState, 'ACTIVE');
  // 5. Acknowledge the limit alert: recorded, the condition stays.
  const ack = ok(await call(base, `/governance/alerts/${lim.alertId}/acknowledgments`, { note: 'Investigating the synthetic token overrun', expectedRevision: lim.revision, submissionKey: randomUUID() }), 201);
  assert.equal(ack.alert.status, 'ACKNOWLEDGED'); assert.equal(ack.alert.conditionState, 'ACTIVE');
  // 6. Incomplete trace: INSUFFICIENT_EVIDENCE (never passing), GMR-AGT-006 raised, nothing cleared.
  const ri = ok(await recordRun(base, sys.id, c.orch.agentId, 'RUN-SYN-INC', incompleteEvents())).run;
  const ei = ok(await evaluateRun(base, sys.id, ri.runId));
  assert.equal(ei.evaluation.overallOutcome, 'INSUFFICIENT_EVIDENCE'); assert.equal(ei.evaluation.traceState, 'INCOMPLETE');
  assert.equal(ei.monitoring.clearedAlerts, 0);
  assert.equal((await agtAlerts(base, 'ruleId=GMR-AGT-006')).length, 1);
  assert.equal((await call(base, `/governance/alerts/${lim.alertId}`)).body.alert.conditionState, 'ACTIVE');
  // 7. Compatible conformant trace: only the ongoing limit condition clears; recorded incidents stay active; history kept.
  const rc = ok(await recordRun(base, sys.id, c.orch.agentId, 'RUN-SYN-002', conformantEvents())).run;
  const ec = ok(await evaluateRun(base, sys.id, rc.runId));
  assert.equal(ec.evaluation.overallOutcome, 'POLICY_CONFORMANT'); assert.equal(ec.monitoring.clearedAlerts, 1);
  alerts = await agtAlerts(base);
  assert.equal(alerts.find((a) => a.alertId === lim.alertId).conditionState, 'CLEARED');
  assert.ok(alerts.filter((a) => a.ruleId !== 'GMR-AGT-004').every((a) => a.conditionState === 'ACTIVE'));
  const hist = ok(await call(base, `/governance/alerts/${lim.alertId}`), 200);
  assert.deepEqual(hist.events.map((e) => e.eventType).sort(), ['ACKNOWLEDGED', 'CLEARED', 'DETECTED']);
  const status = ok(await call(base, ar(sys.id, '/monitoring-status')), 200);
  assert.deepEqual(status.counts.byCategory, { TOOL_POLICY: 2, HIGH_IMPACT_APPROVAL: 1, DELEGATION: 1, SENSITIVE_OUTPUT: 1, TRACE_COMPLETENESS: 1 });
  assert.equal(status.counts.limitsExceeded, 0);
  // Every real server response variant passes the browser client's strict shape validation.
  assert.equal(classifyAgtOverviewOutcome(s200((await call(base, ar(sys.id))).body), sys.id).ok, true);
  assert.equal(classifyAgtSaveOutcome(s201(run1Res), 'run').ok, true);
  for (const e of [ev1, ei, ec]) assert.equal(classifyAgtEvaluateOutcome(s201(e)).ok, true, e.evaluation.overallOutcome);
  assert.equal(classifyAgtRunListOutcome(s200((await call(base, ar(sys.id, '/runs'))).body), sys.id).ok, true);
  assert.equal(classifyAgtRunDetailOutcome(s200(rd), run1.runId).ok, true);
  assert.equal(classifyAgtEvaluationDetailOutcome(s200(det), E1.evaluationId).ok, true);
  assert.equal(classifyAgtEventDetailOutcome(s200(evt), marker.sourceLink.recordId).ok, true);
  assert.equal(classifyAgtMonitoringOutcome(s200(status), sys.id).ok, true);

  // 8. Nothing else changed: risk decision, authorization, mappings, evidence bytes, reviews, QW17/18/19 records and alerts, Pulse.
  assert.deepEqual(await snapshot(base), before, 'risk, mappings, evidence, reviews, owner, lifecycle, drift, performance / fairness and LLM / RAG records and alerts unchanged');
  const dl = await fetch(`${base}${REG}/${sys.id}/evidence/${evd.evidenceId}/download`);
  assert.deepEqual(Buffer.from(await dl.arrayBuffer()), TXT, 'evidence bytes unchanged');
  const stateAfter = (await call(base, '/state')).body;
  assert.deepEqual(stateAfter.systems, stateBefore.systems, 'Governance Pulse fixtures unchanged'); assert.deepEqual(stateAfter.evidence, stateBefore.evidence);

  // 9. Hard kill, connection refused, restart on the same files: everything recovered; recurrence re-activates the same alert.
  const ovBefore = (await call(base, ar(sys.id))).body, alertsBefore = await agtAlerts(base), detailBefore = (await call(base, ar(sys.id, `/evaluations/${E1.evaluationId}`))).body;
  await stop(first.child, 'SIGKILL');
  await assert.rejects(fetch(base + '/health'));
  const second = await start(env);
  assert.deepEqual((await call(second.base, ar(sys.id))).body, ovBefore);
  assert.deepEqual((await call(second.base, ar(sys.id, `/evaluations/${E1.evaluationId}`))).body, detailBefore);
  assert.deepEqual(await agtAlerts(second.base), alertsBefore);
  assert.deepEqual(await snapshot(second.base), before);
  const r3 = ok(await recordRun(second.base, sys.id, c.orch.agentId, 'RUN-SYN-003', violatingEvents('RUN-SYN-003'))).run;
  const e3 = ok(await evaluateRun(second.base, sys.id, r3.runId));
  assert.equal(e3.monitoring.recurredAlerts, 1); assert.equal(e3.monitoring.newAlerts, 4);
  assert.equal((await call(second.base, `/governance/alerts/${lim.alertId}`)).body.alert.occurrence, 2);
  await stop(second.child, 'SIGKILL');
});

test('HTTP boundary: forged results, verified approvals, actors, executable actions, fetch locations, credentials, cross-system ids, sizes, media type, origin, methods, loopback', async (t) => {
  const env = tempRegistryEnv();
  const { base, child } = await start(env);
  const a = await register(base, 'Agent System A'), b = await register(base, 'Agent System B');
  const ca = await buildCatalog(base, a.id), cb = await buildCatalog(base, b.id);
  // No policy → runs cannot be evaluated against an absent policy.
  const lone = ok(await call(base, ar(a.id, '/agents'), { ...WORKER, agentKey: 'lone-worker', name: 'Lone worker', submissionKey: randomUUID() })).agent;
  bad(await recordRun(base, a.id, lone.agentId, 'RUN-NOPOL', conformantEvents()), 409, 'AGENT_RT_POLICY_NOT_CONFIGURED');
  // Forged results / approvals / actors / executable content are refused (never stored).
  bad(await recordRun(base, a.id, ca.orch.agentId, 'R1', conformantEvents(), { overallOutcome: 'POLICY_CONFORMANT' }), 400, 'AGENT_RT_RESULT_NOT_ACCEPTED');
  bad(await recordRun(base, a.id, ca.orch.agentId, 'R1', violatingEvents('R1').map((e) => (e.approval ? { ...e, approval: { ...e.approval, verified: true } } : e))), 400, 'AGENT_RT_APPROVAL_VERIFICATION_NOT_ACCEPTED');
  bad(await recordRun(base, a.id, ca.orch.agentId, 'R1', conformantEvents(), { submittedBy: 'admin@example.com' }), 400, 'AGENT_RT_ACTOR_NOT_ACCEPTED');
  bad(await recordRun(base, a.id, ca.orch.agentId, 'R1', conformantEvents(), { traceUrl: 'https://logs.example/trace.json' }), 400, 'AGENT_RT_FETCH_NOT_SUPPORTED');
  bad(await call(base, ar(a.id, '/agents'), { ...ORCHESTRATOR, agentKey: 'auto', name: 'Auto approved', approved: true, submissionKey: randomUUID() }), 400, 'AGENT_RT_APPROVAL_NOT_ACCEPTED');
  bad(await call(base, ar(a.id, '/tools'), { ...TOOLS[0], toolKey: 'evil', name: 'Evil', code: 'require("child_process")', submissionKey: randomUUID() }), 400);
  const cred = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  bad(await recordRun(base, a.id, ca.orch.agentId, 'R1', conformantEvents().map((e) => (e.outputExcerpt ? { ...e, outputExcerpt: `key ${cred}` } : e))), 400, 'AGENT_RT_CREDENTIAL_REFUSED');
  // Out-of-order input: identical evaluation to the ordered trace (deterministic reconstruction).
  const ro = ok(await recordRun(base, a.id, ca.orch.agentId, 'RUN-ORD', violatingEvents('RUN-ORD').reverse())).run;
  const rn = ok(await recordRun(base, a.id, ca.orch.agentId, 'RUN-ORD-2', violatingEvents('RUN-ORD-2'))).run;
  const fo = ok(await evaluateRun(base, a.id, ro.runId)).evaluation, fn = ok(await evaluateRun(base, a.id, rn.runId)).evaluation;
  const strip = (e) => e.findings.map((f) => [f.findingKey, f.outcome, f.measured, f.approvalStatus]);
  assert.deepEqual(strip(fo), strip(fn));
  // Duplicates: identical replay is idempotent; a conflicting duplicate source event id is refused; duplicate source run id is refused.
  const k = randomUUID();
  const body = { agentId: ca.orch.agentId, sourceRunId: 'RUN-DUP', provenance: 'Synthetic recorded trace for duplicates.', events: incompleteEvents(), submissionKey: k };
  const d1 = ok(await call(base, ar(a.id, '/runs'), body));
  const d2 = ok(await call(base, ar(a.id, '/runs'), body), 200);
  assert.equal(d2.run.runId, d1.run.runId); assert.equal(d2.replayed, true);
  bad(await call(base, ar(a.id, '/runs'), { ...body, submissionKey: randomUUID() }), 409, 'AGENT_RT_DUPLICATE_RUN');
  const app = ok(await call(base, ar(a.id, `/runs/${d1.run.runId}/events`), { events: incompleteEvents().slice(0, 1), submissionKey: randomUUID() }), 201);
  assert.equal(app.ingest.duplicates, 1); assert.equal(app.ingest.accepted, 0);
  bad(await call(base, ar(a.id, `/runs/${d1.run.runId}/events`), { events: [{ ...incompleteEvents()[0], timestamp: '2026-11-20T10:20:01Z' }], submissionKey: randomUUID() }), 409, 'AGENT_RT_CONFLICTING_DUPLICATE_EVENT');
  // Cross-run approval reference is refused.
  bad(await recordRun(base, a.id, ca.orch.agentId, 'RUN-X', violatingEvents('RUN-OTHER')), 400, 'AGENT_RT_INVALID_TRACE');
  // Cross-system: B's agent, run, evaluation and event ids are invisible to A.
  bad(await recordRun(base, a.id, cb.orch.agentId, 'RUN-B', conformantEvents()), 409, 'AGENT_RT_REFERENCE_CONFLICT');
  const rb = ok(await recordRun(base, b.id, cb.orch.agentId, 'RUN-B', violatingEvents('RUN-B'))).run;
  const eb = ok(await evaluateRun(base, b.id, rb.runId)).evaluation;
  bad(await call(base, ar(a.id, `/runs/${rb.runId}`)), 404, 'AGENT_RT_RUN_NOT_FOUND');
  bad(await evaluateRun(base, a.id, rb.runId), 404, 'AGENT_RT_RUN_NOT_FOUND');
  bad(await call(base, ar(a.id, `/evaluations/${eb.evaluationId}`)), 404, 'AGENT_RT_EVALUATION_NOT_FOUND');
  bad(await call(base, ar(a.id, `/events/${eb.findings.find((f) => f.eventId).eventId}`)), 404, 'AGENT_RT_EVENT_NOT_FOUND');
  bad(await call(base, ar(a.id, `/policies/${cb.pol.policyId}`)), 404, 'AGENT_RT_POLICY_NOT_FOUND');
  bad(await call(base, ar(a.id, `/tools/${cb.tools[0].toolId}`)), 404, 'AGENT_RT_TOOL_NOT_FOUND');
  // Untrusted recorded text is returned verbatim as JSON data (never rendered or executed by the server).
  const xss = '<script>alert("x")</script> <img src=x onerror=alert(1)> [link](javascript:alert(1))';
  const rx = ok(await recordRun(base, a.id, ca.orch.agentId, 'RUN-XSS', conformantEvents().map((e) => (e.outputExcerpt ? { ...e, outputExcerpt: xss } : e)))).run;
  const xd = await call(base, ar(a.id, `/runs/${rx.runId}`));
  assert.equal(xd.body.events.find((e) => e.sourceEventId === 'c04').outputExcerpt, xss); assert.match(xd.headers.get('content-type'), /^application\/json/); assert.equal(xd.headers.get('x-content-type-options'), 'nosniff');
  // Unknown / fixture / malformed systems and ids; SQL-like ids are inert.
  bad(await call(base, ar('AIS-000000000000')), 404, 'AGENT_RT_SYSTEM_NOT_FOUND');
  bad(await call(base, ar('AI-001', '/tools'), { ...TOOLS[0], submissionKey: randomUUID() }), 403, 'AGENT_RT_FIXTURE_READ_ONLY');
  bad(await call(base, ar('nope')), 400, 'AGENT_RT_INVALID_SYSTEM_ID');
  bad(await call(base, ar(a.id, "/runs/ARN-0000000000000000' OR 1=1")), 404, 'AGENT_RT_RUN_NOT_FOUND');
  bad(await call(base, ar(a.id, '/events/..%2F..%2Fetc%2Fpasswd')), 404, 'AGENT_RT_EVENT_NOT_FOUND');
  // Revisions and stale writes.
  bad(await call(base, ar(a.id, `/policies/${ca.pol.policyId}`), { changes: { toolDenylist: [] }, expectedRevision: 7, changeReason: 'Stale edit', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'AGENT_RT_STALE_REVISION');
  // Sizes, methods, media type, origin, query strings.
  bad(await call(base, ar(a.id, '/runs'), JSON.stringify({ events: 'x'.repeat(2_200_000) })), 413, 'AGENT_RT_REQUEST_TOO_LARGE');
  const long = await recordRun(base, a.id, ca.orch.agentId, 'RUN-LONG', conformantEvents().map((e) => (e.outputExcerpt ? { ...e, outputExcerpt: 'y'.repeat(2001) } : e)));
  assert.ok(long.status === 400 || long.status === 413, long.text); assert.doesNotMatch(long.text, SAFE);
  bad(await call(base, ar(a.id, '/runs'), '{"bad json'), 400);
  bad(await call(base, ar(a.id, '/runs'), '{}', { headers: { 'Content-Type': 'text/plain' } }), 415);
  bad(await call(base, ar(a.id), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, ar(a.id, '/evaluations'), {}), 405, 'AGENT_RT_METHOD_NOT_ALLOWED');
  bad(await call(base, ar(a.id, `/runs/${rx.runId}`), {}, { method: 'DELETE' }), 405, 'AGENT_RT_METHOD_NOT_ALLOWED');
  bad(await call(base, ar(a.id, '/runs?limit=999')), 400, 'AGENT_RT_INVALID_INPUT');
  assert.equal((await call(base, '/governance/alerts?category=AGENT_RUNTIME')).status, 200);
  assert.equal((await call(base, '/governance/alerts?ruleId=GMR-AGT-004')).status, 200);
  // Loopback only (when this host has a non-loopback interface).
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) {
    const remote = base.replace('127.0.0.1', lan.address);
    const r = await call(remote, ar(a.id));
    assert.equal(r.status, 403); assert.equal(r.body.code, 'REGISTRATION_LOCAL_ONLY');
    assert.equal((await recordRun(remote, a.id, ca.orch.agentId, 'RUN-REMOTE', conformantEvents())).status, 403);
  } else t.diagnostic('no non-loopback IPv4 interface: loopback restriction covered by the shared registry guard tests');
  await stop(child, 'SIGKILL');
});
