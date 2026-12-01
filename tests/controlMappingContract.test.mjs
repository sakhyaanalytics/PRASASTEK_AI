import test from 'node:test';
import assert from 'node:assert/strict';
import { GOVERNANCE_CONTROLS, CONTROL_CATEGORIES, CATALOG_VERSION, findControl, CONTROL_ID_PATTERN } from '../server/domain/governanceControlCatalog.mjs';
import {
  validateCreateMappingRequest, validateUpdateMappingRequest, validateMappingHistoryQuery, checkMappingRules, deriveContextStatus, contextFromAssessment,
  isControlMappingRecord, isMappingEventRecord, APPLICABILITY_VALUES, IMPLEMENTATION_STATUSES,
} from '../server/contracts/controlMappingContract.mjs';

// QUICKWIN-13 — catalog stability and mapping contract rules (pure, no I/O).

test('catalog: deterministic, frozen, unique stable ids covering all seven categories; no external citation', () => {
  assert.equal(CATALOG_VERSION, 'prasastek-demo-controls-2026.1');
  const ids = GOVERNANCE_CONTROLS.map((c) => c.controlId);
  assert.deepEqual(ids, ['GC-GOV-01', 'GC-GOV-02', 'GC-RSK-01', 'GC-RSK-02', 'GC-DAT-01', 'GC-DAT-02', 'GC-SEC-01', 'GC-SEC-02', 'GC-HUM-01', 'GC-HUM-02', 'GC-EVL-01', 'GC-EVL-02', 'GC-TPA-01', 'GC-TPA-02']);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((i) => CONTROL_ID_PATTERN.test(i)));
  assert.deepEqual([...new Set(GOVERNANCE_CONTROLS.map((c) => c.category))], CONTROL_CATEGORIES.map((c) => c.id), 'every category is represented, in order');
  assert.ok(Object.isFrozen(GOVERNANCE_CONTROLS) && GOVERNANCE_CONTROLS.every((c) => Object.isFrozen(c)));
  assert.throws(() => { /** @type {any} */ (GOVERNANCE_CONTROLS[0]).title = 'x'; });
  assert.ok(GOVERNANCE_CONTROLS.every((c) => c.basis === 'ILLUSTRATIVE_INTERNAL_DEMO' && c.externalReferences.length === 0 && c.catalogVersion === CATALOG_VERSION));
  assert.equal(findControl('GC-HUM-01')?.title, 'Human review of consequential outputs');
  assert.equal(findControl('GC-ZZZ-99'), null); assert.equal(findControl(7), null);
});

test('rules: unmapped ≠ non-compliant is structural; Applicable ≠ implemented; Not Applicable needs a meaningful rationale', () => {
  const base = { applicability: 'UNDETERMINED', rationale: null, responsibleOwner: null, implementationStatus: 'NOT_EVALUATED' };
  assert.deepEqual(checkMappingRules(base), {});
  assert.ok(checkMappingRules({ ...base, applicability: 'NOT_APPLICABLE' }).rationale);
  assert.ok(checkMappingRules({ ...base, applicability: 'NOT_APPLICABLE', rationale: 'Not relevant' }).rationale, 'under 20 characters is not a meaningful rationale');
  assert.deepEqual(checkMappingRules({ ...base, applicability: 'NOT_APPLICABLE', rationale: 'The system never processes personal data' }), {});
  assert.ok(checkMappingRules({ ...base, applicability: 'APPLICABLE', rationale: 'Applies to every output' }).responsibleOwner);
  assert.deepEqual(checkMappingRules({ ...base, applicability: 'APPLICABLE', rationale: 'Applies to every output', responsibleOwner: 'Team' }), {}, 'Applicable with Not Evaluated is valid: applicable is not implemented');
  for (const s of IMPLEMENTATION_STATUSES.slice(1)) {
    assert.ok(checkMappingRules({ ...base, implementationStatus: s }).implementationStatus, `${s} refused for Undetermined`);
    assert.deepEqual(checkMappingRules({ ...base, applicability: 'APPLICABLE', rationale: 'Applies to every output', responsibleOwner: 'Team', implementationStatus: s }), {});
  }
  assert.deepEqual([...APPLICABILITY_VALUES], ['UNDETERMINED', 'APPLICABLE', 'NOT_APPLICABLE']);
  assert.deepEqual([...IMPLEMENTATION_STATUSES], ['NOT_EVALUATED', 'PLANNED', 'IN_PROGRESS', 'IMPLEMENTED_DECLARED']);
});

test('request validation: create/update/history', () => {
  const key = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const ok = validateCreateMappingRequest({ controlId: 'GC-SEC-01', applicability: 'UNDETERMINED', implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: key });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.ok && ok.value, { controlId: 'GC-SEC-01', applicability: 'UNDETERMINED', rationale: null, responsibleOwner: null, implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: key });
  const blankOpt = validateCreateMappingRequest({ controlId: 'GC-SEC-01', applicability: 'UNDETERMINED', rationale: '   ', responsibleOwner: '', implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: key });
  assert.equal(blankOpt.ok && blankOpt.value.rationale, null, 'blank optional text is stored as null, not as an empty declaration');
  const forged = validateCreateMappingRequest({ controlId: 'GC-SEC-01', applicability: 'UNDETERMINED', implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: key, actor: 'admin' });
  assert.equal(forged.ok, false); assert.ok(!forged.ok && forged.fieldErrors.serverDecided);
  assert.equal(validateCreateMappingRequest(null).ok, false);
  const up = validateUpdateMappingRequest({ expectedAssessmentEventId: null, expectedRevision: 2, reason: 'Context review', submissionKey: key });
  assert.equal(up.ok, true); assert.deepEqual(up.ok && up.value.patch, {}, 'a context-only review carries no field changes');
  const upBad = validateUpdateMappingRequest({ applicability: null, expectedAssessmentEventId: null, expectedRevision: 0, reason: 'abc', submissionKey: key });
  assert.equal(upBad.ok, false); assert.deepEqual(Object.keys(!upBad.ok ? upBad.fieldErrors : {}).sort(), ['applicability', 'expectedRevision', 'reason']);
  assert.deepEqual(validateMappingHistoryQuery(new URLSearchParams('')), { ok: true, limit: 20 });
  assert.deepEqual(validateMappingHistoryQuery(new URLSearchParams('limit=50')), { ok: true, limit: 50 });
  for (const q of ['limit=0', 'limit=51', 'limit=a', 'limit=1&limit=2', 'x=1']) assert.equal(validateMappingHistoryQuery(new URLSearchParams(q)).ok, false, q);
});

test('assessment context: derived status never claims re-validation', () => {
  const ctx = contextFromAssessment({ eventId: 'gae_00000000-0000-4000-8000-000000000001', policyVersion: 'demo-v1', decision: 'BLOCKED', recordedAt: '2026-12-01T09:00:00.000Z' });
  assert.equal(contextFromAssessment(null), null);
  assert.equal(deriveContextStatus(null, { available: true, latestEventId: null }), 'NOT_ASSESSED');
  assert.equal(deriveContextStatus(null, { available: true, latestEventId: 'gae_x' }), 'ASSESSED_AFTER_MAPPING');
  assert.equal(deriveContextStatus(ctx, { available: true, latestEventId: ctx?.eventId ?? null }), 'CURRENT');
  assert.equal(deriveContextStatus(ctx, { available: true, latestEventId: 'gae_other' }), 'OLDER_ASSESSMENT');
  assert.equal(deriveContextStatus(ctx, { available: false, latestEventId: null }), 'UNAVAILABLE');
});

test('record shape checks reject forged/incoherent records', () => {
  const m = { mappingId: 'CMP-0123456789ABCDEF', systemId: 'AIS-0123456789AB', controlId: 'GC-SEC-01', catalogVersion: CATALOG_VERSION, applicability: 'UNDETERMINED', rationale: null, responsibleOwner: null, implementationStatus: 'NOT_EVALUATED', implementationProvenance: 'ASSESSOR_DECLARED_UNVERIFIED', assessmentContext: null, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z', revision: 1, recordedBy: null, actorVerification: 'unverified' };
  assert.equal(isControlMappingRecord(m), true);
  assert.equal(isControlMappingRecord({ ...m, recordedBy: 'alice' }), false);
  assert.equal(isControlMappingRecord({ ...m, implementationStatus: 'IMPLEMENTED_DECLARED' }), false);
  assert.equal(isControlMappingRecord({ ...m, implementationProvenance: 'VERIFIED' }), false);
  assert.equal(isControlMappingRecord({ ...m, extra: 1 }), false);
  const e = { eventId: 'CME-0123456789ABCDEF', mappingId: m.mappingId, systemId: m.systemId, controlId: m.controlId, eventType: 'CREATED', changes: [{ field: 'applicability', previousValue: null, newValue: 'UNDETERMINED' }], reason: null, recordedAt: m.createdAt, resultingRevision: 1, assessmentContext: null, recordedBy: null, actorVerification: 'unverified' };
  assert.equal(isMappingEventRecord(e), true);
  assert.equal(isMappingEventRecord({ ...e, eventType: 'UPDATED' }), false, 'UPDATED needs a reason and revision ≥ 2');
  assert.equal(isMappingEventRecord({ ...e, changes: [] }), false);
  assert.equal(isMappingEventRecord({ ...e, changes: [{ field: 'riskTier', previousValue: null, newValue: 'Low' }] }), false);
});
