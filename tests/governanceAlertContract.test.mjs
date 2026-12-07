import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  MONITORING_RULES, RULE_IDS, RULESET_VERSION, ALERT_ERROR_CATALOG as E, validateAcknowledgmentRequest, validateAlertListQuery, validateAlertHistoryQuery, validateEvaluationRequest,
  resolveMonitoringInterval, correlationKey, alertStatus, isAlertRecord, isAlertEventRecord, generateAlertId, MONITORING_BOUNDARY,
} from '../server/contracts/governanceAlertContract.mjs';

// QUICKWIN-16 — governance alert contract: stable versioned rule catalog, strict acknowledgment validation
// (forged actor / clearance / severity refused), bounded queries, interval configuration and record shapes.

const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const q = (s) => new URLSearchParams(s);

test('rule catalog: stable ids, versions, required fields; no compliance claim', () => {
  // QUICKWIN-17 extends the catalog with four drift rules; the eight QUICKWIN-16 rules keep their ids, order and
  // definitions byte-for-byte (SHA-256 of their JSON equals the definitions at QUICKWIN-16 commit 04798c2).
  // QUICKWIN-18 adds five performance / fairness rules; the twelve QUICKWIN-16/17 rules stay byte-for-byte identical
  // (second pin: SHA-256 of the first twelve definitions at QUICKWIN-17 commit 4c713bc).
  // QUICKWIN-19 adds six LLM / RAG rules; the seventeen QUICKWIN-16/17/18 rules stay byte-for-byte identical
  // (third pin: SHA-256 of the seventeen definitions at QUICKWIN-18 commit b48a76e).
  // QUICKWIN-20 adds six agentic runtime rules; the twenty-three QUICKWIN-16..19 rules stay byte-for-byte identical
  // (fourth pin: SHA-256 of the twenty-three definitions at QUICKWIN-19 commit 4aa8345).
  // QUICKWIN-21 adds three AI lineage rules; the twenty-nine QUICKWIN-16..20 rules stay byte-for-byte identical
  // (fifth pin: SHA-256 of the twenty-nine definitions at QUICKWIN-20 commit c095005).
  // QUICKWIN-22 adds five third-party AI risk rules; the thirty-two QUICKWIN-16..21 rules stay byte-for-byte identical
  // (sixth pin: SHA-256 of the thirty-two definitions at QUICKWIN-21 commit 921b92e).
  // QUICKWIN-23 adds four regulatory traceability rules; the thirty-seven QUICKWIN-16..22 rules stay byte-for-byte identical
  // (seventh pin: SHA-256 of the thirty-seven definitions at QUICKWIN-22 commit 424e6e1).
  // QUICKWIN-24 adds three incident management rules; the forty-one QUICKWIN-16..23 rules stay byte-for-byte identical
  // (eighth pin: SHA-256 of the forty-one definitions at QUICKWIN-23 commit a76cb8a, computed from `git show a76cb8a:...`).
  assert.deepEqual(RULE_IDS, ['GMR-RISK-001', 'GMR-RISK-002', 'GMR-CTRL-001', 'GMR-EVID-001', 'GMR-REVW-001', 'GMR-REVW-002', 'GMR-COV-001', 'GMR-COV-002',
    'GMR-DRFT-001', 'GMR-DRFT-002', 'GMR-DRFT-003', 'GMR-DRFT-004', 'GMR-PERF-001', 'GMR-PERF-002', 'GMR-FAIR-001', 'GMR-FAIR-002', 'GMR-FAIR-003',
    'GMR-LLM-001', 'GMR-LLM-002', 'GMR-LLM-003', 'GMR-RAG-001', 'GMR-RAG-002', 'GMR-RAG-003',
    'GMR-AGT-001', 'GMR-AGT-002', 'GMR-AGT-003', 'GMR-AGT-004', 'GMR-AGT-005', 'GMR-AGT-006',
    'GMR-LIN-001', 'GMR-LIN-002', 'GMR-LIN-003',
    'GMR-TPR-001', 'GMR-TPR-002', 'GMR-TPR-003', 'GMR-TPR-004', 'GMR-TPR-005',
    'GMR-REG-001', 'GMR-REG-002', 'GMR-REG-003', 'GMR-REG-004',
    'GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003',
    'GMR-OPS-001', 'GMR-OPS-002', 'GMR-OPS-003', 'GMR-OPS-004']);
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 8))).digest('hex'), '9fdd3b861d485599035f8b89fa4f6fa0d23286ab381d942e04f0fedb436c4655');
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 12))).digest('hex'), '4492eb06fa32eb29578c4c82e9c69c7375ab4330515988112ed6f515c7b1c9ee');
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 17))).digest('hex'), '2dc75be1585e531a0feb772814404808b0015ebcb82a61fe6159cc520c6c4a85');
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 23))).digest('hex'), '1939e5071e252b195c8af6f7fb3765d3650d88a4d6fbdcd2ab908383a4301cbc');
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 29))).digest('hex'), '0d323d4b41f299472c7556b47fff7d8e5d0279f37c83d96138267e2d8b06c993');
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 32))).digest('hex'), '97b8018651c725cb5d6f8c020cde79be7020dc1e3568e6d8901798e0eca3304d');
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 37))).digest('hex'), '7d605f3c3d8f597f98ec9f350aa0cf1410eaef4ef2e3723dcb3afb1dbdc3f9ff');
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 41))).digest('hex'), '26553f5575ae005932086715839b50b26dd9a926841d497cd1e253b21487e41d');
  // QUICKWIN-25 adds four governance operating-model rules; the forty-four QUICKWIN-16..24 rules stay byte-for-byte identical
  // (ninth pin: SHA-256 of the forty-four definitions at QUICKWIN-24 commit 6325887, computed from `git show 6325887:...`).
  assert.equal(createHash('sha256').update(JSON.stringify(MONITORING_RULES.slice(0, 44))).digest('hex'), '3df39f0cfc36682bf144d64b61e77fdc585e9c5fb2f1f1ba8eb0cb276861c788');
  assert.equal(RULESET_VERSION, '2026.12-qw25.1');
  assert.equal(MONITORING_RULES.length, 48);
  for (const r of MONITORING_RULES.slice(44)) {
    assert.equal(r.category, 'GOVERNANCE_OPERATING_MODEL', r.ruleId); assert.equal(r.sourceType, 'OPERATING_MODEL_RECORD'); assert.match(r.ruleId, /^GMR-OPS-00[1-4]$/); assert.equal(r.version, 1);
    assert.doesNotMatch(`${r.name} ${r.description}`, /\b(compliant|certified|approved|authori[sz]ed|effective governance|score)\b/i, r.ruleId);
  }
  assert.deepEqual(MONITORING_RULES.slice(44).map((r) => [r.severity, r.correlation, r.coverage]), [['WARNING', 'GOVERNANCE_ACTIVITY', 'RECORDED_CONDITION'],
    ['WARNING', 'OVERSIGHT_SCHEDULE', 'RECORDED_CONDITION'], ['WARNING', 'GOVERNANCE_ACTION', 'RECORDED_CONDITION'], ['WARNING', 'GOVERNANCE_ESCALATION', 'RECORDED_CONDITION']]);
  for (const r of MONITORING_RULES.slice(41, 44)) {
    assert.equal(r.category, 'INCIDENT_MANAGEMENT', r.ruleId); assert.equal(r.sourceType, 'INCIDENT_RECORD'); assert.match(r.ruleId, /^GMR-INC-00[1-3]$/); assert.equal(r.version, 1);
    assert.doesNotMatch(`${r.name} ${r.description}`, /\b(compliant|certified|serious incident determined|legally required|confirmed incident)\b/i, r.ruleId);
  }
  assert.deepEqual(MONITORING_RULES.slice(41, 44).map((r) => [r.severity, r.correlation, r.coverage]), [['WARNING', 'INCIDENT', 'RECORDED_CONDITION'], ['WARNING', 'INCIDENT_ACTION', 'RECORDED_CONDITION'],
    ['INFO', 'INCIDENT', 'INFORMATIONAL_GAP']]);
  for (const r of MONITORING_RULES.slice(37, 41)) {
    assert.equal(r.category, 'REGULATORY_TRACEABILITY', r.ruleId); assert.equal(r.sourceType, 'REGULATORY_CROSSWALK_RECORD'); assert.match(r.ruleId, /^GMR-REG-00[1-4]$/); assert.equal(r.version, 1);
    assert.doesNotMatch(`${r.name} ${r.description}`, /\b(compliant|certified|legally required)\b/i, r.ruleId);
  }
  for (const r of MONITORING_RULES.slice(32, 37)) {
    assert.equal(r.category, 'THIRD_PARTY_RISK', r.ruleId); assert.equal(r.sourceType, 'THIRD_PARTY_RECORD'); assert.match(r.ruleId, /^GMR-TPR-00[1-5]$/); assert.equal(r.version, 1);
    assert.match(r.clearCondition, /does not clear|never clears?/); assert.doesNotMatch(`${r.name} ${r.description}`, /Certified|\bCompliant\b|Approved supplier|Verified supplier|Trusted supplier|Safe vendor|tamper-proof/i);
  }
  for (const r of MONITORING_RULES.slice(29, 32)) {
    assert.equal(r.category, 'AI_LINEAGE', r.ruleId); assert.equal(r.sourceType, 'AI_LINEAGE_RECORD'); assert.match(r.ruleId, /^GMR-LIN-00[1-3]$/); assert.equal(r.version, 1);
    assert.match(r.clearCondition, /does not clear|never clears?/); assert.doesNotMatch(`${r.name} ${r.description}`, /Certified|\bCompliant\b|Verified Supply Chain|Approved|tamper-proof/i);
  }
  assert.deepEqual(MONITORING_RULES.slice(29, 32).map((r) => [r.severity, r.correlation, r.coverage]), [['WARNING', 'LINEAGE_RELATIONSHIP', 'RECORDED_CONDITION'], ['WARNING', 'LINEAGE_RELATIONSHIP', 'RECORDED_CONDITION'], ['INFO', 'LINEAGE_SNAPSHOT', 'INFORMATIONAL_GAP']]);
  assert.deepEqual(MONITORING_RULES.slice(37, 41).map((r) => [r.severity, r.correlation, r.coverage]), [['WARNING', 'REGULATORY_APPLICABILITY', 'RECORDED_CONDITION'], ['WARNING', 'REGULATORY_CROSSWALK', 'RECORDED_CONDITION'],
    ['INFO', 'SOURCE_RECORD', 'INFORMATIONAL_GAP'], ['INFO', 'REGULATORY_APPLICABILITY', 'INFORMATIONAL_GAP']]);
  assert.deepEqual(MONITORING_RULES.slice(32, 37).map((r) => [r.severity, r.correlation, r.coverage]), [['WARNING', 'SUPPLIER_DEPENDENCY', 'RECORDED_CONDITION'], ['WARNING', 'SUPPLIER_ASSESSMENT', 'RECORDED_CONDITION'],
    ['WARNING', 'SUPPLIER_ASSESSMENT', 'RECORDED_CONDITION'], ['WARNING', 'SUPPLIER_CONTROL', 'RECORDED_CONDITION'], ['INFO', 'SUPPLIER_CONCENTRATION', 'INFORMATIONAL_GAP']]);
  for (const r of MONITORING_RULES.slice(23, 29)) {
    assert.equal(r.category, 'AGENT_RUNTIME', r.ruleId); assert.equal(r.sourceType, 'AGENT_RUNTIME_EVALUATION'); assert.match(r.ruleId, /^GMR-AGT-00[1-6]$/);
    assert.match(r.clearCondition, /never clear/); assert.doesNotMatch(r.description + r.name, /Agent Approved|Certified|Authorized|Safe for Production|tamper-proof/i);
  }
  for (const r of MONITORING_RULES.slice(12, 17)) {
    assert.ok(['MODEL_PERFORMANCE', 'MODEL_FAIRNESS'].includes(r.category), r.ruleId); assert.equal(r.sourceType, 'PERFORMANCE_EVALUATION');
    assert.match(r.clearCondition, /never clear/); assert.doesNotMatch(r.description, /Bias Free|Certified Fair|Legally Compliant|Model Approved|Safe for Production/);
  }
  for (const r of MONITORING_RULES.slice(17, 23)) {
    assert.ok(['LLM_EVALUATION', 'RAG_EVALUATION'].includes(r.category), r.ruleId); assert.equal(r.sourceType, 'LLM_RAG_EVALUATION'); assert.equal(r.correlation, 'EVALUATION_CHECK');
    assert.match(r.clearCondition, /never clears?/); assert.doesNotMatch(`${r.name} ${r.description}`, /Hallucination Free|Prompt Injection Proof|Certified Safe|\bCompliant\b|Model Approved/);
  }
  const sev = Object.fromEntries(MONITORING_RULES.map((r) => [r.ruleId, r.severity]));
  assert.equal(sev['GMR-RISK-001'], 'CRITICAL'); assert.equal(sev['GMR-RISK-002'], 'WARNING'); assert.equal(sev['GMR-EVID-001'], 'HIGH'); assert.equal(sev['GMR-REVW-001'], 'WARNING'); assert.equal(sev['GMR-COV-001'], 'INFO');
  for (const r of MONITORING_RULES) {
    for (const k of ['ruleId', 'version', 'name', 'description', 'category', 'sourceType', 'severity', 'triggerCondition', 'clearCondition', 'coverage', 'correlation']) assert.ok(r[k] !== undefined && r[k] !== '', `${r.ruleId}.${k}`);
    assert.equal(r.version, 1);
    assert.ok(Object.isFrozen(r));
  }
  assert.ok(MONITORING_RULES.filter((r) => r.coverage === 'INFORMATIONAL_GAP').every((r) => r.severity === 'INFO'));
  assert.match(MONITORING_BOUNDARY.coverage, /not thereby compliant/); assert.match(MONITORING_BOUNDARY.coverage, /do not represent ISO\/IEC 42001/);
  assert.equal(MONITORING_BOUNDARY.authorizationStatus, 'UNKNOWN'); assert.equal(MONITORING_BOUNDARY.riskDecisionEffect, 'NONE');
});

test('acknowledgment validation: note bounds, revision, key; forged actor and clearance refused', () => {
  const ok = validateAcknowledgmentRequest({ note: '  Investigating with the model owner  ', expectedRevision: 2, submissionKey: KEY });
  assert.equal(ok.ok, true); assert.equal(ok.value.note, 'Investigating with the model owner');
  for (const body of [null, [], 'x', {}]) assert.equal(validateAcknowledgmentRequest(body).ok, false);
  assert.equal(validateAcknowledgmentRequest({ note: 'short', expectedRevision: 1, submissionKey: KEY }).fieldErrors.note.includes('at least'), true);
  assert.equal(validateAcknowledgmentRequest({ note: 'x'.repeat(501), expectedRevision: 1, submissionKey: KEY }).ok, false);
  assert.equal(validateAcknowledgmentRequest({ note: 'Seen and following up\u0007', expectedRevision: 1, submissionKey: KEY }).ok, false);
  assert.equal(validateAcknowledgmentRequest({ note: 'Seen and following up', expectedRevision: 0, submissionKey: KEY }).ok, false);
  assert.equal(validateAcknowledgmentRequest({ note: 'Seen and following up', expectedRevision: 1, submissionKey: 'NOT-A-UUID' }).ok, false);
  const actor = validateAcknowledgmentRequest({ note: 'Seen and following up', expectedRevision: 1, submissionKey: KEY, acknowledgedBy: 'alice@example.test' });
  assert.equal(actor.ok, false); assert.equal(actor.error, E.ACTOR_NOT_ACCEPTED);
  for (const k of ['actor', 'userId', 'actorVerification']) assert.equal(validateAcknowledgmentRequest({ note: 'Seen and following up', expectedRevision: 1, submissionKey: KEY, [k]: 'x' }).error, E.ACTOR_NOT_ACCEPTED);
  for (const [k, v] of [['status', 'CLEARED'], ['conditionState', 'CLEARED'], ['cleared', true], ['severity', 'INFO'], ['evaluationResult', 'CONDITION_ABSENT'], ['resolved', true]]) {
    const r = validateAcknowledgmentRequest({ note: 'Seen and following up', expectedRevision: 1, submissionKey: KEY, [k]: v });
    assert.equal(r.ok, false); assert.equal(r.error, E.STATE_NOT_ACCEPTED, k);
  }
  assert.equal(validateAcknowledgmentRequest({ note: 'Seen and following up', expectedRevision: 1, submissionKey: KEY, extra: 1 }).error, E.INVALID_INPUT);
});

test('queries: list filters are enums/ids only, bounded limit; history limit; evaluation body must be empty', () => {
  const v = validateAlertListQuery(q('severity=CRITICAL&status=ACTIVE&systemId=AIS-0123456789AB&ruleId=GMR-RISK-001&category=RISK_ASSESSMENT&limit=10'));
  assert.equal(v.ok, true); assert.equal(v.limit, 10); assert.equal(v.filter.status, 'ACTIVE');
  for (const s of ['severity=LOW', 'status=RESOLVED', 'systemId=AI-001', 'ruleId=GMR-X', 'limit=0', 'limit=201', 'limit=abc', 'other=1', 'severity=HIGH&severity=INFO', "systemId=AIS-0123456789AB' OR 1=1"]) assert.equal(validateAlertListQuery(q(s)).ok, false, s);
  assert.equal(validateAlertListQuery(q('')).limit, 50);
  assert.equal(validateAlertHistoryQuery(q('limit=50')).ok, true); assert.equal(validateAlertHistoryQuery(q('limit=51')).ok, false); assert.equal(validateAlertHistoryQuery(q('x=1')).ok, false);
  assert.equal(validateEvaluationRequest({}).ok, true);
  for (const b of [{ trigger: 'SCHEDULED' }, { rules: ['SELECT 1'] }, null, []]) assert.equal(validateEvaluationRequest(b).ok, false);
});

test('periodic interval configuration: default, off, bounds; invalid disables (never silently changes)', () => {
  assert.deepEqual(resolveMonitoringInterval({}), { mode: 'PERIODIC', intervalSeconds: 300, reason: null });
  assert.equal(resolveMonitoringInterval({ GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0' }).mode, 'ON_DEMAND_ONLY');
  assert.equal(resolveMonitoringInterval({ GOVERNANCE_MONITORING_INTERVAL_SECONDS: 'off' }).mode, 'ON_DEMAND_ONLY');
  assert.equal(resolveMonitoringInterval({ GOVERNANCE_MONITORING_INTERVAL_SECONDS: '60' }).intervalSeconds, 60);
  for (const bad of ['4', '86401', '-5', '1e3', 'abc']) { const r = resolveMonitoringInterval({ GOVERNANCE_MONITORING_INTERVAL_SECONDS: bad }); assert.equal(r.mode, 'ON_DEMAND_ONLY'); assert.match(r.reason, /disabled/); }
});

test('record shapes: derived status, acknowledgment/clearance invariants, unverified actor only', () => {
  const at = '2026-12-01T10:00:00.000Z';
  const base = { alertId: generateAlertId(() => '0123456789abcdef0123456789abcdef'), systemId: 'AIS-0123456789AB', ruleId: 'GMR-RISK-001', ruleVersion: 1, severity: 'CRITICAL', category: 'RISK_ASSESSMENT', sourceType: 'RISK_ASSESSMENT',
    sourceRecordId: 'gae_x', sourceRevision: 'gae_x', title: 'Blocked', description: 'Blocked decision recorded', context: {}, conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null, acknowledgmentNote: null,
    acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT', firstDetectedAt: at, occurrence: 1, occurrenceDetectedAt: at, lastEvaluatedAt: at, lastEvaluationId: 'GER-0123456789ABCDEF',
    clearedAt: null, clearReason: null, updatedAt: at, revision: 1 };
  assert.equal(isAlertRecord(base), true); assert.equal(alertStatus(base), 'OPEN');
  assert.equal(alertStatus({ conditionState: 'ACTIVE', acknowledgment: 'ACKNOWLEDGED' }), 'ACKNOWLEDGED');
  assert.equal(alertStatus({ conditionState: 'CLEARED', acknowledgment: 'ACKNOWLEDGED' }), 'CLEARED');
  assert.equal(isAlertRecord({ ...base, acknowledgedBy: 'alice' }), false);
  assert.equal(isAlertRecord({ ...base, actorVerification: 'verified' }), false);
  assert.equal(isAlertRecord({ ...base, acknowledgment: 'ACKNOWLEDGED' }), false, 'acknowledged without timestamp/note');
  assert.equal(isAlertRecord({ ...base, conditionState: 'CLEARED' }), false, 'cleared without timestamp/reason');
  assert.equal(isAlertRecord({ ...base, conditionState: 'CLEARED', clearedAt: at, clearReason: 'x', evaluationResult: 'SOURCE_UNAVAILABLE' }), false, 'unavailable source never clears');
  assert.equal(isAlertRecord({ ...base, severity: 'LOW' }), false);
  assert.equal(correlationKey('AIS-0123456789AB', 'GMR-CTRL-001', 'CMP-1'), 'AIS-0123456789AB|GMR-CTRL-001|CMP-1');
  const ev = { eventId: 'GAH-0123456789ABCDEF', alertId: base.alertId, systemId: base.systemId, eventType: 'ACKNOWLEDGED', previousStatus: 'OPEN', newStatus: 'ACKNOWLEDGED', sourceRevision: 'gae_x', evaluationId: null, note: 'n', recordedAt: at, resultingRevision: 2, recordedBy: null, actorVerification: 'unverified' };
  assert.equal(isAlertEventRecord(ev), true);
  assert.equal(isAlertEventRecord({ ...ev, evaluationId: 'GER-0123456789ABCDEF' }), false, 'acknowledgment is not an evaluation');
  assert.equal(isAlertEventRecord({ ...ev, recordedBy: 'bob' }), false);
});
