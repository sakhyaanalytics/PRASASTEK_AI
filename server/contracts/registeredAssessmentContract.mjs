/**
 * QUICKWIN-12 — risk assessment of locally registered AI systems: request/record contract.
 *
 * The existing deterministic evaluator (server/domain/riskEvaluation.mjs, unchanged) needs exactly
 * three facts: legal applicability, critical-control status and deployment authorization status.
 * QUICKWIN-10 registration metadata (name, purpose, type, owner, domain, stage) establishes none of
 * them, so nothing is inferred from it:
 *   - legalApplicability and controlStatus are DECLARED by the person running the assessment, with a
 *     written basis. They are recorded as assessor-declared and unverified — never as verified
 *     evidence.
 *   - authorizationStatus is never accepted from the caller. No governance-authorization record
 *     exists for a locally registered system, so the server always supplies UNKNOWN. Under the
 *     unchanged gate rules an assessment of a registered system can therefore only ever resolve to
 *     BLOCKED or REVIEW_REQUIRED — never to ELIGIBLE_FOR_APPROVAL.
 * The decision is a deterministic demonstration decision. It is not a formal model risk rating
 * (no High/Medium/Low tier is assigned), a governance approval, an evidence verification or a
 * compliance determination.
 */
import { FORBIDDEN_CHARS, normalizeText, REGISTERED_ID_PATTERN, isRevision } from './systemRegistrationContract.mjs';
import { ASSESSMENT_DECISIONS } from './assessmentHistoryContract.mjs';

export const DECLARED_LEGAL_VALUES = Object.freeze(['PERMITTED', 'PROHIBITED', 'UNKNOWN']);
export const DECLARED_CONTROL_VALUES = Object.freeze(['PASSED', 'DEFICIENT', 'UNKNOWN']);
/** The only authorization fact the server supplies for a registered system. */
export const SERVER_AUTHORIZATION_STATUS = 'UNKNOWN';
export const LEGAL_GATES = Object.freeze(['REQUIRES_LEGAL_REVIEW', 'CLEARED_FOR_DEMO']);
export const CONTROL_GATES = Object.freeze(['BLOCKED', 'OPEN_FINDINGS', 'UNKNOWN_FINDINGS', 'PASSED']);
export const AUTHORIZATION_GATES = Object.freeze(['APPROVED_DEMO', 'NOT_AUTHORIZED']);
/** Decisions reachable for a registered system (authorization is always UNKNOWN). */
export const REGISTERED_REACHABLE_DECISIONS = Object.freeze(['BLOCKED', 'REVIEW_REQUIRED']);

export const FACT_PROVENANCE = Object.freeze({
  legalApplicability: 'ASSESSOR_DECLARED_UNVERIFIED',
  controlStatus: 'ASSESSOR_DECLARED_UNVERIFIED',
  authorizationStatus: 'SERVER_NO_AUTHORIZATION_RECORD',
});

export const BASIS_LIMITS = Object.freeze({ min: 10, max: 500 });
export const ASSESSMENT_LIMIT_DEFAULT = 10;
export const ASSESSMENT_LIMIT_MAX = 50;
/** Upper bound on recorded assessments per registered system (keeps the demo store bounded). */
export const ASSESSMENT_CAPACITY_PER_SYSTEM = 200;

const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EVENT_ID_PATTERN = /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const INPUT_KEYS = ['legalApplicability', 'controlStatus', 'basis', 'expectedRevision', 'submissionKey'];
/** Keys a caller might use to assert facts the server alone decides. Named in the field error. */
const SERVER_DECIDED_KEYS = ['authorizationStatus', 'authorization', 'decision', 'riskTier', 'risk', 'approved', 'approval', 'status', 'evidence', 'policyVersion', 'eventId', 'recordedAt', 'actor', 'role', 'systemId', 'aiSystemId'];
const RECORD_KEYS = ['eventId', 'sequence', 'aiSystemId', 'decision', 'policyVersion', 'recordedAt', 'source', 'actorVerification', 'legalGate', 'controlGate', 'authorizationGate', 'facts', 'factProvenance', 'basis', 'assessedSystem'];
const FACT_KEYS = ['legalApplicability', 'controlStatus', 'authorizationStatus'];
const SNAPSHOT_KEYS = ['name', 'systemType', 'owner', 'domain', 'lifecycleStage', 'revision'];

export const REGISTERED_ASSESSMENT_PROVENANCE = Object.freeze({
  label: 'Registered AI System Risk Assessments',
  storage: 'local-sqlite-database',
  source: 'synthetic-demonstration',
  durability: 'Each completed assessment is written to the Persistent Local Governance History SQLite database (one structured assessment event plus its declared inputs, in one transaction) and retained across API restarts.',
  limitations: 'Legal applicability and control status are declared by the assessor and are not verified evidence. No governance authorization record exists for registered systems, so authorization is UNKNOWN and the decision cannot be Eligible for approval. The decision is not a formal risk tier, approval or compliance determination. Not tamper-proof or audit-certified. No authenticated actor is recorded.',
});

export const REGISTERED_ASSESSMENT_ERROR_CATALOG = Object.freeze({
  INVALID_SYSTEM_ID: Object.freeze({ code: 'REGISTERED_ASSESSMENT_INVALID_SYSTEM_ID', status: 400, message: 'The AI system identifier is not a valid locally registered system identifier.' }),
  INVALID_INPUT: Object.freeze({ code: 'REGISTERED_ASSESSMENT_INVALID_INPUT', status: 400, message: 'The assessment has invalid or missing fields.' }),
  FIXTURE_NOT_APPLICABLE: Object.freeze({ code: 'REGISTERED_ASSESSMENT_FIXTURE_SYSTEM', status: 403, message: 'Synthetic fixture systems are assessed in Risk & Controls, not through the registry.' }),
  NOT_FOUND: Object.freeze({ code: 'REGISTERED_ASSESSMENT_NOT_FOUND', status: 404, message: 'No locally registered AI system has this identifier.' }),
  METHOD_NOT_ALLOWED: Object.freeze({ code: 'REGISTERED_ASSESSMENT_METHOD_NOT_ALLOWED', status: 405, message: 'This method is not supported for this registry resource.' }),
  NOT_SUPPORTED: Object.freeze({ code: 'REGISTERED_ASSESSMENT_NOT_SUPPORTED', status: 409, message: 'Retired AI systems cannot be assessed. Earlier assessments remain in the history.' }),
  STALE_REVISION: Object.freeze({ code: 'REGISTERED_ASSESSMENT_STALE_REVISION', status: 409, message: 'This AI system was changed after you opened it. Review the latest details before assessing it.' }),
  SUBMISSION_CONFLICT: Object.freeze({ code: 'REGISTERED_ASSESSMENT_SUBMISSION_CONFLICT', status: 409, message: 'This submission key was already used for a different assessment.' }),
  CAPACITY: Object.freeze({ code: 'REGISTERED_ASSESSMENT_CAPACITY', status: 409, message: 'This AI system has reached the demonstration limit for recorded assessments.' }),
  UNAVAILABLE: Object.freeze({ code: 'REGISTERED_ASSESSMENT_UNAVAILABLE', status: 503, message: 'Assessment storage is unavailable. No assessment was recorded.' }),
  WRITE_FAILED: Object.freeze({ code: 'REGISTERED_ASSESSMENT_WRITE_FAILED', status: 503, message: 'The assessment could not be durably recorded. No risk decision was recorded.' }),
});

/**
 * @typedef {{ legalApplicability: string, controlStatus: string, basis: string, expectedRevision: number, submissionKey: string }} AssessmentRequest
 * @typedef {{ ok: true, value: AssessmentRequest } | { ok: false, error: { code: string, status: number, message: string }, fieldErrors: Record<string, string> }} AssessmentValidation
 */

/**
 * Validate POST /api/registry/systems/{id}/risk-assessments. Unknown keys are rejected; keys naming
 * a server-decided fact (authorization, decision, risk tier, approval, evidence, actor, ids) get an
 * explicit error.
 * @param {unknown} body @returns {AssessmentValidation}
 */
export function validateAssessmentRequest(body) {
  /** @type {Record<string, string>} */
  const errors = {};
  const fail = () => ({ ok: /** @type {const} */ (false), error: REGISTERED_ASSESSMENT_ERROR_CATALOG.INVALID_INPUT, fieldErrors: errors });
  if (typeof body !== 'object' || body === null || Array.isArray(body)) { errors.form = 'The request body must be a JSON object.'; return fail(); }
  const b = /** @type {Record<string, unknown>} */ (body);
  const unknown = Object.keys(b).filter((k) => !INPUT_KEYS.includes(k));
  const serverDecided = unknown.filter((k) => SERVER_DECIDED_KEYS.includes(k));
  if (serverDecided.length) errors.serverDecided = 'Authorization status, decision, risk tier, approval, evidence, actor and identifiers are decided by the server and cannot be supplied.';
  if (unknown.length > serverDecided.length) errors.form = 'The request contains unsupported fields.';
  const legal = b.legalApplicability;
  if (legal === undefined || legal === null || legal === '') errors.legalApplicability = 'Legal applicability is required.';
  else if (typeof legal !== 'string' || !DECLARED_LEGAL_VALUES.includes(legal)) errors.legalApplicability = 'Legal applicability must be one of: Permitted, Prohibited, Unknown.';
  const control = b.controlStatus;
  if (control === undefined || control === null || control === '') errors.controlStatus = 'Critical control status is required.';
  else if (typeof control !== 'string' || !DECLARED_CONTROL_VALUES.includes(control)) errors.controlStatus = 'Critical control status must be one of: Passed, Deficient, Unknown.';
  /** @type {string | undefined} */
  let basis;
  const raw = b.basis;
  if (raw === undefined || raw === null) errors.basis = 'An assessment basis is required.';
  else if (typeof raw !== 'string') errors.basis = 'Assessment basis must be text.';
  else if (raw.length > 4 * BASIS_LIMITS.max) errors.basis = `Assessment basis must be at most ${BASIS_LIMITS.max} characters.`;
  else if (FORBIDDEN_CHARS.test(raw)) errors.basis = 'Assessment basis contains unsupported control characters.';
  else {
    basis = normalizeText(raw, true);
    if (basis === '') errors.basis = 'An assessment basis is required.';
    else if (basis.length < BASIS_LIMITS.min) errors.basis = `Assessment basis must be at least ${BASIS_LIMITS.min} characters.`;
    else if (basis.length > BASIS_LIMITS.max) errors.basis = `Assessment basis must be at most ${BASIS_LIMITS.max} characters.`;
  }
  if (!isRevision(b.expectedRevision)) errors.expectedRevision = 'The expected revision of the system is required.';
  if (typeof b.submissionKey !== 'string' || !SUBMISSION_KEY_PATTERN.test(b.submissionKey)) errors.submissionKey = 'Submission key must be a lowercase UUID.';
  if (Object.keys(errors).length) return fail();
  return {
    ok: true,
    value: {
      legalApplicability: /** @type {string} */ (legal), controlStatus: /** @type {string} */ (control), basis: /** @type {string} */ (basis),
      expectedRevision: /** @type {number} */ (b.expectedRevision), submissionKey: /** @type {string} */ (b.submissionKey),
    },
  };
}

/**
 * Validate GET /api/registry/systems/{id}/risk-assessments: only an optional `limit` (1..50).
 * @param {URLSearchParams} params
 * @returns {{ ok: true, limit: number } | { ok: false, error: { code: string, status: number, message: string } }}
 */
export function validateAssessmentListQuery(params) {
  const invalid = { ok: /** @type {const} */ (false), error: REGISTERED_ASSESSMENT_ERROR_CATALOG.INVALID_INPUT };
  if ([...params.keys()].some((k) => k !== 'limit') || params.getAll('limit').length > 1) return invalid;
  const raw = params.get('limit');
  if (raw === null) return { ok: true, limit: ASSESSMENT_LIMIT_DEFAULT };
  if (!/^[0-9]{1,3}$/.test(raw)) return invalid;
  const limit = Number(raw);
  if (limit < 1 || limit > ASSESSMENT_LIMIT_MAX) return invalid;
  return { ok: true, limit };
}

/**
 * Exact-shape check of a returned registered-system assessment record.
 * @param {unknown} value
 */
export function isRegisteredAssessmentRecord(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = /** @type {Record<string, any>} */ (value);
  const exact = (/** @type {any} */ o, /** @type {string[]} */ keys) => typeof o === 'object' && o !== null && !Array.isArray(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
  if (!exact(v, RECORD_KEYS) || !exact(v.facts, FACT_KEYS) || !exact(v.factProvenance, FACT_KEYS) || !exact(v.assessedSystem, SNAPSHOT_KEYS)) return false;
  const s = v.assessedSystem;
  return typeof v.eventId === 'string' && EVENT_ID_PATTERN.test(v.eventId)
    && Number.isSafeInteger(v.sequence) && v.sequence > 0
    && typeof v.aiSystemId === 'string' && REGISTERED_ID_PATTERN.test(v.aiSystemId)
    && ASSESSMENT_DECISIONS.includes(v.decision) && REGISTERED_REACHABLE_DECISIONS.includes(v.decision)
    && typeof v.policyVersion === 'string' && /^[A-Za-z0-9._-]{1,32}$/.test(v.policyVersion)
    && typeof v.recordedAt === 'string' && ISO_UTC_PATTERN.test(v.recordedAt) && !Number.isNaN(Date.parse(v.recordedAt))
    && v.source === 'synthetic-demonstration' && v.actorVerification === 'unverified'
    && LEGAL_GATES.includes(v.legalGate) && CONTROL_GATES.includes(v.controlGate) && AUTHORIZATION_GATES.includes(v.authorizationGate)
    && DECLARED_LEGAL_VALUES.includes(v.facts.legalApplicability) && DECLARED_CONTROL_VALUES.includes(v.facts.controlStatus)
    && v.facts.authorizationStatus === SERVER_AUTHORIZATION_STATUS
    && FACT_KEYS.every((k) => v.factProvenance[k] === /** @type {Record<string, string>} */ (FACT_PROVENANCE)[k])
    && typeof v.basis === 'string' && v.basis.length >= BASIS_LIMITS.min && v.basis.length <= BASIS_LIMITS.max && !FORBIDDEN_CHARS.test(v.basis)
    && typeof s.name === 'string' && s.name.length > 0 && typeof s.systemType === 'string' && typeof s.owner === 'string' && s.owner.length > 0
    && typeof s.domain === 'string' && typeof s.lifecycleStage === 'string' && isRevision(s.revision);
}
