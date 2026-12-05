import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createDriftMonitoringService } from '../server/application/driftMonitoringService.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';

// QUICKWIN-17 — drift monitoring persistence against a real registry SQLite file: migration of a QUICKWIN-16
// alerts table without losing a row or history event, retention triggers, database-level refusal of results
// whose score and outcome disagree, idempotent replay, stale revisions, baseline invalidation on schema
// change, and recovery of every record after close/reopen.

const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const now = () => new Date((clock += 1000));
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');

function setup(path) {
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500 });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now });
  const monitoring = createGovernanceMonitoringService({ store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const drift = createDriftMonitoringService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onWindowEvaluated: () => { const o = monitoring.evaluate('MANUAL'); return { triggered: o.ok }; } });
  return { store, registry, monitoring, drift };
}
const register = (registry) => { const r = registry.register({ name: 'Credit Pre-Screen ' + randomUUID().slice(0, 6), purpose: 'Synthetic pre-screening model for drift tests', owner: 'ML Ops', systemType: 'ML', domain: 'Lending', lifecycleStage: 'PRODUCTION', submissionKey: randomUUID() }); assert.equal(r.ok, true); return r.record; };
const configure = (drift, id) => { const o = drift.createConfiguration(id, { modelName: 'Credit Pre-Screen', modelVersion: '2.1.0', purpose: 'Monitor synthetic credit model drift', features: DEMO_FEATURES, submissionKey: randomUUID() }); assert.equal(o.ok, true, JSON.stringify(o)); return o.configuration; };
const baseline = (drift, id, c, rows = 400) => drift.recordBaseline(id, { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, modelVersion: c.modelVersion, sourceName: 'reference.csv', dataset: syntheticCsv({ rows, seed: 1, profile: 'reference' }), submissionKey: randomUUID() });
const windowOf = (drift, id, c, bid, profile, rows, seed, start, key = randomUUID()) => drift.submitWindow(id, { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, baselineId: bid, modelVersion: c.modelVersion,
  windowStart: `2026-11-${start}T00:00:00Z`, windowEnd: `2026-11-${String(Number(start) + 6).padStart(2, '0')}T00:00:00Z`, sourceName: 'window.csv', dataset: syntheticCsv({ rows, seed, profile }), submissionKey: key });

test('QUICKWIN-16 alerts table is rebuilt for drift categories without changing any alert row or history event', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  assert.equal(a.monitoring.evaluate('MANUAL').run.newAlerts, 2); // coverage alerts on real stored records
  const alert = a.store.listAlerts().alerts[0];
  assert.equal(a.monitoring.acknowledge(alert.alertId, { note: 'Seen before the QW17 upgrade', expectedRevision: alert.revision, submissionKey: randomUUID() }).ok, true);
  a.store.close();
  // Recreate the exact QUICKWIN-16 table definition (CHECK lists without MODEL_DRIFT / DRIFT_EVALUATION), keeping every row.
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const qw16 = ddl.replace(",'MODEL_DRIFT'", '').replace(",'DRIFT_EVALUATION'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v16');
  assert.notEqual(qw16, ddl);
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw16}; INSERT INTO governance_alerts_v16 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v16 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq); COMMIT;`);
  assert.doesNotMatch(String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql), /MODEL_DRIFT/);
  const alertsBefore = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq');
  const eventsBefore = raw(path, 'SELECT * FROM governance_alert_events ORDER BY seq');
  const maxSeq = Math.max(...alertsBefore.map((r) => r.seq));

  const b = setup(path); // QUICKWIN-17 store opens the QUICKWIN-16 database
  assert.equal(b.store.status().available, true);
  assert.match(String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql), /'MODEL_DRIFT'/);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), alertsBefore, 'every alert row, id, revision, acknowledgment and seq preserved');
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alert_events ORDER BY seq'), eventsBefore, 'alert history untouched');
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  assert.ok(raw(path, "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = 'governance_alerts_no_delete'").length === 1, 'retention trigger restored');
  // Drift alerts can now be stored, and new rows continue the sequence.
  const c = configure(b.drift, sys.id);
  const bl = baseline(b.drift, sys.id, c); assert.equal(bl.ok, true);
  const w = windowOf(b.drift, sys.id, c, bl.baseline.baselineId, 'shifted', 300, 7, '01');
  assert.equal(w.ok, true); assert.equal(w.monitoring.triggered, true);
  const drift = raw(path, "SELECT seq, category FROM governance_alerts WHERE category = 'MODEL_DRIFT'");
  assert.ok(drift.length >= 4); assert.ok(drift.every((r) => r.seq > maxSeq));
  b.store.close();
  // Reopening a migrated database does nothing further.
  const c2 = setup(path);
  assert.deepEqual(raw(path, 'SELECT COUNT(*) AS n FROM governance_alerts')[0].n, alertsBefore.length + drift.length);
  c2.store.close();
});

test('baselines, windows and results persist across reopen; individual rows are never stored', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = configure(a.drift, sys.id);
  const bl = baseline(a.drift, sys.id, c);
  const w = windowOf(a.drift, sys.id, c, bl.baseline.baselineId, 'shifted', 300, 7, '01');
  a.store.close();
  const b = setup(path);
  const detail = b.drift.evaluationDetail(sys.id, w.evaluation.evaluationId);
  assert.equal(detail.ok, true);
  assert.deepEqual(detail.evaluation.results, w.evaluation.results, 'scores and per-bin detail recovered exactly');
  assert.equal(b.drift.listConfigurations(sys.id).configurations[0].activeBaselineId, bl.baseline.baselineId);
  // No table holds raw dataset rows: the synthetic record references and raw values never appear in the database.
  const dump = raw(path, 'SELECT profile AS t FROM drift_baseline_distributions UNION ALL SELECT detail FROM drift_feature_results').map((r) => r.t).join('\n');
  assert.doesNotMatch(dump, /SYN-\d{5}/);
  assert.deepEqual(raw(path, 'SELECT ignored_columns FROM drift_reference_baselines')[0], { ignored_columns: '["record_ref"]' });
  b.store.close();
});

test('retention triggers and CHECKs: no edit or delete of history; a score that contradicts its outcome is refused by the database', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = configure(a.drift, sys.id);
  const bl = baseline(a.drift, sys.id, c);
  windowOf(a.drift, sys.id, c, bl.baseline.baselineId, 'stable', 300, 9, '01');
  a.store.close();
  for (const sql of ["UPDATE drift_feature_results SET score = 0", 'DELETE FROM drift_feature_results', "UPDATE drift_reference_baselines SET row_count = 1", 'DELETE FROM drift_reference_baselines',
    "UPDATE drift_monitoring_windows SET overall_status = 'NO_DRIFT_DETECTED'", 'DELETE FROM drift_monitoring_configuration_revisions', 'DELETE FROM drift_monitoring_configurations', 'DELETE FROM drift_baseline_distributions']) {
    assert.throws(() => exec(path, sql), /retained|FOREIGN KEY/, sql);
  }
  const r = raw(path, 'SELECT * FROM drift_feature_results LIMIT 1')[0];
  const forge = (score, outcome, reason = null) => exec(path, `INSERT INTO drift_feature_results (evaluation_id, window_id, system_id, configuration_id, configuration_revision, baseline_id, feature_name, feature_type, metric_id, metric_version, reference_count, current_count,
    reference_missing_rate, current_missing_rate, score, threshold, outcome, reason, detail, evaluated_at) VALUES ('${r.evaluation_id}', '${r.window_id}', '${r.system_id}', '${r.configuration_id}', 1, '${r.baseline_id}', 'forged', 'NUMERIC', 'PSI', 'x', 1, 1, 0, 0,
    ${score}, 0.2, '${outcome}', ${reason ? `'${reason}'` : 'NULL'}, '{}', '2026-12-01T00:00:00.000Z')`);
  assert.throws(() => forge(0.05, 'DRIFT_THRESHOLD_EXCEEDED'), /CHECK/);
  assert.throws(() => forge(0.9, 'NO_DRIFT_DETECTED'), /CHECK/);
  assert.throws(() => forge(0.9, 'INSUFFICIENT_DATA', 'x'), /CHECK/);
  assert.throws(() => forge('NULL', 'NO_DRIFT_DETECTED'), /CHECK/);
});

test('replay, duplicate windows, stale revisions and baseline invalidation on a schema change', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const { store, registry, drift } = setup(path);
  const sys = register(registry);
  const c = configure(drift, sys.id);
  const bl = baseline(drift, sys.id, c);
  const key = randomUUID();
  const w1 = windowOf(drift, sys.id, c, bl.baseline.baselineId, 'stable', 200, 5, '01', key);
  const replay = windowOf(drift, sys.id, c, bl.baseline.baselineId, 'stable', 200, 5, '01', key);
  assert.equal(replay.replayed, true); assert.equal(replay.evaluation.evaluationId, w1.evaluation.evaluationId);
  const conflict = windowOf(drift, sys.id, c, bl.baseline.baselineId, 'stable', 200, 6, '01', key);
  assert.equal(conflict.error.code, 'DRIFT_MONITORING_SUBMISSION_CONFLICT');
  const dup = windowOf(drift, sys.id, c, bl.baseline.baselineId, 'stable', 200, 5, '01');
  assert.equal(dup.error.code, 'DRIFT_MONITORING_DUPLICATE_WINDOW'); assert.equal(dup.evaluationId, w1.evaluation.evaluationId);
  // Threshold change: new revision, baseline kept.
  const t = drift.updateConfiguration(sys.id, c.configurationId, { thresholds: { psi: 0.25, jsd: 0.1, missingRateShift: 0.1 }, expectedRevision: 1, changeReason: 'Calibrated PSI', submissionKey: randomUUID() });
  assert.equal(t.ok, true); assert.equal(t.configuration.revision, 2); assert.equal(t.configuration.activeBaselineId, bl.baseline.baselineId);
  assert.equal(drift.updateConfiguration(sys.id, c.configurationId, { purpose: 'Changed again for staleness', expectedRevision: 1, changeReason: 'Stale', submissionKey: randomUUID() }).error.code, 'DRIFT_MONITORING_STALE_REVISION');
  // Model version change: baseline no longer active (kept), earlier results keep revision 1 provenance.
  const v = drift.updateConfiguration(sys.id, c.configurationId, { modelVersion: '2.2.0', expectedRevision: 2, changeReason: 'New model version', submissionKey: randomUUID() });
  assert.equal(v.configuration.activeBaselineId, null);
  const old = windowOf(drift, sys.id, { ...c, revision: 3, modelVersion: '2.2.0' }, bl.baseline.baselineId, 'stable', 200, 8, '08');
  assert.equal(old.error.code, 'DRIFT_MONITORING_NO_ACTIVE_BASELINE');
  assert.equal(drift.listBaselines(sys.id).baselines.length, 1, 'earlier baseline retained');
  assert.equal(drift.evaluationDetail(sys.id, w1.evaluation.evaluationId).evaluation.configurationRevision, 1);
  assert.equal(drift.configurationDetail(sys.id, c.configurationId).revisions.length, 3);
  store.close();
});
