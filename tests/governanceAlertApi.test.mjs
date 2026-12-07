import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-16 — governance monitoring & alerting over HTTP against the real server process (own port range
// 48500–49999): every rule end to end on real stored records, acknowledgment without remediation, no
// duplicates on repeat, clearing and correlation on source changes, preservation of risk decisions,
// authorization, mappings, evidence bytes, reviews and Pulse state, consistent errors, the local-only
// boundary, periodic in-process evaluation, and a hard process kill + restart on the same temp databases.

const children = new Set();
async function start(env) {
  const port = 48500 + Math.floor(Math.random() * 1500);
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
const REG = '/registry/systems';
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData/;
const input = (over = {}) => ({ name: 'Loan Pre-Screening Model', purpose: 'Pre-screens synthetic loan applications for manual review', owner: 'Credit Risk Team', systemType: 'ML', domain: 'Lending', lifecycleStage: 'DEVELOPMENT', ...over });
async function registered(base, over) { const r = await call(base, REG, input(over)); assert.equal(r.status, 201, r.text); return r.body.record; }
const assess = async (base, id, legal, rev = 1) => { const r = await call(base, `${REG}/${id}/risk-assessments`, { legalApplicability: legal, controlStatus: 'PASSED', basis: 'Synthetic declaration for alerting tests', expectedRevision: rev, submissionKey: randomUUID() }); assert.equal(r.status, 201, r.text); return r.body.assessment; };
const evaluate = async (base) => { const r = await call(base, '/governance/monitoring/evaluations', {}); assert.equal(r.status, 201, r.text); return r.body.run; };
const alerts = async (base, q = '') => { const r = await call(base, '/governance/alerts' + (q ? '?' + q : '')); assert.equal(r.status, 200, r.text); return r.body; };
const byRule = async (base, ruleId, status = 'All') => (await alerts(base, `ruleId=${ruleId}${status === 'All' ? '' : '&status=' + status}`)).alerts;
const TXT = Buffer.from('Synthetic model validation summary v1\nNo real data.\n');
const rv = (id) => `${REG}/${id}/governance-reviews`;

test('end-to-end alerting on real stored records — acknowledgment, correlation, clearing, preservation and hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const stateBefore = (await call(base, '/state')).body;
  const sys = await registered(base);

  // Rule catalog and empty state.
  const rules = await call(base, '/governance/monitoring/rules');
  assert.equal(rules.status, 200); assert.equal(rules.body.rules.length, 48); /* QUICKWIN-25: +4 governance operating-model rules; QUICKWIN-24: +3 incident management rules; QUICKWIN-18: +5 performance / fairness rules; QUICKWIN-19: +6 LLM / RAG rules; QUICKWIN-20: +6 agentic runtime rules; QUICKWIN-21: +3 AI lineage rules; QUICKWIN-22: +5 third-party AI risk rules; QUICKWIN-23: +4 regulatory traceability rules */ assert.deepEqual(rules.body.rules.slice(44).map((r) => r.ruleId), ['GMR-OPS-001', 'GMR-OPS-002', 'GMR-OPS-003', 'GMR-OPS-004']); assert.deepEqual(rules.body.rules.slice(41, 44).map((r) => r.ruleId), ['GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003']); assert.deepEqual(rules.body.rules.slice(37, 41).map((r) => r.ruleId), ['GMR-REG-001', 'GMR-REG-002', 'GMR-REG-003', 'GMR-REG-004']); assert.deepEqual(rules.body.rules.slice(32, 37).map((r) => r.ruleId), ['GMR-TPR-001', 'GMR-TPR-002', 'GMR-TPR-003', 'GMR-TPR-004', 'GMR-TPR-005']); assert.deepEqual(rules.body.rules.slice(29, 32).map((r) => r.ruleId), ['GMR-LIN-001', 'GMR-LIN-002', 'GMR-LIN-003']); assert.deepEqual(rules.body.rules.slice(23, 29).map((r) => r.ruleId), ['GMR-AGT-001', 'GMR-AGT-002', 'GMR-AGT-003', 'GMR-AGT-004', 'GMR-AGT-005', 'GMR-AGT-006']); assert.deepEqual(rules.body.rules.slice(17, 23).map((r) => r.ruleId), ['GMR-LLM-001', 'GMR-LLM-002', 'GMR-LLM-003', 'GMR-RAG-001', 'GMR-RAG-002', 'GMR-RAG-003']); assert.deepEqual(rules.body.rules.slice(8, 12).map((r) => r.ruleId), ['GMR-DRFT-001', 'GMR-DRFT-002', 'GMR-DRFT-003', 'GMR-DRFT-004']); assert.deepEqual(rules.body.rules.slice(0, 8).map((r) => r.ruleId), ['GMR-RISK-001', 'GMR-RISK-002', 'GMR-CTRL-001', 'GMR-EVID-001', 'GMR-REVW-001', 'GMR-REVW-002', 'GMR-COV-001', 'GMR-COV-002']); assert.equal(rules.body.boundary.authorizationStatus, 'UNKNOWN');
  assert.equal((await call(base, '/governance/monitoring/evaluations/latest')).body.health, 'NOT_EVALUATED');

  // 1. BLOCKED → critical alert with the factual references.
  const a1 = await assess(base, sys.id, 'PROHIBITED');
  assert.equal(a1.decision, 'BLOCKED');
  const run1 = await evaluate(base);
  assert.equal(run1.outcome, 'COMPLETED'); assert.equal(run1.systemsEvaluated, 1);
  const blocked = (await byRule(base, 'GMR-RISK-001'))[0];
  assert.equal(blocked.severity, 'CRITICAL'); assert.equal(blocked.status, 'OPEN'); assert.equal(blocked.systemId, sys.id);
  assert.equal(blocked.sourceRecordId, a1.eventId); assert.equal(blocked.context.policyVersion, a1.policyVersion); assert.equal(blocked.context.decision, 'BLOCKED');
  assert.equal(blocked.lastEvaluationId, run1.runId); assert.equal(blocked.sourceLink.section, 'assessment');
  assert.equal((await byRule(base, 'GMR-COV-001')).length, 0, 'an assessed system gets no "no assessment" alert');

  // 2. Acknowledge with a note: condition stays active, decision stays BLOCKED, authorization UNKNOWN.
  const ack = await call(base, `/governance/alerts/${blocked.alertId}/acknowledgments`, { note: 'Escalated to credit model owner for follow-up', expectedRevision: blocked.revision, submissionKey: randomUUID() });
  assert.equal(ack.status, 201, ack.text);
  assert.equal(ack.body.alert.status, 'ACKNOWLEDGED'); assert.equal(ack.body.alert.conditionState, 'ACTIVE'); assert.equal(ack.body.alert.actorVerification, 'unverified'); assert.equal(ack.body.alert.acknowledgedBy, null);
  const assessed = (await call(base, `${REG}/${sys.id}/risk-assessments`)).body.records;
  assert.equal(assessed.length, 1); assert.equal(assessed[0].decision, 'BLOCKED'); assert.equal(assessed[0].facts.authorizationStatus, 'UNKNOWN');

  // 3. Repeat evaluation: no duplicate alert, no new history.
  const histBefore = (await call(base, `/governance/alerts/${blocked.alertId}/history`)).body.page.total;
  const run2 = await evaluate(base);
  assert.equal(run2.newAlerts, 0); assert.equal((await byRule(base, 'GMR-RISK-001')).length, 1);
  assert.equal((await call(base, `/governance/alerts/${blocked.alertId}/history`)).body.page.total, histBefore);

  // 4. Mapping on a1, then a newer assessment → mapping requires review; BLOCKED clears; REVIEW_REQUIRED appears.
  const mapping = (await call(base, `${REG}/${sys.id}/control-mappings`, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Underwriters act on model output', responsibleOwner: 'Credit Ops', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() })).body.mapping;
  assert.ok(mapping?.mappingId);
  await evaluate(base);
  assert.equal((await byRule(base, 'GMR-CTRL-001')).length, 0, 'a current mapping raises no stale-context alert');
  const a2 = await assess(base, sys.id, 'UNKNOWN');
  assert.equal(a2.decision, 'REVIEW_REQUIRED');
  const run3 = await evaluate(base);
  assert.equal(run3.clearedAlerts, 1);
  const map = (await byRule(base, 'GMR-CTRL-001'))[0];
  assert.equal(map.sourceRecordId, mapping.mappingId); assert.equal(map.context.linkedAssessment.eventId, a1.eventId); assert.equal(map.context.latestAssessment.eventId, a2.eventId);
  assert.equal((await byRule(base, 'GMR-RISK-002'))[0].sourceRecordId, a2.eventId);
  const clearedBlocked = (await call(base, `/governance/alerts/${blocked.alertId}`)).body;
  assert.equal(clearedBlocked.alert.status, 'CLEARED');
  assert.deepEqual(clearedBlocked.events.map((e) => e.eventType), ['CLEARED', 'ACKNOWLEDGED', 'DETECTED']);
  const mapAfter = (await call(base, `${REG}/${sys.id}/control-mappings/${mapping.mappingId}/history`)).body;
  assert.equal(mapAfter.mapping.revision, 1, 'monitoring never rewrites the mapping'); assert.equal(mapAfter.mapping.assessmentContext.eventId, a1.eventId); assert.equal(mapAfter.mapping.implementationStatus, 'IN_PROGRESS');

  // 5. Evidence with a MATCHED integrity check raises no integrity alert; bytes unchanged.
  const evd = await call(base, `${REG}/${sys.id}/evidence`, { title: 'Validation summary', category: 'MODEL_EVALUATION', fileName: 'validation.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'), controlMappingId: mapping.mappingId, assessmentEventId: a2.eventId, submissionKey: randomUUID() });
  assert.equal(evd.status, 201, evd.text);
  assert.equal((await call(base, `${REG}/${sys.id}/evidence/${evd.body.record.evidenceId}/integrity-checks`, { submissionKey: randomUUID() })).body.integrity.result, 'MATCHED');
  await evaluate(base);
  assert.equal((await byRule(base, 'GMR-EVID-001')).length, 0);

  // 6. Review: submit → start → finding → request changes → Changes Requested alert; new assessment → context-changed alert.
  const fp = async () => (await call(base, rv(sys.id))).body.contextFingerprint;
  const rid = (await call(base, rv(sys.id), { title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review recorded risk, controls and evidence of the model', justification: 'First review after registration and assessment', submissionKey: randomUUID() })).body.review.reviewId;
  const act = async (body) => { const r = await call(base, `${rv(sys.id)}/${rid}`, { submissionKey: randomUUID(), ...body }, { method: 'PATCH' }); assert.equal(r.status, 201, r.text); return r.body.review; };
  await act({ action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: await fp() });
  await act({ action: 'START_REVIEW', expectedRevision: 2 });
  const f = await call(base, `${rv(sys.id)}/${rid}/findings`, { category: 'EVIDENCE_GAP', priority: 'HIGH', description: 'Fairness evaluation evidence is missing', followUpAction: 'Submit a fairness evaluation', expectedRevision: 3, submissionKey: randomUUID() });
  assert.equal(f.status, 201, f.text);
  await act({ action: 'REQUEST_CHANGES', reason: 'Fairness evidence required before outcome', expectedRevision: 4 });
  await evaluate(base);
  const cr = (await byRule(base, 'GMR-REVW-002'))[0];
  assert.equal(cr.sourceRecordId, rid); assert.equal(cr.context.openFindingCount, 1); assert.equal(cr.context.findings[0].category, 'EVIDENCE_GAP');
  assert.equal((await byRule(base, 'GMR-REVW-001')).length, 0, 'baseline still current');
  const a3 = await assess(base, sys.id, 'PROHIBITED');
  await evaluate(base);
  const ctxAlert = (await byRule(base, 'GMR-REVW-001'))[0];
  assert.equal(ctxAlert.sourceRecordId, rid); assert.equal(ctxAlert.context.changes[0].kind, 'ASSESSMENT_CHANGED');
  // BLOCKED recurs on the SAME alert record (occurrence 2), not a duplicate.
  const recurred = (await byRule(base, 'GMR-RISK-001'));
  assert.equal(recurred.length, 1); assert.equal(recurred[0].alertId, blocked.alertId); assert.equal(recurred[0].occurrence, 2); assert.equal(recurred[0].status, 'OPEN'); assert.equal(recurred[0].sourceRecordId, a3.eventId);

  // Preservation: review status/outcome, decisions, authorization, Pulse/fixture state.
  const review = (await call(base, `${rv(sys.id)}/${rid}`)).body.review;
  assert.equal(review.status, 'CHANGES_REQUESTED'); assert.equal(review.outcome, null); assert.equal(review.revision, 5);
  const decisions = (await call(base, `${REG}/${sys.id}/risk-assessments`)).body.records.map((r) => r.decision);
  assert.deepEqual(decisions, ['BLOCKED', 'REVIEW_REQUIRED', 'BLOCKED']);
  const stateAfter = (await call(base, '/state')).body;
  assert.deepEqual(stateAfter.systems, stateBefore.systems); assert.deepEqual(stateAfter.evidence, stateBefore.evidence); assert.equal(stateAfter.approvalStatus, stateBefore.approvalStatus); assert.equal(stateAfter.alertRaised, false);
  const dl = await fetch(`${base}${REG}/${sys.id}/evidence/${evd.body.record.evidenceId}/download`);
  assert.equal(Buffer.from(await dl.arrayBuffer()).equals(TXT), true);
  assert.equal((await call(base, `${REG}/${sys.id}/history`)).body.records.length, 0, 'owner/lifecycle unchanged');

  // Filters and the per-system route.
  const crit = await alerts(base, 'severity=CRITICAL&status=ACTIVE');
  assert.ok(crit.alerts.every((a) => a.severity === 'CRITICAL' && a.conditionState === 'ACTIVE'));
  const clearedNow = (await alerts(base, 'status=CLEARED')).alerts;
  assert.deepEqual(clearedNow.map((x) => x.ruleId).sort(), ['GMR-COV-002', 'GMR-RISK-002'], 'no-review cleared by the review; REVIEW_REQUIRED cleared by the newer BLOCKED assessment');
  assert.ok(clearedNow.every((x) => x.status === 'CLEARED' && x.evaluationResult === 'CONDITION_ABSENT'));
  assert.equal((await alerts(base, 'systemId=AIS-FFFFFFFFFFFF')).alerts.length, 0);
  const mine = await call(base, `${REG}/${sys.id}/governance-alerts`);
  assert.equal(mine.status, 200); assert.ok(mine.body.alerts.length >= 4); assert.ok(mine.body.alerts.every((a) => a.systemId === sys.id));

  // Hard kill + restart on the same databases: alerts, acknowledgments, history and runs persist.
  const snapshot = { list: await alerts(base), latest: (await call(base, '/governance/monitoring/evaluations/latest')).body, hist: (await call(base, `/governance/alerts/${blocked.alertId}/history`)).body };
  await stop(first.child, 'SIGKILL');
  await assert.rejects(fetch(base + '/health'));
  const second = await start(env);
  const after = await alerts(second.base);
  assert.deepEqual(after.counts, snapshot.list.counts); assert.deepEqual(after.alerts.map((a) => a.alertId).sort(), snapshot.list.alerts.map((a) => a.alertId).sort());
  assert.deepEqual((await call(second.base, `/governance/alerts/${blocked.alertId}/history`)).body.events, snapshot.hist.events);
  const latestAfter = (await call(second.base, '/governance/monitoring/evaluations/latest')).body;
  assert.equal(latestAfter.latest.runId, snapshot.latest.latest.runId); assert.equal(latestAfter.totalRuns, snapshot.latest.totalRuns);
  const run4 = await evaluate(second.base);
  assert.equal(run4.newAlerts, 0); assert.equal(run4.clearedAlerts, 0);
  await stop(second.child);
});

test('recorded integrity mismatch (isolated temp database) raises a HIGH alert; a later MATCHED check clears it', async () => {
  const env = tempRegistryEnv();
  const s = await start(env);
  const sys = await registered(s.base, { name: 'Integrity Fixture Model' });
  const rec = (await call(s.base, `${REG}/${sys.id}/evidence`, { title: 'Model card', category: 'MODEL_EVALUATION', fileName: 'card.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'), submissionKey: randomUUID() })).body.record;
  await stop(s.child, 'SIGKILL');
  let db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  try { db.prepare('UPDATE evidence_artifacts SET content = ? WHERE evidence_id = ?').run(Buffer.from('tampered test bytes'), rec.evidenceId); } finally { db.close(); }
  const s2 = await start(env);
  assert.equal((await call(s2.base, `${REG}/${sys.id}/evidence/${rec.evidenceId}/integrity-checks`, { submissionKey: randomUUID() })).body.integrity.result, 'MISMATCH');
  const run = await evaluate(s2.base);
  const al = (await byRule(s2.base, 'GMR-EVID-001'))[0];
  assert.equal(run.newAlerts >= 1, true); assert.equal(al.severity, 'HIGH'); assert.equal(al.sourceRecordId, rec.evidenceId); assert.equal(al.context.integrityResult, 'MISMATCH'); assert.equal(al.sourceLink.section, 'evidence');
  const meta = (await call(s2.base, `${REG}/${sys.id}/evidence/${rec.evidenceId}`)).body.record;
  assert.equal(meta.status, 'SUBMITTED'); assert.equal(meta.sha256, rec.sha256); assert.equal(meta.revision, rec.revision, 'monitoring never changes evidence');
  await stop(s2.child, 'SIGKILL');
  db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  try { db.prepare('UPDATE evidence_artifacts SET content = ? WHERE evidence_id = ?').run(TXT, rec.evidenceId); } finally { db.close(); }
  const s3 = await start(env);
  await evaluate(s3.base);
  assert.equal((await byRule(s3.base, 'GMR-EVID-001', 'ACTIVE')).length, 1, 'monitoring reuses the RECORDED result; it does not re-hash files');
  assert.equal((await call(s3.base, `${REG}/${sys.id}/evidence/${rec.evidenceId}/integrity-checks`, { submissionKey: randomUUID() })).body.integrity.result, 'MATCHED');
  await evaluate(s3.base);
  assert.equal((await call(s3.base, `/governance/alerts/${al.alertId}`)).body.alert.status, 'CLEARED');
  await stop(s3.child);
});

test('HTTP boundary: validation, forged actor/clearance, unknown ids, methods, media type, origin, fixtures and loopback', async (t) => {
  const env = tempRegistryEnv();
  const s = await start(env);
  const base = s.base;
  const sys = await registered(base, { name: 'Boundary Test Model' });
  await assess(base, sys.id, 'PROHIBITED');
  await evaluate(base);
  const a = (await byRule(base, 'GMR-RISK-001'))[0];
  const ackPath = `/governance/alerts/${a.alertId}/acknowledgments`;
  const bad = async (r, status, code) => { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body.code, code); assert.doesNotMatch(r.text, SAFE); };
  await bad(await call(base, ackPath, { note: 'Seen and following up', expectedRevision: a.revision, submissionKey: randomUUID(), acknowledgedBy: 'cfo@example.test' }), 400, 'GOVERNANCE_ALERT_ACTOR_NOT_ACCEPTED');
  await bad(await call(base, ackPath, { note: 'Seen and following up', expectedRevision: a.revision, submissionKey: randomUUID(), status: 'CLEARED' }), 400, 'GOVERNANCE_ALERT_STATE_NOT_ACCEPTED');
  await bad(await call(base, ackPath, { note: 'Seen and following up', expectedRevision: a.revision, submissionKey: randomUUID(), conditionState: 'CLEARED' }), 400, 'GOVERNANCE_ALERT_STATE_NOT_ACCEPTED');
  await bad(await call(base, ackPath, { note: 'short', expectedRevision: a.revision, submissionKey: randomUUID() }), 400, 'GOVERNANCE_ALERT_INVALID_INPUT');
  await bad(await call(base, ackPath, '{not json'), 400);
  await bad(await call(base, ackPath, { note: 'Stale revision attempt', expectedRevision: a.revision + 3, submissionKey: randomUUID() }), 409, 'GOVERNANCE_ALERT_STALE_REVISION');
  await bad(await call(base, '/governance/alerts/GAL-FFFFFFFFFFFFFFFF'), 404, 'GOVERNANCE_ALERT_NOT_FOUND');
  await bad(await call(base, '/governance/alerts/GAL-FFFFFFFFFFFFFFFF/acknowledgments', { note: 'Unknown alert attempt', expectedRevision: 1, submissionKey: randomUUID() }), 404, 'GOVERNANCE_ALERT_NOT_FOUND');
  await bad(await call(base, "/governance/alerts/x'%20OR%201=1"), 400, 'GOVERNANCE_ALERT_INVALID_ID');
  await bad(await call(base, '/governance/alerts?severity=LOW'), 400, 'GOVERNANCE_ALERT_INVALID_INPUT');
  await bad(await call(base, '/governance/monitoring/evaluations', { trigger: 'SCHEDULED' }), 400, 'GOVERNANCE_ALERT_INVALID_INPUT');
  await bad(await call(base, '/governance/monitoring/rules', {}), 405, 'GOVERNANCE_ALERT_METHOD_NOT_ALLOWED');
  await bad(await call(base, `/governance/alerts/${a.alertId}`, { x: 1 }, { method: 'PATCH' }), 405, 'GOVERNANCE_ALERT_METHOD_NOT_ALLOWED');
  await bad(await call(base, '/governance/monitoring/evaluations', '{}', { headers: { 'Content-Type': 'text/plain' } }), 415, 'GOVERNANCE_ALERT_UNSUPPORTED_MEDIA_TYPE');
  await bad(await call(base, '/governance/monitoring/rules?x=1'), 400, 'GOVERNANCE_ALERT_INVALID_INPUT');
  await bad(await call(base, '/governance/monitoring/evaluations?x=1', {}), 400, 'GOVERNANCE_ALERT_INVALID_INPUT');
  // Regression guard (found in QUICKWIN-16): a refused query string on a QUICKWIN-15 review write no longer crashes the API.
  await bad(await call(base, `${rv(sys.id)}?x=1`, { title: 'Query string review' }), 400, 'GOVERNANCE_REVIEW_INVALID_INPUT');
  assert.equal((await call(base, '/health')).status, 200, 'API still running');
  await bad(await call(base, `${REG}/AI-001/governance-alerts`), 403, 'GOVERNANCE_ALERT_FIXTURE_NOT_MONITORED');
  await bad(await call(base, `${REG}/AIS-FFFFFFFFFFFF/governance-alerts`), 404, 'GOVERNANCE_ALERT_SYSTEM_NOT_FOUND');
  await bad(await call(base, '/governance/alerts', undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  // Repeated acknowledgment: same key replays; a new key is refused as already acknowledged.
  const key = randomUUID();
  assert.equal((await call(base, ackPath, { note: 'Seen and following up', expectedRevision: a.revision, submissionKey: key })).status, 201);
  const replay = await call(base, ackPath, { note: 'Seen and following up', expectedRevision: a.revision, submissionKey: key });
  assert.equal(replay.status, 200); assert.equal(replay.body.replayed, true);
  await bad(await call(base, ackPath, { note: 'Seen and following up again', expectedRevision: a.revision + 1, submissionKey: randomUUID() }), 409, 'GOVERNANCE_ALERT_ALREADY_ACKNOWLEDGED');
  // Fixture systems are never part of alerting.
  assert.ok((await alerts(base)).alerts.every((x) => /^AIS-/.test(x.systemId)));
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan) { t.skip('no non-loopback IPv4 interface on this host'); await stop(s.child); return; }
  for (const p of ['/governance/alerts', '/governance/monitoring/rules', '/governance/monitoring/evaluations/latest', `/governance/alerts/${a.alertId}`]) {
    const r = await call(`http://${lan.address}:${s.port}/api`, p);
    assert.equal(r.status, 403, p); assert.equal(r.body.code, 'GOVERNANCE_ALERT_LOCAL_ONLY');
  }
  const w = await call(`http://${lan.address}:${s.port}/api`, '/governance/monitoring/evaluations', {});
  assert.equal(w.status, 403);
  await stop(s.child);
});

test('periodic in-process evaluation: startup catch-up then interval runs; unchanged runs coalesce without duplicate history', async () => {
  const env = tempRegistryEnv();
  const s = await start({ ...env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '5' });
  const sys = await registered(s.base, { name: 'Scheduled Model' });
  await assess(s.base, sys.id, 'PROHIBITED');
  const deadline = Date.now() + 20000;
  let latest;
  for (;;) {
    latest = (await call(s.base, '/governance/monitoring/evaluations/latest')).body;
    if (latest.recent.some((r) => r.trigger === 'SCHEDULED' && r.repeatCount >= 2) || Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal(latest.schedule.mode, 'PERIODIC'); assert.equal(latest.schedule.intervalSeconds, 5); assert.ok(latest.schedule.nextRunAt);
  assert.ok(latest.recent.some((r) => r.trigger === 'STARTUP'), 'startup catch-up ran');
  const sched = latest.recent.find((r) => r.trigger === 'SCHEDULED');
  assert.ok(sched && sched.repeatCount >= 2, 'unchanged scheduled runs coalesce');
  const blocked = (await byRule(s.base, 'GMR-RISK-001'))[0];
  assert.equal((await call(s.base, `/governance/alerts/${blocked.alertId}/history`)).body.page.total, 1, 'one DETECTED event, no repeats');
  assert.equal(latest.health, 'COMPLETE');
  await stop(s.child);
});
