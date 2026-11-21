/**
 * In-memory approval-status store adapter (P01-T04-S4 / RN04 vertical slice).
 *
 * Single synthetic demonstration status value, matching the pre-existing
 * module-level `approvalStatus` variable it replaces. Not durable, not
 * shared across processes, not a production persistence mechanism, and not
 * a signed or tamper-evident approval record.
 */

/**
 * @param {string} [initial]
 */
export function createInMemoryApprovalStatusStore(initial = 'PENDING') {
  let approvalStatus = initial;
  return {
    getApprovalStatus: () => approvalStatus,
    /** @param {string} next */
    setApprovalStatus: (next) => {
      approvalStatus = next;
    },
  };
}
