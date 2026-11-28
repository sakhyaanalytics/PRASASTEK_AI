/**
 * QUICKWIN-06 — GitHub technical-evidence connector configuration.
 *
 * Fixture mode is the default. Live mode is enabled ONLY when ALL of these are set explicitly:
 *   GITHUB_EVIDENCE_MODE=live
 *   GITHUB_EVIDENCE_REPO=<exactly APPROVED_REPOSITORY>
 *   GITHUB_EVIDENCE_LIVE_AUTHORIZED=true
 * An existing authenticated `gh` session or ambient token is never treated as authorization.
 * Any other combination yields mode 'disabled' with a reason (no fixture data is substituted).
 * Live responses are additionally restricted to loopback clients (see server/index.mjs).
 */
export const APPROVED_REPOSITORY = 'sakhyaanalytics/PRASASTEK_AI';
const REPO_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const FIXTURE_SCENARIOS = Object.freeze(['complete', 'different-commit', 'no-workflow-runs', 'provider-unavailable']);

/**
 * Demonstration association between a synthetic AI system and the approved repository. Held in
 * server code (in memory); not inferred from names and not persisted.
 */
export const DEMO_REPOSITORY_ASSOCIATIONS = Object.freeze({ 'AI-002': APPROVED_REPOSITORY });
export const ASSOCIATION_BASIS = 'Demonstration mapping in server configuration (in memory; not persisted or inferred)';

/** @param {unknown} value */
export function isValidRepositoryName(value) {
  return typeof value === 'string' && REPO_PATTERN.test(value) && !value.includes('..');
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{mode: 'fixture', repository: string, scenario: string}
 *   | {mode: 'live', repository: string}
 *   | {mode: 'disabled', repository: string, reason: string}}
 */
export function resolveGithubEvidenceConfig(env = {}) {
  const mode = (env.GITHUB_EVIDENCE_MODE || 'fixture').trim();
  if (mode === 'fixture') {
    const scenario = FIXTURE_SCENARIOS.includes(env.GITHUB_EVIDENCE_FIXTURE_SCENARIO ?? '') ? /** @type {string} */ (env.GITHUB_EVIDENCE_FIXTURE_SCENARIO) : 'complete';
    return { mode: 'fixture', repository: APPROVED_REPOSITORY, scenario };
  }
  if (mode === 'live') {
    const repo = env.GITHUB_EVIDENCE_REPO;
    if (!isValidRepositoryName(repo) || repo !== APPROVED_REPOSITORY) {
      return { mode: 'disabled', repository: APPROVED_REPOSITORY, reason: 'Live mode requested, but GITHUB_EVIDENCE_REPO is not the approved repository.' };
    }
    if (env.GITHUB_EVIDENCE_LIVE_AUTHORIZED !== 'true') {
      return { mode: 'disabled', repository: APPROVED_REPOSITORY, reason: 'Live mode requested, but live access has not been explicitly authorized.' };
    }
    return { mode: 'live', repository: APPROVED_REPOSITORY };
  }
  return { mode: 'disabled', repository: APPROVED_REPOSITORY, reason: 'Unrecognized connector mode; the GitHub connector is disabled.' };
}

/**
 * Loopback check for live-mode exposure control.
 * @param {string | undefined} address
 */
export function isLoopbackAddress(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}
