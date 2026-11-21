import test from 'node:test';
import assert from 'node:assert/strict';
import { isApprovalResponse, classifyApprovalOutcome } from '../src/approvalClient.mjs';

test('isApprovalResponse accepts APPROVED_DEMO and REJECTED', () => {
  assert.equal(isApprovalResponse({ approvalStatus: 'APPROVED_DEMO' }), true);
  assert.equal(isApprovalResponse({ approvalStatus: 'REJECTED' }), true);
});

test('isApprovalResponse rejects null, non-object and unrecognized status values', () => {
  assert.equal(isApprovalResponse(null), false);
  assert.equal(isApprovalResponse(undefined), false);
  assert.equal(isApprovalResponse('APPROVED_DEMO'), false);
  assert.equal(isApprovalResponse({ approvalStatus: 'APPROVED' }), false);
  assert.equal(isApprovalResponse({ approvalStatus: 'PENDING' }), false);
});

test('classifyApprovalOutcome accepts a structurally valid success response', () => {
  const result = classifyApprovalOutcome({ ok: true, kind: 'success', status: 200, data: { approvalStatus: 'APPROVED_DEMO' } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, { approvalStatus: 'APPROVED_DEMO' });
});

test('classifyApprovalOutcome fails closed on a 200 response with an unexpected shape', () => {
  const result = classifyApprovalOutcome({ ok: true, kind: 'success', status: 200, data: { status: 'APPROVED_DEMO' } });
  assert.equal(result.ok, false);
  assert.match(result.message, /unexpected response/i);
});

for (const status of [401, 403, 409, 500]) {
  test(`classifyApprovalOutcome fails closed on HTTP ${status} and never fabricates APPROVED_DEMO`, () => {
    const result = classifyApprovalOutcome({ ok: false, kind: 'http', status, data: { error: 'rejected' } });
    assert.equal(result.ok, false);
    assert.equal('result' in result, false);
    assert.match(result.message, /rejected/i);
  });
}

test('classifyApprovalOutcome fails closed on a network failure and never defaults to the submitted approve flag', () => {
  const result = classifyApprovalOutcome({ ok: false, kind: 'network', error: 'fetch failed' });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /could not reach/i);
});

test('classifyApprovalOutcome fails closed on a JSON parse failure', () => {
  const result = classifyApprovalOutcome({ ok: false, kind: 'parse', status: 200, error: 'Unexpected token in JSON' });
  assert.equal(result.ok, false);
  assert.match(result.message, /could not be read/i);
});

test('classifyApprovalOutcome failure messages never leak internal error or status detail', () => {
  const outcomes = [
    { ok: false, kind: 'http', status: 500, data: { error: 'Internal stack trace: db timeout at row 42' } },
    { ok: false, kind: 'network', error: 'TypeError: Failed to fetch at internal/module.js:12' },
    { ok: false, kind: 'parse', status: 200, error: 'SyntaxError: Unexpected token < in JSON at position 0' },
  ];
  for (const outcome of outcomes) {
    const result = classifyApprovalOutcome(outcome);
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.message, /stack trace|TypeError|SyntaxError|db timeout|position 0/i);
  }
});
