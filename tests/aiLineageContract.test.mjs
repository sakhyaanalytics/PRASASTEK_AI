// QUICKWIN-21 — AI lineage contract: validators, forged-field refusals, component keys, identifiers, boundary and limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  validateRegisterComponentRequest, validateDeclareRelationshipRequest, validateRevisionRequest, validateRelationshipAttributes, validateGenerateSnapshotRequest, validateTraversalQuery, validateCompareQuery,
  validateComponentListQuery, parseComponentKey, parseInternalReference, generateId, LINEAGE_BOUNDARY, LINEAGE_ERROR_CATALOG as E, LINEAGE_LIMITS, BOM_LIMITATIONS, RELATIONSHIP_TYPES, DISCOVERY_ONLY_TYPES,
  COMPONENT_CATEGORIES, TYPE_RULES, INTERNAL_REFERENCE_PREFIXES, COMPONENT_KEY_PATTERN, looksLikeLocation,
} from '../server/contracts/aiLineageContract.mjs';

const ext = (/** @type {Record<string, unknown>} */ x = {}) => ({ category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: 'Synthetic vector store', description: 'Synthetic external dependency for tests',
  provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team', submissionKey: randomUUID(), ...x });
const relReq = (/** @type {Record<string, unknown>} */ x = {}) => ({ relationshipType: 'DEPENDS_ON', sourceKey: 'TOOL_CAPABILITY:ATL-00000000000000A1', targetKey: 'REGISTERED:LCM-00000000000000A1', provenanceType: 'USER_DECLARED',
  provenanceDescription: 'Declared in the synthetic architecture note', submissionKey: randomUUID(), ...x });

test('register component: valid external and internal references; category must match the identifier prefix', () => {
  const a = validateRegisterComponentRequest(ext());
  assert.equal(a.ok, true);
  assert.equal(/** @type {any} */ (a).value.definition.componentStatus, 'ACTIVE');
  assert.equal(/** @type {any} */ (a).value.definition.nativeRecordId, null);
  const b = validateRegisterComponentRequest(ext({ category: 'MODEL_CONFIGURATION', referenceKind: 'INTERNAL_REFERENCE', nativeRecordId: 'LRC-00000000000000A1' }));
  assert.equal(b.ok, true);
  assert.equal(/** @type {any} */ (b).value.definition.sourceSubsystem, 'LLM_RAG_GOVERNANCE');
  const c = validateRegisterComponentRequest(ext({ category: 'DATASET', referenceKind: 'INTERNAL_REFERENCE', nativeRecordId: 'LRC-00000000000000A1' }));
  assert.equal(c.ok, false); assert.equal(/** @type {any} */ (c).error.code, E.INVALID_REFERENCE.code);
  const d = validateRegisterComponentRequest(ext({ referenceKind: 'INTERNAL_REFERENCE', nativeRecordId: 'XYZ-1' }));
  assert.equal(/** @type {any} */ (d).error.code, E.INVALID_REFERENCE.code);
  assert.equal(validateRegisterComponentRequest(ext({ nativeRecordId: 'LRC-00000000000000A1' })).ok, false, 'external declarations carry no internal id');
  assert.equal(validateRegisterComponentRequest(ext({ category: 'AI_SYSTEM' })).ok, false, 'AI systems are discovered, never registered');
  assert.equal(validateRegisterComponentRequest(ext({ declaredVersion: 'v 1 !' })).ok, false);
  assert.equal(validateRegisterComponentRequest([]).ok, false);
});

test('register component: forged provenance, verification, actor, approval, result and fetch fields are refused with specific codes', () => {
  const code = (/** @type {Record<string, unknown>} */ x) => /** @type {any} */ (validateRegisterComponentRequest(ext(x))).error?.code;
  assert.equal(code({ provenanceType: 'INTERNAL_RECORD_REFERENCE' }), E.PROVENANCE_NOT_ACCEPTED.code);
  assert.equal(code({ verified: true }), E.VERIFICATION_NOT_ACCEPTED.code);
  assert.equal(code({ supplierVerified: true }), E.VERIFICATION_NOT_ACCEPTED.code);
  assert.equal(code({ deployed: true }), E.VERIFICATION_NOT_ACCEPTED.code);
  assert.equal(code({ recordedBy: 'admin' }), E.ACTOR_NOT_ACCEPTED.code);
  assert.equal(code({ actorVerification: 'verified' }), E.ACTOR_NOT_ACCEPTED.code);
  assert.equal(code({ certified: true }), E.APPROVAL_NOT_ACCEPTED.code);
  assert.equal(code({ compliant: true }), E.APPROVAL_NOT_ACCEPTED.code);
  assert.equal(code({ referenceState: 'RESOLVED_INTERNAL_RECORD' }), E.RESULT_NOT_ACCEPTED.code);
  assert.equal(code({ digest: 'a'.repeat(64) }), E.RESULT_NOT_ACCEPTED.code);
  assert.equal(code({ license: 'MIT' }), E.RESULT_NOT_ACCEPTED.code);
  assert.equal(code({ url: 'https://example.invalid/model' }), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(code({ repositoryUrl: 'x' }), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(code({ script: 'x' }), E.FETCH_NOT_SUPPORTED.code);
});

test('descriptive text: credentials and locations refused; control characters refused', () => {
  const code = (/** @type {Record<string, unknown>} */ x) => /** @type {any} */ (validateRegisterComponentRequest(ext(x))).error?.code;
  assert.equal(code({ description: 'key AKIAABCDEFGHIJKLMNOP for the vendor' }), E.CREDENTIAL_REFUSED.code);
  assert.equal(code({ provenanceDescription: 'See https://vendor.invalid/spec' }), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(code({ description: 'C:\\models\\weights.bin' }), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(validateRegisterComponentRequest(ext({ displayName: 'bad\u0000name' })).ok, false);
  assert.ok(looksLikeLocation('s3://bucket/key')); assert.ok(looksLikeLocation('/etc/passwd')); assert.ok(!looksLikeLocation('Synthetic vendor 2.1'));
});

test('declare relationship: types, discovery-only types, self reference, keys, revisions, evidence', () => {
  assert.equal(validateDeclareRelationshipRequest(relReq()).ok, true);
  for (const t of DISCOVERY_ONLY_TYPES) assert.equal(/** @type {any} */ (validateDeclareRelationshipRequest(relReq({ relationshipType: t }))).error.code, E.DISCOVERY_ONLY_TYPE.code, t);
  assert.equal(/** @type {any} */ (validateDeclareRelationshipRequest(relReq({ targetKey: 'TOOL_CAPABILITY:ATL-00000000000000A1' }))).error.code, E.SELF_REFERENCE.code);
  assert.equal(validateDeclareRelationshipRequest(relReq({ relationshipType: 'MAGIC' })).ok, false);
  assert.equal(validateDeclareRelationshipRequest(relReq({ sourceKey: 'not a key' })).ok, false);
  assert.equal(validateDeclareRelationshipRequest(relReq({ sourceRevision: 0 })).ok, false);
  assert.equal(validateDeclareRelationshipRequest(relReq({ evidenceId: 'EVD-1' })).ok, false);
  assert.equal(validateDeclareRelationshipRequest(relReq({ mandatory: 'yes' })).ok, false);
  assert.equal(/** @type {any} */ (validateDeclareRelationshipRequest(relReq({ provenanceType: 'INTERNAL_RECORD_REFERENCE' }))).error.code, E.PROVENANCE_NOT_ACCEPTED.code);
  assert.equal(/** @type {any} */ (validateDeclareRelationshipRequest(relReq({ verified: true }))).error.code, E.VERIFICATION_NOT_ACCEPTED.code);
  const ok = /** @type {any} */ (validateDeclareRelationshipRequest(relReq({ mandatory: true, evidenceId: 'EVD-00000000000000A1', sourceRevision: 2 })));
  assert.equal(ok.value.declaration.mandatory, true);
  assert.equal(ok.value.declaration.targetRevision, null);
  assert.equal(validateDeclareRelationshipRequest(relReq({ submissionKey: 'not-a-uuid' })).ok, false);
});

test('revision requests: only revisable fields, non-empty changes, positive expected revision, reason required', () => {
  const base = { changes: { mandatory: true }, expectedRevision: 1, changeReason: 'Mark mandatory for monitoring', submissionKey: randomUUID() };
  assert.equal(validateRevisionRequest(base, 'relationship').ok, true);
  assert.equal(validateRevisionRequest({ ...base, changes: {} }, 'relationship').ok, false);
  assert.equal(validateRevisionRequest({ ...base, changes: { sourceKey: 'X:y' } }, 'relationship').ok, false, 'endpoints are immutable');
  assert.equal(validateRevisionRequest({ ...base, changes: { category: 'DATASET' } }, 'component').ok, false, 'category is immutable');
  assert.equal(validateRevisionRequest({ ...base, changes: { displayName: 'New name' } }, 'component').ok, true);
  assert.equal(validateRevisionRequest({ ...base, expectedRevision: 0 }, 'relationship').ok, false);
  assert.equal(validateRevisionRequest({ ...base, changeReason: '' }, 'relationship').ok, false);
  assert.equal(/** @type {any} */ (validateRevisionRequest({ ...base, changes: { provenanceType: 'INTERNAL_RECORD_REFERENCE' } }, 'relationship')).error.code, E.PROVENANCE_NOT_ACCEPTED.code);
  assert.equal(/** @type {any} */ (validateRevisionRequest({ ...base, changes: { verified: true } }, 'relationship')).error.code, E.VERIFICATION_NOT_ACCEPTED.code);
  assert.equal(validateRelationshipAttributes({ provenanceType: 'USER_DECLARED', provenanceDescription: 'Synthetic declaration note', mandatory: true, evidenceId: null, relationshipStatus: 'RETIRED_RECORDED' }).ok, true);
  assert.equal(validateRelationshipAttributes({ provenanceType: 'USER_DECLARED', provenanceDescription: 'Synthetic declaration note', mandatory: true, evidenceId: null, relationshipStatus: 'DELETED' }).ok, false);
});

test('snapshot and query validation', () => {
  assert.equal(validateGenerateSnapshotRequest({ label: 'Release 1', submissionKey: randomUUID() }).ok, true);
  assert.equal(validateGenerateSnapshotRequest({ label: '', submissionKey: randomUUID() }).ok, false);
  assert.equal(/** @type {any} */ (validateGenerateSnapshotRequest({ label: 'x', contentSha256: 'a', submissionKey: randomUUID() })).error.code, E.RESULT_NOT_ACCEPTED.code);
  assert.equal(/** @type {any} */ (validateGenerateSnapshotRequest({ label: 'x', certified: true, submissionKey: randomUUID() })).error.code, E.APPROVAL_NOT_ACCEPTED.code);
  const q = (/** @type {Record<string, string>} */ o) => new URLSearchParams(o);
  assert.equal(validateTraversalQuery(q({ componentKey: 'AI_SYSTEM:AIS-000000000001' }), false).ok, true);
  assert.equal(/** @type {any} */ (validateTraversalQuery(q({ componentKey: 'AI_SYSTEM:AIS-000000000001' }), false)).value.maxDepth, LINEAGE_LIMITS.traversalDepthDefault);
  assert.equal(validateTraversalQuery(q({ componentKey: 'AI_SYSTEM:AIS-000000000001', maxDepth: String(LINEAGE_LIMITS.traversalDepthMax + 1) }), false).ok, false);
  assert.equal(validateTraversalQuery(q({ componentKey: 'AI_SYSTEM:AIS-000000000001', direction: 'SIDEWAYS' }), false).ok, false);
  assert.equal(validateTraversalQuery(q({ componentKey: 'AI_SYSTEM:AIS-000000000001', direction: 'UPSTREAM' }), true).ok, false, 'impact is always downstream');
  assert.equal(validateTraversalQuery(q({ componentKey: 'AI_SYSTEM:AIS-000000000001', snapshotId: 'x' }), false).ok, false);
  assert.equal(validateCompareQuery(q({ base: 'LBS-0000000000000001', target: 'LBS-0000000000000002' })).ok, true);
  assert.equal(validateCompareQuery(q({ base: 'LBS-0000000000000001' })).ok, false);
  assert.equal(validateComponentListQuery(q({ category: 'DATASET', q: 'Vector', limit: '20' })).ok, true);
  assert.equal(validateComponentListQuery(q({ category: 'NOPE' })).ok, false);
  assert.equal(validateComponentListQuery(q({ sql: 'select 1' })).ok, false);
});

test('component keys, internal references and generated identifiers', () => {
  assert.deepEqual(parseComponentKey('AI_SYSTEM:AIS-000000000001'), { ok: true, kind: 'SYSTEM', category: 'AI_SYSTEM', nativeId: 'AIS-000000000001' });
  assert.equal(parseComponentKey('REGISTERED:LCM-00000000000000A1').ok, true);
  assert.equal(parseComponentKey('REGISTERED:LCM-1').ok, false);
  assert.equal(/** @type {any} */ (parseComponentKey('TOOL_CAPABILITY:unresolved-key:vendor.lookup')).kind, 'PLACEHOLDER');
  assert.equal(parseComponentKey('EVALUATION_RESULT:gae_0b5c8a5e-1111-4222-8333-944455556666').ok, true, 'assessment event ids are valid native ids');
  assert.equal(parseComponentKey('NOT_A_CATEGORY:x').ok, false);
  assert.equal(parseComponentKey('AI_SYSTEM:AIS-1').ok, false);
  assert.equal(parseComponentKey(42).ok, false);
  assert.equal(parseComponentKey('MODEL_CONFIGURATION:' + 'a'.repeat(200)).ok, false);
  for (const [prefix, def] of Object.entries(INTERNAL_REFERENCE_PREFIXES)) {
    const r = /** @type {any} */ (parseInternalReference(`${prefix}-00000000000000A1`));
    assert.equal(r.ok, true, prefix); assert.equal(r.category, def.category); assert.ok(COMPONENT_CATEGORIES.includes(r.category));
  }
  const ids = { component: /^LCM-[0-9A-F]{16}$/, relationship: /^LRL-[0-9A-F]{16}$/, snapshot: /^LBS-[0-9A-F]{16}$/ };
  for (const [k, re] of Object.entries(ids)) assert.match(/** @type {any} */ (generateId)[k](randomUUID), re);
  assert.ok(COMPONENT_KEY_PATTERN.test('TOOL_CAPABILITY:ATL-00000000000000A1'));
});

test('type rules cover every declarable relationship type; boundary and limitations are explicit', () => {
  for (const t of RELATIONSHIP_TYPES.filter((x) => !DISCOVERY_ONLY_TYPES.includes(x))) assert.ok(Object.hasOwn(TYPE_RULES, t), t);
  assert.equal(LINEAGE_BOUNDARY.authorizationStatus, 'UNKNOWN');
  for (const k of ['riskDecisionEffect', 'authorizationEffect', 'controlStatusEffect', 'evidenceEffect', 'reviewEffect', 'monitoringResultEffect', 'evaluationEffect', 'remediationEffect', 'regulatoryDeterminationEffect', 'infrastructureDiscovery']) {
    assert.equal(/** @type {any} */ (LINEAGE_BOUNDARY)[k], 'NONE', k);
  }
  assert.equal(LINEAGE_BOUNDARY.supplierVerification, 'NOT_SUPPORTED');
  assert.equal(LINEAGE_BOUNDARY.runtimeAttestation, 'NOT_SUPPORTED');
  assert.equal(LINEAGE_BOUNDARY.standardCompatibility, 'NOT_VALIDATED');
  const joined = BOM_LIMITATIONS.join(' ');
  for (const w of ['Unverified declarations', 'Unsupported source discovery', 'supplier verification', 'runtime attestation', 'compliance conclusions']) assert.match(joined, new RegExp(w, 'i'));
  for (const v of Object.values(E)) { assert.match(v.code, /^AI_LINEAGE_[A-Z_]+$/); assert.ok(v.status >= 400 && v.status < 600); }
  assert.doesNotMatch(JSON.stringify(LINEAGE_BOUNDARY) + joined, /\bcertified AI-BOM\b(?! )|\bis compliant\b/i);
});

test('domain and contract import no cloud or warehouse SDKs', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const f of ['server/contracts/aiLineageContract.mjs', 'server/domain/aiLineage.mjs', 'server/application/aiLineageService.mjs', 'server/adapters/sqliteAiLineageOps.mjs']) {
    const src = await readFile(new URL('../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from ['"](@aws-sdk|aws-sdk|snowflake-sdk|@snowflake)/, f);
    assert.doesNotMatch(src, /\bfetch\(|https?\.request\(|child_process/, f);
  }
});
