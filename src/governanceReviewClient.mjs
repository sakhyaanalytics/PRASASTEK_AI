/**
 * QUICKWIN-15 — client helpers for governance reviews of locally registered AI systems.
 *
 * Framework-independent. Every response is exact-shape validated before anything is shown; an
 * unexpected shape (including any approval-like outcome or a verified actor) is reported as an error,
 * never displayed or "repaired". Wording rules:
 *   - a review is never an approval: outcomes are non-authorizing and the UI shows
 *     "Formal Approval — Unavailable";
 *   - findings are reviewer observations; remediation is "declared", never "verified";
 *   - counts are factual workflow counts, not assurance or compliance KPIs.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

export const REVIEW_STATUS_PATH = `${REGISTRY_PATH}/governance-review-status`;
export const reviewsPath = (systemId) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/governance-reviews`;
export const reviewPath = (systemId, reviewId) => `${reviewsPath(systemId)}/${encodeURIComponent(reviewId)}`;
export const reviewHistoryPath = (systemId, reviewId) => `${reviewPath(systemId, reviewId)}/history`;
export const findingsPath = (systemId, reviewId) => `${reviewPath(systemId, reviewId)}/findings`;
export const findingPath = (systemId, reviewId, findingId) => `${findingsPath(systemId, reviewId)}/${encodeURIComponent(findingId)}`;

export const REVIEW_TEXT_LIMITS = Object.freeze({ titleMin: 5, titleMax: 150, purposeMin: 20, purposeMax: 1000, justificationMin: 20, justificationMax: 1000, reasonMin: 10, reasonMax: 1000, optionalReasonMax: 500 });
export const FINDING_TEXT_LIMITS = Object.freeze({ descriptionMin: 10, descriptionMax: 1000, followUpMin: 5, followUpMax: 500, ownerMin: 2, ownerMax: 120, reasonMin: 5, reasonMax: 500 });

export const REVIEW_TYPE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'INITIAL_GOVERNANCE_REVIEW', label: 'Initial Governance Review' }),
  Object.freeze({ value: 'PERIODIC_REVIEW', label: 'Periodic Review' }),
  Object.freeze({ value: 'RISK_REASSESSMENT_REVIEW', label: 'Risk Reassessment Review' }),
  Object.freeze({ value: 'CONTROL_REVIEW', label: 'Control Review' }),
  Object.freeze({ value: 'EVIDENCE_REVIEW', label: 'Evidence Review' }),
  Object.freeze({ value: 'MATERIAL_CHANGE_REVIEW', label: 'Material Change Review' }),
]);
const TYPES = REVIEW_TYPE_OPTIONS.map((o) => o.value);
export const reviewTypeLabel = (v) => REVIEW_TYPE_OPTIONS.find((o) => o.value === v)?.label ?? v;

export const STATUS_LABELS = Object.freeze({ DRAFT: 'Draft', SUBMITTED: 'Submitted', IN_REVIEW: 'In Review', CHANGES_REQUESTED: 'Changes Requested', REVIEW_COMPLETED: 'Review Completed', CLOSED_WITHOUT_ENDORSEMENT: 'Closed Without Endorsement' });
const STATUSES = Object.keys(STATUS_LABELS);
export const ACTIVE_STATUSES = Object.freeze(['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED']);
export const FINAL_STATUSES = Object.freeze(['REVIEW_COMPLETED', 'CLOSED_WITHOUT_ENDORSEMENT']);
export const statusLabel = (v) => STATUS_LABELS[v] ?? v;

export const OUTCOME_LABELS = Object.freeze({
  FURTHER_REVIEW_REQUIRED: 'Further Review Required',
  CHANGES_REQUIRED: 'Changes Required',
  REVIEW_COMPLETED_NO_AUTHORIZATION: 'Review Completed — No Authorization Conferred',
  NOT_ENDORSED: 'Not Endorsed',
});
const OUTCOMES = Object.keys(OUTCOME_LABELS);
export const COMPLETION_OUTCOME_OPTIONS = Object.freeze(['FURTHER_REVIEW_REQUIRED', 'CHANGES_REQUIRED', 'REVIEW_COMPLETED_NO_AUTHORIZATION'].map((v) => Object.freeze({ value: v, label: OUTCOME_LABELS[v] })));
export const outcomeLabel = (v) => OUTCOME_LABELS[v] ?? v;

export const FINDING_CATEGORY_OPTIONS = Object.freeze([
  Object.freeze({ value: 'RISK_ASSESSMENT_GAP', label: 'Risk Assessment Gap' }),
  Object.freeze({ value: 'GOVERNANCE_CONTROL_GAP', label: 'Governance Control Gap' }),
  Object.freeze({ value: 'EVIDENCE_GAP', label: 'Evidence Gap' }),
  Object.freeze({ value: 'DATA_GOVERNANCE_CONCERN', label: 'Data Governance Concern' }),
  Object.freeze({ value: 'SECURITY_CONCERN', label: 'Security Concern' }),
  Object.freeze({ value: 'MONITORING_CONCERN', label: 'Monitoring Concern' }),
  Object.freeze({ value: 'DOCUMENTATION_GAP', label: 'Documentation Gap' }),
  Object.freeze({ value: 'OTHER', label: 'Other' }),
]);
const CATEGORIES = FINDING_CATEGORY_OPTIONS.map((o) => o.value);
export const findingCategoryLabel = (v) => FINDING_CATEGORY_OPTIONS.find((o) => o.value === v)?.label ?? v;
export const PRIORITY_LABELS = Object.freeze({ LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' });
const PRIORITIES = Object.keys(PRIORITY_LABELS);
export const FINDING_STATUS_LABELS = Object.freeze({ OPEN: 'Open', REMEDIATION_DECLARED: 'Remediation declared (unverified)', WITHDRAWN: 'Withdrawn' });
const FINDING_STATUSES = Object.keys(FINDING_STATUS_LABELS);
export const FINDING_TRANSITIONS = Object.freeze({ OPEN: Object.freeze(['REMEDIATION_DECLARED', 'WITHDRAWN']), REMEDIATION_DECLARED: Object.freeze(['OPEN', 'WITHDRAWN']), WITHDRAWN: Object.freeze([]) });
export const findingStatusLabel = (v) => FINDING_STATUS_LABELS[v] ?? v;

export const EVENT_LABELS = Object.freeze({
  CREATED: 'Draft created', SUBMITTED: 'Submitted (baseline captured)', REVIEW_STARTED: 'Review started', CHANGES_REQUESTED: 'Changes requested', REVIEW_RESUMED: 'Review resumed',
  CONTEXT_REFRESHED: 'Context refreshed (new baseline)', FINDING_RECORDED: 'Finding recorded', FINDING_UPDATED: 'Finding status changed', REVIEW_COMPLETED: 'Outcome recorded', CLOSED_WITHOUT_ENDORSEMENT: 'Closed without endorsement',
});
const EVENT_TYPES = Object.keys(EVENT_LABELS);
export const CONTEXT_STATUS_LABELS = Object.freeze({ CURRENT: 'Context current', CHANGED: 'Governance Context Changed — Review Required', NOT_CAPTURED: 'Not captured (draft)', UNAVAILABLE: 'Context unavailable' });
const CONTEXT_STATUSES = Object.keys(CONTEXT_STATUS_LABELS);
export const contextStatusLabel = (v) => CONTEXT_STATUS_LABELS[v] ?? v;
export const CHANGE_KIND_LABELS = Object.freeze({
  ASSESSMENT_RECORDED: 'Risk assessment recorded', ASSESSMENT_CHANGED: 'Newer risk assessment recorded', OWNER_CHANGED: 'Ownership changed', LIFECYCLE_CHANGED: 'Lifecycle stage changed',
  SYSTEM_REVISED: 'System record revised', MAPPING_ADDED: 'Control mapping added', MAPPING_UPDATED: 'Control mapping updated', MAPPING_REMOVED: 'Control mapping no longer present',
  EVIDENCE_ADDED: 'Evidence submitted', EVIDENCE_STATUS_CHANGED: 'Evidence status changed', EVIDENCE_REVISED: 'Evidence record revised', EVIDENCE_INTEGRITY_CHANGED: 'Evidence integrity result changed',
  EVIDENCE_REMOVED: 'Evidence no longer present',
});
const CHANGE_KINDS = Object.keys(CHANGE_KIND_LABELS);

export const FORMAL_APPROVAL_TITLE = 'Formal Approval — Unavailable';
export const FORMAL_APPROVAL_TEXT = 'A governance review documents findings and a non-authorizing outcome. It is not authorization to deploy or operate this AI system and does not change its risk decision. Formal approval requires enterprise identity, verified authorization records and approval-policy enforcement, which this build does not provide.';
export const ACTOR_LIMITATION = 'Not recorded — this demonstration has no verified identity, so no reviewer or requester is recorded.';

/** Workflow actions offered for a review status (the server re-checks every transition). */
export const ACTION_DEFS = Object.freeze({
  SUBMIT: Object.freeze({ label: 'Submit Review', from: Object.freeze(['DRAFT']), reason: 'optional', context: true, help: 'Submitting captures the current governance context (assessment, control mappings, evidence) as the review baseline.' }),
  START_REVIEW: Object.freeze({ label: 'Start Review', from: Object.freeze(['SUBMITTED']), reason: 'optional', context: false, help: 'Moves the review into In Review so findings can be recorded.' }),
  REQUEST_CHANGES: Object.freeze({ label: 'Request Changes', from: Object.freeze(['IN_REVIEW']), reason: 'required', context: false, help: 'Asks for additional information, control updates, assessments or evidence. State what is needed.' }),
  RESUME_REVIEW: Object.freeze({ label: 'Resume Review', from: Object.freeze(['CHANGES_REQUESTED']), reason: 'required', context: false, help: 'Returns the review to In Review. Describe what was provided or why review resumes.' }),
  REFRESH_CONTEXT: Object.freeze({ label: 'Refresh Review Context', from: Object.freeze(['SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED']), reason: 'required', context: true, help: 'Records a new baseline after you have reviewed the listed changes. The original baseline is retained.' }),
  COMPLETE_REVIEW: Object.freeze({ label: 'Record Review Outcome', from: Object.freeze(['IN_REVIEW']), reason: 'required', context: true, help: 'Records a non-authorizing outcome with its rationale. The review becomes final; further evaluation needs a new review.' }),
  CLOSE_WITHOUT_ENDORSEMENT: Object.freeze({ label: 'Close Without Endorsement', from: Object.freeze(['IN_REVIEW']), reason: 'required', context: true, help: 'Concludes the review with the Not Endorsed outcome. The review becomes final.' }),
});
/** @param {string} status */
export const actionsFor = (status) => Object.keys(ACTION_DEFS).filter((a) => ACTION_DEFS[a].from.includes(status));

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const REVIEW_ID = /^GRV-[0-9A-F]{16}$/;
const BASELINE_ID = /^GRB-[0-9A-F]{16}$/;
const FINDING_ID = /^GRF-[0-9A-F]{16}$/;
const EVENT_ID = /^GRE-[0-9A-F]{16}$/;
const MAPPING_ID = /^CMP-[0-9A-F]{16}$/;
const EVIDENCE_ID = /^EVD-[0-9A-F]{16}$/;
const CONTROL_ID = /^GC-[A-Z]{3}-[0-9]{2}$/;
const ASSESSMENT_ID = /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const exact = (o, keys) => isObj(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const isInt = (v, min) => Number.isSafeInteger(v) && v >= min;
const iso = (v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const nullableStr = (v) => v === null || str(v);
const DECISIONS = ['BLOCKED', 'REVIEW_REQUIRED', 'ELIGIBLE_FOR_APPROVAL'];

/** @param {unknown} c */
export function isReviewContext(c) {
  if (!exact(c, ['system', 'assessment', 'controlMappings', 'evidence'])) return false;
  const s = c.system;
  if (!exact(s, ['revision', 'owner', 'lifecycleStage']) || !isInt(s.revision, 1) || !str(s.owner) || !str(s.lifecycleStage)) return false;
  const a = c.assessment;
  if (a !== null && !(exact(a, ['eventId', 'decision', 'policyVersion', 'recordedAt', 'authorizationStatus']) && str(a.eventId) && ASSESSMENT_ID.test(a.eventId) && DECISIONS.includes(a.decision) && str(a.policyVersion) && iso(a.recordedAt) && str(a.authorizationStatus))) return false;
  if (!Array.isArray(c.controlMappings) || !Array.isArray(c.evidence)) return false;
  return c.controlMappings.every((m) => exact(m, ['mappingId', 'controlId', 'revision', 'applicability', 'implementationStatus']) && str(m.mappingId) && MAPPING_ID.test(m.mappingId) && str(m.controlId) && CONTROL_ID.test(m.controlId) && isInt(m.revision, 1) && str(m.applicability) && str(m.implementationStatus))
    && c.evidence.every((e) => exact(e, ['evidenceId', 'revision', 'status', 'controlMappingId', 'sha256', 'integrityResult']) && str(e.evidenceId) && EVIDENCE_ID.test(e.evidenceId) && isInt(e.revision, 1) && ['SUBMITTED', 'SUPERSEDED', 'WITHDRAWN'].includes(e.status)
      && (e.controlMappingId === null || (str(e.controlMappingId) && MAPPING_ID.test(e.controlMappingId))) && str(e.sha256) && SHA256.test(e.sha256) && (e.integrityResult === null || ['MATCHED', 'MISMATCH', 'ARTIFACT_MISSING'].includes(e.integrityResult)));
}

const REVIEW_KEYS = ['reviewId', 'systemId', 'title', 'reviewType', 'purpose', 'justification', 'status', 'outcome', 'outcomeRationale', 'requestedAt', 'submittedAt', 'completedAt', 'updatedAt', 'revision', 'originalBaselineId', 'currentBaselineId', 'requestedBy', 'actorVerification'];
/** @param {any} r @param {string} systemId */
function reviewFields(r, systemId) {
  const final = FINAL_STATUSES.includes(r.status);
  return str(r.reviewId) && REVIEW_ID.test(r.reviewId) && r.systemId === systemId && str(r.title) && TYPES.includes(r.reviewType) && str(r.purpose) && str(r.justification)
    && STATUSES.includes(r.status) && (final ? OUTCOMES.includes(r.outcome) && str(r.outcomeRationale) && iso(r.completedAt) : r.outcome === null && r.outcomeRationale === null && r.completedAt === null)
    && (r.status !== 'CLOSED_WITHOUT_ENDORSEMENT' || r.outcome === 'NOT_ENDORSED') && (r.status !== 'REVIEW_COMPLETED' || r.outcome !== 'NOT_ENDORSED')
    && iso(r.requestedAt) && iso(r.updatedAt) && (r.status === 'DRAFT' ? r.submittedAt === null : iso(r.submittedAt)) && isInt(r.revision, 1)
    && (r.status === 'DRAFT' ? r.originalBaselineId === null && r.currentBaselineId === null : str(r.originalBaselineId) && BASELINE_ID.test(r.originalBaselineId) && str(r.currentBaselineId) && BASELINE_ID.test(r.currentBaselineId))
    && r.requestedBy === null && r.actorVerification === 'unverified';
}
/** @param {unknown} r @param {string} systemId */
export const isReviewRecord = (r, systemId) => exact(r, REVIEW_KEYS) && reviewFields(r, systemId);
const COUNT_KEYS = ['total', 'open', 'remediationDeclared', 'withdrawn'];
const isCounts = (c) => exact(c, COUNT_KEYS) && COUNT_KEYS.every((k) => isInt(c[k], 0)) && c.open + c.remediationDeclared + c.withdrawn === c.total;
const LIST_ITEM_KEYS = [...REVIEW_KEYS, 'contextStatus', 'contextChangeCount', 'baselineAssessment', 'findingCounts'];
/** @param {unknown} r @param {string} systemId */
export function isReviewListItem(r, systemId) {
  if (!exact(r, LIST_ITEM_KEYS) || !reviewFields(r, systemId) || !CONTEXT_STATUSES.includes(r.contextStatus) || !isInt(r.contextChangeCount, 0) || !isCounts(r.findingCounts)) return false;
  if ((r.contextStatus === 'CHANGED') !== (r.contextChangeCount > 0)) return false;
  return r.baselineAssessment === null || (isObj(r.baselineAssessment) && DECISIONS.includes(r.baselineAssessment.decision) && str(r.baselineAssessment.eventId));
}
/** @param {unknown} b @param {string} systemId @param {string} reviewId */
export const isBaseline = (b, systemId, reviewId) => exact(b, ['baselineId', 'reviewId', 'systemId', 'capturedAt', 'captureReason', 'context', 'contextFingerprint'])
  && str(b.baselineId) && BASELINE_ID.test(b.baselineId) && b.reviewId === reviewId && b.systemId === systemId && iso(b.capturedAt) && ['SUBMISSION', 'REFRESH'].includes(b.captureReason)
  && isReviewContext(b.context) && str(b.contextFingerprint) && SHA256.test(b.contextFingerprint);
const FINDING_KEYS = ['findingId', 'reviewId', 'systemId', 'category', 'priority', 'description', 'followUpAction', 'responsibleParty', 'status', 'statusReason', 'recordedAt', 'updatedAt', 'recordedBy', 'actorVerification'];
/** @param {unknown} f @param {string} systemId @param {string} reviewId */
export const isFinding = (f, systemId, reviewId) => exact(f, FINDING_KEYS) && str(f.findingId) && FINDING_ID.test(f.findingId) && f.reviewId === reviewId && f.systemId === systemId
  && CATEGORIES.includes(f.category) && PRIORITIES.includes(f.priority) && str(f.description) && str(f.followUpAction) && nullableStr(f.responsibleParty) && FINDING_STATUSES.includes(f.status)
  && nullableStr(f.statusReason) && iso(f.recordedAt) && iso(f.updatedAt) && f.recordedBy === null && f.actorVerification === 'unverified';
const EVENT_KEYS = ['eventId', 'reviewId', 'systemId', 'eventType', 'previousStatus', 'newStatus', 'outcome', 'reason', 'findingId', 'baselineId', 'recordedAt', 'resultingRevision', 'recordedBy', 'actorVerification'];
/** @param {unknown} e @param {string} systemId @param {string} reviewId */
export const isReviewEvent = (e, systemId, reviewId) => exact(e, EVENT_KEYS) && str(e.eventId) && EVENT_ID.test(e.eventId) && e.reviewId === reviewId && e.systemId === systemId
  && EVENT_TYPES.includes(e.eventType) && nullableStr(e.previousStatus) && nullableStr(e.newStatus) && (e.outcome === null || OUTCOMES.includes(e.outcome)) && nullableStr(e.reason)
  && (e.findingId === null || (str(e.findingId) && FINDING_ID.test(e.findingId))) && (e.baselineId === null || (str(e.baselineId) && BASELINE_ID.test(e.baselineId)))
  && iso(e.recordedAt) && isInt(e.resultingRevision, 1) && e.recordedBy === null && e.actorVerification === 'unverified';
const isChange = (c) => exact(c, ['kind', 'subjectId', 'previous', 'current']) && CHANGE_KINDS.includes(c.kind) && str(c.subjectId) && nullableStr(c.previous) && nullableStr(c.current);
/** The constant boundary must say approval is unavailable; anything else is not shown. */
const isBoundary = (g) => isObj(g) && g.formalApproval === 'UNAVAILABLE' && g.authorizationStatus === 'UNKNOWN' && g.authorizationEffect === 'NONE' && g.riskDecisionEffect === 'NONE' && str(g.explanation);
const isFp = (v) => v === null || (str(v) && SHA256.test(v));

/** @param {unknown} v @param {string} systemId */
export function isReviewListResponse(v, systemId) {
  if (!isObj(v) || v.systemId !== systemId || !isObj(v.system) || v.system.id !== systemId || !isInt(v.systemRevision, 1) || !Array.isArray(v.records) || !isInt(v.total, v.records.length)) return false;
  if (typeof v.contextAvailable !== 'boolean' || (v.contextAvailable ? !isReviewContext(v.currentContext) || !str(v.contextFingerprint) || !SHA256.test(v.contextFingerprint) : v.currentContext !== null || v.contextFingerprint !== null)) return false;
  if (!isBoundary(v.governanceBoundary) || !isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0)) return false;
  if (v.activeReviewId !== null && !(str(v.activeReviewId) && REVIEW_ID.test(v.activeReviewId))) return false;
  const seen = new Set();
  for (const r of v.records) { if (!isReviewListItem(r, systemId) || seen.has(r.reviewId)) return false; seen.add(r.reviewId); }
  return true;
}

/** @param {unknown} v @param {string} systemId @param {string} reviewId */
export function isReviewDetailResponse(v, systemId, reviewId) {
  if (!isObj(v) || v.systemId !== systemId || !isObj(v.system) || v.system.id !== systemId || !isReviewRecord(v.review, systemId) || v.review.reviewId !== reviewId) return false;
  if (!CONTEXT_STATUSES.includes(v.contextStatus) || !Array.isArray(v.contextChanges) || !v.contextChanges.every(isChange) || (v.contextStatus === 'CHANGED') !== (v.contextChanges.length > 0)) return false;
  if ((v.currentContext !== null && !isReviewContext(v.currentContext)) || !isFp(v.contextFingerprint) || (v.currentContext === null) !== (v.contextFingerprint === null)) return false;
  const draft = v.review.status === 'DRAFT';
  if (draft ? v.originalBaseline !== null || v.currentBaseline !== null : !isBaseline(v.originalBaseline, systemId, reviewId) || !isBaseline(v.currentBaseline, systemId, reviewId)) return false;
  if (!draft && (v.originalBaseline.baselineId !== v.review.originalBaselineId || v.currentBaseline.baselineId !== v.review.currentBaselineId)) return false;
  if (!isInt(v.baselineCount, 0) || !Array.isArray(v.findings) || !v.findings.every((f) => isFinding(f, systemId, reviewId)) || !isCounts(v.findingCounts)) return false;
  if (!Array.isArray(v.events) || !v.events.every((e) => isReviewEvent(e, systemId, reviewId))) return false;
  const p = v.page;
  return isObj(p) && isInt(p.limit, 1) && p.returned === v.events.length && isInt(p.total, p.returned) && isBoundary(v.governanceBoundary) && isObj(v.integrity) && isInt(v.integrity.unreadableRecords, 0);
}

const SUMMARY_KEYS = ['systemId', 'total', 'draft', 'submitted', 'inReview', 'changesRequested', 'completed', 'closedWithoutEndorsement', 'contextChanged', 'contextUnknown', 'openFindings', 'activeReviewId'];
/** @param {unknown} v */
export function isReviewStatusResponse(v) {
  if (!isObj(v) || !Array.isArray(v.statuses) || !isInt(v.systemsWithoutReviews, 0) || !isInt(v.registeredSystems, 0) || typeof v.contextAvailable !== 'boolean' || !isBoundary(v.governanceBoundary)) return false;
  if (!isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0)) return false;
  const seen = new Set();
  for (const s of v.statuses) {
    if (!exact(s, SUMMARY_KEYS) || !str(s.systemId) || !SYSTEM_ID.test(s.systemId) || seen.has(s.systemId) || !isInt(s.total, 1)) return false;
    if (!SUMMARY_KEYS.slice(2, -1).every((k) => isInt(s[k], 0))) return false;
    if (s.draft + s.submitted + s.inReview + s.changesRequested + s.completed + s.closedWithoutEndorsement !== s.total) return false;
    if (s.activeReviewId !== null && !(str(s.activeReviewId) && REVIEW_ID.test(s.activeReviewId))) return false;
    seen.add(s.systemId);
  }
  return true;
}

const serverMessage = (d) => (isObj(d) && str(d.error) && d.error.length <= 400 ? d.error : null);
const serverCode = (d) => (isObj(d) && str(d.code) ? d.code : '');
function serverFieldErrors(d) {
  const out = {};
  if (isObj(d) && isObj(d.fieldErrors)) for (const [k, m] of Object.entries(d.fieldErrors)) if (str(m) && m.length <= 300) out[k] = m;
  return out;
}
/** @param {any} outcome @param {string} what */
function readFailure(outcome, what) {
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: `${what} could not be loaded: the governance API could not be reached.` };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: `${what} could not be loaded: the response could not be read.` };
  if (outcome.kind === 'success') return { ok: false, reason: 'invalid', message: `${what} were returned in an unexpected shape, so nothing is shown.` };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: `${what} could not be loaded: ${serverMessage(outcome.data) ?? 'not found.'}` };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: `${what} could not be loaded: storage is unavailable.` };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: serverMessage(outcome.data) ?? `Access to ${what.toLowerCase()} was refused.` };
  return { ok: false, reason: 'rejected', message: `${what} could not be loaded (HTTP ${outcome.status}).` };
}
/** @param {any} outcome @param {string} systemId */
export function classifyReviewListOutcome(outcome, systemId) {
  if (outcome.kind === 'success' && isReviewListResponse(outcome.data, systemId)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Governance reviews');
}
/** @param {any} outcome @param {string} systemId @param {string} reviewId */
export function classifyReviewDetailOutcome(outcome, systemId, reviewId) {
  if (outcome.kind === 'success' && isReviewDetailResponse(outcome.data, systemId, reviewId)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Review details');
}
/** @param {any} outcome */
export function classifyReviewStatusOutcome(outcome) {
  if (outcome.kind === 'success' && isReviewStatusResponse(outcome.data)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Governance review summaries');
}

const CONFLICT_REASONS = {
  GOVERNANCE_REVIEW_STALE_REVISION: 'stale', GOVERNANCE_REVIEW_CONTEXT_CHANGED: 'context-changed', GOVERNANCE_REVIEW_CONTEXT_REFRESH_REQUIRED: 'refresh-required',
  GOVERNANCE_REVIEW_ACTIVE_REVIEW_EXISTS: 'active-exists', GOVERNANCE_REVIEW_NOT_SUPPORTED: 'unsupported-system', GOVERNANCE_REVIEW_INVALID_TRANSITION: 'invalid-transition',
};
/**
 * Create / action / finding outcome. Never reports success unless the stored review (and finding, when
 * one is expected) is valid and the boundary still says approval is unavailable.
 * @param {any} outcome @param {string} systemId @param {string | null} reviewId
 */
export function classifyReviewSaveOutcome(outcome, systemId, reviewId) {
  if (outcome.kind === 'success') {
    const d = outcome.data;
    if (isObj(d) && isReviewRecord(d.review, systemId) && (reviewId === null || d.review.reviewId === reviewId) && isReviewEvent(d.event, systemId, d.review.reviewId) && typeof d.replayed === 'boolean'
      && isBoundary(d.governanceBoundary) && (d.finding === undefined || d.finding === null || isFinding(d.finding, systemId, d.review.reviewId))) return { ok: true, review: d.review, event: d.event, finding: d.finding ?? null, replayed: d.replayed };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'The governance API could not be reached. The change was not confirmed; reload the review before trying again.', fieldErrors: {} };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'The API response could not be read. Reload the review before trying again.', fieldErrors: {} };
  if (outcome.kind === 'success') return { ok: false, reason: 'invalid', message: 'The API returned an unexpected result, so the change is not shown as completed. Reload the review before trying again.', fieldErrors: {} };
  const message = serverMessage(outcome.data);
  const code = serverCode(outcome.data);
  const fieldErrors = serverFieldErrors(outcome.data);
  const activeReviewId = isObj(outcome.data) && str(outcome.data.reviewId) && REVIEW_ID.test(outcome.data.reviewId) ? outcome.data.reviewId : null;
  if (code === 'GOVERNANCE_REVIEW_FORMAL_APPROVAL_UNAVAILABLE') return { ok: false, reason: 'approval-unavailable', message: message ?? FORMAL_APPROVAL_TEXT, fieldErrors };
  if (outcome.status === 400) return { ok: false, reason: 'invalid-input', message: message ?? 'Some fields are invalid.', fieldErrors };
  if (outcome.status === 409) return { ok: false, reason: CONFLICT_REASONS[code] ?? 'conflict', message: message ?? 'The request conflicts with the current review.', fieldErrors: {}, ...(activeReviewId ? { activeReviewId } : {}) };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: message ?? 'The request was refused.', fieldErrors: {} };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: message ?? 'The AI system, review or finding was not found.', fieldErrors: {} };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: message ?? 'Governance review storage is unavailable. Nothing was changed.', fieldErrors: {} };
  return { ok: false, reason: 'rejected', message: `The API rejected the request (HTTP ${outcome.status}). Nothing was confirmed.`, fieldErrors: {} };
}

const norm = (s, multiline) => {
  const n = String(s ?? '').normalize('NFC');
  return multiline ? n.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim() : n.replace(/\s+/g, ' ').trim();
};
/** @param {string} value @param {string} label @param {number} min @param {number} max @param {boolean} multiline @param {boolean} required */
function check(value, label, min, max, multiline, required) {
  const v = norm(value, multiline);
  if (v === '') return required ? `${label} is required.` : null;
  if (v.length < min) return `${label} must be at least ${min} characters.`;
  if (v.length > max) return `${label} must be at most ${max} characters.`;
  return null;
}
const put = (errors, key, msg) => { if (msg) errors[key] = msg; };

/** Client-side pre-check of a new review (the server is authoritative). @param {{ title: string, reviewType: string, purpose: string, justification: string }} d */
export function validateReviewDraft(d) {
  const L = REVIEW_TEXT_LIMITS;
  const errors = {};
  put(errors, 'title', check(d.title, 'Review title', L.titleMin, L.titleMax, false, true));
  if (!TYPES.includes(d.reviewType)) errors.reviewType = 'Select a review type.';
  put(errors, 'purpose', check(d.purpose, 'Review purpose', L.purposeMin, L.purposeMax, true, true));
  put(errors, 'justification', check(d.justification, 'Justification', L.justificationMin, L.justificationMax, true, true));
  return errors;
}
/** @param {string} action @param {string} reason @param {string} outcome */
export function validateActionDraft(action, reason, outcome) {
  const def = ACTION_DEFS[action];
  const errors = {};
  if (!def) { errors.action = 'Select an action.'; return errors; }
  const label = action === 'COMPLETE_REVIEW' || action === 'CLOSE_WITHOUT_ENDORSEMENT' ? 'Decision rationale' : 'Reason';
  const L = REVIEW_TEXT_LIMITS;
  put(errors, 'reason', def.reason === 'required' ? check(reason, label, L.reasonMin, L.reasonMax, true, true) : check(reason, label, 1, L.optionalReasonMax, true, false));
  if (action === 'COMPLETE_REVIEW' && !COMPLETION_OUTCOME_OPTIONS.some((o) => o.value === outcome)) errors.outcome = 'Select a review outcome.';
  return errors;
}
/** @param {{ category: string, priority: string, description: string, followUpAction: string, responsibleParty: string }} d */
export function validateFindingDraft(d) {
  const L = FINDING_TEXT_LIMITS;
  const errors = {};
  if (!CATEGORIES.includes(d.category)) errors.category = 'Select a finding category.';
  if (!PRIORITIES.includes(d.priority)) errors.priority = 'Select a priority.';
  put(errors, 'description', check(d.description, 'Finding description', L.descriptionMin, L.descriptionMax, true, true));
  put(errors, 'followUpAction', check(d.followUpAction, 'Required follow-up action', L.followUpMin, L.followUpMax, true, true));
  put(errors, 'responsibleParty', check(d.responsibleParty, 'Responsible team / owner', L.ownerMin, L.ownerMax, false, false));
  return errors;
}
/** @param {string} from @param {string} to @param {string} reason */
export function validateFindingStatusDraft(from, to, reason) {
  const errors = {};
  if (!(FINDING_TRANSITIONS[from] ?? []).includes(to)) errors.status = 'Select an allowed status.';
  put(errors, 'reason', check(reason, 'Reason', FINDING_TEXT_LIMITS.reasonMin, FINDING_TEXT_LIMITS.reasonMax, true, true));
  return errors;
}

/** @param {{ title: string, reviewType: string, purpose: string, justification: string }} d @param {string} submissionKey */
export const toCreateRequest = (d, submissionKey) => ({ title: d.title, reviewType: d.reviewType, purpose: d.purpose, justification: d.justification, submissionKey });
/**
 * @param {string} action @param {{ reason: string, outcome: string }} d @param {number} expectedRevision @param {string | null} fingerprint @param {string} submissionKey
 */
export function toActionRequest(action, d, expectedRevision, fingerprint, submissionKey) {
  const body = { action, expectedRevision, submissionKey };
  if (norm(d.reason, true) !== '') body.reason = d.reason;
  if (action === 'COMPLETE_REVIEW') body.outcome = d.outcome;
  if (action === 'CLOSE_WITHOUT_ENDORSEMENT') body.outcome = 'NOT_ENDORSED';
  if (ACTION_DEFS[action]?.context) body.expectedContextFingerprint = fingerprint;
  return body;
}
/** @param {{ category: string, priority: string, description: string, followUpAction: string, responsibleParty: string }} d @param {number} expectedRevision @param {string} submissionKey */
export const toFindingRequest = (d, expectedRevision, submissionKey) => ({
  category: d.category, priority: d.priority, description: d.description, followUpAction: d.followUpAction,
  responsibleParty: norm(d.responsibleParty, false) === '' ? null : d.responsibleParty, expectedRevision, submissionKey,
});

/** Factual counts for the section summary. @param {Array<any>} records */
export function reviewCounts(records) {
  const c = { total: records.length, open: 0, inProgress: 0, changesRequested: 0, attention: 0, completed: 0 };
  for (const r of records) {
    if (ACTIVE_STATUSES.includes(r.status)) c.open++;
    if (r.status === 'IN_REVIEW') c.inProgress++;
    if (r.status === 'CHANGES_REQUESTED') c.changesRequested++;
    if (FINAL_STATUSES.includes(r.status)) c.completed++;
    if (ACTIVE_STATUSES.includes(r.status) && (r.contextStatus === 'CHANGED' || r.status === 'CHANGES_REQUESTED')) c.attention++;
  }
  return c;
}

/** One-line human text for a context change. @param {{ kind: string, subjectId: string, previous: string | null, current: string | null }} c */
export function changeText(c) {
  const label = CHANGE_KIND_LABELS[c.kind] ?? c.kind;
  const subject = c.subjectId === 'system' ? '' : ` ${c.subjectId}`;
  const values = c.previous !== null && c.current !== null ? `: ${c.previous} → ${c.current}` : c.current !== null ? `: ${c.current}` : c.previous !== null ? ` (was ${c.previous})` : '';
  return `${label}${subject}${values}`;
}
