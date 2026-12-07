/**
 * QUICKWIN-21 — AI lineage & AI-BOM domain (pure, deterministic, no I/O).
 *
 *   - buildInventory: merges discovered parts (one per source subsystem, with its availability), user-registered
 *     components and declared relationships into one inventory. Relationship endpoints missing from the inventory become
 *     explicit placeholders (UNRESOLVED_REFERENCE, or SOURCE_UNAVAILABLE when their source could not be read) — never
 *     silently dropped and never silently reconciled. A source failure is never interpreted as an empty source.
 *   - traceabilityMetrics: numerator / denominator for every measure; zero denominators are not calculable.
 *   - canonicalJson / buildBomContent: deterministic snapshot content (no timestamps, sorted).
 *   - traverse / impactAnalysis: bounded breadth-first traversal with stable ordering, cycle reporting and explicit
 *     INCOMPLETE status when a limit is reached or a source is unavailable.
 *   - compareBoms: deterministic comparison by stable keys; unavailable sources are "not comparable", never "removed".
 *   - checkDeclaration: server-side validation of a declared relationship against the current inventory.
 */
import {
  BOM_SCHEMA_VERSION, METHOD_VERSION, METRICS_VERSION, TRAVERSAL_VERSION, COMPARISON_VERSION, TECHNICAL_CATEGORIES, GOVERNANCE_CATEGORIES, TYPE_RULES, CROSS_SYSTEM_TYPES, CYCLE_TOLERANT_TYPES,
  LINEAGE_LIMITS, BOM_LIMITATIONS, parseComponentKey, parseInternalReference, systemKey,
} from '../contracts/aiLineageContract.mjs';

export const IMPACT_BASIS = Object.freeze({
  RECORDED: 'RECORDED_DOWNSTREAM_DEPENDENCY',
  DECLARED: 'POTENTIAL_IMPACT_DECLARED_RELATIONSHIP',
});
export const IMPACT_STATEMENTS = Object.freeze({
  RECORDED_DOWNSTREAM_DEPENDENCY: 'Recorded downstream dependency (every relationship on the path is supported by stored application records).',
  POTENTIAL_IMPACT_DECLARED_RELATIONSHIP: 'Potential impact based on declared relationship (at least one relationship on the path is a user declaration whose evidence is not verified).',
  IMPACT_PATH_NOT_ESTABLISHED: 'Impact path not established: no recorded or declared component depends on the selected component.',
  SOURCE_UNAVAILABLE: 'Dependency source unavailable: at least one source could not be read, so recorded dependents may be missing from this analysis.',
});
const UNRESOLVED_STATES = new Set(['UNRESOLVED_REFERENCE', 'INVALID_REFERENCE', 'SOURCE_UNAVAILABLE', 'NOT_EVALUATED']);
const EVALUATION_LINKS = new Set(['EVALUATED_BY', 'PRODUCES_EVALUATION']);

/** Deterministic JSON: object keys sorted recursively, arrays kept in their (already sorted) order. @param {unknown} v @returns {string} */
export function canonicalJson(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  const o = /** @type {Record<string, unknown>} */ (v);
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(o[k])).join(',') + '}';
}
const cmp = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);
/** @param {string} type @param {string} s @param {string} t */
export const relationshipKey = (type, s, t) => `${type}|${s}|${t}`;

/** Subsystem that holds a component key's record (for placeholder availability). @param {string} key @param {Map<string, string>} known */
function subsystemOfKey(key, known) {
  if (known.has(key)) return /** @type {string} */ (known.get(key));
  const p = parseComponentKey(key);
  if (!p.ok) return 'AI_LINEAGE_REGISTRY';
  if (p.kind === 'REGISTERED') return 'AI_LINEAGE_REGISTRY';
  if (p.kind === 'SYSTEM') return 'AI_SYSTEM_REGISTRY';
  const ref = parseInternalReference(p.nativeId);
  if (ref.ok) return ref.subsystem;
  if (p.category === 'EVALUATION_RESULT') return 'RISK_ASSESSMENT';
  if (p.category === 'TOOL_CAPABILITY' || p.category === 'AGENT_CONFIGURATION') return 'AGENT_RUNTIME';
  return 'AI_LINEAGE_REGISTRY';
}

/**
 * @typedef {{ componentKey: string, systemId: string, category: string, displayName: string, sourceSubsystem: string, nativeRecordId: string | null, revision: number | null, digest: string | null,
 *   referenceState: string, origin: string, provenanceType: string, status: string, description?: string | null, declaredOwner?: string | null, declaredProvider?: string | null, declaredVersion?: string | null,
 *   referencedSubsystem?: string | null, referencedRecordId?: string | null, resolvedComponentKey?: string | null, attributes?: Record<string, string | number | boolean | null> }} Component
 * @typedef {{ relationshipKey?: string, type: string, sourceKey: string, targetKey: string, sourceRevision: number | null, targetRevision: number | null, provenanceTypes?: string[], provenanceType?: string,
 *   provenanceDescription: string, sourceSubsystem: string, sourceRecordId: string, relationshipIds?: string[], mandatory?: boolean, evidenceId?: string | null, crossSystem?: boolean, incomingCrossSystem?: boolean }} Relationship
 * @typedef {{ subsystem: string, availability: 'AVAILABLE' | 'UNAVAILABLE' | 'TRUNCATED', recordCount: number, components: Component[], relationships: Relationship[] }} Part
 */

/**
 * @param {{ systemId: string, parts: Part[], registered?: { components: Component[], relationships: Relationship[], incoming: Relationship[] }, crossSystems?: Map<string, { name: string, exists: boolean }> }} input
 */
export function buildInventory({ systemId, parts, registered = { components: [], relationships: [], incoming: [] }, crossSystems = new Map() }) {
  /** @type {Map<string, Component>} */
  const comps = new Map();
  const sources = [...parts.map((p) => ({ subsystem: p.subsystem, availability: p.availability, recordCount: p.recordCount }))].sort((a, b) => cmp(a.subsystem, b.subsystem));
  const unavailable = new Set(sources.filter((s) => s.availability !== 'AVAILABLE').map((s) => s.subsystem));
  /** @type {Map<string, string>} */
  const subsystemOf = new Map();
  const addComponent = (/** @type {Component} */ c) => { if (!comps.has(c.componentKey)) { comps.set(c.componentKey, c); subsystemOf.set(c.componentKey, c.sourceSubsystem); } };
  for (const p of parts) for (const c of p.components) addComponent(c);
  for (const c of registered.components) addComponent(c);

  /** @type {Map<string, Required<Pick<Relationship, 'relationshipKey' | 'provenanceTypes' | 'relationshipIds'>> & Relationship>} */
  const rels = new Map();
  const addRelationship = (/** @type {Relationship} */ r) => {
    const key = relationshipKey(r.type, r.sourceKey, r.targetKey);
    const prov = r.provenanceTypes ?? [/** @type {string} */ (r.provenanceType)];
    const prior = rels.get(key);
    if (!prior) { rels.set(key, { ...r, relationshipKey: key, provenanceTypes: [...prov].sort(), relationshipIds: [...(r.relationshipIds ?? [])].sort(), mandatory: r.mandatory === true, evidenceId: r.evidenceId ?? null, crossSystem: r.crossSystem === true }); return; }
    // Same edge from several records: provenance is unioned (an internal record and a declaration stay distinguishable).
    prior.provenanceTypes = [...new Set([...prior.provenanceTypes, ...prov])].sort();
    prior.relationshipIds = [...new Set([...prior.relationshipIds, ...(r.relationshipIds ?? [])])].sort();
    if (r.mandatory) prior.mandatory = true;
    if (!prior.evidenceId && r.evidenceId) prior.evidenceId = r.evidenceId;
  };
  for (const p of parts) for (const r of p.relationships) addRelationship(r);
  for (const r of registered.relationships) addRelationship(r);
  for (const r of registered.incoming) addRelationship({ ...r, incomingCrossSystem: true });

  // Endpoints that are not inventory components: explicit placeholders, never dropped.
  for (const r of rels.values()) {
    for (const key of [r.sourceKey, r.targetKey]) {
      if (comps.has(key)) continue;
      const p = parseComponentKey(key);
      if (p.ok && p.kind === 'SYSTEM' && key !== systemKey(systemId)) {
        const other = crossSystems.get(/** @type {string} */ (p.nativeId));
        addComponent({ componentKey: key, systemId: /** @type {string} */ (p.nativeId), category: 'AI_SYSTEM', displayName: other ? other.name : `Registered AI system ${p.nativeId}`, sourceSubsystem: 'AI_SYSTEM_REGISTRY',
          nativeRecordId: /** @type {string} */ (p.nativeId), revision: null, digest: null, referenceState: other && other.exists ? 'RESOLVED_INTERNAL_RECORD' : unavailable.has('AI_SYSTEM_REGISTRY') ? 'SOURCE_UNAVAILABLE' : 'UNRESOLVED_REFERENCE',
          origin: 'REFERENCED_PLACEHOLDER', provenanceType: 'INTERNAL_RECORD_REFERENCE', status: 'ACTIVE', attributes: { crossSystem: true } });
        continue;
      }
      const sub = subsystemOfKey(key, subsystemOf);
      const parsed = p.ok ? p : null;
      addComponent({ componentKey: key, systemId, category: parsed && 'category' in parsed ? /** @type {string} */ (parsed.category) : 'EXTERNAL_DECLARED_DEPENDENCY', displayName: `Referenced record ${parsed && 'nativeId' in parsed ? parsed.nativeId : key}`,
        sourceSubsystem: sub, nativeRecordId: parsed && 'nativeId' in parsed ? /** @type {string} */ (parsed.nativeId) : null, revision: null, digest: null,
        referenceState: unavailable.has(sub) ? 'SOURCE_UNAVAILABLE' : 'UNRESOLVED_REFERENCE', origin: 'REFERENCED_PLACEHOLDER', provenanceType: 'INTERNAL_RECORD_REFERENCE', status: 'ACTIVE', attributes: {} });
    }
  }

  let components = [...comps.values()].sort((a, b) => cmp(a.componentKey, b.componentKey));
  let relationships = [...rels.values()].sort((a, b) => cmp(a.relationshipKey, b.relationshipKey));
  /** @type {string[]} */
  const reasons = [];
  if (unavailable.size) reasons.push('SOURCE_UNAVAILABLE');
  if (components.length > LINEAGE_LIMITS.componentsMax || relationships.length > LINEAGE_LIMITS.relationshipsMax) {
    reasons.push('INVENTORY_TRUNCATED');
    components = components.slice(0, LINEAGE_LIMITS.componentsMax);
    const kept = new Set(components.map((c) => c.componentKey));
    relationships = relationships.filter((r) => kept.has(r.sourceKey) && kept.has(r.targetKey)).slice(0, LINEAGE_LIMITS.relationshipsMax);
  }
  if (sources.some((s) => s.availability === 'TRUNCATED') && !reasons.includes('INVENTORY_TRUNCATED')) reasons.push('INVENTORY_TRUNCATED');
  const inv = { systemId, components, relationships, sources, completeness: reasons.length ? 'INCOMPLETE' : 'COMPLETE', incompleteReasons: reasons.sort() };
  return { ...inv, metrics: traceabilityMetrics(inv) };
}

/** @param {number} n @param {number} d @param {string} definition */
const measure = (n, d, definition) => ({ numerator: n, denominator: d, value: d === 0 ? null : Math.round((n / d) * 10000) / 10000, calculable: d !== 0, definition });

/**
 * Transparent traceability measures of the STORED information (never an assurance or compliance score).
 * @param {{ components: Component[], relationships: Array<Relationship & { provenanceTypes: string[] }>, sources: Array<{ subsystem: string, availability: string }> }} inv
 */
export function traceabilityMetrics(inv) {
  const c = inv.components, r = inv.relationships;
  const internalRefs = c.filter((x) => x.referenceState !== 'DECLARED_EXTERNAL_RECORD');
  const technical = c.filter((x) => TECHNICAL_CATEGORIES.includes(x.category) && x.origin !== 'REFERENCED_PLACEHOLDER');
  const withUpstream = new Set(r.map((x) => x.sourceKey));
  const withAny = new Set(r.flatMap((x) => [x.sourceKey, x.targetKey]));
  const internalProv = r.filter((x) => x.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE'));
  return {
    methodVersion: METRICS_VERSION,
    recordedComponents: measure(c.length, c.length, 'Components in the inventory (numerator) of all inventory components (denominator).'),
    resolvedInternalReferences: measure(internalRefs.filter((x) => x.referenceState === 'RESOLVED_INTERNAL_RECORD').length, internalRefs.length, 'Components whose identifier exists in the expected application table / components that reference an internal record (everything except declared external dependencies).'),
    declaredExternalDependencies: measure(c.filter((x) => x.referenceState === 'DECLARED_EXTERNAL_RECORD').length, c.length, 'User-declared external dependencies / all inventory components. Declared — not verified.'),
    unresolvedReferences: measure(c.filter((x) => x.referenceState === 'UNRESOLVED_REFERENCE' || x.referenceState === 'INVALID_REFERENCE').length, internalRefs.length, 'Unresolved or invalid internal references / components that reference an internal record.'),
    sourceUnavailableComponents: measure(c.filter((x) => x.referenceState === 'SOURCE_UNAVAILABLE').length, internalRefs.length, 'Components whose source could not be read (missing data — not confirmed absence) / components that reference an internal record.'),
    relationshipsWithRecordProvenance: measure(internalProv.length, r.length, 'Relationships supported by a stored application record / all relationships.'),
    relationshipsDeclarationOnly: measure(r.length - internalProv.length, r.length, 'Relationships based only on user declarations or unverified imports / all relationships.'),
    unavailableDiscoverySources: measure(inv.sources.filter((s) => s.availability !== 'AVAILABLE').length, inv.sources.length, 'Discovery sources unavailable or truncated / discovery sources attempted.'),
    technicalComponentsWithoutUpstreamDependencies: measure(technical.filter((x) => !withUpstream.has(x.componentKey)).length, technical.length, 'Technical AI components (AI-BOM section B) with no recorded or declared upstream dependency / technical AI components. Zero upstream dependencies is not confirmed absence of dependencies.'),
    componentsWithoutRelationships: measure(c.filter((x) => !withAny.has(x.componentKey)).length, c.length, 'Components with no recorded or declared relationship / all inventory components.'),
  };
}

/** Component fields kept in snapshot content (timestamps excluded). @param {Component} c */
const bomComponent = (c) => ({ componentKey: c.componentKey, category: c.category, displayName: c.displayName, sourceSubsystem: c.sourceSubsystem, nativeRecordId: c.nativeRecordId, revision: c.revision, digest: c.digest,
  referenceState: c.referenceState, origin: c.origin, provenanceType: c.provenanceType, status: c.status, declaredOwner: c.declaredOwner ?? null, declaredProvider: c.declaredProvider ?? null,
  declaredVersion: c.declaredVersion ?? null, referencedSubsystem: c.referencedSubsystem ?? null, referencedRecordId: c.referencedRecordId ?? null, resolvedComponentKey: c.resolvedComponentKey ?? null,
  ownerSystemId: c.systemId, attributes: c.attributes ?? {} });
/** @param {Relationship & { relationshipKey: string, provenanceTypes: string[] }} r */
const bomRelationship = (r) => ({ relationshipKey: r.relationshipKey, type: r.type, sourceKey: r.sourceKey, targetKey: r.targetKey, sourceRevision: r.sourceRevision, targetRevision: r.targetRevision,
  provenanceTypes: r.provenanceTypes, provenanceDescription: r.provenanceDescription, sourceSubsystem: r.sourceSubsystem, sourceRecordId: r.sourceRecordId, declaredRelationshipIds: r.relationshipIds ?? [],
  mandatory: r.mandatory === true, evidenceId: r.evidenceId ?? null, crossSystem: r.crossSystem === true || r.incomingCrossSystem === true, dependencyEvidence: r.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE') ? 'STORED_APPLICATION_RECORD' : 'NOT_VERIFIED' });

/**
 * Canonical AI-BOM content (no timestamps, label or snapshot identifiers: equal inventories ⇒ equal digests).
 * @param {{ inv: ReturnType<typeof buildInventory>, system: { id: string, name: string, purpose: string, owner: string, systemType: string, domain: string, lifecycleStage: string, revision: number } }} x
 */
export function buildBomContent({ inv, system }) {
  return {
    schemaVersion: BOM_SCHEMA_VERSION, methodVersion: METHOD_VERSION, systemId: system.id,
    system: { id: system.id, name: system.name, declaredPurpose: system.purpose, declaredOwner: system.owner, systemType: system.systemType, domain: system.domain, lifecycleStage: system.lifecycleStage, registryRevision: system.revision },
    components: inv.components.map(bomComponent),
    relationships: inv.relationships.map((r) => bomRelationship(/** @type {any} */ (r))),
    sources: inv.sources,
    completeness: inv.completeness, incompleteReasons: inv.incompleteReasons,
    metrics: inv.metrics,
    limitations: [...BOM_LIMITATIONS],
  };
}

/** AI-BOM sections A–F derived from snapshot content (presentation / export only). @param {ReturnType<typeof buildBomContent>} content */
export function bomSections(content) {
  const comps = content.components;
  const unresolved = comps.filter((c) => c.referenceState === 'UNRESOLVED_REFERENCE' || c.referenceState === 'INVALID_REFERENCE');
  return {
    A_systemContext: { ...content.system, governanceContext: Object.fromEntries(GOVERNANCE_CATEGORIES.map((g) => [g, comps.filter((c) => c.category === g).length])) },
    B_aiComponents: comps.filter((c) => TECHNICAL_CATEGORIES.includes(c.category) || (c.category === 'AI_SYSTEM' && c.componentKey !== systemKey(content.systemId))),
    C_dependencyRelationships: content.relationships,
    D_governanceReferences: comps.filter((c) => GOVERNANCE_CATEGORIES.includes(c.category)),
    E_traceabilityStatus: {
      resolvedInternalReferences: comps.filter((c) => c.referenceState === 'RESOLVED_INTERNAL_RECORD').length,
      declaredExternalDependencies: comps.filter((c) => c.referenceState === 'DECLARED_EXTERNAL_RECORD').map((c) => c.componentKey),
      unresolvedReferences: unresolved.map((c) => ({ componentKey: c.componentKey, referenceState: c.referenceState, referencedBy: content.relationships.filter((r) => r.targetKey === c.componentKey).map((r) => r.relationshipKey) })),
      missingMandatoryReferences: content.relationships.filter((r) => r.mandatory && unresolved.some((c) => c.componentKey === r.targetKey)).map((r) => r.relationshipKey),
      unavailableSources: content.sources.filter((s) => s.availability !== 'AVAILABLE'),
      latestRecordedRevisions: comps.filter((c) => c.revision !== null).map((c) => ({ componentKey: c.componentKey, revision: c.revision })),
      completeness: content.completeness, incompleteReasons: content.incompleteReasons, metrics: content.metrics,
    },
    F_limitations: content.limitations,
  };
}

// ---- graph / traversal ---------------------------------------------------------------------------------
/** @param {{ components: Component[], relationships: Array<Relationship & { relationshipKey: string, provenanceTypes: string[] }> }} inv */
export function buildGraph(inv) {
  /** @type {Map<string, Array<{ rel: any, other: string }>>} */
  const out = new Map(), inn = new Map();
  for (const c of inv.components) { out.set(c.componentKey, []); inn.set(c.componentKey, []); }
  for (const r of inv.relationships) {
    out.get(r.sourceKey)?.push({ rel: r, other: r.targetKey });
    inn.get(r.targetKey)?.push({ rel: r, other: r.sourceKey });
  }
  const order = (/** @type {{ rel: any, other: string }} */ a, /** @type {{ rel: any, other: string }} */ b) => cmp(a.rel.type, b.rel.type) || cmp(a.other, b.other);
  for (const l of out.values()) l.sort(order);
  for (const l of inn.values()) l.sort(order);
  return { out, inn, components: new Map(inv.components.map((c) => [c.componentKey, c])) };
}

/**
 * Bounded deterministic breadth-first traversal.
 * @param {{ components: Component[], relationships: any[], completeness?: string, incompleteReasons?: string[] }} inv
 * @param {string} startKey @param {'UPSTREAM' | 'DOWNSTREAM'} direction
 * @param {{ maxDepth?: number, maxNodes?: number, maxEdges?: number }} [limits]
 */
export function traverse(inv, startKey, direction, limits = {}) {
  const maxDepth = limits.maxDepth ?? LINEAGE_LIMITS.traversalDepthDefault, maxNodes = limits.maxNodes ?? LINEAGE_LIMITS.traversalNodesMax, maxEdges = limits.maxEdges ?? LINEAGE_LIMITS.traversalEdgesMax;
  const g = buildGraph(inv);
  if (!g.components.has(startKey)) return null;
  const adj = direction === 'UPSTREAM' ? g.out : g.inn;
  /** @type {Map<string, { depth: number, path: string[], pathNodes: string[], pathCount: number }>} */
  const seen = new Map([[startKey, { depth: 0, path: [], pathNodes: [startKey], pathCount: 0 }]]);
  const queue = [startKey];
  /** @type {Array<Record<string, any>>} */
  const edges = [];
  /** @type {Array<Record<string, any>>} */
  const cycles = [];
  const reasons = new Set();
  let stopped = false;
  for (let qi = 0; qi < queue.length && !stopped; qi++) {
    const key = queue[qi];
    const at = /** @type {{ depth: number, path: string[], pathNodes: string[], pathCount: number }} */ (seen.get(key));
    const next = adj.get(key) ?? [];
    if (at.depth >= maxDepth) { if (next.length) reasons.add('DEPTH_LIMIT_REACHED'); continue; }
    for (const { rel, other } of next) {
      if (edges.length >= maxEdges) { reasons.add('EDGE_LIMIT_REACHED'); stopped = true; break; }
      edges.push({ relationshipKey: rel.relationshipKey, type: rel.type, sourceKey: rel.sourceKey, targetKey: rel.targetKey, sourceRevision: rel.sourceRevision, targetRevision: rel.targetRevision,
        provenanceTypes: rel.provenanceTypes, declaredOnly: !rel.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE'), mandatory: rel.mandatory === true, fromDepth: at.depth });
      if (at.pathNodes.includes(other)) { cycles.push({ relationshipKey: rel.relationshipKey, fromKey: key, toKey: other, cyclePath: [...at.pathNodes.slice(at.pathNodes.indexOf(other)), other] }); continue; }
      const prior = seen.get(other);
      if (prior) { prior.pathCount++; continue; }
      if (seen.size >= maxNodes) { reasons.add('NODE_LIMIT_REACHED'); stopped = true; break; }
      seen.set(other, { depth: at.depth + 1, path: [...at.path, rel.relationshipKey], pathNodes: [...at.pathNodes, other], pathCount: 1 });
      queue.push(other);
    }
  }
  for (const r of inv.incompleteReasons ?? []) reasons.add(r);
  const relByKey = new Map(inv.relationships.map((r) => [r.relationshipKey, r]));
  const nodes = [...seen.entries()].map(([k, v]) => {
    const c = /** @type {Component} */ (g.components.get(k));
    const declaredOnPath = v.path.some((rk) => !relByKey.get(rk)?.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE'));
    return { componentKey: k, depth: v.depth, path: v.path, pathCount: v.pathCount, category: c.category, displayName: c.displayName, sourceSubsystem: c.sourceSubsystem, nativeRecordId: c.nativeRecordId,
      revision: c.revision, referenceState: c.referenceState, origin: c.origin, ownerSystemId: c.systemId, unresolved: UNRESOLVED_STATES.has(c.referenceState),
      basis: v.depth === 0 ? null : declaredOnPath ? IMPACT_BASIS.DECLARED : IMPACT_BASIS.RECORDED };
  }).sort((a, b) => a.depth - b.depth || cmp(a.componentKey, b.componentKey));
  const incompleteReasons = [...reasons].sort();
  return { traversalVersion: TRAVERSAL_VERSION, rootKey: startKey, direction, limits: { maxDepth, maxNodes, maxEdges }, nodes, edges, cycles,
    completeness: incompleteReasons.length ? 'INCOMPLETE' : 'COMPLETE', incompleteReasons, counts: { nodes: nodes.length, edges: edges.length, cycles: cycles.length, unresolvedNodes: nodes.filter((n) => n.unresolved).length } };
}

/**
 * Downstream impact analysis: recorded potential dependents of one component (never a failure prediction).
 * @param {{ components: Component[], relationships: any[], completeness?: string, incompleteReasons?: string[] }} inv @param {string} startKey @param {{ maxDepth?: number, maxNodes?: number, maxEdges?: number }} [limits]
 */
export function impactAnalysis(inv, startKey, limits = {}) {
  const t = traverse(inv, startKey, 'DOWNSTREAM', limits);
  if (!t) return null;
  const g = buildGraph(inv);
  const reached = t.nodes.filter((n) => n.depth > 0);
  /** @type {Map<string, { componentKey: string, category: string, displayName: string, referenceState: string, linkedVia: string[] }>} */
  const evals = new Map();
  for (const n of t.nodes) {
    for (const { rel, other } of [...(g.out.get(n.componentKey) ?? []), ...(g.inn.get(n.componentKey) ?? [])]) {
      if (!EVALUATION_LINKS.has(rel.type)) continue;
      const c = /** @type {Component} */ (g.components.get(other));
      if (!['EVALUATION_RESULT', 'EVALUATION_CONFIGURATION', 'GOVERNANCE_REVIEW'].includes(c.category)) continue;
      const e = evals.get(other) ?? { componentKey: other, category: c.category, displayName: c.displayName, referenceState: c.referenceState, linkedVia: /** @type {string[]} */ ([]) };
      if (!e.linkedVia.includes(rel.relationshipKey)) e.linkedVia.push(rel.relationshipKey);
      evals.set(other, e);
    }
  }
  const systems = [...new Set([...reached.filter((n) => n.category === 'AI_SYSTEM').map((n) => n.nativeRecordId), ...reached.map((n) => n.ownerSystemId)].filter(Boolean))].sort();
  const root = /** @type {any} */ (t.nodes[0]);
  const statement = reached.length === 0 ? 'IMPACT_PATH_NOT_ESTABLISHED' : reached.some((n) => n.basis === IMPACT_BASIS.DECLARED) ? IMPACT_BASIS.DECLARED : IMPACT_BASIS.RECORDED;
  return {
    ...t,
    selected: { componentKey: root.componentKey, category: root.category, displayName: root.displayName, revision: root.revision, referenceState: root.referenceState },
    directDependents: reached.filter((n) => n.depth === 1),
    indirectDependents: reached.filter((n) => n.depth > 1),
    relatedSystems: systems,
    relatedEvaluations: [...evals.values()].map((e) => ({ ...e, linkedVia: e.linkedVia.sort() })).sort((a, b) => cmp(a.componentKey, b.componentKey)),
    unresolvedPaths: reached.filter((n) => n.unresolved).map((n) => ({ componentKey: n.componentKey, referenceState: n.referenceState, path: n.path })),
    statement, statementText: IMPACT_STATEMENTS[/** @type {keyof typeof IMPACT_STATEMENTS} */ (statement)],
    sourceNote: t.incompleteReasons.includes('SOURCE_UNAVAILABLE') ? IMPACT_STATEMENTS.SOURCE_UNAVAILABLE : null,
    interpretation: 'Recorded potential dependencies only. This analysis does not predict a production failure, does not trigger remediation and does not change risk assessments or governance decisions.',
  };
}

// ---- comparison ------------------------------------------------------------------------------------------
/**
 * @param {{ snapshotId: string, content: Record<string, any> }} base @param {{ snapshotId: string, content: Record<string, any> }} target
 */
export function compareBoms(base, target) {
  const b = base.content, t = target.content;
  /** @type {string[]} */
  const reasons = [];
  if (b.systemId !== t.systemId) reasons.push('Snapshots belong to different AI systems.');
  if (b.schemaVersion !== t.schemaVersion) reasons.push(`Schema versions differ (${b.schemaVersion} vs ${t.schemaVersion}).`);
  if (b.methodVersion !== t.methodVersion) reasons.push(`Generation method versions differ (${b.methodVersion} vs ${t.methodVersion}).`);
  const head = { comparisonVersion: COMPARISON_VERSION, baseSnapshotId: base.snapshotId, targetSnapshotId: target.snapshotId };
  if (reasons.length) return { ...head, status: 'INCOMPATIBLE', reasons };
  const avail = (/** @type {any} */ c) => new Map(/** @type {any[]} */ (c.sources).map((s) => [s.subsystem, s.availability]));
  const ba = avail(b), ta = avail(t);
  // A subsystem absent from a snapshot's source list was not read: it is not comparable either.
  const readable = (/** @type {Map<string, string>} */ m, /** @type {string} */ s) => s === 'AI_LINEAGE_REGISTRY' || m.get(s) === 'AVAILABLE';
  const bc = new Map(/** @type {any[]} */ (b.components).map((c) => [c.componentKey, c])), tc = new Map(/** @type {any[]} */ (t.components).map((c) => [c.componentKey, c]));
  const added = [], removed = [], changed = [], notComparable = [], stateChanges = [];
  for (const [k, c] of tc) {
    if (bc.has(k)) continue;
    if (!readable(ba, c.sourceSubsystem)) notComparable.push({ componentKey: k, side: 'BASE', reason: `Source ${c.sourceSubsystem} was unavailable or truncated in the base snapshot; the component may have existed.` });
    else added.push({ componentKey: k, category: c.category, displayName: c.displayName, revision: c.revision, referenceState: c.referenceState });
  }
  for (const [k, c] of bc) {
    const n = tc.get(k);
    if (!n) {
      if (!readable(ta, c.sourceSubsystem)) notComparable.push({ componentKey: k, side: 'TARGET', reason: `Source ${c.sourceSubsystem} was unavailable or truncated in the target snapshot; absence is not proof of removal.` });
      else removed.push({ componentKey: k, category: c.category, displayName: c.displayName, revision: c.revision, referenceState: c.referenceState });
      continue;
    }
    if (c.revision !== n.revision || c.digest !== n.digest || c.declaredVersion !== n.declaredVersion) changed.push({ componentKey: k, category: c.category, displayName: n.displayName, baseRevision: c.revision, targetRevision: n.revision,
      baseDigest: c.digest, targetDigest: n.digest, baseDeclaredVersion: c.declaredVersion, targetDeclaredVersion: n.declaredVersion });
    if (c.referenceState !== n.referenceState) stateChanges.push({ componentKey: k, baseState: c.referenceState, targetState: n.referenceState });
  }
  const unres = (/** @type {string} */ s) => s === 'UNRESOLVED_REFERENCE' || s === 'INVALID_REFERENCE';
  const br = new Map(/** @type {any[]} */ (b.relationships).map((r) => [r.relationshipKey, r])), tr = new Map(/** @type {any[]} */ (t.relationships).map((r) => [r.relationshipKey, r]));
  const relAdded = [], relRemoved = [], provChanged = [], relNotComparable = [];
  const relReadable = (/** @type {Map<string, string>} */ m, /** @type {any} */ r) => readable(m, r.sourceSubsystem);
  for (const [k, r] of tr) if (!br.has(k)) { if (!relReadable(ba, r)) relNotComparable.push({ relationshipKey: k, side: 'BASE' }); else relAdded.push({ relationshipKey: k, type: r.type, sourceKey: r.sourceKey, targetKey: r.targetKey, provenanceTypes: r.provenanceTypes }); }
  for (const [k, r] of br) {
    const n = tr.get(k);
    if (!n) { if (!relReadable(ta, r)) relNotComparable.push({ relationshipKey: k, side: 'TARGET' }); else relRemoved.push({ relationshipKey: k, type: r.type, sourceKey: r.sourceKey, targetKey: r.targetKey, provenanceTypes: r.provenanceTypes }); continue; }
    if (canonicalJson(r.provenanceTypes) !== canonicalJson(n.provenanceTypes)) provChanged.push({ relationshipKey: k, baseProvenance: r.provenanceTypes, targetProvenance: n.provenanceTypes });
  }
  const external = (/** @type {any} */ c) => c.referenceState === 'DECLARED_EXTERNAL_RECORD' || c.category === 'EXTERNAL_DECLARED_DEPENDENCY';
  const sourceChanges = [...new Set([...ba.keys(), ...ta.keys()])].sort().filter((s) => ba.get(s) !== ta.get(s)).map((s) => ({ subsystem: s, baseAvailability: ba.get(s) ?? 'NOT_READ', targetAvailability: ta.get(s) ?? 'NOT_READ' }));
  const byKey = (/** @type {any} */ x, /** @type {any} */ y) => cmp(x.componentKey ?? x.relationshipKey, y.componentKey ?? y.relationshipKey);
  const result = {
    ...head, status: 'COMPARED',
    baseCompleteness: b.completeness, targetCompleteness: t.completeness,
    components: { added: added.sort(byKey), removed: removed.sort(byKey), changedRevision: changed.sort(byKey), notComparable: notComparable.sort(byKey) },
    referenceStates: { changes: stateChanges.sort(byKey), newlyUnresolved: stateChanges.filter((x) => unres(x.targetState) && !unres(x.baseState)).sort(byKey).concat(added.filter((x) => unres(x.referenceState)).map((x) => ({ componentKey: x.componentKey, baseState: null, targetState: x.referenceState }))),
      resolved: stateChanges.filter((x) => unres(x.baseState) && x.targetState === 'RESOLVED_INTERNAL_RECORD').sort(byKey) },
    relationships: { added: relAdded.sort(byKey), removed: relRemoved.sort(byKey), provenanceChanged: provChanged.sort(byKey), notComparable: relNotComparable.sort(byKey) },
    externalDependencies: { added: added.filter((x) => external(tc.get(x.componentKey))).map((x) => x.componentKey), removed: removed.filter((x) => external(bc.get(x.componentKey))).map((x) => x.componentKey),
      changed: changed.filter((x) => external(tc.get(x.componentKey))).map((x) => x.componentKey) },
    sourceAvailabilityChanges: sourceChanges,
    interpretation: 'Documented differences between two recorded inventories. Changes are not classified as improvements or deteriorations, and an added component is not by itself a security or risk finding. A component missing where its source was unavailable is reported as not comparable, never as removed.',
  };
  return { ...result, summary: { componentsAdded: added.length, componentsRemoved: removed.length, revisionsChanged: changed.length, relationshipsAdded: relAdded.length, relationshipsRemoved: relRemoved.length,
    provenanceChanged: provChanged.length, newlyUnresolved: result.referenceStates.newlyUnresolved.length, resolved: result.referenceStates.resolved.length, notComparable: notComparable.length + relNotComparable.length } };
}

/**
 * GMR-LIN-003 support: technical components (section B) of a COMPLETE snapshot compared with the current inventory, restricted
 * to subsystems that were readable in both. Returns the differences (empty = aligned).
 * @param {Record<string, any>} content @param {{ components: Component[], sources: Array<{ subsystem: string, availability: string }> }} inv
 */
export function snapshotAlignment(content, inv) {
  const now = new Map(inv.sources.map((s) => [s.subsystem, s.availability]));
  const then = new Map(/** @type {any[]} */ (content.sources).map((s) => [s.subsystem, s.availability]));
  const comparable = (/** @type {string} */ s) => s === 'AI_LINEAGE_REGISTRY' || (now.get(s) === 'AVAILABLE' && then.get(s) === 'AVAILABLE');
  const pick = (/** @type {any[]} */ cs) => new Map(cs.filter((c) => TECHNICAL_CATEGORIES.includes(c.category) && c.origin !== 'REFERENCED_PLACEHOLDER' && comparable(c.sourceSubsystem)).map((c) => [c.componentKey, c]));
  const a = pick(content.components), b = pick(inv.components);
  const diffs = [];
  for (const [k, c] of b) { const p = a.get(k); if (!p) diffs.push({ componentKey: k, change: 'ADDED_SINCE_SNAPSHOT', currentRevision: c.revision }); else if (p.revision !== c.revision || p.digest !== c.digest || (p.declaredVersion ?? null) !== (c.declaredVersion ?? null)) diffs.push({ componentKey: k, change: 'REVISION_CHANGED', snapshotRevision: p.revision, currentRevision: c.revision }); }
  for (const k of a.keys()) if (!b.has(k)) diffs.push({ componentKey: k, change: 'NO_LONGER_RECORDED' });
  return diffs.sort((x, y) => cmp(x.componentKey, y.componentKey));
}

// ---- declarations ----------------------------------------------------------------------------------------
/**
 * Server-side validation of a declared relationship against the CURRENT inventory (inside the write transaction).
 * @param {{ components: Component[], relationships: any[] }} inv
 * @param {{ relationshipType: string, sourceKey: string, targetKey: string, sourceRevision: number | null, targetRevision: number | null }} d
 * @param {{ systemId: string, targetSystem: { exists: boolean } | null, activeDeclaredKeys: Set<string> }} ctx
 * @returns {{ ok: true, crossSystem: boolean, targetSystemId: string | null, contradictions: string[], cycle: string[] | null } | { ok: false, outcome: string, fieldErrors: Record<string, string> }}
 */
export function checkDeclaration(inv, d, ctx) {
  const comps = new Map(inv.components.map((c) => [c.componentKey, c]));
  const own = (/** @type {Component | undefined} */ c) => !!c && c.systemId === ctx.systemId && (c.origin === 'DISCOVERED' || c.origin === 'USER_REGISTERED');
  const src = comps.get(d.sourceKey);
  if (!own(src)) return { ok: false, outcome: src && src.systemId !== ctx.systemId ? 'cross-system' : 'endpoint-not-found', fieldErrors: { sourceKey: 'The source must be a discovered or registered component of this AI system.' } };
  const s = /** @type {Component} */ (src);
  const tp = parseComponentKey(d.targetKey);
  let crossSystem = false, targetSystemId = null;
  /** @type {Component | undefined} */
  let tgt = comps.get(d.targetKey);
  if (tp.ok && tp.kind === 'SYSTEM' && tp.nativeId !== ctx.systemId) {
    if (!CROSS_SYSTEM_TYPES.includes(d.relationshipType) || d.sourceKey !== systemKey(ctx.systemId)) return { ok: false, outcome: 'cross-system', fieldErrors: { targetKey: 'Only a system-level DEPENDS_ON declaration from this AI system to another registered AI system is supported across systems.' } };
    if (!ctx.targetSystem || !ctx.targetSystem.exists) return { ok: false, outcome: 'unknown-target-system', fieldErrors: { targetKey: 'The target AI system is not registered.' } };
    crossSystem = true; targetSystemId = /** @type {string} */ (tp.nativeId);
    tgt = { componentKey: d.targetKey, systemId: targetSystemId, category: 'AI_SYSTEM', displayName: targetSystemId, sourceSubsystem: 'AI_SYSTEM_REGISTRY', nativeRecordId: targetSystemId, revision: null, digest: null,
      referenceState: 'RESOLVED_INTERNAL_RECORD', origin: 'DISCOVERED', provenanceType: 'INTERNAL_RECORD_REFERENCE', status: 'ACTIVE' };
  } else if (!own(tgt)) return { ok: false, outcome: tgt && tgt.systemId !== ctx.systemId ? 'cross-system' : 'endpoint-not-found', fieldErrors: { targetKey: 'The target must be a discovered or registered component of this AI system.' } };
  const t = /** @type {Component} */ (tgt);
  const rule = /** @type {Record<string, any>} */ (TYPE_RULES)[d.relationshipType];
  if (!rule) return { ok: false, outcome: 'invalid-type', fieldErrors: { relationshipType: 'This relationship type cannot be declared.' } };
  if ((rule.source && !rule.source.includes(s.category)) || (rule.target && !rule.target.includes(t.category)) || (rule.sameCategory && s.category !== t.category)) {
    return { ok: false, outcome: 'invalid-type', fieldErrors: { relationshipType: `${d.relationshipType} does not connect a ${s.category} to a ${t.category}.` } };
  }
  if (rule.externalTargetOnly && !(t.origin === 'USER_REGISTERED' && t.referenceState === 'DECLARED_EXTERNAL_RECORD')) return { ok: false, outcome: 'invalid-type', fieldErrors: { targetKey: 'DECLARED_EXTERNAL_DEPENDENCY must target a registered external dependency.' } };
  for (const [side, rev, c] of /** @type {const} */ ([['sourceRevision', d.sourceRevision, s], ['targetRevision', d.targetRevision, t]])) {
    if (rev === null) continue;
    if (c.revision === null || rev > c.revision) return { ok: false, outcome: 'revision', fieldErrors: { [side]: c.revision === null ? 'This component has no recorded revisions.' : `Revision ${rev} does not exist (latest recorded revision is ${c.revision}).` } };
  }
  const key = relationshipKey(d.relationshipType, d.sourceKey, d.targetKey);
  if (ctx.activeDeclaredKeys.has(key)) return { ok: false, outcome: 'duplicate', fieldErrors: { relationshipType: 'An identical active relationship is already declared.' } };
  const existing = inv.relationships.find((r) => r.relationshipKey === key);
  if (existing && existing.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE')) return { ok: false, outcome: 'already-recorded', fieldErrors: { relationshipType: 'This relationship is already supported by stored application records.' } };
  const contradictions = inv.relationships.filter((r) => r.type === d.relationshipType && r.sourceKey === d.targetKey && r.targetKey === d.sourceKey).map((r) => r.relationshipKey);
  const cycle = findPath(inv, d.targetKey, d.sourceKey);
  if (cycle && !CYCLE_TOLERANT_TYPES.includes(d.relationshipType)) return { ok: false, outcome: 'cycle', fieldErrors: { relationshipType: `The declaration would close a dependency cycle: ${[d.sourceKey, ...cycle].join(' → ')}.` } };
  return { ok: true, crossSystem, targetSystemId, contradictions, cycle: cycle ? [d.sourceKey, ...cycle] : null };
}
/** Bounded forward search for a path from → to (component keys). @param {{ components: Component[], relationships: any[] }} inv @param {string} from @param {string} to */
export function findPath(inv, from, to) {
  if (from === to) return [from];
  const g = buildGraph(inv);
  /** @type {Map<string, string | null>} */
  const prev = new Map([[from, null]]);
  const queue = [from];
  for (let i = 0; i < queue.length && prev.size < LINEAGE_LIMITS.cycleSearchNodesMax; i++) {
    for (const { other } of g.out.get(queue[i]) ?? []) {
      if (prev.has(other)) continue;
      prev.set(other, queue[i]);
      if (other === to) { const path = [to]; let p = prev.get(to); while (p) { path.unshift(p); p = prev.get(p) ?? null; } return path; }
      queue.push(other);
    }
  }
  return null;
}

// ---- export ----------------------------------------------------------------------------------------------
/** Spreadsheet-safe CSV cell: quoted, quotes doubled, formula-leading characters neutralised. @param {unknown} v */
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
export const CSV_COLUMNS = Object.freeze(['record_type', 'key', 'category_or_type', 'display_name', 'source_key', 'target_key', 'source_subsystem', 'native_record_id', 'revision', 'digest', 'reference_state', 'origin',
  'provenance', 'dependency_evidence', 'mandatory', 'notes']);
/**
 * Deterministic CSV of one snapshot (UTF-8 with BOM, CRLF). One SNAPSHOT row, one row per component and per relationship,
 * one row per discovery source and one per limitation. Declared rows are marked "Dependency evidence not verified".
 * @param {{ snapshotId: string, snapshotVersion: number, label: string, contentSha256: string, generatedAt: string }} meta @param {Record<string, any>} content
 */
export function bomCsv(meta, content) {
  const rows = [CSV_COLUMNS.map(csvCell).join(',')];
  const row = (/** @type {Record<string, unknown>} */ r) => rows.push(CSV_COLUMNS.map((c) => csvCell(r[c])).join(','));
  row({ record_type: 'SNAPSHOT', key: meta.snapshotId, category_or_type: content.schemaVersion, display_name: meta.label, source_subsystem: content.methodVersion, revision: meta.snapshotVersion, digest: meta.contentSha256,
    reference_state: content.completeness, notes: `system ${content.systemId}; generated ${meta.generatedAt}; incomplete reasons: ${(content.incompleteReasons ?? []).join(' ') || 'none'}` });
  for (const c of content.components) row({ record_type: 'COMPONENT', key: c.componentKey, category_or_type: c.category, display_name: c.displayName, source_subsystem: c.sourceSubsystem, native_record_id: c.nativeRecordId ?? c.referencedRecordId,
    revision: c.revision, digest: c.digest, reference_state: c.referenceState, origin: c.origin, provenance: c.provenanceType,
    dependency_evidence: c.provenanceType === 'INTERNAL_RECORD_REFERENCE' ? 'Stored application record' : 'Dependency evidence not verified',
    notes: [c.declaredProvider ? `declared provider: ${c.declaredProvider}` : '', c.declaredVersion ? `declared version: ${c.declaredVersion}` : '', c.declaredOwner ? `declared owner: ${c.declaredOwner}` : ''].filter(Boolean).join('; ') });
  for (const r of content.relationships) row({ record_type: 'RELATIONSHIP', key: r.relationshipKey, category_or_type: r.type, source_key: r.sourceKey, target_key: r.targetKey, source_subsystem: r.sourceSubsystem,
    native_record_id: r.sourceRecordId, revision: [r.sourceRevision ?? '', r.targetRevision ?? ''].join('→'), provenance: r.provenanceTypes.join(' '),
    dependency_evidence: r.dependencyEvidence === 'STORED_APPLICATION_RECORD' ? 'Stored application record' : 'Dependency evidence not verified', mandatory: r.mandatory ? 'yes' : 'no', notes: r.evidenceId ? `evidence reference ${r.evidenceId} (recorded, not verified)` : '' });
  for (const x of content.sources) row({ record_type: 'SOURCE', key: x.subsystem, reference_state: x.availability, revision: x.recordCount });
  for (const l of content.limitations) row({ record_type: 'LIMITATION', notes: l });
  return '﻿' + rows.join('\r\n') + '\r\n';
}
