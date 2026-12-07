/**
 * QUICKWIN-25 — enterprise AI governance operating model (application service).
 *
 * Orchestration only:
 *   1. the request is validated (operatingModelContract.mjs); verified identities, verification states, approvals,
 *      permission grants, compliance / readiness / effectiveness determinations, source-record changes, notifications,
 *      calendar / background jobs, URL fetching and credential-shaped input are refused;
 *   2. a reused submission key is answered from the stored record (idempotent replay);
 *   3. the store re-checks scope, every referenced record, the expected revision and the transition rules inside one
 *      IMMEDIATE transaction;
 *   4. the pure domain derives the matrix, ownership comparison, due states, metrics, monitoring conditions and the CSV;
 *   5. after any fresh write, the existing QUICKWIN-16 monitoring evaluation runs once (GMR-OPS rules).
 * Nothing here grants a permission, authorizes a system, changes a QW11 owner, a QW12 risk decision, a QW15 review
 * outcome, a QW16 alert, a QW24 incident or corrective action, or notifies anyone.
 */
import {
  GOM_ERROR_CATALOG, GOM_BOUNDARY, GOM_PROVENANCE, GOM_LIMITATIONS, GOM_LIMITS, GOM_SETTINGS, METHODS, EXPORT_SCHEMA_VERSION, GOM_METHOD_VERSION, ID_PATTERNS,
  RECORD_STATUSES, ASSIGNMENT_STATUSES, SESSION_STATUSES, ESCALATION_STATUSES, ACTION_STATUSES,
  validateCreateRole, validateReviseRole, validateCreateAssignment, validateReviseAssignment, validateCreateForum, validateReviseForum, validateCreateSchedule, validateReviseSchedule,
  validateCreateSession, validateReviseSession, validateSessionReference, validateOutcome, validateCreateEscalation, validateReviseEscalation, validateCreateAction, validateReviseAction,
  validateAsOf, validatePage, validateExportQuery, validateCandidateQuery,
} from '../contracts/operatingModelContract.mjs';
import { OPERATING_MODEL_RULE_IDS } from '../contracts/governanceAlertContract.mjs';
import { canonicalJson } from '../domain/aiLineage.mjs';
import { operatingModelCsv } from '../domain/operatingModel.mjs';

const E = GOM_ERROR_CATALOG;
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);
/** Collection name (URL) → internal kind, id pattern and filterable statuses. */
export const COLLECTIONS = Object.freeze({
  roles: { kind: 'role', id: ID_PATTERNS.role, statuses: RECORD_STATUSES, create: validateCreateRole, revise: validateReviseRole, createOp: 'gomCreateRole', reviseOp: 'gomReviseRole' },
  assignments: { kind: 'assignment', id: ID_PATTERNS.assignment, statuses: ASSIGNMENT_STATUSES, create: validateCreateAssignment, revise: validateReviseAssignment, createOp: 'gomCreateAssignment', reviseOp: 'gomReviseAssignment' },
  forums: { kind: 'forum', id: ID_PATTERNS.forum, statuses: RECORD_STATUSES, create: validateCreateForum, revise: validateReviseForum, createOp: 'gomCreateForum', reviseOp: 'gomReviseForum' },
  schedules: { kind: 'schedule', id: ID_PATTERNS.schedule, statuses: RECORD_STATUSES, create: validateCreateSchedule, revise: validateReviseSchedule, createOp: 'gomCreateSchedule', reviseOp: 'gomReviseSchedule' },
  sessions: { kind: 'session', id: ID_PATTERNS.session, statuses: SESSION_STATUSES, create: validateCreateSession, revise: validateReviseSession, createOp: 'gomCreateSession', reviseOp: 'gomReviseSession' },
  escalations: { kind: 'escalation', id: ID_PATTERNS.escalation, statuses: ESCALATION_STATUSES, create: validateCreateEscalation, revise: validateReviseEscalation, createOp: 'gomCreateEscalation', reviseOp: 'gomReviseEscalation' },
  actions: { kind: 'action', id: ID_PATTERNS.action, statuses: ACTION_STATUSES, create: validateCreateAction, revise: validateReviseAction, createOp: 'gomCreateAction', reviseOp: 'gomReviseAction' },
});

/**
 * @typedef {{ code: string, status: number, message: string }} GomError
 * @param {{ store: any, sha256Hex: (text: string) => string, now: () => Date, onRecorded?: () => Record<string, any> }} deps
 */
export function createOperatingModelService({ store, sha256Hex, now, onRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @type {Record<string, GomError>} */
  const OUTCOME = {
    'not-found': E.NOT_FOUND, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY, 'no-change': E.NO_CHANGE, invalid: E.INVALID_INPUT,
    'system-not-found': E.SYSTEM_NOT_FOUND, 'system-retired': E.SYSTEM_RETIRED, 'duplicate-role': E.DUPLICATE_ROLE, 'role-not-active': E.ROLE_NOT_ACTIVE, 'role-scope-mismatch': E.ROLE_SCOPE_MISMATCH,
    'duplicate-assignment': E.DUPLICATE_ASSIGNMENT, 'assignment-withdrawn': E.ASSIGNMENT_WITHDRAWN, 'forum-not-active': E.FORUM_NOT_ACTIVE, 'schedule-not-active': E.SCHEDULE_NOT_ACTIVE,
    'invalid-transition': E.INVALID_TRANSITION, 'transition-prerequisite': E.TRANSITION_PREREQUISITE, 'record-terminal': E.RECORD_TERMINAL, 'session-not-open': E.SESSION_NOT_OPEN,
    'source-not-found': E.SOURCE_NOT_FOUND, 'source-out-of-scope': E.SOURCE_OUT_OF_SCOPE, 'duplicate-reference': E.DUPLICATE_REFERENCE, 'outcome-not-found': E.OUTCOME_NOT_FOUND,
    'subject-not-found': E.SUBJECT_NOT_FOUND, 'action-source-not-found': E.ACTION_SOURCE_NOT_FOUND,
  };
  /** Refusal details that help the user act (never server internals). @param {Record<string, any>} r */
  const failure = (r) => ({ ok: no, error: r.error ?? OUTCOME[r.outcome] ?? E.WRITE_FAILED, ...(r.fieldErrors ? { fieldErrors: r.fieldErrors } : {}),
    ...(r.currentRevision !== undefined ? { currentRevision: r.currentRevision } : {}), ...(r.unmet ? { unmet: r.unmet } : {}), ...(r.allowed ? { allowedTransitions: r.allowed } : {}),
    ...(r.existingId ? { existingId: r.existingId } : {}) });
  /** @template T @param {() => T} fn @param {GomError} onError */
  const guarded = (fn, onError) => { if (!usable()) return { ok: no, error: E.UNAVAILABLE }; try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  const at = () => now().toISOString();
  const today = () => now().toISOString().slice(0, 10);
  const fp = (/** @type {unknown} */ v) => sha256Hex(canonicalJson(v));
  const monitor = () => { if (!onRecorded) return { triggered: false, reason: 'Monitoring is not attached.' }; try { return onRecorded(); } catch { return { triggered: false, reason: 'Monitoring evaluation could not run.' }; } };
  const common = { boundary: GOM_BOUNDARY, provenance: GOM_PROVENANCE };
  /** @param {URLSearchParams} params */
  const noQuery = (params) => { for (const k of params.keys()) return { ok: no, error: E.INVALID_INPUT, fieldErrors: { query: `Unsupported query parameter: ${k}.` } }; return null; };
  /** Answer a write with the stored detail of the record after the write (or its replay). @param {Record<string, any>} r @param {string} kind @param {string | null} id @param {boolean} created */
  const saved = (r, kind, id, created) => {
    if (r.outcome !== 'recorded' && r.outcome !== 'replayed') return failure(r);
    const fresh = r.outcome === 'recorded';
    const monitoring = fresh ? monitor() : { triggered: false, reason: 'Replayed submission: nothing new was recorded.' };
    const recordId = id ?? r.subjectId;
    const d = guarded(() => store.gomDetail({ kind, id: recordId, asOf: today() }), E.UNAVAILABLE);
    return { ok, status: fresh && created ? 201 : 200, replayed: !fresh, subjectId: r.subjectId, recordId, detail: d.ok ? d.value : null, monitoring, ...common };
  };
  /** @param {string} body @param {'json' | 'csv'} format @param {string} fileName */
  const exported = (body, format, fileName) => {
    if (Buffer.byteLength(body, 'utf8') > GOM_LIMITS.exportMaxBytes) return { ok: no, error: E.EXPORT_TOO_LARGE };
    return { ok, format, fileName, contentType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8', body, contentSha256: sha256Hex(body) };
  };
  /** @param {string} collection */
  const col = (collection) => /** @type {(typeof COLLECTIONS)[keyof typeof COLLECTIONS] | undefined} */ (/** @type {any} */ (COLLECTIONS)[collection]);

  return {
    boundary: GOM_BOUNDARY, ruleIds: OPERATING_MODEL_RULE_IDS,

    // ---- reads ----------------------------------------------------------------------------------------------------
    /** @param {URLSearchParams} params */
    overview(params) {
      const q = validateAsOf(params, today()); if (!q.ok) return q;
      const r = guarded(() => store.gomOverview({ asOf: q.value.asOf }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, ...r.value, asOfSource: q.value.asOfSource, settings: GOM_SETTINGS, methods: METHODS, limitations: GOM_LIMITATIONS, ruleIds: OPERATING_MODEL_RULE_IDS, ...common };
    },
    /** @param {string} collection @param {URLSearchParams} params */
    list(collection, params) {
      const c = col(collection); if (!c) return { ok: no, error: E.NOT_FOUND };
      const q = validatePage(params, c.statuses); if (!q.ok) return q;
      const r = guarded(() => store.gomList({ kind: c.kind, ...q.value, asOf: today() }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, collection, ...r.value, ...common };
    },
    /** @param {string} collection @param {unknown} id @param {URLSearchParams} params */
    detail(collection, id, params) {
      const c = col(collection); if (!c) return { ok: no, error: E.NOT_FOUND };
      const q = validateAsOf(params, today()); if (!q.ok) return q;
      if (typeof id !== 'string' || !c.id.test(id)) return { ok: no, error: E.NOT_FOUND };
      const r = guarded(() => store.gomDetail({ kind: c.kind, id, asOf: q.value.asOf }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      return { ok, collection, ...r.value, settings: GOM_SETTINGS, limitations: GOM_LIMITATIONS, ...common };
    },
    /** @param {URLSearchParams} params */
    candidates(params) {
      const q = validateCandidateQuery(params); if (!q.ok) return q;
      const r = guarded(() => store.gomCandidates(q.value), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, scopeSystemId: q.value.scopeSystemId, candidates: r.value, referenceTypes: GOM_SETTINGS.referenceTypes,
        note: 'Candidates are existing records, most recent first (at most 50 per type). Referencing a record never changes it.', ...common };
    },
    /** @param {URLSearchParams} params */
    history(params) {
      const q = validatePage(params, []); if (!q.ok) return q;
      if (q.value.status || q.value.scope) return { ok: no, error: E.INVALID_INPUT, fieldErrors: { query: 'History supports limit and offset only.' } };
      const r = guarded(() => store.gomEvents({ limit: q.value.limit, offset: q.value.offset }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, ...r.value, ordering: 'Newest first by local sequence. Every write appends one or more events; events are never updated or deleted.', ...common };
    },
    /** @param {URLSearchParams} params */
    exportModel(params) {
      const q = validateExportQuery(params); if (!q.ok) return q;
      const asOf = q.value.asOf ?? today();
      const r = guarded(() => store.gomExportData({ asOf }), E.UNAVAILABLE); if (!r.ok) return r;
      const d = r.value;
      const generatedAt = at();
      const base = `prasastek-governance-operating-model-${asOf}`;
      if (q.value.format === 'json') {
        const doc = { schemaVersion: EXPORT_SCHEMA_VERSION, methodVersion: GOM_METHOD_VERSION, generatedAt, asOf, metrics: d.metrics, matrix: d.matrix, ownershipComparison: d.ownership,
          roles: d.roles, assignments: d.assignments, forums: d.forums, schedules: d.schedules, sessions: d.sessions, outcomes: d.outcomes, escalations: d.escalations, actions: d.actions,
          references: d.references, events: d.events, boundary: GOM_BOUNDARY, provenance: GOM_PROVENANCE, limitations: GOM_LIMITATIONS, methods: METHODS };
        return exported(JSON.stringify(doc, null, 2) + '\n', 'json', `${base}.json`);
      }
      const id = 'DECLARED_IDENTITY_UNVERIFIED';
      /** @type {Array<Record<string, unknown>>} */
      const rows = [
        ...d.roles.flatMap((/** @type {any} */ r) => r.history.map((/** @type {any} */ h) => ({ record_type: 'ROLE_REVISION', record_id: r.roleId, revision: h.revision, recorded_at: h.recordedAt, scope: r.scopeKey,
          status: h.status, category_or_type: h.category === 'CUSTOM' ? `CUSTOM: ${h.customCategoryLabel}` : h.category, owner_or_assignee: h.declaredAssignee ?? '', identity: id, date: h.effectiveDate,
          text: h.title, notes: `${h.eventType}${h.changeReason ? `: ${h.changeReason}` : ''}` }))),
        ...d.assignments.flatMap((/** @type {any} */ a) => a.history.map((/** @type {any} */ h) => ({ record_type: 'ASSIGNMENT_REVISION', record_id: a.assignmentId, revision: h.revision, recorded_at: h.recordedAt,
          scope: a.scopeKey, status: h.status, activity: a.activity, raci: h.raci, role_id: a.roleId, identity: id, text: h.rationale, notes: 'Accountability record; grants no permission.' }))),
        ...d.matrix.map((/** @type {any} */ c) => ({ record_type: 'MATRIX_CELL', record_id: `${c.scopeKey}:${c.activity}`, scope: c.scopeKey, status: c.state, activity: c.activity,
          role_id: c.accountable.map((/** @type {any} */ x) => x.roleId).join(' '), owner_or_assignee: c.accountable.map((/** @type {any} */ x) => x.declaredAssignee ?? '').join('; '), identity: id,
          notes: `R ${c.responsible.length} · C ${c.consulted.length} · I ${c.informed.length}${c.inactiveRoleAssignments.length ? ` · ${c.inactiveRoleAssignments.length} to inactive roles (not counted)` : ''}` })),
        ...d.ownership.map((/** @type {any} */ o) => ({ record_type: 'OWNERSHIP_COMPARISON', record_id: o.systemId, scope: o.systemId, status: o.state, owner_or_assignee: `QW11: ${o.qw11Owner} | declared accountable: ${o.accountableAssignee ?? '—'}`,
          identity: id, notes: 'Informational; the QW11 owner is not changed.' })),
        ...d.forums.flatMap((/** @type {any} */ f) => f.history.map((/** @type {any} */ h) => ({ record_type: 'FORUM_REVISION', record_id: f.forumId, revision: h.revision, recorded_at: h.recordedAt, scope: f.scopeKey,
          status: h.status, category_or_type: h.cadence, role_id: h.chairRoleId, text: h.name, notes: 'A recorded forum is not proof of a constituted committee.' }))),
        ...d.schedules.flatMap((/** @type {any} */ s) => s.history.map((/** @type {any} */ h) => ({ record_type: 'SCHEDULE_REVISION', record_id: s.scheduleId, revision: h.revision, recorded_at: h.recordedAt, scope: s.scopeKey,
          status: h.status, category_or_type: h.cadence, owner_or_assignee: h.declaredCoordinator, identity: id, date: h.nextReviewDate ?? 'NOT_SCHEDULED', text: h.topic,
          notes: h.revision === s.currentRevision ? `due state as of ${asOf}: ${s.dueState}` : '' }))),
        ...d.sessions.flatMap((/** @type {any} */ s) => s.history.map((/** @type {any} */ h) => ({ record_type: 'SESSION_REVISION', record_id: s.sessionId, revision: h.revision, recorded_at: h.recordedAt, scope: s.scopeKey,
          status: h.status, owner_or_assignee: h.declaredChair, identity: id, date: h.actualDate ?? h.scheduledDate, text: h.title, notes: h.discussionSummary ?? h.cancellationReason ?? '' }))),
        ...d.outcomes.map((/** @type {any} */ o) => ({ record_type: 'OUTCOME', record_id: o.outcomeId, recorded_at: o.recordedAt, status: o.superseded ? `SUPERSEDED_BY ${o.supersededBy}` : 'CURRENT',
          category_or_type: o.outcomeType, owner_or_assignee: o.declaredDecisionOwner, identity: id, source_id: o.sessionId, text: o.rationale, notes: 'A recommendation — not an approval or authorization.' })),
        ...d.escalations.flatMap((/** @type {any} */ e) => e.history.map((/** @type {any} */ h) => ({ record_type: 'ESCALATION_REVISION', record_id: e.escalationId, revision: h.revision, recorded_at: h.recordedAt, scope: e.scopeKey,
          status: h.status, category_or_type: `${e.concernType} / ${h.priority}`, activity: e.activity ?? '', owner_or_assignee: h.declaredOwner, identity: id, date: h.targetReviewDate ?? 'NOT_SCHEDULED',
          text: h.concern, notes: h.dispositionRationale ?? h.response ?? h.changeReason ?? '' }))),
        ...d.actions.flatMap((/** @type {any} */ a) => a.history.map((/** @type {any} */ h) => ({ record_type: 'ACTION_REVISION', record_id: a.actionId, revision: h.revision, recorded_at: h.recordedAt, scope: a.scopeKey,
          status: h.status, category_or_type: a.sourceKind, owner_or_assignee: h.declaredOwner, identity: id, date: h.dueDate ?? 'NOT_SCHEDULED', source_id: a.sourceId, text: h.description,
          notes: h.status === 'COMPLETED_RECORDED' ? `declared completed — not validated: ${h.completionRationale}` : (h.statusReason ?? '') }))),
        ...d.references.map((/** @type {any} */ r) => ({ record_type: 'REFERENCE', record_id: r.referenceId, recorded_at: r.recordedAt, source_type: r.sourceType, source_id: r.sourceId,
          source_revision_at_link: r.sourceRevisionAtLink, live_state: r.liveState, text: r.reason, notes: `${r.ownerKind} ${r.ownerId}: ${r.sourceLabelAtLink}` })),
      ];
      return exported(operatingModelCsv({ generatedAt, asOf, limitations: GOM_LIMITATIONS }, rows), 'csv', `${base}.csv`);
    },

    // ---- writes ---------------------------------------------------------------------------------------------------
    /** @param {string} collection @param {unknown} body */
    create(collection, body) {
      const c = col(collection); if (!c) return { ok: no, error: E.NOT_FOUND };
      const v = /** @type {any} */ (c.create(body)); if (!v.ok) return v;
      const { definition, declaredActor, submissionKey } = v.value;
      const r = guarded(() => store[c.createOp]({ definition, declaredActor, submissionKey, fingerprint: fp({ collection, definition, declaredActor }), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, c.kind, null, true);
    },
    /** @param {string} collection @param {unknown} id @param {unknown} body */
    revise(collection, id, body) {
      const c = col(collection); if (!c) return { ok: no, error: E.NOT_FOUND };
      const v = /** @type {any} */ (c.revise(body)); if (!v.ok) return v;
      if (typeof id !== 'string' || !c.id.test(id)) return { ok: no, error: E.NOT_FOUND };
      const { changes, expectedRevision, changeReason, declaredActor, submissionKey } = v.value;
      const r = guarded(() => store[c.reviseOp]({ id, changes, expectedRevision, changeReason, declaredActor, submissionKey, fingerprint: fp({ collection, id, changes, expectedRevision, changeReason, declaredActor }), at: at() }), E.WRITE_FAILED);
      if (!r.ok) return r;
      return saved(r.value, c.kind, id, false);
    },
    /** @param {unknown} sessionId @param {unknown} body */
    addSessionReference(sessionId, body) {
      const v = validateSessionReference(body); if (!v.ok) return v;
      if (typeof sessionId !== 'string' || !ID_PATTERNS.session.test(sessionId)) return { ok: no, error: E.NOT_FOUND };
      const { definition, declaredActor, submissionKey } = v.value;
      const r = guarded(() => store.gomAddSessionReference({ sessionId, definition, declaredActor, submissionKey, fingerprint: fp({ sessionId, definition, declaredActor }), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, 'session', sessionId, true);
    },
    /** @param {unknown} sessionId @param {unknown} body */
    recordOutcome(sessionId, body) {
      const v = validateOutcome(body); if (!v.ok) return v;
      if (typeof sessionId !== 'string' || !ID_PATTERNS.session.test(sessionId)) return { ok: no, error: E.NOT_FOUND };
      const { definition, declaredActor, submissionKey } = v.value;
      const r = guarded(() => store.gomRecordOutcome({ sessionId, definition, declaredActor, submissionKey, fingerprint: fp({ sessionId, definition, declaredActor }), at: at() }), E.WRITE_FAILED); if (!r.ok) return r;
      return saved(r.value, 'session', sessionId, true);
    },
    /** For tests / introspection. */
    noQuery,
  };
}
