import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore, RegistryStoreError } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { resolveLocalSqlitePath, resolveAssessmentHistoryPath } from '../server/adapters/assessmentHistoryConfig.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-10 — SQLite registry store: durability across reopen, id-collision handling,
// idempotent submissions, duplicate names, capacity, failure behaviour, separation from history.

const body = (over = {}) => ({ name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices to the right queue', owner: 'Finance Operations', systemType: 'ML', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', ...over });
const open = (file, capacity = 500) => createSqliteSystemRegistryStore({ filePath: file, capacity });
const service = (store, generateUuid = randomUUID) => createSystemRegistrationService({ store, reservedNames: ['Customer Support RAG'], generateUuid, now: () => new Date() });

test('register persists durably; a new store instance on the same file returns identical records (restart recovery)', () => {
  const { AI_SYSTEM_REGISTRY_PATH: file } = tempRegistryEnv();
  const s1 = open(file);
  const created = service(s1).register(body({ description: 'Synthetic only.' }));
  assert.equal(created.ok, true); assert.equal(created.status, 201); assert.equal(created.replayed, false);
  const second = service(s1).register(body({ name: 'Claims Summary Assistant', systemType: 'GENERATIVE_AI_LLM' }));
  assert.equal(second.ok, true);
  const before = s1.list();
  s1.close();
  const s2 = open(file);
  const after = s2.list();
  assert.deepEqual(after, before);
  assert.deepEqual(after.records.map((r) => r.id), [second.record.id, created.record.id], 'newest first');
  assert.deepEqual(after.records[1], created.record);
  assert.equal(s2.status().recordCount, 2);
  s2.close();
});

test('identifier collision: a generated id that already exists is regenerated, never overwritten', () => {
  const { AI_SYSTEM_REGISTRY_PATH: file } = tempRegistryEnv();
  const store = open(file);
  const uuids = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'];
  const svc = service(store, () => uuids.shift());
  const a = svc.register(body());
  const b = svc.register(body({ name: 'Second System' }));
  assert.equal(a.record.id, 'AIS-AAAAAAAAAAAA');
  assert.equal(b.record.id, 'AIS-BBBBBBBBBBBB');
  assert.equal(store.list().records.find((r) => r.id === 'AIS-AAAAAAAAAAAA').name, 'Invoice Triage Model', 'first record untouched');
  // Persistent collision on every attempt fails closed instead of looping or overwriting.
  const stuck = service(store, () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').register(body({ name: 'Third System' }));
  assert.equal(stuck.ok, false); assert.equal(stuck.error.code, 'REGISTRATION_WRITE_FAILED');
  assert.equal(store.list().records.length, 2);
  store.close();
});

test('duplicate submission: same submission key + same details => one record (replayed); different details => conflict', () => {
  const { AI_SYSTEM_REGISTRY_PATH: file } = tempRegistryEnv();
  const store = open(file);
  const key = randomUUID();
  const first = service(store).register(body({ submissionKey: key }));
  const again = service(store).register(body({ submissionKey: key, name: '  Invoice  Triage Model ' }));
  assert.equal(again.ok, true); assert.equal(again.replayed, true); assert.equal(again.status, 200);
  assert.deepEqual(again.record, first.record);
  const changed = service(store).register(body({ submissionKey: key, owner: 'Someone Else' }));
  assert.equal(changed.ok, false); assert.equal(changed.error.code, 'REGISTRATION_SUBMISSION_CONFLICT');
  assert.equal(store.list().records.length, 1);
  store.close();
});

test('duplicate names (case/whitespace-insensitive) and fixture names are refused; capacity is bounded', () => {
  const { AI_SYSTEM_REGISTRY_PATH: file } = tempRegistryEnv();
  const store = open(file, 2);
  assert.equal(service(store).register(body()).ok, true);
  const dup = service(store).register(body({ name: 'INVOICE triage   model' }));
  assert.equal(dup.error.code, 'REGISTRATION_DUPLICATE_NAME');
  assert.equal(service(store).register(body({ name: 'customer support rag' })).error.code, 'REGISTRATION_DUPLICATE_NAME');
  assert.equal(service(store).register(body({ name: 'Second' })).ok, true);
  assert.equal(service(store).register(body({ name: 'Third' })).error.code, 'REGISTRATION_CAPACITY_REACHED');
  assert.equal(store.list().records.length, 2);
  store.close();
});

test('storage failure: unopenable path => unavailable, and writes after close fail without reporting success', () => {
  const env = tempRegistryEnv();
  const bad = open(path.join(env.dir, 'missing-dir', 'nested', 'r.sqlite'));
  assert.equal(bad.status().available, false);
  assert.throws(() => bad.register({ buildRecord: () => ({}), nameKey: 'x', submissionKey: null, fingerprint: '' }), RegistryStoreError);
  const r = service(bad).register(body());
  assert.equal(r.ok, false); assert.equal(r.error.status, 503);

  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  store.close();
  const after = service(store).register(body());
  assert.equal(after.ok, false); assert.equal(after.error.code, 'REGISTRATION_UNAVAILABLE');
  assert.equal(service(store).list().ok, false);
});

test('storage failure mid-write (database locked by another writer) => WRITE_FAILED after busy timeout, no partial row', () => {
  const { AI_SYSTEM_REGISTRY_PATH: file } = tempRegistryEnv();
  open(file).close();
  const store = open(file);
  // Simulate a storage-level refusal: a second connection holds the exclusive write lock.
  const ro = new DatabaseSync(file);
  ro.exec('PRAGMA journal_mode = WAL;');
  ro.exec('BEGIN EXCLUSIVE'); // hold the write lock so the store's BEGIN IMMEDIATE cannot proceed
  const r = service(store).register(body());
  assert.equal(r.ok, false); assert.equal(r.error.code, 'REGISTRATION_WRITE_FAILED');
  ro.exec('ROLLBACK'); ro.close();
  assert.equal(store.list().records.length, 0);
  assert.equal(service(store).register(body()).ok, true, 'store recovers once the lock is released');
  store.close();
});

test('malformed rows edited outside the API are skipped and counted, never repaired', () => {
  const { AI_SYSTEM_REGISTRY_PATH: file } = tempRegistryEnv();
  const store = open(file);
  service(store).register(body());
  const raw = new DatabaseSync(file);
  raw.prepare("INSERT INTO registered_ai_systems (system_id, schema_version, name, name_key, purpose, owner, system_type, domain, lifecycle_stage, description, registered_at, source, actor_verification) VALUES ('not-an-id', 1, 'X Y Z', 'x y z', 'purpose text long', 'O', 'ML', 'D', 'PLANNING', NULL, 'bad-date', 'local-registration', 'unverified')").run();
  raw.close();
  const l = store.list();
  assert.equal(l.records.length, 1); assert.equal(l.unreadableRecords, 1);
  store.close();
});

test('registry has its own file and table, separate from assessment history; SQL is parameterized (injection is inert)', () => {
  const env = tempRegistryEnv();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  const evil = "Robert'); DROP TABLE registered_ai_systems;--";
  const r = service(store).register(body({ name: evil }));
  assert.equal(r.ok, true); assert.equal(r.record.name, evil);
  assert.equal(store.list().records[0].name, evil);
  store.close();
  const db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name);
  db.close();
  // QUICKWIN-11 adds the change-history table to the registry database; QUICKWIN-13 adds the control
  // catalog anchor, control mappings and mapping events; QUICKWIN-14 adds evidence records, artifacts and
  // evidence events; QUICKWIN-15 adds governance reviews, baselines, findings and review events; QUICKWIN-16
  // adds alerts, alert events, monitoring runs and versioned rule definitions; QUICKWIN-17 adds drift monitoring
  // configurations, revisions, feature definitions, baselines, distributions, windows, results and submission keys;
  // QUICKWIN-18 adds performance / fairness configurations, revisions, subgroup definitions, references, evaluation
  // windows, metric results, group results, findings and submission keys; QUICKWIN-19 adds LLM / RAG configurations,
  // revisions, prompt templates and revisions, knowledge sources, documents, document revisions, chunks, snapshots,
  // snapshot documents, suites, suite revisions, test cases, evaluations, recorded executions, metric results, findings
  // and submission keys; QUICKWIN-20 adds the agent runtime catalog (agents, tools, policies, their revisions,
  // agent tools, delegation permissions, approval requirements), recorded runs, event batches, events, evaluations,
  // findings and submission keys; QUICKWIN-21 adds registered lineage components, declared relationships, their
  // revisions, AI-BOM snapshots with their component / relationship / source rows and submission keys; QUICKWIN-22
  // adds suppliers, offerings, subprocessor declarations, system dependencies (and their revisions), questionnaire
  // versions, assessment revisions, evidence links and submission keys; QUICKWIN-23 adds the regulatory reference
  // catalog (catalog versions, documents, editions, requirements and their revisions), applicability and crosswalk
  // records with their revisions, evidence / record links and submission keys; QUICKWIN-24 adds incidents (and their revisions),
  // affected systems, source links, response actions (revisions, evidence links), reporting reviews, post-incident
  // reviews, timeline events and submission keys; QUICKWIN-25 adds the 18 gom_ operating-model tables (roles, responsibility
  // assignments, forums, schedules, sessions, escalations, follow-up actions and their revisions; references, outcomes, events,
  // submission keys); QUICKWIN-26 adds the 5 ca_ continuous-assurance tables (checksets, evaluations, source health, observations,
  // observation sources). Still no assessment-history table.
  assert.deepEqual(tables, ['agent_rt_agent_revisions', 'agent_rt_agent_tools', 'agent_rt_agents', 'agent_rt_approval_requirements', 'agent_rt_catalog', 'agent_rt_delegation_permissions',
    'agent_rt_evaluations', 'agent_rt_event_batches', 'agent_rt_events', 'agent_rt_findings', 'agent_rt_policies', 'agent_rt_policy_revisions', 'agent_rt_runs', 'agent_rt_submissions',
    'agent_rt_tool_revisions', 'agent_rt_tools',
    'ai_lineage_bom_components', 'ai_lineage_bom_relationships', 'ai_lineage_bom_snapshots', 'ai_lineage_bom_sources', 'ai_lineage_component_revisions', 'ai_lineage_components',
    'ai_lineage_relationship_revisions', 'ai_lineage_relationships', 'ai_lineage_submissions', 'ca_checksets', 'ca_evaluations', 'ca_observation_sources', 'ca_observations', 'ca_source_health', 'drift_baseline_distributions', 'drift_feature_definitions', 'drift_feature_results', 'drift_monitoring_configuration_revisions', 'drift_monitoring_configurations',
    'drift_monitoring_submissions', 'drift_monitoring_windows', 'drift_reference_baselines', 'evidence_artifacts', 'evidence_events', 'evidence_records',
    'gom_action_revisions', 'gom_actions', 'gom_assignment_revisions', 'gom_assignments', 'gom_escalation_revisions', 'gom_escalations', 'gom_events', 'gom_forum_revisions',
    'gom_forums', 'gom_outcomes', 'gom_references', 'gom_role_revisions', 'gom_roles', 'gom_schedule_revisions', 'gom_schedules', 'gom_session_revisions', 'gom_sessions', 'gom_submissions',
    'governance_alert_events', 'governance_alerts', 'governance_control_catalog', 'governance_control_mapping_events', 'governance_control_mappings',
    'governance_monitoring_rules', 'governance_monitoring_runs', 'governance_review_baselines', 'governance_review_events', 'governance_review_findings', 'governance_reviews',
    'inc_action_evidence', 'inc_action_revisions', 'inc_actions', 'inc_affected_systems', 'inc_events', 'inc_incident_revisions', 'inc_incidents', 'inc_post_reviews', 'inc_reporting_reviews',
    'inc_source_links', 'inc_submissions',
    'llm_rag_chunks', 'llm_rag_configuration_revisions', 'llm_rag_configurations', 'llm_rag_document_revisions', 'llm_rag_documents', 'llm_rag_evaluations', 'llm_rag_executions', 'llm_rag_findings',
    'llm_rag_knowledge_sources', 'llm_rag_metric_results', 'llm_rag_prompt_revisions', 'llm_rag_prompt_templates', 'llm_rag_snapshot_documents', 'llm_rag_snapshots', 'llm_rag_submissions',
    'llm_rag_suite_revisions', 'llm_rag_suites', 'llm_rag_test_cases',
    'performance_configuration_revisions', 'performance_evaluation_windows', 'performance_findings', 'performance_group_definitions', 'performance_group_results', 'performance_metric_results',
    'performance_monitoring_configurations', 'performance_monitoring_submissions', 'performance_references',
    'rcw_applicability', 'rcw_applicability_revisions', 'rcw_catalog_versions', 'rcw_crosswalk_evidence', 'rcw_crosswalk_records', 'rcw_crosswalk_revisions', 'rcw_crosswalks', 'rcw_documents', 'rcw_editions', 'rcw_requirement_revisions', 'rcw_requirements', 'rcw_submissions',
    'registered_ai_system_changes', 'registered_ai_systems',
    'tpr_assessment_revisions', 'tpr_assessments', 'tpr_dependencies', 'tpr_dependency_revisions', 'tpr_evidence_links', 'tpr_offering_revisions', 'tpr_offerings', 'tpr_questionnaire_versions',
    'tpr_submissions', 'tpr_subprocessor_revisions', 'tpr_subprocessors', 'tpr_supplier_revisions', 'tpr_suppliers']);
  assert.equal(fs.existsSync(env.GOVERNANCE_HISTORY_PATH), false, 'registering does not touch the history database');
});

test('registry path guard: default under .local-data, override only to .sqlite inside .local-data or OS temp; history rule unchanged', () => {
  const root = path.resolve('/repo');
  const opt = { root, tmpdir: path.resolve('/tmp-os'), variable: 'AI_SYSTEM_REGISTRY_PATH', defaultFileName: 'ai-system-registry.sqlite' };
  assert.deepEqual(resolveLocalSqlitePath({}, opt), { ok: true, filePath: path.join(root, '.local-data', 'ai-system-registry.sqlite'), allowedRoot: path.join(root, '.local-data') });
  assert.equal(resolveLocalSqlitePath({ AI_SYSTEM_REGISTRY_PATH: path.resolve('/etc/registry.sqlite') }, opt).ok, false);
  assert.equal(resolveLocalSqlitePath({ AI_SYSTEM_REGISTRY_PATH: '.local-data/../../escape.sqlite' }, opt).ok, false);
  assert.equal(resolveLocalSqlitePath({ AI_SYSTEM_REGISTRY_PATH: '.local-data/registry.db' }, opt).ok, false);
  assert.equal(resolveLocalSqlitePath({ AI_SYSTEM_REGISTRY_PATH: '.local-data/x\0.sqlite' }, opt).ok, false);
  assert.match(resolveLocalSqlitePath({ AI_SYSTEM_REGISTRY_PATH: 'x.db' }, opt).reason, /AI_SYSTEM_REGISTRY_PATH/);
  assert.equal(resolveLocalSqlitePath({ AI_SYSTEM_REGISTRY_PATH: path.join(path.resolve('/tmp-os'), 'r.sqlite') }, opt).ok, true);
  assert.match(resolveAssessmentHistoryPath({ GOVERNANCE_HISTORY_PATH: 'x.db' }, { root }).reason, /^GOVERNANCE_HISTORY_PATH must name a \.sqlite file\.$/);
});
