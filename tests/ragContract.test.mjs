import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRagQueryRequest, RAG_ERROR_CATALOG } from '../server/contracts/ragContract.mjs';

test('validateRagQueryRequest: accepts a well-formed permitted query and normalizes role default', () => {
  const result = validateRagQueryRequest({ query: 'What is our support policy?' });
  assert.equal(result.ok, true);
  assert.equal(result.query, 'What is our support policy?');
  assert.equal(result.role, 'grc');
});

test('validateRagQueryRequest: preserves an explicit role', () => {
  const result = validateRagQueryRequest({ query: 'question', role: 'auditor' });
  assert.equal(result.ok, true);
  assert.equal(result.role, 'auditor');
});

test('validateRagQueryRequest: rejects an empty query', () => {
  const result = validateRagQueryRequest({ query: '' });
  assert.equal(result.ok, false);
  assert.equal(result.error.status, 400);
  assert.equal(result.error.message, RAG_ERROR_CATALOG.INVALID_REQUEST.message);
});

test('validateRagQueryRequest: rejects a whitespace-only query', () => {
  const result = validateRagQueryRequest({ query: '    \n\t  ' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'RAG_INVALID_REQUEST');
});

test('validateRagQueryRequest: rejects a missing query field', () => {
  const result = validateRagQueryRequest({});
  assert.equal(result.ok, false);
});

test('validateRagQueryRequest: a null query value is coerced to empty and rejected', () => {
  const result = validateRagQueryRequest({ query: null });
  assert.equal(result.ok, false);
});

test('validateRagQueryRequest: existing query-length behavior truncates to 600 characters before the empty check', () => {
  const longQuery = 'a'.repeat(5000);
  const result = validateRagQueryRequest({ query: longQuery });
  assert.equal(result.ok, true);
  assert.equal(result.query.length, 600);
});

test('validateRagQueryRequest: a restricted keyword appearing only past character 600 is truncated away (existing quirk, preserved)', () => {
  const longQuery = 'a'.repeat(600) + ' confidential';
  const result = validateRagQueryRequest({ query: longQuery });
  assert.equal(result.ok, true);
  assert.equal(result.query.includes('confidential'), false);
});

test('validateRagQueryRequest: non-string query values are coerced via String() rather than rejected for type (existing coercion quirk)', () => {
  assert.equal(validateRagQueryRequest({ query: 12345 }).query, '12345');
  assert.equal(validateRagQueryRequest({ query: true }).query, 'true');
});

test('validateRagQueryRequest: a malformed non-object, non-null body (string/number/array/boolean) resolves to the same INVALID_REQUEST rejection, not a throw', () => {
  for (const malformed of ['just a string', 42, [], true]) {
    assert.doesNotThrow(() => validateRagQueryRequest(malformed));
    const result = validateRagQueryRequest(malformed);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'RAG_INVALID_REQUEST');
  }
});

test('validateRagQueryRequest: a literal null body throws (preserved pre-extraction behavior; caught by the HTTP layer as "Invalid request body")', () => {
  assert.throws(() => validateRagQueryRequest(null));
});
