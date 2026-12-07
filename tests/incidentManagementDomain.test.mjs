import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  transitionKind, allowedTransitions, transitionPrerequisites, closurePrerequisites, unresolvedItems, reportingConcluded, overviewCounts, incidentMonitoringResults, incidentCsv, CSV_COLUMNS,
} from '../server/domain/incidentManagement.mjs';
import {
  INC_ERROR_CATALOG as E, INC_BOUNDARY, INC_LIMITATIONS, validateRegisterIncidentRequest, validateTriageRequest, validateTriageState, validateTransitionRequest, validateClosureRequest, validateLinkRequest,
  validateRecordActionRequest, validateReviseActionRequest, validateReportingReviewRequest, validatePostReviewRequest, validateListQuery, validateExportQuery, declaredTime, generateId, normalizeKey,
} from '../server/contracts/incidentManagementContract.mjs';
import { evaluateConditions, reconcileAlerts } from '../server/domain/governanceMonitoring.mjs';

// QUICKWIN-24 — pure incident domain and contract: lifecycle, prerequisites, unresolved items, counts with denominators,
// GMR-INC conditions (missing information never clears), deterministic CSV, and strict request validation that refuses
// forged identity / verification / legal determinations / execution / fetching / server-decided state. Expected values
// are written out independently of the implementation.

const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const NOW = new Date('2026-12-07T12:00:00Z');
const reg = (over = {}) => ({ title: 'Assistant quoted an outdated refund window', description: 'Synthetic: the assistant quoted a 14-day refund window instead of 30 days.',
  category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT', detectionSource: 'USER_OR_CUSTOMER_REPORT', reporterName: 'Synthetic Support Agent', submissionKey: KEY, ...over });

test('[1, 9] lifecycle: one step forward, re-triage to TRIAGED, reopen only CLOSED → INVESTIGATING; closure is its own request', () => {
  assert.equal(transitionKind('REPORTED', 'TRIAGED'), 'FORWARD');
  assert.equal(transitionKind('TRIAGED', 'INVESTIGATING'), 'FORWARD');
  assert.equal(transitionKind('RECOVERING', 'POST_INCIDENT_REVIEW'), 'FORWARD');
  assert.equal(transitionKind('POST_INCIDENT_REVIEW', 'CLOSED'), 'CLOSE');
  assert.equal(transitionKind('REPORTED', 'INVESTIGATING'), null, 'no skipping');
  assert.equal(transitionKind('INVESTIGATING', 'REPORTED'), null, 'never back to REPORTED');
  assert.equal(transitionKind('RESPONSE_IN_PROGRESS', 'TRIAGED'), 'RETRIAGE');
  assert.equal(transitionKind('TRIAGED', 'TRIAGED'), null);
  assert.equal(transitionKind('REPORTED', 'CLOSED'), null);
  assert.equal(transitionKind('CLOSED', 'INVESTIGATING'), 'REOPEN');
  assert.equal(transitionKind('CLOSED', 'TRIAGED'), null);
  assert.equal(transitionKind('NOPE', 'TRIAGED'), null);
  assert.deepEqual(allowedTransitions('REPORTED'), ['TRIAGED']);
  assert.deepEqual(allowedTransitions('INVESTIGATING'), ['TRIAGED', 'RESPONSE_IN_PROGRESS']);
  assert.deepEqual(allowedTransitions('POST_INCIDENT_REVIEW'), ['TRIAGED'], 'CLOSED only through closure');
  assert.deepEqual(allowedTransitions('CLOSED'), ['INVESTIGATING']);
  assert.equal(transitionPrerequisites({ from: 'REPORTED', to: 'TRIAGED', assignedOwner: null }).length, 1);
  assert.deepEqual(transitionPrerequisites({ from: 'REPORTED', to: 'TRIAGED', assignedOwner: 'Owner' }), []);
});

test('[20, 21] closure prerequisites are reported item by item; evidence exception is explicit; unresolved items recorded', () => {
  const none = closurePrerequisites({ status: 'RECOVERING', postReviewRevision: 0, openActionIds: ['INA-B', 'INA-A'], dispositions: [{ actionId: 'INA-Z' }], admissibleEvidenceCount: 0, evidenceException: null });
  assert.equal(none.met, false);
  assert.deepEqual(none.unmet.map((u) => u.key), ['status', 'postIncidentReview', 'actionDispositions', 'actionDispositions', 'evidenceException']);
  assert.match(none.unmet[2].message, /INA-A, INA-B/);
  assert.match(none.unmet[3].message, /INA-Z/);
  assert.equal(none.evidenceBasisState, null);
  const exc = closurePrerequisites({ status: 'POST_INCIDENT_REVIEW', postReviewRevision: 1, openActionIds: ['INA-A'], dispositions: [{ actionId: 'INA-A' }], admissibleEvidenceCount: 0, evidenceException: 'Transcripts held by support.' });
  assert.deepEqual(exc, { met: true, unmet: [], evidenceBasisState: 'EXCEPTION_DOCUMENTED' });
  assert.equal(closurePrerequisites({ status: 'POST_INCIDENT_REVIEW', postReviewRevision: 2, openActionIds: [], dispositions: [], admissibleEvidenceCount: 1, evidenceException: null }).evidenceBasisState, 'EVIDENCE_LINKED');
  assert.deepEqual(unresolvedItems({ openActionIds: ['INA-A'], investigationStatus: 'IN_PROGRESS', regulatoryReviewRequired: true, reportingConcluded: false, rootCauseState: 'HYPOTHESIS_RECORDED' }), [
    '1 response action(s) remain open (disposed at closure, not completed).', 'Investigation status is IN_PROGRESS, not CONCLUDED_RECORDED.',
    'A regulatory reporting review is marked as required and no concluded human review is recorded.', 'Root cause: HYPOTHESIS_RECORDED (no recorded causal conclusion).']);
  assert.deepEqual(unresolvedItems({ openActionIds: [], investigationStatus: 'CONCLUDED_RECORDED', regulatoryReviewRequired: true, reportingConcluded: true, rootCauseState: 'CONCLUSION_RECORDED' }), []);
  assert.equal(unresolvedItems({ openActionIds: [], investigationStatus: 'CONCLUDED_RECORDED', regulatoryReviewRequired: false, reportingConcluded: false, rootCauseState: null })[0], 'Root cause: NOT_DETERMINED (no recorded causal conclusion).');
});

test('[17] reporting concluded uses the latest review per reference; overview counts state the denominator and count UNDETERMINED', () => {
  assert.equal(reportingConcluded([]), false);
  assert.equal(reportingConcluded([{ requirementId: 'R1', disposition: 'NOT_RELEVANT_RECORDED', seq: 1 }, { requirementId: 'R1', disposition: 'LEGAL_REVIEW_REQUIRED', seq: 2 }]), false, 'a later open review supersedes');
  assert.equal(reportingConcluded([{ requirementId: 'R1', disposition: 'LEGAL_REVIEW_REQUIRED', seq: 1 }, { requirementId: null, disposition: 'REVIEW_COMPLETED_RECORDED', seq: 2 }]), true);
  const o = overviewCounts([{ status: 'REPORTED', severity: 'UNDETERMINED', classification: 'SUSPECTED' }, { status: 'CLOSED', severity: 'HIGH', classification: 'CONFIRMED_RECORDED' },
    { status: 'INVESTIGATING', severity: 'UNDETERMINED', classification: 'UNDETERMINED' }]);
  assert.equal(o.denominator, 3); assert.equal(o.open, 2); assert.equal(o.closed, 1); assert.equal(o.undeterminedSeverity, 2);
  assert.match(o.denominatorMeaning, /primary or an explicitly linked affected system/);
  assert.deepEqual(o.bySeverity, { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, UNDETERMINED: 2 });
  assert.deepEqual(o.byStatus, { REPORTED: 1, TRIAGED: 0, INVESTIGATING: 1, RESPONSE_IN_PROGRESS: 0, RECOVERING: 0, POST_INCIDENT_REVIEW: 0, CLOSED: 1 });
  assert.deepEqual(o.byClassification, { SUSPECTED: 1, CONFIRMED_RECORDED: 1, UNDETERMINED: 1, NOT_SUBSTANTIATED_RECORDED: 0 });
  assert.equal(overviewCounts([]).denominator, 0);
});

test('[33, 34, 35] GMR-INC conditions from recorded dates/states; missing dates never clear an active condition; closure clears nothing', () => {
  const inc = (over = {}) => ({ incidentId: 'INC-1', revision: 3, status: 'REPORTED', severity: 'UNDETERMINED', title: 'T', triageDueOn: '2026-12-01', regulatoryReviewRequired: false, ...over });
  const act = (over = {}) => ({ actionId: 'INA-1', incidentId: 'INC-1', revision: 1, status: 'IN_PROGRESS', actionType: 'CONTAINMENT', targetDate: '2026-12-05', ...over });
  const run = (/** @type {any} */ x, active = () => false) => incidentMonitoringResults({ incidents: x.incidents, actions: x.actions ?? [], reviews: x.reviews ?? [], today: '2026-12-07', alertActive: active });
  let r = run({ incidents: [inc()], actions: [act()] });
  assert.deepEqual(r.map((x) => [x.ruleId, x.sourceKey]), [['GMR-INC-001', 'INC-1:triage'], ['GMR-INC-002', 'INA-1']]);
  assert.match(r[0].description, /not a determination that an incident occurred/);
  assert.deepEqual(run({ incidents: [inc({ triageDueOn: '2026-12-07' })] }), [], 'due today is not overdue');
  assert.deepEqual(run({ incidents: [inc({ status: 'TRIAGED' })] }), [], 'triaged clears 001');
  assert.deepEqual(run({ incidents: [inc({ triageDueOn: null })] }), [], 'no due date, nothing active: no condition');
  r = run({ incidents: [inc({ triageDueOn: null })] }, (rule, k) => rule === 'GMR-INC-001' && k === 'INC-1:triage');
  assert.equal(r.length, 1); assert.equal(r[0].context.suspended, true, 'removing the date while active keeps the condition');
  r = run({ incidents: [inc({ status: 'TRIAGED' })], actions: [act({ targetDate: null })] }, (rule) => rule === 'GMR-INC-002');
  assert.deepEqual(r.map((x) => x.ruleId), ['GMR-INC-002']);
  assert.deepEqual(run({ incidents: [inc({ status: 'TRIAGED' })], actions: [act({ status: 'COMPLETED_RECORDED' })] }), []);
  r = run({ incidents: [inc({ status: 'CLOSED' })], actions: [act()] });
  assert.deepEqual(r.map((x) => x.ruleId), ['GMR-INC-002'], 'closure does not complete an open late action');
  assert.match(r[0].description, /closure does not complete open actions/);
  r = run({ incidents: [inc({ status: 'CLOSED', regulatoryReviewRequired: true, triageDueOn: null })], reviews: [{ incidentId: 'INC-1', requirementId: null, disposition: 'LEGAL_REVIEW_REQUIRED', seq: 1 }] });
  assert.deepEqual(r.map((x) => x.ruleId), ['GMR-INC-003']); assert.match(r[0].description, /does not determine reporting obligations or deadlines/);
  assert.deepEqual(run({ incidents: [inc({ status: 'TRIAGED', regulatoryReviewRequired: true })], reviews: [{ incidentId: 'INC-1', requirementId: null, disposition: 'NOT_RELEVANT_RECORDED', seq: 1 }] }), []);
  assert.deepEqual(run({ incidents: [], actions: [act()] }), [], 'actions of incidents not in scope are ignored');
});

test('[29] CSV is deterministic, BOM + CRLF, every cell quoted, formula characters neutralised', () => {
  const meta = { incidentId: 'INC-1', systemId: 'AIS-0123456789AB', generatedAt: '2026-12-07T12:00:00.000Z', limitations: ['L1'] };
  const csv = incidentCsv(meta, [{ record_type: 'incident', record_id: 'INC-1', text: '=HYPERLINK("x")' }]);
  assert.equal(csv, incidentCsv(meta, [{ record_type: 'incident', record_id: 'INC-1', text: '=HYPERLINK("x")' }]));
  assert.ok(csv.startsWith('﻿')); assert.ok(csv.endsWith('\r\n'));
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[2], CSV_COLUMNS.map((c) => `"${c}"`).join(','));
  assert.doesNotMatch(lines[3], /,"=HYPERLINK/); assert.match(lines[3], /"'=HYPERLINK\(""x""\)"/);
});

test('[3, 4, 5, 36] registration validation: defaults, forged classification/severity/state, identity, verification, determinations, execution, URLs, credentials', () => {
  const ok = validateRegisterIncidentRequest(reg({ affectedSystemIds: ['AIS-BBBBBBBBBBBB', 'AIS-AAAAAAAAAAAA'], regulatoryReviewRequired: true }), NOW);
  assert.equal(ok.ok, true);
  if (ok.ok) { assert.equal(ok.value.definition.reportedSeverity, 'UNDETERMINED'); assert.deepEqual(ok.value.affectedSystemIds, ['AIS-AAAAAAAAAAAA', 'AIS-BBBBBBBBBBBB']); assert.equal(ok.value.definition.regulatoryReviewRequired, true); }
  const code = (/** @type {any} */ b) => { const r = validateRegisterIncidentRequest(b, NOW); return r.ok ? 'OK' : r.error.code; };
  for (const k of ['severity', 'classification', 'investigationStatus', 'severityRationale']) assert.equal(code(reg({ [k]: 'HIGH' })), E.STATE_NOT_ACCEPTED.code, k);
  for (const k of ['status', 'incidentId', 'revision', 'createdAt']) assert.equal(code(reg({ [k]: 'X' })), E.STATE_NOT_ACCEPTED.code, k);
  for (const k of ['seriousIncident', 'reportingDeadline', 'legalViolation', 'compliant', 'riskScore', 'causedBy', 'clearAlert', 'authorized']) assert.equal(code(reg({ [k]: true })), E.DETERMINATION_NOT_ACCEPTED.code, k);
  for (const k of ['reporterVerified', 'verified', 'evidenceVerification', 'attestation']) assert.equal(code(reg({ [k]: true })), E.VERIFICATION_NOT_ACCEPTED.code, k);
  for (const k of ['actor', 'userId', 'email', 'verifiedReporter']) assert.equal(code(reg({ [k]: 'alice' })), E.ACTOR_NOT_ACCEPTED.code, k);
  for (const k of ['disableModel', 'revokeCredentials', 'notifyRegulator', 'webhook']) assert.equal(code(reg({ [k]: true })), E.EXECUTION_NOT_SUPPORTED.code, k);
  for (const k of ['url', 'filePath', 'connector']) assert.equal(code(reg({ [k]: 'x' })), E.FETCH_NOT_SUPPORTED.code, k);
  assert.equal(code(reg({ description: 'See https://intranet.example.com/incident/42 for the details.' })), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(code(reg({ description: 'Key AKIAIOSFODNN7EXAMPLE leaked into a prompt (synthetic).' })), E.CREDENTIAL_REFUSED.code);
  assert.equal(code(reg({ title: 'abc' })), E.INVALID_INPUT.code);
  assert.equal(code(reg({ title: 'Bell\u0007 in the title' })), E.INVALID_INPUT.code);
  assert.equal(code(reg({ category: 'SECURITY_BREACH_CONFIRMED' })), E.INVALID_INPUT.code);
  assert.equal(code(reg({ reportedSeverity: 'SEV1' })), E.INVALID_INPUT.code);
  assert.equal(code(reg({ affectedSystemIds: ['AIS-AAAAAAAAAAAA', 'AIS-AAAAAAAAAAAA'] })), E.INVALID_INPUT.code);
  assert.equal(code(reg({ affectedSystemIds: Array.from({ length: 11 }, (_, i) => `AIS-${String(i).padStart(12, '0')}`) })), E.INVALID_INPUT.code);
  assert.equal(code(reg({ submissionKey: 'NOT-A-KEY' })), E.INVALID_INPUT.code);
  assert.equal(code(reg({ extra: 1 })), E.INVALID_INPUT.code);
  for (const b of [null, [], 'x', 1]) assert.equal(code(b), E.INVALID_INPUT.code);
  assert.equal(declaredTime('2026-12-08T11:00Z', 'x', NOW).value, '2026-12-08T11:00Z', 'within one day tolerance');
  assert.match(String(declaredTime('2026-12-20', 'x', NOW).error), /future/);
  assert.match(String(declaredTime('2026-02-30', 'x', NOW).error), /date/);
});

test('[6, 7, 8] triage state: rationale for affirmative classifications, determined severity needs rationale and a basis factor', () => {
  const base = { title: 'Assistant quoted an outdated refund window', description: 'Synthetic description of the reported behaviour.', category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT',
    classification: 'SUSPECTED', severity: 'UNDETERMINED', investigationStatus: 'NOT_STARTED', regulatoryReviewRequired: false };
  assert.equal(validateTriageState(base).ok, true);
  const confirmed = validateTriageState({ ...base, classification: 'CONFIRMED_RECORDED' });
  assert.equal(confirmed.ok, false); if (!confirmed.ok) assert.ok(confirmed.fieldErrors.classificationRationale);
  const high = validateTriageState({ ...base, severity: 'HIGH' });
  assert.equal(high.ok, false); if (!high.ok) { assert.ok(high.fieldErrors.severityRationale); assert.ok(high.fieldErrors.severityBasis); }
  const onlyGaps = validateTriageState({ ...base, severity: 'HIGH', severityRationale: 'Approximately forty customers received the wrong window.', severityBasis: { uncertaintyGaps: 'Count unknown' } });
  assert.equal(onlyGaps.ok, false, 'uncertainty alone is not a basis for a determined severity');
  assert.equal(validateTriageState({ ...base, severity: 'HIGH', severityRationale: 'Approximately forty customers received the wrong window.', severityBasis: { affectedPeople: 'About 40 customers' } }).ok, true);
  assert.equal(validateTriageState({ ...base, severityBasis: { riskTier: 'HIGH' } }).ok, false, 'unknown basis factor');
  const t = (/** @type {any} */ b) => { const r = validateTriageRequest({ expectedRevision: 1, changeReason: 'Initial triage recorded', declaredActor: 'Triage Lead', submissionKey: KEY, ...b }); return r.ok ? 'OK' : r.error.code; };
  assert.equal(t({ changes: { severity: 'HIGH' } }), 'OK', 'state is validated as a whole by the store');
  assert.equal(t({ changes: { status: 'CLOSED' } }), E.STATE_NOT_ACCEPTED.code);
  assert.equal(t({ changes: { seriousIncident: true } }), E.DETERMINATION_NOT_ACCEPTED.code);
  assert.equal(t({ changes: {} , expectedRevision: 0 }), E.INVALID_INPUT.code);
  assert.equal(t({ changes: undefined }), E.INVALID_INPUT.code);
  assert.equal(t({ addAffectedSystemIds: ['AIS-AAAAAAAAAAAA'] }), 'OK');
});

test('[9, 10, 12, 18, 19, 22] transitions, closure, links, actions, reporting and post reviews validate strictly', () => {
  const tr = validateTransitionRequest({ toStatus: 'CLOSED', reason: 'Closing it right now please', declaredActor: 'Lead', expectedRevision: 2, submissionKey: KEY });
  assert.equal(tr.ok, false); if (!tr.ok) assert.ok(tr.fieldErrors.toStatus);
  assert.equal(validateTransitionRequest({ toStatus: 'TRIAGED', reason: 'short', declaredActor: 'Lead', expectedRevision: 1, submissionKey: KEY }).ok, false);
  const cl = (/** @type {any} */ over) => validateClosureRequest({ closureRationale: 'All declared response steps recorded by the team after review.', closureDisposition: 'RESPONSE_COMPLETED_RECORDED', declaredActor: 'Lead', expectedRevision: 7, submissionKey: KEY, ...over });
  assert.equal(cl({}).ok, true);
  assert.equal(cl({ closureRationale: 'Done.' }).ok, false, 'closure rationale at least 25 characters');
  assert.equal(cl({ actionDispositions: [{ actionId: 'INA-0123456789ABCDEF', disposition: 'COMPLETED', note: 'Carried into backlog' }] }).ok, false);
  assert.equal(cl({ actionDispositions: [{ actionId: 'INA-0123456789ABCDEF', disposition: 'CARRIED_FORWARD_RECORDED', note: 'Carried into backlog' }, { actionId: 'INA-0123456789ABCDEF', disposition: 'CARRIED_FORWARD_RECORDED', note: 'Carried into backlog' }] }).ok, false);
  const r = cl({ clearAlert: true }); assert.equal(r.ok ? '' : r.error.code, E.DETERMINATION_NOT_ACCEPTED.code, 'closure cannot clear alerts');
  const link = (/** @type {any} */ over) => validateLinkRequest({ sourceType: 'GOVERNANCE_ALERT', sourceId: 'GAL-0123456789ABCDEF', relationship: 'REPORTED_IN_CONNECTION', linkReason: 'Alert raised during the incident window', declaredActor: 'Lead', submissionKey: KEY, ...over });
  assert.equal(link({}).ok, true);
  assert.equal(link({ sourceId: 'GAL-0123456789abcdef' }).ok, false, 'identifier pattern is exact');
  assert.equal(link({ sourceId: '../../etc/passwd' }).ok, false);
  assert.equal(link({ sourceType: 'ARBITRARY_TABLE' }).ok, false);
  const causal = link({ relationship: 'RECORDED_CAUSAL_FINDING' }); assert.equal(causal.ok, false); if (!causal.ok) { assert.ok(causal.fieldErrors.evidenceBasis); assert.ok(causal.fieldErrors.limitations); }
  const act = (/** @type {any} */ over) => validateRecordActionRequest({ actionType: 'CONTAINMENT', description: 'Disable the refund intent answer template (declared).', owner: 'Support Ops', declaredActor: 'Lead', submissionKey: KEY, ...over });
  const a = act({}); assert.equal(a.ok, true); if (a.ok) assert.equal(a.value.definition.status, 'NOT_STARTED');
  assert.equal(act({ status: 'COMPLETED_RECORDED' }).ok, false, 'completion needs date and rationale');
  assert.equal(act({ status: 'BLOCKED' }).ok, false, 'blocked needs a reason');
  assert.equal(act({ declaredCompletedOn: '2026-12-01' }).ok, false, 'completion date only with COMPLETED_RECORDED');
  const ex = act({ disableModel: true }); assert.equal(ex.ok ? '' : ex.error.code, E.EXECUTION_NOT_SUPPORTED.code);
  const cv = act({ completionVerified: true }); assert.equal(cv.ok ? '' : cv.error.code, E.VERIFICATION_NOT_ACCEPTED.code);
  assert.equal(validateReviseActionRequest({ changes: { status: 'IN_PROGRESS' }, expectedRevision: 1, changeReason: 'Work started on it', declaredActor: 'Lead', submissionKey: KEY }).ok, true);
  const rv = validateReviseActionRequest({ changes: { executed: true }, expectedRevision: 1, changeReason: 'Work started on it', declaredActor: 'Lead', submissionKey: KEY });
  assert.equal(rv.ok ? '' : rv.error.code, E.EXECUTION_NOT_SUPPORTED.code);
  const rr = (/** @type {any} */ over) => validateReportingReviewRequest({ submissionKey: KEY, ...over });
  const first = rr({}); assert.equal(first.ok, true); if (first.ok) { assert.equal(first.value.definition.disposition, 'NOT_ASSESSED'); assert.equal(first.value.definition.externalNotificationStatus, 'NOT_RECORDED'); }
  const concluded = rr({ disposition: 'NOT_RELEVANT_RECORDED' }); assert.equal(concluded.ok, false);
  if (!concluded.ok) for (const k of ['declaredReviewer', 'reviewDate', 'rationale', 'limitations']) assert.ok(concluded.fieldErrors[k], k);
  for (const k of ['reportingDeadline', 'seriousIncident', 'mustReport']) { const x = rr({ [k]: true }); assert.equal(x.ok ? '' : x.error.code, E.DETERMINATION_NOT_ACCEPTED.code, k); }
  const notify = rr({ submitNotification: true }); assert.equal(notify.ok ? '' : notify.error.code, E.EXECUTION_NOT_SUPPORTED.code);
  assert.equal(rr({ requirementId: 'EU-AI-ACT-73' }).ok, false);
  const pr = (/** @type {any} */ over) => validatePostReviewRequest({ summary: 'Outdated policy document was in the knowledge base.', declaredReviewOwner: 'Review Owner', expectedRevision: 0, submissionKey: KEY, ...over });
  assert.equal(pr({}).ok, true);
  assert.equal(pr({ rootCauseState: 'HYPOTHESIS_RECORDED' }).ok, false, 'hypothesis needs a description');
  const conc = pr({ rootCauseState: 'CONCLUSION_RECORDED', rootCause: 'Stale document in the RAG source' }); assert.equal(conc.ok, false);
  if (!conc.ok) { assert.ok(conc.fieldErrors.evidenceBasis); assert.ok(conc.fieldErrors.remainingUncertainties); }
  assert.equal(pr({ expectedRevision: 1 }).ok, false, 'a revision needs a change reason');
  const rc = pr({ rootCauseConfirmed: true }); assert.equal(rc.ok ? '' : rc.error.code, E.DETERMINATION_NOT_ACCEPTED.code);
});

test('[24, 37] queries are bounded enums; ids are server-generated; boundary and limitations state what is never done', () => {
  assert.equal(validateListQuery(new URLSearchParams('status=OPEN&severity=UNDETERMINED&q=Refund')).ok, true);
  for (const s of ['status=DONE', 'severity=SEV1', 'category=X', 'classification=TRUE', 'x=1', 'status=OPEN&status=CLOSED', `q=${'a'.repeat(101)}`, 'q=%07']) assert.equal(validateListQuery(new URLSearchParams(s)).ok, false, s);
  assert.equal(validateExportQuery(new URLSearchParams('format=csv')).ok, true);
  for (const s of ['format=xml', 'format=csv&x=1', 'path=/etc/passwd']) assert.equal(validateExportQuery(new URLSearchParams(s)).ok, false, s);
  assert.equal(generateId.incident(() => '0123456789abcdef0123456789abcdef'), 'INC-0123456789ABCDEF');
  assert.equal(generateId.action(() => 'fedcba98-7654-3210-0000-000000000000'), 'INA-FEDCBA9876543210');
  assert.equal(normalizeKey('  Refund   WINDOW\tissue '), 'refund window issue');
  for (const k of ['incidentConfirmation', 'causalityInference', 'severityInference', 'seriousIncidentDetermination', 'legalDeadlineCalculation']) assert.equal(/** @type {any} */ (INC_BOUNDARY)[k], 'NOT_PERFORMED', k);
  for (const k of ['externalNotification', 'technicalActionExecution', 'alertEffect', 'riskDecisionEffect', 'authorizationEffect', 'remoteFetching']) assert.equal(/** @type {any} */ (INC_BOUNDARY)[k], 'NONE', k);
  assert.equal(INC_BOUNDARY.actorIdentity, 'UNVERIFIED'); assert.equal(INC_BOUNDARY.authorizationStatus, 'UNKNOWN');
  assert.ok(INC_LIMITATIONS.some((l) => /does not independently confirm/.test(l)));
  assert.ok(INC_LIMITATIONS.some((l) => /not a tamper-proof/.test(l)));
  for (const e of Object.values(E)) assert.match(e.code, /^AI_INCIDENT_[A-Z_]+$/);
});

test('[35] GMR-INC fails closed: unreadable incident records skip the rules and keep (never clear) their active alerts; a readable absence clears', () => {
  const SYS = 'AIS-00000000AAAA';
  let n = 0;
  const ids = { newAlertId: () => `GAL-${String(++n).padStart(16, '0')}`, newEventId: () => `GAH-${String(++n).padStart(16, '0')}` };
  const snap = (incidentManagement) => [{ system: { id: SYS, name: 'S', lifecycleStage: 'PRODUCTION', revision: 1 }, registry: { record: {}, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0 },
    assessment: { available: false, record: null }, reviews: { available: false, total: 0, open: [] }, incidentManagement }];
  const overdue = { ruleId: 'GMR-INC-001', sourceKey: 'INC-0000000000000001:triage', sourceRecordId: 'INC-0000000000000001', sourceRevision: 'r1', title: 'Incident awaiting triage after its recorded due date',
    description: 'Synthetic: recorded triage due date has passed.', context: { triageDueOn: '2026-12-01' } };
  const at = '2026-12-07T12:00:00.000Z';
  const first = reconcileAlerts({ ...evaluateConditions(snap({ available: true, results: [overdue] })), existing: [], at, evaluationId: 'GER-0000000000000001', ...ids });
  assert.equal(first.inserts.length, 1);
  const alert = first.inserts[0].alert;
  assert.equal(alert.ruleId, 'GMR-INC-001'); assert.equal(alert.category, 'INCIDENT_MANAGEMENT'); assert.equal(alert.sourceType, 'INCIDENT_RECORD');
  assert.equal(alert.context.incidentConfirmation, 'NOT_PERFORMED'); assert.equal(alert.context.deadlineCalculation, 'NOT_PERFORMED');
  const existing = [{ correlationKey: first.inserts[0].correlationKey, alert }];
  for (const unreadable of [{ available: false, results: [] }, undefined]) {
    const ev = evaluateConditions(snap(unreadable));
    assert.ok(['GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003'].every((r) => ev.ruleResults.find((x) => x.ruleId === r)?.status === 'SOURCE_UNAVAILABLE'), 'incident rules reported as not evaluated');
    const p = reconcileAlerts({ ...ev, existing, at, evaluationId: 'GER-0000000000000002', ...ids });
    assert.equal(p.summary.clearedAlerts, 0, 'an unreadable source never clears');
    assert.equal(p.updates[0].next.conditionState, 'ACTIVE'); assert.equal(p.updates[0].next.evaluationResult, 'SOURCE_UNAVAILABLE');
  }
  const cleared = reconcileAlerts({ ...evaluateConditions(snap({ available: true, results: [] })), existing, at, evaluationId: 'GER-0000000000000003', ...ids });
  assert.equal(cleared.summary.clearedAlerts, 1, 'condition evaluated and absent → cleared'); assert.equal(cleared.updates[0].next.conditionState, 'CLEARED');
});

test('[38] domain and contract import no cloud SDK, network or file-system module', () => {
  for (const f of ['server/domain/incidentManagement.mjs', 'server/contracts/incidentManagementContract.mjs', 'server/application/incidentManagementService.mjs']) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /@aws-sdk|aws-sdk|snowflake|node:fs|node:http|node:net|node:child_process|fetch\(/, f);
  }
});
