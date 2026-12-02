import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonitoringScheduler } from '../server/application/governanceMonitoringScheduler.mjs';

// QUICKWIN-16 — bounded periodic evaluation: startup catch-up then one timer at a time (never
// overlapping), in-progress ticks skipped (not retried in a loop), failures recorded without stopping the
// schedule, clean stop, and on-demand-only mode starting nothing.

function fakeTimers() {
  const pending = [];
  return {
    pending,
    setTimer: (fn, ms) => { const t = { fn, ms, unref() { t.unrefd = true; } }; pending.push(t); return t; },
    clearTimer: (t) => { const i = pending.indexOf(t); if (i >= 0) pending.splice(i, 1); },
    fire: () => { const t = pending.shift(); t.fn(); return t; },
  };
}
const now = () => new Date('2026-12-01T10:00:00.000Z');

test('startup catch-up, then a single chained timer per interval; timers never hold the process', () => {
  const t = fakeTimers();
  const calls = [];
  const s = createMonitoringScheduler({ evaluate: (trigger) => { calls.push(trigger); assert.equal(t.pending.length, 0, 'no other timer armed while running'); return { ok: true }; }, mode: 'PERIODIC', intervalSeconds: 60, reason: null, startupDelayMs: 2000, now, ...t });
  s.start(); s.start();
  assert.equal(t.pending.length, 1); assert.equal(t.pending[0].ms, 2000); assert.equal(t.pending[0].unrefd, true);
  t.fire();
  assert.deepEqual(calls, ['STARTUP']); assert.equal(t.pending.length, 1); assert.equal(t.pending[0].ms, 60000);
  t.fire(); t.fire();
  assert.deepEqual(calls, ['STARTUP', 'SCHEDULED', 'SCHEDULED']); assert.equal(t.pending.length, 1);
  assert.equal(s.status().scheduledRuns, 3); assert.ok(s.status().nextRunAt);
});

test('in-progress evaluation is skipped, failures are counted and the schedule continues; stop clears the timer', () => {
  const t = fakeTimers();
  const outcomes = [{ ok: false, error: { code: 'GOVERNANCE_MONITORING_EVALUATION_IN_PROGRESS' } }, { ok: false, error: { code: 'GOVERNANCE_MONITORING_EVALUATION_FAILED' } }];
  const s = createMonitoringScheduler({ evaluate: () => { const o = outcomes.shift(); if (!o) throw new Error('boom'); return o; }, mode: 'PERIODIC', intervalSeconds: 30, reason: null, startupDelayMs: 10, now, ...t });
  s.start();
  t.fire(); assert.equal(s.status().lastTickOutcome, 'SKIPPED_IN_PROGRESS');
  t.fire(); assert.equal(s.status().lastTickOutcome, 'FAILED');
  t.fire(); assert.equal(s.status().failedRuns, 2, 'an unexpected exception is recorded as a failure');
  assert.equal(s.status().skippedOverlaps, 1); assert.equal(t.pending.length, 1, 'schedule continues at the normal interval');
  s.stop();
  assert.equal(t.pending.length, 0); assert.equal(s.status().active, false); assert.equal(s.status().nextRunAt, null);
});

test('on-demand-only mode never arms a timer', () => {
  const t = fakeTimers();
  const s = createMonitoringScheduler({ evaluate: () => assert.fail('must not run'), mode: 'ON_DEMAND_ONLY', intervalSeconds: null, reason: 'disabled', startupDelayMs: 10, now, ...t });
  s.start();
  assert.equal(t.pending.length, 0); assert.equal(s.status().mode, 'ON_DEMAND_ONLY'); assert.equal(s.status().reason, 'disabled');
});
