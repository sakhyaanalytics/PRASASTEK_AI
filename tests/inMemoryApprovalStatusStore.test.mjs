import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryApprovalStatusStore } from '../server/adapters/inMemoryApprovalStatusStore.mjs';

test('defaults to PENDING when no initial value is given', () => {
  const store = createInMemoryApprovalStatusStore();
  assert.equal(store.getApprovalStatus(), 'PENDING');
});

test('accepts an explicit initial value', () => {
  const store = createInMemoryApprovalStatusStore('APPROVED_DEMO');
  assert.equal(store.getApprovalStatus(), 'APPROVED_DEMO');
});

test('setApprovalStatus updates the value returned by getApprovalStatus', () => {
  const store = createInMemoryApprovalStatusStore('PENDING');
  store.setApprovalStatus('APPROVED_DEMO');
  assert.equal(store.getApprovalStatus(), 'APPROVED_DEMO');
  store.setApprovalStatus('REJECTED');
  assert.equal(store.getApprovalStatus(), 'REJECTED');
});

test('two independent store instances do not share state', () => {
  const storeA = createInMemoryApprovalStatusStore('PENDING');
  const storeB = createInMemoryApprovalStatusStore('PENDING');
  storeA.setApprovalStatus('APPROVED_DEMO');
  assert.equal(storeA.getApprovalStatus(), 'APPROVED_DEMO');
  assert.equal(storeB.getApprovalStatus(), 'PENDING');
});
