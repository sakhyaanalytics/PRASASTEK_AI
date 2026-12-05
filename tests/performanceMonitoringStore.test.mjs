import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { createGovernanceAlertOps, rebuildAlertTableIfNeeded } from '../server/adapters/sqliteGovernanceAlertOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createGovernanceMonitoringService } from '../server/application/governanceMonitoringService.mjs';
import { createDriftMonitoringService } from '../server/application/driftMonitoringService.mjs';
import { createPerformanceMonitoringService } from '../server/application/performanceMonitoringService.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { syntheticCsv, DEMO_FEATURES } from './helpers/driftDatasets.mjs';
import { binaryCsv, BINARY_CONFIG, REGRESSION_CONFIG, regressionCsv, REFERENCE_GROUPS, DETERIORATED_GROUPS, DISPARITY_GROUPS, INSUFFICIENT_GROUPS, RECOVERED_GROUPS } from './helpers/performanceDatasets.mjs';

// QUICKWIN-18 — performance & fairness persistence against a real registry SQLite file: QUICKWIN-17 → 18 alert
// table migration without losing a row, sequence, index, trigger or history event (and full rollback when it
// fails), missing-provider hardening (a missing drift / performance source never clears an alert), retention
// triggers and database-level refusal of inconsistent findings, idempotent replay, duplicate windows, stale
// revisions, reference invalidation, cross-system isolation, the alert lifecycle and close/reopen recovery.

const raw = (file, sql, ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (file, sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const now = () => new Date((clock += 1000));
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex');

function setup(path, { wrapStore } = {}) {
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500 });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now });
  const monitoring = createGovernanceMonitoringService({ store: wrapStore ? wrapStore(store) : store, resolveSystem: (id) => registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const after = () => { const o = monitoring.evaluate('MANUAL'); return o.ok ? { triggered: true, run: o.run } : { triggered: false }; };
  const drift = createDriftMonitoringService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onWindowEvaluated: after });
  const perf = createPerformanceMonitoringService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, generateUuid: randomUUID, now, onEvaluationRecorded: after });
  return { store, registry, monitoring, drift, perf };
}
const register = (registry, name = 'Pre-Approval ' + randomUUID().slice(0, 6)) => { const r = registry.register({ name, purpose: 'Synthetic loan pre-approval model for QW18 tests', owner: 'ML Ops', systemType: 'ML', domain: 'Lending', lifecycleStage: 'PRODUCTION', submissionKey: randomUUID() }); assert.equal(r.ok, true); return r.record; };
const configure = (perf, id, cfg = BINARY_CONFIG) => { const o = perf.createConfiguration(id, { ...structuredClone(cfg), submissionKey: randomUUID() }); assert.equal(o.ok, true, JSON.stringify(o)); return o.configuration; };
const reference = (perf, id, c, dataset = binaryCsv({ groups: REFERENCE_GROUPS }), over = {}) => perf.recordReference(id, { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, modelVersion: c.modelVersion,
  periodStart: '2026-10-01T00:00:00Z', periodEnd: '2026-10-31T00:00:00Z', sourceName: 'reference.csv', dataset, submissionKey: randomUUID(), ...over });
let day = 0;
const windowOf = (perf, id, c, refId, dataset, over = {}) => { day = (day % 20) + 1; const d = String(day).padStart(2, '0'); return perf.submitWindow(id, { configurationId: c.configurationId, expectedConfigurationRevision: c.revision, referenceId: refId, modelVersion: c.modelVersion,
  periodStart: `2026-11-${d}T00:00:00Z`, periodEnd: `2026-11-${String(day + 7).padStart(2, '0')}T00:00:00Z`, sourceName: 'current.csv', dataset, submissionKey: randomUUID(), ...over }); };
const modelAlerts = (store) => store.listAlerts().alerts.filter((a) => a.category === 'MODEL_PERFORMANCE' || a.category === 'MODEL_FAIRNESS');
const keyed = (alerts) => Object.fromEntries(alerts.map((a) => [a.context.checkKey, a]));

/** Turn a freshly created database back into the exact QUICKWIN-17 shape (alerts CHECK lists, no QW18 tables / rule rows). */
function downgradeToQw17(path) {
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const qw17 = ddl.replace(",'MODEL_PERFORMANCE','MODEL_FAIRNESS'", '').replace(",'PERFORMANCE_EVALUATION'", '').replace('CREATE TABLE governance_alerts', 'CREATE TABLE governance_alerts_v17');
  assert.notEqual(qw17, ddl);
  const perfTables = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'performance_%'").map((r) => r.name);
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${qw17}; INSERT INTO governance_alerts_v17 SELECT * FROM governance_alerts; DROP TABLE governance_alerts; ALTER TABLE governance_alerts_v17 RENAME TO governance_alerts;
    CREATE INDEX governance_alerts_by_system ON governance_alerts (system_id, seq);
    CREATE TRIGGER governance_alerts_no_delete BEFORE DELETE ON governance_alerts BEGIN SELECT RAISE(ABORT, 'governance alerts are retained'); END;
    ${perfTables.map((t) => `DROP TABLE ${t};`).join(' ')}
    DROP TRIGGER governance_monitoring_rules_no_delete; DELETE FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-PERF-%' OR rule_id LIKE 'GMR-FAIR-%';
    CREATE TRIGGER governance_monitoring_rules_no_delete BEFORE DELETE ON governance_monitoring_rules BEGIN SELECT RAISE(ABORT, 'rule versions are retained unchanged'); END; COMMIT;`);
  const after = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(after, /'MODEL_DRIFT'/); assert.doesNotMatch(after, /MODEL_PERFORMANCE|PERFORMANCE_EVALUATION/);
}

test('QUICKWIN-17 database migrates: drift alerts, acknowledgments, cleared alerts, history, sequences, indexes and triggers preserved', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  // Real QUICKWIN-17 records: a drift configuration, baseline, a drifting window (alerts), an acknowledgment, a cleared alert.
  const dc = a.drift.createConfiguration(sys.id, { modelName: 'Credit Pre-Screen', modelVersion: '2.1.0', purpose: 'Monitor synthetic credit model drift', features: DEMO_FEATURES, submissionKey: randomUUID() }).configuration;
  const bl = a.drift.recordBaseline(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'reference.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() }).baseline;
  const w = (profile, start) => a.drift.submitWindow(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, baselineId: bl.baselineId, modelVersion: '2.1.0', windowStart: `2026-11-${start}T00:00:00Z`, windowEnd: `2026-11-${String(Number(start) + 6).padStart(2, '0')}T00:00:00Z`, sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: Number(start), profile }), submissionKey: randomUUID() });
  assert.equal(w('shifted', '01').ok, true);
  const drifted = a.store.listAlerts().alerts.filter((x) => x.category === 'MODEL_DRIFT');
  assert.ok(drifted.length >= 3);
  assert.equal(a.monitoring.acknowledge(drifted[0].alertId, { note: 'Investigating drift before the upgrade', expectedRevision: drifted[0].revision, submissionKey: randomUUID() }).ok, true);
  assert.equal(w('stable', '10').ok, true); // clears the drift alerts
  assert.ok(a.store.listAlerts().alerts.some((x) => x.category === 'MODEL_DRIFT' && x.conditionState === 'CLEARED'));
  a.store.close();
  downgradeToQw17(path);
  const alertsBefore = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq');
  const eventsBefore = raw(path, 'SELECT * FROM governance_alert_events ORDER BY seq');
  const driftBefore = raw(path, 'SELECT * FROM drift_feature_results ORDER BY seq');
  const seqBefore = raw(path, "SELECT seq FROM sqlite_sequence WHERE name = 'governance_alerts'")[0].seq;
  assert.ok(alertsBefore.some((r) => r.acknowledgment === 'ACKNOWLEDGED') && alertsBefore.some((r) => r.condition_state === 'CLEARED'));

  const b = setup(path); // QUICKWIN-18 opens the QUICKWIN-17 database
  assert.equal(b.store.status().available, true);
  const ddl = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  assert.match(ddl, /'MODEL_PERFORMANCE'/); assert.match(ddl, /'PERFORMANCE_EVALUATION'/);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), alertsBefore, 'every alert row, id, revision, acknowledgment, clearance and seq preserved');
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alert_events ORDER BY seq'), eventsBefore, 'alert history untouched');
  assert.deepEqual(raw(path, 'SELECT * FROM drift_feature_results ORDER BY seq'), driftBefore, 'QW17 drift results untouched');
  assert.equal(raw(path, "SELECT seq FROM sqlite_sequence WHERE name = 'governance_alerts'")[0].seq, seqBefore);
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  assert.equal(raw(path, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = 'governance_alerts_by_system'")[0].n, 1);
  assert.equal(raw(path, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name = 'governance_alerts_no_delete'")[0].n, 1);
  assert.equal(raw(path, "SELECT COUNT(*) AS n FROM governance_monitoring_rules WHERE rule_id LIKE 'GMR-FAIR-%' OR rule_id LIKE 'GMR-PERF-%'")[0].n, 5);
  assert.throws(() => exec(path, `DELETE FROM governance_alerts WHERE alert_id = '${alertsBefore[0].alert_id}'`), /retained/);
  // The migrated database accepts performance alerts next to the preserved drift alerts.
  const c = configure(b.perf, sys.id);
  const ref = reference(b.perf, sys.id, c).reference;
  assert.equal(windowOf(b.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DETERIORATED_GROUPS })).ok, true);
  assert.equal(modelAlerts(b.store).length, 3);
  assert.equal(b.store.listAlerts().alerts.filter((x) => x.category === 'MODEL_DRIFT').length, drifted.length);
  // Reopening again is a no-op (already migrated).
  b.store.close();
  const again = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq');
  const c2 = setup(path); c2.store.close();
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), again);
});

test('migration failure rolls back completely and restores the prior foreign-key setting', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a.registry);
  assert.equal(a.monitoring.evaluate('MANUAL').ok, true);
  a.store.close();
  downgradeToQw17(path);
  // An orphan alert row (unknown system) makes the post-rebuild foreign_key_check fail.
  const row = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq LIMIT 1')[0];
  exec(path, `PRAGMA foreign_keys=OFF; INSERT INTO governance_alerts (alert_id, correlation_key, system_id, rule_id, rule_version, severity, category, source_type, source_record_id, source_revision, title, description, context, condition_state, acknowledgment, actor_verification, evaluation_result, first_detected_at, occurrence, occurrence_detected_at, last_evaluated_at, last_evaluation_id, updated_at, revision)
    VALUES ('GAL-FFFFFFFFFFFFFFFF', 'AIS-FFFFFFFFFFFF|GMR-COV-001|x', 'AIS-FFFFFFFFFFFF', 'GMR-COV-001', 1, 'INFO', 'COVERAGE', 'REGISTERED_SYSTEM', 'x', 'x', 't', 'd', '{}', 'ACTIVE', 'UNACKNOWLEDGED', 'unverified', 'CONDITION_PRESENT', '${row.first_detected_at}', 1, '${row.first_detected_at}', '${row.first_detected_at}', '${row.last_evaluation_id}', '${row.first_detected_at}', 1);`);
  const ddlBefore = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const rowsBefore = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq');
  for (const prior of ['ON', 'OFF']) {
    const db = new DatabaseSync(path);
    try {
      db.exec(`PRAGMA foreign_keys = ${prior}`);
      assert.throws(() => rebuildAlertTableIfNeeded(db), /foreign key check failed/);
      assert.equal(Number(db.prepare('PRAGMA foreign_keys').get().foreign_keys), prior === 'ON' ? 1 : 0, `prior setting ${prior} restored`);
      assert.equal(db.isTransaction, false);
    } finally { db.close(); }
    assert.equal(String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql), ddlBefore, 'original table definition kept');
    assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), rowsBefore, 'every row kept');
    assert.equal(raw(path, "SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'governance_alerts_qw17_rebuild'")[0].n, 0, 'no half-built table left behind');
  }
  const failed = createSqliteSystemRegistryStore({ filePath: path, capacity: 500 });
  assert.equal(failed.status().available, false, 'the store refuses to run on a database it could not migrate');
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), rowsBefore);
});

test('migration keeps an AUTOINCREMENT counter above the highest row and refuses (rolls back) when it would lose an index or trigger', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a.registry);
  assert.equal(a.monitoring.evaluate('MANUAL').ok, true);
  a.store.close();
  downgradeToQw17(path);
  // 1. A counter above MAX(seq) (e.g. an earlier insert that consumed a seq) must not move backwards.
  const maxSeq = raw(path, 'SELECT MAX(seq) AS m FROM governance_alerts')[0].m;
  exec(path, `UPDATE sqlite_sequence SET seq = ${maxSeq + 40} WHERE name = 'governance_alerts'`);
  // 2. An additional trigger that the rebuild does not recreate: the migration must refuse instead of dropping it.
  exec(path, "CREATE TRIGGER governance_alerts_local_audit AFTER UPDATE ON governance_alerts BEGIN SELECT 1; END;");
  const rowsBefore = raw(path, 'SELECT * FROM governance_alerts ORDER BY seq');
  const ddlBefore = String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    assert.throws(() => rebuildAlertTableIfNeeded(db), /index or trigger lost during rebuild: trigger:governance_alerts_local_audit/);
    assert.equal(Number(db.prepare('PRAGMA foreign_keys').get().foreign_keys), 1); assert.equal(db.isTransaction, false);
  } finally { db.close(); }
  assert.equal(String(raw(path, "SELECT sql FROM sqlite_master WHERE name = 'governance_alerts'")[0].sql), ddlBefore);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), rowsBefore);
  assert.equal(raw(path, "SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'governance_alerts_local_audit'")[0].n, 1, 'the trigger is still there');
  assert.equal(raw(path, "SELECT seq FROM sqlite_sequence WHERE name = 'governance_alerts'")[0].seq, maxSeq + 40);
  assert.equal(createSqliteSystemRegistryStore({ filePath: path, capacity: 500 }).status().available, false, 'the store refuses to run');
  // Without the extra trigger the migration succeeds and the counter is exactly preserved.
  exec(path, 'DROP TRIGGER governance_alerts_local_audit');
  const b = setup(path);
  assert.equal(b.store.status().available, true);
  assert.deepEqual(raw(path, 'SELECT * FROM governance_alerts ORDER BY seq'), rowsBefore);
  assert.equal(raw(path, "SELECT seq FROM sqlite_sequence WHERE name = 'governance_alerts'")[0].seq, maxSeq + 40);
  b.store.close();
});

test('missing or failed drift / performance providers can never clear existing alerts (QW17 hardening)', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = configure(a.perf, sys.id);
  const ref = reference(a.perf, sys.id, c).reference;
  assert.equal(windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS })).ok, true);
  const dc = a.drift.createConfiguration(sys.id, { modelName: 'Credit Pre-Screen', modelVersion: '2.1.0', purpose: 'Monitor synthetic credit model drift', features: DEMO_FEATURES, submissionKey: randomUUID() }).configuration;
  const bl = a.drift.recordBaseline(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'r.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() }).baseline;
  assert.equal(a.drift.submitWindow(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, baselineId: bl.baselineId, modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), submissionKey: randomUUID() }).ok, true);
  const active = () => a.store.listAlerts().alerts.filter((x) => ['MODEL_DRIFT', 'MODEL_PERFORMANCE', 'MODEL_FAIRNESS'].includes(x.category) && x.conditionState === 'ACTIVE');
  const before = active();
  assert.ok(before.some((x) => x.category === 'MODEL_DRIFT') && before.some((x) => x.category === 'MODEL_FAIRNESS') && before.some((x) => x.category === 'MODEL_PERFORMANCE'));
  // 1. Providers missing from the snapshot (as if not attached): rules are SOURCE_UNAVAILABLE, nothing clears.
  const strip = (store) => ({ ...store, evaluate: (q) => store.evaluate({ ...q, decide: (x) => q.decide({ ...x, systems: x.systems.map(({ drift: _d, performance: _p, ...s }) => s) }) }) });
  const missing = createGovernanceMonitoringService({ store: strip(a.store), resolveSystem: (id) => a.registry.resolve(id), latestAssessments: () => ({ ok: true, bySystem: new Map() }), systemLimit: 500, generateUuid: randomUUID, now });
  const r1 = missing.evaluate('MANUAL');
  assert.equal(r1.ok, true); assert.equal(r1.run.outcome, 'PARTIAL'); assert.equal(r1.run.clearedAlerts, 0);
  assert.ok(r1.run.errors.some((e) => /drift results/.test(e)) && r1.run.errors.some((e) => /performance and fairness findings/.test(e)));
  for (const id of ['GMR-DRFT-001', 'GMR-PERF-001', 'GMR-FAIR-002']) assert.equal(r1.run.ruleResults.find((x) => x.ruleId === id).status, 'SOURCE_UNAVAILABLE', id);
  assert.deepEqual(active().map((x) => x.alertId).sort(), before.map((x) => x.alertId).sort());
  assert.ok(active().every((x) => x.evaluationResult === 'SOURCE_UNAVAILABLE'));
  // 2. Alert ops constructed WITHOUT the optional providers report them unavailable (never "available, no results").
  const db = new DatabaseSync(path);
  try {
    const ops = createGovernanceAlertOps({ getDb: () => db, isAvailable: () => true, rollback: () => { try { db.exec('ROLLBACK'); } catch { /* none */ } }, StoreError: Error,
      readRegistryContext: () => ({ record: {}, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0 }), reviewStateForMonitoring: () => ({ total: 0, open: [] }) });
    let seen = null;
    ops.evaluate({ systemLimit: 500, decide: (x) => { seen = x.systems; return { outcome: 'inspected' }; } });
    assert.ok(seen.length > 0 && seen.every((s) => s.drift.available === false && s.performance.available === false));
    const throwing = createGovernanceAlertOps({ getDb: () => db, isAvailable: () => true, rollback: () => { try { db.exec('ROLLBACK'); } catch { /* none */ } }, StoreError: Error,
      readRegistryContext: () => ({ record: {}, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0 }), reviewStateForMonitoring: () => ({ total: 0, open: [] }),
      readDriftState: () => { throw new Error('drift down'); }, readPerformanceState: () => { throw new Error('perf down'); } });
    throwing.evaluate({ systemLimit: 500, decide: (x) => { seen = x.systems; return { outcome: 'inspected' }; } });
    assert.ok(seen.every((s) => s.drift.available === false && s.performance.available === false));
    // Malformed provider payloads (no results array, non-object rows, or a provider claiming availability) are unavailable too.
    for (const bad of [() => undefined, () => ({}), () => ({ results: 'none' }), () => ({ results: [null] }), () => ({ available: true }), () => ({ results: [[1]] })]) {
      const malformed = createGovernanceAlertOps({ getDb: () => db, isAvailable: () => true, rollback: () => { try { db.exec('ROLLBACK'); } catch { /* none */ } }, StoreError: Error,
        readRegistryContext: () => ({ record: {}, revision: 1, mappings: [], evidence: [], integrity: new Map(), unreadableRecords: 0 }), reviewStateForMonitoring: () => ({ total: 0, open: [] }),
        readDriftState: bad, readPerformanceState: bad });
      malformed.evaluate({ systemLimit: 500, decide: (x) => { seen = x.systems; return { outcome: 'inspected' }; } });
      assert.ok(seen.every((s) => s.drift.available === false && s.performance.available === false), String(bad));
    }
  } finally { db.close(); }
  // 3. With providers restored, a normal evaluation keeps the (still present) conditions and restores them.
  const r3 = a.monitoring.evaluate('MANUAL');
  assert.equal(r3.run.outcome, 'COMPLETED'); assert.equal(r3.run.clearedAlerts, 0);
  assert.ok(active().every((x) => x.evaluationResult === 'CONDITION_PRESENT'));
});

test('a truncated configuration read (more stored configurations than the bounded read) never clears alerts', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const others = [1, 2, 3, 4].map((i) => configure(a.perf, sys.id, { ...BINARY_CONFIG, modelName: `Synthetic Companion Model ${i}` }));
  const c = configure(a.perf, sys.id); // the 5th (maximum) configuration carries the alerts
  const ref = reference(a.perf, sys.id, c).reference;
  assert.equal(windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS })).ok, true);
  const before = modelAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE');
  assert.equal(before.length, 6);
  a.store.close();
  // Inject (outside the API, which refuses a 6th configuration) a readable configuration ordered first, so the
  // bounded read of 5 no longer reaches the alerting configuration.
  const copy = (table, where, over) => { for (const r of raw(path, `SELECT * FROM ${table} WHERE ${where}`)) { const row = { ...r, ...over }; delete row.seq; const cols = Object.keys(row);
    exec(path, `INSERT INTO ${table} (${cols.join(',')}${table === 'performance_monitoring_configurations' ? ',seq' : ''}) VALUES (${cols.map((k) => (row[k] === null ? 'NULL' : typeof row[k] === 'number' ? row[k] : `'${String(row[k]).replace(/'/g, "''")}'`)).join(',')}${table === 'performance_monitoring_configurations' ? ',-1' : ''})`); } };
  const src = others[0].configurationId, injected = 'PMC-INJECTED-QW18';
  copy('performance_monitoring_configurations', `configuration_id = '${src}'`, { configuration_id: injected, model_name_key: 'injected-model' });
  copy('performance_configuration_revisions', `configuration_id = '${src}'`, { configuration_id: injected });
  copy('performance_group_definitions', `configuration_id = '${src}'`, { configuration_id: injected });
  const b = setup(path);
  const r = b.monitoring.evaluate('MANUAL');
  assert.equal(r.ok, true); assert.equal(r.run.outcome, 'PARTIAL'); assert.equal(r.run.clearedAlerts, 0);
  assert.ok(r.run.errors.some((e) => /performance and fairness findings/.test(e)));
  const after = modelAlerts(b.store).filter((x) => x.conditionState === 'ACTIVE');
  assert.deepEqual(after.map((x) => x.alertId).sort(), before.map((x) => x.alertId).sort());
  assert.ok(after.every((x) => x.evaluationResult === 'SOURCE_UNAVAILABLE'));
  b.store.close();
});

test('QW17 hardening: a truncated drift configuration read never clears drift alerts', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const mk = (modelName) => { const o = a.drift.createConfiguration(sys.id, { modelName, modelVersion: '2.1.0', purpose: 'Monitor synthetic credit model drift', features: DEMO_FEATURES, submissionKey: randomUUID() }); assert.equal(o.ok, true, JSON.stringify(o)); return o.configuration; };
  const others = [1, 2, 3, 4].map((i) => mk(`Synthetic Drift Companion ${i}`));
  const dc = mk('Credit Pre-Screen'); // the 5th (maximum) configuration carries the drift alerts
  const bl = a.drift.recordBaseline(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'r.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() }).baseline;
  assert.equal(a.drift.submitWindow(sys.id, { configurationId: dc.configurationId, expectedConfigurationRevision: 1, baselineId: bl.baselineId, modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), submissionKey: randomUUID() }).ok, true);
  const driftActive = (store) => store.listAlerts().alerts.filter((x) => x.category === 'MODEL_DRIFT' && x.conditionState === 'ACTIVE');
  const before = driftActive(a.store);
  assert.ok(before.length > 0);
  a.store.close();
  const copy = (table, where, over, seqFirst) => { for (const r of raw(path, `SELECT * FROM ${table} WHERE ${where}`)) { const row = { ...r, ...over }; delete row.seq; const cols = Object.keys(row);
    exec(path, `INSERT INTO ${table} (${cols.join(',')}${seqFirst ? ',seq' : ''}) VALUES (${cols.map((k) => (row[k] === null ? 'NULL' : typeof row[k] === 'number' ? row[k] : `'${String(row[k]).replace(/'/g, "''")}'`)).join(',')}${seqFirst ? ',-1' : ''})`); } };
  const src = others[0].configurationId, injected = 'DMC-INJECTED-QW18';
  copy('drift_monitoring_configurations', `configuration_id = '${src}'`, { configuration_id: injected, model_name_key: 'injected-model' }, true);
  copy('drift_monitoring_configuration_revisions', `configuration_id = '${src}'`, { configuration_id: injected }, false);
  copy('drift_feature_definitions', `configuration_id = '${src}'`, { configuration_id: injected }, false);
  const b = setup(path);
  const r = b.monitoring.evaluate('MANUAL');
  assert.equal(r.ok, true); assert.equal(r.run.outcome, 'PARTIAL'); assert.equal(r.run.clearedAlerts, 0);
  assert.ok(r.run.errors.some((e) => /drift results/.test(e)));
  const after = driftActive(b.store);
  assert.deepEqual(after.map((x) => x.alertId).sort(), before.map((x) => x.alertId).sort());
  assert.ok(after.every((x) => x.evaluationResult === 'SOURCE_UNAVAILABLE'));
  b.store.close();
});

test('a configuration revision alone (removed check or new schema) never clears an alert; only a newer valid evaluation does', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const sys = register(a.registry);
  const c = configure(a.perf, sys.id);
  const ref = reference(a.perf, sys.id, c).reference;
  assert.equal(windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS })).ok, true);
  const before = modelAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE');
  assert.equal(before.length, 6);
  const activeIds = () => modelAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE').map((x) => x.alertId).sort();
  // 1. Drop the ACCURACY / F1 checks: their breaches were never resolved by an evaluation, so they stay active.
  const r2 = a.perf.updateConfiguration(sys.id, c.configurationId, { performanceThresholds: { RECALL: 0.1 }, expectedRevision: 1, changeReason: 'Monitor recall only', submissionKey: randomUUID() });
  assert.equal(r2.ok, true, JSON.stringify(r2));
  const run2 = a.monitoring.evaluate('SCHEDULED');
  assert.equal(run2.run.clearedAlerts, 0); assert.deepEqual(activeIds(), before.map((x) => x.alertId).sort());
  // 2. New model version (schema fingerprint changes, reference invalidated): nothing clears without a new evaluation.
  const r3 = a.perf.updateConfiguration(sys.id, c.configurationId, { modelVersion: '3.3.0', expectedRevision: 2, changeReason: 'New model version deployed in the demo', submissionKey: randomUUID() });
  assert.equal(r3.ok, true, JSON.stringify(r3)); assert.equal(r3.configuration.referenceReset, true);
  const run3 = a.monitoring.evaluate('SCHEDULED');
  assert.equal(run3.run.clearedAlerts, 0); assert.deepEqual(activeIds(), before.map((x) => x.alertId).sort());
  // 3. A newer VALID evaluation under the current revision without breaches clears the checks it evaluated; the
  //    checks no longer configured (ACCURACY / F1) remain active — removing a check does not resolve its finding.
  const c3 = r3.configuration;
  const ref3 = reference(a.perf, sys.id, c3).reference;
  assert.equal(windowOf(a.perf, sys.id, c3, ref3.referenceId, binaryCsv({ groups: RECOVERED_GROUPS })).evaluation.overallStatus, 'NO_THRESHOLD_BREACH');
  const k = keyed(modelAlerts(a.store));
  for (const key of ['RECALL:ABSOLUTE_DECREASE', 'DP_DIFFERENCE:Segment_B', 'EO_DIFFERENCE:Segment_B', 'FPR_DIFFERENCE:Segment_B']) assert.equal(k[key].conditionState, 'CLEARED', key);
  for (const key of ['ACCURACY:ABSOLUTE_DECREASE', 'F1:ABSOLUTE_DECREASE']) assert.equal(k[key].conditionState, 'ACTIVE', key);
});

test('retention triggers and schema constraints refuse rewritten history and inconsistent findings', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = configure(a.perf, sys.id);
  const ref = reference(a.perf, sys.id, c).reference;
  const ev = windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS })).evaluation;
  a.store.close();
  for (const [table, where] of [['performance_findings', `evaluation_id = '${ev.evaluationId}'`], ['performance_metric_results', `evaluation_id = '${ev.evaluationId}'`], ['performance_group_results', `evaluation_id = '${ev.evaluationId}'`],
    ['performance_evaluation_windows', `evaluation_id = '${ev.evaluationId}'`], ['performance_references', `reference_id = '${ref.referenceId}'`], ['performance_configuration_revisions', `configuration_id = '${c.configurationId}'`],
    ['performance_group_definitions', `configuration_id = '${c.configurationId}'`], ['performance_monitoring_submissions', '1 = 1']]) {
    assert.throws(() => exec(path, `UPDATE ${table} SET system_id = system_id WHERE ${where}`.replace('SET system_id = system_id', table === 'performance_group_definitions' ? 'SET ordinal = ordinal' : 'SET system_id = system_id')), /retained/, table);
    assert.throws(() => exec(path, `DELETE FROM ${table} WHERE ${where}`), /retained/, table);
  }
  assert.throws(() => exec(path, `DELETE FROM performance_monitoring_configurations`), /retained/);
  const f = raw(path, `SELECT * FROM performance_findings WHERE evaluation_id = '${ev.evaluationId}' AND check_key = 'DP_DIFFERENCE:Segment_B'`)[0];
  assert.equal(f.value, 0.15); assert.equal(f.outcome, 'THRESHOLD_EXCEEDED');
  const ins = (over) => { const r = { ...f, check_key: 'FORGED:' + randomUUID(), ...over }; delete r.seq; const cols = Object.keys(r); exec(path, `INSERT INTO performance_findings (${cols.join(',')}) VALUES (${cols.map((k) => (r[k] === null ? 'NULL' : typeof r[k] === 'number' ? r[k] : `'${String(r[k]).replace(/'/g, "''")}'`)).join(',')})`); };
  assert.throws(() => ins({ value: 0.05 }), /CHECK/, 'a breach whose value does not exceed the threshold is refused');
  assert.throws(() => ins({ outcome: 'NO_THRESHOLD_BREACH' }), /CHECK/, 'a pass whose value exceeds the threshold is refused');
  assert.throws(() => ins({ outcome: 'INSUFFICIENT_DATA' }), /CHECK/, 'an insufficient finding cannot carry a value');
  assert.throws(() => ins({ group_value: null }), /CHECK/, 'a fairness finding needs its groups');
  ins({ value: 0.2 }); // a consistent row is accepted (proves the CHECKs, not the test, are refusing)
  assert.throws(() => exec(path, `INSERT INTO performance_group_results (evaluation_id, system_id, configuration_id, group_field, group_value, is_reference, observations, tp, tn, fp, fn, rates) VALUES ('${ev.evaluationId}', '${sys.id}', '${c.configurationId}', 'g', 'X', 0, 10, 1, 1, 1, 1, '{}')`), /CHECK/);
  assert.throws(() => exec(path, `INSERT INTO performance_metric_results (evaluation_id, system_id, configuration_id, metric_id, metric_version, status, value, unit) VALUES ('${ev.evaluationId}', '${sys.id}', '${c.configurationId}', 'MAE', 'v', 'EVALUATED', NULL, 'x')`), /CHECK/);
  assert.throws(() => exec(path, `UPDATE performance_references SET label = 'APPROVED' WHERE reference_id = '${ref.referenceId}'`), /retained/);
  assert.throws(() => exec(path, `INSERT INTO performance_monitoring_configurations (configuration_id, system_id, model_name_key, task_type, current_revision, created_at, updated_at, created_by, actor_verification) VALUES ('PMC-X', '${sys.id}', 'x', 'BINARY_CLASSIFICATION', 1, 'a', 'a', 'alice', 'verified')`), /CHECK/);
});

test('idempotent replay, submission conflicts, duplicate windows and no duplicate alerts on repeated evaluation', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const sys = register(a.registry);
  const key = randomUUID();
  const c1 = a.perf.createConfiguration(sys.id, { ...structuredClone(BINARY_CONFIG), submissionKey: key });
  const c2 = a.perf.createConfiguration(sys.id, { ...structuredClone(BINARY_CONFIG), submissionKey: key });
  assert.equal(c1.status, 201); assert.equal(c2.status, 200); assert.equal(c2.replayed, true); assert.equal(c2.configuration.configurationId, c1.configuration.configurationId);
  assert.equal(a.perf.createConfiguration(sys.id, { ...structuredClone(BINARY_CONFIG), modelName: 'Other', submissionKey: key }).error.code, 'PERFORMANCE_MONITORING_SUBMISSION_CONFLICT');
  assert.equal(a.perf.createConfiguration(sys.id, { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() }).error.code, 'PERFORMANCE_MONITORING_DUPLICATE_CONFIGURATION');
  const c = c1.configuration;
  const ref = reference(a.perf, sys.id, c).reference;
  const body = { configurationId: c.configurationId, expectedConfigurationRevision: 1, referenceId: ref.referenceId, modelVersion: '3.2.0', periodStart: '2026-11-01T00:00:00Z', periodEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: binaryCsv({ groups: DISPARITY_GROUPS }), submissionKey: randomUUID() };
  const w1 = a.perf.submitWindow(sys.id, body);
  const w2 = a.perf.submitWindow(sys.id, body);
  assert.equal(w1.status, 201); assert.equal(w2.status, 200); assert.equal(w2.replayed, true); assert.equal(w2.evaluation.evaluationId, w1.evaluation.evaluationId); assert.equal(w2.monitoring.triggered, false);
  const dup = a.perf.submitWindow(sys.id, { ...body, submissionKey: randomUUID() });
  assert.equal(dup.error.code, 'PERFORMANCE_MONITORING_DUPLICATE_WINDOW'); assert.equal(dup.evaluationId, w1.evaluation.evaluationId);
  assert.equal(a.perf.listEvaluations(sys.id, new URLSearchParams()).total, 1);
  const alerts = modelAlerts(a.store);
  for (let i = 0; i < 3; i++) { const r = a.monitoring.evaluate('SCHEDULED'); assert.equal(r.run.newAlerts, 0); }
  assert.deepEqual(modelAlerts(a.store).map((x) => [x.alertId, x.revision, x.occurrence]), alerts.map((x) => [x.alertId, x.revision, x.occurrence]), 'repeated evaluations change nothing');
  assert.equal(new Set(alerts.map((x) => `${x.ruleId}|${x.context.checkKey}`)).size, alerts.length, 'one alert per rule and check');
});

test('revisions: stale writes refused; thresholds never reinterpret history; schema changes invalidate (never delete) the reference', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const sys = register(a.registry);
  const c = configure(a.perf, sys.id);
  const ref = reference(a.perf, sys.id, c).reference;
  const ev = windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DETERIORATED_GROUPS })).evaluation;
  assert.equal(ev.findings.find((f) => f.checkKey === 'RECALL:ABSOLUTE_DECREASE').outcome, 'THRESHOLD_EXCEEDED');
  // Threshold change: new revision, reference kept, earlier evaluation unchanged.
  const t = a.perf.updateConfiguration(sys.id, c.configurationId, { performanceThresholds: { ACCURACY: 0.5, RECALL: 0.5, F1: 0.5 }, expectedRevision: 1, changeReason: 'Relax internal demo tolerances', submissionKey: randomUUID() });
  assert.equal(t.ok, true, JSON.stringify(t)); assert.equal(t.configuration.revision, 2); assert.equal(t.configuration.activeReferenceId, ref.referenceId);
  const old = a.perf.evaluationDetail(sys.id, ev.evaluationId).evaluation;
  assert.equal(old.configurationRevision, 1); assert.deepEqual(old.thresholds.performance, BINARY_CONFIG.performanceThresholds); assert.equal(old.findings.find((f) => f.checkKey === 'RECALL:ABSOLUTE_DECREASE').outcome, 'THRESHOLD_EXCEEDED');
  // Stale revision and stale reference / window submission.
  assert.equal(a.perf.updateConfiguration(sys.id, c.configurationId, { purpose: 'Another purpose description', expectedRevision: 1, changeReason: 'Stale edit', submissionKey: randomUUID() }).error.code, 'PERFORMANCE_MONITORING_STALE_REVISION');
  assert.equal(windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DETERIORATED_GROUPS })).error.code, 'PERFORMANCE_MONITORING_STALE_REVISION');
  assert.equal(a.perf.updateConfiguration(sys.id, c.configurationId, { performanceThresholds: { ACCURACY: 0.5, RECALL: 0.5, F1: 0.5 }, expectedRevision: 2, changeReason: 'No real change', submissionKey: randomUUID() }).error.code, 'PERFORMANCE_MONITORING_INVALID_INPUT');
  assert.match(JSON.stringify(a.perf.updateConfiguration(sys.id, c.configurationId, { fairness: { ...BINARY_CONFIG.fairness, referenceGroup: 'Nope' }, expectedRevision: 2, changeReason: 'Bad group', submissionKey: randomUUID() }).fieldErrors), /reference group/);
  // Model version change: reference invalidated (kept), comparison refused until a compatible reference exists.
  const v = a.perf.updateConfiguration(sys.id, c.configurationId, { modelVersion: '3.3.0', expectedRevision: 2, changeReason: 'New model version deployed in the demo', submissionKey: randomUUID() });
  assert.equal(v.configuration.revision, 3); assert.equal(v.configuration.activeReferenceId, null); assert.equal(v.configuration.referenceReset, true);
  const c3 = v.configuration;
  assert.equal(a.perf.referenceDetail(sys.id, ref.referenceId).reference.active, false, 'the earlier reference is kept but no longer active');
  assert.equal(windowOf(a.perf, sys.id, c3, ref.referenceId, binaryCsv({ groups: DETERIORATED_GROUPS })).error.code, 'PERFORMANCE_MONITORING_NO_ACTIVE_REFERENCE');
  assert.equal(windowOf(a.perf, sys.id, c3, ref.referenceId, binaryCsv({ groups: DETERIORATED_GROUPS }), { modelVersion: '3.2.0' }).error.code, 'PERFORMANCE_MONITORING_MODEL_VERSION_MISMATCH');
  assert.equal(reference(a.perf, sys.id, c3, undefined, { modelVersion: '3.2.0' }).error.code, 'PERFORMANCE_MONITORING_MODEL_VERSION_MISMATCH');
  const ref3 = reference(a.perf, sys.id, c3).reference;
  assert.equal(ref3.referenceVersion, 2); assert.equal(ref3.configurationRevision, 3);
  assert.equal(windowOf(a.perf, sys.id, c3, ref.referenceId, binaryCsv({ groups: DETERIORATED_GROUPS })).error.code, 'PERFORMANCE_MONITORING_REFERENCE_MISMATCH', 'an incompatible earlier reference is refused');
  assert.equal(windowOf(a.perf, sys.id, c3, ref3.referenceId, binaryCsv({ groups: RECOVERED_GROUPS })).ok, true);
  const detail = a.perf.configurationDetail(sys.id, c.configurationId);
  assert.deepEqual(detail.revisions.map((r) => r.revision), [3, 2, 1]);
  assert.deepEqual(detail.revisions[2].subgroupDefinitions, [{ groupField: 'customer_segment', groupValue: 'Segment_A', isReference: true }, { groupField: 'customer_segment', groupValue: 'Segment_B', isReference: false }]);
  assert.equal(a.perf.listReferences(sys.id).references.length, 2);
  // Insufficient reference data is refused; invalid data rejected with row numbers.
  assert.equal(reference(a.perf, sys.id, a.perf.configurationDetail(sys.id, c.configurationId).configuration, binaryCsv({ groups: { Segment_A: { tp: 10, fn: 5, fp: 5, tn: 10 }, Segment_B: { tp: 5, fn: 5, fp: 5, tn: 5 } } })).error.code, 'PERFORMANCE_MONITORING_INSUFFICIENT_REFERENCE_DATA');
});

test('fixture, unknown and cross-system references are refused', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const s1 = register(a.registry), s2 = register(a.registry);
  assert.equal(a.perf.createConfiguration('AI-001', { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() }).error.code, 'PERFORMANCE_MONITORING_FIXTURE_READ_ONLY');
  assert.equal(a.perf.createConfiguration('AIS-0000000000AA', { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() }).error.code, 'PERFORMANCE_MONITORING_SYSTEM_NOT_FOUND');
  assert.equal(a.perf.listConfigurations('../etc').error.code, 'PERFORMANCE_MONITORING_INVALID_SYSTEM_ID');
  const c = configure(a.perf, s1.id);
  const ref = reference(a.perf, s1.id, c).reference;
  const ev = windowOf(a.perf, s1.id, c, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS })).evaluation;
  assert.equal(reference(a.perf, s2.id, c).error.code, 'PERFORMANCE_MONITORING_CONFIGURATION_NOT_FOUND');
  assert.equal(a.perf.evaluationDetail(s2.id, ev.evaluationId).error.code, 'PERFORMANCE_MONITORING_EVALUATION_NOT_FOUND');
  assert.equal(a.perf.referenceDetail(s2.id, ref.referenceId).error.code, 'PERFORMANCE_MONITORING_REFERENCE_NOT_FOUND');
  assert.equal(a.perf.configurationDetail(s2.id, c.configurationId).error.code, 'PERFORMANCE_MONITORING_CONFIGURATION_NOT_FOUND');
  assert.equal(a.perf.listEvaluations(s2.id, new URLSearchParams()).total, 0);
  const c2 = configure(a.perf, s2.id);
  assert.equal(windowOf(a.perf, s2.id, c2, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS })).error.code, 'PERFORMANCE_MONITORING_NO_ACTIVE_REFERENCE');
  assert.ok(modelAlerts(a.store).every((x) => x.systemId === s1.id));
});

test('alert lifecycle: acknowledgment keeps the condition, insufficient data never clears, recovery clears, recurrence keeps history; restart recovers everything', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a.registry);
  const c = configure(a.perf, sys.id);
  const ref = reference(a.perf, sys.id, c).reference;
  assert.equal(windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS })).ok, true);
  let k = keyed(modelAlerts(a.store));
  assert.deepEqual(Object.keys(k).sort(), ['ACCURACY:ABSOLUTE_DECREASE', 'DP_DIFFERENCE:Segment_B', 'EO_DIFFERENCE:Segment_B', 'F1:ABSOLUTE_DECREASE', 'FPR_DIFFERENCE:Segment_B', 'RECALL:ABSOLUTE_DECREASE']);
  const eo = k['EO_DIFFERENCE:Segment_B'];
  assert.equal(eo.ruleId, 'GMR-FAIR-002'); assert.equal(k['DP_DIFFERENCE:Segment_B'].ruleId, 'GMR-FAIR-001'); assert.equal(k['FPR_DIFFERENCE:Segment_B'].ruleId, 'GMR-FAIR-003'); assert.equal(k['RECALL:ABSOLUTE_DECREASE'].ruleId, 'GMR-PERF-001');
  assert.equal(eo.sourceType, 'PERFORMANCE_EVALUATION'); assert.equal(eo.category, 'MODEL_FAIRNESS');
  for (const f of ['aiSystemId', 'modelVersion', 'configurationId', 'configurationRevision', 'evaluationId', 'windowId', 'referenceEvaluationId', 'metricId', 'metricVersion', 'groupId', 'referenceGroupId', 'metricValue', 'threshold', 'evaluatedAt', 'sourceSha256', 'interpretation']) assert.ok(eo.context[f] !== undefined && eo.context[f] !== null, f);
  assert.equal(eo.context.metricValue, 0.3); assert.equal(eo.context.groupId, 'Segment_B'); assert.equal(eo.context.referenceGroupId, 'Segment_A'); assert.equal(eo.context.groupDenominator, 50);
  // Acknowledge: still active.
  const ack = a.monitoring.acknowledge(eo.alertId, { note: 'Fairness disparity under investigation', expectedRevision: eo.revision, submissionKey: randomUUID() });
  assert.equal(ack.ok, true); assert.equal(ack.alert.conditionState, 'ACTIVE'); assert.equal(ack.alert.status, 'ACKNOWLEDGED');
  assert.equal(a.monitoring.evaluate('MANUAL').run.clearedAlerts, 0);
  // Insufficient group support: fairness alerts stay active (and acknowledged); performance (sufficient, recovered) clears.
  const ins = windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: INSUFFICIENT_GROUPS }));
  assert.equal(ins.evaluation.fairnessStatus, 'INSUFFICIENT_DATA');
  k = keyed(modelAlerts(a.store));
  for (const key of ['DP_DIFFERENCE:Segment_B', 'EO_DIFFERENCE:Segment_B', 'FPR_DIFFERENCE:Segment_B']) assert.equal(k[key].conditionState, 'ACTIVE', key);
  assert.equal(k['EO_DIFFERENCE:Segment_B'].acknowledgment, 'ACKNOWLEDGED');
  assert.equal(k['RECALL:ABSOLUTE_DECREASE'].conditionState, 'CLEARED');
  // Too few labelled observations overall: nothing clears, nothing new.
  const tiny = windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: { Segment_A: { tp: 5, fn: 5, fp: 5, tn: 5 }, Segment_B: { tp: 5, fn: 5, fp: 5, tn: 5 } } }));
  assert.equal(tiny.evaluation.overallStatus, 'INSUFFICIENT_DATA'); assert.ok(tiny.evaluation.metrics.every((m) => m.value === null));
  assert.equal(modelAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE').length, 3);
  // Recovery clears the fairness alerts.
  assert.equal(windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: RECOVERED_GROUPS })).evaluation.overallStatus, 'NO_THRESHOLD_BREACH');
  assert.equal(modelAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE').length, 0);
  // Recurrence re-activates the SAME record with occurrence 2; history kept.
  assert.equal(windowOf(a.perf, sys.id, c, ref.referenceId, binaryCsv({ groups: DISPARITY_GROUPS, seed: 5 })).ok, true);
  const re = a.monitoring.detail(eo.alertId, new URLSearchParams('limit=50'));
  assert.equal(re.alert.occurrence, 2); assert.equal(re.alert.conditionState, 'ACTIVE'); assert.equal(re.alert.acknowledgment, 'UNACKNOWLEDGED');
  assert.deepEqual(re.events.map((e) => e.eventType).reverse(), ['DETECTED', 'ACKNOWLEDGED', 'CLEARED', 'RECURRED']);
  const evaluations = a.perf.listEvaluations(sys.id, new URLSearchParams('limit=50')).evaluations;
  assert.equal(evaluations.length, 5, 'every evaluation preserved');
  const snapshot = { evs: evaluations, alerts: a.store.listAlerts().alerts, cfg: a.perf.configurationDetail(sys.id, c.configurationId), ref: a.perf.referenceDetail(sys.id, ref.referenceId) };
  a.store.close();
  const b = setup(path);
  assert.deepEqual(b.perf.listEvaluations(sys.id, new URLSearchParams('limit=50')).evaluations, snapshot.evs);
  assert.deepEqual(b.store.listAlerts().alerts, snapshot.alerts);
  assert.deepEqual(b.perf.configurationDetail(sys.id, c.configurationId), snapshot.cfg);
  assert.deepEqual(b.perf.referenceDetail(sys.id, ref.referenceId), snapshot.ref);
});

test('regression monitoring: reference and current MAE / MSE / RMSE, relative and absolute deterioration findings and alerts', () => {
  const a = setup(tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH);
  const sys = register(a.registry);
  const c = configure(a.perf, sys.id, REGRESSION_CONFIG);
  assert.equal(c.taskType, 'REGRESSION'); assert.equal(c.outcomeUnit, 'CAD');
  const ref = reference(a.perf, sys.id, c, regressionCsv({ rows: 200, errors: [100, -200, 300, -400] })).reference; // MAE 250, MSE 75000
  const m = Object.fromEntries(ref.metrics.map((x) => [x.metricId, x]));
  assert.equal(m.MAE.value, 250); assert.equal(m.MSE.value, 75000); assert.equal(m.RMSE.value, 273.861278752583); assert.equal(m.MSE.unit, 'CAD²');
  const ev = windowOf(a.perf, sys.id, c, ref.referenceId, regressionCsv({ rows: 120, errors: [300, -600, 300, -600], seed: 9 })).evaluation; // MAE 450, MSE 225000, RMSE 474.34
  const f = Object.fromEntries(ev.findings.map((x) => [x.checkKey, x]));
  assert.equal(f['MAE:RELATIVE_INCREASE'].value, 0.8); assert.equal(f['MAE:RELATIVE_INCREASE'].outcome, 'THRESHOLD_EXCEEDED');
  assert.equal(f['RMSE:RELATIVE_INCREASE'].value, 0.732050807569); // √225000 / √75000 − 1 = √3 − 1
  assert.equal(f['RMSE:ABSOLUTE_MAX'].value, 474.341649025257); assert.equal(f['RMSE:ABSOLUTE_MAX'].outcome, 'THRESHOLD_EXCEEDED');
  assert.equal(ev.overallStatus, 'PERFORMANCE_THRESHOLD_EXCEEDED'); assert.equal(ev.fairnessStatus, 'NOT_CONFIGURED');
  const alerts = modelAlerts(a.store);
  assert.deepEqual(alerts.map((x) => x.ruleId), ['GMR-PERF-002', 'GMR-PERF-002', 'GMR-PERF-002']);
  assert.ok(alerts.every((x) => x.context.taskType === 'REGRESSION'));
  // A regression configuration can be revised (its stored definition carries no score mapping, which must not be
  // mistaken for one); removing the RMSE absolute bound does not clear that bound's recorded alert.
  const r2 = a.perf.updateConfiguration(sys.id, c.configurationId, { performanceThresholds: { MAE: { maxRelativeIncrease: 0.2 }, RMSE: { maxRelativeIncrease: 0.2 } }, expectedRevision: 1, changeReason: 'Remove the RMSE absolute bound', submissionKey: randomUUID() });
  assert.equal(r2.ok, true, JSON.stringify(r2)); assert.equal(r2.configuration.revision, 2); assert.equal(r2.configuration.activeReferenceId, ref.referenceId, 'a threshold change keeps the reference');
  assert.equal(a.monitoring.evaluate('MANUAL').run.clearedAlerts, 0);
  assert.equal(modelAlerts(a.store).filter((x) => x.conditionState === 'ACTIVE').length, 3);
  // A score mapping is still refused for regression when actually supplied.
  assert.match(JSON.stringify(a.perf.updateConfiguration(sys.id, c.configurationId, { fields: { actual: 'actual_amount', prediction: 'predicted_amount', score: 'p' }, expectedRevision: 2, changeReason: 'Try a score column', submissionKey: randomUUID() }).fieldErrors), /binary classification only/);
});
