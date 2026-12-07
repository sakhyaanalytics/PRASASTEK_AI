// QUICKWIN-22 — third-party AI risk contract: validators, forged-field refusals, conservative names, assessment content
// rules, questionnaire / catalog shape, boundary and limits. Synthetic values only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  validateRegisterSupplierRequest, validateRegisterOfferingRequest, validateDeclareDependencyRequest, validateDeclareSubprocessorRequest, validateRevisionRequest, validateRecordAssessmentRequest,
  validateReviseAssessmentRequest, validateExportQuery, validateSupplierListQuery, normalizeName, isCalendarDate, generateId, TPR_ERROR_CATALOG as E, TPR_BOUNDARY, TPR_LIMITS, TPR_LIMITATIONS,
  QUESTIONNAIRE, CONTROL_CATALOG, QUESTION_DOMAINS, QUESTION_IDS, CONTROL_IDS, QUESTIONNAIRE_VERSION, METHODS, TPR_SETTINGS, ID_PATTERNS, TPR_MAX_REQUEST_BYTES,
} from '../server/contracts/thirdPartyRiskContract.mjs';
import { supplierBody, offeringBody, dependencyBody, assessmentContent } from './helpers/thirdPartyRiskFixtures.mjs';

const SUP = 'TPS-00000000000000A1', OFF = 'TPO-00000000000000A1', DEP = 'TPD-00000000000000A1', EVD = 'EVD-00000000000000A1', EVD2 = 'EVD-00000000000000A2';
const code = (/** @type {any} */ r) => r.ok ? null : r.error.code;

test('questionnaire covers the ten due-diligence domains; catalog has 13 controls; ids are unique; illustrative basis is stated', () => {
  assert.deepEqual(QUESTION_DOMAINS.map((d) => d.domainId), ['SEC', 'PRV', 'TRN', 'RET', 'MOD', 'ABU', 'RES', 'SUB', 'CON', 'TRA']);
  for (const d of QUESTION_DOMAINS) assert.ok(QUESTIONNAIRE.questions.filter((q) => q.domain === d.domainId).length >= 2, d.domainId);
  assert.equal(new Set(QUESTION_IDS).size, QUESTION_IDS.length);
  assert.equal(CONTROL_IDS.length, 13); assert.equal(new Set(CONTROL_IDS).size, 13);
  assert.equal(QUESTIONNAIRE.version, QUESTIONNAIRE_VERSION);
  assert.equal(QUESTIONNAIRE.basis, 'ILLUSTRATIVE_INTERNAL_DEMO');
  assert.match(QUESTIONNAIRE.statement, /never independently verified/);
  assert.match(CONTROL_CATALOG.statement, /does not read or interpret contracts/);
  assert.ok(Object.isFrozen(QUESTIONNAIRE.questions) && Object.isFrozen(CONTROL_CATALOG.controls));
  assert.equal(TPR_SETTINGS.questionnaire, QUESTIONNAIRE);
  assert.equal(TPR_SETTINGS.maxRequestBytes, TPR_MAX_REQUEST_BYTES);
});

test('boundary: no approval, verification, discovery, contract interpretation or regulatory determination; limitations stated', () => {
  assert.equal(TPR_BOUNDARY.supplierApproval, 'NOT_SUPPORTED');
  assert.equal(TPR_BOUNDARY.supplierVerification, 'NOT_SUPPORTED');
  assert.equal(TPR_BOUNDARY.certificationVerification, 'NOT_SUPPORTED');
  assert.equal(TPR_BOUNDARY.contractInterpretation, 'NOT_SUPPORTED');
  assert.equal(TPR_BOUNDARY.regulatoryDetermination, 'NOT_SUPPORTED');
  assert.equal(TPR_BOUNDARY.dataResidencyVerification, 'NOT_SUPPORTED');
  assert.equal(TPR_BOUNDARY.runtimeDependencyConfirmation, 'NOT_SUPPORTED');
  assert.equal(TPR_BOUNDARY.externalDiscovery, 'NONE');
  assert.equal(TPR_BOUNDARY.riskDecisionEffect, 'NONE'); assert.equal(TPR_BOUNDARY.authorizationEffect, 'NONE'); assert.equal(TPR_BOUNDARY.authorizationStatus, 'UNKNOWN');
  assert.equal(TPR_BOUNDARY.actorIdentity, 'UNVERIFIED');
  assert.ok(TPR_LIMITATIONS.length >= 8);
  assert.ok(TPR_LIMITATIONS.some((l) => /No independent supplier verification/.test(l)));
  assert.ok(TPR_LIMITATIONS.some((l) => /not a tamper-proof audit ledger/.test(l)));
  assert.match(METHODS.deduplication, /never merged/);
  assert.match(METHODS.concentration, /DECLARED provider group only/);
  for (const e of Object.values(E)) { assert.match(e.code, /^THIRD_PARTY_/); assert.ok(e.status >= 400 && e.status < 600); }
});

test('supplier: valid body; defaults; retired registration refused; enums and lengths enforced', () => {
  const r = /** @type {any} */ (validateRegisterSupplierRequest(supplierBody({ relationshipStatus: undefined, criticality: undefined, subprocessorDisclosure: undefined })));
  assert.equal(r.ok, true);
  assert.equal(r.value.definition.relationshipStatus, 'PROSPECTIVE');
  assert.equal(r.value.definition.criticality, 'NOT_ASSESSED');
  assert.equal(r.value.definition.subprocessorDisclosure, 'NOT_EVALUATED');
  assert.equal(code(validateRegisterSupplierRequest(supplierBody({ relationshipStatus: 'RETIRED' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterSupplierRequest(supplierBody({ classification: 'BIG_TECH' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterSupplierRequest(supplierBody({ name: 'x' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterSupplierRequest(supplierBody({ declaredAliases: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'] }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterSupplierRequest(supplierBody({ provenanceType: 'VERIFIED_SOURCE' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterSupplierRequest(supplierBody({ submissionKey: 'NOT-A-UUID' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterSupplierRequest(supplierBody({ description: 'bad\u0000text here' }))), E.INVALID_INPUT.code);
  assert.equal(validateRegisterSupplierRequest([]).ok, false);
  assert.equal(validateRegisterSupplierRequest(null).ok, false);
});

test('forged fields are refused with specific codes (verification, actor, approval, result, fetch, execution)', () => {
  const c = (/** @type {Record<string, unknown>} */ x) => code(validateRegisterSupplierRequest(supplierBody(x)));
  for (const k of ['verified', 'certified', 'certification', 'soc2', 'iso27001', 'dataResidencyVerified', 'supplierVerified', 'runtimeConfirmed', 'deployed']) assert.equal(c({ [k]: true }), E.VERIFICATION_NOT_ACCEPTED.code, k);
  for (const k of ['recordedBy', 'actor', 'createdBy', 'email']) assert.equal(c({ [k]: 'admin' }), E.ACTOR_NOT_ACCEPTED.code, k);
  for (const k of ['approved', 'approvedSupplier', 'compliant', 'authorized', 'riskDecision', 'trusted', 'safe']) assert.equal(c({ [k]: true }), E.APPROVAL_NOT_ACCEPTED.code, k);
  for (const k of ['score', 'riskScore', 'vendorRiskScore', 'exposureLevel', 'completeness', 'revision', 'createdAt', 'sha256', 'normalizedName', 'supplierId']) {
    const got = c({ [k]: 1 });
    assert.ok(got === E.RESULT_NOT_ACCEPTED.code || (k === 'supplierId' && got === E.INVALID_INPUT.code), `${k} → ${got}`);
  }
  for (const k of ['url', 'website', 'endpoint', 'filePath', 'apiKey', 'connector', 'vendorFeed', 'command', 'sql']) assert.equal(c({ [k]: 'x' }), E.FETCH_NOT_SUPPORTED.code, k);
  assert.equal(c({ favouriteColour: 'blue' }), E.INVALID_INPUT.code);
});

test('descriptive text: URLs, web addresses, paths and credential-looking content are refused (nothing is fetched)', () => {
  const c = (/** @type {Record<string, unknown>} */ x) => code(validateRegisterSupplierRequest(supplierBody(x)));
  assert.equal(c({ description: 'See https://vendor.example/trust for details' }), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(c({ description: 'See www.vendor-example.com for details' }), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(c({ provenanceDescription: 'Copied from C:\\Users\\someone\\vendor.docx file' }), E.FETCH_NOT_SUPPORTED.code);
  assert.equal(c({ description: 'key AKIAABCDEFGHIJKLMNOP leaked here' }), E.CREDENTIAL_REFUSED.code);
  assert.equal(code(validateRegisterOfferingRequest(offeringBody({ description: 'Endpoint https://api.vendor.example/v1 here' }))), E.FETCH_NOT_SUPPORTED.code);
});

test('conservative name normalization: only NFKC, case and whitespace — punctuation and legal-form words are kept', () => {
  assert.equal(normalizeName('  Synthetic   Model   AI '), 'synthetic model ai');
  assert.equal(normalizeName('SYNTHETIC MODEL AI'), normalizeName('synthetic model ai'));
  assert.equal(normalizeName('Ｓｙｎｔｈｅｔｉｃ'), 'synthetic'); // NFKC full-width
  assert.notEqual(normalizeName('Synthetic AI'), normalizeName('Synthetic AI Inc.'));
  assert.notEqual(normalizeName('Synthetic-AI'), normalizeName('Synthetic AI'));
});

test('offering: version format, defaults, retired registration refused', () => {
  const r = /** @type {any} */ (validateRegisterOfferingRequest(offeringBody({ declaredVersion: undefined, deploymentModel: undefined, dataProcessingRole: undefined })));
  assert.equal(r.ok, true);
  assert.equal(r.value.definition.declaredVersion, null, 'no version is invented');
  assert.equal(r.value.definition.deploymentModel, 'NOT_DECLARED');
  assert.equal(r.value.definition.dataProcessingRole, 'NOT_DETERMINED');
  assert.equal(code(validateRegisterOfferingRequest(offeringBody({ declaredVersion: 'v 1 !' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterOfferingRequest(offeringBody({ offeringStatus: 'RETIRED' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateRegisterOfferingRequest(offeringBody({ endpointUrl: 'x' }))), E.FETCH_NOT_SUPPORTED.code);
});

test('dependency: ids required; lineage and evidence references are identifiers only; status cannot be supplied at declaration', () => {
  assert.equal(validateDeclareDependencyRequest(dependencyBody(SUP, OFF)).ok, true);
  assert.equal(code(validateDeclareDependencyRequest(dependencyBody('ACME', OFF))), E.INVALID_INPUT.code);
  assert.equal(code(validateDeclareDependencyRequest(dependencyBody(SUP, OFF, { lineageComponentId: 'Synthetic vector store' }))), E.INVALID_INPUT.code, 'never a name');
  assert.equal(validateDeclareDependencyRequest(dependencyBody(SUP, OFF, { lineageComponentId: 'LCM-00000000000000A1', evidenceId: EVD })).ok, true);
  assert.equal(code(validateDeclareDependencyRequest(dependencyBody(SUP, OFF, { dependencyStatus: 'ACTIVE' }))), E.INVALID_INPUT.code);
  assert.equal(code(validateDeclareDependencyRequest(dependencyBody(SUP, OFF, { requirement: 'SOMETIMES' }))), E.INVALID_INPUT.code);
  const d = /** @type {any} */ (validateDeclareDependencyRequest(dependencyBody(SUP, OFF, { materiality: undefined, dataUseContext: undefined, alternativeProvider: undefined })));
  assert.equal(d.value.definition.materiality, 'NOT_ASSESSED'); assert.equal(d.value.definition.dataUseContext, 'NOT_DETERMINED'); assert.equal(d.value.definition.alternativeProvider, 'NOT_EVALUATED');
});

test('subprocessor: exactly one of a registered supplier or an unresolved declared name', () => {
  const base = { role: 'INFRASTRUCTURE_HOSTING', basis: 'SUPPLIER_DISCLOSURE_DECLARED', basisDescription: 'Listed in the synthetic supplier disclosure.', provenanceType: 'USER_DECLARED', submissionKey: randomUUID() };
  assert.equal(validateDeclareSubprocessorRequest({ ...base, subprocessorSupplierId: SUP }).ok, true);
  assert.equal(validateDeclareSubprocessorRequest({ ...base, declaredName: 'Synthetic Hosting Co' }).ok, true);
  assert.equal(validateDeclareSubprocessorRequest({ ...base }).ok, false);
  assert.equal(validateDeclareSubprocessorRequest({ ...base, subprocessorSupplierId: SUP, declaredName: 'Both' }).ok, false);
  assert.equal(code(validateDeclareSubprocessorRequest({ ...base, declaredName: 'Synthetic Hosting Co', hostingRegionVerified: true })), E.INVALID_INPUT.code);
  assert.equal(code(validateDeclareSubprocessorRequest({ ...base, declaredName: 'Synthetic Hosting Co', verified: true })), E.VERIFICATION_NOT_ACCEPTED.code);
});

test('revision request: only revisable fields; positive expected revision; reason required', () => {
  const ok = { changes: { criticality: 'CRITICAL' }, expectedRevision: 1, changeReason: 'Synthetic criticality change', submissionKey: randomUUID() };
  assert.equal(validateRevisionRequest(ok, 'supplier').ok, true);
  assert.equal(validateRevisionRequest({ ...ok, changes: {} }, 'supplier').ok, false);
  assert.equal(validateRevisionRequest({ ...ok, expectedRevision: 0 }, 'supplier').ok, false);
  assert.equal(validateRevisionRequest({ ...ok, changeReason: '' }, 'supplier').ok, false);
  assert.equal(code(validateRevisionRequest({ ...ok, changes: { approved: true } }, 'supplier')), E.APPROVAL_NOT_ACCEPTED.code);
  assert.equal(code(validateRevisionRequest({ ...ok, changes: { revision: 9 } }, 'supplier')), E.RESULT_NOT_ACCEPTED.code);
  assert.equal(validateRevisionRequest({ ...ok, changes: { criticality: 'HIGH' } }, 'subprocessor').ok, false, 'subprocessor revisions cannot change supplier fields');
  assert.equal(validateRevisionRequest({ ...ok, changes: { declarationStatus: 'RETIRED_RECORDED' } }, 'subprocessor').ok, true);
});

test('assessment: current questionnaire version only; rationale / note rules; evidence must be linked with a reason', () => {
  const rec = (/** @type {Record<string, unknown>} */ c) => validateRecordAssessmentRequest({ dependencyId: DEP, submissionKey: randomUUID(), ...c });
  assert.equal(rec(assessmentContent()).ok, true);
  assert.equal(code(rec(assessmentContent({ over: { questionnaireVersion: 'tpr-dd-2020.01-v0' } }))), E.QUESTIONNAIRE_VERSION_NOT_CURRENT.code);
  // NO / PARTIAL / NOT_APPLICABLE need a rationale.
  const noRationale = assessmentContent({ answers: { 'TPR-SEC-02': 'NO_REPORTED' } });
  noRationale.answers = noRationale.answers.map((a) => a.questionId === 'TPR-SEC-02' ? { questionId: a.questionId, response: a.response } : a);
  assert.equal(rec(noRationale).ok, false);
  // Exceptions need a note.
  const noNote = assessmentContent({ controls: { 'TPC-DPA': 'EXCEPTION_RECORDED' } });
  noNote.controls = noNote.controls.map((c) => c.controlId === 'TPC-DPA' ? { controlId: c.controlId, status: c.status } : c);
  assert.equal(rec(noNote).ok, false);
  // Evidence referenced without a link, and links without a reference, are refused.
  assert.equal(rec(assessmentContent({ evidence: { 'TPR-SEC-01': [EVD] }, links: [] })).ok, false);
  assert.equal(rec(assessmentContent({ links: [{ evidenceId: EVD2, linkReason: 'Unreferenced synthetic statement link.' }] })).ok, false);
  assert.equal(rec(assessmentContent({ evidence: { 'TPR-SEC-01': [EVD] } })).ok, true);
  // Evidence cannot support NOT_EVALUATED, and only DOCUMENTED_DECLARATION controls can carry evidence.
  const bad = assessmentContent();
  bad.answers = bad.answers.map((a) => a.questionId === 'TPR-ABU-01' ? { questionId: a.questionId, response: 'NOT_EVALUATED', evidenceIds: [EVD] } : a);
  bad.evidenceLinks = [{ evidenceId: EVD, linkReason: 'Synthetic statement linked to the answer.' }];
  assert.equal(rec(bad).ok, false);
  // Dates.
  assert.equal(rec(assessmentContent({ over: { assessmentDate: '2026-02-30' } })).ok, false);
  assert.equal(rec(assessmentContent({ over: { nextReassessmentDate: '2026-01-01' } })).ok, false, 'next reassessment before the assessment date');
  assert.equal(rec(assessmentContent({ links: [{ evidenceId: EVD, linkReason: 'Synthetic statement linked to the answer.', declaredIssuedOn: '2026-05-01', declaredExpiresOn: '2026-01-01' }], evidence: { 'TPR-SEC-01': [EVD] } })).ok, false);
  // Duplicate / unknown questions.
  const dup = assessmentContent(); dup.answers = [...dup.answers, dup.answers[0]];
  assert.equal(rec(dup).ok, false);
  const unknownQ = assessmentContent(); unknownQ.answers = [...unknownQ.answers.slice(1), { questionId: 'TPR-XXX-01', response: 'YES_REPORTED' }];
  assert.equal(rec(unknownQ).ok, false);
  // A disposition other than NOT_REVIEWED needs a note; approval-shaped dispositions do not exist.
  assert.equal(rec(assessmentContent({ over: { reviewDisposition: 'FOLLOW_UP_REQUIRED' } })).ok, false);
  assert.equal(rec(assessmentContent({ over: { reviewDisposition: 'FOLLOW_UP_REQUIRED', dispositionNote: 'Synthetic follow-up note for the supplier.' } })).ok, true);
  assert.equal(rec(assessmentContent({ over: { reviewDisposition: 'APPROVED' } })).ok, false);
  // Forged results / approvals / verification on assessment bodies and nested answers.
  assert.equal(code(rec({ ...assessmentContent(), exposureLevel: 'LOW' })), E.RESULT_NOT_ACCEPTED.code);
  assert.equal(code(rec({ ...assessmentContent(), supplierApproved: true })), E.APPROVAL_NOT_ACCEPTED.code);
  const forgedAnswer = assessmentContent(); forgedAnswer.answers = [{ ...forgedAnswer.answers[0], verified: true }, ...forgedAnswer.answers.slice(1)];
  assert.equal(code(rec(forgedAnswer)), E.VERIFICATION_NOT_ACCEPTED.code);
  // Missing answers are accepted (recorded as NOT_EVALUATED by the domain, never favourable).
  const partial = /** @type {any} */ (rec(assessmentContent({ omitAnswers: ['TPR-SEC-01', 'TPR-SEC-02'] })));
  assert.equal(partial.ok, true); assert.equal(partial.value.content.answers.length, QUESTION_IDS.length - 2);
});

test('assessment revision: expected revision, reason and optional material-change flag', () => {
  const ok = { ...assessmentContent(), expectedRevision: 1, revisionReason: 'Synthetic annual reassessment', submissionKey: randomUUID() };
  assert.equal(validateReviseAssessmentRequest(ok).ok, true);
  assert.equal(validateReviseAssessmentRequest({ ...ok, materialChange: 'yes' }).ok, false);
  assert.equal(validateReviseAssessmentRequest({ ...ok, expectedRevision: undefined }).ok, false);
  assert.equal(validateReviseAssessmentRequest({ ...ok, revisionReason: 'x' }).ok, false);
  assert.equal(/** @type {any} */ (validateReviseAssessmentRequest({ ...ok, materialChange: true })).value.materialChange, true);
});

test('queries, dates, ids and limits', () => {
  assert.equal(validateExportQuery(new URLSearchParams('format=csv')).ok, true);
  assert.equal(validateExportQuery(new URLSearchParams('format=xml')).ok, false);
  assert.equal(validateExportQuery(new URLSearchParams('path=/etc')).ok, false);
  assert.equal(validateSupplierListQuery(new URLSearchParams('classification=FOUNDATION_MODEL_PROVIDER&q=Synthetic')).ok, true);
  assert.equal(validateSupplierListQuery(new URLSearchParams('classification=X')).ok, false);
  assert.equal(validateSupplierListQuery(new URLSearchParams('sort=name')).ok, false);
  assert.equal(validateSupplierListQuery(new URLSearchParams('q=' + 'a'.repeat(81))).ok, false);
  assert.ok(isCalendarDate('2028-02-29')); assert.ok(!isCalendarDate('2027-02-29')); assert.ok(!isCalendarDate('1999-12-31')); assert.ok(!isCalendarDate('2026-1-1'));
  const g = () => randomUUID();
  assert.match(generateId.supplier(g), ID_PATTERNS.supplier); assert.match(generateId.offering(g), ID_PATTERNS.offering); assert.match(generateId.dependency(g), ID_PATTERNS.dependency);
  assert.match(generateId.assessment(g), ID_PATTERNS.assessment); assert.match(generateId.subprocessor(g), ID_PATTERNS.subprocessor);
  assert.equal(TPR_LIMITS.concentrationThreshold, 3); assert.equal(TPR_LIMITS.impactDepthMax, 3); assert.equal(TPR_MAX_REQUEST_BYTES, 65536);
});
