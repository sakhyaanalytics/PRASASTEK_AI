/**
 * Pure governance-approval authorization domain logic (P01-T04-S4 / RN04
 * vertical slice).
 *
 * Covers a single decision: given the client-supplied demo role and the
 * submitted approve/reject flag, is this review of the Approval Inbox item
 * authorized, and if so, does it approve or reject.
 *
 * This is simulated demo-role enforcement, not authenticated independent
 * approval: the role is a client-supplied, unauthenticated persona
 * selector, exactly as in the pre-existing inline handler it replaces. No
 * trusted identity, separation-of-duties check, model/system version
 * binding, evidence-admissibility check, or critical-control closure check
 * is implemented here or claimed by this module.
 *
 * PRASASTEK AI hard invariants enforced here:
 *   - A role other than the demo approver role can never resolve to an
 *     authorized outcome (unknown/invalid/missing => rejected, not approved).
 *   - APPROVED_DEMO is returned only when the role is authorized AND
 *     `approve` is exactly boolean `true`; any other `approve` value
 *     (including a truthy non-boolean) resolves to REJECTED, never
 *     APPROVED_DEMO.
 *   - This module has no HTTP, database, network, filesystem, cloud SDK or
 *     environment dependency, and produces no side effects.
 */

export const APPROVAL_REJECTION = Object.freeze({
  UNAUTHORIZED_ROLE: 'UNAUTHORIZED_ROLE',
});

export const APPROVAL_DECISION_STATUS = Object.freeze({
  APPROVED_DEMO: 'APPROVED_DEMO',
  REJECTED: 'REJECTED',
});

export const DEMO_APPROVER_ROLE = 'approver';

/**
 * @typedef {{ role: unknown, approve: unknown }} ApprovalReviewFacts
 * @typedef {{ ok: true, approvalStatus: 'APPROVED_DEMO'|'REJECTED' }} ApprovalReviewApproved
 * @typedef {{ ok: false, rejection: 'UNAUTHORIZED_ROLE' }} ApprovalReviewRejected
 * @typedef {ApprovalReviewApproved|ApprovalReviewRejected} ApprovalReviewOutcome
 */

/**
 * Evaluate whether a submitted Approval Inbox review is authorized under
 * the current demo-role rule, and if so, whether it approves or rejects.
 * Precedence (not aggregate scoring):
 *   1. The submitted role is not the independent demo approver role ->
 *      rejected as unauthorized (this also fails closed on a missing,
 *      non-string, or unsupported role).
 *   2. Otherwise, the outcome is APPROVED_DEMO only when `approve` is
 *      strictly `true`; anything else (including a missing or truthy
 *      non-boolean `approve`) resolves to REJECTED.
 *
 * @param {ApprovalReviewFacts} facts
 * @returns {ApprovalReviewOutcome}
 */
export function evaluateApprovalDecision(facts) {
  const role = facts?.role;
  const approve = facts?.approve;

  if (role !== DEMO_APPROVER_ROLE) {
    return { ok: false, rejection: APPROVAL_REJECTION.UNAUTHORIZED_ROLE };
  }

  return {
    ok: true,
    approvalStatus: approve === true ? APPROVAL_DECISION_STATUS.APPROVED_DEMO : APPROVAL_DECISION_STATUS.REJECTED,
  };
}
