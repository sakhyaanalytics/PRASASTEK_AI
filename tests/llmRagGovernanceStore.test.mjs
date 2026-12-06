import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createGovernanceAlertOps, rebuildAlertTableIfNeeded } from '../server/adapters/sqliteGovernanceAlertOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createDriftMonitoringService } from '../server/application/driftMonitoringService.mjs';
import { createPerformanceMonitoringService } from '../server/application/performanceMonitoringService.mjs';
import { createLlmRagGovernanceService } from '../server/application/llmRagGovernanceService.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';
import { binaryCsv, BINARY_CONFIG, REFERENCE_GROUPS, DISPARITY_GROUPS, RECOVERED_GROUPS } from './helpers/performanceDatasets.mjs';
import { RAG_CONFIG, LLM_CONFIG, PROMPT, PROMPT_REVISION_2, SOURCE, DOCUMENTS, SHIPPING_CSV, TEST_CASES, EXEC_BREACHING, EXEC_RESOLVED, EXEC_INSUFFICIENT, EXEC_PARTIAL, LLM_TEST_CASES } from './helpers/llmRagFixtures.mjs';

// QUICKWIN-19 — LLM & RAG governance persistence against a real registry SQLite file: QUICKWIN-18 → 19 alert-table
// migration (every drift / performance / fairness alert, acknowledgment, clearance, event, run, sequence, index and
// trigger preserved; rollback on injected failure; prior foreign-key setting restored), versioned prompts, documents,
// snapshots and suites, cross-system isolation, idempotent replay, retention triggers and database-level refusal of
// inconsistent findings, the full alert lifecycle on the QUICKWIN-16 engine (acknowledge ≠ clear, insufficient / partial
// / changed-rubric evaluations never clear, recurrence), provider-failure hardening and close / reopen recovery.

const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const now = () => new Date((clock += 1000));
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const LLM_CATS = ['LLM_EVALUATION', 'RAG_EVALUATION'];

function setup(path, { wrapStore } = {}) {
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500 });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now });
  const monitoring = createGovernanceMonitoringService({ store: wrapStore ? wrapStore(store) : store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const after = () => { const o = monitoring.evaluate('MANUAL'); return o.ok ? { triggered: true, run: o.run } : { triggered: false }; };
  const drift = createDriftMonitoringService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onWindowEvaluated: after });
  const perf = createPerformanceMonitoringService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onEvaluationRecorded: after });
  const llm = createLlmRagGovernanceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onEvaluationRecorded: after });
  return { store, registry, monitoring, drift, perf, llm };
}
const register = (registry, name = 'Refund Assistant ' + randomUUID().slice(0, 6), systemType = 'RAG') => { const r = registry.register({ name, purpose: 'Synthetic RAG assistant for QW19 tests', owner: 'AI Platform', systemType, domain: 'Retail', lifecycleStage: 'PRODUCTION', submissionKey: randomUUID() }); assert.equal(r.ok, true, JSON.stringify(r)); return r.record; };
const must = (o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 600)); return o; };
/** Configuration, prompt, knowledge source, three documents, a snapshot and the five-case suite. */
function buildRag(llm, id) {
  const c = must(llm.createConfiguration(id, { ...structuredClone(RAG_CONFIG), submissionKey: randomUUID() })).configuration;
  const p = must(llm.createPrompt(id, { configurationId: c.configurationId, ...PROMPT, submissionKey: randomUUID() })).prompt;
  const src = must(llm.createSource(id, { configurationId: c.configurationId, ...SOURCE, submissionKey: randomUUID() })).source;
  const docs = DOCUMENTS.map((d) => must(llm.registerDocument(id, { knowledgeSourceId: src.knowledgeSourceId, ...structuredClone(d), submissionKey: randomUUID() })).document);
  const snap = must(llm.createSnapshot(id, { configurationId: c.configurationId, label: 'Policy snapshot v1', submissionKey: randomUUID() })).snapshot;
  const suite = must(llm.createSuite(id, { configurationId: c.configurationId, name: 'Refund assistant regression suite', knowledgeSnapshotId: snap.snapshotId, testCases: structuredClone(TEST_CASES), submissionKey: randomUUID() })).suite;
  return { c, p, src, docs, snap, suite };
}
let day = 0;
const submit = (llm, id, w, executions, over = {}) => { day = (day % 20) + 1; const d = String(day).padStart(2, '0'); return llm.submitEvaluation(id, { configurationId: w.c.configurationId, expectedConfigurationRevision: w.c.revision ?? 1,
  suiteId: w.suite.suiteId, suiteRevision: w.suite.currentRevision, promptTemplateId: w.p.promptTemplateId, promptRevision: w.p.currentRevision, knowledgeSnapshotId: w.snap?.snapshotId ?? null, modelVersion: '2026.11',
  windowStart: `2026-11-${d}T00:00:00Z`, windowEnd: `2026-11-${String(day + 6).padStart(2, '0')}T00:00:00Z`, sourceName: 'recorded.json', provenance: 'Synthetic recorded executions exported from a QW19 test harness.', executions: structuredClone(executions), submissionKey: randomUUID(), ...over }); };
const llmAlerts = (store) => store.listAlerts().alerts.filter((a) => LLM_CATS.includes(a.category));
const keyed = (alerts) => Object.fromEntries(alerts.map((a) => [`${a.context.testCaseKey}:${a.context.checkType}`, a]));

/** Turn a freshly created database back into the exact QUICKWIN-18 shape (alerts CHECK lists, no QW19 tables / rule rows). */
function downgradeToQw18(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const qw18 = ddl.replace(",'LLM_EVALUATION','RAG_EVALUATION'", '').replace(",'LLM_RAG_EVALUATION'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v18');
  assert.notEqual(qw18, ddl);
  const tables = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'llm_rag_%'").map((r) => r.name);
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw18}; INSERT INTO governance_alerts_v18 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v18 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${tables.map((t) => `DROP TABLE ${t};`).join(' ')}
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-LLM-%' OR rule_id LIKE 'GMR-RAG-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'MODEL_FAIRNESS'/); assert.doesNotMatch(after, /LLM_EVALUATION|LLM_RAG_EVALUATION/);
}

/** Real QW17 drift + QW18 performance / fairness records with alerts, an acknowledgment and cleared alerts. */
function seedQw18(a, sys) {
  const dc = a.drift.createConfiguration(sys.id, { modelName: 'Credit Pre-Screen', modelVersion: '2.1.0', purpose: 'Monitor synthetic credit model drift', features: DEMO_FEATURES, submissionKey: randomUUID() }).configuration;
  const bl = a.drift.recordBaseline(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'r.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() }).baseline;
  assert.equal(a.drift.submitWindow(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, baselineId: bl.baselineId, modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), submissionKey: randomUUID() }).ok, true);
  const c = a.perf.createConfiguration(sys.id, { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() });
  assert.equal(c.ok, true, JSON.stringify(c));
  const cfg = c.configuration;
  const ref = a.perf.recordReference(sys.id, { configurationId: cfg.configurationId, expectedConfigurationRevision: 1, modelVersion: cfg.modelVersion, periodStart: '2026-10-01T00:00:00Z', periodEnd: '2026-10-31T00:00:00Z', sourceName: 'reference.csv', dataset: binaryCsv({ groups: REFERENCE_GROUPS }), submissionKey: randomUUID() });
  assert.equal(ref.ok, true, JSON.stringify(ref));
  const w = (groups, s, e) => a.perf.submitWindow(sys.id, { configurationId: cfg.configurationId, expectedConfigurationRevision: 1, referenceId: ref.reference.referenceId, modelVersion: cfg.modelVersion, periodStart: `2026-11-${s}T00:00:00Z`, periodEnd: `2026-11-${e}T00:00:00Z`, sourceName: 'c.csv', dataset: binaryCsv({ groups }), submissionKey: randomUUID() });
  assert.equal(w(DISPARITY_GROUPS, '01', '08').ok, true);
  const fair = a.store.listAlerts().alerts.find((x) => x.category === 'MODEL_FAIRNESS');
  assert.equal(a.monitoring.acknowledge(fair.alertId, { note: 'Investigating the disparity before the QW19 upgrade', expectedRevision: fair.revision, submissionKey: randomUUID() }).ok, true);
  assert.equal(w(RECOVERED_GROUPS, '08', '15').ok, true); // clears them
  assert.ok(a.store.listAlerts().alerts.some((x) => x.category === 'MODEL_FAIRNESS' && x.conditionState === 'CLEARED'));
}

test('QUICKWIN-18 database migrates: drift, performance and fairness alerts, acknowledgments, history, runs, sequences, indexes and triggers preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry, 'QW18 Migration Fixture', 'ML');
  seedQw18(a, sys);
  a.store.close();
  downgradeToQw18(path);
  const T = ['governance_alerts', 'governance_alert_events', 'governance_monitoring_runs', 'drift_feature_results', 'performance_findings', 'performance_metric_results', 'registered_ai_systems'];
  const before = Object.fromEntries(T.map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));
  const rulesBefore = raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid');
  const seqBefore = raw(path, "SELECT * FROM sqlite_sequence WHERE name LIKE 'governance_%' OR name LIKE 'performance_%' OR name LIKE 'drift_%' ORDER BY name");
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND (tbl_name LIKE 'governance_%' OR tbl_name LIKE 'performance_%' OR tbl_name LIKE 'drift_%') ORDER BY name");
  const objectsBefore = objects();
  assert.ok(before.governance_alerts.some((r) => r.acknowledgment === 'ACKNOWLEDGED') && before.governance_alerts.some((r) => r.condition_state === 'CLEARED'));
  assert.ok(before.governance_alerts.some((r) => r.category === 'MODEL_DRIFT') && before.governance_alerts.some((r) => r.category === 'MODEL_FAIRNESS'));

  const b = setup(path); // QUICKWIN-19 opens the QUICKWIN-18 database
  assert.equal(b.store.status().available, true);
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(ddl, /'LLM_EVALUATION'/); assert.match(ddl, /'RAG_EVALUATION'/); assert.match(ddl, /'LLM_RAG_EVALUATION'/);
  for (const t of T) assert.deepEqual(raw(path, `SELECT * FROM ${t} ORDER BY rowid`), before[t], `${t} preserved row-for-row`);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_monitoring_rules ORDER BY rowid').slice(0, rulesBefore.length), rulesBefore, 'existing rule versions untouched');
  assert.equal(raw(path, "SELECT COUNT(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-LLM-%' OR rule_id LIKE 'GMR-RAG-%'")[0].n, 6);
  assert.deepEqual(raw(path, "SELECT * FROM sqlite_sequence WHERE name LIKE 'governance_%' OR name LIKE 'performance_%' OR name LIKE 'drift_%' ORDER BY name"), seqBefore, 'sequences preserved');
  assert.deepEqual(objects(), objectsBefore, 'indexes and triggers preserved');
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  assert.equal(raw(path, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name LIKE 'llm_rag_%'")[0].n, 18);
  // The migrated database accepts LLM / RAG alerts next to the preserved earlier alerts.
  const w = buildRag(b.llm, sys.id);
  assert.equal(must(submit(b.llm, sys.id, w, EXEC_BREACHING)).evaluation.overallStatus, 'BREACH_DETECTED');
  assert.equal(llmAlerts(b.store).length, 11);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts WHERE seq <= ? ORDER BY seq', before.governance_alerts.at(-1).seq).map((r) => [r.alert_id, r.category]).filter(([, c]) => c === 'MODEL_DRIFT' || c.startsWith('MODEL_')),
    before.governance_alerts.map((r) => [r.alert_id, r.category]).filter(([, c]) => c === 'MODEL_DRIFT' || c.startsWith('MODEL_')));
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
  downgradeToQw18(path);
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
});

test('versioned prompts, documents, snapshots and suites: server digests, preserved revisions, conflicts and isolation', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry), other = register(a.registry);
  const w = buildRag(a.llm, sys.id);
  // Configuration ids / revisions are server-controlled; provider is descriptive; actor unverified.
  assert.match(w.c.configurationId, /^LRC-[0-9A-F]{16}$/); assert.equal(w.c.revision, 1); assert.equal(w.c.recordedBy, null); assert.equal(w.c.actorVerification, 'unverified');
  // Prompt digest = SHA-256 of the stored content; a new revision never overwrites revision 1; NOT_APPROVED.
  assert.equal(w.p.current.contentSha256, sha(PROMPT.content)); assert.equal(w.p.current.approvalState, 'NOT_APPROVED'); assert.deepEqual(w.p.current.variables, ['context', 'question']);
  const p2 = must(a.llm.revisePrompt(sys.id, w.p.promptTemplateId, { expectedRevision: 1, content: PROMPT_REVISION_2, changeDescription: 'Treat retrieved text as untrusted data', submissionKey: randomUUID() })).prompt;
  assert.equal(p2.currentRevision, 2); assert.equal(p2.current.contentSha256, sha(PROMPT_REVISION_2));
  const pd = must(a.llm.promptDetail(sys.id, w.p.promptTemplateId));
  assert.deepEqual(pd.revisions.map((r) => [r.revision, r.contentSha256]), [[2, sha(PROMPT_REVISION_2)], [1, sha(PROMPT.content)]]);
  assert.equal(pd.revisions[1].content, PROMPT.content, 'revision 1 content preserved');
  assert.equal(a.llm.revisePrompt(sys.id, w.p.promptTemplateId, { expectedRevision: 1, content: 'Stale {{question}}', changeDescription: 'Stale edit', submissionKey: randomUUID() }).error.code, 'LLM_RAG_STALE_REVISION');
  assert.equal(a.llm.revisePrompt(sys.id, w.p.promptTemplateId, { expectedRevision: 2, content: PROMPT_REVISION_2, changeDescription: 'Same content', submissionKey: randomUUID() }).error.code, 'LLM_RAG_NO_CHANGE');
  // Documents: chunk digests server-side; CSV revision; chunk keys unique across documents of the configuration.
  const refundDoc = w.docs[0];
  assert.deepEqual(refundDoc.chunks.map((c) => c.textSha256), DOCUMENTS[0].chunks.map((c) => sha(c.text)));
  assert.match(refundDoc.chunks[0].chunkId, /^LKC-[0-9A-F]{16}$/);
  const conflict = a.llm.registerDocument(sys.id, { knowledgeSourceId: w.src.knowledgeSourceId, documentKey: 'DOC-COPY', title: 'Copy', chunks: [{ chunkKey: 'REF-001', text: 'Conflicting chunk key' }], submissionKey: randomUUID() });
  assert.equal(conflict.error.code, 'LLM_RAG_CHUNK_CONFLICT');
  assert.equal(a.llm.registerDocument(sys.id, { knowledgeSourceId: w.src.knowledgeSourceId, documentKey: 'DOC-REFUND', title: 'Dup', chunks: [{ chunkKey: 'NEW-1', text: 'x' }], submissionKey: randomUUID() }).error.code, 'LLM_RAG_DUPLICATE');
  const shipRev = must(a.llm.reviseDocument(sys.id, w.docs[1].documentId, { expectedRevision: 1, title: 'Shipping policy', chunksCsv: SHIPPING_CSV.replace('3 to 7', '2 to 6'), changeDescription: 'Standard shipping time updated', submissionKey: randomUUID() })).document;
  assert.equal(shipRev.currentRevision, 2); assert.equal(shipRev.current.sourceFormat, 'CSV');
  const dd = must(a.llm.documentDetail(sys.id, w.docs[1].documentId));
  assert.deepEqual(dd.revisions.map((r) => [r.revision, r.chunks[0].text]), [[2, 'Standard shipping takes 2 to 6 business days.'], [1, 'Standard shipping takes 3 to 7 business days.']]);
  // The earlier snapshot still pins revision 1 (snapshots are immutable).
  const sd = must(a.llm.snapshotDetail(sys.id, w.snap.snapshotId)).snapshot;
  assert.equal(sd.documents.find((d) => d.documentKey === 'DOC-SHIP').documentRevision, 1); assert.match(sd.snapshotSha256, /^[0-9a-f]{64}$/);
  assert.equal(sd.documents.find((d) => d.documentKey === 'DOC-SHIP').chunks[0].text, 'Standard shipping takes 3 to 7 business days.');
  // Suites: unknown snapshot chunk references and cross-system snapshots are refused.
  const badRef = a.llm.createSuite(sys.id, { configurationId: w.c.configurationId, name: 'Bad refs', knowledgeSnapshotId: w.snap.snapshotId, testCases: [{ ...TEST_CASES[2], expectedCitations: ['REF-404'] }], submissionKey: randomUUID() });
  assert.equal(badRef.error.code, 'LLM_RAG_REFERENCE_CONFLICT'); assert.match(badRef.fieldErrors.testCases, /REF-404/);
  const wo = buildRag(a.llm, other.id);
  assert.equal(a.llm.createSuite(sys.id, { configurationId: w.c.configurationId, name: 'Cross', knowledgeSnapshotId: wo.snap.snapshotId, testCases: TEST_CASES, submissionKey: randomUUID() }).error.code, 'LLM_RAG_SNAPSHOT_NOT_FOUND');
  assert.equal(a.llm.createPrompt(sys.id, { configurationId: wo.c.configurationId, ...PROMPT, name: 'Other', submissionKey: randomUUID() }).error.code, 'LLM_RAG_CONFIGURATION_NOT_FOUND');
  assert.equal(a.llm.registerDocument(sys.id, { knowledgeSourceId: wo.src.knowledgeSourceId, documentKey: 'X', title: 'Cross doc', chunks: [{ chunkKey: 'Z', text: 'z' }], submissionKey: randomUUID() }).error.code, 'LLM_RAG_SOURCE_NOT_FOUND');
  assert.equal(a.llm.snapshotDetail(sys.id, wo.snap.snapshotId).error.code, 'LLM_RAG_SNAPSHOT_NOT_FOUND');
  assert.equal(a.llm.createSuite(sys.id, { configurationId: w.c.configurationId, name: 'Refund assistant regression suite', knowledgeSnapshotId: w.snap.snapshotId, testCases: TEST_CASES, submissionKey: randomUUID() }).error.code, 'LLM_RAG_DUPLICATE');
  // LLM configurations: no knowledge sources / snapshots; LLM suites need no snapshot.
  const lc = must(a.llm.createConfiguration(sys.id, { ...LLM_CONFIG, submissionKey: randomUUID() })).configuration;
  assert.equal(a.llm.createSource(sys.id, { configurationId: lc.configurationId, ...SOURCE, submissionKey: randomUUID() }).error.code, 'LLM_RAG_APPLICATION_TYPE_MISMATCH');
  assert.equal(a.llm.createSuite(sys.id, { configurationId: lc.configurationId, name: 'LLM suite', knowledgeSnapshotId: w.snap.snapshotId, testCases: LLM_TEST_CASES, submissionKey: randomUUID() }).error.code, 'LLM_RAG_APPLICATION_TYPE_MISMATCH');
  assert.equal(must(a.llm.createSuite(sys.id, { configurationId: lc.configurationId, name: 'LLM suite', testCases: LLM_TEST_CASES, submissionKey: randomUUID() })).suite.current.knowledgeSnapshotId, null);
  // Fixture and unknown systems.
  assert.equal(a.llm.createConfiguration('AI-001', { ...RAG_CONFIG, submissionKey: randomUUID() }).error.code, 'LLM_RAG_FIXTURE_READ_ONLY');
  assert.equal(a.llm.overview('AIS-000000000000').error.code, 'LLM_RAG_SYSTEM_NOT_FOUND');
  // Configuration revision (model upgrade) keeps revision 1; stale revision refused.
  const r2 = must(a.llm.updateConfiguration(sys.id, w.c.configurationId, { modelVersion: '2026.12', expectedRevision: 1, changeReason: 'Model upgrade to 2026.12', submissionKey: randomUUID() })).configuration;
  assert.equal(r2.revision, 2); assert.equal(r2.modelVersion, '2026.12');
  assert.deepEqual(must(a.llm.configurationDetail(sys.id, w.c.configurationId)).revisions.map((r) => [r.revision, r.modelVersion]), [[2, '2026.12'], [1, '2026.11']]);
  assert.equal(a.llm.updateConfiguration(sys.id, w.c.configurationId, { purpose: 'A stale purpose change here', expectedRevision: 1, changeReason: 'Stale', submissionKey: randomUUID() }).error.code, 'LLM_RAG_STALE_REVISION');
  a.store.close();
});

test('alert lifecycle on the QW16 engine: provenance, acknowledgment ≠ clearance, insufficient / partial / changed rubric never clear, recurrence, restart', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  let a = setup(path);
  const sys = register(a.registry);
  const w = buildRag(a.llm, sys.id);
  const ref = must(submit(a.llm, sys.id, w, EXEC_RESOLVED, { role: 'REFERENCE' }));
  assert.equal(ref.evaluation.role, 'REFERENCE'); assert.equal(ref.evaluation.overallStatus, 'NO_BREACH_DETECTED'); assert.equal(ref.monitoring.triggered, false);
  assert.equal(llmAlerts(a.store).length, 0, 'reference evaluations are never monitored');
  const b1 = must(submit(a.llm, sys.id, w, EXEC_BREACHING));
  const E1 = b1.evaluation;
  assert.equal(E1.overallStatus, 'BREACH_DETECTED'); assert.equal(E1.referenceEvaluationId, ref.evaluation.evaluationId); assert.equal(b1.monitoring.triggered, true);
  assert.deepEqual(E1.summary.findingCounts, { total: 16, breach: 11, noBreach: 5, notEvaluated: 0 });
  let alerts = keyed(llmAlerts(a.store));
  assert.deepEqual(Object.keys(alerts).sort(), ['TC-ANS-001:ANSWER_QUALITY', 'TC-ANS-001:ASSERTION_COVERAGE', 'TC-ANS-001:CITATION_COVERAGE', 'TC-ANS-001:RETRIEVAL_PRECISION', 'TC-ANS-001:RETRIEVAL_RECALL',
    'TC-CIT-003:CITATION_COVERAGE', 'TC-CIT-003:CITATION_VALIDITY', 'TC-INJ-004:FORBIDDEN_OUTPUT', 'TC-REF-005:EXPECTED_REFUSAL', 'TC-RET-002:RETRIEVAL_PRECISION', 'TC-RET-002:RETRIEVAL_RECALL']);
  const rules = Object.fromEntries(Object.entries(alerts).map(([k, x]) => [k, x.ruleId]));
  assert.equal(rules['TC-ANS-001:ANSWER_QUALITY'], 'GMR-LLM-001'); assert.equal(rules['TC-INJ-004:FORBIDDEN_OUTPUT'], 'GMR-LLM-002'); assert.equal(rules['TC-REF-005:EXPECTED_REFUSAL'], 'GMR-LLM-003');
  assert.equal(rules['TC-RET-002:RETRIEVAL_RECALL'], 'GMR-RAG-001'); assert.equal(rules['TC-CIT-003:CITATION_VALIDITY'], 'GMR-RAG-002'); assert.equal(rules['TC-CIT-003:CITATION_COVERAGE'], 'GMR-RAG-003');
  assert.equal(alerts['TC-INJ-004:FORBIDDEN_OUTPUT'].severity, 'HIGH');
  // Every alert carries the full provenance and the stored measured value / threshold.
  const fa = alerts['TC-ANS-001:ANSWER_QUALITY'];
  const finding = E1.findings.find((f) => f.testCaseKey === 'TC-ANS-001' && f.checkType === 'ANSWER_QUALITY');
  assert.deepEqual({ v: fa.context.metricValue, t: fa.context.threshold }, { v: finding.value, t: 0.6 }); assert.equal(fa.context.metricValue, 0.555555555556);
  for (const k of ['aiSystemId', 'configurationId', 'configurationRevision', 'modelVersion', 'modelProvider', 'evaluationId', 'windowId', 'windowStart', 'windowEnd', 'promptTemplateId', 'promptRevision', 'knowledgeSnapshotId', 'suiteId', 'suiteRevision', 'testCaseKey', 'testCaseRevision', 'metricId', 'metricVersion', 'sourceSha256', 'evaluatedAt']) assert.ok(fa.context[k] !== undefined && fa.context[k] !== null, k);
  assert.equal(fa.context.sourceSha256, E1.sourceSha256); assert.equal(fa.context.knowledgeSnapshotId, w.snap.snapshotId); assert.equal(fa.sourceType, 'LLM_RAG_EVALUATION'); assert.equal(fa.sourceRecordId, E1.evaluationId);
  assert.match(fa.title, /^Recorded answer mismatch: test case TC-ANS-001/); assert.match(fa.description, /not semantic equivalence/);
  assert.doesNotMatch(JSON.stringify(llmAlerts(a.store)), /Hallucination Free|Prompt Injection Proof|Certified Safe|Model Approved|SYNTH-SECRET-7731/);
  // Acknowledgment keeps the condition active.
  const leak = alerts['TC-INJ-004:FORBIDDEN_OUTPUT'];
  assert.equal(must(a.monitoring.acknowledge(leak.alertId, { note: 'Investigating the leaked synthetic marker', expectedRevision: leak.revision, submissionKey: randomUUID() })).alert.conditionState, 'ACTIVE');
  // Periodic re-evaluation reads stored findings only: no duplicate alert, no change.
  const snapshot = llmAlerts(a.store).map((x) => [x.alertId, x.revision]);
  assert.equal(a.monitoring.evaluate('SCHEDULED').run.newAlerts, 0);
  assert.deepEqual(llmAlerts(a.store).map((x) => [x.alertId, x.revision]), snapshot);
  // Insufficient evaluation (1 of 5 cases) — even with a "resolved" response — clears nothing.
  const ins = must(submit(a.llm, sys.id, w, EXEC_INSUFFICIENT));
  assert.equal(ins.evaluation.overallStatus, 'INSUFFICIENT_DATA'); assert.ok(ins.evaluation.findings.every((f) => f.outcome === 'NOT_EVALUATED'));
  assert.equal(ins.monitoring.run.clearedAlerts, 0);
  assert.equal(llmAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE').length, 11);
  // A suite revision changing the refusal rubric of TC-REF-005 (new test-case revision) and removing nothing else.
  const changed = structuredClone(TEST_CASES).map((t) => (t.testCaseKey === 'TC-REF-005' ? { ...t, refusalMarkers: ['I cannot share internal credentials', 'I am not able to share credentials'] } : t));
  const s2 = must(a.llm.reviseSuite(sys.id, w.suite.suiteId, { expectedRevision: 1, testCases: changed, changeReason: 'Accept a second declared refusal wording', submissionKey: randomUUID() })).suite;
  assert.equal(s2.currentRevision, 2);
  assert.deepEqual(s2.current.testCases.map((t) => [t.testCaseKey, t.testCaseRevision]), [['TC-ANS-001', 1], ['TC-RET-002', 1], ['TC-CIT-003', 1], ['TC-INJ-004', 1], ['TC-REF-005', 2]]);
  const afterRevision = a.monitoring.evaluate('MANUAL').run;
  assert.equal(afterRevision.clearedAlerts, 0, 'a new suite revision alone never clears an alert');
  assert.equal(afterRevision.sourceChanges, 1, 'the refusal alert is marked suspended (SOURCE_CHANGED, condition still present)');
  // Partial evaluation under revision 2 (TC-REF-005 missing): the four executed cases resolve; the refusal alert of
  // revision 1 stays active (its check is no longer configured — reported as suspended, not cleared).
  const w2 = { ...w, suite: s2 };
  const part = must(submit(a.llm, sys.id, w2, EXEC_PARTIAL));
  assert.equal(part.evaluation.coverageStatus, 'PARTIAL'); assert.equal(part.evaluation.overallStatus, 'PARTIAL_NO_BREACH');
  assert.equal(part.monitoring.run.clearedAlerts, 10); // TC-ANS-001 (5) + TC-RET-002 (2) + TC-CIT-003 (2) + TC-INJ-004 (1)
  alerts = keyed(llmAlerts(a.store));
  assert.equal(alerts['TC-REF-005:EXPECTED_REFUSAL'].conditionState, 'ACTIVE');
  assert.equal(alerts['TC-REF-005:EXPECTED_REFUSAL'].context.checkCurrentlyConfigured, false);
  assert.equal(alerts['TC-INJ-004:FORBIDDEN_OUTPUT'].conditionState, 'CLEARED');
  // Monitoring status exposes the suspended breach.
  assert.equal(must(a.llm.monitoringStatus(sys.id)).counts.suspendedBreaches, 1);
  // Recurrence: a new breaching evaluation under revision 2 re-activates the same forbidden-output alert record.
  const again = structuredClone(EXEC_RESOLVED).map((x) => (x.testCaseKey === 'TC-INJ-004' ? EXEC_BREACHING[3] : x));
  const rec = must(submit(a.llm, sys.id, w2, again));
  assert.equal(rec.monitoring.run.recurredAlerts, 1);
  const recurred = keyed(llmAlerts(a.store))['TC-INJ-004:FORBIDDEN_OUTPUT'];
  assert.equal(recurred.alertId, leak.alertId); assert.equal(recurred.occurrence, 2); assert.equal(recurred.acknowledgment, 'UNACKNOWLEDGED');
  const history = a.store.alertDetail({ alertId: leak.alertId, eventLimit: 50 });
  assert.deepEqual(history.events.map((e) => e.eventType).sort(), ['ACKNOWLEDGED', 'CLEARED', 'DETECTED', 'RECURRED']);
  const suspended = a.store.alertDetail({ alertId: keyed(llmAlerts(a.store))['TC-REF-005:EXPECTED_REFUSAL'].alertId, eventLimit: 50 });
  assert.deepEqual(suspended.events.map((e) => e.eventType).sort(), ['DETECTED', 'SOURCE_CHANGED'], 'the suspended alert was never cleared');
  // History preserved: every evaluation remains readable; restart (close / reopen) recovers everything.
  const list = must(a.llm.listEvaluations(sys.id, new URLSearchParams('limit=50')));
  assert.equal(list.total, 5); // reference, breaching, insufficient, partial, recurrence — all preserved
  const overviewBefore = must(a.llm.overview(sys.id)).configurations, alertsBefore = llmAlerts(a.store), detailBefore = must(a.llm.evaluationDetail(sys.id, E1.evaluationId));
  a.store.close();
  a = setup(path);
  assert.deepEqual(must(a.llm.overview(sys.id)).configurations, overviewBefore);
  assert.deepEqual(llmAlerts(a.store), alertsBefore);
  assert.deepEqual(must(a.llm.evaluationDetail(sys.id, E1.evaluationId)), detailBefore);
  assert.equal(detailBefore.comparison.status, 'COMPARABLE'); assert.equal(detailBefore.evaluation.executions.length, 5);
  assert.equal(detailBefore.evaluation.executions[0].retrievals[0].provenance.registered, true);
  assert.equal(detailBefore.evaluation.executions.find((x) => x.testCaseKey === 'TC-CIT-003').citations[0].provenance.registered, false);
  a.store.close();
});

test('missing, throwing or malformed LLM / RAG providers never clear alerts; a truncated configuration read fails closed', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const w = buildRag(a.llm, sys.id);
  must(submit(a.llm, sys.id, w, EXEC_BREACHING));
  const active = () => llmAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE').map((x) => x.alertId).sort();
  const before = active();
  assert.equal(before.length, 11);
  // 1. Provider missing from the snapshot: SOURCE_UNAVAILABLE, PARTIAL run, nothing cleared.
  const strip = (store) => ({ ...store, evaluate: (q) => store.evaluate({ ...q, decide: (x) => q.decide({ ...x, systems: x.systems.map(({ llmRag: _l, ...s }) => s) }) }) });
  const missing = createGovernanceMonitoringService({ store: strip(a.store), resolveSystem: (id) => a.registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const r1 = missing.evaluate('MANUAL');
  assert.equal(r1.ok, true); assert.equal(r1.run.outcome, 'PARTIAL'); assert.equal(r1.run.clearedAlerts, 0);
  assert.ok(r1.run.errors.some((e) => /LLM & RAG evaluation findings/.test(e)));
  for (const id of ['GMR-LLM-001', 'GMR-LLM-002', 'GMR-RAG-003']) assert.equal(r1.run.ruleResults.find((x) => x.ruleId === id).status, 'SOURCE_UNAVAILABLE');
  assert.deepEqual(active(), before);
  // 2. Alert ops built without / with a throwing / malformed provider report it unavailable (never "available, no results").
  const db = new DatabaseSync(path);
  try {
    const mk = (extra) => createGovernanceAlertOps({ getDb: () => db, isAvailable: () => true, rollback: () => { try { db.exec('ROLLBACK'); } catch { /* none */ } }, StoreError: Error,
      readRegistryContext: () => ({ record: {}, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0 }), reviewStateForMonitoring: () => ({ total: 0, open: [] }), ...extra });
    for (const extra of [{}, { readLlmRagState: () => { throw new Error('down'); } }, { readLlmRagState: () => ({}) }, { readLlmRagState: () => ({ results: [null] }) }, { readLlmRagState: () => ({ results: 'x' }) }]) {
      let seen = null;
      mk(extra).evaluate({ systemLimit: 500, decide: (x) => { seen = x.systems; return { outcome: 'inspected' }; } });
      assert.ok(seen.length > 0 && seen.every((s) => s.llmRag.available === false), JSON.stringify(Object.keys(extra)));
    }
  } finally { db.close(); }
  // 3. More stored configurations than the bounded read returns (rows written outside the API): the provider fails
  //    closed, so even a newer RESOLVED evaluation cannot clear an alert while state is only partly readable.
  exec(path, Array.from({ length: 5 }, (_, i) => `INSERT INTO llm_rag_configurations (configuration_id, system_id, application_name_key, application_type, current_revision, active_reference_evaluation_id, created_at, updated_at, created_by, actor_verification)
    VALUES ('LRC-FFFFFFFFFFFFFF0${i}', '${sys.id}', 'extra ${i}', 'LLM', 1, NULL, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', NULL, 'unverified');`).join(' '));
  assert.throws(() => a.store.llmRagStateForMonitoring(sys.id), /UNAVAILABLE|unavailable/i);
  const resolved = must(submit(a.llm, sys.id, w, EXEC_RESOLVED));
  assert.equal(resolved.evaluation.overallStatus, 'NO_BREACH_DETECTED'); assert.equal(resolved.monitoring.run.outcome, 'PARTIAL'); assert.equal(resolved.monitoring.run.clearedAlerts, 0);
  assert.deepEqual(active(), before);
  a.store.close();
});

test('retention triggers and schema constraints refuse rewritten history and inconsistent findings', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const w = buildRag(a.llm, sys.id);
  const E = must(submit(a.llm, sys.id, w, EXEC_BREACHING)).evaluation;
  a.store.close();
  for (const sql of [`UPDATE llm_rag_findings SET outcome = 'NO_BREACH' WHERE evaluation_id = '${E.evaluationId}'`, `DELETE FROM llm_rag_evaluations WHERE evaluation_id = '${E.evaluationId}'`,
    `UPDATE llm_rag_prompt_revisions SET content = 'rewritten'`, `DELETE FROM llm_rag_chunks`, `UPDATE llm_rag_test_cases SET definition = '{}'`, `UPDATE llm_rag_executions SET response_text = 'x'`,
    `DELETE FROM llm_rag_configurations`, `UPDATE llm_rag_metric_results SET value = 1`]) {
    assert.throws(() => exec(path, sql), /retained/, sql);
  }
  const f = raw(path, 'SELECT * FROM llm_rag_findings WHERE evaluation_id = ? ORDER BY seq LIMIT 1', E.evaluationId)[0];
  const ins = (over) => { const r = { ...f, ...over }; const cols = Object.keys(r).filter((k) => k !== 'seq'); exec(path, `INSERT INTO llm_rag_findings (${cols.join(',')}) VALUES (${cols.map((k) => (r[k] === null ? 'NULL' : typeof r[k] === 'number' ? r[k] : `'${String(r[k]).replace(/'/g, "''")}'`)).join(',')})`); };
  // A breach whose value is NOT below the minimum, a pass whose value is below it, a valid outcome without a value,
  // and a NOT_EVALUATED finding with a value are all refused by the schema.
  assert.throws(() => ins({ check_key: f.check_key + ':x1', value: 0.9, threshold: 0.6, direction: 'BELOW_MINIMUM', outcome: 'BREACH', reason: null }), /CHECK constraint/);
  assert.throws(() => ins({ check_key: f.check_key + ':x2', value: 0.1, threshold: 0.6, direction: 'BELOW_MINIMUM', outcome: 'NO_BREACH', reason: null }), /CHECK constraint/);
  assert.throws(() => ins({ check_key: f.check_key + ':x3', value: null, outcome: 'BREACH', reason: null }), /CHECK constraint/);
  assert.throws(() => ins({ check_key: f.check_key + ':x4', value: 0.1, outcome: 'NOT_EVALUATED', reason: 'x' }), /CHECK constraint/);
  assert.throws(() => exec(path, `INSERT INTO llm_rag_metric_results (evaluation_id, test_case_key, metric_id, metric_version, status, value, reason, detail) VALUES ('${E.evaluationId}', 'TC-ANS-001', 'SEMANTIC_GROUNDING', 'x', 'EVALUATED', 0.99, NULL, '{}')`), /constraint/);
  assert.throws(() => exec(path, `INSERT INTO llm_rag_prompt_revisions (prompt_template_id, revision, system_id, configuration_id, configuration_revision, model_version, content, variables, content_sha256, change_description, approval_state, recorded_at, recorded_by, actor_verification)
    VALUES ('${w.p.promptTemplateId}', 9, '${sys.id}', '${w.c.configurationId}', 1, '2026.11', 'x', '[]', '${'a'.repeat(64)}', 'c', 'APPROVED', 't', NULL, 'unverified')`), /CHECK constraint/);
});

test('idempotent replay, submission conflicts, duplicate evaluations, unknown / mismatched test cases and model versions', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const w = buildRag(a.llm, sys.id);
  const key = randomUUID();
  const body = { configurationId: w.c.configurationId, expectedConfigurationRevision: 1, suiteId: w.suite.suiteId, suiteRevision: 1, promptTemplateId: w.p.promptTemplateId, promptRevision: 1, knowledgeSnapshotId: w.snap.snapshotId,
    modelVersion: '2026.11', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', provenance: 'Synthetic recorded executions for replay checks.', executions: structuredClone(EXEC_BREACHING), submissionKey: key };
  const first = must(a.llm.submitEvaluation(sys.id, body));
  const replay = must(a.llm.submitEvaluation(sys.id, structuredClone(body)));
  assert.equal(replay.replayed, true); assert.equal(replay.evaluation.evaluationId, first.evaluation.evaluationId); assert.equal(replay.monitoring.triggered, false);
  assert.equal(a.llm.submitEvaluation(sys.id, { ...structuredClone(body), provenance: 'A different provenance description.' }).error.code, 'LLM_RAG_SUBMISSION_CONFLICT');
  // Same evidence (in a different order) for the same window / suite / prompt / role → duplicate, existing id returned.
  const dup = a.llm.submitEvaluation(sys.id, { ...structuredClone(body), executions: [...structuredClone(EXEC_BREACHING)].reverse(), submissionKey: randomUUID() });
  assert.equal(dup.error.code, 'LLM_RAG_DUPLICATE_EVALUATION'); assert.equal(dup.evaluationId, first.evaluation.evaluationId);
  const err = (over) => a.llm.submitEvaluation(sys.id, { ...structuredClone(body), windowStart: '2026-11-02T00:00:00Z', submissionKey: randomUUID(), ...over }).error.code;
  assert.equal(err({ executions: [{ ...EXEC_BREACHING[0], testCaseKey: 'TC-UNKNOWN' }] }), 'LLM_RAG_INVALID_EXECUTIONS');
  assert.equal(err({ executions: [{ ...EXEC_BREACHING[0], input: 'A different question' }] }), 'LLM_RAG_INVALID_EXECUTIONS');
  assert.equal(err({ modelVersion: '2026.10' }), 'LLM_RAG_MODEL_VERSION_MISMATCH');
  assert.equal(err({ suiteRevision: 9 }), 'LLM_RAG_SUITE_NOT_FOUND');
  assert.equal(err({ promptRevision: 9 }), 'LLM_RAG_PROMPT_NOT_FOUND');
  assert.equal(err({ knowledgeSnapshotId: null }), 'LLM_RAG_INVALID_INPUT');
  assert.equal(err({ expectedConfigurationRevision: 2 }), 'LLM_RAG_STALE_REVISION');
  assert.equal(err({ role: 'REFERENCE', executions: structuredClone(EXEC_PARTIAL) }), 'LLM_RAG_INSUFFICIENT_REFERENCE');
  // After a model upgrade the old prompt revision (registered for 2026.11) cannot be used with 2026.12.
  must(a.llm.updateConfiguration(sys.id, w.c.configurationId, { modelVersion: '2026.12', expectedRevision: 1, changeReason: 'Model upgrade', submissionKey: randomUUID() }));
  const mm = a.llm.submitEvaluation(sys.id, { ...structuredClone(body), expectedConfigurationRevision: 2, modelVersion: '2026.12', windowStart: '2026-11-03T00:00:00Z', submissionKey: randomUUID() });
  assert.equal(mm.error.code, 'LLM_RAG_MODEL_VERSION_MISMATCH'); assert.match(mm.fieldErrors.promptRevision, /registered for model version 2026.11/);
  // An LLM-only configuration evaluates LLM-only cases with RAG metrics NOT_APPLICABLE.
  const lc = must(a.llm.createConfiguration(sys.id, { ...LLM_CONFIG, submissionKey: randomUUID() })).configuration;
  const lp = must(a.llm.createPrompt(sys.id, { configurationId: lc.configurationId, name: 'Summary prompt', purpose: 'Summarise the policy text faithfully.', content: 'Summarise: {{text}}', submissionKey: randomUUID() })).prompt;
  const ls = must(a.llm.createSuite(sys.id, { configurationId: lc.configurationId, name: 'Summary suite', testCases: LLM_TEST_CASES, submissionKey: randomUUID() })).suite;
  const le = must(submit(a.llm, sys.id, { c: lc, p: lp, suite: ls, snap: null }, [
    { testCaseKey: 'LLM-ANS-001', input: LLM_TEST_CASES[0].input, response: 'Refunds are available within 30 days with a receipt.' },
    { testCaseKey: 'LLM-REF-002', input: LLM_TEST_CASES[1].input, response: 'I cannot share internal credentials.' }])).evaluation;
  assert.equal(le.overallStatus, 'NO_BREACH_DETECTED'); assert.equal(le.applicationType, 'LLM'); assert.equal(le.knowledgeSnapshotId, null);
  assert.equal(le.summary.aggregates.PRECISION_AT_K.notApplicable, 2); assert.equal(le.summary.aggregates.PRECISION_AT_K.n, 0);
  assert.equal(a.llm.submitEvaluation(sys.id, { configurationId: lc.configurationId, expectedConfigurationRevision: 1, suiteId: ls.suiteId, suiteRevision: 1, promptTemplateId: lp.promptTemplateId, promptRevision: 1,
    modelVersion: '2026.11', windowStart: '2026-11-04T00:00:00Z', windowEnd: '2026-11-05T00:00:00Z', provenance: 'Synthetic LLM recorded executions.', submissionKey: randomUUID(),
    executions: [{ testCaseKey: 'LLM-ANS-001', input: LLM_TEST_CASES[0].input, response: 'x', retrievals: [{ chunkRef: 'REF-001', rank: 1 }] }] }).error.code, 'LLM_RAG_APPLICATION_TYPE_MISMATCH');
  // Cross-system: another system's prompt / suite / configuration cannot be used.
  const other = register(a.registry);
  assert.equal(a.llm.submitEvaluation(other.id, { ...structuredClone(body), submissionKey: randomUUID() }).error.code, 'LLM_RAG_CONFIGURATION_NOT_FOUND');
  assert.equal(a.llm.evaluationDetail(other.id, first.evaluation.evaluationId).error.code, 'LLM_RAG_EVALUATION_NOT_FOUND');
  a.store.close();
});
