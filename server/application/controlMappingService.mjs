/**
 * QUICKWIN-13 — governance control catalog and risk-to-control mapping (application service).
 *
 * Orchestration only:
 *   1. the system id is resolved through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (controlMappingContract.mjs) and the control looked up in the
 *      server-owned catalog;
 *   3. the latest STORED assessment of the system is read from the Persistent Local Governance
 *      History; the caller's expectedAssessmentEventId must match it, and the mapping's assessment
 *      context is copied from that stored record (never from the request);
 *   4. the registry store writes the mapping and its change event in one transaction (replay,
 *      retired, duplicate, revision and history-capacity checks happen inside it).
 * It never changes the risk decision, the assessment history, authorization, lifecycle stage or
 * owner, never infers implementation from a risk decision and never asserts an actor.
 */
import {
  validateCreateMappingRequest, validateUpdateMappingRequest, validateMappingHistoryQuery, checkMappingRules, contextFromAssessment, deriveContextStatus,
  generateMappingId, generateMappingEventId, CONTROL_MAPPING_ERROR_CATALOG, IMPLEMENTATION_PROVENANCE, MAPPING_HISTORY_CAPACITY, MAPPINGS_PER_SYSTEM_MAX,
  MAPPING_ID_PATTERN, APPLICABILITY_VALUES, IMPLEMENTATION_STATUSES, REVIEW_REQUIRED_STATUSES,
} from '../contracts/controlMappingContract.mjs';
import { GOVERNANCE_CONTROLS, CONTROL_CATEGORIES, CATALOG_VERSION, findControl } from '../domain/governanceControlCatalog.mjs';

const E = CONTROL_MAPPING_ERROR_CATALOG;
const EDITABLE = /** @type {const} */ (['applicability', 'rationale', 'responsibleOwner', 'implementationStatus']);

/**
 * @typedef {{ code: string, status: number, message: string }} MappingError
 * @typedef {{ eventId: string, policyVersion: string, decision: string, recordedAt: string }} StoredAssessment
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any>, revision: number } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: {
 *     status: () => { available: boolean },
 *     createMapping: (input: any) => any, updateMapping: (input: any) => any,
 *     listMappings: (q: { systemId: string, limit: number }) => any,
 *     mappingHistory: (q: { systemId: string, mappingId: string, limit: number }) => any,
 *     allMappings: (limit: number) => { records: Record<string, any>[], unreadableRecords: number },
 *   } | null,
 *   latestAssessment: (systemId: string) => ({ ok: true, record: StoredAssessment | null } | { ok: false }),
 *   latestAssessments: (max: number) => ({ ok: true, bySystem: Map<string, string> } | { ok: false }),
 *   generateUuid: () => string,
 *   now: () => Date,
 * }} deps
 */
export function createControlMappingService({ resolveSystem, store, latestAssessment, latestAssessments, generateUuid, now }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, record: Record<string, any> } | { ok: false, error: MappingError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (r.ok) return r;
    const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
    return { ok: false, error: map[r.reason] ?? E.UNAVAILABLE };
  };
  /** @param {string} id */
  const latestFor = (id) => {
    try { const r = latestAssessment(id); return r.ok ? { available: true, record: r.record } : { available: false, record: null }; } catch { return { available: false, record: null }; }
  };
  /** @param {Record<string, any>} m @param {{ available: boolean, record: StoredAssessment | null }} latest */
  const view = (m, latest) => ({ ...m, contextStatus: deriveContextStatus(m.assessmentContext, { available: latest.available, latestEventId: latest.record?.eventId ?? null }) });
  /** @param {{ available: boolean, record: StoredAssessment | null }} latest */
  const latestView = (latest) => ({ available: latest.available, assessment: latest.available ? contextFromAssessment(latest.record) : null });
  /** @param {{ outcome: string }} r @param {Record<string, MappingError>} extra */
  const failure = (r, extra = {}) => {
    /** @type {Record<string, MappingError>} */
    const map = {
      'not-found': E.NOT_FOUND, 'mapping-not-found': E.MAPPING_NOT_FOUND, retired: E.NOT_SUPPORTED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT,
      'no-change': E.NO_CHANGE, capacity: E.HISTORY_CAPACITY, 'context-changed': E.ASSESSMENT_CONTEXT_CHANGED, 'unknown-control': E.UNKNOWN_CONTROL, ...extra,
    };
    return map[r.outcome] ?? E.WRITE_FAILED;
  };

  return {
    /** The server-owned catalog (deterministic order). */
    catalog() {
      return { catalogVersion: CATALOG_VERSION, categories: CONTROL_CATEGORIES, controls: GOVERNANCE_CONTROLS };
    },

    /**
     * Mappings of one registered system, each with its derived assessment-context status.
     * @param {unknown} systemId @param {URLSearchParams} params
     */
    list(systemId, params) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if ([...params.keys()].length) return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      let page;
      try { page = store.listMappings({ systemId: id, limit: MAPPINGS_PER_SYSTEM_MAX }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      if (!page.found) return { ok: /** @type {const} */ (false), error: E.NOT_FOUND };
      const latest = latestFor(id);
      return { ok: /** @type {const} */ (true), systemId: id, system: page.record, latestAssessment: latestView(latest), records: page.records.map((/** @type {any} */ m) => view(m, latest)), unreadableRecords: page.unreadableRecords };
    },

    /**
     * @param {unknown} systemId @param {unknown} body
     * @returns {{ ok: true, status: 200 | 201, mapping: Record<string, any>, event: Record<string, any>, replayed: boolean }
     *   | { ok: false, error: MappingError, fieldErrors?: Record<string, string>, mappingId?: string }}
     */
    create(systemId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      const v = validateCreateMappingRequest(body);
      if (!v.ok) return { ok: false, error: v.error, fieldErrors: v.fieldErrors };
      const control = findControl(v.value.controlId);
      if (!control) return { ok: false, error: E.UNKNOWN_CONTROL, fieldErrors: { controlId: E.UNKNOWN_CONTROL.message } };
      if (!store || !usable()) return { ok: false, error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const latest = latestFor(id);
      if (!latest.available) return { ok: false, error: E.UNAVAILABLE };
      const { controlId, applicability, rationale, responsibleOwner, implementationStatus, expectedAssessmentEventId, submissionKey } = v.value;
      const contextOk = (latest.record?.eventId ?? null) === expectedAssessmentEventId;
      const fingerprint = JSON.stringify([id, controlId, applicability, rationale, responsibleOwner, implementationStatus, expectedAssessmentEventId]);
      const ctx = contextFromAssessment(latest.record);
      let r;
      try {
        r = store.createMapping({
          systemId: id, controlId, submissionKey, fingerprint, contextOk,
          build: () => {
            const at = now().toISOString();
            const mappingId = generateMappingId(generateUuid);
            const fields = { applicability, rationale, responsibleOwner, implementationStatus };
            return {
              mapping: { mappingId, systemId: id, controlId, catalogVersion: control.catalogVersion, ...fields, implementationProvenance: IMPLEMENTATION_PROVENANCE, assessmentContext: ctx, createdAt: at, updatedAt: at, revision: 1, recordedBy: null, actorVerification: 'unverified' },
              event: {
                eventId: generateMappingEventId(generateUuid), mappingId, systemId: id, controlId, eventType: 'CREATED',
                changes: [...EDITABLE.map((f) => ({ field: f, previousValue: null, newValue: fields[f] })), { field: 'assessmentEventId', previousValue: null, newValue: ctx?.eventId ?? null }],
                reason: null, recordedAt: at, resultingRevision: 1, assessmentContext: ctx, recordedBy: null, actorVerification: 'unverified',
              },
            };
          },
        });
      } catch { return { ok: false, error: E.WRITE_FAILED }; }
      if (r.outcome === 'created' || r.outcome === 'replayed') {
        const replayed = r.outcome === 'replayed';
        return { ok: true, status: replayed ? 200 : 201, mapping: view(r.mapping, latest), event: r.event, replayed };
      }
      if (r.outcome === 'duplicate') return { ok: false, error: E.DUPLICATE_MAPPING, fieldErrors: { controlId: E.DUPLICATE_MAPPING.message }, mappingId: r.mappingId };
      if (r.outcome === 'unknown-control') return { ok: false, error: E.UNKNOWN_CONTROL, fieldErrors: { controlId: E.UNKNOWN_CONTROL.message } };
      return { ok: false, error: failure(r) };
    },

    /**
     * @param {unknown} systemId @param {unknown} mappingId @param {unknown} body
     * @returns {{ ok: true, status: 200 | 201, mapping: Record<string, any>, event: Record<string, any>, replayed: boolean }
     *   | { ok: false, error: MappingError, fieldErrors?: Record<string, string> }}
     */
    update(systemId, mappingId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (typeof mappingId !== 'string' || !MAPPING_ID_PATTERN.test(mappingId)) return { ok: false, error: E.INVALID_MAPPING_ID };
      const v = validateUpdateMappingRequest(body);
      if (!v.ok) return { ok: false, error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: false, error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const latest = latestFor(id);
      if (!latest.available) return { ok: false, error: E.UNAVAILABLE };
      const { patch, expectedAssessmentEventId, expectedRevision, reason, submissionKey } = v.value;
      const contextOk = (latest.record?.eventId ?? null) === expectedAssessmentEventId;
      const ctx = contextFromAssessment(latest.record);
      const fingerprint = JSON.stringify([id, mappingId, EDITABLE.map((f) => (Object.hasOwn(patch, f) ? patch[f] : '\u0000absent')), expectedAssessmentEventId, expectedRevision, reason]);
      let r;
      try {
        r = store.updateMapping({
          systemId: id, mappingId, expectedRevision, submissionKey, fingerprint, contextOk, historyCapacity: MAPPING_HISTORY_CAPACITY,
          decide: (/** @type {Record<string, any>} */ current) => {
            const next = {
              applicability: patch.applicability ?? current.applicability,
              rationale: Object.hasOwn(patch, 'rationale') ? patch.rationale : current.rationale,
              responsibleOwner: Object.hasOwn(patch, 'responsibleOwner') ? patch.responsibleOwner : current.responsibleOwner,
              implementationStatus: patch.implementationStatus ?? current.implementationStatus,
            };
            const fieldErrors = checkMappingRules(next);
            if (Object.keys(fieldErrors).length) return { outcome: 'invalid', fieldErrors };
            /** @type {Array<{ field: string, previousValue: string | null, newValue: string | null }>} */
            const changes = EDITABLE.filter((f) => current[f] !== next[f]).map((f) => ({ field: f, previousValue: current[f], newValue: next[f] }));
            const before = current.assessmentContext?.eventId ?? null;
            const after = ctx?.eventId ?? null;
            if (before !== after) changes.push({ field: 'assessmentEventId', previousValue: before, newValue: after });
            if (!changes.length) return { outcome: 'no-change' };
            return { next: { ...next, assessmentContext: ctx }, changes };
          },
          buildEvent: (/** @type {{ changes: any[], resultingRevision: number, controlId: string, assessmentContext: any }} */ x) => ({
            eventId: generateMappingEventId(generateUuid), mappingId, systemId: id, controlId: x.controlId, eventType: 'UPDATED', changes: x.changes, reason,
            recordedAt: now().toISOString(), resultingRevision: x.resultingRevision, assessmentContext: x.assessmentContext, recordedBy: null, actorVerification: 'unverified',
          }),
        });
      } catch { return { ok: false, error: E.WRITE_FAILED }; }
      if (r.outcome === 'applied' || r.outcome === 'replayed') {
        const replayed = r.outcome === 'replayed';
        return { ok: true, status: replayed ? 200 : 201, mapping: view(r.mapping, latest), event: r.event, replayed };
      }
      if (r.outcome === 'invalid') return { ok: false, error: E.INVALID_INPUT, fieldErrors: r.fieldErrors };
      const error = failure(r);
      if (r.outcome === 'no-change') return { ok: false, error, fieldErrors: { form: error.message } };
      return { ok: false, error };
    },

    /**
     * One mapping with its bounded newest-first change history.
     * @param {unknown} systemId @param {unknown} mappingId @param {URLSearchParams} params
     */
    history(systemId, mappingId, params) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (typeof mappingId !== 'string' || !MAPPING_ID_PATTERN.test(mappingId)) return { ok: /** @type {const} */ (false), error: E.INVALID_MAPPING_ID };
      const q = validateMappingHistoryQuery(params);
      if (!q.ok) return q;
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      let page;
      try { page = store.mappingHistory({ systemId: id, mappingId, limit: q.limit }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      if (!page.found) return { ok: /** @type {const} */ (false), error: page.missing === 'system' ? E.NOT_FOUND : E.MAPPING_NOT_FOUND };
      const latest = latestFor(id);
      return { ok: /** @type {const} */ (true), systemId: id, mapping: view(page.mapping, latest), latestAssessment: latestView(latest), events: page.events, total: page.total, limit: q.limit, unreadableRecords: page.unreadableRecords };
    },

    /**
     * Per-system factual mapping counts (systems with at least one mapping). reviewRequired is null
     * when the assessment history cannot be read. Declared statuses are counted as declared only.
     * @param {number} maxSystems
     */
    summary(maxSystems) {
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      let page;
      try { page = store.allMappings(maxSystems * MAPPINGS_PER_SYSTEM_MAX); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      let latest;
      try { latest = latestAssessments(maxSystems); } catch { latest = { ok: false }; }
      const bySystem = latest.ok ? /** @type {{ ok: true, bySystem: Map<string, string> }} */ (latest).bySystem : null;
      /** @type {Map<string, any>} */
      const out = new Map();
      for (const m of page.records) {
        let s = out.get(m.systemId);
        if (!s) {
          s = { systemId: m.systemId, mapped: 0, applicability: Object.fromEntries(APPLICABILITY_VALUES.map((x) => [x, 0])), implementation: Object.fromEntries(IMPLEMENTATION_STATUSES.map((x) => [x, 0])), applicableNotEvaluated: 0, reviewRequired: bySystem ? 0 : null };
          out.set(m.systemId, s);
        }
        s.mapped++;
        s.applicability[m.applicability]++;
        if (m.applicability === 'APPLICABLE') {
          s.implementation[m.implementationStatus]++;
          if (m.implementationStatus === 'NOT_EVALUATED') s.applicableNotEvaluated++;
        }
        if (bySystem) {
          const status = deriveContextStatus(m.assessmentContext, { available: true, latestEventId: bySystem.get(m.systemId) ?? null });
          if (REVIEW_REQUIRED_STATUSES.includes(status)) s.reviewRequired++;
        }
      }
      return { ok: /** @type {const} */ (true), statuses: [...out.values()], assessmentContextAvailable: bySystem !== null, unreadableRecords: page.unreadableRecords };
    },
  };
}
