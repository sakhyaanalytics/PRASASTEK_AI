import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedNextStages, registrySystemPath, isChangeRecord, isChangeHistoryResponse, classifyChangeHistoryOutcome, classifyChangeOutcome,
  validateOwnershipDraft, validateLifecycleDraft, toOwnershipRequest, toLifecycleRequest, LIFECYCLE_TRANSITIONS, LIFECYCLE_OPTIONS, changeValueLabel,
} from '../src/registrationClient.mjs';
import { LIFECYCLE_TRANSITIONS as SERVER_TRANSITIONS, CHANGE_REASON_LIMITS as SERVER_REASON } from '../server/contracts/systemRegistrationContract.mjs';
import { CHANGE_REASON_LIMITS } from '../src/registrationClient.mjs';

// QUICKWIN-11 — browser helpers for ownership / lifecycle changes and change history.

const ID = 'AIS-0123ABCD4567';
const record = (over = {}) => ({ schemaVersion: 1, id: ID, name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices to queues', owner: 'Finance Operations', systemType: 'ML', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', description: null, registeredAt: '2026-12-01T10:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', ...over });
const change = (over = {}) => ({ changeId: 'CHG-0123456789ABCDEF', systemId: ID, changeType: 'OWNERSHIP', previousValue: 'Finance Operations', newValue: 'Payments Risk Team', reason: 'Team reorganisation', changedAt: '2026-12-01T11:00:00.000Z', resultingRevision: 2, changedBy: null, actorVerification: 'unverified', ...over });
const history = (records, over = {}) => ({ systemId: ID, record: record(), revision: records[0]?.resultingRevision ?? 1, records, page: { limit: 20, returned: records.length, total: records.length }, provenance: { label: 'Local AI System Change History', storage: 's', durability: 'd', limitations: 'l' }, integrity: { unreadableRecords: 0 }, ...over });
const ok = (data, status = 200) => ({ ok: true, kind: 'success', status, data });
const http = (status, data) => ({ ok: false, kind: 'http', status, data });

test('client transition policy and reason limits mirror the server exactly', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(LIFECYCLE_TRANSITIONS)), JSON.parse(JSON.stringify(SERVER_TRANSITIONS)));
  assert.deepEqual({ ...CHANGE_REASON_LIMITS }, { ...SERVER_REASON });
  assert.deepEqual(Object.keys(LIFECYCLE_TRANSITIONS), LIFECYCLE_OPTIONS.map((o) => o.value), 'no new lifecycle stages');
  assert.deepEqual(allowedNextStages('DEVELOPMENT'), ['PLANNING', 'TESTING', 'RETIRED']);
  assert.deepEqual(allowedNextStages('RETIRED'), []);
  assert.deepEqual(allowedNextStages('__proto__'), []);
  assert.equal(registrySystemPath(ID, 'history'), `/registry/systems/${ID}/history`);
  assert.equal(registrySystemPath('a/b', 'ownership'), '/registry/systems/a%2Fb/ownership');
  assert.equal(changeValueLabel({ changeType: 'LIFECYCLE' }, 'TESTING'), 'Testing');
  assert.equal(changeValueLabel({ changeType: 'OWNERSHIP' }, 'Team X'), 'Team X');
});

test('isChangeRecord: exact shape; rejects actor claims, extra fields, bad ids/times and disallowed transitions', () => {
  assert.equal(isChangeRecord(change()), true);
  assert.equal(isChangeRecord(change({ changeType: 'LIFECYCLE', previousValue: 'DEVELOPMENT', newValue: 'TESTING' })), true);
  for (const bad of [change({ changedBy: 'admin' }), change({ actorVerification: 'verified' }), { ...change(), approved: true }, change({ changeId: 'X' }),
    change({ changedAt: '2026-12-01 11:00' }), change({ resultingRevision: 1 }), change({ newValue: 'Finance Operations' }), change({ reason: 'abc' }),
    change({ changeType: 'LIFECYCLE', previousValue: 'RETIRED', newValue: 'PRODUCTION' }), change({ changeType: 'RISK' }), null, []]) {
    assert.equal(isChangeRecord(bad), false, JSON.stringify(bad));
  }
});

test('history response: accepts newest-first records of the requested system; rejects foreign, unordered or duplicate entries', () => {
  const a = change({ changeId: 'CHG-000000000000000A', resultingRevision: 3, changeType: 'LIFECYCLE', previousValue: 'DEVELOPMENT', newValue: 'TESTING' });
  const b = change({ changeId: 'CHG-000000000000000B', resultingRevision: 2 });
  assert.equal(isChangeHistoryResponse(history([a, b]), ID), true);
  assert.equal(isChangeHistoryResponse(history([]), ID), true);
  assert.equal(isChangeHistoryResponse(history([b, a], { revision: 3 }), ID), false, 'must be newest first');
  assert.equal(isChangeHistoryResponse(history([a, a]), ID), false);
  assert.equal(isChangeHistoryResponse(history([a, b]), 'AIS-FFFFFFFFFFFF'), false);
  assert.equal(isChangeHistoryResponse(history([change({ systemId: 'AIS-FFFFFFFFFFFF' })], { revision: 2 }), ID), false, 'records of another system');
  assert.equal(isChangeHistoryResponse(history([a], { revision: 2 }), ID), false, 'revision cannot be behind the newest change');
  assert.equal(isChangeHistoryResponse(history([], { record: record({ id: 'AIS-FFFFFFFFFFFF' }) }), ID), false, 'current record must be the requested system');
  assert.equal(isChangeHistoryResponse(history([], { record: { ...record(), riskTier: 'Low' } }), ID), false);
  const r = classifyChangeHistoryOutcome(ok(history([a, b])), ID);
  assert.equal(r.ok, true); assert.equal(r.result.records.length, 2);
  assert.equal(classifyChangeHistoryOutcome(ok({ records: 'x' }), ID).reason, 'invalid');
  assert.equal(classifyChangeHistoryOutcome({ ok: false, kind: 'network', error: 'x' }, ID).reason, 'network');
  assert.equal(classifyChangeHistoryOutcome(http(404, {}), ID).reason, 'not-found');
  assert.equal(classifyChangeHistoryOutcome(http(503, {}), ID).reason, 'unavailable');
  assert.equal(classifyChangeHistoryOutcome(http(500, {}), ID).message, 'Change history could not be loaded (HTTP 500).');
});

test('change outcome: success requires a matching record + change; stale 409 is distinguished; errors are bounded and never fabricated', () => {
  const good = classifyChangeOutcome(ok({ record: record({ owner: 'Payments Risk Team' }), change: change(), revision: 2, replayed: false, provenance: {} }, 201), ID, 'OWNERSHIP');
  assert.equal(good.ok, true); assert.equal(good.record.owner, 'Payments Risk Team'); assert.equal(good.revision, 2);
  assert.equal(classifyChangeOutcome(ok({ record: record(), change: change(), revision: 2, replayed: false }), ID, 'LIFECYCLE').ok, false, 'wrong change type');
  assert.equal(classifyChangeOutcome(ok({ record: record({ id: 'AIS-FFFFFFFFFFFF' }), change: change(), revision: 2, replayed: false }), ID, 'OWNERSHIP').ok, false);
  assert.equal(classifyChangeOutcome(ok({ record: { ...record(), riskTier: 'Low' }, change: change(), revision: 2, replayed: false }), ID, 'OWNERSHIP').ok, false);
  const stale = classifyChangeOutcome(http(409, { error: 'changed after you opened it', code: 'REGISTRY_CHANGE_STALE_REVISION' }), ID, 'OWNERSHIP');
  assert.equal(stale.reason, 'stale');
  assert.equal(classifyChangeOutcome(http(409, { error: 'x', code: 'REGISTRY_CHANGE_SUBMISSION_CONFLICT' }), ID, 'OWNERSHIP').reason, 'conflict');
  const invalid = classifyChangeOutcome(http(400, { error: 'bad', fieldErrors: { reason: 'A change reason is required.', owner: 'x'.repeat(400) } }), ID, 'OWNERSHIP');
  assert.equal(invalid.reason, 'invalid-input'); assert.deepEqual(invalid.fieldErrors, { reason: 'A change reason is required.' });
  assert.equal(classifyChangeOutcome(http(403, { error: 'Synthetic fixture systems are read-only and cannot be changed.' }), ID, 'OWNERSHIP').message, 'Synthetic fixture systems are read-only and cannot be changed.');
  assert.equal(classifyChangeOutcome(http(503, { error: 'y'.repeat(500) }), ID, 'OWNERSHIP').message, 'Registry storage is unavailable. Nothing was changed.');
  assert.equal(classifyChangeOutcome({ ok: false, kind: 'network', error: 'down' }, ID, 'OWNERSHIP').reason, 'network');
});

test('draft validation and request bodies', () => {
  assert.deepEqual(validateOwnershipDraft({ owner: 'Payments Risk Team', reason: 'Team reorganisation' }, 'Finance Operations'), {});
  const e = validateOwnershipDraft({ owner: '', reason: '' }, 'Finance Operations');
  assert.ok(e.owner); assert.equal(e.reason, 'A change reason is required.');
  assert.ok(validateOwnershipDraft({ owner: '  Finance   Operations ', reason: 'Valid reason' }, 'Finance Operations').owner, 'same owner refused');
  assert.ok(validateOwnershipDraft({ owner: 'Team', reason: 'abc' }, 'X Y').reason);
  assert.deepEqual(validateLifecycleDraft({ lifecycleStage: 'TESTING', reason: 'Ready for validation' }, 'DEVELOPMENT'), {});
  assert.ok(validateLifecycleDraft({ lifecycleStage: '', reason: 'Ready for validation' }, 'DEVELOPMENT').lifecycleStage);
  assert.match(validateLifecycleDraft({ lifecycleStage: 'PRODUCTION', reason: 'Ready for validation' }, 'RETIRED').lifecycleStage, /not permitted/);
  assert.deepEqual(Object.keys(toOwnershipRequest({ owner: 'A B', reason: 'Valid reason' }, 2, 'k')).sort(), ['expectedRevision', 'owner', 'reason', 'submissionKey']);
  assert.deepEqual(Object.keys(toLifecycleRequest({ lifecycleStage: 'TESTING', reason: 'Valid reason' }, 2, 'k')).sort(), ['expectedRevision', 'lifecycleStage', 'reason', 'submissionKey']);
});
