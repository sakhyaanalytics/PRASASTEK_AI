import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryAgentPendingStore } from '../server/adapters/inMemoryAgentPendingStore.mjs';

test('a fresh store has no pending action by default', () => {
  const store = createInMemoryAgentPendingStore();
  assert.equal(store.getPending(), null);
});

test('setPending stores a value that getPending then returns', () => {
  const store = createInMemoryAgentPendingStore();
  const record = { decisionId: 'DEC-1', amount: 220, tool: 'mock_refund', status: 'PENDING' };
  store.setPending(record);
  assert.equal(store.getPending(), record);
});

test('setPending(null) clears the pending action', () => {
  const store = createInMemoryAgentPendingStore({ decisionId: 'DEC-1', amount: 220, tool: 'mock_refund', status: 'PENDING' });
  store.setPending(null);
  assert.equal(store.getPending(), null);
});

test('each store instance is independent', () => {
  const a = createInMemoryAgentPendingStore();
  const b = createInMemoryAgentPendingStore();
  a.setPending({ decisionId: 'DEC-A', amount: 1, tool: 'mock_refund', status: 'PENDING' });
  assert.equal(b.getPending(), null);
});
