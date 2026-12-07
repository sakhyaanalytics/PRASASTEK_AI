import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { INCIDENT_MANAGEMENT_TABLES } from '../server/adapters/sqliteIncidentManagementOps.mjs';
import { OPERATING_MODEL_TABLES } from '../server/adapters/sqliteOperatingModelOps.mjs';
import { AI_LINEAGE_TABLES } from '../server/adapters/sqliteAiLineageOps.mjs';
import { THIRD_PARTY_RISK_TABLES } from '../server/adapters/sqliteThirdPartyRiskOps.mjs';
import { REGULATORY_CROSSWALK_TABLES } from '../server/adapters/sqliteRegulatoryCrosswalkOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createAgentRuntimeGovernanceService } from '../server/application/agentRuntimeGovernanceService.mjs';
import { createAiLineageService } from '../server/application/aiLineageService.mjs';
import { canonicalJson } from '../server/domain/aiLineage.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { TOOLS, ORCHESTRATOR, WORKER, policy } from './helpers/agentRuntimeFixtures.mjs';
import { traceWithUnregisteredTool } from './helpers/aiLineageFixtures.mjs';

// QUICKWIN-21 — AI lineage persistence against a real registry SQLite file: QUICKWIN-20 → 21 additive migration (every
// earlier alert, acknowledgment, run, rule version, sequence, index and trigger preserved), read-only discovery (no
// QW10–QW20 row changes), database-level immutability of revision history and snapshots, digest re-verification,
// optimistic concurrency and idempotent replay, injected discovery failures (INCOMPLETE, never empty; GMR-LIN alerts kept,
// never falsely cleared), and close / reopen recovery. Synthetic data only.

const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
let clock = Date.parse('2026-12-02T10:00:00.000Z');
const now = () => new Date((clock += 1000));
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const key = () => randomUUID();
const must = (o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 600)); return o; };

function setup(path, { faults } = {}) {
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500, lineageFaults: faults });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now });
  const monitoring = createGovernanceMonitoringService({ store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const after = () => { const o = monitoring.evaluate('MANUAL'); return o.ok ? { triggered: true, newAlerts: o.run.newAlerts, clearedAlerts: o.run.clearedAlerts } : { triggered: false }; };
  const agt = createAgentRuntimeGovernanceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onEvaluationRecorded: after });
  const lin = createAiLineageService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, latestAssessment: () => ({ ok: true, record: null }), findAssessment: () => ({ ok: true, record: null }), onLineageRecorded: after });
  return { store, registry, monitoring, agt, lin };
}
const register = (registry, name = 'Lineage System ' + randomUUID().slice(0, 6)) => must(registry.register({ name, purpose: 'Synthetic agentic system for QW21 store tests', owner: 'AI Platform', systemType: 'AGENTIC_AI', domain: 'Retail', lifecycleStage: 'PRODUCTION', submissionKey: key() })).record;
function seedAgents(agt, id) {
  const tools = TOOLS.map((t) => must(agt.createTool(id, { ...t, submissionKey: key() })).tool);
  const orch = must(agt.createAgent(id, { ...ORCHESTRATOR, submissionKey: key() })).agent;
  const work = must(agt.createAgent(id, { ...WORKER, submissionKey: key() })).agent;
  const pol = must(agt.createPolicy(id, { ...policy(orch.agentId, work.agentId), submissionKey: key() })).policy;
  must(agt.reviseAgent(id, orch.agentId, { changes: { policyId: pol.policyId }, expectedRevision: 1, changeReason: 'Attach the runtime policy', submissionKey: key() }));
  const run = must(agt.createRun(id, { agentId: orch.agentId, sourceRunId: 'RUN-LIN-STORE', sourceName: 'trace.json', provenance: 'Synthetic recorded trace (QW21 store test).', events: traceWithUnregisteredTool(), submissionKey: key() })).run;
  must(agt.evaluateRun(id, run.runId, { submissionKey: key() }));
  return { tools, orch, work, pol, run };
}
const external = (lin, id, name = 'Synthetic vector store') => must(lin.registerComponent(id, { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: name, description: 'Synthetic external dependency',
  provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team', submissionKey: key() })).component;
const linAlerts = (store) => store.listAlerts().alerts.filter((a) => a.category === 'AI_LINEAGE');
const QW_TABLES = ['registered_ai_systems', 'agent_rt_agents', 'agent_rt_agent_revisions', 'agent_rt_tools', 'agent_rt_policies', 'agent_rt_runs', 'agent_rt_evaluations', 'agent_rt_findings', 'governance_alerts', 'governance_alert_events', 'governance_monitoring_rules'];
const counts = (path) => Object.fromEntries(QW_TABLES.map((t) => [t, raw(path, `SELECT count(*) AS n FROM ${t}`)[0].n]));

/** Turn a freshly created database back into the exact QUICKWIN-20 shape (no AI lineage CHECK values, tables or GMR-LIN rule rows). */
function downgradeToQw20(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  // QUICKWIN-22: a genuine QW20 database has neither the third-party CHECK values, tables nor GMR-TPR rule versions either.
  const qw20 = ddl.replaceAll(",'OPERATING_MODEL_RECORD'", '').replaceAll(",'GOVERNANCE_OPERATING_MODEL'", '').replaceAll(",'INCIDENT_RECORD'", '').replaceAll(",'INCIDENT_MANAGEMENT'", '').replaceAll(",'REGULATORY_CROSSWALK_RECORD'", '').replaceAll(",'REGULATORY_TRACEABILITY'", '').replaceAll(",'THIRD_PARTY_RECORD'", '').replaceAll(",'THIRD_PARTY_RISK'", '').replaceAll(",'AI_LINEAGE_RECORD'", '').replaceAll(",'AI_LINEAGE'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v20');
  assert.notEqual(qw20, ddl);
  const lineage = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ai_lineage_%'").map((r) => r.name);
  assert.deepEqual([...lineage].sort(), [...AI_LINEAGE_TABLES].sort());
  const tpr = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'tpr_%'").map((r) => r.name);
  assert.deepEqual([...tpr].sort(), [...THIRD_PARTY_RISK_TABLES].sort());
  // QUICKWIN-23: nor the regulatory crosswalk tables / GMR-REG rule versions.
  const rcw = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'rcw_%'").map((r) => r.name);
  const inc = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inc_%'").map((r) => r.name);
  assert.deepEqual([...inc].sort(), [...INCIDENT_MANAGEMENT_TABLES].sort());
  assert.deepEqual([...rcw].sort(), [...REGULATORY_CROSSWALK_TABLES].sort());
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw20}; INSERT INTO governance_alerts_v20 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v20 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${[...inc, ...rcw, ...tpr, ...lineage].map((t) => `DROP TABLE ${t};`).join(' ')}
    ${OPERATING_MODEL_TABLES.map((t) => `DROP TABLE ${t};`).join(' ')} /* QUICKWIN-25 gom_ tables are not part of the older database */
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%' OR rule_id LIKE 'GMR-LIN-%' OR rule_id LIKE 'GMR-TPR-%' OR rule_id LIKE 'GMR-REG-%' OR rule_id LIKE 'GMR-INC-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'AGENT_RUNTIME'/); assert.doesNotMatch(after, /AI_LINEAGE|THIRD_PARTY|REGULATORY/);
}

test('QUICKWIN-20 database migrates additively: agent runtime records, alerts, acknowledgments, rules, sequences, indexes and triggers preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry, 'QW20 Migration Fixture');
  seedAgents(a.agt, sys.id);
  const agtAlert = a.store.listAlerts().alerts.find((x) => x.category === 'AGENT_RUNTIME');
  assert.ok(agtAlert, 'the synthetic trace raises an agent runtime alert');
  must(a.monitoring.acknowledge(agtAlert.alertId, { note: 'Investigating before the QW21 upgrade', expectedRevision: agtAlert.revision, submissionKey: key() }));
  a.store.close();
  downgradeToQw20(path);
  const T = ['governance_alerts', 'governance_alert_events', 'governance_monitoring_runs', 'registered_ai_systems', 'agent_rt_agents', 'agent_rt_runs', 'agent_rt_evaluations', 'agent_rt_findings'];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const rulesBefore = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.equal(rulesBefore.length, 29);
  const seqBefore = raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'ai_lineage_%' AND name NOT LIKE 'tpr_%' AND name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name");
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name NOT LIKE 'ai_lineage_%' AND tbl_name NOT LIKE 'tpr_%' AND tbl_name NOT LIKE 'rcw_%' AND tbl_name NOT LIKE 'inc_%' AND tbl_name NOT LIKE 'gom_%' ORDER BY name");
  const objectsBefore = objects();

  const b = setup(path); // QUICKWIN-21 opens the QUICKWIN-20 database
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], t);
  const rulesAfter = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  assert.deepEqual(rulesAfter.slice(0, 29), rulesBefore, 'earlier rule versions unchanged');
  assert.deepEqual(rulesAfter.slice(29).map((r) => r.rule_id), ['GMR-LIN-001', 'GMR-LIN-002', 'GMR-LIN-003', 'GMR-TPR-001', 'GMR-TPR-002', 'GMR-TPR-003', 'GMR-TPR-004', 'GMR-TPR-005',
    'GMR-REG-001', 'GMR-REG-002', 'GMR-REG-003', 'GMR-REG-004', 'GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003', 'GMR-OPS-001', 'GMR-OPS-002', 'GMR-OPS-003', 'GMR-OPS-004']); // QUICKWIN-25 appends GMR-OPS
  assert.deepEqual(raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'ai_lineage_%' AND name NOT LIKE 'tpr_%' AND name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name"), seqBefore);
  assert.deepEqual(objects(), objectsBefore);
  assert.match(String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql), /'AI_LINEAGE'/);
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name LIKE 'ai_lineage_%'")[0].n, AI_LINEAGE_TABLES.length);
  assert.equal(raw(path, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
  // the migrated system is immediately discoverable
  const o = must(b.lin.overview(sys.id));
  assert.ok(o.counts.components > 5);
  assert.equal(b.store.listAlerts().alerts.find((x) => x.alertId === agtAlert.alertId)?.acknowledgment, 'ACKNOWLEDGED');
  b.store.close();
  const c = setup(path); // idempotent re-open
  assert.equal(raw(path, 'SELECT count(*) AS n FROM governance_monitoring_rules')[0].n, 48); // QUICKWIN-24: +3 GMR-INC; QUICKWIN-25: +4 GMR-OPS
  c.store.close();
});

test('discovery and snapshot generation are read-only for QW10–QW20 records; unresolved tool reference is kept', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const seeded = seedAgents(a.agt, sys.id);
  const before = counts(path);
  const ov = must(a.lin.overview(sys.id));
  assert.equal(ov.completeness, 'COMPLETE');
  const list = must(a.lin.listComponents(sys.id, new URLSearchParams()));
  const keys = list.components.map((c) => c.componentKey);
  assert.ok(keys.includes(`AGENT_CONFIGURATION:${seeded.orch.agentId}`));
  for (const t of seeded.tools) assert.ok(keys.includes(`TOOL_CAPABILITY:${t.toolId}`), t.toolKey);
  const ghost = list.components.find((c) => c.componentKey === 'TOOL_CAPABILITY:unresolved-key:vendor.lookup');
  assert.equal(ghost?.referenceState, 'UNRESOLVED_REFERENCE');
  const s1 = must(a.lin.generateSnapshot(sys.id, { label: 'Release 1', submissionKey: key() }));
  assert.equal(s1.status, 201);
  const s2 = must(a.lin.generateSnapshot(sys.id, { label: 'Release 1 again', submissionKey: key() }));
  assert.equal(s2.duplicateOfLatest, true);
  assert.equal(s2.snapshot.snapshotId, s1.snapshot.snapshotId);
  const before2 = counts(path);
  for (const t of QW_TABLES.filter((x) => !x.startsWith('governance_'))) assert.equal(before2[t], before[t], t);
  const d = must(a.lin.snapshotDetail(sys.id, s1.snapshot.snapshotId));
  assert.equal(d.snapshot.integrity, 'VERIFIED');
  assert.equal(sha(canonicalJson(d.snapshot.content)), d.snapshot.contentSha256);
  a.store.close();
});

test('database-level immutability: revision history and snapshots cannot be updated or deleted; pointers never reactivate', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  seedAgents(a.agt, sys.id);
  const ext = external(a.lin, sys.id);
  const rel = must(a.lin.declareRelationship(sys.id, { relationshipType: 'DEPENDS_ON', sourceKey: `AI_SYSTEM:${sys.id}`, targetKey: ext.componentKey, provenanceType: 'USER_DECLARED', provenanceDescription: 'Synthetic architecture note', submissionKey: key() })).relationship;
  must(a.lin.reviseRelationship(sys.id, rel.relationshipId, { changes: { relationshipStatus: 'RETIRED_RECORDED' }, expectedRevision: 1, changeReason: 'Dependency removed in the synthetic design', submissionKey: key() }));
  must(a.lin.generateSnapshot(sys.id, { label: 'Immutable', submissionKey: key() }));
  a.store.close();
  const refuse = (sql) => assert.throws(() => exec(path, sql), /./, sql);
  for (const t of ['ai_lineage_component_revisions', 'ai_lineage_relationship_revisions', 'ai_lineage_bom_snapshots', 'ai_lineage_bom_components', 'ai_lineage_bom_relationships', 'ai_lineage_bom_sources']) {
    const col = raw(path, `PRAGMA table_info(${t})`).find((c) => c.type === 'TEXT')?.name;
    refuse(`UPDATE ${t} SET ${col} = ${col} || 'x'`);
    refuse(`DELETE FROM ${t}`);
  }
  refuse(`UPDATE ai_lineage_relationships SET status = 'ACTIVE' WHERE relationship_id = '${rel.relationshipId}'`);
  refuse(`DELETE FROM ai_lineage_relationships`);
  refuse(`UPDATE ai_lineage_components SET system_id = 'AIS-FFFFFFFFFFFF'`);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM ai_lineage_relationship_revisions')[0].n, 2);
});

test('writes: stale revisions, submission replay / conflict, provenance never upgraded, cross-system and retired systems refused', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry), other = register(a.registry, 'Other Lineage System');
  seedAgents(a.agt, sys.id);
  const otherSeed = seedAgents(a.agt, other.id);
  const sk = key();
  const body = { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: 'Replay store', description: 'Synthetic external dependency', provenanceType: 'IMPORTED_UNVERIFIED', provenanceDescription: 'Imported from a synthetic sheet', submissionKey: sk };
  const c1 = must(a.lin.registerComponent(sys.id, body));
  const c2 = must(a.lin.registerComponent(sys.id, body));
  assert.equal(c2.replayed, true); assert.equal(c2.component.componentId, c1.component.componentId); assert.equal(c2.monitoring.triggered, false);
  assert.equal(a.lin.registerComponent(sys.id, { ...body, displayName: 'Different' }).error.code, 'AI_LINEAGE_SUBMISSION_CONFLICT');
  assert.equal(c1.component.provenanceType, 'IMPORTED_UNVERIFIED');
  assert.equal(c1.component.referenceState, 'DECLARED_EXTERNAL_RECORD');
  must(a.lin.reviseComponent(sys.id, c1.component.componentKey, { changes: { declaredVersion: '2.0' }, expectedRevision: 1, changeReason: 'Synthetic upgrade', submissionKey: key() }));
  assert.equal(a.lin.reviseComponent(sys.id, c1.component.componentKey, { changes: { declaredVersion: '3.0' }, expectedRevision: 1, changeReason: 'Stale edit', submissionKey: key() }).error.code, 'AI_LINEAGE_STALE_REVISION');
  assert.equal(a.lin.reviseComponent(sys.id, `AGENT_CONFIGURATION:${otherSeed.orch.agentId}`, { changes: { displayName: 'x' }, expectedRevision: 1, changeReason: 'Not allowed', submissionKey: key() }).error.code, 'AI_LINEAGE_METHOD_NOT_ALLOWED');
  // a record of another system is never attachable
  const cross = a.lin.declareRelationship(sys.id, { relationshipType: 'INVOKES_TOOL', sourceKey: `AI_SYSTEM:${sys.id}`, targetKey: `TOOL_CAPABILITY:${otherSeed.tools[0].toolId}`, provenanceType: 'USER_DECLARED', provenanceDescription: 'Attempted cross attach', submissionKey: key() });
  assert.equal(cross.ok, false);
  assert.ok(['AI_LINEAGE_CROSS_SYSTEM_REFUSED', 'AI_LINEAGE_ENDPOINT_NOT_FOUND'].includes(cross.error.code), cross.error.code);
  const sysDep = must(a.lin.declareRelationship(sys.id, { relationshipType: 'DEPENDS_ON', sourceKey: `AI_SYSTEM:${sys.id}`, targetKey: `AI_SYSTEM:${other.id}`, provenanceType: 'USER_DECLARED', provenanceDescription: 'Synthetic upstream system', submissionKey: key() }));
  assert.equal(sysDep.relationship.provenanceType, 'USER_DECLARED');
  assert.equal(sysDep.relationship.dependencyEvidence, 'NOT_VERIFIED');
  const incoming = must(a.lin.listRelationships(other.id));
  assert.ok(incoming.incomingCrossSystem.some((r) => r.relationshipId === sysDep.relationship.relationshipId), 'visible on the target system as incoming');
  const unknown = a.lin.declareRelationship(sys.id, { relationshipType: 'DEPENDS_ON', sourceKey: `AI_SYSTEM:${sys.id}`, targetKey: 'AI_SYSTEM:AIS-FFFFFFFFFFFF', provenanceType: 'USER_DECLARED', provenanceDescription: 'Unknown upstream system', submissionKey: key() });
  assert.equal(unknown.error.code, 'AI_LINEAGE_UNKNOWN_TARGET_SYSTEM');
  must(a.registry.change(sys.id, 'LIFECYCLE', { lifecycleStage: 'RETIRED', expectedRevision: 1, reason: 'Synthetic retirement for lineage tests', submissionKey: key() }));
  assert.equal(a.lin.registerComponent(sys.id, { ...body, displayName: 'After retirement', submissionKey: key() }).error.code, 'AI_LINEAGE_SYSTEM_RETIRED');
  assert.equal(a.lin.generateSnapshot(sys.id, { label: 'After retirement', submissionKey: key() }).error.code, 'AI_LINEAGE_SYSTEM_RETIRED');
  assert.equal(must(a.lin.overview(sys.id)).systemId, sys.id, 'retired systems stay readable');
  a.store.close();
});

test('injected discovery failure: INCOMPLETE (never empty); GMR-LIN rules not evaluated; existing alerts kept, never falsely cleared', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  seedAgents(a.agt, sys.id);
  const ext = external(a.lin, sys.id);
  const rel = must(a.lin.declareRelationship(sys.id, { relationshipType: 'DEPENDS_ON', sourceKey: `AI_SYSTEM:${sys.id}`, targetKey: ext.componentKey, mandatory: true, provenanceType: 'USER_DECLARED', provenanceDescription: 'Mandatory synthetic dependency', submissionKey: key() }));
  assert.equal(rel.monitoring.triggered, true);
  const lin2 = linAlerts(a.store).filter((x) => x.ruleId === 'GMR-LIN-002' && x.conditionState === 'ACTIVE');
  assert.equal(lin2.length, 1, 'mandatory relationship without evidence → GMR-LIN-002');
  assert.equal(lin2[0].sourceRecordId, rel.relationship.relationshipId);
  assert.equal(lin2[0].sourceType, 'AI_LINEAGE_RECORD');
  a.store.close();

  const f = setup(path, { faults: { failSubsystems: new Set(['AGENT_RUNTIME']) } });
  const ov = must(f.lin.overview(sys.id));
  assert.equal(ov.completeness, 'INCOMPLETE');
  assert.ok(ov.incompleteReasons.includes('SOURCE_UNAVAILABLE'));
  assert.equal(ov.sources.find((s) => s.subsystem === 'AGENT_RUNTIME').availability, 'UNAVAILABLE');
  const ms = must(f.lin.monitoringStatus(sys.id));
  assert.equal(ms.available, false);
  // a retired relationship while the source is unavailable never clears its alert
  must(f.lin.reviseRelationship(sys.id, rel.relationship.relationshipId, { changes: { relationshipStatus: 'RETIRED_RECORDED' }, expectedRevision: 1, changeReason: 'Synthetic retirement during outage', submissionKey: key() }));
  must(f.monitoring.evaluate('MANUAL'));
  const kept = linAlerts(f.store).find((x) => x.alertId === lin2[0].alertId);
  assert.equal(kept.conditionState, 'ACTIVE', 'not cleared while lineage is unavailable');
  const snap = must(f.lin.generateSnapshot(sys.id, { label: 'During outage', submissionKey: key() }));
  assert.equal(snap.snapshot.completeness, 'INCOMPLETE');
  f.store.close();

  const g = setup(path); // source back: the retired-but-unfixed relationship keeps the alert (suspended, not cleared)
  must(g.monitoring.evaluate('MANUAL'));
  const still = linAlerts(g.store).find((x) => x.alertId === lin2[0].alertId);
  assert.equal(still.conditionState, 'ACTIVE', 'retiring a relationship is not remediation');
  const st = must(g.lin.monitoringStatus(sys.id));
  assert.equal(st.conditions.find((c) => c.relationshipId === rel.relationship.relationshipId)?.suspended, true);
  g.store.close();
});

test('close / reopen: records, history and snapshots survive; a tampered snapshot is detected and withheld', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  seedAgents(a.agt, sys.id);
  const ext = external(a.lin, sys.id);
  const snap = must(a.lin.generateSnapshot(sys.id, { label: 'Before restart', submissionKey: key() })).snapshot;
  a.store.close();
  const b = setup(path);
  assert.ok(must(b.lin.listComponents(sys.id, new URLSearchParams())).components.some((c) => c.componentKey === ext.componentKey));
  assert.equal(must(b.lin.snapshotDetail(sys.id, snap.snapshotId)).snapshot.integrity, 'VERIFIED');
  b.store.close();
  // simulate out-of-band tampering (triggers must be removed first — SQLite history is not tamper-proof)
  const trig = raw(path, "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'ai_lineage_bom_snapshots'");
  exec(path, `${trig.map((t) => `DROP TRIGGER ${t.name};`).join(' ')} UPDATE ai_lineage_bom_snapshots SET content = replace(content, 'Synthetic vector store', 'Tampered store'); ${trig.map((t) => t.sql + ';').join(' ')}`);
  const c = setup(path);
  const d = must(c.lin.snapshotDetail(sys.id, snap.snapshotId));
  assert.equal(d.snapshot.integrity, 'DIGEST_MISMATCH');
  assert.equal(d.snapshot.content, null);
  assert.equal(c.lin.exportSnapshot(sys.id, snap.snapshotId, new URLSearchParams()).ok, false);
  c.store.close();
});

test('GMR-LIN-003 is never cleared by a snapshot that cannot be compared (tampered digest or incompatible method version); a new compatible snapshot clears it', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  seedAgents(a.agt, sys.id);
  const s1 = must(a.lin.generateSnapshot(sys.id, { label: 'Release 1', submissionKey: key() })).snapshot;
  assert.equal(s1.completeness, 'COMPLETE');
  must(a.agt.createTool(sys.id, { toolKey: 'kb.export', name: 'KB export', description: 'Synthetic export tool', category: 'READ_ONLY_QUERY', accessClass: 'READ', declaredSensitivity: 'INTERNAL', permissionScope: 'Synthetic KB', capabilities: ['export'], submissionKey: key() }));
  must(a.monitoring.evaluate('MANUAL'));
  const raised = linAlerts(a.store).filter((x) => x.ruleId === 'GMR-LIN-003' && x.conditionState === 'ACTIVE');
  assert.equal(raised.length, 1);
  assert.equal(raised[0].sourceRecordId, s1.snapshotId);
  a.store.close();
  const trig = raw(path, "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'ai_lineage_bom_snapshots'");
  const original = raw(path, 'SELECT content, method_version FROM ai_lineage_bom_snapshots WHERE snapshot_id = ?', s1.snapshotId)[0];
  const outOfBand = (/** @type {string} */ sql) => exec(path, `${trig.map((t) => `DROP TRIGGER ${t.name};`).join(' ')} ${sql} ${trig.map((t) => t.sql + ';').join(' ')}`);

  // 1. tampered snapshot (digest mismatch): lineage monitoring unavailable → alert kept
  outOfBand(`UPDATE ai_lineage_bom_snapshots SET content = replace(content, 'kb.search', 'kb.tampered') WHERE snapshot_id = '${s1.snapshotId}';`);
  const b = setup(path);
  must(b.monitoring.evaluate('MANUAL'));
  assert.equal(linAlerts(b.store).find((x) => x.alertId === raised[0].alertId)?.conditionState, 'ACTIVE', 'a digest mismatch never clears');
  b.store.close();

  // 2. digest restored but the only COMPLETE snapshot has another method version: alignment cannot be evaluated → kept
  const esc = (/** @type {string} */ s) => s.replaceAll("'", "''");
  outOfBand(`UPDATE ai_lineage_bom_snapshots SET content = '${esc(String(original.content))}', method_version = 'ai-lineage-bom-v0' WHERE snapshot_id = '${s1.snapshotId}';`);
  const c = setup(path);
  const st = must(c.lin.monitoringStatus(sys.id));
  assert.equal(st.snapshot, null, 'no compatible snapshot is compared');
  must(c.monitoring.evaluate('MANUAL'));
  assert.equal(linAlerts(c.store).find((x) => x.alertId === raised[0].alertId)?.conditionState, 'ACTIVE', 'an incompatible snapshot never clears GMR-LIN-003');

  // 3. a new compatible COMPLETE snapshot aligned with the inventory: evaluated and absent → cleared
  const s2 = must(c.lin.generateSnapshot(sys.id, { label: 'Release 2', submissionKey: key() })).snapshot;
  assert.equal(s2.completeness, 'COMPLETE');
  must(c.monitoring.evaluate('MANUAL'));
  assert.equal(linAlerts(c.store).find((x) => x.alertId === raised[0].alertId)?.conditionState, 'CLEARED');
  c.store.close();
});

test('a failing QUICKWIN-21 migration rolls back completely: no lineage table or GMR-LIN rule remains, QW20 rows untouched; the next open succeeds', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  seedAgents(a.agt, sys.id);
  must(a.monitoring.evaluate('MANUAL'));
  a.store.close();
  downgradeToQw20(path);
  // injected failure late in the lineage schema: an existing TABLE named like one of its indexes
  exec(path, 'CREATE TABLE ai_lineage_relationships_one_active (x INTEGER)');
  const T = ['registered_ai_systems', 'agent_rt_agents', 'agent_rt_runs', 'agent_rt_evaluations', 'agent_rt_findings', 'governance_alerts', 'governance_alert_events', 'governance_monitoring_rules', 'governance_monitoring_runs'];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const objectsBefore = raw(path, "SELECT type, name, sql FROM sqlite_master ORDER BY type, name");
  let available;
  try { const s = createSqliteSystemRegistryStore({ filePath: path, capacity: 500 }); available = s.status().available; s.close(); } catch { available = false; }
  assert.equal(available, false, 'the store reports unavailable instead of running half-migrated');
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], `${t} unchanged after the failed migration`);
  assert.deepEqual(raw(path, "SELECT type, name, sql FROM sqlite_master ORDER BY type, name"), objectsBefore, 'no table, index, trigger or rule row of the failed migration remains');
  assert.equal(raw(path, "SELECT count(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-LIN-%'")[0].n, 0);
  exec(path, 'DROP TABLE ai_lineage_relationships_one_active');
  const b = setup(path);
  assert.equal(b.store.status().available, true);
  assert.equal(raw(path, "SELECT count(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-LIN-%'")[0].n, 3);
  for (const t of T.filter((x) => !x.startsWith('governance_'))) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], `${t} preserved by the successful retry`);
  b.store.close();
});
