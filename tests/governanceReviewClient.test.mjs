import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reviewsPath, reviewPath, reviewHistoryPath, findingsPath, findingPath, REVIEW_STATUS_PATH, OUTCOME_LABELS, actionsFor, ACTION_DEFS, FORMAL_APPROVAL_TITLE,
  isReviewListResponse, isReviewDetailResponse, isReviewStatusResponse, classifyReviewListOutcome, classifyReviewDetailOutcome, classifyReviewSaveOutcome, classifyReviewStatusOutcome,
  validateReviewDraft, validateActionDraft, validateFindingDraft, validateFindingStatusDraft, toActionRequest, toFindingRequest, toCreateRequest, reviewCounts, changeText,
} from '../src/governanceReviewClient.mjs';

// QUICKWIN-15 — governance review client helpers: exact-shape validation (nothing approval-like or
// with a verified actor is ever shown), outcome classification, draft checks and request builders.

const SYS = 'AIS-00000000AAAA';
const RID = 'GRV-00000000000000A1';
const AT = '2026-12-01T10:00:00.000Z';
const BOUNDARY = { formalApproval: 'UNAVAILABLE', authorizationStatus: 'UNKNOWN', authorizationEffect: 'NONE', riskDecisionEffect: 'NONE', reviewerIdentity: 'UNVERIFIED', explanation: 'Not approval.' };
const CTX = { system: { revision: 1, owner: 'Risk Team', lifecycleStage: 'DEVELOPMENT' }, assessment: { eventId: 'gae_00000000-0000-4000-8000-0000000000a1', decision: 'BLOCKED', policyVersion: 'demo-v1', recordedAt: AT, authorizationStatus: 'UNKNOWN' }, controlMappings: [], evidence: [] };
const FP = 'c'.repeat(64);
const review = (over = {}) => ({ reviewId: RID, systemId: SYS, title: 'Initial review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Purpose text for review', justification: 'Justification text here', status: 'IN_REVIEW', outcome: null, outcomeRationale: null, requestedAt: AT, submittedAt: AT, completedAt: null, updatedAt: AT, revision: 3, originalBaselineId: 'GRB-00000000000000B1', currentBaselineId: 'GRB-00000000000000B1', requestedBy: null, actorVerification: 'unverified', ...over });
const item = (over = {}) => ({ ...review(), contextStatus: 'CURRENT', contextChangeCount: 0, baselineAssessment: CTX.assessment, findingCounts: { total: 0, open: 0, remediationDeclared: 0, withdrawn: 0 }, ...over });
const listResp = (over = {}) => ({ systemId: SYS, system: { id: SYS, name: 'Model', owner: 'Risk Team', lifecycleStage: 'DEVELOPMENT' }, systemRevision: 1, currentContext: CTX, contextFingerprint: FP, contextAvailable: true, records: [item()], total: 1, activeReviewId: RID, governanceBoundary: BOUNDARY, provenance: { limitations: 'x' }, integrity: { unreadableRecords: 0 }, ...over });
const baseline = { baselineId: 'GRB-00000000000000B1', reviewId: RID, systemId: SYS, capturedAt: AT, captureReason: 'SUBMISSION', context: CTX, contextFingerprint: FP };
const event = (over = {}) => ({ eventId: 'GRE-00000000000000E1', reviewId: RID, systemId: SYS, eventType: 'REVIEW_STARTED', previousStatus: 'SUBMITTED', newStatus: 'IN_REVIEW', outcome: null, reason: null, findingId: null, baselineId: null, recordedAt: AT, resultingRevision: 3, recordedBy: null, actorVerification: 'unverified', ...over });
const detailResp = (over = {}) => ({ systemId: SYS, system: { id: SYS, name: 'Model', owner: 'Risk Team', lifecycleStage: 'DEVELOPMENT' }, systemRevision: 1, review: review(), contextStatus: 'CURRENT', contextChanges: [], currentContext: CTX, contextFingerprint: FP,
  originalBaseline: baseline, currentBaseline: baseline, baselineCount: 1, findings: [], findingCounts: { total: 0, open: 0, remediationDeclared: 0, withdrawn: 0 }, events: [event()], page: { limit: 20, returned: 1, total: 1 }, governanceBoundary: BOUNDARY, provenance: { limitations: 'x' }, integrity: { unreadableRecords: 0 }, ...over });
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });
const http = (status, data) => ({ ok: false, kind: 'http', status, data });

test('paths are encoded and scoped to the system', () => {
  assert.equal(reviewsPath(SYS), `/registry/systems/${SYS}/governance-reviews`);
  assert.equal(reviewPath(SYS, RID), `/registry/systems/${SYS}/governance-reviews/${RID}`);
  assert.equal(reviewHistoryPath(SYS, RID), `${reviewPath(SYS, RID)}/history`);
  assert.equal(findingPath(SYS, RID, 'GRF-1'), `${findingsPath(SYS, RID)}/GRF-1`);
  assert.equal(reviewsPath('a/b'), '/registry/systems/a%2Fb/governance-reviews');
  assert.equal(REVIEW_STATUS_PATH, '/registry/systems/governance-review-status');
});

test('list/detail validation accepts valid shapes and refuses approval outcomes, verified actors and changed boundaries', () => {
  assert.equal(isReviewListResponse(listResp(), SYS), true);
  assert.equal(isReviewListResponse(listResp({ records: [item({ outcome: 'APPROVED' })] }), SYS), false);
  assert.equal(isReviewListResponse(listResp({ records: [item({ requestedBy: 'cro@example.test' })] }), SYS), false);
  assert.equal(isReviewListResponse(listResp({ records: [item({ actorVerification: 'verified' })] }), SYS), false);
  assert.equal(isReviewListResponse(listResp({ governanceBoundary: { ...BOUNDARY, formalApproval: 'AVAILABLE' } }), SYS), false);
  assert.equal(isReviewListResponse(listResp({ records: [item({ systemId: 'AIS-00000000BBBB' })] }), SYS), false, 'cross-system record refused');
  assert.equal(isReviewListResponse(listResp({ records: [item({ contextStatus: 'CHANGED', contextChangeCount: 0 })] }), SYS), false);
  assert.equal(isReviewListResponse(listResp({ contextAvailable: false, currentContext: null, contextFingerprint: null }), SYS), true);
  assert.equal(isReviewDetailResponse(detailResp(), SYS, RID), true);
  assert.equal(isReviewDetailResponse(detailResp(), SYS, 'GRV-00000000000000A2'), false);
  assert.equal(isReviewDetailResponse(detailResp({ events: [event({ recordedBy: 'x' })] }), SYS, RID), false);
  assert.equal(isReviewDetailResponse(detailResp({ contextStatus: 'CHANGED', contextChanges: [{ kind: 'OWNER_CHANGED', subjectId: 'system', previous: 'A', current: 'B' }] }), SYS, RID), true);
  assert.equal(isReviewDetailResponse(detailResp({ contextStatus: 'CHANGED' }), SYS, RID), false);
  const completed = review({ status: 'REVIEW_COMPLETED', outcome: 'NOT_ENDORSED', outcomeRationale: 'x', completedAt: AT });
  assert.equal(isReviewDetailResponse(detailResp({ review: completed }), SYS, RID), false, 'Not Endorsed only by closure');
  assert.equal(isReviewDetailResponse(detailResp({ review: { ...completed, outcome: 'CHANGES_REQUIRED' } }), SYS, RID), true);
});

test('classification: reads never fabricate; writes map codes to reasons and never report success on a bad shape', () => {
  assert.equal(classifyReviewListOutcome(ok(listResp()), SYS).ok, true);
  assert.equal(classifyReviewListOutcome(ok({}), SYS).reason, 'invalid');
  assert.equal(classifyReviewListOutcome({ ok: false, kind: 'network', error: 'x' }, SYS).reason, 'network');
  assert.equal(classifyReviewDetailOutcome(http(404, { error: 'No governance review with this identifier exists for this AI system.' }), SYS, RID).reason, 'not-found');
  assert.equal(classifyReviewDetailOutcome(http(503, {}), SYS, RID).reason, 'unavailable');
  const saved = { review: review(), event: event(), replayed: false, governanceBoundary: BOUNDARY, provenance: {} };
  assert.equal(classifyReviewSaveOutcome(ok(saved), SYS, RID).ok, true);
  assert.equal(classifyReviewSaveOutcome(ok({ ...saved, governanceBoundary: { ...BOUNDARY, authorizationEffect: 'GRANTED' } }), SYS, RID).ok, false);
  assert.equal(classifyReviewSaveOutcome(ok({ ...saved, review: review({ outcome: 'APPROVED' }) }), SYS, RID).ok, false);
  for (const [code, reason] of [['GOVERNANCE_REVIEW_STALE_REVISION', 'stale'], ['GOVERNANCE_REVIEW_CONTEXT_CHANGED', 'context-changed'], ['GOVERNANCE_REVIEW_CONTEXT_REFRESH_REQUIRED', 'refresh-required'],
    ['GOVERNANCE_REVIEW_ACTIVE_REVIEW_EXISTS', 'active-exists'], ['GOVERNANCE_REVIEW_NOT_SUPPORTED', 'unsupported-system'], ['GOVERNANCE_REVIEW_INVALID_TRANSITION', 'invalid-transition']]) {
    assert.equal(classifyReviewSaveOutcome(http(409, { error: 'x', code }), SYS, RID).reason, reason, code);
  }
  const approval = classifyReviewSaveOutcome(http(400, { error: 'Formal approval is unavailable.', code: 'GOVERNANCE_REVIEW_FORMAL_APPROVAL_UNAVAILABLE', fieldErrors: { outcome: 'No' } }), SYS, RID);
  assert.equal(approval.reason, 'approval-unavailable'); assert.equal(approval.fieldErrors.outcome, 'No');
  assert.equal(classifyReviewSaveOutcome(http(409, { error: 'x', code: 'GOVERNANCE_REVIEW_ACTIVE_REVIEW_EXISTS', reviewId: RID }), SYS, null).activeReviewId, RID);
  const status = { statuses: [{ systemId: SYS, total: 2, draft: 0, submitted: 0, inReview: 1, changesRequested: 0, completed: 1, closedWithoutEndorsement: 0, contextChanged: 1, contextUnknown: 0, openFindings: 2, activeReviewId: RID }], systemsWithoutReviews: 3, registeredSystems: 4, contextAvailable: true, governanceBoundary: BOUNDARY, integrity: { unreadableRecords: 0 } };
  assert.equal(isReviewStatusResponse(status), true);
  assert.equal(isReviewStatusResponse({ ...status, statuses: [{ ...status.statuses[0], total: 3 }] }), false, 'counts must add up');
  assert.equal(classifyReviewStatusOutcome(ok(status)).ok, true);
});

test('drafts, actions and request builders', () => {
  assert.deepEqual(validateReviewDraft({ title: 'Initial review', reviewType: 'PERIODIC_REVIEW', purpose: 'Periodic review of the model', justification: 'Quarterly governance cycle' }), {});
  assert.deepEqual(Object.keys(validateReviewDraft({ title: 'x', reviewType: '', purpose: '', justification: 'short' })).sort(), ['justification', 'purpose', 'reviewType', 'title']);
  assert.deepEqual(actionsFor('DRAFT'), ['SUBMIT']);
  assert.deepEqual(actionsFor('IN_REVIEW'), ['REQUEST_CHANGES', 'REFRESH_CONTEXT', 'COMPLETE_REVIEW', 'CLOSE_WITHOUT_ENDORSEMENT']);
  assert.deepEqual(actionsFor('REVIEW_COMPLETED'), []);
  assert.ok(!Object.values(ACTION_DEFS).some((d) => /approve/i.test(d.label)), 'no approve action');
  assert.equal(FORMAL_APPROVAL_TITLE, 'Formal Approval — Unavailable');
  assert.ok(!Object.values(OUTCOME_LABELS).some((l) => /^approved$/i.test(l)));
  assert.deepEqual(validateActionDraft('START_REVIEW', '', ''), {});
  assert.ok(validateActionDraft('REQUEST_CHANGES', 'short', '').reason);
  assert.ok(validateActionDraft('COMPLETE_REVIEW', 'A long enough rationale', '').outcome);
  assert.deepEqual(toActionRequest('COMPLETE_REVIEW', { reason: 'Rationale text', outcome: 'CHANGES_REQUIRED' }, 4, FP, 'k'), { action: 'COMPLETE_REVIEW', expectedRevision: 4, submissionKey: 'k', reason: 'Rationale text', outcome: 'CHANGES_REQUIRED', expectedContextFingerprint: FP });
  assert.deepEqual(toActionRequest('CLOSE_WITHOUT_ENDORSEMENT', { reason: 'Rationale text', outcome: '' }, 4, FP, 'k').outcome, 'NOT_ENDORSED');
  assert.deepEqual(toActionRequest('START_REVIEW', { reason: '  ', outcome: '' }, 2, FP, 'k'), { action: 'START_REVIEW', expectedRevision: 2, submissionKey: 'k' });
  assert.deepEqual(toCreateRequest({ title: 't', reviewType: 'r', purpose: 'p', justification: 'j' }, 'k'), { title: 't', reviewType: 'r', purpose: 'p', justification: 'j', submissionKey: 'k' });
  assert.ok(validateFindingDraft({ category: '', priority: 'HIGH', description: 'Long enough description', followUpAction: 'Follow up', responsibleParty: '' }).category);
  assert.equal(toFindingRequest({ category: 'OTHER', priority: 'LOW', description: 'd', followUpAction: 'f', responsibleParty: ' ' }, 3, 'k').responsibleParty, null);
  assert.ok(validateFindingStatusDraft('WITHDRAWN', 'OPEN', 'Reopening').status);
  assert.deepEqual(validateFindingStatusDraft('OPEN', 'REMEDIATION_DECLARED', 'Owner declared fix'), {});
  assert.deepEqual(reviewCounts([item(), item({ reviewId: 'GRV-00000000000000A2', status: 'CHANGES_REQUESTED' }), item({ reviewId: 'GRV-00000000000000A3', status: 'REVIEW_COMPLETED', outcome: 'CHANGES_REQUIRED', outcomeRationale: 'x', completedAt: AT })]),
    { total: 3, open: 2, inProgress: 1, changesRequested: 1, attention: 1, completed: 1 });
  assert.equal(changeText({ kind: 'OWNER_CHANGED', subjectId: 'system', previous: 'A', current: 'B' }), 'Ownership changed: A → B');
  assert.equal(changeText({ kind: 'EVIDENCE_ADDED', subjectId: 'EVD-1', previous: null, current: 'SUBMITTED' }), 'Evidence submitted EVD-1: SUBMITTED');
});
