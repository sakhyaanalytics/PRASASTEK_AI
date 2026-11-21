/**
 * Mock-agent governance application service (P01-T04-S2 / RN04 vertical slice).
 *
 * Orchestrates proposal and resolution of a single synthetic mock refund
 * action: runs the pure domain decision, reads/writes pending state and
 * records an audit event through injected ports. No dependency on
 * Express/HTTP request objects or frontend React state. Never executes a
 * real tool — resolution always reports `executed: false`.
 */
import { evaluateMockAgentProposal, evaluateMockAgentResolution, AGENT_PROPOSAL_EFFECT, AGENT_RESOLUTION_EFFECT } from '../domain/agentAuthorization.mjs';

export const MOCK_REFUND_TOOL_NAME = 'mock_refund';

/**
 * @param {object} deps
 * @param {() => ({ decisionId: string, amount: number, tool: string, status: string } | null)} deps.getPending
 * @param {(next: object|null) => void} deps.setPending
 * @param {() => string} deps.generateDecisionId
 * @param {(type: string, description: string, outcome?: string) => unknown} [deps.recordAudit]
 */
export function createAgentGovernanceService({ getPending, setPending, generateDecisionId, recordAudit }) {
  return {
    /**
     * @param {number} amount
     * @returns {import('../contracts/apiContracts.d.ts').AgentProposeResponse}
     */
    proposeMockAction(amount) {
      const { effect, reason } = evaluateMockAgentProposal({ amount });
      const decisionId = generateDecisionId();
      /** @type {import('../contracts/apiContracts.d.ts').PendingMockAction | null} */
      const pendingRecord = effect === AGENT_PROPOSAL_EFFECT.REQUIRE_APPROVAL
        ? { decisionId, amount, tool: MOCK_REFUND_TOOL_NAME, status: 'PENDING' }
        : null;
      setPending(pendingRecord);

      const auditOutcome = effect === AGENT_PROPOSAL_EFFECT.DENY
        ? 'DENIED'
        : effect === AGENT_PROPOSAL_EFFECT.ALLOW
          ? 'ALLOWED'
          : 'REVIEW';
      recordAudit?.('AGENT', `Mock refund CAD ${amount} -> ${effect}`, auditOutcome);

      return { decisionId, effect, reason, pending: pendingRecord };
    },

    /**
     * @param {import('../contracts/apiContracts.d.ts').AgentResolveRequest} request
     * @returns {{ ok: true, result: import('../contracts/apiContracts.d.ts').AgentResolveResponse } | { ok: false, rejection: string }}
     */
    resolvePendingAction({ decisionId, role, allow }) {
      const pending = getPending();
      const outcome = evaluateMockAgentResolution({
        pendingDecisionId: pending ? pending.decisionId : null,
        submittedDecisionId: decisionId,
        role,
        allow,
      });

      if (!outcome.ok) {
        return { ok: false, rejection: outcome.rejection };
      }

      recordAudit?.('AGENT', `Mock agent action ${outcome.effect}`, outcome.effect === AGENT_RESOLUTION_EFFECT.APPROVED ? 'ALLOWED' : 'DENIED');
      setPending(null);

      return { ok: true, result: { effect: outcome.effect, executed: false, note: 'No real tool was executed' } };
    },
  };
}
