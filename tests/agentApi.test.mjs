import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';

const port = 34000 + Math.floor(Math.random() * 1000);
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

test('propose: amount exactly CAD 0 allows autonomously with no pending action', async () => {
  const r = await req('/agent/propose', { amount: 0 });
  assert.equal(r.status, 200);
  assert.equal(r.body.effect, 'ALLOW');
  assert.equal(r.body.pending, null);
});

test('propose: amount exactly CAD 100 (autonomy ceiling) still allows autonomously', async () => {
  const r = await req('/agent/propose', { amount: 100 });
  assert.equal(r.body.effect, 'ALLOW');
});

test('propose: amount just above CAD 100 requires human approval and creates a pending action', async () => {
  const r = await req('/agent/propose', { amount: 100.01 });
  assert.equal(r.body.effect, 'REQUIRE_APPROVAL');
  assert.ok(r.body.pending);
  assert.equal(r.body.pending.decisionId, r.body.decisionId);
  assert.equal(r.body.pending.amount, 100.01);
});

test('propose: amount exactly CAD 500 (hard cap) still requires approval, not denial', async () => {
  const r = await req('/agent/propose', { amount: 500 });
  assert.equal(r.body.effect, 'REQUIRE_APPROVAL');
});

test('propose: amount above CAD 500 is denied outright with no pending action', async () => {
  const r = await req('/agent/propose', { amount: 500.01 });
  assert.equal(r.status, 200);
  assert.equal(r.body.effect, 'DENY');
  assert.equal(r.body.pending, null);
});

for (const amount of [undefined, 'not-a-number', -1, 100001]) {
  test(`propose: invalid amount (${JSON.stringify(amount)}) is rejected with 400, never fabricates a decision`, async () => {
    const r = await req('/agent/propose', amount === undefined ? {} : { amount });
    assert.equal(r.status, 400);
    assert.equal('effect' in r.body, false);
  });
}

test('propose response matches the unchanged successful contract shape', async () => {
  const r = await req('/agent/propose', { amount: 50 });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['decisionId', 'effect', 'pending', 'reason']);
  assert.equal(typeof r.body.decisionId, 'string');
  assert.equal(typeof r.body.reason, 'string');
});

test('full pending lifecycle: unauthorized role cannot resolve, independent approver can, state reflects each step', async () => {
  const proposeResult = await req('/agent/propose', { amount: 300 });
  assert.equal(proposeResult.body.effect, 'REQUIRE_APPROVAL');
  const decisionId = proposeResult.body.decisionId;

  const stateAfterPropose = await req('/state');
  assert.deepEqual(stateAfterPropose.body.pending, { decisionId, amount: 300, tool: 'mock_refund', status: 'PENDING' });

  const unauthorized = await req('/agent/resolve', { decisionId, role: 'owner', allow: true });
  assert.equal(unauthorized.status, 403);

  const stillPending = await req('/state');
  assert.ok(stillPending.body.pending, 'an unauthorized attempt must not clear the pending action');

  const resolved = await req('/agent/resolve', { decisionId, role: 'approver', allow: true });
  assert.equal(resolved.status, 200);
  assert.deepEqual(resolved.body, { effect: 'APPROVED', executed: false, note: 'No real tool was executed' });

  const stateAfterResolve = await req('/state');
  assert.equal(stateAfterResolve.body.pending, null);
});

test('independent approver can explicitly deny a pending action', async () => {
  const proposeResult = await req('/agent/propose', { amount: 300 });
  const decisionId = proposeResult.body.decisionId;
  const resolved = await req('/agent/resolve', { decisionId, role: 'approver', allow: false });
  assert.equal(resolved.status, 200);
  assert.deepEqual(resolved.body, { effect: 'DENIED', executed: false, note: 'No real tool was executed' });
});

test('resolve: a stale decision id is rejected even by the independent approver', async () => {
  const proposeResult = await req('/agent/propose', { amount: 300 });
  const realDecisionId = proposeResult.body.decisionId;
  const r = await req('/agent/resolve', { decisionId: 'DEC-NOT-' + realDecisionId, role: 'approver', allow: true });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'Decision is stale');
});

test('resolve: replaying the same decision id after it was already resolved is rejected, never re-approved', async () => {
  const proposeResult = await req('/agent/propose', { amount: 300 });
  const decisionId = proposeResult.body.decisionId;
  const first = await req('/agent/resolve', { decisionId, role: 'approver', allow: true });
  assert.equal(first.status, 200);
  const replay = await req('/agent/resolve', { decisionId, role: 'approver', allow: true });
  assert.equal(replay.status, 409);
  assert.equal(replay.body.error, 'No action is pending');
});

test('resolve: no pending action at all is rejected with 409', async () => {
  const proposeResult = await req('/agent/propose', { amount: 300 });
  const decisionId = proposeResult.body.decisionId;
  await req('/agent/resolve', { decisionId, role: 'approver', allow: true });
  const r = await req('/agent/resolve', { decisionId, role: 'approver', allow: true });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'No action is pending');
});

test('a new proposal replaces an existing unresolved pending action (single-pending-slot semantics)', async () => {
  const first = await req('/agent/propose', { amount: 300 });
  assert.equal(first.body.effect, 'REQUIRE_APPROVAL');
  const staleDecisionId = first.body.decisionId;

  const second = await req('/agent/propose', { amount: 50 });
  assert.equal(second.body.effect, 'ALLOW');
  assert.equal(second.body.pending, null);

  const state = await req('/state');
  assert.equal(state.body.pending, null);

  const attemptOldDecision = await req('/agent/resolve', { decisionId: staleDecisionId, role: 'approver', allow: true });
  assert.equal(attemptOldDecision.status, 409);
  assert.equal(attemptOldDecision.body.error, 'No action is pending');
});

test('resolve response never reports a real tool execution', async () => {
  const proposeResult = await req('/agent/propose', { amount: 300 });
  const decisionId = proposeResult.body.decisionId;
  const r = await req('/agent/resolve', { decisionId, role: 'approver', allow: true });
  assert.equal(r.body.executed, false);
  assert.equal(r.body.note, 'No real tool was executed');
});

test('each propose and resolve call records exactly one audit event', async () => {
  const before = (await req('/state')).body.audit.length;
  const proposeResult = await req('/agent/propose', { amount: 300 });
  const afterPropose = (await req('/state')).body.audit.length;
  assert.equal(afterPropose, before + 1);

  await req('/agent/resolve', { decisionId: proposeResult.body.decisionId, role: 'approver', allow: true });
  const afterResolve = (await req('/state')).body.audit.length;
  assert.equal(afterResolve, afterPropose + 1);
});
