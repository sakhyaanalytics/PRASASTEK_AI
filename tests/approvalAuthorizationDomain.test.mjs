import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateApprovalDecision,
  APPROVAL_REJECTION,
  APPROVAL_DECISION_STATUS,
  DEMO_APPROVER_ROLE,
} from '../server/domain/approvalAuthorization.mjs';

test('independent demo approver with approve=true resolves to APPROVED_DEMO', () => {
  const result = evaluateApprovalDecision({ role: 'approver', approve: true });
  assert.deepEqual(result, { ok: true, approvalStatus: APPROVAL_DECISION_STATUS.APPROVED_DEMO });
});

test('independent demo approver with approve=false resolves to REJECTED', () => {
  const result = evaluateApprovalDecision({ role: 'approver', approve: false });
  assert.deepEqual(result, { ok: true, approvalStatus: APPROVAL_DECISION_STATUS.REJECTED });
});

test('a missing role is rejected as unauthorized, never defaulted to approver', () => {
  const result = evaluateApprovalDecision({ role: undefined, approve: true });
  assert.deepEqual(result, { ok: false, rejection: APPROVAL_REJECTION.UNAUTHORIZED_ROLE });
});

test('the business-owner role cannot approve', () => {
  const result = evaluateApprovalDecision({ role: 'business-owner', approve: true });
  assert.deepEqual(result, { ok: false, rejection: APPROVAL_REJECTION.UNAUTHORIZED_ROLE });
});

test('the grc-analyst role cannot approve', () => {
  const result = evaluateApprovalDecision({ role: 'grc-analyst', approve: true });
  assert.deepEqual(result, { ok: false, rejection: APPROVAL_REJECTION.UNAUTHORIZED_ROLE });
});

test('the auditor role cannot approve', () => {
  const result = evaluateApprovalDecision({ role: 'auditor', approve: true });
  assert.deepEqual(result, { ok: false, rejection: APPROVAL_REJECTION.UNAUTHORIZED_ROLE });
});

test('a missing approve field for an authorized role resolves to REJECTED, not an error', () => {
  const result = evaluateApprovalDecision({ role: DEMO_APPROVER_ROLE, approve: undefined });
  assert.deepEqual(result, { ok: true, approvalStatus: APPROVAL_DECISION_STATUS.REJECTED });
});

const truthyNonBooleanApproveValues = ['true', 1, 'yes', [], {}];
for (const approve of truthyNonBooleanApproveValues) {
  test(`a truthy non-boolean approve value (${JSON.stringify(approve)}) never creates APPROVED_DEMO`, () => {
    const result = evaluateApprovalDecision({ role: DEMO_APPROVER_ROLE, approve });
    assert.deepEqual(result, { ok: true, approvalStatus: APPROVAL_DECISION_STATUS.REJECTED });
  });
}

test('decision precedence: an unauthorized role is rejected even when approve=true', () => {
  const result = evaluateApprovalDecision({ role: 'owner', approve: true });
  assert.equal(result.ok, false);
  assert.equal(result.rejection, APPROVAL_REJECTION.UNAUTHORIZED_ROLE);
});

test('missing facts object entirely fails closed to unauthorized rather than throwing', () => {
  assert.doesNotThrow(() => evaluateApprovalDecision(undefined));
  assert.deepEqual(evaluateApprovalDecision(undefined), { ok: false, rejection: APPROVAL_REJECTION.UNAUTHORIZED_ROLE });
});

test('evaluateApprovalDecision is deterministic', () => {
  const a = evaluateApprovalDecision({ role: 'approver', approve: true });
  const b = evaluateApprovalDecision({ role: 'approver', approve: true });
  assert.deepEqual(a, b);
});

test('evaluateApprovalDecision produces no side effects (returns a fresh object, never mutates its input)', () => {
  const facts = { role: 'approver', approve: true };
  const frozen = Object.freeze({ ...facts });
  assert.doesNotThrow(() => evaluateApprovalDecision(frozen));
});

test('golden domain-isolation test: evaluateApprovalDecision runs correctly with no cloud credentials, no network, no server, no database', async () => {
  const forbiddenEnvPrefixes = ['AWS_', 'SNOWFLAKE_', 'BEDROCK_', 'COGNITO_'];
  const removed = {};
  for (const key of Object.keys(process.env)) {
    if (forbiddenEnvPrefixes.some((prefix) => key.startsWith(prefix))) {
      removed[key] = process.env[key];
      delete process.env[key];
    }
  }

  const originalFetch = globalThis.fetch;
  let networkAttempted = false;
  globalThis.fetch = () => {
    networkAttempted = true;
    throw new Error('Approval authorization domain must never attempt a network call');
  };

  try {
    const fresh = await import(`../server/domain/approvalAuthorization.mjs?golden=${Date.now()}`);

    const approved = fresh.evaluateApprovalDecision({ role: 'approver', approve: true });
    assert.deepEqual(approved, { ok: true, approvalStatus: 'APPROVED_DEMO' });

    const rejected = fresh.evaluateApprovalDecision({ role: 'approver', approve: false });
    assert.deepEqual(rejected, { ok: true, approvalStatus: 'REJECTED' });

    const unauthorized = fresh.evaluateApprovalDecision({ role: 'owner', approve: true });
    assert.deepEqual(unauthorized, { ok: false, rejection: 'UNAUTHORIZED_ROLE' });

    assert.equal(networkAttempted, false, 'no network call should have been attempted');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(removed)) process.env[key] = value;
  }
});

test('static source-text assertion: the approval domain module imports no HTTP/network/filesystem/cloud-SDK module', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../server/domain/approvalAuthorization.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(
    source,
    /from\s+['"](node:http|node:https|node:net|node:fs|node:dns|node:child_process|aws-sdk|@aws-sdk\/|snowflake-sdk)['"]/,
  );
});
