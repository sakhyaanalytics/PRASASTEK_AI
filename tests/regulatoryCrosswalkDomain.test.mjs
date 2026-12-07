// QUICKWIN-23 — pure contract and domain checks for regulatory crosswalks: request validation (classification, source
// addresses, forged fields, credentials, URLs, protected text), the seeded catalog's source discipline (no fabricated
// dates, unverified EU article references, a historical proposal without requirements), applicability admissibility,
// requirement status precedence, coverage denominators, literal edition comparison, GMR-REG condition derivation and
// CSV safety. Expected values are written out independently of the implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as K from '../server/contracts/regulatoryCrosswalkContract.mjs';
import * as D from '../server/domain/regulatoryCrosswalk.mjs';

const code = (/** @type {any} */ r) => (r.ok ? 'OK' : r.error.code);
const P = 'REGULATORY_CROSSWALK_';
const doc = (over = {}) => ({ title: 'Synthetic Policy', publisher: 'Synthetic Office', citation: 'SYN-1', classification: 'VOLUNTARY_RISK_FRAMEWORK', jurisdiction: 'Synthetic organization only',
  sourceAddress: 'https://policy.example.org/syn', contentLimitation: 'Synthetic test document only.', provenanceNote: 'Written by the synthetic test team.',
  firstEdition: { editionLabel: 'v1', effectiveDateNote: 'Synthetic: no legal effective date.', changeProvenance: 'Initial synthetic edition.' }, submissionKey: randomUUID(), ...over });
const reqAttrs = (over = {}) => ({ sectionReference: 'Section 1', summary: 'Synthetic summary of a practice.', category: 'GOVERNANCE_ACCOUNTABILITY', nature: 'GUIDANCE_STATEMENT', verificationNote: 'Synthetic note.', ...over });
const xw = (over = {}) => ({ requirementId: 'RCR-0000000000000001', controlId: 'GC-GOV-01', relationship: 'SUPPORTING_CONTROL', rationale: 'The control documents the described practice.',
  reviewDisposition: 'REVIEW_RECORDED', declaredReviewer: 'Synthetic Reviewer', submissionKey: randomUUID(), ...over });
const app = (over = {}) => ({ requirementId: 'RCR-0000000000000001', disposition: 'APPLICABLE_RECORDED', jurisdictionContext: 'Synthetic voluntary adoption', operatorRole: 'ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK',
  rationale: 'The synthetic governance team records adoption of this outcome.', declaredReviewer: 'Synthetic Lead', submissionKey: randomUUID(), ...over });

test('[1, 2, 5, 8, 10, 61] document validation: classification, consistency with status, https public citation addresses only', () => {
  assert.equal(code(K.validateRegisterDocumentRequest(doc())), 'OK');
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ classification: 'LAW' }))), P + 'INVALID_INPUT');
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ classification: 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED' }))), P + 'CLASSIFICATION_CONFLICT', 'a proposal can never be a current reference');
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ classification: 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED', documentStatus: 'HISTORICAL_PROPOSAL_NOT_ENACTED' }))), 'OK');
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ documentStatus: 'HISTORICAL_PROPOSAL_NOT_ENACTED' }))), P + 'CLASSIFICATION_CONFLICT');
  for (const a of ['http://policy.example.org/x', 'https://127.0.0.1/x', 'https://localhost/x', 'https://user:pw@policy.example.org/x', 'https://policy.example.org:8443/x', 'https://intranet.corp/x', 'file:///C:/x', 'ftp://policy.example.org/x'])
    assert.equal(code(K.validateRegisterDocumentRequest(doc({ sourceAddress: a }))), P + 'FETCH_NOT_SUPPORTED', a);
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ firstEdition: { editionLabel: 'v1', publicationDate: '2026-02-30', effectiveDateNote: 'Synthetic: none.', changeProvenance: 'Synthetic.' } }))), P + 'INVALID_INPUT', 'impossible calendar date');
  assert.equal(K.isCalendarDate('2024-02-29'), true); assert.equal(K.isCalendarDate('2023-02-29'), false);
  assert.equal(K.normalizeKey('  ＡＩ  Policy '), 'ai policy');
});

test('[58, 59, 60, 61] forged compliance, verification, actor, result and fetch fields; credentials and embedded URLs are refused', () => {
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ compliant: true }))), P + 'COMPLIANCE_NOT_ACCEPTED');
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ legalForce: 'Enforceable' }))), P + 'COMPLIANCE_NOT_ACCEPTED');
  assert.equal(code(K.validateRegisterDocumentRequest(doc({ sourceVerified: true }))), P + 'VERIFICATION_NOT_ACCEPTED');
  assert.equal(code(K.validateRecordCrosswalkRequest(xw({ legalReviewer: 'Counsel' }))), P + 'ACTOR_NOT_ACCEPTED');
  assert.equal(code(K.validateRecordCrosswalkRequest(xw({ complianceScore: 90 }))), P + 'RESULT_NOT_ACCEPTED');
  assert.equal(code(K.validateRecordCrosswalkRequest(xw({ crawl: true }))), P + 'FETCH_NOT_SUPPORTED');
  assert.equal(code(K.validateRecordApplicabilityRequest(app({ highRisk: true }))), P + 'COMPLIANCE_NOT_ACCEPTED');
  assert.equal(code(K.validateRecordApplicabilityRequest(app({ legallyApplicable: true }))), P + 'COMPLIANCE_NOT_ACCEPTED');
  assert.equal(code(K.validateRecordCrosswalkRequest(xw({ rationale: `Secret ${'AKIA' + 'ABCDEFGHIJKLMNOP'} attached.` }))), P + 'CREDENTIAL_REFUSED');
  assert.equal(code(K.validateRecordCrosswalkRequest(xw({ rationale: 'See https://example.org/page for the mapping basis.' }))), P + 'FETCH_NOT_SUPPORTED');
  assert.equal(code(K.validateRecordCrosswalkRequest(xw({ rationale: 'See C:\\data\\clauses.txt for the mapping basis today.' }))), P + 'FETCH_NOT_SUPPORTED');
});

test('[9, 13, 16] requirement attributes: no derived states, licensed text is never reproduced, paraphrase needs a checked source', () => {
  assert.equal(code(K.validateRequirementAttributes(reqAttrs(), { licensed: false })), 'OK');
  const v = K.validateRequirementAttributes(reqAttrs(), { licensed: false });
  assert.equal(v.ok && v.value.referenceState, 'SOURCE_UNVERIFIED', 'default reference state is unverified');
  assert.equal(code(K.validateRequirementAttributes(reqAttrs({ referenceState: 'SUPERSEDED_REFERENCE' }), { licensed: false })), P + 'INVALID_INPUT');
  assert.equal(code(K.validateRequirementAttributes(reqAttrs({ textProvenance: 'PARAPHRASED_SUMMARY_PUBLIC_SOURCE' }), { licensed: false })), P + 'INVALID_INPUT', 'paraphrase of an unverified source');
  assert.equal(code(K.validateRequirementAttributes(reqAttrs({ summary: 'The organization shall establish the scope per clause 4.3 of the standard.' }), { licensed: true })), P + 'PROTECTED_TEXT_REFUSED');
  assert.equal(code(K.validateRequirementAttributes(reqAttrs({ summary: 'x'.repeat(281) }), { licensed: true })), P + 'PROTECTED_TEXT_REFUSED');
  assert.equal(code(K.validateRequirementAttributes(reqAttrs({ referenceState: 'CURRENT_REFERENCE', textProvenance: 'PARAPHRASED_SUMMARY_PUBLIC_SOURCE' }), { licensed: true })), P + 'INVALID_INPUT', 'a licensed standard is not a public source');
});

test('[19, 20, 21] applicability: affirmative dispositions need rationale, context and a declared reviewer; NOT_ASSESSED is never recordable as a pass', () => {
  assert.equal(code(K.validateRecordApplicabilityRequest(app())), 'OK');
  assert.equal(code(K.validateRecordApplicabilityRequest(app({ rationale: 'short' }))), P + 'INVALID_INPUT');
  assert.equal(code(K.validateRecordApplicabilityRequest(app({ jurisdictionContext: null }))), P + 'INVALID_INPUT');
  assert.equal(code(K.validateRecordApplicabilityRequest(app({ declaredReviewer: null }))), P + 'INVALID_INPUT');
  assert.equal(code(K.validateRecordApplicabilityRequest(app({ disposition: 'NOT_APPLICABLE_RECORDED', rationale: 'too short' }))), P + 'INVALID_INPUT');
  assert.equal(code(K.validateRecordApplicabilityRequest({ requirementId: 'RCR-0000000000000001', disposition: 'REQUIRES_LEGAL_REVIEW', jurisdictionContext: 'Synthetic question', operatorRole: 'NOT_DECLARED', submissionKey: randomUUID() })), 'OK');
  assert.equal(code(K.validateRecordApplicabilityRequest(app({ disposition: 'COMPLIANT' }))), P + 'INVALID_INPUT');
});

test('[5, 6, 9, 10, 25] seeded catalog discipline: no fabricated dates or articles; voluntary never binding; historical proposal empty', () => {
  assert.equal(K.SEED_DOCUMENTS.length, 7);
  const reqs = K.SEED_DOCUMENTS.flatMap((d) => d.editions.flatMap((e) => e.requirements));
  assert.equal(reqs.length, 20);
  assert.equal(new Set(reqs.map((r) => r.requirementId)).size, 20);
  for (const d of K.SEED_DOCUMENTS) {
    assert.match(d.documentId, /^RCD-[0-9A-F]{16}$/);
    for (const e of d.editions) {
      assert.match(e.editionId, /^RCE-[0-9A-F]{16}$/);
      if (d.verificationState === 'SOURCE_NOT_ACCESSIBLE') assert.equal(e.publicationDate ?? null, null, `${d.referenceKey}: no date without an accessible source`);
      for (const r of e.requirements) {
        assert.match(r.requirementId, /^RCR-[0-9A-F]{16}$/);
        if (d.verificationState === 'SOURCE_NOT_ACCESSIBLE') assert.notEqual(r.textProvenance, 'PARAPHRASED_SUMMARY_PUBLIC_SOURCE', `${r.requirementKey}`);
        if (d.classification === 'MANAGEMENT_SYSTEM_STANDARD') assert.doesNotMatch(r.summary, /\bshall\b/i, 'no ISO normative text');
      }
    }
  }
  const eu = K.SEED_DOCUMENTS.find((d) => d.documentId === 'RCD-5EED000000000005');
  assert.equal(eu?.classification, 'BINDING_LEGISLATION');
  assert.ok(eu?.editions[0].requirements.every((r) => r.referenceState === 'SOURCE_UNVERIFIED'), 'EU article references remain unverified');
  assert.doesNotMatch(JSON.stringify(eu), /2 August 2026|2026-08-02|2027-08-02/, 'no obsolete or unverified application timeline is encoded');
  const aida = K.SEED_DOCUMENTS.find((d) => d.documentId === 'RCD-5EED000000000007');
  assert.equal(aida?.documentStatus, 'HISTORICAL_PROPOSAL_NOT_ENACTED'); assert.equal(aida?.editions[0].requirements.length, 0);
  for (const d of K.SEED_DOCUMENTS) if (d.classification !== 'BINDING_LEGISLATION') assert.doesNotMatch(D.legalForceOf(d.classification), /^(?!.*not enforceable).*enforceable/i, d.referenceKey);
  assert.equal(K.RCW_BOUNDARY.highRiskClassification, 'NOT_SUPPORTED'); assert.equal(K.RCW_BOUNDARY.legalDetermination, 'NOT_SUPPORTED');
});

test('[10, 25, 26, 34] applicability admissibility and wording', () => {
  assert.equal(D.applicableAdmissible({ editionSuperseded: false, referenceState: 'CURRENT_REFERENCE', documentStatus: 'CURRENT_REFERENCE', classification: 'BINDING_LEGISLATION' }), 'OK');
  assert.equal(D.applicableAdmissible({ editionSuperseded: true, referenceState: 'CURRENT_REFERENCE', documentStatus: 'CURRENT_REFERENCE', classification: 'BINDING_LEGISLATION' }), 'EDITION_SUPERSEDED');
  assert.equal(D.applicableAdmissible({ editionSuperseded: false, referenceState: 'DRAFT_REFERENCE', documentStatus: 'CURRENT_REFERENCE', classification: 'BINDING_LEGISLATION' }), 'NOT_EXISTING_LAW');
  assert.equal(D.applicableAdmissible({ editionSuperseded: false, referenceState: 'CURRENT_REFERENCE', documentStatus: 'HISTORICAL_PROPOSAL_NOT_ENACTED', classification: 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED' }), 'NOT_EXISTING_LAW');
  assert.match(String(D.dispositionMeaning('APPLICABLE_RECORDED', 'VOLUNTARY_RISK_FRAMEWORK')), /voluntary adoption.*not a legal obligation/);
  assert.match(String(D.dispositionMeaning('APPLICABLE_RECORDED', 'BINDING_LEGISLATION')), /not a legal determination/);
  assert.equal(D.dispositionMeaning('NOT_ASSESSED', 'BINDING_LEGISLATION'), null);
  assert.equal(D.derivedReferenceState('CURRENT_REFERENCE', true), 'SUPERSEDED_REFERENCE');
  assert.equal(D.derivedReferenceState('SOURCE_UNVERIFIED', false), 'SOURCE_UNVERIFIED');
});

/** @param {Partial<{ relationship: string, reviewDisposition: string, status: string, links: Array<{ liveState: string }>, pinned: number }>} o */
const traced = (o = {}) => {
  const c = { crosswalkId: 'RCX-0000000000000001', requirementId: 'RCR-0000000000000001', controlId: 'GC-GOV-01', revision: 1, status: o.status ?? 'ACTIVE', relationship: o.relationship ?? 'SUPPORTING_CONTROL',
    reviewDisposition: o.reviewDisposition ?? 'REVIEW_RECORDED', pinnedRequirementRevision: o.pinned ?? 1, editionId: 'RCE-0000000000000001', controlMappingId: null, controlMappingRevision: null,
    evidenceLinks: (o.links ?? []).map((l, i) => ({ evidenceId: `EVD-000000000000000${i}`, liveState: l.liveState })), recordLinks: [] };
  return { crosswalk: c, trace: D.crosswalkTraceability(c, { currentRequirementRevision: 1, editionSuperseded: false, currentMappingId: null, currentMappingRevision: null }) };
};
const status = (/** @type {any} */ applicability, /** @type {any[]} */ crosswalks, rev = 1) => D.requirementStatus({ applicability, currentRequirementRevision: rev, editionSuperseded: false, crosswalks }).status;
const A = (disposition = 'APPLICABLE_RECORDED', pinned = 1) => ({ status: 'ACTIVE', disposition, pinnedRequirementRevision: pinned });

test('[18, 31, 40, 46, 47, 48, 49] requirement status precedence and traceability (availability is never adequacy)', () => {
  assert.equal(status(null, []), 'APPLICABILITY_UNDETERMINED');
  assert.equal(status(null, [traced()]), 'APPLICABILITY_UNDETERMINED', 'a crosswalk never implies applicability');
  assert.equal(status(A('POTENTIALLY_APPLICABLE'), [traced()]), 'REVIEW_PENDING');
  assert.equal(status(A('REQUIRES_LEGAL_REVIEW'), [traced()]), 'REVIEW_PENDING');
  assert.equal(status(A('NOT_APPLICABLE_RECORDED'), []), 'NOT_APPLICABLE_RECORDED');
  assert.equal(status(A(), []), 'UNMAPPED');
  assert.equal(status(A(), [traced({ relationship: 'RELATED_REFERENCE' })]), 'UNMAPPED', 'a related reference is not support');
  assert.equal(status(A(), [traced({ reviewDisposition: 'NOT_REVIEWED' })]), 'REVIEW_PENDING');
  assert.equal(status(A(), [traced({ relationship: 'PARTIAL_SUPPORT' })]), 'PARTIALLY_MAPPED');
  assert.equal(status(A(), [traced()]), 'MAPPED');
  assert.equal(status(A(), [traced({ links: [{ liveState: 'WITHDRAWN' }] })]), 'EVIDENCE_UNAVAILABLE');
  assert.equal(status(A('APPLICABLE_RECORDED', 1), [traced()], 2), 'REFERENCE_VERSION_CHANGED');
  assert.equal(status(A(), [traced({ status: 'RETIRED_RECORDED' })]), 'UNMAPPED');
  const t = traced({ links: [{ liveState: 'AVAILABLE' }] }).trace;
  assert.equal(t.state, 'REVIEWED_WITH_EVIDENCE_REFERENCES'); assert.equal(t.evidenceAdequacy, 'NOT_EVALUATED'); assert.equal(t.eligible, true);
  assert.equal(traced({ reviewDisposition: 'REVIEW_FINDING_RECORDED' }).trace.eligible, false);
});

test('[44, 45, 46, 50, 51] coverage: explicit denominators, NOT_DETERMINED without applicable requirements, no percentage, deterministic', () => {
  const row = (/** @type {string} */ id, /** @type {any} */ a, /** @type {any[]} */ xs, rev = 1) => ({ requirementId: id, crosswalks: xs, ...D.requirementStatus({ applicability: a, currentRequirementRevision: rev, editionSuperseded: false, crosswalks: xs }) });
  const none = D.coverage([row('R1', null, []), row('R2', A('POTENTIALLY_APPLICABLE'), [])]);
  assert.equal(none.state, 'NOT_DETERMINED'); assert.deepEqual([none.crosswalkCoverage.numerator, none.crosswalkCoverage.denominator], [0, 0]); assert.ok(none.notDeterminedReason);
  const rows = [row('R1', A(), [traced({ links: [{ liveState: 'AVAILABLE' }] })]), row('R2', A(), [traced({ relationship: 'PARTIAL_SUPPORT' })]), row('R3', A(), []), row('R4', A('NOT_APPLICABLE_RECORDED'), []),
    row('R5', null, []), row('R6', A('REQUIRES_LEGAL_REVIEW'), []), row('R7', A('APPLICABLE_RECORDED', 1), [traced()], 2)];
  const c = D.coverage(rows);
  assert.equal(c.state, 'DETERMINED');
  assert.deepEqual([c.crosswalkCoverage.numerator, c.crosswalkCoverage.denominator], [2, 3], 'R1, R2 of R1–R3 (R4 excluded, R5/R6 never counted, R7 outdated)');
  assert.deepEqual([c.evidenceReferences.numerator, c.evidenceReferences.denominator], [1, 3]);
  assert.deepEqual(c.counts, { requirementsInScope: 7, applicableRecorded: 4, notAssessed: 1, potentiallyApplicable: 0, requiresLegalReview: 1, notApplicableRecorded: 1, unmapped: 1, partiallyMapped: 1, mapped: 1,
    mappingReviewPending: 0, evidenceUnavailable: 0, referenceVersionChanged: 1 });
  assert.doesNotMatch(JSON.stringify(c), /"(percentage|percent|score|complianceScore)"\s*:/, 'no percentage or score field'); assert.deepEqual(D.coverage(rows), c);
});

test('[17, 50] literal edition comparison never migrates and ignores the derived superseded marker', () => {
  const r = (/** @type {string} */ key, /** @type {string} */ summary, over = {}) => ({ requirementId: `RCR-${key}`, requirementKey: key, sectionReference: 'S', summary, category: 'C', nature: 'N', referenceState: 'CURRENT_REFERENCE', storedReferenceState: 'CURRENT_REFERENCE', textProvenance: 'T', ...over });
  const cmp = D.compareEditions([r('A', 'same', { referenceState: 'SUPERSEDED_REFERENCE' }), r('B', 'old'), r('C', 'gone')], [r('A', 'same'), r('B', 'new'), r('D', 'added')], new Map([['RCR-B', { applicability: 1, crosswalks: 2 }]]));
  assert.deepEqual(cmp.rows.map((x) => [x.requirementKey, x.result]), [['A', 'RECORDED_FIELDS_IDENTICAL'], ['B', 'RECORDED_FIELDS_DIFFER'], ['C', 'ONLY_IN_FROM_EDITION'], ['D', 'ONLY_IN_TO_EDITION']]);
  assert.deepEqual(cmp.rows[1].differingFields, ['summary']); assert.deepEqual(cmp.rows[1].recordsPinnedToFrom, { applicability: 1, crosswalks: 2 });
  assert.ok(cmp.rows.every((x) => x.migration === 'NOT_PERFORMED')); assert.deepEqual(cmp.totals, { identical: 1, differ: 1, onlyInFrom: 1, onlyInTo: 1 });
});

test('[52, 54] GMR-REG condition derivation: legal review, unmapped applicability, outdated references; no false clearance', () => {
  const appRec = (/** @type {any} */ o) => ({ assessmentId: 'RCA-0000000000000001', revision: 1, status: 'ACTIVE', disposition: 'APPLICABLE_RECORDED', requirementKey: 'K1', referenceOutdated: false, hasSupportCrosswalk: false, ...o });
  const res = D.regulatoryMonitoringResults({ applicabilities: [appRec({}), appRec({ assessmentId: 'RCA-0000000000000002', disposition: 'REQUIRES_LEGAL_REVIEW' })], crosswalks: [], alertActive: () => false });
  const ids = res.map((x) => x.ruleId).sort();
  assert.ok(ids.includes('GMR-REG-001'), JSON.stringify(res)); assert.ok(ids.includes('GMR-REG-004'), JSON.stringify(res));
  for (const x of res) { assert.match(x.sourceKey, /^RCA-/); assert.doesNotMatch(`${x.title} ${x.description}`, /\bnon-?compliant\b|\bviolat/i); }
});

test('[65] CSV export cells are formula-safe with BOM and CRLF', () => {
  const csv = D.crosswalkCsv({ systemId: 'AIS-0000000000A1', generatedAt: '2026-12-07T00:00:00.000Z', limitations: ['Not legal advice.'] }, [{ record_type: 'CROSSWALK', record_id: 'RCX-1', notes: '=SUM(A1:A2)', document: '@cmd', requirement_key: '+1', disposition: '-2' }]);
  assert.equal(csv.charCodeAt(0), 0xfeff); assert.ok(csv.endsWith('\r\n'));
  assert.ok(!/(^|,)[=+\-@]/m.test(csv.slice(1)), 'no cell starts with a formula trigger');
  assert.match(csv, /LIMITATION/); assert.match(csv, /Not legal advice/);
});
