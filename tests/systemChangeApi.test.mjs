import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-11 — ownership / lifecycle changes and change history over HTTP against the real server
// process, including a real process stop/start against the same registry database file.

const children = new Set();
async function start(env) {
  const port = 39200 + Math.floor(Math.random() * 1500);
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
const call = async (base, p, body, headers = {}, method) => {
  const r = await fetch(base + p, { method: method ?? (body !== undefined ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: json, text, headers: r.headers };
};
const REG = '/registry/systems';
const input = (over = {}) => ({ name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices to the right queue', owner: 'Finance Operations', systemType: 'ML', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', ...over });
const own = (owner, expectedRevision, over = {}) => ({ owner, reason: 'Team reorganisation', expectedRevision, submissionKey: randomUUID(), ...over });
const stage = (lifecycleStage, expectedRevision, over = {}) => ({ lifecycleStage, reason: 'Ready for validation', expectedRevision, submissionKey: randomUUID(), ...over });
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\//;

async function registered(base, over) {
  const r = await call(base, REG, input(over));
  assert.equal(r.status, 201);
  return r.body.record;
}

test('ownership + lifecycle changes over HTTP; independent history entries; survive a real API process restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const rec = await registered(first.base);
  const h0 = await call(first.base, `${REG}/${rec.id}/history`);
  assert.equal(h0.status, 200); assert.equal(h0.body.revision, 1); assert.deepEqual(h0.body.records, []);
  assert.deepEqual(h0.body.record, rec, 'current record is returned with the revision it belongs to');
  assert.equal(h0.body.provenance.label, 'Local AI System Change History');
  assert.match(h0.body.provenance.limitations, /Not tamper-proof, not immutable and not audit-certified/);

  const o = await call(first.base, `${REG}/${rec.id}/ownership`, own('Payments Risk Team', 1));
  assert.equal(o.status, 201); assert.equal(o.body.replayed, false); assert.equal(o.body.revision, 2);
  assert.equal(o.body.record.owner, 'Payments Risk Team');
  assert.deepEqual(Object.keys(o.body).sort(), ['change', 'provenance', 'record', 'replayed', 'revision']);
  const l = await call(first.base, `${REG}/${rec.id}/lifecycle`, stage('TESTING', 2));
  assert.equal(l.status, 201); assert.equal(l.body.record.lifecycleStage, 'TESTING'); assert.equal(l.body.record.owner, 'Payments Risk Team');
  const list = await call(first.base, REG);
  assert.deepEqual(list.body.records, [{ ...rec, owner: 'Payments Risk Team', lifecycleStage: 'TESTING' }], 'registry list shows the updated values with the unchanged QUICKWIN-10 record shape');
  const h1 = await call(first.base, `${REG}/${rec.id}/history`);
  assert.equal(h1.body.revision, 3);
  assert.deepEqual(h1.body.records, [l.body.change, o.body.change], 'two independent entries, newest first');
  assert.deepEqual(h1.body.records.map((c) => [c.changeType, c.previousValue, c.newValue, c.systemId]), [['LIFECYCLE', 'DEVELOPMENT', 'TESTING', rec.id], ['OWNERSHIP', 'Finance Operations', 'Payments Risk Team', rec.id]]);
  assert.ok(h1.body.records.every((c) => c.changedBy === null && c.actorVerification === 'unverified' && /Z$/.test(c.changedAt)));
  assert.deepEqual(h1.body.page, { limit: 20, returned: 2, total: 2 });
  await stop(first.child);

  const second = await start(env);
  assert.deepEqual((await call(second.base, REG)).body.records, list.body.records, 'owner and stage after a real restart');
  assert.deepEqual((await call(second.base, `${REG}/${rec.id}/history`)).body, h1.body, 'history after a real restart');
  const stale = await call(second.base, `${REG}/${rec.id}/ownership`, own('Old Screen Team', 2));
  assert.equal(stale.status, 409); assert.equal(stale.body.code, 'REGISTRY_CHANGE_STALE_REVISION');
  await stop(second.child);
});

test('validation and errors: 400 field errors, invalid transition, unknown 404, fixture 403, method 405; nothing changed; errors sanitized', async () => {
  const { base } = await start(tempRegistryEnv());
  const rec = await registered(base);
  const noReason = await call(base, `${REG}/${rec.id}/ownership`, own('New Team', 1, { reason: '' }));
  assert.equal(noReason.status, 400); assert.equal(noReason.body.code, 'REGISTRY_CHANGE_INVALID_INPUT'); assert.ok(noReason.body.fieldErrors.reason);
  const badOwner = await call(base, `${REG}/${rec.id}/ownership`, own('x', 1));
  assert.equal(badOwner.status, 400); assert.ok(badOwner.body.fieldErrors.owner);
  const withRisk = await call(base, `${REG}/${rec.id}/ownership`, own('New Team', 1, { riskTier: 'Low', approvalStatus: 'APPROVED' }));
  assert.equal(withRisk.status, 400); assert.ok(withRisk.body.fieldErrors.form);
  const skip = await call(base, `${REG}/${rec.id}/lifecycle`, stage('PLANNING', 1));
  assert.equal(skip.status, 201, 'Development -> Planning is permitted');
  const jump = await call(base, `${REG}/${rec.id}/lifecycle`, stage('PRODUCTION', 2));
  assert.equal(jump.status, 400); assert.equal(jump.body.code, 'REGISTRY_CHANGE_INVALID_TRANSITION');
  const newStage = await call(base, `${REG}/${rec.id}/lifecycle`, stage('ARCHIVED', 2));
  assert.equal(newStage.status, 400); assert.ok(newStage.body.fieldErrors.lifecycleStage);
  const unknown = await call(base, `${REG}/AIS-FFFFFFFFFFFF/ownership`, own('New Team', 1));
  assert.equal(unknown.status, 404); assert.equal(unknown.body.code, 'REGISTRY_CHANGE_NOT_FOUND');
  assert.equal((await call(base, `${REG}/AIS-FFFFFFFFFFFF/history`)).status, 404);
  const malformed = await call(base, `${REG}/not-an-id/lifecycle`, stage('TESTING', 1));
  assert.equal(malformed.status, 400); assert.equal(malformed.body.code, 'REGISTRY_CHANGE_INVALID_SYSTEM_ID');
  const encoded = await call(base, `${REG}/AIS-0123ABCD4567%27%20OR%201=1/history`);
  assert.equal(encoded.status, 400);
  for (const fx of ['AI-001', 'AI-002', 'AI-003']) {
    const r = await call(base, `${REG}/${fx}/ownership`, own('Attacker Team', 1));
    assert.equal(r.status, 403); assert.equal(r.body.code, 'REGISTRY_CHANGE_FIXTURE_READ_ONLY');
    assert.equal((await call(base, `${REG}/${fx}/lifecycle`, stage('RETIRED', 1))).status, 403);
  }
  const get = await call(base, `${REG}/${rec.id}/ownership`);
  assert.equal(get.status, 405); assert.equal(get.headers.get('allow'), 'POST');
  const postHistory = await call(base, `${REG}/${rec.id}/history`, {});
  assert.equal(postHistory.status, 405); assert.equal(postHistory.headers.get('allow'), 'GET');
  assert.equal((await call(base, `${REG}/${rec.id}/history?limit=999`)).status, 400);
  assert.equal((await call(base, `${REG}/${rec.id}/ownership?force=1`, own('New Team', 2))).status, 400);
  assert.equal((await call(base, `${REG}/${rec.id}/delete`, {})).status, 404, 'no other sub-resources');
  const notJson = await call(base, `${REG}/${rec.id}/ownership`, '{"owner":');
  assert.equal(notJson.status, 400);
  for (const r of [noReason, badOwner, jump, unknown, malformed, notJson]) assert.doesNotMatch(r.text, SAFE);
  const state = await call(base, '/state');
  assert.deepEqual(state.body.systems.map((s) => [s.id, s.owner]), [['AI-001', 'Maya Chen'], ['AI-002', 'Avery Lewis'], ['AI-003', 'Jordan Patel']], 'fixtures unchanged');
  const now = (await call(base, REG)).body.records[0];
  assert.deepEqual([now.owner, now.lifecycleStage], ['Finance Operations', 'PLANNING']);
});

test('duplicate submission: parallel deliveries of one change action store one change; reused key with other details is 409', async () => {
  const { base } = await start(tempRegistryEnv());
  const rec = await registered(base);
  const body = own('Payments Risk Team', 1);
  const sends = await Promise.all([0, 1, 2].map(() => call(base, `${REG}/${rec.id}/ownership`, body)));
  assert.deepEqual(sends.map((s) => s.status).sort(), [200, 200, 201]);
  assert.equal(new Set(sends.map((s) => s.body.change.changeId)).size, 1);
  const conflict = await call(base, `${REG}/${rec.id}/ownership`, { ...body, owner: 'Other Team' });
  assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'REGISTRY_CHANGE_SUBMISSION_CONFLICT');
  const h = await call(base, `${REG}/${rec.id}/history`);
  assert.equal(h.body.page.total, 1); assert.equal(h.body.revision, 2);
});

test('local boundary applies to change routes: foreign Origin 403, non-JSON 415, oversize 400', async () => {
  const { base } = await start(tempRegistryEnv());
  const rec = await registered(base);
  assert.equal((await call(base, `${REG}/${rec.id}/ownership`, own('New Team', 1), { Origin: 'https://attacker.example' })).status, 403);
  const plain = await call(base, `${REG}/${rec.id}/ownership`, JSON.stringify(own('New Team', 1)), { 'Content-Type': 'text/plain' });
  assert.equal(plain.status, 415); assert.equal(plain.body.code, 'REGISTRATION_UNSUPPORTED_MEDIA_TYPE');
  assert.equal((await call(base, `${REG}/${rec.id}/ownership`, own('New Team', 1, { reason: 'x'.repeat(20000) }))).status, 400);
  assert.equal((await call(base, `${REG}/${rec.id}/history`)).body.page.total, 0);
});

test('non-loopback client: change and history routes are refused with 403', async (t) => {
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan) { t.skip('no non-loopback IPv4 interface on this host'); return; }
  const { base } = await start(tempRegistryEnv());
  const rec = await registered(base);
  const remote = base.replace('127.0.0.1', lan.address);
  const w = await call(remote, `${REG}/${rec.id}/ownership`, own('Remote Team', 1));
  assert.equal(w.status, 403); assert.equal(w.body.code, 'REGISTRATION_LOCAL_ONLY');
  assert.equal((await call(remote, `${REG}/${rec.id}/history`)).status, 403);
  assert.equal((await call(base, `${REG}/${rec.id}/history`)).body.page.total, 0);
});

test('SQLite write failure during a change: sanitized 503, system unchanged; unavailable storage: 503', async () => {
  const env = tempRegistryEnv();
  const { base } = await start(env);
  const rec = await registered(base);
  const side = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  side.exec("CREATE TRIGGER qw11_api_fail BEFORE INSERT ON registered_ai_system_changes BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;");
  const r = await call(base, `${REG}/${rec.id}/ownership`, own('Payments Risk Team', 1));
  assert.equal(r.status, 503); assert.equal(r.body.code, 'REGISTRY_CHANGE_WRITE_FAILED'); assert.doesNotMatch(r.text, /simulated|SQLITE/);
  side.exec('DROP TRIGGER qw11_api_fail'); side.close();
  assert.equal((await call(base, REG)).body.records[0].owner, 'Finance Operations', 'no partial update');
  assert.equal((await call(base, `${REG}/${rec.id}/history`)).body.page.total, 0);

  const refused = await start({ ...tempRegistryEnv(), AI_SYSTEM_REGISTRY_PATH: 'C:/Windows/not-allowed.sqlite' });
  const u = await call(refused.base, `${REG}/AIS-0123ABCD4567/ownership`, own('New Team', 1));
  assert.equal(u.status, 503); assert.equal(u.body.code, 'REGISTRY_CHANGE_UNAVAILABLE'); assert.doesNotMatch(u.text, SAFE);
  assert.equal((await call(refused.base, `${REG}/AIS-0123ABCD4567/history`)).status, 503);
});

test('governance integrity: changes do not alter fixtures, evidence, approvals, ledger, risk outputs or assessment history', async () => {
  const { base } = await start(tempRegistryEnv());
  const rec = await registered(base);
  const before = await call(base, '/state');
  assert.equal((await call(base, `${REG}/${rec.id}/ownership`, own('Payments Risk Team', 1))).status, 201);
  assert.equal((await call(base, `${REG}/${rec.id}/lifecycle`, stage('TESTING', 2))).status, 201);
  assert.equal((await call(base, `${REG}/${rec.id}/lifecycle`, stage('PRODUCTION', 3, { reason: 'Promoted after testing' }))).status, 201);
  const after = await call(base, '/state');
  assert.deepEqual(after.body.systems, before.body.systems);
  assert.deepEqual(after.body.evidence, before.body.evidence);
  assert.equal(after.body.approvalStatus, before.body.approvalStatus, 'Production is not a governance approval');
  assert.deepEqual(after.body.audit.map((a) => a.id), before.body.audit.map((a) => a.id), 'no ledger events fabricated');
  assert.equal((await call(base, '/risk/evaluate', { systemId: rec.id })).status, 404, 'still not risk-assessed');
  assert.equal((await call(base, '/governance/assessment-history')).body.page.total, 0, 'no assessment created');
  assert.notEqual((await call(base, '/technical-evidence/github?systemId=' + rec.id)).status, 200, 'no connector triggered');
  const listed = (await call(base, REG)).body.records[0];
  assert.deepEqual(Object.keys(listed).sort(), Object.keys(rec).sort(), 'no risk/approval/evidence fields added to the record');
  assert.equal((await call(base, '/risk/evaluate', { systemId: 'AI-002' })).body.decision, 'REVIEW_REQUIRED', 'existing assessment logic unchanged');
});
