import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { REG, call, must, seedLineageSystem } from './helpers/aiLineageFixtures.mjs';
import { GOM_MAX_REQUEST_BYTES } from '../server/contracts/operatingModelContract.mjs';

// QUICKWIN-25 — governance operating model over HTTP against the real server process (own port range 56500–56999):
// declared roles and RACI assignments, forums, oversight calendar, sessions with pinned read-only references and outcomes
// that are never approvals, escalations and follow-up actions, operating metrics with numerators / denominators, exports
// with a verified digest, the GMR-OPS alert lifecycle, transport and boundary refusals, preservation of every QW10–QW24
// record and a hard process kill + restart on the same temp databases. Synthetic records only; expected values are
// written out independently of the implementation.

const children = new Set();
/** @param {Record<string, string>} env */
async function start(env) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 56500 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
    children.add(child);
    child.on('exit', () => children.delete(child));
    const base = `http://127.0.0.1:${port}/api`;
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
      try { const h = await fetch(base + '/health', { signal: AbortSignal.timeout(1000) }); if (h.ok && (await h.json())?.status) return { base, child }; } catch { /* starting */ }
      await new Promise((r) => setTimeout(r, 60));
    }
    await stop(child);
  }
  throw new Error('API startup timed out');
}
/** @param {import('node:child_process').ChildProcess} child @param {NodeJS.Signals} [signal] */
async function stop(child, signal) { if (child.exitCode !== null || child.signalCode !== null) return; const exited = once(child, 'exit'); child.kill(signal); await exited; }
test.after(async () => { for (const c of [...children]) await stop(c); });

const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData/;
/** @param {{ status: number, body: any, text: string }} r @param {number} status @param {string} [code] */
const bad = (r, status, code) => { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body?.code, `GOVERNANCE_OPS_${code}`, r.text); assert.doesNotMatch(r.text, SAFE); return r.body; };
const key = () => randomUUID();
const O = (/** @type {string} */ rest = '') => `/governance/operating-model${rest}`;
const ACT = { declaredActor: 'Synthetic Governance Lead' };
const sysScope = (/** @type {string} */ id) => ({ scopeKind: 'AI_SYSTEM', scopeSystemId: id });
const roleBody = (over = {}) => ({ title: 'AI Risk Lead', category: 'MODEL_AI_RISK_LEAD', description: 'Synthetic: leads model risk work for the illustrative organisation.', responsibilities: ['Maintain the risk register'],
  declaredAssignee: 'AI Platform Team', effectiveDate: '2026-12-01', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key(), ...over });
const patch = (/** @type {number} */ rev, /** @type {Record<string, unknown>} */ changes, /** @type {string} */ reason) => ({ changes, expectedRevision: rev, changeReason: reason, ...ACT, submissionKey: key() });

/** @param {string} base @param {string} q */
const alerts = async (base, q) => must(await call(base, '/governance/alerts?' + q), 200).alerts;
const opsActive = async (/** @type {string} */ base, /** @type {string} */ systemId) => (await alerts(base, `systemId=${systemId}`))
  .filter((/** @type {any} */ a) => a.category === 'GOVERNANCE_OPERATING_MODEL' && a.conditionState === 'ACTIVE').map((/** @type {any} */ a) => a.ruleId).sort();

/** Every QW10–QW24 record of the seeded system as served by its own API (non-operating-model alert identity / state only). @param {string} base @param {Record<string, any>} s @param {string} incidentId */
async function governanceState(base, s, incidentId) {
  const S = (/** @type {string} */ p) => `${REG}/${s.sys.id}${p}`;
  const get = async (/** @type {string} */ p) => must(await call(base, S(p)), 200);
  const strip = (/** @type {any} */ o) => { const { monitoring: _m, ...rest } = o ?? {}; return rest; };
  const other = (await alerts(base, `systemId=${s.sys.id}`)).filter((/** @type {any} */ a) => a.category !== 'GOVERNANCE_OPERATING_MODEL')
    .map((/** @type {any} */ a) => ({ alertId: a.alertId, ruleId: a.ruleId, conditionState: a.conditionState, acknowledgment: a.acknowledgment, severity: a.severity })).sort((a, b) => (a.alertId < b.alertId ? -1 : 1));
  const { generatedAt: _g, evaluatedOn: _e, ...rcw } = await get('/regulatory-crosswalks');
  const { evaluatedOn: _e2, ...incident } = await get(`/incidents/${incidentId}`);
  return {
    system: await get('/history'),
    risk: await get('/risk-assessments'),
    mappings: await get('/control-mappings'),
    evidence: await get(`/evidence/${s.evidence.evidenceId}`),
    evidenceBytes: createHash('sha256').update((await call(base, S(`/evidence/${s.evidence.evidenceId}/download`))).text, 'utf8').digest('hex'),
    review: await get(`/governance-reviews/${s.review.reviewId}`),
    drift: (await get(`/drift-monitoring/evaluations/${s.driftWindow.evaluation.evaluationId}`)).evaluation,
    perf: (await get(`/performance-monitoring/evaluations/${s.perfWindow.evaluation.evaluationId}`)).evaluation,
    llm: (await get(`/llm-rag-governance/evaluations/${s.llmEval.evaluation.evaluationId}`)).evaluation,
    agentEval: strip((await get(`/agent-runtime/evaluations/${s.agentEval.evaluationId}`)).evaluation),
    lineageComponents: (await get('/ai-lineage/components?limit=500')).components,
    lineageRelationships: (await get('/ai-lineage/relationships')).relationships,
    thirdParty: await get('/third-party-risk'),
    regulatory: rcw,
    incident,
    incidentTimeline: (await get(`/incidents/${incidentId}/timeline`)).events,
    alerts: other,
  };
}

test('governance operating model end to end: roles, RACI, forums, calendar, sessions, outcomes, escalations, actions, metrics, exports, alerts, boundaries, preservation and hard restart', async (t) => {
  const env = tempRegistryEnv();
  let { base, child } = await start(env);
  const s = await seedLineageSystem(base, 'GOM Support Assistant');
  const id = s.sys.id;
  const stranger = must(await call(base, REG, { name: 'GOM Unrelated System', purpose: 'Second synthetic system for scope tests', owner: 'Other Team', systemType: 'ML', domain: 'Retail', lifecycleStage: 'DEVELOPMENT' })).record;
  const incidentId = must(await call(base, `${REG}/${id}/incidents`, { title: 'Assistant quoted an outdated refund window', description: 'Synthetic: an outdated refund window was quoted to customers.',
    category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT', detectionSource: 'USER_OR_CUSTOMER_REPORT', reporterName: 'Synthetic Support Agent', submissionKey: key() }), 201).incidentId;
  const before = await governanceState(base, s, incidentId);
  const ownerBefore = must(await call(base, `${REG}/${id}/history`), 200);

  // ---- [33, 34] empty model: every metric is "n of d" or NOT_DETERMINED, never a score; boundary on every response ------------
  const ov0 = must(await call(base, O('/overview?asOf=2026-12-07')), 200);
  assert.equal(ov0.asOf, '2026-12-07');
  for (const [k, m] of Object.entries(ov0.metrics)) {
    if (k === 'asOf' || k === 'noScoreComputed') continue;
    assert.ok(/^\d+ of \d+$/.test(/** @type {any} */ (m).value) || /** @type {any} */ (m).value === 'NOT_DETERMINED', `${k}: ${JSON.stringify(m)}`);
  }
  assert.equal(ov0.metrics.accountabilityAssigned.value, '0 of 10', 'population: the enterprise scope plus systems with a recorded role or assignment (none yet) × 10 activities');
  assert.equal(ov0.boundary.authorizationEffect, 'NONE'); assert.equal(ov0.boundary.committeeApproval, 'NOT_PERFORMED');
  assert.deepEqual(await opsActive(base, id), [], 'nothing recorded → no GMR-OPS alert (absence is a metric, not an alert)');

  // ---- [1, 2, 3, 4, 5, 6] roles: declared identity, server-decided state, duplicates, replay / conflict -------------------------
  const roleRes = must(await call(base, O('/roles'), roleBody({ title: 'Support AI Owner', declaredAssignee: 'AI Platform Team', ...sysScope(id) })), 201);
  const role = roleRes.subjectId;
  assert.match(role, /^GRL-[0-9A-F]{16}$/);
  const rec = roleRes.detail.record;
  assert.deepEqual([rec.status, rec.currentRevision, rec.actorIdentity, rec.scopeKey], ['ACTIVE', 1, 'DECLARED_IDENTITY_UNVERIFIED', id]);
  assert.equal(roleRes.boundary.organisationalAuthorityDetermination, 'NOT_PERFORMED');
  const entRole = must(await call(base, O('/roles'), roleBody({ title: 'Head of AI Governance', category: 'AI_GOVERNANCE_LEAD' })), 201).subjectId;
  const replayBody = roleBody({ title: 'Data Steward' , category: 'DATA_GOVERNANCE_LEAD', ...sysScope(id) });
  const steward = must(await call(base, O('/roles'), replayBody), 201).subjectId;
  const replay = must(await call(base, O('/roles'), replayBody), 200);
  assert.equal(replay.replayed, true); assert.equal(replay.subjectId, steward);
  bad(await call(base, O('/roles'), { ...replayBody, title: 'A different title, same key' }), 409, 'SUBMISSION_CONFLICT');
  assert.equal(bad(await call(base, O('/roles'), roleBody({ title: 'support ai OWNER', ...sysScope(id) })), 409, 'DUPLICATE_ROLE').existingId, role);
  bad(await call(base, O('/roles'), roleBody({ title: 'Ghost scope', ...sysScope('AIS-FFFFFFFFFFFF') })), 409, 'SYSTEM_NOT_FOUND');

  // ---- [36] forged state, identity, verification, authorization, determinations, source changes, notification, fetching ----------
  for (const [k, v, code] of /** @type {Array<[string, unknown, string]>} */ ([
    ['status', 'ACTIVE', 'STATE_NOT_ACCEPTED'], ['roleId', 'GRL-0000000000000001', 'STATE_NOT_ACCEPTED'], ['currentRevision', 4, 'STATE_NOT_ACCEPTED'],
    ['userId', 'u-1', 'ACTOR_NOT_ACCEPTED'], ['assigneeEmail', 'someone@example.com', 'ACTOR_NOT_ACCEPTED'], ['assigneeVerified', true, 'VERIFICATION_NOT_ACCEPTED'],
    ['authorizationDecision', 'APPROVED', 'AUTHORIZATION_NOT_ACCEPTED'], ['approved', true, 'AUTHORIZATION_NOT_ACCEPTED'], ['rbacRole', 'ADMIN', 'AUTHORIZATION_NOT_ACCEPTED'],
    ['committeeApproved', true, 'AUTHORIZATION_NOT_ACCEPTED'], ['complianceStatus', 'COMPLIANT', 'DETERMINATION_NOT_ACCEPTED'], ['iso42001Ready', true, 'DETERMINATION_NOT_ACCEPTED'],
    ['effectivenessScore', 90, 'DETERMINATION_NOT_ACCEPTED'], ['clearAlert', true, 'SOURCE_CHANGE_NOT_ACCEPTED'], ['setOwner', 'Someone', 'SOURCE_CHANGE_NOT_ACCEPTED'],
    ['closeIncident', true, 'SOURCE_CHANGE_NOT_ACCEPTED'], ['sendEmail', true, 'NOTIFICATION_NOT_SUPPORTED'], ['calendarSync', true, 'NOTIFICATION_NOT_SUPPORTED'],
    ['fetchUrl', 'https://intranet.example/raci', 'FETCH_NOT_SUPPORTED']])) {
    bad(await call(base, O('/roles'), roleBody({ title: `Forged ${k} attempt`, [k]: v })), 400, code);
  }
  bad(await call(base, O('/roles'), roleBody({ title: 'Location in text', description: 'Details at https://intranet.example.com/raci for the team.' })), 400, 'FETCH_NOT_SUPPORTED');
  bad(await call(base, O('/roles'), roleBody({ title: 'Credential in text', description: `Contains ${'AKIA' + 'IOSFODNN7EXAMPLE'} (synthetic).` })), 400, 'CREDENTIAL_REFUSED');

  // ---- [7, 8, 9, 10] RACI matrix and the QW11 ownership comparison (never changes the owner) -----------------------------------
  const assign = (/** @type {Record<string, unknown>} */ over) => call(base, O('/assignments'), { activity: 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP', roleId: role, raci: 'A',
    rationale: 'Declared accountable owner for registration', ...sysScope(id), ...ACT, submissionKey: key(), ...over });
  const evR = must(await assign({ activity: 'EVIDENCE_STEWARDSHIP', raci: 'R', roleId: steward }), 201).subjectId;
  assert.deepEqual(await opsActive(base, id), ['GMR-OPS-001'], '[35] system-scoped Responsible without Accountable');
  must(await assign({}), 201);
  bad(await assign(sysScope(stranger.id)), 409, 'ROLE_SCOPE_MISMATCH'); // a system-scoped role cannot act in another system's scope
  bad(await assign({ raci: 'X' }), 400, 'INVALID_INPUT');
  const ovA = must(await call(base, O('/overview?asOf=2026-12-07')), 200);
  const own = ovA.ownership.find((/** @type {any} */ o) => o.systemId === id);
  assert.deepEqual([own.state, own.qw11Owner, own.accountableAssignee, own.qw11OwnerChanged], ['DECLARED_NAMES_MATCH', 'AI Platform Team', 'AI Platform Team', false]);
  const cell = ovA.matrix.cells.find((/** @type {any} */ c) => c.scopeKey === id && c.activity === 'EVIDENCE_STEWARDSHIP');
  assert.equal(cell.state, 'NO_ACCOUNTABLE_RECORDED'); assert.equal(cell.responsible[0].roleId, steward);
  assert.equal(ovA.metrics.accountabilityAssigned.value, '1 of 20');
  must(await call(base, O(`/assignments/${evR}`), patch(1, { raci: 'A' }, 'The steward now holds accountability for evidence'), { method: 'PATCH' }), 200);
  assert.deepEqual(await opsActive(base, id), [], 'recording an Accountable role clears GMR-OPS-001');
  assert.deepEqual(must(await call(base, `${REG}/${id}/history`), 200), ownerBefore, '[10] the QW11 record (owner, revision) is untouched');

  // ---- [11, 12, 13] forums -------------------------------------------------------------------------------------------------------
  const forumBody = { name: 'AI Oversight Board', purpose: 'Illustrative oversight of AI governance matters.', chairRoleId: entRole, participantRoleIds: [], responsibilities: ['Review escalations'],
    cadence: 'QUARTERLY', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key() };
  const forumRes = must(await call(base, O('/forums'), forumBody), 201);
  const forum = forumRes.subjectId;
  assert.equal(forumRes.detail.record.constitutionVerified, 'NOT_VERIFIED');
  bad(await call(base, O('/forums'), { ...forumBody, name: 'Approval board', submissionKey: key(), approvalAuthority: true }), 400, 'AUTHORIZATION_NOT_ACCEPTED');
  bad(await call(base, O('/forums'), { ...forumBody, name: 'Ghost chair', chairRoleId: 'GRL-FFFFFFFFFFFFFFFF', submissionKey: key() }), 409, 'ROLE_NOT_ACTIVE');

  // ---- [14, 15, 16] oversight calendar: due states against the as-of date; no reminders, no generated sessions -------------------
  const sched = must(await call(base, O('/schedules'), { forumId: forum, topic: 'Quarterly AI oversight', cadence: 'QUARTERLY', nextReviewDate: '2026-12-01', declaredCoordinator: 'Synthetic Coordinator',
    scopeKind: 'ENTERPRISE', ...ACT, submissionKey: key() }), 201).subjectId;
  assert.equal(must(await call(base, O(`/schedules/${sched}?asOf=2026-11-30`)), 200).dueState, 'UPCOMING');
  assert.equal(must(await call(base, O(`/schedules/${sched}?asOf=2026-12-01`)), 200).dueState, 'DUE_TODAY');
  assert.equal(must(await call(base, O(`/schedules/${sched}?asOf=2026-12-07`)), 200).dueState, 'OVERDUE');
  bad(await call(base, O('/schedules'), { forumId: forum, topic: 'Auto', cadence: 'MONTHLY', declaredCoordinator: 'Synthetic', scopeKind: 'ENTERPRISE', rrule: 'FREQ=MONTHLY', ...ACT, submissionKey: key() }), 400, 'NOTIFICATION_NOT_SUPPORTED');
  assert.equal(must(await call(base, O('/sessions')), 200).total, 0, 'no session is generated from a schedule');

  // ---- [17, 18, 19, 20, 21, 30] sessions, pinned references, outcomes that are never approvals ----------------------------------
  const sid = must(await call(base, O('/sessions'), { forumId: forum, scheduleId: sched, title: 'Q4 oversight session', scheduledDate: '2026-12-01', declaredChair: 'Synthetic Chair',
    agendaTopics: ['Incident oversight', 'Review independence'], ...ACT, submissionKey: key() }), 201).subjectId;
  const ref = (/** @type {string} */ sourceType, /** @type {string} */ sourceId, over = {}) => call(base, O(`/sessions/${sid}/references`), { sourceType, sourceId, reason: 'On the agenda for executive oversight', ...ACT, submissionKey: key(), ...over });
  for (const [type, srcId] of [['INCIDENT', incidentId], ['GOVERNANCE_REVIEW', s.review.reviewId], ['EVIDENCE', s.evidence.evidenceId], ['CONTROL_MAPPING', s.mapping.mappingId], ['AI_SYSTEM', id]]) {
    const r = must(await ref(type, srcId), 201).detail.references.find((/** @type {any} */ x) => x.sourceId === srcId);
    assert.ok(r, type); assert.equal(r.sourceEffect, 'NONE', type); assert.ok(r.sourceRevisionAtLink, type); assert.equal(r.liveState, 'AVAILABLE', type); assert.equal(r.changedSinceLink, false, type);
  }
  bad(await ref('INCIDENT', incidentId), 409, 'DUPLICATE_REFERENCE');
  bad(await ref('EVIDENCE', 'EVD-0000000000000000'), 409, 'SOURCE_NOT_FOUND');
  bad(await ref('EVIDENCE', s.evidence.evidenceId, { resolveAlert: true }), 400, 'SOURCE_CHANGE_NOT_ACCEPTED');
  must(await call(base, O(`/sessions/${sid}`), patch(1, { status: 'IN_PROGRESS' }, 'Session opened by the chair'), { method: 'PATCH' }), 200);
  const det = must(await call(base, O(`/sessions/${sid}`)), 200);
  const reviewRef = det.references.find((/** @type {any} */ x) => x.sourceType === 'GOVERNANCE_REVIEW');
  // [21] an outcome about a QW15 review is recorded; it never approves, never changes the review, never stands in for its independent reviewer
  bad(await call(base, O(`/sessions/${sid}/outcomes`), { outcomeType: 'RECOMMENDATION_RECORDED', subjectReferenceId: reviewRef.referenceId, rationale: 'The board approves the review.', declaredDecisionOwner: 'Synthetic Chair',
    reviewOutcome: 'APPROVED', ...ACT, submissionKey: key() }), 400, 'SOURCE_CHANGE_NOT_ACCEPTED');
  bad(await call(base, O(`/sessions/${sid}/outcomes`), { outcomeType: 'APPROVED', rationale: 'Board approval.', declaredDecisionOwner: 'Synthetic Chair', ...ACT, submissionKey: key() }), 400);
  const oc = must(await call(base, O(`/sessions/${sid}/outcomes`), { outcomeType: 'RECOMMENDATION_RECORDED', subjectReferenceId: reviewRef.referenceId,
    rationale: 'Recommend the review owner revisit the evidence next month.', declaredDecisionOwner: 'Synthetic Chair', ...ACT, submissionKey: key() }), 201).detail.outcomes[0];
  assert.deepEqual([oc.authorizationEffect, oc.approvalStatus, oc.ownerIdentity], ['NONE', 'NOT_AN_APPROVAL', 'DECLARED_IDENTITY_UNVERIFIED']);
  assert.deepEqual(must(await call(base, `${REG}/${id}/governance-reviews/${s.review.reviewId}`), 200), before.review, '[21] the QW15 review is unchanged by the outcome');
  bad(await call(base, O(`/sessions/${sid}`), patch(2, { status: 'OUTCOME_RECORDED' }, 'Closing without the minutes'), { method: 'PATCH' }), 409, 'TRANSITION_PREREQUISITE');
  must(await call(base, O(`/sessions/${sid}`), patch(2, { status: 'OUTCOME_RECORDED', actualDate: '2026-12-01', discussionSummary: 'Synthetic minutes: oversight discussed.' }, 'Outcome and minutes recorded'), { method: 'PATCH' }), 200);
  bad(await call(base, O(`/sessions/${sid}`), patch(3, { title: 'Late edit' }, 'Edit after the outcome was recorded'), { method: 'PATCH' }), 409, 'RECORD_TERMINAL');
  bad(await call(base, O(`/sessions/${sid}`), patch(1, { title: 'Stale edit' }, 'Edit from a stale screen'), { method: 'PATCH' }), 409);
  assert.equal(must(await call(base, O(`/schedules/${sched}?asOf=2026-12-07`)), 200).dueState, 'OUTCOME_RECORDED_FOR_CYCLE');

  // ---- [22, 23, 24, 25, 26, 27, 28, 37] escalations and follow-up actions; GMR-OPS-003 / 004; acknowledgment ≠ clearing -----------
  const esc = must(await call(base, O('/escalations'), { concernType: 'OVERDUE_GOVERNANCE_FOLLOW_UP', sourceType: 'INCIDENT', sourceId: incidentId, concern: 'Incident follow-up has no recorded owner response.',
    priority: 'HIGH', priorityRationale: 'Customer-facing incident', declaredOwner: 'Synthetic Governance Lead', targetReviewDate: '2026-11-15', ...sysScope(id), ...ACT, submissionKey: key() }), 201).subjectId;
  const actionRes = must(await call(base, O('/actions'), { sourceKind: 'ESCALATION', sourceId: esc, description: 'Ask the incident owner for a written response', declaredOwner: 'Synthetic Lead', dueDate: '2026-11-20', ...ACT, submissionKey: key() }), 201);
  const act = actionRes.subjectId;
  assert.equal(actionRes.detail.record.scopeKey, id);
  assert.equal(actionRes.monitoring.triggered, true);
  assert.deepEqual(await opsActive(base, id), ['GMR-OPS-003', 'GMR-OPS-004']);
  const a3 = (await alerts(base, `systemId=${id}`)).find((/** @type {any} */ a) => a.ruleId === 'GMR-OPS-003');
  must(await call(base, `/governance/alerts/${a3.alertId}/acknowledgments`, { note: 'Owner contacted outside the platform', expectedRevision: a3.revision, submissionKey: key() }), 201);
  assert.deepEqual(await opsActive(base, id), ['GMR-OPS-003', 'GMR-OPS-004'], '[36] acknowledging does not clear');
  bad(await call(base, O(`/actions/${act}`), patch(1, { status: 'COMPLETED_RECORDED' }, 'Completed without a rationale'), { method: 'PATCH' }), 409, 'TRANSITION_PREREQUISITE');
  must(await call(base, O(`/actions/${act}`), patch(1, { status: 'COMPLETED_RECORDED', completionRationale: 'The incident owner replied in writing (declared).' }, 'Completion declared by the owner'), { method: 'PATCH' }), 200);
  must(await call(base, O(`/escalations/${esc}`), patch(1, { status: 'CLOSED_RECORDED', dispositionRationale: 'Response received and recorded.' }, 'Closed after the response'), { method: 'PATCH' }), 200);
  assert.deepEqual(await opsActive(base, id), [], 'recorded completion / closure clears GMR-OPS-003 / 004');
  assert.equal(must(await call(base, `${REG}/${id}/incidents/${incidentId}`), 200).incident.status, before.incident.incident.status, '[25] the escalated incident is not changed');

  // ---- [42] history: append-only, ordered, declared actors ---------------------------------------------------------------------
  const hist = must(await call(base, O('/history?limit=200')), 200);
  assert.ok(hist.total >= 15); assert.ok(hist.events.every((/** @type {any} */ e) => e.actorIdentity === 'DECLARED_IDENTITY_UNVERIFIED'));
  assert.deepEqual(hist.events.map((/** @type {any} */ e) => e.seq), [...hist.events.map((/** @type {any} */ e) => e.seq)].sort((a, b) => b - a), 'newest first');
  assert.match(hist.ordering, /^Newest first/);

  // ---- [43] exports: deterministic digest, safe headers, neutralised CSV ---------------------------------------------------------
  must(await call(base, O('/roles'), roleBody({ title: 'Formula owner', declaredAssignee: '=SUM(1+1)', ...sysScope(id) })), 201);
  for (const format of ['json', 'csv']) {
    const r = await fetch(base + O(`/export?format=${format}&asOf=2026-12-07`));
    const bytes = Buffer.from(await r.arrayBuffer());
    const text = bytes.toString('utf8');
    assert.equal(r.status, 200, text);
    assert.equal(r.headers.get('x-operating-model-export-sha256'), createHash('sha256').update(bytes).digest('hex'), `${format} digest`);
    assert.match(String(r.headers.get('content-disposition')), /^attachment;.*prasastek-governance-operating-model-2026-12-07/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.ok(!text.includes(env.dir) && !/registry\.sqlite|\.local-data/.test(text), 'no storage path in exports');
    if (format === 'json') {
      const j = JSON.parse(text);
      assert.equal(j.schemaVersion, 'prasastek.governance-operating-model-export/1'); assert.equal(j.asOf, '2026-12-07');
      assert.equal(j.roles.length, 4); assert.equal(j.outcomes[0].approvalStatus, 'NOT_AN_APPROVAL'); assert.equal(j.boundary.legalDetermination, 'NOT_PERFORMED');
    } else {
      assert.ok(text.startsWith('﻿')); assert.match(text, /\r\n/);
      assert.ok(text.includes('"\'=SUM(1+1)"'), 'a leading formula character is neutralised');
      assert.ok(!/(^|,)"=/m.test(text), 'no cell starts with an executable formula');
    }
  }
  bad(await call(base, O('/export?format=xml')), 400, 'INVALID_INPUT');

  // ---- [37] transport boundaries ------------------------------------------------------------------------------------------------
  const media = await call(base, O('/roles'), JSON.stringify(roleBody({ title: 'Media type refusal' })), { headers: { 'Content-Type': 'text/plain' } });
  bad(media, 415, 'UNSUPPORTED_MEDIA_TYPE');
  bad(await call(base, O('/roles'), JSON.stringify(roleBody({ title: 'Too large', description: 'x'.repeat(GOM_MAX_REQUEST_BYTES + 10) }))), 413, 'REQUEST_TOO_LARGE');
  bad(await call(base, O('/roles'), '{"title": '), 400, 'INVALID_INPUT');
  bad(await call(base, O('/roles?scope=x'), roleBody({ title: 'Query on write' })), 400, 'INVALID_INPUT');
  bad(await call(base, O('/roles'), roleBody({ title: 'Cross origin write' }), { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, O('/overview'), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, O(`/roles/${role}`), {}, { method: 'DELETE' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, O('/overview'), {}, { method: 'POST' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, O('/roles/GRL-0000000000000000')), 404, 'NOT_FOUND');
  assert.equal((await call(base, O('/committees'))).status, 404);
  assert.equal((await call(base, O(`/roles/${role}/outcomes`), {})).status, 404);
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) bad(await call(base.replace('127.0.0.1', lan.address), O('/overview')), 403, 'LOCAL_ONLY');
  else t.diagnostic('no non-loopback IPv4 interface: loopback restriction covered by the guard unit path');
  assert.equal(must(await call(base, O('/roles')), 200).total, 4, 'refused writes record nothing');
  // a system-scoped session cannot reference another system's record
  const strangerRole = must(await call(base, O('/roles'), roleBody({ title: 'Unrelated chair', declaredAssignee: 'Other Team', ...sysScope(stranger.id) })), 201).subjectId;
  const strangerForum = must(await call(base, O('/forums'), { ...forumBody, name: 'Unrelated board', chairRoleId: strangerRole, ...sysScope(stranger.id), submissionKey: key() }), 201).subjectId;
  const strangerSession = must(await call(base, O('/sessions'), { forumId: strangerForum, title: 'Unrelated session', scheduledDate: '2026-12-09', declaredChair: 'Synthetic Chair', agendaTopics: ['Scope'], ...ACT, submissionKey: key() }), 201).subjectId;
  bad(await call(base, O(`/sessions/${strangerSession}/references`), { sourceType: 'INCIDENT', sourceId: incidentId, reason: 'Cross-system reference attempt', ...ACT, submissionKey: key() }), 409, 'SOURCE_OUT_OF_SCOPE');
  const cands = must(await call(base, O(`/reference-candidates?scope=${stranger.id}`)), 200);
  assert.ok(Object.values(cands.candidates).flat().every((/** @type {any} */ c) => c.systemId === null || c.systemId === stranger.id), 'candidates never cross the scope');

  // ---- [38, 25] preservation of every QW10–QW24 record and every non-operating-model alert ---------------------------------------
  assert.deepEqual(await governanceState(base, s, incidentId), before, 'operating-model writes never change registry, risk, controls, evidence, reviews, monitoring, LLM / agent, lineage, third-party, regulatory or incident records');

  // ---- [41] hard kill + restart on the same databases -----------------------------------------------------------------------------
  must(await call(base, O('/escalations'), { concernType: 'UNASSIGNED_ACCOUNTABILITY', activity: 'MODEL_MONITORING_OVERSIGHT', concern: 'Nobody is accountable for monitoring oversight.', priority: 'MEDIUM',
    priorityRationale: 'Oversight gap', declaredOwner: 'Synthetic Governance Lead', targetReviewDate: '2026-11-30', ...sysScope(id), ...ACT, submissionKey: key() }), 201);
  const activeBefore = await opsActive(base, id);
  assert.deepEqual(activeBefore, ['GMR-OPS-004']);
  const { asOf: _a, ...ovBefore } = must(await call(base, O('/overview?asOf=2026-12-07')), 200);
  const histBefore = must(await call(base, O('/history?limit=200')), 200).events;
  const sessBefore = must(await call(base, O(`/sessions/${sid}?asOf=2026-12-07`)), 200);
  await stop(child, 'SIGKILL');
  const refused = await fetch(base + '/health').then(() => 'answered', (e) => String(e?.cause?.code ?? e?.message));
  assert.notEqual(refused, 'answered', 'the killed process no longer answers');
  ({ base, child } = await start(env));
  { const { asOf: _a2, ...ovAfter } = must(await call(base, O('/overview?asOf=2026-12-07')), 200); assert.deepEqual(ovAfter, ovBefore, 'overview, matrix and metrics survive the hard restart'); }
  assert.deepEqual(must(await call(base, O('/history?limit=200')), 200).events, histBefore);
  assert.deepEqual(must(await call(base, O(`/sessions/${sid}?asOf=2026-12-07`)), 200), sessBefore);
  assert.deepEqual(await opsActive(base, id), activeBefore, 'alerts survive the hard restart');
  must(await call(base, '/governance/monitoring/evaluations', {}), 201);
  assert.deepEqual(await opsActive(base, id), activeBefore, 'a fresh evaluation after restart raises nothing new and clears nothing');
  assert.deepEqual(await governanceState(base, s, incidentId), before, 'earlier records unchanged after the restart');
  must(await call(base, O('/roles'), roleBody({ title: 'Post-restart role' })), 201);
  await stop(child);
});
