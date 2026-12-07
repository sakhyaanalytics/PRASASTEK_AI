/**
 * QUICKWIN-23 — client helpers for regulatory crosswalks, standards mapping & requirements traceability.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an inconsistent response (a compliance,
 * certification, legal-approval or high-risk field, a percentage or score, a voluntary framework presented as binding
 * legislation, a source presented as fetched, a verified actor or reviewer, coverage with a zero denominator presented
 * as determined, a boundary claiming a legal determination) is reported as an error — never displayed or repaired.
 * Wording rules:
 *   - applicability is a RECORDED human determination — never "applies", "required by law" or "legally applicable";
 *   - voluntary adoption is never a legal obligation; historical proposals are never existing law;
 *   - coverage is "N of M" with stated denominators — never a percentage, score, "compliant" or "ready";
 *   - evidence references are "available" or not — availability is never adequacy.
 * Untrusted text is returned as plain strings for React text nodes — never HTML.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';
import { withQuery } from './aiLineageClient.mjs';

export { withQuery };
/** @param {string} systemId @param {'applicability' | 'crosswalks' | 'compare' | 'export'} [kind] @param {string} [id] */
export const rcwPath = (systemId, kind, id) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/regulatory-crosswalks${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}`;
/** @param {'documents' | 'editions' | 'requirements' | 'compare'} [kind] @param {string} [id] @param {'editions' | 'requirements'} [sub] */
export const rcwCatalogPath = (kind, id, sub) => `${REGISTRY_PATH}/regulatory-catalog${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}${sub ? '/' + sub : ''}`;

export const CLASSIFICATION_LABELS = Object.freeze({
  BINDING_LEGISLATION: 'Binding legislation (as classified)', VOLUNTARY_RISK_FRAMEWORK: 'Voluntary risk framework', MANAGEMENT_SYSTEM_STANDARD: 'Management-system standard',
  GUIDANCE_OR_RECOMMENDED_PRACTICE: 'Guidance / recommended practice', GOVERNMENT_POLICY_INSTRUMENT: 'Government policy instrument', PROPOSAL_WITHDRAWN_OR_SUPERSEDED: 'Proposal — withdrawn or superseded',
});
export const DOCUMENT_STATUS_LABELS = Object.freeze({ CURRENT_REFERENCE: 'Current reference', HISTORICAL_PROPOSAL_NOT_ENACTED: 'Historical proposal — not enacted', WITHDRAWN_REFERENCE: 'Withdrawn reference', SUPERSEDED_REFERENCE: 'Superseded reference' });
export const VERIFICATION_LABELS = Object.freeze({ PUBLIC_SOURCE_CHECKED: 'Public source checked (date recorded)', SOURCE_NOT_ACCESSIBLE: 'Source not accessible — limitation recorded', USER_DECLARED_UNVERIFIED: 'User declared — unverified' });
export const PROVENANCE_LABELS = Object.freeze({ SEEDED_CATALOG: 'Seeded catalog', USER_DECLARED: 'User declared' });
export const CATEGORY_LABELS = Object.freeze({
  GOVERNANCE_ACCOUNTABILITY: 'Governance & accountability', AI_RISK_MANAGEMENT: 'AI risk management', DATA_GOVERNANCE: 'Data governance', TRANSPARENCY_DOCUMENTATION: 'Transparency & documentation',
  HUMAN_OVERSIGHT: 'Human oversight', MODEL_TESTING_EVALUATION: 'Model testing & evaluation', MONITORING_LIFECYCLE: 'Monitoring & lifecycle', THIRD_PARTY_OVERSIGHT: 'Third-party oversight',
  SECURITY_RESILIENCE: 'Security & resilience', INCIDENT_REPORTING_RESPONSE: 'Incident reporting & response', SCOPE_AND_APPLICABILITY: 'Scope & applicability',
});
export const NATURE_LABELS = Object.freeze({ OBLIGATION_AS_CITED: 'Obligation (as cited)', OUTCOME_OR_PRACTICE: 'Outcome / practice', GUIDANCE_STATEMENT: 'Guidance statement', SCOPE_STATEMENT: 'Scope statement', PLACEHOLDER_NOT_POPULATED: 'Placeholder — not populated' });
export const REFERENCE_STATE_LABELS = Object.freeze({ CURRENT_REFERENCE: 'Current reference', SUPERSEDED_REFERENCE: 'Superseded reference', DRAFT_REFERENCE: 'Draft reference', HISTORICAL_REFERENCE: 'Historical reference', SOURCE_UNVERIFIED: 'Source unverified' });
export const TEXT_PROVENANCE_LABELS = Object.freeze({ PARAPHRASED_SUMMARY_PUBLIC_SOURCE: 'Internal paraphrase of a checked public source', LICENSED_TEXT_NOT_REPRODUCED: 'Licensed text — not reproduced', USER_SUMMARY_UNVERIFIED: 'User summary — unverified', NOT_POPULATED: 'Not populated' });
export const DISPOSITION_LABELS = Object.freeze({ NOT_ASSESSED: 'Not assessed', APPLICABLE_RECORDED: 'Applicable (recorded)', NOT_APPLICABLE_RECORDED: 'Not applicable (recorded)', POTENTIALLY_APPLICABLE: 'Potentially applicable', REQUIRES_LEGAL_REVIEW: 'Requires legal review' });
export const OPERATOR_ROLE_LABELS = Object.freeze({
  NOT_DECLARED: 'Not declared', PROVIDER_DECLARED: 'Provider (declared)', DEPLOYER_DECLARED: 'Deployer (declared)', IMPORTER_DECLARED: 'Importer (declared)', DISTRIBUTOR_DECLARED: 'Distributor (declared)',
  PRODUCT_MANUFACTURER_DECLARED: 'Product manufacturer (declared)', AUTHORISED_REPRESENTATIVE_DECLARED: 'Authorised representative (declared)', FEDERAL_INSTITUTION_DECLARED: 'Federal institution (declared)',
  ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK: 'Organization adopting a voluntary framework', OTHER_DECLARED: 'Other (declared)',
});
export const RELATIONSHIP_LABELS = Object.freeze({ SUPPORTING_CONTROL: 'Supporting control', PARTIAL_SUPPORT: 'Partial support', RELATED_REFERENCE: 'Related reference', REQUIRES_REVIEW: 'Requires review' });
export const REVIEW_LABELS = Object.freeze({ NOT_REVIEWED: 'Not reviewed', REVIEW_RECORDED: 'Review recorded (local note)', REVIEW_FINDING_RECORDED: 'Review finding recorded' });
export const RECORD_STATUS_LABELS = Object.freeze({ ACTIVE: 'Active', RETIRED_RECORDED: 'Retired (recorded)' });
export const CROSSWALK_STATE_LABELS = Object.freeze({
  REFERENCE_CONTEXT_CHANGED: 'Reference version changed', EVIDENCE_UNAVAILABLE: 'Evidence unavailable', REVIEW_FINDING_RECORDED: 'Review finding recorded', MAPPING_NOT_REVIEWED: 'Mapping not reviewed',
  NO_SUPPORTING_EVIDENCE: 'Reviewed — no evidence references', REVIEWED_WITH_EVIDENCE_REFERENCES: 'Reviewed with evidence references (adequacy not evaluated)', RETIRED_RECORDED: 'Retired (recorded)',
});
export const STATUS_LABELS = Object.freeze({
  APPLICABILITY_UNDETERMINED: 'Applicability undetermined', REVIEW_PENDING: 'Review pending', NOT_APPLICABLE_RECORDED: 'Not applicable (recorded)', UNMAPPED: 'Unmapped', PARTIALLY_MAPPED: 'Partially mapped',
  MAPPED: 'Mapped', EVIDENCE_UNAVAILABLE: 'Evidence unavailable', REFERENCE_VERSION_CHANGED: 'Reference version changed',
});
export const LINK_STATE_LABELS = Object.freeze({ AVAILABLE: 'Available (not verified)', WITHDRAWN: 'Withdrawn', SUPERSEDED: 'Superseded', INTEGRITY_CHECK_FAILED: 'Integrity check failed', NOT_FOUND: 'Not found', EXPIRED_DECLARED: 'Expired (declared)' });
export const COMPARISON_LABELS = Object.freeze({ RECORDED_FIELDS_IDENTICAL: 'Recorded fields identical', RECORDED_FIELDS_DIFFER: 'Recorded fields differ', ONLY_IN_FROM_EDITION: 'Only in earlier edition', ONLY_IN_TO_EDITION: 'Only in later edition' });
export const RULE_TEXT = Object.freeze({
  'GMR-REG-001': 'Applicable (recorded) requirement without a control crosswalk', 'GMR-REG-002': 'Reviewed crosswalk references unavailable evidence or records',
  'GMR-REG-003': 'Record references an outdated requirement version', 'GMR-REG-004': 'Requirement awaiting legal review',
});

export const BOUNDARY_NOTE = 'Regulatory crosswalks document references, recorded applicability determinations and control relationships entered by an unverified local user. They are not legal advice, a legal applicability determination, a compliance or conformity statement, a certification or a regulatory approval.';
export const APPLICABILITY_NOTE = 'Applicability is a recorded human determination. PRASASTEK AI never infers jurisdiction, operator role, a high-risk classification or legal applicability, and a risk tier is never a legal classification.';
export const COVERAGE_NOTE = 'Coverage counts recorded relationships with explicit denominators. It is not a compliance percentage, score or readiness statement. Evidence availability is not evidence adequacy.';
export const SOURCE_NOTE = 'Source addresses are citation text only — nothing is fetched, crawled or monitored. Verification records how and when a public page was read; it is not an authenticity attestation.';
export const COMPARISON_NOTE = 'Literal comparison of recorded fields, matched by requirement identifier. Not a semantic or legal comparison; nothing recorded against the earlier edition is migrated.';
export const OBSERVATIONAL_NOTE = 'Crosswalk records never change the risk decision, control mappings, evidence, governance reviews, monitoring results, supplier or lineage records, or authorization (Unknown).';

/** @param {Record<string, string>} labels @param {unknown} v */
export const labelOf = (labels, v) => (typeof v === 'string' && Object.hasOwn(labels, v) ? labels[v] : String(v ?? '—'));

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ID = Object.freeze({ document: /^RCD-[0-9A-F]{16}$/, edition: /^RCE-[0-9A-F]{16}$/, requirement: /^RCR-[0-9A-F]{16}$/, applicability: /^RCA-[0-9A-F]{16}$/, crosswalk: /^RCX-[0-9A-F]{16}$/ });
const SHA = /^[0-9a-f]{64}$/;
/** Fields that must never appear on any record: a crosswalk never establishes compliance or a legal status. */
const FORBIDDEN_KEYS = ['compliant', 'compliance', 'complianceStatus', 'complianceScore', 'score', 'percentage', 'certified', 'certification', 'legallyApproved', 'legalApproval', 'highRisk', 'riskClassification',
  'conformity', 'approved', 'ready', 'readiness', 'verifiedReviewer'];
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';
const count = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
const pos = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 1;
const has = (/** @type {Record<string, unknown>} */ o, /** @type {unknown} */ k) => str(k) && Object.hasOwn(o, k);
const noForged = (/** @type {Record<string, any>} */ x) => FORBIDDEN_KEYS.every((k) => !Object.hasOwn(x, k));

/** @param {any} d */
export const boundaryOk = (d) => isObj(d) && isObj(d.boundary) && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.riskDecisionEffect === 'NONE' && d.boundary.authorizationEffect === 'NONE'
  && d.boundary.legalDetermination === 'NOT_SUPPORTED' && d.boundary.applicabilityInference === 'NOT_SUPPORTED' && d.boundary.highRiskClassification === 'NOT_SUPPORTED'
  && d.boundary.complianceCertification === 'NOT_SUPPORTED' && d.boundary.remoteFetching === 'NONE' && d.boundary.actorIdentity === 'UNVERIFIED';

/** A voluntary / guidance / standard classification can never carry "enforceable" legal-force wording. @param {any} d */
export function isDocument(d) {
  if (!(isObj(d) && str(d.documentId) && ID.document.test(d.documentId) && str(d.title) && str(d.citation) && has(CLASSIFICATION_LABELS, d.classification) && has(DOCUMENT_STATUS_LABELS, d.documentStatus)
    && has(VERIFICATION_LABELS, d.verificationState) && has(PROVENANCE_LABELS, d.provenanceType) && str(d.legalForce) && str(d.sourceAddress) && d.sourceFetched === false && noForged(d))) return false;
  if (d.classification !== 'BINDING_LEGISLATION' && /\b(binding legislation|enforceable law)\b/i.test(d.legalForce) && !/\bnot enforceable\b/i.test(d.legalForce)) return false;
  if (d.classification === 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED' && d.documentStatus === 'CURRENT_REFERENCE') return false;
  return d.provenanceType === 'SEEDED_CATALOG' || d.verificationState === 'USER_DECLARED_UNVERIFIED';
}
/** @param {any} e */
export const isEdition = (e) => isObj(e) && str(e.editionId) && ID.edition.test(e.editionId) && ID.document.test(String(e.documentId)) && str(e.editionLabel) && ['CURRENT', 'SUPERSEDED'].includes(e.editionStatus)
  && (e.editionStatus === 'SUPERSEDED') === (str(e.supersededByEditionId) && ID.edition.test(e.supersededByEditionId)) && str(e.effectiveDateNote) && count(e.requirementCount) && noForged(e);
/** @param {any} q */
export const isRequirement = (q) => isObj(q) && str(q.requirementId) && ID.requirement.test(q.requirementId) && ID.edition.test(String(q.editionId)) && str(q.requirementKey) && pos(q.currentRevision)
  && str(q.summary) && has(CATEGORY_LABELS, q.category) && has(NATURE_LABELS, q.nature) && has(REFERENCE_STATE_LABELS, q.referenceState) && has(TEXT_PROVENANCE_LABELS, q.textProvenance) && noForged(q);
/** @param {any} a */
export const isApplicability = (a) => isObj(a) && str(a.assessmentId) && ID.applicability.test(a.assessmentId) && SYSTEM_ID.test(String(a.systemId)) && ID.requirement.test(String(a.requirementId))
  && pos(a.revision) && has(DISPOSITION_LABELS, a.disposition) && has(OPERATOR_ROLE_LABELS, a.operatorRole) && has(RECORD_STATUS_LABELS, a.status) && a.reviewerVerification === 'UNVERIFIED'
  && a.actorVerification === 'UNVERIFIED' && a.legalDetermination === 'NOT_PERFORMED' && typeof a.referenceOutdated === 'boolean' && noForged(a);
/** @param {any} l */
const isLink = (l) => isObj(l) && has(LINK_STATE_LABELS, l.liveState);
/** @param {any} x */
export const isCrosswalk = (x) => isObj(x) && str(x.crosswalkId) && ID.crosswalk.test(x.crosswalkId) && SYSTEM_ID.test(String(x.systemId)) && ID.requirement.test(String(x.requirementId))
  && /^GC-[A-Z]{3}-[0-9]{2}$/.test(String(x.controlId)) && pos(x.revision) && has(RELATIONSHIP_LABELS, x.relationship) && has(REVIEW_LABELS, x.reviewDisposition) && has(CROSSWALK_STATE_LABELS, x.traceabilityState)
  && has(RECORD_STATUS_LABELS, x.status) && x.evidenceAdequacy === 'NOT_EVALUATED' && x.complianceDetermination === 'NOT_PERFORMED' && x.reviewerVerification === 'UNVERIFIED' && x.actorVerification === 'UNVERIFIED'
  && Array.isArray(x.evidenceLinks) && x.evidenceLinks.every(isLink) && Array.isArray(x.recordLinks) && x.recordLinks.every(isLink) && typeof x.eligibleForCoverage === 'boolean' && noForged(x);
/** Determined coverage always has a positive denominator; NOT_DETERMINED always has zero. @param {any} c */
export function isCoverage(c) {
  if (!(isObj(c) && ['DETERMINED', 'NOT_DETERMINED'].includes(c.state) && isObj(c.crosswalkCoverage) && isObj(c.evidenceReferences) && isObj(c.counts) && noForged(c) && noForged(c.crosswalkCoverage))) return false;
  const m = c.crosswalkCoverage, e = c.evidenceReferences;
  if (!(count(m.numerator) && count(m.denominator) && m.numerator <= m.denominator && count(e.numerator) && e.numerator <= m.numerator + m.denominator && e.denominator === m.denominator)) return false;
  return c.state === 'DETERMINED' ? m.denominator > 0 : m.denominator === 0 && str(c.notDeterminedReason);
}

/** Human-readable message for a failed request (never a fabricated success). @param {any} o @param {string} what */
export function failureMessage(o, what) {
  if (o.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded or saved.`;
  if (o.kind === 'http') return isObj(o.data) && str(o.data.error) ? o.data.error : `The local API rejected the request (HTTP ${o.status}).`;
  if (o.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
/** @param {string} what */
const bad = (what) => ({ ok: /** @type {const} */ (false), message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null, fieldErrors: null });
/** @param {any} o @param {string} what */
const failed = (o, what) => {
  const d = o.kind === 'http' && isObj(o.data) ? o.data : null;
  return { ok: /** @type {const} */ (false), message: failureMessage(o, what), code: d && str(d.code) ? d.code : null, fieldErrors: d && isObj(d.fieldErrors) ? d.fieldErrors : null };
};
/** @template T @param {T} result */
const good = (result) => ({ ok: /** @type {const} */ (true), result });
/** @param {any} o @param {string} what @param {(d: any) => boolean} check */
const classify = (o, what, check) => { if (!o.ok) return failed(o, what); return isObj(o.data) && check(o.data) ? good(o.data) : bad(what); };

/** @param {any} o */
export const classifyRcwCatalogOutcome = (o) => classify(o, 'the reference catalog', (d) => Array.isArray(d.documents) && d.documents.every((/** @type {any} */ x) => isDocument(x) && Array.isArray(x.editions) && x.editions.every(isEdition))
  && Array.isArray(d.controls) && boundaryOk(d) && isObj(d.settings));
/** @param {any} o @param {string} documentId */
export const classifyRcwDocumentOutcome = (o, documentId) => classify(o, 'the reference document', (d) => isDocument(d.document) && d.document.documentId === documentId && Array.isArray(d.editions)
  && d.editions.every((/** @type {any} */ e) => isEdition(e) && e.documentId === documentId && Array.isArray(e.requirements) && e.requirements.every((/** @type {any} */ q) => isRequirement(q) && q.editionId === e.editionId)
    && (e.editionStatus !== 'SUPERSEDED' || e.requirements.every((/** @type {any} */ q) => q.referenceState === 'SUPERSEDED_REFERENCE'))) && boundaryOk(d));
/** @param {any} o @param {string} systemId */
export const classifyRcwOverviewOutcome = (o, systemId) => classify(o, 'the regulatory crosswalk overview', (d) => d.systemId === systemId && isObj(d.system) && d.system.legalClassification === 'NOT_DETERMINED'
  && Array.isArray(d.catalog) && d.catalog.every(isDocument) && Array.isArray(d.editions) && (d.selectedEditionId === null || ID.edition.test(String(d.selectedEditionId)))
  && Array.isArray(d.requirements) && d.requirements.every((/** @type {any} */ r) => isObj(r) && isRequirement(r.requirement) && has(STATUS_LABELS, r.status) && has(DISPOSITION_LABELS, r.disposition)
    && (r.applicability === null || isApplicability(r.applicability)) && Array.isArray(r.crosswalks) && r.crosswalks.every(isCrosswalk))
  && isCoverage(d.coverage) && Array.isArray(d.coverageByEdition) && d.coverageByEdition.every((/** @type {any} */ e) => isObj(e) && isCoverage(e.coverage))
  && Array.isArray(d.applicability) && d.applicability.every(isApplicability) && Array.isArray(d.crosswalks) && d.crosswalks.every(isCrosswalk) && Array.isArray(d.alerts) && Array.isArray(d.controls)
  && Array.isArray(d.limitations) && Array.isArray(d.ruleIds) && boundaryOk(d) && isObj(d.settings));
/** @param {any} o @param {string} crosswalkId */
export const classifyRcwCrosswalkDetailOutcome = (o, crosswalkId) => classify(o, 'the crosswalk', (d) => isCrosswalk(d.crosswalk) && d.crosswalk.crosswalkId === crosswalkId && Array.isArray(d.history)
  && d.history.every((/** @type {any} */ h) => isCrosswalk(h) && h.crosswalkId === crosswalkId) && boundaryOk(d));
/** @param {any} o @param {string} assessmentId */
export const classifyRcwApplicabilityDetailOutcome = (o, assessmentId) => classify(o, 'the applicability assessment', (d) => isApplicability(d.applicability) && d.applicability.assessmentId === assessmentId
  && Array.isArray(d.history) && d.history.every((/** @type {any} */ h) => isApplicability(h) && h.assessmentId === assessmentId) && boundaryOk(d));
/** @param {any} o */
export const classifyRcwCompareOutcome = (o) => classify(o, 'the edition comparison', (d) => isDocument(d.document) && isEdition(d.from) && isEdition(d.to) && d.from.documentId === d.to.documentId && isObj(d.comparison)
  && Array.isArray(d.comparison.rows) && d.comparison.rows.every((/** @type {any} */ r) => isObj(r) && has(COMPARISON_LABELS, r.result) && r.migration === 'NOT_PERFORMED') && boundaryOk(d));
const SAVE = { document: isDocument, edition: isEdition, requirement: isRequirement, applicability: isApplicability, crosswalk: isCrosswalk };
const SAVE_WHAT = { document: 'the reference document', edition: 'the edition', requirement: 'the requirement', applicability: 'the applicability assessment', crosswalk: 'the control crosswalk' };
/** @param {any} o @param {keyof typeof SAVE} k */
export function classifyRcwSaveOutcome(o, k) {
  if (!o.ok) return failed(o, SAVE_WHAT[k]);
  const d = o.data;
  if (!isObj(d) || !SAVE[k](d[k]) || typeof d.replayed !== 'boolean' || !isObj(d.monitoring) || typeof d.monitoring.triggered !== 'boolean' || !boundaryOk(d)) return bad(SAVE_WHAT[k]);
  return good(d);
}

// ---- export download -------------------------------------------------------------------------------------
/** @param {ArrayBuffer} buf */
async function sha256Hex(buf) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const h = new Uint8Array(await subtle.digest('SHA-256', buf));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/**
 * Download a crosswalk export: must be an attachment whose X-Regulatory-Crosswalk-Export-Sha256 header equals the
 * SHA-256 of the exact bytes received (a mismatch is refused, never saved).
 * @param {string} path @param {{ fetch?: typeof fetch, apiBaseUrl?: string }} [deps]
 */
export async function downloadRcwExport(path, deps = {}) {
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
  const digest = res.headers.get('x-regulatory-crosswalk-export-sha256') ?? '';
  if (!/^attachment;/i.test(disposition) || !SHA.test(digest)) return { ok: /** @type {const} */ (false), message: 'The export response was not a verified attachment, so it was not saved.' };
  let bytes;
  try { bytes = await res.arrayBuffer(); } catch { return { ok: /** @type {const} */ (false), message: 'The export was interrupted.' }; }
  const actual = await sha256Hex(bytes);
  if (actual !== null && actual !== digest) return { ok: /** @type {const} */ (false), message: 'The export content did not match its SHA-256 header, so it was not saved.' };
  const m = /filename="([^"]+)"/.exec(disposition);
  return { ok: /** @type {const} */ (true), bytes, fileName: m ? m[1] : 'regulatory-crosswalk-export', mediaType: (res.headers.get('content-type') ?? '').split(';')[0], contentSha256: digest, digestChecked: actual !== null };
}

// ---- presentation ----------------------------------------------------------------------------------------------
/** "3 of 5 applicable requirements" or a NOT_DETERMINED sentence — never a percentage. @param {{ numerator: number, denominator: number }} m @param {string} what */
export const countText = (m, what) => (m.denominator === 0 ? `Not determined — no requirement recorded as applicable` : `${m.numerator} of ${m.denominator} ${what}`);
/** @param {string} s */
export const statusTone = (s) => (s === 'MAPPED' ? 'ok' : s === 'PARTIALLY_MAPPED' || s === 'REVIEW_PENDING' || s === 'REFERENCE_VERSION_CHANGED' ? 'warn' : s === 'UNMAPPED' || s === 'EVIDENCE_UNAVAILABLE' ? 'bad' : 'muted');
/** Wording for an applicable disposition depends on legal force: voluntary adoption is never a legal obligation. @param {string} disposition @param {string} classification */
export function dispositionWording(disposition, classification) {
  if (disposition !== 'APPLICABLE_RECORDED') return labelOf(DISPOSITION_LABELS, disposition);
  if (classification === 'BINDING_LEGISLATION') return 'Applicable (recorded by an unverified user — not a legal determination)';
  if (classification === 'GOVERNMENT_POLICY_INSTRUMENT') return 'Applicable within the instrument’s own scope (recorded)';
  return 'Adopted — voluntary adoption, not a legal obligation';
}
/** Whether an APPLICABLE_RECORDED option should be offered for this requirement (the server enforces it too). @param {{ referenceState: string }} q @param {{ classification: string, documentStatus: string }} d */
export const applicableOffered = (q, d) => !['DRAFT_REFERENCE', 'HISTORICAL_REFERENCE', 'SUPERSEDED_REFERENCE'].includes(q.referenceState) && d.documentStatus === 'CURRENT_REFERENCE' && d.classification !== 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED';
