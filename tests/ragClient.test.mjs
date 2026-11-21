import test from 'node:test';
import assert from 'node:assert/strict';
import { isRagQueryResponse, classifyRagOutcome } from '../src/ragClient.mjs';

test('isRagQueryResponse accepts a well-formed ALLOW response', () => {
  assert.equal(isRagQueryResponse({ effect: 'ALLOW', answer: 'ok', sources: [{ label: 'Support Policy v1.3', id: 'SRC-001' }] }), true);
});

test('isRagQueryResponse accepts a well-formed DENY response with no sources', () => {
  assert.equal(isRagQueryResponse({ effect: 'DENY', answer: 'Access denied.', sources: [] }), true);
});

test('isRagQueryResponse rejects null, non-object and unrecognized effect values', () => {
  assert.equal(isRagQueryResponse(null), false);
  assert.equal(isRagQueryResponse(undefined), false);
  assert.equal(isRagQueryResponse('ALLOW'), false);
  assert.equal(isRagQueryResponse({ effect: 'MAYBE', answer: 'x', sources: [] }), false);
});

test('isRagQueryResponse rejects a missing or non-string answer', () => {
  assert.equal(isRagQueryResponse({ effect: 'ALLOW', sources: [] }), false);
  assert.equal(isRagQueryResponse({ effect: 'ALLOW', answer: 42, sources: [] }), false);
});

test('isRagQueryResponse rejects a non-array or malformed sources list', () => {
  assert.equal(isRagQueryResponse({ effect: 'ALLOW', answer: 'ok', sources: 'none' }), false);
  assert.equal(isRagQueryResponse({ effect: 'ALLOW', answer: 'ok', sources: [{ id: 'SRC-001' }] }), false);
  assert.equal(isRagQueryResponse({ effect: 'ALLOW', answer: 'ok', sources: [{ label: 1 }] }), false);
});

test('classifyRagOutcome accepts a structurally valid success response', () => {
  const data = { effect: 'ALLOW', answer: 'This is a synthetic answer.', sources: [{ label: 'Support Policy v1.3' }] };
  const result = classifyRagOutcome({ ok: true, kind: 'success', status: 200, data });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result, data);
});

test('classifyRagOutcome fails closed on a 200 response with an unexpected shape and never fabricates an answer', () => {
  const result = classifyRagOutcome({ ok: true, kind: 'success', status: 200, data: { text: 'not the real shape' } });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /unexpected response/i);
});

for (const status of [401, 403, 409, 500]) {
  test(`classifyRagOutcome fails closed on HTTP ${status} and never fabricates an ALLOW/DENY answer`, () => {
    const result = classifyRagOutcome({ ok: false, kind: 'http', status, data: { error: 'rejected' } });
    assert.equal(result.ok, false);
    assert.equal('result' in result, false);
    assert.match(result.message, /rejected/i);
  });
}

test('classifyRagOutcome fails closed on a network failure and never falls back to a locally generated answer', () => {
  const result = classifyRagOutcome({ ok: false, kind: 'network', error: 'fetch failed' });
  assert.equal(result.ok, false);
  assert.equal('result' in result, false);
  assert.match(result.message, /could not reach/i);
});

test('classifyRagOutcome fails closed on a JSON parse failure', () => {
  const result = classifyRagOutcome({ ok: false, kind: 'parse', status: 200, error: 'Unexpected token in JSON' });
  assert.equal(result.ok, false);
  assert.match(result.message, /could not be read/i);
});

test('classifyRagOutcome failure messages never leak internal error or status detail', () => {
  const outcomes = [
    { ok: false, kind: 'http', status: 500, data: { error: 'Internal stack trace: db timeout at row 42' } },
    { ok: false, kind: 'network', error: 'TypeError: Failed to fetch at internal/module.js:12' },
    { ok: false, kind: 'parse', status: 200, error: 'SyntaxError: Unexpected token < in JSON at position 0' },
  ];
  for (const outcome of outcomes) {
    const result = classifyRagOutcome(outcome);
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.message, /stack trace|TypeError|SyntaxError|db timeout|position 0/i);
  }
});
