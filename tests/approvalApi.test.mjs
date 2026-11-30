import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';

const port = 36000 + Math.floor(Math.random() * 1000);
let child;

async function req(path, data) {
  const r = await fetch(`http://127.0.0.1:${port}/api${path}`, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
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

test('initial approvalStatus reported by /state is PENDING', async () => {
  const r = await req('/state');
  assert.equal(r.body.approvalStatus, 'PENDING');
});

test('a missing role is rejected with 403 and never mutates approvalStatus', async () => {
  const before = (await req('/state')).body.approvalStatus;
  const r = await req('/approval', { approve: true });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Independent approver role required');
  assert.equal((await req('/state')).body.approvalStatus, before);
});

test('the business-owner role is rejected with 403 and never mutates approvalStatus', async () => {
  const before = (await req('/state')).body.approvalStatus;
  const r = await req('/approval', { role: 'business-owner', approve: true });
  assert.equal(r.status, 403);
  assert.equal((await req('/state')).body.approvalStatus, before);
});

test('the grc-analyst role is rejected with 403 and never mutates approvalStatus', async () => {
  const before = (await req('/state')).body.approvalStatus;
  const r = await req('/approval', { role: 'grc-analyst', approve: true });
  assert.equal(r.status, 403);
  assert.equal((await req('/state')).body.approvalStatus, before);
});

test('the auditor role cannot approve: rejected with 403 and never mutates approvalStatus', async () => {
  const before = (await req('/state')).body.approvalStatus;
  const r = await req('/approval', { role: 'auditor', approve: true });
  assert.equal(r.status, 403);
  assert.equal((await req('/state')).body.approvalStatus, before);
});

test('an unauthorized request never creates a successful approval audit record', async () => {
  const before = (await req('/state')).body.audit.length;
  await req('/approval', { role: 'owner', approve: true });
  const after = (await req('/state')).body.audit.length;
  assert.equal(after, before, 'a rejected request must not append any audit event');
});

test('a missing approve field for the independent approver role resolves to REJECTED, not an error', async () => {
  const r = await req('/approval', { role: 'approver' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { approvalStatus: 'REJECTED' });
});

test('a truthy non-boolean approve value never creates APPROVED_DEMO', async () => {
  const r = await req('/approval', { role: 'approver', approve: 'true' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { approvalStatus: 'REJECTED' });
});

test('the independent approver with approve=true receives the unchanged successful response contract and exactly one audit event', async () => {
  const before = (await req('/state')).body.audit.length;
  const r = await req('/approval', { role: 'approver', approve: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { approvalStatus: 'APPROVED_DEMO' });

  const state = await req('/state');
  assert.equal(state.body.approvalStatus, 'APPROVED_DEMO');
  assert.equal(state.body.audit.length, before + 1);
});

test('the independent approver with approve=false receives REJECTED and exactly one audit event', async () => {
  const before = (await req('/state')).body.audit.length;
  const r = await req('/approval', { role: 'approver', approve: false });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { approvalStatus: 'REJECTED' });

  const state = await req('/state');
  assert.equal(state.body.approvalStatus, 'REJECTED');
  assert.equal(state.body.audit.length, before + 1);
});

test('existing repeated-submission semantics: a later authorized submission overwrites an earlier one (no idempotency guard)', async () => {
  const first = await req('/approval', { role: 'approver', approve: true });
  assert.deepEqual(first.body, { approvalStatus: 'APPROVED_DEMO' });
  assert.equal((await req('/state')).body.approvalStatus, 'APPROVED_DEMO');

  const second = await req('/approval', { role: 'approver', approve: false });
  assert.deepEqual(second.body, { approvalStatus: 'REJECTED' });
  assert.equal((await req('/state')).body.approvalStatus, 'REJECTED');
});

test('a literal null request body is rejected with the existing 400 "Invalid request body" contract', async () => {
  const r = await fetch(`http://127.0.0.1:${port}/api/approval`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'null',
  });
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { error: 'Invalid request body' });
});
