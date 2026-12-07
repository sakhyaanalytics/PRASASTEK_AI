/**
 * QUICKWIN-21 — client helpers for AI lineage, dependency traceability and AI-BOM snapshots.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an inconsistent response (a declared
 * component or relationship presented with internal-record provenance, a "resolved" external declaration, a declared
 * dependency whose evidence is presented as verified, a calculable metric with a zero denominator, a COMPLETE result
 * with incomplete reasons, a verified actor, a boundary that claims an effect) is reported as an error — never
 * displayed or repaired. Wording rules:
 *   - a resolved reference means "the identifier exists in the expected application table" — never "verified";
 *   - declared / imported dependencies are "declared — dependency evidence not verified";
 *   - an AI-BOM snapshot is a "recorded inventory" — never "certified", "complete supply chain" or "compliant";
 *   - impact analysis lists "recorded potential dependents" — never predicted failures.
 * Untrusted text (names, descriptions, provenance notes) is returned as plain strings for React text nodes — never HTML.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

/** @param {string} systemId @param {string} [kind] @param {string} [id] @param {string} [sub] */
export const linPath = (systemId, kind, id, sub) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/ai-lineage${kind ? '/' + kind : ''}${id ? '/' + encodeURIComponent(id) : ''}${sub ? '/' + sub : ''}`;
/** @param {string} path @param {Record<string, string | number | null | undefined>} params */
export const withQuery = (path, params) => {
  const q = Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
  return q ? `${path}?${q}` : path;
};

export const CATEGORY_LABELS = Object.freeze({
  AI_SYSTEM: 'AI system', MODEL_CONFIGURATION: 'Model configuration', DATASET: 'Dataset', RAG_KNOWLEDGE_SOURCE: 'RAG knowledge source', KNOWLEDGE_DOCUMENT: 'Knowledge document', KNOWLEDGE_SNAPSHOT: 'Knowledge snapshot',
  PROMPT_TEMPLATE: 'Prompt template', PROMPT_REVISION: 'Prompt revision', EVALUATION_CONFIGURATION: 'Evaluation configuration', EVALUATION_RESULT: 'Evaluation result', AGENT_CONFIGURATION: 'Agent configuration',
  AGENT_POLICY: 'Agent policy', TOOL_CAPABILITY: 'Tool capability', EXECUTION_RUN: 'Execution run', GOVERNANCE_CONTROL: 'Governance control', GOVERNANCE_EVIDENCE: 'Governance evidence', GOVERNANCE_REVIEW: 'Governance review',
  MONITORING_RULE: 'Monitoring rule', EXTERNAL_DECLARED_DEPENDENCY: 'External declared dependency',
});
export const RELATIONSHIP_LABELS = Object.freeze({
  DEPENDS_ON: 'Depends on', USES_MODEL: 'Uses model', USES_DATA_SOURCE: 'Uses data source', USES_PROMPT: 'Uses prompt', RETRIEVES_FROM: 'Retrieves from', CONTAINS: 'Contains', HAS_VERSION: 'Has version',
  EVALUATED_BY: 'Evaluated by', PRODUCES_EVALUATION: 'Produces evaluation', GOVERNED_BY: 'Governed by', SUPPORTED_BY_EVIDENCE: 'Supported by evidence', DECLARES_TOOL: 'Declares tool', INVOKES_TOOL: 'Invokes tool (reported)',
  DELEGATES_TO: 'May delegate to', REFERENCES_COMPONENT: 'References', DECLARED_EXTERNAL_DEPENDENCY: 'Declared external dependency',
});
export const DISCOVERY_ONLY_TYPES = Object.freeze(['CONTAINS', 'PRODUCES_EVALUATION', 'REFERENCES_COMPONENT', 'DECLARES_TOOL']);
export const DECLARABLE_TYPES = Object.freeze(Object.keys(RELATIONSHIP_LABELS).filter((t) => !DISCOVERY_ONLY_TYPES.includes(t)));
export const REFERENCE_STATE_LABELS = Object.freeze({
  RESOLVED_INTERNAL_RECORD: 'Resolved application record', DECLARED_EXTERNAL_RECORD: 'Declared external record', UNRESOLVED_REFERENCE: 'Unresolved reference', SOURCE_UNAVAILABLE: 'Source unavailable',
  INVALID_REFERENCE: 'Invalid reference', NOT_EVALUATED: 'Not evaluated',
});
export const PROVENANCE_LABELS = Object.freeze({ INTERNAL_RECORD_REFERENCE: 'Internal record reference', USER_DECLARED: 'User declared', IMPORTED_UNVERIFIED: 'Imported — unverified' });
export const ORIGIN_LABELS = Object.freeze({ DISCOVERED: 'Discovered from stored records', USER_REGISTERED: 'Registered by a user', REFERENCED_PLACEHOLDER: 'Referenced — no record found' });
export const SUBSYSTEM_LABELS = Object.freeze({
  AI_SYSTEM_REGISTRY: 'AI system registry', CONTROL_MAPPING: 'Control mappings', EVIDENCE: 'Evidence', GOVERNANCE_REVIEW: 'Governance reviews', RISK_ASSESSMENT: 'Risk assessments',
  DRIFT_MONITORING: 'Drift monitoring', PERFORMANCE_MONITORING: 'Performance & fairness', LLM_RAG_GOVERNANCE: 'LLM & RAG governance', AGENT_RUNTIME: 'Agentic runtime', AI_LINEAGE_REGISTRY: 'AI lineage registry',
});
export const AVAILABILITY_LABELS = Object.freeze({ AVAILABLE: 'Read', UNAVAILABLE: 'Unavailable — not read', TRUNCATED: 'Partially read (limit reached)' });
export const COMPLETENESS_LABELS = Object.freeze({ COMPLETE: 'Complete (all sources read)', INCOMPLETE: 'Incomplete' });
export const INCOMPLETE_LABELS = Object.freeze({ DEPTH_LIMIT_REACHED: 'Depth limit reached', NODE_LIMIT_REACHED: 'Node limit reached', EDGE_LIMIT_REACHED: 'Relationship limit reached',
  SOURCE_UNAVAILABLE: 'A discovery source was unavailable', INVENTORY_TRUNCATED: 'A discovery source was truncated' });
export const STATUS_LABELS = Object.freeze({ ACTIVE: 'Active', RETIRED_RECORDED: 'Retired (recorded)' });
export const IMPACT_LABELS = Object.freeze({ RECORDED_DOWNSTREAM_DEPENDENCY: 'Recorded downstream dependency', POTENTIAL_IMPACT_DECLARED_RELATIONSHIP: 'Potential impact based on declared relationship',
  IMPACT_PATH_NOT_ESTABLISHED: 'Impact path not established' });
export const METRIC_LABELS = Object.freeze({
  recordedComponents: 'Recorded components', resolvedInternalReferences: 'Resolved internal references', declaredExternalDependencies: 'Declared external dependencies', unresolvedReferences: 'Unresolved references',
  sourceUnavailableComponents: 'Components with unavailable source', relationshipsWithRecordProvenance: 'Relationships supported by stored records', relationshipsDeclarationOnly: 'Relationships based on declarations only',
  unavailableDiscoverySources: 'Unavailable discovery sources', technicalComponentsWithoutUpstreamDependencies: 'Technical components without upstream dependencies', componentsWithoutRelationships: 'Components without relationships',
});
export const TRACEABILITY_NOTE = 'Traceability of stored records only. A resolved reference means the identifier exists in the expected PRASASTEK AI table for this AI system — it does not prove that the real model, dataset, tool or infrastructure exists, is deployed or behaves as recorded.';
export const DECLARED_NOTE = 'Declared — dependency evidence not verified. User-declared and imported relationships are recorded as stated; they are never upgraded to internal-record provenance.';
export const BOM_NOTE = 'An AI-BOM snapshot is a recorded inventory at generation time. It is not a certified AI-BOM, not proof of complete supply-chain visibility and not validated against CycloneDX, SPDX or any other standard.';
export const IMPACT_NOTE = 'Recorded potential dependencies only. Impact analysis does not predict failures, trigger remediation or change risk assessments or governance decisions.';
export const OBSERVATIONAL_NOTE = 'AI lineage never changes the risk decision, control mappings, evidence, governance reviews, monitoring results, evaluations, agent runs, lifecycle stage or authorization (Unknown), and never fetches, crawls or executes anything.';

/** @param {string} v */ export const categoryLabel = (v) => CATEGORY_LABELS[v] ?? v;
/** @param {string} v */ export const relationshipLabel = (v) => RELATIONSHIP_LABELS[v] ?? v;
/** @param {string} v */ export const stateLabel = (v) => REFERENCE_STATE_LABELS[v] ?? v;
/** @param {string} v */ export const subsystemLabel = (v) => SUBSYSTEM_LABELS[v] ?? v;

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const KEY = /^[A-Z][A-Z_]{1,39}:[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const ID = { component: /^LCM-[0-9A-F]{16}$/, relationship: /^LRL-[0-9A-F]{16}$/, snapshot: /^LBS-[0-9A-F]{16}$/ };
const SHA = /^[0-9a-f]{64}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';
const iso = (/** @type {unknown} */ v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const count = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
const pos = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 1;
const optPos = (/** @type {unknown} */ v) => v === null || pos(v);
const has = (/** @type {Record<string, unknown>} */ o, /** @type {unknown} */ k) => str(k) && Object.hasOwn(o, k);
const key = (/** @type {unknown} */ v) => str(v) && KEY.test(v);
const unverified = (/** @type {Record<string, any>} */ x) => x.recordedBy === null && x.actorVerification === 'unverified';
/** Completeness must agree with its reasons. @param {Record<string, any>} x */
const completenessOk = (x) => has(COMPLETENESS_LABELS, x.completeness) && Array.isArray(x.incompleteReasons) && x.incompleteReasons.every((/** @type {unknown} */ r) => has(INCOMPLETE_LABELS, r))
  && (x.completeness === 'COMPLETE') === (x.incompleteReasons.length === 0);
/** @param {any} d */
const boundaryOk = (d) => isObj(d.boundary) && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.riskDecisionEffect === 'NONE' && d.boundary.authorizationEffect === 'NONE'
  && d.boundary.supplierVerification === 'NOT_SUPPORTED' && d.boundary.runtimeAttestation === 'NOT_SUPPORTED' && d.boundary.standardCompatibility === 'NOT_VALIDATED' && d.boundary.remediationEffect === 'NONE';

/**
 * An inventory component. Provenance and state must be consistent with its origin: only discovered records carry
 * internal-record provenance; a declared external record is never "resolved"; placeholders are never registered.
 * @param {any} c
 */
export function isComponent(c) {
  if (!(isObj(c) && key(c.componentKey) && has(CATEGORY_LABELS, c.category) && str(c.displayName) && has(SUBSYSTEM_LABELS, c.sourceSubsystem) && has(REFERENCE_STATE_LABELS, c.referenceState)
    && has(ORIGIN_LABELS, c.origin) && has(PROVENANCE_LABELS, c.provenanceType) && has(STATUS_LABELS, c.status) && optPos(c.revision) && (c.digest === null || (str(c.digest) && c.digest.length <= 128)))) return false;
  if (c.origin === 'USER_REGISTERED') {
    if (c.provenanceType === 'INTERNAL_RECORD_REFERENCE' || !str(c.componentKey) || !c.componentKey.startsWith('REGISTERED:')) return false;
    if (c.referenceKind === 'EXTERNAL_DECLARED' && c.referenceState !== 'DECLARED_EXTERNAL_RECORD') return false;
    if (c.referenceKind === 'INTERNAL_REFERENCE' && c.referenceState === 'DECLARED_EXTERNAL_RECORD') return false;
    if ((c.resolvedComponentKey !== null) !== (c.referenceState === 'RESOLVED_INTERNAL_RECORD')) return false;
  } else {
    if (c.provenanceType !== 'INTERNAL_RECORD_REFERENCE' || c.referenceState === 'DECLARED_EXTERNAL_RECORD') return false;
    if (c.origin === 'DISCOVERED' && c.referenceState !== 'RESOLVED_INTERNAL_RECORD') return false;
  }
  return true;
}
/** An inventory relationship: declared-only relationships are never presented as stored-record evidence. @param {any} r */
export function isRelationship(r) {
  if (!(isObj(r) && str(r.relationshipKey) && has(RELATIONSHIP_LABELS, r.type) && key(r.sourceKey) && key(r.targetKey) && r.relationshipKey === `${r.type}|${r.sourceKey}|${r.targetKey}` && optPos(r.sourceRevision) && optPos(r.targetRevision)
    && Array.isArray(r.provenanceTypes) && r.provenanceTypes.length > 0 && r.provenanceTypes.every((/** @type {unknown} */ p) => has(PROVENANCE_LABELS, p)) && str(r.provenanceDescription) && has(SUBSYSTEM_LABELS, r.sourceSubsystem))) return false;
  if (r.sourceSubsystem === 'AI_LINEAGE_REGISTRY' && r.provenanceTypes.length === 1 && r.provenanceTypes[0] === 'INTERNAL_RECORD_REFERENCE') return false;
  return true;
}
/** A declared relationship record (registry): never internal provenance, never verified evidence. @param {any} r */
export function isDeclaredRelationship(r) {
  return isObj(r) && str(r.relationshipId) && ID.relationship.test(r.relationshipId) && SYSTEM_ID.test(String(r.systemId)) && has(RELATIONSHIP_LABELS, r.relationshipType) && !DISCOVERY_ONLY_TYPES.includes(r.relationshipType)
    && key(r.sourceKey) && key(r.targetKey) && pos(r.currentRevision) && has(STATUS_LABELS, r.status) && ['USER_DECLARED', 'IMPORTED_UNVERIFIED'].includes(r.provenanceType) && typeof r.mandatory === 'boolean'
    && (r.evidenceId === null || (str(r.evidenceId) && /^EVD-[0-9A-F]{16}$/.test(r.evidenceId))) && r.dependencyEvidence === 'NOT_VERIFIED' && Array.isArray(r.contradictions) && unverified(r);
}
/** @param {any} r */
const isRelationshipRevision = (r) => isObj(r) && ID.relationship.test(String(r.relationshipId)) && pos(r.revision) && ['DECLARED', 'REVISED', 'RETIRED'].includes(r.eventType) && has(STATUS_LABELS, r.status)
  && (r.eventType === 'RETIRED') === (r.status === 'RETIRED_RECORDED') && ['USER_DECLARED', 'IMPORTED_UNVERIFIED'].includes(r.provenanceType) && iso(r.recordedAt) && unverified(r);
/** A registered component record (registry). @param {any} c */
export function isComponentRecord(c) {
  return isObj(c) && str(c.componentId) && ID.component.test(c.componentId) && c.componentKey === `REGISTERED:${c.componentId}` && SYSTEM_ID.test(String(c.systemId)) && has(CATEGORY_LABELS, c.category) && c.category !== 'AI_SYSTEM'
    && ['EXTERNAL_DECLARED', 'INTERNAL_REFERENCE'].includes(c.referenceKind) && pos(c.currentRevision) && has(STATUS_LABELS, c.status) && str(c.displayName) && ['USER_DECLARED', 'IMPORTED_UNVERIFIED'].includes(c.provenanceType)
    && has(REFERENCE_STATE_LABELS, c.referenceState) && (c.referenceKind === 'EXTERNAL_DECLARED') === (c.referenceState === 'DECLARED_EXTERNAL_RECORD') && c.dependencyEvidence === 'NOT_VERIFIED' && unverified(c);
}
/** @param {any} s */
export function isSnapshotSummary(s) {
  return isObj(s) && str(s.snapshotId) && ID.snapshot.test(s.snapshotId) && SYSTEM_ID.test(String(s.systemId)) && pos(s.snapshotVersion) && str(s.label) && str(s.schemaVersion) && str(s.methodVersion)
    && str(s.contentSha256) && SHA.test(s.contentSha256) && completenessOk(s) && count(s.componentCount) && count(s.relationshipCount) && (s.previousSnapshotId === null || ID.snapshot.test(String(s.previousSnapshotId)))
    && (s.snapshotVersion === 1) === (s.previousSnapshotId === null) && iso(s.generatedAt) && unverified(s);
}
/** A traceability measure: value is null exactly when the denominator is zero. @param {any} m */
export function isMeasure(m) {
  return isObj(m) && count(m.numerator) && count(m.denominator) && m.numerator <= Math.max(m.denominator, m.numerator) && str(m.definition)
    && (m.denominator === 0 ? m.value === null && m.calculable === false : typeof m.value === 'number' && m.value >= 0 && m.calculable === true);
}
/** @param {any} m */
const metricsOk = (m) => isObj(m) && Object.keys(METRIC_LABELS).every((k) => isMeasure(m[k]));
/** @param {any} s */
const sourcesOk = (s) => Array.isArray(s) && s.every((/** @type {any} */ x) => isObj(x) && has(SUBSYSTEM_LABELS, x.subsystem) && has(AVAILABILITY_LABELS, x.availability) && count(x.recordCount));

// ---- outcome classification -------------------------------------------------------------------------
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
const failed = (o, what) => ({ ok: /** @type {const} */ (false), message: failureMessage(o, what), code: o.kind === 'http' && isObj(o.data) && str(o.data.code) ? o.data.code : null,
  fieldErrors: o.kind === 'http' && isObj(o.data) && isObj(o.data.fieldErrors) ? o.data.fieldErrors : null });
/** @template T @param {T} result */
const good = (result) => ({ ok: /** @type {const} */ (true), result });

/** @param {any} o @param {string} systemId */
export function classifyLinOverviewOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the AI lineage overview');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !completenessOk(d) || !sourcesOk(d.sources) || !metricsOk(d.metrics) || !isObj(d.counts) || !count(d.counts.components) || !count(d.counts.relationships)
    || !(d.latestSnapshot === null || isSnapshotSummary(d.latestSnapshot)) || !boundaryOk(d) || !isObj(d.settings) || !Array.isArray(d.limitations)) return bad('the AI lineage overview');
  return good(d);
}
/** @param {any} o @param {string} systemId */
export function classifyLinComponentListOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the component inventory');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.components) || !d.components.every(isComponent) || !count(d.matched) || !count(d.total) || !completenessOk(d) || !sourcesOk(d.sources)) return bad('the component inventory');
  return good(d);
}
/** @param {any} o @param {string} componentKey */
export function classifyLinComponentDetailOutcome(o, componentKey) {
  if (!o.ok) return failed(o, 'the component');
  const d = o.data;
  if (!isObj(d) || !isComponent(d.component) || d.component.componentKey !== componentKey || !Array.isArray(d.upstream) || !d.upstream.every(isRelationship) || !Array.isArray(d.downstream) || !d.downstream.every(isRelationship)
    || !(d.record === null || isComponentRecord(d.record)) || !Array.isArray(d.revisions) || !(d.linkedAlerts === null || Array.isArray(d.linkedAlerts)) || !boundaryOk(d)) return bad('the component');
  return good(d);
}
/** @param {any} o @param {string} systemId */
export function classifyLinRelationshipListOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the relationships');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.relationships) || !d.relationships.every(isRelationship) || !Array.isArray(d.declared) || !d.declared.every(isDeclaredRelationship) || !completenessOk(d) || !boundaryOk(d)) return bad('the relationships');
  return good(d);
}
/** @param {any} o @param {string} relationshipId */
export function classifyLinRelationshipDetailOutcome(o, relationshipId) {
  if (!o.ok) return failed(o, 'the relationship');
  const d = o.data;
  if (!isObj(d) || !isDeclaredRelationship(d.relationship) || d.relationship.relationshipId !== relationshipId || !Array.isArray(d.revisions) || !d.revisions.every(isRelationshipRevision) || !boundaryOk(d)) return bad('the relationship');
  return good(d);
}
/** @param {any} n */
const isNode = (n) => isObj(n) && key(n.componentKey) && count(n.depth) && Array.isArray(n.path) && has(CATEGORY_LABELS, n.category) && has(REFERENCE_STATE_LABELS, n.referenceState) && typeof n.unresolved === 'boolean'
  && (n.depth === 0 ? n.basis === null : has(IMPACT_LABELS, n.basis));
/** @param {any} e */
const isEdge = (e) => isObj(e) && str(e.relationshipKey) && has(RELATIONSHIP_LABELS, e.type) && key(e.sourceKey) && key(e.targetKey) && typeof e.declaredOnly === 'boolean' && Array.isArray(e.provenanceTypes)
  && e.declaredOnly === !e.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE');
/** @param {any} d */
const traversalOk = (d) => isObj(d) && key(d.rootKey) && ['UPSTREAM', 'DOWNSTREAM'].includes(d.direction) && Array.isArray(d.nodes) && d.nodes.length > 0 && d.nodes.every(isNode) && d.nodes[0].componentKey === d.rootKey
  && Array.isArray(d.edges) && d.edges.every(isEdge) && Array.isArray(d.cycles) && completenessOk(d) && isObj(d.limits) && isObj(d.counts) && d.counts.nodes === d.nodes.length && d.counts.edges === d.edges.length;
/** @param {any} o @param {string} componentKey */
export function classifyLinTraversalOutcome(o, componentKey) {
  if (!o.ok) return failed(o, 'the lineage');
  const d = o.data;
  if (!traversalOk(d) || d.rootKey !== componentKey || !['LIVE', 'SNAPSHOT'].includes(d.source) || !boundaryOk(d)) return bad('the lineage');
  return good(d);
}
/** @param {any} o @param {string} componentKey */
export function classifyLinImpactOutcome(o, componentKey) {
  if (!o.ok) return failed(o, 'the impact analysis');
  const d = o.data;
  if (!traversalOk(d) || d.rootKey !== componentKey || d.direction !== 'DOWNSTREAM' || !has(IMPACT_LABELS, d.statement) || !str(d.statementText) || !Array.isArray(d.directDependents) || !Array.isArray(d.indirectDependents)
    || d.directDependents.length + d.indirectDependents.length !== d.nodes.length - 1 || (d.statement === 'IMPACT_PATH_NOT_ESTABLISHED') !== (d.nodes.length === 1)
    || !Array.isArray(d.relatedSystems) || !Array.isArray(d.relatedEvaluations) || !Array.isArray(d.unresolvedPaths) || !str(d.interpretation) || !boundaryOk(d)) return bad('the impact analysis');
  return good(d);
}
/** @param {any} o @param {string} systemId */
export function classifyLinSnapshotListOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the AI-BOM snapshots');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.snapshots) || !d.snapshots.every((/** @type {any} */ s) => isSnapshotSummary(s) && s.systemId === systemId) || !count(d.total)) return bad('the AI-BOM snapshots');
  return good(d);
}
/** @param {any} o @param {string} snapshotId */
export function classifyLinSnapshotDetailOutcome(o, snapshotId) {
  if (!o.ok) return failed(o, 'the AI-BOM snapshot');
  const d = o.data;
  const s = isObj(d) ? d.snapshot : null;
  if (!isObj(d) || !isSnapshotSummary(s) || /** @type {any} */ (s).snapshotId !== snapshotId || !['VERIFIED', 'DIGEST_MISMATCH'].includes(/** @type {any} */ (s).integrity) || !boundaryOk(d)) return bad('the AI-BOM snapshot');
  const snap = /** @type {any} */ (s);
  if (snap.integrity === 'VERIFIED' && !(isObj(snap.content) && Array.isArray(snap.content.components) && snap.content.components.every(isComponent) && Array.isArray(snap.content.relationships)
    && snap.content.relationships.every(isRelationship) && isObj(d.sections))) return bad('the AI-BOM snapshot');
  if (snap.integrity !== 'VERIFIED' && (snap.content !== null || d.sections !== null)) return bad('the AI-BOM snapshot');
  return good(d);
}
/** @param {any} o @param {string} base @param {string} target */
export function classifyLinCompareOutcome(o, base, target) {
  if (!o.ok) return failed(o, 'the snapshot comparison');
  const d = o.data;
  const c = isObj(d) ? d.comparison : null;
  if (!isObj(d) || !isObj(c) || c.status !== 'COMPARED' || c.baseSnapshotId !== base || c.targetSnapshotId !== target || !isObj(c.components) || !isObj(c.relationships) || !isObj(c.summary) || !isObj(c.referenceStates)
    || !Array.isArray(c.components.notComparable) || !str(c.interpretation) || !boundaryOk(d)) return bad('the snapshot comparison');
  return good(d);
}
/** @param {any} o @param {string} systemId */
export function classifyLinMonitoringOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'the lineage monitoring status');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || typeof d.available !== 'boolean' || !Array.isArray(d.conditions) || !Array.isArray(d.ruleIds)) return bad('the lineage monitoring status');
  return good(d);
}
const SAVE = { component: isComponentRecord, relationship: isDeclaredRelationship, snapshot: isSnapshotSummary };
/** @param {any} o @param {'component' | 'relationship' | 'snapshot'} k */
export function classifyLinSaveOutcome(o, k) {
  const what = { component: 'the component', relationship: 'the relationship', snapshot: 'the AI-BOM snapshot' }[k];
  if (!o.ok) return failed(o, what);
  const d = o.data;
  if (!isObj(d) || !SAVE[k](d[k]) || typeof d.replayed !== 'boolean' || !isObj(d.monitoring) || typeof d.monitoring.triggered !== 'boolean' || !boundaryOk(d)) return bad(what);
  if (k === 'snapshot' && typeof d.duplicateOfLatest !== 'boolean') return bad(what);
  return good(d);
}

// ---- export download ---------------------------------------------------------------------------------
/**
 * Download an AI-BOM export: must be an attachment and carry the snapshot content digest header.
 * @param {string} path @param {{ fetch?: typeof fetch, apiBaseUrl?: string }} [deps]
 */
export async function downloadBomExport(path, deps = {}) {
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
  const digest = res.headers.get('x-ai-bom-content-sha256') ?? '';
  if (!/^attachment;/i.test(disposition) || !SHA.test(digest)) return { ok: /** @type {const} */ (false), message: 'The export response was not a verified attachment, so it was not saved.' };
  const m = /filename="([^"]+)"/.exec(disposition);
  let text;
  try { text = await res.text(); } catch { return { ok: /** @type {const} */ (false), message: 'The export was interrupted.' }; }
  return { ok: /** @type {const} */ (true), text, fileName: m ? m[1] : 'ai-bom-export', mediaType: (res.headers.get('content-type') ?? '').split(';')[0], contentSha256: digest };
}

// ---- presentation -----------------------------------------------------------------------------------
/** "3 / 4 (75%)" or "Not calculable (no applicable records)". @param {{ numerator: number, denominator: number, value: number | null }} m */
export const measureText = (m) => (m.value === null ? `${m.numerator} / ${m.denominator} — not calculable (no applicable records)` : `${m.numerator} / ${m.denominator} (${(m.value * 100).toFixed(1)}%)`);
/** Tone of a reference state for styling. @param {string} s */
export const stateTone = (s) => (s === 'RESOLVED_INTERNAL_RECORD' ? 'ok' : s === 'DECLARED_EXTERNAL_RECORD' ? 'muted' : s === 'SOURCE_UNAVAILABLE' || s === 'NOT_EVALUATED' ? 'warn' : 'bad');
/** Provenance wording for a relationship. @param {{ provenanceTypes: string[] }} r */
export const provenanceText = (r) => (r.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE')
  ? (r.provenanceTypes.length > 1 ? 'Stored application record (also declared)' : 'Stored application record')
  : `${r.provenanceTypes.map((p) => PROVENANCE_LABELS[/** @type {keyof typeof PROVENANCE_LABELS} */ (p)] ?? p).join(', ')} — dependency evidence not verified`);
/**
 * Column layout of a traversal for the lineage diagram: one column per depth, nodes sorted by key inside a column.
 * Deterministic; the accessible table view lists the same nodes and edges.
 * @param {{ nodes: Array<{ componentKey: string, depth: number }>, edges: Array<{ sourceKey: string, targetKey: string }> }} t
 */
export function lineageColumns(t) {
  /** @type {Map<number, string[]>} */
  const cols = new Map();
  for (const n of t.nodes) { const l = cols.get(n.depth) ?? []; l.push(n.componentKey); cols.set(n.depth, l); }
  return [...cols.entries()].sort((a, b) => a[0] - b[0]).map(([depth, keys]) => ({ depth, keys: depth === 0 ? keys : [...keys].sort() }));
}
/** Short display form of a component key (category prefix removed). @param {string} k */
export const shortKey = (k) => { const i = k.indexOf(':'); return i < 0 ? k : k.slice(i + 1); };
