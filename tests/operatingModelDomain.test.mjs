import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  accountabilityMatrix, actionDueState, allowedTransitions, escalationDueState, isTerminal, operatingMetrics, operatingModelCsv, operatingModelMonitoringResults, ownershipComparison,
  scheduleDueState, transitionPrerequisites, CSV_COLUMNS,
} from '../server/domain/operatingModel.mjs';
import {
  GOM_BOUNDARY, GOM_ERROR_CATALOG as E, GOVERNANCE_ACTIVITIES, validateAsOf, validateCandidateQuery, validateCreateAction, validateCreateAssignment, validateCreateEscalation, validateCreateForum,
  validateCreateRole, validateCreateSchedule, validateCreateSession, validateExportQuery, validateOutcome, validatePage, validateReviseRole, validateSessionReference, normalizeKey,
} from '../server/contracts/operatingModelContract.mjs';

// QUICKWIN-25: pure contract and domain checks for the governance operating model. These cover input validation and
// forged-field refusal, the RACI matrix (missing, conflicting and inactive-role cells), the comparison with the QW11
// owner, UTC date-only due states, transition prerequisites, factual metrics, GMR-OPS conditions (with suspended
// semantics) and CSV formula neutralisation. Every expected value below is written out by hand and never computed by
// the code under test.

const SYS = 'AIS-0123456789AB';
const OTHER = 'AIS-BA9876543210';
const ROLE_A = 'GRL-00000000000000A1', ROLE_B = 'GRL-00000000000000B2', ROLE_C = 'GRL-00000000000000C3';
const roleBody = (over = {}) => ({ title: 'AI Governance Lead', category: 'AI_GOVERNANCE_LEAD', description: 'Coordinates the synthetic AI governance programme.', responsibilities: ['Maintain the register'],
  effectiveDate: '2026-12-01', scopeKind: 'ENTERPRISE', declaredActor: 'Synthetic Analyst', submissionKey: '6b0c4f0e-1d2a-4f6b-9c1e-2a3b4c5d6e7f', ...over });
const code = (/** @type {any} */ r) => (r.ok ? 'OK' : r.error.code.replace('GOVERNANCE_OPS_', ''));

test('[1, 3, 4] role validation: categories, CUSTOM label, declared identity only, forged authority / verification / determination fields refused by category', () => {
  assert.equal(code(validateCreateRole(roleBody())), 'OK');
  assert.equal(code(validateCreateRole(roleBody({ category: 'CHIEF_EVERYTHING_OFFICER' }))), 'INVALID_INPUT', 'unknown category');
  assert.equal(code(validateCreateRole(roleBody({ category: 'CUSTOM' }))), 'INVALID_INPUT', 'CUSTOM needs a label');
  assert.equal(code(validateCreateRole(roleBody({ category: 'CUSTOM', customCategoryLabel: 'Model Ethics Steward' }))), 'OK');
  assert.equal(code(validateCreateRole(roleBody({ customCategoryLabel: 'Not custom' }))), 'INVALID_INPUT', 'label only for CUSTOM');
  assert.equal(code(validateCreateRole(roleBody({ effectiveDate: '2026-02-30' }))), 'INVALID_INPUT', 'impossible calendar date');
  assert.equal(code(validateCreateRole(roleBody({ scopeKind: 'AI_SYSTEM' }))), 'INVALID_INPUT', 'AI_SYSTEM scope needs a system id');
  assert.equal(code(validateCreateRole(roleBody({ scopeKind: 'AI_SYSTEM', scopeSystemId: SYS }))), 'OK');
  // forged fields: each is refused with its own category, never stored
  const forged = /** @type {Array<[Record<string, unknown>, string]>} */ ([
    [{ approved: true }, 'AUTHORIZATION_NOT_ACCEPTED'], [{ permissions: ['deploy'] }, 'AUTHORIZATION_NOT_ACCEPTED'], [{ authorizationDecision: 'GRANTED' }, 'AUTHORIZATION_NOT_ACCEPTED'],
    [{ committeeApproved: true }, 'AUTHORIZATION_NOT_ACCEPTED'], [{ effectivenessScore: 92 }, 'DETERMINATION_NOT_ACCEPTED'], [{ iso42001Ready: true }, 'DETERMINATION_NOT_ACCEPTED'],
    [{ isCertified: true }, 'DETERMINATION_NOT_ACCEPTED'], [{ identityVerified: true }, 'VERIFICATION_NOT_ACCEPTED'], [{ assigneeVerification: 'VERIFIED' }, 'VERIFICATION_NOT_ACCEPTED'],
    [{ recordedBy: 'admin' }, 'ACTOR_NOT_ACCEPTED'], [{ email: 'someone@example.test' }, 'ACTOR_NOT_ACCEPTED'], [{ syncOwner: true }, 'SOURCE_CHANGE_NOT_ACCEPTED'],
    [{ notify: ['board'] }, 'NOTIFICATION_NOT_SUPPORTED'], [{ calendarSync: true }, 'NOTIFICATION_NOT_SUPPORTED'], [{ url: 'http://169.254.169.254/' }, 'FETCH_NOT_SUPPORTED'],
    [{ roleId: ROLE_A }, 'STATE_NOT_ACCEPTED'], [{ status: 'ACTIVE' }, 'STATE_NOT_ACCEPTED'], [{ revision: 9 }, 'STATE_NOT_ACCEPTED'],
  ]);
  for (const [extra, expected] of forged) assert.equal(code(validateCreateRole(roleBody(extra))), expected, JSON.stringify(extra));
  // credentials and locations in free text are refused
  assert.equal(code(validateCreateRole(roleBody({ description: 'Use the key AKIAABCDEFGHIJKLMNOP to sign in' }))), 'CREDENTIAL_REFUSED');
  // revisions: changes object, expected revision and reason; an empty change set is refused
  assert.equal(code(validateReviseRole({ changes: { declaredAssignee: 'Synthetic Person B' }, expectedRevision: 1, changeReason: 'New assignee was declared today', declaredActor: 'Analyst', submissionKey: '6b0c4f0e-1d2a-4f6b-9c1e-2a3b4c5d6e70' })), 'OK');
  assert.equal(code(validateReviseRole({ changes: {}, expectedRevision: 1, changeReason: 'Nothing really changed here', declaredActor: 'Analyst', submissionKey: '6b0c4f0e-1d2a-4f6b-9c1e-2a3b4c5d6e70' })), 'INVALID_INPUT');
  assert.equal(code(validateReviseRole({ changes: { roleId: ROLE_B }, expectedRevision: 1, changeReason: 'Trying to change identity', declaredActor: 'Analyst', submissionKey: '6b0c4f0e-1d2a-4f6b-9c1e-2a3b4c5d6e70' })), 'STATE_NOT_ACCEPTED');
  assert.equal(normalizeKey('  AI   Governance LEAD '), 'ai governance lead');
});

test('[6, 12, 18, 22, 26, 30] assignment / forum / schedule / session / escalation / action / reference validation', () => {
  const k = { declaredActor: 'Synthetic Analyst', submissionKey: '7c1d5a1f-2e3b-4a7c-8d2f-3b4c5d6e7f80' };
  assert.equal(code(validateCreateAssignment({ activity: 'EVIDENCE_STEWARDSHIP', roleId: ROLE_A, raci: 'A', rationale: 'Owns evidence stewardship decisions', scopeKind: 'ENTERPRISE', ...k })), 'OK');
  assert.equal(code(validateCreateAssignment({ activity: 'EVIDENCE_STEWARDSHIP', roleId: ROLE_A, raci: 'X', rationale: 'Owns evidence stewardship decisions', scopeKind: 'ENTERPRISE', ...k })), 'INVALID_INPUT');
  assert.equal(code(validateCreateAssignment({ activity: 'DEPLOY_MODELS', roleId: ROLE_A, raci: 'A', rationale: 'Owns evidence stewardship decisions', scopeKind: 'ENTERPRISE', ...k })), 'INVALID_INPUT');
  assert.equal(code(validateCreateAssignment({ activity: 'EVIDENCE_STEWARDSHIP', roleId: 'not-a-role', raci: 'A', rationale: 'Owns evidence stewardship decisions', scopeKind: 'ENTERPRISE', ...k })), 'INVALID_INPUT');
  const forum = { name: 'AI Oversight Board', purpose: 'Illustrative oversight of AI governance matters.', chairRoleId: ROLE_A, participantRoleIds: [ROLE_B, ROLE_C], responsibilities: ['Review escalations'],
    cadence: 'QUARTERLY', scopeKind: 'ENTERPRISE', ...k };
  assert.equal(code(validateCreateForum(forum)), 'OK');
  assert.equal(code(validateCreateForum({ ...forum, participantRoleIds: ['bogus'] })), 'INVALID_INPUT', '[12] participant ids must be role ids');
  assert.equal(code(validateCreateForum({ ...forum, participantRoleIds: [ROLE_B, ROLE_B] })), 'INVALID_INPUT', '[12] participants are distinct');
  assert.equal(code(validateCreateForum({ ...forum, charterReference: 'https://intranet.example/charter' })), 'FETCH_NOT_SUPPORTED', 'a URL in free text is refused (nothing is fetched)');
  const sched = { forumId: 'GFM-0000000000000001', topic: 'Quarterly model risk review', cadence: 'QUARTERLY', declaredCoordinator: 'Synthetic Coordinator', scopeKind: 'ENTERPRISE', ...k };
  assert.equal(code(validateCreateSchedule(sched)), 'OK', '[15] a schedule without a date is valid (NOT_SCHEDULED)');
  assert.equal(code(validateCreateSchedule({ ...sched, nextReviewDate: '2026-13-01' })), 'INVALID_INPUT');
  assert.equal(code(validateCreateSchedule({ ...sched, subjectReferences: [{ sourceType: 'AI_SYSTEM', sourceId: SYS }] })), 'OK');
  assert.equal(code(validateCreateSchedule({ ...sched, subjectReferences: [{ sourceType: 'AI_SYSTEM', sourceId: 'GRV-0000000000000001' }] })), 'INVALID_INPUT', 'id must match its type');
  const sess = { forumId: 'GFM-0000000000000001', title: 'Q4 oversight session', scheduledDate: '2026-12-10', declaredChair: 'Synthetic Chair', agendaTopics: ['Accountability gaps'], ...k };
  assert.equal(code(validateCreateSession(sess)), 'OK');
  assert.equal(code(validateCreateSession({ ...sess, scopeKind: 'ENTERPRISE' })), 'INVALID_INPUT', 'a session takes its forum scope');
  assert.equal(code(validateSessionReference({ sourceType: 'GOVERNANCE_REVIEW', sourceId: 'GRV-0000000000000001', reason: 'Outstanding review to discuss', ...k })), 'OK');
  assert.equal(code(validateSessionReference({ sourceType: 'GOVERNANCE_REVIEW', sourceId: 'GRV-0000000000000001', reason: 'Outstanding review to discuss', closeReview: true, ...k })), 'SOURCE_CHANGE_NOT_ACCEPTED');
  assert.equal(code(validateOutcome({ outcomeType: 'RECOMMENDATION_RECORDED', rationale: 'Recommend reassessment next quarter', declaredDecisionOwner: 'Synthetic Chair', ...k })), 'OK');
  assert.equal(code(validateOutcome({ outcomeType: 'APPROVED', rationale: 'Recommend reassessment next quarter', declaredDecisionOwner: 'Synthetic Chair', ...k })), 'INVALID_INPUT', '[20] no approval outcome type');
  assert.equal(code(validateOutcome({ outcomeType: 'RECOMMENDATION_RECORDED', rationale: 'Recommend reassessment next quarter', declaredDecisionOwner: 'Synthetic Chair', approval: 'GRANTED', ...k })), 'AUTHORIZATION_NOT_ACCEPTED');
  assert.equal(code(validateOutcome({ outcomeType: 'RECOMMENDATION_RECORDED', rationale: 'Recommend reassessment next quarter', declaredDecisionOwner: 'Synthetic Chair', supersedesOutcomeId: 'OOC-0000000000000001', ...k })), 'INVALID_INPUT', 'a correction needs a reason');
  const esc = { concernType: 'UNASSIGNED_ACCOUNTABILITY', activity: 'EVIDENCE_STEWARDSHIP', concern: 'Nobody is accountable for evidence stewardship.', priority: 'HIGH',
    priorityRationale: 'Evidence expiry is close for two systems', declaredOwner: 'Synthetic Governance Lead', scopeKind: 'ENTERPRISE', ...k };
  assert.equal(code(validateCreateEscalation(esc)), 'OK', '[22] accountability escalation names its activity');
  assert.equal(code(validateCreateEscalation({ ...esc, activity: undefined })), 'INVALID_INPUT');
  assert.equal(code(validateCreateEscalation({ ...esc, concernType: 'UNRESOLVED_GOVERNANCE_ALERT', activity: undefined })), 'INVALID_INPUT', 'other concerns reference a record');
  assert.equal(code(validateCreateEscalation({ ...esc, concernType: 'UNRESOLVED_GOVERNANCE_ALERT', activity: undefined, sourceType: 'GOVERNANCE_ALERT', sourceId: 'GAL-0000000000000001' })), 'OK',
    'a QW16 alert is referenced by its GAL id');
  assert.equal(code(validateCreateEscalation({ ...esc, concernType: 'UNRESOLVED_GOVERNANCE_ALERT', activity: undefined, sourceType: 'GOVERNANCE_ALERT', sourceId: 'GAL-1' })), 'INVALID_INPUT',
    'the id pattern of the referenced type is enforced');
  assert.equal(code(validateCreateEscalation({ ...esc, resolveAlert: true })), 'SOURCE_CHANGE_NOT_ACCEPTED', '[25] escalations cannot resolve alerts');
  const act = { sourceKind: 'ESCALATION', sourceId: 'GES-0000000000000001', description: 'Assign an accountable owner for evidence stewardship', declaredOwner: 'Synthetic Lead', ...k };
  assert.equal(code(validateCreateAction(act)), 'OK');
  assert.equal(code(validateCreateAction({ ...act, sourceId: 'OSS-0000000000000001' })), 'INVALID_INPUT', 'source id matches source kind');
  assert.equal(code(validateCreateAction({ ...act, completeCorrectiveAction: 'INA-0000000000000001' })), 'SOURCE_CHANGE_NOT_ACCEPTED', '[29] a QW24 corrective action is never completed from here');
  assert.equal(code(validateCreateAction({ ...act, references: [{ sourceType: 'INCIDENT_ACTION', sourceId: 'INA-0000000000000001' }] })), 'OK', 'referencing is allowed');
});

test('queries: as-of date, pagination bounds, export format and candidate scope', () => {
  assert.deepEqual(validateAsOf(new URLSearchParams(''), '2026-12-07').value, { asOf: '2026-12-07', asOfSource: 'TODAY_UTC' });
  assert.deepEqual(validateAsOf(new URLSearchParams('asOf=2026-11-30'), '2026-12-07').value, { asOf: '2026-11-30', asOfSource: 'REQUESTED' });
  assert.equal(validateAsOf(new URLSearchParams('asOf=2026-11-31'), '2026-12-07').ok, false);
  assert.equal(validateAsOf(new URLSearchParams('when=2026-11-30'), '2026-12-07').ok, false);
  assert.equal(validatePage(new URLSearchParams('limit=201'), ['ACTIVE']).ok, false);
  assert.equal(validatePage(new URLSearchParams('limit=0'), ['ACTIVE']).ok, false);
  assert.equal(validatePage(new URLSearchParams('offset=-1'), ['ACTIVE']).ok, false);
  assert.equal(validatePage(new URLSearchParams('status=DELETED'), ['ACTIVE']).ok, false);
  assert.equal(validatePage(new URLSearchParams('limit=200&offset=5&status=ACTIVE'), ['ACTIVE']).ok, true);
  assert.equal(validateExportQuery(new URLSearchParams('format=xml')).ok, false);
  assert.equal(validateExportQuery(new URLSearchParams('format=csv')).ok, true);
  assert.equal(validateCandidateQuery(new URLSearchParams(`scope=${SYS}`)).ok, true);
  assert.equal(validateCandidateQuery(new URLSearchParams('scope=../../etc')).ok, false);
});

const role = (/** @type {string} */ roleId, /** @type {string} */ title, status = 'ACTIVE', declaredAssignee = /** @type {string | null} */ (null)) => [roleId, { roleId, title, status, declaredAssignee }];
const asg = (/** @type {string} */ id, /** @type {string} */ activity, /** @type {string} */ scopeKey, /** @type {string} */ roleId, /** @type {string} */ raci) => ({ assignmentId: id, activity, scopeKey, roleId, raci, revision: 1 });

test('[6, 7, 8, 10] accountability matrix: one / none / conflicting Accountable, inactive roles never count, NOT_CONFIGURED is not covered; QW11 owner comparison changes nothing', () => {
  const roles = new Map(/** @type {any} */ ([role(ROLE_A, 'Risk Lead', 'ACTIVE', 'Synthetic Person A'), role(ROLE_B, 'Data Lead', 'ACTIVE', 'Synthetic Person B'), role(ROLE_C, 'Old Lead', 'INACTIVE', 'Former Person')]));
  const assignments = [
    asg('RAS-1', 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP', SYS, ROLE_A, 'A'),
    asg('RAS-2', 'RISK_ASSESSMENT_AND_REASSESSMENT', SYS, ROLE_A, 'A'), asg('RAS-3', 'RISK_ASSESSMENT_AND_REASSESSMENT', SYS, ROLE_B, 'A'),
    asg('RAS-4', 'EVIDENCE_STEWARDSHIP', SYS, ROLE_B, 'R'),
    asg('RAS-5', 'MODEL_MONITORING_OVERSIGHT', SYS, ROLE_C, 'A'),
    asg('RAS-6', 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP', OTHER, ROLE_B, 'A'),
  ];
  const cells = accountabilityMatrix({ scopes: ['ENTERPRISE', SYS, OTHER], roles: /** @type {any} */ (roles), assignments });
  assert.equal(cells.length, 30, '3 scopes × 10 activities');
  const at = (/** @type {string} */ s, /** @type {string} */ a) => /** @type {any} */ (cells.find((c) => c.scopeKey === s && c.activity === a));
  assert.equal(at(SYS, 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP').state, 'ACCOUNTABLE_RECORDED');
  assert.equal(at(SYS, 'RISK_ASSESSMENT_AND_REASSESSMENT').state, 'CONFLICTING_ACCOUNTABLE');
  assert.deepEqual(at(SYS, 'RISK_ASSESSMENT_AND_REASSESSMENT').accountable.map((/** @type {any} */ x) => x.roleId), [ROLE_A, ROLE_B], 'both shown, neither chosen');
  assert.equal(at(SYS, 'EVIDENCE_STEWARDSHIP').state, 'NO_ACCOUNTABLE_RECORDED');
  assert.equal(at(SYS, 'MODEL_MONITORING_OVERSIGHT').state, 'NOT_CONFIGURED', 'an A on an INACTIVE role does not count');
  assert.deepEqual(at(SYS, 'MODEL_MONITORING_OVERSIGHT').inactiveRoleAssignments.map((/** @type {any} */ x) => x.assignmentId), ['RAS-5']);
  assert.equal(at('ENTERPRISE', 'EVIDENCE_STEWARDSHIP').state, 'NOT_CONFIGURED');
  assert.equal(cells.filter((c) => c.state === 'ACCOUNTABLE_RECORDED').length, 2);
  const own = ownershipComparison([{ systemId: SYS, name: 'Support Assistant', owner: 'synthetic  person a', lifecycleStage: 'PRODUCTION' },
    { systemId: OTHER, name: 'Pricing Model', owner: 'Pricing Team', lifecycleStage: 'PILOT' }, { systemId: 'AIS-FFFFFFFFFFFF', name: 'Unassigned', owner: 'Ops', lifecycleStage: 'PILOT' }], cells);
  assert.deepEqual(own.map((o) => [o.state, o.gap, o.qw11OwnerChanged]), [['DECLARED_NAMES_MATCH', false, false], ['DECLARED_NAMES_DIFFER', true, false], ['NO_ACCOUNTABLE_RECORDED', true, false]]);
  assert.equal(own[1].qw11Owner, 'Pricing Team', 'the QW11 owner is reported as recorded');
  assert.equal(own[1].qw11OwnerAuthority, 'AUTHORITATIVE_SYSTEM_RECORD');
});

test('[14, 15, 16] UTC date-only due states: missing date is NOT_SCHEDULED (never overdue); cycle completion and cancellation; inactive schedules', () => {
  const asOf = '2026-12-07';
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: null }, [], asOf), 'NOT_SCHEDULED');
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: '2026-12-06' }, [], asOf), 'OVERDUE');
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: '2026-12-07' }, [], asOf), 'DUE_TODAY');
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: '2026-12-08' }, [], asOf), 'UPCOMING');
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: '2026-12-01' }, [{ status: 'OUTCOME_RECORDED', scheduleCycleDate: '2026-12-01' }], asOf), 'OUTCOME_RECORDED_FOR_CYCLE');
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: '2026-12-01' }, [{ status: 'CANCELLED_WITH_REASON', scheduleCycleDate: '2026-12-01' }], asOf), 'CANCELLED_FOR_CYCLE');
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: '2026-12-01' }, [{ status: 'PLANNED', scheduleCycleDate: '2026-12-01' }], asOf), 'OVERDUE', 'a planned session does not complete a cycle');
  assert.equal(scheduleDueState({ status: 'ACTIVE', nextReviewDate: '2026-12-01' }, [{ status: 'OUTCOME_RECORDED', scheduleCycleDate: '2026-09-01' }], asOf), 'OVERDUE', 'an earlier cycle does not count');
  assert.equal(scheduleDueState({ status: 'INACTIVE', nextReviewDate: '2026-01-01' }, [], asOf), 'INACTIVE');
  assert.equal(actionDueState({ status: 'NOT_STARTED', dueDate: null }, asOf), 'NOT_SCHEDULED');
  assert.equal(actionDueState({ status: 'BLOCKED', dueDate: '2026-12-06' }, asOf), 'OVERDUE');
  assert.equal(actionDueState({ status: 'COMPLETED_RECORDED', dueDate: '2026-01-01' }, asOf), 'CLOSED_RECORDED');
  assert.equal(escalationDueState({ status: 'REFERRED', targetReviewDate: '2026-12-01' }, asOf), 'PAST_TARGET');
  assert.equal(escalationDueState({ status: 'OPEN', targetReviewDate: null }, asOf), 'NOT_SCHEDULED');
  assert.equal(escalationDueState({ status: 'CLOSED_RECORDED', targetReviewDate: '2026-01-01' }, asOf), 'CLOSED_RECORDED');
});

test('[19, 24, 27] controlled lifecycles: allowed transitions, terminal states and recorded prerequisites', () => {
  assert.deepEqual(allowedTransitions('session', 'PLANNED'), ['IN_PROGRESS', 'CANCELLED_WITH_REASON']);
  assert.deepEqual(allowedTransitions('session', 'IN_PROGRESS'), ['OUTCOME_RECORDED', 'CANCELLED_WITH_REASON']);
  assert.equal(isTerminal('session', 'OUTCOME_RECORDED'), true);
  assert.equal(isTerminal('session', 'CANCELLED_WITH_REASON'), true);
  assert.deepEqual(allowedTransitions('escalation', 'OPEN'), ['UNDER_REVIEW', 'REFERRED', 'RESPONSE_RECORDED', 'CLOSED_RECORDED']);
  assert.equal(isTerminal('escalation', 'CLOSED_RECORDED'), true);
  assert.deepEqual(allowedTransitions('action', 'BLOCKED'), ['IN_PROGRESS', 'COMPLETED_RECORDED', 'CANCELLED_WITH_REASON']);
  assert.equal(allowedTransitions('action', 'NOT_STARTED').includes('NOT_STARTED'), false);
  assert.equal(isTerminal('action', 'COMPLETED_RECORDED'), true);
  const keys = (/** @type {any[]} */ u) => u.map((x) => x.key);
  assert.deepEqual(keys(transitionPrerequisites('session', 'OUTCOME_RECORDED', {}, { currentOutcomes: 0 })), ['outcomes', 'actualDate', 'discussionSummary']);
  assert.deepEqual(keys(transitionPrerequisites('session', 'OUTCOME_RECORDED', { actualDate: '2026-12-07', discussionSummary: 'Minutes' }, { currentOutcomes: 1 })), []);
  assert.deepEqual(keys(transitionPrerequisites('escalation', 'CLOSED_RECORDED', {})), ['dispositionRationale']);
  assert.deepEqual(keys(transitionPrerequisites('escalation', 'REFERRED', {})), ['referredTo']);
  assert.deepEqual(keys(transitionPrerequisites('action', 'COMPLETED_RECORDED', {})), ['completionRationale']);
  assert.deepEqual(keys(transitionPrerequisites('action', 'BLOCKED', {})), ['statusReason']);
});

test('[33, 34] metrics are counts with populations; empty populations and unreadable sources are NOT_DETERMINED, never success; no score', () => {
  const empty = operatingMetrics({ asOf: '2026-12-07', roles: [], cells: [], ownership: [], forums: [], schedules: [], sessions: [], outcomes: [], escalations: [], actions: [], sourcesAvailable: true });
  for (const k of ['activeRoles', 'accountabilityAssigned', 'activeForums', 'overdueOversight', 'openEscalations', 'overdueActions']) assert.equal(/** @type {any} */ (empty)[k].value, 'NOT_DETERMINED', k);
  const roles = new Map(/** @type {any} */ ([role(ROLE_A, 'Lead')]));
  const cells = accountabilityMatrix({ scopes: ['ENTERPRISE'], roles: /** @type {any} */ (roles), assignments: [asg('RAS-1', 'EVIDENCE_STEWARDSHIP', 'ENTERPRISE', ROLE_A, 'A'), asg('RAS-2', 'GOVERNANCE_REVIEW_COORDINATION', 'ENTERPRISE', ROLE_A, 'R')] });
  const m = operatingMetrics({ asOf: '2026-12-07', roles: [{ status: 'ACTIVE' }, { status: 'INACTIVE' }], cells, ownership: [], forums: [{ status: 'ACTIVE' }],
    schedules: [{ dueState: 'OVERDUE' }, { dueState: 'NOT_SCHEDULED' }, { dueState: 'UPCOMING' }, { dueState: 'INACTIVE' }], sessions: [{ status: 'PLANNED' }, { status: 'OUTCOME_RECORDED' }],
    outcomes: [{ outcomeType: 'ADDITIONAL_REVIEW_REQUESTED', superseded: false }, { outcomeType: 'RECOMMENDATION_RECORDED', superseded: true }],
    escalations: [{ status: 'OPEN', targetReviewDate: '2026-12-01' }, { status: 'CLOSED_RECORDED', targetReviewDate: null }], actions: [{ status: 'IN_PROGRESS', dueDate: '2026-12-06' }, { status: 'NOT_STARTED', dueDate: null }, { status: 'COMPLETED_RECORDED', dueDate: '2026-01-01' }],
    sourcesAvailable: true });
  assert.equal(m.activeRoles.value, '1 of 2');
  assert.equal(m.accountabilityAssigned.value, '1 of 10');
  assert.equal(m.accountabilityMissing.value, '9 of 10');
  assert.match(String(m.accountabilityMissing.note), /^1 with participants but no Accountable; 8 with no assignment at all/);
  assert.equal(m.overdueOversight.value, '1 of 3', 'INACTIVE schedules leave the population; NOT_SCHEDULED stays in it but is not overdue');
  assert.match(String(m.overdueOversight.note), /^1 have no next review date/);
  assert.equal(m.overdueActions.value, '1 of 2');
  assert.equal(m.openEscalations.value, '1 of 2');
  assert.equal(m.awaitingHumanReview.value, '2 of 3', '1 OPEN escalation + 1 current review request, of 2 escalations + 1 current outcome');
  assert.equal(m.sessionsWithOutcomes.value, '1 of 2');
  assert.match(m.noScoreComputed, /No governance-effectiveness, compliance or readiness score is computed/);
  assert.ok(!JSON.stringify(m).match(/%|percent|score":\s*\d/i), 'no percentages or numeric scores');
  const down = operatingMetrics({ asOf: '2026-12-07', roles: [{ status: 'ACTIVE' }], cells, ownership: [], forums: [], schedules: [{ dueState: 'UPCOMING' }], sessions: [], outcomes: [], escalations: [], actions: [{ status: 'IN_PROGRESS', dueDate: null }], sourcesAvailable: false });
  assert.equal(down.accountabilityAssigned.value, 'NOT_DETERMINED', 'an unreadable source is never reported as complete');
  assert.equal(down.overdueActions.value, 'NOT_DETERMINED');
});

test('[35, 36] GMR-OPS conditions: system-scoped only; missing / removed dates and emptied cells never clear an active condition', () => {
  const roles = new Map(/** @type {any} */ ([role(ROLE_A, 'Lead')]));
  const cells = accountabilityMatrix({ scopes: ['ENTERPRISE', SYS], roles: /** @type {any} */ (roles), assignments: [asg('RAS-1', 'EVIDENCE_STEWARDSHIP', SYS, ROLE_A, 'R'), asg('RAS-2', 'EVIDENCE_STEWARDSHIP', 'ENTERPRISE', ROLE_A, 'R')] });
  const base = { systemId: SYS, today: '2026-12-07', cells, schedules: /** @type {any[]} */ ([]), escalations: /** @type {any[]} */ ([]), actions: /** @type {any[]} */ ([]), alertActive: () => false };
  const r1 = operatingModelMonitoringResults(base);
  assert.deepEqual(r1.map((r) => [r.ruleId, r.sourceKey]), [['GMR-OPS-001', 'EVIDENCE_STEWARDSHIP:accountable']], 'only the system-scoped cell; the enterprise cell is a metric, not an alert');
  const emptied = accountabilityMatrix({ scopes: [SYS], roles: /** @type {any} */ (roles), assignments: [] });
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: emptied }), [], 'NOT_CONFIGURED alone raises nothing');
  const kept = operatingModelMonitoringResults({ ...base, cells: emptied, alertActive: (id, key) => id === 'GMR-OPS-001' && key === 'EVIDENCE_STEWARDSHIP:accountable' });
  assert.equal(kept.length, 1); assert.equal(kept[0].context.suspended, true, 'withdrawing every assignment does not clear an active GMR-OPS-001');
  const sched = { scheduleId: 'OSC-0000000000000001', revision: 2, forumId: 'GFM-0000000000000001', topic: 'Quarterly review', nextReviewDate: '2026-12-01', dueState: 'OVERDUE' };
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], schedules: [sched] }).map((r) => r.ruleId), ['GMR-OPS-002']);
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], schedules: [{ ...sched, nextReviewDate: null, dueState: 'NOT_SCHEDULED' }] }), [], 'a schedule never dated is not overdue');
  assert.equal(operatingModelMonitoringResults({ ...base, cells: [], schedules: [{ ...sched, nextReviewDate: null, dueState: 'NOT_SCHEDULED' }], alertActive: () => true })[0].context.suspended, true, 'removing the date keeps an active alert');
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], schedules: [{ ...sched, dueState: 'OUTCOME_RECORDED_FOR_CYCLE' }], alertActive: () => true }), [], 'completing the cycle clears it');
  const action = { actionId: 'OFA-0000000000000001', revision: 1, status: 'IN_PROGRESS', dueDate: '2026-12-06', sourceKind: 'SESSION', sourceId: 'OSS-0000000000000001' };
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], actions: [action] }).map((r) => r.ruleId), ['GMR-OPS-003']);
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], actions: [{ ...action, dueDate: '2026-12-07' }] }), [], 'due today is not past due');
  assert.equal(operatingModelMonitoringResults({ ...base, cells: [], actions: [{ ...action, dueDate: null }], alertActive: () => true }).length, 1);
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], actions: [{ ...action, status: 'COMPLETED_RECORDED' }], alertActive: () => true }), [], 'completion (recorded) clears');
  const esc = { escalationId: 'GES-0000000000000001', revision: 1, status: 'UNDER_REVIEW', targetReviewDate: '2026-12-01', priority: 'HIGH', concernType: 'REGULATORY_REVIEW_GAP' };
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], escalations: [esc] }).map((r) => r.ruleId), ['GMR-OPS-004']);
  assert.deepEqual(operatingModelMonitoringResults({ ...base, cells: [], escalations: [{ ...esc, status: 'CLOSED_RECORDED' }], alertActive: () => true }), []);
  for (const r of [...r1, ...kept]) assert.match(r.description, /not a compliance finding/);
});

test('[43] CSV export: BOM, CRLF, every cell quoted, formula-leading text neutralised', () => {
  const csv = operatingModelCsv({ generatedAt: '2026-12-07T00:00:00.000Z', asOf: '2026-12-07', limitations: ['Declared records only.'] },
    [{ record_type: 'ROLE', record_id: 'GRL-0000000000000001', text: '=HYPERLINK("http://x","click")' }, { record_type: 'ACTION', text: '+SUM(1,2)' }, { record_type: 'ACTION', text: '@cmd' }, { record_type: 'ACTION', text: '-2+3' }]);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.endsWith('\r\n'));
  assert.equal(csv.split('\r\n')[2], CSV_COLUMNS.map((c) => `"${c}"`).join(','));
  for (const bad of ['=HYPERLINK', '+SUM', '@cmd', '-2+3']) assert.ok(!csv.includes(`,"${bad}`), `${bad} is neutralised`);
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"",""click"")"`));
});

test('[4, 38] boundary and domain purity: no permission, approval, determination or score; no cloud SDK imports in the domain core', () => {
  assert.equal(GOM_BOUNDARY.authorizationEffect, 'NONE'); assert.equal(GOM_BOUNDARY.permissionGrant, 'NONE'); assert.equal(GOM_BOUNDARY.committeeApproval, 'NOT_PERFORMED');
  assert.equal(GOM_BOUNDARY.effectivenessScore, 'NOT_COMPUTED'); assert.equal(GOM_BOUNDARY.systemOwnershipEffect, 'NONE'); assert.equal(GOM_BOUNDARY.externalNotification, 'NONE');
  assert.equal(GOM_BOUNDARY.identity, 'DECLARED_IDENTITY_UNVERIFIED');
  assert.equal(GOVERNANCE_ACTIVITIES.length, 10);
  for (const f of ['server/domain/operatingModel.mjs', 'server/contracts/operatingModelContract.mjs', 'server/application/operatingModelService.mjs']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /from ['"](@aws-sdk|aws-sdk|snowflake|@snowflake)/, f);
    assert.doesNotMatch(src, /\bfetch\(|node:http|node:https|node:child_process/, `${f} makes no outbound calls`);
  }
  assert.equal(E.LOCAL_ONLY.status, 403); assert.equal(E.STALE_REVISION.status, 409); assert.equal(E.REQUEST_TOO_LARGE.status, 413);
});
