import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-14 — evidence submission & management over HTTP against the real server process: every new
// route and method, safe download headers, request/file bounds, references, lifecycle, integrity
// detection, preservation of risk/mapping/authorization, the local-only boundary and a hard process
// kill + restart against the same (temporary) database files.

const children = new Set();
async function start(env) {
  const port = 44000 + Math.floor(Math.random() * 1500);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, ...env, PORT: String(port) } });
  children.add(child);
  child.on('exit', () => children.delete(child));
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) return { base, child, port }; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  throw new Error('API startup timed out');
}
async function stop(child, signal) { if (child.exitCode !== null || child.signalCode !== null) return; const exited = once(child, 'exit'); child.kill(signal); await exited; }
test.after(async () => { for (const c of [...children]) await stop(c); });
const call = async (base, p, body, { method, headers = {} } = {}) => {
  const r = await fetch(base + p, { method: method ?? (body !== undefined ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch { /* not json */ }
  return { status: r.status, body: json, text: buf.toString('utf8'), bytes: buf, headers: r.headers };
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const REG = '/registry/systems';
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData|\.local-data/;
const input = (over = {}) => ({ name: 'Claims Summariser LLM', purpose: 'Summarises synthetic insurance claims for adjusters', owner: 'Claims Operations', systemType: 'GENERATIVE_AI_LLM', domain: 'Insurance', lifecycleStage: 'PLANNING', ...over });
async function registered(base, over) { const r = await call(base, REG, input(over)); assert.equal(r.status, 201, r.text); return r.body.record; }
const evs = (id) => `${REG}/${id}/evidence`;
const evPath = (id, e, sub) => `${evs(id)}/${e}${sub ? '/' + sub : ''}`;
const PDF = Buffer.from('%PDF-1.4\n% synthetic evidence\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const TXT = Buffer.from('Synthetic human-oversight procedure, version 1.\nReviewers sign off every adjuster summary.\n');
const upload = (over = {}, bytes = PDF) => ({ title: 'Human oversight procedure', category: 'HUMAN_OVERSIGHT', fileName: 'oversight.pdf', declaredMediaType: 'application/pdf', contentBase64: bytes.toString('base64'), submissionKey: randomUUID(), ...over });
const assess = async (base, id, rev = 1) => { const r = await call(base, `${REG}/${id}/risk-assessments`, { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic declaration for evidence tests', expectedRevision: rev, submissionKey: randomUUID() }); assert.equal(r.status, 201, r.text); return r.body.assessment; };
const mapControl = async (base, id, expectedAssessmentEventId, controlId = 'GC-HUM-01') => {
  const r = await call(base, `${REG}/${id}/control-mappings`, { controlId, applicability: 'APPLICABLE', rationale: 'Adjusters act on summaries, so oversight applies', responsibleOwner: 'Claims Quality', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId, submissionKey: randomUUID() });
  assert.equal(r.status, 201, r.text); return r.body.mapping;
};
const RECORD_KEYS = ['actorVerification', 'assessmentContext', 'category', 'controlMapping', 'description', 'evidenceId', 'fileName', 'latestIntegrityCheck', 'mediaType', 'revision', 'sha256', 'sizeBytes', 'source', 'status', 'statusChangedAt', 'statusReason', 'submittedAt', 'submittedBy', 'supersededByEvidenceId', 'systemId', 'title', 'validationStatus'];

test('end-to-end: submit with mapping + assessment association, list, details, download, integrity, lifecycle — risk, mapping and authorization untouched — survives a hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const sys = await registered(base);

  // Not Assessed is reported honestly; nothing is invented.
  const empty = await call(base, evs(sys.id));
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.records, []); assert.equal(empty.body.total, 0);
  assert.deepEqual(empty.body.latestAssessment, { available: true, assessment: null });
  assert.equal(empty.body.limits.maxFileBytes, 5 * 1024 * 1024); assert.equal(empty.body.limits.malwareScanning, false); assert.equal(empty.body.limits.contentValidation, false);
  assert.deepEqual(empty.body.limits.fileTypes.map((t) => t.mediaType), ['application/pdf', 'image/png', 'image/jpeg', 'text/plain', 'text/csv']);
  assert.match(empty.body.provenance.limitations, /No malware scanning/);

  const a1 = await assess(base, sys.id);
  const mapping = await mapControl(base, sys.id, a1.eventId);
  const before = {
    assessments: (await call(base, `${REG}/${sys.id}/risk-assessments`)).body,
    mappings: (await call(base, `${REG}/${sys.id}/control-mappings`)).body,
    mapHistory: (await call(base, `${REG}/${sys.id}/control-mappings/${mapping.mappingId}/history`)).body,
    system: (await call(base, `${REG}/${sys.id}/history`)).body,
    status: (await call(base, `${REG}/assessment-status`)).body,
    state: (await call(base, '/state')).body,
  };

  // 1) Submit a real PDF linked to the mapping and the recorded assessment.
  const c = await call(base, evs(sys.id), upload({ controlMappingId: mapping.mappingId, assessmentEventId: a1.eventId, description: 'Synthetic procedure document' }));
  assert.equal(c.status, 201, c.text);
  const rec = c.body.record;
  assert.deepEqual(Object.keys(rec).sort(), RECORD_KEYS);
  assert.match(rec.evidenceId, /^EVD-[0-9A-F]{16}$/);
  assert.equal(rec.sha256, sha(PDF)); assert.equal(rec.sizeBytes, PDF.length); assert.equal(rec.mediaType, 'application/pdf');
  assert.deepEqual(rec.controlMapping, { mappingId: mapping.mappingId, controlId: 'GC-HUM-01', mappingRevision: 1 });
  assert.deepEqual(rec.assessmentContext, { eventId: a1.eventId, policyVersion: a1.policyVersion, decision: a1.decision, recordedAt: a1.recordedAt });
  assert.equal(rec.status, 'SUBMITTED'); assert.equal(rec.validationStatus, 'NOT_VALIDATED'); assert.equal(rec.latestIntegrityCheck, null);
  assert.equal(rec.submittedBy, null); assert.equal(rec.actorVerification, 'unverified');
  assert.equal(c.body.event.eventType, 'SUBMITTED');
  assert.doesNotMatch(c.text, /"(verified|approved|compliant|effective)"\s*:\s*true/i);

  // 2) Replay of the same request: same record, 200, no duplicate.
  const body2 = upload({ title: 'Oversight log export', category: 'MONITORING_REPORT', fileName: 'oversight-log.txt', declaredMediaType: 'text/plain' }, TXT);
  const t1 = await call(base, evs(sys.id), body2);
  const t2 = await call(base, evs(sys.id), body2);
  assert.equal(t1.status, 201); assert.equal(t2.status, 200); assert.equal(t2.body.replayed, true); assert.equal(t2.body.record.evidenceId, t1.body.record.evidenceId);
  const conflict = await call(base, evs(sys.id), { ...body2, title: 'Different title' });
  assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'EVIDENCE_SUBMISSION_CONFLICT');

  // 3) List and details.
  const list = await call(base, evs(sys.id));
  assert.equal(list.status, 200); assert.equal(list.body.total, 2);
  assert.deepEqual(list.body.records.map((r) => r.evidenceId), [t1.body.record.evidenceId, rec.evidenceId], 'newest first');
  const detail = await call(base, evPath(sys.id, rec.evidenceId));
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.body.record, rec);
  assert.deepEqual(detail.body.events.map((e) => e.eventType), ['SUBMITTED']);
  assert.deepEqual((await call(base, evPath(sys.id, rec.evidenceId, 'history'))).body, detail.body, 'GET …/{id} and …/history are the same document');
  assert.equal((await call(base, evPath(sys.id, rec.evidenceId, 'history') + '?limit=1')).body.page.limit, 1);

  // 4) Download: original bytes, safe headers.
  const dl = await call(base, evPath(sys.id, rec.evidenceId, 'download'));
  assert.equal(dl.status, 200);
  assert.ok(dl.bytes.equals(PDF), 'downloaded bytes equal the uploaded bytes');
  assert.equal(sha(dl.bytes), rec.sha256);
  assert.equal(dl.headers.get('content-type'), 'application/pdf');
  assert.equal(dl.headers.get('content-disposition'), `attachment; filename="oversight.pdf"; filename*=UTF-8''oversight.pdf`);
  assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(dl.headers.get('cache-control'), 'no-store');
  assert.equal(dl.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.equal(dl.headers.get('x-evidence-sha256'), rec.sha256);
  const dlt = await call(base, evPath(sys.id, t1.body.record.evidenceId, 'download'));
  assert.equal(dlt.headers.get('content-type'), 'text/plain; charset=utf-8'); assert.ok(dlt.bytes.equals(TXT));

  // 5) Integrity check recorded in history; does not change the record.
  const ic = await call(base, evPath(sys.id, rec.evidenceId, 'integrity-checks'), { submissionKey: randomUUID() });
  assert.equal(ic.status, 201, ic.text);
  assert.equal(ic.body.integrity.result, 'MATCHED'); assert.equal(ic.body.integrity.computedSha256, rec.sha256); assert.equal(ic.body.integrity.actualSizeBytes, PDF.length);
  assert.match(ic.body.integrity.meaning, /does not establish the authenticity/);
  assert.equal(ic.body.record.revision, 1); assert.equal(ic.body.record.latestIntegrityCheck.result, 'MATCHED');

  // 6) Lifecycle: stale refused; withdraw the text record; supersede is validated.
  const stale = await call(base, evPath(sys.id, t1.body.record.evidenceId), { status: 'WITHDRAWN', reason: 'Exported the wrong period', expectedRevision: 9, submissionKey: randomUUID() }, { method: 'PATCH' });
  assert.equal(stale.status, 409); assert.equal(stale.body.code, 'EVIDENCE_STALE_REVISION');
  const wd = await call(base, evPath(sys.id, t1.body.record.evidenceId), { status: 'WITHDRAWN', reason: 'Exported the wrong period', expectedRevision: 1, submissionKey: randomUUID() }, { method: 'PATCH' });
  assert.equal(wd.status, 201, wd.text); assert.equal(wd.body.record.status, 'WITHDRAWN'); assert.equal(wd.body.record.revision, 2); assert.equal(wd.body.record.sha256, t1.body.record.sha256);
  const again = await call(base, evPath(sys.id, t1.body.record.evidenceId), { status: 'WITHDRAWN', reason: 'Exported the wrong period', expectedRevision: 2, submissionKey: randomUUID() }, { method: 'PATCH' });
  assert.equal(again.status, 409); assert.equal(again.body.code, 'EVIDENCE_INVALID_TRANSITION');
  assert.ok((await call(base, evPath(sys.id, t1.body.record.evidenceId, 'download'))).bytes.equals(TXT), 'withdrawal does not delete the stored artifact');
  const v2 = await call(base, evs(sys.id), upload({ title: 'Human oversight procedure v2', fileName: 'oversight-v2.pdf', controlMappingId: mapping.mappingId }, Buffer.concat([PDF, Buffer.from('% v2\n')])));
  const sup = await call(base, evPath(sys.id, rec.evidenceId), { status: 'SUPERSEDED', reason: 'Replaced by procedure v2', supersededByEvidenceId: v2.body.record.evidenceId, expectedRevision: 1, submissionKey: randomUUID() }, { method: 'PATCH' });
  assert.equal(sup.status, 201, sup.text); assert.equal(sup.body.record.supersededByEvidenceId, v2.body.record.evidenceId);
  const hist = (await call(base, evPath(sys.id, rec.evidenceId, 'history'))).body;
  assert.deepEqual(hist.events.map((e) => e.eventType), ['SUPERSEDED', 'INTEGRITY_CHECKED', 'SUBMITTED']);
  assert.ok((await call(base, evPath(sys.id, rec.evidenceId, 'download'))).bytes.equals(PDF), 'supersession preserves the original evidence');

  // 7) Risk decisions, mapping declarations/history, ownership/lifecycle and authorization are unchanged.
  assert.deepEqual((await call(base, `${REG}/${sys.id}/risk-assessments`)).body, before.assessments);
  assert.equal(before.assessments.records[0].facts.authorizationStatus, 'UNKNOWN');
  const mappingsAfter = (await call(base, `${REG}/${sys.id}/control-mappings`)).body;
  assert.deepEqual(mappingsAfter, before.mappings, 'applicability and declared implementation unchanged');
  assert.deepEqual((await call(base, `${REG}/${sys.id}/control-mappings/${mapping.mappingId}/history`)).body, before.mapHistory);
  assert.deepEqual((await call(base, `${REG}/${sys.id}/history`)).body, before.system);
  assert.deepEqual((await call(base, `${REG}/assessment-status`)).body, before.status);
  const stateAfter = (await call(base, '/state')).body;
  assert.deepEqual(stateAfter.evidence, before.state.evidence, 'fixture evidence (Pulse/Monitoring input) unchanged');
  assert.deepEqual(stateAfter.systems, before.state.systems);

  // 8) Per-system evidence summary (factual counts only).
  const summary = await call(base, `${REG}/evidence-status`);
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body.statuses, [{ systemId: sys.id, total: 3, submitted: 1, superseded: 1, withdrawn: 1, linkedToMappings: 2, controlsWithEvidence: 1, integrityMatched: 1, integrityFailed: 0, integrityNotChecked: 2 }]);

  // 9) Hard kill; the port refuses connections; restart against the same files: identical.
  const snapshot = { list: (await call(base, evs(sys.id))).body, hist, summary: summary.body };
  await stop(first.child, 'SIGKILL');
  await assert.rejects(fetch(base + '/health'), 'connection refused while stopped');
  const second = await start(env);
  assert.deepEqual((await call(second.base, evs(sys.id))).body, snapshot.list);
  assert.deepEqual((await call(second.base, evPath(sys.id, rec.evidenceId, 'history'))).body, snapshot.hist);
  assert.deepEqual((await call(second.base, `${REG}/evidence-status`)).body, snapshot.summary);
  const dl2 = await call(second.base, evPath(sys.id, rec.evidenceId, 'download'));
  assert.ok(dl2.bytes.equals(PDF)); assert.equal(sha(dl2.bytes), rec.sha256);
  assert.deepEqual((await call(second.base, `${REG}/${sys.id}/control-mappings`)).body, mappingsAfter);
  await stop(second.child);
});

test('corrupted stored bytes (isolated temp database) are reported as MISMATCH after restart and never downloaded', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const sys = await registered(first.base);
  const rec = (await call(first.base, evs(sys.id), upload())).body.record;
  await stop(first.child, 'SIGKILL');
  const db = new DatabaseSync(env.AI_SYSTEM_REGISTRY_PATH);
  try { db.prepare('UPDATE evidence_artifacts SET content = ? WHERE evidence_id = ?').run(Buffer.concat([PDF.subarray(0, 20), Buffer.from('tampered')]), rec.evidenceId); } finally { db.close(); }
  const second = await start(env);
  const ic = await call(second.base, evPath(sys.id, rec.evidenceId, 'integrity-checks'), { submissionKey: randomUUID() });
  assert.equal(ic.status, 201); assert.equal(ic.body.integrity.result, 'MISMATCH');
  assert.notEqual(ic.body.integrity.computedSha256, rec.sha256); assert.equal(ic.body.integrity.recordedSha256, rec.sha256);
  const dl = await call(second.base, evPath(sys.id, rec.evidenceId, 'download'));
  assert.equal(dl.status, 409); assert.equal(dl.body.code, 'EVIDENCE_INTEGRITY_FAILED');
  assert.equal(dl.headers.get('content-disposition'), null, 'no artifact is served');
  assert.equal((await call(second.base, evs(sys.id))).body.records[0].latestIntegrityCheck.result, 'MISMATCH');
  assert.equal((await call(second.base, `${REG}/evidence-status`)).body.statuses[0].integrityFailed, 1);
  await stop(second.child);
});

test('upload validation over HTTP: types, sizes, empty, traversal names, malformed bodies, forged fields, references, fixtures — nothing persisted', async () => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const other = await registered(base, { name: 'Other Claims Model' });
  const otherAssessment = await assess(base, other.id);
  const otherMapping = await mapControl(base, other.id, otherAssessment.eventId);
  const bad = async (body, status, code) => { const r = await call(base, evs(sys.id), body); assert.equal(r.status, status, `${code}: ${r.text}`); assert.equal(r.body.code, code); assert.doesNotMatch(r.text, SAFE); return r; };
  await bad(upload({ fileName: 'page.html', declaredMediaType: 'text/html', contentBase64: Buffer.from('<html></html>').toString('base64') }), 415, 'EVIDENCE_UNSUPPORTED_TYPE');
  await bad(upload({ fileName: 'logo.svg', declaredMediaType: 'image/svg+xml', contentBase64: Buffer.from('<svg/>').toString('base64') }), 415, 'EVIDENCE_UNSUPPORTED_TYPE');
  await bad(upload({ fileName: 'tool.exe', declaredMediaType: 'application/x-msdownload' }), 415, 'EVIDENCE_UNSUPPORTED_TYPE');
  await bad(upload({ fileName: 'fake.pdf' }, Buffer.from('MZ\u0000\u0000not a pdf')), 415, 'EVIDENCE_CONTENT_MISMATCH');
  await bad(upload({ fileName: 'notes.txt', declaredMediaType: 'text/plain' }, Buffer.from('<script>alert(1)</script>')), 415, 'EVIDENCE_CONTENT_MISMATCH');
  await bad(upload({ contentBase64: '' }), 400, 'EVIDENCE_EMPTY_FILE');
  const over = Buffer.alloc(5 * 1024 * 1024 + 1, 0x20); over.write('%PDF-');
  await bad(upload({}, over), 413, 'EVIDENCE_FILE_TOO_LARGE');
  await bad(upload({ evidenceId: 'EVD-0000000000000000' }), 400, 'EVIDENCE_INVALID_INPUT');
  const forged = await bad(upload({ sha256: 'a'.repeat(64), verified: true, approved: true, submittedBy: 'auditor', actorVerification: 'verified', status: 'VERIFIED' }), 400, 'EVIDENCE_INVALID_INPUT');
  assert.ok(forged.body.fieldErrors.serverDecided);
  await bad(upload({ controlMappingId: otherMapping.mappingId }), 400, 'EVIDENCE_INVALID_REFERENCE');
  await bad(upload({ assessmentEventId: otherAssessment.eventId }), 400, 'EVIDENCE_INVALID_REFERENCE');
  await bad(upload({ assessmentEventId: 'gae_00000000-0000-4000-8000-000000000000' }), 400, 'EVIDENCE_INVALID_REFERENCE');
  const malformed = await call(base, evs(sys.id), '{"title": "x", ');
  assert.equal(malformed.status, 400); assert.equal(malformed.body.code, 'EVIDENCE_INVALID_INPUT');
  assert.equal((await call(base, evs(sys.id), '[]')).status, 400);
  // Traversal-style names are reduced to a display name; nothing is written to the filesystem.
  const trav = await call(base, evs(sys.id), upload({ fileName: '..\\..\\..\\Windows\\win.ini.pdf' }));
  assert.equal(trav.status, 201); assert.equal(trav.body.record.fileName, 'win.ini.pdf');
  // Fixture and unknown systems.
  const fx = await call(base, evs('AI-001'), upload());
  assert.equal(fx.status, 403); assert.equal(fx.body.code, 'EVIDENCE_FIXTURE_READ_ONLY');
  assert.equal((await call(base, evs('AI-001'))).status, 403);
  assert.equal((await call(base, evs('AIS-000000000000'), upload())).status, 404);
  assert.equal((await call(base, evs('not-an-id'), upload())).status, 400);
  assert.equal((await call(base, evPath(sys.id, 'EVD-0000000000000000'))).status, 404);
  assert.equal((await call(base, evPath(sys.id, 'EVD-0000000000000000', 'download'))).status, 404);
  assert.equal((await call(base, evPath(other.id, trav.body.record.evidenceId))).status, 404, 'evidence is only reachable through its own system');
  assert.equal((await call(base, evPath(other.id, trav.body.record.evidenceId, 'download'))).status, 404);
  assert.equal((await call(base, evs(sys.id))).body.total, 1, 'only the accepted upload was stored');
});

test('HTTP boundary: request size bound (declared and streamed), media type, methods, query parameters, origin and loopback', async (t) => {
  const { base, port } = await start(tempRegistryEnv());
  const sys = await registered(base);
  // Declared Content-Length over the bound: refused before the body is read.
  const big = await fetch(base + evs(sys.id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(7_200_000) });
  assert.equal(big.status, 413); assert.equal((await big.json()).code, 'EVIDENCE_REQUEST_TOO_LARGE');
  // Chunked upload without Content-Length: refused while streaming once the bound is crossed.
  const streamed = await new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: `/api${evs(sys.id)}`, method: 'POST', headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' } }, (res) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, body: s })); });
    req.on('error', (e) => resolve({ status: 'error', body: String(e) }));
    const chunk = 'y'.repeat(1024 * 1024);
    let sent = 0;
    const pump = () => { while (sent < 9) { sent++; if (!req.write(chunk)) { req.once('drain', pump); return; } } req.end(); };
    pump();
  });
  assert.equal(streamed.status, 413, `streamed oversize refused with a readable 413 (${streamed.body})`);
  assert.match(streamed.body, /EVIDENCE_REQUEST_TOO_LARGE/);
  // Other registry routes keep their small body bound.
  assert.equal((await call(base, `${REG}/${sys.id}/control-mappings`, 'x'.repeat(10_000))).status, 400);
  // JSON-only writes.
  const plain = await call(base, evs(sys.id), JSON.stringify(upload()), { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(plain.status, 415); assert.equal(plain.body.code, 'REGISTRATION_UNSUPPORTED_MEDIA_TYPE');
  const multipart = await call(base, evs(sys.id), 'x', { headers: { 'Content-Type': 'multipart/form-data; boundary=x' } });
  assert.equal(multipart.status, 415);
  // Methods.
  const rec = (await call(base, evs(sys.id), upload())).body.record;
  const methods = [
    [evs(sys.id), 'DELETE', 'GET, POST'], [evs(sys.id), 'PUT', 'GET, POST'], [evPath(sys.id, rec.evidenceId), 'DELETE', 'GET, PATCH'], [evPath(sys.id, rec.evidenceId), 'POST', 'GET, PATCH'],
    [evPath(sys.id, rec.evidenceId, 'download'), 'POST', 'GET'], [evPath(sys.id, rec.evidenceId, 'history'), 'PATCH', 'GET'], [evPath(sys.id, rec.evidenceId, 'integrity-checks'), 'GET', 'POST'],
    [`${REG}/evidence-status`, 'POST', 'GET'],
  ];
  for (const [p, method, allow] of methods) {
    const r = await call(base, p, method === 'GET' || method === 'DELETE' ? undefined : {}, { method });
    assert.equal(r.status, 405, `${method} ${p}`); assert.equal(r.headers.get('allow'), allow); assert.equal(r.body.code, 'EVIDENCE_METHOD_NOT_ALLOWED');
  }
  for (const p of [evs(sys.id) + '?x=1', evPath(sys.id, rec.evidenceId, 'download') + '?inline=1', `${REG}/evidence-status?x=1`, evPath(sys.id, rec.evidenceId, 'history') + '?limit=999']) assert.equal((await call(base, p)).status, 400, p);
  assert.equal((await call(base, evPath(sys.id, rec.evidenceId, 'integrity-checks'), { submissionKey: randomUUID(), integrityResult: 'MATCHED' })).status, 400, 'integrity results cannot be supplied');
  // Origins: an approved dev origin may read; any other browser origin is refused.
  assert.equal((await call(base, evs(sys.id), undefined, { headers: { Origin: 'http://localhost:5173' } })).status, 200);
  const evil = await call(base, evPath(sys.id, rec.evidenceId, 'download'), undefined, { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.status, 403); assert.equal(evil.headers.get('content-disposition'), null);
  // Non-loopback clients are refused on every evidence route (registry guard).
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan) { t.diagnostic('no non-loopback IPv4 interface on this host; loopback restriction covered by the registry guard'); return; }
  const remote = base.replace('127.0.0.1', lan.address);
  for (const [p, body, method] of [[evs(sys.id)], [evs(sys.id), upload()], [evPath(sys.id, rec.evidenceId, 'download')], [evPath(sys.id, rec.evidenceId)], [evPath(sys.id, rec.evidenceId, 'integrity-checks'), { submissionKey: randomUUID() }], [evPath(sys.id, rec.evidenceId), { status: 'WITHDRAWN', reason: 'Remote attempt', expectedRevision: 1, submissionKey: randomUUID() }, 'PATCH'], [`${REG}/evidence-status`]]) {
    const r = await call(remote, p, body, { method });
    assert.equal(r.status, 403, `${method ?? (body ? 'POST' : 'GET')} ${p}`); assert.equal(r.body.code, 'REGISTRATION_LOCAL_ONLY');
  }
  assert.equal((await call(base, evs(sys.id))).body.total, 1);
});

test('retired systems: evidence remains listable, downloadable and checkable; new submissions and lifecycle changes are refused', async () => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const rec = (await call(base, evs(sys.id), upload())).body.record;
  const lc = async (stage, rev) => { const r = await call(base, `${REG}/${sys.id}/lifecycle`, { lifecycleStage: stage, reason: 'Retirement for evidence tests', expectedRevision: rev, submissionKey: randomUUID() }); assert.equal(r.status, 201, r.text); };
  await lc('RETIRED', 1);
  const n = await call(base, evs(sys.id), upload());
  assert.equal(n.status, 409); assert.equal(n.body.code, 'EVIDENCE_NOT_SUPPORTED');
  const p = await call(base, evPath(sys.id, rec.evidenceId), { status: 'WITHDRAWN', reason: 'Attempt on retired system', expectedRevision: 1, submissionKey: randomUUID() }, { method: 'PATCH' });
  assert.equal(p.status, 409); assert.equal(p.body.code, 'EVIDENCE_NOT_SUPPORTED');
  assert.equal((await call(base, evs(sys.id))).body.total, 1);
  assert.ok((await call(base, evPath(sys.id, rec.evidenceId, 'download'))).bytes.equals(PDF));
  assert.equal((await call(base, evPath(sys.id, rec.evidenceId, 'integrity-checks'), { submissionKey: randomUUID() })).body.integrity.result, 'MATCHED');
});
