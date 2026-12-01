import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessmentPath, ASSESSMENT_STATUS_PATH, BASIS_LIMITS, LEGAL_OPTIONS, CONTROL_OPTIONS, isRegisteredAssessment, isAssessmentListResponse,
  isAssessmentStatusResponse, classifyAssessmentListOutcome, classifyAssessOutcome, classifyAssessmentStatusOutcome, validateAssessmentDraft,
  toAssessmentRequest, factLabel, gateLabel, PROVENANCE_LABELS,
} from '../src/registeredAssessmentClient.mjs';
import {
  BASIS_LIMITS as SERVER_BASIS, DECLARED_LEGAL_VALUES, DECLARED_CONTROL_VALUES, FACT_PROVENANCE,
} from '../server/contracts/registeredAssessmentContract.mjs';

// QUICKWIN-12 — browser helpers for risk assessments of locally registered AI systems.

const ID = 'AIS-0123ABCD4567';
const OTHER = 'AIS-89ABCDEF0123';
const PROV = { label: 'Registered AI System Risk Assessments', storage: 'local-sqlite-database', source: 'synthetic-demonstration', durability: 'd', limitations: 'l' };
const rec = (over = {}) => ({
  eventId: 'gae_0b8a3c1e-1111-4222-8333-944455556666', sequence: 7, aiSystemId: ID, decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1',
  recordedAt: '2026-12-01T10:00:00.000Z', source: 'synthetic-demonstration', actorVerification: 'unverified',
  legalGate: 'CLEARED_FOR_DEMO', controlGate: 'PASSED', authorizationGate: 'NOT_AUTHORIZED',
  facts: { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', authorizationStatus: 'UNKNOWN' },
  factProvenance: { ...FACT_PROVENANCE }, basis: 'Synthetic assessor declaration',
  assessedSystem: { name: 'Invoice Triage Model', systemType: 'ML', owner: 'Finance Operations', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', revision: 1 },
  ...over,
});
const list = (records, over = {}) => ({ systemId: ID, records, page: { limit: 10, returned: records.length, total: records.length }, provenance: PROV, integrity: { unreadableRecords: 0 }, ...over });
const ok = (data, status = 200) => ({ ok: true, kind: 'success', status, data });
const http = (status, data) => ({ ok: false, kind: 'http', status, data });

test('client options and limits mirror the server contract exactly (no invented facts or values)', () => {
  assert.deepEqual(LEGAL_OPTIONS.map((o) => o.value), [...DECLARED_LEGAL_VALUES]);
  assert.deepEqual(CONTROL_OPTIONS.map((o) => o.value), [...DECLARED_CONTROL_VALUES]);
  assert.deepEqual({ ...BASIS_LIMITS }, { ...SERVER_BASIS });
  assert.equal(assessmentPath(ID), `/registry/systems/${ID}/risk-assessments`);
  assert.equal(assessmentPath('a/b'), '/registry/systems/a%2Fb/risk-assessments');
  assert.equal(ASSESSMENT_STATUS_PATH, '/registry/systems/assessment-status');
  assert.equal(factLabel('UNKNOWN'), 'Unknown');
  assert.equal(gateLabel('NOT_AUTHORIZED'), 'Not authorized');
  assert.match(PROVENANCE_LABELS.ASSESSOR_DECLARED_UNVERIFIED, /not verified evidence/);
});

test('record shape: exact keys; authorization must be UNKNOWN; Eligible for approval and fixture ids are rejected', () => {
  assert.equal(isRegisteredAssessment(rec()), true);
  assert.equal(isRegisteredAssessment(rec({ decision: 'BLOCKED' })), true);
  assert.equal(isRegisteredAssessment(rec({ decision: 'ELIGIBLE_FOR_APPROVAL' })), false, 'never shown as eligible');
  assert.equal(isRegisteredAssessment(rec({ aiSystemId: 'AI-001' })), false, 'never associated with a synthetic fixture');
  assert.equal(isRegisteredAssessment(rec({ facts: { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', authorizationStatus: 'AUTHORIZED' } })), false);
  assert.equal(isRegisteredAssessment(rec({ factProvenance: { ...FACT_PROVENANCE, controlStatus: 'VERIFIED' } })), false);
  assert.equal(isRegisteredAssessment({ ...rec(), riskTier: 'High' }), false, 'no extra keys such as a risk tier');
  assert.equal(isRegisteredAssessment(rec({ eventId: 'EVT-1' })), false);
  assert.equal(isRegisteredAssessment(rec({ recordedAt: 'yesterday' })), false);
});

test('list shape: newest first, unique, bound to the requested system', () => {
  const newer = rec({ sequence: 9, eventId: 'gae_0b8a3c1e-1111-4222-8333-944455556667' });
  assert.equal(isAssessmentListResponse(list([newer, rec()]), ID), true);
  assert.equal(isAssessmentListResponse(list([rec(), newer]), ID), false, 'oldest-first is refused');
  assert.equal(isAssessmentListResponse(list([rec(), rec()]), ID), false, 'duplicates are refused');
  assert.equal(isAssessmentListResponse(list([rec()]), OTHER), false, 'another system is refused');
  assert.equal(isAssessmentListResponse(list([rec({ aiSystemId: OTHER })], { systemId: OTHER }), ID), false);
  assert.equal(isAssessmentListResponse(list([], { page: { limit: 10, returned: 1, total: 1 } }), ID), false);
});

test('list outcome: success, invalid shape, not found, unavailable and network are distinct; nothing stale is returned', () => {
  const good = classifyAssessmentListOutcome(ok(list([rec()])), ID);
  assert.equal(good.ok, true);
  assert.equal(classifyAssessmentListOutcome(ok({ records: 'x' }), ID).reason, 'invalid');
  assert.equal(classifyAssessmentListOutcome(http(404, { error: 'x' }), ID).reason, 'not-found');
  assert.equal(classifyAssessmentListOutcome(http(503, { error: 'x' }), ID).reason, 'unavailable');
  assert.equal(classifyAssessmentListOutcome({ ok: false, kind: 'network' }, ID).reason, 'network');
  assert.equal(classifyAssessmentListOutcome(http(403, { error: 'Local only.' }), ID).message, 'Local only.');
});

test('assess outcome: only a stored record for this system is success; failures never report a recorded assessment', () => {
  const s = classifyAssessOutcome(ok({ assessment: rec(), replayed: false, provenance: PROV }, 201), ID);
  assert.deepEqual([s.ok, s.ok && s.replayed], [true, false]);
  assert.equal(classifyAssessOutcome(ok({ assessment: rec(), replayed: true, provenance: PROV }), ID).replayed, true);
  assert.equal(classifyAssessOutcome(ok({ assessment: rec({ aiSystemId: OTHER }), replayed: false, provenance: PROV }, 201), ID).ok, false);
  assert.equal(classifyAssessOutcome(ok({ assessment: rec({ decision: 'ELIGIBLE_FOR_APPROVAL' }), replayed: false, provenance: PROV }, 201), ID).reason, 'invalid');
  const bad = classifyAssessOutcome(http(400, { error: 'The assessment has invalid or missing fields.', fieldErrors: { basis: 'Assessment basis is required.', x: 5 } }), ID);
  assert.deepEqual([bad.reason, bad.fieldErrors], ['invalid-input', { basis: 'Assessment basis is required.' }]);
  assert.equal(classifyAssessOutcome(http(409, { error: 'x', code: 'REGISTERED_ASSESSMENT_STALE_REVISION' }), ID).reason, 'stale');
  assert.equal(classifyAssessOutcome(http(409, { error: 'x', code: 'REGISTERED_ASSESSMENT_NOT_SUPPORTED' }), ID).reason, 'unsupported');
  assert.equal(classifyAssessOutcome(http(409, { error: 'x', code: 'REGISTERED_ASSESSMENT_SUBMISSION_CONFLICT' }), ID).reason, 'conflict');
  const down = classifyAssessOutcome(http(503, { error: 'The assessment could not be durably recorded. No risk decision was recorded.' }), ID);
  assert.deepEqual([down.ok, down.reason], [false, 'unavailable']);
  assert.match(classifyAssessOutcome({ ok: false, kind: 'network' }, ID).message, /No assessment was confirmed as recorded/);
  assert.match(classifyAssessOutcome(http(500, { error: 'stack trace at sqlite' }), ID).message, /HTTP 500/, 'unexpected statuses do not echo server text');
});

test('status outcome: latest per registered system derived only from validated stored records', () => {
  const r = classifyAssessmentStatusOutcome(ok({ statuses: [{ systemId: ID, count: 2, latest: rec() }], provenance: PROV }));
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.statuses.get(ID)?.count, 2);
  assert.equal(r.ok && r.statuses.has(OTHER), false, 'no status for an unassessed system');
  assert.equal(isAssessmentStatusResponse({ statuses: [{ systemId: OTHER, count: 1, latest: rec() }], provenance: PROV }), false, 'mismatched association refused');
  assert.equal(isAssessmentStatusResponse({ statuses: [{ systemId: ID, count: 1, latest: rec() }, { systemId: ID, count: 1, latest: rec() }], provenance: PROV }), false);
  assert.equal(classifyAssessmentStatusOutcome(http(503, {})).ok, false);
});

test('draft validation and request: required declared facts and basis; only allowed keys are sent', () => {
  assert.deepEqual(Object.keys(validateAssessmentDraft({ legalApplicability: '', controlStatus: '', basis: '' })).sort(), ['basis', 'controlStatus', 'legalApplicability']);
  assert.match(validateAssessmentDraft({ legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'short' }).basis, /at least 10/);
  assert.match(validateAssessmentDraft({ legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'x'.repeat(501) }).basis, /at most 500/);
  assert.deepEqual(validateAssessmentDraft({ legalApplicability: 'UNKNOWN', controlStatus: 'DEFICIENT', basis: 'Synthetic basis text' }), {});
  assert.match(validateAssessmentDraft({ legalApplicability: 'AUTHORIZED', controlStatus: 'PASSED', basis: 'Synthetic basis text' }).legalApplicability, /Select/);
  const body = toAssessmentRequest({ legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic basis text', authorizationStatus: 'AUTHORIZED' }, 3, '0b8a3c1e-1111-4222-8333-944455556666');
  assert.deepEqual(Object.keys(body).sort(), ['basis', 'controlStatus', 'expectedRevision', 'legalApplicability', 'submissionKey']);
});
