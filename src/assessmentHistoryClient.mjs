/**
 * QUICKWIN-07 — browser helpers for the Persistent Local Governance History
 * (GET /api/governance/assessment-history).
 *
 * The browser accepts history only in the exact server record shape. A malformed, partial or
 * unexpected response is rejected as a whole — never partially shown — and no record is ever
 * constructed client-side. Persisted records are recorded decisions from the local demo API; they
 * are not verified, immutable or audit-certified, and they carry no authenticated actor.
 */

export const HISTORY_PATH = '/governance/assessment-history';
export const HISTORY_DISPLAY_LIMIT = 10;
export const PERSISTED_SOURCE_LABEL = 'Persistent Local Governance History · synthetic';
export const IN_MEMORY_SOURCE_LABEL = 'In-memory demo ledger · cleared on API restart';

const EVENT_ID = /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SYSTEM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const POLICY = /^[A-Za-z0-9._-]{1,32}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DECISIONS = ['BLOCKED', 'REVIEW_REQUIRED', 'ELIGIBLE_FOR_APPROVAL'];
const KEYS = ['schemaVersion', 'eventId', 'sequence', 'eventType', 'aiSystemId', 'decision', 'policyVersion', 'recordedAt', 'source', 'actorSubject', 'actorVerification'];

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';

/** @param {unknown} value */
export function isAssessmentEventId(value) {
  return str(value) && EVENT_ID.test(value);
}

/** Exact-shape check of one persisted record. @param {unknown} v */
export function isHistoryRecord(v) {
  if (!isObj(v)) return false;
  const keys = Object.keys(v);
  return keys.length === KEYS.length && KEYS.every((k) => keys.includes(k))
    && v.schemaVersion === 1
    && isAssessmentEventId(v.eventId)
    && Number.isSafeInteger(v.sequence) && v.sequence > 0
    && v.eventType === 'risk.assessment.completed'
    && str(v.aiSystemId) && SYSTEM_ID.test(v.aiSystemId)
    && DECISIONS.includes(v.decision)
    && str(v.policyVersion) && POLICY.test(v.policyVersion)
    && str(v.recordedAt) && ISO_UTC.test(v.recordedAt) && !Number.isNaN(Date.parse(v.recordedAt))
    && v.source === 'synthetic-demonstration'
    && v.actorSubject === null
    && v.actorVerification === 'unverified';
}

/** @param {unknown} v */
export function isHistoryResponse(v) {
  if (!isObj(v) || !Array.isArray(v.records) || !v.records.every(isHistoryRecord)) return false;
  const p = v.page, prov = v.provenance;
  if (!isObj(p) || !Number.isSafeInteger(p.limit) || !Number.isSafeInteger(p.returned) || !Number.isSafeInteger(p.total)) return false;
  if (p.returned !== v.records.length || !(p.nextBefore === null || Number.isSafeInteger(p.nextBefore))) return false;
  if (!isObj(prov) || !str(prov.label) || !str(prov.storage) || !str(prov.source) || !str(prov.durability) || !str(prov.limitations)) return false;
  if (!isObj(v.integrity) || !Number.isSafeInteger(v.integrity.unreadableRecords)) return false;
  // Newest-first and unique, as the server contract promises.
  for (let i = 1; i < v.records.length; i++) if (v.records[i].sequence >= v.records[i - 1].sequence) return false;
  return true;
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./assessmentHistoryClient.d.mts').HistoryOutcome}
 */
export function classifyHistoryOutcome(outcome) {
  if (outcome.kind === 'success') {
    return isHistoryResponse(outcome.data)
      ? { ok: true, result: outcome.data }
      : { ok: false, reason: 'invalid', message: 'The history service returned records in an unexpected shape, so none are shown.' };
  }
  if (outcome.kind === 'http') {
    if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: 'Persistent history is only available to local loopback clients in this demonstration build.' };
    if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: 'Persistent history storage is unavailable on the demo API.' };
    if (outcome.status === 404) return { ok: false, reason: 'unavailable', message: 'This demo API does not provide persistent history.' };
    return { ok: false, reason: 'rejected', message: `The history request was rejected (HTTP ${outcome.status}).` };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'Could not reach the demo API to read persistent history.' };
  return { ok: false, reason: 'invalid', message: 'The history response could not be read.' };
}

/**
 * Ledger entries that duplicate a persisted record that is being displayed are removed, so one
 * assessment is never listed twice. Ledger entries are linked only by the server-written
 * `assessmentEventId`; descriptions are never parsed for this.
 * @template {{ assessmentEventId?: unknown }} T
 * @param {T[]} ledger
 * @param {{ eventId: string }[]} persisted
 * @returns {T[]}
 */
export function withoutPersistedDuplicates(ledger, persisted) {
  const shown = new Set(persisted.map((r) => r.eventId));
  return ledger.filter((a) => !(isAssessmentEventId(a.assessmentEventId) && shown.has(a.assessmentEventId)));
}

/** Human-readable decision text (the recorded value itself is shown alongside). @param {string} d */
export function decisionLabel(d) {
  return d === 'BLOCKED' ? 'Blocked' : d === 'REVIEW_REQUIRED' ? 'Review required' : d === 'ELIGIBLE_FOR_APPROVAL' ? 'Eligible for approval' : d;
}
