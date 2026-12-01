import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { evaluateRisk } from '../server/domain/riskEvaluation.mjs';
import { createRiskEvaluationService } from '../server/application/riskEvaluationService.mjs';
import { createRegisteredSystemAssessmentService } from '../server/application/registeredSystemAssessmentService.mjs';
import { createSqliteAssessmentHistoryStore } from '../server/adapters/sqliteAssessmentHistoryStore.mjs';
import { getSystemRiskFacts } from '../server/adapters/localSystemFactsAdapter.mjs';
import {
  validateAssessmentRequest, isRegisteredAssessmentRecord, DECLARED_LEGAL_VALUES, DECLARED_CONTROL_VALUES, REGISTERED_ASSESSMENT_ERROR_CATALOG as E,
} from '../server/contracts/registeredAssessmentContract.mjs';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-12 — unit tests: request contract, orchestration service (fake ports + real store) and
// the history-store extension. The domain evaluator itself is unchanged and reused.

const SYSTEM = Object.freeze({ schemaVersion: 1, id: 'AIS-0123456789AB', name: 'Invoice Triage Model', purpose: 'Routes synthetic invoices', owner: 'Finance Operations', systemType: 'GENERATIVE_AI_LLM', domain: 'Finance', lifecycleStage: 'TESTING', description: null, registeredAt: '2026-11-30T10:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified' });
const body = (over = {}) => ({ legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic assessor declaration', expectedRevision: 1, submissionKey: randomUUID(), ...over });

function harness({ record = SYSTEM, revision = 1, store, capacityPerSystem } = {}) {
  const env = tempRegistryEnv();
  const history = store !== undefined ? store : createSqliteAssessmentHistoryStore({ filePath: env.GOVERNANCE_HISTORY_PATH });
  const calls = { facts: [], fixtureLookups: 0, audit: [] };
  const risk = createRiskEvaluationService({
    getSystemRiskFacts: (id) => { calls.fixtureLookups++; return getSystemRiskFacts(id); },
    recordAudit: (...a) => calls.audit.push(a),
  });
  const resolveSystem = (id) => (id === record?.id ? { ok: true, record, revision } : id === 'AI-001' ? { ok: false, reason: 'fixture' } : /^AIS-[0-9A-F]{12}$/.test(String(id)) ? { ok: false, reason: 'not-found' } : { ok: false, reason: 'invalid-id' });
  let n = 0;
  const svc = createRegisteredSystemAssessmentService({
    resolveSystem, store: history,
    evaluateSuppliedFacts: (id, facts, rec) => { calls.facts.push(facts); return risk.evaluateSuppliedFacts(id, facts, rec); },
    generateUuid: randomUUID, now: () => new Date(Date.UTC(2026, 10, 30, 12, 0, n++)), capacityPerSystem,
  });
  return { svc, history, calls, env };
}

test('contract: declared values are the engine fact values; server-decided keys are refused', () => {
  assert.deepEqual([...DECLARED_LEGAL_VALUES], ['PERMITTED', 'PROHIBITED', 'UNKNOWN']);
  assert.deepEqual([...DECLARED_CONTROL_VALUES], ['PASSED', 'DEFICIENT', 'UNKNOWN']);
  const ok = validateAssessmentRequest(body({ basis: '  Line one\r\nline two  ' }));
  assert.equal(ok.ok, true); assert.equal(ok.value.basis, 'Line one\nline two', 'normalized');
  for (const k of ['authorizationStatus', 'decision', 'riskTier', 'approved', 'evidence', 'actor', 'role', 'policyVersion', 'eventId']) {
    const r = validateAssessmentRequest(body({ [k]: 'X' }));
    assert.equal(r.ok, false, k); assert.ok(r.fieldErrors.serverDecided, k);
  }
  assert.equal(validateAssessmentRequest(null).ok, false);
  assert.equal(validateAssessmentRequest({}).ok, false);
});

test('service: uses ONLY the declared facts plus server-supplied authorization UNKNOWN; never looks up fixture facts', () => {
  const { svc, calls } = harness();
  const o = svc.assess(SYSTEM.id, body({ legalApplicability: 'PERMITTED', controlStatus: 'PASSED' }));
  assert.equal(o.ok, true);
  assert.deepEqual(calls.facts, [{ legalApplicability: 'PERMITTED', controlStatus: 'PASSED', authorizationStatus: 'UNKNOWN' }]);
  assert.equal(calls.fixtureLookups, 0, 'no synthetic fixture facts are consulted or substituted');
  assert.equal(o.assessment.decision, 'REVIEW_REQUIRED');
  assert.deepEqual(calls.audit, [['RISK', `${SYSTEM.id} evaluated: REVIEW_REQUIRED`, 'REVIEW', { assessmentEventId: o.assessment.eventId }]]);
  assert.ok(isRegisteredAssessmentRecord(o.assessment));
});

test('deterministic rules unchanged: every declared combination matches evaluateRisk and is never Eligible for approval', () => {
  const { svc } = harness();
  for (const legal of DECLARED_LEGAL_VALUES) for (const control of DECLARED_CONTROL_VALUES) {
    const o = svc.assess(SYSTEM.id, body({ legalApplicability: legal, controlStatus: control }));
    assert.equal(o.ok, true);
    const expected = evaluateRisk({ legalApplicability: legal, controlStatus: control, authorizationStatus: 'UNKNOWN' });
    assert.deepEqual([o.assessment.decision, o.assessment.legalGate, o.assessment.controlGate, o.assessment.authorizationGate], [expected.decision, expected.legalGate, expected.controlGate, expected.authorizationGate], `${legal}/${control}`);
    assert.notEqual(o.assessment.decision, 'ELIGIBLE_FOR_APPROVAL');
    assert.equal(o.assessment.decision === 'BLOCKED', legal === 'PROHIBITED', 'prohibited => BLOCKED, otherwise REVIEW_REQUIRED');
  }
  // Fixture evaluation is byte-identical to the original slice.
  const fixtures = createRiskEvaluationService({ getSystemRiskFacts });
  assert.deepEqual(['AI-001', 'AI-002', 'AI-003'].map((id) => fixtures.evaluateSystemRisk(id).result.decision), ['ELIGIBLE_FOR_APPROVAL', 'REVIEW_REQUIRED', 'BLOCKED']);
});

test('service: id resolution, retired/stale/capacity refusals, replay and conflict', () => {
  const { svc, history } = harness({ capacityPerSystem: 2 });
  assert.equal(svc.assess('AI-001', body()).error, E.FIXTURE_NOT_APPLICABLE);
  assert.equal(svc.assess('AIS-FFFFFFFFFFFF', body()).error, E.NOT_FOUND);
  assert.equal(svc.assess('../etc', body()).error, E.INVALID_SYSTEM_ID);
  assert.equal(svc.assess(SYSTEM.id, body({ expectedRevision: 2 })).error, E.STALE_REVISION);
  const b = body();
  const first = svc.assess(SYSTEM.id, b);
  assert.equal(first.status, 201);
  const replay = svc.assess(SYSTEM.id, b);
  assert.equal(replay.status, 200); assert.equal(replay.replayed, true); assert.deepEqual(replay.assessment, first.assessment);
  assert.equal(svc.assess(SYSTEM.id, { ...b, basis: 'Different synthetic basis' }).error, E.SUBMISSION_CONFLICT);
  assert.equal(svc.assess(SYSTEM.id, body()).status, 201);
  assert.equal(svc.assess(SYSTEM.id, body()).error, E.CAPACITY, 'bounded per system');
  assert.equal(history.countRegistered(SYSTEM.id), 2);
  const retired = harness({ record: { ...SYSTEM, lifecycleStage: 'RETIRED' } });
  assert.equal(retired.svc.assess(SYSTEM.id, body()).error, E.NOT_SUPPORTED);
  assert.equal(retired.history.countRegistered(SYSTEM.id), 0);
});

test('service: unavailable or failing storage never reports success', () => {
  const down = harness({ store: null });
  assert.equal(down.svc.assess(SYSTEM.id, body()).error, E.UNAVAILABLE);
  assert.equal(down.svc.list(SYSTEM.id, new URLSearchParams()).error, E.UNAVAILABLE);
  assert.equal(down.calls.facts.length, 0);
  const failing = harness();
  const real = failing.history;
  const broken = { ...real, status: real.status, findRegisteredSubmission: real.findRegisteredSubmission, countRegistered: real.countRegistered, appendRegisteredAssessment: () => { throw new Error('disk full'); } };
  const svc = createRegisteredSystemAssessmentService({ resolveSystem: () => ({ ok: true, record: SYSTEM, revision: 1 }), store: broken, evaluateSuppliedFacts: createRiskEvaluationService({ getSystemRiskFacts, recordAudit: () => assert.fail('no ledger entry on failure') }).evaluateSuppliedFacts, generateUuid: randomUUID, now: () => new Date() });
  const o = svc.assess(SYSTEM.id, body());
  assert.equal(o.ok, false); assert.equal(o.error, E.WRITE_FAILED);
});

test('store: assessments persist across reopen, newest first, latest-per-system summary; unreadable rows skipped, not repaired', () => {
  const { svc, history, env } = harness();
  const a = svc.assess(SYSTEM.id, body()).assessment;
  const b = svc.assess(SYSTEM.id, body({ legalApplicability: 'PROHIBITED' })).assessment;
  history.close();
  const reopened = createSqliteAssessmentHistoryStore({ filePath: env.GOVERNANCE_HISTORY_PATH });
  assert.deepEqual(reopened.listRegistered({ systemId: SYSTEM.id, limit: 10 }).records, [b, a]);
  assert.deepEqual(reopened.latestRegistered(10), [{ systemId: SYSTEM.id, count: 2, latest: b }]);
  assert.deepEqual(reopened.list({ limit: 10 }).records.map((r) => r.eventId), [b.eventId, a.eventId], 'same events in the existing structured history');
  assert.equal(reopened.status().unreadableRecords, 0);
  reopened.close();
  const db = new DatabaseSync(env.GOVERNANCE_HISTORY_PATH);
  db.prepare('UPDATE registered_system_assessments SET basis = ? WHERE event_id = ?').run('x', a.eventId);
  db.close();
  const again = createSqliteAssessmentHistoryStore({ filePath: env.GOVERNANCE_HISTORY_PATH });
  const page = again.listRegistered({ systemId: SYSTEM.id, limit: 10 });
  assert.deepEqual(page.records, [b]); assert.equal(page.unreadableRecords, 1); assert.equal(page.total, 2);
  again.close();
});

test('store: CHECK constraint refuses any authorization fact other than UNKNOWN at the database level', () => {
  const env = tempRegistryEnv();
  const store = createSqliteAssessmentHistoryStore({ filePath: path.resolve(env.GOVERNANCE_HISTORY_PATH) });
  store.close();
  const db = new DatabaseSync(env.GOVERNANCE_HISTORY_PATH);
  assert.throws(() => db.prepare(`INSERT INTO registered_system_assessments (event_id, ai_system_id, legal_applicability, control_status, authorization_status, legal_gate, control_gate, authorization_gate, basis, system_name, system_type, system_owner, system_domain, system_lifecycle_stage, system_revision, submission_key, submission_fingerprint)
    VALUES ('gae_x', 'AIS-0123456789AB', 'PERMITTED', 'PASSED', 'AUTHORIZED', 'a', 'b', 'c', 'basis text', 'n', 't', 'o', 'd', 's', 1, 'k', 'f')`).run(), /CHECK constraint failed/);
  db.close();
});
