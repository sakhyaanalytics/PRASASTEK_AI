import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';
import { binaryCsv, regressionCsv, BINARY_CONFIG, REGRESSION_CONFIG, REFERENCE_GROUPS, DETERIORATED_GROUPS, DISPARITY_GROUPS, INSUFFICIENT_GROUPS, RECOVERED_GROUPS } from './helpers/performanceDatasets.mjs';

// QUICKWIN-18 — model performance & subgroup fairness monitoring over HTTP against the real server process (own
// port range 47000–47999): configuration, Recorded Performance Reference and evaluation windows calculated from
// actual synthetic labelled data, performance / fairness alerts generated, kept and cleared by the QUICKWIN-16
// engine, acknowledgment semantics, preservation of risk decisions, authorization, mappings, evidence bytes,
// reviews, QW17 drift results and Pulse state, HTTP boundary errors, and a hard process kill + restart.

const children = new Set();
async function start(env) {
  // Own port range: 47000–47999 overlapped assessmentHistoryApi (47000–48499); test files run in parallel and a
  // collision made that file's health probe reach this file's server (a 200 instead of its expected 503).
  const port = 50100 + Math.floor(Math.random() * 1000);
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
const pm = (id, rest = '') => `${REG}/${id}/performance-monitoring${rest}`;
const register = async (base, name) => { const r = await call(base, REG, { name, purpose: 'Synthetic loan pre-approval classifier for QW18', owner: 'Credit Risk Team', systemType: 'ML', domain: 'Lending', lifecycleStage: 'PRODUCTION' }); assert.equal(r.status, 201, r.text); return r.body.record; };
const configure = async (base, id, cfg = BINARY_CONFIG) => { const r = await call(base, pm(id, '/configurations'), { ...structuredClone(cfg), submissionKey: randomUUID() }); assert.equal(r.status, 201, r.text); return r.body.configuration; };
const recordRef = (base, id, c, dataset = binaryCsv({ groups: REFERENCE_GROUPS }), over = {}) => call(base, pm(id, '/references'), { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, modelVersion: c.modelVersion,
  periodStart: '2026-10-01T00:00:00Z', periodEnd: '2026-10-31T00:00:00Z', sourceName: 'reference.csv', dataset, submissionKey: randomUUID(), ...over });
const win = (base, id, c, refId, dataset, days, over = {}) => call(base, pm(id, '/windows'), { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, referenceId: refId, modelVersion: c.modelVersion,
  periodStart: `2026-11-${days[0]}T00:00:00Z`, periodEnd: `2026-11-${days[1]}T00:00:00Z`, sourceName: 'current.csv', dataset, submissionKey: randomUUID(), ...over });
const modelAlerts = async (base, q = '') => {
  const out = [];
  for (const cat of ['MODEL_PERFORMANCE', 'MODEL_FAIRNESS']) { const r = await call(base, `/governance/alerts?category=${cat}${q ? '&' + q : ''}`); assert.equal(r.status, 200, r.text); out.push(...r.body.alerts); }
  return out;
};

test('end-to-end performance & fairness monitoring: real metrics, QW16 alerts, acknowledgment, clearance, preservation and hard restart', async () => {
  const env = tempRegistryEnv();
  const first = await start(env);
  const base = first.base;
  const stateBefore = (await call(base, '/state')).body;
  const sys = await register(base, 'Synthetic Loan Pre-Approval');

  // Governance records that monitoring must never change, plus a QW17 drift evaluation with alerts.
  const a1 = (await call(base, `${REG}/${sys.id}/risk-assessments`, { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic declaration for QW18 tests', expectedRevision: 1, submissionKey: randomUUID() })).body.assessment;
  await call(base, `${REG}/${sys.id}/control-mappings`, { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Underwriters act on model output', responsibleOwner: 'Credit Ops', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: a1.eventId, submissionKey: randomUUID() });
  const TXT = Buffer.from('Synthetic fairness runbook v1\nNo real data.\n');
  const evd = (await call(base, `${REG}/${sys.id}/evidence`, { title: 'Fairness monitoring runbook', category: 'MONITORING_REPORT', fileName: 'runbook.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'), submissionKey: randomUUID() })).body.record;
  const review = (await call(base, `${REG}/${sys.id}/governance-reviews`, { title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review recorded risk, controls and evidence of the model', justification: 'First review after registration', submissionKey: randomUUID() })).body.review;
  const dc = (await call(base, `${REG}/${sys.id}/drift-monitoring/configurations`, { modelName: 'Credit Pre-Screen', modelVersion: '2.1.0', purpose: 'Monitor synthetic credit model drift', features: DEMO_FEATURES, submissionKey: randomUUID() })).body.configuration;
  const db = (await call(base, `${REG}/${sys.id}/drift-monitoring/baselines`, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'r.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() })).body.baseline;
  const dw = await call(base, `${REG}/${sys.id}/drift-monitoring/windows`, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, baselineId: db.baselineId, modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), submissionKey: randomUUID() });
  assert.equal(dw.status, 201, dw.text);
  const snapshot = async (b) => ({ assess: (await call(b, `${REG}/${sys.id}/risk-assessments`)).body.records, maps: (await call(b, `${REG}/${sys.id}/control-mappings`)).body.records,
    evidence: (await call(b, `${REG}/${sys.id}/evidence/${evd.evidenceId}`)).body, reviews: (await call(b, `${REG}/${sys.id}/governance-reviews/${review.reviewId}`)).body.events, sys: (await call(b, `${REG}/${sys.id}/history`)).body.record,
    drift: (await call(b, `${REG}/${sys.id}/drift-monitoring/evaluations/${dw.body.evaluation.evaluationId}`)).body.evaluation,
    driftAlerts: (await call(b, '/governance/alerts?category=MODEL_DRIFT')).body.alerts.map((a) => [a.alertId, a.revision, a.conditionState, a.acknowledgment]) });
  const before = await snapshot(base);

  // Configuration, reference.
  const overview0 = await call(base, pm(sys.id));
  assert.equal(overview0.status, 200); assert.deepEqual(overview0.body.configurations, []); assert.equal(overview0.body.boundary.authorizationStatus, 'UNKNOWN');
  assert.equal(overview0.body.settings.labelStatement, 'Outcome labels are supplied evaluation data and have not been independently validated.');
  const c = await configure(base, sys.id);
  assert.match(c.configurationId, /^PMC-[0-9A-F]{16}$/); assert.equal(c.revision, 1); assert.equal(c.recordedBy, null); assert.equal(c.actorVerification, 'unverified'); assert.equal(c.activeReferenceId, null);
  bad(await win(base, sys.id, c, 'PMR-0000000000000000', binaryCsv({ groups: DETERIORATED_GROUPS }), ['01', '08']), 409, 'PERFORMANCE_MONITORING_NO_ACTIVE_REFERENCE');
  const ref = await recordRef(base, sys.id, c);
  assert.equal(ref.status, 201, ref.text);
  const R = ref.body.reference;
  assert.equal(R.label, 'RECORDED_PERFORMANCE_REFERENCE'); assert.equal(R.recordCount, 200); assert.equal(R.evaluatedCount, 200); assert.match(R.sourceSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.fromEntries(R.metrics.map((m) => [m.metricId, m.value])), { ACCURACY: 0.8, PRECISION: 0.8, RECALL: 0.8, SPECIFICITY: 0.8, FALSE_POSITIVE_RATE: 0.2, F1: 0.8, BALANCED_ACCURACY: 0.8, SELECTION_RATE: 0.5 });
  assert.deepEqual(R.summary.confusion, { tp: 80, tn: 80, fp: 20, fn: 20 }); assert.equal(R.groups.length, 2);

  // 1. Performance deterioration (recall 0.8 → 0.5) without subgroup disparity → GMR-PERF-001 alerts.
  const w1 = await win(base, sys.id, c, R.referenceId, binaryCsv({ groups: DETERIORATED_GROUPS }), ['01', '08']);
  assert.equal(w1.status, 201, w1.text);
  const E1 = w1.body.evaluation;
  assert.equal(E1.overallStatus, 'PERFORMANCE_THRESHOLD_EXCEEDED'); assert.equal(E1.fairnessStatus, 'NO_THRESHOLD_BREACH'); assert.equal(w1.body.monitoring.triggered, true);
  assert.deepEqual(E1.summary.confusion, { tp: 50, tn: 80, fp: 20, fn: 50 });
  const m1 = Object.fromEntries(E1.metrics.map((m) => [m.metricId, m.value]));
  assert.equal(m1.RECALL, 0.5); assert.equal(m1.ACCURACY, 0.65); assert.equal(m1.PRECISION, 0.714285714286);
  let alerts = await modelAlerts(base, 'status=ACTIVE');
  assert.deepEqual(alerts.map((a) => a.context.checkKey).sort(), ['ACCURACY:ABSOLUTE_DECREASE', 'F1:ABSOLUTE_DECREASE', 'RECALL:ABSOLUTE_DECREASE']);
  for (const a of alerts) {
    assert.equal(a.ruleId, 'GMR-PERF-001'); assert.equal(a.sourceRecordId, E1.evaluationId); assert.deepEqual(a.sourceLink, { systemId: sys.id, section: 'performance', recordType: 'PERFORMANCE_EVALUATION', recordId: E1.evaluationId });
    const f = E1.findings.find((x) => x.checkKey === a.context.checkKey);
    assert.equal(a.context.metricValue, f.value, 'alert value equals the stored finding'); assert.equal(a.context.referenceEvaluationId, R.referenceId); assert.equal(a.context.sourceSha256, E1.sourceSha256);
    assert.match(a.title, /^Performance deterioration detected/);
  }

  // 2. Deliberate subgroup disparities → fairness alerts (DP, EO, FPR) with group provenance.
  const w2 = await win(base, sys.id, c, R.referenceId, binaryCsv({ groups: DISPARITY_GROUPS }), ['08', '15']);
  const E2 = w2.body.evaluation;
  assert.equal(E2.fairnessStatus, 'FAIRNESS_THRESHOLD_EXCEEDED');
  const g2 = Object.fromEntries(E2.groups.map((g) => [g.group, g]));
  assert.equal(g2.Segment_A.rates.SELECTION_RATE.value, 0.45); assert.equal(g2.Segment_B.rates.SELECTION_RATE.value, 0.6);
  assert.equal(g2.Segment_A.rates.TRUE_POSITIVE_RATE.value, 0.8); assert.equal(g2.Segment_B.rates.TRUE_POSITIVE_RATE.value, 0.5);
  assert.equal(g2.Segment_A.rates.FALSE_POSITIVE_RATE.value, 0.1); assert.equal(g2.Segment_B.rates.FALSE_POSITIVE_RATE.value, 0.7);
  const f2 = Object.fromEntries(E2.findings.map((f) => [f.checkKey, f]));
  assert.equal(f2['DP_DIFFERENCE:Segment_B'].value, 0.15); assert.equal(f2['EO_DIFFERENCE:Segment_B'].value, 0.3); assert.equal(f2['FPR_DIFFERENCE:Segment_B'].value, 0.6);
  alerts = await modelAlerts(base, 'status=ACTIVE');
  const fair = alerts.filter((a) => a.category === 'MODEL_FAIRNESS');
  assert.deepEqual(fair.map((a) => a.ruleId).sort(), ['GMR-FAIR-001', 'GMR-FAIR-002', 'GMR-FAIR-003']);
  const eo = fair.find((a) => a.ruleId === 'GMR-FAIR-002');
  assert.equal(eo.context.groupId, 'Segment_B'); assert.equal(eo.context.referenceGroupId, 'Segment_A'); assert.equal(eo.context.metricValue, 0.3); assert.equal(eo.context.threshold, 0.1);
  assert.match(eo.title, /^Fairness metric threshold exceeded/); assert.match(eo.description, /not proof of unfairness, discrimination or legal noncompliance/);
  const detail = await call(base, pm(sys.id, `/evaluations/${eo.sourceLink.recordId}`));
  assert.equal(detail.status, 200); assert.equal(detail.body.evaluation.evaluationId, E2.evaluationId); assert.ok(detail.body.evaluation.findings.every((f) => f.detail));
  assert.equal(detail.body.reference.referenceId, R.referenceId); assert.equal(detail.body.configurationRevision.revision, 1);

  // 3. Acknowledge: recorded, the condition stays active; re-evaluation creates no duplicate.
  const ack = await call(base, `/governance/alerts/${eo.alertId}/acknowledgments`, { note: 'Investigating the TPR gap with the model owner', expectedRevision: eo.revision, submissionKey: randomUUID() });
  assert.equal(ack.status, 201, ack.text); assert.equal(ack.body.alert.status, 'ACKNOWLEDGED'); assert.equal(ack.body.alert.conditionState, 'ACTIVE');
  const total = (await modelAlerts(base)).length;
  assert.equal((await call(base, '/governance/monitoring/evaluations', {})).body.run.newAlerts, 0); assert.equal((await modelAlerts(base)).length, total);

  // 4. Insufficient subgroup support: no false pass, fairness alerts not cleared.
  const w3 = await win(base, sys.id, c, R.referenceId, binaryCsv({ groups: INSUFFICIENT_GROUPS }), ['15', '22']);
  assert.equal(w3.body.evaluation.fairnessStatus, 'INSUFFICIENT_DATA');
  assert.ok(w3.body.evaluation.findings.filter((f) => f.checkType === 'FAIRNESS_DISPARITY').every((f) => f.outcome === 'INSUFFICIENT_DATA' && f.value === null));
  assert.equal((await modelAlerts(base, 'status=ACTIVE')).filter((a) => a.category === 'MODEL_FAIRNESS').length, 3);
  assert.equal((await call(base, `/governance/alerts/${eo.alertId}`)).body.alert.status, 'ACKNOWLEDGED', 'acknowledgment kept; condition still active');

  // 5. Recovered dataset: every performance and fairness alert clears; history kept.
  const w4 = await win(base, sys.id, c, R.referenceId, binaryCsv({ groups: RECOVERED_GROUPS }), ['22', '29']);
  assert.equal(w4.body.evaluation.overallStatus, 'NO_THRESHOLD_BREACH');
  alerts = await modelAlerts(base);
  assert.equal(alerts.length, total, 'no duplicate alert records'); assert.ok(alerts.every((a) => a.status === 'CLEARED'));
  assert.deepEqual((await call(base, `/governance/alerts/${eo.alertId}/history`)).body.events.map((e) => e.eventType), ['CLEARED', 'ACKNOWLEDGED', 'DETECTED']);

  // 6. Separate regression model: MAE / MSE / RMSE and a regression deterioration finding.
  const rc = await configure(base, sys.id, REGRESSION_CONFIG);
  const rr = await recordRef(base, sys.id, rc, regressionCsv({ rows: 200, errors: [100, -200, 300, -400] }));
  assert.equal(rr.status, 201, rr.text);
  assert.deepEqual(Object.fromEntries(rr.body.reference.metrics.map((m) => [m.metricId, m.value])), { MAE: 250, MSE: 75000, RMSE: 273.861278752583 });
  const rw = await win(base, sys.id, rc, rr.body.reference.referenceId, regressionCsv({ rows: 120, errors: [300, -600], seed: 9 }), ['01', '08']);
  assert.equal(rw.status, 201, rw.text);
  assert.deepEqual(Object.fromEntries(rw.body.evaluation.metrics.map((m) => [m.metricId, m.value])), { MAE: 450, MSE: 225000, RMSE: 474.341649025257 });
  assert.equal((await modelAlerts(base, 'status=ACTIVE&ruleId=GMR-PERF-002')).length, 3);

  // History, preservation of every other governance record and of QW17 drift results.
  const list = await call(base, pm(sys.id, '/evaluations?limit=10'));
  assert.equal(list.body.page.total, 5); assert.equal(list.body.evaluations[4].evaluationId, E1.evaluationId);
  assert.deepEqual(await snapshot(base), before, 'risk decisions, authorization, mappings, evidence, reviews, owner, lifecycle and drift results unchanged');
  const dl = await fetch(`${base}${REG}/${sys.id}/evidence/${evd.evidenceId}/download`);
  assert.deepEqual(Buffer.from(await dl.arrayBuffer()), TXT, 'evidence bytes unchanged');
  const stateAfter = (await call(base, '/state')).body;
  assert.deepEqual(stateAfter.systems, stateBefore.systems, 'Governance Pulse fixtures unchanged'); assert.deepEqual(stateAfter.evidence, stateBefore.evidence);
  assert.equal((await call(base, '/governance/monitoring/rules')).body.rulesetVersion, '2026.12-qw23.1'); // QUICKWIN-19 / QUICKWIN-20 / QUICKWIN-21 extend the ruleset (the earlier rule definitions are pinned unchanged)

  // 7. Hard kill, connection refused, restart on the same files: everything recovered.
  const ovBefore = (await call(base, pm(sys.id))).body;
  const alertsBefore = await modelAlerts(base);
  const detailBefore = (await call(base, pm(sys.id, `/evaluations/${E2.evaluationId}`))).body;
  await stop(first.child, 'SIGKILL');
  await assert.rejects(fetch(base + '/health'));
  const second = await start(env);
  assert.deepEqual((await call(second.base, pm(sys.id))).body.configurations, ovBefore.configurations);
  assert.deepEqual((await call(second.base, pm(sys.id, `/evaluations/${E2.evaluationId}`))).body, detailBefore);
  assert.deepEqual(await modelAlerts(second.base), alertsBefore);
  assert.deepEqual(await snapshot(second.base), before);
  // Recurrence after restart re-activates the same record.
  const w5 = await win(second.base, sys.id, c, R.referenceId, binaryCsv({ groups: DISPARITY_GROUPS, seed: 3 }), ['02', '09']);
  assert.equal(w5.status, 201); assert.equal(w5.body.monitoring.newAlerts, 0); assert.ok(w5.body.monitoring.recurredAlerts >= 3);
  assert.equal((await call(second.base, `/governance/alerts/${eo.alertId}`)).body.alert.occurrence, 2);
  await stop(second.child, 'SIGKILL');
});

/** @param {{ status: number, body: any, text: string }} r @param {number} status @param {string} [code] */
function bad(r, status, code) { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body.code, code); assert.doesNotMatch(r.text, SAFE); }

test('HTTP boundary: forged metrics and outcomes, cross-system references, fixtures, unknown ids, sizes, media type, origin, stale revisions', async () => {
  const env = tempRegistryEnv();
  const { base, child } = await start(env);
  const a = await register(base, 'System A'), b = await register(base, 'System B');
  const ca = await configure(base, a.id), cb = await configure(base, b.id);
  const Ra = (await recordRef(base, a.id, ca)).body.reference;
  const DS = binaryCsv({ groups: RECOVERED_GROUPS });
  bad(await win(base, a.id, ca, Ra.referenceId, DS, ['01', '08'], { recall: 0.99 }), 400, 'PERFORMANCE_MONITORING_RESULT_NOT_ACCEPTED');
  bad(await win(base, a.id, ca, Ra.referenceId, DS, ['01', '08'], { fairnessStatus: 'NO_THRESHOLD_BREACH' }), 400, 'PERFORMANCE_MONITORING_RESULT_NOT_ACCEPTED');
  bad(await win(base, a.id, ca, Ra.referenceId, DS, ['01', '08'], { confusionMatrix: { tp: 100 } }), 400, 'PERFORMANCE_MONITORING_RESULT_NOT_ACCEPTED');
  bad(await win(base, a.id, ca, Ra.referenceId, DS, ['01', '08'], { submittedBy: 'admin' }), 400, 'PERFORMANCE_MONITORING_ACTOR_NOT_ACCEPTED');
  bad(await recordRef(base, a.id, ca, DS, { certified: true }), 400, 'PERFORMANCE_MONITORING_APPROVAL_NOT_ACCEPTED');
  bad(await call(base, pm(a.id, '/configurations'), { ...structuredClone(BINARY_CONFIG), modelName: 'Other', taskType: 'MULTICLASS', submissionKey: randomUUID() }), 400, 'PERFORMANCE_MONITORING_INVALID_INPUT');
  // Cross-system references.
  bad(await win(base, b.id, cb, Ra.referenceId, DS, ['01', '08']), 409, 'PERFORMANCE_MONITORING_NO_ACTIVE_REFERENCE');
  bad(await recordRef(base, a.id, cb), 404, 'PERFORMANCE_MONITORING_CONFIGURATION_NOT_FOUND');
  bad(await call(base, pm(b.id, `/references/${Ra.referenceId}`)), 404, 'PERFORMANCE_MONITORING_REFERENCE_NOT_FOUND');
  const wa = await win(base, a.id, ca, Ra.referenceId, DS, ['01', '08']);
  assert.equal(wa.status, 201, wa.text);
  bad(await call(base, pm(b.id, `/evaluations/${wa.body.evaluation.evaluationId}`)), 404, 'PERFORMANCE_MONITORING_EVALUATION_NOT_FOUND');
  // Unknown / fixture / malformed systems.
  bad(await call(base, pm('AIS-000000000000')), 404, 'PERFORMANCE_MONITORING_SYSTEM_NOT_FOUND');
  bad(await call(base, pm('AI-001', '/configurations'), { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() }), 403, 'PERFORMANCE_MONITORING_FIXTURE_READ_ONLY');
  bad(await call(base, pm('nope')), 400, 'PERFORMANCE_MONITORING_INVALID_SYSTEM_ID');
  // Version, schema, data domain, reference and revision mismatches.
  bad(await win(base, a.id, ca, Ra.referenceId, DS, ['02', '08'], { modelVersion: '9.0.0' }), 409, 'PERFORMANCE_MONITORING_MODEL_VERSION_MISMATCH');
  bad(await win(base, a.id, ca, Ra.referenceId, 'actual_outcome,predicted_outcome\n1,0\n', ['02', '08']), 400, 'PERFORMANCE_MONITORING_SCHEMA_MISMATCH');
  const invalidLabels = await win(base, a.id, ca, Ra.referenceId, DS.replace(/,1,1,Segment_A/, ',1,approved,Segment_A'), ['02', '08']);
  bad(invalidLabels, 400, 'PERFORMANCE_MONITORING_INVALID_DATASET'); assert.match(invalidLabels.body.fieldErrors.predicted_outcome, /exactly “1” or “0”/);
  bad(await win(base, a.id, ca, Ra.referenceId, DS.replace(/Segment_B/, 'Segment_Z'), ['02', '08']), 400, 'PERFORMANCE_MONITORING_INVALID_DATASET');
  bad(await win(base, a.id, ca, 'PMR-0000000000000001', DS, ['02', '08']), 409, 'PERFORMANCE_MONITORING_REFERENCE_MISMATCH');
  bad(await win(base, a.id, ca, Ra.referenceId, DS, ['01', '08']), 409, 'PERFORMANCE_MONITORING_DUPLICATE_WINDOW');
  const rev = await call(base, pm(a.id, `/configurations/${ca.configurationId}`), { performanceThresholds: { RECALL: 0.1 }, expectedRevision: 1, changeReason: 'Monitor recall only', submissionKey: randomUUID() }, { method: 'PATCH' });
  assert.equal(rev.status, 201, rev.text); assert.equal(rev.body.configuration.revision, 2); assert.equal(rev.body.configuration.activeReferenceId, Ra.referenceId);
  bad(await call(base, pm(a.id, `/configurations/${ca.configurationId}`), { purpose: 'Stale change of purpose', expectedRevision: 1, changeReason: 'Stale', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'PERFORMANCE_MONITORING_STALE_REVISION');
  bad(await win(base, a.id, ca, Ra.referenceId, DS, ['03', '08']), 409, 'PERFORMANCE_MONITORING_STALE_REVISION');
  // Sizes, methods, media type, origin, query strings.
  bad(await call(base, pm(a.id, '/windows'), JSON.stringify({ dataset: 'x'.repeat(2_100_000) })), 413, 'PERFORMANCE_MONITORING_REQUEST_TOO_LARGE');
  bad(await call(base, pm(a.id, '/windows'), '{"bad json'), 400);
  bad(await call(base, pm(a.id, '/windows'), '{}', { headers: { 'Content-Type': 'text/plain' } }), 415);
  bad(await call(base, pm(a.id), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, pm(a.id, '/configurations'), {}, { method: 'PATCH' }), 405, 'PERFORMANCE_MONITORING_METHOD_NOT_ALLOWED');
  bad(await call(base, pm(a.id, '/configurations?x=1')), 400, 'PERFORMANCE_MONITORING_INVALID_INPUT');
  bad(await call(base, pm(a.id, '/evaluations?limit=999')), 400, 'PERFORMANCE_MONITORING_INVALID_INPUT');
  bad(await call(base, pm(a.id, "/evaluations/PME-0000000000000000' OR 1=1")), 404, 'PERFORMANCE_MONITORING_EVALUATION_NOT_FOUND');
  assert.equal((await call(base, '/governance/alerts?category=MODEL_FAIRNESS')).status, 200);
  assert.equal((await call(base, '/governance/alerts?ruleId=GMR-FAIR-002')).status, 200);
  await stop(child, 'SIGKILL');
});

test('scheduled monitoring reads stored findings only: no dataset is re-evaluated and no duplicate evaluation or alert is created', async () => {
  const env = tempRegistryEnv();
  const s = await start({ ...env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '5' });
  const sys = await register(s.base, 'Scheduled Fairness Model');
  const c = await configure(s.base, sys.id);
  const R = (await recordRef(s.base, sys.id, c)).body.reference;
  assert.equal((await win(s.base, sys.id, c, R.referenceId, binaryCsv({ groups: DISPARITY_GROUPS }), ['01', '08'])).status, 201);
  const before = await modelAlerts(s.base);
  let after = (await call(s.base, '/governance/monitoring/evaluations/latest')).body;
  assert.equal(after.schedule.intervalSeconds, 5);
  for (let i = 0; i < 40 && after.latest?.trigger !== 'SCHEDULED'; i++) { await new Promise((r) => setTimeout(r, 500)); after = (await call(s.base, '/governance/monitoring/evaluations/latest')).body; }
  assert.equal(after.latest.trigger, 'SCHEDULED'); assert.equal(after.latest.outcome, 'COMPLETED'); assert.equal(after.latest.newAlerts, 0);
  assert.equal((await call(s.base, pm(sys.id, '/evaluations'))).body.page.total, 1);
  assert.deepEqual((await modelAlerts(s.base)).map((a) => [a.alertId, a.revision]), before.map((a) => [a.alertId, a.revision]));
  await stop(s.child, 'SIGKILL');
});
