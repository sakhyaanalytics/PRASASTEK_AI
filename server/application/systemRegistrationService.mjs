/**
 * QUICKWIN-10 — AI System Registration application service.
 *
 * Validates and normalizes a registration, refuses names already used by a synthetic fixture or a
 * prior registration, and delegates durable storage to the injected store. It never assigns risk,
 * approval, control results or evidence, and never accepts a caller-supplied identifier.
 */
import {
  validateRegistrationRequest, buildRegisteredSystem, nameKey, REGISTRATION_ERROR_CATALOG,
} from '../contracts/systemRegistrationContract.mjs';

/**
 * @typedef {{ code: string, status: number, message: string }} RegistrationError
 * @param {{
 *   store: { register: (input: any) => any, list: () => { records: any[], unreadableRecords: number }, status: () => { available: boolean } } | null,
 *   reservedNames: string[],
 *   generateUuid: () => string,
 *   now: () => Date,
 * }} deps
 */
export function createSystemRegistrationService({ store, reservedNames, generateUuid, now }) {
  const reserved = new Set(reservedNames.map(nameKey));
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
  };
}
