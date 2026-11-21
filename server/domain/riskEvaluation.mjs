/**
 * Pure risk-evaluation domain logic (P01-T04-S1 / RN04 vertical slice).
 *
 * PRASASTEK AI hard invariants enforced here:
 *   - A prohibited legal applicability is BLOCKED and cannot be overridden by
 *     passing controls or an existing authorization (precedence, not an
 *     aggregate score).
 *   - A critical-control deficiency can never resolve to an approval.
 *   - Missing/unknown legal applicability, control status or authorization
 *     status can never resolve to an approval (unknown => HOLD/REVIEW).
 *
 * No HTTP, database, network, filesystem or environment dependency. No
 * AWS/Snowflake/LLM imports. Deterministic: same facts in, same decision out.
 */

export const LEGAL_APPLICABILITY = Object.freeze({
  PROHIBITED: 'PROHIBITED',
  PERMITTED: 'PERMITTED',
  UNKNOWN: 'UNKNOWN',
});

export const CONTROL_STATUS = Object.freeze({
  PASSED: 'PASSED',
  DEFICIENT: 'DEFICIENT',
  UNKNOWN: 'UNKNOWN',
});

export const AUTHORIZATION_STATUS = Object.freeze({
  AUTHORIZED: 'AUTHORIZED',
  NOT_AUTHORIZED: 'NOT_AUTHORIZED',
  UNKNOWN: 'UNKNOWN',
});

export const RISK_DECISION = Object.freeze({
  BLOCKED: 'BLOCKED',
  REVIEW_REQUIRED: 'REVIEW_REQUIRED',
  ELIGIBLE_FOR_APPROVAL: 'ELIGIBLE_FOR_APPROVAL',
});

/**
 * @typedef {{
 *   legalApplicability: 'PROHIBITED'|'PERMITTED'|'UNKNOWN',
 *   controlStatus: 'PASSED'|'DEFICIENT'|'UNKNOWN',
 *   authorizationStatus: 'AUTHORIZED'|'NOT_AUTHORIZED'|'UNKNOWN',
 * }} RiskFacts
 *
 * @typedef {{
 *   decision: 'BLOCKED'|'REVIEW_REQUIRED'|'ELIGIBLE_FOR_APPROVAL',
 *   legalGate: 'REQUIRES_LEGAL_REVIEW'|'CLEARED_FOR_DEMO',
 *   controlGate: 'BLOCKED'|'OPEN_FINDINGS'|'UNKNOWN_FINDINGS'|'PASSED',
 *   authorizationGate: 'APPROVED_DEMO'|'NOT_AUTHORIZED',
 * }} RiskDecision
 */

/**
 * Evaluate the three independent governance gates (legal applicability,
 * critical control status, deployment authorization) against a set of
 * explicit input facts and return a deterministic decision.
 *
 * Gate precedence (not aggregate scoring):
 *   1. A prohibited legal applicability blocks outright, regardless of
 *      control or authorization status.
 *   2. Otherwise, approval requires legal applicability to be permitted
 *      AND critical controls to have passed AND authorization to be
 *      granted. Any unknown or failing fact among these falls back to
 *      review-required rather than approval.
 *
 * @param {RiskFacts} facts
 * @returns {RiskDecision}
 */
export function evaluateRisk(facts) {
  const legalApplicability = facts?.legalApplicability;
  const controlStatus = facts?.controlStatus;
  const authorizationStatus = facts?.authorizationStatus;

  if (legalApplicability === LEGAL_APPLICABILITY.PROHIBITED) {
    return {
      decision: RISK_DECISION.BLOCKED,
      legalGate: 'REQUIRES_LEGAL_REVIEW',
      controlGate: 'BLOCKED',
      authorizationGate: 'NOT_AUTHORIZED',
    };
  }

  const legalCleared = legalApplicability === LEGAL_APPLICABILITY.PERMITTED;
  const controlsPassed = controlStatus === CONTROL_STATUS.PASSED;
  const isAuthorized = authorizationStatus === AUTHORIZATION_STATUS.AUTHORIZED;

  const controlGate = controlStatus === CONTROL_STATUS.DEFICIENT
    ? 'OPEN_FINDINGS'
    : controlStatus === CONTROL_STATUS.PASSED
      ? 'PASSED'
      : 'UNKNOWN_FINDINGS';

  if (legalCleared && controlsPassed && isAuthorized) {
    return {
      decision: RISK_DECISION.ELIGIBLE_FOR_APPROVAL,
      legalGate: 'CLEARED_FOR_DEMO',
      controlGate: 'PASSED',
      authorizationGate: 'APPROVED_DEMO',
    };
  }

  return {
    decision: RISK_DECISION.REVIEW_REQUIRED,
    legalGate: legalCleared ? 'CLEARED_FOR_DEMO' : 'REQUIRES_LEGAL_REVIEW',
    controlGate,
    authorizationGate: isAuthorized ? 'APPROVED_DEMO' : 'NOT_AUTHORIZED',
  };
}
