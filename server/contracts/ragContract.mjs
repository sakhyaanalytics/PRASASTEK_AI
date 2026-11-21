/**
 * `/api/rag/query` request contract and error catalog (P01-T04-S3 / RN04).
 *
 * Runtime validation/normalization of the inbound request shape, kept
 * separate from the domain/application decision rules. Preserved exactly
 * from the pre-extraction inline implementation, including its coercion
 * quirks:
 *   - `query`/`role` are coerced with `String(value || '')`/`String(value
 *     || 'grc')`, so a non-string query (number, boolean, array, object) is
 *     stringified rather than rejected outright.
 *   - `query` is truncated to 600 characters before the empty/whitespace
 *     check and before restricted-keyword detection, so a restricted term
 *     appearing only past character 600 is never seen.
 *   - A request body that is the JSON literal `null` is NOT guarded against
 *     here (intentionally, to preserve the pre-extraction behavior): reading
 *     `body.query` on `null` throws, which propagates out of this function
 *     and is caught by the existing top-level HTTP error handler in
 *     `server/index.mjs`, resulting in `400 { error: 'Invalid request
 *     body' }` — a different message than the `RAG_INVALID_REQUEST` catalog
 *     entry below, which only covers an empty/whitespace query derived from
 *     a non-null body.
 */

const MAX_QUERY_LENGTH = 600;
const DEFAULT_ROLE = 'grc';

export const RAG_ERROR_CATALOG = Object.freeze({
  INVALID_REQUEST: Object.freeze({
    code: 'RAG_INVALID_REQUEST',
    status: 400,
    message: 'Query required',
  }),
});

/**
 * @typedef {import('./apiContracts.d.ts').RagQueryRequest} RagQueryRequest
 * @typedef {import('./apiContracts.d.ts').ErrorCatalogEntry} ErrorCatalogEntry
 * @typedef {{ ok: true } & RagQueryRequest | { ok: false, error: ErrorCatalogEntry }} RagRequestValidation
 */

/**
 * Validate and normalize a parsed `/api/rag/query` request body.
 * @param {any} body
 * @returns {RagRequestValidation}
 */
export function validateRagQueryRequest(body) {
  const query = String(body.query || '').slice(0, MAX_QUERY_LENGTH);
  const role = String(body.role || DEFAULT_ROLE);
  if (!query.trim()) {
    return { ok: false, error: RAG_ERROR_CATALOG.INVALID_REQUEST };
  }
  return { ok: true, query, role };
}
