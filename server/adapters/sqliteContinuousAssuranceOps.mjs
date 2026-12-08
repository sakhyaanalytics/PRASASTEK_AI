/**
 * QUICKWIN-26 — SQLite adapter for unified continuous assurance (registry database).
 *
 * Additive schema: five `ca_` tables (check-set versions, evaluations, per-evaluation source health, observations and
 * observation source references). Every row is immutable (UPDATE / DELETE refused by triggers); an evaluation and all
 * of its rows are written in ONE IMMEDIATE transaction together with the read of the source facts it was derived
 * from, so a stored snapshot is internally consistent. QW10–QW25 tables are only ever READ here: no statement in this
 * file updates, inserts into or deletes from a source table. Evidence bytes are never read or copied.
 */
import { randomBytes } from 'node:crypto';
import {
  CA_CHECKSET_VERSION, CA_METHOD_VERSION, CHECKS, CA_LIMITS, SOURCE_AREAS, SOURCE_AREA_KEYS, SOURCE_TYPES, OBSERVATION_CATEGORIES, APPLICABILITY_STATES, OBSERVATION_HEALTH,
  SOURCE_AVAILABILITY, DIGEST_KINDS, IDENTITY_STATE, ATTENTION_CATEGORIES,
} from '../contracts/continuousAssuranceContract.mjs';
import { canonicalJson, dueState } from '../domain/continuousAssurance.mjs';

export const CONTINUOUS_ASSURANCE_TABLES = Object.freeze(['ca_checksets', 'ca_evaluations', 'ca_source_health', 'ca_observations', 'ca_observation_sources']);
const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const RETAINED = 'continuous assurance snapshots are immutable and retained';
const SHA = (/** @type {string} */ col) => `${col} TEXT NOT NULL CHECK (length(${col}) = 64 AND ${col} NOT GLOB '*[^0-9a-f]*')`;

export const CONTINUOUS_ASSURANCE_SCHEMA = `
CREATE TABLE IF NOT EXISTS ca_checksets (
  checkset_version TEXT PRIMARY KEY,
  method_version TEXT NOT NULL,
  definition TEXT NOT NULL,
  ${SHA('definition_sha256')},
  recorded_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS ca_evaluations (
  seq INTEGER PRIMARY KEY,
  evaluation_id TEXT NOT NULL UNIQUE CHECK (evaluation_id GLOB 'CAE-[0-9A-F]*' AND length(evaluation_id) = 20),
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('ENTERPRISE','AI_SYSTEM')),
  scope_system_id TEXT REFERENCES registered_ai_systems(system_id),
  scope_key TEXT NOT NULL,
  checkset_version TEXT NOT NULL REFERENCES ca_checksets(checkset_version),
  method_version TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  evaluated_at TEXT NOT NULL,
  as_of_date TEXT NOT NULL CHECK (length(as_of_date) = 10),
  declared_evaluator TEXT NOT NULL,
  evaluator_identity TEXT NOT NULL CHECK (evaluator_identity = '${IDENTITY_STATE}'),
  note TEXT,
  health TEXT NOT NULL CHECK (health IN ('COMPLETE','PARTIAL','FAILED')),
  systems_in_scope INTEGER NOT NULL CHECK (systems_in_scope >= 0),
  systems_evaluated INTEGER NOT NULL CHECK (systems_evaluated >= 0 AND systems_evaluated <= systems_in_scope),
  observation_count INTEGER NOT NULL CHECK (observation_count >= 0),
  counts TEXT NOT NULL,
  limitations TEXT NOT NULL,
  snapshot_boundary TEXT NOT NULL,
  previous_evaluation_id TEXT REFERENCES ca_evaluations(evaluation_id),
  ${SHA('observations_sha256')},
  ${SHA('content_sha256')},
  compliance_determination TEXT NOT NULL CHECK (compliance_determination = 'NOT_PERFORMED'),
  submission_key TEXT NOT NULL UNIQUE,
  submission_fingerprint TEXT NOT NULL,
  CHECK (scope_key = COALESCE(scope_system_id, 'ENTERPRISE')),
  CHECK ((scope_kind = 'ENTERPRISE') = (scope_system_id IS NULL)),
  CHECK (health <> 'FAILED' OR observation_count = 0)
) STRICT;
CREATE TABLE IF NOT EXISTS ca_source_health (
  evaluation_id TEXT NOT NULL REFERENCES ca_evaluations(evaluation_id),
  source_area TEXT NOT NULL CHECK (source_area IN (${list(SOURCE_AREA_KEYS)})),
  module TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN (${list(SOURCE_AVAILABILITY)})),
  records_read INTEGER NOT NULL CHECK (records_read >= 0),
  detail TEXT,
  PRIMARY KEY (evaluation_id, source_area)
) STRICT;
CREATE TABLE IF NOT EXISTS ca_observations (
  seq INTEGER PRIMARY KEY,
  observation_id TEXT NOT NULL UNIQUE CHECK (observation_id GLOB 'CAO-[0-9A-F]*' AND length(observation_id) = 20),
  evaluation_id TEXT NOT NULL REFERENCES ca_evaluations(evaluation_id),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 1),
  check_id TEXT NOT NULL,
  check_version INTEGER NOT NULL CHECK (check_version >= 1),
  domain TEXT NOT NULL CHECK (domain IN ('A','B','C','D','E','F','G','H','I','J','K')),
  system_id TEXT REFERENCES registered_ai_systems(system_id),
  subject_type TEXT NOT NULL,
  subject_id TEXT,
  category TEXT NOT NULL CHECK (category IN (${list(OBSERVATION_CATEGORIES)})),
  applicability TEXT NOT NULL CHECK (applicability IN (${list(APPLICABILITY_STATES)})),
  condition TEXT NOT NULL,
  rationale TEXT NOT NULL,
  limitations TEXT NOT NULL,
  health TEXT NOT NULL CHECK (health IN (${list(OBSERVATION_HEALTH)})),
  ${SHA('identity_key')},
  ${SHA('fingerprint')},
  UNIQUE (evaluation_id, ordinal),
  UNIQUE (evaluation_id, identity_key),
  CHECK ((category = 'SOURCE_UNAVAILABLE') = (health = 'SOURCE_UNAVAILABLE'))
) STRICT;
CREATE TABLE IF NOT EXISTS ca_observation_sources (
  observation_id TEXT NOT NULL REFERENCES ca_observations(observation_id),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 1),
  source_type TEXT NOT NULL CHECK (source_type IN (${list(Object.keys(SOURCE_TYPES))})),
  source_area TEXT,
  source_module TEXT,
  source_id TEXT,
  source_system_id TEXT,
  revision_token TEXT,
  recorded_state TEXT,
  recorded_label TEXT,
  recorded_at TEXT,
  digest TEXT CHECK (digest IS NULL OR (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*')),
  digest_kind TEXT NOT NULL CHECK (digest_kind IN (${list(DIGEST_KINDS)})),
  availability TEXT NOT NULL CHECK (availability IN (${list(SOURCE_AVAILABILITY)})),
  PRIMARY KEY (observation_id, ordinal),
  CHECK ((digest IS NULL) = (digest_kind = 'NONE'))
) STRICT;
CREATE INDEX IF NOT EXISTS ca_evaluations_by_scope ON ca_evaluations (scope_key, seq);
CREATE INDEX IF NOT EXISTS ca_observations_by_system ON ca_observations (system_id, evaluation_id);
${CONTINUOUS_ASSURANCE_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
`;

/** The seeded check-set definition (INSERT OR IGNORE: an existing version is never rewritten). @param {(s: string) => string} sha */
export function checksetDefinition(sha) {
  const definition = canonicalJson({ checksetVersion: CA_CHECKSET_VERSION, methodVersion: CA_METHOD_VERSION, checks: CHECKS });
  return { definition, definitionSha256: sha(definition) };
}

// ---- revision tokens: one SQL expression per source type, shared by the fact readers and the freshness lookup -------
const EVIDENCE_TOKEN = (/** @type {string} */ x) => `'r' || ${x}.revision || ':' || ${x}.sha256 || ':' || COALESCE((SELECT event_id FROM evidence_events ie WHERE ie.evidence_id = ${x}.evidence_id AND ie.event_type = 'INTEGRITY_CHECKED' ORDER BY ie.seq DESC LIMIT 1), '-')`;
const ASSIGNMENT_TOKEN = "'r' || a.current_revision || ':role r' || ro.current_revision";
/** Live token lookups (read-only). Each returns { token, state } for one id. */
const LOOKUPS = Object.freeze({
  AI_SYSTEM: "SELECT 'r' || revision AS token, lifecycle_stage AS state FROM registered_ai_systems WHERE system_id = ?",
  CONTROL_MAPPING: "SELECT 'r' || revision AS token, applicability || ' / ' || implementation_status AS state FROM governance_control_mappings WHERE mapping_id = ?",
  EVIDENCE: `SELECT ${EVIDENCE_TOKEN('x')} AS token, x.status AS state FROM evidence_records x WHERE x.evidence_id = ?`,
  GOVERNANCE_REVIEW: "SELECT 'r' || revision AS token, status || COALESCE(' / ' || outcome, '') AS state FROM governance_reviews WHERE review_id = ?",
  MONITORING_RUN: 'SELECT run_id AS token, outcome AS state FROM governance_monitoring_runs WHERE run_id = ?',
  GOVERNANCE_ALERT: "SELECT 'r' || revision AS token, condition_state || ' / ' || acknowledgment AS state FROM governance_alerts WHERE alert_id = ?",
  DRIFT_CONFIGURATION: "SELECT 'r' || current_revision AS token, NULL AS state FROM drift_monitoring_configurations WHERE configuration_id = ?",
  DRIFT_EVALUATION: 'SELECT source_sha256 AS token, overall_status AS state FROM drift_monitoring_windows WHERE evaluation_id = ?',
  PERFORMANCE_CONFIGURATION: "SELECT 'r' || current_revision AS token, NULL AS state FROM performance_monitoring_configurations WHERE configuration_id = ?",
  PERFORMANCE_EVALUATION: 'SELECT source_sha256 AS token, overall_status AS state FROM performance_evaluation_windows WHERE evaluation_id = ?',
  LLM_RAG_CONFIGURATION: "SELECT 'r' || current_revision AS token, NULL AS state FROM llm_rag_configurations WHERE configuration_id = ?",
  LLM_RAG_EVALUATION: 'SELECT source_sha256 AS token, overall_status AS state FROM llm_rag_evaluations WHERE evaluation_id = ?',
  AGENT: "SELECT 'r' || current_revision AS token, NULL AS state FROM agent_rt_agents WHERE agent_id = ?",
  AGENT_RUNTIME_EVALUATION: 'SELECT events_sha256 AS token, overall_outcome AS state FROM agent_rt_evaluations WHERE evaluation_id = ?',
  AI_BOM_SNAPSHOT: 'SELECT content_sha256 AS token, completeness AS state FROM ai_lineage_bom_snapshots WHERE snapshot_id = ?',
  THIRD_PARTY_DEPENDENCY: "SELECT 'r' || current_revision AS token, dependency_status AS state FROM tpr_dependencies WHERE dependency_id = ?",
  THIRD_PARTY_ASSESSMENT: "SELECT 'r' || a.current_revision AS token, r.review_disposition AS state FROM tpr_assessments a JOIN tpr_assessment_revisions r ON r.assessment_id = a.assessment_id AND r.revision = a.current_revision WHERE a.assessment_id = ?",
  REGULATORY_APPLICABILITY: "SELECT 'r' || x.current_revision AS token, r.disposition AS state FROM rcw_applicability x JOIN rcw_applicability_revisions r ON r.assessment_id = x.assessment_id AND r.revision = x.current_revision WHERE x.assessment_id = ?",
  INCIDENT: "SELECT 'r' || current_revision AS token, status AS state FROM inc_incidents WHERE incident_id = ?",
  INCIDENT_ACTION: "SELECT 'r' || current_revision AS token, status AS state FROM inc_actions WHERE action_id = ?",
  GOM_ASSIGNMENT: `SELECT ${ASSIGNMENT_TOKEN} AS token, a.status AS state FROM gom_assignments a JOIN gom_roles ro ON ro.role_id = a.role_id WHERE a.assignment_id = ?`,
  GOM_ESCALATION: "SELECT 'r' || current_revision AS token, status AS state FROM gom_escalations WHERE escalation_id = ?",
  GOM_ACTION: "SELECT 'r' || current_revision AS token, status AS state FROM gom_actions WHERE action_id = ?",
});

/** Source tables whose insertion boundary (MAX(seq)) is recorded with each evaluation. */
const BOUNDARY_TABLES = Object.freeze(['registered_ai_systems', 'registered_ai_system_changes', 'governance_control_mappings', 'evidence_records', 'evidence_events', 'governance_reviews',
  'governance_monitoring_runs', 'governance_alerts', 'drift_monitoring_windows', 'performance_evaluation_windows', 'llm_rag_evaluations', 'agent_rt_evaluations', 'ai_lineage_components',
  'ai_lineage_bom_snapshots', 'tpr_dependencies', 'tpr_assessment_revisions', 'rcw_applicability', 'inc_incidents', 'inc_actions', 'gom_assignments', 'gom_escalations', 'gom_actions', 'gom_events']);

const EVAL_COLS = ['evaluation_id', 'scope_kind', 'scope_system_id', 'scope_key', 'checkset_version', 'method_version', 'requested_at', 'evaluated_at', 'as_of_date', 'declared_evaluator',
  'evaluator_identity', 'note', 'health', 'systems_in_scope', 'systems_evaluated', 'observation_count', 'counts', 'limitations', 'snapshot_boundary', 'previous_evaluation_id', 'observations_sha256',
  'compliance_determination'];
const HEALTH_COLS = ['evaluation_id', 'source_area', 'module', 'state', 'records_read', 'detail'];
const OBS_COLS = ['observation_id', 'evaluation_id', 'ordinal', 'check_id', 'check_version', 'domain', 'system_id', 'subject_type', 'subject_id', 'category', 'applicability', 'condition',
  'rationale', 'limitations', 'health', 'identity_key', 'fingerprint'];
const SRC_COLS = ['observation_id', 'ordinal', 'source_type', 'source_area', 'source_module', 'source_id', 'source_system_id', 'revision_token', 'recorded_state', 'recorded_label', 'recorded_at',
  'digest', 'digest_kind', 'availability'];
const pick = (/** @type {Record<string, any>} */ row, /** @type {string[]} */ cols) => Object.fromEntries(cols.map((c) => [c, row[c] === undefined ? null : row[c]]));
const byKey = (/** @type {any[]} */ rows, /** @type {(r: any) => string} */ key) => [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
/**
 * The integrity document of a snapshot: exactly the stored columns, with rows in a canonical order (source health by
 * area, observations by ordinal, sources by observation id and ordinal) so the write path and a later re-read agree.
 */
export const snapshotDigestDocument = (/** @type {Record<string, any>} */ ev, /** @type {any[]} */ health, /** @type {any[]} */ obs, /** @type {any[]} */ src) => canonicalJson({
  v: 'continuous-assurance-snapshot/1', evaluation: pick(ev, EVAL_COLS), sourceHealth: byKey(health, (h) => String(h.source_area)).map((h) => pick(h, HEALTH_COLS)),
  observations: byKey(obs, (o) => String(o.ordinal).padStart(6, '0')).map((o) => pick(o, OBS_COLS)),
  sources: byKey(src, (s) => `${s.observation_id}|${String(s.ordinal).padStart(4, '0')}`).map((s) => pick(s, SRC_COLS)) });

const parse = (/** @type {unknown} */ v, /** @type {any} */ fallback) => { if (v === null || v === undefined) return fallback; try { return JSON.parse(String(v)); } catch { return fallback; } };
const nStr = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));
const num = (/** @type {unknown} */ v) => Number(v);

/** @param {Record<string, any>} r */
const toEvaluation = (r) => ({
  evaluationId: String(r.evaluation_id), scope: { kind: String(r.scope_kind), systemId: nStr(r.scope_system_id), key: String(r.scope_key) }, checksetVersion: String(r.checkset_version),
  methodVersion: String(r.method_version), requestedAt: String(r.requested_at), evaluatedAt: String(r.evaluated_at), asOfDate: String(r.as_of_date), declaredEvaluator: String(r.declared_evaluator),
  evaluatorIdentity: String(r.evaluator_identity), note: nStr(r.note), health: String(r.health), systemsInScope: num(r.systems_in_scope), systemsEvaluated: num(r.systems_evaluated),
  observationCount: num(r.observation_count), counts: parse(r.counts, {}), limitations: parse(r.limitations, []), snapshotBoundary: parse(r.snapshot_boundary, {}),
  previousEvaluationId: nStr(r.previous_evaluation_id), observationsSha256: String(r.observations_sha256), contentSha256: String(r.content_sha256),
  complianceDetermination: String(r.compliance_determination), immutable: true,
});
/** @param {Record<string, any>} r */
const toSource = (r) => ({ ordinal: num(r.ordinal), sourceType: String(r.source_type), sourceArea: nStr(r.source_area), sourceModule: nStr(r.source_module), sourceId: nStr(r.source_id),
  sourceSystemId: nStr(r.source_system_id), revisionToken: nStr(r.revision_token), recordedState: nStr(r.recorded_state), recordedLabel: nStr(r.recorded_label), recordedAt: nStr(r.recorded_at),
  digest: nStr(r.digest), digestKind: String(r.digest_kind), availability: String(r.availability) });
/** @param {Record<string, any>} r @param {any[]} sources */
const toObservation = (r, sources) => ({ observationId: String(r.observation_id), evaluationId: String(r.evaluation_id), ordinal: num(r.ordinal), checkId: String(r.check_id),
  checkVersion: num(r.check_version), domain: String(r.domain), systemId: nStr(r.system_id), subjectType: String(r.subject_type), subjectId: nStr(r.subject_id), category: String(r.category),
  applicability: String(r.applicability), condition: String(r.condition), rationale: String(r.rationale), limitations: parse(r.limitations, []), health: String(r.health),
  identityKey: String(r.identity_key), fingerprint: String(r.fingerprint), sources });

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null, isAvailable: () => boolean, rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 *   options?: { idSource?: () => string, failAreas?: Set<string>, failMigration?: boolean },
 * }} deps
 */
export function createContinuousAssuranceOps({ getDb, isAvailable, rollback, StoreError, options }) {
  /** @type {import('node:sqlite').DatabaseSync | null} */
  let preparedFor = null;
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let S = {};
  const L = CA_LIMITS;
  const per = L.subjectsPerCheckPerSystem + 1; // fetch one extra row to detect truncation
  const db = () => { const d = getDb(); if (!d || !isAvailable()) throw new StoreError('UNAVAILABLE'); return d; };
  const st = () => {
    const d = db();
    if (preparedFor === d) return S;
    const p = (/** @type {string} */ sql) => d.prepare(sql);
    S = {
      // registry (QW10–QW11)
      sysAll: p('SELECT system_id, name, owner, lifecycle_stage, system_type, revision, registered_at FROM registered_ai_systems ORDER BY system_id LIMIT ?'),
      sysOne: p('SELECT system_id, name, owner, lifecycle_stage, system_type, revision, registered_at FROM registered_ai_systems WHERE system_id = ?'),
      sysCount: p('SELECT COUNT(*) AS n FROM registered_ai_systems'),
      // QW13 / QW14
      mappings: p("SELECT mapping_id, control_id, applicability, implementation_status, 'r' || revision AS token, updated_at FROM governance_control_mappings WHERE system_id = ? ORDER BY control_id, mapping_id LIMIT ?"),
      evidence: p(`SELECT x.evidence_id, x.control_mapping_id, x.status, x.sha256, x.title, x.submitted_at, ${EVIDENCE_TOKEN('x')} AS token,
        (SELECT ie.integrity_result FROM evidence_events ie WHERE ie.evidence_id = x.evidence_id AND ie.event_type = 'INTEGRITY_CHECKED' ORDER BY ie.seq DESC LIMIT 1) AS integrity_result,
        (SELECT ie.recorded_at FROM evidence_events ie WHERE ie.evidence_id = x.evidence_id AND ie.event_type = 'INTEGRITY_CHECKED' ORDER BY ie.seq DESC LIMIT 1) AS integrity_at
        FROM evidence_records x WHERE x.system_id = ? AND x.control_mapping_id IS NOT NULL ORDER BY x.evidence_id LIMIT ?`),
      // QW15
      reviews: p("SELECT review_id, title, status, outcome, 'r' || revision AS token, updated_at FROM governance_reviews WHERE system_id = ? ORDER BY review_id LIMIT ?"),
      // QW16
      latestRun: p('SELECT run_id, outcome, completed_at, ruleset_version FROM governance_monitoring_runs ORDER BY seq DESC LIMIT 1'),
      alerts: p("SELECT alert_id, rule_id, severity, title, acknowledgment, first_detected_at, 'r' || revision AS token FROM governance_alerts WHERE system_id = ? AND condition_state = 'ACTIVE' ORDER BY alert_id LIMIT ?"),
      // QW17 – QW20
      driftCfg: p("SELECT configuration_id, 'r' || current_revision AS token, updated_at FROM drift_monitoring_configurations WHERE system_id = ? ORDER BY configuration_id LIMIT ?"),
      driftLatest: p('SELECT evaluation_id, overall_status, submitted_at, source_sha256 FROM drift_monitoring_windows WHERE system_id = ? ORDER BY seq DESC LIMIT 1'),
      perfCfg: p("SELECT configuration_id, 'r' || current_revision AS token, updated_at FROM performance_monitoring_configurations WHERE system_id = ? ORDER BY configuration_id LIMIT ?"),
      perfLatest: p('SELECT evaluation_id, overall_status, submitted_at, source_sha256 FROM performance_evaluation_windows WHERE system_id = ? ORDER BY seq DESC LIMIT 1'),
      llmCfg: p("SELECT configuration_id, 'r' || current_revision AS token, updated_at FROM llm_rag_configurations WHERE system_id = ? ORDER BY configuration_id LIMIT ?"),
      llmLatest: p("SELECT evaluation_id, overall_status, submitted_at, source_sha256 FROM llm_rag_evaluations WHERE system_id = ? AND role = 'CURRENT' ORDER BY seq DESC LIMIT 1"),
      agents: p("SELECT agent_id AS configuration_id, 'r' || current_revision AS token, updated_at FROM agent_rt_agents WHERE system_id = ? ORDER BY agent_id LIMIT ?"),
      agentLatest: p("SELECT evaluation_id, overall_outcome AS overall_status, evaluated_at AS submitted_at, events_sha256 AS source_sha256 FROM agent_rt_evaluations WHERE system_id = ? AND role = 'CURRENT' ORDER BY seq DESC LIMIT 1"),
      // QW21
      lineageCount: p("SELECT COUNT(*) AS n FROM ai_lineage_components WHERE system_id = ? AND component_status = 'ACTIVE'"),
      bomLatest: p('SELECT snapshot_id, snapshot_version, completeness, content_sha256, generated_at FROM ai_lineage_bom_snapshots WHERE system_id = ? ORDER BY snapshot_version DESC LIMIT 1'),
      // QW22
      deps: p(`SELECT d.dependency_id, d.supplier_id, 'r' || d.current_revision AS token, d.updated_at, r.materiality FROM tpr_dependencies d
        JOIN tpr_dependency_revisions r ON r.dependency_id = d.dependency_id AND r.revision = d.current_revision WHERE d.system_id = ? AND d.dependency_status = 'ACTIVE' ORDER BY d.dependency_id LIMIT ?`),
      depAssessment: p(`SELECT a.assessment_id, 'r' || a.current_revision AS token, r.review_disposition, r.content_sha256, r.assessment_date, r.next_reassessment_date, r.recorded_at FROM tpr_assessments a
        JOIN tpr_assessment_revisions r ON r.assessment_id = a.assessment_id AND r.revision = a.current_revision WHERE a.dependency_id = ?`),
      // QW23
      applicability: p(`SELECT x.assessment_id, q.requirement_key, 'r' || x.current_revision AS token, x.updated_at, r.disposition, r.review_date FROM rcw_applicability x
        JOIN rcw_requirements q ON q.requirement_id = x.requirement_id JOIN rcw_applicability_revisions r ON r.assessment_id = x.assessment_id AND r.revision = x.current_revision
        WHERE x.system_id = ? AND x.record_status = 'ACTIVE' ORDER BY q.requirement_key, x.assessment_id LIMIT ?`),
      // QW24
      incidents: p(`SELECT x.incident_id, x.status, 'r' || x.current_revision AS token, x.created_at, r.title, r.severity, r.assigned_owner, r.triage_due_on FROM inc_incidents x
        JOIN inc_incident_revisions r ON r.incident_id = x.incident_id AND r.revision = x.current_revision WHERE x.system_id = ? ORDER BY x.incident_id LIMIT ?`),
      incActions: p(`SELECT a.action_id, a.incident_id, a.status, 'r' || a.current_revision AS token, a.updated_at, r.owner, r.target_date, r.action_type, i.status AS incident_status,
        'r' || i.current_revision AS incident_token FROM inc_actions a JOIN inc_incidents i ON i.incident_id = a.incident_id
        JOIN inc_action_revisions r ON r.action_id = a.action_id AND r.revision = a.current_revision WHERE i.system_id = ? ORDER BY a.action_id LIMIT ?`),
      // QW25
      gomConfigured: p("SELECT COUNT(*) AS n FROM gom_assignments WHERE status = 'ACTIVE'"),
      accountable: p(`SELECT a.assignment_id, ${ASSIGNMENT_TOKEN} AS token, a.updated_at, rr.declared_assignee FROM gom_assignments a
        JOIN gom_assignment_revisions ar ON ar.assignment_id = a.assignment_id AND ar.revision = a.current_revision
        JOIN gom_roles ro ON ro.role_id = a.role_id JOIN gom_role_revisions rr ON rr.role_id = ro.role_id AND rr.revision = ro.current_revision
        WHERE a.scope_key = ? AND a.activity = 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP' AND a.status = 'ACTIVE' AND ar.raci = 'A' AND ro.status = 'ACTIVE' ORDER BY a.assignment_id`),
      escalations: p(`SELECT e.escalation_id, e.status, 'r' || e.current_revision AS token, e.updated_at, e.concern_type, r.priority, r.declared_owner, r.target_review_date FROM gom_escalations e
        JOIN gom_escalation_revisions r ON r.escalation_id = e.escalation_id AND r.revision = e.current_revision WHERE e.scope_key = ? ORDER BY e.escalation_id LIMIT ?`),
      gomActions: p(`SELECT x.action_id, x.status, 'r' || x.current_revision AS token, x.updated_at, r.declared_owner, r.due_date, r.description FROM gom_actions x
        JOIN gom_action_revisions r ON r.action_id = x.action_id AND r.revision = x.current_revision WHERE x.scope_key = ? ORDER BY x.action_id LIMIT ?`),
      // QW26 own tables
      checkset: p('SELECT checkset_version FROM ca_checksets WHERE checkset_version = ?'),
      bySubmission: p('SELECT evaluation_id, submission_fingerprint FROM ca_evaluations WHERE submission_key = ?'),
      latestOfScope: p('SELECT evaluation_id FROM ca_evaluations WHERE scope_key = ? ORDER BY seq DESC LIMIT 1'),
      evaluation: p('SELECT * FROM ca_evaluations WHERE evaluation_id = ?'),
      evalSeq: p('SELECT seq FROM ca_evaluations WHERE evaluation_id = ?'),
      evalCount: p('SELECT COUNT(*) AS n FROM ca_evaluations'),
      evalCountScope: p('SELECT COUNT(*) AS n FROM ca_evaluations WHERE scope_key = ?'),
      evalPage: p('SELECT * FROM ca_evaluations ORDER BY seq DESC LIMIT ? OFFSET ?'),
      evalPageScope: p('SELECT * FROM ca_evaluations WHERE scope_key = ? ORDER BY seq DESC LIMIT ? OFFSET ?'),
      evalForSystem: p(`SELECT * FROM ca_evaluations WHERE scope_key = ? OR (scope_kind = 'ENTERPRISE' AND evaluation_id IN (SELECT DISTINCT evaluation_id FROM ca_observations WHERE system_id = ?))
        ORDER BY seq DESC LIMIT ?`),
      health: p('SELECT * FROM ca_source_health WHERE evaluation_id = ? ORDER BY source_area'),
      obsAll: p('SELECT * FROM ca_observations WHERE evaluation_id = ? ORDER BY ordinal'),
      srcAll: p('SELECT s.* FROM ca_observation_sources s JOIN ca_observations o ON o.observation_id = s.observation_id WHERE o.evaluation_id = ? ORDER BY o.ordinal, s.ordinal'),
      insChecksetIgnore: p('INSERT OR IGNORE INTO ca_checksets (checkset_version, method_version, definition, definition_sha256, recorded_at) VALUES (?, ?, ?, ?, ?)'),
      insEval: p(`INSERT INTO ca_evaluations (${[...EVAL_COLS, 'content_sha256', 'submission_key', 'submission_fingerprint'].join(', ')}) VALUES (${[...EVAL_COLS, 'a', 'b', 'c'].map(() => '?').join(', ')})`),
      insHealth: p(`INSERT INTO ca_source_health (${HEALTH_COLS.join(', ')}) VALUES (${HEALTH_COLS.map(() => '?').join(', ')})`),
      insObs: p(`INSERT INTO ca_observations (${OBS_COLS.join(', ')}) VALUES (${OBS_COLS.map(() => '?').join(', ')})`),
      insSrc: p(`INSERT INTO ca_observation_sources (${SRC_COLS.join(', ')}) VALUES (${SRC_COLS.map(() => '?').join(', ')})`),
      // open concerns (live, read-only)
      ocAlerts: p("SELECT a.alert_id, a.system_id, s.name AS system_name, s.owner, a.rule_id, a.severity, a.title, a.acknowledgment, a.first_detected_at FROM governance_alerts a JOIN registered_ai_systems s ON s.system_id = a.system_id WHERE a.condition_state = 'ACTIVE' AND (? IS NULL OR a.system_id = ?) ORDER BY a.first_detected_at, a.alert_id LIMIT ?"),
      ocIncidents: p(`SELECT x.incident_id, x.system_id, s.name AS system_name, x.status, x.created_at, r.title, r.severity, r.assigned_owner, r.triage_due_on FROM inc_incidents x
        JOIN inc_incident_revisions r ON r.incident_id = x.incident_id AND r.revision = x.current_revision JOIN registered_ai_systems s ON s.system_id = x.system_id
        WHERE x.status <> 'CLOSED' AND (? IS NULL OR x.system_id = ?) ORDER BY x.created_at, x.incident_id LIMIT ?`),
      ocIncActions: p(`SELECT a.action_id, a.incident_id, i.system_id, s.name AS system_name, a.status, a.created_at, r.owner, r.target_date, r.action_type, r.description FROM inc_actions a
        JOIN inc_incidents i ON i.incident_id = a.incident_id JOIN inc_action_revisions r ON r.action_id = a.action_id AND r.revision = a.current_revision JOIN registered_ai_systems s ON s.system_id = i.system_id
        WHERE a.status IN ('NOT_STARTED','IN_PROGRESS','BLOCKED') AND (? IS NULL OR i.system_id = ?) ORDER BY a.created_at, a.action_id LIMIT ?`),
      ocEscalations: p(`SELECT e.escalation_id, e.scope_system_id, s.name AS system_name, e.status, e.created_at, e.concern_type, r.concern, r.priority, r.declared_owner, r.target_review_date FROM gom_escalations e
        JOIN gom_escalation_revisions r ON r.escalation_id = e.escalation_id AND r.revision = e.current_revision LEFT JOIN registered_ai_systems s ON s.system_id = e.scope_system_id
        WHERE e.status <> 'CLOSED_RECORDED' AND (? IS NULL OR e.scope_system_id = ?) ORDER BY e.created_at, e.escalation_id LIMIT ?`),
      ocGomActions: p(`SELECT x.action_id, x.scope_system_id, s.name AS system_name, x.status, x.created_at, r.description, r.declared_owner, r.due_date FROM gom_actions x
        JOIN gom_action_revisions r ON r.action_id = x.action_id AND r.revision = x.current_revision LEFT JOIN registered_ai_systems s ON s.system_id = x.scope_system_id
        WHERE x.status IN ('NOT_STARTED','IN_PROGRESS','BLOCKED') AND (? IS NULL OR x.scope_system_id = ?) ORDER BY x.created_at, x.action_id LIMIT ?`),
      ocReviews: p(`SELECT g.review_id, g.system_id, s.name AS system_name, g.status, g.title, g.requested_at FROM governance_reviews g JOIN registered_ai_systems s ON s.system_id = g.system_id
        WHERE g.outcome IS NULL AND (? IS NULL OR g.system_id = ?) ORDER BY g.requested_at, g.review_id LIMIT ?`),
      ocSuppliers: p(`SELECT a.assessment_id, a.system_id, s.name AS system_name, a.dependency_id, r.review_disposition, r.assessment_date, r.next_reassessment_date, a.created_at FROM tpr_assessments a
        JOIN tpr_assessment_revisions r ON r.assessment_id = a.assessment_id AND r.revision = a.current_revision JOIN tpr_dependencies d ON d.dependency_id = a.dependency_id
        JOIN registered_ai_systems s ON s.system_id = a.system_id
        WHERE d.dependency_status = 'ACTIVE' AND r.review_disposition IN ('FOLLOW_UP_REQUIRED','ESCALATION_RECORDED','EXIT_PLANNING_RECORDED') AND (? IS NULL OR a.system_id = ?) ORDER BY a.created_at, a.assessment_id LIMIT ?`),
    };
    for (const [k, sql] of Object.entries(LOOKUPS)) S[`lk_${k}`] = p(sql);
    for (const t of BOUNDARY_TABLES) S[`bd_${t}`] = p(`SELECT COALESCE(MAX(seq), 0) AS n FROM ${t}`);
    preparedFor = d;
    return S;
  };
  const newId = (/** @type {string} */ prefix) => `${prefix}-${options?.idSource ? options.idSource() : randomBytes(8).toString('hex').toUpperCase()}`;
  const fail = (/** @type {string} */ area) => { if (options?.failAreas?.has(area)) throw new Error(`injected ${area} read failure`); };

  /** Snapshot boundary: MAX(seq) of each source table (inside the evaluation transaction). */
  const boundary = () => Object.fromEntries(BOUNDARY_TABLES.map((t) => [t, num(/** @type {any} */ (st()[`bd_${t}`].get()).n)]));

  /**
   * Read the facts of a scope. Each source area is read independently; a failing area is recorded, never hidden.
   * @param {{ kind: string, systemId: string | null }} scope @param {{ ok: boolean, bySystem?: Map<string, any> }} risk @param {string} asOf
   */
  function readFacts(scope, risk, asOf) {
    const s = st();
    /** @type {Record<string, { state: 'AVAILABLE' | 'UNAVAILABLE' | 'FAILED', recordsRead: number, detail: string | null }>} */
    const areas = Object.fromEntries(SOURCE_AREA_KEYS.map((k) => [k, { state: /** @type {'AVAILABLE'} */ ('AVAILABLE'), recordsRead: 0, detail: null }]));
    /** @type {string[]} */
    const truncated = [];
    /** @param {string} area @param {() => any} fn @param {any} fallback */
    const area = (area, fn, fallback) => {
      if (areas[area].state !== 'AVAILABLE') return fallback;
      try { fail(area); const v = fn(); return v; } catch { areas[area] = { state: 'FAILED', recordsRead: areas[area].recordsRead, detail: 'The source area could not be read.' }; return fallback; }
    };
    const count = (/** @type {string} */ a, /** @type {number} */ n) => { areas[a].recordsRead += n; };
    /** @param {any[]} rows @param {string} what */
    const bounded = (rows, what) => { if (rows.length > L.subjectsPerCheckPerSystem) { truncated.push(`${what}: only the first ${L.subjectsPerCheckPerSystem} records were evaluated.`); return rows.slice(0, L.subjectsPerCheckPerSystem); } return rows; };

    // registry (population)
    let systemsInScope = 0;
    /** @type {any[]} */
    const systems = area('REGISTRY', () => {
      const rows = scope.kind === 'AI_SYSTEM' ? [s.sysOne.get(scope.systemId)].filter(Boolean) : s.sysAll.all(L.systemsPerEvaluation + 1);
      systemsInScope = scope.kind === 'AI_SYSTEM' ? rows.length : num(/** @type {any} */ (s.sysCount.get()).n);
      if (rows.length > L.systemsPerEvaluation) truncated.push(`AI systems: only the first ${L.systemsPerEvaluation} of ${systemsInScope} registered systems (by id) were evaluated.`);
      count('REGISTRY', Math.min(rows.length, L.systemsPerEvaluation));
      return rows.slice(0, L.systemsPerEvaluation);
    }, []);
    if (!risk.ok) areas.RISK_HISTORY = { state: 'UNAVAILABLE', recordsRead: 0, detail: 'The QW12 assessment history database is unavailable.' };
    if (options?.failAreas?.has('RISK_HISTORY')) areas.RISK_HISTORY = { state: 'FAILED', recordsRead: 0, detail: 'The QW12 assessment history could not be read.' };
    const run = area('MONITORING', () => { const r = /** @type {any} */ (s.latestRun.get()); if (r) count('MONITORING', 1); return r ? { runId: r.run_id, outcome: r.outcome, completedAt: r.completed_at, rulesetVersion: r.ruleset_version, token: r.run_id } : null; }, null);
    const configured = area('OPERATING_MODEL', () => num(/** @type {any} */ (s.gomConfigured.get()).n) > 0, false);

    const out = systems.map((/** @type {any} */ r) => {
      const sid = String(r.system_id);
      const f = /** @type {Record<string, any>} */ ({ system: { systemId: sid, name: r.name, owner: r.owner, lifecycleStage: r.lifecycle_stage, systemType: r.system_type, revision: num(r.revision), registeredAt: r.registered_at, token: `r${r.revision}` } });
      if (areas.RISK_HISTORY.state === 'AVAILABLE') {
        const latest = risk.bySystem?.get(sid) ?? null;
        f.risk = { latest: latest ? { eventId: latest.eventId, decision: latest.decision, recordedAt: latest.recordedAt, policyVersion: latest.policyVersion, systemRevision: latest.assessedSystem?.revision ?? null } : null };
        if (latest) count('RISK_HISTORY', 1);
      }
      f.mappings = area('CONTROL_MAPPINGS', () => bounded(s.mappings.all(sid, per), `Control mappings of ${sid}`).map((m) => { count('CONTROL_MAPPINGS', 1);
        return { mappingId: m.mapping_id, controlId: m.control_id, applicability: m.applicability, implementationStatus: m.implementation_status, token: m.token, updatedAt: m.updated_at }; }), []);
      f.evidence = area('EVIDENCE', () => bounded(s.evidence.all(sid, per), `Evidence of ${sid}`).map((e) => { count('EVIDENCE', 1);
        return { evidenceId: e.evidence_id, mappingId: e.control_mapping_id, status: e.status, sha256: e.sha256, title: e.title, submittedAt: e.submitted_at, token: e.token,
          integrity: e.integrity_result ? { result: e.integrity_result, recordedAt: e.integrity_at } : null }; }), []);
      f.reviews = area('GOVERNANCE_REVIEWS', () => bounded(s.reviews.all(sid, per), `Governance reviews of ${sid}`).map((x) => { count('GOVERNANCE_REVIEWS', 1);
        return { reviewId: x.review_id, title: x.title, status: x.status, outcome: x.outcome, token: x.token, updatedAt: x.updated_at }; }), []);
      f.alerts = area('MONITORING', () => bounded(s.alerts.all(sid, per), `Active alerts of ${sid}`).map((a) => { count('MONITORING', 1);
        return { alertId: a.alert_id, ruleId: a.rule_id, severity: a.severity, title: a.title, acknowledgment: a.acknowledgment, firstDetectedAt: a.first_detected_at, token: a.token }; }), []);
      const monitor = (/** @type {string} */ a, /** @type {string} */ cfg, /** @type {string} */ latest, /** @type {string} */ what) => area(a, () => {
        const configs = bounded(s[cfg].all(sid, per), `${what} configurations of ${sid}`).map((c) => ({ configurationId: c.configuration_id, token: c.token, updatedAt: c.updated_at }));
        const l = /** @type {any} */ (s[latest].get(sid));
        count(a, configs.length + (l ? 1 : 0));
        return { configs, latest: l ? { evaluationId: l.evaluation_id, overallStatus: l.overall_status, submittedAt: l.submitted_at, sha256: l.source_sha256, token: l.source_sha256 } : null };
      }, { configs: [], latest: null });
      f.drift = monitor('DRIFT', 'driftCfg', 'driftLatest', 'Drift');
      f.performance = monitor('PERFORMANCE', 'perfCfg', 'perfLatest', 'Performance');
      f.llm = monitor('LLM_RAG', 'llmCfg', 'llmLatest', 'LLM / RAG');
      f.agent = monitor('AGENT_RUNTIME', 'agents', 'agentLatest', 'Agent');
      f.lineage = area('LINEAGE', () => {
        const n = num(/** @type {any} */ (s.lineageCount.get(sid)).n), b = /** @type {any} */ (s.bomLatest.get(sid));
        count('LINEAGE', n + (b ? 1 : 0));
        return { componentCount: n, latest: b ? { snapshotId: b.snapshot_id, version: num(b.snapshot_version), completeness: b.completeness, contentSha256: b.content_sha256, generatedAt: b.generated_at, token: b.content_sha256 } : null };
      }, { componentCount: 0, latest: null });
      f.dependencies = area('THIRD_PARTY', () => bounded(s.deps.all(sid, per), `Supplier dependencies of ${sid}`).map((d) => {
        const a = /** @type {any} */ (s.depAssessment.get(d.dependency_id));
        count('THIRD_PARTY', 1 + (a ? 1 : 0));
        return { dependencyId: d.dependency_id, supplierId: d.supplier_id, token: d.token, updatedAt: d.updated_at, materiality: d.materiality,
          assessment: a ? { assessmentId: a.assessment_id, token: a.token, disposition: a.review_disposition, contentSha256: a.content_sha256, assessmentDate: a.assessment_date, nextReassessmentDate: a.next_reassessment_date, recordedAt: a.recorded_at } : null };
      }), []);
      f.applicability = area('REGULATORY', () => bounded(s.applicability.all(sid, per), `Regulatory applicability of ${sid}`).map((x) => { count('REGULATORY', 1);
        return { assessmentId: x.assessment_id, requirementKey: x.requirement_key, token: x.token, updatedAt: x.updated_at, disposition: x.disposition, reviewDate: x.review_date }; }), []);
      f.incidents = area('INCIDENTS', () => bounded(s.incidents.all(sid, per), `Incidents of ${sid}`).map((x) => { count('INCIDENTS', 1);
        return { incidentId: x.incident_id, status: x.status, token: x.token, createdAt: x.created_at, title: x.title, severity: x.severity, assignedOwner: x.assigned_owner }; }), []);
      f.incidentActions = area('INCIDENTS', () => bounded(s.incActions.all(sid, per), `Incident actions of ${sid}`).map((x) => { count('INCIDENTS', 1);
        return { actionId: x.action_id, incidentId: x.incident_id, status: x.status, token: x.token, updatedAt: x.updated_at, owner: x.owner, targetDate: x.target_date, actionType: x.action_type,
          incidentStatus: x.incident_status, incidentToken: x.incident_token }; }), []);
      f.operatingModel = area('OPERATING_MODEL', () => {
        const acc = s.accountable.all(sid).map((x) => ({ assignmentId: x.assignment_id, token: x.token, updatedAt: x.updated_at, declaredAssignee: x.declared_assignee }));
        count('OPERATING_MODEL', acc.length);
        return { cell: { accountable: acc } };
      }, { cell: null });
      f.escalations = area('OPERATING_MODEL', () => bounded(s.escalations.all(sid, per), `Escalations of ${sid}`).map(escalation), []);
      f.gomActions = area('OPERATING_MODEL', () => bounded(s.gomActions.all(sid, per), `Follow-up actions of ${sid}`).map(gomAction), []);
      return f;
    });
    /** @param {any} e */
    function escalation(e) { count('OPERATING_MODEL', 1); return { escalationId: e.escalation_id, status: e.status, token: e.token, updatedAt: e.updated_at, concernType: e.concern_type, priority: e.priority, declaredOwner: e.declared_owner, targetReviewDate: e.target_review_date }; }
    /** @param {any} a */
    function gomAction(a) { count('OPERATING_MODEL', 1); return { actionId: a.action_id, status: a.status, token: a.token, updatedAt: a.updated_at, declaredOwner: a.declared_owner, dueDate: a.due_date }; }
    const enterprise = scope.kind === 'ENTERPRISE' ? {
      escalations: area('OPERATING_MODEL', () => bounded(s.escalations.all('ENTERPRISE', per), 'Enterprise escalations').map(escalation), []),
      actions: area('OPERATING_MODEL', () => bounded(s.gomActions.all('ENTERPRISE', per), 'Enterprise follow-up actions').map(gomAction), []),
    } : null;
    return { scope, areas, systems: out, enterprise, monitoringRun: run, operatingModelConfigured: configured, asOf, truncated, systemsInScope, systemsEvaluated: out.length };
  }

  /** Live freshness of pinned references. RISK_ASSESSMENT is resolved by the injected history lookup. @param {any[]} refs @param {(id: string) => { ok: boolean, token?: string | null }} [riskLookup] */
  function freshness(refs, riskLookup) {
    let available = true;
    try { st(); } catch { available = false; }
    return refs.map((r) => {
      if (!r.sourceId || r.revisionToken === null || r.sourceType === 'SOURCE_AREA') return { state: 'FRESHNESS_NOT_DETERMINED', currentToken: null, currentState: null };
      if (r.sourceType === 'RISK_ASSESSMENT') {
        const o = riskLookup ? riskLookup(r.sourceId) : { ok: false };
        if (!o.ok) return { state: 'SOURCE_UNAVAILABLE', currentToken: null, currentState: null };
        if (o.token === null || o.token === undefined) return { state: 'SOURCE_NOT_FOUND', currentToken: null, currentState: null };
        return { state: o.token === r.revisionToken ? 'CURRENT_AT_EVALUATION' : 'CHANGED_SINCE_EVALUATION', currentToken: o.token, currentState: null };
      }
      if (!available) return { state: 'SOURCE_UNAVAILABLE', currentToken: null, currentState: null };
      try {
        const row = /** @type {any} */ (S[`lk_${r.sourceType}`]?.get(r.sourceId));
        if (!S[`lk_${r.sourceType}`]) return { state: 'FRESHNESS_NOT_DETERMINED', currentToken: null, currentState: null };
        if (!row) return { state: 'SOURCE_NOT_FOUND', currentToken: null, currentState: null };
        const token = nStr(row.token);
        return { state: token === r.revisionToken ? 'CURRENT_AT_EVALUATION' : 'CHANGED_SINCE_EVALUATION', currentToken: token, currentState: nStr(row.state) };
      } catch { return { state: 'SOURCE_UNAVAILABLE', currentToken: null, currentState: null }; }
    });
  }

  /** @param {string} evaluationId */
  function loadSnapshot(evaluationId) {
    const s = st();
    const ev = /** @type {any} */ (s.evaluation.get(evaluationId));
    if (!ev) return null;
    const health = s.health.all(evaluationId).map((h) => ({ ...h }));
    const obsRows = s.obsAll.all(evaluationId).map((o) => ({ ...o }));
    const srcRows = s.srcAll.all(evaluationId).map((x) => ({ ...x }));
    return { ev: { ...ev }, health, obsRows, srcRows };
  }
  /** @param {NonNullable<ReturnType<typeof loadSnapshot>>} snap */
  function assemble(snap) {
    /** @type {Map<string, any[]>} */
    const bySrc = new Map();
    for (const r of snap.srcRows) { const k = String(r.observation_id); if (!bySrc.has(k)) bySrc.set(k, []); /** @type {any[]} */ (bySrc.get(k)).push(toSource(r)); }
    return snap.obsRows.map((o) => toObservation(o, bySrc.get(String(o.observation_id)) ?? []));
  }
  const areasOf = (/** @type {any[]} */ health) => Object.fromEntries(health.map((h) => [String(h.source_area), { state: String(h.state), recordsRead: num(h.records_read), detail: nStr(h.detail), module: String(h.module) }]));

  return {
    /** Seed the current check-set version (inside the migration transaction). @param {import('node:sqlite').DatabaseSync} d @param {(s: string) => string} sha @param {string} at */
    caSeed(d, sha, at) {
      const { definition, definitionSha256 } = checksetDefinition(sha);
      d.prepare('INSERT OR IGNORE INTO ca_checksets (checkset_version, method_version, definition, definition_sha256, recorded_at) VALUES (?, ?, ?, ?, ?)').run(CA_CHECKSET_VERSION, CA_METHOD_VERSION, definition, definitionSha256, at);
    },
    /** @param {string} systemId */
    caSystem(systemId) {
      const r = /** @type {any} */ (st().sysOne.get(systemId));
      return r ? { systemId: String(r.system_id), name: String(r.name), owner: String(r.owner), lifecycleStage: String(r.lifecycle_stage), systemType: String(r.system_type), revision: num(r.revision), registeredAt: String(r.registered_at) } : null;
    },
    caSystemCount() { return num(/** @type {any} */ (st().sysCount.get()).n); },
    /** @param {string} key */
    caLatestOfScope(key) { const r = /** @type {any} */ (st().latestOfScope.get(key)); return r ? String(r.evaluation_id) : null; },

    /**
     * Evaluate and store one immutable snapshot in ONE IMMEDIATE transaction (facts read, evaluation, write).
     * @param {{ scope: { kind: 'ENTERPRISE' | 'AI_SYSTEM', systemId: string | null }, declaredEvaluator: string, note: string | null, expectedLatestEvaluationId: string | null,
     *   submissionKey: string, fingerprint: string, requestedAt: string, now: () => string, risk: { ok: boolean, bySystem?: Map<string, any> }, sha256Hex: (s: string) => string,
     *   evaluate: (facts: any) => { observations: any[], health: string, counts: any, limitations: string[] }, checksetVersion?: string }} q
     */
    caEvaluate(q) {
      const d = db();
      const s = st();
      const scopeKey = q.scope.systemId ?? 'ENTERPRISE';
      const checksetVersion = q.checksetVersion ?? CA_CHECKSET_VERSION;
      try { d.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
      try {
        const replay = /** @type {any} */ (s.bySubmission.get(q.submissionKey));
        if (replay) { rollback(); return replay.submission_fingerprint === q.fingerprint ? { outcome: 'replayed', evaluationId: String(replay.evaluation_id) } : { outcome: 'submission-conflict' }; }
        if (!s.checkset.get(checksetVersion)) throw new StoreError('INVALID_RECORD');
        const latest = /** @type {any} */ (s.latestOfScope.get(scopeKey));
        const latestId = latest ? String(latest.evaluation_id) : null;
        if (latestId !== q.expectedLatestEvaluationId) { rollback(); return { outcome: 'stale', currentLatestEvaluationId: latestId }; }
        if (q.scope.kind === 'AI_SYSTEM' && !s.sysOne.get(q.scope.systemId)) { rollback(); return { outcome: 'system-not-found' }; }
        const evaluatedAt = q.now();
        const asOf = evaluatedAt.slice(0, 10);
        const bnd = boundary();
        const facts = readFacts(q.scope, q.risk, asOf);
        const result = q.evaluate(facts);
        const health = result.health;
        const observations = health === 'FAILED' ? [] : result.observations;
        if (observations.length > L.observationsPerEvaluation) { rollback(); return { outcome: 'capacity' }; }
        const evaluationId = newId('CAE');
        const obsRows = observations.map((o, i) => ({ observation_id: newId('CAO'), evaluation_id: evaluationId, ordinal: i + 1, check_id: o.checkId, check_version: o.checkVersion, domain: o.domain,
          system_id: o.systemId, subject_type: o.subjectType, subject_id: o.subjectId, category: o.category, applicability: o.applicability, condition: o.condition, rationale: o.rationale,
          limitations: JSON.stringify(o.limitations), health: o.health, identity_key: o.identityKey, fingerprint: o.fingerprint }));
        const srcRows = observations.flatMap((o, i) => o.sources.map((/** @type {any} */ r, /** @type {number} */ j) => ({ observation_id: obsRows[i].observation_id, ordinal: j + 1, source_type: r.sourceType,
          source_area: r.sourceArea, source_module: r.sourceModule, source_id: r.sourceId, source_system_id: r.sourceSystemId, revision_token: r.revisionToken, recorded_state: r.recordedState,
          recorded_label: r.recordedLabel, recorded_at: r.recordedAt, digest: r.digest, digest_kind: r.digestKind, availability: r.availability })));
        const healthRows = SOURCE_AREA_KEYS.map((k) => ({ evaluation_id: evaluationId, source_area: k, module: /** @type {any} */ (SOURCE_AREAS)[k].module, state: facts.areas[k].state,
          records_read: facts.areas[k].recordsRead, detail: facts.areas[k].detail }));
        const evRow = { evaluation_id: evaluationId, scope_kind: q.scope.kind, scope_system_id: q.scope.systemId, scope_key: scopeKey, checkset_version: checksetVersion, method_version: CA_METHOD_VERSION,
          requested_at: q.requestedAt, evaluated_at: evaluatedAt, as_of_date: asOf, declared_evaluator: q.declaredEvaluator, evaluator_identity: IDENTITY_STATE, note: q.note, health,
          systems_in_scope: facts.systemsInScope, systems_evaluated: health === 'FAILED' ? 0 : facts.systemsEvaluated, observation_count: observations.length,
          counts: JSON.stringify(result.counts), limitations: JSON.stringify(health === 'FAILED' ? ['The AI system registry (the population) could not be read; no observation was produced.', ...result.limitations] : result.limitations),
          snapshot_boundary: JSON.stringify(bnd), previous_evaluation_id: latestId,
          observations_sha256: q.sha256Hex(canonicalJson(observations.map((o) => [o.identityKey, o.fingerprint, o.rationale]))), compliance_determination: 'NOT_PERFORMED' };
        const contentSha256 = q.sha256Hex(snapshotDigestDocument(evRow, healthRows, obsRows, srcRows));
        s.insEval.run(...EVAL_COLS.map((c) => /** @type {any} */ (evRow)[c]), contentSha256, q.submissionKey, q.fingerprint);
        for (const h of healthRows) s.insHealth.run(...HEALTH_COLS.map((c) => /** @type {any} */ (h)[c]));
        for (const o of obsRows) s.insObs.run(...OBS_COLS.map((c) => /** @type {any} */ (o)[c]));
        for (const r of srcRows) s.insSrc.run(...SRC_COLS.map((c) => /** @type {any} */ (r)[c]));
        d.exec('COMMIT');
        return { outcome: 'recorded', evaluationId };
      } catch (e) {
        rollback();
        if (e instanceof StoreError) throw e;
        throw new StoreError('WRITE_FAILED');
      }
    },

    /** @param {{ scopeKey: string | null, limit: number, offset: number }} q */
    caListEvaluations({ scopeKey, limit, offset }) {
      const s = st();
      const rows = scopeKey ? s.evalPageScope.all(scopeKey, limit, offset) : s.evalPage.all(limit, offset);
      const total = num(/** @type {any} */ (scopeKey ? s.evalCountScope.get(scopeKey) : s.evalCount.get()).n);
      return { items: rows.map(toEvaluation), total };
    },
    /** @param {string} systemId @param {number} limit */
    caEvaluationsForSystem(systemId, limit) { return st().evalForSystem.all(systemId, systemId, limit).map(toEvaluation); },

    /**
     * One stored snapshot with its source health, a recomputed integrity digest and the current insertion boundary.
     * @param {string} evaluationId @param {(s: string) => string} sha256Hex
     */
    caEvaluationDetail(evaluationId, sha256Hex) {
      const snap = loadSnapshot(evaluationId);
      if (!snap) return null;
      const recomputed = sha256Hex(snapshotDigestDocument(snap.ev, snap.health, snap.obsRows, snap.srcRows));
      const evaluation = toEvaluation(snap.ev);
      const now = boundary();
      const newer = Object.entries(evaluation.snapshotBoundary).filter(([t, n]) => (now[t] ?? 0) > Number(n)).map(([t]) => t);
      return { evaluation, sourceHealth: snap.health.map((h) => ({ sourceArea: String(h.source_area), module: String(h.module), state: String(h.state), recordsRead: num(h.records_read), detail: nStr(h.detail),
          label: /** @type {any} */ (SOURCE_AREAS)[String(h.source_area)]?.label ?? String(h.source_area) })),
        integrity: { storedSha256: evaluation.contentSha256, recomputedSha256: recomputed, matches: recomputed === evaluation.contentSha256, algorithm: 'SHA-256 over the canonical JSON of the stored snapshot rows' },
        boundarySinceEvaluation: { tablesWithNewRecords: newer, note: newer.length ? 'Records were added to these source tables after the evaluation; re-evaluate to include them.' : 'No source table received new records since the evaluation (updates to existing records are shown by source freshness).' },
        areas: areasOf(snap.health) };
    },
    /** All observations of one snapshot (bounded by the per-evaluation capacity). @param {string} evaluationId */
    caSnapshot(evaluationId) {
      const snap = loadSnapshot(evaluationId);
      if (!snap) return null;
      return { evaluation: { ...toEvaluation(snap.ev), areas: areasOf(snap.health) }, observations: assemble(snap), seq: num(snap.ev.seq) };
    },
    /**
     * Filtered page of observations with live source freshness.
     * @param {string} evaluationId @param {{ limit: number, offset: number, filters: Record<string, string | null> }} q @param {(id: string) => { ok: boolean, token?: string | null }} [riskLookup]
     */
    caObservations(evaluationId, q, riskLookup) {
      const snap = loadSnapshot(evaluationId);
      if (!snap) return null;
      const f = q.filters;
      const all = assemble(snap).filter((o) => (!f.systemId || o.systemId === f.systemId) && (!f.category || o.category === f.category) && (!f.domain || o.domain === f.domain)
        && (!f.checkId || o.checkId === f.checkId) && (!f.attention || ATTENTION_CATEGORIES.includes(o.category)));
      const page = all.slice(q.offset, q.offset + q.limit).map((o) => {
        const fr = freshness(o.sources, riskLookup);
        return { ...o, sources: o.sources.map((/** @type {any} */ r, i) => ({ ...r, freshness: fr[i].state, currentRevisionToken: fr[i].currentToken, currentState: fr[i].currentState })) };
      });
      return { items: page, total: all.length };
    },
    /** Flattened source traceability listing with live freshness. @param {string} evaluationId @param {{ limit: number, offset: number, filters: Record<string, string | null> }} q @param {(id: string) => { ok: boolean, token?: string | null }} [riskLookup] */
    caSources(evaluationId, q, riskLookup) {
      const snap = loadSnapshot(evaluationId);
      if (!snap) return null;
      const f = q.filters;
      const rows = assemble(snap).filter((o) => !f.systemId || o.systemId === f.systemId)
        .flatMap((o) => o.sources.map((/** @type {any} */ r) => ({ observationId: o.observationId, checkId: o.checkId, domain: o.domain, systemId: o.systemId, category: o.category, ...r })));
      const page = rows.slice(q.offset, q.offset + q.limit);
      const fr = freshness(page, riskLookup);
      return { items: page.map((r, i) => ({ ...r, freshness: fr[i].state, currentRevisionToken: fr[i].currentToken, currentState: fr[i].currentState })), total: rows.length };
    },
    /** Freshness for arbitrary references (exports). @param {any[]} refs @param {(id: string) => { ok: boolean, token?: string | null }} [riskLookup] */
    caFreshness(refs, riskLookup) { return freshness(refs, riskLookup); },

    /** Live, read-only consolidation of outstanding matters owned by their source modules. @param {{ systemId: string | null }} q @param {string} asOf */
    caOpenConcerns({ systemId }, asOf) {
      const s = st();
      const n = L.openConcernsPerType + 1;
      /** @type {any[]} */
      const items = [];
      /** @type {string[]} */
      const truncated = [];
      /** @param {any[]} rows @param {string} what */
      const cut = (rows, what) => { if (rows.length > L.openConcernsPerType) { truncated.push(`${what}: first ${L.openConcernsPerType} shown.`); return rows.slice(0, L.openConcernsPerType); } return rows; };
      const age = (/** @type {string | null} */ at) => { if (!at) return null; const d = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(String(at).slice(0, 10) + 'T00:00:00Z')) / 86400000); return Number.isFinite(d) ? Math.max(0, d) : null; };
      for (const a of cut(s.ocAlerts.all(systemId, systemId, n), 'Governance alerts')) items.push({ module: 'QW16', recordType: 'GOVERNANCE_ALERT', recordId: a.alert_id, systemId: a.system_id, systemName: a.system_name,
        title: `${a.rule_id}: ${a.title}`, recordedState: `ACTIVE / ${a.acknowledgment}`, severity: a.severity, declaredOwner: null, ownerBasis: `QW11 system owner: ${a.owner}`, openedAt: a.first_detected_at,
        ageDays: age(a.first_detected_at), dueDate: null, dueState: 'NOT_SCHEDULED', link: { target: 'monitoring', systemId: a.system_id, section: null, recordId: a.alert_id } });
      for (const i of cut(s.ocIncidents.all(systemId, systemId, n), 'Incidents')) items.push({ module: 'QW24', recordType: 'INCIDENT', recordId: i.incident_id, systemId: i.system_id, systemName: i.system_name,
        title: i.title, recordedState: i.status, severity: i.severity, declaredOwner: i.assigned_owner, ownerBasis: i.assigned_owner ? 'Declared incident owner (unverified)' : 'No owner declared',
        openedAt: i.created_at, ageDays: age(i.created_at), dueDate: i.triage_due_on, dueState: dueState(i.triage_due_on, asOf), link: { target: 'registered', systemId: i.system_id, section: 'incidents', recordId: i.incident_id } });
      for (const a of cut(s.ocIncActions.all(systemId, systemId, n), 'Incident actions')) items.push({ module: 'QW24', recordType: 'INCIDENT_ACTION', recordId: a.action_id, systemId: a.system_id, systemName: a.system_name,
        title: `${a.action_type} action of ${a.incident_id}: ${String(a.description).slice(0, 120)}`, recordedState: a.status, severity: null, declaredOwner: a.owner, ownerBasis: 'Declared action owner (unverified)',
        openedAt: a.created_at, ageDays: age(a.created_at), dueDate: a.target_date, dueState: dueState(a.target_date, asOf), link: { target: 'registered', systemId: a.system_id, section: 'incidents', recordId: a.incident_id } });
      for (const e of cut(s.ocEscalations.all(systemId, systemId, n), 'Escalations')) items.push({ module: 'QW25', recordType: 'GOM_ESCALATION', recordId: e.escalation_id, systemId: nStr(e.scope_system_id), systemName: nStr(e.system_name),
        title: `${e.concern_type}: ${String(e.concern).slice(0, 120)}`, recordedState: e.status, severity: `priority ${e.priority} (declared)`, declaredOwner: e.declared_owner, ownerBasis: 'Declared escalation owner (unverified)',
        openedAt: e.created_at, ageDays: age(e.created_at), dueDate: e.target_review_date, dueState: dueState(e.target_review_date, asOf), link: { target: 'operating', systemId: nStr(e.scope_system_id), section: null, recordId: e.escalation_id } });
      for (const a of cut(s.ocGomActions.all(systemId, systemId, n), 'Follow-up actions')) items.push({ module: 'QW25', recordType: 'GOM_ACTION', recordId: a.action_id, systemId: nStr(a.scope_system_id), systemName: nStr(a.system_name),
        title: String(a.description).slice(0, 160), recordedState: a.status, severity: null, declaredOwner: a.declared_owner, ownerBasis: 'Declared action owner (unverified)',
        openedAt: a.created_at, ageDays: age(a.created_at), dueDate: a.due_date, dueState: dueState(a.due_date, asOf), link: { target: 'operating', systemId: nStr(a.scope_system_id), section: null, recordId: a.action_id } });
      for (const r of cut(s.ocReviews.all(systemId, systemId, n), 'Governance reviews')) items.push({ module: 'QW15', recordType: 'GOVERNANCE_REVIEW', recordId: r.review_id, systemId: r.system_id, systemName: r.system_name,
        title: r.title, recordedState: `${r.status} — awaiting a recorded decision`, severity: null, declaredOwner: null, ownerBasis: 'No owner field on QW15 reviews', openedAt: r.requested_at, ageDays: age(r.requested_at),
        dueDate: null, dueState: 'NOT_SCHEDULED', link: { target: 'registered', systemId: r.system_id, section: 'reviews', recordId: r.review_id } });
      for (const a of cut(s.ocSuppliers.all(systemId, systemId, n), 'Supplier assessments')) items.push({ module: 'QW22', recordType: 'THIRD_PARTY_ASSESSMENT', recordId: a.assessment_id, systemId: a.system_id, systemName: a.system_name,
        title: `Supplier assessment of dependency ${a.dependency_id}`, recordedState: a.review_disposition, severity: null, declaredOwner: null, ownerBasis: 'No owner field on QW22 assessments', openedAt: a.created_at,
        ageDays: age(a.created_at), dueDate: a.next_reassessment_date, dueState: dueState(a.next_reassessment_date, asOf), link: { target: 'registered', systemId: a.system_id, section: 'thirdPartyRisk', recordId: a.dependency_id } });
      /** @type {Record<string, number>} */
      const byModule = {};
      for (const i of items) byModule[i.module] = (byModule[i.module] ?? 0) + 1;
      return { items, total: items.length, byModule, truncated };
    },
  };
}
