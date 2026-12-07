/**
 * QUICKWIN-24 — Enterprise AI incident management & response assurance contract.
 *
 * Everything in this capability is a RECORD of what an unverified local user reported, decided or declared:
 *   - an incident record never establishes that an AI system failed, that a security breach occurred, that a supplier
 *     caused an outage or that a legal violation took place; CONFIRMED_RECORDED means "recorded as confirmed by an
 *     unverified local actor", never an independent confirmation;
 *   - severity is a recorded human declaration with a stated basis — never inferred from a risk tier, an alert severity,
 *     an evaluation result or a regulatory category, and never a score;
 *   - links to QW10–QW23 records are explicit, validated, read-only references; causality is never inferred from a
 *     link, a lineage relationship, a supplier dependency, temporal proximity or a monitoring alert;
 *   - response actions record what people report doing; nothing is executed (no model is disabled, no credential is
 *     revoked, no infrastructure is changed, nobody is contacted, no notification is submitted);
 *   - regulatory reporting reviews are recorded human reviews; no serious-incident determination and no legal
 *     deadline is calculated, and nothing is ever sent to an authority;
 *   - closing an incident never clears an alert, resolves a risk, authorizes a system or confirms that external
 *     obligations were met.
 */
import { FORBIDDEN_CHARS, normalizeText } from './systemRegistrationContract.mjs';
import { looksLikeCredential } from './agentRuntimeContract.mjs';
import { looksLikeLocation, isCalendarDate, OPERATOR_ROLES } from './regulatoryCrosswalkContract.mjs';

export const INCIDENT_METHOD_VERSION = 'incident-management-v1';
export const EXPORT_SCHEMA_VERSION = 'prasastek.ai-incident-export/1';
export { OPERATOR_ROLES };

// ---- enumerations -------------------------------------------------------------------------------------------
export const CATEGORIES = Object.freeze(['MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT', 'DATA_QUALITY_OR_INPUT_INTEGRITY', 'BIAS_OR_FAIRNESS_CONCERN', 'LLM_OR_RAG_SAFETY_ISSUE',
  'PROMPT_INJECTION_OR_TOOL_MISUSE', 'AGENTIC_BEHAVIOR_CONCERN', 'SECURITY_OR_PRIVACY_CONCERN', 'SUPPLIER_OR_EXTERNAL_SERVICE_DISRUPTION', 'UNAUTHORIZED_OR_UNEXPECTED_AI_USE',
  'OTHER_AI_GOVERNANCE_CONCERN']);
export const DETECTION_SOURCES = Object.freeze(['USER_OR_CUSTOMER_REPORT', 'INTERNAL_STAFF_REPORT', 'GOVERNANCE_MONITORING_ALERT', 'MODEL_EVALUATION', 'SECURITY_TEAM', 'SUPPLIER_NOTICE',
  'AUDIT_OR_REVIEW', 'OTHER_DECLARED']);
/** Recorded classification. CONFIRMED_RECORDED is a recorded human statement, never an independent confirmation. */
export const CLASSIFICATIONS = Object.freeze(['SUSPECTED', 'CONFIRMED_RECORDED', 'UNDETERMINED', 'NOT_SUBSTANTIATED_RECORDED']);
export const RATIONALE_CLASSIFICATIONS = Object.freeze(['CONFIRMED_RECORDED', 'NOT_SUBSTANTIATED_RECORDED']);
/** Recorded severity — a human declaration with a stated basis. UNDETERMINED when information is insufficient. */
export const SEVERITIES = Object.freeze(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNDETERMINED']);
export const SEVERITY_BASIS_KEYS = Object.freeze(['affectedPeople', 'serviceDisruption', 'businessOperations', 'dataConfidentialityIntegrity', 'safety', 'fairness', 'regulatoryContractual', 'uncertaintyGaps']);
export const STATUSES = Object.freeze(['REPORTED', 'TRIAGED', 'INVESTIGATING', 'RESPONSE_IN_PROGRESS', 'RECOVERING', 'POST_INCIDENT_REVIEW', 'CLOSED']);
export const INVESTIGATION_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'FINDINGS_RECORDED', 'CONCLUDED_RECORDED']);
export const REVISION_EVENTS = Object.freeze(['REGISTERED', 'TRIAGE_REVISED', 'STATUS_CHANGED', 'RETRIAGED', 'CLOSED', 'REOPENED']);
export const CLOSURE_DISPOSITIONS = Object.freeze(['RESPONSE_COMPLETED_RECORDED', 'NOT_SUBSTANTIATED_RECORDED', 'DUPLICATE_OF_OTHER_RECORD', 'RISK_ACCEPTED_RECORDED', 'OTHER_RECORDED']);
export const OPEN_ACTION_DISPOSITIONS = Object.freeze(['CARRIED_FORWARD_RECORDED', 'ACCEPTED_AS_OPEN_RECORDED']);
export const EVIDENCE_BASIS_STATES = Object.freeze(['EVIDENCE_LINKED', 'EXCEPTION_DOCUMENTED']);
// ---- source links ----
export const LINK_RELATIONSHIPS = Object.freeze(['REPORTED_IN_CONNECTION', 'INVESTIGATION_CONTEXT', 'POTENTIAL_CONTRIBUTING_FACTOR', 'RECORDED_CAUSAL_FINDING']);
/** Existing QW13–QW23 records an incident may reference (read-only). `scope: 'SYSTEM'` ⇒ the record must belong to the incident's primary or an explicitly linked affected system. */
export const SOURCE_TYPES = Object.freeze({
  GOVERNANCE_ALERT: Object.freeze({ pattern: /^GAL-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW16 governance alert (an observation — never proof of an incident)' }),
  EVIDENCE: Object.freeze({ pattern: /^EVD-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW14 evidence record (submitted, not verified)' }),
  CONTROL_MAPPING: Object.freeze({ pattern: /^CMP-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW13 control mapping' }),
  GOVERNANCE_REVIEW: Object.freeze({ pattern: /^GRV-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW15 governance review' }),
  DRIFT_EVALUATION: Object.freeze({ pattern: /^DME-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW17 drift evaluation' }),
  PERFORMANCE_EVALUATION: Object.freeze({ pattern: /^PME-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW18 performance / fairness evaluation' }),
  LLM_RAG_EVALUATION: Object.freeze({ pattern: /^LEV-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW19 LLM / RAG evaluation' }),
  AGENT_RUNTIME_RUN: Object.freeze({ pattern: /^ARN-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW20 recorded agent run (trace as recorded)' }),
  AGENT_RUNTIME_EVALUATION: Object.freeze({ pattern: /^AEL-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW20 retrospective agent runtime evaluation' }),
  AI_LINEAGE_COMPONENT: Object.freeze({ pattern: /^LCM-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW21 lineage component' }),
  AI_LINEAGE_RELATIONSHIP: Object.freeze({ pattern: /^LRL-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW21 declared lineage relationship (dependency — not causality)' }),
  AI_BOM_SNAPSHOT: Object.freeze({ pattern: /^LBS-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW21 AI-BOM snapshot' }),
  THIRD_PARTY_DEPENDENCY: Object.freeze({ pattern: /^TPD-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW22 declared supplier dependency (not a cause)' }),
  THIRD_PARTY_ASSESSMENT: Object.freeze({ pattern: /^TPA-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW22 supplier assessment' }),
  REGULATORY_APPLICABILITY: Object.freeze({ pattern: /^RCA-[0-9A-F]{16}$/, scope: 'SYSTEM', label: 'QW23 recorded applicability determination' }),
  REGULATORY_REQUIREMENT: Object.freeze({ pattern: /^RCR-[0-9A-F]{16}$/, scope: 'CATALOG', label: 'QW23 requirement reference (pinned revision)' }),
});
export const SOURCE_TYPE_IDS = Object.freeze(Object.keys(SOURCE_TYPES));
export const LINK_STATES = Object.freeze(['AVAILABLE', 'WITHDRAWN', 'SUPERSEDED', 'INTEGRITY_CHECK_FAILED', 'EXPIRED_DECLARED', 'NOT_FOUND']);
// ---- actions ----
export const ACTION_TYPES = Object.freeze(['INVESTIGATION', 'CONTAINMENT', 'MITIGATION', 'RECOVERY', 'CORRECTIVE_ACTION', 'PREVENTIVE_ACTION', 'STAKEHOLDER_COMMUNICATION', 'REGULATORY_ASSESSMENT',
  'FOLLOW_UP_VALIDATION']);
export const ACTION_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED_RECORDED', 'BLOCKED', 'CANCELLED_WITH_REASON']);
export const OPEN_ACTION_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED']);
export const TERMINAL_ACTION_STATUSES = Object.freeze(['COMPLETED_RECORDED', 'CANCELLED_WITH_REASON']);
// ---- regulatory reporting review ----
export const REPORTING_DISPOSITIONS = Object.freeze(['NOT_ASSESSED', 'LEGAL_REVIEW_REQUIRED', 'POTENTIALLY_RELEVANT', 'NOT_RELEVANT_RECORDED', 'REVIEW_COMPLETED_RECORDED']);
export const REPORTING_CONCLUDED = Object.freeze(['NOT_RELEVANT_RECORDED', 'REVIEW_COMPLETED_RECORDED']);
export const NOTIFICATION_STATUSES = Object.freeze(['NOT_RECORDED', 'NOT_APPLICABLE_RECORDED', 'NOT_SUBMITTED_RECORDED', 'SUBMISSION_DECLARED_EXTERNALLY']);
// ---- post-incident review ----
export const ROOT_CAUSE_STATES = Object.freeze(['NOT_DETERMINED', 'HYPOTHESIS_RECORDED', 'CONCLUSION_RECORDED']);

export const SYSTEM_ID_PATTERN = /^AIS-[0-9A-F]{12}$/;
export const ID_PATTERNS = Object.freeze({ incident: /^INC-[0-9A-F]{16}$/, action: /^INA-[0-9A-F]{16}$/, link: /^INL-[0-9A-F]{16}$/, reportingReview: /^IRR-[0-9A-F]{16}$/ });
const EVIDENCE_ID_PATTERN = /^EVD-[0-9A-F]{16}$/;
const REQUIREMENT_ID_PATTERN = /^RCR-[0-9A-F]{16}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Declared occurrence / discovery: a calendar date or a UTC date-time to the minute or second. */
const DECLARED_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?Z)?$/;

export const INC_LIMITS = Object.freeze({
  incidentsPerSystemMax: 500, revisionsMax: 200, affectedSystemsMax: 10, linksPerIncidentMax: 100, actionsPerIncidentMax: 100, actionRevisionsMax: 100, actionEvidenceMax: 5,
  reportingReviewsMax: 50, postReviewRevisionsMax: 50, eventsPerIncidentMax: 2000, candidatesPerTypeMax: 50, listMax: 500, exportMaxBytes: 4 * 1024 * 1024,
});
export const INC_MAX_REQUEST_BYTES = 32 * 1024;
export const TEXT_LIMITS = Object.freeze({
  title: Object.freeze({ min: 5, max: 200 }), description: Object.freeze({ min: 10, max: 2000 }), name: Object.freeze({ min: 2, max: 100 }), impact: Object.freeze({ min: 5, max: 1200 }),
  rationale: Object.freeze({ min: 10, max: 1200 }), affirmative: Object.freeze({ min: 25, max: 1200 }), basis: Object.freeze({ min: 3, max: 400 }), reason: Object.freeze({ min: 10, max: 500 }),
  references: Object.freeze({ min: 3, max: 500 }), linkReason: Object.freeze({ min: 10, max: 500 }), action: Object.freeze({ min: 10, max: 1000 }), review: Object.freeze({ min: 10, max: 2000 }),
  jurisdiction: Object.freeze({ min: 2, max: 200 }),
});

export const INC_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  controlMappingEffect: 'NONE',
  evidenceEffect: 'NONE',
  governanceReviewEffect: 'NONE',
  alertEffect: 'NONE',
  regulatoryApplicabilityEffect: 'NONE',
  supplierRecordEffect: 'NONE',
  lineageRecordEffect: 'NONE',
  incidentConfirmation: 'NOT_PERFORMED',
  causalityInference: 'NOT_PERFORMED',
  severityInference: 'NOT_PERFORMED',
  seriousIncidentDetermination: 'NOT_PERFORMED',
  legalDeadlineCalculation: 'NOT_PERFORMED',
  externalNotification: 'NONE',
  technicalActionExecution: 'NONE',
  remoteFetching: 'NONE',
  actorIdentity: 'UNVERIFIED',
  meaning: 'Incident records document what an unverified local user reported, decided and declared. A record does not establish that an AI system failed, that a security breach occurred, that a supplier caused an outage or that a legal violation took place.',
  severity: 'Severity is a recorded human declaration with a stated basis. It is never inferred from an AI risk tier, a monitoring alert severity, an evaluation result or a regulatory category.',
  response: 'Response actions record what people report doing. PRASASTEK AI executes nothing: no model is disabled, no credential revoked, no infrastructure changed, nobody contacted and no notification submitted.',
  closure: 'Closing an incident does not clear a governance alert, eliminate risk, authorize a system or confirm that external obligations were met.',
});
export const INC_PROVENANCE = Object.freeze({
  label: 'AI Incident Management',
  storage: 'local-sqlite-database',
  durability: 'Incident revisions, status transitions, source links, response actions and their revisions, reporting reviews, post-incident reviews and timeline events are written in single IMMEDIATE transactions to the local SQLite registry database and retained across API restarts.',
  limitations: 'Recorded by an unverified local user. QW10–QW23 records are referenced read-only and never modified. Ordinary SQLite history: not tamper-proof or audit-certified.',
});
export const INC_LIMITATIONS = Object.freeze([
  'An incident record does not establish that an AI system failed, a security breach occurred, a supplier caused an outage or a legal violation took place.',
  'CONFIRMED_RECORDED is a statement recorded by an unverified local actor — PRASASTEK AI does not independently confirm incidents.',
  'Severity is a recorded human declaration — never inferred from risk tiers, alert severities, evaluation results or regulatory categories, and never a score.',
  'Links to governance records are explicit references; causality is never inferred from links, lineage, supplier dependencies, timing or alerts.',
  'Response actions are declarations of what people report doing; nothing is executed and operational completion is not validated.',
  'No serious-incident determination, no legal reporting deadline and no notification to any authority; regulatory reporting reviews require human legal review.',
  'Closing an incident does not clear alerts, resolve risk, authorize a system or confirm that external obligations were met.',
  'Reporter, actor and reviewer identities are declared text and are not verified; there is no production IAM / RBAC.',
  'The SQLite history is not a tamper-proof audit ledger.',
]);
export const METHODS = Object.freeze({
  lifecycle: 'Controlled transitions: REPORTED → TRIAGED → INVESTIGATING → RESPONSE_IN_PROGRESS → RECOVERING → POST_INCIDENT_REVIEW → CLOSED (one step forward at a time). Re-triage returns an incident in INVESTIGATING … POST_INCIDENT_REVIEW to TRIAGED; reopening returns a CLOSED incident to INVESTIGATING. Every transition needs a documented reason and the expected current revision.',
  closure: 'An incident is closed only from POST_INCIDENT_REVIEW, with a closure rationale, a recorded post-incident review, a disposition for every open response action, and either at least one admissible linked evidence record or a documented evidence exception.',
  counts: 'Overview counts are numbers of incident records in which this AI system is the primary or an explicitly linked affected system, by their current recorded status, severity and classification. The denominator is stated; UNDETERMINED is counted as its own value.',
});

const ERR = (/** @type {string} */ code, /** @type {number} */ status, /** @type {string} */ message) => Object.freeze({ code: `AI_INCIDENT_${code}`, status, message });
export const INC_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: ERR('INVALID_INPUT', 400, 'The incident request has invalid or missing fields.'),
  INVALID_SYSTEM_ID: ERR('INVALID_SYSTEM_ID', 400, 'The AI system identifier is not a valid locally registered system identifier.'),
  ACTOR_NOT_ACCEPTED: ERR('ACTOR_NOT_ACCEPTED', 400, 'A verified identity cannot be supplied: no verified identity exists in this build. Reporter, actor and reviewer names are recorded as declared, unverified text.'),
  VERIFICATION_NOT_ACCEPTED: ERR('VERIFICATION_NOT_ACCEPTED', 400, 'Verification states cannot be supplied: reporter identity and evidence are recorded as unverified in this build.'),
  DETERMINATION_NOT_ACCEPTED: ERR('DETERMINATION_NOT_ACCEPTED', 400, 'Legal, serious-incident, compliance, authorization, risk-decision, deadline and causality determinations cannot be supplied: they are never made by PRASASTEK AI.'),
  STATE_NOT_ACCEPTED: ERR('STATE_NOT_ACCEPTED', 400, 'Identifiers, revisions, statuses, timestamps and derived states are decided by the server. Classification and severity are recorded during triage, and status changes use a transition.'),
  EXECUTION_NOT_SUPPORTED: ERR('EXECUTION_NOT_SUPPORTED', 400, 'Technical actions are never executed: PRASASTEK AI does not disable models, revoke credentials, change infrastructure, contact anyone or submit notifications. Record what people report doing instead.'),
  FETCH_NOT_SUPPORTED: ERR('FETCH_NOT_SUPPORTED', 400, 'URLs, file paths, connectors and remote fetching are not supported. Describe sources as text and link existing records by identifier.'),
  CREDENTIAL_REFUSED: ERR('CREDENTIAL_REFUSED', 400, 'The content looks like a real credential. Synthetic demonstrations must never contain credentials. Nothing was recorded.'),
  LOCAL_ONLY: ERR('LOCAL_ONLY', 403, 'Incident management is restricted to local loopback clients in this demonstration (no verified identity exists).'),
  FIXTURE_READ_ONLY: ERR('FIXTURE_READ_ONLY', 403, 'Synthetic fixture systems are read-only; incidents can be recorded for locally registered systems only.'),
  NOT_FOUND: ERR('SYSTEM_NOT_FOUND', 404, 'No locally registered AI system has this identifier.'),
  INCIDENT_NOT_FOUND: ERR('INCIDENT_NOT_FOUND', 404, 'No incident with this identifier is recorded for this AI system.'),
  ACTION_NOT_FOUND: ERR('ACTION_NOT_FOUND', 404, 'No response action with this identifier is recorded for this incident.'),
  METHOD_NOT_ALLOWED: ERR('METHOD_NOT_ALLOWED', 405, 'This method is not supported for this resource.'),
  PRIMARY_SYSTEM_REQUIRED: ERR('PRIMARY_SYSTEM_REQUIRED', 409, 'Changes to an incident are recorded through its primary AI system. Affected systems can read it.'),
  AFFECTED_SYSTEM_INVALID: ERR('AFFECTED_SYSTEM_INVALID', 409, 'Affected systems must be existing, distinct locally registered AI systems other than the primary system.'),
  DUPLICATE_INCIDENT: ERR('DUPLICATE_INCIDENT', 409, 'An open incident with the same title is already recorded for this AI system. Open it instead of recording a duplicate.'),
  INVALID_TRANSITION: ERR('INVALID_TRANSITION', 409, 'This status transition is not allowed. Incidents move one step forward at a time; re-triage returns to TRIAGED and only a CLOSED incident can be reopened.'),
  TRANSITION_PREREQUISITE: ERR('TRANSITION_PREREQUISITE', 409, 'The transition prerequisites are not recorded yet.'),
  CLOSURE_PREREQUISITES: ERR('CLOSURE_PREREQUISITES', 409, 'The incident cannot be closed yet: the closure prerequisites are not all recorded. Nothing was changed.'),
  INCIDENT_CLOSED: ERR('INCIDENT_CLOSED', 409, 'This incident is closed and kept read-only. Reopen it with a documented reason to record further changes.'),
  INCIDENT_NOT_TRIAGED: ERR('INCIDENT_NOT_TRIAGED', 409, 'A post-incident review can be recorded once the incident has been triaged.'),
  SOURCE_NOT_FOUND: ERR('SOURCE_NOT_FOUND', 409, 'The linked record must be an existing record of this incident’s primary or an explicitly linked affected AI system.'),
  SOURCE_OUT_OF_SCOPE: ERR('SOURCE_OUT_OF_SCOPE', 409, 'The linked record belongs to an AI system that is not in this incident’s scope. Link that system as an affected system first (its records keep their own ownership rules).'),
  EVIDENCE_NOT_ADMISSIBLE: ERR('EVIDENCE_NOT_ADMISSIBLE', 409, 'Withdrawn, superseded, expired or integrity-failed evidence cannot be linked as supporting evidence.'),
  DUPLICATE_LINK: ERR('DUPLICATE_LINK', 409, 'This record is already linked to the incident with the same relationship.'),
  REQUIREMENT_NOT_FOUND: ERR('REQUIREMENT_NOT_FOUND', 409, 'The regulatory reference must be an existing QW23 requirement.'),
  ACTION_TERMINAL: ERR('ACTION_TERMINAL', 409, 'This response action is recorded as completed or cancelled and kept read-only.'),
  STALE_REVISION: ERR('STALE_REVISION', 409, 'The record changed after you opened it. Review the latest revision before trying again.'),
  NO_CHANGE: ERR('NO_CHANGE', 409, 'The requested values equal the current revision; no revision was recorded.'),
  SUBMISSION_CONFLICT: ERR('SUBMISSION_CONFLICT', 409, 'This submission key was already used for a different request.'),
  RETIRED: ERR('SYSTEM_RETIRED', 409, 'Retired AI systems are kept read-only; incidents cannot be recorded or changed for them.'),
  CAPACITY: ERR('CAPACITY', 409, 'The demonstration limit for incident records has been reached. Nothing was saved.'),
  EXPORT_TOO_LARGE: ERR('EXPORT_TOO_LARGE', 413, 'The export is larger than the demonstration limit. Nothing was exported.'),
  REQUEST_TOO_LARGE: ERR('REQUEST_TOO_LARGE', 413, `The request is larger than the demonstration limit (${INC_MAX_REQUEST_BYTES} bytes). Nothing was recorded.`),
  UNSUPPORTED_MEDIA_TYPE: ERR('UNSUPPORTED_MEDIA_TYPE', 415, 'Requests must be sent as application/json.'),
  UNAVAILABLE: ERR('UNAVAILABLE', 503, 'Incident storage is unavailable. Nothing was changed.'),
  WRITE_FAILED: ERR('WRITE_FAILED', 503, 'The incident record could not be durably saved. Nothing was changed.'),
});
const E = INC_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} IncError */

// ---- forged-field detection -----------------------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'actorIdentity', 'authenticatedUser', 'verifiedActor', 'verifiedReporter', 'reporterIdentity',
  'reporterUserId', 'verifiedReviewer', 'reviewerIdentity', 'legalReviewer', 'approvedBy'];
const VERIFICATION_KEYS = ['verified', 'verification', 'verificationStatus', 'verifiedBy', 'independentlyVerified', 'actorVerification', 'reporterVerification', 'reporterVerified', 'identityVerified',
  'evidenceVerification', 'evidenceVerified', 'reviewerVerification', 'attested', 'attestation', 'signature', 'confirmedByPlatform', 'independentlyConfirmed', 'operationallyValidated', 'completionVerified'];
const DETERMINATION_KEYS = ['seriousIncident', 'isSeriousIncident', 'seriousIncidentDetermination', 'legalDetermination', 'legalViolation', 'breachConfirmed', 'securityBreach', 'reportingDeadline',
  'deadline', 'legalDeadline', 'notificationDeadline', 'reportable', 'mustReport', 'statutoryReportingComplete', 'compliant', 'compliance', 'complianceStatus', 'certified', 'authorized',
  'authorization', 'authorizationStatus', 'approved', 'approval', 'riskDecision', 'decision', 'riskTier', 'riskScore', 'score', 'severityScore', 'causedBy', 'rootCauseConfirmed', 'causality',
  'supplierAtFault', 'alertResolved', 'resolveAlert', 'clearAlert', 'acknowledgeAlert', 'riskEliminated'];
const STATE_KEYS = ['incidentId', 'actionId', 'linkId', 'reviewId', 'systemId', 'revision', 'currentRevision', 'createdAt', 'updatedAt', 'recordedAt', 'status', 'previousStatus', 'eventType',
  'state', 'liveState', 'sourceSystemId', 'sourceRevisionAtLink', 'sha256', 'digest', 'editionId', 'requirementRevision', 'evidenceBasisState', 'unresolvedAtClosure', 'closedAt'];
const REGISTRATION_STATE_KEYS = ['classification', 'severity', 'investigationStatus', 'classificationRationale', 'severityRationale', 'severityBasis', 'closureRationale'];
const EXECUTION_KEYS = ['execute', 'executed', 'run', 'command', 'script', 'shell', 'disableModel', 'disable', 'rollbackModel', 'revokeCredentials', 'revoke', 'rotateKeys', 'blockTraffic',
  'changeInfrastructure', 'notifyCustomers', 'contactCustomers', 'sendEmail', 'sendNotification', 'notify', 'notifyRegulator', 'submitToRegulator', 'submitNotification', 'webhook', 'callback', 'automate'];
const FETCH_KEYS = ['url', 'uri', 'href', 'link', 'fetch', 'fetchUrl', 'crawl', 'download', 'path', 'filePath', 'file', 'endpoint', 'connector', 'apiKey', 'credentials', 'secret', 'password', 'token',
  'sql', 'query', 'expression', 'code', 'eval'];

/** @param {Record<string, unknown>} b @param {readonly string[]} allowed @param {readonly string[]} [extraState] @returns {{ error: IncError, errors: Record<string, string> } | null} */
function refuseUnknown(b, allowed, extraState = []) {
  const unknown = Object.keys(b).filter((k) => !allowed.includes(k));
  if (!unknown.length) return null;
  const any = (/** @type {readonly string[]} */ keys) => unknown.some((k) => keys.includes(k));
  if (any(DETERMINATION_KEYS)) return { error: E.DETERMINATION_NOT_ACCEPTED, errors: { determination: E.DETERMINATION_NOT_ACCEPTED.message } };
  if (any(VERIFICATION_KEYS)) return { error: E.VERIFICATION_NOT_ACCEPTED, errors: { verification: E.VERIFICATION_NOT_ACCEPTED.message } };
  if (any(ACTOR_KEYS)) return { error: E.ACTOR_NOT_ACCEPTED, errors: { actor: E.ACTOR_NOT_ACCEPTED.message } };
  if (any(EXECUTION_KEYS)) return { error: E.EXECUTION_NOT_SUPPORTED, errors: { execution: E.EXECUTION_NOT_SUPPORTED.message } };
  if (any(FETCH_KEYS)) return { error: E.FETCH_NOT_SUPPORTED, errors: { fetch: E.FETCH_NOT_SUPPORTED.message } };
  if (any(STATE_KEYS) || any(extraState)) return { error: E.STATE_NOT_ACCEPTED, errors: { state: E.STATE_NOT_ACCEPTED.message } };
  return { error: E.INVALID_INPUT, errors: { form: `Unsupported field(s): ${unknown.slice(0, 5).join(', ')}.` } };
}
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {Record<string, string>} errors @param {IncError} [error] */
const invalid = (errors, error = E.INVALID_INPUT) => ({ ok: /** @type {const} */ (false), error, fieldErrors: errors });
/** @param {unknown} v @param {{ min: number, max: number }} lim @param {string} label @returns {{ value?: string, error?: string }} */
function text(v, lim, label) {
  if (typeof v !== 'string') return { error: `${label} is required.` };
  if (v.length > lim.max * 4) return { error: `${label} must be at most ${lim.max} characters.` };
  if (FORBIDDEN_CHARS.test(v)) return { error: `${label} contains unsupported control characters.` };
  const t = normalizeText(v, true);
  if (t.length < lim.min) return { error: `${label} must be at least ${lim.min} characters.` };
  if (t.length > lim.max) return { error: `${label} must be at most ${lim.max} characters.` };
  return { value: t };
}
/** @param {unknown} v @param {{ min: number, max: number }} lim @param {string} label @returns {{ value?: string | null, error?: string }} */
const optionalText = (v, lim, label) => (v === undefined || v === null || v === '' ? { value: null } : text(v, lim, label));
const submissionKey = (/** @type {unknown} */ v) => (typeof v === 'string' && SUBMISSION_KEY_PATTERN.test(v) ? { value: v } : { error: 'Submission key must be a lowercase UUID.' });
const oneOf = (/** @type {unknown} */ v, /** @type {readonly string[]} */ values) => typeof v === 'string' && values.includes(v);
const intMin = (/** @type {unknown} */ v, /** @type {number} */ min) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= min;
/** @param {Record<string, string | null | undefined>} fields @param {Record<string, string>} errors @returns {IncError | null} */
function screen(fields, errors) {
  /** @type {IncError | null} */
  let error = null;
  for (const [k, v] of Object.entries(fields)) {
    if (!v) continue;
    if (looksLikeCredential(v)) { errors[k] = 'The text appears to contain a credential.'; error = E.CREDENTIAL_REFUSED; }
    else if (looksLikeLocation(v)) { errors[k] = 'Descriptive text only — URLs, web addresses and file paths are not accepted here (nothing is fetched).'; error = error ?? E.FETCH_NOT_SUPPORTED; }
  }
  return error;
}
/** @param {unknown} v @param {string} label @returns {{ value?: string | null, error?: string }} */
const optionalDate = (v, label) => (v === undefined || v === null || v === '' ? { value: null } : isCalendarDate(v) ? { value: /** @type {string} */ (v) } : { error: `${label} must be a calendar date YYYY-MM-DD.` });
/**
 * Declared occurrence / discovery time: optional, a calendar date or a UTC date-time, not more than one day after `now`.
 * @param {unknown} v @param {string} label @param {Date} now @returns {{ value?: string | null, error?: string }}
 */
export function declaredTime(v, label, now) {
  if (v === undefined || v === null || v === '') return { value: null };
  if (typeof v !== 'string' || !DECLARED_TIME_PATTERN.test(v) || !isCalendarDate(v.slice(0, 10))) return { error: `${label} must be a date (YYYY-MM-DD) or a UTC date-time (YYYY-MM-DDTHH:MMZ).` };
  const t = Date.parse(v.length === 10 ? `${v}T00:00:00Z` : v);
  if (Number.isNaN(t)) return { error: `${label} is not a valid date.` };
  if (t > now.getTime() + 86400000) return { error: `${label} cannot be in the future.` };
  return { value: v };
}
/** @param {unknown} v @returns {v is boolean} */
const isBool = (v) => typeof v === 'boolean';

/** Severity basis: an object of up to eight declared factors (each optional text). @param {unknown} v @param {Record<string, string>} errors */
function severityBasis(v, errors) {
  if (v === undefined || v === null) return {};
  if (!isObj(v)) { errors.severityBasis = 'The severity basis must be an object of declared factors.'; return {}; }
  const b = /** @type {Record<string, unknown>} */ (v);
  const unknown = Object.keys(b).filter((k) => !SEVERITY_BASIS_KEYS.includes(k));
  if (unknown.length) { errors.severityBasis = `Unsupported severity basis factor(s): ${unknown.slice(0, 4).join(', ')}.`; return {}; }
  /** @type {Record<string, string>} */
  const out = {};
  for (const k of SEVERITY_BASIS_KEYS) {
    const t = optionalText(b[k], TEXT_LIMITS.basis, `Severity basis (${k})`);
    if (t.error) { errors.severityBasis = t.error; return {}; }
    if (t.value) out[k] = t.value;
  }
  return out;
}

// ---- registration ---------------------------------------------------------------------------------------------
const REGISTER_FIELDS = Object.freeze(['title', 'description', 'category', 'detectionSource', 'occurredAt', 'discoveredAt', 'reporterName', 'reportedSeverity', 'impactDescription', 'businessImpact',
  'assignedOwner', 'affectedSystemIds', 'triageDueOn', 'regulatoryReviewRequired', 'submissionKey']);
/** @param {unknown} v @param {Record<string, string>} errors @param {string} [primary] */
function affectedIds(v, errors, primary) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > INC_LIMITS.affectedSystemsMax || v.some((x) => typeof x !== 'string' || !SYSTEM_ID_PATTERN.test(x))) {
    errors.affectedSystemIds = `Affected systems must be a list of at most ${INC_LIMITS.affectedSystemsMax} registered AI system identifiers (AIS-…).`; return [];
  }
  if (new Set(v).size !== v.length || (primary && v.includes(primary))) { errors.affectedSystemIds = 'Affected systems must be distinct and must not repeat the primary system.'; return []; }
  return [.../** @type {string[]} */ (v)].sort();
}
/**
 * POST …/incidents. Classification, severity and status are server-defaulted (SUSPECTED / UNDETERMINED / REPORTED).
 * @param {unknown} body @param {Date} now
 */
export function validateRegisterIncidentRequest(body, now) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, REGISTER_FIELDS, REGISTRATION_STATE_KEYS); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const title = text(b.title, TEXT_LIMITS.title, 'Incident title'); if (title.error) errors.title = title.error;
  const description = text(b.description, TEXT_LIMITS.description, 'Description'); if (description.error) errors.description = description.error;
  if (!oneOf(b.category, CATEGORIES)) errors.category = 'Choose a recorded incident category.';
  if (!oneOf(b.detectionSource, DETECTION_SOURCES)) errors.detectionSource = 'Choose how the incident was detected or reported.';
  const occurredAt = declaredTime(b.occurredAt, 'Declared occurrence time', now); if (occurredAt.error) errors.occurredAt = occurredAt.error;
  const discoveredAt = declaredTime(b.discoveredAt, 'Declared discovery time', now); if (discoveredAt.error) errors.discoveredAt = discoveredAt.error;
  const reporter = text(b.reporterName, TEXT_LIMITS.name, 'Declared reporter'); if (reporter.error) errors.reporterName = reporter.error;
  const reportedSeverity = b.reportedSeverity === undefined || b.reportedSeverity === null ? 'UNDETERMINED' : b.reportedSeverity;
  if (!oneOf(reportedSeverity, SEVERITIES)) errors.reportedSeverity = `Reporter's initial severity must be one of ${SEVERITIES.join(', ')}.`;
  const impact = optionalText(b.impactDescription, TEXT_LIMITS.impact, 'Impact description'); if (impact.error) errors.impactDescription = impact.error;
  const business = optionalText(b.businessImpact, TEXT_LIMITS.impact, 'Business impact context'); if (business.error) errors.businessImpact = business.error;
  const owner = optionalText(b.assignedOwner, TEXT_LIMITS.name, 'Assigned owner'); if (owner.error) errors.assignedOwner = owner.error;
  const affected = affectedIds(b.affectedSystemIds, errors);
  const triageDueOn = optionalDate(b.triageDueOn, 'Triage due date'); if (triageDueOn.error) errors.triageDueOn = triageDueOn.error;
  if (b.regulatoryReviewRequired !== undefined && !isBool(b.regulatoryReviewRequired)) errors.regulatoryReviewRequired = 'regulatoryReviewRequired must be true or false.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ title: title.value, description: description.value, reporterName: reporter.value, impactDescription: impact.value, businessImpact: business.value, assignedOwner: owner.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: {
    definition: { title: /** @type {string} */ (title.value), description: /** @type {string} */ (description.value), category: /** @type {string} */ (b.category),
      detectionSource: /** @type {string} */ (b.detectionSource), occurredAt: occurredAt.value ?? null, discoveredAt: discoveredAt.value ?? null, reporterName: /** @type {string} */ (reporter.value),
      reportedSeverity: /** @type {string} */ (reportedSeverity), impactDescription: impact.value ?? null, businessImpact: business.value ?? null, assignedOwner: owner.value ?? null,
      triageDueOn: triageDueOn.value ?? null, regulatoryReviewRequired: b.regulatoryReviewRequired === true },
    affectedSystemIds: affected, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- triage ---------------------------------------------------------------------------------------------------
export const TRIAGE_FIELDS = Object.freeze(['title', 'description', 'category', 'classification', 'classificationRationale', 'severity', 'severityRationale', 'severityBasis', 'impactDescription',
  'businessImpact', 'assignedOwner', 'investigationStatus', 'triageDueOn', 'regulatoryReviewRequired']);
/**
 * The complete triage state of a revision (current values merged with changes) — validated as a whole.
 * @param {Record<string, unknown>} b
 * @returns {{ ok: true, value: Record<string, any> } | { ok: false, error: IncError, fieldErrors: Record<string, string> }}
 */
export function validateTriageState(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  const title = text(b.title, TEXT_LIMITS.title, 'Incident title'); if (title.error) errors.title = title.error;
  const description = text(b.description, TEXT_LIMITS.description, 'Description'); if (description.error) errors.description = description.error;
  if (!oneOf(b.category, CATEGORIES)) errors.category = 'Choose a recorded incident category.';
  if (!oneOf(b.classification, CLASSIFICATIONS)) errors.classification = `Classification must be one of ${CLASSIFICATIONS.join(', ')}.`;
  if (!oneOf(b.severity, SEVERITIES)) errors.severity = `Recorded severity must be one of ${SEVERITIES.join(', ')}.`;
  if (!oneOf(b.investigationStatus, INVESTIGATION_STATUSES)) errors.investigationStatus = `Investigation status must be one of ${INVESTIGATION_STATUSES.join(', ')}.`;
  const cr = optionalText(b.classificationRationale, TEXT_LIMITS.affirmative, 'Classification rationale'); if (cr.error) errors.classificationRationale = cr.error;
  if (RATIONALE_CLASSIFICATIONS.includes(/** @type {string} */ (b.classification)) && !cr.value && !errors.classificationRationale) errors.classificationRationale = 'A recorded classification of CONFIRMED_RECORDED or NOT_SUBSTANTIATED_RECORDED needs a rationale of at least 25 characters (it remains a recorded human statement).';
  const sr = optionalText(b.severityRationale, TEXT_LIMITS.affirmative, 'Severity rationale'); if (sr.error) errors.severityRationale = sr.error;
  const basis = severityBasis(b.severityBasis, errors);
  if (b.severity !== 'UNDETERMINED' && oneOf(b.severity, SEVERITIES)) {
    if (!sr.value && !errors.severityRationale) errors.severityRationale = 'A recorded severity other than UNDETERMINED needs a rationale of at least 25 characters. Record UNDETERMINED when information is insufficient.';
    if (!SEVERITY_BASIS_KEYS.filter((k) => k !== 'uncertaintyGaps').some((k) => basis[k]) && !errors.severityBasis) errors.severityBasis = 'Record at least one basis factor (people, service, operations, data, safety, fairness or regulatory / contractual) for a determined severity.';
  }
  const impact = optionalText(b.impactDescription, TEXT_LIMITS.impact, 'Impact description'); if (impact.error) errors.impactDescription = impact.error;
  const business = optionalText(b.businessImpact, TEXT_LIMITS.impact, 'Business impact context'); if (business.error) errors.businessImpact = business.error;
  const owner = optionalText(b.assignedOwner, TEXT_LIMITS.name, 'Assigned owner'); if (owner.error) errors.assignedOwner = owner.error;
  const due = optionalDate(b.triageDueOn, 'Triage due date'); if (due.error) errors.triageDueOn = due.error;
  if (!isBool(b.regulatoryReviewRequired)) errors.regulatoryReviewRequired = 'regulatoryReviewRequired must be true or false.';
  const scr = screen({ title: title.value, description: description.value, classificationRationale: cr.value, severityRationale: sr.value, severityBasis: Object.values(basis).join(' '),
    impactDescription: impact.value, businessImpact: business.value, assignedOwner: owner.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: true, value: { title: title.value, description: description.value, category: b.category, classification: b.classification, classificationRationale: cr.value ?? null,
    severity: b.severity, severityRationale: sr.value ?? null, severityBasis: basis, impactDescription: impact.value ?? null, businessImpact: business.value ?? null, assignedOwner: owner.value ?? null,
    investigationStatus: b.investigationStatus, triageDueOn: due.value ?? null, regulatoryReviewRequired: b.regulatoryReviewRequired } };
}
const ACTOR_FIELDS = Object.freeze(['declaredActor']);
/** @param {unknown} v @param {Record<string, string>} errors */
const declaredActor = (v, errors) => { const a = text(v, TEXT_LIMITS.name, 'Declared actor'); if (a.error) errors.declaredActor = a.error; return a.value ?? null; };
/** PATCH …/incidents/{id}/triage. @param {unknown} body */
export function validateTriageRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'addAffectedSystemIds', 'expectedRevision', 'changeReason', 'submissionKey', ...ACTOR_FIELDS]); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (b.changes !== undefined && !isObj(b.changes)) errors.changes = 'Changes must be an object.';
  else if (isObj(b.changes)) { const inner = refuseUnknown(/** @type {Record<string, unknown>} */ (b.changes), TRIAGE_FIELDS, ['status']); if (inner) return invalid(inner.errors, inner.error); }
  const add = affectedIds(b.addAffectedSystemIds, errors);
  if (!isObj(b.changes) && add.length === 0 && !errors.changes && !errors.affectedSystemIds) errors.changes = 'Record at least one triage change or affected system.';
  if (!intMin(b.expectedRevision, 1)) errors.expectedRevision = 'The expected current revision is required.';
  const reason = text(b.changeReason, TEXT_LIMITS.reason, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const actor = declaredActor(b.declaredActor, errors);
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ changeReason: reason.value, declaredActor: actor }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { changes: isObj(b.changes) ? /** @type {Record<string, unknown>} */ (b.changes) : {}, addAffectedSystemIds: add, expectedRevision: /** @type {number} */ (b.expectedRevision),
    changeReason: /** @type {string} */ (reason.value), declaredActor: /** @type {string} */ (actor), submissionKey: /** @type {string} */ (s.value) } };
}

// ---- transitions / closure ------------------------------------------------------------------------------------
/** POST …/incidents/{id}/transitions — forward step, re-triage (→ TRIAGED) or reopen (CLOSED → INVESTIGATING). @param {unknown} body */
export function validateTransitionRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['toStatus', 'reason', 'supportingReferences', 'expectedRevision', 'submissionKey', ...ACTOR_FIELDS]); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!oneOf(b.toStatus, STATUSES)) errors.toStatus = `Target status must be one of ${STATUSES.join(', ')}.`;
  else if (b.toStatus === 'CLOSED') errors.toStatus = 'Closing is recorded through the closure request, with its prerequisites.';
  const reason = text(b.reason, TEXT_LIMITS.reason, 'Transition reason'); if (reason.error) errors.reason = reason.error;
  const refs = optionalText(b.supportingReferences, TEXT_LIMITS.references, 'Supporting references'); if (refs.error) errors.supportingReferences = refs.error;
  const actor = declaredActor(b.declaredActor, errors);
  if (!intMin(b.expectedRevision, 1)) errors.expectedRevision = 'The expected current revision is required.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ reason: reason.value, supportingReferences: refs.value, declaredActor: actor }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { toStatus: /** @type {string} */ (b.toStatus), reason: /** @type {string} */ (reason.value), supportingReferences: refs.value ?? null,
    declaredActor: /** @type {string} */ (actor), expectedRevision: /** @type {number} */ (b.expectedRevision), submissionKey: /** @type {string} */ (s.value) } };
}
/** POST …/incidents/{id}/closure. Prerequisites are checked by the store against stored records. @param {unknown} body */
export function validateClosureRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['closureRationale', 'closureDisposition', 'actionDispositions', 'evidenceException', 'supportingReferences', 'expectedRevision', 'submissionKey', ...ACTOR_FIELDS]);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const rationale = text(b.closureRationale, TEXT_LIMITS.affirmative, 'Closure rationale'); if (rationale.error) errors.closureRationale = rationale.error;
  if (!oneOf(b.closureDisposition, CLOSURE_DISPOSITIONS)) errors.closureDisposition = `Closure disposition must be one of ${CLOSURE_DISPOSITIONS.join(', ')}.`;
  /** @type {Array<{ actionId: string, disposition: string, note: string }>} */
  const dispositions = [];
  if (b.actionDispositions !== undefined && b.actionDispositions !== null) {
    if (!Array.isArray(b.actionDispositions) || b.actionDispositions.length > INC_LIMITS.actionsPerIncidentMax) errors.actionDispositions = 'Action dispositions must be a list.';
    else for (const d of b.actionDispositions) {
      if (!isObj(d) || Object.keys(d).some((k) => !['actionId', 'disposition', 'note'].includes(k))) { errors.actionDispositions = 'Each action disposition has only actionId, disposition and note.'; break; }
      if (typeof d.actionId !== 'string' || !ID_PATTERNS.action.test(d.actionId)) { errors.actionDispositions = 'Each action disposition needs a response action identifier (INA-…).'; break; }
      if (!oneOf(d.disposition, OPEN_ACTION_DISPOSITIONS)) { errors.actionDispositions = `Open-action disposition must be one of ${OPEN_ACTION_DISPOSITIONS.join(', ')}.`; break; }
      const note = text(d.note, TEXT_LIMITS.reason, 'Open-action disposition note'); if (note.error) { errors.actionDispositions = note.error; break; }
      dispositions.push({ actionId: d.actionId, disposition: /** @type {string} */ (d.disposition), note: /** @type {string} */ (note.value) });
    }
    if (!errors.actionDispositions && new Set(dispositions.map((d) => d.actionId)).size !== dispositions.length) errors.actionDispositions = 'Each open action is disposed once.';
  }
  const exception = optionalText(b.evidenceException, TEXT_LIMITS.affirmative, 'Evidence exception'); if (exception.error) errors.evidenceException = exception.error;
  const refs = optionalText(b.supportingReferences, TEXT_LIMITS.references, 'Supporting references'); if (refs.error) errors.supportingReferences = refs.error;
  const actor = declaredActor(b.declaredActor, errors);
  if (!intMin(b.expectedRevision, 1)) errors.expectedRevision = 'The expected current revision is required.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ closureRationale: rationale.value, evidenceException: exception.value, supportingReferences: refs.value, declaredActor: actor, actionDispositions: dispositions.map((d) => d.note).join(' ') }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { closureRationale: /** @type {string} */ (rationale.value), closureDisposition: /** @type {string} */ (b.closureDisposition),
    actionDispositions: [...dispositions].sort((x, y) => (x.actionId < y.actionId ? -1 : 1)), evidenceException: exception.value ?? null, supportingReferences: refs.value ?? null,
    declaredActor: /** @type {string} */ (actor), expectedRevision: /** @type {number} */ (b.expectedRevision), submissionKey: /** @type {string} */ (s.value) } };
}

// ---- source links ---------------------------------------------------------------------------------------------
/** POST …/incidents/{id}/links. @param {unknown} body */
export function validateLinkRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['sourceType', 'sourceId', 'relationship', 'linkReason', 'evidenceBasis', 'limitations', 'submissionKey', ...ACTOR_FIELDS]); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!oneOf(b.sourceType, SOURCE_TYPE_IDS)) errors.sourceType = `Record type must be one of ${SOURCE_TYPE_IDS.join(', ')}.`;
  else { const t = SOURCE_TYPES[/** @type {keyof typeof SOURCE_TYPES} */ (b.sourceType)]; if (typeof b.sourceId !== 'string' || !t.pattern.test(b.sourceId)) errors.sourceId = `The identifier is not a valid ${t.label} identifier.`; }
  if (!oneOf(b.relationship, LINK_RELATIONSHIPS)) errors.relationship = `Relationship must be one of ${LINK_RELATIONSHIPS.join(', ')}.`;
  const reason = text(b.linkReason, TEXT_LIMITS.linkReason, 'Link reason'); if (reason.error) errors.linkReason = reason.error;
  const basis = optionalText(b.evidenceBasis, TEXT_LIMITS.affirmative, 'Evidence basis'); if (basis.error) errors.evidenceBasis = basis.error;
  const limits = optionalText(b.limitations, TEXT_LIMITS.reason, 'Limitations'); if (limits.error) errors.limitations = limits.error;
  if (b.relationship === 'RECORDED_CAUSAL_FINDING') {
    if (!basis.value && !errors.evidenceBasis) errors.evidenceBasis = 'A recorded causal finding needs a stated evidence basis (at least 25 characters).';
    if (!limits.value && !errors.limitations) errors.limitations = 'A recorded causal finding needs its stated limitations.';
  }
  const actor = declaredActor(b.declaredActor, errors);
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ linkReason: reason.value, evidenceBasis: basis.value, limitations: limits.value, declaredActor: actor }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { definition: { sourceType: /** @type {string} */ (b.sourceType), sourceId: /** @type {string} */ (b.sourceId), relationship: /** @type {string} */ (b.relationship),
    linkReason: /** @type {string} */ (reason.value), evidenceBasis: basis.value ?? null, limitations: limits.value ?? null, declaredActor: /** @type {string} */ (actor) }, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- response actions -----------------------------------------------------------------------------------------
export const ACTION_FIELDS = Object.freeze(['actionType', 'description', 'owner', 'targetDate', 'status', 'statusReason', 'declaredCompletedOn', 'completionRationale', 'evidenceLinks']);
/** The complete state of one action revision (validated as a whole). @param {Record<string, unknown>} b */
export function validateActionState(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!oneOf(b.actionType, ACTION_TYPES)) errors.actionType = `Action type must be one of ${ACTION_TYPES.join(', ')}.`;
  const description = text(b.description, TEXT_LIMITS.action, 'Action description'); if (description.error) errors.description = description.error;
  const owner = text(b.owner, TEXT_LIMITS.name, 'Action owner'); if (owner.error) errors.owner = owner.error;
  const target = optionalDate(b.targetDate, 'Target date'); if (target.error) errors.targetDate = target.error;
  if (!oneOf(b.status, ACTION_STATUSES)) errors.status = `Action status must be one of ${ACTION_STATUSES.join(', ')}.`;
  const statusReason = optionalText(b.statusReason, TEXT_LIMITS.reason, 'Status reason'); if (statusReason.error) errors.statusReason = statusReason.error;
  if ((b.status === 'BLOCKED' || b.status === 'CANCELLED_WITH_REASON') && !statusReason.value && !errors.statusReason) errors.statusReason = 'A blocked or cancelled action needs a status reason.';
  const completedOn = optionalDate(b.declaredCompletedOn, 'Declared completion date'); if (completedOn.error) errors.declaredCompletedOn = completedOn.error;
  const completion = optionalText(b.completionRationale, TEXT_LIMITS.affirmative, 'Completion rationale'); if (completion.error) errors.completionRationale = completion.error;
  if (b.status === 'COMPLETED_RECORDED') {
    if (!completedOn.value && !errors.declaredCompletedOn) errors.declaredCompletedOn = 'Record the declared completion date.';
    if (!completion.value && !errors.completionRationale) errors.completionRationale = 'A completed action needs a completion rationale of at least 25 characters (recorded as declared, not validated).';
  } else if (completedOn.value || completion.value) errors.status = 'A completion date and rationale are recorded only with COMPLETED_RECORDED.';
  /** @type {Array<{ evidenceId: string, linkReason: string }>} */
  const evidenceLinks = [];
  if (b.evidenceLinks !== undefined && b.evidenceLinks !== null) {
    if (!Array.isArray(b.evidenceLinks) || b.evidenceLinks.length > INC_LIMITS.actionEvidenceMax) errors.evidenceLinks = `Evidence links must be a list of at most ${INC_LIMITS.actionEvidenceMax}.`;
    else for (const l of b.evidenceLinks) {
      if (!isObj(l) || Object.keys(l).some((k) => !['evidenceId', 'linkReason'].includes(k))) { errors.evidenceLinks = 'Each evidence link has only evidenceId and linkReason.'; break; }
      if (typeof l.evidenceId !== 'string' || !EVIDENCE_ID_PATTERN.test(l.evidenceId)) { errors.evidenceLinks = 'Each evidence link needs an evidence identifier (EVD-…).'; break; }
      const lr = text(l.linkReason, TEXT_LIMITS.linkReason, 'Evidence link reason'); if (lr.error) { errors.evidenceLinks = lr.error; break; }
      evidenceLinks.push({ evidenceId: l.evidenceId, linkReason: /** @type {string} */ (lr.value) });
    }
    if (!errors.evidenceLinks && new Set(evidenceLinks.map((x) => x.evidenceId)).size !== evidenceLinks.length) errors.evidenceLinks = 'Evidence links must be distinct.';
  }
  const scr = screen({ description: description.value, owner: owner.value, statusReason: statusReason.value, completionRationale: completion.value, evidenceLinks: evidenceLinks.map((x) => x.linkReason).join(' ') }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { actionType: /** @type {string} */ (b.actionType), description: /** @type {string} */ (description.value), owner: /** @type {string} */ (owner.value),
    targetDate: target.value ?? null, status: /** @type {string} */ (b.status), statusReason: statusReason.value ?? null, declaredCompletedOn: completedOn.value ?? null, completionRationale: completion.value ?? null,
    evidenceLinks: [...evidenceLinks].sort((x, y) => (x.evidenceId < y.evidenceId ? -1 : 1)) } };
}
/** POST …/incidents/{id}/actions (new actions start NOT_STARTED unless stated). @param {unknown} body */
export function validateRecordActionRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...ACTION_FIELDS, 'submissionKey', ...ACTOR_FIELDS]); if (refused) return invalid(refused.errors, refused.error);
  const v = validateActionState({ ...b, status: b.status ?? 'NOT_STARTED' });
  /** @type {Record<string, string>} */
  const errors = {};
  const actor = declaredActor(b.declaredActor, errors);
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (!v.ok || Object.keys(errors).length) return invalid({ ...(v.ok ? {} : v.fieldErrors), ...errors }, v.ok ? E.INVALID_INPUT : v.error);
  return { ok: /** @type {const} */ (true), value: { definition: v.value, declaredActor: /** @type {string} */ (actor), submissionKey: /** @type {string} */ (s.value) } };
}
/** PATCH …/incidents/{id}/actions/{actionId}. @param {unknown} body */
export function validateReviseActionRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'expectedRevision', 'changeReason', 'submissionKey', ...ACTOR_FIELDS]); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!isObj(b.changes)) errors.changes = 'Changes must be an object.';
  else { const inner = refuseUnknown(/** @type {Record<string, unknown>} */ (b.changes), ACTION_FIELDS); if (inner) return invalid(inner.errors, inner.error); }
  if (!intMin(b.expectedRevision, 1)) errors.expectedRevision = 'The expected current revision is required.';
  const reason = text(b.changeReason, TEXT_LIMITS.reason, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const actor = declaredActor(b.declaredActor, errors);
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ changeReason: reason.value, declaredActor: actor }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { changes: /** @type {Record<string, unknown>} */ (b.changes), expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value),
    declaredActor: /** @type {string} */ (actor), submissionKey: /** @type {string} */ (s.value) } };
}

// ---- regulatory reporting review --------------------------------------------------------------------------------
/** POST …/incidents/{id}/reporting-reviews (immutable; a later review of the same reference supersedes it in the view). @param {unknown} body */
export function validateReportingReviewRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['requirementId', 'jurisdiction', 'operatorRole', 'possibleRelevance', 'disposition', 'rationale', 'declaredReviewer', 'reviewDate', 'limitations',
    'externalNotificationStatus', 'submissionKey']);
  if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (b.requirementId !== undefined && b.requirementId !== null && (typeof b.requirementId !== 'string' || !REQUIREMENT_ID_PATTERN.test(b.requirementId))) errors.requirementId = 'The regulatory reference must be a QW23 requirement identifier (RCR-…).';
  const jurisdiction = optionalText(b.jurisdiction, TEXT_LIMITS.jurisdiction, 'Declared jurisdiction'); if (jurisdiction.error) errors.jurisdiction = jurisdiction.error;
  const role = b.operatorRole ?? 'NOT_DECLARED';
  if (!oneOf(role, OPERATOR_ROLES)) errors.operatorRole = 'Choose a declared organizational / operator role.';
  const relevance = optionalText(b.possibleRelevance, TEXT_LIMITS.rationale, 'Possible reporting relevance'); if (relevance.error) errors.possibleRelevance = relevance.error;
  const disposition = b.disposition ?? 'NOT_ASSESSED';
  if (!oneOf(disposition, REPORTING_DISPOSITIONS)) errors.disposition = `Review disposition must be one of ${REPORTING_DISPOSITIONS.join(', ')}.`;
  const rationale = optionalText(b.rationale, TEXT_LIMITS.affirmative, 'Review rationale'); if (rationale.error) errors.rationale = rationale.error;
  const reviewer = optionalText(b.declaredReviewer, TEXT_LIMITS.name, 'Declared reviewer'); if (reviewer.error) errors.declaredReviewer = reviewer.error;
  const reviewDate = optionalDate(b.reviewDate, 'Review date'); if (reviewDate.error) errors.reviewDate = reviewDate.error;
  const limitations = optionalText(b.limitations, TEXT_LIMITS.reason, 'Uncertainty or limitations'); if (limitations.error) errors.limitations = limitations.error;
  const notification = b.externalNotificationStatus ?? 'NOT_RECORDED';
  if (!oneOf(notification, NOTIFICATION_STATUSES)) errors.externalNotificationStatus = `External notification status must be one of ${NOTIFICATION_STATUSES.join(', ')}.`;
  const needsHuman = REPORTING_CONCLUDED.includes(/** @type {string} */ (disposition)) || disposition === 'LEGAL_REVIEW_REQUIRED' || notification === 'SUBMISSION_DECLARED_EXTERNALLY';
  if (needsHuman) {
    if (!reviewer.value && !errors.declaredReviewer) errors.declaredReviewer = 'A declared reviewer (recorded as unverified text) is required for this disposition.';
    if (!reviewDate.value && !errors.reviewDate) errors.reviewDate = 'The date of review is required for this disposition.';
  }
  if ((REPORTING_CONCLUDED.includes(/** @type {string} */ (disposition)) || notification === 'SUBMISSION_DECLARED_EXTERNALLY') && !rationale.value && !errors.rationale) errors.rationale = 'A concluded review or a declared external submission needs a rationale of at least 25 characters.';
  if (REPORTING_CONCLUDED.includes(/** @type {string} */ (disposition)) && !limitations.value && !errors.limitations) errors.limitations = 'Record the uncertainty or limitations of this human review.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ jurisdiction: jurisdiction.value, possibleRelevance: relevance.value, rationale: rationale.value, declaredReviewer: reviewer.value, limitations: limitations.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { definition: { requirementId: /** @type {string | null} */ (b.requirementId ?? null), jurisdiction: jurisdiction.value ?? null, operatorRole: /** @type {string} */ (role),
    possibleRelevance: relevance.value ?? null, disposition: /** @type {string} */ (disposition), rationale: rationale.value ?? null, declaredReviewer: reviewer.value ?? null, reviewDate: reviewDate.value ?? null,
    limitations: limitations.value ?? null, externalNotificationStatus: /** @type {string} */ (notification) }, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- post-incident review ---------------------------------------------------------------------------------------
export const POST_REVIEW_FIELDS = Object.freeze(['summary', 'rootCauseState', 'rootCause', 'evidenceBasis', 'contributingFactors', 'impactAssessment', 'responseEffectiveness', 'correctiveActionFindings',
  'lessonsLearned', 'remainingUncertainties', 'followUpRecommendations', 'declaredReviewOwner']);
/** POST …/incidents/{id}/post-incident-review — a new immutable revision (expectedRevision 0 for the first). @param {unknown} body */
export function validatePostReviewRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...POST_REVIEW_FIELDS, 'expectedRevision', 'changeReason', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const summary = text(b.summary, TEXT_LIMITS.review, 'Incident summary'); if (summary.error) errors.summary = summary.error;
  const state = b.rootCauseState ?? 'NOT_DETERMINED';
  if (!oneOf(state, ROOT_CAUSE_STATES)) errors.rootCauseState = `Root-cause state must be one of ${ROOT_CAUSE_STATES.join(', ')}.`;
  /** @type {Record<string, string | null>} */
  const t = {};
  for (const k of ['rootCause', 'evidenceBasis', 'contributingFactors', 'impactAssessment', 'responseEffectiveness', 'correctiveActionFindings', 'lessonsLearned', 'remainingUncertainties', 'followUpRecommendations']) {
    const v = optionalText(b[k], TEXT_LIMITS.review, k); if (v.error) errors[k] = v.error; t[k] = v.value ?? null;
  }
  if (state !== 'NOT_DETERMINED' && !t.rootCause && !errors.rootCause) errors.rootCause = 'Describe the recorded root-cause hypothesis or conclusion.';
  if (state === 'CONCLUSION_RECORDED') {
    if ((!t.evidenceBasis || t.evidenceBasis.length < 25) && !errors.evidenceBasis) errors.evidenceBasis = 'A recorded causal conclusion needs its evidence basis (at least 25 characters).';
    if (!t.remainingUncertainties && !errors.remainingUncertainties) errors.remainingUncertainties = 'A recorded causal conclusion needs its remaining uncertainties.';
  }
  const owner = text(b.declaredReviewOwner, TEXT_LIMITS.name, 'Declared review owner'); if (owner.error) errors.declaredReviewOwner = owner.error;
  if (!Number.isSafeInteger(b.expectedRevision) || /** @type {number} */ (b.expectedRevision) < 0) errors.expectedRevision = 'The expected current review revision is required (0 for the first review).';
  const reason = optionalText(b.changeReason, TEXT_LIMITS.reason, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  if (intMin(b.expectedRevision, 1) && !reason.value && !errors.changeReason) errors.changeReason = 'A revised review needs a change reason.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ summary: summary.value, ...t, declaredReviewOwner: owner.value, changeReason: reason.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { definition: { summary: /** @type {string} */ (summary.value), rootCauseState: /** @type {string} */ (state), ...t, declaredReviewOwner: /** @type {string} */ (owner.value) },
    expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: reason.value ?? null, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- queries ------------------------------------------------------------------------------------------------------
/** @param {URLSearchParams} p */
export function validateListQuery(p) {
  const allowed = ['status', 'severity', 'category', 'classification', 'q'];
  const keys = [...p.keys()];
  if (keys.some((k) => !allowed.includes(k)) || new Set(keys).size !== keys.length) return invalid({ query: 'Unsupported or repeated query parameter.' });
  const status = p.get('status'), severity = p.get('severity'), category = p.get('category'), classification = p.get('classification'), q = p.get('q');
  if (status !== null && !STATUSES.includes(status) && status !== 'OPEN') return invalid({ status: 'Unknown status filter.' });
  if (severity !== null && !SEVERITIES.includes(severity)) return invalid({ severity: 'Unknown severity filter.' });
  if (category !== null && !CATEGORIES.includes(category)) return invalid({ category: 'Unknown category filter.' });
  if (classification !== null && !CLASSIFICATIONS.includes(classification)) return invalid({ classification: 'Unknown classification filter.' });
  if (q !== null && (q.length > 100 || FORBIDDEN_CHARS.test(q))) return invalid({ q: 'Search text must be at most 100 plain characters.' });
  return { ok: /** @type {const} */ (true), value: { status, severity, category, classification, q: q ? normalizeText(q, true).toLocaleLowerCase('en') : null } };
}
/** @param {URLSearchParams} p */
export function validateExportQuery(p) {
  const keys = [...p.keys()];
  if (keys.some((k) => k !== 'format') || keys.length > 1) return invalid({ query: 'Only format is supported.' });
  const format = p.get('format') ?? 'json';
  if (!['json', 'csv'].includes(format)) return invalid({ format: 'Format must be json or csv.' });
  return { ok: /** @type {const} */ (true), value: { format: /** @type {'json' | 'csv'} */ (format) } };
}

// ---- ids ----------------------------------------------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
export const generateId = Object.freeze({
  incident: (/** @type {() => string} */ g) => makeId('INC', g), action: (/** @type {() => string} */ g) => makeId('INA', g), link: (/** @type {() => string} */ g) => makeId('INL', g),
  reportingReview: (/** @type {() => string} */ g) => makeId('IRR', g),
});
/** Conservative duplicate key for titles: NFKC, lower case, whitespace collapsed. @param {string} s */
export const normalizeKey = (s) => s.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();

export const INC_SETTINGS = Object.freeze({
  categories: CATEGORIES, detectionSources: DETECTION_SOURCES, classifications: CLASSIFICATIONS, rationaleClassifications: RATIONALE_CLASSIFICATIONS, severities: SEVERITIES, severityBasisKeys: SEVERITY_BASIS_KEYS,
  statuses: STATUSES, investigationStatuses: INVESTIGATION_STATUSES, closureDispositions: CLOSURE_DISPOSITIONS, openActionDispositions: OPEN_ACTION_DISPOSITIONS, linkRelationships: LINK_RELATIONSHIPS,
  sourceTypes: Object.fromEntries(Object.entries(SOURCE_TYPES).map(([k, v]) => [k, { label: v.label, scope: v.scope }])), actionTypes: ACTION_TYPES, actionStatuses: ACTION_STATUSES,
  openActionStatuses: OPEN_ACTION_STATUSES, reportingDispositions: REPORTING_DISPOSITIONS, notificationStatuses: NOTIFICATION_STATUSES, operatorRoles: OPERATOR_ROLES, rootCauseStates: ROOT_CAUSE_STATES,
  limits: INC_LIMITS, textLimits: TEXT_LIMITS, maxRequestBytes: INC_MAX_REQUEST_BYTES,
});
