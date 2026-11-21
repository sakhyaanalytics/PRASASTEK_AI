/**
 * Pure monitoring-trigger domain decision (P01-T04-S5 / RN04 vertical slice).
 *
 * The pre-existing `POST /api/monitor/trigger` handler is an unconditional
 * synthetic alert trigger: invoking it always raises the same alert and
 * logs the same audit description, regardless of request body content.
 * There is no automated detection of an actual control, model, or
 * configuration change, and no real reassessment is executed anywhere in
 * this repository. This module formalizes that pre-existing behavior as an
 * explicit, pure decision over one documented fact, rather than leaving it
 * as implicit HTTP handler side effects. It does not invent a production
 * monitoring rule, event source, or reassessment result that did not already
 * exist.
 *
 * The application service that calls this function always supplies
 * `triggerRequested: true` for every HTTP invocation, because the existing
 * `/api/monitor/trigger` request contract has no field to make this fact
 * false or missing. The `ok: false` fail-closed branch below is therefore
 * not reachable via the current HTTP contract; it exists so this function is
 * genuinely fail-closed against a malformed/missing fact for any other
 * caller, without changing the existing always-succeeds API behavior.
 *
 * No HTTP, database, network, filesystem, cloud-SDK or environment
 * dependency. No side effects.
 */

export const MONITORING_REJECTION = Object.freeze({
  INVALID_TRIGGER_REQUEST: 'INVALID_TRIGGER_REQUEST',
});

export const MONITOR_ALERT_DESCRIPTION = 'Model configuration changed; governance reassessment required';

/**
 * @typedef {{ triggerRequested: unknown }} MonitoringTriggerFacts
 * @typedef {{ ok: true, alertRaised: true, description: string }} MonitoringTriggerSuccess
 * @typedef {{ ok: false, rejection: 'INVALID_TRIGGER_REQUEST' }} MonitoringTriggerRejected
 * @typedef {MonitoringTriggerSuccess|MonitoringTriggerRejected} MonitoringTriggerOutcome
 */

/**
 * @param {MonitoringTriggerFacts} facts
 * @returns {MonitoringTriggerOutcome}
 */
export function evaluateMonitoringTrigger(facts) {
  if (facts?.triggerRequested !== true) {
    return { ok: false, rejection: MONITORING_REJECTION.INVALID_TRIGGER_REQUEST };
  }
  return { ok: true, alertRaised: true, description: MONITOR_ALERT_DESCRIPTION };
}
