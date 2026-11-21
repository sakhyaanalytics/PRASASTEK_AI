/**
 * In-memory pending-action store adapter (P01-T04-S2 / RN04 vertical slice).
 *
 * Single-slot synthetic demonstration state: at most one mock agent action
 * can be pending at a time, matching the pre-existing behavior where a new
 * proposal always replaces whatever was previously pending (even an
 * unresolved one). Not durable, not shared across processes, not a
 * production persistence mechanism.
 */

/**
 * @param {{ decisionId: string, amount: number, tool: string, status: string } | null} [initial]
 */
export function createInMemoryAgentPendingStore(initial = null) {
  let pending = initial;
  return {
    getPending: () => pending,
    /** @param {{ decisionId: string, amount: number, tool: string, status: string } | null} next */
    setPending: (next) => {
      pending = next;
    },
  };
}
