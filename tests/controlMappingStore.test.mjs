import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createControlMappingService } from '../server/application/controlMappingService.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-13 — control mapping persistence: atomic mapping + event writes, schema-level integrity
// (foreign keys, uniqueness, rule CHECKs), unreadable-row handling, write-failure rollback, restart
// persistence and additive migration of an existing (QUICKWIN-12) registry database.

const reg = (over = {}) => ({ name: 'Document Routing Agent', purpose: 'Routes synthetic documents to review queues', owner: 'Operations', systemType: 'AGENTIC_AI', domain: 'Operations', lifecycleStage: 'DEVELOPMENT', ...over });
const open = (file) => createSqliteSystemRegistryStore({ filePath: file, capacity: 500 });
const ASSESS = { eventId: 'gae_00000000-0000-4000-8000-000000000001', policyVersion: 'demo-v1', decision: 'BLOCKED', recordedAt: '2026-12-01T09:00:00.000Z' };
function setup({ latest = { ok: true, record: null }, uuid = randomUUID, now = () => new Date() } = {}) {
  const env = tempRegistryEnv();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const state = { latest };
  const svc = createControlMappingService({ resolveSystem: (id) => registry.resolve(id), store, latestAssessment: () => state.latest, latestAssessments: () => ({ ok: true, bySystem: new Map() }), generateUuid: uuid, now });
  const r = registry.register(reg());
  assert.equal(r.ok, true);
  return { env, store, svc, registry, state, id: r.record.id, record: r.record };
}
const create = (over = {}) => ({ controlId: 'GC-SEC-02', applicability: 'UNDETERMINED', implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: randomUUID(), ...over });
const raw = (file, sql) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(); } finally { db.close(); } };

test('create writes exactly one mapping row and one CREATED event row; values are normalized; context comes from the stored assessment', () => {
  const { env, store, svc, id } = setup({ latest: { ok: true, record: ASSESS } });
  const r = svc.create(id, create({ applicability: 'APPLICABLE', rationale: '  Agent  can call tools\r\nwithout review  ', responsibleOwner: '  Platform   Security ', implementationStatus: 'PLANNED', expectedAssessmentEventId: ASSESS.eventId }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.mapping.rationale, 'Agent  can call tools\nwithout review');
  assert.equal(r.mapping.responsibleOwner, 'Platform Security');
  assert.deepEqual(r.mapping.assessmentContext, ASSESS);
  assert.equal(raw(env.AI_SYSTEM_REGISTRY_PATH, 'SELECT COUNT(*) AS n FROM governance_control_mappings')[0].n, 1);
  const ev = raw(env.AI_SYSTEM_REGISTRY_PATH, 'SELECT event_type, resulting_revision, recorded_by, actor_verification, assessment_event_id FROM governance_control_mapping_events');
  assert.deepEqual(ev.map((e) => ({ ...e })), [{ event_type: 'CREATED', resulting_revision: 1, recorded_by: null, actor_verification: 'unverified', assessment_event_id: ASSESS.eventId }]);
  store.close();
});

test('history capacity, unavailable assessment history and write failure: refused without partial writes', () => {
  // Assessment history unreadable => the context cannot be established honestly => 503, nothing written.
  const a = setup({ latest: { ok: false } });
  const u = a.svc.create(a.id, create());
  assert.equal(u.ok, false); assert.equal(u.error.code, 'CONTROL_MAPPING_UNAVAILABLE');
  assert.equal(raw(a.env.AI_SYSTEM_REGISTRY_PATH, 'SELECT COUNT(*) AS n FROM governance_control_mappings')[0].n, 0);
  a.store.close();

  // A generated record that fails the contract (bad clock) is refused before any INSERT.
  const b = setup({ now: () => new Date(NaN) });
  let threw = false;
  try { b.svc.create(b.id, create()); } catch { threw = true; }
  assert.equal(threw, false, 'errors are returned, not thrown');
  const w = b.svc.create(b.id, create());
  assert.equal(w.ok, false); assert.equal(w.error.code, 'CONTROL_MAPPING_WRITE_FAILED');
  assert.equal(raw(b.env.AI_SYSTEM_REGISTRY_PATH, 'SELECT COUNT(*) AS n FROM governance_control_mappings')[0].n, 0);
  assert.equal(raw(b.env.AI_SYSTEM_REGISTRY_PATH, 'SELECT COUNT(*) AS n FROM governance_control_mapping_events')[0].n, 0);
  b.store.close();

  // Event insert fails after the mapping insert (duplicate submission key forced via a colliding event id
  // is not possible, so drop the events table's ability to accept rows): the mapping insert rolls back.
  const c = setup();
  const db = new DatabaseSync(c.env.AI_SYSTEM_REGISTRY_PATH);
  db.exec("CREATE TRIGGER fail_events BEFORE INSERT ON governance_control_mapping_events BEGIN SELECT RAISE(ABORT, 'forced failure'); END;");
  db.close();
  const f = c.svc.create(c.id, create());
  assert.equal(f.ok, false); assert.equal(f.error.code, 'CONTROL_MAPPING_WRITE_FAILED');
  assert.equal(raw(c.env.AI_SYSTEM_REGISTRY_PATH, 'SELECT COUNT(*) AS n FROM governance_control_mappings')[0].n, 0, 'mapping row rolled back with the failed event');
  c.store.close();
});

test('update failure rolls back the mapping change; restart keeps committed state', () => {
  const { env, store, svc, id } = setup();
  const m = svc.create(id, create()).mapping;
  const db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  db.exec("CREATE TRIGGER fail_events BEFORE INSERT ON governance_control_mapping_events BEGIN SELECT RAISE(ABORT, 'forced failure'); END;");
  db.close();
  const u = svc.update(id, m.mappingId, { applicability: 'APPLICABLE', rationale: 'Agent outputs drive routing', responsibleOwner: 'Ops', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: null, expectedRevision: 1, reason: 'Reviewed', submissionKey: randomUUID() });
  assert.equal(u.ok, false); assert.equal(u.error.code, 'CONTROL_MAPPING_WRITE_FAILED');
  store.close();
  const again = open(env.AI_SYSTEM_REGISTRY_PATH);
  const page = again.listMappings({ systemId: id, limit: 100 });
  assert.equal(page.records[0].revision, 1); assert.equal(page.records[0].applicability, 'UNDETERMINED');
  assert.equal(again.mappingHistory({ systemId: id, mappingId: m.mappingId, limit: 50 }).total, 1);
  again.close();
});

test('schema integrity: foreign keys to systems and catalog, one mapping per (system, control), rule CHECKs', () => {
  const { env, store, svc, id } = setup();
  const m = svc.create(id, create()).mapping;
  store.close();
  const db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  db.exec('PRAGMA foreign_keys = ON');
  const ins = (over) => {
    const v = { mapping_id: 'CMP-AAAAAAAAAAAAAAAA', system_id: id, control_id: 'GC-GOV-01', applicability: 'UNDETERMINED', rationale: null, implementation_status: 'NOT_EVALUATED', ...over };
    return () => db.prepare(`INSERT INTO governance_control_mappings (mapping_id, system_id, control_id, catalog_version, applicability, rationale, responsible_owner, implementation_status, implementation_provenance, created_at, updated_at, revision, actor_verification)
      VALUES (?, ?, ?, 'v', ?, ?, NULL, ?, 'ASSESSOR_DECLARED_UNVERIFIED', 't', 't', 1, 'unverified')`).run(v.mapping_id, v.system_id, v.control_id, v.applicability, v.rationale, v.implementation_status);
  };
  assert.throws(ins({ system_id: 'AIS-FFFFFFFFFFFF' }), /FOREIGN KEY/, 'unknown system');
  assert.throws(ins({ control_id: 'GC-ZZZ-99' }), /FOREIGN KEY/, 'control not in the catalog');
  assert.throws(ins({ control_id: m.controlId }), /UNIQUE/, 'duplicate (system, control)');
  assert.throws(ins({ applicability: 'NOT_APPLICABLE' }), /CHECK/, 'Not Applicable without rationale');
  assert.throws(ins({ implementation_status: 'IMPLEMENTED_DECLARED' }), /CHECK/, 'implementation status on a non-applicable control');
  assert.throws(ins({ applicability: 'YES' }), /CHECK/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM governance_control_catalog').get().n, 14);
  db.close();
});

test('unreadable stored rows are skipped and counted, never repaired', () => {
  const { env, store, svc, id } = setup();
  svc.create(id, create());
  svc.create(id, create({ controlId: 'GC-GOV-01' }));
  const db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  db.exec("UPDATE governance_control_mappings SET responsible_owner = 'x' WHERE control_id = 'GC-GOV-01'");
  db.exec("UPDATE governance_control_mapping_events SET changes = '{not json' WHERE control_id = 'GC-GOV-01'");
  db.close();
  const l = svc.list(id, new URLSearchParams());
  assert.equal(l.ok, true);
  assert.deepEqual(l.records.map((r) => r.controlId), ['GC-SEC-02']); assert.equal(l.unreadableRecords, 1);
  const s = svc.summary(500);
  assert.equal(s.statuses[0].mapped, 1); assert.equal(s.unreadableRecords, 1);
  store.close();
});

test('migration: an existing registry database (QUICKWIN-12 schema, with data) gains the mapping tables; existing rows untouched', () => {
  const env = tempRegistryEnv();
  const db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  // Minimal pre-QUICKWIN-13 database as written by QUICKWIN-10/11 (no mapping tables).
  const pre = open(env.AI_SYSTEM_REGISTRY_PATH);
  const registry = createSystemRegistrationService({ store: pre, reservedNames: [], fixtureIds: [], generateUuid: randomUUID, now: () => new Date() });
  const rec = registry.register(reg()).record;
  pre.close();
  db.exec('DROP TABLE governance_control_mapping_events; DROP TABLE governance_control_mappings; DROP TABLE governance_control_catalog;');
  const before = db.prepare('SELECT * FROM registered_ai_systems').all().map((r) => ({ ...r }));
  db.close();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  assert.equal(store.status().available, true);
  const after = raw(env.AI_SYSTEM_REGISTRY_PATH, 'SELECT * FROM registered_ai_systems').map((r) => ({ ...r }));
  assert.deepEqual(after, before, 'existing registry rows unchanged');
  const tables = raw(env.AI_SYSTEM_REGISTRY_PATH, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'governance_control%' ORDER BY name").map((r) => r.name);
  assert.deepEqual(tables, ['governance_control_catalog', 'governance_control_mapping_events', 'governance_control_mappings']);
  assert.deepEqual(store.listMappings({ systemId: rec.id, limit: 100 }).records, []);
  store.close();
  // Opening twice is idempotent.
  const third = open(env.AI_SYSTEM_REGISTRY_PATH);
  assert.equal(third.status().available, true);
  third.close();
});

test('generated id collision is retried with a fresh id', () => {
  const ids = ['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  let i = 0;
  const { store, svc, id } = setup({ uuid: () => ids[i++] ?? randomUUID() });
  const a = svc.create(id, create());
  assert.equal(a.ok, true);
  const b = svc.create(id, create({ controlId: 'GC-GOV-02' }));
  assert.equal(b.ok, true, JSON.stringify(b));
  assert.notEqual(a.mapping.mappingId, b.mapping.mappingId);
  store.close();
});
