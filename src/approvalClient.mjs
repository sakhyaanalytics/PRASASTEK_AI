/**
 * Validation and classification helpers for the `/approval` governance endpoint.
 *
 * PRASASTEK AI hard invariant: a governance approval must never be reported
 * as APPROVED_DEMO unless a structurally valid status was actually returned
 * by the backend. Network failures, HTTP rejections (401/403/409/etc.),
 * malformed JSON and unexpected response shapes must surface as explicit
 * failures and must never be collapsed into a fabricated approval derived
 * from the clicked button or the selected persona.
 */

/**
 * Structural runtime check that `value` is a well-formed `/approval` response.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isApprovalResponse(value) {
  if (typeof value !== 'object' || value === null) return false;
  const v = value;
  return v.approvalStatus === 'APPROVED_DEMO' || v.approvalStatus === 'REJECTED';
}

/**
 * Classify an `apiRequest('/approval')` outcome into either a structurally
 * valid approval status or an explicit, fail-closed failure. Never derives
 * APPROVED_DEMO from the approve flag that was submitted; the status is
 * taken only from a validated backend response.
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./approvalClient.d.mts').ApprovalOutcome}
 */
export function classifyApprovalOutcome(outcome) {
  if (outcome.kind === 'success' && isApprovalResponse(outcome.data)) {
    return { ok: true, result: outcome.data };
  }
  if (outcome.kind === 'success') {
    return {
      ok: false,
      message: 'The approval service returned an unexpected response. No approval decision was recorded.',
    };
  }
  if (outcome.kind === 'http') {
    return {
      ok: false,
      message: 'The approval request was rejected. No approval decision was recorded.',
    };
  }
  if (outcome.kind === 'network') {
    return {
      ok: false,
      message: 'Could not reach the approval service. No approval decision was recorded.',
    };
  }
  return {
    ok: false,
    message: 'The approval response could not be read. No approval decision was recorded.',
  };
}
