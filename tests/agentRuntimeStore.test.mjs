import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { INCIDENT_MANAGEMENT_TABLES } from '../server/adapters/sqliteIncidentManagementOps.mjs';
import { OPERATING_MODEL_TABLES } from '../server/adapters/sqliteOperatingModelOps.mjs';
import { createGovernanceAlertOps, rebuildAlertTableIfNeeded } from '../server/adapters/sqliteGovernanceAlertOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createLlmRagGovernanceService } from '../server/application/llmRagGovernanceService.mjs';
import { createAgentRuntimeGovernanceService } from '../server/application/agentRuntimeGovernanceService.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { RAG_CONFIG, PROMPT, SOURCE, DOCUMENTS, TEST_CASES, EXEC_BREACHING } from './helpers/llmRagFixtures.mjs';
import { TOOLS, ORCHESTRATOR, WORKER, policy, violatingEvents, conformantEvents, incompleteEvents } from './helpers/agentRuntimeFixtures.mjs';
import { REGULATORY_CROSSWALK_TABLES } from '../server/adapters/sqliteRegulatoryCrosswalkOps.mjs';

// QUICKWIN-20 — agentic runtime governance persistence against a real registry SQLite file: QUICKWIN-19 → 20
// migration (every earlier alert, acknowledgment, event, run, rule version, sequence, index and trigger preserved;
// rollback on injected failure with the prior foreign-key setting restored), catalog-revision pinning and preserved
// policy revisions, stale-revision conflicts, cross-system isolation, run sealing, database-level immutability, the
// alert lifecycle on the QUICKWIN-16 engine (acknowledge ≠ clear; incidents never clear; incomplete / insufficient
// evidence and removed limits never clear; recurrence), provider-failure hardening and close / reopen recovery.
// SQLite triggers make silent rewrites harder; they do not make the file tamper-proof.

const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const now = () => new Date((clock += 1000));
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const AGT = 'AGENT_RUNTIME';

function setup(path, { wrapStore } = {}) {
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500 });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now });
  const monitoring = createGovernanceMonitoringService({ store: wrapStore ? wrapStore(store) : store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const after = () => { const o = monitoring.evaluate('MANUAL'); return o.ok ? { triggered: true, run: o.run } : { triggered: false }; };
  const llm = createLlmRagGovernanceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onEvaluationRecorded: after });
  const agt = createAgentRuntimeGovernanceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onEvaluationRecorded: after });
  return { store, registry, monitoring, llm, agt };
}
const register = (registry, name = 'Support Agent ' + randomUUID().slice(0, 6), systemType = 'AGENTIC_AI') => { const r = registry.register({ name, purpose: 'Synthetic agentic support system for QW20 tests', owner: 'AI Platform', systemType, domain: 'Retail', lifecycleStage: 'PRODUCTION', submissionKey: randomUUID() }); assert.equal(r.ok, true, JSON.stringify(r)); return r.record; };
const must = (o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 600)); return o; };
const key = () => randomUUID();

/** Six tools, orchestrator + worker, the synthetic policy attached to the orchestrator. */
function buildCatalog(agt, id, over = {}) {
  const tools = TOOLS.map((t) => must(agt.createTool(id, { ...t, submissionKey: key() })).tool);
  const orch = must(agt.createAgent(id, { ...ORCHESTRATOR, submissionKey: key() })).agent;
  const work = must(agt.createAgent(id, { ...WORKER, submissionKey: key() })).agent;
  const pol = must(agt.createPolicy(id, { ...policy(orch.agentId, work.agentId, over), submissionKey: key() })).policy;
  must(agt.reviseAgent(id, orch.agentId, { changes: { policyId: pol.policyId }, expectedRevision: 1, changeReason: 'Attach the runtime policy', submissionKey: key() }));
  return { tools, orch, work, pol };
}
const record = (agt, id, agentId, sourceRunId, events) => must(agt.createRun(id, { agentId, sourceRunId, sourceName: 'trace.json', provenance: 'Synthetic recorded trace (QW20 store test).', events, submissionKey: key() })).run;
const evaluate = (agt, id, runId) => must(agt.evaluateRun(id, runId, { submissionKey: key() }));
const agtAlerts = (store) => store.listAlerts().alerts.filter((a) => a.category === AGT);
const byRule = (alerts, ruleId) => alerts.filter((a) => a.ruleId === ruleId);

/** Turn a freshly created database back into the exact QUICKWIN-19 shape (alerts CHECK lists, no agent_rt tables / GMR-AGT rows). */
function downgradeToQw19(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  // QUICKWIN-21: a genuine QW19 database has neither the AI lineage CHECK values, tables nor GMR-LIN rule versions either.
  const qw19 = ddl.replaceAll(",'OPERATING_MODEL_RECORD'", '').replaceAll(",'GOVERNANCE_OPERATING_MODEL'", '').replaceAll(",'INCIDENT_RECORD'", '').replaceAll(",'INCIDENT_MANAGEMENT'", '').replaceAll(",'REGULATORY_CROSSWALK_RECORD'", '').replaceAll(",'REGULATORY_TRACEABILITY'", '').replaceAll(",'THIRD_PARTY_RECORD'", '').replaceAll(",'THIRD_PARTY_RISK'", '').replaceAll(",'AI_LINEAGE_RECORD'", '').replaceAll(",'AI_LINEAGE'", '').replaceAll(",'AGENT_RUNTIME_EVALUATION'", '').replaceAll(",'AGENT_RUNTIME'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v19');
  assert.notEqual(qw19, ddl);
  assert.doesNotMatch(qw19, /AGENT_RUNTIME/);
  const tables = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'agent_rt_%'").map((r) => r.name);
  assert.equal(tables.length, 16);
  const lineage = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ai_lineage_%'").map((r) => r.name);
  assert.equal(lineage.length, 9);
  // QUICKWIN-22: nor the third-party AI risk tables / GMR-TPR rule versions.
  const tpr = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'tpr_%'").map((r) => r.name);
  assert.equal(tpr.length, 13);
  // QUICKWIN-23: nor the regulatory crosswalk tables / GMR-REG rule versions.
  const rcw = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'rcw_%'").map((r) => r.name);
  const inc = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'inc_%'").map((r) => r.name);
  assert.deepEqual([...inc].sort(), [...INCIDENT_MANAGEMENT_TABLES].sort());
  assert.deepEqual([...rcw].sort(), [...REGULATORY_CROSSWALK_TABLES].sort());
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw19}; INSERT INTO governance_alerts_v19 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v19 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${[...inc, ...rcw, ...tpr, ...tables, ...lineage].map((t) => `DROP TABLE ${t};`).join(' ')}
    ${OPERATING_MODEL_TABLES.map((t) => `DROP TABLE ${t};`).join(' ')} /* QUICKWIN-25 gom_ tables are not part of the older database */
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-OPS-%' OR rule_id LIKE 'GMR-AGT-%' OR rule_id LIKE 'GMR-LIN-%' OR rule_id LIKE 'GMR-TPR-%' OR rule_id LIKE 'GMR-REG-%' OR rule_id LIKE 'GMR-INC-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'RAG_EVALUATION'/); assert.match(after, /'LLM_RAG_EVALUATION'/); assert.doesNotMatch(after, /AGENT_RUNTIME/); assert.doesNotMatch(after, /AI_LINEAGE|THIRD_PARTY|REGULATORY/);
}

/** A real QW19 LLM / RAG breach with alerts and one acknowledgment. */
function seedQw19(a, sys) {
  const c = must(a.llm.createConfiguration(sys.id, { ...structuredClone(RAG_CONFIG), submissionKey: key() })).configuration;
  const p = must(a.llm.createPrompt(sys.id, { configurationId: c.configurationId, ...PROMPT, submissionKey: key() })).prompt;
  const src = must(a.llm.createSource(sys.id, { configurationId: c.configurationId, ...SOURCE, submissionKey: key() })).source;
  for (const d of DOCUMENTS) must(a.llm.registerDocument(sys.id, { knowledgeSourceId: src.knowledgeSourceId, ...structuredClone(d), submissionKey: key() }));
  const snap = must(a.llm.createSnapshot(sys.id, { configurationId: c.configurationId, label: 'Policy snapshot v1', submissionKey: key() })).snapshot;
  const suite = must(a.llm.createSuite(sys.id, { configurationId: c.configurationId, name: 'Regression suite', knowledgeSnapshotId: snap.snapshotId, testCases: structuredClone(TEST_CASES), submissionKey: key() })).suite;
  must(a.llm.submitEvaluation(sys.id, { configurationId: c.configurationId, expectedConfigurationRevision: 1, suiteId: suite.suiteId, suiteRevision: suite.currentRevision, promptTemplateId: p.promptTemplateId, promptRevision: p.currentRevision,
    knowledgeSnapshotId: snap.snapshotId, modelVersion: '2026.11', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'recorded.json', provenance: 'Synthetic QW19 executions.', executions: structuredClone(EXEC_BREACHING), submissionKey: key() }));
  const llmAlert = a.store.listAlerts().alerts.find((x) => x.category === 'LLM_EVALUATION' || x.category === 'RAG_EVALUATION');
  assert.ok(llmAlert);
  must(a.monitoring.acknowledge(llmAlert.alertId, { note: 'Investigating before the QW20 upgrade', expectedRevision: llmAlert.revision, submissionKey: key() }));
}

test('QUICKWIN-19 database migrates: LLM / RAG and earlier alerts, acknowledgments, history, runs, rules, sequences, indexes and triggers preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const rag = register(a.registry, 'QW19 Migration Fixture', 'RAG');
  seedQw19(a, rag);
  a.store.close();
  downgradeToQw19(path);
  const T = ['governance_alerts', 'governance_alert_events', 'governance_monitoring_runs', 'registered_ai_systems', 'llm_rag_configurations', 'llm_rag_evaluations', 'llm_rag_findings'];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const rulesBefore = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  const seqBefore = raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'agent_rt_%' AND name NOT LIKE 'ai_lineage_%' AND name NOT LIKE 'tpr_%' AND name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name");
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name NOT LIKE 'agent_rt_%' AND tbl_name NOT LIKE 'ai_lineage_%' AND tbl_name NOT LIKE 'tpr_%' AND tbl_name NOT LIKE 'rcw_%' AND tbl_name NOT LIKE 'inc_%' AND tbl_name NOT LIKE 'gom_%' ORDER BY name");
  const objectsBefore = objects();
  assert.ok(before.governance_alerts.some((r) => r.acknowledgment === 'ACKNOWLEDGED'));
  assert.ok(before.governance_alerts.some((r) => r.category === 'LLM_EVALUATION' || r.category === 'RAG_EVALUATION'));
  assert.equal(rulesBefore.length, 23);

  const b = setup(path); // QUICKWIN-20 opens the QUICKWIN-19 database
  assert.equal(b.store.status().available, true);
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(ddl, /'AGENT_RUNTIME'/); assert.match(ddl, /'AGENT_RUNTIME_EVALUATION'/);
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], `${t} preserved row-for-row`);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid').slice(0, rulesBefore.length), rulesBefore, 'existing rule versions untouched');
  assert.deepEqual(raw(path, "SELECT rule_id FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-AGT-%' ORDER BY rule_id").map((r) => r.rule_id), ['GMR-AGT-001', 'GMR-AGT-002', 'GMR-AGT-003', 'GMR-AGT-004', 'GMR-AGT-005', 'GMR-AGT-006']);
  assert.deepEqual(raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'agent_rt_%' AND name NOT LIKE 'ai_lineage_%' AND name NOT LIKE 'tpr_%' AND name NOT LIKE 'rcw_%' AND name NOT LIKE 'inc_%' AND name NOT LIKE 'gom_%' ORDER BY name"), seqBefore, 'sequences preserved');
  assert.deepEqual(objects(), objectsBefore, 'indexes and triggers preserved');
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  assert.equal(raw(path, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name LIKE 'agent_rt_%'")[0].n, 16);
  // The migrated database accepts agentic runtime alerts next to the preserved earlier alerts.
  const sys = register(b.registry);
  const c = buildCatalog(b.agt, sys.id);
  const run = record(b.agt, sys.id, c.orch.agentId, 'RUN-SYN-001', violatingEvents());
  assert.equal(evaluate(b.agt, sys.id, run.runId).evaluation.overallOutcome, 'POLICY_VIOLATION');
  assert.equal(agtAlerts(b.store).length, 5);
  const earlier = (rows) => rows.filter((r) => r.category !== AGT).map((r) => [r.alert_id, r.category, r.acknowledgment]);
  assert.deepEqual(earlier(raw(path, 'SELECT * FROM governance_alerts WHERE seq <= ? ORDER BY seq', before.governance_alerts.at(-1).seq)), earlier(before.governance_alerts));
  b.store.close();
  const again = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq');
  setup(path).store.close();
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), again, 'reopening an upgraded database is a no-op');
});

test('migration failure rolls back completely and restores the prior foreign-key setting', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a.registry);
  assert.equal(a.monitoring.evaluate('MANUAL').ok, true);
  a.store.close();
  downgradeToQw19(path);
  const row = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq LIMIT 1')[0];
  // An orphan alert row (unknown system) makes the post-rebuild foreign_key_check fail.
  exec(path, `PRAGMA foreign_keys=OFF; INSERT INTO governance_alerts (alert_id, correlation_key, system_id, rule_id, rule_version, severity, category, source_type, source_record_id, source_revision, title, description, context, condition_state, acknowledgment, actor_verification, evaluation_result, first_detected_at, occurrence, occurrence_detected_at, last_evaluated_at, last_evaluation_id, updated_at, revision)
    VALUES ('GAL-EEEEEEEEEEEEEEEE', 'AIS-EEEEEEEEEEEE|GMR-COV-001|x', 'AIS-EEEEEEEEEEEE', 'GMR-COV-001', 1, 'INFO', 'COVERAGE', 'REGISTERED_SYSTEM', 'x', 'x', 't', 'd', '{}', 'ACTIVE', 'UNACKNOWLEDGED', 'unverified', 'CONDITION_PRESENT', '${row.first_detected_at}', 1, '${row.first_detected_at}', '${row.first_detected_at}', '${row.last_evaluation_id}', '${row.first_detected_at}', 1);`);
  const ddlBefore = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const rowsBefore = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq');
  for (const prior of ['ON', 'OFF']) {
    const db = new DatabaseSync(path);
    try {
      db.exec(`PRAGMA foreign_keys = ${prior}`);
      assert.throws(() => rebuildAlertTableIfNeeded(db), /foreign key check failed/);
      assert.equal(Number(db.prepare('PRAGMA foreign_keys').get().foreign_keys), prior === 'ON' ? 1 : 0, `prior setting ${prior} restored`);
      assert.equal(db.isTransaction, false);
    } finally { db.close(); }
    assert.equal(String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql), ddlBefore, 'original table definition kept');
    assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), rowsBefore, 'every row kept');
  }
  const failed = createSqliteSystemRegistryStore({ filePath: path, capacity: 500 });
  assert.equal(failed.status().available, false, 'the store refuses to run on a database it could not migrate');
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), rowsBefore);
  // Additive, idempotent steps that precede the rebuild (rule definitions, empty agent_rt tables) may exist; no agentic runtime record does.
  assert.equal(raw(path, 'SELECT COUNT(*) AS n FROM agent_rt_runs')[0].n, 0);
});

test('catalog revisions pin runs; policy revisions are preserved; stale updates conflict; systems are isolated', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry), other = register(a.registry);
  const c = buildCatalog(a.agt, sys.id);
  // 6 tools + 2 agents + 1 policy + 1 agent revision = catalog revision 10 (counted by hand).
  assert.equal(must(a.agt.overview(sys.id)).catalogRevision, 10);
  const pinned = record(a.agt, sys.id, c.orch.agentId, 'RUN-PIN', violatingEvents('RUN-PIN'));
  assert.deepEqual([pinned.catalogRevision, pinned.agentRevision, pinned.policyRevision], [10, 2, 1]);
  // Policy revision 2 raises the token limit to 30000 AFTER the run was recorded.
  const lim = { ...policy(c.orch.agentId, c.work.agentId).limits, maxReportedTokens: 30000 };
  const r2 = must(a.agt.revisePolicy(sys.id, c.pol.policyId, { changes: { limits: lim }, expectedRevision: 1, changeReason: 'Raise the synthetic token limit', submissionKey: key() }));
  assert.equal(r2.policy.currentRevision ?? r2.policy.revision, 2);
  // A second writer that still holds revision 1 is refused (no silent overwrite).
  const stale = a.agt.revisePolicy(sys.id, c.pol.policyId, { changes: { limits: { ...lim, maxReportedTokens: 1 } }, expectedRevision: 1, changeReason: 'Stale edit', submissionKey: key() });
  assert.equal(stale.ok, false); assert.match(stale.error.code, /STALE_REVISION$/);
  assert.equal(must(a.agt.overview(sys.id)).catalogRevision, 11);
  // The pinned run is evaluated against revision 1 (threshold 20000 → 25000 is a violation).
  const e1 = evaluate(a.agt, sys.id, pinned.runId).evaluation;
  assert.equal(e1.policyRevision, 1); assert.equal(e1.catalogRevision, 10);
  const tok1 = e1.findings.find((f) => f.findingKey === 'LIM:REPORTED_TOKENS');
  assert.deepEqual([tok1.outcome, tok1.measured, tok1.threshold], ['POLICY_VIOLATION', 25000, 20000]);
  // A new run of the same trace pins revision 2 (threshold 30000 → within the limit).
  const fresh = record(a.agt, sys.id, c.orch.agentId, 'RUN-PIN-2', violatingEvents('RUN-PIN-2'));
  assert.equal(fresh.policyRevision, 2); assert.equal(fresh.catalogRevision, 11);
  const tok2 = evaluate(a.agt, sys.id, fresh.runId).evaluation.findings.find((f) => f.findingKey === 'LIM:REPORTED_TOKENS');
  assert.deepEqual([tok2.outcome, tok2.measured, tok2.threshold], ['POLICY_CONFORMANT', 25000, 30000]);
  // Both revisions are kept; revision 1 still carries the original threshold.
  const pd = must(a.agt.policyDetail(sys.id, c.pol.policyId));
  assert.equal(pd.revisions.length, 2);
  const rev1 = pd.revisions.find((r) => r.revision === 1);
  assert.equal((rev1.definition ?? rev1).limits.maxReportedTokens, 20000);
  // The stored evaluation of the pinned run is unchanged after the revision.
  assert.deepEqual(must(a.agt.evaluationDetail(sys.id, e1.evaluationId)).evaluation.findings.find((f) => f.findingKey === 'LIM:REPORTED_TOKENS').threshold, 20000);
  // Cross-system isolation: another system cannot read or use these records.
  assert.equal(a.agt.policyDetail(other.id, c.pol.policyId).ok, false);
  assert.equal(a.agt.runDetail(other.id, pinned.runId).ok, false);
  assert.equal(a.agt.evaluationDetail(other.id, e1.evaluationId).ok, false);
  assert.equal(a.agt.agentDetail(other.id, c.orch.agentId).ok, false);
  const foreign = a.agt.createRun(other.id, { agentId: c.orch.agentId, sourceRunId: 'X', provenance: 'Synthetic recorded trace (QW20 store test).', events: conformantEvents(), submissionKey: key() });
  assert.equal(foreign.ok, false);
  assert.equal(must(a.agt.overview(other.id)).catalogRevision, 0);
  // Unknown system.
  assert.match(a.agt.overview('AIS-000000000000').error.code, /SYSTEM_NOT_FOUND$/);
  a.store.close();
});

test('evaluation seals a run; retention triggers refuse rewritten history', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = buildCatalog(a.agt, sys.id);
  const run = record(a.agt, sys.id, c.orch.agentId, 'RUN-SEAL', violatingEvents('RUN-SEAL'));
  const k = key();
  const first = must(a.agt.evaluateRun(sys.id, run.runId, { submissionKey: k }));
  assert.equal(first.status, 201);
  const replay = must(a.agt.evaluateRun(sys.id, run.runId, { submissionKey: key() }));
  assert.equal(replay.status, 200); assert.equal(replay.replayed, true); assert.equal(replay.evaluation.evaluationId, first.evaluation.evaluationId);
  const app = a.agt.appendEvents(sys.id, run.runId, { events: [{ sourceEventId: 'e13', sequence: 13, eventType: 'AGENT_STEP_RECORDED', agentKey: 'support-orchestrator', timestamp: '2026-11-20T10:05:00Z' }], submissionKey: key() });
  assert.equal(app.ok, false); assert.match(app.error.code, /RUN_SEALED$/);
  a.store.close();
  const refused = (sql) => assert.throws(() => exec(path, sql), /retained|sealed|forward/, sql);
  refused("UPDATE agent_rt_findings SET outcome = 'POLICY_CONFORMANT'");
  refused('DELETE FROM agent_rt_findings');
  refused("UPDATE agent_rt_events SET output_excerpt = 'rewritten'");
  refused('DELETE FROM agent_rt_events');
  refused("UPDATE agent_rt_evaluations SET overall_outcome = 'POLICY_CONFORMANT'");
  refused('DELETE FROM agent_rt_runs');
  refused('UPDATE agent_rt_runs SET sealed_at = NULL, evaluation_id = NULL');
  refused("UPDATE agent_rt_runs SET provenance = 'rewritten'");
  refused('UPDATE agent_rt_policy_revisions SET definition_sha256 = definition_sha256');
  refused('UPDATE agent_rt_agent_revisions SET revision = revision');
  refused('DELETE FROM agent_rt_agents');
  refused('UPDATE agent_rt_catalog SET catalog_revision = catalog_revision - 1');
  refused("DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-AGT-%'");
  assert.equal(raw(path, 'SELECT COUNT(*) AS n FROM agent_rt_findings')[0].n, first.evaluation.findings.length);
});

test('alert lifecycle on the QW16 engine: incidents never clear, acknowledge ≠ clear, incomplete / removed limits never clear, recurrence, restart', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  let a = setup(path);
  const sys = register(a.registry);
  const c = buildCatalog(a.agt, sys.id);
  // 1. Violating run: 2 tool-policy (e05 out of scope, e09 denylisted), 1 unverified approval (e08), 1 marker (e10), 1 limit (tokens).
  const v1 = evaluate(a.agt, sys.id, record(a.agt, sys.id, c.orch.agentId, 'RUN-A', violatingEvents('RUN-A')).runId);
  assert.equal(v1.monitoring.triggered, true);
  let al = agtAlerts(a.store);
  assert.deepEqual(al.map((x) => x.ruleId).sort(), ['GMR-AGT-001', 'GMR-AGT-001', 'GMR-AGT-002', 'GMR-AGT-004', 'GMR-AGT-005']);
  assert.ok(al.every((x) => x.conditionState === 'ACTIVE' && x.sourceType === 'AGENT_RUNTIME_EVALUATION'));
  const tool = byRule(al, 'GMR-AGT-001').map((x) => x.context.sourceEventId).sort();
  assert.deepEqual(tool, ['e05', 'e09']);
  const apr = byRule(al, 'GMR-AGT-002')[0];
  assert.equal(apr.context.approvalStatus, 'REPORTED_UNVERIFIED'); assert.equal(apr.context.sourceEventId, 'e08');
  const lim = byRule(al, 'GMR-AGT-004')[0];
  assert.deepEqual([lim.context.checkCode, lim.context.measured, lim.context.threshold, lim.context.checkCurrentlyConfigured], ['REPORTED_TOKENS', 25000, 20000, true]);
  assert.equal(lim.correlationKey ?? `${sys.id}|GMR-AGT-004|${c.orch.agentId}:${c.pol.policyId}:REPORTED_TOKENS:20000`, `${sys.id}|GMR-AGT-004|${c.orch.agentId}:${c.pol.policyId}:REPORTED_TOKENS:20000`);
  // 2. Acknowledge: recorded, the condition stays ACTIVE.
  must(a.monitoring.acknowledge(lim.alertId, { note: 'Investigating the synthetic token overrun', expectedRevision: lim.revision, submissionKey: key() }));
  const ack = agtAlerts(a.store).find((x) => x.alertId === lim.alertId);
  assert.equal(ack.acknowledgment, 'ACKNOWLEDGED'); assert.equal(ack.conditionState, 'ACTIVE');
  // 3. Incomplete run (no usage, no terminal event): GMR-AGT-006 raised; the limit cannot be cleared by missing evidence.
  const inc = evaluate(a.agt, sys.id, record(a.agt, sys.id, c.orch.agentId, 'RUN-I', incompleteEvents()).runId);
  assert.equal(inc.evaluation.overallOutcome, 'INSUFFICIENT_EVIDENCE');
  assert.equal(inc.evaluation.findings.find((f) => f.findingKey === 'LIM:REPORTED_TOKENS').outcome, 'INSUFFICIENT_EVIDENCE');
  al = agtAlerts(a.store);
  assert.equal(byRule(al, 'GMR-AGT-006').length, 1);
  assert.equal(al.find((x) => x.alertId === lim.alertId).conditionState, 'ACTIVE', 'insufficient evidence never clears');
  // 4. Compatible conformant run (same agent, policy revision, threshold): the ongoing limit condition clears; incidents stay.
  const ok1 = evaluate(a.agt, sys.id, record(a.agt, sys.id, c.orch.agentId, 'RUN-C', conformantEvents()).runId);
  assert.equal(ok1.evaluation.overallOutcome, 'POLICY_CONFORMANT');
  assert.equal(ok1.monitoring.run.clearedAlerts, 1);
  al = agtAlerts(a.store);
  const cleared = al.find((x) => x.alertId === lim.alertId);
  assert.equal(cleared.conditionState, 'CLEARED'); assert.equal(cleared.acknowledgment, 'ACKNOWLEDGED');
  assert.ok(al.filter((x) => x.ruleId !== 'GMR-AGT-004').every((x) => x.conditionState === 'ACTIVE'), 'recorded incidents are never cleared by a later compliant run');
  const hist = a.store.alertDetail({ alertId: lim.alertId, eventLimit: 50 });
  assert.equal(hist.found, true);
  assert.deepEqual(hist.events.map((x) => x.eventType), ['CLEARED', 'ACKNOWLEDGED', 'DETECTED'], 'history retained (newest first)');
  // 5. Recurrence: another breach of the same configured threshold re-activates the SAME alert (occurrence 2).
  evaluate(a.agt, sys.id, record(a.agt, sys.id, c.orch.agentId, 'RUN-A2', violatingEvents('RUN-A2')).runId);
  al = agtAlerts(a.store);
  const rec = al.find((x) => x.alertId === lim.alertId);
  assert.equal(rec.conditionState, 'ACTIVE'); assert.equal(rec.occurrence, 2);
  assert.equal(byRule(al, 'GMR-AGT-004').length, 1);
  assert.equal(byRule(al, 'GMR-AGT-001').length, 4, 'each recorded incident is its own alert');
  // 6. Removing the limit from the policy does NOT clear the breach: it is reported as no longer configured.
  const noTok = { ...policy(c.orch.agentId, c.work.agentId).limits, maxReportedTokens: null };
  must(a.agt.revisePolicy(sys.id, c.pol.policyId, { changes: { limits: noTok }, expectedRevision: 1, changeReason: 'Remove the synthetic token limit', submissionKey: key() }));
  const mr = a.monitoring.evaluate('MANUAL');
  assert.equal(mr.ok, true); assert.equal(mr.run.clearedAlerts, 0);
  const susp = agtAlerts(a.store).find((x) => x.alertId === lim.alertId);
  assert.equal(susp.conditionState, 'ACTIVE'); assert.equal(susp.context.checkCurrentlyConfigured, false); assert.match(susp.sourceRevision, /\|suspended$/);
  // 7. Hard close / reopen: identical alerts, runs, evaluations and monitoring status.
  const snap = () => ({ alerts: agtAlerts(a.store).map((x) => [x.alertId, x.ruleId, x.conditionState, x.acknowledgment, x.occurrence, x.sourceRevision]), runs: must(a.agt.listRuns(sys.id, new URLSearchParams())).runs,
    evals: must(a.agt.listEvaluations(sys.id)).evaluations, status: must(a.agt.monitoringStatus(sys.id)).counts, overview: must(a.agt.overview(sys.id)).catalogRevision });
  const pre = snap();
  a.store.close();
  a = setup(path);
  assert.deepEqual(snap(), pre);
  const again = a.monitoring.evaluate('MANUAL');
  assert.equal(again.ok, true); assert.equal(again.run.clearedAlerts, 0); assert.equal(again.run.newAlerts, 0);
  a.store.close();
});

test('missing, throwing or malformed agentic runtime providers never clear alerts', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = buildCatalog(a.agt, sys.id);
  evaluate(a.agt, sys.id, record(a.agt, sys.id, c.orch.agentId, 'RUN-A', violatingEvents('RUN-A')).runId);
  const active = () => agtAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE').map((x) => x.alertId).sort();
  const before = active();
  assert.equal(before.length, 5);
  // 1. Provider missing from the snapshot: SOURCE_UNAVAILABLE, PARTIAL run, nothing cleared.
  const strip = (store) => ({ ...store, evaluate: (q) => store.evaluate({ ...q, decide: (x) => q.decide({ ...x, systems: x.systems.map(({ agentRuntime: _r, ...s }) => s) }) }) });
  const missing = createGovernanceMonitoringService({ store: strip(a.store), resolveSystem: (id) => a.registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const r1 = missing.evaluate('MANUAL');
  assert.equal(r1.ok, true); assert.equal(r1.run.outcome, 'PARTIAL'); assert.equal(r1.run.clearedAlerts, 0);
  for (const id of ['GMR-AGT-001', 'GMR-AGT-004', 'GMR-AGT-006']) assert.equal(r1.run.ruleResults.find((x) => x.ruleId === id).status, 'SOURCE_UNAVAILABLE');
  assert.deepEqual(active(), before);
  // A compliant run evaluated while the provider is missing still cannot clear the limit alert.
  const ok1 = must(a.agt.createRun(sys.id, { agentId: c.orch.agentId, sourceRunId: 'RUN-C', provenance: 'Synthetic recorded trace (QW20 store test).', events: conformantEvents(), submissionKey: key() })).run;
  const stripped = createAgentRuntimeGovernanceService({ resolveSystem: (id) => a.registry.resolve(id), store: a.store, sha256Hex: sha, generateUuid: randomUUID, now, onEvaluationRecorded: () => { const o = missing.evaluate('MANUAL'); return { triggered: o.ok, run: o.run }; } });
  const e = must(stripped.evaluateRun(sys.id, ok1.runId, { submissionKey: key() }));
  assert.equal(e.monitoring.run.clearedAlerts, 0);
  assert.deepEqual(active(), before);
  // 2. Alert ops built without / with a throwing / malformed provider report it unavailable (never "available, no results").
  const db = new DatabaseSync(path);
  try {
    const mk = (extra) => createGovernanceAlertOps({ getDb: () => db, isAvailable: () => true, rollback: () => { try { db.exec('ROLLBACK'); } catch { /* none */ } }, StoreError: Error,
      readRegistryContext: () => ({ record: {}, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0 }), reviewStateForMonitoring: () => ({ total: 0, open: [] }), ...extra });
    for (const extra of [{}, { readAgentRuntimeState: () => { throw new Error('down'); } }, { readAgentRuntimeState: () => ({}) }, { readAgentRuntimeState: () => ({ results: [null] }) }, { readAgentRuntimeState: () => ({ results: 'x' }) }]) {
      let seen = null;
      mk(extra).evaluate({ systemLimit: 500, decide: (x) => { seen = x.systems; return { outcome: 'inspected' }; } });
      assert.ok(seen.length > 0 && seen.every((s) => s.agentRuntime.available === false), JSON.stringify(Object.keys(extra)));
    }
  } finally { db.close(); }
  // 3. The real provider recovers: the latest compatible conformant result now clears the limit alert only.
  const r3 = a.monitoring.evaluate('MANUAL');
  assert.equal(r3.ok, true); assert.equal(r3.run.clearedAlerts, 1);
  assert.equal(active().length, 4);
  a.store.close();
});
