/**
 * QUICKWIN-22 — client helpers for third-party AI risk management & supplier dependency assurance.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an inconsistent response (a supplier,
 * offering, subprocessor or dependency presented as verified, a dependency whose runtime use is presented as confirmed,
 * a verified actor, a boundary that claims supplier approval or an effect on risk / authorization, an exposure result
 * carrying a composite score, a derived assessment whose digest did not verify, a calculable measure with a zero
 * denominator) is reported as an error — never displayed or repaired. Wording rules:
 *   - suppliers and offerings are "recorded" / "declared" — supplier evidence is never "verified" or "certified";
 *   - questionnaire answers are supplier-REPORTED; contractual controls are declarations, never "enforceable";
 *   - exposure and concentration are "recorded" indicators with stated denominators — never a score or an approval;
 *   - impact lists "potentially affected systems" from recorded dependencies — no outage is predicted;
 *   - a review disposition is a local note — never supplier approval.
 * Untrusted text (names, descriptions, rationales, notes) is returned as plain strings for React text nodes — never HTML.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';
import { withQuery } from './aiLineageClient.mjs';

export { withQuery };
/** @param {string} systemId @param {string} [kind] @param {string} [id] @param {string} [sub] @param {string | number} [rev] */
export const tprPath = (systemId, kind, id, sub, rev) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/third-party-risk${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}${sub ? '/' + sub : ''}${rev !== undefined ? '/' + encodeURIComponent(String(rev)) : ''}`;
/** @param {'suppliers' | 'concentration' | 'questionnaire' | 'export'} kind @param {string} [supplierId] @param {'offerings' | 'subprocessors' | 'impact'} [sub] @param {string} [itemId] */
export const tprDirPath = (kind, supplierId, sub, itemId) => `${REGISTRY_PATH}/third-party-${kind}${supplierId ? '/' + encodeURIComponent(supplierId) : ''}${sub ? '/' + sub : ''}${itemId ? '/' + encodeURIComponent(itemId) : ''}`;

export const CLASSIFICATION_LABELS = Object.freeze({
  FOUNDATION_MODEL_PROVIDER: 'Foundation-model provider', MODEL_INFERENCE_API_PROVIDER: 'Model inference API provider', AI_CLOUD_HOSTING_PROVIDER: 'AI cloud / hosting provider', EMBEDDING_SERVICE: 'Embedding service',
  VECTOR_DATABASE_RETRIEVAL_PROVIDER: 'Vector database / retrieval provider', EXTERNAL_TRAINING_DATA_PROVIDER: 'External training-data provider', AI_DEVELOPMENT_MLOPS_PLATFORM: 'AI development / MLOps platform',
  AGENT_TOOL_PROVIDER: 'Agent tool provider', DATA_ANNOTATION_PROVIDER: 'Data annotation provider', OPEN_SOURCE_MAINTAINER: 'Open-source maintainer', OTHER_AI_SERVICE: 'Other AI service',
});
export const SUPPLIER_STATUS_LABELS = Object.freeze({ PROSPECTIVE: 'Prospective', ACTIVE: 'Active relationship', UNDER_REVIEW: 'Under review', EXITING: 'Exiting', RETIRED: 'Retired (recorded)' });
export const CRITICALITY_LABELS = Object.freeze({ NOT_ASSESSED: 'Not assessed (unknown)', LOW: 'Low', MODERATE: 'Moderate', HIGH: 'High', CRITICAL: 'Critical' });
export const DISCLOSURE_LABELS = Object.freeze({ NOT_EVALUATED: 'Not evaluated', UNKNOWN: 'Unknown', DECLARED_NONE: 'Declared: none', DECLARED_LIST_PROVIDED: 'Declared: list provided' });
export const PROVENANCE_LABELS = Object.freeze({ USER_DECLARED: 'User declared', IMPORTED_UNVERIFIED: 'Imported — unverified' });
export const OFFERING_TYPE_LABELS = Object.freeze({
  HOSTED_LLM_API: 'Hosted LLM API', EMBEDDING_API: 'Embedding API', MODEL_HOSTING: 'Model hosting', MANAGED_VECTOR_SEARCH: 'Managed vector search', TRAINING_DATA: 'Training data', EXTERNAL_KNOWLEDGE_DATA: 'External knowledge data',
  MLOPS_PLATFORM: 'MLOps platform', AGENT_TOOL_API: 'Agent tool API', DATA_ANNOTATION: 'Data annotation', OPEN_SOURCE_COMPONENT: 'Open-source component', OTHER_AI_SERVICE: 'Other AI service',
});
export const DEPLOYMENT_LABELS = Object.freeze({ SAAS_API: 'SaaS API', MANAGED_CLOUD_SERVICE: 'Managed cloud service', CUSTOMER_HOSTED: 'Customer hosted', DATA_DELIVERY: 'Data delivery', LIBRARY_OR_PACKAGE: 'Library or package', OTHER_DECLARED: 'Other (declared)', NOT_DECLARED: 'Not declared' });
export const PROCESSING_ROLE_LABELS = Object.freeze({ PROCESSOR_DECLARED: 'Processor (declared)', SUBPROCESSOR_DECLARED: 'Subprocessor (declared)', INDEPENDENT_CONTROLLER_DECLARED: 'Independent controller (declared)', NO_PERSONAL_DATA_DECLARED: 'No personal data (declared)', NOT_DETERMINED: 'Not determined' });
export const OFFERING_STATUS_LABELS = Object.freeze({ ACTIVE: 'Active', DEPRECATED_DECLARED: 'Deprecated (declared)', RETIRED: 'Retired (recorded)' });
export const ROLE_LABELS = Object.freeze({
  PRIMARY_INFERENCE: 'Primary inference', FALLBACK_INFERENCE: 'Fallback inference', EMBEDDING_GENERATION: 'Embedding generation', RETRIEVAL_STORE: 'Retrieval store', TRAINING_DATA_SOURCE: 'Training-data source',
  KNOWLEDGE_DATA_SOURCE: 'Knowledge-data source', MODEL_HOSTING: 'Model hosting', DEVELOPMENT_PLATFORM: 'Development platform', AGENT_TOOL: 'Agent tool', DATA_LABELING: 'Data labeling', OTHER_DECLARED: 'Other (declared)',
});
export const REQUIREMENT_LABELS = Object.freeze({ MANDATORY: 'Mandatory', OPTIONAL: 'Optional' });
export const DATA_USE_LABELS = Object.freeze({
  NO_CUSTOMER_DATA_DECLARED: 'No customer data (declared)', SYNTHETIC_DATA_ONLY: 'Synthetic data only', INTERNAL_NON_PERSONAL_DATA: 'Internal non-personal data', CONFIDENTIAL_BUSINESS_DATA: 'Confidential business data',
  PERSONAL_DATA_DECLARED: 'Personal data (declared)', SENSITIVE_PERSONAL_DATA_DECLARED: 'Sensitive personal data (declared)', NOT_DETERMINED: 'Not determined',
});
export const ALTERNATIVE_LABELS = Object.freeze({ ALTERNATIVE_DECLARED: 'Alternative declared', NO_ALTERNATIVE_DECLARED: 'No alternative declared', NOT_EVALUATED: 'Not evaluated' });
export const RECORD_STATUS_LABELS = Object.freeze({ ACTIVE: 'Active', RETIRED_RECORDED: 'Retired (recorded)' });
export const RESPONSE_LABELS = Object.freeze({ YES_REPORTED: 'Yes (supplier reported)', NO_REPORTED: 'No (supplier reported)', PARTIALLY_REPORTED: 'Partially (supplier reported)', UNKNOWN: 'Unknown', NOT_EVALUATED: 'Not evaluated', NOT_APPLICABLE_DECLARED: 'Not applicable (declared)' });
export const CONTROL_STATUS_LABELS = Object.freeze({ DOCUMENTED_DECLARATION: 'Documented (declared)', NOT_DOCUMENTED: 'Not documented', NOT_EVALUATED: 'Not evaluated', EXCEPTION_RECORDED: 'Exception recorded', NOT_APPLICABLE_DECLARED: 'Not applicable (declared)' });
export const DISPOSITION_LABELS = Object.freeze({ NOT_REVIEWED: 'Not reviewed', REVIEWED_NO_FURTHER_ACTION_RECORDED: 'Reviewed — no further action recorded', FOLLOW_UP_REQUIRED: 'Follow-up required', ESCALATION_RECORDED: 'Escalation recorded', EXIT_PLANNING_RECORDED: 'Exit planning recorded' });
export const SUBPROCESSOR_ROLE_LABELS = Object.freeze({ MODEL_HOSTING: 'Model hosting', INFRASTRUCTURE_HOSTING: 'Infrastructure hosting', DATA_STORAGE: 'Data storage', MODEL_PROVIDER: 'Model provider', SUPPORT_SERVICES: 'Support services', OTHER_DECLARED: 'Other (declared)' });
export const BASIS_LABELS = Object.freeze({ SUPPLIER_DISCLOSURE_DECLARED: 'Supplier disclosure (declared)', CONTRACT_SCHEDULE_DECLARED: 'Contract schedule (declared)', ASSESSMENT_RESPONSE_DECLARED: 'Assessment response (declared)', OTHER_DECLARED: 'Other (declared)' });
export const EXPOSURE_LABELS = Object.freeze({ NOT_DETERMINED: 'Not determined', LOW_RECORDED_EXPOSURE: 'Low recorded exposure', ELEVATED_RECORDED_EXPOSURE: 'Elevated recorded exposure', HIGH_RECORDED_EXPOSURE: 'High recorded exposure' });
export const COMPLETENESS_LABELS = Object.freeze({ COMPLETE_RECORDED: 'All questions answered (recorded)', PARTIAL: 'Assessment incomplete', INSUFFICIENT: 'Assessment incomplete — insufficient responses' });
export const CURRENCY_LABELS = Object.freeze({ CURRENT_RECORDED: 'Current (recorded)', REASSESSMENT_DUE: 'Reassessment due', CONTEXT_CHANGED: 'Context changed since assessment', REASSESSMENT_DATE_NOT_DECLARED: 'Reassessment date not declared' });
export const LINK_STATE_LABELS = Object.freeze({ AVAILABLE: 'Available (not verified)', WITHDRAWN: 'Withdrawn', SUPERSEDED: 'Superseded', INTEGRITY_CHECK_FAILED: 'Integrity check failed', EXPIRED_DECLARED: 'Expired (declared date)', NOT_FOUND: 'Not found' });
export const ADEQUACY_LABELS = Object.freeze({ NOT_REQUIRED: 'No evidence expected', EVIDENCE_AVAILABLE: 'Evidence linked (not verified)', EVIDENCE_NOT_LINKED: 'Required evidence not linked', EVIDENCE_UNAVAILABLE: 'Supplier evidence unavailable', NOT_APPLICABLE: '—' });
export const DIMENSION_LABELS = Object.freeze({
  dataSensitivity: 'Data sensitivity (declared data use)', dependencyCriticality: 'Dependency criticality', securityUncertainty: 'Security uncertainty', modelDataTransparency: 'Model / data transparency',
  subprocessorVisibility: 'Subprocessor visibility', contractualEvidenceGaps: 'Contractual evidence gaps', operationalContinuity: 'Operational continuity', exitPortability: 'Exit / portability',
});
export const RULE_TEXT = Object.freeze({
  'GMR-TPR-001': 'Mandatory supplier dependency without a recorded assessment', 'GMR-TPR-002': 'Required supplier evidence not linked or unavailable', 'GMR-TPR-003': 'Reassessment due',
  'GMR-TPR-004': 'Recorded contractual gap on a material dependency', 'GMR-TPR-005': 'Recorded concentration at or above the threshold',
});

export const SUPPLIER_NOTE = 'Recorded supplier — supplier evidence not verified. A supplier record shows only that someone recorded it here: it does not prove the supplier exists as a legal entity, provides the service, hosts it in any location, holds any certification or processes data as declared.';
export const DEPENDENCY_NOTE = 'Declared AI service — runtime use not confirmed. Linking an offering to this AI system records supplier metadata; it is not a verified infrastructure integration, and a QW21 lineage link is an explicit identifier reference, never a name match.';
export const ANSWER_NOTE = 'Answers record what the supplier reported. They are never independently verified, and linked evidence does not make a reported claim true.';
export const CONTROL_NOTE = 'Declared contractual and data-processing controls. PRASASTEK AI does not read or interpret contracts and never concludes that a declared term is enforceable, adequate or legally applicable.';
export const INDICATOR_NOTE = 'Recorded exposure indicators: documented, per-dimension calculations over declared and supplier-reported inputs. No composite score is calculated; nothing here approves a supplier or validates supplier risk.';
export const CONCENTRATION_NOTE = 'Recorded concentration: counts of recorded dependencies with stated denominators. Provider groups are aggregated only when declared. A count does not by itself prove operational failure risk.';
export const IMPACT_NOTE = 'Potentially affected systems based on recorded dependencies and declared subprocessor relationships. No outage, failure or service change is predicted or confirmed.';
export const DISPOSITION_NOTE = 'A review disposition is a local note only — it is not supplier approval and changes no risk decision, review outcome or authorization (Unknown).';
export const OBSERVATIONAL_NOTE = 'Third-party records never change the risk decision, control mappings, evidence, governance reviews, monitoring results, lineage records or authorization (Unknown), and nothing is fetched, crawled or discovered externally.';

/** @param {Record<string, string>} labels @param {unknown} v */
export const labelOf = (labels, v) => (typeof v === 'string' && Object.hasOwn(labels, v) ? labels[v] : String(v ?? '—'));

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ID = Object.freeze({ supplier: /^TPS-[0-9A-F]{16}$/, offering: /^TPO-[0-9A-F]{16}$/, dependency: /^TPD-[0-9A-F]{16}$/, assessment: /^TPA-[0-9A-F]{16}$/, subprocessor: /^TPX-[0-9A-F]{16}$/ });
const EVD = /^EVD-[0-9A-F]{16}$/;
const LCM = /^LCM-[0-9A-F]{16}$/;
const SHA = /^[0-9a-f]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const FORBIDDEN_KEYS = ['score', 'riskScore', 'vendorRiskScore', 'trustScore', 'overallScore', 'approved', 'approvedSupplier', 'certified', 'compliant'];
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';
const iso = (/** @type {unknown} */ v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const count = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
const pos = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 1;
const has = (/** @type {Record<string, unknown>} */ o, /** @type {unknown} */ k) => str(k) && Object.hasOwn(o, k);
const optDate = (/** @type {unknown} */ v) => v === null || (str(v) && DATE.test(v));
/** A record by an unverified local actor, marked as a declaration. @param {Record<string, any>} x */
const declared = (x) => x.recordedBy === null && x.actorVerification === 'unverified' && x.verification === 'NOT_VERIFIED' && x.recordBasis === 'RECORDED_DECLARATION';
/** No forged approval / score field anywhere at this level. @param {Record<string, any>} x */
const noForged = (x) => FORBIDDEN_KEYS.every((k) => !Object.hasOwn(x, k));
/** @param {any} d */
export const boundaryOk = (d) => isObj(d) && isObj(d.boundary) && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.riskDecisionEffect === 'NONE' && d.boundary.authorizationEffect === 'NONE'
  && d.boundary.supplierApproval === 'NOT_SUPPORTED' && d.boundary.supplierVerification === 'NOT_SUPPORTED' && d.boundary.certificationVerification === 'NOT_SUPPORTED' && d.boundary.externalDiscovery === 'NONE'
  && d.boundary.actorIdentity === 'UNVERIFIED';

/** @param {any} s */
export function isSupplier(s) {
  return isObj(s) && str(s.supplierId) && ID.supplier.test(s.supplierId) && pos(s.currentRevision) && str(s.name) && has(CLASSIFICATION_LABELS, s.classification) && has(SUPPLIER_STATUS_LABELS, s.relationshipStatus)
    && has(CRITICALITY_LABELS, s.criticality) && has(DISCLOSURE_LABELS, s.subprocessorDisclosure) && has(PROVENANCE_LABELS, s.provenanceType) && Array.isArray(s.declaredAliases) && s.declaredAliases.every(str)
    && (s.declaredProviderGroup === null || str(s.declaredProviderGroup)) && (s.declaredJurisdiction === null || str(s.declaredJurisdiction)) && str(s.relationshipOwner) && declared(s) && noForged(s);
}
/** @param {any} o */
export function isOffering(o) {
  return isObj(o) && str(o.offeringId) && ID.offering.test(o.offeringId) && str(o.supplierId) && ID.supplier.test(o.supplierId) && pos(o.currentRevision) && str(o.name) && has(OFFERING_TYPE_LABELS, o.offeringType)
    && has(OFFERING_STATUS_LABELS, o.offeringStatus) && has(DEPLOYMENT_LABELS, o.deploymentModel) && has(PROCESSING_ROLE_LABELS, o.dataProcessingRole) && has(CRITICALITY_LABELS, o.operationalCriticality)
    && (o.declaredVersion === null || str(o.declaredVersion)) && declared(o) && noForged(o);
}
/** @param {any} x */
export function isSubprocessor(x) {
  if (!(isObj(x) && str(x.subprocessorId) && ID.subprocessor.test(x.subprocessorId) && str(x.supplierId) && ID.supplier.test(x.supplierId) && pos(x.currentRevision) && has(RECORD_STATUS_LABELS, x.declarationStatus)
    && has(SUBPROCESSOR_ROLE_LABELS, x.role) && has(BASIS_LABELS, x.basis) && str(x.subprocessorName) && ['REGISTERED_SUPPLIER', 'UNRESOLVED_DECLARED_NAME'].includes(x.resolution) && declared(x))) return false;
  // A registered subprocessor carries its supplier id; an unresolved declared name never does (never matched by name).
  return (x.resolution === 'REGISTERED_SUPPLIER') === (str(x.subprocessorSupplierId) && ID.supplier.test(x.subprocessorSupplierId)) && x.subprocessorSupplierId !== x.supplierId;
}
/** @param {any} d */
export function isDependency(d) {
  return isObj(d) && str(d.dependencyId) && ID.dependency.test(d.dependencyId) && str(d.systemId) && SYSTEM_ID.test(d.systemId) && ID.supplier.test(String(d.supplierId)) && ID.offering.test(String(d.offeringId))
    && pos(d.currentRevision) && has(RECORD_STATUS_LABELS, d.dependencyStatus) && has(ROLE_LABELS, d.dependencyRole) && has(CRITICALITY_LABELS, d.materiality) && has(REQUIREMENT_LABELS, d.requirement)
    && has(DATA_USE_LABELS, d.dataUseContext) && has(ALTERNATIVE_LABELS, d.alternativeProvider) && (d.lineageComponentId === null || (str(d.lineageComponentId) && LCM.test(d.lineageComponentId)))
    && (d.evidenceId === null || (str(d.evidenceId) && EVD.test(d.evidenceId))) && has(PROVENANCE_LABELS, d.provenanceType) && d.runtimeConfirmation === 'NOT_CONFIRMED' && str(d.supplierName) && str(d.offeringName)
    && declared(d) && noForged(d);
}
/** A measure: value is null exactly when the denominator is zero. @param {any} m */
export function isMeasure(m) {
  return isObj(m) && count(m.numerator) && count(m.denominator) && str(m.definition) && (m.denominator === 0 ? m.value === null && m.calculable === false : typeof m.value === 'number' && m.value >= 0 && m.value <= 1 && m.calculable === true);
}
/** Exposure indicators: every dimension has a known level; no composite score anywhere. @param {any} x */
export function isExposure(x) {
  return isObj(x) && str(x.calculationVersion) && isObj(x.dimensions) && Object.keys(DIMENSION_LABELS).every((k) => isObj(x.dimensions[k]) && has(EXPOSURE_LABELS, x.dimensions[k].level))
    && isObj(x.assessmentCompleteness) && has(COMPLETENESS_LABELS, x.assessmentCompleteness.level) && count(x.assessmentCompleteness.numerator) && count(x.assessmentCompleteness.denominator) && noForged(x);
}
/** @param {any} c */
const isCurrency = (c) => isObj(c) && has(CURRENCY_LABELS, c.currency) && typeof c.reassessmentOverdue === 'boolean' && (c.currency === 'REASSESSMENT_DUE') === c.reassessmentOverdue && Array.isArray(c.contextChanges)
  && (c.currency !== 'CONTEXT_CHANGED' || c.contextChanges.length > 0);
/** @param {any} l */
const isLink = (l) => isObj(l) && str(l.evidenceId) && EVD.test(l.evidenceId) && has(LINK_STATE_LABELS, l.liveState) && l.claimVerification === 'NOT_VERIFIED' && optDate(l.declaredIssuedOn) && optDate(l.declaredExpiresOn);
/**
 * One assessment revision view. VERIFIED → derivable with states, exposure and gaps; DIGEST_MISMATCH → nothing derived.
 * @param {any} v
 */
export function isAssessmentView(v) {
  if (!(isObj(v) && str(v.assessmentId) && ID.assessment.test(v.assessmentId) && pos(v.revision) && SYSTEM_ID.test(String(v.systemId)) && ID.dependency.test(String(v.dependencyId)) && isObj(v.pinned)
    && str(v.contentSha256) && SHA.test(v.contentSha256) && ['VERIFIED', 'DIGEST_MISMATCH'].includes(v.integrity) && has(DISPOSITION_LABELS, v.reviewDisposition) && optDate(v.nextReassessmentDate)
    && Array.isArray(v.evidenceLinks) && v.evidenceLinks.every(isLink) && v.recordedBy === null && v.actorVerification === 'unverified' && iso(v.recordedAt) && noForged(v))) return false;
  if (v.integrity !== 'VERIFIED') return v.derivable === false && v.content === null;
  return v.derivable === true && isObj(v.content) && Array.isArray(v.answerStates) && v.answerStates.every((/** @type {any} */ s) => isObj(s) && has(RESPONSE_LABELS, s.response) && has(ADEQUACY_LABELS, s.evidenceAdequacy))
    && Array.isArray(v.controlStates) && v.controlStates.every((/** @type {any} */ s) => isObj(s) && has(CONTROL_STATUS_LABELS, s.status) && has(ADEQUACY_LABELS, s.evidenceAdequacy)) && isExposure(v.exposure) && isObj(v.gaps);
}
/** @param {any} a */
const isAssessmentSummary = (a) => a === null || (isObj(a) && ID.assessment.test(String(a.assessmentId)) && pos(a.currentRevision) && ['VERIFIED', 'DIGEST_MISMATCH'].includes(a.integrity) && has(DISPOSITION_LABELS, a.reviewDisposition)
  && (a.integrity !== 'VERIFIED' || (isCurrency(a.currency) && isObj(a.completeness) && has(COMPLETENESS_LABELS, a.completeness.level) && isObj(a.exposureLevels)
    && Object.values(a.exposureLevels).every((l) => has(EXPOSURE_LABELS, l)))) && noForged(a));

// ---- outcome classification -------------------------------------------------------------------------
/** Human-readable message for a failed request (never a fabricated success). @param {any} o @param {string} what */
export function failureMessage(o, what) {
  if (o.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded or saved.`;
  if (o.kind === 'http') return isObj(o.data) && str(o.data.error) ? o.data.error : `The local API rejected the request (HTTP ${o.status}).`;
  if (o.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
/** @param {string} what */
const bad = (what) => ({ ok: /** @type {const} */ (false), message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null, fieldErrors: null, existingId: null });
/** @param {any} o @param {string} what */
const failed = (o, what) => {
  const d = o.kind === 'http' && isObj(o.data) ? o.data : null;
  return { ok: /** @type {const} */ (false), message: failureMessage(o, what), code: d && str(d.code) ? d.code : null, fieldErrors: d && isObj(d.fieldErrors) ? d.fieldErrors : null,
    existingId: d && str(d.existingId) ? d.existingId : null, cycle: d && Array.isArray(d.cycle) ? d.cycle : null };
};
/** @template T @param {T} result */
const good = (result) => ({ ok: /** @type {const} */ (true), result });
/** @param {any} o @param {string} what @param {(d: any) => boolean} check */
const classify = (o, what, check) => { if (!o.ok) return failed(o, what); return isObj(o.data) && check(o.data) ? good(o.data) : bad(what); };

/** @param {any} o */
export const classifyTprSupplierListOutcome = (o) => classify(o, 'the supplier directory', (d) => Array.isArray(d.suppliers) && d.suppliers.every((/** @type {any} */ s) => isSupplier(s) && count(s.offeringCount) && count(s.activeDependencies))
  && count(d.total) && boundaryOk(d) && isObj(d.settings));
/** @param {any} o @param {string} supplierId */
export const classifyTprSupplierDetailOutcome = (o, supplierId) => classify(o, 'the supplier', (d) => isSupplier(d.supplier) && d.supplier.supplierId === supplierId && Array.isArray(d.revisions)
  && d.revisions.every((/** @type {any} */ r) => isObj(r) && r.supplierId === supplierId && pos(r.revision) && ['RECORDED', 'REVISED', 'RETIRED'].includes(r.eventType) && declared(r))
  && Array.isArray(d.offerings) && d.offerings.every((/** @type {any} */ x) => isOffering(x) && x.supplierId === supplierId) && Array.isArray(d.subprocessors) && d.subprocessors.every(isSubprocessor)
  && Array.isArray(d.declaredAsSubprocessorBy) && isObj(d.dependencySummary) && Array.isArray(d.dependencySummary.linkedSystems)
  && d.dependencySummary.linkedSystems.every((/** @type {any} */ l) => isObj(l) && SYSTEM_ID.test(String(l.systemId)) && ID.dependency.test(String(l.dependencyId)) && l.runtimeConfirmation === 'NOT_CONFIRMED') && boundaryOk(d));
/** @param {any} o @param {string} offeringId */
export const classifyTprOfferingDetailOutcome = (o, offeringId) => classify(o, 'the offering', (d) => isOffering(d.offering) && d.offering.offeringId === offeringId && Array.isArray(d.revisions)
  && d.revisions.every((/** @type {any} */ r) => isObj(r) && r.offeringId === offeringId && pos(r.revision) && declared(r)) && boundaryOk(d));
/** @param {any} o */
export const classifyTprConcentrationOutcome = (o) => classify(o, 'the concentration analysis', (d) => {
  const c = d.concentration;
  return isObj(c) && count(c.threshold) && isObj(c.denominators) && count(c.denominators.systemsWithAnyActiveDependency) && isObj(c.exclusions) && Array.isArray(c.suppliers)
    && c.suppliers.every((/** @type {any} */ r) => isObj(r) && ID.supplier.test(String(r.supplierId)) && isMeasure(r.systemsWithActiveDependency) && isMeasure(r.mandatoryDependencies) && isMeasure(r.singleProviderDependencies)
      && isMeasure(r.unknownCriticality) && typeof r.thresholdReached === 'boolean' && r.thresholdReached === (r.systemsWithMandatoryDependency >= c.threshold) && r.systemsWithActiveDependency.denominator === c.denominators.systemsWithAnyActiveDependency)
    && Array.isArray(c.providerGroups) && c.providerGroups.every((/** @type {any} */ g) => isObj(g) && g.basis === 'DECLARED_PROVIDER_GROUP') && boundaryOk(d) && noForged(c);
});
/** @param {any} o @param {string} supplierId */
export const classifyTprImpactOutcome = (o, supplierId) => classify(o, 'the impact analysis', (d) => {
  const i = d.impact;
  return isObj(i) && i.supplierId === supplierId && Array.isArray(i.potentiallyAffectedSystems) && i.potentiallyAffectedSystems.every((/** @type {any} */ s) => isObj(s) && SYSTEM_ID.test(String(s.systemId)) && Array.isArray(s.paths) && s.paths.length > 0
    && s.paths.every((/** @type {any} */ p) => ['DIRECT_RECORDED_DEPENDENCY', 'VIA_DECLARED_SUBPROCESSOR'].includes(p.basis) && (p.basis === 'DIRECT_RECORDED_DEPENDENCY') === (p.depth === 0)))
    && count(i.directSystems) && count(i.indirectOnlySystems) && i.directSystems + i.indirectOnlySystems === i.potentiallyAffectedSystems.length && ['COMPLETE_FOR_RECORDED_DATA', 'INCOMPLETE'].includes(i.completeness)
    && Array.isArray(i.unresolvedDeclaredSubprocessors) && isObj(i.lineage) && boundaryOk(d);
});
/** @param {any} o */
export const classifyTprQuestionnaireOutcome = (o) => classify(o, 'the questionnaire', (d) => isObj(d.current) && d.current.integrity === 'VERIFIED' && isObj(d.current.questionnaire) && Array.isArray(d.current.questionnaire.questions)
  && isObj(d.current.controlCatalog) && Array.isArray(d.current.controlCatalog.controls) && Array.isArray(d.versions) && str(d.currentVersion) && boundaryOk(d));
/** @param {any} o @param {string} systemId */
export const classifyTprOverviewOutcome = (o, systemId) => classify(o, 'the third-party AI risk overview', (d) => d.systemId === systemId && Array.isArray(d.dependencies)
  && d.dependencies.every((/** @type {any} */ x) => isDependency(x) && x.systemId === systemId && isAssessmentSummary(x.assessment ?? null)) && isObj(d.counts) && count(d.counts.active) && count(d.counts.withoutAssessment)
  && d.counts.dependencies === d.dependencies.length && Array.isArray(d.ruleIds) && boundaryOk(d) && isObj(d.settings) && Array.isArray(d.limitations));
/** @param {any} o @param {string} dependencyId */
export const classifyTprDependencyDetailOutcome = (o, dependencyId) => classify(o, 'the dependency', (d) => isDependency(d.dependency) && d.dependency.dependencyId === dependencyId && Array.isArray(d.revisions)
  && d.revisions.every((/** @type {any} */ r) => isObj(r) && r.dependencyId === dependencyId && pos(r.revision) && r.recordedBy === null && r.actorVerification === 'unverified') && isAssessmentSummary(d.assessment ?? null) && boundaryOk(d));
/** @param {any} o @param {string} assessmentId */
export const classifyTprAssessmentOutcome = (o, assessmentId) => classify(o, 'the supplier assessment', (d) => d.assessmentId === assessmentId && pos(d.currentRevision) && isAssessmentView(d.latest) && d.latest.revision === d.currentRevision
  && (d.latest.integrity !== 'VERIFIED' || isCurrency(d.latest.currency)) && Array.isArray(d.revisions) && d.revisions.length === d.currentRevision && boundaryOk(d));
/** @param {any} o @param {string} assessmentId @param {number} revision */
export const classifyTprAssessmentRevisionOutcome = (o, assessmentId, revision) => classify(o, 'the assessment revision', (d) => isAssessmentView(d.revision) && d.revision.assessmentId === assessmentId && d.revision.revision === revision && boundaryOk(d));
/** @param {any} o @param {string} systemId */
export const classifyTprLineageCandidatesOutcome = (o, systemId) => classify(o, 'the QW21 lineage components', (d) => d.systemId === systemId && Array.isArray(d.candidates)
  && d.candidates.every((/** @type {any} */ c) => isObj(c) && str(c.componentId) && LCM.test(c.componentId) && str(c.displayName)));
/** @param {any} o @param {string} systemId */
export const classifyTprMonitoringOutcome = (o, systemId) => classify(o, 'the third-party monitoring status', (d) => d.systemId === systemId && typeof d.available === 'boolean' && Array.isArray(d.conditions) && Array.isArray(d.alerts)
  && Array.isArray(d.ruleIds) && isObj(d.counts));
const SAVE = { supplier: isSupplier, offering: isOffering, subprocessor: isSubprocessor, dependency: isDependency, assessment: (/** @type {any} */ a) => isObj(a) && ID.assessment.test(String(a.assessmentId)) && isAssessmentView(a.latest) };
const SAVE_WHAT = { supplier: 'the supplier', offering: 'the offering', subprocessor: 'the subprocessor declaration', dependency: 'the dependency', assessment: 'the assessment' };
/** @param {any} o @param {keyof typeof SAVE} k */
export function classifyTprSaveOutcome(o, k) {
  if (!o.ok) return failed(o, SAVE_WHAT[k]);
  const d = o.data;
  if (!isObj(d) || !SAVE[k](d[k]) || typeof d.replayed !== 'boolean' || !isObj(d.monitoring) || typeof d.monitoring.triggered !== 'boolean' || !boundaryOk(d)) return bad(SAVE_WHAT[k]);
  return good(d);
}

// ---- export download ---------------------------------------------------------------------------------
/** @param {ArrayBuffer} buf */
async function sha256Hex(buf) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const h = new Uint8Array(await subtle.digest('SHA-256', buf));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/**
 * Download a third-party export: must be an attachment whose X-Third-Party-Export-Sha256 header equals the SHA-256 of
 * the exact bytes received (a mismatch is refused, never saved).
 * @param {string} path @param {{ fetch?: typeof fetch, apiBaseUrl?: string }} [deps]
 */
export async function downloadTprExport(path, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const base = deps.apiBaseUrl ?? (/** @type {any} */ (import.meta).env?.VITE_API_BASE || '');
  let res;
  try { res = await fetchImpl(base + '/api' + path, { method: 'GET' }); } catch { return { ok: /** @type {const} */ (false), message: 'The local API could not be reached. Nothing was exported.' }; }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    return { ok: /** @type {const} */ (false), message: isObj(data) && str(data.error) ? data.error : `The export was refused (HTTP ${res.status}).` };
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const digest = res.headers.get('x-third-party-export-sha256') ?? '';
  if (!/^attachment;/i.test(disposition) || !SHA.test(digest)) return { ok: /** @type {const} */ (false), message: 'The export response was not a verified attachment, so it was not saved.' };
  let bytes;
  try { bytes = await res.arrayBuffer(); } catch { return { ok: /** @type {const} */ (false), message: 'The export was interrupted.' }; }
  const actual = await sha256Hex(bytes);
  if (actual !== null && actual !== digest) return { ok: /** @type {const} */ (false), message: 'The export content did not match its SHA-256 header, so it was not saved.' };
  const m = /filename="([^"]+)"/.exec(disposition);
  return { ok: /** @type {const} */ (true), bytes, fileName: m ? m[1] : 'third-party-ai-risk-export', mediaType: (res.headers.get('content-type') ?? '').split(';')[0], contentSha256: digest, digestChecked: actual !== null };
}

// ---- presentation -----------------------------------------------------------------------------------
/** "3 / 4 (75.0%)" or "… — not calculable". @param {{ numerator: number, denominator: number, value: number | null }} m */
export const measureText = (m) => (m.value === null ? `${m.numerator} / ${m.denominator} — not calculable (no applicable records)` : `${m.numerator} / ${m.denominator} (${(m.value * 100).toFixed(1)}%)`);
/** Tone of an exposure level for styling (unknown is its own tone — never "low"). @param {string} l */
export const exposureTone = (l) => (l === 'HIGH_RECORDED_EXPOSURE' ? 'bad' : l === 'ELEVATED_RECORDED_EXPOSURE' ? 'warn' : l === 'LOW_RECORDED_EXPOSURE' ? 'ok' : 'muted');
/** @param {string} c */
export const currencyTone = (c) => (c === 'CURRENT_RECORDED' ? 'ok' : c === 'REASSESSMENT_DUE' ? 'bad' : 'warn');
/** Group answer states by questionnaire domain, preserving questionnaire order. @param {Array<{ domain: string }>} states @param {Array<{ domainId: string, title: string }>} domains */
export function byDomain(states, domains) {
  return domains.map((d) => ({ ...d, states: states.filter((s) => s.domain === d.domainId) })).filter((d) => d.states.length > 0);
}
