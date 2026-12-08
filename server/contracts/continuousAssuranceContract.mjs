/**
 * QUICKWIN-26 — Unified continuous assurance & enterprise governance traceability contract.
 *
 * Continuous assurance is a READ-ONLY aggregation layer over the authoritative QW10–QW25 records:
 *   - an assurance evaluation is an explicit, user-requested, point-in-time reading of recorded governance facts;
 *     it is stored once, immutably, with every observation and every source reference it was derived from;
 *   - an observation describes a RECORDED condition (documented, gap recorded, open concern, review required,
 *     not applicable recorded, not determined, source unavailable). It is never a compliance verdict, a legal
 *     determination, an audit opinion, a certification, a readiness statement or a score;
 *   - missing information is NOT_DETERMINED or SOURCE_UNAVAILABLE — never success;
 *   - source modules keep their operational authority: running an evaluation never acknowledges or clears an alert,
 *     changes an incident, completes an action, alters a review outcome, changes an applicability record or resolves
 *     an escalation. Nothing is executed, sent, fetched or scheduled;
 *   - the evaluator is a DECLARED, unverified name. No identity, tenant or decision authority is inferred.
 */
import { FORBIDDEN_CHARS, normalizeText } from './systemRegistrationContract.mjs';
import { looksLikeCredential } from './agentRuntimeContract.mjs';

export const CA_CHECKSET_VERSION = 'prasastek-continuous-assurance-2026.12-qw26.1';
export const CA_METHOD_VERSION = 'continuous-assurance-v1';
export const EXPORT_SCHEMA_VERSION = 'prasastek.continuous-assurance-export/1';
export const IDENTITY_STATE = 'DECLARED_IDENTITY_UNVERIFIED';
export const NON_CERTIFICATION_STATEMENT = 'This is a record of governance information that was available to PRASASTEK AI when the evaluation ran. It is not an audit opinion, '
  + 'a certification, a compliance or legal determination, a readiness statement or a safety assurance, and it does not authorize any AI system. Observations describe recorded '
  + 'conditions only; a condition that is no longer observed has not thereby been shown to be remediated.';

// ---- enumerations -------------------------------------------------------------------------------------------
export const SCOPE_KINDS = Object.freeze(['ENTERPRISE', 'AI_SYSTEM']);
/** Observation categories. Only a category the recorded source information supports is used. No PASS / FAIL exists. */
export const OBSERVATION_CATEGORIES = Object.freeze(['DOCUMENTED', 'GAP_RECORDED', 'OPEN_CONCERN', 'REVIEW_REQUIRED', 'NOT_APPLICABLE_RECORDED', 'NOT_DETERMINED', 'SOURCE_UNAVAILABLE']);
/** Categories that call for human attention (investigation, documentation or escalation). */
export const ATTENTION_CATEGORIES = Object.freeze(['GAP_RECORDED', 'OPEN_CONCERN', 'REVIEW_REQUIRED']);
/** How applicability of a check to a subject was established. */
export const APPLICABILITY_STATES = Object.freeze(['APPLICABLE_RECORDED', 'APPLICABLE_NOT_DOCUMENTED', 'NOT_APPLICABLE_RECORDED', 'APPLICABILITY_NOT_DETERMINED', 'SOURCE_UNAVAILABLE', 'NOT_EVALUATED']);
export const EVALUATION_HEALTH = Object.freeze(['COMPLETE', 'PARTIAL', 'FAILED', 'NOT_EVALUATED']);
/** Per-observation health: whether every source the check needed could be read. */
export const OBSERVATION_HEALTH = Object.freeze(['EVALUATED', 'SOURCE_UNAVAILABLE']);
export const SOURCE_AVAILABILITY = Object.freeze(['AVAILABLE', 'UNAVAILABLE', 'FAILED']);
/** Live state of a pinned source reference when an evaluation is read later. Freshness is not evidence adequacy. */
export const FRESHNESS_STATES = Object.freeze(['CURRENT_AT_EVALUATION', 'CHANGED_SINCE_EVALUATION', 'SOURCE_NOT_FOUND', 'SOURCE_UNAVAILABLE', 'FRESHNESS_NOT_DETERMINED']);
/** Digest provenance: QW26 never claims to have re-hashed a source it only read. */
export const DIGEST_KINDS = Object.freeze(['RECORDED_SHA256_NOT_RECHECKED', 'NONE']);
export const CHANGE_TYPES = Object.freeze(['NEWLY_OBSERVED_ISSUE', 'ISSUE_STILL_PRESENT', 'CONDITION_NO_LONGER_OBSERVED', 'OBSERVATION_STATE_CHANGED', 'SOURCE_REFERENCE_CHANGED',
  'EVIDENCE_REVISION_CHANGED', 'APPLICABILITY_CHANGED', 'SOURCE_BECAME_UNAVAILABLE', 'SOURCE_AVAILABILITY_RESTORED', 'NEW_OBSERVATION', 'OBSERVATION_NOT_PRESENT', 'UNCHANGED']);
export const COMPARABILITY = Object.freeze(['DIRECTLY_COMPARABLE', 'LIMITED_SOURCE_UNAVAILABLE']);

/** Source areas read by an evaluation. `module` is the QUICKWIN that owns them; QW26 never writes any of them. */
export const SOURCE_AREAS = Object.freeze({
  REGISTRY: Object.freeze({ module: 'QW10–QW11', label: 'AI system registry and ownership' }),
  RISK_HISTORY: Object.freeze({ module: 'QW12', label: 'Risk assessment history (separate local database)' }),
  CONTROL_MAPPINGS: Object.freeze({ module: 'QW13', label: 'Control catalog and risk-to-control mappings' }),
  EVIDENCE: Object.freeze({ module: 'QW14', label: 'Evidence records and metadata' }),
  GOVERNANCE_REVIEWS: Object.freeze({ module: 'QW15', label: 'Governance reviews and recorded outcomes' }),
  MONITORING: Object.freeze({ module: 'QW16', label: 'Governance monitoring runs and alerts' }),
  DRIFT: Object.freeze({ module: 'QW17', label: 'Drift monitoring evaluations' }),
  PERFORMANCE: Object.freeze({ module: 'QW18', label: 'Performance and fairness evaluations' }),
  LLM_RAG: Object.freeze({ module: 'QW19', label: 'LLM and RAG evaluations' }),
  AGENT_RUNTIME: Object.freeze({ module: 'QW20', label: 'Agent runtime evaluations' }),
  LINEAGE: Object.freeze({ module: 'QW21', label: 'AI lineage and AI-BOM snapshots' }),
  THIRD_PARTY: Object.freeze({ module: 'QW22', label: 'Supplier dependencies and assessments' }),
  REGULATORY: Object.freeze({ module: 'QW23', label: 'Regulatory applicability records' }),
  INCIDENTS: Object.freeze({ module: 'QW24', label: 'AI incidents and response actions' }),
  OPERATING_MODEL: Object.freeze({ module: 'QW25', label: 'Operating model accountability, escalations and follow-up actions' }),
});
export const SOURCE_AREA_KEYS = Object.freeze(Object.keys(SOURCE_AREAS));

/** Source record types referenced by observations (read-only links; nothing is copied but identifiers and state). */
export const SOURCE_TYPES = Object.freeze({
  AI_SYSTEM: Object.freeze({ area: 'REGISTRY', label: 'Registered AI system' }),
  RISK_ASSESSMENT: Object.freeze({ area: 'RISK_HISTORY', label: 'Risk assessment' }),
  CONTROL_MAPPING: Object.freeze({ area: 'CONTROL_MAPPINGS', label: 'Control mapping' }),
  EVIDENCE: Object.freeze({ area: 'EVIDENCE', label: 'Evidence record' }),
  GOVERNANCE_REVIEW: Object.freeze({ area: 'GOVERNANCE_REVIEWS', label: 'Governance review' }),
  MONITORING_RUN: Object.freeze({ area: 'MONITORING', label: 'Monitoring evaluation run' }),
  GOVERNANCE_ALERT: Object.freeze({ area: 'MONITORING', label: 'Governance alert' }),
  DRIFT_CONFIGURATION: Object.freeze({ area: 'DRIFT', label: 'Drift monitoring configuration' }),
  DRIFT_EVALUATION: Object.freeze({ area: 'DRIFT', label: 'Drift evaluation' }),
  PERFORMANCE_CONFIGURATION: Object.freeze({ area: 'PERFORMANCE', label: 'Performance monitoring configuration' }),
  PERFORMANCE_EVALUATION: Object.freeze({ area: 'PERFORMANCE', label: 'Performance / fairness evaluation' }),
  LLM_RAG_CONFIGURATION: Object.freeze({ area: 'LLM_RAG', label: 'LLM / RAG configuration' }),
  LLM_RAG_EVALUATION: Object.freeze({ area: 'LLM_RAG', label: 'LLM / RAG evaluation' }),
  AGENT: Object.freeze({ area: 'AGENT_RUNTIME', label: 'Registered agent' }),
  AGENT_RUNTIME_EVALUATION: Object.freeze({ area: 'AGENT_RUNTIME', label: 'Agent runtime evaluation' }),
  AI_BOM_SNAPSHOT: Object.freeze({ area: 'LINEAGE', label: 'AI-BOM snapshot' }),
  THIRD_PARTY_DEPENDENCY: Object.freeze({ area: 'THIRD_PARTY', label: 'Supplier dependency' }),
  THIRD_PARTY_ASSESSMENT: Object.freeze({ area: 'THIRD_PARTY', label: 'Supplier assessment' }),
  REGULATORY_APPLICABILITY: Object.freeze({ area: 'REGULATORY', label: 'Regulatory applicability record' }),
  INCIDENT: Object.freeze({ area: 'INCIDENTS', label: 'AI incident' }),
  INCIDENT_ACTION: Object.freeze({ area: 'INCIDENTS', label: 'Incident response action' }),
  GOM_ASSIGNMENT: Object.freeze({ area: 'OPERATING_MODEL', label: 'Responsibility assignment' }),
  GOM_ESCALATION: Object.freeze({ area: 'OPERATING_MODEL', label: 'Governance escalation' }),
  GOM_ACTION: Object.freeze({ area: 'OPERATING_MODEL', label: 'Follow-up action' }),
  SOURCE_AREA: Object.freeze({ area: null, label: 'Source area (no single record)' }),
});

/** Assurance domains (A–K). */
export const DOMAINS = Object.freeze({
  A: 'AI inventory and ownership', B: 'Risk governance', C: 'Controls and supporting evidence', D: 'Governance review and oversight', E: 'Monitoring and performance observations',
  F: 'LLM / RAG and agentic governance', G: 'Lineage, dependencies and AI-BOM', H: 'Third-party AI oversight', I: 'Regulatory traceability', J: 'Incident management and follow-up',
  K: 'Operating-model accountability',
});

const NC = 'An observation produced by this check is not a compliance verdict, certification or determination of effective risk mitigation.';
/**
 * The versioned check catalog. Each check is a small, explainable reading of recorded facts. A completed form is never
 * equated with effective mitigation. Applicability is only "recorded" when a recorded fact establishes it.
 */
/** @typedef {Readonly<{ checkId: string, domain: string, title: string, scope: string, reference: string, description: string, applicability: string, requiredSources: readonly string[], evaluationLogic: string, limitations: readonly string[], version: number, nonCertification: string }>} CheckDefinition */
/** @returns {CheckDefinition} */
const CHECK = (/** @type {Record<string, any>} */ c) => /** @type {CheckDefinition} */ (Object.freeze({ version: 1, nonCertification: NC, ...c, requiredSources: Object.freeze(c.requiredSources), limitations: Object.freeze(c.limitations) }));
export const CHECKS = Object.freeze([
  CHECK({ checkId: 'CA-A-01', domain: 'A', title: 'Registered AI system has a recorded owner', scope: 'AI_SYSTEM', reference: 'QW10–QW11 AI Registry',
    description: 'Reads the authoritative QW11 owner of each registered AI system in scope.',
    applicability: 'Applies to every registered AI system in scope (the registry record is the basis).', requiredSources: ['REGISTRY'],
    evaluationLogic: 'DOCUMENTED when an owner is recorded; GAP_RECORDED when the owner is blank. A retired lifecycle stage is reported in the rationale.',
    limitations: ['The owner is declared text; the identity and the decision authority of the owner are not verified.'] }),
  CHECK({ checkId: 'CA-B-01', domain: 'B', title: 'Risk assessment record available', scope: 'AI_SYSTEM', reference: 'QW12 Risk assessment',
    description: 'Reads the latest stored QW12 risk assessment of each registered AI system.',
    applicability: 'Applies to every registered AI system (each registered system can be assessed in QW12).', requiredSources: ['REGISTRY', 'RISK_HISTORY'],
    evaluationLogic: 'DOCUMENTED when a stored assessment exists (its recorded decision is shown, never re-decided); GAP_RECORDED when none is stored; SOURCE_UNAVAILABLE when the assessment history cannot be read.',
    limitations: ['A recorded assessment is not evidence that the risk is mitigated.', 'Assessment facts are assessor-declared and unverified (QW12).'] }),
  CHECK({ checkId: 'CA-B-02', domain: 'B', title: 'Latest risk assessment reflects the current system record', scope: 'AI_SYSTEM', reference: 'QW12 Risk assessment / QW11 change history',
    description: 'Compares the system revision captured by the latest assessment with the current QW11 system revision.',
    applicability: 'Applies once a risk assessment is stored; otherwise NOT_DETERMINED.', requiredSources: ['REGISTRY', 'RISK_HISTORY'],
    evaluationLogic: 'DOCUMENTED when the revisions match; REVIEW_REQUIRED when the system record changed after the latest assessment; NOT_DETERMINED when no assessment is stored.',
    limitations: ['Whether a change is material is not determined here; a human decides whether reassessment is needed.'] }),
  CHECK({ checkId: 'CA-C-01', domain: 'C', title: 'Control mappings recorded for an assessed system', scope: 'AI_SYSTEM', reference: 'QW13 Control catalog & mappings',
    description: 'Reads the QW13 control mappings of each system.',
    applicability: 'Control mapping is expected once a QW12 risk assessment is stored (QW13 maps controls against the stored assessment). Without one, applicability is NOT_DETERMINED.',
    requiredSources: ['REGISTRY', 'RISK_HISTORY', 'CONTROL_MAPPINGS'],
    evaluationLogic: 'DOCUMENTED when at least one mapping is recorded APPLICABLE; NOT_APPLICABLE_RECORDED when every mapping is recorded NOT_APPLICABLE with a rationale; NOT_DETERMINED when only UNDETERMINED mappings exist; GAP_RECORDED when an assessed system has no mapping.',
    limitations: ['A mapping records an assessor declaration; implementation is declared, never verified.'] }),
  CHECK({ checkId: 'CA-C-02', domain: 'C', title: 'Applicable control mapping has available supporting evidence', scope: 'AI_SYSTEM', reference: 'QW14 Evidence vault',
    description: 'For each control mapping recorded APPLICABLE, reads the QW14 evidence records linked to it and their recorded SHA-256 digests.',
    applicability: 'Applies to each control mapping recorded APPLICABLE (the mapping is the basis).', requiredSources: ['CONTROL_MAPPINGS', 'EVIDENCE'],
    evaluationLogic: 'DOCUMENTED when at least one linked evidence record is SUBMITTED (not withdrawn or superseded); GAP_RECORDED when no linked evidence is available; OPEN_CONCERN when the latest recorded QW14 integrity check of linked evidence reported MISMATCH or ARTIFACT_MISSING.',
    limitations: ['Evidence adequacy is not assessed. Digests are the values recorded by QW14; QW26 does not re-hash evidence bytes.'] }),
  CHECK({ checkId: 'CA-D-01', domain: 'D', title: 'Governance review decision recorded', scope: 'AI_SYSTEM', reference: 'QW15 Governance reviews',
    description: 'Reads each QW15 governance review of the system and its recorded status / outcome.',
    applicability: 'Applies to each recorded review. Whether a review is required for a system is not determined here.', requiredSources: ['GOVERNANCE_REVIEWS'],
    evaluationLogic: 'REVIEW_REQUIRED while a review awaits a decision (draft, submitted, in review, changes requested); DOCUMENTED once an outcome is recorded (an outcome is never an authorization); NOT_DETERMINED when no review is recorded.',
    limitations: ['A recorded review outcome is not an authorization or approval of the AI system.'] }),
  CHECK({ checkId: 'CA-E-01', domain: 'E', title: 'Unresolved governance monitoring alerts', scope: 'AI_SYSTEM', reference: 'QW16 Governance alerting',
    description: 'Reads the latest QW16 monitoring run and every ACTIVE governance alert of the system.',
    applicability: 'Applies to every registered system once a monitoring run is recorded; otherwise NOT_DETERMINED.', requiredSources: ['MONITORING'],
    evaluationLogic: 'OPEN_CONCERN for each ACTIVE alert (an acknowledgment is not a resolution); DOCUMENTED when the latest completed run recorded no active alert for the system; SOURCE_UNAVAILABLE when the latest run was FAILED; NOT_DETERMINED when no run is recorded.',
    limitations: ['The absence of alerts is not evidence of the absence of risk; it only reflects the 48 recorded QW16 rule conditions.', 'Running an assurance evaluation never acknowledges or clears an alert.'] }),
  CHECK({ checkId: 'CA-E-02', domain: 'E', title: 'Drift monitoring observation recorded', scope: 'AI_SYSTEM', reference: 'QW17 Drift monitoring',
    description: 'Reads QW17 drift monitoring configurations and the latest drift evaluation of the system.',
    applicability: 'Applicable and recorded when a drift monitoring configuration exists; otherwise NOT_DETERMINED (applicability not recorded).', requiredSources: ['DRIFT'],
    evaluationLogic: 'OPEN_CONCERN when the latest evaluation exceeded a configured threshold; REVIEW_REQUIRED when it was partial, insufficient, invalid or failed; DOCUMENTED when no configured threshold was exceeded; GAP_RECORDED when configured but never evaluated.',
    limitations: ['Thresholds are those recorded in QW17; their adequacy is not assessed.'] }),
  CHECK({ checkId: 'CA-E-03', domain: 'E', title: 'Performance and fairness observation recorded', scope: 'AI_SYSTEM', reference: 'QW18 Performance & fairness monitoring',
    description: 'Reads QW18 performance monitoring configurations and the latest evaluation of the system.',
    applicability: 'Applicable and recorded when a performance monitoring configuration exists; otherwise NOT_DETERMINED.', requiredSources: ['PERFORMANCE'],
    evaluationLogic: 'OPEN_CONCERN when a performance or fairness threshold was exceeded; REVIEW_REQUIRED when partially evaluated, insufficient or not evaluable; DOCUMENTED when no threshold breach was recorded; GAP_RECORDED when configured but never evaluated.',
    limitations: ['Fairness subgroups and thresholds are recorded declarations; their sufficiency is not assessed.'] }),
  CHECK({ checkId: 'CA-F-01', domain: 'F', title: 'LLM / RAG evaluation recorded', scope: 'AI_SYSTEM', reference: 'QW19 LLM & RAG governance',
    description: 'Reads QW19 configurations and the latest CURRENT LLM / RAG evaluation of the system.',
    applicability: 'Applicable and recorded when an LLM / RAG configuration exists or the recorded system type is GENERATIVE_AI_LLM or RAG; NOT_APPLICABLE_RECORDED when the recorded system type is ML or AGENTIC_AI and no configuration exists; otherwise NOT_DETERMINED.',
    requiredSources: ['REGISTRY', 'LLM_RAG'],
    evaluationLogic: 'OPEN_CONCERN when the latest evaluation detected a breach; REVIEW_REQUIRED when partial or insufficient; DOCUMENTED when no breach was detected; GAP_RECORDED when applicable but never evaluated.',
    limitations: ['Evaluations cover recorded interactions only; no model is invoked.'] }),
  CHECK({ checkId: 'CA-F-02', domain: 'F', title: 'Agent runtime evaluation recorded', scope: 'AI_SYSTEM', reference: 'QW20 Agentic runtime governance',
    description: 'Reads QW20 registered agents and the latest CURRENT retrospective runtime evaluation of the system.',
    applicability: 'Applicable and recorded when an agent is registered or the recorded system type is AGENTIC_AI; NOT_APPLICABLE_RECORDED when the recorded type is ML, GENERATIVE_AI_LLM or RAG and no agent is registered; otherwise NOT_DETERMINED.',
    requiredSources: ['REGISTRY', 'AGENT_RUNTIME'],
    evaluationLogic: 'OPEN_CONCERN for a recorded policy violation; REVIEW_REQUIRED when approval evidence is unverified or evidence is insufficient; DOCUMENTED when the recorded trace was policy-conformant; GAP_RECORDED when applicable but never evaluated.',
    limitations: ['Retrospective evaluation of recorded traces only; nothing is executed.'] }),
  CHECK({ checkId: 'CA-G-01', domain: 'G', title: 'AI-BOM snapshot recorded', scope: 'AI_SYSTEM', reference: 'QW21 AI lineage & AI-BOM',
    description: 'Reads QW21 lineage components and the latest AI-BOM snapshot (with its recorded content SHA-256).',
    applicability: 'Applicable and recorded when lineage components are registered; otherwise NOT_DETERMINED (an AI-BOM requirement is not determined here).', requiredSources: ['LINEAGE'],
    evaluationLogic: 'DOCUMENTED for a COMPLETE snapshot; REVIEW_REQUIRED for an INCOMPLETE snapshot; GAP_RECORDED when components exist but no snapshot was taken.',
    limitations: ['Snapshot completeness is the QW21 recorded classification; the declared components are not verified.'] }),
  CHECK({ checkId: 'CA-H-01', domain: 'H', title: 'Supplier dependency assessed', scope: 'AI_SYSTEM', reference: 'QW22 Third-party AI risk',
    description: 'Reads each ACTIVE QW22 supplier dependency of the system and its current assessment disposition.',
    applicability: 'Applies to each declared ACTIVE dependency. When none is declared, NOT_DETERMINED (absence of a declaration is not confirmation that no third party is used).',
    requiredSources: ['THIRD_PARTY'],
    evaluationLogic: 'GAP_RECORDED when no assessment is recorded; OPEN_CONCERN for FOLLOW_UP_REQUIRED, ESCALATION_RECORDED or EXIT_PLANNING_RECORDED; REVIEW_REQUIRED for NOT_REVIEWED; DOCUMENTED for REVIEWED_NO_FURTHER_ACTION_RECORDED.',
    limitations: ['Supplier facts are declared and unverified; no supplier is contacted.'] }),
  CHECK({ checkId: 'CA-I-01', domain: 'I', title: 'Regulatory applicability recorded by a human', scope: 'AI_SYSTEM', reference: 'QW23 Regulatory crosswalks',
    description: 'Reads each ACTIVE QW23 applicability record of the system and its human-recorded disposition. No new obligation catalog is introduced.',
    applicability: 'Applies to each recorded applicability record; when none exists, NOT_DETERMINED.', requiredSources: ['REGULATORY'],
    evaluationLogic: 'DOCUMENTED for APPLICABLE_RECORDED; NOT_APPLICABLE_RECORDED for NOT_APPLICABLE_RECORDED; REVIEW_REQUIRED for POTENTIALLY_APPLICABLE or REQUIRES_LEGAL_REVIEW; NOT_DETERMINED for NOT_ASSESSED.',
    limitations: ['No legal applicability is determined by PRASASTEK AI; dispositions are human-recorded interpretations.'] }),
  CHECK({ checkId: 'CA-J-01', domain: 'J', title: 'AI incident status', scope: 'AI_SYSTEM', reference: 'QW24 Incident management',
    description: 'Reads each QW24 incident whose primary system is in scope, with its recorded status and severity.',
    applicability: 'Applies to each recorded incident. When none is recorded, NOT_DETERMINED (unrecorded incidents cannot be observed).', requiredSources: ['INCIDENTS'],
    evaluationLogic: 'OPEN_CONCERN while an incident is not CLOSED; DOCUMENTED once it is recorded CLOSED (closure is declared, not validated).',
    limitations: ['Incident severity and classification are recorded declarations.'] }),
  CHECK({ checkId: 'CA-J-02', domain: 'J', title: 'Incident response action follow-up', scope: 'AI_SYSTEM', reference: 'QW24 Incident response actions',
    description: 'Reads each QW24 response action of the incidents in scope with its recorded status and target date.',
    applicability: 'Applies to each recorded response action.', requiredSources: ['INCIDENTS'],
    evaluationLogic: 'OPEN_CONCERN while an action is open (overdue when its target date has passed); DOCUMENTED once recorded completed or cancelled with a reason (completion is not validated).',
    limitations: ['A missing target date is reported as not scheduled, never as overdue.'] }),
  CHECK({ checkId: 'CA-K-01', domain: 'K', title: 'Accountability for AI system ownership recorded', scope: 'AI_SYSTEM', reference: 'QW25 Operating model (RACI)',
    description: 'Reads the QW25 responsibility assignments for "AI system registration and ownership" in the system scope and compares the declared Accountable assignee with the QW11 owner (text only).',
    applicability: 'Applicable and recorded when any QW25 responsibility assignment exists; otherwise NOT_DETERMINED (no operating model is configured).', requiredSources: ['REGISTRY', 'OPERATING_MODEL'],
    evaluationLogic: 'DOCUMENTED when one Accountable is recorded and the declared names match; REVIEW_REQUIRED when the declared names differ or the Accountable role has no declared assignee; OPEN_CONCERN when conflicting Accountables are recorded; GAP_RECORDED when no Accountable is recorded.',
    limitations: ['Declared names are compared as text; no identity or organisational authority is determined. The QW11 owner is never changed.'] }),
  CHECK({ checkId: 'CA-K-02', domain: 'K', title: 'Governance escalation status', scope: 'AI_SYSTEM_OR_ENTERPRISE', reference: 'QW25 Escalations',
    description: 'Reads each QW25 escalation scoped to a system in scope (and, for an enterprise evaluation, enterprise-scoped escalations).',
    applicability: 'Applies to each recorded escalation.', requiredSources: ['OPERATING_MODEL'],
    evaluationLogic: 'OPEN_CONCERN while an escalation is not closed (past target when its target review date has passed); DOCUMENTED once recorded closed.',
    limitations: ['Closing an escalation never resolves its source record; QW26 never changes either.'] }),
  CHECK({ checkId: 'CA-K-03', domain: 'K', title: 'Governance follow-up action status', scope: 'AI_SYSTEM_OR_ENTERPRISE', reference: 'QW25 Follow-up actions',
    description: 'Reads each QW25 follow-up action scoped to a system in scope (and, for an enterprise evaluation, enterprise-scoped actions).',
    applicability: 'Applies to each recorded follow-up action.', requiredSources: ['OPERATING_MODEL'],
    evaluationLogic: 'OPEN_CONCERN while an action is open (overdue when its due date has passed); DOCUMENTED once recorded completed or cancelled with a reason (completion is not validated).',
    limitations: ['A missing due date is reported as not scheduled, never as overdue.'] }),
]);
export const CHECK_IDS = Object.freeze(CHECKS.map((c) => c.checkId));

/** Response boundary: what QW26 never does. Clients refuse any response whose boundary differs. */
export const CA_BOUNDARY = Object.freeze({
  overallVerdict: 'NONE', complianceDetermination: 'NOT_PERFORMED', certification: 'NOT_PERFORMED', auditOpinion: 'NOT_PERFORMED', legalDetermination: 'NOT_PERFORMED',
  readinessDetermination: 'NOT_PERFORMED', assuranceScore: 'NOT_COMPUTED', authorizationStatus: 'UNKNOWN', authorizationEffect: 'NONE', sourceRecordEffect: 'NONE',
  alertEffect: 'NONE', incidentEffect: 'NONE', actionEffect: 'NONE', reviewEffect: 'NONE', applicabilityEffect: 'NONE', escalationEffect: 'NONE', remediation: 'NONE',
  controlExecution: 'NONE', externalNotification: 'NONE', remoteFetching: 'NONE', backgroundScheduling: 'NONE', identity: IDENTITY_STATE,
});
export const CA_LIMITATIONS = Object.freeze([
  'An evaluation reads the records available at the moment it runs. Historical point-in-time reconstruction is not supported; earlier states are only those preserved in earlier snapshots.',
  'QW12 risk assessments are stored in a separate local database and are read immediately before the registry snapshot, not inside the same transaction.',
  'Source freshness compares the pinned revision / digest of each referenced record with its current value. Records created after an evaluation are only detected by re-evaluating (the snapshot boundary shows where new records exist).',
  'Freshness is not evidence adequacy. No freshness window is invented: where a source has no freshness policy, its recorded date is shown and adequacy is not determined.',
  'Recorded digests are those stored by the source module (e.g. QW14 evidence SHA-256 at submission, QW21 AI-BOM content SHA-256). QW26 does not re-hash source bytes and does not claim cryptographic verification of them.',
  'Owners, evaluators, reviewers and assignees are declared text; no identity, tenant or decision authority is verified.',
  'Bounded reads: at most 100 AI systems per evaluation and 50 subjects per check and system. Truncation is recorded as a limitation of the evaluation.',
  'The local SQLite history is append-only by triggers but is not tamper-proof against direct file access.',
]);
export const CA_METHODS = Object.freeze({
  health: 'COMPLETE: every planned source area was read and every check ran. PARTIAL: at least one source area could not be read; affected checks report SOURCE_UNAVAILABLE. FAILED: the registry (the population) could not be read; no observation was produced. COMPLETE is not a statement that the enterprise is compliant, safe or risk-free.',
  identity: 'An observation identity is the check, the AI system (or enterprise) and the subject record. Snapshots are compared by identity; a fingerprint over the category, condition, applicability and pinned source tokens detects change.',
  metrics: 'Metrics are counts with their population ("n of d"). A metric with an empty population is NOT_DETERMINED. No composite score is computed.',
  comparison: 'Two evaluations are directly comparable only when their scopes and check-set versions are equal. A condition that disappears is reported as "Condition no longer observed in this evaluation", never as remediated.',
});

// ---- limits ---------------------------------------------------------------------------------------------------
export const CA_LIMITS = Object.freeze({
  systemsPerEvaluation: 100, subjectsPerCheckPerSystem: 50, observationsPerEvaluation: 5000, pageDefault: 50, pageMax: 200, evaluationsListMax: 100,
  exportMaxBytes: 8 * 1024 * 1024, openConcernsPerType: 200, declaredEvaluatorMax: 120, noteMax: 500,
});
export const CA_MAX_REQUEST_BYTES = 4096;
export const ID_PATTERNS = Object.freeze({ evaluation: /^CAE-[0-9A-F]{16}$/, observation: /^CAO-[0-9A-F]{16}$/, system: /^AIS-[0-9A-F]{12}$/ });
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const ERR = (/** @type {string} */ code, /** @type {number} */ status, /** @type {string} */ message) => Object.freeze({ code: `CONTINUOUS_ASSURANCE_${code}`, status, message });
export const CA_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: ERR('INVALID_INPUT', 400, 'The continuous assurance request has invalid or missing fields.'),
  DETERMINATION_NOT_ACCEPTED: ERR('DETERMINATION_NOT_ACCEPTED', 400, 'Verdicts, scores, compliance, certification, readiness and legal determinations cannot be supplied: continuous assurance reports recorded conditions only.'),
  SOURCE_CHANGE_NOT_ACCEPTED: ERR('SOURCE_CHANGE_NOT_ACCEPTED', 400, 'Source records are never changed from continuous assurance (no alert acknowledgment, incident change, action completion, review outcome, applicability change or escalation resolution).'),
  ACTOR_NOT_ACCEPTED: ERR('ACTOR_NOT_ACCEPTED', 400, 'A verified identity cannot be supplied: the evaluator is recorded as a declared, unverified name.'),
  STATE_NOT_ACCEPTED: ERR('STATE_NOT_ACCEPTED', 400, 'Identifiers, timestamps, health, observations and digests are decided by the server.'),
  FETCH_NOT_SUPPORTED: ERR('FETCH_NOT_SUPPORTED', 400, 'URLs, file paths, connectors and remote fetching are not supported.'),
  CREDENTIAL_REFUSED: ERR('CREDENTIAL_REFUSED', 400, 'The content looks like a real credential. Synthetic demonstrations must never contain credentials. Nothing was recorded.'),
  LOCAL_ONLY: ERR('LOCAL_ONLY', 403, 'Continuous assurance is restricted to local loopback clients in this demonstration (no verified identity exists).'),
  NOT_FOUND: ERR('NOT_FOUND', 404, 'No continuous assurance record with this identifier is recorded.'),
  SYSTEM_NOT_FOUND: ERR('SYSTEM_NOT_FOUND', 404, 'The AI system is not a locally registered system.'),
  METHOD_NOT_ALLOWED: ERR('METHOD_NOT_ALLOWED', 405, 'This method is not supported for this resource.'),
  STALE_EVALUATION: ERR('STALE_EVALUATION', 409, 'A newer assurance evaluation of this scope was recorded after you opened the workspace. Review it before evaluating again.'),
  SUBMISSION_CONFLICT: ERR('SUBMISSION_CONFLICT', 409, 'This submission key was already used for a different request. Nothing was recorded.'),
  INCOMPATIBLE_SCOPE: ERR('INCOMPATIBLE_SCOPE', 409, 'The two evaluations cover different scopes, so they cannot be compared directly.'),
  CHECKSET_MISMATCH: ERR('CHECKSET_MISMATCH', 409, 'The two evaluations used different check-set versions, so their observations are not directly comparable.'),
  NOT_COMPARABLE: ERR('NOT_COMPARABLE', 409, 'Only evaluations that produced observations (not FAILED) can be compared, and the base must be the earlier evaluation.'),
  CAPACITY: ERR('CAPACITY', 409, 'The evaluation would exceed the local observation capacity. Narrow the scope to one AI system.'),
  EXPORT_TOO_LARGE: ERR('EXPORT_TOO_LARGE', 413, 'The export would exceed the local size limit. Export one AI system or a single kind.'),
  REQUEST_TOO_LARGE: ERR('REQUEST_TOO_LARGE', 413, 'The request body is too large.'),
  UNSUPPORTED_MEDIA_TYPE: ERR('UNSUPPORTED_MEDIA_TYPE', 415, 'Requests must be sent as application/json.'),
  UNAVAILABLE: ERR('UNAVAILABLE', 503, 'Continuous assurance storage is unavailable. Nothing was evaluated or shown as healthy.'),
  WRITE_FAILED: ERR('WRITE_FAILED', 503, 'The assurance evaluation could not be stored. Nothing was recorded.'),
});

// ---- validation -------------------------------------------------------------------------------------------------
/** Keys whose presence means the client is trying to supply a determination, a verified identity, server state or a source change. */
const DETERMINATION_KEYS = ['verdict', 'pass', 'fail', 'passed', 'failed', 'score', 'assuranceScore', 'compliant', 'compliance', 'complianceStatus', 'certified', 'certification', 'readiness',
  'ready', 'approved', 'authorized', 'authorization', 'legalDetermination', 'riskAccepted'];
const SOURCE_CHANGE_KEYS = ['acknowledge', 'acknowledgeAlerts', 'clearAlerts', 'resolve', 'resolveEscalations', 'closeIncidents', 'completeActions', 'remediate', 'remediation', 'updateSources',
  'applyChanges', 'reviewOutcome', 'applicability'];
const ACTOR_KEYS = ['verifiedEvaluator', 'verifiedActor', 'verified', 'evaluatorVerified', 'actor', 'actorId', 'userId', 'identity', 'tenantId', 'role', 'authority'];
const STATE_KEYS = ['evaluationId', 'evaluatedAt', 'requestedAt', 'health', 'observations', 'counts', 'contentSha256', 'checksetVersion', 'sources', 'sourceHealth'];
const FETCH_KEYS = ['url', 'uri', 'endpoint', 'webhook', 'path', 'filePath', 'connector'];

const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {Record<string, string>} fieldErrors @param {{ code: string, status: number, message: string }} [error] */
const invalid = (fieldErrors, error = CA_ERROR_CATALOG.INVALID_INPUT) => ({ ok: /** @type {const} */ (false), error, fieldErrors });

/**
 * POST /evaluations body: { scope: { kind: 'ENTERPRISE' } | { kind: 'AI_SYSTEM', systemId }, declaredEvaluator, expectedLatestEvaluationId, submissionKey, note? }
 * @param {unknown} body
 */
export function validateEvaluateRequest(body) {
  if (!isObj(body)) return invalid({ body: 'A JSON object is required.' });
  const b = /** @type {Record<string, any>} */ (body);
  const keys = Object.keys(b);
  const hit = (/** @type {string[]} */ list) => keys.find((k) => list.includes(k));
  if (hit(DETERMINATION_KEYS)) return invalid({ [/** @type {string} */ (hit(DETERMINATION_KEYS))]: 'Not accepted.' }, CA_ERROR_CATALOG.DETERMINATION_NOT_ACCEPTED);
  if (hit(SOURCE_CHANGE_KEYS)) return invalid({ [/** @type {string} */ (hit(SOURCE_CHANGE_KEYS))]: 'Not accepted.' }, CA_ERROR_CATALOG.SOURCE_CHANGE_NOT_ACCEPTED);
  if (hit(ACTOR_KEYS)) return invalid({ [/** @type {string} */ (hit(ACTOR_KEYS))]: 'Not accepted.' }, CA_ERROR_CATALOG.ACTOR_NOT_ACCEPTED);
  if (hit(STATE_KEYS)) return invalid({ [/** @type {string} */ (hit(STATE_KEYS))]: 'Decided by the server.' }, CA_ERROR_CATALOG.STATE_NOT_ACCEPTED);
  if (hit(FETCH_KEYS)) return invalid({ [/** @type {string} */ (hit(FETCH_KEYS))]: 'Not supported.' }, CA_ERROR_CATALOG.FETCH_NOT_SUPPORTED);
  const allowed = ['scope', 'declaredEvaluator', 'expectedLatestEvaluationId', 'submissionKey', 'note'];
  const unknown = keys.filter((k) => !allowed.includes(k));
  if (unknown.length) return invalid(Object.fromEntries(unknown.map((k) => [k, 'Unknown field.'])));
  /** @type {Record<string, string>} */
  const errors = {};
  /** @type {{ kind: 'ENTERPRISE' | 'AI_SYSTEM', systemId: string | null }} */
  let scope = { kind: 'ENTERPRISE', systemId: null };
  if (!isObj(b.scope)) errors.scope = 'Scope must be { "kind": "ENTERPRISE" } or { "kind": "AI_SYSTEM", "systemId": "AIS-…" }.';
  else {
    const s = /** @type {Record<string, any>} */ (b.scope);
    const extra = Object.keys(s).filter((k) => k !== 'kind' && k !== 'systemId');
    if (extra.length) errors.scope = `Unknown scope field: ${extra[0]}.`;
    else if (s.kind === 'ENTERPRISE') { if (s.systemId !== undefined && s.systemId !== null) errors.scope = 'An enterprise scope has no systemId.'; }
    else if (s.kind === 'AI_SYSTEM') { if (typeof s.systemId !== 'string' || !ID_PATTERNS.system.test(s.systemId)) errors.scope = 'An AI_SYSTEM scope needs a registered system id (AIS-…).'; else scope = { kind: 'AI_SYSTEM', systemId: s.systemId }; }
    else errors.scope = 'Scope kind must be ENTERPRISE or AI_SYSTEM.';
  }
  let evaluator = '';
  if (typeof b.declaredEvaluator !== 'string') errors.declaredEvaluator = 'Declare who is running the evaluation (2–120 characters, recorded unverified).';
  else {
    evaluator = normalizeText(b.declaredEvaluator, false);
    if (evaluator.length < 2 || evaluator.length > CA_LIMITS.declaredEvaluatorMax || FORBIDDEN_CHARS.test(b.declaredEvaluator)) errors.declaredEvaluator = 'Declared evaluator must be 2–120 printable characters.';
    else if (looksLikeCredential(evaluator)) return invalid({ declaredEvaluator: 'Looks like a credential.' }, CA_ERROR_CATALOG.CREDENTIAL_REFUSED);
  }
  /** @type {string | null} */
  let note = null;
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== 'string') errors.note = 'Note must be text.';
    else {
      note = normalizeText(b.note, true);
      if (note.length > CA_LIMITS.noteMax || FORBIDDEN_CHARS.test(b.note.replace(/\r?\n/g, ''))) errors.note = `Note must be at most ${CA_LIMITS.noteMax} printable characters.`;
      else if (looksLikeCredential(note)) return invalid({ note: 'Looks like a credential.' }, CA_ERROR_CATALOG.CREDENTIAL_REFUSED);
      else if (/\b(?:https?|file|ftp):\/\//i.test(note)) return invalid({ note: 'URLs are not supported.' }, CA_ERROR_CATALOG.FETCH_NOT_SUPPORTED);
      if (note === '') note = null;
    }
  }
  if (!Object.hasOwn(b, 'expectedLatestEvaluationId')) errors.expectedLatestEvaluationId = 'Send the latest evaluation id of this scope you have seen, or null for the first evaluation.';
  else if (b.expectedLatestEvaluationId !== null && (typeof b.expectedLatestEvaluationId !== 'string' || !ID_PATTERNS.evaluation.test(b.expectedLatestEvaluationId))) errors.expectedLatestEvaluationId = 'Must be an evaluation id (CAE-…) or null.';
  if (typeof b.submissionKey !== 'string' || !SUBMISSION_KEY_PATTERN.test(b.submissionKey)) errors.submissionKey = 'Submission key must be a lowercase UUID.';
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { scope, declaredEvaluator: evaluator, note, expectedLatestEvaluationId: /** @type {string | null} */ (b.expectedLatestEvaluationId), submissionKey: /** @type {string} */ (b.submissionKey) } };
}

/** @param {URLSearchParams} params @param {string[]} allowed */
function onlyKeys(params, allowed) {
  for (const k of params.keys()) if (!allowed.includes(k)) return invalid({ query: `Unsupported query parameter: ${k}.` });
  for (const k of allowed) if (params.getAll(k).length > 1) return invalid({ [k]: 'Repeated query parameter.' });
  return null;
}
/** @param {string | null} v @param {number} def @param {number} min @param {number} max */
const intParam = (v, def, min, max) => { if (v === null) return def; if (!/^\d{1,6}$/.test(v)) return NaN; const n = Number(v); return n < min || n > max ? NaN : n; };

/** Paging + optional filters. @param {URLSearchParams} params @param {string[]} filters */
export function validatePage(params, filters = []) {
  const bad = onlyKeys(params, ['limit', 'offset', ...filters]); if (bad) return bad;
  const limit = intParam(params.get('limit'), CA_LIMITS.pageDefault, 1, CA_LIMITS.pageMax);
  const offset = intParam(params.get('offset'), 0, 0, 1_000_000);
  /** @type {Record<string, string>} */
  const errors = {};
  if (Number.isNaN(limit)) errors.limit = `limit must be 1–${CA_LIMITS.pageMax}.`;
  if (Number.isNaN(offset)) errors.offset = 'offset must be a non-negative integer.';
  /** @type {Record<string, string | null>} */
  const f = {};
  for (const k of filters) {
    const v = params.get(k);
    f[k] = v;
    if (v === null) continue;
    if (k === 'systemId' && !ID_PATTERNS.system.test(v)) errors.systemId = 'systemId must be a registered system id (AIS-…).';
    if (k === 'category' && !OBSERVATION_CATEGORIES.includes(v)) errors.category = `category must be one of ${OBSERVATION_CATEGORIES.join(', ')}.`;
    if (k === 'domain' && !Object.hasOwn(DOMAINS, v)) errors.domain = 'domain must be one of A–K.';
    if (k === 'checkId' && !CHECK_IDS.includes(v)) errors.checkId = 'Unknown check id.';
    if (k === 'scope' && v !== 'ENTERPRISE' && !ID_PATTERNS.system.test(v)) errors.scope = 'scope must be ENTERPRISE or a registered system id.';
    if (k === 'attention' && v !== 'true') errors.attention = 'attention must be "true" when present.';
  }
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { limit, offset, filters: f } };
}
/** @param {URLSearchParams} params */
export function validateCompareQuery(params, withFormat = false) {
  const bad = onlyKeys(params, withFormat ? ['base', 'target', 'format'] : ['base', 'target']); if (bad) return bad;
  /** @type {Record<string, string>} */
  const errors = {};
  const base = params.get('base'), target = params.get('target');
  if (!base || !ID_PATTERNS.evaluation.test(base)) errors.base = 'base must be an evaluation id (CAE-…).';
  if (!target || !ID_PATTERNS.evaluation.test(target)) errors.target = 'target must be an evaluation id (CAE-…).';
  if (base && target && base === target) errors.target = 'Choose two different evaluations.';
  const format = params.get('format') ?? 'json';
  if (withFormat && format !== 'json' && format !== 'csv') errors.format = 'format must be json or csv.';
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { base: /** @type {string} */ (base), target: /** @type {string} */ (target), format: /** @type {'json' | 'csv'} */ (format) } };
}
export const EXPORT_KINDS = Object.freeze(['snapshot', 'summary', 'observations', 'sources']);
/** @param {URLSearchParams} params */
export function validateExportQuery(params) {
  const bad = onlyKeys(params, ['format', 'kind', 'systemId']); if (bad) return bad;
  /** @type {Record<string, string>} */
  const errors = {};
  const format = params.get('format') ?? 'json', kind = params.get('kind') ?? 'snapshot', systemId = params.get('systemId');
  if (format !== 'json' && format !== 'csv') errors.format = 'format must be json or csv.';
  if (!EXPORT_KINDS.includes(kind)) errors.kind = `kind must be one of ${EXPORT_KINDS.join(', ')}.`;
  if (kind === 'snapshot' && format === 'csv') errors.format = 'The full snapshot is exported as JSON; use kind=summary, observations or sources for CSV.';
  if (systemId !== null && !ID_PATTERNS.system.test(systemId)) errors.systemId = 'systemId must be a registered system id (AIS-…).';
  if (systemId !== null && (kind === 'summary')) errors.systemId = 'The summary covers the whole evaluation; filter observations or sources by system instead.';
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { format: /** @type {'json' | 'csv'} */ (format), kind: /** @type {'snapshot' | 'summary' | 'observations' | 'sources'} */ (kind), systemId } };
}
/** @param {URLSearchParams} params */
export function validateOpenConcernsQuery(params) {
  const bad = onlyKeys(params, ['systemId']); if (bad) return bad;
  const systemId = params.get('systemId');
  if (systemId !== null && !ID_PATTERNS.system.test(systemId)) return invalid({ systemId: 'systemId must be a registered system id (AIS-…).' });
  return { ok: /** @type {const} */ (true), value: { systemId } };
}
