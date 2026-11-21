import test from 'node:test';
import assert from 'node:assert/strict';
import { isMonitorTriggerResponse, classifyMonitorOutcome } from '../src/monitorClient.mjs';

test('isMonitorTriggerResponse accepts a well-formed confirmation', () => {
  assert.equal(isMonitorTriggerResponse({ alertRaised: true, description: 'Model configuration changed; governance reassessment required' }), true);
});

test('isMonitorTriggerResponse rejects null, non-object and a falsy/non-true alertRaised', () => {
  assert.equal(isMonitorTriggerResponse(null), false);
  assert.equal(isMonitorTriggerResponse(undefined), false);
  assert.equal(isMonitorTriggerResponse({ alertRaised: false, description: 'x' }), false);
  assert.equal(isMonitorTriggerResponse({ alertRaised: 'true', description: 'x' }), false);
});

test('isMonitorTriggerResponse rejects a missing or non-string description', () => {
  assert.equal(isMonitorTriggerResponse({ alertRaised: true }), false);
  assert.equal(isMonitorTriggerResponse({ alertRaised: true, description: 42 }), false);
});

test('classifyMonitorOutcome accepts a structurally valid success response', () => {
  const data = { alertRaised: true, description: 'Model configuration changed; governance reassessment required' };
  const result = classifyMonitorOutcome({ ok: true, kind: 'success', status: 200, data });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, data);
});

test('classifyMonitorOutcome fails closed on a 200 response with an unexpected shape and never raises a false alert', () => {
  const result = classifyMonitorOutcome({ ok: true, kind: 'success', status: 200, data: { ok: true } });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /unexpected response/i);
});

for (const status of [401, 403, 409, 500]) {
  test(`classifyMonitorOutcome fails closed on HTTP ${status} and never raises a false alert`, () => {
    const result = classifyMonitorOutcome({ ok: false, kind: 'http', status, data: { error: 'rejected' } });
    assert.equal(result.ok, false);
    assert.equal('result' in result, false);
    assert.match(result.message, /rejected/i);
  });
}

test('classifyMonitorOutcome fails closed on a network failure and never raises a false alert', () => {
  const result = classifyMonitorOutcome({ ok: false, kind: 'network', error: 'fetch failed' });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /could not reach/i);
});

test('classifyMonitorOutcome fails closed on a JSON parse failure', () => {
  const result = classifyMonitorOutcome({ ok: false, kind: 'parse', status: 200, error: 'Unexpected token in JSON' });
  assert.equal(result.ok, false);
  assert.match(result.message, /could not be read/i);
});

test('classifyMonitorOutcome failure messages never leak internal error or status detail', () => {
  const outcomes = [
    { ok: false, kind: 'http', status: 500, data: { error: 'Internal stack trace: db timeout at row 42' } },
    { ok: false, kind: 'network', error: 'TypeError: Failed to fetch at internal/module.js:12' },
    { ok: false, kind: 'parse', status: 200, error: 'SyntaxError: Unexpected token < in JSON at position 0' },
  ];
  for (const outcome of outcomes) {
    const result = classifyMonitorOutcome(outcome);
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.message, /stack trace|TypeError|SyntaxError|db timeout|position 0/i);
  }
});
