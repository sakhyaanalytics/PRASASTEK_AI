/**
 * QUICKWIN-15 — governance review persistence inside the AI system REGISTRY SQLite database.
 *
 * Reviews, their context baselines, findings and history events live in the same database file as the
 * registered systems, control mappings and evidence, so every review row has real foreign keys and the
 * registry part of a review baseline (system revision, mappings, evidence, integrity results) is read in
 * the SAME IMMEDIATE transaction that writes the review change. The latest risk assessment lives in the
 * separate assessment-history database and is supplied by the caller (read just before the
 * transaction); that boundary is documented, not hidden.
 *
 * Guarantees:
 *   - every mutation (review row + event, plus a baseline or finding when applicable) is one IMMEDIATE
 *     transaction with read-back validation; any failure rolls everything back;
 *   - optimistic concurrency on the review revision; submission keys are UNIQUE (idempotent replay);
 *   - triggers refuse UPDATE of a final (completed/closed) review row and any UPDATE/DELETE of
 *     baselines and history events, and DELETE of reviews/findings (defence in depth for application
 *     bugs — not tamper-proofing: anyone with file access can alter the database).
 */
import {
  REVIEW_TYPES, REVIEW_STATUSES, REVIEW_OUTCOMES, COMPLETION_OUTCOMES, REVIEW_EVENT_TYPES, BASELINE_REASONS, FINDING_CATEGORIES, FINDING_PRIORITIES, FINDING_STATUSES,
  ACTIVE_REVIEW_STATUSES, FINAL_REVIEW_STATUSES, isReviewRecord, isBaselineRecord, isFindingRecord, isReviewEventRecord, findingCounts, FINDINGS_PER_REVIEW_MAX, BASELINES_PER_REVIEW_MAX,
} from '../contracts/governanceReviewContract.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');

export const GOVERNANCE_REVIEW_SCHEMA = `
CREATE TABLE IF NOT EXISTS governance_reviews (
  seq                   INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id             TEXT    NOT NULL UNIQUE,
  system_id             TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  title                 TEXT    NOT NULL,
  review_type           TEXT    NOT NULL CHECK (review_type IN (${list(REVIEW_TYPES)})),
  purpose               TEXT    NOT NULL,
  justification         TEXT    NOT NULL,
  status                TEXT    NOT NULL CHECK (status IN (${list(REVIEW_STATUSES)})),
  outcome               TEXT    CHECK (outcome IS NULL OR outcome IN (${list(REVIEW_OUTCOMES)})),
  outcome_rationale     TEXT,
  requested_at          TEXT    NOT NULL,
  submitted_at          TEXT,
  completed_at          TEXT,
  updated_at            TEXT    NOT NULL,
  revision              INTEGER NOT NULL CHECK (revision >= 1),
  original_baseline_id  TEXT    REFERENCES governance_review_baselines(baseline_id),
  current_baseline_id   TEXT    REFERENCES governance_review_baselines(baseline_id),
  requested_by          TEXT    CHECK (requested_by IS NULL),
  actor_verification    TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  CHECK ((status IN (${list(FINAL_REVIEW_STATUSES)})) = (outcome IS NOT NULL)),
  CHECK ((outcome IS NULL) = (outcome_rationale IS NULL) AND (outcome IS NULL) = (completed_at IS NULL)),
  CHECK (status <> 'CLOSED_WITHOUT_ENDORSEMENT' OR outcome = 'NOT_ENDORSED'),
  CHECK (status <> 'REVIEW_COMPLETED' OR outcome IN (${list(COMPLETION_OUTCOMES)})),
  CHECK ((status = 'DRAFT') = (submitted_at IS NULL)),
  CHECK ((status = 'DRAFT') = (current_baseline_id IS NULL) AND (original_baseline_id IS NULL) = (current_baseline_id IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS governance_reviews_by_system ON governance_reviews (system_id, seq);
CREATE TABLE IF NOT EXISTS governance_review_baselines (
  seq                   INTEGER PRIMARY KEY AUTOINCREMENT,
  baseline_id           TEXT    NOT NULL UNIQUE,
  review_id             TEXT    NOT NULL REFERENCES governance_reviews(review_id),
  system_id             TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  captured_at           TEXT    NOT NULL,
  capture_reason        TEXT    NOT NULL CHECK (capture_reason IN (${list(BASELINE_REASONS)})),
  context               TEXT    NOT NULL,
  context_fingerprint   TEXT    NOT NULL CHECK (length(context_fingerprint) = 64)
) STRICT;
CREATE INDEX IF NOT EXISTS governance_review_baselines_by_review ON governance_review_baselines (review_id, seq);
CREATE TABLE IF NOT EXISTS governance_review_findings (
  seq                   INTEGER PRIMARY KEY AUTOINCREMENT,
  finding_id            TEXT    NOT NULL UNIQUE,
  review_id             TEXT    NOT NULL REFERENCES governance_reviews(review_id),
  system_id             TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  category              TEXT    NOT NULL CHECK (category IN (${list(FINDING_CATEGORIES)})),
  priority              TEXT    NOT NULL CHECK (priority IN (${list(FINDING_PRIORITIES)})),
  description           TEXT    NOT NULL,
  follow_up_action      TEXT    NOT NULL,
  responsible_party     TEXT,
  status                TEXT    NOT NULL CHECK (status IN (${list(FINDING_STATUSES)})),
  status_reason         TEXT,
  recorded_at           TEXT    NOT NULL,
  updated_at            TEXT    NOT NULL,
  recorded_by           TEXT    CHECK (recorded_by IS NULL),
  actor_verification    TEXT    NOT NULL CHECK (actor_verification = 'unverified')
) STRICT;
CREATE INDEX IF NOT EXISTS governance_review_findings_by_review ON governance_review_findings (review_id, seq);
CREATE TABLE IF NOT EXISTS governance_review_events (
  seq                   INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id              TEXT    NOT NULL UNIQUE,
  review_id             TEXT    NOT NULL REFERENCES governance_reviews(review_id),
  system_id             TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  event_type            TEXT    NOT NULL CHECK (event_type IN (${list(REVIEW_EVENT_TYPES)})),
  previous_status       TEXT,
  new_status            TEXT,
  outcome               TEXT    CHECK (outcome IS NULL OR outcome IN (${list(REVIEW_OUTCOMES)})),
  reason                TEXT,
  finding_id            TEXT    REFERENCES governance_review_findings(finding_id),
  baseline_id           TEXT    REFERENCES governance_review_baselines(baseline_id),
  recorded_at           TEXT    NOT NULL,
  resulting_revision    INTEGER NOT NULL CHECK (resulting_revision >= 1),
  recorded_by           TEXT    CHECK (recorded_by IS NULL),
  actor_verification    TEXT    NOT NULL CHECK (actor_verification = 'unverified'),
  submission_key        TEXT    NOT NULL UNIQUE,
  submission_fingerprint TEXT   NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS governance_review_events_by_review ON governance_review_events (review_id, seq);
CREATE TRIGGER IF NOT EXISTS governance_reviews_final_no_update BEFORE UPDATE ON governance_reviews
  WHEN OLD.status IN (${list(FINAL_REVIEW_STATUSES)}) BEGIN SELECT RAISE(ABORT, 'governance review outcome is final'); END;
CREATE TRIGGER IF NOT EXISTS governance_reviews_no_delete BEFORE DELETE ON governance_reviews BEGIN SELECT RAISE(ABORT, 'governance reviews are retained'); END;
CREATE TRIGGER IF NOT EXISTS governance_review_baselines_no_update BEFORE UPDATE ON governance_review_baselines BEGIN SELECT RAISE(ABORT, 'review baselines are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS governance_review_baselines_no_delete BEFORE DELETE ON governance_review_baselines BEGIN SELECT RAISE(ABORT, 'review baselines are retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS governance_review_events_no_update BEFORE UPDATE ON governance_review_events BEGIN SELECT RAISE(ABORT, 'review history is retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS governance_review_events_no_delete BEFORE DELETE ON governance_review_events BEGIN SELECT RAISE(ABORT, 'review history is retained unchanged'); END;
CREATE TRIGGER IF NOT EXISTS governance_review_findings_no_delete BEFORE DELETE ON governance_review_findings BEGIN SELECT RAISE(ABORT, 'review findings are retained'); END;
`;

const REVIEW_COLUMNS = 'review_id, system_id, title, review_type, purpose, justification, status, outcome, outcome_rationale, requested_at, submitted_at, completed_at, updated_at, revision, original_baseline_id, current_baseline_id, requested_by, actor_verification';
const BASELINE_COLUMNS = 'baseline_id, review_id, system_id, captured_at, capture_reason, context, context_fingerprint';
const FINDING_COLUMNS = 'finding_id, review_id, system_id, category, priority, description, follow_up_action, responsible_party, status, status_reason, recorded_at, updated_at, recorded_by, actor_verification';
const EVENT_COLUMNS = 'event_id, review_id, system_id, event_type, previous_status, new_status, outcome, reason, finding_id, baseline_id, recorded_at, resulting_revision, recorded_by, actor_verification, submission_fingerprint';

/** @param {Record<string, unknown>} r */
const toReview = (r) => ({
  reviewId: r.review_id, systemId: r.system_id, title: r.title, reviewType: r.review_type, purpose: r.purpose, justification: r.justification, status: r.status,
  outcome: r.outcome, outcomeRationale: r.outcome_rationale, requestedAt: r.requested_at, submittedAt: r.submitted_at, completedAt: r.completed_at, updatedAt: r.updated_at,
  revision: r.revision, originalBaselineId: r.original_baseline_id, currentBaselineId: r.current_baseline_id, requestedBy: r.requested_by, actorVerification: r.actor_verification,
});
/** @param {Record<string, unknown>} r */
const toBaseline = (r) => {
  let context;
  try { context = JSON.parse(String(r.context)); } catch { context = null; }
  return { baselineId: r.baseline_id, reviewId: r.review_id, systemId: r.system_id, capturedAt: r.captured_at, captureReason: r.capture_reason, context, contextFingerprint: r.context_fingerprint };
};
/** @param {Record<string, unknown>} r */
const toFinding = (r) => ({
  findingId: r.finding_id, reviewId: r.review_id, systemId: r.system_id, category: r.category, priority: r.priority, description: r.description, followUpAction: r.follow_up_action,
  responsibleParty: r.responsible_party, status: r.status, statusReason: r.status_reason, recordedAt: r.recorded_at, updatedAt: r.updated_at, recordedBy: r.recorded_by, actorVerification: r.actor_verification,
});
/** @param {Record<string, unknown>} r */
const toEvent = (r) => ({
  eventId: r.event_id, reviewId: r.review_id, systemId: r.system_id, eventType: r.event_type, previousStatus: r.previous_status, newStatus: r.new_status, outcome: r.outcome, reason: r.reason,
  findingId: r.finding_id, baselineId: r.baseline_id, recordedAt: r.recorded_at, resultingRevision: r.resulting_revision, recordedBy: r.recorded_by, actorVerification: r.actor_verification,
});

/**
 * @typedef {{ record: Record<string, any>, revision: number, mappings: Array<Record<string, any>>, evidence: Array<Record<string, any>>,
 *   integrity: Map<string, { eventId: string, result: string, checkedAt: string }>, unreadableRecords: number }} RegistryContext
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   readRegistryContext: (systemId: string) => RegistryContext | null,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 *   maxIdAttempts: number,
 * }} deps
 */
export function createGovernanceReviewOps({ getDb, isAvailable, rollback, readRegistryContext, StoreError, maxIdAttempts }) {
  /** @type {Record<string, import('node:sqlite').StatementSync>} */
  let s = {};
  /** Statements are prepared lazily, once the schema exists. */
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (!s.reviewById) {
      s = {
        reviewById: db.prepare(`SELECT ${REVIEW_COLUMNS} FROM governance_reviews WHERE review_id = ?`),
        reviewsFor: db.prepare(`SELECT ${REVIEW_COLUMNS} FROM governance_reviews WHERE system_id = ? ORDER BY seq DESC LIMIT ?`),
        reviewsAll: db.prepare(`SELECT ${REVIEW_COLUMNS} FROM governance_reviews ORDER BY seq ASC LIMIT ?`),
        reviewCountFor: db.prepare('SELECT COUNT(*) AS n FROM governance_reviews WHERE system_id = ?'),
        activeFor: db.prepare(`SELECT review_id FROM governance_reviews WHERE system_id = ? AND status IN (${list(ACTIVE_REVIEW_STATUSES)}) ORDER BY seq DESC LIMIT 1`),
        reviewInsert: db.prepare(`INSERT INTO governance_reviews (${REVIEW_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', NULL, NULL, ?, NULL, NULL, ?, 1, NULL, NULL, NULL, 'unverified')`),
        reviewUpdate: db.prepare(`UPDATE governance_reviews SET status = ?, outcome = ?, outcome_rationale = ?, submitted_at = ?, completed_at = ?, updated_at = ?, revision = revision + 1,
          original_baseline_id = ?, current_baseline_id = ? WHERE review_id = ? AND system_id = ? AND revision = ?`),
        baselineById: db.prepare(`SELECT ${BASELINE_COLUMNS} FROM governance_review_baselines WHERE baseline_id = ?`),
        baselineCount: db.prepare('SELECT COUNT(*) AS n FROM governance_review_baselines WHERE review_id = ?'),
        baselineInsert: db.prepare(`INSERT INTO governance_review_baselines (${BASELINE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`),
        findingById: db.prepare(`SELECT ${FINDING_COLUMNS} FROM governance_review_findings WHERE finding_id = ?`),
        findingsFor: db.prepare(`SELECT ${FINDING_COLUMNS} FROM governance_review_findings WHERE review_id = ? ORDER BY seq ASC LIMIT ?`),
        findingStatusCounts: db.prepare('SELECT review_id, status, COUNT(*) AS n FROM governance_review_findings WHERE system_id = ? GROUP BY review_id, status'),
        findingStatusCountsAll: db.prepare('SELECT review_id, status, COUNT(*) AS n FROM governance_review_findings GROUP BY review_id, status'),
        findingInsert: db.prepare(`INSERT INTO governance_review_findings (${FINDING_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', NULL, ?, ?, NULL, 'unverified')`),
        findingUpdate: db.prepare('UPDATE governance_review_findings SET status = ?, status_reason = ?, updated_at = ? WHERE finding_id = ? AND review_id = ? AND status = ?'),
        eventById: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_review_events WHERE event_id = ?`),
        eventBySubmission: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_review_events WHERE submission_key = ?`),
        eventsFor: db.prepare(`SELECT ${EVENT_COLUMNS} FROM governance_review_events WHERE review_id = ? ORDER BY seq DESC LIMIT ?`),
        eventCount: db.prepare('SELECT COUNT(*) AS n FROM governance_review_events WHERE review_id = ?'),
        eventInsert: db.prepare(`INSERT INTO governance_review_events (event_id, review_id, system_id, event_type, previous_status, new_status, outcome, reason, finding_id, baseline_id, recorded_at, resulting_revision, recorded_by, actor_verification, submission_key, submission_fingerprint)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified', ?, ?)`),
        systemRow: db.prepare('SELECT system_id, lifecycle_stage FROM registered_ai_systems WHERE system_id = ?'),
        systemsAll: db.prepare('SELECT system_id, lifecycle_stage FROM registered_ai_systems ORDER BY seq ASC LIMIT ?'),
      };
    }
    return s;
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);

  /** @param {string} id */
  const readReview = (id) => { const r = /** @type {Record<string, unknown> | undefined} */ (st().reviewById.get(id)); if (!r) return null; const v = toReview(r); if (!isReviewRecord(v)) throw new StoreError('WRITE_FAILED'); return /** @type {Record<string, any>} */ (v); };
  /** @param {string | null} id */
  const readBaseline = (id) => { if (id === null) return null; const r = /** @type {Record<string, unknown> | undefined} */ (st().baselineById.get(id)); const v = r ? toBaseline(r) : null; if (!isBaselineRecord(v)) throw new StoreError('WRITE_FAILED'); return /** @type {Record<string, any>} */ (v); };
  /** @param {string} id */
  const readEvent = (id) => { const r = /** @type {Record<string, unknown> | undefined} */ (st().eventById.get(id)); const v = r ? toEvent(r) : null; if (!isReviewEventRecord(v)) throw new StoreError('WRITE_FAILED'); return /** @type {Record<string, any>} */ (v); };
  /** @param {string} id */
  const readFinding = (id) => { const r = /** @type {Record<string, unknown> | undefined} */ (st().findingById.get(id)); const v = r ? toFinding(r) : null; if (!isFindingRecord(v)) throw new StoreError('WRITE_FAILED'); return /** @type {Record<string, any>} */ (v); };
  /** Findings of one review, oldest first, bounded; malformed rows counted. @param {string} reviewId @param {string} systemId */
  const findingsOf = (reviewId, systemId) => {
    const out = [];
    let bad = 0;
    for (const r of st().findingsFor.all(reviewId, FINDINGS_PER_REVIEW_MAX)) { const f = toFinding(r); if (isFindingRecord(f) && f.systemId === systemId) out.push(/** @type {Record<string, any>} */ (f)); else bad++; }
    return { findings: out, unreadable: bad };
  };
  /** @param {Array<Record<string, unknown>>} rows */
  const countsByReview = (rows) => {
    /** @type {Map<string, { total: number, open: number, remediationDeclared: number, withdrawn: number }>} */
    const m = new Map();
    for (const r of rows) {
      const id = String(r.review_id);
      const c = m.get(id) ?? findingCounts([]);
      const k = Number(r.n);
      c.total += k;
      if (r.status === 'OPEN') c.open += k; else if (r.status === 'REMEDIATION_DECLARED') c.remediationDeclared += k; else c.withdrawn += k;
      m.set(id, c);
    }
    return m;
  };
  /**
   * A reused submission key: same fingerprint, system, review (when known) and an allowed event type =>
   * the original event and the review's CURRENT state; otherwise a conflict. Null when the key is unused.
   * @param {{ submissionKey: string, fingerprint: string, systemId: string, reviewId: string | null, eventTypes: string[] }} q
   */
  const replay = ({ submissionKey, fingerprint, systemId, reviewId, eventTypes }) => {
    const prior = /** @type {Record<string, unknown> | undefined} */ (st().eventBySubmission.get(submissionKey));
    if (!prior) return null;
    if (prior.submission_fingerprint !== fingerprint || prior.system_id !== systemId || (reviewId !== null && prior.review_id !== reviewId) || !eventTypes.includes(String(prior.event_type))) return { outcome: /** @type {const} */ ('submission-conflict') };
    const event = readEvent(String(prior.event_id));
    const review = readReview(String(prior.review_id));
    if (!review) throw new StoreError('WRITE_FAILED');
    return { outcome: /** @type {const} */ ('replayed'), review, event, finding: event.findingId ? readFinding(event.findingId) : null, baseline: null };
  };
  /** @param {unknown} e */
  const idCollision = (e) => e instanceof Error && /UNIQUE constraint failed: governance_review(s\.review_id|_events\.event_id|_baselines\.baseline_id|_findings\.finding_id)/i.test(e.message);

  return {
    /**
     * QUICKWIN-16: read-only review state of one system for governance monitoring — total review count and
     * the (at most one) open review with its current baseline and findings. Opens NO transaction: it must
     * be called inside the caller's transaction so it shares one snapshot with the rest of the registry
     * reads. Throws (never repairs) when a stored row fails its record contract.
     * @param {string} systemId
     * @returns {{ total: number, open: Array<{ review: Record<string, any>, baseline: Record<string, any> | null, findings: Array<Record<string, any>> }> }}
     */
    reviewStateForMonitoring(systemId) {
      const total = n(st().reviewCountFor.get(systemId));
      const active = /** @type {Record<string, unknown> | undefined} */ (st().activeFor.get(systemId));
      if (!active) return { total, open: [] };
      const review = readReview(String(active.review_id));
      if (!review || review.systemId !== systemId) throw new StoreError('UNAVAILABLE');
      const { findings, unreadable } = findingsOf(review.reviewId, systemId);
      if (unreadable) throw new StoreError('UNAVAILABLE');
      return { total, open: [{ review, baseline: readBaseline(review.currentBaselineId), findings }] };
    },

    /**
     * Create one Draft review and its CREATED event atomically. Inside one IMMEDIATE transaction: replay
     * check, system existence, retired refusal, at most one open review per system, per-system bound.
     * @param {{ systemId: string, submissionKey: string, fingerprint: string, perSystemMax: number,
     *   build: () => { review: Record<string, any>, event: Record<string, any> } }} input
     * @returns {{ outcome: 'created' | 'replayed', review: Record<string, any>, event: Record<string, any> }
     *   | { outcome: 'active-exists', reviewId: string } | { outcome: 'not-found' | 'retired' | 'capacity' | 'submission-conflict' }}
     */
    createReview({ systemId, submissionKey, fingerprint, perSystemMax, build }) {
      const db = ready();
      for (let attempt = 0; attempt < maxIdAttempts; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
        try {
          const prior = replay({ submissionKey, fingerprint, systemId, reviewId: null, eventTypes: ['CREATED'] });
          if (prior) { rollback(); return prior.outcome === 'replayed' ? { outcome: 'replayed', review: prior.review, event: prior.event } : prior; }
          const sys = /** @type {Record<string, unknown> | undefined} */ (st().systemRow.get(systemId));
          if (!sys) { rollback(); return { outcome: 'not-found' }; }
          if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
          const active = /** @type {Record<string, unknown> | undefined} */ (st().activeFor.get(systemId));
          if (active) { rollback(); return { outcome: 'active-exists', reviewId: String(active.review_id) }; }
          if (n(st().reviewCountFor.get(systemId)) >= perSystemMax) { rollback(); return { outcome: 'capacity' }; }
          const { review: r, event: ev } = build();
          if (!isReviewRecord(r) || !isReviewEventRecord(ev) || r.systemId !== systemId || r.status !== 'DRAFT' || r.revision !== 1 || ev.reviewId !== r.reviewId || ev.systemId !== systemId || ev.eventType !== 'CREATED') throw new StoreError('INVALID_RECORD');
          st().reviewInsert.run(r.reviewId, systemId, r.title, r.reviewType, r.purpose, r.justification, r.requestedAt, r.updatedAt);
          st().eventInsert.run(ev.eventId, r.reviewId, systemId, 'CREATED', null, 'DRAFT', null, null, null, null, ev.recordedAt, 1, submissionKey, fingerprint);
          const review = readReview(r.reviewId);
          const event = readEvent(ev.eventId);
          if (!review) throw new StoreError('WRITE_FAILED');
          db.exec('COMMIT');
          return { outcome: 'created', review, event };
        } catch (e) {
          rollback();
          if (e instanceof StoreError) throw e;
          if (idCollision(e)) continue;
          throw new StoreError('WRITE_FAILED');
        }
      }
      throw new StoreError('WRITE_FAILED');
    },

    /**
     * Apply one review mutation (workflow action, context refresh, finding recorded/updated) atomically.
     * Inside one IMMEDIATE transaction: replay check, system and review existence (the review must belong
     * to the system), retired refusal, revision check, history bound, then the caller's `decide` runs
     * against the STORED review, its findings, its current baseline and the registry part of the
     * governance context read in this same transaction. Its result is shape-checked and written:
     * optional baseline INSERT, optional finding INSERT/UPDATE, revision-guarded review UPDATE, event INSERT.
     * @param {{ systemId: string, reviewId: string, expectedRevision: number, submissionKey: string, fingerprint: string, eventTypes: string[], historyCapacity: number,
     *   decide: (x: { review: Record<string, any>, findings: Array<Record<string, any>>, baseline: Record<string, any> | null, baselineCount: number, registry: RegistryContext }) =>
     *     ({ outcome: string, [k: string]: any } | { review: Record<string, any>, event: Record<string, any>, baseline?: Record<string, any> | null, newFinding?: Record<string, any> | null, findingUpdate?: { findingId: string, from: string, to: string, reason: string, updatedAt: string } | null }) }} input
     * @returns {{ outcome: 'applied' | 'replayed', review: Record<string, any>, event: Record<string, any>, finding: Record<string, any> | null, baseline: Record<string, any> | null }
     *   | { outcome: string, [k: string]: any }}
     */
    mutateReview({ systemId, reviewId, expectedRevision, submissionKey, fingerprint, eventTypes, historyCapacity, decide }) {
      const db = ready();
      for (let attempt = 0; attempt < maxIdAttempts; attempt++) {
        try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
        try {
          const prior = replay({ submissionKey, fingerprint, systemId, reviewId, eventTypes });
          if (prior) { rollback(); return prior; }
          const sys = /** @type {Record<string, unknown> | undefined} */ (st().systemRow.get(systemId));
          if (!sys) { rollback(); return { outcome: 'not-found' }; }
          const current = readReview(reviewId);
          if (!current || current.systemId !== systemId) { rollback(); return { outcome: 'review-not-found' }; }
          if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'retired' }; }
          if (current.revision !== expectedRevision) { rollback(); return { outcome: 'stale' }; }
          if (n(st().eventCount.get(reviewId)) >= historyCapacity) { rollback(); return { outcome: 'capacity' }; }
          const registry = readRegistryContext(systemId);
          if (!registry) throw new StoreError('WRITE_FAILED');
          const { findings, unreadable } = findingsOf(reviewId, systemId);
          if (unreadable) throw new StoreError('WRITE_FAILED');
          const baseline = readBaseline(current.currentBaselineId);
          const decision = decide({ review: current, findings, baseline, baselineCount: n(st().baselineCount.get(reviewId)), registry });
          if ('outcome' in decision) { rollback(); return decision; }
          const next = decision.review, ev = decision.event, nb = decision.baseline ?? null, nf = decision.newFinding ?? null, fu = decision.findingUpdate ?? null;
          const resultingRevision = current.revision + 1;
          if (!isReviewRecord(next) || next.reviewId !== reviewId || next.systemId !== systemId || next.revision !== resultingRevision || next.requestedAt !== current.requestedAt
            || next.title !== current.title || next.purpose !== current.purpose || next.justification !== current.justification || next.reviewType !== current.reviewType
            || (current.originalBaselineId !== null && next.originalBaselineId !== current.originalBaselineId)
            || !isReviewEventRecord(ev) || ev.reviewId !== reviewId || ev.systemId !== systemId || ev.resultingRevision !== resultingRevision || !eventTypes.includes(ev.eventType)) throw new StoreError('INVALID_RECORD');
          if (nb && (!isBaselineRecord(nb) || nb.reviewId !== reviewId || nb.systemId !== systemId || next.currentBaselineId !== nb.baselineId || ev.baselineId !== nb.baselineId)) throw new StoreError('INVALID_RECORD');
          if (!nb && next.currentBaselineId !== current.currentBaselineId) throw new StoreError('INVALID_RECORD');
          if (nb && n(st().baselineCount.get(reviewId)) >= BASELINES_PER_REVIEW_MAX) { rollback(); return { outcome: 'capacity' }; }
          if (nf && (!isFindingRecord(nf) || nf.reviewId !== reviewId || nf.systemId !== systemId || nf.status !== 'OPEN' || ev.findingId !== nf.findingId || findings.length >= FINDINGS_PER_REVIEW_MAX)) throw new StoreError('INVALID_RECORD');
          if (nb) st().baselineInsert.run(nb.baselineId, reviewId, systemId, nb.capturedAt, nb.captureReason, JSON.stringify(nb.context), nb.contextFingerprint);
          if (nf) st().findingInsert.run(nf.findingId, reviewId, systemId, nf.category, nf.priority, nf.description, nf.followUpAction, nf.responsibleParty, nf.recordedAt, nf.updatedAt);
          if (fu) {
            const res = st().findingUpdate.run(fu.to, fu.reason, fu.updatedAt, fu.findingId, reviewId, fu.from);
            if (Number(res.changes) !== 1 || ev.findingId !== fu.findingId) throw new StoreError('WRITE_FAILED');
          }
          const res = st().reviewUpdate.run(next.status, next.outcome, next.outcomeRationale, next.submittedAt, next.completedAt, next.updatedAt, next.originalBaselineId, next.currentBaselineId, reviewId, systemId, expectedRevision);
          if (Number(res.changes) !== 1) throw new StoreError('WRITE_FAILED');
          st().eventInsert.run(ev.eventId, reviewId, systemId, ev.eventType, ev.previousStatus, ev.newStatus, ev.outcome, ev.reason, ev.findingId, ev.baselineId, ev.recordedAt, resultingRevision, submissionKey, fingerprint);
          const review = readReview(reviewId);
          const event = readEvent(ev.eventId);
          if (!review || review.revision !== resultingRevision || review.status !== next.status) throw new StoreError('WRITE_FAILED');
          const finding = ev.findingId ? readFinding(ev.findingId) : null;
          const storedBaseline = nb ? readBaseline(nb.baselineId) : null;
          db.exec('COMMIT');
          return { outcome: 'applied', review, event, finding, baseline: storedBaseline };
        } catch (e) {
          rollback();
          if (e instanceof StoreError) throw e;
          if (idCollision(e)) continue;
          throw new StoreError('WRITE_FAILED');
        }
      }
      throw new StoreError('WRITE_FAILED');
    },

    /**
     * Reviews of one system (newest first, bounded) with each review's current baseline and finding
     * counts, plus the registry context read in the same read transaction.
     * @param {{ systemId: string, limit: number }} q
     */
    listReviews({ systemId, limit }) {
      const db = ready();
      try {
        db.exec('BEGIN');
        try {
          const registry = readRegistryContext(systemId);
          if (!registry) return { found: /** @type {const} */ (false) };
          const reviews = [];
          let unreadable = 0;
          for (const r of st().reviewsFor.all(systemId, limit)) { const v = toReview(r); if (isReviewRecord(v) && v.systemId === systemId) reviews.push(/** @type {Record<string, any>} */ (v)); else unreadable++; }
          /** @type {Map<string, Record<string, any>>} */
          const baselines = new Map();
          for (const r of reviews) if (r.currentBaselineId) baselines.set(r.reviewId, /** @type {Record<string, any>} */ (readBaseline(r.currentBaselineId)));
          return { found: /** @type {const} */ (true), registry, reviews, baselines, findingCounts: countsByReview(/** @type {any[]} */ (st().findingStatusCounts.all(systemId))), total: n(st().reviewCountFor.get(systemId)), unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new StoreError('UNAVAILABLE'); }
    },

    /**
     * One review with its original and current baselines, findings (oldest first), bounded newest-first
     * events and the registry context, all from one read transaction.
     * @param {{ systemId: string, reviewId: string, eventLimit: number }} q
     */
    reviewDetail({ systemId, reviewId, eventLimit }) {
      const db = ready();
      try {
        db.exec('BEGIN');
        try {
          const registry = readRegistryContext(systemId);
          if (!registry) return { found: /** @type {const} */ (false), missing: /** @type {const} */ ('system') };
          const review = readReview(reviewId);
          if (!review || review.systemId !== systemId) return { found: /** @type {const} */ (false), missing: /** @type {const} */ ('review') };
          const original = readBaseline(review.originalBaselineId);
          const current = readBaseline(review.currentBaselineId);
          const { findings, unreadable } = findingsOf(reviewId, systemId);
          const events = [];
          let badEvents = 0;
          for (const r of st().eventsFor.all(reviewId, eventLimit)) { const ev = toEvent(r); if (isReviewEventRecord(ev) && ev.reviewId === reviewId && ev.systemId === systemId) events.push(ev); else badEvents++; }
          return {
            found: /** @type {const} */ (true), registry, review, originalBaseline: original, currentBaseline: current, baselineCount: n(st().baselineCount.get(reviewId)),
            findings, events, totalEvents: n(st().eventCount.get(reviewId)), unreadableRecords: unreadable + badEvents,
          };
        } finally { rollback(); }
      } catch { throw new StoreError('UNAVAILABLE'); }
    },

    /**
     * All readable reviews (bounded) with current baselines and finding counts, registry contexts of the
     * systems that have an OPEN review, and the registered systems (for "systems without reviews").
     * @param {{ reviewLimit: number, systemLimit: number }} q
     */
    allReviews({ reviewLimit, systemLimit }) {
      const db = ready();
      try {
        db.exec('BEGIN');
        try {
          const reviews = [];
          let unreadable = 0;
          for (const r of st().reviewsAll.all(reviewLimit)) { const v = toReview(r); if (isReviewRecord(v)) reviews.push(/** @type {Record<string, any>} */ (v)); else unreadable++; }
          /** @type {Map<string, Record<string, any>>} */
          const baselines = new Map();
          /** @type {Map<string, RegistryContext | null>} */
          const registries = new Map();
          for (const r of reviews) {
            if (!ACTIVE_REVIEW_STATUSES.includes(r.status) || !r.currentBaselineId) continue;
            baselines.set(r.reviewId, /** @type {Record<string, any>} */ (readBaseline(r.currentBaselineId)));
            if (!registries.has(r.systemId)) registries.set(r.systemId, readRegistryContext(r.systemId));
          }
          const systems = st().systemsAll.all(systemLimit).map((x) => ({ systemId: String(x.system_id), lifecycleStage: String(x.lifecycle_stage) }));
          return { reviews, baselines, registries, systems, findingCounts: countsByReview(/** @type {any[]} */ (st().findingStatusCountsAll.all())), unreadableRecords: unreadable };
        } finally { rollback(); }
      } catch { throw new StoreError('UNAVAILABLE'); }
    },
  };
}
