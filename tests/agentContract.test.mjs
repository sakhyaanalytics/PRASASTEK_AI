import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAgentProposeRequest, parseAgentResolveRequest, AGENT_ERROR_CATALOG } from '../server/contracts/agentContract.mjs';

test('validateAgentProposeRequest accepts a well-formed amount', () => {
  assert.deepEqual(validateAgentProposeRequest({ amount: 220 }), { ok: true, amount: 220 });
});

test('validateAgentProposeRequest accepts the exact boundary values 0 and 100000', () => {
  assert.deepEqual(validateAgentProposeRequest({ amount: 0 }), { ok: true, amount: 0 });
  assert.deepEqual(validateAgentProposeRequest({ amount: 100000 }), { ok: true, amount: 100000 });
});

const invalidAmountCases = [
  ['undefined', undefined],
  ["'not-a-number'", 'not-a-number'],
  ['NaN', NaN],
  ['Infinity', Infinity],
  ['-1', -1],
  ['-0.01', -0.01],
  ['100001', 100001],
  ['{}', {}],
  ["['a','b']", ['a', 'b']],
];
for (const [label, amount] of invalidAmountCases) {
  test(`validateAgentProposeRequest rejects an invalid amount (${label}) as AGENT_INVALID_AMOUNT`, () => {
    const result = validateAgentProposeRequest({ amount });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, AGENT_ERROR_CATALOG.INVALID_AMOUNT.code);
    assert.equal(result.error.status, 400);
  });
}

test('validateAgentProposeRequest rejects a non-object body', () => {
  for (const body of [null, undefined, 42, 'amount:220']) {
    const result = validateAgentProposeRequest(body);
    assert.equal(result.ok, false);
  }
});

test('validateAgentProposeRequest coerces a numeric string amount, matching the pre-existing Number() coercion', () => {
  assert.deepEqual(validateAgentProposeRequest({ amount: '220' }), { ok: true, amount: 220 });
});

test('validateAgentProposeRequest coerces an explicit null amount to 0 (Number(null) === 0), matching the pre-existing Number() coercion', () => {
  assert.deepEqual(validateAgentProposeRequest({ amount: null }), { ok: true, amount: 0 });
});

test('parseAgentResolveRequest normalizes a well-formed body', () => {
  assert.deepEqual(parseAgentResolveRequest({ decisionId: 'DEC-1', role: 'approver', allow: true }), {
    decisionId: 'DEC-1',
    role: 'approver',
    allow: true,
  });
});

test('parseAgentResolveRequest defaults missing fields rather than throwing', () => {
  assert.deepEqual(parseAgentResolveRequest({}), { decisionId: '', role: '', allow: false });
  assert.deepEqual(parseAgentResolveRequest(null), { decisionId: '', role: '', allow: false });
  assert.deepEqual(parseAgentResolveRequest(undefined), { decisionId: '', role: '', allow: false });
});

test('parseAgentResolveRequest never treats a truthy non-boolean allow value as true', () => {
  assert.equal(parseAgentResolveRequest({ allow: 'true' }).allow, false);
  assert.equal(parseAgentResolveRequest({ allow: 1 }).allow, false);
});
