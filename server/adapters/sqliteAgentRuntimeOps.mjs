/**
 * QUICKWIN-20 — agentic runtime governance persistence inside the AI system REGISTRY SQLite database.
 *
 * Additive tables only (no existing table is altered). Foreign keys resolve every finding through
 *   system → agent revision (instruction digest, policy, allowed tools, optional QW19 LLM configuration)
 *          → policy revision (delegation permissions, approval requirements) → tool revisions
 *          → run (pinned catalog / agent / policy revisions) → batch → recorded event → evaluation → finding,
 * and the existing governance-alert tables link the finding to its rule and alert.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), the system
 *     (exists, not retired), every cross-reference (same system) and any expected revision (optimistic concurrency);
 *     any failure rolls everything back;
 *   - every agent / tool / policy change increments the system's catalog revision; a run pins it, and its evaluation
 *     resolves the configuration AS OF that revision (never the newest one);
 *   - revisions, events, evaluations, findings and submission keys are never updated or deleted, a run can only be
 *     sealed once, and nothing is ever deleted (triggers refuse it — defence in depth, not tamper-proofing);
 *   - the schema refuses an evaluation that reports a passing result for an incomplete / invalid trace and a finding
 *     whose outcome disagrees with its measured value, threshold, approval status or WOULD_BLOCK flag;
 *   - instructions, excerpts and metadata are stored as inert text; nothing stored here is executed or fetched.
 */
import {
  AGENT_TYPES, AGENT_STATUSES, TOOL_STATUSES, SENSITIVITY_LEVELS, RUN_ROLES, TOOL_CATEGORIES, ACCESS_CLASSES, EVENT_TYPES, RECORDED_OUTCOMES, TRACE_STATES, FINDING_CATEGORIES, OUTCOMES, OVERALL_OUTCOMES,
  APPROVAL_STATUSES, AGENT_LIMITS, IDENTITY_STATUS,
} from '../contracts/agentRuntimeContract.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const ACTOR = `recorded_by TEXT CHECK (recorded_by IS NULL),
  actor_verification TEXT NOT NULL CHECK (actor_verification = 'unverified')`;
const HISTORY_TABLES = ['agent_rt_agent_revisions', 'agent_rt_agent_tools', 'agent_rt_tool_revisions', 'agent_rt_policy_revisions', 'agent_rt_delegation_permissions', 'agent_rt_approval_requirements',
  'agent_rt_event_batches', 'agent_rt_events', 'agent_rt_evaluations', 'agent_rt_findings', 'agent_rt_submissions'];
const POINTER_TABLES = ['agent_rt_catalog', 'agent_rt_agents', 'agent_rt_tools', 'agent_rt_policies', 'agent_rt_runs'];
const COMPLETE = "'COMPLETE_RECORDED','FAILED_RECORDED'";

export const AGENT_RUNTIME_SCHEMA = `
CREATE TABLE IF NOT EXISTS agent_rt_catalog (
  system_id            TEXT    PRIMARY KEY REFERENCES registered_ai_systems(system_id),
  catalog_revision     INTEGER NOT NULL CHECK (catalog_revision >= 1),
  updated_at           TEXT    NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_tools (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  tool_id              TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  tool_key             TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (system_id, tool_key)
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_tool_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  tool_id              TEXT    NOT NULL REFERENCES agent_rt_tools(tool_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  catalog_revision     INTEGER NOT NULL CHECK (catalog_revision >= 1),
  category             TEXT    NOT NULL CHECK (category IN (${list(TOOL_CATEGORIES)})),
  access_class         TEXT    NOT NULL CHECK (access_class IN (${list(ACCESS_CLASSES)})),
  declared_sensitivity TEXT    NOT NULL CHECK (declared_sensitivity IN (${list(SENSITIVITY_LEVELS)})),
  tool_status          TEXT    NOT NULL CHECK (tool_status IN (${list(TOOL_STATUSES)})),
  definition           TEXT    NOT NULL,
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (tool_id, revision),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS agent_rt_tool_revisions_asof ON agent_rt_tool_revisions (tool_id, catalog_revision, revision);
CREATE TABLE IF NOT EXISTS agent_rt_policies (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  policy_id            TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  name_key             TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (system_id, name_key)
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_policy_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  policy_id            TEXT    NOT NULL REFERENCES agent_rt_policies(policy_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  catalog_revision     INTEGER NOT NULL CHECK (catalog_revision >= 1),
  definition           TEXT    NOT NULL,
  definition_sha256    TEXT    NOT NULL CHECK (length(definition_sha256) = 64),
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (policy_id, revision),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS agent_rt_policy_revisions_asof ON agent_rt_policy_revisions (policy_id, catalog_revision, revision);
CREATE TABLE IF NOT EXISTS agent_rt_agents (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id             TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  agent_key            TEXT    NOT NULL,
  name_key             TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (system_id, agent_key),
  UNIQUE (system_id, name_key)
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_agent_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id             TEXT    NOT NULL REFERENCES agent_rt_agents(agent_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  catalog_revision     INTEGER NOT NULL CHECK (catalog_revision >= 1),
  agent_type           TEXT    NOT NULL CHECK (agent_type IN (${list(AGENT_TYPES)})),
  configuration_status TEXT    NOT NULL CHECK (configuration_status IN (${list(AGENT_STATUSES)})),
  instruction_revision INTEGER NOT NULL CHECK (instruction_revision >= 1),
  instructions_sha256  TEXT    NOT NULL CHECK (length(instructions_sha256) = 64),
  policy_id            TEXT    REFERENCES agent_rt_policies(policy_id),
  llm_configuration_id TEXT    REFERENCES llm_rag_configurations(configuration_id),
  definition           TEXT    NOT NULL,
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (agent_id, revision),
  CHECK ((revision = 1) = (change_reason IS NULL)),
  CHECK (revision > 1 OR instruction_revision = 1)
) STRICT;
CREATE INDEX IF NOT EXISTS agent_rt_agent_revisions_asof ON agent_rt_agent_revisions (agent_id, catalog_revision, revision);
CREATE TABLE IF NOT EXISTS agent_rt_agent_tools (
  agent_id             TEXT    NOT NULL,
  agent_revision       INTEGER NOT NULL,
  tool_id              TEXT    NOT NULL REFERENCES agent_rt_tools(tool_id),
  PRIMARY KEY (agent_id, agent_revision, tool_id),
  FOREIGN KEY (agent_id, agent_revision) REFERENCES agent_rt_agent_revisions(agent_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_delegation_permissions (
  policy_id            TEXT    NOT NULL,
  policy_revision      INTEGER NOT NULL,
  from_agent_id        TEXT    NOT NULL REFERENCES agent_rt_agents(agent_id),
  to_agent_id          TEXT    NOT NULL REFERENCES agent_rt_agents(agent_id),
  scope                TEXT    NOT NULL,
  tool_keys            TEXT    NOT NULL,
  PRIMARY KEY (policy_id, policy_revision, from_agent_id, to_agent_id),
  FOREIGN KEY (policy_id, policy_revision) REFERENCES agent_rt_policy_revisions(policy_id, revision),
  CHECK (from_agent_id <> to_agent_id)
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_approval_requirements (
  policy_id            TEXT    NOT NULL,
  policy_revision      INTEGER NOT NULL,
  requirement_key      TEXT    NOT NULL,
  definition           TEXT    NOT NULL,
  verified_approval_required INTEGER NOT NULL CHECK (verified_approval_required IN (0, 1)),
  PRIMARY KEY (policy_id, policy_revision, requirement_key),
  FOREIGN KEY (policy_id, policy_revision) REFERENCES agent_rt_policy_revisions(policy_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_runs (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id               TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  agent_id             TEXT    NOT NULL REFERENCES agent_rt_agents(agent_id),
  agent_revision       INTEGER NOT NULL,
  policy_id            TEXT    NOT NULL REFERENCES agent_rt_policies(policy_id),
  policy_revision      INTEGER NOT NULL,
  catalog_revision     INTEGER NOT NULL CHECK (catalog_revision >= 1),
  effective_config_sha256 TEXT NOT NULL CHECK (length(effective_config_sha256) = 64),
  source_run_id        TEXT    NOT NULL,
  role                 TEXT    NOT NULL CHECK (role IN (${list(RUN_ROLES)})),
  source_name          TEXT,
  provenance           TEXT    NOT NULL,
  created_at           TEXT    NOT NULL,
  sealed_at            TEXT,
  evaluation_id        TEXT,
  ${ACTOR},
  UNIQUE (system_id, source_run_id),
  FOREIGN KEY (agent_id, agent_revision) REFERENCES agent_rt_agent_revisions(agent_id, revision),
  FOREIGN KEY (policy_id, policy_revision) REFERENCES agent_rt_policy_revisions(policy_id, revision),
  CHECK ((sealed_at IS NULL) = (evaluation_id IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS agent_rt_runs_by_system ON agent_rt_runs (system_id, seq);
CREATE TABLE IF NOT EXISTS agent_rt_event_batches (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id             TEXT    NOT NULL UNIQUE,
  run_id               TEXT    NOT NULL REFERENCES agent_rt_runs(run_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  received_at          TEXT    NOT NULL,
  submitted_count      INTEGER NOT NULL CHECK (submitted_count >= 1),
  accepted_count       INTEGER NOT NULL CHECK (accepted_count >= 0),
  duplicate_count      INTEGER NOT NULL CHECK (duplicate_count >= 0),
  batch_sha256         TEXT    NOT NULL CHECK (length(batch_sha256) = 64),
  CHECK (accepted_count + duplicate_count = submitted_count)
) STRICT;
CREATE TABLE IF NOT EXISTS agent_rt_events (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id             TEXT    NOT NULL UNIQUE,
  run_id               TEXT    NOT NULL REFERENCES agent_rt_runs(run_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  batch_id             TEXT    NOT NULL REFERENCES agent_rt_event_batches(batch_id),
  source_event_id      TEXT    NOT NULL,
  sequence             INTEGER NOT NULL CHECK (sequence >= 1),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(EVENT_TYPES)})),
  agent_key            TEXT    NOT NULL,
  agent_id             TEXT    REFERENCES agent_rt_agents(agent_id),
  tool_key             TEXT,
  tool_id              TEXT    REFERENCES agent_rt_tools(tool_id),
  tool_action          TEXT,
  delegation           TEXT,
  approval             TEXT,
  recorded_outcome     TEXT    NOT NULL CHECK (recorded_outcome IN (${list(RECORDED_OUTCOMES)})),
  reported_at          TEXT    NOT NULL,
  ingested_at          TEXT    NOT NULL,
  parent_source_event_id TEXT,
  reported_input_sha256  TEXT,
  reported_output_sha256 TEXT,
  output_excerpt       TEXT,
  output_excerpt_sha256 TEXT,
  usage                TEXT,
  metadata             TEXT,
  event_sha256         TEXT    NOT NULL CHECK (length(event_sha256) = 64),
  UNIQUE (run_id, source_event_id),
  CHECK ((tool_key IS NULL) = (event_type NOT IN ('TOOL_CALL_REQUESTED','TOOL_CALL_OBSERVED','TOOL_RESULT_RECORDED'))),
  CHECK ((tool_key IS NULL) = (tool_action IS NULL)),
  CHECK (tool_id IS NULL OR tool_key IS NOT NULL),
  CHECK ((delegation IS NULL) = (event_type NOT IN ('DELEGATION_REQUESTED','DELEGATION_OBSERVED'))),
  CHECK ((approval IS NULL) = (event_type NOT IN ('APPROVAL_REQUESTED','APPROVAL_RECORDED'))),
  CHECK ((output_excerpt IS NULL) = (output_excerpt_sha256 IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS agent_rt_events_by_run ON agent_rt_events (run_id, sequence, source_event_id);
CREATE TABLE IF NOT EXISTS agent_rt_evaluations (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  evaluation_id        TEXT    NOT NULL UNIQUE,
  run_id               TEXT    NOT NULL UNIQUE REFERENCES agent_rt_runs(run_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  agent_id             TEXT    NOT NULL REFERENCES agent_rt_agents(agent_id),
  agent_revision       INTEGER NOT NULL,
  policy_id            TEXT    NOT NULL REFERENCES agent_rt_policies(policy_id),
  policy_revision      INTEGER NOT NULL,
  catalog_revision     INTEGER NOT NULL CHECK (catalog_revision >= 1),
  role                 TEXT    NOT NULL CHECK (role IN (${list(RUN_ROLES)})),
  effective_config_sha256 TEXT NOT NULL CHECK (length(effective_config_sha256) = 64),
  events_sha256        TEXT    NOT NULL CHECK (length(events_sha256) = 64),
  event_count          INTEGER NOT NULL CHECK (event_count >= 1),
  trace_state          TEXT    NOT NULL CHECK (trace_state IN (${list(TRACE_STATES)})),
  overall_outcome      TEXT    NOT NULL CHECK (overall_outcome IN (${list(OVERALL_OUTCOMES)})),
  counts               TEXT    NOT NULL,
  summary              TEXT    NOT NULL,
  calculation_version  TEXT    NOT NULL,
  rule_versions        TEXT    NOT NULL,
  incomplete_trace_alertable INTEGER NOT NULL CHECK (incomplete_trace_alertable IN (0, 1)),
  reference_evaluation_id TEXT REFERENCES agent_rt_evaluations(evaluation_id),
  evaluated_at         TEXT    NOT NULL,
  ${ACTOR},
  FOREIGN KEY (agent_id, agent_revision) REFERENCES agent_rt_agent_revisions(agent_id, revision),
  FOREIGN KEY (policy_id, policy_revision) REFERENCES agent_rt_policy_revisions(policy_id, revision),
  CHECK (overall_outcome IN ('POLICY_VIOLATION','INSUFFICIENT_EVIDENCE') OR trace_state IN (${COMPLETE})),
  CHECK (role = 'CURRENT' OR reference_evaluation_id IS NULL)
) STRICT;
CREATE INDEX IF NOT EXISTS agent_rt_evaluations_by_agent ON agent_rt_evaluations (system_id, agent_id, role, seq);
CREATE TABLE IF NOT EXISTS agent_rt_findings (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  evaluation_id        TEXT    NOT NULL REFERENCES agent_rt_evaluations(evaluation_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  run_id               TEXT    NOT NULL REFERENCES agent_rt_runs(run_id),
  agent_id             TEXT    NOT NULL REFERENCES agent_rt_agents(agent_id),
  policy_id            TEXT    NOT NULL REFERENCES agent_rt_policies(policy_id),
  policy_revision      INTEGER NOT NULL,
  role                 TEXT    NOT NULL CHECK (role IN (${list(RUN_ROLES)})),
  finding_key          TEXT    NOT NULL,
  category             TEXT    NOT NULL CHECK (category IN (${list(FINDING_CATEGORIES)})),
  check_code           TEXT    NOT NULL,
  outcome              TEXT    NOT NULL CHECK (outcome IN (${list(OUTCOMES)})),
  would_block          INTEGER NOT NULL CHECK (would_block IN (0, 1)),
  approval_status      TEXT    CHECK (approval_status IS NULL OR approval_status IN (${list(APPROVAL_STATUSES)})),
  event_id             TEXT    REFERENCES agent_rt_events(event_id),
  source_event_id      TEXT,
  tool_key             TEXT,
  agent_key            TEXT,
  rule_ref             TEXT    NOT NULL,
  measured             REAL,
  threshold            REAL,
  threshold_unit       TEXT,
  reason               TEXT    NOT NULL,
  detail               TEXT    NOT NULL,
  evaluated_at         TEXT    NOT NULL,
  UNIQUE (evaluation_id, finding_key),
  FOREIGN KEY (policy_id, policy_revision) REFERENCES agent_rt_policy_revisions(policy_id, revision),
  CHECK ((event_id IS NULL) = (source_event_id IS NULL)),
  CHECK ((approval_status IS NOT NULL) = (category = 'HIGH_IMPACT_APPROVAL')),
  CHECK (outcome <> 'APPROVAL_EVIDENCE_UNVERIFIED' OR approval_status IN ('REPORTED_UNVERIFIED','VERIFIED_APPROVAL_NOT_SUPPORTED')),
  CHECK (approval_status IS NULL OR approval_status NOT IN ('REPORTED_UNVERIFIED','VERIFIED_APPROVAL_NOT_SUPPORTED') OR outcome = 'APPROVAL_EVIDENCE_UNVERIFIED'),
  CHECK (approval_status IS NULL OR approval_status <> 'NOT_REQUIRED' OR outcome = 'NOT_APPLICABLE'),
  CHECK (approval_status IS NULL OR approval_status NOT IN ('REQUIRED_NOT_RECORDED','REJECTED_RECORDED') OR outcome IN ('POLICY_VIOLATION','INSUFFICIENT_EVIDENCE')),
  CHECK (would_block = 0 OR outcome = 'POLICY_VIOLATION'),
  CHECK (category <> 'EXECUTION_LIMIT' OR outcome NOT IN ('POLICY_VIOLATION','POLICY_CONFORMANT') OR (measured IS NOT NULL AND threshold IS NOT NULL AND (outcome = 'POLICY_VIOLATION') = (measured > threshold)))
) STRICT;
CREATE INDEX IF NOT EXISTS agent_rt_findings_monitor ON agent_rt_findings (system_id, role, category, outcome, seq);
CREATE INDEX IF NOT EXISTS agent_rt_findings_by_event ON agent_rt_findings (event_id);
CREATE TABLE IF NOT EXISTS agent_rt_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
${POINTER_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, 'agentic runtime governance records are retained'); END;`).join('\n')}
CREATE TRIGGER IF NOT EXISTS agent_rt_runs_seal_once BEFORE UPDATE ON agent_rt_runs
  WHEN OLD.sealed_at IS NOT NULL OR NEW.run_id IS NOT OLD.run_id OR NEW.system_id IS NOT OLD.system_id OR NEW.agent_id IS NOT OLD.agent_id OR NEW.agent_revision IS NOT OLD.agent_revision
    OR NEW.policy_id IS NOT OLD.policy_id OR NEW.policy_revision IS NOT OLD.policy_revision OR NEW.catalog_revision IS NOT OLD.catalog_revision OR NEW.effective_config_sha256 IS NOT OLD.effective_config_sha256
    OR NEW.source_run_id IS NOT OLD.source_run_id OR NEW.role IS NOT OLD.role OR NEW.provenance IS NOT OLD.provenance OR NEW.created_at IS NOT OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'a recorded run is sealed once and its pinned revisions never change'); END;
CREATE TRIGGER IF NOT EXISTS agent_rt_catalog_forward_only BEFORE UPDATE ON agent_rt_catalog WHEN NEW.catalog_revision <> OLD.catalog_revision + 1 OR NEW.system_id IS NOT OLD.system_id
  BEGIN SELECT RAISE(ABORT, 'the catalog revision only moves forward by one'); END;
${HISTORY_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, 'agentic runtime governance history is retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, 'agentic runtime governance history is retained unchanged'); END;`).join('\n')}
`;

/** @param {unknown} s */
const json = (s) => { try { return JSON.parse(String(s)); } catch { return null; } };
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const nNum = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : Number(v));
const nStr = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));
const identity = Object.freeze({ recordedBy: null, actorVerification: 'unverified', identityStatus: IDENTITY_STATUS });

const AR_COLS = 'agent_id, revision, system_id, catalog_revision, agent_type, configuration_status, instruction_revision, instructions_sha256, policy_id, llm_configuration_id, definition, change_reason, recorded_at';
const TR_COLS = 'tool_id, revision, system_id, catalog_revision, category, access_class, declared_sensitivity, tool_status, definition, change_reason, recorded_at';
const PR_COLS = 'policy_id, revision, system_id, catalog_revision, definition, definition_sha256, change_reason, recorded_at';
const RUN_COLS = 'run_id, system_id, agent_id, agent_revision, policy_id, policy_revision, catalog_revision, effective_config_sha256, source_run_id, role, source_name, provenance, created_at, sealed_at, evaluation_id';
const EV_COLS = 'event_id, run_id, system_id, batch_id, source_event_id, sequence, event_type, agent_key, agent_id, tool_key, tool_id, tool_action, delegation, approval, recorded_outcome, reported_at, ingested_at, parent_source_event_id, reported_input_sha256, reported_output_sha256, output_excerpt, output_excerpt_sha256, usage, metadata, event_sha256';
const EL_COLS = 'evaluation_id, run_id, system_id, agent_id, agent_revision, policy_id, policy_revision, catalog_revision, role, effective_config_sha256, events_sha256, event_count, trace_state, overall_outcome, counts, summary, calculation_version, rule_versions, incomplete_trace_alertable, reference_evaluation_id, evaluated_at';
const F_COLS = 'evaluation_id, system_id, run_id, agent_id, policy_id, policy_revision, role, finding_key, category, check_code, outcome, would_block, approval_status, event_id, source_event_id, tool_key, agent_key, rule_ref, measured, threshold, threshold_unit, reason, detail, evaluated_at';
const q = (/** @type {string} */ cols) => cols.split(',').map(() => '?').join(', ');

/** @param {any} r @param {string} agentKey */
const toAgentRevision = (r, agentKey) => { const d = json(r.definition); if (!isObj(d)) return null; return { agentId: String(r.agent_id), agentKey, revision: Number(r.revision), systemId: String(r.system_id), catalogRevision: Number(r.catalog_revision),
  ...d, agentType: String(r.agent_type), configurationStatus: String(r.configuration_status), instructionRevision: Number(r.instruction_revision), instructionsSha256: String(r.instructions_sha256),
  policyId: nStr(r.policy_id), llmConfigurationId: nStr(r.llm_configuration_id), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), ...identity }; };
/** @param {any} r @param {string} toolKey */
const toToolRevision = (r, toolKey) => { const d = json(r.definition); if (!isObj(d)) return null; return { toolId: String(r.tool_id), toolKey, revision: Number(r.revision), systemId: String(r.system_id), catalogRevision: Number(r.catalog_revision),
  ...d, category: String(r.category), accessClass: String(r.access_class), declaredSensitivity: String(r.declared_sensitivity), toolStatus: String(r.tool_status), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), ...identity }; };
/** @param {any} r */
const toPolicyRevision = (r) => { const d = json(r.definition); if (!isObj(d)) return null; return { policyId: String(r.policy_id), revision: Number(r.revision), systemId: String(r.system_id), catalogRevision: Number(r.catalog_revision),
  ...d, definitionSha256: String(r.definition_sha256), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), ...identity }; };
/** @param {any} r */
const toRun = (r) => ({ runId: String(r.run_id), systemId: String(r.system_id), agentId: String(r.agent_id), agentRevision: Number(r.agent_revision), policyId: String(r.policy_id), policyRevision: Number(r.policy_revision),
  catalogRevision: Number(r.catalog_revision), effectiveConfigSha256: String(r.effective_config_sha256), sourceRunId: String(r.source_run_id), role: String(r.role), sourceName: nStr(r.source_name), provenance: String(r.provenance),
  createdAt: String(r.created_at), sealedAt: nStr(r.sealed_at), evaluationId: nStr(r.evaluation_id), ...identity });
/** @param {any} r */
const toEvent = (r) => {
  const d = r.delegation === null ? null : json(r.delegation), a = r.approval === null ? null : json(r.approval), u = r.usage === null ? null : json(r.usage), m = r.metadata === null ? null : json(r.metadata);
  if ((r.delegation !== null && !isObj(d)) || (r.approval !== null && !isObj(a)) || (r.usage !== null && !isObj(u)) || (r.metadata !== null && !isObj(m))) return null;
  return { eventId: String(r.event_id), runId: String(r.run_id), systemId: String(r.system_id), batchId: String(r.batch_id), sourceEventId: String(r.source_event_id), sequence: Number(r.sequence), eventType: String(r.event_type),
    agentKey: String(r.agent_key), agentId: nStr(r.agent_id), tool: r.tool_key === null ? null : { toolKey: String(r.tool_key), toolId: nStr(r.tool_id), action: String(r.tool_action) }, delegation: d, approval: a,
    recordedOutcome: String(r.recorded_outcome), reportedAt: String(r.reported_at), ingestedAt: String(r.ingested_at), parentSourceEventId: nStr(r.parent_source_event_id), reportedInputSha256: nStr(r.reported_input_sha256),
    reportedOutputSha256: nStr(r.reported_output_sha256), outputExcerpt: nStr(r.output_excerpt), outputExcerptSha256: nStr(r.output_excerpt_sha256), usage: u, metadata: m, eventSha256: String(r.event_sha256),
    provenance: 'RECORDED_SOURCE_CLAIM_UNVERIFIED' };
};
/** @param {any} r */
const toEvaluation = (r) => { const counts = json(r.counts), summary = json(r.summary), rv = json(r.rule_versions); if (!isObj(counts) || !isObj(summary) || !isObj(rv)) return null;
  return { evaluationId: String(r.evaluation_id), runId: String(r.run_id), systemId: String(r.system_id), agentId: String(r.agent_id), agentRevision: Number(r.agent_revision), policyId: String(r.policy_id), policyRevision: Number(r.policy_revision),
    catalogRevision: Number(r.catalog_revision), role: String(r.role), effectiveConfigSha256: String(r.effective_config_sha256), eventsSha256: String(r.events_sha256), eventCount: Number(r.event_count), traceState: String(r.trace_state),
    overallOutcome: String(r.overall_outcome), counts, summary, calculationVersion: String(r.calculation_version), ruleVersions: rv, incompleteTraceAlertable: Number(r.incomplete_trace_alertable) === 1,
    referenceEvaluationId: nStr(r.reference_evaluation_id), evaluatedAt: String(r.evaluated_at), ...identity }; };
/** @param {any} r @param {boolean} withDetail */
const toFinding = (r, withDetail) => { const d = json(r.detail); if (!isObj(d)) return null;
  return { evaluationId: String(r.evaluation_id), runId: String(r.run_id), agentId: String(r.agent_id), policyId: String(r.policy_id), policyRevision: Number(r.policy_revision), role: String(r.role), findingKey: String(r.finding_key),
    category: String(r.category), checkCode: String(r.check_code), outcome: String(r.outcome), wouldBlock: Number(r.would_block) === 1, approvalStatus: nStr(r.approval_status), eventId: nStr(r.event_id), sourceEventId: nStr(r.source_event_id),
    toolKey: nStr(r.tool_key), agentKey: nStr(r.agent_key), ruleRef: String(r.rule_ref), measured: nNum(r.measured), threshold: nNum(r.threshold), thresholdUnit: nStr(r.threshold_unit), reason: String(r.reason),
    evaluatedAt: String(r.evaluated_at), ...(withDetail ? { detail: d } : {}) }; };

/** Incident findings read by monitoring (recorded incidents are never superseded by a later clean run). */
const INCIDENT_WHERE = `f.system_id = ? AND f.role = 'CURRENT' AND (
  (f.category IN ('TOOL_POLICY','DELEGATION') AND f.outcome = 'POLICY_VIOLATION')
  OR (f.category = 'SENSITIVE_OUTPUT' AND f.outcome = 'POLICY_VIOLATION' AND f.event_id IS NOT NULL)
  OR (f.category = 'HIGH_IMPACT_APPROVAL' AND f.outcome IN ('POLICY_VIOLATION','APPROVAL_EVIDENCE_UNVERIFIED'))
  OR (f.category = 'TRACE_COMPLETENESS' AND f.outcome = 'INSUFFICIENT_EVIDENCE' AND e.incomplete_trace_alertable = 1))`;

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 * }} deps
 */
export function createAgentRuntimeOps({ getDb, isAvailable, rollback, StoreError }) {
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let s = {};
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (!s.agentById) {
      const P = (/** @type {string} */ sql) => db.prepare(sql);
      s = {
        system: P('SELECT system_id, lifecycle_stage FROM registered_ai_systems WHERE system_id = ?'),
        catalog: P('SELECT catalog_revision FROM agent_rt_catalog WHERE system_id = ?'),
        catalogInsert: P('INSERT INTO agent_rt_catalog (system_id, catalog_revision, updated_at) VALUES (?, 1, ?)'),
        catalogBump: P('UPDATE agent_rt_catalog SET catalog_revision = catalog_revision + 1, updated_at = ? WHERE system_id = ? AND catalog_revision = ?'),
        // agents
        agentsFor: P('SELECT agent_id, system_id, agent_key, current_revision, created_at, updated_at FROM agent_rt_agents WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
        agentCountFor: P('SELECT COUNT(*) AS n FROM agent_rt_agents WHERE system_id = ?'),
        agentById: P('SELECT agent_id, system_id, agent_key, current_revision, created_at, updated_at FROM agent_rt_agents WHERE agent_id = ?'),
        agentByKey: P('SELECT agent_id, system_id, agent_key, current_revision FROM agent_rt_agents WHERE system_id = ? AND agent_key = ?'),
        agentNameTaken: P('SELECT agent_id FROM agent_rt_agents WHERE system_id = ? AND name_key = ? AND agent_id <> ?'),
        agentInsert: P("INSERT INTO agent_rt_agents (agent_id, system_id, agent_key, name_key, current_revision, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)"),
        agentRevise: P('UPDATE agent_rt_agents SET current_revision = current_revision + 1, name_key = ?, updated_at = ? WHERE agent_id = ? AND current_revision = ?'),
        agentRevision: P(`SELECT ${AR_COLS} FROM agent_rt_agent_revisions WHERE agent_id = ? AND revision = ?`),
        agentRevisionsOf: P(`SELECT ${AR_COLS} FROM agent_rt_agent_revisions WHERE agent_id = ? ORDER BY revision DESC LIMIT ?`),
        agentAsOf: P(`SELECT ${AR_COLS} FROM agent_rt_agent_revisions WHERE agent_id = ? AND catalog_revision <= ? ORDER BY revision DESC LIMIT 1`),
        agentRevisionInsert: P(`INSERT INTO agent_rt_agent_revisions (${AR_COLS}, recorded_by, actor_verification) VALUES (${q(AR_COLS)}, NULL, 'unverified')`),
        agentToolInsert: P('INSERT INTO agent_rt_agent_tools (agent_id, agent_revision, tool_id) VALUES (?, ?, ?)'),
        // tools
        toolsFor: P('SELECT tool_id, system_id, tool_key, current_revision, created_at, updated_at FROM agent_rt_tools WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
        toolCountFor: P('SELECT COUNT(*) AS n FROM agent_rt_tools WHERE system_id = ?'),
        toolById: P('SELECT tool_id, system_id, tool_key, current_revision, created_at, updated_at FROM agent_rt_tools WHERE tool_id = ?'),
        toolByKey: P('SELECT tool_id, system_id, tool_key, current_revision FROM agent_rt_tools WHERE system_id = ? AND tool_key = ?'),
        toolInsert: P('INSERT INTO agent_rt_tools (tool_id, system_id, tool_key, current_revision, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'),
        toolRevise: P('UPDATE agent_rt_tools SET current_revision = current_revision + 1, updated_at = ? WHERE tool_id = ? AND current_revision = ?'),
        toolRevision: P(`SELECT ${TR_COLS} FROM agent_rt_tool_revisions WHERE tool_id = ? AND revision = ?`),
        toolRevisionsOf: P(`SELECT ${TR_COLS} FROM agent_rt_tool_revisions WHERE tool_id = ? ORDER BY revision DESC LIMIT ?`),
        toolAsOf: P(`SELECT ${TR_COLS} FROM agent_rt_tool_revisions WHERE tool_id = ? AND catalog_revision <= ? ORDER BY revision DESC LIMIT 1`),
        toolRevisionInsert: P(`INSERT INTO agent_rt_tool_revisions (${TR_COLS}, recorded_by, actor_verification) VALUES (${q(TR_COLS)}, NULL, 'unverified')`),
        // policies
        policiesFor: P('SELECT policy_id, system_id, current_revision, created_at, updated_at FROM agent_rt_policies WHERE system_id = ? ORDER BY seq ASC LIMIT ?'),
        policyCountFor: P('SELECT COUNT(*) AS n FROM agent_rt_policies WHERE system_id = ?'),
        policyById: P('SELECT policy_id, system_id, current_revision, created_at, updated_at FROM agent_rt_policies WHERE policy_id = ?'),
        policyNameTaken: P('SELECT policy_id FROM agent_rt_policies WHERE system_id = ? AND name_key = ? AND policy_id <> ?'),
        policyInsert: P('INSERT INTO agent_rt_policies (policy_id, system_id, name_key, current_revision, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'),
        policyRevise: P('UPDATE agent_rt_policies SET current_revision = current_revision + 1, name_key = ?, updated_at = ? WHERE policy_id = ? AND current_revision = ?'),
        policyRevision: P(`SELECT ${PR_COLS} FROM agent_rt_policy_revisions WHERE policy_id = ? AND revision = ?`),
        policyRevisionsOf: P(`SELECT ${PR_COLS} FROM agent_rt_policy_revisions WHERE policy_id = ? ORDER BY revision DESC LIMIT ?`),
        policyAsOf: P(`SELECT ${PR_COLS} FROM agent_rt_policy_revisions WHERE policy_id = ? AND catalog_revision <= ? ORDER BY revision DESC LIMIT 1`),
        policyRevisionInsert: P(`INSERT INTO agent_rt_policy_revisions (${PR_COLS}, recorded_by, actor_verification) VALUES (${q(PR_COLS)}, NULL, 'unverified')`),
        permissionInsert: P('INSERT INTO agent_rt_delegation_permissions (policy_id, policy_revision, from_agent_id, to_agent_id, scope, tool_keys) VALUES (?, ?, ?, ?, ?, ?)'),
        permissionsOf: P('SELECT from_agent_id, to_agent_id, scope, tool_keys FROM agent_rt_delegation_permissions WHERE policy_id = ? AND policy_revision = ? ORDER BY from_agent_id, to_agent_id'),
        requirementInsert: P('INSERT INTO agent_rt_approval_requirements (policy_id, policy_revision, requirement_key, definition, verified_approval_required) VALUES (?, ?, ?, ?, ?)'),
        requirementsOf: P('SELECT requirement_key, definition FROM agent_rt_approval_requirements WHERE policy_id = ? AND policy_revision = ? ORDER BY requirement_key'),
        // QW19 cross-reference
        llmConfig: P('SELECT system_id FROM llm_rag_configurations WHERE configuration_id = ?'),
        // runs / events
        runById: P(`SELECT ${RUN_COLS} FROM agent_rt_runs WHERE run_id = ?`),
        runBySource: P('SELECT run_id FROM agent_rt_runs WHERE system_id = ? AND source_run_id = ?'),
        runCountFor: P('SELECT COUNT(*) AS n FROM agent_rt_runs WHERE system_id = ?'),
        runsFor: P(`SELECT ${RUN_COLS} FROM agent_rt_runs WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        runsForAgent: P(`SELECT ${RUN_COLS} FROM agent_rt_runs WHERE system_id = ? AND agent_id = ? ORDER BY seq DESC LIMIT ?`),
        runInsert: P(`INSERT INTO agent_rt_runs (${RUN_COLS}, recorded_by, actor_verification) VALUES (${q(RUN_COLS)}, NULL, 'unverified')`),
        runSeal: P('UPDATE agent_rt_runs SET sealed_at = ?, evaluation_id = ? WHERE run_id = ? AND sealed_at IS NULL'),
        latestRunFor: P(`SELECT ${RUN_COLS} FROM agent_rt_runs WHERE system_id = ? AND agent_id = ? ORDER BY seq DESC LIMIT 1`),
        batchInsert: P('INSERT INTO agent_rt_event_batches (batch_id, run_id, system_id, received_at, submitted_count, accepted_count, duplicate_count, batch_sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
        eventsOf: P(`SELECT ${EV_COLS} FROM agent_rt_events WHERE run_id = ? ORDER BY sequence ASC, source_event_id ASC LIMIT ?`),
        eventCountOf: P('SELECT COUNT(*) AS n FROM agent_rt_events WHERE run_id = ?'),
        eventBySource: P('SELECT event_id, event_sha256 FROM agent_rt_events WHERE run_id = ? AND source_event_id = ?'),
        eventById: P(`SELECT ${EV_COLS} FROM agent_rt_events WHERE event_id = ?`),
        eventInsert: P(`INSERT INTO agent_rt_events (${EV_COLS}) VALUES (${q(EV_COLS)})`),
        // evaluations / findings
        evalById: P(`SELECT ${EL_COLS} FROM agent_rt_evaluations WHERE evaluation_id = ?`),
        evalByRun: P(`SELECT ${EL_COLS} FROM agent_rt_evaluations WHERE run_id = ?`),
        evalInsert: P(`INSERT INTO agent_rt_evaluations (${EL_COLS}, recorded_by, actor_verification) VALUES (${q(EL_COLS)}, NULL, 'unverified')`),
        latestReference: P(`SELECT ${EL_COLS} FROM agent_rt_evaluations WHERE system_id = ? AND agent_id = ? AND role = 'REFERENCE' ORDER BY seq DESC LIMIT 1`),
        evalsFor: P(`SELECT ${EL_COLS} FROM agent_rt_evaluations WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        evalCountFor: P('SELECT COUNT(*) AS n FROM agent_rt_evaluations WHERE system_id = ?'),
        latestEvalForAgent: P(`SELECT ${EL_COLS} FROM agent_rt_evaluations WHERE system_id = ? AND agent_id = ? ORDER BY seq DESC LIMIT 1`),
        findingInsert: P(`INSERT INTO agent_rt_findings (${F_COLS}) VALUES (${q(F_COLS)})`),
        findingsOf: P(`SELECT ${F_COLS} FROM agent_rt_findings WHERE evaluation_id = ? ORDER BY seq ASC`),
        findingsOfEvent: P(`SELECT ${F_COLS} FROM agent_rt_findings WHERE event_id = ? ORDER BY seq ASC`),
        outcomeTally: P('SELECT category, outcome, COUNT(*) AS n FROM agent_rt_findings WHERE system_id = ? GROUP BY category, outcome'),
        stateTally: P('SELECT trace_state, overall_outcome, COUNT(*) AS n FROM agent_rt_evaluations WHERE system_id = ? GROUP BY trace_state, overall_outcome'),
        // monitoring
        incidentCount: P(`SELECT COUNT(*) AS n FROM agent_rt_findings f JOIN agent_rt_evaluations e ON e.evaluation_id = f.evaluation_id WHERE ${INCIDENT_WHERE}`),
        incidents: P(`SELECT f.*, e.agent_revision AS e_agent_revision, e.catalog_revision AS e_catalog_revision, e.events_sha256 AS e_events_sha256, e.calculation_version AS e_calculation_version,
          e.trace_state AS e_trace_state, r.source_run_id AS r_source_run_id, a.agent_key AS a_agent_key
          FROM agent_rt_findings f JOIN agent_rt_evaluations e ON e.evaluation_id = f.evaluation_id JOIN agent_rt_runs r ON r.run_id = f.run_id JOIN agent_rt_agents a ON a.agent_id = f.agent_id
          WHERE ${INCIDENT_WHERE} ORDER BY f.seq ASC LIMIT ?`),
        latestLimits: P(`SELECT f.*, e.agent_revision AS e_agent_revision, e.catalog_revision AS e_catalog_revision, e.events_sha256 AS e_events_sha256, e.calculation_version AS e_calculation_version,
          e.trace_state AS e_trace_state, r.source_run_id AS r_source_run_id, a.agent_key AS a_agent_key
          FROM agent_rt_findings f JOIN agent_rt_evaluations e ON e.evaluation_id = f.evaluation_id JOIN agent_rt_runs r ON r.run_id = f.run_id JOIN agent_rt_agents a ON a.agent_id = f.agent_id
          WHERE f.system_id = ? AND f.role = 'CURRENT' AND f.category = 'EXECUTION_LIMIT' AND f.outcome IN ('POLICY_VIOLATION','POLICY_CONFORMANT')
            AND f.seq = (SELECT MAX(g.seq) FROM agent_rt_findings g WHERE g.system_id = f.system_id AND g.role = 'CURRENT' AND g.category = 'EXECUTION_LIMIT' AND g.outcome IN ('POLICY_VIOLATION','POLICY_CONFORMANT')
              AND g.agent_id = f.agent_id AND g.policy_id = f.policy_id AND g.check_code = f.check_code AND g.threshold = f.threshold AND g.threshold_unit IS f.threshold_unit)
          ORDER BY f.seq ASC`),
        submission: P('SELECT submission_key, kind, system_id, fingerprint, record_id FROM agent_rt_submissions WHERE submission_key = ?'),
        submissionInsert: P('INSERT INTO agent_rt_submissions (submission_key, kind, system_id, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)'),
      };
    }
    return s;
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);
  const L = AGENT_LIMITS;

  // ---- readers (inside a transaction) ---------------------------------------------------------------------
  const catalogRevision = (/** @type {string} */ systemId) => { const r = /** @type {any} */ (st().catalog.get(systemId)); return r ? Number(r.catalog_revision) : 0; };
  /** Increment the system's catalog revision (inside the mutation transaction). @param {string} systemId @param {string} at */
  const bumpCatalog = (systemId, at) => {
    const cur = catalogRevision(systemId);
    if (cur === 0) st().catalogInsert.run(systemId, at);
    else if (Number(st().catalogBump.run(at, systemId, cur).changes) !== 1) throw new StoreError('WRITE_FAILED');
    return cur + 1;
  };
  /** @param {string} id @param {number} rev */
  const readAgentRevision = (id, rev) => { const a = /** @type {any} */ (st().agentById.get(id)); const r = /** @type {any} */ (st().agentRevision.get(id, rev)); if (!a || !r) return null; const v = toAgentRevision(r, String(a.agent_key)); if (!v) throw new StoreError('UNAVAILABLE'); return /** @type {Record<string, any>} */ (v); };
  /** @param {string} id @param {number} rev */
  const readToolRevision = (id, rev) => { const t = /** @type {any} */ (st().toolById.get(id)); const r = /** @type {any} */ (st().toolRevision.get(id, rev)); if (!t || !r) return null; const v = toToolRevision(r, String(t.tool_key)); if (!v) throw new StoreError('UNAVAILABLE'); return /** @type {Record<string, any>} */ (v); };
  /** Policy revision with its normalized delegation permissions and approval requirements. @param {string} id @param {number} rev */
  const readPolicyRevision = (id, rev) => {
    const r = /** @type {any} */ (st().policyRevision.get(id, rev)); if (!r) return null;
    const v = toPolicyRevision(r); if (!v) throw new StoreError('UNAVAILABLE');
    const perms = st().permissionsOf.all(id, rev).map((p) => { const scope = json(p.scope), tk = json(p.tool_keys); if (!Array.isArray(scope) || !Array.isArray(tk)) throw new StoreError('UNAVAILABLE');
      const from = /** @type {any} */ (st().agentById.get(String(p.from_agent_id))), to = /** @type {any} */ (st().agentById.get(String(p.to_agent_id)));
      return { fromAgentId: String(p.from_agent_id), toAgentId: String(p.to_agent_id), fromAgentKey: from ? String(from.agent_key) : null, toAgentKey: to ? String(to.agent_key) : null, scope, toolKeys: tk }; });
    const reqs = st().requirementsOf.all(id, rev).map((x) => { const d = json(x.definition); if (!isObj(d)) throw new StoreError('UNAVAILABLE'); return d; });
    return /** @type {Record<string, any>} */ ({ ...v, delegationPermissions: perms, approvalRequirementRecords: reqs });
  };
  /**
   * Resolve the full agent / tool / policy configuration AS OF a catalog revision (never the newest one). Withdrawn
   * tools are excluded (calls to them are undeclared). @param {string} systemId @param {number} rev @param {string} rootAgentId
   */
  const resolveAsOf = (systemId, rev, rootAgentId) => {
    const agents = st().agentsFor.all(systemId, L.agentsPerSystemMax);
    if (n(st().agentCountFor.get(systemId)) !== agents.length) throw new StoreError('UNAVAILABLE');
    const agentRevs = [];
    for (const a of agents) { const r = /** @type {any} */ (st().agentAsOf.get(String(a.agent_id), rev)); if (!r) continue; const v = toAgentRevision(r, String(a.agent_key)); if (!v) throw new StoreError('UNAVAILABLE'); agentRevs.push(v); }
    const tools = st().toolsFor.all(systemId, L.toolsPerSystemMax);
    if (n(st().toolCountFor.get(systemId)) !== tools.length) throw new StoreError('UNAVAILABLE');
    const toolRevs = [];
    for (const t of tools) { const r = /** @type {any} */ (st().toolAsOf.get(String(t.tool_id), rev)); if (!r) continue; const v = toToolRevision(r, String(t.tool_key)); if (!v) throw new StoreError('UNAVAILABLE'); toolRevs.push(v); }
    const root = agentRevs.find((a) => a.agentId === rootAgentId) ?? null;
    if (!root) return null;
    if (!root.policyId) return { root, agents: agentRevs, tools: toolRevs, policy: null };
    const pr = /** @type {any} */ (st().policyAsOf.get(root.policyId, rev));
    const policy = pr ? readPolicyRevision(root.policyId, Number(pr.revision)) : null;
    return { root, agents: agentRevs, tools: toolRevs, policy };
  };
  /** @param {string} id @param {boolean} full */
  const readEvaluation = (id, full) => {
    const r = /** @type {any} */ (st().evalById.get(id)); if (!r) return null;
    const ev = toEvaluation(r); if (!ev) throw new StoreError('UNAVAILABLE');
    const findings = st().findingsOf.all(id).map((f) => { const v = toFinding(f, full); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
    return /** @type {Record<string, any>} */ ({ ...ev, findings });
  };
  /** @param {string} runId */
  const readEvents = (runId) => {
    const rows = st().eventsOf.all(runId, L.eventsPerRunMax + 1);
    if (rows.length > L.eventsPerRunMax || rows.length !== n(st().eventCountOf.get(runId))) throw new StoreError('UNAVAILABLE');
    return rows.map((r) => { const v = toEvent(r); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
  };
  const agentView = (/** @type {any} */ a) => { const cur = readAgentRevision(String(a.agent_id), Number(a.current_revision)); if (!cur) throw new StoreError('UNAVAILABLE');
    const latest = /** @type {any} */ (st().latestRunFor.get(String(a.system_id), String(a.agent_id)));
    const le = /** @type {any} */ (st().latestEvalForAgent.get(String(a.system_id), String(a.agent_id)));
    return { agentId: String(a.agent_id), systemId: String(a.system_id), agentKey: String(a.agent_key), currentRevision: Number(a.current_revision), createdAt: String(a.created_at), updatedAt: String(a.updated_at), current: cur,
      latestRun: latest ? toRun(latest) : null, latestEvaluation: le ? toEvaluation(le) : null, authorization: 'NOT_AUTHORIZED — a registered agent is an inventoried component, not an authorized production agent' }; };
  const toolView = (/** @type {any} */ t) => { const cur = readToolRevision(String(t.tool_id), Number(t.current_revision)); if (!cur) throw new StoreError('UNAVAILABLE');
    return { toolId: String(t.tool_id), systemId: String(t.system_id), toolKey: String(t.tool_key), currentRevision: Number(t.current_revision), createdAt: String(t.created_at), updatedAt: String(t.updated_at), current: cur,
      integration: 'NONE — descriptive metadata of recorded activity; no tool integration exists' }; };
  const policyView = (/** @type {any} */ p) => { const cur = readPolicyRevision(String(p.policy_id), Number(p.current_revision)); if (!cur) throw new StoreError('UNAVAILABLE');
    return { policyId: String(p.policy_id), systemId: String(p.system_id), currentRevision: Number(p.current_revision), createdAt: String(p.created_at), updatedAt: String(p.updated_at), current: cur }; };

  // ---- transaction helpers -------------------------------------------------------------------------------
  /** @param {unknown} e @returns {never} */
  const fail = (e) => { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); };
  /** @template T @param {() => T} fn @returns {T} */
  const read = (fn) => {
    const db = ready();
    try { db.exec('BEGIN'); } catch { throw new StoreError('UNAVAILABLE'); }
    try { return fn(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('UNAVAILABLE'); } finally { rollback(); }
  };
  /**
   * One IMMEDIATE transaction: replay check → system (exists, not retired) → body. The body returns either a failure
   * ({ outcome }) or a success carrying recordId / at (the submission key is then recorded and committed).
   * @param {{ systemId: string, submissionKey: string, fingerprint: string, kind: string, onReplay: (recordId: string) => Record<string, any> | null, body: () => Record<string, any> }} m
   */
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
  /** Tool keys must be declared tools of this system. @param {string} systemId @param {string[]} keys */
  const unknownTools = (systemId, keys) => keys.filter((k) => !st().toolByKey.get(systemId, k));
  /** @param {string} systemId @param {string} id */
  const ownAgent = (systemId, id) => { const a = /** @type {any} */ (st().agentById.get(id)); return a && a.system_id === systemId ? a : null; };
  /** @param {string} systemId @param {string} id */
  const ownPolicy = (systemId, id) => { const p = /** @type {any} */ (st().policyById.get(id)); return p && p.system_id === systemId ? p : null; };
  /** @param {string} systemId @param {string} id */
  const ownTool = (systemId, id) => { const t = /** @type {any} */ (st().toolById.get(id)); return t && t.system_id === systemId ? t : null; };
  /** Cross-references of an agent definition (same system only). @param {string} systemId @param {Record<string, any>} d */
  const agentRefsProblem = (systemId, d) => {
    const missing = unknownTools(systemId, d.allowedToolKeys);
    if (missing.length) return { outcome: 'reference-conflict', fieldErrors: { allowedToolKeys: `Tool(s) not declared for this AI system: ${missing.slice(0, 5).join(', ')}.` } };
    if (d.policyId && !ownPolicy(systemId, d.policyId)) return { outcome: 'reference-conflict', fieldErrors: { policyId: 'The policy does not exist for this AI system.' } };
    if (d.llmConfigurationId) { const c = /** @type {any} */ (st().llmConfig.get(d.llmConfigurationId)); if (!c || c.system_id !== systemId) return { outcome: 'llm-not-found', fieldErrors: { llmConfigurationId: 'No QUICKWIN-19 LLM / RAG configuration with this identifier exists for this AI system.' } }; }
    return null;
  };
  /** @param {string} systemId @param {Record<string, any>} d */
  const policyRefsProblem = (systemId, d) => {
    const missing = unknownTools(systemId, [...d.toolAllowlist, ...d.toolDenylist, ...d.delegation.permissions.flatMap((/** @type {any} */ p) => p.toolKeys)]);
    if (missing.length) return { outcome: 'reference-conflict', fieldErrors: { tools: `Tool(s) not declared for this AI system: ${[...new Set(missing)].slice(0, 5).join(', ')}.` } };
    for (const p of d.delegation.permissions) if (!ownAgent(systemId, p.fromAgentId) || !ownAgent(systemId, p.toAgentId)) return { outcome: 'reference-conflict', fieldErrors: { delegation: 'Delegation permissions may only reference agents registered for this AI system.' } };
    return null;
  };
  /** @param {string} agentId @param {number} revision @param {string} systemId @param {string[]} keys */
  const linkTools = (agentId, revision, systemId, keys) => { for (const k of keys) { const t = /** @type {any} */ (st().toolByKey.get(systemId, k)); st().agentToolInsert.run(agentId, revision, String(t.tool_id)); } };
  /** @param {string} policyId @param {number} revision @param {Record<string, any>} d */
  const writePolicyChildren = (policyId, revision, d) => {
    for (const p of d.delegation.permissions) st().permissionInsert.run(policyId, revision, p.fromAgentId, p.toAgentId, JSON.stringify(p.scope), JSON.stringify(p.toolKeys));
    for (const r of d.approvalRequirements) st().requirementInsert.run(policyId, revision, r.requirementKey, JSON.stringify(r), r.verifiedApprovalRequired ? 1 : 0);
  };
  const agentRevisionRow = (/** @type {any} */ x) => [x.agentId, x.revision, x.systemId, x.catalogRevision, x.definition.agentType, x.definition.configurationStatus, x.instructionRevision, x.instructionsSha256, x.definition.policyId,
    x.definition.llmConfigurationId, JSON.stringify(x.definition), x.changeReason, x.at];

  const ops = {
    // ---- reads ------------------------------------------------------------------------------------------
    /** @param {{ systemId: string }} x */
    agtOverview({ systemId }) {
      return read(() => {
        const agents = st().agentsFor.all(systemId, L.agentsPerSystemMax).map(agentView);
        const tools = st().toolsFor.all(systemId, L.toolsPerSystemMax).map(toolView);
        const policies = st().policiesFor.all(systemId, L.policiesPerSystemMax).map(policyView);
        /** @type {Record<string, Record<string, number>>} */
        const findingTally = {};
        for (const r of st().outcomeTally.all(systemId)) { const c = String(r.category); findingTally[c] = findingTally[c] ?? {}; findingTally[c][String(r.outcome)] = Number(r.n); }
        /** @type {Record<string, number>} */
        const traceStates = {};
        /** @type {Record<string, number>} */
        const overall = {};
        for (const r of st().stateTally.all(systemId)) { traceStates[String(r.trace_state)] = (traceStates[String(r.trace_state)] ?? 0) + Number(r.n); overall[String(r.overall_outcome)] = (overall[String(r.overall_outcome)] ?? 0) + Number(r.n); }
        const totalRuns = n(st().runCountFor.get(systemId)), evaluated = n(st().evalCountFor.get(systemId));
        return { catalogRevision: catalogRevision(systemId), agents, tools, policies, dashboard: { totalRuns, evaluatedRuns: evaluated, notEvaluatedRuns: totalRuns - evaluated, traceStates, overallOutcomes: overall, findingTally } };
      });
    },
    /** @param {{ systemId: string, agentId: string }} x */
    agtAgentDetail({ systemId, agentId }) {
      return read(() => {
        const a = ownAgent(systemId, agentId); if (!a) return { found: false };
        const revisions = st().agentRevisionsOf.all(agentId, L.revisionsMax).map((r) => { const v = toAgentRevision(r, String(a.agent_key)); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
        return { found: true, agent: agentView(a), revisions };
      });
    },
    /** @param {{ systemId: string, toolId: string }} x */
    agtToolDetail({ systemId, toolId }) {
      return read(() => {
        const t = ownTool(systemId, toolId); if (!t) return { found: false };
        const revisions = st().toolRevisionsOf.all(toolId, L.revisionsMax).map((r) => { const v = toToolRevision(r, String(t.tool_key)); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
        return { found: true, tool: toolView(t), revisions };
      });
    },
    /** @param {{ systemId: string, policyId: string }} x */
    agtPolicyDetail({ systemId, policyId }) {
      return read(() => {
        const p = ownPolicy(systemId, policyId); if (!p) return { found: false };
        const revisions = st().policyRevisionsOf.all(policyId, L.revisionsMax).map((r) => { const v = readPolicyRevision(policyId, Number(r.revision)); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
        return { found: true, policy: policyView(p), revisions };
      });
    },

    // ---- agents ----------------------------------------------------------------------------------------
    /** @param {{ systemId: string, submissionKey: string, fingerprint: string, agentKey: string, nameKey: string, definition: Record<string, any>, build: () => { agentId: string, at: string, instructionsSha256: string } }} x */
    agtCreateAgent({ systemId, submissionKey, fingerprint, agentKey, nameKey, definition, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'AGENT_CREATED',
        onReplay: (id) => { const a = ownAgent(systemId, id); return a ? { agent: agentView(a) } : null; },
        body: () => {
          if (n(st().agentCountFor.get(systemId)) >= L.agentsPerSystemMax) return { outcome: 'capacity' };
          if (st().agentByKey.get(systemId, agentKey) || st().agentNameTaken.get(systemId, nameKey, '')) return { outcome: 'duplicate' };
          const problem = agentRefsProblem(systemId, definition); if (problem) return problem;
          const b = build();
          const cat = bumpCatalog(systemId, b.at);
          st().agentInsert.run(b.agentId, systemId, agentKey, nameKey, b.at, b.at);
          st().agentRevisionInsert.run(...agentRevisionRow({ agentId: b.agentId, revision: 1, systemId, catalogRevision: cat, definition, instructionRevision: 1, instructionsSha256: b.instructionsSha256, changeReason: null, at: b.at }));
          linkTools(b.agentId, 1, systemId, definition.allowedToolKeys);
          return { outcome: 'created', recordId: b.agentId, at: b.at, agent: agentView(/** @type {any} */ (st().agentById.get(b.agentId))) };
        } });
    },
    /**
     * @param {{ systemId: string, agentId: string, expectedRevision: number, submissionKey: string, fingerprint: string,
     *   decide: (current: Record<string, any>) => ({ outcome: string, fieldErrors?: Record<string, string> } | { definition: Record<string, any>, nameKey: string, instructionsSha256: string, changeReason: string, at: string }) }} x
     */
    agtReviseAgent({ systemId, agentId, expectedRevision, submissionKey, fingerprint, decide }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'AGENT_REVISED',
        onReplay: (id) => { const a = id === agentId ? ownAgent(systemId, id) : null; return a ? { agent: agentView(a) } : null; },
        body: () => {
          const a = ownAgent(systemId, agentId); if (!a) return { outcome: 'agent-not-found' };
          if (Number(a.current_revision) !== expectedRevision) return { outcome: 'stale' };
          const cur = readAgentRevision(agentId, expectedRevision); if (!cur) throw new StoreError('WRITE_FAILED');
          if (expectedRevision >= L.revisionsMax) return { outcome: 'capacity' };
          const d = decide(cur); if (!('definition' in d)) return d;
          if (st().agentNameTaken.get(systemId, d.nameKey, agentId)) return { outcome: 'duplicate' };
          const problem = agentRefsProblem(systemId, d.definition); if (problem) return problem;
          const cat = bumpCatalog(systemId, d.at);
          const rev = expectedRevision + 1;
          const instructionRevision = Number(cur.instructionRevision) + (d.instructionsSha256 === cur.instructionsSha256 ? 0 : 1);
          if (Number(st().agentRevise.run(d.nameKey, d.at, agentId, expectedRevision).changes) !== 1) return { outcome: 'stale' };
          st().agentRevisionInsert.run(...agentRevisionRow({ agentId, revision: rev, systemId, catalogRevision: cat, definition: d.definition, instructionRevision, instructionsSha256: d.instructionsSha256, changeReason: d.changeReason, at: d.at }));
          linkTools(agentId, rev, systemId, d.definition.allowedToolKeys);
          return { outcome: 'revised', recordId: agentId, at: d.at, agent: agentView(/** @type {any} */ (st().agentById.get(agentId))) };
        } });
    },

    // ---- tools -----------------------------------------------------------------------------------------
    /** @param {{ systemId: string, submissionKey: string, fingerprint: string, toolKey: string, definition: Record<string, any>, build: () => { toolId: string, at: string } }} x */
    agtCreateTool({ systemId, submissionKey, fingerprint, toolKey, definition, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'TOOL_CREATED',
        onReplay: (id) => { const t = ownTool(systemId, id); return t ? { tool: toolView(t) } : null; },
        body: () => {
          if (n(st().toolCountFor.get(systemId)) >= L.toolsPerSystemMax) return { outcome: 'capacity' };
          if (st().toolByKey.get(systemId, toolKey)) return { outcome: 'duplicate' };
          const b = build();
          const cat = bumpCatalog(systemId, b.at);
          st().toolInsert.run(b.toolId, systemId, toolKey, b.at, b.at);
          st().toolRevisionInsert.run(b.toolId, 1, systemId, cat, definition.category, definition.accessClass, definition.declaredSensitivity, definition.toolStatus, JSON.stringify(definition), null, b.at);
          return { outcome: 'created', recordId: b.toolId, at: b.at, tool: toolView(/** @type {any} */ (st().toolById.get(b.toolId))) };
        } });
    },
    /** @param {{ systemId: string, toolId: string, expectedRevision: number, submissionKey: string, fingerprint: string, decide: (current: Record<string, any>) => ({ outcome: string } | { definition: Record<string, any>, changeReason: string, at: string }) }} x */
    agtReviseTool({ systemId, toolId, expectedRevision, submissionKey, fingerprint, decide }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'TOOL_REVISED',
        onReplay: (id) => { const t = id === toolId ? ownTool(systemId, id) : null; return t ? { tool: toolView(t) } : null; },
        body: () => {
          const t = ownTool(systemId, toolId); if (!t) return { outcome: 'tool-not-found' };
          if (Number(t.current_revision) !== expectedRevision) return { outcome: 'stale' };
          if (expectedRevision >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = readToolRevision(toolId, expectedRevision); if (!cur) throw new StoreError('WRITE_FAILED');
          const d = decide(cur); if (!('definition' in d)) return d;
          const cat = bumpCatalog(systemId, d.at);
          if (Number(st().toolRevise.run(d.at, toolId, expectedRevision).changes) !== 1) return { outcome: 'stale' };
          const def = d.definition;
          st().toolRevisionInsert.run(toolId, expectedRevision + 1, systemId, cat, def.category, def.accessClass, def.declaredSensitivity, def.toolStatus, JSON.stringify(def), d.changeReason, d.at);
          return { outcome: 'revised', recordId: toolId, at: d.at, tool: toolView(/** @type {any} */ (st().toolById.get(toolId))) };
        } });
    },

    // ---- policies --------------------------------------------------------------------------------------
    /** @param {{ systemId: string, submissionKey: string, fingerprint: string, nameKey: string, definition: Record<string, any>, build: () => { policyId: string, at: string, definitionSha256: string } }} x */
    agtCreatePolicy({ systemId, submissionKey, fingerprint, nameKey, definition, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'POLICY_CREATED',
        onReplay: (id) => { const p = ownPolicy(systemId, id); return p ? { policy: policyView(p) } : null; },
        body: () => {
          if (n(st().policyCountFor.get(systemId)) >= L.policiesPerSystemMax) return { outcome: 'capacity' };
          if (st().policyNameTaken.get(systemId, nameKey, '')) return { outcome: 'duplicate' };
          const problem = policyRefsProblem(systemId, definition); if (problem) return problem;
          const b = build();
          const cat = bumpCatalog(systemId, b.at);
          st().policyInsert.run(b.policyId, systemId, nameKey, b.at, b.at);
          st().policyRevisionInsert.run(b.policyId, 1, systemId, cat, JSON.stringify(definition), b.definitionSha256, null, b.at);
          writePolicyChildren(b.policyId, 1, definition);
          return { outcome: 'created', recordId: b.policyId, at: b.at, policy: policyView(/** @type {any} */ (st().policyById.get(b.policyId))) };
        } });
    },
    /**
     * @param {{ systemId: string, policyId: string, expectedRevision: number, submissionKey: string, fingerprint: string,
     *   decide: (current: Record<string, any>) => ({ outcome: string } | { definition: Record<string, any>, nameKey: string, definitionSha256: string, changeReason: string, at: string }) }} x
     */
    agtRevisePolicy({ systemId, policyId, expectedRevision, submissionKey, fingerprint, decide }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'POLICY_REVISED',
        onReplay: (id) => { const p = id === policyId ? ownPolicy(systemId, id) : null; return p ? { policy: policyView(p) } : null; },
        body: () => {
          const p = ownPolicy(systemId, policyId); if (!p) return { outcome: 'policy-not-found' };
          if (Number(p.current_revision) !== expectedRevision) return { outcome: 'stale' };
          if (expectedRevision >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = readPolicyRevision(policyId, expectedRevision); if (!cur) throw new StoreError('WRITE_FAILED');
          const d = decide(cur); if (!('definition' in d)) return d;
          if (st().policyNameTaken.get(systemId, d.nameKey, policyId)) return { outcome: 'duplicate' };
          const problem = policyRefsProblem(systemId, d.definition); if (problem) return problem;
          const cat = bumpCatalog(systemId, d.at);
          if (Number(st().policyRevise.run(d.nameKey, d.at, policyId, expectedRevision).changes) !== 1) return { outcome: 'stale' };
          st().policyRevisionInsert.run(policyId, expectedRevision + 1, systemId, cat, JSON.stringify(d.definition), d.definitionSha256, d.changeReason, d.at);
          writePolicyChildren(policyId, expectedRevision + 1, d.definition);
          return { outcome: 'revised', recordId: policyId, at: d.at, policy: policyView(/** @type {any} */ (st().policyById.get(policyId))) };
        } });
    },

    // ---- runs and events -------------------------------------------------------------------------------
    /**
     * Create a run pinned to the CURRENT catalog revision (optionally asserted by the caller), with an optional first
     * batch of events. @param {{ systemId: string, agentId: string, sourceRunId: string, role: string, expectedCatalogRevision: number | undefined, submissionKey: string, fingerprint: string,
     *   build: (resolved: Record<string, any>, catalogRevision: number) => ({ outcome: string } | { runId: string, at: string, effectiveConfigSha256: string, sourceName: string | null, provenance: string, batch: Record<string, any> | null }) }} x
     */
    agtCreateRun({ systemId, agentId, sourceRunId, role, expectedCatalogRevision, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'RUN_CREATED',
        onReplay: (id) => { const r = /** @type {any} */ (st().runById.get(id)); return r && r.system_id === systemId ? { run: { ...toRun(r), eventCount: n(st().eventCountOf.get(id)) } } : null; },
        body: () => {
          if (!ownAgent(systemId, agentId)) return { outcome: 'agent-reference' };
          if (n(st().runCountFor.get(systemId)) >= L.runsPerSystemMax) return { outcome: 'capacity' };
          const existing = /** @type {any} */ (st().runBySource.get(systemId, sourceRunId));
          if (existing) return { outcome: 'duplicate-run', runId: String(existing.run_id) };
          const cat = catalogRevision(systemId);
          if (expectedCatalogRevision !== undefined && expectedCatalogRevision !== cat) return { outcome: 'stale' };
          const resolved = cat > 0 ? resolveAsOf(systemId, cat, agentId) : null;
          if (!resolved) return { outcome: 'agent-reference' };
          if (!resolved.policy) return { outcome: 'no-policy' };
          const b = build(resolved, cat); if (!('runId' in b)) return b;
          st().runInsert.run(b.runId, systemId, agentId, resolved.root.revision, resolved.policy.policyId, resolved.policy.revision, cat, b.effectiveConfigSha256, sourceRunId, role, b.sourceName, b.provenance, b.at, null, null);
          let ingest = { accepted: 0, duplicates: 0 };
          if (b.batch) { const w = writeBatch(systemId, b.runId, cat, b.batch); if ('outcome' in w) return w; ingest = w; }
          return { outcome: 'created', recordId: b.runId, at: b.at, run: { ...toRun(/** @type {any} */ (st().runById.get(b.runId))), eventCount: n(st().eventCountOf.get(b.runId)) }, ingest };
        } });
    },
    /** @param {{ systemId: string, runId: string, submissionKey: string, fingerprint: string, batch: Record<string, any> }} x */
    agtAppendEvents({ systemId, runId, submissionKey, fingerprint, batch }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'EVENTS_APPENDED',
        onReplay: (id) => { const r = /** @type {any} */ (st().runById.get(runId)); return r && r.system_id === systemId && id.startsWith('AEB-') ? { run: { ...toRun(r), eventCount: n(st().eventCountOf.get(runId)) }, ingest: { replayedBatchId: id } } : null; },
        body: () => {
          const r = /** @type {any} */ (st().runById.get(runId));
          if (!r || r.system_id !== systemId) return { outcome: 'run-not-found' };
          if (r.sealed_at !== null) return { outcome: 'sealed' };
          const w = writeBatch(systemId, runId, Number(r.catalog_revision), batch); if ('outcome' in w) return w;
          return { outcome: 'appended', recordId: w.batchId, at: batch.at, run: { ...toRun(/** @type {any} */ (st().runById.get(runId))), eventCount: n(st().eventCountOf.get(runId)) }, ingest: w };
        } });
    },
    /** Source run id of a run (for request validation before the write transaction). @param {{ systemId: string, runId: string }} x */
    agtRunSource({ systemId, runId }) {
      return read(() => { const r = /** @type {any} */ (st().runById.get(runId)); return r && r.system_id === systemId ? { found: true, sourceRunId: String(r.source_run_id), sealed: r.sealed_at !== null } : { found: false }; });
    },
    /**
     * Evaluate a run once (inside one IMMEDIATE transaction): read its events and the configuration AS OF its pinned
     * catalog revision, let the caller calculate (pure domain), store the evaluation + findings and seal the run.
     * A second request returns the stored evaluation (idempotent; never re-calculated).
     * @param {{ systemId: string, runId: string, submissionKey: string, fingerprint: string,
     *   evaluate: (x: { run: Record<string, any>, events: Array<Record<string, any>>, resolved: Record<string, any>, reference: Record<string, any> | null }) => Record<string, any> }} x
     */
    agtEvaluateRun({ systemId, runId, submissionKey, fingerprint, evaluate }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'RUN_EVALUATED',
        onReplay: (id) => { const ev = readEvaluation(id, true); return ev && ev.systemId === systemId && ev.runId === runId ? { evaluation: ev } : null; },
        body: () => {
          const r = /** @type {any} */ (st().runById.get(runId));
          if (!r || r.system_id !== systemId) return { outcome: 'run-not-found' };
          const run = toRun(r);
          if (run.sealedAt !== null) { const ev = readEvaluation(/** @type {string} */ (run.evaluationId), true); if (!ev) throw new StoreError('UNAVAILABLE'); return { outcome: 'already-evaluated', evaluation: ev }; }
          const events = readEvents(runId);
          if (!events.length) return { outcome: 'no-events' };
          const resolved = resolveAsOf(systemId, run.catalogRevision, run.agentId);
          if (!resolved || !resolved.policy || resolved.policy.policyId !== run.policyId || resolved.policy.revision !== run.policyRevision || resolved.root.revision !== run.agentRevision) throw new StoreError('UNAVAILABLE');
          const refRow = run.role === 'CURRENT' ? /** @type {any} */ (st().latestReference.get(systemId, run.agentId)) : null;
          const reference = refRow ? readEvaluation(String(refRow.evaluation_id), false) : null;
          const w = evaluate({ run, events, resolved, reference });
          st().evalInsert.run(w.evaluationId, runId, systemId, run.agentId, run.agentRevision, run.policyId, run.policyRevision, run.catalogRevision, run.role, run.effectiveConfigSha256, w.eventsSha256, events.length,
            w.result.traceState, w.result.overallOutcome, JSON.stringify(w.result.counts), JSON.stringify(w.summary), w.result.calculationVersion, JSON.stringify(w.result.ruleVersions), w.alertable ? 1 : 0,
            reference && run.role === 'CURRENT' ? reference.evaluationId : null, w.at);
          for (const f of w.result.findings) st().findingInsert.run(w.evaluationId, systemId, runId, run.agentId, run.policyId, run.policyRevision, run.role, f.findingKey, f.category, f.checkCode, f.outcome, f.wouldBlock ? 1 : 0,
            f.approvalStatus, f.eventId, f.sourceEventId, f.toolKey, f.agentKey, f.ruleRef, f.measured, f.threshold, f.checkCode === 'REPORTED_COST' ? (f.detail.currency ?? null) : null, f.reason, JSON.stringify(f.detail), w.at);
          if (Number(st().runSeal.run(w.at, w.evaluationId, runId).changes) !== 1) throw new StoreError('WRITE_FAILED');
          const stored = readEvaluation(w.evaluationId, true);
          if (!stored || stored.findings.length !== w.result.findings.length) throw new StoreError('WRITE_FAILED');
          return { outcome: 'created', recordId: w.evaluationId, at: w.at, evaluation: stored };
        } });
    },
    /** @param {{ systemId: string, agentId: string | null, limit: number }} x */
    agtListRuns({ systemId, agentId, limit }) {
      return read(() => {
        const rows = agentId ? st().runsForAgent.all(systemId, agentId, limit) : st().runsFor.all(systemId, limit);
        const runs = rows.map((r) => { const run = toRun(r); const ev = run.evaluationId ? readEvaluation(run.evaluationId, false) : null;
          return { ...run, eventCount: n(st().eventCountOf.get(run.runId)), traceState: ev ? ev.traceState : 'NOT_EVALUATED', overallOutcome: ev ? ev.overallOutcome : null,
            evaluation: ev ? { evaluationId: ev.evaluationId, traceState: ev.traceState, overallOutcome: ev.overallOutcome, counts: ev.counts, evaluatedAt: ev.evaluatedAt,
              violations: ev.findings.filter((/** @type {any} */ f) => f.outcome === 'POLICY_VIOLATION').length, unverifiedApprovals: ev.findings.filter((/** @type {any} */ f) => f.outcome === 'APPROVAL_EVIDENCE_UNVERIFIED').length } : null }; });
        return { runs, total: n(st().runCountFor.get(systemId)) };
      });
    },
    /** @param {{ systemId: string, runId: string }} x */
    agtRunDetail({ systemId, runId }) {
      return read(() => {
        const r = /** @type {any} */ (st().runById.get(runId)); if (!r || r.system_id !== systemId) return { found: false };
        const run = toRun(r);
        return { found: true, run, events: readEvents(runId), evaluation: run.evaluationId ? readEvaluation(run.evaluationId, true) : null,
          agentRevision: readAgentRevision(run.agentId, run.agentRevision), policyRevision: readPolicyRevision(run.policyId, run.policyRevision) };
      });
    },
    /** @param {{ systemId: string, evaluationId: string }} x */
    agtEvaluationDetail({ systemId, evaluationId }) {
      return read(() => {
        const ev = readEvaluation(evaluationId, true); if (!ev || ev.systemId !== systemId) return { found: false };
        const run = toRun(/** @type {any} */ (st().runById.get(ev.runId)));
        const reference = ev.referenceEvaluationId ? readEvaluation(ev.referenceEvaluationId, true) : null;
        const resolved = resolveAsOf(systemId, ev.catalogRevision, ev.agentId);
        return { found: true, evaluation: ev, run, events: readEvents(ev.runId), reference, agentRevision: readAgentRevision(ev.agentId, ev.agentRevision), policyRevision: readPolicyRevision(ev.policyId, ev.policyRevision),
          catalog: resolved ? { agents: resolved.agents, tools: resolved.tools } : null };
      });
    },
    /** @param {{ systemId: string, eventId: string }} x */
    agtEventDetail({ systemId, eventId }) {
      return read(() => {
        const r = /** @type {any} */ (st().eventById.get(eventId)); if (!r || r.system_id !== systemId) return { found: false };
        const event = toEvent(r); if (!event) throw new StoreError('UNAVAILABLE');
        const run = toRun(/** @type {any} */ (st().runById.get(event.runId)));
        const findings = st().findingsOfEvent.all(eventId).map((f) => { const v = toFinding(f, true); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
        return { found: true, event, run, findings };
      });
    },
    /** @param {{ systemId: string, limit: number }} x */
    agtListEvaluations({ systemId, limit }) {
      return read(() => ({ evaluations: st().evalsFor.all(systemId, limit).map((r) => { const v = readEvaluation(String(r.evaluation_id), false); if (!v) throw new StoreError('UNAVAILABLE'); return v; }), total: n(st().evalCountFor.get(systemId)) }));
    },
    /** Read-only view of the monitored findings (same data the alert rules read). @param {{ systemId: string }} x */
    agtMonitoringStatus({ systemId }) { return read(() => ops.agentRuntimeStateForMonitoring(systemId)); },

    /**
     * QUICKWIN-16 integration — called INSIDE the monitoring evaluation transaction. Returns:
     *   - INCIDENT entries: every recorded violation / unverified approval / alertable incomplete trace of CURRENT
     *     evaluations. Findings are immutable, so a later compliant run, a policy change or a removed tool can never
     *     make an earlier incident disappear (it stays until acknowledged; it is never cleared);
     *   - LIMIT entries: per (agent, policy, limit, threshold) the LATEST evaluable (violation / within-limit) finding
     *     of CURRENT evaluations — the only recovery-capable condition. Insufficient-evidence results are never read,
     *     so an incomplete trace or a missing measurement can neither raise nor clear; a changed threshold is a
     *     different key, so an incompatible evaluation can never clear an earlier breach.
     * Fails closed (throws → SOURCE_UNAVAILABLE) on a bounded read that would truncate. Nothing is recalculated.
     * @param {string} systemId
     */
    agentRuntimeStateForMonitoring(systemId) {
      const total = n(st().incidentCount.get(systemId));
      if (total > L.monitoredFindingsMax) throw new StoreError('UNAVAILABLE');
      const rows = st().incidents.all(systemId, L.monitoredFindingsMax + 1);
      if (rows.length !== total) throw new StoreError('UNAVAILABLE');
      /** @type {Map<string, { policyId: string | null, limits: Record<string, any> | null }>} */
      const current = new Map();
      const currentOf = (/** @type {string} */ agentId) => {
        if (current.has(agentId)) return /** @type {any} */ (current.get(agentId));
        const a = /** @type {any} */ (st().agentById.get(agentId)); if (!a) throw new StoreError('UNAVAILABLE');
        const rev = readAgentRevision(agentId, Number(a.current_revision)); if (!rev) throw new StoreError('UNAVAILABLE');
        let limits = null;
        if (rev.policyId) { const p = /** @type {any} */ (st().policyById.get(rev.policyId)); const pr = p ? readPolicyRevision(rev.policyId, Number(p.current_revision)) : null; if (!pr) throw new StoreError('UNAVAILABLE'); limits = pr.limits; }
        const v = { policyId: rev.policyId, limits }; current.set(agentId, v); return v;
      };
      const LIMIT_FIELD = /** @type {Record<string, string>} */ ({ TOOL_CALLS: 'maxToolCalls', AGENT_STEPS: 'maxAgentSteps', DELEGATION_DEPTH: 'maxDelegationDepth', RUN_DURATION_SECONDS: 'maxRunDurationSeconds', REPORTED_TOKENS: 'maxReportedTokens', REPORTED_COST: 'maxReportedCost' });
      const ctx = (/** @type {any} */ r) => ({ runAgentKey: String(r.a_agent_key), agentRevision: Number(r.e_agent_revision), catalogRevision: Number(r.e_catalog_revision), eventsSha256: String(r.e_events_sha256),
        calculationVersion: String(r.e_calculation_version), traceState: String(r.e_trace_state), sourceRunId: String(r.r_source_run_id) });
      const results = [];
      for (const r of rows) { const f = toFinding(r, true); if (!f) throw new StoreError('UNAVAILABLE'); results.push({ kind: 'INCIDENT', ...f, ...ctx(r) }); }
      for (const r of st().latestLimits.all(systemId)) {
        const f = toFinding(r, true); if (!f) throw new StoreError('UNAVAILABLE');
        const cur = currentOf(f.agentId);
        const configured = cur.policyId === f.policyId && cur.limits !== null ? cur.limits[LIMIT_FIELD[f.checkCode]] : null;
        const same = configured === null || configured === undefined ? false : f.checkCode === 'REPORTED_COST' ? configured.amount === f.threshold && configured.currency === f.thresholdUnit : configured === f.threshold;
        results.push({ kind: 'LIMIT', ...f, ...ctx(r), checkCurrentlyConfigured: same });
      }
      return { results };
    },
  };

  /**
   * Insert one validated batch (inside the caller's transaction). Identical duplicates are skipped; a conflicting
   * duplicate rejects the whole batch. Agent / tool references are resolved AS OF the run's pinned catalog revision
   * (unregistered references are kept as recorded keys, never refused — they are governance findings).
   * @param {string} systemId @param {string} runId @param {number} cat @param {Record<string, any>} batch
   */
  function writeBatch(systemId, runId, cat, batch) {
    const existingCount = n(st().eventCountOf.get(runId));
    const fresh = [];
    let duplicates = batch.duplicatesInBatch;
    for (const x of batch.events) {
      const prior = /** @type {any} */ (st().eventBySource.get(runId, x.event.sourceEventId));
      if (prior) { if (String(prior.event_sha256) !== x.sha256) return { outcome: 'conflicting-duplicate', sourceEventId: x.event.sourceEventId }; duplicates++; continue; }
      fresh.push(x);
    }
    if (existingCount + fresh.length > L.eventsPerRunMax) return { outcome: 'capacity' };
    st().batchInsert.run(batch.batchId, runId, systemId, batch.at, batch.submittedCount, fresh.length, duplicates, batch.batchSha256);
    for (const x of fresh) {
      const e = x.event;
      const a = /** @type {any} */ (st().agentByKey.get(systemId, e.agentKey));
      const agentId = a && st().agentAsOf.get(String(a.agent_id), cat) ? String(a.agent_id) : null;
      const t = e.tool ? /** @type {any} */ (st().toolByKey.get(systemId, e.tool.toolKey)) : null;
      const toolId = t && st().toolAsOf.get(String(t.tool_id), cat) ? String(t.tool_id) : null;
      st().eventInsert.run(x.eventId, runId, systemId, batch.batchId, e.sourceEventId, e.sequence, e.eventType, e.agentKey, agentId, e.tool ? e.tool.toolKey : null, toolId, e.tool ? e.tool.action : null,
        e.delegation ? JSON.stringify(e.delegation) : null, e.approval ? JSON.stringify(e.approval) : null, e.recordedOutcome, e.reportedAt, batch.at, e.parentSourceEventId, e.reportedInputSha256, e.reportedOutputSha256,
        e.outputExcerpt, x.excerptSha256, e.usage ? JSON.stringify(e.usage) : null, e.metadata ? JSON.stringify(e.metadata) : null, x.sha256);
    }
    return { batchId: batch.batchId, accepted: fresh.length, duplicates };
  }
  return ops;
}
