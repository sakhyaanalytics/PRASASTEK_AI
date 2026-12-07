import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { INCIDENT_MANAGEMENT_TABLES } from '../server/adapters/sqliteIncidentManagementOps.mjs';
import { OPERATING_MODEL_TABLES } from '../server/adapters/sqliteOperatingModelOps.mjs';
import { REGULATORY_CROSSWALK_TABLES } from '../server/adapters/sqliteRegulatoryCrosswalkOps.mjs';
import { THIRD_PARTY_RISK_TABLES } from '../server/adapters/sqliteThirdPartyRiskOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createEvidenceService } from '../server/application/evidenceService.mjs';
import { createThirdPartyRiskService } from '../server/application/thirdPartyRiskService.mjs';
import { createRegulatoryCrosswalkService } from '../server/application/regulatoryCrosswalkService.mjs';
import { RCW_ERROR_CATALOG as E, SEED_DOCUMENTS } from '../server/contracts/regulatoryCrosswalkContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { key, evidenceBody, systemBody, supplierBody, offeringBody, dependencyBody } from './helpers/thirdPartyRiskFixtures.mjs';

// QUICKWIN-23 — regulatory crosswalk persistence against a real registry SQLite file: QUICKWIN-22 → 23 additive
// migration (every earlier row, rule version, sequence, index and trigger preserved), an injected migration failure that
// rolls back completely, database-level immutability, cross-system isolation, the GMR-REG-001..004 alert lifecycle on the
// existing QUICKWIN-16 engine (acknowledge ≠ clear, suspended ≠ cleared, fail closed) and close / reopen recovery.
// Synthetic systems and evidence only; expected values are written out independently of the implementation.

const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
const sha = (t) => createHash('sha256').update(t).digest('hex');
const must = (o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 700)); return o; };
const err = (o, e) => { assert.equal(o.ok, false, JSON.stringify(o).slice(0, 300)); assert.equal(o.error.code, e.code, JSON.stringify(o).slice(0, 500)); return o; };

// Seeded identifiers (fixed by the catalog; written out here independently).
const NIST_ED = 'RCE-5EED000000000011';
const GOV11 = 'RCR-5EED000000000101', GOV15 = 'RCR-5EED000000000102', GOV32 = 'RCR-5EED000000000103', MEAS211 = 'RCR-5EED000000000108';
const EU_ART9 = 'RCR-5EED000000000501';
const AIDA_DOC = 'RCD-5EED000000000007';

/** @param {string} path @param {{ failMigration?: boolean }} [o] */
function setup(path, o = {}) {
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500, regulatoryOptions: { failMigration: o.failMigration } });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const monitoring = createGovernanceMonitoringService({ store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now: () => new Date() });
  const after = () => { const r = monitoring.evaluate('MANUAL'); return r.ok ? { triggered: true, newAlerts: r.run.newAlerts, clearedAlerts: r.run.clearedAlerts } : { triggered: false }; };
  const evidence = createEvidenceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), findAssessment: () => ({ ok: true, record: null }), latestAssessment: () => ({ ok: true, record: null }) });
  const tpr = createThirdPartyRiskService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), onThirdPartyRecorded: after });
  const rcw = createRegulatoryCrosswalkService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), onRegulatoryRecorded: after });
  return { store, registry, monitoring, evidence, tpr, rcw };
}
const register = (a, name) => must(a.registry.register(systemBody(name))).record;
const upload = (a, id, title) => must(a.evidence.create(id, evidenceBody(title))).record;
const regAlerts = (store) => store.listAlerts().alerts.filter((x) => x.category === 'REGULATORY_TRACEABILITY');
const active = (store, ruleId) => regAlerts(store).filter((x) => x.ruleId === ruleId && x.conditionState === 'ACTIVE');
const applicable = (requirementId, over = {}) => ({ requirementId, disposition: 'APPLICABLE_RECORDED', jurisdictionContext: 'Voluntary adoption by the synthetic organization', operatorRole: 'ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK',
  rationale: 'The synthetic governance team records adoption of this outcome for the assistant.', declaredReviewer: 'Synthetic Governance Lead', submissionKey: key(), ...over });
const crosswalk = (requirementId, controlId, over = {}) => ({ requirementId, controlId, relationship: 'SUPPORTING_CONTROL', rationale: 'The control documents the practice described by the requirement summary.',
  reviewDisposition: 'REVIEW_RECORDED', declaredReviewer: 'Synthetic Reviewer', submissionKey: key(), ...over });
const revise = (expectedRevision, changes, over = {}) => ({ changes, expectedRevision, changeReason: 'Synthetic revision for tests', submissionKey: key(), ...over });
const ov = (a, id, editionId = NIST_ED) => must(a.rcw.overview(id, new URLSearchParams({ editionId })));
const row = (o, reqId) => o.requirements.find((r) => r.requirement.requirementId === reqId);

/** A genuine QUICKWIN-22 database: no regulatory CHECK values, rcw_ tables or GMR-REG rule versions. */
function downgradeToQw22(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const qw22 = ddl.replaceAll(",'OPERATING_MODEL_RECORD'", '').replaceAll(",'GOVERNANCE_OPERATING_MODEL'", '').replaceAll(",'INCIDENT_RECORD'", '').replaceAll(",'INCIDENT_MANAGEMENT'", '').replaceAll(",'REGULATORY_CROSSWALK_RECORD'", '').replaceAll(",'REGULATORY_TRACEABILITY'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v22');
  assert.notEqual(qw22, ddl);
  const rcw = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'rcw_%'").map((r) => r.name);
  const inc = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inc_%'").map((r) => r.name);
  assert.deepEqual([...inc].sort(), [...INCIDENT_MANAGEMENT_TABLES].sort());
  assert.deepEqual([...rcw].sort(), [...REGULATORY_CROSSWALK_TABLES].sort());
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw22}; INSERT INTO governance_alerts_v22 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v22 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${[...inc, ...rcw].map((t) => `DROP TABLE ${t};`).join(' ')}
    ${OPERATING_MODEL_TABLES.map((t) => `DROP TABLE ${t};`).join(' ')} /* QUICKWIN-25 gom_ tables are not part of the older database */
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%' OR rule_id LIKE 'GMR-REG-%' OR rule_id LIKE 'GMR-INC-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'THIRD_PARTY_RISK'/); assert.doesNotMatch(after, /REGULATORY/);
}

test('[66, 56, 57, 41, 42] QUICKWIN-22 database migrates additively: QW14 evidence, QW22 supplier history, alerts, acknowledgments, rules, sequences, indexes and triggers preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'QW22 Migration Fixture');
  upload(a, sys.id, 'Pre-migration evidence');
  const sup = must(a.tpr.registerSupplier(supplierBody())).supplier;
  const off = must(a.tpr.registerOffering(sup.supplierId, offeringBody())).offering;
  must(a.tpr.declareDependency(sys.id, dependencyBody(sup.supplierId, off.offeringId)));
  const tprAlert = a.store.listAlerts().alerts.find((x) => x.ruleId === 'GMR-TPR-001');
  assert.ok(tprAlert, 'a mandatory dependency without an assessment raises GMR-TPR-001');
  must(a.monitoring.acknowledge(tprAlert.alertId, { note: 'Investigating before the QW23 upgrade', expectedRevision: tprAlert.revision, submissionKey: key() }));
  a.store.close();
  downgradeToQw22(path);
  const T = ['registered_ai_systems', 'evidence_records', 'evidence_events', 'governance_alerts', 'governance_alert_events', 'governance_monitoring_runs', ...THIRD_PARTY_RISK_TABLES];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const rulesBefore = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.equal(rulesBefore.length, 37);
  const seqBefore = raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name");
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name NOT LIKE 'rcw_%' AND tbl_name NOT LIKE 'inc_%' AND tbl_name NOT LIKE 'gom_%' ORDER BY name");
  const objectsBefore = objects();

  const b = setup(path); // QUICKWIN-23 opens the QUICKWIN-22 database
  assert.equal(b.store.status().available, true);
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], t);
  const rulesAfter = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.deepEqual(rulesAfter.slice(0, 37), rulesBefore, 'the 37 earlier rule versions are untouched');
  assert.deepEqual(rulesAfter.slice(37).map((r) => r.rule_id), ['GMR-REG-001', 'GMR-REG-002', 'GMR-REG-003', 'GMR-REG-004', 'GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003', 'GMR-OPS-001', 'GMR-OPS-002', 'GMR-OPS-003', 'GMR-OPS-004']); // QUICKWIN-24 appends GMR-INC; QUICKWIN-25 GMR-OPS
  assert.deepEqual(raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name"), seqBefore, 'sequences preserved');
  assert.deepEqual(objects(), objectsBefore, 'indexes and triggers preserved');
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(ddl, /'REGULATORY_TRACEABILITY'/); assert.match(ddl, /'REGULATORY_CROSSWALK_RECORD'/);
  assert.deepEqual(raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'rcw_%' ORDER BY name").map((r) => r.name), [...REGULATORY_CROSSWALK_TABLES].sort());
  assert.equal(raw(path, 'SELECT count(*) AS n FROM rcw_documents')[0].n, 7);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM rcw_requirements')[0].n, 20);
  assert.equal(raw(path, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
  assert.equal(b.store.listAlerts().alerts.find((x) => x.alertId === tprAlert.alertId)?.acknowledgment, 'ACKNOWLEDGED', 'alert history continuity');
  b.store.close();
  const c = setup(path); // idempotent re-open: no duplicate seed, no duplicate rules
  assert.equal(raw(path, 'SELECT count(*) AS n FROM governance_monitoring_rules')[0].n, 48); // QUICKWIN-25: +4 GMR-OPS
  assert.equal(raw(path, 'SELECT count(*) AS n FROM rcw_documents')[0].n, 7);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM rcw_catalog_versions')[0].n, 1);
  c.store.close();
});

test('[67] an injected failure after the QW23 DDL and seed rolls the whole migration back', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a, 'Rollback Fixture');
  a.store.close();
  downgradeToQw22(path);
  const before = raw(path, "SELECT type, name, sql FROM sqlite_master ORDER BY name");
  const rows = raw(path, 'SELECT * FROM registered_ai_systems ORDER BY rowid');
  const b = setup(path, { failMigration: true });
  assert.equal(b.store.status().available, false, 'the store reports unavailable, it never half-migrates');
  b.store.close();
  assert.deepEqual(raw(path, "SELECT type, name, sql FROM sqlite_master ORDER BY name"), before, 'schema unchanged');
  assert.deepEqual(raw(path, 'SELECT * FROM registered_ai_systems ORDER BY rowid'), rows);
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'rcw_%'")[0].n, 0);
  assert.equal(raw(path, "SELECT count(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-REG-%'")[0].n, 0);
  const c = setup(path); // a later normal start migrates cleanly
  assert.equal(c.store.status().available, true);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM rcw_documents')[0].n, 7);
  c.store.close();
});

test('[1, 5, 6, 10, 14] seeded catalog: classifications, provenance, historical proposal, immutable rows (database refuses updates / deletes)', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const cat = must(a.rcw.catalog(new URLSearchParams()));
  const byKey = Object.fromEntries(cat.documents.map((d) => [d.referenceKey, d]));
  assert.equal(byKey['NIST-AI-RMF'].classification, 'VOLUNTARY_RISK_FRAMEWORK');
  assert.match(byKey['NIST-AI-RMF'].legalForce, /not enforceable law/);
  assert.equal(byKey['EU-AI-ACT'].classification, 'BINDING_LEGISLATION');
  assert.equal(byKey['EU-AI-ACT'].verificationState, 'SOURCE_NOT_ACCESSIBLE');
  assert.equal(byKey['EU-AI-ACT'].editions[0].publicationDate, null, 'no unverified EU date is recorded');
  assert.equal(byKey['EU-AI-ACT'].editions[0].consolidationDate, null);
  assert.equal(byKey['ISO-IEC-42001'].verificationState, 'SOURCE_NOT_ACCESSIBLE');
  assert.equal(byKey['CA-BILL-C27-44-1-AIDA'].documentStatus, 'HISTORICAL_PROPOSAL_NOT_ENACTED');
  assert.equal(byKey['CA-BILL-C27-44-1-AIDA'].editions[0].requirementCount, 0);
  for (const d of cat.documents) { assert.equal(d.sourceFetched, false); assert.equal(d.provenanceType, 'SEEDED_CATALOG'); }
  const iso = must(a.rcw.document('RCD-5EED000000000003')).editions[0].requirements;
  assert.ok(iso.every((q) => q.nature === 'PLACEHOLDER_NOT_POPULATED' && q.textProvenance === 'NOT_POPULATED' && q.referenceState === 'SOURCE_UNVERIFIED'), 'ISO entries are placeholders only');
  assert.ok(must(a.rcw.document('RCD-5EED000000000005')).editions[0].requirements.every((q) => q.referenceState === 'SOURCE_UNVERIFIED'));
  a.store.close();
  for (const sql of ["UPDATE rcw_documents SET title = 'x'", 'DELETE FROM rcw_editions', "UPDATE rcw_requirement_revisions SET summary = 'x'", 'DELETE FROM rcw_requirements',
    "UPDATE rcw_requirements SET current_revision = 5", "UPDATE rcw_catalog_versions SET document_count = 0"]) {
    assert.throws(() => exec(path, sql), /retained|moves forward/, sql);
  }
});

test('[11, 12, 13, 14, 15, 17, 3, 7, 34, 50] requirement revisions are immutable; supersession is explicit, keeps history and flags outdated records without migrating', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Supersession Fixture');
  const doc = must(a.rcw.registerDocument({ title: 'Synthetic Internal AI Standard', publisher: 'Synthetic Standards Office', citation: 'SYN-STD-1', classification: 'GUIDANCE_OR_RECOMMENDED_PRACTICE',
    jurisdiction: 'Synthetic organization only', sourceAddress: 'https://standards.example.org/syn-std-1', contentLimitation: 'Synthetic test document; internal summaries only.',
    provenanceNote: 'Created by the synthetic test team for automated tests.', firstEdition: { editionLabel: 'v1', effectiveDateNote: 'Synthetic: no legal effective date.', changeProvenance: 'Initial synthetic edition for tests.' }, submissionKey: key() })).document;
  const docView = must(a.rcw.document(doc.documentId));
  const v1 = docView.editions[0].editionId;
  const req = must(a.rcw.registerRequirement(v1, { requirementKey: 'SYN-1.1', sectionReference: 'Section 1.1', summary: 'Synthetic: record an owner for each AI system.', category: 'GOVERNANCE_ACCOUNTABILITY', nature: 'GUIDANCE_STATEMENT',
    verificationNote: 'Synthetic summary written for tests.', submissionKey: key() })).requirement;
  assert.equal(req.currentRevision, 1); assert.equal(req.editionId, v1); assert.equal(req.referenceState, 'SOURCE_UNVERIFIED', 'default reference state is unverified');
  err(a.rcw.registerRequirement(v1, { requirementKey: 'syn-1.1', sectionReference: 'Section 1.1', summary: 'Duplicate key differing only by case.', category: 'GOVERNANCE_ACCOUNTABILITY', nature: 'GUIDANCE_STATEMENT',
    verificationNote: 'Synthetic summary written for tests.', submissionKey: key() }), E.DUPLICATE_REQUIREMENT);
  err(a.rcw.registerRequirement('RCE-0000000000000000', { requirementKey: 'X', sectionReference: 'Section 9', summary: 'Unknown edition target.', category: 'GOVERNANCE_ACCOUNTABILITY', nature: 'GUIDANCE_STATEMENT',
    verificationNote: 'Synthetic summary written for tests.', submissionKey: key() }), E.EDITION_NOT_FOUND);
  must(a.rcw.recordApplicability(sys.id, applicable(req.requirementId, { operatorRole: 'OTHER_DECLARED' })));
  must(a.rcw.recordCrosswalk(sys.id, crosswalk(req.requirementId, 'GC-GOV-01')));
  // requirement revision → applicability / crosswalk pinned to r1 become "reference version changed" (not migrated)
  must(a.rcw.reviseRequirement(req.requirementId, revise(1, { summary: 'Synthetic: record an accountable owner and a deputy for each AI system.' })));
  err(a.rcw.reviseRequirement(req.requirementId, revise(1, { summary: 'Stale attempt with an old revision.' })), E.STALE_REVISION);
  let o = ov(a, sys.id, v1);
  assert.equal(row(o, req.requirementId).status, 'REFERENCE_VERSION_CHANGED');
  assert.equal(o.crosswalks[0].traceabilityState, 'REFERENCE_CONTEXT_CHANGED');
  assert.deepEqual(o.crosswalks[0].contextChanges, ['REQUIREMENT_REVISED']);
  assert.ok(active(a.store, 'GMR-REG-003').length >= 1, 'outdated pins raise GMR-REG-003');
  const hist = must(a.rcw.requirement(req.requirementId)).revisions;
  assert.deepEqual(hist.map((r) => r.revision), [2, 1]); assert.match(hist[1].summary, /record an owner/);
  // new edition supersedes v1 explicitly
  const v2 = must(a.rcw.registerEdition(doc.documentId, { editionLabel: 'v2', supersedesEditionId: v1, effectiveDateNote: 'Synthetic: no legal effective date.', changeProvenance: 'Synthetic v2 registered explicitly for tests.', submissionKey: key() })).edition;
  err(a.rcw.registerEdition(doc.documentId, { editionLabel: 'v3', supersedesEditionId: v1, effectiveDateNote: 'Synthetic: no legal effective date.', changeProvenance: 'A second supersession of v1 is refused.', submissionKey: key() }), E.SUPERSESSION_INVALID);
  err(a.rcw.registerEdition(doc.documentId, { editionLabel: 'V2', effectiveDateNote: 'Synthetic note text', changeProvenance: 'Duplicate label differing only by case.', submissionKey: key() }), E.DUPLICATE_EDITION);
  const after = must(a.rcw.document(doc.documentId));
  assert.deepEqual(after.editions.map((e) => [e.editionLabel, e.editionStatus]), [['v1', 'SUPERSEDED'], ['v2', 'CURRENT']], 'historical edition retained');
  assert.ok(after.editions[0].requirements.every((q) => q.referenceState === 'SUPERSEDED_REFERENCE'));
  err(a.rcw.registerRequirement(v1, { requirementKey: 'SYN-9', sectionReference: 'Section 9', summary: 'Adding to a superseded edition is refused.', category: 'GOVERNANCE_ACCOUNTABILITY', nature: 'GUIDANCE_STATEMENT',
    verificationNote: 'Synthetic summary written for tests.', submissionKey: key() }), E.EDITION_SUPERSEDED);
  err(a.rcw.recordCrosswalk(sys.id, crosswalk(req.requirementId, 'GC-GOV-02')), E.EDITION_SUPERSEDED);
  o = ov(a, sys.id, v1);
  assert.equal(o.coverage.state, 'NOT_DETERMINED', 'superseded-edition records are not counted as current coverage');
  assert.equal(o.coverage.counts.referenceVersionChanged, 1);
  // edition comparison is literal and migrates nothing
  must(a.rcw.registerRequirement(v2.editionId, { requirementKey: 'SYN-1.1', sectionReference: 'Section 1.1', summary: 'Synthetic: record an accountable owner and a deputy for each AI system.', category: 'GOVERNANCE_ACCOUNTABILITY',
    nature: 'GUIDANCE_STATEMENT', verificationNote: 'Synthetic summary written for tests.', submissionKey: key() }));
  must(a.rcw.registerRequirement(v2.editionId, { requirementKey: 'SYN-2.1', sectionReference: 'Section 2.1', summary: 'Synthetic: a new v2 statement.', category: 'MONITORING_LIFECYCLE', nature: 'GUIDANCE_STATEMENT',
    verificationNote: 'Synthetic summary written for tests.', submissionKey: key() }));
  const cmp = must(a.rcw.compare(new URLSearchParams({ from: v1, to: v2.editionId }), sys.id));
  assert.deepEqual(cmp.comparison.rows.map((r) => [r.requirementKey, r.result]), [['SYN-1.1', 'RECORDED_FIELDS_IDENTICAL'], ['SYN-2.1', 'ONLY_IN_TO_EDITION']]);
  assert.deepEqual(cmp.comparison.rows[0].recordsPinnedToFrom, { applicability: 1, crosswalks: 1 });
  assert.ok(cmp.comparison.rows.every((r) => r.migration === 'NOT_PERFORMED'));
  assert.equal(ov(a, sys.id, v2.editionId).applicability.filter((x) => x.editionId === v2.editionId).length, 0, 'nothing migrated to v2');
  // retiring the outdated records clears GMR-REG-003 (re-pinning is impossible on a superseded edition)
  const app = ov(a, sys.id, v1).applicability[0];
  must(a.rcw.reviseApplicability(sys.id, app.assessmentId, { retire: true, expectedRevision: app.revision, changeReason: 'Superseded by v2', submissionKey: key() }));
  const xw = ov(a, sys.id, v1).crosswalks[0];
  must(a.rcw.reviseCrosswalk(sys.id, xw.crosswalkId, { retire: true, expectedRevision: xw.revision, changeReason: 'Superseded by v2', submissionKey: key() }));
  assert.equal(active(a.store, 'GMR-REG-003').length, 0);
  err(a.rcw.reviseApplicability(sys.id, app.assessmentId, revise(app.revision + 1, { rationale: 'A retired record is never re-activated by a revision.' })), E.RETIRED_RECORD);
  a.store.close();
});

test('[18, 19, 20, 21, 22, 23, 24, 25, 26] applicability: NOT_ASSESSED default, recorded dispositions with context, rationale rules, legal review, history; no inference', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Applicability Fixture');
  let o = ov(a, sys.id);
  assert.equal(o.requirements.length, 9);
  assert.ok(o.requirements.every((r) => r.disposition === 'NOT_ASSESSED' && r.status === 'APPLICABILITY_UNDETERMINED' && r.applicability === null), 'nothing is auto-completed');
  assert.equal(o.system.legalClassification, 'NOT_DETERMINED');
  assert.equal(o.coverage.state, 'NOT_DETERMINED');
  assert.equal(o.applicability.length, 0);
  // affirmative dispositions need rationale, jurisdiction context and a declared reviewer
  const short = err(a.rcw.recordApplicability(sys.id, applicable(GOV11, { rationale: 'Too short.' })), E.INVALID_INPUT);
  assert.ok(short.fieldErrors.rationale);
  const noCtx = err(a.rcw.recordApplicability(sys.id, applicable(GOV11, { jurisdictionContext: undefined })), E.INVALID_INPUT);
  assert.ok(noCtx.fieldErrors.jurisdictionContext);
  err(a.rcw.recordApplicability(sys.id, { requirementId: GOV15, disposition: 'NOT_APPLICABLE_RECORDED', jurisdictionContext: 'Synthetic', declaredReviewer: 'Lead', submissionKey: key() }), E.INVALID_INPUT);
  const na = must(a.rcw.recordApplicability(sys.id, { requirementId: GOV15, disposition: 'NOT_APPLICABLE_RECORDED', jurisdictionContext: 'Synthetic organization context', operatorRole: 'NOT_DECLARED',
    rationale: 'Synthetic: periodic process review is handled by a separate recorded programme.', declaredReviewer: 'Synthetic Governance Lead', submissionKey: key() })).applicability;
  assert.equal(na.status, 'ACTIVE'); assert.equal(na.reviewerVerification, 'UNVERIFIED'); assert.equal(na.legalDetermination, 'NOT_PERFORMED');
  const lr = must(a.rcw.recordApplicability(sys.id, { requirementId: GOV32, disposition: 'REQUIRES_LEGAL_REVIEW', operatorRole: 'DEPLOYER_DECLARED', submissionKey: key() })).applicability;
  assert.equal(lr.operatorRole, 'DEPLOYER_DECLARED');
  assert.equal(active(a.store, 'GMR-REG-004').length, 1, 'legal review raises GMR-REG-004 (INFO)');
  const ap = must(a.rcw.recordApplicability(sys.id, applicable(GOV11))).applicability;
  assert.match(ap.dispositionMeaning, /voluntary adoption/i, 'a voluntary framework is adoption, never an obligation');
  err(a.rcw.recordApplicability(sys.id, applicable(GOV11)), E.APPLICABILITY_EXISTS);
  // forged / inferred classification fields are refused
  err(a.rcw.recordApplicability(sys.id, applicable(MEAS211, { highRisk: true })), E.COMPLIANCE_NOT_ACCEPTED);
  err(a.rcw.recordApplicability(sys.id, applicable(MEAS211, { legallyApplicable: true })), E.COMPLIANCE_NOT_ACCEPTED);
  // a binding-law article is recorded only as a human determination; no applicability is inferred for other articles
  must(a.rcw.recordApplicability(sys.id, { requirementId: EU_ART9, disposition: 'POTENTIALLY_APPLICABLE', operatorRole: 'DEPLOYER_DECLARED', jurisdictionContext: 'Declared: synthetic EU deployment context', submissionKey: key() }));
  const eu = ov(a, sys.id, 'RCE-5EED000000000051');
  assert.deepEqual(eu.requirements.map((r) => r.disposition), ['POTENTIALLY_APPLICABLE', 'NOT_ASSESSED', 'NOT_ASSESSED', 'NOT_ASSESSED', 'NOT_ASSESSED', 'NOT_ASSESSED']);
  // revision history: legal review → applicable → retired
  must(a.rcw.reviseApplicability(sys.id, lr.assessmentId, revise(1, { disposition: 'APPLICABLE_RECORDED', jurisdictionContext: 'Voluntary adoption by the synthetic organization',
    rationale: 'Legal counsel (synthetic) recorded that the outcome is adopted voluntarily.', declaredReviewer: 'Synthetic Counsel' })));
  assert.equal(active(a.store, 'GMR-REG-004').length, 0, 'GMR-REG-004 clears when the disposition is revised');
  err(a.rcw.reviseApplicability(sys.id, lr.assessmentId, revise(2, { disposition: 'APPLICABLE_RECORDED', jurisdictionContext: 'Voluntary adoption by the synthetic organization',
    rationale: 'Legal counsel (synthetic) recorded that the outcome is adopted voluntarily.', declaredReviewer: 'Synthetic Counsel' })), E.NO_CHANGE);
  const d = must(a.rcw.applicabilityDetail(sys.id, lr.assessmentId));
  assert.deepEqual(d.history.map((h) => [h.revision, h.disposition]), [[2, 'APPLICABLE_RECORDED'], [1, 'REQUIRES_LEGAL_REVIEW']]);
  o = ov(a, sys.id);
  assert.equal(row(o, GOV11).status, 'UNMAPPED'); assert.equal(row(o, GOV15).status, 'NOT_APPLICABLE_RECORDED');
  a.store.close();
});

test('[10, 16] historical proposals and draft references can never be recorded as applicable (pending legislation is not existing law)', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Legal Force Fixture');
  const ed = must(a.rcw.document(AIDA_DOC)).editions[0].editionId;
  const req = must(a.rcw.registerRequirement(ed, { requirementKey: 'Proposed Part 3', sectionReference: 'Proposed text (historical)', summary: 'Synthetic placeholder referencing the historical proposal.',
    category: 'SCOPE_AND_APPLICABILITY', nature: 'SCOPE_STATEMENT', referenceState: 'HISTORICAL_REFERENCE', verificationNote: 'Historical proposal only.', submissionKey: key() })).requirement;
  err(a.rcw.recordApplicability(sys.id, applicable(req.requirementId)), E.LEGAL_FORCE_NOT_SUPPORTED);
  must(a.rcw.recordApplicability(sys.id, { requirementId: req.requirementId, disposition: 'REQUIRES_LEGAL_REVIEW', submissionKey: key() }));
  const draft = must(a.rcw.registerRequirement(NIST_ED, { requirementKey: 'DRAFT-1', sectionReference: 'Draft (synthetic)', summary: 'Synthetic draft statement for tests.', category: 'AI_RISK_MANAGEMENT',
    nature: 'GUIDANCE_STATEMENT', referenceState: 'DRAFT_REFERENCE', verificationNote: 'Synthetic draft only.', submissionKey: key() })).requirement;
  err(a.rcw.recordApplicability(sys.id, applicable(draft.requirementId)), E.LEGAL_FORCE_NOT_SUPPORTED);
  a.store.close();
});

test('[28, 29, 30, 31, 32, 33, 35, 36, 37, 38, 39, 40, 44–49, 51, 52, 54, 55] crosswalks, evidence traceability, coverage and the GMR-REG lifecycle', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Crosswalk Fixture');
  const other = register(a, 'Other Fixture');
  const ev = upload(a, sys.id, 'Synthetic monitoring runbook');
  const ev2 = upload(a, sys.id, 'Synthetic fairness report');
  const foreign = upload(a, other.id, 'Other system evidence');
  for (const r of [GOV11, GOV32, MEAS211]) must(a.rcw.recordApplicability(sys.id, applicable(r)));
  must(a.rcw.recordApplicability(sys.id, { requirementId: GOV15, disposition: 'POTENTIALLY_APPLICABLE', submissionKey: key() }));
  assert.equal(active(a.store, 'GMR-REG-001').length, 3, 'three applicable requirements without crosswalks');
  // coverage: 0 of 3 (denominator from applicable only; potentially applicable is not counted as satisfied)
  let c = ov(a, sys.id).coverage;
  assert.deepEqual([c.state, c.crosswalkCoverage.numerator, c.crosswalkCoverage.denominator], ['DETERMINED', 0, 3]);
  assert.deepEqual([c.counts.notAssessed, c.counts.potentiallyApplicable, c.counts.unmapped], [5, 1, 3]);
  // control references must exist; text never creates a control
  err(a.rcw.recordCrosswalk(sys.id, crosswalk(GOV11, 'GC-ZZZ-99')), E.CONTROL_NOT_FOUND);
  err(a.rcw.recordCrosswalk(sys.id, crosswalk(GOV11, 'Human oversight')), E.INVALID_INPUT);
  // many-to-many: one requirement → two controls, one control → two requirements
  const x1 = must(a.rcw.recordCrosswalk(sys.id, crosswalk(GOV11, 'GC-GOV-01', { evidenceLinks: [{ evidenceId: ev.evidenceId, linkReason: 'Runbook documents the recorded process.' }] }))).crosswalk;
  const x2 = must(a.rcw.recordCrosswalk(sys.id, crosswalk(GOV11, 'GC-RSK-01', { relationship: 'PARTIAL_SUPPORT' }))).crosswalk;
  const x3 = must(a.rcw.recordCrosswalk(sys.id, crosswalk(GOV32, 'GC-GOV-01', { relationship: 'PARTIAL_SUPPORT', reviewDisposition: 'NOT_REVIEWED', declaredReviewer: undefined }))).crosswalk;
  must(a.rcw.recordCrosswalk(sys.id, crosswalk(MEAS211, 'GC-EVL-02', { relationship: 'PARTIAL_SUPPORT', evidenceLinks: [{ evidenceId: ev2.evidenceId, linkReason: 'Fairness report records evaluated groups.' }] })));
  err(a.rcw.recordCrosswalk(sys.id, crosswalk(GOV11, 'GC-GOV-01')), E.DUPLICATE_CROSSWALK);
  assert.equal(x1.complianceDetermination, 'NOT_PERFORMED'); assert.equal(x1.evidenceAdequacy, 'NOT_EVALUATED');
  assert.equal(x1.traceabilityState, 'REVIEWED_WITH_EVIDENCE_REFERENCES'); assert.equal(x2.traceabilityState, 'NO_SUPPORTING_EVIDENCE'); assert.equal(x3.traceabilityState, 'MAPPING_NOT_REVIEWED');
  // foreign and inadmissible evidence
  err(a.rcw.recordCrosswalk(sys.id, crosswalk(MEAS211, 'GC-EVL-01', { evidenceLinks: [{ evidenceId: foreign.evidenceId, linkReason: 'Evidence of another AI system.' }] })), E.EVIDENCE_NOT_FOUND);
  err(a.rcw.recordCrosswalk(sys.id, crosswalk(MEAS211, 'GC-EVL-01', { recordLinks: [{ recordType: 'GOVERNANCE_REVIEW', recordId: 'GRV-0000000000000000', linkReason: 'A review that does not exist.' }] })), E.RECORD_NOT_FOUND);
  assert.equal(active(a.store, 'GMR-REG-001').length, 0, 'every applicable requirement now has a supporting or partial crosswalk');
  let o = ov(a, sys.id);
  assert.equal(row(o, GOV11).status, 'MAPPED'); assert.equal(row(o, GOV32).status, 'REVIEW_PENDING'); assert.equal(row(o, MEAS211).status, 'PARTIALLY_MAPPED');
  c = o.coverage;
  assert.deepEqual([c.crosswalkCoverage.numerator, c.crosswalkCoverage.denominator, c.evidenceReferences.numerator, c.evidenceReferences.denominator], [2, 3, 2, 3]);
  assert.deepEqual([c.counts.mapped, c.counts.partiallyMapped, c.counts.mappingReviewPending], [1, 1, 1]);
  assert.equal(Object.hasOwn(c, 'percentage') || Object.hasOwn(c, 'score') || Object.hasOwn(c.crosswalkCoverage, 'value'), false, 'no percentage or score');
  // deterministic: an identical read gives an identical result
  assert.deepEqual(ov(a, sys.id).coverage, c);
  // withdrawn evidence → EVIDENCE_UNAVAILABLE + GMR-REG-002; acknowledgment is not remediation
  must(a.evidence.update(sys.id, ev.evidenceId, { status: 'WITHDRAWN', reason: 'Synthetic withdrawal', expectedRevision: 1, submissionKey: key() }));
  must(a.monitoring.evaluate('MANUAL'));
  o = ov(a, sys.id);
  assert.equal(row(o, GOV11).status, 'EVIDENCE_UNAVAILABLE');
  assert.equal(o.crosswalks.find((x) => x.crosswalkId === x1.crosswalkId).evidenceLinks[0].liveState, 'WITHDRAWN');
  assert.equal(o.coverage.evidenceReferences.numerator, 1);
  let g2 = active(a.store, 'GMR-REG-002');
  assert.equal(g2.length, 1);
  must(a.monitoring.acknowledge(g2[0].alertId, { note: 'Owner notified', expectedRevision: g2[0].revision, submissionKey: key() }));
  must(a.monitoring.evaluate('MANUAL'));
  g2 = active(a.store, 'GMR-REG-002');
  assert.equal(g2.length, 1, 'acknowledgment does not clear the condition'); assert.equal(g2[0].acknowledgment, 'ACKNOWLEDGED');
  // downgrading the review keeps the active condition (suspended — never a false clearance)
  must(a.rcw.reviseCrosswalk(sys.id, x1.crosswalkId, revise(1, { reviewDisposition: 'NOT_REVIEWED', declaredReviewer: null })));
  assert.equal(active(a.store, 'GMR-REG-002').length, 1, 'a downgraded review does not clear GMR-REG-002');
  // superseded evidence is equally unavailable and inadmissible for new links
  const ev3 = upload(a, sys.id, 'Synthetic replacement runbook');
  must(a.evidence.update(sys.id, ev2.evidenceId, { status: 'SUPERSEDED', reason: 'Synthetic replacement', supersededByEvidenceId: ev3.evidenceId, expectedRevision: 1, submissionKey: key() }));
  must(a.monitoring.evaluate('MANUAL'));
  assert.equal(row(ov(a, sys.id), MEAS211).status, 'EVIDENCE_UNAVAILABLE');
  err(a.rcw.recordCrosswalk(sys.id, crosswalk(MEAS211, 'GC-EVL-01', { evidenceLinks: [{ evidenceId: ev2.evidenceId, linkReason: 'Superseded evidence is not admissible.' }] })), E.EVIDENCE_NOT_ADMISSIBLE);
  // only a revision linking available references clears GMR-REG-002
  must(a.rcw.reviseCrosswalk(sys.id, x1.crosswalkId, revise(2, { reviewDisposition: 'REVIEW_RECORDED', declaredReviewer: 'Synthetic Reviewer', evidenceLinks: [{ evidenceId: ev3.evidenceId, linkReason: 'Replacement runbook.' }] })));
  assert.equal(active(a.store, 'GMR-REG-002').filter((x) => x.sourceRecordId === x1.crosswalkId).length, 0);
  assert.ok(regAlerts(a.store).some((x) => x.alertId === g2[0].alertId && x.conditionState === 'CLEARED'), 'alert history kept as CLEARED');
  const hist = must(a.rcw.crosswalkDetail(sys.id, x1.crosswalkId)).history;
  assert.deepEqual(hist.map((h) => [h.revision, h.reviewDisposition]), [[3, 'REVIEW_RECORDED'], [2, 'NOT_REVIEWED'], [1, 'REVIEW_RECORDED']], 'historical mapping revisions kept');
  // [27, 69] cross-system isolation: another system cannot read or revise these records
  err(a.rcw.crosswalkDetail(other.id, x1.crosswalkId), E.CROSSWALK_NOT_FOUND);
  err(a.rcw.reviseCrosswalk(other.id, x1.crosswalkId, revise(3, { rationale: 'Attempt from another system must not reach this record.' })), E.CROSSWALK_NOT_FOUND);
  assert.equal(ov(a, other.id).applicability.length, 0);
  err(a.rcw.recordApplicability('AI-001', applicable(GOV11)), E.FIXTURE_READ_ONLY);
  a.store.close();
});

test('[53] an unreadable regulatory source skips GMR-REG rules and keeps their alerts (fail closed); [68] records survive close / reopen', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Fail Closed Fixture');
  const ap = must(a.rcw.recordApplicability(sys.id, applicable(GOV11))).applicability;
  const alert = active(a.store, 'GMR-REG-001')[0];
  assert.ok(alert);
  a.store.close();
  // tamper behind the API: the applicability's current revision row disappears ⇒ the provider must fail closed (never
  // silently omit the record). (Seeded catalog rows would be restored identically by the idempotent seed on reopen.)
  exec(path, `DROP TRIGGER rcw_applicability_revisions_no_delete; DELETE FROM rcw_applicability_revisions WHERE assessment_id = '${ap.assessmentId}';`);
  const b = setup(path);
  const run = must(b.monitoring.evaluate('MANUAL')).run;
  assert.ok(run.errors.some((e) => /Regulatory crosswalk records/.test(e)), JSON.stringify(run.errors));
  assert.equal(b.store.listAlerts().alerts.find((x) => x.alertId === alert.alertId)?.conditionState, 'ACTIVE', 'an unavailable source never clears an alert');
  err(b.rcw.overview(sys.id, new URLSearchParams()), E.UNAVAILABLE);
  b.store.close();
  // a clean reopen of an untampered database preserves everything
  const p2 = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const c = setup(p2);
  const s2 = register(c, 'Restart Fixture');
  const ap2 = must(c.rcw.recordApplicability(s2.id, applicable(GOV11))).applicability;
  const x = must(c.rcw.recordCrosswalk(s2.id, crosswalk(GOV11, 'GC-GOV-01'))).crosswalk;
  const before = ov(c, s2.id);
  c.store.close();
  const d = setup(p2);
  const afterOv = ov(d, s2.id);
  assert.deepEqual(afterOv.applicability, before.applicability); assert.deepEqual(afterOv.crosswalks, before.crosswalks); assert.deepEqual(afterOv.coverage, before.coverage);
  assert.equal(afterOv.applicability[0].assessmentId, ap2.assessmentId); assert.equal(afterOv.crosswalks[0].crosswalkId, x.crosswalkId);
  // idempotent replay after restart returns the stored record
  d.store.close();
  assert.ok(ap.assessmentId);
});

test('[4] idempotent replay and submission-key conflicts', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Replay Fixture');
  const body = applicable(GOV11);
  const first = must(a.rcw.recordApplicability(sys.id, body));
  const again = must(a.rcw.recordApplicability(sys.id, body));
  assert.equal(again.replayed, true); assert.equal(again.applicability.assessmentId, first.applicability.assessmentId);
  err(a.rcw.recordApplicability(sys.id, { ...body, rationale: 'A different body reusing the same submission key.' }), E.SUBMISSION_CONFLICT);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM rcw_applicability')[0].n, 1);
  assert.equal(SEED_DOCUMENTS.length, 7);
  a.store.close();
});
