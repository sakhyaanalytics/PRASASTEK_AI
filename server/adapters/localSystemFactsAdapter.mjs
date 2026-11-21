/**
 * Local synthetic fixture adapter (P01-T04-S1 / RN04 vertical slice).
 *
 * Translates a registered demo system id into the explicit RiskFacts the
 * domain evaluator consumes. All system-specific synthetic identifiers
 * (AI-001/AI-002/AI-003) live here, not in the domain rules, so the domain
 * module stays generic and reusable against a future real facts source.
 *
 * A registered system with no explicit fixture mapping fails closed to
 * fully UNKNOWN facts rather than guessing — never silently approved.
 *
 * Do not infer production policy behavior from these synthetic identifiers:
 * this is a local demo fixture, not a real legal/control/authorization
 * source of record.
 */
import { systems } from '../data.mjs';
import { LEGAL_APPLICABILITY, CONTROL_STATUS, AUTHORIZATION_STATUS } from '../domain/riskEvaluation.mjs';

const UNKNOWN_FACTS = Object.freeze({
  legalApplicability: LEGAL_APPLICABILITY.UNKNOWN,
  controlStatus: CONTROL_STATUS.UNKNOWN,
  authorizationStatus: AUTHORIZATION_STATUS.UNKNOWN,
});

const SYNTHETIC_FIXTURE_FACTS = Object.freeze({
  'AI-001': Object.freeze({
    legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
    controlStatus: CONTROL_STATUS.PASSED,
    authorizationStatus: AUTHORIZATION_STATUS.AUTHORIZED,
  }),
  'AI-002': Object.freeze({
    legalApplicability: LEGAL_APPLICABILITY.PERMITTED,
    controlStatus: CONTROL_STATUS.DEFICIENT,
    authorizationStatus: AUTHORIZATION_STATUS.NOT_AUTHORIZED,
  }),
  'AI-003': Object.freeze({
    legalApplicability: LEGAL_APPLICABILITY.PROHIBITED,
    controlStatus: CONTROL_STATUS.UNKNOWN,
    authorizationStatus: AUTHORIZATION_STATUS.UNKNOWN,
  }),
});

/**
 * Look up a registered system and its synthetic risk facts.
 * @param {string} systemId
 * @returns {{ system: object, facts: import('../domain/riskEvaluation.mjs').RiskFacts } | null}
 */
export function getSystemRiskFacts(systemId) {
  const system = systems.find((s) => s.id === systemId);
  if (!system) return null;
  const facts = SYNTHETIC_FIXTURE_FACTS[systemId] ?? UNKNOWN_FACTS;
  return { system, facts };
}
