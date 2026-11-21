import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMockAgentProposal,
  evaluateMockAgentResolution,
  AGENT_PROPOSAL_EFFECT,
  AGENT_RESOLUTION_REJECTION,
  AGENT_RESOLUTION_EFFECT,
  AGENT_AUTONOMY_LIMITS,
} from '../server/domain/agentAuthorization.mjs';

test('amount exactly CAD 0 allows autonomously', () => {
  assert.equal(evaluateMockAgentProposal({ amount: 0 }).effect, AGENT_PROPOSAL_EFFECT.ALLOW);
});

test('amount exactly CAD 100 (the autonomy ceiling) still allows autonomously', () => {
  assert.equal(evaluateMockAgentProposal({ amount: AGENT_AUTONOMY_LIMITS.AUTONOMOUS_CEILING }).effect, AGENT_PROPOSAL_EFFECT.ALLOW);
});

test('amount just above CAD 100 requires human approval', () => {
  assert.equal(evaluateMockAgentProposal({ amount: 100.01 }).effect, AGENT_PROPOSAL_EFFECT.REQUIRE_APPROVAL);
});

test('amount exactly CAD 500 (the hard cap) still requires approval, not denial', () => {
  assert.equal(evaluateMockAgentProposal({ amount: AGENT_AUTONOMY_LIMITS.HARD_CAP }).effect, AGENT_PROPOSAL_EFFECT.REQUIRE_APPROVAL);
});

test('amount above CAD 500 is denied outright', () => {
  assert.equal(evaluateMockAgentProposal({ amount: 500.01 }).effect, AGENT_PROPOSAL_EFFECT.DENY);
  assert.equal(evaluateMockAgentProposal({ amount: 750 }).effect, AGENT_PROPOSAL_EFFECT.DENY);
});

test('a denial above the hard cap cannot be overridden by any other fact (precedence)', () => {
  const result = evaluateMockAgentProposal({ amount: 100000 });
  assert.equal(result.effect, AGENT_PROPOSAL_EFFECT.DENY);
});

const invalidAmountCases = [
  ['undefined', undefined],
  ['null', null],
  ['NaN', NaN],
  ['Infinity', Infinity],
  ['-1', -1],
  ['-0.01', -0.01],
  ["'not-a-number'", 'not-a-number'],
  ['{}', {}],
  ['[]', []],
];
for (const [label, amount] of invalidAmountCases) {
  test(`invalid/missing amount fact (${label}) fails closed to DENY, never ALLOW or REQUIRE_APPROVAL`, () => {
    const result = evaluateMockAgentProposal({ amount });
    assert.equal(result.effect, AGENT_PROPOSAL_EFFECT.DENY);
  });
}

test('missing facts object entirely fails closed to DENY rather than throwing', () => {
  assert.doesNotThrow(() => evaluateMockAgentProposal(undefined));
  assert.equal(evaluateMockAgentProposal(undefined).effect, AGENT_PROPOSAL_EFFECT.DENY);
});

test('evaluateMockAgentProposal is deterministic', () => {
  const a = evaluateMockAgentProposal({ amount: 220 });
  const b = evaluateMockAgentProposal({ amount: 220 });
  assert.deepEqual(a, b);
});

const APPROVED_FACTS = { pendingDecisionId: 'DEC-1', submittedDecisionId: 'DEC-1', role: 'approver', allow: true };

test('no pending action is rejected regardless of role/allow', () => {
  const result = evaluateMockAgentResolution({ ...APPROVED_FACTS, pendingDecisionId: null });
  assert.deepEqual(result, { ok: false, rejection: AGENT_RESOLUTION_REJECTION.NO_PENDING_ACTION });
});

test('a mismatched (stale or replayed) decision id is rejected even with a valid approver role and allow=true', () => {
  const result = evaluateMockAgentResolution({ ...APPROVED_FACTS, submittedDecisionId: 'DEC-OTHER' });
  assert.deepEqual(result, { ok: false, rejection: AGENT_RESOLUTION_REJECTION.STALE_DECISION });
});

test('decision precedence: a stale id is rejected as stale even when the role is also invalid', () => {
  const result = evaluateMockAgentResolution({ pendingDecisionId: 'DEC-1', submittedDecisionId: 'DEC-WRONG', role: 'owner', allow: true });
  assert.equal(result.rejection, AGENT_RESOLUTION_REJECTION.STALE_DECISION);
});

test('a non-approver role is rejected even with a matching decision id', () => {
  const result = evaluateMockAgentResolution({ ...APPROVED_FACTS, role: 'owner' });
  assert.deepEqual(result, { ok: false, rejection: AGENT_RESOLUTION_REJECTION.UNAUTHORIZED_ROLE });
});

test('a missing role is rejected as unauthorized, never defaulted to approver', () => {
  const result = evaluateMockAgentResolution({ ...APPROVED_FACTS, role: undefined });
  assert.deepEqual(result, { ok: false, rejection: AGENT_RESOLUTION_REJECTION.UNAUTHORIZED_ROLE });
});

test('matching decision id and approver role with allow=true resolves to APPROVED', () => {
  const result = evaluateMockAgentResolution(APPROVED_FACTS);
  assert.deepEqual(result, { ok: true, effect: AGENT_RESOLUTION_EFFECT.APPROVED });
});

test('matching decision id and approver role with allow=false resolves to DENIED', () => {
  const result = evaluateMockAgentResolution({ ...APPROVED_FACTS, allow: false });
  assert.deepEqual(result, { ok: true, effect: AGENT_RESOLUTION_EFFECT.DENIED });
});

test('a non-boolean-true allow value (e.g. a truthy string) never fabricates an approval', () => {
  const result = evaluateMockAgentResolution({ ...APPROVED_FACTS, allow: 'true' });
  assert.deepEqual(result, { ok: true, effect: AGENT_RESOLUTION_EFFECT.DENIED });
});

test('evaluateMockAgentResolution never calls, names or models a real payment/refund/transaction tool', () => {
  const source = evaluateMockAgentResolution.toString() + evaluateMockAgentProposal.toString();
  assert.doesNotMatch(source, /fetch|http\.|axios|stripe|paypal|charge|transfer\(/i);
});

test('golden domain-isolation test: both agent domain functions run correctly with no cloud credentials, no network, no server, no database', async () => {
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
    throw new Error('Agent authorization domain must never attempt a network call');
  };

  try {
    const fresh = await import(`../server/domain/agentAuthorization.mjs?golden=${Date.now()}`);

    const allow = fresh.evaluateMockAgentProposal({ amount: 50 });
    assert.equal(allow.effect, 'ALLOW');

    const review = fresh.evaluateMockAgentProposal({ amount: 220 });
    assert.equal(review.effect, 'REQUIRE_APPROVAL');

    const deny = fresh.evaluateMockAgentProposal({ amount: 750 });
    assert.equal(deny.effect, 'DENY');

    const approved = fresh.evaluateMockAgentResolution({
      pendingDecisionId: 'DEC-GOLDEN',
      submittedDecisionId: 'DEC-GOLDEN',
      role: 'approver',
      allow: true,
    });
    assert.deepEqual(approved, { ok: true, effect: 'APPROVED' });

    assert.equal(networkAttempted, false, 'no network call should have been attempted');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(removed)) process.env[key] = value;
  }
});
