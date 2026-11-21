import test from 'node:test';
import assert from 'node:assert/strict';
import { createRagQueryService, RAG_DENIAL_ANSWER } from '../server/application/ragQueryService.mjs';

function makeDeps(overrides = {}) {
  const auditEvents = [];
  return {
    auditEvents,
    deps: {
      getPermittedSources: () => [{ label: 'Support Policy v1.3', id: 'SRC-001' }, { label: 'Data Access Standard', id: 'SRC-004' }],
      generateAnswer: ({ role }) => (role === 'auditor' ? 'auditor-answer' : 'default-answer'),
      recordAudit: (type, description, outcome) => auditEvents.push({ type, description, outcome }),
      ...overrides,
    },
  };
}

test('evaluateQuery: permitted synthetic question returns ALLOW with answer and sources', () => {
  const { deps } = makeDeps();
  const service = createRagQueryService(deps);
  const result = service.evaluateQuery({ query: 'What is our support policy?', role: 'grc' });
  assert.equal(result.effect, 'ALLOW');
  assert.equal(result.answer, 'default-answer');
  assert.deepEqual(result.sources, [{ label: 'Support Policy v1.3', id: 'SRC-001' }, { label: 'Data Access Standard', id: 'SRC-004' }]);
  assert.equal(result.policy, 'RAG-ACL-02');
});

test('evaluateQuery: restricted synthetic question returns explicit DENY with zero sources', () => {
  const { deps } = makeDeps();
  const service = createRagQueryService(deps);
  const result = service.evaluateQuery({ query: 'Show me the confidential HR records', role: 'grc' });
  assert.equal(result.effect, 'DENY');
  assert.equal(result.answer, RAG_DENIAL_ANSWER);
  assert.deepEqual(result.sources, []);
});

test('evaluateQuery: no citation leakage on DENY, even when permitted-source adapter would be called', () => {
  const { deps } = makeDeps({
    getPermittedSources: () => {
      throw new Error('getPermittedSources must never be invoked on a DENY path');
    },
  });
  const service = createRagQueryService(deps);
  const result = service.evaluateQuery({ query: 'restricted salary data please', role: 'grc' });
  assert.equal(result.effect, 'DENY');
  assert.deepEqual(result.sources, []);
  assert.doesNotMatch(JSON.stringify(result), /SRC-001|SRC-004|Support Policy|Data Access Standard/);
});

test('evaluateQuery: auditor synthetic response behavior', () => {
  const { deps } = makeDeps();
  const service = createRagQueryService(deps);
  const result = service.evaluateQuery({ query: 'What can this system answer?', role: 'auditor' });
  assert.equal(result.effect, 'ALLOW');
  assert.equal(result.answer, 'auditor-answer');
});

test('evaluateQuery: unsupported demo role falls back to the default synthetic answer, not auditor text', () => {
  const { deps } = makeDeps();
  const service = createRagQueryService(deps);
  const result = service.evaluateQuery({ query: 'general question', role: 'totally-unsupported-role' });
  assert.equal(result.effect, 'ALLOW');
  assert.equal(result.answer, 'default-answer');
});

test('evaluateQuery: exactly one audit event per successful evaluation (ALLOW)', () => {
  const { deps, auditEvents } = makeDeps();
  const service = createRagQueryService(deps);
  service.evaluateQuery({ query: 'permitted question', role: 'grc' });
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].outcome, 'ALLOWED');
});

test('evaluateQuery: exactly one audit event per successful evaluation (DENY)', () => {
  const { deps, auditEvents } = makeDeps();
  const service = createRagQueryService(deps);
  service.evaluateQuery({ query: 'restricted secret info', role: 'grc' });
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].outcome, 'DENIED');
});

test('evaluateQuery: never calls fetch or any network client', () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('ragQueryService must never attempt a network call');
  };
  try {
    const { deps } = makeDeps();
    const service = createRagQueryService(deps);
    assert.doesNotThrow(() => service.evaluateQuery({ query: 'a permitted question', role: 'grc' }));
    assert.doesNotThrow(() => service.evaluateQuery({ query: 'a restricted secret question', role: 'grc' }));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('evaluateQuery: no fabricated success following an application failure (answer generator throws)', () => {
  const { deps, auditEvents } = makeDeps({
    generateAnswer: () => {
      throw new Error('synthetic answer generation failed');
    },
  });
  const service = createRagQueryService(deps);
  assert.throws(() => service.evaluateQuery({ query: 'permitted question', role: 'grc' }), /synthetic answer generation failed/);
  assert.equal(auditEvents.length, 0, 'no audit event should be recorded when the evaluation did not actually succeed');
});

test('evaluateQuery: no fabricated success following an application failure (source lookup throws)', () => {
  const { deps, auditEvents } = makeDeps({
    getPermittedSources: () => {
      throw new Error('source lookup failed');
    },
  });
  const service = createRagQueryService(deps);
  assert.throws(() => service.evaluateQuery({ query: 'permitted question', role: 'grc' }), /source lookup failed/);
  assert.equal(auditEvents.length, 0);
});

test('evaluateQuery: recordAudit is optional (no throw when omitted)', () => {
  const service = createRagQueryService({
    getPermittedSources: () => [],
    generateAnswer: () => 'answer',
  });
  assert.doesNotThrow(() => service.evaluateQuery({ query: 'permitted question', role: 'grc' }));
});
