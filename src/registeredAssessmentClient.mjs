/**
 * QUICKWIN-12 — client helpers for risk assessments of locally registered AI systems.
 *
 * Framework-independent. Responses are exact-shape validated before anything is shown; an
 * unexpected shape is reported as an error, never displayed or "repaired". A registered system is
 * Not Assessed unless the server returns a stored assessment for it. Legal applicability and
 * control status are assessor-declared (unverified); authorization is always UNKNOWN because no
 * authorization record exists for registered systems, so the decision is never Eligible for approval.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

export const ASSESSMENT_STATUS_PATH = `${REGISTRY_PATH}/assessment-status`;
export const assessmentPath = (systemId) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/risk-assessments`;
export const LATEST_RECORDED = 'Latest Recorded Assessment';
export const BASIS_LIMITS = Object.freeze({ min: 10, max: 500 });

export const LEGAL_OPTIONS = Object.freeze([
  Object.freeze({ value: 'PERMITTED', label: 'Permitted', hint: 'The assessor declares the intended use is legally permitted.' }),
  Object.freeze({ value: 'PROHIBITED', label: 'Prohibited', hint: 'The assessor declares the intended use is prohibited. The decision will be Blocked.' }),
  Object.freeze({ value: 'UNKNOWN', label: 'Unknown', hint: 'Not yet determined. Unknown facts always lead to review.' }),
]);
export const CONTROL_OPTIONS = Object.freeze([
  Object.freeze({ value: 'PASSED', label: 'Passed', hint: 'The assessor declares critical controls passed.' }),
  Object.freeze({ value: 'DEFICIENT', label: 'Deficient', hint: 'The assessor declares open critical-control findings.' }),
  Object.freeze({ value: 'UNKNOWN', label: 'Unknown', hint: 'Not yet determined. Unknown facts always lead to review.' }),
]);
const LEGAL = LEGAL_OPTIONS.map((o) => o.value);
const CONTROL = CONTROL_OPTIONS.map((o) => o.value);

const FACT_LABELS = { PERMITTED: 'Permitted', PROHIBITED: 'Prohibited', PASSED: 'Passed', DEFICIENT: 'Deficient', UNKNOWN: 'Unknown' };
export const factLabel = (v) => FACT_LABELS[v] ?? v;
const GATE_LABELS = {
  REQUIRES_LEGAL_REVIEW: 'Requires legal review', CLEARED_FOR_DEMO: 'Cleared (demo)',
  BLOCKED: 'Blocked', OPEN_FINDINGS: 'Open findings', UNKNOWN_FINDINGS: 'Unknown findings', PASSED: 'Passed',
  APPROVED_DEMO: 'Authorized (demo)', NOT_AUTHORIZED: 'Not authorized',
};
export const gateLabel = (v) => GATE_LABELS[v] ?? v;
export const PROVENANCE_LABELS = Object.freeze({
  ASSESSOR_DECLARED_UNVERIFIED: 'Declared by the assessor · not verified evidence',
  SERVER_NO_AUTHORIZATION_RECORD: 'Set by the server · no authorization record exists',
});

const EVENT_ID = /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const KEYS = ['eventId', 'sequence', 'aiSystemId', 'decision', 'policyVersion', 'recordedAt', 'source', 'actorVerification', 'legalGate', 'controlGate', 'authorizationGate', 'facts', 'factProvenance', 'basis', 'assessedSystem'];
const FACT_KEYS = ['legalApplicability', 'controlStatus', 'authorizationStatus'];
const SNAP_KEYS = ['name', 'systemType', 'owner', 'domain', 'lifecycleStage', 'revision'];
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const exact = (o, keys) => isObj(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const isInt = (v, min) => Number.isSafeInteger(v) && v >= min;
const isProvenance = (p) => isObj(p) && ['label', 'storage', 'source', 'durability', 'limitations'].every((k) => str(p[k]));

/** Exact-shape check of one stored assessment. @param {unknown} v */
export function isRegisteredAssessment(v) {
  if (!exact(v, KEYS) || !exact(v.facts, FACT_KEYS) || !exact(v.factProvenance, FACT_KEYS) || !exact(v.assessedSystem, SNAP_KEYS)) return false;
  const s = v.assessedSystem;
  return str(v.eventId) && EVENT_ID.test(v.eventId) && isInt(v.sequence, 1)
    && str(v.aiSystemId) && SYSTEM_ID.test(v.aiSystemId)
    && (v.decision === 'BLOCKED' || v.decision === 'REVIEW_REQUIRED')
    && str(v.policyVersion) && /^[A-Za-z0-9._-]{1,32}$/.test(v.policyVersion)
    && str(v.recordedAt) && ISO_UTC.test(v.recordedAt) && !Number.isNaN(Date.parse(v.recordedAt))
    && v.source === 'synthetic-demonstration' && v.actorVerification === 'unverified'
    && str(v.legalGate) && str(v.controlGate) && str(v.authorizationGate)
    && LEGAL.includes(v.facts.legalApplicability) && CONTROL.includes(v.facts.controlStatus) && v.facts.authorizationStatus === 'UNKNOWN'
    && v.factProvenance.legalApplicability === 'ASSESSOR_DECLARED_UNVERIFIED' && v.factProvenance.controlStatus === 'ASSESSOR_DECLARED_UNVERIFIED'
    && v.factProvenance.authorizationStatus === 'SERVER_NO_AUTHORIZATION_RECORD'
    && str(v.basis) && v.basis.length >= BASIS_LIMITS.min && v.basis.length <= BASIS_LIMITS.max
    && str(s.name) && str(s.systemType) && str(s.owner) && str(s.domain) && str(s.lifecycleStage) && isInt(s.revision, 1);
}

/** @param {unknown} v @param {string} systemId */
export function isAssessmentListResponse(v, systemId) {
  if (!isObj(v) || v.systemId !== systemId || !Array.isArray(v.records)) return false;
  if (!v.records.every((r) => isRegisteredAssessment(r) && r.aiSystemId === systemId)) return false;
  const p = v.page;
  if (!isObj(p) || !isInt(p.limit, 1) || p.returned !== v.records.length || !isInt(p.total, p.returned)) return false;
  if (!isProvenance(v.provenance) || !isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0)) return false;
  // Newest first and unique, as the server promises.
  for (let i = 1; i < v.records.length; i++) if (v.records[i].sequence >= v.records[i - 1].sequence) return false;
  return true;
}

/** @param {unknown} v */
export function isAssessmentStatusResponse(v) {
  if (!isObj(v) || !Array.isArray(v.statuses) || !isProvenance(v.provenance)) return false;
  const seen = new Set();
  for (const s of v.statuses) {
    if (!exact(s, ['systemId', 'count', 'latest']) || !str(s.systemId) || seen.has(s.systemId) || !isInt(s.count, 1)) return false;
    if (!isRegisteredAssessment(s.latest) || s.latest.aiSystemId !== s.systemId) return false;
    seen.add(s.systemId);
  }
  return true;
}

const serverMessage = (d) => (isObj(d) && str(d.error) && d.error.length <= 300 ? d.error : null);
const serverCode = (d) => (isObj(d) && str(d.code) ? d.code : '');
function serverFieldErrors(d) {
  const out = {};
  if (isObj(d) && isObj(d.fieldErrors)) for (const [k, m] of Object.entries(d.fieldErrors)) if (str(m) && m.length <= 300) out[k] = m;
  return out;
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome @param {string} systemId
 * @returns {import('./registeredAssessmentClient.d.mts').AssessmentListOutcome}
 */
export function classifyAssessmentListOutcome(outcome, systemId) {
  if (outcome.kind === 'success') {
    return isAssessmentListResponse(outcome.data, systemId)
      ? { ok: true, result: /** @type {any} */ (outcome.data) }
      : { ok: false, reason: 'invalid', message: 'Assessments were returned in an unexpected shape, so none are shown.' };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'Assessments could not be loaded: the governance API could not be reached.' };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'Assessments could not be loaded: the response could not be read.' };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: 'Assessments could not be loaded: this system was not found in the local registry.' };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: 'Assessments could not be loaded: assessment storage is unavailable.' };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: serverMessage(outcome.data) ?? 'Access to assessments was refused.' };
  return { ok: false, reason: 'rejected', message: `Assessments could not be loaded (HTTP ${outcome.status}).` };
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome @param {string} systemId
 * @returns {import('./registeredAssessmentClient.d.mts').AssessOutcome}
 */
export function classifyAssessOutcome(outcome, systemId) {
  if (outcome.kind === 'success') {
    const d = outcome.data;
    if (isObj(d) && isRegisteredAssessment(d.assessment) && d.assessment.aiSystemId === systemId && typeof d.replayed === 'boolean' && isProvenance(d.provenance)) {
      return { ok: true, assessment: /** @type {any} */ (d.assessment), replayed: d.replayed };
    }
    return { ok: false, reason: 'invalid', message: 'The API returned an unexpected result, so no assessment is shown as completed. Reload the assessments before trying again.', fieldErrors: {} };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'The governance API could not be reached. No assessment was confirmed as recorded; reload the assessments before trying again.', fieldErrors: {} };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'The API response could not be read. Reload the assessments before trying again.', fieldErrors: {} };
  const message = serverMessage(outcome.data);
  const code = serverCode(outcome.data);
  if (outcome.status === 400) return { ok: false, reason: 'invalid-input', message: message ?? 'Some fields are invalid.', fieldErrors: serverFieldErrors(outcome.data) };
  if (outcome.status === 409 && code === 'REGISTERED_ASSESSMENT_STALE_REVISION') return { ok: false, reason: 'stale', message: message ?? 'This AI system was changed after you opened it.', fieldErrors: {} };
  if (outcome.status === 409 && code === 'REGISTERED_ASSESSMENT_NOT_SUPPORTED') return { ok: false, reason: 'unsupported', message: message ?? 'This AI system cannot be assessed.', fieldErrors: {} };
  if (outcome.status === 409) return { ok: false, reason: 'conflict', message: message ?? 'The assessment conflicts with the current record.', fieldErrors: {} };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: message ?? 'The assessment was refused.', fieldErrors: {} };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: message ?? 'This AI system was not found in the local registry.', fieldErrors: {} };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: message ?? 'Assessment storage is unavailable. No assessment was recorded.', fieldErrors: {} };
  return { ok: false, reason: 'rejected', message: `The API rejected the assessment (HTTP ${outcome.status}). No assessment was confirmed as recorded.`, fieldErrors: {} };
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./registeredAssessmentClient.d.mts').AssessmentStatusOutcome}
 */
export function classifyAssessmentStatusOutcome(outcome) {
  if (outcome.kind === 'success' && isAssessmentStatusResponse(outcome.data)) {
    const map = new Map();
    for (const s of /** @type {any} */ (outcome.data).statuses) map.set(s.systemId, { count: s.count, latest: s.latest });
    return { ok: true, statuses: map };
  }
  return { ok: false, message: 'Assessment status is unavailable.' };
}

/**
 * Client-side pre-check (the server is authoritative). @param {{ legalApplicability: string, controlStatus: string, basis: string }} draft
 * @returns {Record<string, string>}
 */
export function validateAssessmentDraft(draft) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!LEGAL.includes(draft.legalApplicability)) errors.legalApplicability = 'Select the declared legal applicability.';
  if (!CONTROL.includes(draft.controlStatus)) errors.controlStatus = 'Select the declared critical control status.';
  const basis = (draft.basis ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
  if (basis === '') errors.basis = 'An assessment basis is required.';
  else if (basis.length < BASIS_LIMITS.min) errors.basis = `Assessment basis must be at least ${BASIS_LIMITS.min} characters.`;
  else if (basis.length > BASIS_LIMITS.max) errors.basis = `Assessment basis must be at most ${BASIS_LIMITS.max} characters.`;
  return errors;
}

/** @param {{ legalApplicability: string, controlStatus: string, basis: string }} draft @param {number} expectedRevision @param {string} submissionKey */
export const toAssessmentRequest = (draft, expectedRevision, submissionKey) => ({ legalApplicability: draft.legalApplicability, controlStatus: draft.controlStatus, basis: draft.basis, expectedRevision, submissionKey });
