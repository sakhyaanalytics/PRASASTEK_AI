import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  validateCreateEvidenceRequest, validateUpdateEvidenceRequest, validateIntegrityCheckRequest, validateEvidenceHistoryQuery, sanitizeFileName,
  contentMatchesType, attachmentDisposition, compareIntegrity, isEvidenceRecord, isEvidenceEventRecord, EVIDENCE_ERROR_CATALOG as E,
  EVIDENCE_MAX_FILE_BYTES, EVIDENCE_MAX_BASE64_CHARS, EVIDENCE_MAX_REQUEST_BYTES, EVIDENCE_STATUSES, EVIDENCE_PROVENANCE, INTEGRITY_MEANING,
} from '../server/contracts/evidenceContract.mjs';

// QUICKWIN-14 — evidence contract: strict request validation, server-side type detection, safe
// display names, exact-shape records and honest wording (no verified/approved/compliant states).

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]);
const body = (over = {}) => ({ title: 'Model card v2', category: 'MODEL_EVALUATION', fileName: 'model-card.pdf', declaredMediaType: 'application/pdf', contentBase64: PDF.toString('base64'), submissionKey: randomUUID(), ...over });

test('valid submissions of every supported type are accepted; values are normalized and the media type is server-decided', () => {
  const cases = [
    ['card.pdf', 'application/pdf', PDF], ['shot.png', 'image/png', PNG], ['photo.jpg', 'image/jpeg', JPG], ['photo.JPEG', 'image/jpeg', JPG],
    ['notes.txt', 'text/plain', Buffer.from('Plain synthetic notes\n')], ['data.csv', 'TEXT/CSV', Buffer.from('a,b\n1,2\n')],
  ];
  for (const [fileName, declaredMediaType, bytes] of cases) {
    const v = validateCreateEvidenceRequest(body({ fileName, declaredMediaType, contentBase64: bytes.toString('base64'), title: '  Model   card  ', description: ' line one \r\nline two ' }));
    assert.equal(v.ok, true, `${fileName}: ${JSON.stringify(v)}`);
    assert.equal(v.value.title, 'Model card');
    assert.equal(v.value.description, 'line one\nline two');
    assert.equal(v.value.mediaType, declaredMediaType.toLowerCase());
    assert.ok(v.value.content.equals(bytes));
    assert.equal(v.value.controlMappingId, null); assert.equal(v.value.assessmentEventId, null);
  }
});

test('unsupported, active and mismatched types are refused (415); content is checked, not the declaration', () => {
  const r = (over) => validateCreateEvidenceRequest(body(over));
  for (const [fileName, declaredMediaType] of [['page.html', 'text/html'], ['logo.svg', 'image/svg+xml'], ['run.exe', 'application/octet-stream'], ['x.js', 'text/javascript'], ['a.zip', 'application/zip']]) {
    const v = r({ fileName, declaredMediaType });
    assert.equal(v.ok, false); assert.equal(v.error, E.UNSUPPORTED_TYPE, fileName);
  }
  assert.equal(r({ fileName: 'card.png' }).error, E.UNSUPPORTED_TYPE, 'extension disagrees with the declared type');
  assert.equal(r({ fileName: 'card.pdf', contentBase64: PNG.toString('base64') }).error, E.CONTENT_MISMATCH, 'PNG bytes declared as PDF');
  const html = Buffer.from('<!DOCTYPE html><script>alert(1)</script>');
  assert.equal(r({ fileName: 'notes.txt', declaredMediaType: 'text/plain', contentBase64: html.toString('base64') }).error, E.CONTENT_MISMATCH, 'HTML disguised as text');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>');
  assert.equal(r({ fileName: 'notes.txt', declaredMediaType: 'text/plain', contentBase64: svg.toString('base64') }).error, E.CONTENT_MISMATCH, 'SVG disguised as text');
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(30)]);
  assert.equal(r({ fileName: 'notes.txt', declaredMediaType: 'text/plain', contentBase64: exe.toString('base64') }).error, E.CONTENT_MISMATCH, 'executable disguised as text');
  assert.equal(r({ fileName: 'x.pdf', contentBase64: Buffer.concat([Buffer.from('%PDF-'), exe]).toString('base64') }).ok, true, 'a PDF signature is what is checked; content is not interpreted');
  assert.equal(contentMatchesType(Buffer.from([0xc3, 0x28]), 'text/plain'), false, 'invalid UTF-8');
  assert.equal(contentMatchesType(Buffer.from('a\u0000b'), 'text/csv'), false, 'NUL byte in text');
  assert.equal(contentMatchesType(Buffer.from('#!/bin/sh\necho'), 'text/plain'), false, 'shebang script');
});

test('empty, oversized and malformed content are refused with distinct errors before any decoding beyond the bound', () => {
  assert.equal(validateCreateEvidenceRequest(body({ contentBase64: '' })).error, E.EMPTY_FILE);
  const tooBig = 'A'.repeat(EVIDENCE_MAX_BASE64_CHARS + 4);
  assert.equal(validateCreateEvidenceRequest(body({ contentBase64: tooBig })).error, E.FILE_TOO_LARGE);
  const justOver = Buffer.alloc(EVIDENCE_MAX_FILE_BYTES + 1, 0x41); justOver.write('%PDF-');
  assert.equal(validateCreateEvidenceRequest(body({ contentBase64: justOver.toString('base64') })).error, E.FILE_TOO_LARGE);
  const atLimit = Buffer.alloc(EVIDENCE_MAX_FILE_BYTES, 0x41); atLimit.write('%PDF-');
  assert.equal(validateCreateEvidenceRequest(body({ contentBase64: atLimit.toString('base64') })).ok, true, 'exactly 5 MiB is accepted');
  for (const bad of ['not base64!', 'QUJD\nREVG', 'QUJ', 'QUJ=', '====']) assert.equal(validateCreateEvidenceRequest(body({ contentBase64: bad })).error, E.INVALID_INPUT, bad);
  assert.ok(EVIDENCE_MAX_REQUEST_BYTES > EVIDENCE_MAX_BASE64_CHARS && EVIDENCE_MAX_REQUEST_BYTES < 8 * 1024 * 1024);
});

test('file names: directory parts are discarded, unsafe characters replaced, names without a usable extension refused', () => {
  assert.deepEqual(sanitizeFileName('../../etc/passwd.txt'), { ok: true, fileName: 'passwd.txt', extension: 'txt' });
  assert.deepEqual(sanitizeFileName('C:\\Windows\\System32\\evil.pdf'), { ok: true, fileName: 'evil.pdf', extension: 'pdf' });
  assert.equal(sanitizeFileName('a<b>:"|?*.pdf').fileName, 'a_b______.pdf');
  assert.equal(sanitizeFileName('Résumé report.PDF').fileName, 'Résumé report.PDF');
  assert.equal(sanitizeFileName('...hidden.txt').fileName, 'hidden.txt');
  for (const bad of ['', '..', '../', 'noext', '.pdf', 'x'.repeat(200) + '.pdf', 'a\u0000.pdf', 'a\u202e.pdf', 42, null]) assert.equal(sanitizeFileName(bad).ok, false, String(bad));
  const v = validateCreateEvidenceRequest(body({ fileName: '../../../../tmp/x.pdf' }));
  assert.equal(v.ok, true); assert.equal(v.value.fileName, 'x.pdf');
});

test('server-decided and unknown fields are refused; forged verification/approval/actor/hash cannot be supplied', () => {
  for (const k of ['evidenceId', 'sha256', 'sizeBytes', 'submittedAt', 'status', 'verified', 'verificationStatus', 'approved', 'submittedBy', 'actorVerification', 'authorizationStatus', 'integrityResult', 'controlId', 'assessmentContext', 'mediaType', 'compliant', 'effectiveness']) {
    const v = validateCreateEvidenceRequest(body({ [k]: 'x' }));
    assert.equal(v.ok, false, k);
    assert.ok(v.fieldErrors.serverDecided || v.fieldErrors.form, k);
  }
  assert.ok(validateCreateEvidenceRequest(body({ status: 'VERIFIED' })).fieldErrors.form, 'status is not a create field');
  assert.ok(validateCreateEvidenceRequest(body({ bogus: 1 })).fieldErrors.form);
  for (const bad of [null, [], 'x', 5]) assert.equal(validateCreateEvidenceRequest(bad).ok, false);
});

test('required fields, categories and references are validated', () => {
  const r = (over) => validateCreateEvidenceRequest(body(over));
  assert.ok(r({ title: '  ' }).fieldErrors.title); assert.ok(r({ title: 'ab' }).fieldErrors.title); assert.ok(r({ title: 'x'.repeat(151) }).fieldErrors.title);
  assert.ok(r({ category: 'VERIFIED' }).fieldErrors.category);
  assert.ok(r({ description: 'x'.repeat(1001) }).fieldErrors.description);
  assert.ok(r({ title: 'bad\u0007title' }).fieldErrors.title);
  assert.ok(r({ controlMappingId: 'CMP-123' }).fieldErrors.controlMappingId);
  assert.ok(r({ assessmentEventId: 'gae_bad' }).fieldErrors.assessmentEventId);
  assert.ok(r({ submissionKey: 'not-a-uuid' }).fieldErrors.submissionKey);
  const ok = r({ controlMappingId: 'CMP-0123456789ABCDEF', assessmentEventId: 'gae_00000000-0000-4000-8000-000000000001' });
  assert.equal(ok.ok, true); assert.equal(ok.value.controlMappingId, 'CMP-0123456789ABCDEF');
});

test('lifecycle updates: only Withdrawn/Superseded with a reason, revision and (for Superseded) a replacement', () => {
  const u = (over = {}) => validateUpdateEvidenceRequest({ status: 'WITHDRAWN', reason: 'Uploaded the wrong file', expectedRevision: 1, submissionKey: randomUUID(), ...over });
  assert.equal(u().ok, true);
  for (const s of ['SUBMITTED', 'VERIFIED', 'APPROVED', 'COMPLIANT', 'EFFECTIVE', 'DELETED']) assert.ok(u({ status: s }).fieldErrors.status, s);
  assert.ok(u({ reason: 'x' }).fieldErrors.reason); assert.ok(u({ reason: undefined }).fieldErrors.reason);
  assert.ok(u({ expectedRevision: 0 }).fieldErrors.expectedRevision);
  assert.ok(u({ status: 'SUPERSEDED' }).fieldErrors.supersededByEvidenceId);
  assert.ok(u({ supersededByEvidenceId: 'EVD-0123456789ABCDEF' }).fieldErrors.supersededByEvidenceId, 'replacement only with Superseded');
  assert.equal(u({ status: 'SUPERSEDED', supersededByEvidenceId: 'EVD-0123456789ABCDEF' }).ok, true);
  assert.ok(u({ title: 'new' }).fieldErrors.form, 'metadata cannot be rewritten through PATCH');
  assert.ok(u({ verified: true }).fieldErrors.serverDecided);
  assert.equal(validateIntegrityCheckRequest({ submissionKey: randomUUID() }).ok, true);
  assert.equal(validateIntegrityCheckRequest({ submissionKey: randomUUID(), integrityResult: 'MATCHED' }).ok, false);
  assert.equal(validateEvidenceHistoryQuery(new URLSearchParams('limit=50')).ok, true);
  for (const q of ['limit=0', 'limit=51', 'limit=x', 'x=1', 'limit=1&limit=2']) assert.equal(validateEvidenceHistoryQuery(new URLSearchParams(q)).ok, false, q);
});

test('integrity comparison, attachment disposition and honest wording', () => {
  const sha = (b) => (b.length === 3 ? 'a'.repeat(64) : 'b'.repeat(64));
  assert.equal(compareIntegrity({ sha256: 'a'.repeat(64), sizeBytes: 3 }, Buffer.from('abc'), sha).result, 'MATCHED');
  assert.equal(compareIntegrity({ sha256: 'a'.repeat(64), sizeBytes: 3 }, Buffer.from('abcd'), sha).result, 'MISMATCH');
  assert.deepEqual(compareIntegrity({ sha256: 'a'.repeat(64), sizeBytes: 3 }, null, sha), { result: 'ARTIFACT_MISSING', computedSha256: null, actualSizeBytes: null });
  assert.equal(attachmentDisposition('Résumé "q";.pdf'), `attachment; filename="R_sum_ _q__.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%22q%22%3B.pdf`);
  assert.deepEqual([...EVIDENCE_STATUSES], ['SUBMITTED', 'SUPERSEDED', 'WITHDRAWN']);
  for (const t of [EVIDENCE_PROVENANCE.limitations, INTEGRITY_MEANING]) {
    assert.match(t, /authenticity/); assert.match(t, /compliance/); assert.match(t, /malware/);
  }
  assert.match(EVIDENCE_PROVENANCE.limitations, /No malware scanning/);
});

test('record and event shape checks reject forged verification states and inconsistent lifecycle fields', () => {
  const rec = {
    evidenceId: 'EVD-0123456789ABCDEF', systemId: 'AIS-0123456789AB', title: 'Model card', description: null, category: 'OTHER', fileName: 'a.pdf', mediaType: 'application/pdf',
    sizeBytes: 10, sha256: 'a'.repeat(64), controlMapping: null, assessmentContext: null, status: 'SUBMITTED', statusReason: null, statusChangedAt: null,
    supersededByEvidenceId: null, submittedAt: '2026-12-01T10:00:00.000Z', revision: 1, source: 'LOCAL_USER_SUBMISSION', submittedBy: null, actorVerification: 'unverified',
  };
  assert.equal(isEvidenceRecord(rec), true);
  for (const [k, v] of [['status', 'VERIFIED'], ['submittedBy', 'alice'], ['actorVerification', 'verified'], ['fileName', 'a.png'], ['sizeBytes', 0], ['statusReason', 'x'], ['source', 'CONNECTOR']]) assert.equal(isEvidenceRecord({ ...rec, [k]: v }), false, k);
  assert.equal(isEvidenceRecord({ ...rec, verified: true }), false, 'extra keys');
  const ev = { eventId: 'EVE-0123456789ABCDEF', evidenceId: rec.evidenceId, systemId: rec.systemId, eventType: 'INTEGRITY_CHECKED', previousStatus: null, newStatus: null, reason: null, supersededByEvidenceId: null, integrityResult: 'MATCHED', computedSha256: 'a'.repeat(64), recordedAt: rec.submittedAt, resultingRevision: 1, recordedBy: null, actorVerification: 'unverified' };
  assert.equal(isEvidenceEventRecord(ev), true);
  assert.equal(isEvidenceEventRecord({ ...ev, integrityResult: 'VERIFIED' }), false);
  assert.equal(isEvidenceEventRecord({ ...ev, eventType: 'APPROVED' }), false);
});
