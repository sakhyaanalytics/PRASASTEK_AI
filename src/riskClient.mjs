/**
 * Validation and classification helpers for the `/risk/evaluate` governance endpoint.
 *
 * PRASASTEK AI hard invariant: a risk assessment must never be reported as
 * successful unless a structurally valid decision was actually returned by
 * the backend. Network failures, HTTP rejections, malformed JSON and
 * unexpected response shapes must surface as explicit failures — never a
 * fabricated governance decision or audit evidence.
 */

/**
 * Structural runtime check that `value` is a well-formed `/risk/evaluate` response.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isRiskEvaluationResponse(value) {
  if (typeof value !== 'object' || value === null) return false;
  const v = value;
  return typeof v.systemId === 'string'
    && typeof v.legalGate === 'string'
    && typeof v.controlGate === 'string'
    && typeof v.authorizationGate === 'string'
    && typeof v.decision === 'string'
    && typeof v.policyVersion === 'string'
    // QUICKWIN-07: optional persisted-history event id; if present it must be well-formed.
    && (v.assessmentEventId === undefined || (typeof v.assessmentEventId === 'string' && /^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v.assessmentEventId)));
}

/**
 * Classify an `apiRequest('/risk/evaluate')` outcome into either a
 * structurally valid risk decision or an explicit, fail-closed failure.
 * Never collapses a rejection, network error or malformed payload into a
 * synthetic success.
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./riskClient.d.mts').RiskOutcome}
 */
export function classifyRiskOutcome(outcome) {
  if (outcome.kind === 'success' && isRiskEvaluationResponse(outcome.data)) {
    return { ok: true, result: outcome.data };
  }
  if (outcome.kind === 'success') {
    return {
      ok: false,
      message: 'The risk service returned an unexpected response. No risk decision was recorded.',
    };
  }
  if (outcome.kind === 'http') {
    return {
      ok: false,
      message: 'The risk assessment request was rejected. No risk decision was recorded.',
    };
  }
  if (outcome.kind === 'network') {
    return {
      ok: false,
      message: 'Could not reach the risk assessment service. No risk decision was recorded.',
    };
  }
  return {
    ok: false,
    message: 'The risk assessment response could not be read. No risk decision was recorded.',
  };
}
