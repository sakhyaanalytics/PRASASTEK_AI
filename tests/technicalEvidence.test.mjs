import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  APPROVED_REPOSITORY, DEMO_REPOSITORY_ASSOCIATIONS, ASSOCIATION_BASIS, resolveGithubEvidenceConfig, isLoopbackAddress, isValidRepositoryName,
} from '../server/adapters/githubEvidenceConfig.mjs';
import { createGithubReadOnlyAdapter, GH_API_ARGS, assertReadOnlyGhArgs, classifyFailure, latestCommitArgs, latestWorkflowRunArgs } from '../server/adapters/githubReadOnlyAdapter.mjs';
import { createFixtureGithubAdapter, FIXTURE_COMMIT_SHA, FIXTURE_PREVIOUS_COMMIT_SHA } from '../server/adapters/fixtureGithubAdapter.mjs';
import { createTechnicalEvidenceService, interpretWorkflowRun, sanitizeText, TECHNICAL_EVIDENCE_NOTICE, assessCommitAssociation } from '../server/application/technicalEvidenceService.mjs';
import { validateTechnicalEvidenceQuery, isSafeBranchName } from '../server/contracts/technicalEvidenceContract.mjs';
import { systems } from '../server/data.mjs';

// QUICKWIN-06 — GitHub technical-evidence connector: configuration, adapters and service.

const NOW = new Date('2026-11-28T12:00:00.000Z');
const service = (overrides = {}) => createTechnicalEvidenceService({
  config: { mode: 'fixture', repository: APPROVED_REPOSITORY },
  adapter: createFixtureGithubAdapter(),
  systemExists: (id) => systems.some((s) => s.id === id),
  associations: DEMO_REPOSITORY_ASSOCIATIONS,
  associationBasis: ASSOCIATION_BASIS,
  clock: () => NOW,
  ...overrides,
});
const ok = (data) => async () => ({ status: 'CONNECTED', data });
const ghJson = (byPath) => async (args) => {
  const body = byPath[args[1]];
  if (body instanceof Error) throw body;
  return { stdout: typeof body === 'string' ? body : JSON.stringify(body), stderr: '', exitCode: 0 };
};

// --- configuration: fixture default, explicit live authorization, allowlist -------------------

test('fixture mode is the safe default (no env, empty mode)', () => {
  assert.deepEqual(resolveGithubEvidenceConfig({}), { mode: 'fixture', repository: APPROVED_REPOSITORY, scenario: 'complete' });
  assert.equal(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_MODE: '' }).mode, 'fixture');
  assert.equal(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_FIXTURE_SCENARIO: 'rm -rf /' }).scenario, 'complete');
});

test('ambient credentials never enable live mode; all explicit settings are required', () => {
  assert.equal(resolveGithubEvidenceConfig({ GH_TOKEN: 'x', GITHUB_TOKEN: 'y' }).mode, 'fixture');
  const noAuth = resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_MODE: 'live', GITHUB_EVIDENCE_REPO: APPROVED_REPOSITORY, GH_TOKEN: 'x' });
  assert.equal(noAuth.mode, 'disabled');
  assert.match(noAuth.reason, /not been explicitly authorized/);
  assert.equal(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_MODE: 'live', GITHUB_EVIDENCE_REPO: APPROVED_REPOSITORY, GITHUB_EVIDENCE_LIVE_AUTHORIZED: 'yes' }).mode, 'disabled');
  assert.deepEqual(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_MODE: 'live', GITHUB_EVIDENCE_REPO: APPROVED_REPOSITORY, GITHUB_EVIDENCE_LIVE_AUTHORIZED: 'true' }), { mode: 'live', repository: APPROVED_REPOSITORY });
  assert.equal(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_MODE: 'LIVE' }).mode, 'disabled');
});

test('repository allowlist: only the exact approved repository can be configured for live mode', () => {
  for (const repo of ['sakhyaanalytics/other', 'evil/PRASASTEK_AI', 'sakhyaanalytics/PRASASTEK_AI/../x', 'sakhyaanalytics/PRASASTEK_AI;rm', ' sakhyaanalytics/PRASASTEK_AI', undefined]) {
    const r = resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_MODE: 'live', GITHUB_EVIDENCE_REPO: repo, GITHUB_EVIDENCE_LIVE_AUTHORIZED: 'true' });
    assert.equal(r.mode, 'disabled', String(repo));
    assert.match(r.reason, /not the approved repository/);
  }
  assert.equal(isValidRepositoryName('owner/name'), true);
  assert.equal(isValidRepositoryName('owner/../name'), false);
  assert.equal(isValidRepositoryName('https://evil.example/x'), false);
});

test('loopback detection for restricted live operation', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(isLoopbackAddress(a), true);
  for (const a of ['192.168.1.20', '::ffff:10.0.0.5', '0.0.0.0', undefined, '']) assert.equal(isLoopbackAddress(a), false);
});

// --- live adapter: read-only, fixed arguments, sanitized failures -----------------------------

test('every live gh invocation is a fixed GET for the approved repository', () => {
  for (const args of [...Object.values(GH_API_ARGS), latestCommitArgs('master'), latestWorkflowRunArgs('master'), latestWorkflowRunArgs('release/2026.1')]) {
    assertReadOnlyGhArgs(args);
    assert.equal(Object.isFrozen(args), true);
    assert.ok(args[1].startsWith(`repos/${APPROVED_REPOSITORY}`));
  }
  for (const bad of [['api', '-X', 'POST'], ['api', 'repos/other/x'], ['repo', 'delete'], ['api', `repos/${APPROVED_REPOSITORY}`, '--method', 'DELETE'], ['api', `repos/${APPROVED_REPOSITORY}/x -f a=b`], ['api', `repos/${APPROVED_REPOSITORY}_evil/commits`]]) {
    assert.throws(() => assertReadOnlyGhArgs(bad));
  }
});

const liveResponses = (over = {}) => ({
  [GH_API_ARGS.repository[1]]: { full_name: APPROVED_REPOSITORY, private: true, default_branch: 'master', owner: { login: 'x' }, description: 'secret plans' },
  [latestCommitArgs('master')[1]]: [{ sha: 'a'.repeat(40), commit: { message: 'Fix\n\nbody', author: { name: 'Person', email: 'p@example.com', date: '2026-11-01T00:00:00Z' }, committer: { date: '2026-11-02T00:00:00Z' } } }],
  [latestWorkflowRunArgs('master')[1]]: { workflow_runs: [{ name: 'CI', status: 'completed', conclusion: 'failure', updated_at: '2026-11-02T00:10:00Z', head_sha: 'a'.repeat(40), head_branch: 'master', html_url: 'https://x' }] },
  ...over,
});
const recordingExec = (responses, calls) => async (args) => { calls.push(args); return ghJson(responses)(args); };

test('live adapter calls only the three read-only commands and minimizes fields', async () => {
  const calls = [];
  const adapter = createGithubReadOnlyAdapter({ executeGhCommand: recordingExec(liveResponses(), calls) });
  const [r, c, w] = await Promise.all([adapter.getRepository(), adapter.getLatestCommit('master'), adapter.getLatestWorkflowRun('master')]);
  assert.deepEqual(calls.map((a) => a.join(' ')).sort(), [GH_API_ARGS.repository, latestCommitArgs('master'), latestWorkflowRunArgs('master')].map((a) => a.join(' ')).sort());
  assert.deepEqual(r.data, { fullName: APPROVED_REPOSITORY, visibility: 'private', defaultBranch: 'master' });
  assert.deepEqual(c.data, { sha: 'a'.repeat(40), committedAt: '2026-11-02T00:00:00Z', message: 'Fix\n\nbody' });
  assert.deepEqual(Object.keys(w.data).sort(), ['conclusion', 'headBranch', 'headSha', 'name', 'status', 'updatedAt']);
  assert.equal(JSON.stringify([r, c, w]).includes('example.com'), false, 'author identity is never extracted');
});

test('live adapter rejects a response for a different repository and classifies failures without raw output', async () => {
  const adapter = createGithubReadOnlyAdapter({ executeGhCommand: ghJson({ [GH_API_ARGS.repository[1]]: { full_name: 'other/repo', private: false, default_branch: 'main' } }) });
  assert.equal((await adapter.getRepository()).status, 'INVALID_RESPONSE');
  const secret = 'ghp_' + 'A'.repeat(36);
  const cases = [
    [{ timedOut: true }, 'TIMEOUT'], [{ spawnError: 'ENOENT' }, 'CONNECTION_ERROR'], [{ stderr: `HTTP 401 Bad credentials ${secret}` }, 'ACCESS_DENIED'],
    [{ stderr: 'HTTP 404: Not Found' }, 'NOT_FOUND'], [{ stderr: 'API rate limit exceeded' }, 'RATE_LIMITED'], [{ stderr: 'weird' }, 'CONNECTION_ERROR'],
  ];
  for (const [err, status] of cases) {
    const r = classifyFailure(err);
    assert.equal(r.status, status);
    assert.equal(r.error.includes(secret), false);
  }
  const bad = createGithubReadOnlyAdapter({ executeGhCommand: ghJson({ [latestCommitArgs('master')[1]]: 'not json' }) });
  assert.equal((await bad.getLatestCommit('master')).status, 'INVALID_RESPONSE');
});

// --- service: normalization, workflow interpretation, association, provenance ---------------

test('fixture metadata is normalized with provenance and observation time', async () => {
  const { ok: okResult, result } = await service().getSystemTechnicalEvidence('AI-002');
  assert.equal(okResult, true);
  assert.deepEqual(result.association, { state: 'associated', repository: APPROVED_REPOSITORY, basis: ASSOCIATION_BASIS });
  assert.deepEqual(result.repository, { fullName: APPROVED_REPOSITORY, visibility: 'private', defaultBranch: 'master' });
  assert.deepEqual(result.latestCommit, { sha: FIXTURE_COMMIT_SHA, shortSha: FIXTURE_COMMIT_SHA.slice(0, 7), branch: 'master', committedAt: '2026-11-27T16:42:00.000Z', subject: 'Synthetic fixture commit (not retrieved from GitHub)' });
  assert.equal(result.latestWorkflowRun.result, 'Succeeded');
  assert.equal(result.latestWorkflowRun.headShortSha, FIXTURE_COMMIT_SHA.slice(0, 7));
  assert.equal(result.observedAt, NOW.toISOString());
  assert.deepEqual(result.source, { kind: 'synthetic-fixture', label: 'Synthetic fixture (not retrieved from GitHub)' });
  assert.equal(result.connector.status, 'CONNECTED');
  assert.equal(result.connector.lastSuccessfulFetchAt, NOW.toISOString());
  assert.equal(result.notice, TECHNICAL_EVIDENCE_NOTICE);
});

test('workflow interpretation is deterministic and never a governance outcome', () => {
  assert.equal(interpretWorkflowRun('completed', 'success'), 'Succeeded');
  assert.equal(interpretWorkflowRun('completed', 'failure'), 'Failed');
  assert.equal(interpretWorkflowRun('completed', 'timed_out'), 'Failed');
  assert.equal(interpretWorkflowRun('completed', 'cancelled'), 'Cancelled');
  assert.equal(interpretWorkflowRun('completed', 'skipped'), 'Skipped or neutral');
  assert.equal(interpretWorkflowRun('completed', 'action_required'), 'Action required');
  assert.equal(interpretWorkflowRun('completed', null), 'Unknown');
  assert.equal(interpretWorkflowRun('in_progress', null), 'In progress');
  assert.equal(interpretWorkflowRun('queued', null), 'In progress');
  assert.equal(interpretWorkflowRun('bogus', 'success'), 'Unknown');
  assert.match(TECHNICAL_EVIDENCE_NOTICE, /not a governance approval, security attestation or compliance certification/);
});

test('missing workflow data is reported as unavailable, not as a result', async () => {
  const { result } = await service({ adapter: createFixtureGithubAdapter({ scenario: 'no-workflow-runs' }) }).getSystemTechnicalEvidence('AI-002');
  assert.deepEqual(result.latestWorkflowRun, { available: false, reason: 'No workflow runs are recorded for the default branch (master).' });
  assert.equal(result.connector.status, 'CONNECTED');
  assert.equal(result.commitAssociation.state, 'NO_RUN');
});

test('unassociated and unknown systems: honest empty association, no provider call, 404 for unknown', async () => {
  let calls = 0;
  const counting = { getRepository: async () => { calls++; return { status: 'CONNECTED', data: {} }; }, getLatestCommit: async () => { calls++; return { status: 'CONNECTED', data: {} }; }, getLatestWorkflowRun: async () => { calls++; return { status: 'CONNECTED', data: null }; } };
  const svc = service({ adapter: counting });
  const { result } = await svc.getSystemTechnicalEvidence('AI-001');
  assert.deepEqual(result.association, { state: 'none', repository: null, basis: ASSOCIATION_BASIS });
  assert.deepEqual([result.repository, result.latestCommit, result.latestWorkflowRun, result.observedAt, result.commitAssociation], [null, null, null, null, null]);
  assert.equal(result.source.kind, 'none');
  assert.deepEqual(await svc.getSystemTechnicalEvidence('AI-999'), { ok: false, rejection: 'UNKNOWN_SYSTEM' });
  assert.equal(calls, 0, 'no provider call for unassociated or unknown systems');
  // Similar names never create an association.
  assert.deepEqual(Object.keys(DEMO_REPOSITORY_ASSOCIATIONS), ['AI-002']);
});

test('provider failure and timeout: no fabricated metadata; failure time and sanitized error recorded', async () => {
  const svc = service({ adapter: createFixtureGithubAdapter({ scenario: 'provider-unavailable' }) });
  const { result } = await svc.getSystemTechnicalEvidence('AI-002');
  assert.deepEqual([result.repository, result.latestCommit, result.latestWorkflowRun], [null, null, null]);
  assert.equal(result.connector.status, 'CONNECTION_ERROR');
  assert.equal(result.connector.lastFailedFetchAt, NOW.toISOString());
  assert.equal(result.connector.lastSuccessfulFetchAt, null);
  const timeout = createGithubReadOnlyAdapter({ executeGhCommand: async () => { throw Object.assign(new Error('x'), { timedOut: true, stderr: 'token=abc' }); } });
  const t = await service({ adapter: timeout }).getSystemTechnicalEvidence('AI-002');
  assert.equal(t.result.connector.status, 'TIMEOUT');
  assert.equal(JSON.stringify(t.result).includes('token=abc'), false);
});

test('a later success keeps the last failure time; a malformed commit id is rejected', async () => {
  let fail = true;
  const flaky = { ...createFixtureGithubAdapter(), getRepository: async () => (fail ? { status: 'TIMEOUT', error: 'GitHub request timed out.' } : { status: 'CONNECTED', data: { fullName: APPROVED_REPOSITORY, visibility: 'private', defaultBranch: 'master' } }) };
  const svc = service({ adapter: flaky });
  await svc.getSystemTechnicalEvidence('AI-002');
  fail = false;
  const { result } = await svc.getSystemTechnicalEvidence('AI-002');
  assert.equal(result.connector.status, 'CONNECTED');
  assert.equal(result.connector.lastFailedFetchAt, NOW.toISOString());
  const badSha = service({ adapter: { ...createFixtureGithubAdapter(), getLatestCommit: ok({ sha: 'javascript:alert(1)', committedAt: 'x' }) } });
  const b = await badSha.getSystemTechnicalEvidence('AI-002');
  assert.equal(b.result.latestCommit, null);
  assert.equal(b.result.connector.status, 'INVALID_RESPONSE');
});

test('untrusted metadata is sanitized: first line, control/bidi chars, secrets and e-mails redacted, bounded', async () => {
  const token = 'ghp_' + 'B'.repeat(36);
  const svc = service({ adapter: { ...createFixtureGithubAdapter(), getLatestCommit: ok({ sha: 'b'.repeat(40), committedAt: '2026-11-01T00:00:00Z', message: `Deploy \u202e<script>alert(1)</script> ${token} password=hunter2 by dev@corp.example\nsecond line` }), getLatestWorkflowRun: ok({ name: 'x'.repeat(500), status: 'completed', conclusion: 'success', updatedAt: 'not a date', headSha: 'zz' }) } });
  const { result } = await svc.getSystemTechnicalEvidence('AI-002');
  const subject = result.latestCommit.subject;
  assert.equal(subject.includes(token), false);
  assert.equal(subject.includes('hunter2'), false);
  assert.equal(subject.includes('dev@corp.example'), false);
  assert.equal(subject.includes('\u202e'), false);
  assert.equal(subject.includes('second line'), false);
  assert.equal(result.latestWorkflowRun.name.length, 80);
  assert.equal(result.latestWorkflowRun.updatedAt, null);
  assert.equal(result.latestWorkflowRun.headShortSha, null);
  assert.equal(sanitizeText('   '), null);
  assert.equal(sanitizeText(42), null);
});

test('disabled connector: not configured, no data, reason disclosed', async () => {
  const svc = service({ config: { mode: 'disabled', repository: APPROVED_REPOSITORY, reason: 'Live mode requested, but live access has not been explicitly authorized.' }, adapter: null });
  const { result } = await svc.getSystemTechnicalEvidence('AI-002');
  assert.equal(result.connector.configured, false);
  assert.equal(result.connector.status, 'NOT_CONFIGURED');
  assert.match(result.connector.error, /not been explicitly authorized/);
  assert.equal(result.latestCommit, null);
});

test('concurrent requests share one provider read', async () => {
  let reads = 0;
  const slow = { ...createFixtureGithubAdapter(), getRepository: async () => { reads++; await new Promise((r) => setTimeout(r, 20)); return { status: 'CONNECTED', data: { fullName: APPROVED_REPOSITORY, visibility: 'public', defaultBranch: 'main' } }; } };
  const svc = service({ adapter: slow });
  await Promise.all([svc.getSystemTechnicalEvidence('AI-002'), svc.getSystemTechnicalEvidence('AI-002'), svc.getSystemTechnicalEvidence('AI-002')]);
  assert.equal(reads, 1);
});

test('GitHub metadata never changes governance risk tiers or statuses', async () => {
  const before = JSON.stringify(systems);
  await service().getSystemTechnicalEvidence('AI-002');
  await service({ adapter: createFixtureGithubAdapter({ scenario: 'provider-unavailable' }) }).getSystemTechnicalEvidence('AI-002');
  assert.equal(JSON.stringify(systems), before);
});

test('request contract accepts one bounded systemId only', () => {
  assert.deepEqual(validateTechnicalEvidenceQuery(new URLSearchParams('systemId=AI-002')), { ok: true, systemId: 'AI-002' });
  for (const q of ['', 'systemId=', 'systemId=../etc', 'systemId=AI-002&systemId=AI-001', 'systemId=' + 'A'.repeat(33), 'systemId=AI%20002']) {
    assert.equal(validateTechnicalEvidenceQuery(new URLSearchParams(q)).ok, false, q);
  }
});

test('domain/application layers import no provider SDK, process or network module', () => {
  for (const f of ['server/application/technicalEvidenceService.mjs', 'server/contracts/technicalEvidenceContract.mjs']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /from ['"](node:)?(child_process|http|https|net)['"]|@octokit|aws-sdk|@aws-sdk|snowflake/);
  }
});

// --- CI provenance: default branch, commit association --------------------------------------

/** Port double recording the branch each read was scoped to. */
const provenancePort = ({ branch = 'main', commit = 'd'.repeat(40), run = { name: 'CI', status: 'completed', conclusion: 'success', updatedAt: '2026-11-28T10:00:00Z', headSha: 'd'.repeat(40), headBranch: 'main' }, seen = [] } = {}) => ({
  getRepository: ok({ fullName: APPROVED_REPOSITORY, visibility: 'private', defaultBranch: branch }),
  getLatestCommit: async (b) => { seen.push(['commit', b]); return { status: 'CONNECTED', data: commit === null ? [] : { sha: commit, committedAt: '2026-11-28T09:00:00Z', message: 'm' } }; },
  getLatestWorkflowRun: async (b) => { seen.push(['run', b]); return { status: 'CONNECTED', data: run }; },
});
const evidence = async (port) => (await service({ adapter: port }).getSystemTechnicalEvidence('AI-002')).result;

test('1. latest commit is read from the verified default branch (live args and service)', async () => {
  const calls = [];
  const adapter = createGithubReadOnlyAdapter({ executeGhCommand: recordingExec(liveResponses({ [GH_API_ARGS.repository[1]]: { full_name: APPROVED_REPOSITORY, private: true, default_branch: 'main' }, [latestCommitArgs('main')[1]]: [{ sha: 'e'.repeat(40), commit: { committer: { date: '2026-11-02T00:00:00Z' } } }], [latestWorkflowRunArgs('main')[1]]: { workflow_runs: [] } }), calls) });
  const { result } = await service({ adapter }).getSystemTechnicalEvidence('AI-002');
  assert.equal(result.repository.defaultBranch, 'main');
  assert.equal(result.latestCommit.branch, 'main');
  assert.equal(result.latestCommit.sha, 'e'.repeat(40));
  assert.ok(calls.some((a) => a[1] === `repos/${APPROVED_REPOSITORY}/commits?sha=main&per_page=1`));
  assert.equal(calls.some((a) => a[1] === `repos/${APPROVED_REPOSITORY}/commits?per_page=1`), false, 'no unscoped commit lookup');
  // Repository is read before (and determines) the branch-scoped reads.
  assert.equal(calls[0][1], GH_API_ARGS.repository[1]);
});

test('2. Actions runs are restricted to the default branch, never newest across all branches', async () => {
  const seen = [];
  await evidence(provenancePort({ branch: 'trunk', run: null, seen }));
  assert.deepEqual(seen.sort(), [['commit', 'trunk'], ['run', 'trunk']]);
  assert.equal(latestWorkflowRunArgs('master')[1], `repos/${APPROVED_REPOSITORY}/actions/runs?branch=master&per_page=1`);
  assert.equal(latestWorkflowRunArgs('release/1.0')[1], `repos/${APPROVED_REPOSITORY}/actions/runs?branch=release%2F1.0&per_page=1`);
  for (const args of [latestCommitArgs('master'), latestWorkflowRunArgs('master')]) assert.match(args[1], /[?&](sha|branch)=master(&|$)/);
});

test('3. MATCH when the run head SHA equals the latest default-branch commit (case-insensitive)', async () => {
  const r = await evidence(provenancePort({ commit: 'D'.repeat(40) }));
  assert.equal(r.commitAssociation.state, 'MATCH');
  assert.match(r.commitAssociation.message, /describes CI only/);
  assert.equal(r.latestWorkflowRun.headSha, 'd'.repeat(40));
  const f = await evidence(createFixtureGithubAdapter());
  assert.equal(f.commitAssociation.state, 'MATCH');
});

test('4. DIFFERENT_COMMIT when the run belongs to another default-branch commit; result not hidden', async () => {
  const r = await evidence(provenancePort({ run: { name: 'CI', status: 'completed', conclusion: 'success', updatedAt: '2026-11-27T10:00:00Z', headSha: 'f'.repeat(40), headBranch: 'main' } }));
  assert.equal(r.commitAssociation.state, 'DIFFERENT_COMMIT');
  assert.match(r.commitAssociation.message, /does not verify the displayed latest commit/);
  assert.match(r.commitAssociation.message, /ffffff/);
  assert.equal(r.latestWorkflowRun.result, 'Succeeded', 'the older run is still shown');
  const f = await evidence(createFixtureGithubAdapter({ scenario: 'different-commit' }));
  assert.equal(f.commitAssociation.state, 'DIFFERENT_COMMIT');
  assert.equal(f.latestWorkflowRun.headSha, FIXTURE_PREVIOUS_COMMIT_SHA);
  assert.equal(f.latestCommit.sha, FIXTURE_COMMIT_SHA);
});

test('5. NO_RUN when no qualifying workflow run was returned', async () => {
  const r = await evidence(provenancePort({ run: null }));
  assert.equal(r.commitAssociation.state, 'NO_RUN');
  assert.equal(r.latestWorkflowRun.available, false);
  assert.match(r.commitAssociation.message, /No workflow run was returned for the default branch \(main\)/);
  const live = createGithubReadOnlyAdapter({ executeGhCommand: ghJson(liveResponses({ [latestWorkflowRunArgs('master')[1]]: { workflow_runs: [] } })) });
  assert.equal((await evidence(live)).commitAssociation.state, 'NO_RUN');
});

test('6. missing or malformed SHA values are NOT_VERIFIABLE, never MATCH', async () => {
  for (const headSha of [null, undefined, '', 'd'.repeat(39), 'd'.repeat(41), 'z'.repeat(40), 'd'.repeat(7)]) {
    const r = await evidence(provenancePort({ run: { name: 'CI', status: 'completed', conclusion: 'success', updatedAt: null, headSha, headBranch: 'main' } }));
    assert.equal(r.commitAssociation.state, 'NOT_VERIFIABLE', String(headSha));
    assert.equal(r.latestWorkflowRun.headSha, null);
  }
  const noCommit = await evidence({ ...provenancePort(), getLatestCommit: ok({ sha: 'not-a-sha', committedAt: 'x' }) });
  assert.equal(noCommit.latestCommit, null);
  assert.equal(noCommit.commitAssociation.state, 'NOT_VERIFIABLE');
  assert.equal(noCommit.connector.status, 'INVALID_RESPONSE');
  assert.equal(assessCommitAssociation({ defaultBranch: 'main', commitSha: null, runRetrieved: true, run: { headSha: 'd'.repeat(40), headBranch: 'main' } }).state, 'NOT_VERIFIABLE');
  assert.equal(assessCommitAssociation({ defaultBranch: 'main', commitSha: 'd'.repeat(40), runRetrieved: false, run: null }).state, 'NOT_VERIFIABLE');
});

test('7. a still-running workflow keeps its in-progress result and its association', async () => {
  for (const status of ['queued', 'in_progress', 'waiting']) {
    const r = await evidence(provenancePort({ run: { name: 'CI', status, conclusion: null, updatedAt: '2026-11-28T10:00:00Z', headSha: 'd'.repeat(40), headBranch: 'main' } }));
    assert.equal(r.latestWorkflowRun.result, 'In progress');
    assert.equal(r.latestWorkflowRun.conclusion, null);
    assert.equal(r.commitAssociation.state, 'MATCH');
  }
});

test('8. failed or cancelled workflows are reported as such for the associated commit', async () => {
  for (const [conclusion, result] of [['failure', 'Failed'], ['cancelled', 'Cancelled'], ['timed_out', 'Failed']]) {
    const r = await evidence(provenancePort({ run: { name: 'CI', status: 'completed', conclusion, updatedAt: null, headSha: 'd'.repeat(40), headBranch: 'main' } }));
    assert.equal(r.latestWorkflowRun.result, result);
    assert.equal(r.commitAssociation.state, 'MATCH');
  }
});

test('9. untrusted branch and run metadata: unsafe default branch blocks all reads; foreign head branch is NOT_VERIFIABLE', async () => {
  assert.equal(isSafeBranchName('master'), true);
  assert.equal(isSafeBranchName('release/2026.1'), true);
  for (const bad of ['', ' master', 'master?x=1', 'master&per_page=100', 'a/../b', '-X', '/main', 'main/', 'feat//x', 'a#b', 'a%2e', 'x.lock', 'x'.repeat(101), '\u202emain', 'main\n', 42, null]) {
    assert.equal(isSafeBranchName(bad), false, JSON.stringify(bad));
    assert.throws(() => latestCommitArgs(/** @type {any} */ (bad)));
    assert.throws(() => latestWorkflowRunArgs(/** @type {any} */ (bad)));
    const seen = [];
    const r = await evidence(provenancePort({ branch: /** @type {any} */ (bad), seen }));
    assert.deepEqual(seen, [], 'no commit/run read without a verified default branch');
    assert.equal(r.repository.defaultBranch, null);
    assert.equal(r.connector.status, 'INVALID_RESPONSE');
    assert.equal(r.commitAssociation.state, 'NOT_VERIFIABLE');
  }
  const live = createGithubReadOnlyAdapter({ executeGhCommand: async () => { throw new Error('must not run'); } });
  assert.equal((await live.getLatestCommit('master&x=1')).status, 'INVALID_RESPONSE');
  assert.equal((await live.getLatestWorkflowRun('../x')).status, 'INVALID_RESPONSE');
  const foreign = await evidence(provenancePort({ run: { name: 'CI <b>', status: 'completed', conclusion: 'success', updatedAt: null, headSha: 'd'.repeat(40), headBranch: 'attacker-branch\u202e' } }));
  assert.equal(foreign.commitAssociation.state, 'NOT_VERIFIABLE');
  assert.equal(foreign.latestWorkflowRun.headBranch, 'attacker-branch');
  const missingBranch = await evidence(provenancePort({ run: { name: 'CI', status: 'completed', conclusion: 'success', updatedAt: null, headSha: 'd'.repeat(40) } }));
  assert.equal(missingBranch.commitAssociation.state, 'NOT_VERIFIABLE');
});

test('10. provenance assessment never modifies risk, status or evidence records', async () => {
  const before = JSON.stringify(systems);
  for (const scenario of ['complete', 'different-commit', 'no-workflow-runs', 'provider-unavailable']) await evidence(createFixtureGithubAdapter({ scenario }));
  await evidence(provenancePort({ run: { name: 'CI', status: 'completed', conclusion: 'failure', updatedAt: null, headSha: 'f'.repeat(40), headBranch: 'main' } }));
  assert.equal(JSON.stringify(systems), before);
});

test('11. every fixture scenario is labeled synthetic', async () => {
  for (const scenario of ['complete', 'different-commit', 'no-workflow-runs', 'provider-unavailable']) {
    const r = await evidence(createFixtureGithubAdapter({ scenario }));
    assert.deepEqual(r.source, { kind: 'synthetic-fixture', label: 'Synthetic fixture (not retrieved from GitHub)' });
    assert.equal(r.connector.sourceKind, 'synthetic-fixture');
  }
  assert.equal(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_FIXTURE_SCENARIO: 'different-commit' }).scenario, 'different-commit');
});

test('12-14. no live access without authorization; allowlist and read-only args hold for branch-scoped calls', () => {
  assert.equal(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_FIXTURE_SCENARIO: 'different-commit', GH_TOKEN: 'x' }).mode, 'fixture');
  assert.equal(resolveGithubEvidenceConfig({ GITHUB_EVIDENCE_MODE: 'live', GITHUB_EVIDENCE_REPO: APPROVED_REPOSITORY }).mode, 'disabled');
  for (const bad of [
    ['api', `repos/${APPROVED_REPOSITORY}/actions/runs?branch=master&per_page=1`, '-X', 'POST'],
    ['api', `repos/${APPROVED_REPOSITORY}/actions/runs?branch=master per_page=1`],
    ['api', `repos/${APPROVED_REPOSITORY}/actions/runs?branch=a#b`],
    ['api', `repos/${APPROVED_REPOSITORY}/../other/actions/runs`],
    ['api', `repos/other/repo/actions/runs?branch=master`],
    ['api', `repos/${APPROVED_REPOSITORY}/actions/runs?branch=\u202emaster`],
  ]) assert.throws(() => assertReadOnlyGhArgs(bad), JSON.stringify(bad));
  for (const args of [latestCommitArgs('main'), latestWorkflowRunArgs('main')]) {
    assert.equal(Object.isFrozen(args), true);
    assert.equal(args.length, 2);
    assert.equal(args[0], 'api');
  }
});
