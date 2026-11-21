/**
 * In-memory monitoring alert-state store adapter (P01-T04-S5 / RN04
 * vertical slice).
 *
 * Single synthetic demonstration boolean value, matching the pre-existing
 * module-level `alertRaised` variable it replaces. Not durable, not shared
 * across processes, not a production monitoring/telemetry mechanism.
 */

/**
 * @param {boolean} [initial]
 */
export function createInMemoryAlertStateStore(initial = false) {
  let alertRaised = initial;
  return {
    getAlertRaised: () => alertRaised,
    /** @param {boolean} next */
    setAlertRaised: (next) => {
      alertRaised = next;
    },
  };
}
