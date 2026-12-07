/**
 * QUICKWIN-25 — governance operating-model persistence inside the AI system REGISTRY SQLite database.
 *
 * Additive tables only (prefix gom_); no existing table is altered or written. QW10–QW24 records (systems, mappings,
 * evidence, reviews, alerts, evaluations, lineage, supplier, regulatory and incident records) are READ through fixed
 * SELECT statements only — referencing never changes them.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), every referenced
 *     record, the expected revision and the transition rules; any failure rolls everything back;
 *   - revisions, references, outcomes, events and submission keys are never updated or deleted, and no head row is ever
 *     deleted (triggers refuse it — defence in depth, not tamper-proofing); heads move forward one revision at a time;
 *   - an active duplicate role title per scope and an active duplicate (activity, scope, role) assignment are refused
 *     by partial unique indexes as well as by the application;
 *   - a read that cannot be completed (or would be truncated) is reported unavailable — never interpreted as empty.
 * Nothing here grants a permission, changes a QW11 owner, resolves an alert, overrides a review or closes an incident.
 */
import { randomUUID } from 'node:crypto';
import {
  ROLE_CATEGORIES, RECORD_STATUSES, GOVERNANCE_ACTIVITIES, RACI_CODES, ASSIGNMENT_STATUSES, CADENCES, SESSION_STATUSES, OUTCOME_TYPES, ESCALATION_CONCERNS, PRIORITIES,
  ESCALATION_STATUSES, ACTION_STATUSES, ACTION_SOURCE_KINDS, REFERENCE_OWNER_KINDS, REFERENCE_TYPE_IDS, REFERENCE_TYPES, TERMINAL_ACTION_STATUSES, TERMINAL_SESSION_STATUSES,
  ACCOUNTABILITY_CONCERNS, IDENTITY_STATE, GOM_LIMITS as L, generateId, normalizeKey, scopeKey, roleCategoryError,
} from '../contracts/operatingModelContract.mjs';
import { correlationKey } from '../contracts/governanceAlertContract.mjs';
import { canonicalJson } from '../domain/aiLineage.mjs';
import { allowedTransitions, transitionPrerequisites, accountabilityMatrix, ownershipComparison, scheduleDueState, actionDueState, escalationDueState, operatingMetrics,
  operatingModelMonitoringResults } from '../domain/operatingModel.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const ACTOR = `declared_actor TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  recorded_by TEXT CHECK (recorded_by IS NULL),
  actor_verification TEXT NOT NULL CHECK (actor_verification = 'unverified')`;
const RETAINED = 'Governance operating-model records are retained unchanged';
const ID = (/** @type {string} */ col, /** @type {string} */ prefix) => `${col} GLOB '${prefix}-[0-9A-F]*' AND length(${col}) = 20`;
const DATE = (/** @type {string} */ col) => `(${col} IS NULL OR (length(${col}) = 10 AND ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'))`;
const REVISION_EVENTS = ['RECORDED', 'REVISED', 'STATUS_CHANGED'];
const SCOPE = `scope_system_id TEXT REFERENCES registered_ai_systems(system_id),
  scope_key TEXT NOT NULL,
  CHECK (scope_key = COALESCE(scope_system_id, 'ENTERPRISE'))`;
const REV = (/** @type {string} */ idCol, /** @type {string} */ head, /** @type {readonly string[]} */ statuses) => `${idCol} TEXT NOT NULL REFERENCES ${head}(${idCol}),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  event_type TEXT NOT NULL CHECK (event_type IN (${list(REVISION_EVENTS)})),
  status TEXT NOT NULL CHECK (status IN (${list(statuses)})),
  change_reason TEXT,
  ${ACTOR}`;
/** Revision-table constraints — appended after every column (SQLite needs column definitions first). @param {string} idCol */
const REV_TAIL = (idCol) => `PRIMARY KEY (${idCol}, revision),
  CHECK ((revision = 1) = (event_type = 'RECORDED')),
  CHECK (revision = 1 OR change_reason IS NOT NULL)`;
const HEAD = (/** @type {string} */ idCol, /** @type {string} */ prefix, /** @type {readonly string[]} */ statuses) => `seq INTEGER PRIMARY KEY AUTOINCREMENT,
  ${idCol} TEXT NOT NULL UNIQUE CHECK (${ID(idCol, prefix)}),
  status TEXT NOT NULL CHECK (status IN (${list(statuses)})),
  current_revision INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL`;

const HEADS = Object.freeze({ gom_roles: 'role_id', gom_assignments: 'assignment_id', gom_forums: 'forum_id', gom_schedules: 'schedule_id', gom_sessions: 'session_id', gom_escalations: 'escalation_id', gom_actions: 'action_id' });
const IMMUTABLE_TABLES = ['gom_role_revisions', 'gom_assignment_revisions', 'gom_forum_revisions', 'gom_schedule_revisions', 'gom_session_revisions', 'gom_escalation_revisions', 'gom_action_revisions',
  'gom_references', 'gom_outcomes', 'gom_events', 'gom_submissions'];
export const OPERATING_MODEL_TABLES = Object.freeze([...Object.keys(HEADS), ...IMMUTABLE_TABLES]);
export const EVENT_KINDS = Object.freeze(['ROLE', 'ASSIGNMENT', 'FORUM', 'SCHEDULE', 'SESSION', 'REFERENCE', 'OUTCOME', 'ESCALATION', 'ACTION']);

export const OPERATING_MODEL_SCHEMA = `
CREATE TABLE IF NOT EXISTS gom_roles (
  ${HEAD('role_id', 'GRL', RECORD_STATUSES)},
  normalized_title TEXT NOT NULL,
  ${SCOPE}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_role_revisions (
  ${REV('role_id', 'gom_roles', RECORD_STATUSES)},
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (${list(ROLE_CATEGORIES)})),
  custom_category_label TEXT,
  description TEXT NOT NULL,
  responsibilities TEXT NOT NULL,
  declared_assignee TEXT,
  assignee_identity TEXT NOT NULL CHECK (assignee_identity = '${IDENTITY_STATE}'),
  reporting_line TEXT,
  effective_date TEXT NOT NULL CHECK (${DATE('effective_date')}),
  provenance TEXT NOT NULL CHECK (provenance = 'DECLARED_BY_UNVERIFIED_LOCAL_USER'),
  CHECK ((category = 'CUSTOM') = (custom_category_label IS NOT NULL)),
  ${REV_TAIL('role_id')}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_assignments (
  ${HEAD('assignment_id', 'RAS', ASSIGNMENT_STATUSES)},
  activity TEXT NOT NULL CHECK (activity IN (${list(GOVERNANCE_ACTIVITIES)})),
  role_id TEXT NOT NULL REFERENCES gom_roles(role_id),
  ${SCOPE}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_assignment_revisions (
  ${REV('assignment_id', 'gom_assignments', ASSIGNMENT_STATUSES)},
  raci TEXT NOT NULL CHECK (raci IN (${list(RACI_CODES)})),
  rationale TEXT NOT NULL,
  role_revision_at_record INTEGER NOT NULL CHECK (role_revision_at_record >= 1),
  permission_effect TEXT NOT NULL CHECK (permission_effect = 'NONE'),
  ${REV_TAIL('assignment_id')}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_forums (
  ${HEAD('forum_id', 'GFM', RECORD_STATUSES)},
  ${SCOPE}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_forum_revisions (
  ${REV('forum_id', 'gom_forums', RECORD_STATUSES)},
  name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  chair_role_id TEXT NOT NULL REFERENCES gom_roles(role_id),
  participant_role_ids TEXT NOT NULL,
  responsibilities TEXT NOT NULL,
  cadence TEXT NOT NULL CHECK (cadence IN (${list(CADENCES)})),
  escalation_route TEXT,
  charter_reference TEXT,
  constitution_verified TEXT NOT NULL CHECK (constitution_verified = 'NOT_VERIFIED'),
  ${REV_TAIL('forum_id')}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_schedules (
  ${HEAD('schedule_id', 'OSC', RECORD_STATUSES)},
  forum_id TEXT NOT NULL REFERENCES gom_forums(forum_id),
  ${SCOPE}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_schedule_revisions (
  ${REV('schedule_id', 'gom_schedules', RECORD_STATUSES)},
  topic TEXT NOT NULL,
  cadence TEXT NOT NULL CHECK (cadence IN (${list(CADENCES)})),
  next_review_date TEXT CHECK (${DATE('next_review_date')}),
  declared_coordinator TEXT NOT NULL,
  ${REV_TAIL('schedule_id')}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_sessions (
  ${HEAD('session_id', 'OSS', SESSION_STATUSES)},
  forum_id TEXT NOT NULL REFERENCES gom_forums(forum_id),
  schedule_id TEXT REFERENCES gom_schedules(schedule_id),
  schedule_cycle_date TEXT CHECK (${DATE('schedule_cycle_date')}),
  ${SCOPE},
  CHECK (schedule_id IS NOT NULL OR schedule_cycle_date IS NULL)
) STRICT;
CREATE TABLE IF NOT EXISTS gom_session_revisions (
  ${REV('session_id', 'gom_sessions', SESSION_STATUSES)},
  title TEXT NOT NULL,
  scheduled_date TEXT NOT NULL CHECK (${DATE('scheduled_date')}),
  actual_date TEXT CHECK (${DATE('actual_date')}),
  declared_chair TEXT NOT NULL,
  participant_names TEXT NOT NULL,
  agenda_topics TEXT NOT NULL,
  discussion_summary TEXT,
  cancellation_reason TEXT,
  CHECK (status <> 'OUTCOME_RECORDED' OR (actual_date IS NOT NULL AND discussion_summary IS NOT NULL)),
  CHECK (status <> 'CANCELLED_WITH_REASON' OR cancellation_reason IS NOT NULL),
  ${REV_TAIL('session_id')}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_escalations (
  ${HEAD('escalation_id', 'GES', ESCALATION_STATUSES)},
  concern_type TEXT NOT NULL CHECK (concern_type IN (${list(ESCALATION_CONCERNS)})),
  activity TEXT CHECK (activity IS NULL OR activity IN (${list(GOVERNANCE_ACTIVITIES)})),
  session_id TEXT REFERENCES gom_sessions(session_id),
  ${SCOPE},
  CHECK ((concern_type IN (${list(ACCOUNTABILITY_CONCERNS)})) = (activity IS NOT NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS gom_escalation_revisions (
  ${REV('escalation_id', 'gom_escalations', ESCALATION_STATUSES)},
  concern TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN (${list(PRIORITIES)})),
  priority_rationale TEXT NOT NULL,
  declared_owner TEXT NOT NULL,
  target_review_date TEXT CHECK (${DATE('target_review_date')}),
  referred_to TEXT,
  response TEXT,
  disposition_rationale TEXT,
  source_alert_effect TEXT NOT NULL CHECK (source_alert_effect = 'NONE'),
  CHECK (status <> 'REFERRED' OR referred_to IS NOT NULL),
  CHECK (status <> 'RESPONSE_RECORDED' OR response IS NOT NULL),
  CHECK (status <> 'CLOSED_RECORDED' OR disposition_rationale IS NOT NULL),
  ${REV_TAIL('escalation_id')}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_actions (
  ${HEAD('action_id', 'OFA', ACTION_STATUSES)},
  source_kind TEXT NOT NULL CHECK (source_kind IN (${list(ACTION_SOURCE_KINDS)})),
  session_id TEXT REFERENCES gom_sessions(session_id),
  escalation_id TEXT REFERENCES gom_escalations(escalation_id),
  ${SCOPE},
  CHECK ((source_kind = 'SESSION') = (session_id IS NOT NULL) AND (source_kind = 'ESCALATION') = (escalation_id IS NOT NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS gom_action_revisions (
  ${REV('action_id', 'gom_actions', ACTION_STATUSES)},
  description TEXT NOT NULL,
  declared_owner TEXT NOT NULL,
  due_date TEXT CHECK (${DATE('due_date')}),
  status_reason TEXT,
  completion_rationale TEXT,
  completion_verification TEXT NOT NULL CHECK (completion_verification = 'NOT_VALIDATED'),
  corrective_action_effect TEXT NOT NULL CHECK (corrective_action_effect = 'NONE'),
  CHECK (status <> 'COMPLETED_RECORDED' OR completion_rationale IS NOT NULL),
  CHECK (status NOT IN ('BLOCKED', 'CANCELLED_WITH_REASON') OR status_reason IS NOT NULL),
  ${REV_TAIL('action_id')}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_references (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_id TEXT NOT NULL UNIQUE CHECK (${ID('reference_id', 'ORF')}),
  owner_kind TEXT NOT NULL CHECK (owner_kind IN (${list(REFERENCE_OWNER_KINDS)})),
  owner_id TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN (${list(REFERENCE_TYPE_IDS)})),
  source_id TEXT NOT NULL,
  source_system_id TEXT REFERENCES registered_ai_systems(system_id),
  source_label_at_link TEXT NOT NULL,
  source_revision_at_link TEXT NOT NULL,
  source_state_at_link TEXT,
  agenda_topic TEXT,
  reason TEXT NOT NULL,
  owner_revision_at_link INTEGER NOT NULL CHECK (owner_revision_at_link >= 1),
  source_effect TEXT NOT NULL CHECK (source_effect = 'NONE'),
  ${ACTOR},
  UNIQUE (owner_kind, owner_id, source_type, source_id)
) STRICT;
CREATE TABLE IF NOT EXISTS gom_outcomes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  outcome_id TEXT NOT NULL UNIQUE CHECK (${ID('outcome_id', 'OOC')}),
  session_id TEXT NOT NULL REFERENCES gom_sessions(session_id),
  outcome_type TEXT NOT NULL CHECK (outcome_type IN (${list(OUTCOME_TYPES)})),
  subject_reference_id TEXT REFERENCES gom_references(reference_id),
  rationale TEXT NOT NULL,
  declared_decision_owner TEXT NOT NULL,
  owner_identity TEXT NOT NULL CHECK (owner_identity = '${IDENTITY_STATE}'),
  supporting_reference TEXT,
  supersedes_outcome_id TEXT UNIQUE REFERENCES gom_outcomes(outcome_id),
  change_reason TEXT,
  authorization_effect TEXT NOT NULL CHECK (authorization_effect = 'NONE'),
  approval_status TEXT NOT NULL CHECK (approval_status = 'NOT_AN_APPROVAL'),
  session_revision_at_record INTEGER NOT NULL CHECK (session_revision_at_record >= 1),
  ${ACTOR},
  CHECK ((supersedes_outcome_id IS NULL) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS gom_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  record_kind TEXT NOT NULL CHECK (record_kind IN (${list(EVENT_KINDS)})),
  record_id TEXT NOT NULL,
  parent_id TEXT,
  record_revision INTEGER,
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  ${ACTOR}
) STRICT;
CREATE TABLE IF NOT EXISTS gom_submissions (
  submission_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  record_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS gom_roles_active_title ON gom_roles (scope_key, normalized_title) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX IF NOT EXISTS gom_assignments_active ON gom_assignments (activity, scope_key, role_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS gom_assignments_by_scope ON gom_assignments (scope_key, activity);
CREATE INDEX IF NOT EXISTS gom_schedules_by_scope ON gom_schedules (scope_key, seq);
CREATE INDEX IF NOT EXISTS gom_sessions_by_schedule ON gom_sessions (schedule_id, seq);
CREATE INDEX IF NOT EXISTS gom_escalations_by_scope ON gom_escalations (scope_key, seq);
CREATE INDEX IF NOT EXISTS gom_actions_by_scope ON gom_actions (scope_key, seq);
CREATE INDEX IF NOT EXISTS gom_references_by_owner ON gom_references (owner_kind, owner_id, seq);
CREATE INDEX IF NOT EXISTS gom_outcomes_by_session ON gom_outcomes (session_id, seq);
CREATE INDEX IF NOT EXISTS gom_events_by_record ON gom_events (record_id, seq);
${Object.entries(HEADS).map(([t, id]) => `CREATE TRIGGER IF NOT EXISTS ${t}_identity BEFORE UPDATE ON ${t}
  WHEN NEW.${id} <> OLD.${id} OR NEW.scope_key <> OLD.scope_key OR NEW.scope_system_id IS NOT OLD.scope_system_id OR NEW.current_revision <> OLD.current_revision + 1 OR NEW.created_at <> OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'an operating-model record keeps its identity and scope and moves forward one revision at a time'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
CREATE TRIGGER IF NOT EXISTS gom_assignments_fixed BEFORE UPDATE ON gom_assignments
  WHEN NEW.activity <> OLD.activity OR NEW.role_id <> OLD.role_id OR OLD.status = 'WITHDRAWN'
  BEGIN SELECT RAISE(ABORT, 'an assignment keeps its activity and role and is read-only once withdrawn'); END;
CREATE TRIGGER IF NOT EXISTS gom_sessions_terminal BEFORE UPDATE ON gom_sessions
  WHEN OLD.status IN (${list(TERMINAL_SESSION_STATUSES)}) OR NEW.forum_id <> OLD.forum_id OR NEW.schedule_id IS NOT OLD.schedule_id OR NEW.schedule_cycle_date IS NOT OLD.schedule_cycle_date
  BEGIN SELECT RAISE(ABORT, 'a session keeps its forum and schedule cycle and is read-only once its outcome is recorded or it is cancelled'); END;
CREATE TRIGGER IF NOT EXISTS gom_escalations_terminal BEFORE UPDATE ON gom_escalations
  WHEN OLD.status = 'CLOSED_RECORDED' OR NEW.concern_type <> OLD.concern_type OR NEW.activity IS NOT OLD.activity OR NEW.session_id IS NOT OLD.session_id
  BEGIN SELECT RAISE(ABORT, 'an escalation keeps its source and is read-only once closed'); END;
CREATE TRIGGER IF NOT EXISTS gom_actions_terminal BEFORE UPDATE ON gom_actions
  WHEN OLD.status IN (${list(TERMINAL_ACTION_STATUSES)}) OR NEW.source_kind <> OLD.source_kind OR NEW.session_id IS NOT OLD.session_id OR NEW.escalation_id IS NOT OLD.escalation_id
  BEGIN SELECT RAISE(ABORT, 'a follow-up action keeps its source and is read-only once completed or cancelled'); END;
${IMMUTABLE_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
`;

// ---- entity descriptions (explicit columns; one generic writer) ------------------------------------------------
const snake = (/** @type {string} */ s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
/**
 * @typedef {{ kind: string, eventKind: string, head: string, rev: string, idCol: string, idKind: 'role' | 'assignment' | 'forum' | 'schedule' | 'session' | 'escalation' | 'action',
 *   fields: string[], json: string[], fixed: Record<string, string>, headCols: string[], cap: number }} Entity
 */
/** @type {Record<string, Entity>} */
const ENT = {
  role: { kind: 'role', eventKind: 'ROLE', head: 'gom_roles', rev: 'gom_role_revisions', idCol: 'role_id', idKind: 'role', cap: L.rolesMax,
    fields: ['title', 'category', 'customCategoryLabel', 'description', 'responsibilities', 'declaredAssignee', 'reportingLine', 'effectiveDate'], json: ['responsibilities'],
    fixed: { assignee_identity: IDENTITY_STATE, provenance: 'DECLARED_BY_UNVERIFIED_LOCAL_USER' }, headCols: ['normalized_title'] },
  assignment: { kind: 'assignment', eventKind: 'ASSIGNMENT', head: 'gom_assignments', rev: 'gom_assignment_revisions', idCol: 'assignment_id', idKind: 'assignment', cap: L.assignmentsMax,
    fields: ['raci', 'rationale', 'roleRevisionAtRecord'], json: [], fixed: { permission_effect: 'NONE' }, headCols: ['activity', 'role_id'] },
  forum: { kind: 'forum', eventKind: 'FORUM', head: 'gom_forums', rev: 'gom_forum_revisions', idCol: 'forum_id', idKind: 'forum', cap: L.forumsMax,
    fields: ['name', 'purpose', 'chairRoleId', 'participantRoleIds', 'responsibilities', 'cadence', 'escalationRoute', 'charterReference'], json: ['participantRoleIds', 'responsibilities'],
    fixed: { constitution_verified: 'NOT_VERIFIED' }, headCols: [] },
  schedule: { kind: 'schedule', eventKind: 'SCHEDULE', head: 'gom_schedules', rev: 'gom_schedule_revisions', idCol: 'schedule_id', idKind: 'schedule', cap: L.schedulesMax,
    fields: ['topic', 'cadence', 'nextReviewDate', 'declaredCoordinator'], json: [], fixed: {}, headCols: ['forum_id'] },
  session: { kind: 'session', eventKind: 'SESSION', head: 'gom_sessions', rev: 'gom_session_revisions', idCol: 'session_id', idKind: 'session', cap: L.sessionsMax,
    fields: ['title', 'scheduledDate', 'actualDate', 'declaredChair', 'participantNames', 'agendaTopics', 'discussionSummary', 'cancellationReason'], json: ['participantNames', 'agendaTopics'],
    fixed: {}, headCols: ['forum_id', 'schedule_id', 'schedule_cycle_date'] },
  escalation: { kind: 'escalation', eventKind: 'ESCALATION', head: 'gom_escalations', rev: 'gom_escalation_revisions', idCol: 'escalation_id', idKind: 'escalation', cap: L.escalationsMax,
    fields: ['concern', 'priority', 'priorityRationale', 'declaredOwner', 'targetReviewDate', 'referredTo', 'response', 'dispositionRationale'], json: [], fixed: { source_alert_effect: 'NONE' },
    headCols: ['concern_type', 'activity', 'session_id'] },
  action: { kind: 'action', eventKind: 'ACTION', head: 'gom_actions', rev: 'gom_action_revisions', idCol: 'action_id', idKind: 'action', cap: L.actionsMax,
    fields: ['description', 'declaredOwner', 'dueDate', 'statusReason', 'completionRationale'], json: [], fixed: { completion_verification: 'NOT_VALIDATED', corrective_action_effect: 'NONE' },
    headCols: ['source_kind', 'session_id', 'escalation_id'] },
};
const camel = (/** @type {string} */ s) => s.replace(/_([a-z])/g, (_m, c) => c.toUpperCase());
const nStr = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));
const parse = (/** @type {unknown} */ v, /** @type {any} */ fallback) => { if (v === null || v === undefined) return fallback; try { return JSON.parse(String(v)); } catch { return fallback; } };

/**
 * Read-only lookups of referenceable records. Each returns its owning system (NULL for enterprise / catalog records),
 * a display label, a revision / digest marker (to detect later change) and the record's own recorded state.
 */
const SOURCES = Object.freeze({
  AI_SYSTEM: { from: 'registered_ai_systems x', id: 'x.system_id', sys: 'x.system_id', label: "x.name || ' (QW11 owner: ' || x.owner || ')'", rev: "'r' || x.revision", state: 'x.lifecycle_stage' },
  CONTROL_MAPPING: { from: 'governance_control_mappings x', id: 'x.mapping_id', sys: 'x.system_id', label: "x.control_id || ' — ' || x.implementation_status", rev: "'r' || x.revision", state: 'x.applicability' },
  EVIDENCE: { from: 'evidence_records x', id: 'x.evidence_id', sys: 'x.system_id', label: 'x.title', rev: 'x.sha256', state: 'x.status' },
  GOVERNANCE_REVIEW: { from: 'governance_reviews x', id: 'x.review_id', sys: 'x.system_id', label: 'x.title', rev: "'r' || x.revision || ':' || x.status || ':' || COALESCE(x.outcome, '-')", state: "x.status || COALESCE(' / ' || x.outcome, '')" },
  GOVERNANCE_ALERT: { from: 'governance_alerts x', id: 'x.alert_id', sys: 'x.system_id', label: "x.rule_id || ': ' || x.title", rev: "'r' || x.revision", state: "x.condition_state || ' / ' || x.acknowledgment" },
  DRIFT_EVALUATION: { from: 'drift_monitoring_windows x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'Drift evaluation ' || COALESCE(x.window_start, '') || ' – ' || COALESCE(x.window_end, '')", rev: "'submitted ' || x.submitted_at", state: 'x.overall_status' },
  PERFORMANCE_EVALUATION: { from: 'performance_evaluation_windows x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'Performance evaluation ' || COALESCE(x.period_start, '') || ' – ' || COALESCE(x.period_end, '')", rev: "'submitted ' || x.submitted_at", state: 'x.overall_status' },
  LLM_RAG_EVALUATION: { from: 'llm_rag_evaluations x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'LLM / RAG evaluation ' || COALESCE(x.window_start, '') || ' – ' || COALESCE(x.window_end, '')", rev: "'submitted ' || x.submitted_at", state: 'x.overall_status' },
  AGENT_RUNTIME_EVALUATION: { from: 'agent_rt_evaluations x', id: 'x.evaluation_id', sys: 'x.system_id', label: "'Runtime evaluation of ' || x.run_id", rev: 'x.events_sha256', state: 'x.overall_outcome' },
  AI_LINEAGE_COMPONENT: { from: 'ai_lineage_components x JOIN ai_lineage_component_revisions r ON r.component_id = x.component_id AND r.revision = x.current_revision', id: 'x.component_id', sys: 'x.system_id',
    label: "x.category || ': ' || r.display_name", rev: "'r' || x.current_revision", state: 'x.component_status' },
  AI_BOM_SNAPSHOT: { from: 'ai_lineage_bom_snapshots x', id: 'x.snapshot_id', sys: 'x.system_id', label: "'AI-BOM snapshot v' || x.snapshot_version || COALESCE(' — ' || x.label, '')", rev: 'x.content_sha256', state: 'x.completeness' },
  THIRD_PARTY_SUPPLIER: { from: 'tpr_suppliers x JOIN tpr_supplier_revisions r ON r.supplier_id = x.supplier_id AND r.revision = x.current_revision', id: 'x.supplier_id', sys: 'NULL',
    label: "'Supplier ' || r.name", rev: "'r' || x.current_revision", state: 'x.relationship_status' },
  THIRD_PARTY_DEPENDENCY: { from: 'tpr_dependencies x JOIN tpr_dependency_revisions r ON r.dependency_id = x.dependency_id AND r.revision = x.current_revision', id: 'x.dependency_id', sys: 'x.system_id',
    label: "'Supplier dependency ' || x.supplier_id || ' — ' || r.purpose", rev: "'r' || x.current_revision", state: 'x.dependency_status' },
  THIRD_PARTY_ASSESSMENT: { from: 'tpr_assessments x', id: 'x.assessment_id', sys: 'x.system_id', label: "'Supplier assessment for ' || x.dependency_id", rev: "'r' || x.current_revision", state: 'NULL' },
  REGULATORY_APPLICABILITY: { from: 'rcw_applicability x JOIN rcw_requirements q ON q.requirement_id = x.requirement_id JOIN rcw_applicability_revisions r ON r.assessment_id = x.assessment_id AND r.revision = x.current_revision',
    id: 'x.assessment_id', sys: 'x.system_id', label: "'Applicability: ' || q.requirement_key", rev: "'r' || x.current_revision", state: 'r.disposition' },
  REGULATORY_REQUIREMENT: { from: 'rcw_requirements x JOIN rcw_requirement_revisions r ON r.requirement_id = x.requirement_id AND r.revision = x.current_revision', id: 'x.requirement_id', sys: 'NULL',
    label: "x.requirement_key || ' — ' || r.section_reference", rev: "x.edition_id || ':r' || x.current_revision", state: 'r.reference_state' },
  INCIDENT: { from: 'inc_incidents x JOIN inc_incident_revisions r ON r.incident_id = x.incident_id AND r.revision = x.current_revision', id: 'x.incident_id', sys: 'x.system_id',
    label: "'Incident: ' || r.title", rev: "'r' || x.current_revision", state: "x.status || ' / severity ' || r.severity" },
  INCIDENT_ACTION: { from: 'inc_actions x JOIN inc_incidents i ON i.incident_id = x.incident_id JOIN inc_action_revisions r ON r.action_id = x.action_id AND r.revision = x.current_revision', id: 'x.action_id',
    sys: 'i.system_id', label: "'Incident action (' || r.action_type || ') of ' || x.incident_id || ': ' || substr(r.description, 1, 80)", rev: "'r' || x.current_revision", state: 'x.status' },
  GOM_SCHEDULE: { from: 'gom_schedules x JOIN gom_schedule_revisions r ON r.schedule_id = x.schedule_id AND r.revision = x.current_revision', id: 'x.schedule_id', sys: 'x.scope_system_id',
    label: "'Oversight schedule: ' || r.topic", rev: "'r' || x.current_revision", state: 'x.status' },
  GOM_SESSION: { from: 'gom_sessions x JOIN gom_session_revisions r ON r.session_id = x.session_id AND r.revision = x.current_revision', id: 'x.session_id', sys: 'x.scope_system_id',
    label: "'Oversight session: ' || r.title", rev: "'r' || x.current_revision", state: 'x.status' },
  GOM_ACTION: { from: 'gom_actions x JOIN gom_action_revisions r ON r.action_id = x.action_id AND r.revision = x.current_revision', id: 'x.action_id', sys: 'x.scope_system_id',
    label: "'Follow-up action: ' || substr(r.description, 1, 80)", rev: "'r' || x.current_revision", state: 'x.status' },
});
const srcSelect = (/** @type {{ id: string, sys: string, label: string, rev: string, state: string }} */ s) => `SELECT ${s.id} AS id, ${s.sys} AS system_id, ${s.label} AS label, ${s.rev} AS rev, ${s.state} AS state`;

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 *   options?: { today?: () => string, idSource?: () => string },
 * }} deps
 */
export function createOperatingModelOps({ getDb, isAvailable, rollback, StoreError, options }) {
  /** @type {Record<string, string>} */
  const SQL = {
    system: 'SELECT system_id, name, owner, lifecycle_stage, revision FROM registered_ai_systems WHERE system_id = ?',
    systemsIn: "SELECT system_id, name, owner, lifecycle_stage, revision FROM registered_ai_systems WHERE system_id IN (SELECT value FROM json_each(?)) ORDER BY seq LIMIT ?",
    submission: 'SELECT kind, fingerprint, record_id FROM gom_submissions WHERE submission_key = ?',
    submissionInsert: 'INSERT INTO gom_submissions (submission_key, kind, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?)',
    eventInsert: "INSERT INTO gom_events (record_kind, record_id, parent_id, record_revision, event_type, summary, scope_key, declared_actor, recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')",
    eventsFor: 'SELECT seq, record_kind, record_id, parent_id, record_revision, event_type, summary, scope_key, declared_actor, recorded_at FROM gom_events WHERE record_id = ? OR parent_id = ? ORDER BY seq LIMIT ?',
    eventsPage: 'SELECT seq, record_kind, record_id, parent_id, record_revision, event_type, summary, scope_key, declared_actor, recorded_at FROM gom_events ORDER BY seq DESC LIMIT ? OFFSET ?',
    eventsAll: 'SELECT seq, record_kind, record_id, parent_id, record_revision, event_type, summary, scope_key, declared_actor, recorded_at FROM gom_events ORDER BY seq LIMIT ?',
    eventCount: 'SELECT COUNT(*) AS n FROM gom_events',
    refInsert: `INSERT INTO gom_references (reference_id, owner_kind, owner_id, source_type, source_id, source_system_id, source_label_at_link, source_revision_at_link, source_state_at_link, agenda_topic,
      reason, owner_revision_at_link, source_effect, declared_actor, recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONE', ?, ?, NULL, 'unverified')`,
    refsFor: 'SELECT * FROM gom_references WHERE owner_kind = ? AND owner_id = ? ORDER BY seq LIMIT ?',
    refsAll: 'SELECT * FROM gom_references ORDER BY seq LIMIT ?',
    refById: 'SELECT * FROM gom_references WHERE reference_id = ?',
    refCount: 'SELECT COUNT(*) AS n FROM gom_references WHERE owner_kind = ? AND owner_id = ?',
    refDuplicate: 'SELECT reference_id FROM gom_references WHERE owner_kind = ? AND owner_id = ? AND source_type = ? AND source_id = ?',
    outcomeInsert: `INSERT INTO gom_outcomes (outcome_id, session_id, outcome_type, subject_reference_id, rationale, declared_decision_owner, owner_identity, supporting_reference, supersedes_outcome_id, change_reason,
      authorization_effect, approval_status, session_revision_at_record, declared_actor, recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, '${IDENTITY_STATE}', ?, ?, ?, 'NONE', 'NOT_AN_APPROVAL', ?, ?, ?, NULL, 'unverified')`,
    outcomesFor: 'SELECT o.*, (SELECT s.outcome_id FROM gom_outcomes s WHERE s.supersedes_outcome_id = o.outcome_id) AS superseded_by FROM gom_outcomes o WHERE o.session_id = ? ORDER BY o.seq LIMIT ?',
    outcomesAll: 'SELECT o.*, (SELECT s.outcome_id FROM gom_outcomes s WHERE s.supersedes_outcome_id = o.outcome_id) AS superseded_by FROM gom_outcomes o ORDER BY o.seq LIMIT ?',
    outcomeById: 'SELECT o.*, (SELECT s.outcome_id FROM gom_outcomes s WHERE s.supersedes_outcome_id = o.outcome_id) AS superseded_by FROM gom_outcomes o WHERE o.outcome_id = ?',
    sessionsForSchedule: 'SELECT session_id, status, schedule_cycle_date FROM gom_sessions WHERE schedule_id = ? ORDER BY seq LIMIT ?',
    sessionsWithSchedule: 'SELECT schedule_id, status, schedule_cycle_date FROM gom_sessions WHERE schedule_id IS NOT NULL ORDER BY seq LIMIT ?',
    scopesInUse: "SELECT scope_key FROM (SELECT scope_key FROM gom_roles WHERE scope_key <> 'ENTERPRISE' UNION SELECT scope_key FROM gom_assignments WHERE scope_key <> 'ENTERPRISE') ORDER BY scope_key LIMIT ?",
    alertActive: "SELECT 1 AS present FROM governance_alerts WHERE correlation_key = ? AND condition_state = 'ACTIVE'",
    ...Object.fromEntries(Object.entries(SOURCES).flatMap(([k, s]) => [
      [`src_${k}`, `${srcSelect(s)} FROM ${s.from} WHERE ${s.id} = ?`],
      [`cand_${k}`, s.sys === 'NULL' ? `${srcSelect(s)} FROM ${s.from} ORDER BY x.seq DESC LIMIT ?` : `${srcSelect(s)} FROM ${s.from} WHERE (? IS NULL OR ${s.sys} = ?) ORDER BY x.seq DESC LIMIT ?`],
    ])),
    ...Object.fromEntries(Object.values(ENT).flatMap((e) => {
      const revCols = ['revision', 'event_type', 'status', 'change_reason', 'declared_actor', 'recorded_at', ...e.fields.map(snake), ...Object.keys(e.fixed)];
      const cur = `SELECT h.${e.idCol}, h.status AS head_status, h.current_revision, h.created_at, h.updated_at, h.scope_system_id, h.scope_key${e.headCols.map((c) => `, h.${c}`).join('')}, ${revCols.map((c) => `v.${c}`).join(', ')}
        FROM ${e.head} h JOIN ${e.rev} v ON v.${e.idCol} = h.${e.idCol} AND v.revision = h.current_revision`;
      return [
        [`${e.kind}_current`, `${cur} WHERE h.${e.idCol} = ?`],
        [`${e.kind}_all`, `${cur} ORDER BY h.seq LIMIT ?`],
        [`${e.kind}_page`, `${cur} WHERE (? IS NULL OR h.status = ?) AND (? IS NULL OR h.scope_key = ?) ORDER BY h.seq DESC LIMIT ? OFFSET ?`],
        [`${e.kind}_pageCount`, `SELECT COUNT(*) AS n FROM ${e.head} h WHERE (? IS NULL OR h.status = ?) AND (? IS NULL OR h.scope_key = ?)`],
        [`${e.kind}_count`, `SELECT COUNT(*) AS n FROM ${e.head}`],
        [`${e.kind}_history`, `SELECT ${e.idCol}, ${revCols.join(', ')} FROM ${e.rev} WHERE ${e.idCol} = ? ORDER BY revision LIMIT ?`],
        [`${e.kind}_revCount`, `SELECT COUNT(*) AS n FROM ${e.rev} WHERE ${e.idCol} = ?`],
        [`${e.kind}_bump`, `UPDATE ${e.head} SET status = ?, current_revision = ?, updated_at = ? WHERE ${e.idCol} = ? AND current_revision = ?`],
        [`${e.kind}_revInsert`, `INSERT INTO ${e.rev} (${e.idCol}, ${revCols.join(', ')}, recorded_by, actor_verification) VALUES (?, ${revCols.map(() => '?').join(', ')}, NULL, 'unverified')`],
      ];
    })),
    role_insert: 'INSERT INTO gom_roles (role_id, status, current_revision, created_at, updated_at, normalized_title, scope_system_id, scope_key) VALUES (?, ?, 1, ?, ?, ?, ?, ?)',
    role_activeTitle: "SELECT role_id FROM gom_roles WHERE scope_key = ? AND normalized_title = ? AND status = 'ACTIVE'",
    role_retitle: 'UPDATE gom_roles SET normalized_title = ?, status = ?, current_revision = ?, updated_at = ? WHERE role_id = ? AND current_revision = ?',
    assignment_insert: 'INSERT INTO gom_assignments (assignment_id, status, current_revision, created_at, updated_at, activity, role_id, scope_system_id, scope_key) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)',
    assignment_active: "SELECT assignment_id FROM gom_assignments WHERE activity = ? AND scope_key = ? AND role_id = ? AND status = 'ACTIVE'",
    assignment_scope: "SELECT h.assignment_id, h.activity, h.scope_key, h.role_id, v.raci, h.current_revision AS revision FROM gom_assignments h JOIN gom_assignment_revisions v ON v.assignment_id = h.assignment_id AND v.revision = h.current_revision WHERE h.status = 'ACTIVE' AND (? IS NULL OR h.scope_key = ?) ORDER BY h.seq LIMIT ?",
    forum_insert: 'INSERT INTO gom_forums (forum_id, status, current_revision, created_at, updated_at, scope_system_id, scope_key) VALUES (?, ?, 1, ?, ?, ?, ?)',
    schedule_insert: 'INSERT INTO gom_schedules (schedule_id, status, current_revision, created_at, updated_at, forum_id, scope_system_id, scope_key) VALUES (?, ?, 1, ?, ?, ?, ?, ?)',
    session_insert: 'INSERT INTO gom_sessions (session_id, status, current_revision, created_at, updated_at, forum_id, schedule_id, schedule_cycle_date, scope_system_id, scope_key) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)',
    escalation_insert: 'INSERT INTO gom_escalations (escalation_id, status, current_revision, created_at, updated_at, concern_type, activity, session_id, scope_system_id, scope_key) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)',
    action_insert: 'INSERT INTO gom_actions (action_id, status, current_revision, created_at, updated_at, source_kind, session_id, escalation_id, scope_system_id, scope_key) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)',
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
  /** @param {{ submissionKey: string, fingerprint: string, kind: string, body: () => Record<string, any> }} m */
  const mutate = ({ submissionKey, fingerprint, kind, body }) => {
    const db = ready();
    try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
    try {
      const prior = /** @type {any} */ (st().submission.get(submissionKey));
      if (prior) {
        rollback();
        if (prior.fingerprint !== fingerprint || prior.kind !== kind) return { outcome: 'submission-conflict' };
        return { outcome: 'replayed', subjectId: String(prior.record_id) };
      }
      const r = body();
      if (!r.subjectId) { rollback(); return r; }
      st().submissionInsert.run(submissionKey, kind, fingerprint, r.subjectId, r.at);
      db.exec('COMMIT');
      const rest = { ...r };
      delete rest.at;
      return rest;
    } catch (e) {
      if (e instanceof Error && /UNIQUE constraint failed: gom_roles\.scope_key/.test(e.message)) { rollback(); return { outcome: 'duplicate-role' }; }
      if (e instanceof Error && /UNIQUE constraint failed: gom_assignments\.activity/.test(e.message)) { rollback(); return { outcome: 'duplicate-assignment' }; }
      return fail(e);
    }
  };

  // ---- record mapping ------------------------------------------------------------------------------------------
  /** @param {Entity} e @param {any} v @returns {any} */
  const record = (e, v) => {
    /** @type {Record<string, any>} */
    const out = { [camel(e.idCol)]: String(v[e.idCol]), revision: Number(v.revision), currentRevision: Number(v.current_revision ?? v.revision), status: String(v.status), eventType: String(v.event_type),
      changeReason: nStr(v.change_reason), declaredActor: String(v.declared_actor), actorIdentity: IDENTITY_STATE, recordedAt: String(v.recorded_at) };
    if ('scope_key' in v) Object.assign(out, { scopeKind: v.scope_system_id ? 'AI_SYSTEM' : 'ENTERPRISE', scopeSystemId: nStr(v.scope_system_id), scopeKey: String(v.scope_key), createdAt: String(v.created_at), updatedAt: String(v.updated_at) });
    for (const c of e.headCols) if (c in v && c !== 'normalized_title') out[camel(c)] = nStr(v[c]);
    for (const f of e.fields) { const raw = v[snake(f)]; out[f] = e.json.includes(f) ? parse(raw, []) : f === 'roleRevisionAtRecord' ? Number(raw) : nStr(raw); }
    for (const [c, val] of Object.entries(e.fixed)) out[camel(c)] = val;
    if (e.kind === 'action' && 'source_kind' in v) out.sourceId = out.sessionId ?? out.escalationId;
    return out;
  };
  /** @param {string} kind @param {string} id */
  const current = (kind, id) => { const e = ENT[kind]; const v = st()[`${kind}_current`].get(id); return v ? record(e, v) : null; };
  /** @param {string} kind */
  const allCurrent = (kind) => all(`${kind}_all`, ENT[kind].cap).map((v) => record(ENT[kind], v));
  /** @param {string} kind @param {string} id */
  const history = (kind, id) => {
    // Each historical revision carries the record's fixed identity (scope, creation time, fixed head columns) and the
    // current revision number, so it is self-describing; only revisable fields vary between revisions.
    const head = current(kind, id);
    const fixed = head ? Object.fromEntries(['scopeKind', 'scopeSystemId', 'scopeKey', 'createdAt', 'currentRevision', ...ENT[kind].headCols.filter((c) => c !== 'normalized_title').map(camel),
      ...(kind === 'action' ? ['sourceId'] : [])].map((k) => [k, head[k]])) : {};
    return all(`${kind}_history`, L.revisionsPerRecordMax, id).map((v) => ({ ...record(ENT[kind], v), ...fixed }));
  };
  /** @param {any} r @param {string | null} [ownerScope] */
  const referenceRecord = (r, ownerScope) => {
    const live = /** @type {any} */ (st()[`src_${r.source_type}`].get(String(r.source_id))) ?? null;
    const liveRevision = live ? String(live.rev) : null;
    return { referenceId: String(r.reference_id), ownerKind: String(r.owner_kind), ownerId: String(r.owner_id), sourceType: String(r.source_type), sourceId: String(r.source_id),
      sourceModule: REFERENCE_TYPES[/** @type {keyof typeof REFERENCE_TYPES} */ (r.source_type)].module, sourceSystemId: nStr(r.source_system_id), sourceLabelAtLink: String(r.source_label_at_link),
      sourceRevisionAtLink: String(r.source_revision_at_link), sourceStateAtLink: nStr(r.source_state_at_link), agendaTopic: nStr(r.agenda_topic), reason: String(r.reason),
      ownerRevisionAtLink: Number(r.owner_revision_at_link), declaredActor: String(r.declared_actor), recordedAt: String(r.recorded_at), sourceEffect: 'NONE',
      liveState: !live ? 'NOT_FOUND' : liveRevision === String(r.source_revision_at_link) ? 'AVAILABLE' : 'CHANGED_SINCE_LINK', liveLabel: live ? String(live.label) : null,
      liveRevision, liveRecordState: live ? nStr(live.state) : null, changedSinceLink: !!live && liveRevision !== String(r.source_revision_at_link), ...(ownerScope !== undefined ? { ownerScope } : {}) };
  };
  /** @param {any} o */
  const outcomeRecord = (o) => ({ outcomeId: String(o.outcome_id), sessionId: String(o.session_id), outcomeType: String(o.outcome_type), subjectReferenceId: nStr(o.subject_reference_id),
    rationale: String(o.rationale), declaredDecisionOwner: String(o.declared_decision_owner), ownerIdentity: IDENTITY_STATE, supportingReference: nStr(o.supporting_reference),
    supersedesOutcomeId: nStr(o.supersedes_outcome_id), supersededBy: nStr(o.superseded_by), superseded: !!o.superseded_by, changeReason: nStr(o.change_reason), authorizationEffect: 'NONE',
    approvalStatus: 'NOT_AN_APPROVAL', sessionRevisionAtRecord: Number(o.session_revision_at_record), declaredActor: String(o.declared_actor), recordedAt: String(o.recorded_at) });
  /** @param {any} e */
  const eventRecord = (e) => ({ seq: Number(e.seq), recordKind: String(e.record_kind), recordId: String(e.record_id), parentId: nStr(e.parent_id), recordRevision: e.record_revision === null ? null : Number(e.record_revision),
    eventType: String(e.event_type), summary: String(e.summary), scopeKey: String(e.scope_key), declaredActor: String(e.declared_actor), actorIdentity: IDENTITY_STATE, recordedAt: String(e.recorded_at) });

  // ---- write helpers -------------------------------------------------------------------------------------------
  /** @param {string} kind @param {string} id @param {number} revision @param {string} eventType @param {string} status @param {Record<string, any>} data @param {string | null} reason @param {string} actor @param {string} at */
  const insertRevision = (kind, id, revision, eventType, status, data, reason, actor, at) => {
    const e = ENT[kind];
    st()[`${kind}_revInsert`].run(id, revision, eventType, status, reason, actor, at, ...e.fields.map((f) => (e.json.includes(f) ? JSON.stringify(data[f] ?? []) : data[f] ?? null)), ...Object.values(e.fixed));
  };
  /** @param {string} kind @param {string} recordId @param {string | null} parentId @param {number | null} rev @param {string} type @param {string} summary @param {string} scope @param {string} actor @param {string} at */
  const event = (kind, recordId, parentId, rev, type, summary, scope, actor, at) => st().eventInsert.run(ENT[kind]?.eventKind ?? kind, recordId, parentId, rev, type, summary.slice(0, 600), scope, actor, at);
  /** Scope check of a NEW record: the system exists and is not retired. @param {string | null} systemId */
  const scopeRefusal = (systemId) => {
    if (systemId === null) return null;
    const s = /** @type {any} */ (st().system.get(systemId));
    if (!s) return { outcome: 'system-not-found' };
    if (s.lifecycle_stage === 'RETIRED') return { outcome: 'system-retired' };
    return null;
  };
  /** A role usable in `scope` (ACTIVE, and enterprise-wide or the same AI system). @param {string} roleId @param {string | null} scope */
  const usableRole = (roleId, scope) => {
    const r = current('role', roleId);
    if (!r || r.status !== 'ACTIVE') return { refusal: { outcome: 'role-not-active', fieldErrors: { roleId: `Role ${roleId} is not an existing ACTIVE role.` } } };
    if (r.scopeSystemId && r.scopeSystemId !== scope) return { refusal: { outcome: 'role-scope-mismatch', fieldErrors: { roleId: `Role ${roleId} is scoped to ${r.scopeSystemId}.` } } };
    return { role: r };
  };
  /**
   * Validate one reference against a record scope. AI-system-scoped records may only reference records of that same
   * system (or enterprise / catalog records). @param {string} sourceType @param {string} sourceId @param {string | null} scope
   */
  const resolveSource = (sourceType, sourceId, scope) => {
    const row = /** @type {any} */ (st()[`src_${sourceType}`].get(sourceId));
    if (!row) return { refusal: { outcome: 'source-not-found', fieldErrors: { sourceId: `${sourceType} ${sourceId} does not exist.` } } };
    const sys = nStr(row.system_id);
    if (scope && sys && sys !== scope) return { refusal: { outcome: 'source-out-of-scope', fieldErrors: { sourceId: `${sourceType} ${sourceId} belongs to ${sys}, not ${scope}.` } } };
    return { row, sys };
  };
  /** @param {string} ownerKind @param {string} ownerId @param {number} ownerRevision @param {{ sourceType: string, sourceId: string, agendaTopic?: string | null, reason: string }} d @param {string | null} scope @param {string} actor @param {string} at */
  const addReference = (ownerKind, ownerId, ownerRevision, d, scope, actor, at) => {
    const src = resolveSource(d.sourceType, d.sourceId, scope); if (src.refusal) return src;
    if (st().refDuplicate.get(ownerKind, ownerId, d.sourceType, d.sourceId)) return { refusal: { outcome: 'duplicate-reference' } };
    if (n(st().refCount.get(ownerKind, ownerId)) >= L.referencesPerOwnerMax) return { refusal: { outcome: 'capacity' } };
    const id = generateId('reference', newId);
    st().refInsert.run(id, ownerKind, ownerId, d.sourceType, d.sourceId, src.sys, String(src.row.label).slice(0, 300), String(src.row.rev), nStr(src.row.state), d.agendaTopic ?? null, d.reason, ownerRevision, actor, at);
    event('REFERENCE', id, ownerId, null, 'REFERENCE_RECORDED', `${d.sourceType} ${d.sourceId} referenced (pinned ${src.row.rev}; read-only — the source record is not changed).`, scopeKey(scope), actor, at);
    return { referenceId: id };
  };
  /** Per-record revision cap. @param {string} kind @param {string} id */
  const revisionsFull = (kind, id) => n(st()[`${kind}_revCount`].get(id)) >= L.revisionsPerRecordMax;
  /** @param {Entity} e @param {Record<string, any>} r */
  const dataOf = (e, r) => Object.fromEntries(e.fields.map((f) => [f, r[f] ?? (e.json.includes(f) ? [] : null)]));

  /**
   * Generic revision of a versioned record: stale / terminal / no-change checks, merged-state validation, one new
   * revision row, head bump and an event — all inside the caller's transaction.
   * @param {{ kind: string, id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, at: string,
   *   terminal?: (cur: Record<string, any>) => Record<string, any> | null, check?: (merged: Record<string, any>, cur: Record<string, any>, nextStatus: string) => Record<string, any> | null,
   *   summary?: (cur: Record<string, any>, nextStatus: string, changed: string[]) => string }} x
   */
  const revise = ({ kind, id, changes, expectedRevision, changeReason, declaredActor, at, terminal, check, summary }) => {
    const e = ENT[kind];
    const cur = current(kind, id);
    if (!cur) return { outcome: 'not-found' };
    const t = terminal ? terminal(cur) : null; if (t) return t;
    if (cur.currentRevision !== expectedRevision) return { outcome: 'stale', currentRevision: cur.currentRevision };
    const { status: requestedStatus, ...fieldChanges } = changes;
    const nextStatus = requestedStatus ?? cur.status;
    const merged = { ...dataOf(e, cur), ...fieldChanges };
    const changed = e.fields.filter((f) => canonicalJson(merged[f] ?? null) !== canonicalJson(cur[f] ?? null));
    if (!changed.length && nextStatus === cur.status) return { outcome: 'no-change' };
    const bad = check ? check(merged, cur, nextStatus) : null; if (bad) return bad;
    if (revisionsFull(kind, id)) return { outcome: 'capacity' };
    const rev = cur.currentRevision + 1;
    const eventType = nextStatus !== cur.status ? 'STATUS_CHANGED' : 'REVISED';
    insertRevision(kind, id, rev, eventType, nextStatus, merged, changeReason, declaredActor, at);
    if (kind === 'role') {
      if (Number(st().role_retitle.run(normalizeKey(merged.title), nextStatus, rev, at, id, cur.currentRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
    } else if (Number(st()[`${kind}_bump`].run(nextStatus, rev, at, id, cur.currentRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
    const text = summary ? summary(cur, nextStatus, changed) : `${e.eventKind.toLowerCase()} revised (${[...changed, ...(nextStatus !== cur.status ? [`status ${cur.status} → ${nextStatus}`] : [])].join(', ')}).`;
    event(kind, id, null, rev, eventType, text, cur.scopeKey, declaredActor, at);
    return { outcome: 'recorded', subjectId: id, at };
  };
  /** Transition check shared by sessions, escalations and actions. @param {'session' | 'escalation' | 'action'} kind @param {Record<string, any>} merged @param {Record<string, any>} cur @param {string} next @param {Record<string, any>} [facts] */
  const transitionCheck = (kind, merged, cur, next, facts) => {
    if (next === cur.status) return null;
    if (!allowedTransitions(kind, cur.status).includes(next)) return { outcome: 'invalid-transition', allowed: allowedTransitions(kind, cur.status) };
    const unmet = transitionPrerequisites(kind, next, merged, facts);
    return unmet.length ? { outcome: 'transition-prerequisite', unmet } : null;
  };

  // ---- reads ---------------------------------------------------------------------------------------------------
  /** Everything the overview, metrics, monitoring and export need (bounded; any overflow ⇒ unavailable). @param {string} asOf */
  const snapshot = (asOf) => {
    const roles = allCurrent('role'), assignments = allCurrent('assignment'), forums = allCurrent('forum'), schedulesRaw = allCurrent('schedule'), sessions = allCurrent('session'),
      escalations = allCurrent('escalation'), actions = allCurrent('action');
    const scheduled = all('sessionsWithSchedule', L.sessionsMax);
    const schedules = schedulesRaw.map((s) => ({ ...s, dueState: scheduleDueState(s, scheduled.filter((x) => x.schedule_id === s.scheduleId).map((x) => ({ status: String(x.status), scheduleCycleDate: nStr(x.schedule_cycle_date) })), asOf) }));
    const outcomes = all('outcomesAll', L.sessionsMax * L.outcomesPerSessionMax).map(outcomeRecord);
    const scopeKeys = ['ENTERPRISE', ...all('scopesInUse', L.rolesMax + L.assignmentsMax).map((r) => String(r.scope_key)).sort()];
    const systems = all('systemsIn', L.rolesMax + L.assignmentsMax, JSON.stringify(scopeKeys.slice(1))).map((s) => ({ systemId: String(s.system_id), name: String(s.name), owner: String(s.owner), lifecycleStage: String(s.lifecycle_stage) }));
    if (systems.length !== scopeKeys.length - 1) throw new StoreError('UNAVAILABLE');
    const roleMap = new Map(roles.map((r) => [r.roleId, { roleId: r.roleId, title: r.title, status: r.status, declaredAssignee: r.declaredAssignee }]));
    const activeAssignments = assignments.filter((a) => a.status === 'ACTIVE').map((a) => ({ assignmentId: a.assignmentId, activity: a.activity, scopeKey: a.scopeKey, roleId: a.roleId, raci: a.raci, revision: a.currentRevision }));
    const cells = accountabilityMatrix({ scopes: scopeKeys, roles: roleMap, assignments: activeAssignments });
    const ownership = ownershipComparison(systems, cells);
    return { roles, assignments, forums, schedules, sessions, outcomes, escalations, actions, cells, ownership, systems, scopeKeys,
      actionsWithDue: actions.map((a) => ({ ...a, dueState: actionDueState(a, asOf) })), escalationsWithDue: escalations.map((x) => ({ ...x, dueState: escalationDueState(x, asOf) })) };
  };

  const ops = {
    /** @param {{ asOf: string }} q */
    gomOverview({ asOf }) {
      return read(() => {
        const s = snapshot(asOf);
        const metrics = operatingMetrics({ asOf, roles: s.roles, cells: s.cells, ownership: s.ownership, forums: s.forums, schedules: s.schedules, sessions: s.sessions, outcomes: s.outcomes,
          escalations: s.escalations, actions: s.actions, sourcesAvailable: true });
        return { asOf, metrics, matrix: { scopes: s.scopeKeys.map((k) => ({ scopeKey: k, systemName: s.systems.find((x) => x.systemId === k)?.name ?? null })), cells: s.cells }, ownership: s.ownership,
          schedules: s.schedules.map((x) => ({ scheduleId: x.scheduleId, topic: x.topic, forumId: x.forumId, scopeKey: x.scopeKey, nextReviewDate: x.nextReviewDate, cadence: x.cadence, status: x.status, dueState: x.dueState })),
          overdueActions: s.actionsWithDue.filter((a) => a.dueState === 'OVERDUE').map((a) => ({ actionId: a.actionId, description: a.description, dueDate: a.dueDate, declaredOwner: a.declaredOwner, scopeKey: a.scopeKey, status: a.status })),
          escalationsPastTarget: s.escalationsWithDue.filter((x) => x.dueState === 'PAST_TARGET').map((x) => ({ escalationId: x.escalationId, concernType: x.concernType, targetReviewDate: x.targetReviewDate, scopeKey: x.scopeKey, status: x.status })),
          counts: { roles: s.roles.length, assignments: s.assignments.length, forums: s.forums.length, schedules: s.schedules.length, sessions: s.sessions.length, outcomes: s.outcomes.length,
            escalations: s.escalations.length, actions: s.actions.length } };
      });
    },
    /** @param {{ kind: string, limit: number, offset: number, status: string | null, scope: string | null, asOf: string }} q */
    gomList({ kind, limit, offset, status, scope, asOf }) {
      return read(() => {
        const rows = st()[`${kind}_page`].all(status, status, scope, scope, limit, offset).map((v) => record(ENT[kind], v));
        const total = n(st()[`${kind}_pageCount`].get(status, status, scope, scope));
        const items = rows.map((r) => {
          if (kind === 'schedule') return { ...r, dueState: scheduleDueState(r, all('sessionsForSchedule', L.sessionsMax, r.scheduleId).map((x) => ({ status: String(x.status), scheduleCycleDate: nStr(x.schedule_cycle_date) })), asOf) };
          if (kind === 'action') return { ...r, dueState: actionDueState(r, asOf) };
          if (kind === 'escalation') return { ...r, dueState: escalationDueState(r, asOf), sourceReference: (all('refsFor', L.referencesPerOwnerMax, 'ESCALATION', r.escalationId).map((x) => referenceRecord(x))[0]) ?? null };
          return r;
        });
        return { items, total, limit, offset, nextOffset: offset + items.length < total ? offset + items.length : null, asOf };
      });
    },
    /** @param {{ kind: string, id: string, asOf: string }} q */
    gomDetail({ kind, id, asOf }) {
      return read(() => {
        const cur = current(kind, id);
        if (!cur) return null;
        const ownerKind = { schedule: 'SCHEDULE', session: 'SESSION', escalation: 'ESCALATION', action: 'ACTION' }[kind];
        const references = ownerKind ? all('refsFor', L.referencesPerOwnerMax, ownerKind, id).map((r) => referenceRecord(r)) : [];
        /** @type {Record<string, any>} */
        const extra = {};
        if (kind === 'session') {
          extra.outcomes = all('outcomesFor', L.outcomesPerSessionMax, id).map(outcomeRecord);
          extra.allowedTransitions = allowedTransitions('session', cur.status);
          extra.actions = allCurrent('action').filter((a) => a.sessionId === id).map((a) => ({ ...a, dueState: actionDueState(a, asOf) }));
        }
        if (kind === 'schedule') { const sessions = all('sessionsForSchedule', L.sessionsMax, id); extra.dueState = scheduleDueState(cur, sessions.map((x) => ({ status: String(x.status), scheduleCycleDate: nStr(x.schedule_cycle_date) })), asOf); extra.sessionIds = sessions.map((x) => String(x.session_id)); }
        if (kind === 'escalation') { extra.dueState = escalationDueState(cur, asOf); extra.allowedTransitions = allowedTransitions('escalation', cur.status); extra.actions = allCurrent('action').filter((a) => a.escalationId === id).map((a) => ({ ...a, dueState: actionDueState(a, asOf) })); }
        if (kind === 'action') { extra.dueState = actionDueState(cur, asOf); extra.allowedTransitions = allowedTransitions('action', cur.status); }
        if (kind === 'role') extra.assignments = allCurrent('assignment').filter((a) => a.roleId === id);
        if (kind === 'assignment') { const r = current('role', cur.roleId); extra.role = r ? { roleId: r.roleId, title: r.title, status: r.status, declaredAssignee: r.declaredAssignee, currentRevision: r.currentRevision } : null; }
        const events = all('eventsFor', L.revisionsPerRecordMax * 4, id, id).map(eventRecord);
        return { record: cur, history: history(kind, id), references, events, asOf, ...extra };
      });
    },
    /** Reference candidates (most recent first) for a scope. @param {{ scopeSystemId: string | null }} q */
    gomCandidates({ scopeSystemId }) {
      return read(() => Object.fromEntries(Object.entries(SOURCES).map(([k, s]) => {
        const rows = /** @type {any[]} */ (s.sys === 'NULL' ? st()[`cand_${k}`].all(L.candidatesPerTypeMax) : st()[`cand_${k}`].all(scopeSystemId, scopeSystemId, L.candidatesPerTypeMax));
        return [k, rows.map((r) => ({ sourceId: String(r.id), systemId: nStr(r.system_id), label: String(r.label), revision: String(r.rev), state: nStr(r.state) }))];
      })));
    },
    /** @param {{ limit: number, offset: number }} q */
    gomEvents({ limit, offset }) { return read(() => ({ events: st().eventsPage.all(limit, offset).map(eventRecord), total: n(st().eventCount.get()), limit, offset })); },
    /** @param {{ asOf: string }} q */
    gomExportData({ asOf }) {
      return read(() => {
        const s = snapshot(asOf);
        const hist = (/** @type {string} */ kind, /** @type {Array<Record<string, any>>} */ xs) => xs.map((r) => ({ ...r, history: history(kind, r[camel(ENT[kind].idCol)]) }));
        const events = all('eventsAll', L.eventsMax).map(eventRecord);
        const references = all('refsAll', L.referencesPerOwnerMax * (L.schedulesMax + L.sessionsMax + L.escalationsMax + L.actionsMax)).map((r) => referenceRecord(r));
        const metrics = operatingMetrics({ asOf, roles: s.roles, cells: s.cells, ownership: s.ownership, forums: s.forums, schedules: s.schedules, sessions: s.sessions, outcomes: s.outcomes,
          escalations: s.escalations, actions: s.actions, sourcesAvailable: true });
        return { asOf, metrics, matrix: s.cells, ownership: s.ownership, roles: hist('role', s.roles), assignments: hist('assignment', s.assignments), forums: hist('forum', s.forums),
          schedules: hist('schedule', s.schedules), sessions: hist('session', s.sessions), outcomes: s.outcomes, escalations: hist('escalation', s.escalationsWithDue), actions: hist('action', s.actionsWithDue),
          references, events };
      });
    },

    // ---- writes -------------------------------------------------------------------------------------------------
    /** @param {{ definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomCreateRole({ definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: 'create-role', body: () => {
        const sr = scopeRefusal(d.scopeSystemId); if (sr) return sr;
        if (n(st().role_count.get()) >= L.rolesMax) return { outcome: 'capacity' };
        const key = scopeKey(d.scopeSystemId);
        const dup = /** @type {any} */ (st().role_activeTitle.get(key, normalizeKey(d.title)));
        if (dup) return { outcome: 'duplicate-role', existingId: String(dup.role_id) };
        const id = generateId('role', newId);
        st().role_insert.run(id, 'ACTIVE', at, at, normalizeKey(d.title), d.scopeSystemId, key);
        insertRevision('role', id, 1, 'RECORDED', 'ACTIVE', d, null, declaredActor, at);
        event('role', id, null, 1, 'RECORDED', `Role “${d.title}” (${d.category}) recorded for ${key}; assignee ${d.declaredAssignee ?? 'not declared'} — declared, identity unverified.`, key, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomReviseRole({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `revise-role:${id}`, body: () => revise({ kind: 'role', id, changes, expectedRevision, changeReason, declaredActor, at,
        check: (m, cur, next) => {
          const ce = roleCategoryError(/** @type {any} */ (m)); if (ce) return { outcome: 'invalid', fieldErrors: { customCategoryLabel: ce } };
          if (next === 'ACTIVE' && (normalizeKey(m.title) !== normalizeKey(cur.title) || cur.status !== 'ACTIVE')) {
            const dup = /** @type {any} */ (st().role_activeTitle.get(cur.scopeKey, normalizeKey(m.title)));
            if (dup && String(dup.role_id) !== id) return { outcome: 'duplicate-role', existingId: String(dup.role_id) };
          }
          return null;
        },
        summary: (cur, next, changed) => next !== cur.status ? `Role ${next === 'INACTIVE' ? 'deactivated' : 'reactivated'}${changed.length ? ` and revised (${changed.join(', ')})` : ''}. History is preserved; active assignments to an inactive role no longer count as accountability.`
          : `Role revised (${changed.join(', ')}).` }) });
    },
    /** @param {{ definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomCreateAssignment({ definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: 'create-assignment', body: () => {
        const sr = scopeRefusal(d.scopeSystemId); if (sr) return sr;
        if (n(st().assignment_count.get()) >= L.assignmentsMax) return { outcome: 'capacity' };
        const u = usableRole(d.roleId, d.scopeSystemId); if (u.refusal) return u.refusal;
        const key = scopeKey(d.scopeSystemId);
        const dup = /** @type {any} */ (st().assignment_active.get(d.activity, key, d.roleId));
        if (dup) return { outcome: 'duplicate-assignment', existingId: String(dup.assignment_id) };
        const id = generateId('assignment', newId);
        st().assignment_insert.run(id, 'ACTIVE', at, at, d.activity, d.roleId, d.scopeSystemId, key);
        insertRevision('assignment', id, 1, 'RECORDED', 'ACTIVE', { raci: d.raci, rationale: d.rationale, roleRevisionAtRecord: /** @type {any} */ (u.role).currentRevision }, null, declaredActor, at);
        event('assignment', id, d.roleId, 1, 'RECORDED', `${d.raci} assignment of role ${d.roleId} to ${d.activity} (${key}) recorded — an accountability record; no permission is granted.`, key, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomReviseAssignment({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `revise-assignment:${id}`, body: () => revise({ kind: 'assignment', id, changes, expectedRevision, changeReason, declaredActor, at,
        terminal: (cur) => (cur.status === 'WITHDRAWN' ? { outcome: 'assignment-withdrawn' } : null),
        check: (m) => { m.rationale = changeReason; return null; },
        summary: (cur, next) => (next === 'WITHDRAWN' ? `Assignment withdrawn (${cur.raci} of ${cur.roleId} for ${cur.activity}); history preserved.` : `Assignment revised: ${cur.raci} → ${changes.raci} for ${cur.activity} (${cur.scopeKey}).`) }) });
    },
    /** @param {{ definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomCreateForum({ definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: 'create-forum', body: () => {
        const sr = scopeRefusal(d.scopeSystemId); if (sr) return sr;
        if (n(st().forum_count.get()) >= L.forumsMax) return { outcome: 'capacity' };
        for (const r of [d.chairRoleId, ...d.participantRoleIds]) { const u = usableRole(r, d.scopeSystemId); if (u.refusal) return u.refusal; }
        const id = generateId('forum', newId);
        const key = scopeKey(d.scopeSystemId);
        st().forum_insert.run(id, 'ACTIVE', at, at, d.scopeSystemId, key);
        insertRevision('forum', id, 1, 'RECORDED', 'ACTIVE', d, null, declaredActor, at);
        event('forum', id, null, 1, 'RECORDED', `Forum “${d.name}” recorded (${key}; cadence ${d.cadence}). A record — not proof that a committee was formally constituted.`, key, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomReviseForum({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `revise-forum:${id}`, body: () => revise({ kind: 'forum', id, changes, expectedRevision, changeReason, declaredActor, at,
        check: (m, cur, next) => {
          if (next !== 'ACTIVE') return null;
          const added = [m.chairRoleId, ...m.participantRoleIds].filter((r) => r !== cur.chairRoleId && !cur.participantRoleIds.includes(r));
          for (const r of added) { const u = usableRole(r, cur.scopeSystemId); if (u.refusal) return u.refusal; }
          return null;
        } }) });
    },
    /** @param {{ definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomCreateSchedule({ definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: 'create-schedule', body: () => {
        const sr = scopeRefusal(d.scopeSystemId); if (sr) return sr;
        if (n(st().schedule_count.get()) >= L.schedulesMax) return { outcome: 'capacity' };
        const f = current('forum', d.forumId);
        if (!f || f.status !== 'ACTIVE') return { outcome: 'forum-not-active' };
        if (f.scopeSystemId && f.scopeSystemId !== d.scopeSystemId) return { outcome: 'source-out-of-scope', fieldErrors: { forumId: `Forum ${d.forumId} is scoped to ${f.scopeSystemId}.` } };
        const id = generateId('schedule', newId);
        const key = scopeKey(d.scopeSystemId);
        st().schedule_insert.run(id, 'ACTIVE', at, at, d.forumId, d.scopeSystemId, key);
        insertRevision('schedule', id, 1, 'RECORDED', 'ACTIVE', d, null, declaredActor, at);
        for (const ref of d.subjectReferences) { const r = addReference('SCHEDULE', id, 1, { ...ref, reason: 'Linked governance subject of this oversight schedule.' }, d.scopeSystemId, declaredActor, at); if (r.refusal) return r.refusal; }
        event('schedule', id, d.forumId, 1, 'RECORDED', `Oversight schedule “${d.topic}” recorded (${d.cadence}; next review ${d.nextReviewDate ?? 'NOT_SCHEDULED'}). A recorded plan — nothing is scheduled or sent automatically.`, key, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomReviseSchedule({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `revise-schedule:${id}`, body: () => revise({ kind: 'schedule', id, changes, expectedRevision, changeReason, declaredActor, at }) });
    },
    /** @param {{ definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomCreateSession({ definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: 'create-session', body: () => {
        if (n(st().session_count.get()) >= L.sessionsMax) return { outcome: 'capacity' };
        const f = current('forum', d.forumId);
        if (!f || f.status !== 'ACTIVE') return { outcome: 'forum-not-active' };
        let scope = f.scopeSystemId, cycle = null;
        if (d.scheduleId) {
          const s = current('schedule', d.scheduleId);
          if (!s || s.status !== 'ACTIVE' || s.forumId !== d.forumId) return { outcome: 'schedule-not-active' };
          scope = s.scopeSystemId; cycle = s.nextReviewDate;
        }
        const sr = scopeRefusal(scope); if (sr) return sr;
        const id = generateId('session', newId);
        const key = scopeKey(scope);
        st().session_insert.run(id, 'PLANNED', at, at, d.forumId, d.scheduleId, cycle, scope, key);
        insertRevision('session', id, 1, 'RECORDED', 'PLANNED', { ...d, actualDate: null, discussionSummary: null, cancellationReason: null }, null, declaredActor, at);
        event('session', id, d.forumId, 1, 'RECORDED', `Oversight session “${d.title}” planned for ${d.scheduledDate}${d.scheduleId ? ` (schedule ${d.scheduleId}, cycle ${cycle ?? 'NOT_SCHEDULED'})` : ''}. No invitation or calendar entry is created.`, key, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomReviseSession({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `revise-session:${id}`, body: () => revise({ kind: 'session', id, changes, expectedRevision, changeReason, declaredActor, at,
        terminal: (cur) => (TERMINAL_SESSION_STATUSES.includes(cur.status) ? { outcome: 'record-terminal' } : null),
        check: (m, cur, next) => transitionCheck('session', m, cur, next, { currentOutcomes: all('outcomesFor', L.outcomesPerSessionMax, id).map(outcomeRecord).filter((o) => !o.superseded).length }) }) });
    },
    /** @param {{ sessionId: string, definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomAddSessionReference({ sessionId, definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `session-reference:${sessionId}`, body: () => {
        const s = current('session', sessionId);
        if (!s) return { outcome: 'not-found' };
        if (TERMINAL_SESSION_STATUSES.includes(s.status)) return { outcome: 'session-not-open' };
        const r = addReference('SESSION', sessionId, s.currentRevision, /** @type {any} */ (d), s.scopeSystemId, declaredActor, at); if (r.refusal) return r.refusal;
        return { outcome: 'recorded', subjectId: /** @type {string} */ (r.referenceId), at };
      } });
    },
    /** @param {{ sessionId: string, definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomRecordOutcome({ sessionId, definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `session-outcome:${sessionId}`, body: () => {
        const s = current('session', sessionId);
        if (!s) return { outcome: 'not-found' };
        if (s.status !== 'IN_PROGRESS') return { outcome: 'session-not-open' };
        if (all('outcomesFor', L.outcomesPerSessionMax, sessionId).length >= L.outcomesPerSessionMax) return { outcome: 'capacity' };
        if (d.subjectReferenceId) { const r = /** @type {any} */ (st().refById.get(d.subjectReferenceId)); if (!r || r.owner_kind !== 'SESSION' || r.owner_id !== sessionId) return { outcome: 'subject-not-found' }; }
        if (d.supersedesOutcomeId) { const o = /** @type {any} */ (st().outcomeById.get(d.supersedesOutcomeId)); if (!o || o.session_id !== sessionId || o.superseded_by) return { outcome: 'outcome-not-found' }; }
        const id = generateId('outcome', newId);
        st().outcomeInsert.run(id, sessionId, d.outcomeType, d.subjectReferenceId, d.rationale, d.declaredDecisionOwner, d.supportingReference, d.supersedesOutcomeId, d.changeReason, s.currentRevision, declaredActor, at);
        event('OUTCOME', id, sessionId, null, d.supersedesOutcomeId ? 'OUTCOME_SUPERSEDED' : 'OUTCOME_RECORDED',
          `${d.outcomeType} recorded${d.supersedesOutcomeId ? ` (supersedes ${d.supersedesOutcomeId})` : ''} by declared decision owner ${d.declaredDecisionOwner}. A recommendation — not an approval or authorization; no source record is changed.`, s.scopeKey, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomCreateEscalation({ definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: 'create-escalation', body: () => {
        const sr = scopeRefusal(d.scopeSystemId); if (sr) return sr;
        if (n(st().escalation_count.get()) >= L.escalationsMax) return { outcome: 'capacity' };
        if (d.sessionId) { const s = current('session', d.sessionId); if (!s) return { outcome: 'source-not-found', fieldErrors: { sessionId: `Session ${d.sessionId} does not exist.` } };
          if (d.scopeSystemId && s.scopeSystemId && s.scopeSystemId !== d.scopeSystemId) return { outcome: 'source-out-of-scope', fieldErrors: { sessionId: `Session ${d.sessionId} is scoped to ${s.scopeSystemId}.` } }; }
        const id = generateId('escalation', newId);
        const key = scopeKey(d.scopeSystemId);
        st().escalation_insert.run(id, 'OPEN', at, at, d.concernType, d.activity, d.sessionId, d.scopeSystemId, key);
        insertRevision('escalation', id, 1, 'RECORDED', 'OPEN', { ...d, referredTo: null, response: null, dispositionRationale: null }, null, declaredActor, at);
        if (d.reference) { const r = addReference('ESCALATION', id, 1, { ...d.reference, reason: `Source of escalation (${d.concernType}).` }, d.scopeSystemId, declaredActor, at); if (r.refusal) return r.refusal; }
        event('escalation', id, d.sessionId, 1, 'RECORDED', `Escalation opened (${d.concernType}, priority ${d.priority}) owned by ${d.declaredOwner} (declared). ${d.reference ? `Source ${d.reference.sourceType} ${d.reference.sourceId} is not changed.` : `Identified oversight issue: ${d.activity} (${key}).`}`, key, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomReviseEscalation({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `revise-escalation:${id}`, body: () => revise({ kind: 'escalation', id, changes, expectedRevision, changeReason, declaredActor, at,
        terminal: (cur) => (cur.status === 'CLOSED_RECORDED' ? { outcome: 'record-terminal' } : null),
        check: (m, cur, next) => transitionCheck('escalation', m, cur, next),
        summary: (cur, next, changed) => (next === 'CLOSED_RECORDED' ? 'Escalation closed (recorded disposition). Its source record and any linked alert are unchanged — closing an escalation resolves nothing elsewhere.'
          : `Escalation revised (${[...changed, ...(next !== cur.status ? [`status ${cur.status} → ${next}`] : [])].join(', ')}).`) }) });
    },
    /** @param {{ definition: Record<string, any>, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomCreateAction({ definition: d, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: 'create-action', body: () => {
        if (n(st().action_count.get()) >= L.actionsMax) return { outcome: 'capacity' };
        const src = d.sourceKind === 'SESSION' ? current('session', d.sourceId) : current('escalation', d.sourceId);
        if (!src || (d.sourceKind === 'SESSION' && src.status === 'CANCELLED_WITH_REASON')) return { outcome: 'action-source-not-found' };
        const scope = src.scopeSystemId;
        const id = generateId('action', newId);
        const key = scopeKey(scope);
        st().action_insert.run(id, 'NOT_STARTED', at, at, d.sourceKind, d.sourceKind === 'SESSION' ? d.sourceId : null, d.sourceKind === 'ESCALATION' ? d.sourceId : null, scope, key);
        insertRevision('action', id, 1, 'RECORDED', 'NOT_STARTED', { ...d, statusReason: null, completionRationale: null }, null, declaredActor, at);
        for (const ref of d.references) { const r = addReference('ACTION', id, 1, { ...ref, reason: 'Linked evidence or record of this governance follow-up action (read-only).' }, scope, declaredActor, at); if (r.refusal) return r.refusal; }
        event('action', id, d.sourceId, 1, 'RECORDED', `Governance follow-up action recorded for ${d.declaredOwner} (declared), due ${d.dueDate ?? 'NOT_SCHEDULED'}. Governance coordination only — linked QW24 corrective actions are not changed.`, key, declaredActor, at);
        return { outcome: 'recorded', subjectId: id, at };
      } });
    },
    /** @param {{ id: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, declaredActor: string, submissionKey: string, fingerprint: string, at: string }} x */
    gomReviseAction({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint, at }) {
      return mutate({ submissionKey, fingerprint, kind: `revise-action:${id}`, body: () => revise({ kind: 'action', id, changes, expectedRevision, changeReason, declaredActor, at,
        terminal: (cur) => (TERMINAL_ACTION_STATUSES.includes(cur.status) ? { outcome: 'record-terminal' } : null),
        check: (m, cur, next) => transitionCheck('action', m, cur, next) }) });
    },

    // ---- monitoring provider (fail-closed: any read error propagates) -------------------------------------------
    /** GMR-OPS conditions of records scoped to one registered AI system. @param {string} systemId */
    operatingModelStateForMonitoring(systemId) {
      const t = today();
      const roles = allCurrent('role');
      const roleMap = new Map(roles.map((r) => [r.roleId, { roleId: r.roleId, title: r.title, status: r.status, declaredAssignee: r.declaredAssignee }]));
      const assignments = all('assignment_scope', L.assignmentsMax, systemId, systemId).map((a) => ({ assignmentId: String(a.assignment_id), activity: String(a.activity), scopeKey: String(a.scope_key),
        roleId: String(a.role_id), raci: String(a.raci), revision: Number(a.revision) }));
      const cells = accountabilityMatrix({ scopes: [systemId], roles: roleMap, assignments });
      const scheduled = all('sessionsWithSchedule', L.sessionsMax);
      const schedules = allCurrent('schedule').filter((s) => s.scopeKey === systemId)
        .map((s) => ({ ...s, dueState: scheduleDueState(s, scheduled.filter((x) => x.schedule_id === s.scheduleId).map((x) => ({ status: String(x.status), scheduleCycleDate: nStr(x.schedule_cycle_date) })), t) }));
      const escalations = allCurrent('escalation').filter((x) => x.scopeKey === systemId);
      const actions = allCurrent('action').filter((x) => x.scopeKey === systemId);
      const results = operatingModelMonitoringResults({ systemId, today: t, cells, schedules, escalations, actions, alertActive: (ruleId, key) => !!st().alertActive.get(correlationKey(systemId, ruleId, key)) });
      return { results };
    },
  };
  return ops;
}
