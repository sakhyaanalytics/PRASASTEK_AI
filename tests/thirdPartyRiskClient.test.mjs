// QUICKWIN-22 — third-party AI risk client helpers: labels pinned to the server enums, paths, response validation
// (forged verification / approval / score, inconsistent subprocessor resolution, confirmed runtime use, digest
// mismatch are reported — never displayed or repaired), export download guards (attachment + exact-byte SHA-256),
// presentation and the required / avoided wording of the workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as C from '../src/thirdPartyRiskClient.mjs';
import { TPR_SETTINGS, TPR_BOUNDARY } from '../server/contracts/thirdPartyRiskContract.mjs';

const SYS = 'AIS-0000000000A1';
const SUP = 'TPS-00000000000000A1', SUP2 = 'TPS-00000000000000A2', OFF = 'TPO-00000000000000A1', DEP = 'TPD-00000000000000A1', ASM = 'TPA-00000000000000A1', SPX = 'TPX-00000000000000A1';
const ok = (data) => ({ ok: true, kind: 'success', status: 200, data });
const META = { boundary: { ...TPR_BOUNDARY }, provenance: {} };
const DECL = { recordedBy: null, actorVerification: 'unverified', verification: 'NOT_VERIFIED', recordBasis: 'RECORDED_DECLARATION', identityStatus: 'UNVERIFIED_LOCAL_ACTOR' };
const supplier = (x = {}) => ({ supplierId: SUP, currentRevision: 1, relationshipStatus: 'ACTIVE', name: 'Synthetic Supplier', classification: 'FOUNDATION_MODEL_PROVIDER', serviceRole: 'r', description: 'd', declaredJurisdiction: null,
  relationshipOwner: 'Vendor Mgmt', criticality: 'HIGH', declaredProviderGroup: null, declaredAliases: [], subprocessorDisclosure: 'NOT_EVALUATED', provenanceType: 'USER_DECLARED', provenanceDescription: 'p', createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z', ...DECL, ...x });
const offering = (x = {}) => ({ offeringId: OFF, supplierId: SUP, currentRevision: 1, offeringStatus: 'ACTIVE', name: 'Synthetic LLM', offeringType: 'HOSTED_LLM_API', description: 'd', declaredVersion: null, deploymentModel: 'SAAS_API',
  dataProcessingRole: 'PROCESSOR_DECLARED', operationalCriticality: 'HIGH', provenanceType: 'USER_DECLARED', provenanceDescription: 'p', ...DECL, ...x });
const sub = (x = {}) => ({ subprocessorId: SPX, supplierId: SUP, supplierName: 'Synthetic Supplier', subprocessorSupplierId: SUP2, subprocessorName: 'Host', resolution: 'REGISTERED_SUPPLIER', offeringId: null, currentRevision: 1,
  declarationStatus: 'ACTIVE', role: 'INFRASTRUCTURE_HOSTING', basis: 'SUPPLIER_DISCLOSURE_DECLARED', basisDescription: 'b', provenanceType: 'USER_DECLARED', ...DECL, ...x });
const dependency = (x = {}) => ({ dependencyId: DEP, systemId: SYS, supplierId: SUP, offeringId: OFF, currentRevision: 1, dependencyStatus: 'ACTIVE', purpose: 'p', dependencyRole: 'PRIMARY_INFERENCE', materiality: 'HIGH',
  requirement: 'MANDATORY', dataUseContext: 'SYNTHETIC_DATA_ONLY', alternativeProvider: 'NOT_EVALUATED', lineageComponentId: null, evidenceId: null, provenanceType: 'USER_DECLARED', provenanceDescription: 'p', supplierName: 'S',
  offeringName: 'O', runtimeConfirmation: 'NOT_CONFIRMED', ...DECL, ...x });
const dims = Object.fromEntries(Object.keys(C.DIMENSION_LABELS).map((k) => [k, { level: 'LOW_RECORDED_EXPOSURE', rule: k }]));
const exposure = (x = {}) => ({ calculationVersion: 'v', statement: 's', dimensions: dims, assessmentCompleteness: { level: 'COMPLETE_RECORDED', numerator: 20, denominator: 20, unknownCount: 0, notEvaluatedCount: 0, missingCount: 0 }, ...x });
const view = (x = {}) => ({ assessmentId: ASM, revision: 1, systemId: SYS, dependencyId: DEP, pinned: {}, contentSha256: 'a'.repeat(64), integrity: 'VERIFIED', reviewDisposition: 'NOT_REVIEWED', nextReassessmentDate: '2027-01-01',
  evidenceLinks: [{ evidenceId: 'EVD-00000000000000A1', liveState: 'AVAILABLE', claimVerification: 'NOT_VERIFIED', declaredIssuedOn: null, declaredExpiresOn: null }], recordedBy: null, actorVerification: 'unverified',
  recordedAt: '2026-12-01T00:00:00.000Z', derivable: true, content: {}, answerStates: [{ response: 'YES_REPORTED', evidenceAdequacy: 'EVIDENCE_AVAILABLE' }], controlStates: [{ status: 'NOT_DOCUMENTED', evidenceAdequacy: 'NOT_APPLICABLE' }],
  exposure: exposure(), gaps: {}, currency: { currency: 'CURRENT_RECORDED', reassessmentOverdue: false, contextChanges: [] }, ...x });

test('every label map equals the server enumeration (no drift, nothing invented)', () => {
  const pairs = { supplierClassifications: 'CLASSIFICATION_LABELS', supplierStatuses: 'SUPPLIER_STATUS_LABELS', criticalityLevels: 'CRITICALITY_LABELS', subprocessorDisclosures: 'DISCLOSURE_LABELS', declarableProvenance: 'PROVENANCE_LABELS',
    offeringTypes: 'OFFERING_TYPE_LABELS', deploymentModels: 'DEPLOYMENT_LABELS', dataProcessingRoles: 'PROCESSING_ROLE_LABELS', offeringStatuses: 'OFFERING_STATUS_LABELS', dependencyRoles: 'ROLE_LABELS', requirements: 'REQUIREMENT_LABELS',
    dataUseContexts: 'DATA_USE_LABELS', alternativeProviderStates: 'ALTERNATIVE_LABELS', recordStatuses: 'RECORD_STATUS_LABELS', responses: 'RESPONSE_LABELS', controlStatuses: 'CONTROL_STATUS_LABELS', dispositions: 'DISPOSITION_LABELS',
    subprocessorRoles: 'SUBPROCESSOR_ROLE_LABELS', subprocessorBases: 'BASIS_LABELS', exposureLevels: 'EXPOSURE_LABELS', completenessLevels: 'COMPLETENESS_LABELS', assessmentCurrency: 'CURRENCY_LABELS', evidenceLinkStates: 'LINK_STATE_LABELS' };
  for (const [k, v] of Object.entries(pairs)) assert.deepEqual(Object.keys(C[v]).sort(), [...TPR_SETTINGS[k]].sort(), `${v} ↔ ${k}`);
  assert.deepEqual(Object.keys(C.RULE_TEXT), ['GMR-TPR-001', 'GMR-TPR-002', 'GMR-TPR-003', 'GMR-TPR-004', 'GMR-TPR-005']);
  assert.equal(C.labelOf(C.RESPONSE_LABELS, 'YES_REPORTED'), 'Yes (supplier reported)');
  assert.equal(C.labelOf(C.RESPONSE_LABELS, 'SOMETHING_ELSE'), 'SOMETHING_ELSE');
});

test('paths are encoded and scoped', () => {
  assert.equal(C.tprPath(SYS), `/registry/systems/${SYS}/third-party-risk`);
  assert.equal(C.tprPath(SYS, 'assessments', ASM, 'revisions', 2), `/registry/systems/${SYS}/third-party-risk/assessments/${ASM}/revisions/2`);
  assert.equal(C.tprPath('a/b'), '/registry/systems/a%2Fb/third-party-risk');
  assert.equal(C.tprDirPath('suppliers', SUP, 'offerings', OFF), `/registry/systems/third-party-suppliers/${SUP}/offerings/${OFF}`);
  assert.equal(C.withQuery(C.tprDirPath('export'), { format: 'csv' }), '/registry/systems/third-party-export?format=csv');
});

test('records must stay declarations: verified, approved, scored, verified-actor or runtime-confirmed records are refused', () => {
  assert.equal(C.isSupplier(supplier()), true);
  assert.equal(C.isSupplier(supplier({ verification: 'VERIFIED' })), false);
  assert.equal(C.isSupplier(supplier({ actorVerification: 'verified' })), false);
  assert.equal(C.isSupplier(supplier({ recordedBy: 'admin' })), false);
  assert.equal(C.isSupplier(supplier({ approved: true })), false);
  assert.equal(C.isSupplier(supplier({ riskScore: 42 })), false);
  assert.equal(C.isSupplier(supplier({ classification: 'BIG_TECH' })), false);
  assert.equal(C.isOffering(offering()), true);
  assert.equal(C.isOffering(offering({ certified: true })), false);
  assert.equal(C.isDependency(dependency()), true);
  assert.equal(C.isDependency(dependency({ runtimeConfirmation: 'CONFIRMED' })), false, 'runtime use is never confirmed');
  assert.equal(C.isDependency(dependency({ lineageComponentId: 'Synthetic vector store' })), false, 'QW21 links are identifiers, never names');
  assert.equal(C.isSubprocessor(sub()), true);
  assert.equal(C.isSubprocessor(sub({ resolution: 'UNRESOLVED_DECLARED_NAME' })), false, 'an unresolved name never carries a supplier id');
  assert.equal(C.isSubprocessor(sub({ resolution: 'UNRESOLVED_DECLARED_NAME', subprocessorSupplierId: null })), true);
  assert.equal(C.isSubprocessor(sub({ subprocessorSupplierId: SUP })), false, 'no self reference');
});

test('measures, exposure and assessment views: zero denominators are not calculable; no composite score; a digest mismatch derives nothing', () => {
  assert.equal(C.isMeasure({ numerator: 0, denominator: 0, value: null, calculable: false, definition: 'd' }), true);
  assert.equal(C.isMeasure({ numerator: 0, denominator: 0, value: 0, calculable: true, definition: 'd' }), false);
  assert.equal(C.isMeasure({ numerator: 3, denominator: 4, value: 0.75, calculable: true, definition: 'd' }), true);
  assert.equal(C.isExposure(exposure()), true);
  assert.equal(C.isExposure(exposure({ score: 7 })), false);
  assert.equal(C.isExposure(exposure({ dimensions: { ...dims, dataSensitivity: { level: 'SAFE' } } })), false);
  assert.equal(C.isAssessmentView(view()), true);
  assert.equal(C.isAssessmentView(view({ integrity: 'DIGEST_MISMATCH' })), false, 'a mismatch must not carry derived content');
  assert.equal(C.isAssessmentView(view({ integrity: 'DIGEST_MISMATCH', derivable: false, content: null })), true);
  assert.equal(C.isAssessmentView(view({ evidenceLinks: [{ evidenceId: 'EVD-00000000000000A1', liveState: 'AVAILABLE', claimVerification: 'VERIFIED' }] })), false);
  assert.equal(C.isAssessmentView(view({ approvedSupplier: true })), false);
});

test('classifiers: boundary must deny approval / verification; inconsistent concentration and impact are refused; HTTP errors keep code, field errors, existing id and cycle', () => {
  const list = { suppliers: [{ ...supplier(), offeringCount: 1, activeDependencies: 0 }], total: 1, ...META, settings: {} };
  assert.equal(C.classifyTprSupplierListOutcome(ok(list)).ok, true);
  assert.equal(C.classifyTprSupplierListOutcome(ok({ ...list, boundary: { ...META.boundary, supplierApproval: 'SUPPORTED' } })).ok, false);
  assert.equal(C.classifyTprSupplierListOutcome(ok({ ...list, boundary: { ...META.boundary, authorizationStatus: 'AUTHORIZED' } })).ok, false);
  const m = (n, d) => ({ numerator: n, denominator: d, value: d ? n / d : null, calculable: d !== 0, definition: 'x' });
  const row = (x = {}) => ({ supplierId: SUP, systemsWithActiveDependency: m(3, 3), mandatoryDependencies: m(3, 3), singleProviderDependencies: m(1, 3), unknownCriticality: m(0, 3), systemsWithMandatoryDependency: 3, thresholdReached: true, ...x });
  const conc = (x = {}) => ({ concentration: { threshold: 3, denominators: { systemsWithAnyActiveDependency: 3 }, exclusions: {}, suppliers: [row()], providerGroups: [], ...x }, ...META });
  assert.equal(C.classifyTprConcentrationOutcome(ok(conc())).ok, true);
  assert.equal(C.classifyTprConcentrationOutcome(ok(conc({ suppliers: [row({ thresholdReached: false })] }))).ok, false, 'threshold flag must agree with the mandatory count');
  assert.equal(C.classifyTprConcentrationOutcome(ok(conc({ providerGroups: [{ basis: 'INFERRED_PARENT' }] }))).ok, false, 'groups are declared only');
  const imp = (x = {}) => ({ impact: { supplierId: SUP, potentiallyAffectedSystems: [{ systemId: SYS, paths: [{ basis: 'DIRECT_RECORDED_DEPENDENCY', depth: 0 }] }], directSystems: 1, indirectOnlySystems: 0, completeness: 'COMPLETE_FOR_RECORDED_DATA',
    unresolvedDeclaredSubprocessors: [], lineage: {}, ...x }, ...META });
  assert.equal(C.classifyTprImpactOutcome(ok(imp()), SUP).ok, true);
  assert.equal(C.classifyTprImpactOutcome(ok(imp({ potentiallyAffectedSystems: [{ systemId: SYS, paths: [{ basis: 'PREDICTED_OUTAGE', depth: 0 }] }] })), SUP).ok, false);
  assert.equal(C.classifyTprImpactOutcome(ok(imp({ directSystems: 2 })), SUP).ok, false, 'counts must add up');
  assert.equal(C.classifyTprImpactOutcome(ok(imp()), SUP2).ok, false, 'another supplier\'s impact is never shown');
  const err = C.classifyTprSaveOutcome({ ok: false, kind: 'http', status: 409, data: { error: 'Duplicate.', code: 'THIRD_PARTY_DUPLICATE_SUPPLIER', existingId: SUP, fieldErrors: { name: 'x' } } }, 'supplier');
  assert.equal(err.ok, false); assert.equal(err.code, 'THIRD_PARTY_DUPLICATE_SUPPLIER'); assert.equal(err.existingId, SUP); assert.deepEqual(err.fieldErrors, { name: 'x' });
  const cyc = C.classifyTprSaveOutcome({ ok: false, kind: 'http', status: 409, data: { error: 'Cycle.', code: 'THIRD_PARTY_CYCLE_REFUSED', cycle: [SUP, SUP2, SUP] } }, 'subprocessor');
  assert.deepEqual(cyc.cycle, [SUP, SUP2, SUP]);
  assert.match(C.classifyTprSaveOutcome({ ok: false, kind: 'network', error: 'x' }, 'supplier').message, /could not be reached/);
  const saved = { supplier: supplier(), replayed: false, monitoring: { triggered: true, newAlerts: 0, clearedAlerts: 0 }, ...META };
  assert.equal(C.classifyTprSaveOutcome(ok(saved), 'supplier').ok, true);
  assert.equal(C.classifyTprSaveOutcome(ok({ ...saved, supplier: supplier({ verification: 'VERIFIED' }) }), 'supplier').ok, false);
  const ov = { systemId: SYS, dependencies: [{ ...dependency(), assessment: null }], counts: { dependencies: 1, active: 1, withoutAssessment: 1 }, ruleIds: [], ...META, settings: {}, limitations: [] };
  assert.equal(C.classifyTprOverviewOutcome(ok(ov), SYS).ok, true);
  assert.equal(C.classifyTprOverviewOutcome(ok(ov), 'AIS-0000000000A2').ok, false);
  assert.equal(C.classifyTprOverviewOutcome(ok({ ...ov, counts: { ...ov.counts, dependencies: 2 } }), SYS).ok, false);
  const ad = { assessmentId: ASM, currentRevision: 1, latest: view(), revisions: [{}], ...META };
  assert.equal(C.classifyTprAssessmentOutcome(ok(ad), ASM).ok, true);
  assert.equal(C.classifyTprAssessmentOutcome(ok({ ...ad, latest: view({ currency: { currency: 'CONTEXT_CHANGED', reassessmentOverdue: false, contextChanges: [] } }) }), ASM).ok, false, 'context changed needs a stated change');
  assert.equal(C.classifyTprAssessmentOutcome(ok({ ...ad, latest: view({ currency: { currency: 'REASSESSMENT_DUE', reassessmentOverdue: false, contextChanges: [] } }) }), ASM).ok, false);
});

test('export download: attachment + SHA-256 of the exact bytes (BOM included); mismatches and non-attachments are refused', async () => {
  const body = Buffer.from('﻿"record_type"\r\n"SUPPLIER"\r\n', 'utf8');
  const digest = createHash('sha256').update(body).digest('hex');
  const resp = (headers, bytes = body, status = 200) => async () => new Response(bytes, { status, headers });
  const good = await C.downloadTprExport('/x', { fetch: resp({ 'content-disposition': 'attachment; filename="tpr.csv"', 'x-third-party-export-sha256': digest, 'content-type': 'text/csv; charset=utf-8' }), apiBaseUrl: '' });
  assert.equal(good.ok, true); assert.equal(good.fileName, 'tpr.csv'); assert.equal(good.mediaType, 'text/csv'); assert.equal(good.digestChecked, true);
  assert.equal(Buffer.from(good.bytes).length, body.length, 'the BOM is kept byte-for-byte');
  const wrong = await C.downloadTprExport('/x', { fetch: resp({ 'content-disposition': 'attachment; filename="tpr.csv"', 'x-third-party-export-sha256': 'b'.repeat(64) }), apiBaseUrl: '' });
  assert.equal(wrong.ok, false); assert.match(wrong.message, /did not match/);
  const inline = await C.downloadTprExport('/x', { fetch: resp({ 'content-disposition': 'inline', 'x-third-party-export-sha256': digest }), apiBaseUrl: '' });
  assert.equal(inline.ok, false);
  const refused = await C.downloadTprExport('/x', { fetch: resp({ 'content-type': 'application/json' }, Buffer.from('{"error":"Too large."}'), 413), apiBaseUrl: '' });
  assert.equal(refused.ok, false); assert.equal(refused.message, 'Too large.');
  const down = await C.downloadTprExport('/x', { fetch: async () => { throw new Error('down'); }, apiBaseUrl: '' });
  assert.equal(down.ok, false); assert.match(down.message, /could not be reached/);
});

test('presentation helpers', () => {
  assert.equal(C.measureText({ numerator: 3, denominator: 4, value: 0.75 }), '3 / 4 (75.0%)');
  assert.match(C.measureText({ numerator: 0, denominator: 0, value: null }), /not calculable/);
  assert.equal(C.exposureTone('NOT_DETERMINED'), 'muted', 'unknown is never shown as low');
  assert.equal(C.exposureTone('HIGH_RECORDED_EXPOSURE'), 'bad');
  assert.equal(C.currencyTone('REASSESSMENT_DUE'), 'bad');
  const g = C.byDomain([{ domain: 'SEC', id: 1 }, { domain: 'TRA', id: 2 }, { domain: 'SEC', id: 3 }], [{ domainId: 'SEC', title: 'S' }, { domainId: 'PRV', title: 'P' }, { domainId: 'TRA', title: 'T' }]);
  assert.deepEqual(g.map((d) => [d.domainId, d.states.map((s) => s.id)]), [['SEC', [1, 3]], ['TRA', [2]]]);
});

test('wording: required qualified labels are present; avoided assurance claims never appear in the client or the workspace', () => {
  const src = fs.readFileSync(new URL('../src/thirdPartyRiskClient.mjs', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/RegisteredSystemThirdPartyRisk.tsx', import.meta.url), 'utf8');
  for (const w of ['Recorded supplier', 'Declared AI service', 'Supplier evidence not verified', 'Assessment incomplete', 'Reassessment due', 'Recorded concentration', 'Potentially affected system', 'Contractual evidence unavailable']) {
    assert.ok(src.includes(w), `required wording: ${w}`);
  }
  for (const w of [/certified supplier/i, /approved production provider/i, /verified supply chain/i, /guaranteed data residency/i, /fully compliant vendor/i, /production outage predicted/i, /outage predicted/i]) {
    assert.doesNotMatch(src, w);
  }
});
