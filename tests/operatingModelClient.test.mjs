// QUICKWIN-25 — operating-model client helpers: label maps pinned to the server enumerations, paths, response
// validation (forged approvals, verified identities, scores, non-"n of d" metrics, a boundary that claims an effect,
// records whose terminal state lacks its facts are reported — never displayed or repaired), export download guards
// (attachment + exact-byte SHA-256) and wording. Response fixtures were captured from the real local server
// (synthetic records only).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as C from '../src/operatingModelClient.mjs';
import * as K from '../server/contracts/operatingModelContract.mjs';
import { EVENT_KINDS } from '../server/adapters/sqliteOperatingModelOps.mjs';
import { OPERATING_MODEL_RULE_IDS } from '../server/contracts/governanceAlertContract.mjs';

const FIX = JSON.parse(fs.readFileSync(new URL('./fixtures/operatingModelResponses.json', import.meta.url), 'utf8'));
const ok = (/** @type {unknown} */ data, status = 200) => ({ ok: true, kind: 'success', status, data });
const http = (/** @type {number} */ status, /** @type {unknown} */ data) => ({ ok: false, kind: 'http', status, data });
const clone = (/** @type {string} */ k) => structuredClone(FIX[k]);
/** @type {Array<'roles' | 'assignments' | 'forums' | 'schedules' | 'sessions' | 'escalations' | 'actions'>} */
const COLLS = ['roles', 'assignments', 'forums', 'schedules', 'sessions', 'escalations', 'actions'];
const keysOf = (/** @type {unknown} */ v) => (Array.isArray(v) ? [...v] : Object.keys(/** @type {object} */ (v))).sort();

test('every label map equals the server enumeration (no drift, nothing invented)', () => {
  const pairs = /** @type {Array<[keyof typeof C, unknown]>} */ ([['ROLE_CATEGORY_LABELS', K.ROLE_CATEGORIES], ['ACTIVITY_LABELS', K.GOVERNANCE_ACTIVITIES], ['RACI_LABELS', K.RACI_CODES],
    ['ACCOUNTABILITY_STATE_LABELS', K.ACCOUNTABILITY_STATES], ['OWNERSHIP_STATE_LABELS', K.OWNERSHIP_COMPARISON_STATES], ['SCOPE_KIND_LABELS', K.SCOPE_KINDS], ['RECORD_STATUS_LABELS', K.RECORD_STATUSES],
    ['ASSIGNMENT_STATUS_LABELS', K.ASSIGNMENT_STATUSES], ['CADENCE_LABELS', K.CADENCES], ['DUE_STATE_LABELS', [...K.SCHEDULE_DUE_STATES, 'CLOSED_RECORDED', 'PAST_TARGET', 'WITHIN_TARGET']], ['SESSION_STATUS_LABELS', K.SESSION_STATUSES],
    ['OUTCOME_TYPE_LABELS', K.OUTCOME_TYPES], ['CONCERN_LABELS', K.ESCALATION_CONCERNS], ['PRIORITY_LABELS', K.PRIORITIES], ['ESCALATION_STATUS_LABELS', K.ESCALATION_STATUSES],
    ['ACTION_STATUS_LABELS', K.ACTION_STATUSES], ['ACTION_SOURCE_LABELS', K.ACTION_SOURCE_KINDS], ['REFERENCE_TYPE_LABELS', K.REFERENCE_TYPES], ['REFERENCE_STATE_LABELS', K.REFERENCE_STATES],
    ['EVENT_KIND_LABELS', EVENT_KINDS]]);
  for (const [name, server] of pairs) assert.deepEqual(Object.keys(/** @type {object} */ (C[name])).sort(), keysOf(server), name);
  assert.deepEqual(Object.keys(C.RULE_TEXT), [...OPERATING_MODEL_RULE_IDS]);
  assert.equal(C.labelOf(C.RACI_LABELS, 'A'), 'Accountable'); assert.equal(C.labelOf(C.RACI_LABELS, 'Z'), 'Z'); assert.equal(C.labelOf(C.RACI_LABELS, null), '—');
  for (const l of Object.values(C.OUTCOME_TYPE_LABELS)) assert.doesNotMatch(l, /^approved$|^authori[sz]ed$/i, 'no outcome is labelled as an approval');
  for (const n of [C.BOUNDARY_NOTE, C.RACI_NOTE, C.OUTCOME_NOTE, C.ESCALATION_NOTE, C.CALENDAR_NOTE, C.METRICS_NOTE]) assert.ok(n.length > 40);
  assert.match(C.OUTCOME_NOTE, /not an authenticated approval/); assert.match(C.RACI_NOTE, /not an authorization engine/); assert.match(C.METRICS_NOTE, /No governance-effectiveness/);
});

test('paths encode identifiers, drop empty query values and stay under the operating-model API', () => {
  assert.equal(C.gomPath('overview', undefined, undefined, { asOf: '2026-12-07', scope: '' }), '/governance/operating-model/overview?asOf=2026-12-07');
  assert.equal(C.gomPath('roles', 'GRL-0000000000000001'), '/governance/operating-model/roles/GRL-0000000000000001');
  assert.equal(C.gomPath('sessions', 'OSS-1/../x', 'outcomes'), '/governance/operating-model/sessions/OSS-1%2F..%2Fx/outcomes');
  assert.equal(C.gomPath('export', undefined, undefined, { format: 'csv' }), '/governance/operating-model/export?format=csv');
});

test('real captured responses classify as valid', () => {
  assert.equal(C.classifyOverviewOutcome(ok(clone('overview'))).ok, true);
  assert.equal(C.classifyCandidatesOutcome(ok(clone('cands'))).ok, true);
  assert.equal(C.classifyHistoryOutcome(ok(clone('history'))).ok, true);
  for (const c of COLLS) {
    assert.equal(C.classifyListOutcome(ok(clone(`${c}_list`)), c).ok, true, `${c} list`);
    const d = clone(`${c}_detail`);
    const id = d.record[C.COLLECTIONS[c].idKey];
    assert.equal(C.classifyDetailOutcome(ok(d), c, id).ok, true, `${c} detail`);
    assert.equal(C.classifyDetailOutcome(ok(clone(`${c}_detail`)), c, 'GRL-FFFFFFFFFFFFFFFF').ok, false, `${c} detail for a different id`);
    const save = { replayed: false, subjectId: id, recordId: id, detail: d, monitoring: { triggered: true, runId: 'x' }, boundary: d.boundary, provenance: d.provenance };
    assert.equal(C.classifySaveOutcome(ok(save, 201), c).ok, true, `${c} save`);
  }
});

test('forged approvals, verified identities, scores, effects and inconsistent facts are reported, never shown', () => {
  /** @param {string} k @param {(d: any) => void} mutate @param {(o: any) => any} cls */
  const rejects = (k, mutate, cls, label = k) => { const d = clone(k); mutate(d); const r = cls(ok(d)); assert.equal(r.ok, false, label); assert.match(r.message, /unexpected shape/, label); };
  const ov = (/** @type {any} */ o) => C.classifyOverviewOutcome(o);
  rejects('overview', (d) => { d.boundary.authorizationEffect = 'GRANTED'; }, ov, 'boundary claims an authorization');
  rejects('overview', (d) => { d.boundary.committeeApproval = 'PERFORMED'; }, ov, 'boundary claims a committee approval');
  rejects('overview', (d) => { d.metrics.accountabilityAssigned.value = '50%'; }, ov, 'percentage metric');
  rejects('overview', (d) => { d.metrics.accountabilityAssigned.count = d.metrics.accountabilityAssigned.denominator + 1; }, ov, 'count above denominator');
  rejects('overview', (d) => { d.ownership[0].qw11OwnerChanged = true; }, ov, 'ownership comparison claims an owner change');
  rejects('overview', (d) => { const c = d.matrix.cells.find((/** @type {any} */ x) => x.state === 'ACCOUNTABLE_RECORDED'); c.state = 'CONFLICTING_ACCOUNTABLE'; }, ov, 'conflict state with one accountable');
  rejects('overview', (d) => { delete d.boundary; }, ov, 'missing boundary');
  const det = (/** @type {string} */ c) => (/** @type {any} */ o) => C.classifyDetailOutcome(o, /** @type {any} */ (c), FIX[`${c}_detail`].record[C.COLLECTIONS[/** @type {'roles'} */ (c)].idKey]);
  rejects('roles_detail', (d) => { d.record.assigneeIdentity = 'VERIFIED'; }, det('roles'), 'verified assignee');
  rejects('roles_detail', (d) => { d.record.approved = true; }, det('roles'), 'approval flag on a role');
  rejects('roles_detail', (d) => { d.record.actorIdentity = 'AUTHENTICATED'; }, det('roles'), 'authenticated actor');
  rejects('assignments_detail', (d) => { d.record.permissionEffect = 'GRANTED'; }, det('assignments'), 'assignment grants a permission');
  rejects('forums_detail', (d) => { d.record.constitutionVerified = 'VERIFIED'; }, det('forums'), 'verified forum constitution');
  rejects('sessions_detail', (d) => { d.outcomes[0].approvalStatus = 'APPROVED'; }, det('sessions'), 'outcome claims approval');
  rejects('sessions_detail', (d) => { d.outcomes[0].authorizationEffect = 'GRANTED'; }, det('sessions'), 'outcome grants authorization');
  rejects('sessions_detail', (d) => { d.record.discussionSummary = null; }, det('sessions'), 'outcome recorded without minutes');
  rejects('sessions_detail', (d) => { d.references[0].sourceEffect = 'UPDATED'; }, det('sessions'), 'reference claims a source change');
  rejects('escalations_detail', (d) => { d.record.sourceAlertEffect = 'RESOLVED'; }, det('escalations'), 'escalation resolves an alert');
  rejects('actions_detail', (d) => { d.record.completionVerification = 'VALIDATED'; }, det('actions'), 'validated completion');
  rejects('actions_detail', (d) => { d.history = d.history.slice(1); }, det('actions'), 'history shorter than the revision count');
  rejects('history', (d) => { d.events.reverse(); }, (o) => C.classifyHistoryOutcome(o), 'history not newest first');
  rejects('history', (d) => { d.events[0].actorIdentity = 'VERIFIED'; }, (o) => C.classifyHistoryOutcome(o), 'verified event actor');
  rejects('roles_list', (d) => { d.items[0].scopeKey = 'AIS-FFFFFFFFFFFF'; }, (o) => C.classifyListOutcome(o, 'roles'), 'scope key mismatch');
});

test('failures keep the server message, code, field errors and unmet prerequisites; network and parse failures never claim success', () => {
  const r = C.classifySaveOutcome(http(409, { error: 'The prerequisites of this status change are not recorded yet. Nothing was changed.', code: 'GOVERNANCE_OPS_TRANSITION_PREREQUISITE',
    unmet: [{ key: 'outcomes', message: 'Record at least one outcome.' }, 'Plain text'] }), 'sessions');
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.code, 'GOVERNANCE_OPS_TRANSITION_PREREQUISITE'); assert.deepEqual(r.unmet, ['Record at least one outcome.', 'Plain text']); assert.match(r.message, /Nothing was changed/); }
  const f = C.classifySaveOutcome(http(400, { error: 'Invalid', code: 'GOVERNANCE_OPS_INVALID_INPUT', fieldErrors: { title: 'Required' } }), 'roles');
  assert.equal(f.ok, false); if (!f.ok) assert.deepEqual(f.fieldErrors, { title: 'Required' });
  const n = C.classifyOverviewOutcome({ ok: false, kind: 'network' });
  assert.equal(n.ok, false); if (!n.ok) assert.match(n.message, /could not be reached/);
  const p = C.classifyListOutcome({ ok: false, kind: 'parse' }, 'roles');
  assert.equal(p.ok, false); if (!p.ok) assert.match(p.message, /could not be read/);
  assert.equal(C.classifySaveOutcome(ok({ replayed: false, subjectId: 'x', detail: {}, boundary: FIX.overview.boundary }, 201), 'roles').ok, false, 'a save without monitoring and record is not a success');
});

test('export download: attachment + exact-byte SHA-256 required; a mismatch is refused and never saved', async () => {
  const body = '﻿"# PRASASTEK AI governance operating model export"\r\n"record_type"\r\n';
  const bytes = Buffer.from(body, 'utf8');
  const digest = createHash('sha256').update(bytes).digest('hex');
  const res = (/** @type {Record<string, string>} */ headers, status = 200, payload = bytes) => async () => new Response(payload, { status, headers });
  const good = await C.downloadGomExport('/governance/operating-model/export?format=csv', { apiBaseUrl: 'http://127.0.0.1:1', fetch: /** @type {any} */ (res({ 'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="prasastek-governance-operating-model-2026-12-07.csv"', 'X-Operating-Model-Export-Sha256': digest })) });
  assert.equal(good.ok, true);
  if (good.ok) { assert.equal(good.fileName, 'prasastek-governance-operating-model-2026-12-07.csv'); assert.equal(good.mediaType, 'text/csv'); assert.equal(good.digestChecked, true); assert.equal(Buffer.from(good.bytes).toString('utf8'), body); }
  const tampered = await C.downloadGomExport('/x', { apiBaseUrl: '', fetch: /** @type {any} */ (res({ 'Content-Disposition': 'attachment; filename="a.csv"', 'X-Operating-Model-Export-Sha256': '0'.repeat(64) })) });
  assert.equal(tampered.ok, false); if (!tampered.ok) assert.match(tampered.message, /did not match/);
  const inline = await C.downloadGomExport('/x', { apiBaseUrl: '', fetch: /** @type {any} */ (res({ 'Content-Disposition': 'inline', 'X-Operating-Model-Export-Sha256': digest })) });
  assert.equal(inline.ok, false);
  const noDigest = await C.downloadGomExport('/x', { apiBaseUrl: '', fetch: /** @type {any} */ (res({ 'Content-Disposition': 'attachment; filename="a.csv"' })) });
  assert.equal(noDigest.ok, false);
  const refused = await C.downloadGomExport('/x', { apiBaseUrl: '', fetch: /** @type {any} */ (res({ 'Content-Type': 'application/json' }, 413, Buffer.from(JSON.stringify({ error: 'The export is larger than the demonstration limit. Nothing was exported.' })))) });
  assert.equal(refused.ok, false); if (!refused.ok) assert.match(refused.message, /Nothing was exported/);
  const offline = await C.downloadGomExport('/x', { apiBaseUrl: '', fetch: /** @type {any} */ (async () => { throw new TypeError('fetch failed'); }) });
  assert.equal(offline.ok, false); if (!offline.ok) assert.match(offline.message, /could not be reached/);
});

test('presentation helpers: tones, metric text and transition wording never imply approval or a score', () => {
  assert.equal(C.accountabilityTone('ACCOUNTABLE_RECORDED'), 'ok'); assert.equal(C.accountabilityTone('CONFLICTING_ACCOUNTABLE'), 'bad');
  assert.equal(C.accountabilityTone('NO_ACCOUNTABLE_RECORDED'), 'warn'); assert.equal(C.accountabilityTone('NOT_CONFIGURED'), 'muted');
  assert.equal(C.dueTone('OVERDUE'), 'bad'); assert.equal(C.dueTone('DUE_TODAY'), 'warn'); assert.equal(C.dueTone('UPCOMING'), 'ok'); assert.equal(C.dueTone('NOT_SCHEDULED'), 'muted');
  assert.equal(C.dueTone('PAST_TARGET'), 'bad'); assert.equal(C.dueTone('WITHIN_TARGET'), 'ok'); assert.equal(C.dueTone('CLOSED_RECORDED'), 'muted');
  // action / escalation due states as decided by the server domain (written out independently)
  for (const st of ['CLOSED_RECORDED', 'PAST_TARGET', 'WITHIN_TARGET', 'NOT_SCHEDULED', 'OVERDUE', 'DUE_TODAY', 'UPCOMING']) assert.notEqual(C.labelOf(C.DUE_STATE_LABELS, st), st, st);
  assert.equal(C.metricText({ value: '3 of 20' }), '3 of 20'); assert.equal(C.metricText({ value: 'NOT_DETERMINED' }), 'Not determined (no records yet)');
  assert.equal(C.transitionWording('COMPLETED_RECORDED', C.ACTION_STATUS_LABELS), `Mark as ${C.ACTION_STATUS_LABELS.COMPLETED_RECORDED.toLowerCase()}`);
  for (const [k, v] of Object.entries(C.ACTION_STATUS_LABELS)) assert.doesNotMatch(v, /^(done|complete|verified)$/i, k);
});
