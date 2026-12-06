/**
 * QUICKWIN-19 — LLM & RAG governance persistence inside the AI system REGISTRY SQLite database.
 *
 * Additive tables only (no existing table is altered). Every row has real foreign keys, so a finding always resolves
 *   system → configuration revision → prompt revision → knowledge snapshot → document revision → chunk
 *          → suite revision → test case → evaluation → recorded execution → metric result → finding,
 * and the existing governance-alert tables link the finding to its rule and alert.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), the system
 *     (exists, not retired), the owning configuration and any expected revision (optimistic concurrency) and every
 *     cross-reference (same system, same configuration, same snapshot); any failure rolls everything back;
 *   - metric calculation happens BEFORE the transaction (service + pure domain); the schema refuses a finding whose
 *     outcome disagrees with its value, threshold and direction, and a metric whose status disagrees with its value;
 *   - revisions, chunks, snapshots, test cases, evaluations, executions, metrics, findings and submission keys are
 *     never updated or deleted (triggers refuse it — defence in depth, not tamper-proofing);
 *   - prompts, chunks and responses are stored as inert text; nothing stored here is ever executed or fetched.
 */
import {
  APPLICATION_TYPES, TEST_CATEGORIES, EVALUATION_ROLES, METRIC_IDS, METRIC_STATUSES, CHECK_TYPES, FINDING_OUTCOMES, VALID_FINDING_OUTCOMES, DIRECTIONS, COVERAGE_STATUSES, OVERALL_STATUSES,
  LLM_LIMITS, IDENTITY_STATUS, REFERENCE_LABEL,
} from '../contracts/llmRagGovernanceContract.mjs';
import { configuredChecks, checkKeyOf } from '../domain/llmRagEvaluation.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const ACTOR = `recorded_by TEXT CHECK (recorded_by IS NULL),
  actor_verification TEXT NOT NULL CHECK (actor_verification = 'unverified')`;
const HISTORY_TABLES = ['llm_rag_configuration_revisions', 'llm_rag_prompt_revisions', 'llm_rag_knowledge_sources', 'llm_rag_document_revisions', 'llm_rag_chunks', 'llm_rag_snapshots', 'llm_rag_snapshot_documents',
  'llm_rag_suite_revisions', 'llm_rag_test_cases', 'llm_rag_evaluations', 'llm_rag_executions', 'llm_rag_metric_results', 'llm_rag_findings', 'llm_rag_submissions'];
const POINTER_TABLES = ['llm_rag_configurations', 'llm_rag_prompt_templates', 'llm_rag_documents', 'llm_rag_suites'];
const FINDING_METRIC_IDS = [...METRIC_IDS];

export const LLM_RAG_GOVERNANCE_SCHEMA = `
CREATE TABLE IF NOT EXISTS llm_rag_configurations (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  configuration_id     TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  application_name_key TEXT    NOT NULL,
  application_type     TEXT    NOT NULL CHECK (application_type IN (${list(APPLICATION_TYPES)})),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  active_reference_evaluation_id TEXT REFERENCES llm_rag_evaluations(evaluation_id),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  created_by           TEXT    CHECK (created_by IS NULL),
  actor_verification   TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  UNIQUE (system_id, application_name_key)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_configuration_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  application_type     TEXT    NOT NULL CHECK (application_type IN (${list(APPLICATION_TYPES)})),
  application_name     TEXT    NOT NULL,
  model_provider       TEXT    NOT NULL,
  model_name           TEXT    NOT NULL,
  model_version        TEXT    NOT NULL,
  definition           TEXT    NOT NULL,
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (configuration_id, revision),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_prompt_templates (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt_template_id   TEXT    NOT NULL UNIQUE,
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  name_key             TEXT    NOT NULL,
  name                 TEXT    NOT NULL,
  purpose              TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (configuration_id, name_key)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_prompt_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt_template_id   TEXT    NOT NULL REFERENCES llm_rag_prompt_templates(prompt_template_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL,
  configuration_revision INTEGER NOT NULL,
  model_version        TEXT    NOT NULL,
  content              TEXT    NOT NULL,
  variables            TEXT    NOT NULL,
  content_sha256       TEXT    NOT NULL CHECK (length(content_sha256) = 64),
  change_description   TEXT,
  approval_state       TEXT    NOT NULL CHECK (approval_state = 'NOT_APPROVED'),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (prompt_template_id, revision),
  FOREIGN KEY (configuration_id, configuration_revision) REFERENCES llm_rag_configuration_revisions(configuration_id, revision),
  CHECK ((revision = 1) = (change_description IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_knowledge_sources (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  knowledge_source_id  TEXT    NOT NULL UNIQUE,
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  source_key           TEXT    NOT NULL,
  title                TEXT    NOT NULL,
  description          TEXT    NOT NULL,
  trust_state          TEXT    NOT NULL CHECK (trust_state = 'NOT_VERIFIED'),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (configuration_id, source_key)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_documents (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id          TEXT    NOT NULL UNIQUE,
  knowledge_source_id  TEXT    NOT NULL REFERENCES llm_rag_knowledge_sources(knowledge_source_id),
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  document_key         TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (configuration_id, document_key)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_document_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id          TEXT    NOT NULL REFERENCES llm_rag_documents(document_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  title                TEXT    NOT NULL,
  source_format        TEXT    NOT NULL CHECK (source_format IN ('JSON', 'CSV')),
  chunk_count          INTEGER NOT NULL CHECK (chunk_count >= 1),
  content_sha256       TEXT    NOT NULL CHECK (length(content_sha256) = 64),
  change_description   TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (document_id, revision),
  CHECK ((revision = 1) = (change_description IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_chunks (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  chunk_id             TEXT    NOT NULL UNIQUE,
  document_id          TEXT    NOT NULL,
  document_revision    INTEGER NOT NULL,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  chunk_key            TEXT    NOT NULL,
  ordinal              INTEGER NOT NULL CHECK (ordinal >= 0),
  text                 TEXT    NOT NULL,
  text_sha256          TEXT    NOT NULL CHECK (length(text_sha256) = 64),
  UNIQUE (document_id, document_revision, chunk_key),
  FOREIGN KEY (document_id, document_revision) REFERENCES llm_rag_document_revisions(document_id, revision)
) STRICT;
CREATE INDEX IF NOT EXISTS llm_rag_chunks_by_key ON llm_rag_chunks (configuration_id, chunk_key);
CREATE TABLE IF NOT EXISTS llm_rag_snapshots (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  snapshot_id          TEXT    NOT NULL UNIQUE,
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  label                TEXT    NOT NULL,
  snapshot_sha256      TEXT    NOT NULL CHECK (length(snapshot_sha256) = 64),
  document_count       INTEGER NOT NULL CHECK (document_count >= 1),
  chunk_count          INTEGER NOT NULL CHECK (chunk_count >= 1),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR}
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_snapshot_documents (
  snapshot_id          TEXT    NOT NULL REFERENCES llm_rag_snapshots(snapshot_id),
  document_id          TEXT    NOT NULL,
  document_revision    INTEGER NOT NULL,
  PRIMARY KEY (snapshot_id, document_id),
  FOREIGN KEY (document_id, document_revision) REFERENCES llm_rag_document_revisions(document_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_suites (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  suite_id             TEXT    NOT NULL UNIQUE,
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  name_key             TEXT    NOT NULL,
  name                 TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (configuration_id, name_key)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_suite_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  suite_id             TEXT    NOT NULL REFERENCES llm_rag_suites(suite_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  knowledge_snapshot_id TEXT   REFERENCES llm_rag_snapshots(snapshot_id),
  minimum_case_coverage REAL   NOT NULL CHECK (minimum_case_coverage BETWEEN 0.5 AND 1),
  test_case_count      INTEGER NOT NULL CHECK (test_case_count >= 1),
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (suite_id, revision),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_test_cases (
  suite_id             TEXT    NOT NULL,
  suite_revision       INTEGER NOT NULL,
  test_case_key        TEXT    NOT NULL,
  test_case_revision   INTEGER NOT NULL CHECK (test_case_revision >= 1),
  ordinal              INTEGER NOT NULL CHECK (ordinal >= 0),
  category             TEXT    NOT NULL CHECK (category IN (${list(TEST_CATEGORIES)})),
  rubric_sha256        TEXT    NOT NULL CHECK (length(rubric_sha256) = 64),
  definition           TEXT    NOT NULL,
  PRIMARY KEY (suite_id, suite_revision, test_case_key),
  FOREIGN KEY (suite_id, suite_revision) REFERENCES llm_rag_suite_revisions(suite_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_evaluations (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  evaluation_id        TEXT    NOT NULL UNIQUE,
  window_id            TEXT    NOT NULL UNIQUE,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  application_type     TEXT    NOT NULL CHECK (application_type IN (${list(APPLICATION_TYPES)})),
  model_provider       TEXT    NOT NULL,
  model_name           TEXT    NOT NULL,
  model_version        TEXT    NOT NULL,
  role                 TEXT    NOT NULL CHECK (role IN (${list(EVALUATION_ROLES)})),
  suite_id             TEXT    NOT NULL,
  suite_revision       INTEGER NOT NULL,
  prompt_template_id   TEXT    NOT NULL,
  prompt_revision      INTEGER NOT NULL,
  knowledge_snapshot_id TEXT   REFERENCES llm_rag_snapshots(snapshot_id),
  reference_evaluation_id TEXT REFERENCES llm_rag_evaluations(evaluation_id),
  window_start         TEXT    NOT NULL,
  window_end           TEXT    NOT NULL,
  source_name          TEXT    NOT NULL,
  provenance           TEXT    NOT NULL,
  source_sha256        TEXT    NOT NULL CHECK (length(source_sha256) = 64),
  source_bytes         INTEGER NOT NULL CHECK (source_bytes >= 1),
  execution_count      INTEGER NOT NULL CHECK (execution_count >= 1),
  submitted_at         TEXT    NOT NULL,
  coverage_status      TEXT    NOT NULL CHECK (coverage_status IN (${list(COVERAGE_STATUSES)})),
  overall_status       TEXT    NOT NULL CHECK (overall_status IN (${list(OVERALL_STATUSES)})),
  summary              TEXT    NOT NULL,
  metric_versions      TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (configuration_id, role, suite_id, suite_revision, prompt_template_id, prompt_revision, source_sha256, window_start, window_end),
  FOREIGN KEY (configuration_id, configuration_revision) REFERENCES llm_rag_configuration_revisions(configuration_id, revision),
  FOREIGN KEY (suite_id, suite_revision) REFERENCES llm_rag_suite_revisions(suite_id, revision),
  FOREIGN KEY (prompt_template_id, prompt_revision) REFERENCES llm_rag_prompt_revisions(prompt_template_id, revision),
  CHECK (window_start < window_end),
  CHECK (role = 'CURRENT' OR coverage_status = 'COMPLETE'),
  CHECK ((coverage_status = 'INSUFFICIENT') = (overall_status = 'INSUFFICIENT_DATA'))
) STRICT;
CREATE INDEX IF NOT EXISTS llm_rag_evaluations_by_system ON llm_rag_evaluations (system_id, seq);
CREATE TABLE IF NOT EXISTS llm_rag_executions (
  evaluation_id        TEXT    NOT NULL REFERENCES llm_rag_evaluations(evaluation_id),
  test_case_key        TEXT    NOT NULL,
  ordinal              INTEGER NOT NULL CHECK (ordinal >= 0),
  input_text           TEXT    NOT NULL,
  response_text        TEXT    NOT NULL,
  response_sha256      TEXT    NOT NULL CHECK (length(response_sha256) = 64),
  retrievals           TEXT    NOT NULL,
  citations            TEXT    NOT NULL,
  latency_ms           INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  prompt_tokens        INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
  completion_tokens    INTEGER CHECK (completion_tokens IS NULL OR completion_tokens >= 0),
  PRIMARY KEY (evaluation_id, test_case_key)
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_metric_results (
  evaluation_id        TEXT    NOT NULL REFERENCES llm_rag_evaluations(evaluation_id),
  test_case_key        TEXT    NOT NULL,
  metric_id            TEXT    NOT NULL CHECK (metric_id IN (${list(METRIC_IDS)})),
  metric_version       TEXT    NOT NULL,
  status               TEXT    NOT NULL CHECK (status IN (${list(METRIC_STATUSES)})),
  value                REAL,
  reason               TEXT,
  detail               TEXT    NOT NULL,
  PRIMARY KEY (evaluation_id, test_case_key, metric_id),
  FOREIGN KEY (evaluation_id, test_case_key) REFERENCES llm_rag_executions(evaluation_id, test_case_key),
  CHECK ((status = 'EVALUATED') = (value IS NOT NULL)),
  CHECK ((status = 'EVALUATED') = (reason IS NULL)),
  CHECK (metric_id <> 'SEMANTIC_GROUNDING' OR status = 'NOT_EVALUATED')
) STRICT;
CREATE TABLE IF NOT EXISTS llm_rag_findings (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  evaluation_id        TEXT    NOT NULL REFERENCES llm_rag_evaluations(evaluation_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  configuration_id     TEXT    NOT NULL REFERENCES llm_rag_configurations(configuration_id),
  configuration_revision INTEGER NOT NULL,
  role                 TEXT    NOT NULL CHECK (role IN (${list(EVALUATION_ROLES)})),
  suite_id             TEXT    NOT NULL,
  suite_revision       INTEGER NOT NULL,
  test_case_key        TEXT    NOT NULL,
  test_case_revision   INTEGER NOT NULL CHECK (test_case_revision >= 1),
  test_category        TEXT    NOT NULL CHECK (test_category IN (${list(TEST_CATEGORIES)})),
  check_type           TEXT    NOT NULL CHECK (check_type IN (${list(CHECK_TYPES)})),
  check_key            TEXT    NOT NULL,
  metric_id            TEXT    NOT NULL CHECK (metric_id IN (${list(FINDING_METRIC_IDS)})),
  metric_version       TEXT    NOT NULL,
  direction            TEXT    NOT NULL CHECK (direction IN (${list(DIRECTIONS)})),
  value                REAL,
  threshold            REAL    NOT NULL CHECK (threshold >= 0 AND threshold <= 1),
  outcome              TEXT    NOT NULL CHECK (outcome IN (${list(FINDING_OUTCOMES)})),
  reason               TEXT,
  detail               TEXT    NOT NULL,
  evaluated_at         TEXT    NOT NULL,
  UNIQUE (evaluation_id, check_key),
  FOREIGN KEY (suite_id, suite_revision, test_case_key) REFERENCES llm_rag_test_cases(suite_id, suite_revision, test_case_key),
  CHECK ((outcome IN (${list(VALID_FINDING_OUTCOMES)})) = (value IS NOT NULL)),
  CHECK ((outcome IN (${list(VALID_FINDING_OUTCOMES)})) = (reason IS NULL)),
  CHECK (value IS NULL OR (outcome = 'BREACH') = (CASE direction WHEN 'BELOW_MINIMUM' THEN value < threshold ELSE value > threshold END))
) STRICT;
CREATE INDEX IF NOT EXISTS llm_rag_findings_latest ON llm_rag_findings (system_id, role, configuration_id, check_key, outcome, seq);
CREATE TABLE IF NOT EXISTS llm_rag_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
${POINTER_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, 'LLM & RAG governance records are retained'); END;`).join('\n')}
${HISTORY_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, 'LLM & RAG governance history is retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, 'LLM & RAG governance history is retained unchanged'); END;`).join('\n')}
`;

/** @param {unknown} s */
const json = (s) => { try { return JSON.parse(String(s)); } catch { return null; } };
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const nNum = (/** @type {unknown} */ v) => (v === null ? null : Number(v));
const nStr = (/** @type {unknown} */ v) => (v === null ? null : String(v));
const identity = Object.freeze({ recordedBy: null, actorVerification: 'unverified', identityStatus: IDENTITY_STATUS });

const C_COLS = 'configuration_id, system_id, application_type, current_revision, active_reference_evaluation_id, created_at, updated_at';
const CR_COLS = 'configuration_id, system_id, revision, application_type, application_name, model_provider, model_name, model_version, definition, change_reason, recorded_at';
const PT_COLS = 'prompt_template_id, configuration_id, system_id, name, purpose, current_revision, created_at, updated_at';
const PR_COLS = 'prompt_template_id, revision, system_id, configuration_id, configuration_revision, model_version, content, variables, content_sha256, change_description, approval_state, recorded_at';
const KS_COLS = 'knowledge_source_id, configuration_id, system_id, source_key, title, description, trust_state, recorded_at';
const D_COLS = 'document_id, knowledge_source_id, configuration_id, system_id, document_key, current_revision, created_at, updated_at';
const DR_COLS = 'document_id, revision, system_id, configuration_id, title, source_format, chunk_count, content_sha256, change_description, recorded_at';
const CH_COLS = 'chunk_id, document_id, document_revision, chunk_key, ordinal, text, text_sha256';
const SN_COLS = 'snapshot_id, configuration_id, system_id, label, snapshot_sha256, document_count, chunk_count, recorded_at';
const S_COLS = 'suite_id, configuration_id, system_id, name, current_revision, created_at, updated_at';
const SR_COLS = 'suite_id, revision, system_id, configuration_id, knowledge_snapshot_id, minimum_case_coverage, test_case_count, change_reason, recorded_at';
const TC_COLS = 'suite_id, suite_revision, test_case_key, test_case_revision, ordinal, category, rubric_sha256, definition';
const EV_COLS = 'evaluation_id, window_id, system_id, configuration_id, configuration_revision, application_type, model_provider, model_name, model_version, role, suite_id, suite_revision, prompt_template_id, prompt_revision, knowledge_snapshot_id, reference_evaluation_id, window_start, window_end, source_name, provenance, source_sha256, source_bytes, execution_count, submitted_at, coverage_status, overall_status, summary, metric_versions';
const EX_COLS = 'evaluation_id, test_case_key, ordinal, input_text, response_text, response_sha256, retrievals, citations, latency_ms, prompt_tokens, completion_tokens';
const M_COLS = 'evaluation_id, test_case_key, metric_id, metric_version, status, value, reason, detail';
const F_COLS = 'evaluation_id, system_id, configuration_id, configuration_revision, role, suite_id, suite_revision, test_case_key, test_case_revision, test_category, check_type, check_key, metric_id, metric_version, direction, value, threshold, outcome, reason, detail, evaluated_at';
const q = (/** @type {string} */ cols) => cols.split(',').map(() => '?').join(', ');

/** @param {Record<string, unknown>} r */
const toRevision = (r) => { const d = json(r.definition); if (!isObj(d)) return null; return { configurationId: String(r.configuration_id), systemId: String(r.system_id), revision: Number(r.revision), ...d, applicationType: String(r.application_type),
  applicationName: String(r.application_name), modelProvider: String(r.model_provider), modelName: String(r.model_name), modelVersion: String(r.model_version), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), ...identity }; };
/** @param {Record<string, unknown>} r */
const toPromptRevision = (r, withContent = true) => { const v = json(r.variables); if (!Array.isArray(v)) return null; return { promptTemplateId: String(r.prompt_template_id), revision: Number(r.revision), configurationId: String(r.configuration_id),
  configurationRevision: Number(r.configuration_revision), modelVersion: String(r.model_version), ...(withContent ? { content: String(r.content) } : {}), contentLength: String(r.content).length, variables: v, contentSha256: String(r.content_sha256),
  changeDescription: nStr(r.change_description), approvalState: String(r.approval_state), recordedAt: String(r.recorded_at), ...identity }; };
/** @param {Record<string, unknown>} r */
const toSource = (r) => ({ knowledgeSourceId: String(r.knowledge_source_id), configurationId: String(r.configuration_id), systemId: String(r.system_id), sourceKey: String(r.source_key), title: String(r.title),
  description: String(r.description), trustState: String(r.trust_state), recordedAt: String(r.recorded_at), ...identity });
/** @param {Record<string, unknown>} r */
const toDocRevision = (r) => ({ documentId: String(r.document_id), revision: Number(r.revision), title: String(r.title), sourceFormat: String(r.source_format), chunkCount: Number(r.chunk_count), contentSha256: String(r.content_sha256),
  changeDescription: nStr(r.change_description), recordedAt: String(r.recorded_at), ...identity });
/** @param {Record<string, unknown>} r */
const toChunk = (r) => ({ chunkId: String(r.chunk_id), documentId: String(r.document_id), documentRevision: Number(r.document_revision), chunkKey: String(r.chunk_key), ordinal: Number(r.ordinal), text: String(r.text), textSha256: String(r.text_sha256) });
/** @param {Record<string, unknown>} r */
const toSnapshot = (r) => ({ snapshotId: String(r.snapshot_id), configurationId: String(r.configuration_id), systemId: String(r.system_id), label: String(r.label), snapshotSha256: String(r.snapshot_sha256),
  documentCount: Number(r.document_count), chunkCount: Number(r.chunk_count), recordedAt: String(r.recorded_at), ...identity });
/** @param {Record<string, unknown>} r */
const toSuiteRevision = (r) => ({ suiteId: String(r.suite_id), revision: Number(r.revision), configurationId: String(r.configuration_id), knowledgeSnapshotId: nStr(r.knowledge_snapshot_id), minimumCaseCoverage: Number(r.minimum_case_coverage),
  testCaseCount: Number(r.test_case_count), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), ...identity });
/** @param {Record<string, unknown>} r */
const toTestCase = (r) => { const d = json(r.definition); if (!isObj(d)) return null; return { ...d, testCaseKey: String(r.test_case_key), testCaseRevision: Number(r.test_case_revision), category: String(r.category), rubricSha256: String(r.rubric_sha256), ordinal: Number(r.ordinal) }; };
/** @param {Record<string, unknown>} r */
const toEvaluation = (r) => {
  const summary = json(r.summary), mv = json(r.metric_versions);
  if (!isObj(summary) || !isObj(mv)) return null;
  return { evaluationId: String(r.evaluation_id), windowId: String(r.window_id), systemId: String(r.system_id), configurationId: String(r.configuration_id), configurationRevision: Number(r.configuration_revision),
    applicationType: String(r.application_type), modelProvider: String(r.model_provider), modelName: String(r.model_name), modelVersion: String(r.model_version), role: String(r.role),
    label: r.role === 'REFERENCE' ? REFERENCE_LABEL : null, suiteId: String(r.suite_id), suiteRevision: Number(r.suite_revision), promptTemplateId: String(r.prompt_template_id), promptRevision: Number(r.prompt_revision),
    knowledgeSnapshotId: nStr(r.knowledge_snapshot_id), referenceEvaluationId: nStr(r.reference_evaluation_id), windowStart: String(r.window_start), windowEnd: String(r.window_end), sourceName: String(r.source_name),
    provenance: String(r.provenance), sourceSha256: String(r.source_sha256), sourceBytes: Number(r.source_bytes), executionCount: Number(r.execution_count), submittedAt: String(r.submitted_at), evaluatedAt: String(r.submitted_at),
    coverageStatus: String(r.coverage_status), overallStatus: String(r.overall_status), summary, metricVersions: mv, ...identity };
};
/** @param {Record<string, unknown>} r @param {boolean} withDetail */
const toFinding = (r, withDetail) => {
  const detail = json(r.detail);
  if (!isObj(detail)) return null;
  return { evaluationId: String(r.evaluation_id), configurationRevision: Number(r.configuration_revision), role: String(r.role), suiteId: String(r.suite_id), suiteRevision: Number(r.suite_revision), testCaseKey: String(r.test_case_key),
    testCaseRevision: Number(r.test_case_revision), testCategory: String(r.test_category), checkType: String(r.check_type), checkKey: String(r.check_key), metricId: String(r.metric_id), metricVersion: String(r.metric_version),
    direction: String(r.direction), value: nNum(r.value), threshold: Number(r.threshold), outcome: String(r.outcome), reason: nStr(r.reason), evaluatedAt: String(r.evaluated_at), ...(withDetail ? { detail } : {}) };
};
/** @param {Record<string, unknown>} r */
const toExecution = (r) => { const ret = json(r.retrievals), cit = json(r.citations); if (!Array.isArray(ret) || !Array.isArray(cit)) return null;
  return { testCaseKey: String(r.test_case_key), ordinal: Number(r.ordinal), input: String(r.input_text), response: String(r.response_text), responseSha256: String(r.response_sha256), retrievals: ret, citations: cit,
    latencyMs: nNum(r.latency_ms), promptTokens: nNum(r.prompt_tokens), completionTokens: nNum(r.completion_tokens), suppliedMetadata: 'USER_SUPPLIED_UNVERIFIED' }; };
/** @param {Record<string, unknown>} r */
const toMetric = (r) => { const d = json(r.detail); if (!isObj(d)) return null; return { testCaseKey: String(r.test_case_key), metricId: String(r.metric_id), metricVersion: String(r.metric_version), status: String(r.status), value: nNum(r.value), reason: nStr(r.reason), detail: d }; };

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 * }} deps
 */
export function createLlmRagGovernanceOps({ getDb, isAvailable, rollback, StoreError }) {
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let s = {};
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (!s.configById) {
      const P = (/** @type {string} */ sql) => db.prepare(sql);
      s = {
        system: P('SELECT system_id, lifecycle_stage FROM registered_ai_systems WHERE system_id = ?'),
        configsFor: P(`SELECT ${C_COLS} FROM llm_rag_configurations WHERE system_id = ? ORDER BY seq ASC LIMIT ?`),
        configCountFor: P('SELECT COUNT(*) AS n FROM llm_rag_configurations WHERE system_id = ?'),
        configById: P(`SELECT ${C_COLS} FROM llm_rag_configurations WHERE configuration_id = ?`),
        configNameTaken: P('SELECT configuration_id FROM llm_rag_configurations WHERE system_id = ? AND application_name_key = ?'),
        configInsert: P(`INSERT INTO llm_rag_configurations (configuration_id, system_id, application_name_key, application_type, current_revision, active_reference_evaluation_id, created_at, updated_at, created_by, actor_verification) VALUES (?, ?, ?, ?, 1, NULL, ?, ?, NULL, 'unverified')`),
        configRevise: P('UPDATE llm_rag_configurations SET current_revision = current_revision + 1, application_name_key = ?, updated_at = ? WHERE configuration_id = ? AND current_revision = ?'),
        configSetReference: P('UPDATE llm_rag_configurations SET active_reference_evaluation_id = ?, updated_at = ? WHERE configuration_id = ? AND current_revision = ?'),
        revisionInsert: P(`INSERT INTO llm_rag_configuration_revisions (${CR_COLS}, recorded_by, actor_verification) VALUES (${q(CR_COLS)}, NULL, 'unverified')`),
        revision: P(`SELECT ${CR_COLS} FROM llm_rag_configuration_revisions WHERE configuration_id = ? AND revision = ?`),
        revisionsFor: P(`SELECT ${CR_COLS} FROM llm_rag_configuration_revisions WHERE configuration_id = ? ORDER BY revision DESC LIMIT ?`),
        promptsFor: P(`SELECT ${PT_COLS} FROM llm_rag_prompt_templates WHERE configuration_id = ? ORDER BY seq ASC LIMIT ?`),
        promptCountFor: P('SELECT COUNT(*) AS n FROM llm_rag_prompt_templates WHERE configuration_id = ?'),
        promptById: P(`SELECT ${PT_COLS} FROM llm_rag_prompt_templates WHERE prompt_template_id = ?`),
        promptNameTaken: P('SELECT prompt_template_id FROM llm_rag_prompt_templates WHERE configuration_id = ? AND name_key = ?'),
        promptInsert: P('INSERT INTO llm_rag_prompt_templates (prompt_template_id, configuration_id, system_id, name_key, name, purpose, current_revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)'),
        promptBump: P('UPDATE llm_rag_prompt_templates SET current_revision = current_revision + 1, updated_at = ? WHERE prompt_template_id = ? AND current_revision = ?'),
        promptRevisionInsert: P(`INSERT INTO llm_rag_prompt_revisions (${PR_COLS}, recorded_by, actor_verification) VALUES (${q(PR_COLS)}, NULL, 'unverified')`),
        promptRevision: P(`SELECT ${PR_COLS} FROM llm_rag_prompt_revisions WHERE prompt_template_id = ? AND revision = ?`),
        promptRevisionsFor: P(`SELECT ${PR_COLS} FROM llm_rag_prompt_revisions WHERE prompt_template_id = ? ORDER BY revision DESC LIMIT ?`),
        sourcesFor: P(`SELECT ${KS_COLS} FROM llm_rag_knowledge_sources WHERE configuration_id = ? ORDER BY seq ASC LIMIT ?`),
        sourceCountFor: P('SELECT COUNT(*) AS n FROM llm_rag_knowledge_sources WHERE configuration_id = ?'),
        sourceById: P(`SELECT ${KS_COLS} FROM llm_rag_knowledge_sources WHERE knowledge_source_id = ?`),
        sourceKeyTaken: P('SELECT knowledge_source_id FROM llm_rag_knowledge_sources WHERE configuration_id = ? AND source_key = ?'),
        sourceInsert: P(`INSERT INTO llm_rag_knowledge_sources (${KS_COLS}, recorded_by, actor_verification) VALUES (${q(KS_COLS)}, NULL, 'unverified')`),
        docsFor: P(`SELECT ${D_COLS} FROM llm_rag_documents WHERE configuration_id = ? ORDER BY seq ASC LIMIT ?`),
        docCountFor: P('SELECT COUNT(*) AS n FROM llm_rag_documents WHERE configuration_id = ?'),
        docById: P(`SELECT ${D_COLS} FROM llm_rag_documents WHERE document_id = ?`),
        docKeyTaken: P('SELECT document_id FROM llm_rag_documents WHERE configuration_id = ? AND document_key = ?'),
        docInsert: P('INSERT INTO llm_rag_documents (document_id, knowledge_source_id, configuration_id, system_id, document_key, current_revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'),
        docBump: P('UPDATE llm_rag_documents SET current_revision = current_revision + 1, updated_at = ? WHERE document_id = ? AND current_revision = ?'),
        docRevisionInsert: P(`INSERT INTO llm_rag_document_revisions (${DR_COLS}, recorded_by, actor_verification) VALUES (${q(DR_COLS)}, NULL, 'unverified')`),
        docRevision: P(`SELECT ${DR_COLS} FROM llm_rag_document_revisions WHERE document_id = ? AND revision = ?`),
        docRevisionsFor: P(`SELECT ${DR_COLS} FROM llm_rag_document_revisions WHERE document_id = ? ORDER BY revision DESC LIMIT ?`),
        chunkInsert: P('INSERT INTO llm_rag_chunks (chunk_id, document_id, document_revision, system_id, configuration_id, chunk_key, ordinal, text, text_sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
        chunksOf: P(`SELECT ${CH_COLS} FROM llm_rag_chunks WHERE document_id = ? AND document_revision = ? ORDER BY ordinal ASC`),
        chunkKeyOwner: P('SELECT DISTINCT document_id FROM llm_rag_chunks WHERE configuration_id = ? AND lower(chunk_key) = lower(?) AND document_id <> ? LIMIT 1'),
        snapshotsFor: P(`SELECT ${SN_COLS} FROM llm_rag_snapshots WHERE configuration_id = ? ORDER BY seq DESC LIMIT ?`),
        snapshotCountFor: P('SELECT COUNT(*) AS n FROM llm_rag_snapshots WHERE configuration_id = ?'),
        snapshotById: P(`SELECT ${SN_COLS} FROM llm_rag_snapshots WHERE snapshot_id = ?`),
        snapshotInsert: P(`INSERT INTO llm_rag_snapshots (${SN_COLS}, recorded_by, actor_verification) VALUES (${q(SN_COLS)}, NULL, 'unverified')`),
        snapshotDocInsert: P('INSERT INTO llm_rag_snapshot_documents (snapshot_id, document_id, document_revision) VALUES (?, ?, ?)'),
        snapshotDocs: P('SELECT document_id, document_revision FROM llm_rag_snapshot_documents WHERE snapshot_id = ? ORDER BY document_id ASC'),
        suitesFor: P(`SELECT ${S_COLS} FROM llm_rag_suites WHERE configuration_id = ? ORDER BY seq ASC LIMIT ?`),
        suiteCountFor: P('SELECT COUNT(*) AS n FROM llm_rag_suites WHERE configuration_id = ?'),
        suiteById: P(`SELECT ${S_COLS} FROM llm_rag_suites WHERE suite_id = ?`),
        suiteNameTaken: P('SELECT suite_id FROM llm_rag_suites WHERE configuration_id = ? AND name_key = ?'),
        suiteInsert: P('INSERT INTO llm_rag_suites (suite_id, configuration_id, system_id, name_key, name, current_revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'),
        suiteBump: P('UPDATE llm_rag_suites SET current_revision = current_revision + 1, updated_at = ? WHERE suite_id = ? AND current_revision = ?'),
        suiteRevisionInsert: P(`INSERT INTO llm_rag_suite_revisions (${SR_COLS}, recorded_by, actor_verification) VALUES (${q(SR_COLS)}, NULL, 'unverified')`),
        suiteRevision: P(`SELECT ${SR_COLS} FROM llm_rag_suite_revisions WHERE suite_id = ? AND revision = ?`),
        suiteRevisionsFor: P(`SELECT ${SR_COLS} FROM llm_rag_suite_revisions WHERE suite_id = ? ORDER BY revision DESC LIMIT ?`),
        testCaseInsert: P(`INSERT INTO llm_rag_test_cases (${TC_COLS}) VALUES (${q(TC_COLS)})`),
        testCasesOf: P(`SELECT ${TC_COLS} FROM llm_rag_test_cases WHERE suite_id = ? AND suite_revision = ? ORDER BY ordinal ASC`),
        evalInsert: P(`INSERT INTO llm_rag_evaluations (${EV_COLS}, recorded_by, actor_verification) VALUES (${q(EV_COLS)}, NULL, 'unverified')`),
        evalById: P(`SELECT ${EV_COLS} FROM llm_rag_evaluations WHERE evaluation_id = ?`),
        evalDuplicate: P('SELECT evaluation_id FROM llm_rag_evaluations WHERE configuration_id = ? AND role = ? AND suite_id = ? AND suite_revision = ? AND prompt_template_id = ? AND prompt_revision = ? AND source_sha256 = ? AND window_start = ? AND window_end = ?'),
        evalsFor: P(`SELECT ${EV_COLS} FROM llm_rag_evaluations WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        evalsForConfig: P(`SELECT ${EV_COLS} FROM llm_rag_evaluations WHERE system_id = ? AND configuration_id = ? ORDER BY seq DESC LIMIT ?`),
        evalCountFor: P('SELECT COUNT(*) AS n FROM llm_rag_evaluations WHERE system_id = ?'),
        evalCountForConfig: P('SELECT COUNT(*) AS n FROM llm_rag_evaluations WHERE configuration_id = ?'),
        latestEvalForConfig: P(`SELECT ${EV_COLS} FROM llm_rag_evaluations WHERE configuration_id = ? AND role = 'CURRENT' ORDER BY seq DESC LIMIT 1`),
        execInsert: P(`INSERT INTO llm_rag_executions (${EX_COLS}) VALUES (${q(EX_COLS)})`),
        execsOf: P(`SELECT ${EX_COLS} FROM llm_rag_executions WHERE evaluation_id = ? ORDER BY ordinal ASC`),
        metricInsert: P(`INSERT INTO llm_rag_metric_results (${M_COLS}) VALUES (${q(M_COLS)})`),
        metricsOf: P(`SELECT ${M_COLS} FROM llm_rag_metric_results WHERE evaluation_id = ?`),
        findingInsert: P(`INSERT INTO llm_rag_findings (${F_COLS}) VALUES (${q(F_COLS)})`),
        findingsOf: P(`SELECT ${F_COLS} FROM llm_rag_findings WHERE evaluation_id = ? ORDER BY seq ASC`),
        // Latest VALID finding per (configuration, check) of CURRENT evaluations; NOT_EVALUATED findings are never used.
        latestValidFor: P(`SELECT ${F_COLS} FROM llm_rag_findings WHERE seq IN (
          SELECT MAX(seq) FROM llm_rag_findings WHERE system_id = ? AND role = 'CURRENT' AND outcome IN (${list(VALID_FINDING_OUTCOMES)}) GROUP BY configuration_id, check_key) ORDER BY seq ASC`),
        submission: P('SELECT submission_key, kind, system_id, fingerprint, record_id FROM llm_rag_submissions WHERE submission_key = ?'),
        submissionInsert: P('INSERT INTO llm_rag_submissions (submission_key, kind, system_id, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)'),
      };
    }
    return s;
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);
  const L = LLM_LIMITS;

  // ---- readers -----------------------------------------------------------------------------------------
  /** @param {string} id @param {number} rev */
  const readRevision = (id, rev) => { const r = /** @type {any} */ (st().revision.get(id, rev)); if (!r) return null; const v = toRevision(r); if (!v) throw new StoreError('UNAVAILABLE'); return /** @type {Record<string, any>} */ (v); };
  /** @param {string} systemId @param {string} id */
  const configRow = (systemId, id) => { const c = /** @type {Record<string, unknown> | undefined} */ (st().configById.get(id)); return c && c.system_id === systemId ? c : null; };
  /** @param {string} id @param {number} rev @param {boolean} withContent */
  const readPromptRevision = (id, rev, withContent = true) => { const r = /** @type {any} */ (st().promptRevision.get(id, rev)); if (!r) return null; const v = toPromptRevision(r, withContent); if (!v) throw new StoreError('UNAVAILABLE'); return v; };
  /** @param {Record<string, unknown>} p */
  const promptView = (p) => ({ promptTemplateId: String(p.prompt_template_id), configurationId: String(p.configuration_id), systemId: String(p.system_id), name: String(p.name), purpose: String(p.purpose),
    currentRevision: Number(p.current_revision), createdAt: String(p.created_at), updatedAt: String(p.updated_at), current: readPromptRevision(String(p.prompt_template_id), Number(p.current_revision), true) });
  /** @param {string} documentId @param {number} rev */
  const readChunks = (documentId, rev) => st().chunksOf.all(documentId, rev).map((c) => toChunk(c));
  /** @param {Record<string, unknown>} d */
  const docView = (d) => { const r = /** @type {any} */ (st().docRevision.get(String(d.document_id), Number(d.current_revision))); if (!r) throw new StoreError('UNAVAILABLE');
    return { documentId: String(d.document_id), knowledgeSourceId: String(d.knowledge_source_id), configurationId: String(d.configuration_id), systemId: String(d.system_id), documentKey: String(d.document_key),
      currentRevision: Number(d.current_revision), createdAt: String(d.created_at), updatedAt: String(d.updated_at), current: toDocRevision(r) }; };
  /** Snapshot with its pinned document revisions and chunks (chunk text optional). @param {string} id @param {boolean} withText */
  const readSnapshot = (id, withText) => {
    const r = /** @type {any} */ (st().snapshotById.get(id));
    if (!r) return null;
    const documents = st().snapshotDocs.all(id).map((x) => {
      const doc = /** @type {any} */ (st().docById.get(String(x.document_id))), dr = /** @type {any} */ (st().docRevision.get(String(x.document_id), Number(x.document_revision)));
      if (!doc || !dr) throw new StoreError('UNAVAILABLE');
      const source = /** @type {any} */ (st().sourceById.get(String(doc.knowledge_source_id)));
      const chunks = readChunks(String(x.document_id), Number(x.document_revision)).map((c) => (withText ? c : { ...c, text: undefined, textLength: c.text.length }));
      return { documentId: String(x.document_id), documentKey: String(doc.document_key), documentRevision: Number(x.document_revision), title: String(dr.title), contentSha256: String(dr.content_sha256),
        knowledgeSourceId: String(doc.knowledge_source_id), sourceKey: source ? String(source.source_key) : null, sourceTitle: source ? String(source.title) : null, chunks };
    });
    return { ...toSnapshot(r), documents };
  };
  /** chunk key → provenance (chunk / document / revision / source) of a snapshot. @param {string | null} id */
  const snapshotIndex = (id) => {
    /** @type {Map<string, Record<string, any>>} */
    const m = new Map();
    if (!id) return m;
    const snap = readSnapshot(id, false);
    if (!snap) throw new StoreError('UNAVAILABLE');
    for (const d of snap.documents) for (const c of d.chunks) m.set(c.chunkKey, { chunkId: c.chunkId, chunkKey: c.chunkKey, textSha256: c.textSha256, documentId: d.documentId, documentKey: d.documentKey, documentRevision: d.documentRevision, documentTitle: d.title, knowledgeSourceId: d.knowledgeSourceId, sourceKey: d.sourceKey });
    return m;
  };
  /** @param {string} id @param {number} rev */
  const readTestCases = (id, rev) => { const tcs = st().testCasesOf.all(id, rev).map((r) => toTestCase(r)); if (tcs.some((x) => x === null)) throw new StoreError('UNAVAILABLE'); return /** @type {Array<Record<string, any>>} */ (tcs); };
  /** @param {string} id @param {number} rev @param {boolean} withCases */
  const readSuiteRevision = (id, rev, withCases) => { const r = /** @type {any} */ (st().suiteRevision.get(id, rev)); if (!r) return null; return { ...toSuiteRevision(r), ...(withCases ? { testCases: readTestCases(id, rev) } : {}) }; };
  /** @param {Record<string, unknown>} su */
  const suiteView = (su) => ({ suiteId: String(su.suite_id), configurationId: String(su.configuration_id), systemId: String(su.system_id), name: String(su.name), currentRevision: Number(su.current_revision),
    createdAt: String(su.created_at), updatedAt: String(su.updated_at), current: readSuiteRevision(String(su.suite_id), Number(su.current_revision), true) });
  /** @param {string} id @param {boolean} full */
  const readEvaluation = (id, full) => {
    const r = /** @type {any} */ (st().evalById.get(id));
    if (!r) return null;
    const ev = toEvaluation(r);
    if (!ev) throw new StoreError('UNAVAILABLE');
    const findings = st().findingsOf.all(id).map((f) => toFinding(f, full));
    if (findings.some((f) => f === null)) throw new StoreError('UNAVAILABLE');
    if (!full) return { ...ev, findings };
    const executions = st().execsOf.all(id).map((x) => toExecution(x));
    const metrics = st().metricsOf.all(id).map((x) => toMetric(x));
    if (executions.some((x) => x === null) || metrics.some((x) => x === null)) throw new StoreError('UNAVAILABLE');
    return { ...ev, findings, executions, metrics };
  };
  /** Current view of one configuration (bounded reads). @param {Record<string, unknown>} c */
  const configView = (c) => {
    const id = String(c.configuration_id);
    const rev = readRevision(id, Number(c.current_revision));
    if (!rev) throw new StoreError('UNAVAILABLE');
    const latestRow = /** @type {any} */ (st().latestEvalForConfig.get(id));
    return {
      ...rev, revision: Number(c.current_revision), createdAt: String(c.created_at), updatedAt: String(c.updated_at),
      activeReferenceEvaluationId: nStr(c.active_reference_evaluation_id),
      activeReference: c.active_reference_evaluation_id === null ? null : readEvaluation(String(c.active_reference_evaluation_id), false),
      latestEvaluation: latestRow ? readEvaluation(String(latestRow.evaluation_id), false) : null,
      evaluationCount: n(st().evalCountForConfig.get(id)),
      prompts: st().promptsFor.all(id, L.promptTemplatesPerConfigurationMax).map((p) => promptView(p)),
      knowledgeSources: st().sourcesFor.all(id, L.knowledgeSourcesPerConfigurationMax).map((x) => toSource(x)),
      documents: st().docsFor.all(id, L.documentsPerConfigurationMax).map((d) => docView(d)),
      snapshots: st().snapshotsFor.all(id, L.snapshotsPerConfigurationMax).map((x) => toSnapshot(x)),
      suites: st().suitesFor.all(id, L.suitesPerConfigurationMax).map((x) => suiteView(x)),
    };
  };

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
   * One IMMEDIATE transaction: replay check → system (exists, not retired) → body. The body returns either a
   * failure ({ outcome }) or a success carrying recordId / at (the submission key is then recorded and committed).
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
  /** Configuration of the system (inside a transaction). @param {string} systemId @param {string} id */
  const ownConfig = (systemId, id) => { const c = configRow(systemId, id); if (!c) return null; const rev = readRevision(id, Number(c.current_revision)); if (!rev) throw new StoreError('WRITE_FAILED'); return { c, rev }; };

  const ops = {
    /** @param {{ submissionKey: string, fingerprint: string, systemId: string, kind: string }} x */
    llmReplay({ submissionKey, fingerprint, systemId, kind }) {
      return read(() => {
        const prior = /** @type {any} */ (st().submission.get(submissionKey));
        if (!prior) return null;
        if (prior.fingerprint !== fingerprint || prior.system_id !== systemId || prior.kind !== kind) return { outcome: 'submission-conflict' };
        return { outcome: 'replayed', recordId: String(prior.record_id) };
      });
    },

    /** @param {{ systemId: string }} x */
    llmListConfigurations({ systemId }) {
      return read(() => ({ configurations: st().configsFor.all(systemId, L.configurationsPerSystemMax).map((c) => configView(c)) }));
    },
    /** @param {{ systemId: string, configurationId: string }} x */
    llmConfigurationDetail({ systemId, configurationId }) {
      return read(() => {
        const c = configRow(systemId, configurationId);
        if (!c) return { found: false };
        const revisions = st().revisionsFor.all(configurationId, L.revisionsPerConfigurationMax).map((r) => { const v = toRevision(r); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
        return { found: true, configuration: configView(c), revisions };
      });
    },
    /** @param {{ systemId: string, submissionKey: string, fingerprint: string, build: () => { configurationId: string, at: string, definition: Record<string, any>, nameKey: string } }} x */
    llmCreateConfiguration({ systemId, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'CONFIGURATION_CREATED',
        onReplay: (id) => { const c = configRow(systemId, id); return c ? { configuration: configView(c) } : null; },
        body: () => {
          if (n(st().configCountFor.get(systemId)) >= L.configurationsPerSystemMax) return { outcome: 'capacity' };
          const b = build();
          if (st().configNameTaken.get(systemId, b.nameKey)) return { outcome: 'duplicate' };
          const d = b.definition;
          st().configInsert.run(b.configurationId, systemId, b.nameKey, d.applicationType, b.at, b.at);
          st().revisionInsert.run(b.configurationId, systemId, 1, d.applicationType, d.applicationName, d.modelProvider, d.modelName, d.modelVersion, JSON.stringify(d), null, b.at);
          return { outcome: 'created', recordId: b.configurationId, at: b.at, configuration: configView(/** @type {any} */ (st().configById.get(b.configurationId))) };
        } });
    },
    /**
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, submissionKey: string, fingerprint: string,
     *   decide: (current: Record<string, any>) => ({ outcome: string } | { definition: Record<string, any>, nameKey: string, changeReason: string, at: string }) }} x
     */
    llmReviseConfiguration({ systemId, configurationId, expectedRevision, submissionKey, fingerprint, decide }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'CONFIGURATION_REVISED',
        onReplay: (id) => { const c = id === configurationId ? configRow(systemId, id) : null; return c ? { configuration: configView(c) } : null; },
        body: () => {
          const own = ownConfig(systemId, configurationId);
          if (!own) return { outcome: 'configuration-not-found' };
          if (Number(own.c.current_revision) !== expectedRevision) return { outcome: 'stale' };
          if (expectedRevision >= L.revisionsPerConfigurationMax) return { outcome: 'capacity' };
          const d = decide(own.rev);
          if ('outcome' in d) return d;
          const taken = /** @type {any} */ (st().configNameTaken.get(systemId, d.nameKey));
          if (taken && taken.configuration_id !== configurationId) return { outcome: 'duplicate' };
          const def = d.definition;
          st().revisionInsert.run(configurationId, systemId, expectedRevision + 1, def.applicationType, def.applicationName, def.modelProvider, def.modelName, def.modelVersion, JSON.stringify(def), d.changeReason, d.at);
          if (Number(st().configRevise.run(d.nameKey, d.at, configurationId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          return { outcome: 'revised', recordId: configurationId, at: d.at, configuration: configView(/** @type {any} */ (st().configById.get(configurationId))) };
        } });
    },

    // ---- prompts ---------------------------------------------------------------------------------------------
    /** @param {{ systemId: string, configurationId: string, submissionKey: string, fingerprint: string, build: (rev: Record<string, any>, configRevision: number) => { promptTemplateId: string, nameKey: string, name: string, purpose: string, content: string, variables: string[], sha256: string, at: string } }} x */
    llmCreatePrompt({ systemId, configurationId, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'PROMPT_CREATED',
        onReplay: (id) => { const p = /** @type {any} */ (st().promptById.get(id)); return p && p.system_id === systemId ? { prompt: promptView(p) } : null; },
        body: () => {
          const own = ownConfig(systemId, configurationId);
          if (!own) return { outcome: 'configuration-not-found' };
          if (n(st().promptCountFor.get(configurationId)) >= L.promptTemplatesPerConfigurationMax) return { outcome: 'capacity' };
          const b = build(own.rev, Number(own.c.current_revision));
          if (st().promptNameTaken.get(configurationId, b.nameKey)) return { outcome: 'duplicate' };
          st().promptInsert.run(b.promptTemplateId, configurationId, systemId, b.nameKey, b.name, b.purpose, b.at, b.at);
          st().promptRevisionInsert.run(b.promptTemplateId, 1, systemId, configurationId, Number(own.c.current_revision), own.rev.modelVersion, b.content, JSON.stringify(b.variables), b.sha256, null, 'NOT_APPROVED', b.at);
          return { outcome: 'created', recordId: b.promptTemplateId, at: b.at, prompt: promptView(/** @type {any} */ (st().promptById.get(b.promptTemplateId))) };
        } });
    },
    /** @param {{ systemId: string, promptTemplateId: string, expectedRevision: number, submissionKey: string, fingerprint: string, build: (current: Record<string, any>) => ({ outcome: string } | { content: string, variables: string[], sha256: string, changeDescription: string, at: string }) }} x */
    llmRevisePrompt({ systemId, promptTemplateId, expectedRevision, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'PROMPT_REVISED',
        onReplay: (id) => { const p = id === promptTemplateId ? /** @type {any} */ (st().promptById.get(id)) : null; return p && p.system_id === systemId ? { prompt: promptView(p) } : null; },
        body: () => {
          const p = /** @type {any} */ (st().promptById.get(promptTemplateId));
          if (!p || p.system_id !== systemId) return { outcome: 'prompt-not-found' };
          const own = ownConfig(systemId, String(p.configuration_id));
          if (!own) return { outcome: 'prompt-not-found' };
          if (Number(p.current_revision) !== expectedRevision) return { outcome: 'stale' };
          if (expectedRevision >= L.promptRevisionsPerTemplateMax) return { outcome: 'capacity' };
          const cur = readPromptRevision(promptTemplateId, expectedRevision);
          if (!cur) throw new StoreError('WRITE_FAILED');
          const b = build(cur);
          if ('outcome' in b) return b;
          // The new revision is associated with the CURRENT configuration revision and model version.
          st().promptRevisionInsert.run(promptTemplateId, expectedRevision + 1, systemId, String(p.configuration_id), Number(own.c.current_revision), own.rev.modelVersion, b.content, JSON.stringify(b.variables), b.sha256, b.changeDescription, 'NOT_APPROVED', b.at);
          if (Number(st().promptBump.run(b.at, promptTemplateId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          return { outcome: 'revised', recordId: promptTemplateId, at: b.at, prompt: promptView(/** @type {any} */ (st().promptById.get(promptTemplateId))) };
        } });
    },
    /** @param {{ systemId: string, promptTemplateId: string }} x */
    llmPromptDetail({ systemId, promptTemplateId }) {
      return read(() => {
        const p = /** @type {any} */ (st().promptById.get(promptTemplateId));
        if (!p || p.system_id !== systemId) return { found: false };
        const revisions = st().promptRevisionsFor.all(promptTemplateId, L.promptRevisionsPerTemplateMax).map((r) => { const v = toPromptRevision(r); if (!v) throw new StoreError('UNAVAILABLE'); return v; });
        return { found: true, prompt: promptView(p), revisions };
      });
    },

    // ---- knowledge ---------------------------------------------------------------------------------------------
    /** @param {{ systemId: string, configurationId: string, sourceKey: string, submissionKey: string, fingerprint: string, build: () => { knowledgeSourceId: string, title: string, description: string, at: string } }} x */
    llmCreateSource({ systemId, configurationId, sourceKey, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'SOURCE_CREATED',
        onReplay: (id) => { const r = /** @type {any} */ (st().sourceById.get(id)); return r && r.system_id === systemId ? { source: toSource(r) } : null; },
        body: () => {
          const own = ownConfig(systemId, configurationId);
          if (!own) return { outcome: 'configuration-not-found' };
          if (own.rev.applicationType !== 'RAG') return { outcome: 'type-mismatch' };
          if (n(st().sourceCountFor.get(configurationId)) >= L.knowledgeSourcesPerConfigurationMax) return { outcome: 'capacity' };
          if (st().sourceKeyTaken.get(configurationId, sourceKey)) return { outcome: 'duplicate' };
          const b = build();
          st().sourceInsert.run(b.knowledgeSourceId, configurationId, systemId, sourceKey, b.title, b.description, 'NOT_VERIFIED', b.at);
          return { outcome: 'created', recordId: b.knowledgeSourceId, at: b.at, source: toSource(/** @type {any} */ (st().sourceById.get(b.knowledgeSourceId))) };
        } });
    },
    /**
     * Register a NEW document (revision 1) under a knowledge source. Chunk keys must not be used by any other
     * document of the configuration (they identify chunks in recorded retrieval logs).
     * @param {{ systemId: string, knowledgeSourceId: string, documentKey: string, chunkKeys: string[], submissionKey: string, fingerprint: string,
     *   build: () => { documentId: string, title: string, format: string, contentSha256: string, chunks: Array<{ chunkId: string, chunkKey: string, text: string, sha256: string }>, at: string } }} x
     */
    llmRegisterDocument({ systemId, knowledgeSourceId, documentKey, chunkKeys, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'DOCUMENT_CREATED',
        onReplay: (id) => { const d = /** @type {any} */ (st().docById.get(id)); return d && d.system_id === systemId ? { document: { ...docView(d), chunks: readChunks(id, Number(d.current_revision)) } } : null; },
        body: () => {
          const src = /** @type {any} */ (st().sourceById.get(knowledgeSourceId));
          if (!src || src.system_id !== systemId) return { outcome: 'source-not-found' };
          const configurationId = String(src.configuration_id);
          if (n(st().docCountFor.get(configurationId)) >= L.documentsPerConfigurationMax) return { outcome: 'capacity' };
          if (st().docKeyTaken.get(configurationId, documentKey)) return { outcome: 'duplicate' };
          for (const k of chunkKeys) if (st().chunkKeyOwner.get(configurationId, k, '')) return { outcome: 'chunk-conflict', chunkKey: k };
          const b = build();
          st().docInsert.run(b.documentId, knowledgeSourceId, configurationId, systemId, documentKey, b.at, b.at);
          st().docRevisionInsert.run(b.documentId, 1, systemId, configurationId, b.title, b.format, b.chunks.length, b.contentSha256, null, b.at);
          b.chunks.forEach((c, i) => st().chunkInsert.run(c.chunkId, b.documentId, 1, systemId, configurationId, c.chunkKey, i, c.text, c.sha256));
          const d = /** @type {any} */ (st().docById.get(b.documentId));
          return { outcome: 'created', recordId: b.documentId, at: b.at, document: { ...docView(d), chunks: readChunks(b.documentId, 1) } };
        } });
    },
    /** @param {{ systemId: string, documentId: string, expectedRevision: number, chunkKeys: string[], submissionKey: string, fingerprint: string,
     *   build: (current: Record<string, any>, chunks: Array<Record<string, any>>) => ({ outcome: string } | { title: string, format: string, contentSha256: string, changeDescription: string, chunks: Array<{ chunkId: string, chunkKey: string, text: string, sha256: string }>, at: string }) }} x */
    llmReviseDocument({ systemId, documentId, expectedRevision, chunkKeys, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'DOCUMENT_REVISED',
        onReplay: (id) => { const d = id === documentId ? /** @type {any} */ (st().docById.get(id)) : null; return d && d.system_id === systemId ? { document: { ...docView(d), chunks: readChunks(id, Number(d.current_revision)) } } : null; },
        body: () => {
          const d = /** @type {any} */ (st().docById.get(documentId));
          if (!d || d.system_id !== systemId) return { outcome: 'document-not-found' };
          if (Number(d.current_revision) !== expectedRevision) return { outcome: 'stale' };
          if (expectedRevision >= L.documentRevisionsMax) return { outcome: 'capacity' };
          const configurationId = String(d.configuration_id);
          for (const k of chunkKeys) if (st().chunkKeyOwner.get(configurationId, k, documentId)) return { outcome: 'chunk-conflict', chunkKey: k };
          const cur = /** @type {any} */ (st().docRevision.get(documentId, expectedRevision));
          if (!cur) throw new StoreError('WRITE_FAILED');
          const b = build(toDocRevision(cur), readChunks(documentId, expectedRevision));
          if ('outcome' in b) return b;
          const next = expectedRevision + 1;
          st().docRevisionInsert.run(documentId, next, systemId, configurationId, b.title, b.format, b.chunks.length, b.contentSha256, b.changeDescription, b.at);
          b.chunks.forEach((c, i) => st().chunkInsert.run(c.chunkId, documentId, next, systemId, configurationId, c.chunkKey, i, c.text, c.sha256));
          if (Number(st().docBump.run(b.at, documentId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          return { outcome: 'revised', recordId: documentId, at: b.at, document: { ...docView(/** @type {any} */ (st().docById.get(documentId))), chunks: readChunks(documentId, next) } };
        } });
    },
    /** @param {{ systemId: string, documentId: string }} x */
    llmDocumentDetail({ systemId, documentId }) {
      return read(() => {
        const d = /** @type {any} */ (st().docById.get(documentId));
        if (!d || d.system_id !== systemId) return { found: false };
        const revisions = st().docRevisionsFor.all(documentId, L.documentRevisionsMax).map((r) => ({ ...toDocRevision(r), chunks: readChunks(documentId, Number(r.revision)) }));
        const src = /** @type {any} */ (st().sourceById.get(String(d.knowledge_source_id)));
        return { found: true, document: docView(d), source: src ? toSource(src) : null, revisions };
      });
    },
    /**
     * Immutable snapshot of explicit document revisions (or every document's current revision).
     * @param {{ systemId: string, configurationId: string, documents: Array<{ documentId: string, revision: number }> | null, submissionKey: string, fingerprint: string,
     *   build: (pinned: Array<{ documentId: string, revision: number, contentSha256: string, chunks: Array<{ chunkKey: string, textSha256: string }> }>) => { snapshotId: string, label: string, sha256: string, at: string } }} x
     */
    llmCreateSnapshot({ systemId, configurationId, documents, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'SNAPSHOT_CREATED',
        onReplay: (id) => { const r = readSnapshot(id, false); return r && r.systemId === systemId ? { snapshot: r } : null; },
        body: () => {
          const own = ownConfig(systemId, configurationId);
          if (!own) return { outcome: 'configuration-not-found' };
          if (own.rev.applicationType !== 'RAG') return { outcome: 'type-mismatch' };
          if (n(st().snapshotCountFor.get(configurationId)) >= L.snapshotsPerConfigurationMax) return { outcome: 'capacity' };
          const wanted = documents ?? st().docsFor.all(configurationId, L.documentsPerConfigurationMax).map((d) => ({ documentId: String(d.document_id), revision: Number(d.current_revision) }));
          if (!wanted.length) return { outcome: 'invalid', fieldErrors: { documents: 'Register at least one knowledge document before creating a snapshot.' } };
          const pinned = [];
          const keys = new Set();
          for (const w of wanted) {
            const d = /** @type {any} */ (st().docById.get(w.documentId));
            if (!d || d.system_id !== systemId) return { outcome: 'document-not-found' };
            if (d.configuration_id !== configurationId) return { outcome: 'reference-conflict' };
            const dr = /** @type {any} */ (st().docRevision.get(w.documentId, w.revision));
            if (!dr) return { outcome: 'document-not-found' };
            const chunks = readChunks(w.documentId, w.revision);
            for (const c of chunks) { const k = c.chunkKey.toLowerCase(); if (keys.has(k)) return { outcome: 'chunk-conflict', chunkKey: c.chunkKey }; keys.add(k); }
            pinned.push({ documentId: w.documentId, revision: w.revision, contentSha256: String(dr.content_sha256), chunks: chunks.map((c) => ({ chunkKey: c.chunkKey, textSha256: c.textSha256 })) });
          }
          const chunkCount = pinned.reduce((a, p) => a + p.chunks.length, 0);
          if (chunkCount > L.snapshotChunksMax) return { outcome: 'capacity' };
          pinned.sort((a, b) => (a.documentId < b.documentId ? -1 : 1));
          const b = build(pinned);
          st().snapshotInsert.run(b.snapshotId, configurationId, systemId, b.label, b.sha256, pinned.length, chunkCount, b.at);
          for (const p of pinned) st().snapshotDocInsert.run(b.snapshotId, p.documentId, p.revision);
          return { outcome: 'created', recordId: b.snapshotId, at: b.at, snapshot: readSnapshot(b.snapshotId, false) };
        } });
    },
    /** @param {{ systemId: string, snapshotId: string }} x */
    llmSnapshotDetail({ systemId, snapshotId }) {
      return read(() => { const r = readSnapshot(snapshotId, true); return r && r.systemId === systemId ? { found: true, snapshot: r } : { found: false }; });
    },

    // ---- suites -----------------------------------------------------------------------------------------------
    /**
     * @param {{ systemId: string, configurationId: string, nameKey: string, knowledgeSnapshotId: string | null, submissionKey: string, fingerprint: string,
     *   build: (ctx: { applicationType: string, snapshotChunkKeys: Set<string> | null }) => ({ outcome: string, fieldErrors?: Record<string, string> } | { suiteId: string, name: string, minimumCaseCoverage: number, testCases: Array<{ tc: Record<string, any>, rubricSha256: string }>, at: string }) }} x
     */
    llmCreateSuite({ systemId, configurationId, nameKey, knowledgeSnapshotId, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'SUITE_CREATED',
        onReplay: (id) => { const su = /** @type {any} */ (st().suiteById.get(id)); return su && su.system_id === systemId ? { suite: suiteView(su) } : null; },
        body: () => {
          const own = ownConfig(systemId, configurationId);
          if (!own) return { outcome: 'configuration-not-found' };
          const type = own.rev.applicationType;
          if (type === 'LLM' && knowledgeSnapshotId) return { outcome: 'type-mismatch' };
          if (type === 'RAG' && !knowledgeSnapshotId) return { outcome: 'invalid', fieldErrors: { knowledgeSnapshotId: 'A RAG evaluation suite must name the knowledge snapshot its chunk references belong to.' } };
          if (n(st().suiteCountFor.get(configurationId)) >= L.suitesPerConfigurationMax) return { outcome: 'capacity' };
          if (st().suiteNameTaken.get(configurationId, nameKey)) return { outcome: 'duplicate' };
          let keys = null;
          if (knowledgeSnapshotId) {
            const snap = /** @type {any} */ (st().snapshotById.get(knowledgeSnapshotId));
            if (!snap || snap.system_id !== systemId) return { outcome: 'snapshot-not-found' };
            if (snap.configuration_id !== configurationId) return { outcome: 'reference-conflict' };
            keys = new Set(snapshotIndex(knowledgeSnapshotId).keys());
          }
          const b = build({ applicationType: type, snapshotChunkKeys: keys });
          if ('outcome' in b) return b;
          st().suiteInsert.run(b.suiteId, configurationId, systemId, nameKey, b.name, b.at, b.at);
          st().suiteRevisionInsert.run(b.suiteId, 1, systemId, configurationId, knowledgeSnapshotId, b.minimumCaseCoverage, b.testCases.length, null, b.at);
          b.testCases.forEach(({ tc, rubricSha256 }, i) => st().testCaseInsert.run(b.suiteId, 1, tc.testCaseKey, 1, i, tc.category, rubricSha256, JSON.stringify(tc)));
          return { outcome: 'created', recordId: b.suiteId, at: b.at, suite: suiteView(/** @type {any} */ (st().suiteById.get(b.suiteId))) };
        } });
    },
    /**
     * New suite revision. Each test case keeps its revision when its rubric digest is unchanged and gets the next
     * revision when it changed, so a rubric change never reinterprets (or clears) an earlier finding.
     * @param {{ systemId: string, suiteId: string, expectedRevision: number, knowledgeSnapshotId: string | null | undefined, submissionKey: string, fingerprint: string,
     *   build: (ctx: { applicationType: string, snapshotChunkKeys: Set<string> | null, knowledgeSnapshotId: string | null, previous: Map<string, { testCaseRevision: number, rubricSha256: string }>, everSeen: Map<string, number>, currentSnapshotId: string | null, currentMinimumCaseCoverage: number }) => ({ outcome: string, fieldErrors?: Record<string, string> } | { minimumCaseCoverage: number, changeReason: string, testCases: Array<{ tc: Record<string, any>, rubricSha256: string }>, at: string }) }} x
     */
    llmReviseSuite({ systemId, suiteId, expectedRevision, knowledgeSnapshotId, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'SUITE_REVISED',
        onReplay: (id) => { const su = id === suiteId ? /** @type {any} */ (st().suiteById.get(id)) : null; return su && su.system_id === systemId ? { suite: suiteView(su) } : null; },
        body: () => {
          const su = /** @type {any} */ (st().suiteById.get(suiteId));
          if (!su || su.system_id !== systemId) return { outcome: 'suite-not-found' };
          const own = ownConfig(systemId, String(su.configuration_id));
          if (!own) return { outcome: 'suite-not-found' };
          if (Number(su.current_revision) !== expectedRevision) return { outcome: 'stale' };
          if (expectedRevision >= L.suiteRevisionsMax) return { outcome: 'capacity' };
          const cur = readSuiteRevision(suiteId, expectedRevision, true);
          if (!cur) throw new StoreError('WRITE_FAILED');
          const snapId = knowledgeSnapshotId === undefined ? cur.knowledgeSnapshotId : knowledgeSnapshotId;
          const type = own.rev.applicationType;
          if (type === 'LLM' && snapId) return { outcome: 'type-mismatch' };
          if (type === 'RAG' && !snapId) return { outcome: 'invalid', fieldErrors: { knowledgeSnapshotId: 'A RAG evaluation suite must name its knowledge snapshot.' } };
          let keys = null;
          if (snapId) {
            const snap = /** @type {any} */ (st().snapshotById.get(snapId));
            if (!snap || snap.system_id !== systemId) return { outcome: 'snapshot-not-found' };
            if (snap.configuration_id !== String(su.configuration_id)) return { outcome: 'reference-conflict' };
            keys = new Set(snapshotIndex(snapId).keys());
          }
          /** @type {Map<string, { testCaseRevision: number, rubricSha256: string }>} */
          const previous = new Map(/** @type {any[]} */ (cur.testCases).map((t) => [t.testCaseKey, { testCaseRevision: t.testCaseRevision, rubricSha256: t.rubricSha256 }]));
          // Highest revision ever recorded per key (a removed and re-added case never re-uses an old revision number).
          /** @type {Map<string, number>} */
          const everSeen = new Map();
          for (let r = 1; r <= expectedRevision; r++) for (const t of readTestCases(suiteId, r)) everSeen.set(String(t.testCaseKey), Math.max(everSeen.get(String(t.testCaseKey)) ?? 0, Number(t.testCaseRevision)));
          const b = build({ applicationType: type, snapshotChunkKeys: keys, knowledgeSnapshotId: snapId, previous, everSeen, currentSnapshotId: cur.knowledgeSnapshotId, currentMinimumCaseCoverage: cur.minimumCaseCoverage });
          if ('outcome' in b) return b;
          const next = expectedRevision + 1;
          st().suiteRevisionInsert.run(suiteId, next, systemId, String(su.configuration_id), snapId, b.minimumCaseCoverage, b.testCases.length, b.changeReason, b.at);
          b.testCases.forEach(({ tc, rubricSha256 }, i) => st().testCaseInsert.run(suiteId, next, tc.testCaseKey, tc.testCaseRevision, i, tc.category, rubricSha256, JSON.stringify(tc)));
          if (Number(st().suiteBump.run(b.at, suiteId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          return { outcome: 'revised', recordId: suiteId, at: b.at, suite: suiteView(/** @type {any} */ (st().suiteById.get(suiteId))) };
        } });
    },
    /** @param {{ systemId: string, suiteId: string }} x */
    llmSuiteDetail({ systemId, suiteId }) {
      return read(() => {
        const su = /** @type {any} */ (st().suiteById.get(suiteId));
        if (!su || su.system_id !== systemId) return { found: false };
        const revisions = st().suiteRevisionsFor.all(suiteId, L.suiteRevisionsMax).map((r) => ({ ...toSuiteRevision(r), testCases: readTestCases(suiteId, Number(r.revision)) }));
        return { found: true, suite: suiteView(su), revisions };
      });
    },

    // ---- evaluations ------------------------------------------------------------------------------------------
    /**
     * Everything the service needs BEFORE calculating: current configuration revision, the suite revision and its
     * test cases, the prompt revision, the snapshot chunk index and the active reference evaluation.
     * @param {{ systemId: string, configurationId: string, suiteId: string, suiteRevision: number, promptTemplateId: string, promptRevision: number }} x
     */
    llmEvaluationContext({ systemId, configurationId, suiteId, suiteRevision, promptTemplateId, promptRevision }) {
      return read(() => {
        const c = configRow(systemId, configurationId);
        if (!c) return { found: 'configuration' };
        const rev = readRevision(configurationId, Number(c.current_revision));
        if (!rev) throw new StoreError('UNAVAILABLE');
        const su = /** @type {any} */ (st().suiteById.get(suiteId));
        if (!su || su.system_id !== systemId) return { found: 'suite' };
        if (su.configuration_id !== configurationId) return { found: 'conflict' };
        const suite = readSuiteRevision(suiteId, suiteRevision, true);
        if (!suite) return { found: 'suite' };
        const p = /** @type {any} */ (st().promptById.get(promptTemplateId));
        if (!p || p.system_id !== systemId) return { found: 'prompt' };
        if (p.configuration_id !== configurationId) return { found: 'conflict' };
        const prompt = readPromptRevision(promptTemplateId, promptRevision, false);
        if (!prompt) return { found: 'prompt' };
        const index = snapshotIndex(suite.knowledgeSnapshotId);
        return { found: true, currentRevision: Number(c.current_revision), revision: rev, suite, prompt, snapshotIndex: index, activeReferenceEvaluationId: nStr(c.active_reference_evaluation_id) };
      });
    },
    /**
     * Record one evaluation (recorded executions, server-calculated metric results and findings) in ONE transaction.
     * Re-checks: configuration revision, suite revision, prompt revision, snapshot and the active reference pointer
     * observed when the metrics were calculated; duplicates (same evidence digest, window, suite / prompt revision and
     * role) are refused. A REFERENCE evaluation becomes the configuration's active reference.
     * @param {{ systemId: string, configurationId: string, expectedRevision: number, suiteId: string, suiteRevision: number, promptTemplateId: string, promptRevision: number, knowledgeSnapshotId: string | null,
     *   role: string, expectedReferenceId: string | null, sourceSha256: string, windowStart: string, windowEnd: string, submissionKey: string, fingerprint: string, build: () => Record<string, any> }} x
     */
    llmRecordEvaluation({ systemId, configurationId, expectedRevision, suiteId, suiteRevision, promptTemplateId, promptRevision, knowledgeSnapshotId, role, expectedReferenceId, sourceSha256, windowStart, windowEnd, submissionKey, fingerprint, build }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'EVALUATION_RECORDED',
        onReplay: (id) => { const ev = readEvaluation(id, true); return ev && ev.systemId === systemId ? { evaluation: ev } : null; },
        body: () => {
          const own = ownConfig(systemId, configurationId);
          if (!own) return { outcome: 'configuration-not-found' };
          if (Number(own.c.current_revision) !== expectedRevision) return { outcome: 'stale' };
          const sr = /** @type {any} */ (st().suiteRevision.get(suiteId, suiteRevision));
          if (!sr || sr.system_id !== systemId) return { outcome: 'suite-not-found' };
          if (sr.configuration_id !== configurationId || nStr(sr.knowledge_snapshot_id) !== knowledgeSnapshotId) return { outcome: 'reference-conflict' };
          const pr = /** @type {any} */ (st().promptRevision.get(promptTemplateId, promptRevision));
          if (!pr || pr.system_id !== systemId) return { outcome: 'prompt-not-found' };
          if (pr.configuration_id !== configurationId) return { outcome: 'reference-conflict' };
          if (nStr(own.c.active_reference_evaluation_id) !== expectedReferenceId) return { outcome: 'stale' };
          const dup = /** @type {any} */ (st().evalDuplicate.get(configurationId, role, suiteId, suiteRevision, promptTemplateId, promptRevision, sourceSha256, windowStart, windowEnd));
          if (dup) return { outcome: 'duplicate-evaluation', evaluationId: String(dup.evaluation_id) };
          if (n(st().evalCountForConfig.get(configurationId)) >= L.evaluationsPerConfigurationMax) return { outcome: 'capacity' };
          const w = build();
          st().evalInsert.run(w.evaluationId, w.windowId, systemId, configurationId, expectedRevision, own.rev.applicationType, own.rev.modelProvider, own.rev.modelName, own.rev.modelVersion, role, suiteId, suiteRevision,
            promptTemplateId, promptRevision, knowledgeSnapshotId, role === 'CURRENT' ? expectedReferenceId : null, windowStart, windowEnd, w.sourceName, w.provenance, sourceSha256, w.sourceBytes, w.executions.length, w.at,
            w.coverageStatus, w.overallStatus, JSON.stringify(w.summary), JSON.stringify(w.metricVersions));
          w.executions.forEach((/** @type {any} */ x, /** @type {number} */ i) => st().execInsert.run(w.evaluationId, x.testCaseKey, i, x.input, x.response, x.responseSha256, JSON.stringify(x.retrievals), JSON.stringify(x.citations), x.latencyMs, x.promptTokens, x.completionTokens));
          for (const c of w.cases) {
            for (const m of c.metrics) st().metricInsert.run(w.evaluationId, c.testCaseKey, m.metricId, m.metricVersion, m.status, m.value, m.reason, JSON.stringify(m.detail));
            for (const f of c.findings) st().findingInsert.run(w.evaluationId, systemId, configurationId, expectedRevision, role, suiteId, suiteRevision, c.testCaseKey, c.testCaseRevision, c.category, f.checkType, f.checkKey,
              f.metricId, f.metricVersion, f.direction, f.value, f.threshold, f.outcome, f.reason, JSON.stringify(f.detail), w.at);
          }
          if (role === 'REFERENCE' && Number(st().configSetReference.run(w.evaluationId, w.at, configurationId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          const stored = /** @type {any} */ (readEvaluation(w.evaluationId, true));
          const expectedFindings = w.cases.reduce((/** @type {number} */ a, /** @type {any} */ c) => a + c.findings.length, 0);
          if (!stored || stored.findings.length !== expectedFindings || stored.executions.length !== w.executions.length) throw new StoreError('WRITE_FAILED');
          return { outcome: 'created', recordId: w.evaluationId, at: w.at, evaluation: stored };
        } });
    },
    /** Newest-first bounded history (findings without detail). @param {{ systemId: string, configurationId: string | null, limit: number }} x */
    llmListEvaluations({ systemId, configurationId, limit }) {
      return read(() => {
        const rows = configurationId ? st().evalsForConfig.all(systemId, configurationId, limit) : st().evalsFor.all(systemId, limit);
        return { evaluations: rows.map((r) => { const ev = readEvaluation(String(r.evaluation_id), false); if (!ev) throw new StoreError('UNAVAILABLE'); return ev; }), total: n(st().evalCountFor.get(systemId)) };
      });
    },
    /** Full evaluation with its provenance chain records. @param {{ systemId: string, evaluationId: string }} x */
    llmEvaluationDetail({ systemId, evaluationId }) {
      return read(() => {
        const ev = readEvaluation(evaluationId, true);
        if (!ev || ev.systemId !== systemId) return { found: false };
        const reference = ev.referenceEvaluationId ? readEvaluation(ev.referenceEvaluationId, false) : null;
        return { found: true, evaluation: ev, reference, configurationRevision: readRevision(ev.configurationId, ev.configurationRevision),
          suite: readSuiteRevision(ev.suiteId, ev.suiteRevision, true), prompt: readPromptRevision(ev.promptTemplateId, ev.promptRevision, true),
          snapshot: ev.knowledgeSnapshotId ? readSnapshot(ev.knowledgeSnapshotId, false) : null, chunkIndex: Object.fromEntries(snapshotIndex(ev.knowledgeSnapshotId)) };
      });
    },

    /** Read-only view of the monitored findings (same data the alert rules read). @param {{ systemId: string }} x */
    llmMonitoringStatus({ systemId }) { return read(() => ops.llmRagStateForMonitoring(systemId)); },

    /**
     * QUICKWIN-16 integration — called INSIDE the monitoring evaluation transaction. Returns, per configuration and
     * check, the latest VALID finding of a CURRENT evaluation (never NOT_EVALUATED / insufficient ones, never reference
     * evaluations). Nothing is recalculated and no recorded execution is re-processed.
     * Clearance correctness: a finding is NOT dropped because a later suite revision removed or changed its test case
     * (that changes the check key); only a newer valid finding for the same (configuration, check) supersedes it.
     * Whether the check is still in the current suite revision is reported alongside, never used to clear.
     * @param {string} systemId
     */
    llmRagStateForMonitoring(systemId) {
      const configs = st().configsFor.all(systemId, L.configurationsPerSystemMax);
      // Fail closed: configurations are never deleted, so a bounded read that missed one is unreadable state.
      if (n(st().configCountFor.get(systemId)) !== configs.length) throw new StoreError('UNAVAILABLE');
      /** @type {Map<string, { rev: Record<string, any>, keys: Set<string> }>} */
      const current = new Map();
      for (const c of configs) {
        const id = String(c.configuration_id);
        const rev = readRevision(id, Number(c.current_revision));
        if (!rev) throw new StoreError('UNAVAILABLE');
        const keys = new Set();
        for (const su of st().suitesFor.all(id, L.suitesPerConfigurationMax)) {
          for (const tc of readTestCases(String(su.suite_id), Number(su.current_revision))) for (const check of configuredChecks(/** @type {any} */ (tc))) keys.add(checkKeyOf(String(su.suite_id), /** @type {any} */ (tc), check));
        }
        current.set(id, { rev, keys });
      }
      /** @type {Map<string, Record<string, any> | null>} */
      const evals = new Map();
      const results = [];
      for (const row of st().latestValidFor.all(systemId)) {
        const f = toFinding(row, true);
        if (!f) throw new StoreError('UNAVAILABLE');
        const cur = current.get(String(row.configuration_id));
        if (!cur) throw new StoreError('UNAVAILABLE'); // a finding of an unreadable configuration is never "no findings"
        if (!evals.has(f.evaluationId)) { const e = /** @type {any} */ (st().evalById.get(f.evaluationId)); evals.set(f.evaluationId, e ? toEvaluation(e) : null); }
        const ev = evals.get(f.evaluationId);
        if (!ev) throw new StoreError('UNAVAILABLE');
        results.push({ ...f, configurationId: String(row.configuration_id), applicationType: ev.applicationType, modelProvider: ev.modelProvider, modelName: ev.modelName, modelVersion: ev.modelVersion,
          promptTemplateId: ev.promptTemplateId, promptRevision: ev.promptRevision, knowledgeSnapshotId: ev.knowledgeSnapshotId, windowId: ev.windowId, windowStart: ev.windowStart, windowEnd: ev.windowEnd,
          sourceSha256: ev.sourceSha256, currentConfigurationRevision: Number(cur.rev.revision), checkCurrentlyConfigured: cur.keys.has(f.checkKey) });
      }
      return { results };
    },
  };
  return ops;
}
