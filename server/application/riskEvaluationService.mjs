/**
 * Risk-evaluation application service (P01-T04-S1 / RN04 vertical slice).
 *
 * Orchestrates: look up system facts through an injected port, run the pure
 * domain decision, and record an audit event through an injected port. No
 * dependency on Express/HTTP request objects or frontend React state —
 * callers (the HTTP adapter) translate to/from this service's plain inputs
 * and outputs.
 */
import { evaluateRisk, RISK_DECISION } from '../domain/riskEvaluation.mjs';

export const RISK_EVALUATION_POLICY_VERSION = 'demo-v1';

/**
 * @param {object} deps
 * @param {(systemId: string) => ({ system: object, facts: import('../domain/riskEvaluation.mjs').RiskFacts } | null)} deps.getSystemRiskFacts
 * @param {(type: string, description: string, outcome?: string) => unknown} [deps.recordAudit]
 */
export function createRiskEvaluationService({ getSystemRiskFacts, recordAudit }) {
  return {
    /**
     * @param {string} systemId
     * @returns {{ ok: true, result: import('../contracts/apiContracts.d.ts').RiskEvaluateResponse } | { ok: false, errorCode: 'SYSTEM_NOT_FOUND' }}
     */
    evaluateSystemRisk(systemId) {
      const lookup = getSystemRiskFacts(systemId);
      if (!lookup) {
        return { ok: false, errorCode: 'SYSTEM_NOT_FOUND' };
      }

      const decision = evaluateRisk(lookup.facts);
      const auditOutcome = decision.decision === RISK_DECISION.BLOCKED ? 'DENIED' : 'REVIEW';
      recordAudit?.('RISK', `${systemId} evaluated: ${decision.decision}`, auditOutcome);

      return {
        ok: true,
        result: {
          systemId,
          legalGate: decision.legalGate,
          controlGate: decision.controlGate,
          authorizationGate: decision.authorizationGate,
          decision: decision.decision,
          policyVersion: RISK_EVALUATION_POLICY_VERSION,
        },
      };
    },
  };
}
