/**
 * QUICKWIN-21 — AI lineage & AI-BOM persistence inside the AI system REGISTRY SQLite database.
 *
 * Additive tables only (no existing table is altered or written). Discovery is READ-ONLY: QW10–QW20 records are read
 * through fixed SELECT statements inside one read transaction and never modified; discovered components and
 * relationships are only persisted as part of an immutable AI-BOM snapshot.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), the system
 *     (exists, not retired), every endpoint / evidence reference (same system) and any expected revision; any failure
 *     rolls everything back;
 *   - component / relationship revisions, snapshots, snapshot rows and submission keys are never updated or deleted,
 *     pointer identities never change and nothing is ever deleted (triggers refuse it — defence in depth, not
 *     tamper-proofing);
 *   - the schema refuses an internal-record provenance on a user record, a "resolved" state on an external declaration
 *     and a snapshot digest that is not 64 hex characters;
 *   - a source that cannot be read (or is truncated) is reported as such — never interpreted as an empty source.
 */
import { createHash } from 'node:crypto';
import {
  COMPONENT_CATEGORIES, RELATIONSHIP_TYPES, DISCOVERY_ONLY_TYPES, REFERENCE_KINDS, RECORD_STATUSES, DECLARABLE_PROVENANCE, REFERENCE_STATES, RELATIONSHIP_EVENT_TYPES, COMPLETENESS, SOURCE_AVAILABILITY,
  INTERNAL_REFERENCE_PREFIXES, REGISTRY_SUBSYSTEMS, LINEAGE_LIMITS as L, METHOD_VERSION, BOM_SCHEMA_VERSION, parseComponentKey, parseInternalReference, systemKey, registeredKey, validateComponentDefinition,
  validateRelationshipAttributes, COMPONENT_KEY_PATTERN,
} from '../contracts/aiLineageContract.mjs';
import { correlationKey } from '../contracts/governanceAlertContract.mjs';
import { buildInventory, buildBomContent, canonicalJson, checkDeclaration, snapshotAlignment, relationshipKey } from '../domain/aiLineage.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const ACTOR = `recorded_by TEXT CHECK (recorded_by IS NULL),
  actor_verification TEXT NOT NULL CHECK (actor_verification = 'unverified')`;
const DECLARABLE_TYPES = RELATIONSHIP_TYPES.filter((t) => !DISCOVERY_ONLY_TYPES.includes(t));
const REGISTERABLE_CATEGORIES = COMPONENT_CATEGORIES.filter((c) => c !== 'AI_SYSTEM');
const HISTORY_TABLES = ['ai_lineage_component_revisions', 'ai_lineage_relationship_revisions', 'ai_lineage_bom_snapshots', 'ai_lineage_bom_components', 'ai_lineage_bom_relationships', 'ai_lineage_bom_sources', 'ai_lineage_submissions'];
const RETAINED = 'AI lineage records are retained unchanged';

export const AI_LINEAGE_TABLES = Object.freeze(['ai_lineage_components', 'ai_lineage_component_revisions', 'ai_lineage_relationships', 'ai_lineage_relationship_revisions', 'ai_lineage_bom_snapshots',
  'ai_lineage_bom_components', 'ai_lineage_bom_relationships', 'ai_lineage_bom_sources', 'ai_lineage_submissions']);

export const AI_LINEAGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS ai_lineage_components (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  component_id         TEXT    NOT NULL UNIQUE CHECK (component_id GLOB 'LCM-[0-9A-F]*' AND length(component_id) = 20),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  category             TEXT    NOT NULL CHECK (category IN (${list(REGISTERABLE_CATEGORIES)})),
  reference_kind       TEXT    NOT NULL CHECK (reference_kind IN (${list(REFERENCE_KINDS)})),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  component_status     TEXT    NOT NULL CHECK (component_status IN (${list(RECORD_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS ai_lineage_components_by_system ON ai_lineage_components (system_id, seq);
CREATE TABLE IF NOT EXISTS ai_lineage_component_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  component_id         TEXT    NOT NULL REFERENCES ai_lineage_components(component_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  category             TEXT    NOT NULL CHECK (category IN (${list(REGISTERABLE_CATEGORIES)})),
  display_name         TEXT    NOT NULL,
  description          TEXT    NOT NULL,
  reference_kind       TEXT    NOT NULL CHECK (reference_kind IN (${list(REFERENCE_KINDS)})),
  source_subsystem     TEXT,
  native_record_id     TEXT,
  declared_version     TEXT,
  declared_provider    TEXT,
  declared_owner       TEXT,
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(DECLARABLE_PROVENANCE)})),
  provenance_description TEXT  NOT NULL,
  component_status     TEXT    NOT NULL CHECK (component_status IN (${list(RECORD_STATUSES)})),
  reference_state_at_record TEXT NOT NULL CHECK (reference_state_at_record IN (${list(REFERENCE_STATES)})),
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (component_id, revision),
  CHECK ((reference_kind = 'INTERNAL_REFERENCE') = (source_subsystem IS NOT NULL AND native_record_id IS NOT NULL)),
  CHECK (reference_kind = 'INTERNAL_REFERENCE' OR (source_subsystem IS NULL AND native_record_id IS NULL)),
  CHECK (reference_kind <> 'EXTERNAL_DECLARED' OR reference_state_at_record = 'DECLARED_EXTERNAL_RECORD'),
  CHECK (reference_kind <> 'INTERNAL_REFERENCE' OR reference_state_at_record IN ('RESOLVED_INTERNAL_RECORD','UNRESOLVED_REFERENCE'))
) STRICT;
CREATE TABLE IF NOT EXISTS ai_lineage_relationships (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  relationship_id      TEXT    NOT NULL UNIQUE CHECK (relationship_id GLOB 'LRL-[0-9A-F]*' AND length(relationship_id) = 20),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  relationship_type    TEXT    NOT NULL CHECK (relationship_type IN (${list(DECLARABLE_TYPES)})),
  source_key           TEXT    NOT NULL,
  target_key           TEXT    NOT NULL,
  source_component_id  TEXT    REFERENCES ai_lineage_components(component_id),
  target_component_id  TEXT    REFERENCES ai_lineage_components(component_id),
  target_system_id     TEXT    REFERENCES registered_ai_systems(system_id),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  relationship_status  TEXT    NOT NULL CHECK (relationship_status IN (${list(RECORD_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  CHECK (source_key <> target_key),
  CHECK (target_system_id IS NULL OR (relationship_type = 'DEPENDS_ON' AND target_system_id <> system_id))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS ai_lineage_relationships_one_active ON ai_lineage_relationships (system_id, relationship_type, source_key, target_key) WHERE relationship_status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS ai_lineage_relationships_by_target_system ON ai_lineage_relationships (target_system_id) WHERE target_system_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS ai_lineage_relationship_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  relationship_id      TEXT    NOT NULL REFERENCES ai_lineage_relationships(relationship_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(RELATIONSHIP_EVENT_TYPES)})),
  source_revision      INTEGER CHECK (source_revision IS NULL OR source_revision >= 1),
  target_revision      INTEGER CHECK (target_revision IS NULL OR target_revision >= 1),
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(DECLARABLE_PROVENANCE)})),
  provenance_description TEXT  NOT NULL,
  mandatory            INTEGER NOT NULL CHECK (mandatory IN (0, 1)),
  evidence_id          TEXT    REFERENCES evidence_records(evidence_id),
  relationship_status  TEXT    NOT NULL CHECK (relationship_status IN (${list(RECORD_STATUSES)})),
  contradictions       TEXT    NOT NULL,
  cycle                TEXT,
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (relationship_id, revision),
  CHECK ((event_type = 'DECLARED') = (revision = 1)),
  CHECK ((event_type = 'RETIRED') = (relationship_status = 'RETIRED_RECORDED'))
) STRICT;
CREATE TABLE IF NOT EXISTS ai_lineage_bom_snapshots (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  snapshot_id          TEXT    NOT NULL UNIQUE CHECK (snapshot_id GLOB 'LBS-[0-9A-F]*' AND length(snapshot_id) = 20),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  snapshot_version     INTEGER NOT NULL CHECK (snapshot_version >= 1),
  label                TEXT    NOT NULL,
  purpose              TEXT,
  schema_version       TEXT    NOT NULL,
  method_version       TEXT    NOT NULL,
  content              TEXT    NOT NULL,
  content_sha256       TEXT    NOT NULL CHECK (length(content_sha256) = 64 AND content_sha256 NOT GLOB '*[^0-9a-f]*'),
  completeness         TEXT    NOT NULL CHECK (completeness IN (${list(COMPLETENESS)})),
  incomplete_reasons   TEXT    NOT NULL,
  component_count      INTEGER NOT NULL CHECK (component_count >= 0),
  relationship_count   INTEGER NOT NULL CHECK (relationship_count >= 0),
  previous_snapshot_id TEXT    REFERENCES ai_lineage_bom_snapshots(snapshot_id),
  generated_at         TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (system_id, snapshot_version),
  CHECK ((snapshot_version = 1) = (previous_snapshot_id IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS ai_lineage_bom_components (
  snapshot_id          TEXT    NOT NULL REFERENCES ai_lineage_bom_snapshots(snapshot_id),
  component_key        TEXT    NOT NULL,
  category             TEXT    NOT NULL CHECK (category IN (${list(COMPONENT_CATEGORIES)})),
  source_subsystem     TEXT    NOT NULL,
  revision             INTEGER,
  digest               TEXT,
  reference_state      TEXT    NOT NULL CHECK (reference_state IN (${list(REFERENCE_STATES)})),
  origin               TEXT    NOT NULL,
  PRIMARY KEY (snapshot_id, component_key)
) STRICT;
CREATE TABLE IF NOT EXISTS ai_lineage_bom_relationships (
  snapshot_id          TEXT    NOT NULL REFERENCES ai_lineage_bom_snapshots(snapshot_id),
  relationship_key     TEXT    NOT NULL,
  relationship_type    TEXT    NOT NULL CHECK (relationship_type IN (${list(RELATIONSHIP_TYPES)})),
  source_key           TEXT    NOT NULL,
  target_key           TEXT    NOT NULL,
  provenance_types     TEXT    NOT NULL,
  PRIMARY KEY (snapshot_id, relationship_key)
) STRICT;
CREATE TABLE IF NOT EXISTS ai_lineage_bom_sources (
  snapshot_id          TEXT    NOT NULL REFERENCES ai_lineage_bom_snapshots(snapshot_id),
  subsystem            TEXT    NOT NULL,
  availability         TEXT    NOT NULL CHECK (availability IN (${list(SOURCE_AVAILABILITY)})),
  record_count         INTEGER NOT NULL CHECK (record_count >= 0),
  PRIMARY KEY (snapshot_id, subsystem)
) STRICT;
CREATE TABLE IF NOT EXISTS ai_lineage_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS ai_lineage_components_no_delete BEFORE DELETE ON ai_lineage_components BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ai_lineage_relationships_no_delete BEFORE DELETE ON ai_lineage_relationships BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ai_lineage_components_identity BEFORE UPDATE ON ai_lineage_components
  WHEN NEW.component_id IS NOT OLD.component_id OR NEW.system_id IS NOT OLD.system_id OR NEW.category IS NOT OLD.category OR NEW.reference_kind IS NOT OLD.reference_kind
    OR NEW.created_at IS NOT OLD.created_at OR NEW.current_revision <> OLD.current_revision + 1 OR OLD.component_status = 'RETIRED_RECORDED'
  BEGIN SELECT RAISE(ABORT, 'a registered lineage component keeps its identity, moves forward one revision at a time and is never re-activated'); END;
CREATE TRIGGER IF NOT EXISTS ai_lineage_relationships_identity BEFORE UPDATE ON ai_lineage_relationships
  WHEN NEW.relationship_id IS NOT OLD.relationship_id OR NEW.system_id IS NOT OLD.system_id OR NEW.relationship_type IS NOT OLD.relationship_type OR NEW.source_key IS NOT OLD.source_key
    OR NEW.target_key IS NOT OLD.target_key OR NEW.source_component_id IS NOT OLD.source_component_id OR NEW.target_component_id IS NOT OLD.target_component_id
    OR NEW.target_system_id IS NOT OLD.target_system_id OR NEW.created_at IS NOT OLD.created_at OR NEW.current_revision <> OLD.current_revision + 1 OR OLD.relationship_status = 'RETIRED_RECORDED'
  BEGIN SELECT RAISE(ABORT, 'a declared lineage relationship keeps its identity, moves forward one revision at a time and is never re-activated'); END;
${HISTORY_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
`;

/** @param {unknown} s */
const json = (s) => { try { return JSON.parse(String(s)); } catch { return null; } };
const nNum = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : Number(v));
const nStr = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));
const sha256 = (/** @type {string} */ s) => createHash('sha256').update(s, 'utf8').digest('hex');
const clip = (/** @type {unknown} */ s, /** @type {number} */ n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
/** Placeholder key for an identifier recorded without a resolvable record. @param {string} category @param {string} recordedKey */
export const unresolvedKey = (category, recordedKey) => {
  const k = `${category}:unresolved-key:${String(recordedKey).replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 120) || '_'}`;
  return COMPONENT_KEY_PATTERN.test(k) ? k : `${category}:unresolved-key:_`;
};
const identity = Object.freeze({ recordedBy: null, actorVerification: 'unverified', identityStatus: 'UNVERIFIED_LOCAL_ACTOR' });

const CR_COLS = 'r.component_id, r.revision, r.system_id, r.category, r.display_name, r.description, r.reference_kind, r.source_subsystem, r.native_record_id, r.declared_version, r.declared_provider, r.declared_owner, r.provenance_type, r.provenance_description, r.component_status, r.reference_state_at_record, r.change_reason, r.recorded_at';
const RR_COLS = 'v.relationship_id, v.revision, v.system_id, v.event_type, v.source_revision, v.target_revision, v.provenance_type, v.provenance_description, v.mandatory, v.evidence_id, v.relationship_status, v.contradictions, v.cycle, v.change_reason, v.recorded_at';
const SNAP_COLS = 'snapshot_id, system_id, snapshot_version, label, purpose, schema_version, method_version, content_sha256, completeness, incomplete_reasons, component_count, relationship_count, previous_snapshot_id, generated_at';

/**
 * @typedef {{ latest: (systemId: string) => Record<string, any> | null, find: (eventId: string) => Record<string, any> | null }} AssessmentReader
 */

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 *   faults?: { failSubsystems?: Set<string> },
 * }} deps
 */
export function createAiLineageOps({ getDb, isAvailable, rollback, StoreError, faults }) {
  /** @type {Map<string, import('node:sqlite').StatementSync>} */
  const refStatements = new Map();
  // SQL text per statement; each statement is prepared on first use, so one unreadable source table only makes
  // its own discovery part UNAVAILABLE.
  const P = (/** @type {string} */ sql) => sql;
  /** @type {Record<string, string>} */
  const SQL = {
    system: P('SELECT system_id, name, purpose, owner, system_type, domain, lifecycle_stage, revision FROM registered_ai_systems WHERE system_id = ?'),
    // ---- discovery (read-only, bounded: LIMIT n + 1 detects truncation) ----
    mappings: P('SELECT mapping_id, control_id, revision, implementation_status, applicability, assessment_event_id FROM governance_control_mappings WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    evidence: P('SELECT evidence_id, title, category, sha256, status, revision, control_mapping_id, mapping_revision, assessment_event_id FROM evidence_records WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    reviews: P('SELECT review_id, title, review_type, status, outcome, revision FROM governance_reviews WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    driftConfigs: P(`SELECT c.configuration_id, c.current_revision, r.model_name, r.model_version FROM drift_monitoring_configurations c
      JOIN drift_monitoring_configuration_revisions r ON r.configuration_id = c.configuration_id AND r.revision = c.current_revision WHERE c.system_id = ? ORDER BY c.seq ASC LIMIT ?`),
    driftBaselines: P('SELECT baseline_id, configuration_id, configuration_revision, baseline_version, model_version, source_sha256, row_count, label FROM drift_reference_baselines WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    driftWindows: P('SELECT evaluation_id, configuration_id, configuration_revision, baseline_id, model_version, window_start, window_end, source_sha256, overall_status FROM drift_monitoring_windows WHERE system_id = ? AND evaluation_id IS NOT NULL ORDER BY seq ASC LIMIT ?'),
    perfConfigs: P(`SELECT c.configuration_id, c.current_revision, r.model_name, r.model_version, r.task_type FROM performance_monitoring_configurations c
      JOIN performance_configuration_revisions r ON r.configuration_id = c.configuration_id AND r.revision = c.current_revision WHERE c.system_id = ? ORDER BY c.seq ASC LIMIT ?`),
    perfReferences: P('SELECT reference_id, configuration_id, configuration_revision, reference_version, model_version, source_sha256, record_count, label FROM performance_references WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    perfWindows: P('SELECT evaluation_id, configuration_id, configuration_revision, reference_id, model_version, period_start, period_end, source_sha256, overall_status FROM performance_evaluation_windows WHERE system_id = ? AND evaluation_id IS NOT NULL ORDER BY seq ASC LIMIT ?'),
    llmConfigs: P(`SELECT c.configuration_id, c.current_revision, r.application_type, r.application_name, r.model_provider, r.model_name, r.model_version FROM llm_rag_configurations c
      JOIN llm_rag_configuration_revisions r ON r.configuration_id = c.configuration_id AND r.revision = c.current_revision WHERE c.system_id = ? ORDER BY c.seq ASC LIMIT ?`),
    llmPrompts: P(`SELECT t.prompt_template_id, t.configuration_id, t.name, t.current_revision, r.content_sha256 FROM llm_rag_prompt_templates t
      JOIN llm_rag_prompt_revisions r ON r.prompt_template_id = t.prompt_template_id AND r.revision = t.current_revision WHERE t.system_id = ? ORDER BY t.seq ASC LIMIT ?`),
    llmSources: P('SELECT knowledge_source_id, configuration_id, source_key, title, trust_state FROM llm_rag_knowledge_sources WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    llmDocuments: P(`SELECT d.document_id, d.knowledge_source_id, d.configuration_id, d.current_revision, r.title, r.content_sha256 FROM llm_rag_documents d
      JOIN llm_rag_document_revisions r ON r.document_id = d.document_id AND r.revision = d.current_revision WHERE d.system_id = ? ORDER BY d.seq ASC LIMIT ?`),
    llmSnapshots: P('SELECT snapshot_id, configuration_id, label, snapshot_sha256, document_count FROM llm_rag_snapshots WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    llmSnapshotDocs: P(`SELECT sd.snapshot_id, sd.document_id, sd.document_revision FROM llm_rag_snapshot_documents sd JOIN llm_rag_snapshots s ON s.snapshot_id = sd.snapshot_id
      WHERE s.system_id = ? ORDER BY s.seq ASC, sd.document_id ASC LIMIT ?`),
    llmSuites: P(`SELECT s.suite_id, s.configuration_id, s.name, s.current_revision, r.knowledge_snapshot_id FROM llm_rag_suites s
      JOIN llm_rag_suite_revisions r ON r.suite_id = s.suite_id AND r.revision = s.current_revision WHERE s.system_id = ? ORDER BY s.seq ASC LIMIT ?`),
    llmEvals: P(`SELECT evaluation_id, configuration_id, configuration_revision, suite_id, suite_revision, prompt_template_id, prompt_revision, knowledge_snapshot_id, role, overall_status, source_sha256
      FROM llm_rag_evaluations WHERE system_id = ? ORDER BY seq ASC LIMIT ?`),
    agents: P(`SELECT a.agent_id, a.agent_key, a.current_revision, r.agent_type, r.configuration_status, r.instructions_sha256, r.policy_id, r.llm_configuration_id FROM agent_rt_agents a
      JOIN agent_rt_agent_revisions r ON r.agent_id = a.agent_id AND r.revision = a.current_revision WHERE a.system_id = ? ORDER BY a.seq ASC LIMIT ?`),
    agentTools: P(`SELECT t.agent_id, t.tool_id FROM agent_rt_agent_tools t JOIN agent_rt_agents a ON a.agent_id = t.agent_id AND t.agent_revision = a.current_revision
      WHERE a.system_id = ? ORDER BY a.seq ASC, t.tool_id ASC LIMIT ?`),
    tools: P(`SELECT t.tool_id, t.tool_key, t.current_revision, r.category, r.access_class, r.tool_status FROM agent_rt_tools t
      JOIN agent_rt_tool_revisions r ON r.tool_id = t.tool_id AND r.revision = t.current_revision WHERE t.system_id = ? ORDER BY t.seq ASC LIMIT ?`),
    policies: P(`SELECT p.policy_id, p.name_key, p.current_revision, r.definition_sha256 FROM agent_rt_policies p
      JOIN agent_rt_policy_revisions r ON r.policy_id = p.policy_id AND r.revision = p.current_revision WHERE p.system_id = ? ORDER BY p.seq ASC LIMIT ?`),
    delegations: P(`SELECT d.policy_id, d.from_agent_id, d.to_agent_id FROM agent_rt_delegation_permissions d JOIN agent_rt_policies p ON p.policy_id = d.policy_id AND d.policy_revision = p.current_revision
      WHERE p.system_id = ? ORDER BY p.seq ASC, d.from_agent_id ASC, d.to_agent_id ASC LIMIT ?`),
    runs: P('SELECT run_id, agent_id, agent_revision, policy_id, policy_revision, source_run_id, role, evaluation_id FROM agent_rt_runs WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    runTools: P('SELECT DISTINCT run_id, tool_key, tool_id FROM agent_rt_events WHERE system_id = ? AND tool_key IS NOT NULL ORDER BY run_id ASC, tool_key ASC LIMIT ?'),
    runAgents: P('SELECT DISTINCT run_id, agent_key FROM agent_rt_events WHERE system_id = ? AND agent_id IS NULL ORDER BY run_id ASC, agent_key ASC LIMIT ?'),
    agentEvals: P('SELECT evaluation_id, run_id, role, overall_outcome, trace_state, events_sha256 FROM agent_rt_evaluations WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
    // ---- lineage registry ----
    componentsFor: P(`SELECT c.component_id, c.system_id, c.category, c.reference_kind, c.current_revision, c.component_status, c.created_at, c.updated_at, ${CR_COLS}
      FROM ai_lineage_components c JOIN ai_lineage_component_revisions r ON r.component_id = c.component_id AND r.revision = c.current_revision WHERE c.system_id = ? ORDER BY c.seq ASC LIMIT ?`),
    componentCount: P('SELECT COUNT(*) AS n FROM ai_lineage_components WHERE system_id = ?'),
    componentById: P(`SELECT c.component_id, c.system_id, c.category, c.reference_kind, c.current_revision, c.component_status, c.created_at, c.updated_at, ${CR_COLS}
      FROM ai_lineage_components c JOIN ai_lineage_component_revisions r ON r.component_id = c.component_id AND r.revision = c.current_revision WHERE c.component_id = ?`),
    componentRevisions: P(`SELECT ${CR_COLS} FROM ai_lineage_component_revisions r WHERE r.component_id = ? ORDER BY r.revision DESC LIMIT ?`),
    componentInsert: P('INSERT INTO ai_lineage_components (component_id, system_id, category, reference_kind, current_revision, component_status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)'),
    componentBump: P('UPDATE ai_lineage_components SET current_revision = current_revision + 1, component_status = ?, updated_at = ? WHERE component_id = ? AND current_revision = ?'),
    componentRevisionInsert: P(`INSERT INTO ai_lineage_component_revisions (component_id, revision, system_id, category, display_name, description, reference_kind, source_subsystem, native_record_id, declared_version,
      declared_provider, declared_owner, provenance_type, provenance_description, component_status, reference_state_at_record, change_reason, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
    relationshipsFor: P(`SELECT p.relationship_id, p.system_id AS owner_system_id, p.relationship_type, p.source_key, p.target_key, p.source_component_id, p.target_component_id, p.target_system_id, p.current_revision,
      p.relationship_status AS pointer_status, p.created_at, p.updated_at, ${RR_COLS} FROM ai_lineage_relationships p
      JOIN ai_lineage_relationship_revisions v ON v.relationship_id = p.relationship_id AND v.revision = p.current_revision WHERE p.system_id = ? ORDER BY p.seq ASC LIMIT ?`),
    relationshipCount: P('SELECT COUNT(*) AS n FROM ai_lineage_relationships WHERE system_id = ?'),
    activeRelationshipCount: P("SELECT COUNT(*) AS n FROM ai_lineage_relationships WHERE system_id = ? AND relationship_status = 'ACTIVE'"),
    incomingFor: P(`SELECT p.relationship_id, p.system_id AS owner_system_id, p.relationship_type, p.source_key, p.target_key, p.source_component_id, p.target_component_id, p.target_system_id, p.current_revision,
      p.relationship_status AS pointer_status, p.created_at, p.updated_at, ${RR_COLS} FROM ai_lineage_relationships p
      JOIN ai_lineage_relationship_revisions v ON v.relationship_id = p.relationship_id AND v.revision = p.current_revision
      WHERE p.target_system_id = ? AND p.relationship_status = 'ACTIVE' ORDER BY p.seq ASC LIMIT ?`),
    relationshipById: P(`SELECT p.relationship_id, p.system_id AS owner_system_id, p.relationship_type, p.source_key, p.target_key, p.source_component_id, p.target_component_id, p.target_system_id, p.current_revision,
      p.relationship_status AS pointer_status, p.created_at, p.updated_at, ${RR_COLS} FROM ai_lineage_relationships p
      JOIN ai_lineage_relationship_revisions v ON v.relationship_id = p.relationship_id AND v.revision = p.current_revision WHERE p.relationship_id = ?`),
    relationshipRevisions: P(`SELECT ${RR_COLS} FROM ai_lineage_relationship_revisions v WHERE v.relationship_id = ? ORDER BY v.revision DESC LIMIT ?`),
    relationshipInsert: P(`INSERT INTO ai_lineage_relationships (relationship_id, system_id, relationship_type, source_key, target_key, source_component_id, target_component_id, target_system_id, current_revision,
      relationship_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'ACTIVE', ?, ?)`),
    relationshipBump: P('UPDATE ai_lineage_relationships SET current_revision = current_revision + 1, relationship_status = ?, updated_at = ? WHERE relationship_id = ? AND current_revision = ?'),
    relationshipRevisionInsert: P(`INSERT INTO ai_lineage_relationship_revisions (relationship_id, revision, system_id, event_type, source_revision, target_revision, provenance_type, provenance_description, mandatory,
      evidence_id, relationship_status, contradictions, cycle, change_reason, recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
    systemName: P('SELECT system_id, name, lifecycle_stage FROM registered_ai_systems WHERE system_id = ?'),
    evidenceById: P('SELECT evidence_id, system_id, status, title FROM evidence_records WHERE evidence_id = ?'),
    // ---- snapshots ----
    snapshotsFor: P(`SELECT ${SNAP_COLS} FROM ai_lineage_bom_snapshots WHERE system_id = ? ORDER BY snapshot_version DESC LIMIT ?`),
    snapshotCount: P('SELECT COUNT(*) AS n FROM ai_lineage_bom_snapshots WHERE system_id = ?'),
    snapshotLatest: P(`SELECT ${SNAP_COLS} FROM ai_lineage_bom_snapshots WHERE system_id = ? ORDER BY snapshot_version DESC LIMIT 1`),
    snapshotLatestComplete: P(`SELECT ${SNAP_COLS}, content FROM ai_lineage_bom_snapshots WHERE system_id = ? AND completeness = 'COMPLETE' AND method_version = ? AND schema_version = ? ORDER BY snapshot_version DESC LIMIT 1`),
    snapshotById: P(`SELECT ${SNAP_COLS}, content FROM ai_lineage_bom_snapshots WHERE snapshot_id = ?`),
    snapshotMetaById: P(`SELECT ${SNAP_COLS} FROM ai_lineage_bom_snapshots WHERE snapshot_id = ?`),
    snapshotInsert: P(`INSERT INTO ai_lineage_bom_snapshots (snapshot_id, system_id, snapshot_version, label, purpose, schema_version, method_version, content, content_sha256, completeness, incomplete_reasons,
      component_count, relationship_count, previous_snapshot_id, generated_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`),
    snapshotComponentInsert: P('INSERT INTO ai_lineage_bom_components (snapshot_id, component_key, category, source_subsystem, revision, digest, reference_state, origin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    snapshotRelationshipInsert: P('INSERT INTO ai_lineage_bom_relationships (snapshot_id, relationship_key, relationship_type, source_key, target_key, provenance_types) VALUES (?, ?, ?, ?, ?, ?)'),
    snapshotSourceInsert: P('INSERT INTO ai_lineage_bom_sources (snapshot_id, subsystem, availability, record_count) VALUES (?, ?, ?, ?)'),
    // ---- alerts (read-only) ----
    alertsFor: P(`SELECT alert_id, rule_id, severity, category, source_type, source_record_id, title, context, condition_state, acknowledgment, evaluation_result, occurrence, first_detected_at, updated_at
      FROM governance_alerts WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
    alertActive: P("SELECT 1 AS present FROM governance_alerts WHERE correlation_key = ? AND condition_state = 'ACTIVE'"),
    submission: P('SELECT submission_key, kind, system_id, fingerprint, record_id FROM ai_lineage_submissions WHERE submission_key = ?'),
    submissionInsert: P('INSERT INTO ai_lineage_submissions (submission_key, kind, system_id, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)'),
  };
  /** @type {Map<string, import('node:sqlite').StatementSync>} */
  const cache = new Map();
  /** @type {import('node:sqlite').DatabaseSync | null} */
  let cachedFor = null;
  const statements = /** @type {Record<string, import('node:sqlite').StatementSync>} */ (new Proxy({}, { get: (_t, name) => {
    const key = String(name);
    if (!cache.has(key)) cache.set(key, /** @type {import('node:sqlite').DatabaseSync} */ (getDb()).prepare(SQL[key]));
    return cache.get(key);
  } }));
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (cachedFor !== db) { cache.clear(); refStatements.clear(); cachedFor = db; }
    return statements;
  };
  /** Fixed per-prefix statement: table / column come from the frozen contract map, never from input. @param {string} prefix */
  const refStatement = (prefix) => {
    if (!refStatements.has(prefix)) {
      const def = /** @type {Record<string, any>} */ (INTERNAL_REFERENCE_PREFIXES)[prefix];
      refStatements.set(prefix, /** @type {import('node:sqlite').DatabaseSync} */ (getDb()).prepare(`SELECT system_id FROM ${def.table} WHERE ${def.column} = ?`));
    }
    return /** @type {import('node:sqlite').StatementSync} */ (refStatements.get(prefix));
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);

  // ---- discovery --------------------------------------------------------------------------------------------
  const M = L.discoveryRowsMax;
  /**
   * One discovery part: every read is bounded; any error ⇒ UNAVAILABLE (never "empty"); more rows than the bound ⇒ TRUNCATED.
   * @param {string} subsystem @param {(rows: (name: string, ...args: any[]) => any[], c: (x: any) => void, r: (x: any) => void) => void} fn
   */
  const part = (subsystem, fn) => {
    /** @type {any[]} */ const components = [];
    /** @type {any[]} */ const relationships = [];
    let truncated = false, count = 0;
    try {
      if (faults?.failSubsystems?.has(subsystem)) throw new Error('injected discovery failure');
      fn((name, ...args) => { const rows = st()[name].all(...args, M + 1); if (rows.length > M) { truncated = true; rows.length = M; } count += rows.length; return rows; }, (x) => components.push(x), (x) => relationships.push(x));
    } catch { return { subsystem, availability: /** @type {const} */ ('UNAVAILABLE'), recordCount: 0, components: [], relationships: [] }; }
    return { subsystem, availability: truncated ? /** @type {const} */ ('TRUNCATED') : /** @type {const} */ ('AVAILABLE'), recordCount: count || components.length, components, relationships };
  };
  /** @param {string} systemId @param {string} sub @returns {(category: string, id: string, name: string, extra?: Record<string, any>) => any} */
  const compOf = (systemId, sub) => (category, id, name, extra = {}) => ({ componentKey: `${category}:${id}`, systemId, category, displayName: clip(name, 160), sourceSubsystem: sub, nativeRecordId: id,
    revision: extra.revision ?? null, digest: extra.digest ?? null, referenceState: 'RESOLVED_INTERNAL_RECORD', origin: 'DISCOVERED', provenanceType: 'INTERNAL_RECORD_REFERENCE', status: 'ACTIVE', attributes: extra.attributes ?? {} });
  /** @param {string} sub */
  const relOf = (sub) => (/** @type {string} */ type, /** @type {string} */ sourceKey, /** @type {string} */ targetKey, /** @type {string} */ recordId, /** @type {string} */ description, /** @type {{ sourceRevision?: unknown, targetRevision?: unknown }} */ revs = {}) => ({
    type, sourceKey, targetKey, sourceRevision: nNum(revs.sourceRevision), targetRevision: nNum(revs.targetRevision), provenanceType: 'INTERNAL_RECORD_REFERENCE', provenanceDescription: description, sourceSubsystem: sub, sourceRecordId: recordId });

  /**
   * Live inventory of one system (inside a transaction).
   * @param {string} systemId @param {AssessmentReader | null} assessments null ⇒ the risk-assessment source is reported UNAVAILABLE
   */
  function inventoryFor(systemId, assessments) {
    const sys = /** @type {any} */ (st().system.get(systemId));
    if (!sys) return null;
    const SYS = systemKey(systemId);
    /** @type {Set<string>} */
    const assessmentRefs = new Set();
    const parts = [];
    parts.push(part('AI_SYSTEM_REGISTRY', (_rows, c) => {
      c({ ...compOf(systemId, 'AI_SYSTEM_REGISTRY')('AI_SYSTEM', systemId, String(sys.name), { revision: Number(sys.revision), attributes: { lifecycleStage: String(sys.lifecycle_stage), systemType: String(sys.system_type), domain: String(sys.domain) } }) });
    }));
    parts.push(part('CONTROL_MAPPING', (rows, c, r) => {
      const C = compOf(systemId, 'CONTROL_MAPPING'), R = relOf('CONTROL_MAPPING');
      for (const m of rows('mappings', systemId)) {
        const id = String(m.mapping_id), key = `GOVERNANCE_CONTROL:${id}`;
        c(C('GOVERNANCE_CONTROL', id, `Control mapping ${m.control_id}`, { revision: Number(m.revision), attributes: { controlId: String(m.control_id), implementationStatus: String(m.implementation_status), applicability: String(m.applicability) } }));
        r(R('GOVERNED_BY', SYS, key, id, 'Control mapping recorded for this AI system (QW13).', { targetRevision: m.revision }));
        if (m.assessment_event_id) { assessmentRefs.add(String(m.assessment_event_id)); r(R('REFERENCES_COMPONENT', key, `EVALUATION_RESULT:${m.assessment_event_id}`, id, 'Risk assessment recorded on the control mapping.', { sourceRevision: m.revision })); }
      }
    }));
    parts.push(part('EVIDENCE', (rows, c, r) => {
      const C = compOf(systemId, 'EVIDENCE'), R = relOf('EVIDENCE');
      for (const e of rows('evidence', systemId)) {
        const id = String(e.evidence_id), key = `GOVERNANCE_EVIDENCE:${id}`;
        c(C('GOVERNANCE_EVIDENCE', id, String(e.title), { revision: Number(e.revision), digest: String(e.sha256), attributes: { evidenceStatus: String(e.status), evidenceCategory: String(e.category) } }));
        if (e.control_mapping_id) r(R('SUPPORTED_BY_EVIDENCE', `GOVERNANCE_CONTROL:${e.control_mapping_id}`, key, id, 'Evidence record linked to the control mapping (QW14).', { sourceRevision: e.mapping_revision, targetRevision: e.revision }));
        else r(R('SUPPORTED_BY_EVIDENCE', SYS, key, id, 'Evidence record recorded for this AI system (QW14).', { targetRevision: e.revision }));
        if (e.assessment_event_id) { assessmentRefs.add(String(e.assessment_event_id)); r(R('REFERENCES_COMPONENT', key, `EVALUATION_RESULT:${e.assessment_event_id}`, id, 'Risk assessment recorded on the evidence record.', { sourceRevision: e.revision })); }
      }
    }));
    parts.push(part('GOVERNANCE_REVIEW', (rows, c, r) => {
      const C = compOf(systemId, 'GOVERNANCE_REVIEW'), R = relOf('GOVERNANCE_REVIEW');
      for (const v of rows('reviews', systemId)) {
        const id = String(v.review_id);
        c(C('GOVERNANCE_REVIEW', id, String(v.title), { revision: Number(v.revision), attributes: { reviewType: String(v.review_type), reviewStatus: String(v.status), outcome: nStr(v.outcome) } }));
        r(R('EVALUATED_BY', SYS, `GOVERNANCE_REVIEW:${id}`, id, 'Governance review recorded for this AI system (QW15).', { targetRevision: v.revision }));
      }
    }));
    parts.push(part('DRIFT_MONITORING', (rows, c, r) => {
      const C = compOf(systemId, 'DRIFT_MONITORING'), R = relOf('DRIFT_MONITORING');
      for (const x of rows('driftConfigs', systemId)) {
        const id = String(x.configuration_id);
        c(C('MODEL_CONFIGURATION', id, `Drift monitoring configuration — ${x.model_name} ${x.model_version}`, { revision: Number(x.current_revision), attributes: { modelName: String(x.model_name), modelVersion: String(x.model_version), monitoring: 'DRIFT' } }));
        r(R('REFERENCES_COMPONENT', SYS, `MODEL_CONFIGURATION:${id}`, id, 'Drift monitoring configuration of this AI system (QW17).', { targetRevision: x.current_revision }));
      }
      for (const b of rows('driftBaselines', systemId)) {
        const id = String(b.baseline_id);
        c(C('DATASET', id, `Drift reference baseline v${b.baseline_version} — ${b.label}`, { revision: Number(b.baseline_version), digest: String(b.source_sha256), attributes: { rowCount: Number(b.row_count), modelVersion: String(b.model_version), datasetRole: 'REFERENCE_BASELINE' } }));
        r(R('USES_DATA_SOURCE', `MODEL_CONFIGURATION:${b.configuration_id}`, `DATASET:${id}`, id, 'Reference baseline recorded for the configuration revision.', { sourceRevision: b.configuration_revision, targetRevision: b.baseline_version }));
      }
      for (const w of rows('driftWindows', systemId)) {
        const id = String(w.evaluation_id);
        c(C('EVALUATION_RESULT', id, `Drift evaluation ${String(w.window_start).slice(0, 10)} – ${String(w.window_end).slice(0, 10)}`, { digest: String(w.source_sha256), attributes: { overallStatus: String(w.overall_status), modelVersion: String(w.model_version), evaluationKind: 'DRIFT' } }));
        r(R('PRODUCES_EVALUATION', `MODEL_CONFIGURATION:${w.configuration_id}`, `EVALUATION_RESULT:${id}`, id, 'Drift evaluation recorded against the pinned configuration revision.', { sourceRevision: w.configuration_revision }));
        if (w.baseline_id) r(R('USES_DATA_SOURCE', `EVALUATION_RESULT:${id}`, `DATASET:${w.baseline_id}`, id, 'Baseline pinned by the drift evaluation.'));
      }
    }));
    parts.push(part('PERFORMANCE_MONITORING', (rows, c, r) => {
      const C = compOf(systemId, 'PERFORMANCE_MONITORING'), R = relOf('PERFORMANCE_MONITORING');
      for (const x of rows('perfConfigs', systemId)) {
        const id = String(x.configuration_id);
        c(C('MODEL_CONFIGURATION', id, `Performance monitoring configuration — ${x.model_name} ${x.model_version}`, { revision: Number(x.current_revision), attributes: { modelName: String(x.model_name), modelVersion: String(x.model_version), taskType: String(x.task_type), monitoring: 'PERFORMANCE' } }));
        r(R('REFERENCES_COMPONENT', SYS, `MODEL_CONFIGURATION:${id}`, id, 'Performance monitoring configuration of this AI system (QW18).', { targetRevision: x.current_revision }));
      }
      for (const b of rows('perfReferences', systemId)) {
        const id = String(b.reference_id);
        c(C('DATASET', id, `Performance reference v${b.reference_version} — ${b.label}`, { revision: Number(b.reference_version), digest: String(b.source_sha256), attributes: { recordCount: Number(b.record_count), modelVersion: String(b.model_version), datasetRole: 'PERFORMANCE_REFERENCE' } }));
        r(R('USES_DATA_SOURCE', `MODEL_CONFIGURATION:${b.configuration_id}`, `DATASET:${id}`, id, 'Performance reference recorded for the configuration revision.', { sourceRevision: b.configuration_revision, targetRevision: b.reference_version }));
      }
      for (const w of rows('perfWindows', systemId)) {
        const id = String(w.evaluation_id);
        c(C('EVALUATION_RESULT', id, `Performance evaluation ${String(w.period_start).slice(0, 10)} – ${String(w.period_end).slice(0, 10)}`, { digest: String(w.source_sha256), attributes: { overallStatus: String(w.overall_status), modelVersion: String(w.model_version), evaluationKind: 'PERFORMANCE' } }));
        r(R('PRODUCES_EVALUATION', `MODEL_CONFIGURATION:${w.configuration_id}`, `EVALUATION_RESULT:${id}`, id, 'Performance evaluation recorded against the pinned configuration revision.', { sourceRevision: w.configuration_revision }));
        if (w.reference_id) r(R('USES_DATA_SOURCE', `EVALUATION_RESULT:${id}`, `DATASET:${w.reference_id}`, id, 'Reference pinned by the performance evaluation.'));
      }
    }));
    parts.push(part('LLM_RAG_GOVERNANCE', (rows, c, r) => {
      const C = compOf(systemId, 'LLM_RAG_GOVERNANCE'), R = relOf('LLM_RAG_GOVERNANCE');
      for (const x of rows('llmConfigs', systemId)) {
        const id = String(x.configuration_id);
        c(C('MODEL_CONFIGURATION', id, `${x.application_name} (${x.model_provider} ${x.model_name} ${x.model_version})`, { revision: Number(x.current_revision),
          attributes: { applicationType: String(x.application_type), declaredModelProvider: String(x.model_provider), declaredModelName: String(x.model_name), declaredModelVersion: String(x.model_version), monitoring: 'LLM_RAG' } }));
        r(R('REFERENCES_COMPONENT', SYS, `MODEL_CONFIGURATION:${id}`, id, 'LLM / RAG configuration of this AI system (QW19).', { targetRevision: x.current_revision }));
      }
      for (const p of rows('llmPrompts', systemId)) {
        const id = String(p.prompt_template_id);
        c(C('PROMPT_TEMPLATE', id, String(p.name), { revision: Number(p.current_revision), digest: String(p.content_sha256) }));
        r(R('USES_PROMPT', `MODEL_CONFIGURATION:${p.configuration_id}`, `PROMPT_TEMPLATE:${id}`, id, 'Prompt template recorded for the configuration.', { targetRevision: p.current_revision }));
      }
      for (const k of rows('llmSources', systemId)) {
        const id = String(k.knowledge_source_id);
        c(C('RAG_KNOWLEDGE_SOURCE', id, String(k.title), { attributes: { sourceKey: String(k.source_key), trustState: String(k.trust_state) } }));
        r(R('RETRIEVES_FROM', `MODEL_CONFIGURATION:${k.configuration_id}`, `RAG_KNOWLEDGE_SOURCE:${id}`, id, 'Knowledge source registered for the configuration.'));
      }
      for (const d of rows('llmDocuments', systemId)) {
        const id = String(d.document_id);
        c(C('KNOWLEDGE_DOCUMENT', id, String(d.title), { revision: Number(d.current_revision), digest: String(d.content_sha256) }));
        r(R('CONTAINS', `RAG_KNOWLEDGE_SOURCE:${d.knowledge_source_id}`, `KNOWLEDGE_DOCUMENT:${id}`, id, 'Document recorded in the knowledge source.', { targetRevision: d.current_revision }));
      }
      for (const k of rows('llmSnapshots', systemId)) {
        const id = String(k.snapshot_id);
        c(C('KNOWLEDGE_SNAPSHOT', id, `Knowledge snapshot — ${k.label}`, { digest: String(k.snapshot_sha256), attributes: { documentCount: Number(k.document_count) } }));
        r(R('REFERENCES_COMPONENT', `MODEL_CONFIGURATION:${k.configuration_id}`, `KNOWLEDGE_SNAPSHOT:${id}`, id, 'Knowledge snapshot recorded for the configuration.'));
      }
      for (const d of rows('llmSnapshotDocs', systemId)) r(R('CONTAINS', `KNOWLEDGE_SNAPSHOT:${d.snapshot_id}`, `KNOWLEDGE_DOCUMENT:${d.document_id}`, String(d.snapshot_id), 'Document revision pinned by the knowledge snapshot.', { targetRevision: d.document_revision }));
      for (const u of rows('llmSuites', systemId)) {
        const id = String(u.suite_id);
        c(C('EVALUATION_CONFIGURATION', id, String(u.name), { revision: Number(u.current_revision) }));
        r(R('EVALUATED_BY', `MODEL_CONFIGURATION:${u.configuration_id}`, `EVALUATION_CONFIGURATION:${id}`, id, 'Evaluation suite recorded for the configuration.', { targetRevision: u.current_revision }));
        if (u.knowledge_snapshot_id) r(R('RETRIEVES_FROM', `EVALUATION_CONFIGURATION:${id}`, `KNOWLEDGE_SNAPSHOT:${u.knowledge_snapshot_id}`, id, 'Knowledge snapshot pinned by the current suite revision.', { sourceRevision: u.current_revision }));
      }
      for (const v of rows('llmEvals', systemId)) {
        const id = String(v.evaluation_id), key = `EVALUATION_RESULT:${id}`;
        c(C('EVALUATION_RESULT', id, `LLM / RAG evaluation (${v.role})`, { digest: String(v.source_sha256), attributes: { overallStatus: String(v.overall_status), role: String(v.role), evaluationKind: 'LLM_RAG' } }));
        if (v.suite_id) r(R('PRODUCES_EVALUATION', `EVALUATION_CONFIGURATION:${v.suite_id}`, key, id, 'Evaluation recorded against the pinned suite revision.', { sourceRevision: v.suite_revision }));
        else r(R('PRODUCES_EVALUATION', `MODEL_CONFIGURATION:${v.configuration_id}`, key, id, 'Evaluation recorded against the pinned configuration revision.', { sourceRevision: v.configuration_revision }));
        if (v.prompt_template_id) r(R('USES_PROMPT', key, `PROMPT_TEMPLATE:${v.prompt_template_id}`, id, 'Prompt revision pinned by the evaluation.', { targetRevision: v.prompt_revision }));
        if (v.knowledge_snapshot_id) r(R('RETRIEVES_FROM', key, `KNOWLEDGE_SNAPSHOT:${v.knowledge_snapshot_id}`, id, 'Knowledge snapshot pinned by the evaluation.'));
      }
    }));
    parts.push(part('AGENT_RUNTIME', (rows, c, r) => {
      const C = compOf(systemId, 'AGENT_RUNTIME'), R = relOf('AGENT_RUNTIME');
      for (const a of rows('agents', systemId)) {
        const id = String(a.agent_id), key = `AGENT_CONFIGURATION:${id}`;
        c(C('AGENT_CONFIGURATION', id, `Agent ${a.agent_key}`, { revision: Number(a.current_revision), digest: String(a.instructions_sha256), attributes: { agentKey: String(a.agent_key), agentType: String(a.agent_type), configurationStatus: String(a.configuration_status) } }));
        r(R('REFERENCES_COMPONENT', SYS, key, id, 'Agent registered for this AI system (QW20).', { targetRevision: a.current_revision }));
        if (a.policy_id) r(R('GOVERNED_BY', key, `AGENT_POLICY:${a.policy_id}`, id, 'Policy referenced by the current agent revision.', { sourceRevision: a.current_revision }));
        if (a.llm_configuration_id) r(R('USES_MODEL', key, `MODEL_CONFIGURATION:${a.llm_configuration_id}`, id, 'LLM / RAG configuration referenced by the current agent revision.', { sourceRevision: a.current_revision }));
      }
      for (const t of rows('agentTools', systemId)) r(R('DECLARES_TOOL', `AGENT_CONFIGURATION:${t.agent_id}`, `TOOL_CAPABILITY:${t.tool_id}`, String(t.agent_id), 'Tool allowed by the current agent revision (declared capability, not observed use).'));
      for (const t of rows('tools', systemId)) {
        const id = String(t.tool_id);
        c(C('TOOL_CAPABILITY', id, `Tool ${t.tool_key}`, { revision: Number(t.current_revision), attributes: { toolKey: String(t.tool_key), toolCategory: String(t.category), accessClass: String(t.access_class), toolStatus: String(t.tool_status) } }));
        r(R('REFERENCES_COMPONENT', SYS, `TOOL_CAPABILITY:${id}`, id, 'Tool declared for this AI system (QW20).', { targetRevision: t.current_revision }));
      }
      for (const p of rows('policies', systemId)) {
        const id = String(p.policy_id);
        c(C('AGENT_POLICY', id, `Agent policy ${p.name_key}`, { revision: Number(p.current_revision), digest: String(p.definition_sha256) }));
        r(R('REFERENCES_COMPONENT', SYS, `AGENT_POLICY:${id}`, id, 'Agent policy recorded for this AI system (QW20).', { targetRevision: p.current_revision }));
      }
      for (const d of rows('delegations', systemId)) r(R('DELEGATES_TO', `AGENT_CONFIGURATION:${d.from_agent_id}`, `AGENT_CONFIGURATION:${d.to_agent_id}`, String(d.policy_id), 'Delegation permitted by the current policy revision (permission, not observed delegation).'));
      for (const x of rows('runs', systemId)) {
        const id = String(x.run_id), key = `EXECUTION_RUN:${id}`;
        c(C('EXECUTION_RUN', id, `Recorded run ${x.source_run_id}`, { attributes: { sourceRunId: String(x.source_run_id), role: String(x.role), pinnedAgentRevision: Number(x.agent_revision) } }));
        r(R('REFERENCES_COMPONENT', key, `AGENT_CONFIGURATION:${x.agent_id}`, id, 'Agent revision pinned by the recorded run.', { targetRevision: x.agent_revision }));
        if (x.policy_id) r(R('GOVERNED_BY', key, `AGENT_POLICY:${x.policy_id}`, id, 'Policy revision pinned by the recorded run.', { targetRevision: x.policy_revision }));
        if (x.evaluation_id) r(R('EVALUATED_BY', key, `EVALUATION_RESULT:${x.evaluation_id}`, id, 'Retrospective evaluation of the recorded run.'));
      }
      for (const t of rows('runTools', systemId)) {
        const target = t.tool_id ? `TOOL_CAPABILITY:${t.tool_id}` : unresolvedKey('TOOL_CAPABILITY', String(t.tool_key));
        r(R('INVOKES_TOOL', `EXECUTION_RUN:${t.run_id}`, target, String(t.run_id), t.tool_id ? 'Tool call reported in the recorded trace (reported, not independently observed).' : `Tool key "${clip(t.tool_key, 64)}" reported in the trace has no registered tool.`));
      }
      for (const t of rows('runAgents', systemId)) r(R('REFERENCES_COMPONENT', `EXECUTION_RUN:${t.run_id}`, unresolvedKey('AGENT_CONFIGURATION', String(t.agent_key)), String(t.run_id), `Agent key "${clip(t.agent_key, 64)}" reported in the trace has no registered agent.`));
      for (const v of rows('agentEvals', systemId)) {
        const id = String(v.evaluation_id);
        c(C('EVALUATION_RESULT', id, `Agent runtime evaluation (${v.role})`, { digest: String(v.events_sha256), attributes: { overallOutcome: String(v.overall_outcome), traceState: String(v.trace_state), evaluationKind: 'AGENT_RUNTIME' } }));
      }
    }));
    // Risk assessments live in the separate assessment-history store (read through the injected reader).
    parts.push(part('RISK_ASSESSMENT', (_rows, c, r) => {
      if (!assessments) throw new Error('assessment history not read');
      const C = compOf(systemId, 'RISK_ASSESSMENT'), R = relOf('RISK_ASSESSMENT');
      const latest = assessments.latest(systemId);
      const ids = [...assessmentRefs].sort();
      if (latest) ids.unshift(String(latest.eventId));
      const unique = [...new Set(ids)];
      if (unique.length > L.referencedAssessmentsMax) throw new Error('too many referenced assessments');
      for (const id of unique) {
        const a = latest && latest.eventId === id ? latest : assessments.find(id);
        if (!a || (a.aiSystemId && a.aiSystemId !== systemId)) continue;
        c(C('EVALUATION_RESULT', id, `Risk assessment ${String(a.recordedAt).slice(0, 10)} — ${a.decision}`, { attributes: { decision: String(a.decision), policyVersion: String(a.policyVersion), evaluationKind: 'RISK_ASSESSMENT' } }));
      }
      if (latest) r(R('EVALUATED_BY', SYS, `EVALUATION_RESULT:${latest.eventId}`, String(latest.eventId), 'Latest registered-system risk assessment (decided by the trusted backend; not changed here).'));
    }));

    // ---- user-registered components and declared relationships ----
    const regRows = st().componentsFor.all(systemId, L.registeredComponentsPerSystemMax + 1);
    if (regRows.length > L.registeredComponentsPerSystemMax) throw new StoreError('UNAVAILABLE');
    const unavailable = new Set(parts.filter((p) => p.availability !== 'AVAILABLE').map((p) => p.subsystem));
    const components = regRows.map((row) => registeredComponent(row, unavailable));
    const relationships = [];
    for (const c of components) if (c.referenceKind === 'INTERNAL_REFERENCE' && c.referenceState !== 'INVALID_REFERENCE') {
      relationships.push({ type: 'REFERENCES_COMPONENT', sourceKey: c.componentKey, targetKey: `${c.category}:${c.referencedRecordId}`, sourceRevision: c.revision, targetRevision: null, provenanceType: c.provenanceType,
        provenanceDescription: 'Internal record identifier recorded on the registered component (user-supplied reference; existence checked, meaning not verified).', sourceSubsystem: 'AI_LINEAGE_REGISTRY', sourceRecordId: c.componentId });
    }
    const relRows = st().relationshipsFor.all(systemId, L.relationshipsPerSystemMax * 4 + 1).filter((x) => String(x.pointer_status) === 'ACTIVE');
    for (const x of relRows) relationships.push(declaredForInventory(x));
    const incoming = st().incomingFor.all(systemId, L.relationshipsPerSystemMax + 1).map(declaredForInventory);
    /** @type {Map<string, { name: string, exists: boolean }>} */
    const crossSystems = new Map();
    for (const x of [...relRows.filter((y) => y.target_system_id), ...st().incomingFor.all(systemId, L.relationshipsPerSystemMax + 1)]) {
      const other = String(x.target_system_id) === systemId ? String(x.owner_system_id) : String(x.target_system_id);
      const o = /** @type {any} */ (st().systemName.get(other));
      crossSystems.set(other, { name: o ? String(o.name) : other, exists: !!o });
    }
    const inv = buildInventory({ systemId, parts, registered: { components, relationships, incoming }, crossSystems });
    return { system: sys, inv };
  }

  /** @param {any} x */
  const declaredForInventory = (x) => ({ type: String(x.relationship_type), sourceKey: String(x.source_key), targetKey: String(x.target_key), sourceRevision: nNum(x.source_revision), targetRevision: nNum(x.target_revision),
    provenanceType: String(x.provenance_type), provenanceDescription: String(x.provenance_description), sourceSubsystem: 'AI_LINEAGE_REGISTRY', sourceRecordId: String(x.relationship_id), relationshipIds: [String(x.relationship_id)],
    mandatory: Number(x.mandatory) === 1, evidenceId: nStr(x.evidence_id), crossSystem: x.target_system_id !== null });

  /** Live resolution of an internal reference. @param {string} systemId @param {string} nativeId @param {Set<string>} unavailable */
  function resolveReference(systemId, nativeId, unavailable) {
    const ref = parseInternalReference(nativeId);
    if (!ref.ok) return 'INVALID_REFERENCE';
    if (unavailable.has(ref.subsystem)) return 'SOURCE_UNAVAILABLE';
    let row;
    try { row = /** @type {any} */ (refStatement(ref.prefix).get(nativeId)); } catch { return 'SOURCE_UNAVAILABLE'; }
    if (!row) return 'UNRESOLVED_REFERENCE';
    return String(row.system_id) === systemId ? 'RESOLVED_INTERNAL_RECORD' : 'INVALID_REFERENCE';
  }
  /** @param {any} row @param {Set<string>} unavailable */
  function registeredComponent(row, unavailable) {
    const id = String(row.component_id), systemId = String(row.system_id), kind = String(row.reference_kind), category = String(row.category);
    const native = nStr(row.native_record_id);
    const state = kind === 'EXTERNAL_DECLARED' ? 'DECLARED_EXTERNAL_RECORD' : resolveReference(systemId, /** @type {string} */ (native), unavailable);
    return { componentKey: registeredKey(id), componentId: id, systemId, category, displayName: String(row.display_name), description: String(row.description), sourceSubsystem: 'AI_LINEAGE_REGISTRY',
      nativeRecordId: null, revision: Number(row.current_revision), digest: null, referenceState: state, origin: 'USER_REGISTERED', provenanceType: String(row.provenance_type), status: String(row.component_status),
      referenceKind: kind, declaredOwner: nStr(row.declared_owner), declaredProvider: nStr(row.declared_provider), declaredVersion: nStr(row.declared_version), referencedSubsystem: nStr(row.source_subsystem),
      referencedRecordId: native, resolvedComponentKey: state === 'RESOLVED_INTERNAL_RECORD' ? `${category}:${native}` : null,
      attributes: { provenanceDescription: String(row.provenance_description) } };
  }
  /** API view of a registered component record. @param {any} row @param {Set<string>} [unavailable] */
  const componentRecord = (row, unavailable = new Set()) => {
    const live = registeredComponent(row, unavailable);
    return { componentId: live.componentId, componentKey: live.componentKey, systemId: live.systemId, category: live.category, referenceKind: live.referenceKind, currentRevision: live.revision, status: live.status,
      displayName: live.displayName, description: live.description, referencedSubsystem: live.referencedSubsystem, nativeRecordId: live.referencedRecordId, declaredVersion: live.declaredVersion,
      declaredProvider: live.declaredProvider, declaredOwner: live.declaredOwner, provenanceType: live.provenanceType, provenanceDescription: String(row.provenance_description),
      referenceState: live.referenceState, referenceStateAtRecord: String(row.reference_state_at_record), resolvedComponentKey: live.resolvedComponentKey,
      dependencyEvidence: 'NOT_VERIFIED', createdAt: String(row.created_at), updatedAt: String(row.updated_at), ...identity };
  };
  /** @param {any} r */
  const componentRevision = (r) => ({ componentId: String(r.component_id), revision: Number(r.revision), displayName: String(r.display_name), description: String(r.description), referenceKind: String(r.reference_kind),
    referencedSubsystem: nStr(r.source_subsystem), nativeRecordId: nStr(r.native_record_id), declaredVersion: nStr(r.declared_version), declaredProvider: nStr(r.declared_provider), declaredOwner: nStr(r.declared_owner),
    provenanceType: String(r.provenance_type), provenanceDescription: String(r.provenance_description), status: String(r.component_status), referenceStateAtRecord: String(r.reference_state_at_record),
    changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), recordedBy: null, actorVerification: 'unverified' });
  /** API view of a declared relationship record. @param {any} x */
  const relationshipRecord = (x) => ({ relationshipId: String(x.relationship_id), systemId: String(x.owner_system_id), relationshipType: String(x.relationship_type), sourceKey: String(x.source_key), targetKey: String(x.target_key),
    relationshipKey: relationshipKey(String(x.relationship_type), String(x.source_key), String(x.target_key)), targetSystemId: nStr(x.target_system_id), currentRevision: Number(x.current_revision), status: String(x.pointer_status),
    sourceRevision: nNum(x.source_revision), targetRevision: nNum(x.target_revision), provenanceType: String(x.provenance_type), provenanceDescription: String(x.provenance_description), mandatory: Number(x.mandatory) === 1,
    evidenceId: nStr(x.evidence_id), contradictions: json(x.contradictions) ?? [], cycle: json(x.cycle), dependencyEvidence: 'NOT_VERIFIED', createdAt: String(x.created_at), updatedAt: String(x.updated_at), ...identity });
  /** @param {any} v */
  const relationshipRevision = (v) => ({ relationshipId: String(v.relationship_id), revision: Number(v.revision), eventType: String(v.event_type), sourceRevision: nNum(v.source_revision), targetRevision: nNum(v.target_revision),
    provenanceType: String(v.provenance_type), provenanceDescription: String(v.provenance_description), mandatory: Number(v.mandatory) === 1, evidenceId: nStr(v.evidence_id), status: String(v.relationship_status),
    contradictions: json(v.contradictions) ?? [], cycle: json(v.cycle), changeReason: nStr(v.change_reason), recordedAt: String(v.recorded_at), recordedBy: null, actorVerification: 'unverified' });
  /** @param {any} r */
  const snapshotSummary = (r) => ({ snapshotId: String(r.snapshot_id), systemId: String(r.system_id), snapshotVersion: Number(r.snapshot_version), label: String(r.label), purpose: nStr(r.purpose),
    schemaVersion: String(r.schema_version), methodVersion: String(r.method_version), contentSha256: String(r.content_sha256), completeness: String(r.completeness), incompleteReasons: json(r.incomplete_reasons) ?? [],
    componentCount: Number(r.component_count), relationshipCount: Number(r.relationship_count), previousSnapshotId: nStr(r.previous_snapshot_id), generatedAt: String(r.generated_at), ...identity });
  /** Re-verify the stored digest before any use of snapshot content. @param {any} r */
  const snapshotFull = (r) => {
    const raw = String(r.content);
    const verified = sha256(raw) === String(r.content_sha256);
    const content = verified ? json(raw) : null;
    return { ...snapshotSummary(r), integrity: verified && content ? 'VERIFIED' : 'DIGEST_MISMATCH', content: verified ? content : null, canonicalContent: verified ? raw : null };
  };

  // ---- transaction helpers ----------------------------------------------------------------------------------
  /** @param {unknown} e @returns {never} */
  const fail = (e) => { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); };
  /** @template T @param {() => T} fn @returns {T} */
  const read = (fn) => {
    const db = ready();
    try { db.exec('BEGIN'); } catch { throw new StoreError('UNAVAILABLE'); }
    try { return fn(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('UNAVAILABLE'); } finally { rollback(); }
  };
  /** @param {{ systemId: string, submissionKey: string, fingerprint: string, kind: string, onReplay: (recordId: string) => Record<string, any> | null, body: () => Record<string, any> }} m */
  const mutate = ({ systemId, submissionKey, fingerprint, kind, onReplay, body }) => {
    const db = ready();
    try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
    try {
      const prior = /** @type {any} */ (st().submission.get(submissionKey));
      if (prior) {
        if (prior.fingerprint !== fingerprint || prior.system_id !== systemId || prior.kind !== kind) { rollback(); return { outcome: 'submission-conflict' }; }
        const v = onReplay(String(prior.record_id));
        rollback();
        return v ? { outcome: 'replayed', ...v } : { outcome: 'submission-conflict' };
      }
      const sys = /** @type {any} */ (st().system.get(systemId));
      if (!sys) { rollback(); return { outcome: 'not-found' }; }
      if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
      const r = body();
      if (!r.recordId) { rollback(); return r; }
      st().submissionInsert.run(submissionKey, kind, systemId, fingerprint, r.recordId, r.at);
      db.exec('COMMIT');
      const rest = { ...r };
      delete rest.recordId; delete rest.at;
      return rest;
    } catch (e) { return fail(e); }
  };
  /** @param {string} systemId @param {string} componentId */
  const ownComponent = (systemId, componentId) => { const c = /** @type {any} */ (st().componentById.get(componentId)); return c && String(c.system_id) === systemId ? c : null; };
  /** @param {string} systemId @param {string} relationshipId */
  const ownRelationship = (systemId, relationshipId) => { const x = /** @type {any} */ (st().relationshipById.get(relationshipId)); return x && String(x.owner_system_id) === systemId ? x : null; };
  /** @param {string} systemId @param {string | null} evidenceId */
  const evidenceProblem = (systemId, evidenceId) => {
    if (!evidenceId) return null;
    const e = /** @type {any} */ (st().evidenceById.get(evidenceId));
    return e && String(e.system_id) === systemId ? null : { outcome: 'evidence-not-found', fieldErrors: { evidenceId: 'No evidence record with this identifier exists for this AI system.' } };
  };
  /** Write-time resolution of an internal reference (same system only). @param {string} systemId @param {Record<string, any>} d */
  const referenceAtRecord = (systemId, d) => {
    if (d.referenceKind === 'EXTERNAL_DECLARED') return { state: 'DECLARED_EXTERNAL_RECORD' };
    const state = resolveReference(systemId, d.nativeRecordId, new Set());
    if (state === 'INVALID_REFERENCE') return { problem: { outcome: 'cross-system', fieldErrors: { nativeRecordId: 'The referenced record belongs to another AI system; lineage references are limited to this AI system.' } } };
    if (state === 'SOURCE_UNAVAILABLE') throw new StoreError('UNAVAILABLE');
    return { state };
  };
  const compRevisionRow = (/** @type {string} */ id, /** @type {number} */ rev, /** @type {string} */ systemId, /** @type {Record<string, any>} */ d, /** @type {string} */ state, /** @type {string | null} */ reason, /** @type {string} */ at) =>
    [id, rev, systemId, d.category, d.displayName, d.description, d.referenceKind, d.sourceSubsystem, d.nativeRecordId, d.declaredVersion, d.declaredProvider, d.declaredOwner, d.provenanceType, d.provenanceDescription, d.componentStatus, state, reason, at];

  const ops = {
    // ---- reads ------------------------------------------------------------------------------------------
    /** Full live inventory (components, relationships, sources, metrics) and the owning system row. @param {{ systemId: string, assessments: AssessmentReader | null }} x */
    linInventory({ systemId, assessments }) {
      return read(() => {
        const r = inventoryFor(systemId, assessments);
        if (!r) return null;
        return { system: { id: String(r.system.system_id), name: String(r.system.name), purpose: String(r.system.purpose), owner: String(r.system.owner), systemType: String(r.system.system_type), domain: String(r.system.domain),
          lifecycleStage: String(r.system.lifecycle_stage), revision: Number(r.system.revision) }, inventory: r.inv,
          counts: { registeredComponents: n(st().componentCount.get(systemId)), declaredRelationships: n(st().relationshipCount.get(systemId)), activeDeclaredRelationships: n(st().activeRelationshipCount.get(systemId)), snapshots: n(st().snapshotCount.get(systemId)) },
          latestSnapshot: (() => { const l = /** @type {any} */ (st().snapshotLatest.get(systemId)); return l ? snapshotSummary(l) : null; })() };
      });
    },
    /** @param {{ systemId: string, componentId: string }} x */
    linComponentRecord({ systemId, componentId }) {
      return read(() => {
        const c = ownComponent(systemId, componentId);
        if (!c) return null;
        return { component: componentRecord(c), revisions: st().componentRevisions.all(componentId, L.revisionsMax).map(componentRevision) };
      });
    },
    /** @param {{ systemId: string }} x */
    linDeclaredRelationships({ systemId }) {
      return read(() => ({ relationships: st().relationshipsFor.all(systemId, L.relationshipsPerSystemMax * 4).map(relationshipRecord), total: n(st().relationshipCount.get(systemId)),
        incoming: st().incomingFor.all(systemId, L.relationshipsPerSystemMax).map(relationshipRecord) }));
    },
    /** @param {{ systemId: string, relationshipId: string }} x */
    linRelationshipRecord({ systemId, relationshipId }) {
      return read(() => {
        const x = ownRelationship(systemId, relationshipId);
        if (!x) return null;
        return { relationship: relationshipRecord(x), revisions: st().relationshipRevisions.all(relationshipId, L.revisionsMax).map(relationshipRevision) };
      });
    },
    /** @param {{ systemId: string, limit?: number }} x */
    linSnapshots({ systemId, limit = L.snapshotsPerSystemMax }) {
      return read(() => ({ snapshots: st().snapshotsFor.all(systemId, limit).map(snapshotSummary), total: n(st().snapshotCount.get(systemId)) }));
    },
    /** @param {{ systemId: string, snapshotId: string }} x */
    linSnapshot({ systemId, snapshotId }) {
      return read(() => {
        const r = /** @type {any} */ (st().snapshotById.get(snapshotId));
        if (!r || String(r.system_id) !== systemId) return null;
        return snapshotFull(r);
      });
    },
    /** Alerts of the system (read-only, bounded) for linked-finding display. @param {{ systemId: string }} x */
    linAlerts({ systemId }) {
      return read(() => st().alertsFor.all(systemId, L.linkedAlertsMax).map((a) => ({ alertId: String(a.alert_id), ruleId: String(a.rule_id), severity: String(a.severity), category: String(a.category),
        sourceType: String(a.source_type), sourceRecordId: String(a.source_record_id), title: String(a.title), context: json(a.context) ?? {}, conditionState: String(a.condition_state), acknowledgment: String(a.acknowledgment),
        evaluationResult: String(a.evaluation_result), occurrence: Number(a.occurrence), firstDetectedAt: String(a.first_detected_at), updatedAt: String(a.updated_at) })));
    },
    /** @param {{ systemId: string }} x */
    linMonitoringStatus({ systemId }) { return read(() => ops.lineageStateForMonitoring(systemId)); },

    // ---- writes -----------------------------------------------------------------------------------------
    /** @param {{ systemId: string, componentId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    linRegisterComponent({ systemId, componentId, definition: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'component',
        onReplay: (id) => { const c = ownComponent(systemId, id); return c ? { component: componentRecord(c) } : null; },
        body: () => {
          if (n(st().componentCount.get(systemId)) >= L.registeredComponentsPerSystemMax) return { outcome: 'capacity' };
          const ref = referenceAtRecord(systemId, d);
          if (ref.problem) return ref.problem;
          st().componentInsert.run(componentId, systemId, d.category, d.referenceKind, d.componentStatus, at, at);
          st().componentRevisionInsert.run(...compRevisionRow(componentId, 1, systemId, d, /** @type {string} */ (ref.state), null, at));
          return { outcome: 'created', recordId: componentId, at, component: componentRecord(ownComponent(systemId, componentId)) };
        } });
    },
    /** @param {{ systemId: string, componentId: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    linReviseComponent({ systemId, componentId, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'component-revision',
        onReplay: (id) => { const c = ownComponent(systemId, id); return c ? { component: componentRecord(c) } : null; },
        body: () => {
          const c = ownComponent(systemId, componentId);
          if (!c) return { outcome: 'component-not-found' };
          if (String(c.component_status) === 'RETIRED_RECORDED') return { outcome: 'retired-record' };
          if (Number(c.current_revision) !== expectedRevision) return { outcome: 'stale', currentRevision: Number(c.current_revision) };
          if (Number(c.current_revision) >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = { category: String(c.category), displayName: String(c.display_name), description: String(c.description), referenceKind: String(c.reference_kind), nativeRecordId: nStr(c.native_record_id),
            declaredVersion: nStr(c.declared_version), declaredProvider: nStr(c.declared_provider), declaredOwner: nStr(c.declared_owner), provenanceType: String(c.provenance_type),
            provenanceDescription: String(c.provenance_description), componentStatus: String(c.component_status) };
          const merged = { ...cur, ...changes };
          const v = validateComponentDefinition(merged);
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          const d = v.value;
          if (Object.keys(cur).every((k) => (/** @type {any} */ (cur)[k] ?? null) === (/** @type {any} */ (d)[k] ?? null))) return { outcome: 'no-change' };
          const ref = referenceAtRecord(systemId, d);
          if (ref.problem) return ref.problem;
          const rev = Number(c.current_revision) + 1;
          if (Number(st().componentBump.run(d.componentStatus, at, componentId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          st().componentRevisionInsert.run(...compRevisionRow(componentId, rev, systemId, d, /** @type {string} */ (ref.state), changeReason, at));
          return { outcome: 'revised', recordId: componentId, at, component: componentRecord(ownComponent(systemId, componentId)) };
        } });
    },
    /** @param {{ systemId: string, relationshipId: string, declaration: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    linDeclareRelationship({ systemId, relationshipId, declaration: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'relationship',
        onReplay: (id) => { const x = ownRelationship(systemId, id); return x ? { relationship: relationshipRecord(x) } : null; },
        body: () => {
          if (n(st().activeRelationshipCount.get(systemId)) >= L.relationshipsPerSystemMax || n(st().relationshipCount.get(systemId)) >= L.relationshipsPerSystemMax * 4) return { outcome: 'capacity' };
          for (const [side, key] of /** @type {const} */ ([['sourceKey', d.sourceKey], ['targetKey', d.targetKey]])) {
            const p = parseComponentKey(key);
            if (p.ok && p.kind === 'INTERNAL' && /** @type {string} */ (p.nativeId).startsWith('gae_')) return { outcome: 'endpoint-not-found', fieldErrors: { [side]: 'Risk assessments are referenced through control mappings and evidence; they cannot be a declared relationship endpoint.' } };
            if (p.ok && p.kind === 'REGISTERED') {
              const c = ownComponent(systemId, /** @type {string} */ (p.componentId));
              if (c && String(c.component_status) === 'RETIRED_RECORDED') return { outcome: 'retired-record', fieldErrors: { [side]: 'The registered component is retired.' } };
            }
          }
          const built = inventoryFor(systemId, null);
          if (!built) return { outcome: 'not-found' };
          const tp = parseComponentKey(d.targetKey);
          const targetSystem = tp.ok && tp.kind === 'SYSTEM' && tp.nativeId !== systemId ? (st().systemName.get(/** @type {string} */ (tp.nativeId)) ? { exists: true } : { exists: false }) : null;
          const active = new Set(st().relationshipsFor.all(systemId, L.relationshipsPerSystemMax * 4).filter((x) => String(x.pointer_status) === 'ACTIVE')
            .map((x) => relationshipKey(String(x.relationship_type), String(x.source_key), String(x.target_key))));
          const check = checkDeclaration(built.inv, /** @type {any} */ (d), { systemId, targetSystem, activeDeclaredKeys: active });
          if (!check.ok) return { outcome: check.outcome, fieldErrors: check.fieldErrors };
          const ev = evidenceProblem(systemId, d.evidenceId); if (ev) return ev;
          const sp = parseComponentKey(d.sourceKey);
          st().relationshipInsert.run(relationshipId, systemId, d.relationshipType, d.sourceKey, d.targetKey, sp.ok && sp.kind === 'REGISTERED' ? String(sp.componentId) : null, tp.ok && tp.kind === 'REGISTERED' ? String(tp.componentId) : null,
            check.targetSystemId, at, at);
          st().relationshipRevisionInsert.run(relationshipId, 1, systemId, 'DECLARED', d.sourceRevision, d.targetRevision, d.provenanceType, d.provenanceDescription, d.mandatory ? 1 : 0, d.evidenceId, 'ACTIVE',
            JSON.stringify(check.contradictions), check.cycle ? JSON.stringify(check.cycle) : null, null, at);
          return { outcome: 'created', recordId: relationshipId, at, relationship: relationshipRecord(ownRelationship(systemId, relationshipId)),
            warnings: { contradictions: check.contradictions, cycle: check.cycle } };
        } });
    },
    /** @param {{ systemId: string, relationshipId: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    linReviseRelationship({ systemId, relationshipId, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'relationship-revision',
        onReplay: (id) => { const x = ownRelationship(systemId, id); return x ? { relationship: relationshipRecord(x) } : null; },
        body: () => {
          const x = ownRelationship(systemId, relationshipId);
          if (!x) return { outcome: 'relationship-not-found' };
          if (String(x.pointer_status) === 'RETIRED_RECORDED') return { outcome: 'retired-record' };
          if (Number(x.current_revision) !== expectedRevision) return { outcome: 'stale', currentRevision: Number(x.current_revision) };
          if (Number(x.current_revision) >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = { provenanceType: String(x.provenance_type), provenanceDescription: String(x.provenance_description), mandatory: Number(x.mandatory) === 1, evidenceId: nStr(x.evidence_id), relationshipStatus: String(x.pointer_status) };
          const v = validateRelationshipAttributes({ ...cur, ...changes });
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          if (canonicalJson(cur) === canonicalJson(v.value)) return { outcome: 'no-change' };
          const ev = evidenceProblem(systemId, v.value.evidenceId); if (ev) return ev;
          const retiring = v.value.relationshipStatus === 'RETIRED_RECORDED';
          const rev = Number(x.current_revision) + 1;
          if (Number(st().relationshipBump.run(v.value.relationshipStatus, at, relationshipId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          st().relationshipRevisionInsert.run(relationshipId, rev, systemId, retiring ? 'RETIRED' : 'REVISED', nNum(x.source_revision), nNum(x.target_revision), v.value.provenanceType, v.value.provenanceDescription,
            v.value.mandatory ? 1 : 0, v.value.evidenceId, v.value.relationshipStatus, String(x.contradictions), nStr(x.cycle), changeReason, at);
          return { outcome: retiring ? 'retired' : 'revised', recordId: relationshipId, at, relationship: relationshipRecord(ownRelationship(systemId, relationshipId)) };
        } });
    },
    /**
     * Generate an immutable AI-BOM snapshot from the CURRENT inventory (inside the write transaction). Identical content
     * to the latest snapshot returns that snapshot instead of a new version.
     * @param {{ systemId: string, snapshotId: string, label: string, purpose: string | null, assessments: AssessmentReader | null, submissionKey: string, fingerprint: string, at: string }} x
     */
    linGenerateSnapshot({ systemId, snapshotId, label, purpose, assessments, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'snapshot',
        onReplay: (id) => { const r = /** @type {any} */ (st().snapshotMetaById.get(id)); return r && String(r.system_id) === systemId ? { snapshot: snapshotSummary(r), duplicateOfLatest: false } : null; },
        body: () => {
          const built = inventoryFor(systemId, assessments);
          if (!built) return { outcome: 'not-found' };
          const sys = built.system;
          const content = buildBomContent({ inv: built.inv, system: { id: systemId, name: String(sys.name), purpose: String(sys.purpose), owner: String(sys.owner), systemType: String(sys.system_type), domain: String(sys.domain),
            lifecycleStage: String(sys.lifecycle_stage), revision: Number(sys.revision) } });
          const raw = canonicalJson(content);
          if (Buffer.byteLength(raw, 'utf8') > L.exportMaxBytes) return { outcome: 'too-large' };
          const digest = sha256(raw);
          const latest = /** @type {any} */ (st().snapshotLatest.get(systemId));
          if (latest && String(latest.content_sha256) === digest) return { outcome: 'unchanged', recordId: String(latest.snapshot_id), at, snapshot: snapshotSummary(latest), duplicateOfLatest: true };
          if (n(st().snapshotCount.get(systemId)) >= L.snapshotsPerSystemMax) return { outcome: 'capacity' };
          const version = latest ? Number(latest.snapshot_version) + 1 : 1;
          st().snapshotInsert.run(snapshotId, systemId, version, label, purpose, BOM_SCHEMA_VERSION, METHOD_VERSION, raw, digest, content.completeness, JSON.stringify(content.incompleteReasons),
            content.components.length, content.relationships.length, latest ? String(latest.snapshot_id) : null, at);
          for (const c of content.components) st().snapshotComponentInsert.run(snapshotId, c.componentKey, c.category, c.sourceSubsystem, c.revision, c.digest, c.referenceState, c.origin);
          for (const r of content.relationships) st().snapshotRelationshipInsert.run(snapshotId, r.relationshipKey, r.type, r.sourceKey, r.targetKey, JSON.stringify(r.provenanceTypes));
          for (const x of content.sources) st().snapshotSourceInsert.run(snapshotId, x.subsystem, x.availability, x.recordCount);
          return { outcome: 'created', recordId: snapshotId, at, snapshot: snapshotSummary(st().snapshotMetaById.get(snapshotId)), duplicateOfLatest: false };
        } });
    },

    /**
     * QUICKWIN-16 integration — called INSIDE the monitoring evaluation transaction. Returns, per declared relationship,
     * whether its target is unresolved / invalid (GMR-LIN-001) and whether it lacks a SUBMITTED same-system evidence
     * reference (GMR-LIN-002), and the alignment of the latest COMPLETE snapshot (GMR-LIN-003).
     *   - only MANDATORY ACTIVE relationships raise a condition; once an alert is ACTIVE, retiring the relationship or
     *     clearing the mandatory flag does not clear it (the condition keeps being reported, marked suspended) — only a
     *     resolved target / submitted evidence clears it;
     *   - fails closed (throws → SOURCE_UNAVAILABLE, alerts kept) when any registry discovery source is unavailable or
     *     truncated, or a stored snapshot fails digest verification;
     *   - a system without declared relationships or snapshots is evaluated without discovery (nothing to report).
     * @param {string} systemId
     */
    lineageStateForMonitoring(systemId) {
      const declared = n(st().relationshipCount.get(systemId)), snaps = n(st().snapshotCount.get(systemId));
      if (declared === 0 && snaps === 0) return { results: [], snapshot: null };
      const built = inventoryFor(systemId, null);
      if (!built) throw new StoreError('UNAVAILABLE');
      const inv = built.inv;
      if (inv.sources.some((x) => REGISTRY_SUBSYSTEMS.includes(x.subsystem) && x.availability !== 'AVAILABLE')) throw new StoreError('UNAVAILABLE');
      const comps = new Map(inv.components.map((c) => [c.componentKey, c]));
      const rows = st().relationshipsFor.all(systemId, L.relationshipsPerSystemMax * 4 + 1);
      if (rows.length !== declared) throw new StoreError('UNAVAILABLE');
      const results = [];
      for (const x of rows) {
        const rec = relationshipRecord(x);
        const target = comps.get(rec.targetKey);
        const targetState = target ? target.referenceState : 'UNRESOLVED_REFERENCE';
        const ev = rec.evidenceId ? /** @type {any} */ (st().evidenceById.get(rec.evidenceId)) : null;
        const evidenceStatus = ev && String(ev.system_id) === systemId ? String(ev.status) : null;
        const tracked = rec.status === 'ACTIVE' && rec.mandatory;
        const active = (/** @type {string} */ rule) => !!st().alertActive.get(correlationKey(systemId, rule, rec.relationshipId));
        const unresolved = targetState === 'UNRESOLVED_REFERENCE' || targetState === 'INVALID_REFERENCE';
        const noEvidence = evidenceStatus !== 'SUBMITTED';
        const lin001 = unresolved && (tracked || active('GMR-LIN-001'));
        const lin002 = noEvidence && (tracked || active('GMR-LIN-002'));
        if (!lin001 && !lin002) continue;
        results.push({ relationshipId: rec.relationshipId, revision: rec.currentRevision, relationshipType: rec.relationshipType, sourceKey: rec.sourceKey, targetKey: rec.targetKey, status: rec.status, mandatory: rec.mandatory,
          suspended: !tracked, targetState, targetCategory: target ? target.category : null, targetName: target ? target.displayName : null, evidenceId: rec.evidenceId, evidenceStatus, provenanceType: rec.provenanceType, lin001, lin002 });
      }
      let snapshot = null;
      const latest = /** @type {any} */ (st().snapshotLatestComplete.get(systemId, METHOD_VERSION, BOM_SCHEMA_VERSION));
      if (latest) {
        const full = snapshotFull(latest);
        if (full.integrity !== 'VERIFIED') throw new StoreError('UNAVAILABLE');
        const diffs = snapshotAlignment(full.content, inv);
        snapshot = { snapshotId: full.snapshotId, snapshotVersion: full.snapshotVersion, generatedAt: full.generatedAt, contentSha256: full.contentSha256, diffCount: diffs.length, diffs: diffs.slice(0, 20) };
      }
      // No snapshot of the current method / schema version while GMR-LIN-003 is active: alignment cannot be evaluated,
      // so the rule is reported unevaluable (kept), never cleared because an incompatible snapshot was not compared.
      const snapshotUnevaluable = !latest && snaps > 0 && !!st().alertActive.get(correlationKey(systemId, 'GMR-LIN-003', systemId));
      return { results, snapshot, snapshotUnevaluable };
    },
  };
  return ops;
}
