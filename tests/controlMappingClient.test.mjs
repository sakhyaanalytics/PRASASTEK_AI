import test from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest } from '../src/apiClient.mjs';
import {
  CATALOG_PATH, mappingsPath, mappingPath, mappingHistoryPath, CONTROL_MAPPING_STATUS_PATH, classifyCatalogOutcome, classifyMappingListOutcome,
  classifyMappingHistoryOutcome, classifyMappingStatusOutcome, classifySaveOutcome, validateMappingDraft, toCreateRequest, toUpdateRequest,
  mappingCounts, changeValueText, contextStatusLabel, implementationLabel, isControlMapping,
} from '../src/controlMappingClient.mjs';

// QUICKWIN-13 — framework-independent client helpers for the control catalog and mappings.

const SYS = 'AIS-00000000AAAA';
const V = 'prasastek-demo-controls-2026.1';
const ctl = { controlId: 'GC-HUM-01', title: 't', objective: 'o', description: 'd', category: 'HUMAN_OVERSIGHT', catalogVersion: V, basis: 'ILLUSTRATIVE_INTERNAL_DEMO', externalReferences: [] };
const catalog = { catalogVersion: V, categories: [{ id: 'HUMAN_OVERSIGHT', label: 'Human oversight' }], controls: [ctl], total: 1, provenance: { label: 'l', source: 's', version: V, basis: 'b', limitations: 'x' } };
const ctx = { eventId: 'gae_00000000-0000-4000-8000-000000000001', policyVersion: 'demo-v1', decision: 'BLOCKED', recordedAt: '2026-12-01T09:00:00.000Z' };
const mapping = (over = {}) => ({ mappingId: 'CMP-0000000000000001', systemId: SYS, controlId: 'GC-HUM-01', catalogVersion: V, applicability: 'APPLICABLE', rationale: 'Applies to outputs', responsibleOwner: 'QA', implementationStatus: 'IN_PROGRESS', implementationProvenance: 'ASSESSOR_DECLARED_UNVERIFIED', assessmentContext: ctx, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z', revision: 1, recordedBy: null, actorVerification: 'unverified', contextStatus: 'CURRENT', ...over });
const event = (over = {}) => ({ eventId: 'CME-0000000000000001', mappingId: 'CMP-0000000000000001', systemId: SYS, controlId: 'GC-HUM-01', eventType: 'CREATED', changes: [{ field: 'applicability', previousValue: null, newValue: 'APPLICABLE' }], reason: null, recordedAt: '2026-12-01T09:00:00.000Z', resultingRevision: 1, assessmentContext: ctx, recordedBy: null, actorVerification: 'unverified', ...over });
const ok = (data, status = 200) => ({ ok: true, kind: 'success', status, data });
const http = (status, data) => ({ ok: false, kind: 'http', status, data });

test('paths are encoded and live under the registry and governance routes', () => {
  assert.equal(CATALOG_PATH, '/governance/controls');
  assert.equal(CONTROL_MAPPING_STATUS_PATH, '/registry/systems/control-mapping-status');
  assert.equal(mappingsPath('AIS-1/..'), '/registry/systems/AIS-1%2F../control-mappings');
  assert.equal(mappingPath(SYS, 'CMP-1'), `/registry/systems/${SYS}/control-mappings/CMP-1`);
  assert.equal(mappingHistoryPath(SYS, 'CMP-1'), `/registry/systems/${SYS}/control-mappings/CMP-1/history`);
});

test('apiRequest sends PATCH only when asked, with a JSON body; default behaviour unchanged', async () => {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, ...init }); return { ok: true, status: 201, json: async () => ({}) }; };
  await apiRequest('/x', { a: 1 }, { fetch, apiBaseUrl: '' , method: 'PATCH' });
  await apiRequest('/x', { a: 1 }, { fetch, apiBaseUrl: '' });
  await apiRequest('/x', undefined, { fetch, apiBaseUrl: '', method: 'PATCH' });
  assert.deepEqual(calls.map((c) => c.method), ['PATCH', 'POST', 'GET']);
  assert.equal(calls[0].body, '{"a":1}'); assert.equal(calls[0].headers['Content-Type'], 'application/json');
});

test('catalog: valid shape accepted; unexpected shapes and failures never shown as controls', () => {
  assert.equal(classifyCatalogOutcome(ok(catalog)).ok, true);
  for (const bad of [{ ...catalog, total: 2 }, { ...catalog, controls: [{ ...ctl, basis: 'CERTIFIED' }] }, { ...catalog, controls: [ctl, ctl], total: 2 }, { ...catalog, controls: [{ ...ctl, category: 'X' }] }, { ...catalog, controls: [{ ...ctl, extra: 1 }] }]) {
    const r = classifyCatalogOutcome(ok(bad));
    assert.equal(r.ok, false); assert.equal(r.reason, 'invalid');
  }
  assert.equal(classifyCatalogOutcome({ ok: false, kind: 'network', error: 'x' }).reason, 'network');
  assert.equal(classifyCatalogOutcome(http(503, null)).reason, 'unavailable');
});

test('mapping list/history/status shapes: exact, system-bound, newest-first', () => {
  const list = { systemId: SYS, system: { id: SYS, lifecycleStage: 'DEVELOPMENT' }, latestAssessment: { available: true, assessment: ctx }, records: [mapping()], total: 1, provenance: {}, integrity: { unreadableRecords: 0 } };
  assert.equal(classifyMappingListOutcome(ok(list), SYS).ok, true);
  assert.equal(classifyMappingListOutcome(ok(list), 'AIS-00000000BBBB').ok, false, 'records for another system are refused');
  assert.equal(classifyMappingListOutcome(ok({ ...list, records: [mapping({ recordedBy: 'alice' })] }), SYS).ok, false, 'an asserted actor is refused');
  assert.equal(classifyMappingListOutcome(ok({ ...list, records: [mapping({ applicability: 'NOT_APPLICABLE', implementationStatus: 'IMPLEMENTED_DECLARED' })] }), SYS).ok, false);
  assert.equal(classifyMappingListOutcome(ok({ ...list, latestAssessment: { available: false, assessment: ctx } }), SYS).ok, false);
  assert.equal(classifyMappingListOutcome(ok({ ...list, records: [mapping(), mapping({ mappingId: 'CMP-0000000000000002' })], total: 2 }), SYS).ok, false, 'duplicate control mappings are refused');
  const hist = { systemId: SYS, mapping: mapping({ revision: 2 }), latestAssessment: { available: true, assessment: ctx }, events: [event({ eventId: 'CME-0000000000000002', eventType: 'UPDATED', reason: 'Reviewed', resultingRevision: 2, changes: [{ field: 'implementationStatus', previousValue: 'PLANNED', newValue: 'IN_PROGRESS' }] }), event()], page: { limit: 20, returned: 2, total: 2 }, provenance: {}, integrity: { unreadableRecords: 0 } };
  assert.equal(classifyMappingHistoryOutcome(ok(hist), SYS, 'CMP-0000000000000001').ok, true);
  assert.equal(classifyMappingHistoryOutcome(ok({ ...hist, events: [...hist.events].reverse() }), SYS, 'CMP-0000000000000001').ok, false, 'must be newest first');
  assert.equal(classifyMappingHistoryOutcome(ok(hist), SYS, 'CMP-0000000000000009').ok, false);
  assert.equal(classifyMappingHistoryOutcome(http(404, { error: 'No control mapping with this identifier exists for this AI system.' }), SYS, 'CMP-1').message, 'Mapping details could not be loaded: No control mapping with this identifier exists for this AI system.');
  const status = { statuses: [{ systemId: SYS, mapped: 1, applicability: { UNDETERMINED: 0, APPLICABLE: 1, NOT_APPLICABLE: 0 }, implementation: { NOT_EVALUATED: 0, PLANNED: 0, IN_PROGRESS: 1, IMPLEMENTED_DECLARED: 0 }, applicableNotEvaluated: 0, reviewRequired: null }], assessmentContextAvailable: false, provenance: {}, integrity: { unreadableRecords: 0 } };
  assert.equal(classifyMappingStatusOutcome(ok(status)).ok, true);
  assert.equal(classifyMappingStatusOutcome(ok({ ...status, statuses: [{ ...status.statuses[0], compliant: true }] })).ok, false);
});

test('save outcome: success only from a valid stored record; every rejection is explicit', () => {
  const s = classifySaveOutcome(ok({ mapping: mapping(), event: event(), replayed: false }, 201), SYS);
  assert.equal(s.ok, true);
  assert.equal(classifySaveOutcome(ok({ mapping: mapping({ implementationProvenance: 'VERIFIED' }), event: event(), replayed: false }), SYS).ok, false);
  const cases = [
    [http(400, { code: 'CONTROL_MAPPING_INVALID_INPUT', error: 'bad', fieldErrors: { rationale: 'Too short', evil: { x: 1 } } }), 'invalid-input'],
    [http(400, { code: 'CONTROL_MAPPING_NO_CHANGE', error: 'same' }), 'no-change'],
    [http(409, { code: 'CONTROL_MAPPING_STALE_REVISION' }), 'stale'],
    [http(409, { code: 'CONTROL_MAPPING_ASSESSMENT_CONTEXT_CHANGED' }), 'context-changed'],
    [http(409, { code: 'CONTROL_MAPPING_DUPLICATE' }), 'duplicate'],
    [http(409, { code: 'CONTROL_MAPPING_NOT_SUPPORTED' }), 'unsupported'],
    [http(403, { error: 'Synthetic fixture systems are read-only and cannot receive control mappings.' }), 'forbidden'],
    [http(503, null), 'unavailable'], [{ ok: false, kind: 'network', error: 'x' }, 'network'], [http(500, null), 'rejected'],
  ];
  for (const [o, reason] of cases) { const r = classifySaveOutcome(o, SYS); assert.equal(r.ok, false); assert.equal(r.reason, reason); }
  assert.deepEqual(classifySaveOutcome(cases[0][0], SYS).fieldErrors, { rationale: 'Too short' }, 'only string field errors are kept');
});

test('draft validation mirrors the server rules; requests carry only client-owned fields', () => {
  const d = { controlId: 'GC-HUM-01', applicability: 'UNDETERMINED', rationale: '', responsibleOwner: '', implementationStatus: 'NOT_EVALUATED', reason: '' };
  assert.deepEqual(validateMappingDraft(d, { requireControl: true, requireReason: false }), {});
  assert.ok(validateMappingDraft({ ...d, controlId: '' }, { requireControl: true, requireReason: false }).controlId);
  assert.ok(validateMappingDraft({ ...d, applicability: 'NOT_APPLICABLE', rationale: 'too short' }, { requireControl: true, requireReason: false }).rationale);
  assert.ok(validateMappingDraft({ ...d, applicability: 'APPLICABLE', rationale: 'Applies to outputs' }, { requireControl: true, requireReason: false }).responsibleOwner);
  assert.ok(validateMappingDraft({ ...d, implementationStatus: 'PLANNED' }, { requireControl: true, requireReason: false }).implementationStatus);
  assert.ok(validateMappingDraft(d, { requireControl: false, requireReason: true }).reason);
  assert.deepEqual(toCreateRequest({ ...d, rationale: '  ', responsibleOwner: '' }, null, 'k'), { controlId: 'GC-HUM-01', applicability: 'UNDETERMINED', rationale: null, responsibleOwner: null, implementationStatus: 'NOT_EVALUATED', expectedAssessmentEventId: null, submissionKey: 'k' });
  assert.deepEqual(Object.keys(toUpdateRequest({ ...d, reason: 'Reviewed' }, ctx.eventId, 3, 'k')).sort(), ['applicability', 'expectedAssessmentEventId', 'expectedRevision', 'implementationStatus', 'rationale', 'reason', 'responsibleOwner', 'submissionKey']);
});

test('display helpers: counts are factual; declared Implemented is labelled as such; review statuses', () => {
  const c = mappingCounts([mapping(), mapping({ controlId: 'GC-GOV-01', applicability: 'NOT_APPLICABLE', implementationStatus: 'NOT_EVALUATED', contextStatus: 'OLDER_ASSESSMENT' }), mapping({ controlId: 'GC-SEC-01', applicability: 'UNDETERMINED', implementationStatus: 'NOT_EVALUATED', contextStatus: 'ASSESSED_AFTER_MAPPING' })]);
  assert.deepEqual(c, { mapped: 3, APPLICABLE: 1, NOT_APPLICABLE: 1, UNDETERMINED: 1, NOT_EVALUATED: 0, PLANNED: 0, IN_PROGRESS: 1, IMPLEMENTED_DECLARED: 0, reviewRequired: 2 });
  assert.equal(implementationLabel('IMPLEMENTED_DECLARED'), 'Implemented — Assessor Declared');
  assert.equal(contextStatusLabel('OLDER_ASSESSMENT'), 'Review required');
  assert.equal(changeValueText({ field: 'assessmentEventId' }, null), 'Not Assessed');
  assert.equal(changeValueText({ field: 'applicability' }, 'NOT_APPLICABLE'), 'Not Applicable');
  assert.equal(isControlMapping(mapping({ contextStatus: 'VERIFIED' }), SYS), false);
});
