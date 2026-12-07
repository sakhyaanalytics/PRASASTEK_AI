/**
 * QUICKWIN-21 — enterprise AI lineage, dependency traceability & AI-BOM (application service).
 *
 * Orchestration only:
 *   1. the system id resolves through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (aiLineageContract.mjs); internal-record provenance, verification / approval / actor
 *      claims, reference states, digests, identifiers, URLs, file paths and credentials are refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay) before any work;
 *   4. the store re-reads the inventory and re-checks every endpoint, compatibility rule, duplicate, cycle, revision and
 *      evidence reference inside one IMMEDIATE transaction;
 *   5. the pure domain (domain/aiLineage.mjs) builds inventories, metrics, traversals, impact analyses, canonical AI-BOM
 *      content, comparisons and exports;
 *   6. after any lineage write, the existing QUICKWIN-16 monitoring evaluation runs once so GMR-LIN alerts are created,
 *      kept or cleared by the established engine.
 * Nothing here changes a risk decision, control mapping, evidence record, review, monitoring result, evaluation, agent
 * run, owner, lifecycle stage or authorization, and nothing is fetched, crawled or executed.
 */
import {
  LINEAGE_ERROR_CATALOG, LINEAGE_BOUNDARY, LINEAGE_PROVENANCE, METHODS, LINEAGE_LIMITS, EXPORT_SCHEMA_VERSION, BOM_LIMITATIONS, COMPONENT_ID_PATTERN, RELATIONSHIP_ID_PATTERN, SNAPSHOT_ID_PATTERN,
  validateRegisterComponentRequest, validateDeclareRelationshipRequest, validateRevisionRequest, validateGenerateSnapshotRequest, validateTraversalQuery, validateCompareQuery, validateComponentListQuery,
  parseComponentKey, generateId,
} from '../contracts/aiLineageContract.mjs';
import { LINEAGE_RULE_IDS } from '../contracts/governanceAlertContract.mjs';
import { canonicalJson, traverse, impactAnalysis, compareBoms, bomSections, bomCsv, snapshotAlignment } from '../domain/aiLineage.mjs';

const E = LINEAGE_ERROR_CATALOG;
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);
const cmp = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * @typedef {{ code: string, status: number, message: string }} LineageError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 *   latestAssessment?: (systemId: string) => { ok: boolean, record?: Record<string, any> | null },
 *   findAssessment?: (eventId: string) => { ok: boolean, record?: Record<string, any> | null },
 *   onLineageRecorded?: () => Record<string, any>,
 * }} deps
 */
export function createAiLineageService({ resolveSystem, store, sha256Hex, generateUuid, now, latestAssessment, findAssessment, onLineageRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string, record: Record<string, any> } | { ok: false, error: LineageError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: no, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: no, error: E.UNAVAILABLE };
    return { ok, id: String(r.record.id), record: r.record };
  };
  /**
   * Risk assessments live in the separate assessment-history database; an unavailable history makes the
   * RISK_ASSESSMENT discovery source UNAVAILABLE (never empty).
   */
  const assessments = (latestAssessment && findAssessment) ? {
    /** @param {string} systemId */
    latest: (systemId) => { const r = latestAssessment(systemId); if (!r.ok) throw new Error('assessment history unavailable'); return r.record ?? null; },
    /** @param {string} eventId */
    find: (eventId) => { const r = findAssessment(eventId); if (!r.ok) throw new Error('assessment history unavailable'); return r.record ?? null; },
  } : null;
  /** @type {Record<string, LineageError>} */
  const OUTCOME = { 'not-found': E.NOT_FOUND, retired: E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY, 'no-change': E.NO_CHANGE, 'too-large': E.CAPACITY,
    'component-not-found': E.COMPONENT_NOT_FOUND, 'relationship-not-found': E.RELATIONSHIP_NOT_FOUND, 'retired-record': E.RETIRED_RECORD, 'cross-system': E.CROSS_SYSTEM_REFUSED,
    'unknown-target-system': E.UNKNOWN_TARGET_SYSTEM, 'endpoint-not-found': E.ENDPOINT_NOT_FOUND, 'invalid-type': E.INVALID_RELATIONSHIP, revision: E.REVISION_NOT_SUPPORTED, duplicate: E.DUPLICATE_RELATIONSHIP,
    'already-recorded': E.ALREADY_RECORDED, cycle: E.CYCLE_REFUSED, 'evidence-not-found': E.EVIDENCE_NOT_FOUND, invalid: E.INVALID_INPUT };
  /** @param {Record<string, any>} r */
  const failure = (r) => ({ ok: no, error: r.error ?? OUTCOME[r.outcome] ?? E.WRITE_FAILED, ...(r.fieldErrors ? { fieldErrors: r.fieldErrors } : {}), ...(r.currentRevision ? { currentRevision: r.currentRevision } : {}) });
  /** @template T @param {() => T} fn @param {LineageError} onError */
  const guarded = (fn, onError) => { try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  const at = () => now().toISOString();
  const fp = (/** @type {unknown} */ v) => sha256Hex(canonicalJson(v));
  const monitor = () => { if (!onLineageRecorded) return { triggered: false, reason: 'Monitoring is not attached.' }; try { return onLineageRecorded(); } catch { return { triggered: false, reason: 'Monitoring evaluation could not run.' }; } };
  /** @param {Record<string, any>} r @param {string} key @param {string[]} created */
  const saved = (r, key, created) => {
    if (!(created.includes(r.outcome) || r.outcome === 'replayed' || r.outcome === 'unchanged')) return failure(r);
    const fresh = created.includes(r.outcome);
    return { ok, status: fresh ? (r.outcome === 'created' ? 201 : 200) : 200, [key]: r[key], replayed: r.outcome === 'replayed', ...(r.warnings ? { warnings: r.warnings } : {}),
      ...(r.duplicateOfLatest !== undefined ? { duplicateOfLatest: r.duplicateOfLatest } : {}), monitoring: fresh ? monitor() : { triggered: false, reason: r.outcome === 'replayed' ? 'Replayed submission: nothing new was recorded.' : 'Snapshot content unchanged: nothing new was recorded.' } };
  };
  /** Live inventory (or failure). @param {string} systemId */
  const live = (systemId) => {
    const r = guarded(() => store.linInventory({ systemId, assessments }), E.UNAVAILABLE);
    if (!r.ok) return r;
    return r.value ? { ok, value: r.value } : { ok: no, error: E.NOT_FOUND };
  };
  /** Inventory view of verified snapshot content (for traversal / impact over a recorded snapshot). @param {Record<string, any>} content */
  const fromSnapshot = (content) => ({ components: content.components.map((/** @type {any} */ c) => ({ ...c, systemId: c.ownerSystemId })),
    relationships: content.relationships.map((/** @type {any} */ r) => ({ ...r, relationshipIds: r.declaredRelationshipIds })), completeness: content.completeness, incompleteReasons: content.incompleteReasons, sources: content.sources });
  /** @param {string} systemId @param {string} snapshotId */
  const verifiedSnapshot = (systemId, snapshotId) => {
    const r = guarded(() => store.linSnapshot({ systemId, snapshotId }), E.UNAVAILABLE); if (!r.ok) return r;
    if (!r.value) return { ok: no, error: E.SNAPSHOT_NOT_FOUND };
    if (r.value.integrity !== 'VERIFIED') return { ok: no, error: { ...E.UNAVAILABLE, message: 'The stored AI-BOM snapshot failed SHA-256 verification of its canonical content; it is not used. Nothing was changed.' } };
    return { ok, value: r.value };
  };
  /** Alerts linked to a component: source record or a top-level context value equal to its native id / key. @param {any[]} alerts @param {Record<string, any>} c */
  const linkedAlerts = (alerts, c) => {
    const ids = new Set([c.nativeRecordId, c.componentKey, c.referencedRecordId, c.componentId].filter(Boolean));
    return alerts.filter((a) => ids.has(a.sourceRecordId) || Object.values(a.context ?? {}).some((v) => typeof v === 'string' && ids.has(v)))
      .map((a) => ({ alertId: a.alertId, ruleId: a.ruleId, severity: a.severity, category: a.category, title: a.title, conditionState: a.conditionState, acknowledgment: a.acknowledgment, evaluationResult: a.evaluationResult }));
  };
  const counts = (/** @type {any[]} */ xs, /** @type {string} */ k) => { /** @type {Record<string, number>} */ const o = {}; for (const x of xs) o[x[k]] = (o[x[k]] ?? 0) + 1; return Object.fromEntries(Object.entries(o).sort(([a], [b]) => cmp(a, b))); };
  const common = { boundary: LINEAGE_BOUNDARY, provenance: LINEAGE_PROVENANCE };

  return {
    boundary: LINEAGE_BOUNDARY, methods: METHODS,

    // ---- reads ------------------------------------------------------------------------------------------
    /** Summary: completeness, discovery sources, metrics, counts and the latest snapshot. @param {unknown} systemId */
    overview(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const l = live(t.id); if (!l.ok) return l;
      const inv = l.value.inventory;
      let alignment = null;
      const latest = l.value.latestSnapshot;
      if (latest) {
        const v = verifiedSnapshot(t.id, latest.snapshotId);
        alignment = v.ok ? { snapshotId: latest.snapshotId, snapshotVersion: latest.snapshotVersion, completeness: latest.completeness, differences: snapshotAlignment(v.value.content, inv) } : { snapshotId: latest.snapshotId, error: 'Snapshot content could not be verified.' };
      }
      return { ok, systemId: t.id, system: l.value.system, completeness: inv.completeness, incompleteReasons: inv.incompleteReasons, sources: inv.sources, metrics: inv.metrics,
        counts: { components: inv.components.length, relationships: inv.relationships.length, byCategory: counts(inv.components, 'category'), byReferenceState: counts(inv.components, 'referenceState'),
          byOrigin: counts(inv.components, 'origin'), bySubsystem: counts(inv.components, 'sourceSubsystem'), relationshipsByType: counts(inv.relationships, 'type'), ...l.value.counts },
        latestSnapshot: latest, snapshotAlignment: alignment, methods: METHODS, limitations: BOM_LIMITATIONS, ...common };
    },
    /** @param {unknown} systemId @param {URLSearchParams} params */
    listComponents(systemId, params) {
      const q = validateComponentListQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const l = live(t.id); if (!l.ok) return l;
      const f = q.value, inv = l.value.inventory;
      const matched = inv.components.filter((c) => (!f.category || c.category === f.category) && (!f.subsystem || c.sourceSubsystem === f.subsystem) && (!f.referenceState || c.referenceState === f.referenceState)
        && (!f.provenance || c.provenanceType === f.provenance) && (!f.origin || c.origin === f.origin) && (!f.q || c.displayName.toLocaleLowerCase('en').includes(f.q) || c.componentKey.toLocaleLowerCase('en').includes(f.q)));
      return { ok, systemId: t.id, components: matched.slice(0, f.limit), matched: matched.length, total: inv.components.length, truncated: matched.length > f.limit, completeness: inv.completeness, incompleteReasons: inv.incompleteReasons, sources: inv.sources };
    },
    /** Component detail: provenance, direct upstream / downstream relationships, registered history, linked alerts. @param {unknown} systemId @param {unknown} key */
    componentDetail(systemId, key) {
      const p = parseComponentKey(key); if (!p.ok) return { ok: no, error: E.COMPONENT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const l = live(t.id); if (!l.ok) return l;
      const inv = l.value.inventory;
      const c = inv.components.find((x) => x.componentKey === key);
      if (!c) return { ok: no, error: E.COMPONENT_NOT_FOUND };
      let record = null, revisions = [];
      if (p.kind === 'REGISTERED') {
        const r = guarded(() => store.linComponentRecord({ systemId: t.id, componentId: p.componentId }), E.UNAVAILABLE); if (!r.ok) return r;
        if (r.value) { record = r.value.component; revisions = r.value.revisions; }
      }
      const al = guarded(() => store.linAlerts({ systemId: t.id }), E.UNAVAILABLE);
      return { ok, systemId: t.id, component: c, record, revisions, upstream: inv.relationships.filter((r) => r.sourceKey === key), downstream: inv.relationships.filter((r) => r.targetKey === key),
        linkedAlerts: al.ok ? linkedAlerts(al.value, c) : null, linkedAlertsAvailable: al.ok, completeness: inv.completeness, incompleteReasons: inv.incompleteReasons, ...common };
    },
    /** All inventory relationships plus every declared relationship record (active and retired). @param {unknown} systemId */
    listRelationships(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const l = live(t.id); if (!l.ok) return l;
      const d = guarded(() => store.linDeclaredRelationships({ systemId: t.id }), E.UNAVAILABLE); if (!d.ok) return d;
      const inv = l.value.inventory;
      return { ok, systemId: t.id, relationships: inv.relationships, declared: d.value.relationships, incomingCrossSystem: d.value.incoming, declaredTotal: d.value.total, completeness: inv.completeness, incompleteReasons: inv.incompleteReasons, ...common };
    },
    /** @param {unknown} systemId @param {unknown} relationshipId */
    relationshipDetail(systemId, relationshipId) {
      if (typeof relationshipId !== 'string' || !RELATIONSHIP_ID_PATTERN.test(relationshipId)) return { ok: no, error: E.RELATIONSHIP_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.linRelationshipRecord({ systemId: t.id, relationshipId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.RELATIONSHIP_NOT_FOUND };
      return { ok, systemId: t.id, relationship: r.value.relationship, revisions: r.value.revisions, ...common };
    },
    /** Upstream / downstream traversal over the live inventory or a recorded snapshot. @param {unknown} systemId @param {URLSearchParams} params */
    lineage(systemId, params) {
      const q = validateTraversalQuery(params, false); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const src = traversalSource(t.id, q.value.snapshotId); if (!src.ok) return src;
      const res = traverse(src.inv, q.value.componentKey, /** @type {'UPSTREAM' | 'DOWNSTREAM'} */ (q.value.direction), { maxDepth: q.value.maxDepth });
      if (!res) return { ok: no, error: E.COMPONENT_NOT_FOUND };
      return { ok, systemId: t.id, snapshotId: q.value.snapshotId, source: q.value.snapshotId ? 'SNAPSHOT' : 'LIVE', ...res, ...common };
    },
    /** Downstream impact analysis (recorded potential dependents). @param {unknown} systemId @param {URLSearchParams} params */
    impact(systemId, params) {
      const q = validateTraversalQuery(params, true); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const src = traversalSource(t.id, q.value.snapshotId); if (!src.ok) return src;
      const res = impactAnalysis(src.inv, q.value.componentKey, { maxDepth: q.value.maxDepth });
      if (!res) return { ok: no, error: E.COMPONENT_NOT_FOUND };
      const al = guarded(() => store.linAlerts({ systemId: t.id }), E.UNAVAILABLE);
      const linked = al.ok ? res.nodes.flatMap((n) => linkedAlerts(al.value, n).map((a) => ({ ...a, componentKey: n.componentKey }))).slice(0, LINEAGE_LIMITS.linkedAlertsMax) : null;
      return { ok, systemId: t.id, snapshotId: q.value.snapshotId, source: q.value.snapshotId ? 'SNAPSHOT' : 'LIVE', ...res, linkedAlerts: linked, linkedAlertsAvailable: al.ok, ...common };
    },
    /** @param {unknown} systemId */
    listSnapshots(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.linSnapshots({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, systemId: t.id, snapshots: r.value.snapshots, total: r.value.total, ...common };
    },
    /** Snapshot with re-verified digest and AI-BOM sections A–F. @param {unknown} systemId @param {unknown} snapshotId */
    snapshotDetail(systemId, snapshotId) {
      if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_PATTERN.test(snapshotId)) return { ok: no, error: E.SNAPSHOT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.linSnapshot({ systemId: t.id, snapshotId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.SNAPSHOT_NOT_FOUND };
      const { canonicalContent: _c, ...snap } = r.value;
      return { ok, systemId: t.id, snapshot: snap, sections: snap.content ? bomSections(/** @type {any} */ (snap.content)) : null, ...common };
    },
    /** JSON / CSV export of a verified snapshot. @param {unknown} systemId @param {unknown} snapshotId @param {URLSearchParams} params */
    exportSnapshot(systemId, snapshotId, params) {
      for (const k of params.keys()) if (k !== 'format') return { ok: no, error: E.INVALID_INPUT, fieldErrors: { query: `Unsupported query parameter: ${k}.` } };
      const format = params.get('format') ?? 'json';
      if (format !== 'json' && format !== 'csv') return { ok: no, error: E.INVALID_INPUT, fieldErrors: { format: 'Format must be json or csv.' } };
      if (typeof snapshotId !== 'string' || !SNAPSHOT_ID_PATTERN.test(snapshotId)) return { ok: no, error: E.SNAPSHOT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const v = verifiedSnapshot(t.id, snapshotId); if (!v.ok) return v;
      const s = v.value;
      const meta = { snapshotId: s.snapshotId, snapshotVersion: s.snapshotVersion, label: s.label, contentSha256: s.contentSha256, generatedAt: s.generatedAt };
      const file = `ai-bom_${t.id}_v${s.snapshotVersion}_${s.snapshotId}.${format}`;
      const body = format === 'csv' ? bomCsv(meta, s.content) : JSON.stringify({
        exportSchemaVersion: EXPORT_SCHEMA_VERSION,
        snapshot: { snapshotId: s.snapshotId, systemId: s.systemId, snapshotVersion: s.snapshotVersion, label: s.label, purpose: s.purpose, schemaVersion: s.schemaVersion, methodVersion: s.methodVersion,
          completeness: s.completeness, incompleteReasons: s.incompleteReasons, previousSnapshotId: s.previousSnapshotId, generatedAt: s.generatedAt, recordedBy: null, actorVerification: 'unverified' },
        contentSha256: s.contentSha256,
        digestMethod: 'SHA-256 (hex) of the UTF-8 canonical JSON of "content": object keys sorted recursively, no insignificant whitespace, array order as stored. Consistency check only — not authenticity.',
        content: s.content, sections: bomSections(/** @type {any} */ (s.content)), boundary: LINEAGE_BOUNDARY,
      }, null, 2) + '\n';
      if (Buffer.byteLength(body, 'utf8') > LINEAGE_LIMITS.exportMaxBytes) return { ok: no, error: E.EXPORT_TOO_LARGE };
      return { ok, systemId: t.id, format, fileName: file, contentType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8', body, contentSha256: s.contentSha256 };
    },
    /** @param {unknown} systemId @param {URLSearchParams} params */
    compare(systemId, params) {
      const q = validateCompareQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const a = verifiedSnapshot(t.id, q.value.base); if (!a.ok) return a;
      const b = verifiedSnapshot(t.id, q.value.target); if (!b.ok) return b;
      const res = compareBoms({ snapshotId: a.value.snapshotId, content: /** @type {any} */ (a.value.content) }, { snapshotId: b.value.snapshotId, content: /** @type {any} */ (b.value.content) });
      if (res.status === 'INCOMPATIBLE') return { ok: no, error: E.INCOMPATIBLE_SNAPSHOTS, fieldErrors: { target: /** @type {any} */ (res).reasons.join(' ') } };
      const meta = (/** @type {any} */ s) => ({ snapshotId: s.snapshotId, snapshotVersion: s.snapshotVersion, label: s.label, completeness: s.completeness, contentSha256: s.contentSha256, generatedAt: s.generatedAt });
      return { ok, systemId: t.id, base: meta(a.value), target: meta(b.value), comparison: res, ...common };
    },
    /** The exact conditions the GMR-LIN rules read. @param {unknown} systemId */
    monitoringStatus(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.linMonitoringStatus({ systemId: t.id }), E.UNAVAILABLE);
      if (!r.ok) return { ok, systemId: t.id, available: false, ruleIds: LINEAGE_RULE_IDS, conditions: [], snapshot: null,
        note: 'A registry discovery source is unavailable or truncated: GMR-LIN rules are not evaluated for this system and existing lineage alerts are kept (never cleared).' };
      const res = /** @type {any[]} */ (r.value.results);
      return { ok, systemId: t.id, available: true, ruleIds: LINEAGE_RULE_IDS, conditions: res, snapshot: r.value.snapshot,
        counts: { unresolvedMandatory: res.filter((x) => x.lin001).length, missingEvidence: res.filter((x) => x.lin002).length, suspended: res.filter((x) => x.suspended).length, snapshotDifferences: r.value.snapshot ? r.value.snapshot.diffCount : null } };
    },

    // ---- writes -----------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    registerComponent(systemId, body) {
      const v = validateRegisterComponentRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const d = v.value.definition;
      const r = guarded(() => store.linRegisterComponent({ systemId: t.id, componentId: generateId.component(generateUuid), definition: d, submissionKey: v.value.submissionKey, fingerprint: fp(['component', t.id, d]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'component', ['created']) : r;
    },
    /** Only user-registered components are revisable; discovered components are read-only views of their source records. @param {unknown} systemId @param {unknown} key @param {unknown} body */
    reviseComponent(systemId, key, body) {
      const p = parseComponentKey(key);
      if (!p.ok) return { ok: no, error: E.COMPONENT_NOT_FOUND };
      if (p.kind !== 'REGISTERED' || !COMPONENT_ID_PATTERN.test(String(p.componentId))) return { ok: no, error: { ...E.METHOD_NOT_ALLOWED, message: 'Discovered components are read-only views of their QW10–QW20 source records; only registered components (REGISTERED:LCM-…) can be revised.' } };
      const v = validateRevisionRequest(body, 'component'); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.linReviseComponent({ systemId: t.id, componentId: p.componentId, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-component', t.id, p.componentId, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'component', ['revised']) : r;
    },
    /** @param {unknown} systemId @param {unknown} body */
    declareRelationship(systemId, body) {
      const v = validateDeclareRelationshipRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const d = v.value.declaration;
      const r = guarded(() => store.linDeclareRelationship({ systemId: t.id, relationshipId: generateId.relationship(generateUuid), declaration: d, submissionKey: v.value.submissionKey, fingerprint: fp(['relationship', t.id, d]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'relationship', ['created']) : r;
    },
    /** @param {unknown} systemId @param {unknown} relationshipId @param {unknown} body */
    reviseRelationship(systemId, relationshipId, body) {
      if (typeof relationshipId !== 'string' || !RELATIONSHIP_ID_PATTERN.test(relationshipId)) return { ok: no, error: E.RELATIONSHIP_NOT_FOUND };
      const v = validateRevisionRequest(body, 'relationship'); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.linReviseRelationship({ systemId: t.id, relationshipId, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-relationship', t.id, relationshipId, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'relationship', ['revised', 'retired']) : r;
    },
    /** @param {unknown} systemId @param {unknown} body */
    generateSnapshot(systemId, body) {
      const v = validateGenerateSnapshotRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.linGenerateSnapshot({ systemId: t.id, snapshotId: generateId.snapshot(generateUuid), label: v.value.label, purpose: v.value.purpose, assessments,
        submissionKey: v.value.submissionKey, fingerprint: fp(['snapshot', t.id, v.value.label, v.value.purpose]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'snapshot', ['created']) : r;
    },
  };

  /** @param {string} systemId @param {string | null} snapshotId */
  function traversalSource(systemId, snapshotId) {
    if (snapshotId) {
      const v = verifiedSnapshot(systemId, snapshotId); if (!v.ok) return v;
      return { ok, inv: fromSnapshot(/** @type {any} */ (v.value.content)) };
    }
    const l = live(systemId); if (!l.ok) return l;
    return { ok, inv: l.value.inventory };
  }
}
