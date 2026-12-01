import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import {
  LIFECYCLE_STAGES, LIFECYCLE_TRANSITIONS, isAllowedLifecycleTransition, isChangeRecord, validateOwnershipChangeRequest,
  validateLifecycleChangeRequest, validateChangeHistoryQuery, CHANGE_ERROR_CATALOG, HISTORY_LIMIT_MAX,
} from '../server/contracts/systemRegistrationContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-11 — ownership and lifecycle changes of locally registered systems: validation, the
// transition policy, atomic SQLite update + change-history row, optimistic concurrency, duplicate
// submission protection, write failure, restart persistence and migration of QUICKWIN-10 databases.

const reg = (over = {}) => ({ name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices to the right queue', owner: 'Finance Operations', systemType: 'ML', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', ...over });
const open = (file) => createSqliteSystemRegistryStore({ filePath: file, capacity: 500 });
const service = (store, now = () => new Date()) => createSystemRegistrationService({ store, reservedNames: ['Customer Support RAG'], fixtureIds: ['AI-001', 'AI-002', 'AI-003'], generateUuid: randomUUID, now });
const own = (owner, expectedRevision, over = {}) => ({ owner, reason: 'Team reorganisation', expectedRevision, submissionKey: randomUUID(), ...over });
const stage = (lifecycleStage, expectedRevision, over = {}) => ({ lifecycleStage, reason: 'Ready for validation', expectedRevision, submissionKey: randomUUID(), ...over });
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
function fresh(over) {
  const env = tempRegistryEnv();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  const svc = service(store);
  const created = svc.register(reg(over));
  assert.equal(created.ok, true);
  return { env, store, svc, id: created.record.id, record: created.record };
}
const rawCounts = (file) => { const db = new DatabaseSync(file); try { return { changes: db.prepare('SELECT COUNT(*) AS n FROM registered_ai_system_changes').get().n, row: { ...db.prepare('SELECT owner, lifecycle_stage, revision FROM registered_ai_systems').get() } }; } finally { db.close(); } };

test('ownership update: persists the normalized new owner, records previous/new/reason/UTC time/system id, increments revision', () => {
  const t0 = Date.now();
  const { store, svc, id, record } = fresh();
  const r = svc.change(id, 'OWNERSHIP', own('  Payments   Risk Team ', 1, { reason: '  Ownership moved after reorganisation  ' }));
  assert.equal(r.ok, true); assert.equal(r.status, 201); assert.equal(r.replayed, false); assert.equal(r.revision, 2);
  assert.deepEqual(r.record, { ...record, owner: 'Payments Risk Team' }, 'only owner changes; no risk/approval/evidence fields appear');
  const c = r.change;
  assert.ok(isChangeRecord(c));
  assert.match(c.changeId, /^CHG-[0-9A-F]{16}$/);
  assert.equal(c.systemId, id); assert.equal(c.changeType, 'OWNERSHIP');
  assert.equal(c.previousValue, 'Finance Operations'); assert.equal(c.newValue, 'Payments Risk Team');
  assert.equal(c.reason, 'Ownership moved after reorganisation');
  assert.match(c.changedAt, ISO); assert.ok(c.changedAt.endsWith('Z'));
  assert.ok(Date.parse(c.changedAt) >= t0 - 1000 && Date.parse(c.changedAt) <= Date.now() + 1000);
  assert.equal(c.changedBy, null); assert.equal(c.actorVerification, 'unverified'); assert.equal(c.resultingRevision, 2);
  assert.deepEqual(store.list().records, [r.record]);
  store.close();
});

test('required reason and invalid ownership input are rejected with field errors; nothing is written', () => {
  const { env, store, svc, id } = fresh();
  const cases = [
    [own('New Team', 1, { reason: undefined }), 'reason'], [own('New Team', 1, { reason: '   ' }), 'reason'], [own('New Team', 1, { reason: 'abc' }), 'reason'],
    [own('New Team', 1, { reason: 'x'.repeat(301) }), 'reason'], [own('New Team', 1, { reason: 42 }), 'reason'],
    [own('', 1), 'owner'], [own('A', 1), 'owner'], [own('x'.repeat(101), 1), 'owner'], [own(7, 1), 'owner'], [own('Bad\u0007Team', 1), 'owner'], [own('Bidi‮Team', 1), 'owner'],
    [own('New Team', 0), 'expectedRevision'], [own('New Team', '1'), 'expectedRevision'], [own('New Team', 1, { submissionKey: 'not-a-uuid' }), 'submissionKey'],
    [own('New Team', 1, { riskTier: 'Low' }), 'form'], [own('New Team', 1, { approved: true }), 'form'], [own('New Team', 1, { changedBy: 'admin' }), 'form'], [own('New Team', 1, { lifecycleStage: 'PRODUCTION' }), 'form'],
  ];
  for (const [b, field] of cases) {
    const r = svc.change(id, 'OWNERSHIP', b);
    assert.equal(r.ok, false, JSON.stringify(b)); assert.equal(r.error.status, 400); assert.ok(r.fieldErrors[field], `${field}: ${JSON.stringify(b)}`);
  }
  for (const b of [null, [], 'text']) assert.equal(svc.change(id, 'OWNERSHIP', b).error.status, 400);
  const same = svc.change(id, 'OWNERSHIP', own('Finance   Operations', 1));
  assert.equal(same.error, CHANGE_ERROR_CATALOG.NO_CHANGE);
  store.close();
  assert.deepEqual(rawCounts(env.AI_SYSTEM_REGISTRY_PATH), { changes: 0, row: { owner: 'Finance Operations', lifecycle_stage: 'DEVELOPMENT', revision: 1 } });
});

test('lifecycle policy: only the five established stages; explicit allowed transitions; retired is terminal', () => {
  assert.deepEqual(Object.keys(LIFECYCLE_TRANSITIONS), [...LIFECYCLE_STAGES]);
  for (const [from, tos] of Object.entries(LIFECYCLE_TRANSITIONS)) for (const to of tos) assert.ok(LIFECYCLE_STAGES.includes(to), `${from}->${to}`);
  assert.deepEqual(LIFECYCLE_TRANSITIONS.RETIRED, []);
  assert.equal(isAllowedLifecycleTransition('DEVELOPMENT', 'TESTING'), true);
  assert.equal(isAllowedLifecycleTransition('PLANNING', 'PRODUCTION'), false, 'no skipping straight to production');
  assert.equal(isAllowedLifecycleTransition('RETIRED', 'DEVELOPMENT'), false);
  assert.equal(isAllowedLifecycleTransition('__proto__', 'TESTING'), false);
  assert.equal(validateLifecycleChangeRequest(stage('ARCHIVED', 1)).ok, false, 'no new stages');
  assert.equal(validateLifecycleChangeRequest(stage('testing', 1)).ok, false, 'exact values only');
});

test('lifecycle update success, invalid transition rejection, and retired-system handling', () => {
  const { env, store, svc, id, record } = fresh();
  const toTesting = svc.change(id, 'LIFECYCLE', stage('TESTING', 1));
  assert.equal(toTesting.ok, true); assert.equal(toTesting.record.lifecycleStage, 'TESTING');
  assert.deepEqual({ ...toTesting.record, lifecycleStage: record.lifecycleStage }, record, 'only the stage changed');
  assert.equal(toTesting.change.previousValue, 'DEVELOPMENT'); assert.equal(toTesting.change.newValue, 'TESTING'); assert.equal(toTesting.change.changeType, 'LIFECYCLE');
  const skip = svc.change(id, 'LIFECYCLE', stage('PLANNING', 2));
  assert.equal(skip.ok, false); assert.equal(skip.error, CHANGE_ERROR_CATALOG.INVALID_TRANSITION); assert.ok(skip.fieldErrors.lifecycleStage);
  assert.equal(svc.change(id, 'LIFECYCLE', stage('TESTING', 2)).error, CHANGE_ERROR_CATALOG.NO_CHANGE);
  const retire = svc.change(id, 'LIFECYCLE', stage('RETIRED', 2, { reason: 'Replaced by a newer model' }));
  assert.equal(retire.ok, true); assert.equal(retire.record.lifecycleStage, 'RETIRED');
  for (const s of ['PLANNING', 'DEVELOPMENT', 'TESTING', 'PRODUCTION']) {
    const back = svc.change(id, 'LIFECYCLE', stage(s, 3));
    assert.equal(back.error, CHANGE_ERROR_CATALOG.INVALID_TRANSITION, `retired -> ${s} refused`);
  }
  // Retired systems stay visible in the registry and keep their history; ownership stays editable for accountability.
  assert.deepEqual(store.list().records.map((r) => [r.id, r.lifecycleStage]), [[id, 'RETIRED']]);
  const owner = svc.change(id, 'OWNERSHIP', own('Decommissioning Team', 3));
  assert.equal(owner.ok, true); assert.equal(owner.record.lifecycleStage, 'RETIRED');
  const h = svc.history(id, new URLSearchParams());
  assert.deepEqual(h.records.map((c) => [c.changeType, c.previousValue, c.newValue, c.resultingRevision]), [
    ['OWNERSHIP', 'Finance Operations', 'Decommissioning Team', 4], ['LIFECYCLE', 'TESTING', 'RETIRED', 3], ['LIFECYCLE', 'DEVELOPMENT', 'TESTING', 2],
  ], 'newest first; each change is an independent entry');
  store.close();
  assert.equal(rawCounts(env.AI_SYSTEM_REGISTRY_PATH).changes, 3);
});

test('history is associated with the right system, bounded, newest-first with stable ids; limit is validated', () => {
  const env = tempRegistryEnv();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  let tick = Date.parse('2026-11-30T09:00:00.000Z');
  const svc = service(store, () => new Date(tick += 1000));
  const a = svc.register(reg()).record.id;
  const b = svc.register(reg({ name: 'Claims Summary Assistant' })).record.id;
  for (let i = 0; i < 25; i++) assert.equal(svc.change(a, 'OWNERSHIP', own(`Team ${i}`, i + 1)).ok, true);
  assert.equal(svc.change(b, 'LIFECYCLE', stage('TESTING', 1)).ok, true);
  const ha = svc.history(a, new URLSearchParams());
  assert.equal(ha.ok, true); assert.equal(ha.records.length, 20, 'default limit'); assert.equal(ha.total, 25); assert.equal(ha.revision, 26);
  assert.ok(ha.records.every((c) => c.systemId === a));
  assert.deepEqual(ha.records.map((c) => c.resultingRevision), Array.from({ length: 20 }, (_, i) => 26 - i));
  const times = ha.records.map((c) => Date.parse(c.changedAt));
  assert.deepEqual(times, [...times].sort((x, y) => y - x));
  assert.equal(new Set(ha.records.map((c) => c.changeId)).size, 20);
  assert.deepEqual(svc.history(a, new URLSearchParams()).records.map((c) => c.changeId), ha.records.map((c) => c.changeId), 'stable on re-read');
  assert.equal(svc.history(a, new URLSearchParams('limit=5')).records.length, 5);
  const hb = svc.history(b, new URLSearchParams());
  assert.deepEqual(hb.records.map((c) => [c.systemId, c.newValue]), [[b, 'TESTING']]);
  for (const q of ['limit=0', `limit=${HISTORY_LIMIT_MAX + 1}`, 'limit=abc', 'limit=1&limit=2', 'before=x', 'limit=-1']) assert.equal(validateChangeHistoryQuery(new URLSearchParams(q)).ok, false, q);
  assert.equal(validateChangeHistoryQuery(new URLSearchParams(`limit=${HISTORY_LIMIT_MAX}`)).ok, true);
  store.close();
});

test('unknown, malformed and synthetic fixture ids: 404 / 400 / read-only 403; nothing written', () => {
  const { env, store, svc } = fresh();
  assert.equal(svc.change('AIS-FFFFFFFFFFFF', 'OWNERSHIP', own('New Team', 1)).error, CHANGE_ERROR_CATALOG.NOT_FOUND);
  assert.equal(svc.history('AIS-FFFFFFFFFFFF', new URLSearchParams()).error, CHANGE_ERROR_CATALOG.NOT_FOUND);
  for (const bad of ['ais-0123abcd4567', 'AIS-123', "AIS-0123ABCD4567' OR 1=1", '', '..']) assert.equal(svc.change(bad, 'LIFECYCLE', stage('TESTING', 1)).error, CHANGE_ERROR_CATALOG.INVALID_SYSTEM_ID, bad);
  for (const fx of ['AI-001', 'AI-002', 'AI-003']) {
    assert.equal(svc.change(fx, 'OWNERSHIP', own('New Team', 1)).error, CHANGE_ERROR_CATALOG.FIXTURE_READ_ONLY);
    assert.equal(svc.change(fx, 'LIFECYCLE', stage('RETIRED', 1)).error, CHANGE_ERROR_CATALOG.FIXTURE_READ_ONLY);
    assert.equal(svc.history(fx, new URLSearchParams()).error, CHANGE_ERROR_CATALOG.FIXTURE_READ_ONLY);
  }
  store.close();
  assert.equal(rawCounts(env.AI_SYSTEM_REGISTRY_PATH).changes, 0);
});

test('optimistic concurrency: an update from an outdated screen is refused with 409 and does not overwrite', () => {
  const { env, store, svc, id } = fresh();
  // Two screens open at revision 1. The first save wins; the second is stale.
  assert.equal(svc.change(id, 'OWNERSHIP', own('Team From Screen A', 1)).ok, true);
  const stale = svc.change(id, 'OWNERSHIP', own('Team From Screen B', 1));
  assert.equal(stale.ok, false); assert.equal(stale.error, CHANGE_ERROR_CATALOG.STALE_REVISION); assert.equal(stale.error.status, 409);
  const staleStage = svc.change(id, 'LIFECYCLE', stage('TESTING', 1));
  assert.equal(staleStage.error, CHANGE_ERROR_CATALOG.STALE_REVISION);
  assert.equal(svc.change(id, 'OWNERSHIP', own('Team From Screen B', 99)).error, CHANGE_ERROR_CATALOG.STALE_REVISION);
  store.close();
  assert.deepEqual(rawCounts(env.AI_SYSTEM_REGISTRY_PATH), { changes: 1, row: { owner: 'Team From Screen A', lifecycle_stage: 'DEVELOPMENT', revision: 2 } });
});

test('concurrent writers on two connections to the same file: exactly one change wins', () => {
  const env = tempRegistryEnv();
  const s1 = open(env.AI_SYSTEM_REGISTRY_PATH);
  const s2 = open(env.AI_SYSTEM_REGISTRY_PATH);
  const id = service(s1).register(reg()).record.id;
  const a = service(s1).change(id, 'LIFECYCLE', stage('TESTING', 1));
  const b = service(s2).change(id, 'OWNERSHIP', own('Other Team', 1));
  assert.equal(a.ok, true); assert.equal(b.ok, false); assert.equal(b.error, CHANGE_ERROR_CATALOG.STALE_REVISION);
  s1.close(); s2.close();
  assert.deepEqual(rawCounts(env.AI_SYSTEM_REGISTRY_PATH), { changes: 1, row: { owner: 'Finance Operations', lifecycle_stage: 'TESTING', revision: 2 } });
});

test('duplicate submission: same key + same details replays the original change once; same key + different details is a conflict', () => {
  const { env, store, svc, id } = fresh();
  const body = own('Payments Risk Team', 1);
  const first = svc.change(id, 'OWNERSHIP', body);
  const again = svc.change(id, 'OWNERSHIP', { ...body });
  assert.equal(first.status, 201); assert.equal(again.ok, true); assert.equal(again.status, 200); assert.equal(again.replayed, true);
  assert.deepEqual(again.change, first.change); assert.deepEqual(again.record, first.record); assert.equal(again.revision, 2);
  const conflict = svc.change(id, 'OWNERSHIP', { ...body, owner: 'Someone Else', expectedRevision: 2 });
  assert.equal(conflict.error, CHANGE_ERROR_CATALOG.SUBMISSION_CONFLICT);
  const otherType = svc.change(id, 'LIFECYCLE', stage('TESTING', 2, { submissionKey: body.submissionKey }));
  assert.equal(otherType.error, CHANGE_ERROR_CATALOG.SUBMISSION_CONFLICT, 'a key is bound to one system, change type and value');
  store.close();
  assert.equal(rawCounts(env.AI_SYSTEM_REGISTRY_PATH).changes, 1);
});

test('atomicity: if the change-history insert fails, the system update is rolled back (no partial update)', () => {
  const { env, store, svc, id } = fresh();
  const side = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  side.exec("CREATE TRIGGER qw11_fail_history BEFORE INSERT ON registered_ai_system_changes BEGIN SELECT RAISE(ABORT, 'simulated history write failure'); END;");
  const r = svc.change(id, 'OWNERSHIP', own('Payments Risk Team', 1));
  assert.equal(r.ok, false); assert.equal(r.error, CHANGE_ERROR_CATALOG.WRITE_FAILED); assert.equal(r.error.status, 503);
  assert.ok(!JSON.stringify(r).includes('simulated'), 'storage error text is not exposed');
  assert.deepEqual(store.list().records.map((x) => [x.owner, x.lifecycleStage]), [['Finance Operations', 'DEVELOPMENT']]);
  side.exec('DROP TRIGGER qw11_fail_history');
  side.close();
  assert.deepEqual(rawCounts(env.AI_SYSTEM_REGISTRY_PATH), { changes: 0, row: { owner: 'Finance Operations', lifecycle_stage: 'DEVELOPMENT', revision: 1 } });
  const retry = svc.change(id, 'OWNERSHIP', own('Payments Risk Team', 1));
  assert.equal(retry.ok, true, 'the store remains usable and the same revision applies after the failed attempt');
  store.close();
});

test('SQLite write failure on the system update and unavailable storage: sanitized 503, nothing changed', () => {
  const { env, store, svc, id } = fresh();
  const side = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  side.exec("CREATE TRIGGER qw11_fail_update BEFORE UPDATE ON registered_ai_systems BEGIN SELECT RAISE(ABORT, 'disk I/O error at /secret/path'); END;");
  const r = svc.change(id, 'LIFECYCLE', stage('TESTING', 1));
  assert.equal(r.error, CHANGE_ERROR_CATALOG.WRITE_FAILED);
  assert.ok(!JSON.stringify(r).includes('/secret/path'));
  side.exec('DROP TRIGGER qw11_fail_update'); side.close();
  store.close();
  assert.equal(service(store).change(id, 'LIFECYCLE', stage('TESTING', 1)).error, CHANGE_ERROR_CATALOG.UNAVAILABLE, 'closed store');
  assert.equal(service(store).history(id, new URLSearchParams()).error, CHANGE_ERROR_CATALOG.UNAVAILABLE);
  assert.equal(service(null).change(id, 'OWNERSHIP', own('New Team', 1)).error, CHANGE_ERROR_CATALOG.UNAVAILABLE);
  assert.deepEqual(rawCounts(env.AI_SYSTEM_REGISTRY_PATH), { changes: 0, row: { owner: 'Finance Operations', lifecycle_stage: 'DEVELOPMENT', revision: 1 } });
});

test('restart persistence: owner, stage, revision and history survive closing and reopening the database', () => {
  const { env, store, svc, id } = fresh();
  const o = svc.change(id, 'OWNERSHIP', own('Payments Risk Team', 1));
  const l = svc.change(id, 'LIFECYCLE', stage('TESTING', 2));
  const before = { list: store.list(), history: svc.history(id, new URLSearchParams()) };
  store.close();
  const reopened = open(env.AI_SYSTEM_REGISTRY_PATH);
  const svc2 = service(reopened);
  assert.deepEqual(reopened.list(), before.list);
  assert.deepEqual(svc2.history(id, new URLSearchParams()), before.history);
  assert.deepEqual(before.history.records.map((c) => c.changeId), [l.change.changeId, o.change.changeId]);
  assert.equal(svc2.change(id, 'LIFECYCLE', stage('PRODUCTION', 3)).ok, true, 'revision continues after reopen');
  reopened.close();
});

test('migration: a QUICKWIN-10 database without revision/change table is upgraded additively, records preserved', () => {
  const env = tempRegistryEnv();
  const legacy = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  legacy.exec(`CREATE TABLE registered_ai_systems (seq INTEGER PRIMARY KEY AUTOINCREMENT, system_id TEXT NOT NULL UNIQUE, schema_version INTEGER NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, purpose TEXT NOT NULL, owner TEXT NOT NULL, system_type TEXT NOT NULL, domain TEXT NOT NULL, lifecycle_stage TEXT NOT NULL, description TEXT, registered_at TEXT NOT NULL, source TEXT NOT NULL, registered_by TEXT CHECK (registered_by IS NULL), actor_verification TEXT NOT NULL, submission_key TEXT UNIQUE, submission_fingerprint TEXT) STRICT;`);
  legacy.prepare("INSERT INTO registered_ai_systems (system_id, schema_version, name, name_key, purpose, owner, system_type, domain, lifecycle_stage, description, registered_at, source, registered_by, actor_verification) VALUES ('AIS-0123ABCD4567', 1, 'Legacy Model', 'legacy model', 'Synthetic legacy registration', 'Legacy Team', 'ML', 'Finance', 'PRODUCTION', NULL, '2026-11-01T10:00:00.000Z', 'local-registration', NULL, 'unverified')").run();
  legacy.close();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  assert.equal(store.status().available, true);
  const svc = service(store);
  assert.deepEqual(store.list().records.map((r) => [r.id, r.owner, r.lifecycleStage]), [['AIS-0123ABCD4567', 'Legacy Team', 'PRODUCTION']]);
  const h = svc.history('AIS-0123ABCD4567', new URLSearchParams());
  assert.equal(h.revision, 1); assert.deepEqual(h.records, []);
  assert.equal(svc.change('AIS-0123ABCD4567', 'LIFECYCLE', stage('RETIRED', 1)).ok, true);
  store.close();
  assert.equal(open(env.AI_SYSTEM_REGISTRY_PATH).status().available, true, 'migration is idempotent on reopen');
});

test('change validators never accept caller-controlled identity, risk, approval or evidence fields', () => {
  for (const extra of ['changeId', 'changedAt', 'changedBy', 'actorVerification', 'riskTier', 'status', 'approval', 'evidence', 'verified', 'systemId']) {
    assert.equal(validateOwnershipChangeRequest(own('New Team', 1, { [extra]: 'x' })).ok, false, extra);
    assert.equal(validateLifecycleChangeRequest(stage('TESTING', 1, { [extra]: 'x' })).ok, false, extra);
  }
});
