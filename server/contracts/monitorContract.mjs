/**
 * `/api/monitor/trigger` request contract (P01-T04-S5 / RN04).
 *
 * The pre-existing handler never reads any field from the request body —
 * any body (including an empty object) triggers the same synthetic alert.
 * This validator formalizes that exactly: it always accepts, matching the
 * pre-existing always-succeeds behavior. `MONITOR_ERROR_CATALOG` is empty
 * because no request-level rejection existed before this slice and none is
 * introduced by it.
 */

export const MONITOR_ERROR_CATALOG = Object.freeze({});

/**
 * @returns {{ ok: true }}
 */
export function validateMonitorTriggerRequest() {
  return { ok: true };
}
