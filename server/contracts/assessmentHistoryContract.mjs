/**
 * QUICKWIN-07 — Persistent Local Governance History: structured risk-assessment event contract.
 *
 * One record is written for each successfully completed POST /api/risk/evaluate. The record holds
 * the minimum needed to reconstruct "which registered AI system was assessed, with what
 * deterministic decision, under which policy version, and when the server recorded it". It never
 * holds request bodies, prompts, credentials, tokens or browser-supplied roles.
 *
 * Provenance only: persisting a record does not make it independently verified, immutable,
 * tamper-proof or an audit-certified record.
 */

export const ASSESSMENT_EVENT_TYPE = 'risk.assessment.completed';
export const ASSESSMENT_EVENT_SCHEMA_VERSION = 1;
export const ASSESSMENT_EVENT_SOURCE = 'synthetic-demonstration';
export const ASSESSMENT_DECISIONS = Object.freeze(['BLOCKED', 'REVIEW_REQUIRED', 'ELIGIBLE_FOR_APPROVAL']);
/** No verified identity exists in this build, so no actor is ever asserted. */
export const ACTOR_VERIFICATION_UNVERIFIED = 'unverified';

export const HISTORY_LIMIT_DEFAULT = 20;
export const HISTORY_LIMIT_MAX = 50;

const EVENT_ID_PATTERN = /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SYSTEM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const POLICY_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,32}$/;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const RECORD_KEYS = ['schemaVersion', 'eventId', 'sequence', 'eventType', 'aiSystemId', 'decision', 'policyVersion', 'recordedAt', 'source', 'actorSubject', 'actorVerification'];

export const PROVENANCE = Object.freeze({
  label: 'Persistent Local Governance History',
  storage: 'local-sqlite-database',
  source: ASSESSMENT_EVENT_SOURCE,
  durability: 'Persisted to a local SQLite database file on the API host and retained across API restarts.',
  limitations: 'Synthetic demonstration records. Not tamper-proof, immutable, independently verified or an audit certification. No authenticated actor is recorded.',
});

export const HISTORY_ERROR_CATALOG = Object.freeze({
  INVALID_QUERY: Object.freeze({ code: 'HISTORY_INVALID_QUERY', status: 400, message: 'Invalid history query. Allowed parameters: systemId, limit (1-50), before (positive integer).' }),
  UNKNOWN_SYSTEM: Object.freeze({ code: 'HISTORY_UNKNOWN_SYSTEM', status: 404, message: 'AI system not found in the registry.' }),
  LOCAL_ONLY: Object.freeze({ code: 'HISTORY_LOCAL_ONLY', status: 403, message: 'Assessment history is restricted to local loopback clients in this demonstration build.' }),
  UNAVAILABLE: Object.freeze({ code: 'HISTORY_UNAVAILABLE', status: 503, message: 'Assessment history storage is unavailable.' }),
  WRITE_FAILED: Object.freeze({ code: 'HISTORY_WRITE_FAILED', status: 503, message: 'The assessment could not be durably recorded. No risk decision was recorded.' }),
});

/**
 * True when `value` is a structurally valid persisted assessment record (exact key set).
 * @param {unknown} value
 * @returns {value is import('./apiContracts.d.ts').AssessmentEventRecord}
 */
export function isAssessmentEventRecord(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(v);
  if (keys.length !== RECORD_KEYS.length || !RECORD_KEYS.every((k) => keys.includes(k))) return false;
  return v.schemaVersion === ASSESSMENT_EVENT_SCHEMA_VERSION
    && typeof v.eventId === 'string' && EVENT_ID_PATTERN.test(v.eventId)
    && Number.isSafeInteger(v.sequence) && /** @type {number} */ (v.sequence) > 0
    && v.eventType === ASSESSMENT_EVENT_TYPE
    && typeof v.aiSystemId === 'string' && SYSTEM_ID_PATTERN.test(v.aiSystemId)
    && typeof v.decision === 'string' && ASSESSMENT_DECISIONS.includes(v.decision)
    && typeof v.policyVersion === 'string' && POLICY_VERSION_PATTERN.test(v.policyVersion)
    && typeof v.recordedAt === 'string' && ISO_UTC_PATTERN.test(v.recordedAt) && !Number.isNaN(Date.parse(v.recordedAt))
    && v.source === ASSESSMENT_EVENT_SOURCE
    && v.actorSubject === null
    && v.actorVerification === ACTOR_VERIFICATION_UNVERIFIED;
}

/**
 * Build a record (without `sequence`, which the store assigns) from a completed assessment.
 * `eventId` and `recordedAt` are generated server-side by the injected functions.
 * @param {{ aiSystemId: string, decision: string, policyVersion: string }} input
 * @param {{ generateUuid: () => string, now: () => Date }} deps
 */
export function buildAssessmentEvent({ aiSystemId, decision, policyVersion }, { generateUuid, now }) {
  return {
    schemaVersion: ASSESSMENT_EVENT_SCHEMA_VERSION,
    eventId: `gae_${generateUuid()}`,
    eventType: ASSESSMENT_EVENT_TYPE,
    aiSystemId,
    decision,
    policyVersion,
    recordedAt: now().toISOString(),
    source: ASSESSMENT_EVENT_SOURCE,
    actorSubject: null,
    actorVerification: ACTOR_VERIFICATION_UNVERIFIED,
  };
}

/**
 * Validate GET /api/governance/assessment-history query parameters. Unknown or repeated
 * parameters are rejected rather than ignored.
 * @param {URLSearchParams} params
 * @param {(systemId: string) => boolean} systemExists
 * @returns {{ ok: true, systemId: string | null, limit: number, before: number | null } | { ok: false, error: { code: string, status: number, message: string } }}
 */
export function validateHistoryQuery(params, systemExists) {
  const invalid = { ok: /** @type {const} */ (false), error: HISTORY_ERROR_CATALOG.INVALID_QUERY };
  const allowed = new Set(['systemId', 'limit', 'before']);
  const seen = new Set();
  for (const key of params.keys()) {
    if (!allowed.has(key) || seen.has(key)) return invalid;
    seen.add(key);
  }
  let systemId = null;
  if (params.has('systemId')) {
    const raw = /** @type {string} */ (params.get('systemId'));
    if (!SYSTEM_ID_PATTERN.test(raw)) return invalid;
    if (!systemExists(raw)) return { ok: false, error: HISTORY_ERROR_CATALOG.UNKNOWN_SYSTEM };
    systemId = raw;
  }
  let limit = HISTORY_LIMIT_DEFAULT;
  if (params.has('limit')) {
    const raw = /** @type {string} */ (params.get('limit'));
    if (!/^\d{1,3}$/.test(raw)) return invalid;
    limit = Number(raw);
    if (limit < 1 || limit > HISTORY_LIMIT_MAX) return invalid;
  }
  let before = null;
  if (params.has('before')) {
    const raw = /** @type {string} */ (params.get('before'));
    if (!/^[1-9]\d{0,14}$/.test(raw)) return invalid;
    before = Number(raw);
  }
  return { ok: true, systemId, limit, before };
}
