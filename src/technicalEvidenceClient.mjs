/**
 * QUICKWIN-06 — client-side validation for GET /api/technical-evidence/github and
 * /api/technical-evidence/github/status. A response is used only when structurally valid;
 * anything else becomes an explicit failure message (never substituted data).
 */

const STATUS_TEXT = {
  CONNECTED: 'Connected', NOT_FETCHED: 'Not yet fetched', NOT_CONFIGURED: 'Not configured', TIMEOUT: 'Timed out', ACCESS_DENIED: 'Access denied',
  NOT_FOUND: 'Not found', RATE_LIMITED: 'Rate limited', INVALID_RESPONSE: 'Invalid provider response', CONNECTION_ERROR: 'Unavailable',
};
/** Human-readable connector status; unrecognized values are 'Unknown', never a success. @param {string} s */
export const connectorStatusText = (s) => (Object.prototype.hasOwnProperty.call(STATUS_TEXT, s) ? STATUS_TEXT[s] : 'Unknown');

const str = (v) => typeof v === 'string';
const strOrNull = (v) => v === null || typeof v === 'string';

/** @param {unknown} c */
export function isConnectorStatus(c) {
  return !!c && typeof c === 'object'
    && c.provider === 'GitHub' && ['fixture', 'live', 'disabled'].includes(c.mode) && typeof c.configured === 'boolean'
    && str(c.repository) && str(c.status) && strOrNull(c.error)
    && strOrNull(c.lastSuccessfulFetchAt) && strOrNull(c.lastFailedFetchAt)
    && ['synthetic-fixture', 'authorized-live', 'none'].includes(c.sourceKind) && str(c.sourceLabel);
}

function isRun(w) {
  if (w === null) return true;
  if (!w || typeof w !== 'object' || typeof w.available !== 'boolean') return false;
  if (!w.available) return str(w.reason);
  return strOrNull(w.name) && strOrNull(w.status) && strOrNull(w.conclusion) && str(w.result) && strOrNull(w.updatedAt)
    && strOrNull(w.headSha) && strOrNull(w.headShortSha) && strOrNull(w.headBranch);
}

/** Commit-to-workflow association states (server: assessCommitAssociation). */
export const COMMIT_ASSOCIATION_STATES = Object.freeze(['MATCH', 'DIFFERENT_COMMIT', 'NOT_VERIFIABLE', 'NO_RUN']);
const isAssociation = (x) => x === null || (!!x && typeof x === 'object' && COMMIT_ASSOCIATION_STATES.includes(x.state) && str(x.message));

/** @param {unknown} v */
export function isTechnicalEvidenceResponse(v) {
  if (!v || typeof v !== 'object') return false;
  const a = v.association, r = v.repository, c = v.latestCommit, s = v.source;
  return str(v.systemId)
    && !!a && ['associated', 'none'].includes(a.state) && strOrNull(a.repository) && str(a.basis)
    && str(v.notice) && strOrNull(v.observedAt)
    && (r === null || (!!r && typeof r === 'object' && strOrNull(r.fullName) && strOrNull(r.visibility) && strOrNull(r.defaultBranch)))
    && (c === null || (!!c && typeof c === 'object' && str(c.sha) && str(c.shortSha) && strOrNull(c.branch) && strOrNull(c.committedAt) && strOrNull(c.subject)))
    && isRun(v.latestWorkflowRun) && isAssociation(v.commitAssociation)
    && !!s && ['synthetic-fixture', 'authorized-live', 'none'].includes(s.kind) && str(s.label)
    && isConnectorStatus(v.connector);
}

function failureMessage(outcome) {
  if (outcome.kind === 'network') return 'The application API could not be reached.';
  if (outcome.kind === 'http' && outcome.status === 404) return 'This AI system is not known to the application API.';
  if (outcome.kind === 'http' && outcome.status === 403) return 'Access to connected technical evidence was refused.';
  if (outcome.kind === 'http') return `The application API rejected the request (HTTP ${outcome.status}).`;
  if (outcome.kind === 'parse') return 'The application API returned a response that could not be read.';
  return 'The application API returned technical evidence in an unexpected shape, so it was not shown.';
}

/** @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome */
export function classifyTechnicalEvidenceOutcome(outcome) {
  if (outcome.kind === 'success' && isTechnicalEvidenceResponse(outcome.data)) return { ok: true, result: outcome.data };
  return { ok: false, message: failureMessage(outcome) };
}

/** @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome */
export function classifyConnectorStatusOutcome(outcome) {
  if (outcome.kind === 'success' && isConnectorStatus(outcome.data)) return { ok: true, result: outcome.data };
  return { ok: false, message: failureMessage(outcome) };
}
