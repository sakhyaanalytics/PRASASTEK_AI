/**
 * QUICKWIN-12 — risk assessment of locally registered AI systems (application service).
 *
 * Orchestration only; no second risk engine:
 *   1. the system id is validated and resolved through the registry (server-side);
 *   2. the declared inputs are validated (registeredAssessmentContract.mjs);
 *   3. a reused submission key returns the stored assessment (one user action => one record) or is
 *      refused when the details differ;
 *   4. retired systems, a stale registry revision and a full per-system history are refused;
 *   5. the UNCHANGED deterministic evaluator runs through riskEvaluationService.evaluateSuppliedFacts
 *      with the declared facts plus authorizationStatus UNKNOWN supplied by the server;
 *   6. the structured history event and its inputs are written in one transaction to the existing
 *      Persistent Local Governance History database; if that fails nothing is reported as completed.
 * It never changes the registry record (lifecycle, owner, revision), assigns a risk tier, approves
 * anything, verifies evidence or asserts an actor.
 */
import {
  validateAssessmentRequest, validateAssessmentListQuery, REGISTERED_ASSESSMENT_ERROR_CATALOG, SERVER_AUTHORIZATION_STATUS,
  ASSESSMENT_CAPACITY_PER_SYSTEM,
} from '../contracts/registeredAssessmentContract.mjs';
import { buildAssessmentEvent } from '../contracts/assessmentHistoryContract.mjs';

const E = REGISTERED_ASSESSMENT_ERROR_CATALOG;

/**
 * @typedef {{ code: string, status: number, message: string }} AssessmentError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any>, revision: number } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: {
 *     status: () => { available: boolean },
 *     findRegisteredSubmission: (key: string) => ({ record: Record<string, any>, fingerprint: string } | null),
 *     countRegistered: (systemId: string) => number,
 *     appendRegisteredAssessment: (event: any, detail: any) => Record<string, any>,
 *     listRegistered: (q: { systemId: string, limit: number }) => { records: Record<string, any>[], total: number, unreadableRecords: number },
 *     latestRegistered: (max: number) => Array<{ systemId: string, count: number, latest: Record<string, any> }>,
 *   } | null,
 *   evaluateSuppliedFacts: (systemId: string, facts: any, record: (input: any) => { eventId: string }) => ({ ok: boolean }),
 *   generateUuid: () => string,
 *   now: () => Date,
 *   capacityPerSystem?: number,
 * }} deps
 */
export function createRegisteredSystemAssessmentService({ resolveSystem, store, evaluateSuppliedFacts, generateUuid, now, capacityPerSystem = ASSESSMENT_CAPACITY_PER_SYSTEM }) {
  const usable = () => {
    try { return store !== null && store.status().available; } catch { return false; }
  };
  /** @param {unknown} systemId @returns {{ ok: true, record: Record<string, any>, revision: number } | { ok: false, error: AssessmentError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (r.ok) return r;
    const map = { fixture: E.FIXTURE_NOT_APPLICABLE, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
    return { ok: false, error: map[r.reason] ?? E.UNAVAILABLE };
  };

  return {
    /**
     * @param {unknown} systemId @param {unknown} body
     * @returns {{ ok: true, status: 200 | 201, assessment: Record<string, any>, replayed: boolean }
     *   | { ok: false, error: AssessmentError, fieldErrors?: Record<string, string> }}
     */
    assess(systemId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      const v = validateAssessmentRequest(body);
      if (!v.ok) return { ok: false, error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: false, error: E.UNAVAILABLE };
      const id = /** @type {string} */ (target.record.id);
      const { legalApplicability, controlStatus, basis, expectedRevision, submissionKey } = v.value;
      const fingerprint = JSON.stringify([id, legalApplicability, controlStatus, basis, expectedRevision]);

      let prior;
      try { prior = store.findRegisteredSubmission(submissionKey); } catch { return { ok: false, error: E.UNAVAILABLE }; }
      if (prior) {
        if (prior.fingerprint !== fingerprint || prior.record.aiSystemId !== id) return { ok: false, error: E.SUBMISSION_CONFLICT };
        return { ok: true, status: 200, assessment: prior.record, replayed: true };
      }
      if (target.record.lifecycleStage === 'RETIRED') return { ok: false, error: E.NOT_SUPPORTED };
      if (target.revision !== expectedRevision) return { ok: false, error: E.STALE_REVISION };
      let count;
      try { count = store.countRegistered(id); } catch { return { ok: false, error: E.UNAVAILABLE }; }
      if (count >= capacityPerSystem) return { ok: false, error: E.CAPACITY };

      const facts = { legalApplicability, controlStatus, authorizationStatus: SERVER_AUTHORIZATION_STATUS };
      const r = target.record;
      /** @type {Record<string, any> | null} */
      let stored = null;
      const outcome = evaluateSuppliedFacts(id, facts, ({ aiSystemId, decision, policyVersion, gates }) => {
        stored = store.appendRegisteredAssessment(buildAssessmentEvent({ aiSystemId, decision, policyVersion }, { generateUuid, now }), {
          facts, gates, basis, submissionKey, fingerprint,
          assessedSystem: { name: r.name, systemType: r.systemType, owner: r.owner, domain: r.domain, lifecycleStage: r.lifecycleStage, revision: target.revision },
        });
        return { eventId: stored.eventId };
      });
      if (!outcome.ok || !stored) return { ok: false, error: E.WRITE_FAILED };
      return { ok: true, status: 201, assessment: stored, replayed: false };
    },

    /**
     * Bounded newest-first assessments of one registered system.
     * @param {unknown} systemId @param {URLSearchParams} params
     * @returns {{ ok: true, systemId: string, records: Record<string, any>[], total: number, limit: number, unreadableRecords: number } | { ok: false, error: AssessmentError }}
     */
    list(systemId, params) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      const q = validateAssessmentListQuery(params);
      if (!q.ok) return { ok: false, error: q.error };
      if (!store || !usable()) return { ok: false, error: E.UNAVAILABLE };
      const id = /** @type {string} */ (target.record.id);
      try {
        const page = store.listRegistered({ systemId: id, limit: q.limit });
        return { ok: true, systemId: id, records: page.records, total: page.total, limit: q.limit, unreadableRecords: page.unreadableRecords };
      } catch {
        return { ok: false, error: E.UNAVAILABLE };
      }
    },

    /**
     * Latest stored assessment per registered system that has one (bounded by `max`).
     * @param {number} max
     * @returns {{ ok: true, statuses: Array<{ systemId: string, count: number, latest: Record<string, any> }> } | { ok: false, error: AssessmentError }}
     */
    summary(max) {
      if (!store || !usable()) return { ok: false, error: E.UNAVAILABLE };
      try { return { ok: true, statuses: store.latestRegistered(max) }; } catch { return { ok: false, error: E.UNAVAILABLE }; }
    },
  };
}
