/**
 * QUICKWIN-21 — enterprise AI lineage, dependency traceability and AI Bill of Materials (AI-BOM) contract.
 *
 * Lineage is a TRACEABILITY capability over records already stored by PRASASTEK AI (QW10–QW20) plus explicitly
 * user-registered components and relationships. It is never an authorization mechanism:
 *   - discovered relationships are derived only from identifiers explicitly stored in source records (foreign keys and
 *     pinned revisions) — never from names, descriptions, similarity or model behaviour;
 *   - a RESOLVED_INTERNAL_RECORD state means the identifier exists in the expected application table for the same
 *     registered system — not that real infrastructure exists or operates;
 *   - user-registered components and relationships stay declarations (USER_DECLARED / IMPORTED_UNVERIFIED); a request
 *     can never claim INTERNAL_RECORD_REFERENCE provenance, a resolved state, a verification, an attestation, a digest,
 *     a licence or a compliance conclusion;
 *   - an AI-BOM snapshot is a documented inventory of recorded information, not proof of complete supply-chain
 *     visibility, and is not validated against any external SBOM / AI-BOM standard.
 * It never changes a risk decision, control mapping, evidence record, review, monitoring result, evaluation or
 * authorization (which stays UNKNOWN).
 */
import { FORBIDDEN_CHARS, normalizeText } from './systemRegistrationContract.mjs';
import { looksLikeCredential } from './agentRuntimeContract.mjs';

export const METHOD_VERSION = 'ai-lineage-bom-v1';
export const BOM_SCHEMA_VERSION = 'prasastek.ai-bom/1';
export const EXPORT_SCHEMA_VERSION = 'prasastek.ai-bom-export/1';
export const TRAVERSAL_VERSION = 'lineage-traversal-v1';
export const METRICS_VERSION = 'traceability-metrics-v1';
export const COMPARISON_VERSION = 'ai-bom-comparison-v1';

export const COMPONENT_CATEGORIES = Object.freeze([
  'AI_SYSTEM', 'MODEL_CONFIGURATION', 'DATASET', 'RAG_KNOWLEDGE_SOURCE', 'KNOWLEDGE_DOCUMENT', 'KNOWLEDGE_SNAPSHOT', 'PROMPT_TEMPLATE', 'PROMPT_REVISION',
  'EVALUATION_CONFIGURATION', 'EVALUATION_RESULT', 'AGENT_CONFIGURATION', 'AGENT_INSTRUCTION_REVISION', 'TOOL_CAPABILITY', 'AGENT_POLICY', 'EXECUTION_RUN',
  'GOVERNANCE_CONTROL', 'GOVERNANCE_EVIDENCE', 'GOVERNANCE_REVIEW', 'EXTERNAL_DECLARED_DEPENDENCY',
]);
/** AI-BOM section B (technical AI components). */
export const TECHNICAL_CATEGORIES = Object.freeze(['MODEL_CONFIGURATION', 'DATASET', 'RAG_KNOWLEDGE_SOURCE', 'KNOWLEDGE_DOCUMENT', 'KNOWLEDGE_SNAPSHOT', 'PROMPT_TEMPLATE', 'PROMPT_REVISION',
  'AGENT_CONFIGURATION', 'AGENT_INSTRUCTION_REVISION', 'TOOL_CAPABILITY', 'AGENT_POLICY', 'EXTERNAL_DECLARED_DEPENDENCY']);
/** AI-BOM section D (governance, monitoring and evaluation references). */
export const GOVERNANCE_CATEGORIES = Object.freeze(['EVALUATION_CONFIGURATION', 'EVALUATION_RESULT', 'EXECUTION_RUN', 'GOVERNANCE_CONTROL', 'GOVERNANCE_EVIDENCE', 'GOVERNANCE_REVIEW']);

export const SOURCE_SUBSYSTEMS = Object.freeze(['AI_SYSTEM_REGISTRY', 'CONTROL_MAPPING', 'EVIDENCE', 'GOVERNANCE_REVIEW', 'RISK_ASSESSMENT', 'DRIFT_MONITORING', 'PERFORMANCE_MONITORING',
  'LLM_RAG_GOVERNANCE', 'AGENT_RUNTIME', 'AI_LINEAGE_REGISTRY']);
/** Subsystems stored in the registry database (read inside one transaction; also read by lineage monitoring). */
export const REGISTRY_SUBSYSTEMS = Object.freeze(['AI_SYSTEM_REGISTRY', 'CONTROL_MAPPING', 'EVIDENCE', 'GOVERNANCE_REVIEW', 'DRIFT_MONITORING', 'PERFORMANCE_MONITORING', 'LLM_RAG_GOVERNANCE',
  'AGENT_RUNTIME', 'AI_LINEAGE_REGISTRY']);

export const REFERENCE_STATES = Object.freeze(['RESOLVED_INTERNAL_RECORD', 'DECLARED_EXTERNAL_RECORD', 'UNRESOLVED_REFERENCE', 'SOURCE_UNAVAILABLE', 'INVALID_REFERENCE', 'NOT_EVALUATED']);
export const PROVENANCE_TYPES = Object.freeze(['INTERNAL_RECORD_REFERENCE', 'USER_DECLARED', 'IMPORTED_UNVERIFIED']);
export const DECLARABLE_PROVENANCE = Object.freeze(['USER_DECLARED', 'IMPORTED_UNVERIFIED']);
export const REFERENCE_KINDS = Object.freeze(['EXTERNAL_DECLARED', 'INTERNAL_REFERENCE']);
export const RECORD_STATUSES = Object.freeze(['ACTIVE', 'RETIRED_RECORDED']);
export const COMPONENT_ORIGINS = Object.freeze(['DISCOVERED', 'USER_REGISTERED', 'REFERENCED_PLACEHOLDER']);
export const SOURCE_AVAILABILITY = Object.freeze(['AVAILABLE', 'UNAVAILABLE', 'TRUNCATED']);
export const COMPLETENESS = Object.freeze(['COMPLETE', 'INCOMPLETE']);
export const DIRECTIONS = Object.freeze(['UPSTREAM', 'DOWNSTREAM']);
export const INCOMPLETE_REASONS = Object.freeze(['DEPTH_LIMIT_REACHED', 'NODE_LIMIT_REACHED', 'EDGE_LIMIT_REACHED', 'SOURCE_UNAVAILABLE', 'INVENTORY_TRUNCATED']);
export const RELATIONSHIP_EVENT_TYPES = Object.freeze(['DECLARED', 'REVISED', 'RETIRED']);

/**
 * Relationship types. Every edge points from the DEPENDENT record to the record it uses / references: following edges
 * gives upstream lineage, following them backwards gives downstream lineage (potential impact).
 */
export const RELATIONSHIP_TYPES = Object.freeze(['DEPENDS_ON', 'USES_MODEL', 'USES_DATA_SOURCE', 'USES_PROMPT', 'RETRIEVES_FROM', 'CONTAINS', 'HAS_VERSION', 'EVALUATED_BY', 'PRODUCES_EVALUATION',
  'GOVERNED_BY', 'SUPPORTED_BY_EVIDENCE', 'DECLARES_TOOL', 'INVOKES_TOOL', 'DELEGATES_TO', 'REFERENCES_COMPONENT', 'DECLARED_EXTERNAL_DEPENDENCY']);
/** Structural relationships derived from stored records only — they cannot be declared by a user. */
export const DISCOVERY_ONLY_TYPES = Object.freeze(['CONTAINS', 'PRODUCES_EVALUATION', 'REFERENCES_COMPONENT', 'DECLARES_TOOL']);
/** The only type that may target ANOTHER registered AI system (system-level declared dependency). */
export const CROSS_SYSTEM_TYPES = Object.freeze(['DEPENDS_ON']);
/** Declared types for which a cycle is permitted (and reported); every other declared type refuses a cycle. */
export const CYCLE_TOLERANT_TYPES = Object.freeze(['DELEGATES_TO']);
const ANY = null;
/** Source / target category compatibility of DECLARED relationships (null = any category). */
export const TYPE_RULES = Object.freeze({
  DEPENDS_ON: Object.freeze({ source: ANY, target: ANY }),
  USES_MODEL: Object.freeze({ source: ['AI_SYSTEM', 'AGENT_CONFIGURATION', 'MODEL_CONFIGURATION', 'EXTERNAL_DECLARED_DEPENDENCY'], target: ['MODEL_CONFIGURATION'] }),
  USES_DATA_SOURCE: Object.freeze({ source: ['AI_SYSTEM', 'MODEL_CONFIGURATION', 'EVALUATION_CONFIGURATION', 'AGENT_CONFIGURATION', 'EXTERNAL_DECLARED_DEPENDENCY'], target: ['DATASET', 'RAG_KNOWLEDGE_SOURCE', 'KNOWLEDGE_SNAPSHOT', 'KNOWLEDGE_DOCUMENT'] }),
  USES_PROMPT: Object.freeze({ source: ['AI_SYSTEM', 'MODEL_CONFIGURATION', 'AGENT_CONFIGURATION'], target: ['PROMPT_TEMPLATE', 'PROMPT_REVISION'] }),
  RETRIEVES_FROM: Object.freeze({ source: ['AI_SYSTEM', 'MODEL_CONFIGURATION', 'AGENT_CONFIGURATION', 'EVALUATION_CONFIGURATION'], target: ['RAG_KNOWLEDGE_SOURCE', 'KNOWLEDGE_SNAPSHOT', 'KNOWLEDGE_DOCUMENT', 'DATASET'] }),
  HAS_VERSION: Object.freeze({ source: ANY, target: ANY, sameCategory: true }),
  EVALUATED_BY: Object.freeze({ source: ANY, target: ['EVALUATION_CONFIGURATION', 'EVALUATION_RESULT', 'GOVERNANCE_REVIEW'] }),
  GOVERNED_BY: Object.freeze({ source: ANY, target: ['GOVERNANCE_CONTROL', 'AGENT_POLICY'] }),
  SUPPORTED_BY_EVIDENCE: Object.freeze({ source: ANY, target: ['GOVERNANCE_EVIDENCE'] }),
  INVOKES_TOOL: Object.freeze({ source: ['AI_SYSTEM', 'AGENT_CONFIGURATION', 'EXTERNAL_DECLARED_DEPENDENCY'], target: ['TOOL_CAPABILITY'] }),
  DELEGATES_TO: Object.freeze({ source: ['AGENT_CONFIGURATION'], target: ['AGENT_CONFIGURATION'] }),
  DECLARED_EXTERNAL_DEPENDENCY: Object.freeze({ source: ANY, target: ANY, externalTargetOnly: true }),
});

/**
 * Internal application identifiers a user-registered INTERNAL_REFERENCE component may point at (registry database only).
 * The prefix decides the subsystem, the category and the table that resolves it.
 */
export const INTERNAL_REFERENCE_PREFIXES = Object.freeze({
  CMP: Object.freeze({ subsystem: 'CONTROL_MAPPING', category: 'GOVERNANCE_CONTROL', table: 'governance_control_mappings', column: 'mapping_id' }),
  EVD: Object.freeze({ subsystem: 'EVIDENCE', category: 'GOVERNANCE_EVIDENCE', table: 'evidence_records', column: 'evidence_id' }),
  GRV: Object.freeze({ subsystem: 'GOVERNANCE_REVIEW', category: 'GOVERNANCE_REVIEW', table: 'governance_reviews', column: 'review_id' }),
  DMC: Object.freeze({ subsystem: 'DRIFT_MONITORING', category: 'MODEL_CONFIGURATION', table: 'drift_monitoring_configurations', column: 'configuration_id' }),
  DMB: Object.freeze({ subsystem: 'DRIFT_MONITORING', category: 'DATASET', table: 'drift_reference_baselines', column: 'baseline_id' }),
  DME: Object.freeze({ subsystem: 'DRIFT_MONITORING', category: 'EVALUATION_RESULT', table: 'drift_monitoring_windows', column: 'evaluation_id' }),
  PMC: Object.freeze({ subsystem: 'PERFORMANCE_MONITORING', category: 'MODEL_CONFIGURATION', table: 'performance_monitoring_configurations', column: 'configuration_id' }),
  PMR: Object.freeze({ subsystem: 'PERFORMANCE_MONITORING', category: 'DATASET', table: 'performance_references', column: 'reference_id' }),
  PME: Object.freeze({ subsystem: 'PERFORMANCE_MONITORING', category: 'EVALUATION_RESULT', table: 'performance_evaluation_windows', column: 'evaluation_id' }),
  LRC: Object.freeze({ subsystem: 'LLM_RAG_GOVERNANCE', category: 'MODEL_CONFIGURATION', table: 'llm_rag_configurations', column: 'configuration_id' }),
  LPT: Object.freeze({ subsystem: 'LLM_RAG_GOVERNANCE', category: 'PROMPT_TEMPLATE', table: 'llm_rag_prompt_templates', column: 'prompt_template_id' }),
  LKS: Object.freeze({ subsystem: 'LLM_RAG_GOVERNANCE', category: 'RAG_KNOWLEDGE_SOURCE', table: 'llm_rag_knowledge_sources', column: 'knowledge_source_id' }),
  LKD: Object.freeze({ subsystem: 'LLM_RAG_GOVERNANCE', category: 'KNOWLEDGE_DOCUMENT', table: 'llm_rag_documents', column: 'document_id' }),
  LKN: Object.freeze({ subsystem: 'LLM_RAG_GOVERNANCE', category: 'KNOWLEDGE_SNAPSHOT', table: 'llm_rag_snapshots', column: 'snapshot_id' }),
  LES: Object.freeze({ subsystem: 'LLM_RAG_GOVERNANCE', category: 'EVALUATION_CONFIGURATION', table: 'llm_rag_suites', column: 'suite_id' }),
  LEV: Object.freeze({ subsystem: 'LLM_RAG_GOVERNANCE', category: 'EVALUATION_RESULT', table: 'llm_rag_evaluations', column: 'evaluation_id' }),
  AGC: Object.freeze({ subsystem: 'AGENT_RUNTIME', category: 'AGENT_CONFIGURATION', table: 'agent_rt_agents', column: 'agent_id' }),
  ATL: Object.freeze({ subsystem: 'AGENT_RUNTIME', category: 'TOOL_CAPABILITY', table: 'agent_rt_tools', column: 'tool_id' }),
  APL: Object.freeze({ subsystem: 'AGENT_RUNTIME', category: 'AGENT_POLICY', table: 'agent_rt_policies', column: 'policy_id' }),
  ARN: Object.freeze({ subsystem: 'AGENT_RUNTIME', category: 'EXECUTION_RUN', table: 'agent_rt_runs', column: 'run_id' }),
  AEL: Object.freeze({ subsystem: 'AGENT_RUNTIME', category: 'EVALUATION_RESULT', table: 'agent_rt_evaluations', column: 'evaluation_id' }),
});
export const NATIVE_ID_PATTERN = /^([A-Z]{3})-[0-9A-F]{16}$/;
export const SYSTEM_ID_PATTERN = /^AIS-[0-9A-F]{12}$/;
export const COMPONENT_ID_PATTERN = /^LCM-[0-9A-F]{16}$/;
export const RELATIONSHIP_ID_PATTERN = /^LRL-[0-9A-F]{16}$/;
export const SNAPSHOT_ID_PATTERN = /^LBS-[0-9A-F]{16}$/;
/** Component keys: `CATEGORY:nativeId`, `REGISTERED:LCM-…` or a placeholder `CATEGORY:unresolved-key:<key>`. */
export const COMPONENT_KEY_PATTERN = /^[A-Z][A-Z_]{1,39}:[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
/** @param {string} systemId */
export const systemKey = (systemId) => `AI_SYSTEM:${systemId}`;
/** @param {string} componentId */
export const registeredKey = (componentId) => `REGISTERED:${componentId}`;

export const LINEAGE_LIMITS = Object.freeze({
  registeredComponentsPerSystemMax: 200,
  relationshipsPerSystemMax: 500,
  revisionsMax: 100,
  snapshotsPerSystemMax: 200,
  /** Rows read per discovery query; more rows → the subsystem is TRUNCATED and the inventory INCOMPLETE (never silently cut). */
  discoveryRowsMax: 500,
  componentsMax: 3000,
  relationshipsMax: 8000,
  referencedAssessmentsMax: 50,
  traversalDepthDefault: 4,
  traversalDepthMax: 10,
  traversalNodesMax: 300,
  traversalEdgesMax: 900,
  linkedAlertsMax: 200,
  listDefault: 200,
  listMax: 1000,
  exportMaxBytes: 8 * 1024 * 1024,
  attributesMax: 12,
  cycleSearchNodesMax: 5000,
});
/** Whole request body bound (lineage requests are small declarations). */
export const LINEAGE_MAX_REQUEST_BYTES = 64 * 1024;

export const TEXT_LIMITS = Object.freeze({
  displayName: Object.freeze({ min: 2, max: 120 }), description: Object.freeze({ min: 5, max: 600 }), provenanceDescription: Object.freeze({ min: 10, max: 600 }),
  declaredProvider: Object.freeze({ min: 2, max: 100 }), declaredOwner: Object.freeze({ min: 2, max: 100 }), changeReason: Object.freeze({ min: 5, max: 300 }),
  label: Object.freeze({ min: 3, max: 100 }), purpose: Object.freeze({ min: 5, max: 300 }),
});

export const LINEAGE_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  controlStatusEffect: 'NONE',
  evidenceEffect: 'NONE',
  reviewEffect: 'NONE',
  monitoringResultEffect: 'NONE',
  evaluationEffect: 'NONE',
  remediationEffect: 'NONE',
  regulatoryDeterminationEffect: 'NONE',
  infrastructureDiscovery: 'NONE',
  runtimeAttestation: 'NOT_SUPPORTED',
  supplierVerification: 'NOT_SUPPORTED',
  standardCompatibility: 'NOT_VALIDATED',
  actorIdentity: 'UNVERIFIED',
  meaning: 'AI lineage is a traceability view of identifiers stored by PRASASTEK AI and of user declarations. A resolved application record means its identifier exists in the expected application table for this AI system — it does not prove that the corresponding real-world model, dataset, tool or infrastructure exists, is deployed or operates as recorded.',
  declarations: 'User-declared and imported dependencies are declarations: their dependency evidence is not verified, and they are never upgraded to internal-record provenance.',
  bom: 'An AI-BOM snapshot is a documented inventory of recorded components and relationships at generation time. It is not proof of complete supply-chain visibility, is not a certified AI-BOM and is not validated against an external SBOM / AI-BOM standard.',
  impact: 'Impact analysis lists recorded potential dependencies. It does not predict failures, trigger remediation or change risk assessments or governance decisions.',
});
export const LINEAGE_PROVENANCE = Object.freeze({
  label: 'AI Lineage & AI-BOM',
  storage: 'local-sqlite-database',
  durability: 'Registered components, relationships (all revisions and history) and AI-BOM snapshots are written in single transactions to the local SQLite registry database and retained across API restarts. Discovered components are read live from the stored QW10–QW20 records and never copied outside snapshots.',
  limitations: 'Recorded by an unverified local user. No live infrastructure, cloud, package or vendor discovery is performed. Risk assessments are read from the separate assessment-history database before the registry transaction — not one atomic snapshot across both files. SHA-256 digests support content-consistency comparison only — not independent authenticity or tamper-proof storage. Ordinary SQLite history: not tamper-proof or audit-certified.',
});
export const BOM_LIMITATIONS = Object.freeze([
  'Unverified declarations: user-declared and imported dependencies are recorded as stated; their dependency evidence is not verified.',
  'Unsupported source discovery: only records stored by PRASASTEK AI (QW10–QW20) are discovered; no cloud, infrastructure, package, model-registry or vendor discovery is performed.',
  'Missing supplier verification: declared providers, owners and versions are descriptive and were not verified with any supplier.',
  'Missing runtime attestation: no relationship confirms that a component was actually used, deployed or invoked at runtime; recorded execution traces are unverified source claims.',
  'Unsupported compliance conclusions: this inventory is not a regulatory, certification or standard-conformance determination and is not validated against CycloneDX, SPDX or any other AI-BOM / SBOM schema.',
  'Content digest: the SHA-256 of the canonical snapshot content supports consistency comparison only; it does not establish authenticity or tamper-proof storage.',
]);

const ERR = (/** @type {string} */ code, /** @type {number} */ status, /** @type {string} */ message) => Object.freeze({ code: `AI_LINEAGE_${code}`, status, message });
export const LINEAGE_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: ERR('INVALID_INPUT', 400, 'The AI lineage request has invalid or missing fields.'),
  INVALID_SYSTEM_ID: ERR('INVALID_SYSTEM_ID', 400, 'The AI system identifier is not a valid locally registered system identifier.'),
  INVALID_REFERENCE: ERR('INVALID_REFERENCE', 400, 'The source reference is not a valid application identifier for the stated subsystem and category. Invalid references are never stored or resolved.'),
  INVALID_RELATIONSHIP: ERR('INVALID_RELATIONSHIP', 400, 'The relationship type is not compatible with the source and target component categories.'),
  DISCOVERY_ONLY_TYPE: ERR('DISCOVERY_ONLY_TYPE', 400, 'Structural relationships (CONTAINS, PRODUCES_EVALUATION, REFERENCES_COMPONENT, DECLARES_TOOL) are derived from stored records only and cannot be declared.'),
  SELF_REFERENCE: ERR('SELF_REFERENCE', 400, 'A component cannot depend on itself: the source and target of a relationship must differ.'),
  PROVENANCE_NOT_ACCEPTED: ERR('PROVENANCE_NOT_ACCEPTED', 400, 'Internal-record provenance is assigned only by discovery from stored application records. A request can declare USER_DECLARED or IMPORTED_UNVERIFIED provenance only.'),
  VERIFICATION_NOT_ACCEPTED: ERR('VERIFICATION_NOT_ACCEPTED', 400, 'Verification, attestation and authenticated-identity claims cannot be supplied: dependency evidence is not verified in this build.'),
  RESULT_NOT_ACCEPTED: ERR('RESULT_NOT_ACCEPTED', 400, 'Reference states, digests, completeness, metrics, licences, identifiers and server timestamps are calculated by the server and cannot be supplied.'),
  ACTOR_NOT_ACCEPTED: ERR('ACTOR_NOT_ACCEPTED', 400, 'A verified actor identity cannot be supplied: no verified identity exists in this build, so records are unverified.'),
  APPROVAL_NOT_ACCEPTED: ERR('APPROVAL_NOT_ACCEPTED', 400, 'Approval, certification, compliance and authorization fields cannot be supplied: lineage is traceability, never an authorization mechanism.'),
  FETCH_NOT_SUPPORTED: ERR('FETCH_NOT_SUPPORTED', 400, 'File paths, URLs and connectors are not fetched or crawled: components are declared inline as descriptive metadata.'),
  CREDENTIAL_REFUSED: ERR('CREDENTIAL_REFUSED', 400, 'The content looks like a real credential. Synthetic demonstrations must never contain credentials. Nothing was recorded.'),
  REVISION_NOT_SUPPORTED: ERR('REVISION_NOT_SUPPORTED', 400, 'A claimed revision does not exist for this component (or the component has no revisions). Revisions are never invented.'),
  LOCAL_ONLY: ERR('LOCAL_ONLY', 403, 'AI lineage is restricted to local loopback clients in this demonstration (no verified identity exists).'),
  FIXTURE_READ_ONLY: ERR('FIXTURE_READ_ONLY', 403, 'Synthetic fixture systems are read-only; AI lineage is available for locally registered systems only.'),
  NOT_FOUND: ERR('SYSTEM_NOT_FOUND', 404, 'No locally registered AI system has this identifier.'),
  COMPONENT_NOT_FOUND: ERR('COMPONENT_NOT_FOUND', 404, 'No recorded component with this key exists in the AI lineage inventory of this AI system.'),
  RELATIONSHIP_NOT_FOUND: ERR('RELATIONSHIP_NOT_FOUND', 404, 'No declared relationship with this identifier exists for this AI system.'),
  SNAPSHOT_NOT_FOUND: ERR('SNAPSHOT_NOT_FOUND', 404, 'No AI-BOM snapshot with this identifier exists for this AI system.'),
  METHOD_NOT_ALLOWED: ERR('METHOD_NOT_ALLOWED', 405, 'This method is not supported for this resource.'),
  STALE_REVISION: ERR('STALE_REVISION', 409, 'The record changed after you opened it. Review the latest revision before trying again.'),
  CROSS_SYSTEM_REFUSED: ERR('CROSS_SYSTEM_REFUSED', 409, 'The referenced record belongs to another AI system. Records cannot be attached across systems; only an explicit system-level DEPENDS_ON declaration between two registered systems is supported.'),
  UNKNOWN_TARGET_SYSTEM: ERR('UNKNOWN_TARGET_SYSTEM', 409, 'The target AI system is not a locally registered system.'),
  ENDPOINT_NOT_FOUND: ERR('ENDPOINT_NOT_FOUND', 409, 'The source or target component is not in this AI system\'s current lineage inventory. Nothing was recorded.'),
  DUPLICATE_RELATIONSHIP: ERR('DUPLICATE_RELATIONSHIP', 409, 'An active relationship with the same type, source and target is already declared for this AI system.'),
  ALREADY_RECORDED: ERR('ALREADY_RECORDED', 409, 'This relationship is already supported by stored application records (internal-record provenance); a declaration would only duplicate it.'),
  CYCLE_REFUSED: ERR('CYCLE_REFUSED', 409, 'The relationship would create an unsupported dependency cycle. Nothing was recorded.'),
  DUPLICATE: ERR('DUPLICATE', 409, 'A registered component with this name already exists for this AI system.'),
  EVIDENCE_NOT_FOUND: ERR('EVIDENCE_NOT_FOUND', 409, 'The supporting evidence reference must be an evidence record of this AI system.'),
  NO_CHANGE: ERR('NO_CHANGE', 409, 'The requested values equal the current revision; no revision was recorded.'),
  RETIRED_RECORD: ERR('RETIRED_RECORD', 409, 'This record is retired (recorded) and kept read-only.'),
  RETIRED: ERR('SYSTEM_RETIRED', 409, 'Retired AI systems are kept read-only; lineage records cannot be changed.'),
  SUBMISSION_CONFLICT: ERR('SUBMISSION_CONFLICT', 409, 'This submission key was already used for a different request.'),
  CAPACITY: ERR('CAPACITY', 409, 'The demonstration limit for AI lineage records has been reached. Nothing was saved.'),
  INCOMPATIBLE_SNAPSHOTS: ERR('INCOMPATIBLE_SNAPSHOTS', 409, 'The two snapshots cannot be compared: they belong to different systems or use different schema / method versions.'),
  EXPORT_TOO_LARGE: ERR('EXPORT_TOO_LARGE', 413, 'The export is larger than the demonstration limit. Nothing was exported.'),
  REQUEST_TOO_LARGE: ERR('REQUEST_TOO_LARGE', 413, `The request is larger than the demonstration limit (${LINEAGE_MAX_REQUEST_BYTES} bytes). Nothing was recorded.`),
  UNSUPPORTED_MEDIA_TYPE: ERR('UNSUPPORTED_MEDIA_TYPE', 415, 'Requests must be sent as application/json.'),
  UNAVAILABLE: ERR('UNAVAILABLE', 503, 'AI lineage storage is unavailable. Nothing was changed.'),
  WRITE_FAILED: ERR('WRITE_FAILED', 503, 'The AI lineage record could not be durably saved. Nothing was changed.'),
});
const E = LINEAGE_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} LineageError */

// ---- forged-field detection ----------------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'actorVerification', 'actorIdentity', 'identityStatus', 'verifiedActor', 'authenticatedUser'];
const VERIFICATION_KEYS = ['verified', 'verification', 'verificationStatus', 'verifiedBy', 'authenticated', 'attested', 'attestation', 'attestationStatus', 'signature', 'signedBy', 'supplierVerified',
  'runtimeConfirmed', 'productionConfirmed', 'deployed', 'installed', 'observedAtRuntime', 'independentlyVerified'];
const APPROVAL_KEYS = ['approved', 'approval', 'approvalStatus', 'authorized', 'authorization', 'authorizationStatus', 'certified', 'certification', 'compliant', 'compliance', 'complianceStatus',
  'safe', 'secure', 'trusted', 'trustScore', 'riskScore', 'riskApproved', 'regulatoryStatus'];
const RESULT_KEYS = ['referenceState', 'sourceReferenceStatus', 'resolved', 'resolution', 'state', 'status', 'componentId', 'relationshipId', 'snapshotId', 'componentKey', 'relationshipKey', 'revision', 'currentRevision',
  'digest', 'sha256', 'contentSha256', 'hash', 'checksum', 'completeness', 'complete', 'metrics', 'score', 'createdAt', 'updatedAt', 'recordedAt', 'generatedAt', 'systemId', 'license', 'licence', 'licenses',
  'licenseStatus', 'origin', 'snapshotVersion', 'components', 'relationships', 'sources', 'content'];
const FETCH_KEYS = ['url', 'uri', 'href', 'link', 'path', 'filePath', 'file', 'sourceUrl', 'fetch', 'endpoint', 'location', 'connector', 'webhook', 'apiKey', 'credentials', 'secret', 'password', 'token',
  'repository', 'repositoryUrl', 'registryUrl', 'packageUrl', 'crawl', 'scan', 'discoverFrom'];
const EXECUTION_KEYS = ['command', 'script', 'code', 'exec', 'execute', 'eval', 'expression', 'sql', 'query', 'shell', 'invoke', 'callback'];

/** @param {Record<string, unknown>} b @param {readonly string[]} allowed @returns {{ error: LineageError, errors: Record<string, string> } | null} */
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
/** @param {Record<string, string>} errors @param {LineageError} [error] */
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
/** A reference is never a location. @param {string} s */
export const looksLikeLocation = (s) => /[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(\/|\\|[A-Za-z]:[\\/]|\.\.?[\\/])/.test(s) || /\\\\/.test(s);
/** @param {unknown} v */
const submissionKey = (v) => (typeof v === 'string' && SUBMISSION_KEY_PATTERN.test(v) ? { value: v } : { error: 'Submission key must be a lowercase UUID.' });
/** @param {unknown} v @param {number} min @param {number} max */
const intIn = (v, min, max) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= min && /** @type {number} */ (v) <= max;
/** Refuse credential- or location-shaped content in descriptive text. @param {Record<string, string | null | undefined>} fields @param {Record<string, string>} errors */
function screen(fields, errors) {
  let error = null;
  for (const [k, v] of Object.entries(fields)) {
    if (!v) continue;
    if (looksLikeCredential(v)) { errors[k] = 'The text appears to contain a credential.'; error = E.CREDENTIAL_REFUSED; } else if (looksLikeLocation(v)) { errors[k] = 'Descriptive text only — URLs and file paths are not accepted (nothing is fetched).'; error = error ?? E.FETCH_NOT_SUPPORTED; }
  }
  return error;
}

/**
 * Parse an application identifier claimed as an internal reference.
 * @param {unknown} nativeId
 * @returns {{ ok: true, prefix: string, subsystem: string, category: string, table: string, column: string } | { ok: false }}
 */
export function parseInternalReference(nativeId) {
  if (typeof nativeId !== 'string') return { ok: false };
  const m = NATIVE_ID_PATTERN.exec(nativeId);
  if (!m) return { ok: false };
  const def = /** @type {Record<string, any>} */ (INTERNAL_REFERENCE_PREFIXES)[m[1]];
  return def ? { ok: true, prefix: m[1], ...def } : { ok: false };
}
/**
 * Parse a component key. Kinds: SYSTEM (AI_SYSTEM:AIS-…), REGISTERED (REGISTERED:LCM-…), INTERNAL (CATEGORY:native id),
 * PLACEHOLDER (CATEGORY:unresolved-key:…) and ASSESSMENT (EVALUATION_RESULT:<assessment event id>).
 * @param {unknown} key
 */
export function parseComponentKey(key) {
  if (typeof key !== 'string' || key.length > 200 || !COMPONENT_KEY_PATTERN.test(key)) return { ok: /** @type {const} */ (false) };
  const i = key.indexOf(':');
  const head = key.slice(0, i), rest = key.slice(i + 1);
  if (head === 'REGISTERED') return COMPONENT_ID_PATTERN.test(rest) ? { ok: /** @type {const} */ (true), kind: 'REGISTERED', componentId: rest } : { ok: /** @type {const} */ (false) };
  if (!COMPONENT_CATEGORIES.includes(head)) return { ok: /** @type {const} */ (false) };
  if (head === 'AI_SYSTEM') return SYSTEM_ID_PATTERN.test(rest) ? { ok: /** @type {const} */ (true), kind: 'SYSTEM', category: head, nativeId: rest } : { ok: /** @type {const} */ (false) };
  if (rest.startsWith('unresolved-key:')) return { ok: /** @type {const} */ (true), kind: 'PLACEHOLDER', category: head, nativeId: rest };
  return { ok: /** @type {const} */ (true), kind: 'INTERNAL', category: head, nativeId: rest };
}

// ---- components ----------------------------------------------------------------------------------------
const COMPONENT_FIELDS = ['category', 'displayName', 'description', 'referenceKind', 'nativeRecordId', 'declaredVersion', 'declaredProvider', 'declaredOwner', 'provenanceType', 'provenanceDescription'];
const REVISABLE_COMPONENT_FIELDS = Object.freeze(['displayName', 'description', 'nativeRecordId', 'declaredVersion', 'declaredProvider', 'declaredOwner', 'provenanceType', 'provenanceDescription', 'componentStatus']);
/**
 * @typedef {{ category: string, displayName: string, description: string, referenceKind: string, sourceSubsystem: string | null, nativeRecordId: string | null, declaredVersion: string | null,
 *   declaredProvider: string | null, declaredOwner: string | null, provenanceType: string, provenanceDescription: string, componentStatus: string }} ComponentDefinition
 */
/** @param {Record<string, unknown>} b @returns {{ ok: true, value: ComponentDefinition } | { ok: false, error: LineageError, fieldErrors: Record<string, string> }} */
export function validateComponentDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = E.INVALID_INPUT;
  if (b.provenanceType === 'INTERNAL_RECORD_REFERENCE') return invalid({ provenanceType: E.PROVENANCE_NOT_ACCEPTED.message }, E.PROVENANCE_NOT_ACCEPTED);
  if (typeof b.category !== 'string' || !COMPONENT_CATEGORIES.includes(b.category) || b.category === 'AI_SYSTEM') errors.category = `Category must be one of ${COMPONENT_CATEGORIES.filter((c) => c !== 'AI_SYSTEM').join(', ')} (registered AI systems are discovered from the registry).`;
  const name = text(b.displayName, TEXT_LIMITS.displayName, 'Display name'); if (name.error) errors.displayName = name.error;
  const desc = text(b.description, TEXT_LIMITS.description, 'Description'); if (desc.error) errors.description = desc.error;
  if (typeof b.referenceKind !== 'string' || !REFERENCE_KINDS.includes(b.referenceKind)) errors.referenceKind = `Reference kind must be one of ${REFERENCE_KINDS.join(', ')}.`;
  let sourceSubsystem = null, nativeRecordId = null;
  if (b.referenceKind === 'INTERNAL_REFERENCE') {
    const ref = parseInternalReference(b.nativeRecordId);
    if (!ref.ok) { errors.nativeRecordId = 'An internal reference must be a PRASASTEK AI record identifier of a supported subsystem (for example LRC-…, LPT-…, LKS-…, AGC-…, ATL-…, EVD-…).'; error = E.INVALID_REFERENCE; }
    else if (typeof b.category === 'string' && b.category !== ref.category) { errors.category = `Identifier ${String(b.nativeRecordId).slice(0, 3)}-… is a ${ref.category} record of ${ref.subsystem}; the category must match.`; error = E.INVALID_REFERENCE; }
    else { sourceSubsystem = ref.subsystem; nativeRecordId = /** @type {string} */ (b.nativeRecordId); }
  } else if (b.nativeRecordId !== undefined && b.nativeRecordId !== null) errors.nativeRecordId = 'A declared external dependency has no internal record identifier.';
  const version = b.declaredVersion === undefined || b.declaredVersion === null || b.declaredVersion === '' ? { value: null } : typeof b.declaredVersion === 'string' && VERSION_PATTERN.test(b.declaredVersion) ? { value: b.declaredVersion } : { error: 'Declared version must be 1–40 characters: letters, digits and . _ + -.' };
  if (version.error) errors.declaredVersion = version.error;
  const provider = optionalText(b.declaredProvider, TEXT_LIMITS.declaredProvider, 'Declared provider'); if (provider.error) errors.declaredProvider = provider.error;
  const owner = optionalText(b.declaredOwner, TEXT_LIMITS.declaredOwner, 'Declared owner'); if (owner.error) errors.declaredOwner = owner.error;
  if (typeof b.provenanceType !== 'string' || !DECLARABLE_PROVENANCE.includes(b.provenanceType)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  const prov = text(b.provenanceDescription, TEXT_LIMITS.provenanceDescription, 'Provenance description'); if (prov.error) errors.provenanceDescription = prov.error;
  const status = b.componentStatus === undefined ? 'ACTIVE' : b.componentStatus;
  if (typeof status !== 'string' || !RECORD_STATUSES.includes(status)) errors.componentStatus = `Status must be one of ${RECORD_STATUSES.join(', ')}.`;
  const screened = screen({ displayName: name.value, description: desc.value, declaredProvider: provider.value, declaredOwner: owner.value, provenanceDescription: prov.value }, errors);
  if (screened) error = screened;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { category: /** @type {string} */ (b.category), displayName: /** @type {string} */ (name.value), description: /** @type {string} */ (desc.value), referenceKind: /** @type {string} */ (b.referenceKind),
    sourceSubsystem, nativeRecordId, declaredVersion: /** @type {string | null} */ (version.value), declaredProvider: provider.value ?? null, declaredOwner: owner.value ?? null, provenanceType: /** @type {string} */ (b.provenanceType),
    provenanceDescription: /** @type {string} */ (prov.value), componentStatus: /** @type {string} */ (status) } };
}
/** POST …/components @param {unknown} body */
export function validateRegisterComponentRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...COMPONENT_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const d = validateComponentDefinition(b);
  const s = submissionKey(b.submissionKey);
  if (!d.ok || s.error) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...(s.error ? { submissionKey: s.error } : {}) }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- relationships -------------------------------------------------------------------------------------
/**
 * @typedef {{ relationshipType: string, sourceKey: string, targetKey: string, sourceRevision: number | null, targetRevision: number | null, provenanceType: string, provenanceDescription: string,
 *   mandatory: boolean, evidenceId: string | null }} RelationshipDeclaration
 */
const RELATIONSHIP_FIELDS = ['relationshipType', 'sourceKey', 'targetKey', 'sourceRevision', 'targetRevision', 'provenanceType', 'provenanceDescription', 'mandatory', 'evidenceId'];
/** POST …/relationships @param {unknown} body */
export function validateDeclareRelationshipRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  if (b.provenanceType === 'INTERNAL_RECORD_REFERENCE') return invalid({ provenanceType: E.PROVENANCE_NOT_ACCEPTED.message }, E.PROVENANCE_NOT_ACCEPTED);
  const refused = refuseUnknown(b, [...RELATIONSHIP_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  let error = E.INVALID_INPUT;
  if (typeof b.relationshipType !== 'string' || !RELATIONSHIP_TYPES.includes(b.relationshipType)) errors.relationshipType = `Relationship type must be one of ${RELATIONSHIP_TYPES.filter((t) => !DISCOVERY_ONLY_TYPES.includes(t)).join(', ')}.`;
  else if (DISCOVERY_ONLY_TYPES.includes(b.relationshipType)) return invalid({ relationshipType: E.DISCOVERY_ONLY_TYPE.message }, E.DISCOVERY_ONLY_TYPE);
  const src = parseComponentKey(b.sourceKey), tgt = parseComponentKey(b.targetKey);
  if (!src.ok) errors.sourceKey = 'Source must be a component key from this system\'s lineage inventory (for example AGENT_CONFIGURATION:AGC-… or REGISTERED:LCM-…).';
  if (!tgt.ok) errors.targetKey = 'Target must be a component key from this system\'s lineage inventory, a registered component (REGISTERED:LCM-…) or AI_SYSTEM:AIS-… for a cross-system DEPENDS_ON declaration.';
  if (src.ok && tgt.ok && b.sourceKey === b.targetKey) return invalid({ targetKey: E.SELF_REFERENCE.message }, E.SELF_REFERENCE);
  for (const k of /** @type {const} */ (['sourceRevision', 'targetRevision'])) if (b[k] !== undefined && b[k] !== null && !intIn(b[k], 1, 1_000_000)) errors[k] = 'A claimed revision must be a positive integer.';
  if (typeof b.provenanceType !== 'string' || !DECLARABLE_PROVENANCE.includes(b.provenanceType)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  const prov = text(b.provenanceDescription, TEXT_LIMITS.provenanceDescription, 'Provenance description'); if (prov.error) errors.provenanceDescription = prov.error;
  if (b.mandatory !== undefined && typeof b.mandatory !== 'boolean') errors.mandatory = 'Mandatory must be true or false.';
  if (b.evidenceId !== undefined && b.evidenceId !== null && !(typeof b.evidenceId === 'string' && /^EVD-[0-9A-F]{16}$/.test(b.evidenceId))) errors.evidenceId = 'The supporting evidence must be an evidence identifier (EVD-…).';
  const screened = screen({ provenanceDescription: prov.value }, errors); if (screened) error = screened;
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: /** @type {const} */ (true), value: { declaration: /** @type {RelationshipDeclaration} */ ({ relationshipType: /** @type {string} */ (b.relationshipType), sourceKey: /** @type {string} */ (b.sourceKey), targetKey: /** @type {string} */ (b.targetKey),
    sourceRevision: /** @type {number | null} */ (b.sourceRevision ?? null), targetRevision: /** @type {number | null} */ (b.targetRevision ?? null), provenanceType: /** @type {string} */ (b.provenanceType), provenanceDescription: /** @type {string} */ (prov.value),
    mandatory: b.mandatory === true, evidenceId: /** @type {string | null} */ (b.evidenceId ?? null) }), submissionKey: /** @type {string} */ (s.value) } };
}
const REVISABLE_RELATIONSHIP_FIELDS = Object.freeze(['provenanceType', 'provenanceDescription', 'mandatory', 'evidenceId', 'relationshipStatus']);
/**
 * PATCH revision request: { changes, expectedRevision, changeReason, submissionKey }.
 * @param {unknown} body @param {'component' | 'relationship'} kind
 */
export function validateRevisionRequest(body, kind) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'expectedRevision', 'changeReason', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  let error = E.INVALID_INPUT;
  const fields = kind === 'component' ? REVISABLE_COMPONENT_FIELDS : REVISABLE_RELATIONSHIP_FIELDS;
  if (!isObj(b.changes) || !Object.keys(/** @type {object} */ (b.changes)).length) errors.changes = 'Changes must be a non-empty object.';
  else {
    const c = /** @type {Record<string, unknown>} */ (b.changes);
    if (c.provenanceType === 'INTERNAL_RECORD_REFERENCE') return invalid({ provenanceType: E.PROVENANCE_NOT_ACCEPTED.message }, E.PROVENANCE_NOT_ACCEPTED);
    const r = refuseUnknown(c, fields); if (r) return invalid(r.errors, r.error);
  }
  if (!intIn(b.expectedRevision, 1, 1_000_000)) errors.expectedRevision = 'Expected revision must be a positive integer.';
  const reason = text(b.changeReason, TEXT_LIMITS.changeReason, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const screened = screen({ changeReason: reason.value }, errors); if (screened) error = screened;
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: /** @type {const} */ (true), value: { changes: /** @type {Record<string, unknown>} */ (b.changes), expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value), submissionKey: /** @type {string} */ (s.value) } };
}
/** Validate merged relationship attributes after a revision. @param {Record<string, unknown>} m */
export function validateRelationshipAttributes(m) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = E.INVALID_INPUT;
  if (typeof m.provenanceType !== 'string' || !DECLARABLE_PROVENANCE.includes(m.provenanceType)) errors.provenanceType = `Provenance must be one of ${DECLARABLE_PROVENANCE.join(', ')}.`;
  const prov = text(m.provenanceDescription, TEXT_LIMITS.provenanceDescription, 'Provenance description'); if (prov.error) errors.provenanceDescription = prov.error;
  if (typeof m.mandatory !== 'boolean') errors.mandatory = 'Mandatory must be true or false.';
  if (m.evidenceId !== null && !(typeof m.evidenceId === 'string' && /^EVD-[0-9A-F]{16}$/.test(m.evidenceId))) errors.evidenceId = 'The supporting evidence must be an evidence identifier (EVD-…) or null.';
  if (typeof m.relationshipStatus !== 'string' || !RECORD_STATUSES.includes(m.relationshipStatus)) errors.relationshipStatus = `Status must be one of ${RECORD_STATUSES.join(', ')}.`;
  const screened = screen({ provenanceDescription: prov.value }, errors); if (screened) error = screened;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: /** @type {const} */ (true), value: { provenanceType: /** @type {string} */ (m.provenanceType), provenanceDescription: /** @type {string} */ (prov.value), mandatory: /** @type {boolean} */ (m.mandatory),
    evidenceId: /** @type {string | null} */ (m.evidenceId), relationshipStatus: /** @type {string} */ (m.relationshipStatus) } };
}

// ---- snapshots / queries -------------------------------------------------------------------------------
/** POST …/snapshots @param {unknown} body */
export function validateGenerateSnapshotRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['label', 'purpose', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  const label = text(b.label, TEXT_LIMITS.label, 'Snapshot label'); if (label.error) errors.label = label.error;
  const purpose = optionalText(b.purpose, TEXT_LIMITS.purpose, 'Snapshot purpose'); if (purpose.error) errors.purpose = purpose.error;
  const screened = screen({ label: label.value, purpose: purpose.value }, errors);
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (Object.keys(errors).length) return invalid(errors, screened ?? E.INVALID_INPUT);
  return { ok: /** @type {const} */ (true), value: { label: /** @type {string} */ (label.value), purpose: purpose.value ?? null, submissionKey: /** @type {string} */ (s.value) } };
}
/** GET …/lineage and …/impact @param {URLSearchParams} params @param {boolean} impact */
export function validateTraversalQuery(params, impact) {
  const allowed = impact ? ['componentKey', 'maxDepth', 'snapshotId'] : ['componentKey', 'direction', 'maxDepth', 'snapshotId'];
  for (const k of params.keys()) if (!allowed.includes(k)) return invalid({ query: `Unsupported query parameter: ${k}.` });
  /** @type {Record<string, string>} */
  const errors = {};
  const key = params.get('componentKey');
  if (!parseComponentKey(key).ok) errors.componentKey = 'A valid component key is required.';
  const direction = impact ? 'DOWNSTREAM' : params.get('direction') ?? 'UPSTREAM';
  if (!DIRECTIONS.includes(direction)) errors.direction = `Direction must be one of ${DIRECTIONS.join(', ')}.`;
  const depthRaw = params.get('maxDepth');
  const maxDepth = depthRaw === null ? LINEAGE_LIMITS.traversalDepthDefault : /^\d{1,2}$/.test(depthRaw) ? Number(depthRaw) : NaN;
  if (!intIn(maxDepth, 1, LINEAGE_LIMITS.traversalDepthMax)) errors.maxDepth = `Maximum depth must be 1–${LINEAGE_LIMITS.traversalDepthMax}.`;
  const snapshotId = params.get('snapshotId');
  if (snapshotId !== null && !SNAPSHOT_ID_PATTERN.test(snapshotId)) errors.snapshotId = 'Snapshot identifier must be LBS-….';
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { componentKey: /** @type {string} */ (key), direction, maxDepth, snapshotId } };
}
/** GET …/compare?base=&target= @param {URLSearchParams} params */
export function validateCompareQuery(params) {
  for (const k of params.keys()) if (!['base', 'target'].includes(k)) return invalid({ query: `Unsupported query parameter: ${k}.` });
  const base = params.get('base'), target = params.get('target');
  /** @type {Record<string, string>} */
  const errors = {};
  if (!base || !SNAPSHOT_ID_PATTERN.test(base)) errors.base = 'Base snapshot identifier (LBS-…) is required.';
  if (!target || !SNAPSHOT_ID_PATTERN.test(target)) errors.target = 'Target snapshot identifier (LBS-…) is required.';
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { base: /** @type {string} */ (base), target: /** @type {string} */ (target) } };
}
/** GET …/components (filters) @param {URLSearchParams} params */
export function validateComponentListQuery(params) {
  const allowed = ['category', 'subsystem', 'referenceState', 'provenance', 'origin', 'q', 'limit'];
  for (const k of params.keys()) if (!allowed.includes(k)) return invalid({ query: `Unsupported query parameter: ${k}.` });
  /** @type {Record<string, string>} */
  const errors = {};
  const pick = (/** @type {string} */ k, /** @type {readonly string[]} */ values) => { const v = params.get(k); if (v !== null && !values.includes(v)) errors[k] = `${k} must be one of ${values.join(', ')}.`; return v; };
  const category = pick('category', COMPONENT_CATEGORIES), subsystem = pick('subsystem', SOURCE_SUBSYSTEMS), referenceState = pick('referenceState', REFERENCE_STATES);
  const provenance = pick('provenance', PROVENANCE_TYPES), origin = pick('origin', COMPONENT_ORIGINS);
  const q = params.get('q');
  if (q !== null && (q.length > 80 || FORBIDDEN_CHARS.test(q))) errors.q = 'Search text must be at most 80 plain characters.';
  const lr = params.get('limit');
  const limit = lr === null ? LINEAGE_LIMITS.listDefault : /^\d{1,4}$/.test(lr) ? Number(lr) : NaN;
  if (!intIn(limit, 1, LINEAGE_LIMITS.listMax)) errors.limit = `Limit must be 1–${LINEAGE_LIMITS.listMax}.`;
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { category, subsystem, referenceState, provenance, origin, q: q ? q.toLocaleLowerCase('en') : null, limit } };
}

// ---- ids --------------------------------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
export const generateId = Object.freeze({
  component: (/** @type {() => string} */ g) => makeId('LCM', g), relationship: (/** @type {() => string} */ g) => makeId('LRL', g), snapshot: (/** @type {() => string} */ g) => makeId('LBS', g),
});

export const METHODS = Object.freeze({
  methodVersion: METHOD_VERSION, bomSchemaVersion: BOM_SCHEMA_VERSION, traversalVersion: TRAVERSAL_VERSION, metricsVersion: METRICS_VERSION, comparisonVersion: COMPARISON_VERSION,
  direction: 'Every relationship points from the dependent record to the record it uses or references. Upstream lineage follows relationships forwards (prerequisites and inputs); downstream lineage follows them backwards (recorded consumers — potential impact).',
  discovery: 'Discovered relationships come only from identifiers stored in QW10–QW20 records (foreign keys and pinned revisions): system → control mappings / evidence / reviews / monitoring configurations / LLM & RAG configurations / agents; configuration → prompts / knowledge sources / snapshots / suites; snapshot → document revisions; suite → snapshot and evaluations; agent → declared tools / policy / LLM configuration; policy delegation permissions; run → pinned agent and policy revisions, observed tool calls and evaluation. Names, descriptions and model behaviour are never used.',
  resolution: 'RESOLVED_INTERNAL_RECORD: the identifier exists in the expected application table for this AI system. UNRESOLVED_REFERENCE: a stored or declared identifier is absent from its source. INVALID_REFERENCE: a stored identifier is malformed. SOURCE_UNAVAILABLE: the source could not be read (never treated as empty). DECLARED_EXTERNAL_RECORD: a user declaration outside PRASASTEK AI.',
  traversal: 'Breadth-first, adjacency sorted by relationship type then component key; each component is reported once at its shortest depth with one deterministic supporting path and the number of recorded paths reaching it. Depth, node and edge limits stop the traversal with an explicit INCOMPLETE status; cycles are reported, never followed twice.',
  snapshot: 'Canonical JSON (keys sorted, components sorted by key, relationships by key, sources by subsystem); no timestamp or label is inside the hashed content, so identical inventories have identical SHA-256 digests. A generation whose content equals the latest snapshot returns that snapshot (no new version). A snapshot with any unavailable or truncated source is stored as INCOMPLETE.',
  comparison: 'Compares two snapshots of the same system and schema / method version by stable component key and relationship key: added, removed, changed revision or digest, changed reference state, added / removed relationships and provenance changes. A component missing from a snapshot whose source was unavailable or truncated is reported as not comparable, never as removed. No change is classified as an improvement or a deterioration.',
  metrics: 'Each traceability measure states its numerator and denominator; a zero denominator is reported as not calculable. No composite trust or compliance score is calculated.',
});
