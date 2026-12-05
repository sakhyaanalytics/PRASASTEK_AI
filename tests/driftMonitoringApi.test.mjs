import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';

// QUICKWIN-17 — model & data drift monitoring over HTTP against the real server process (own port range
// 46000–46999): configuration, baseline, windows and statistics calculated from actual synthetic data, drift
// alerts generated / kept / cleared by the QUICKWIN-16 engine, acknowledgment semantics, preservation of risk
// decisions, authorization, mappings, evidence bytes, reviews and Pulse state, HTTP boundary errors, and a hard
// process kill + restart on the same temp databases.

const children = new Set();
async function start(env) {
  const port = 46000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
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
  return { status: r.status, body: json, text };
};
const REG = '/registry/systems';
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData/;
const dm = (id, rest = '') => `${REG}/${id}/drift-monitoring${rest}`;
const register = async (base, name = 'Credit Pre-Screen Model') => { const r = await call(base, REG, { name, purpose: 'Pre-screens synthetic credit applications', owner: 'Credit Risk Team', systemType: 'ML', domain: 'Lending', lifecycleStage: 'PRODUCTION' }); assert.equal(r.status, 201, r.text); return r.body.record; };
const CFG = { modelName: 'Credit Pre-Screen', modelVersion: '2.1.0', purpose: 'Monitor input and prediction drift of the synthetic credit model', features: DEMO_FEATURES };
const configure = async (base, id) => { const r = await call(base, dm(id, '/configurations'), { ...CFG, submissionKey: randomUUID() }); assert.equal(r.status, 201, r.text); return r.body.configuration; };
const recordBaseline = async (base, id, c, over = {}) => call(base, dm(id, '/baselines'), { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, modelVersion: c.modelVersion, sourceName: 'reference.csv',
  dataset: syntheticCsv({ rows: 500, seed: 1, profile: 'reference' }), submissionKey: randomUUID(), ...over });
const win = (base, id, c, bid, dataset, days, over = {}) => call(base, dm(id, '/windows'), { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, baselineId: bid, modelVersion: c.modelVersion,
  windowStart: `2026-11-${days[0]}T00:00:00Z`, windowEnd: `2026-11-${days[1]}T00:00:00Z`, sourceName: 'window.csv', dataset, submissionKey: randomUUID(), ...over });
const driftAlerts = async (base, q = '') => { const r = await call(base, '/governance/alerts?category=MODEL_DRIFT' + (q ? '&' + q : '')); assert.equal(r.status, 200, r.text); return r.body.alerts; };

test('end-to-end drift monitoring: real statistics, QW16 alerts, acknowledgment, clearing, preservation and hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const stateBefore = (await call(base, '/state')).body;
  const sys = await register(base);

  // Governance records that drift monitoring must never change.
  const a1 = (await call(base, `${REG}/${sys.id}/risk-assessments`, { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic declaration for drift tests', expectedRevision: 1, submissionKey: randomUUID() })).body.assessment;
  const mapping = (await call(base, `${REG}/${sys.id}/control-mappings`, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Underwriters act on model output', responsibleOwner: 'Credit Ops', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() })).body.mapping;
  const TXT = Buffer.from('Synthetic drift runbook v1\nNo real data.\n');
  const evd = (await call(base, `${REG}/${sys.id}/evidence`, { title: 'Monitoring runbook', category: 'MONITORING_REPORT', fileName: 'runbook.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'), submissionKey: randomUUID() })).body.record;
  const review = (await call(base, `${REG}/${sys.id}/governance-reviews`, { title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review recorded risk, controls and evidence of the model', justification: 'First review after registration', submissionKey: randomUUID() })).body.review;
  const snapshot = async (b) => ({ assess: (await call(b, `${REG}/${sys.id}/risk-assessments`)).body.records, maps: (await call(b, `${REG}/${sys.id}/control-mappings`)).body.records,
    evidence: (await call(b, `${REG}/${sys.id}/evidence/${evd.evidenceId}`)).body, reviews: (await call(b, `${REG}/${sys.id}/governance-reviews/${review.reviewId}`)).body.events, sys: (await call(b, `${REG}/${sys.id}/history`)).body.record });
  const before = await snapshot(base);

  // Configuration (server-generated id, revision 1, unverified identity) and baseline with server statistics.
  const c = await configure(base, sys.id);
  assert.match(c.configurationId, /^DMC-[0-9A-F]{16}$/); assert.equal(c.revision, 1); assert.equal(c.recordedBy, null); assert.equal(c.actorVerification, 'unverified'); assert.equal(c.identityStatus, 'NOT_RECORDED_UNVERIFIED');
  assert.deepEqual(c.features.map((f) => [f.name, f.metricId]), [['income', 'PSI'], ['transaction_amount', 'PSI'], ['product_category', 'JSD'], ['risk_score', 'PSI']]);
  assert.equal((await win(base, sys.id, c, 'DMB-0000000000000000', syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), ['01', '08'])).body.code, 'DRIFT_MONITORING_NO_ACTIVE_BASELINE');
  const few = await recordBaseline(base, sys.id, c, { dataset: syntheticCsv({ rows: 60, seed: 1, profile: 'reference' }) });
  assert.equal(few.status, 400); assert.equal(few.body.code, 'DRIFT_MONITORING_INSUFFICIENT_BASELINE_DATA');
  const badNum = await recordBaseline(base, sys.id, c, { dataset: syntheticCsv({ rows: 200, seed: 1, profile: 'reference', transform: (r, i) => (i === 17 ? [r[0], '=1+2', ...r.slice(2)] : r) }) });
  assert.equal(badNum.status, 400); assert.equal(badNum.body.code, 'DRIFT_MONITORING_INVALID_DATASET'); assert.match(badNum.body.fieldErrors.income, /not valid numbers \(data rows 18\)/);
  const schema = await recordBaseline(base, sys.id, c, { dataset: 'income,risk_score\n1,2\n' });
  assert.equal(schema.body.code, 'DRIFT_MONITORING_SCHEMA_MISMATCH'); assert.match(schema.body.fieldErrors.dataset, /transaction_amount, product_category/);
  assert.equal((await recordBaseline(base, sys.id, c, { modelVersion: '9.9.9' })).body.code, 'DRIFT_MONITORING_MODEL_VERSION_MISMATCH');
  const bl = await recordBaseline(base, sys.id, c);
  assert.equal(bl.status, 201, bl.text);
  const B = bl.body.baseline;
  assert.equal(B.label, 'RECORDED_MONITORING_BASELINE'); assert.equal(B.rowCount, 500); assert.match(B.sourceSha256, /^[0-9a-f]{64}$/); assert.deepEqual(B.ignoredColumns, ['record_ref']);
  const income = B.distributions.find((d) => d.featureName === 'income');
  assert.equal(income.kind, 'NUMERIC'); assert.equal(income.recordCount, 500); assert.equal(income.validCount + income.missingCount, 500); assert.ok(income.missingCount > 0);
  assert.ok(income.mean > 50000 && income.mean < 60000, 'mean from the actual synthetic values'); assert.equal(income.bins[0].kind, 'BELOW_RANGE');
  assert.equal(B.distributions.find((d) => d.featureName === 'product_category').cardinality, 4);

  // 1. Shifted window → PSI / JSD / prediction / missing-rate breaches → QW16 drift alerts (one per condition).
  const w1 = await win(base, sys.id, c, B.baselineId, syntheticCsv({ rows: 400, seed: 7, profile: 'shifted' }), ['01', '08']);
  assert.equal(w1.status, 201, w1.text);
  const E1 = w1.body.evaluation;
  assert.equal(E1.overallStatus, 'DRIFT_THRESHOLD_EXCEEDED'); assert.equal(E1.recordCount, 400); assert.equal(w1.body.monitoring.triggered, true);
  const r1 = Object.fromEntries(E1.results.map((r) => [`${r.featureName}|${r.metricId}`, r]));
  assert.ok(r1['income|PSI'].score >= 0.2 && r1['income|PSI'].outcome === 'DRIFT_THRESHOLD_EXCEEDED');
  assert.ok(r1['product_category|JSD'].score >= 0.1 && r1['product_category|JSD'].score <= 1);
  assert.ok(r1['product_category|JSD'].detail.unseenCategoryCount === 1, 'Garden is unseen in the baseline');
  assert.ok(r1['risk_score|PSI'].score >= 0.2, 'prediction distribution drift');
  assert.ok(r1['income|MISSING_RATE_SHIFT'].score >= 0.1);
  assert.equal(r1['transaction_amount|MISSING_RATE_SHIFT'].outcome, 'NO_DRIFT_DETECTED'); assert.equal(r1['transaction_amount|MISSING_RATE_SHIFT'].score, 0);
  let alerts = await driftAlerts(base, 'status=ACTIVE');
  assert.deepEqual(alerts.map((a) => a.ruleId).sort(), ['GMR-DRFT-001', 'GMR-DRFT-001', 'GMR-DRFT-002', 'GMR-DRFT-003', 'GMR-DRFT-004']);
  for (const a of alerts) {
    assert.equal(a.sourceType, 'DRIFT_EVALUATION'); assert.equal(a.sourceRecordId, E1.evaluationId); assert.deepEqual(a.sourceLink, { systemId: sys.id, section: 'drift', recordType: 'DRIFT_EVALUATION', recordId: E1.evaluationId });
    const res = r1[`${a.context.featureName}|${a.context.metricId}`];
    assert.equal(a.context.metricValue, res.score, 'alert metric equals the stored result'); assert.equal(a.context.threshold, res.threshold);
    assert.equal(a.context.monitoringBaselineId, B.baselineId); assert.equal(a.context.windowId, E1.windowId); assert.equal(a.context.configurationId, c.configurationId); assert.equal(a.context.modelVersion, '2.1.0');
  }
  const incomeAlert = alerts.find((a) => a.ruleId === 'GMR-DRFT-001' && a.context.featureName === 'income');
  const detail = await call(base, dm(sys.id, `/evaluations/${incomeAlert.sourceLink.recordId}`));
  assert.equal(detail.status, 200); assert.equal(detail.body.evaluation.evaluationId, E1.evaluationId); assert.ok(detail.body.evaluation.results[0].detail.bins.length >= 4);

  // 2. Acknowledge: recorded, but the condition stays active; manual re-evaluation creates no duplicate.
  const ack = await call(base, `/governance/alerts/${incomeAlert.alertId}/acknowledgments`, { note: 'Investigating income drift with the data team', expectedRevision: incomeAlert.revision, submissionKey: randomUUID() });
  assert.equal(ack.status, 201, ack.text); assert.equal(ack.body.alert.status, 'ACKNOWLEDGED'); assert.equal(ack.body.alert.conditionState, 'ACTIVE');
  const again = (await call(base, '/governance/monitoring/evaluations', {})).body.run;
  assert.equal(again.newAlerts, 0); assert.equal((await driftAlerts(base)).length, 5);

  // 3. Insufficient window: stored, labelled Insufficient data, never healthy, clears nothing.
  const w2 = await win(base, sys.id, c, B.baselineId, syntheticCsv({ rows: 40, seed: 8, profile: 'stable' }), ['08', '15']);
  assert.equal(w2.status, 201); assert.equal(w2.body.evaluation.overallStatus, 'INSUFFICIENT_DATA');
  assert.ok(w2.body.evaluation.results.every((r) => r.outcome === 'INSUFFICIENT_DATA' && r.score === null));
  assert.equal(w2.body.monitoring.clearedAlerts, 0);
  assert.equal((await driftAlerts(base, 'status=ACTIVE')).length, 5);
  // Invalid values in one column: that column is INVALID_INPUT, others still evaluated; its alert is not cleared.
  const w3 = await win(base, sys.id, c, B.baselineId, syntheticCsv({ rows: 300, seed: 10, profile: 'shifted', transform: (r, i) => (i < 3 ? [r[0], 'n/a', ...r.slice(2)] : r) }), ['15', '22']);
  assert.equal(w3.status, 201); assert.equal(w3.body.evaluation.results.find((r) => r.featureName === 'income' && r.metricId === 'PSI').outcome, 'INVALID_INPUT');
  assert.equal((await driftAlerts(base, 'status=ACTIVE')).find((a) => a.alertId === incomeAlert.alertId).sourceRecordId, E1.evaluationId, 'still references the last valid evaluation');

  // 4. Stable window: all scores below thresholds → every drift alert is cleared by the evaluation engine.
  const w4 = await win(base, sys.id, c, B.baselineId, syntheticCsv({ rows: 400, seed: 9, profile: 'stable' }), ['22', '29']);
  assert.equal(w4.body.evaluation.overallStatus, 'NO_DRIFT_DETECTED');
  assert.ok(w4.body.evaluation.results.every((r) => r.outcome === 'NO_DRIFT_DETECTED' && r.score < r.threshold));
  assert.equal(w4.body.monitoring.clearedAlerts, 5);
  alerts = await driftAlerts(base);
  assert.equal(alerts.length, 5, 'no duplicate alert records'); assert.ok(alerts.every((a) => a.status === 'CLEARED'));
  const hist = (await call(base, `/governance/alerts/${incomeAlert.alertId}/history`)).body.events.map((e) => e.eventType);
  // The insufficient (w2) and invalid-income (w3) windows added no event to the income PSI alert.
  assert.deepEqual(hist, ['CLEARED', 'ACKNOWLEDGED', 'DETECTED']);

  // History, provenance and preservation.
  const list = await call(base, dm(sys.id, '/evaluations?limit=10'));
  assert.equal(list.body.page.total, 4); assert.deepEqual(list.body.evaluations.map((e) => e.evaluationId), [w4.body.evaluation.evaluationId, w3.body.evaluation.evaluationId, w2.body.evaluation.evaluationId, E1.evaluationId]);
  assert.equal(list.body.performanceDrift.label, 'Performance drift — Not evaluated: ground-truth outcomes unavailable');
  assert.deepEqual(await snapshot(base), before, 'risk decisions, authorization, mappings, evidence, reviews, owner and lifecycle unchanged');
  assert.equal(mapping.revision, before.maps[0].revision);
  const dl = await fetch(`${base}${REG}/${sys.id}/evidence/${evd.evidenceId}/download`);
  assert.deepEqual(Buffer.from(await dl.arrayBuffer()), TXT, 'evidence bytes unchanged');
  const stateAfter = (await call(base, '/state')).body;
  assert.deepEqual(stateAfter.systems, stateBefore.systems, 'Governance Pulse fixtures unchanged'); assert.deepEqual(stateAfter.evidence, stateBefore.evidence);

  // 5. Hard kill, connection refused, restart on the same files: everything recovered.
  const ovBefore = (await call(base, dm(sys.id))).body;
  const alertsBefore = await driftAlerts(base);
  await stop(first.child, 'SIGKILL');
  await assert.rejects(fetch(base + '/health'));
  const second = await start(env);
  const ovAfter = (await call(second.base, dm(sys.id))).body;
  assert.deepEqual(ovAfter.configurations, ovBefore.configurations);
  assert.deepEqual((await call(second.base, dm(sys.id, `/evaluations/${E1.evaluationId}`))).body.evaluation, detail.body.evaluation);
  assert.deepEqual(await driftAlerts(second.base), alertsBefore);
  assert.equal((await call(second.base, `/governance/alerts/${incomeAlert.alertId}/history`)).body.events.length, hist.length);
  assert.deepEqual(await snapshot(second.base), before);
  // Recurrence after restart: a new breaching window re-activates the SAME alert record (occurrence 2).
  const w5 = await win(second.base, sys.id, c, B.baselineId, syntheticCsv({ rows: 400, seed: 11, profile: 'shifted' }), ['29', '30']);
  assert.equal(w5.status, 201); assert.ok(w5.body.monitoring.recurredAlerts >= 1); assert.equal(w5.body.monitoring.newAlerts, 0);
  const recurred = (await driftAlerts(second.base)).find((a) => a.alertId === incomeAlert.alertId);
  assert.equal(recurred.status, 'OPEN'); assert.equal(recurred.occurrence, 2); assert.equal((await driftAlerts(second.base)).length, 5);
  await stop(second.child, 'SIGKILL');
});

test('scheduled monitoring consumes stored drift results without re-evaluating datasets', async () => {
  const env = tempRegistryEnv();
  const s = await start({ ...env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '5' });
  const sys = await register(s.base, 'Scheduled Drift Model');
  const c = await configure(s.base, sys.id);
  const B = (await recordBaseline(s.base, sys.id, c)).body.baseline;
  const w = await win(s.base, sys.id, c, B.baselineId, syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), ['01', '08']);
  assert.equal(w.status, 201);
  const latest = await call(s.base, '/governance/monitoring/evaluations/latest');
  assert.equal(latest.body.schedule.mode, 'PERIODIC'); assert.equal(latest.body.schedule.intervalSeconds, 5);
  // Wait (bounded) for a periodic run after the startup catch-up.
  let after = latest.body;
  for (let i = 0; i < 40 && after.latest?.trigger !== 'SCHEDULED'; i++) { await new Promise((r) => setTimeout(r, 500)); after = (await call(s.base, '/governance/monitoring/evaluations/latest')).body; }
  assert.equal(after.latest.trigger, 'SCHEDULED', 'the periodic scheduler ran'); assert.equal(after.latest.outcome, 'COMPLETED');
  assert.equal(after.latest.newAlerts, 0, 'unchanged stored results create no new alerts');
  assert.equal((await call(s.base, dm(sys.id, '/evaluations'))).body.page.total, 1, 'no window was created or re-evaluated by the scheduler');
  assert.equal((await driftAlerts(s.base, 'status=ACTIVE')).length >= 4, true);
  await stop(s.child, 'SIGKILL');
});

test('HTTP boundary: forged results, cross-system references, fixtures, unknown ids, sizes, media type, origin, stale revisions', async () => {
  const env = tempRegistryEnv();
  const { base, child } = await start(env);
  const a = await register(base, 'System A'), b = await register(base, 'System B');
  const ca = await configure(base, a.id), cb = await configure(base, b.id);
  const Ba = (await recordBaseline(base, a.id, ca)).body.baseline;
  const bad = (r, status, code) => { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body.code, code); assert.doesNotMatch(r.text, SAFE); };
  const DS = syntheticCsv({ rows: 150, seed: 3, profile: 'stable' });
  // Forged scores / outcomes / identities / approvals.
  bad(await win(base, a.id, ca, Ba.baselineId, DS, ['01', '08'], { psi: 0.01 }), 400, 'DRIFT_MONITORING_RESULT_NOT_ACCEPTED');
  bad(await win(base, a.id, ca, Ba.baselineId, DS, ['01', '08'], { outcome: 'NO_DRIFT_DETECTED' }), 400, 'DRIFT_MONITORING_RESULT_NOT_ACCEPTED');
  bad(await win(base, a.id, ca, Ba.baselineId, DS, ['01', '08'], { recordedBy: 'admin' }), 400, 'DRIFT_MONITORING_ACTOR_NOT_ACCEPTED');
  bad(await recordBaseline(base, a.id, ca, { approved: true }), 400, 'DRIFT_MONITORING_APPROVAL_NOT_ACCEPTED');
  bad(await call(base, dm(a.id, '/configurations'), { ...CFG, modelName: 'Other', features: [{ name: 'x', type: 'NUMERIC', score: 1 }], submissionKey: randomUUID() }), 400, 'DRIFT_MONITORING_INVALID_INPUT');
  // Cross-system references: system B's configuration / baseline / evaluation through system A (and vice versa).
  bad(await win(base, b.id, cb, Ba.baselineId, DS, ['01', '08']), 409, 'DRIFT_MONITORING_NO_ACTIVE_BASELINE');
  bad(await recordBaseline(base, a.id, cb), 404, 'DRIFT_MONITORING_CONFIGURATION_NOT_FOUND');
  bad(await call(base, dm(b.id, `/baselines/${Ba.baselineId}`)), 404, 'DRIFT_MONITORING_BASELINE_NOT_FOUND');
  const wa = await win(base, a.id, ca, Ba.baselineId, DS, ['01', '08']);
  bad(await call(base, dm(b.id, `/evaluations/${wa.body.evaluation.evaluationId}`)), 404, 'DRIFT_MONITORING_EVALUATION_NOT_FOUND');
  bad(await call(base, dm(b.id, `/configurations/${ca.configurationId}`)), 404, 'DRIFT_MONITORING_CONFIGURATION_NOT_FOUND');
  // Unknown / fixture / malformed systems.
  bad(await call(base, dm('AIS-000000000000')), 404, 'DRIFT_MONITORING_SYSTEM_NOT_FOUND');
  bad(await call(base, dm('AI-001', '/configurations'), { ...CFG, submissionKey: randomUUID() }), 403, 'DRIFT_MONITORING_FIXTURE_READ_ONLY');
  bad(await call(base, dm('nope')), 400, 'DRIFT_MONITORING_INVALID_SYSTEM_ID');
  // Version, schema, baseline and revision mismatches.
  bad(await win(base, a.id, ca, Ba.baselineId, DS, ['01', '08'], { modelVersion: '3.0.0' }), 409, 'DRIFT_MONITORING_MODEL_VERSION_MISMATCH');
  bad(await win(base, a.id, ca, Ba.baselineId, 'income,risk_score\n1,0.5\n', ['01', '08']), 400, 'DRIFT_MONITORING_SCHEMA_MISMATCH');
  bad(await win(base, a.id, ca, Ba.baselineId, DS, ['08', '01']), 400, 'DRIFT_MONITORING_INVALID_INPUT');
  bad(await win(base, a.id, ca, 'DMB-0000000000000001', DS, ['02', '08']), 409, 'DRIFT_MONITORING_BASELINE_MISMATCH');
  bad(await win(base, a.id, ca, Ba.baselineId, DS, ['01', '08']), 409, 'DRIFT_MONITORING_DUPLICATE_WINDOW');
  const rev = await call(base, dm(a.id, `/configurations/${ca.configurationId}`), { thresholds: { psi: 0.3, jsd: 0.1, missingRateShift: 0.1 }, expectedRevision: 1, changeReason: 'Calibrated PSI', submissionKey: randomUUID() }, { method: 'PATCH' });
  assert.equal(rev.status, 201, rev.text); assert.equal(rev.body.configuration.revision, 2);
  bad(await call(base, dm(a.id, `/configurations/${ca.configurationId}`), { purpose: 'Stale change of purpose', expectedRevision: 1, changeReason: 'Stale', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'DRIFT_MONITORING_STALE_REVISION');
  bad(await win(base, a.id, ca, Ba.baselineId, DS, ['03', '08']), 409, 'DRIFT_MONITORING_STALE_REVISION');
  // Sizes, methods, media type, origin, query strings.
  const huge = JSON.stringify({ dataset: 'x'.repeat(2_100_000) });
  bad(await call(base, dm(a.id, '/windows'), huge), 413, 'DRIFT_MONITORING_REQUEST_TOO_LARGE');
  bad(await call(base, dm(a.id, '/windows'), '{"bad json'), 400);
  bad(await call(base, dm(a.id, '/windows'), '{}', { headers: { 'Content-Type': 'text/plain' } }), 415);
  bad(await call(base, dm(a.id), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, dm(a.id, '/configurations'), {}, { method: 'PATCH' }), 405, 'DRIFT_MONITORING_METHOD_NOT_ALLOWED');
  bad(await call(base, dm(a.id, '/configurations?x=1')), 400, 'DRIFT_MONITORING_INVALID_INPUT');
  bad(await call(base, dm(a.id, '/evaluations?limit=999')), 400, 'DRIFT_MONITORING_INVALID_INPUT');
  // Drift alerts filter through the existing register (category filter) and system alert summary.
  assert.equal((await call(base, '/governance/alerts?category=MODEL_DRIFT')).status, 200);
  assert.equal((await call(base, `${REG}/${a.id}/governance-alerts`)).status, 200);
  await stop(child, 'SIGKILL');
});
