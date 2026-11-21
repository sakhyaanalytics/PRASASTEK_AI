import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAgentProposeResponse,
  isAgentResolveResponse,
  classifyAgentProposeOutcome,
  classifyAgentResolveOutcome,
} from '../src/agentClient.mjs';

const validPropose = {
  decisionId: 'DEC-4101',
  effect: 'REQUIRE_APPROVAL',
  reason: 'Human approval required above CAD 100',
  pending: { decisionId: 'DEC-4101', amount: 220, tool: 'mock_refund', status: 'PENDING' },
};

const validResolve = { effect: 'APPROVED', executed: false, note: 'No real tool was executed' };

test('isAgentProposeResponse accepts a well-formed /agent/propose payload', () => {
  assert.equal(isAgentProposeResponse(validPropose), true);
});

test('isAgentProposeResponse accepts a null pending field', () => {
  assert.equal(isAgentProposeResponse({ ...validPropose, pending: null }), true);
});

test('isAgentProposeResponse rejects null and non-object values', () => {
  assert.equal(isAgentProposeResponse(null), false);
  assert.equal(isAgentProposeResponse(undefined), false);
  assert.equal(isAgentProposeResponse('ALLOW'), false);
});

test('isAgentProposeResponse rejects an unrecognized effect value', () => {
  assert.equal(isAgentProposeResponse({ ...validPropose, effect: 'APPROVED' }), false);
});

test('isAgentProposeResponse rejects a malformed pending record', () => {
  assert.equal(isAgentProposeResponse({ ...validPropose, pending: { amount: 220 } }), false);
});

test('isAgentResolveResponse accepts a well-formed /agent/resolve payload', () => {
  assert.equal(isAgentResolveResponse(validResolve), true);
  assert.equal(isAgentResolveResponse({ ...validResolve, effect: 'DENIED' }), true);
});

test('isAgentResolveResponse rejects an unrecognized effect value', () => {
  assert.equal(isAgentResolveResponse({ ...validResolve, effect: 'ALLOWED' }), false);
  assert.equal(isAgentResolveResponse({ ...validResolve, effect: 'ALLOW' }), false);
});

test('isAgentResolveResponse rejects a payload missing required fields', () => {
  const { executed, ...missing } = validResolve;
  assert.equal(isAgentResolveResponse(missing), false);
});

test('classifyAgentProposeOutcome accepts a structurally valid success response', () => {
  const result = classifyAgentProposeOutcome({ ok: true, kind: 'success', status: 200, data: validPropose });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, validPropose);
});

test('classifyAgentProposeOutcome fails closed on a 200 response with an unexpected shape', () => {
  const result = classifyAgentProposeOutcome({ ok: true, kind: 'success', status: 200, data: { effect: 'ALLOW' } });
  assert.equal(result.ok, false);
  assert.match(result.message, /unexpected response/i);
});

test('classifyAgentResolveOutcome accepts a structurally valid success response', () => {
  const result = classifyAgentResolveOutcome({ ok: true, kind: 'success', status: 200, data: validResolve });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, validResolve);
});

test('classifyAgentResolveOutcome fails closed on a 200 response with an unexpected shape', () => {
  const result = classifyAgentResolveOutcome({ ok: true, kind: 'success', status: 200, data: { effect: 'MAYBE' } });
  assert.equal(result.ok, false);
  assert.match(result.message, /unexpected response/i);
});

for (const status of [401, 403, 409, 500]) {
  test(`classifyAgentProposeOutcome fails closed on HTTP ${status} and never fabricates a decision`, () => {
    const result = classifyAgentProposeOutcome({ ok: false, kind: 'http', status, data: { error: 'rejected' } });
    assert.equal(result.ok, false);
    assert.equal('result' in result, false);
    assert.match(result.message, /rejected/i);
  });

  test(`classifyAgentResolveOutcome fails closed on HTTP ${status} and never converts a rejection into APPROVED`, () => {
    const result = classifyAgentResolveOutcome({ ok: false, kind: 'http', status, data: { error: 'rejected' } });
    assert.equal(result.ok, false);
    assert.equal('result' in result, false);
    assert.match(result.message, /rejected/i);
  });
}

test('classifyAgentProposeOutcome fails closed on a network failure', () => {
  const result = classifyAgentProposeOutcome({ ok: false, kind: 'network', error: 'fetch failed' });
  assert.equal(result.ok, false);
  assert.match(result.message, /could not reach/i);
});

test('classifyAgentResolveOutcome fails closed on a network failure and never defaults to the submitted allow flag', () => {
  const result = classifyAgentResolveOutcome({ ok: false, kind: 'network', error: 'fetch failed' });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /could not reach/i);
});

test('classifyAgentProposeOutcome fails closed on a JSON parse failure', () => {
  const result = classifyAgentProposeOutcome({ ok: false, kind: 'parse', status: 200, error: 'Unexpected token in JSON' });
  assert.equal(result.ok, false);
  assert.match(result.message, /could not be read/i);
});

test('classifyAgentResolveOutcome fails closed on a JSON parse failure', () => {
  const result = classifyAgentResolveOutcome({ ok: false, kind: 'parse', status: 200, error: 'Unexpected token in JSON' });
  assert.equal(result.ok, false);
  assert.match(result.message, /could not be read/i);
});

test('classifyAgentResolveOutcome failure messages never leak internal error or status detail', () => {
  const outcomes = [
    { ok: false, kind: 'http', status: 500, data: { error: 'Internal stack trace: db timeout at row 42' } },
    { ok: false, kind: 'network', error: 'TypeError: Failed to fetch at internal/module.js:12' },
    { ok: false, kind: 'parse', status: 200, error: 'SyntaxError: Unexpected token < in JSON at position 0' },
  ];
  for (const outcome of outcomes) {
    const result = classifyAgentResolveOutcome(outcome);
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.message, /stack trace|TypeError|SyntaxError|db timeout|position 0/i);
  }
});
