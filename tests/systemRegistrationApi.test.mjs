import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-10 — AI System Registration over HTTP against the real server process, including a real
// process stop/start against the same registry database file.

const children = new Set();
async function start(env) {
  const port = 37600 + Math.floor(Math.random() * 1500);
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

test('register -> 201 with the saved record; list returns it; restart recovers the same id and data', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const empty = await call(first.base, REG);
  assert.equal(empty.status, 200); assert.deepEqual(empty.body.records, []); assert.equal(empty.body.total, 0);
  const created = await call(first.base, REG, input({ description: 'Synthetic test system.' }));
  assert.equal(created.status, 201);
  assert.equal(created.body.replayed, false);
  const rec = created.body.record;
  assert.match(rec.id, /^AIS-[0-9A-F]{12}$/);
  assert.equal(rec.name, 'Invoice Triage Model'); assert.equal(rec.description, 'Synthetic test system.');
  assert.equal(rec.registeredBy, null); assert.equal(rec.actorVerification, 'unverified');
  assert.ok(Math.abs(Date.parse(rec.registeredAt) - Date.now()) < 60_000);
  assert.equal(created.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await call(first.base, REG)).body.records, [rec]);
  await stop(first.child);

  const second = await start(env);
  const after = await call(second.base, REG);
  assert.equal(after.status, 200);
  assert.deepEqual(after.body.records, [rec], 'same identifier and data after a real process restart');
  await stop(second.child);
});

test('fixtures and governance outputs are unchanged by a registration: /state systems, evidence, risk and history', async () => {
  const { base } = await start(tempRegistryEnv());
  const before = await call(base, '/state');
  const created = await call(base, REG, input());
  assert.equal(created.status, 201);
  const after = await call(base, '/state');
  assert.deepEqual(after.body.systems, before.body.systems, 'synthetic fixtures untouched and not merged');
  assert.deepEqual(after.body.evidence, before.body.evidence, 'no evidence fabricated');
  assert.equal(after.body.approvalStatus, before.body.approvalStatus);
  assert.deepEqual(after.body.audit.map((a) => a.id), before.body.audit.map((a) => a.id), 'no ledger events fabricated');
  // The deterministic risk workflow does not assess registered systems (no fabricated decision or history).
  const risk = await call(base, '/risk/evaluate', { systemId: created.body.record.id });
  assert.equal(risk.status, 404);
  const hist = await call(base, '/governance/assessment-history');
  assert.equal(hist.body.page.total, 0);
  const tech = await call(base, '/technical-evidence/github?systemId=' + created.body.record.id);
  assert.notEqual(tech.status, 200, 'no technical evidence association is created');
  // Existing behaviour still works.
  assert.equal((await call(base, '/risk/evaluate', { systemId: 'AI-002' })).body.decision, 'REVIEW_REQUIRED');
});

test('validation: 400 with field errors for missing/invalid fields, invalid type/stage, supplied id; nothing saved', async () => {
  const { base } = await start(tempRegistryEnv());
  const missing = await call(base, REG, {});
  assert.equal(missing.status, 400); assert.equal(missing.body.code, 'REGISTRATION_INVALID_INPUT');
  assert.deepEqual(Object.keys(missing.body.fieldErrors).sort(), ['domain', 'lifecycleStage', 'name', 'owner', 'purpose', 'systemType']);
  const badEnum = await call(base, REG, input({ systemType: 'Quantum', lifecycleStage: 'Live' }));
  assert.equal(badEnum.status, 400); assert.ok(badEnum.body.fieldErrors.systemType); assert.ok(badEnum.body.fieldErrors.lifecycleStage);
  const withId = await call(base, REG, input({ id: 'AIS-000000000001' }));
  assert.equal(withId.status, 400); assert.match(withId.body.fieldErrors.id, /generated by the server/);
  const withRisk = await call(base, REG, input({ risk: 'Low', status: 'Approved' }));
  assert.equal(withRisk.status, 400);
  const notJson = await call(base, REG, '{"name":');
  assert.equal(notJson.status, 400); assert.equal(notJson.body.error, 'Invalid request body');
  assert.equal((await call(base, REG)).body.total, 0);
});

test('duplicate submission with the same key creates one record; repeated name is refused (409); fixture names reserved', async () => {
  const { base } = await start(tempRegistryEnv());
  const key = randomUUID();
  const sends = await Promise.all([0, 1, 2].map(() => call(base, REG, input({ submissionKey: key }))));
  assert.deepEqual(sends.map((s) => s.status).sort(), [200, 200, 201]);
  assert.equal(new Set(sends.map((s) => s.body.record.id)).size, 1);
  assert.equal((await call(base, REG)).body.total, 1);
  const reuseChanged = await call(base, REG, input({ submissionKey: key, owner: 'Other Team' }));
  assert.equal(reuseChanged.status, 409); assert.equal(reuseChanged.body.code, 'REGISTRATION_SUBMISSION_CONFLICT');
  const dupName = await call(base, REG, input({ name: 'invoice  TRIAGE model' }));
  assert.equal(dupName.status, 409); assert.equal(dupName.body.code, 'REGISTRATION_DUPLICATE_NAME');
  const fixture = await call(base, REG, input({ name: 'Claims Decision Agent' }));
  assert.equal(fixture.status, 409);
  assert.equal((await call(base, REG)).body.total, 1);
});

test('two different registrations receive distinct server-generated ids', async () => {
  const { base } = await start(tempRegistryEnv());
  const a = await call(base, REG, input());
  const b = await call(base, REG, input({ name: 'Claims Summary Assistant', systemType: 'GENERATIVE_AI_LLM', lifecycleStage: 'PLANNING' }));
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.notEqual(a.body.record.id, b.body.record.id);
  assert.deepEqual((await call(base, REG)).body.records.map((r) => r.id), [b.body.record.id, a.body.record.id]);
});

test('local demonstration boundary: foreign Origin 403, non-JSON content type 415, oversize body 400, unknown method 404, query params 400', async () => {
  const { base } = await start(tempRegistryEnv());
  const foreign = await call(base, REG, input(), { Origin: 'https://attacker.example' });
  assert.equal(foreign.status, 403);
  const plain = await call(base, REG, JSON.stringify(input()), { 'Content-Type': 'text/plain' });
  assert.equal(plain.status, 415); assert.equal(plain.body.code, 'REGISTRATION_UNSUPPORTED_MEDIA_TYPE');
  const form = await call(base, REG, 'name=x', { 'Content-Type': 'application/x-www-form-urlencoded' });
  assert.equal(form.status, 415);
  const huge = await call(base, REG, input({ description: 'x'.repeat(20000) }));
  assert.equal(huge.status, 400);
  const put = await call(base, REG, input(), {}, 'PUT');
  assert.equal(put.status, 404);
  const q = await call(base, REG + '?id=1');
  assert.equal(q.status, 400);
  const allowed = await call(base, REG, input(), { Origin: 'http://localhost:5173' });
  assert.equal(allowed.status, 201);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal((await call(base, REG)).body.total, 1);
});

test('non-loopback client: registration read and write are refused with 403 before the body is processed', async (t) => {
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan) { t.skip('no non-loopback IPv4 interface on this host'); return; }
  const { base } = await start(tempRegistryEnv());
  const remote = base.replace('127.0.0.1', lan.address);
  const w = await call(remote, REG, input());
  assert.equal(w.status, 403); assert.equal(w.body.code, 'REGISTRATION_LOCAL_ONLY');
  const r = await call(remote, REG);
  assert.equal(r.status, 403);
  assert.equal((await call(base, REG)).body.total, 0, 'nothing was saved');
});

test('refused storage path: registration and listing fail closed with 503 and a generic message; rest of the API works', async () => {
  const env = tempRegistryEnv();
  const { base, stderr } = await start({ ...env, AI_SYSTEM_REGISTRY_PATH: 'C:/Windows/not-allowed.sqlite' });
  const w = await call(base, REG, input());
  assert.equal(w.status, 503); assert.equal(w.body.code, 'REGISTRATION_UNAVAILABLE');
  assert.doesNotMatch(w.text, /Windows|sqlite|stack|Error:/i);
  const l = await call(base, REG);
  assert.equal(l.status, 503);
  assert.equal((await call(base, '/state')).status, 200);
  assert.match(stderr(), /AI system registration disabled/);
});
