/**
 * QUICKWIN-06 — `/api/technical-evidence/github` request contract.
 * GET only. The single query parameter `systemId` is validated before any lookup; it never
 * reaches a provider call (the repository comes from server configuration, not the request).
 */

export const TECHNICAL_EVIDENCE_ERROR_CATALOG = Object.freeze({
  INVALID_SYSTEM_ID: Object.freeze({ status: 400, message: 'A valid systemId query parameter is required.' }),
  UNKNOWN_SYSTEM: Object.freeze({ status: 404, message: 'Unknown AI system.' }),
  LIVE_RESTRICTED: Object.freeze({ status: 403, message: 'Live GitHub metadata is restricted to local loopback access.' }),
});

const SYSTEM_ID = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * @param {URLSearchParams} params
 * @returns {{ok: true, systemId: string} | {ok: false, error: {status: number, message: string}}}
 */
export function validateTechnicalEvidenceQuery(params) {
  const values = params.getAll('systemId');
  if (values.length !== 1 || !SYSTEM_ID.test(values[0])) return { ok: false, error: TECHNICAL_EVIDENCE_ERROR_CATALOG.INVALID_SYSTEM_ID };
  return { ok: true, systemId: values[0] };
}

/**
 * Conservative git branch-name check for a provider-reported default branch. Rejects anything that
 * could alter a request path or query (whitespace, `?`, `&`, `#`, `%`, `..`, leading `-` or `/`).
 * Shared by the live adapter (argument construction) and the service (provenance checks).
 * @param {unknown} value
 */
export function isSafeBranchName(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._/-]{1,100}$/.test(value)
    && !value.startsWith('-') && !value.startsWith('/') && !value.endsWith('/') && !value.endsWith('.')
    && !value.includes('..') && !value.includes('//') && !value.endsWith('.lock');
}
