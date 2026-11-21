/**
 * Validation and classification helpers for the `/monitor/trigger` endpoint.
 *
 * PRASASTEK AI hard invariant: a monitoring alert must never be raised in the
 * UI unless the backend actually confirmed the monitoring action succeeded.
 * Network failures, HTTP rejections, malformed JSON and unexpected response
 * shapes must surface as explicit failures — never a fabricated alert or
 * audit event.
 */

/**
 * Structural runtime check that `value` is a well-formed `/monitor/trigger` response.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isMonitorTriggerResponse(value) {
  if (typeof value !== 'object' || value === null) return false;
  const v = value;
  return v.alertRaised === true && typeof v.description === 'string';
}

/**
 * Classify an `apiRequest('/monitor/trigger')` outcome into either a
 * structurally valid confirmation or an explicit, fail-closed failure. Never
 * raises an alert or records a monitoring audit event unless the backend
 * confirmed success.
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./monitorClient.d.mts').MonitorOutcome}
 */
export function classifyMonitorOutcome(outcome) {
  if (outcome.kind === 'success' && isMonitorTriggerResponse(outcome.data)) {
    return { ok: true, result: outcome.data };
  }
  if (outcome.kind === 'success') {
    return {
      ok: false,
      message: 'The monitoring service returned an unexpected response. No alert was raised.',
    };
  }
  if (outcome.kind === 'http') {
    return {
      ok: false,
      message: 'The monitoring trigger request was rejected. No alert was raised.',
    };
  }
  if (outcome.kind === 'network') {
    return {
      ok: false,
      message: 'Could not reach the monitoring service. No alert was raised.',
    };
  }
  return {
    ok: false,
    message: 'The monitoring response could not be read. No alert was raised.',
  };
}
