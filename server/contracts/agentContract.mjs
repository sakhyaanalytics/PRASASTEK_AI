/**
 * `/api/agent/propose` and `/api/agent/resolve` request contracts and error
 * catalog (P01-T04-S2 / RN04).
 *
 * Runtime validation of the inbound request shape, kept separate from the
 * domain/application decision rules: a malformed proposal amount never
 * reaches the domain layer, and a resolution rejection is translated to its
 * documented HTTP status/message here rather than inline in the route.
 */

export const AGENT_ERROR_CATALOG = Object.freeze({
  INVALID_AMOUNT: Object.freeze({
    code: 'AGENT_INVALID_AMOUNT',
    status: 400,
    message: 'Amount must be between 0 and 100000',
  }),
  NO_PENDING_ACTION: Object.freeze({
    code: 'AGENT_NO_PENDING_ACTION',
    status: 409,
    message: 'No action is pending',
  }),
  STALE_DECISION: Object.freeze({
    code: 'AGENT_STALE_DECISION',
    status: 409,
    message: 'Decision is stale',
  }),
  UNAUTHORIZED_ROLE: Object.freeze({
    code: 'AGENT_UNAUTHORIZED_ROLE',
    status: 403,
    message: 'Independent approver role is required in demo',
  }),
});

const MAX_PROPOSAL_AMOUNT = 100000;

/**
 * @typedef {import('./apiContracts.d.ts').AgentProposeRequest} AgentProposeRequest
 * @typedef {import('./apiContracts.d.ts').ErrorCatalogEntry} ErrorCatalogEntry
 * @typedef {{ ok: true } & AgentProposeRequest | { ok: false, error: ErrorCatalogEntry }} AgentProposeRequestValidation
 */

/**
 * Validate a parsed `/api/agent/propose` request body.
 * @param {unknown} body
 * @returns {AgentProposeRequestValidation}
 */
export function validateAgentProposeRequest(body) {
  const rawAmount = body && typeof body === 'object' ? /** @type {any} */ (body).amount : undefined;
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_PROPOSAL_AMOUNT) {
    return { ok: false, error: AGENT_ERROR_CATALOG.INVALID_AMOUNT };
  }
  return { ok: true, amount };
}

/**
 * Parse a `/api/agent/resolve` request body into normalized demo fields.
 * This never rejects — unresolved authorization (unauthorized role, stale
 * decision id) is enforced downstream by the domain/application layer, not
 * by request-shape validation here. Matches the pre-existing behavior where
 * any body shape is coerced rather than type-checked at this boundary.
 * @param {unknown} body
 * @returns {import('./apiContracts.d.ts').AgentResolveRequest}
 */
export function parseAgentResolveRequest(body) {
  const b = body && typeof body === 'object' ? /** @type {any} */ (body) : {};
  return {
    decisionId: String(b.decisionId || ''),
    role: String(b.role || ''),
    allow: b.allow === true,
  };
}
