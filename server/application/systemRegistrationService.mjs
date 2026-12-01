/**
 * QUICKWIN-10 — AI System Registration application service.
 *
 * Validates and normalizes a registration, refuses names already used by a synthetic fixture or a
 * prior registration, and delegates durable storage to the injected store. It never assigns risk,
 * approval, control results or evidence, and never accepts a caller-supplied identifier.
 */
import {
  validateRegistrationRequest, buildRegisteredSystem, nameKey, REGISTRATION_ERROR_CATALOG,
  validateOwnershipChangeRequest, validateLifecycleChangeRequest, validateChangeHistoryQuery, isAllowedLifecycleTransition,
  generateChangeId, CHANGE_ERROR_CATALOG, CHANGE_HISTORY_CAPACITY_PER_SYSTEM, REGISTERED_ID_PATTERN, ACTOR_VERIFICATION_UNVERIFIED,
} from '../contracts/systemRegistrationContract.mjs';

/**
 * QUICKWIN-11: classify the system id in a change/history path. Synthetic fixture ids are refused as
 * read-only (they are never stored in the registry); anything else must match the server-generated
 * registered-id format.
 * @param {unknown} systemId @param {Set<string>} fixtureIds
 */
function checkSystemId(systemId, fixtureIds) {
  if (typeof systemId === 'string' && fixtureIds.has(systemId)) return CHANGE_ERROR_CATALOG.FIXTURE_READ_ONLY;
  if (typeof systemId !== 'string' || !REGISTERED_ID_PATTERN.test(systemId)) return CHANGE_ERROR_CATALOG.INVALID_SYSTEM_ID;
  return null;
}

/**
 * @typedef {{ code: string, status: number, message: string }} RegistrationError
 * @param {{
 *   store: { register: (input: any) => any, list: () => { records: any[], unreadableRecords: number }, status: () => { available: boolean },
 *     applyChange: (input: any) => any, listChanges: (q: { systemId: string, limit: number }) => any } | null,
 *   reservedNames: string[],
 *   fixtureIds?: string[],
 *   generateUuid: () => string,
 *   now: () => Date,
 * }} deps
 */
export function createSystemRegistrationService({ store, reservedNames, fixtureIds = [], generateUuid, now }) {
  const reserved = new Set(reservedNames.map(nameKey));
  const fixtures = new Set(fixtureIds);
  const usable = () => store !== null && store.status().available;

  return {
    /**
     * @param {unknown} body
     * @returns {{ ok: true, status: 200 | 201, record: Record<string, any>, replayed: boolean }
     *   | { ok: false, error: RegistrationError, fieldErrors?: Record<string, string> }}
     */
    register(body) {
      const v = validateRegistrationRequest(body);
      if (!v.ok) return { ok: false, error: v.error, fieldErrors: v.fieldErrors };
      const key = nameKey(v.value.name);
      if (reserved.has(key)) return { ok: false, error: REGISTRATION_ERROR_CATALOG.DUPLICATE_NAME, fieldErrors: { name: REGISTRATION_ERROR_CATALOG.DUPLICATE_NAME.message } };
      if (!store || !usable()) return { ok: false, error: REGISTRATION_ERROR_CATALOG.UNAVAILABLE };
      const fingerprint = JSON.stringify([v.value.name, v.value.purpose, v.value.owner, v.value.systemType, v.value.domain, v.value.lifecycleStage, v.value.description]);
      let result;
      try {
        result = store.register({ buildRecord: () => buildRegisteredSystem(v.value, { generateUuid, now }), nameKey: key, submissionKey: v.submissionKey, fingerprint });
      } catch {
        return { ok: false, error: REGISTRATION_ERROR_CATALOG.WRITE_FAILED };
      }
      if (result.outcome === 'created') return { ok: true, status: 201, record: result.record, replayed: false };
      if (result.outcome === 'replayed') return { ok: true, status: 200, record: result.record, replayed: true };
      if (result.outcome === 'duplicate-name') return { ok: false, error: REGISTRATION_ERROR_CATALOG.DUPLICATE_NAME, fieldErrors: { name: REGISTRATION_ERROR_CATALOG.DUPLICATE_NAME.message } };
      if (result.outcome === 'submission-conflict') return { ok: false, error: REGISTRATION_ERROR_CATALOG.SUBMISSION_CONFLICT };
      if (result.outcome === 'capacity') return { ok: false, error: REGISTRATION_ERROR_CATALOG.CAPACITY_REACHED };
      return { ok: false, error: REGISTRATION_ERROR_CATALOG.WRITE_FAILED };
    },

    /** @returns {{ ok: true, records: Record<string, any>[], unreadableRecords: number } | { ok: false, error: RegistrationError }} */
    list() {
      if (!store || !usable()) return { ok: false, error: REGISTRATION_ERROR_CATALOG.UNAVAILABLE };
      try {
        const page = store.list();
        return { ok: true, records: page.records, unreadableRecords: page.unreadableRecords };
      } catch {
        return { ok: false, error: REGISTRATION_ERROR_CATALOG.UNAVAILABLE };
      }
    },

    /**
     * QUICKWIN-11: change the accountable owner/team or the lifecycle stage of a locally registered
     * system. Changes nothing else: no risk tier, approval, evidence or assessment is touched.
     * @param {unknown} systemId @param {'OWNERSHIP' | 'LIFECYCLE'} changeType @param {unknown} body
     * @returns {{ ok: true, status: 200 | 201, record: Record<string, any>, change: Record<string, any>, revision: number, replayed: boolean }
     *   | { ok: false, error: RegistrationError, fieldErrors?: Record<string, string> }}
     */
    change(systemId, changeType, body) {
      const idError = checkSystemId(systemId, fixtures);
      if (idError) return { ok: false, error: idError };
      const v = changeType === 'OWNERSHIP' ? validateOwnershipChangeRequest(body) : validateLifecycleChangeRequest(body);
      if (!v.ok) return { ok: false, error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: false, error: CHANGE_ERROR_CATALOG.UNAVAILABLE };
      const id = /** @type {string} */ (systemId);
      const { newValue, reason, expectedRevision, submissionKey } = v.value;
      const field = changeType === 'OWNERSHIP' ? 'owner' : 'lifecycleStage';
      let result;
      try {
        result = store.applyChange({
          systemId: id, changeType, expectedRevision, submissionKey, historyCapacity: CHANGE_HISTORY_CAPACITY_PER_SYSTEM,
          fingerprint: JSON.stringify([id, changeType, newValue, reason, expectedRevision]),
          decide: (/** @type {Record<string, any>} */ current) => {
            const previousValue = current[field];
            if (previousValue === newValue) return { outcome: 'no-change' };
            if (changeType === 'LIFECYCLE' && !isAllowedLifecycleTransition(previousValue, newValue)) return { outcome: 'invalid-transition' };
            return { previousValue, newValue };
          },
          buildChange: (/** @type {{ previousValue: string, newValue: string, resultingRevision: number }} */ { previousValue, newValue: next, resultingRevision }) => ({
            changeId: generateChangeId(generateUuid), systemId: id, changeType, previousValue, newValue: next, reason,
            changedAt: now().toISOString(), resultingRevision, changedBy: null, actorVerification: ACTOR_VERIFICATION_UNVERIFIED,
          }),
        });
      } catch {
        return { ok: false, error: CHANGE_ERROR_CATALOG.WRITE_FAILED };
      }
      if (result.outcome === 'applied' || result.outcome === 'replayed') {
        const replayed = result.outcome === 'replayed';
        return { ok: true, status: replayed ? 200 : 201, record: result.record, change: result.change, revision: result.revision, replayed };
      }
      /** @type {Record<string, RegistrationError>} */
      const map = {
        'not-found': CHANGE_ERROR_CATALOG.NOT_FOUND, stale: CHANGE_ERROR_CATALOG.STALE_REVISION, 'submission-conflict': CHANGE_ERROR_CATALOG.SUBMISSION_CONFLICT,
        'no-change': CHANGE_ERROR_CATALOG.NO_CHANGE, 'invalid-transition': CHANGE_ERROR_CATALOG.INVALID_TRANSITION, capacity: CHANGE_ERROR_CATALOG.HISTORY_CAPACITY,
      };
      const error = map[result.outcome] ?? CHANGE_ERROR_CATALOG.WRITE_FAILED;
      if (result.outcome === 'no-change' || result.outcome === 'invalid-transition') return { ok: false, error, fieldErrors: { [field]: error.message } };
      return { ok: false, error };
    },

    /**
     * QUICKWIN-12: resolve one locally registered system by its server-generated id, with its current
     * revision. Fixture ids are reported as such (never resolved to a registered record).
     * @param {unknown} systemId
     * @returns {{ ok: true, record: Record<string, any>, revision: number } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }}
     */
    resolve(systemId) {
      const idError = checkSystemId(systemId, fixtures);
      if (idError) return { ok: false, reason: idError === CHANGE_ERROR_CATALOG.FIXTURE_READ_ONLY ? 'fixture' : 'invalid-id' };
      if (!store || !usable()) return { ok: false, reason: 'unavailable' };
      try {
        const page = store.listChanges({ systemId: /** @type {string} */ (systemId), limit: 1 });
        if (!page.found) return { ok: false, reason: 'not-found' };
        return { ok: true, record: page.record, revision: page.revision };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },

    /**
     * QUICKWIN-11: bounded newest-first change history of one locally registered system.
     * @param {unknown} systemId @param {URLSearchParams} params
     * @returns {{ ok: true, record: Record<string, any>, revision: number, records: Record<string, any>[], total: number, limit: number, unreadableRecords: number }
     *   | { ok: false, error: RegistrationError }}
     */
    history(systemId, params) {
      const idError = checkSystemId(systemId, fixtures);
      if (idError) return { ok: false, error: idError };
      const q = validateChangeHistoryQuery(params);
      if (!q.ok) return { ok: false, error: q.error };
      if (!store || !usable()) return { ok: false, error: CHANGE_ERROR_CATALOG.UNAVAILABLE };
      try {
        const page = store.listChanges({ systemId: /** @type {string} */ (systemId), limit: q.limit });
        if (!page.found) return { ok: false, error: CHANGE_ERROR_CATALOG.NOT_FOUND };
        return { ok: true, record: page.record, revision: page.revision, records: page.records, total: page.total, limit: q.limit, unreadableRecords: page.unreadableRecords };
      } catch {
        return { ok: false, error: CHANGE_ERROR_CATALOG.UNAVAILABLE };
      }
    },
  };
}
