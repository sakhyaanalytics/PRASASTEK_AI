import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { INCIDENT_MANAGEMENT_TABLES } from '../server/adapters/sqliteIncidentManagementOps.mjs';
import { OPERATING_MODEL_TABLES } from '../server/adapters/sqliteOperatingModelOps.mjs';
import { THIRD_PARTY_RISK_TABLES } from '../server/adapters/sqliteThirdPartyRiskOps.mjs';
import { REGULATORY_CROSSWALK_TABLES } from '../server/adapters/sqliteRegulatoryCrosswalkOps.mjs';
import { AI_LINEAGE_TABLES } from '../server/adapters/sqliteAiLineageOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createEvidenceService } from '../server/application/evidenceService.mjs';
import { createAiLineageService } from '../server/application/aiLineageService.mjs';
import { createThirdPartyRiskService } from '../server/application/thirdPartyRiskService.mjs';
import { TPR_ERROR_CATALOG as E, QUESTIONNAIRE_VERSION } from '../server/contracts/thirdPartyRiskContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { key, supplierBody, offeringBody, dependencyBody, assessmentContent, requiredEvidence, evidenceBody, systemBody } from './helpers/thirdPartyRiskFixtures.mjs';

// QUICKWIN-22 — third-party AI risk persistence against a real registry SQLite file: QUICKWIN-21 → 22 additive migration
// (every earlier row, rule version, sequence, index and trigger preserved), an injected migration failure that rolls back
// completely, database-level immutability of revisions / assessment history, conservative dedupe, reference validation
// (offering ↔ supplier, QW21 lineage component, QW14 evidence admissibility), cycle refusal, the GMR-TPR-001..005 alert
// lifecycle on the existing QUICKWIN-16 engine (acknowledge ≠ clear, suspended ≠ cleared, no false clearance, fail
// closed on a tampered assessment) and close / reopen recovery. Synthetic data only.

const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
const sha = (t) => createHash('sha256').update(t).digest('hex');
const must = (o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 700)); return o; };
const err = (o, e) => { assert.equal(o.ok, false, JSON.stringify(o).slice(0, 300)); assert.equal(o.error.code, e.code, JSON.stringify(o).slice(0, 500)); return o; };

/** @param {string} path @param {{ today?: string, failMigration?: boolean }} [o] */
function setup(path, o = {}) {
  let today = o.today ?? '2026-12-06';
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500, thirdPartyOptions: { today: () => today, failMigration: o.failMigration } });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const monitoring = createGovernanceMonitoringService({ store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now: () => new Date() });
  const after = () => { const r = monitoring.evaluate('MANUAL'); return r.ok ? { triggered: true, newAlerts: r.run.newAlerts, clearedAlerts: r.run.clearedAlerts } : { triggered: false }; };
  const evidence = createEvidenceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), findAssessment: () => ({ ok: true, record: null }), latestAssessment: () => ({ ok: true, record: null }) });
  const lin = createAiLineageService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: (t) => sha(t), generateUuid: randomUUID, now: () => new Date(), latestAssessment: () => ({ ok: true, record: null }), findAssessment: () => ({ ok: true, record: null }), onLineageRecorded: after });
  const tpr = createThirdPartyRiskService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: (t) => sha(t), generateUuid: randomUUID, now: () => new Date(), onThirdPartyRecorded: after });
  return { store, registry, monitoring, evidence, lin, tpr, setToday: (/** @type {string} */ d) => { today = d; } };
}
const register = (registry, name) => must(registry.register(systemBody(name))).record;
const upload = (evidence, id, title) => must(evidence.create(id, evidenceBody(title))).record;
const tprAlerts = (store) => store.listAlerts().alerts.filter((a) => a.category === 'THIRD_PARTY_RISK');
const activeOf = (store, ruleId) => tprAlerts(store).filter((a) => a.ruleId === ruleId && a.conditionState === 'ACTIVE');
/** Supplier + offering + mandatory dependency on one system. */
function chain(a, sysId, depOver = {}, supOver = {}) {
  const sup = must(a.tpr.registerSupplier(supplierBody(supOver))).supplier;
  const off = must(a.tpr.registerOffering(sup.supplierId, offeringBody())).offering;
  const dep = must(a.tpr.declareDependency(sysId, dependencyBody(sup.supplierId, off.offeringId, depOver))).dependency;
  return { sup, off, dep };
}

function downgradeToQw21(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const qw21 = ddl.replaceAll(",'OPERATING_MODEL_RECORD'", '').replaceAll(",'GOVERNANCE_OPERATING_MODEL'", '').replaceAll(",'INCIDENT_RECORD'", '').replaceAll(",'INCIDENT_MANAGEMENT'", '').replaceAll(",'REGULATORY_CROSSWALK_RECORD'", '').replaceAll(",'REGULATORY_TRACEABILITY'", '').replaceAll(",'THIRD_PARTY_RECORD'", '').replaceAll(",'THIRD_PARTY_RISK'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v21');
  assert.notEqual(qw21, ddl);
  const tpr = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'tpr_%'").map((r) => r.name);
  assert.deepEqual([...tpr].sort(), [...THIRD_PARTY_RISK_TABLES].sort());
  // QUICKWIN-23: nor the regulatory crosswalk tables / GMR-REG rule versions.
  const rcw = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'rcw_%'").map((r) => r.name);
  const inc = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inc_%'").map((r) => r.name);
  assert.deepEqual([...inc].sort(), [...INCIDENT_MANAGEMENT_TABLES].sort());
  assert.deepEqual([...rcw].sort(), [...REGULATORY_CROSSWALK_TABLES].sort());
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw21}; INSERT INTO governance_alerts_v21 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v21 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${[...inc, ...rcw, ...tpr].map((t) => `DROP TABLE ${t};`).join(' ')}
    ${OPERATING_MODEL_TABLES.map((t) => `DROP TABLE ${t};`).join(' ')} /* QUICKWIN-25 gom_ tables are not part of the older database */
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%' OR rule_id LIKE 'GMR-TPR-%' OR rule_id LIKE 'GMR-REG-%' OR rule_id LIKE 'GMR-INC-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'AI_LINEAGE'/); assert.doesNotMatch(after, /THIRD_PARTY|REGULATORY/);
}
/** Real QW14 evidence, a QW21 component + mandatory relationship (GMR-LIN alert) and one acknowledgment. */
function seedQw21(a) {
  const sys = register(a.registry, 'QW21 Migration Fixture');
  const ev = upload(a.evidence, sys.id, 'Lineage runbook');
  const comp = must(a.lin.registerComponent(sys.id, { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: 'Synthetic hosted model', description: 'Synthetic external dependency',
    provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team', submissionKey: key() })).component;
  must(a.lin.declareRelationship(sys.id, { relationshipType: 'DEPENDS_ON', sourceKey: `AI_SYSTEM:${sys.id}`, targetKey: comp.componentKey, mandatory: true, provenanceType: 'USER_DECLARED', provenanceDescription: 'Mandatory synthetic dependency', submissionKey: key() }));
  const al = a.store.listAlerts().alerts.find((x) => x.category === 'AI_LINEAGE' && x.conditionState === 'ACTIVE');
  must(a.monitoring.acknowledge(al.alertId, { note: 'Investigating before the QW22 upgrade', expectedRevision: al.revision, submissionKey: key() }));
  return { sys, ev, comp, al };
}

test('QUICKWIN-21 database migrates additively: QW14 evidence, QW21 lineage, alerts, acknowledgments, rules, sequences, indexes and triggers preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const s = seedQw21(a);
  a.store.close();
  downgradeToQw21(path);
  const T = ['registered_ai_systems', 'evidence_records', 'evidence_events', 'governance_alerts', 'governance_alert_events', 'governance_monitoring_runs', ...AI_LINEAGE_TABLES];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const rulesBefore = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.equal(rulesBefore.length, 32);
  const seqBefore = raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'tpr_%' AND name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name");
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name NOT LIKE 'tpr_%' AND tbl_name NOT LIKE 'rcw_%' AND tbl_name NOT LIKE 'inc_%' AND tbl_name NOT LIKE 'gom_%' ORDER BY name");
  const objectsBefore = objects();

  const b = setup(path); // QUICKWIN-22 opens the QUICKWIN-21 database
  assert.equal(b.store.status().available, true);
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], `${t} preserved row-for-row`);
  const rulesAfter = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.deepEqual(rulesAfter.slice(0, 32), rulesBefore, 'the 32 earlier rule versions are untouched');
  assert.deepEqual(rulesAfter.slice(32).map((r) => r.rule_id), ['GMR-TPR-001', 'GMR-TPR-002', 'GMR-TPR-003', 'GMR-TPR-004', 'GMR-TPR-005', 'GMR-REG-001', 'GMR-REG-002', 'GMR-REG-003', 'GMR-REG-004', 'GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003', 'GMR-OPS-001', 'GMR-OPS-002', 'GMR-OPS-003', 'GMR-OPS-004']); // QUICKWIN-25 appends GMR-OPS
  assert.deepEqual(raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'tpr_%' AND name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name"), seqBefore, 'sequences preserved');
  assert.deepEqual(objects(), objectsBefore, 'indexes and triggers preserved');
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(ddl, /'THIRD_PARTY_RISK'/); assert.match(ddl, /'THIRD_PARTY_RECORD'/);
  assert.deepEqual(raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'tpr_%' ORDER BY name").map((r) => r.name), [...THIRD_PARTY_RISK_TABLES].sort());
  assert.deepEqual(raw(path, 'SELECT questionnaire_version FROM tpr_questionnaire_versions').map((r) => r.questionnaire_version), [QUESTIONNAIRE_VERSION]);
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  assert.equal(raw(path, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
  assert.equal(b.store.listAlerts().alerts.find((x) => x.alertId === s.al.alertId)?.acknowledgment, 'ACKNOWLEDGED', 'the acknowledged lineage alert survives');
  // the migrated database accepts third-party records and alerts next to the preserved ones
  const c = chain(b, s.sys.id);
  assert.equal(activeOf(b.store, 'GMR-TPR-001').length, 1);
  assert.equal(c.dep.lineageComponentId, null);
  b.store.close();
  const d = setup(path); // idempotent re-open
  assert.equal(raw(path, 'SELECT count(*) AS n FROM governance_monitoring_rules')[0].n, 48); // QUICKWIN-24: +3 GMR-INC; QUICKWIN-25: +4 GMR-OPS
  assert.equal(raw(path, 'SELECT count(*) AS n FROM tpr_questionnaire_versions')[0].n, 1);
  d.store.close();
});

test('an injected QUICKWIN-22 migration failure rolls back completely: no tpr table, rule or CHECK change remains; the next open succeeds', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  seedQw21(a);
  a.store.close();
  downgradeToQw21(path);
  const T = ['registered_ai_systems', 'evidence_records', 'governance_alerts', 'governance_alert_events', 'governance_monitoring_rules', 'governance_monitoring_runs', ...AI_LINEAGE_TABLES];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const objectsBefore = raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY type, name');
  let available;
  try { const s = createSqliteSystemRegistryStore({ filePath: path, capacity: 500, thirdPartyOptions: { failMigration: true } }); available = s.status().available; s.close(); } catch { available = false; }
  assert.equal(available, false, 'the store reports unavailable instead of running half-migrated');
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], `${t} unchanged after the failed migration`);
  assert.deepEqual(raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY type, name'), objectsBefore, 'no table, index, trigger or rule row of the failed migration remains');
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'tpr_%'")[0].n, 0);
  const b = setup(path);
  assert.equal(b.store.status().available, true);
  assert.equal(raw(path, "SELECT count(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-TPR-%'")[0].n, 5);
  b.store.close();
});

test('suppliers: conservative dedupe, aliases never merge, revision history, retirement is final, stale / no-change / replay / conflict', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const body = supplierBody({ name: 'Synthetic Example AI', declaredAliases: ['Synthetic EAI'] });
  const s = must(a.tpr.registerSupplier(body));
  assert.equal(s.status, 201); assert.equal(s.supplier.revision ?? s.supplier.currentRevision, 1);
  assert.equal(s.supplier.verification, 'NOT_VERIFIED'); assert.equal(s.supplier.actorVerification, 'unverified'); assert.equal(s.supplier.recordedBy, null);
  // idempotent replay and conflicting reuse
  assert.equal(must(a.tpr.registerSupplier(body)).replayed, true);
  err(a.tpr.registerSupplier({ ...body, description: 'A different fictional description.' }), E.SUBMISSION_CONFLICT);
  // normalized duplicates (case / whitespace / NFKC) are refused with the existing id; punctuation / legal form are distinct
  const dup = err(a.tpr.registerSupplier(supplierBody({ name: '  synthetic   EXAMPLE ai ' })), E.DUPLICATE_SUPPLIER);
  assert.equal(dup.existingId, s.supplier.supplierId);
  err(a.tpr.registerSupplier(supplierBody({ name: 'Ｓynthetic Example AI' })), E.DUPLICATE_SUPPLIER); // full-width S (NFKC)
  const inc = must(a.tpr.registerSupplier(supplierBody({ name: 'Synthetic Example AI Inc.' })));
  assert.notEqual(inc.supplier.supplierId, s.supplier.supplierId, 'a legal-form suffix is a separate registration (never merged)');
  // an alias match is only an advisory
  const al = must(a.tpr.registerSupplier(supplierBody({ name: 'Synthetic EAI' })));
  assert.deepEqual(al.aliasAdvisories.map((x) => [x.supplierId, x.merged]), [[s.supplier.supplierId, false]]);
  assert.equal(must(a.tpr.listSuppliers(new URLSearchParams())).total, 3);
  // revisions
  const id = s.supplier.supplierId;
  err(a.tpr.reviseSupplier(id, { changes: { criticality: 'LOW' }, expectedRevision: 2, changeReason: 'Synthetic stale revision', submissionKey: key() }), E.STALE_REVISION);
  err(a.tpr.reviseSupplier(id, { changes: { criticality: 'HIGH' }, expectedRevision: 1, changeReason: 'Synthetic no change', submissionKey: key() }), E.NO_CHANGE);
  err(a.tpr.reviseSupplier(id, { changes: { name: 'Synthetic Example AI Inc.' }, expectedRevision: 1, changeReason: 'Synthetic rename collision', submissionKey: key() }), E.DUPLICATE_SUPPLIER);
  const r2 = must(a.tpr.reviseSupplier(id, { changes: { criticality: 'CRITICAL', relationshipStatus: 'UNDER_REVIEW' }, expectedRevision: 1, changeReason: 'Synthetic criticality change', submissionKey: key() }));
  assert.equal(r2.supplier.currentRevision, 2); assert.equal(r2.supplier.criticality, 'CRITICAL');
  const ret = must(a.tpr.reviseSupplier(id, { changes: { relationshipStatus: 'RETIRED' }, expectedRevision: 2, changeReason: 'Synthetic exit completed', submissionKey: key() }));
  assert.equal(ret.retired, true);
  err(a.tpr.reviseSupplier(id, { changes: { relationshipStatus: 'ACTIVE' }, expectedRevision: 3, changeReason: 'Synthetic re-activation', submissionKey: key() }), E.INVALID_TRANSITION);
  err(a.tpr.registerOffering(id, offeringBody()), E.SUPPLIER_RETIRED);
  const d = must(a.tpr.supplierDetail(id));
  assert.deepEqual(d.revisions.map((r) => [r.revision, r.eventType]), [[3, 'RETIRED'], [2, 'REVISED'], [1, 'RECORDED']]);
  a.store.close();
});

test('database triggers: revision history, assessment revisions and evidence links are never updated or deleted; retired pointers never re-activate', () => {
  const env = tempRegistryEnv(); const path = env.AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const ev = upload(a.evidence, sys.id);
  const c = chain(a, sys.id);
  const asm = must(a.tpr.recordAssessment(sys.id, { dependencyId: c.dep.dependencyId, ...assessmentContent({ evidence: requiredEvidence([ev.evidenceId]) }), submissionKey: key() })).assessment;
  must(a.tpr.reviseSupplier(c.sup.supplierId, { changes: { relationshipStatus: 'RETIRED' }, expectedRevision: 1, changeReason: 'Synthetic retirement', submissionKey: key() }));
  a.store.close();
  const refused = (sql) => assert.throws(() => exec(path, sql), /retained unchanged|never re-activated|keeps its identity/, sql);
  refused(`UPDATE tpr_supplier_revisions SET name = 'Tampered' WHERE supplier_id = '${c.sup.supplierId}'`);
  refused(`DELETE FROM tpr_supplier_revisions WHERE supplier_id = '${c.sup.supplierId}'`);
  refused(`UPDATE tpr_assessment_revisions SET review_disposition = 'REVIEWED_NO_FURTHER_ACTION_RECORDED' WHERE assessment_id = '${asm.assessmentId}'`);
  refused(`DELETE FROM tpr_assessment_revisions WHERE assessment_id = '${asm.assessmentId}'`);
  refused(`UPDATE tpr_evidence_links SET link_reason = 'x' WHERE assessment_id = '${asm.assessmentId}'`);
  refused(`DELETE FROM tpr_assessments WHERE assessment_id = '${asm.assessmentId}'`);
  refused(`UPDATE tpr_questionnaire_versions SET questionnaire = '{}'`);
  refused(`UPDATE tpr_suppliers SET relationship_status = 'ACTIVE', current_revision = current_revision + 1 WHERE supplier_id = '${c.sup.supplierId}'`);
  refused(`UPDATE tpr_dependencies SET system_id = 'AIS-000000000000' WHERE dependency_id = '${c.dep.dependencyId}'`);
  assert.throws(() => exec(path, `INSERT INTO tpr_supplier_revisions (supplier_id, revision, event_type, name, normalized_name, classification, service_role, description, relationship_owner, relationship_status, criticality,
    declared_aliases, subprocessor_disclosure, provenance_type, provenance_description, change_reason, recorded_at, recorded_by, actor_verification) VALUES ('${c.sup.supplierId}', 9, 'REVISED', 'n', 'n', 'OTHER_DECLARED', 'r', 'd', 'o',
    'ACTIVE', 'LOW', '[]', 'UNKNOWN', 'USER_DECLARED', 'p', 'c', 'x', 'someone', 'verified')`), /CHECK constraint failed/, 'a verified actor is refused by the schema');
  // a dependency whose offering belongs to another supplier is refused by the schema too
  const other = raw(path, 'SELECT offering_id FROM tpr_offerings')[0].offering_id;
  assert.throws(() => exec(path, `INSERT INTO tpr_dependencies (dependency_id, system_id, supplier_id, offering_id, current_revision, dependency_status, created_at, updated_at)
    VALUES ('TPD-0000000000000001', '${sys.id}', 'TPS-0000000000000001', '${other}', 1, 'ACTIVE', 'x', 'x')`), /recorded under the dependency supplier|FOREIGN KEY/);
});

test('offerings, dependencies and references: mismatch, duplicates, retired records, QW21 component and QW14 evidence admissibility, fixture / retired system', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry); const other = register(a.registry);
  const supA = must(a.tpr.registerSupplier(supplierBody())).supplier;
  const supB = must(a.tpr.registerSupplier(supplierBody())).supplier;
  const offA = must(a.tpr.registerOffering(supA.supplierId, offeringBody({ name: 'Synthetic Embeddings' }))).offering;
  err(a.tpr.registerOffering(supA.supplierId, offeringBody({ name: 'synthetic  embeddings' })), E.DUPLICATE_OFFERING);
  const offB = must(a.tpr.registerOffering(supB.supplierId, offeringBody({ name: 'Synthetic Embeddings' }))).offering; // same name under another supplier is fine
  err(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offB.offeringId)), E.OFFERING_SUPPLIER_MISMATCH);
  err(a.tpr.declareDependency(sys.id, dependencyBody('TPS-FFFFFFFFFFFFFFFF', offA.offeringId)), E.SUPPLIER_NOT_FOUND);
  err(a.tpr.declareDependency('AI-001', dependencyBody(supA.supplierId, offA.offeringId)), E.FIXTURE_READ_ONLY);
  err(a.tpr.declareDependency('AIS-FFFFFFFFFFFF', dependencyBody(supA.supplierId, offA.offeringId)), E.NOT_FOUND);
  // QW21 association: only an ACTIVE external declared component of THIS system — never by name
  const comp = must(a.lin.registerComponent(sys.id, { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: supA.name, description: 'Synthetic external dependency',
    provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team', submissionKey: key() })).component;
  const foreign = must(a.lin.registerComponent(other.id, { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: 'Foreign component', description: 'Synthetic external dependency',
    provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team', submissionKey: key() })).component;
  const cands = must(a.tpr.lineageCandidates(sys.id, new URLSearchParams())).candidates;
  assert.deepEqual(cands.map((x) => x.componentId), [comp.componentId]);
  err(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offA.offeringId, { lineageComponentId: foreign.componentId })), E.LINEAGE_REFERENCE_INVALID);
  err(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offA.offeringId, { lineageComponentId: 'LCM-0000000000000000' })), E.LINEAGE_REFERENCE_INVALID);
  // QW14 evidence on the dependency: same system and admissible only
  const evOther = upload(a.evidence, other.id, 'Foreign statement');
  const evW = upload(a.evidence, sys.id, 'To be withdrawn');
  must(a.evidence.update(sys.id, evW.evidenceId, { status: 'WITHDRAWN', reason: 'Synthetic withdrawal', expectedRevision: 1, submissionKey: key() }));
  err(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offA.offeringId, { evidenceId: evOther.evidenceId })), E.EVIDENCE_NOT_FOUND);
  err(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offA.offeringId, { evidenceId: evW.evidenceId })), E.EVIDENCE_NOT_ADMISSIBLE);
  const evidenceRowsBefore = raw(path, 'SELECT * FROM evidence_records ORDER BY rowid');
  const lineageRowsBefore = raw(path, 'SELECT * FROM ai_lineage_components ORDER BY rowid');
  const dep = must(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offA.offeringId, { lineageComponentId: comp.componentId }))).dependency;
  assert.equal(dep.lineageComponentId, comp.componentId); assert.equal(dep.runtimeConfirmation, 'NOT_CONFIRMED');
  err(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offA.offeringId)), E.DUPLICATE_DEPENDENCY);
  assert.deepEqual(raw(path, 'SELECT * FROM evidence_records ORDER BY rowid'), evidenceRowsBefore, 'QW14 evidence rows are read, never modified');
  assert.deepEqual(raw(path, 'SELECT * FROM ai_lineage_components ORDER BY rowid'), lineageRowsBefore, 'QW21 lineage rows are read, never modified');
  // retiring the dependency frees the slot; a retired dependency is never re-activated
  must(a.tpr.reviseDependency(sys.id, dep.dependencyId, { changes: { dependencyStatus: 'RETIRED_RECORDED' }, expectedRevision: 1, changeReason: 'Synthetic retirement', submissionKey: key() }));
  err(a.tpr.reviseDependency(sys.id, dep.dependencyId, { changes: { dependencyStatus: 'ACTIVE' }, expectedRevision: 2, changeReason: 'Synthetic re-activation', submissionKey: key() }), E.INVALID_TRANSITION);
  must(a.tpr.declareDependency(sys.id, dependencyBody(supA.supplierId, offA.offeringId)));
  // a retired offering cannot be newly depended on
  must(a.tpr.reviseOffering(supB.supplierId, offB.offeringId, { changes: { offeringStatus: 'RETIRED' }, expectedRevision: 1, changeReason: 'Synthetic offering retired', submissionKey: key() }));
  err(a.tpr.declareDependency(sys.id, dependencyBody(supB.supplierId, offB.offeringId)), E.OFFERING_RETIRED);
  // a retired AI system is read-only
  const ret = register(a.registry);
  must(a.registry.change(ret.id, 'LIFECYCLE', { lifecycleStage: 'RETIRED', reason: 'Synthetic retirement for QW22 tests', expectedRevision: 1, submissionKey: key() }));
  err(a.tpr.declareDependency(ret.id, dependencyBody(supA.supplierId, offA.offeringId)), E.RETIRED);
  must(a.tpr.overview(ret.id)); // still readable
  a.store.close();
});

test('subprocessors: self reference and declared cycles refused; unresolved declared names reported as unresolved; impact is bounded and cycle-safe', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const [A, B, C] = [0, 1, 2].map(() => must(a.tpr.registerSupplier(supplierBody())).supplier);
  const sp = (from, to, over = {}) => a.tpr.declareSubprocessor(from.supplierId, { subprocessorSupplierId: to?.supplierId, role: 'INFRASTRUCTURE_HOSTING', basis: 'SUPPLIER_DISCLOSURE_DECLARED',
    basisDescription: 'Synthetic subprocessor disclosure statement.', provenanceType: 'USER_DECLARED', submissionKey: key(), ...over });
  err(sp(A, A), E.SELF_REFERENCE);
  must(sp(A, B)); must(sp(B, C));
  err(sp(A, B), E.DUPLICATE_SUBPROCESSOR);
  const cyc = err(sp(C, A), E.CYCLE_REFUSED);
  assert.deepEqual(cyc.cycle, [C.supplierId, A.supplierId, B.supplierId, C.supplierId]);
  const un = must(sp(A, null, { subprocessorSupplierId: undefined, declaredName: 'Synthetic Unregistered Host' }));
  assert.equal(un.unresolved, true); assert.equal(un.subprocessor.resolution, 'UNRESOLVED_DECLARED_NAME');
  // impact: a system depending on A is potentially affected by C (A → B → C), via declared subprocessors only
  const sys = register(a.registry);
  const offA = must(a.tpr.registerOffering(A.supplierId, offeringBody())).offering;
  must(a.tpr.declareDependency(sys.id, dependencyBody(A.supplierId, offA.offeringId)));
  const imp = must(a.tpr.impact(C.supplierId, new URLSearchParams())).impact;
  assert.deepEqual(imp.potentiallyAffectedSystems.map((s) => s.systemId), [sys.id]);
  assert.equal(imp.potentiallyAffectedSystems[0].paths[0].basis, 'VIA_DECLARED_SUBPROCESSOR'); assert.equal(imp.potentiallyAffectedSystems[0].paths[0].depth, 2);
  assert.equal(imp.directSystems, 0); assert.equal(imp.indirectOnlySystems, 1);
  assert.match(imp.statement, /No outage/);
  assert.deepEqual(must(a.tpr.impact(A.supplierId, new URLSearchParams())).impact.unresolvedDeclaredSubprocessors, [un.subprocessor.subprocessorId]);
  a.store.close();
});

test('assessments: evidence admissibility at write, immutable pinned revisions, live evidence states, currency, documented indicators, digest re-verification', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry); const other = register(a.registry);
  const ev = upload(a.evidence, sys.id, 'Supplier security statement');
  const foreign = upload(a.evidence, other.id, 'Foreign statement');
  const c = chain(a, sys.id, { dataUseContext: 'CONFIDENTIAL_BUSINESS_DATA' });
  const rec = (content) => a.tpr.recordAssessment(sys.id, { dependencyId: c.dep.dependencyId, ...content, submissionKey: key() });
  err(rec(assessmentContent({ evidence: requiredEvidence([foreign.evidenceId]) })), E.EVIDENCE_NOT_FOUND);
  err(rec(assessmentContent({ evidence: requiredEvidence([ev.evidenceId]), links: [{ evidenceId: ev.evidenceId, linkReason: 'Synthetic statement past its declared expiry.', declaredExpiresOn: '2026-01-31' }] })), E.EVIDENCE_NOT_ADMISSIBLE);
  err(rec({ ...assessmentContent(), questionnaireVersion: 'tpr-dd-2020.01-v0' }), E.QUESTIONNAIRE_VERSION_NOT_CURRENT);
  const first = must(rec(assessmentContent({ evidence: requiredEvidence([ev.evidenceId]), answers: { 'TPR-SUB-02': 'UNKNOWN' }, controls: { 'TPC-EXIT': 'NOT_DOCUMENTED' } }))).assessment;
  err(rec(assessmentContent()), E.ASSESSMENT_EXISTS);
  const L = first.latest;
  assert.equal(L.integrity, 'VERIFIED'); assert.equal(L.pinned.questionnaireVersion, QUESTIONNAIRE_VERSION); assert.equal(L.pinned.dependencyRevision, 1);
  assert.equal(L.evidenceLinks[0].liveState, 'AVAILABLE'); assert.equal(L.evidenceLinks[0].claimVerification, 'NOT_VERIFIED');
  assert.equal(L.exposure.assessmentCompleteness.level, 'COMPLETE_RECORDED'); assert.equal(L.exposure.assessmentCompleteness.unknownCount, 1);
  assert.equal(L.exposure.dimensions.dataSensitivity.level, 'ELEVATED_RECORDED_EXPOSURE');
  assert.equal(L.exposure.dimensions.dependencyCriticality.level, 'HIGH_RECORDED_EXPOSURE');
  assert.equal(L.exposure.dimensions.exitPortability.level, 'HIGH_RECORDED_EXPOSURE', 'TPC-EXIT not documented and no alternative declared');
  assert.equal(L.exposure.dimensions.subprocessorVisibility.level, 'HIGH_RECORDED_EXPOSURE', '1 of 2 SUB questions uncertain (2 × 1 ≥ 2)');
  assert.equal(L.currency.currency, 'CURRENT_RECORDED');
  assert.ok(!('score' in L.exposure) && !('riskScore' in L.exposure), 'no composite score');
  assert.match(L.dispositionEffect, /not supplier approval/);
  // revision 2 with a reason; the first revision stays immutable and retrievable
  const r2 = must(a.tpr.reviseAssessment(sys.id, first.assessmentId, { ...assessmentContent({ evidence: requiredEvidence([ev.evidenceId]) }), expectedRevision: 1, revisionReason: 'Synthetic follow-up answers', materialChange: true, submissionKey: key() })).assessment;
  assert.equal(r2.currentRevision, 2); assert.equal(r2.latest.materialChange, true);
  err(a.tpr.reviseAssessment(sys.id, first.assessmentId, { ...assessmentContent({ evidence: requiredEvidence([ev.evidenceId]) }), expectedRevision: 2, revisionReason: 'Synthetic identical resubmission', submissionKey: key() }), E.NO_CHANGE);
  err(a.tpr.reviseAssessment(sys.id, first.assessmentId, { ...assessmentContent(), expectedRevision: 1, revisionReason: 'Synthetic stale revision', submissionKey: key() }), E.STALE_REVISION);
  const h1 = must(a.tpr.assessmentRevision(sys.id, first.assessmentId, '1')).revision;
  assert.equal(h1.contentSha256, L.contentSha256); assert.equal(h1.gaps.unknownResponses[0], 'TPR-SUB-02');
  err(a.tpr.assessmentRevision(sys.id, first.assessmentId, '9'), E.REVISION_NOT_FOUND);
  err(a.tpr.assessmentDetail(other.id, first.assessmentId), E.ASSESSMENT_NOT_FOUND);
  // a material dependency revision → CONTEXT_CHANGED (the assessment keeps its pinned revision)
  must(a.tpr.reviseDependency(sys.id, c.dep.dependencyId, { changes: { dataUseContext: 'PERSONAL_DATA_DECLARED' }, expectedRevision: 1, changeReason: 'Synthetic data scope change', submissionKey: key() }));
  const ad = must(a.tpr.assessmentDetail(sys.id, first.assessmentId));
  assert.equal(ad.latest.currency.currency, 'CONTEXT_CHANGED'); assert.deepEqual(ad.latest.currency.contextChanges, ['dependency r1→r2']);
  assert.equal(ad.latest.pinnedDependencyAttributes.dataUseContext, 'CONFIDENTIAL_BUSINESS_DATA', 'indicators use the pinned dependency revision');
  // withdrawn evidence becomes unavailable live; never silently valid again
  must(a.evidence.update(sys.id, ev.evidenceId, { status: 'WITHDRAWN', reason: 'Synthetic withdrawal', expectedRevision: 1, submissionKey: key() }));
  const w = must(a.tpr.assessmentDetail(sys.id, first.assessmentId)).latest;
  assert.equal(w.evidenceLinks[0].liveState, 'WITHDRAWN'); assert.equal(w.evidenceLinks[0].statusAtRecord, 'SUBMITTED');
  assert.ok(w.answerStates.filter((s) => s.evidenceAdequacy === 'EVIDENCE_UNAVAILABLE').length >= 8);
  // tampering with stored content is detected (digest re-verification) and not derived
  a.store.close();
  exec(path, `DROP TRIGGER tpr_assessment_revisions_no_update; UPDATE tpr_assessment_revisions SET content = replace(content, 'Synthetic Assessor', 'Tampered Assessor') WHERE assessment_id = '${first.assessmentId}' AND revision = 2;`);
  const b = setup(path);
  const t = must(b.tpr.assessmentDetail(sys.id, first.assessmentId)).latest;
  assert.equal(t.integrity, 'DIGEST_MISMATCH'); assert.equal(t.derivable, false); assert.equal(t.content, null);
  b.store.close();
});

test('GMR-TPR-001..004 on the QUICKWIN-16 engine: raise, acknowledge ≠ clear, suspended ≠ cleared, missing information never clears, compatible observation clears', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path, { today: '2026-12-06' });
  const sys = register(a.registry);
  const ev = upload(a.evidence, sys.id);
  // GMR-TPR-001: mandatory dependency without assessment
  const c = chain(a, sys.id);
  const t1 = activeOf(a.store, 'GMR-TPR-001');
  assert.equal(t1.length, 1); assert.equal(t1[0].sourceType, 'THIRD_PARTY_RECORD'); assert.equal(t1[0].sourceRecordId, c.dep.dependencyId); assert.equal(t1[0].severity, 'WARNING');
  assert.equal(t1[0].context.supplierVerification, 'NOT_VERIFIED');
  must(a.monitoring.acknowledge(t1[0].alertId, { note: 'Synthetic triage', expectedRevision: t1[0].revision, submissionKey: key() }));
  must(a.monitoring.evaluate('MANUAL'));
  assert.equal(activeOf(a.store, 'GMR-TPR-001')[0].acknowledgment, 'ACKNOWLEDGED', 'acknowledging does not clear');
  // making it optional does not clear an active alert (suspended)
  must(a.tpr.reviseDependency(sys.id, c.dep.dependencyId, { changes: { requirement: 'OPTIONAL' }, expectedRevision: 1, changeReason: 'Synthetic downgrade', submissionKey: key() }));
  assert.equal(activeOf(a.store, 'GMR-TPR-001').length, 1);
  assert.equal(must(a.tpr.monitoringStatus(sys.id)).conditions.find((x) => x.kind === 'DEPENDENCY').suspended, true);
  // a new OPTIONAL dependency without assessment never raises
  const c2 = chain(a, sys.id, { requirement: 'OPTIONAL', materiality: 'LOW' });
  assert.equal(activeOf(a.store, 'GMR-TPR-001').length, 1);
  // GMR-TPR-002 / 004: affirmative required answers without evidence; NOT_DOCUMENTED control on a material dependency
  must(a.tpr.reviseDependency(sys.id, c.dep.dependencyId, { changes: { requirement: 'MANDATORY' }, expectedRevision: 2, changeReason: 'Synthetic re-upgrade', submissionKey: key() }));
  const asm = must(a.tpr.recordAssessment(sys.id, { dependencyId: c.dep.dependencyId, ...assessmentContent({ controls: { 'TPC-DPA': 'NOT_DOCUMENTED' }, over: { nextReassessmentDate: '2026-12-31' } }), submissionKey: key() })).assessment;
  assert.equal(tprAlerts(a.store).find((x) => x.alertId === t1[0].alertId).conditionState, 'CLEARED', 'GMR-TPR-001 clears once an assessment is recorded');
  const t2 = activeOf(a.store, 'GMR-TPR-002'); const t4 = activeOf(a.store, 'GMR-TPR-004');
  assert.equal(t2.length, 1); assert.equal(t2[0].sourceRecordId, asm.assessmentId);
  assert.ok(t2[0].context.evidenceProblems.some((p) => p.questionId === 'TPR-SEC-01' && p.problem === 'EVIDENCE_NOT_LINKED'));
  assert.equal(t4.length, 1); assert.equal(t4[0].context.controlId, 'TPC-DPA');
  assert.equal(activeOf(a.store, 'GMR-TPR-003').length, 0, 'next reassessment date not yet passed');
  // a revision that leaves the control NOT_EVALUATED (omitted) never clears GMR-TPR-004; evidence linked clears GMR-TPR-002
  must(a.tpr.reviseAssessment(sys.id, asm.assessmentId, { ...assessmentContent({ evidence: requiredEvidence([ev.evidenceId]), omitControls: ['TPC-DPA'], over: { nextReassessmentDate: '2026-12-31' } }),
    expectedRevision: 1, revisionReason: 'Synthetic evidence linked', submissionKey: key() }));
  assert.equal(activeOf(a.store, 'GMR-TPR-002').length, 0, 'every required evidence reference is now linked and AVAILABLE');
  assert.equal(activeOf(a.store, 'GMR-TPR-004').length, 1, 'an undeclared (NOT_EVALUATED) control never clears a recorded gap');
  assert.equal(must(a.tpr.monitoringStatus(sys.id)).conditions.find((x) => x.kind === 'CONTROL').suspended, true);
  // withdrawn evidence re-raises GMR-TPR-002 (never silently valid)
  must(a.evidence.update(sys.id, ev.evidenceId, { status: 'WITHDRAWN', reason: 'Synthetic withdrawal', expectedRevision: 1, submissionKey: key() }));
  must(a.monitoring.evaluate('MANUAL'));
  const t2b = activeOf(a.store, 'GMR-TPR-002');
  assert.equal(t2b.length, 1); assert.ok(t2b[0].context.evidenceProblems.some((p) => p.evidenceId === ev.evidenceId && p.state === 'WITHDRAWN'));
  // GMR-TPR-003: the declared reassessment date passes
  a.setToday('2027-01-15');
  must(a.monitoring.evaluate('MANUAL'));
  const t3 = activeOf(a.store, 'GMR-TPR-003');
  assert.equal(t3.length, 1); assert.equal(t3[0].context.nextReassessmentDate, '2026-12-31');
  // a later revision WITHOUT a reassessment date does not clear it
  const ev2 = upload(a.evidence, sys.id, 'Replacement statement');
  must(a.tpr.reviseAssessment(sys.id, asm.assessmentId, { ...assessmentContent({ evidence: requiredEvidence([ev2.evidenceId]), controls: { 'TPC-DPA': 'DOCUMENTED_DECLARATION' }, over: { nextReassessmentDate: null } }),
    expectedRevision: 2, revisionReason: 'Synthetic refresh without date', submissionKey: key() }));
  assert.equal(activeOf(a.store, 'GMR-TPR-003').length, 1, 'missing information is never treated as resolved');
  assert.equal(activeOf(a.store, 'GMR-TPR-004').length, 0, 'TPC-DPA declared documented → cleared');
  assert.equal(activeOf(a.store, 'GMR-TPR-002').length, 0, 'replacement evidence available → cleared');
  must(a.tpr.reviseAssessment(sys.id, asm.assessmentId, { ...assessmentContent({ evidence: requiredEvidence([ev2.evidenceId]), over: { nextReassessmentDate: '2027-12-31' } }),
    expectedRevision: 3, revisionReason: 'Synthetic reassessment scheduled', submissionKey: key() }));
  assert.equal(activeOf(a.store, 'GMR-TPR-003').length, 0, 'a future date clears GMR-TPR-003');
  void c2;
  // retiring a dependency never clears an active alert (suspended)
  const c3 = chain(a, sys.id);
  const t1c = activeOf(a.store, 'GMR-TPR-001').find((x) => x.sourceRecordId === c3.dep.dependencyId);
  assert.ok(t1c);
  must(a.tpr.reviseDependency(sys.id, c3.dep.dependencyId, { changes: { dependencyStatus: 'RETIRED_RECORDED' }, expectedRevision: 1, changeReason: 'Synthetic retirement', submissionKey: key() }));
  assert.equal(tprAlerts(a.store).find((x) => x.alertId === t1c.alertId).conditionState, 'ACTIVE', 'retiring a dependency is not remediation');
  a.store.close();
});

test('GMR-TPR-005 concentration: INFO alerts on each dependent system at the threshold; retired systems / dependencies never counted; clears below threshold', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const sup = must(a.tpr.registerSupplier(supplierBody({ declaredProviderGroup: 'Synthetic Group' }))).supplier;
  const off = must(a.tpr.registerOffering(sup.supplierId, offeringBody())).offering;
  const systems = [0, 1, 2].map(() => register(a.registry));
  const deps = systems.map((s) => must(a.tpr.declareDependency(s.id, dependencyBody(sup.supplierId, off.offeringId))).dependency);
  const t5 = activeOf(a.store, 'GMR-TPR-005');
  assert.deepEqual(t5.map((x) => x.systemId).sort(), systems.map((s) => s.id).sort());
  assert.equal(t5[0].severity, 'INFO'); assert.equal(t5[0].context.concentrationCount, 3); assert.equal(t5[0].context.threshold, 3);
  const conc = must(a.tpr.concentration(new URLSearchParams())).concentration;
  const row = conc.suppliers.find((x) => x.supplierId === sup.supplierId);
  assert.equal(row.systemsWithActiveDependency.numerator, 3); assert.equal(row.systemsWithActiveDependency.denominator, 3);
  assert.equal(row.singleProviderDependencies.numerator, 3, 'all three declared NO_ALTERNATIVE_DECLARED');
  assert.equal(conc.providerGroups[0].basis, 'DECLARED_PROVIDER_GROUP');
  assert.match(conc.statement, /no outage is predicted/);
  // retiring one dependency → count 2 → cleared everywhere
  must(a.tpr.reviseDependency(systems[0].id, deps[0].dependencyId, { changes: { dependencyStatus: 'RETIRED_RECORDED' }, expectedRevision: 1, changeReason: 'Synthetic migration away', submissionKey: key() }));
  assert.equal(activeOf(a.store, 'GMR-TPR-005').length, 0);
  const c2 = must(a.tpr.concentration(new URLSearchParams())).concentration;
  assert.equal(c2.exclusions.retiredDependencies, 1);
  a.store.close();
});

test('fail closed: a tampered assessment makes third-party monitoring SOURCE_UNAVAILABLE — alerts are kept, never cleared; close / reopen keeps every record', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = chain(a, sys.id);
  const asm = must(a.tpr.recordAssessment(sys.id, { dependencyId: c.dep.dependencyId, ...assessmentContent({ controls: { 'TPC-EXIT': 'EXCEPTION_RECORDED' } }), submissionKey: key() })).assessment;
  const raised = activeOf(a.store, 'GMR-TPR-004');
  assert.equal(raised.length, 1);
  const before = { suppliers: raw(path, 'SELECT * FROM tpr_supplier_revisions ORDER BY seq'), assess: raw(path, 'SELECT * FROM tpr_assessment_revisions ORDER BY seq') };
  a.store.close();
  // the stored control declaration is altered behind the API (simulated corruption): the digest no longer matches
  exec(path, `DROP TRIGGER tpr_assessment_revisions_no_update; UPDATE tpr_assessment_revisions SET content = replace(content, 'EXCEPTION_RECORDED', 'DOCUMENTED_DECLARATION') WHERE assessment_id = '${asm.assessmentId}';`);
  const b = setup(path);
  const ms = must(b.tpr.monitoringStatus(sys.id));
  assert.equal(ms.available, false);
  const run = must(b.monitoring.evaluate('MANUAL')).run;
  assert.ok(run.errors.some((e) => /Third-party AI risk records/.test(e)), JSON.stringify(run.errors));
  assert.equal(tprAlerts(b.store).find((x) => x.alertId === raised[0].alertId).conditionState, 'ACTIVE', 'an unreadable source never clears an alert');
  assert.deepEqual(raw(path, 'SELECT * FROM tpr_supplier_revisions ORDER BY seq'), before.suppliers, 'records survive close / reopen');
  b.store.close();
});
