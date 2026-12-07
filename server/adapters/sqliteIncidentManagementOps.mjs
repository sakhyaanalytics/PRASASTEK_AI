/**
 * QUICKWIN-24 — AI incident management persistence inside the AI system REGISTRY SQLite database.
 *
 * Additive tables only (prefix inc_); no existing table is altered or written. QW13–QW23 records (alerts, evidence,
 * control mappings, reviews, evaluations, runs, lineage, AI-BOM, supplier and regulatory records) are READ through
 * fixed SELECT statements only — linking never changes them.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), the primary
 *     system (exists, not retired), the incident (exists, primary path, not closed unless reopening), the expected
 *     revision and every referenced record; any failure rolls everything back;
 *   - incident revisions, action revisions, source links, affected-system links, reporting reviews, post-incident
 *     review revisions, timeline events and submission keys are never updated or deleted (triggers refuse it —
 *     defence in depth, not tamper-proofing); pointers move forward one revision at a time;
 *   - a source that cannot be read (or is truncated) is reported unavailable — never interpreted as empty.
 * Nothing here confirms an incident, infers severity or causality, executes an action or notifies anyone.
 */
import { randomUUID } from 'node:crypto';
import {
  CATEGORIES, DETECTION_SOURCES, CLASSIFICATIONS, RATIONALE_CLASSIFICATIONS, SEVERITIES, STATUSES, INVESTIGATION_STATUSES, REVISION_EVENTS, CLOSURE_DISPOSITIONS, EVIDENCE_BASIS_STATES,
  LINK_RELATIONSHIPS, SOURCE_TYPE_IDS, ACTION_TYPES, ACTION_STATUSES, OPEN_ACTION_STATUSES, TERMINAL_ACTION_STATUSES, REPORTING_DISPOSITIONS, NOTIFICATION_STATUSES, ROOT_CAUSE_STATES, OPERATOR_ROLES,
  INC_LIMITS as L, TRIAGE_FIELDS, validateTriageState, validateActionState, ACTION_FIELDS, generateId, normalizeKey,
} from '../contracts/incidentManagementContract.mjs';
import { correlationKey } from '../contracts/governanceAlertContract.mjs';
import { canonicalJson } from '../domain/aiLineage.mjs';
import { evidenceLinkState } from '../domain/thirdPartyRisk.mjs';
import { transitionKind, allowedTransitions, transitionPrerequisites, closurePrerequisites, unresolvedItems, reportingConcluded, overviewCounts, incidentMonitoringResults } from '../domain/incidentManagement.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const ACTOR = `recorded_by TEXT CHECK (recorded_by IS NULL),
  actor_verification TEXT NOT NULL CHECK (actor_verification = 'unverified')`;
const RETAINED = 'Incident records are retained unchanged';
const ID = (/** @type {string} */ col, /** @type {string} */ prefix) => `${col} GLOB '${prefix}-[0-9A-F]*' AND length(${col}) = 20`;
const DATE = (/** @type {string} */ col) => `(${col} IS NULL OR (length(${col}) = 10 AND ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'))`;
export const TIMELINE_EVENTS = Object.freeze(['INCIDENT_REGISTERED', 'TRIAGE_REVISED', 'AFFECTED_SYSTEM_LINKED', 'STATUS_CHANGED', 'RETRIAGED', 'CLOSED', 'REOPENED', 'SOURCE_LINKED', 'ACTION_RECORDED',
  'ACTION_REVISED', 'REPORTING_REVIEW_RECORDED', 'POST_INCIDENT_REVIEW_RECORDED']);
const IMMUTABLE_TABLES = ['inc_incident_revisions', 'inc_affected_systems', 'inc_source_links', 'inc_action_revisions', 'inc_action_evidence', 'inc_reporting_reviews', 'inc_post_reviews', 'inc_events', 'inc_submissions'];

export const INCIDENT_MANAGEMENT_TABLES = Object.freeze(['inc_incidents', 'inc_incident_revisions', 'inc_affected_systems', 'inc_source_links', 'inc_actions', 'inc_action_revisions', 'inc_action_evidence',
  'inc_reporting_reviews', 'inc_post_reviews', 'inc_events', 'inc_submissions']);

export const INCIDENT_MANAGEMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS inc_incidents (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id          TEXT    NOT NULL UNIQUE CHECK (${ID('incident_id', 'INC')}),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  normalized_title     TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  status               TEXT    NOT NULL CHECK (status IN (${list(STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS inc_incident_revisions (
  incident_id          TEXT    NOT NULL REFERENCES inc_incidents(incident_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(REVISION_EVENTS)})),
  previous_status      TEXT    CHECK (previous_status IS NULL OR previous_status IN (${list(STATUSES)})),
  status               TEXT    NOT NULL CHECK (status IN (${list(STATUSES)})),
  title                TEXT    NOT NULL,
  description          TEXT    NOT NULL,
  category             TEXT    NOT NULL CHECK (category IN (${list(CATEGORIES)})),
  detection_source     TEXT    NOT NULL CHECK (detection_source IN (${list(DETECTION_SOURCES)})),
  occurred_at          TEXT,
  discovered_at        TEXT,
  reporter_name        TEXT    NOT NULL,
  reporter_verification TEXT   NOT NULL CHECK (reporter_verification = 'unverified'),
  reported_severity    TEXT    NOT NULL CHECK (reported_severity IN (${list(SEVERITIES)})),
  classification       TEXT    NOT NULL CHECK (classification IN (${list(CLASSIFICATIONS)})),
  classification_rationale TEXT,
  severity             TEXT    NOT NULL CHECK (severity IN (${list(SEVERITIES)})),
  severity_rationale   TEXT,
  severity_basis       TEXT    NOT NULL,
  impact_description   TEXT,
  business_impact      TEXT,
  assigned_owner       TEXT,
  investigation_status TEXT    NOT NULL CHECK (investigation_status IN (${list(INVESTIGATION_STATUSES)})),
  triage_due_on        TEXT    CHECK (${DATE('triage_due_on')}),
  regulatory_review_required INTEGER NOT NULL CHECK (regulatory_review_required IN (0, 1)),
  reason               TEXT,
  supporting_references TEXT,
  declared_actor       TEXT    NOT NULL,
  closure_rationale    TEXT,
  closure_disposition  TEXT    CHECK (closure_disposition IS NULL OR closure_disposition IN (${list(CLOSURE_DISPOSITIONS)})),
  evidence_basis_state TEXT    CHECK (evidence_basis_state IS NULL OR evidence_basis_state IN (${list(EVIDENCE_BASIS_STATES)})),
  evidence_exception   TEXT,
  action_dispositions  TEXT,
  unresolved_at_closure TEXT,
  post_review_revision_at_closure INTEGER,
  evidence_verification TEXT   NOT NULL CHECK (evidence_verification = 'NOT_VERIFIED'),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  PRIMARY KEY (incident_id, revision),
  CHECK (classification NOT IN (${list(RATIONALE_CLASSIFICATIONS)}) OR classification_rationale IS NOT NULL),
  CHECK (severity = 'UNDETERMINED' OR severity_rationale IS NOT NULL),
  CHECK ((status = 'CLOSED') = (event_type = 'CLOSED')),
  CHECK (event_type <> 'CLOSED' OR (closure_rationale IS NOT NULL AND closure_disposition IS NOT NULL AND evidence_basis_state IS NOT NULL AND unresolved_at_closure IS NOT NULL)),
  CHECK (event_type = 'CLOSED' OR (closure_rationale IS NULL AND closure_disposition IS NULL AND evidence_basis_state IS NULL)),
  CHECK (evidence_basis_state IS NOT 'EXCEPTION_DOCUMENTED' OR evidence_exception IS NOT NULL),
  CHECK (event_type = 'REGISTERED' OR reason IS NOT NULL)
) STRICT;
CREATE TABLE IF NOT EXISTS inc_affected_systems (
  incident_id          TEXT    NOT NULL REFERENCES inc_incidents(incident_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  added_revision       INTEGER NOT NULL CHECK (added_revision >= 1),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  PRIMARY KEY (incident_id, system_id)
) STRICT;
CREATE TABLE IF NOT EXISTS inc_source_links (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id              TEXT    NOT NULL UNIQUE CHECK (${ID('link_id', 'INL')}),
  incident_id          TEXT    NOT NULL REFERENCES inc_incidents(incident_id),
  source_type          TEXT    NOT NULL CHECK (source_type IN (${list(SOURCE_TYPE_IDS)})),
  source_id            TEXT    NOT NULL,
  source_system_id     TEXT    REFERENCES registered_ai_systems(system_id),
  relationship         TEXT    NOT NULL CHECK (relationship IN (${list(LINK_RELATIONSHIPS)})),
  link_reason          TEXT    NOT NULL,
  evidence_basis       TEXT,
  limitations          TEXT,
  declared_actor       TEXT    NOT NULL,
  source_label_at_link TEXT    NOT NULL,
  source_revision_at_link TEXT NOT NULL,
  source_state_at_link TEXT,
  incident_revision_at_link INTEGER NOT NULL CHECK (incident_revision_at_link >= 1),
  causality_inference  TEXT    NOT NULL CHECK (causality_inference = 'NOT_PERFORMED'),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (incident_id, source_type, source_id, relationship),
  CHECK (relationship <> 'RECORDED_CAUSAL_FINDING' OR (evidence_basis IS NOT NULL AND limitations IS NOT NULL)),
  CHECK ((source_type = 'REGULATORY_REQUIREMENT') = (source_system_id IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS inc_actions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  action_id            TEXT    NOT NULL UNIQUE CHECK (${ID('action_id', 'INA')}),
  incident_id          TEXT    NOT NULL REFERENCES inc_incidents(incident_id),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  status               TEXT    NOT NULL CHECK (status IN (${list(ACTION_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS inc_action_revisions (
  action_id            TEXT    NOT NULL REFERENCES inc_actions(action_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  event_type           TEXT    NOT NULL CHECK (event_type IN ('RECORDED', 'REVISED')),
  action_type          TEXT    NOT NULL CHECK (action_type IN (${list(ACTION_TYPES)})),
  description          TEXT    NOT NULL,
  owner                TEXT    NOT NULL,
  target_date          TEXT    CHECK (${DATE('target_date')}),
  status               TEXT    NOT NULL CHECK (status IN (${list(ACTION_STATUSES)})),
  status_reason        TEXT,
  declared_completed_on TEXT   CHECK (${DATE('declared_completed_on')}),
  completion_rationale TEXT,
  completion_verification TEXT NOT NULL CHECK (completion_verification = 'NOT_VALIDATED'),
  execution            TEXT    NOT NULL CHECK (execution = 'NONE'),
  change_reason        TEXT,
  declared_actor       TEXT    NOT NULL,
  incident_revision_at_record INTEGER NOT NULL CHECK (incident_revision_at_record >= 1),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  PRIMARY KEY (action_id, revision),
  CHECK (status <> 'COMPLETED_RECORDED' OR (declared_completed_on IS NOT NULL AND completion_rationale IS NOT NULL)),
  CHECK (status NOT IN ('BLOCKED', 'CANCELLED_WITH_REASON') OR status_reason IS NOT NULL),
  CHECK (event_type = 'RECORDED' OR change_reason IS NOT NULL)
) STRICT;
CREATE TABLE IF NOT EXISTS inc_action_evidence (
  action_id            TEXT    NOT NULL,
  revision             INTEGER NOT NULL,
  evidence_id          TEXT    NOT NULL REFERENCES evidence_records(evidence_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  evidence_status_at_record TEXT NOT NULL CHECK (evidence_status_at_record = 'SUBMITTED'),
  evidence_sha256_at_record TEXT NOT NULL CHECK (length(evidence_sha256_at_record) = 64),
  link_reason          TEXT    NOT NULL,
  PRIMARY KEY (action_id, revision, evidence_id),
  FOREIGN KEY (action_id, revision) REFERENCES inc_action_revisions(action_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS inc_reporting_reviews (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id            TEXT    NOT NULL UNIQUE CHECK (${ID('review_id', 'IRR')}),
  incident_id          TEXT    NOT NULL REFERENCES inc_incidents(incident_id),
  requirement_id       TEXT    REFERENCES rcw_requirements(requirement_id),
  edition_id           TEXT    REFERENCES rcw_editions(edition_id),
  requirement_revision INTEGER,
  requirement_label_at_review TEXT,
  jurisdiction         TEXT,
  operator_role        TEXT    NOT NULL CHECK (operator_role IN (${list(OPERATOR_ROLES)})),
  possible_relevance   TEXT,
  disposition          TEXT    NOT NULL CHECK (disposition IN (${list(REPORTING_DISPOSITIONS)})),
  rationale            TEXT,
  declared_reviewer    TEXT,
  reviewer_verification TEXT   NOT NULL CHECK (reviewer_verification = 'unverified'),
  review_date          TEXT    CHECK (${DATE('review_date')}),
  limitations          TEXT,
  external_notification_status TEXT NOT NULL CHECK (external_notification_status IN (${list(NOTIFICATION_STATUSES)})),
  legal_determination  TEXT    NOT NULL CHECK (legal_determination = 'NOT_PERFORMED'),
  deadline_calculation TEXT    NOT NULL CHECK (deadline_calculation = 'NOT_PERFORMED'),
  incident_revision_at_review INTEGER NOT NULL CHECK (incident_revision_at_review >= 1),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  CHECK ((requirement_id IS NULL) = (edition_id IS NULL) AND (requirement_id IS NULL) = (requirement_revision IS NULL)),
  CHECK (disposition NOT IN ('NOT_RELEVANT_RECORDED', 'REVIEW_COMPLETED_RECORDED') OR (rationale IS NOT NULL AND declared_reviewer IS NOT NULL AND review_date IS NOT NULL AND limitations IS NOT NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS inc_post_reviews (
  incident_id          TEXT    NOT NULL REFERENCES inc_incidents(incident_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  summary              TEXT    NOT NULL,
  root_cause_state     TEXT    NOT NULL CHECK (root_cause_state IN (${list(ROOT_CAUSE_STATES)})),
  root_cause           TEXT,
  evidence_basis       TEXT,
  contributing_factors TEXT,
  impact_assessment    TEXT,
  response_effectiveness TEXT,
  corrective_action_findings TEXT,
  lessons_learned      TEXT,
  remaining_uncertainties TEXT,
  follow_up_recommendations TEXT,
  declared_review_owner TEXT   NOT NULL,
  change_reason        TEXT,
  incident_revision_at_review INTEGER NOT NULL CHECK (incident_revision_at_review >= 1),
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  PRIMARY KEY (incident_id, revision),
  CHECK (root_cause_state = 'NOT_DETERMINED' OR root_cause IS NOT NULL),
  CHECK (root_cause_state <> 'CONCLUSION_RECORDED' OR (evidence_basis IS NOT NULL AND remaining_uncertainties IS NOT NULL)),
  CHECK (revision = 1 OR change_reason IS NOT NULL)
) STRICT;
CREATE TABLE IF NOT EXISTS inc_events (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id          TEXT    NOT NULL REFERENCES inc_incidents(incident_id),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(TIMELINE_EVENTS)})),
  subject_id           TEXT    NOT NULL,
  subject_revision     INTEGER,
  incident_revision    INTEGER NOT NULL CHECK (incident_revision >= 1),
  status_after         TEXT    NOT NULL CHECK (status_after IN (${list(STATUSES)})),
  summary              TEXT    NOT NULL,
  declared_actor       TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR}
) STRICT;
CREATE TABLE IF NOT EXISTS inc_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL,
  scope                TEXT    NOT NULL,
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS inc_incidents_by_system ON inc_incidents (system_id, seq);
CREATE INDEX IF NOT EXISTS inc_affected_by_system ON inc_affected_systems (system_id);
CREATE INDEX IF NOT EXISTS inc_links_by_incident ON inc_source_links (incident_id, seq);
CREATE INDEX IF NOT EXISTS inc_actions_by_incident ON inc_actions (incident_id, seq);
CREATE INDEX IF NOT EXISTS inc_reviews_by_incident ON inc_reporting_reviews (incident_id, seq);
CREATE INDEX IF NOT EXISTS inc_events_by_incident ON inc_events (incident_id, seq);
CREATE TRIGGER IF NOT EXISTS inc_incidents_identity BEFORE UPDATE ON inc_incidents
  WHEN NEW.incident_id <> OLD.incident_id OR NEW.system_id <> OLD.system_id OR NEW.current_revision <> OLD.current_revision + 1 OR NEW.created_at <> OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'an incident keeps its identity and primary system and moves forward one revision at a time'); END;
CREATE TRIGGER IF NOT EXISTS inc_actions_identity BEFORE UPDATE ON inc_actions
  WHEN NEW.action_id <> OLD.action_id OR NEW.incident_id <> OLD.incident_id OR NEW.current_revision <> OLD.current_revision + 1 OR NEW.created_at <> OLD.created_at
    OR OLD.status IN (${list(TERMINAL_ACTION_STATUSES)})
  BEGIN SELECT RAISE(ABORT, 'a response action keeps its identity, moves forward one revision at a time and is read-only once completed or cancelled'); END;
CREATE TRIGGER IF NOT EXISTS inc_affected_not_primary BEFORE INSERT ON inc_affected_systems
  WHEN EXISTS (SELECT 1 FROM inc_incidents i WHERE i.incident_id = NEW.incident_id AND i.system_id = NEW.system_id)
  BEGIN SELECT RAISE(ABORT, 'an affected system differs from the primary system'); END;
CREATE TRIGGER IF NOT EXISTS inc_action_evidence_in_scope BEFORE INSERT ON inc_action_evidence
  WHEN NOT EXISTS (SELECT 1 FROM evidence_records e JOIN inc_actions a ON a.action_id = NEW.action_id JOIN inc_incidents i ON i.incident_id = a.incident_id
    WHERE e.evidence_id = NEW.evidence_id AND e.system_id = NEW.system_id
      AND (i.system_id = NEW.system_id OR EXISTS (SELECT 1 FROM inc_affected_systems s WHERE s.incident_id = i.incident_id AND s.system_id = NEW.system_id)))
  BEGIN SELECT RAISE(ABORT, 'action evidence belongs to a system in the incident scope'); END;
${['inc_incidents', 'inc_actions'].map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
${IMMUTABLE_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
`;

const nStr = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));
const nNum = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : Number(v));
const parse = (/** @type {unknown} */ v, /** @type {any} */ fallback) => { if (v === null || v === undefined) return fallback; try { return JSON.parse(String(v)); } catch { return fallback; } };

/**
 * Read-only source lookups. Each returns system_id (NULL for catalog records), a display label, a revision / digest
 * marker (to detect later changes) and the record's own recorded state. Nothing is written to these tables.
 */
const SOURCES = Object.freeze({
  GOVERNANCE_ALERT: { from: 'governance_alerts x', id: 'x.alert_id', sys: 'x.system_id', label: "x.rule_id || ': ' || x.title", rev: "'r' || x.revision", state: 'x.condition_state' },
  EVIDENCE: { from: 'evidence_records x', id: 'x.evidence_id', sys: 'x.system_id', label: 'x.title', rev: 'x.sha256', state: 'x.status' },
  CONTROL_MAPPING: { from: 'governance_control_mappings x', id: 'x.mapping_id', sys: 'x.system_id', label: "x.control_id || ' — ' || x.implementation_status", rev: "'r' || x.revision", state: 'x.applicability' },
  GOVERNANCE_REVIEW: { from: 'governance_reviews x', id: 'x.review_id', sys: 'x.system_id', label: 'x.title', rev: "'r' || x.revision", state: 'x.status' },
  DRIFT_EVALUATION: { from: 'drift_monitoring_windows x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'Drift evaluation ' || COALESCE(x.window_start, '') || ' – ' || COALESCE(x.window_end, '')", rev: "'submitted ' || x.submitted_at", state: 'x.overall_status' },
  PERFORMANCE_EVALUATION: { from: 'performance_evaluation_windows x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'Performance evaluation ' || COALESCE(x.period_start, '') || ' – ' || COALESCE(x.period_end, '')", rev: "'submitted ' || x.submitted_at", state: 'x.overall_status' },
  LLM_RAG_EVALUATION: { from: 'llm_rag_evaluations x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'LLM / RAG evaluation ' || COALESCE(x.window_start, '') || ' – ' || COALESCE(x.window_end, '')", rev: "'submitted ' || x.submitted_at", state: 'x.overall_status' },
  AGENT_RUNTIME_RUN: { from: 'agent_rt_runs x', id: 'x.run_id', sys: 'x.system_id', label: "'Recorded run of ' || x.agent_id || ' (' || x.source_name || ')'", rev: "COALESCE('sealed ' || x.sealed_at, 'open')", state: "CASE WHEN x.sealed_at IS NULL THEN 'OPEN' ELSE 'SEALED' END" },
  AGENT_RUNTIME_EVALUATION: { from: 'agent_rt_evaluations x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'Runtime evaluation of ' || x.run_id", rev: 'x.events_sha256', state: 'x.overall_outcome' },
  AI_LINEAGE_COMPONENT: { from: 'ai_lineage_components x JOIN ai_lineage_component_revisions r ON r.component_id = x.component_id AND r.revision = x.current_revision', id: 'x.component_id', sys: 'x.system_id',
    label: "x.category || ': ' || r.display_name", rev: "'r' || x.current_revision", state: 'x.component_status' },
  AI_LINEAGE_RELATIONSHIP: { from: 'ai_lineage_relationships x', id: 'x.relationship_id', sys: 'x.system_id', label: "x.relationship_type || ': ' || x.source_key || ' → ' || x.target_key", rev: "'r' || x.current_revision", state: 'x.relationship_status' },
  AI_BOM_SNAPSHOT: { from: 'ai_lineage_bom_snapshots x', id: 'x.snapshot_id', sys: 'x.system_id', label: "'AI-BOM snapshot v' || x.snapshot_version || COALESCE(' — ' || x.label, '')", rev: 'x.content_sha256', state: 'x.completeness' },
  THIRD_PARTY_DEPENDENCY: { from: 'tpr_dependencies x JOIN tpr_dependency_revisions r ON r.dependency_id = x.dependency_id AND r.revision = x.current_revision', id: 'x.dependency_id', sys: 'x.system_id',
    label: "'Supplier dependency ' || x.supplier_id || ' — ' || r.purpose", rev: "'r' || x.current_revision", state: 'x.dependency_status' },
  THIRD_PARTY_ASSESSMENT: { from: 'tpr_assessments x', id: 'x.assessment_id', sys: 'x.system_id', label: "'Supplier assessment for ' || x.dependency_id", rev: "'r' || x.current_revision", state: 'NULL' },
  REGULATORY_APPLICABILITY: { from: 'rcw_applicability x JOIN rcw_requirements q ON q.requirement_id = x.requirement_id JOIN rcw_applicability_revisions r ON r.assessment_id = x.assessment_id AND r.revision = x.current_revision',
    id: 'x.assessment_id', sys: 'x.system_id', label: "'Applicability: ' || q.requirement_key", rev: "'r' || x.current_revision", state: 'r.disposition' },
  REGULATORY_REQUIREMENT: { from: 'rcw_requirements x JOIN rcw_requirement_revisions r ON r.requirement_id = x.requirement_id AND r.revision = x.current_revision', id: 'x.requirement_id', sys: 'NULL',
    label: "x.requirement_key || ' — ' || r.section_reference", rev: "x.edition_id || ':r' || x.current_revision", state: 'r.reference_state' },
});
const srcSelect = (/** @type {{ id: string, sys: string, label: string, rev: string, state: string }} */ s) => `SELECT ${s.id} AS id, ${s.sys} AS system_id, ${s.label} AS label, ${s.rev} AS rev, ${s.state} AS state`;

const REV_COLS = ['incident_id', 'revision', 'event_type', 'previous_status', 'status', 'title', 'description', 'category', 'detection_source', 'occurred_at', 'discovered_at', 'reporter_name',
  'reporter_verification', 'reported_severity', 'classification', 'classification_rationale', 'severity', 'severity_rationale', 'severity_basis', 'impact_description', 'business_impact', 'assigned_owner',
  'investigation_status', 'triage_due_on', 'regulatory_review_required', 'reason', 'supporting_references', 'declared_actor', 'closure_rationale', 'closure_disposition', 'evidence_basis_state',
  'evidence_exception', 'action_dispositions', 'unresolved_at_closure', 'post_review_revision_at_closure', 'evidence_verification', 'recorded_at', 'recorded_by', 'actor_verification'];
const INC_COLS = `i.incident_id, i.system_id AS primary_system_id, i.current_revision, i.created_at, i.updated_at, ${REV_COLS.filter((c) => c !== 'incident_id').map((c) => `v.${c}`).join(', ')}`;
const INC_FROM = 'FROM inc_incidents i JOIN inc_incident_revisions v ON v.incident_id = i.incident_id';
const ACT_COLS = `a.action_id, a.incident_id, a.current_revision, a.created_at, a.updated_at, v.revision, v.event_type, v.action_type, v.description, v.owner, v.target_date, v.status, v.status_reason,
  v.declared_completed_on, v.completion_rationale, v.change_reason, v.declared_actor, v.incident_revision_at_record, v.recorded_at`;
const POST_COLS = `incident_id, revision, summary, root_cause_state, root_cause, evidence_basis, contributing_factors, impact_assessment, response_effectiveness, corrective_action_findings, lessons_learned,
  remaining_uncertainties, follow_up_recommendations, declared_review_owner, change_reason, incident_revision_at_review, recorded_at`;

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 *   options?: { today?: () => string, idSource?: () => string },
 * }} deps
 */
export function createIncidentManagementOps({ getDb, isAvailable, rollback, StoreError, options }) {
  /** @type {Record<string, string>} */
  const SQL = {
    system: 'SELECT system_id, name, purpose, owner, lifecycle_stage, revision FROM registered_ai_systems WHERE system_id = ?',
    // ---- incidents ----
    incidentsFor: `SELECT ${INC_COLS} ${INC_FROM} AND v.revision = i.current_revision
      WHERE i.system_id = ? OR i.incident_id IN (SELECT s.incident_id FROM inc_affected_systems s WHERE s.system_id = ?) ORDER BY i.seq DESC LIMIT ?`,
    incidentScopeCount: 'SELECT COUNT(*) AS n FROM inc_incidents i WHERE i.system_id = ? OR i.incident_id IN (SELECT s.incident_id FROM inc_affected_systems s WHERE s.system_id = ?)',
    incidentsPrimary: `SELECT ${INC_COLS} ${INC_FROM} AND v.revision = i.current_revision WHERE i.system_id = ? ORDER BY i.seq ASC LIMIT ?`,
    incidentPrimaryCount: 'SELECT COUNT(*) AS n FROM inc_incidents WHERE system_id = ?',
    incidentById: `SELECT ${INC_COLS} ${INC_FROM} AND v.revision = i.current_revision WHERE i.incident_id = ?`,
    incidentHistory: `SELECT ${INC_COLS} ${INC_FROM} WHERE i.incident_id = ? ORDER BY v.revision ASC LIMIT ?`,
    openDuplicate: "SELECT incident_id FROM inc_incidents WHERE system_id = ? AND normalized_title = ? AND status <> 'CLOSED' LIMIT 1",
    incidentInsert: "INSERT INTO inc_incidents (incident_id, system_id, normalized_title, current_revision, status, created_at, updated_at) VALUES (?, ?, ?, 1, 'REPORTED', ?, ?)",
    incidentBump: 'UPDATE inc_incidents SET current_revision = current_revision + 1, status = ?, normalized_title = ?, updated_at = ? WHERE incident_id = ? AND current_revision = ?',
    revisionInsert: `INSERT INTO inc_incident_revisions (${REV_COLS.join(', ')}) VALUES (${REV_COLS.map(() => '?').join(', ')})`,
    affectedFor: 'SELECT s.system_id, s.added_revision, s.recorded_at, r.name, r.lifecycle_stage FROM inc_affected_systems s LEFT JOIN registered_ai_systems r ON r.system_id = s.system_id WHERE s.incident_id = ? ORDER BY s.system_id ASC LIMIT ?',
    affectedInsert: "INSERT INTO inc_affected_systems (incident_id, system_id, added_revision, recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, NULL, 'unverified')",
    // ---- links ----
    linksFor: `SELECT link_id, incident_id, source_type, source_id, source_system_id, relationship, link_reason, evidence_basis, limitations, declared_actor, source_label_at_link, source_revision_at_link,
      source_state_at_link, incident_revision_at_link, recorded_at FROM inc_source_links WHERE incident_id = ? ORDER BY seq ASC LIMIT ?`,
    linkCount: 'SELECT COUNT(*) AS n FROM inc_source_links WHERE incident_id = ?',
    linkDuplicate: 'SELECT link_id FROM inc_source_links WHERE incident_id = ? AND source_type = ? AND source_id = ? AND relationship = ?',
    linkInsert: `INSERT INTO inc_source_links (link_id, incident_id, source_type, source_id, source_system_id, relationship, link_reason, evidence_basis, limitations, declared_actor, source_label_at_link,
      source_revision_at_link, source_state_at_link, incident_revision_at_link, causality_inference, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT_PERFORMED', ?, NULL, 'unverified')`,
    // ---- actions ----
    actionsFor: `SELECT ${ACT_COLS} FROM inc_actions a JOIN inc_action_revisions v ON v.action_id = a.action_id AND v.revision = a.current_revision WHERE a.incident_id = ? ORDER BY a.seq ASC LIMIT ?`,
    actionCount: 'SELECT COUNT(*) AS n FROM inc_actions WHERE incident_id = ?',
    actionsForPrimary: `SELECT ${ACT_COLS} FROM inc_actions a JOIN inc_action_revisions v ON v.action_id = a.action_id AND v.revision = a.current_revision
      JOIN inc_incidents i ON i.incident_id = a.incident_id WHERE i.system_id = ? ORDER BY a.seq ASC LIMIT ?`,
    actionById: `SELECT ${ACT_COLS} FROM inc_actions a JOIN inc_action_revisions v ON v.action_id = a.action_id AND v.revision = a.current_revision WHERE a.action_id = ?`,
    actionHistory: `SELECT ${ACT_COLS} FROM inc_actions a JOIN inc_action_revisions v ON v.action_id = a.action_id WHERE a.action_id = ? ORDER BY v.revision ASC LIMIT ?`,
    openActionCount: `SELECT COUNT(*) AS n FROM inc_actions WHERE incident_id = ? AND status IN (${list(OPEN_ACTION_STATUSES)})`,
    actionIdsFor: 'SELECT action_id FROM inc_actions WHERE incident_id = ? ORDER BY seq ASC LIMIT ?',
    actionInsert: "INSERT INTO inc_actions (action_id, incident_id, current_revision, status, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)",
    actionBump: 'UPDATE inc_actions SET current_revision = current_revision + 1, status = ?, updated_at = ? WHERE action_id = ? AND current_revision = ?',
    actionRevisionInsert: `INSERT INTO inc_action_revisions (action_id, revision, event_type, action_type, description, owner, target_date, status, status_reason, declared_completed_on, completion_rationale,
      completion_verification, execution, change_reason, declared_actor, incident_revision_at_record, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT_VALIDATED', 'NONE', ?, ?, ?, ?, NULL, 'unverified')`,
    actionEvidenceAt: 'SELECT evidence_id, system_id, evidence_status_at_record, evidence_sha256_at_record, link_reason FROM inc_action_evidence WHERE action_id = ? AND revision = ? ORDER BY evidence_id ASC',
    actionEvidenceInsert: "INSERT INTO inc_action_evidence (action_id, revision, evidence_id, system_id, evidence_status_at_record, evidence_sha256_at_record, link_reason) VALUES (?, ?, ?, ?, 'SUBMITTED', ?, ?)",
    // ---- reporting reviews ----
    reviewsFor: `SELECT seq, review_id, incident_id, requirement_id, edition_id, requirement_revision, requirement_label_at_review, jurisdiction, operator_role, possible_relevance, disposition, rationale,
      declared_reviewer, review_date, limitations, external_notification_status, incident_revision_at_review, recorded_at FROM inc_reporting_reviews WHERE incident_id = ? ORDER BY seq ASC LIMIT ?`,
    reviewsForPrimary: `SELECT r.seq, r.incident_id, r.requirement_id, r.disposition FROM inc_reporting_reviews r JOIN inc_incidents i ON i.incident_id = r.incident_id WHERE i.system_id = ? ORDER BY r.seq ASC LIMIT ?`,
    reviewCount: 'SELECT COUNT(*) AS n FROM inc_reporting_reviews WHERE incident_id = ?',
    reviewInsert: `INSERT INTO inc_reporting_reviews (review_id, incident_id, requirement_id, edition_id, requirement_revision, requirement_label_at_review, jurisdiction, operator_role, possible_relevance, disposition,
      rationale, declared_reviewer, reviewer_verification, review_date, limitations, external_notification_status, legal_determination, deadline_calculation, incident_revision_at_review, recorded_at,
      recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', ?, ?, ?, 'NOT_PERFORMED', 'NOT_PERFORMED', ?, ?, NULL, 'unverified')`,
    requirementPin: `SELECT q.requirement_id, q.edition_id, q.current_revision, q.requirement_key, r.section_reference, e.superseded_by FROM rcw_requirements q
      JOIN rcw_requirement_revisions r ON r.requirement_id = q.requirement_id AND r.revision = q.current_revision
      LEFT JOIN (SELECT supersedes_edition_id AS edition_id, edition_id AS superseded_by FROM rcw_editions WHERE supersedes_edition_id IS NOT NULL) e ON e.edition_id = q.edition_id
      WHERE q.requirement_id = ?`,
    // ---- post-incident reviews ----
    postReviewsFor: `SELECT ${POST_COLS} FROM inc_post_reviews WHERE incident_id = ? ORDER BY revision ASC LIMIT ?`,
    postReviewCount: 'SELECT COUNT(*) AS n FROM inc_post_reviews WHERE incident_id = ?',
    postReviewLatest: 'SELECT revision, root_cause_state FROM inc_post_reviews WHERE incident_id = ? ORDER BY revision DESC LIMIT 1',
    postReviewInsert: `INSERT INTO inc_post_reviews (${POST_COLS}, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    // ---- timeline ----
    eventsFor: 'SELECT seq, incident_id, event_type, subject_id, subject_revision, incident_revision, status_after, summary, declared_actor, recorded_at FROM inc_events WHERE incident_id = ? ORDER BY seq ASC LIMIT ?',
    eventCount: 'SELECT COUNT(*) AS n FROM inc_events WHERE incident_id = ?',
    eventInsert: "INSERT INTO inc_events (incident_id, event_type, subject_id, subject_revision, incident_revision, status_after, summary, declared_actor, recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')",
    // ---- QW14 evidence / QW16 alerts (read-only) ----
    latestIntegrity: "SELECT integrity_result FROM evidence_events WHERE evidence_id = ? AND event_type = 'INTEGRITY_CHECKED' ORDER BY seq DESC LIMIT 1",
    alertsFor: `SELECT alert_id, rule_id, severity, source_record_id, title, condition_state, acknowledgment, occurrence, first_detected_at, updated_at FROM governance_alerts
      WHERE system_id = ? AND category = 'INCIDENT_MANAGEMENT' ORDER BY seq DESC LIMIT ?`,
    alertActive: "SELECT 1 AS present FROM governance_alerts WHERE correlation_key = ? AND condition_state = 'ACTIVE'",
    // ---- submissions ----
    submission: 'SELECT submission_key, kind, scope, fingerprint, record_id FROM inc_submissions WHERE submission_key = ?',
    submissionInsert: 'INSERT INTO inc_submissions (submission_key, kind, scope, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)',
    ...Object.fromEntries(Object.entries(SOURCES).flatMap(([k, s]) => [
      [`src_${k}`, `${srcSelect(s)} FROM ${s.from} WHERE ${s.id} = ?`],
      [`cand_${k}`, s.sys === 'NULL' ? `${srcSelect(s)} FROM ${s.from} ORDER BY x.seq DESC LIMIT ?` : `${srcSelect(s)} FROM ${s.from} WHERE ${s.sys} = ? ORDER BY x.seq DESC LIMIT ?`],
    ])),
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
    if (cachedFor !== db) { cache.clear(); cachedFor = db; }
    return statements;
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);
  const today = () => (options?.today ? options.today() : new Date().toISOString().slice(0, 10));
  const newId = () => (options?.idSource ? options.idSource() : randomUUID());
  /** Bounded read: more rows than `max` ⇒ unavailable (never silently truncated). @param {string} name @param {number} max @param {...any} args */
  const all = (name, max, ...args) => { const rows = /** @type {any[]} */ (st()[name].all(...args, max + 1)); if (rows.length > max) throw new StoreError('UNAVAILABLE'); return rows; };

  /** @param {unknown} e @returns {never} */
  const fail = (e) => { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); };
  /** @template T @param {() => T} fn @returns {T} */
  const read = (fn) => {
    const db = ready();
    try { db.exec('BEGIN'); } catch { throw new StoreError('UNAVAILABLE'); }
    try { return fn(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('UNAVAILABLE'); } finally { rollback(); }
  };
  /** @param {{ systemId: string, submissionKey: string, fingerprint: string, kind: string, body: () => Record<string, any> }} m */
  const mutate = ({ systemId, submissionKey, fingerprint, kind, body }) => {
    const db = ready();
    try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
    try {
      const prior = /** @type {any} */ (st().submission.get(submissionKey));
      if (prior) {
        rollback();
        if (prior.fingerprint !== fingerprint || prior.scope !== systemId || prior.kind !== kind) return { outcome: 'submission-conflict' };
        return { outcome: 'replayed', subjectId: String(prior.record_id) };
      }
      const sys = /** @type {any} */ (st().system.get(systemId));
      if (!sys) { rollback(); return { outcome: 'system-not-found' }; }
      if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'system-retired' }; }
      const r = body();
      if (!r.subjectId) { rollback(); return r; }
      st().submissionInsert.run(submissionKey, kind, systemId, fingerprint, r.subjectId, r.at);
      db.exec('COMMIT');
      const rest = { ...r };
      delete rest.at;
      return rest;
    } catch (e) { return fail(e); }
  };

  // ---- record mapping ------------------------------------------------------------------------------------------
  /** @param {any} v */
  const incidentRecord = (v) => ({
    incidentId: String(v.incident_id), primarySystemId: String(v.primary_system_id), revision: Number(v.revision), currentRevision: Number(v.current_revision), eventType: String(v.event_type),
    previousStatus: nStr(v.previous_status), status: String(v.status), title: String(v.title), description: String(v.description), category: String(v.category), detectionSource: String(v.detection_source),
    occurredAt: nStr(v.occurred_at), discoveredAt: nStr(v.discovered_at), reporterName: String(v.reporter_name), reporterVerification: 'UNVERIFIED', reportedSeverity: String(v.reported_severity),
    classification: String(v.classification), classificationRationale: nStr(v.classification_rationale), severity: String(v.severity), severityRationale: nStr(v.severity_rationale),
    severityBasis: parse(v.severity_basis, {}), impactDescription: nStr(v.impact_description), businessImpact: nStr(v.business_impact), assignedOwner: nStr(v.assigned_owner),
    investigationStatus: String(v.investigation_status), triageDueOn: nStr(v.triage_due_on), regulatoryReviewRequired: Number(v.regulatory_review_required) === 1, reason: nStr(v.reason),
    supportingReferences: nStr(v.supporting_references), declaredActor: String(v.declared_actor), actorVerification: 'UNVERIFIED', closureRationale: nStr(v.closure_rationale),
    closureDisposition: nStr(v.closure_disposition), evidenceBasisState: nStr(v.evidence_basis_state), evidenceException: nStr(v.evidence_exception), actionDispositions: parse(v.action_dispositions, null),
    unresolvedAtClosure: parse(v.unresolved_at_closure, null), postReviewRevisionAtClosure: nNum(v.post_review_revision_at_closure), evidenceVerification: 'NOT_VERIFIED', recordedAt: String(v.recorded_at),
    createdAt: String(v.created_at), updatedAt: String(v.updated_at), incidentConfirmation: 'NOT_PERFORMED',
  });
  /** Triage state of an incident record (inputs to validateTriageState). @param {ReturnType<typeof incidentRecord>} c */
  const triageState = (c) => Object.fromEntries(TRIAGE_FIELDS.map((k) => [k, /** @type {any} */ (c)[k]]));
  /** @param {any} a */
  const actionRecord = (a) => ({ actionId: String(a.action_id), incidentId: String(a.incident_id), revision: Number(a.revision), currentRevision: Number(a.current_revision), eventType: String(a.event_type),
    actionType: String(a.action_type), description: String(a.description), owner: String(a.owner), targetDate: nStr(a.target_date), status: String(a.status), statusReason: nStr(a.status_reason),
    declaredCompletedOn: nStr(a.declared_completed_on), completionRationale: nStr(a.completion_rationale), completionVerification: 'NOT_VALIDATED', execution: 'NONE', changeReason: nStr(a.change_reason),
    declaredActor: String(a.declared_actor), actorVerification: 'UNVERIFIED', incidentRevisionAtRecord: Number(a.incident_revision_at_record), recordedAt: String(a.recorded_at),
    createdAt: String(a.created_at), updatedAt: String(a.updated_at), open: OPEN_ACTION_STATUSES.includes(String(a.status)) });
  /** @param {any} p */
  const postReviewRecord = (p) => ({ revision: Number(p.revision), summary: String(p.summary), rootCauseState: String(p.root_cause_state), rootCause: nStr(p.root_cause), evidenceBasis: nStr(p.evidence_basis),
    contributingFactors: nStr(p.contributing_factors), impactAssessment: nStr(p.impact_assessment), responseEffectiveness: nStr(p.response_effectiveness),
    correctiveActionFindings: nStr(p.corrective_action_findings), lessonsLearned: nStr(p.lessons_learned), remainingUncertainties: nStr(p.remaining_uncertainties),
    followUpRecommendations: nStr(p.follow_up_recommendations), declaredReviewOwner: String(p.declared_review_owner), reviewOwnerVerification: 'UNVERIFIED', changeReason: nStr(p.change_reason),
    incidentRevisionAtReview: Number(p.incident_revision_at_review), recordedAt: String(p.recorded_at), causalityInference: 'NOT_PERFORMED' });
  /** @param {any} r */
  const reviewRecord = (r) => ({ reviewId: String(r.review_id), seq: Number(r.seq), requirementId: nStr(r.requirement_id), editionId: nStr(r.edition_id), requirementRevision: nNum(r.requirement_revision),
    requirementLabelAtReview: nStr(r.requirement_label_at_review), jurisdiction: nStr(r.jurisdiction), operatorRole: String(r.operator_role), possibleRelevance: nStr(r.possible_relevance),
    disposition: String(r.disposition), rationale: nStr(r.rationale), declaredReviewer: nStr(r.declared_reviewer), reviewerVerification: 'UNVERIFIED', reviewDate: nStr(r.review_date),
    limitations: nStr(r.limitations), externalNotificationStatus: String(r.external_notification_status), legalDetermination: 'NOT_PERFORMED', deadlineCalculation: 'NOT_PERFORMED',
    notificationSubmittedByPlatform: false, incidentRevisionAtReview: Number(r.incident_revision_at_review), recordedAt: String(r.recorded_at) });

  /** @param {string} type @param {string} id */
  const sourceRow = (type, id) => /** @type {any} */ (st()[`src_${type}`].get(id)) ?? null;
  /** Live admissibility of an evidence record (relative to its own system). @param {string} evidenceId */
  const evidenceLive = (evidenceId) => {
    const e = sourceRow('EVIDENCE', evidenceId);
    const i = e ? /** @type {any} */ (st().latestIntegrity.get(evidenceId)) : null;
    const sys = e ? String(e.system_id) : '';
    return { row: e, systemId: e ? sys : null, state: evidenceLinkState({ record: e ? { systemId: sys, status: String(e.state) } : null, systemId: sys, latestIntegrityResult: i ? String(i.integrity_result) : null, declaredExpiresOn: null, today: today() }) };
  };
  /** @param {any} l @param {Set<string>} scope */
  const linkRecord = (l, scope) => {
    const type = String(l.source_type), id = String(l.source_id);
    const row = sourceRow(type, id);
    let liveState = 'AVAILABLE';
    if (!row || (row.system_id !== null && !scope.has(String(row.system_id)))) liveState = 'NOT_FOUND';
    else if (type === 'EVIDENCE') liveState = evidenceLive(id).state;
    return { linkId: String(l.link_id), sourceType: type, sourceId: id, sourceSystemId: nStr(l.source_system_id), relationship: String(l.relationship), linkReason: String(l.link_reason),
      evidenceBasis: nStr(l.evidence_basis), limitations: nStr(l.limitations), declaredActor: String(l.declared_actor), actorVerification: 'UNVERIFIED', sourceLabelAtLink: String(l.source_label_at_link),
      sourceRevisionAtLink: String(l.source_revision_at_link), sourceStateAtLink: nStr(l.source_state_at_link), incidentRevisionAtLink: Number(l.incident_revision_at_link), recordedAt: String(l.recorded_at),
      currentLabel: row ? String(row.label) : null, currentRevision: row ? String(row.rev) : null, currentState: row ? nStr(row.state) : null, liveState,
      changedSinceLink: row ? String(row.rev) !== String(l.source_revision_at_link) : null, causalityInference: 'NOT_PERFORMED', sourceRecordEffect: 'NONE' };
  };
  /** @param {string} actionId @param {number} revision */
  const actionEvidence = (actionId, revision) => /** @type {any[]} */ (st().actionEvidenceAt.all(actionId, revision)).map((e) => {
    const live = evidenceLive(String(e.evidence_id));
    return { evidenceId: String(e.evidence_id), systemId: String(e.system_id), linkReason: String(e.link_reason), statusAtRecord: String(e.evidence_status_at_record), sha256AtRecord: String(e.evidence_sha256_at_record),
      title: live.row ? String(live.row.label) : null, liveState: live.state, digestChanged: live.row ? String(live.row.rev) !== String(e.evidence_sha256_at_record) : null };
  });

  /** Incident visible from `systemId` (primary or affected). @param {string} systemId @param {string} incidentId */
  const loadIncident = (systemId, incidentId) => {
    const v = /** @type {any} */ (st().incidentById.get(incidentId));
    if (!v) return null;
    const cur = incidentRecord(v);
    const affected = all('affectedFor', L.affectedSystemsMax, incidentId).map((a) => ({ systemId: String(a.system_id), name: nStr(a.name), lifecycleStage: nStr(a.lifecycle_stage), addedRevision: Number(a.added_revision), recordedAt: String(a.recorded_at) }));
    const role = cur.primarySystemId === systemId ? 'PRIMARY' : affected.some((a) => a.systemId === systemId) ? 'AFFECTED' : null;
    if (!role) return null;
    return { cur, affected, role, scope: new Set([cur.primarySystemId, ...affected.map((a) => a.systemId)]) };
  };
  /** Facts used for closure prerequisites and unresolved items. @param {NonNullable<ReturnType<typeof loadIncident>>} inc */
  const closureFacts = (inc) => {
    const id = inc.cur.incidentId;
    const actions = all('actionsFor', L.actionsPerIncidentMax, id).map(actionRecord);
    const links = all('linksFor', L.linksPerIncidentMax, id).map((l) => linkRecord(l, inc.scope));
    const actionEv = actions.flatMap((a) => actionEvidence(a.actionId, a.revision));
    const admissible = new Set([...links.filter((l) => l.sourceType === 'EVIDENCE' && l.liveState === 'AVAILABLE').map((l) => l.sourceId), ...actionEv.filter((e) => e.liveState === 'AVAILABLE').map((e) => e.evidenceId)]);
    const reviews = all('reviewsFor', L.reportingReviewsMax, id).map(reviewRecord);
    const latestPost = /** @type {any} */ (st().postReviewLatest.get(id));
    return { actions, links, admissibleEvidence: [...admissible].sort(), reviews, postReviewRevision: latestPost ? Number(latestPost.revision) : 0, rootCauseState: latestPost ? String(latestPost.root_cause_state) : null,
      openActionIds: actions.filter((a) => a.open).map((a) => a.actionId), reportingConcluded: reportingConcluded(reviews) };
  };
  /** @param {NonNullable<ReturnType<typeof loadIncident>>} inc @param {ReturnType<typeof closureFacts>} f @param {Array<{ actionId: string }>} dispositions @param {string | null} exception */
  const closureCheck = (inc, f, dispositions, exception) => closurePrerequisites({ status: inc.cur.status, postReviewRevision: f.postReviewRevision, openActionIds: f.openActionIds, dispositions,
    admissibleEvidenceCount: f.admissibleEvidence.length, evidenceException: exception });

  /** Write one incident revision from a complete state. */
  const writeRevision = (/** @type {Record<string, any>} */ r) => {
    /** @type {Record<string, any>} */
    const row = { reporter_verification: 'unverified', evidence_verification: 'NOT_VERIFIED', recorded_by: null, actor_verification: 'unverified', previous_status: null, reason: null, supporting_references: null,
      closure_rationale: null, closure_disposition: null, evidence_basis_state: null, evidence_exception: null, action_dispositions: null, unresolved_at_closure: null, post_review_revision_at_closure: null, ...r };
    st().revisionInsert.run(...REV_COLS.map((c) => (row[c] === undefined ? null : row[c])));
  };
  /** Revision row from a current record + overrides (camelCase state). @param {ReturnType<typeof incidentRecord>} c @param {Record<string, any>} s */
  const revisionRow = (c, s) => ({ incident_id: c.incidentId, title: s.title, description: s.description, category: s.category, detection_source: c.detectionSource, occurred_at: c.occurredAt,
    discovered_at: c.discoveredAt, reporter_name: c.reporterName, reported_severity: c.reportedSeverity, classification: s.classification, classification_rationale: s.classificationRationale,
    severity: s.severity, severity_rationale: s.severityRationale, severity_basis: canonicalJson(s.severityBasis ?? {}), impact_description: s.impactDescription, business_impact: s.businessImpact,
    assigned_owner: s.assignedOwner, investigation_status: s.investigationStatus, triage_due_on: s.triageDueOn, regulatory_review_required: s.regulatoryReviewRequired ? 1 : 0 });
  /** @param {string} incidentId @param {string} type @param {string} subjectId @param {number | null} subjectRevision @param {number} incidentRevision @param {string} statusAfter @param {string} summary @param {string} actor @param {string} at */
  const event = (incidentId, type, subjectId, subjectRevision, incidentRevision, statusAfter, summary, actor, at) => {
    if (n(st().eventCount.get(incidentId)) >= L.eventsPerIncidentMax) throw new StoreError('WRITE_FAILED');
    st().eventInsert.run(incidentId, type, subjectId, subjectRevision, incidentRevision, statusAfter, summary, actor, at);
  };
  /** Common write guard: visible, primary path, open. @param {string} systemId @param {string} incidentId @param {{ allowClosed?: boolean }} [o] */
  const writable = (systemId, incidentId, o = {}) => {
    const inc = loadIncident(systemId, incidentId);
    if (!inc) return { refusal: { outcome: 'incident-not-found' } };
    if (inc.role !== 'PRIMARY') return { refusal: { outcome: 'primary-system-required', primarySystemId: inc.cur.primarySystemId } };
    if (inc.cur.status === 'CLOSED' && !o.allowClosed) return { refusal: { outcome: 'incident-closed' } };
    return { inc };
  };
  /** Bump the incident pointer and write the next revision. @param {ReturnType<typeof incidentRecord>} cur @param {Record<string, any>} row @param {string} status @param {string} at */
  const nextRevision = (cur, row, status, at) => {
    if (cur.currentRevision >= L.revisionsMax) return null;
    const next = cur.currentRevision + 1;
    st().incidentBump.run(status, normalizeKey(String(row.title)), at, cur.incidentId, cur.currentRevision);
    writeRevision({ ...row, revision: next, status, recorded_at: at });
    return next;
  };
  /** Validate affected-system additions. @param {string} primary @param {string[]} ids @param {string[]} existing */
  const checkAffected = (primary, ids, existing) => {
    for (const id of ids) {
      if (id === primary || existing.includes(id)) return { outcome: 'affected-system-invalid', fieldErrors: { affectedSystemIds: `${id} is already the primary or a linked affected system.` } };
      if (!st().system.get(id)) return { outcome: 'affected-system-invalid', fieldErrors: { affectedSystemIds: `${id} is not a locally registered AI system.` } };
    }
    if (existing.length + ids.length > L.affectedSystemsMax) return { outcome: 'capacity' };
    return null;
  };
  /** Check evidence references for an action revision. @param {Set<string>} scope @param {Array<{ evidenceId: string, linkReason: string }>} links @param {Map<string, { sha: string, systemId: string }>} carried */
  const checkActionEvidence = (scope, links, carried) => {
    /** @type {Array<{ evidenceId: string, systemId: string, sha: string, linkReason: string }>} */
    const out = [];
    for (const l of links) {
      const prior = carried.get(l.evidenceId);
      if (prior) { out.push({ evidenceId: l.evidenceId, systemId: prior.systemId, sha: prior.sha, linkReason: l.linkReason }); continue; }
      const live = evidenceLive(l.evidenceId);
      if (!live.row || !scope.has(String(live.systemId))) return { refusal: { outcome: 'source-not-found', fieldErrors: { evidenceLinks: `${l.evidenceId} is not an evidence record of a system in this incident's scope.` } } };
      if (live.state !== 'AVAILABLE') return { refusal: { outcome: 'evidence-not-admissible', fieldErrors: { evidenceLinks: `${l.evidenceId} is ${live.state.toLowerCase().replace(/_/g, ' ')}.` } } };
      out.push({ evidenceId: l.evidenceId, systemId: String(live.systemId), sha: String(live.row.rev), linkReason: l.linkReason });
    }
    return { evidence: out };
  };

  /** Full detail of one incident visible from `systemId`. @param {string} systemId @param {string} incidentId */
  const detail = (systemId, incidentId) => {
    const inc = loadIncident(systemId, incidentId);
    if (!inc) return null;
    const f = closureFacts(inc);
    const id = inc.cur.incidentId;
    const history = all('incidentHistory', L.revisionsMax, id).map(incidentRecord);
    if (history.length !== inc.cur.currentRevision) throw new StoreError('UNAVAILABLE');
    const actions = f.actions.map((a) => ({ ...a, evidenceLinks: actionEvidence(a.actionId, a.revision), history: all('actionHistory', L.actionRevisionsMax, a.actionId).map(actionRecord) }));
    if (actions.length !== n(st().actionCount.get(id)) || f.links.length !== n(st().linkCount.get(id))) throw new StoreError('UNAVAILABLE');
    const postReviews = all('postReviewsFor', L.postReviewRevisionsMax, id).map(postReviewRecord);
    const alertIds = new Set([id, ...actions.map((a) => a.actionId)]);
    const alerts = /** @type {any[]} */ (st().alertsFor.all(inc.cur.primarySystemId, 500)).filter((a) => alertIds.has(String(a.source_record_id))).map((a) => ({ alertId: String(a.alert_id), ruleId: String(a.rule_id),
      severity: String(a.severity), sourceRecordId: String(a.source_record_id), title: String(a.title), conditionState: String(a.condition_state), acknowledgment: String(a.acknowledgment),
      occurrence: Number(a.occurrence), firstDetectedAt: String(a.first_detected_at), updatedAt: String(a.updated_at) }));
    const closure = inc.cur.status === 'POST_INCIDENT_REVIEW' ? closureCheck(inc, f, [], null) : null;
    return { incident: inc.cur, role: inc.role, primarySystem: systemSummary(inc.cur.primarySystemId), affectedSystems: inc.affected, history, links: f.links, actions, reportingReviews: f.reviews,
      reportingConcluded: f.reportingConcluded, postIncidentReviews: postReviews, admissibleEvidenceIds: f.admissibleEvidence,
      closureReadiness: closure ? { prerequisitesWithoutDispositions: closure.unmet, openActionIds: f.openActionIds, admissibleEvidenceCount: f.admissibleEvidence.length, postReviewRevision: f.postReviewRevision } : null,
      unresolvedItems: unresolvedItems({ openActionIds: f.openActionIds, investigationStatus: inc.cur.investigationStatus, regulatoryReviewRequired: inc.cur.regulatoryReviewRequired,
        reportingConcluded: f.reportingConcluded, rootCauseState: f.rootCauseState }),
      allowedTransitions: inc.role === 'PRIMARY' ? allowedTransitions(inc.cur.status) : [], alerts, evaluatedOn: today() };
  };
  /** @param {string} systemId */
  const systemSummary = (systemId) => { const s = /** @type {any} */ (st().system.get(systemId)); return s ? { id: String(s.system_id), name: String(s.name), lifecycleStage: String(s.lifecycle_stage) } : { id: systemId, name: null, lifecycleStage: null }; };
  /** @param {string} incidentId */
  const timeline = (incidentId) => all('eventsFor', L.eventsPerIncidentMax, incidentId).map((e) => ({ seq: Number(e.seq), eventType: String(e.event_type), subjectId: String(e.subject_id),
    subjectRevision: nNum(e.subject_revision), incidentRevision: Number(e.incident_revision), statusAfter: String(e.status_after), summary: String(e.summary), declaredActor: String(e.declared_actor),
    actorVerification: 'UNVERIFIED', recordedAt: String(e.recorded_at) }));

  const ops = {
    // ---- reads --------------------------------------------------------------------------------------------------
    /** @param {{ systemId: string }} x */
    incList({ systemId }) {
      return read(() => {
        const sys = /** @type {any} */ (st().system.get(systemId));
        if (!sys) return null;
        const rows = all('incidentsFor', L.listMax, systemId, systemId).map(incidentRecord);
        if (rows.length !== n(st().incidentScopeCount.get(systemId, systemId))) throw new StoreError('UNAVAILABLE');
        const incidents = rows.map((r) => ({ incidentId: r.incidentId, primarySystemId: r.primarySystemId, role: r.primarySystemId === systemId ? 'PRIMARY' : 'AFFECTED', title: r.title, description: r.description,
          category: r.category, detectionSource: r.detectionSource, status: r.status, classification: r.classification, severity: r.severity, reportedSeverity: r.reportedSeverity,
          investigationStatus: r.investigationStatus, assignedOwner: r.assignedOwner, triageDueOn: r.triageDueOn, regulatoryReviewRequired: r.regulatoryReviewRequired, currentRevision: r.currentRevision,
          openActions: n(st().openActionCount.get(r.incidentId)), actionIds: all('actionIdsFor', L.actionsPerIncidentMax, r.incidentId).map((a) => String(a.action_id)), createdAt: r.createdAt, updatedAt: r.updatedAt }));
        return { system: { id: String(sys.system_id), name: String(sys.name), lifecycleStage: String(sys.lifecycle_stage), revision: Number(sys.revision) }, incidents, overview: overviewCounts(incidents),
          evaluatedOn: today() };
      });
    },
    /** @param {{ systemId: string, incidentId: string }} x */
    incDetail({ systemId, incidentId }) { return read(() => detail(systemId, incidentId)); },
    /** @param {{ systemId: string, incidentId: string }} x */
    incTimeline({ systemId, incidentId }) {
      return read(() => {
        const inc = loadIncident(systemId, incidentId);
        if (!inc) return null;
        return { incidentId, primarySystemId: inc.cur.primarySystemId, role: inc.role, events: timeline(incidentId) };
      });
    },
    /** Existing records that can be linked (read-only; bounded per type, flagged when truncated). @param {{ systemId: string, incidentId: string }} x */
    incLinkCandidates({ systemId, incidentId }) {
      return read(() => {
        const inc = loadIncident(systemId, incidentId);
        if (!inc) return null;
        const systems = [...inc.scope].sort();
        const out = Object.fromEntries(Object.entries(SOURCES).map(([type, s]) => {
          const rows = s.sys === 'NULL' ? /** @type {any[]} */ (st()[`cand_${type}`].all(L.candidatesPerTypeMax + 1))
            : systems.flatMap((sid) => /** @type {any[]} */ (st()[`cand_${type}`].all(sid, L.candidatesPerTypeMax + 1)));
          const truncated = rows.length > L.candidatesPerTypeMax;
          const items = rows.slice(0, L.candidatesPerTypeMax).map((r) => {
            const live = type === 'EVIDENCE' ? evidenceLive(String(r.id)).state : 'AVAILABLE';
            return { sourceId: String(r.id), systemId: nStr(r.system_id), label: String(r.label), revision: String(r.rev), state: nStr(r.state), liveState: live };
          });
          return [type, { items, truncated }];
        }));
        return { incidentId, scopeSystemIds: systems, candidates: out };
      });
    },
    /** @param {{ systemId: string, incidentId: string }} x */
    incExportData({ systemId, incidentId }) {
      return read(() => {
        const d = detail(systemId, incidentId);
        if (!d) return null;
        return { ...d, timeline: timeline(incidentId) };
      });
    },

    // ---- writes -------------------------------------------------------------------------------------------------
    /** @param {{ systemId: string, definition: Record<string, any>, affectedSystemIds: string[], submissionKey: string, fingerprint: string, at: string }} x */
    incRegister({ systemId, definition: d, affectedSystemIds, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'register', body: () => {
        if (n(st().incidentPrimaryCount.get(systemId)) >= L.incidentsPerSystemMax) return { outcome: 'capacity' };
        const dup = /** @type {any} */ (st().openDuplicate.get(systemId, normalizeKey(d.title)));
        if (dup) return { outcome: 'duplicate-incident', existingIncidentId: String(dup.incident_id) };
        const bad = checkAffected(systemId, affectedSystemIds, []); if (bad) return bad;
        const id = generateId.incident(newId);
        st().incidentInsert.run(id, systemId, normalizeKey(d.title), at, at);
        writeRevision({ incident_id: id, revision: 1, event_type: 'REGISTERED', status: 'REPORTED', title: d.title, description: d.description, category: d.category, detection_source: d.detectionSource,
          occurred_at: d.occurredAt, discovered_at: d.discoveredAt, reporter_name: d.reporterName, reported_severity: d.reportedSeverity, classification: 'SUSPECTED', classification_rationale: null,
          severity: 'UNDETERMINED', severity_rationale: null, severity_basis: '{}', impact_description: d.impactDescription, business_impact: d.businessImpact, assigned_owner: d.assignedOwner,
          investigation_status: 'NOT_STARTED', triage_due_on: d.triageDueOn, regulatory_review_required: d.regulatoryReviewRequired ? 1 : 0, declared_actor: d.reporterName, recorded_at: at });
        event(id, 'INCIDENT_REGISTERED', id, 1, 1, 'REPORTED', `Incident registered as REPORTED (classification SUSPECTED, recorded severity UNDETERMINED; reporter's initial severity ${d.reportedSeverity}).`, d.reporterName, at);
        for (const a of affectedSystemIds) {
          st().affectedInsert.run(id, a, 1, at);
          event(id, 'AFFECTED_SYSTEM_LINKED', a, null, 1, 'REPORTED', `Affected AI system ${a} linked at registration (an explicit declaration — not an inferred impact).`, d.reporterName, at);
        }
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, changes: Record<string, unknown>, addAffectedSystemIds: string[], expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    incTriage({ systemId, incidentId, changes, addAffectedSystemIds, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `triage:${incidentId}`, body: () => {
        const w = writable(systemId, incidentId); if (w.refusal) return w.refusal;
        const { cur, affected } = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        if (cur.currentRevision !== expectedRevision) return { outcome: 'stale', currentRevision: cur.currentRevision };
        const base = triageState(cur);
        const v = validateTriageState({ ...base, ...changes });
        if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
        const prev = validateTriageState(base);
        if (prev.ok && canonicalJson(v.value) === canonicalJson(prev.value) && addAffectedSystemIds.length === 0) return { outcome: 'no-change' };
        const bad = checkAffected(cur.primarySystemId, addAffectedSystemIds, affected.map((a) => a.systemId)); if (bad) return bad;
        if (v.value.title !== cur.title && normalizeKey(v.value.title) !== normalizeKey(cur.title)) {
          const dup = /** @type {any} */ (st().openDuplicate.get(systemId, normalizeKey(v.value.title)));
          if (dup && String(dup.incident_id) !== incidentId) return { outcome: 'duplicate-incident', existingIncidentId: String(dup.incident_id) };
        }
        const next = nextRevision(cur, { ...revisionRow(cur, v.value), event_type: 'TRIAGE_REVISED', previous_status: cur.status, reason: changeReason, declared_actor: declaredActor }, cur.status, at);
        if (next === null) return { outcome: 'capacity' };
        const changedKeys = TRIAGE_FIELDS.filter((k) => canonicalJson(v.value[k] ?? null) !== canonicalJson(/** @type {any} */ (base)[k] ?? null));
        if (changedKeys.length) event(incidentId, 'TRIAGE_REVISED', incidentId, next, next, cur.status, `Triage revised (${changedKeys.join(', ')}). Classification ${v.value.classification}, recorded severity ${v.value.severity} — recorded human statements.`, declaredActor, at);
        for (const a of addAffectedSystemIds) {
          st().affectedInsert.run(incidentId, a, next, at);
          event(incidentId, 'AFFECTED_SYSTEM_LINKED', a, null, next, cur.status, `Affected AI system ${a} linked (an explicit declaration — not an inferred impact).`, declaredActor, at);
        }
        return { outcome: 'recorded', subjectId: incidentId, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, toStatus: string, reason: string, supportingReferences: string | null, declaredActor: string, expectedRevision: number, submissionKey: string, fingerprint: string, at: string }} x */
    incTransition({ systemId, incidentId, toStatus, reason, supportingReferences, declaredActor, expectedRevision, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `transition:${incidentId}`, body: () => {
        const w = writable(systemId, incidentId, { allowClosed: true }); if (w.refusal) return w.refusal;
        const { cur } = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        if (cur.currentRevision !== expectedRevision) return { outcome: 'stale', currentRevision: cur.currentRevision };
        const kind = transitionKind(cur.status, toStatus);
        if (kind === null || kind === 'CLOSE') return { outcome: cur.status === 'CLOSED' ? 'incident-closed' : 'invalid-transition', from: cur.status, to: toStatus, allowed: allowedTransitions(cur.status) };
        const unmet = kind === 'FORWARD' ? transitionPrerequisites({ from: cur.status, to: toStatus, assignedOwner: cur.assignedOwner }) : [];
        if (unmet.length) return { outcome: 'transition-prerequisite', unmet };
        const eventType = kind === 'FORWARD' ? 'STATUS_CHANGED' : kind === 'RETRIAGE' ? 'RETRIAGED' : 'REOPENED';
        const next = nextRevision(cur, { ...revisionRow(cur, triageState(cur)), event_type: eventType, previous_status: cur.status, reason, supporting_references: supportingReferences, declared_actor: declaredActor }, toStatus, at);
        if (next === null) return { outcome: 'capacity' };
        event(incidentId, eventType, incidentId, next, next, toStatus, `${cur.status} → ${toStatus}${kind === 'REOPEN' ? ' (reopened; prior closure remains in the history)' : kind === 'RETRIAGE' ? ' (re-triage)' : ''}.`, declaredActor, at);
        return { outcome: 'recorded', subjectId: incidentId, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, closureRationale: string, closureDisposition: string, actionDispositions: Array<{ actionId: string, disposition: string, note: string }>, evidenceException: string | null, supportingReferences: string | null, declaredActor: string, expectedRevision: number, submissionKey: string, fingerprint: string, at: string }} x */
    incClose({ systemId, incidentId, closureRationale, closureDisposition, actionDispositions, evidenceException, supportingReferences, declaredActor, expectedRevision, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `closure:${incidentId}`, body: () => {
        const w = writable(systemId, incidentId); if (w.refusal) return w.refusal;
        const inc = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        const { cur } = inc;
        if (cur.currentRevision !== expectedRevision) return { outcome: 'stale', currentRevision: cur.currentRevision };
        const f = closureFacts(inc);
        const check = closureCheck(inc, f, actionDispositions, evidenceException);
        if (!check.met) return { outcome: 'closure-prerequisites', unmet: check.unmet };
        const unresolved = unresolvedItems({ openActionIds: f.openActionIds, investigationStatus: cur.investigationStatus, regulatoryReviewRequired: cur.regulatoryReviewRequired,
          reportingConcluded: f.reportingConcluded, rootCauseState: f.rootCauseState });
        const next = nextRevision(cur, { ...revisionRow(cur, triageState(cur)), event_type: 'CLOSED', previous_status: cur.status, reason: closureRationale, supporting_references: supportingReferences,
          declared_actor: declaredActor, closure_rationale: closureRationale, closure_disposition: closureDisposition, evidence_basis_state: check.evidenceBasisState,
          evidence_exception: evidenceException, action_dispositions: canonicalJson(actionDispositions),
          unresolved_at_closure: canonicalJson(unresolved), post_review_revision_at_closure: f.postReviewRevision }, 'CLOSED', at);
        if (next === null) return { outcome: 'capacity' };
        event(incidentId, 'CLOSED', incidentId, next, next, 'CLOSED', `Closed (${closureDisposition}; evidence basis ${check.evidenceBasisState}; ${unresolved.length} unresolved item(s) recorded). Closure does not clear alerts, resolve risk or confirm obligations were met.`, declaredActor, at);
        return { outcome: 'recorded', subjectId: incidentId, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    incLink({ systemId, incidentId, definition: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `link:${incidentId}`, body: () => {
        const w = writable(systemId, incidentId); if (w.refusal) return w.refusal;
        const inc = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        if (n(st().linkCount.get(incidentId)) >= L.linksPerIncidentMax) return { outcome: 'capacity' };
        const row = sourceRow(d.sourceType, d.sourceId);
        if (!row) return { outcome: d.sourceType === 'REGULATORY_REQUIREMENT' ? 'requirement-not-found' : 'source-not-found' };
        if (row.system_id !== null && !inc.scope.has(String(row.system_id))) return { outcome: 'source-out-of-scope', sourceSystemId: String(row.system_id) };
        if (d.sourceType === 'EVIDENCE') { const live = evidenceLive(d.sourceId); if (live.state !== 'AVAILABLE') return { outcome: 'evidence-not-admissible', fieldErrors: { sourceId: `${d.sourceId} is ${live.state.toLowerCase().replace(/_/g, ' ')}.` } }; }
        if (st().linkDuplicate.get(incidentId, d.sourceType, d.sourceId, d.relationship)) return { outcome: 'duplicate-link' };
        const linkId = generateId.link(newId);
        st().linkInsert.run(linkId, incidentId, d.sourceType, d.sourceId, nStr(row.system_id), d.relationship, d.linkReason, d.evidenceBasis, d.limitations, d.declaredActor, String(row.label), String(row.rev),
          nStr(row.state), inc.cur.currentRevision, at);
        event(incidentId, 'SOURCE_LINKED', linkId, null, inc.cur.currentRevision, inc.cur.status, `${d.sourceType} ${d.sourceId} linked as ${d.relationship} (an explicit reference — causality is not inferred; the source record is unchanged).`, d.declaredActor, at);
        return { outcome: 'recorded', subjectId: linkId, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    incRecordAction({ systemId, incidentId, definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `action:${incidentId}`, body: () => {
        const w = writable(systemId, incidentId); if (w.refusal) return w.refusal;
        const inc = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        if (n(st().actionCount.get(incidentId)) >= L.actionsPerIncidentMax) return { outcome: 'capacity' };
        const ev = checkActionEvidence(inc.scope, d.evidenceLinks, new Map()); if (ev.refusal) return ev.refusal;
        const actionId = generateId.action(newId);
        st().actionInsert.run(actionId, incidentId, d.status, at, at);
        st().actionRevisionInsert.run(actionId, 1, 'RECORDED', d.actionType, d.description, d.owner, d.targetDate, d.status, d.statusReason, d.declaredCompletedOn, d.completionRationale, null, declaredActor, inc.cur.currentRevision, at);
        for (const e of /** @type {NonNullable<typeof ev.evidence>} */ (ev.evidence)) st().actionEvidenceInsert.run(actionId, 1, e.evidenceId, e.systemId, e.sha, e.linkReason);
        event(incidentId, 'ACTION_RECORDED', actionId, 1, inc.cur.currentRevision, inc.cur.status, `${d.actionType} action recorded as ${d.status} (owner ${d.owner}). Nothing is executed by PRASASTEK AI.`, declaredActor, at);
        return { outcome: 'recorded', subjectId: actionId, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, actionId: string, changes: Record<string, unknown>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    incReviseAction({ systemId, incidentId, actionId, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `action-revision:${actionId}`, body: () => {
        const w = writable(systemId, incidentId); if (w.refusal) return w.refusal;
        const inc = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        const a = /** @type {any} */ (st().actionById.get(actionId));
        if (!a || String(a.incident_id) !== incidentId) return { outcome: 'action-not-found' };
        const cur = actionRecord(a);
        if (TERMINAL_ACTION_STATUSES.includes(cur.status)) return { outcome: 'action-terminal' };
        if (cur.currentRevision !== expectedRevision) return { outcome: 'stale', currentRevision: cur.currentRevision };
        if (cur.currentRevision >= L.actionRevisionsMax) return { outcome: 'capacity' };
        const prevEv = /** @type {any[]} */ (st().actionEvidenceAt.all(actionId, cur.revision));
        const base = { ...Object.fromEntries(ACTION_FIELDS.filter((k) => k !== 'evidenceLinks').map((k) => [k, /** @type {any} */ (cur)[k]])),
          evidenceLinks: prevEv.map((e) => ({ evidenceId: String(e.evidence_id), linkReason: String(e.link_reason) })) };
        const v = validateActionState({ ...base, ...changes });
        if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
        const prev = validateActionState(base);
        if (prev.ok && canonicalJson(v.value) === canonicalJson(prev.value)) return { outcome: 'no-change' };
        const carried = new Map(prevEv.map((e) => [String(e.evidence_id), { sha: String(e.evidence_sha256_at_record), systemId: String(e.system_id) }]));
        const ev = checkActionEvidence(inc.scope, v.value.evidenceLinks, carried); if (ev.refusal) return ev.refusal;
        const next = cur.currentRevision + 1;
        st().actionBump.run(v.value.status, at, actionId, cur.currentRevision);
        const d = v.value;
        st().actionRevisionInsert.run(actionId, next, 'REVISED', d.actionType, d.description, d.owner, d.targetDate, d.status, d.statusReason, d.declaredCompletedOn, d.completionRationale, changeReason, declaredActor, inc.cur.currentRevision, at);
        for (const e of /** @type {NonNullable<typeof ev.evidence>} */ (ev.evidence)) st().actionEvidenceInsert.run(actionId, next, e.evidenceId, e.systemId, e.sha, e.linkReason);
        event(incidentId, 'ACTION_REVISED', actionId, next, inc.cur.currentRevision, inc.cur.status, `${d.actionType} action revised to ${d.status}${d.status === 'COMPLETED_RECORDED' ? ' (declared completion — not operationally validated)' : ''}.`, declaredActor, at);
        return { outcome: 'recorded', subjectId: actionId, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    incReportingReview({ systemId, incidentId, definition: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `reporting-review:${incidentId}`, body: () => {
        const w = writable(systemId, incidentId); if (w.refusal) return w.refusal;
        const inc = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        if (n(st().reviewCount.get(incidentId)) >= L.reportingReviewsMax) return { outcome: 'capacity' };
        /** @type {any} */
        let pin = null;
        if (d.requirementId) { pin = st().requirementPin.get(d.requirementId); if (!pin) return { outcome: 'requirement-not-found' }; }
        const reviewId = generateId.reportingReview(newId);
        st().reviewInsert.run(reviewId, incidentId, d.requirementId, pin ? String(pin.edition_id) : null, pin ? Number(pin.current_revision) : null,
          pin ? `${pin.requirement_key} — ${pin.section_reference}${pin.superseded_by ? ' (edition superseded)' : ''}` : null, d.jurisdiction, d.operatorRole, d.possibleRelevance, d.disposition, d.rationale,
          d.declaredReviewer, d.reviewDate, d.limitations, d.externalNotificationStatus, inc.cur.currentRevision, at);
        event(incidentId, 'REPORTING_REVIEW_RECORDED', reviewId, null, inc.cur.currentRevision, inc.cur.status, `Regulatory reporting review recorded: ${d.disposition}; external notification status ${d.externalNotificationStatus} (as declared — nothing is sent; no legal determination or deadline).`,
          d.declaredReviewer ?? 'not declared', at);
        return { outcome: 'recorded', subjectId: reviewId, at };
      } });
    },
    /** @param {{ systemId: string, incidentId: string, definition: Record<string, any>, expectedRevision: number, changeReason: string | null, submissionKey: string, fingerprint: string, at: string }} x */
    incPostReview({ systemId, incidentId, definition: d, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: `post-review:${incidentId}`, body: () => {
        const w = writable(systemId, incidentId); if (w.refusal) return w.refusal;
        const inc = /** @type {NonNullable<typeof w.inc>} */ (w.inc);
        if (inc.cur.status === 'REPORTED') return { outcome: 'incident-not-triaged' };
        const count = n(st().postReviewCount.get(incidentId));
        if (count !== expectedRevision) return { outcome: 'stale', currentRevision: count };
        if (count >= L.postReviewRevisionsMax) return { outcome: 'capacity' };
        if (count > 0) {
          const last = postReviewRecord(/** @type {any} */ (st().postReviewsFor.all(incidentId, L.postReviewRevisionsMax + 1)).at(-1));
          const same = ['summary', 'rootCauseState', 'rootCause', 'evidenceBasis', 'contributingFactors', 'impactAssessment', 'responseEffectiveness', 'correctiveActionFindings', 'lessonsLearned',
            'remainingUncertainties', 'followUpRecommendations', 'declaredReviewOwner'].every((k) => (/** @type {any} */ (last)[k] ?? null) === (d[k] ?? null));
          if (same) return { outcome: 'no-change' };
        }
        const rev = count + 1;
        st().postReviewInsert.run(incidentId, rev, d.summary, d.rootCauseState, d.rootCause, d.evidenceBasis, d.contributingFactors, d.impactAssessment, d.responseEffectiveness, d.correctiveActionFindings,
          d.lessonsLearned, d.remainingUncertainties, d.followUpRecommendations, d.declaredReviewOwner, changeReason, inc.cur.currentRevision, at);
        event(incidentId, 'POST_INCIDENT_REVIEW_RECORDED', incidentId, rev, inc.cur.currentRevision, inc.cur.status, `Post-incident review revision ${rev} recorded (root cause ${d.rootCauseState} — a recorded human statement, causality is not inferred).`, d.declaredReviewOwner, at);
        return { outcome: 'recorded', subjectId: `${incidentId}#post-review-r${rev}`, at };
      } });
    },

    // ---- monitoring provider (fail-closed: any read error propagates) -------------------------------------------
    /** @param {string} systemId */
    incidentStateForMonitoring(systemId) {
      const incidents = all('incidentsPrimary', L.incidentsPerSystemMax, systemId).map(incidentRecord);
      if (incidents.length !== n(st().incidentPrimaryCount.get(systemId))) throw new StoreError('UNAVAILABLE');
      if (incidents.length === 0) return { results: [] };
      const actions = all('actionsForPrimary', L.incidentsPerSystemMax * L.actionsPerIncidentMax, systemId).map(actionRecord);
      const reviews = all('reviewsForPrimary', L.incidentsPerSystemMax * L.reportingReviewsMax, systemId).map((r) => ({ incidentId: String(r.incident_id), requirementId: nStr(r.requirement_id), disposition: String(r.disposition), seq: Number(r.seq) }));
      const results = incidentMonitoringResults({ incidents, actions, reviews, today: today(), alertActive: (ruleId, key) => !!st().alertActive.get(correlationKey(systemId, ruleId, key)) });
      return { results };
    },
  };
  return ops;
}
