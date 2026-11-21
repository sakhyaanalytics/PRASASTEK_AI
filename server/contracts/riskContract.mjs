/**
 * `/api/risk/evaluate` request contract and error catalog (P01-T04-S1 / RN04).
 *
 * Runtime validation of the inbound request shape, kept separate from the
 * domain decision rules: a malformed request never reaches the domain or
 * application layer.
 */

export const RISK_ERROR_CATALOG = Object.freeze({
  INVALID_REQUEST: Object.freeze({
    code: 'RISK_INVALID_REQUEST',
    status: 400,
    message: 'systemId is required and must be a non-empty string.',
  }),
  SYSTEM_NOT_FOUND: Object.freeze({
    code: 'RISK_SYSTEM_NOT_FOUND',
    status: 404,
    message: 'System not found',
  }),
});

/**
 * @typedef {import('./apiContracts.d.ts').RiskEvaluateRequest} RiskEvaluateRequest
 * @typedef {import('./apiContracts.d.ts').ErrorCatalogEntry} ErrorCatalogEntry
 * @typedef {{ ok: true } & RiskEvaluateRequest | { ok: false, error: ErrorCatalogEntry }} RiskRequestValidation
 */

/**
 * Validate a parsed `/api/risk/evaluate` request body.
 * @param {unknown} body
 * @returns {RiskRequestValidation}
 */
export function validateRiskEvaluateRequest(body) {
  const systemId = body && typeof body === 'object' ? /** @type {any} */ (body).systemId : undefined;
  if (typeof systemId !== 'string' || systemId.trim() === '') {
    return { ok: false, error: RISK_ERROR_CATALOG.INVALID_REQUEST };
  }
  return { ok: true, systemId };
}
