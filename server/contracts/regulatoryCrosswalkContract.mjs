/**
 * QUICKWIN-23 — regulatory crosswalks, standards mapping & governance requirements traceability contract.
 *
 * Everything in this capability is a RECORDED DOCUMENTATION of interpretation by an unverified local user, never a legal
 * determination:
 *   - a reference document in the catalog is a citation record; its presence never means that it applies to anyone;
 *   - an applicability disposition is a RECORDED human determination (…_RECORDED) — PRASASTEK AI never infers
 *     jurisdiction, operator role, a high-risk classification or legal applicability from any other record;
 *   - a control crosswalk documents a relationship between a requirement and an existing QW13 governance control; it is
 *     not an attestation, and its review disposition is a local note;
 *   - evidence references are QW14 records read (never modified); their availability is not adequacy and never compliance;
 *   - coverage is a count with explicit denominators — never a compliance percentage, score or certification;
 *   - no URL is ever fetched: a source address is stored as citation text only.
 * Nothing here changes a risk decision, control mapping, evidence record, review, monitoring result, supplier record,
 * lineage record or authorization (which stays UNKNOWN).
 */
import { FORBIDDEN_CHARS, normalizeText } from './systemRegistrationContract.mjs';
import { looksLikeCredential } from './agentRuntimeContract.mjs';
import { GOVERNANCE_CONTROLS, CATALOG_VERSION as CONTROL_CATALOG_VERSION } from '../domain/governanceControlCatalog.mjs';

export const RCW_METHOD_VERSION = 'regulatory-crosswalk-v1';
export const COVERAGE_CALCULATION_VERSION = 'rcw-coverage-v1';
export const TRACEABILITY_VERSION = 'rcw-traceability-v1';
export const COMPARISON_VERSION = 'rcw-edition-comparison-v1';
export const EXPORT_SCHEMA_VERSION = 'prasastek.regulatory-crosswalk-export/1';
export const SEED_CATALOG_VERSION = 'rcw-catalog-2026.12-v1';
/** Date on which the seeded catalog entries were checked against the public pages named in their provenance. */
export const SEED_VERIFIED_ON = '2026-12-07';
export { CONTROL_CATALOG_VERSION };

// ---- enumerations -------------------------------------------------------------------------------------------
/** Reference categories — a voluntary framework can never be classified as binding legislation. */
export const DOCUMENT_CLASSIFICATIONS = Object.freeze(['BINDING_LEGISLATION', 'VOLUNTARY_RISK_FRAMEWORK', 'MANAGEMENT_SYSTEM_STANDARD', 'GUIDANCE_OR_RECOMMENDED_PRACTICE', 'GOVERNMENT_POLICY_INSTRUMENT',
  'PROPOSAL_WITHDRAWN_OR_SUPERSEDED']);
export const DOCUMENT_STATUSES = Object.freeze(['CURRENT_REFERENCE', 'HISTORICAL_PROPOSAL_NOT_ENACTED', 'WITHDRAWN_REFERENCE', 'SUPERSEDED_REFERENCE']);
/** Legal-force wording derived from the classification (never supplied). */
export const LEGAL_FORCE = Object.freeze({
  BINDING_LEGISLATION: 'Binding legislation (as classified) — applicability to any organization or system is NOT determined here',
  VOLUNTARY_RISK_FRAMEWORK: 'Voluntary framework — not enforceable law',
  MANAGEMENT_SYSTEM_STANDARD: 'Voluntary standard — not enforceable law; conformity is not certified here',
  GUIDANCE_OR_RECOMMENDED_PRACTICE: 'Guidance — not enforceable law',
  GOVERNMENT_POLICY_INSTRUMENT: 'Government policy instrument — binding only within its own stated scope; not a general private-sector law',
  PROPOSAL_WITHDRAWN_OR_SUPERSEDED: 'Proposal, withdrawn or superseded instrument — not an active legal obligation',
});
export const PROVENANCE_TYPES = Object.freeze(['SEEDED_CATALOG', 'USER_DECLARED']);
/** How the bibliographic record was checked. Nothing here is an authenticity attestation. */
export const VERIFICATION_STATES = Object.freeze(['PUBLIC_SOURCE_CHECKED', 'SOURCE_NOT_ACCESSIBLE', 'USER_DECLARED_UNVERIFIED']);
export const REQUIREMENT_CATEGORIES = Object.freeze(['GOVERNANCE_ACCOUNTABILITY', 'AI_RISK_MANAGEMENT', 'DATA_GOVERNANCE', 'TRANSPARENCY_DOCUMENTATION', 'HUMAN_OVERSIGHT', 'MODEL_TESTING_EVALUATION',
  'MONITORING_LIFECYCLE', 'THIRD_PARTY_OVERSIGHT', 'SECURITY_RESILIENCE', 'INCIDENT_REPORTING_RESPONSE', 'SCOPE_AND_APPLICABILITY']);
export const REQUIREMENT_NATURES = Object.freeze(['OBLIGATION_AS_CITED', 'OUTCOME_OR_PRACTICE', 'GUIDANCE_STATEMENT', 'SCOPE_STATEMENT', 'PLACEHOLDER_NOT_POPULATED']);
/** Stored requirement states. SUPERSEDED_REFERENCE is DERIVED (its edition was superseded) and never stored. */
export const REQUIREMENT_STATES = Object.freeze(['CURRENT_REFERENCE', 'SUPERSEDED_REFERENCE', 'DRAFT_REFERENCE', 'HISTORICAL_REFERENCE', 'SOURCE_UNVERIFIED']);
export const STORED_REQUIREMENT_STATES = Object.freeze(['CURRENT_REFERENCE', 'DRAFT_REFERENCE', 'HISTORICAL_REFERENCE', 'SOURCE_UNVERIFIED']);
export const TEXT_PROVENANCE = Object.freeze(['PARAPHRASED_SUMMARY_PUBLIC_SOURCE', 'LICENSED_TEXT_NOT_REPRODUCED', 'USER_SUMMARY_UNVERIFIED', 'NOT_POPULATED']);
export const DISPOSITIONS = Object.freeze(['NOT_ASSESSED', 'APPLICABLE_RECORDED', 'NOT_APPLICABLE_RECORDED', 'POTENTIALLY_APPLICABLE', 'REQUIRES_LEGAL_REVIEW']);
/** Dispositions that need a meaningful rationale (an affirmative or negative recorded determination). */
export const RATIONALE_DISPOSITIONS = Object.freeze(['APPLICABLE_RECORDED', 'NOT_APPLICABLE_RECORDED']);
export const OPERATOR_ROLES = Object.freeze(['NOT_DECLARED', 'PROVIDER_DECLARED', 'DEPLOYER_DECLARED', 'IMPORTER_DECLARED', 'DISTRIBUTOR_DECLARED', 'PRODUCT_MANUFACTURER_DECLARED',
  'AUTHORISED_REPRESENTATIVE_DECLARED', 'FEDERAL_INSTITUTION_DECLARED', 'ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK', 'OTHER_DECLARED']);
export const RELATIONSHIPS = Object.freeze(['SUPPORTING_CONTROL', 'PARTIAL_SUPPORT', 'RELATED_REFERENCE', 'REQUIRES_REVIEW']);
/** Relationships that can count towards crosswalk coverage (once reviewed and current). */
export const SUPPORT_RELATIONSHIPS = Object.freeze(['SUPPORTING_CONTROL', 'PARTIAL_SUPPORT']);
export const REVIEW_DISPOSITIONS = Object.freeze(['NOT_REVIEWED', 'REVIEW_RECORDED', 'REVIEW_FINDING_RECORDED']);
export const RECORD_STATUSES = Object.freeze(['ACTIVE', 'RETIRED_RECORDED']);
export const REVISION_EVENTS = Object.freeze(['RECORDED', 'REVISED', 'RETIRED']);
/** Existing governance records a crosswalk may reference (read-only, same AI system). */
export const RECORD_TYPES = Object.freeze({
  GOVERNANCE_REVIEW: Object.freeze({ pattern: /^GRV-[0-9A-F]{16}$/, label: 'QW15 governance review' }),
  DRIFT_EVALUATION: Object.freeze({ pattern: /^DME-[0-9A-F]{16}$/, label: 'QW17 drift evaluation' }),
  PERFORMANCE_EVALUATION: Object.freeze({ pattern: /^PME-[0-9A-F]{16}$/, label: 'QW18 performance / fairness evaluation' }),
  LLM_RAG_EVALUATION: Object.freeze({ pattern: /^LEV-[0-9A-F]{16}$/, label: 'QW19 LLM / RAG evaluation' }),
  AGENT_RUNTIME_EVALUATION: Object.freeze({ pattern: /^AEL-[0-9A-F]{16}$/, label: 'QW20 agentic runtime evaluation' }),
  AI_BOM_SNAPSHOT: Object.freeze({ pattern: /^LBS-[0-9A-F]{16}$/, label: 'QW21 AI-BOM snapshot' }),
  THIRD_PARTY_ASSESSMENT: Object.freeze({ pattern: /^TPA-[0-9A-F]{16}$/, label: 'QW22 supplier assessment' }),
  GOVERNANCE_ALERT: Object.freeze({ pattern: /^GAL-[0-9A-F]{16}$/, label: 'QW16 governance alert (an observation — never proof of a violation)' }),
});
export const RECORD_TYPE_IDS = Object.freeze(Object.keys(RECORD_TYPES));
/** Live state of a QW14 evidence reference or an existing governance record reference. */
export const LINK_STATES = Object.freeze(['AVAILABLE', 'WITHDRAWN', 'SUPERSEDED', 'INTEGRITY_CHECK_FAILED', 'NOT_FOUND']);
/** Traceability states of one crosswalk (precedence order, most specific first). Not legal-compliance determinations. */
export const CROSSWALK_STATES = Object.freeze(['REFERENCE_CONTEXT_CHANGED', 'EVIDENCE_UNAVAILABLE', 'REVIEW_FINDING_RECORDED', 'MAPPING_NOT_REVIEWED', 'NO_SUPPORTING_EVIDENCE',
  'REVIEWED_WITH_EVIDENCE_REFERENCES', 'RETIRED_RECORDED']);
/** Neutral per-requirement traceability labels. */
export const REQUIREMENT_STATUSES = Object.freeze(['APPLICABILITY_UNDETERMINED', 'REVIEW_PENDING', 'NOT_APPLICABLE_RECORDED', 'UNMAPPED', 'PARTIALLY_MAPPED', 'MAPPED', 'EVIDENCE_UNAVAILABLE',
  'REFERENCE_VERSION_CHANGED']);

// ---- identifiers, limits ------------------------------------------------------------------------------------
export const SYSTEM_ID_PATTERN = /^AIS-[0-9A-F]{12}$/;
export const ID_PATTERNS = Object.freeze({ document: /^RCD-[0-9A-F]{16}$/, edition: /^RCE-[0-9A-F]{16}$/, requirement: /^RCR-[0-9A-F]{16}$/, applicability: /^RCA-[0-9A-F]{16}$/, crosswalk: /^RCX-[0-9A-F]{16}$/ });
export const EVIDENCE_ID_PATTERN = /^EVD-[0-9A-F]{16}$/;
export const CONTROL_IDS = Object.freeze(GOVERNANCE_CONTROLS.map((c) => c.controlId));
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._()/:-]{0,63}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export const RCW_LIMITS = Object.freeze({
  documentsMax: 200, editionsPerDocumentMax: 50, requirementsPerEditionMax: 300, requirementRevisionsMax: 50, applicabilityPerSystemMax: 1000, crosswalksPerSystemMax: 2000,
  revisionsMax: 100, evidenceLinksMax: 10, recordLinksMax: 10, listMax: 1000, exportMaxBytes: 4 * 1024 * 1024,
});
export const RCW_MAX_REQUEST_BYTES = 32 * 1024;
export const TEXT_LIMITS = Object.freeze({
  title: Object.freeze({ min: 3, max: 200 }), publisher: Object.freeze({ min: 2, max: 160 }), citation: Object.freeze({ min: 3, max: 200 }), jurisdiction: Object.freeze({ min: 2, max: 200 }),
  note: Object.freeze({ min: 10, max: 800 }), editionLabel: Object.freeze({ min: 1, max: 80 }), amendment: Object.freeze({ min: 3, max: 300 }), summary: Object.freeze({ min: 10, max: 600 }),
  rationale: Object.freeze({ min: 10, max: 1200 }), affirmativeRationale: Object.freeze({ min: 25, max: 1200 }), context: Object.freeze({ min: 3, max: 400 }), reviewer: Object.freeze({ min: 2, max: 100 }),
  reason: Object.freeze({ min: 5, max: 300 }), linkReason: Object.freeze({ min: 10, max: 300 }), sourceAddress: Object.freeze({ min: 12, max: 300 }),
});

export const RCW_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  controlMappingEffect: 'NONE',
  evidenceEffect: 'NONE',
  governanceReviewEffect: 'NONE',
  monitoringResultEffect: 'NONE',
  legalDetermination: 'NOT_SUPPORTED',
  applicabilityInference: 'NOT_SUPPORTED',
  highRiskClassification: 'NOT_SUPPORTED',
  complianceCertification: 'NOT_SUPPORTED',
  sourceAuthenticityAttestation: 'NOT_SUPPORTED',
  legalChangeMonitoring: 'NOT_SUPPORTED',
  remoteFetching: 'NONE',
  actorIdentity: 'UNVERIFIED',
  meaning: 'Regulatory crosswalk records document references, recorded applicability determinations and control relationships entered by an unverified local user. They are not legal advice, a legal applicability determination, a compliance or conformity statement, a certification or a regulatory approval.',
  applicability: 'Applicability dispositions are recorded human determinations. PRASASTEK AI never infers jurisdiction, operator role, a high-risk classification or legal applicability, and an AI risk tier is never a legal classification.',
  coverage: 'Coverage counts recorded relationships with explicit denominators. It is not a compliance percentage, a score or a readiness statement; evidence availability is not evidence adequacy.',
});
export const RCW_PROVENANCE = Object.freeze({
  label: 'Regulatory Crosswalks',
  storage: 'local-sqlite-database',
  durability: 'Reference documents, immutable editions, requirement revisions, applicability revisions, crosswalk revisions and their evidence / record links are written in single IMMEDIATE transactions to the local SQLite registry database and retained across API restarts.',
  limitations: 'Recorded by an unverified local user. Source addresses are citations only — nothing is fetched. QW13 controls and mappings, QW14 evidence and QW15–QW22 records are read, never modified. Ordinary SQLite history: not tamper-proof or audit-certified.',
});
export const RCW_LIMITATIONS = Object.freeze([
  'No legal advice and no legal applicability determination: dispositions are recorded human determinations.',
  'No automated compliance, conformity or ISO/IEC certification; coverage counts are not compliance percentages.',
  'No independent source authenticity attestation; seeded catalog entries record how and when their public source was checked.',
  'No automatic legal change monitoring or discovery: new editions are registered explicitly and never compared semantically.',
  'No guaranteed correctness of human-entered summaries, applicability determinations or mappings.',
  'No reproduction of unlicensed normative standard text; ISO/IEC entries are bibliographic records with unpopulated placeholders.',
  'Reviewer identities are declared text and are not verified; there is no production IAM / RBAC.',
  'Evidence presence or availability is not evidence adequacy and not proof of real-world compliance.',
  'The SQLite history is not a tamper-proof audit ledger.',
]);
export const METHODS = Object.freeze({
  traceability: 'Per crosswalk (latest revision), first match wins: RETIRED_RECORDED; REFERENCE_CONTEXT_CHANGED (pinned edition superseded, pinned requirement revision older than current, or the QW13 mapping of the control changed since the crosswalk was recorded); EVIDENCE_UNAVAILABLE (a linked evidence or record reference is not AVAILABLE); REVIEW_FINDING_RECORDED; MAPPING_NOT_REVIEWED; NO_SUPPORTING_EVIDENCE (reviewed, nothing linked); REVIEWED_WITH_EVIDENCE_REFERENCES (adequacy NOT evaluated).',
  eligibleCrosswalk: 'An eligible reviewed control mapping: ACTIVE crosswalk, relationship SUPPORTING_CONTROL or PARTIAL_SUPPORT, review disposition REVIEW_RECORDED, pinned to the current requirement revision of a non-superseded edition, and its control context unchanged.',
  coverage: 'Crosswalk coverage = requirements recorded APPLICABLE_RECORDED (current, ACTIVE applicability) having at least one eligible reviewed control mapping / requirements recorded APPLICABLE_RECORDED, within the selected edition and AI system. NOT_DETERMINED when the denominator is 0. NOT_ASSESSED, POTENTIALLY_APPLICABLE and REQUIRES_LEGAL_REVIEW are reported separately and never counted as satisfied; NOT_APPLICABLE_RECORDED is excluded from the denominator and never counted as a successful control assessment.',
  evidenceReferences: 'Applicable requirements with evidence references = applicable requirements whose eligible mappings have at least one linked reference and all linked references AVAILABLE / requirements recorded APPLICABLE_RECORDED. Availability is not adequacy.',
  comparison: 'Edition comparison matches requirement identifiers (requirement keys) recorded under two explicitly selected editions and compares their recorded fields literally. It is not a semantic, legal or LLM comparison and does not prove that a requirement changed or did not change.',
});

const ERR = (/** @type {string} */ code, /** @type {number} */ status, /** @type {string} */ message) => Object.freeze({ code: `REGULATORY_CROSSWALK_${code}`, status, message });
export const RCW_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: ERR('INVALID_INPUT', 400, 'The regulatory crosswalk request has invalid or missing fields.'),
  INVALID_SYSTEM_ID: ERR('INVALID_SYSTEM_ID', 400, 'The AI system identifier is not a valid locally registered system identifier.'),
  INVALID_ID: ERR('INVALID_ID', 400, 'The identifier is not a valid regulatory crosswalk identifier.'),
  COMPLIANCE_NOT_ACCEPTED: ERR('COMPLIANCE_NOT_ACCEPTED', 400, 'Compliance, conformity, certification, legal-approval and high-risk classification fields cannot be supplied: a crosswalk documents relationships and never establishes compliance or legal status.'),
  VERIFICATION_NOT_ACCEPTED: ERR('VERIFICATION_NOT_ACCEPTED', 400, 'Verification and attestation claims cannot be supplied: sources and reviewers are recorded as declared and never verified in this build.'),
  RESULT_NOT_ACCEPTED: ERR('RESULT_NOT_ACCEPTED', 400, 'Identifiers, revisions, states, coverage, traceability results, digests and server timestamps are calculated by the server and cannot be supplied.'),
  ACTOR_NOT_ACCEPTED: ERR('ACTOR_NOT_ACCEPTED', 400, 'A verified actor identity cannot be supplied: no verified identity exists in this build, so records are unverified (a declared reviewer name is recorded as text).'),
  FETCH_NOT_SUPPORTED: ERR('FETCH_NOT_SUPPORTED', 400, 'Remote fetching, crawling, file paths and connectors are not supported. A source address is recorded as citation text only (https, public host) and is never fetched.'),
  CREDENTIAL_REFUSED: ERR('CREDENTIAL_REFUSED', 400, 'The content looks like a real credential. Synthetic demonstrations must never contain credentials. Nothing was recorded.'),
  CLASSIFICATION_CONFLICT: ERR('CLASSIFICATION_CONFLICT', 400, 'The classification and status are inconsistent (for example a proposal recorded as current binding legislation). A voluntary framework is never recorded as enforceable legislation.'),
  LEGAL_FORCE_NOT_SUPPORTED: ERR('LEGAL_FORCE_NOT_SUPPORTED', 400, 'A draft, historical or proposal reference cannot be recorded as applicable: pending or historical legislation is not existing law. Record POTENTIALLY_APPLICABLE or REQUIRES_LEGAL_REVIEW instead.'),
  PROTECTED_TEXT_REFUSED: ERR('PROTECTED_TEXT_REFUSED', 400, 'Verbatim text of a licensed standard cannot be recorded here. Record a short internal summary, or leave the requirement as an unpopulated placeholder.'),
  LOCAL_ONLY: ERR('LOCAL_ONLY', 403, 'Regulatory crosswalks are restricted to local loopback clients in this demonstration (no verified identity exists).'),
  FIXTURE_READ_ONLY: ERR('FIXTURE_READ_ONLY', 403, 'Synthetic fixture systems are read-only; applicability and crosswalks are available for locally registered systems only.'),
  NOT_FOUND: ERR('SYSTEM_NOT_FOUND', 404, 'No locally registered AI system has this identifier.'),
  DOCUMENT_NOT_FOUND: ERR('DOCUMENT_NOT_FOUND', 404, 'No reference document with this identifier is recorded.'),
  EDITION_NOT_FOUND: ERR('EDITION_NOT_FOUND', 404, 'No document edition with this identifier is recorded for this document.'),
  REQUIREMENT_NOT_FOUND: ERR('REQUIREMENT_NOT_FOUND', 404, 'No requirement with this identifier is recorded.'),
  APPLICABILITY_NOT_FOUND: ERR('APPLICABILITY_NOT_FOUND', 404, 'No applicability assessment with this identifier exists for this AI system.'),
  CROSSWALK_NOT_FOUND: ERR('CROSSWALK_NOT_FOUND', 404, 'No control crosswalk with this identifier exists for this AI system.'),
  METHOD_NOT_ALLOWED: ERR('METHOD_NOT_ALLOWED', 405, 'This method is not supported for this resource.'),
  CONTROL_NOT_FOUND: ERR('CONTROL_NOT_FOUND', 409, 'The control must be an existing governance control of the QW13 catalog. Controls are never created or matched by text similarity.'),
  DUPLICATE_DOCUMENT: ERR('DUPLICATE_DOCUMENT', 409, 'A reference document with the same citation identifier is already recorded. Register a new edition of it instead.'),
  DUPLICATE_EDITION: ERR('DUPLICATE_EDITION', 409, 'An edition with this label is already recorded for this document.'),
  DUPLICATE_REQUIREMENT: ERR('DUPLICATE_REQUIREMENT', 409, 'A requirement with this identifier is already recorded in this edition. Record a revision of it instead.'),
  APPLICABILITY_EXISTS: ERR('APPLICABILITY_EXISTS', 409, 'An applicability assessment is already recorded for this requirement and AI system. Record a new revision of it instead.'),
  DUPLICATE_CROSSWALK: ERR('DUPLICATE_CROSSWALK', 409, 'A crosswalk between this requirement and this control is already recorded for this AI system. Record a new revision of it instead.'),
  SUPERSESSION_INVALID: ERR('SUPERSESSION_INVALID', 409, 'The superseded edition must be a current edition of the same document.'),
  EDITION_SUPERSEDED: ERR('EDITION_SUPERSEDED', 409, 'The edition is superseded and kept read-only; new requirements, applicability assessments and crosswalks must reference a current edition.'),
  EVIDENCE_NOT_FOUND: ERR('EVIDENCE_NOT_FOUND', 409, 'The evidence reference must be an evidence record of this AI system.'),
  EVIDENCE_NOT_ADMISSIBLE: ERR('EVIDENCE_NOT_ADMISSIBLE', 409, 'Withdrawn, superseded or integrity-failed evidence cannot be linked as a supporting reference.'),
  RECORD_NOT_FOUND: ERR('RECORD_NOT_FOUND', 409, 'The governance record reference must be an existing record of this AI system.'),
  RETIRED_RECORD: ERR('RETIRED_RECORD', 409, 'This record is retired (recorded) and kept read-only.'),
  RETIRED: ERR('SYSTEM_RETIRED', 409, 'Retired AI systems are kept read-only; applicability and crosswalks cannot be changed.'),
  STALE_REVISION: ERR('STALE_REVISION', 409, 'The record changed after you opened it. Review the latest revision before trying again.'),
  NO_CHANGE: ERR('NO_CHANGE', 409, 'The requested values equal the current revision; no revision was recorded.'),
  SUBMISSION_CONFLICT: ERR('SUBMISSION_CONFLICT', 409, 'This submission key was already used for a different request.'),
  CAPACITY: ERR('CAPACITY', 409, 'The demonstration limit for regulatory crosswalk records has been reached. Nothing was saved.'),
  EXPORT_TOO_LARGE: ERR('EXPORT_TOO_LARGE', 413, 'The export is larger than the demonstration limit. Nothing was exported.'),
  REQUEST_TOO_LARGE: ERR('REQUEST_TOO_LARGE', 413, `The request is larger than the demonstration limit (${RCW_MAX_REQUEST_BYTES} bytes). Nothing was recorded.`),
  UNSUPPORTED_MEDIA_TYPE: ERR('UNSUPPORTED_MEDIA_TYPE', 415, 'Requests must be sent as application/json.'),
  UNAVAILABLE: ERR('UNAVAILABLE', 503, 'Regulatory crosswalk storage is unavailable. Nothing was changed.'),
  WRITE_FAILED: ERR('WRITE_FAILED', 503, 'The regulatory crosswalk record could not be durably saved. Nothing was changed.'),
});
const E = RCW_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} RcwError */

// ---- seeded reference catalog (server-owned; inserted once, never rewritten) -----------------------------------
const SEED = 'RCD-5EED0000000000';
const SEED_E = 'RCE-5EED0000000000';
const SEED_R = 'RCR-5EED0000';
const NIST_NOTE = `Identifier and statement checked on ${SEED_VERIFIED_ON} against the NIST AI RMF Core page (airc.nist.gov, section 5). Internal paraphrase of a US Government publication — consult the source; the page notes that a revised AI RMF version is in progress.`;
const EU_LIMIT = `Source limitation (${SEED_VERIFIED_ON}): the authoritative EUR-Lex text and its consolidated versions returned no content, so the article identifier, heading and any amendment could not be checked in this build. Topic as commonly cited only — verify against the consolidated instrument before relying on it.`;
const ISO_LIMIT = `Source limitation (${SEED_VERIFIED_ON}): the ISO catalogue page was not accessible (HTTP 403). Licensed normative clause text is not reproduced and no clause identifier is recorded.`;
/**
 * @typedef {{ requirementId: string, requirementKey: string, sectionReference: string, summary: string, category: string, nature: string, referenceState: string, textProvenance: string, verificationNote: string }} SeedRequirement
 * @typedef {{ editionId: string, editionLabel: string, amendmentReference: string | null, publicationDate: string | null, consolidationDate: string | null, effectiveDateNote: string, verificationState: string, verificationNote: string, requirements: readonly SeedRequirement[] }} SeedEdition
 * @typedef {{ documentId: string, referenceKey: string, title: string, publisher: string, citation: string, classification: string, jurisdiction: string, sourceAddress: string, documentStatus: string, verificationState: string, verificationNote: string, contentLimitation: string, editions: readonly SeedEdition[] }} SeedDocument
 */
/** @param {string} id @param {string} key @param {string} ref @param {string} summary @param {string} category @param {string} nature @param {string} state @param {string} prov @param {string} note @returns {SeedRequirement} */
const r = (id, key, ref, summary, category, nature, state, prov, note) => Object.freeze({ requirementId: SEED_R + id, requirementKey: key, sectionReference: ref, summary, category, nature, referenceState: state, textProvenance: prov, verificationNote: note });
const nist = (/** @type {string} */ id, /** @type {string} */ key, /** @type {string} */ summary, /** @type {string} */ category) => r(id, key, `AI RMF Core, ${key.split(' ')[0]} function, subcategory ${key}`, summary, category, 'OUTCOME_OR_PRACTICE', 'CURRENT_REFERENCE', 'PARAPHRASED_SUMMARY_PUBLIC_SOURCE', NIST_NOTE);
const eu = (/** @type {string} */ id, /** @type {string} */ art, /** @type {string} */ topic, /** @type {string} */ category) => r(id, `Article ${art}`, `Regulation (EU) 2024/1689, Article ${art} (identifier not verified in this build)`, `Topic as commonly cited: ${topic}. Unverified internal label — not the legal text.`, category, 'OBLIGATION_AS_CITED', 'SOURCE_UNVERIFIED', 'USER_SUMMARY_UNVERIFIED', EU_LIMIT);
const iso = (/** @type {string} */ id, /** @type {string} */ n, /** @type {string} */ category) => r(id, `PLACEHOLDER-${n}`, 'No clause identifier recorded (licensed text not available to this catalog)', 'Not populated — requirement placeholder for a licensed standard. Record the clause reference and an internal summary from a licensed copy.', category, 'PLACEHOLDER_NOT_POPULATED', 'SOURCE_UNVERIFIED', 'NOT_POPULATED', ISO_LIMIT);

/** @type {readonly SeedDocument[]} */
export const SEED_DOCUMENTS = Object.freeze([
  Object.freeze({ documentId: SEED + '01', referenceKey: 'NIST-AI-RMF', title: 'Artificial Intelligence Risk Management Framework (AI RMF 1.0)', publisher: 'National Institute of Standards and Technology (NIST)',
    citation: 'NIST AI RMF 1.0', classification: 'VOLUNTARY_RISK_FRAMEWORK', jurisdiction: 'United States — voluntary framework, usable by any organization; no legal force',
    sourceAddress: 'https://airc.nist.gov/airmf-resources/airmf/5-sec-core/', documentStatus: 'CURRENT_REFERENCE', verificationState: 'PUBLIC_SOURCE_CHECKED',
    verificationNote: `Function names (GOVERN, MAP, MEASURE, MANAGE) and the seeded subcategory identifiers were checked on ${SEED_VERIFIED_ON} against the NIST AI RMF Core page. The NIST AI 600-1 page states that the AI RMF was released in January 2023.`,
    contentLimitation: 'Short internal paraphrases only. NIST notes that a revised AI RMF version is in progress; this entry records version 1.0.',
    editions: Object.freeze([Object.freeze({ editionId: SEED_E + '11', editionLabel: '1.0', amendmentReference: null, publicationDate: null, consolidationDate: null,
      effectiveDateNote: 'Released January 2023 (month stated by NIST; exact day not recorded). A voluntary framework has no legal effective or application date.', verificationState: 'PUBLIC_SOURCE_CHECKED',
      verificationNote: `Release month read on the NIST AI 600-1 publication page on ${SEED_VERIFIED_ON}.`,
      requirements: Object.freeze([
        nist('00000101', 'GOVERN 1.1', 'Legal and regulatory requirements involving AI are understood, managed and documented.', 'GOVERNANCE_ACCOUNTABILITY'),
        nist('00000102', 'GOVERN 1.5', 'Ongoing monitoring and periodic review of the risk management process and its outcomes are planned, with roles, responsibilities and review frequency defined.', 'MONITORING_LIFECYCLE'),
        nist('00000103', 'GOVERN 3.2', 'Policies and procedures define and differentiate roles and responsibilities for human-AI configurations and the oversight of AI systems.', 'HUMAN_OVERSIGHT'),
        nist('00000104', 'GOVERN 6.1', 'Policies and procedures address AI risks associated with third-party entities, including intellectual-property rights.', 'THIRD_PARTY_OVERSIGHT'),
        nist('00000105', 'MAP 1.1', 'Intended purposes, beneficial uses, context-specific laws, norms and expectations, and deployment settings of the AI system are understood and documented.', 'TRANSPARENCY_DOCUMENTATION'),
        nist('00000106', 'MAP 4.1', 'Approaches for mapping AI technology and legal risks of components, including third-party data or software, are in place and documented.', 'THIRD_PARTY_OVERSIGHT'),
        nist('00000107', 'MEASURE 2.4', 'The functionality and behaviour of the AI system and its components are monitored when in production.', 'MONITORING_LIFECYCLE'),
        nist('00000108', 'MEASURE 2.11', 'Fairness and bias are evaluated and the results are documented.', 'MODEL_TESTING_EVALUATION'),
        nist('00000109', 'MANAGE 4.1', 'Post-deployment monitoring plans are implemented, covering input capture, appeal and override, decommissioning, incident response and related activities.', 'INCIDENT_REPORTING_RESPONSE'),
      ]) })]) }),
  Object.freeze({ documentId: SEED + '02', referenceKey: 'NIST-AI-600-1', title: 'Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile', publisher: 'National Institute of Standards and Technology (NIST)',
    citation: 'NIST AI 600-1', classification: 'GUIDANCE_OR_RECOMMENDED_PRACTICE', jurisdiction: 'United States — voluntary companion profile; no legal force',
    sourceAddress: 'https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence', documentStatus: 'CURRENT_REFERENCE', verificationState: 'PUBLIC_SOURCE_CHECKED',
    verificationNote: `Title, report number 600-1, DOI 10.6028/NIST.AI.600-1 and publication date July 26, 2024 read on the NIST publication page on ${SEED_VERIFIED_ON}; described there as a cross-sectoral profile of and companion resource for the AI RMF 1.0.`,
    contentLimitation: 'Individual profile actions were not checked in this build, so none is seeded; a placeholder marks where verified actions can be recorded.',
    editions: Object.freeze([Object.freeze({ editionId: SEED_E + '21', editionLabel: '2024 (NIST AI 600-1)', amendmentReference: null, publicationDate: '2024-07-26', consolidationDate: null,
      effectiveDateNote: 'Publication date only. A companion profile has no legal effective or application date.', verificationState: 'PUBLIC_SOURCE_CHECKED', verificationNote: `Publication date read on the NIST publication page on ${SEED_VERIFIED_ON}.`,
      requirements: Object.freeze([r('00000201', 'PLACEHOLDER-01', 'No action identifier recorded (not checked in this build)', 'Not populated — placeholder for generative AI profile actions relevant to LLM and RAG governance. Record verified action identifiers before relying on it.',
        'AI_RISK_MANAGEMENT', 'PLACEHOLDER_NOT_POPULATED', 'SOURCE_UNVERIFIED', 'NOT_POPULATED', 'Placeholder: no profile action was checked in this build.')]) })]) }),
  Object.freeze({ documentId: SEED + '03', referenceKey: 'ISO-IEC-42001', title: 'ISO/IEC 42001 — Artificial intelligence — Management system', publisher: 'ISO/IEC (International Organization for Standardization / International Electrotechnical Commission)',
    citation: 'ISO/IEC 42001:2023', classification: 'MANAGEMENT_SYSTEM_STANDARD', jurisdiction: 'International — voluntary standard; certification is performed by accredited bodies, never here',
    sourceAddress: 'https://www.iso.org/standard/42001', documentStatus: 'CURRENT_REFERENCE', verificationState: 'SOURCE_NOT_ACCESSIBLE', verificationNote: ISO_LIMIT + ' Citation as supplied by the governance team.',
    contentLimitation: 'Licensed standard: no normative clause text, clause identifiers or invented clause descriptions are recorded. Placeholders only.',
    editions: Object.freeze([Object.freeze({ editionId: SEED_E + '31', editionLabel: '2023 (per citation)', amendmentReference: null, publicationDate: null, consolidationDate: null,
      effectiveDateNote: 'Publication details not verified in this build. A voluntary standard has no legal effective date.', verificationState: 'SOURCE_NOT_ACCESSIBLE', verificationNote: ISO_LIMIT,
      requirements: Object.freeze([iso('00000301', '01', 'GOVERNANCE_ACCOUNTABILITY'), iso('00000302', '02', 'AI_RISK_MANAGEMENT')]) })]) }),
  Object.freeze({ documentId: SEED + '04', referenceKey: 'ISO-IEC-23894', title: 'ISO/IEC 23894 — Artificial intelligence — Guidance on risk management', publisher: 'ISO/IEC (International Organization for Standardization / International Electrotechnical Commission)',
    citation: 'ISO/IEC 23894:2023', classification: 'GUIDANCE_OR_RECOMMENDED_PRACTICE', jurisdiction: 'International — voluntary guidance standard',
    sourceAddress: 'https://www.iso.org/standard/77304.html', documentStatus: 'CURRENT_REFERENCE', verificationState: 'SOURCE_NOT_ACCESSIBLE', verificationNote: ISO_LIMIT + ' Citation as supplied by the governance team.',
    contentLimitation: 'Licensed standard: no normative clause text, clause identifiers or invented clause descriptions are recorded. Placeholders only.',
    editions: Object.freeze([Object.freeze({ editionId: SEED_E + '41', editionLabel: '2023 (per citation)', amendmentReference: null, publicationDate: null, consolidationDate: null,
      effectiveDateNote: 'Publication details not verified in this build. Guidance has no legal effective date.', verificationState: 'SOURCE_NOT_ACCESSIBLE', verificationNote: ISO_LIMIT,
      requirements: Object.freeze([iso('00000401', '01', 'AI_RISK_MANAGEMENT')]) })]) }),
  Object.freeze({ documentId: SEED + '05', referenceKey: 'EU-AI-ACT', title: 'Regulation (EU) 2024/1689 (Artificial Intelligence Act)', publisher: 'European Parliament and Council of the European Union',
    citation: 'Regulation (EU) 2024/1689', classification: 'BINDING_LEGISLATION', jurisdiction: 'European Union — applicability depends on operator role, system classification and scope, none of which is determined here',
    sourceAddress: 'https://eur-lex.europa.eu/eli/reg/2024/1689', documentStatus: 'CURRENT_REFERENCE', verificationState: 'SOURCE_NOT_ACCESSIBLE',
    verificationNote: `${EU_LIMIT} The governance team reports that amendments affecting certain high-risk application deadlines exist; they are NOT encoded because they could not be read from the authoritative consolidated text.`,
    contentLimitation: 'No consolidation date, entry-into-force date or application date is recorded. Obsolete 2024 timelines are deliberately not encoded. Article entries are unverified topic labels.',
    editions: Object.freeze([Object.freeze({ editionId: SEED_E + '51', editionLabel: 'Consolidation not verified', amendmentReference: 'Amendments reported by the governance team — not verified and not encoded', publicationDate: null, consolidationDate: null,
      effectiveDateNote: 'Application dates NOT recorded: the consolidated instrument (including amendments to application deadlines) could not be read in this build. Source version and legal application dates are separate facts; neither is asserted here.',
      verificationState: 'SOURCE_NOT_ACCESSIBLE', verificationNote: EU_LIMIT,
      requirements: Object.freeze([
        eu('00000501', '9', 'risk management system for high-risk AI systems', 'AI_RISK_MANAGEMENT'),
        eu('00000502', '10', 'data and data governance for high-risk AI systems', 'DATA_GOVERNANCE'),
        eu('00000503', '13', 'transparency and provision of information to deployers', 'TRANSPARENCY_DOCUMENTATION'),
        eu('00000504', '14', 'human oversight of high-risk AI systems', 'HUMAN_OVERSIGHT'),
        eu('00000505', '26', 'obligations of deployers of high-risk AI systems', 'GOVERNANCE_ACCOUNTABILITY'),
        eu('00000506', '72', 'post-market monitoring by providers of high-risk AI systems', 'MONITORING_LIFECYCLE'),
      ]) })]) }),
  Object.freeze({ documentId: SEED + '06', referenceKey: 'CA-DADM', title: 'Directive on Automated Decision-Making', publisher: 'Treasury Board of Canada Secretariat (Government of Canada)',
    citation: 'Government of Canada Directive on Automated Decision-Making', classification: 'GOVERNMENT_POLICY_INSTRUMENT',
    jurisdiction: 'Government of Canada — federal departments using automated decision systems for administrative decisions; not a general private-sector AI law',
    sourceAddress: 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/automated-decision-making/guide-scope-directive-automated-decision-making.html',
    documentStatus: 'CURRENT_REFERENCE', verificationState: 'PUBLIC_SOURCE_CHECKED',
    verificationNote: `Scope read on ${SEED_VERIFIED_ON} on the Guide on the Scope of the Directive on Automated Decision-Making: applies to departments using automated decision systems to fully or partially automate an administrative decision; systems developed or procured after April 1, 2020, or significantly modified.`,
    contentLimitation: 'Only the scope statement of the official guide was checked; individual directive sections are not seeded. The directive does not apply to private-sector organizations.',
    editions: Object.freeze([Object.freeze({ editionId: SEED_E + '61', editionLabel: 'Current version per Guide on Scope (checked 2026-12-07)', amendmentReference: null, publicationDate: null, consolidationDate: null,
      effectiveDateNote: 'No directive effective or amendment date is recorded (the guide does not state one). April 1, 2020 is a scope cut-off for systems, not an edition date.', verificationState: 'PUBLIC_SOURCE_CHECKED',
      verificationNote: `Guide page read on ${SEED_VERIFIED_ON}.`,
      requirements: Object.freeze([r('00000601', 'SCOPE (Guide)', 'Guide on the Scope of the Directive on Automated Decision-Making',
        'Scope statement: applies to federal departments using automated decision systems that fully or partially automate administrative decisions, developed or procured after April 1, 2020, or significantly modified.',
        'SCOPE_AND_APPLICABILITY', 'SCOPE_STATEMENT', 'CURRENT_REFERENCE', 'PARAPHRASED_SUMMARY_PUBLIC_SOURCE', `Scope paraphrased from the official guide read on ${SEED_VERIFIED_ON}.`)]) })]) }),
  Object.freeze({ documentId: SEED + '07', referenceKey: 'CA-BILL-C27-44-1-AIDA', title: 'Bill C-27 (44th Parliament, 1st session) — proposed Artificial Intelligence and Data Act (historical)', publisher: 'Parliament of Canada',
    citation: 'Bill C-27, 44th Parliament, 1st session (Digital Charter Implementation Act, 2022)', classification: 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED', jurisdiction: 'Canada — historical proposal; never enacted',
    sourceAddress: 'https://www.parl.ca/legisinfo/en/bill/44-1/c-27', documentStatus: 'HISTORICAL_PROPOSAL_NOT_ENACTED', verificationState: 'PUBLIC_SOURCE_CHECKED',
    verificationNote: `LEGISinfo read on ${SEED_VERIFIED_ON}: session November 22, 2021 to January 6, 2025; latest activity second reading and referral to committee (April 24, 2023); committee consideration not completed; no Royal Assent shown.`,
    contentLimitation: 'Historical proposal: not an active legal obligation. Do not confuse with bills numbered C-27 in later parliamentary sessions. No requirement is seeded.',
    editions: Object.freeze([Object.freeze({ editionId: SEED_E + '71', editionLabel: 'As introduced, 44th Parliament 1st session (historical)', amendmentReference: null, publicationDate: null, consolidationDate: null,
      effectiveDateNote: 'Never enacted: no effective or application date exists.', verificationState: 'PUBLIC_SOURCE_CHECKED', verificationNote: `Status read on LEGISinfo on ${SEED_VERIFIED_ON}.`, requirements: Object.freeze([]) })]) }),
]);

// ---- forged-field detection -----------------------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'actorVerification', 'actorIdentity', 'identityStatus', 'verifiedActor', 'authenticatedUser', 'reviewerVerified', 'verifiedReviewer', 'legalReviewer', 'reviewerIdentity'];
const VERIFICATION_KEYS = ['verified', 'verification', 'verificationStatus', 'verifiedBy', 'independentlyVerified', 'attested', 'attestation', 'signature', 'signedBy', 'sourceVerified', 'authentic', 'authenticated', 'verificationState'];
const COMPLIANCE_KEYS = ['compliant', 'compliance', 'complianceStatus', 'conformity', 'conforms', 'certified', 'certification', 'certificationStatus', 'legallyApproved', 'legalApproval', 'regulatoryApproval',
  'regulatoryStatus', 'regulatoryPass', 'auditGuaranteed', 'approved', 'approval', 'authorized', 'authorization', 'authorizationStatus', 'highRisk', 'isHighRisk', 'riskClassification', 'legalClassification',
  'legalDetermination', 'legallyApplicable', 'applicable', 'riskTier', 'decision', 'riskDecision', 'enforceable', 'legalForce', 'zeroRisk'];
const RESULT_KEYS = ['documentId', 'editionId', 'requirementId', 'assessmentId', 'crosswalkId', 'revision', 'currentRevision', 'createdAt', 'updatedAt', 'recordedAt', 'systemId', 'status', 'state', 'editionStatus',
  'traceabilityState', 'requirementStatus', 'coverage', 'score', 'complianceScore', 'percentage', 'numerator', 'denominator', 'digest', 'sha256', 'hash', 'provenanceType', 'liveState', 'derivedState'];
const FETCH_KEYS = ['url', 'uri', 'href', 'link', 'fetch', 'fetchUrl', 'crawl', 'scan', 'download', 'path', 'filePath', 'file', 'endpoint', 'connector', 'webhook', 'apiKey', 'credentials', 'secret', 'password', 'token',
  'command', 'script', 'code', 'exec', 'eval', 'expression', 'sql', 'query', 'shell', 'callback', 'discoverFrom', 'feed', 'legalFeed'];

/** @param {Record<string, unknown>} b @param {readonly string[]} allowed @returns {{ error: RcwError, errors: Record<string, string> } | null} */
function refuseUnknown(b, allowed) {
  const unknown = Object.keys(b).filter((k) => !allowed.includes(k));
  if (!unknown.length) return null;
  if (unknown.some((k) => COMPLIANCE_KEYS.includes(k))) return { error: E.COMPLIANCE_NOT_ACCEPTED, errors: { compliance: E.COMPLIANCE_NOT_ACCEPTED.message } };
  if (unknown.some((k) => VERIFICATION_KEYS.includes(k))) return { error: E.VERIFICATION_NOT_ACCEPTED, errors: { verification: E.VERIFICATION_NOT_ACCEPTED.message } };
  if (unknown.some((k) => ACTOR_KEYS.includes(k))) return { error: E.ACTOR_NOT_ACCEPTED, errors: { actor: E.ACTOR_NOT_ACCEPTED.message } };
  if (unknown.some((k) => FETCH_KEYS.includes(k))) return { error: E.FETCH_NOT_SUPPORTED, errors: { fetch: E.FETCH_NOT_SUPPORTED.message } };
  if (unknown.some((k) => RESULT_KEYS.includes(k))) return { error: E.RESULT_NOT_ACCEPTED, errors: { result: E.RESULT_NOT_ACCEPTED.message } };
  return { error: E.INVALID_INPUT, errors: { form: `Unsupported field(s): ${unknown.slice(0, 5).join(', ')}.` } };
}
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {Record<string, string>} errors @param {RcwError} [error] */
const invalid = (errors, error = E.INVALID_INPUT) => ({ ok: /** @type {const} */ (false), error, fieldErrors: errors });
/** @param {unknown} v @param {{ min: number, max: number }} lim @param {string} label @returns {{ value?: string, error?: string }} */
function text(v, lim, label) {
  if (typeof v !== 'string') return { error: `${label} is required.` };
  if (v.length > lim.max * 4) return { error: `${label} must be at most ${lim.max} characters.` };
  if (FORBIDDEN_CHARS.test(v)) return { error: `${label} contains unsupported control characters.` };
  const t = normalizeText(v, true);
  if (t.length < lim.min) return { error: `${label} must be at least ${lim.min} characters.` };
  if (t.length > lim.max) return { error: `${label} must be at most ${lim.max} characters.` };
  return { value: t };
}
/** @param {unknown} v @param {{ min: number, max: number }} lim @param {string} label @returns {{ value?: string | null, error?: string }} */
const optionalText = (v, lim, label) => (v === undefined || v === null || v === '' ? { value: null } : text(v, lim, label));
/** @param {unknown} v */
const submissionKey = (v) => (typeof v === 'string' && SUBMISSION_KEY_PATTERN.test(v) ? { value: v } : { error: 'Submission key must be a lowercase UUID.' });
/** @param {unknown} v @param {readonly string[]} values */
const oneOf = (v, values) => typeof v === 'string' && values.includes(v);
/** @param {unknown} v @param {number} min */
const intMin = (v, min) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= min;
/** Any scheme / path / web-address looking text is refused in descriptive fields. @param {string} s */
export const looksLikeLocation = (s) => /[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(\/|\\|[A-Za-z]:[\\/]|\.\.?[\\/])/.test(s) || /\\\\/.test(s) || /\bwww\.[a-z0-9-]+\.[a-z]{2,}/i.test(s) || /(^|[\s("'])[A-Za-z]:[\\/]/.test(s);
/** @param {Record<string, string | null | undefined>} fields @param {Record<string, string>} errors */
function screen(fields, errors) {
  /** @type {RcwError | null} */
  let error = null;
  for (const [k, v] of Object.entries(fields)) {
    if (!v) continue;
    if (looksLikeCredential(v)) { errors[k] = 'The text appears to contain a credential.'; error = E.CREDENTIAL_REFUSED; }
    else if (looksLikeLocation(v)) { errors[k] = 'Descriptive text only — URLs, web addresses and file paths are not accepted here (nothing is fetched).'; error = error ?? E.FETCH_NOT_SUPPORTED; }
  }
  return error;
}
/**
 * A source address is citation text only: absolute https URL to a public DNS host — never fetched. Credentials in the URL,
 * IP-literal / localhost / internal hosts, ports and non-https schemes are refused (they could only matter to a fetcher).
 * @param {unknown} v @returns {{ value?: string, error?: string, fetch?: boolean }}
 */
export function validateSourceAddress(v) {
  const t = text(v, TEXT_LIMITS.sourceAddress, 'Source citation address');
  if (t.error) return t;
  const s = /** @type {string} */ (t.value);
  let u;
  try { u = new URL(s); } catch { return { error: 'The source citation address must be an absolute https address.', fetch: true }; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return { error: 'Only https citation addresses without credentials or ports are recorded (they are never fetched).', fetch: true };
  const host = u.hostname.toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^\d+(\.\d+)+$/.test(host) || host.startsWith('[') || /(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(host)) return { error: 'The citation address must name a public host (IP literals, localhost and internal hosts are refused).', fetch: true };
  if (looksLikeCredential(s)) return { error: 'The text appears to contain a credential.' };
  return { value: u.toString() };
}
/** @param {unknown} v */
export function isCalendarDate(v) {
  if (typeof v !== 'string') return false;
  const m = DATE_PATTERN.exec(v);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
/** @param {unknown} v @param {string} label @returns {{ value?: string | null, error?: string }} */
const optionalDate = (v, label) => (v === undefined || v === null || v === '' ? { value: null } : isCalendarDate(v) ? { value: /** @type {string} */ (v) } : { error: `${label} must be a calendar date YYYY-MM-DD.` });
/** Conservative duplicate key for citations: NFKC, lower case, whitespace collapsed. @param {string} s */
export const normalizeKey = (s) => s.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();
/** Long verbatim-looking standard text ("shall" clauses with numbering) is refused for licensed standards. @param {string} s */
const looksLikeVerbatimClause = (s) => s.length > 280 || (/\bshall\b/i.test(s) && /\b\d+\.\d+(\.\d+)?\b/.test(s));

/**
 * Classification / status consistency: a proposal classification is never CURRENT; binding legislation or a voluntary
 * framework is never a HISTORICAL_PROPOSAL.
 * @param {string} classification @param {string} status
 */
export function classificationConsistent(classification, status) {
  if (classification === 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED') return status !== 'CURRENT_REFERENCE';
  return status !== 'HISTORICAL_PROPOSAL_NOT_ENACTED';
}

// ---- documents --------------------------------------------------------------------------------------------------
const DOCUMENT_FIELDS = Object.freeze(['title', 'publisher', 'citation', 'classification', 'jurisdiction', 'sourceAddress', 'documentStatus', 'contentLimitation', 'provenanceNote', 'firstEdition', 'submissionKey']);
const EDITION_FIELDS = Object.freeze(['editionLabel', 'amendmentReference', 'publicationDate', 'consolidationDate', 'effectiveDateNote', 'supersedesEditionId', 'changeProvenance', 'submissionKey']);
/** @param {Record<string, unknown>} b @param {boolean} needsKey */
function editionDefinition(b, needsKey) {
  /** @type {Record<string, string>} */
  const errors = {};
  const label = text(b.editionLabel, TEXT_LIMITS.editionLabel, 'Edition / version label'); if (label.error) errors.editionLabel = label.error;
  const amend = optionalText(b.amendmentReference, TEXT_LIMITS.amendment, 'Amendment reference'); if (amend.error) errors.amendmentReference = amend.error;
  const pub = optionalDate(b.publicationDate, 'Publication date'); if (pub.error) errors.publicationDate = pub.error;
  const cons = optionalDate(b.consolidationDate, 'Consolidation date'); if (cons.error) errors.consolidationDate = cons.error;
  const eff = text(b.effectiveDateNote, TEXT_LIMITS.note, 'Effective / application date note'); if (eff.error) errors.effectiveDateNote = eff.error;
  const sup = b.supersedesEditionId === undefined || b.supersedesEditionId === null || b.supersedesEditionId === '' ? { value: null }
    : typeof b.supersedesEditionId === 'string' && ID_PATTERNS.edition.test(b.supersedesEditionId) ? { value: b.supersedesEditionId } : { error: 'The superseded edition must be an edition identifier (RCE-…).' };
  if (sup.error) errors.supersedesEditionId = sup.error;
  const prov = text(b.changeProvenance, TEXT_LIMITS.note, 'Change provenance (where the new edition was read)'); if (prov.error) errors.changeProvenance = prov.error;
  const s = needsKey ? submissionKey(b.submissionKey) : { value: '' }; if (s.error) errors.submissionKey = s.error;
  const scr = screen({ editionLabel: label.value, amendmentReference: amend.value, effectiveDateNote: eff.value, changeProvenance: prov.value }, errors);
  return { errors, error: scr, value: { editionLabel: /** @type {string} */ (label.value), amendmentReference: amend.value ?? null, publicationDate: pub.value ?? null, consolidationDate: cons.value ?? null,
    effectiveDateNote: /** @type {string} */ (eff.value), supersedesEditionId: /** @type {string | null} */ (sup.value), changeProvenance: /** @type {string} */ (prov.value) }, submissionKey: /** @type {string} */ (s.value) };
}
/** POST …/regulatory-catalog/documents @param {unknown} body */
export function validateRegisterDocumentRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, DOCUMENT_FIELDS); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {RcwError} */ (E.INVALID_INPUT);
  const title = text(b.title, TEXT_LIMITS.title, 'Document title'); if (title.error) errors.title = title.error;
  const pub = text(b.publisher, TEXT_LIMITS.publisher, 'Publisher / authority'); if (pub.error) errors.publisher = pub.error;
  const cit = text(b.citation, TEXT_LIMITS.citation, 'Citation identifier'); if (cit.error) errors.citation = cit.error;
  if (!oneOf(b.classification, DOCUMENT_CLASSIFICATIONS)) errors.classification = `Classification must be one of ${DOCUMENT_CLASSIFICATIONS.join(', ')}.`;
  const jur = text(b.jurisdiction, TEXT_LIMITS.jurisdiction, 'Jurisdiction or scope descriptor'); if (jur.error) errors.jurisdiction = jur.error;
  const status = b.documentStatus === undefined ? 'CURRENT_REFERENCE' : b.documentStatus;
  if (!oneOf(status, DOCUMENT_STATUSES)) errors.documentStatus = `Document status must be one of ${DOCUMENT_STATUSES.join(', ')}.`;
  const lim = text(b.contentLimitation, TEXT_LIMITS.note, 'Content / license limitation'); if (lim.error) errors.contentLimitation = lim.error;
  const prov = text(b.provenanceNote, TEXT_LIMITS.note, 'Provenance note (where and how the source was read)'); if (prov.error) errors.provenanceNote = prov.error;
  const src = validateSourceAddress(b.sourceAddress); if (src.error) { errors.sourceAddress = src.error; if (src.fetch) error = E.FETCH_NOT_SUPPORTED; }
  if (!isObj(b.firstEdition)) errors.firstEdition = 'The first edition is required (an edition / version label and an effective-date note).';
  const ed = isObj(b.firstEdition) ? editionDefinition(/** @type {Record<string, unknown>} */ (b.firstEdition), false) : null;
  if (ed) { for (const [k, v] of Object.entries(ed.errors)) errors[`firstEdition.${k}`] = v; if (ed.value.supersedesEditionId) errors['firstEdition.supersedesEditionId'] = 'A first edition cannot supersede another edition.'; if (ed.error) error = ed.error; }
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ title: title.value, publisher: pub.value, citation: cit.value, jurisdiction: jur.value, contentLimitation: lim.value, provenanceNote: prov.value }, errors); if (scr) error = scr;
  if (Object.keys(errors).length) return invalid(errors, error);
  if (!classificationConsistent(/** @type {string} */ (b.classification), /** @type {string} */ (status))) return invalid({ documentStatus: E.CLASSIFICATION_CONFLICT.message }, E.CLASSIFICATION_CONFLICT);
  return { ok: /** @type {const} */ (true), value: { definition: { title: /** @type {string} */ (title.value), publisher: /** @type {string} */ (pub.value), citation: /** @type {string} */ (cit.value),
    classification: /** @type {string} */ (b.classification), jurisdiction: /** @type {string} */ (jur.value), sourceAddress: /** @type {string} */ (src.value), documentStatus: /** @type {string} */ (status),
    contentLimitation: /** @type {string} */ (lim.value), provenanceNote: /** @type {string} */ (prov.value) }, firstEdition: /** @type {NonNullable<typeof ed>} */ (ed).value, submissionKey: /** @type {string} */ (s.value) } };
}
/** POST …/documents/{id}/editions @param {unknown} body */
export function validateRegisterEditionRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, EDITION_FIELDS); if (refused) return invalid(refused.errors, refused.error);
  const ed = editionDefinition(b, true);
  if (Object.keys(ed.errors).length) return invalid(ed.errors, ed.error ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { edition: ed.value, submissionKey: ed.submissionKey } };
}

// ---- requirements -----------------------------------------------------------------------------------------------
const REQUIREMENT_FIELDS = Object.freeze(['requirementKey', 'sectionReference', 'summary', 'category', 'nature', 'referenceState', 'textProvenance', 'verificationNote']);
/**
 * @param {Record<string, unknown>} b @param {{ licensed: boolean }} ctx
 * @returns {{ ok: true, value: { sectionReference: string, summary: string, category: string, nature: string, referenceState: string, textProvenance: string, verificationNote: string } } | { ok: false, error: RcwError, fieldErrors: Record<string, string> }}
 */
export function validateRequirementAttributes(b, ctx) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {RcwError} */ (E.INVALID_INPUT);
  const ref = text(b.sectionReference, TEXT_LIMITS.citation, 'Cited section / article reference'); if (ref.error) errors.sectionReference = ref.error;
  const sum = text(b.summary, TEXT_LIMITS.summary, 'Internal summary'); if (sum.error) errors.summary = sum.error;
  if (!oneOf(b.category, REQUIREMENT_CATEGORIES)) errors.category = `Category must be one of ${REQUIREMENT_CATEGORIES.join(', ')}.`;
  if (!oneOf(b.nature, REQUIREMENT_NATURES)) errors.nature = `Requirement nature must be one of ${REQUIREMENT_NATURES.join(', ')}.`;
  const state = b.referenceState === undefined ? 'SOURCE_UNVERIFIED' : b.referenceState;
  if (state === 'SUPERSEDED_REFERENCE') errors.referenceState = 'SUPERSEDED_REFERENCE is derived from edition supersession and cannot be recorded.';
  else if (!oneOf(state, STORED_REQUIREMENT_STATES)) errors.referenceState = `Reference state must be one of ${STORED_REQUIREMENT_STATES.join(', ')}.`;
  const prov = b.textProvenance === undefined ? 'USER_SUMMARY_UNVERIFIED' : b.textProvenance;
  if (!oneOf(prov, TEXT_PROVENANCE)) errors.textProvenance = `Text provenance must be one of ${TEXT_PROVENANCE.join(', ')}.`;
  if (prov === 'PARAPHRASED_SUMMARY_PUBLIC_SOURCE' && state === 'SOURCE_UNVERIFIED') errors.textProvenance = 'A paraphrase of a checked public source cannot be SOURCE_UNVERIFIED.';
  const note = text(b.verificationNote, TEXT_LIMITS.note, 'Source / verification note'); if (note.error) errors.verificationNote = note.error;
  const scr = screen({ sectionReference: ref.value, summary: sum.value, verificationNote: note.value }, errors); if (scr) error = scr;
  if (ctx.licensed && sum.value && looksLikeVerbatimClause(sum.value)) { errors.summary = E.PROTECTED_TEXT_REFUSED.message; error = E.PROTECTED_TEXT_REFUSED; }
  if (ctx.licensed && prov === 'PARAPHRASED_SUMMARY_PUBLIC_SOURCE') errors.textProvenance = 'A licensed standard is not a public source: use LICENSED_TEXT_NOT_REPRODUCED, USER_SUMMARY_UNVERIFIED or NOT_POPULATED.';
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { sectionReference: /** @type {string} */ (ref.value), summary: /** @type {string} */ (sum.value), category: /** @type {string} */ (b.category), nature: /** @type {string} */ (b.nature),
    referenceState: /** @type {string} */ (state), textProvenance: /** @type {string} */ (prov), verificationNote: /** @type {string} */ (note.value) } };
}
/** POST …/editions/{id}/requirements @param {unknown} body @param {{ licensed: boolean }} ctx */
export function validateRegisterRequirementRequest(body, ctx) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...REQUIREMENT_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const key = typeof b.requirementKey === 'string' && KEY_PATTERN.test(b.requirementKey.trim()) && !looksLikeLocation(b.requirementKey) ? { value: b.requirementKey.trim().replace(/\s+/g, ' ') }
    : { error: 'Requirement identifier: 1–64 characters of letters, digits, spaces and . _ ( ) / : - (as cited).' };
  if (key.error) errors.requirementKey = key.error;
  const a = validateRequirementAttributes(b, ctx);
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (!a.ok || Object.keys(errors).length) return invalid({ ...(a.ok ? {} : a.fieldErrors), ...errors }, a.ok ? E.INVALID_INPUT : a.error);
  return { ok: /** @type {const} */ (true), value: { requirementKey: /** @type {string} */ (key.value), attributes: a.value, submissionKey: /** @type {string} */ (s.value) } };
}
/** PATCH …/requirements/{id} — a new immutable revision. @param {unknown} body */
export function validateReviseRequirementRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'expectedRevision', 'changeReason', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!isObj(b.changes)) errors.changes = 'Changes must be an object of requirement attributes.';
  else { const inner = refuseUnknown(/** @type {Record<string, unknown>} */ (b.changes), REQUIREMENT_FIELDS.filter((k) => k !== 'requirementKey')); if (inner) return invalid(inner.errors, inner.error); }
  if (!intMin(b.expectedRevision, 1)) errors.expectedRevision = 'The expected current revision is required.';
  const reason = text(b.changeReason, TEXT_LIMITS.reason, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { changes: /** @type {Record<string, unknown>} */ (b.changes), expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value), submissionKey: /** @type {string} */ (s.value) } };
}

// ---- applicability ----------------------------------------------------------------------------------------------
const APPLICABILITY_FIELDS = Object.freeze(['disposition', 'jurisdictionContext', 'operatorRole', 'systemContext', 'rationale', 'reviewDate', 'declaredReviewer', 'verificationLimitations', 'supportingReferences']);
/**
 * @typedef {{ disposition: string, jurisdictionContext: string | null, operatorRole: string, systemContext: string | null, rationale: string | null, reviewDate: string | null, declaredReviewer: string | null,
 *   verificationLimitations: string | null, supportingReferences: string | null }} ApplicabilityDefinition
 * @param {Record<string, unknown>} b @returns {{ ok: true, value: ApplicabilityDefinition } | { ok: false, error: RcwError, fieldErrors: Record<string, string> }}
 */
export function validateApplicabilityDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {RcwError} */ (E.INVALID_INPUT);
  const disp = b.disposition === undefined ? 'NOT_ASSESSED' : b.disposition;
  if (!oneOf(disp, DISPOSITIONS)) errors.disposition = `Disposition must be one of ${DISPOSITIONS.join(', ')}.`;
  const jur = optionalText(b.jurisdictionContext, TEXT_LIMITS.context, 'Declared jurisdictional context'); if (jur.error) errors.jurisdictionContext = jur.error;
  const role = b.operatorRole === undefined ? 'NOT_DECLARED' : b.operatorRole;
  if (!oneOf(role, OPERATOR_ROLES)) errors.operatorRole = `Operator role must be one of ${OPERATOR_ROLES.join(', ')}.`;
  const sys = optionalText(b.systemContext, TEXT_LIMITS.context, 'Declared organizational / system context'); if (sys.error) errors.systemContext = sys.error;
  const affirm = RATIONALE_DISPOSITIONS.includes(/** @type {string} */ (disp));
  const rat = affirm ? text(b.rationale, TEXT_LIMITS.affirmativeRationale, 'Assessment rationale') : optionalText(b.rationale, TEXT_LIMITS.rationale, 'Assessment rationale');
  if (rat.error) errors.rationale = affirm && b.rationale === undefined ? 'A meaningful rationale (at least 25 characters) is required for an applicable or not-applicable determination.' : rat.error;
  if (affirm && !jur.value && !errors.jurisdictionContext) errors.jurisdictionContext = 'A declared jurisdictional context is required for an applicable or not-applicable determination (it is never inferred).';
  const date = optionalDate(b.reviewDate, 'Review date'); if (date.error) errors.reviewDate = date.error;
  const rev = optionalText(b.declaredReviewer, TEXT_LIMITS.reviewer, 'Declared reviewer'); if (rev.error) errors.declaredReviewer = rev.error;
  if (affirm && !rev.value && !errors.declaredReviewer) errors.declaredReviewer = 'A declared reviewer (recorded as unverified text) is required for an applicable or not-applicable determination.';
  const lim = optionalText(b.verificationLimitations, TEXT_LIMITS.rationale, 'Verification limitations'); if (lim.error) errors.verificationLimitations = lim.error;
  const sup = optionalText(b.supportingReferences, TEXT_LIMITS.rationale, 'Supporting references'); if (sup.error) errors.supportingReferences = sup.error;
  const scr = screen({ jurisdictionContext: jur.value, systemContext: sys.value, rationale: rat.value, declaredReviewer: rev.value, verificationLimitations: lim.value, supportingReferences: sup.value }, errors); if (scr) error = scr;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { disposition: /** @type {string} */ (disp), jurisdictionContext: jur.value ?? null, operatorRole: /** @type {string} */ (role), systemContext: sys.value ?? null, rationale: rat.value ?? null,
    reviewDate: date.value ?? null, declaredReviewer: rev.value ?? null, verificationLimitations: lim.value ?? null, supportingReferences: sup.value ?? null } };
}
/** POST …/applicability @param {unknown} body */
export function validateRecordApplicabilityRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...APPLICABILITY_FIELDS, 'requirementId', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const d = validateApplicabilityDefinition(b);
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof b.requirementId !== 'string' || !ID_PATTERNS.requirement.test(b.requirementId)) errors.requirementId = 'A requirement identifier (RCR-…) is required.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (!d.ok || Object.keys(errors).length) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...errors }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { requirementId: /** @type {string} */ (b.requirementId), definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- crosswalks -------------------------------------------------------------------------------------------------
const CROSSWALK_FIELDS = Object.freeze(['relationship', 'rationale', 'mappingScope', 'reviewDisposition', 'declaredReviewer', 'evidenceLinks', 'recordLinks']);
/**
 * @typedef {{ relationship: string, rationale: string, mappingScope: string | null, reviewDisposition: string, declaredReviewer: string | null,
 *   evidenceLinks: Array<{ evidenceId: string, linkReason: string }>, recordLinks: Array<{ recordType: string, recordId: string, linkReason: string }> }} CrosswalkDefinition
 * @param {Record<string, unknown>} b @returns {{ ok: true, value: CrosswalkDefinition } | { ok: false, error: RcwError, fieldErrors: Record<string, string> }}
 */
export function validateCrosswalkDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {RcwError} */ (E.INVALID_INPUT);
  if (!oneOf(b.relationship, RELATIONSHIPS)) errors.relationship = `Mapping relationship must be one of ${RELATIONSHIPS.join(', ')}.`;
  const rat = text(b.rationale, TEXT_LIMITS.affirmativeRationale, 'Mapping rationale'); if (rat.error) errors.rationale = rat.error;
  const scope = optionalText(b.mappingScope, TEXT_LIMITS.context, 'Mapping scope'); if (scope.error) errors.mappingScope = scope.error;
  const disp = b.reviewDisposition === undefined ? 'NOT_REVIEWED' : b.reviewDisposition;
  if (!oneOf(disp, REVIEW_DISPOSITIONS)) errors.reviewDisposition = `Review disposition must be one of ${REVIEW_DISPOSITIONS.join(', ')}.`;
  const rev = optionalText(b.declaredReviewer, TEXT_LIMITS.reviewer, 'Declared reviewer'); if (rev.error) errors.declaredReviewer = rev.error;
  if (disp !== 'NOT_REVIEWED' && !rev.value && !errors.declaredReviewer) errors.declaredReviewer = 'A declared reviewer (recorded as unverified text) is required for a recorded review.';
  /** @type {Array<{ evidenceId: string, linkReason: string }>} */
  const evidenceLinks = [];
  if (b.evidenceLinks !== undefined && b.evidenceLinks !== null) {
    if (!Array.isArray(b.evidenceLinks) || b.evidenceLinks.length > RCW_LIMITS.evidenceLinksMax) errors.evidenceLinks = `Evidence links must be a list of at most ${RCW_LIMITS.evidenceLinksMax}.`;
    else for (const l of b.evidenceLinks) {
      if (!isObj(l) || Object.keys(l).some((k) => !['evidenceId', 'linkReason'].includes(k))) { errors.evidenceLinks = 'Each evidence link has only evidenceId and linkReason.'; break; }
      if (typeof l.evidenceId !== 'string' || !EVIDENCE_ID_PATTERN.test(l.evidenceId)) { errors.evidenceLinks = 'Each evidence link needs an evidence identifier (EVD-…).'; break; }
      const lr = text(l.linkReason, TEXT_LIMITS.linkReason, 'Link reason'); if (lr.error) { errors.evidenceLinks = lr.error; break; }
      if (screen({ evidenceLinks: lr.value }, errors)) { error = E.FETCH_NOT_SUPPORTED; break; }
      evidenceLinks.push({ evidenceId: l.evidenceId, linkReason: /** @type {string} */ (lr.value) });
    }
    if (!errors.evidenceLinks && new Set(evidenceLinks.map((x) => x.evidenceId)).size !== evidenceLinks.length) errors.evidenceLinks = 'Evidence links must be distinct.';
  }
  /** @type {Array<{ recordType: string, recordId: string, linkReason: string }>} */
  const recordLinks = [];
  if (b.recordLinks !== undefined && b.recordLinks !== null) {
    if (!Array.isArray(b.recordLinks) || b.recordLinks.length > RCW_LIMITS.recordLinksMax) errors.recordLinks = `Governance record links must be a list of at most ${RCW_LIMITS.recordLinksMax}.`;
    else for (const l of b.recordLinks) {
      if (!isObj(l) || Object.keys(l).some((k) => !['recordType', 'recordId', 'linkReason'].includes(k))) { errors.recordLinks = 'Each record link has only recordType, recordId and linkReason.'; break; }
      if (!oneOf(l.recordType, RECORD_TYPE_IDS)) { errors.recordLinks = `Record type must be one of ${RECORD_TYPE_IDS.join(', ')}.`; break; }
      const t = RECORD_TYPES[/** @type {keyof typeof RECORD_TYPES} */ (l.recordType)];
      if (typeof l.recordId !== 'string' || !t.pattern.test(l.recordId)) { errors.recordLinks = `The identifier is not a valid ${t.label} identifier.`; break; }
      const lr = text(l.linkReason, TEXT_LIMITS.linkReason, 'Link reason'); if (lr.error) { errors.recordLinks = lr.error; break; }
      recordLinks.push({ recordType: /** @type {string} */ (l.recordType), recordId: l.recordId, linkReason: /** @type {string} */ (lr.value) });
    }
    if (!errors.recordLinks && new Set(recordLinks.map((x) => `${x.recordType}:${x.recordId}`)).size !== recordLinks.length) errors.recordLinks = 'Record links must be distinct.';
  }
  const scr = screen({ rationale: rat.value, mappingScope: scope.value, declaredReviewer: rev.value, recordLinks: recordLinks.map((x) => x.linkReason).join(' ') }, errors); if (scr) error = scr;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { relationship: /** @type {string} */ (b.relationship), rationale: /** @type {string} */ (rat.value), mappingScope: scope.value ?? null, reviewDisposition: /** @type {string} */ (disp),
    declaredReviewer: rev.value ?? null, evidenceLinks: [...evidenceLinks].sort((a, c) => (a.evidenceId < c.evidenceId ? -1 : 1)), recordLinks: [...recordLinks].sort((a, c) => (`${a.recordType}:${a.recordId}` < `${c.recordType}:${c.recordId}` ? -1 : 1)) } };
}
/** POST …/crosswalks @param {unknown} body */
export function validateRecordCrosswalkRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...CROSSWALK_FIELDS, 'requirementId', 'controlId', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const d = validateCrosswalkDefinition(b);
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof b.requirementId !== 'string' || !ID_PATTERNS.requirement.test(b.requirementId)) errors.requirementId = 'A requirement identifier (RCR-…) is required.';
  if (typeof b.controlId !== 'string' || !/^GC-[A-Z]{3}-[0-9]{2}$/.test(b.controlId)) errors.controlId = 'An existing governance control identifier (GC-…) is required.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (!d.ok || Object.keys(errors).length) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...errors }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { requirementId: /** @type {string} */ (b.requirementId), controlId: /** @type {string} */ (b.controlId), definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}
/**
 * PATCH …/applicability/{id} and …/crosswalks/{id}: a new immutable revision of the whole definition, or `retire: true`.
 * @param {unknown} body @param {readonly string[]} fields
 */
export function validateRevisionRequest(body, fields) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'retire', 'expectedRevision', 'changeReason', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const retire = b.retire === true;
  if (b.retire !== undefined && typeof b.retire !== 'boolean') errors.retire = 'retire must be true or omitted.';
  if (retire && b.changes !== undefined) errors.changes = 'Retiring records no other change.';
  if (!retire) {
    if (!isObj(b.changes)) errors.changes = 'Changes must be an object.';
    else { const inner = refuseUnknown(/** @type {Record<string, unknown>} */ (b.changes), fields); if (inner) return invalid(inner.errors, inner.error); }
  }
  if (!intMin(b.expectedRevision, 1)) errors.expectedRevision = 'The expected current revision is required.';
  const reason = text(b.changeReason, TEXT_LIMITS.reason, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const scr = screen({ changeReason: reason.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, scr ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { retire, changes: retire ? {} : /** @type {Record<string, unknown>} */ (b.changes), expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value), submissionKey: /** @type {string} */ (s.value) } };
}
export const APPLICABILITY_REVISABLE = APPLICABILITY_FIELDS;
export const CROSSWALK_REVISABLE = CROSSWALK_FIELDS;

// ---- queries ------------------------------------------------------------------------------------------------------
/** Coverage / overview: optional editionId, document filter, category, status. @param {URLSearchParams} p */
export function validateCoverageQuery(p) {
  const allowed = ['editionId', 'category', 'status'];
  const keys = [...p.keys()];
  if (keys.some((k) => !allowed.includes(k)) || new Set(keys).size !== keys.length) return invalid({ query: 'Unsupported or repeated query parameter.' });
  const editionId = p.get('editionId'), category = p.get('category'), status = p.get('status');
  if (editionId !== null && !ID_PATTERNS.edition.test(editionId)) return invalid({ editionId: 'Not an edition identifier.' });
  if (category !== null && !REQUIREMENT_CATEGORIES.includes(category)) return invalid({ category: 'Unknown requirement category.' });
  if (status !== null && !REQUIREMENT_STATUSES.includes(status)) return invalid({ status: 'Unknown traceability status.' });
  return { ok: /** @type {const} */ (true), value: { editionId, category, status } };
}
/** Comparison: from and to edition ids (both required, distinct, same document — checked by the store). @param {URLSearchParams} p */
export function validateCompareQuery(p) {
  const keys = [...p.keys()];
  if (keys.some((k) => !['from', 'to'].includes(k)) || new Set(keys).size !== keys.length) return invalid({ query: 'Only from and to are supported.' });
  const from = p.get('from'), to = p.get('to');
  if (!from || !to || !ID_PATTERNS.edition.test(from) || !ID_PATTERNS.edition.test(to) || from === to) return invalid({ query: 'Two distinct, explicitly recorded edition identifiers (from, to) are required.' });
  return { ok: /** @type {const} */ (true), value: { from, to } };
}
/** @param {URLSearchParams} p */
export function validateExportQuery(p) {
  const keys = [...p.keys()];
  if (keys.some((k) => !['format', 'editionId'].includes(k)) || new Set(keys).size !== keys.length) return invalid({ query: 'Only format and editionId are supported.' });
  const format = p.get('format') ?? 'json';
  if (!['json', 'csv'].includes(format)) return invalid({ format: 'Format must be json or csv.' });
  const editionId = p.get('editionId');
  if (editionId !== null && !ID_PATTERNS.edition.test(editionId)) return invalid({ editionId: 'Not an edition identifier.' });
  return { ok: /** @type {const} */ (true), value: { format: /** @type {'json' | 'csv'} */ (format), editionId } };
}

// ---- ids ----------------------------------------------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
export const generateId = Object.freeze({
  document: (/** @type {() => string} */ g) => makeId('RCD', g), edition: (/** @type {() => string} */ g) => makeId('RCE', g), requirement: (/** @type {() => string} */ g) => makeId('RCR', g),
  applicability: (/** @type {() => string} */ g) => makeId('RCA', g), crosswalk: (/** @type {() => string} */ g) => makeId('RCX', g),
});

export const RCW_SETTINGS = Object.freeze({
  classifications: DOCUMENT_CLASSIFICATIONS, documentStatuses: DOCUMENT_STATUSES, legalForce: LEGAL_FORCE, verificationStates: VERIFICATION_STATES, requirementCategories: REQUIREMENT_CATEGORIES,
  requirementNatures: REQUIREMENT_NATURES, requirementStates: REQUIREMENT_STATES, storedRequirementStates: STORED_REQUIREMENT_STATES, textProvenance: TEXT_PROVENANCE, dispositions: DISPOSITIONS,
  rationaleDispositions: RATIONALE_DISPOSITIONS, operatorRoles: OPERATOR_ROLES, relationships: RELATIONSHIPS, supportRelationships: SUPPORT_RELATIONSHIPS, reviewDispositions: REVIEW_DISPOSITIONS,
  recordTypes: Object.fromEntries(Object.entries(RECORD_TYPES).map(([k, v]) => [k, v.label])), crosswalkStates: CROSSWALK_STATES, requirementStatuses: REQUIREMENT_STATUSES,
  limits: RCW_LIMITS, textLimits: TEXT_LIMITS, maxRequestBytes: RCW_MAX_REQUEST_BYTES, seedCatalogVersion: SEED_CATALOG_VERSION, controlCatalogVersion: CONTROL_CATALOG_VERSION,
});
