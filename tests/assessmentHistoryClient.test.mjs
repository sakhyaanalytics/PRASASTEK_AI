import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  classifyHistoryOutcome, decisionLabel, IN_MEMORY_SOURCE_LABEL, isHistoryRecord, isHistoryResponse, PERSISTED_SOURCE_LABEL, withoutPersistedDuplicates,
} from '../src/assessmentHistoryClient.mjs';
import { isRiskEvaluationResponse } from '../src/riskClient.mjs';
import { buildAssessmentEvent, PROVENANCE } from '../server/contracts/assessmentHistoryContract.mjs';

// QUICKWIN-07 — the browser accepts persisted history only in the exact server contract shape.

const success = (data) => ({ ok: true, kind: 'success', status: 200, data });
function serverPage(decisions = ['REVIEW_REQUIRED', 'BLOCKED']) {
  // Records built by the server's own contract builder, with the sequence the store assigns, newest first.
  const records = decisions
    .map((decision, i) => ({ ...buildAssessmentEvent({ aiSystemId: i % 2 ? 'AI-003' : 'AI-002', decision, policyVersion: 'demo-v1' }, { generateUuid: randomUUID, now: () => new Date() }), sequence: i + 1 }))
    .reverse();
  return { records, page: { limit: 20, returned: records.length, total: records.length, nextBefore: null }, filter: { systemId: null }, provenance: PROVENANCE, integrity: { unreadableRecords: 0 } };
}

test('real server-built history pages pass client validation, newest first', () => {
  const body = serverPage();
  assert.equal(isHistoryResponse(body), true);
  assert.deepEqual(classifyHistoryOutcome(success(body)), { ok: true, result: body });
  assert.ok(body.records[0].sequence > body.records[1].sequence);
  assert.equal(isHistoryResponse(serverPage([])), true, 'an empty history is valid');
});

test('malformed records are rejected and the whole response is refused (never partially shown)', () => {
  const body = serverPage();
  const rec = body.records[0];
  const bad = [
    { ...rec, extra: 'x' },
    { ...rec, actorSubject: 'alice@example.com' },
    { ...rec, actorVerification: 'verified' },
    { ...rec, eventId: 'EVT-1' },
    { ...rec, aiSystemId: '<img src=x onerror=alert(1)>' },
    { ...rec, decision: 'APPROVED' },
    { ...rec, recordedAt: '2026-11-28 10:00' },
    { ...rec, source: 'production' },
    { ...rec, sequence: 0 },
  ];
  for (const r of bad) {
    assert.equal(isHistoryRecord(r), false, JSON.stringify(r).slice(0, 80));
    const outcome = classifyHistoryOutcome(success({ ...body, records: [r, body.records[1]] }));
    assert.equal(outcome.ok, false);
    assert.equal(outcome.reason, 'invalid');
  }
  assert.equal(isHistoryResponse({ ...body, records: [...body.records].reverse() }), false, 'out-of-order pages are refused');
  assert.equal(isHistoryResponse({ ...body, page: { ...body.page, returned: 99 } }), false);
  assert.equal(isHistoryResponse({ ...body, provenance: undefined }), false);
  assert.equal(isHistoryResponse({ records: body.records }), false);
});

test('failures classify explicitly: local-only 403, unavailable 503/404, network, parse', () => {
  assert.equal(classifyHistoryOutcome({ ok: false, kind: 'http', status: 403 }).reason, 'forbidden');
  assert.equal(classifyHistoryOutcome({ ok: false, kind: 'http', status: 503 }).reason, 'unavailable');
  assert.equal(classifyHistoryOutcome({ ok: false, kind: 'http', status: 404 }).reason, 'unavailable');
  assert.equal(classifyHistoryOutcome({ ok: false, kind: 'http', status: 400 }).reason, 'rejected');
  assert.equal(classifyHistoryOutcome({ ok: false, kind: 'network', error: 'x' }).reason, 'network');
  assert.equal(classifyHistoryOutcome({ ok: false, kind: 'parse', error: 'x' }).reason, 'invalid');
  for (const o of [{ kind: 'http', status: 503 }, { kind: 'network' }]) assert.equal('result' in classifyHistoryOutcome({ ok: false, ...o }), false);
});

test('duplicate display prevention: only ledger entries linked by a shown eventId are removed', () => {
  const { records } = serverPage();
  const ledger = [
    { id: 'EVT-4101', type: 'RISK', assessmentEventId: records[0].eventId },
    { id: 'EVT-4102', type: 'RISK', assessmentEventId: 'gae_00000000-0000-4000-8000-000000000000' },
    { id: 'EVT-4103', type: 'RISK', description: `${records[1].aiSystemId} evaluated: ${records[1].decision}` },
    { id: 'EVT-4001', type: 'AUTHZ' },
  ];
  assert.deepEqual(withoutPersistedDuplicates(ledger, records).map((a) => a.id), ['EVT-4102', 'EVT-4103', 'EVT-4001']);
  assert.deepEqual(withoutPersistedDuplicates(ledger, []).map((a) => a.id), ['EVT-4101', 'EVT-4102', 'EVT-4103', 'EVT-4001'], 'nothing removed when history is unavailable');
});

test('persisted and in-memory provenance labels are distinct; decision labels are faithful', () => {
  assert.match(PERSISTED_SOURCE_LABEL, /Persistent Local Governance History/);
  assert.match(IN_MEMORY_SOURCE_LABEL, /In-memory/);
  assert.doesNotMatch(PERSISTED_SOURCE_LABEL + PROVENANCE.label, /certif|immutable|tamper-proof|audit trail/i);
  assert.equal(decisionLabel('BLOCKED'), 'Blocked');
  assert.equal(decisionLabel('REVIEW_REQUIRED'), 'Review required');
  assert.equal(decisionLabel('ELIGIBLE_FOR_APPROVAL'), 'Eligible for approval');
});

test('risk client accepts the additive assessmentEventId only when well-formed', () => {
  const base = { systemId: 'AI-002', legalGate: 'a', controlGate: 'b', authorizationGate: 'c', decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1' };
  assert.equal(isRiskEvaluationResponse(base), true, 'older responses without the field still pass');
  assert.equal(isRiskEvaluationResponse({ ...base, assessmentEventId: `gae_${randomUUID()}` }), true);
  assert.equal(isRiskEvaluationResponse({ ...base, assessmentEventId: '<b>x</b>' }), false);
  assert.equal(isRiskEvaluationResponse({ ...base, assessmentEventId: 42 }), false);
});
