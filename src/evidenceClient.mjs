/**
 * QUICKWIN-14 — client helpers for submitted evidence of locally registered AI systems.
 *
 * Framework-independent. Responses are exact-shape validated before anything is shown; an unexpected
 * shape is reported as an error, never displayed or "repaired". Wording rules:
 *   - lifecycle statuses are administrative (Submitted / Superseded / Withdrawn), never "Verified";
 *   - a matching digest is shown as "File integrity matched" (bytes unchanged since submission), never
 *     as verified, approved, compliant or effective; no check yet is "Integrity not checked";
 *   - evidence counts are factual counts, not compliance KPIs.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

export const EVIDENCE_STATUS_PATH = `${REGISTRY_PATH}/evidence-status`;
export const evidencePath = (systemId) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/evidence`;
export const evidenceItemPath = (systemId, evidenceId) => `${evidencePath(systemId)}/${encodeURIComponent(evidenceId)}`;
export const evidenceHistoryPath = (systemId, evidenceId) => `${evidenceItemPath(systemId, evidenceId)}/history`;
export const evidenceDownloadPath = (systemId, evidenceId) => `${evidenceItemPath(systemId, evidenceId)}/download`;
export const integrityCheckPath = (systemId, evidenceId) => `${evidenceItemPath(systemId, evidenceId)}/integrity-checks`;

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const TEXT_LIMITS = Object.freeze({ titleMin: 3, titleMax: 150, descriptionMax: 1000, reasonMin: 5, reasonMax: 300 });
export const FILE_TYPES = Object.freeze([
  Object.freeze({ mediaType: 'application/pdf', extensions: Object.freeze(['pdf']), label: 'PDF' }),
  Object.freeze({ mediaType: 'image/png', extensions: Object.freeze(['png']), label: 'PNG' }),
  Object.freeze({ mediaType: 'image/jpeg', extensions: Object.freeze(['jpg', 'jpeg']), label: 'JPEG' }),
  Object.freeze({ mediaType: 'text/plain', extensions: Object.freeze(['txt']), label: 'Plain text' }),
  Object.freeze({ mediaType: 'text/csv', extensions: Object.freeze(['csv']), label: 'CSV' }),
]);
export const ACCEPT_ATTRIBUTE = FILE_TYPES.flatMap((t) => [t.mediaType, ...t.extensions.map((e) => '.' + e)]).join(',');
export const SUPPORTED_TYPES_TEXT = 'PDF, PNG, JPEG, plain text (.txt) or CSV';

export const CATEGORY_OPTIONS = Object.freeze([
  Object.freeze({ value: 'GOVERNANCE_POLICY', label: 'Governance Policy' }),
  Object.freeze({ value: 'RISK_ASSESSMENT', label: 'Risk Assessment' }),
  Object.freeze({ value: 'CONTROL_IMPLEMENTATION', label: 'Control Implementation' }),
  Object.freeze({ value: 'MODEL_EVALUATION', label: 'Model Evaluation' }),
  Object.freeze({ value: 'DATA_QUALITY', label: 'Data Quality' }),
  Object.freeze({ value: 'SECURITY_ASSESSMENT', label: 'Security Assessment' }),
  Object.freeze({ value: 'HUMAN_OVERSIGHT', label: 'Human Oversight' }),
  Object.freeze({ value: 'MONITORING_REPORT', label: 'Monitoring Report' }),
  Object.freeze({ value: 'OTHER', label: 'Other' }),
]);
const CATEGORIES = CATEGORY_OPTIONS.map((o) => o.value);
export const categoryLabel = (v) => CATEGORY_OPTIONS.find((o) => o.value === v)?.label ?? v;

export const STATUS_LABELS = Object.freeze({ SUBMITTED: 'Submitted', SUPERSEDED: 'Superseded', WITHDRAWN: 'Withdrawn' });
const STATUSES = Object.keys(STATUS_LABELS);
export const statusLabel = (v) => STATUS_LABELS[v] ?? v;
export const INTEGRITY_LABELS = Object.freeze({ MATCHED: 'File integrity matched', MISMATCH: 'Integrity mismatch', ARTIFACT_MISSING: 'Stored file missing' });
export const INTEGRITY_NOT_CHECKED = 'Integrity not checked';
const INTEGRITY_RESULTS = Object.keys(INTEGRITY_LABELS);
/** @param {{ result: string } | null} check */
export const integrityLabel = (check) => (check ? INTEGRITY_LABELS[check.result] ?? check.result : INTEGRITY_NOT_CHECKED);
export const INTEGRITY_EXPLANATION = 'A match means the stored bytes are identical to the bytes received at submission (same SHA-256 digest). It does not establish the authenticity of the source, the accuracy of the document, control effectiveness, regulatory compliance, human approval or the absence of malware.';
export const VALIDATION_LABEL = 'Not validated — submitted evidence has not been reviewed or approved';
export const EVENT_LABELS = Object.freeze({ SUBMITTED: 'Submitted', WITHDRAWN: 'Withdrawn', SUPERSEDED: 'Superseded', INTEGRITY_CHECKED: 'Integrity checked' });

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const EVIDENCE_ID = /^EVD-[0-9A-F]{16}$/;
const EVENT_ID = /^EVE-[0-9A-F]{16}$/;
const MAPPING_ID = /^CMP-[0-9A-F]{16}$/;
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
const isContext = (c) => c === null || (exact(c, ['eventId', 'policyVersion', 'decision', 'recordedAt']) && str(c.eventId) && ASSESSMENT_ID.test(c.eventId) && str(c.policyVersion) && ['BLOCKED', 'REVIEW_REQUIRED', 'ELIGIBLE_FOR_APPROVAL'].includes(c.decision) && iso(c.recordedAt));
const isLink = (c) => c === null || (exact(c, ['mappingId', 'controlId', 'mappingRevision']) && str(c.mappingId) && MAPPING_ID.test(c.mappingId) && str(c.controlId) && CONTROL_ID.test(c.controlId) && isInt(c.mappingRevision, 1));
const isCheck = (c) => c === null || (exact(c, ['eventId', 'result', 'checkedAt']) && str(c.eventId) && EVENT_ID.test(c.eventId) && INTEGRITY_RESULTS.includes(c.result) && iso(c.checkedAt));
const isLatest = (l) => exact(l, ['available', 'assessment']) && typeof l.available === 'boolean' && isContext(l.assessment) && (l.available || l.assessment === null);

const RECORD_KEYS = ['evidenceId', 'systemId', 'title', 'description', 'category', 'fileName', 'mediaType', 'sizeBytes', 'sha256', 'controlMapping', 'assessmentContext',
  'status', 'statusReason', 'statusChangedAt', 'supersededByEvidenceId', 'submittedAt', 'revision', 'source', 'submittedBy', 'actorVerification', 'latestIntegrityCheck', 'validationStatus'];
/** @param {unknown} r @param {string} systemId */
export function isEvidenceRecord(r, systemId) {
  return exact(r, RECORD_KEYS) && str(r.evidenceId) && EVIDENCE_ID.test(r.evidenceId) && r.systemId === systemId
    && str(r.title) && nullableStr(r.description) && CATEGORIES.includes(r.category) && str(r.fileName)
    && FILE_TYPES.some((t) => t.mediaType === r.mediaType) && isInt(r.sizeBytes, 1) && r.sizeBytes <= MAX_FILE_BYTES && str(r.sha256) && SHA256.test(r.sha256)
    && isLink(r.controlMapping) && isContext(r.assessmentContext) && STATUSES.includes(r.status)
    && nullableStr(r.statusReason) && (r.statusChangedAt === null || iso(r.statusChangedAt)) && (r.supersededByEvidenceId === null || (str(r.supersededByEvidenceId) && EVIDENCE_ID.test(r.supersededByEvidenceId)))
    && (r.status === 'SUPERSEDED') === (r.supersededByEvidenceId !== null)
    && iso(r.submittedAt) && isInt(r.revision, 1) && r.source === 'LOCAL_USER_SUBMISSION' && r.submittedBy === null && r.actorVerification === 'unverified'
    && isCheck(r.latestIntegrityCheck) && r.validationStatus === 'NOT_VALIDATED';
}

/** @param {unknown} v @param {string} systemId */
export function isEvidenceListResponse(v, systemId) {
  if (!isObj(v) || v.systemId !== systemId || !isObj(v.system) || v.system.id !== systemId || !isLatest(v.latestAssessment) || !Array.isArray(v.records) || !isInt(v.total, v.records.length)) return false;
  if (!isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0) || !isObj(v.limits) || !isInt(v.limits.maxFileBytes, 1)) return false;
  const seen = new Set();
  for (const r of v.records) { if (!isEvidenceRecord(r, systemId) || seen.has(r.evidenceId)) return false; seen.add(r.evidenceId); }
  return true;
}

const EVENT_KEYS = ['eventId', 'evidenceId', 'systemId', 'eventType', 'previousStatus', 'newStatus', 'reason', 'supersededByEvidenceId', 'integrityResult', 'computedSha256', 'recordedAt', 'resultingRevision', 'recordedBy', 'actorVerification'];
/** @param {unknown} e @param {string} systemId @param {string} evidenceId */
export function isEvidenceEvent(e, systemId, evidenceId) {
  if (!exact(e, EVENT_KEYS) || !str(e.eventId) || !EVENT_ID.test(e.eventId) || e.evidenceId !== evidenceId || e.systemId !== systemId || !Object.hasOwn(EVENT_LABELS, e.eventType)) return false;
  if (!iso(e.recordedAt) || !isInt(e.resultingRevision, 1) || e.recordedBy !== null || e.actorVerification !== 'unverified' || !nullableStr(e.reason)) return false;
  if (e.eventType === 'INTEGRITY_CHECKED') return INTEGRITY_RESULTS.includes(e.integrityResult) && (e.computedSha256 === null || (str(e.computedSha256) && SHA256.test(e.computedSha256)));
  return e.integrityResult === null && e.computedSha256 === null && e.newStatus === e.eventType;
}

/** @param {unknown} v @param {string} systemId @param {string} evidenceId */
export function isEvidenceHistoryResponse(v, systemId, evidenceId) {
  if (!isObj(v) || v.systemId !== systemId || !isEvidenceRecord(v.record, systemId) || v.record.evidenceId !== evidenceId || !isLatest(v.latestAssessment) || !Array.isArray(v.events)) return false;
  const p = v.page;
  if (!isObj(p) || !isInt(p.limit, 1) || p.returned !== v.events.length || !isInt(p.total, p.returned) || !isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0)) return false;
  return v.events.every((e) => isEvidenceEvent(e, systemId, evidenceId));
}

const INTEGRITY_KEYS = ['evidenceId', 'result', 'recordedSha256', 'computedSha256', 'recordedSizeBytes', 'actualSizeBytes', 'checkedAt', 'meaning'];
/** @param {unknown} v @param {string} systemId @param {string} evidenceId */
export function isIntegrityResponse(v, systemId, evidenceId) {
  if (!isObj(v) || !isEvidenceRecord(v.record, systemId) || v.record.evidenceId !== evidenceId || !isEvidenceEvent(v.event, systemId, evidenceId) || v.event.eventType !== 'INTEGRITY_CHECKED' || typeof v.replayed !== 'boolean') return false;
  const i = v.integrity;
  return exact(i, INTEGRITY_KEYS) && i.evidenceId === evidenceId && INTEGRITY_RESULTS.includes(i.result) && i.result === v.event.integrityResult
    && str(i.recordedSha256) && SHA256.test(i.recordedSha256) && (i.computedSha256 === null || (str(i.computedSha256) && SHA256.test(i.computedSha256)))
    && isInt(i.recordedSizeBytes, 1) && (i.actualSizeBytes === null || isInt(i.actualSizeBytes, 0)) && iso(i.checkedAt) && str(i.meaning)
    // A "matched" result must actually match; anything else is never shown as matched.
    && (i.result !== 'MATCHED' || i.computedSha256 === i.recordedSha256);
}

const SUMMARY_KEYS = ['systemId', 'total', 'submitted', 'superseded', 'withdrawn', 'linkedToMappings', 'controlsWithEvidence', 'integrityMatched', 'integrityFailed', 'integrityNotChecked'];
/** @param {unknown} v */
export function isEvidenceStatusResponse(v) {
  if (!isObj(v) || !Array.isArray(v.statuses) || !isObj(v.integrity) || !isInt(v.integrity.unreadableRecords, 0)) return false;
  const seen = new Set();
  for (const s of v.statuses) {
    if (!exact(s, SUMMARY_KEYS) || !str(s.systemId) || !SYSTEM_ID.test(s.systemId) || seen.has(s.systemId) || !isInt(s.total, 1)) return false;
    if (!SUMMARY_KEYS.slice(2).every((k) => isInt(s[k], 0))) return false;
    if (s.submitted + s.superseded + s.withdrawn !== s.total || s.integrityMatched + s.integrityFailed + s.integrityNotChecked !== s.total) return false;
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

/** @param {any} outcome @param {string} systemId */
export function classifyEvidenceListOutcome(outcome, systemId) {
  if (outcome.kind === 'success' && isEvidenceListResponse(outcome.data, systemId)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Evidence records');
}
/** @param {any} outcome @param {string} systemId @param {string} evidenceId */
export function classifyEvidenceHistoryOutcome(outcome, systemId, evidenceId) {
  if (outcome.kind === 'success' && isEvidenceHistoryResponse(outcome.data, systemId, evidenceId)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Evidence details');
}
/** @param {any} outcome */
export function classifyEvidenceStatusOutcome(outcome) {
  if (outcome.kind === 'success' && isEvidenceStatusResponse(outcome.data)) return { ok: true, result: outcome.data };
  return readFailure(outcome, 'Evidence summaries');
}

/** @param {any} outcome @param {string} noun */
function writeFailure(outcome, noun) {
  if (outcome.kind === 'network') return { ok: false, reason: 'network', message: `The governance API could not be reached. The ${noun} was not confirmed; reload the evidence before trying again.`, fieldErrors: {} };
  if (outcome.kind === 'parse') return { ok: false, reason: 'invalid', message: 'The API response could not be read. Reload the evidence before trying again.', fieldErrors: {} };
  if (outcome.kind === 'success') return { ok: false, reason: 'invalid', message: `The API returned an unexpected result, so the ${noun} is not shown as completed. Reload the evidence before trying again.`, fieldErrors: {} };
  const message = serverMessage(outcome.data);
  const code = serverCode(outcome.data);
  const fieldErrors = serverFieldErrors(outcome.data);
  if (outcome.status === 413) return { ok: false, reason: 'too-large', message: message ?? 'The file is larger than the 5 MiB limit.', fieldErrors: { file: message ?? 'The file is larger than the 5 MiB limit.' } };
  if (outcome.status === 415) return { ok: false, reason: 'unsupported', message: message ?? 'This file type is not supported.', fieldErrors: Object.keys(fieldErrors).length ? fieldErrors : { file: message ?? 'This file type is not supported.' } };
  if (outcome.status === 400) return { ok: false, reason: 'invalid-input', message: message ?? 'Some fields are invalid.', fieldErrors };
  if (outcome.status === 409 && code === 'EVIDENCE_STALE_REVISION') return { ok: false, reason: 'stale', message: message ?? 'This evidence record was changed after you opened it.', fieldErrors: {} };
  if (outcome.status === 409 && code === 'EVIDENCE_NOT_SUPPORTED') return { ok: false, reason: 'unsupported-system', message: message ?? 'Evidence of this system is read-only.', fieldErrors: {} };
  if (outcome.status === 409) return { ok: false, reason: 'conflict', message: message ?? 'The request conflicts with the current record.', fieldErrors: {} };
  if (outcome.status === 403) return { ok: false, reason: 'forbidden', message: message ?? 'The request was refused.', fieldErrors: {} };
  if (outcome.status === 404) return { ok: false, reason: 'not-found', message: message ?? 'The AI system or evidence record was not found.', fieldErrors: {} };
  if (outcome.status === 503) return { ok: false, reason: 'unavailable', message: message ?? 'Evidence storage is unavailable. Nothing was changed.', fieldErrors: {} };
  return { ok: false, reason: 'rejected', message: `The API rejected the request (HTTP ${outcome.status}). Nothing was confirmed.`, fieldErrors: {} };
}

/** Submit / lifecycle outcome. Never reports success unless the stored record is valid. @param {any} outcome @param {string} systemId */
export function classifyEvidenceSaveOutcome(outcome, systemId) {
  if (outcome.kind === 'success') {
    const d = outcome.data;
    if (isObj(d) && isEvidenceRecord(d.record, systemId) && isEvidenceEvent(d.event, systemId, d.record.evidenceId) && typeof d.replayed === 'boolean') return { ok: true, record: d.record, event: d.event, replayed: d.replayed };
  }
  return writeFailure(outcome, 'evidence change');
}
/** @param {any} outcome @param {string} systemId @param {string} evidenceId */
export function classifyIntegrityOutcome(outcome, systemId, evidenceId) {
  if (outcome.kind === 'success' && isIntegrityResponse(outcome.data, systemId, evidenceId)) return { ok: true, record: outcome.data.record, integrity: outcome.data.integrity, replayed: outcome.data.replayed };
  return writeFailure(outcome, 'integrity check');
}

/** Media type the client declares, derived from the extension (never from the browser's guess). @param {string} fileName */
export function mediaTypeForFileName(fileName) {
  const i = String(fileName).lastIndexOf('.');
  if (i <= 0) return null;
  const ext = fileName.slice(i + 1).toLowerCase();
  return FILE_TYPES.find((t) => t.extensions.includes(ext))?.mediaType ?? null;
}

/** @param {number} n */
export function formatBytes(n) {
  if (!Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

const norm = (s, multiline) => {
  const n = String(s ?? '').normalize('NFC');
  return multiline ? n.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim() : n.replace(/\s+/g, ' ').trim();
};

/**
 * Client-side pre-check (the server is authoritative and re-checks type, signature and size).
 * @param {{ title: string, description: string, category: string }} draft @param {{ name: string, size: number } | null} file
 */
export function validateEvidenceDraft(draft, file) {
  const errors = {};
  const title = norm(draft.title, false);
  if (title === '') errors.title = 'Evidence title is required.';
  else if (title.length < TEXT_LIMITS.titleMin) errors.title = `Evidence title must be at least ${TEXT_LIMITS.titleMin} characters.`;
  else if (title.length > TEXT_LIMITS.titleMax) errors.title = `Evidence title must be at most ${TEXT_LIMITS.titleMax} characters.`;
  if (norm(draft.description, true).length > TEXT_LIMITS.descriptionMax) errors.description = `Description must be at most ${TEXT_LIMITS.descriptionMax} characters.`;
  if (!CATEGORIES.includes(draft.category)) errors.category = 'Select an evidence category.';
  if (!file) errors.file = 'Select a file to submit.';
  else if (!mediaTypeForFileName(file.name)) errors.file = `This file type is not supported. Choose a ${SUPPORTED_TYPES_TEXT} file.`;
  else if (file.size === 0) errors.file = 'The selected file is empty. Zero-byte files cannot be submitted.';
  else if (file.size > MAX_FILE_BYTES) errors.file = `The selected file is ${formatBytes(file.size)}; the limit is 5 MiB.`;
  return errors;
}

/** @param {string} status @param {string} reason @param {string} [supersededBy] */
export function validateLifecycleDraft(status, reason, supersededBy) {
  const errors = {};
  if (status !== 'WITHDRAWN' && status !== 'SUPERSEDED') errors.status = 'Select Withdrawn or Superseded.';
  const r = norm(reason, true);
  if (r === '') errors.reason = 'A reason is required.';
  else if (r.length < TEXT_LIMITS.reasonMin) errors.reason = `Reason must be at least ${TEXT_LIMITS.reasonMin} characters.`;
  else if (r.length > TEXT_LIMITS.reasonMax) errors.reason = `Reason must be at most ${TEXT_LIMITS.reasonMax} characters.`;
  if (status === 'SUPERSEDED' && !(str(supersededBy) && EVIDENCE_ID.test(supersededBy))) errors.supersededByEvidenceId = 'Select the evidence record that replaces this one.';
  return errors;
}

/** Base64 of bytes without building one huge intermediate string per byte. @param {Uint8Array} bytes */
export function bytesToBase64(bytes) {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + step)));
  return btoa(bin);
}

/** SHA-256 hex digest via Web Crypto, or null when it is unavailable. @param {Uint8Array} bytes */
export async function sha256Hex(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const d = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

/**
 * @param {{ title: string, description: string, category: string, controlMappingId: string, assessmentEventId: string }} draft
 * @param {{ fileName: string, mediaType: string, contentBase64: string }} file @param {string} submissionKey
 */
export const toSubmitRequest = (draft, file, submissionKey) => ({
  title: draft.title, description: norm(draft.description, true) === '' ? null : draft.description, category: draft.category,
  fileName: file.fileName, declaredMediaType: file.mediaType, contentBase64: file.contentBase64,
  controlMappingId: draft.controlMappingId || null, assessmentEventId: draft.assessmentEventId || null, submissionKey,
});

/**
 * Download the original stored bytes (binary; not through the JSON helper). Resolves, never rejects.
 * @param {string} path @param {{ fetch?: typeof fetch, apiBaseUrl?: string }} [deps]
 */
export async function downloadEvidence(path, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const base = deps.apiBaseUrl ?? (import.meta.env?.VITE_API_BASE || '');
  let res;
  try { res = await fetchImpl(base + '/api' + path, { method: 'GET' }); } catch { return { ok: false, reason: 'network', message: 'The governance API could not be reached. Nothing was downloaded.' }; }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (res.status === 409) return { ok: false, reason: 'integrity', message: serverMessage(data) ?? 'The stored file does not match its recorded digest and was not served.' };
    return { ok: false, reason: 'rejected', message: serverMessage(data) ?? `The download was refused (HTTP ${res.status}).` };
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  if (!/^attachment;/i.test(disposition)) return { ok: false, reason: 'invalid', message: 'The download response was not marked as an attachment, so it was not opened.' };
  let bytes;
  try { bytes = new Uint8Array(await res.arrayBuffer()); } catch { return { ok: false, reason: 'network', message: 'The download was interrupted.' }; }
  const header = res.headers.get('x-evidence-sha256');
  return { ok: true, bytes, mediaType: (res.headers.get('content-type') ?? '').split(';')[0], recordedSha256: header && SHA256.test(header) ? header : null };
}

/**
 * Factual counts for the Evidence Management summary (never compliance KPIs).
 * @param {Array<any>} records @param {Set<string>} [reviewRequiredMappings] mapping ids whose assessment context needs review
 */
export function evidenceCounts(records, reviewRequiredMappings = new Set()) {
  const c = { total: records.length, submitted: 0, withdrawn: 0, superseded: 0, linked: 0, matched: 0, failed: 0, notChecked: 0, attention: 0 };
  for (const r of records) {
    c[r.status.toLowerCase()]++;
    if (r.controlMapping) c.linked++;
    const check = r.latestIntegrityCheck;
    if (!check) c.notChecked++;
    else if (check.result === 'MATCHED') c.matched++;
    else c.failed++;
    const failed = check && check.result !== 'MATCHED';
    const review = r.status === 'SUBMITTED' && r.controlMapping && reviewRequiredMappings.has(r.controlMapping.mappingId);
    if (failed || review) c.attention++;
  }
  return c;
}

/** Submitted evidence per control mapping (for the Governance Controls table). @param {Array<any>} records */
export function evidenceByMapping(records) {
  const m = new Map();
  for (const r of records) if (r.controlMapping && r.status === 'SUBMITTED') m.set(r.controlMapping.mappingId, (m.get(r.controlMapping.mappingId) ?? 0) + 1);
  return m;
}
