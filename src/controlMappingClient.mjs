/**
 * QUICKWIN-13 — client helpers for the governance control catalog and risk-to-control mappings.
 *
 * Framework-independent. Responses are exact-shape validated before anything is shown; an
 * unexpected shape is reported as an error, never displayed or "repaired". Catalog records come
 * only from the server. Applicability, rationale, owner and implementation status are declarations:
 * "Implemented" is always shown as assessor-declared, never as verified effectiveness, and an
 * unmapped control is shown as "Not mapped", never as non-compliant.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

export const CATALOG_PATH = '/governance/controls';
export const CONTROL_MAPPING_STATUS_PATH = `${REGISTRY_PATH}/control-mapping-status`;
export const mappingsPath = (systemId) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/control-mappings`;
export const mappingPath = (systemId, mappingId) => `${mappingsPath(systemId)}/${encodeURIComponent(mappingId)}`;
export const mappingHistoryPath = (systemId, mappingId) => `${mappingPath(systemId, mappingId)}/history`;

export const RATIONALE_LIMITS = Object.freeze({ max: 1000, applicableMin: 10, notApplicableMin: 20, undeterminedMin: 10 });
export const OWNER_LIMITS = Object.freeze({ min: 2, max: 100 });
export const REASON_LIMITS = Object.freeze({ min: 5, max: 300 });

export const APPLICABILITY_OPTIONS = Object.freeze([
  Object.freeze({ value: 'UNDETERMINED', label: 'Undetermined', hint: 'Not yet decided.' }),
  Object.freeze({ value: 'APPLICABLE', label: 'Applicable', hint: 'The control applies. This does not mean it is implemented.' }),
  Object.freeze({ value: 'NOT_APPLICABLE', label: 'Not Applicable', hint: `Requires a written rationale (at least ${RATIONALE_LIMITS.notApplicableMin} characters).` }),
]);
export const IMPLEMENTATION_OPTIONS = Object.freeze([
  Object.freeze({ value: 'NOT_EVALUATED', label: 'Not Evaluated' }),
  Object.freeze({ value: 'PLANNED', label: 'Planned' }),
  Object.freeze({ value: 'IN_PROGRESS', label: 'In Progress' }),
  Object.freeze({ value: 'IMPLEMENTED_DECLARED', label: 'Implemented — Assessor Declared' }),
]);
const APPLICABILITY = APPLICABILITY_OPTIONS.map((o) => o.value);
const IMPLEMENTATION = IMPLEMENTATION_OPTIONS.map((o) => o.value);
export const applicabilityLabel = (v) => APPLICABILITY_OPTIONS.find((o) => o.value === v)?.label ?? v;
export const implementationLabel = (v) => IMPLEMENTATION_OPTIONS.find((o) => o.value === v)?.label ?? v;

export const CONTEXT_STATUS_LABELS = Object.freeze({
  CURRENT: 'Current',
  OLDER_ASSESSMENT: 'Review required',
  ASSESSED_AFTER_MAPPING: 'Review required',
  NOT_ASSESSED: 'Not Assessed',
  UNAVAILABLE: 'Unavailable',
});
export const CONTEXT_STATUS_DETAILS = Object.freeze({
  CURRENT: 'Saved against the latest recorded assessment',
  OLDER_ASSESSMENT: 'A newer assessment was recorded after this mapping',
  ASSESSED_AFTER_MAPPING: 'The system was assessed after this mapping was saved',
  NOT_ASSESSED: 'No assessment is recorded for this system',
  UNAVAILABLE: 'Assessment records could not be read',
});
export const contextStatusDetail = (v) => CONTEXT_STATUS_DETAILS[v] ?? '';
export const REVIEW_REQUIRED = Object.freeze(['OLDER_ASSESSMENT', 'ASSESSED_AFTER_MAPPING']);
export const contextStatusLabel = (v) => CONTEXT_STATUS_LABELS[v] ?? v;
const CONTEXT_STATUSES = Object.keys(CONTEXT_STATUS_LABELS);
export const FIELD_LABELS = Object.freeze({ applicability: 'Applicability', rationale: 'Rationale', responsibleOwner: 'Responsible owner / team', implementationStatus: 'Implementation status', assessmentEventId: 'Assessment context' });

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const MAPPING_ID = /^CMP-[0-9A-F]{16}$/;
const EVENT_ID = /^CME-[0-9A-F]{16}$/;
const CONTROL_ID = /^GC-[A-Z]{3}-[0-9]{2}$/;
const ASSESSMENT_ID = /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const exact = (o, keys) => isObj(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const isInt = (v, min) => Number.isSafeInteger(v) && v >= min;
const iso = (v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const nullableStr = (v) => v === null || str(v);

const CONTROL_KEYS = ['controlId', 'title', 'objective', 'description', 'category', 'catalogVersion', 'basis', 'externalReferences'];
/** @param {unknown} v */
export function isCatalogResponse(v) {
  if (!isObj(v) || !str(v.catalogVersion) || !Array.isArray(v.categories) || !Array.isArray(v.controls) || v.total !== v.controls.length || !isObj(v.provenance) || !str(v.provenance.limitations)) return false;
  if (!v.categories.every((c) => exact(c, ['id', 'label']) && str(c.id) && str(c.label))) return false;
  const cats = new Set(v.categories.map((c) => c.id));
  const ids = new Set();
  for (const c of v.controls) {
    if (!exact(c, CONTROL_KEYS) || !str(c.controlId) || !CONTROL_ID.test(c.controlId) || ids.has(c.controlId)) return false;
    if (!str(c.title) || !str(c.objective) || !str(c.description) || !cats.has(c.category) || c.catalogVersion !== v.catalogVersion || c.basis !== 'ILLUSTRATIVE_INTERNAL_DEMO' || !Array.isArray(c.externalReferences)) return false;
    ids.add(c.controlId);
  }
  return true;
}

/** @param {unknown} c */
export const isAssessmentContext = (c) => c === null || (exact(c, ['eventId', 'policyVersion', 'decision', 'recordedAt']) && str(c.eventId) && ASSESSMENT_ID.test(c.eventId) && str(c.policyVersion) && ['BLOCKED', 'REVIEW_REQUIRED', 'ELIGIBLE_FOR_APPROVAL'].includes(c.decision) && iso(c.recordedAt));

const MAPPING_KEYS = ['mappingId', 'systemId', 'controlId', 'catalogVersion', 'applicability', 'rationale', 'responsibleOwner', 'implementationStatus', 'implementationProvenance', 'assessmentContext', 'createdAt', 'updatedAt', 'revision', 'recordedBy', 'actorVerification', 'contextStatus'];
/** @param {unknown} m @param {string} systemId */
export function isControlMapping(m, systemId) {
  return exact(m, MAPPING_KEYS) && str(m.mappingId) && MAPPING_ID.test(m.mappingId) && m.systemId === systemId && str(m.controlId) && CONTROL_ID.test(m.controlId)
    && str(m.catalogVersion) && APPLICABILITY.includes(m.applicability) && IMPLEMENTATION.includes(m.implementationStatus)
    && (m.applicability === 'APPLICABLE' || m.implementationStatus === 'NOT_EVALUATED')
    && nullableStr(m.rationale) && nullableStr(m.responsibleOwner)
    && m.implementationProvenance === 'ASSESSOR_DECLARED_UNVERIFIED' && isAssessmentContext(m.assessmentContext)
    && iso(m.createdAt) && iso(m.updatedAt) && isInt(m.revision, 1) && m.recordedBy === null && m.actorVerification === 'unverified'
    && CONTEXT_STATUSES.includes(m.contextStatus);
}
const isLatest = (l) => exact(l, ['available', 'assessment']) && typeof l.available === 'boolean' && isAssessmentContext(l.assessment) && (l.available || l.assessment === null);

/** @param {unknown} v @param {string} systemId */
export function isMappingListResponse(v, systemId) {
  if (!isObj(v) || v.systemId !== systemId || !isObj(v.system) || v.system.id !== systemId || !isLatest(v.latestAssessment) || !Array.isArray(v.records) || v.total !== v.records.length) return false;
  if (!isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0)) return false;
  const seen = new Set();
  for (const m of v.records) { if (!isControlMapping(m, systemId) || seen.has(m.controlId)) return false; seen.add(m.controlId); }
  return true;
}

const EVENT_KEYS = ['eventId', 'mappingId', 'systemId', 'controlId', 'eventType', 'changes', 'reason', 'recordedAt', 'resultingRevision', 'assessmentContext', 'recordedBy', 'actorVerification'];
/** @param {unknown} e @param {string} systemId @param {string} mappingId */
export function isMappingEvent(e, systemId, mappingId) {
  return exact(e, EVENT_KEYS) && str(e.eventId) && EVENT_ID.test(e.eventId) && e.mappingId === mappingId && e.systemId === systemId
    && (e.eventType === 'CREATED' || e.eventType === 'UPDATED') && Array.isArray(e.changes) && e.changes.length > 0
    && e.changes.every((c) => exact(c, ['field', 'previousValue', 'newValue']) && Object.hasOwn(FIELD_LABELS, c.field) && nullableStr(c.previousValue) && nullableStr(c.newValue))
    && (e.eventType === 'CREATED' ? e.reason === null : str(e.reason)) && iso(e.recordedAt) && isInt(e.resultingRevision, 1)
    && isAssessmentContext(e.assessmentContext) && e.recordedBy === null && e.actorVerification === 'unverified';
}

/** @param {unknown} v @param {string} systemId @param {string} mappingId */
export function isMappingHistoryResponse(v, systemId, mappingId) {
  if (!isObj(v) || v.systemId !== systemId || !isControlMapping(v.mapping, systemId) || v.mapping.mappingId !== mappingId || !isLatest(v.latestAssessment) || !Array.isArray(v.events)) return false;
  const p = v.page;
  if (!isObj(p) || !isInt(p.limit, 1) || p.returned !== v.events.length || !isInt(p.total, p.returned) || !isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0)) return false;
  if (!v.events.every((e) => isMappingEvent(e, systemId, mappingId))) return false;
  for (let i = 1; i < v.events.length; i++) if (v.events[i].resultingRevision >= v.events[i - 1].resultingRevision) return false;
  return true;
}

const COUNT_KEYS = ['systemId', 'mapped', 'applicability', 'implementation', 'applicableNotEvaluated', 'reviewRequired'];
/** @param {unknown} v */
export function isMappingStatusResponse(v) {
  if (!isObj(v) || !Array.isArray(v.statuses) || typeof v.assessmentContextAvailable !== 'boolean') return false;
  const seen = new Set();
  for (const s of v.statuses) {
    if (!exact(s, COUNT_KEYS) || !str(s.systemId) || !SYSTEM_ID.test(s.systemId) || seen.has(s.systemId) || !isInt(s.mapped, 1) || !isInt(s.applicableNotEvaluated, 0)) return false;
    if (!exact(s.applicability, APPLICABILITY) || !APPLICABILITY.every((k) => isInt(s.applicability[k], 0))) return false;
    if (!exact(s.implementation, IMPLEMENTATION) || !IMPLEMENTATION.every((k) => isInt(s.implementation[k], 0))) return false;
    if (!(s.reviewRequired === null || isInt(s.reviewRequired, 0))) return false;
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
/** @param {any} outcome @param {string} what */
function readFailure(outcome, what) {
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: `${what} could not be loaded: the governance API could not be reached.` };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: `${what} could not be loaded: the response could not be read.` };
  if (outcome.kind === 'success') return { ok: false, reason: 'invalid', message: `${what} were returned in an unexpected shape, so none are shown.` };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: `${what} could not be loaded: ${serverMessage(outcome.data) ?? 'not found.'}` };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: `${what} could not be loaded: storage is unavailable.` };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: serverMessage(outcome.data) ?? `Access to ${what.toLowerCase()} was refused.` };
  return { ok: false, reason: 'rejected', message: `${what} could not be loaded (HTTP ${outcome.status}).` };
}

/** @param {any} outcome */
export function classifyCatalogOutcome(outcome) {
  if (outcome.kind === 'success' && isCatalogResponse(outcome.data)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Governance controls');
}
/** @param {any} outcome @param {string} systemId */
export function classifyMappingListOutcome(outcome, systemId) {
  if (outcome.kind === 'success' && isMappingListResponse(outcome.data, systemId)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Control mappings');
}
/** @param {any} outcome @param {string} systemId @param {string} mappingId */
export function classifyMappingHistoryOutcome(outcome, systemId, mappingId) {
  if (outcome.kind === 'success' && isMappingHistoryResponse(outcome.data, systemId, mappingId)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Mapping details');
}
/** @param {any} outcome */
export function classifyMappingStatusOutcome(outcome) {
  if (outcome.kind === 'success' && isMappingStatusResponse(outcome.data)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Control mapping summaries');
}

/**
 * Save (create or update) outcome. Never reports success unless the server's stored record is valid.
 * @param {any} outcome @param {string} systemId
 */
export function classifySaveOutcome(outcome, systemId) {
  if (outcome.kind === 'success') {
    const d = outcome.data;
    if (isObj(d) && isControlMapping(d.mapping, systemId) && isMappingEvent(d.event, systemId, d.mapping.mappingId) && typeof d.replayed === 'boolean') return { ok: true, mapping: d.mapping, event: d.event, replayed: d.replayed };
    return { ok: false, reason: 'invalid', message: 'The API returned an unexpected result, so the mapping is not shown as saved. Reload the mappings before trying again.', fieldErrors: {} };
  }
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: 'The governance API could not be reached. The mapping was not confirmed as saved; reload the mappings before trying again.', fieldErrors: {} };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'The API response could not be read. Reload the mappings before trying again.', fieldErrors: {} };
  const message = serverMessage(outcome.data);
  const code = serverCode(outcome.data);
  const fieldErrors = serverFieldErrors(outcome.data);
  if (outcome.status === 400) return { ok: false, reason: code === 'CONTROL_MAPPING_NO_CHANGE' ? 'no-change' : 'invalid-input', message: message ?? 'Some fields are invalid.', fieldErrors };
  if (outcome.status === 409 && code === 'CONTROL_MAPPING_STALE_REVISION') return { ok: false, reason: 'stale', message: message ?? 'This mapping was changed after you opened it.', fieldErrors: {} };
  if (outcome.status === 409 && code === 'CONTROL_MAPPING_ASSESSMENT_CONTEXT_CHANGED') return { ok: false, reason: 'context-changed', message: message ?? 'The latest recorded assessment has changed.', fieldErrors: {} };
  if (outcome.status === 409 && code === 'CONTROL_MAPPING_DUPLICATE') return { ok: false, reason: 'duplicate', message: message ?? 'This control is already mapped.', fieldErrors };
  if (outcome.status === 409 && code === 'CONTROL_MAPPING_NOT_SUPPORTED') return { ok: false, reason: 'unsupported', message: message ?? 'Mappings of this system are read-only.', fieldErrors: {} };
  if (outcome.status === 409) return { ok: false, reason: 'conflict', message: message ?? 'The mapping conflicts with the current record.', fieldErrors: {} };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: message ?? 'The mapping was refused.', fieldErrors: {} };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: message ?? 'The AI system or mapping was not found.', fieldErrors: {} };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: message ?? 'Control mapping storage is unavailable. Nothing was changed.', fieldErrors: {} };
  return { ok: false, reason: 'rejected', message: `The API rejected the mapping (HTTP ${outcome.status}). Nothing was confirmed as saved.`, fieldErrors: {} };
}

const norm = (s, multiline) => {
  const n = String(s ?? '').normalize('NFC');
  return multiline ? n.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim() : n.replace(/\s+/g, ' ').trim();
};

/**
 * Client-side pre-check (the server is authoritative).
 * @param {{ controlId?: string, applicability: string, rationale: string, responsibleOwner: string, implementationStatus: string, reason?: string }} draft
 * @param {{ requireControl: boolean, requireReason: boolean }} opts
 * @returns {Record<string, string>}
 */
export function validateMappingDraft(draft, { requireControl, requireReason }) {
  const errors = {};
  if (requireControl && !(str(draft.controlId) && CONTROL_ID.test(draft.controlId))) errors.controlId = 'Select a control from the catalog.';
  if (!APPLICABILITY.includes(draft.applicability)) errors.applicability = 'Select the applicability.';
  if (!IMPLEMENTATION.includes(draft.implementationStatus)) errors.implementationStatus = 'Select the implementation status.';
  const r = norm(draft.rationale, true);
  const owner = norm(draft.responsibleOwner, false);
  if (r.length > RATIONALE_LIMITS.max) errors.rationale = `Rationale must be at most ${RATIONALE_LIMITS.max} characters.`;
  else if (draft.applicability === 'NOT_APPLICABLE') {
    if (r === '') errors.rationale = 'A written rationale is required when a control is marked Not Applicable.';
    else if (r.length < RATIONALE_LIMITS.notApplicableMin) errors.rationale = `Explain why the control does not apply in at least ${RATIONALE_LIMITS.notApplicableMin} characters.`;
  } else if (draft.applicability === 'APPLICABLE') {
    if (r === '') errors.rationale = 'A rationale is required when a control is marked Applicable.';
    else if (r.length < RATIONALE_LIMITS.applicableMin) errors.rationale = `Rationale must be at least ${RATIONALE_LIMITS.applicableMin} characters.`;
  } else if (r !== '' && r.length < RATIONALE_LIMITS.undeterminedMin) errors.rationale = `Rationale must be at least ${RATIONALE_LIMITS.undeterminedMin} characters, or left blank.`;
  if (draft.applicability === 'APPLICABLE' && owner === '') errors.responsibleOwner = 'A responsible owner or team is required for an Applicable control.';
  else if (owner !== '' && (owner.length < OWNER_LIMITS.min || owner.length > OWNER_LIMITS.max)) errors.responsibleOwner = `Responsible owner / team must be ${OWNER_LIMITS.min}–${OWNER_LIMITS.max} characters.`;
  if (draft.applicability !== 'APPLICABLE' && draft.implementationStatus !== 'NOT_EVALUATED' && IMPLEMENTATION.includes(draft.implementationStatus)) errors.implementationStatus = 'Implementation status can be recorded only for a control marked Applicable.';
  if (requireReason) {
    const reason = norm(draft.reason, true);
    if (reason === '') errors.reason = 'A change reason is required.';
    else if (reason.length < REASON_LIMITS.min) errors.reason = `Change reason must be at least ${REASON_LIMITS.min} characters.`;
    else if (reason.length > REASON_LIMITS.max) errors.reason = `Change reason must be at most ${REASON_LIMITS.max} characters.`;
  }
  return errors;
}

const blankToNull = (s) => (norm(s, false) === '' ? null : s);
/** @param {any} draft @param {string | null} expectedAssessmentEventId @param {string} submissionKey */
export const toCreateRequest = (draft, expectedAssessmentEventId, submissionKey) => ({
  controlId: draft.controlId, applicability: draft.applicability, rationale: blankToNull(draft.rationale), responsibleOwner: blankToNull(draft.responsibleOwner),
  implementationStatus: draft.implementationStatus, expectedAssessmentEventId, submissionKey,
});
/** @param {any} draft @param {string | null} expectedAssessmentEventId @param {number} expectedRevision @param {string} submissionKey */
export const toUpdateRequest = (draft, expectedAssessmentEventId, expectedRevision, submissionKey) => ({
  applicability: draft.applicability, rationale: blankToNull(draft.rationale), responsibleOwner: blankToNull(draft.responsibleOwner),
  implementationStatus: draft.implementationStatus, expectedAssessmentEventId, expectedRevision, reason: draft.reason, submissionKey,
});

/** Counts for the Governance Controls summary (from validated server records only). @param {Array<any>} records */
export function mappingCounts(records) {
  const c = { mapped: records.length, APPLICABLE: 0, NOT_APPLICABLE: 0, UNDETERMINED: 0, NOT_EVALUATED: 0, PLANNED: 0, IN_PROGRESS: 0, IMPLEMENTED_DECLARED: 0, reviewRequired: 0 };
  for (const m of records) {
    c[m.applicability]++;
    if (m.applicability === 'APPLICABLE') c[m.implementationStatus]++;
    if (REVIEW_REQUIRED.includes(m.contextStatus)) c.reviewRequired++;
  }
  return c;
}

/** Display value of one history change. @param {{ field: string }} change @param {string | null} value */
export function changeValueText(change, value) {
  if (value === null) return change.field === 'assessmentEventId' ? 'Not Assessed' : '—';
  if (change.field === 'applicability') return applicabilityLabel(value);
  if (change.field === 'implementationStatus') return implementationLabel(value);
  return value;
}
