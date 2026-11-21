import test from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalGovernanceService } from '../server/application/approvalGovernanceService.mjs';

function makeService(initialStatus = 'PENDING') {
  let approvalStatus = initialStatus;
  const auditEvents = [];
  const service = createApprovalGovernanceService({
    getApprovalStatus: () => approvalStatus,
    setApprovalStatus: (next) => {
      approvalStatus = next;
    },
    recordAudit: (type, description, outcome) => {
      auditEvents.push({ type, description, outcome });
    },
  });
  return { service, auditEvents, getStatus: () => approvalStatus };
}

test('getApprovalStatus reflects the initial PENDING state', () => {
  const { service } = makeService();
  assert.equal(service.getApprovalStatus(), 'PENDING');
});

test('an independent approver submitting approve=true transitions status to APPROVED_DEMO and records one ALLOWED audit event', () => {
  const { service, auditEvents, getStatus } = makeService();
  const outcome = service.submitApprovalReview({ role: 'approver', approve: true });
  assert.deepEqual(outcome, { ok: true, result: { approvalStatus: 'APPROVED_DEMO' } });
  assert.equal(getStatus(), 'APPROVED_DEMO');
  assert.equal(auditEvents.length, 1);
  assert.deepEqual(auditEvents[0], { type: 'APPROVAL', description: 'Review decision: APPROVED_DEMO', outcome: 'ALLOWED' });
});

test('an independent approver submitting approve=false transitions status to REJECTED and records one DENIED audit event', () => {
  const { service, auditEvents, getStatus } = makeService();
  const outcome = service.submitApprovalReview({ role: 'approver', approve: false });
  assert.deepEqual(outcome, { ok: true, result: { approvalStatus: 'REJECTED' } });
  assert.equal(getStatus(), 'REJECTED');
  assert.equal(auditEvents.length, 1);
  assert.deepEqual(auditEvents[0], { type: 'APPROVAL', description: 'Review decision: REJECTED', outcome: 'DENIED' });
});

test('an unauthorized role never mutates approval status and never records an audit event', () => {
  const { service, auditEvents, getStatus } = makeService();
  const outcome = service.submitApprovalReview({ role: 'business-owner', approve: true });
  assert.deepEqual(outcome, { ok: false, rejection: 'UNAUTHORIZED_ROLE' });
  assert.equal(getStatus(), 'PENDING');
  assert.equal(auditEvents.length, 0);
});

test('a missing role never mutates approval status and never records an audit event', () => {
  const { service, auditEvents, getStatus } = makeService();
  const outcome = service.submitApprovalReview({ role: undefined, approve: true });
  assert.deepEqual(outcome, { ok: false, rejection: 'UNAUTHORIZED_ROLE' });
  assert.equal(getStatus(), 'PENDING');
  assert.equal(auditEvents.length, 0);
});

test('repeated authorized submissions each overwrite the previous status (existing no-idempotency behavior preserved)', () => {
  const { service, auditEvents, getStatus } = makeService();
  service.submitApprovalReview({ role: 'approver', approve: true });
  assert.equal(getStatus(), 'APPROVED_DEMO');
  service.submitApprovalReview({ role: 'approver', approve: false });
  assert.equal(getStatus(), 'REJECTED');
  service.submitApprovalReview({ role: 'approver', approve: true });
  assert.equal(getStatus(), 'APPROVED_DEMO');
  assert.equal(auditEvents.length, 3);
});

test('recordAudit is optional and omitting it does not throw', () => {
  let approvalStatus = 'PENDING';
  const service = createApprovalGovernanceService({
    getApprovalStatus: () => approvalStatus,
    setApprovalStatus: (next) => {
      approvalStatus = next;
    },
  });
  assert.doesNotThrow(() => service.submitApprovalReview({ role: 'approver', approve: true }));
  assert.equal(approvalStatus, 'APPROVED_DEMO');
});

test('submitApprovalReview never calls any network API (no fetch dependency)', () => {
  const { service } = makeService();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('Approval governance service must never attempt a network call');
  };
  try {
    assert.doesNotThrow(() => service.submitApprovalReview({ role: 'approver', approve: true }));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('no fabricated approval is produced when the status-writing port throws (application error propagates, audit is not recorded after the failure point)', () => {
  const auditEvents = [];
  const service = createApprovalGovernanceService({
    getApprovalStatus: () => 'PENDING',
    setApprovalStatus: () => {
      throw new Error('simulated persistence failure');
    },
    recordAudit: (type, description, outcome) => {
      auditEvents.push({ type, description, outcome });
    },
  });
  assert.throws(() => service.submitApprovalReview({ role: 'approver', approve: true }), /simulated persistence failure/);
  assert.equal(auditEvents.length, 0, 'no audit event may be recorded when the status write itself failed');
});

test('no fabricated approval is produced when the audit-recording port throws (status was already set, but the thrown error still propagates rather than resolving to a swallowed success)', () => {
  let approvalStatus = 'PENDING';
  const service = createApprovalGovernanceService({
    getApprovalStatus: () => approvalStatus,
    setApprovalStatus: (next) => {
      approvalStatus = next;
    },
    recordAudit: () => {
      throw new Error('simulated audit failure');
    },
  });
  assert.throws(() => service.submitApprovalReview({ role: 'approver', approve: true }), /simulated audit failure/);
});
