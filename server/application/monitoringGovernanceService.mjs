/**
 * Monitoring governance application service (P01-T04-S5 / RN04 vertical
 * slice).
 *
 * Orchestrates the existing synthetic monitoring trigger: runs the pure
 * domain decision, and on success writes the new alert state through an
 * injected port and records one audit event through another, then returns
 * the existing response contract. No dependency on Express/HTTP request
 * objects or frontend React state. A thrown error from either injected port
 * propagates rather than being swallowed into a fabricated success.
 *
 * Preserves the pre-existing operation order exactly: alert state is set
 * before the audit event is recorded (matching the pre-extraction
 * `alertRaised=true; log(...)` sequence). This means the same partial-state
 * risk already documented for the Approval Inbox slice (P01-T04-S4) applies
 * here too: if `recordAudit` throws after `setAlertRaised` already
 * succeeded, the alert state has changed with no corresponding audit event.
 * This slice does not introduce new transactional semantics to resolve that;
 * see BUILD_CHECKPOINT.md / GAP_REGISTER.md for the carried-forward finding.
 */
import { evaluateMonitoringTrigger } from '../domain/monitoringAuthorization.mjs';

/**
 * @param {object} deps
 * @param {() => boolean} deps.getAlertRaised
 * @param {(next: boolean) => void} deps.setAlertRaised
 * @param {(type: string, description: string, outcome?: string) => unknown} [deps.recordAudit]
 */
export function createMonitoringGovernanceService({ getAlertRaised, setAlertRaised, recordAudit }) {
  return {
    /** @returns {boolean} */
    getAlertRaised,

    /**
     * @returns {import('../contracts/apiContracts.d.ts').MonitorTriggerResponse}
     */
    triggerMonitoringReview() {
      const decision = evaluateMonitoringTrigger({ triggerRequested: true });
      if (!decision.ok) {
        throw new Error(`Monitoring trigger rejected: ${decision.rejection}`);
      }

      setAlertRaised(true);
      recordAudit?.('MONITOR', 'Material model/configuration change detected', 'REVIEW');

      return { alertRaised: decision.alertRaised, description: decision.description };
    },
  };
}
