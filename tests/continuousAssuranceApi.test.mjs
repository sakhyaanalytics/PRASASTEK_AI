import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { REG, call, must } from './helpers/aiLineageFixtures.mjs';
import { systemBody } from './helpers/thirdPartyRiskFixtures.mjs';
import { CA_MAX_REQUEST_BYTES } from '../server/contracts/continuousAssuranceContract.mjs';

// QUICKWIN-26 — unified continuous assurance over HTTP against the real server process (own port range 57500–57999):
// check catalog, "Evaluate now" with replay / stale protection, evaluation detail with integrity re-check, observations
// with freshness, sources, comparison, system view, read-only open concerns, JSON / CSV exports with a verified digest,
// transport and boundary refusals, preservation of every source record and a hard kill + restart on the same temp
// databases. Synthetic records only; expected values are written out independently of the implementation.

const children = new Set();
/** @param {Record<string, string>} env */
async function start(env) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 57500 + Math.floor(Math.random() * 500);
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
const bad = (r, status, code) => { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body?.code, `CONTINUOUS_ASSURANCE_${code}`, r.text); assert.doesNotMatch(r.text, SAFE); return r.body; };
const key = () => randomUUID();
const sha = (/** @type {string | Buffer} */ b) => createHash('sha256').update(b).digest('hex');
const C = (/** @type {string} */ rest = '') => `/governance/continuous-assurance${rest}`;
const evalBody = (/** @type {string | null} */ expected, over = {}) => ({ scope: { kind: 'ENTERPRISE' }, declaredEvaluator: 'Synthetic Assurance Analyst', expectedLatestEvaluationId: expected, submissionKey: key(), ...over });

/** Source records as served by their own APIs (the evaluation must never change them). @param {string} base @param {string[]} ids */
async function sourceState(base, ids) {
  const out = { systems: must(await call(base, REG), 200), alerts: must(await call(base, '/governance/alerts'), 200).alerts };
  for (const id of ids) Object.assign(out, { [id]: { incidents: must(await call(base, `${REG}/${id}/incidents`), 200) } });
  return JSON.parse(JSON.stringify(out, (k, v) => (k === 'asOf' || k === 'generatedAt' ? undefined : v)));
}

test('continuous assurance end to end: evaluate, replay, stale, detail, freshness, compare, views, exports, boundaries, preservation and hard restart', async (t) => {
  const env = tempRegistryEnv();
  let { base, child } = await start(env);

  // ---- catalog and an honest empty state -----------------------------------------------------------------------------------
  const checks = must(await call(base, C('/checks')), 200);
  assert.equal(checks.checks.length, 19); assert.equal(Object.keys(checks.domains).length, 11);
  assert.match(checks.monitoringIntegration, /48 rules/); assert.ok(checks.nonCertificationStatement.length > 20);
  const empty = must(await call(base, C('/overview')), 200);
  assert.equal(empty.state, 'NOT_EVALUATED'); assert.equal(empty.metrics, null);

  // ---- synthetic sources ----------------------------------------------------------------------------------------------------
  const s1 = must(await call(base, REG, systemBody('Synthetic Assurance API One'))).record;
  const s2 = must(await call(base, REG, systemBody('=HYPERLINK("http://example.invalid") Synthetic')), 201).record;
  const inc = must(await call(base, `${REG}/${s1.id}/incidents`, { title: 'Synthetic API incident', description: 'Synthetic: recorded for continuous-assurance API tests.', category: 'OTHER_AI_GOVERNANCE_CONCERN',
    detectionSource: 'INTERNAL_STAFF_REPORT', reporterName: 'Synthetic Reporter', triageDueOn: '2026-01-01', submissionKey: key() }), 201);
  const before = await sourceState(base, [s1.id, s2.id]);

  // ---- evaluate now, replay, stale ---------------------------------------------------------------------------------------------
  const body = evalBody(null);
  const r1 = must(await call(base, C('/evaluations'), body), 201);
  assert.match(r1.evaluationId, /^CAE-[0-9A-F]{16}$/); assert.equal(r1.replayed, false); assert.equal(r1.sourceRecordsChanged, 0);
  assert.equal(r1.evaluation.health, 'COMPLETE', 'every source area, including the (empty) QW12 history, was read');
  const replay = must(await call(base, C('/evaluations'), body), 200);
  assert.equal(replay.replayed, true); assert.equal(replay.evaluationId, r1.evaluationId);
  bad(await call(base, C('/evaluations'), { ...body, declaredEvaluator: 'Different Synthetic Analyst' }), 409, 'SUBMISSION_CONFLICT');
  const stale = bad(await call(base, C('/evaluations'), evalBody(null)), 409, 'STALE_EVALUATION');
  assert.equal(stale.currentLatestEvaluationId, r1.evaluationId);
  bad(await call(base, C('/evaluations'), evalBody(null, { scope: { kind: 'AI_SYSTEM', systemId: 'AIS-FFFFFFFFFFFF' } })), 404, 'SYSTEM_NOT_FOUND');
  assert.deepEqual(await sourceState(base, [s1.id, s2.id]), before, 'evaluation never changes a source record or an alert');

  // ---- detail, observations, sources ------------------------------------------------------------------------------------------
  const d = must(await call(base, C(`/evaluations/${r1.evaluationId}`)), 200);
  assert.equal(d.integrity.matches, true);
  assert.equal(d.metrics.systemsEvaluated.value, '2 of 2');
  assert.equal(d.metrics.openIncidents.value, '1 of 1');
  assert.ok(!JSON.stringify(d).match(/"(score|compliant|certified)"/i));
  const obs = must(await call(base, C(`/evaluations/${r1.evaluationId}/observations?systemId=${s1.id}&checkId=CA-J-01`)), 200);
  assert.equal(obs.items.length, 1); assert.equal(obs.items[0].category, 'OPEN_CONCERN'); assert.equal(obs.items[0].subjectId, inc.incidentId);
  assert.equal(obs.items[0].sources[0].freshness, 'CURRENT_AT_EVALUATION');
  const attention = must(await call(base, C(`/evaluations/${r1.evaluationId}/observations?attention=true&limit=200`)), 200);
  assert.ok(attention.items.every((/** @type {any} */ o) => ['GAP_RECORDED', 'OPEN_CONCERN', 'REVIEW_REQUIRED'].includes(o.category)));
  const src = must(await call(base, C(`/evaluations/${r1.evaluationId}/sources?limit=5`)), 200);
  assert.ok(src.total >= 5 && src.items.length === 5);
  bad(await call(base, C(`/evaluations/${r1.evaluationId}/observations?category=COMPLIANT`)), 400, 'INVALID_INPUT');
  bad(await call(base, C('/evaluations/CAE-FFFFFFFFFFFFFFFF')), 404, 'NOT_FOUND');
  bad(await call(base, C('/evaluations/not-an-id')), 404, 'NOT_FOUND');

  // ---- a change in a source: freshness, second evaluation and comparison ----------------------------------------------------
  must(await call(base, `${REG}/${s2.id}/ownership`, { owner: 'Synthetic Successor Team', reason: 'Synthetic ownership change', expectedRevision: 1, submissionKey: key() }), 201);
  const a01 = must(await call(base, C(`/evaluations/${r1.evaluationId}/observations?systemId=${s2.id}&checkId=CA-A-01`)), 200).items[0];
  assert.equal(a01.sources[0].freshness, 'CHANGED_SINCE_EVALUATION');
  const r2 = must(await call(base, C('/evaluations'), evalBody(r1.evaluationId)), 201);
  const cmp = must(await call(base, C(`/compare?base=${r1.evaluationId}&target=${r2.evaluationId}`)), 200);
  assert.equal(cmp.base.evaluationId, r1.evaluationId);
  assert.ok(cmp.changes.find((/** @type {any} */ x) => x.checkId === 'CA-A-01' && x.systemId === s2.id).changeTypes.includes('EVIDENCE_REVISION_CHANGED'));
  assert.match(cmp.note, /not described as remediated/);
  bad(await call(base, C(`/compare?base=${r2.evaluationId}&target=${r1.evaluationId}`)), 409, 'NOT_COMPARABLE');
  const sysEval = must(await call(base, C('/evaluations'), evalBody(null, { scope: { kind: 'AI_SYSTEM', systemId: s1.id } })), 201);
  bad(await call(base, C(`/compare?base=${r1.evaluationId}&target=${sysEval.evaluationId}`)), 409, 'INCOMPATIBLE_SCOPE');

  // ---- overview, system view, open concerns ------------------------------------------------------------------------------------
  const ov = must(await call(base, C('/overview')), 200);
  assert.equal(ov.state, 'EVALUATED'); assert.equal(ov.latestEnterpriseEvaluation.evaluationId, r2.evaluationId);
  assert.equal(ov.changesSincePrevious.previousEvaluationId, r1.evaluationId);
  const sv = must(await call(base, C(`/systems/${s1.id}`)), 200);
  assert.equal(sv.state, 'EVALUATED'); assert.equal(sv.latestEvaluationId, sysEval.evaluationId);
  bad(await call(base, C('/systems/AIS-FFFFFFFFFFFF')), 404, 'SYSTEM_NOT_FOUND');
  const oc = must(await call(base, C('/open-concerns')), 200);
  assert.equal(oc.readOnly, true);
  assert.ok(oc.items.some((/** @type {any} */ x) => x.recordType === 'INCIDENT' && x.recordId === inc.incidentId && x.link.target === 'registered'));
  const ocOne = must(await call(base, C(`/open-concerns?systemId=${s2.id}`)), 200);
  assert.ok(ocOne.items.every((/** @type {any} */ x) => x.systemId === s2.id));

  // ---- exports: exact-byte digest, attachment, injection-safe CSV --------------------------------------------------------------
  for (const q of ['format=json&kind=snapshot', 'format=json&kind=summary', 'format=csv&kind=summary', 'format=csv&kind=observations', 'format=csv&kind=sources', `format=json&kind=observations&systemId=${s2.id}`]) {
    const r = await fetch(base + C(`/evaluations/${r1.evaluationId}/export?${q}`));
    assert.equal(r.status, 200, q);
    const bytes = Buffer.from(await r.arrayBuffer());
    assert.equal(r.headers.get('x-continuous-assurance-export-sha256'), sha(bytes), q);
    assert.match(String(r.headers.get('content-disposition')), /^attachment;.*prasastek-continuous-assurance-CAE-/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(String(r.headers.get('content-security-policy')), /sandbox/);
    const text = bytes.toString('utf8');
    if (q.startsWith('format=csv')) { assert.ok(text.startsWith('﻿')); assert.ok(!/(^|,)"[=+\-@]/m.test(text), `${q}: no cell starts with an executable formula`);
      if (q === 'format=csv&kind=sources') assert.ok(text.includes(`"'=HYPERLINK(""http://example.invalid"") Synthetic (QW11 owner:`), 'the formula-named system label is exported as inert text (leading apostrophe)'); }
    else { const j = JSON.parse(text); assert.ok(j.nonCertificationStatement && j.limitations.length); }
  }
  const cx = await fetch(base + C(`/compare/export?base=${r1.evaluationId}&target=${r2.evaluationId}&format=csv`));
  assert.equal(cx.status, 200);
  const cxBytes = Buffer.from(await cx.arrayBuffer());
  assert.equal(cx.headers.get('x-continuous-assurance-export-sha256'), sha(cxBytes));
  bad(await call(base, C(`/evaluations/${r1.evaluationId}/export?format=csv&kind=snapshot`)), 400, 'INVALID_INPUT');
  bad(await call(base, C(`/evaluations/${r1.evaluationId}/export?format=xml&kind=summary`)), 400, 'INVALID_INPUT');

  // ---- transport and boundary refusals ------------------------------------------------------------------------------------------
  bad(await call(base, C('/evaluations'), JSON.stringify(evalBody(r2.evaluationId)), { headers: { 'Content-Type': 'text/plain' } }), 415, 'UNSUPPORTED_MEDIA_TYPE');
  bad(await call(base, C('/evaluations'), JSON.stringify({ ...evalBody(r2.evaluationId), note: 'x'.repeat(CA_MAX_REQUEST_BYTES + 10) })), 413, 'REQUEST_TOO_LARGE');
  bad(await call(base, C('/evaluations'), '{"scope": '), 400, 'INVALID_INPUT');
  bad(await call(base, C('/evaluations?x=1'), evalBody(r2.evaluationId)), 400, 'INVALID_INPUT');
  bad(await call(base, C('/evaluations'), { ...evalBody(r2.evaluationId), compliant: true }), 400, 'DETERMINATION_NOT_ACCEPTED');
  bad(await call(base, C('/evaluations'), { ...evalBody(r2.evaluationId), clearAlerts: true }), 400, 'SOURCE_CHANGE_NOT_ACCEPTED');
  bad(await call(base, C('/evaluations'), { ...evalBody(r2.evaluationId), verifiedEvaluator: 'x' }), 400, 'ACTOR_NOT_ACCEPTED');
  bad(await call(base, C('/evaluations'), { ...evalBody(r2.evaluationId), health: 'COMPLETE' }), 400, 'STATE_NOT_ACCEPTED');
  bad(await call(base, C('/evaluations'), { ...evalBody(r2.evaluationId), url: 'https://example.invalid' }), 400, 'FETCH_NOT_SUPPORTED');
  bad(await call(base, C('/evaluations'), evalBody(r2.evaluationId, { declaredEvaluator: 'password=hunter22secret' })), 400);
  bad(await call(base, C('/evaluations'), evalBody(r2.evaluationId), { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, C('/overview'), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, C(`/evaluations/${r1.evaluationId}`), {}, { method: 'DELETE' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, C(`/evaluations/${r1.evaluationId}`), {}, { method: 'PATCH' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, C('/overview'), {}, { method: 'POST' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, C('/open-concerns'), {}, { method: 'POST' }), 405, 'METHOD_NOT_ALLOWED');
  assert.equal((await call(base, C('/scores'))).status, 404);
  assert.equal((await call(base, C(`/evaluations/${r1.evaluationId}/approve`), {})).status, 404);
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) bad(await call(base.replace('127.0.0.1', lan.address), C('/overview')), 403, 'LOCAL_ONLY');
  else t.diagnostic('no non-loopback IPv4 interface: loopback restriction covered by the guard path');
  assert.equal(must(await call(base, C('/evaluations?scope=ENTERPRISE')), 200).total, 2, 'refused requests record nothing');

  // ---- hard kill + restart on the same databases --------------------------------------------------------------------------------
  const detailBefore = must(await call(base, C(`/evaluations/${r2.evaluationId}`)), 200);
  await stop(child, 'SIGKILL');
  ({ base, child } = await start(env));
  const detailAfter = must(await call(base, C(`/evaluations/${r2.evaluationId}`)), 200);
  assert.deepEqual(detailAfter.evaluation, detailBefore.evaluation);
  assert.equal(detailAfter.integrity.matches, true);
  assert.equal(must(await call(base, C('/overview')), 200).latestEnterpriseEvaluation.evaluationId, r2.evaluationId);
  must(await call(base, C('/evaluations'), evalBody(r2.evaluationId)), 201);
  await stop(child);
});
