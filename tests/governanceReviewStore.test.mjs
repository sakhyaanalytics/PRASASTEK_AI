import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createControlMappingService } from '../server/application/controlMappingService.mjs';
import { createEvidenceService } from '../server/application/evidenceService.mjs';
import { createGovernanceReviewService } from '../server/application/governanceReviewService.mjs';
import { GOVERNANCE_REVIEW_ERROR_CATALOG as E } from '../server/contracts/governanceReviewContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-15 — governance review persistence: review + event (+ baseline / finding) written atomically
// in the registry database, server-enforced workflow, optimistic concurrency, idempotent replay,
// cross-system isolation, retired systems, context-change detection against stored records, explicit
// refresh before completion, retained baselines, retention triggers, and restart persistence. The
// latest assessment is supplied by a controllable stand-in for the separate history database.

const sha = (b) => createHash('sha256').update(b).digest('hex');
const open = (file) => createSqliteSystemRegistryStore({ filePath: file, capacity: 500 });
const reg = (over = {}) => ({ name: 'Claims Triage Model', purpose: 'Prioritises synthetic insurance claims', owner: 'Claims Operations', systemType: 'ML', domain: 'Insurance', lifecycleStage: 'DEVELOPMENT', ...over });
const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const A = (systemId, n, decision = 'REVIEW_REQUIRED') => ({ eventId: `gae_00000000-0000-4000-8000-00000000000${n}`, aiSystemId: systemId, decision, policyVersion: 'demo-v1', recordedAt: `2026-12-01T0${n}:00:00.000Z`, facts: { legalApplicability: 'PERMITTED', controlStatus: 'UNKNOWN', authorizationStatus: 'UNKNOWN' } });

function build(store, latest) {
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const latestAssessment = (id) => (latest.unavailable ? { ok: false } : { ok: true, record: latest.get(id) ?? null });
  const reviews = createGovernanceReviewService({
    resolveSystem: (id) => registry.resolve(id), store, latestAssessment, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(),
    latestAssessments: () => (latest.unavailable ? { ok: false } : { ok: true, bySystem: new Map(latest) }),
  });
  const mappings = createControlMappingService({ resolveSystem: (id) => registry.resolve(id), store, latestAssessment, latestAssessments: () => ({ ok: true, bySystem: new Map([...latest].map(([k, v]) => [k, v.eventId])) }), generateUuid: randomUUID, now: () => new Date() });
  const evidence = createEvidenceService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now: () => new Date(), findAssessment: (id) => ({ ok: true, record: [...latest.values()].find((a) => a.eventId === id) ?? null }), latestAssessment });
  return { registry, reviews, mappings, evidence };
}
function setup() {
  const env = tempRegistryEnv();
  const store = open(env.AI_SYSTEM_REGISTRY_PATH);
  const latest = new Map();
  const svc = build(store, latest);
  const r = svc.registry.register(reg());
  assert.equal(r.ok, true);
  return { file: env.AI_SYSTEM_REGISTRY_PATH, store, latest, ...svc, id: r.record.id };
}
const createBody = (over = {}) => ({ title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review the recorded governance context of the claims model', justification: 'Newly registered system requires a baseline review', submissionKey: randomUUID(), ...over });
const ctxFp = (svc, id) => { const l = svc.list(id, new URLSearchParams()); assert.equal(l.ok, true); return l.contextFingerprint; };
const act = (s, id, rid, body) => s.reviews.act(id, rid, { submissionKey: randomUUID(), ...body });
const counts = (file) => Object.fromEntries(['governance_reviews', 'governance_review_events', 'governance_review_baselines', 'governance_review_findings'].map((t) => [t, raw(file, `SELECT COUNT(*) AS n FROM ${t}`)[0].n]));
/** Draft → Submitted → In Review. */
function inReview(s) {
  const c = s.reviews.create(s.id, createBody());
  assert.equal(c.ok, true, JSON.stringify(c));
  const rid = c.review.reviewId;
  const sub = act(s, s.id, rid, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: ctxFp(s.reviews, s.id) });
  assert.equal(sub.ok, true, JSON.stringify(sub));
  const st = act(s, s.id, rid, { action: 'START_REVIEW', expectedRevision: 2 });
  assert.equal(st.ok, true);
  return rid;
}

test('full workflow persists atomically and survives reopening the database; nothing else changes', () => {
  const s = setup();
  const a1 = A(s.id, 1);
  s.latest.set(s.id, a1);
  const mapping = s.mappings.create(s.id, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Adjusters act on model output', responsibleOwner: 'Claims Quality', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() });
  assert.equal(mapping.ok, true);
  const bytes = Buffer.from('Synthetic oversight procedure v1\n');
  const ev = s.evidence.create(s.id, { title: 'Oversight procedure', category: 'HUMAN_OVERSIGHT', fileName: 'oversight.txt', declaredMediaType: 'text/plain', contentBase64: bytes.toString('base64'), controlMappingId: mapping.mapping.mappingId, submissionKey: randomUUID() });
  assert.equal(ev.ok, true);
  assert.equal(s.evidence.checkIntegrity(s.id, ev.record.evidenceId, { submissionKey: randomUUID() }).ok, true);
  const mappingHistoryBefore = raw(s.file, 'SELECT * FROM governance_control_mapping_events ORDER BY seq');
  const evidenceBefore = raw(s.file, 'SELECT * FROM evidence_records ORDER BY seq');
  const systemBefore = raw(s.file, 'SELECT * FROM registered_ai_systems');

  const c = s.reviews.create(s.id, createBody());
  assert.equal(c.ok, true); assert.equal(c.status, 201);
  assert.match(c.review.reviewId, /^GRV-[0-9A-F]{16}$/); assert.equal(c.review.status, 'DRAFT'); assert.equal(c.review.requestedBy, null); assert.equal(c.review.actorVerification, 'unverified');
  assert.equal(c.review.currentBaselineId, null, 'nothing captured for a draft');
  const rid = c.review.reviewId;
  assert.deepEqual(counts(s.file), { governance_reviews: 1, governance_review_events: 1, governance_review_baselines: 0, governance_review_findings: 0 });

  const sub = act(s, s.id, rid, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: ctxFp(s.reviews, s.id) });
  assert.equal(sub.ok, true); assert.equal(sub.review.status, 'SUBMITTED'); assert.equal(sub.review.revision, 2);
  const bl = sub.baseline.context;
  assert.deepEqual(bl.assessment, { eventId: a1.eventId, decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1', recordedAt: a1.recordedAt, authorizationStatus: 'UNKNOWN' });
  assert.deepEqual(bl.controlMappings, [{ mappingId: mapping.mapping.mappingId, controlId: 'GC-HUM-01', revision: 1, applicability: 'APPLICABLE', implementationStatus: 'IN_PROGRESS' }]);
  assert.deepEqual(bl.evidence, [{ evidenceId: ev.record.evidenceId, revision: 1, status: 'SUBMITTED', controlMappingId: mapping.mapping.mappingId, sha256: sha(bytes), integrityResult: 'MATCHED' }]);
  assert.deepEqual(bl.system, { revision: 1, owner: 'Claims Operations', lifecycleStage: 'DEVELOPMENT' });
  assert.equal(JSON.stringify(bl).includes(bytes.toString('base64')), false, 'no file content in the baseline');
  assert.equal(act(s, s.id, rid, { action: 'START_REVIEW', expectedRevision: 2 }).review.status, 'IN_REVIEW');
  const f = s.reviews.addFinding(s.id, rid, { category: 'EVIDENCE_GAP', priority: 'HIGH', description: 'Oversight procedure lacks sign-off records', followUpAction: 'Provide sign-off log', expectedRevision: 3, submissionKey: randomUUID() });
  assert.equal(f.ok, true); assert.equal(f.finding.status, 'OPEN'); assert.equal(f.finding.recordedBy, null);
  const rc = act(s, s.id, rid, { action: 'REQUEST_CHANGES', reason: 'Please provide the sign-off log for review', expectedRevision: 4 });
  assert.equal(rc.ok, true); assert.equal(rc.review.status, 'CHANGES_REQUESTED');
  const fu = s.reviews.updateFinding(s.id, rid, f.finding.findingId, { status: 'REMEDIATION_DECLARED', reason: 'Owner states sign-off log was added', expectedRevision: 5, submissionKey: randomUUID() });
  assert.equal(fu.ok, true); assert.equal(fu.finding.status, 'REMEDIATION_DECLARED');
  assert.equal(act(s, s.id, rid, { action: 'RESUME_REVIEW', reason: 'Owner declared remediation; resuming review', expectedRevision: 6 }).review.status, 'IN_REVIEW');
  const done = act(s, s.id, rid, { action: 'COMPLETE_REVIEW', outcome: 'REVIEW_COMPLETED_NO_AUTHORIZATION', reason: 'Findings documented; remediation declared, not verified', expectedRevision: 7, expectedContextFingerprint: ctxFp(s.reviews, s.id) });
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.equal(done.review.status, 'REVIEW_COMPLETED'); assert.equal(done.review.outcome, 'REVIEW_COMPLETED_NO_AUTHORIZATION'); assert.ok(done.review.completedAt);
  assert.deepEqual(counts(s.file), { governance_reviews: 1, governance_review_events: 8, governance_review_baselines: 1, governance_review_findings: 1 });

  // Nothing outside the review tables changed.
  assert.deepEqual(raw(s.file, 'SELECT * FROM governance_control_mapping_events ORDER BY seq'), mappingHistoryBefore);
  assert.deepEqual(raw(s.file, 'SELECT * FROM evidence_records ORDER BY seq'), evidenceBefore);
  assert.deepEqual(raw(s.file, 'SELECT * FROM registered_ai_systems'), systemBefore);
  assert.equal(sha(Buffer.from(raw(s.file, 'SELECT content FROM evidence_artifacts')[0].content)), sha(bytes), 'evidence bytes intact');

  // Final: no further transitions, findings or outcome changes.
  assert.equal(act(s, s.id, rid, { action: 'REQUEST_CHANGES', reason: 'Trying to reopen a final review', expectedRevision: 8 }).error.code, E.INVALID_TRANSITION.code);
  assert.equal(s.reviews.addFinding(s.id, rid, { category: 'OTHER', priority: 'LOW', description: 'Late observation for a final review', followUpAction: 'None needed', expectedRevision: 8, submissionKey: randomUUID() }).error.code, E.FINDING_NOT_ALLOWED.code);

  // Reopen: the same records are read back (restart persistence of the store).
  s.store.close();
  const again = build(open(s.file), s.latest);
  const d = again.reviews.detail(s.id, rid, new URLSearchParams());
  assert.equal(d.ok, true);
  assert.equal(d.review.status, 'REVIEW_COMPLETED'); assert.equal(d.review.revision, 8);
  assert.deepEqual(d.events.map((e) => e.eventType), ['REVIEW_COMPLETED', 'REVIEW_RESUMED', 'FINDING_UPDATED', 'CHANGES_REQUESTED', 'FINDING_RECORDED', 'REVIEW_STARTED', 'SUBMITTED', 'CREATED']);
  assert.ok(d.events.every((e) => e.recordedBy === null && e.actorVerification === 'unverified'));
  assert.equal(d.findings.length, 1); assert.equal(d.contextStatus, 'CURRENT');
  assert.deepEqual(d.originalBaseline.context, bl);
});

test('illegal transitions, stale revisions, replays, submission-key conflicts and one open review per system', () => {
  const s = setup();
  const c = s.reviews.create(s.id, createBody());
  const rid = c.review.reviewId;
  for (const a of [{ action: 'START_REVIEW' }, { action: 'REQUEST_CHANGES', reason: 'Not possible from draft' }, { action: 'RESUME_REVIEW', reason: 'Not possible from draft' }]) {
    const r = act(s, s.id, rid, { ...a, expectedRevision: 1 });
    assert.equal(r.ok, false, a.action); assert.equal(r.error.code, E.INVALID_TRANSITION.code, a.action);
  }
  assert.equal(act(s, s.id, rid, { action: 'COMPLETE_REVIEW', outcome: 'CHANGES_REQUIRED', reason: 'Completing a draft is illegal', expectedRevision: 1, expectedContextFingerprint: ctxFp(s.reviews, s.id) }).error.code, E.INVALID_TRANSITION.code);
  // Duplicate create (one open review per system).
  const dup = s.reviews.create(s.id, createBody({ title: 'Second review' }));
  assert.equal(dup.error.code, E.ACTIVE_REVIEW_EXISTS.code); assert.equal(dup.reviewId, rid);
  // Replay of the same create returns the same review (no duplicate); different details with the same key conflict.
  const key = randomUUID();
  const s2 = setup();
  const first = s2.reviews.create(s2.id, createBody({ submissionKey: key }));
  const replay = s2.reviews.create(s2.id, createBody({ submissionKey: key }));
  assert.equal(replay.ok, true); assert.equal(replay.replayed, true); assert.equal(replay.status, 200); assert.equal(replay.review.reviewId, first.review.reviewId);
  assert.equal(s2.reviews.create(s2.id, createBody({ submissionKey: key, title: 'Different title' })).error.code, E.SUBMISSION_CONFLICT.code);
  assert.equal(counts(s2.file).governance_reviews, 1);
  // Submit, then replay the same submit request: original event returned, no second baseline.
  const fp = ctxFp(s.reviews, s.id);
  const body = { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: fp, submissionKey: randomUUID() };
  const sub = s.reviews.act(s.id, rid, body);
  assert.equal(sub.ok, true);
  const again = s.reviews.act(s.id, rid, body);
  assert.equal(again.ok, true); assert.equal(again.replayed, true); assert.equal(again.event.eventId, sub.event.eventId);
  assert.equal(counts(s.file).governance_review_baselines, 1);
  // A different request with an old revision is stale.
  const stale = act(s, s.id, rid, { action: 'START_REVIEW', expectedRevision: 1 });
  assert.equal(stale.error.code, E.STALE_REVISION.code);
  // Submitting with a fingerprint the server did not compute is refused (context changed).
  const s3 = setup();
  const r3 = s3.reviews.create(s3.id, createBody()).review.reviewId;
  assert.equal(act(s3, s3.id, r3, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: 'f'.repeat(64) }).error.code, E.CONTEXT_CHANGED.code);
  assert.equal(counts(s3.file).governance_review_baselines, 0);
});

test('cross-system access, unknown and fixture systems, missing records', () => {
  const s = setup();
  const other = s.registry.register(reg({ name: 'Fraud Scoring Model' }));
  const rid = inReview(s);
  const f = s.reviews.addFinding(s.id, rid, { category: 'OTHER', priority: 'LOW', description: 'Observation about the system', followUpAction: 'Follow up', expectedRevision: 3, submissionKey: randomUUID() });
  // The review of system A is invisible through system B (read and write).
  assert.equal(s.reviews.detail(other.record.id, rid, new URLSearchParams()).error.code, E.REVIEW_NOT_FOUND.code);
  assert.equal(act(s, other.record.id, rid, { action: 'REQUEST_CHANGES', reason: 'Cross-system attempt to change', expectedRevision: 4 }).error.code, E.REVIEW_NOT_FOUND.code);
  assert.equal(s.reviews.updateFinding(other.record.id, rid, f.finding.findingId, { status: 'WITHDRAWN', reason: 'Cross-system attempt', expectedRevision: 4, submissionKey: randomUUID() }).error.code, E.REVIEW_NOT_FOUND.code);
  // A finding id from another review is not found in this one.
  const s2rid = s.reviews.create(other.record.id, createBody()).review.reviewId;
  assert.equal(s.reviews.updateFinding(other.record.id, s2rid, f.finding.findingId, { status: 'WITHDRAWN', reason: 'Finding from another review', expectedRevision: 1, submissionKey: randomUUID() }).error.code, E.FINDING_NOT_FOUND.code);
  assert.equal(s.reviews.create('AIS-000000000000', createBody()).error.code, E.NOT_FOUND.code);
  assert.equal(s.reviews.create('AI-001', createBody()).error.code, E.FIXTURE_READ_ONLY.code);
  assert.equal(s.reviews.create('../etc', createBody()).error.code, E.INVALID_SYSTEM_ID.code);
  assert.equal(s.reviews.detail(s.id, 'GRV-NOTVALID', new URLSearchParams()).error.code, E.INVALID_REVIEW_ID.code);
  assert.equal(s.reviews.detail(s.id, 'GRV-0000000000000000', new URLSearchParams()).error.code, E.REVIEW_NOT_FOUND.code);
  assert.equal(s.reviews.updateFinding(s.id, rid, 'bad', { status: 'WITHDRAWN', reason: 'Invalid id', expectedRevision: 4, submissionKey: randomUUID() }).error.code, E.INVALID_FINDING_ID.code);
  // Illegal finding transition: Withdrawn is final.
  assert.equal(s.reviews.updateFinding(s.id, rid, f.finding.findingId, { status: 'WITHDRAWN', reason: 'Not a real issue after all', expectedRevision: 4, submissionKey: randomUUID() }).ok, true);
  assert.equal(s.reviews.updateFinding(s.id, rid, f.finding.findingId, { status: 'OPEN', reason: 'Trying to reopen it again', expectedRevision: 5, submissionKey: randomUUID() }).error.code, E.INVALID_FINDING_TRANSITION.code);
});

test('context changes are detected from stored records; completion requires an explicit refresh; the original baseline is retained', () => {
  const s = setup();
  const a1 = A(s.id, 1);
  s.latest.set(s.id, a1);
  const m = s.mappings.create(s.id, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Adjusters act on model output', responsibleOwner: 'Claims Quality', implementationStatus: 'PLANNED', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() }).mapping;
  const evd = s.evidence.create(s.id, { title: 'Model card', category: 'MODEL_EVALUATION', fileName: 'card.txt', declaredMediaType: 'text/plain', contentBase64: Buffer.from('Synthetic model card\n').toString('base64'), submissionKey: randomUUID() }).record;
  const rid = inReview(s);
  const status = () => s.reviews.detail(s.id, rid, new URLSearchParams());
  assert.equal(status().contextStatus, 'CURRENT');
  const original = status().originalBaseline;

  // 1) newer assessment (BLOCKED) — the review keeps its baseline decision; nothing is rewritten.
  s.latest.set(s.id, A(s.id, 2, 'BLOCKED'));
  let d = status();
  assert.equal(d.contextStatus, 'CHANGED'); assert.deepEqual(d.contextChanges.map((c) => c.kind), ['ASSESSMENT_CHANGED']);
  assert.equal(d.currentBaseline.context.assessment.decision, 'REVIEW_REQUIRED', 'baseline not rewritten');
  // 2) mapping update, 3) evidence withdrawal, 4) ownership change.
  assert.equal(s.mappings.update(s.id, m.mappingId, { implementationStatus: 'IMPLEMENTED_DECLARED', expectedAssessmentEventId: A(s.id, 2).eventId, expectedRevision: 1, reason: 'Control now in place', submissionKey: randomUUID() }).ok, true);
  assert.equal(s.evidence.update(s.id, evd.evidenceId, { status: 'WITHDRAWN', reason: 'Outdated model card', expectedRevision: 1, submissionKey: randomUUID() }).ok, true);
  assert.equal(s.registry.change(s.id, 'OWNERSHIP', { owner: 'Claims Analytics', reason: 'Team reorganisation', expectedRevision: 1, submissionKey: randomUUID() }).ok, true);
  d = status();
  assert.deepEqual(d.contextChanges.map((c) => c.kind).sort(), ['ASSESSMENT_CHANGED', 'EVIDENCE_STATUS_CHANGED', 'MAPPING_UPDATED', 'OWNER_CHANGED']);
  assert.equal(s.reviews.list(s.id, new URLSearchParams()).records[0].contextStatus, 'CHANGED');

  // Completion and closure are blocked until the context is explicitly refreshed.
  const fp = d.contextFingerprint;
  for (const a of [{ action: 'COMPLETE_REVIEW', outcome: 'CHANGES_REQUIRED' }, { action: 'CLOSE_WITHOUT_ENDORSEMENT', outcome: 'NOT_ENDORSED' }]) {
    const r = act(s, s.id, rid, { ...a, reason: 'Recording an outcome on stale context', expectedRevision: 3, expectedContextFingerprint: fp });
    assert.equal(r.error.code, E.CONTEXT_REFRESH_REQUIRED.code, a.action);
  }
  const ref = act(s, s.id, rid, { action: 'REFRESH_CONTEXT', reason: 'Reviewed new assessment, mapping, evidence and owner', expectedRevision: 3, expectedContextFingerprint: fp });
  assert.equal(ref.ok, true); assert.equal(ref.review.status, 'IN_REVIEW', 'refresh keeps the status');
  assert.notEqual(ref.review.currentBaselineId, ref.review.originalBaselineId);
  assert.equal(act(s, s.id, rid, { action: 'REFRESH_CONTEXT', reason: 'Nothing changed since refresh', expectedRevision: 4, expectedContextFingerprint: fp }).error.code, E.NO_CONTEXT_CHANGE.code);
  d = status();
  assert.equal(d.contextStatus, 'CURRENT'); assert.equal(d.baselineCount, 2);
  assert.deepEqual(d.originalBaseline, original, 'original baseline retained unchanged');
  assert.equal(d.currentBaseline.context.assessment.decision, 'BLOCKED');
  const closed = act(s, s.id, rid, { action: 'CLOSE_WITHOUT_ENDORSEMENT', outcome: 'NOT_ENDORSED', reason: 'Risk decision is Blocked; review concluded without endorsement', expectedRevision: 4, expectedContextFingerprint: fp });
  assert.equal(closed.ok, true); assert.equal(closed.review.status, 'CLOSED_WITHOUT_ENDORSEMENT'); assert.equal(closed.review.outcome, 'NOT_ENDORSED');
  assert.equal(s.latest.get(s.id).decision, 'BLOCKED', 'risk decision source untouched');

  // Lifecycle change is detected too (a new review on the same system after closure).
  const rid2 = inReview(s);
  assert.equal(s.registry.change(s.id, 'LIFECYCLE', { lifecycleStage: 'TESTING', reason: 'Moving to testing', expectedRevision: 2, submissionKey: randomUUID() }).ok, true);
  assert.deepEqual(s.reviews.detail(s.id, rid2, new URLSearchParams()).contextChanges.map((c) => c.kind), ['LIFECYCLE_CHANGED']);
});

test('assessment history unavailable: context cannot be captured, nothing is written; reads report UNAVAILABLE', () => {
  const s = setup();
  const rid = s.reviews.create(s.id, createBody()).review.reviewId;
  const fp = ctxFp(s.reviews, s.id);
  s.latest.unavailable = true;
  assert.equal(s.reviews.list(s.id, new URLSearchParams()).contextAvailable, false);
  assert.equal(act(s, s.id, rid, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: fp }).error.code, E.CONTEXT_UNAVAILABLE.code);
  assert.equal(counts(s.file).governance_review_baselines, 0);
  s.latest.unavailable = false;
  assert.equal(act(s, s.id, rid, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: fp }).ok, true);
  s.latest.unavailable = true;
  assert.equal(s.reviews.detail(s.id, rid, new URLSearchParams()).contextStatus, 'UNAVAILABLE');
});

test('retired systems: reviews stay readable; creation and every mutation are refused', () => {
  const s = setup();
  const rid = inReview(s);
  for (const [stage, rev] of [['TESTING', 1], ['PRODUCTION', 2], ['RETIRED', 3]]) assert.equal(s.registry.change(s.id, 'LIFECYCLE', { lifecycleStage: stage, reason: 'Lifecycle for review tests', expectedRevision: rev, submissionKey: randomUUID() }).ok, true, stage);
  assert.equal(s.reviews.detail(s.id, rid, new URLSearchParams()).ok, true);
  assert.equal(s.reviews.detail(s.id, rid, new URLSearchParams()).contextChanges.some((c) => c.kind === 'LIFECYCLE_CHANGED'), true);
  assert.equal(act(s, s.id, rid, { action: 'REQUEST_CHANGES', reason: 'Attempt on a retired system', expectedRevision: 3 }).error.code, E.NOT_SUPPORTED.code);
  assert.equal(s.reviews.addFinding(s.id, rid, { category: 'OTHER', priority: 'LOW', description: 'Observation on retired system', followUpAction: 'None needed', expectedRevision: 3, submissionKey: randomUUID() }).error.code, E.NOT_SUPPORTED.code);
  // Creating is refused even after the open review is the only one.
  const s2 = setup();
  for (const [stage, rev] of [['TESTING', 1], ['PRODUCTION', 2], ['RETIRED', 3]]) s2.registry.change(s2.id, 'LIFECYCLE', { lifecycleStage: stage, reason: 'Lifecycle for review tests', expectedRevision: rev, submissionKey: randomUUID() });
  assert.equal(s2.reviews.create(s2.id, createBody()).error.code, E.NOT_SUPPORTED.code);
  assert.equal(counts(s2.file).governance_reviews, 0);
});

test('retention triggers refuse rewriting final outcomes, baselines and history; failed decisions roll back', () => {
  const s = setup();
  const rid = inReview(s);
  const fp = ctxFp(s.reviews, s.id);
  assert.equal(act(s, s.id, rid, { action: 'COMPLETE_REVIEW', outcome: 'FURTHER_REVIEW_REQUIRED', reason: 'More review needed in a later cycle', expectedRevision: 3, expectedContextFingerprint: fp }).ok, true);
  const db = new DatabaseSync(s.file);
  try {
    assert.throws(() => db.prepare("UPDATE governance_reviews SET outcome = 'NOT_ENDORSED' WHERE review_id = ?").run(rid), /final/);
    assert.throws(() => db.prepare('DELETE FROM governance_reviews WHERE review_id = ?').run(rid), /retained/);
    assert.throws(() => db.prepare("UPDATE governance_review_events SET reason = 'rewritten'").run(), /retained/);
    assert.throws(() => db.prepare('DELETE FROM governance_review_events').run(), /retained/);
    assert.throws(() => db.prepare("UPDATE governance_review_baselines SET context = '{}'").run(), /retained/);
    assert.throws(() => db.prepare("INSERT INTO governance_reviews (review_id, system_id, title, review_type, purpose, justification, status, requested_at, updated_at, revision, actor_verification) VALUES ('GRV-00000000000000AA', ?, 't', 'PERIODIC_REVIEW', 'p', 'j', 'APPROVED', 'x', 'x', 1, 'unverified')").run(s.id), /CHECK/);
    assert.throws(() => db.prepare("INSERT INTO governance_reviews (review_id, system_id, title, review_type, purpose, justification, status, requested_at, updated_at, revision, requested_by, actor_verification) VALUES ('GRV-00000000000000AB', ?, 't', 'PERIODIC_REVIEW', 'p', 'j', 'DRAFT', 'x', 'x', 1, 'cro', 'unverified')").run(s.id), /CHECK/);
  } finally { db.close(); }
  // A decision that produces an invalid record throws and leaves nothing behind.
  const s2 = setup();
  const r2 = s2.reviews.create(s2.id, createBody()).review;
  const before = counts(s2.file);
  assert.throws(() => s2.store.mutateReview({ systemId: s2.id, reviewId: r2.reviewId, expectedRevision: 1, submissionKey: randomUUID(), fingerprint: 'x', eventTypes: ['SUBMITTED'], historyCapacity: 300,
    decide: ({ review }) => ({ review: { ...review, revision: 2, status: 'SUBMITTED' }, event: { eventId: 'bad' } }) }), /INVALID_RECORD/);
  assert.deepEqual(counts(s2.file), before);
  assert.equal(raw(s2.file, 'SELECT status, revision FROM governance_reviews')[0].status, 'DRAFT');
});

test('summary: factual counts per system, context-changed and systems without reviews; additive schema on reopen', () => {
  const s = setup();
  s.registry.register(reg({ name: 'Unreviewed System' }));
  const rid = inReview(s);
  s.latest.set(s.id, A(s.id, 1));
  const o = s.reviews.summary(500);
  assert.equal(o.ok, true);
  assert.deepEqual(o.statuses, [{ systemId: s.id, total: 1, draft: 0, submitted: 0, inReview: 1, changesRequested: 0, completed: 0, closedWithoutEndorsement: 0, contextChanged: 1, contextUnknown: 0, openFindings: 0, activeReviewId: rid }]);
  assert.equal(o.systemsWithoutReviews, 1); assert.equal(o.registeredSystems, 2);
  s.store.close();
  const reopened = open(s.file);
  assert.equal(reopened.status().available, true);
  assert.equal(raw(s.file, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'governance_review%'")[0].n, 7);
  reopened.close();
});
