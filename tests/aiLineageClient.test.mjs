// QUICKWIN-21 — AI lineage client helpers: response shape validation (inconsistent responses are reported, never
// repaired or displayed), wording, metric text, export download guards and deterministic diagram columns.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  linPath, withQuery, isComponent, isRelationship, isDeclaredRelationship, isComponentRecord, isSnapshotSummary, isMeasure, classifyLinOverviewOutcome, classifyLinImpactOutcome, classifyLinTraversalOutcome,
  classifyLinSnapshotDetailOutcome, classifyLinSaveOutcome, classifyLinCompareOutcome, downloadBomExport, measureText, provenanceText, lineageColumns, shortKey, stateTone, DECLARABLE_TYPES, BOM_NOTE, TRACEABILITY_NOTE,
  IMPACT_NOTE, DECLARED_NOTE,
} from '../src/aiLineageClient.mjs';

const SYS = 'AIS-0000000000A1';
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });
const BOUNDARY = { authorizationStatus: 'UNKNOWN', riskDecisionEffect: 'NONE', authorizationEffect: 'NONE', supplierVerification: 'NOT_SUPPORTED', runtimeAttestation: 'NOT_SUPPORTED', standardCompatibility: 'NOT_VALIDATED', remediationEffect: 'NONE' };
const comp = (x = {}) => ({ componentKey: 'MODEL_CONFIGURATION:LRC-00000000000000A1', category: 'MODEL_CONFIGURATION', displayName: 'Config', sourceSubsystem: 'LLM_RAG_GOVERNANCE', referenceState: 'RESOLVED_INTERNAL_RECORD',
  origin: 'DISCOVERED', provenanceType: 'INTERNAL_RECORD_REFERENCE', status: 'ACTIVE', revision: 1, digest: null, nativeRecordId: 'LRC-00000000000000A1', ...x });
const extComp = (x = {}) => comp({ componentKey: 'REGISTERED:LCM-00000000000000A1', category: 'EXTERNAL_DECLARED_DEPENDENCY', sourceSubsystem: 'AI_LINEAGE_REGISTRY', referenceState: 'DECLARED_EXTERNAL_RECORD', origin: 'USER_REGISTERED',
  provenanceType: 'USER_DECLARED', referenceKind: 'EXTERNAL_DECLARED', resolvedComponentKey: null, ...x });
const rel = (x = {}) => { const r = { type: 'USES_MODEL', sourceKey: `AI_SYSTEM:${SYS}`, targetKey: 'MODEL_CONFIGURATION:LRC-00000000000000A1', sourceRevision: null, targetRevision: 1, provenanceTypes: ['INTERNAL_RECORD_REFERENCE'],
  provenanceDescription: 'stored', sourceSubsystem: 'LLM_RAG_GOVERNANCE', ...x }; return { relationshipKey: `${r.type}|${r.sourceKey}|${r.targetKey}`, ...r }; };
const measure = (n, d) => ({ numerator: n, denominator: d, value: d === 0 ? null : n / d, calculable: d !== 0, definition: 'x' });
const METRICS = Object.fromEntries(['recordedComponents', 'resolvedInternalReferences', 'declaredExternalDependencies', 'unresolvedReferences', 'sourceUnavailableComponents', 'relationshipsWithRecordProvenance',
  'relationshipsDeclarationOnly', 'unavailableDiscoverySources', 'technicalComponentsWithoutUpstreamDependencies', 'componentsWithoutRelationships'].map((k) => [k, measure(1, 2)]));
const snap = (x = {}) => ({ snapshotId: 'LBS-00000000000000A1', systemId: SYS, snapshotVersion: 1, label: 'R1', schemaVersion: 's', methodVersion: 'm', contentSha256: 'a'.repeat(64), completeness: 'COMPLETE', incompleteReasons: [],
  componentCount: 1, relationshipCount: 0, previousSnapshotId: null, generatedAt: '2026-12-01T00:00:00.000Z', recordedBy: null, actorVerification: 'unverified', ...x });
const overview = (x = {}) => ({ systemId: SYS, completeness: 'COMPLETE', incompleteReasons: [], sources: [{ subsystem: 'EVIDENCE', availability: 'AVAILABLE', recordCount: 1 }], metrics: METRICS,
  counts: { components: 1, relationships: 0 }, latestSnapshot: null, boundary: BOUNDARY, settings: {}, limitations: [], ...x });

test('paths and queries are encoded', () => {
  assert.equal(linPath(SYS, 'components', 'AI_SYSTEM:AIS-1'), `/registry/systems/${SYS}/ai-lineage/components/AI_SYSTEM%3AAIS-1`);
  assert.equal(linPath(SYS), `/registry/systems/${SYS}/ai-lineage`);
  assert.equal(withQuery('/x', { a: 'b c', n: null, e: '', d: 2 }), '/x?a=b%20c&d=2');
});

test('component validation: provenance consistent with origin; declared never "resolved" or internal', () => {
  assert.ok(isComponent(comp()));
  assert.ok(isComponent(extComp()));
  assert.ok(!isComponent(extComp({ provenanceType: 'INTERNAL_RECORD_REFERENCE' })), 'declared presented as internal record');
  assert.ok(!isComponent(extComp({ referenceState: 'RESOLVED_INTERNAL_RECORD' })), 'external declaration presented as resolved');
  assert.ok(!isComponent(comp({ provenanceType: 'USER_DECLARED' })), 'discovered with declared provenance');
  assert.ok(!isComponent(comp({ referenceState: 'UNRESOLVED_REFERENCE' })), 'a discovered record is always resolved');
  assert.ok(isComponent(comp({ origin: 'REFERENCED_PLACEHOLDER', referenceState: 'UNRESOLVED_REFERENCE', componentKey: 'TOOL_CAPABILITY:unresolved-key:vendor.lookup', category: 'TOOL_CAPABILITY' })));
  assert.ok(!isComponent(comp({ category: 'MAGIC' })));
  assert.ok(!isComponent(comp({ componentKey: 'nope' })));
});

test('relationship validation: key consistency and no internal provenance for registry declarations', () => {
  assert.ok(isRelationship(rel()));
  assert.ok(!isRelationship({ ...rel(), relationshipKey: 'x' }));
  assert.ok(!isRelationship(rel({ sourceSubsystem: 'AI_LINEAGE_REGISTRY' })), 'a declaration cannot carry internal-record provenance alone');
  assert.ok(isRelationship(rel({ sourceSubsystem: 'AI_LINEAGE_REGISTRY', provenanceTypes: ['USER_DECLARED'] })));
  const d = { relationshipId: 'LRL-00000000000000A1', systemId: SYS, relationshipType: 'DEPENDS_ON', sourceKey: `AI_SYSTEM:${SYS}`, targetKey: 'REGISTERED:LCM-00000000000000A1', currentRevision: 1, status: 'ACTIVE',
    provenanceType: 'USER_DECLARED', mandatory: true, evidenceId: null, dependencyEvidence: 'NOT_VERIFIED', contradictions: [], recordedBy: null, actorVerification: 'unverified' };
  assert.ok(isDeclaredRelationship(d));
  assert.ok(!isDeclaredRelationship({ ...d, dependencyEvidence: 'VERIFIED' }));
  assert.ok(!isDeclaredRelationship({ ...d, actorVerification: 'verified' }));
  assert.ok(!isDeclaredRelationship({ ...d, relationshipType: 'CONTAINS' }));
  assert.ok(!isDeclaredRelationship({ ...d, provenanceType: 'INTERNAL_RECORD_REFERENCE' }));
  const rec = { componentId: 'LCM-00000000000000A1', componentKey: 'REGISTERED:LCM-00000000000000A1', systemId: SYS, category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', currentRevision: 1, status: 'ACTIVE',
    displayName: 'x', provenanceType: 'USER_DECLARED', referenceState: 'DECLARED_EXTERNAL_RECORD', dependencyEvidence: 'NOT_VERIFIED', recordedBy: null, actorVerification: 'unverified' };
  assert.ok(isComponentRecord(rec));
  assert.ok(!isComponentRecord({ ...rec, referenceState: 'RESOLVED_INTERNAL_RECORD' }));
  assert.ok(!isComponentRecord({ ...rec, category: 'AI_SYSTEM' }));
});

test('measures and snapshot summaries: zero denominators not calculable; completeness agrees with reasons', () => {
  assert.ok(isMeasure(measure(0, 0)));
  assert.ok(!isMeasure({ ...measure(0, 0), value: 0 }), 'zero denominator shown as 0%');
  assert.ok(!isMeasure({ ...measure(1, 2), calculable: false }));
  assert.equal(measureText(measure(0, 0)), '0 / 0 — not calculable (no applicable records)');
  assert.equal(measureText(measure(3, 4)), '3 / 4 (75.0%)');
  assert.ok(isSnapshotSummary(snap()));
  assert.ok(!isSnapshotSummary(snap({ completeness: 'COMPLETE', incompleteReasons: ['SOURCE_UNAVAILABLE'] })));
  assert.ok(!isSnapshotSummary(snap({ snapshotVersion: 2 })), 'v2 must reference its predecessor');
  assert.ok(!isSnapshotSummary(snap({ recordedBy: 'admin' })));
});

test('overview classification: a boundary that claims an effect is refused; failures never fabricate success', () => {
  assert.equal(classifyLinOverviewOutcome(ok(overview()), SYS).ok, true);
  assert.equal(classifyLinOverviewOutcome(ok(overview({ boundary: { ...BOUNDARY, authorizationStatus: 'AUTHORIZED' } })), SYS).ok, false);
  assert.equal(classifyLinOverviewOutcome(ok(overview({ boundary: { ...BOUNDARY, supplierVerification: 'VERIFIED' } })), SYS).ok, false);
  assert.equal(classifyLinOverviewOutcome(ok(overview({ systemId: 'AIS-000000000002' })), SYS).ok, false);
  assert.equal(classifyLinOverviewOutcome(ok(overview({ completeness: 'INCOMPLETE', incompleteReasons: [] })), SYS).ok, false);
  const net = classifyLinOverviewOutcome({ ok: false, kind: 'network', error: 'x' }, SYS);
  assert.equal(net.ok, false); assert.match(/** @type {any} */ (net).message, /could not be reached/);
  const http = /** @type {any} */ (classifyLinOverviewOutcome({ ok: false, kind: 'http', status: 404, data: { error: 'No system', code: 'AI_LINEAGE_SYSTEM_NOT_FOUND' } }, SYS));
  assert.equal(http.message, 'No system'); assert.equal(http.code, 'AI_LINEAGE_SYSTEM_NOT_FOUND');
});

test('traversal and impact classification: counts, roots and statements must agree', () => {
  const root = { componentKey: `AI_SYSTEM:${SYS}`, depth: 0, path: [], category: 'AI_SYSTEM', referenceState: 'RESOLVED_INTERNAL_RECORD', unresolved: false, basis: null };
  const child = { componentKey: 'MODEL_CONFIGURATION:LRC-00000000000000A1', depth: 1, path: ['k'], category: 'MODEL_CONFIGURATION', referenceState: 'RESOLVED_INTERNAL_RECORD', unresolved: false, basis: 'RECORDED_DOWNSTREAM_DEPENDENCY' };
  const edge = { relationshipKey: 'k', type: 'USES_MODEL', sourceKey: root.componentKey, targetKey: child.componentKey, declaredOnly: false, provenanceTypes: ['INTERNAL_RECORD_REFERENCE'] };
  const t = { rootKey: root.componentKey, direction: 'UPSTREAM', nodes: [root, child], edges: [edge], cycles: [], completeness: 'COMPLETE', incompleteReasons: [], limits: {}, counts: { nodes: 2, edges: 1 }, source: 'LIVE', boundary: BOUNDARY };
  assert.equal(classifyLinTraversalOutcome(ok(t), root.componentKey).ok, true);
  assert.equal(classifyLinTraversalOutcome(ok({ ...t, counts: { nodes: 5, edges: 1 } }), root.componentKey).ok, false);
  assert.equal(classifyLinTraversalOutcome(ok({ ...t, edges: [{ ...edge, declaredOnly: true }] }), root.componentKey).ok, false, 'a recorded edge presented as declared-only');
  const im = { ...t, direction: 'DOWNSTREAM', statement: 'RECORDED_DOWNSTREAM_DEPENDENCY', statementText: 'x', directDependents: [child], indirectDependents: [], relatedSystems: [], relatedEvaluations: [], unresolvedPaths: [], interpretation: 'x' };
  assert.equal(classifyLinImpactOutcome(ok(im), root.componentKey).ok, true);
  assert.equal(classifyLinImpactOutcome(ok({ ...im, statement: 'IMPACT_PATH_NOT_ESTABLISHED' }), root.componentKey).ok, false, 'no-path statement with dependents');
  assert.equal(classifyLinImpactOutcome(ok({ ...im, directDependents: [] }), root.componentKey).ok, false);
});

test('snapshot detail, comparison and save classification', () => {
  const content = { components: [comp()], relationships: [] };
  const d = { snapshot: { ...snap(), integrity: 'VERIFIED', content }, sections: {}, boundary: BOUNDARY };
  assert.equal(classifyLinSnapshotDetailOutcome(ok(d), 'LBS-00000000000000A1').ok, true);
  assert.equal(classifyLinSnapshotDetailOutcome(ok({ ...d, snapshot: { ...d.snapshot, integrity: 'DIGEST_MISMATCH' } }), 'LBS-00000000000000A1').ok, false, 'mismatched content must be withheld');
  assert.equal(classifyLinSnapshotDetailOutcome(ok({ ...d, snapshot: { ...d.snapshot, integrity: 'DIGEST_MISMATCH', content: null }, sections: null }), 'LBS-00000000000000A1').ok, true);
  const cmp = { comparison: { status: 'COMPARED', baseSnapshotId: 'LBS-A', targetSnapshotId: 'LBS-B', components: { notComparable: [] }, relationships: {}, summary: {}, referenceStates: {}, interpretation: 'x' }, boundary: BOUNDARY };
  assert.equal(classifyLinCompareOutcome(ok(cmp), 'LBS-A', 'LBS-B').ok, true);
  assert.equal(classifyLinCompareOutcome(ok(cmp), 'LBS-B', 'LBS-A').ok, false);
  const save = { snapshot: snap(), replayed: false, duplicateOfLatest: false, monitoring: { triggered: true }, boundary: BOUNDARY };
  assert.equal(classifyLinSaveOutcome(ok(save), 'snapshot').ok, true);
  const { duplicateOfLatest: _d, ...noDup } = save;
  assert.equal(classifyLinSaveOutcome(ok(noDup), 'snapshot').ok, false);
});

test('export download: requires an attachment with a content digest; refusals never produce a file', async () => {
  const digest = 'b'.repeat(64);
  const res = (/** @type {Record<string, string>} */ h, body = '{}', status = 200) => new Response(body, { status, headers: h });
  const good = await downloadBomExport('/x', { fetch: async () => res({ 'content-disposition': 'attachment; filename="ai-bom_v1.json"', 'x-ai-bom-content-sha256': digest, 'content-type': 'application/json; charset=utf-8' }), apiBaseUrl: '' });
  assert.deepEqual(good, { ok: true, text: '{}', fileName: 'ai-bom_v1.json', mediaType: 'application/json', contentSha256: digest });
  assert.equal((await downloadBomExport('/x', { fetch: async () => res({ 'content-type': 'text/html' }, '<html>'), apiBaseUrl: '' })).ok, false);
  assert.equal((await downloadBomExport('/x', { fetch: async () => res({ 'content-disposition': 'attachment; filename="a"' }), apiBaseUrl: '' })).ok, false);
  const refused = await downloadBomExport('/x', { fetch: async () => res({ 'content-type': 'application/json' }, JSON.stringify({ error: 'Too large' }), 413), apiBaseUrl: '' });
  assert.deepEqual(refused, { ok: false, message: 'Too large' });
  assert.equal((await downloadBomExport('/x', { fetch: async () => { throw new Error('down'); }, apiBaseUrl: '' })).ok, false);
});

test('presentation helpers and wording', () => {
  assert.equal(provenanceText({ provenanceTypes: ['USER_DECLARED'] }), 'User declared — dependency evidence not verified');
  assert.equal(provenanceText({ provenanceTypes: ['INTERNAL_RECORD_REFERENCE', 'USER_DECLARED'] }), 'Stored application record (also declared)');
  assert.deepEqual(lineageColumns({ nodes: [{ componentKey: 'R:a', depth: 0 }, { componentKey: 'X:z', depth: 1 }, { componentKey: 'X:b', depth: 1 }], edges: [] }), [{ depth: 0, keys: ['R:a'] }, { depth: 1, keys: ['X:b', 'X:z'] }]);
  assert.equal(shortKey('MODEL_CONFIGURATION:LRC-1'), 'LRC-1');
  assert.equal(stateTone('UNRESOLVED_REFERENCE'), 'bad'); assert.equal(stateTone('SOURCE_UNAVAILABLE'), 'warn'); assert.equal(stateTone('DECLARED_EXTERNAL_RECORD'), 'muted');
  for (const t of ['CONTAINS', 'PRODUCES_EVALUATION', 'REFERENCES_COMPONENT', 'DECLARES_TOOL']) assert.ok(!DECLARABLE_TYPES.includes(t));
  assert.match(BOM_NOTE, /not a certified AI-BOM/); assert.match(TRACEABILITY_NOTE, /does not prove/); assert.match(IMPACT_NOTE, /does not predict/); assert.match(DECLARED_NOTE, /not verified/);
  for (const n of [BOM_NOTE, TRACEABILITY_NOTE, IMPACT_NOTE, DECLARED_NOTE]) assert.doesNotMatch(n, /\b(is compliant|certified by|verified dependency)\b/i);
});
