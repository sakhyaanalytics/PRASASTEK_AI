import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGovernanceSignals, classifyAssessmentDecision, classifyEvidenceStatus, filterSignals, signalSummary,
  SIGNAL_CLASSES, EVIDENCE_SOURCE, ASSESSMENT_SOURCE, DEFAULT_SIGNAL_FILTERS,
} from '../src/monitoringSignals.mjs';
import { systems as serverSystems, evidence as serverEvidence } from '../server/data.mjs';

// QUICKWIN-05 — derived governance signals over recorded evidence statuses and ledger events.

const AT = '2026-11-28T10:00:00.000Z';
const risk = (id, systemId, decision, at = AT) => ({ id, type: 'RISK', description: `${systemId} evaluated: ${decision}`, outcome: decision === 'BLOCKED' ? 'DENIED' : 'REVIEW', at });

test('server fixture: only non-Verified evidence becomes a signal, with the recorded status kept verbatim', () => {
  const signals = buildGovernanceSignals({ evidence: serverEvidence, audit: [], systems: serverSystems });
  assert.deepEqual(signals.map((s) => [s.recordId, s.recordedStatus, s.classification, s.systemId]), [
    ['EV-115', 'Review', 'Review', 'AI-002'],
    ['EV-121', 'Expired', 'Needs Attention', 'AI-003'],
  ]);
  for (const s of signals) {
    assert.equal(s.kind, 'evidence');
    assert.equal(s.source, EVIDENCE_SOURCE);
    assert.equal(s.observedAt, null, 'evidence has no timestamp; never substitute the current time');
  }
});

test('evidence classification rule is deterministic and never infers expiry', () => {
  assert.equal(classifyEvidenceStatus('Verified'), null);
  assert.equal(classifyEvidenceStatus(' verified '), null);
  assert.equal(classifyEvidenceStatus('Expired'), 'Needs Attention');
  assert.equal(classifyEvidenceStatus('Review'), 'Review');
  assert.equal(classifyEvidenceStatus('Needs Review'), 'Review');
  assert.equal(classifyEvidenceStatus('Quarantined'), 'Unknown');
  assert.equal(classifyEvidenceStatus(''), 'Unknown');
  assert.equal(classifyEvidenceStatus(undefined), 'Unknown');
});

test('unknown or missing evidence status is Unknown and shown as recorded, never upgraded', () => {
  const [a, b] = buildGovernanceSignals({ evidence: [
    { id: 'EV-1', name: 'n', system: 'AI-001', control: '', status: '  ', type: 'PDF' },
    { id: 'EV-2', name: 'n', system: 'AI-001', control: '', status: 'Quarantined', type: 'PDF' },
  ], systems: serverSystems });
  assert.equal(a.classification, 'Unknown');
  assert.equal(a.recordedStatus, 'Not recorded');
  assert.equal(b.classification, 'Unknown');
  assert.equal(b.recordedStatus, 'Quarantined');
});

test('assessment decisions map to labels; never Critical/High or a confirmed finding', () => {
  assert.equal(classifyAssessmentDecision('BLOCKED'), 'Needs Attention');
  assert.equal(classifyAssessmentDecision('REVIEW_REQUIRED'), 'Review');
  assert.equal(classifyAssessmentDecision('ELIGIBLE_FOR_APPROVAL'), 'Information');
  assert.equal(classifyAssessmentDecision('SOMETHING'), 'Unknown');
  const signals = buildGovernanceSignals({
    evidence: serverEvidence,
    audit: [risk('EVT-1', 'AI-002', 'REVIEW_REQUIRED'), risk('EVT-2', 'AI-003', 'BLOCKED'), risk('EVT-3', 'AI-001', 'ELIGIBLE_FOR_APPROVAL')],
    systems: serverSystems,
  });
  for (const s of signals) assert.ok(SIGNAL_CLASSES.includes(s.classification));
  assert.ok(!signals.some((s) => /critical|high|incident|finding|threat/i.test(s.classification + ' ' + s.title)));
});

test('assessment signals come only from RISK ledger events, keep the event time, and link only registered systems', () => {
  const signals = buildGovernanceSignals({
    evidence: [],
    audit: [
      risk('EVT-4101', 'AI-002', 'REVIEW_REQUIRED'),
      risk('EVT-4102', 'AI-777', 'BLOCKED'),
      { id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: AT },
      { id: 'EVT-4103', type: 'MONITOR', description: 'Material model/configuration change detected', outcome: 'REVIEW', at: AT },
    ],
    systems: serverSystems,
  });
  assert.equal(signals.length, 2, 'AUTHZ denials and MONITOR events are activity, not signals or incidents');
  const [known, unknown] = signals;
  assert.deepEqual([known.kind, known.recordId, known.systemId, known.rawSystemId, known.recordedStatus, known.observedAt, known.source],
    ['assessment', 'EVT-4101', 'AI-002', 'AI-002', 'REVIEW_REQUIRED', AT, ASSESSMENT_SOURCE]);
  assert.equal(unknown.systemId, null, 'AI-777 is not in the registry, so no link is invented');
  assert.equal(unknown.rawSystemId, 'AI-777');
});

test('a RISK event in an unrecognized format is Unknown with no inferred system or decision', () => {
  const [s] = buildGovernanceSignals({ audit: [{ id: 'EVT-9', type: 'RISK', description: 'AI-002 assessed: REVIEW_REQUIRED', outcome: 'REVIEW', at: 'not-a-date' }], systems: serverSystems });
  assert.equal(s.classification, 'Unknown');
  assert.equal(s.systemId, null);
  assert.equal(s.rawSystemId, null);
  assert.equal(s.recordedStatus, 'Not recorded');
  assert.equal(s.observedAt, null, 'an unparseable time is not shown');
});

test('evidence linking: unregistered or missing system ids and missing record ids are kept as unknown', () => {
  const signals = buildGovernanceSignals({ evidence: [
    { id: 'EV-900', name: 'x', system: 'AI-099', control: '', status: 'Review', type: 'CSV' },
    { id: '', name: 'x', system: '', control: '', status: 'Expired', type: 'CSV' },
  ], systems: serverSystems });
  assert.deepEqual([signals[0].systemId, signals[0].rawSystemId], [null, 'AI-099']);
  assert.deepEqual([signals[1].recordId, signals[1].systemId, signals[1].rawSystemId], [null, null, null]);
});

test('malformed and empty sources yield no signals and never throw', () => {
  assert.deepEqual(buildGovernanceSignals(), []);
  assert.deepEqual(buildGovernanceSignals({ evidence: 'x', audit: { a: 1 }, systems: null }), []);
  assert.deepEqual(buildGovernanceSignals({ evidence: [null, 4, 'EV'], audit: [null, 'RISK'], systems: [] }), []);
  assert.deepEqual(signalSummary([], undefined), { evidenceSignals: 0, evidenceTotal: 0, assessmentEvents: 0 });
});

test('duplicate record ids still get unique, stable keys', () => {
  const ev = { id: 'EV-1', name: 'n', system: 'AI-001', control: '', status: 'Review', type: 'PDF' };
  const keys = buildGovernanceSignals({ evidence: [ev, ev, ev], systems: serverSystems }).map((s) => s.key);
  assert.deepEqual(keys, ['ev-EV-1', 'ev-EV-1-2', 'ev-EV-1-3']);
});

test('summary keeps evidence records and ledger events as separate measurements', () => {
  const signals = buildGovernanceSignals({ evidence: serverEvidence, audit: [risk('EVT-1', 'AI-002', 'REVIEW_REQUIRED')], systems: serverSystems });
  assert.deepEqual(signalSummary(signals, serverEvidence), { evidenceSignals: 2, evidenceTotal: 4, assessmentEvents: 1 });
});

test('filtering by classification, source type and search (including registered system name)', () => {
  const signals = buildGovernanceSignals({ evidence: serverEvidence, audit: [risk('EVT-1', 'AI-002', 'REVIEW_REQUIRED')], systems: serverSystems });
  const name = (id) => serverSystems.find((s) => s.id === id)?.name ?? null;
  assert.deepEqual(filterSignals(signals, { classification: 'Needs Attention' }).map((s) => s.recordId), ['EV-121']);
  assert.deepEqual(filterSignals(signals, { kind: 'assessment' }).map((s) => s.recordId), ['EVT-1']);
  assert.deepEqual(filterSignals(signals, { search: 'claims decision' }, name).map((s) => s.recordId), ['EV-115', 'EVT-1']);
  assert.deepEqual(filterSignals(signals, { search: 'ev-121' }).map((s) => s.recordId), ['EV-121']);
  assert.equal(filterSignals(signals, DEFAULT_SIGNAL_FILTERS).length, signals.length);
  assert.deepEqual(filterSignals(signals, { search: 'nothing-matches' }), []);
});

// QUICKWIN-08 — persisted assessment records (GET /api/governance/assessment-history) become
// assessment signals through the SAME decision rule, de-duplicated against linked ledger entries.
import { PERSISTED_ASSESSMENT_SOURCE } from '../src/monitoringSignals.mjs';
import { isHistoryRecord } from '../src/assessmentHistoryClient.mjs';

const gid = (n) => `gae_00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const rec = (seq, aiSystemId, decision, recordedAt = new Date(Date.UTC(2026, 10, 30, 9, seq)).toISOString()) => ({
  schemaVersion: 1, eventId: gid(seq), sequence: seq, eventType: 'risk.assessment.completed', aiSystemId, decision,
  policyVersion: 'demo-v1', recordedAt, source: 'synthetic-demonstration', actorSubject: null, actorVerification: 'unverified',
});
const linked = (id, r) => ({ ...risk(id, r.aiSystemId, r.decision, r.recordedAt), assessmentEventId: r.eventId });

test('QW08: a persisted record becomes one assessment signal with its event id, system, decision and recorded time', () => {
  const r = rec(1, 'AI-002', 'REVIEW_REQUIRED');
  assert.ok(isHistoryRecord(r), 'fixture matches the exact server record shape');
  const signals = buildGovernanceSignals({ evidence: [], audit: [], systems: serverSystems, assessments: [r] });
  assert.equal(signals.length, 1);
  const [s] = signals;
  assert.deepEqual([s.kind, s.origin, s.recordId, s.systemId, s.rawSystemId, s.recordedStatus, s.observedAt, s.source, s.classification],
    ['assessment', 'persisted', r.eventId, 'AI-002', 'AI-002', 'REVIEW_REQUIRED', r.recordedAt, PERSISTED_ASSESSMENT_SOURCE, 'Review']);
  assert.equal(s.title, 'Risk assessment recorded REVIEW_REQUIRED');
  assert.equal(s.detail, 'AI-002 evaluated: REVIEW_REQUIRED · policy demo-v1');
});

test('QW08: persisted decisions use the existing classification rule exactly (no new severity)', () => {
  const signals = buildGovernanceSignals({ systems: serverSystems, assessments: [rec(3, 'AI-003', 'BLOCKED'), rec(2, 'AI-002', 'REVIEW_REQUIRED'), rec(1, 'AI-001', 'ELIGIBLE_FOR_APPROVAL')] });
  for (const s of signals) assert.equal(s.classification, classifyAssessmentDecision(s.recordedStatus));
  assert.deepEqual(signals.map((s) => s.classification), ['Needs Attention', 'Review', 'Information']);
  assert.ok(!signals.some((s) => /critical|high|incident|finding|threat|violation/i.test(s.classification + ' ' + s.title + ' ' + s.detail)));
});

test('QW08: a ledger entry linked by assessmentEventId is not duplicated; unlinked ledger entries are kept', () => {
  const r = rec(1, 'AI-002', 'REVIEW_REQUIRED');
  const signals = buildGovernanceSignals({ systems: serverSystems, assessments: [r], audit: [linked('EVT-4101', r), risk('EVT-4050', 'AI-001', 'ELIGIBLE_FOR_APPROVAL', '2026-11-30T08:00:00.000Z')] });
  assert.deepEqual(signals.map((s) => [s.origin, s.recordId]), [['persisted', r.eventId], ['ledger', 'EVT-4050']]);
  // Duplicate persisted records (same eventId) also collapse to one signal.
  assert.equal(buildGovernanceSignals({ systems: serverSystems, assessments: [r, { ...r }] }).length, 1);
});

test('QW08: without history (failure/omitted) the ledger rule is unchanged, so behaviour falls back exactly', () => {
  const r = rec(1, 'AI-002', 'REVIEW_REQUIRED');
  const audit = [linked('EVT-4101', r)];
  for (const assessments of [undefined, null, 'oops', []]) {
    const [s] = buildGovernanceSignals({ systems: serverSystems, audit, assessments });
    assert.deepEqual([s.origin, s.recordId, s.source, s.recordedStatus], ['ledger', 'EVT-4101', ASSESSMENT_SOURCE, 'REVIEW_REQUIRED']);
  }
});

test('QW08: after a restart (empty ledger) assessment signals are rebuilt from persisted records alone', () => {
  const records = [rec(2, 'AI-003', 'BLOCKED'), rec(1, 'AI-002', 'REVIEW_REQUIRED')];
  const before = buildGovernanceSignals({ systems: serverSystems, assessments: records, audit: records.map((r, i) => linked('EVT-41' + i, r)) });
  const after = buildGovernanceSignals({ systems: serverSystems, assessments: structuredClone(records), audit: [] });
  assert.deepEqual(after, before, 'identical signals (key, id, time, system, classification) before and after');
});

test('QW08: multiple records are ordered newest-first by recorded time, stable on ties, deterministic', () => {
  const tie = '2026-11-30T10:00:00.000Z';
  const records = [rec(4, 'AI-001', 'ELIGIBLE_FOR_APPROVAL', tie), rec(3, 'AI-002', 'REVIEW_REQUIRED', tie), rec(2, 'AI-003', 'BLOCKED', '2026-11-30T09:00:00.000Z')];
  const audit = [risk('EVT-9', 'AI-002', 'REVIEW_REQUIRED', '2026-11-30T09:30:00.000Z'), risk('EVT-8', 'AI-002', 'BLOCKED', 'bad-time')];
  const ids = () => buildGovernanceSignals({ evidence: serverEvidence, systems: serverSystems, assessments: records, audit }).map((s) => s.recordId);
  const first = ids();
  assert.deepEqual(first.slice(-5), [gid(4), gid(3), 'EVT-9', gid(2), 'EVT-8'], 'untimed ledger entry sorts last');
  assert.deepEqual(first.slice(0, 2), ['EV-115', 'EV-121'], 'evidence signals keep their existing position and order');
  assert.deepEqual(ids(), first);
});

test('QW08: unregistered or invalid system association is never linked; invalid event ids are skipped', () => {
  const signals = buildGovernanceSignals({ systems: serverSystems, assessments: [rec(2, 'AI-777', 'BLOCKED'), { ...rec(1, 'AI-002', 'BLOCKED'), eventId: 'EVT-1' }, null, 7] });
  assert.equal(signals.length, 1);
  assert.deepEqual([signals[0].rawSystemId, signals[0].systemId], ['AI-777', null]);
  const noSystems = buildGovernanceSignals({ assessments: [rec(1, 'AI-002', 'REVIEW_REQUIRED')] });
  assert.equal(noSystems[0].systemId, null, 'no registry loaded => no link invented');
});

test('QW08: evidence signals and non-assessment ledger events are unaffected by persisted history', () => {
  const audit = [{ id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: AT }, { id: 'EVT-4103', type: 'MONITOR', description: 'Material model/configuration change detected', outcome: 'REVIEW', at: AT }];
  const without = buildGovernanceSignals({ evidence: serverEvidence, audit, systems: serverSystems });
  const withHist = buildGovernanceSignals({ evidence: serverEvidence, audit, systems: serverSystems, assessments: [rec(1, 'AI-002', 'REVIEW_REQUIRED')] });
  assert.deepEqual(withHist.filter((s) => s.kind === 'evidence'), without.filter((s) => s.kind === 'evidence'));
  assert.equal(withHist.filter((s) => s.kind === 'assessment').length, 1, 'AUTHZ/MONITOR stay activity, not signals');
  assert.deepEqual(signalSummary(withHist, serverEvidence), { evidenceSignals: 2, evidenceTotal: 4, assessmentEvents: 1 });
});

test('QW08: deriving signals never mutates the input records or registry (no governance status change)', () => {
  const systems = structuredClone(serverSystems);
  const records = [rec(1, 'AI-002', 'BLOCKED')];
  const snapshot = structuredClone({ systems, records });
  buildGovernanceSignals({ evidence: serverEvidence, systems, assessments: records, audit: [] });
  assert.deepEqual({ systems, records }, snapshot);
  assert.equal(systems.find((s) => s.id === 'AI-002').risk, serverSystems.find((s) => s.id === 'AI-002').risk);
});

test('QW08: persisted signals are searchable and filterable like other assessment signals', () => {
  const signals = buildGovernanceSignals({ evidence: serverEvidence, systems: serverSystems, assessments: [rec(1, 'AI-002', 'REVIEW_REQUIRED')] });
  const name = (id) => serverSystems.find((s) => s.id === id)?.name ?? null;
  assert.deepEqual(filterSignals(signals, { kind: 'assessment' }).map((s) => s.recordId), [gid(1)]);
  assert.deepEqual(filterSignals(signals, { search: gid(1) }).map((s) => s.recordId), [gid(1)]);
  assert.deepEqual(filterSignals(signals, { search: 'claims decision', kind: 'assessment' }, name).map((s) => s.recordId), [gid(1)]);
});
