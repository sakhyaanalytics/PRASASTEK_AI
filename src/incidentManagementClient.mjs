/**
 * QUICKWIN-24 — client helpers for enterprise AI incident management & response assurance.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an inconsistent response (a verified
 * reporter / actor / reviewer, a platform-confirmed incident, a severity score, a serious-incident or legal
 * determination, a calculated legal deadline, an inferred cause, an executed action, a notification sent by the
 * platform, a boundary claiming any of these) is reported as an error — never displayed or repaired.
 * Wording rules:
 *   - an incident record is what someone REPORTED or RECORDED — never "confirmed by PRASASTEK AI" or "proven";
 *   - severity is a recorded human declaration — never a score, never inferred from a risk tier or alert;
 *   - links are references — "linked", never "caused by"; causality is recorded only as a human finding;
 *   - actions are recorded as reported — "recorded as completed", never "executed" or "verified";
 *   - closure records a decision — it never clears alerts, resolves risk or confirms obligations were met.
 * Untrusted text is returned as plain strings for React text nodes — never HTML.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

/**
 * @param {string} systemId @param {string} [incidentId]
 * @param {'triage' | 'transitions' | 'closure' | 'links' | 'actions' | 'reporting-reviews' | 'post-incident-review' | 'timeline' | 'link-candidates' | 'export'} [kind] @param {string} [id]
 */
export const incPath = (systemId, incidentId, kind, id) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/incidents${incidentId ? '/' + encodeURIComponent(incidentId) : ''}${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}`;

export const CATEGORY_LABELS = Object.freeze({
  MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT: 'Model performance or incorrect output', DATA_QUALITY_OR_INPUT_INTEGRITY: 'Data quality or input integrity', BIAS_OR_FAIRNESS_CONCERN: 'Bias or fairness concern',
  LLM_OR_RAG_SAFETY_ISSUE: 'LLM or RAG safety issue', PROMPT_INJECTION_OR_TOOL_MISUSE: 'Prompt injection or tool misuse', AGENTIC_BEHAVIOR_CONCERN: 'Agentic behaviour concern',
  SECURITY_OR_PRIVACY_CONCERN: 'Security or privacy concern', SUPPLIER_OR_EXTERNAL_SERVICE_DISRUPTION: 'Supplier or external service disruption', UNAUTHORIZED_OR_UNEXPECTED_AI_USE: 'Unauthorized or unexpected AI use',
  OTHER_AI_GOVERNANCE_CONCERN: 'Other AI governance concern',
});
export const DETECTION_LABELS = Object.freeze({
  USER_OR_CUSTOMER_REPORT: 'User or customer report', INTERNAL_STAFF_REPORT: 'Internal staff report', GOVERNANCE_MONITORING_ALERT: 'Governance monitoring alert', MODEL_EVALUATION: 'Model evaluation',
  SECURITY_TEAM: 'Security team', SUPPLIER_NOTICE: 'Supplier notice', AUDIT_OR_REVIEW: 'Audit or review', OTHER_DECLARED: 'Other (declared)',
});
export const CLASSIFICATION_LABELS = Object.freeze({ SUSPECTED: 'Suspected', CONFIRMED_RECORDED: 'Confirmed (recorded by a person)', UNDETERMINED: 'Undetermined', NOT_SUBSTANTIATED_RECORDED: 'Not substantiated (recorded)' });
export const SEVERITY_LABELS = Object.freeze({ CRITICAL: 'Critical (recorded)', HIGH: 'High (recorded)', MEDIUM: 'Medium (recorded)', LOW: 'Low (recorded)', UNDETERMINED: 'Undetermined' });
export const SEVERITY_BASIS_LABELS = Object.freeze({
  affectedPeople: 'Affected people', serviceDisruption: 'Service disruption', businessOperations: 'Business operations', dataConfidentialityIntegrity: 'Data confidentiality / integrity', safety: 'Safety',
  fairness: 'Fairness', regulatoryContractual: 'Regulatory / contractual sensitivity', uncertaintyGaps: 'Uncertainty / information gaps',
});
export const STATUS_LABELS = Object.freeze({
  REPORTED: 'Reported', TRIAGED: 'Triaged', INVESTIGATING: 'Investigating', RESPONSE_IN_PROGRESS: 'Response in progress', RECOVERING: 'Recovering', POST_INCIDENT_REVIEW: 'Post-incident review', CLOSED: 'Closed (recorded)',
});
export const INVESTIGATION_LABELS = Object.freeze({ NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', FINDINGS_RECORDED: 'Findings recorded', CONCLUDED_RECORDED: 'Concluded (recorded)' });
export const EVENT_LABELS = Object.freeze({
  REGISTERED: 'Registered', TRIAGE_REVISED: 'Triage revised', STATUS_CHANGED: 'Status changed', RETRIAGED: 'Re-triaged', CLOSED: 'Closed', REOPENED: 'Reopened',
  INCIDENT_REGISTERED: 'Incident registered', AFFECTED_SYSTEM_LINKED: 'Affected system linked', SOURCE_LINKED: 'Record linked', ACTION_RECORDED: 'Action recorded', ACTION_REVISED: 'Action revised',
  REPORTING_REVIEW_RECORDED: 'Reporting review recorded', POST_INCIDENT_REVIEW_RECORDED: 'Post-incident review recorded',
});
export const CLOSURE_DISPOSITION_LABELS = Object.freeze({
  RESPONSE_COMPLETED_RECORDED: 'Response completed (recorded)', NOT_SUBSTANTIATED_RECORDED: 'Not substantiated (recorded)', DUPLICATE_OF_OTHER_RECORD: 'Duplicate of another record',
  RISK_ACCEPTED_RECORDED: 'Risk accepted (recorded decision)', OTHER_RECORDED: 'Other (recorded)',
});
export const OPEN_ACTION_DISPOSITION_LABELS = Object.freeze({ CARRIED_FORWARD_RECORDED: 'Carried forward (still open)', ACCEPTED_AS_OPEN_RECORDED: 'Accepted as open (recorded)' });
export const EVIDENCE_BASIS_LABELS = Object.freeze({ EVIDENCE_LINKED: 'Admissible evidence linked (not verified)', EXCEPTION_DOCUMENTED: 'Evidence exception documented' });
export const RELATIONSHIP_LABELS = Object.freeze({
  REPORTED_IN_CONNECTION: 'Reported in connection with', INVESTIGATION_CONTEXT: 'Investigation context', POTENTIAL_CONTRIBUTING_FACTOR: 'Potential contributing factor (not a cause)',
  RECORDED_CAUSAL_FINDING: 'Recorded causal finding (human statement)',
});
export const SOURCE_TYPE_LABELS = Object.freeze({
  GOVERNANCE_ALERT: 'Governance alert', EVIDENCE: 'Evidence record', CONTROL_MAPPING: 'Control mapping', GOVERNANCE_REVIEW: 'Governance review', DRIFT_EVALUATION: 'Drift evaluation',
  PERFORMANCE_EVALUATION: 'Performance / fairness evaluation', LLM_RAG_EVALUATION: 'LLM / RAG evaluation', AGENT_RUNTIME_RUN: 'Recorded agent run', AGENT_RUNTIME_EVALUATION: 'Agent runtime evaluation',
  AI_LINEAGE_COMPONENT: 'Lineage component', AI_LINEAGE_RELATIONSHIP: 'Lineage relationship', AI_BOM_SNAPSHOT: 'AI-BOM snapshot', THIRD_PARTY_DEPENDENCY: 'Supplier dependency',
  THIRD_PARTY_ASSESSMENT: 'Supplier assessment', REGULATORY_APPLICABILITY: 'Regulatory applicability record', REGULATORY_REQUIREMENT: 'Regulatory requirement reference',
});
export const LINK_STATE_LABELS = Object.freeze({ AVAILABLE: 'Available (not verified)', WITHDRAWN: 'Withdrawn', SUPERSEDED: 'Superseded', INTEGRITY_CHECK_FAILED: 'Integrity check failed', EXPIRED_DECLARED: 'Expired (declared)', NOT_FOUND: 'Not found' });
export const ACTION_TYPE_LABELS = Object.freeze({
  INVESTIGATION: 'Investigation', CONTAINMENT: 'Containment', MITIGATION: 'Mitigation', RECOVERY: 'Recovery', CORRECTIVE_ACTION: 'Corrective action', PREVENTIVE_ACTION: 'Preventive action',
  STAKEHOLDER_COMMUNICATION: 'Stakeholder communication', REGULATORY_ASSESSMENT: 'Regulatory assessment', FOLLOW_UP_VALIDATION: 'Follow-up validation',
});
export const ACTION_STATUS_LABELS = Object.freeze({ NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', COMPLETED_RECORDED: 'Recorded as completed (not validated)', BLOCKED: 'Blocked', CANCELLED_WITH_REASON: 'Cancelled with reason' });
export const REPORTING_DISPOSITION_LABELS = Object.freeze({
  NOT_ASSESSED: 'Not assessed', LEGAL_REVIEW_REQUIRED: 'Legal review required', POTENTIALLY_RELEVANT: 'Potentially relevant', NOT_RELEVANT_RECORDED: 'Not relevant (recorded human review)',
  REVIEW_COMPLETED_RECORDED: 'Review completed (recorded)',
});
export const NOTIFICATION_LABELS = Object.freeze({
  NOT_RECORDED: 'Not recorded', NOT_APPLICABLE_RECORDED: 'Not applicable (recorded)', NOT_SUBMITTED_RECORDED: 'Not submitted (recorded)', SUBMISSION_DECLARED_EXTERNALLY: 'Submission declared as made outside PRASASTEK AI',
});
export const OPERATOR_ROLE_LABELS = Object.freeze({
  NOT_DECLARED: 'Not declared', PROVIDER_DECLARED: 'Provider (declared)', DEPLOYER_DECLARED: 'Deployer (declared)', IMPORTER_DECLARED: 'Importer (declared)', DISTRIBUTOR_DECLARED: 'Distributor (declared)',
  PRODUCT_MANUFACTURER_DECLARED: 'Product manufacturer (declared)', AUTHORISED_REPRESENTATIVE_DECLARED: 'Authorised representative (declared)', FEDERAL_INSTITUTION_DECLARED: 'Federal institution (declared)',
  ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK: 'Organization adopting a voluntary framework', OTHER_DECLARED: 'Other (declared)',
});
export const ROOT_CAUSE_LABELS = Object.freeze({ NOT_DETERMINED: 'Not determined', HYPOTHESIS_RECORDED: 'Hypothesis recorded', CONCLUSION_RECORDED: 'Conclusion recorded (human statement)' });
export const ROLE_LABELS = Object.freeze({ PRIMARY: 'Primary system', AFFECTED: 'Affected system (read-only here)' });
export const RULE_TEXT = Object.freeze({
  'GMR-INC-001': 'Incident awaiting triage after its recorded due date', 'GMR-INC-002': 'Open response action after its recorded target date', 'GMR-INC-003': 'Regulatory reporting review marked as required',
});

export const BOUNDARY_NOTE = 'Incident records document what an unverified local user reported, decided and declared. A record does not establish that an AI system failed, that a security breach occurred, that a supplier caused an outage or that a legal violation took place.';
export const SEVERITY_NOTE = 'Severity is a recorded human declaration with a stated basis — never a score, and never inferred from a risk tier, an alert severity, an evaluation result or a regulatory category.';
export const LINK_NOTE = 'Linked records are references. A link never establishes causality — not from a lineage relationship, a supplier dependency, timing or a monitoring alert — and the linked record is not changed.';
export const ACTION_NOTE = 'Response actions record what people report doing. PRASASTEK AI executes nothing: no model is disabled, no credential revoked, no infrastructure changed, nobody contacted.';
export const REPORTING_NOTE = 'Regulatory reporting reviews are recorded human reviews. PRASASTEK AI makes no serious-incident determination, calculates no legal deadline and never sends anything to an authority.';
export const CLOSURE_NOTE = 'Closing an incident does not clear governance alerts, resolve risk, authorize a system or confirm that external obligations were met.';
export const COUNT_NOTE = 'Counts are numbers of incident records in which this AI system is the primary or an explicitly linked affected system. UNDETERMINED is counted as its own value.';

/** @param {Record<string, string>} labels @param {unknown} v */
export const labelOf = (labels, v) => (typeof v === 'string' && Object.hasOwn(labels, v) ? labels[v] : String(v ?? '—'));

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ID = Object.freeze({ incident: /^INC-[0-9A-F]{16}$/, action: /^INA-[0-9A-F]{16}$/, link: /^INL-[0-9A-F]{16}$/, review: /^IRR-[0-9A-F]{16}$/ });
const SHA = /^[0-9a-f]{64}$/;
/** Fields that must never appear on any record: incident records never carry platform determinations or verified identities. */
const FORBIDDEN_KEYS = ['confirmedByPlatform', 'independentlyConfirmed', 'seriousIncident', 'isSeriousIncident', 'legalViolation', 'breachConfirmed', 'reportingDeadline', 'legalDeadline', 'deadline',
  'severityScore', 'riskScore', 'score', 'causedBy', 'rootCauseConfirmed', 'executed', 'executedAt', 'notificationSent', 'submittedToRegulator', 'verifiedReporter', 'verifiedActor', 'verifiedReviewer',
  'compliant', 'compliance', 'alertResolved', 'riskEliminated', 'authorized'];
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';
const nstr = (/** @type {unknown} */ v) => v === null || typeof v === 'string';
const count = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
const pos = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 1;
const has = (/** @type {Record<string, unknown>} */ o, /** @type {unknown} */ k) => str(k) && Object.hasOwn(o, k);
const noForged = (/** @type {Record<string, any>} */ x) => FORBIDDEN_KEYS.every((k) => !Object.hasOwn(x, k));

/** @param {any} d */
export const boundaryOk = (d) => isObj(d) && isObj(d.boundary) && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.riskDecisionEffect === 'NONE' && d.boundary.authorizationEffect === 'NONE'
  && d.boundary.incidentConfirmation === 'NOT_PERFORMED' && d.boundary.causalityInference === 'NOT_PERFORMED' && d.boundary.severityInference === 'NOT_PERFORMED'
  && d.boundary.seriousIncidentDetermination === 'NOT_PERFORMED' && d.boundary.legalDeadlineCalculation === 'NOT_PERFORMED' && d.boundary.externalNotification === 'NONE'
  && d.boundary.technicalActionExecution === 'NONE' && d.boundary.alertEffect === 'NONE' && d.boundary.actorIdentity === 'UNVERIFIED';

/** Incident revision (current or historical). @param {any} i */
export const isIncident = (i) => isObj(i) && str(i.incidentId) && ID.incident.test(i.incidentId) && SYSTEM_ID.test(String(i.primarySystemId)) && pos(i.revision) && pos(i.currentRevision)
  && has(STATUS_LABELS, i.status) && has(CLASSIFICATION_LABELS, i.classification) && has(SEVERITY_LABELS, i.severity) && has(SEVERITY_LABELS, i.reportedSeverity) && has(CATEGORY_LABELS, i.category)
  && has(DETECTION_LABELS, i.detectionSource) && has(INVESTIGATION_LABELS, i.investigationStatus) && str(i.title) && str(i.description) && str(i.reporterName) && isObj(i.severityBasis)
  && i.reporterVerification === 'UNVERIFIED' && i.actorVerification === 'UNVERIFIED' && i.evidenceVerification === 'NOT_VERIFIED' && i.incidentConfirmation === 'NOT_PERFORMED'
  && typeof i.regulatoryReviewRequired === 'boolean' && noForged(i)
  && (i.severity === 'UNDETERMINED' || str(i.severityRationale))
  && (!['CONFIRMED_RECORDED', 'NOT_SUBSTANTIATED_RECORDED'].includes(i.classification) || str(i.classificationRationale))
  && (i.status !== 'CLOSED' || (str(i.closureRationale) && has(CLOSURE_DISPOSITION_LABELS, i.closureDisposition) && has(EVIDENCE_BASIS_LABELS, i.evidenceBasisState) && Array.isArray(i.unresolvedAtClosure)));
/** @param {any} s */
export const isIncidentSummary = (s) => isObj(s) && str(s.incidentId) && ID.incident.test(s.incidentId) && SYSTEM_ID.test(String(s.primarySystemId)) && has(ROLE_LABELS, s.role)
  && has(STATUS_LABELS, s.status) && has(SEVERITY_LABELS, s.severity) && has(CLASSIFICATION_LABELS, s.classification) && has(CATEGORY_LABELS, s.category) && str(s.title) && count(s.openActions) && pos(s.currentRevision) && Array.isArray(s.actionIds) && s.actionIds.every((/** @type {unknown} */ x) => str(x) && ID.action.test(x)) && noForged(s);
/** @param {any} l */
export const isLink = (l) => isObj(l) && str(l.linkId) && ID.link.test(l.linkId) && has(SOURCE_TYPE_LABELS, l.sourceType) && str(l.sourceId) && has(RELATIONSHIP_LABELS, l.relationship) && str(l.linkReason)
  && has(LINK_STATE_LABELS, l.liveState) && l.causalityInference === 'NOT_PERFORMED' && l.sourceRecordEffect === 'NONE' && l.actorVerification === 'UNVERIFIED' && str(l.sourceRevisionAtLink)
  && (l.relationship !== 'RECORDED_CAUSAL_FINDING' || (str(l.evidenceBasis) && str(l.limitations))) && noForged(l);
/** @param {any} a */
export const isAction = (a) => isObj(a) && str(a.actionId) && ID.action.test(a.actionId) && ID.incident.test(String(a.incidentId)) && pos(a.revision) && has(ACTION_TYPE_LABELS, a.actionType) && has(ACTION_STATUS_LABELS, a.status)
  && str(a.description) && str(a.owner) && nstr(a.targetDate) && a.completionVerification === 'NOT_VALIDATED' && a.execution === 'NONE' && a.actorVerification === 'UNVERIFIED'
  && (a.status !== 'COMPLETED_RECORDED' || (str(a.declaredCompletedOn) && str(a.completionRationale))) && noForged(a);
/** @param {any} r */
export const isReportingReview = (r) => isObj(r) && str(r.reviewId) && ID.review.test(r.reviewId) && has(REPORTING_DISPOSITION_LABELS, r.disposition) && has(NOTIFICATION_LABELS, r.externalNotificationStatus)
  && r.legalDetermination === 'NOT_PERFORMED' && r.deadlineCalculation === 'NOT_PERFORMED' && r.notificationSubmittedByPlatform === false && r.reviewerVerification === 'UNVERIFIED' && noForged(r);
/** @param {any} p */
export const isPostReview = (p) => isObj(p) && pos(p.revision) && str(p.summary) && has(ROOT_CAUSE_LABELS, p.rootCauseState) && str(p.declaredReviewOwner) && p.reviewOwnerVerification === 'UNVERIFIED'
  && p.causalityInference === 'NOT_PERFORMED' && (p.rootCauseState === 'NOT_DETERMINED' || str(p.rootCause)) && noForged(p);
/** @param {any} e */
export const isEvent = (e) => isObj(e) && pos(e.seq) && has(EVENT_LABELS, e.eventType) && str(e.subjectId) && has(STATUS_LABELS, e.statusAfter) && str(e.summary) && str(e.recordedAt) && e.actorVerification === 'UNVERIFIED';
/** @param {any} o */
export const isOverview = (o) => isObj(o) && count(o.denominator) && str(o.denominatorMeaning) && count(o.open) && count(o.closed) && o.open + o.closed === o.denominator
  && isObj(o.byStatus) && isObj(o.bySeverity) && isObj(o.byClassification) && count(o.undeterminedSeverity)
  && Object.values(o.bySeverity).reduce((/** @type {number} */ s, /** @type {any} */ v) => s + v, 0) === o.denominator && Object.values(o.byStatus).reduce((/** @type {number} */ s, /** @type {any} */ v) => s + v, 0) === o.denominator;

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
const classify = (o, what, check) => { if (!o.ok) return failed(o, what); return isObj(o.data) && check(o.data) ? good(o.data) : bad(what); };

/** @param {any} d */
const isDetail = (d) => isIncident(d.incident) && has(ROLE_LABELS, d.role) && Array.isArray(d.history) && d.history.length === d.incident.currentRevision
  && d.history.every((/** @type {any} */ h) => isIncident(h) && h.incidentId === d.incident.incidentId) && Array.isArray(d.affectedSystems) && d.affectedSystems.every((/** @type {any} */ a) => isObj(a) && SYSTEM_ID.test(String(a.systemId)))
  && Array.isArray(d.links) && d.links.every(isLink) && Array.isArray(d.actions) && d.actions.every((/** @type {any} */ a) => isAction(a) && a.incidentId === d.incident.incidentId && Array.isArray(a.history) && a.history.every(isAction))
  && Array.isArray(d.reportingReviews) && d.reportingReviews.every(isReportingReview) && Array.isArray(d.postIncidentReviews) && d.postIncidentReviews.every(isPostReview)
  && Array.isArray(d.unresolvedItems) && Array.isArray(d.allowedTransitions) && Array.isArray(d.alerts) && (d.role === 'PRIMARY' || d.allowedTransitions.length === 0) && boundaryOk(d);

/** @param {any} o @param {string} systemId */
export const classifyIncListOutcome = (o, systemId) => classify(o, 'the incident list', (d) => isObj(d.system) && d.system.id === systemId && Array.isArray(d.incidents) && d.incidents.every(isIncidentSummary)
  && isOverview(d.overview) && count(d.total) && d.incidents.length <= d.total && isObj(d.settings) && Array.isArray(d.limitations) && boundaryOk(d));
/** @param {any} o @param {string} incidentId */
export const classifyIncDetailOutcome = (o, incidentId) => classify(o, 'the incident', (d) => isDetail(d) && d.incident.incidentId === incidentId);
/** @param {any} o @param {string} incidentId */
export const classifyIncTimelineOutcome = (o, incidentId) => classify(o, 'the incident timeline', (d) => d.incidentId === incidentId && Array.isArray(d.events) && d.events.every(isEvent)
  && d.events.every((/** @type {any} */ e, /** @type {number} */ i) => i === 0 || e.seq > d.events[i - 1].seq) && boundaryOk(d));
/** @param {any} o */
export const classifyIncCandidatesOutcome = (o) => classify(o, 'the linkable records', (d) => isObj(d.candidates) && Object.entries(d.candidates).every(([k, v]) => has(SOURCE_TYPE_LABELS, k) && isObj(v) && Array.isArray(v.items)
  && typeof v.truncated === 'boolean' && v.items.every((/** @type {any} */ x) => isObj(x) && str(x.sourceId) && str(x.label) && has(LINK_STATE_LABELS, x.liveState))) && boundaryOk(d));
/** @param {any} o */
export function classifyIncSaveOutcome(o) {
  if (!o.ok) return failed(o, 'the incident record');
  const d = o.data;
  if (!isObj(d) || typeof d.replayed !== 'boolean' || !str(d.subjectId) || !ID.incident.test(String(d.incidentId)) || !isObj(d.monitoring) || typeof d.monitoring.triggered !== 'boolean' || !boundaryOk(d)
    // The embedded detail carries no boundary of its own: it is checked under the boundary of the save response.
    || (d.detail !== null && !(isObj(d.detail) && isDetail({ ...d.detail, boundary: d.boundary })))) return bad('the incident record');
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
 * Download an incident export: must be an attachment whose X-Incident-Export-Sha256 header equals the SHA-256 of the
 * exact bytes received (a mismatch is refused, never saved).
 * @param {string} path @param {{ fetch?: typeof fetch, apiBaseUrl?: string }} [deps]
 */
export async function downloadIncExport(path, deps = {}) {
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
  const digest = res.headers.get('x-incident-export-sha256') ?? '';
  if (!/^attachment;/i.test(disposition) || !SHA.test(digest)) return { ok: /** @type {const} */ (false), message: 'The export response was not a verified attachment, so it was not saved.' };
  let bytes;
  try { bytes = await res.arrayBuffer(); } catch { return { ok: /** @type {const} */ (false), message: 'The export was interrupted.' }; }
  const actual = await sha256Hex(bytes);
  if (actual !== null && actual !== digest) return { ok: /** @type {const} */ (false), message: 'The export content did not match its SHA-256 header, so it was not saved.' };
  const m = /filename="([^"]+)"/.exec(disposition);
  return { ok: /** @type {const} */ (true), bytes, fileName: m ? m[1] : 'incident-export', mediaType: (res.headers.get('content-type') ?? '').split(';')[0], contentSha256: digest, digestChecked: actual !== null };
}

// ---- presentation ------------------------------------------------------------------------------------------
/** "3 of 7 incident records" — counts with their denominator, never a percentage. @param {number} n @param {number} d @param {string} what */
export const ofText = (n, d, what) => `${n} of ${d} ${what}`;
/** @param {string} s */
export const severityTone = (s) => (s === 'CRITICAL' || s === 'HIGH' ? 'bad' : s === 'MEDIUM' ? 'warn' : s === 'LOW' ? 'ok' : 'muted');
/** @param {string} s */
export const statusTone = (s) => (s === 'CLOSED' ? 'muted' : s === 'REPORTED' ? 'warn' : 'ok');
/** Wording for a transition button. @param {string} from @param {string} to */
export function transitionWording(from, to) {
  if (from === 'CLOSED' && to === 'INVESTIGATING') return 'Reopen (back to investigating)';
  if (to === 'TRIAGED' && from !== 'REPORTED') return 'Re-triage (back to triaged)';
  return `Mark as ${labelOf(STATUS_LABELS, to).toLowerCase()}`;
}
