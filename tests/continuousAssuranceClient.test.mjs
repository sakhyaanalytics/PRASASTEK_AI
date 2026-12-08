// QUICKWIN-26 — client helpers for unified continuous assurance: every response is shape-validated before display and
// any verdict, score, certification, verified identity, changed source record, "remediated" wording or altered boundary
// is refused. Exports must be verified attachments (attachment + exact-byte SHA-256). Response fixtures were captured
// from the real local service (synthetic records only); expected values are written out independently.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as C from '../src/continuousAssuranceClient.mjs';
import * as K from '../server/contracts/continuousAssuranceContract.mjs';
import { CHANGE_EXPLANATIONS } from '../server/domain/continuousAssurance.mjs';

const FIX = JSON.parse(fs.readFileSync(new URL('./fixtures/continuousAssuranceResponses.json', import.meta.url), 'utf8'));
const clone = (/** @type {any} */ x) => structuredClone(x);
const ok = (/** @type {any} */ data) => ({ ok: true, kind: 'success', status: 200, data });
const EV = FIX.detail.evaluation.evaluationId;
const SYS = FIX.system.system.systemId;
const shaHex = (/** @type {string} */ t) => createHash('sha256').update(t).digest('hex');

test('labels cover every server enum (no unlabeled state can be shown)', () => {
  assert.deepEqual(Object.keys(C.CATEGORY_LABELS).sort(), [...K.OBSERVATION_CATEGORIES].sort());
  assert.deepEqual(Object.keys(C.APPLICABILITY_LABELS).sort(), [...K.APPLICABILITY_STATES].sort());
  assert.deepEqual(Object.keys(C.HEALTH_LABELS).sort(), [...K.EVALUATION_HEALTH].sort());
  assert.deepEqual(Object.keys(C.FRESHNESS_LABELS).sort(), [...K.FRESHNESS_STATES].sort());
  assert.deepEqual(Object.keys(C.CHANGE_LABELS).sort(), [...K.CHANGE_TYPES].sort());
  assert.deepEqual(Object.keys(C.COMPARABILITY_LABELS).sort(), [...K.COMPARABILITY].sort());
  assert.deepEqual(Object.keys(C.AREA_STATE_LABELS).sort(), [...K.SOURCE_AVAILABILITY].sort());
  assert.deepEqual(Object.keys(C.DIGEST_KIND_LABELS).sort(), [...K.DIGEST_KINDS].sort());
  assert.equal(C.CHANGE_LABELS.CONDITION_NO_LONGER_OBSERVED, 'Condition no longer observed in this evaluation');
  for (const v of [...Object.values(C.CHANGE_LABELS), ...Object.values(C.CATEGORY_LABELS), ...Object.values(C.HEALTH_LABELS)]) assert.doesNotMatch(v, /remediated|resolved|fixed|compliant|certified|pass(ed)?\b|score/i, v);
  assert.equal(C.caPath('evaluations', EV, 'observations', { systemId: SYS, category: '' }), `/governance/continuous-assurance/evaluations/${EV}/observations?systemId=${SYS}`);
});

test('real responses are accepted', () => {
  assert.equal(C.classifyChecksOutcome(ok(FIX.checks)).ok, true);
  assert.equal(C.classifyOverviewOutcome(ok(FIX.overview)).ok, true);
  assert.equal(C.classifyEvaluationListOutcome(ok(FIX.list)).ok, true);
  assert.equal(C.classifyEvaluationDetailOutcome(ok(FIX.detail), EV).ok, true);
  assert.equal(C.classifyEvaluateOutcome(ok(FIX.evaluate)).ok, true);
  assert.equal(C.classifyObservationsOutcome(ok(FIX.observations), FIX.observations.evaluationId).ok, true);
  assert.equal(C.classifySourcesOutcome(ok(FIX.sources), FIX.sources.evaluationId).ok, true);
  assert.equal(C.classifyCompareOutcome(ok(FIX.compare), FIX.compare.base.evaluationId, FIX.compare.target.evaluationId).ok, true);
  assert.equal(C.classifySystemOutcome(ok(FIX.system), SYS).ok, true);
  assert.equal(C.classifyOpenConcernsOutcome(ok(FIX.openConcerns)).ok, true);
});

test('a forged verdict, score, certification or verified identity is refused', () => {
  const refuse = (/** @type {any} */ r) => { assert.equal(r.ok, false); assert.match(r.message, /unexpected shape, so nothing was shown/); };
  for (const [k, v] of [['score', 92], ['verdict', 'PASS'], ['compliant', true], ['certified', true], ['assuranceScore', 'A']]) {
    const d = clone(FIX.detail); d.evaluation[k] = v; refuse(C.classifyEvaluationDetailOutcome(ok(d), EV));
    const m = clone(FIX.detail); m.metrics.systemsEvaluated[k] = v; refuse(C.classifyEvaluationDetailOutcome(ok(m), EV));
    const o = clone(FIX.observations); o.items[0][k] = v; refuse(C.classifyObservationsOutcome(ok(o), FIX.observations.evaluationId));
  }
  const id = clone(FIX.detail); id.evaluation.evaluatorIdentity = 'VERIFIED'; refuse(C.classifyEvaluationDetailOutcome(ok(id), EV));
  for (const [k, v] of [['complianceDetermination', 'PERFORMED'], ['certification', 'PERFORMED'], ['assuranceScore', 'COMPUTED'], ['sourceRecordEffect', 'UPDATED'], ['remediation', 'RECORDED'], ['identity', 'VERIFIED']]) {
    const b = clone(FIX.overview); b.boundary[k] = v; refuse(C.classifyOverviewOutcome(ok(b)));
  }
  const ns = clone(FIX.overview); ns.nonCertificationStatement = 'Certified compliant.'; refuse(C.classifyOverviewOutcome(ok(ns)));
  const changed = clone(FIX.evaluate); changed.sourceRecordsChanged = 1; refuse(C.classifyEvaluateOutcome(ok(changed)));
});

test('metrics: only "n of d" or NOT_DETERMINED with a reason; never a percentage', () => {
  assert.equal(C.isMetric({ count: 1, denominator: 2, population: 'p', value: '1 of 2' }), true);
  assert.equal(C.isMetric({ count: 0, denominator: 0, population: 'p', value: 'NOT_DETERMINED', notDeterminedReason: 'empty' }), true);
  assert.equal(C.isMetric({ count: 1, denominator: 2, population: 'p', value: 'NOT_DETERMINED', notDeterminedReason: 'source down' }), true);
  assert.equal(C.isMetric({ count: 1, denominator: 2, population: 'p', value: '50%' }), false);
  assert.equal(C.isMetric({ count: 1, denominator: 2, population: 'p', value: 'NOT_DETERMINED' }), false, 'NOT_DETERMINED with a population needs a reason');
  assert.equal(C.isMetric({ count: 3, denominator: 2, population: 'p', value: '3 of 2' }), false);
  assert.equal(C.isMetric({ count: 1, denominator: 2, value: '1 of 2' }), false, 'a metric must name its population');
  assert.equal(C.metricText({ value: 'NOT_DETERMINED', notDeterminedReason: 'The population is empty.' }), 'Not determined — The population is empty.');
  assert.equal(C.metricText({ value: '2 of 3' }), '2 of 3');
});

test('health honesty: COMPLETE with an unread source, or FAILED with a readable registry, is refused', () => {
  const d = clone(FIX.detail); d.sourceHealth[0].state = 'FAILED';
  assert.equal(C.classifyEvaluationDetailOutcome(ok(d), EV).ok, false);
  const f = clone(FIX.detail); f.evaluation.health = 'FAILED';
  assert.equal(C.classifyEvaluationDetailOutcome(ok(f), EV).ok, false);
  const p = clone(FIX.detail); p.evaluation.health = 'PARTIAL'; p.sourceHealth[0].state = 'UNAVAILABLE';
  assert.equal(C.classifyEvaluationDetailOutcome(ok(p), EV).ok, true, 'PARTIAL with an unread source is shown honestly');
  const i = clone(FIX.detail); i.integrity.matches = true; i.integrity.recomputedSha256 = 'f'.repeat(64);
  assert.equal(C.classifyEvaluationDetailOutcome(ok(i), EV).ok, false, 'an integrity result must be consistent with its digests');
  const su = clone(FIX.observations); su.items[0].category = 'SOURCE_UNAVAILABLE';
  assert.equal(C.classifyObservationsOutcome(ok(su), FIX.observations.evaluationId).ok, false, 'a SOURCE_UNAVAILABLE observation can never carry EVALUATED health');
});

test('comparison wording: no change is ever called remediated, resolved or fixed', () => {
  for (const [k, text] of Object.entries(CHANGE_EXPLANATIONS)) {
    const c = clone(FIX.compare); c.changes[0].primary = k; c.changes[0].changeTypes = [k]; c.changes[0].explanation = text;
    c.byPrimary = Object.fromEntries(Object.keys(C.CHANGE_LABELS).map((x) => [x, c.changes.filter((/** @type {any} */ y) => y.primary === x).length]));
    assert.equal(C.classifyCompareOutcome(ok(c), c.base.evaluationId, c.target.evaluationId).ok, true, k);
  }
  for (const text of ['The issue was remediated.', 'Resolved.', 'Fixed by the owner.']) {
    const c = clone(FIX.compare); c.changes[0].explanation = text;
    assert.equal(C.classifyCompareOutcome(ok(c), c.base.evaluationId, c.target.evaluationId).ok, false, text);
  }
  const mixed = clone(FIX.compare); mixed.target.scope = { kind: 'AI_SYSTEM', systemId: SYS, key: SYS };
  assert.equal(C.classifyCompareOutcome(ok(mixed), mixed.base.evaluationId, mixed.target.evaluationId).ok, false, 'different scopes are never compared');
  const ver = clone(FIX.compare); ver.target.checksetVersion = 'other';
  assert.equal(C.classifyCompareOutcome(ok(ver), ver.base.evaluationId, ver.target.evaluationId).ok, false);
});

test('failures are never shown as success; a stale evaluation reports the current latest id', () => {
  const stale = C.classifyEvaluateOutcome({ ok: false, kind: 'http', status: 409, data: { error: 'A newer evaluation exists.', code: 'CONTINUOUS_ASSURANCE_STALE_EVALUATION', currentLatestEvaluationId: EV } });
  assert.equal(stale.ok, false); assert.equal(/** @type {any} */ (stale).code, 'CONTINUOUS_ASSURANCE_STALE_EVALUATION'); assert.equal(/** @type {any} */ (stale).currentLatestEvaluationId, EV);
  assert.match(/** @type {any} */ (C.classifyOverviewOutcome({ ok: false, kind: 'network', error: 'x' })).message, /could not be reached/);
  assert.equal(C.classifyOverviewOutcome(ok(null)).ok, false);
  assert.equal(C.classifyEvaluationDetailOutcome(ok(FIX.detail), 'CAE-0000000000000000').ok, false, 'a detail for another id is refused');
  const oc = clone(FIX.openConcerns); oc.readOnly = false; assert.equal(C.classifyOpenConcernsOutcome(ok(oc)).ok, false);
  const od = clone(FIX.openConcerns); od.items[0].dueDate = null; od.items[0].dueState = 'PAST_DUE'; assert.equal(C.classifyOpenConcernsOutcome(ok(od)).ok, false, 'a missing date is never past due');
});

test('export download: attachment + exact-byte SHA-256 required; a mismatch is never saved', async () => {
  const body = '﻿"# statement","x"\r\n';
  const mk = (/** @type {Record<string, string>} */ h, status = 200) => async () => new Response(body, { status, headers: h });
  const good = await C.downloadCaExport('/x', { fetch: /** @type {any} */ (mk({ 'content-disposition': 'attachment; filename="prasastek-continuous-assurance-x.csv"', 'x-continuous-assurance-export-sha256': shaHex(body), 'content-type': 'text/csv; charset=utf-8' })), apiBaseUrl: '' });
  assert.equal(good.ok, true); assert.equal(/** @type {any} */ (good).fileName, 'prasastek-continuous-assurance-x.csv'); assert.equal(/** @type {any} */ (good).digestChecked, true);
  const wrong = await C.downloadCaExport('/x', { fetch: /** @type {any} */ (mk({ 'content-disposition': 'attachment; filename="a.csv"', 'x-continuous-assurance-export-sha256': 'a'.repeat(64) })), apiBaseUrl: '' });
  assert.equal(wrong.ok, false); assert.match(/** @type {any} */ (wrong).message, /did not match/);
  const inline = await C.downloadCaExport('/x', { fetch: /** @type {any} */ (mk({ 'content-disposition': 'inline', 'x-continuous-assurance-export-sha256': shaHex(body) })), apiBaseUrl: '' });
  assert.equal(inline.ok, false);
  const refused = await C.downloadCaExport('/x', { fetch: async () => new Response(JSON.stringify({ error: 'Export too large.' }), { status: 413 }), apiBaseUrl: '' });
  assert.deepEqual(refused, { ok: false, message: 'Export too large.' });
  const down = await C.downloadCaExport('/x', { fetch: async () => { throw new Error('offline'); }, apiBaseUrl: '' });
  assert.equal(down.ok, false);
});

test('tones never present an unavailable source or a partial evaluation as healthy', () => {
  assert.equal(C.categoryTone('SOURCE_UNAVAILABLE'), 'bad'); assert.equal(C.categoryTone('DOCUMENTED'), 'ok'); assert.equal(C.categoryTone('NOT_DETERMINED'), 'muted');
  assert.equal(C.healthTone('PARTIAL'), 'warn'); assert.equal(C.healthTone('FAILED'), 'bad');
  assert.equal(C.freshnessTone('SOURCE_UNAVAILABLE'), 'bad'); assert.equal(C.freshnessTone('CHANGED_SINCE_EVALUATION'), 'warn');
  assert.equal(C.changeTone('SOURCE_BECAME_UNAVAILABLE'), 'bad'); assert.notEqual(C.changeTone('CONDITION_NO_LONGER_OBSERVED'), 'ok', 'no longer observed is not shown as a success');
});

test('source links open the authoritative workflow (never an edit), or nothing when no record can be opened', () => {
  const S = 'AIS-0123456789AB';
  assert.deepEqual(C.sourceLink({ sourceType: 'INCIDENT', sourceArea: 'INCIDENTS', sourceId: 'INC-1', sourceSystemId: S }, null), { target: 'registered', systemId: S, section: 'incidents', recordId: 'INC-1' });
  assert.deepEqual(C.sourceLink({ sourceType: 'GOM_ESCALATION', sourceArea: 'OPERATING_MODEL', sourceId: 'GES-1', sourceSystemId: null }, null), { target: 'operating', systemId: null, section: null, recordId: 'GES-1' });
  assert.equal(C.sourceLink({ sourceType: 'MONITORING_RUN', sourceArea: 'MONITORING', sourceId: 'run', sourceSystemId: null }, S)?.target, 'monitoring');
  assert.equal(C.sourceLink({ sourceType: 'SOURCE_AREA', sourceArea: 'INCIDENTS', sourceId: null, sourceSystemId: null }, S), null, 'an unavailable source area has nothing to open');
  assert.equal(C.sourceLink({ sourceType: 'EVIDENCE', sourceArea: 'EVIDENCE', sourceId: 'E-1', sourceSystemId: null }, null), null);
  assert.equal(C.sourceLink({ sourceType: 'EVIDENCE', sourceArea: 'EVIDENCE', sourceId: 'E-1', sourceSystemId: 'javascript:alert(1)' }, null), null, 'a malformed system id is never linked');
  for (const area of Object.keys(K.SOURCE_AREAS)) if (!['MONITORING', 'OPERATING_MODEL'].includes(area)) assert.ok(Object.hasOwn(C.AREA_SECTIONS, area), area);
  assert.equal(C.linkText({ target: 'registered', section: 'system' }), 'Open AI Registry record');
});
