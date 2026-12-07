/**
 * QUICKWIN-24 — enterprise AI incident management & response assurance (application service).
 *
 * Orchestration only:
 *   1. requests resolve the AI system through the registry (fixtures read-only, unknown ids 404);
 *   2. the request is validated (incidentManagementContract.mjs); verified-identity, verification, legal / serious-
 *      incident / deadline / causality determinations, server-decided state, execution, URL-fetch and credential-shaped
 *      input is refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay);
 *   4. the store re-checks the primary system, incident status, expected revision, scope and every referenced record
 *      inside one IMMEDIATE transaction;
 *   5. the pure domain derives lifecycle transitions, closure prerequisites, counts and the CSV;
 *   6. after any fresh write, the existing QUICKWIN-16 monitoring evaluation runs once (GMR-INC rules).
 * Nothing here confirms an incident, infers severity or causality, executes a response action, contacts anyone,
 * submits a notification, or changes a risk decision, control, evidence record, review, alert or authorization.
 */
import {
  INC_ERROR_CATALOG, INC_BOUNDARY, INC_PROVENANCE, INC_LIMITATIONS, INC_LIMITS, METHODS, EXPORT_SCHEMA_VERSION, INCIDENT_METHOD_VERSION, ID_PATTERNS, INC_SETTINGS,
  validateRegisterIncidentRequest, validateTriageRequest, validateTransitionRequest, validateClosureRequest, validateLinkRequest, validateRecordActionRequest, validateReviseActionRequest,
  validateReportingReviewRequest, validatePostReviewRequest, validateListQuery, validateExportQuery,
} from '../contracts/incidentManagementContract.mjs';
import { INCIDENT_RULE_IDS } from '../contracts/governanceAlertContract.mjs';
import { canonicalJson } from '../domain/aiLineage.mjs';
import { incidentCsv } from '../domain/incidentManagement.mjs';

const E = INC_ERROR_CATALOG;
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);

/**
 * @typedef {{ code: string, status: number, message: string }} IncError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   now: () => Date,
 *   onIncidentRecorded?: () => Record<string, any>,
 * }} deps
 */
export function createIncidentManagementService({ resolveSystem, store, sha256Hex, now, onIncidentRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string } | { ok: false, error: IncError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: no, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: no, error: E.UNAVAILABLE };
    return { ok, id: String(r.record.id) };
  };
  /** @type {Record<string, IncError>} */
  const OUTCOME = {
    'system-not-found': E.NOT_FOUND, 'system-retired': E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY, 'no-change': E.NO_CHANGE,
    'incident-not-found': E.INCIDENT_NOT_FOUND, 'action-not-found': E.ACTION_NOT_FOUND, 'primary-system-required': E.PRIMARY_SYSTEM_REQUIRED, 'affected-system-invalid': E.AFFECTED_SYSTEM_INVALID,
    'duplicate-incident': E.DUPLICATE_INCIDENT, 'invalid-transition': E.INVALID_TRANSITION, 'transition-prerequisite': E.TRANSITION_PREREQUISITE, 'closure-prerequisites': E.CLOSURE_PREREQUISITES,
    'incident-closed': E.INCIDENT_CLOSED, 'incident-not-triaged': E.INCIDENT_NOT_TRIAGED, 'source-not-found': E.SOURCE_NOT_FOUND, 'source-out-of-scope': E.SOURCE_OUT_OF_SCOPE,
    'evidence-not-admissible': E.EVIDENCE_NOT_ADMISSIBLE, 'duplicate-link': E.DUPLICATE_LINK, 'requirement-not-found': E.REQUIREMENT_NOT_FOUND, 'action-terminal': E.ACTION_TERMINAL, invalid: E.INVALID_INPUT,
  };
  /** Refusal details that help the user act (never server secrets). @param {Record<string, any>} r */
  const failure = (r) => ({ ok: no, error: r.error ?? OUTCOME[r.outcome] ?? E.WRITE_FAILED, ...(r.fieldErrors ? { fieldErrors: r.fieldErrors } : {}),
    ...(r.currentRevision !== undefined ? { currentRevision: r.currentRevision } : {}), ...(r.unmet ? { unmet: r.unmet } : {}), ...(r.allowed ? { allowedTransitions: r.allowed } : {}),
    ...(r.existingIncidentId ? { existingIncidentId: r.existingIncidentId } : {}), ...(r.primarySystemId ? { primarySystemId: r.primarySystemId } : {}),
    ...(r.sourceSystemId ? { sourceSystemId: r.sourceSystemId } : {}) });
  /** @template T @param {() => T} fn @param {IncError} onError */
  const guarded = (fn, onError) => { try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  const at = () => now().toISOString();
  const fp = (/** @type {unknown} */ v) => sha256Hex(canonicalJson(v));
  /** The fingerprint covers the request content, not its submission key. @param {Record<string, any>} x */
  const strip = ({ submissionKey: _k, ...rest }) => rest;
  const monitor = () => { if (!onIncidentRecorded) return { triggered: false, reason: 'Monitoring is not attached.' }; try { return onIncidentRecorded(); } catch { return { triggered: false, reason: 'Monitoring evaluation could not run.' }; } };
  const common = { boundary: INC_BOUNDARY, provenance: INC_PROVENANCE };
  const idOk = (/** @type {keyof typeof ID_PATTERNS} */ kind, /** @type {unknown} */ id) => typeof id === 'string' && ID_PATTERNS[kind].test(id);
  /** @param {URLSearchParams} params */
  const noQuery = (params) => { for (const k of params.keys()) return { ok: no, error: E.INVALID_INPUT, fieldErrors: { query: `Unsupported query parameter: ${k}.` } }; return null; };
  /**
   * Answer a write: the stored detail of the incident after the write (or its replay).
   * @param {Record<string, any>} r @param {string} systemId @param {string} incidentId @param {boolean} [created]
   */
  const saved = (r, systemId, incidentId, created = false) => {
    if (r.outcome !== 'recorded' && r.outcome !== 'replayed') return failure(r);
    const fresh = r.outcome === 'recorded';
    const monitoring = fresh ? monitor() : { triggered: false, reason: 'Replayed submission: nothing new was recorded.' };
    const d = guarded(() => store.incDetail({ systemId, incidentId }), E.UNAVAILABLE);
    if (!d.ok || !d.value) return { ok, status: fresh && created ? 201 : 200, replayed: !fresh, subjectId: r.subjectId, incidentId, detail: null, monitoring, ...common };
    return { ok, status: fresh && created ? 201 : 200, replayed: !fresh, subjectId: r.subjectId, incidentId, detail: d.value, monitoring, ...common };
  };
  /** @param {unknown} systemId @param {unknown} incidentId */
  const target = (systemId, incidentId) => {
    const t = resolve(systemId); if (!t.ok) return t;
    if (!idOk('incident', incidentId)) return { ok: no, error: E.INCIDENT_NOT_FOUND };
    return { ok, id: t.id, incidentId: /** @type {string} */ (incidentId) };
  };
  /** @param {string} body @param {'json' | 'csv'} format @param {string} fileName */
  const exported = (body, format, fileName) => {
    if (Buffer.byteLength(body, 'utf8') > INC_LIMITS.exportMaxBytes) return { ok: no, error: E.EXPORT_TOO_LARGE };
    return { ok, format, fileName, contentType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8', body, contentSha256: sha256Hex(body) };
  };

  return {
    boundary: INC_BOUNDARY, methods: METHODS, ruleIds: INCIDENT_RULE_IDS,

    // ---- reads ----------------------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {URLSearchParams} params */
    list(systemId, params) {
      const q = validateListQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.incList({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      const f = q.value;
      const incidents = /** @type {Array<Record<string, any>>} */ (r.value.incidents).filter((i) => (!f.status || (f.status === 'OPEN' ? i.status !== 'CLOSED' : i.status === f.status))
        && (!f.severity || i.severity === f.severity) && (!f.category || i.category === f.category) && (!f.classification || i.classification === f.classification)
        && (!f.q || `${i.title} ${i.description} ${i.incidentId}`.toLocaleLowerCase('en').includes(f.q)));
      return { ok, system: r.value.system, incidents, total: r.value.incidents.length, filters: f, overview: r.value.overview, evaluatedOn: r.value.evaluatedOn, settings: INC_SETTINGS, methods: METHODS,
        limitations: INC_LIMITATIONS, ruleIds: INCIDENT_RULE_IDS, ...common };
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {URLSearchParams} params */
    detail(systemId, incidentId, params) {
      const q = noQuery(params); if (q) return q;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const r = guarded(() => store.incDetail({ systemId: t.id, incidentId: t.incidentId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.INCIDENT_NOT_FOUND };
      return { ok, ...r.value, settings: INC_SETTINGS, methods: METHODS, limitations: INC_LIMITATIONS, ...common };
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {URLSearchParams} params */
    timeline(systemId, incidentId, params) {
      const q = noQuery(params); if (q) return q;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const r = guarded(() => store.incTimeline({ systemId: t.id, incidentId: t.incidentId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.INCIDENT_NOT_FOUND };
      return { ok, ...r.value, ordering: 'Recorded order (a monotonically increasing local sequence). Declared occurrence and discovery times are shown as declared, not as verified facts.', ...common };
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {URLSearchParams} params */
    linkCandidates(systemId, incidentId, params) {
      const q = noQuery(params); if (q) return q;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const r = guarded(() => store.incLinkCandidates({ systemId: t.id, incidentId: t.incidentId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.INCIDENT_NOT_FOUND };
      return { ok, ...r.value, settings: INC_SETTINGS, ...common };
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {URLSearchParams} params */
    exportIncident(systemId, incidentId, params) {
      const q = validateExportQuery(params); if (!q.ok) return q;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const r = guarded(() => store.incExportData({ systemId: t.id, incidentId: t.incidentId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.INCIDENT_NOT_FOUND };
      const d = r.value;
      const generatedAt = at();
      const base = `prasastek-incident-${t.incidentId}`;
      if (q.value.format === 'json') {
        const doc = { schemaVersion: EXPORT_SCHEMA_VERSION, methodVersion: INCIDENT_METHOD_VERSION, generatedAt, exportedFrom: { systemId: t.id, role: d.role }, incident: d.incident,
          primarySystem: d.primarySystem, affectedSystems: d.affectedSystems, history: d.history, links: d.links, actions: d.actions, reportingReviews: d.reportingReviews,
          postIncidentReviews: d.postIncidentReviews, unresolvedItems: d.unresolvedItems, admissibleEvidenceIds: d.admissibleEvidenceIds, alerts: d.alerts, timeline: d.timeline,
          boundary: INC_BOUNDARY, provenance: INC_PROVENANCE, limitations: INC_LIMITATIONS, methods: METHODS };
        return exported(JSON.stringify(doc, null, 2) + '\n', 'json', `${base}.json`);
      }
      const i = d.incident;
      /** @type {Array<Record<string, unknown>>} */
      const rows = [
        ...d.history.map((h) => ({ record_type: 'INCIDENT_REVISION', record_id: h.incidentId, revision: h.revision, recorded_at: h.recordedAt, status: h.status, classification: h.classification,
          severity: h.severity, category_or_type: h.category, owner_or_actor: h.declaredActor, target_or_review_date: h.triageDueOn, text: h.title, notes: `${h.eventType}${h.reason ? `: ${h.reason}` : ''}` })),
        ...d.affectedSystems.map((a) => ({ record_type: 'AFFECTED_SYSTEM', record_id: a.systemId, revision: a.addedRevision, recorded_at: a.recordedAt, text: a.name ?? '', notes: 'Explicitly linked affected system (declared).' })),
        ...d.links.map((l) => ({ record_type: 'SOURCE_LINK', record_id: l.linkId, revision: l.incidentRevisionAtLink, recorded_at: l.recordedAt, relationship: l.relationship, source_type: l.sourceType,
          source_id: l.sourceId, source_system_id: l.sourceSystemId, source_revision_at_link: l.sourceRevisionAtLink, live_state: l.liveState, owner_or_actor: l.declaredActor, text: l.linkReason,
          notes: `${l.sourceLabelAtLink}${l.changedSinceLink ? ' (changed since linked)' : ''}; causality not inferred` })),
        ...d.actions.flatMap((a) => a.history.map((h) => ({ record_type: 'ACTION_REVISION', record_id: h.actionId, revision: h.revision, recorded_at: h.recordedAt, status: h.status, category_or_type: h.actionType,
          owner_or_actor: h.owner, target_or_review_date: h.targetDate, text: h.description, notes: h.status === 'COMPLETED_RECORDED' ? `declared completed ${h.declaredCompletedOn} — not validated` : (h.statusReason ?? '') }))),
        ...d.reportingReviews.map((v) => ({ record_type: 'REPORTING_REVIEW', record_id: v.reviewId, revision: v.requirementRevision, recorded_at: v.recordedAt, status: v.disposition, source_type: v.requirementId ? 'REGULATORY_REQUIREMENT' : '',
          source_id: v.requirementId, owner_or_actor: v.declaredReviewer, target_or_review_date: v.reviewDate, text: v.rationale ?? v.possibleRelevance ?? '', notes: `external notification ${v.externalNotificationStatus} (declared; nothing sent; no legal determination)` })),
        ...d.postIncidentReviews.map((p) => ({ record_type: 'POST_INCIDENT_REVIEW', record_id: i.incidentId, revision: p.revision, recorded_at: p.recordedAt, status: p.rootCauseState, owner_or_actor: p.declaredReviewOwner,
          text: p.summary, notes: p.remainingUncertainties ?? '' })),
        ...d.timeline.map((e) => ({ record_type: 'TIMELINE_EVENT', record_id: e.subjectId, revision: e.incidentRevision, recorded_at: e.recordedAt, status: e.statusAfter, category_or_type: e.eventType, owner_or_actor: e.declaredActor, text: e.summary })),
      ];
      return exported(incidentCsv({ incidentId: i.incidentId, systemId: i.primarySystemId, generatedAt, limitations: INC_LIMITATIONS }, rows), 'csv', `${base}.csv`);
    },

    // ---- writes ---------------------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    register(systemId, body) {
      const v = validateRegisterIncidentRequest(body, now()); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      if (v.value.affectedSystemIds.includes(t.id)) return { ok: no, error: E.AFFECTED_SYSTEM_INVALID, fieldErrors: { affectedSystemIds: 'Affected systems must not repeat the primary system.' } };
      const { definition, affectedSystemIds, submissionKey } = v.value;
      const r = guarded(() => store.incRegister({ systemId: t.id, definition, affectedSystemIds, submissionKey, fingerprint: fp({ definition, affectedSystemIds }), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, r.value.subjectId, true);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} body */
    triage(systemId, incidentId, body) {
      const v = validateTriageRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const x = v.value;
      const r = guarded(() => store.incTriage({ systemId: t.id, incidentId: t.incidentId, ...x, fingerprint: fp(strip(x)), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} body */
    transition(systemId, incidentId, body) {
      const v = validateTransitionRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const x = v.value;
      const r = guarded(() => store.incTransition({ systemId: t.id, incidentId: t.incidentId, ...x, fingerprint: fp(strip(x)), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} body */
    close(systemId, incidentId, body) {
      const v = validateClosureRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const x = v.value;
      const r = guarded(() => store.incClose({ systemId: t.id, incidentId: t.incidentId, ...x, fingerprint: fp(strip(x)), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} body */
    link(systemId, incidentId, body) {
      const v = validateLinkRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const { definition, submissionKey } = v.value;
      const r = guarded(() => store.incLink({ systemId: t.id, incidentId: t.incidentId, definition, submissionKey, fingerprint: fp(definition), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId, true);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} body */
    recordAction(systemId, incidentId, body) {
      const v = validateRecordActionRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const { definition, declaredActor, submissionKey } = v.value;
      const r = guarded(() => store.incRecordAction({ systemId: t.id, incidentId: t.incidentId, definition, declaredActor, submissionKey, fingerprint: fp({ definition, declaredActor }), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId, true);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} actionId @param {unknown} body */
    reviseAction(systemId, incidentId, actionId, body) {
      const v = validateReviseActionRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      if (!idOk('action', actionId)) return { ok: no, error: E.ACTION_NOT_FOUND };
      const x = v.value;
      const r = guarded(() => store.incReviseAction({ systemId: t.id, incidentId: t.incidentId, actionId, ...x, fingerprint: fp(strip(x)), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} body */
    reportingReview(systemId, incidentId, body) {
      const v = validateReportingReviewRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const { definition, submissionKey } = v.value;
      const r = guarded(() => store.incReportingReview({ systemId: t.id, incidentId: t.incidentId, definition, submissionKey, fingerprint: fp(definition), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId, true);
    },
    /** @param {unknown} systemId @param {unknown} incidentId @param {unknown} body */
    postReview(systemId, incidentId, body) {
      const v = validatePostReviewRequest(body); if (!v.ok) return v;
      const t = target(systemId, incidentId); if (!t.ok) return t;
      const { definition, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.incPostReview({ systemId: t.id, incidentId: t.incidentId, definition, expectedRevision, changeReason, submissionKey, fingerprint: fp({ definition, expectedRevision, changeReason }), at: at() }), E.WRITE_FAILED);
      if (!r.ok) return r;
      return saved(r.value, t.id, t.incidentId, true);
    },
  };
}
