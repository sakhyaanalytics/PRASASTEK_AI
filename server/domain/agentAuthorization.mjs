/**
 * Pure mock-agent authorization domain logic (P01-T04-S2 / RN04 vertical slice).
 *
 * Covers two independent decisions:
 *   - evaluateMockAgentProposal: should a proposed mock refund amount be
 *     allowed autonomously, require human approval, or be denied outright.
 *   - evaluateMockAgentResolution: given a submitted decision id, demo role
 *     and allow/deny flag, is this resolution of the current pending action
 *     authorized.
 *
 * PRASASTEK AI hard invariants enforced here:
 *   - Amounts above the hard cap are denied outright; this cannot be
 *     overridden (precedence, not an aggregate score).
 *   - A missing/invalid/non-finite amount can never resolve to ALLOW.
 *   - A missing pending action, a mismatched (stale/replayed) decision id,
 *     or a non-approver role can never resolve to an authorized outcome
 *     (unknown/invalid => rejected, not approved).
 *   - This module never calls, names, or models a real payment, refund or
 *     transaction tool. It only ever describes a decision; it performs no
 *     action and has no HTTP, database, network, filesystem, cloud SDK or
 *     environment dependency.
 */

export const AGENT_PROPOSAL_EFFECT = Object.freeze({
  ALLOW: 'ALLOW',
  REQUIRE_APPROVAL: 'REQUIRE_APPROVAL',
  DENY: 'DENY',
});

export const AGENT_AUTONOMY_LIMITS = Object.freeze({
  AUTONOMOUS_CEILING: 100,
  HARD_CAP: 500,
  MAX_REQUEST_AMOUNT: 100000,
});

export const AGENT_RESOLUTION_REJECTION = Object.freeze({
  NO_PENDING_ACTION: 'NO_PENDING_ACTION',
  STALE_DECISION: 'STALE_DECISION',
  UNAUTHORIZED_ROLE: 'UNAUTHORIZED_ROLE',
});

export const AGENT_RESOLUTION_EFFECT = Object.freeze({
  APPROVED: 'APPROVED',
  DENIED: 'DENIED',
});

export const DEMO_APPROVER_ROLE = 'approver';

/**
 * @typedef {{ amount: number }} AgentProposalFacts
 * @typedef {{ effect: 'ALLOW'|'REQUIRE_APPROVAL'|'DENY', reason: string }} AgentProposalDecision
 */

/**
 * Evaluate a proposed mock refund amount against the demo autonomy
 * boundaries. A missing, non-numeric, non-finite or negative amount fails
 * closed to DENY — it can never resolve to ALLOW or REQUIRE_APPROVAL.
 *
 * @param {AgentProposalFacts} facts
 * @returns {AgentProposalDecision}
 */
export function evaluateMockAgentProposal(facts) {
  const amount = facts?.amount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
    return { effect: AGENT_PROPOSAL_EFFECT.DENY, reason: 'Amount fact is missing or invalid' };
  }
  if (amount > AGENT_AUTONOMY_LIMITS.HARD_CAP) {
    return { effect: AGENT_PROPOSAL_EFFECT.DENY, reason: 'Over CAD 500 hard limit' };
  }
  if (amount > AGENT_AUTONOMY_LIMITS.AUTONOMOUS_CEILING) {
    return { effect: AGENT_PROPOSAL_EFFECT.REQUIRE_APPROVAL, reason: 'Human approval required above CAD 100' };
  }
  return { effect: AGENT_PROPOSAL_EFFECT.ALLOW, reason: 'Within demo autonomy boundary' };
}

/**
 * @typedef {{
 *   pendingDecisionId: string|null,
 *   submittedDecisionId: string,
 *   role: string,
 *   allow: boolean,
 * }} AgentResolutionFacts
 * @typedef {{ ok: true, effect: 'APPROVED'|'DENIED' }} AgentResolutionApproved
 * @typedef {{ ok: false, rejection: 'NO_PENDING_ACTION'|'STALE_DECISION'|'UNAUTHORIZED_ROLE' }} AgentResolutionRejected
 * @typedef {AgentResolutionApproved|AgentResolutionRejected} AgentResolutionOutcome
 */

/**
 * Evaluate whether a submitted resolution of the current pending mock
 * action is authorized. Precedence (not aggregate scoring):
 *   1. No pending action at all -> rejected (nothing to resolve).
 *   2. The submitted decision id does not match the current pending
 *      action -> rejected as stale (also rejects any replay after a prior
 *      resolution already cleared the pending action).
 *   3. The submitted role is not the independent demo approver role ->
 *      rejected as unauthorized.
 *   4. Otherwise, the outcome is APPROVED only when `allow` is strictly
 *      `true`; anything else resolves to DENIED.
 *
 * @param {AgentResolutionFacts} facts
 * @returns {AgentResolutionOutcome}
 */
export function evaluateMockAgentResolution(facts) {
  const pendingDecisionId = facts?.pendingDecisionId ?? null;
  const submittedDecisionId = facts?.submittedDecisionId;
  const role = facts?.role;
  const allow = facts?.allow;

  if (pendingDecisionId === null) {
    return { ok: false, rejection: AGENT_RESOLUTION_REJECTION.NO_PENDING_ACTION };
  }
  if (submittedDecisionId !== pendingDecisionId) {
    return { ok: false, rejection: AGENT_RESOLUTION_REJECTION.STALE_DECISION };
  }
  if (role !== DEMO_APPROVER_ROLE) {
    return { ok: false, rejection: AGENT_RESOLUTION_REJECTION.UNAUTHORIZED_ROLE };
  }
  return { ok: true, effect: allow === true ? AGENT_RESOLUTION_EFFECT.APPROVED : AGENT_RESOLUTION_EFFECT.DENIED };
}
