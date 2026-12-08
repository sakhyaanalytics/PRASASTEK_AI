import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteSystemRegistryStore } from '../server/adapters/sqliteSystemRegistryStore.mjs';
import { CONTINUOUS_ASSURANCE_TABLES } from '../server/adapters/sqliteContinuousAssuranceOps.mjs';
import { createSystemRegistrationService } from '../server/application/systemRegistrationService.mjs';
import { createIncidentManagementService } from '../server/application/incidentManagementService.mjs';
import { createOperatingModelService } from '../server/application/operatingModelService.mjs';
import { createContinuousAssuranceService } from '../server/application/continuousAssuranceService.mjs';
import { CA_ERROR_CATALOG as E, CA_CHECKSET_VERSION, CHECKS } from '../server/contracts/continuousAssuranceContract.mjs';
import { MONITORING_RULES } from '../server/contracts/governanceAlertContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { key, systemBody } from './helpers/thirdPartyRiskFixtures.mjs';

// QUICKWIN-26 store-level checks for unified continuous assurance on the real SQLite registry:
//   - a genuine QUICKWIN-25 database migrates additively (every earlier table row-for-row, the 48 rule versions,
//     sequences, indexes and triggers preserved; 5 ca_ tables and one check-set row added);
//   - an injected migration failure rolls back completely and the next open succeeds;
//   - evaluations are immutable at the database level and their stored digest is re-verified on read;
//   - idempotent replay, submission conflicts, stale evaluations and a second store instance behave as specified;
//   - an unreadable source yields PARTIAL / FAILED — never COMPLETE — and comparisons say so;
//   - "Evaluate now" never writes to a source table and never triggers a monitoring run;
//   - freshness reports a changed source without changing the stored snapshot; snapshots survive a re-open.
// Synthetic records only. Expected values are written out independently of the implementation.

const raw = (/** @type {string} */ file, /** @type {string} */ sql, /** @type {any[]} */ ...p) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(...p).map((r) => ({ ...r })); } finally { db.close(); } };
const exec = (/** @type {string} */ file, /** @type {string} */ sql) => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { db.close(); } };
const sha = (/** @type {string} */ t) => createHash('sha256').update(t, 'utf8').digest('hex');
const must = (/** @type {any} */ o) => { assert.equal(o.ok, true, JSON.stringify(o).slice(0, 800)); return o; };
const err = (/** @type {any} */ o, /** @type {{ code: string }} */ e) => { assert.equal(o.ok, false, JSON.stringify(o).slice(0, 300)); assert.equal(o.error.code, e.code, JSON.stringify(o).slice(0, 600)); return o; };
const nonCa = (/** @type {string} */ path) => raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND substr(name, 1, 3) <> 'ca_' ORDER BY name").map((r) => String(r.name));
const dump = (/** @type {string} */ path) => Object.fromEntries(nonCa(path).map((t) => [t, raw(path, `SELECT * FROM ${t} ORDER BY rowid`)]));

/**
 * @param {string} path
 * @param {{ failMigration?: boolean, failAreas?: string[], risk?: { bySystem: Map<string, any> } | null, ids?: string[] }} [o]
 */
function setup(path, o = {}) {
  const ids = o.ids ? [...o.ids] : null;
  const store = createSqliteSystemRegistryStore({ filePath: path, capacity: 500,
    continuousAssuranceOptions: { failMigration: o.failMigration, failAreas: o.failAreas ? new Set(o.failAreas) : undefined, idSource: ids ? () => /** @type {string} */ (ids.shift()) : undefined } });
  const registry = createSystemRegistrationService({ store, reservedNames: [], fixtureIds: ['AI-001'], generateUuid: randomUUID, now: () => new Date() });
  const inc = createIncidentManagementService({ resolveSystem: (id) => registry.resolve(id), store, sha256Hex: sha, now: () => new Date(), onIncidentRecorded: () => ({ triggered: false, reason: 'test' }) });
  const gom = createOperatingModelService({ store, sha256Hex: sha, now: () => new Date(), onRecorded: () => ({ triggered: false, reason: 'test' }) });
  /** Mutable synthetic QW12 history (the real one lives in a separate database). */
  const risk = { available: o.risk !== null, bySystem: o.risk?.bySystem ?? new Map() };
  /** @type {Map<string, any>} */
  const events = new Map();
  const ca = createContinuousAssuranceService({ store, sha256Hex: sha, now: () => new Date(),
    latestAssessments: () => (risk.available ? { ok: true, bySystem: risk.bySystem } : { ok: false }),
    findAssessment: (id) => (risk.available ? { ok: true, record: events.get(id) ?? null } : { ok: false }),
    latestAssessment: (sid) => (risk.available ? { ok: true, record: risk.bySystem.get(sid) ?? null } : { ok: false }) });
  /** Record a synthetic QW12 assessment for a system at a revision. @param {string} sid @param {number} revision @param {string} decision */
  const assess = (sid, revision, decision = 'HOLD') => {
    const rec = { eventId: randomUUID(), aiSystemId: sid, decision, policyVersion: 'synthetic-policy-1', recordedAt: new Date().toISOString(), assessedSystem: { revision } };
    events.set(rec.eventId, rec); risk.bySystem.set(sid, rec); return rec;
  };
  return { store, registry, inc, gom, ca, risk, assess };
}
const register = (/** @type {any} */ a, /** @type {string} */ name) => must(a.registry.register(systemBody(name))).record;
const evalBody = (/** @type {string | null} */ expected, over = {}) => ({ scope: { kind: 'ENTERPRISE' }, declaredEvaluator: 'Synthetic Assurance Analyst', expectedLatestEvaluationId: expected, submissionKey: key(), ...over });
const incidentBody = () => ({ title: 'Synthetic assurance incident', description: 'Synthetic: an incident recorded for continuous-assurance tests.', category: 'OTHER_AI_GOVERNANCE_CONCERN',
  detectionSource: 'INTERNAL_STAFF_REPORT', reporterName: 'Synthetic Reporter', triageDueOn: '2026-01-01', submissionKey: key() });

/** A genuine QUICKWIN-25 database: no ca_ tables. @param {string} path */
function downgradeToQw25(path) {
  const ca = raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 3) = 'ca_'").map((r) => String(r.name));
  assert.deepEqual([...ca].sort(), [...CONTINUOUS_ASSURANCE_TABLES].sort());
  exec(path, `PRAGMA foreign_keys=OFF; BEGIN; ${['ca_observation_sources', 'ca_observations', 'ca_source_health', 'ca_evaluations', 'ca_checksets'].map((t) => `DROP TABLE ${t};`).join(' ')} COMMIT;`);
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE substr(name, 1, 3) = 'ca_'")[0].n, 0);
}

test('a QUICKWIN-25 database migrates additively: 130 earlier tables row-for-row, 48 rules, sequences, indexes and triggers preserved; 5 ca_ tables added', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const sys = register(a, 'QW25 Migration Fixture');
  must(a.inc.register(sys.id, incidentBody()));
  must(a.gom.create('roles', { title: 'AI Risk Lead', category: 'MODEL_AI_RISK_LEAD', description: 'Synthetic role.', responsibilities: ['Maintain the synthetic register'],
    declaredAssignee: 'Synthetic Person A', effectiveDate: '2026-12-01', scopeKind: 'ENTERPRISE', declaredActor: 'Synthetic Analyst', submissionKey: key() }));
  a.store.close();
  downgradeToQw25(path);
  const tables = nonCa(path);
  assert.equal(tables.length, 130, 'the QUICKWIN-25 inventory has 130 tables');
  const before = dump(path);
  // rcw_ catalog seeds run INSERT OR IGNORE on every open (as in the QW23–QW25 migration tests): their rows are compared
  // above; only their AUTOINCREMENT counters are excluded here.
  const seq = () => raw(path, "SELECT * FROM sqlite_sequence WHERE name NOT LIKE 'rcw_%' ORDER BY name");
  const objects = () => raw(path, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND substr(tbl_name, 1, 3) <> 'ca_' ORDER BY name");
  const seqBefore = seq(), objectsBefore = objects();
  assert.equal(before.governance_monitoring_rules.length, 48);

  const b = setup(path);
  assert.equal(b.store.status().available, true);
  assert.deepEqual(dump(path), before, 'every earlier table is preserved row-for-row');
  assert.deepEqual(seq(), seqBefore, 'sequences preserved (ca_ tables use no AUTOINCREMENT)');
  assert.deepEqual(objects(), objectsBefore, 'indexes and triggers preserved');
  assert.equal(MONITORING_RULES.length, 48, 'no monitoring rule was added');
  assert.deepEqual(raw(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 3) = 'ca_' ORDER BY name").map((r) => r.name), [...CONTINUOUS_ASSURANCE_TABLES].sort());
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")[0].n, 135);
  const cs = raw(path, 'SELECT * FROM ca_checksets');
  assert.equal(cs.length, 1); assert.equal(cs[0].checkset_version, CA_CHECKSET_VERSION);
  assert.equal(raw(path, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
  assert.deepEqual(raw(path, 'PRAGMA foreign_key_check'), []);
  b.store.close();
  const c = setup(path); // re-open is idempotent: the check set is not duplicated
  assert.equal(raw(path, 'SELECT count(*) AS n FROM ca_checksets')[0].n, 1);
  c.store.close();
});

test('an injected QUICKWIN-26 migration failure rolls back completely; the next open migrates', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a, 'Rollback Fixture');
  a.store.close();
  downgradeToQw25(path);
  const schema = raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY name');
  const before = dump(path);
  const b = setup(path, { failMigration: true });
  assert.equal(b.store.status().available, false, 'the store reports unavailable; it never half-migrates');
  err(b.ca.overview(), E.UNAVAILABLE);
  err(b.ca.evaluate(evalBody(null)), E.UNAVAILABLE);
  b.store.close();
  assert.deepEqual(raw(path, 'SELECT type, name, sql FROM sqlite_master ORDER BY name'), schema, 'schema unchanged');
  assert.deepEqual(dump(path), before, 'data unchanged');
  const c = setup(path);
  assert.equal(c.store.status().available, true);
  assert.equal(raw(path, "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 3) = 'ca_'")[0].n, 5);
  c.store.close();
});

test('Evaluate now: an immutable, digest-verified snapshot; no source table changed; no monitoring run triggered', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const o = must(a.ca.overview());
  assert.equal(o.state, 'NOT_EVALUATED'); assert.equal(o.metrics, null); assert.match(o.message, /not a healthy state/);
  const s1 = register(a, 'Assurance Fixture One');
  const s2 = register(a, 'Assurance Fixture Two');
  a.assess(s1.id, 1);
  must(a.inc.register(s2.id, incidentBody()));
  const before = dump(path);
  const r = must(a.ca.evaluate(evalBody(null)));
  assert.equal(r.status, 201); assert.equal(r.replayed, false); assert.equal(r.sourceRecordsChanged, 0);
  assert.match(r.evaluationId, /^CAE-[0-9A-F]{16}$/);
  assert.equal(r.evaluation.health, 'COMPLETE');
  assert.equal(r.evaluation.checksetVersion, CA_CHECKSET_VERSION);
  assert.equal(r.integrity.matches, true); assert.equal(r.integrity.storedSha256, r.integrity.recomputedSha256);
  assert.deepEqual(dump(path), before, 'evaluation read sources only: every non-ca_ table is unchanged (incl. monitoring runs and alerts)');

  const d = must(a.ca.evaluationDetail(r.evaluationId));
  assert.equal(d.metrics.systemsEvaluated.value, '2 of 2');
  assert.equal(d.metrics.systemsWithRiskAssessment.value, '1 of 2');
  assert.equal(d.metrics.openIncidents.value, '1 of 1');
  assert.equal(d.coverage.length, 11);
  const obs = must(a.ca.observations(r.evaluationId, new URLSearchParams(`systemId=${s1.id}&checkId=CA-B-01`))).items;
  assert.equal(obs.length, 1); assert.equal(obs[0].category, 'DOCUMENTED');
  assert.ok(obs[0].sources.every((/** @type {any} */ x) => x.freshness === 'CURRENT_AT_EVALUATION'), JSON.stringify(obs[0].sources));
  const inc = must(a.ca.observations(r.evaluationId, new URLSearchParams(`systemId=${s2.id}&checkId=CA-J-01`))).items;
  assert.equal(inc[0].category, 'OPEN_CONCERN');

  // database-level immutability on every ca_ table
  const refused = (/** @type {string} */ sql) => assert.throws(() => exec(path, sql), /immutable|retained|ABORT|constraint/i, sql);
  for (const t of CONTINUOUS_ASSURANCE_TABLES) { refused(`UPDATE ${t} SET rowid = rowid`); refused(`DELETE FROM ${t}`); }
  assert.equal(must(a.ca.evaluationDetail(r.evaluationId)).integrity.matches, true);
  a.store.close();
});

test('idempotent replay, submission conflict, stale evaluation and a second store instance', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const s = register(a, 'Concurrency Fixture');
  const body = evalBody(null);
  const r1 = must(a.ca.evaluate(body));
  const r2 = must(a.ca.evaluate(body));
  assert.equal(r2.status, 200); assert.equal(r2.replayed, true); assert.equal(r2.evaluationId, r1.evaluationId);
  err(a.ca.evaluate({ ...body, declaredEvaluator: 'Another Synthetic Analyst' }), E.SUBMISSION_CONFLICT);
  const stale = err(a.ca.evaluate(evalBody(null)), E.STALE_EVALUATION);
  assert.equal(stale.currentLatestEvaluationId, r1.evaluationId);
  const b = setup(path); // a second process/tab on the same database
  err(b.ca.evaluate(evalBody(null)), E.STALE_EVALUATION);
  const r3 = must(b.ca.evaluate(evalBody(r1.evaluationId)));
  err(a.ca.evaluate(evalBody(r1.evaluationId)), E.STALE_EVALUATION);
  assert.equal(raw(path, 'SELECT count(*) AS n FROM ca_evaluations')[0].n, 2);
  // a system-scoped evaluation has its own latest pointer
  const rs = must(a.ca.evaluate(evalBody(null, { scope: { kind: 'AI_SYSTEM', systemId: s.id } })));
  assert.equal(rs.evaluation.scope.key, s.id);
  err(a.ca.evaluate(evalBody(null, { scope: { kind: 'AI_SYSTEM', systemId: 'AIS-FFFFFFFFFFFF' } })), E.SYSTEM_NOT_FOUND);
  err(a.ca.compare(new URLSearchParams(`base=${r1.evaluationId}&target=${rs.evaluationId}`)), E.INCOMPATIBLE_SCOPE);
  err(a.ca.compare(new URLSearchParams(`base=${r3.evaluationId}&target=${r1.evaluationId}`)), E.NOT_COMPARABLE);
  const listed = must(a.ca.listEvaluations(new URLSearchParams('scope=ENTERPRISE'))).items;
  assert.deepEqual(listed.map((/** @type {any} */ x) => x.evaluationId), [r3.evaluationId, r1.evaluationId], 'newest first');
  a.store.close(); b.store.close();
});

test('an unreadable source is PARTIAL (never COMPLETE); without the registry FAILED; comparisons are LIMITED or refused', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const s = register(a, 'Outage Fixture');
  must(a.inc.register(s.id, incidentBody()));
  const r1 = must(a.ca.evaluate(evalBody(null)));
  assert.equal(r1.evaluation.health, 'COMPLETE');
  a.store.close();

  const b = setup(path, { failAreas: ['INCIDENTS'] });
  const r2 = must(b.ca.evaluate(evalBody(r1.evaluationId)));
  assert.equal(r2.evaluation.health, 'PARTIAL');
  assert.ok(r2.sourceHealth.some((/** @type {any} */ h) => h.sourceArea === 'INCIDENTS' && h.state !== 'AVAILABLE'));
  const j = must(b.ca.observations(r2.evaluationId, new URLSearchParams('checkId=CA-J-01'))).items;
  assert.deepEqual(j.map((/** @type {any} */ x) => x.category), ['SOURCE_UNAVAILABLE']);
  const c = must(b.ca.compare(new URLSearchParams(`base=${r1.evaluationId}&target=${r2.evaluationId}`)));
  assert.equal(c.comparability, 'LIMITED_SOURCE_UNAVAILABLE');
  assert.equal(c.byPrimary.CONDITION_NO_LONGER_OBSERVED, 0, 'an outage never makes an open incident look resolved');
  assert.ok(c.byPrimary.SOURCE_BECAME_UNAVAILABLE >= 1);
  b.risk.available = false;
  const r3 = must(b.ca.evaluate(evalBody(r2.evaluationId)));
  assert.equal(r3.evaluation.health, 'PARTIAL');
  assert.equal(must(b.ca.observations(r3.evaluationId, new URLSearchParams('checkId=CA-B-01'))).items[0].category, 'SOURCE_UNAVAILABLE');
  b.store.close();

  const f = setup(path, { failAreas: ['REGISTRY'] });
  const r4 = must(f.ca.evaluate(evalBody(r3.evaluationId)));
  assert.equal(r4.evaluation.health, 'FAILED');
  err(f.ca.compare(new URLSearchParams(`base=${r3.evaluationId}&target=${r4.evaluationId}`)), E.NOT_COMPARABLE);
  f.store.close();
});

test('freshness reports changed sources without changing the stored snapshot; comparison says "no longer observed", never remediated', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const s = register(a, 'Freshness Fixture');
  const r1 = must(a.ca.evaluate(evalBody(null)));
  const b01 = () => must(a.ca.observations(r1.evaluationId, new URLSearchParams(`systemId=${s.id}&checkId=CA-A-01`))).items[0];
  assert.equal(b01().sources[0].freshness, 'CURRENT_AT_EVALUATION');
  must(a.registry.change(s.id, 'OWNERSHIP', { owner: 'Synthetic New Owner', reason: 'Synthetic ownership change', expectedRevision: 1, submissionKey: key() }));
  const after = b01();
  assert.equal(after.sources[0].freshness, 'CHANGED_SINCE_EVALUATION');
  assert.equal(after.rationale, b01().rationale);
  assert.match(after.rationale, /AI Platform Team/, 'the stored observation still shows what was observed then');
  assert.equal(must(a.ca.evaluationDetail(r1.evaluationId)).integrity.matches, true, 'the snapshot itself did not change');

  a.assess(s.id, 2, 'ALLOW');
  const r2 = must(a.ca.evaluate(evalBody(r1.evaluationId)));
  const c = must(a.ca.compare(new URLSearchParams(`base=${r1.evaluationId}&target=${r2.evaluationId}`)));
  assert.equal(c.comparability, 'DIRECTLY_COMPARABLE');
  const gone = c.changes.find((/** @type {any} */ x) => x.checkId === 'CA-B-01');
  assert.equal(gone.primary, 'CONDITION_NO_LONGER_OBSERVED');
  assert.match(gone.explanation, /^Condition no longer observed in this evaluation/);
  assert.doesNotMatch(JSON.stringify(c), /remediated"|"RESOLVED"|"FIXED"/);
  assert.ok(c.changes.find((/** @type {any} */ x) => x.checkId === 'CA-A-01').changeTypes.includes('EVIDENCE_REVISION_CHANGED'));
  // a later QW12 assessment supersedes the pinned one
  a.assess(s.id, 2, 'ALLOW');
  const rb = must(a.ca.observations(r2.evaluationId, new URLSearchParams(`systemId=${s.id}&checkId=CA-B-01`))).items[0];
  assert.equal(rb.sources.find((/** @type {any} */ x) => x.sourceType === 'RISK_ASSESSMENT').freshness, 'CHANGED_SINCE_EVALUATION');
  a.risk.available = false;
  const rc = must(a.ca.observations(r2.evaluationId, new URLSearchParams(`systemId=${s.id}&checkId=CA-B-01`))).items[0];
  assert.equal(rc.sources.find((/** @type {any} */ x) => x.sourceType === 'RISK_ASSESSMENT').freshness, 'SOURCE_UNAVAILABLE');
  a.store.close();
});

test('system view, overview and read-only open concerns; snapshots and their digests survive a re-open', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  const s = register(a, 'View Fixture');
  const incident = must(a.inc.register(s.id, incidentBody()));
  const sv0 = must(a.ca.system(s.id));
  assert.equal(sv0.state, 'NOT_EVALUATED'); assert.match(sv0.message, /Nothing is known/);
  const r1 = must(a.ca.evaluate(evalBody(null)));
  const r2 = must(a.ca.evaluate(evalBody(r1.evaluationId)));
  const ov = must(a.ca.overview());
  assert.equal(ov.state, 'EVALUATED');
  assert.equal(ov.latestEnterpriseEvaluation.evaluationId, r2.evaluationId);
  assert.equal(ov.changesSincePrevious.previousEvaluationId, r1.evaluationId);
  assert.equal(ov.checkCount, CHECKS.length);
  assert.ok(Object.values(ov.metrics).every((/** @type {any} */ m) => m.value === 'NOT_DETERMINED' || /^\d+ of \d+$/.test(m.value)));
  assert.ok(!('score' in ov) && !JSON.stringify(ov.metrics).includes('score'));
  const sv = must(a.ca.system(s.id));
  assert.equal(sv.state, 'EVALUATED'); assert.equal(sv.latestEvaluationId, r2.evaluationId);
  assert.equal(sv.history.length, 2);
  assert.equal(sv.changesSincePrevious.previousEvaluationId, r1.evaluationId);
  err(a.ca.system('AIS-FFFFFFFFFFFF'), E.SYSTEM_NOT_FOUND);

  const before = dump(path);
  const oc = must(a.ca.openConcerns(new URLSearchParams()));
  assert.equal(oc.readOnly, true);
  const it = oc.items.find((/** @type {any} */ x) => x.recordType === 'INCIDENT');
  assert.equal(it.recordId, incident.incidentId);
  assert.deepEqual(it.link, { target: 'registered', systemId: s.id, section: 'incidents', recordId: incident.incidentId });
  assert.equal(it.dueState, 'PAST_DUE');
  assert.deepEqual(dump(path), before, 'open concerns are read-only');

  const detail = must(a.ca.evaluationDetail(r1.evaluationId));
  a.store.close();
  const b = setup(path);
  const again = must(b.ca.evaluationDetail(r1.evaluationId));
  assert.deepEqual(again.evaluation, detail.evaluation);
  assert.equal(again.integrity.matches, true);
  assert.equal(again.evaluation.contentSha256, detail.evaluation.contentSha256);
  b.store.close();
});

test('exports: JSON snapshot and CSV carry the statement, limitations and a SHA-256 of the exact bytes', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a, '=HYPERLINK("http://example.invalid") Fixture');
  const r = must(a.ca.evaluate(evalBody(null)));
  const j = must(a.ca.exportEvaluation(r.evaluationId, new URLSearchParams('format=json&kind=snapshot')));
  assert.equal(j.contentSha256, sha(j.body));
  const doc = JSON.parse(j.body);
  assert.equal(doc.evaluationId, r.evaluationId); assert.ok(doc.nonCertificationStatement.length > 20); assert.ok(doc.limitations.length > 0);
  assert.equal(doc.integrity.snapshotContentSha256, r.evaluation.contentSha256);
  assert.ok(doc.observations.every((/** @type {any} */ o) => o.sources.every((/** @type {any} */ s) => typeof s.freshnessAtExport === 'string')));
  const csv = must(a.ca.exportEvaluation(r.evaluationId, new URLSearchParams('format=csv&kind=observations')));
  assert.equal(csv.contentSha256, sha(csv.body));
  assert.ok(csv.body.startsWith('﻿')); assert.match(csv.body, /"# statement"/);
  assert.doesNotMatch(csv.body, /(^|,)"=HYPERLINK/m, 'formula cells are neutralised');
  for (const kind of ['summary', 'sources']) must(a.ca.exportEvaluation(r.evaluationId, new URLSearchParams(`format=csv&kind=${kind}`)));
  err(a.ca.exportEvaluation(r.evaluationId, new URLSearchParams('format=csv&kind=snapshot')), E.INVALID_INPUT);
  err(a.ca.exportEvaluation('CAE-FFFFFFFFFFFFFFFF', new URLSearchParams('format=json&kind=summary')), E.NOT_FOUND);
  const r2 = must(a.ca.evaluate(evalBody(r.evaluationId)));
  const cx = must(a.ca.exportComparison(new URLSearchParams(`base=${r.evaluationId}&target=${r2.evaluationId}&format=csv`)));
  assert.equal(cx.contentSha256, sha(cx.body)); assert.match(cx.body, /not described as remediated/);
  a.store.close();
});

test('a check-set mismatch between two snapshots is refused', () => {
  const path = tempRegistryEnv().AI_SYSTEM_REGISTRY_PATH;
  const a = setup(path);
  register(a, 'Checkset Fixture');
  const r1 = must(a.ca.evaluate(evalBody(null)));
  const r2 = must(a.ca.evaluate(evalBody(r1.evaluationId)));
  // A future check-set version, simulated by a read-only view of the stored snapshot (the stored rows are immutable).
  const store = new Proxy(a.store, { get: (t, p) => (p === 'caSnapshot' ? (/** @type {string} */ id) => {
    const s = t.caSnapshot(id); return id === r2.evaluationId ? { ...s, evaluation: { ...s.evaluation, checksetVersion: 'prasastek-continuous-assurance-2027.01-qw27.1' } } : s;
  } : typeof t[p] === 'function' ? t[p].bind(t) : t[p]) });
  const ca = createContinuousAssuranceService({ store, sha256Hex: sha, now: () => new Date(), latestAssessments: () => ({ ok: true, bySystem: new Map() }), findAssessment: () => ({ ok: true, record: null }), latestAssessment: () => ({ ok: true, record: null }) });
  err(ca.compare(new URLSearchParams(`base=${r1.evaluationId}&target=${r2.evaluationId}`)), E.CHECKSET_MISMATCH);
  a.store.close();
});
