/**
 * QUICKWIN-10 — local SQLite store for AI system registrations (built-in `node:sqlite`).
 *
 * Deliberately separate from the assessment-history store: its own database file and table, and
 * no knowledge of risk, approval or evidence. Narrow interface: register / list / status / close.
 *
 * Guarantees (single local database file):
 *   - register() runs its checks and the insert inside one IMMEDIATE transaction with
 *     synchronous=FULL; on any storage error it throws and nothing is reported as saved.
 *   - system_id, name_key and submission_key are UNIQUE. A generated id that collides is
 *     regenerated (bounded retries); a reused submission key returns the original record when the
 *     details match (idempotent replay) and is refused when they differ.
 *   - All SQL is parameterized. Rows that fail the record contract on read are skipped and counted,
 *     never "repaired" into invented records.
 * Not guaranteed: tamper-evidence, immutability, retention or audit status.
 */
import { DatabaseSync } from 'node:sqlite';
import { AI_SYSTEM_TYPES, LIFECYCLE_STAGES, CHANGE_TYPES, isRegisteredSystemRecord, isChangeRecord } from '../contracts/systemRegistrationContract.mjs';
import {
  APPLICABILITY_VALUES, IMPLEMENTATION_STATUSES, IMPLEMENTATION_PROVENANCE, MAPPING_EVENT_TYPES, isControlMappingRecord, isMappingEventRecord,
} from '../contracts/controlMappingContract.mjs';
import { GOVERNANCE_CONTROLS } from '../domain/governanceControlCatalog.mjs';
import {
  EVIDENCE_CATEGORIES, EVIDENCE_STATUSES, EVIDENCE_EVENT_TYPES, INTEGRITY_RESULTS, EVIDENCE_MEDIA_TYPES, EVIDENCE_SOURCE, EVIDENCE_MAX_FILE_BYTES,
  isEvidenceRecord, isEvidenceEventRecord,
} from '../contracts/evidenceContract.mjs';
import { GOVERNANCE_REVIEW_SCHEMA, createGovernanceReviewOps } from './sqliteGovernanceReviewOps.mjs';
import { GOVERNANCE_ALERT_SCHEMA, createGovernanceAlertOps, seedMonitoringRules, rebuildAlertTableIfNeeded } from './sqliteGovernanceAlertOps.mjs';
import { DRIFT_MONITORING_SCHEMA, createDriftMonitoringOps } from './sqliteDriftMonitoringOps.mjs';
import { PERFORMANCE_MONITORING_SCHEMA, createPerformanceMonitoringOps } from './sqlitePerformanceMonitoringOps.mjs';
import { LLM_RAG_GOVERNANCE_SCHEMA, createLlmRagGovernanceOps } from './sqliteLlmRagGovernanceOps.mjs';
import { AGENT_RUNTIME_SCHEMA, createAgentRuntimeOps } from './sqliteAgentRuntimeOps.mjs';
import { AI_LINEAGE_SCHEMA, createAiLineageOps } from './sqliteAiLineageOps.mjs';
import { THIRD_PARTY_RISK_SCHEMA, createThirdPartyRiskOps, seedThirdPartyQuestionnaire } from './sqliteThirdPartyRiskOps.mjs';
import { REGULATORY_CROSSWALK_SCHEMA, createRegulatoryCrosswalkOps, seedRegulatoryCatalog } from './sqliteRegulatoryCrosswalkOps.mjs';
import { INCIDENT_MANAGEMENT_SCHEMA, createIncidentManagementOps } from './sqliteIncidentManagementOps.mjs';
import { OPERATING_MODEL_SCHEMA, createOperatingModelOps } from './sqliteOperatingModelOps.mjs';
import { CONTINUOUS_ASSURANCE_SCHEMA, createContinuousAssuranceOps, checksetDefinition } from './sqliteContinuousAssuranceOps.mjs';
import { CA_CHECKSET_VERSION, CA_METHOD_VERSION } from '../contracts/continuousAssuranceContract.mjs';
import { createHash } from 'node:crypto';
import { CONTEXT_MAPPINGS_MAX, CONTEXT_EVIDENCE_MAX } from '../contracts/governanceReviewContract.mjs';

export class RegistryStoreError extends Error {
  /** @param {'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED'} code */
  constructor(code) { super(`AI system registry store: ${code}`); this.code = code; }
}

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const SCHEMA = `
CREATE TABLE IF NOT EXISTS registered_ai_systems (
  seq                    INTEGER PRIMARY KEY AUTOINCREMENT,
  system_id              TEXT    NOT NULL UNIQUE,
  schema_version         INTEGER NOT NULL,
  name                   TEXT    NOT NULL,
  name_key               TEXT    NOT NULL UNIQUE,
  purpose                TEXT    NOT NULL,
  owner                  TEXT    NOT NULL,
  system_type            TEXT    NOT NULL CHECK (system_type IN (${list(AI_SYSTEM_TYPES)})),
  domain                 TEXT    NOT NULL,
  lifecycle_stage        TEXT    NOT NULL CHECK (lifecycle_stage IN (${list(LIFECYCLE_STAGES)})),
  description            TEXT,
  registered_at          TEXT    NOT NULL,
  source                 TEXT    NOT NULL,
  registered_by          TEXT    CHECK (registered_by IS NULL),
  actor_verification     TEXT    NOT NULL,
  submission_key         TEXT    UNIQUE,
  submission_fingerprint TEXT
) STRICT;
`;
// QUICKWIN-11: change history in the same database file. `revision` (added to existing QUICKWIN-10
// databases by an additive migration, default 1) is the optimistic-concurrency token; every
// accepted change increments it in the same transaction that inserts the change row.
const CHANGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS registered_ai_system_changes (
  seq                    INTEGER PRIMARY KEY AUTOINCREMENT,
  change_id              TEXT    NOT NULL UNIQUE,
  system_id              TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  change_type            TEXT    NOT NULL CHECK (change_type IN (${list(CHANGE_TYPES)})),
  previous_value         TEXT    NOT NULL,
  new_value              TEXT    NOT NULL,
  reason                 TEXT    NOT NULL,
  changed_at             TEXT    NOT NULL,
  resulting_revision     INTEGER NOT NULL CHECK (resulting_revision >= 2),
  changed_by             TEXT    CHECK (changed_by IS NULL),
  actor_verification     TEXT    NOT NULL,
  submission_key         TEXT    NOT NULL UNIQUE,
  submission_fingerprint TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS registered_ai_system_changes_by_system ON registered_ai_system_changes (system_id, seq);
`;
// QUICKWIN-13: governance control mappings in the same registry database file, so a mapping has a
// real foreign key to its registered system. `governance_control_catalog` is a referential anchor
// seeded from the server-owned catalog module (the module stays the source of the control content).
// A mapping row and its change-event row are always written in one IMMEDIATE transaction; UNIQUE
// (system_id, control_id) prevents duplicate mappings; the CHECKs mirror the contract rules so a
// row that contradicts them cannot be stored even by a faulty caller.
const MAPPING_SCHEMA = `
CREATE TABLE IF NOT EXISTS governance_control_catalog (
  control_id       TEXT NOT NULL PRIMARY KEY,
  catalog_version  TEXT NOT NULL,
  title            TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS governance_control_mappings (
  seq                       INTEGER PRIMARY KEY AUTOINCREMENT,
  mapping_id                TEXT    NOT NULL UNIQUE,
  system_id                 TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  control_id                TEXT    NOT NULL REFERENCES governance_control_catalog(control_id),
  catalog_version           TEXT    NOT NULL,
  applicability             TEXT    NOT NULL CHECK (applicability IN (${list(APPLICABILITY_VALUES)})),
  rationale                 TEXT,
  responsible_owner         TEXT,
  implementation_status     TEXT    NOT NULL CHECK (implementation_status IN (${list(IMPLEMENTATION_STATUSES)})),
  implementation_provenance TEXT    NOT NULL CHECK (implementation_provenance = '${IMPLEMENTATION_PROVENANCE}'),
  assessment_event_id       TEXT,
  assessment_policy_version TEXT,
  assessment_decision       TEXT,
  assessment_recorded_at    TEXT,
  created_at                TEXT    NOT NULL,
  updated_at                TEXT    NOT NULL,
  revision                  INTEGER NOT NULL CHECK (revision >= 1),
  recorded_by               TEXT    CHECK (recorded_by IS NULL),
  actor_verification        TEXT    NOT NULL,
  UNIQUE (system_id, control_id),
  CHECK (applicability = 'APPLICABLE' OR implementation_status = 'NOT_EVALUATED'),
  CHECK (applicability <> 'NOT_APPLICABLE' OR rationale IS NOT NULL),
  CHECK ((assessment_event_id IS NULL) = (assessment_policy_version IS NULL) AND (assessment_event_id IS NULL) = (assessment_decision IS NULL) AND (assessment_event_id IS NULL) = (assessment_recorded_at IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS governance_control_mappings_by_system ON governance_control_mappings (system_id, seq);
CREATE TABLE IF NOT EXISTS governance_control_mapping_events (
  seq                       INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id                  TEXT    NOT NULL UNIQUE,
  mapping_id                TEXT    NOT NULL REFERENCES governance_control_mappings(mapping_id),
  system_id                 TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  control_id                TEXT    NOT NULL,
  event_type                TEXT    NOT NULL CHECK (event_type IN (${list(MAPPING_EVENT_TYPES)})),
  changes                   TEXT    NOT NULL,
  reason                    TEXT,
  recorded_at               TEXT    NOT NULL,
  resulting_revision        INTEGER NOT NULL CHECK (resulting_revision >= 1),
  assessment_event_id       TEXT,
  assessment_policy_version TEXT,
  assessment_decision       TEXT,
  assessment_recorded_at    TEXT,
  recorded_by               TEXT    CHECK (recorded_by IS NULL),
  actor_verification        TEXT    NOT NULL,
  submission_key            TEXT    NOT NULL UNIQUE,
  submission_fingerprint    TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS governance_control_mapping_events_by_mapping ON governance_control_mapping_events (mapping_id, seq);
`;
// QUICKWIN-14: submitted evidence in the same registry database file, so a record has real foreign
// keys to its registered system and (optionally) to one of that system's control mappings. The
// artifact bytes live in their own table (so listing never loads them) but are inserted in the SAME
// IMMEDIATE transaction as the metadata row and its SUBMITTED history event: either all three are
// stored or none is. Artifact rows are never updated by the application; withdrawal and supersession
// change only the administrative status columns. CHECKs mirror the contract rules.
const EVIDENCE_SCHEMA = `
CREATE TABLE IF NOT EXISTS evidence_records (
  seq                       INTEGER PRIMARY KEY AUTOINCREMENT,
  evidence_id               TEXT    NOT NULL UNIQUE,
  system_id                 TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  title                     TEXT    NOT NULL,
  description               TEXT,
  category                  TEXT    NOT NULL CHECK (category IN (${list(EVIDENCE_CATEGORIES)})),
  file_name                 TEXT    NOT NULL,
  media_type                TEXT    NOT NULL CHECK (media_type IN (${list(EVIDENCE_MEDIA_TYPES)})),
  size_bytes                INTEGER NOT NULL CHECK (size_bytes >= 1 AND size_bytes <= ${EVIDENCE_MAX_FILE_BYTES}),
  sha256                    TEXT    NOT NULL CHECK (length(sha256) = 64),
  control_mapping_id        TEXT    REFERENCES governance_control_mappings(mapping_id),
  control_id                TEXT,
  mapping_revision          INTEGER,
  assessment_event_id       TEXT,
  assessment_policy_version TEXT,
  assessment_decision       TEXT,
  assessment_recorded_at    TEXT,
  status                    TEXT    NOT NULL CHECK (status IN (${list(EVIDENCE_STATUSES)})),
  status_reason             TEXT,
  status_changed_at         TEXT,
  superseded_by             TEXT    REFERENCES evidence_records(evidence_id),
  submitted_at              TEXT    NOT NULL,
  revision                  INTEGER NOT NULL CHECK (revision >= 1),
  source                    TEXT    NOT NULL CHECK (source = '${EVIDENCE_SOURCE}'),
  submitted_by              TEXT    CHECK (submitted_by IS NULL),
  actor_verification        TEXT    NOT NULL,
  CHECK ((control_mapping_id IS NULL) = (control_id IS NULL) AND (control_mapping_id IS NULL) = (mapping_revision IS NULL)),
  CHECK ((assessment_event_id IS NULL) = (assessment_policy_version IS NULL) AND (assessment_event_id IS NULL) = (assessment_decision IS NULL) AND (assessment_event_id IS NULL) = (assessment_recorded_at IS NULL)),
  CHECK ((status = 'SUPERSEDED') = (superseded_by IS NOT NULL)),
  CHECK ((status = 'SUBMITTED') = (status_reason IS NULL) AND (status = 'SUBMITTED') = (status_changed_at IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS evidence_records_by_system ON evidence_records (system_id, seq);
CREATE TABLE IF NOT EXISTS evidence_artifacts (
  evidence_id               TEXT    NOT NULL PRIMARY KEY REFERENCES evidence_records(evidence_id),
  content                   BLOB    NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS evidence_events (
  seq                       INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id                  TEXT    NOT NULL UNIQUE,
  evidence_id               TEXT    NOT NULL REFERENCES evidence_records(evidence_id),
  system_id                 TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  event_type                TEXT    NOT NULL CHECK (event_type IN (${list(EVIDENCE_EVENT_TYPES)})),
  previous_status           TEXT,
  new_status                TEXT,
  reason                    TEXT,
  superseded_by             TEXT,
  integrity_result          TEXT    CHECK (integrity_result IS NULL OR integrity_result IN (${list(INTEGRITY_RESULTS)})),
  computed_sha256           TEXT,
  recorded_at               TEXT    NOT NULL,
  resulting_revision        INTEGER NOT NULL CHECK (resulting_revision >= 1),
  recorded_by               TEXT    CHECK (recorded_by IS NULL),
  actor_verification        TEXT    NOT NULL,
  submission_key            TEXT    NOT NULL UNIQUE,
  submission_fingerprint    TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS evidence_events_by_evidence ON evidence_events (evidence_id, seq);
`;
const EVIDENCE_COLUMNS = 'evidence_id, system_id, title, description, category, file_name, media_type, size_bytes, sha256, control_mapping_id, control_id, mapping_revision, assessment_event_id, assessment_policy_version, assessment_decision, assessment_recorded_at, status, status_reason, status_changed_at, superseded_by, submitted_at, revision, source, submitted_by, actor_verification';
const EVIDENCE_EVENT_COLUMNS = 'event_id, evidence_id, system_id, event_type, previous_status, new_status, reason, superseded_by, integrity_result, computed_sha256, recorded_at, resulting_revision, recorded_by, actor_verification, submission_fingerprint';

/** @param {Record<string, unknown>} row */
function toEvidence(row) {
  return {
    evidenceId: row.evidence_id, systemId: row.system_id, title: row.title, description: row.description, category: row.category,
    fileName: row.file_name, mediaType: row.media_type, sizeBytes: row.size_bytes, sha256: row.sha256,
    controlMapping: row.control_mapping_id === null && row.control_id === null && row.mapping_revision === null ? null
      : { mappingId: row.control_mapping_id, controlId: row.control_id, mappingRevision: row.mapping_revision },
    assessmentContext: toContext(row),
    status: row.status, statusReason: row.status_reason, statusChangedAt: row.status_changed_at, supersededByEvidenceId: row.superseded_by,
    submittedAt: row.submitted_at, revision: row.revision, source: row.source, submittedBy: row.submitted_by, actorVerification: row.actor_verification,
  };
}
/** @param {Record<string, unknown>} row */
function toEvidenceEvent(row) {
  return {
    eventId: row.event_id, evidenceId: row.evidence_id, systemId: row.system_id, eventType: row.event_type, previousStatus: row.previous_status,
    newStatus: row.new_status, reason: row.reason, supersededByEvidenceId: row.superseded_by, integrityResult: row.integrity_result,
    computedSha256: row.computed_sha256, recordedAt: row.recorded_at, resultingRevision: row.resulting_revision, recordedBy: row.recorded_by,
    actorVerification: row.actor_verification,
  };
}
/** @param {unknown} c @returns {Buffer | null} */
const asBytes = (c) => (c instanceof Uint8Array ? Buffer.from(c.buffer, c.byteOffset, c.byteLength) : null);

const MAPPING_COLUMNS = 'mapping_id, system_id, control_id, catalog_version, applicability, rationale, responsible_owner, implementation_status, implementation_provenance, assessment_event_id, assessment_policy_version, assessment_decision, assessment_recorded_at, created_at, updated_at, revision, recorded_by, actor_verification';
const EVENT_COLUMNS = 'event_id, mapping_id, system_id, control_id, event_type, changes, reason, recorded_at, resulting_revision, assessment_event_id, assessment_policy_version, assessment_decision, assessment_recorded_at, recorded_by, actor_verification, submission_fingerprint';

/** @param {Record<string, unknown>} row */
const toContext = (row) => (row.assessment_event_id === null && row.assessment_policy_version === null && row.assessment_decision === null && row.assessment_recorded_at === null
  ? null
  : { eventId: row.assessment_event_id, policyVersion: row.assessment_policy_version, decision: row.assessment_decision, recordedAt: row.assessment_recorded_at });

/** @param {Record<string, unknown>} row */
function toMapping(row) {
  return {
    mappingId: row.mapping_id, systemId: row.system_id, controlId: row.control_id, catalogVersion: row.catalog_version,
    applicability: row.applicability, rationale: row.rationale, responsibleOwner: row.responsible_owner,
    implementationStatus: row.implementation_status, implementationProvenance: row.implementation_provenance,
    assessmentContext: toContext(row), createdAt: row.created_at, updatedAt: row.updated_at, revision: row.revision,
    recordedBy: row.recorded_by, actorVerification: row.actor_verification,
  };
}

/** @param {Record<string, unknown>} row */
function toMappingEvent(row) {
  /** @type {unknown} Unparseable JSON stays null, so the event fails the record contract and is skipped. */
  let changes;
  try { changes = JSON.parse(String(row.changes)); } catch { changes = null; }
  return {
    eventId: row.event_id, mappingId: row.mapping_id, systemId: row.system_id, controlId: row.control_id, eventType: row.event_type,
    changes, reason: row.reason, recordedAt: row.recorded_at, resultingRevision: row.resulting_revision, assessmentContext: toContext(row),
    recordedBy: row.recorded_by, actorVerification: row.actor_verification,
  };
}

/** @param {any} c */
const ctxParams = (c) => (c ? [c.eventId, c.policyVersion, c.decision, c.recordedAt] : [null, null, null, null]);

const COLUMNS = 'system_id, schema_version, name, purpose, owner, system_type, domain, lifecycle_stage, description, registered_at, source, registered_by, actor_verification, submission_fingerprint';
const CHANGE_COLUMNS = 'change_id, system_id, change_type, previous_value, new_value, reason, changed_at, resulting_revision, changed_by, actor_verification, submission_fingerprint';
const MAX_ID_ATTEMPTS = 5;

/** @param {Record<string, unknown>} row */
function toChange(row) {
  return {
    changeId: row.change_id,
    systemId: row.system_id,
    changeType: row.change_type,
    previousValue: row.previous_value,
    newValue: row.new_value,
    reason: row.reason,
    changedAt: row.changed_at,
    resultingRevision: row.resulting_revision,
    changedBy: row.changed_by,
    actorVerification: row.actor_verification,
  };
}

/**
 * Additive migration for QUICKWIN-10 databases: add `revision` when absent.
 * @param {DatabaseSync} db @param {{ failMigration?: boolean }} [thirdPartyOptions] @param {{ failMigration?: boolean }} [regulatoryOptions] @param {{ failMigration?: boolean }} [incidentOptions]
 * @param {{ failMigration?: boolean }} [operatingModelOptions] @param {{ failMigration?: boolean }} [continuousAssuranceOptions]
 */
function migrate(db, thirdPartyOptions, regulatoryOptions, incidentOptions, operatingModelOptions, continuousAssuranceOptions) {
  const cols = /** @type {Array<{ name: string }>} */ (/** @type {unknown} */ (db.prepare('PRAGMA table_info(registered_ai_systems)').all()));
  if (!cols.some((c) => c.name === 'revision')) db.exec('ALTER TABLE registered_ai_systems ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1)');
  db.exec(CHANGE_SCHEMA);
  // QUICKWIN-13: additive — new tables only; existing tables and rows are not altered.
  db.exec(MAPPING_SCHEMA);
  const seed = db.prepare('INSERT INTO governance_control_catalog (control_id, catalog_version, title) VALUES (?, ?, ?) ON CONFLICT(control_id) DO UPDATE SET catalog_version = excluded.catalog_version, title = excluded.title');
  for (const c of GOVERNANCE_CONTROLS) seed.run(c.controlId, c.catalogVersion, c.title);
  // QUICKWIN-14: additive — new evidence tables only; existing tables and rows are not altered.
  db.exec(EVIDENCE_SCHEMA);
  // QUICKWIN-15: additive — governance review tables and their retention triggers only.
  db.exec(GOVERNANCE_REVIEW_SCHEMA);
  // QUICKWIN-16: additive — monitoring rule versions, evaluation runs, alerts and alert history only.
  db.exec(GOVERNANCE_ALERT_SCHEMA);
  seedMonitoringRules(db);
  // QUICKWIN-17: additive — drift monitoring configurations, baselines, windows and results only.
  db.exec(DRIFT_MONITORING_SCHEMA);
  // QUICKWIN-18: additive — performance / fairness configurations, references, evaluations, metrics, group
  // confusion matrices and findings only. New QUICKWIN-18 rule versions are seeded above (existing ones untouched).
  db.exec(PERFORMANCE_MONITORING_SCHEMA);
  // QUICKWIN-19: additive — LLM / RAG configurations, prompt revisions, knowledge sources, document revisions, chunks,
  // snapshots, suite revisions, test cases, evaluations, recorded executions, metric results, findings and submission
  // keys only. New QUICKWIN-19 rule versions are seeded above (existing ones untouched).
  db.exec(LLM_RAG_GOVERNANCE_SCHEMA);
  // QUICKWIN-20: additive — agent runtime catalog (agents, tools, policies and their revisions), recorded runs,
  // event batches, events, retrospective evaluations, findings and submission keys only. New QUICKWIN-20 rule
  // versions are seeded above (existing ones untouched).
  db.exec(AGENT_RUNTIME_SCHEMA);
  // QUICKWIN-21: additive — registered lineage components, declared relationships (and their revisions), immutable
  // AI-BOM snapshots with their component / relationship / source rows and submission keys only. No existing table is
  // altered; QW10–QW20 records are only read. New QUICKWIN-21 rule versions are seeded above (existing ones untouched).
  db.exec(AI_LINEAGE_SCHEMA);
  // QUICKWIN-22: additive — suppliers, offerings, subprocessor declarations, system dependencies (and their
  // revisions), the versioned due-diligence questionnaire, immutable assessment revisions, evidence links and
  // submission keys only. No existing table is altered; QW14 evidence and QW21 lineage records are only read. New
  // QUICKWIN-22 rule versions are seeded above (existing ones untouched).
  db.exec(THIRD_PARTY_RISK_SCHEMA);
  seedThirdPartyQuestionnaire(db, new Date().toISOString());
  // Test-only fault injection: proves a failure after the QW22 DDL rolls the whole migration back.
  if (thirdPartyOptions?.failMigration) throw new Error('injected QUICKWIN-22 migration failure');
  // QUICKWIN-23: additive — rcw_ tables, triggers and the seeded reference catalog (fixed ids, INSERT OR IGNORE: an
  // existing row is never rewritten). No existing table is altered; QW13 controls / mappings, QW14 evidence and
  // QW15–QW22 records are only read. New QUICKWIN-23 rule versions are seeded with the others (existing ones untouched).
  db.exec(REGULATORY_CROSSWALK_SCHEMA);
  seedRegulatoryCatalog(db, new Date().toISOString());
  // Test-only fault injection: proves a failure after the QW23 DDL and seed rolls the whole migration back.
  if (regulatoryOptions?.failMigration) throw new Error('injected QUICKWIN-23 migration failure');
  // QUICKWIN-24: additive — inc_ tables (incidents and their revisions, affected-system links, source links, response
  // actions and their revisions / evidence, reporting reviews, post-incident reviews, timeline events and submission
  // keys) and their retention triggers only. No existing table is altered; QW10–QW23 records are only read. New
  // QUICKWIN-24 rule versions are seeded with the others (existing ones untouched).
  db.exec(INCIDENT_MANAGEMENT_SCHEMA);
  // Test-only fault injection: proves a failure after the QW24 DDL rolls the whole migration back.
  if (incidentOptions?.failMigration) throw new Error('injected QUICKWIN-24 migration failure');
  // QUICKWIN-25: additive — gom_ tables (roles, responsibility assignments, forums, oversight schedules, sessions and
  // their revisions, references, outcomes, escalations, follow-up actions, the event trail and submission keys) and
  // their retention triggers / partial unique indexes only. No existing table is altered; QW10–QW24 records are only
  // read. New QUICKWIN-25 rule versions are seeded with the others (existing ones untouched).
  db.exec(OPERATING_MODEL_SCHEMA);
  // Test-only fault injection: proves a failure after the QW25 DDL rolls the whole migration back.
  if (operatingModelOptions?.failMigration) throw new Error('injected QUICKWIN-25 migration failure');
  // QUICKWIN-26: additive — ca_ tables (check-set versions, immutable assurance evaluations, their source health,
  // observations and observation source references) and their retention triggers only. No existing table is altered;
  // QW10–QW25 records are only read. The current check-set version is seeded with INSERT OR IGNORE (never rewritten).
  // No monitoring rule is added: continuous assurance consumes the existing 48 QW16 rule results as source data.
  db.exec(CONTINUOUS_ASSURANCE_SCHEMA);
  const { definition, definitionSha256 } = checksetDefinition((text) => createHash('sha256').update(text, 'utf8').digest('hex'));
  db.prepare('INSERT OR IGNORE INTO ca_checksets (checkset_version, method_version, definition, definition_sha256, recorded_at) VALUES (?, ?, ?, ?, ?)')
    .run(CA_CHECKSET_VERSION, CA_METHOD_VERSION, definition, definitionSha256, new Date().toISOString());
  // Test-only fault injection: proves a failure after the QW26 DDL and seed rolls the whole migration back.
  if (continuousAssuranceOptions?.failMigration) throw new Error('injected QUICKWIN-26 migration failure');
}

/** @param {Record<string, unknown>} row */
function toRecord(row) {
  return {
    schemaVersion: row.schema_version,
    id: row.system_id,
    name: row.name,
    purpose: row.purpose,
    owner: row.owner,
    systemType: row.system_type,
    domain: row.domain,
    lifecycleStage: row.lifecycle_stage,
    description: row.description,
    registeredAt: row.registered_at,
    source: row.source,
    registeredBy: row.registered_by,
    actorVerification: row.actor_verification,
  };
}

/** @param {unknown} e @param {string} column */
const uniqueViolation = (e, column) => e instanceof Error && /UNIQUE constraint failed/i.test(e.message) && e.message.includes(`registered_ai_systems.${column}`);

/**
 * @param {{ filePath: string, capacity: number, lineageFaults?: { failSubsystems?: Set<string> }, thirdPartyOptions?: { failMigration?: boolean, today?: () => string },
 *   regulatoryOptions?: { failMigration?: boolean, today?: () => string }, incidentOptions?: { failMigration?: boolean, today?: () => string },
 *   operatingModelOptions?: { failMigration?: boolean, today?: () => string, idSource?: () => string },
 *   continuousAssuranceOptions?: { failMigration?: boolean, idSource?: () => string, failAreas?: Set<string> } }} options
 */
export function createSqliteSystemRegistryStore({ filePath, capacity, lineageFaults, thirdPartyOptions, regulatoryOptions, incidentOptions, operatingModelOptions, continuousAssuranceOptions }) {
  /** @type {DatabaseSync | null} */
  let db = null;
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let stmt = {};
  let available = false;

  try {
    db = new DatabaseSync(filePath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 2000; PRAGMA foreign_keys = ON;');
    db.exec(SCHEMA);
    db.exec('BEGIN IMMEDIATE');
    try { migrate(db, thirdPartyOptions, regulatoryOptions, incidentOptions, operatingModelOptions, continuousAssuranceOptions); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch { /* none open */ } throw e; }
    // QUICKWIN-17 / QUICKWIN-18: an older alerts table is rebuilt (rows preserved) so drift, performance and
    // fairness alerts satisfy its CHECK lists. A failed rebuild rolls back and leaves the store unavailable.
    rebuildAlertTableIfNeeded(db);
    stmt = {
      systemForChange: db.prepare(`SELECT ${COLUMNS}, revision FROM registered_ai_systems WHERE system_id = ?`),
      // Separate fixed statements per field: no column name is ever derived from input.
      setOwner: db.prepare('UPDATE registered_ai_systems SET owner = ?, revision = revision + 1 WHERE system_id = ? AND revision = ?'),
      setStage: db.prepare('UPDATE registered_ai_systems SET lifecycle_stage = ?, revision = revision + 1 WHERE system_id = ? AND revision = ?'),
      insertChange: db.prepare(`INSERT INTO registered_ai_system_changes (change_id, system_id, change_type, previous_value, new_value, reason, changed_at, resulting_revision, changed_by, actor_verification, submission_key, submission_fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`),
      changeBySubmission: db.prepare(`SELECT ${CHANGE_COLUMNS} FROM registered_ai_system_changes WHERE submission_key = ?`),
      changeById: db.prepare(`SELECT ${CHANGE_COLUMNS} FROM registered_ai_system_changes WHERE change_id = ?`),
      changeCount: db.prepare('SELECT COUNT(*) AS n FROM registered_ai_system_changes WHERE system_id = ?'),
      changesFor: db.prepare(`SELECT ${CHANGE_COLUMNS} FROM registered_ai_system_changes WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
      insert: db.prepare(`INSERT INTO registered_ai_systems (system_id, schema_version, name, name_key, purpose, owner, system_type, domain, lifecycle_stage, description, registered_at, source, registered_by, actor_verification, submission_key, submission_fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`),
      byId: db.prepare(`SELECT ${COLUMNS} FROM registered_ai_systems WHERE system_id = ?`),
      bySubmission: db.prepare(`SELECT ${COLUMNS} FROM registered_ai_systems WHERE submission_key = ?`),
      nameTaken: db.prepare('SELECT 1 AS present FROM registered_ai_systems WHERE name_key = ?'),
      count: db.prepare('SELECT COUNT(*) AS n FROM registered_ai_systems'),
      all: db.prepare(`SELECT ${COLUMNS} FROM registered_ai_systems ORDER BY seq DESC LIMIT ?`),
      // QUICKWIN-13 control mappings
      mapInsert: db.prepare(`INSERT INTO governance_control_mappings (mapping_id, system_id, control_id, catalog_version, applicability, rationale, responsible_owner, implementation_status, implementation_provenance, assessment_event_id, assessment_policy_version, assessment_decision, assessment_recorded_at, created_at, updated_at, revision, recorded_by, actor_verification)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`),
      mapUpdate: db.prepare(`UPDATE governance_control_mappings SET applicability = ?, rationale = ?, responsible_owner = ?, implementation_status = ?, assessment_event_id = ?, assessment_policy_version = ?, assessment_decision = ?, assessment_recorded_at = ?, updated_at = ?, revision = revision + 1
        WHERE mapping_id = ? AND system_id = ? AND revision = ?`),
      mapById: db.prepare(`SELECT ${MAPPING_COLUMNS} FROM governance_control_mappings WHERE mapping_id = ?`),
      mapBySystemControl: db.prepare('SELECT mapping_id FROM governance_control_mappings WHERE system_id = ? AND control_id = ?'),
      mapsFor: db.prepare(`SELECT ${MAPPING_COLUMNS} FROM governance_control_mappings WHERE system_id = ? ORDER BY seq ASC LIMIT ?`),
      mapsAll: db.prepare(`SELECT ${MAPPING_COLUMNS} FROM governance_control_mappings ORDER BY seq ASC LIMIT ?`),
      catalogHas: db.prepare('SELECT 1 AS present FROM governance_control_catalog WHERE control_id = ?'),
      evInsert: db.prepare(`INSERT INTO governance_control_mapping_events (event_id, mapping_id, system_id, control_id, event_type, changes, reason, recorded_at, resulting_revision, assessment_event_id, assessment_policy_version, assessment_decision, assessment_recorded_at, recorded_by, actor_verification, submission_key, submission_fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`),
      evById: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_control_mapping_events WHERE event_id = ?`),
      evBySubmission: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_control_mapping_events WHERE submission_key = ?`),
      evFor: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_control_mapping_events WHERE mapping_id = ? ORDER BY seq DESC LIMIT ?`),
      evCount: db.prepare('SELECT COUNT(*) AS n FROM governance_control_mapping_events WHERE mapping_id = ?'),
      // QUICKWIN-14 evidence. No statement updates or deletes evidence_artifacts.
      evdInsert: db.prepare(`INSERT INTO evidence_records (evidence_id, system_id, title, description, category, file_name, media_type, size_bytes, sha256, control_mapping_id, control_id, mapping_revision, assessment_event_id, assessment_policy_version, assessment_decision, assessment_recorded_at, status, status_reason, status_changed_at, superseded_by, submitted_at, revision, source, submitted_by, actor_verification)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', NULL, NULL, NULL, ?, 1, ?, NULL, ?)`),
      evdArtifactInsert: db.prepare('INSERT INTO evidence_artifacts (evidence_id, content) VALUES (?, ?)'),
      evdArtifact: db.prepare('SELECT content FROM evidence_artifacts WHERE evidence_id = ?'),
      evdArtifactLength: db.prepare('SELECT length(content) AS n FROM evidence_artifacts WHERE evidence_id = ?'),
      evdById: db.prepare(`SELECT ${EVIDENCE_COLUMNS} FROM evidence_records WHERE evidence_id = ?`),
      evdFor: db.prepare(`SELECT ${EVIDENCE_COLUMNS} FROM evidence_records WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
      evdAll: db.prepare(`SELECT ${EVIDENCE_COLUMNS} FROM evidence_records ORDER BY seq ASC LIMIT ?`),
      evdCountFor: db.prepare('SELECT COUNT(*) AS n FROM evidence_records WHERE system_id = ?'),
      evdTotalBytes: db.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS n FROM evidence_records'),
      evdSetStatus: db.prepare(`UPDATE evidence_records SET status = ?, status_reason = ?, status_changed_at = ?, superseded_by = ?, revision = revision + 1
        WHERE evidence_id = ? AND system_id = ? AND revision = ? AND status = 'SUBMITTED'`),
      eveInsert: db.prepare(`INSERT INTO evidence_events (event_id, evidence_id, system_id, event_type, previous_status, new_status, reason, superseded_by, integrity_result, computed_sha256, recorded_at, resulting_revision, recorded_by, actor_verification, submission_key, submission_fingerprint)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`),
      eveById: db.prepare(`SELECT ${EVIDENCE_EVENT_COLUMNS} FROM evidence_events WHERE event_id = ?`),
      eveBySubmission: db.prepare(`SELECT ${EVIDENCE_EVENT_COLUMNS} FROM evidence_events WHERE submission_key = ?`),
      eveFor: db.prepare(`SELECT ${EVIDENCE_EVENT_COLUMNS} FROM evidence_events WHERE evidence_id = ? ORDER BY seq DESC LIMIT ?`),
      eveCount: db.prepare('SELECT COUNT(*) AS n FROM evidence_events WHERE evidence_id = ?'),
      eveLatestIntegrityFor: db.prepare(`SELECT evidence_id, event_id, integrity_result, recorded_at FROM evidence_events
        WHERE seq IN (SELECT MAX(seq) FROM evidence_events WHERE event_type = 'INTEGRITY_CHECKED' AND system_id = ? GROUP BY evidence_id)`),
      eveLatestIntegrityAll: db.prepare(`SELECT evidence_id, event_id, integrity_result, recorded_at FROM evidence_events
        WHERE seq IN (SELECT MAX(seq) FROM evidence_events WHERE event_type = 'INTEGRITY_CHECKED' GROUP BY evidence_id)`),
    };
    available = true;
  } catch {
    available = false;
    try { db?.close(); } catch { /* never opened */ }
    db = null;
  }

  const rollback = () => { try { db?.exec('ROLLBACK'); } catch { /* no open transaction */ } };

  /**
   * QUICKWIN-13: read back a mapping and one of its events (inside the caller's transaction).
   * @param {string} mappingId @param {string} eventId
   */
  const readMappingAndEvent = (mappingId, eventId) => {
    const mr = /** @type {Record<string, unknown> | undefined} */ (stmt.mapById.get(mappingId));
    const er = /** @type {Record<string, unknown> | undefined} */ (stmt.evById.get(eventId));
    const mapping = mr ? toMapping(mr) : null;
    const event = er ? toMappingEvent(er) : null;
    if (!isControlMappingRecord(mapping) || !isMappingEventRecord(event)) return null;
    return { mapping: /** @type {Record<string, any>} */ (mapping), event: /** @type {Record<string, any>} */ (event) };
  };
  /**
   * A reused submission key: same details (fingerprint) and system => the original event and the
   * mapping's current state; otherwise a conflict. Null when the key is unused.
   * @param {string} systemId @param {string} submissionKey @param {string} fingerprint
   * @returns {null | { outcome: 'submission-conflict' } | { outcome: 'replayed', mapping: Record<string, any>, event: Record<string, any> }}
   */
  const replayMapping = (systemId, submissionKey, fingerprint) => {
    const prior = /** @type {Record<string, unknown> | undefined} */ (stmt.evBySubmission.get(submissionKey));
    if (!prior) return null;
    if (prior.submission_fingerprint !== fingerprint || prior.system_id !== systemId) return { outcome: 'submission-conflict' };
    const stored = readMappingAndEvent(String(prior.mapping_id), String(prior.event_id));
    if (!stored) throw new RegistryStoreError('WRITE_FAILED');
    return { outcome: 'replayed', ...stored };
  };

  // ---- QUICKWIN-14 evidence helpers (all called inside the caller's transaction) ----
  /** @param {string} evidenceId @param {string} eventId */
  const readEvidenceAndEvent = (evidenceId, eventId) => {
    const rr = /** @type {Record<string, unknown> | undefined} */ (stmt.evdById.get(evidenceId));
    const er = /** @type {Record<string, unknown> | undefined} */ (stmt.eveById.get(eventId));
    const record = rr ? toEvidence(rr) : null;
    const event = er ? toEvidenceEvent(er) : null;
    if (!isEvidenceRecord(record) || !isEvidenceEventRecord(event)) return null;
    return { record: /** @type {Record<string, any>} */ (record), event: /** @type {Record<string, any>} */ (event) };
  };
  /**
   * A reused submission key: same fingerprint, system, evidence and event type => the original event
   * with the record's CURRENT state; otherwise a conflict. Null when the key is unused.
   * @param {{ submissionKey: string, fingerprint: string, systemId: string, evidenceId: string | null, eventTypes: string[] }} q
   * @returns {null | { outcome: 'submission-conflict' } | { outcome: 'replayed', record: Record<string, any>, event: Record<string, any> }}
   */
  const replayEvidence = ({ submissionKey, fingerprint, systemId, evidenceId, eventTypes }) => {
    const prior = /** @type {Record<string, unknown> | undefined} */ (stmt.eveBySubmission.get(submissionKey));
    if (!prior) return null;
    if (prior.submission_fingerprint !== fingerprint || prior.system_id !== systemId || (evidenceId !== null && prior.evidence_id !== evidenceId) || !eventTypes.includes(String(prior.event_type))) return { outcome: 'submission-conflict' };
    const stored = readEvidenceAndEvent(String(prior.evidence_id), String(prior.event_id));
    if (!stored) throw new RegistryStoreError('WRITE_FAILED');
    return { outcome: 'replayed', ...stored };
  };
  /** @param {Array<Record<string, unknown>>} rows @returns {Map<string, { eventId: string, result: string, checkedAt: string }>} */
  const integrityMap = (rows) => new Map(rows.map((r) => [String(r.evidence_id), { eventId: String(r.event_id), result: String(r.integrity_result), checkedAt: String(r.recorded_at) }]));
  /** @param {string} systemId @param {string} evidenceId */
  const evidenceRow = (systemId, evidenceId) => {
    const row = /** @type {Record<string, unknown> | undefined} */ (stmt.evdById.get(evidenceId));
    return row && row.system_id === systemId ? row : null;
  };

  /**
   * QUICKWIN-15: the registry part of a governance review context, read with this store's own statements
   * and record checks. Must be called inside the caller's (read or IMMEDIATE) transaction so the system,
   * its mappings, evidence and latest integrity results come from one consistent snapshot. Null when the
   * system does not exist. Malformed rows are counted, never repaired.
   * @param {string} systemId
   */
  const readRegistryContext = (systemId) => {
    const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
    if (!sys) return null;
    const record = toRecord(sys);
    if (!isRegisteredSystemRecord(record) || !Number.isSafeInteger(sys.revision)) throw new RegistryStoreError('UNAVAILABLE');
    let unreadable = 0;
    const mappings = [];
    for (const r of stmt.mapsFor.all(systemId, CONTEXT_MAPPINGS_MAX)) { const m = toMapping(r); if (isControlMappingRecord(m) && m.systemId === systemId) mappings.push(/** @type {Record<string, any>} */ (m)); else unreadable++; }
    const evidence = [];
    for (const r of stmt.evdFor.all(systemId, CONTEXT_EVIDENCE_MAX)) { const e = toEvidence(r); if (isEvidenceRecord(e) && e.systemId === systemId) evidence.push(/** @type {Record<string, any>} */ (e)); else unreadable++; }
    // More rows than the context bound would make the snapshot partial: report them as unreadable.
    if (Number(/** @type {any} */ (stmt.evdCountFor.get(systemId)).n) > CONTEXT_EVIDENCE_MAX) unreadable++;
    return { record: /** @type {Record<string, any>} */ (record), revision: Number(sys.revision), mappings, evidence, integrity: integrityMap(/** @type {any[]} */ (stmt.eveLatestIntegrityFor.all(systemId))), unreadableRecords: unreadable };
  };
  const reviewOps = createGovernanceReviewOps({ getDb: () => db, isAvailable: () => available, rollback, readRegistryContext, StoreError: RegistryStoreError, maxIdAttempts: MAX_ID_ATTEMPTS });
  const driftOps = createDriftMonitoringOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError });
  const performanceOps = createPerformanceMonitoringOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError });
  const llmRagOps = createLlmRagGovernanceOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError });
  const agentRuntimeOps = createAgentRuntimeOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError });
  // QUICKWIN-21: `lineageFaults` exists only for store tests (simulated unreadable discovery sources); the server never sets it.
  const aiLineageOps = createAiLineageOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError, faults: lineageFaults });
  // QUICKWIN-22: `thirdPartyOptions` exists only for tests (injected clock / migration failure); the server never sets it.
  const thirdPartyRiskOps = createThirdPartyRiskOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError, options: thirdPartyOptions });
  // QUICKWIN-23: `regulatoryOptions` exists only for tests (injected clock / migration failure); the server never sets it.
  const regulatoryOps = createRegulatoryCrosswalkOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError, options: regulatoryOptions });
  // QUICKWIN-24: `incidentOptions` exists only for tests (injected clock / migration failure); the server never sets it.
  const incidentOps = createIncidentManagementOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError, options: incidentOptions });
  // QUICKWIN-25: `operatingModelOptions` exists only for tests (injected clock / ids / migration failure); the server never sets it.
  const operatingModelOps = createOperatingModelOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError, options: operatingModelOptions });
  // QUICKWIN-26: `continuousAssuranceOptions` exists only for tests (injected ids / source-read failures / migration failure); the server never sets it.
  const continuousAssuranceOps = createContinuousAssuranceOps({ getDb: () => db, isAvailable: () => available, rollback, StoreError: RegistryStoreError, options: continuousAssuranceOptions });
  const alertOps = createGovernanceAlertOps({ getDb: () => db, isAvailable: () => available, rollback, readRegistryContext, reviewStateForMonitoring: reviewOps.reviewStateForMonitoring,
    readDriftState: driftOps.driftStateForMonitoring, readPerformanceState: performanceOps.performanceStateForMonitoring,
    readLlmRagState: llmRagOps.llmRagStateForMonitoring, readAgentRuntimeState: agentRuntimeOps.agentRuntimeStateForMonitoring, readLineageState: aiLineageOps.lineageStateForMonitoring,
    readThirdPartyState: thirdPartyRiskOps.thirdPartyStateForMonitoring, readRegulatoryState: regulatoryOps.regulatoryStateForMonitoring,
    readIncidentState: incidentOps.incidentStateForMonitoring, readOperatingModelState: operatingModelOps.operatingModelStateForMonitoring, StoreError: RegistryStoreError });

  return {
    ...reviewOps,
    ...alertOps,
    ...driftOps,
    ...performanceOps,
    ...llmRagOps,
    ...agentRuntimeOps,
    ...aiLineageOps,
    ...thirdPartyRiskOps,
    ...regulatoryOps,
    ...incidentOps,
    ...operatingModelOps,
    ...continuousAssuranceOps,

    status() {
      if (!available) return { available: false, recordCount: 0 };
      try { return { available: true, recordCount: Number(/** @type {any} */ (stmt.count.get()).n) }; } catch { return { available: false, recordCount: 0 }; }
    },

    /**
     * Durably register one system.
     * @param {{ buildRecord: () => Record<string, any>, nameKey: string, submissionKey: string | null, fingerprint: string }} input
     *   buildRecord is called once per attempt so a colliding generated id is replaced.
     * @returns {{ outcome: 'created' | 'replayed', record: Record<string, any> } | { outcome: 'duplicate-name' | 'submission-conflict' | 'capacity' }}
     */
    register({ buildRecord, nameKey, submissionKey, fingerprint }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        const record = buildRecord();
        if (!isRegisteredSystemRecord(record)) throw new RegistryStoreError('INVALID_RECORD');
        try {
          db.exec('BEGIN IMMEDIATE');
        } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          if (submissionKey) {
            const prior = /** @type {Record<string, unknown> | undefined} */ (stmt.bySubmission.get(submissionKey));
            if (prior) {
              rollback();
              if (prior.submission_fingerprint !== fingerprint) return { outcome: 'submission-conflict' };
              const replay = toRecord(prior);
              if (!isRegisteredSystemRecord(replay)) throw new RegistryStoreError('WRITE_FAILED');
              return { outcome: 'replayed', record: replay };
            }
          }
          if (stmt.nameTaken.get(nameKey)) { rollback(); return { outcome: 'duplicate-name' }; }
          if (Number(/** @type {any} */ (stmt.count.get()).n) >= capacity) { rollback(); return { outcome: 'capacity' }; }
          stmt.insert.run(record.id, record.schemaVersion, record.name, nameKey, record.purpose, record.owner, record.systemType, record.domain, record.lifecycleStage, record.description, record.registeredAt, record.source, record.actorVerification, submissionKey, fingerprint);
          const row = stmt.byId.get(record.id);
          db.exec('COMMIT');
          const stored = row ? toRecord(row) : null;
          if (!isRegisteredSystemRecord(stored)) throw new RegistryStoreError('WRITE_FAILED');
          return { outcome: 'created', record: /** @type {Record<string, any>} */ (stored) };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (uniqueViolation(e, 'system_id')) continue; // generated id collided: try a fresh one
          if (uniqueViolation(e, 'name_key')) return { outcome: 'duplicate-name' };
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /** Newest-first, bounded by capacity. Malformed rows are skipped and counted. */
    list() {
      if (!available) throw new RegistryStoreError('UNAVAILABLE');
      let rows;
      try { rows = stmt.all.all(capacity); } catch { throw new RegistryStoreError('UNAVAILABLE'); }
      const records = [];
      let unreadable = 0;
      for (const row of rows) { const r = toRecord(row); if (isRegisteredSystemRecord(r)) records.push(r); else unreadable++; }
      return { records, unreadableRecords: unreadable };
    },

    /**
     * QUICKWIN-11: apply one ownership or lifecycle change and record it, atomically. Inside one
     * IMMEDIATE transaction: replay check (submission key), existence, optimistic revision check,
     * per-system history bound, the caller's decision against the *stored* current record, a
     * revision-guarded UPDATE of exactly one field, and the change-row INSERT. Any storage error
     * rolls everything back and throws; nothing is reported as saved.
     * @param {{
     *   systemId: string, changeType: 'OWNERSHIP' | 'LIFECYCLE', expectedRevision: number,
     *   submissionKey: string, fingerprint: string, historyCapacity: number,
     *   decide: (current: Record<string, any>) => { outcome: 'no-change' | 'invalid-transition' } | { previousValue: string, newValue: string },
     *   buildChange: (input: { previousValue: string, newValue: string, resultingRevision: number }) => Record<string, any>,
     * }} input
     * @returns {{ outcome: 'applied' | 'replayed', record: Record<string, any>, change: Record<string, any>, revision: number }
     *   | { outcome: 'not-found' | 'stale' | 'submission-conflict' | 'no-change' | 'invalid-transition' | 'capacity' }}
     */
    applyChange({ systemId, changeType, expectedRevision, submissionKey, fingerprint, historyCapacity, decide, buildChange }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      const current = () => {
        const row = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
        if (!row) return null;
        const record = toRecord(row);
        if (!isRegisteredSystemRecord(record) || !Number.isSafeInteger(row.revision)) throw new RegistryStoreError('WRITE_FAILED');
        return { record, revision: Number(row.revision) };
      };
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          const prior = /** @type {Record<string, unknown> | undefined} */ (stmt.changeBySubmission.get(submissionKey));
          if (prior) {
            if (prior.submission_fingerprint !== fingerprint) { rollback(); return { outcome: 'submission-conflict' }; }
            const change = toChange(prior);
            const now = current();
            rollback();
            if (!now || !isChangeRecord(change)) throw new RegistryStoreError('WRITE_FAILED');
            return { outcome: 'replayed', record: now.record, change, revision: now.revision };
          }
          const before = current();
          if (!before) { rollback(); return { outcome: 'not-found' }; }
          if (before.revision !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
          if (Number(/** @type {any} */ (stmt.changeCount.get(systemId)).n) >= historyCapacity) { rollback(); return { outcome: 'capacity' }; }
          const decision = decide(before.record);
          if ('outcome' in decision) { rollback(); return { outcome: decision.outcome }; }
          const resultingRevision = before.revision + 1;
          const change = buildChange({ previousValue: decision.previousValue, newValue: decision.newValue, resultingRevision });
          if (!isChangeRecord(change) || change.systemId !== systemId || change.changeType !== changeType) throw new RegistryStoreError('INVALID_RECORD');
          const update = changeType === 'OWNERSHIP' ? stmt.setOwner : stmt.setStage;
          const res = update.run(change.newValue, systemId, expectedRevision);
          if (Number(res.changes) !== 1) throw new RegistryStoreError('WRITE_FAILED');
          stmt.insertChange.run(change.changeId, systemId, changeType, change.previousValue, change.newValue, change.reason, change.changedAt, resultingRevision, change.actorVerification, submissionKey, fingerprint);
          const after = current();
          const storedRow = stmt.changeById.get(change.changeId);
          const stored = storedRow ? toChange(storedRow) : null;
          if (!after || after.revision !== resultingRevision || !isChangeRecord(stored)) throw new RegistryStoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'applied', record: after.record, change: /** @type {Record<string, any>} */ (stored), revision: after.revision };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (e instanceof Error && /UNIQUE constraint failed: registered_ai_system_changes\.change_id/i.test(e.message)) continue; // generated id collided
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /**
     * QUICKWIN-11: bounded, newest-first change history of one registered system, plus its current
     * revision. Malformed rows are skipped and counted, never repaired.
     * @param {{ systemId: string, limit: number }} q
     * @returns {{ found: false } | { found: true, record: Record<string, any>, revision: number, records: Record<string, any>[], total: number, unreadableRecords: number }}
     */
    listChanges({ systemId, limit }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          const row = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!row) return { found: false };
          const record = toRecord(row);
          if (!isRegisteredSystemRecord(record)) throw new RegistryStoreError('UNAVAILABLE');
          const rows = stmt.changesFor.all(systemId, limit);
          const total = Number(/** @type {any} */ (stmt.changeCount.get(systemId)).n);
          const records = [];
          let unreadable = 0;
          for (const r of rows) { const c = toChange(r); if (isChangeRecord(c) && c.systemId === systemId) records.push(c); else unreadable++; }
          return { found: true, record, revision: Number(row.revision), records, total, unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    /**
     * QUICKWIN-13: create one control mapping and its CREATED event atomically. Inside one IMMEDIATE
     * transaction: replay check (submission key), system existence, retired refusal, catalog
     * reference, duplicate (system, control) refusal, INSERT mapping, INSERT event, read-back
     * validation. Any storage error rolls everything back and throws; nothing is reported as saved.
     * @param {{ systemId: string, controlId: string, submissionKey: string, fingerprint: string, contextOk: boolean,
     *   build: () => { mapping: Record<string, any>, event: Record<string, any> } }} input
     *   build is called once per attempt so colliding generated ids are replaced.
     * @returns {{ outcome: 'created' | 'replayed', mapping: Record<string, any>, event: Record<string, any> }
     *   | { outcome: 'duplicate', mappingId: string } | { outcome: 'not-found' | 'retired' | 'unknown-control' | 'submission-conflict' | 'context-changed' }}
     */
    createMapping({ systemId, controlId, submissionKey, fingerprint, contextOk, build }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          const replay = replayMapping(systemId, submissionKey, fingerprint);
          if (replay) { rollback(); return replay; }
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) { rollback(); return { outcome: 'not-found' }; }
          if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
          if (!stmt.catalogHas.get(controlId)) { rollback(); return { outcome: 'unknown-control' }; }
          const existing = /** @type {Record<string, unknown> | undefined} */ (stmt.mapBySystemControl.get(systemId, controlId));
          if (existing) { rollback(); return { outcome: 'duplicate', mappingId: String(existing.mapping_id) }; }
          if (!contextOk) { rollback(); return { outcome: 'context-changed' }; }
          const { mapping: m, event: ev } = build();
          if (!isControlMappingRecord(m) || !isMappingEventRecord(ev) || m.systemId !== systemId || m.controlId !== controlId || ev.mappingId !== m.mappingId || ev.eventType !== 'CREATED') throw new RegistryStoreError('INVALID_RECORD');
          stmt.mapInsert.run(m.mappingId, systemId, controlId, m.catalogVersion, m.applicability, m.rationale, m.responsibleOwner, m.implementationStatus, m.implementationProvenance, ...ctxParams(m.assessmentContext), m.createdAt, m.updatedAt, m.actorVerification);
          stmt.evInsert.run(ev.eventId, m.mappingId, systemId, controlId, 'CREATED', JSON.stringify(ev.changes), null, ev.recordedAt, 1, ...ctxParams(ev.assessmentContext), ev.actorVerification, submissionKey, fingerprint);
          const stored = readMappingAndEvent(m.mappingId, ev.eventId);
          if (!stored) throw new RegistryStoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'created', ...stored };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (e instanceof Error && /UNIQUE constraint failed: governance_control_mapping(s\.mapping_id|_events\.event_id)/i.test(e.message)) continue; // generated id collided
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /**
     * QUICKWIN-13: update one control mapping and record an UPDATED event atomically. Inside one
     * IMMEDIATE transaction: replay check, system/mapping existence (the mapping must belong to the
     * system), retired refusal, optimistic revision check, per-mapping history bound, the caller's
     * decision against the STORED mapping, a revision-guarded UPDATE and the event INSERT.
     * @param {{ systemId: string, mappingId: string, expectedRevision: number, submissionKey: string, fingerprint: string, contextOk: boolean, historyCapacity: number,
     *   decide: (current: Record<string, any>) => ({ outcome: 'no-change' } | { outcome: 'invalid', fieldErrors: Record<string, string> } | { next: Record<string, any>, changes: Array<Record<string, any>> }),
     *   buildEvent: (input: { changes: Array<Record<string, any>>, resultingRevision: number, controlId: string, assessmentContext: any }) => Record<string, any> }} input
     * @returns {{ outcome: 'applied' | 'replayed', mapping: Record<string, any>, event: Record<string, any> }
     *   | { outcome: 'invalid', fieldErrors: Record<string, string> }
     *   | { outcome: 'not-found' | 'mapping-not-found' | 'retired' | 'stale' | 'submission-conflict' | 'no-change' | 'capacity' | 'context-changed' }}
     */
    updateMapping({ systemId, mappingId, expectedRevision, submissionKey, fingerprint, contextOk, historyCapacity, decide, buildEvent }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          const replay = replayMapping(systemId, submissionKey, fingerprint);
          if (replay) { rollback(); return replay; }
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) { rollback(); return { outcome: 'not-found' }; }
          const row = /** @type {Record<string, unknown> | undefined} */ (stmt.mapById.get(mappingId));
          if (!row || row.system_id !== systemId) { rollback(); return { outcome: 'mapping-not-found' }; }
          if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
          const current = toMapping(row);
          if (!isControlMappingRecord(current)) throw new RegistryStoreError('WRITE_FAILED');
          if (current.revision !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
          if (!contextOk) { rollback(); return { outcome: 'context-changed' }; }
          if (Number(/** @type {any} */ (stmt.evCount.get(mappingId)).n) >= historyCapacity) { rollback(); return { outcome: 'capacity' }; }
          const decision = decide(current);
          if ('outcome' in decision) { rollback(); return decision; }
          const resultingRevision = Number(current.revision) + 1;
          const ev = buildEvent({ changes: decision.changes, resultingRevision, controlId: String(current.controlId), assessmentContext: decision.next.assessmentContext });
          if (!isMappingEventRecord(ev) || ev.mappingId !== mappingId || ev.systemId !== systemId || ev.eventType !== 'UPDATED') throw new RegistryStoreError('INVALID_RECORD');
          const n = decision.next;
          const res = stmt.mapUpdate.run(n.applicability, n.rationale, n.responsibleOwner, n.implementationStatus, ...ctxParams(n.assessmentContext), ev.recordedAt, mappingId, systemId, expectedRevision);
          if (Number(res.changes) !== 1) throw new RegistryStoreError('WRITE_FAILED');
          stmt.evInsert.run(ev.eventId, mappingId, systemId, String(current.controlId), 'UPDATED', JSON.stringify(ev.changes), ev.reason, ev.recordedAt, resultingRevision, ...ctxParams(ev.assessmentContext), ev.actorVerification, submissionKey, fingerprint);
          const stored = readMappingAndEvent(mappingId, ev.eventId);
          if (!stored || stored.mapping.revision !== resultingRevision) throw new RegistryStoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'applied', ...stored };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (e instanceof Error && /UNIQUE constraint failed: governance_control_mapping_events\.event_id/i.test(e.message)) continue;
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /**
     * QUICKWIN-13: the mappings of one registered system (oldest first, bounded), plus the system
     * record. Malformed rows are skipped and counted, never repaired.
     * @param {{ systemId: string, limit: number }} q
     * @returns {{ found: false } | { found: true, record: Record<string, any>, records: Record<string, any>[], unreadableRecords: number }}
     */
    listMappings({ systemId, limit }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) return { found: false };
          const record = toRecord(sys);
          if (!isRegisteredSystemRecord(record)) throw new RegistryStoreError('UNAVAILABLE');
          const records = [];
          let unreadable = 0;
          for (const r of stmt.mapsFor.all(systemId, limit)) { const m = toMapping(r); if (isControlMappingRecord(m) && m.systemId === systemId) records.push(m); else unreadable++; }
          return { found: true, record, records, unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    /**
     * QUICKWIN-13: one mapping of a system with its bounded, newest-first change events.
     * @param {{ systemId: string, mappingId: string, limit: number }} q
     * @returns {{ found: false, missing: 'system' | 'mapping' } | { found: true, record: Record<string, any>, mapping: Record<string, any>, events: Record<string, any>[], total: number, unreadableRecords: number }}
     */
    mappingHistory({ systemId, mappingId, limit }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) return { found: false, missing: 'system' };
          const record = toRecord(sys);
          const row = /** @type {Record<string, unknown> | undefined} */ (stmt.mapById.get(mappingId));
          if (!row || row.system_id !== systemId) return { found: false, missing: 'mapping' };
          const mapping = toMapping(row);
          if (!isRegisteredSystemRecord(record) || !isControlMappingRecord(mapping)) throw new RegistryStoreError('UNAVAILABLE');
          const events = [];
          let unreadable = 0;
          for (const r of stmt.evFor.all(mappingId, limit)) { const ev = toMappingEvent(r); if (isMappingEventRecord(ev) && ev.mappingId === mappingId && ev.systemId === systemId) events.push(ev); else unreadable++; }
          return { found: true, record, mapping, events, total: Number(/** @type {any} */ (stmt.evCount.get(mappingId)).n), unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    /**
     * QUICKWIN-13: all readable mappings (bounded), for the per-system mapping summary.
     * @param {number} limit
     * @returns {{ records: Record<string, any>[], unreadableRecords: number }}
     */
    allMappings(limit) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      let rows;
      try { rows = stmt.mapsAll.all(limit); } catch { throw new RegistryStoreError('UNAVAILABLE'); }
      const records = [];
      let unreadable = 0;
      for (const r of rows) { const m = toMapping(r); if (isControlMappingRecord(m)) records.push(m); else unreadable++; }
      return { records, unreadableRecords: unreadable };
    },

    /**
     * QUICKWIN-14: store one evidence artifact, its metadata and its SUBMITTED event atomically. Inside
     * one IMMEDIATE transaction: replay check (submission key), system existence, retired refusal, the
     * optional control mapping must belong to THIS system (its control id and current revision are
     * snapshotted from the stored row), per-system and total-storage bounds, then three INSERTs and a
     * read-back (including the stored artifact length). Any storage error rolls everything back.
     * @param {{ systemId: string, controlMappingId: string | null, submissionKey: string, fingerprint: string, content: Uint8Array,
     *   perSystemMax: number, storageMaxBytes: number,
     *   build: (x: { controlMapping: { mappingId: string, controlId: string, mappingRevision: number } | null }) => { record: Record<string, any>, event: Record<string, any> } }} input
     * @returns {{ outcome: 'created' | 'replayed', record: Record<string, any>, event: Record<string, any> }
     *   | { outcome: 'not-found' | 'retired' | 'invalid-mapping' | 'capacity' | 'submission-conflict' }}
     */
    createEvidence({ systemId, controlMappingId, submissionKey, fingerprint, content, perSystemMax, storageMaxBytes, build }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          const replay = replayEvidence({ submissionKey, fingerprint, systemId, evidenceId: null, eventTypes: ['SUBMITTED'] });
          if (replay) { rollback(); return replay; }
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) { rollback(); return { outcome: 'not-found' }; }
          if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
          let link = null;
          if (controlMappingId !== null) {
            const m = /** @type {Record<string, unknown> | undefined} */ (stmt.mapById.get(controlMappingId));
            if (!m || m.system_id !== systemId) { rollback(); return { outcome: 'invalid-mapping' }; }
            link = { mappingId: String(m.mapping_id), controlId: String(m.control_id), mappingRevision: Number(m.revision) };
          }
          if (Number(/** @type {any} */ (stmt.evdCountFor.get(systemId)).n) >= perSystemMax) { rollback(); return { outcome: 'capacity' }; }
          if (Number(/** @type {any} */ (stmt.evdTotalBytes.get()).n) + content.length > storageMaxBytes) { rollback(); return { outcome: 'capacity' }; }
          const { record: r, event: ev } = build({ controlMapping: link });
          if (!isEvidenceRecord(r) || !isEvidenceEventRecord(ev) || r.systemId !== systemId || r.status !== 'SUBMITTED' || r.revision !== 1 || r.sizeBytes !== content.length
            || JSON.stringify(r.controlMapping) !== JSON.stringify(link) || ev.evidenceId !== r.evidenceId || ev.systemId !== systemId || ev.eventType !== 'SUBMITTED') throw new RegistryStoreError('INVALID_RECORD');
          const ctx = ctxParams(r.assessmentContext);
          stmt.evdInsert.run(r.evidenceId, systemId, r.title, r.description, r.category, r.fileName, r.mediaType, r.sizeBytes, r.sha256,
            link?.mappingId ?? null, link?.controlId ?? null, link?.mappingRevision ?? null, ...ctx, r.submittedAt, r.source, r.actorVerification);
          stmt.evdArtifactInsert.run(r.evidenceId, content);
          stmt.eveInsert.run(ev.eventId, r.evidenceId, systemId, 'SUBMITTED', null, 'SUBMITTED', null, null, null, null, ev.recordedAt, 1, ev.actorVerification, submissionKey, fingerprint);
          const stored = readEvidenceAndEvent(r.evidenceId, ev.eventId);
          const len = /** @type {any} */ (stmt.evdArtifactLength.get(r.evidenceId));
          if (!stored || !len || Number(len.n) !== content.length) throw new RegistryStoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'created', ...stored };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (e instanceof Error && /UNIQUE constraint failed: evidence_(records\.evidence_id|events\.event_id|artifacts\.evidence_id)/i.test(e.message)) continue; // generated id collided
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /**
     * QUICKWIN-14: one administrative lifecycle change (Submitted → Withdrawn | Superseded) and its
     * history event, atomically. Revision-guarded UPDATE of the status columns only: the artifact
     * bytes, digest and submitted metadata are never modified, and nothing is deleted.
     * @param {{ systemId: string, evidenceId: string, status: 'WITHDRAWN' | 'SUPERSEDED', supersededBy: string | null, expectedRevision: number,
     *   submissionKey: string, fingerprint: string, historyCapacity: number,
     *   buildEvent: (x: { resultingRevision: number }) => Record<string, any> }} input
     * @returns {{ outcome: 'applied' | 'replayed', record: Record<string, any>, event: Record<string, any> }
     *   | { outcome: 'not-found' | 'evidence-not-found' | 'retired' | 'stale' | 'invalid-transition' | 'invalid-reference' | 'capacity' | 'submission-conflict' }}
     */
    updateEvidenceStatus({ systemId, evidenceId, status, supersededBy, expectedRevision, submissionKey, fingerprint, historyCapacity, buildEvent }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          const replay = replayEvidence({ submissionKey, fingerprint, systemId, evidenceId, eventTypes: ['WITHDRAWN', 'SUPERSEDED'] });
          if (replay) { rollback(); return replay; }
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) { rollback(); return { outcome: 'not-found' }; }
          const row = evidenceRow(systemId, evidenceId);
          if (!row) { rollback(); return { outcome: 'evidence-not-found' }; }
          if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
          const current = toEvidence(row);
          if (!isEvidenceRecord(current)) throw new RegistryStoreError('WRITE_FAILED');
          if (current.revision !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
          if (current.status !== 'SUBMITTED') { rollback(); return { outcome: 'invalid-transition' }; }
          if (status === 'SUPERSEDED') {
            const target = supersededBy === null || supersededBy === evidenceId ? null : evidenceRow(systemId, supersededBy);
            if (!target || target.status !== 'SUBMITTED') { rollback(); return { outcome: 'invalid-reference' }; }
          }
          if (Number(/** @type {any} */ (stmt.eveCount.get(evidenceId)).n) >= historyCapacity) { rollback(); return { outcome: 'capacity' }; }
          const resultingRevision = Number(current.revision) + 1;
          const ev = buildEvent({ resultingRevision });
          if (!isEvidenceEventRecord(ev) || ev.evidenceId !== evidenceId || ev.systemId !== systemId || ev.eventType !== status || ev.supersededByEvidenceId !== (status === 'SUPERSEDED' ? supersededBy : null)) throw new RegistryStoreError('INVALID_RECORD');
          const res = stmt.evdSetStatus.run(status, ev.reason, ev.recordedAt, ev.supersededByEvidenceId, evidenceId, systemId, expectedRevision);
          if (Number(res.changes) !== 1) throw new RegistryStoreError('WRITE_FAILED');
          stmt.eveInsert.run(ev.eventId, evidenceId, systemId, status, 'SUBMITTED', status, ev.reason, ev.supersededByEvidenceId, null, null, ev.recordedAt, resultingRevision, ev.actorVerification, submissionKey, fingerprint);
          const stored = readEvidenceAndEvent(evidenceId, ev.eventId);
          if (!stored || stored.record.revision !== resultingRevision || stored.record.status !== status) throw new RegistryStoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'applied', ...stored };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (e instanceof Error && /UNIQUE constraint failed: evidence_events\.event_id/i.test(e.message)) continue;
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /**
     * QUICKWIN-14: re-read the stored artifact, compare it with the recorded digest (caller's
     * `evaluate`) and append an INTEGRITY_CHECKED event, atomically. Does not change the record or its
     * revision. Allowed for retired systems too (it observes; it changes no evidence).
     * @param {{ systemId: string, evidenceId: string, submissionKey: string, fingerprint: string, historyCapacity: number,
     *   evaluate: (record: Record<string, any>, content: Buffer | null) => { result: string, computedSha256: string | null, actualSizeBytes: number | null },
     *   buildEvent: (x: { result: string, computedSha256: string | null, resultingRevision: number }) => Record<string, any> }} input
     * @returns {{ outcome: 'recorded', record: Record<string, any>, event: Record<string, any>, actualSizeBytes: number | null }
     *   | { outcome: 'replayed', record: Record<string, any>, event: Record<string, any> }
     *   | { outcome: 'not-found' | 'evidence-not-found' | 'capacity' | 'submission-conflict' }}
     */
    recordIntegrityCheck({ systemId, evidenceId, submissionKey, fingerprint, historyCapacity, evaluate, buildEvent }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new RegistryStoreError('WRITE_FAILED'); }
        try {
          const replay = replayEvidence({ submissionKey, fingerprint, systemId, evidenceId, eventTypes: ['INTEGRITY_CHECKED'] });
          if (replay) { rollback(); return replay; }
          if (!stmt.systemForChange.get(systemId)) { rollback(); return { outcome: 'not-found' }; }
          const row = evidenceRow(systemId, evidenceId);
          if (!row) { rollback(); return { outcome: 'evidence-not-found' }; }
          const current = toEvidence(row);
          if (!isEvidenceRecord(current)) throw new RegistryStoreError('WRITE_FAILED');
          if (Number(/** @type {any} */ (stmt.eveCount.get(evidenceId)).n) >= historyCapacity) { rollback(); return { outcome: 'capacity' }; }
          const a = /** @type {Record<string, unknown> | undefined} */ (stmt.evdArtifact.get(evidenceId));
          const check = evaluate(current, a ? asBytes(a.content) : null);
          const ev = buildEvent({ result: check.result, computedSha256: check.computedSha256, resultingRevision: Number(current.revision) });
          if (!isEvidenceEventRecord(ev) || ev.evidenceId !== evidenceId || ev.systemId !== systemId || ev.eventType !== 'INTEGRITY_CHECKED') throw new RegistryStoreError('INVALID_RECORD');
          stmt.eveInsert.run(ev.eventId, evidenceId, systemId, 'INTEGRITY_CHECKED', null, null, null, null, ev.integrityResult, ev.computedSha256, ev.recordedAt, ev.resultingRevision, ev.actorVerification, submissionKey, fingerprint);
          const stored = readEvidenceAndEvent(evidenceId, ev.eventId);
          if (!stored) throw new RegistryStoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'recorded', ...stored, actualSizeBytes: check.actualSizeBytes };
        } catch (e) {
          rollback();
          if (e instanceof RegistryStoreError) throw e;
          if (e instanceof Error && /UNIQUE constraint failed: evidence_events\.event_id/i.test(e.message)) continue;
          throw new RegistryStoreError('WRITE_FAILED');
        }
      }
      throw new RegistryStoreError('WRITE_FAILED');
    },

    /**
     * QUICKWIN-14: one evidence record with its stored artifact bytes (null when the artifact row is
     * missing). Read-only.
     * @param {{ systemId: string, evidenceId: string }} q
     * @returns {{ found: false, missing: 'system' | 'evidence' } | { found: true, record: Record<string, any>, content: Buffer | null }}
     */
    readEvidenceArtifact({ systemId, evidenceId }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          if (!stmt.systemForChange.get(systemId)) return { found: false, missing: 'system' };
          const row = evidenceRow(systemId, evidenceId);
          if (!row) return { found: false, missing: 'evidence' };
          const record = toEvidence(row);
          if (!isEvidenceRecord(record)) throw new RegistryStoreError('UNAVAILABLE');
          const a = /** @type {Record<string, unknown> | undefined} */ (stmt.evdArtifact.get(evidenceId));
          return { found: true, record: /** @type {Record<string, any>} */ (record), content: a ? asBytes(a.content) : null };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    /**
     * QUICKWIN-14: the evidence records of one registered system (newest first, bounded; never the
     * bytes), the system record and the latest recorded integrity check of each record.
     * @param {{ systemId: string, limit: number }} q
     * @returns {{ found: false } | { found: true, record: Record<string, any>, records: Record<string, any>[], total: number,
     *   integrity: Map<string, { eventId: string, result: string, checkedAt: string }>, unreadableRecords: number }}
     */
    listEvidence({ systemId, limit }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) return { found: false };
          const record = toRecord(sys);
          if (!isRegisteredSystemRecord(record)) throw new RegistryStoreError('UNAVAILABLE');
          const records = [];
          let unreadable = 0;
          for (const r of stmt.evdFor.all(systemId, limit)) { const e = toEvidence(r); if (isEvidenceRecord(e) && e.systemId === systemId) records.push(e); else unreadable++; }
          const total = Number(/** @type {any} */ (stmt.evdCountFor.get(systemId)).n);
          return { found: true, record, records, total, integrity: integrityMap(/** @type {any[]} */ (stmt.eveLatestIntegrityFor.all(systemId))), unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    /**
     * QUICKWIN-14: one evidence record with its bounded newest-first history and latest integrity check.
     * @param {{ systemId: string, evidenceId: string, limit: number }} q
     * @returns {{ found: false, missing: 'system' | 'evidence' } | { found: true, record: Record<string, any>, evidence: Record<string, any>, events: Record<string, any>[], total: number,
     *   latestIntegrity: { eventId: string, result: string, checkedAt: string } | null, unreadableRecords: number }}
     */
    evidenceHistory({ systemId, evidenceId, limit }) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          const sys = /** @type {Record<string, unknown> | undefined} */ (stmt.systemForChange.get(systemId));
          if (!sys) return { found: false, missing: 'system' };
          const record = toRecord(sys);
          const row = evidenceRow(systemId, evidenceId);
          if (!row) return { found: false, missing: 'evidence' };
          const evidence = toEvidence(row);
          if (!isRegisteredSystemRecord(record) || !isEvidenceRecord(evidence)) throw new RegistryStoreError('UNAVAILABLE');
          const events = [];
          let unreadable = 0;
          for (const r of stmt.eveFor.all(evidenceId, limit)) { const ev = toEvidenceEvent(r); if (isEvidenceEventRecord(ev) && ev.evidenceId === evidenceId && ev.systemId === systemId) events.push(ev); else unreadable++; }
          const latest = integrityMap(/** @type {any[]} */ (stmt.eveLatestIntegrityFor.all(systemId))).get(evidenceId) ?? null;
          return { found: true, record, evidence, events, total: Number(/** @type {any} */ (stmt.eveCount.get(evidenceId)).n), latestIntegrity: latest, unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    /**
     * QUICKWIN-14: all readable evidence records (bounded, never the bytes) with their latest
     * integrity check, for the per-system evidence summary.
     * @param {number} limit
     * @returns {{ records: Record<string, any>[], integrity: Map<string, { eventId: string, result: string, checkedAt: string }>, unreadableRecords: number }}
     */
    allEvidence(limit) {
      if (!available || !db) throw new RegistryStoreError('UNAVAILABLE');
      try {
        db.exec('BEGIN');
        try {
          const records = [];
          let unreadable = 0;
          for (const r of stmt.evdAll.all(limit)) { const e = toEvidence(r); if (isEvidenceRecord(e)) records.push(e); else unreadable++; }
          return { records, integrity: integrityMap(/** @type {any[]} */ (stmt.eveLatestIntegrityAll.all())), unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new RegistryStoreError('UNAVAILABLE'); }
    },

    close() {
      if (db) { try { db.close(); } catch { /* already closed */ } db = null; }
      available = false;
    },
  };
}
