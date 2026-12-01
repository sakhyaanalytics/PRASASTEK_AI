/**
 * Risk-evaluation application service (P01-T04-S1 / RN04 vertical slice).
 *
 * Orchestrates: look up system facts through an injected port, run the pure
 * domain decision, and record an audit event through an injected port. No
 * dependency on Express/HTTP request objects or frontend React state —
 * callers (the HTTP adapter) translate to/from this service's plain inputs
 * and outputs.
 *
 * QUICKWIN-12: `evaluateSuppliedFacts` runs the SAME domain evaluator, policy version and
 * fail-closed persistence rule for a locally registered system whose facts were supplied and
 * validated by the caller (see registeredSystemAssessmentService.mjs). It never looks up, maps or
 * substitutes synthetic fixture facts.
 */
import { evaluateRisk, RISK_DECISION } from '../domain/riskEvaluation.mjs';

export const RISK_EVALUATION_POLICY_VERSION = 'demo-v1';

/**
 * @typedef {import('../domain/riskEvaluation.mjs').RiskFacts} RiskFacts
 * @typedef {import('../domain/riskEvaluation.mjs').RiskDecision} RiskDecision
 * @typedef {(input: { aiSystemId: string, decision: string, policyVersion: string }) => { eventId: string }} RecordAssessment
 * @typedef {(input: { aiSystemId: string, decision: string, policyVersion: string, gates: Omit<RiskDecision, 'decision'> }) => { eventId: string }} RecordSuppliedAssessment
 */

/**
 * @param {object} deps
 * @param {(systemId: string) => ({ system: object, facts: RiskFacts } | null)} deps.getSystemRiskFacts
 * @param {(type: string, description: string, outcome?: string, extra?: { assessmentEventId: string }) => unknown} [deps.recordAudit]
 * @param {RecordAssessment} [deps.recordAssessment]
 *   QUICKWIN-07: durable structured history port. Called before the in-memory ledger entry; if it
 *   throws, the evaluation fails closed (no success, no ledger entry).
 */
export function createRiskEvaluationService({ getSystemRiskFacts, recordAudit, recordAssessment }) {
  /**
   * The fixture path's record input is unchanged ({ aiSystemId, decision, policyVersion }); the
   * QUICKWIN-12 supplied-facts path also passes the engine's gate explanation so it can be stored.
   * @param {string} systemId @param {RiskFacts} facts @param {RecordAssessment | RecordSuppliedAssessment | undefined} record @param {boolean} withGates
   * @returns {{ ok: true, result: import('../contracts/apiContracts.d.ts').RiskEvaluateResponse } | { ok: false, errorCode: 'HISTORY_WRITE_FAILED' }}
   */
  function evaluateAndRecord(systemId, facts, record, withGates) {
    const decision = evaluateRisk(facts);
    const gates = { legalGate: decision.legalGate, controlGate: decision.controlGate, authorizationGate: decision.authorizationGate };
    let persisted = null;
    if (record) {
      try {
        const input = { aiSystemId: systemId, decision: decision.decision, policyVersion: RISK_EVALUATION_POLICY_VERSION };
        persisted = withGates ? /** @type {RecordSuppliedAssessment} */ (record)({ ...input, gates }) : /** @type {RecordAssessment} */ (record)(input);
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
  }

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
      return evaluateAndRecord(systemId, lookup.facts, recordAssessment, false);
    },

    /**
     * QUICKWIN-12: evaluate explicitly supplied facts (already validated and resolved by the caller)
     * with the unchanged domain rules, persisting through `record` (required: an assessment that
     * cannot be durably recorded is never reported as completed).
     * @param {string} systemId @param {RiskFacts} facts @param {RecordSuppliedAssessment} record
     */
    evaluateSuppliedFacts(systemId, facts, record) {
      return evaluateAndRecord(systemId, facts, record, true);
    },
  };
}
