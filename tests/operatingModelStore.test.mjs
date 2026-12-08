import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { OPERATING_MODEL_TABLES } from '../server/adapters/sqliteOperatingModelOps.mjs';
import { CONTINUOUS_ASSURANCE_TABLES } from '../server/adapters/sqliteContinuousAssuranceOps.mjs';
import { INCIDENT_MANAGEMENT_TABLES } from '../server/adapters/sqliteIncidentManagementOps.mjs';
import { REGULATORY_CROSSWALK_TABLES } from '../server/adapters/sqliteRegulatoryCrosswalkOps.mjs';
import { THIRD_PARTY_RISK_TABLES } from '../server/adapters/sqliteThirdPartyRiskOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createEvidenceService } from '../server/application/evidenceService.mjs';
import { createThirdPartyRiskService } from '../server/application/thirdPartyRiskService.mjs';
import { createIncidentManagementService } from '../server/application/incidentManagementService.mjs';
import { createOperatingModelService } from '../server/application/operatingModelService.mjs';
import { GOM_ERROR_CATALOG as E } from '../server/contracts/operatingModelContract.mjs';
import { MONITORING_RULES } from '../server/contracts/governanceAlertContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { key, evidenceBody, systemBody, supplierBody, offeringBody, dependencyBody } from './helpers/thirdPartyRiskFixtures.mjs';

// QUICKWIN-25 store-level checks for the governance operating model on the real SQLite registry:
//   - a genuine QUICKWIN-24 database migrates additively (every earlier table row-for-row, the 44 rule versions,
//     sequences, indexes, triggers and alert acknowledgments preserved);
//   - an injected migration failure rolls back completely;
//   - database-level retention, identity and terminal triggers hold;
//   - idempotent replay, conflicts, stale revisions and duplicate protection behave as specified;
//   - QW11 owners, QW24 incidents and their actions are only ever read;
//   - GMR-OPS-001..004 run on the existing QUICKWIN-16 engine (acknowledge ≠ clear, missing date ≠ clear) and an
//     unreadable operating-model source fails closed;
//   - records survive a re-open.
// Synthetic records only. Expected values are written out independently of the implementation.

const raw = (/** @type {string} */ file, /** @type {string} */ sql, /** @type {any[]} */ ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (/** @type {string} */ file, /** @type {string} */ sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
const sha = (/** @type {string} */ t) => createHash('sha256').update(t).digest('hex');
const must = (/** @type {any} */ o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 800)); return o; };
const err = (/** @type {any} */ o, /** @type {{ code: string }} */ e) => { assert.equal(o.ok, false, JSON.stringify(o).slice(0, 300)); assert.equal(o.error.code, e.code, JSON.stringify(o).slice(0, 600)); return o; };
const ACT = { declaredActor: 'Synthetic Governance Analyst' };

/** @param {string} path @param {{ failMigration?: boolean, today?: string, clock?: { now: Date } }} [o] */
function setup(path, o = {}) {
  const clock = o.clock ?? { now: new Date() };
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500, operatingModelOptions: { failMigration: o.failMigration, today: o.today ? () => /** @type {string} */ (o.today) : undefined } });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const monitoring = createGovernanceMonitoringService({ store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now: () => new Date() });
  const after = () => { const r = monitoring.evaluate('MANUAL'); return r.ok ? { triggered: true, newAlerts: r.run.newAlerts, clearedAlerts: r.run.clearedAlerts } : { triggered: false, reason: 'unavailable' }; };
  const evidence = createEvidenceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), findAssessment: () => ({ ok: true, record: null }), latestAssessment: () => ({ ok: true, record: null }) });
  const tpr = createThirdPartyRiskService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), onThirdPartyRecorded: after });
  const inc = createIncidentManagementService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, now: () => new Date(), onIncidentRecorded: after });
  const gom = createOperatingModelService({ store, sha256Hex: sha, now: () => clock.now, onRecorded: after });
  return { store, registry, monitoring, evidence, tpr, inc, gom, clock };
}
const register = (/** @type {any} */ a, /** @type {string} */ name) => must(a.registry.register(systemBody(name))).record;
const opsAlerts = (/** @type {any} */ store) => store.listAlerts().alerts.filter((/** @type {any} */ x) => x.category === 'GOVERNANCE_OPERATING_MODEL');
const activeOps = (/** @type {any} */ store) => opsAlerts(store).filter((/** @type {any} */ x) => x.conditionState === 'ACTIVE').map((/** @type {any} */ x) => x.ruleId).sort();
const roleBody = (over = {}) => ({ title: 'AI Risk Lead', category: 'MODEL_AI_RISK_LEAD', description: 'Owns the synthetic AI risk register.', responsibilities: ['Maintain the AI risk register'],
  declaredAssignee: 'Synthetic Person A', effectiveDate: '2026-12-01', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key(), ...over });
const assignBody = (/** @type {string} */ roleId, over = {}) => ({ activity: 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP', roleId, raci: 'A', rationale: 'Declared accountable owner for registration', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key(), ...over });
const revise = (/** @type {number} */ rev, /** @type {Record<string, unknown>} */ changes, reason = 'Recorded change for the synthetic test') => ({ changes, expectedRevision: rev, changeReason: reason, ...ACT, submissionKey: key() });
const sysScope = (/** @type {string} */ id) => ({ scopeKind: 'AI_SYSTEM', scopeSystemId: id });

/** A genuine QUICKWIN-24 database: no operating-model CHECK values, gom_ tables or GMR-OPS rule versions (and, since QUICKWIN-26, no ca_ tables). @param {string} path */
function downgradeToQw24(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const qw24 = ddl.replaceAll(",'OPERATING_MODEL_RECORD'", '').replaceAll(",'GOVERNANCE_OPERATING_MODEL'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v24');
  assert.notEqual(qw24, ddl);
  const gom = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'gom_%'").map((r) => String(r.name));
  assert.deepEqual([...gom].sort(), [...OPERATING_MODEL_TABLES].sort());
  // QUICKWIN-26 extension: the additive ca_ continuous-assurance tables did not exist in QUICKWIN-24 either.
  const ca = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 3) = 'ca_'").map((r) => String(r.name));
  assert.deepEqual([...ca].sort(), [...CONTINUOUS_ASSURANCE_TABLES].sort());
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw24}; INSERT INTO governance_alerts_v24 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v24 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${[...gom, ...ca].map((t) => `DROP TABLE ${t};`).join(' ')}
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'INCIDENT_MANAGEMENT'/); assert.doesNotMatch(after, /OPERATING_MODEL/);
}

test('[39, 38] a QUICKWIN-24 database migrates additively: every earlier table row-for-row, the 44 rule versions, sequences, indexes, triggers and acknowledgments preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'QW24 Migration Fixture');
  must(a.evidence.create(sys.id, evidenceBody('Pre-migration evidence')));
  const sup = must(a.tpr.registerSupplier(supplierBody())).supplier;
  const off = must(a.tpr.registerOffering(sup.supplierId, offeringBody())).offering;
  must(a.tpr.declareDependency(sys.id, dependencyBody(sup.supplierId, off.offeringId)));
  must(a.inc.register(sys.id, { title: 'Synthetic pre-migration incident', description: 'Synthetic: an incident recorded before the operating-model upgrade.', category: 'OTHER_AI_GOVERNANCE_CONCERN',
    detectionSource: 'INTERNAL_STAFF_REPORT', reporterName: 'Synthetic Reporter', triageDueOn: '2026-01-01', submissionKey: key() }));
  const tprAlert = a.store.listAlerts().alerts.find((/** @type {any} */ x) => x.ruleId === 'GMR-TPR-001');
  assert.ok(tprAlert, 'an earlier-module alert exists before the upgrade');
  must(a.monitoring.acknowledge(tprAlert.alertId, { note: 'Investigating before the QW25 upgrade', expectedRevision: tprAlert.revision, submissionKey: key() }));
  a.store.close();
  downgradeToQw24(path);

  // every non-gom table of the QW24 database, compared row for row
  const tables = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => String(r.name));
  assert.equal(tables.length, 112, 'the QUICKWIN-24 inventory has 112 tables');
  assert.ok(tables.every((t) => !t.startsWith('gom_')));
  for (const t of [...INCIDENT_MANAGEMENT_TABLES, ...REGULATORY_CROSSWALK_TABLES, ...THIRD_PARTY_RISK_TABLES]) assert.ok(tables.includes(t), t);
  const before = Object.fromEntries(tables.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const rulesBefore = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.equal(rulesBefore.length, 44);
  const seq = () => raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'gom_%' AND name NOT LIKE 'rcw_%' ORDER BY name");
  const seqBefore = seq();
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name NOT LIKE 'gom_%' AND substr(tbl_name, 1, 3) <> 'ca_' ORDER BY name");
  const objectsBefore = objects();

  const b = setup(path); // QUICKWIN-25 opens the QUICKWIN-24 database
  assert.equal(b.store.status().available, true);
  for (const t of tables) {
    // rcw_ catalog seeds run INSERT OR IGNORE on every open (as in the QW23/QW24 migration tests): the rows are compared,
    // only their AUTOINCREMENT counters are excluded above.
    assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), t === 'governance_monitoring_rules' ? [...before[t], ...raw(path, "SELECT * FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%' ORDER BY rowid")] : before[t], t);
  }
  const rulesAfter = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.deepEqual(rulesAfter.slice(0, 44), rulesBefore, 'the 44 earlier rule versions are untouched');
  assert.deepEqual(rulesAfter.slice(44).map((r) => [r.rule_id, r.rule_version]), [['GMR-OPS-001', 1], ['GMR-OPS-002', 1], ['GMR-OPS-003', 1], ['GMR-OPS-004', 1]]);
  assert.equal(MONITORING_RULES.length, 48);
  assert.deepEqual(seq(), seqBefore, 'sequences preserved');
  assert.deepEqual(objects(), objectsBefore, 'indexes and triggers preserved');
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(ddl, /'GOVERNANCE_OPERATING_MODEL'/); assert.match(ddl, /'OPERATING_MODEL_RECORD'/); assert.match(ddl, /'INCIDENT_MANAGEMENT'/);
  assert.deepEqual(raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'gom_%' ORDER BY name").map((r) => r.name), [...OPERATING_MODEL_TABLES].sort());
  // QUICKWIN-26 extension: the 130 QUICKWIN-25 tables plus the 5 additive ca_ continuous-assurance tables.
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND substr(name, 1, 3) <> 'ca_'")[0].n, 130);
  assert.deepEqual(raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 3) = 'ca_' ORDER BY name").map((r) => r.name), [...CONTINUOUS_ASSURANCE_TABLES].sort());
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")[0].n, 135);
  assert.equal(raw(path, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  assert.equal(b.store.listAlerts().alerts.find((/** @type {any} */ x) => x.alertId === tprAlert.alertId)?.acknowledgment, 'ACKNOWLEDGED', 'alert history continuity');
  // the migrated database accepts operating-model records (and GOVERNANCE_OPERATING_MODEL alerts) next to the preserved records
  const r = must(b.gom.create('roles', roleBody({ ...sysScope(sys.id) })));
  must(b.gom.create('assignments', assignBody(r.subjectId, { raci: 'R', ...sysScope(sys.id) })));
  assert.deepEqual(activeOps(b.store), ['GMR-OPS-001']);
  b.store.close();
  const c = setup(path); // idempotent re-open: no duplicate rules, nothing rewritten
  assert.equal(raw(path, 'SELECT count(*) AS n FROM governance_monitoring_rules')[0].n, 48);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM gom_roles')[0].n, 1);
  c.store.close();
});

test('[40] an injected failure after the QW25 DDL rolls the whole migration back; a later normal start migrates cleanly', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a, 'Rollback Fixture');
  a.store.close();
  downgradeToQw24(path);
  const schema = raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY name');
  const rows = raw(path, 'SELECT * FROM registered_ai_systems ORDER BY rowid');
  const rules = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  const b = setup(path, { failMigration: true });
  assert.equal(b.store.status().available, false, 'the store reports unavailable; it never half-migrates');
  err(b.gom.overview(new URLSearchParams()), E.UNAVAILABLE);
  err(b.gom.create('roles', roleBody()), E.UNAVAILABLE);
  b.store.close();
  assert.deepEqual(raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY name'), schema, 'schema unchanged');
  assert.deepEqual(raw(path, 'SELECT * FROM registered_ai_systems ORDER BY rowid'), rows);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid'), rules, 'no GMR-OPS rule versions were left behind');
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'gom_%'")[0].n, 0);
  const c = setup(path);
  assert.equal(c.store.status().available, true);
  assert.equal(raw(path, "SELECT count(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%'")[0].n, 4);
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name LIKE 'gom_%'")[0].n, 18);
  c.store.close();
});

test('[1, 2, 5, 9, 13, 31, 32] roles and assignments: revisions, duplicates, scope rules, stale revisions, replay and conflicts', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Scope Fixture');
  const other = register(a, 'Other Scope Fixture');
  // [1] create + revise
  const body = roleBody();
  const r1 = must(a.gom.create('roles', body));
  assert.equal(r1.status, 201); assert.equal(r1.replayed, false);
  const role = r1.detail.record;
  assert.equal(role.currentRevision, 1); assert.equal(role.assigneeIdentity, 'DECLARED_IDENTITY_UNVERIFIED'); assert.equal(role.actorIdentity, 'DECLARED_IDENTITY_UNVERIFIED');
  // [32] duplicate click: same key, same body → replay; same key, different body → conflict
  const replay = must(a.gom.create('roles', body));
  assert.equal(replay.replayed, true); assert.equal(replay.subjectId, r1.subjectId); assert.equal(replay.status, 200);
  err(a.gom.create('roles', { ...body, title: 'A different title' }), E.SUBMISSION_CONFLICT);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM gom_roles')[0].n, 1);
  // [2] duplicate active title in the same scope (case / space-insensitive); a different scope is a different role
  err(a.gom.create('roles', roleBody({ title: '  ai   RISK lead ' })), E.DUPLICATE_ROLE);
  const sysRole = must(a.gom.create('roles', roleBody({ ...sysScope(sys.id) }))).subjectId;
  // [5] scope: unknown and retired systems; a system-scoped role is unusable outside its system
  err(a.gom.create('roles', roleBody({ title: 'Ghost Role', ...sysScope('AIS-000000000000') })), E.SYSTEM_NOT_FOUND);
  err(a.gom.create('assignments', assignBody(sysRole)), E.ROLE_SCOPE_MISMATCH);
  err(a.gom.create('assignments', assignBody(sysRole, sysScope(other.id))), E.ROLE_SCOPE_MISMATCH);
  must(a.gom.create('assignments', assignBody(r1.subjectId, sysScope(sys.id))), 'an enterprise role may be assigned in any scope');
  // [1, 9] revision history
  const rev2 = must(a.gom.revise('roles', r1.subjectId, revise(1, { declaredAssignee: 'Synthetic Person B' }, 'Assignee handed over in December')));
  assert.equal(rev2.detail.record.currentRevision, 2);
  assert.deepEqual(rev2.detail.history.map((/** @type {any} */ h) => [h.revision, h.declaredAssignee, h.eventType]), [[1, 'Synthetic Person A', 'RECORDED'], [2, 'Synthetic Person B', 'REVISED']]);
  // [31] stale revision and no-op change
  const stale = err(a.gom.revise('roles', r1.subjectId, revise(1, { declaredAssignee: 'Synthetic Person C' })), E.STALE_REVISION);
  assert.equal(stale.currentRevision, 2);
  err(a.gom.revise('roles', r1.subjectId, revise(2, { declaredAssignee: 'Synthetic Person B' })), E.NO_CHANGE);
  // [13] deactivation preserves history; an inactive role cannot take new assignments, and its title is free again
  must(a.gom.revise('roles', r1.subjectId, revise(2, { status: 'INACTIVE' }, 'Role retired in the new structure')));
  err(a.gom.create('assignments', assignBody(r1.subjectId, { activity: 'EVIDENCE_STEWARDSHIP' })), E.ROLE_NOT_ACTIVE);
  must(a.gom.create('roles', roleBody()), 'the title is reusable once the earlier role is inactive');
  assert.equal(raw(path, 'SELECT count(*) AS n FROM gom_role_revisions WHERE role_id = ?', r1.subjectId)[0].n, 3);
  // retire a system: nothing new may be scoped to it
  must(a.registry.change(other.id, 'LIFECYCLE', { lifecycleStage: 'RETIRED', expectedRevision: 1, reason: 'Synthetic retirement for operating-model tests', submissionKey: key() }));
  err(a.gom.create('roles', roleBody({ title: 'Retired scope role', ...sysScope(other.id) })), E.SYSTEM_RETIRED);
  a.store.close();
});

test('[7, 8, 10] matrix gaps and conflicts are detected, never resolved; ownership comparison never changes the QW11 owner', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Ownership Fixture');
  const ownerBefore = raw(path, 'SELECT owner, revision FROM registered_ai_systems WHERE system_id = ?', sys.id)[0];
  const lead = must(a.gom.create('roles', roleBody({ title: 'Platform Lead', declaredAssignee: 'Synthetic Person A', ...sysScope(sys.id) }))).subjectId;
  const data = must(a.gom.create('roles', roleBody({ title: 'Data Lead', declaredAssignee: 'AI Platform Team', category: 'DATA_GOVERNANCE_LEAD', ...sysScope(sys.id) }))).subjectId;
  const cell = (/** @type {string} */ activity) => must(a.gom.overview(new URLSearchParams())).matrix.cells.find((/** @type {any} */ c) => c.scopeKey === sys.id && c.activity === activity);
  must(a.gom.create('assignments', assignBody(lead, { raci: 'R', activity: 'EVIDENCE_STEWARDSHIP', ...sysScope(sys.id) })));
  assert.equal(cell('EVIDENCE_STEWARDSHIP').state, 'NO_ACCOUNTABLE_RECORDED', '[7]');
  const a1 = must(a.gom.create('assignments', assignBody(lead, sysScope(sys.id)))).subjectId;
  const a2 = must(a.gom.create('assignments', assignBody(data, sysScope(sys.id)))).subjectId;
  assert.equal(cell('AI_SYSTEM_REGISTRATION_AND_OWNERSHIP').state, 'CONFLICTING_ACCOUNTABLE', '[8]');
  err(a.gom.create('assignments', assignBody(lead, sysScope(sys.id))), E.DUPLICATE_ASSIGNMENT);
  let ov = must(a.gom.overview(new URLSearchParams()));
  assert.equal(ov.ownership.find((/** @type {any} */ o) => o.systemId === sys.id).state, 'CONFLICTING_ACCOUNTABLE');
  assert.equal(ov.metrics.accountabilityConflicts.value, '1 of 20');
  // correct the conflict by withdrawing one assignment (history kept); names now match the QW11 owner as text
  must(a.gom.revise('assignments', a1, revise(1, { status: 'WITHDRAWN' }, 'Conflict corrected by the governance lead')));
  ov = must(a.gom.overview(new URLSearchParams()));
  const own = ov.ownership.find((/** @type {any} */ o) => o.systemId === sys.id);
  assert.deepEqual([own.state, own.gap, own.qw11Owner, own.qw11OwnerChanged], ['DECLARED_NAMES_MATCH', false, 'AI Platform Team', false]);
  err(a.gom.revise('assignments', a1, revise(2, { raci: 'R' }, 'Trying to revive a withdrawn assignment')), E.ASSIGNMENT_WITHDRAWN);
  // a different declared name is a visible gap; the QW11 owner is untouched either way
  must(a.gom.revise('roles', data, revise(1, { declaredAssignee: 'Someone Else' }, 'Declared assignee changed')));
  assert.equal(must(a.gom.overview(new URLSearchParams())).ownership.find((/** @type {any} */ o) => o.systemId === sys.id).state, 'DECLARED_NAMES_DIFFER');
  assert.deepEqual(raw(path, 'SELECT owner, revision FROM registered_ai_systems WHERE system_id = ?', sys.id)[0], ownerBefore, '[10] QW11 owner and revision unchanged');
  assert.equal(raw(path, 'SELECT count(*) AS n FROM registered_ai_system_changes WHERE system_id = ?', sys.id)[0].n, 0, 'no ownership change event was written');
  const hist = must(a.gom.detail('assignments', a2, new URLSearchParams())).history;
  assert.equal(hist.length, 1);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM gom_assignment_revisions WHERE assignment_id = ?', a1)[0].n, 2, '[9] withdrawal is a new revision');
  a.store.close();
});

test('[11, 14, 15, 16, 17, 18, 19, 20, 29, 30] forums, schedules, sessions, references and outcomes; QW24 records are only read', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Session Fixture');
  const other = register(a, 'Foreign Fixture');
  const incidentId = must(a.inc.register(other.id, { title: 'Foreign incident', description: 'Synthetic: an incident of another AI system.', category: 'OTHER_AI_GOVERNANCE_CONCERN',
    detectionSource: 'INTERNAL_STAFF_REPORT', reporterName: 'Synthetic Reporter', submissionKey: key() })).subjectId;
  const incBefore = raw(path, 'SELECT * FROM inc_incidents ORDER BY rowid');
  const chair = must(a.gom.create('roles', roleBody({ title: 'Board Chair' }))).subjectId;
  const forumBody = { name: 'AI Oversight Board', purpose: 'Illustrative oversight of AI governance matters.', chairRoleId: chair, participantRoleIds: [], responsibilities: ['Review escalations'],
    cadence: 'QUARTERLY', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key() };
  err(a.gom.create('forums', { ...forumBody, participantRoleIds: ['GRL-FFFFFFFFFFFFFFFF'] }), E.ROLE_NOT_ACTIVE);
  const forum = must(a.gom.create('forums', forumBody)).subjectId;
  // [14, 15, 16]
  const noDate = must(a.gom.create('schedules', { forumId: forum, topic: 'Undated review', cadence: 'AD_HOC', declaredCoordinator: 'Synthetic Coordinator', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key() }));
  assert.equal(must(a.gom.detail('schedules', noDate.subjectId, new URLSearchParams())).dueState, 'NOT_SCHEDULED');
  const sched = must(a.gom.create('schedules', { forumId: forum, topic: 'Quarterly review', cadence: 'QUARTERLY', nextReviewDate: '2026-12-01', declaredCoordinator: 'Synthetic Coordinator', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key() })).subjectId;
  assert.equal(must(a.gom.detail('schedules', sched, new URLSearchParams('asOf=2026-11-30'))).dueState, 'UPCOMING');
  assert.equal(must(a.gom.detail('schedules', sched, new URLSearchParams('asOf=2026-12-01'))).dueState, 'DUE_TODAY');
  assert.equal(must(a.gom.detail('schedules', sched, new URLSearchParams('asOf=2026-12-02'))).dueState, 'OVERDUE');
  // [17] session from the schedule cycle
  const session = must(a.gom.create('sessions', { forumId: forum, scheduleId: sched, title: 'Q4 session', scheduledDate: '2026-12-01', declaredChair: 'Synthetic Chair', agendaTopics: ['Accountability'], ...ACT, submissionKey: key() }));
  assert.equal(session.detail.record.scheduleCycleDate, '2026-12-01');
  assert.equal(session.detail.record.scopeKey, 'ENTERPRISE', 'a session takes its forum scope');
  const sid = session.subjectId;
  // [18, 30] references: an enterprise session may reference any system's records; pinned revisions
  const ref = must(a.gom.addSessionReference(sid, { sourceType: 'INCIDENT', sourceId: incidentId, reason: 'Open incident for executive oversight', ...ACT, submissionKey: key() }));
  const refRow = ref.detail.references[0];
  assert.equal(refRow.sourceRevisionAtLink, 'r1'); assert.equal(refRow.sourceEffect, 'NONE'); assert.equal(refRow.liveState, 'AVAILABLE');
  err(a.gom.addSessionReference(sid, { sourceType: 'INCIDENT', sourceId: incidentId, reason: 'Open incident for executive oversight', ...ACT, submissionKey: key() }), E.DUPLICATE_REFERENCE);
  err(a.gom.addSessionReference(sid, { sourceType: 'INCIDENT', sourceId: 'INC-0000000000000000', reason: 'A record that does not exist here', ...ACT, submissionKey: key() }), E.SOURCE_NOT_FOUND);
  // a system-scoped forum cannot reference another system's record
  const sysChair = must(a.gom.create('roles', roleBody({ title: 'System Chair', ...sysScope(sys.id) }))).subjectId;
  const sysForum = must(a.gom.create('forums', { ...forumBody, name: 'System Board', chairRoleId: sysChair, ...sysScope(sys.id), submissionKey: key() })).subjectId;
  const sysSession = must(a.gom.create('sessions', { forumId: sysForum, title: 'System session', scheduledDate: '2026-12-03', declaredChair: 'Synthetic Chair', agendaTopics: ['Scope'], ...ACT, submissionKey: key() })).subjectId;
  err(a.gom.addSessionReference(sysSession, { sourceType: 'INCIDENT', sourceId: incidentId, reason: 'Cross-system reference attempt', ...ACT, submissionKey: key() }), E.SOURCE_OUT_OF_SCOPE);
  must(a.gom.addSessionReference(sysSession, { sourceType: 'AI_SYSTEM', sourceId: sys.id, reason: 'The system itself is on the agenda', ...ACT, submissionKey: key() }));
  // [19, 20] lifecycle with prerequisites; outcomes are not approvals; terminal sessions are read-only
  must(a.gom.revise('sessions', sid, revise(1, { status: 'IN_PROGRESS' }, 'Session opened by the chair')));
  const unmet = err(a.gom.revise('sessions', sid, revise(2, { status: 'OUTCOME_RECORDED' }, 'Closing without an outcome')), E.TRANSITION_PREREQUISITE);
  assert.deepEqual(unmet.unmet.map((/** @type {any} */ u) => u.key), ['outcomes', 'actualDate', 'discussionSummary']);
  const outcome = must(a.gom.recordOutcome(sid, { outcomeType: 'RECOMMENDATION_RECORDED', subjectReferenceId: refRow.referenceId, rationale: 'Recommend a follow-up incident review next month.', declaredDecisionOwner: 'Synthetic Chair', ...ACT, submissionKey: key() }));
  const oc = outcome.detail.outcomes[0];
  assert.deepEqual([oc.authorizationEffect, oc.approvalStatus, oc.ownerIdentity], ['NONE', 'NOT_AN_APPROVAL', 'DECLARED_IDENTITY_UNVERIFIED']);
  must(a.gom.recordOutcome(sid, { outcomeType: 'ADDITIONAL_REVIEW_REQUESTED', rationale: 'Corrected: request an additional review first.', declaredDecisionOwner: 'Synthetic Chair', supersedesOutcomeId: oc.outcomeId,
    changeReason: 'The chair corrected the recorded outcome', ...ACT, submissionKey: key() }));
  err(a.gom.recordOutcome(sid, { outcomeType: 'INFORMATION_ONLY', rationale: 'Superseding an already superseded one.', declaredDecisionOwner: 'Synthetic Chair', supersedesOutcomeId: oc.outcomeId,
    changeReason: 'Second correction of the same outcome', ...ACT, submissionKey: key() }), E.OUTCOME_NOT_FOUND);
  must(a.gom.revise('sessions', sid, revise(2, { status: 'OUTCOME_RECORDED', actualDate: '2026-12-01', discussionSummary: 'Synthetic minutes: incident oversight discussed.' }, 'Outcome recorded and minutes added')));
  err(a.gom.revise('sessions', sid, revise(3, { title: 'Late edit' }, 'Edit after the outcome was recorded')), E.RECORD_TERMINAL);
  err(a.gom.addSessionReference(sid, { sourceType: 'AI_SYSTEM', sourceId: sys.id, reason: 'Adding after the session closed', ...ACT, submissionKey: key() }), E.SESSION_NOT_OPEN);
  assert.equal(must(a.gom.detail('schedules', sched, new URLSearchParams('asOf=2026-12-07'))).dueState, 'OUTCOME_RECORDED_FOR_CYCLE');
  // [11, 13] forum revision and deactivation; an inactive forum takes no new schedule or session
  must(a.gom.revise('forums', forum, revise(1, { status: 'INACTIVE' }, 'Forum merged into another body')));
  err(a.gom.create('schedules', { forumId: forum, topic: 'After deactivation', cadence: 'ANNUAL', declaredCoordinator: 'Synthetic Coordinator', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key() }), E.FORUM_NOT_ACTIVE);
  assert.equal(must(a.gom.detail('forums', forum, new URLSearchParams())).history.length, 2);
  // [29] QW24 records are only read
  assert.deepEqual(raw(path, 'SELECT * FROM inc_incidents ORDER BY rowid'), incBefore, 'incidents unchanged');
  a.store.close();
});

test('[22, 23, 24, 25, 26, 27, 28, 35, 36, 37, 41] escalations, follow-up actions and GMR-OPS alerts: acknowledge ≠ clear, missing date ≠ clear, fail closed, durable on re-open', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Escalation Fixture');
  const role = must(a.gom.create('roles', roleBody({ ...sysScope(sys.id) }))).subjectId;
  const rAssign = must(a.gom.create('assignments', assignBody(role, { raci: 'R', activity: 'EVIDENCE_STEWARDSHIP', ...sysScope(sys.id) }))).subjectId;
  assert.deepEqual(activeOps(a.store), ['GMR-OPS-001'], '[35] a system-scoped activity without an Accountable role');
  // [22, 23] accountability escalation with owner and target date (past) → GMR-OPS-004
  const escBody = { concernType: 'UNASSIGNED_ACCOUNTABILITY', activity: 'EVIDENCE_STEWARDSHIP', concern: 'Nobody is accountable for evidence stewardship.', priority: 'HIGH',
    priorityRationale: 'Two evidence records expire this month', declaredOwner: 'Synthetic Governance Lead', targetReviewDate: '2026-11-15', ...sysScope(sys.id), ...ACT, submissionKey: key() };
  const esc = must(a.gom.create('escalations', escBody)).subjectId;
  // [26] follow-up action from the escalation, overdue → GMR-OPS-003
  const act = must(a.gom.create('actions', { sourceKind: 'ESCALATION', sourceId: esc, description: 'Assign an accountable owner for evidence stewardship', declaredOwner: 'Synthetic Lead', dueDate: '2026-11-20', ...ACT, submissionKey: key() }));
  assert.equal(act.detail.record.scopeKey, sys.id, 'an action takes its source scope');
  const aid = act.subjectId;
  assert.deepEqual(activeOps(a.store), ['GMR-OPS-001', 'GMR-OPS-003', 'GMR-OPS-004']);
  // [36] acknowledgment does not clear
  const alert3 = opsAlerts(a.store).find((/** @type {any} */ x) => x.ruleId === 'GMR-OPS-003');
  must(a.monitoring.acknowledge(alert3.alertId, { note: 'Owner contacted outside the platform', expectedRevision: alert3.revision, submissionKey: key() }));
  assert.deepEqual(activeOps(a.store), ['GMR-OPS-001', 'GMR-OPS-003', 'GMR-OPS-004'], 'acknowledging does not clear');
  // [36] removing the due date keeps the condition (suspended), never clears it
  must(a.gom.revise('actions', aid, revise(1, { dueDate: null }, 'Due date removed pending re-planning')));
  assert.ok(activeOps(a.store).includes('GMR-OPS-003'), 'a removed due date does not clear GMR-OPS-003');
  // [27, 28] action transitions with prerequisites; history kept
  err(a.gom.revise('actions', aid, revise(2, { status: 'BLOCKED' }, 'Blocked by an external dependency')), E.TRANSITION_PREREQUISITE);
  must(a.gom.revise('actions', aid, revise(2, { status: 'IN_PROGRESS' }, 'Work started on the assignment')));
  err(a.gom.revise('actions', aid, revise(3, { status: 'NOT_STARTED' }, 'Trying to move backwards')), E.INVALID_TRANSITION);
  must(a.gom.revise('actions', aid, revise(3, { status: 'COMPLETED_RECORDED', completionRationale: 'An Accountable role was recorded for evidence stewardship.' }, 'Completed as recorded')));
  assert.ok(!activeOps(a.store).includes('GMR-OPS-003'), 'recorded completion clears GMR-OPS-003');
  const ah = must(a.gom.detail('actions', aid, new URLSearchParams())).history;
  assert.deepEqual(ah.map((/** @type {any} */ h) => h.status), ['NOT_STARTED', 'NOT_STARTED', 'IN_PROGRESS', 'COMPLETED_RECORDED']);
  assert.equal(ah[3].completionVerification, 'NOT_VALIDATED');
  // [24, 25] escalation lifecycle; closing does not clear GMR-OPS-001 (its own condition), nor alter any alert source
  err(a.gom.revise('escalations', esc, revise(1, { status: 'REFERRED' }, 'Referred onwards')), E.TRANSITION_PREREQUISITE);
  must(a.gom.revise('escalations', esc, revise(1, { status: 'REFERRED', referredTo: 'Synthetic Risk Committee' }, 'Referred to the risk committee')));
  must(a.gom.revise('escalations', esc, revise(2, { status: 'CLOSED_RECORDED', dispositionRationale: 'Committee asked the data lead to take accountability.' }, 'Closed after the committee response')));
  const after = activeOps(a.store);
  assert.ok(!after.includes('GMR-OPS-004'), 'a closed escalation is no longer unresolved');
  assert.ok(after.includes('GMR-OPS-001'), 'closing an escalation does not resolve the accountability gap it was about');
  err(a.gom.revise('escalations', esc, revise(3, { priority: 'LOW' }, 'Edit after closure')), E.RECORD_TERMINAL);
  // the gap is resolved only by recording an Accountable role (one role per activity and scope: the R assignment is revised to A)
  err(a.gom.create('assignments', assignBody(role, { activity: 'EVIDENCE_STEWARDSHIP', ...sysScope(sys.id) })), E.DUPLICATE_ASSIGNMENT);
  must(a.gom.revise('assignments', rAssign, revise(1, { raci: 'A' }, 'The role now holds accountability for evidence stewardship')));
  assert.deepEqual(activeOps(a.store), [], 'recording an Accountable role clears GMR-OPS-001');
  // [37] an unreadable operating-model source fails closed: SOURCE_UNAVAILABLE, nothing cleared
  const esc2 = must(a.gom.create('escalations', { ...escBody, concernType: 'OTHER_IDENTIFIED_OVERSIGHT_ISSUE', activity: undefined, sourceType: 'AI_SYSTEM', sourceId: sys.id, submissionKey: key() })).subjectId;
  assert.deepEqual(activeOps(a.store), ['GMR-OPS-004']);
  exec(path, 'ALTER TABLE gom_escalations RENAME TO gom_escalations_hidden');
  const run = a.monitoring.evaluate('MANUAL');
  assert.equal(run.ok, true);
  assert.deepEqual(run.run.ruleResults.filter((/** @type {any} */ r) => r.ruleId.startsWith('GMR-OPS-')).map((/** @type {any} */ r) => r.status), ['SOURCE_UNAVAILABLE', 'SOURCE_UNAVAILABLE', 'SOURCE_UNAVAILABLE', 'SOURCE_UNAVAILABLE']);
  assert.deepEqual(activeOps(a.store), ['GMR-OPS-004'], 'an unreadable source never clears an alert');
  err(a.gom.overview(new URLSearchParams()), E.UNAVAILABLE);
  exec(path, 'ALTER TABLE gom_escalations_hidden RENAME TO gom_escalations');
  // [41] re-open: every record and the alert survive
  a.store.close();
  const b = setup(path);
  assert.equal(must(b.gom.detail('escalations', esc2, new URLSearchParams())).record.status, 'OPEN');
  assert.equal(must(b.gom.detail('actions', aid, new URLSearchParams())).record.status, 'COMPLETED_RECORDED');
  assert.equal(must(b.gom.list('roles', new URLSearchParams())).total, 1);
  assert.deepEqual(activeOps(b.store), ['GMR-OPS-004']);
  b.store.close();
});

test('[39] database-level retention: no delete of any operating-model row, no update of revisions / outcomes / references / events, identity and terminal triggers', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Trigger Fixture');
  const role = must(a.gom.create('roles', roleBody({ ...sysScope(sys.id) }))).subjectId;
  const forum = must(a.gom.create('forums', { name: 'Trigger Board', purpose: 'Illustrative forum for trigger checks.', chairRoleId: role, responsibilities: ['Review'], cadence: 'MONTHLY', ...sysScope(sys.id), ...ACT, submissionKey: key() })).subjectId;
  const sid = must(a.gom.create('sessions', { forumId: forum, title: 'Trigger session', scheduledDate: '2026-12-02', declaredChair: 'Synthetic Chair', agendaTopics: ['Triggers'], ...ACT, submissionKey: key() })).subjectId;
  must(a.gom.addSessionReference(sid, { sourceType: 'AI_SYSTEM', sourceId: sys.id, reason: 'The system is on the agenda', ...ACT, submissionKey: key() }));
  must(a.gom.revise('sessions', sid, revise(1, { status: 'IN_PROGRESS' }, 'Session opened by the chair')));
  must(a.gom.recordOutcome(sid, { outcomeType: 'INFORMATION_ONLY', rationale: 'Information only for the trigger check.', declaredDecisionOwner: 'Synthetic Chair', ...ACT, submissionKey: key() }));
  must(a.gom.revise('sessions', sid, revise(2, { status: 'CANCELLED_WITH_REASON', cancellationReason: 'Chair unavailable; rescheduled' }, 'Cancelled by the chair')));
  must(a.gom.create('assignments', assignBody(role, sysScope(sys.id))));
  must(a.gom.create('schedules', { forumId: forum, topic: 'Trigger review', cadence: 'MONTHLY', nextReviewDate: '2026-12-20', declaredCoordinator: 'Synthetic Coordinator', ...sysScope(sys.id), ...ACT, submissionKey: key() }));
  const tesc = must(a.gom.create('escalations', { concernType: 'OTHER_IDENTIFIED_OVERSIGHT_ISSUE', sourceType: 'AI_SYSTEM', sourceId: sys.id, concern: 'Trigger check concern.', priority: 'LOW',
    priorityRationale: 'Fixture only', declaredOwner: 'Synthetic Lead', targetReviewDate: '2026-12-30', ...sysScope(sys.id), ...ACT, submissionKey: key() })).subjectId;
  must(a.gom.create('actions', { sourceKind: 'ESCALATION', sourceId: tesc, description: 'Trigger check action', declaredOwner: 'Synthetic Lead', dueDate: '2026-12-31', ...ACT, submissionKey: key() }));
  a.store.close();
  const triggers = new Set(raw(path, "SELECT name FROM sqlite_master WHERE type = 'trigger'").map((/** @type {any} */ r) => r.name));
  for (const t of OPERATING_MODEL_TABLES) {
    assert.ok(triggers.has(`${t}_no_delete`), `${t} has a no-delete trigger`);
    assert.ok(raw(path, `SELECT count(*) AS n FROM ${t}`)[0].n > 0, `${t} holds a row, so the delete check is not vacuous`);
  }
  const refused = (/** @type {string} */ sql) => assert.throws(() => exec(path, sql), /retained|identity|read-only|keeps|immutable|constraint/i, sql);
  for (const t of OPERATING_MODEL_TABLES) refused(`DELETE FROM ${t}`);
  refused("UPDATE gom_role_revisions SET title = 'Tampered'");
  refused("UPDATE gom_outcomes SET rationale = 'Tampered'");
  refused("UPDATE gom_outcomes SET authorization_effect = 'GRANTED'");
  refused("UPDATE gom_references SET source_revision_at_link = 'r9'");
  refused("UPDATE gom_events SET summary = 'Tampered'");
  refused(`UPDATE gom_roles SET scope_key = 'ENTERPRISE', scope_system_id = NULL WHERE role_id = '${role}'`);
  refused(`UPDATE gom_roles SET current_revision = current_revision + 5 WHERE role_id = '${role}'`);
  refused(`UPDATE gom_sessions SET status = 'PLANNED', current_revision = current_revision + 1 WHERE session_id = '${sid}'`);
  refused("DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%'");
  assert.equal(raw(path, 'SELECT count(*) AS n FROM gom_outcomes')[0].n, 1);
});
