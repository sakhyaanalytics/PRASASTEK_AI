import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-12 — risk assessment of locally registered AI systems over HTTP against the real server
// process, including a real process stop/start against the same registry + history database files.

const children = new Set();
async function start(env) {
  const port = 40800 + Math.floor(Math.random() * 1500);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, ...env, PORT: String(port) } });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  children.add(child);
  child.on('exit', () => children.delete(child));
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) return { base, child, stderr: () => stderr }; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  throw new Error('API startup timed out');
}
async function stop(child) { if (child.exitCode !== null) return; const exited = once(child, 'exit'); child.kill(); await exited; }
test.after(async () => { for (const c of [...children]) await stop(c); });
const call = async (base, p, body, headers = {}, method) => {
  const r = await fetch(base + p, { method: method ?? (body !== undefined ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: json, text, headers: r.headers };
};
const REG = '/registry/systems';
const input = (over = {}) => ({ name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices to the right queue', owner: 'Finance Operations', systemType: 'ML', domain: 'Finance', lifecycleStage: 'DEVELOPMENT', ...over });
const assessBody = (expectedRevision, over = {}) => ({ legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic assessor declaration for testing', expectedRevision, submissionKey: randomUUID(), ...over });
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\//;
const RECORD_KEYS = ['actorVerification', 'aiSystemId', 'assessedSystem', 'authorizationGate', 'basis', 'controlGate', 'decision', 'eventId', 'factProvenance', 'facts', 'legalGate', 'policyVersion', 'recordedAt', 'sequence', 'source'];

async function registered(base, over) {
  const r = await call(base, REG, input(over));
  assert.equal(r.status, 201);
  return r.body.record;
}
const path = (id) => `${REG}/${id}/risk-assessments`;

test('registered system: Not Assessed → assessment → reassessment; persisted, newest first, survives a real API restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const rec = await registered(first.base);
  const other = await registered(first.base, { name: 'Unassessed Helper Model' });

  const empty = await call(first.base, path(rec.id));
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.records, [], 'a newly registered system has no assessment (Not Assessed)');
  assert.deepEqual(empty.body.page, { limit: 10, returned: 0, total: 0 });
  assert.deepEqual((await call(first.base, `${REG}/assessment-status`)).body.statuses, [], 'no status is derived without a stored assessment');

  const a1 = await call(first.base, path(rec.id), assessBody(1));
  assert.equal(a1.status, 201); assert.equal(a1.body.replayed, false);
  const s1 = a1.body.assessment;
  assert.deepEqual(Object.keys(s1).sort(), RECORD_KEYS);
  assert.equal(s1.aiSystemId, rec.id, 'associated with the registered system, not a fixture');
  assert.equal(s1.decision, 'REVIEW_REQUIRED', 'declared Permitted + Passed still cannot be Eligible: authorization is UNKNOWN');
  assert.equal(s1.policyVersion, 'demo-v1');
  assert.deepEqual([s1.legalGate, s1.controlGate, s1.authorizationGate], ['CLEARED_FOR_DEMO', 'PASSED', 'NOT_AUTHORIZED']);
  assert.deepEqual(s1.facts, { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', authorizationStatus: 'UNKNOWN' });
  assert.deepEqual(s1.factProvenance, { legalApplicability: 'ASSESSOR_DECLARED_UNVERIFIED', controlStatus: 'ASSESSOR_DECLARED_UNVERIFIED', authorizationStatus: 'SERVER_NO_AUTHORIZATION_RECORD' });
  assert.deepEqual(s1.assessedSystem, { name: rec.name, systemType: 'ML', owner: rec.owner, domain: rec.domain, lifecycleStage: 'DEVELOPMENT', revision: 1 });
  assert.match(s1.eventId, /^gae_[0-9a-f-]{36}$/); assert.match(s1.recordedAt, /Z$/);
  assert.equal(s1.actorVerification, 'unverified');
  assert.match(a1.body.provenance.limitations, /not verified evidence/);

  const a2 = await call(first.base, path(rec.id), assessBody(1, { legalApplicability: 'PROHIBITED', controlStatus: 'UNKNOWN', basis: 'Second synthetic declaration: prohibited use' }));
  assert.equal(a2.status, 201); assert.equal(a2.body.assessment.decision, 'BLOCKED', 'prohibited => BLOCKED (unchanged rule)');
  assert.notEqual(a2.body.assessment.eventId, s1.eventId);

  const listed = await call(first.base, path(rec.id));
  assert.deepEqual(listed.body.records, [a2.body.assessment, s1], 'both assessments kept, newest first; the first is not overwritten');
  assert.deepEqual(listed.body.page, { limit: 10, returned: 2, total: 2 });
  assert.deepEqual((await call(first.base, path(other.id))).body.records, [], 'the other registered system stays Not Assessed');

  const status = await call(first.base, `${REG}/assessment-status`);
  assert.deepEqual(status.body.statuses, [{ systemId: rec.id, count: 2, latest: a2.body.assessment }]);

  // The governance history (Pulse/Monitoring source) holds the same events under the registered id.
  const gh = await call(first.base, `/governance/assessment-history?systemId=${rec.id}`);
  assert.equal(gh.status, 200);
  assert.deepEqual(gh.body.records.map((r) => [r.eventId, r.aiSystemId, r.decision, r.policyVersion]), [[a2.body.assessment.eventId, rec.id, 'BLOCKED', 'demo-v1'], [s1.eventId, rec.id, 'REVIEW_REQUIRED', 'demo-v1']]);
  // The ledger entry is linked to the persisted event (Monitoring de-duplicates on this).
  const state = await call(first.base, '/state');
  assert.ok(state.body.audit.some((e) => e.type === 'RISK' && e.assessmentEventId === s1.eventId && e.description === `${rec.id} evaluated: REVIEW_REQUIRED`));
  // Registration metadata is untouched by assessments (no lifecycle/approval/risk change).
  const regList = await call(first.base, REG);
  assert.deepEqual(regList.body.records.find((r) => r.id === rec.id), rec);
  assert.equal((await call(first.base, `${REG}/${rec.id}/history`)).body.revision, 1, 'assessment does not change the registry revision');
  assert.equal(state.body.systems.length, 3, '/api/state (Pulse KPI input) still lists only the three fixtures');
  await stop(first.child);

  const second = await start(env);
  assert.deepEqual((await call(second.base, path(rec.id))).body, listed.body, 'assessments identical after a real API restart');
  assert.deepEqual((await call(second.base, `${REG}/assessment-status`)).body.statuses, status.body.statuses);
  const a3 = await call(second.base, path(rec.id), assessBody(1, { controlStatus: 'DEFICIENT', basis: 'Third synthetic declaration after restart' }));
  assert.equal(a3.status, 201); assert.equal(a3.body.assessment.decision, 'REVIEW_REQUIRED'); assert.equal(a3.body.assessment.controlGate, 'OPEN_FINDINGS');
  assert.ok(a3.body.assessment.sequence > a2.body.assessment.sequence);
  assert.deepEqual((await call(second.base, path(rec.id))).body.records.map((r) => r.eventId), [a3.body.assessment.eventId, a2.body.assessment.eventId, s1.eventId]);
  assert.deepEqual((await call(second.base, `${path(rec.id)}?limit=1`)).body.page, { limit: 1, returned: 1, total: 3 }, 'bounded retrieval');
  await stop(second.child);
});

test('duplicate prevention: the same submission key is stored once; a reused key with different inputs is refused', async () => {
  const { base } = await start(tempRegistryEnv());
  const rec = await registered(base);
  const body = assessBody(1);
  const [x, y] = await Promise.all([call(base, path(rec.id), body), call(base, path(rec.id), body)]);
  assert.deepEqual([x.status, y.status].sort(), [200, 201]);
  assert.equal(x.body.assessment.eventId, y.body.assessment.eventId);
  assert.deepEqual([x.body.replayed, y.body.replayed].sort(), [false, true]);
  const again = await call(base, path(rec.id), body);
  assert.equal(again.status, 200); assert.equal(again.body.replayed, true); assert.deepEqual(again.body.assessment, x.body.assessment);
  const conflict = await call(base, path(rec.id), { ...body, controlStatus: 'DEFICIENT' });
  assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'REGISTERED_ASSESSMENT_SUBMISSION_CONFLICT');
  assert.equal((await call(base, path(rec.id))).body.page.total, 1);
  assert.equal((await call(base, `/governance/assessment-history?systemId=${rec.id}`)).body.page.total, 1, 'one history event for one user action');
  assert.equal((await call(base, '/state')).body.audit.filter((e) => e.type === 'RISK' && e.description.startsWith(rec.id)).length, 1, 'one ledger entry');
});

test('validation and errors: field errors, server-decided facts refused, ids validated, stale/retired refused, sanitized; nothing recorded', async () => {
  const { base } = await start(tempRegistryEnv());
  const rec = await registered(base);
  const p = path(rec.id);
  const bad = async (body, field) => { const r = await call(base, p, body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.body.code, 'REGISTERED_ASSESSMENT_INVALID_INPUT'); assert.ok(r.body.fieldErrors[field], `${field} in ${JSON.stringify(r.body.fieldErrors)}`); assert.doesNotMatch(r.text, SAFE); };
  await bad({ ...assessBody(1), legalApplicability: undefined }, 'legalApplicability');
  await bad(assessBody(1, { legalApplicability: 'MAYBE' }), 'legalApplicability');
  await bad(assessBody(1, { controlStatus: '' }), 'controlStatus');
  await bad(assessBody(1, { controlStatus: 'passed' }), 'controlStatus');
  await bad(assessBody(1, { basis: 'short' }), 'basis');
  await bad(assessBody(1, { basis: 'x'.repeat(501) }), 'basis');
  await bad(assessBody(1, { basis: 'Contains a bell \u0007 character' }), 'basis');
  await bad(assessBody(1, { basis: 'Bidi override \u202E text here' }), 'basis');
  await bad(assessBody(1, { basis: 42 }), 'basis');
  await bad(assessBody(0), 'expectedRevision');
  await bad(assessBody(1, { submissionKey: 'not-a-uuid' }), 'submissionKey');
  await bad(assessBody(1, { authorizationStatus: 'AUTHORIZED' }), 'serverDecided');
  await bad(assessBody(1, { decision: 'ELIGIBLE_FOR_APPROVAL' }), 'serverDecided');
  await bad(assessBody(1, { riskTier: 'Low' }), 'serverDecided');
  await bad(assessBody(1, { role: 'GRC_APPROVER' }), 'serverDecided');
  await bad(assessBody(1, { systemId: 'AI-001' }), 'serverDecided');
  await bad(assessBody(1, { extra: 1 }), 'form');
  await bad([], 'form');
  assert.equal((await call(base, `${p}?x=1`, assessBody(1))).status, 400, 'query parameters refused on POST');
  assert.equal((await call(base, `${p}?limit=0`)).status, 400);
  assert.equal((await call(base, `${p}?limit=51`)).status, 400);
  assert.equal((await call(base, `${p}?limit=1&limit=2`)).status, 400);
  assert.equal((await call(base, `${p}?other=1`)).status, 400);

  const ids = [['ais-123', 400, 'REGISTERED_ASSESSMENT_INVALID_SYSTEM_ID'], ['AIS-000000000000', 404, 'REGISTERED_ASSESSMENT_NOT_FOUND'], ['AI-001', 403, 'REGISTERED_ASSESSMENT_FIXTURE_SYSTEM'], ['%3Cscript%3E', 400, 'REGISTERED_ASSESSMENT_INVALID_SYSTEM_ID']];
  for (const [id, status, code] of ids) {
    for (const r of [await call(base, path(id), assessBody(1)), await call(base, path(id))]) { assert.equal(r.status, status, id); assert.equal(r.body.code, code); assert.doesNotMatch(r.text, SAFE); }
  }
  const put = await call(base, p, assessBody(1), {}, 'PUT');
  assert.equal(put.status, 405); assert.equal(put.headers.get('allow'), 'GET, POST');
  assert.equal((await call(base, `${REG}/assessment-status`, {})).status, 405);
  assert.equal((await call(base, `${REG}/assessment-status?x=1`)).status, 400);
  const text = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(assessBody(1)) });
  assert.equal(text.status, 415, 'JSON-only writes (registry guard)');
  assert.equal((await call(base, p, '{"legalApplicability":')).status, 400, 'malformed JSON');
  assert.equal((await call(base, p, JSON.stringify({ ...assessBody(1), basis: 'x'.repeat(9000) }))).status, 400, 'oversized body refused');
  assert.equal((await call(base, `/governance/assessment-history?systemId=AIS-000000000000`)).status, 404, 'unknown registered id refused by the history API');

  // HTML is stored and returned as inert text (rendered as text by the UI), never interpreted.
  const html = await call(base, p, assessBody(1, { basis: '<img src=x onerror=alert(1)> synthetic basis' }));
  assert.equal(html.status, 201); assert.equal(html.body.assessment.basis, '<img src=x onerror=alert(1)> synthetic basis');

  // Stale revision: the system changed after the form was opened.
  const own = await call(base, `${REG}/${rec.id}/ownership`, { owner: 'Payments Risk Team', reason: 'Team reorganisation', expectedRevision: 1, submissionKey: randomUUID() });
  assert.equal(own.status, 201);
  const stale = await call(base, p, assessBody(1));
  assert.equal(stale.status, 409); assert.equal(stale.body.code, 'REGISTERED_ASSESSMENT_STALE_REVISION');
  const fresh = await call(base, p, assessBody(2));
  assert.equal(fresh.status, 201); assert.equal(fresh.body.assessment.assessedSystem.owner, 'Payments Risk Team', 'snapshot holds the owner at assessment time');

  // Retired systems are not assessable (accurate unsupported state); earlier records remain.
  const ret = await call(base, `${REG}/${rec.id}/lifecycle`, { lifecycleStage: 'RETIRED', reason: 'Decommissioned synthetic', expectedRevision: 2, submissionKey: randomUUID() });
  assert.equal(ret.status, 201);
  const retired = await call(base, p, assessBody(3));
  assert.equal(retired.status, 409); assert.equal(retired.body.code, 'REGISTERED_ASSESSMENT_NOT_SUPPORTED');
  assert.equal((await call(base, p)).body.page.total, 2, 'only the two successful assessments were recorded');
});

test('fixture regression: /api/risk/evaluate decisions unchanged; registered ids are not evaluated with fixture facts', async () => {
  const { base } = await start(tempRegistryEnv());
  const expected = { 'AI-001': 'ELIGIBLE_FOR_APPROVAL', 'AI-002': 'REVIEW_REQUIRED', 'AI-003': 'BLOCKED' };
  for (const [id, decision] of Object.entries(expected)) {
    const r = await call(base, '/risk/evaluate', { systemId: id });
    assert.equal(r.status, 200); assert.equal(r.body.decision, decision); assert.equal(r.body.policyVersion, 'demo-v1'); assert.match(r.body.assessmentEventId, /^gae_/);
    assert.deepEqual(Object.keys(r.body).sort(), ['assessmentEventId', 'authorizationGate', 'controlGate', 'decision', 'legalGate', 'policyVersion', 'systemId']);
  }
  const rec = await registered(base);
  const r = await call(base, '/risk/evaluate', { systemId: rec.id });
  assert.equal(r.status, 404, 'a registered id never resolves to synthetic fixture facts on the fixture endpoint');
  assert.equal((await call(base, `${REG}/assessment-status`)).body.statuses.length, 0, 'fixture assessments are not registered-system assessments');
});

test('storage failure: history unavailable => 503, nothing reported as recorded; registry and fixtures unaffected', async () => {
  const env = tempRegistryEnv();
  const { base } = await start({ ...env, GOVERNANCE_HISTORY_PATH: 'C:/Windows/outside-allowed-root.sqlite' });
  const rec = await registered(base);
  const r = await call(base, path(rec.id), assessBody(1));
  assert.equal(r.status, 503); assert.equal(r.body.code, 'REGISTERED_ASSESSMENT_UNAVAILABLE'); assert.doesNotMatch(r.text, SAFE);
  assert.equal(r.body.assessment, undefined);
  assert.equal((await call(base, path(rec.id))).status, 503);
  assert.equal((await call(base, `${REG}/assessment-status`)).status, 503);
  assert.equal((await call(base, '/state')).body.audit.filter((e) => e.type === 'RISK').length, 0, 'no ledger entry for an unrecorded assessment');
  assert.equal((await call(base, REG)).status, 200, 'registry still works');
});

test('storage failure mid-write: the transaction rolls back both rows and the API returns 503', async () => {
  const env = tempRegistryEnv();
  const { base, child } = await start(env);
  const rec = await registered(base);
  assert.equal((await call(base, path(rec.id), assessBody(1))).status, 201);
  // Simulate a failing write after the event row is inserted (inputs insert aborts).
  const db = new DatabaseSync(env.GOVERNANCE_HISTORY_PATH);
  db.exec("CREATE TRIGGER qw12_fail BEFORE INSERT ON registered_system_assessments BEGIN SELECT RAISE(ABORT, 'simulated'); END;");
  db.close();
  const r = await call(base, path(rec.id), assessBody(1, { basis: 'This write is made to fail' }));
  assert.equal(r.status, 503); assert.equal(r.body.code, 'REGISTERED_ASSESSMENT_WRITE_FAILED'); assert.doesNotMatch(r.text, SAFE);
  const gh = await call(base, `/governance/assessment-history?systemId=${rec.id}`);
  assert.equal(gh.body.page.total, 1, 'the event row was rolled back with the failed inputs row');
  assert.equal((await call(base, path(rec.id))).body.page.total, 1);
  assert.equal((await call(base, '/state')).body.audit.filter((e) => e.type === 'RISK').length, 1, 'no ledger entry for the failed write');
  await stop(child);
});

test('loopback-only: the new routes sit behind the registry guard (non-loopback refused before the body is read)', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../server/index.mjs', import.meta.url), 'utf8');
  assert.match(src, /REGISTERED_ASSESSMENT_ROUTE=\/\^\\\/api\\\/registry\\\/systems\\\//, 'assessment route is under /api/registry/systems/');
  assert.match(src, /ASSESSMENT_STATUS_PATH=REGISTRY_PATH\+'\/assessment-status'/);
  assert.match(src, /if\(isRegistryPath\(url\.pathname\)\)\{const denied=registryGuard\(req\)/, 'registry guard applies to every /api/registry/systems/* path');
});
