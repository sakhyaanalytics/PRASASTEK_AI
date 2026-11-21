import test from 'node:test';
import assert from 'node:assert/strict';
import { getSystemRiskFacts } from '../server/adapters/localSystemFactsAdapter.mjs';
import { LEGAL_APPLICABILITY, CONTROL_STATUS, AUTHORIZATION_STATUS } from '../server/domain/riskEvaluation.mjs';

test('known approved fixture (AI-001) maps to permitted/passed/authorized facts', () => {
  const lookup = getSystemRiskFacts('AI-001');
  assert.ok(lookup);
  assert.equal(lookup.system.id, 'AI-001');
  assert.deepEqual(lookup.facts, {
    legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
    controlStatus: CONTROL_STATUS.PASSED,
    authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
  });
});

test('known review-required fixture (AI-002) maps to a control deficiency', () => {
  const lookup = getSystemRiskFacts('AI-002');
  assert.ok(lookup);
  assert.equal(lookup.facts.controlStatus, CONTROL_STATUS.DEFICIENT);
  assert.equal(lookup.facts.authorizationStatus, AUTHORIZATION_STATUS.NOT_AUTHORIZED);
});

test('known prohibited fixture (AI-003) maps to prohibited legal applicability', () => {
  const lookup = getSystemRiskFacts('AI-003');
  assert.ok(lookup);
  assert.equal(lookup.facts.legalApplicability, LEGAL_APPLICABILITY.PROHIBITED);
});

test('unknown system id returns null rather than fabricated facts', () => {
  assert.equal(getSystemRiskFacts('AI-999-DOES-NOT-EXIST'), null);
});
