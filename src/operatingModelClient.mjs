/**
 * QUICKWIN-25 — client helpers for the enterprise AI governance operating model & accountability assurance.
 *
 * Framework-independent. Every response is shape-validated before it is shown. An inconsistent response is reported
 * as an error and never displayed or repaired. That includes a verified identity, a permission grant, an approval,
 * a certification, a compliance or effectiveness score, a changed QW11 owner, a changed source record, a sent
 * notification, or a boundary claiming any of these.
 * Wording rules:
 *   - roles, holders, chairs, owners and participants are DECLARED, with identities unverified, and never "verified";
 *   - the RACI matrix is an accountability record, never an authorization or permission;
 *   - a recorded outcome is a recommendation, never an approval;
 *   - metrics are "n of d" with their population; missing data is NOT_DETERMINED, never a success.
 * Untrusted text is returned as plain strings for React text nodes — never HTML.
 */

export const GOM_PATH = '/governance/operating-model';
/** @param {'overview' | 'roles' | 'assignments' | 'forums' | 'schedules' | 'sessions' | 'escalations' | 'actions' | 'reference-candidates' | 'history' | 'export'} resource @param {string} [id] @param {'references' | 'outcomes'} [sub] @param {Record<string, string>} [query] */
export const gomPath = (resource, id, sub, query) => {
  const q = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '')).toString() : '';
  return `${GOM_PATH}/${resource}${id ? '/' + encodeURIComponent(id) : ''}${sub ? '/' + sub : ''}${q ? '?' + q : ''}`;
};

export const ROLE_CATEGORY_LABELS = Object.freeze({
  EXECUTIVE_AI_SPONSOR: 'Executive AI sponsor', AI_GOVERNANCE_LEAD: 'AI governance lead', AI_SYSTEM_OWNER: 'AI system owner', MODEL_AI_RISK_LEAD: 'Model / AI risk lead',
  DATA_GOVERNANCE_LEAD: 'Data governance lead', INFORMATION_SECURITY_LEAD: 'Information security lead', PRIVACY_LEGAL_COMPLIANCE_REPRESENTATIVE: 'Privacy / legal / compliance representative',
  TECHNICAL_MLOPS_REPRESENTATIVE: 'Technical / MLOps representative', BUSINESS_PROCESS_OWNER: 'Business process owner', INDEPENDENT_REVIEW_FUNCTION: 'Independent review function', CUSTOM: 'Custom',
});
export const ACTIVITY_LABELS = Object.freeze({
  AI_SYSTEM_REGISTRATION_AND_OWNERSHIP: 'AI system registration & ownership', RISK_ASSESSMENT_AND_REASSESSMENT: 'Risk assessment & reassessment',
  GOVERNANCE_CONTROL_MAINTENANCE: 'Governance control maintenance', EVIDENCE_STEWARDSHIP: 'Evidence stewardship', GOVERNANCE_REVIEW_COORDINATION: 'Governance review coordination',
  MODEL_MONITORING_OVERSIGHT: 'Model monitoring oversight', SUPPLIER_RISK_OVERSIGHT: 'Supplier risk oversight', REGULATORY_APPLICABILITY_REVIEW: 'Regulatory applicability review',
  AI_INCIDENT_RESPONSE_OVERSIGHT: 'AI incident response oversight', GOVERNANCE_ESCALATION_AND_FOLLOW_UP: 'Governance escalation & follow-up',
});
export const RACI_LABELS = Object.freeze({ R: 'Responsible', A: 'Accountable', C: 'Consulted', I: 'Informed' });
export const ACCOUNTABILITY_STATE_LABELS = Object.freeze({
  ACCOUNTABLE_RECORDED: 'Accountable recorded (declared)', CONFLICTING_ACCOUNTABLE: 'Conflicting accountable — needs human resolution',
  NO_ACCOUNTABLE_RECORDED: 'No accountable recorded', NOT_CONFIGURED: 'Not configured',
});
export const OWNERSHIP_STATE_LABELS = Object.freeze({
  DECLARED_NAMES_MATCH: 'Declared names match', DECLARED_NAMES_DIFFER: 'Declared names differ (gap)', NO_ACCOUNTABLE_RECORDED: 'No accountable recorded (gap)',
  CONFLICTING_ACCOUNTABLE: 'Conflicting accountable (gap)', ACCOUNTABLE_ASSIGNEE_NOT_DECLARED: 'Accountable role has no declared assignee (gap)',
});
export const SCOPE_KIND_LABELS = Object.freeze({ ENTERPRISE: 'Enterprise', AI_SYSTEM: 'AI system' });
export const RECORD_STATUS_LABELS = Object.freeze({ ACTIVE: 'Active', INACTIVE: 'Inactive' });
export const ASSIGNMENT_STATUS_LABELS = Object.freeze({ ACTIVE: 'Active', WITHDRAWN: 'Withdrawn' });
export const CADENCE_LABELS = Object.freeze({ MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', SEMIANNUAL: 'Semiannual', ANNUAL: 'Annual', AD_HOC: 'Ad hoc' });
export const DUE_STATE_LABELS = Object.freeze({
  NOT_SCHEDULED: 'Not scheduled (no date recorded)', UPCOMING: 'Upcoming', DUE_TODAY: 'Due today', OVERDUE: 'Overdue', OUTCOME_RECORDED_FOR_CYCLE: 'Outcome recorded for this cycle',
  CANCELLED_FOR_CYCLE: 'Cycle session cancelled', INACTIVE: 'Inactive',
  // follow-up actions and escalations (server: actionDueState / escalationDueState)
  CLOSED_RECORDED: 'Closed or completed (recorded)', PAST_TARGET: 'Past target review date', WITHIN_TARGET: 'Within target review date',
});
export const SESSION_STATUS_LABELS = Object.freeze({ PLANNED: 'Planned', IN_PROGRESS: 'In progress', OUTCOME_RECORDED: 'Outcome recorded', CANCELLED_WITH_REASON: 'Cancelled with reason' });
export const OUTCOME_TYPE_LABELS = Object.freeze({
  RECOMMENDATION_RECORDED: 'Recommendation recorded', ADDITIONAL_REVIEW_REQUESTED: 'Additional review requested', ESCALATION_RECOMMENDED: 'Escalation recommended',
  ACTION_REQUIRED_RECORDED: 'Action required (recorded)', NO_CHANGE_RECOMMENDED: 'No change recommended', INFORMATION_ONLY: 'Information only',
});
export const CONCERN_LABELS = Object.freeze({
  UNASSIGNED_ACCOUNTABILITY: 'Unassigned accountability', CONFLICTING_ACCOUNTABILITY: 'Conflicting accountability', OUTSTANDING_GOVERNANCE_REVIEW: 'Outstanding governance review',
  UNRESOLVED_GOVERNANCE_ALERT: 'Unresolved governance alert', SUPPLIER_OVERSIGHT_CONCERN: 'Supplier oversight concern', REGULATORY_REVIEW_GAP: 'Regulatory review gap',
  OPEN_INCIDENT_EXECUTIVE_OVERSIGHT: 'Open incident — executive oversight', OVERDUE_GOVERNANCE_FOLLOW_UP: 'Overdue governance follow-up', OTHER_IDENTIFIED_OVERSIGHT_ISSUE: 'Other identified oversight issue',
});
export const PRIORITY_LABELS = Object.freeze({ HIGH: 'High (declared)', MEDIUM: 'Medium (declared)', LOW: 'Low (declared)' });
export const ESCALATION_STATUS_LABELS = Object.freeze({ OPEN: 'Open', UNDER_REVIEW: 'Under review', REFERRED: 'Referred', RESPONSE_RECORDED: 'Response recorded', CLOSED_RECORDED: 'Closed (recorded)' });
export const ACTION_STATUS_LABELS = Object.freeze({
  NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', BLOCKED: 'Blocked', COMPLETED_RECORDED: 'Recorded as completed (not validated)', CANCELLED_WITH_REASON: 'Cancelled with reason',
});
export const ACTION_SOURCE_LABELS = Object.freeze({ SESSION: 'Oversight session', ESCALATION: 'Escalation' });
export const REFERENCE_TYPE_LABELS = Object.freeze({
  AI_SYSTEM: 'AI system (QW11)', CONTROL_MAPPING: 'Control mapping (QW13)', EVIDENCE: 'Evidence (QW14)', GOVERNANCE_REVIEW: 'Governance review (QW15)', GOVERNANCE_ALERT: 'Governance alert (QW16)',
  DRIFT_EVALUATION: 'Drift evaluation (QW17)', PERFORMANCE_EVALUATION: 'Performance / fairness evaluation (QW18)', LLM_RAG_EVALUATION: 'LLM / RAG evaluation (QW19)',
  AGENT_RUNTIME_EVALUATION: 'Agent runtime evaluation (QW20)', AI_LINEAGE_COMPONENT: 'Lineage component (QW21)', AI_BOM_SNAPSHOT: 'AI-BOM snapshot (QW21)',
  THIRD_PARTY_SUPPLIER: 'Supplier (QW22)', THIRD_PARTY_DEPENDENCY: 'Supplier dependency (QW22)', THIRD_PARTY_ASSESSMENT: 'Supplier assessment (QW22)',
  REGULATORY_APPLICABILITY: 'Regulatory applicability (QW23)', REGULATORY_REQUIREMENT: 'Regulatory requirement (QW23)', INCIDENT: 'Incident (QW24)', INCIDENT_ACTION: 'Incident action (QW24)',
  GOM_SCHEDULE: 'Oversight schedule', GOM_SESSION: 'Oversight session', GOM_ACTION: 'Follow-up action',
});
export const REFERENCE_STATE_LABELS = Object.freeze({ AVAILABLE: 'Available (not verified)', CHANGED_SINCE_LINK: 'Changed since linked', NOT_FOUND: 'Not found', UNAVAILABLE: 'Unavailable' });
export const EVENT_KIND_LABELS = Object.freeze({
  ROLE: 'Role', ASSIGNMENT: 'Assignment', FORUM: 'Forum', SCHEDULE: 'Schedule', SESSION: 'Session', REFERENCE: 'Reference', OUTCOME: 'Outcome', ESCALATION: 'Escalation', ACTION: 'Follow-up action',
});
export const RULE_TEXT = Object.freeze({
  'GMR-OPS-001': 'Governance activity with participants but no accountable role recorded', 'GMR-OPS-002': 'Oversight review past its recorded next review date',
  'GMR-OPS-003': 'Open governance follow-up action past its recorded due date', 'GMR-OPS-004': 'Open escalation past its recorded target review date',
});

export const BOUNDARY_NOTE = 'Operating-model records document roles, responsibilities, forums, sessions, recommendations, escalations and follow-up actions as declared by an unverified local user. They are not proof of organisational authority, of a formally constituted committee or of an effective governance programme.';
export const RACI_NOTE = 'The responsibility matrix is an accountability record, not an authorization engine: it grants no permission and never changes the QW11 system owner.';
export const OUTCOME_NOTE = 'A recorded outcome is a recommendation, not an authenticated approval. It authorizes nothing and changes no review, risk decision, incident or corrective action.';
export const ESCALATION_NOTE = 'Closing an escalation or completing a follow-up action never resolves a linked alert, changes an incident or completes a QW24 corrective action.';
export const CALENDAR_NOTE = 'Dates are recorded values compared with an as-of date (UTC, date only). Nothing is sent to a calendar, no reminder is scheduled and a missing date is “not scheduled”, never overdue.';
export const METRICS_NOTE = 'Factual counts with their populations. No governance-effectiveness, maturity, compliance or readiness score is computed; where data is insufficient the value is NOT_DETERMINED.';

/** @param {Record<string, string>} labels @param {unknown} v */
export const labelOf = (labels, v) => (typeof v === 'string' && Object.hasOwn(labels, v) ? labels[v] : String(v ?? '—'));

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ID = Object.freeze({
  role: /^GRL-[0-9A-F]{16}$/, assignment: /^RAS-[0-9A-F]{16}$/, forum: /^GFM-[0-9A-F]{16}$/, schedule: /^OSC-[0-9A-F]{16}$/, session: /^OSS-[0-9A-F]{16}$/,
  reference: /^ORF-[0-9A-F]{16}$/, outcome: /^OOC-[0-9A-F]{16}$/, escalation: /^GES-[0-9A-F]{16}$/, action: /^OFA-[0-9A-F]{16}$/,
});
/** Collection → [id field, id pattern, status labels]. */
export const COLLECTIONS = Object.freeze({
  roles: { idKey: 'roleId', pattern: ID.role, statuses: RECORD_STATUS_LABELS, label: 'governance role' },
  assignments: { idKey: 'assignmentId', pattern: ID.assignment, statuses: ASSIGNMENT_STATUS_LABELS, label: 'responsibility assignment' },
  forums: { idKey: 'forumId', pattern: ID.forum, statuses: RECORD_STATUS_LABELS, label: 'governance forum' },
  schedules: { idKey: 'scheduleId', pattern: ID.schedule, statuses: RECORD_STATUS_LABELS, label: 'oversight schedule' },
  sessions: { idKey: 'sessionId', pattern: ID.session, statuses: SESSION_STATUS_LABELS, label: 'oversight session' },
  escalations: { idKey: 'escalationId', pattern: ID.escalation, statuses: ESCALATION_STATUS_LABELS, label: 'escalation' },
  actions: { idKey: 'actionId', pattern: ID.action, statuses: ACTION_STATUS_LABELS, label: 'follow-up action' },
});
const SHA = /^[0-9a-f]{64}$/;
const DECLARED = 'DECLARED_IDENTITY_UNVERIFIED';
/** Fields that must never appear on any record: the operating model never carries verified identities, grants or determinations. */
const FORBIDDEN_KEYS = ['verified', 'identityVerified', 'verifiedActor', 'verifiedAssignee', 'permissions', 'permission', 'granted', 'approved', 'approval', 'authorized', 'certified', 'certification',
  'compliant', 'compliance', 'complianceScore', 'effectivenessScore', 'governanceScore', 'maturityScore', 'readinessScore', 'score', 'notificationSent', 'emailSent', 'calendarEventId',
  'qw11OwnerUpdated', 'sourceUpdated', 'alertResolved', 'incidentClosed', 'correctiveActionCompleted'];
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';
const nstr = (/** @type {unknown} */ v) => v === null || typeof v === 'string';
const count = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
const pos = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 1;
const has = (/** @type {Record<string, unknown>} */ o, /** @type {unknown} */ k) => str(k) && Object.hasOwn(o, k);
const noForged = (/** @type {Record<string, any>} */ x) => FORBIDDEN_KEYS.every((k) => !Object.hasOwn(x, k));
const arrOf = (/** @type {unknown} */ v, /** @type {(x: any) => boolean} */ f) => Array.isArray(v) && v.every(f);
const scopeOk = (/** @type {any} */ r) => (r.scopeKind === 'ENTERPRISE' && r.scopeSystemId === null && r.scopeKey === 'ENTERPRISE')
  || (r.scopeKind === 'AI_SYSTEM' && SYSTEM_ID.test(String(r.scopeSystemId)) && r.scopeKey === r.scopeSystemId);

/** Every response carries the operating-model boundary unchanged. @param {any} d */
export const boundaryOk = (d) => isObj(d) && isObj(d.boundary) && d.boundary.authorizationEffect === 'NONE' && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.permissionGrant === 'NONE'
  && d.boundary.riskDecisionEffect === 'NONE' && d.boundary.governanceReviewEffect === 'NONE' && d.boundary.incidentEffect === 'NONE' && d.boundary.correctiveActionEffect === 'NONE'
  && d.boundary.alertEffect === 'NONE' && d.boundary.systemOwnershipEffect === 'NONE' && d.boundary.controlComplianceCertification === 'NOT_PERFORMED'
  && d.boundary.regulatoryComplianceDetermination === 'NOT_PERFORMED' && d.boundary.legalDetermination === 'NOT_PERFORMED' && d.boundary.organisationalAuthorityDetermination === 'NOT_PERFORMED'
  && d.boundary.committeeApproval === 'NOT_PERFORMED' && d.boundary.effectivenessScore === 'NOT_COMPUTED' && d.boundary.externalNotification === 'NONE' && d.boundary.calendarIntegration === 'NONE'
  && d.boundary.backgroundScheduling === 'NONE' && d.boundary.remoteFetching === 'NONE' && d.boundary.identity === DECLARED;

/** A record revision (current or historical) of a collection. @param {keyof typeof COLLECTIONS} collection @param {any} r */
export function isRecord(collection, r) {
  const c = COLLECTIONS[collection];
  if (!isObj(r) || !c.pattern.test(String(r[c.idKey])) || !pos(r.revision) || !pos(r.currentRevision) || r.revision > r.currentRevision || !has(c.statuses, r.status) || !str(r.declaredActor)
    || r.actorIdentity !== DECLARED || !str(r.recordedAt) || !noForged(r)) return false;
  switch (collection) {
    case 'roles': return str(r.title) && has(ROLE_CATEGORY_LABELS, r.category) && (r.category === 'CUSTOM') === str(r.customCategoryLabel) && arrOf(r.responsibilities, str)
      && nstr(r.declaredAssignee) && r.assigneeIdentity === DECLARED && str(r.effectiveDate);
    case 'assignments': return has(ACTIVITY_LABELS, r.activity) && ID.role.test(String(r.roleId)) && has(RACI_LABELS, r.raci) && str(r.rationale) && r.permissionEffect === 'NONE';
    case 'forums': return str(r.name) && str(r.purpose) && ID.role.test(String(r.chairRoleId)) && arrOf(r.participantRoleIds, (x) => ID.role.test(String(x))) && has(CADENCE_LABELS, r.cadence)
      && r.constitutionVerified === 'NOT_VERIFIED';
    case 'schedules': return ID.forum.test(String(r.forumId)) && str(r.topic) && has(CADENCE_LABELS, r.cadence) && nstr(r.nextReviewDate) && str(r.declaredCoordinator);
    case 'sessions': return ID.forum.test(String(r.forumId)) && (r.scheduleId === null || ID.schedule.test(String(r.scheduleId))) && str(r.title) && str(r.scheduledDate) && str(r.declaredChair)
      && arrOf(r.agendaTopics, str) && (r.status !== 'OUTCOME_RECORDED' || (str(r.actualDate) && str(r.discussionSummary))) && (r.status !== 'CANCELLED_WITH_REASON' || str(r.cancellationReason));
    case 'escalations': return has(CONCERN_LABELS, r.concernType) && str(r.concern) && has(PRIORITY_LABELS, r.priority) && str(r.declaredOwner) && nstr(r.targetReviewDate) && r.sourceAlertEffect === 'NONE'
      && (r.status !== 'CLOSED_RECORDED' || str(r.dispositionRationale)) && (r.status !== 'REFERRED' || str(r.referredTo));
    case 'actions': return has(ACTION_SOURCE_LABELS, r.sourceKind) && str(r.description) && str(r.declaredOwner) && nstr(r.dueDate) && r.completionVerification === 'NOT_VALIDATED'
      && r.correctiveActionEffect === 'NONE' && (r.status !== 'COMPLETED_RECORDED' || str(r.completionRationale));
    default: return false;
  }
}
/** @param {any} r */
export const isReference = (r) => isObj(r) && ID.reference.test(String(r.referenceId)) && has(REFERENCE_TYPE_LABELS, r.sourceType) && str(r.sourceId) && str(r.sourceLabelAtLink)
  && str(r.reason) && r.sourceEffect === 'NONE' && has(REFERENCE_STATE_LABELS, r.liveState) && typeof r.changedSinceLink === 'boolean' && noForged(r);
/** @param {any} o */
export const isOutcome = (o) => isObj(o) && ID.outcome.test(String(o.outcomeId)) && ID.session.test(String(o.sessionId)) && has(OUTCOME_TYPE_LABELS, o.outcomeType) && str(o.rationale)
  && str(o.declaredDecisionOwner) && o.ownerIdentity === DECLARED && o.authorizationEffect === 'NONE' && o.approvalStatus === 'NOT_AN_APPROVAL' && typeof o.superseded === 'boolean' && noForged(o);
/** @param {any} e */
export const isEvent = (e) => isObj(e) && pos(e.seq) && has(EVENT_KIND_LABELS, e.recordKind) && str(e.recordId) && str(e.eventType) && str(e.summary) && str(e.recordedAt) && e.actorIdentity === DECLARED;
/** "n of d" metric, or NOT_DETERMINED when the population is empty — never a percentage or a score. @param {any} m */
export const isMetric = (m) => isObj(m) && count(m.count) && count(m.denominator) && m.count <= m.denominator && str(m.population)
  && (m.denominator === 0 ? m.value === 'NOT_DETERMINED' : m.value === `${m.count} of ${m.denominator}`);
/** @param {any} c */
const isCell = (c) => isObj(c) && str(c.scopeKey) && has(ACCOUNTABILITY_STATE_LABELS, c.state) && has(ACTIVITY_LABELS, c.activity)
  && ['accountable', 'responsible', 'consulted', 'informed'].every((k) => arrOf(c[k], (x) => isObj(x) && ID.role.test(String(x.roleId))))
  && (c.state !== 'ACCOUNTABLE_RECORDED' || c.accountable.length === 1) && (c.state !== 'CONFLICTING_ACCOUNTABLE' || c.accountable.length > 1)
  && (!['NO_ACCOUNTABLE_RECORDED', 'NOT_CONFIGURED'].includes(c.state) || c.accountable.length === 0);
/** @param {any} o */
const isOwnership = (o) => isObj(o) && SYSTEM_ID.test(String(o.systemId)) && has(OWNERSHIP_STATE_LABELS, o.state) && typeof o.gap === 'boolean' && o.qw11OwnerChanged === false
  && (o.state === 'DECLARED_NAMES_MATCH') === !o.gap;

/** Human-readable message for a failed request (never a fabricated success). @param {any} o @param {string} what */
export function failureMessage(o, what) {
  if (o.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded or saved.`;
  if (o.kind === 'http') return isObj(o.data) && str(o.data.error) ? o.data.error : `The local API rejected the request (HTTP ${o.status}).`;
  if (o.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
/** @param {string} what */
const bad = (what) => ({ ok: /** @type {const} */ (false), message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null, fieldErrors: null, unmet: null });
/** @param {any} o @param {string} what */
const failed = (o, what) => {
  const d = o.kind === 'http' && isObj(o.data) ? o.data : null;
  return { ok: /** @type {const} */ (false), message: failureMessage(o, what), code: d && str(d.code) ? d.code : null, fieldErrors: d && isObj(d.fieldErrors) ? d.fieldErrors : null,
    unmet: d && Array.isArray(d.unmet) ? d.unmet.map((/** @type {any} */ u) => (isObj(u) && str(u.message) ? u.message : String(u))) : null };
};
/** @template T @param {T} result */
const good = (result) => ({ ok: /** @type {const} */ (true), result });
/** @param {any} o @param {string} what @param {(d: any) => boolean} check */
const classify = (o, what, check) => { if (!o.ok) return failed(o, what); return isObj(o.data) && check(o.data) && boundaryOk(o.data) ? good(o.data) : bad(what); };

/** @param {any} o */
export const classifyOverviewOutcome = (o) => classify(o, 'the operating-model overview', (d) => str(d.asOf) && isObj(d.metrics) && str(d.metrics.noScoreComputed)
  && ['activeRoles', 'accountabilityAssigned', 'accountabilityMissing', 'accountabilityConflicts', 'ownershipGaps', 'activeForums', 'overdueOversight', 'plannedSessions', 'sessionsWithOutcomes',
    'openEscalations', 'openActions', 'overdueActions', 'awaitingHumanReview'].every((k) => isMetric(d.metrics[k]))
  && isObj(d.matrix) && arrOf(d.matrix.scopes, (s) => isObj(s) && str(s.scopeKey)) && arrOf(d.matrix.cells, isCell) && arrOf(d.ownership, isOwnership)
  && arrOf(d.schedules, (s) => isObj(s) && ID.schedule.test(String(s.scheduleId)) && has(DUE_STATE_LABELS, s.dueState) && (s.nextReviewDate !== null || s.dueState !== 'OVERDUE'))
  && Array.isArray(d.overdueActions) && Array.isArray(d.escalationsPastTarget) && isObj(d.counts) && isObj(d.settings) && Array.isArray(d.limitations));
/** @param {any} o @param {keyof typeof COLLECTIONS} collection */
export const classifyListOutcome = (o, collection) => classify(o, `the ${COLLECTIONS[collection].label} list`, (d) => d.collection === collection
  && arrOf(d.items, (r) => isRecord(collection, r) && r.revision === r.currentRevision && scopeOk(r)) && count(d.total) && d.items.length <= d.total);
/** @param {any} o @param {keyof typeof COLLECTIONS} collection @param {string} id */
export const classifyDetailOutcome = (o, collection, id) => classify(o, `the ${COLLECTIONS[collection].label}`, (d) => d.collection === collection && isRecord(collection, d.record)
  && d.record[COLLECTIONS[collection].idKey] === id && scopeOk(d.record) && arrOf(d.history, (h) => isRecord(collection, h) && h[COLLECTIONS[collection].idKey] === id)
  && d.history.length === d.record.currentRevision && arrOf(d.references, isReference) && arrOf(d.events, isEvent)
  && (collection !== 'sessions' || arrOf(d.outcomes, isOutcome)) && (d.allowedTransitions === undefined || arrOf(d.allowedTransitions, str)));
/** @param {any} o */
export const classifyCandidatesOutcome = (o) => classify(o, 'the referenceable records', (d) => isObj(d.candidates)
  && Object.entries(d.candidates).every(([k, v]) => has(REFERENCE_TYPE_LABELS, k) && arrOf(v, (x) => isObj(x) && str(x.sourceId) && str(x.label))));
/** @param {any} o */
export const classifyHistoryOutcome = (o) => classify(o, 'the operating-model history', (d) => arrOf(d.events, isEvent) && count(d.total)
  && d.events.every((/** @type {any} */ e, /** @type {number} */ i) => i === 0 || e.seq < d.events[i - 1].seq));
/** @param {any} o @param {keyof typeof COLLECTIONS} collection */
export function classifySaveOutcome(o, collection) {
  const what = `the ${COLLECTIONS[collection].label}`;
  if (!o.ok) return failed(o, what);
  const d = o.data;
  if (!isObj(d) || typeof d.replayed !== 'boolean' || !str(d.subjectId) || !isObj(d.monitoring) || typeof d.monitoring.triggered !== 'boolean' || !boundaryOk(d)
    || !(isObj(d.detail) && isRecord(collection, d.detail.record))) return bad(what);
  return good(d);
}

// ---- export download -------------------------------------------------------------------------------------
/** @param {ArrayBuffer} buf */
async function sha256Hex(buf) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const h = new Uint8Array(await subtle.digest('SHA-256', buf));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/**
 * Download an operating-model export. It must be an attachment whose X-Operating-Model-Export-Sha256 header equals the
 * SHA-256 of the exact bytes received; a mismatch is refused and never saved.
 * @param {string} path @param {{ fetch?: typeof fetch, apiBaseUrl?: string }} [deps]
 */
export async function downloadGomExport(path, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const base = deps.apiBaseUrl ?? (/** @type {any} */ (import.meta).env?.VITE_API_BASE || '');
  let res;
  try { res = await fetchImpl(base + '/api' + path, { method: 'GET' }); } catch { return { ok: /** @type {const} */ (false), message: 'The local API could not be reached. Nothing was exported.' }; }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    return { ok: /** @type {const} */ (false), message: isObj(data) && str(data.error) ? data.error : `The export was refused (HTTP ${res.status}).` };
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const digest = res.headers.get('x-operating-model-export-sha256') ?? '';
  if (!/^attachment;/i.test(disposition) || !SHA.test(digest)) return { ok: /** @type {const} */ (false), message: 'The export response was not a verified attachment, so it was not saved.' };
  let bytes;
  try { bytes = await res.arrayBuffer(); } catch { return { ok: /** @type {const} */ (false), message: 'The export was interrupted.' }; }
  const actual = await sha256Hex(bytes);
  if (actual !== null && actual !== digest) return { ok: /** @type {const} */ (false), message: 'The export content did not match its SHA-256 header, so it was not saved.' };
  const m = /filename="([^"]+)"/.exec(disposition);
  return { ok: /** @type {const} */ (true), bytes, fileName: m ? m[1] : 'operating-model-export', mediaType: (res.headers.get('content-type') ?? '').split(';')[0], contentSha256: digest, digestChecked: actual !== null };
}

// ---- presentation ------------------------------------------------------------------------------------------
/** @param {string} s */
export const accountabilityTone = (s) => (s === 'ACCOUNTABLE_RECORDED' ? 'ok' : s === 'CONFLICTING_ACCOUNTABLE' ? 'bad' : s === 'NO_ACCOUNTABLE_RECORDED' ? 'warn' : 'muted');
/** @param {string} s */
export const dueTone = (s) => (s === 'OVERDUE' || s === 'PAST_TARGET' ? 'bad' : s === 'DUE_TODAY' ? 'warn' : s === 'UPCOMING' || s === 'WITHIN_TARGET' || s === 'OUTCOME_RECORDED_FOR_CYCLE' ? 'ok' : 'muted');
/** Metric display: "n of d" or "Not determined" — never a percentage. @param {{ value: string }} m */
export const metricText = (m) => (m.value === 'NOT_DETERMINED' ? 'Not determined (no records yet)' : m.value);
/** Wording for a transition button. @param {string} to @param {Record<string, string>} labels */
export const transitionWording = (to, labels) => `Mark as ${labelOf(labels, to).toLowerCase()}`;
