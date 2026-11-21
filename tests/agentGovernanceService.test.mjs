import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentGovernanceService } from '../server/application/agentGovernanceService.mjs';
import { createInMemoryAgentPendingStore } from '../server/adapters/inMemoryAgentPendingStore.mjs';

function makeService({ decisionIds = [] } = {}) {
  const store = createInMemoryAgentPendingStore();
  const auditCalls = [];
  let nextIdIndex = 0;
  const service = createAgentGovernanceService({
    getPending: store.getPending,
    setPending: store.setPending,
    generateDecisionId: () => decisionIds[nextIdIndex++] ?? `DEC-AUTO-${nextIdIndex}`,
    recordAudit: (...args) => auditCalls.push(args),
  });
  return { service, store, auditCalls };
}

test('proposeMockAction with an autonomous-range amount allows and leaves no pending action', () => {
  const { service, store, auditCalls } = makeService({ decisionIds: ['DEC-1'] });
  const result = service.proposeMockAction(50);
  assert.deepEqual(result, { decisionId: 'DEC-1', effect: 'ALLOW', reason: 'Within demo autonomy boundary', pending: null });
  assert.equal(store.getPending(), null);
  assert.deepEqual(auditCalls, [['AGENT', 'Mock refund CAD 50 -> ALLOW', 'ALLOWED']]);
});

test('proposeMockAction with a review-range amount requires approval and stores a pending action', () => {
  const { service, store, auditCalls } = makeService({ decisionIds: ['DEC-2'] });
  const result = service.proposeMockAction(220);
  assert.deepEqual(result, {
    decisionId: 'DEC-2',
    effect: 'REQUIRE_APPROVAL',
    reason: 'Human approval required above CAD 100',
    pending: { decisionId: 'DEC-2', amount: 220, tool: 'mock_refund', status: 'PENDING' },
  });
  assert.deepEqual(store.getPending(), { decisionId: 'DEC-2', amount: 220, tool: 'mock_refund', status: 'PENDING' });
  assert.deepEqual(auditCalls, [['AGENT', 'Mock refund CAD 220 -> REQUIRE_APPROVAL', 'REVIEW']]);
});

test('proposeMockAction above the hard cap denies and leaves no pending action', () => {
  const { service, store, auditCalls } = makeService({ decisionIds: ['DEC-3'] });
  const result = service.proposeMockAction(750);
  assert.equal(result.effect, 'DENY');
  assert.equal(result.pending, null);
  assert.equal(store.getPending(), null);
  assert.deepEqual(auditCalls, [['AGENT', 'Mock refund CAD 750 -> DENY', 'DENIED']]);
});

test('a new proposal always replaces whatever was previously pending, even an unresolved one (single-pending-slot semantics)', () => {
  const { service, store } = makeService({ decisionIds: ['DEC-OLD', 'DEC-NEW'] });
  service.proposeMockAction(220);
  assert.ok(store.getPending());
  service.proposeMockAction(50);
  assert.equal(store.getPending(), null, 'the second proposal (ALLOW) must clear the first, unresolved pending action');
});

test('resolvePendingAction rejects when nothing is pending', () => {
  const { service } = makeService();
  const outcome = service.resolvePendingAction({ decisionId: 'DEC-ANYTHING', role: 'approver', allow: true });
  assert.deepEqual(outcome, { ok: false, rejection: 'NO_PENDING_ACTION' });
});

test('resolvePendingAction rejects a stale decision id and leaves the pending action intact', () => {
  const { service, store } = makeService({ decisionIds: ['DEC-1'] });
  service.proposeMockAction(220);
  const outcome = service.resolvePendingAction({ decisionId: 'DEC-STALE', role: 'approver', allow: true });
  assert.deepEqual(outcome, { ok: false, rejection: 'STALE_DECISION' });
  assert.ok(store.getPending(), 'pending action must not be cleared on a rejected resolution');
});

test('resolvePendingAction rejects an unauthorized role and leaves the pending action intact', () => {
  const { service, store } = makeService({ decisionIds: ['DEC-1'] });
  service.proposeMockAction(220);
  const outcome = service.resolvePendingAction({ decisionId: 'DEC-1', role: 'owner', allow: true });
  assert.deepEqual(outcome, { ok: false, rejection: 'UNAUTHORIZED_ROLE' });
  assert.ok(store.getPending(), 'pending action must not be cleared on a rejected resolution');
});

test('resolvePendingAction approves, clears the pending action, and never reports a real tool execution', () => {
  const { service, store, auditCalls } = makeService({ decisionIds: ['DEC-1'] });
  service.proposeMockAction(220);
  const outcome = service.resolvePendingAction({ decisionId: 'DEC-1', role: 'approver', allow: true });
  assert.deepEqual(outcome, { ok: true, result: { effect: 'APPROVED', executed: false, note: 'No real tool was executed' } });
  assert.equal(store.getPending(), null);
  assert.deepEqual(auditCalls[1], ['AGENT', 'Mock agent action APPROVED', 'ALLOWED']);
});

test('resolvePendingAction records an explicit denial by the demo approver', () => {
  const { service, store, auditCalls } = makeService({ decisionIds: ['DEC-1'] });
  service.proposeMockAction(220);
  const outcome = service.resolvePendingAction({ decisionId: 'DEC-1', role: 'approver', allow: false });
  assert.deepEqual(outcome, { ok: true, result: { effect: 'DENIED', executed: false, note: 'No real tool was executed' } });
  assert.equal(store.getPending(), null);
  assert.deepEqual(auditCalls[1], ['AGENT', 'Mock agent action DENIED', 'DENIED']);
});

test('replaying the same decision id after it was already resolved is rejected as no-pending, not re-approved', () => {
  const { service } = makeService({ decisionIds: ['DEC-1'] });
  service.proposeMockAction(220);
  const first = service.resolvePendingAction({ decisionId: 'DEC-1', role: 'approver', allow: true });
  assert.equal(first.ok, true);
  const replay = service.resolvePendingAction({ decisionId: 'DEC-1', role: 'approver', allow: true });
  assert.deepEqual(replay, { ok: false, rejection: 'NO_PENDING_ACTION' });
});

test('does not throw when recordAudit is not provided', () => {
  const store = createInMemoryAgentPendingStore();
  const service = createAgentGovernanceService({ getPending: store.getPending, setPending: store.setPending, generateDecisionId: () => 'DEC-X' });
  assert.doesNotThrow(() => service.proposeMockAction(220));
  assert.doesNotThrow(() => service.resolvePendingAction({ decisionId: 'DEC-X', role: 'approver', allow: true }));
});

test('proposeMockAction: a thrown audit-recording port leaves the pending state already written (same partial-state class as GAP-007/GAP-008)', () => {
  const store = createInMemoryAgentPendingStore();
  const service = createAgentGovernanceService({
    getPending: store.getPending,
    setPending: store.setPending,
    generateDecisionId: () => 'DEC-1',
    recordAudit: () => {
      throw new Error('simulated audit failure');
    },
  });
  assert.throws(() => service.proposeMockAction(220), /simulated audit failure/);
  assert.deepEqual(store.getPending(), { decisionId: 'DEC-1', amount: 220, tool: 'mock_refund', status: 'PENDING' }, 'pending was already written before the audit port threw');
});

test('resolvePendingAction: a thrown audit-recording port propagates before clearing pending (inverse ordering from propose — pending is NOT cleared on this failure)', () => {
  const { service, store } = makeService({ decisionIds: ['DEC-1'] });
  service.proposeMockAction(220);
  const serviceWithFailingAudit = createAgentGovernanceService({
    getPending: store.getPending,
    setPending: store.setPending,
    generateDecisionId: () => 'DEC-UNUSED',
    recordAudit: () => {
      throw new Error('simulated audit failure');
    },
  });
  assert.throws(() => serviceWithFailingAudit.resolvePendingAction({ decisionId: 'DEC-1', role: 'approver', allow: true }), /simulated audit failure/);
  assert.notEqual(store.getPending(), null, 'pending must remain set when the audit port threw before setPending(null) ran');
});

test('proposeMockAction and resolvePendingAction never attempt a network call (no real tool execution)', () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('must never be called'); };
  try {
    const { service } = makeService({ decisionIds: ['DEC-1'] });
    assert.doesNotThrow(() => service.proposeMockAction(220));
    assert.doesNotThrow(() => service.resolvePendingAction({ decisionId: 'DEC-1', role: 'approver', allow: true }));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
