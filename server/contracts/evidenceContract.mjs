/**
 * QUICKWIN-14 — evidence submission & management contract for locally registered AI systems.
 *
 * An evidence record is an ADMINISTRATIVE record of a file a person submitted for one registered AI
 * system, optionally associated with one of that system's control mappings and/or one of its recorded
 * risk assessments. It is not a validation of the document:
 *   - lifecycle statuses are administrative only (Submitted, Superseded, Withdrawn); there is no
 *     Verified / Approved / Compliant / Effective status because no validation or approval workflow
 *     exists;
 *   - a matching SHA-256 digest shows only that the stored bytes equal the bytes received at
 *     submission. It does not establish authenticity of the source, accuracy of the content, control
 *     operating effectiveness, regulatory compliance, human approval or absence of malware;
 *   - no malware scanning or document content validation is performed in this build.
 * Submitting evidence never changes a control mapping, the risk decision, authorization, lifecycle
 * stage or owner.
 *
 * Ids, timestamps, size, digest, media type, revision, source and actor fields are decided by the
 * server. The client-declared media type and file name are never trusted: the file name is reduced to
 * a sanitized display name (never used as a filesystem path) and the media type must agree with both
 * the file-name extension and the content signature detected by the server.
 */
import { FORBIDDEN_CHARS, normalizeText, REGISTERED_ID_PATTERN, isRevision } from './systemRegistrationContract.mjs';
import { MAPPING_ID_PATTERN, isAssessmentContext } from './controlMappingContract.mjs';
import { CONTROL_ID_PATTERN } from '../domain/governanceControlCatalog.mjs';

export const EVIDENCE_CATEGORIES = Object.freeze([
  'GOVERNANCE_POLICY', 'RISK_ASSESSMENT', 'CONTROL_IMPLEMENTATION', 'MODEL_EVALUATION', 'DATA_QUALITY',
  'SECURITY_ASSESSMENT', 'HUMAN_OVERSIGHT', 'MONITORING_REPORT', 'OTHER',
]);
export const EVIDENCE_STATUSES = Object.freeze(['SUBMITTED', 'SUPERSEDED', 'WITHDRAWN']);
/** Lifecycle transitions a PATCH may request (from SUBMITTED only; both targets are final). */
export const EVIDENCE_TARGET_STATUSES = Object.freeze(['WITHDRAWN', 'SUPERSEDED']);
export const EVIDENCE_EVENT_TYPES = Object.freeze(['SUBMITTED', 'WITHDRAWN', 'SUPERSEDED', 'INTEGRITY_CHECKED']);
export const INTEGRITY_RESULTS = Object.freeze(['MATCHED', 'MISMATCH', 'ARTIFACT_MISSING']);
export const EVIDENCE_SOURCE = 'LOCAL_USER_SUBMISSION';
/** Constant on every record: nothing in this build validates the content of submitted evidence. */
export const EVIDENCE_VALIDATION_STATUS = 'NOT_VALIDATED';

/** Supported artifact formats (local demonstration allowlist). No HTML, SVG, scripts, archives or executables. */
export const EVIDENCE_FILE_TYPES = Object.freeze([
  Object.freeze({ mediaType: 'application/pdf', extensions: Object.freeze(['pdf']), label: 'PDF' }),
  Object.freeze({ mediaType: 'image/png', extensions: Object.freeze(['png']), label: 'PNG image' }),
  Object.freeze({ mediaType: 'image/jpeg', extensions: Object.freeze(['jpg', 'jpeg']), label: 'JPEG image' }),
  Object.freeze({ mediaType: 'text/plain', extensions: Object.freeze(['txt']), label: 'Plain text' }),
  Object.freeze({ mediaType: 'text/csv', extensions: Object.freeze(['csv']), label: 'CSV' }),
]);
export const EVIDENCE_MEDIA_TYPES = Object.freeze(EVIDENCE_FILE_TYPES.map((t) => t.mediaType));

/** 5 MiB per artifact (decoded bytes). */
export const EVIDENCE_MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Longest base64 text that can decode to at most EVIDENCE_MAX_FILE_BYTES. */
export const EVIDENCE_MAX_BASE64_CHARS = 4 * Math.ceil(EVIDENCE_MAX_FILE_BYTES / 3);
/** Bound on the whole upload request body, enforced BEFORE and WHILE the body is buffered. */
export const EVIDENCE_MAX_REQUEST_BYTES = EVIDENCE_MAX_BASE64_CHARS + 16 * 1024;
/** Demonstration storage bounds. */
export const EVIDENCE_PER_SYSTEM_MAX = 50;
export const EVIDENCE_STORAGE_MAX_BYTES = 256 * 1024 * 1024;
export const EVIDENCE_HISTORY_CAPACITY = 100;
export const EVIDENCE_HISTORY_LIMIT_DEFAULT = 20;
export const EVIDENCE_HISTORY_LIMIT_MAX = 50;
export const EVIDENCE_TEXT_LIMITS = Object.freeze({ titleMin: 3, titleMax: 150, descriptionMax: 1000, fileNameMax: 120, reasonMin: 5, reasonMax: 300 });

export const EVIDENCE_ID_PATTERN = /^EVD-[0-9A-F]{16}$/;
export const EVIDENCE_EVENT_ID_PATTERN = /^EVE-[0-9A-F]{16}$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const ASSESSMENT_EVENT_ID_PATTERN = /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

const CREATE_KEYS = ['title', 'description', 'category', 'fileName', 'declaredMediaType', 'contentBase64', 'controlMappingId', 'assessmentEventId', 'submissionKey'];
const UPDATE_KEYS = ['status', 'reason', 'supersededByEvidenceId', 'expectedRevision', 'submissionKey'];
const CHECK_KEYS = ['submissionKey'];
/** Keys a caller might use to assert values only the server decides. Named in the field error. */
const SERVER_DECIDED_KEYS = ['evidenceId', 'id', 'systemId', 'aiSystemId', 'sha256', 'hash', 'digest', 'sizeBytes', 'size', 'mediaType', 'submittedAt', 'createdAt',
  'updatedAt', 'recordedAt', 'statusChangedAt', 'revision', 'source', 'submittedBy', 'recordedBy', 'createdBy', 'actor', 'actorVerification', 'role', 'controlId',
  'mappingRevision', 'assessmentContext', 'policyVersion', 'decision', 'authorization', 'authorizationStatus', 'approved', 'approval', 'approvalStatus', 'verified',
  'verification', 'verificationStatus', 'validationStatus', 'compliant', 'compliance', 'effective', 'effectiveness', 'integrity', 'integrityResult',
  'latestIntegrityCheck', 'implementationStatus', 'applicability', 'riskTier', 'risk', 'malwareScan', 'scanned'];

export const EVIDENCE_PROVENANCE = Object.freeze({
  label: 'Submitted Evidence',
  storage: 'local-sqlite-database',
  source: EVIDENCE_SOURCE,
  durability: 'The artifact bytes, their SHA-256 digest, the record metadata and its history event are written in one transaction to the local SQLite registry database and retained across API restarts.',
  limitations: 'Submitted evidence has not been reviewed, validated or approved. No malware scanning or document content validation is performed. A matching SHA-256 digest shows only that the stored bytes are unchanged since submission; it does not establish the authenticity of the source, the accuracy of the document, control effectiveness, regulatory compliance or human approval. Submitting evidence does not change any control mapping, risk decision or authorization. History is a local application record, not tamper-proof or audit-certified. No authenticated actor is recorded.',
});

export const INTEGRITY_MEANING = 'A match shows only that the stored bytes are identical to the bytes received at submission (same SHA-256 digest). It does not establish the authenticity of the source, the accuracy of the document, control effectiveness, regulatory compliance, human approval or the absence of malware.';

export const EVIDENCE_ERROR_CATALOG = Object.freeze({
  INVALID_SYSTEM_ID: Object.freeze({ code: 'EVIDENCE_INVALID_SYSTEM_ID', status: 400, message: 'The AI system identifier is not a valid locally registered system identifier.' }),
  INVALID_EVIDENCE_ID: Object.freeze({ code: 'EVIDENCE_INVALID_EVIDENCE_ID', status: 400, message: 'The evidence identifier is not valid.' }),
  INVALID_INPUT: Object.freeze({ code: 'EVIDENCE_INVALID_INPUT', status: 400, message: 'The evidence submission has invalid or missing fields.' }),
  EMPTY_FILE: Object.freeze({ code: 'EVIDENCE_EMPTY_FILE', status: 400, message: 'The selected file is empty. Zero-byte files cannot be submitted as evidence.' }),
  UNSUPPORTED_TYPE: Object.freeze({ code: 'EVIDENCE_UNSUPPORTED_TYPE', status: 415, message: 'This file type is not supported. Supported types: PDF, PNG, JPEG, plain text (.txt) and CSV.' }),
  CONTENT_MISMATCH: Object.freeze({ code: 'EVIDENCE_CONTENT_MISMATCH', status: 415, message: 'The file content does not match its declared type or contains active content, so it was not accepted.' }),
  FILE_TOO_LARGE: Object.freeze({ code: 'EVIDENCE_FILE_TOO_LARGE', status: 413, message: 'The file is larger than the 5 MiB limit for one evidence artifact.' }),
  REQUEST_TOO_LARGE: Object.freeze({ code: 'EVIDENCE_REQUEST_TOO_LARGE', status: 413, message: 'The upload request is larger than the allowed size. Files are limited to 5 MiB.' }),
  INVALID_REFERENCE: Object.freeze({ code: 'EVIDENCE_INVALID_REFERENCE', status: 400, message: 'A referenced control mapping, recorded assessment or evidence record does not exist for this AI system.' }),
  INVALID_TRANSITION: Object.freeze({ code: 'EVIDENCE_INVALID_TRANSITION', status: 409, message: 'Only Submitted evidence can be withdrawn or superseded. Withdrawn and Superseded are final.' }),
  FIXTURE_READ_ONLY: Object.freeze({ code: 'EVIDENCE_FIXTURE_READ_ONLY', status: 403, message: 'Synthetic fixture systems are read-only and cannot receive submitted evidence.' }),
  NOT_FOUND: Object.freeze({ code: 'EVIDENCE_SYSTEM_NOT_FOUND', status: 404, message: 'No locally registered AI system has this identifier.' }),
  EVIDENCE_NOT_FOUND: Object.freeze({ code: 'EVIDENCE_NOT_FOUND', status: 404, message: 'No evidence record with this identifier exists for this AI system.' }),
  METHOD_NOT_ALLOWED: Object.freeze({ code: 'EVIDENCE_METHOD_NOT_ALLOWED', status: 405, message: 'This method is not supported for this resource.' }),
  STALE_REVISION: Object.freeze({ code: 'EVIDENCE_STALE_REVISION', status: 409, message: 'This evidence record was changed after you opened it. Review the latest details before trying again.' }),
  SUBMISSION_CONFLICT: Object.freeze({ code: 'EVIDENCE_SUBMISSION_CONFLICT', status: 409, message: 'This submission key was already used for a different request.' }),
  NOT_SUPPORTED: Object.freeze({ code: 'EVIDENCE_NOT_SUPPORTED', status: 409, message: 'Evidence of retired AI systems is read-only. Existing evidence and its history remain available.' }),
  CAPACITY: Object.freeze({ code: 'EVIDENCE_CAPACITY', status: 409, message: 'The demonstration limit for stored evidence has been reached. Nothing was saved.' }),
  HISTORY_CAPACITY: Object.freeze({ code: 'EVIDENCE_HISTORY_CAPACITY', status: 409, message: 'This evidence record has reached the demonstration limit for recorded history events.' }),
  INTEGRITY_FAILED: Object.freeze({ code: 'EVIDENCE_INTEGRITY_FAILED', status: 409, message: 'The stored artifact does not match its recorded SHA-256 digest (or is missing), so it is not served. Run an integrity check for details.' }),
  UNAVAILABLE: Object.freeze({ code: 'EVIDENCE_UNAVAILABLE', status: 503, message: 'Evidence storage is unavailable. Nothing was changed.' }),
  WRITE_FAILED: Object.freeze({ code: 'EVIDENCE_WRITE_FAILED', status: 503, message: 'The evidence could not be durably saved. Nothing was changed.' }),
});

const E = EVIDENCE_ERROR_CATALOG;
const LABELS = { title: 'Evidence title', description: 'Description', reason: 'Reason' };

/** @param {Record<string, unknown>} b @param {readonly string[]} allowed @param {Record<string, string>} errors */
function rejectUnknownKeys(b, allowed, errors) {
  const unknown = Object.keys(b).filter((k) => !allowed.includes(k));
  const serverDecided = unknown.filter((k) => SERVER_DECIDED_KEYS.includes(k));
  if (serverDecided.length) errors.serverDecided = 'Identifiers, timestamps, file size, SHA-256 digest, media type, revision, source, actor, verification, approval, authorization and integrity results are decided by the server and cannot be supplied.';
  if (unknown.length > serverDecided.length) errors.form = 'The request contains unsupported fields.';
}

/**
 * Bounded text. Returns undefined when invalid (error recorded), null when optional and blank.
 * @param {unknown} raw @param {'title'|'description'|'reason'} field @param {{ min: number, max: number, multiline: boolean, required: boolean }} o @param {Record<string, string>} errors
 */
function text(raw, field, o, errors) {
  if (raw === undefined || raw === null) { if (o.required) { errors[field] = `${LABELS[field]} is required.`; return undefined; } return null; }
  if (typeof raw !== 'string') { errors[field] = `${LABELS[field]} must be text.`; return undefined; }
  if (raw.length > 4 * o.max) { errors[field] = `${LABELS[field]} must be at most ${o.max} characters.`; return undefined; }
  if (FORBIDDEN_CHARS.test(raw)) { errors[field] = `${LABELS[field]} contains unsupported control characters.`; return undefined; }
  const v = normalizeText(raw, o.multiline);
  if (v === '') { if (o.required) { errors[field] = `${LABELS[field]} is required.`; return undefined; } return null; }
  if (v.length < o.min) { errors[field] = `${LABELS[field]} must be at least ${o.min} characters.`; return undefined; }
  if (v.length > o.max) { errors[field] = `${LABELS[field]} must be at most ${o.max} characters.`; return undefined; }
  return v;
}

/**
 * Reduce a client-supplied file name to a safe DISPLAY name. Any directory part (either separator) is
 * discarded, so "../../x.pdf" becomes "x.pdf"; characters outside letters, digits, space and . _ - ( )
 * are replaced. The result is never used as a filesystem path (artifacts are stored in the database).
 * @param {unknown} raw
 * @returns {{ ok: true, fileName: string, extension: string } | { ok: false, message: string }}
 */
export function sanitizeFileName(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false, message: 'A file name is required.' };
  if (raw.length > 1024) return { ok: false, message: 'The file name is too long.' };
  if (FORBIDDEN_CHARS.test(raw)) return { ok: false, message: 'The file name contains unsupported control characters.' };
  const base = raw.split(/[\\/]/).pop() ?? '';
  let name = base.normalize('NFC').replace(/[^\p{L}\p{N} ._()-]/gu, '_').replace(/\s+/g, ' ').trim();
  name = name.replace(/^[. ]+/, ''); // no hidden-file or dot-only names
  if (name === '' || !name.includes('.')) return { ok: false, message: 'The file name must include a supported extension (.pdf, .png, .jpg, .jpeg, .txt or .csv).' };
  if (name.length > EVIDENCE_TEXT_LIMITS.fileNameMax) return { ok: false, message: `The file name must be at most ${EVIDENCE_TEXT_LIMITS.fileNameMax} characters.` };
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (extension === '' || name.lastIndexOf('.') === 0) return { ok: false, message: 'The file name must include a name and a supported extension.' };
  return { ok: true, fileName: name, extension };
}

/** @param {string} mediaType */
export const fileTypeFor = (mediaType) => EVIDENCE_FILE_TYPES.find((t) => t.mediaType === mediaType) ?? null;
/** @param {string} extension */
export const fileTypeForExtension = (extension) => EVIDENCE_FILE_TYPES.find((t) => t.extensions.includes(extension.toLowerCase())) ?? null;

const startsWith = (/** @type {Uint8Array} */ b, /** @type {number[]} */ sig) => b.length >= sig.length && sig.every((x, i) => b[i] === x);
// Tags and schemes that would make a text artifact active if it were ever rendered as markup.
const ACTIVE_MARKUP = /<\s*(?:!doctype|\?xml|html|head|body|script|svg|iframe|frame|object|embed|style|link|meta|form|img|a\s)|javascript:|vbscript:|data:text\/html/i;

/**
 * Server-side content check: the bytes must carry the signature of the declared type. Text types must
 * be valid UTF-8 without NUL/control bytes and without active markup; binary signatures of executables
 * and archives are always refused.
 * @param {Uint8Array} bytes @param {string} mediaType
 * @returns {boolean}
 */
export function contentMatchesType(bytes, mediaType) {
  if (bytes.length === 0) return false;
  // Executables / archives / scripts are refused whatever is declared.
  if (startsWith(bytes, [0x4d, 0x5a]) || startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46]) || startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x23, 0x21])) return false;
  switch (mediaType) {
    case 'application/pdf': return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case 'image/png': return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg': return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case 'text/plain':
    case 'text/csv': {
      let s;
      try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return false; }
      if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u0008\u000B\u000E-\u001F\u007F]/.test(s)) return false;
      return !ACTIVE_MARKUP.test(s);
    }
    default: return false;
  }
}

/**
 * Strict canonical base64 decode (no whitespace, correct padding, re-encodes identically).
 * @param {string} s @returns {Buffer | null}
 */
function decodeBase64(s) {
  if (s.length % 4 !== 0 || !BASE64_PATTERN.test(s)) return null;
  const buf = Buffer.from(s, 'base64');
  return buf.toString('base64') === s ? buf : null;
}

/**
 * @typedef {{ code: string, status: number, message: string }} EvidenceError
 * @typedef {{ title: string, description: string | null, category: string, fileName: string, mediaType: string, content: Buffer,
 *   controlMappingId: string | null, assessmentEventId: string | null, submissionKey: string }} CreateEvidenceRequest
 */

/**
 * Validate POST /api/registry/systems/{id}/evidence. References (mapping, assessment) are checked by
 * the service against stored records; this checks shape, size, type and content signature.
 * @param {unknown} body
 * @returns {{ ok: true, value: CreateEvidenceRequest } | { ok: false, error: EvidenceError, fieldErrors: Record<string, string> }}
 */
export function validateCreateEvidenceRequest(body) {
  /** @type {Record<string, string>} */
  const errors = {};
  /** @param {EvidenceError} [error] */
  const fail = (error = E.INVALID_INPUT) => ({ ok: /** @type {const} */ (false), error, fieldErrors: errors });
  if (typeof body !== 'object' || body === null || Array.isArray(body)) { errors.form = 'The request body must be a JSON object.'; return fail(); }
  const b = /** @type {Record<string, unknown>} */ (body);
  rejectUnknownKeys(b, CREATE_KEYS, errors);
  const title = text(b.title, 'title', { min: EVIDENCE_TEXT_LIMITS.titleMin, max: EVIDENCE_TEXT_LIMITS.titleMax, multiline: false, required: true }, errors);
  const description = text(b.description, 'description', { min: 0, max: EVIDENCE_TEXT_LIMITS.descriptionMax, multiline: true, required: false }, errors);
  if (typeof b.category !== 'string' || !EVIDENCE_CATEGORIES.includes(b.category)) errors.category = 'Select an evidence category.';
  if (b.controlMappingId !== undefined && b.controlMappingId !== null && (typeof b.controlMappingId !== 'string' || !MAPPING_ID_PATTERN.test(b.controlMappingId))) errors.controlMappingId = 'The control mapping identifier is not valid.';
  if (b.assessmentEventId !== undefined && b.assessmentEventId !== null && (typeof b.assessmentEventId !== 'string' || !ASSESSMENT_EVENT_ID_PATTERN.test(b.assessmentEventId))) errors.assessmentEventId = 'The recorded assessment identifier is not valid.';
  if (typeof b.submissionKey !== 'string' || !SUBMISSION_KEY_PATTERN.test(b.submissionKey)) errors.submissionKey = 'Submission key must be a lowercase UUID.';
  const name = sanitizeFileName(b.fileName);
  if (!name.ok) errors.fileName = name.message;
  if (typeof b.declaredMediaType !== 'string' || b.declaredMediaType.length > 100) errors.declaredMediaType = 'The declared file type is required.';
  if (typeof b.contentBase64 !== 'string') errors.file = 'The file content is required.';
  if (Object.keys(errors).length) return fail();

  // Type: the declared media type must be supported and agree with the extension.
  const declared = String(b.declaredMediaType).toLowerCase();
  const byExt = fileTypeForExtension(/** @type {{ extension: string }} */ (name).extension);
  const byMedia = fileTypeFor(declared);
  if (!byExt || !byMedia) { errors.file = E.UNSUPPORTED_TYPE.message; return fail(E.UNSUPPORTED_TYPE); }
  if (byExt !== byMedia) { errors.file = 'The file extension does not match the declared file type.'; return fail(E.UNSUPPORTED_TYPE); }

  // Size before decoding, then strict decode.
  const encoded = /** @type {string} */ (b.contentBase64);
  if (encoded.length === 0) { errors.file = E.EMPTY_FILE.message; return fail(E.EMPTY_FILE); }
  if (encoded.length > EVIDENCE_MAX_BASE64_CHARS) { errors.file = E.FILE_TOO_LARGE.message; return fail(E.FILE_TOO_LARGE); }
  const content = decodeBase64(encoded);
  if (!content) { errors.file = 'The file content is not valid base64.'; return fail(); }
  if (content.length === 0) { errors.file = E.EMPTY_FILE.message; return fail(E.EMPTY_FILE); }
  if (content.length > EVIDENCE_MAX_FILE_BYTES) { errors.file = E.FILE_TOO_LARGE.message; return fail(E.FILE_TOO_LARGE); }
  if (!contentMatchesType(content, byMedia.mediaType)) { errors.file = E.CONTENT_MISMATCH.message; return fail(E.CONTENT_MISMATCH); }

  return {
    ok: true,
    value: {
      title: /** @type {string} */ (title), description: /** @type {string | null} */ (description), category: /** @type {string} */ (b.category),
      fileName: /** @type {{ fileName: string }} */ (name).fileName, mediaType: byMedia.mediaType, content,
      controlMappingId: /** @type {string | null} */ (b.controlMappingId ?? null), assessmentEventId: /** @type {string | null} */ (b.assessmentEventId ?? null),
      submissionKey: /** @type {string} */ (b.submissionKey),
    },
  };
}

/**
 * Validate PATCH /api/registry/systems/{id}/evidence/{evidenceId}: one administrative lifecycle change.
 * @param {unknown} body
 * @returns {{ ok: true, value: { status: 'WITHDRAWN' | 'SUPERSEDED', reason: string, supersededByEvidenceId: string | null, expectedRevision: number, submissionKey: string } }
 *   | { ok: false, error: EvidenceError, fieldErrors: Record<string, string> }}
 */
export function validateUpdateEvidenceRequest(body) {
  /** @type {Record<string, string>} */
  const errors = {};
  const fail = () => ({ ok: /** @type {const} */ (false), error: E.INVALID_INPUT, fieldErrors: errors });
  if (typeof body !== 'object' || body === null || Array.isArray(body)) { errors.form = 'The request body must be a JSON object.'; return fail(); }
  const b = /** @type {Record<string, unknown>} */ (body);
  rejectUnknownKeys(b, UPDATE_KEYS, errors);
  if (typeof b.status !== 'string' || !EVIDENCE_TARGET_STATUSES.includes(b.status)) errors.status = 'The new status must be Withdrawn or Superseded.';
  const reason = text(b.reason, 'reason', { min: EVIDENCE_TEXT_LIMITS.reasonMin, max: EVIDENCE_TEXT_LIMITS.reasonMax, multiline: true, required: true }, errors);
  const sup = b.supersededByEvidenceId;
  if (b.status === 'SUPERSEDED') {
    if (typeof sup !== 'string' || !EVIDENCE_ID_PATTERN.test(sup)) errors.supersededByEvidenceId = 'Select the evidence record that replaces this one.';
  } else if (sup !== undefined && sup !== null) errors.supersededByEvidenceId = 'A replacement can be recorded only when the status is Superseded.';
  if (!isRevision(b.expectedRevision)) errors.expectedRevision = 'The expected revision of the evidence record is required.';
  if (typeof b.submissionKey !== 'string' || !SUBMISSION_KEY_PATTERN.test(b.submissionKey)) errors.submissionKey = 'Submission key must be a lowercase UUID.';
  if (Object.keys(errors).length) return fail();
  return {
    ok: true,
    value: {
      status: /** @type {'WITHDRAWN' | 'SUPERSEDED'} */ (b.status), reason: /** @type {string} */ (reason),
      supersededByEvidenceId: b.status === 'SUPERSEDED' ? /** @type {string} */ (sup) : null,
      expectedRevision: /** @type {number} */ (b.expectedRevision), submissionKey: /** @type {string} */ (b.submissionKey),
    },
  };
}

/**
 * Validate POST …/evidence/{evidenceId}/integrity-checks.
 * @param {unknown} body
 * @returns {{ ok: true, value: { submissionKey: string } } | { ok: false, error: EvidenceError, fieldErrors: Record<string, string> }}
 */
export function validateIntegrityCheckRequest(body) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof body !== 'object' || body === null || Array.isArray(body)) { errors.form = 'The request body must be a JSON object.'; return { ok: false, error: E.INVALID_INPUT, fieldErrors: errors }; }
  const b = /** @type {Record<string, unknown>} */ (body);
  rejectUnknownKeys(b, CHECK_KEYS, errors);
  if (typeof b.submissionKey !== 'string' || !SUBMISSION_KEY_PATTERN.test(b.submissionKey)) errors.submissionKey = 'Submission key must be a lowercase UUID.';
  if (Object.keys(errors).length) return { ok: false, error: E.INVALID_INPUT, fieldErrors: errors };
  return { ok: true, value: { submissionKey: /** @type {string} */ (b.submissionKey) } };
}

/**
 * Validate the GET …/evidence/{evidenceId}/history query: only an optional `limit` (1..50).
 * @param {URLSearchParams} params
 * @returns {{ ok: true, limit: number } | { ok: false, error: EvidenceError }}
 */
export function validateEvidenceHistoryQuery(params) {
  const invalid = { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
  if ([...params.keys()].some((k) => k !== 'limit') || params.getAll('limit').length > 1) return invalid;
  const raw = params.get('limit');
  if (raw === null) return { ok: true, limit: EVIDENCE_HISTORY_LIMIT_DEFAULT };
  if (!/^[0-9]{1,3}$/.test(raw)) return invalid;
  const limit = Number(raw);
  if (limit < 1 || limit > EVIDENCE_HISTORY_LIMIT_MAX) return invalid;
  return { ok: true, limit };
}

/** `EVD-` + 16 hex digits of a random UUID, upper-cased. @param {() => string} generateUuid */
export const generateEvidenceId = (generateUuid) => 'EVD-' + generateUuid().replace(/-/g, '').slice(0, 16).toUpperCase();
/** `EVE-` + 16 hex digits of a random UUID, upper-cased. @param {() => string} generateUuid */
export const generateEvidenceEventId = (generateUuid) => 'EVE-' + generateUuid().replace(/-/g, '').slice(0, 16).toUpperCase();

const isIso = (/** @type {unknown} */ x) => typeof x === 'string' && ISO_UTC_PATTERN.test(x) && !Number.isNaN(Date.parse(x));
const safeText = (/** @type {unknown} */ x, /** @type {number} */ min, /** @type {number} */ max) => typeof x === 'string' && x.length >= min && x.length <= max && !FORBIDDEN_CHARS.test(x);

export const EVIDENCE_RECORD_KEYS = Object.freeze(['evidenceId', 'systemId', 'title', 'description', 'category', 'fileName', 'mediaType', 'sizeBytes', 'sha256',
  'controlMapping', 'assessmentContext', 'status', 'statusReason', 'statusChangedAt', 'supersededByEvidenceId', 'submittedAt', 'revision', 'source',
  'submittedBy', 'actorVerification']);
const EVENT_KEYS = ['eventId', 'evidenceId', 'systemId', 'eventType', 'previousStatus', 'newStatus', 'reason', 'supersededByEvidenceId', 'integrityResult',
  'computedSha256', 'recordedAt', 'resultingRevision', 'recordedBy', 'actorVerification'];

/** @param {unknown} c */
export const isMappingLink = (c) => c === null || (typeof c === 'object' && !Array.isArray(c) && Object.keys(c).length === 3
  && typeof (/** @type {any} */ (c)).mappingId === 'string' && MAPPING_ID_PATTERN.test(/** @type {any} */ (c).mappingId)
  && typeof (/** @type {any} */ (c)).controlId === 'string' && CONTROL_ID_PATTERN.test(/** @type {any} */ (c).controlId)
  && isRevision(/** @type {any} */ (c).mappingRevision));

/**
 * Exact-shape check of a stored evidence record (without derived view fields).
 * @param {unknown} value
 */
export function isEvidenceRecord(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = /** @type {Record<string, any>} */ (value);
  const keys = Object.keys(v);
  if (keys.length !== EVIDENCE_RECORD_KEYS.length || !EVIDENCE_RECORD_KEYS.every((k) => keys.includes(k))) return false;
  const T = EVIDENCE_TEXT_LIMITS;
  const type = typeof v.mediaType === 'string' ? fileTypeFor(v.mediaType) : null;
  const ext = typeof v.fileName === 'string' ? v.fileName.slice(v.fileName.lastIndexOf('.') + 1).toLowerCase() : '';
  return typeof v.evidenceId === 'string' && EVIDENCE_ID_PATTERN.test(v.evidenceId)
    && typeof v.systemId === 'string' && REGISTERED_ID_PATTERN.test(v.systemId)
    && safeText(v.title, T.titleMin, T.titleMax) && (v.description === null || safeText(v.description, 1, T.descriptionMax))
    && EVIDENCE_CATEGORIES.includes(v.category)
    && safeText(v.fileName, 3, T.fileNameMax) && type !== null && type.extensions.includes(ext)
    && Number.isSafeInteger(v.sizeBytes) && v.sizeBytes >= 1 && v.sizeBytes <= EVIDENCE_MAX_FILE_BYTES
    && typeof v.sha256 === 'string' && SHA256_PATTERN.test(v.sha256)
    && isMappingLink(v.controlMapping) && isAssessmentContext(v.assessmentContext)
    && EVIDENCE_STATUSES.includes(v.status)
    && (v.status === 'SUBMITTED'
      ? v.statusReason === null && v.statusChangedAt === null && v.supersededByEvidenceId === null
      : safeText(v.statusReason, T.reasonMin, T.reasonMax) && isIso(v.statusChangedAt)
        && (v.status === 'SUPERSEDED' ? typeof v.supersededByEvidenceId === 'string' && EVIDENCE_ID_PATTERN.test(v.supersededByEvidenceId) && v.supersededByEvidenceId !== v.evidenceId : v.supersededByEvidenceId === null))
    && isIso(v.submittedAt) && isRevision(v.revision) && (v.status === 'SUBMITTED' ? true : v.revision >= 2)
    && v.source === EVIDENCE_SOURCE && v.submittedBy === null && v.actorVerification === 'unverified';
}

/**
 * Exact-shape check of a stored evidence history event.
 * @param {unknown} value
 */
export function isEvidenceEventRecord(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = /** @type {Record<string, any>} */ (value);
  const keys = Object.keys(v);
  if (keys.length !== EVENT_KEYS.length || !EVENT_KEYS.every((k) => keys.includes(k))) return false;
  const base = typeof v.eventId === 'string' && EVIDENCE_EVENT_ID_PATTERN.test(v.eventId)
    && typeof v.evidenceId === 'string' && EVIDENCE_ID_PATTERN.test(v.evidenceId)
    && typeof v.systemId === 'string' && REGISTERED_ID_PATTERN.test(v.systemId)
    && EVIDENCE_EVENT_TYPES.includes(v.eventType) && isIso(v.recordedAt) && isRevision(v.resultingRevision)
    && v.recordedBy === null && v.actorVerification === 'unverified';
  if (!base) return false;
  const T = EVIDENCE_TEXT_LIMITS;
  switch (v.eventType) {
    case 'SUBMITTED':
      return v.previousStatus === null && v.newStatus === 'SUBMITTED' && v.reason === null && v.supersededByEvidenceId === null
        && v.integrityResult === null && v.computedSha256 === null && v.resultingRevision === 1;
    case 'WITHDRAWN':
    case 'SUPERSEDED':
      return v.previousStatus === 'SUBMITTED' && v.newStatus === v.eventType && safeText(v.reason, T.reasonMin, T.reasonMax)
        && (v.eventType === 'SUPERSEDED' ? typeof v.supersededByEvidenceId === 'string' && EVIDENCE_ID_PATTERN.test(v.supersededByEvidenceId) : v.supersededByEvidenceId === null)
        && v.integrityResult === null && v.computedSha256 === null && v.resultingRevision >= 2;
    case 'INTEGRITY_CHECKED':
      return v.previousStatus === null && v.newStatus === null && v.reason === null && v.supersededByEvidenceId === null
        && INTEGRITY_RESULTS.includes(v.integrityResult)
        && (v.integrityResult === 'ARTIFACT_MISSING' ? v.computedSha256 === null : typeof v.computedSha256 === 'string' && SHA256_PATTERN.test(v.computedSha256));
    default: return false;
  }
}

/**
 * Compare stored bytes with the recorded digest/size.
 * @param {{ sha256: string, sizeBytes: number }} record @param {Uint8Array | null} content @param {(b: Uint8Array) => string} sha256Hex
 * @returns {{ result: 'MATCHED' | 'MISMATCH' | 'ARTIFACT_MISSING', computedSha256: string | null, actualSizeBytes: number | null }}
 */
export function compareIntegrity(record, content, sha256Hex) {
  if (content === null) return { result: 'ARTIFACT_MISSING', computedSha256: null, actualSizeBytes: null };
  const computed = sha256Hex(content);
  const ok = computed === record.sha256 && content.length === record.sizeBytes;
  return { result: ok ? 'MATCHED' : 'MISMATCH', computedSha256: computed, actualSizeBytes: content.length };
}

/**
 * RFC 6266 Content-Disposition for a download: always `attachment`, an ASCII fallback with unsafe
 * characters replaced, and the UTF-8 name percent-encoded.
 * @param {string} fileName
 */
export function attachmentDisposition(fileName) {
  const ascii = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_');
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
