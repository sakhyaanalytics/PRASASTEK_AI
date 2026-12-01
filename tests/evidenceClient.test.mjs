import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  evidencePath, evidenceItemPath, evidenceDownloadPath, integrityCheckPath, evidenceHistoryPath, EVIDENCE_STATUS_PATH, isEvidenceRecord, isEvidenceListResponse,
  classifyEvidenceListOutcome, classifyEvidenceHistoryOutcome, classifyEvidenceSaveOutcome, classifyIntegrityOutcome, classifyEvidenceStatusOutcome,
  validateEvidenceDraft, validateLifecycleDraft, mediaTypeForFileName, bytesToBase64, sha256Hex, downloadEvidence, evidenceCounts, evidenceByMapping,
  toSubmitRequest, integrityLabel, statusLabel, STATUS_LABELS, INTEGRITY_LABELS, INTEGRITY_EXPLANATION, MAX_FILE_BYTES, formatBytes, ACCEPT_ATTRIBUTE,
} from '../src/evidenceClient.mjs';

// QUICKWIN-14 — evidence client: exact-shape validation of every server response, honest labels,
// upload encoding/digest helpers, binary download with attachment enforcement, factual counts.

const SYS = 'AIS-0123456789AB';
const rec = (over = {}) => ({
  evidenceId: 'EVD-0123456789ABCDEF', systemId: SYS, title: 'Model card', description: null, category: 'MODEL_EVALUATION', fileName: 'card.pdf', mediaType: 'application/pdf',
  sizeBytes: 120, sha256: 'a'.repeat(64), controlMapping: null, assessmentContext: null, status: 'SUBMITTED', statusReason: null, statusChangedAt: null,
  supersededByEvidenceId: null, submittedAt: '2026-12-01T10:00:00.000Z', revision: 1, source: 'LOCAL_USER_SUBMISSION', submittedBy: null, actorVerification: 'unverified',
  latestIntegrityCheck: null, validationStatus: 'NOT_VALIDATED', ...over,
});
const event = (over = {}) => ({ eventId: 'EVE-0123456789ABCDEF', evidenceId: 'EVD-0123456789ABCDEF', systemId: SYS, eventType: 'SUBMITTED', previousStatus: null, newStatus: 'SUBMITTED', reason: null, supersededByEvidenceId: null, integrityResult: null, computedSha256: null, recordedAt: '2026-12-01T10:00:00.000Z', resultingRevision: 1, recordedBy: null, actorVerification: 'unverified', ...over });
const list = (records = [rec()]) => ({ systemId: SYS, system: { id: SYS, name: 'S', lifecycleStage: 'PLANNING' }, latestAssessment: { available: true, assessment: null }, records, total: records.length, limits: { maxFileBytes: MAX_FILE_BYTES, fileTypes: [], malwareScanning: false, contentValidation: false }, provenance: {}, integrity: { unreadableRecords: 0 } });
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });
const http = (status, data) => ({ ok: false, kind: 'http', status, data });

test('paths are encoded and nested under the registered system', () => {
  assert.equal(evidencePath('AIS-1/../x'), '/registry/systems/AIS-1%2F..%2Fx/evidence');
  assert.equal(evidenceItemPath(SYS, 'EVD-1'), `/registry/systems/${SYS}/evidence/EVD-1`);
  assert.equal(evidenceHistoryPath(SYS, 'EVD-1'), `/registry/systems/${SYS}/evidence/EVD-1/history`);
  assert.equal(evidenceDownloadPath(SYS, 'EVD-1'), `/registry/systems/${SYS}/evidence/EVD-1/download`);
  assert.equal(integrityCheckPath(SYS, 'EVD-1'), `/registry/systems/${SYS}/evidence/EVD-1/integrity-checks`);
  assert.equal(EVIDENCE_STATUS_PATH, '/registry/systems/evidence-status');
  assert.match(ACCEPT_ATTRIBUTE, /application\/pdf/); assert.doesNotMatch(ACCEPT_ATTRIBUTE, /svg|html/);
});

test('record validation rejects forged verification, approval, actors and inconsistent supersession', () => {
  assert.equal(isEvidenceRecord(rec(), SYS), true);
  for (const over of [{ status: 'VERIFIED' }, { validationStatus: 'VALIDATED' }, { submittedBy: 'alice' }, { actorVerification: 'verified' }, { systemId: 'AIS-FFFFFFFFFFFF' }, { sha256: 'xyz' }, { mediaType: 'text/html' }, { status: 'SUPERSEDED' }, { approved: true }, { latestIntegrityCheck: { eventId: 'EVE-0123456789ABCDEF', result: 'VERIFIED', checkedAt: '2026-12-01T10:00:00.000Z' } }]) {
    assert.equal(isEvidenceRecord(rec(over), SYS), false, JSON.stringify(over));
  }
  assert.equal(isEvidenceRecord(rec({ status: 'SUPERSEDED', supersededByEvidenceId: 'EVD-FEDCBA9876543210', statusReason: 'Replaced', statusChangedAt: '2026-12-01T11:00:00.000Z', revision: 2 }), SYS), true);
  assert.equal(isEvidenceListResponse(list(), SYS), true);
  assert.equal(isEvidenceListResponse({ ...list(), systemId: 'AIS-FFFFFFFFFFFF' }, SYS), false);
  assert.equal(isEvidenceListResponse(list([rec(), rec()]), SYS), false, 'duplicate ids');
});

test('read outcomes: a valid shape is shown; anything else is an error and nothing is displayed', () => {
  assert.equal(classifyEvidenceListOutcome(ok(list()), SYS).ok, true);
  const bad = classifyEvidenceListOutcome(ok({ records: 'x' }), SYS);
  assert.equal(bad.ok, false); assert.match(bad.message, /unexpected shape/);
  assert.equal(classifyEvidenceListOutcome({ ok: false, kind: 'network', error: 'x' }, SYS).reason, 'network');
  assert.equal(classifyEvidenceListOutcome(http(403, { error: 'Synthetic fixture systems are read-only.' }), SYS).message, 'Synthetic fixture systems are read-only.');
  assert.equal(classifyEvidenceListOutcome(http(503, {}), SYS).reason, 'unavailable');
  const hist = { systemId: SYS, record: rec(), latestAssessment: { available: true, assessment: null }, events: [event()], page: { limit: 20, returned: 1, total: 1 }, provenance: {}, integrity: { unreadableRecords: 0 } };
  assert.equal(classifyEvidenceHistoryOutcome(ok(hist), SYS, 'EVD-0123456789ABCDEF').ok, true);
  assert.equal(classifyEvidenceHistoryOutcome(ok({ ...hist, events: [event({ eventType: 'APPROVED' })] }), SYS, 'EVD-0123456789ABCDEF').ok, false);
  const status = { statuses: [{ systemId: SYS, total: 2, submitted: 1, superseded: 0, withdrawn: 1, linkedToMappings: 1, controlsWithEvidence: 1, integrityMatched: 1, integrityFailed: 0, integrityNotChecked: 1 }], provenance: {}, integrity: { unreadableRecords: 0 } };
  assert.equal(classifyEvidenceStatusOutcome(ok(status)).ok, true);
  assert.equal(classifyEvidenceStatusOutcome(ok({ ...status, statuses: [{ ...status.statuses[0], integrityMatched: 2 }] })).ok, false, 'inconsistent counts are refused');
});

test('save and integrity outcomes: success only with a valid stored record; a "matched" result must really match', () => {
  assert.equal(classifyEvidenceSaveOutcome({ ...ok({ record: rec(), event: event(), replayed: false }), status: 201 }, SYS).ok, true);
  assert.equal(classifyEvidenceSaveOutcome(ok({ record: rec({ status: 'VERIFIED' }), event: event(), replayed: false }), SYS).ok, false);
  assert.deepEqual(classifyEvidenceSaveOutcome(http(413, { error: 'Too big', code: 'EVIDENCE_FILE_TOO_LARGE' }), SYS).fieldErrors, { file: 'Too big' });
  assert.equal(classifyEvidenceSaveOutcome(http(415, { error: 'Unsupported', code: 'EVIDENCE_UNSUPPORTED_TYPE', fieldErrors: { file: 'Unsupported' } }), SYS).reason, 'unsupported');
  assert.equal(classifyEvidenceSaveOutcome(http(409, { code: 'EVIDENCE_STALE_REVISION' }), SYS).reason, 'stale');
  assert.equal(classifyEvidenceSaveOutcome(http(400, { error: 'Bad', fieldErrors: { title: 'Required' } }), SYS).fieldErrors.title, 'Required');
  assert.equal(classifyEvidenceSaveOutcome({ ok: false, kind: 'network', error: 'down' }, SYS).reason, 'network');
  const ev = event({ eventType: 'INTEGRITY_CHECKED', previousStatus: null, newStatus: null, integrityResult: 'MATCHED', computedSha256: 'a'.repeat(64) });
  const integrity = { evidenceId: 'EVD-0123456789ABCDEF', result: 'MATCHED', recordedSha256: 'a'.repeat(64), computedSha256: 'a'.repeat(64), recordedSizeBytes: 120, actualSizeBytes: 120, checkedAt: '2026-12-01T10:00:00.000Z', meaning: 'm' };
  const good = classifyIntegrityOutcome(ok({ record: rec(), event: ev, integrity, replayed: false }), SYS, 'EVD-0123456789ABCDEF');
  assert.equal(good.ok, true);
  const lying = classifyIntegrityOutcome(ok({ record: rec(), event: ev, integrity: { ...integrity, computedSha256: 'b'.repeat(64) } }), SYS, 'EVD-0123456789ABCDEF');
  assert.equal(lying.ok, false, 'MATCHED with differing digests is never shown as matched');
});

test('client-side draft checks: required fields, empty, oversized and unsupported files', () => {
  const d = { title: 'Model card', description: '', category: 'OTHER' };
  assert.deepEqual(validateEvidenceDraft(d, { name: 'a.pdf', size: 10 }), {});
  assert.ok(validateEvidenceDraft(d, null).file);
  assert.match(validateEvidenceDraft(d, { name: 'a.pdf', size: 0 }).file, /empty/);
  assert.match(validateEvidenceDraft(d, { name: 'a.pdf', size: MAX_FILE_BYTES + 1 }).file, /limit is 5 MiB/);
  assert.match(validateEvidenceDraft(d, { name: 'page.html', size: 10 }).file, /not supported/);
  assert.match(validateEvidenceDraft(d, { name: 'logo.svg', size: 10 }).file, /not supported/);
  assert.ok(validateEvidenceDraft({ ...d, title: 'ab' }, { name: 'a.pdf', size: 1 }).title);
  assert.ok(validateEvidenceDraft({ ...d, category: '' }, { name: 'a.pdf', size: 1 }).category);
  assert.equal(mediaTypeForFileName('Photo.JPEG'), 'image/jpeg'); assert.equal(mediaTypeForFileName('data.csv'), 'text/csv'); assert.equal(mediaTypeForFileName('.pdf'), null); assert.equal(mediaTypeForFileName('x.exe'), null);
  assert.deepEqual(validateLifecycleDraft('WITHDRAWN', 'Wrong file uploaded'), {});
  assert.ok(validateLifecycleDraft('SUPERSEDED', 'Replaced by v2').supersededByEvidenceId);
  assert.ok(validateLifecycleDraft('VERIFIED', 'Looks good').status);
  assert.ok(validateLifecycleDraft('WITHDRAWN', 'x').reason);
  const req = toSubmitRequest({ title: 'T', description: '   ', category: 'OTHER', controlMappingId: '', assessmentEventId: '' }, { fileName: 'a.pdf', mediaType: 'application/pdf', contentBase64: 'JVBERi0=' }, 'k');
  assert.deepEqual(req, { title: 'T', description: null, category: 'OTHER', fileName: 'a.pdf', declaredMediaType: 'application/pdf', contentBase64: 'JVBERi0=', controlMappingId: null, assessmentEventId: null, submissionKey: 'k' });
});

test('encoding and digest helpers round-trip real bytes', async () => {
  const bytes = new Uint8Array(200_000).map((_, i) => (i * 31) % 256);
  assert.equal(bytesToBase64(bytes), Buffer.from(bytes).toString('base64'));
  assert.equal(await sha256Hex(bytes), createHash('sha256').update(bytes).digest('hex'));
  assert.equal(formatBytes(512), '512 B'); assert.equal(formatBytes(2048), '2.0 KiB'); assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MiB');
});

test('download: original bytes only from an attachment response; integrity refusals and network errors are reported', async () => {
  const bytes = Buffer.from('%PDF-1.4 synthetic');
  const resp = (status, body, headers = {}) => new Response(body, { status, headers });
  const good = await downloadEvidence('/x', { apiBaseUrl: '', fetch: async (u, init) => { assert.equal(u, '/api/x'); assert.equal(init.method, 'GET'); return resp(200, bytes, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="a.pdf"', 'X-Evidence-Sha256': 'a'.repeat(64) }); } });
  assert.equal(good.ok, true); assert.ok(Buffer.from(good.bytes).equals(bytes)); assert.equal(good.mediaType, 'application/pdf'); assert.equal(good.recordedSha256, 'a'.repeat(64));
  const inline = await downloadEvidence('/x', { apiBaseUrl: '', fetch: async () => resp(200, bytes, { 'Content-Disposition': 'inline' }) });
  assert.equal(inline.ok, false); assert.equal(inline.reason, 'invalid');
  const mismatch = await downloadEvidence('/x', { apiBaseUrl: '', fetch: async () => resp(409, JSON.stringify({ error: 'The stored artifact does not match its recorded SHA-256 digest.' })) });
  assert.equal(mismatch.reason, 'integrity'); assert.match(mismatch.message, /does not match/);
  const down = await downloadEvidence('/x', { apiBaseUrl: '', fetch: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal(down.reason, 'network');
});

test('labels and counts are honest: no "Verified" wording; counts are factual', () => {
  assert.equal(integrityLabel(null), 'Integrity not checked');
  assert.equal(integrityLabel({ result: 'MATCHED' }), 'File integrity matched');
  assert.equal(integrityLabel({ result: 'MISMATCH' }), 'Integrity mismatch');
  for (const l of [...Object.values(STATUS_LABELS), ...Object.values(INTEGRITY_LABELS)]) assert.doesNotMatch(l, /verified|approved|compliant|effective/i);
  assert.match(INTEGRITY_EXPLANATION, /does not establish/);
  assert.equal(statusLabel('WITHDRAWN'), 'Withdrawn');
  const link = { mappingId: 'CMP-0123456789ABCDEF', controlId: 'GC-HUM-01', mappingRevision: 1 };
  const chk = (result) => ({ eventId: 'EVE-0123456789ABCDEF', result, checkedAt: '2026-12-01T10:00:00.000Z' });
  const records = [rec({ controlMapping: link, latestIntegrityCheck: chk('MATCHED') }), rec({ evidenceId: 'EVD-1111111111111111', latestIntegrityCheck: chk('MISMATCH') }), rec({ evidenceId: 'EVD-2222222222222222', status: 'WITHDRAWN', controlMapping: link })];
  assert.deepEqual(evidenceCounts(records), { total: 3, submitted: 2, withdrawn: 1, superseded: 0, linked: 2, matched: 1, failed: 1, notChecked: 1, attention: 1 });
  assert.equal(evidenceCounts(records, new Set([link.mappingId])).attention, 2, 'submitted evidence linked to a mapping that needs review');
  assert.deepEqual([...evidenceByMapping(records)], [[link.mappingId, 1]], 'only Submitted evidence counts per mapping');
});
