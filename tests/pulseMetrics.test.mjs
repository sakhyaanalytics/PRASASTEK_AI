import test from 'node:test';
import assert from 'node:assert/strict';
import {
  uniqueSystems, riskOf, riskDistribution, statusDistribution, evidenceSummary, controlCoverage,
  referencedControls, findingsSummary, attentionList, filterSystems, classifyHealthOutcome, detectDataSource,
  parseRiskEvent, eventSystemId, findAssessmentEvent,
} from '../src/pulseMetrics.mjs';
import { systems as serverSystems, evidence as serverEvidence } from '../server/data.mjs';

const sys = (id, risk, status, extra = {}) => ({ id, name: `System ${id}`, purpose: 'p', owner: 'Owner', type: 'T', model: 'M', risk, status, evidence: 50, ...extra });

test('registered systems count de-duplicates by id and drops id-less records', () => {
  const list = [sys('A', 'High', 'Review'), sys('A', 'Low', 'Approved'), sys('B', 'Low', 'Approved'), { ...sys('', 'Low', 'Approved') }];
  const unique = uniqueSystems(list);
  assert.equal(unique.length, 2);
  assert.equal(unique[0].risk, 'High', 'first occurrence wins');
});

test('risk distribution groups recorded tiers and keeps canonical zero rows', () => {
  const rows = riskDistribution([sys('A', 'High', 'x'), sys('B', 'high', 'x'), sys('C', 'Medium', 'x')]);
  assert.deepEqual(rows, [
    { label: 'Critical', count: 0 }, { label: 'High', count: 2 }, { label: 'Medium', count: 1 }, { label: 'Low', count: 0 },
  ]);
});

test('missing/blank risk is Unassessed, never defaulted to a tier; unknown labels preserved', () => {
  assert.equal(riskOf({ risk: '' }), 'Unassessed');
  assert.equal(riskOf({}), 'Unassessed');
  const rows = riskDistribution([sys('A', '  ', 'x'), sys('B', 'Severe', 'x')]);
  assert.deepEqual(rows.slice(4), [{ label: 'Severe', count: 1 }, { label: 'Unassessed', count: 1 }]);
  assert.equal(rows.slice(0, 4).reduce((n, r) => n + r.count, 0), 0);
});

test('status distribution contains only statuses present in records', () => {
  assert.deepEqual(statusDistribution([sys('A', 'Low', 'Approved'), sys('B', 'Low', 'Review'), sys('C', 'Low', 'Approved')]),
    [{ label: 'Approved', count: 2 }, { label: 'Review', count: 1 }]);
  assert.deepEqual(statusDistribution([sys('A', 'Low', '')]), [{ label: 'Not recorded', count: 1 }]);
});

test('zero records produce zero counts and no fabricated values', () => {
  assert.equal(uniqueSystems([]).length, 0);
  assert.ok(riskDistribution([]).every((r) => r.count === 0));
  assert.deepEqual(statusDistribution([]), []);
  const ev = evidenceSummary([], []);
  assert.equal(ev.total, 0);
  assert.equal(ev.verified, 0);
  assert.equal(attentionList([], []).length, 0);
  assert.equal(uniqueSystems(undefined).length, 0);
});

test('control coverage denominator = assessed applicable controls only', () => {
  const r = controlCoverage([
    { id: 'C1', applicable: true, result: 'satisfied' },
    { id: 'C2', applicable: true, result: 'failed' },
    { id: 'C3', applicable: true, result: 'not-assessed' },
    { id: 'C4', applicable: false, result: 'satisfied' },
    { id: 'C5', applicable: true, result: 'satisfied' },
  ]);
  assert.equal(r.state, 'assessed');
  assert.equal(r.assessed, 3);
  assert.equal(r.satisfied, 2);
  assert.equal(r.failed, 1);
  assert.equal(r.notAssessed, 1, 'not-assessed is reported separately, not as failed');
  assert.equal(r.percent, 67);
});

test('control coverage is not-assessed (no percentage) without records or assessed applicable controls', () => {
  for (const input of [undefined, null, [], 'x', [{ id: 'C', applicable: true, result: 'not-assessed' }], [{ id: 'C', applicable: false, result: 'satisfied' }]]) {
    const r = controlCoverage(input);
    assert.equal(r.state, 'not-assessed');
    assert.equal(r.percent, null);
  }
});

test('findings are not available when the API has no findings entity', () => {
  assert.deepEqual(findingsSummary(undefined).available, false);
  assert.equal(findingsSummary(undefined).open, null);
  assert.equal(findingsSummary([{ status: 'Open' }, { status: 'Closed' }]).open, 1);
});

test('evidence summary reports recorded statuses and never derives freshness', () => {
  const ev = evidenceSummary(serverEvidence, serverSystems);
  assert.equal(ev.total, 4);
  assert.equal(ev.verified, 2);
  assert.deepEqual(ev.byStatus, [{ label: 'Verified', count: 2 }, { label: 'Review', count: 1 }, { label: 'Expired', count: 1 }]);
  assert.equal(ev.unlinked, 0);
  assert.equal(ev.freshness.available, false);
  assert.equal(referencedControls(serverEvidence), 4);
});

test('existing server fixture: 3 systems, one per risk tier Critical/High/Medium', () => {
  assert.equal(uniqueSystems(serverSystems).length, 3);
  assert.deepEqual(riskDistribution(serverSystems).map((r) => r.count), [1, 1, 1, 0]);
});

test('attention list cites source-backed reasons ordered by severity', () => {
  const list = attentionList(serverSystems, serverEvidence);
  assert.deepEqual(list.map((a) => a.system.id), ['AI-003', 'AI-002']);
  assert.ok(list[0].reasons.includes('Critical risk'));
  assert.ok(list[0].reasons.includes('Status: Blocked'));
  assert.ok(list[0].reasons.includes('Evidence EV-121 expired'));
  assert.ok(!list.some((a) => a.system.id === 'AI-001'), 'approved medium system with verified evidence needs no attention');
});

test('filterSystems combines search, risk and status', () => {
  assert.deepEqual(filterSystems(serverSystems, { search: 'claims' }).map((s) => s.id), ['AI-002']);
  assert.deepEqual(filterSystems(serverSystems, { risk: 'Critical' }).map((s) => s.id), ['AI-003']);
  assert.deepEqual(filterSystems(serverSystems, { status: 'Approved', risk: 'High' }), []);
  assert.equal(filterSystems(serverSystems, { search: 'maya' }).length, 1, 'searches owner');
  assert.equal(filterSystems(serverSystems).length, 3);
});

test('health is connected only for an explicit ok body', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  const ok = classifyHealthOutcome({ ok: true, kind: 'success', status: 200, data: { status: 'ok', mode: 'synthetic-demo', version: '0.3.0' } }, now);
  assert.deepEqual(ok, { state: 'connected', mode: 'synthetic-demo', version: '0.3.0', checkedAt: now.toISOString() });
  for (const outcome of [
    { ok: false, kind: 'network', error: 'down' },
    { ok: false, kind: 'http', status: 503, data: null },
    { ok: true, kind: 'success', status: 200, data: { status: 'degraded' } },
    { ok: true, kind: 'success', status: 200, data: null },
  ]) assert.equal(classifyHealthOutcome(outcome).state, 'unavailable');
});

test('data source is DEMO only when the backend declares a synthetic mode', () => {
  assert.equal(detectDataSource({ mode: 'synthetic-demo' }).label, 'DEMO DATA');
  assert.equal(detectDataSource({ mode: null }).kind, 'unverified');
  assert.equal(detectDataSource(null).kind, 'unverified');
  assert.notEqual(detectDataSource({ mode: 'production' }).label, 'LIVE DATA');
});

// --- QUICKWIN-02: risk-assessment event association -------------------------------------------
const riskEvt = (id, description, at, type = 'RISK') => ({ id, type, description, outcome: 'REVIEW', at });

test('parseRiskEvent accepts only the exact server-generated RISK event format', () => {
  assert.deepEqual(parseRiskEvent(riskEvt('E1', 'AI-002 evaluated: REVIEW_REQUIRED', 't')), { systemId: 'AI-002', decision: 'REVIEW_REQUIRED' });
  assert.deepEqual(parseRiskEvent(riskEvt('E2', 'AI-003 evaluated: BLOCKED', 't')), { systemId: 'AI-003', decision: 'BLOCKED' });
  assert.equal(parseRiskEvent(riskEvt('E3', 'AI-002 evaluated: APPROVED', 't')), null, 'unknown decision value');
  assert.equal(parseRiskEvent(riskEvt('E4', 'AI-002 assessed: REVIEW_REQUIRED', 't')), null, 'client-local wording is not a server event');
  assert.equal(parseRiskEvent(riskEvt('E5', 'AI-002 evaluated: REVIEW_REQUIRED', 't', 'AUTHZ')), null, 'non-RISK type');
  assert.equal(parseRiskEvent(riskEvt('E6', 'prefix AI-002 evaluated: BLOCKED', 't')), null, 'anchored match only');
  assert.equal(parseRiskEvent(riskEvt('E7', 'AI-002 evaluated: BLOCKED <script>', 't')), null);
  assert.equal(parseRiskEvent(null), null);
  assert.equal(parseRiskEvent({ type: 'RISK', description: 42 }), null);
});

test('eventSystemId links an event only to a system present in the latest records', () => {
  const list = [sys('AI-001', 'Medium', 'Approved'), sys('AI-002', 'High', 'Review')];
  assert.equal(eventSystemId(riskEvt('E1', 'AI-002 evaluated: REVIEW_REQUIRED', 't'), list), 'AI-002');
  assert.equal(eventSystemId(riskEvt('E2', 'AI-009 evaluated: BLOCKED', 't'), list), null, 'unknown system: no invented association');
  assert.equal(eventSystemId({ id: 'E3', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: 't' }, list), null);
});

test('findAssessmentEvent returns the newest event matching system and decision, or null', () => {
  const audit = [
    riskEvt('EVT-4103', 'AI-002 evaluated: REVIEW_REQUIRED', '2026-11-28T10:03:00.000Z'),
    riskEvt('EVT-4102', 'AI-003 evaluated: BLOCKED', '2026-11-28T10:02:00.000Z'),
    riskEvt('EVT-4101', 'AI-002 evaluated: REVIEW_REQUIRED', '2026-11-28T10:01:00.000Z'),
  ];
  assert.equal(findAssessmentEvent(audit, { systemId: 'AI-002', decision: 'REVIEW_REQUIRED' })?.id, 'EVT-4103');
  assert.equal(findAssessmentEvent([...audit].reverse(), { systemId: 'AI-002', decision: 'REVIEW_REQUIRED' })?.id, 'EVT-4103', 'order-independent');
  assert.equal(findAssessmentEvent(audit, { systemId: 'AI-002', decision: 'BLOCKED' }), null, 'decision must match');
  assert.equal(findAssessmentEvent(audit, { systemId: 'AI-001', decision: 'ELIGIBLE_FOR_APPROVAL' }), null, 'no event, no substitute');
  assert.equal(findAssessmentEvent(audit, null), null);
  assert.equal(findAssessmentEvent(undefined, { systemId: 'AI-002', decision: 'REVIEW_REQUIRED' }), null);
});
