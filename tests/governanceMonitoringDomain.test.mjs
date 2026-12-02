import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateConditions, reconcileAlerts } from '../server/domain/governanceMonitoring.mjs';
import { isAlertRecord, isAlertEventRecord } from '../server/contracts/governanceAlertContract.mjs';
import { buildReviewContext } from '../server/contracts/governanceReviewContract.mjs';

// QUICKWIN-16 — pure rule evaluation and alert reconciliation: each rule's trigger and non-trigger, no
// fabricated risk decision, idempotency, source-change correlation, clearing, unavailable sources never
// clearing, recurrence, and retired systems.

const SYS = 'AIS-0123456789AB';
const AT1 = '2026-12-01T10:00:00.000Z', AT2 = '2026-12-01T11:00:00.000Z', AT3 = '2026-12-01T12:00:00.000Z';
const RUN1 = 'GER-0000000000000001', RUN2 = 'GER-0000000000000002', RUN3 = 'GER-0000000000000003';
const A = (n, decision) => ({ eventId: `gae_00000000-0000-4000-8000-00000000000${n}`, aiSystemId: SYS, decision, policyVersion: 'demo-v1', recordedAt: `2026-12-01T0${n}:00:00.000Z`, facts: { authorizationStatus: 'UNKNOWN' } });
const record = (over = {}) => ({ id: SYS, name: 'Loan Model', owner: 'Credit Team', lifecycleStage: 'DEVELOPMENT', ...over });
const mapping = (id, ctx, rev = 1) => ({ mappingId: id, controlId: 'GC-HUM-01', revision: rev, applicability: 'APPLICABLE', implementationStatus: 'IN_PROGRESS', implementationProvenance: 'ASSESSOR_DECLARED_UNVERIFIED', assessmentContext: ctx });
const evidence = (id, status = 'SUBMITTED') => ({ evidenceId: id, title: 'Validation report', status, revision: 1, sha256: 'a'.repeat(64), controlMapping: null });
function snap({ latest = null, assessmentAvailable = true, mappings = [], ev = [], integrity = [], reviews = { available: true, total: 1, open: [] }, rec = {}, unreadable = 0, registryNull = false } = {}) {
  const r = record(rec);
  return {
    system: { id: SYS, name: r.name, lifecycleStage: r.lifecycleStage, revision: 1 },
    registry: registryNull ? null : { record: r, revision: 1, mappings, evidence: ev, integrity: new Map(integrity), unreadableRecords: unreadable },
    assessment: { available: assessmentAvailable, record: latest },
    reviews,
  };
}
let n = 0;
const ids = () => ({ newAlertId: () => `GAL-${String(++n).padStart(16, '0')}`, newEventId: () => `GAH-${String(++n).padStart(16, '0')}` });
const store = new Map();
/** Apply a reconciliation to an in-memory store (as the SQLite ops would). */
function apply(plan) {
  for (const i of plan.inserts) store.set(i.correlationKey, i.alert);
  for (const u of plan.updates) for (const [k, v] of store) if (v.alertId === u.alertId) store.set(k, u.next);
}
function run(snapshots, at, runId, existing) {
  const ev = evaluateConditions(snapshots);
  return { ev, plan: reconcileAlerts({ ...ev, existing: [...existing.entries()].map(([correlationKey, alert]) => ({ correlationKey, alert })), at, evaluationId: runId, ...ids() }) };
}
const rulesOf = (ev) => ev.conditions.map((c) => c.ruleId).sort();

test('risk rules: BLOCKED → critical, REVIEW_REQUIRED → warning, eligible → none; no assessment → informational only (no fabricated decision)', () => {
  const blocked = evaluateConditions([snap({ latest: A(1, 'BLOCKED') })]);
  assert.deepEqual(rulesOf(blocked), ['GMR-RISK-001']);
  const c = blocked.conditions[0];
  assert.equal(c.severity, 'CRITICAL'); assert.equal(c.sourceRecordId, A(1).eventId); assert.equal(c.context.policyVersion, 'demo-v1'); assert.equal(c.context.decision, 'BLOCKED'); assert.equal(c.context.authorizationStatus, 'UNKNOWN');
  assert.match(c.description, /does not change this decision/);
  assert.deepEqual(rulesOf(evaluateConditions([snap({ latest: A(1, 'REVIEW_REQUIRED') })])), ['GMR-RISK-002']);
  assert.deepEqual(rulesOf(evaluateConditions([snap({ latest: A(1, 'ELIGIBLE_FOR_APPROVAL') })])), []);
  const none = evaluateConditions([snap({ latest: null })]);
  assert.deepEqual(rulesOf(none), ['GMR-COV-001']);
  assert.equal(none.conditions[0].severity, 'INFO'); assert.equal(none.conditions[0].context.decision, undefined, 'no decision invented');
  assert.deepEqual(rulesOf(evaluateConditions([snap({ latest: null, reviews: { available: true, total: 0, open: [] } })])), ['GMR-COV-001', 'GMR-COV-002']);
});

test('control mapping: older assessment / none recorded → alert; current mapping → no alert', () => {
  const latest = A(2, 'REVIEW_REQUIRED');
  const older = { eventId: A(1).eventId, policyVersion: 'demo-v1', decision: 'BLOCKED', recordedAt: A(1).recordedAt };
  const current = { eventId: latest.eventId, policyVersion: 'demo-v1', decision: 'REVIEW_REQUIRED', recordedAt: latest.recordedAt };
  const ev = evaluateConditions([snap({ latest, mappings: [mapping('CMP-00000000000000A1', older), mapping('CMP-00000000000000A2', current), mapping('CMP-00000000000000A3', null)] })]);
  const m = ev.conditions.filter((x) => x.ruleId === 'GMR-CTRL-001');
  assert.deepEqual(m.map((x) => x.sourceRecordId).sort(), ['CMP-00000000000000A1', 'CMP-00000000000000A3']);
  const a1 = m.find((x) => x.sourceRecordId === 'CMP-00000000000000A1');
  assert.equal(a1.context.linkedAssessment.eventId, older.eventId); assert.equal(a1.context.latestAssessment.eventId, latest.eventId); assert.equal(a1.context.implementationStatus, 'IN_PROGRESS');
  assert.match(a1.description, /not declared ineffective/);
});

test('evidence integrity: recorded MISMATCH / ARTIFACT_MISSING → high alert; MATCHED, unchecked or withdrawn → none', () => {
  const ev = evaluateConditions([snap({ latest: A(1, 'ELIGIBLE_FOR_APPROVAL'), ev: [evidence('EVD-00000000000000A1'), evidence('EVD-00000000000000A2'), evidence('EVD-00000000000000A3'), evidence('EVD-00000000000000A4', 'WITHDRAWN'), evidence('EVD-00000000000000A5')],
    integrity: [['EVD-00000000000000A1', { eventId: 'EVE-1', result: 'MISMATCH', checkedAt: AT1 }], ['EVD-00000000000000A2', { eventId: 'EVE-2', result: 'MATCHED', checkedAt: AT1 }],
      ['EVD-00000000000000A4', { eventId: 'EVE-4', result: 'MISMATCH', checkedAt: AT1 }], ['EVD-00000000000000A5', { eventId: 'EVE-5', result: 'ARTIFACT_MISSING', checkedAt: AT1 }]] })]);
  const e = ev.conditions.filter((x) => x.ruleId === 'GMR-EVID-001');
  assert.deepEqual(e.map((x) => x.sourceRecordId).sort(), ['EVD-00000000000000A1', 'EVD-00000000000000A5']);
  assert.ok(e.every((x) => x.severity === 'HIGH'));
  assert.match(e[0].description, /does not by itself establish tampering/);
});

test('governance reviews: changed baseline context and Changes Requested → alerts; current baseline → none', () => {
  const latest = A(1, 'REVIEW_REQUIRED');
  const s0 = snap({ latest });
  const baselineCtx = buildReviewContext(s0.registry, latest);
  const review = (status, rev = 3) => ({ reviewId: 'GRV-00000000000000A1', title: 'Initial review', status, revision: rev, originalBaselineId: 'GRB-00000000000000A1', currentBaselineId: 'GRB-00000000000000A1' });
  const baseline = { baselineId: 'GRB-00000000000000A1', capturedAt: AT1, context: baselineCtx };
  const findings = [{ findingId: 'GRF-00000000000000A1', category: 'EVIDENCE_GAP', priority: 'HIGH', status: 'OPEN', description: 'Validation report missing' }];
  const current = evaluateConditions([snap({ latest, reviews: { available: true, total: 1, open: [{ review: review('IN_REVIEW'), baseline, findings: [] }] } })]);
  assert.deepEqual(rulesOf(current).filter((r) => r.startsWith('GMR-REVW')), []);
  const changed = evaluateConditions([snap({ latest: A(2, 'BLOCKED'), reviews: { available: true, total: 1, open: [{ review: review('CHANGES_REQUESTED'), baseline, findings }] } })]);
  const rv = changed.conditions.filter((x) => x.ruleId.startsWith('GMR-REVW'));
  assert.deepEqual(rv.map((x) => x.ruleId).sort(), ['GMR-REVW-001', 'GMR-REVW-002']);
  const ctx = rv.find((x) => x.ruleId === 'GMR-REVW-001').context;
  assert.equal(ctx.baselineId, 'GRB-00000000000000A1'); assert.equal(ctx.changes[0].kind, 'ASSESSMENT_CHANGED');
  const cr = rv.find((x) => x.ruleId === 'GMR-REVW-002');
  assert.equal(cr.context.openFindingCount, 1); assert.equal(cr.context.findings[0].findingId, 'GRF-00000000000000A1'); assert.match(cr.description, /not verified compliance failures/);
});

test('reconcile: detect, idempotent repeat (no events, timestamps kept), source change keeps correlation, clear, recurrence', () => {
  store.clear();
  const s1 = [snap({ latest: A(1, 'BLOCKED') })];
  const r1 = run(s1, AT1, RUN1, store);
  assert.equal(r1.plan.inserts.length, 1); assert.equal(r1.plan.summary.newAlerts, 1);
  assert.ok(isAlertRecord(r1.plan.inserts[0].alert)); assert.ok(isAlertEventRecord(r1.plan.inserts[0].event)); assert.equal(r1.plan.inserts[0].event.eventType, 'DETECTED');
  apply(r1.plan);
  const alertId = r1.plan.inserts[0].alert.alertId;

  const r2 = run(s1, AT2, RUN2, store);
  assert.equal(r2.plan.inserts.length, 0); assert.ok(r2.plan.updates.every((u) => u.event === null)); assert.equal(r2.plan.summary.existingActive, 1);
  apply(r2.plan);
  const after2 = [...store.values()][0];
  assert.equal(after2.firstDetectedAt, AT1); assert.equal(after2.revision, 1); assert.equal(after2.lastEvaluatedAt, AT2);

  // A newer BLOCKED assessment: same alert (correlation by system + rule), source change recorded.
  const r3 = run([snap({ latest: A(2, 'BLOCKED') })], AT2, RUN2, store);
  assert.equal(r3.plan.inserts.length, 0);
  const u3 = r3.plan.updates.find((u) => u.event);
  assert.equal(u3.alertId, alertId); assert.equal(u3.event.eventType, 'SOURCE_CHANGED'); assert.equal(u3.next.sourceRecordId, A(2).eventId); assert.equal(u3.next.firstDetectedAt, AT1);
  apply(r3.plan);

  // Acknowledged then remediated at the source → cleared by evaluation (acknowledgment never cleared it).
  for (const [k, v] of store) store.set(k, { ...v, acknowledgment: 'ACKNOWLEDGED', acknowledgedAt: AT2, acknowledgmentNote: 'Investigating', revision: v.revision + 1 });
  const r4 = run([snap({ latest: A(3, 'REVIEW_REQUIRED') })], AT3, RUN3, store);
  const cleared = r4.plan.updates.find((u) => u.alertId === alertId);
  assert.equal(cleared.event.eventType, 'CLEARED'); assert.equal(cleared.next.conditionState, 'CLEARED'); assert.equal(cleared.next.evaluationResult, 'CONDITION_ABSENT'); assert.ok(isAlertRecord(cleared.next));
  assert.equal(r4.plan.inserts.length, 1, 'the new REVIEW_REQUIRED alert'); assert.equal(r4.plan.summary.clearedAlerts, 1);
  apply(r4.plan);

  // Recurrence re-activates the SAME record; acknowledgment applies to the earlier occurrence only.
  const r5 = run([snap({ latest: A(4, 'BLOCKED') })], '2026-12-01T13:00:00.000Z', 'GER-0000000000000004', store);
  const rec = r5.plan.updates.find((u) => u.alertId === alertId);
  assert.equal(rec.event.eventType, 'RECURRED'); assert.equal(rec.next.occurrence, 2); assert.equal(rec.next.acknowledgment, 'UNACKNOWLEDGED'); assert.equal(rec.next.firstDetectedAt, AT1);
  assert.equal(r5.plan.inserts.filter((i) => i.alert.ruleId === 'GMR-RISK-001').length, 0, 'no duplicate alert');
});

test('unavailable sources never clear: assessment history down, registry unreadable, reviews unreadable, system missing', () => {
  store.clear();
  const s = [snap({ latest: A(1, 'BLOCKED'), mappings: [mapping('CMP-00000000000000A1', null)], ev: [evidence('EVD-00000000000000A1')], integrity: [['EVD-00000000000000A1', { eventId: 'E1', result: 'MISMATCH', checkedAt: AT1 }]] })];
  const r1 = run(s, AT1, RUN1, store); apply(r1.plan);
  assert.deepEqual([...store.values()].map((a) => a.ruleId).sort(), ['GMR-CTRL-001', 'GMR-EVID-001', 'GMR-RISK-001']);

  const down = run([snap({ assessmentAvailable: false, mappings: [], ev: [] , unreadable: 1 })], AT2, RUN2, store);
  assert.equal(down.plan.summary.clearedAlerts, 0);
  assert.ok(down.plan.updates.filter((u) => u.event).every((u) => u.event.eventType === 'EVALUATION_UNAVAILABLE' && u.next.conditionState === 'ACTIVE' && u.next.evaluationResult === 'SOURCE_UNAVAILABLE'));
  assert.equal(down.plan.summary.unavailableAlerts, 3);
  assert.ok(down.ev.ruleResults.find((r) => r.ruleId === 'GMR-RISK-001').status === 'SOURCE_UNAVAILABLE');
  apply(down.plan);
  // Repeated unavailability adds no further events; restoration is recorded once.
  assert.ok(run([snap({ assessmentAvailable: false, unreadable: 1 })], AT2, RUN2, store).plan.updates.every((u) => u.event === null));
  const back = run(s, AT3, RUN3, store);
  assert.deepEqual(back.plan.updates.map((u) => u.event?.eventType).sort(), ['EVALUATION_RESTORED', 'EVALUATION_RESTORED', 'EVALUATION_RESTORED']);
  apply(back.plan);
  // A system absent from the snapshot (registry unreadable) is not evaluated at all → not cleared.
  const gone = run([], AT3, RUN3, store);
  assert.equal(gone.plan.summary.clearedAlerts, 0); assert.equal(gone.plan.summary.unavailableAlerts, 3);
  // Reviews unreadable → review rules unavailable.
  assert.equal(evaluateConditions([snap({ latest: A(1, 'BLOCKED'), reviews: { available: false, total: 0, open: [] } })]).ruleResults.find((r) => r.ruleId === 'GMR-REVW-002').status, 'SOURCE_UNAVAILABLE');
});

test('retired systems: recorded-condition rules still evaluated, informational gap rules not raised', () => {
  const ev = evaluateConditions([snap({ latest: null, rec: { lifecycleStage: 'RETIRED' }, reviews: { available: true, total: 0, open: [] } })]);
  assert.deepEqual(rulesOf(ev), []);
  assert.deepEqual(rulesOf(evaluateConditions([snap({ latest: A(1, 'BLOCKED'), rec: { lifecycleStage: 'RETIRED' } })])), ['GMR-RISK-001']);
});
