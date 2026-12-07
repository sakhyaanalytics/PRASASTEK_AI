import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { REG, call, must, seedLineageSystem } from './helpers/aiLineageFixtures.mjs';
import { INC_MAX_REQUEST_BYTES } from '../server/contracts/incidentManagementContract.mjs';

// QUICKWIN-24 — AI incident management over HTTP against the real server process (own port range 32500–32999):
// registration with server-decided defaults (REPORTED / SUSPECTED / UNDETERMINED), recorded triage with a stated severity
// basis, controlled lifecycle transitions, explicit read-only links to QW13–QW23 records with pinned revisions and live
// state, response actions that are declared and never executed, human regulatory reporting reviews pinned to a QW23
// requirement revision (no legal determination, no deadline, no notification), post-incident review, closure
// prerequisites with recorded unresolved items, reopen, timeline, JSON / CSV exports with a verified digest, the GMR-INC
// alert lifecycle, boundary refusals, preservation of every earlier record and a hard process kill + restart on the same
// temp databases. Synthetic records only; expected values are written out independently of the implementation.

const children = new Set();
/** @param {Record<string, string>} env */
async function start(env) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 32500 + Math.floor(Math.random() * 500);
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
const sha = (/** @type {string} */ t) => createHash('sha256').update(t, 'utf8').digest('hex');
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData/;
/** @param {{ status: number, body: any, text: string }} r @param {number} status @param {string} [code] */
const bad = (r, status, code) => { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body?.code, `AI_INCIDENT_${code}`, r.text); assert.doesNotMatch(r.text, SAFE); return r.body; };
const key = () => randomUUID();
const I = (/** @type {string} */ sys, rest = '') => `${REG}/${sys}/incidents${rest}`;
const GOV11 = 'RCR-5EED000000000101', GOV15 = 'RCR-5EED000000000102';
const incBody = (over = {}) => ({ title: 'Assistant quoted an outdated refund window', description: 'Synthetic: the assistant quoted a 14-day refund window instead of 30 days to several customers.',
  category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT', detectionSource: 'USER_OR_CUSTOMER_REPORT', reporterName: 'Synthetic Support Agent', occurredAt: '2026-11-30', discoveredAt: '2026-12-01T09:30Z',
  reportedSeverity: 'HIGH', submissionKey: key(), ...over });
const step = (/** @type {string} */ toStatus, /** @type {number} */ rev, over = {}) => ({ toStatus, reason: `Moving to ${toStatus} after the team review`, declaredActor: 'Incident Lead', expectedRevision: rev, submissionKey: key(), ...over });

/** @param {string} base @param {string} q */
const alerts = async (base, q) => must(await call(base, '/governance/alerts?' + q), 200).alerts;
const incActive = async (/** @type {string} */ base, /** @type {string} */ systemId) => (await alerts(base, `systemId=${systemId}`))
  .filter((/** @type {any} */ a) => a.category === 'INCIDENT_MANAGEMENT' && a.conditionState === 'ACTIVE').map((/** @type {any} */ a) => a.ruleId).sort();

/** Every QW10–QW23 record of the seeded system as served by its own API (non-incident alert identity / state only). @param {string} base @param {Record<string, any>} s */
async function governanceState(base, s) {
  const S = (/** @type {string} */ p) => `${REG}/${s.sys.id}${p}`;
  const get = async (/** @type {string} */ p) => must(await call(base, S(p)), 200);
  const strip = (/** @type {any} */ o) => { const { monitoring: _m, ...rest } = o ?? {}; return rest; };
  const other = (await alerts(base, `systemId=${s.sys.id}`)).filter((/** @type {any} */ a) => a.category !== 'INCIDENT_MANAGEMENT')
    .map((/** @type {any} */ a) => ({ alertId: a.alertId, ruleId: a.ruleId, conditionState: a.conditionState, acknowledgment: a.acknowledgment, severity: a.severity })).sort((a, b) => (a.alertId < b.alertId ? -1 : 1));
  const { generatedAt: _g, evaluatedOn: _e, ...rcw } = await get('/regulatory-crosswalks');
  return {
    system: await get('/history'),
    risk: await get('/risk-assessments'),
    mappings: await get('/control-mappings'),
    evidence: await get(`/evidence/${s.evidence.evidenceId}`),
    evidenceBytes: sha((await call(base, S(`/evidence/${s.evidence.evidenceId}/download`))).text),
    review: await get(`/governance-reviews/${s.review.reviewId}`),
    drift: (await get(`/drift-monitoring/evaluations/${s.driftWindow.evaluation.evaluationId}`)).evaluation,
    perf: (await get(`/performance-monitoring/evaluations/${s.perfWindow.evaluation.evaluationId}`)).evaluation,
    llm: (await get(`/llm-rag-governance/evaluations/${s.llmEval.evaluation.evaluationId}`)).evaluation,
    agentEval: strip((await get(`/agent-runtime/evaluations/${s.agentEval.evaluationId}`)).evaluation),
    lineageComponents: (await get('/ai-lineage/components?limit=500')).components,
    lineageRelationships: (await get('/ai-lineage/relationships')).relationships,
    thirdParty: await get('/third-party-risk'),
    regulatory: rcw,
    alerts: other,
  };
}

test('AI incident management end to end: lifecycle, triage, links, actions, reporting review, post-incident review, closure, reopen, exports, alerts, boundaries, preservation and hard restart', async (t) => {
  const env = tempRegistryEnv();
  let { base, child } = await start(env);
  const s = await seedLineageSystem(base, 'INC Support Assistant');
  const sysBody = (/** @type {string} */ name) => ({ name, purpose: 'Second synthetic system for incident scope tests', owner: 'AI Platform Team', systemType: 'ML', domain: 'Retail', lifecycleStage: 'DEVELOPMENT' });
  const other = must(await call(base, REG, sysBody('INC Affected System'))).record;
  const stranger = must(await call(base, REG, sysBody('INC Unrelated System'))).record;
  const strangerEv = must(await call(base, `${REG}/${stranger.id}/evidence`, { title: 'Unrelated note', category: 'MONITORING_REPORT', fileName: 'n.txt', declaredMediaType: 'text/plain', contentBase64: Buffer.from('Synthetic unrelated\n').toString('base64'), submissionKey: key() })).record;
  const id = s.sys.id;
  const before = await governanceState(base, s);
  assert.deepEqual(must(await call(base, I(id)), 200).incidents, [], 'no incident before registration');

  // ---- [1, 2, 3, 4] registration: server-decided status / classification / severity; affected systems; boundary ------------
  const regBody = incBody({ affectedSystemIds: [other.id], triageDueOn: '2026-01-02', regulatoryReviewRequired: true });
  const created = must(await call(base, I(id), regBody), 201);
  const inc = created.detail.incident;
  const incId = created.incidentId;
  assert.match(incId, /^INC-[0-9A-F]{16}$/);
  assert.equal(inc.status, 'REPORTED'); assert.equal(inc.classification, 'SUSPECTED'); assert.equal(inc.severity, 'UNDETERMINED', 'reporter severity is not the recorded severity');
  assert.equal(inc.reportedSeverity, 'HIGH'); assert.equal(inc.currentRevision, 1); assert.equal(inc.reporterVerification, 'UNVERIFIED'); assert.equal(inc.incidentConfirmation, 'NOT_PERFORMED');
  assert.equal(created.detail.role, 'PRIMARY'); assert.deepEqual(created.detail.affectedSystems.map((/** @type {any} */ a) => a.systemId), [other.id]);
  assert.equal(created.boundary.seriousIncidentDetermination, 'NOT_PERFORMED'); assert.equal(created.boundary.externalNotification, 'NONE'); assert.equal(created.boundary.technicalActionExecution, 'NONE');
  assert.equal(created.monitoring.triggered, true);
  const replay = must(await call(base, I(id), regBody), 200);
  assert.equal(replay.replayed, true); assert.equal(replay.incidentId, incId);
  bad(await call(base, I(id), { ...regBody, title: 'A different title with the same key' }), 409, 'SUBMISSION_CONFLICT');
  assert.equal(bad(await call(base, I(id), incBody({ title: 'assistant QUOTED an outdated refund window' })), 409, 'DUPLICATE_INCIDENT').existingIncidentId, incId);
  bad(await call(base, I(id), incBody({ title: 'Self-affected', affectedSystemIds: [id] })), 409, 'AFFECTED_SYSTEM_INVALID');
  bad(await call(base, I(id), incBody({ title: 'Unknown affected', affectedSystemIds: ['AIS-FFFFFFFFFFFF'] })), 409, 'AFFECTED_SYSTEM_INVALID');

  // ---- [5, 36] forged state, identity, verification, determinations, execution, fetching, credentials ---------------------
  for (const [k, v, code] of /** @type {Array<[string, unknown, string]>} */ ([['severity', 'CRITICAL', 'STATE_NOT_ACCEPTED'], ['classification', 'CONFIRMED_RECORDED', 'STATE_NOT_ACCEPTED'], ['status', 'CLOSED', 'STATE_NOT_ACCEPTED'],
    ['incidentId', 'INC-0000000000000001', 'STATE_NOT_ACCEPTED'], ['seriousIncident', true, 'DETERMINATION_NOT_ACCEPTED'], ['reportingDeadline', '2026-12-10', 'DETERMINATION_NOT_ACCEPTED'],
    ['legalViolation', true, 'DETERMINATION_NOT_ACCEPTED'], ['riskScore', 9, 'DETERMINATION_NOT_ACCEPTED'], ['clearAlert', true, 'DETERMINATION_NOT_ACCEPTED'], ['reporterVerified', true, 'VERIFICATION_NOT_ACCEPTED'],
    ['verifiedReporter', 'Chief Counsel', 'ACTOR_NOT_ACCEPTED'], ['userId', 'u-1', 'ACTOR_NOT_ACCEPTED'], ['disableModel', true, 'EXECUTION_NOT_SUPPORTED'], ['notifyRegulator', true, 'EXECUTION_NOT_SUPPORTED'],
    ['fetchUrl', 'https://intranet.example/incident', 'FETCH_NOT_SUPPORTED']])) {
    bad(await call(base, I(id), incBody({ title: `Forged ${k} attempt`, [k]: v })), 400, code);
  }
  bad(await call(base, I(id), incBody({ title: 'Location in text', description: 'Details at https://intranet.example.com/incidents/42 for the team.' })), 400, 'FETCH_NOT_SUPPORTED');
  bad(await call(base, I(id), incBody({ title: 'Credential in text', description: `Prompt contained ${'AKIA' + 'IOSFODNN7EXAMPLE'} (synthetic).` })), 400, 'CREDENTIAL_REFUSED');

  // ---- [6, 7, 8, 24] triage: owner prerequisite, rationale + basis for a determined severity; list filters and counts ------------
  bad(await call(base, I(id, `/${incId}/transitions`), step('TRIAGED', 1)), 409, 'TRANSITION_PREREQUISITE');
  bad(await call(base, I(id, `/${incId}/triage`), { changes: { severity: 'HIGH' }, expectedRevision: 1, changeReason: 'Severity recorded by the lead', declaredActor: 'Triage Lead', submissionKey: key() }, { method: 'PATCH' }), 400, 'INVALID_INPUT');
  const triage = { changes: { assignedOwner: 'Support AI Owner', severity: 'HIGH', severityRationale: 'About forty customers received a wrong refund window over two days.', severityBasis: { affectedPeople: 'About 40 customers (declared)', uncertaintyGaps: 'Exact count unknown' },
    classification: 'CONFIRMED_RECORDED', classificationRationale: 'Reproduced by the support lead from three chat transcripts.', investigationStatus: 'IN_PROGRESS' }, expectedRevision: 1, changeReason: 'Initial triage recorded by the lead', declaredActor: 'Triage Lead', submissionKey: key() };
  const tri = must(await call(base, I(id, `/${incId}/triage`), triage, { method: 'PATCH' }), 200).detail.incident;
  assert.equal(tri.severity, 'HIGH'); assert.equal(tri.classification, 'CONFIRMED_RECORDED'); assert.equal(tri.currentRevision, 2); assert.equal(tri.status, 'REPORTED', 'triage does not move the status');
  assert.equal(tri.incidentConfirmation, 'NOT_PERFORMED', 'a recorded confirmation is not a platform confirmation');
  bad(await call(base, I(id, `/${incId}/triage`), { ...triage, submissionKey: key() }, { method: 'PATCH' }), 409, 'STALE_REVISION');
  const list = must(await call(base, I(id, '?status=OPEN&severity=HIGH')), 200);
  assert.equal(list.incidents.length, 1); assert.equal(list.overview.denominator, 1); assert.equal(list.overview.bySeverity.HIGH, 1); assert.match(list.overview.denominatorMeaning, /primary or an explicitly linked affected/);
  assert.equal(must(await call(base, I(id, '?severity=LOW')), 200).incidents.length, 0);
  bad(await call(base, I(id, '?severity=SEV1')), 400, 'INVALID_INPUT');

  // ---- [9, 10, 11] lifecycle: one step forward; invalid jumps refused with the allowed transitions ---------------------------
  must(await call(base, I(id, `/${incId}/transitions`), step('TRIAGED', 2)), 200);
  assert.deepEqual(bad(await call(base, I(id, `/${incId}/transitions`), step('RECOVERING', 3)), 409, 'INVALID_TRANSITION').allowedTransitions, ['INVESTIGATING']);
  bad(await call(base, I(id, `/${incId}/transitions`), step('CLOSED', 3)), 400, 'INVALID_INPUT');
  must(await call(base, I(id, `/${incId}/transitions`), step('INVESTIGATING', 3)), 200);

  // ---- [12, 13, 14, 15, 16] links: explicit, scoped, pinned revision + live state; no causality inferred --------------------
  const sysAlerts = (await alerts(base, `systemId=${id}`)).filter((/** @type {any} */ a) => a.category !== 'INCIDENT_MANAGEMENT');
  assert.ok(sysAlerts.length > 0, 'the seeded system has QW16 alerts to reference');
  const linkBody = (/** @type {string} */ sourceType, /** @type {string} */ sourceId, over = {}) => ({ sourceType, sourceId, relationship: 'INVESTIGATION_CONTEXT', linkReason: 'Context reviewed during the investigation', declaredActor: 'Incident Lead', submissionKey: key(), ...over });
  const links = [['GOVERNANCE_ALERT', sysAlerts[0].alertId], ['EVIDENCE', s.evidence.evidenceId], ['CONTROL_MAPPING', s.mapping.mappingId], ['GOVERNANCE_REVIEW', s.review.reviewId],
    ['DRIFT_EVALUATION', s.driftWindow.evaluation.evaluationId], ['LLM_RAG_EVALUATION', s.llmEval.evaluation.evaluationId], ['AGENT_RUNTIME_RUN', s.run.runId], ['REGULATORY_REQUIREMENT', GOV11]];
  for (const [type, sid] of links) {
    const r = must(await call(base, I(id, `/${incId}/links`), linkBody(type, sid)), 201);
    const l = r.detail.links.find((/** @type {any} */ x) => x.sourceId === sid);
    assert.ok(l, type); assert.equal(l.causalityInference, 'NOT_PERFORMED'); assert.equal(l.sourceRecordEffect, 'NONE'); assert.ok(l.sourceRevisionAtLink, type); assert.equal(l.liveState, type === 'EVIDENCE' ? 'AVAILABLE' : l.liveState);
    assert.equal(l.sourceSystemId, type === 'REGULATORY_REQUIREMENT' ? null : id, type);
  }
  bad(await call(base, I(id, `/${incId}/links`), linkBody('EVIDENCE', s.evidence.evidenceId)), 409, 'DUPLICATE_LINK');
  bad(await call(base, I(id, `/${incId}/links`), linkBody('EVIDENCE', strangerEv.evidenceId)), 409, 'SOURCE_OUT_OF_SCOPE');
  bad(await call(base, I(id, `/${incId}/links`), linkBody('EVIDENCE', 'EVD-0000000000000000')), 409, 'SOURCE_NOT_FOUND');
  bad(await call(base, I(id, `/${incId}/links`), linkBody('EVIDENCE', s.evidence.evidenceId, { relationship: 'RECORDED_CAUSAL_FINDING' })), 400, 'INVALID_INPUT');
  must(await call(base, I(id, `/${incId}/links`), linkBody('EVIDENCE', s.evidence.evidenceId, { relationship: 'RECORDED_CAUSAL_FINDING', evidenceBasis: 'The runbook shows the outdated refund text was served by the assistant.',
    limitations: 'Single synthetic runbook; not independently verified.' })), 201);
  const cand = must(await call(base, I(id, `/${incId}/link-candidates`)), 200);
  assert.deepEqual([...cand.scopeSystemIds].sort(), [id, other.id].sort());
  assert.ok(cand.candidates.EVIDENCE.items.every((/** @type {any} */ c) => c.systemId !== stranger.id), 'candidates never include out-of-scope systems');
  assert.ok(cand.candidates.EVIDENCE.items.length <= 50);

  // ---- [17, 18, 19] response actions: declared, never executed; evidence links; revisions; terminal is read-only -----------
  must(await call(base, I(id, `/${incId}/transitions`), step('RESPONSE_IN_PROGRESS', 4)), 200);
  bad(await call(base, I(id, `/${incId}/actions`), { actionType: 'CONTAINMENT', description: 'Disable the model in production right now.', owner: 'Support Ops', disableModel: true, declaredActor: 'Lead', submissionKey: key() }), 400, 'EXECUTION_NOT_SUPPORTED');
  const a1 = must(await call(base, I(id, `/${incId}/actions`), { actionType: 'CONTAINMENT', description: 'Withdraw the refund answer template (declared by support, not executed here).', owner: 'Support Ops', targetDate: '2026-01-05',
    evidenceLinks: [{ evidenceId: s.evidence.evidenceId, linkReason: 'Runbook documents the template withdrawal step' }], declaredActor: 'Incident Lead', submissionKey: key() }), 201);
  const actionId = a1.subjectId;
  assert.match(actionId, /^INA-[0-9A-F]{16}$/);
  const act = a1.detail.actions.find((/** @type {any} */ x) => x.actionId === actionId);
  assert.equal(act.execution, 'NONE'); assert.equal(act.completionVerification, 'NOT_VALIDATED'); assert.equal(act.status, 'NOT_STARTED'); assert.equal(act.evidenceLinks[0].statusAtRecord, 'SUBMITTED');
  bad(await call(base, I(id, `/${incId}/actions`), { actionType: 'CORRECTIVE_ACTION', description: 'Link evidence from an unrelated system.', owner: 'Support Ops', evidenceLinks: [{ evidenceId: strangerEv.evidenceId, linkReason: 'Out of scope evidence link' }], declaredActor: 'Lead', submissionKey: key() }), 409);
  const a2 = must(await call(base, I(id, `/${incId}/actions`), { actionType: 'STAKEHOLDER_COMMUNICATION', description: 'Support drafts an apology note for affected customers (declared).', owner: 'Support Comms', declaredActor: 'Incident Lead', submissionKey: key() }), 201);
  must(await call(base, I(id, `/${incId}/actions/${a2.subjectId}`), { changes: { status: 'COMPLETED_RECORDED', declaredCompletedOn: '2026-12-05', completionRationale: 'Comms team reports the note was sent by their own process.' },
    expectedRevision: 1, changeReason: 'Completion declared by the comms owner', declaredActor: 'Incident Lead', submissionKey: key() }, { method: 'PATCH' }), 200);
  bad(await call(base, I(id, `/${incId}/actions/${a2.subjectId}`), { changes: { status: 'IN_PROGRESS' }, expectedRevision: 2, changeReason: 'Trying to reopen a terminal action', declaredActor: 'Lead', submissionKey: key() }, { method: 'PATCH' }), 409, 'ACTION_TERMINAL');
  bad(await call(base, I(id, `/${incId}/actions/INA-0000000000000000`), { changes: { status: 'IN_PROGRESS' }, expectedRevision: 1, changeReason: 'Unknown action revision', declaredActor: 'Lead', submissionKey: key() }, { method: 'PATCH' }), 404, 'ACTION_NOT_FOUND');
  assert.deepEqual(await incActive(base, id), ['GMR-INC-002', 'GMR-INC-003'], 'late open action and open reporting review; triage overdue cleared once triaged');

  // ---- [20, 21, 22] reporting review: pinned QW23 requirement revision; no determination, deadline or notification -----------
  bad(await call(base, I(id, `/${incId}/reporting-reviews`), { requirementId: GOV11, disposition: 'NOT_RELEVANT_RECORDED', submissionKey: key() }), 400, 'INVALID_INPUT');
  bad(await call(base, I(id, `/${incId}/reporting-reviews`), { requirementId: GOV11, reportingDeadline: '2026-12-15', submissionKey: key() }), 400, 'DETERMINATION_NOT_ACCEPTED');
  bad(await call(base, I(id, `/${incId}/reporting-reviews`), { requirementId: GOV11, submitNotification: true, submissionKey: key() }), 400, 'EXECUTION_NOT_SUPPORTED');
  bad(await call(base, I(id, `/${incId}/reporting-reviews`), { requirementId: 'RCR-0000000000000000', submissionKey: key() }), 409, 'REQUIREMENT_NOT_FOUND');
  const rr = must(await call(base, I(id, `/${incId}/reporting-reviews`), { requirementId: GOV15, disposition: 'LEGAL_REVIEW_REQUIRED', declaredReviewer: 'Synthetic Counsel', reviewDate: '2026-12-06',
    possibleRelevance: 'Counsel asked to review internal accountability expectations.', submissionKey: key() }), 201).detail.reportingReviews[0];
  assert.equal(rr.requirementRevision, 1); assert.ok(rr.editionId); assert.equal(rr.legalDetermination, 'NOT_PERFORMED'); assert.equal(rr.deadlineCalculation, 'NOT_PERFORMED');
  assert.equal(rr.notificationSubmittedByPlatform, false); assert.equal(rr.reviewerVerification, 'UNVERIFIED');

  // ---- [23, 25, 26] closure prerequisites, item by item; nothing changes on refusal; closed is read-only -------------------
  must(await call(base, I(id, `/${incId}/transitions`), step('RECOVERING', 5)), 200);
  bad(await call(base, I(id, `/${incId}/post-incident-review`), { summary: 'x', declaredReviewOwner: 'Review Owner', expectedRevision: 0, submissionKey: key() }), 400, 'INVALID_INPUT');
  must(await call(base, I(id, `/${incId}/transitions`), step('POST_INCIDENT_REVIEW', 6)), 200);
  const closeBody = { closureRationale: 'All declared response steps were recorded by the team after the review.', closureDisposition: 'RESPONSE_COMPLETED_RECORDED', declaredActor: 'Incident Lead', expectedRevision: 7, submissionKey: key() };
  const unmet = bad(await call(base, I(id, `/${incId}/closure`), closeBody), 409, 'CLOSURE_PREREQUISITES').unmet;
  assert.equal(unmet.length, 2, JSON.stringify(unmet)); assert.ok(unmet.some((/** @type {any} */ u) => /post-incident review/.test(u.message ?? u))); assert.ok(unmet.some((/** @type {any} */ u) => (u.message ?? u).includes(actionId)));
  assert.equal(must(await call(base, I(id, `/${incId}`)), 200).incident.status, 'POST_INCIDENT_REVIEW', 'refused closure changes nothing');
  must(await call(base, I(id, `/${incId}/post-incident-review`), { summary: 'An outdated policy document remained in the knowledge source used by the assistant.', rootCauseState: 'HYPOTHESIS_RECORDED',
    rootCause: 'Stale document in the RAG source (hypothesis)', lessonsLearned: 'Review knowledge sources after policy changes.', declaredReviewOwner: 'Review Owner', expectedRevision: 0, submissionKey: key() }), 201);
  const closed = must(await call(base, I(id, `/${incId}/closure`), { ...closeBody, submissionKey: key(), actionDispositions: [{ actionId, disposition: 'CARRIED_FORWARD_RECORDED', note: 'Carried into the support backlog' }] }), 200).detail;
  assert.equal(closed.incident.status, 'CLOSED'); assert.equal(closed.incident.evidenceBasisState, 'EVIDENCE_LINKED'); assert.equal(closed.incident.postReviewRevisionAtClosure, 1);
  assert.deepEqual(closed.incident.unresolvedAtClosure, ['1 response action(s) remain open (disposed at closure, not completed).', 'Investigation status is IN_PROGRESS, not CONCLUDED_RECORDED.',
    'A regulatory reporting review is marked as required and no concluded human review is recorded.', 'Root cause: HYPOTHESIS_RECORDED (no recorded causal conclusion).']);
  assert.deepEqual(closed.allowedTransitions, ['INVESTIGATING']);
  assert.deepEqual(await incActive(base, id), ['GMR-INC-002', 'GMR-INC-003'], 'closure clears no alert');
  bad(await call(base, I(id, `/${incId}/actions/${actionId}`), { changes: { status: 'IN_PROGRESS' }, expectedRevision: 1, changeReason: 'Work started on it after closure', declaredActor: 'Lead', submissionKey: key() }, { method: 'PATCH' }), 409, 'INCIDENT_CLOSED');
  bad(await call(base, I(id, `/${incId}/links`), linkBody('GOVERNANCE_REVIEW', s.review.reviewId, { relationship: 'REPORTED_IN_CONNECTION' })), 409, 'INCIDENT_CLOSED');

  // ---- [27, 28] affected system reads; only the primary writes ------------------------------------------------------------
  const affList = must(await call(base, I(other.id)), 200);
  assert.deepEqual(affList.incidents.map((/** @type {any} */ x) => [x.incidentId, x.role]), [[incId, 'AFFECTED']]);
  assert.equal(must(await call(base, I(other.id, `/${incId}`)), 200).role, 'AFFECTED');
  assert.equal(bad(await call(base, I(other.id, `/${incId}/transitions`), step('INVESTIGATING', 8)), 409, 'PRIMARY_SYSTEM_REQUIRED').primarySystemId, id);
  bad(await call(base, I(stranger.id, `/${incId}`)), 404, 'INCIDENT_NOT_FOUND');
  assert.equal(must(await call(base, I(stranger.id)), 200).incidents.length, 0);

  // ---- [29, 30, 31] timeline and exports (deterministic content digest, safe headers, neutralised CSV) ----------------------
  const tl = must(await call(base, I(id, `/${incId}/timeline`)), 200);
  assert.equal(tl.events[0].eventType, 'INCIDENT_REGISTERED'); assert.ok(tl.events.every((/** @type {any} */ e) => e.actorVerification === 'UNVERIFIED'));
  assert.equal(tl.events.at(-1).eventType, 'CLOSED'); assert.equal(tl.events.at(-1).statusAfter, 'CLOSED');
  for (const ev of ['AFFECTED_SYSTEM_LINKED', 'TRIAGE_REVISED', 'STATUS_CHANGED', 'SOURCE_LINKED', 'ACTION_RECORDED', 'ACTION_REVISED', 'REPORTING_REVIEW_RECORDED', 'POST_INCIDENT_REVIEW_RECORDED']) assert.ok(tl.events.some((/** @type {any} */ e) => e.eventType === ev), ev);
  for (const format of ['json', 'csv']) {
    const r = await fetch(base + I(id, `/${incId}/export?format=${format}`));
    const bytes = Buffer.from(await r.arrayBuffer()); // raw bytes: Response.text() would drop the CSV byte-order mark
    const text = bytes.toString('utf8');
    assert.equal(r.status, 200, text);
    assert.equal(r.headers.get('x-incident-export-sha256'), createHash('sha256').update(bytes).digest('hex'), `${format} digest`);
    assert.match(String(r.headers.get('content-disposition')), /^attachment;/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(!text.includes(env.dir) && !/registry\.sqlite|\.local-data/.test(text), 'no storage path in exports');
    if (format === 'json') { const j = JSON.parse(text); assert.equal(j.incident.incidentId, incId); assert.ok(Array.isArray(j.limitations)); }
    else { assert.ok(text.startsWith('﻿')); assert.match(text, /\r\n/); }
  }
  bad(await call(base, I(id, `/${incId}/export?format=xml`)), 400, 'INVALID_INPUT');

  // ---- [32] reopen with a reason; concluded human review and recorded completion clear the conditions --------------------------
  must(await call(base, I(id, `/${incId}/transitions`), step('INVESTIGATING', 8, { reason: 'Reopened to record the concluded legal review' })), 200);
  must(await call(base, I(id, `/${incId}/reporting-reviews`), { requirementId: GOV15, disposition: 'NOT_RELEVANT_RECORDED', rationale: 'Declared by counsel: not a reportable matter under the pinned reference.',
    declaredReviewer: 'Synthetic Counsel', reviewDate: '2026-12-07', limitations: 'Human review only; unverified; synthetic.', externalNotificationStatus: 'NOT_APPLICABLE_RECORDED', submissionKey: key() }), 201);
  assert.deepEqual(await incActive(base, id), ['GMR-INC-002'], 'a concluded human review clears GMR-INC-003 (no legal determination is made)');

  // ---- [37] transport boundaries ------------------------------------------------------------------------------------------
  const media = await call(base, I(id), JSON.stringify(incBody({ title: 'Media type refusal' })), { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(media.status, 415, media.text); assert.doesNotMatch(media.text, SAFE);
  bad(await call(base, I(id), JSON.stringify(incBody({ title: 'Too large', description: 'x'.repeat(INC_MAX_REQUEST_BYTES + 10) }))), 413, 'REQUEST_TOO_LARGE');
  bad(await call(base, I(id), '{"title": '), 400, 'INVALID_INPUT');
  bad(await call(base, I(id), incBody({ title: 'Cross origin write' }), { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, I(id), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, I('AIS-FFFFFFFFFFFF')), 404, 'SYSTEM_NOT_FOUND');
  bad(await call(base, I('AI-001'), incBody({ title: 'Fixture write' })), 403, 'FIXTURE_READ_ONLY');
  bad(await call(base, I(id, `/${incId}`), {}, { method: 'DELETE' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, I(id, `/${incId}/actions/${actionId}`), {}, { method: 'DELETE' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, I(id, '/INC-0000000000000000')), 404, 'INCIDENT_NOT_FOUND');
  assert.equal((await call(base, I(id, `/${incId}/unknown-kind`))).status, 404);
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) {
    const r = await call(base.replace('127.0.0.1', lan.address), I(id));
    assert.equal(r.status, 403, r.text);
  } else t.diagnostic('no non-loopback IPv4 interface: loopback restriction covered by the shared registry guard tests');
  assert.equal(must(await call(base, I(id)), 200).incidents.length, 1, 'refused writes record nothing');

  // ---- [38] preservation of every QW10–QW23 record ---------------------------------------------------------------------------
  assert.deepEqual(await governanceState(base, s), before, 'incident writes never change risk, controls, evidence, reviews, monitoring, LLM / agent, lineage, third-party or regulatory records');

  // ---- [41] hard kill + restart on the same databases ---------------------------------------------------------------------------
  const { evaluatedOn: _e, ...detailBefore } = must(await call(base, I(id, `/${incId}`)), 200);
  const activeBefore = await incActive(base, id);
  const timelineBefore = must(await call(base, I(id, `/${incId}/timeline`)), 200).events;
  await stop(child, 'SIGKILL');
  ({ base, child } = await start(env));
  { const { evaluatedOn: _e2, ...detailAfter } = must(await call(base, I(id, `/${incId}`)), 200); assert.deepEqual(detailAfter, detailBefore, 'incident detail survives the hard restart'); }
  assert.deepEqual(must(await call(base, I(id, `/${incId}/timeline`)), 200).events, timelineBefore);
  assert.deepEqual(await incActive(base, id), activeBefore, 'alerts survive the hard restart');
  assert.deepEqual(await governanceState(base, s), before, 'earlier records unchanged after the restart');
  must(await call(base, '/governance/monitoring/evaluations', {}), 201);
  assert.deepEqual(await incActive(base, id), activeBefore, 'a fresh evaluation after restart raises nothing new and clears nothing');
  must(await call(base, I(id, `/${incId}/actions/${actionId}`), { changes: { status: 'COMPLETED_RECORDED', declaredCompletedOn: '2026-12-07', completionRationale: 'Support operations report the template was withdrawn.' },
    expectedRevision: 1, changeReason: 'Completion declared after restart', declaredActor: 'Incident Lead', submissionKey: key() }, { method: 'PATCH' }), 200);
  assert.deepEqual(await incActive(base, id), [], 'writes continue after the restart');
  await stop(child);
});
