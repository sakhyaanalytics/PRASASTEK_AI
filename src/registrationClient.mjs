/**
 * QUICKWIN-10 — browser helpers for AI System Registration (POST/GET /api/registry/systems).
 *
 * The browser accepts registrations only in the exact server record shape; a malformed or
 * unexpected response is rejected as a whole and no record is ever constructed client-side.
 * Client-side validation mirrors the server rules only to give early, helpful messages — the
 * server remains authoritative. A registered system carries no risk tier, approval or evidence:
 * the UI must show it as Not Assessed / Not Reviewed.
 */

export const REGISTRY_PATH = '/registry/systems';
export const REGISTERED_SOURCE_LABEL = 'Locally registered';
export const FIXTURE_SOURCE_LABEL = 'Synthetic fixture';
export const NOT_ASSESSED = 'Not Assessed';
export const NOT_REVIEWED = 'Not Reviewed';

export const SYSTEM_TYPE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'ML', label: 'ML' }),
  Object.freeze({ value: 'GENERATIVE_AI_LLM', label: 'Generative AI / LLM' }),
  Object.freeze({ value: 'RAG', label: 'RAG' }),
  Object.freeze({ value: 'AGENTIC_AI', label: 'Agentic AI' }),
  Object.freeze({ value: 'OTHER', label: 'Other' }),
]);
export const LIFECYCLE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'PLANNING', label: 'Planning' }),
  Object.freeze({ value: 'DEVELOPMENT', label: 'Development' }),
  Object.freeze({ value: 'TESTING', label: 'Testing' }),
  Object.freeze({ value: 'PRODUCTION', label: 'Production' }),
  Object.freeze({ value: 'RETIRED', label: 'Retired' }),
]);
export const FIELD_LIMITS = Object.freeze({
  name: Object.freeze({ min: 3, max: 100 }),
  purpose: Object.freeze({ min: 10, max: 500 }),
  owner: Object.freeze({ min: 2, max: 100 }),
  domain: Object.freeze({ min: 2, max: 80 }),
  description: Object.freeze({ min: 0, max: 1000 }),
});

const TYPES = SYSTEM_TYPE_OPTIONS.map((o) => o.value);
const STAGES = LIFECYCLE_OPTIONS.map((o) => o.value);
const ID = /^AIS-[0-9A-F]{12}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const KEYS = ['schemaVersion', 'id', 'name', 'purpose', 'owner', 'systemType', 'domain', 'lifecycleStage', 'description', 'registeredAt', 'source', 'registeredBy', 'actorVerification'];
const LABELS = { name: 'AI system name', purpose: 'Business purpose', owner: 'Business owner / responsible team', domain: 'Business domain', description: 'Description' };

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const within = (v, f) => str(v) && v.length >= Math.max(1, FIELD_LIMITS[f].min) && v.length <= FIELD_LIMITS[f].max;

/** @param {string} value */
export const systemTypeLabel = (value) => SYSTEM_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? value;
/** @param {string} value */
export const lifecycleLabel = (value) => LIFECYCLE_OPTIONS.find((o) => o.value === value)?.label ?? value;

/** Exact-shape check of one registration record. @param {unknown} v */
export function isRegisteredSystem(v) {
  if (!isObj(v)) return false;
  const keys = Object.keys(v);
  return keys.length === KEYS.length && KEYS.every((k) => keys.includes(k))
    && v.schemaVersion === 1
    && str(v.id) && ID.test(v.id)
    && within(v.name, 'name') && within(v.purpose, 'purpose') && within(v.owner, 'owner') && within(v.domain, 'domain')
    && (v.description === null || within(v.description, 'description'))
    && TYPES.includes(v.systemType) && STAGES.includes(v.lifecycleStage)
    && str(v.registeredAt) && ISO_UTC.test(v.registeredAt) && !Number.isNaN(Date.parse(v.registeredAt))
    && v.source === 'local-registration'
    && v.registeredBy === null
    && v.actorVerification === 'unverified';
}

/** @param {unknown} v */
export function isRegistryListResponse(v) {
  if (!isObj(v) || !Array.isArray(v.records) || !v.records.every(isRegisteredSystem)) return false;
  if (v.total !== v.records.length || !isObj(v.provenance) || !str(v.provenance.label) || !str(v.provenance.limitations)) return false;
  if (!isObj(v.integrity) || !Number.isSafeInteger(v.integrity.unreadableRecords)) return false;
  return new Set(v.records.map((r) => r.id)).size === v.records.length;
}

/** @param {unknown} data */
const serverMessage = (data) => (isObj(data) && str(data.error) && data.error.length <= 300 ? data.error : null);
/** @param {unknown} data */
function serverFieldErrors(data) {
  if (!isObj(data) || !isObj(data.fieldErrors)) return {};
  const out = {};
  for (const [k, msg] of Object.entries(data.fieldErrors)) if (str(msg) && msg.length <= 300) out[k] = msg;
  return out;
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./registrationClient.d.mts').RegistryListOutcome}
 */
export function classifyRegistryListOutcome(outcome) {
  if (outcome.kind === 'success') {
    if (isRegistryListResponse(outcome.data)) return { ok: true, result: /** @type {any} */ (outcome.data) };
    return { ok: false, reason: 'invalid', message: 'The registry API returned locally registered systems in an unexpected shape, so they were not displayed.' };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'Locally registered systems could not be loaded: the governance API could not be reached.' };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'Locally registered systems could not be loaded: the response could not be read.' };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: serverMessage(outcome.data) ?? 'Access to the local registry was refused.' };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: 'Locally registered systems could not be loaded: registration storage is unavailable.' };
  return { ok: false, reason: 'rejected', message: `Locally registered systems could not be loaded (HTTP ${outcome.status}).` };
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./registrationClient.d.mts').RegisterOutcome}
 */
export function classifyRegisterOutcome(outcome) {
  if (outcome.kind === 'success') {
    const d = outcome.data;
    if (isObj(d) && isRegisteredSystem(d.record) && typeof d.replayed === 'boolean') return { ok: true, record: /** @type {any} */ (d.record), replayed: d.replayed };
    return { ok: false, reason: 'invalid', message: 'The registry API confirmed the request but returned an unexpected record. Refresh the registry before trying again.', fieldErrors: {} };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'The governance API could not be reached. Nothing was confirmed as saved; you can try again.', fieldErrors: {} };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'The registry API response could not be read. Refresh the registry before trying again.', fieldErrors: {} };
  const message = serverMessage(outcome.data);
  if (outcome.status === 400) return { ok: false, reason: 'invalid-input', message: message ?? 'Some fields are invalid.', fieldErrors: serverFieldErrors(outcome.data) };
  if (outcome.status === 409) return { ok: false, reason: 'conflict', message: message ?? 'The registration conflicts with an existing record.', fieldErrors: serverFieldErrors(outcome.data) };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: message ?? 'Registration was refused.', fieldErrors: {} };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: message ?? 'Registration storage is unavailable. Nothing was saved.', fieldErrors: {} };
  return { ok: false, reason: 'rejected', message: `The registry API rejected the request (HTTP ${outcome.status}). Nothing was confirmed as saved.`, fieldErrors: {} };
}

/** @param {string} v @param {boolean} multiline */
const norm = (v, multiline) => (multiline ? v.replace(/\r\n?/g, '\n').trim() : v.replace(/\s+/g, ' ').trim());

/**
 * Client-side pre-check (server is authoritative). Returns per-field messages; empty when valid.
 * @param {import('./registrationClient.d.mts').RegistrationDraft} draft
 * @returns {Record<string, string>}
 */
export function validateRegistrationDraft(draft) {
  /** @type {Record<string, string>} */
  const errors = {};
  for (const field of /** @type {const} */ (['name', 'purpose', 'owner', 'domain', 'description'])) {
    const value = norm(draft[field] ?? '', field === 'purpose' || field === 'description');
    const { min, max } = FIELD_LIMITS[field];
    if (value === '') { if (field !== 'description') errors[field] = `${LABELS[field]} is required.`; continue; }
    if (value.length < min) errors[field] = `${LABELS[field]} must be at least ${min} characters.`;
    else if (value.length > max) errors[field] = `${LABELS[field]} must be at most ${max} characters.`;
  }
  if (!draft.systemType) errors.systemType = 'AI system type is required.';
  else if (!TYPES.includes(draft.systemType)) errors.systemType = 'Select a listed AI system type.';
  if (!draft.lifecycleStage) errors.lifecycleStage = 'Lifecycle stage is required.';
  else if (!STAGES.includes(draft.lifecycleStage)) errors.lifecycleStage = 'Select a listed lifecycle stage.';
  return errors;
}

/**
 * Request body for one save action. `submissionKey` lets the server treat a repeated delivery of
 * the same action as one registration; it is not a system identifier.
 * @param {import('./registrationClient.d.mts').RegistrationDraft} draft @param {string} submissionKey
 */
export function toRegistrationRequest(draft, submissionKey) {
  const description = norm(draft.description ?? '', true);
  return {
    name: draft.name, purpose: draft.purpose, owner: draft.owner, systemType: draft.systemType,
    domain: draft.domain, lifecycleStage: draft.lifecycleStage, ...(description ? { description: draft.description } : {}),
    submissionKey,
  };
}

/**
 * Registry search/filter over registered systems (same fields a user sees in the table).
 * @param {import('./registrationClient.d.mts').RegisteredSystem} r @param {string} search
 */
export function matchesRegisteredSearch(r, search) {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return [r.name, r.owner, r.id, r.domain, systemTypeLabel(r.systemType), lifecycleLabel(r.lifecycleStage)].join(' ').toLowerCase().includes(q);
}
