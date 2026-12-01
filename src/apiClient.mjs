/**
 * Framework-independent API request helper.
 *
 * PRASASTEK AI hard invariant: API errors must never be collapsed into a
 * fabricated successful outcome. Every call to `apiRequest` resolves (never
 * rejects) to a structured, discriminated outcome so callers can distinguish:
 *   - a successful HTTP response            -> { ok: true,  kind: 'success', ... }
 *   - a network/unavailable failure         -> { ok: false, kind: 'network', ... }
 *   - an HTTP rejection (status preserved)   -> { ok: false, kind: 'http', ... }
 *   - an invalid JSON / parse failure        -> { ok: false, kind: 'parse', ... }
 *
 * URL construction, HTTP method selection, headers and JSON body format are
 * preserved from the existing `api()` helper in src/App.tsx.
 *
 * @typedef {{ ok: true, kind: 'success', status: number, data: any }} ApiSuccessOutcome
 * @typedef {{ ok: false, kind: 'network', error: string }} ApiNetworkFailure
 * @typedef {{ ok: false, kind: 'http', status: number, data: any }} ApiHttpFailure
 * @typedef {{ ok: false, kind: 'parse', status: number, error: string }} ApiParseFailure
 * @typedef {ApiSuccessOutcome | ApiNetworkFailure | ApiHttpFailure | ApiParseFailure} ApiOutcome
 */

/**
 * Perform an API request and return a structured outcome.
 *
 * Request shape (URL, method, headers, body) is identical to the existing
 * `api()` helper: GET with no payload, POST with a JSON-stringified payload,
 * against `(import.meta.env.VITE_API_BASE || '') + '/api' + path`.
 *
 * @param {string} path
 * @param {object} [payload]
 * @param {object} [deps]
 * @param {typeof fetch} [deps.fetch] Injected fetch implementation (defaults to global `fetch`).
 * @param {string} [deps.apiBaseUrl] Injected API base URL (defaults to `import.meta.env.VITE_API_BASE`).
 * @param {'PATCH'} [deps.method] QUICKWIN-13: send the JSON payload with PATCH instead of POST (payload required).
 * @returns {Promise<ApiOutcome>}
 */
export async function apiRequest(path, payload, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const apiBaseUrl = deps.apiBaseUrl ?? (import.meta.env?.VITE_API_BASE || '');
  const url = apiBaseUrl + '/api' + path;
  const method = payload ? (deps.method === 'PATCH' ? 'PATCH' : 'POST') : 'GET';

  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
    });
  } catch (error) {
    return {
      ok: false,
      kind: 'network',
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const status = response.status;

  if (!response.ok) {
    // Preserve the backend rejection (401/403/409/etc.) rather than
    // discarding it. Attempt to parse a JSON body for diagnostic detail,
    // but never let a parse failure here mask the HTTP rejection itself.
    let data = null;
    try {
      data = await response.json();
    } catch {
      // leave data as null; the HTTP rejection itself is still returned below
    }
    return { ok: false, kind: 'http', status, data };
  }

  try {
    const data = await response.json();
    return { ok: true, kind: 'success', status, data };
  } catch (error) {
    return {
      ok: false,
      kind: 'parse',
      status,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
