/**
 * `/api/approval` request parsing and error catalog (P01-T04-S4 / RN04).
 *
 * Deliberately does not guard against a `null` request body, preserving the
 * pre-existing pre-extraction behavior: a literal JSON `null` body throws
 * when a field is read off it, and is caught by the existing top-level HTTP
 * handler in `server/index.mjs`, producing the same `400 "Invalid request
 * body"` as before this extraction (same pattern as `ragContract.mjs` from
 * P01-T04-S3). Any other body shape (object, array, string, number,
 * boolean) is read without coercion, matching the pre-existing strict
 * `=== 'approver'` / `=== true` comparisons in the inline handler this
 * replaces.
 */

export const APPROVAL_ERROR_CATALOG = Object.freeze({
  UNAUTHORIZED_ROLE: Object.freeze({
    code: 'APPROVAL_UNAUTHORIZED_ROLE',
    status: 403,
    message: 'Independent approver role required',
  }),
});

/**
 * Parse a `/api/approval` request body into the raw demo review fields.
 * This never rejects at the parsing stage — unauthorized review (wrong or
 * missing role) is enforced downstream by the domain/application layer, not
 * by request-shape validation here.
 * @param {any} body
 * @returns {import('./apiContracts.d.ts').ApprovalRequest}
 */
export function parseApprovalRequest(body) {
  return { role: body.role, approve: body.approve };
}
