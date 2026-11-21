import test from 'node:test';
import assert from 'node:assert/strict';
import { parseApprovalRequest, APPROVAL_ERROR_CATALOG } from '../server/contracts/approvalContract.mjs';

test('parses role and approve fields from a well-formed object body', () => {
  assert.deepEqual(parseApprovalRequest({ role: 'approver', approve: true }), { role: 'approver', approve: true });
});

test('parses a missing approve field as undefined, without coercion', () => {
  assert.deepEqual(parseApprovalRequest({ role: 'approver' }), { role: 'approver', approve: undefined });
});

test('preserves a truthy non-boolean approve value verbatim (no coercion at the parsing layer)', () => {
  assert.deepEqual(parseApprovalRequest({ role: 'approver', approve: 'true' }), { role: 'approver', approve: 'true' });
});

test('a literal null body throws (preserves the pre-existing behavior caught by the top-level HTTP handler)', () => {
  assert.throws(() => parseApprovalRequest(null));
});

test('a non-object body (string/number/boolean/array) does not throw and yields undefined fields', () => {
  assert.deepEqual(parseApprovalRequest('approver'), { role: undefined, approve: undefined });
  assert.deepEqual(parseApprovalRequest(5), { role: undefined, approve: undefined });
  assert.deepEqual(parseApprovalRequest(false), { role: undefined, approve: undefined });
  assert.deepEqual(parseApprovalRequest([]), { role: undefined, approve: undefined });
});

test('APPROVAL_ERROR_CATALOG.UNAUTHORIZED_ROLE matches the pre-existing HTTP status and message byte-for-byte', () => {
  assert.deepEqual(APPROVAL_ERROR_CATALOG.UNAUTHORIZED_ROLE, {
    code: 'APPROVAL_UNAUTHORIZED_ROLE',
    status: 403,
    message: 'Independent approver role required',
  });
});

test('APPROVAL_ERROR_CATALOG is frozen (cannot be mutated at runtime)', () => {
  assert.throws(() => {
    APPROVAL_ERROR_CATALOG.UNAUTHORIZED_ROLE.status = 500;
  }, TypeError);
});
