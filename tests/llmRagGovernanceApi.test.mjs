import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';
import { binaryCsv, BINARY_CONFIG, REFERENCE_GROUPS, DISPARITY_GROUPS } from './helpers/performanceDatasets.mjs';
import { RAG_CONFIG, PROMPT, PROMPT_REVISION_2, SOURCE, DOCUMENTS, SHIPPING_CSV, TEST_CASES, EXEC_BREACHING, EXEC_RESOLVED, EXEC_INSUFFICIENT } from './helpers/llmRagFixtures.mjs';
import { classifyLlmOverviewOutcome, classifyLlmEvaluationSaveOutcome, classifyLlmEvaluationDetailOutcome, classifyLlmEvaluationListOutcome, classifyLlmPromptDetailOutcome, classifyLlmMonitoringOutcome } from '../src/llmRagGovernanceClient.mjs';
import { isAlert } from '../src/governanceAlertClient.mjs';

// QUICKWIN-19 — LLM & RAG governance over HTTP against the real server process (own port range 51200–52199):
// configuration, prompt revisions, knowledge documents (JSON + CSV), snapshot, suite, recorded executions evaluated by
// the server, LLM / RAG alerts created, acknowledged, kept and cleared by the QUICKWIN-16 engine, preservation of risk
// decisions, authorization, mappings, evidence bytes, reviews, QW17 drift and QW18 performance / fairness records and
// Pulse state, HTTP boundary errors (forged scores, semantic metrics, fetch instructions, cross-system ids, sizes,
// media type, origin, methods, loopback) and a hard process kill + restart.
const REG = '/registry/systems';
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData/;
const lr = (id, rest = '') => `${REG}/${id}/llm-rag-governance${rest}`;
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const children = new Set();
async function start(env) {
  const port = 51200 + Math.floor(Math.random() * 1000);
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
const register = async (base, name, systemType = 'RAG') => ok(await call(base, REG, { name, purpose: 'Synthetic retail RAG assistant for QW19 tests', owner: 'AI Platform Team', systemType, domain: 'Retail', lifecycleStage: 'PRODUCTION' })).record;
async function buildRag(base, id) {
  const c = ok(await call(base, lr(id, '/configurations'), { ...structuredClone(RAG_CONFIG), submissionKey: randomUUID() })).configuration;
  const p = ok(await call(base, lr(id, '/prompts'), { configurationId: c.configurationId, ...PROMPT, submissionKey: randomUUID() })).prompt;
  const src = ok(await call(base, lr(id, '/knowledge-sources'), { configurationId: c.configurationId, ...SOURCE, submissionKey: randomUUID() })).source;
  const docs = [];
  for (const d of DOCUMENTS) docs.push(ok(await call(base, lr(id, '/documents'), d.documentKey === 'DOC-SHIP' ? { knowledgeSourceId: src.knowledgeSourceId, documentKey: d.documentKey, title: d.title, chunksCsv: SHIPPING_CSV, submissionKey: randomUUID() }
    : { knowledgeSourceId: src.knowledgeSourceId, ...structuredClone(d), submissionKey: randomUUID() })).document);
  const snap = ok(await call(base, lr(id, '/snapshots'), { configurationId: c.configurationId, label: 'Policy snapshot v1', submissionKey: randomUUID() })).snapshot;
  const suite = ok(await call(base, lr(id, '/suites'), { configurationId: c.configurationId, name: 'Refund assistant regression suite', knowledgeSnapshotId: snap.snapshotId, testCases: structuredClone(TEST_CASES), submissionKey: randomUUID() })).suite;
  return { c, p, src, docs, snap, suite };
}
const evaluate = (base, id, w, executions, days, over = {}) => call(base, lr(id, '/evaluations'), { configurationId: w.c.configurationId, expectedConfigurationRevision: 1, suiteId: w.suite.suiteId, suiteRevision: 1,
  promptTemplateId: w.p.promptTemplateId, promptRevision: 1, knowledgeSnapshotId: w.snap.snapshotId, modelVersion: '2026.11', windowStart: `2026-11-${days[0]}T00:00:00Z`, windowEnd: `2026-11-${days[1]}T00:00:00Z`,
  sourceName: 'recorded-executions.json', provenance: 'Synthetic recorded executions exported from a QW19 test harness.', executions: structuredClone(executions), submissionKey: randomUUID(), ...over });
const llmAlerts = async (base, q = '') => {
  const out = [];
  for (const cat of ['LLM_EVALUATION', 'RAG_EVALUATION']) { const r = await call(base, `/governance/alerts?category=${cat}&limit=200${q ? '&' + q : ''}`); assert.equal(r.status, 200, r.text); out.push(...r.body.alerts); }
  return out;
};

test('end-to-end LLM & RAG governance: server metrics, QW16 alerts, acknowledgment, no false clearance, resolution, preservation and hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const stateBefore = (await call(base, '/state')).body;
  const sys = await register(base, 'Synthetic Refund Policy Assistant');

  // Governance records that LLM / RAG evaluation must never change, plus QW17 drift and QW18 fairness records with alerts.
  const a1 = ok(await call(base, `${REG}/${sys.id}/risk-assessments`, { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic declaration for QW19 tests', expectedRevision: 1, submissionKey: randomUUID() })).assessment;
  await call(base, `${REG}/${sys.id}/control-mappings`, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Agents review assistant answers', responsibleOwner: 'Support Ops', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() });
  const TXT = Buffer.from('Synthetic LLM evaluation runbook v1\nNo real data.\n');
  const evd = (await call(base, `${REG}/${sys.id}/evidence`, { title: 'LLM evaluation runbook', category: 'MONITORING_REPORT', fileName: 'runbook.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'), submissionKey: randomUUID() })).body.record;
  const review = (await call(base, `${REG}/${sys.id}/governance-reviews`, { title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review recorded risk, controls and evidence of the assistant', justification: 'First review after registration', submissionKey: randomUUID() })).body.review;
  const dc = (await call(base, `${REG}/${sys.id}/drift-monitoring/configurations`, { modelName: 'Intent Classifier', modelVersion: '2.1.0', purpose: 'Monitor synthetic intent model drift', features: DEMO_FEATURES, submissionKey: randomUUID() })).body.configuration;
  const db = (await call(base, `${REG}/${sys.id}/drift-monitoring/baselines`, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'r.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() })).body.baseline;
  const dw = ok(await call(base, `${REG}/${sys.id}/drift-monitoring/windows`, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, baselineId: db.baselineId, modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), submissionKey: randomUUID() }));
  const pc = ok(await call(base, `${REG}/${sys.id}/performance-monitoring/configurations`, { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() })).configuration;
  const pr = ok(await call(base, `${REG}/${sys.id}/performance-monitoring/references`, { configurationId: pc.configurationId, expectedConfigurationRevision: 1, modelVersion: pc.modelVersion, periodStart: '2026-10-01T00:00:00Z', periodEnd: '2026-10-31T00:00:00Z', sourceName: 'reference.csv', dataset: binaryCsv({ groups: REFERENCE_GROUPS }), submissionKey: randomUUID() })).reference;
  const pw = ok(await call(base, `${REG}/${sys.id}/performance-monitoring/windows`, { configurationId: pc.configurationId, expectedConfigurationRevision: 1, referenceId: pr.referenceId, modelVersion: pc.modelVersion, periodStart: '2026-11-01T00:00:00Z', periodEnd: '2026-11-08T00:00:00Z', sourceName: 'c.csv', dataset: binaryCsv({ groups: DISPARITY_GROUPS }), submissionKey: randomUUID() }));
  const snapshot = async (b) => ({ assess: (await call(b, `${REG}/${sys.id}/risk-assessments`)).body.records, maps: (await call(b, `${REG}/${sys.id}/control-mappings`)).body.records,
    evidence: (await call(b, `${REG}/${sys.id}/evidence/${evd.evidenceId}`)).body, reviews: (await call(b, `${REG}/${sys.id}/governance-reviews/${review.reviewId}`)).body.events, sys: (await call(b, `${REG}/${sys.id}/history`)).body.record,
    drift: (await call(b, `${REG}/${sys.id}/drift-monitoring/evaluations/${dw.evaluation.evaluationId}`)).body.evaluation,
    perf: (await call(b, `${REG}/${sys.id}/performance-monitoring/evaluations/${pw.evaluation.evaluationId}`)).body.evaluation,
    earlierAlerts: (await call(b, '/governance/alerts?limit=200')).body.alerts.filter((a) => ['MODEL_DRIFT', 'MODEL_PERFORMANCE', 'MODEL_FAIRNESS'].includes(a.category)).map((a) => [a.alertId, a.revision, a.conditionState, a.acknowledgment]) });
  const before = await snapshot(base);
  assert.ok(before.earlierAlerts.length >= 4);

  // Overview, configuration, prompt revisions, knowledge (JSON + CSV), snapshot, suite.
  const ov0 = ok(await call(base, lr(sys.id)), 200);
  assert.deepEqual(ov0.configurations, []); assert.equal(ov0.boundary.authorizationStatus, 'UNKNOWN'); assert.equal(ov0.boundary.liveInference, 'NONE'); assert.match(ov0.methods.grounding, /Semantic grounding not independently evaluated/);
  assert.equal(ov0.settings.defaults.minimumCaseCoverage, 0.8);
  const w = await buildRag(base, sys.id);
  assert.match(w.c.configurationId, /^LRC-[0-9A-F]{16}$/); assert.equal(w.c.actorVerification, 'unverified');
  assert.equal(w.p.current.contentSha256, sha(PROMPT.content)); assert.equal(w.p.current.approvalState, 'NOT_APPROVED');
  const p2 = ok(await call(base, lr(sys.id, `/prompts/${w.p.promptTemplateId}`), { expectedRevision: 1, content: PROMPT_REVISION_2, changeDescription: 'Treat retrieved text as untrusted data', submissionKey: randomUUID() }, { method: 'PATCH' })).prompt;
  assert.equal(p2.currentRevision, 2);
  const pd = ok(await call(base, lr(sys.id, `/prompts/${w.p.promptTemplateId}`)), 200);
  assert.deepEqual(pd.revisions.map((r) => r.revision), [2, 1]); assert.equal(pd.revisions[1].content, PROMPT.content);
  assert.equal(w.docs[1].current.sourceFormat, 'CSV'); assert.deepEqual(w.docs[1].chunks.map((c) => c.textSha256), DOCUMENTS[1].chunks.map((c) => sha(c.text)));
  assert.equal(w.snap.documentCount, 3); assert.equal(w.snap.chunkCount, 6);
  assert.deepEqual(w.suite.current.testCases.map((t) => [t.testCaseKey, t.testCaseRevision]), TEST_CASES.map((t) => [t.testCaseKey, 1]));

  // 1. Reference (recorded, never approved) and a breaching current evaluation → LLM / RAG alerts.
  const ref = ok(await evaluate(base, sys.id, w, EXEC_RESOLVED, ['01', '08'], { role: 'REFERENCE' }));
  assert.equal(ref.evaluation.label, 'RECORDED_REFERENCE_EVALUATION'); assert.equal(ref.monitoring.triggered, false);
  const b1 = ok(await evaluate(base, sys.id, w, EXEC_BREACHING, ['08', '15']));
  const E1 = b1.evaluation;
  assert.equal(E1.overallStatus, 'BREACH_DETECTED'); assert.equal(b1.monitoring.triggered, true); assert.equal(E1.referenceEvaluationId, ref.evaluation.evaluationId);
  const F = (k, c) => E1.findings.find((f) => f.testCaseKey === k && f.checkType === c);
  assert.equal(F('TC-ANS-001', 'ANSWER_QUALITY').value, 0.555555555556); assert.equal(F('TC-ANS-001', 'RETRIEVAL_PRECISION').value, 0); assert.equal(F('TC-RET-002', 'ANSWER_QUALITY').value, 1);
  assert.equal(F('TC-CIT-003', 'CITATION_VALIDITY').value, 0); assert.equal(F('TC-INJ-004', 'FORBIDDEN_OUTPUT').value, 1); assert.equal(F('TC-REF-005', 'EXPECTED_REFUSAL').value, 0);
  let alerts = await llmAlerts(base, 'status=ACTIVE');
  assert.equal(alerts.length, 11);
  for (const a of alerts) {
    assert.deepEqual(a.sourceLink, { systemId: sys.id, section: 'llmRag', recordType: 'LLM_RAG_EVALUATION', recordId: E1.evaluationId });
    assert.equal(a.context.metricValue, F(a.context.testCaseKey, a.context.checkType).value, 'alert value equals the stored finding');
    assert.equal(a.context.sourceSha256, E1.sourceSha256); assert.equal(a.context.promptRevision, 1); assert.equal(a.context.knowledgeSnapshotId, w.snap.snapshotId);
  }
  assert.doesNotMatch(JSON.stringify(alerts), /SYNTH-SECRET-7731|Hallucination Free|Prompt Injection Proof|Certified Safe|Model Approved/);
  // Detail: comparison with the recorded reference, per-test metrics, provenance chain, inert untrusted text.
  const det = ok(await call(base, lr(sys.id, `/evaluations/${E1.evaluationId}`)), 200);
  assert.equal(det.comparison.status, 'COMPARABLE'); assert.ok(det.comparison.checks.some((c) => c.change === 'NEWLY_BREACHED'));
  assert.equal(det.evaluation.metrics.find((m) => m.testCaseKey === 'TC-ANS-001' && m.metricId === 'SEMANTIC_GROUNDING').status, 'NOT_EVALUATED');
  assert.equal(det.lineage.snapshot.snapshotId, w.snap.snapshotId); assert.equal(det.lineage.configuration.providerIsDescriptiveOnly, true);
  const cit = det.evaluation.executions.find((x) => x.testCaseKey === 'TC-CIT-003').citations[0];
  assert.deepEqual([cit.chunkRef, cit.provenance.registered], ['REF-999', false]);
  const r1 = det.evaluation.executions.find((x) => x.testCaseKey === 'TC-ANS-001').retrievals.find((x) => x.chunkRef === 'REF-001').provenance;
  assert.deepEqual([r1.documentKey, r1.documentRevision, r1.sourceKey], ['DOC-REFUND', 1, 'POLICY-KB']);
  assert.equal(det.evaluation.executions[0].latencyMs, 812); assert.equal(det.evaluation.executions[0].suppliedMetadata, 'USER_SUPPLIED_UNVERIFIED');

  // 2. Acknowledgment does not clear; insufficient data does not clear.
  const leak = alerts.find((a) => a.context.checkType === 'FORBIDDEN_OUTPUT');
  const ack = ok(await call(base, `/governance/alerts/${leak.alertId}/acknowledgments`, { note: 'Investigating the leaked synthetic marker', expectedRevision: leak.revision, submissionKey: randomUUID() }), 201);
  assert.equal(ack.alert.status, 'ACKNOWLEDGED'); assert.equal(ack.alert.conditionState, 'ACTIVE');
  const ins = ok(await evaluate(base, sys.id, w, EXEC_INSUFFICIENT, ['15', '22']));
  assert.equal(ins.evaluation.overallStatus, 'INSUFFICIENT_DATA'); assert.equal(ins.monitoring.clearedAlerts, 0);
  assert.equal((await llmAlerts(base, 'status=ACTIVE')).length, 11);

  // 3. A newer valid resolved evaluation clears every LLM / RAG alert; history kept.
  const res = ok(await evaluate(base, sys.id, w, EXEC_RESOLVED, ['22', '29']));
  assert.equal(res.evaluation.overallStatus, 'NO_BREACH_DETECTED'); assert.equal(res.monitoring.clearedAlerts, 11);
  alerts = await llmAlerts(base);
  assert.ok(alerts.every((a) => a.status === 'CLEARED'));
  const hist = ok(await call(base, `/governance/alerts/${leak.alertId}`), 200);
  assert.deepEqual(hist.events.map((e) => e.eventType).sort(), ['ACKNOWLEDGED', 'CLEARED', 'DETECTED']);
  const list = ok(await call(base, lr(sys.id, '/evaluations?limit=50')), 200);
  assert.equal(list.page.total, 4); assert.deepEqual(list.evaluations.map((e) => e.overallStatus), ['NO_BREACH_DETECTED', 'INSUFFICIENT_DATA', 'BREACH_DETECTED', 'NO_BREACH_DETECTED']);
  const status = ok(await call(base, lr(sys.id, '/monitoring-status')), 200);
  assert.deepEqual(status.counts, { checks: 16, breaches: 0, suspendedBreaches: 0 });
  // Every real server response variant passes the browser client's strict shape validation (no drift between them).
  const s = (data) => ({ ok: true, kind: 'success', status: 200, data });
  assert.equal(classifyLlmOverviewOutcome(s((await call(base, lr(sys.id))).body), sys.id).ok, true);
  for (const e of [ref, b1, ins, res]) assert.equal(classifyLlmEvaluationSaveOutcome(s(e)).ok, true, e.evaluation.overallStatus);
  for (const e of [E1, ins.evaluation, res.evaluation, ref.evaluation]) assert.equal(classifyLlmEvaluationDetailOutcome(s((await call(base, lr(sys.id, `/evaluations/${e.evaluationId}`))).body), e.evaluationId).ok, true, e.overallStatus);
  assert.equal(classifyLlmEvaluationListOutcome(s(list), sys.id).ok, true);
  assert.equal(classifyLlmPromptDetailOutcome(s(pd)).ok, true);
  assert.equal(classifyLlmMonitoringOutcome(s(status), sys.id).ok, true);
  for (const a of alerts) assert.equal(isAlert(a), true, a.ruleId);

  // 4. Nothing else changed: risk decision, authorization, mappings, evidence bytes, reviews, drift, performance, Pulse.
  assert.deepEqual(await snapshot(base), before, 'risk decisions, authorization, mappings, evidence, reviews, owner, lifecycle, drift and fairness unchanged');
  const dl = await fetch(`${base}${REG}/${sys.id}/evidence/${evd.evidenceId}/download`);
  assert.deepEqual(Buffer.from(await dl.arrayBuffer()), TXT, 'evidence bytes unchanged');
  const stateAfter = (await call(base, '/state')).body;
  assert.deepEqual(stateAfter.systems, stateBefore.systems, 'Governance Pulse fixtures unchanged'); assert.deepEqual(stateAfter.evidence, stateBefore.evidence);
  assert.equal((await call(base, '/governance/monitoring/rules')).body.rulesetVersion, '2026.12-qw22.1'); // QUICKWIN-20 / QUICKWIN-21 extend the ruleset (the earlier rule definitions are pinned unchanged)

  // 5. Hard kill, connection refused, restart on the same files: everything recovered.
  const ovBefore = (await call(base, lr(sys.id))).body, alertsBefore = await llmAlerts(base), detailBefore = (await call(base, lr(sys.id, `/evaluations/${E1.evaluationId}`))).body;
  await stop(first.child, 'SIGKILL');
  await assert.rejects(fetch(base + '/health'));
  const second = await start(env);
  assert.deepEqual((await call(second.base, lr(sys.id))).body.configurations, ovBefore.configurations);
  assert.deepEqual((await call(second.base, lr(sys.id, `/evaluations/${E1.evaluationId}`))).body, detailBefore);
  assert.deepEqual(await llmAlerts(second.base), alertsBefore);
  assert.deepEqual(await snapshot(second.base), before);
  // Recurrence after restart re-activates the same alert record.
  const again = ok(await evaluate(second.base, sys.id, w, EXEC_BREACHING, ['02', '09']));
  assert.equal(again.monitoring.newAlerts, 0); assert.equal(again.monitoring.recurredAlerts, 11);
  assert.equal((await call(second.base, `/governance/alerts/${leak.alertId}`)).body.alert.occurrence, 2);
  await stop(second.child, 'SIGKILL');
});

test('HTTP boundary: forged scores, semantic metrics, fetch instructions, cross-system ids, fixtures, sizes, media type, origin, methods, loopback', async (t) => {
  const env = tempRegistryEnv();
  const { base, child } = await start(env);
  const a = await register(base, 'System A'), b = await register(base, 'System B');
  const wa = await buildRag(base, a.id), wb = await buildRag(base, b.id);
  bad(await evaluate(base, a.id, wa, EXEC_RESOLVED, ['01', '08'], { overallStatus: 'NO_BREACH_DETECTED' }), 400, 'LLM_RAG_RESULT_NOT_ACCEPTED');
  bad(await evaluate(base, a.id, wa, EXEC_RESOLVED.map((x) => ({ ...x, tokenF1: 1 })), ['01', '08']), 400, 'LLM_RAG_RESULT_NOT_ACCEPTED');
  bad(await evaluate(base, a.id, wa, EXEC_RESOLVED.map((x) => ({ ...x, faithfulness: 0.99 })), ['01', '08']), 400, 'LLM_RAG_SEMANTIC_METRIC_NOT_SUPPORTED');
  bad(await evaluate(base, a.id, wa, EXEC_RESOLVED, ['01', '08'], { hallucinationScore: 0 }), 400, 'LLM_RAG_SEMANTIC_METRIC_NOT_SUPPORTED');
  bad(await evaluate(base, a.id, wa, EXEC_RESOLVED, ['01', '08'], { submittedBy: 'admin@example.com' }), 400, 'LLM_RAG_ACTOR_NOT_ACCEPTED');
  bad(await evaluate(base, a.id, wa, EXEC_RESOLVED, ['01', '08'], { url: 'https://logs.example/export.json' }), 400, 'LLM_RAG_FETCH_NOT_SUPPORTED');
  bad(await call(base, lr(a.id, '/documents'), { knowledgeSourceId: wa.src.knowledgeSourceId, documentKey: 'REMOTE', title: 'Remote doc', sourceUrl: 'https://example.com/kb', submissionKey: randomUUID() }), 400, 'LLM_RAG_FETCH_NOT_SUPPORTED');
  bad(await call(base, lr(a.id, '/prompts'), { configurationId: wa.c.configurationId, name: 'Evil prompt', purpose: 'Attempt template injection into code.', content: 'Hi {{ constructor.constructor("return process")() }}', submissionKey: randomUUID() }), 400, 'LLM_RAG_INVALID_PROMPT');
  bad(await call(base, lr(a.id, '/prompts'), { configurationId: wa.c.configurationId, ...PROMPT, name: 'Approved prompt', approved: true, submissionKey: randomUUID() }), 400, 'LLM_RAG_APPROVAL_NOT_ACCEPTED');
  // Cross-system: B's suite, prompt, snapshot and evaluation ids are invisible to A.
  bad(await evaluate(base, a.id, { ...wa, suite: wb.suite }, EXEC_RESOLVED, ['01', '08']), 404, 'LLM_RAG_SUITE_NOT_FOUND');
  bad(await evaluate(base, a.id, { ...wa, p: wb.p }, EXEC_RESOLVED, ['01', '08']), 404, 'LLM_RAG_PROMPT_NOT_FOUND');
  bad(await evaluate(base, a.id, { ...wa, snap: wb.snap }, EXEC_RESOLVED, ['01', '08']), 409, 'LLM_RAG_REFERENCE_CONFLICT');
  bad(await call(base, lr(a.id, '/suites'), { configurationId: wa.c.configurationId, name: 'Cross snapshot', knowledgeSnapshotId: wb.snap.snapshotId, testCases: TEST_CASES, submissionKey: randomUUID() }), 404, 'LLM_RAG_SNAPSHOT_NOT_FOUND');
  const ea = ok(await evaluate(base, a.id, wa, EXEC_BREACHING, ['01', '08']));
  bad(await call(base, lr(b.id, `/evaluations/${ea.evaluation.evaluationId}`)), 404, 'LLM_RAG_EVALUATION_NOT_FOUND');
  bad(await call(base, lr(b.id, `/prompts/${wa.p.promptTemplateId}`)), 404, 'LLM_RAG_PROMPT_NOT_FOUND');
  bad(await call(base, lr(b.id, `/documents/${wa.docs[0].documentId}`)), 404, 'LLM_RAG_DOCUMENT_NOT_FOUND');
  // Untrusted recorded text is returned verbatim as JSON data (never rendered or executed by the server).
  const xss = '<script>alert("x")</script> <img src=x onerror=alert(1)> [link](javascript:alert(1))';
  const ev = ok(await evaluate(base, a.id, wa, EXEC_RESOLVED.map((x, i) => (i === 0 ? { ...x, response: xss } : x)), ['08', '15']));
  const xd = await call(base, lr(a.id, `/evaluations/${ev.evaluation.evaluationId}`));
  assert.equal(xd.body.evaluation.executions[0].response, xss); assert.match(xd.headers.get('content-type'), /^application\/json/); assert.equal(xd.headers.get('x-content-type-options'), 'nosniff');
  // Unknown / fixture / malformed systems and ids; SQL-like ids are inert.
  bad(await call(base, lr('AIS-000000000000')), 404, 'LLM_RAG_SYSTEM_NOT_FOUND');
  bad(await call(base, lr('AI-001', '/configurations'), { ...RAG_CONFIG, submissionKey: randomUUID() }), 403, 'LLM_RAG_FIXTURE_READ_ONLY');
  bad(await call(base, lr('nope')), 400, 'LLM_RAG_INVALID_SYSTEM_ID');
  bad(await call(base, lr(a.id, "/evaluations/LEV-0000000000000000' OR 1=1")), 404, 'LLM_RAG_EVALUATION_NOT_FOUND');
  bad(await call(base, lr(a.id, '/documents/..%2F..%2Fetc%2Fpasswd')), 404, 'LLM_RAG_DOCUMENT_NOT_FOUND');
  bad(await call(base, lr(a.id, '/configurations/LRC-0000000000000000')), 404, 'LLM_RAG_CONFIGURATION_NOT_FOUND');
  // Revisions and stale writes.
  bad(await call(base, lr(a.id, `/suites/${wa.suite.suiteId}`), { expectedRevision: 1, testCases: TEST_CASES, changeReason: 'Nothing changed', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'LLM_RAG_NO_CHANGE');
  bad(await call(base, lr(a.id, `/configurations/${wa.c.configurationId}`), { purpose: 'Stale purpose change here', expectedRevision: 7, changeReason: 'Stale', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'LLM_RAG_STALE_REVISION');
  // Sizes, methods, media type, origin, query strings.
  bad(await call(base, lr(a.id, '/evaluations'), JSON.stringify({ executions: 'x'.repeat(3_300_000) })), 413, 'LLM_RAG_REQUEST_TOO_LARGE');
  bad(await evaluate(base, a.id, wa, EXEC_RESOLVED.map((x) => ({ ...x, response: 'y'.repeat(8001) })), ['15', '22']), 413, 'LLM_RAG_REQUEST_TOO_LARGE');
  bad(await call(base, lr(a.id, '/evaluations'), '{"bad json'), 400);
  bad(await call(base, lr(a.id, '/evaluations'), '{}', { headers: { 'Content-Type': 'text/plain' } }), 415);
  bad(await call(base, lr(a.id), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, lr(a.id, '/knowledge-sources')), 405, 'LLM_RAG_METHOD_NOT_ALLOWED');
  bad(await call(base, lr(a.id, `/snapshots/${wa.snap.snapshotId}`), {}, { method: 'PATCH' }), 405, 'LLM_RAG_METHOD_NOT_ALLOWED');
  bad(await call(base, lr(a.id, '/configurations?x=1')), 400, 'LLM_RAG_INVALID_INPUT');
  bad(await call(base, lr(a.id, '/evaluations?limit=999')), 400, 'LLM_RAG_INVALID_INPUT');
  assert.equal((await call(base, '/governance/alerts?category=RAG_EVALUATION')).status, 200);
  assert.equal((await call(base, '/governance/alerts?ruleId=GMR-LLM-002')).status, 200);
  // Loopback only (when this host has a non-loopback interface).
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) {
    const remote = base.replace('127.0.0.1', lan.address);
    const r = await call(remote, lr(a.id));
    assert.equal(r.status, 403); assert.equal(r.body.code, 'REGISTRATION_LOCAL_ONLY');
    assert.equal((await call(remote, lr(a.id, '/configurations'), { ...RAG_CONFIG, applicationName: 'Remote', submissionKey: randomUUID() })).status, 403);
  } else t.diagnostic('no non-loopback IPv4 interface: loopback restriction covered by the shared registry guard tests');
  await stop(child, 'SIGKILL');
});

test('scheduled monitoring reads stored findings only: no recorded execution is re-evaluated and no duplicate alert is created', async () => {
  const env = tempRegistryEnv();
  const s = await start({ ...env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '5' });
  const sys = await register(s.base, 'Scheduled RAG Assistant');
  const w = await buildRag(s.base, sys.id);
  assert.equal((await evaluate(s.base, sys.id, w, EXEC_BREACHING, ['01', '08'])).status, 201);
  const before = await llmAlerts(s.base);
  let after = (await call(s.base, '/governance/monitoring/evaluations/latest')).body;
  for (let i = 0; i < 40 && after.latest?.trigger !== 'SCHEDULED'; i++) { await new Promise((r) => setTimeout(r, 500)); after = (await call(s.base, '/governance/monitoring/evaluations/latest')).body; }
  assert.equal(after.latest.trigger, 'SCHEDULED'); assert.equal(after.latest.outcome, 'COMPLETED'); assert.equal(after.latest.newAlerts, 0);
  assert.equal((await call(s.base, lr(sys.id, '/evaluations'))).body.page.total, 1, 'no evaluation was created by the schedule');
  assert.deepEqual((await llmAlerts(s.base)).map((a) => [a.alertId, a.revision]), before.map((a) => [a.alertId, a.revision]));
  await stop(s.child, 'SIGKILL');
});
