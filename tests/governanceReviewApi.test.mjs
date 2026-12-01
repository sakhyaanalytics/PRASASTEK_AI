import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-15 — governance review workflow over HTTP against the real server process: every new route
// and method, consistent errors, forged actor/approval refusal, preservation of the risk decision,
// authorization, mappings, evidence bytes, Pulse state and existing Monitoring summaries, the local-only
// boundary, and a hard process kill + restart against the same (temporary) database files.

const children = new Set();
async function start(env) {
  const port = 45500 + Math.floor(Math.random() * 1500);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, ...env, PORT: String(port) } });
  children.add(child);
  child.on('exit', () => children.delete(child));
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) return { base, child, port }; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  throw new Error('API startup timed out');
}
async function stop(child, signal) { if (child.exitCode !== null || child.signalCode !== null) return; const exited = once(child, 'exit'); child.kill(signal); await exited; }
test.after(async () => { for (const c of [...children]) await stop(c); });
const call = async (base, p, body, { method, headers = {} } = {}) => {
  const r = await fetch(base + p, { method: method ?? (body !== undefined ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: json, text, headers: r.headers };
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const REG = '/registry/systems';
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData|\.local-data/;
const input = (over = {}) => ({ name: 'Loan Pre-Screening Model', purpose: 'Pre-screens synthetic loan applications for manual review', owner: 'Credit Risk Team', systemType: 'ML', domain: 'Lending', lifecycleStage: 'DEVELOPMENT', ...over });
async function registered(base, over) { const r = await call(base, REG, input(over)); assert.equal(r.status, 201, r.text); return r.body.record; }
const rv = (id) => `${REG}/${id}/governance-reviews`;
const rvp = (id, rid, sub) => `${rv(id)}/${rid}${sub ? '/' + sub : ''}`;
const createBody = (over = {}) => ({ title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review recorded risk, controls and evidence of the model', justification: 'First review after registration and assessment', submissionKey: randomUUID(), ...over });
const assess = async (base, id, rev = 1, legal = 'PERMITTED') => { const r = await call(base, `${REG}/${id}/risk-assessments`, { legalApplicability: legal, controlStatus: 'PASSED', basis: 'Synthetic declaration for review tests', expectedRevision: rev, submissionKey: randomUUID() }); assert.equal(r.status, 201, r.text); return r.body.assessment; };
const fp = async (base, id) => (await call(base, rv(id))).body.contextFingerprint;
const patch = (base, id, rid, body) => call(base, rvp(id, rid), { submissionKey: randomUUID(), ...body }, { method: 'PATCH' });
const TXT = Buffer.from('Synthetic model validation summary v1\nNo real data.\n');

test('end-to-end review lifecycle with findings, change detection, refresh and a non-authorizing outcome — survives a hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const sys = await registered(base);

  // Not Assessed: reviews may be requested; the missing assessment is reported honestly.
  const empty = await call(base, rv(sys.id));
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.records, []); assert.equal(empty.body.currentContext.assessment, null); assert.equal(empty.body.activeReviewId, null);
  assert.deepEqual(empty.body.governanceBoundary.formalApproval, 'UNAVAILABLE'); assert.equal(empty.body.governanceBoundary.authorizationStatus, 'UNKNOWN');
  assert.match(empty.body.provenance.limitations, /not formal approval/);

  const a1 = await assess(base, sys.id);
  const mapping = (await call(base, `${REG}/${sys.id}/control-mappings`, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Underwriters act on model output', responsibleOwner: 'Credit Ops', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() })).body.mapping;
  const evd = await call(base, `${REG}/${sys.id}/evidence`, { title: 'Validation summary', category: 'MODEL_EVALUATION', fileName: 'validation.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'), controlMappingId: mapping.mappingId, assessmentEventId: a1.eventId, submissionKey: randomUUID() });
  assert.equal(evd.status, 201, evd.text);
  const evId = evd.body.record.evidenceId;
  assert.equal((await call(base, `${REG}/${sys.id}/evidence/${evId}/integrity-checks`, { submissionKey: randomUUID() })).body.integrity.result, 'MATCHED');
  const before = {
    assessments: (await call(base, `${REG}/${sys.id}/risk-assessments`)).body.records,
    assessmentStatus: (await call(base, `${REG}/assessment-status`)).body,
    mapHistory: (await call(base, `${REG}/${sys.id}/control-mappings/${mapping.mappingId}/history`)).body.events,
    evidenceStatus: (await call(base, `${REG}/evidence-status`)).body,
    system: (await call(base, `${REG}/${sys.id}/history`)).body,
    state: (await call(base, '/state')).body,
  };

  const c = await call(base, rv(sys.id), createBody());
  assert.equal(c.status, 201, c.text);
  const rid = c.body.review.reviewId;
  assert.match(rid, /^GRV-[0-9A-F]{16}$/); assert.equal(c.body.review.status, 'DRAFT'); assert.equal(c.body.event.eventType, 'CREATED');
  const list = await call(base, rv(sys.id));
  assert.equal(list.body.activeReviewId, rid); assert.equal(list.body.records[0].contextStatus, 'NOT_CAPTURED');
  const sub = await patch(base, sys.id, rid, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: list.body.contextFingerprint });
  assert.equal(sub.status, 201, sub.text);
  assert.equal(sub.body.baseline.context.assessment.eventId, a1.eventId); assert.equal(sub.body.baseline.context.assessment.authorizationStatus, 'UNKNOWN');
  assert.equal(sub.body.baseline.context.controlMappings[0].mappingId, mapping.mappingId);
  assert.deepEqual(sub.body.baseline.context.evidence[0], { evidenceId: evId, revision: 1, status: 'SUBMITTED', controlMappingId: mapping.mappingId, sha256: sha(TXT), integrityResult: 'MATCHED' });
  assert.equal((await patch(base, sys.id, rid, { action: 'START_REVIEW', expectedRevision: 2 })).body.review.status, 'IN_REVIEW');
  const f = await call(base, rvp(sys.id, rid, 'findings'), { category: 'SECURITY_CONCERN', priority: 'MEDIUM', description: 'Access to model features is not documented', followUpAction: 'Document feature access controls', responsibleParty: 'Credit Ops', expectedRevision: 3, submissionKey: randomUUID() });
  assert.equal(f.status, 201, f.text); assert.equal(f.body.finding.status, 'OPEN');
  assert.equal((await patch(base, sys.id, rid, { action: 'REQUEST_CHANGES', reason: 'Please document feature access controls', expectedRevision: 4 })).body.review.status, 'CHANGES_REQUESTED');
  assert.equal((await patch(base, sys.id, rid, { action: 'RESUME_REVIEW', reason: 'Documentation provided by the owner', expectedRevision: 5 })).body.review.status, 'IN_REVIEW');

  // Change one underlying record: evidence withdrawn → context changed → completion refused until refresh.
  assert.equal((await call(base, `${REG}/${sys.id}/evidence/${evId}`, { status: 'WITHDRAWN', reason: 'Superseded by new validation', expectedRevision: 1, submissionKey: randomUUID() }, { method: 'PATCH' })).status, 201);
  const changed = await call(base, rvp(sys.id, rid));
  assert.equal(changed.body.contextStatus, 'CHANGED');
  assert.deepEqual(changed.body.contextChanges, [{ kind: 'EVIDENCE_STATUS_CHANGED', subjectId: evId, previous: 'SUBMITTED', current: 'WITHDRAWN' }]);
  const blocked = await patch(base, sys.id, rid, { action: 'COMPLETE_REVIEW', outcome: 'CHANGES_REQUIRED', reason: 'Attempting completion on stale context', expectedRevision: 6, expectedContextFingerprint: changed.body.contextFingerprint });
  assert.equal(blocked.status, 409); assert.equal(blocked.body.code, 'GOVERNANCE_REVIEW_CONTEXT_REFRESH_REQUIRED');
  const forged = await patch(base, sys.id, rid, { action: 'COMPLETE_REVIEW', outcome: 'APPROVED', reason: 'Approve deployment of the model', expectedRevision: 6, expectedContextFingerprint: changed.body.contextFingerprint });
  assert.equal(forged.status, 400); assert.equal(forged.body.code, 'GOVERNANCE_REVIEW_FORMAL_APPROVAL_UNAVAILABLE');
  const ref = await patch(base, sys.id, rid, { action: 'REFRESH_CONTEXT', reason: 'Reviewed the withdrawal of the validation summary', expectedRevision: 6, expectedContextFingerprint: changed.body.contextFingerprint });
  assert.equal(ref.status, 201, ref.text); assert.equal(ref.body.baseline.captureReason, 'REFRESH');
  const done = await patch(base, sys.id, rid, { action: 'COMPLETE_REVIEW', outcome: 'REVIEW_COMPLETED_NO_AUTHORIZATION', reason: 'Findings documented; remediation is declared only', expectedRevision: 7, expectedContextFingerprint: changed.body.contextFingerprint });
  assert.equal(done.status, 201, done.text);
  assert.equal(done.body.review.status, 'REVIEW_COMPLETED'); assert.equal(done.body.review.outcome, 'REVIEW_COMPLETED_NO_AUTHORIZATION');
  assert.doesNotMatch(done.text, /"(approved|authorized|verified)"\s*:\s*true/i);
  assert.equal(done.body.governanceBoundary.authorizationEffect, 'NONE');

  // Risk decision, authorization, mappings, evidence bytes, Pulse state and existing summaries unchanged.
  const after = (await call(base, `${REG}/${sys.id}/risk-assessments`)).body.records;
  assert.deepEqual(after, before.assessments);
  assert.equal(after[0].facts.authorizationStatus, 'UNKNOWN'); assert.notEqual(after[0].decision, 'ELIGIBLE_FOR_APPROVAL');
  assert.deepEqual((await call(base, `${REG}/assessment-status`)).body, before.assessmentStatus);
  assert.deepEqual((await call(base, `${REG}/${sys.id}/control-mappings/${mapping.mappingId}/history`)).body.events, before.mapHistory);
  assert.deepEqual((await call(base, `${REG}/${sys.id}/history`)).body.records, before.system.records);
  const st = (await call(base, '/state')).body;
  assert.deepEqual(st.systems, before.state.systems); assert.deepEqual(st.evidence, before.state.evidence); assert.equal(st.approvalStatus, before.state.approvalStatus);
  const evStatus = (await call(base, `${REG}/evidence-status`)).body.statuses[0];
  assert.equal(evStatus.withdrawn, 1, 'only the evidence change made by the test');
  const dl = await fetch(base + `${REG}/${sys.id}/evidence/${evId}/download`);
  assert.equal(dl.status, 200); assert.equal(sha(Buffer.from(await dl.arrayBuffer())), sha(TXT));

  // History and Monitoring summary.
  const hist = await call(base, rvp(sys.id, rid, 'history') + '?limit=50');
  assert.deepEqual(hist.body.events.map((e) => e.eventType), ['REVIEW_COMPLETED', 'CONTEXT_REFRESHED', 'REVIEW_RESUMED', 'CHANGES_REQUESTED', 'FINDING_RECORDED', 'REVIEW_STARTED', 'SUBMITTED', 'CREATED']);
  assert.equal(hist.body.page.total, 8); assert.equal(hist.body.baselineCount, 2);
  assert.equal(hist.body.originalBaseline.context.evidence[0].status, 'SUBMITTED', 'original baseline retained');
  const summary = await call(base, `${REG}/governance-review-status`);
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body.statuses, [{ systemId: sys.id, total: 1, draft: 0, submitted: 0, inReview: 0, changesRequested: 0, completed: 1, closedWithoutEndorsement: 0, contextChanged: 0, contextUnknown: 0, openFindings: 0, activeReviewId: null }]);

  // Hard kill (no graceful shutdown) → connection refused → restart on the same files → identical records.
  const snapshot = (await call(base, rvp(sys.id, rid))).body;
  await stop(first.child, 'SIGKILL');
  await assert.rejects(fetch(base + '/health'));
  const second = await start(env);
  const restored = (await call(second.base, rvp(sys.id, rid))).body;
  for (const k of ['review', 'originalBaseline', 'currentBaseline', 'findings', 'events', 'contextStatus']) assert.deepEqual(restored[k], snapshot[k], k);
  assert.deepEqual((await call(second.base, `${REG}/${sys.id}/risk-assessments`)).body.records, before.assessments);
  const dl2 = await fetch(second.base + `${REG}/${sys.id}/evidence/${evId}/download`);
  assert.equal(sha(Buffer.from(await dl2.arrayBuffer())), sha(TXT));
  // A new review can be created once the previous one is final.
  assert.equal((await call(second.base, rv(sys.id), createBody({ title: 'Periodic review', reviewType: 'PERIODIC_REVIEW' }))).status, 201);
});

test('BLOCKED decision preserved; close without endorsement; API errors, methods, forged fields and safe messages', async () => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const a = await assess(base, sys.id, 1, 'PROHIBITED');
  assert.equal(a.decision, 'BLOCKED');
  const rid = (await call(base, rv(sys.id), createBody({ reviewType: 'RISK_REASSESSMENT_REVIEW' }))).body.review.reviewId;
  const f1 = await fp(base, sys.id);
  await patch(base, sys.id, rid, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: f1 });
  await patch(base, sys.id, rid, { action: 'START_REVIEW', expectedRevision: 2 });
  const closed = await patch(base, sys.id, rid, { action: 'CLOSE_WITHOUT_ENDORSEMENT', outcome: 'NOT_ENDORSED', reason: 'Prohibited use declared; decision remains Blocked', expectedRevision: 3, expectedContextFingerprint: f1 });
  assert.equal(closed.status, 201, closed.text); assert.equal(closed.body.review.status, 'CLOSED_WITHOUT_ENDORSEMENT');
  assert.equal((await call(base, `${REG}/${sys.id}/risk-assessments`)).body.records[0].decision, 'BLOCKED');
  assert.equal((await call(base, rvp(sys.id, rid))).body.currentBaseline.context.assessment.decision, 'BLOCKED');

  // Errors: unknown system, fixture, invalid ids, illegal transitions, stale, forged actor/approval.
  const rid2 = (await call(base, rv(sys.id), createBody())).body.review.reviewId;
  const cases = [
    [await call(base, rv('AIS-000000000000'), createBody()), 404, 'GOVERNANCE_REVIEW_SYSTEM_NOT_FOUND'],
    [await call(base, rv('AI-001'), createBody()), 403, 'GOVERNANCE_REVIEW_FIXTURE_READ_ONLY'],
    [await call(base, rv('AI-001')), 403, 'GOVERNANCE_REVIEW_FIXTURE_READ_ONLY'],
    [await call(base, rv('nope')), 400, 'GOVERNANCE_REVIEW_INVALID_SYSTEM_ID'],
    [await call(base, rvp(sys.id, 'GRV-1')), 400, 'GOVERNANCE_REVIEW_INVALID_REVIEW_ID'],
    [await call(base, rvp(sys.id, 'GRV-0000000000000000')), 404, 'GOVERNANCE_REVIEW_NOT_FOUND'],
    [await call(base, rv(sys.id), createBody({ reviewType: 'APPROVAL' })), 400, 'GOVERNANCE_REVIEW_INVALID_INPUT'],
    [await call(base, rv(sys.id), createBody({ purpose: 'short' })), 400, 'GOVERNANCE_REVIEW_INVALID_INPUT'],
    [await call(base, rv(sys.id), createBody({ reviewedBy: 'Chief Risk Officer' })), 400, 'GOVERNANCE_REVIEW_INVALID_INPUT'],
    [await call(base, rv(sys.id), createBody({ approved: true })), 400, 'GOVERNANCE_REVIEW_FORMAL_APPROVAL_UNAVAILABLE'],
    [await call(base, rv(sys.id), createBody({ reviewId: 'GRV-0000000000000001' })), 400, 'GOVERNANCE_REVIEW_INVALID_INPUT'],
    [await patch(base, sys.id, rid2, { action: 'START_REVIEW', expectedRevision: 1 }), 409, 'GOVERNANCE_REVIEW_INVALID_TRANSITION'],
    [await patch(base, sys.id, rid2, { action: 'APPROVE', expectedRevision: 1 }), 400, 'GOVERNANCE_REVIEW_FORMAL_APPROVAL_UNAVAILABLE'],
    [await patch(base, sys.id, rid2, { action: 'SUBMIT', expectedRevision: 9, expectedContextFingerprint: await fp(base, sys.id) }), 409, 'GOVERNANCE_REVIEW_STALE_REVISION'],
    [await patch(base, sys.id, rid, { action: 'REQUEST_CHANGES', reason: 'Reopening a closed review', expectedRevision: 4 }), 409, 'GOVERNANCE_REVIEW_INVALID_TRANSITION'],
    [await call(base, rv(sys.id), createBody({ title: 'Second open review' })), 409, 'GOVERNANCE_REVIEW_ACTIVE_REVIEW_EXISTS'],
    [await call(base, rvp(sys.id, rid2, 'findings'), { category: 'OTHER', priority: 'LOW', description: 'Finding on a draft review', followUpAction: 'Follow up later', expectedRevision: 1, submissionKey: randomUUID() }), 409, 'GOVERNANCE_REVIEW_FINDING_NOT_ALLOWED'],
    [await call(base, rvp(sys.id, rid2, 'findings/GRF-0000000000000000'), { status: 'WITHDRAWN', reason: 'Not present', expectedRevision: 1, submissionKey: randomUUID() }, { method: 'PATCH' }), 404, 'GOVERNANCE_REVIEW_FINDING_NOT_FOUND'],
  ];
  for (const [r, status, code] of cases) {
    assert.equal(r.status, status, `${code}: ${r.text}`); assert.equal(r.body.code, code, r.text);
    assert.equal(typeof r.body.error, 'string'); assert.doesNotMatch(r.text, SAFE);
  }
  assert.equal(cases[15][0].body.reviewId, rid2, 'active review id is returned');
  // Methods and query strings.
  const m1 = await call(base, rv(sys.id), undefined, { method: 'DELETE' });
  assert.equal(m1.status, 405); assert.equal(m1.headers.get('allow'), 'GET, POST');
  assert.equal((await call(base, rvp(sys.id, rid2), createBody())).status, 405);
  assert.equal((await call(base, rvp(sys.id, rid2, 'history'), { x: 1 })).status, 405);
  assert.equal((await call(base, rvp(sys.id, rid2, 'findings'))).status, 405);
  assert.equal((await call(base, `${REG}/governance-review-status`, {})).status, 405);
  for (const p of [rv(sys.id) + '?x=1', rvp(sys.id, rid2) + '?limit=999', `${REG}/governance-review-status?x=1`]) assert.equal((await call(base, p)).status, 400, p);
  assert.equal((await call(base, rvp(sys.id, rid2, 'history/extra'))).status, 404);
  // Bounded body: oversize request refused, nothing stored.
  const big = await call(base, rv(sys.id), createBody({ purpose: 'x'.repeat(20000) }));
  assert.equal(big.status, 400);
  // Non-JSON is refused before the body is read.
  const plain = await fetch(base + rv(sys.id), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal(plain.status, 415);
});

test('local-only boundary and origin checks on every review route', async (t) => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const rid = (await call(base, rv(sys.id), createBody())).body.review.reviewId;
  assert.equal((await call(base, rv(sys.id), undefined, { headers: { Origin: 'http://localhost:5173' } })).status, 200);
  const evil = await call(base, rv(sys.id), createBody(), { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.status, 403);
  assert.equal((await call(base, rv(sys.id))).body.total, 1, 'nothing created by the refused origin');
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan) { t.diagnostic('no non-loopback IPv4 interface on this host; loopback restriction covered by the registry guard'); return; }
  const remote = base.replace('127.0.0.1', lan.address);
  for (const [p, body, method] of [[rv(sys.id)], [rv(sys.id), createBody()], [rvp(sys.id, rid)], [rvp(sys.id, rid, 'history')], [rvp(sys.id, rid), { action: 'START_REVIEW', expectedRevision: 1, submissionKey: randomUUID() }, 'PATCH'],
    [rvp(sys.id, rid, 'findings'), { category: 'OTHER' }], [`${REG}/governance-review-status`]]) {
    const r = await call(remote, p, body, { method });
    assert.equal(r.status, 403, `${method ?? (body ? 'POST' : 'GET')} ${p}`); assert.equal(r.body.code, 'REGISTRATION_LOCAL_ONLY');
  }
});

test('retired system: reviews readable, creation and actions refused; Monitoring counts systems without reviews', async () => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base, { lifecycleStage: 'PRODUCTION' });
  const other = await registered(base, { name: 'Unreviewed Chat Assistant', systemType: 'GENERATIVE_AI_LLM' });
  const rid = (await call(base, rv(sys.id), createBody())).body.review.reviewId;
  const sum0 = (await call(base, `${REG}/governance-review-status`)).body;
  assert.equal(sum0.systemsWithoutReviews, 1); assert.equal(sum0.registeredSystems, 2);
  const lc = await call(base, `${REG}/${sys.id}/lifecycle`, { lifecycleStage: 'RETIRED', reason: 'Retirement for review tests', expectedRevision: 1, submissionKey: randomUUID() });
  assert.equal(lc.status, 201, lc.text);
  assert.equal((await call(base, rvp(sys.id, rid))).status, 200);
  const sub = await patch(base, sys.id, rid, { action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: await fp(base, sys.id) });
  assert.equal(sub.status, 409); assert.equal(sub.body.code, 'GOVERNANCE_REVIEW_NOT_SUPPORTED');
  const created = await call(base, rv(other.id), createBody());
  assert.equal(created.status, 201);
  const sum1 = (await call(base, `${REG}/governance-review-status`)).body;
  assert.equal(sum1.systemsWithoutReviews, 0, 'retired systems are not counted as lacking reviews');
  assert.equal(sum1.statuses.length, 2);
});
