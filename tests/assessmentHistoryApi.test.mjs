import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';

// QUICKWIN-07 — Persistent Local Governance History over HTTP against the real server process,
// including a real process stop/start against the same history file.

const children = new Set();
async function start(env) {
  // QUICKWIN-15: own port range (36000–37499 overlapped approvalApi/monitorApi; test files run in parallel and a
  // collision made the health probe reach another file's server).
  const port = 47000 + Math.floor(Math.random() * 1500);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, ...env, PORT: String(port) } });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  children.add(child);
  child.on('exit', () => children.delete(child));
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) return { base, child, stderr: () => stderr }; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  throw new Error('API startup timed out');
}
async function stop(child) { if (child.exitCode !== null) return; const exited = once(child, 'exit'); child.kill(); await exited; }
test.after(async () => { for (const c of [...children]) await stop(c); });
const call = async (base, p, body, headers = {}) => {
  const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, body: JSON.parse(text), text, headers: r.headers };
};
const history = (base, qs = '') => call(base, '/governance/assessment-history' + qs);

test('restart persistence: the same record (id, system, decision, policy, timestamp) is served after a real process restart', async () => {
  const env = tempHistoryEnv();
  const first = await start(env);
  const assess = await call(first.base, '/risk/evaluate', { systemId: 'AI-002' });
  assert.equal(assess.status, 200);
  assert.equal(assess.body.decision, 'REVIEW_REQUIRED');
  const before = await history(first.base);
  assert.equal(before.status, 200);
  assert.equal(before.body.records.length, 1);
  const rec = before.body.records[0];
  assert.equal(rec.aiSystemId, 'AI-002');
  assert.equal(rec.decision, assess.body.decision);
  assert.equal(rec.policyVersion, assess.body.policyVersion);
  assert.equal(rec.eventType, 'risk.assessment.completed');
  assert.equal(rec.eventId, assess.body.assessmentEventId, 'the response reports the persisted event id');
  assert.ok(Math.abs(Date.parse(rec.recordedAt) - Date.now()) < 60_000, 'server-generated current timestamp');
  await stop(first.child);

  const second = await start(env);
  const after = await history(second.base);
  assert.equal(after.status, 200);
  assert.deepEqual(after.body.records, [rec]);
  // The in-memory ledger was reset by the restart; the persisted history was not.
  const state = await call(second.base, '/state');
  assert.equal(state.body.audit.some((a) => a.type === 'RISK'), false);

  const again = await call(second.base, '/risk/evaluate', { systemId: 'AI-002' });
  assert.equal(again.status, 200);
  const both = await history(second.base, '?systemId=AI-002');
  assert.equal(both.body.records.length, 2);
  assert.notEqual(both.body.records[0].eventId, rec.eventId);
  assert.equal(both.body.records[0].sequence, rec.sequence + 1);
  assert.deepEqual(both.body.records[1], rec, 'the earlier record is not rewritten');
  await stop(second.child);
});

test('one assessment creates exactly one record, linked from the in-memory ledger entry; response adds only assessmentEventId', async () => {
  const { base } = await start(tempHistoryEnv());
  const r = await call(base, '/risk/evaluate', { systemId: 'AI-001' });
  const h = await history(base);
  assert.equal(h.body.page.total, 1);
  assert.deepEqual(r.body, { systemId: 'AI-001', legalGate: 'CLEARED_FOR_DEMO', controlGate: 'PASSED', authorizationGate: 'APPROVED_DEMO', decision: 'ELIGIBLE_FOR_APPROVAL', policyVersion: 'demo-v1', assessmentEventId: h.body.records[0].eventId });
  const state = await call(base, '/state');
  const risk = state.body.audit.filter((a) => a.type === 'RISK');
  assert.equal(risk.length, 1);
  assert.equal(risk[0].assessmentEventId, h.body.records[0].eventId);
  assert.equal(risk[0].description, 'AI-001 evaluated: ELIGIBLE_FOR_APPROVAL');
  // Registry records are not changed by assessments.
  assert.deepEqual(state.body.systems.find((s) => s.id === 'AI-001'), { id: 'AI-001', name: 'Customer Support RAG', purpose: 'Answers based on governed knowledge', owner: 'Maya Chen', type: 'RAG Application', model: 'Claude via Bedrock', risk: 'Medium', status: 'Approved', evidence: 100 });
});

test('concurrent assessments produce distinct, contiguous, uncorrupted records', async () => {
  const env = tempHistoryEnv();
  const { base } = await start(env);
  const ids = ['AI-001', 'AI-002', 'AI-003'];
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => call(base, '/risk/evaluate', { systemId: ids[i % 3] })));
  assert.ok(results.every((r) => r.status === 200));
  const h = await history(base, '?limit=50');
  assert.equal(h.body.records.length, 12);
  assert.equal(new Set(h.body.records.map((r) => r.eventId)).size, 12);
  assert.deepEqual(h.body.records.map((r) => r.sequence), Array.from({ length: 12 }, (_, i) => 12 - i));
  const raw = new DatabaseSync(env.GOVERNANCE_HISTORY_PATH, { readOnly: true });
  assert.equal(raw.prepare('SELECT COUNT(DISTINCT event_id) AS n FROM assessment_events').get().n, 12);
  raw.close();
  assert.equal(h.body.integrity.unreadableRecords, 0);
});

test('pagination and filtering: bounded newest-first pages with before cursor; provenance labelled', async () => {
  const { base } = await start(tempHistoryEnv());
  for (const id of ['AI-001', 'AI-002', 'AI-002', 'AI-003', 'AI-002']) await call(base, '/risk/evaluate', { systemId: id });
  const p1 = await history(base, '?limit=2');
  assert.deepEqual(p1.body.records.map((r) => r.sequence), [5, 4]);
  assert.deepEqual(p1.body.page, { limit: 2, returned: 2, total: 5, nextBefore: 4 });
  const p2 = await history(base, `?limit=2&before=${p1.body.page.nextBefore}`);
  assert.deepEqual(p2.body.records.map((r) => r.sequence), [3, 2]);
  const f = await history(base, '?systemId=AI-002');
  assert.deepEqual(f.body.records.map((r) => r.sequence), [5, 3, 2]);
  assert.deepEqual(f.body.filter, { systemId: 'AI-002' });
  assert.equal(f.body.provenance.label, 'Persistent Local Governance History');
  assert.match(f.body.provenance.limitations, /Not tamper-proof, immutable/);
  assert.equal(f.headers.get('cache-control'), 'no-store');
});

test('validation: unknown system 404, malformed ids/limits/params 400, write methods not routed', async () => {
  const { base } = await start(tempHistoryEnv());
  assert.equal((await history(base, '?systemId=AI-404')).status, 404);
  for (const qs of ['?systemId=%3Cimg%3E', '?systemId=..%2F..%2Fetc', '?limit=51', '?limit=0', '?before=-3', '?role=approver', '?limit=5&limit=6']) {
    const r = await history(base, qs);
    assert.equal(r.status, 400, qs);
    assert.equal('records' in r.body, false);
  }
  assert.equal((await call(base, '/governance/assessment-history', {})).status, 404);
});

test('caller-supplied role or actor is never recorded as identity', async () => {
  const env = tempHistoryEnv();
  const { base } = await start(env);
  const r = await call(base, '/risk/evaluate', { systemId: 'AI-003', role: 'approver', actorSubject: 'ceo@example.com', token: 'tok-should-not-persist' });
  assert.equal(r.status, 200);
  const rec = (await history(base)).body.records[0];
  assert.equal(rec.actorSubject, null);
  assert.equal(rec.actorVerification, 'unverified');
  const db = new DatabaseSync(env.GOVERNANCE_HISTORY_PATH, { readOnly: true });
  const raw = JSON.stringify(db.prepare('SELECT * FROM assessment_events').all());
  db.close();
  for (const forbidden of ['approver', 'ceo@example.com', 'tok-should-not-persist', 'role', 'token']) assert.equal(raw.includes(forbidden), false, forbidden);
});

test('storage unavailable (refused path): assessment fails closed with 503, no ledger entry, no leaked details', async () => {
  const refused = path.join(process.cwd(), 'server', 'escape.sqlite');
  const { base, stderr } = await start({ GOVERNANCE_HISTORY_PATH: refused });
  const before = (await call(base, '/state')).body.audit.length;
  const r = await call(base, '/risk/evaluate', { systemId: 'AI-002' });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'The assessment could not be durably recorded. No risk decision was recorded.');
  assert.equal('decision' in r.body, false);
  assert.equal((await call(base, '/state')).body.audit.length, before);
  const h = await history(base);
  assert.equal(h.status, 503);
  for (const body of [r.text, h.text]) { assert.equal(/escape\.sqlite|server[\\/]|at .*\.mjs|Error:/.test(body), false, body); }
  assert.equal(fs.existsSync(refused), false, 'nothing written outside the allowed roots');
  assert.match(stderr(), /Assessment history disabled/);
});

test('storage unavailable (location is a directory): 503 for assessment and history', async () => {
  const { dir } = tempHistoryEnv();
  const asDir = path.join(dir, 'occupied.sqlite');
  fs.mkdirSync(asDir);
  const { base } = await start({ GOVERNANCE_HISTORY_PATH: asDir });
  assert.equal((await call(base, '/risk/evaluate', { systemId: 'AI-001' })).status, 503);
  assert.equal((await history(base)).status, 503);
  assert.equal((await call(base, '/health')).status, 200, 'the rest of the API keeps working');
});

test('access boundary: unapproved browser origin refused; non-loopback client refused', async (t) => {
  const { base } = await start(tempHistoryEnv());
  assert.equal((await call(base, '/governance/assessment-history', undefined, { Origin: 'https://unapproved.example' })).status, 403);
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan) { t.skip('no non-loopback IPv4 interface on this host'); return; }
  const remote = await call(base.replace('127.0.0.1', lan.address), '/governance/assessment-history');
  assert.equal(remote.status, 403);
  assert.match(remote.body.error, /restricted to local loopback/);
});

// QUICKWIN-08 — Monitoring assessment signals rebuilt from persisted history across a REAL process
// restart, using the exact browser-side validation and derivation modules over real responses.
import { buildGovernanceSignals } from '../src/monitoringSignals.mjs';
import { classifyHistoryOutcome, HISTORY_DISPLAY_LIMIT } from '../src/assessmentHistoryClient.mjs';

const monitoringSignals = async (base) => {
  const h = await history(base, `?limit=${HISTORY_DISPLAY_LIMIT}`);
  const c = classifyHistoryOutcome({ ok: true, kind: 'success', data: h.body });
  assert.equal(c.ok, true, 'real server response passes browser validation');
  const state = await call(base, '/state');
  const signals = buildGovernanceSignals({ evidence: state.body.evidence, audit: state.body.audit, systems: state.body.systems, assessments: c.result.records });
  return { signals: signals.filter((s) => s.kind === 'assessment'), state: state.body, page: c.result.page };
};

test('QW08 restart: the persisted assessment signal is reconstructed with the same id, system, decision and time; no duplicates; registry unchanged', async () => {
  const env = tempHistoryEnv();
  const first = await start(env);
  const registryBefore = (await call(first.base, '/state')).body.systems;
  const assess = await call(first.base, '/risk/evaluate', { systemId: 'AI-002' });
  assert.equal(assess.status, 200);
  const before = await monitoringSignals(first.base);
  assert.equal(before.state.audit.filter((a) => a.type === 'RISK').length, 1, 'ledger also holds the assessment');
  assert.equal(before.signals.length, 1, 'ledger entry linked by assessmentEventId is not a second signal');
  const [sig] = before.signals;
  assert.deepEqual([sig.origin, sig.recordId, sig.systemId, sig.recordedStatus, sig.classification], ['persisted', assess.body.assessmentEventId, 'AI-002', 'REVIEW_REQUIRED', 'Review']);
  await stop(first.child);
  await assert.rejects(fetch(first.base + '/health'), 'the stopped backend no longer responds');

  const second = await start(env);
  const after = await monitoringSignals(second.base);
  assert.equal(after.state.audit.some((a) => a.type === 'RISK'), false, 'in-memory ledger was reset by the restart');
  assert.deepEqual(after.signals, before.signals, 'same key, event id, system, decision, classification and recorded time');
  assert.deepEqual(after.state.systems, registryBefore, 'risk tier and approval status unchanged');
  // Repeated reads never create records.
  await monitoringSignals(second.base);
  assert.equal((await history(second.base)).body.page.total, 1);
  await stop(second.child);
});

test('QW08 bounded: Monitoring reads at most HISTORY_DISPLAY_LIMIT newest records; the server rejects unbounded limits', async () => {
  const { base, child } = await start(tempHistoryEnv());
  for (let i = 0; i < HISTORY_DISPLAY_LIMIT + 2; i++) assert.equal((await call(base, '/risk/evaluate', { systemId: ['AI-001', 'AI-002', 'AI-003'][i % 3] })).status, 200);
  const m = await monitoringSignals(base);
  assert.equal(m.page.total, HISTORY_DISPLAY_LIMIT + 2);
  assert.equal(m.signals.filter((s) => s.origin === 'persisted').length, HISTORY_DISPLAY_LIMIT);
  // Ledger entries for the 2 oldest (outside the page) remain as ledger-origin signals; none duplicated.
  const ids = m.signals.map((s) => s.recordId);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(m.signals.length, HISTORY_DISPLAY_LIMIT + 2);
  assert.equal((await history(base, '?limit=1000')).status, 400);
  await stop(child);
});
