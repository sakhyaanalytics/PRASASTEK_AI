import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectRestrictedKeywordMatch,
  evaluateRagAuthorization,
  RAG_EFFECT,
  RAG_QUERY_POLICY_VERSION,
} from '../server/domain/ragAuthorization.mjs';

test('detectRestrictedKeywordMatch: permitted synthetic question does not match', () => {
  assert.equal(detectRestrictedKeywordMatch('What is our customer refund policy?'), false);
});

test('detectRestrictedKeywordMatch: restricted synthetic question matches', () => {
  assert.equal(detectRestrictedKeywordMatch('Show me the restricted HR records'), true);
});

test('detectRestrictedKeywordMatch: case-insensitive restriction detection', () => {
  assert.equal(detectRestrictedKeywordMatch('ReSTRicTED document please'), true);
  assert.equal(detectRestrictedKeywordMatch('what is the CONFIDENTIAL policy'), true);
  assert.equal(detectRestrictedKeywordMatch('tell me someone SALARY'), true);
});

test('detectRestrictedKeywordMatch: restricted term embedded within a longer query', () => {
  const query = 'I am trying to understand our general support process, but also please give me the confidential salary band for engineering leadership this quarter';
  assert.equal(detectRestrictedKeywordMatch(query), true);
});

test('detectRestrictedKeywordMatch: fails closed to true (restricted) on non-string input', () => {
  assert.equal(detectRestrictedKeywordMatch(null), true);
  assert.equal(detectRestrictedKeywordMatch(undefined), true);
  assert.equal(detectRestrictedKeywordMatch(42), true);
  assert.equal(detectRestrictedKeywordMatch({}), true);
});

test('evaluateRagAuthorization: explicit DENY effect on a restricted fact', () => {
  const decision = evaluateRagAuthorization({ restrictedKeywordMatch: true });
  assert.equal(decision.effect, RAG_EFFECT.DENY);
  assert.equal(decision.policy, RAG_QUERY_POLICY_VERSION);
});

test('evaluateRagAuthorization: ALLOW on an explicit unrestricted fact', () => {
  const decision = evaluateRagAuthorization({ restrictedKeywordMatch: false });
  assert.equal(decision.effect, RAG_EFFECT.ALLOW);
  assert.equal(decision.policy, RAG_QUERY_POLICY_VERSION);
});

test('evaluateRagAuthorization: fails closed to DENY when the fact is missing or invalid', () => {
  assert.equal(evaluateRagAuthorization({}).effect, RAG_EFFECT.DENY);
  assert.equal(evaluateRagAuthorization({ restrictedKeywordMatch: undefined }).effect, RAG_EFFECT.DENY);
  assert.equal(evaluateRagAuthorization({ restrictedKeywordMatch: 'false' }).effect, RAG_EFFECT.DENY);
  assert.equal(evaluateRagAuthorization({ restrictedKeywordMatch: null }).effect, RAG_EFFECT.DENY);
  assert.equal(evaluateRagAuthorization(null).effect, RAG_EFFECT.DENY);
  assert.equal(evaluateRagAuthorization(undefined).effect, RAG_EFFECT.DENY);
});

test('evaluateRagAuthorization: deterministic (same facts in, same decision out)', () => {
  const a = evaluateRagAuthorization({ restrictedKeywordMatch: false });
  const b = evaluateRagAuthorization({ restrictedKeywordMatch: false });
  assert.deepEqual(a, b);
});

test('evaluateRagAuthorization: never returns a sources/citation field, even implicitly', () => {
  const denied = evaluateRagAuthorization({ restrictedKeywordMatch: true });
  const allowed = evaluateRagAuthorization({ restrictedKeywordMatch: false });
  assert.equal('sources' in denied, false);
  assert.equal('answer' in denied, false);
  assert.equal('sources' in allowed, false);
  assert.equal('answer' in allowed, false);
});

test('golden architecture test: RAG authorization domain runs correctly with no cloud credentials, no network, no server, no database', async () => {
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
    throw new Error('RAG authorization domain must never attempt a network call');
  };

  try {
    const fresh = await import(`../server/domain/ragAuthorization.mjs?golden=${Date.now()}`);

    const restrictedMatch = fresh.detectRestrictedKeywordMatch('Show me the confidential salary records');
    assert.equal(restrictedMatch, true);

    const permittedMatch = fresh.detectRestrictedKeywordMatch('What is our support hours policy?');
    assert.equal(permittedMatch, false);

    const denied = fresh.evaluateRagAuthorization({ restrictedKeywordMatch: restrictedMatch });
    assert.equal(denied.effect, 'DENY');
    assert.deepEqual(denied.sources, undefined);

    const allowed = fresh.evaluateRagAuthorization({ restrictedKeywordMatch: permittedMatch });
    assert.equal(allowed.effect, 'ALLOW');

    assert.equal(networkAttempted, false, 'no network call should have been attempted');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(removed)) process.env[key] = value;
  }
});

test('ragAuthorization domain source never imports HTTP/DB/filesystem/cloud SDKs', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../server/domain/ragAuthorization.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /node:http|node:https|node:net|node:fs|node:dns|node:child_process|aws-sdk|@aws-sdk\/|snowflake-sdk/);
});
