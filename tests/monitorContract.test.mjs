import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMonitorTriggerRequest, MONITOR_ERROR_CATALOG } from '../server/contracts/monitorContract.mjs';

test('accepts an empty object body, matching the pre-existing always-succeeds behavior', () => {
  assert.deepEqual(validateMonitorTriggerRequest({}), { ok: true });
});

test('accepts any body shape without inspecting its contents', () => {
  for (const body of [{ arbitrary: 'field' }, [], 'string', 5, true, null, undefined]) {
    assert.deepEqual(validateMonitorTriggerRequest(body), { ok: true });
  }
});

test('MONITOR_ERROR_CATALOG is empty: no request-level rejection exists for this endpoint', () => {
  assert.deepEqual(MONITOR_ERROR_CATALOG, {});
});

test('MONITOR_ERROR_CATALOG is frozen (cannot be mutated at runtime)', () => {
  assert.throws(() => {
    MONITOR_ERROR_CATALOG.NEW_CODE = { status: 400, message: 'x' };
  }, TypeError);
});
