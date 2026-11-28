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
