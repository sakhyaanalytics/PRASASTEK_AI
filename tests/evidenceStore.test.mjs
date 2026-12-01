import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createControlMappingService } from '../server/application/controlMappingService.mjs';
import { createEvidenceService } from '../server/application/evidenceService.mjs';
import { EVIDENCE_ERROR_CATALOG as E } from '../server/contracts/evidenceContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-14 — evidence persistence: artifact bytes + metadata + history written atomically,
// rollback of incomplete writes, mapping/assessment ownership checks, administrative lifecycle that
// never deletes or rewrites the artifact, integrity detection of corrupted or missing bytes,
// idempotent replay, restart persistence and additive migration. All data is in temp directories.

const sha = (b) => createHash('sha256').update(b).digest('hex');
const open = (file) => createSqliteSystemRegistryStore({ filePath: file, capacity: 500 });
const reg = (over = {}) => ({ name: 'Document Routing Agent', purpose: 'Routes synthetic documents to review queues', owner: 'Operations', systemType: 'AGENTIC_AI', domain: 'Operations', lifecycleStage: 'DEVELOPMENT', ...over });
const ASSESS = (systemId, n = 1) => ({ eventId: `gae_00000000-0000-4000-8000-00000000000${n}`, aiSystemId: systemId, policyVersion: 'demo-v1', decision: 'REVIEW_REQUIRED', recordedAt: '2026-12-01T09:00:00.000Z' });
const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql, ...p) => { const db = new DatabaseSync(file); try { db.prepare(sql).run(...p); } finally { db.close(); } };
const TEXT = Buffer.from('Synthetic governance policy v1\n');

function build(store, assessments = new Map()) {
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const svc = createEvidenceService({
    resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(),
    findAssessment: (id) => (assessments.unavailable ? { ok: false } : { ok: true, record: assessments.get(id) ?? null }),
    latestAssessment: () => ({ ok: true, record: null }),
  });
  const mappings = createControlMappingService({ resolveSystem: (id) => registry.resolve(id), store, latestAssessment: () => ({ ok: true, record: null }), latestAssessments: () => ({ ok: true, bySystem: new Map() }), generateUuid: randomUUID, now: () => new Date() });
  return { registry, svc, mappings };
}
function setup() {
  const env = tempRegistryEnv();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  const assessments = new Map();
  const { registry, svc, mappings } = build(store, assessments);
  const r = registry.register(reg());
  assert.equal(r.ok, true);
  return { env, file: env.AI_SYSTEM_REGISTRY_PATH, store, svc, registry, mappings, assessments, id: r.record.id };
}
const submit = (over = {}, bytes = TEXT) => ({ title: 'AI use policy', category: 'GOVERNANCE_POLICY', fileName: 'policy.txt', declaredMediaType: 'text/plain', contentBase64: bytes.toString('base64'), submissionKey: randomUUID(), ...over });
const counts = (file) => ({
  records: raw(file, 'SELECT COUNT(*) AS n FROM evidence_records')[0].n,
  artifacts: raw(file, 'SELECT COUNT(*) AS n FROM evidence_artifacts')[0].n,
  events: raw(file, 'SELECT COUNT(*) AS n FROM evidence_events')[0].n,
});

test('submission stores the exact bytes, a server-computed SHA-256, metadata and one SUBMITTED event atomically', () => {
  const { file, store, svc, id } = setup();
  const r = svc.create(id, submit({ description: 'Approved by nobody — just submitted' }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.status, 201);
  const rec = r.record;
  assert.match(rec.evidenceId, /^EVD-[0-9A-F]{16}$/);
  assert.equal(rec.sha256, sha(TEXT)); assert.equal(rec.sizeBytes, TEXT.length); assert.equal(rec.mediaType, 'text/plain');
  assert.equal(rec.status, 'SUBMITTED'); assert.equal(rec.revision, 1); assert.equal(rec.validationStatus, 'NOT_VALIDATED'); assert.equal(rec.latestIntegrityCheck, null);
  assert.equal(rec.submittedBy, null); assert.equal(rec.actorVerification, 'unverified'); assert.equal(rec.source, 'LOCAL_USER_SUBMISSION');
  assert.deepEqual(counts(file), { records: 1, artifacts: 1, events: 1 });
  const stored = raw(file, 'SELECT content FROM evidence_artifacts WHERE evidence_id = ?', rec.evidenceId)[0].content;
  assert.ok(Buffer.from(stored).equals(TEXT), 'stored bytes equal the submitted bytes');
  assert.deepEqual(raw(file, 'SELECT event_type, new_status, resulting_revision, recorded_by FROM evidence_events'), [{ event_type: 'SUBMITTED', new_status: 'SUBMITTED', resulting_revision: 1, recorded_by: null }]);
  store.close();
});

test('an incomplete write (failure after the metadata and artifact inserts) is rolled back completely', () => {
  const { file, store, id } = setup();
  store.close();
  // Fault injection on the isolated temp database: the third insert of the transaction fails.
  exec(file, "CREATE TRIGGER qw14_fail_event BEFORE INSERT ON evidence_events BEGIN SELECT RAISE(ABORT, 'injected failure'); END");
  const s2 = open(file);
  const { svc } = build(s2);
  const r = svc.create(id, submit());
  assert.equal(r.ok, false); assert.equal(r.error, E.WRITE_FAILED);
  assert.deepEqual(counts(file), { records: 0, artifacts: 0, events: 0 }, 'no orphan metadata or artifact');
  s2.close();
  exec(file, 'DROP TRIGGER qw14_fail_event');
  const s3 = open(file);
  const ok = build(s3).svc.create(id, submit());
  assert.equal(ok.ok, true, 'the store recovers once the fault is gone');
  assert.deepEqual(counts(file), { records: 1, artifacts: 1, events: 1 });
  s3.close();
});

test('control mapping association: must belong to the same system; the mapping is snapshotted and never changed', () => {
  const { store, svc, registry, mappings, id } = setup();
  const other = registry.register(reg({ name: 'Other Routing Agent' })).record.id;
  const m = mappings.create(id, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Reviewers act on routing output', responsibleOwner: 'Ops QA', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: null, submissionKey: randomUUID() });
  const mo = mappings.create(other, { controlId: 'GC-HUM-01', applicability: 'UNDETERMINED', rationale: null, responsibleOwner: null, implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: randomUUID() });
  assert.equal(m.ok && mo.ok, true);
  const cross = svc.create(id, submit({ controlMappingId: mo.mapping.mappingId }));
  assert.equal(cross.ok, false); assert.equal(cross.error, E.INVALID_REFERENCE); assert.ok(cross.fieldErrors.controlMappingId);
  const unknown = svc.create(id, submit({ controlMappingId: 'CMP-0000000000000000' }));
  assert.equal(unknown.error, E.INVALID_REFERENCE, 'unknown and cross-system mappings are refused identically');
  const ok = svc.create(id, submit({ controlMappingId: m.mapping.mappingId }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.record.controlMapping, { mappingId: m.mapping.mappingId, controlId: 'GC-HUM-01', mappingRevision: 1 });
  const after = mappings.list(id, new URLSearchParams()).records[0];
  assert.equal(after.revision, 1); assert.equal(after.implementationStatus, 'IN_PROGRESS', 'evidence does not mark a control implemented'); assert.equal(after.applicability, 'APPLICABLE');
  assert.equal(mappings.history(id, m.mapping.mappingId, new URLSearchParams()).events.length, 1, 'no mapping event was added');
  store.close();
});

test('assessment association: only a stored assessment of the same system; context snapshotted; unavailable history fails closed', () => {
  const { store, svc, assessments, registry, id } = setup();
  const other = registry.register(reg({ name: 'Third Routing Agent' })).record.id;
  assessments.set(ASSESS(id, 1).eventId, ASSESS(id, 1));
  assessments.set(ASSESS(other, 2).eventId, ASSESS(other, 2));
  const missing = svc.create(id, submit({ assessmentEventId: 'gae_00000000-0000-4000-8000-000000000009' }));
  assert.equal(missing.error, E.INVALID_REFERENCE);
  const cross = svc.create(id, submit({ assessmentEventId: ASSESS(other, 2).eventId }));
  assert.equal(cross.error, E.INVALID_REFERENCE); assert.ok(cross.fieldErrors.assessmentEventId);
  const ok = svc.create(id, submit({ assessmentEventId: ASSESS(id, 1).eventId }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.record.assessmentContext, { eventId: ASSESS(id, 1).eventId, policyVersion: 'demo-v1', decision: 'REVIEW_REQUIRED', recordedAt: '2026-12-01T09:00:00.000Z' });
  const none = svc.create(id, submit());
  assert.equal(none.record.assessmentContext, null, 'no assessment is invented');
  assessments.unavailable = true;
  assert.equal(svc.create(id, submit({ assessmentEventId: ASSESS(id, 1).eventId })).error, E.UNAVAILABLE);
  store.close();
});

test('lifecycle: withdraw and supersede keep the artifact and the record; stale, final-state and invalid replacements are refused', () => {
  const { file, store, svc, id } = setup();
  const a = svc.create(id, submit()).record;
  const b = svc.create(id, submit({ title: 'AI use policy v2' }, Buffer.from('Synthetic governance policy v2\n'))).record;
  const c = svc.create(id, submit({ title: 'Stray upload' }, Buffer.from('oops\n'))).record;
  const up = (eid, over) => svc.update(id, eid, { status: 'WITHDRAWN', reason: 'Uploaded the wrong file', expectedRevision: 1, submissionKey: randomUUID(), ...over });
  assert.equal(up(a.evidenceId, { status: 'SUPERSEDED', supersededByEvidenceId: a.evidenceId }).error, E.INVALID_REFERENCE, 'cannot supersede itself');
  assert.equal(up(a.evidenceId, { status: 'SUPERSEDED', supersededByEvidenceId: 'EVD-0000000000000000' }).error, E.INVALID_REFERENCE);
  const w = up(c.evidenceId);
  assert.equal(w.ok, true); assert.equal(w.record.status, 'WITHDRAWN'); assert.equal(w.record.revision, 2);
  assert.equal(up(a.evidenceId, { status: 'SUPERSEDED', supersededByEvidenceId: c.evidenceId }).error, E.INVALID_REFERENCE, 'a withdrawn record cannot be the replacement');
  const s = up(a.evidenceId, { status: 'SUPERSEDED', supersededByEvidenceId: b.evidenceId, reason: 'Replaced by policy v2' });
  assert.equal(s.ok, true); assert.equal(s.record.supersededByEvidenceId, b.evidenceId); assert.equal(s.event.eventType, 'SUPERSEDED');
  assert.equal(up(a.evidenceId).error, E.STALE_REVISION);
  assert.equal(up(a.evidenceId, { expectedRevision: 2 }).error, E.INVALID_TRANSITION, 'Superseded is final');
  assert.deepEqual(counts(file), { records: 3, artifacts: 3, events: 5 }, 'nothing deleted');
  for (const r of [a, b, c]) {
    const d = svc.download(id, r.evidenceId);
    assert.equal(d.ok, true); assert.equal(sha(d.content), r.sha256, 'original bytes still downloadable');
  }
  const h = svc.history(id, a.evidenceId, new URLSearchParams());
  assert.deepEqual(h.events.map((e) => e.eventType), ['SUPERSEDED', 'SUBMITTED']);
  assert.equal(h.record.sha256, a.sha256); assert.equal(h.record.title, a.title, 'metadata unchanged by a status change');
  store.close();
});

test('integrity: corrupted or missing stored bytes are detected, recorded and never served; matching bytes are reported as matched only', () => {
  const { file, store, svc, id } = setup();
  const a = svc.create(id, submit()).record;
  const k = randomUUID();
  const c1 = svc.checkIntegrity(id, a.evidenceId, { submissionKey: k });
  assert.equal(c1.ok, true); assert.equal(c1.integrity.result, 'MATCHED'); assert.equal(c1.integrity.computedSha256, a.sha256);
  assert.match(c1.integrity.meaning, /does not establish/);
  assert.equal(c1.record.revision, 1, 'an integrity check does not change the record');
  const replay = svc.checkIntegrity(id, a.evidenceId, { submissionKey: k });
  assert.equal(replay.replayed, true); assert.equal(replay.event.eventId, c1.event.eventId);
  // Corrupt the isolated temp copy directly (simulates storage tampering/corruption).
  exec(file, 'UPDATE evidence_artifacts SET content = ? WHERE evidence_id = ?', Buffer.from('Synthetic governance policy v9\n'), a.evidenceId);
  const c2 = svc.checkIntegrity(id, a.evidenceId, { submissionKey: randomUUID() });
  assert.equal(c2.integrity.result, 'MISMATCH'); assert.notEqual(c2.integrity.computedSha256, a.sha256);
  assert.deepEqual(c2.record.latestIntegrityCheck.result, 'MISMATCH');
  assert.equal(svc.download(id, a.evidenceId).error, E.INTEGRITY_FAILED, 'corrupted bytes are not served');
  assert.equal(svc.list(id, new URLSearchParams()).records[0].latestIntegrityCheck.result, 'MISMATCH');
  exec(file, 'DELETE FROM evidence_artifacts WHERE evidence_id = ?', a.evidenceId);
  const c3 = svc.checkIntegrity(id, a.evidenceId, { submissionKey: randomUUID() });
  assert.equal(c3.integrity.result, 'ARTIFACT_MISSING'); assert.equal(c3.integrity.computedSha256, null);
  assert.equal(svc.download(id, a.evidenceId).error, E.INTEGRITY_FAILED);
  const sum = svc.summary(10).statuses[0];
  assert.equal(sum.integrityFailed, 1); assert.equal(sum.integrityMatched, 0);
  store.close();
});

test('duplicate submissions replay the original record; a reused key with different content is refused; fixtures and unknown systems are refused', () => {
  const { file, store, svc, registry, id } = setup();
  const body = submit();
  const first = svc.create(id, body);
  const again = svc.create(id, body);
  assert.equal(again.ok, true); assert.equal(again.status, 200); assert.equal(again.replayed, true); assert.equal(again.record.evidenceId, first.record.evidenceId);
  assert.equal(svc.create(id, { ...body, contentBase64: Buffer.from('different\n').toString('base64') }).error, E.SUBMISSION_CONFLICT);
  assert.deepEqual(counts(file), { records: 1, artifacts: 1, events: 1 });
  assert.equal(svc.create('AI-001', submit()).error, E.FIXTURE_READ_ONLY);
  assert.equal(svc.create('AIS-000000000000', submit()).error, E.NOT_FOUND);
  assert.equal(svc.create('../etc', submit()).error, E.INVALID_SYSTEM_ID);
  assert.equal(svc.history(id, 'EVD-0000000000000000', new URLSearchParams()).error, E.EVIDENCE_NOT_FOUND);
  assert.equal(svc.history(id, '../x', new URLSearchParams()).error, E.INVALID_EVIDENCE_ID);
  // Retired systems are read-only for new submissions and lifecycle changes.
  const lc = (stage, rev) => registry.change(id, 'LIFECYCLE', { lifecycleStage: stage, reason: 'Lifecycle step for test', expectedRevision: rev, submissionKey: randomUUID() });
  assert.equal(lc('RETIRED', 1).ok, true);
  assert.equal(svc.create(id, submit()).error, E.NOT_SUPPORTED);
  assert.equal(svc.update(id, first.record.evidenceId, { status: 'WITHDRAWN', reason: 'Retired system test', expectedRevision: 1, submissionKey: randomUUID() }).error, E.NOT_SUPPORTED);
  assert.equal(svc.checkIntegrity(id, first.record.evidenceId, { submissionKey: randomUUID() }).integrity.result, 'MATCHED', 'integrity remains checkable');
  store.close();
});

test('evidence, bytes and history survive closing and reopening the database; reopening an existing database is additive', () => {
  const { file, store, svc, id } = setup();
  const a = svc.create(id, submit()).record;
  svc.checkIntegrity(id, a.evidenceId, { submissionKey: randomUUID() });
  const sysBefore = raw(file, 'SELECT * FROM registered_ai_systems');
  store.close();
  const s2 = open(file);
  const { svc: svc2 } = build(s2);
  const h = svc2.history(id, a.evidenceId, new URLSearchParams());
  assert.equal(h.ok, true);
  assert.deepEqual({ ...h.record, latestIntegrityCheck: null }, { ...a, latestIntegrityCheck: null });
  assert.deepEqual(h.events.map((e) => e.eventType), ['INTEGRITY_CHECKED', 'SUBMITTED']);
  assert.equal(sha(svc2.download(id, a.evidenceId).content), a.sha256);
  assert.deepEqual(raw(file, 'SELECT * FROM registered_ai_systems'), sysBefore, 'registry rows untouched by reopening');
  s2.close();
  // A pre-QW14 database (no evidence tables) gains them without altering existing rows.
  exec(file, 'DROP TABLE evidence_events'); exec(file, 'DROP TABLE evidence_artifacts'); exec(file, 'DROP TABLE evidence_records');
  const s3 = open(file);
  assert.equal(s3.status().available, true);
  assert.deepEqual(raw(file, 'SELECT * FROM registered_ai_systems'), sysBefore);
  assert.deepEqual(counts(file), { records: 0, artifacts: 0, events: 0 });
  s3.close();
});

test('schema constraints refuse forged verification states and actors even from a faulty caller', () => {
  const { file, store, svc, id } = setup();
  const a = svc.create(id, submit()).record;
  store.close();
  const bad = [
    "UPDATE evidence_records SET status = 'VERIFIED'",
    "UPDATE evidence_records SET submitted_by = 'alice'",
    "UPDATE evidence_records SET status = 'WITHDRAWN'", // no reason / time
    "UPDATE evidence_records SET source = 'CONNECTOR'",
    "UPDATE evidence_records SET media_type = 'text/html'",
    `INSERT INTO evidence_events (event_id, evidence_id, system_id, event_type, recorded_at, resulting_revision, actor_verification, submission_key, submission_fingerprint) VALUES ('EVE-X', '${a.evidenceId}', '${id}', 'APPROVED', 'x', 1, 'unverified', 'k', 'f')`,
  ];
  for (const sql of bad) assert.throws(() => exec(file, sql), /constraint/i, sql);
});
