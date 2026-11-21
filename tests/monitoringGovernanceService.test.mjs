import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonitoringGovernanceService } from '../server/application/monitoringGovernanceService.mjs';

function makeService(initialAlertRaised = false) {
  let alertRaised = initialAlertRaised;
  const auditEvents = [];
  const service = createMonitoringGovernanceService({
    getAlertRaised: () => alertRaised,
    setAlertRaised: (next) => {
      alertRaised = next;
    },
    recordAudit: (type, description, outcome) => {
      auditEvents.push({ type, description, outcome });
    },
  });
  return { service, auditEvents, getAlertRaised: () => alertRaised };
}

test('getAlertRaised reflects the initial false state', () => {
  const { service } = makeService();
  assert.equal(service.getAlertRaised(), false);
});

test('triggerMonitoringReview transitions alert state to true and records exactly one REVIEW audit event', () => {
  const { service, auditEvents, getAlertRaised } = makeService();
  const result = service.triggerMonitoringReview();
  assert.deepEqual(result, {
    alertRaised: true,
    description: 'Model configuration changed; governance reassessment required',
  });
  assert.equal(getAlertRaised(), true);
  assert.equal(auditEvents.length, 1);
  assert.deepEqual(auditEvents[0], {
    type: 'MONITOR',
    description: 'Material model/configuration change detected',
    outcome: 'REVIEW',
  });
});

test('a repeat trigger call sets alert state again and records another audit event each time (no idempotency guard, matching pre-existing behavior)', () => {
  const { service, auditEvents, getAlertRaised } = makeService();
  service.triggerMonitoringReview();
  service.triggerMonitoringReview();
  assert.equal(getAlertRaised(), true);
  assert.equal(auditEvents.length, 2);
});

test('recordAudit is optional and omitting it does not throw', () => {
  let alertRaised = false;
  const service = createMonitoringGovernanceService({
    getAlertRaised: () => alertRaised,
    setAlertRaised: (next) => {
      alertRaised = next;
    },
  });
  assert.doesNotThrow(() => service.triggerMonitoringReview());
  assert.equal(alertRaised, true);
});

test('triggerMonitoringReview never calls any network API (no fetch dependency)', () => {
  const { service } = makeService();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('Monitoring governance service must never attempt a network call');
  };
  try {
    assert.doesNotThrow(() => service.triggerMonitoringReview());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('no fabricated success is produced when the alert-state-writing port throws (application error propagates, audit is not recorded after the failure point)', () => {
  const auditEvents = [];
  const service = createMonitoringGovernanceService({
    getAlertRaised: () => false,
    setAlertRaised: () => {
      throw new Error('simulated state-store failure');
    },
    recordAudit: (type, description, outcome) => {
      auditEvents.push({ type, description, outcome });
    },
  });
  assert.throws(() => service.triggerMonitoringReview(), /simulated state-store failure/);
  assert.equal(auditEvents.length, 0, 'no audit event may be recorded when the state write itself failed');
});

test('no fabricated success is produced when the audit-recording port throws (alert state was already set, but the thrown error still propagates rather than resolving to a swallowed success)', () => {
  let alertRaised = false;
  const service = createMonitoringGovernanceService({
    getAlertRaised: () => alertRaised,
    setAlertRaised: (next) => {
      alertRaised = next;
    },
    recordAudit: () => {
      throw new Error('simulated audit failure');
    },
  });
  assert.throws(() => service.triggerMonitoringReview(), /simulated audit failure/);
  assert.equal(alertRaised, true, 'documents the existing partial-state risk: alert state is set before audit recording is attempted');
});
