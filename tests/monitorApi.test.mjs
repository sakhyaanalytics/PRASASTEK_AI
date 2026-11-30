import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';

const port = 37000 + Math.floor(Math.random() * 1000);
let child;

async function req(path, data) {
  const r = await fetch(`http://127.0.0.1:${port}/api${path}`, {
    method: data !== undefined ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  return { status: r.status, body: await r.json() };
}

test.before(async () => {
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_HISTORY_PATH: tempHistoryEnv().GOVERNANCE_HISTORY_PATH, PORT: String(port) } });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await req('/health')).status === 200) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error('API startup timed out');
});
test.after(() => child?.kill());

test('initial alertRaised reported by /state is false', async () => {
  const r = await req('/state');
  assert.equal(r.body.alertRaised, false);
});

test('triggering monitoring returns the unchanged response contract and sets alertRaised', async () => {
  const r = await req('/monitor/trigger', {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    alertRaised: true,
    description: 'Model configuration changed; governance reassessment required',
  });

  const state = await req('/state');
  assert.equal(state.body.alertRaised, true);
});

test('an empty POST body (no payload at all) still triggers the same alert', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/api/monitor/trigger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    alertRaised: true,
    description: 'Model configuration changed; governance reassessment required',
  });
});

test('an arbitrary request body is ignored and still triggers the same alert', async () => {
  const r = await req('/monitor/trigger', { unexpected: 'field', nested: { x: 1 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    alertRaised: true,
    description: 'Model configuration changed; governance reassessment required',
  });
});

test('repeat-trigger semantics: a second trigger call records another audit event and alertRaised remains true', async () => {
  const before = (await req('/state')).body.audit.length;
  const first = await req('/monitor/trigger', {});
  assert.equal(first.status, 200);
  const afterFirst = await req('/state');
  assert.equal(afterFirst.body.alertRaised, true);
  assert.equal(afterFirst.body.audit.length, before + 1);

  const second = await req('/monitor/trigger', {});
  assert.equal(second.status, 200);
  assert.deepEqual(second.body, first.body);
  const afterSecond = await req('/state');
  assert.equal(afterSecond.body.alertRaised, true);
  assert.equal(afterSecond.body.audit.length, before + 2);
});

test('exactly one MONITOR audit event with outcome REVIEW is recorded per trigger call', async () => {
  const before = await req('/state');
  await req('/monitor/trigger', {});
  const after = await req('/state');
  assert.equal(after.body.audit.length, before.body.audit.length + 1);
  const newest = after.body.audit[0];
  assert.equal(newest.type, 'MONITOR');
  assert.equal(newest.outcome, 'REVIEW');
  assert.equal(newest.description, 'Material model/configuration change detected');
});

test('GET /api/audit/export includes the MONITOR audit event after a trigger', async () => {
  await req('/monitor/trigger', {});
  const r = await fetch(`http://127.0.0.1:${port}/api/audit/export`);
  const body = await r.json();
  assert.ok(body.audit.some((e) => e.type === 'MONITOR'));
});

test('a literal null request body still succeeds (unlike /approval or /rag/query, this handler never reads any field off the body)', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/api/monitor/trigger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'null',
  });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    alertRaised: true,
    description: 'Model configuration changed; governance reassessment required',
  });
});

test('malformed (non-JSON) request body is rejected with the existing 400 "Invalid request body" contract', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/api/monitor/trigger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{not valid json',
  });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'Invalid request body' });
});
