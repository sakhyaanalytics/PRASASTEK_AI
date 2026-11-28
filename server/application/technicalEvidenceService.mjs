/**
 * QUICKWIN-06 — connected technical evidence (GitHub metadata) for one AI system.
 *
 * Provider-neutral application service: it receives a read-only metadata adapter (fixture or
 * live) through its port and never imports a provider SDK, process API or network client.
 * Output is a normalized, minimized and sanitized view. Observed technical metadata is never
 * turned into a governance decision: it does not read or change risk tiers, statuses or evidence.
 *
 * CI provenance: the repository's verified default branch is read first; the latest commit and the
 * latest workflow run are then read for that branch only, and the run's head SHA is compared with
 * the commit SHA (commitAssociation). A workflow result is never presented as verifying a commit it
 * did not run against. If the default branch cannot be verified, neither is fetched.
 */
import { isSafeBranchName } from '../contracts/technicalEvidenceContract.mjs';

export const TECHNICAL_EVIDENCE_NOTICE = 'Observed technical metadata only. A commit or a successful workflow run is not a governance approval, security attestation or compliance certification, and does not change this system’s risk tier or status.';
const SHA = /^[0-9a-f]{40}$/i;
// Deliberately matches C0/C1 control and bidi/zero-width characters so untrusted provider text is stripped of them.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
const REDACTIONS = [
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
];

/**
 * First line only, control/bidi characters removed, credential-like and e-mail values redacted,
 * length bounded. Returns null for non-strings or empty results.
 * @param {unknown} value @param {number} [max]
 * @returns {string | null}
 */
export function sanitizeText(value, max = 120) {
  if (typeof value !== 'string') return null;
  let s = value.split(/\r?\n/)[0].replace(CONTROL, '').trim();
  for (const re of REDACTIONS) s = s.replace(re, '[redacted]');
  if (!s) return null;
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/** @param {unknown} value @returns {string | null} */
export function isoOrNull(value) {
  if (typeof value !== 'string') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const IN_PROGRESS = ['queued', 'in_progress', 'waiting', 'requested', 'pending'];
/**
 * Deterministic interpretation of GitHub Actions status/conclusion. The label describes the CI
 * run only; it is never a governance outcome.
 * @param {unknown} status @param {unknown} conclusion
 */
export function interpretWorkflowRun(status, conclusion) {
  if (status !== 'completed') return IN_PROGRESS.includes(/** @type {string} */ (status)) ? 'In progress' : 'Unknown';
  if (conclusion === 'success') return 'Succeeded';
  if (conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'startup_failure') return 'Failed';
  if (conclusion === 'cancelled') return 'Cancelled';
  if (conclusion === 'skipped' || conclusion === 'neutral') return 'Skipped or neutral';
  if (conclusion === 'action_required') return 'Action required';
  return 'Unknown';
}

export const CommitAssociation = Object.freeze({ MATCH: 'MATCH', DIFFERENT_COMMIT: 'DIFFERENT_COMMIT', NOT_VERIFIABLE: 'NOT_VERIFIABLE', NO_RUN: 'NO_RUN' });

/**
 * Relationship between the latest default-branch commit and the selected workflow run.
 * Only a full, well-formed SHA equality on the verified default branch yields MATCH.
 * @param {{defaultBranch: string | null, commitSha: string | null, runRetrieved: boolean, run: {headSha?: unknown, headBranch?: unknown} | null}} input
 * @returns {{state: string, message: string}}
 */
export function assessCommitAssociation({ defaultBranch, commitSha, runRetrieved, run }) {
  const notVerifiable = (/** @type {string} */ why) => ({ state: CommitAssociation.NOT_VERIFIABLE, message: `Commit association cannot be verified: ${why}` });
  if (!defaultBranch) return notVerifiable('the default branch was not verified, so no commit or workflow run was read.');
  if (!runRetrieved) return notVerifiable('workflow run metadata was not retrieved.');
  if (!run) return { state: CommitAssociation.NO_RUN, message: `No workflow run was returned for the default branch (${defaultBranch}). No CI result is available for the latest commit.` };
  if (!commitSha) return notVerifiable('the latest default-branch commit was not retrieved.');
  if (typeof run.headSha !== 'string' || !SHA.test(run.headSha)) return notVerifiable('the workflow run did not report a valid commit SHA.');
  if (run.headBranch !== defaultBranch) return notVerifiable('the workflow run was not reported for the default branch.');
  if (run.headSha.toLowerCase() === commitSha.toLowerCase()) return { state: CommitAssociation.MATCH, message: 'The workflow run executed against the displayed latest default-branch commit. Its result describes CI only.' };
  return { state: CommitAssociation.DIFFERENT_COMMIT, message: `This workflow result does not verify the displayed latest commit: it ran against a different commit (${run.headSha.slice(0, 7).toLowerCase()}) on the default branch.` };
}

/**
 * @typedef {{status: string, data?: any, error?: string}} PortResult
 * @typedef {{getRepository: () => Promise<PortResult>, getLatestCommit: (branch: string) => Promise<PortResult>, getLatestWorkflowRun: (branch: string) => Promise<PortResult>}} MetadataPort
 * @param {{
 *   config: {mode: string, repository: string, reason?: string},
 *   adapter: MetadataPort | null,
 *   systemExists: (id: string) => boolean,
 *   associations: Readonly<Record<string, string>>,
 *   associationBasis: string,
 *   clock?: () => Date,
 * }} deps
 */
export function createTechnicalEvidenceService({ config, adapter, systemExists, associations, associationBasis, clock = () => new Date() }) {
  const configured = config.mode !== 'disabled' && adapter !== null;
  const sourceKind = config.mode === 'live' ? 'authorized-live' : config.mode === 'fixture' ? 'synthetic-fixture' : 'none';
  const sourceLabel = config.mode === 'live' ? 'Authorized live read-only GitHub metadata' : config.mode === 'fixture' ? 'Synthetic fixture (not retrieved from GitHub)' : 'No source (connector not configured)';
  /** @type {{status: string, error: string | null, lastSuccessfulFetchAt: string | null, lastFailedFetchAt: string | null}} */
  const state = { status: configured ? 'NOT_FETCHED' : 'NOT_CONFIGURED', error: configured ? null : (config.reason ?? 'GitHub connector is not configured.'), lastSuccessfulFetchAt: null, lastFailedFetchAt: null };
  /** @type {Promise<any> | null} */
  let inFlight = null;

  function getConnectorStatus() {
    return { provider: 'GitHub', mode: config.mode, configured, repository: config.repository, sourceKind, sourceLabel, ...state };
  }

  async function fetchOnce() {
    if (!adapter) throw new Error('unreachable');
    const r = await adapter.getRepository();
    /** @type {{status: string, error?: string} | null} */
    let failure = r.status !== 'CONNECTED' ? r : null;
    const defaultBranch = r.status === 'CONNECTED' && isSafeBranchName(r.data?.defaultBranch) ? /** @type {string} */ (r.data.defaultBranch) : null;
    if (r.status === 'CONNECTED' && !defaultBranch) failure = { status: 'INVALID_RESPONSE', error: 'Repository response did not include a valid default branch.' };
    // No verified default branch => no commit/run read (never fall back to an unscoped "newest anywhere").
    /** @type {PortResult} */
    const notRead = { status: 'NOT_READ' };
    const [c, w] = defaultBranch ? await Promise.all([adapter.getLatestCommit(defaultBranch), adapter.getLatestWorkflowRun(defaultBranch)]) : [notRead, notRead];
    const observedAt = clock().toISOString();
    if (!failure) failure = [c, w].find((x) => x.status !== 'CONNECTED') ?? null;

    const repository = r.status === 'CONNECTED' ? {
      fullName: sanitizeText(r.data?.fullName, 140),
      visibility: r.data?.visibility === 'private' || r.data?.visibility === 'public' ? r.data.visibility : null,
      defaultBranch,
    } : null;

    let latestCommit = null;
    if (c.status === 'CONNECTED') {
      if (typeof c.data?.sha === 'string' && SHA.test(c.data.sha)) {
        latestCommit = { sha: c.data.sha.toLowerCase(), shortSha: c.data.sha.slice(0, 7).toLowerCase(), branch: defaultBranch, committedAt: isoOrNull(c.data.committedAt), subject: sanitizeText(c.data.message) };
      } else if (!failure) {
        failure = { status: 'INVALID_RESPONSE', error: 'Commit response missing required fields.' };
      }
    }

    let latestWorkflowRun = null;
    if (w.status === 'CONNECTED') {
      const validHead = typeof w.data?.headSha === 'string' && SHA.test(w.data.headSha);
      latestWorkflowRun = w.data === null || w.data === undefined
        ? { available: false, reason: `No workflow runs are recorded for the default branch (${defaultBranch}).` }
        : {
          available: true,
          name: sanitizeText(w.data.name, 80),
          status: sanitizeText(w.data.status, 40),
          conclusion: sanitizeText(w.data.conclusion, 40),
          result: interpretWorkflowRun(w.data.status, w.data.conclusion),
          updatedAt: isoOrNull(w.data.updatedAt),
          headSha: validHead ? w.data.headSha.toLowerCase() : null,
          headShortSha: validHead ? w.data.headSha.slice(0, 7).toLowerCase() : null,
          headBranch: sanitizeText(w.data.headBranch, 100),
        };
    }
    const commitAssociation = assessCommitAssociation({
      defaultBranch,
      commitSha: latestCommit?.sha ?? null,
      runRetrieved: w.status === 'CONNECTED',
      run: w.status === 'CONNECTED' && w.data ? { headSha: w.data.headSha, headBranch: w.data.headBranch } : null,
    });

    if (failure) { state.status = failure.status; state.error = failure.error ?? 'Unable to complete the GitHub request.'; state.lastFailedFetchAt = observedAt; }
    else { state.status = 'CONNECTED'; state.error = null; state.lastSuccessfulFetchAt = observedAt; }
    return { observedAt, repository, latestCommit, latestWorkflowRun, commitAssociation };
  }

  /** Concurrent requests share one in-flight provider read (bounded provider load). */
  function fetchMetadata() {
    if (!inFlight) inFlight = fetchOnce().finally(() => { inFlight = null; });
    return inFlight;
  }

  /** @param {string} systemId */
  async function getSystemTechnicalEvidence(systemId) {
    if (!systemExists(systemId)) return { ok: false, rejection: 'UNKNOWN_SYSTEM' };
    const repo = Object.prototype.hasOwnProperty.call(associations, systemId) ? associations[systemId] : null;
    const base = { systemId, association: { state: repo ? 'associated' : 'none', repository: repo, basis: associationBasis }, notice: TECHNICAL_EVIDENCE_NOTICE };
    const empty = { observedAt: null, repository: null, latestCommit: null, latestWorkflowRun: null, commitAssociation: null };
    if (!repo || !configured) {
      return { ok: true, result: { ...base, ...empty, source: { kind: repo ? sourceKind : 'none', label: repo ? sourceLabel : 'No associated repository' }, connector: getConnectorStatus() } };
    }
    const metadata = await fetchMetadata();
    return { ok: true, result: { ...base, ...metadata, source: { kind: sourceKind, label: sourceLabel }, connector: getConnectorStatus() } };
  }

  return { getSystemTechnicalEvidence, getConnectorStatus };
}
