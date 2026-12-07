/**
 * QUICKWIN-25 — Enterprise AI governance operating model & accountability assurance contract.
 *
 * Everything in this capability is a RECORD of what an unverified local user declared:
 *   - a governance role, its assignee and reporting line are DECLARED / IDENTITY_UNVERIFIED — a role record is not
 *     proof of organisational authority, and no identity provider or HR system is consulted;
 *   - the responsibility (RACI) matrix is an accountability record, never an authorization engine: it grants no
 *     permission and never changes the QW11 system owner (differences are shown as governance gaps);
 *   - a governance forum record does not establish that an organisation formally constituted a council, nor any legal
 *     decision-making authority;
 *   - oversight schedules are recorded plans: no session is created, no reminder sent and no calendar synchronised;
 *   - session outcomes are recorded recommendations: they never authorize an AI system, override a QW15 review outcome,
 *     change a QW12 risk decision, close a QW24 incident or corrective action, or certify control / regulatory compliance;
 *   - escalations and follow-up actions coordinate governance work; closing one never resolves its source alert,
 *     changes an incident severity or completes a QW24 corrective action;
 *   - references to QW10–QW24 records are explicit, validated, read-only links pinned to the revision seen at link time.
 */
import { FORBIDDEN_CHARS, normalizeText } from './systemRegistrationContract.mjs';
import { looksLikeCredential } from './agentRuntimeContract.mjs';
import { looksLikeLocation, isCalendarDate } from './regulatoryCrosswalkContract.mjs';

export const GOM_METHOD_VERSION = 'governance-operating-model-v1';
export const EXPORT_SCHEMA_VERSION = 'prasastek.governance-operating-model-export/1';

// ---- enumerations -------------------------------------------------------------------------------------------
/** Illustrative functional categories — not proof of organisational authority. CUSTOM needs a declared label. */
export const ROLE_CATEGORIES = Object.freeze(['EXECUTIVE_AI_SPONSOR', 'AI_GOVERNANCE_LEAD', 'AI_SYSTEM_OWNER', 'MODEL_AI_RISK_LEAD', 'DATA_GOVERNANCE_LEAD', 'INFORMATION_SECURITY_LEAD',
  'PRIVACY_LEGAL_COMPLIANCE_REPRESENTATIVE', 'TECHNICAL_MLOPS_REPRESENTATIVE', 'BUSINESS_PROCESS_OWNER', 'INDEPENDENT_REVIEW_FUNCTION', 'CUSTOM']);
export const SCOPE_KINDS = Object.freeze(['ENTERPRISE', 'AI_SYSTEM']);
export const RECORD_STATUSES = Object.freeze(['ACTIVE', 'INACTIVE']);
export const GOVERNANCE_ACTIVITIES = Object.freeze(['AI_SYSTEM_REGISTRATION_AND_OWNERSHIP', 'RISK_ASSESSMENT_AND_REASSESSMENT', 'GOVERNANCE_CONTROL_MAINTENANCE', 'EVIDENCE_STEWARDSHIP',
  'GOVERNANCE_REVIEW_COORDINATION', 'MODEL_MONITORING_OVERSIGHT', 'SUPPLIER_RISK_OVERSIGHT', 'REGULATORY_APPLICABILITY_REVIEW', 'AI_INCIDENT_RESPONSE_OVERSIGHT',
  'GOVERNANCE_ESCALATION_AND_FOLLOW_UP']);
/** The activity whose recorded Accountable assignment is compared (never synchronised) with the QW11 system owner. */
export const OWNERSHIP_ACTIVITY = 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP';
export const RACI_CODES = Object.freeze(['R', 'A', 'C', 'I']);
export const ASSIGNMENT_STATUSES = Object.freeze(['ACTIVE', 'WITHDRAWN']);
/** Classification of one (scope, activity) cell of the matrix. */
export const ACCOUNTABILITY_STATES = Object.freeze(['ACCOUNTABLE_RECORDED', 'CONFLICTING_ACCOUNTABLE', 'NO_ACCOUNTABLE_RECORDED', 'NOT_CONFIGURED']);
export const OWNERSHIP_COMPARISON_STATES = Object.freeze(['DECLARED_NAMES_MATCH', 'DECLARED_NAMES_DIFFER', 'NO_ACCOUNTABLE_RECORDED', 'CONFLICTING_ACCOUNTABLE', 'ACCOUNTABLE_ASSIGNEE_NOT_DECLARED']);
export const CADENCES = Object.freeze(['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'AD_HOC']);
export const SCHEDULE_DUE_STATES = Object.freeze(['NOT_SCHEDULED', 'UPCOMING', 'DUE_TODAY', 'OVERDUE', 'OUTCOME_RECORDED_FOR_CYCLE', 'CANCELLED_FOR_CYCLE', 'INACTIVE']);
export const SESSION_STATUSES = Object.freeze(['PLANNED', 'IN_PROGRESS', 'OUTCOME_RECORDED', 'CANCELLED_WITH_REASON']);
export const TERMINAL_SESSION_STATUSES = Object.freeze(['OUTCOME_RECORDED', 'CANCELLED_WITH_REASON']);
export const OUTCOME_TYPES = Object.freeze(['RECOMMENDATION_RECORDED', 'ADDITIONAL_REVIEW_REQUESTED', 'ESCALATION_RECOMMENDED', 'ACTION_REQUIRED_RECORDED', 'NO_CHANGE_RECOMMENDED', 'INFORMATION_ONLY']);
export const ESCALATION_CONCERNS = Object.freeze(['UNASSIGNED_ACCOUNTABILITY', 'CONFLICTING_ACCOUNTABILITY', 'OUTSTANDING_GOVERNANCE_REVIEW', 'UNRESOLVED_GOVERNANCE_ALERT', 'SUPPLIER_OVERSIGHT_CONCERN',
  'REGULATORY_REVIEW_GAP', 'OPEN_INCIDENT_EXECUTIVE_OVERSIGHT', 'OVERDUE_GOVERNANCE_FOLLOW_UP', 'OTHER_IDENTIFIED_OVERSIGHT_ISSUE']);
/** Concerns identified by a (scope, activity) cell of the matrix rather than by a record reference. */
export const ACCOUNTABILITY_CONCERNS = Object.freeze(['UNASSIGNED_ACCOUNTABILITY', 'CONFLICTING_ACCOUNTABILITY']);
export const PRIORITIES = Object.freeze(['HIGH', 'MEDIUM', 'LOW']);
export const ESCALATION_STATUSES = Object.freeze(['OPEN', 'UNDER_REVIEW', 'REFERRED', 'RESPONSE_RECORDED', 'CLOSED_RECORDED']);
export const OPEN_ESCALATION_STATUSES = Object.freeze(['OPEN', 'UNDER_REVIEW', 'REFERRED', 'RESPONSE_RECORDED']);
export const ACTION_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED_RECORDED', 'CANCELLED_WITH_REASON']);
export const OPEN_ACTION_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED']);
export const TERMINAL_ACTION_STATUSES = Object.freeze(['COMPLETED_RECORDED', 'CANCELLED_WITH_REASON']);
export const ACTION_SOURCE_KINDS = Object.freeze(['SESSION', 'ESCALATION']);
export const REFERENCE_OWNER_KINDS = Object.freeze(['SCHEDULE', 'SESSION', 'ESCALATION', 'ACTION']);
/** Recorded / derived provenance of every declaration in this capability. */
export const IDENTITY_STATE = 'DECLARED_IDENTITY_UNVERIFIED';

/**
 * Existing records an operating-model record may reference (read-only). `scope: 'SYSTEM'` ⇒ the record belongs to one
 * registered AI system and, when the referencing record is scoped to an AI system, it must be that system.
 * `scope: 'CATALOG'` ⇒ enterprise-level records (no owning system). QW25 records referencing each other carry the scope
 * of the referenced record.
 */
export const REFERENCE_TYPES = Object.freeze({
  AI_SYSTEM: Object.freeze({ pattern: /^AIS-[0-9A-F]{12}$/, scope: 'SYSTEM', module: 'QW10–QW11', label: 'Registered AI system (QW11 ownership is authoritative)' }),
  CONTROL_MAPPING: Object.freeze({ pattern: /^CMP-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW13', label: 'Control mapping' }),
  EVIDENCE: Object.freeze({ pattern: /^EVD-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW14', label: 'Evidence record (submitted, not verified)' }),
  GOVERNANCE_REVIEW: Object.freeze({ pattern: /^GRV-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW15', label: 'Governance review (its outcome is never changed here)' }),
  GOVERNANCE_ALERT: Object.freeze({ pattern: /^GAL-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW16', label: 'Governance alert (an observation; never resolved here)' }),
  DRIFT_EVALUATION: Object.freeze({ pattern: /^DME-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW17', label: 'Drift evaluation' }),
  PERFORMANCE_EVALUATION: Object.freeze({ pattern: /^PME-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW18', label: 'Performance / fairness evaluation' }),
  LLM_RAG_EVALUATION: Object.freeze({ pattern: /^LEV-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW19', label: 'LLM / RAG evaluation' }),
  AGENT_RUNTIME_EVALUATION: Object.freeze({ pattern: /^AEL-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW20', label: 'Retrospective agent runtime evaluation' }),
  AI_LINEAGE_COMPONENT: Object.freeze({ pattern: /^LCM-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW21', label: 'Lineage component' }),
  AI_BOM_SNAPSHOT: Object.freeze({ pattern: /^LBS-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW21', label: 'AI-BOM snapshot' }),
  THIRD_PARTY_SUPPLIER: Object.freeze({ pattern: /^TPS-[0-9A-F]{16}$/, scope: 'CATALOG', module: 'QW22', label: 'Supplier record (declared)' }),
  THIRD_PARTY_DEPENDENCY: Object.freeze({ pattern: /^TPD-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW22', label: 'Declared supplier dependency' }),
  THIRD_PARTY_ASSESSMENT: Object.freeze({ pattern: /^TPA-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW22', label: 'Supplier assessment' }),
  REGULATORY_APPLICABILITY: Object.freeze({ pattern: /^RCA-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW23', label: 'Recorded applicability review' }),
  REGULATORY_REQUIREMENT: Object.freeze({ pattern: /^RCR-[0-9A-F]{16}$/, scope: 'CATALOG', module: 'QW23', label: 'Regulatory requirement reference (pinned revision)' }),
  INCIDENT: Object.freeze({ pattern: /^INC-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW24', label: 'AI incident (primary system; never closed here)' }),
  INCIDENT_ACTION: Object.freeze({ pattern: /^INA-[0-9A-F]{16}$/, scope: 'SYSTEM', module: 'QW24', label: 'Incident corrective / response action (authoritative; never updated here)' }),
  GOM_SCHEDULE: Object.freeze({ pattern: /^OSC-[0-9A-F]{16}$/, scope: 'GOM', module: 'QW25', label: 'Oversight schedule' }),
  GOM_SESSION: Object.freeze({ pattern: /^OSS-[0-9A-F]{16}$/, scope: 'GOM', module: 'QW25', label: 'Oversight session' }),
  GOM_ACTION: Object.freeze({ pattern: /^OFA-[0-9A-F]{16}$/, scope: 'GOM', module: 'QW25', label: 'Governance follow-up action' }),
});
export const REFERENCE_TYPE_IDS = Object.freeze(Object.keys(REFERENCE_TYPES));
export const REFERENCE_STATES = Object.freeze(['AVAILABLE', 'CHANGED_SINCE_LINK', 'NOT_FOUND', 'UNAVAILABLE']);

export const SYSTEM_ID_PATTERN = /^AIS-[0-9A-F]{12}$/;
export const ID_PATTERNS = Object.freeze({
  role: /^GRL-[0-9A-F]{16}$/, assignment: /^RAS-[0-9A-F]{16}$/, forum: /^GFM-[0-9A-F]{16}$/, schedule: /^OSC-[0-9A-F]{16}$/, session: /^OSS-[0-9A-F]{16}$/,
  reference: /^ORF-[0-9A-F]{16}$/, outcome: /^OOC-[0-9A-F]{16}$/, escalation: /^GES-[0-9A-F]{16}$/, action: /^OFA-[0-9A-F]{16}$/,
});
const ID_PREFIX = Object.freeze({ role: 'GRL', assignment: 'RAS', forum: 'GFM', schedule: 'OSC', session: 'OSS', reference: 'ORF', outcome: 'OOC', escalation: 'GES', action: 'OFA' });
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const GOM_LIMITS = Object.freeze({
  rolesMax: 300, assignmentsMax: 2000, forumsMax: 100, schedulesMax: 300, sessionsMax: 1000, outcomesPerSessionMax: 50, referencesPerOwnerMax: 30, escalationsMax: 1000, actionsMax: 2000,
  revisionsPerRecordMax: 200, eventsMax: 50000, responsibilitiesMax: 12, participantsMax: 40, agendaTopicsMax: 20, actionReferencesMax: 5, scheduleSubjectsMax: 10,
  pageMax: 200, pageDefault: 50, candidatesPerTypeMax: 50, exportMaxBytes: 6 * 1024 * 1024,
});
export const GOM_MAX_REQUEST_BYTES = 32 * 1024;
export const TEXT_LIMITS = Object.freeze({
  title: Object.freeze({ min: 3, max: 200 }), name: Object.freeze({ min: 2, max: 120 }), description: Object.freeze({ min: 10, max: 2000 }), item: Object.freeze({ min: 3, max: 300 }),
  rationale: Object.freeze({ min: 10, max: 1200 }), reason: Object.freeze({ min: 10, max: 500 }), reference: Object.freeze({ min: 3, max: 400 }), summary: Object.freeze({ min: 10, max: 4000 }),
  label: Object.freeze({ min: 2, max: 80 }),
});

export const GOM_BOUNDARY = Object.freeze({
  authorizationEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  permissionGrant: 'NONE',
  riskDecisionEffect: 'NONE',
  governanceReviewEffect: 'NONE',
  incidentEffect: 'NONE',
  correctiveActionEffect: 'NONE',
  alertEffect: 'NONE',
  systemOwnershipEffect: 'NONE',
  controlComplianceCertification: 'NOT_PERFORMED',
  regulatoryComplianceDetermination: 'NOT_PERFORMED',
  legalDetermination: 'NOT_PERFORMED',
  organisationalAuthorityDetermination: 'NOT_PERFORMED',
  committeeApproval: 'NOT_PERFORMED',
  effectivenessScore: 'NOT_COMPUTED',
  externalNotification: 'NONE',
  calendarIntegration: 'NONE',
  backgroundScheduling: 'NONE',
  remoteFetching: 'NONE',
  identity: IDENTITY_STATE,
  meaning: 'Operating-model records document roles, responsibilities, forums, schedules, sessions, recommendations, escalations and follow-up actions as DECLARED by an unverified local user. They are not proof of organisational authority, of a formally constituted committee or of an effective governance programme.',
  raci: 'The responsibility matrix is an accountability record, not an authorization engine: it grants no permission and never changes the QW11 system owner.',
  outcomes: 'A recorded recommendation is not an authenticated approval. It cannot authorize an AI system, override a QW15 review outcome, change a QW12 risk decision, close a QW24 incident or corrective action, or certify control or regulatory compliance.',
  escalation: 'Closing an escalation or completing a follow-up action never resolves a linked alert, changes an incident or completes a QW24 corrective action.',
});
export const GOM_PROVENANCE = Object.freeze({
  label: 'Governance Operating Model',
  storage: 'local-sqlite-database',
  durability: 'Roles, responsibility assignments, forums, schedules, sessions, references, outcomes, escalations, follow-up actions, their revisions and the event trail are written in single IMMEDIATE transactions to the local SQLite registry database and retained across API restarts.',
  limitations: 'Declared by an unverified local user. QW10–QW24 records are referenced read-only and never modified. Ordinary SQLite history: not tamper-proof or audit-certified.',
});
export const GOM_LIMITATIONS = Object.freeze([
  'Role holders, chairs, coordinators, owners and participants are declared text (DECLARED / IDENTITY_UNVERIFIED); no identity provider or HR system is consulted.',
  'The responsibility (RACI) matrix is an accountability record. It grants no permission and never changes the QW11 system owner; differences are shown as governance gaps.',
  'A recorded forum does not establish that a committee was formally constituted or holds legal decision-making authority.',
  'Schedules are recorded plans. Nothing is scheduled in the background, no session is created automatically and no reminder, invitation or notification is sent.',
  'Recorded recommendations do not authorize AI systems, override QW15 review outcomes, change QW12 risk decisions, close QW24 incidents or corrective actions, or certify compliance.',
  'Closing an escalation or completing a follow-up action does not resolve a linked governance alert or complete a QW24 corrective action.',
  'Operating metrics are factual counts with stated populations; no governance-effectiveness, compliance or readiness score is computed.',
  'GMR-OPS alerts are raised only for records scoped to a registered AI system: the governance alert store binds every alert to a registered system. Enterprise-scope conditions are shown in the operating-effectiveness view instead.',
  'QW12 risk assessments live in a separate database and are not referenced directly; reference the registered AI system instead.',
  'The SQLite history is not a tamper-proof audit ledger.',
]);
export const METHODS = Object.freeze({
  dates: 'Dates are UTC calendar dates (YYYY-MM-DD). A date is overdue when it is strictly earlier than the evaluation-as-of date (default: today in UTC). A missing due date is NOT_SCHEDULED, never overdue.',
  matrix: 'Each (scope, activity) cell is classified from ACTIVE assignments to ACTIVE roles: exactly one Accountable ⇒ ACCOUNTABLE_RECORDED; two or more ⇒ CONFLICTING_ACCOUNTABLE (shown, never resolved automatically); assignments but no Accountable ⇒ NO_ACCOUNTABLE_RECORDED; no assignment ⇒ NOT_CONFIGURED. Assignments to inactive roles do not count.',
  population: 'The matrix population is the enterprise scope plus every registered AI system scope that has at least one recorded role or assignment, each with the ten defined governance activities.',
  ownership: 'For each AI-system scope, the declared assignee of the Accountable role for AI system registration and ownership is compared (case- and space-insensitive text) with the QW11 recorded owner. The comparison is informational; neither record is changed.',
  schedule: 'A schedule cycle is the next review date recorded on its current revision. A session created from a schedule pins that date. The cycle is OUTCOME_RECORDED_FOR_CYCLE / CANCELLED_FOR_CYCLE once such a session is in that state; otherwise it is UPCOMING, DUE_TODAY or OVERDUE against the evaluation date.',
});

const ERR = (/** @type {string} */ code, /** @type {number} */ status, /** @type {string} */ message) => Object.freeze({ code: `GOVERNANCE_OPS_${code}`, status, message });
export const GOM_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: ERR('INVALID_INPUT', 400, 'The operating-model request has invalid or missing fields.'),
  ACTOR_NOT_ACCEPTED: ERR('ACTOR_NOT_ACCEPTED', 400, 'A verified identity cannot be supplied: no verified identity exists in this build. Names are recorded as declared, unverified text.'),
  VERIFICATION_NOT_ACCEPTED: ERR('VERIFICATION_NOT_ACCEPTED', 400, 'Verification states cannot be supplied: every role holder, owner and participant is recorded as DECLARED / IDENTITY_UNVERIFIED.'),
  AUTHORIZATION_NOT_ACCEPTED: ERR('AUTHORIZATION_NOT_ACCEPTED', 400, 'Approvals, authorizations and permission grants cannot be recorded here: the operating model is an accountability record, not an authorization engine.'),
  DETERMINATION_NOT_ACCEPTED: ERR('DETERMINATION_NOT_ACCEPTED', 400, 'Compliance, certification, readiness, legal, risk-decision and effectiveness determinations cannot be supplied: they are never made by PRASASTEK AI.'),
  SOURCE_CHANGE_NOT_ACCEPTED: ERR('SOURCE_CHANGE_NOT_ACCEPTED', 400, 'Linked governance records are never changed from the operating model (no owner change, alert resolution, review override, incident or corrective-action closure).'),
  NOTIFICATION_NOT_SUPPORTED: ERR('NOTIFICATION_NOT_SUPPORTED', 400, 'Notifications, invitations, reminders, calendar entries and background jobs are not supported. Schedules are recorded plans only.'),
  STATE_NOT_ACCEPTED: ERR('STATE_NOT_ACCEPTED', 400, 'Identifiers, revisions, timestamps and derived states are decided by the server.'),
  FETCH_NOT_SUPPORTED: ERR('FETCH_NOT_SUPPORTED', 400, 'URLs, file paths, connectors and remote fetching are not supported. Describe references as text and link existing records by identifier.'),
  CREDENTIAL_REFUSED: ERR('CREDENTIAL_REFUSED', 400, 'The content looks like a real credential. Synthetic demonstrations must never contain credentials. Nothing was recorded.'),
  LOCAL_ONLY: ERR('LOCAL_ONLY', 403, 'The governance operating model is restricted to local loopback clients in this demonstration (no verified identity exists).'),
  NOT_FOUND: ERR('NOT_FOUND', 404, 'No operating-model record with this identifier is recorded.'),
  METHOD_NOT_ALLOWED: ERR('METHOD_NOT_ALLOWED', 405, 'This method is not supported for this resource.'),
  SYSTEM_NOT_FOUND: ERR('SYSTEM_NOT_FOUND', 409, 'The scope must be an existing locally registered AI system.'),
  SYSTEM_RETIRED: ERR('SYSTEM_RETIRED', 409, 'Retired AI systems are kept read-only; new operating-model records cannot be scoped to them.'),
  DUPLICATE_ROLE: ERR('DUPLICATE_ROLE', 409, 'An active role with the same title is already recorded for this scope. Revise it instead of recording a duplicate.'),
  ROLE_NOT_ACTIVE: ERR('ROLE_NOT_ACTIVE', 409, 'The referenced role must be an existing ACTIVE role.'),
  ROLE_SCOPE_MISMATCH: ERR('ROLE_SCOPE_MISMATCH', 409, 'A role scoped to an AI system can only be used within that AI system’s scope.'),
  DUPLICATE_ASSIGNMENT: ERR('DUPLICATE_ASSIGNMENT', 409, 'This role already has an active assignment for this activity and scope. Revise it instead.'),
  ASSIGNMENT_WITHDRAWN: ERR('ASSIGNMENT_WITHDRAWN', 409, 'This assignment is withdrawn and kept read-only. Record a new assignment instead.'),
  FORUM_NOT_ACTIVE: ERR('FORUM_NOT_ACTIVE', 409, 'The referenced forum must be an existing ACTIVE forum.'),
  SCHEDULE_NOT_ACTIVE: ERR('SCHEDULE_NOT_ACTIVE', 409, 'The referenced schedule must be an existing ACTIVE schedule of this forum.'),
  INVALID_TRANSITION: ERR('INVALID_TRANSITION', 409, 'This status change is not allowed from the current status.'),
  TRANSITION_PREREQUISITE: ERR('TRANSITION_PREREQUISITE', 409, 'The prerequisites of this status change are not recorded yet. Nothing was changed.'),
  RECORD_TERMINAL: ERR('RECORD_TERMINAL', 409, 'This record is in a terminal state and kept read-only.'),
  SESSION_NOT_OPEN: ERR('SESSION_NOT_OPEN', 409, 'References and outcomes can only be added to a PLANNED or IN_PROGRESS session (outcomes: IN_PROGRESS).'),
  SOURCE_NOT_FOUND: ERR('SOURCE_NOT_FOUND', 409, 'The referenced record does not exist (nothing is inferred for a missing record).'),
  SOURCE_OUT_OF_SCOPE: ERR('SOURCE_OUT_OF_SCOPE', 409, 'The referenced record belongs to a different AI system than this record’s scope. Use the enterprise scope or the owning system’s scope.'),
  DUPLICATE_REFERENCE: ERR('DUPLICATE_REFERENCE', 409, 'This record is already referenced here.'),
  OUTCOME_NOT_FOUND: ERR('OUTCOME_NOT_FOUND', 409, 'The superseded outcome must be a current (not yet superseded) outcome of this session.'),
  SUBJECT_NOT_FOUND: ERR('SUBJECT_NOT_FOUND', 409, 'The outcome subject must be a reference recorded on this session.'),
  ACTION_SOURCE_NOT_FOUND: ERR('ACTION_SOURCE_NOT_FOUND', 409, 'A follow-up action needs an existing session or escalation as its source.'),
  STALE_REVISION: ERR('STALE_REVISION', 409, 'The record changed after you opened it. Review the latest revision before trying again.'),
  NO_CHANGE: ERR('NO_CHANGE', 409, 'The requested values equal the current revision; no revision was recorded.'),
  SUBMISSION_CONFLICT: ERR('SUBMISSION_CONFLICT', 409, 'This submission key was already used for a different request.'),
  CAPACITY: ERR('CAPACITY', 409, 'The demonstration limit for operating-model records has been reached. Nothing was saved.'),
  EXPORT_TOO_LARGE: ERR('EXPORT_TOO_LARGE', 413, 'The export is larger than the demonstration limit. Nothing was exported.'),
  REQUEST_TOO_LARGE: ERR('REQUEST_TOO_LARGE', 413, `The request is larger than the demonstration limit (${GOM_MAX_REQUEST_BYTES} bytes). Nothing was recorded.`),
  UNSUPPORTED_MEDIA_TYPE: ERR('UNSUPPORTED_MEDIA_TYPE', 415, 'Requests must be sent as application/json.'),
  UNAVAILABLE: ERR('UNAVAILABLE', 503, 'Operating-model storage is unavailable. Nothing was changed and no result is reported as complete.'),
  WRITE_FAILED: ERR('WRITE_FAILED', 503, 'The operating-model record could not be durably saved. Nothing was changed.'),
});
const E = GOM_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} GomError */

// ---- forged-field detection -----------------------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'actorIdentity', 'authenticatedUser', 'verifiedActor', 'assigneeUserId',
  'assigneeEmail', 'employeeId', 'hrRecordId', 'directoryId', 'tenantId', 'principal', 'subject'];
const VERIFICATION_KEYS = ['verified', 'verification', 'verificationStatus', 'verifiedBy', 'identityVerified', 'assigneeVerified', 'assigneeVerification', 'actorVerification',
  'identityState', 'attested', 'attestation', 'signature', 'independentlyVerified', 'membershipVerified'];
const AUTHORIZATION_KEYS = ['approve', 'approved', 'approval', 'approvalStatus', 'authorize', 'authorized', 'authorization', 'authorizationStatus', 'grant', 'grantPermission', 'permissions',
  'permission', 'rbac', 'accessLevel', 'canApprove', 'signOff', 'formalApproval', 'committeeApproved', 'boardApproved', 'decisionAuthority', 'legalAuthority', 'binding'];
const DETERMINATION_KEYS = ['compliant', 'compliance', 'complianceStatus', 'complianceScore', 'certified', 'certification', 'iso42001', 'iso42001Ready', 'readiness', 'readinessScore',
  'effectiveness', 'effectivenessScore', 'governanceScore', 'score', 'maturity', 'legalDetermination', 'riskDecision', 'decision', 'riskTier', 'operationallyEffective', 'audited'];
const SOURCE_CHANGE_KEYS = ['resolveAlert', 'clearAlert', 'acknowledgeAlert', 'closeAlert', 'closeIncident', 'incidentStatus', 'incidentSeverity', 'changeSeverity', 'closeCorrectiveAction',
  'completeCorrectiveAction', 'overrideReview', 'reviewOutcome', 'changeReviewOutcome', 'setOwner', 'updateOwner', 'systemOwner', 'changeOwner', 'updateRiskDecision', 'syncOwner'];
const NOTIFY_KEYS = ['notify', 'notification', 'sendEmail', 'emailTo', 'invite', 'invitees', 'calendar', 'calendarSync', 'teams', 'teamsMeeting', 'webhook', 'callback', 'reminder', 'reminders',
  'cron', 'job', 'backgroundJob', 'autoCreateSessions', 'recurrenceRule', 'rrule', 'transcript', 'generateMinutes', 'aiMinutes'];
const FETCH_KEYS = ['url', 'uri', 'href', 'link', 'fetch', 'fetchUrl', 'crawl', 'download', 'path', 'filePath', 'file', 'endpoint', 'connector', 'apiKey', 'credentials', 'secret', 'password',
  'token', 'sql', 'query', 'expression', 'code', 'eval'];
const STATE_KEYS = ['id', 'roleId', 'assignmentId', 'forumId', 'scheduleId', 'sessionId', 'referenceId', 'outcomeId', 'escalationId', 'actionId', 'revision', 'currentRevision', 'createdAt',
  'updatedAt', 'recordedAt', 'status', 'state', 'dueState', 'accountabilityState', 'liveState', 'sourceRevisionAtLink', 'scheduleCycleDate', 'supersededBy', 'scopeKey', 'eventType'];

const AUTHORIZATION_STEM = /approv|authori[sz]|permission|rbac|sign-?off|entitle/i;
const DETERMINATION_STEM = /complian|certif|readiness|effectiveness|score|maturity|determination|audited/i;
const SOURCE_CHANGE_STEM = /^(resolve|clear|acknowledge|close|complete|override|sync|update|set|change)[A-Z]/;
const VERIFICATION_STEM = /verif|attest|signature/i;
const NOTIFY_STEM = /notif|email|invite|calendar|webhook|remind|schedulejob|cron/i;
const FETCH_STEM = /url$|^uri$|fetch|crawl|download|password|secret|apikey|credential|token/i;
/** @param {Record<string, unknown>} b @param {readonly string[]} allowed @returns {{ error: GomError, errors: Record<string, string> } | null} */
function refuseUnknown(b, allowed) {
  const unknown = Object.keys(b).filter((k) => !allowed.includes(k));
  if (!unknown.length) return null;
  // Exact names plus case-insensitive stems, so variants such as `authorizationDecision` or `isCertified` are refused by category too.
  /** @param {readonly string[]} keys @param {RegExp} [stem] */
  const any = (keys, stem) => unknown.some((k) => keys.includes(k) || (stem !== undefined && stem.test(k)));
  if (any(AUTHORIZATION_KEYS, AUTHORIZATION_STEM)) return { error: E.AUTHORIZATION_NOT_ACCEPTED, errors: { authorization: E.AUTHORIZATION_NOT_ACCEPTED.message } };
  if (any(DETERMINATION_KEYS, DETERMINATION_STEM)) return { error: E.DETERMINATION_NOT_ACCEPTED, errors: { determination: E.DETERMINATION_NOT_ACCEPTED.message } };
  if (any(SOURCE_CHANGE_KEYS, SOURCE_CHANGE_STEM)) return { error: E.SOURCE_CHANGE_NOT_ACCEPTED, errors: { source: E.SOURCE_CHANGE_NOT_ACCEPTED.message } };
  if (any(VERIFICATION_KEYS, VERIFICATION_STEM)) return { error: E.VERIFICATION_NOT_ACCEPTED, errors: { verification: E.VERIFICATION_NOT_ACCEPTED.message } };
  if (any(ACTOR_KEYS)) return { error: E.ACTOR_NOT_ACCEPTED, errors: { actor: E.ACTOR_NOT_ACCEPTED.message } };
  if (any(NOTIFY_KEYS, NOTIFY_STEM)) return { error: E.NOTIFICATION_NOT_SUPPORTED, errors: { notification: E.NOTIFICATION_NOT_SUPPORTED.message } };
  if (any(FETCH_KEYS, FETCH_STEM)) return { error: E.FETCH_NOT_SUPPORTED, errors: { fetch: E.FETCH_NOT_SUPPORTED.message } };
  if (any(STATE_KEYS)) return { error: E.STATE_NOT_ACCEPTED, errors: { state: E.STATE_NOT_ACCEPTED.message } };
  return { error: E.INVALID_INPUT, errors: { form: `Unsupported field(s): ${unknown.slice(0, 5).join(', ')}.` } };
}
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {Record<string, string>} errors @param {GomError} [error] */
const invalid = (errors, error = E.INVALID_INPUT) => ({ ok: /** @type {const} */ (false), error, fieldErrors: errors });
/** @param {unknown} v @param {{ min: number, max: number }} lim @param {string} label @param {boolean} [multiline] @returns {{ value?: string, error?: string }} */
function text(v, lim, label, multiline = true) {
  if (typeof v !== 'string') return { error: `${label} is required.` };
  if (v.length > lim.max * 4) return { error: `${label} must be at most ${lim.max} characters.` };
  if (FORBIDDEN_CHARS.test(v)) return { error: `${label} contains unsupported control characters.` };
  const t = normalizeText(v, multiline);
  if (t.length < lim.min) return { error: `${label} must be at least ${lim.min} characters.` };
  if (t.length > lim.max) return { error: `${label} must be at most ${lim.max} characters.` };
  return { value: t };
}
const blank = (/** @type {unknown} */ v) => v === undefined || v === null || v === '';
const submissionKey = (/** @type {unknown} */ v) => (typeof v === 'string' && SUBMISSION_KEY_PATTERN.test(v) ? { value: v } : { error: 'Submission key must be a lowercase UUID.' });

/**
 * Field specification kinds (explicit per request; no generic workflow engine):
 *   text / optText — bounded normalised text; enum / optEnum — one of `values`; date / optDate — UTC calendar date;
 *   list — 1..max (or 0..max when `optional`) distinct bounded text items; ids — distinct identifiers matching `pattern`.
 * @typedef {{ kind: 'text' | 'optText' | 'enum' | 'optEnum' | 'date' | 'optDate' | 'list' | 'ids', label: string, lim?: { min: number, max: number }, values?: readonly string[],
 *   max?: number, optional?: boolean, pattern?: RegExp, single?: boolean }} FieldSpec
 */
/** @param {unknown} v @param {FieldSpec} s @returns {{ value?: unknown, error?: string }} */
function field(v, s) {
  switch (s.kind) {
    case 'text': return text(v, /** @type {any} */ (s.lim), s.label, !s.single);
    case 'optText': return blank(v) ? { value: null } : text(v, /** @type {any} */ (s.lim), s.label, !s.single);
    case 'enum': return typeof v === 'string' && /** @type {readonly string[]} */ (s.values).includes(v) ? { value: v } : { error: `${s.label} must be one of ${/** @type {readonly string[]} */ (s.values).join(', ')}.` };
    case 'optEnum': return blank(v) ? { value: null } : field(v, { ...s, kind: 'enum' });
    case 'date': return isCalendarDate(v) ? { value: v } : { error: `${s.label} must be a UTC calendar date YYYY-MM-DD.` };
    case 'optDate': return blank(v) ? { value: null } : field(v, { ...s, kind: 'date' });
    case 'list': {
      if (blank(v) && s.optional) return { value: [] };
      if (!Array.isArray(v) || v.length > /** @type {number} */ (s.max) || (!s.optional && v.length === 0)) return { error: `${s.label} must be a list of ${s.optional ? '0' : '1'}–${s.max} entries.` };
      const out = [];
      for (const item of v) { const t = text(item, /** @type {any} */ (s.lim), `${s.label} entry`, false); if (t.error) return { error: t.error }; out.push(/** @type {string} */ (t.value)); }
      if (new Set(out.map((x) => x.toLocaleLowerCase('en'))).size !== out.length) return { error: `${s.label} entries must be distinct.` };
      return { value: out };
    }
    case 'ids': {
      if (blank(v) && s.optional) return { value: [] };
      if (!Array.isArray(v) || v.length > /** @type {number} */ (s.max) || (!s.optional && v.length === 0) || v.some((x) => typeof x !== 'string' || !/** @type {RegExp} */ (s.pattern).test(x))) {
        return { error: `${s.label} must be a list of ${s.optional ? '0' : '1'}–${s.max} valid identifiers.` };
      }
      if (new Set(v).size !== v.length) return { error: `${s.label} must be distinct.` };
      return { value: [...v].sort() };
    }
    default: return { error: `${s.label} is not supported.` };
  }
}
/** Credential / location screening of every text value (lists included). @param {Record<string, unknown>} values @param {Record<string, string>} errors */
function screen(values, errors) {
  /** @type {GomError | null} */
  let error = null;
  for (const [k, v] of Object.entries(values)) {
    for (const s of Array.isArray(v) ? v : [v]) {
      if (typeof s !== 'string' || !s) continue;
      if (looksLikeCredential(s)) { errors[k] = 'The text appears to contain a credential.'; error = E.CREDENTIAL_REFUSED; }
      else if (looksLikeLocation(s)) { errors[k] = 'Descriptive text only — URLs, web addresses and file paths are not accepted here (nothing is fetched).'; error = error ?? E.FETCH_NOT_SUPPORTED; }
    }
  }
  return error;
}
/** @param {Record<string, unknown>} b @param {Record<string, FieldSpec>} spec @param {Record<string, string>} errors @param {readonly string[]} keys */
function readFields(b, spec, errors, keys) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const k of keys) { const r = field(b[k], spec[k]); if (r.error) errors[k] = r.error; else out[k] = r.value; }
  return out;
}
/** Scope: ENTERPRISE (no system) or AI_SYSTEM with a registered system id. @param {Record<string, unknown>} b @param {Record<string, string>} errors */
function scope(b, errors) {
  if (b.scopeKind === 'ENTERPRISE') {
    if (!blank(b.scopeSystemId)) errors.scopeSystemId = 'An enterprise-wide record has no AI system scope.';
    return { scopeKind: 'ENTERPRISE', scopeSystemId: null };
  }
  if (b.scopeKind === 'AI_SYSTEM') {
    if (typeof b.scopeSystemId !== 'string' || !SYSTEM_ID_PATTERN.test(b.scopeSystemId)) errors.scopeSystemId = 'Choose a registered AI system (AIS-…).';
    return { scopeKind: 'AI_SYSTEM', scopeSystemId: /** @type {string} */ (b.scopeSystemId) };
  }
  errors.scopeKind = 'Scope must be ENTERPRISE or AI_SYSTEM.';
  return { scopeKind: 'ENTERPRISE', scopeSystemId: null };
}
const COMMON = Object.freeze({ declaredActor: Object.freeze({ kind: 'text', lim: TEXT_LIMITS.name, label: 'Declared actor', single: true }) });
const REVISE_COMMON = Object.freeze({ changeReason: Object.freeze({ kind: 'text', lim: TEXT_LIMITS.reason, label: 'Reason for the change' }) });

/**
 * Generic create: explicit allowed fields per request, scope when `withScope`, a declared actor and a submission key.
 * @param {unknown} body @param {Record<string, FieldSpec>} spec @param {readonly string[]} createKeys @param {{ withScope?: boolean, extra?: (b: Record<string, unknown>, v: Record<string, any>, errors: Record<string, string>) => void }} [opts]
 */
function validateCreate(body, spec, createKeys, opts = {}) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const allowed = [...createKeys, 'declaredActor', 'submissionKey', ...(opts.withScope ? ['scopeKind', 'scopeSystemId'] : [])];
  const refused = refuseUnknown(b, allowed); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const values = readFields(b, spec, errors, createKeys);
  const actor = field(b.declaredActor, COMMON.declaredActor); if (actor.error) errors.declaredActor = actor.error;
  const sk = submissionKey(b.submissionKey); if (sk.error) errors.submissionKey = sk.error;
  /** @type {Record<string, any>} */
  const v = { ...values, ...(opts.withScope ? scope(b, errors) : {}) };
  if (opts.extra) opts.extra(b, v, errors);
  const scr = screen({ ...values, declaredActor: actor.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { definition: v, declaredActor: /** @type {string} */ (actor.value), submissionKey: /** @type {string} */ (sk.value) } };
}
/**
 * Generic revision: `changes` holds only revisable fields (at least one), plus expected revision, reason, actor and key.
 * @param {unknown} body @param {Record<string, FieldSpec>} spec @param {readonly string[]} revisable
 */
function validateRevise(body, spec, revisable) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'expectedRevision', 'changeReason', 'declaredActor', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!isObj(b.changes)) return invalid({ changes: 'changes must be an object of revised fields.' });
  const c = /** @type {Record<string, unknown>} */ (b.changes);
  const refusedChanges = refuseUnknown(c, revisable); if (refusedChanges) return invalid(refusedChanges.errors, refusedChanges.error);
  const keys = Object.keys(c);
  if (!keys.length) errors.changes = 'Record at least one change.';
  const changes = readFields(c, spec, errors, keys);
  if (!Number.isSafeInteger(b.expectedRevision) || /** @type {number} */ (b.expectedRevision) < 1) errors.expectedRevision = 'expectedRevision must be the current revision number.';
  const reason = field(b.changeReason, REVISE_COMMON.changeReason); if (reason.error) errors.changeReason = reason.error;
  const actor = field(b.declaredActor, COMMON.declaredActor); if (actor.error) errors.declaredActor = actor.error;
  const sk = submissionKey(b.submissionKey); if (sk.error) errors.submissionKey = sk.error;
  const scr = screen({ ...changes, changeReason: reason.value, declaredActor: actor.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { changes, expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value),
    declaredActor: /** @type {string} */ (actor.value), submissionKey: /** @type {string} */ (sk.value) } };
}
/** One reference input: { sourceType, sourceId }. @param {unknown} v @returns {{ value?: { sourceType: string, sourceId: string }, error?: string }} */
export function referenceInput(v) {
  if (!isObj(v)) return { error: 'A reference is { sourceType, sourceId }.' };
  const r = /** @type {Record<string, unknown>} */ (v);
  if (Object.keys(r).some((k) => !['sourceType', 'sourceId'].includes(k))) return { error: 'A reference has only sourceType and sourceId.' };
  if (typeof r.sourceType !== 'string' || !REFERENCE_TYPE_IDS.includes(r.sourceType)) return { error: `Reference type must be one of ${REFERENCE_TYPE_IDS.join(', ')}.` };
  const t = REFERENCE_TYPES[/** @type {keyof typeof REFERENCE_TYPES} */ (r.sourceType)];
  if (typeof r.sourceId !== 'string' || !t.pattern.test(r.sourceId)) return { error: `The identifier is not a valid ${r.sourceType} identifier.` };
  return { value: { sourceType: r.sourceType, sourceId: r.sourceId } };
}
/** @param {unknown} v @param {number} max @param {string} label */
function referenceList(v, max, label) {
  if (blank(v)) return { value: [] };
  if (!Array.isArray(v) || v.length > max) return { error: `${label} must be a list of at most ${max} references.` };
  const out = [];
  for (const x of v) { const r = referenceInput(x); if (r.error) return { error: r.error }; out.push(/** @type {{ sourceType: string, sourceId: string }} */ (r.value)); }
  if (new Set(out.map((r) => `${r.sourceType}:${r.sourceId}`)).size !== out.length) return { error: `${label} must be distinct.` };
  return { value: out };
}

// ---- roles ----------------------------------------------------------------------------------------------------
/** @type {Record<string, FieldSpec>} */
export const ROLE_SPEC = Object.freeze({
  title: { kind: 'text', lim: TEXT_LIMITS.title, label: 'Role title', single: true },
  category: { kind: 'enum', values: ROLE_CATEGORIES, label: 'Functional category' },
  customCategoryLabel: { kind: 'optText', lim: TEXT_LIMITS.label, label: 'Custom category label', single: true },
  description: { kind: 'text', lim: TEXT_LIMITS.description, label: 'Description' },
  responsibilities: { kind: 'list', lim: TEXT_LIMITS.item, max: GOM_LIMITS.responsibilitiesMax, label: 'Responsibilities' },
  declaredAssignee: { kind: 'optText', lim: TEXT_LIMITS.name, label: 'Declared assignee', single: true },
  reportingLine: { kind: 'optText', lim: TEXT_LIMITS.title, label: 'Declared reporting line', single: true },
  effectiveDate: { kind: 'date', label: 'Effective date' },
  status: { kind: 'enum', values: RECORD_STATUSES, label: 'Status' },
});
const ROLE_CREATE = ['title', 'category', 'customCategoryLabel', 'description', 'responsibilities', 'declaredAssignee', 'reportingLine', 'effectiveDate'];
export const ROLE_REVISABLE = Object.freeze([...ROLE_CREATE, 'status']);
/** CUSTOM ⇔ a custom label (checked on the merged state of a revision too). @param {{ category: string, customCategoryLabel: string | null }} r */
export const roleCategoryError = (r) => (r.category === 'CUSTOM' && !r.customCategoryLabel ? 'A CUSTOM role needs a custom category label.'
  : r.category !== 'CUSTOM' && r.customCategoryLabel ? 'A custom category label is only recorded for CUSTOM roles.' : null);
/** @param {unknown} body */
export const validateCreateRole = (body) => validateCreate(body, ROLE_SPEC, ROLE_CREATE, { withScope: true,
  extra: (_b, v, errors) => { if (!errors.category) { const e = roleCategoryError(/** @type {any} */ (v)); if (e) errors.customCategoryLabel = e; } } });
/** @param {unknown} body */
export const validateReviseRole = (body) => validateRevise(body, ROLE_SPEC, ROLE_REVISABLE);

// ---- responsibility assignments --------------------------------------------------------------------------------
/** @type {Record<string, FieldSpec>} */
export const ASSIGNMENT_SPEC = Object.freeze({
  activity: { kind: 'enum', values: GOVERNANCE_ACTIVITIES, label: 'Governance activity' },
  roleId: { kind: 'enum', values: [], label: 'Role' }, // validated by pattern below
  raci: { kind: 'enum', values: RACI_CODES, label: 'Responsibility (R, A, C or I)' },
  rationale: { kind: 'text', lim: TEXT_LIMITS.rationale, label: 'Rationale' },
  status: { kind: 'enum', values: ['WITHDRAWN'], label: 'Status' },
});
/** @param {unknown} body */
export function validateCreateAssignment(body) {
  const spec = { ...ASSIGNMENT_SPEC, roleId: /** @type {FieldSpec} */ ({ kind: 'text', lim: { min: 20, max: 20 }, label: 'Role', single: true }) };
  return validateCreate(body, spec, ['activity', 'roleId', 'raci', 'rationale'], { withScope: true,
    extra: (_b, v, errors) => { if (!errors.roleId && !ID_PATTERNS.role.test(String(v.roleId))) errors.roleId = 'Choose a recorded role (GRL-…).'; } });
}
/** @param {unknown} body */
export const validateReviseAssignment = (body) => validateRevise(body, ASSIGNMENT_SPEC, ['raci', 'status']);

// ---- forums ---------------------------------------------------------------------------------------------------
/** @type {Record<string, FieldSpec>} */
export const FORUM_SPEC = Object.freeze({
  name: { kind: 'text', lim: TEXT_LIMITS.title, label: 'Forum name', single: true },
  purpose: { kind: 'text', lim: TEXT_LIMITS.description, label: 'Declared purpose' },
  chairRoleId: { kind: 'ids', pattern: ID_PATTERNS.role, max: 1, label: 'Chair or coordinator role' },
  participantRoleIds: { kind: 'ids', pattern: ID_PATTERNS.role, max: GOM_LIMITS.participantsMax, optional: true, label: 'Participant roles' },
  responsibilities: { kind: 'list', lim: TEXT_LIMITS.item, max: GOM_LIMITS.responsibilitiesMax, label: 'Forum responsibilities' },
  cadence: { kind: 'enum', values: CADENCES, label: 'Meeting cadence' },
  escalationRoute: { kind: 'optText', lim: TEXT_LIMITS.reference, label: 'Escalation route' },
  charterReference: { kind: 'optText', lim: TEXT_LIMITS.reference, label: 'Charter or policy reference' },
  status: { kind: 'enum', values: RECORD_STATUSES, label: 'Status' },
});
const FORUM_CREATE = ['name', 'purpose', 'chairRoleId', 'participantRoleIds', 'responsibilities', 'cadence', 'escalationRoute', 'charterReference'];
/** Chair is sent as a single id; the spec reads it as a one-element list. @param {unknown} body */
const wrapChair = (body) => (isObj(body) && typeof /** @type {any} */ (body).chairRoleId === 'string' ? { .../** @type {any} */ (body), chairRoleId: [/** @type {any} */ (body).chairRoleId] } : body);
const wrapChairChanges = (/** @type {unknown} */ body) => (isObj(body) && isObj(/** @type {any} */ (body).changes) && typeof /** @type {any} */ (body).changes.chairRoleId === 'string'
  ? { .../** @type {any} */ (body), changes: { .../** @type {any} */ (body).changes, chairRoleId: [/** @type {any} */ (body).changes.chairRoleId] } } : body);
/** @param {Record<string, any>} v */
const unwrapChair = (v) => { if (Array.isArray(v.chairRoleId)) v.chairRoleId = v.chairRoleId[0] ?? null; return v; };
/** @param {unknown} body */
export function validateCreateForum(body) {
  const r = validateCreate(wrapChair(body), FORUM_SPEC, FORUM_CREATE, { withScope: true });
  if (r.ok) unwrapChair(r.value.definition);
  return r;
}
/** @param {unknown} body */
export function validateReviseForum(body) {
  const r = validateRevise(wrapChairChanges(body), FORUM_SPEC, [...FORUM_CREATE, 'status']);
  if (r.ok) unwrapChair(r.value.changes);
  return r;
}

// ---- oversight schedules ---------------------------------------------------------------------------------------
/** @type {Record<string, FieldSpec>} */
export const SCHEDULE_SPEC = Object.freeze({
  forumId: { kind: 'ids', pattern: ID_PATTERNS.forum, max: 1, label: 'Forum' },
  topic: { kind: 'text', lim: TEXT_LIMITS.title, label: 'Review topic', single: true },
  cadence: { kind: 'enum', values: CADENCES, label: 'Cadence' },
  nextReviewDate: { kind: 'optDate', label: 'Next review date' },
  declaredCoordinator: { kind: 'text', lim: TEXT_LIMITS.name, label: 'Declared review coordinator', single: true },
  status: { kind: 'enum', values: RECORD_STATUSES, label: 'Status' },
});
/** @param {unknown} body */
export function validateCreateSchedule(body) {
  const b = isObj(body) && typeof /** @type {any} */ (body).forumId === 'string' ? { .../** @type {any} */ (body), forumId: [/** @type {any} */ (body).forumId] } : body;
  const subjects = isObj(b) ? /** @type {any} */ (b).subjectReferences : undefined;
  const stripped = isObj(b) ? Object.fromEntries(Object.entries(/** @type {any} */ (b)).filter(([k]) => k !== 'subjectReferences')) : b;
  const r = validateCreate(stripped, SCHEDULE_SPEC, ['forumId', 'topic', 'cadence', 'nextReviewDate', 'declaredCoordinator'], { withScope: true });
  if (!r.ok) return r;
  const refs = referenceList(subjects, GOM_LIMITS.scheduleSubjectsMax, 'Linked governance subjects');
  if (refs.error) return invalid({ subjectReferences: refs.error });
  r.value.definition.forumId = r.value.definition.forumId[0];
  r.value.definition.subjectReferences = refs.value;
  return r;
}
/** @param {unknown} body */
export const validateReviseSchedule = (body) => validateRevise(body, SCHEDULE_SPEC, ['topic', 'cadence', 'nextReviewDate', 'declaredCoordinator', 'status']);

// ---- oversight sessions -----------------------------------------------------------------------------------------
/** @type {Record<string, FieldSpec>} */
export const SESSION_SPEC = Object.freeze({
  forumId: { kind: 'ids', pattern: ID_PATTERNS.forum, max: 1, label: 'Forum' },
  scheduleId: { kind: 'ids', pattern: ID_PATTERNS.schedule, max: 1, optional: true, label: 'Schedule' },
  title: { kind: 'text', lim: TEXT_LIMITS.title, label: 'Session title', single: true },
  scheduledDate: { kind: 'date', label: 'Scheduled date' },
  actualDate: { kind: 'optDate', label: 'Recorded session date' },
  declaredChair: { kind: 'text', lim: TEXT_LIMITS.name, label: 'Declared chair', single: true },
  participantNames: { kind: 'list', lim: TEXT_LIMITS.name, max: GOM_LIMITS.participantsMax, optional: true, label: 'Declared participants' },
  agendaTopics: { kind: 'list', lim: TEXT_LIMITS.item, max: GOM_LIMITS.agendaTopicsMax, label: 'Agenda topics' },
  discussionSummary: { kind: 'optText', lim: TEXT_LIMITS.summary, label: 'Discussion summary (structured minutes)' },
  cancellationReason: { kind: 'optText', lim: TEXT_LIMITS.reason, label: 'Cancellation reason' },
  status: { kind: 'enum', values: SESSION_STATUSES, label: 'Session status' },
});
/** @param {unknown} body */
export function validateCreateSession(body) {
  const b = isObj(body) ? { .../** @type {any} */ (body) } : body;
  if (isObj(b)) { const x = /** @type {any} */ (b); if (typeof x.forumId === 'string') x.forumId = [x.forumId]; if (typeof x.scheduleId === 'string') x.scheduleId = [x.scheduleId]; }
  const r = validateCreate(b, SESSION_SPEC, ['forumId', 'scheduleId', 'title', 'scheduledDate', 'declaredChair', 'participantNames', 'agendaTopics']);
  if (!r.ok) return r;
  r.value.definition.forumId = r.value.definition.forumId[0];
  r.value.definition.scheduleId = r.value.definition.scheduleId[0] ?? null;
  return r;
}
/** @param {unknown} body */
export const validateReviseSession = (body) => validateRevise(body, SESSION_SPEC, ['title', 'scheduledDate', 'actualDate', 'declaredChair', 'participantNames', 'agendaTopics', 'discussionSummary', 'cancellationReason', 'status']);

/** POST …/sessions/{id}/references. @param {unknown} body */
export function validateSessionReference(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['sourceType', 'sourceId', 'agendaTopic', 'reason', 'declaredActor', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const ref = referenceInput({ sourceType: b.sourceType, sourceId: b.sourceId }); if (ref.error) errors.sourceId = ref.error;
  const topic = field(b.agendaTopic, { kind: 'optText', lim: TEXT_LIMITS.item, label: 'Agenda topic', single: true }); if (topic.error) errors.agendaTopic = topic.error;
  const reason = field(b.reason, { kind: 'text', lim: TEXT_LIMITS.reason, label: 'Why this record is on the agenda' }); if (reason.error) errors.reason = reason.error;
  const actor = field(b.declaredActor, COMMON.declaredActor); if (actor.error) errors.declaredActor = actor.error;
  const sk = submissionKey(b.submissionKey); if (sk.error) errors.submissionKey = sk.error;
  const scr = screen({ agendaTopic: topic.value, reason: reason.value, declaredActor: actor.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { definition: { ...ref.value, agendaTopic: topic.value ?? null, reason: reason.value }, declaredActor: /** @type {string} */ (actor.value), submissionKey: /** @type {string} */ (sk.value) } };
}

// ---- session outcomes ------------------------------------------------------------------------------------------
/** @param {unknown} body */
export function validateOutcome(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['outcomeType', 'subjectReferenceId', 'rationale', 'declaredDecisionOwner', 'supportingReference', 'supersedesOutcomeId', 'changeReason', 'declaredActor', 'submissionKey']);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const type = field(b.outcomeType, { kind: 'enum', values: OUTCOME_TYPES, label: 'Outcome type' }); if (type.error) errors.outcomeType = type.error;
  if (!blank(b.subjectReferenceId) && (typeof b.subjectReferenceId !== 'string' || !ID_PATTERNS.reference.test(b.subjectReferenceId))) errors.subjectReferenceId = 'The subject must be a session reference (ORF-…).';
  const rationale = field(b.rationale, { kind: 'text', lim: TEXT_LIMITS.rationale, label: 'Rationale' }); if (rationale.error) errors.rationale = rationale.error;
  const owner = field(b.declaredDecisionOwner, { kind: 'text', lim: TEXT_LIMITS.name, label: 'Declared decision owner', single: true }); if (owner.error) errors.declaredDecisionOwner = owner.error;
  const support = field(b.supportingReference, { kind: 'optText', lim: TEXT_LIMITS.reference, label: 'Supporting reference' }); if (support.error) errors.supportingReference = support.error;
  if (!blank(b.supersedesOutcomeId) && (typeof b.supersedesOutcomeId !== 'string' || !ID_PATTERNS.outcome.test(b.supersedesOutcomeId))) errors.supersedesOutcomeId = 'The superseded outcome must be an outcome identifier (OOC-…).';
  const change = field(b.changeReason, { kind: 'optText', lim: TEXT_LIMITS.reason, label: 'Reason for the correction' }); if (change.error) errors.changeReason = change.error;
  if (!blank(b.supersedesOutcomeId) && !change.value && !errors.changeReason) errors.changeReason = 'Explain why the earlier outcome is superseded.';
  if (blank(b.supersedesOutcomeId) && change.value) errors.changeReason = 'A correction reason is recorded only when superseding an earlier outcome.';
  const actor = field(b.declaredActor, COMMON.declaredActor); if (actor.error) errors.declaredActor = actor.error;
  const sk = submissionKey(b.submissionKey); if (sk.error) errors.submissionKey = sk.error;
  const scr = screen({ rationale: rationale.value, declaredDecisionOwner: owner.value, supportingReference: support.value, changeReason: change.value, declaredActor: actor.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { definition: { outcomeType: type.value, subjectReferenceId: blank(b.subjectReferenceId) ? null : b.subjectReferenceId, rationale: rationale.value,
    declaredDecisionOwner: owner.value, supportingReference: support.value ?? null, supersedesOutcomeId: blank(b.supersedesOutcomeId) ? null : b.supersedesOutcomeId, changeReason: change.value ?? null },
    declaredActor: /** @type {string} */ (actor.value), submissionKey: /** @type {string} */ (sk.value) } };
}

// ---- escalations -----------------------------------------------------------------------------------------------
/** @type {Record<string, FieldSpec>} */
export const ESCALATION_SPEC = Object.freeze({
  concernType: { kind: 'enum', values: ESCALATION_CONCERNS, label: 'Concern type' },
  activity: { kind: 'optEnum', values: GOVERNANCE_ACTIVITIES, label: 'Governance activity' },
  concern: { kind: 'text', lim: TEXT_LIMITS.description, label: 'Recorded concern' },
  priority: { kind: 'enum', values: PRIORITIES, label: 'Priority' },
  priorityRationale: { kind: 'text', lim: TEXT_LIMITS.rationale, label: 'Priority rationale' },
  declaredOwner: { kind: 'text', lim: TEXT_LIMITS.name, label: 'Declared escalation owner', single: true },
  targetReviewDate: { kind: 'optDate', label: 'Target review date' },
  referredTo: { kind: 'optText', lim: TEXT_LIMITS.title, label: 'Referred to (declared)', single: true },
  response: { kind: 'optText', lim: TEXT_LIMITS.summary, label: 'Recorded response' },
  dispositionRationale: { kind: 'optText', lim: TEXT_LIMITS.rationale, label: 'Resolution or disposition rationale' },
  status: { kind: 'enum', values: ESCALATION_STATUSES, label: 'Escalation status' },
});
/** @param {unknown} body */
export function validateCreateEscalation(body) {
  const b = isObj(body) ? /** @type {Record<string, unknown>} */ (body) : null;
  const source = b ? { sourceType: b.sourceType, sourceId: b.sourceId, sessionId: b.sessionId } : {};
  const stripped = b ? Object.fromEntries(Object.entries(b).filter(([k]) => !['sourceType', 'sourceId', 'sessionId'].includes(k))) : body;
  const r = validateCreate(stripped, ESCALATION_SPEC, ['concernType', 'activity', 'concern', 'priority', 'priorityRationale', 'declaredOwner', 'targetReviewDate'], { withScope: true });
  if (!r.ok) return r;
  /** @type {Record<string, string>} */
  const errors = {};
  const d = r.value.definition;
  let reference = null;
  if (!blank(source.sourceType) || !blank(source.sourceId)) { const ref = referenceInput({ sourceType: source.sourceType, sourceId: source.sourceId }); if (ref.error) errors.sourceId = ref.error; else reference = ref.value; }
  const sessionId = blank(source.sessionId) ? null : source.sessionId;
  if (sessionId !== null && (typeof sessionId !== 'string' || !ID_PATTERNS.session.test(sessionId))) errors.sessionId = 'The originating session must be a session identifier (OSS-…).';
  const accountability = ACCOUNTABILITY_CONCERNS.includes(d.concernType);
  if (accountability && !d.activity) errors.activity = 'An accountability escalation identifies the governance activity (and its scope).';
  if (!accountability && d.activity) errors.activity = 'A governance activity is recorded only for accountability escalations.';
  if (!accountability && !reference) errors.sourceId = 'This escalation must reference an existing governance record.';
  if (Object.keys(errors).length) return invalid(errors);
  d.reference = reference; d.sessionId = sessionId;
  return r;
}
/** @param {unknown} body */
export const validateReviseEscalation = (body) => validateRevise(body, ESCALATION_SPEC, ['priority', 'priorityRationale', 'declaredOwner', 'targetReviewDate', 'referredTo', 'response', 'dispositionRationale', 'status']);

// ---- follow-up actions -----------------------------------------------------------------------------------------
/** @type {Record<string, FieldSpec>} */
export const ACTION_SPEC = Object.freeze({
  sourceKind: { kind: 'enum', values: ACTION_SOURCE_KINDS, label: 'Action source' },
  description: { kind: 'text', lim: TEXT_LIMITS.description, label: 'Description' },
  declaredOwner: { kind: 'text', lim: TEXT_LIMITS.name, label: 'Declared owner', single: true },
  dueDate: { kind: 'optDate', label: 'Due date' },
  statusReason: { kind: 'optText', lim: TEXT_LIMITS.reason, label: 'Status reason' },
  completionRationale: { kind: 'optText', lim: TEXT_LIMITS.rationale, label: 'Completion rationale' },
  status: { kind: 'enum', values: ACTION_STATUSES, label: 'Action status' },
});
/** @param {unknown} body */
export function validateCreateAction(body) {
  const b = isObj(body) ? /** @type {Record<string, unknown>} */ (body) : null;
  const extra = b ? { sourceId: b.sourceId, references: b.references } : {};
  const stripped = b ? Object.fromEntries(Object.entries(b).filter(([k]) => !['sourceId', 'references'].includes(k))) : body;
  const r = validateCreate(stripped, ACTION_SPEC, ['sourceKind', 'description', 'declaredOwner', 'dueDate']);
  if (!r.ok) return r;
  const d = r.value.definition;
  const pattern = d.sourceKind === 'SESSION' ? ID_PATTERNS.session : ID_PATTERNS.escalation;
  if (typeof extra.sourceId !== 'string' || !pattern.test(extra.sourceId)) return invalid({ sourceId: `The source must be a ${d.sourceKind === 'SESSION' ? 'session (OSS-…)' : 'escalation (GES-…)'} identifier.` });
  const refs = referenceList(extra.references, GOM_LIMITS.actionReferencesMax, 'Linked evidence or record references');
  if (refs.error) return invalid({ references: refs.error });
  d.sourceId = extra.sourceId; d.references = refs.value;
  return r;
}
/** @param {unknown} body */
export const validateReviseAction = (body) => validateRevise(body, ACTION_SPEC, ['description', 'declaredOwner', 'dueDate', 'statusReason', 'completionRationale', 'status']);

// ---- queries ---------------------------------------------------------------------------------------------------
/** As-of date (default: today UTC) — never later than one year ahead. @param {URLSearchParams} params @param {string} today */
export function validateAsOf(params, today) {
  for (const k of params.keys()) if (k !== 'asOf') return invalid({ query: `Unsupported query parameter: ${k}.` });
  const v = params.get('asOf');
  if (v === null || v === '') return { ok: /** @type {const} */ (true), value: { asOf: today, asOfSource: 'TODAY_UTC' } };
  if (!isCalendarDate(v)) return invalid({ asOf: 'asOf must be a UTC calendar date YYYY-MM-DD.' });
  return { ok: /** @type {const} */ (true), value: { asOf: v, asOfSource: 'REQUESTED' } };
}
/** Safe pagination: limit 1..pageMax (default pageDefault), offset ≥ 0; optional status / scope filters. @param {URLSearchParams} params @param {readonly string[]} statuses */
export function validatePage(params, statuses) {
  /** @type {Record<string, string>} */
  const errors = {};
  for (const k of params.keys()) if (!['limit', 'offset', 'status', 'scopeSystemId', 'scope'].includes(k)) errors.query = `Unsupported query parameter: ${k}.`;
  const num = (/** @type {string | null} */ s, /** @type {number} */ d) => (s === null || s === '' ? d : /^\d{1,6}$/.test(s) ? Number(s) : NaN);
  const limit = num(params.get('limit'), GOM_LIMITS.pageDefault), offset = num(params.get('offset'), 0);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > GOM_LIMITS.pageMax) errors.limit = `limit must be 1–${GOM_LIMITS.pageMax}.`;
  if (!Number.isSafeInteger(offset) || offset < 0) errors.offset = 'offset must be a non-negative integer.';
  const status = params.get('status');
  if (status !== null && status !== '' && !statuses.includes(status)) errors.status = `status must be one of ${statuses.join(', ')}.`;
  const scopeParam = params.get('scope');
  if (scopeParam !== null && scopeParam !== '' && scopeParam !== 'ENTERPRISE' && !SYSTEM_ID_PATTERN.test(scopeParam)) errors.scope = 'scope must be ENTERPRISE or a registered AI system identifier.';
  if (params.get('scopeSystemId') !== null) errors.scopeSystemId = 'Use scope=AIS-… to filter by AI system.';
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { limit, offset, status: status || null, scope: scopeParam || null } };
}
/** @param {URLSearchParams} params */
export function validateExportQuery(params) {
  for (const k of params.keys()) if (!['format', 'asOf'].includes(k)) return invalid({ query: `Unsupported query parameter: ${k}.` });
  const f = params.get('format');
  if (f !== 'json' && f !== 'csv') return invalid({ format: 'format must be json or csv.' });
  const a = params.get('asOf');
  if (a !== null && a !== '' && !isCalendarDate(a)) return invalid({ asOf: 'asOf must be a UTC calendar date YYYY-MM-DD.' });
  return { ok: /** @type {const} */ (true), value: { format: /** @type {'json' | 'csv'} */ (f), asOf: a || null } };
}
/** @param {URLSearchParams} params */
export function validateCandidateQuery(params) {
  for (const k of params.keys()) if (k !== 'scope') return invalid({ query: `Unsupported query parameter: ${k}.` });
  const s = params.get('scope');
  if (s === null || s === '' || s === 'ENTERPRISE') return { ok: /** @type {const} */ (true), value: { scopeSystemId: null } };
  if (!SYSTEM_ID_PATTERN.test(s)) return invalid({ scope: 'scope must be ENTERPRISE or a registered AI system identifier.' });
  return { ok: /** @type {const} */ (true), value: { scopeSystemId: s } };
}

// ---- identifiers / keys ----------------------------------------------------------------------------------------
/** @param {keyof typeof ID_PREFIX} kind @param {() => string} g */
export const generateId = (kind, g) => ID_PREFIX[kind] + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
/** Conservative duplicate key: NFKC, lower case, whitespace collapsed. @param {string} s */
export const normalizeKey = (s) => s.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();
/** @param {string | null} scopeSystemId */
export const scopeKey = (scopeSystemId) => scopeSystemId ?? 'ENTERPRISE';

export const GOM_SETTINGS = Object.freeze({
  roleCategories: ROLE_CATEGORIES, scopeKinds: SCOPE_KINDS, recordStatuses: RECORD_STATUSES, activities: GOVERNANCE_ACTIVITIES, ownershipActivity: OWNERSHIP_ACTIVITY, raciCodes: RACI_CODES,
  accountabilityStates: ACCOUNTABILITY_STATES, ownershipComparisonStates: OWNERSHIP_COMPARISON_STATES, cadences: CADENCES, scheduleDueStates: SCHEDULE_DUE_STATES, sessionStatuses: SESSION_STATUSES,
  outcomeTypes: OUTCOME_TYPES, escalationConcerns: ESCALATION_CONCERNS, accountabilityConcerns: ACCOUNTABILITY_CONCERNS, priorities: PRIORITIES, escalationStatuses: ESCALATION_STATUSES,
  actionStatuses: ACTION_STATUSES, openActionStatuses: OPEN_ACTION_STATUSES, actionSourceKinds: ACTION_SOURCE_KINDS, referenceStates: REFERENCE_STATES, identityState: IDENTITY_STATE,
  referenceTypes: Object.fromEntries(Object.entries(REFERENCE_TYPES).map(([k, v]) => [k, { label: v.label, scope: v.scope, module: v.module }])), limits: GOM_LIMITS, textLimits: TEXT_LIMITS,
});
