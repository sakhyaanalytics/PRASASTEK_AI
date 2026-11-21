import test from 'node:test';
import assert from 'node:assert/strict';
import { createRiskEvaluationService } from '../server/application/riskEvaluationService.mjs';
import { LEGAL_APPLICABILITY, CONTROL_STATUS, AUTHORIZATION_STATUS } from '../server/domain/riskEvaluation.mjs';

function fakeFacts(map) {
  return (systemId) => (systemId in map ? { system: { id: systemId }, facts: map[systemId] } : null);
}

test('evaluateSystemRisk returns the full contract shape for a known system', () => {
  const service = createRiskEvaluationService({
    getSystemRiskFacts: fakeFacts({
      'AI-001': {
        legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
        controlStatus: CONTROL_STATUS.PASSED,
        authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
      },
    }),
  });
  const outcome = service.evaluateSystemRisk('AI-001');
  assert.equal(outcome.ok, true);
  assert.deepEqual(outcome.result, {
    systemId: 'AI-001',
    legalGate: 'CLEARED_FOR_DEMO',
    controlGate: 'PASSED',
    authorizationGate: 'APPROVED_DEMO',
    decision: 'ELIGIBLE_FOR_APPROVAL',
    policyVersion: 'demo-v1',
  });
});

test('evaluateSystemRisk reports SYSTEM_NOT_FOUND for an unregistered system without calling the domain', () => {
  const service = createRiskEvaluationService({ getSystemRiskFacts: fakeFacts({}) });
  const outcome = service.evaluateSystemRisk('AI-404');
  assert.deepEqual(outcome, { ok: false, errorCode: 'SYSTEM_NOT_FOUND' });
});

test('evaluateSystemRisk records exactly one audit event per evaluation, outcome DENIED for BLOCKED', () => {
  const calls = [];
  const service = createRiskEvaluationService({
    getSystemRiskFacts: fakeFacts({
      'AI-003': {
        legalApplicability: LEGAL_APPLICABILITY.PROHIBITED,
        controlStatus: CONTROL_STATUS.UNKNOWN,
        authorizationStatus: AUTHORIZATION_STATUS.UNKNOWN,
      },
    }),
    recordAudit: (...args) => calls.push(args),
  });
  const outcome = service.evaluateSystemRisk('AI-003');
  assert.equal(outcome.result.decision, 'BLOCKED');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'RISK');
  assert.equal(calls[0][2], 'DENIED');
});

test('evaluateSystemRisk records audit outcome REVIEW for a non-blocked decision', () => {
  const calls = [];
  const service = createRiskEvaluationService({
    getSystemRiskFacts: fakeFacts({
      'AI-002': {
        legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
        controlStatus: CONTROL_STATUS.DEFICIENT,
        authorizationStatus: AUTHORIZATION_STATUS.NOT_AUTHORIZED,
      },
    }),
    recordAudit: (...args) => calls.push(args),
  });
  service.evaluateSystemRisk('AI-002');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2], 'REVIEW');
});

test('evaluateSystemRisk does not throw when recordAudit is not provided', () => {
  const service = createRiskEvaluationService({
    getSystemRiskFacts: fakeFacts({
      'AI-001': {
        legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
        controlStatus: CONTROL_STATUS.PASSED,
        authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
      },
    }),
  });
  assert.doesNotThrow(() => service.evaluateSystemRisk('AI-001'));
});

test('no fabricated risk decision is produced when the audit-recording port throws (error propagates rather than resolving to a swallowed success)', () => {
  const service = createRiskEvaluationService({
    getSystemRiskFacts: fakeFacts({
      'AI-001': {
        legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
        controlStatus: CONTROL_STATUS.PASSED,
        authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
      },
    }),
    recordAudit: () => {
      throw new Error('simulated audit failure');
    },
  });
  assert.throws(() => service.evaluateSystemRisk('AI-001'), /simulated audit failure/);
});
