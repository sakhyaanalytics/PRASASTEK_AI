/**
 * QUICKWIN-06 — read-only GitHub metadata adapter (live mode), adapted from EXT-01
 * (experiments/ext01-github-readonly/adapter/githubReadOnlyAdapter.mjs @ 47cdbf5).
 *
 * Changes from EXT-01: the workflow *list* call was dropped (not needed); commit and run requests
 * are bounded to one item; author/committer identities, URLs and bodies are never extracted; every
 * argv array is verified read-only by assertReadOnlyGhArgs.
 *
 * CI provenance: the latest commit and the workflow run are both read from the repository's
 * verified default branch (taken from getRepository, validated by isSafeBranchName). The run lookup
 * is never "newest run across all branches".
 *
 * Port contract (shared with fixtureGithubAdapter.mjs): each method resolves (never rejects) to
 *   {status: 'CONNECTED', data} | {status: <failure status>, error: <sanitized message>}
 */
import { APPROVED_REPOSITORY } from './githubEvidenceConfig.mjs';
import { isSafeBranchName } from '../contracts/technicalEvidenceContract.mjs';

export { isSafeBranchName };

export const ConnectionStatus = Object.freeze({
  CONNECTED: 'CONNECTED',
  ACCESS_DENIED: 'ACCESS_DENIED',
  NOT_FOUND: 'NOT_FOUND',
  RATE_LIMITED: 'RATE_LIMITED',
  TIMEOUT: 'TIMEOUT',
  INVALID_RESPONSE: 'INVALID_RESPONSE',
  CONNECTION_ERROR: 'CONNECTION_ERROR',
});

/** Fixed GET-only `gh api` argument array for the single approved repository. */
export const GH_API_ARGS = Object.freeze({
  repository: Object.freeze(['api', `repos/${APPROVED_REPOSITORY}`]),
});

/** @param {string} branch */
function requireBranch(branch) {
  if (!isSafeBranchName(branch)) throw new Error('Unsafe branch name refused');
  return encodeURIComponent(branch);
}
/** Latest commit ON the given (default) branch. @param {string} branch */
export const latestCommitArgs = (branch) => Object.freeze(['api', `repos/${APPROVED_REPOSITORY}/commits?sha=${requireBranch(branch)}&per_page=1`]);
/** Latest workflow run restricted to the given (default) branch. @param {string} branch */
export const latestWorkflowRunArgs = (branch) => Object.freeze(['api', `repos/${APPROVED_REPOSITORY}/actions/runs?branch=${requireBranch(branch)}&per_page=1`]);

const WRITE_FLAGS = /^(-X|--method|-f|-F|--field|--raw-field|--input|-H|--header)$/;
const PATH_CHARS = /^[A-Za-z0-9._/?=&%-]+$/;
/**
 * Throws unless args is a plain `gh api <path>` GET for the approved repository.
 * @param {unknown} args
 */
export function assertReadOnlyGhArgs(args) {
  if (!Array.isArray(args) || args.length !== 2 || args[0] !== 'api') throw new Error('Non read-only gh invocation refused');
  if (args.some((a) => typeof a !== 'string' || WRITE_FLAGS.test(a))) throw new Error('Non read-only gh invocation refused');
  const path = String(args[1]), prefix = `repos/${APPROVED_REPOSITORY}`;
  if (!(path === prefix || path.startsWith(prefix + '/') || path.startsWith(prefix + '?')) || !PATH_CHARS.test(path) || path.includes('..')) throw new Error('Non-approved repository refused');
}

/**
 * Classify a rejected executor call without surfacing raw stderr/stdout.
 * @param {any} err
 */
export function classifyFailure(err) {
  if (err && err.timedOut) return { status: ConnectionStatus.TIMEOUT, error: 'GitHub request timed out.' };
  if (err && err.spawnError) return { status: ConnectionStatus.CONNECTION_ERROR, error: 'Unable to reach the GitHub CLI.' };
  const stderr = typeof err?.stderr === 'string' ? err.stderr : '';
  if (/rate limit/i.test(stderr)) return { status: ConnectionStatus.RATE_LIMITED, error: 'GitHub API rate limit exceeded.' };
  if (/HTTP 404/.test(stderr) || /not found/i.test(stderr)) return { status: ConnectionStatus.NOT_FOUND, error: 'Repository or resource not found.' };
  if (/HTTP 40[13]/.test(stderr) || /bad credentials|forbidden/i.test(stderr)) return { status: ConnectionStatus.ACCESS_DENIED, error: 'GitHub denied access to this resource.' };
  return { status: ConnectionStatus.CONNECTION_ERROR, error: 'Unable to complete the GitHub request.' };
}

/** @typedef {(args: readonly string[]) => Promise<{stdout: string}>} GhExecutor */
/** @param {GhExecutor} executeGhCommand @param {readonly string[]} args @returns {Promise<{status: string, data?: any, error?: string}>} */
async function call(executeGhCommand, args) {
  assertReadOnlyGhArgs(args);
  let result;
  try { result = await executeGhCommand(args); } catch (err) { return classifyFailure(err); }
  try { return { status: ConnectionStatus.CONNECTED, data: JSON.parse(result.stdout) }; }
  catch { return { status: ConnectionStatus.INVALID_RESPONSE, error: 'GitHub returned a response that could not be parsed.' }; }
}
/** @param {string} what */
const invalid = (what) => ({ status: ConnectionStatus.INVALID_RESPONSE, error: `${what} response missing required fields.` });

/** @param {{executeGhCommand: (args: readonly string[]) => Promise<{stdout: string}>}} deps */
export function createGithubReadOnlyAdapter({ executeGhCommand }) {
  return {
    async getRepository() {
      const r = await call(executeGhCommand, GH_API_ARGS.repository);
      if (r.status !== ConnectionStatus.CONNECTED) return r;
      const { full_name: fullName, private: isPrivate, default_branch: defaultBranch } = r.data ?? {};
      if (typeof fullName !== 'string' || typeof isPrivate !== 'boolean' || typeof defaultBranch !== 'string') return invalid('Repository');
      if (fullName.toLowerCase() !== APPROVED_REPOSITORY.toLowerCase()) return invalid('Repository');
      return { status: ConnectionStatus.CONNECTED, data: { fullName, visibility: isPrivate ? 'private' : 'public', defaultBranch } };
    },
    /** @param {string} branch the verified default branch */
    async getLatestCommit(branch) {
      if (!isSafeBranchName(branch)) return invalid('Default branch');
      const r = await call(executeGhCommand, latestCommitArgs(branch));
      if (r.status !== ConnectionStatus.CONNECTED) return r;
      const latest = Array.isArray(r.data) ? r.data[0] : null;
      const sha = latest?.sha, committedAt = latest?.commit?.committer?.date ?? latest?.commit?.author?.date, message = latest?.commit?.message;
      if (typeof sha !== 'string' || typeof committedAt !== 'string') return invalid('Commit');
      return { status: ConnectionStatus.CONNECTED, data: { sha, committedAt, message: typeof message === 'string' ? message : null } };
    },
    /** @param {string} branch the verified default branch */
    async getLatestWorkflowRun(branch) {
      if (!isSafeBranchName(branch)) return invalid('Default branch');
      const r = await call(executeGhCommand, latestWorkflowRunArgs(branch));
      if (r.status !== ConnectionStatus.CONNECTED) return r;
      const runs = Array.isArray(r.data?.workflow_runs) ? r.data.workflow_runs : null;
      if (!runs) return invalid('Workflow run');
      const latest = runs[0];
      if (!latest) return { status: ConnectionStatus.CONNECTED, data: null };
      if (typeof latest.status !== 'string') return invalid('Workflow run');
      return {
        status: ConnectionStatus.CONNECTED,
        data: {
          name: typeof latest.name === 'string' ? latest.name : null,
          status: latest.status,
          conclusion: typeof latest.conclusion === 'string' ? latest.conclusion : null,
          updatedAt: typeof latest.updated_at === 'string' ? latest.updated_at : null,
          headSha: typeof latest.head_sha === 'string' ? latest.head_sha : null,
          headBranch: typeof latest.head_branch === 'string' ? latest.head_branch : null,
        },
      };
    },
  };
}
