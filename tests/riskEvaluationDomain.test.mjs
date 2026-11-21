import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRisk,
  LEGAL_APPLICABILITY,
  CONTROL_STATUS,
  AUTHORIZATION_STATUS,
  RISK_DECISION,
} from '../server/domain/riskEvaluation.mjs';

const CLEARED_PASSED_AUTHORIZED = {
  legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
  controlStatus: CONTROL_STATUS.PASSED,
  authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
};

test('approved synthetic fixture facts resolve to ELIGIBLE_FOR_APPROVAL', () => {
  const result = evaluateRisk(CLEARED_PASSED_AUTHORIZED);
  assert.deepEqual(result, {
    decision: RISK_DECISION.ELIGIBLE_FOR_APPROVAL,
    legalGate: 'CLEARED_FOR_DEMO',
    controlGate: 'PASSED',
    authorizationGate: 'APPROVED_DEMO',
  });
});

test('review-required fixture facts (open control findings) resolve to REVIEW_REQUIRED, never approval', () => {
  const result = evaluateRisk({
    legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
    controlStatus: CONTROL_STATUS.DEFICIENT,
    authorizationStatus: AUTHORIZATION_STATUS.NOT_AUTHORIZED,
  });
  assert.deepEqual(result, {
    decision: RISK_DECISION.REVIEW_REQUIRED,
    legalGate: 'CLEARED_FOR_DEMO',
    controlGate: 'OPEN_FINDINGS',
    authorizationGate: 'NOT_AUTHORIZED',
  });
});

test('prohibited fixture facts resolve to BLOCKED', () => {
  const result = evaluateRisk({
    legalApplicability: LEGAL_APPLICABILITY.PROHIBITED,
    controlStatus: CONTROL_STATUS.UNKNOWN,
    authorizationStatus: AUTHORIZATION_STATUS.UNKNOWN,
  });
  assert.deepEqual(result, {
    decision: RISK_DECISION.BLOCKED,
    legalGate: 'REQUIRES_LEGAL_REVIEW',
    controlGate: 'BLOCKED',
    authorizationGate: 'NOT_AUTHORIZED',
  });
});

test('decision precedence: a prohibited legal gate blocks even with passing controls and existing authorization', () => {
  const result = evaluateRisk({
    legalApplicability: LEGAL_APPLICABILITY.PROHIBITED,
    controlStatus: CONTROL_STATUS.PASSED,
    authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
  });
  assert.equal(result.decision, RISK_DECISION.BLOCKED);
});

test('a critical control deficiency can never become an approval, even with everything else cleared', () => {
  const result = evaluateRisk({
    legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
    controlStatus: CONTROL_STATUS.DEFICIENT,
    authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
  });
  assert.notEqual(result.decision, RISK_DECISION.ELIGIBLE_FOR_APPROVAL);
  assert.equal(result.decision, RISK_DECISION.REVIEW_REQUIRED);
});

test('unknown legal applicability can never become an approval', () => {
  const result = evaluateRisk({
    legalApplicability: LEGAL_APPLICABILITY.UNKNOWN,
    controlStatus: CONTROL_STATUS.PASSED,
    authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
  });
  assert.notEqual(result.decision, RISK_DECISION.ELIGIBLE_FOR_APPROVAL);
  assert.equal(result.legalGate, 'REQUIRES_LEGAL_REVIEW');
});

test('unknown control status can never become an approval', () => {
  const result = evaluateRisk({
    legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
    controlStatus: CONTROL_STATUS.UNKNOWN,
    authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
  });
  assert.notEqual(result.decision, RISK_DECISION.ELIGIBLE_FOR_APPROVAL);
  assert.equal(result.controlGate, 'UNKNOWN_FINDINGS');
});

test('unknown authorization status can never become an approval', () => {
  const result = evaluateRisk({
    legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
    controlStatus: CONTROL_STATUS.PASSED,
    authorizationStatus: AUTHORIZATION_STATUS.UNKNOWN,
  });
  assert.notEqual(result.decision, RISK_DECISION.ELIGIBLE_FOR_APPROVAL);
  assert.equal(result.authorizationGate, 'NOT_AUTHORIZED');
});

test('missing facts object is treated as fully unknown and fails closed, not a thrown error', () => {
  const result = evaluateRisk({});
  assert.equal(result.decision, RISK_DECISION.REVIEW_REQUIRED);
  assert.notEqual(result.decision, RISK_DECISION.ELIGIBLE_FOR_APPROVAL);
});

test('evaluateRisk is deterministic: identical facts always yield identical decisions', () => {
  const a = evaluateRisk(CLEARED_PASSED_AUTHORIZED);
  const b = evaluateRisk(CLEARED_PASSED_AUTHORIZED);
  assert.deepEqual(a, b);
});

test('golden architecture test: domain evaluator is pure and isolated from cloud/network/paid-service dependencies', async () => {
  const forbiddenEnvPrefixes = ['AWS_', 'SNOWFLAKE_', 'BEDROCK_', 'COGNITO_'];
  const removed = {};
  for (const key of Object.keys(process.env)) {
    if (forbiddenEnvPrefixes.some((prefix) => key.startsWith(prefix))) {
      removed[key] = process.env[key];
      delete process.env[key];
    }
  }

  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('Domain evaluator must never attempt a network call');
  };

  try {
    // Re-import fresh to prove the module graph itself needs no cloud
    // credentials and performs no network access to produce a decision.
    const fresh = await import(`../server/domain/riskEvaluation.mjs?golden=${Date.now()}`);
    const result = fresh.evaluateRisk(CLEARED_PASSED_AUTHORIZED);
    assert.equal(result.decision, RISK_DECISION.ELIGIBLE_FOR_APPROVAL);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(removed)) process.env[key] = value;
  }
});

test('golden architecture test: domain module source contains no AWS/Snowflake/HTTP/filesystem imports', async () => {
  const fs = await import('node:fs');
  const url = await import('node:url');
  const path = await import('node:path');
  const here = path.dirname(url.fileURLToPath(import.meta.url));
  const source = fs.readFileSync(path.join(here, '..', 'server', 'domain', 'riskEvaluation.mjs'), 'utf8');
  const forbiddenImportPattern = /from\s+['"](node:(http|https|net|fs|dns|child_process)|aws-sdk|@aws-sdk\/|snowflake-sdk)/i;
  assert.doesNotMatch(source, forbiddenImportPattern);
});
