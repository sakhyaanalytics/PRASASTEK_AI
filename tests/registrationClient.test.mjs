import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRegisterOutcome, classifyRegistryListOutcome, isRegisteredSystem, isRegistryListResponse, validateRegistrationDraft,
  toRegistrationRequest, matchesRegisteredSearch, systemTypeLabel, lifecycleLabel, SYSTEM_TYPE_OPTIONS, LIFECYCLE_OPTIONS, FIELD_LIMITS,
} from '../src/registrationClient.mjs';
import { AI_SYSTEM_TYPES, LIFECYCLE_STAGES, FIELD_LIMITS as SERVER_LIMITS } from '../server/contracts/systemRegistrationContract.mjs';

// QUICKWIN-10 — browser-side registration helpers: exact-shape acceptance, outcome classification
// (no fabricated success), client pre-validation and search.

const record = (over = {}) => ({ schemaVersion: 1, id: 'AIS-0123ABCD4567', name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices to queues', owner: 'Finance Operations', systemType: 'ML', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', description: null, registeredAt: '2026-12-01T10:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', ...over });
const list = (records) => ({ records, total: records.length, capacity: 500, provenance: { label: 'Local AI System Registration', storage: 'local-sqlite-database', source: 'local-registration', durability: 'd', limitations: 'l' }, integrity: { unreadableRecords: 0 } });
const ok = (data, status = 200) => ({ ok: true, kind: 'success', status, data });
const http = (status, data) => ({ ok: false, kind: 'http', status, data });
const draft = (over = {}) => ({ name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices to queues', owner: 'Finance Ops', systemType: 'ML', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', description: '', ...over });

test('client enums and field limits match the server contract exactly', () => {
  assert.deepEqual(SYSTEM_TYPE_OPTIONS.map((o) => o.value), [...AI_SYSTEM_TYPES]);
  assert.deepEqual(LIFECYCLE_OPTIONS.map((o) => o.value), [...LIFECYCLE_STAGES]);
  assert.deepEqual(JSON.parse(JSON.stringify(FIELD_LIMITS)), JSON.parse(JSON.stringify(SERVER_LIMITS)));
  assert.deepEqual(SYSTEM_TYPE_OPTIONS.map((o) => o.label), ['ML', 'Generative AI / LLM', 'RAG', 'Agentic AI', 'Other']);
  assert.equal(systemTypeLabel('AGENTIC_AI'), 'Agentic AI'); assert.equal(lifecycleLabel('RETIRED'), 'Retired');
});

test('only exact server-shaped records are accepted (no risk/approval keys, no actor, AIS id)', () => {
  assert.equal(isRegisteredSystem(record()), true);
  assert.equal(isRegisteredSystem(record({ description: 'text' })), true);
  for (const bad of [record({ id: 'AI-001' }), record({ registeredBy: 'user@example' }), record({ actorVerification: 'verified' }), record({ systemType: 'LLM' }), record({ registeredAt: 'yesterday' }), { ...record(), risk: 'Low' }, record({ name: '' }), null, []]) {
    assert.equal(isRegisteredSystem(bad), false, JSON.stringify(bad));
  }
  assert.equal(isRegistryListResponse(list([record()])), true);
  assert.equal(isRegistryListResponse({ ...list([record()]), total: 2 }), false);
  assert.equal(isRegistryListResponse(list([record(), record()])), false, 'duplicate ids rejected');
});

test('list outcome: valid => records; malformed/network/403/503/other => explicit failure, never partial data', () => {
  const good = classifyRegistryListOutcome(ok(list([record()])));
  assert.equal(good.ok, true); assert.equal(good.result.records.length, 1);
  const partial = classifyRegistryListOutcome(ok(list([record(), { ...record({ id: 'AIS-FFFFFFFFFFFF' }), risk: 'High' }])));
  assert.equal(partial.ok, false); assert.equal(partial.reason, 'invalid');
  assert.equal(classifyRegistryListOutcome({ ok: false, kind: 'network', error: 'x' }).reason, 'network');
  assert.equal(classifyRegistryListOutcome(http(403, { error: 'AI system registration is restricted to local loopback clients in this demonstration build.' })).reason, 'forbidden');
  assert.equal(classifyRegistryListOutcome(http(503, {})).reason, 'unavailable');
  assert.match(classifyRegistryListOutcome(http(500, {})).message, /HTTP 500/);
});

test('register outcome: success only with a valid record; 400/409 carry field errors; failures never claim a save', () => {
  const s = classifyRegisterOutcome(ok({ record: record(), replayed: false }, 201));
  assert.deepEqual(s, { ok: true, record: record(), replayed: false });
  assert.equal(classifyRegisterOutcome(ok({ record: { ...record(), status: 'Approved' }, replayed: false })).ok, false);
  const v = classifyRegisterOutcome(http(400, { error: 'The registration has invalid or missing fields.', fieldErrors: { name: 'AI system name is required.', bogus: 5 } }));
  assert.equal(v.reason, 'invalid-input'); assert.deepEqual(v.fieldErrors, { name: 'AI system name is required.' });
  const c = classifyRegisterOutcome(http(409, { error: 'An AI system with this name is already registered.', fieldErrors: { name: 'An AI system with this name is already registered.' } }));
  assert.equal(c.reason, 'conflict'); assert.ok(c.fieldErrors.name);
  const u = classifyRegisterOutcome(http(503, { error: 'The AI system could not be durably saved. Nothing was registered.' }));
  assert.equal(u.reason, 'unavailable'); assert.match(u.message, /Nothing was registered/);
  assert.match(classifyRegisterOutcome({ ok: false, kind: 'network', error: 'down' }).message, /Nothing was confirmed as saved/);
  assert.equal(classifyRegisterOutcome(http(500, { error: 'x'.repeat(400) })).message.includes('xxxx'), false, 'oversized server text is not echoed');
});

test('client pre-validation mirrors server rules and reports each missing field', () => {
  assert.deepEqual(validateRegistrationDraft(draft()), {});
  const e = validateRegistrationDraft(draft({ name: '  ', purpose: 'short', owner: '', systemType: '', domain: '', lifecycleStage: 'LIVE' }));
  assert.deepEqual(Object.keys(e).sort(), ['domain', 'lifecycleStage', 'name', 'owner', 'purpose', 'systemType']);
  assert.match(e.purpose, /at least 10/);
  assert.match(validateRegistrationDraft(draft({ systemType: 'LLM' })).systemType, /listed AI system type/);
  assert.match(validateRegistrationDraft(draft({ description: 'd'.repeat(1001) })).description, /at most 1000/);
});

test('request body: never contains an id, risk or status; description omitted when blank; carries the submission key', () => {
  const body = toRegistrationRequest(draft(), '11111111-2222-4333-8444-555555555555');
  assert.deepEqual(Object.keys(body).sort(), ['domain', 'lifecycleStage', 'name', 'owner', 'purpose', 'submissionKey', 'systemType']);
  assert.equal(toRegistrationRequest(draft({ description: 'Notes' }), 'k').description, 'Notes');
});

test('search matches name, owner, id, domain, type and lifecycle labels (case-insensitive)', () => {
  const r = record();
  for (const q of ['invoice', 'FINANCE OP', 'ais-0123', 'finance', 'ml', 'development', '']) assert.equal(matchesRegisteredSearch(r, q), true, q);
  assert.equal(matchesRegisteredSearch(r, 'claims'), false);
});
