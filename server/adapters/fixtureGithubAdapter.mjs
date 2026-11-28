/**
 * QUICKWIN-06 — deterministic fixture adapter (default mode). Same port contract as
 * githubReadOnlyAdapter.mjs. Every value is SYNTHETIC: nothing here was retrieved from GitHub,
 * no process is spawned and no network request is made.
 *
 * Scenarios: 'complete' (run on the latest default-branch commit), 'different-commit' (latest run
 * belongs to an older default-branch commit), 'no-workflow-runs', 'provider-unavailable'.
 */
import { APPROVED_REPOSITORY } from './githubEvidenceConfig.mjs';
import { ConnectionStatus } from './githubReadOnlyAdapter.mjs';

export const FIXTURE_DEFAULT_BRANCH = 'master';
/** Synthetic 40-hex commit id; not a real commit. */
export const FIXTURE_COMMIT_SHA = 'c0ffee' + '0'.repeat(31) + 'f17';
/** Synthetic older default-branch commit id; not a real commit. */
export const FIXTURE_PREVIOUS_COMMIT_SHA = 'bada55' + '0'.repeat(31) + 'e42';
/** @param {any} data */
const ok = (data) => Promise.resolve({ status: ConnectionStatus.CONNECTED, data });
const down = () => Promise.resolve({ status: ConnectionStatus.CONNECTION_ERROR, error: 'Unable to complete the GitHub request.' });

/** @param {{scenario?: string}} [options] */
export function createFixtureGithubAdapter({ scenario = 'complete' } = {}) {
  if (scenario === 'provider-unavailable') return { getRepository: down, getLatestCommit: down, getLatestWorkflowRun: down };
  const runSha = scenario === 'different-commit' ? FIXTURE_PREVIOUS_COMMIT_SHA : FIXTURE_COMMIT_SHA;
  return {
    getRepository: () => ok({ fullName: APPROVED_REPOSITORY, visibility: 'private', defaultBranch: FIXTURE_DEFAULT_BRANCH }),
    // Branch argument accepted per the port contract; the synthetic default branch has one commit.
    getLatestCommit: () => ok({ sha: FIXTURE_COMMIT_SHA, committedAt: '2026-11-27T16:42:00Z', message: 'Synthetic fixture commit (not retrieved from GitHub)\n\nFixture body is never shown.' }),
    /** @param {string} branch */
    getLatestWorkflowRun: (branch) => ok(scenario === 'no-workflow-runs' ? null : { name: 'CI', status: 'completed', conclusion: 'success', updatedAt: scenario === 'different-commit' ? '2026-11-26T09:15:10Z' : '2026-11-27T16:49:30Z', headSha: runSha, headBranch: branch }),
  };
}
