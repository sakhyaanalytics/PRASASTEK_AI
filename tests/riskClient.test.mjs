import test from 'node:test';
import assert from 'node:assert/strict';
import { isRiskEvaluationResponse, classifyRiskOutcome } from '../src/riskClient.mjs';

const validResponse = {
  systemId: 'AI-002',
  legalGate: 'CLEARED_FOR_DEMO',
  controlGate: 'OPEN_FINDINGS',
  authorizationGate: 'NOT_AUTHORIZED',
  decision: 'REVIEW_REQUIRED',
  policyVersion: 'demo-v1',
};

test('isRiskEvaluationResponse accepts a well-formed /risk/evaluate payload', () => {
  assert.equal(isRiskEvaluationResponse(validResponse), true);
});

test('isRiskEvaluationResponse rejects null and non-object values', () => {
  assert.equal(isRiskEvaluationResponse(null), false);
  assert.equal(isRiskEvaluationResponse(undefined), false);
  assert.equal(isRiskEvaluationResponse('BLOCKED'), false);
  assert.equal(isRiskEvaluationResponse(404), false);
});

test('isRiskEvaluationResponse rejects a payload missing required fields', () => {
  const { decision, ...missing } = validResponse;
  assert.equal(isRiskEvaluationResponse(missing), false);
});

test('isRiskEvaluationResponse rejects a payload with a wrongly typed field', () => {
  assert.equal(isRiskEvaluationResponse({ ...validResponse, decision: null }), false);
  assert.equal(isRiskEvaluationResponse({ ...validResponse, systemId: 123 }), false);
});

test('classifyRiskOutcome accepts a structurally valid success response', () => {
  const result = classifyRiskOutcome({ ok: true, kind: 'success', status: 200, data: validResponse });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, validResponse);
});

test('classifyRiskOutcome fails closed on a 200 response with an unexpected shape', () => {
  const result = classifyRiskOutcome({ ok: true, kind: 'success', status: 200, data: { decision: 'BLOCKED' } });
  assert.equal(result.ok, false);
  assert.match(result.message, /unexpected response/i);
});

test('classifyRiskOutcome fails closed on a 200 response with a non-object body', () => {
  const result = classifyRiskOutcome({ ok: true, kind: 'success', status: 200, data: null });
  assert.equal(result.ok, false);
});

for (const status of [401, 403, 404, 409, 500]) {
  test(`classifyRiskOutcome fails closed on HTTP ${status} and never fabricates a decision`, () => {
    const result = classifyRiskOutcome({ ok: false, kind: 'http', status, data: { error: 'rejected' } });
    assert.equal(result.ok, false);
    assert.equal('result' in result, false);
    assert.match(result.message, /rejected/i);
  });
}

test('classifyRiskOutcome fails closed on a network failure', () => {
  const result = classifyRiskOutcome({ ok: false, kind: 'network', error: 'fetch failed' });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /could not reach/i);
});

test('classifyRiskOutcome fails closed on a JSON parse failure', () => {
  const result = classifyRiskOutcome({ ok: false, kind: 'parse', status: 200, error: 'Unexpected token in JSON' });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /could not be read/i);
});

test('classifyRiskOutcome failure messages never leak internal error or status detail', () => {
  const outcomes = [
    { ok: false, kind: 'http', status: 500, data: { error: 'Internal stack trace: db timeout at row 42' } },
    { ok: false, kind: 'network', error: 'TypeError: Failed to fetch at internal/module.js:12' },
    { ok: false, kind: 'parse', status: 200, error: 'SyntaxError: Unexpected token < in JSON at position 0' },
  ];
  for (const outcome of outcomes) {
    const result = classifyRiskOutcome(outcome);
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.message, /stack trace|TypeError|SyntaxError|db timeout|position 0/i);
  }
});
