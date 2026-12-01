import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  validateCreateReviewRequest, validateReviewActionRequest, validateCreateFindingRequest, validateUpdateFindingRequest, validateReviewHistoryQuery,
  buildReviewContext, compareReviewContexts, isReviewContext, isReviewRecord, isReviewEventRecord, isFindingRecord, REVIEW_TRANSITIONS, REVIEW_OUTCOMES, FINDING_TRANSITIONS,
  GOVERNANCE_REVIEW_ERROR_CATALOG as E, generateReviewId, REVIEW_ID_PATTERN, REVIEW_GOVERNANCE_BOUNDARY,
} from '../server/contracts/governanceReviewContract.mjs';

// QUICKWIN-15 — governance review contract: strict request validation (no approval, actor or
// server-decided fields), the explicit state machine, non-authorizing outcomes only, and context
// comparison based on recorded identifiers/revisions.

const create = (over = {}) => ({ title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review the recorded governance context of the system', justification: 'Newly registered system requires a baseline review', submissionKey: randomUUID(), ...over });
const FP = 'a'.repeat(64);
const action = (over = {}) => ({ action: 'START_REVIEW', expectedRevision: 2, submissionKey: randomUUID(), ...over });

test('create: valid request accepted and normalized; review type, purpose and justification validated', () => {
  const ok = validateCreateReviewRequest(create({ title: '  Initial   governance review ' }));
  assert.equal(ok.ok, true); assert.equal(ok.value.title, 'Initial governance review');
  for (const [over, field] of [[{ reviewType: 'APPROVAL_REVIEW' }, 'reviewType'], [{ reviewType: undefined }, 'reviewType'], [{ purpose: 'too short' }, 'purpose'], [{ justification: '' }, 'justification'],
    [{ title: 'abc' }, 'title'], [{ title: 'x'.repeat(151) }, 'title'], [{ purpose: 'Bad\u0007control chars in purpose text' }, 'purpose'], [{ submissionKey: 'nope' }, 'submissionKey']]) {
    const r = validateCreateReviewRequest(create(over));
    assert.equal(r.ok, false, JSON.stringify(over)); assert.equal(r.error.code, E.INVALID_INPUT.code); assert.ok(r.fieldErrors[field], field);
  }
  assert.equal(validateCreateReviewRequest(null).ok, false);
  assert.equal(validateCreateReviewRequest([]).ok, false);
});

test('create: forged server-decided, actor and approval fields are refused (approval with its own code)', () => {
  for (const k of ['reviewId', 'status', 'revision', 'requestedAt', 'baseline', 'decision', 'assessmentEventId', 'contextFingerprint']) {
    const r = validateCreateReviewRequest(create({ [k]: 'x' }));
    assert.equal(r.ok, false, k); assert.equal(r.error.code, E.INVALID_INPUT.code, k); assert.ok(r.fieldErrors.serverDecided, k);
  }
  for (const k of ['reviewer', 'reviewedBy', 'requestedBy', 'actor', 'actorVerification', 'role']) {
    const r = validateCreateReviewRequest(create({ [k]: 'Chief Risk Officer' }));
    assert.equal(r.ok, false, k); assert.ok(r.fieldErrors.actor, k);
  }
  for (const k of ['approved', 'approval', 'authorization', 'authorizationStatus', 'formalApproval', 'eligibleForApproval', 'signature']) {
    const r = validateCreateReviewRequest(create({ [k]: true }));
    assert.equal(r.ok, false, k); assert.equal(r.error.code, E.FORMAL_APPROVAL_UNAVAILABLE.code, k); assert.ok(r.fieldErrors.approval, k);
  }
  const unknown = validateCreateReviewRequest(create({ colour: 'blue' }));
  assert.equal(unknown.ok, false); assert.ok(unknown.fieldErrors.form);
});

test('actions: reason/outcome/fingerprint rules per action; approval actions and outcomes refused', () => {
  assert.equal(validateReviewActionRequest(action()).ok, true);
  assert.equal(validateReviewActionRequest(action({ action: 'SUBMIT', expectedContextFingerprint: FP })).ok, true);
  const noFp = validateReviewActionRequest(action({ action: 'SUBMIT' }));
  assert.equal(noFp.ok, false); assert.ok(noFp.fieldErrors.expectedContextFingerprint);
  const fpNotUsed = validateReviewActionRequest(action({ expectedContextFingerprint: FP }));
  assert.equal(fpNotUsed.ok, false);
  for (const a of ['REQUEST_CHANGES', 'RESUME_REVIEW']) {
    const r = validateReviewActionRequest(action({ action: a }));
    assert.equal(r.ok, false, a); assert.ok(r.fieldErrors.reason, a);
    assert.equal(validateReviewActionRequest(action({ action: a, reason: 'Short' })).ok, false, 'reason minimum');
    assert.equal(validateReviewActionRequest(action({ action: a, reason: 'Evidence of human oversight is needed' })).ok, true, a);
  }
  const complete = { action: 'COMPLETE_REVIEW', reason: 'Findings documented; no authorization conferred', expectedContextFingerprint: FP };
  for (const o of ['FURTHER_REVIEW_REQUIRED', 'CHANGES_REQUIRED', 'REVIEW_COMPLETED_NO_AUTHORIZATION']) assert.equal(validateReviewActionRequest(action({ ...complete, outcome: o })).ok, true, o);
  const notEndorsedOnComplete = validateReviewActionRequest(action({ ...complete, outcome: 'NOT_ENDORSED' }));
  assert.equal(notEndorsedOnComplete.ok, false); assert.ok(notEndorsedOnComplete.fieldErrors.outcome);
  assert.equal(validateReviewActionRequest(action({ ...complete, action: 'CLOSE_WITHOUT_ENDORSEMENT', outcome: 'NOT_ENDORSED' })).ok, true);
  assert.equal(validateReviewActionRequest(action({ ...complete, outcome: undefined })).ok, false, 'outcome required');
  assert.equal(validateReviewActionRequest(action({ outcome: 'CHANGES_REQUIRED' })).ok, false, 'no outcome on start');
  for (const o of ['APPROVED', 'approved', 'AUTHORIZED', 'ELIGIBLE_FOR_APPROVAL', 'ENDORSED']) {
    const r = validateReviewActionRequest(action({ ...complete, outcome: o }));
    assert.equal(r.ok, false, o); assert.equal(r.error.code, E.FORMAL_APPROVAL_UNAVAILABLE.code, o);
  }
  for (const a of ['APPROVE', 'approve', 'AUTHORIZE', 'SIGN_OFF']) {
    const r = validateReviewActionRequest(action({ action: a }));
    assert.equal(r.ok, false, a); assert.equal(r.error.code, E.FORMAL_APPROVAL_UNAVAILABLE.code, a);
  }
  const forged = validateReviewActionRequest(action({ approved: true }));
  assert.equal(forged.error.code, E.FORMAL_APPROVAL_UNAVAILABLE.code);
  const actor = validateReviewActionRequest(action({ reviewedBy: 'cro@example.test' }));
  assert.equal(actor.ok, false); assert.ok(actor.fieldErrors.actor);
  assert.equal(validateReviewActionRequest(action({ action: 'DELETE' })).ok, false);
  assert.equal(validateReviewActionRequest(action({ expectedRevision: 0 })).ok, false);
});

test('findings: category, priority, text bounds; status changes only declare remediation', () => {
  const f = { category: 'EVIDENCE_GAP', priority: 'HIGH', description: 'No oversight evidence has been submitted', followUpAction: 'Submit the oversight procedure', expectedRevision: 3, submissionKey: randomUUID() };
  assert.equal(validateCreateFindingRequest(f).ok, true);
  assert.equal(validateCreateFindingRequest({ ...f, responsibleParty: 'Claims Quality' }).value.responsibleParty, 'Claims Quality');
  for (const [over, field] of [[{ category: 'VIOLATION' }, 'category'], [{ priority: 'CRITICAL' }, 'priority'], [{ description: 'short' }, 'description'], [{ followUpAction: '' }, 'followUpAction'], [{ responsibleParty: 'x' }, 'responsibleParty']]) {
    const r = validateCreateFindingRequest({ ...f, ...over });
    assert.equal(r.ok, false, field); assert.ok(r.fieldErrors[field], field);
  }
  assert.ok(validateCreateFindingRequest({ ...f, findingId: 'GRF-0000000000000001' }).fieldErrors.serverDecided);
  const u = { status: 'REMEDIATION_DECLARED', reason: 'Owner states the procedure is drafted', expectedRevision: 4, submissionKey: randomUUID() };
  assert.equal(validateUpdateFindingRequest(u).ok, true);
  for (const s of ['VERIFIED', 'CLOSED', 'RESOLVED']) { const r = validateUpdateFindingRequest({ ...u, status: s }); assert.equal(r.ok, false, s); assert.ok(r.fieldErrors.status); }
  assert.equal(validateUpdateFindingRequest({ ...u, reason: '' }).ok, false);
  assert.deepEqual(FINDING_TRANSITIONS.WITHDRAWN, []);
});

test('state machine is explicit; outcomes are non-authorizing only', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(REVIEW_TRANSITIONS).map(([k, t]) => [k, [t.from.join('|'), t.to]])), {
    SUBMIT: ['DRAFT', 'SUBMITTED'], START_REVIEW: ['SUBMITTED', 'IN_REVIEW'], REQUEST_CHANGES: ['IN_REVIEW', 'CHANGES_REQUESTED'], RESUME_REVIEW: ['CHANGES_REQUESTED', 'IN_REVIEW'],
    REFRESH_CONTEXT: ['SUBMITTED|IN_REVIEW|CHANGES_REQUESTED', null], COMPLETE_REVIEW: ['IN_REVIEW', 'REVIEW_COMPLETED'], CLOSE_WITHOUT_ENDORSEMENT: ['IN_REVIEW', 'CLOSED_WITHOUT_ENDORSEMENT'],
  });
  assert.deepEqual(REVIEW_OUTCOMES, ['FURTHER_REVIEW_REQUIRED', 'CHANGES_REQUIRED', 'REVIEW_COMPLETED_NO_AUTHORIZATION', 'NOT_ENDORSED']);
  assert.ok(!REVIEW_OUTCOMES.some((o) => /APPROV|AUTHORIZED$|ELIGIBLE/.test(o)));
  assert.equal(REVIEW_GOVERNANCE_BOUNDARY.formalApproval, 'UNAVAILABLE'); assert.equal(REVIEW_GOVERNANCE_BOUNDARY.authorizationStatus, 'UNKNOWN');
  assert.match(generateReviewId(randomUUID), REVIEW_ID_PATTERN);
  const q = (s) => validateReviewHistoryQuery(new URLSearchParams(s));
  assert.equal(q('').limit, 20); assert.equal(q('limit=50').limit, 50);
  for (const s of ['limit=0', 'limit=51', 'limit=x', 'x=1', 'limit=1&limit=2']) assert.equal(q(s).ok, false, s);
});

const reg = (over = {}) => ({ record: { owner: 'Claims Ops', lifecycleStage: 'DEVELOPMENT' }, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0, ...over });
const A1 = { eventId: 'gae_00000000-0000-4000-8000-000000000001', decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1', recordedAt: '2026-12-01T09:00:00.000Z', facts: { authorizationStatus: 'UNKNOWN' } };
const M = (id, rev = 1, impl = 'IN_PROGRESS') => ({ mappingId: `CMP-000000000000000${id}`, controlId: 'GC-HUM-01', revision: rev, applicability: 'APPLICABLE', implementationStatus: impl });
const EV = (id, rev = 1, status = 'SUBMITTED') => ({ evidenceId: `EVD-000000000000000${id}`, revision: rev, status, controlMapping: null, sha256: 'b'.repeat(64) });

test('context: built from stored records only, canonical and exact-shape checked', () => {
  const c = buildReviewContext(reg({ mappings: [M(2), M(1)], evidence: [EV(1)], integrity: new Map([['EVD-0000000000000001', { result: 'MATCHED' }]]) }), A1);
  assert.equal(isReviewContext(c), true);
  assert.deepEqual(c.controlMappings.map((m) => m.mappingId), ['CMP-0000000000000001', 'CMP-0000000000000002'], 'sorted by id');
  assert.deepEqual(c.assessment, { eventId: A1.eventId, decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1', recordedAt: A1.recordedAt, authorizationStatus: 'UNKNOWN' });
  assert.equal(c.evidence[0].integrityResult, 'MATCHED');
  assert.equal(Object.hasOwn(c.evidence[0], 'content'), false, 'file content never copied');
  assert.equal(buildReviewContext(reg(), null).assessment, null, 'Not Assessed stays null');
  assert.equal(isReviewContext({ ...c, extra: 1 }), false);
  assert.equal(isReviewContext({ ...c, controlMappings: [...c.controlMappings].reverse() }), false, 'unsorted refused');
});

test('context comparison detects assessments, ownership, lifecycle, mapping and evidence changes by recorded ids/revisions', () => {
  const base = buildReviewContext(reg({ mappings: [M(1)], evidence: [EV(1)] }), null);
  assert.deepEqual(compareReviewContexts(base, base), []);
  const kinds = (cur) => compareReviewContexts(base, cur).map((c) => c.kind);
  assert.deepEqual(kinds(buildReviewContext(reg({ mappings: [M(1)], evidence: [EV(1)] }), A1)), ['ASSESSMENT_RECORDED']);
  const withA = buildReviewContext(reg({ mappings: [M(1)], evidence: [EV(1)] }), A1);
  assert.deepEqual(compareReviewContexts(withA, buildReviewContext(reg({ mappings: [M(1)], evidence: [EV(1)] }), { ...A1, eventId: 'gae_00000000-0000-4000-8000-000000000002', decision: 'BLOCKED' })).map((c) => [c.kind, c.previous, c.current]), [['ASSESSMENT_CHANGED', 'REVIEW_REQUIRED', 'BLOCKED']]);
  assert.deepEqual(kinds(buildReviewContext(reg({ record: { owner: 'New Owner', lifecycleStage: 'DEVELOPMENT' }, revision: 2, mappings: [M(1)], evidence: [EV(1)] }), null)), ['OWNER_CHANGED']);
  assert.deepEqual(kinds(buildReviewContext(reg({ record: { owner: 'Claims Ops', lifecycleStage: 'TESTING' }, revision: 2, mappings: [M(1)], evidence: [EV(1)] }), null)), ['LIFECYCLE_CHANGED']);
  assert.deepEqual(kinds(buildReviewContext(reg({ mappings: [M(1, 2, 'IMPLEMENTED_DECLARED')], evidence: [EV(1)] }), null)), ['MAPPING_UPDATED']);
  assert.deepEqual(kinds(buildReviewContext(reg({ mappings: [M(1), M(2)], evidence: [EV(1)] }), null)), ['MAPPING_ADDED']);
  assert.deepEqual(kinds(buildReviewContext(reg({ mappings: [M(1)], evidence: [EV(1, 2, 'WITHDRAWN')] }), null)), ['EVIDENCE_STATUS_CHANGED']);
  assert.deepEqual(kinds(buildReviewContext(reg({ mappings: [M(1)], evidence: [EV(1), EV(2)] }), null)), ['EVIDENCE_ADDED']);
  assert.deepEqual(kinds(buildReviewContext(reg({ mappings: [M(1)], evidence: [EV(1)], integrity: new Map([['EVD-0000000000000001', { result: 'MISMATCH' }]]) }), null)), ['EVIDENCE_INTEGRITY_CHANGED']);
});

test('record checks enforce status/outcome invariants and null actors', () => {
  const at = '2026-12-01T10:00:00.000Z';
  const r = { reviewId: 'GRV-0000000000000001', systemId: 'AIS-000000000001', title: 'Initial review', reviewType: 'PERIODIC_REVIEW', purpose: 'Periodic review purpose text', justification: 'Periodic justification text', status: 'DRAFT', outcome: null, outcomeRationale: null,
    requestedAt: at, submittedAt: null, completedAt: null, updatedAt: at, revision: 1, originalBaselineId: null, currentBaselineId: null, requestedBy: null, actorVerification: 'unverified' };
  assert.equal(isReviewRecord(r), true);
  assert.equal(isReviewRecord({ ...r, requestedBy: 'someone' }), false);
  assert.equal(isReviewRecord({ ...r, actorVerification: 'verified' }), false);
  assert.equal(isReviewRecord({ ...r, outcome: 'APPROVED' }), false);
  const done = { ...r, status: 'REVIEW_COMPLETED', outcome: 'REVIEW_COMPLETED_NO_AUTHORIZATION', outcomeRationale: 'Documented findings only', completedAt: at, submittedAt: at, originalBaselineId: 'GRB-0000000000000001', currentBaselineId: 'GRB-0000000000000001', revision: 5 };
  assert.equal(isReviewRecord(done), true);
  assert.equal(isReviewRecord({ ...done, outcome: 'NOT_ENDORSED' }), false, 'Not Endorsed only via closure');
  assert.equal(isReviewRecord({ ...done, outcome: null }), false);
  const ev = { eventId: 'GRE-0000000000000001', reviewId: r.reviewId, systemId: r.systemId, eventType: 'REVIEW_COMPLETED', previousStatus: 'IN_REVIEW', newStatus: 'REVIEW_COMPLETED', outcome: 'CHANGES_REQUIRED', reason: 'Rationale for the outcome', findingId: null, baselineId: 'GRB-0000000000000001', recordedAt: at, resultingRevision: 5, recordedBy: null, actorVerification: 'unverified' };
  assert.equal(isReviewEventRecord(ev), true);
  assert.equal(isReviewEventRecord({ ...ev, previousStatus: 'DRAFT' }), false, 'illegal transition never stored');
  assert.equal(isReviewEventRecord({ ...ev, outcome: 'APPROVED' }), false);
  assert.equal(isReviewEventRecord({ ...ev, recordedBy: 'x' }), false);
  const f = { findingId: 'GRF-0000000000000001', reviewId: r.reviewId, systemId: r.systemId, category: 'OTHER', priority: 'LOW', description: 'Observation text here', followUpAction: 'Do this', responsibleParty: null, status: 'OPEN', statusReason: null, recordedAt: at, updatedAt: at, recordedBy: null, actorVerification: 'unverified' };
  assert.equal(isFindingRecord(f), true);
  assert.equal(isFindingRecord({ ...f, status: 'VERIFIED' }), false);
});
