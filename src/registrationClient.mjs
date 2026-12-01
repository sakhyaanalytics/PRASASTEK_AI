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

/* ------------------------------------------------------------------------------------------------
 * QUICKWIN-11 — ownership / lifecycle changes and change history of a locally registered system.
 * Mirrors the server rules for early messages only; the server is authoritative (including the
 * transition check against the stored stage and the optimistic revision check).
 * ---------------------------------------------------------------------------------------------- */

export const CHANGE_REASON_LIMITS = Object.freeze({ min: 5, max: 300 });
/** Same explicit local-demonstration policy as the server. Retired is terminal. */
export const LIFECYCLE_TRANSITIONS = Object.freeze({
  PLANNING: Object.freeze(['DEVELOPMENT', 'RETIRED']),
  DEVELOPMENT: Object.freeze(['PLANNING', 'TESTING', 'RETIRED']),
  TESTING: Object.freeze(['DEVELOPMENT', 'PRODUCTION', 'RETIRED']),
  PRODUCTION: Object.freeze(['TESTING', 'RETIRED']),
  RETIRED: Object.freeze([]),
});
export const CHANGE_TYPE_LABELS = Object.freeze({ OWNERSHIP: 'Ownership', LIFECYCLE: 'Lifecycle stage' });

const CHANGE_ID = /^CHG-[0-9A-F]{16}$/;
const CHANGE_KEYS = ['changeId', 'systemId', 'changeType', 'previousValue', 'newValue', 'reason', 'changedAt', 'resultingRevision', 'changedBy', 'actorVerification'];
const isRevision = (v) => Number.isSafeInteger(v) && v >= 1;

/** @param {string} stage @returns {string[]} */
export const allowedNextStages = (stage) => (Object.hasOwn(LIFECYCLE_TRANSITIONS, stage) ? [...LIFECYCLE_TRANSITIONS[stage]] : []);

/** @param {string} systemId @param {'ownership' | 'lifecycle' | 'history'} op */
export const registrySystemPath = (systemId, op) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/${op}`;

/** Human-readable value of a change entry (lifecycle values use the stage label). @param {{ changeType: string }} c @param {string} value */
export const changeValueLabel = (c, value) => (c.changeType === 'LIFECYCLE' ? lifecycleLabel(value) : value);

/** Exact-shape check of one change-history record. @param {unknown} v */
export function isChangeRecord(v) {
  if (!isObj(v)) return false;
  const keys = Object.keys(v);
  if (keys.length !== CHANGE_KEYS.length || !CHANGE_KEYS.every((k) => keys.includes(k))) return false;
  const values = v.changeType === 'OWNERSHIP'
    ? within(v.previousValue, 'owner') && within(v.newValue, 'owner') && v.previousValue !== v.newValue
    : v.changeType === 'LIFECYCLE' && str(v.previousValue) && allowedNextStages(v.previousValue).includes(v.newValue);
  return str(v.changeId) && CHANGE_ID.test(v.changeId) && str(v.systemId) && ID.test(v.systemId) && values
    && str(v.reason) && v.reason.length >= CHANGE_REASON_LIMITS.min && v.reason.length <= CHANGE_REASON_LIMITS.max
    && str(v.changedAt) && ISO_UTC.test(v.changedAt) && !Number.isNaN(Date.parse(v.changedAt))
    && isRevision(v.resultingRevision) && v.resultingRevision >= 2
    && v.changedBy === null && v.actorVerification === 'unverified';
}

/** @param {unknown} v @param {string} systemId */
export function isChangeHistoryResponse(v, systemId) {
  if (!isObj(v) || v.systemId !== systemId || !isRevision(v.revision) || !Array.isArray(v.records)) return false;
  if (!isRegisteredSystem(v.record) || v.record.id !== systemId) return false;
  if (!v.records.every((c) => isChangeRecord(c) && c.systemId === systemId)) return false;
  if (new Set(v.records.map((c) => c.changeId)).size !== v.records.length) return false;
  // Newest first: strictly decreasing resulting revisions, none beyond the current revision.
  if (!v.records.every((c, i) => c.resultingRevision <= v.revision && (i === 0 || c.resultingRevision < v.records[i - 1].resultingRevision))) return false;
  if (!isObj(v.page) || !Number.isSafeInteger(v.page.total) || v.page.returned !== v.records.length || v.page.total < v.records.length) return false;
  return isObj(v.provenance) && str(v.provenance.label) && str(v.provenance.limitations);
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome @param {string} systemId
 * @returns {import('./registrationClient.d.mts').ChangeHistoryOutcome}
 */
export function classifyChangeHistoryOutcome(outcome, systemId) {
  if (outcome.kind === 'success') {
    if (isChangeHistoryResponse(outcome.data, systemId)) return { ok: true, result: /** @type {any} */ (outcome.data) };
    return { ok: false, reason: 'invalid', message: 'The change history was returned in an unexpected shape, so it was not displayed.' };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'Change history could not be loaded: the governance API could not be reached.' };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'Change history could not be loaded: the response could not be read.' };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: 'Change history could not be loaded: this system was not found in the local registry.' };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: 'Change history could not be loaded: registry storage is unavailable.' };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: serverMessage(outcome.data) ?? 'Access to the change history was refused.' };
  return { ok: false, reason: 'rejected', message: `Change history could not be loaded (HTTP ${outcome.status}).` };
}

/**
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome @param {string} systemId @param {'OWNERSHIP' | 'LIFECYCLE'} changeType
 * @returns {import('./registrationClient.d.mts').ChangeOutcome}
 */
export function classifyChangeOutcome(outcome, systemId, changeType) {
  if (outcome.kind === 'success') {
    const d = outcome.data;
    if (isObj(d) && isRegisteredSystem(d.record) && d.record.id === systemId && isChangeRecord(d.change) && d.change.systemId === systemId
      && d.change.changeType === changeType && isRevision(d.revision) && typeof d.replayed === 'boolean') {
      return { ok: true, record: /** @type {any} */ (d.record), change: /** @type {any} */ (d.change), revision: d.revision, replayed: d.replayed };
    }
    return { ok: false, reason: 'invalid', message: 'The registry API confirmed the request but returned an unexpected result. Reload the system before trying again.', fieldErrors: {} };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'The governance API could not be reached. Nothing was confirmed as saved; you can try again.', fieldErrors: {} };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'The registry API response could not be read. Reload the system before trying again.', fieldErrors: {} };
  const message = serverMessage(outcome.data);
  const code = isObj(outcome.data) && str(outcome.data.code) ? outcome.data.code : '';
  if (outcome.status === 409 && code === 'REGISTRY_CHANGE_STALE_REVISION') return { ok: false, reason: 'stale', message: message ?? 'This AI system was changed after you opened it.', fieldErrors: {} };
  if (outcome.status === 400) return { ok: false, reason: 'invalid-input', message: message ?? 'Some fields are invalid.', fieldErrors: serverFieldErrors(outcome.data) };
  if (outcome.status === 409) return { ok: false, reason: 'conflict', message: message ?? 'The change conflicts with the current record.', fieldErrors: {} };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: message ?? 'The change was refused.', fieldErrors: {} };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: message ?? 'This AI system was not found in the local registry.', fieldErrors: {} };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: message ?? 'Registry storage is unavailable. Nothing was changed.', fieldErrors: {} };
  return { ok: false, reason: 'rejected', message: `The registry API rejected the change (HTTP ${outcome.status}). Nothing was confirmed as saved.`, fieldErrors: {} };
}

/** @param {string} reason @param {Record<string, string>} errors */
function checkReason(reason, errors) {
  const r = norm(reason ?? '', true);
  if (r === '') errors.reason = 'A change reason is required.';
  else if (r.length < CHANGE_REASON_LIMITS.min) errors.reason = `Change reason must be at least ${CHANGE_REASON_LIMITS.min} characters.`;
  else if (r.length > CHANGE_REASON_LIMITS.max) errors.reason = `Change reason must be at most ${CHANGE_REASON_LIMITS.max} characters.`;
}

/**
 * Client-side pre-check for an ownership change (server is authoritative).
 * @param {{ owner: string, reason: string }} draft @param {string} currentOwner @returns {Record<string, string>}
 */
export function validateOwnershipDraft(draft, currentOwner) {
  /** @type {Record<string, string>} */
  const errors = {};
  const owner = norm(draft.owner ?? '', false);
  const { min, max } = FIELD_LIMITS.owner;
  if (owner === '') errors.owner = 'Enter the new business owner or responsible team.';
  else if (owner.length < min) errors.owner = `${LABELS.owner} must be at least ${min} characters.`;
  else if (owner.length > max) errors.owner = `${LABELS.owner} must be at most ${max} characters.`;
  else if (owner === currentOwner) errors.owner = 'Enter a different owner or team than the current one.';
  checkReason(draft.reason, errors);
  return errors;
}

/**
 * Client-side pre-check for a lifecycle change (server is authoritative).
 * @param {{ lifecycleStage: string, reason: string }} draft @param {string} currentStage @returns {Record<string, string>}
 */
export function validateLifecycleDraft(draft, currentStage) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!draft.lifecycleStage) errors.lifecycleStage = 'Select a new lifecycle stage.';
  else if (!allowedNextStages(currentStage).includes(draft.lifecycleStage)) errors.lifecycleStage = `A change from ${lifecycleLabel(currentStage)} to ${lifecycleLabel(draft.lifecycleStage)} is not permitted.`;
  checkReason(draft.reason, errors);
  return errors;
}

/** @param {{ owner: string, reason: string }} draft @param {number} expectedRevision @param {string} submissionKey */
export const toOwnershipRequest = (draft, expectedRevision, submissionKey) => ({ owner: draft.owner, reason: draft.reason, expectedRevision, submissionKey });
/** @param {{ lifecycleStage: string, reason: string }} draft @param {number} expectedRevision @param {string} submissionKey */
export const toLifecycleRequest = (draft, expectedRevision, submissionKey) => ({ lifecycleStage: draft.lifecycleStage, reason: draft.reason, expectedRevision, submissionKey });
