import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryAlertStateStore } from '../server/adapters/inMemoryAlertStateStore.mjs';

test('defaults to false when no initial value is given', () => {
  const store = createInMemoryAlertStateStore();
  assert.equal(store.getAlertRaised(), false);
});

test('accepts an explicit initial value', () => {
  const store = createInMemoryAlertStateStore(true);
  assert.equal(store.getAlertRaised(), true);
});

test('setAlertRaised updates the value returned by getAlertRaised', () => {
  const store = createInMemoryAlertStateStore(false);
  store.setAlertRaised(true);
  assert.equal(store.getAlertRaised(), true);
  store.setAlertRaised(false);
  assert.equal(store.getAlertRaised(), false);
});

test('two independent store instances do not share state', () => {
  const storeA = createInMemoryAlertStateStore(false);
  const storeB = createInMemoryAlertStateStore(false);
  storeA.setAlertRaised(true);
  assert.equal(storeA.getAlertRaised(), true);
  assert.equal(storeB.getAlertRaised(), false);
});
