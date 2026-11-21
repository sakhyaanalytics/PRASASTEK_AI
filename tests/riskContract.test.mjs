import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRiskEvaluateRequest, RISK_ERROR_CATALOG } from '../server/contracts/riskContract.mjs';

test('validateRiskEvaluateRequest accepts a well-formed request', () => {
  const result = validateRiskEvaluateRequest({ systemId: 'AI-001' });
  assert.deepEqual(result, { ok: true, systemId: 'AI-001' });
});

test('validateRiskEvaluateRequest rejects a missing systemId as INVALID_REQUEST', () => {
  const result = validateRiskEvaluateRequest({});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, RISK_ERROR_CATALOG.INVALID_REQUEST.code);
  assert.equal(result.error.status, 400);
});

test('validateRiskEvaluateRequest rejects a non-object body as INVALID_REQUEST', () => {
  for (const body of [null, undefined, 'AI-001', 42, []]) {
    const result = validateRiskEvaluateRequest(body);
    assert.equal(result.ok, false, `expected ${JSON.stringify(body)} to be rejected`);
    assert.equal(result.error.code, RISK_ERROR_CATALOG.INVALID_REQUEST.code);
  }
});

test('validateRiskEvaluateRequest rejects a non-string systemId as INVALID_REQUEST', () => {
  for (const systemId of [123, null, {}, ['AI-001']]) {
    const result = validateRiskEvaluateRequest({ systemId });
    assert.equal(result.ok, false, `expected systemId ${JSON.stringify(systemId)} to be rejected`);
  }
});

test('validateRiskEvaluateRequest rejects an empty/whitespace-only systemId as INVALID_REQUEST', () => {
  for (const systemId of ['', '   ']) {
    const result = validateRiskEvaluateRequest({ systemId });
    assert.equal(result.ok, false);
  }
});
