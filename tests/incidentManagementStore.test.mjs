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
import { createIncidentManagementService } from '../server/application/incidentManagementService.mjs';
import { INC_ERROR_CATALOG as E } from '../server/contracts/incidentManagementContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { key, evidenceBody, systemBody, supplierBody, offeringBody, dependencyBody } from './helpers/thirdPartyRiskFixtures.mjs';

// QUICKWIN-24 — incident persistence against a real registry SQLite file: QUICKWIN-23 → 24 additive migration (every
// earlier row, rule version, sequence, index and trigger preserved), an injected migration failure that rolls back
// completely, database-level retention / identity / scope triggers, idempotent replay and conflicts, the GMR-INC-001..003
// lifecycle on the existing QUICKWIN-16 engine (acknowledge ≠ clear, missing date ≠ clear, closure ≠ clear) and
// close / reopen durability. Synthetic systems and evidence only; expected values are written out independently.

const raw = (/** @type {string} */ file, /** @type {string} */ sql, /** @type {any[]} */ ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (/** @type {string} */ file, /** @type {string} */ sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
const sha = (/** @type {string} */ t) => createHash('sha256').update(t).digest('hex');
const must = (/** @type {any} */ o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 700)); return o; };
const err = (/** @type {any} */ o, /** @type {{ code: string }} */ e) => { assert.equal(o.ok, false, JSON.stringify(o).slice(0, 300)); assert.equal(o.error.code, e.code, JSON.stringify(o).slice(0, 500)); return o; };
const GOV11 = 'RCR-5EED000000000101';

/** @param {string} path @param {{ failMigration?: boolean, today?: string }} [o] */
function setup(path, o = {}) {
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500, incidentOptions: { failMigration: o.failMigration, today: o.today ? () => /** @type {string} */ (o.today) : undefined } });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const monitoring = createGovernanceMonitoringService({ store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now: () => new Date() });
  const after = () => { const r = monitoring.evaluate('MANUAL'); return r.ok ? { triggered: true, newAlerts: r.run.newAlerts, clearedAlerts: r.run.clearedAlerts } : { triggered: false }; };
  const evidence = createEvidenceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), findAssessment: () => ({ ok: true, record: null }), latestAssessment: () => ({ ok: true, record: null }) });
  const tpr = createThirdPartyRiskService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), onThirdPartyRecorded: after });
  const rcw = createRegulatoryCrosswalkService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), onRegulatoryRecorded: after });
  const inc = createIncidentManagementService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, now: () => new Date(), onIncidentRecorded: after });
  return { store, registry, monitoring, evidence, tpr, rcw, inc };
}
const register = (/** @type {any} */ a, /** @type {string} */ name) => must(a.registry.register(systemBody(name))).record;
const upload = (/** @type {any} */ a, /** @type {string} */ id, /** @type {string} */ title) => must(a.evidence.create(id, evidenceBody(title))).record;
const incAlerts = (/** @type {any} */ store) => store.listAlerts().alerts.filter((/** @type {any} */ x) => x.category === 'INCIDENT_MANAGEMENT');
const activeIds = (/** @type {any} */ store) => incAlerts(store).filter((/** @type {any} */ x) => x.conditionState === 'ACTIVE').map((/** @type {any} */ x) => x.ruleId).sort();
const incBody = (over = {}) => ({ title: 'Assistant quoted an outdated refund window', description: 'Synthetic: the assistant quoted a 14-day refund window instead of 30 days.',
  category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT', detectionSource: 'USER_OR_CUSTOMER_REPORT', reporterName: 'Synthetic Support Agent', submissionKey: key(), ...over });
const triageBody = (rev = 1, changes = {}) => ({ changes: { assignedOwner: 'Support AI Owner', ...changes }, expectedRevision: rev, changeReason: 'Initial triage recorded by the lead', declaredActor: 'Triage Lead', submissionKey: key() });
const step = (/** @type {string} */ toStatus, /** @type {number} */ rev) => ({ toStatus, reason: `Moving to ${toStatus} after review`, declaredActor: 'Incident Lead', expectedRevision: rev, submissionKey: key() });

/** A genuine QUICKWIN-23 database: no incident CHECK values, inc_ tables or GMR-INC rule versions. @param {string} path */
function downgradeToQw23(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const qw23 = ddl.replaceAll(",'OPERATING_MODEL_RECORD'", '').replaceAll(",'GOVERNANCE_OPERATING_MODEL'", '').replaceAll(",'INCIDENT_RECORD'", '').replaceAll(",'INCIDENT_MANAGEMENT'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v23');
  assert.notEqual(qw23, ddl);
  const inc = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inc_%'").map((r) => String(r.name));
  assert.deepEqual([...inc].sort(), [...INCIDENT_MANAGEMENT_TABLES].sort());
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw23}; INSERT INTO governance_alerts_v23 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v23 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${inc.map((t) => `DROP TABLE ${t};`).join(' ')}
    ${OPERATING_MODEL_TABLES.map((t) => `DROP TABLE ${t};`).join(' ')} /* QUICKWIN-25 gom_ tables are not part of the older database */
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%' OR rule_id LIKE 'GMR-INC-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'REGULATORY_TRACEABILITY'/); assert.doesNotMatch(after, /INCIDENT/);
}

test('[39, 40] QUICKWIN-23 database migrates additively: QW14 evidence, QW22 / QW23 records, alerts, acknowledgments, rules, sequences, indexes and triggers preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'QW23 Migration Fixture');
  upload(a, sys.id, 'Pre-migration evidence');
  const sup = must(a.tpr.registerSupplier(supplierBody())).supplier;
  const off = must(a.tpr.registerOffering(sup.supplierId, offeringBody())).offering;
  must(a.tpr.declareDependency(sys.id, dependencyBody(sup.supplierId, off.offeringId)));
  must(a.rcw.recordApplicability(sys.id, { requirementId: GOV11, disposition: 'APPLICABLE_RECORDED', jurisdictionContext: 'Voluntary adoption by the synthetic organization',
    operatorRole: 'ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK', rationale: 'The synthetic governance team records adoption of this outcome for the assistant.', declaredReviewer: 'Synthetic Governance Lead', submissionKey: key() }));
  const tprAlert = a.store.listAlerts().alerts.find((/** @type {any} */ x) => x.ruleId === 'GMR-TPR-001');
  assert.ok(tprAlert, 'a mandatory dependency without an assessment raises GMR-TPR-001');
  must(a.monitoring.acknowledge(tprAlert.alertId, { note: 'Investigating before the QW24 upgrade', expectedRevision: tprAlert.revision, submissionKey: key() }));
  a.store.close();
  downgradeToQw23(path);
  const T = ['registered_ai_systems', 'evidence_records', 'evidence_events', 'governance_alerts', 'governance_alert_events', 'governance_monitoring_runs', ...THIRD_PARTY_RISK_TABLES, ...REGULATORY_CROSSWALK_TABLES];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const rulesBefore = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.equal(rulesBefore.length, 41);
  // rcw_ AUTOINCREMENT counters advance whenever the pre-existing QW23 catalog seed (INSERT OR IGNORE) re-runs on open; the rcw_
  // rows themselves are compared row-for-row above (T), so only those counters are excluded — as in the QW23 migration test.
  const seqBefore = raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' AND name NOT LIKE 'rcw_%' ORDER BY name");
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name NOT LIKE 'inc_%' AND tbl_name NOT LIKE 'gom_%' ORDER BY name");
  const objectsBefore = objects();

  const b = setup(path); // QUICKWIN-24 opens the QUICKWIN-23 database
  assert.equal(b.store.status().available, true);
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], t);
  const rulesAfter = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.deepEqual(rulesAfter.slice(0, 41), rulesBefore, 'the 41 earlier rule versions are untouched');
  assert.deepEqual(rulesAfter.slice(41).map((r) => r.rule_id), ['GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003', 'GMR-OPS-001', 'GMR-OPS-002', 'GMR-OPS-003', 'GMR-OPS-004']); // QUICKWIN-25 appends GMR-OPS
  assert.deepEqual(raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' AND name NOT LIKE 'rcw_%' ORDER BY name"), seqBefore, 'sequences preserved');
  assert.deepEqual(objects(), objectsBefore, 'indexes and triggers preserved');
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(ddl, /'INCIDENT_MANAGEMENT'/); assert.match(ddl, /'INCIDENT_RECORD'/);
  assert.deepEqual(raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inc_%' ORDER BY name").map((r) => r.name), [...INCIDENT_MANAGEMENT_TABLES].sort());
  assert.equal(raw(path, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  assert.equal(b.store.listAlerts().alerts.find((/** @type {any} */ x) => x.alertId === tprAlert.alertId)?.acknowledgment, 'ACKNOWLEDGED', 'alert history continuity');
  // the migrated database accepts incidents (and INCIDENT_MANAGEMENT alerts) next to the preserved records
  must(b.inc.register(sys.id, incBody({ triageDueOn: '2026-01-01' })));
  assert.deepEqual(activeIds(b.store), ['GMR-INC-001']);
  b.store.close();
  const c = setup(path); // idempotent re-open: no duplicate rules, nothing rewritten
  assert.equal(raw(path, 'SELECT count(*) AS n FROM governance_monitoring_rules')[0].n, 48); // QUICKWIN-25: +4 GMR-OPS
  assert.equal(raw(path, 'SELECT count(*) AS n FROM inc_incidents')[0].n, 1);
  c.store.close();
});

test('[40] an injected failure after the QW24 DDL rolls the whole migration back; a later normal start migrates cleanly', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a, 'Rollback Fixture');
  a.store.close();
  downgradeToQw23(path);
  const before = raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY name');
  const rows = raw(path, 'SELECT * FROM registered_ai_systems ORDER BY rowid');
  const b = setup(path, { failMigration: true });
  assert.equal(b.store.status().available, false, 'the store reports unavailable, it never half-migrates');
  err(b.inc.list(rows[0].system_id, new URLSearchParams()), E.UNAVAILABLE);
  b.store.close();
  assert.deepEqual(raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY name'), before, 'schema unchanged');
  assert.deepEqual(raw(path, 'SELECT * FROM registered_ai_systems ORDER BY rowid'), rows);
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'inc_%'")[0].n, 0);
  assert.equal(raw(path, "SELECT count(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-INC-%'")[0].n, 0);
  const c = setup(path);
  assert.equal(c.store.status().available, true);
  assert.equal(raw(path, "SELECT count(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-INC-%'")[0].n, 3);
  c.store.close();
});

test('[2, 11, 23, 25] retention, identity and scope are enforced by the database itself', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Trigger Fixture'), other = register(a, 'Trigger Other');
  const r = must(a.inc.register(sys.id, incBody({ affectedSystemIds: [other.id] })));
  const id = r.incidentId;
  must(a.inc.triage(sys.id, id, triageBody(1)));
  const act = must(a.inc.recordAction(sys.id, id, { actionType: 'INVESTIGATION', description: 'Review the transcripts of the affected chats (declared).', owner: 'Support Ops', declaredActor: 'Lead', submissionKey: key() }));
  must(a.inc.reviseAction(sys.id, id, act.subjectId, { changes: { status: 'CANCELLED_WITH_REASON', statusReason: 'Superseded by a broader review' }, expectedRevision: 1, changeReason: 'Superseded by a broader review', declaredActor: 'Lead', submissionKey: key() }));
  a.store.close();
  for (const sql of ["UPDATE inc_incident_revisions SET title = 'x'", 'DELETE FROM inc_incident_revisions', 'DELETE FROM inc_events', "UPDATE inc_events SET summary = 'x'", 'DELETE FROM inc_incidents',
    'DELETE FROM inc_actions', 'DELETE FROM inc_affected_systems', "UPDATE inc_submissions SET fingerprint = 'x'", "UPDATE inc_action_revisions SET owner = 'x'"]) {
    assert.throws(() => exec(path, sql), /retained unchanged/, sql);
  }
  assert.throws(() => exec(path, `UPDATE inc_incidents SET system_id = '${other.id}'`), /keeps its identity/);
  assert.throws(() => exec(path, 'UPDATE inc_incidents SET current_revision = current_revision + 2'), /one revision at a time/);
  assert.throws(() => exec(path, "UPDATE inc_actions SET current_revision = current_revision + 1, status = 'IN_PROGRESS'"), /read-only once completed or cancelled/);
  assert.throws(() => exec(path, `INSERT INTO inc_affected_systems VALUES ('${id}', '${sys.id}', 1, 'now', NULL, 'unverified')`), /differs from the primary/);
  assert.throws(() => exec(path, `UPDATE inc_incident_revisions SET reporter_verification = 'verified'`), /retained unchanged/);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM inc_incident_revisions')[0].n, 2);
});

test('[13, 14, 15, 26, 27] idempotent replay, submission conflicts, stale revisions, duplicates, cross-system isolation, close / reopen durability', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'Replay Fixture'), stranger = register(a, 'Unrelated System');
  const body = incBody();
  const first = must(a.inc.register(sys.id, body));
  assert.equal(first.status, 201); assert.equal(first.replayed, false);
  const again = must(a.inc.register(sys.id, body));
  assert.equal(again.replayed, true); assert.equal(again.status, 200); assert.equal(again.incidentId, first.incidentId);
  err(a.inc.register(sys.id, { ...body, description: 'A different description reusing the same submission key.' }), E.SUBMISSION_CONFLICT);
  const dup = err(a.inc.register(sys.id, incBody({ title: '  ASSISTANT quoted an  outdated refund window ' })), E.DUPLICATE_INCIDENT);
  assert.equal(dup.existingIncidentId, first.incidentId);
  const id = first.incidentId;
  err(a.inc.detail(stranger.id, id, new URLSearchParams()), E.INCIDENT_NOT_FOUND);
  err(a.inc.triage(stranger.id, id, triageBody(1)), E.INCIDENT_NOT_FOUND);
  err(a.inc.transition(sys.id, id, step('TRIAGED', 1)), E.TRANSITION_PREREQUISITE);
  must(a.inc.triage(sys.id, id, triageBody(1)));
  err(a.inc.triage(sys.id, id, triageBody(1, { assignedOwner: 'Someone Else' })), E.STALE_REVISION);
  err(a.inc.triage(sys.id, id, triageBody(2)), E.NO_CHANGE);
  err(a.inc.transition(sys.id, id, step('RECOVERING', 2)), E.INVALID_TRANSITION);
  const tr = step('TRIAGED', 2);
  must(a.inc.transition(sys.id, id, tr));
  assert.equal(must(a.inc.transition(sys.id, id, tr)).replayed, true, 'a replayed transition records nothing new');
  assert.equal(must(a.inc.detail(sys.id, id, new URLSearchParams())).incident.currentRevision, 3);
  a.store.close();
  const b = setup(path); // close / reopen: the stored history is read back unchanged
  const d = must(b.inc.detail(sys.id, id, new URLSearchParams()));
  assert.equal(d.incident.status, 'TRIAGED'); assert.equal(d.incident.currentRevision, 3);
  assert.deepEqual(d.history.map((/** @type {any} */ h) => h.eventType), ['REGISTERED', 'TRIAGE_REVISED', 'STATUS_CHANGED'], 'revision history oldest first');
  assert.equal(d.incident.reporterVerification, 'UNVERIFIED'); assert.equal(d.incident.actorVerification, 'UNVERIFIED');
  assert.equal(must(b.inc.timeline(sys.id, id, new URLSearchParams())).events.length, 3);
  b.store.close();
});

test('[33, 34, 35, 21] GMR-INC lifecycle: overdue triage, late open action, reporting review; acknowledge ≠ clear; closure and missing dates never clear', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path, { today: '2026-12-07' });
  const sys = register(a, 'Monitoring Fixture');
  const ev = upload(a, sys.id, 'Incident transcript summary');
  const r = must(a.inc.register(sys.id, incBody({ triageDueOn: '2026-12-01', regulatoryReviewRequired: true })));
  const id = r.incidentId;
  assert.equal(r.monitoring.triggered, true);
  assert.deepEqual(activeIds(a.store), ['GMR-INC-001', 'GMR-INC-003']);
  const a1 = incAlerts(a.store).find((/** @type {any} */ x) => x.ruleId === 'GMR-INC-001');
  assert.equal(a1.sourceRecordId, id); assert.equal(a1.severity, 'WARNING');
  must(a.monitoring.acknowledge(a1.alertId, { note: 'Triage scheduled for this afternoon', expectedRevision: a1.revision, submissionKey: key() }));
  assert.deepEqual(activeIds(a.store), ['GMR-INC-001', 'GMR-INC-003'], 'acknowledging does not clear');
  // removing the due date while the alert is active keeps the condition (suspended), it never clears it
  must(a.inc.triage(sys.id, id, { changes: { triageDueOn: null }, expectedRevision: 1, changeReason: 'Due date withdrawn pending owner', declaredActor: 'Lead', submissionKey: key() }));
  assert.ok(activeIds(a.store).includes('GMR-INC-001'), 'missing information never clears');
  must(a.inc.triage(sys.id, id, triageBody(2)));
  must(a.inc.transition(sys.id, id, step('TRIAGED', 3)));
  assert.deepEqual(activeIds(a.store), ['GMR-INC-003'], 'triage recorded → GMR-INC-001 clears');
  const act = must(a.inc.recordAction(sys.id, id, { actionType: 'CONTAINMENT', description: 'Withdraw the refund answer template (declared, not executed).', owner: 'Support Ops', targetDate: '2026-12-03',
    evidenceLinks: [{ evidenceId: ev.evidenceId, linkReason: 'Transcript summary supports the containment step' }], declaredActor: 'Lead', submissionKey: key() }));
  assert.deepEqual(activeIds(a.store), ['GMR-INC-002', 'GMR-INC-003']);
  assert.equal(incAlerts(a.store).find((/** @type {any} */ x) => x.ruleId === 'GMR-INC-002').sourceRecordId, act.subjectId);
  for (const [i, to] of ['INVESTIGATING', 'RESPONSE_IN_PROGRESS', 'RECOVERING', 'POST_INCIDENT_REVIEW'].entries()) must(a.inc.transition(sys.id, id, step(to, 4 + i)));
  must(a.inc.postReview(sys.id, id, { summary: 'An outdated policy document remained in the knowledge source.', rootCauseState: 'HYPOTHESIS_RECORDED', rootCause: 'Stale document in the RAG source',
    declaredReviewOwner: 'Review Owner', expectedRevision: 0, submissionKey: key() }));
  must(a.inc.reportingReview(sys.id, id, { requirementId: GOV11, disposition: 'LEGAL_REVIEW_REQUIRED', declaredReviewer: 'Synthetic Counsel', reviewDate: '2026-12-06', submissionKey: key() }));
  const closeBody = { closureRationale: 'All declared response steps recorded by the team after the review.', closureDisposition: 'RESPONSE_COMPLETED_RECORDED', declaredActor: 'Lead', expectedRevision: 8, submissionKey: key() };
  const unmet = err(a.inc.close(sys.id, id, closeBody), E.CLOSURE_PREREQUISITES);
  assert.deepEqual(unmet.unmet.map((/** @type {any} */ u) => u.key), ['actionDispositions'], 'only the undisposed open action is missing');
  assert.ok(unmet.unmet[0].message.includes(act.subjectId), 'the open action is named');
  const closed = must(a.inc.close(sys.id, id, { ...closeBody, submissionKey: key(), actionDispositions: [{ actionId: act.subjectId, disposition: 'CARRIED_FORWARD_RECORDED', note: 'Carried into the backlog' }] }));
  const ci = closed.detail.incident;
  assert.equal(ci.status, 'CLOSED'); assert.equal(ci.evidenceBasisState, 'EVIDENCE_LINKED'); assert.equal(ci.postReviewRevisionAtClosure, 1);
  assert.deepEqual(ci.unresolvedAtClosure, ['1 response action(s) remain open (disposed at closure, not completed).', 'Investigation status is NOT_STARTED, not CONCLUDED_RECORDED.',
    'A regulatory reporting review is marked as required and no concluded human review is recorded.', 'Root cause: HYPOTHESIS_RECORDED (no recorded causal conclusion).']);
  assert.deepEqual(activeIds(a.store), ['GMR-INC-002', 'GMR-INC-003'], 'closure clears no alert');
  err(a.inc.reviseAction(sys.id, id, act.subjectId, { changes: { status: 'IN_PROGRESS' }, expectedRevision: 1, changeReason: 'Work started on it', declaredActor: 'Lead', submissionKey: key() }), E.INCIDENT_CLOSED);
  err(a.inc.reportingReview(sys.id, id, { submissionKey: key() }), E.INCIDENT_CLOSED);
  must(a.inc.transition(sys.id, id, { ...step('INVESTIGATING', 9), reason: 'Reopened to record the concluded legal review' }));
  must(a.inc.reportingReview(sys.id, id, { requirementId: GOV11, disposition: 'NOT_RELEVANT_RECORDED', rationale: 'Declared by counsel: not a reportable matter under the pinned reference.', declaredReviewer: 'Synthetic Counsel',
    reviewDate: '2026-12-07', limitations: 'Human review only; unverified; synthetic.', submissionKey: key() }));
  must(a.inc.reviseAction(sys.id, id, act.subjectId, { changes: { status: 'COMPLETED_RECORDED', declaredCompletedOn: '2026-12-07', completionRationale: 'Template withdrawn by support operations (declared).' },
    expectedRevision: 1, changeReason: 'Completion declared by the owner', declaredActor: 'Lead', submissionKey: key() }));
  assert.deepEqual(activeIds(a.store), [], 'recorded completion and a concluded review clear the conditions');
  const all = incAlerts(a.store);
  assert.ok(all.every((/** @type {any} */ x) => x.conditionState === 'CLEARED'));
  const d = must(a.inc.detail(sys.id, id, new URLSearchParams()));
  assert.equal(d.reportingReviews[0].legalDetermination, 'NOT_PERFORMED'); assert.equal(d.reportingReviews[0].deadlineCalculation, 'NOT_PERFORMED');
  assert.equal(d.reportingReviews[0].requirementRevision, 1); assert.ok(d.reportingReviews[0].editionId);
  assert.equal(d.actions[0].completionVerification, 'NOT_VALIDATED'); assert.equal(d.actions[0].execution, 'NONE');
  a.store.close();
});
