import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-13 — governance control catalog and risk-to-control mappings over HTTP against the real
// server process, including a hard process kill and restart against the same database files.

const children = new Set();
async function start(env) {
  const port = 42400 + Math.floor(Math.random() * 1500);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, ...env, PORT: String(port) } });
  children.add(child);
  child.on('exit', () => children.delete(child));
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) return { base, child }; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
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
const patch = (base, p, body, headers) => call(base, p, body, { method: 'PATCH', headers });
const REG = '/registry/systems';
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\//;
const input = (over = {}) => ({ name: 'Claims Summariser LLM', purpose: 'Summarises synthetic insurance claims for adjusters', owner: 'Claims Operations', systemType: 'GENERATIVE_AI_LLM', domain: 'Insurance', lifecycleStage: 'PLANNING', ...over });
async function registered(base, over) { const r = await call(base, REG, input(over)); assert.equal(r.status, 201, r.text); return r.body.record; }
const maps = (id) => `${REG}/${id}/control-mappings`;
const mapPath = (id, m) => `${maps(id)}/${m}`;
const hist = (id, m) => `${maps(id)}/${m}/history`;
const createBody = (over = {}) => ({ controlId: 'GC-HUM-01', applicability: 'UNDETERMINED', rationale: null, responsibleOwner: null, implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: randomUUID(), ...over });
const updateBody = (expectedRevision, expectedAssessmentEventId, over = {}) => ({ applicability: 'APPLICABLE', rationale: 'Adjusters act on the summaries, so human review is required', responsibleOwner: 'Claims Quality Team', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId, expectedRevision, reason: 'Initial applicability review', submissionKey: randomUUID(), ...over });
const assess = async (base, id, over = {}) => { const r = await call(base, `${REG}/${id}/risk-assessments`, { legalApplicability: 'PROHIBITED', controlStatus: 'UNKNOWN', basis: 'Synthetic declaration for control mapping tests', expectedRevision: 1, submissionKey: randomUUID(), ...over }); assert.equal(r.status, 201, r.text); return r.body.assessment; };
const MAPPING_KEYS = ['actorVerification', 'applicability', 'assessmentContext', 'catalogVersion', 'contextStatus', 'controlId', 'createdAt', 'implementationProvenance', 'implementationStatus', 'mappingId', 'rationale', 'recordedBy', 'responsibleOwner', 'revision', 'systemId', 'updatedAt'];
const STABLE_IDS = ['GC-GOV-01', 'GC-GOV-02', 'GC-RSK-01', 'GC-RSK-02', 'GC-DAT-01', 'GC-DAT-02', 'GC-SEC-01', 'GC-SEC-02', 'GC-HUM-01', 'GC-HUM-02', 'GC-EVL-01', 'GC-EVL-02', 'GC-TPA-01', 'GC-TPA-02'];

test('catalog: server-owned, stable identifiers, seven categories, illustrative provenance; read-only', async () => {
  const { base } = await start(tempRegistryEnv());
  const r = await call(base, '/governance/controls');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.controls.map((c) => c.controlId), STABLE_IDS, 'identifiers and order are stable');
  assert.equal(r.body.total, 14);
  assert.equal(r.body.catalogVersion, 'prasastek-demo-controls-2026.1');
  assert.deepEqual(r.body.categories.map((c) => c.id), ['GOVERNANCE_ACCOUNTABILITY', 'RISK_ASSESSMENT', 'DATA_GOVERNANCE_PRIVACY', 'AI_SECURITY', 'HUMAN_OVERSIGHT', 'EVALUATION_MONITORING', 'THIRD_PARTY_AI']);
  for (const c of r.body.controls) {
    assert.deepEqual(Object.keys(c).sort(), ['basis', 'catalogVersion', 'category', 'controlId', 'description', 'externalReferences', 'objective', 'title']);
    assert.equal(c.basis, 'ILLUSTRATIVE_INTERNAL_DEMO'); assert.deepEqual(c.externalReferences, []);
    assert.ok(r.body.categories.some((k) => k.id === c.category));
    assert.doesNotMatch(`${c.title} ${c.objective} ${c.description}`, /\bISO\b|\bNIST\b|EU AI Act|\bArticle\b|complian|certif/i, 'no external citation or compliance claim');
  }
  assert.match(r.body.provenance.limitations, /not certified requirements of ISO\/IEC 42001, the NIST AI RMF, the EU AI Act/);
  assert.deepEqual((await call(base, '/governance/controls')).body, r.body, 'deterministic across reads');
  assert.equal((await call(base, '/governance/controls?x=1')).status, 400);
  const post = await call(base, '/governance/controls', { controlId: 'GC-NEW-01' });
  assert.equal(post.status, 405); assert.equal(post.headers.get('allow'), 'GET');
});

test('mapping workflow: Not Assessed → mapping → assessment → review against the latest assessment; risk, registry and authorization untouched; survives a hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const sys = await registered(base);

  const empty = await call(base, maps(sys.id));
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.records, []);
  assert.deepEqual(empty.body.latestAssessment, { available: true, assessment: null }, 'Not Assessed: no assessment is invented');
  assert.equal(empty.body.system.id, sys.id);

  // 1) Mapping while Not Assessed: no assessment context.
  const c1 = await call(base, maps(sys.id), createBody());
  assert.equal(c1.status, 201, c1.text); assert.equal(c1.body.replayed, false);
  const m1 = c1.body.mapping;
  assert.deepEqual(Object.keys(m1).sort(), MAPPING_KEYS);
  assert.match(m1.mappingId, /^CMP-[0-9A-F]{16}$/); assert.equal(m1.systemId, sys.id);
  assert.equal(m1.assessmentContext, null); assert.equal(m1.contextStatus, 'NOT_ASSESSED');
  assert.equal(m1.revision, 1); assert.equal(m1.recordedBy, null); assert.equal(m1.actorVerification, 'unverified');
  assert.equal(m1.implementationProvenance, 'ASSESSOR_DECLARED_UNVERIFIED');
  assert.equal(m1.catalogVersion, 'prasastek-demo-controls-2026.1');
  assert.match(c1.body.event.eventId, /^CME-[0-9A-F]{16}$/); assert.equal(c1.body.event.eventType, 'CREATED');
  assert.match(c1.body.provenance.limitations, /not verified evidence/);

  // 2) Assessment recorded afterwards (BLOCKED). The earlier mapping keeps a null context and now needs review.
  const a1 = await assess(base, sys.id);
  assert.equal(a1.decision, 'BLOCKED');
  const afterAssess = await call(base, maps(sys.id));
  assert.deepEqual(afterAssess.body.latestAssessment.assessment, { eventId: a1.eventId, policyVersion: a1.policyVersion, decision: 'BLOCKED', recordedAt: a1.recordedAt });
  assert.equal(afterAssess.body.records[0].assessmentContext, null, 'mapping context is not rewritten');
  assert.equal(afterAssess.body.records[0].contextStatus, 'ASSESSED_AFTER_MAPPING');

  // 3) Second mapping in the context of the stored assessment: context copied from the stored record.
  const c2 = await call(base, maps(sys.id), createBody({ controlId: 'GC-DAT-02', applicability: 'NOT_APPLICABLE', rationale: 'The summariser receives only synthetic, de-identified claim text', expectedAssessmentEventId: a1.eventId }));
  assert.equal(c2.status, 201, c2.text);
  assert.deepEqual(c2.body.mapping.assessmentContext, { eventId: a1.eventId, policyVersion: 'demo-v1', decision: 'BLOCKED', recordedAt: a1.recordedAt });
  assert.equal(c2.body.mapping.contextStatus, 'CURRENT');
  // A client still showing "Not Assessed" cannot save against a context it did not review.
  const staleCtx = await call(base, maps(sys.id), createBody({ controlId: 'GC-SEC-01' }));
  assert.equal(staleCtx.status, 409); assert.equal(staleCtx.body.code, 'CONTROL_MAPPING_ASSESSMENT_CONTEXT_CHANGED');
  // Duplicate active mapping refused, naming the existing mapping.
  const dup = await call(base, maps(sys.id), createBody({ expectedAssessmentEventId: a1.eventId }));
  assert.equal(dup.status, 409); assert.equal(dup.body.code, 'CONTROL_MAPPING_DUPLICATE'); assert.equal(dup.body.mappingId, m1.mappingId);

  // 4) Update (explicit review) of the first mapping against the latest assessment.
  const body = updateBody(1, a1.eventId);
  const u1 = await patch(base, mapPath(sys.id, m1.mappingId), body);
  assert.equal(u1.status, 201, u1.text);
  assert.equal(u1.body.mapping.revision, 2); assert.equal(u1.body.mapping.applicability, 'APPLICABLE'); assert.equal(u1.body.mapping.implementationStatus, 'IN_PROGRESS');
  assert.equal(u1.body.mapping.responsibleOwner, 'Claims Quality Team');
  assert.equal(u1.body.mapping.contextStatus, 'CURRENT'); assert.equal(u1.body.mapping.assessmentContext.eventId, a1.eventId);
  assert.equal(u1.body.mapping.createdAt, m1.createdAt);
  assert.deepEqual(u1.body.event.changes.map((c) => c.field), ['applicability', 'rationale', 'responsibleOwner', 'implementationStatus', 'assessmentEventId']);
  assert.deepEqual(u1.body.event.changes[0], { field: 'applicability', previousValue: 'UNDETERMINED', newValue: 'APPLICABLE' });
  assert.deepEqual(u1.body.event.changes[4], { field: 'assessmentEventId', previousValue: null, newValue: a1.eventId });
  assert.equal(u1.body.event.reason, 'Initial applicability review'); assert.equal(u1.body.event.resultingRevision, 2);
  // Repeated submission (same key, same details) => same event, no duplicate history.
  const replay = await patch(base, mapPath(sys.id, m1.mappingId), body);
  assert.equal(replay.status, 200); assert.equal(replay.body.replayed, true); assert.equal(replay.body.event.eventId, u1.body.event.eventId);
  const conflict = await patch(base, mapPath(sys.id, m1.mappingId), { ...body, reason: 'Different details, same key' });
  assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'CONTROL_MAPPING_SUBMISSION_CONFLICT');
  // Stale revision refused safely.
  const stale = await patch(base, mapPath(sys.id, m1.mappingId), updateBody(1, a1.eventId, { implementationStatus: 'PLANNED' }));
  assert.equal(stale.status, 409); assert.equal(stale.body.code, 'CONTROL_MAPPING_STALE_REVISION');
  // Nothing different => no change, no event.
  const same = await patch(base, mapPath(sys.id, m1.mappingId), updateBody(2, a1.eventId));
  assert.equal(same.status, 400); assert.equal(same.body.code, 'CONTROL_MAPPING_NO_CHANGE');
  const u2 = await patch(base, mapPath(sys.id, m1.mappingId), { implementationStatus: 'IMPLEMENTED_DECLARED', expectedAssessmentEventId: a1.eventId, expectedRevision: 2, reason: 'Review step documented', submissionKey: randomUUID() });
  assert.equal(u2.status, 201, u2.text);
  assert.deepEqual(u2.body.event.changes, [{ field: 'implementationStatus', previousValue: 'IN_PROGRESS', newValue: 'IMPLEMENTED_DECLARED' }], 'partial update records only the changed field');
  assert.equal(u2.body.mapping.rationale, body.rationale, 'omitted fields keep their stored values');

  const h = await call(base, hist(sys.id, m1.mappingId));
  assert.equal(h.status, 200);
  assert.deepEqual(h.body.events.map((e) => e.resultingRevision), [3, 2, 1], 'newest first; replay added nothing');
  assert.deepEqual(h.body.page, { limit: 20, returned: 3, total: 3 });
  assert.equal(h.body.events[2].eventType, 'CREATED'); assert.equal(h.body.events[2].assessmentContext, null);
  assert.equal(h.body.events[1].assessmentContext.eventId, a1.eventId);
  assert.equal(h.body.mapping.revision, 3);
  assert.deepEqual((await call(base, mapPath(sys.id, m1.mappingId))).body, h.body, 'GET mapping returns the same document');
  assert.deepEqual((await call(base, `${hist(sys.id, m1.mappingId)}?limit=1`)).body.events.map((e) => e.resultingRevision), [3]);
  assert.equal((await call(base, `${hist(sys.id, m1.mappingId)}?limit=51`)).status, 400);

  // 5) Mapping never changes the risk decision, the assessment history, the registry record or authorization.
  const ra = await call(base, `${REG}/${sys.id}/risk-assessments`);
  assert.deepEqual(ra.body.records, [a1], 'BLOCKED stays BLOCKED; no assessment created or rewritten');
  const reg = await call(base, `${REG}/${sys.id}/history`);
  assert.equal(reg.body.revision, 1); assert.deepEqual(reg.body.records, [], 'no ownership/lifecycle change recorded');
  assert.deepEqual(reg.body.record, sys, 'owner, lifecycle and every registry field unchanged');
  assert.equal((await call(base, '/governance/assessment-history?systemId=' + sys.id)).body.page.total, 1);

  // 6) Reassessment: earlier mappings keep their original context and are reported as needing review.
  const a2 = await assess(base, sys.id, { legalApplicability: 'UNKNOWN', basis: 'Second synthetic declaration after scope change' });
  assert.equal(a2.decision, 'REVIEW_REQUIRED');
  const relisted = await call(base, maps(sys.id));
  const byControl = Object.fromEntries(relisted.body.records.map((m) => [m.controlId, m]));
  assert.equal(byControl['GC-HUM-01'].assessmentContext.eventId, a1.eventId, 'not silently re-validated');
  assert.equal(byControl['GC-HUM-01'].contextStatus, 'OLDER_ASSESSMENT');
  assert.equal(byControl['GC-HUM-01'].implementationStatus, 'IMPLEMENTED_DECLARED');
  assert.equal(byControl['GC-DAT-02'].contextStatus, 'OLDER_ASSESSMENT');
  assert.equal((await call(base, hist(sys.id, m1.mappingId))).body.page.total, 3, 'reassessment writes no mapping history');
  const status = await call(base, `${REG}/control-mapping-status`);
  assert.equal(status.status, 200);
  assert.deepEqual(status.body.statuses, [{ systemId: sys.id, mapped: 2, applicability: { UNDETERMINED: 0, APPLICABLE: 1, NOT_APPLICABLE: 1 }, implementation: { NOT_EVALUATED: 0, PLANNED: 0, IN_PROGRESS: 0, IMPLEMENTED_DECLARED: 1 }, applicableNotEvaluated: 0, reviewRequired: 2 }]);
  assert.equal(status.body.assessmentContextAvailable, true);
  // Review the NA mapping against the new assessment without changing its declarations.
  const rev = await patch(base, mapPath(sys.id, c2.body.mapping.mappingId), { expectedAssessmentEventId: a2.eventId, expectedRevision: 1, reason: 'Reviewed after reassessment; still not applicable', submissionKey: randomUUID() });
  assert.equal(rev.status, 201, rev.text);
  assert.deepEqual(rev.body.event.changes, [{ field: 'assessmentEventId', previousValue: a1.eventId, newValue: a2.eventId }]);
  assert.equal(rev.body.mapping.contextStatus, 'CURRENT');

  // 7) Hard kill + restart against the same files: records identical.
  const before = { list: (await call(base, maps(sys.id))).body, h1: (await call(base, hist(sys.id, m1.mappingId))).body, status: (await call(base, `${REG}/control-mapping-status`)).body };
  await stop(first.child, 'SIGKILL');
  const second = await start(env);
  assert.deepEqual((await call(second.base, maps(sys.id))).body, before.list);
  assert.deepEqual((await call(second.base, hist(sys.id, m1.mappingId))).body, before.h1);
  assert.deepEqual((await call(second.base, `${REG}/control-mapping-status`)).body, before.status);
  // Still writable with optimistic concurrency after restart.
  const after = await patch(second.base, mapPath(sys.id, m1.mappingId), updateBody(3, a2.eventId, { implementationStatus: 'PLANNED', reason: 'Re-reviewed after restart' }));
  assert.equal(after.status, 201, after.text); assert.equal(after.body.mapping.revision, 4);
  await stop(second.child);
});

test('validation: rules, enums, forged server-owned fields, unknown controls/systems, fixtures, methods and media type — nothing persisted', async () => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const other = await registered(base, { name: 'Other Registered System' });
  const bad = async (b, field, code = 'CONTROL_MAPPING_INVALID_INPUT') => {
    const r = await call(base, maps(sys.id), b);
    assert.equal(r.status, 400, `${field}: ${r.text}`); assert.equal(r.body.code, code);
    if (field) assert.ok(r.body.fieldErrors[field], `${field} error expected: ${r.text}`);
    assert.doesNotMatch(r.text, SAFE);
  };
  await bad(createBody({ applicability: 'MAYBE' }), 'applicability');
  await bad(createBody({ applicability: 'NOT_APPLICABLE' }), 'rationale');
  await bad(createBody({ applicability: 'NOT_APPLICABLE', rationale: 'n/a' }), 'rationale');
  await bad(createBody({ applicability: 'NOT_APPLICABLE', rationale: '     ' }), 'rationale');
  await bad(createBody({ applicability: 'APPLICABLE', rationale: 'Applies to all outputs' }), 'responsibleOwner');
  await bad(createBody({ applicability: 'APPLICABLE', responsibleOwner: 'Team A' }), 'rationale');
  await bad(createBody({ implementationStatus: 'DONE' }), 'implementationStatus');
  await bad(createBody({ implementationStatus: 'IMPLEMENTED_DECLARED' }), 'implementationStatus');
  await bad(createBody({ applicability: 'NOT_APPLICABLE', rationale: 'No personal data is processed at all', implementationStatus: 'PLANNED' }), 'implementationStatus');
  await bad(createBody({ controlId: 'GC-ZZZ-99' }), 'controlId', 'CONTROL_MAPPING_UNKNOWN_CONTROL');
  await bad(createBody({ controlId: 'AI-DOC-01' }), 'controlId');
  await bad(createBody({ controlId: undefined }), 'controlId');
  await bad(createBody({ expectedAssessmentEventId: 'gae_fake' }), 'expectedAssessmentEventId');
  const { expectedAssessmentEventId: _omit, ...noCtx } = createBody();
  await bad(noCtx, 'expectedAssessmentEventId');
  await bad(createBody({ submissionKey: 'abc' }), 'submissionKey');
  await bad(createBody({ rationale: 'x'.repeat(1001) }), 'rationale');
  await bad(createBody({ rationale: 'bad\u0000char text' }), 'rationale');
  for (const forged of [{ mappingId: 'CMP-0000000000000000' }, { systemId: other.id }, { assessmentEventId: 'gae_00000000-0000-4000-8000-000000000000' }, { decision: 'ELIGIBLE_FOR_APPROVAL' },
    { recordedBy: 'alice' }, { actorVerification: 'verified' }, { authorizationStatus: 'APPROVED' }, { createdAt: '2020-01-01T00:00:00.000Z' }, { revision: 9 }, { catalogVersion: 'x' }, { verified: true }]) {
    await bad(createBody(forged), 'serverDecided');
  }
  await bad({ ...createBody(), surprise: 1 }, 'form');
  await bad('[1]', 'form');
  assert.equal((await call(base, maps(sys.id), '{broken')).status, 400);
  assert.equal((await call(base, maps(sys.id))).body.records.length, 0, 'nothing was persisted');

  // Identifiers and access.
  const unknown = await call(base, maps('AIS-000000000000'), createBody());
  assert.equal(unknown.status, 404); assert.equal(unknown.body.code, 'CONTROL_MAPPING_SYSTEM_NOT_FOUND');
  assert.equal((await call(base, maps('AIS-000000000000'))).status, 404);
  assert.equal((await call(base, maps('not-an-id'))).body.code, 'CONTROL_MAPPING_INVALID_SYSTEM_ID');
  for (const fx of ['AI-001', 'AI-003']) {
    const w = await call(base, maps(fx), createBody());
    assert.equal(w.status, 403); assert.equal(w.body.code, 'CONTROL_MAPPING_FIXTURE_READ_ONLY');
    assert.equal((await call(base, maps(fx))).status, 403);
    assert.equal((await patch(base, mapPath(fx, 'CMP-0000000000000000'), updateBody(1, null))).status, 403);
  }
  const created = (await call(base, maps(sys.id), createBody())).body.mapping;
  assert.equal((await patch(base, mapPath(sys.id, 'nope'), updateBody(1, null))).body.code, 'CONTROL_MAPPING_INVALID_MAPPING_ID');
  assert.equal((await patch(base, mapPath(sys.id, 'CMP-0000000000000000'), updateBody(1, null))).body.code, 'CONTROL_MAPPING_NOT_FOUND');
  const cross = await patch(base, mapPath(other.id, created.mappingId), updateBody(1, null));
  assert.equal(cross.status, 404, 'a mapping cannot be changed through another system'); assert.equal(cross.body.code, 'CONTROL_MAPPING_NOT_FOUND');
  assert.equal((await call(base, hist(other.id, created.mappingId))).status, 404);
  for (const forged of [{ mappingId: created.mappingId }, { controlId: 'GC-SEC-01' }, { recordedBy: 'x' }, { assessmentContext: null }, { contextStatus: 'CURRENT' }]) {
    const r = await patch(base, mapPath(sys.id, created.mappingId), updateBody(1, null, forged));
    assert.equal(r.status, 400, JSON.stringify(forged)); assert.ok(r.body.fieldErrors.serverDecided || r.body.fieldErrors.form);
  }
  const updRule = await patch(base, mapPath(sys.id, created.mappingId), { applicability: 'NOT_APPLICABLE', expectedAssessmentEventId: null, expectedRevision: 1, reason: 'Mark as not applicable', submissionKey: randomUUID() });
  assert.equal(updRule.status, 400); assert.ok(updRule.body.fieldErrors.rationale, 'merged state is checked: NA still needs a rationale');
  const noReason = await patch(base, mapPath(sys.id, created.mappingId), updateBody(1, null, { reason: undefined }));
  assert.equal(noReason.status, 400); assert.ok(noReason.body.fieldErrors.reason);
  const del = await call(base, mapPath(sys.id, created.mappingId), undefined, { method: 'DELETE' });
  assert.equal(del.status, 405); assert.equal(del.headers.get('allow'), 'GET, PATCH');
  assert.equal((await call(base, maps(sys.id), undefined, { method: 'PUT' })).status, 405);
  assert.equal((await call(base, hist(sys.id, created.mappingId), {}, { method: 'POST' })).status, 405);
  const media = await call(base, maps(sys.id), JSON.stringify(createBody({ controlId: 'GC-SEC-01' })), { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(media.status, 415);
  const pmedia = await patch(base, mapPath(sys.id, created.mappingId), JSON.stringify(updateBody(1, null)), { 'Content-Type': 'text/plain' });
  assert.equal(pmedia.status, 415);
  const h = await call(base, hist(sys.id, created.mappingId));
  assert.equal(h.body.page.total, 1, 'no rejected request wrote history'); assert.equal(h.body.mapping.revision, 1);
  assert.equal((await call(base, `${maps(sys.id)}?limit=5`)).status, 400);
});

test('retired systems: existing mappings and history readable; new mappings and updates refused', async () => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const m = (await call(base, maps(sys.id), createBody())).body.mapping;
  const retire = await call(base, `${REG}/${sys.id}/lifecycle`, { lifecycleStage: 'RETIRED', reason: 'Decommissioned synthetic system', expectedRevision: 1, submissionKey: randomUUID() });
  assert.equal(retire.status, 201, retire.text);
  const c = await call(base, maps(sys.id), createBody({ controlId: 'GC-SEC-01' }));
  assert.equal(c.status, 409); assert.equal(c.body.code, 'CONTROL_MAPPING_NOT_SUPPORTED');
  const u = await patch(base, mapPath(sys.id, m.mappingId), updateBody(1, null));
  assert.equal(u.status, 409); assert.equal(u.body.code, 'CONTROL_MAPPING_NOT_SUPPORTED');
  const list = await call(base, maps(sys.id));
  assert.equal(list.status, 200); assert.deepEqual(list.body.records.map((x) => x.mappingId), [m.mappingId]);
  assert.equal(list.body.system.lifecycleStage, 'RETIRED');
  assert.equal((await call(base, hist(sys.id, m.mappingId))).body.page.total, 1);
});

test('concurrency: parallel creates of one control => one mapping; parallel identical submissions => one event', async () => {
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const results = await Promise.all(Array.from({ length: 6 }, () => call(base, maps(sys.id), createBody({ controlId: 'GC-EVL-01' }))));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409, 409]);
  const body = createBody({ controlId: 'GC-EVL-02' });
  const same = await Promise.all(Array.from({ length: 5 }, () => call(base, maps(sys.id), body)));
  assert.deepEqual(same.map((r) => r.status).sort(), [200, 200, 200, 200, 201]);
  assert.equal(new Set(same.map((r) => r.body.event.eventId)).size, 1);
  const list = (await call(base, maps(sys.id))).body.records;
  assert.equal(list.length, 2);
  const id = list.find((x) => x.controlId === 'GC-EVL-02').mappingId;
  assert.equal((await call(base, hist(sys.id, id))).body.page.total, 1);
});

test('existing behaviour preserved: fixtures, /state, fixture risk engine, assessment status and Pulse inputs unchanged by mappings', async () => {
  const { base } = await start(tempRegistryEnv());
  const stateBefore = (await call(base, '/state')).body;
  const sys = await registered(base);
  await assess(base, sys.id);
  const latest = (await call(base, `${REG}/${sys.id}/risk-assessments`)).body.records[0];
  await call(base, maps(sys.id), createBody({ expectedAssessmentEventId: latest.eventId, applicability: 'APPLICABLE', rationale: 'Outputs are reviewed by adjusters', responsibleOwner: 'Claims QA', implementationStatus: 'IMPLEMENTED_DECLARED' }));
  const stateAfter = (await call(base, '/state')).body;
  assert.deepEqual(stateAfter.systems, stateBefore.systems, 'fixture systems (Pulse/Overview inputs) unchanged; registered systems not added');
  assert.deepEqual(stateAfter.evidence, stateBefore.evidence, 'no evidence invented');
  assert.equal(stateAfter.approvalStatus, stateBefore.approvalStatus);
  assert.equal((await call(base, '/risk/evaluate', { systemId: 'AI-003' })).body.decision, 'BLOCKED');
  assert.equal((await call(base, '/risk/evaluate', { systemId: 'AI-001' })).body.decision, 'ELIGIBLE_FOR_APPROVAL');
  const st = (await call(base, `${REG}/assessment-status`)).body.statuses;
  assert.equal(st.length, 1); assert.equal(st[0].latest.decision, 'BLOCKED', 'declared Implemented does not alter the recorded BLOCKED decision');
  const health = await call(base, '/health');
  assert.equal(health.body.realAuthorization, false);
  const cors = await fetch(base + maps(sys.id), { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } });
  assert.equal(cors.status, 204); assert.match(cors.headers.get('access-control-allow-methods'), /PATCH/);
  const evil = await call(base, maps(sys.id), undefined, { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.status, 403, 'unapproved browser origin refused');
});

test('non-loopback client: mapping routes and the mapping summary are refused with 403', async (t) => {
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  const src = (await import('node:fs')).readFileSync(new URL('../server/index.mjs', import.meta.url), 'utf8');
  assert.match(src, /CONTROL_MAPPINGS_ROUTE=\/\^\\\/api\\\/registry\\\/systems\\\//, 'mapping routes are under /api/registry/systems/ (registry guard)');
  assert.match(src, /CONTROL_MAPPING_STATUS_PATH=REGISTRY_PATH\+'\/control-mapping-status'/);
  if (!lan) { t.skip('no non-loopback IPv4 interface on this host'); return; }
  const { base } = await start(tempRegistryEnv());
  const sys = await registered(base);
  const remote = base.replace('127.0.0.1', lan.address);
  const w = await call(remote, maps(sys.id), createBody());
  assert.equal(w.status, 403); assert.equal(w.body.code, 'REGISTRATION_LOCAL_ONLY');
  assert.equal((await call(remote, maps(sys.id))).status, 403);
  assert.equal((await patch(remote, mapPath(sys.id, 'CMP-0000000000000000'), updateBody(1, null))).status, 403);
  assert.equal((await call(remote, `${REG}/control-mapping-status`)).status, 403);
  assert.equal((await call(base, maps(sys.id))).body.records.length, 0);
});
