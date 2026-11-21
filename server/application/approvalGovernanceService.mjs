/**
 * Approval Inbox governance application service (P01-T04-S4 / RN04 vertical
 * slice).
 *
 * Orchestrates a single demo approval review: runs the pure domain
 * decision, and only on an authorized outcome writes the new approval
 * status through an injected port and records one audit event through
 * another. A rejected/unauthorized review never writes status and never
 * records a successful-review audit event. No dependency on Express/HTTP
 * request objects or frontend React state.
 */
import { evaluateApprovalDecision, APPROVAL_DECISION_STATUS } from '../domain/approvalAuthorization.mjs';

/**
 * @param {object} deps
 * @param {() => string} deps.getApprovalStatus
 * @param {(next: string) => void} deps.setApprovalStatus
 * @param {(type: string, description: string, outcome?: string) => unknown} [deps.recordAudit]
 */
export function createApprovalGovernanceService({ getApprovalStatus, setApprovalStatus, recordAudit }) {
  return {
    /** @returns {string} */
    getApprovalStatus,

    /**
     * @param {import('../contracts/apiContracts.d.ts').ApprovalRequest} request
     * @returns {{ ok: true, result: import('../contracts/apiContracts.d.ts').ApprovalResponse } | { ok: false, rejection: string }}
     */
    submitApprovalReview({ role, approve }) {
      const outcome = evaluateApprovalDecision({ role, approve });
      if (!outcome.ok) {
        return { ok: false, rejection: outcome.rejection };
      }

      setApprovalStatus(outcome.approvalStatus);
      recordAudit?.(
        'APPROVAL',
        `Review decision: ${outcome.approvalStatus}`,
        outcome.approvalStatus === APPROVAL_DECISION_STATUS.REJECTED ? 'DENIED' : 'ALLOWED',
      );

      return { ok: true, result: { approvalStatus: outcome.approvalStatus } };
    },
  };
}
