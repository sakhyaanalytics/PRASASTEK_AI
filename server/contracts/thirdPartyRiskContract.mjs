/**
 * QUICKWIN-22 — enterprise third-party AI risk management & supplier dependency assurance contract.
 *
 * Every supplier fact in this capability is a DECLARATION recorded by an unverified local user:
 *   - a supplier, offering, subprocessor or dependency record proves only that someone recorded it here — never that the
 *     supplier exists as a legal entity, operates the service, hosts it anywhere in particular, holds a certification or
 *     processes data as stated (`verificationStatus` is always NOT_VERIFIED, server-set);
 *   - questionnaire answers are SUPPLIER-REPORTED (YES_REPORTED …) and never "verified"; contractual controls are
 *     DOCUMENTED_DECLARATION at best — never "enforceable", "compliant" or legally interpreted;
 *   - exposure indicators are deterministic, per-dimension, documented calculations over recorded inputs — never a
 *     composite score, an approval or an independently validated supplier risk;
 *   - a review disposition is a local note — never supplier approval, system authorization or a QW12 decision change;
 *   - nothing is fetched, crawled, scanned or inferred from supplier names (no URLs, no connectors, no market knowledge).
 * Nothing here changes a risk decision, control mapping, evidence record, review, monitoring result, lineage record or
 * authorization (which stays UNKNOWN).
 */
import { FORBIDDEN_CHARS, normalizeText } from './systemRegistrationContract.mjs';
import { looksLikeCredential } from './agentRuntimeContract.mjs';
import { looksLikeLocation } from './aiLineageContract.mjs';

export const TPR_METHOD_VERSION = 'third-party-ai-risk-v1';
export const EXPOSURE_CALCULATION_VERSION = 'tpr-exposure-indicators-v1';
export const CONCENTRATION_VERSION = 'tpr-concentration-v1';
export const IMPACT_VERSION = 'tpr-supplier-impact-v1';
export const EXPORT_SCHEMA_VERSION = 'prasastek.third-party-ai-risk-export/1';
export const QUESTIONNAIRE_VERSION = 'tpr-dd-2026.12-v1';
export const CONTROL_CATALOG_VERSION = 'tpr-contract-controls-2026.12-v1';

// ---- enumerations -------------------------------------------------------------------------------------------
export const SUPPLIER_CLASSIFICATIONS = Object.freeze(['FOUNDATION_MODEL_PROVIDER', 'MODEL_INFERENCE_API_PROVIDER', 'AI_CLOUD_HOSTING_PROVIDER', 'EMBEDDING_SERVICE', 'VECTOR_DATABASE_RETRIEVAL_PROVIDER',
  'EXTERNAL_TRAINING_DATA_PROVIDER', 'AI_DEVELOPMENT_MLOPS_PLATFORM', 'AGENT_TOOL_PROVIDER', 'DATA_ANNOTATION_PROVIDER', 'OPEN_SOURCE_MAINTAINER', 'OTHER_AI_SERVICE']);
/** Relationship lifecycle; RETIRED is terminal (records kept read-only). */
export const SUPPLIER_STATUSES = Object.freeze(['PROSPECTIVE', 'ACTIVE', 'UNDER_REVIEW', 'EXITING', 'RETIRED']);
export const CRITICALITY_LEVELS = Object.freeze(['NOT_ASSESSED', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL']);
export const SUBPROCESSOR_DISCLOSURES = Object.freeze(['NOT_EVALUATED', 'UNKNOWN', 'DECLARED_NONE', 'DECLARED_LIST_PROVIDED']);
export const DECLARABLE_PROVENANCE = Object.freeze(['USER_DECLARED', 'IMPORTED_UNVERIFIED']);
export const OFFERING_TYPES = Object.freeze(['HOSTED_LLM_API', 'EMBEDDING_API', 'MODEL_HOSTING', 'MANAGED_VECTOR_SEARCH', 'TRAINING_DATA', 'EXTERNAL_KNOWLEDGE_DATA', 'MLOPS_PLATFORM',
  'AGENT_TOOL_API', 'DATA_ANNOTATION', 'OPEN_SOURCE_COMPONENT', 'OTHER_AI_SERVICE']);
export const DEPLOYMENT_MODELS = Object.freeze(['SAAS_API', 'MANAGED_CLOUD_SERVICE', 'CUSTOMER_HOSTED', 'DATA_DELIVERY', 'LIBRARY_OR_PACKAGE', 'OTHER_DECLARED', 'NOT_DECLARED']);
export const DATA_PROCESSING_ROLES = Object.freeze(['PROCESSOR_DECLARED', 'SUBPROCESSOR_DECLARED', 'INDEPENDENT_CONTROLLER_DECLARED', 'NO_PERSONAL_DATA_DECLARED', 'NOT_DETERMINED']);
export const OFFERING_STATUSES = Object.freeze(['ACTIVE', 'DEPRECATED_DECLARED', 'RETIRED']);
export const DEPENDENCY_ROLES = Object.freeze(['PRIMARY_INFERENCE', 'FALLBACK_INFERENCE', 'EMBEDDING_GENERATION', 'RETRIEVAL_STORE', 'TRAINING_DATA_SOURCE', 'KNOWLEDGE_DATA_SOURCE', 'MODEL_HOSTING',
  'DEVELOPMENT_PLATFORM', 'AGENT_TOOL', 'DATA_LABELING', 'OTHER_DECLARED']);
export const REQUIREMENTS = Object.freeze(['MANDATORY', 'OPTIONAL']);
export const DATA_USE_CONTEXTS = Object.freeze(['NO_CUSTOMER_DATA_DECLARED', 'SYNTHETIC_DATA_ONLY', 'INTERNAL_NON_PERSONAL_DATA', 'CONFIDENTIAL_BUSINESS_DATA', 'PERSONAL_DATA_DECLARED',
  'SENSITIVE_PERSONAL_DATA_DECLARED', 'NOT_DETERMINED']);
export const ALTERNATIVE_PROVIDER_STATES = Object.freeze(['ALTERNATIVE_DECLARED', 'NO_ALTERNATIVE_DECLARED', 'NOT_EVALUATED']);
export const RECORD_STATUSES = Object.freeze(['ACTIVE', 'RETIRED_RECORDED']);
export const RESPONSES = Object.freeze(['YES_REPORTED', 'NO_REPORTED', 'PARTIALLY_REPORTED', 'UNKNOWN', 'NOT_EVALUATED', 'NOT_APPLICABLE_DECLARED']);
/** Responses that need an explanatory rationale. */
export const RATIONALE_RESPONSES = Object.freeze(['NO_REPORTED', 'PARTIALLY_REPORTED', 'NOT_APPLICABLE_DECLARED']);
export const CONTROL_STATUSES = Object.freeze(['DOCUMENTED_DECLARATION', 'NOT_DOCUMENTED', 'NOT_EVALUATED', 'EXCEPTION_RECORDED', 'NOT_APPLICABLE_DECLARED']);
/** Control statuses that are an explicitly recorded contractual gap (monitored for material dependencies). */
export const CONTROL_GAP_STATUSES = Object.freeze(['NOT_DOCUMENTED', 'EXCEPTION_RECORDED']);
/** Local review dispositions: none of them approves a supplier, authorizes a system or changes a QW12 decision. */
export const DISPOSITIONS = Object.freeze(['NOT_REVIEWED', 'REVIEWED_NO_FURTHER_ACTION_RECORDED', 'FOLLOW_UP_REQUIRED', 'ESCALATION_RECORDED', 'EXIT_PLANNING_RECORDED']);
export const SUBPROCESSOR_ROLES = Object.freeze(['MODEL_HOSTING', 'INFRASTRUCTURE_HOSTING', 'DATA_STORAGE', 'MODEL_PROVIDER', 'SUPPORT_SERVICES', 'OTHER_DECLARED']);
export const SUBPROCESSOR_BASES = Object.freeze(['SUPPLIER_DISCLOSURE_DECLARED', 'CONTRACT_SCHEDULE_DECLARED', 'ASSESSMENT_RESPONSE_DECLARED', 'OTHER_DECLARED']);
export const EVIDENCE_EXPECTATIONS = Object.freeze(['REQUIRED_FOR_AFFIRMATIVE', 'OPTIONAL']);
/** Live state of a recorded evidence reference (QW14 record read, never modified). */
export const EVIDENCE_LINK_STATES = Object.freeze(['AVAILABLE', 'WITHDRAWN', 'SUPERSEDED', 'INTEGRITY_CHECK_FAILED', 'EXPIRED_DECLARED', 'NOT_FOUND']);
export const EXPOSURE_LEVELS = Object.freeze(['NOT_DETERMINED', 'LOW_RECORDED_EXPOSURE', 'ELEVATED_RECORDED_EXPOSURE', 'HIGH_RECORDED_EXPOSURE']);
export const COMPLETENESS_LEVELS = Object.freeze(['COMPLETE_RECORDED', 'PARTIAL', 'INSUFFICIENT']);
export const ASSESSMENT_CURRENCY = Object.freeze(['CURRENT_RECORDED', 'REASSESSMENT_DUE', 'CONTEXT_CHANGED', 'REASSESSMENT_DATE_NOT_DECLARED']);
export const REVISION_EVENT_TYPES = Object.freeze(['RECORDED', 'REVISED', 'RETIRED']);

// ---- versioned due-diligence questionnaire (server-owned; historical versions retained in SQLite) ---------------
const q = (/** @type {string} */ questionId, /** @type {string} */ domain, /** @type {string} */ text, /** @type {string} */ evidence) => Object.freeze({ questionId, domain, text, answerType: 'REPORTED_RESPONSE', evidenceExpectation: evidence });
export const QUESTION_DOMAINS = Object.freeze([
  Object.freeze({ domainId: 'SEC', title: 'Information security and access safeguards' }),
  Object.freeze({ domainId: 'PRV', title: 'Privacy and personal-data processing' }),
  Object.freeze({ domainId: 'TRN', title: 'Training-data and model-data handling' }),
  Object.freeze({ domainId: 'RET', title: 'Data retention and deletion' }),
  Object.freeze({ domainId: 'MOD', title: 'Model provenance, evaluation and limitations' }),
  Object.freeze({ domainId: 'ABU', title: 'AI misuse and abuse safeguards' }),
  Object.freeze({ domainId: 'RES', title: 'Operational resilience and service continuity' }),
  Object.freeze({ domainId: 'SUB', title: 'Subprocessors and fourth-party dependencies' }),
  Object.freeze({ domainId: 'CON', title: 'Contractual and usage-rights controls' }),
  Object.freeze({ domainId: 'TRA', title: 'Transparency, auditability and change notification' }),
]);
export const QUESTIONNAIRE = Object.freeze({
  version: QUESTIONNAIRE_VERSION,
  basis: 'ILLUSTRATIVE_INTERNAL_DEMO',
  statement: 'Illustrative internal demonstration questionnaire. Answers record what a supplier reported; they are never independently verified. Not derived from or certified against any external standard.',
  domains: QUESTION_DOMAINS,
  questions: Object.freeze([
    q('TPR-SEC-01', 'SEC', 'The supplier reports documented information-security controls for the declared AI service.', 'REQUIRED_FOR_AFFIRMATIVE'),
    q('TPR-SEC-02', 'SEC', 'The supplier reports access restrictions and logging for personnel who can access customer-submitted data.', 'OPTIONAL'),
    q('TPR-PRV-01', 'PRV', 'The supplier reports the categories of personal data the declared service may process.', 'OPTIONAL'),
    q('TPR-PRV-02', 'PRV', 'The supplier reports processing only on documented customer instructions.', 'REQUIRED_FOR_AFFIRMATIVE'),
    q('TPR-TRN-01', 'TRN', 'The supplier reports that customer-submitted data is not used to train or improve models without an explicit opt-in.', 'REQUIRED_FOR_AFFIRMATIVE'),
    q('TPR-TRN-02', 'TRN', 'The supplier reports the provenance of the training data of the declared model.', 'OPTIONAL'),
    q('TPR-RET-01', 'RET', 'The supplier reports defined retention periods for prompts, outputs and logs.', 'REQUIRED_FOR_AFFIRMATIVE'),
    q('TPR-RET-02', 'RET', 'The supplier reports a deletion process on request and at the end of the relationship.', 'OPTIONAL'),
    q('TPR-MOD-01', 'MOD', 'The supplier reports model documentation covering intended use and known limitations.', 'REQUIRED_FOR_AFFIRMATIVE'),
    q('TPR-MOD-02', 'MOD', 'The supplier reports evaluation results relevant to the declared use.', 'OPTIONAL'),
    q('TPR-ABU-01', 'ABU', 'The supplier reports misuse and abuse safeguards (usage policies, content filtering) for the declared service.', 'OPTIONAL'),
    q('TPR-ABU-02', 'ABU', 'The supplier reports a process for responding to reported misuse.', 'OPTIONAL'),
    q('TPR-RES-01', 'RES', 'The supplier reports service-availability commitments for the declared service.', 'REQUIRED_FOR_AFFIRMATIVE'),
    q('TPR-RES-02', 'RES', 'The supplier reports business-continuity and recovery arrangements.', 'OPTIONAL'),
    q('TPR-SUB-01', 'SUB', 'The supplier reports a list of subprocessors involved in the declared service.', 'REQUIRED_FOR_AFFIRMATIVE'),
    q('TPR-SUB-02', 'SUB', 'The supplier reports advance notice of subprocessor changes.', 'OPTIONAL'),
    q('TPR-CON-01', 'CON', 'The supplier reports usage-rights terms covering the declared use of outputs.', 'OPTIONAL'),
    q('TPR-CON-02', 'CON', 'The supplier reports intellectual-property and licensing terms for the declared service.', 'OPTIONAL'),
    q('TPR-TRA-01', 'TRA', 'The supplier reports notification of material model or service changes.', 'OPTIONAL'),
    q('TPR-TRA-02', 'TRA', 'The supplier reports availability of independent audit reports or assessment rights.', 'REQUIRED_FOR_AFFIRMATIVE'),
  ]),
});
/** Contractual and data-processing control catalog (declarations only — never interpreted). */
const c = (/** @type {string} */ controlId, /** @type {string} */ title) => Object.freeze({ controlId, title });
export const CONTROL_CATALOG = Object.freeze({
  version: CONTROL_CATALOG_VERSION,
  statement: 'Declared contractual and data-processing controls. PRASASTEK AI does not read or interpret contracts and never concludes that a declared term is enforceable, adequate or legally applicable.',
  controls: Object.freeze([
    c('TPC-CONTRACT', 'Contract presence / status'), c('TPC-DPA', 'Data-processing agreement'), c('TPC-CONFIDENTIALITY', 'Confidentiality'), c('TPC-RETENTION', 'Data retention and deletion'),
    c('TPC-NO-TRAINING', 'No training on customer-submitted data'), c('TPC-RESIDENCY', 'Data residency'), c('TPC-SUBPROCESSORS', 'Subprocessor disclosure'), c('TPC-INCIDENT', 'Incident notification obligations'),
    c('TPC-AUDIT', 'Security assessment rights'), c('TPC-AVAILABILITY', 'Service availability and recovery commitments'), c('TPC-IP-LICENSING', 'Intellectual-property and licensing terms'),
    c('TPC-EXIT', 'Termination and data portability'), c('TPC-CHANGE-NOTICE', 'Supplier change notification'),
  ]),
});
export const QUESTION_IDS = Object.freeze(QUESTIONNAIRE.questions.map((x) => x.questionId));
export const CONTROL_IDS = Object.freeze(CONTROL_CATALOG.controls.map((x) => x.controlId));

// ---- identifiers, limits ------------------------------------------------------------------------------------
export const SYSTEM_ID_PATTERN = /^AIS-[0-9A-F]{12}$/;
export const ID_PATTERNS = Object.freeze({ supplier: /^TPS-[0-9A-F]{16}$/, offering: /^TPO-[0-9A-F]{16}$/, dependency: /^TPD-[0-9A-F]{16}$/, assessment: /^TPA-[0-9A-F]{16}$/, subprocessor: /^TPX-[0-9A-F]{16}$/ });
export const EVIDENCE_ID_PATTERN = /^EVD-[0-9A-F]{16}$/;
export const LINEAGE_COMPONENT_ID_PATTERN = /^LCM-[0-9A-F]{16}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export const TPR_LIMITS = Object.freeze({
  suppliersMax: 500, offeringsPerSupplierMax: 50, dependenciesPerSystemMax: 100, dependenciesTotalMax: 5000, assessmentRevisionsMax: 100, revisionsMax: 100,
  subprocessorsPerSupplierMax: 50, subprocessorsTotalMax: 2000, aliasesMax: 5, findingsMax: 10, evidenceLinksMax: 20, evidenceIdsPerItemMax: 5,
  /** GMR-TPR-005: ACTIVE mandatory dependencies of distinct non-retired systems on one supplier at or above this count. */
  concentrationThreshold: 3,
  impactDepthMax: 3, impactSystemsMax: 500, lineageLinksMax: 20, listMax: 500, exportMaxBytes: 4 * 1024 * 1024,
});
export const TPR_MAX_REQUEST_BYTES = 64 * 1024;

export const TEXT_LIMITS = Object.freeze({
  name: Object.freeze({ min: 2, max: 120 }), description: Object.freeze({ min: 5, max: 600 }), serviceRole: Object.freeze({ min: 3, max: 200 }), jurisdiction: Object.freeze({ min: 2, max: 100 }),
  owner: Object.freeze({ min: 2, max: 100 }), alias: Object.freeze({ min: 2, max: 120 }), providerGroup: Object.freeze({ min: 2, max: 120 }), provenanceDescription: Object.freeze({ min: 10, max: 600 }),
  purpose: Object.freeze({ min: 5, max: 400 }), rationale: Object.freeze({ min: 10, max: 600 }), note: Object.freeze({ min: 5, max: 600 }), changeReason: Object.freeze({ min: 5, max: 300 }),
  assessor: Object.freeze({ min: 2, max: 100 }), finding: Object.freeze({ min: 5, max: 300 }), linkReason: Object.freeze({ min: 10, max: 300 }), basisDescription: Object.freeze({ min: 10, max: 600 }),
});

export const TPR_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  governanceReviewEffect: 'NONE',
  controlMappingEffect: 'NONE',
  evidenceEffect: 'NONE',
  lineageEffect: 'NONE',
  monitoringResultEffect: 'NONE',
  supplierApproval: 'NOT_SUPPORTED',
  supplierVerification: 'NOT_SUPPORTED',
  certificationVerification: 'NOT_SUPPORTED',
  contractInterpretation: 'NOT_SUPPORTED',
  regulatoryDetermination: 'NOT_SUPPORTED',
  dataResidencyVerification: 'NOT_SUPPORTED',
  runtimeDependencyConfirmation: 'NOT_SUPPORTED',
  externalDiscovery: 'NONE',
  actorIdentity: 'UNVERIFIED',
  meaning: 'Third-party AI risk records are declarations recorded by an unverified local user. A supplier, offering, subprocessor or dependency record does not prove that the supplier exists as a legal entity, provides the service, hosts it in any location, holds any certification or processes data as declared.',
  answers: 'Questionnaire answers record what a supplier reported (for example YES_REPORTED). They are never independently verified; evidence presence does not make a claim true.',
  indicators: 'Exposure and concentration indicators are deterministic calculations over recorded inputs with stated denominators. They are not a composite score, an approval or an independently validated supplier risk, and they predict no outage.',
  disposition: 'A review disposition is a local note. It does not approve a supplier, authorize an AI system or change a QW12 risk decision or a QW15 review outcome.',
});
export const TPR_PROVENANCE = Object.freeze({
  label: 'Third-Party AI Risk Management',
  storage: 'local-sqlite-database',
  durability: 'Suppliers, offerings, subprocessor declarations, system dependencies (all revisions) and immutable assessment revisions are written in single IMMEDIATE transactions to the local SQLite registry database and retained across API restarts.',
  limitations: 'Recorded by an unverified local user. No supplier, certification, contract, data-residency or runtime verification is performed and nothing is fetched or discovered externally. QW14 evidence and QW21 lineage records are read, never modified. SHA-256 digests support content-consistency checks only. Ordinary SQLite history: not tamper-proof or audit-certified.',
});
export const TPR_LIMITATIONS = Object.freeze([
  'No independent supplier verification: supplier names, aliases, jurisdictions, provider groups and offerings are recorded as declared.',
  'No production vendor connectors, procurement / ERP integration, vendor-intelligence feeds or website crawling.',
  'No live infrastructure discovery and no runtime confirmation that a declared dependency is actually used.',
  'No automatic contractual or legal interpretation; no regulatory applicability determination.',
  'No verified data-residency claims and no verified supplier certifications.',
  'No automatic supplier approval; review dispositions are local notes only.',
  'Exposure and concentration indicators are documented calculations over recorded inputs, not validated supplier risk or outage predictions.',
  'Declared subprocessors are those recorded here; full fourth-party supply-chain visibility is not claimed.',
  'Actor identity is not verified and the SQLite history is not a tamper-proof audit ledger.',
]);

const ERR = (/** @type {string} */ code, /** @type {number} */ status, /** @type {string} */ message) => Object.freeze({ code: `THIRD_PARTY_${code}`, status, message });
export const TPR_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: ERR('INVALID_INPUT', 400, 'The third-party AI risk request has invalid or missing fields.'),
  INVALID_SYSTEM_ID: ERR('INVALID_SYSTEM_ID', 400, 'The AI system identifier is not a valid locally registered system identifier.'),
  INVALID_ID: ERR('INVALID_ID', 400, 'The identifier is not a valid third-party AI risk identifier.'),
  VERIFICATION_NOT_ACCEPTED: ERR('VERIFICATION_NOT_ACCEPTED', 400, 'Verification, certification and attestation claims cannot be supplied: supplier facts are recorded as declarations and are never verified in this build.'),
  APPROVAL_NOT_ACCEPTED: ERR('APPROVAL_NOT_ACCEPTED', 400, 'Approval, authorization, compliance and supplier-approval fields cannot be supplied: a review disposition is a local note and never approves a supplier or an AI system.'),
  RESULT_NOT_ACCEPTED: ERR('RESULT_NOT_ACCEPTED', 400, 'Identifiers, revisions, exposure indicators, completeness, scores, outcomes, digests and server timestamps are calculated by the server and cannot be supplied.'),
  ACTOR_NOT_ACCEPTED: ERR('ACTOR_NOT_ACCEPTED', 400, 'A verified actor identity cannot be supplied: no verified identity exists in this build, so records are unverified.'),
  FETCH_NOT_SUPPORTED: ERR('FETCH_NOT_SUPPORTED', 400, 'URLs, file paths, endpoints and connectors are not accepted: nothing is fetched, crawled or scanned. Record descriptive text only.'),
  CREDENTIAL_REFUSED: ERR('CREDENTIAL_REFUSED', 400, 'The content looks like a real credential. Synthetic demonstrations must never contain credentials. Nothing was recorded.'),
  QUESTIONNAIRE_VERSION_NOT_CURRENT: ERR('QUESTIONNAIRE_VERSION_NOT_CURRENT', 400, 'New assessment revisions must use the current questionnaire version. Historical revisions keep their pinned version.'),
  SELF_REFERENCE: ERR('SELF_REFERENCE', 400, 'A supplier cannot be declared as its own subprocessor.'),
  LOCAL_ONLY: ERR('LOCAL_ONLY', 403, 'Third-party AI risk management is restricted to local loopback clients in this demonstration (no verified identity exists).'),
  FIXTURE_READ_ONLY: ERR('FIXTURE_READ_ONLY', 403, 'Synthetic fixture systems are read-only; supplier dependencies are available for locally registered systems only.'),
  NOT_FOUND: ERR('SYSTEM_NOT_FOUND', 404, 'No locally registered AI system has this identifier.'),
  SUPPLIER_NOT_FOUND: ERR('SUPPLIER_NOT_FOUND', 404, 'No recorded supplier has this identifier.'),
  OFFERING_NOT_FOUND: ERR('OFFERING_NOT_FOUND', 404, 'No recorded offering with this identifier exists for this supplier.'),
  DEPENDENCY_NOT_FOUND: ERR('DEPENDENCY_NOT_FOUND', 404, 'No supplier dependency with this identifier exists for this AI system.'),
  ASSESSMENT_NOT_FOUND: ERR('ASSESSMENT_NOT_FOUND', 404, 'No supplier assessment with this identifier exists for this AI system.'),
  REVISION_NOT_FOUND: ERR('REVISION_NOT_FOUND', 404, 'No assessment revision with this number exists.'),
  SUBPROCESSOR_NOT_FOUND: ERR('SUBPROCESSOR_NOT_FOUND', 404, 'No subprocessor declaration with this identifier exists for this supplier.'),
  METHOD_NOT_ALLOWED: ERR('METHOD_NOT_ALLOWED', 405, 'This method is not supported for this resource.'),
  DUPLICATE_SUPPLIER: ERR('DUPLICATE_SUPPLIER', 409, 'A supplier with the same normalized name is already recorded. Suppliers are never merged automatically: open the existing record or register a distinct name.'),
  DUPLICATE_OFFERING: ERR('DUPLICATE_OFFERING', 409, 'An offering with the same normalized name is already recorded for this supplier.'),
  DUPLICATE_DEPENDENCY: ERR('DUPLICATE_DEPENDENCY', 409, 'An active dependency on this offering is already recorded for this AI system.'),
  DUPLICATE_SUBPROCESSOR: ERR('DUPLICATE_SUBPROCESSOR', 409, 'An active declaration of this subprocessor is already recorded for this supplier.'),
  ASSESSMENT_EXISTS: ERR('ASSESSMENT_EXISTS', 409, 'An assessment is already recorded for this dependency. Record a new revision of it instead.'),
  OFFERING_SUPPLIER_MISMATCH: ERR('OFFERING_SUPPLIER_MISMATCH', 409, 'The offering is not recorded under the stated supplier. Supplier relationships are never inferred.'),
  SUPPLIER_RETIRED: ERR('SUPPLIER_RETIRED', 409, 'The supplier is retired (recorded) and kept read-only; new offerings, dependencies and subprocessor declarations cannot be added.'),
  OFFERING_RETIRED: ERR('OFFERING_RETIRED', 409, 'The offering is retired (recorded) and kept read-only; new dependencies cannot reference it.'),
  RETIRED_RECORD: ERR('RETIRED_RECORD', 409, 'This record is retired (recorded) and kept read-only.'),
  RETIRED: ERR('SYSTEM_RETIRED', 409, 'Retired AI systems are kept read-only; supplier dependencies and assessments cannot be changed.'),
  LINEAGE_REFERENCE_INVALID: ERR('LINEAGE_REFERENCE_INVALID', 409, 'The QW21 reference must be an ACTIVE user-registered external lineage component of this AI system. Lineage records are never matched by name.'),
  EVIDENCE_NOT_FOUND: ERR('EVIDENCE_NOT_FOUND', 409, 'The evidence reference must be an evidence record of this AI system.'),
  EVIDENCE_NOT_ADMISSIBLE: ERR('EVIDENCE_NOT_ADMISSIBLE', 409, 'Withdrawn, superseded, integrity-failed or expired evidence cannot be linked as supporting evidence.'),
  CYCLE_REFUSED: ERR('CYCLE_REFUSED', 409, 'The subprocessor declaration would create a declared supplier cycle. Nothing was recorded.'),
  INVALID_TRANSITION: ERR('INVALID_TRANSITION', 409, 'Retired records cannot be re-activated.'),
  STALE_REVISION: ERR('STALE_REVISION', 409, 'The record changed after you opened it. Review the latest revision before trying again.'),
  NO_CHANGE: ERR('NO_CHANGE', 409, 'The requested values equal the current revision; no revision was recorded.'),
  SUBMISSION_CONFLICT: ERR('SUBMISSION_CONFLICT', 409, 'This submission key was already used for a different request.'),
  CAPACITY: ERR('CAPACITY', 409, 'The demonstration limit for third-party AI risk records has been reached. Nothing was saved.'),
  EXPORT_TOO_LARGE: ERR('EXPORT_TOO_LARGE', 413, 'The export is larger than the demonstration limit. Nothing was exported.'),
  REQUEST_TOO_LARGE: ERR('REQUEST_TOO_LARGE', 413, `The request is larger than the demonstration limit (${TPR_MAX_REQUEST_BYTES} bytes). Nothing was recorded.`),
  UNSUPPORTED_MEDIA_TYPE: ERR('UNSUPPORTED_MEDIA_TYPE', 415, 'Requests must be sent as application/json.'),
  UNAVAILABLE: ERR('UNAVAILABLE', 503, 'Third-party AI risk storage is unavailable. Nothing was changed.'),
  WRITE_FAILED: ERR('WRITE_FAILED', 503, 'The third-party AI risk record could not be durably saved. Nothing was changed.'),
});
const E = TPR_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} TprError */

// ---- forged-field detection -----------------------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'actorVerification', 'actorIdentity', 'identityStatus', 'verifiedActor', 'authenticatedUser', 'assessorVerified'];
const VERIFICATION_KEYS = ['verified', 'verification', 'verificationStatus', 'verifiedBy', 'independentlyVerified', 'attested', 'attestation', 'signature', 'signedBy', 'supplierVerified', 'verifiedSupplier',
  'certified', 'certification', 'certifications', 'certificationStatus', 'soc2', 'iso27001', 'dataResidencyVerified', 'residencyVerified', 'legalEntityVerified', 'runtimeConfirmed', 'deployed', 'enforceable'];
const APPROVAL_KEYS = ['approved', 'approval', 'approvalStatus', 'approvedSupplier', 'supplierApproved', 'approvedProvider', 'authorized', 'authorization', 'authorizationStatus', 'compliant', 'compliance',
  'complianceStatus', 'riskApproved', 'riskDecision', 'decision', 'regulatoryStatus', 'trusted', 'safe', 'secure'];
const RESULT_KEYS = ['status', 'state', 'dependencyId', 'assessmentId', 'subprocessorId', 'revision', 'currentRevision', 'createdAt', 'updatedAt', 'recordedAt', 'systemId', 'score', 'riskScore',
  'vendorRiskScore', 'trustScore', 'riskRating', 'rating', 'exposure', 'exposureLevel', 'exposureIndicators', 'indicators', 'completeness', 'completionState', 'outcome', 'assessmentOutcome', 'digest', 'sha256',
  'contentSha256', 'hash', 'gaps', 'concentration', 'normalizedName', 'questionnaireDigest', 'currency'];
const FETCH_KEYS = ['url', 'uri', 'href', 'link', 'website', 'domain', 'path', 'filePath', 'file', 'fetch', 'endpoint', 'endpointUrl', 'location', 'connector', 'webhook', 'apiKey', 'credentials', 'secret', 'password', 'token',
  'crawl', 'scan', 'discoverFrom', 'vendorFeed', 'integration'];
const EXECUTION_KEYS = ['command', 'script', 'code', 'exec', 'execute', 'eval', 'expression', 'sql', 'query', 'shell', 'callback'];

/** @param {Record<string, unknown>} b @param {readonly string[]} allowed @returns {{ error: TprError, errors: Record<string, string> } | null} */
function refuseUnknown(b, allowed) {
  const unknown = Object.keys(b).filter((k) => !allowed.includes(k));
  if (!unknown.length) return null;
  if (unknown.some((k) => VERIFICATION_KEYS.includes(k))) return { error: E.VERIFICATION_NOT_ACCEPTED, errors: { verification: E.VERIFICATION_NOT_ACCEPTED.message } };
  if (unknown.some((k) => ACTOR_KEYS.includes(k))) return { error: E.ACTOR_NOT_ACCEPTED, errors: { actor: E.ACTOR_NOT_ACCEPTED.message } };
  if (unknown.some((k) => APPROVAL_KEYS.includes(k))) return { error: E.APPROVAL_NOT_ACCEPTED, errors: { approval: E.APPROVAL_NOT_ACCEPTED.message } };
  if (unknown.some((k) => EXECUTION_KEYS.includes(k) || FETCH_KEYS.includes(k))) return { error: E.FETCH_NOT_SUPPORTED, errors: { fetch: E.FETCH_NOT_SUPPORTED.message } };
  if (unknown.some((k) => RESULT_KEYS.includes(k))) return { error: E.RESULT_NOT_ACCEPTED, errors: { result: E.RESULT_NOT_ACCEPTED.message } };
  return { error: E.INVALID_INPUT, errors: { form: `Unsupported field(s): ${unknown.slice(0, 5).join(', ')}.` } };
}
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {Record<string, string>} errors @param {TprError} [error] */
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
/** @param {unknown} v @param {number} min @param {number} max */
const intIn = (v, min, max) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= min && /** @type {number} */ (v) <= max;
/** @param {unknown} v @param {readonly string[]} values */
const oneOf = (v, values) => typeof v === 'string' && values.includes(v);
/** Credential- or location-shaped descriptive text is refused. @param {Record<string, string | null | undefined>} fields @param {Record<string, string>} errors */
function screen(fields, errors) {
  /** @type {TprError | null} */
  let error = null;
  for (const [k, v] of Object.entries(fields)) {
    if (!v) continue;
    if (looksLikeCredential(v)) { errors[k] = 'The text appears to contain a credential.'; error = E.CREDENTIAL_REFUSED; }
    else if (looksLikeLocation(v) || /\bwww\.[a-z0-9-]+\.[a-z]{2,}/i.test(v) || /(^|[\s("'])[A-Za-z]:[\\/]/.test(v)) { errors[k] = 'Descriptive text only — URLs, web addresses and file paths are not accepted (nothing is fetched).'; error = error ?? E.FETCH_NOT_SUPPORTED; }
  }
  return error;
}
/**
 * Calendar date YYYY-MM-DD between 2000-01-01 and 2100-12-31.
 * @param {unknown} v @returns {boolean}
 */
export function isCalendarDate(v) {
  if (typeof v !== 'string') return false;
  const m = DATE_PATTERN.exec(v);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
/** @param {unknown} v @param {string} label @returns {{ value?: string | null, error?: string }} */
const optionalDate = (v, label) => (v === undefined || v === null || v === '' ? { value: null } : isCalendarDate(v) ? { value: /** @type {string} */ (v) } : { error: `${label} must be a calendar date YYYY-MM-DD (2000–2100).` });
/**
 * Conservative duplicate key: Unicode NFKC, lower case, whitespace collapsed. Punctuation and legal-form suffixes are
 * KEPT, so "Example AI" and "Example AI Inc." are different registrations (never merged automatically).
 * @param {string} s
 */
export const normalizeName = (s) => s.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();

// ---- suppliers --------------------------------------------------------------------------------------------------
const SUPPLIER_FIELDS = Object.freeze(['name', 'classification', 'serviceRole', 'description', 'declaredJurisdiction', 'relationshipOwner', 'relationshipStatus', 'criticality', 'declaredProviderGroup',
  'declaredAliases', 'subprocessorDisclosure', 'provenanceType', 'provenanceDescription']);
/**
 * @typedef {{ name: string, classification: string, serviceRole: string, description: string, declaredJurisdiction: string | null, relationshipOwner: string, relationshipStatus: string, criticality: string,
 *   declaredProviderGroup: string | null, declaredAliases: string[], subprocessorDisclosure: string, provenanceType: string, provenanceDescription: string }} SupplierDefinition
 */
/** @param {Record<string, unknown>} b @returns {{ ok: true, value: SupplierDefinition } | { ok: false, error: TprError, fieldErrors: Record<string, string> }} */
export function validateSupplierDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {TprError} */ (E.INVALID_INPUT);
  const name = text(b.name, TEXT_LIMITS.name, 'Supplier name'); if (name.error) errors.name = name.error;
  if (!oneOf(b.classification, SUPPLIER_CLASSIFICATIONS)) errors.classification = `Classification must be one of ${SUPPLIER_CLASSIFICATIONS.join(', ')}.`;
  const role = text(b.serviceRole, TEXT_LIMITS.serviceRole, 'Declared service role'); if (role.error) errors.serviceRole = role.error;
  const desc = text(b.description, TEXT_LIMITS.description, 'Description'); if (desc.error) errors.description = desc.error;
  const jur = optionalText(b.declaredJurisdiction, TEXT_LIMITS.jurisdiction, 'Declared jurisdiction'); if (jur.error) errors.declaredJurisdiction = jur.error;
  const owner = text(b.relationshipOwner, TEXT_LIMITS.owner, 'Relationship owner'); if (owner.error) errors.relationshipOwner = owner.error;
  const status = b.relationshipStatus === undefined ? 'PROSPECTIVE' : b.relationshipStatus;
  if (!oneOf(status, SUPPLIER_STATUSES)) errors.relationshipStatus = `Relationship status must be one of ${SUPPLIER_STATUSES.join(', ')}.`;
  const crit = b.criticality === undefined ? 'NOT_ASSESSED' : b.criticality;
  if (!oneOf(crit, CRITICALITY_LEVELS)) errors.criticality = `Criticality must be one of ${CRITICALITY_LEVELS.join(', ')}.`;
  const group = optionalText(b.declaredProviderGroup, TEXT_LIMITS.providerGroup, 'Declared provider group'); if (group.error) errors.declaredProviderGroup = group.error;
  /** @type {string[]} */
  const aliases = [];
  if (b.declaredAliases !== undefined && b.declaredAliases !== null) {
    if (!Array.isArray(b.declaredAliases) || b.declaredAliases.length > TPR_LIMITS.aliasesMax) errors.declaredAliases = `Declared aliases must be a list of at most ${TPR_LIMITS.aliasesMax} names.`;
    else for (const a of b.declaredAliases) { const t = text(a, TEXT_LIMITS.alias, 'Alias'); if (t.error) { errors.declaredAliases = t.error; break; } aliases.push(/** @type {string} */ (t.value)); }
    if (!errors.declaredAliases && new Set(aliases.map(normalizeName)).size !== aliases.length) errors.declaredAliases = 'Declared aliases must be distinct.';
  }
  const disclosure = b.subprocessorDisclosure === undefined ? 'NOT_EVALUATED' : b.subprocessorDisclosure;
  if (!oneOf(disclosure, SUBPROCESSOR_DISCLOSURES)) errors.subprocessorDisclosure = `Subprocessor disclosure must be one of ${SUBPROCESSOR_DISCLOSURES.join(', ')}.`;
  if (!oneOf(b.provenanceType, DECLARABLE_PROVENANCE)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  const prov = text(b.provenanceDescription, TEXT_LIMITS.provenanceDescription, 'Provenance description'); if (prov.error) errors.provenanceDescription = prov.error;
  const screened = screen({ name: name.value, serviceRole: role.value, description: desc.value, declaredJurisdiction: jur.value, relationshipOwner: owner.value, declaredProviderGroup: group.value,
    provenanceDescription: prov.value, declaredAliases: aliases.join(' ') }, errors);
  if (screened) error = screened;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { name: /** @type {string} */ (name.value), classification: /** @type {string} */ (b.classification), serviceRole: /** @type {string} */ (role.value), description: /** @type {string} */ (desc.value),
    declaredJurisdiction: jur.value ?? null, relationshipOwner: /** @type {string} */ (owner.value), relationshipStatus: /** @type {string} */ (status), criticality: /** @type {string} */ (crit),
    declaredProviderGroup: group.value ?? null, declaredAliases: aliases, subprocessorDisclosure: /** @type {string} */ (disclosure), provenanceType: /** @type {string} */ (b.provenanceType),
    provenanceDescription: /** @type {string} */ (prov.value) } };
}
/** POST …/third-party-suppliers @param {unknown} body */
export function validateRegisterSupplierRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...SUPPLIER_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  if (b.relationshipStatus === 'RETIRED') return invalid({ relationshipStatus: 'A supplier cannot be registered as retired.' });
  const d = validateSupplierDefinition(b);
  const s = submissionKey(b.submissionKey);
  if (!d.ok || s.error) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...(s.error ? { submissionKey: s.error } : {}) }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- offerings --------------------------------------------------------------------------------------------------
const OFFERING_FIELDS = Object.freeze(['name', 'offeringType', 'description', 'declaredVersion', 'deploymentModel', 'dataProcessingRole', 'operationalCriticality', 'offeringStatus', 'provenanceType', 'provenanceDescription']);
/**
 * @typedef {{ name: string, offeringType: string, description: string, declaredVersion: string | null, deploymentModel: string, dataProcessingRole: string, operationalCriticality: string,
 *   offeringStatus: string, provenanceType: string, provenanceDescription: string }} OfferingDefinition
 */
/** @param {Record<string, unknown>} b @returns {{ ok: true, value: OfferingDefinition } | { ok: false, error: TprError, fieldErrors: Record<string, string> }} */
export function validateOfferingDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {TprError} */ (E.INVALID_INPUT);
  const name = text(b.name, TEXT_LIMITS.name, 'Offering name'); if (name.error) errors.name = name.error;
  if (!oneOf(b.offeringType, OFFERING_TYPES)) errors.offeringType = `Offering type must be one of ${OFFERING_TYPES.join(', ')}.`;
  const desc = text(b.description, TEXT_LIMITS.description, 'Description'); if (desc.error) errors.description = desc.error;
  const version = b.declaredVersion === undefined || b.declaredVersion === null || b.declaredVersion === '' ? { value: null } : typeof b.declaredVersion === 'string' && VERSION_PATTERN.test(b.declaredVersion) ? { value: b.declaredVersion } : { error: 'Declared version must be 1–40 characters: letters, digits and . _ + -.' };
  if (version.error) errors.declaredVersion = version.error;
  const dep = b.deploymentModel === undefined ? 'NOT_DECLARED' : b.deploymentModel;
  if (!oneOf(dep, DEPLOYMENT_MODELS)) errors.deploymentModel = `Deployment model must be one of ${DEPLOYMENT_MODELS.join(', ')}.`;
  const role = b.dataProcessingRole === undefined ? 'NOT_DETERMINED' : b.dataProcessingRole;
  if (!oneOf(role, DATA_PROCESSING_ROLES)) errors.dataProcessingRole = `Data-processing role must be one of ${DATA_PROCESSING_ROLES.join(', ')}.`;
  const crit = b.operationalCriticality === undefined ? 'NOT_ASSESSED' : b.operationalCriticality;
  if (!oneOf(crit, CRITICALITY_LEVELS)) errors.operationalCriticality = `Operational criticality must be one of ${CRITICALITY_LEVELS.join(', ')}.`;
  const status = b.offeringStatus === undefined ? 'ACTIVE' : b.offeringStatus;
  if (!oneOf(status, OFFERING_STATUSES)) errors.offeringStatus = `Offering status must be one of ${OFFERING_STATUSES.join(', ')}.`;
  if (!oneOf(b.provenanceType, DECLARABLE_PROVENANCE)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  const prov = text(b.provenanceDescription, TEXT_LIMITS.provenanceDescription, 'Provenance description'); if (prov.error) errors.provenanceDescription = prov.error;
  const screened = screen({ name: name.value, description: desc.value, provenanceDescription: prov.value }, errors); if (screened) error = screened;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { name: /** @type {string} */ (name.value), offeringType: /** @type {string} */ (b.offeringType), description: /** @type {string} */ (desc.value), declaredVersion: /** @type {string | null} */ (version.value),
    deploymentModel: /** @type {string} */ (dep), dataProcessingRole: /** @type {string} */ (role), operationalCriticality: /** @type {string} */ (crit), offeringStatus: /** @type {string} */ (status),
    provenanceType: /** @type {string} */ (b.provenanceType), provenanceDescription: /** @type {string} */ (prov.value) } };
}
/** POST …/offerings @param {unknown} body */
export function validateRegisterOfferingRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...OFFERING_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  if (b.offeringStatus === 'RETIRED') return invalid({ offeringStatus: 'An offering cannot be registered as retired.' });
  const d = validateOfferingDefinition(b);
  const s = submissionKey(b.submissionKey);
  if (!d.ok || s.error) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...(s.error ? { submissionKey: s.error } : {}) }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- system dependencies ----------------------------------------------------------------------------------------
const DEPENDENCY_FIELDS = Object.freeze(['purpose', 'dependencyRole', 'materiality', 'requirement', 'dataUseContext', 'alternativeProvider', 'lineageComponentId', 'evidenceId', 'provenanceType', 'provenanceDescription', 'dependencyStatus']);
/**
 * @typedef {{ purpose: string, dependencyRole: string, materiality: string, requirement: string, dataUseContext: string, alternativeProvider: string, lineageComponentId: string | null,
 *   evidenceId: string | null, provenanceType: string, provenanceDescription: string, dependencyStatus: string }} DependencyDefinition
 */
/** @param {Record<string, unknown>} b @returns {{ ok: true, value: DependencyDefinition } | { ok: false, error: TprError, fieldErrors: Record<string, string> }} */
export function validateDependencyDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {TprError} */ (E.INVALID_INPUT);
  const purpose = text(b.purpose, TEXT_LIMITS.purpose, 'Dependency purpose'); if (purpose.error) errors.purpose = purpose.error;
  if (!oneOf(b.dependencyRole, DEPENDENCY_ROLES)) errors.dependencyRole = `Dependency role must be one of ${DEPENDENCY_ROLES.join(', ')}.`;
  const mat = b.materiality === undefined ? 'NOT_ASSESSED' : b.materiality;
  if (!oneOf(mat, CRITICALITY_LEVELS)) errors.materiality = `Declared materiality must be one of ${CRITICALITY_LEVELS.join(', ')}.`;
  if (!oneOf(b.requirement, REQUIREMENTS)) errors.requirement = `Requirement must be MANDATORY or OPTIONAL.`;
  const ctx = b.dataUseContext === undefined ? 'NOT_DETERMINED' : b.dataUseContext;
  if (!oneOf(ctx, DATA_USE_CONTEXTS)) errors.dataUseContext = `Data-use context must be one of ${DATA_USE_CONTEXTS.join(', ')}.`;
  const alt = b.alternativeProvider === undefined ? 'NOT_EVALUATED' : b.alternativeProvider;
  if (!oneOf(alt, ALTERNATIVE_PROVIDER_STATES)) errors.alternativeProvider = `Alternative provider must be one of ${ALTERNATIVE_PROVIDER_STATES.join(', ')}.`;
  const lcm = b.lineageComponentId === undefined || b.lineageComponentId === null || b.lineageComponentId === '' ? null : b.lineageComponentId;
  if (lcm !== null && !(typeof lcm === 'string' && LINEAGE_COMPONENT_ID_PATTERN.test(lcm))) errors.lineageComponentId = 'The QW21 reference must be a registered lineage component identifier (LCM-…).';
  const ev = b.evidenceId === undefined || b.evidenceId === null || b.evidenceId === '' ? null : b.evidenceId;
  if (ev !== null && !(typeof ev === 'string' && EVIDENCE_ID_PATTERN.test(ev))) errors.evidenceId = 'The evidence reference must be an evidence identifier (EVD-…).';
  if (!oneOf(b.provenanceType, DECLARABLE_PROVENANCE)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  const prov = text(b.provenanceDescription, TEXT_LIMITS.provenanceDescription, 'Provenance description'); if (prov.error) errors.provenanceDescription = prov.error;
  const status = b.dependencyStatus === undefined ? 'ACTIVE' : b.dependencyStatus;
  if (!oneOf(status, RECORD_STATUSES)) errors.dependencyStatus = `Status must be one of ${RECORD_STATUSES.join(', ')}.`;
  const screened = screen({ purpose: purpose.value, provenanceDescription: prov.value }, errors); if (screened) error = screened;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { purpose: /** @type {string} */ (purpose.value), dependencyRole: /** @type {string} */ (b.dependencyRole), materiality: /** @type {string} */ (mat), requirement: /** @type {string} */ (b.requirement),
    dataUseContext: /** @type {string} */ (ctx), alternativeProvider: /** @type {string} */ (alt), lineageComponentId: /** @type {string | null} */ (lcm), evidenceId: /** @type {string | null} */ (ev),
    provenanceType: /** @type {string} */ (b.provenanceType), provenanceDescription: /** @type {string} */ (prov.value), dependencyStatus: /** @type {string} */ (status) } };
}
/** POST …/third-party-risk/dependencies @param {unknown} body */
export function validateDeclareDependencyRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...DEPENDENCY_FIELDS, 'supplierId', 'offeringId', 'submissionKey'].filter((k) => k !== 'dependencyStatus')); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!(typeof b.supplierId === 'string' && ID_PATTERNS.supplier.test(b.supplierId))) errors.supplierId = 'Supplier identifier (TPS-…) is required.';
  if (!(typeof b.offeringId === 'string' && ID_PATTERNS.offering.test(b.offeringId))) errors.offeringId = 'Offering identifier (TPO-…) is required.';
  const d = validateDependencyDefinition(b);
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (!d.ok || Object.keys(errors).length) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...errors }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { supplierId: /** @type {string} */ (b.supplierId), offeringId: /** @type {string} */ (b.offeringId), definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- subprocessors ----------------------------------------------------------------------------------------------
const SUBPROCESSOR_FIELDS = Object.freeze(['subprocessorSupplierId', 'declaredName', 'offeringId', 'role', 'basis', 'basisDescription', 'provenanceType']);
/** POST …/subprocessors @param {unknown} body */
export function validateDeclareSubprocessorRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...SUBPROCESSOR_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {TprError} */ (E.INVALID_INPUT);
  const sub = b.subprocessorSupplierId === undefined || b.subprocessorSupplierId === null || b.subprocessorSupplierId === '' ? null : b.subprocessorSupplierId;
  if (sub !== null && !(typeof sub === 'string' && ID_PATTERNS.supplier.test(sub))) errors.subprocessorSupplierId = 'A registered subprocessor must be a supplier identifier (TPS-…).';
  const name = optionalText(b.declaredName, TEXT_LIMITS.name, 'Declared subprocessor name'); if (name.error) errors.declaredName = name.error;
  if ((sub === null) === (name.value === null || name.value === undefined)) errors.subprocessorSupplierId = errors.subprocessorSupplierId ?? 'Provide exactly one of a registered subprocessor supplier (subprocessorSupplierId) or a declared name for an unregistered (unresolved) subprocessor.';
  const off = b.offeringId === undefined || b.offeringId === null || b.offeringId === '' ? null : b.offeringId;
  if (off !== null && !(typeof off === 'string' && ID_PATTERNS.offering.test(off))) errors.offeringId = 'The offering must be an offering identifier (TPO-…) of the declaring supplier.';
  if (!oneOf(b.role, SUBPROCESSOR_ROLES)) errors.role = `Role must be one of ${SUBPROCESSOR_ROLES.join(', ')}.`;
  if (!oneOf(b.basis, SUBPROCESSOR_BASES)) errors.basis = `Relationship basis must be one of ${SUBPROCESSOR_BASES.join(', ')}.`;
  const desc = text(b.basisDescription, TEXT_LIMITS.basisDescription, 'Basis description'); if (desc.error) errors.basisDescription = desc.error;
  if (!oneOf(b.provenanceType, DECLARABLE_PROVENANCE)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  const screened = screen({ declaredName: name.value, basisDescription: desc.value }, errors); if (screened) error = screened;
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: /** @type {const} */ (true), value: { subprocessorSupplierId: /** @type {string | null} */ (sub), declaredName: name.value ?? null, offeringId: /** @type {string | null} */ (off), role: /** @type {string} */ (b.role),
    basis: /** @type {string} */ (b.basis), basisDescription: /** @type {string} */ (desc.value), provenanceType: /** @type {string} */ (b.provenanceType), submissionKey: /** @type {string} */ (s.value) } };
}

// ---- revisions (suppliers, offerings, dependencies, subprocessor declarations) ------------------------------------
export const REVISABLE_FIELDS = Object.freeze({
  supplier: SUPPLIER_FIELDS,
  offering: OFFERING_FIELDS,
  dependency: DEPENDENCY_FIELDS,
  subprocessor: Object.freeze(['role', 'basis', 'basisDescription', 'provenanceType', 'declarationStatus']),
});
/**
 * PATCH revision request: { changes, expectedRevision, changeReason, submissionKey }.
 * @param {unknown} body @param {'supplier' | 'offering' | 'dependency' | 'subprocessor'} kind
 */
export function validateRevisionRequest(body, kind) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'expectedRevision', 'changeReason', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {TprError} */ (E.INVALID_INPUT);
  if (!isObj(b.changes) || !Object.keys(/** @type {object} */ (b.changes)).length) errors.changes = 'Changes must be a non-empty object.';
  else { const r = refuseUnknown(/** @type {Record<string, unknown>} */ (b.changes), REVISABLE_FIELDS[kind]); if (r) return invalid(r.errors, r.error); }
  if (!intIn(b.expectedRevision, 1, 1_000_000)) errors.expectedRevision = 'Expected revision must be a positive integer.';
  const reason = text(b.changeReason, TEXT_LIMITS.changeReason, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const screened = screen({ changeReason: reason.value }, errors); if (screened) error = screened;
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: /** @type {const} */ (true), value: { changes: /** @type {Record<string, unknown>} */ (b.changes), expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value), submissionKey: /** @type {string} */ (s.value) } };
}
/** Merged subprocessor declaration attributes after a revision. @param {Record<string, unknown>} m */
export function validateSubprocessorAttributes(m) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {TprError} */ (E.INVALID_INPUT);
  if (!oneOf(m.role, SUBPROCESSOR_ROLES)) errors.role = `Role must be one of ${SUBPROCESSOR_ROLES.join(', ')}.`;
  if (!oneOf(m.basis, SUBPROCESSOR_BASES)) errors.basis = `Relationship basis must be one of ${SUBPROCESSOR_BASES.join(', ')}.`;
  const desc = text(m.basisDescription, TEXT_LIMITS.basisDescription, 'Basis description'); if (desc.error) errors.basisDescription = desc.error;
  if (!oneOf(m.provenanceType, DECLARABLE_PROVENANCE)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  if (!oneOf(m.declarationStatus, RECORD_STATUSES)) errors.declarationStatus = `Status must be one of ${RECORD_STATUSES.join(', ')}.`;
  const screened = screen({ basisDescription: desc.value }, errors); if (screened) error = screened;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: /** @type {const} */ (true), value: { role: /** @type {string} */ (m.role), basis: /** @type {string} */ (m.basis), basisDescription: /** @type {string} */ (desc.value), provenanceType: /** @type {string} */ (m.provenanceType),
    declarationStatus: /** @type {string} */ (m.declarationStatus) } };
}

// ---- assessments ------------------------------------------------------------------------------------------------
const ASSESSMENT_CONTENT_FIELDS = Object.freeze(['questionnaireVersion', 'assessmentDate', 'declaredAssessor', 'answers', 'controls', 'evidenceLinks', 'findings', 'reviewDisposition', 'dispositionNote', 'nextReassessmentDate']);
/**
 * @typedef {{ questionId: string, response: string, rationale: string | null, evidenceIds: string[] }} Answer
 * @typedef {{ controlId: string, status: string, note: string | null, evidenceIds: string[] }} ControlDeclaration
 * @typedef {{ evidenceId: string, linkReason: string, declaredIssuedOn: string | null, declaredExpiresOn: string | null }} EvidenceLink
 * @typedef {{ questionnaireVersion: string, assessmentDate: string, declaredAssessor: string, answers: Answer[], controls: ControlDeclaration[], evidenceLinks: EvidenceLink[], findings: string[],
 *   reviewDisposition: string, dispositionNote: string | null, nextReassessmentDate: string | null }} AssessmentContent
 */
/** @param {unknown} v @param {string} field @param {Record<string, string>} errors @returns {string[]} */
function evidenceIdList(v, field, errors) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > TPR_LIMITS.evidenceIdsPerItemMax || !v.every((x) => typeof x === 'string' && EVIDENCE_ID_PATTERN.test(x))) { errors[field] = `Evidence references must be a list of at most ${TPR_LIMITS.evidenceIdsPerItemMax} evidence identifiers (EVD-…).`; return []; }
  if (new Set(v).size !== v.length) { errors[field] = 'Evidence references must be distinct.'; return []; }
  return /** @type {string[]} */ ([...v]).sort();
}
/**
 * Validate the full content of one assessment revision. Answers / controls not supplied are recorded as NOT_EVALUATED
 * ("missing") by the domain, never as a favourable response.
 * @param {Record<string, unknown>} b
 * @returns {{ ok: true, value: AssessmentContent } | { ok: false, error: TprError, fieldErrors: Record<string, string> }}
 */
export function validateAssessmentContent(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = /** @type {TprError} */ (E.INVALID_INPUT);
  if (b.questionnaireVersion !== QUESTIONNAIRE_VERSION) return invalid({ questionnaireVersion: `Use the current questionnaire version ${QUESTIONNAIRE_VERSION}.` }, E.QUESTIONNAIRE_VERSION_NOT_CURRENT);
  if (!isCalendarDate(b.assessmentDate)) errors.assessmentDate = 'Assessment date must be a calendar date YYYY-MM-DD (2000–2100).';
  const assessor = text(b.declaredAssessor, TEXT_LIMITS.assessor, 'Declared assessor'); if (assessor.error) errors.declaredAssessor = assessor.error;
  /** @type {Answer[]} */
  const answers = [];
  /** @type {Record<string, string | null | undefined>} */
  const screenFields = { declaredAssessor: assessor.value };
  if (b.answers !== undefined && (!Array.isArray(b.answers) || b.answers.length > QUESTION_IDS.length)) errors.answers = `Answers must be a list of at most ${QUESTION_IDS.length} entries.`;
  else for (const [i, a] of (/** @type {unknown[]} */ (b.answers ?? [])).entries()) {
    if (!isObj(a)) { errors[`answers[${i}]`] = 'Each answer must be an object.'; continue; }
    const x = /** @type {Record<string, unknown>} */ (a);
    const r = refuseUnknown(x, ['questionId', 'response', 'rationale', 'evidenceIds']); if (r) return invalid(r.errors, r.error);
    if (!oneOf(x.questionId, QUESTION_IDS)) { errors[`answers[${i}].questionId`] = `Unknown question for questionnaire ${QUESTIONNAIRE_VERSION}.`; continue; }
    if (answers.some((y) => y.questionId === x.questionId)) { errors[`answers[${i}].questionId`] = `Question ${x.questionId} is answered twice.`; continue; }
    if (!oneOf(x.response, RESPONSES)) { errors[`answers.${x.questionId}`] = `Response must be one of ${RESPONSES.join(', ')}.`; continue; }
    const needs = RATIONALE_RESPONSES.includes(/** @type {string} */ (x.response));
    const rat = needs ? text(x.rationale, TEXT_LIMITS.rationale, `Rationale for ${x.questionId}`) : optionalText(x.rationale, TEXT_LIMITS.rationale, `Rationale for ${x.questionId}`);
    if (rat.error) errors[`answers.${x.questionId}.rationale`] = needs ? `${x.response} needs an explanatory rationale (${TEXT_LIMITS.rationale.min}–${TEXT_LIMITS.rationale.max} characters).` : rat.error;
    const ids = evidenceIdList(x.evidenceIds, `answers.${x.questionId}.evidenceIds`, errors);
    if (ids.length && ['NOT_EVALUATED', 'NOT_APPLICABLE_DECLARED'].includes(/** @type {string} */ (x.response))) errors[`answers.${x.questionId}.evidenceIds`] = 'Evidence cannot support a NOT_EVALUATED or NOT_APPLICABLE_DECLARED response.';
    screenFields[`answers.${x.questionId}.rationale`] = rat.value;
    answers.push({ questionId: /** @type {string} */ (x.questionId), response: /** @type {string} */ (x.response), rationale: rat.value ?? null, evidenceIds: ids });
  }
  /** @type {ControlDeclaration[]} */
  const controls = [];
  if (b.controls !== undefined && (!Array.isArray(b.controls) || b.controls.length > CONTROL_IDS.length)) errors.controls = `Controls must be a list of at most ${CONTROL_IDS.length} entries.`;
  else for (const [i, ct] of (/** @type {unknown[]} */ (b.controls ?? [])).entries()) {
    if (!isObj(ct)) { errors[`controls[${i}]`] = 'Each control declaration must be an object.'; continue; }
    const x = /** @type {Record<string, unknown>} */ (ct);
    const r = refuseUnknown(x, ['controlId', 'status', 'note', 'evidenceIds']); if (r) return invalid(r.errors, r.error);
    if (!oneOf(x.controlId, CONTROL_IDS)) { errors[`controls[${i}].controlId`] = `Unknown control for catalog ${CONTROL_CATALOG_VERSION}.`; continue; }
    if (controls.some((y) => y.controlId === x.controlId)) { errors[`controls[${i}].controlId`] = `Control ${x.controlId} is declared twice.`; continue; }
    if (!oneOf(x.status, CONTROL_STATUSES)) { errors[`controls.${x.controlId}`] = `Control status must be one of ${CONTROL_STATUSES.join(', ')}.`; continue; }
    const needs = x.status === 'EXCEPTION_RECORDED' || x.status === 'NOT_APPLICABLE_DECLARED';
    const note = needs ? text(x.note, TEXT_LIMITS.note, `Note for ${x.controlId}`) : optionalText(x.note, TEXT_LIMITS.note, `Note for ${x.controlId}`);
    if (note.error) errors[`controls.${x.controlId}.note`] = needs ? `${x.status} needs a documented note (${TEXT_LIMITS.note.min}–${TEXT_LIMITS.note.max} characters).` : note.error;
    const ids = evidenceIdList(x.evidenceIds, `controls.${x.controlId}.evidenceIds`, errors);
    if (ids.length && x.status !== 'DOCUMENTED_DECLARATION') errors[`controls.${x.controlId}.evidenceIds`] = 'Evidence can only be referenced for a DOCUMENTED_DECLARATION.';
    screenFields[`controls.${x.controlId}.note`] = note.value;
    controls.push({ controlId: /** @type {string} */ (x.controlId), status: /** @type {string} */ (x.status), note: note.value ?? null, evidenceIds: ids });
  }
  /** @type {EvidenceLink[]} */
  const links = [];
  if (b.evidenceLinks !== undefined && (!Array.isArray(b.evidenceLinks) || b.evidenceLinks.length > TPR_LIMITS.evidenceLinksMax)) errors.evidenceLinks = `Evidence links must be a list of at most ${TPR_LIMITS.evidenceLinksMax} entries.`;
  else for (const [i, l] of (/** @type {unknown[]} */ (b.evidenceLinks ?? [])).entries()) {
    if (!isObj(l)) { errors[`evidenceLinks[${i}]`] = 'Each evidence link must be an object.'; continue; }
    const x = /** @type {Record<string, unknown>} */ (l);
    const r = refuseUnknown(x, ['evidenceId', 'linkReason', 'declaredIssuedOn', 'declaredExpiresOn']); if (r) return invalid(r.errors, r.error);
    if (!(typeof x.evidenceId === 'string' && EVIDENCE_ID_PATTERN.test(x.evidenceId))) { errors[`evidenceLinks[${i}].evidenceId`] = 'Evidence identifier (EVD-…) is required.'; continue; }
    if (links.some((y) => y.evidenceId === x.evidenceId)) { errors[`evidenceLinks[${i}].evidenceId`] = `Evidence ${x.evidenceId} is linked twice.`; continue; }
    const reason = text(x.linkReason, TEXT_LIMITS.linkReason, 'Link reason'); if (reason.error) errors[`evidenceLinks.${x.evidenceId}.linkReason`] = reason.error;
    const issued = optionalDate(x.declaredIssuedOn, 'Declared issue date'); if (issued.error) errors[`evidenceLinks.${x.evidenceId}.declaredIssuedOn`] = issued.error;
    const expires = optionalDate(x.declaredExpiresOn, 'Declared expiry date'); if (expires.error) errors[`evidenceLinks.${x.evidenceId}.declaredExpiresOn`] = expires.error;
    if (issued.value && expires.value && expires.value < issued.value) errors[`evidenceLinks.${x.evidenceId}.declaredExpiresOn`] = 'The declared expiry date is before the declared issue date.';
    screenFields[`evidenceLinks.${x.evidenceId}.linkReason`] = reason.value;
    links.push({ evidenceId: /** @type {string} */ (x.evidenceId), linkReason: /** @type {string} */ (reason.value), declaredIssuedOn: issued.value ?? null, declaredExpiresOn: expires.value ?? null });
  }
  // Every evidence id referenced by an answer or a control must have a link (with its reason), and every link must be used.
  const referenced = new Set([...answers.flatMap((a) => a.evidenceIds), ...controls.flatMap((x) => x.evidenceIds)]);
  const linked = new Set(links.map((l) => l.evidenceId));
  for (const id of referenced) if (!linked.has(id)) errors[`evidenceLinks.${id}`] = `Evidence ${id} is referenced but has no evidence link recording why it was linked.`;
  for (const id of linked) if (!referenced.has(id)) errors[`evidenceLinks.${id}`] = `Evidence ${id} is linked but not referenced by any answer or control.`;
  /** @type {string[]} */
  const findings = [];
  if (b.findings !== undefined && (!Array.isArray(b.findings) || b.findings.length > TPR_LIMITS.findingsMax)) errors.findings = `Findings must be a list of at most ${TPR_LIMITS.findingsMax} entries.`;
  else for (const [i, f] of (/** @type {unknown[]} */ (b.findings ?? [])).entries()) { const t = text(f, TEXT_LIMITS.finding, `Finding ${i + 1}`); if (t.error) errors[`findings[${i}]`] = t.error; else { findings.push(/** @type {string} */ (t.value)); screenFields[`findings[${i}]`] = t.value; } }
  const disp = b.reviewDisposition === undefined ? 'NOT_REVIEWED' : b.reviewDisposition;
  if (!oneOf(disp, DISPOSITIONS)) errors.reviewDisposition = `Review disposition must be one of ${DISPOSITIONS.join(', ')} (local notes — none of them approves a supplier).`;
  const dnote = disp !== 'NOT_REVIEWED' ? text(b.dispositionNote, TEXT_LIMITS.rationale, 'Disposition note') : optionalText(b.dispositionNote, TEXT_LIMITS.rationale, 'Disposition note');
  if (dnote.error) errors.dispositionNote = disp !== 'NOT_REVIEWED' ? 'A recorded review disposition needs a disposition note.' : dnote.error;
  screenFields.dispositionNote = dnote.value;
  const next = optionalDate(b.nextReassessmentDate, 'Next reassessment date'); if (next.error) errors.nextReassessmentDate = next.error;
  if (next.value && isCalendarDate(b.assessmentDate) && next.value < /** @type {string} */ (b.assessmentDate)) errors.nextReassessmentDate = 'The next reassessment date cannot be before the assessment date.';
  const screened = screen(screenFields, errors); if (screened) error = screened;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { questionnaireVersion: QUESTIONNAIRE_VERSION, assessmentDate: /** @type {string} */ (b.assessmentDate), declaredAssessor: /** @type {string} */ (assessor.value),
    answers: answers.sort((x, y) => QUESTION_IDS.indexOf(x.questionId) - QUESTION_IDS.indexOf(y.questionId)), controls: controls.sort((x, y) => CONTROL_IDS.indexOf(x.controlId) - CONTROL_IDS.indexOf(y.controlId)),
    evidenceLinks: links.sort((x, y) => (x.evidenceId < y.evidenceId ? -1 : 1)), findings, reviewDisposition: /** @type {string} */ (disp), dispositionNote: dnote.value ?? null, nextReassessmentDate: next.value ?? null } };
}
/** POST …/assessments { dependencyId, …content, submissionKey } @param {unknown} body */
export function validateRecordAssessmentRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...ASSESSMENT_CONTENT_FIELDS, 'dependencyId', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!(typeof b.dependencyId === 'string' && ID_PATTERNS.dependency.test(b.dependencyId))) errors.dependencyId = 'Dependency identifier (TPD-…) is required.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const v = validateAssessmentContent(b);
  if (!v.ok) return invalid({ ...v.fieldErrors, ...errors }, v.error);
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { dependencyId: /** @type {string} */ (b.dependencyId), content: v.value, submissionKey: /** @type {string} */ (s.value) } };
}
/** POST …/assessments/{id}/revisions { …content, expectedRevision, revisionReason, submissionKey } @param {unknown} body */
export function validateReviseAssessmentRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...ASSESSMENT_CONTENT_FIELDS, 'expectedRevision', 'revisionReason', 'materialChange', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!intIn(b.expectedRevision, 1, 1_000_000)) errors.expectedRevision = 'Expected revision must be a positive integer.';
  const reason = text(b.revisionReason, TEXT_LIMITS.changeReason, 'Revision reason'); if (reason.error) errors.revisionReason = reason.error;
  if (b.materialChange !== undefined && typeof b.materialChange !== 'boolean') errors.materialChange = 'Material change must be true or false.';
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  const v = validateAssessmentContent(b);
  if (!v.ok) return invalid({ ...v.fieldErrors, ...errors }, v.error);
  const screened = screen({ revisionReason: reason.value }, errors);
  if (Object.keys(errors).length) return invalid(errors, screened ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { content: v.value, expectedRevision: /** @type {number} */ (b.expectedRevision), revisionReason: /** @type {string} */ (reason.value), materialChange: b.materialChange === true,
    submissionKey: /** @type {string} */ (s.value) } };
}

// ---- queries ------------------------------------------------------------------------------------------------------
/** GET …/export?format=json|csv @param {URLSearchParams} params */
export function validateExportQuery(params) {
  for (const k of params.keys()) if (k !== 'format') return invalid({ query: `Unsupported query parameter: ${k}.` });
  const f = params.get('format') ?? 'json';
  if (!['json', 'csv'].includes(f)) return invalid({ format: 'Format must be json or csv.' });
  return { ok: /** @type {const} */ (true), value: { format: /** @type {'json' | 'csv'} */ (f) } };
}
/** GET …/third-party-suppliers?classification=&relationshipStatus=&q= @param {URLSearchParams} params */
export function validateSupplierListQuery(params) {
  /** @type {Record<string, string>} */
  const errors = {};
  for (const k of params.keys()) if (!['classification', 'relationshipStatus', 'q'].includes(k)) return invalid({ query: `Unsupported query parameter: ${k}.` });
  const cl = params.get('classification'), st = params.get('relationshipStatus'), qq = params.get('q');
  if (cl !== null && !SUPPLIER_CLASSIFICATIONS.includes(cl)) errors.classification = 'Unknown classification.';
  if (st !== null && !SUPPLIER_STATUSES.includes(st)) errors.relationshipStatus = 'Unknown relationship status.';
  if (qq !== null && (qq.length > 80 || FORBIDDEN_CHARS.test(qq))) errors.q = 'Search text must be at most 80 plain characters.';
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { classification: cl, relationshipStatus: st, q: qq ? normalizeName(qq) : null } };
}

// ---- ids ----------------------------------------------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
export const generateId = Object.freeze({
  supplier: (/** @type {() => string} */ g) => makeId('TPS', g), offering: (/** @type {() => string} */ g) => makeId('TPO', g), dependency: (/** @type {() => string} */ g) => makeId('TPD', g),
  assessment: (/** @type {() => string} */ g) => makeId('TPA', g), subprocessor: (/** @type {() => string} */ g) => makeId('TPX', g),
});

export const METHODS = Object.freeze({
  methodVersion: TPR_METHOD_VERSION, exposureCalculationVersion: EXPOSURE_CALCULATION_VERSION, concentrationVersion: CONCENTRATION_VERSION, impactVersion: IMPACT_VERSION, questionnaireVersion: QUESTIONNAIRE_VERSION,
  controlCatalogVersion: CONTROL_CATALOG_VERSION,
  deduplication: 'Supplier and offering names are compared after Unicode NFKC normalization, lower-casing and whitespace collapsing only. Punctuation and legal-form words are kept, so similar names are never merged; declared aliases are recorded but never used to merge.',
  questionUncertainty: 'Per dimension: applicable = questions of the dimension whose response is not NOT_APPLICABLE_DECLARED. Missing answers count as NOT_EVALUATED. If applicable = 0 → NOT_DETERMINED (all not applicable). If 2 × NOT_EVALUATED > applicable → NOT_DETERMINED (insufficient responses). uncertain = NO_REPORTED + PARTIALLY_REPORTED + UNKNOWN + NOT_EVALUATED + YES_REPORTED answers whose required evidence is not linked and available. 2 × uncertain ≥ applicable → HIGH; uncertain > 0 → ELEVATED; otherwise LOW.',
  contractualGaps: 'applicable = 13 catalog controls whose status is not NOT_APPLICABLE_DECLARED (undeclared controls count as NOT_EVALUATED). If applicable = 0 → NOT_DETERMINED. If 2 × NOT_EVALUATED > applicable → NOT_DETERMINED. gaps = NOT_DOCUMENTED + EXCEPTION_RECORDED + NOT_EVALUATED + DOCUMENTED_DECLARATION without an available evidence reference. 2 × gaps ≥ applicable → HIGH; gaps > 0 → ELEVATED; otherwise LOW.',
  dataSensitivity: 'From the declared data-use context: SENSITIVE_PERSONAL_DATA_DECLARED → HIGH; PERSONAL_DATA_DECLARED or CONFIDENTIAL_BUSINESS_DATA → ELEVATED; NO_CUSTOMER_DATA_DECLARED, SYNTHETIC_DATA_ONLY or INTERNAL_NON_PERSONAL_DATA → LOW; NOT_DETERMINED → NOT_DETERMINED.',
  dependencyCriticality: 'From declared materiality and requirement: CRITICAL, or HIGH and MANDATORY → HIGH; HIGH (optional) or MODERATE → ELEVATED; LOW → LOW; NOT_ASSESSED → NOT_DETERMINED.',
  operationalContinuity: 'OPTIONAL → LOW; MANDATORY with ALTERNATIVE_DECLARED → ELEVATED; MANDATORY with NO_ALTERNATIVE_DECLARED → HIGH; MANDATORY with alternative NOT_EVALUATED → NOT_DETERMINED.',
  exitPortability: 'Inputs: TPC-EXIT control status and the declared alternative provider. Unfavourable = TPC-EXIT NOT_DOCUMENTED / EXCEPTION_RECORDED, or NO_ALTERNATIVE_DECLARED. Two unfavourable → HIGH; one → ELEVATED; none and both known favourable (TPC-EXIT DOCUMENTED_DECLARATION or NOT_APPLICABLE_DECLARED, and ALTERNATIVE_DECLARED) → LOW; otherwise NOT_DETERMINED.',
  completeness: 'Recorded responses (any response other than NOT_EVALUATED; missing answers are NOT_EVALUATED) / questions of the pinned questionnaire version. 1 → COMPLETE_RECORDED; ≥ 0.5 → PARTIAL; otherwise INSUFFICIENT. UNKNOWN counts as a recorded response and is reported separately.',
  concentration: 'Counts of ACTIVE dependencies of registered AI systems that are not RETIRED, by supplier, offering and DECLARED provider group only (no corporate grouping is inferred). Retired dependencies, retired systems and retired suppliers are reported separately, never counted. Each indicator states its numerator and denominator. A count is a recorded concentration indicator, not a prediction of failure.',
  impact: 'Potentially affected systems = systems with an ACTIVE dependency on an offering of the supplier (direct), plus systems depending on suppliers that DECLARE the supplier as an ACTIVE subprocessor (indirect, bounded breadth-first depth 3, cycle-safe). Linked QW21 lineage components contribute their recorded downstream dependents. No outage is predicted.',
  reassessment: 'An assessment is CURRENT_RECORDED unless its latest revision has a next reassessment date before today (UTC) → REASSESSMENT_DUE, or the dependency / offering / supplier revision differs from the pinned one → CONTEXT_CHANGED, or no next reassessment date is declared → REASSESSMENT_DATE_NOT_DECLARED.',
});

/** Enumerations, limits and the current questionnaire / control catalog for clients (read-only). */
export const TPR_SETTINGS = Object.freeze({
  supplierClassifications: SUPPLIER_CLASSIFICATIONS, supplierStatuses: SUPPLIER_STATUSES, criticalityLevels: CRITICALITY_LEVELS, subprocessorDisclosures: SUBPROCESSOR_DISCLOSURES,
  declarableProvenance: DECLARABLE_PROVENANCE, offeringTypes: OFFERING_TYPES, deploymentModels: DEPLOYMENT_MODELS, dataProcessingRoles: DATA_PROCESSING_ROLES, offeringStatuses: OFFERING_STATUSES,
  dependencyRoles: DEPENDENCY_ROLES, requirements: REQUIREMENTS, dataUseContexts: DATA_USE_CONTEXTS, alternativeProviderStates: ALTERNATIVE_PROVIDER_STATES, recordStatuses: RECORD_STATUSES,
  responses: RESPONSES, rationaleResponses: RATIONALE_RESPONSES, controlStatuses: CONTROL_STATUSES, dispositions: DISPOSITIONS, subprocessorRoles: SUBPROCESSOR_ROLES, subprocessorBases: SUBPROCESSOR_BASES,
  exposureLevels: EXPOSURE_LEVELS, completenessLevels: COMPLETENESS_LEVELS, assessmentCurrency: ASSESSMENT_CURRENCY, evidenceLinkStates: EVIDENCE_LINK_STATES,
  questionnaire: QUESTIONNAIRE, controlCatalog: CONTROL_CATALOG, limits: TPR_LIMITS, textLimits: TEXT_LIMITS, maxRequestBytes: TPR_MAX_REQUEST_BYTES,
});
