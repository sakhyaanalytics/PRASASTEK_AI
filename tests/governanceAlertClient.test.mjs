import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alertListPath, acknowledgmentsPath, systemAlertsPath, classifyAlertListOutcome, classifyAlertDetailOutcome, classifyAcknowledgmentOutcome, classifyEvaluationOutcome,
  classifyLatestEvaluationOutcome, classifySystemAlertsOutcome, validateAckDraft, toAckRequest, runSummaryText, ACK_LIMITATION, STATUS_LABELS,
} from '../src/governanceAlertClient.mjs';

// QUICKWIN-16 — governance alert client: paths, exact-shape validation (verified actors, acknowledged-but-
// cleared contradictions and unknown severities are refused, never shown), honest evaluation outcomes and
// acknowledgment drafts.

const AT = '2026-12-01T10:00:00.000Z';
const SYS = 'AIS-0123456789AB';
const alert = (over = {}) => ({
  alertId: 'GAL-0000000000000001', systemId: SYS, ruleId: 'GMR-RISK-001', ruleVersion: 1, ruleName: 'Blocked risk assessment', severity: 'CRITICAL', category: 'RISK_ASSESSMENT', sourceType: 'RISK_ASSESSMENT',
  sourceRecordId: 'gae_x', sourceRevision: 'gae_x', title: 'Blocked', description: 'd', context: { decision: 'BLOCKED' }, conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null,
  acknowledgmentNote: null, acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT', firstDetectedAt: AT, occurrence: 1, occurrenceDetectedAt: AT, lastEvaluatedAt: AT,
  lastEvaluationId: 'GER-0000000000000001', clearedAt: null, clearReason: null, updatedAt: AT, revision: 1, status: 'OPEN', sourceLink: { systemId: SYS, section: 'assessment', recordType: 'RISK_ASSESSMENT', recordId: 'gae_x' }, ...over,
});
const counts = { total: 1, active: 1, open: 1, acknowledged: 0, cleared: 0, critical: 1, high: 0, warning: 0, info: 0, sourceUnavailable: 0 };
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });
const run = (over = {}) => ({ runId: 'GER-0000000000000001', rulesetVersion: 'v', trigger: 'MANUAL', startedAt: AT, completedAt: AT, outcome: 'COMPLETED', systemsEvaluated: 1, recordsEvaluated: 3,
  ruleResults: [{ ruleId: 'GMR-RISK-001', ruleVersion: 1, status: 'EVALUATED', triggered: 1 }], newAlerts: 1, recurredAlerts: 0, sourceChanges: 0, existingActive: 0, clearedAlerts: 0, unavailableAlerts: 0, errors: [], repeatCount: 1, lastRepeatedAt: null, ...over });

test('paths and filters are encoded; "All" filters are omitted', () => {
  assert.equal(alertListPath({ severity: 'CRITICAL', status: 'All', systemId: SYS }), `/governance/alerts?severity=CRITICAL&systemId=${SYS}&limit=200`);
  assert.equal(acknowledgmentsPath('GAL-1'), '/governance/alerts/GAL-1/acknowledgments');
  assert.equal(systemAlertsPath('AIS-1/..'), '/registry/systems/AIS-1%2F../governance-alerts');
});

test('alert list: valid shape accepted; verified actor, contradictory states and unknown severity refused', () => {
  assert.equal(classifyAlertListOutcome(ok({ alerts: [alert()], total: 1, counts })).ok, true);
  for (const bad of [alert({ acknowledgedBy: 'alice' }), alert({ actorVerification: 'verified' }), alert({ severity: 'LOW' }), alert({ status: 'CLEARED' }),
    alert({ acknowledgment: 'ACKNOWLEDGED' }), alert({ conditionState: 'CLEARED', status: 'CLEARED' })]) {
    const r = classifyAlertListOutcome(ok({ alerts: [bad], total: 1, counts }));
    assert.equal(r.ok, false); assert.match(r.message, /unexpected shape/);
  }
  assert.equal(classifyAlertListOutcome(ok({ alerts: [alert()], total: 1, counts: { ...counts, active: 5 } })).ok, false, 'inconsistent counts refused');
  const http = classifyAlertListOutcome({ ok: false, kind: 'http', status: 503, data: { error: 'Governance alert storage is unavailable.', code: 'GOVERNANCE_ALERT_UNAVAILABLE' } });
  assert.equal(http.ok, false); assert.equal(http.code, 'GOVERNANCE_ALERT_UNAVAILABLE');
  assert.match(classifyAlertListOutcome({ ok: false, kind: 'network', error: 'x' }).message, /could not be reached/);
  assert.equal(classifySystemAlertsOutcome(ok({ systemId: SYS, alerts: [alert({ systemId: 'AIS-FFFFFFFFFFFF', sourceLink: { systemId: 'AIS-FFFFFFFFFFFF', section: 'assessment', recordType: 'x', recordId: 'y' } })], counts }), SYS).ok, false, 'another system refused');
});

test('acknowledgment response must leave the condition ACTIVE; anything else is refused', () => {
  const acked = alert({ acknowledgment: 'ACKNOWLEDGED', acknowledgedAt: AT, acknowledgmentNote: 'Seen', status: 'ACKNOWLEDGED', revision: 2 });
  const event = { eventId: 'GAH-0000000000000001', alertId: acked.alertId, systemId: SYS, eventType: 'ACKNOWLEDGED', previousStatus: 'OPEN', newStatus: 'ACKNOWLEDGED', sourceRevision: 'gae_x', evaluationId: null, note: 'Seen', recordedAt: AT, resultingRevision: 2, recordedBy: null, actorVerification: 'unverified' };
  assert.equal(classifyAcknowledgmentOutcome(ok({ alert: acked, event, replayed: false }), acked.alertId).ok, true);
  const clearedByAck = { ...acked, conditionState: 'CLEARED', clearedAt: AT, clearReason: 'x', evaluationResult: 'CONDITION_ABSENT', status: 'CLEARED' };
  assert.equal(classifyAcknowledgmentOutcome(ok({ alert: clearedByAck, event, replayed: false }), acked.alertId).ok, false);
  assert.equal(classifyAcknowledgmentOutcome(ok({ alert: acked, event: { ...event, recordedBy: 'alice' }, replayed: false }), acked.alertId).ok, false);
  assert.match(ACK_LIMITATION, /actor identity not verified/);
  assert.match(STATUS_LABELS.ACKNOWLEDGED, /condition still present/);
});

test('evaluation outcomes are honest: partial runs carry errors, failures carry the server failure, details validated', () => {
  assert.equal(classifyEvaluationOutcome(ok({ run: run(), coalesced: false })).ok, true);
  assert.equal(classifyEvaluationOutcome(ok({ run: run({ outcome: 'COMPLETED', errors: ['x'] }), coalesced: false })).ok, false, 'COMPLETED with errors refused');
  assert.equal(classifyEvaluationOutcome(ok({ run: run({ outcome: 'PARTIAL', errors: ['History unreadable'], unavailableAlerts: 2 }), coalesced: false })).ok, true);
  const f = classifyEvaluationOutcome({ ok: false, kind: 'http', status: 503, data: { error: 'Governance monitoring evaluation failed.', code: 'GOVERNANCE_MONITORING_EVALUATION_FAILED', failure: { at: AT, message: 'registry unavailable' } } });
  assert.equal(f.ok, false); assert.equal(f.failure.message, 'registry unavailable');
  assert.match(runSummaryText(run({ unavailableAlerts: 2 })), /2 not re-evaluated \(source unavailable\)/);
  const latest = { latest: run(), latestCompleted: run(), recent: [run()], totalRuns: 1, health: 'COMPLETE', running: false, lastFailure: null, schedule: { mode: 'PERIODIC', intervalSeconds: 300, nextRunAt: AT, active: true, reason: null } };
  assert.equal(classifyLatestEvaluationOutcome(ok(latest)).ok, true);
  assert.equal(classifyLatestEvaluationOutcome(ok({ ...latest, health: 'HEALTHY' })).ok, false);
  const rule = { ruleId: 'GMR-RISK-001', version: 1, name: 'n', severity: 'CRITICAL', category: 'RISK_ASSESSMENT', description: 'd', triggerCondition: 't', clearCondition: 'c', coverage: 'RECORDED_CONDITION' };
  assert.equal(classifyAlertDetailOutcome(ok({ alert: alert(), rule, events: [], page: { limit: 20, returned: 0, total: 0 } }), 'GAL-0000000000000001').ok, true);
  assert.equal(classifyAlertDetailOutcome(ok({ alert: alert(), rule: { ...rule, ruleId: 'GMR-RISK-002' }, events: [], page: { limit: 20, returned: 0, total: 0 } }), 'GAL-0000000000000001').ok, false);
});

test('acknowledgment draft: note bounds; request carries only note, revision and key', () => {
  assert.match(validateAckDraft('short').note, /at least 10/);
  assert.match(validateAckDraft('x'.repeat(501)).note, /at most 500/);
  assert.deepEqual(validateAckDraft('Escalated to the model owner'), {});
  assert.deepEqual(Object.keys(toAckRequest('n', 3, 'k')).sort(), ['expectedRevision', 'note', 'submissionKey']);
});
