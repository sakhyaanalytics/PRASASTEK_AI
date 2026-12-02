import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { ALERT_ERROR_CATALOG as E, MONITORING_RULES } from '../server/contracts/governanceAlertContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-16 — governance alert persistence and the monitoring service against a real registry SQLite
// database: atomic evaluation, no duplicate alerts or history on repeat, acknowledgment (replay, stale,
// already-acknowledged, cleared), cross-database re-check, failure reporting, overlap refusal, coalesced
// scheduled runs, retention triggers, versioned rules and persistence across close/reopen.

const open = (file) => createSqliteSystemRegistryStore({ filePath: file, capacity: 500 });
const reg = (over = {}) => ({ name: 'Claims Triage Model', purpose: 'Prioritises synthetic insurance claims', owner: 'Claims Operations', systemType: 'ML', domain: 'Insurance', lifecycleStage: 'DEVELOPMENT', ...over });
const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const A = (systemId, n, decision) => ({ eventId: `gae_00000000-0000-4000-8000-00000000000${n}`, aiSystemId: systemId, decision, policyVersion: 'demo-v1', recordedAt: `2026-12-01T0${n}:00:00.000Z`, facts: { authorizationStatus: 'UNKNOWN' } });
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const now = () => new Date((clock += 1000));

function setup(file) {
  const env = file ? null : tempRegistryEnv();
  const path = file ?? env.AI_SYSTEM_REGISTRY_PATH;
  const store = open(path);
  const latest = new Map();
  const ctl = { unavailable: false, onRead: null, reads: 0 };
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now });
  const service = createGovernanceMonitoringService({
    store, resolveSystem: (id) => registry.resolve(id), systemLimit: 500, generateUuid: randomUUID, now,
    latestAssessments: () => { ctl.reads++; ctl.onRead?.(); return ctl.unavailable ? { ok: false } : { ok: true, bySystem: new Map(latest) }; },
  });
  return { path, store, latest, ctl, registry, service };
}
const register = (registry, over) => { const r = registry.register({ ...reg(over), submissionKey: randomUUID() }); assert.equal(r.ok, true); return r.record; };
const params = (s = '') => new URLSearchParams(s);
const ack = (service, a, note = 'Seen; following up with the owner', key = randomUUID()) => service.acknowledge(a.alertId, { note, expectedRevision: a.revision, submissionKey: key });

test('evaluation persists alerts, run summary and history atomically; repeats add nothing; survives reopen', () => {
  const { path, store, latest, registry, service } = setup();
  const sys = register(registry);
  latest.set(sys.id, A(sys.id, 1, 'BLOCKED'));
  const r1 = service.evaluate('MANUAL');
  assert.equal(r1.ok, true); assert.equal(r1.run.outcome, 'COMPLETED'); assert.equal(r1.run.newAlerts, 2, 'BLOCKED + no review (informational)');
  assert.equal(r1.run.ruleResults.length, MONITORING_RULES.length);
  const list = service.list(params());
  const blocked = list.alerts.find((a) => a.ruleId === 'GMR-RISK-001');
  assert.equal(blocked.status, 'OPEN'); assert.equal(blocked.severity, 'CRITICAL'); assert.equal(blocked.sourceLink.section, 'assessment');
  const before = raw(path, 'SELECT COUNT(*) AS n FROM governance_alert_events')[0].n;
  for (let i = 0; i < 3; i++) { const r = service.evaluate('MANUAL'); assert.equal(r.run.newAlerts, 0); assert.equal(r.run.existingActive, 2); }
  assert.equal(raw(path, 'SELECT COUNT(*) AS n FROM governance_alert_events')[0].n, before, 'no duplicate history');
  assert.equal(raw(path, 'SELECT COUNT(*) AS n FROM governance_alerts')[0].n, 2, 'no duplicate alerts');
  const again = service.detail(blocked.alertId, params());
  assert.equal(again.alert.firstDetectedAt, blocked.firstDetectedAt); assert.equal(again.alert.revision, 1);
  store.close();
  const reopened = setup(path);
  const l2 = reopened.service.list(params());
  assert.equal(l2.counts.active, 2); assert.equal(l2.alerts.find((a) => a.ruleId === 'GMR-RISK-001').alertId, blocked.alertId);
  assert.ok(reopened.service.latest().latest.runId);
  reopened.store.close();
});

test('acknowledgment: note recorded, condition stays ACTIVE; replay, conflict, already-acknowledged, stale, unknown, cleared', () => {
  const { store, latest, registry, service } = setup();
  const sys = register(registry);
  latest.set(sys.id, A(sys.id, 1, 'BLOCKED'));
  service.evaluate('MANUAL');
  const a = service.list(params('ruleId=GMR-RISK-001')).alerts[0];
  const key = randomUUID();
  const r = ack(service, a, 'Escalated to the credit model owner', key);
  assert.equal(r.ok, true); assert.equal(r.status, 201);
  assert.equal(r.alert.status, 'ACKNOWLEDGED'); assert.equal(r.alert.conditionState, 'ACTIVE'); assert.equal(r.alert.evaluationResult, 'CONDITION_PRESENT');
  assert.equal(r.alert.acknowledgmentNote, 'Escalated to the credit model owner'); assert.equal(r.alert.acknowledgedBy, null); assert.equal(r.alert.actorVerification, 'unverified');
  assert.equal(r.event.eventType, 'ACKNOWLEDGED'); assert.equal(r.event.evaluationId, null);
  const replay = ack(service, a, 'Escalated to the credit model owner', key);
  assert.equal(replay.ok, true); assert.equal(replay.status, 200); assert.equal(replay.replayed, true); assert.equal(replay.event.eventId, r.event.eventId);
  assert.equal(ack(service, a, 'A different note with the same key', key).error, E.SUBMISSION_CONFLICT);
  assert.equal(ack(service, r.alert).error, E.ALREADY_ACKNOWLEDGED);
  const info = service.list(params('ruleId=GMR-COV-002')).alerts[0];
  assert.equal(service.acknowledge(info.alertId, { note: 'Stale revision attempt here', expectedRevision: info.revision + 5, submissionKey: randomUUID() }).error, E.STALE_REVISION);
  assert.equal(service.acknowledge('GAL-FFFFFFFFFFFFFFFF', { note: 'Unknown alert attempt', expectedRevision: 1, submissionKey: randomUUID() }).error, E.NOT_FOUND);
  assert.equal(service.acknowledge('not-an-id', { note: 'Invalid id attempt', expectedRevision: 1, submissionKey: randomUUID() }).error, E.INVALID_ALERT_ID);
  // Acknowledgment is not remediation: evaluation keeps the alert active until the source changes.
  service.evaluate('MANUAL');
  assert.equal(service.detail(a.alertId, params()).alert.status, 'ACKNOWLEDGED');
  latest.set(sys.id, A(sys.id, 2, 'ELIGIBLE_FOR_APPROVAL'));
  const cleared = service.evaluate('MANUAL');
  assert.equal(cleared.run.clearedAlerts, 1);
  const d = service.detail(a.alertId, params());
  assert.equal(d.alert.status, 'CLEARED'); assert.match(d.alert.clearReason, /no longer present/);
  assert.deepEqual(d.events.map((e) => e.eventType), ['CLEARED', 'ACKNOWLEDGED', 'DETECTED']);
  assert.equal(ack(service, d.alert).error, E.ALERT_CLEARED);
  store.close();
});

test('source unavailable: alerts are kept (not cleared), run is PARTIAL and says why; restoration recorded once', () => {
  const { store, latest, ctl, registry, service } = setup();
  const sys = register(registry);
  latest.set(sys.id, A(sys.id, 1, 'REVIEW_REQUIRED'));
  service.evaluate('MANUAL');
  ctl.unavailable = true;
  latest.clear();
  const r = service.evaluate('MANUAL');
  assert.equal(r.ok, true); assert.equal(r.run.outcome, 'PARTIAL'); assert.equal(r.run.clearedAlerts, 0); assert.equal(r.run.unavailableAlerts, 1);
  assert.match(r.run.errors[0], /could not be read/);
  const a = service.list(params('ruleId=GMR-RISK-002')).alerts[0];
  assert.equal(a.conditionState, 'ACTIVE'); assert.equal(a.evaluationResult, 'SOURCE_UNAVAILABLE');
  assert.equal(service.latest().health, 'PARTIAL');
  ctl.unavailable = false; latest.set(sys.id, A(sys.id, 1, 'REVIEW_REQUIRED'));
  service.evaluate('MANUAL');
  assert.deepEqual(service.detail(a.alertId, params()).events.map((e) => e.eventType), ['EVALUATION_RESTORED', 'EVALUATION_UNAVAILABLE', 'DETECTED']);
  assert.equal(service.latest().health, 'COMPLETE');
  store.close();
});

test('cross-database re-check: assessments changing during evaluation are retried, and never evaluated inconsistently', () => {
  const { store, latest, ctl, registry, service } = setup();
  const sys = register(registry);
  latest.set(sys.id, A(sys.id, 1, 'BLOCKED'));
  let flips = 0;
  ctl.onRead = () => { if (flips < 1) { flips++; latest.set(sys.id, A(sys.id, 2, 'BLOCKED')); } };
  const r = service.evaluate('MANUAL');
  assert.equal(r.ok, true); assert.equal(r.run.outcome, 'COMPLETED', 'a single change is retried');
  assert.equal(service.list(params('ruleId=GMR-RISK-001')).alerts[0].sourceRecordId, A(sys.id, 2).eventId);
  let n = 3;
  ctl.onRead = () => { latest.set(sys.id, A(sys.id, (n++ % 7) + 1, 'BLOCKED')); };
  const unstable = service.evaluate('MANUAL');
  assert.equal(unstable.run.outcome, 'PARTIAL'); assert.match(unstable.run.errors.join(' '), /changed while being evaluated/);
  assert.equal(unstable.run.clearedAlerts, 0);
  store.close();
});

test('failures are reported, never shown as healthy; overlapping evaluations refused', () => {
  const { store, latest, ctl, registry, service } = setup();
  const sys = register(registry);
  latest.set(sys.id, A(sys.id, 1, 'BLOCKED'));
  let inner = null;
  ctl.onRead = () => { if (!inner) inner = service.evaluate('SCHEDULED'); };
  assert.equal(service.evaluate('MANUAL').ok, true);
  assert.equal(inner.ok, false); assert.equal(inner.error, E.EVALUATION_IN_PROGRESS);
  ctl.onRead = null;
  store.close();
  const failed = service.evaluate('MANUAL');
  assert.equal(failed.ok, false); assert.equal(failed.error, E.EVALUATION_FAILED);
  const l = service.latest();
  assert.equal(l.health, 'FAILED'); assert.match(l.lastFailure.message, /unavailable/); assert.equal(l.storageAvailable, false);
  assert.equal(service.list(params()).error, E.UNAVAILABLE);
});

test('scheduled runs without changes coalesce into one run row; manual runs and changes are recorded individually', () => {
  const { path, store, latest, registry, service } = setup();
  const sys = register(registry);
  latest.set(sys.id, A(sys.id, 1, 'BLOCKED'));
  service.evaluate('STARTUP');
  const runs0 = raw(path, 'SELECT COUNT(*) AS n FROM governance_monitoring_runs')[0].n;
  const events0 = raw(path, 'SELECT COUNT(*) AS n FROM governance_alert_events')[0].n;
  const s1 = service.evaluate('SCHEDULED');
  const s2 = service.evaluate('SCHEDULED');
  const s3 = service.evaluate('SCHEDULED');
  assert.equal(s1.coalesced, false, 'the first scheduled run after a startup run opens its own row');
  assert.equal(s2.coalesced, true); assert.equal(s3.run.runId, s1.run.runId); assert.equal(s3.run.repeatCount, 3); assert.ok(s3.run.lastRepeatedAt);
  assert.equal(raw(path, 'SELECT COUNT(*) AS n FROM governance_monitoring_runs')[0].n, runs0 + 1);
  assert.equal(raw(path, 'SELECT COUNT(*) AS n FROM governance_alert_events')[0].n, events0, 'no history rewritten');
  latest.set(sys.id, A(sys.id, 2, 'REVIEW_REQUIRED'));
  const changed = service.evaluate('SCHEDULED');
  assert.equal(changed.coalesced, false); assert.notEqual(changed.run.runId, s3.run.runId);
  store.close();
});

test('retention triggers, versioned rule rows, unique correlation; fixtures and unknown systems refused', () => {
  const { path, store, latest, registry, service } = setup();
  const sys = register(registry);
  latest.set(sys.id, A(sys.id, 1, 'BLOCKED'));
  service.evaluate('MANUAL');
  const db = new DatabaseSync(path);
  try {
    assert.throws(() => db.exec('DELETE FROM governance_alerts'), /retained/);
    assert.throws(() => db.exec("UPDATE governance_alert_events SET note = 'x'"), /retained unchanged/);
    assert.throws(() => db.exec('DELETE FROM governance_alert_events'), /retained unchanged/);
    assert.throws(() => db.exec("UPDATE governance_monitoring_rules SET definition = '{}'"), /retained unchanged/);
    assert.throws(() => db.exec('DELETE FROM governance_monitoring_runs'), /retained/);
    const row = db.prepare('SELECT * FROM governance_alerts LIMIT 1').get();
    assert.throws(() => db.prepare('INSERT INTO governance_alerts (alert_id, correlation_key, system_id, rule_id, rule_version, severity, category, source_type, source_record_id, source_revision, title, description, context, condition_state, acknowledgment, actor_verification, evaluation_result, first_detected_at, occurrence, occurrence_detected_at, last_evaluated_at, last_evaluation_id, updated_at, revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('GAL-FFFFFFFFFFFFFFFF', row.correlation_key, row.system_id, row.rule_id, row.rule_version, row.severity, row.category, row.source_type, row.source_record_id, row.source_revision, row.title, row.description, row.context, 'ACTIVE', 'UNACKNOWLEDGED', 'unverified', 'CONDITION_PRESENT', row.first_detected_at, 1, row.first_detected_at, row.last_evaluated_at, row.last_evaluation_id, row.updated_at, 1), /UNIQUE/);
    assert.throws(() => db.exec("UPDATE governance_alerts SET acknowledged_by = 'alice'"), /CHECK/);
    const rules = db.prepare('SELECT rule_id, rule_version FROM governance_monitoring_rules ORDER BY rule_id').all();
    assert.equal(rules.length, MONITORING_RULES.length);
  } finally { db.close(); }
  assert.equal(service.systemAlerts('AI-001').error, E.FIXTURE_NOT_MONITORED);
  assert.equal(service.systemAlerts('AIS-FFFFFFFFFFFF').error, E.SYSTEM_NOT_FOUND);
  assert.equal(service.systemAlerts(sys.id).alerts.every((a) => a.systemId === sys.id), true);
  store.close();
});
