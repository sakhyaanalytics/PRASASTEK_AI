/**
 * Validation and classification helpers for the `/agent/propose` and
 * `/agent/resolve` governance endpoints.
 *
 * PRASASTEK AI hard invariant: an agent proposal or resolution must never be
 * reported as ALLOW/APPROVED (or any other effect) unless a structurally
 * valid decision was actually returned by the backend. Network failures,
 * HTTP rejections (401/403/409/etc.), malformed JSON and unexpected
 * response shapes must surface as explicit failures and must never be
 * collapsed into a fabricated decision derived from the submitted amount,
 * the clicked button or the selected persona.
 */

function isPendingLike(value) {
  if (value === null) return true;
  if (typeof value !== 'object') return false;
  return typeof value.decisionId === 'string' && typeof value.amount === 'number';
}

/**
 * Structural runtime check that `value` is a well-formed `/agent/propose` response.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isAgentProposeResponse(value) {
  if (typeof value !== 'object' || value === null) return false;
  const v = value;
  return typeof v.decisionId === 'string'
    && (v.effect === 'ALLOW' || v.effect === 'DENY' || v.effect === 'REQUIRE_APPROVAL')
    && typeof v.reason === 'string'
    && isPendingLike(v.pending);
}

/**
 * Structural runtime check that `value` is a well-formed `/agent/resolve` response.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isAgentResolveResponse(value) {
  if (typeof value !== 'object' || value === null) return false;
  const v = value;
  return (v.effect === 'APPROVED' || v.effect === 'DENIED')
    && typeof v.executed === 'boolean'
    && typeof v.note === 'string';
}

/**
 * Classify an `apiRequest('/agent/propose')` outcome into either a
 * structurally valid proposal decision or an explicit, fail-closed failure.
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./agentClient.d.mts').AgentProposeOutcome}
 */
export function classifyAgentProposeOutcome(outcome) {
  if (outcome.kind === 'success' && isAgentProposeResponse(outcome.data)) {
    return { ok: true, result: outcome.data };
  }
  if (outcome.kind === 'success') {
    return {
      ok: false,
      message: 'The agent service returned an unexpected response. No proposal decision was recorded.',
    };
  }
  if (outcome.kind === 'http') {
    return {
      ok: false,
      message: 'The agent proposal request was rejected. No proposal decision was recorded.',
    };
  }
  if (outcome.kind === 'network') {
    return {
      ok: false,
      message: 'Could not reach the agent service. No proposal decision was recorded.',
    };
  }
  return {
    ok: false,
    message: 'The agent proposal response could not be read. No proposal decision was recorded.',
  };
}

/**
 * Classify an `apiRequest('/agent/resolve')` outcome into either a
 * structurally valid resolution decision or an explicit, fail-closed
 * failure. Never derives APPROVED from the allow flag that was submitted;
 * the effect is taken only from a validated backend response.
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./agentClient.d.mts').AgentResolveOutcome}
 */
export function classifyAgentResolveOutcome(outcome) {
  if (outcome.kind === 'success' && isAgentResolveResponse(outcome.data)) {
    return { ok: true, result: outcome.data };
  }
  if (outcome.kind === 'success') {
    return {
      ok: false,
      message: 'The agent service returned an unexpected response. No resolution decision was recorded.',
    };
  }
  if (outcome.kind === 'http') {
    return {
      ok: false,
      message: 'The agent resolution request was rejected. No resolution decision was recorded.',
    };
  }
  if (outcome.kind === 'network') {
    return {
      ok: false,
      message: 'Could not reach the agent service. No resolution decision was recorded.',
    };
  }
  return {
    ok: false,
    message: 'The agent resolution response could not be read. No resolution decision was recorded.',
  };
}
