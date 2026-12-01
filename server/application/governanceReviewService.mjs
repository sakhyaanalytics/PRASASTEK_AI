/**
 * QUICKWIN-15 — governance review workflow (application service).
 *
 * Orchestration only:
 *   1. the system id resolves through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (governanceReviewContract.mjs): no approval, actor or server-decided
 *      fields can be supplied;
 *   3. the latest stored risk assessment is read from the assessment-history database (it is never
 *      taken from the request) — immediately BEFORE the registry transaction (separate database file,
 *      so not one atomic snapshot; a newer assessment recorded in between is reported as a context
 *      change on the next read);
 *   4. inside the registry store's IMMEDIATE transaction the state machine decides against the STORED
 *      review, its findings, its current baseline and the registry context read in that transaction.
 * It never writes to the assessment history, control mappings, evidence, owner or lifecycle stage, and
 * never records an approval, an authorization or a reviewer identity.
 */
import {
  validateCreateReviewRequest, validateReviewActionRequest, validateCreateFindingRequest, validateUpdateFindingRequest, validateReviewHistoryQuery,
  generateReviewId, generateBaselineId, generateFindingId, generateReviewEventId, buildReviewContext, canonicalContext, compareReviewContexts, findingCounts,
  GOVERNANCE_REVIEW_ERROR_CATALOG, REVIEW_ID_PATTERN, FINDING_ID_PATTERN, REVIEW_TRANSITIONS, FINDING_TRANSITIONS, FINDING_RECORD_STATUSES, FINDING_UPDATE_STATUSES,
  ACTIVE_REVIEW_STATUSES, FINAL_REVIEW_STATUSES, REVIEWS_PER_SYSTEM_MAX, FINDINGS_PER_REVIEW_MAX, BASELINES_PER_REVIEW_MAX, REVIEW_EVENT_CAPACITY,
} from '../contracts/governanceReviewContract.mjs';

const E = GOVERNANCE_REVIEW_ERROR_CATALOG;

/**
 * @typedef {{ code: string, status: number, message: string }} ReviewError
 * @typedef {{ record: Record<string, any>, revision: number, mappings: any[], evidence: any[], integrity: Map<string, any>, unreadableRecords: number }} RegistryContext
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any>, revision: number } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   latestAssessment: (systemId: string) => ({ ok: true, record: Record<string, any> | null } | { ok: false }),
 *   latestAssessments: (max: number) => ({ ok: true, bySystem: Map<string, Record<string, any>> } | { ok: false }),
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 * }} deps
 */
export function createGovernanceReviewService({ resolveSystem, store, latestAssessment, latestAssessments, sha256Hex, generateUuid, now }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, record: Record<string, any> } | { ok: false, error: ReviewError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (r.ok) return r;
    const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
    return { ok: false, error: map[r.reason] ?? E.UNAVAILABLE };
  };
  /** @param {string} id @returns {{ ok: true, record: Record<string, any> | null } | { ok: false }} */
  const readAssessment = (id) => { try { const r = latestAssessment(id); return r.ok ? { ok: true, record: r.record } : { ok: false }; } catch { return { ok: false }; } };
  /**
   * Current comparable context, or null when any part could not be read completely.
   * @param {RegistryContext | null} registry @param {{ ok: boolean, record?: Record<string, any> | null }} assessment
   */
  const contextOf = (registry, assessment) => {
    if (!registry || registry.unreadableRecords > 0 || !assessment.ok) return null;
    const context = buildReviewContext(registry, assessment.record ?? null);
    return { context, fingerprint: sha256Hex(canonicalContext(context)) };
  };
  /**
   * Derived freshness of a review's governance context.
   * @param {Record<string, any>} review @param {Record<string, any> | null} baseline @param {{ context: any } | null} current
   */
  const freshness = (review, baseline, current) => {
    if (review.status === 'DRAFT' || !baseline) return { contextStatus: 'NOT_CAPTURED', changes: [] };
    if (!current) return { contextStatus: 'UNAVAILABLE', changes: [] };
    const changes = compareReviewContexts(baseline.context, current.context);
    return { contextStatus: changes.length ? 'CHANGED' : 'CURRENT', changes };
  };
  /** @param {{ outcome: string }} r */
  const failure = (r) => {
    /** @type {Record<string, ReviewError>} */
    const map = {
      'not-found': E.NOT_FOUND, 'review-not-found': E.REVIEW_NOT_FOUND, 'finding-not-found': E.FINDING_NOT_FOUND, retired: E.NOT_SUPPORTED, stale: E.STALE_REVISION,
      'submission-conflict': E.SUBMISSION_CONFLICT, 'invalid-transition': E.INVALID_TRANSITION, 'finding-not-allowed': E.FINDING_NOT_ALLOWED, 'invalid-finding-transition': E.INVALID_FINDING_TRANSITION,
      'context-changed': E.CONTEXT_CHANGED, 'refresh-required': E.CONTEXT_REFRESH_REQUIRED, 'no-change': E.NO_CONTEXT_CHANGE, 'context-unavailable': E.CONTEXT_UNAVAILABLE,
      'active-exists': E.ACTIVE_REVIEW_EXISTS, capacity: E.CAPACITY,
    };
    return map[r.outcome] ?? E.WRITE_FAILED;
  };
  /** @param {unknown} v */ const validReviewId = (v) => typeof v === 'string' && REVIEW_ID_PATTERN.test(v);
  /** Build a history event (actor fields are always null / unverified). @param {Record<string, any>} x */
  const event = (x) => ({
    eventId: generateReviewEventId(generateUuid), reviewId: x.reviewId, systemId: x.systemId, eventType: x.eventType, previousStatus: x.previousStatus ?? null, newStatus: x.newStatus ?? null,
    outcome: x.outcome ?? null, reason: x.reason ?? null, findingId: x.findingId ?? null, baselineId: x.baselineId ?? null, recordedAt: x.recordedAt, resultingRevision: x.resultingRevision,
    recordedBy: null, actorVerification: 'unverified',
  });
  /** The review with only its next status-related fields changed. @param {Record<string, any>} review @param {Record<string, any>} patch */
  const advance = (review, patch) => ({ ...review, ...patch, revision: review.revision + 1 });
  /**
   * Run one mutation through the store and shape the result.
   * @param {string} systemId @param {string} reviewId @param {{ expectedRevision: number, submissionKey: string }} v @param {string} fingerprint @param {string[]} eventTypes @param {(x: any) => any} decide
   */
  const mutate = (systemId, reviewId, v, fingerprint, eventTypes, decide) => {
    let r;
    try {
      r = store.mutateReview({ systemId, reviewId, expectedRevision: v.expectedRevision, submissionKey: v.submissionKey, fingerprint, eventTypes, historyCapacity: REVIEW_EVENT_CAPACITY, decide });
    } catch { return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED }; }
    if (r.outcome === 'applied' || r.outcome === 'replayed') {
      const replayed = r.outcome === 'replayed';
      return { ok: /** @type {const} */ (true), status: replayed ? 200 : 201, review: r.review, event: r.event, finding: r.finding ?? null, baseline: r.baseline ?? null, replayed };
    }
    return { ok: /** @type {const} */ (false), error: failure(r), ...(r.reviewId ? { reviewId: r.reviewId } : {}) };
  };

  return {
    /**
     * Reviews of one registered system, newest first, each with its derived context freshness, plus the
     * current governance context (and its fingerprint) a new submission would capture.
     * @param {unknown} systemId @param {URLSearchParams} params
     */
    list(systemId, params) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if ([...params.keys()].length) return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const assessment = readAssessment(id);
      let page;
      try { page = store.listReviews({ systemId: id, limit: REVIEWS_PER_SYSTEM_MAX }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      if (!page.found) return { ok: /** @type {const} */ (false), error: E.NOT_FOUND };
      const current = contextOf(page.registry, assessment);
      const records = page.reviews.map((/** @type {any} */ r) => {
        const baseline = page.baselines.get(r.reviewId) ?? null;
        const f = freshness(r, baseline, current);
        return { ...r, contextStatus: f.contextStatus, contextChangeCount: f.changes.length, baselineAssessment: baseline ? baseline.context.assessment : null, findingCounts: page.findingCounts.get(r.reviewId) ?? findingCounts([]) };
      });
      return {
        ok: /** @type {const} */ (true), systemId: id, system: page.registry.record, systemRevision: page.registry.revision,
        currentContext: current ? current.context : null, contextFingerprint: current ? current.fingerprint : null, contextAvailable: current !== null,
        records, total: page.total, activeReviewId: records.find((/** @type {any} */ r) => ACTIVE_REVIEW_STATUSES.includes(r.status))?.reviewId ?? null, unreadableRecords: page.unreadableRecords,
      };
    },

    /**
     * Create a Draft review. Assessment, control and evidence references are captured on submission,
     * from stored records only.
     * @param {unknown} systemId @param {unknown} body
     */
    create(systemId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      const v = validateCreateReviewRequest(body);
      if (!v.ok) return { ok: /** @type {const} */ (false), error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const { title, reviewType, purpose, justification, submissionKey } = v.value;
      const fingerprint = JSON.stringify([id, 'CREATE', title, reviewType, purpose, justification]);
      let r;
      try {
        r = store.createReview({
          systemId: id, submissionKey, fingerprint, perSystemMax: REVIEWS_PER_SYSTEM_MAX,
          build: () => {
            const at = now().toISOString();
            const reviewId = generateReviewId(generateUuid);
            return {
              review: { reviewId, systemId: id, title, reviewType, purpose, justification, status: 'DRAFT', outcome: null, outcomeRationale: null, requestedAt: at, submittedAt: null, completedAt: null,
                updatedAt: at, revision: 1, originalBaselineId: null, currentBaselineId: null, requestedBy: null, actorVerification: 'unverified' },
              event: event({ reviewId, systemId: id, eventType: 'CREATED', newStatus: 'DRAFT', recordedAt: at, resultingRevision: 1 }),
            };
          },
        });
      } catch { return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED }; }
      if (r.outcome === 'created' || r.outcome === 'replayed') {
        const replayed = r.outcome === 'replayed';
        return { ok: /** @type {const} */ (true), status: replayed ? 200 : 201, review: r.review, event: r.event, replayed };
      }
      return { ok: /** @type {const} */ (false), error: failure(r), ...(r.reviewId ? { reviewId: r.reviewId } : {}) };
    },

    /**
     * One review with its baselines, findings, bounded history and the current context comparison.
     * @param {unknown} systemId @param {unknown} reviewId @param {URLSearchParams} params
     */
    detail(systemId, reviewId, params) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validReviewId(reviewId)) return { ok: /** @type {const} */ (false), error: E.INVALID_REVIEW_ID };
      const q = validateReviewHistoryQuery(params);
      if (!q.ok) return q;
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const assessment = readAssessment(id);
      let d;
      try { d = store.reviewDetail({ systemId: id, reviewId: /** @type {string} */ (reviewId), eventLimit: q.limit }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      if (!d.found) return { ok: /** @type {const} */ (false), error: d.missing === 'system' ? E.NOT_FOUND : E.REVIEW_NOT_FOUND };
      const current = contextOf(d.registry, assessment);
      const f = freshness(d.review, d.currentBaseline, current);
      return {
        ok: /** @type {const} */ (true), systemId: id, system: d.registry.record, systemRevision: d.registry.revision, review: d.review,
        contextStatus: f.contextStatus, contextChanges: f.changes, currentContext: current ? current.context : null, contextFingerprint: current ? current.fingerprint : null,
        originalBaseline: d.originalBaseline, currentBaseline: d.currentBaseline, baselineCount: d.baselineCount,
        findings: d.findings, findingCounts: findingCounts(d.findings), events: d.events, totalEvents: d.totalEvents, limit: q.limit, unreadableRecords: d.unreadableRecords,
      };
    },

    /**
     * One workflow action (PATCH …/governance-reviews/{reviewId}).
     * @param {unknown} systemId @param {unknown} reviewId @param {unknown} body
     */
    act(systemId, reviewId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validReviewId(reviewId)) return { ok: /** @type {const} */ (false), error: E.INVALID_REVIEW_ID };
      const v = validateReviewActionRequest(body);
      if (!v.ok) return { ok: /** @type {const} */ (false), error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const rid = /** @type {string} */ (reviewId);
      const { action, reason, outcome, expectedContextFingerprint } = v.value;
      const t = REVIEW_TRANSITIONS[/** @type {keyof typeof REVIEW_TRANSITIONS} */ (action)];
      const needsContext = expectedContextFingerprint !== null;
      const assessment = needsContext ? readAssessment(id) : { ok: true, record: null };
      if (!assessment.ok) return { ok: /** @type {const} */ (false), error: E.CONTEXT_UNAVAILABLE };
      const fingerprint = JSON.stringify([id, rid, action, reason, outcome, v.value.expectedRevision, expectedContextFingerprint]);
      return mutate(id, rid, v.value, fingerprint, [t.event], (/** @type {any} */ x) => {
        const review = x.review;
        if (!t.from.includes(review.status)) return { outcome: 'invalid-transition' };
        const at = now().toISOString();
        const resultingRevision = review.revision + 1;
        const base = { reviewId: rid, systemId: id, eventType: t.event, previousStatus: review.status, newStatus: t.to ?? review.status, reason, recordedAt: at, resultingRevision };
        if (!needsContext) return { review: advance(review, { status: t.to, updatedAt: at }), event: event(base) };
        const current = contextOf(x.registry, assessment);
        if (!current) return { outcome: 'context-unavailable' };
        if (action === 'SUBMIT' || action === 'REFRESH_CONTEXT') {
          if (action === 'REFRESH_CONTEXT') {
            if (compareReviewContexts(x.baseline.context, current.context).length === 0) return { outcome: 'no-change' };
            if (x.baselineCount >= BASELINES_PER_REVIEW_MAX) return { outcome: 'capacity' };
          }
          if (expectedContextFingerprint !== current.fingerprint) return { outcome: 'context-changed' };
          const baseline = { baselineId: generateBaselineId(generateUuid), reviewId: rid, systemId: id, capturedAt: at, captureReason: action === 'SUBMIT' ? 'SUBMISSION' : 'REFRESH', context: current.context, contextFingerprint: current.fingerprint };
          const patch = action === 'SUBMIT'
            ? { status: 'SUBMITTED', submittedAt: at, updatedAt: at, originalBaselineId: baseline.baselineId, currentBaselineId: baseline.baselineId }
            : { updatedAt: at, currentBaselineId: baseline.baselineId };
          return { review: advance(review, patch), baseline, event: event({ ...base, baselineId: baseline.baselineId }) };
        }
        // COMPLETE_REVIEW / CLOSE_WITHOUT_ENDORSEMENT: the outcome is recorded against a CURRENT baseline only.
        if (compareReviewContexts(x.baseline.context, current.context).length > 0) return { outcome: 'refresh-required' };
        if (expectedContextFingerprint !== current.fingerprint) return { outcome: 'context-changed' };
        return {
          review: advance(review, { status: t.to, outcome, outcomeRationale: reason, completedAt: at, updatedAt: at }),
          event: event({ ...base, outcome, baselineId: review.currentBaselineId }),
        };
      });
    },

    /**
     * Record one finding (only while In Review).
     * @param {unknown} systemId @param {unknown} reviewId @param {unknown} body
     */
    addFinding(systemId, reviewId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validReviewId(reviewId)) return { ok: /** @type {const} */ (false), error: E.INVALID_REVIEW_ID };
      const v = validateCreateFindingRequest(body);
      if (!v.ok) return { ok: /** @type {const} */ (false), error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const rid = /** @type {string} */ (reviewId);
      const { category, priority, description, followUpAction, responsibleParty, expectedRevision } = v.value;
      const fingerprint = JSON.stringify([id, rid, 'FINDING', category, priority, description, followUpAction, responsibleParty, expectedRevision]);
      return mutate(id, rid, v.value, fingerprint, ['FINDING_RECORDED'], (/** @type {any} */ x) => {
        if (!FINDING_RECORD_STATUSES.includes(x.review.status)) return { outcome: 'finding-not-allowed' };
        if (x.findings.length >= FINDINGS_PER_REVIEW_MAX) return { outcome: 'capacity' };
        const at = now().toISOString();
        const finding = { findingId: generateFindingId(generateUuid), reviewId: rid, systemId: id, category, priority, description, followUpAction, responsibleParty, status: 'OPEN', statusReason: null,
          recordedAt: at, updatedAt: at, recordedBy: null, actorVerification: 'unverified' };
        return {
          review: advance(x.review, { updatedAt: at }), newFinding: finding,
          event: event({ reviewId: rid, systemId: id, eventType: 'FINDING_RECORDED', newStatus: 'OPEN', findingId: finding.findingId, recordedAt: at, resultingRevision: x.review.revision + 1 }),
        };
      });
    },

    /**
     * Change a finding's declared status (Open ↔ Remediation Declared, → Withdrawn) with a reason.
     * @param {unknown} systemId @param {unknown} reviewId @param {unknown} findingId @param {unknown} body
     */
    updateFinding(systemId, reviewId, findingId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validReviewId(reviewId)) return { ok: /** @type {const} */ (false), error: E.INVALID_REVIEW_ID };
      if (typeof findingId !== 'string' || !FINDING_ID_PATTERN.test(findingId)) return { ok: /** @type {const} */ (false), error: E.INVALID_FINDING_ID };
      const v = validateUpdateFindingRequest(body);
      if (!v.ok) return { ok: /** @type {const} */ (false), error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const rid = /** @type {string} */ (reviewId);
      const { status, reason, expectedRevision } = v.value;
      const fingerprint = JSON.stringify([id, rid, findingId, status, reason, expectedRevision]);
      return mutate(id, rid, v.value, fingerprint, ['FINDING_UPDATED'], (/** @type {any} */ x) => {
        const f = x.findings.find((/** @type {any} */ y) => y.findingId === findingId);
        if (!f) return { outcome: 'finding-not-found' };
        if (!FINDING_UPDATE_STATUSES.includes(x.review.status)) return { outcome: 'finding-not-allowed' };
        if (!FINDING_TRANSITIONS[/** @type {'OPEN'} */ (f.status)].includes(status)) return { outcome: 'invalid-finding-transition' };
        const at = now().toISOString();
        return {
          review: advance(x.review, { updatedAt: at }), findingUpdate: { findingId, from: f.status, to: status, reason, updatedAt: at },
          event: event({ reviewId: rid, systemId: id, eventType: 'FINDING_UPDATED', previousStatus: f.status, newStatus: status, reason, findingId, recordedAt: at, resultingRevision: x.review.revision + 1 }),
        };
      });
    },

    /**
     * Factual per-system review counts for Monitoring (never compliance or assurance KPIs).
     * @param {number} maxSystems
     */
    summary(maxSystems) {
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      let page;
      try { page = store.allReviews({ reviewLimit: maxSystems * REVIEWS_PER_SYSTEM_MAX, systemLimit: maxSystems }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      let latest;
      try { latest = latestAssessments(maxSystems); } catch { latest = { ok: false }; }
      /** @type {Map<string, any>} */
      const out = new Map();
      for (const r of page.reviews) {
        let s = out.get(r.systemId);
        if (!s) { s = { systemId: r.systemId, total: 0, draft: 0, submitted: 0, inReview: 0, changesRequested: 0, completed: 0, closedWithoutEndorsement: 0, contextChanged: 0, contextUnknown: 0, openFindings: 0, activeReviewId: null }; out.set(r.systemId, s); }
        s.total++;
        const key = { DRAFT: 'draft', SUBMITTED: 'submitted', IN_REVIEW: 'inReview', CHANGES_REQUESTED: 'changesRequested', REVIEW_COMPLETED: 'completed', CLOSED_WITHOUT_ENDORSEMENT: 'closedWithoutEndorsement' }[/** @type {'DRAFT'} */ (r.status)];
        s[key]++;
        if (FINAL_REVIEW_STATUSES.includes(r.status)) continue;
        s.activeReviewId = r.reviewId;
        s.openFindings += page.findingCounts.get(r.reviewId)?.open ?? 0;
        const baseline = page.baselines.get(r.reviewId);
        if (!baseline) continue;
        const assessment = latest.ok ? { ok: true, record: latest.bySystem.get(r.systemId) ?? null } : { ok: false };
        const f = freshness(r, baseline, contextOf(page.registries.get(r.systemId) ?? null, assessment));
        if (f.contextStatus === 'CHANGED') s.contextChanged++; else if (f.contextStatus === 'UNAVAILABLE') s.contextUnknown++;
      }
      const reviewed = new Set(out.keys());
      const withoutReviews = page.systems.filter((/** @type {any} */ x) => x.lifecycleStage !== 'RETIRED' && !reviewed.has(x.systemId)).length;
      return { ok: /** @type {const} */ (true), statuses: [...out.values()], systemsWithoutReviews: withoutReviews, registeredSystems: page.systems.length, contextAvailable: latest.ok, unreadableRecords: page.unreadableRecords };
    },
  };
}
