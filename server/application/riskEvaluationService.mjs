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
 * @param {(type: string, description: string, outcome?: string, extra?: { assessmentEventId: string }) => unknown} [deps.recordAudit]
 * @param {(input: { aiSystemId: string, decision: string, policyVersion: string }) => { eventId: string }} [deps.recordAssessment]
 *   QUICKWIN-07: durable structured history port. Called before the in-memory ledger entry; if it
 *   throws, the evaluation fails closed (no success, no ledger entry).
 */
export function createRiskEvaluationService({ getSystemRiskFacts, recordAudit, recordAssessment }) {
  return {
    /**
     * @param {string} systemId
     * @returns {{ ok: true, result: import('../contracts/apiContracts.d.ts').RiskEvaluateResponse } | { ok: false, errorCode: 'SYSTEM_NOT_FOUND' | 'HISTORY_WRITE_FAILED' }}
     */
    evaluateSystemRisk(systemId) {
      const lookup = getSystemRiskFacts(systemId);
      if (!lookup) {
        return { ok: false, errorCode: 'SYSTEM_NOT_FOUND' };
      }

      const decision = evaluateRisk(lookup.facts);
      let persisted = null;
      if (recordAssessment) {
        try {
          persisted = recordAssessment({ aiSystemId: systemId, decision: decision.decision, policyVersion: RISK_EVALUATION_POLICY_VERSION });
        } catch {
          return { ok: false, errorCode: 'HISTORY_WRITE_FAILED' };
        }
      }
      const auditOutcome = decision.decision === RISK_DECISION.BLOCKED ? 'DENIED' : 'REVIEW';
      if (persisted) recordAudit?.('RISK', `${systemId} evaluated: ${decision.decision}`, auditOutcome, { assessmentEventId: persisted.eventId });
      else recordAudit?.('RISK', `${systemId} evaluated: ${decision.decision}`, auditOutcome);

      return {
        ok: true,
        result: {
          systemId,
          legalGate: decision.legalGate,
          controlGate: decision.controlGate,
          authorizationGate: decision.authorizationGate,
          decision: decision.decision,
          policyVersion: RISK_EVALUATION_POLICY_VERSION,
          // QUICKWIN-07: additive field; present only when a durable history record was written.
          ...(persisted ? { assessmentEventId: persisted.eventId } : {}),
        },
      };
    },
  };
}
