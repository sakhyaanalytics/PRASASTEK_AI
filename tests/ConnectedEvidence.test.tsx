import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-06 — Connected Technical Evidence in the Governance Pulse system detail. The fake
// backend mirrors the /api/technical-evidence/github contract of server/index.mjs.

const REPO = 'sakhyaanalytics/PRASASTEK_AI';
const SHA = 'c0ffee' + '0'.repeat(31) + 'f17';
const OLD_SHA = 'bada55' + '0'.repeat(31) + 'e42';
const MATCH = { state: 'MATCH', message: 'The workflow run executed against the displayed latest default-branch commit. Its result describes CI only.' };
const SYSTEMS = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
];
const STATE = { systems: SYSTEMS, evidence: [], audit: [], approvalStatus: 'PENDING', alertRaised: false, pending: null };
const BASIS = 'Demonstration mapping in server configuration (in memory; not persisted or inferred)';
const NOTICE = 'Observed technical metadata only. A commit or a successful workflow run is not a governance approval, security attestation or compliance certification, and does not change this system\u2019s risk tier or status.';
type Json = Record<string, unknown>;
const connector = (over: Json = {}) => ({ provider: 'GitHub', mode: 'fixture', configured: true, repository: REPO, status: 'CONNECTED', error: null, lastSuccessfulFetchAt: '2026-11-28T12:00:00.000Z', lastFailedFetchAt: null, sourceKind: 'synthetic-fixture', sourceLabel: 'Synthetic fixture (not retrieved from GitHub)', ...over });
const evidenceFor = (systemId: string, over: Json = {}): Json => systemId !== 'AI-002'
  ? { systemId, association: { state: 'none', repository: null, basis: BASIS }, notice: NOTICE, observedAt: null, repository: null, latestCommit: null, latestWorkflowRun: null, commitAssociation: null, source: { kind: 'none', label: 'No associated repository' }, connector: connector() }
  : {
    systemId, association: { state: 'associated', repository: REPO, basis: BASIS }, notice: NOTICE, observedAt: '2026-11-28T12:00:00.000Z',
    repository: { fullName: REPO, visibility: 'private', defaultBranch: 'master' },
    latestCommit: { sha: SHA, shortSha: SHA.slice(0, 7), branch: 'master', committedAt: '2026-11-27T16:42:00.000Z', subject: 'Synthetic fixture commit (not retrieved from GitHub)' },
    latestWorkflowRun: { available: true, name: 'CI', status: 'completed', conclusion: 'success', result: 'Succeeded', updatedAt: '2026-11-27T16:49:30.000Z', headSha: SHA, headShortSha: SHA.slice(0, 7), headBranch: 'master' },
    commitAssociation: MATCH,
    source: { kind: 'synthetic-fixture', label: 'Synthetic fixture (not retrieved from GitHub)' }, connector: connector(), ...over,
  };
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

/** Each technical-evidence call takes the next queued item ('down' = network failure); the last repeats. */
function fakeBackend(queue: Array<((id: string) => unknown) | 'down'> = [(id) => evidenceFor(id)], status: unknown = connector()) {
  let n = 0;
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/health')) return json(200, { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false });
    if (url.endsWith('/api/state')) return json(200, STATE);
    if (url.endsWith('/api/technical-evidence/github/status')) return json(200, status);
    const m = /\/api\/technical-evidence\/github\?systemId=([^&]+)$/.exec(url);
    if (m && (init?.method ?? 'GET') === 'GET') {
      const item = queue[Math.min(n++, queue.length - 1)];
      if (item === 'down') throw new TypeError('Failed to fetch');
      return json(200, item(decodeURIComponent(m[1])));
    }
    return json(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

const nav = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
const panel = () => screen.getByRole('region', { name: /Connected technical evidence|Source metadata/ });
const fact = (term: string) => within(panel()).getByText(term, { selector: 'dt' }).nextElementSibling as HTMLElement;
async function openSystem(user: ReturnType<typeof userEvent.setup>, name = 'Claims Decision Agent', beforeOpen?: () => Promise<void>) {
  render(<App />);
  await user.click(nav(/AI Governance Pulse/));
  await screen.findByRole('heading', { name: 'AI systems portfolio' });
  if (beforeOpen) await beforeOpen();
  await user.click(screen.getByRole('button', { name: `View details for ${name}` }));
  await screen.findByRole('heading', { name, level: 2 });
}

describe('QUICKWIN-06 Connected Technical Evidence', () => {
  it('shows the associated repository, latest commit, workflow result, observation time and synthetic label', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openSystem(user);
    await within(panel()).findByText(/^● SYNTHETIC FIXTURE$/);
    expect(fact('Repository')).toHaveTextContent(`${REPO}private`);
    expect(fact('Default branch')).toHaveTextContent(/^master/);
    expect(fact('Latest default-branch commit')).toHaveTextContent('c0ffee0 Synthetic fixture commit (not retrieved from GitHub)');
    expect(fact('Latest workflow run (default branch)')).toHaveTextContent(/^Succeeded CI/);
    expect(fact('Latest workflow run (default branch)')).toHaveTextContent('completed / success');
    expect(fact('Observed')).toHaveTextContent(/2026/);
    expect(fact('Data source')).toHaveTextContent('Synthetic fixture (not retrieved from GitHub)');
    expect(fact('Connector status')).toHaveTextContent(/^Connected/);
    expect(within(panel()).getByText(NOTICE)).toBeInTheDocument();
    expect(within(panel()).queryByText(/AUTHORIZED LIVE/)).not.toBeInTheDocument();
  });

  it('keeps governance risk and status unchanged and separate from technical metadata', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openSystem(user);
    await within(panel()).findByText('Succeeded');
    const facts = document.querySelector('.pulse-detail > dl') as HTMLElement;
    expect(within(facts).getByText('Risk level').nextElementSibling).toHaveTextContent('High');
    expect(within(facts).getByText('Governance status').nextElementSibling).toHaveTextContent('Review');
    expect(screen.getByText('Evidence records (0)')).toBeInTheDocument(); // GitHub metadata is not added to evidence records
  });

  it('shows an honest empty state for a system without an associated repository', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openSystem(user, 'Customer Support RAG');
    expect(await within(panel()).findByText(/No repository is associated with Customer Support RAG/)).toBeInTheDocument();
    expect(within(panel()).queryByText(/SYNTHETIC FIXTURE/)).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: /Inspect source metadata/ })).not.toBeInTheDocument();
  });

  it('requests only GET metadata for the selected system through the application API', async () => {
    const fn = fakeBackend();
    const user = userEvent.setup();
    await openSystem(user);
    await within(panel()).findByText('Succeeded');
    const calls = fn.mock.calls.map(([u, init]) => [String(u), (init as RequestInit | undefined)?.method ?? 'GET']);
    const te = calls.filter(([u]) => u.includes('/technical-evidence/'));
    expect(te).toEqual([['/api/technical-evidence/github?systemId=AI-002', 'GET']]);
    expect(calls.some(([u]) => /github\.com|api\.github/.test(u))).toBe(false);
  });

  it('Inspect source metadata → return restores focus, and Pulse context survives', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openSystem(user, 'Claims Decision Agent', async () => {
      await user.type(screen.getByLabelText('Search AI systems by name, owner or ID'), 'Claims');
    });
    await user.click(await within(panel()).findByRole('button', { name: 'Inspect source metadata →' }));
    expect(screen.getByRole('heading', { name: `Source metadata · ${REPO}` })).toHaveFocus();
    expect(fact('Latest default-branch commit SHA')).toHaveTextContent(SHA);
    expect(fact('Association basis')).toHaveTextContent(BASIS);
    expect(fact('Not collected')).toHaveTextContent(/author identities.*secrets/);
    await user.click(screen.getByRole('button', { name: '← Back to connected evidence summary' }));
    expect(screen.getByRole('button', { name: 'Inspect source metadata →' })).toHaveFocus();
    // Escape also returns.
    await user.click(screen.getByRole('button', { name: 'Inspect source metadata →' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Inspect source metadata →' })).toHaveFocus();
    // The system detail and the Pulse filter are still in place.
    expect(screen.getByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '← Back to AI Governance Pulse' }));
    expect(screen.getByLabelText('Search AI systems by name, owner or ID')).toHaveValue('Claims');
  });

  it('refresh: a failed refresh keeps the last observation and says so; a later refresh recovers', async () => {
    fakeBackend([(id) => evidenceFor(id), 'down', (id) => evidenceFor(id, { observedAt: '2026-11-28T13:00:00.000Z' })]);
    const user = userEvent.setup();
    await openSystem(user);
    await within(panel()).findByText('Succeeded');
    await user.click(screen.getByRole('button', { name: 'Refresh connected technical evidence for Claims Decision Agent' }));
    expect(await within(panel()).findByText(/Refresh failed: The application API could not be reached\. Showing metadata observed at/)).toBeInTheDocument();
    expect(fact('Latest default-branch commit')).toHaveTextContent('c0ffee0');
    await user.click(screen.getByRole('button', { name: 'Refresh connected technical evidence for Claims Decision Agent' }));
    await waitFor(() => expect(within(panel()).queryByText(/Refresh failed/)).not.toBeInTheDocument());
  });

  it('initial request failure shows an unavailable state without metadata', async () => {
    fakeBackend(['down']);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText(/Connected technical evidence unavailable: The application API could not be reached/)).toBeInTheDocument();
    expect(within(panel()).queryByText(REPO)).not.toBeInTheDocument();
  });

  it('missing workflow data and provider failures are stated, never filled in', async () => {
    fakeBackend([(id) => evidenceFor(id, { latestWorkflowRun: { available: false, reason: 'No workflow runs are recorded for the default branch (master).' }, commitAssociation: { state: 'NO_RUN', message: 'No workflow run was returned for the default branch (master). No CI result is available for the latest commit.' } })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText('No workflow runs are recorded for the default branch (master).')).toBeInTheDocument();
    expect(fact('Workflow commit association')).toHaveTextContent(/^No workflow runNo workflow run was returned for the default branch \(master\)/);
    expect(within(panel()).queryByText('Succeeded')).not.toBeInTheDocument();
  });

  it('provider failure: GitHub source unavailable, metadata not retrieved', async () => {
    fakeBackend([(id) => evidenceFor(id, { observedAt: '2026-11-28T12:00:00.000Z', repository: null, latestCommit: null, latestWorkflowRun: null, commitAssociation: { state: 'NOT_VERIFIABLE', message: 'Commit association cannot be verified: the default branch was not verified, so no commit or workflow run was read.' }, connector: connector({ status: 'CONNECTION_ERROR', error: 'Unable to complete the GitHub request.', lastSuccessfulFetchAt: null, lastFailedFetchAt: '2026-11-28T12:00:00.000Z' }) })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText(/GitHub source unavailable: Unable to complete the GitHub request\./)).toBeInTheDocument();
    expect(fact('Latest default-branch commit')).toHaveTextContent('Not retrieved');
    expect(fact('Latest workflow run (default branch)')).toHaveTextContent('Not retrieved');
    expect(fact('Default branch')).toHaveTextContent(/^Not verified/);
    expect(fact('Workflow commit association')).toHaveTextContent(/^Not verifiable/);
    expect(fact('Connector status')).toHaveTextContent(/^UnavailableLast success none · last failure /);
  });

  it('disabled connector (live not authorized) shows not configured and no data', async () => {
    fakeBackend([(id) => evidenceFor(id, { observedAt: null, repository: null, latestCommit: null, latestWorkflowRun: null, commitAssociation: null, source: { kind: 'none', label: 'No source (connector not configured)' }, connector: connector({ mode: 'disabled', configured: false, status: 'NOT_CONFIGURED', error: 'Live mode requested, but live access has not been explicitly authorized.', lastSuccessfulFetchAt: null, sourceKind: 'none', sourceLabel: 'No source (connector not configured)' }) })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText(/GitHub connector not configured: Live mode requested, but live access has not been explicitly authorized\./)).toBeInTheDocument();
    expect(within(panel()).queryByText(/SYNTHETIC FIXTURE|AUTHORIZED LIVE/)).not.toBeInTheDocument();
  });

  it('labels authorized live metadata distinctly from fixtures', async () => {
    fakeBackend([(id) => evidenceFor(id, { source: { kind: 'authorized-live', label: 'Authorized live read-only GitHub metadata' }, connector: connector({ mode: 'live', sourceKind: 'authorized-live', sourceLabel: 'Authorized live read-only GitHub metadata' }) })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText('● AUTHORIZED LIVE METADATA')).toBeInTheDocument();
    expect(within(panel()).queryByText(/SYNTHETIC FIXTURE/)).not.toBeInTheDocument();
    expect(fact('Data source')).toHaveTextContent('Authorized live read-only GitHub metadata');
  });

  it('renders untrusted metadata as text and rejects malformed responses', async () => {
    const xss = '<img src=x onerror="window.__qw06xss=1">Deploy';
    fakeBackend([(id) => evidenceFor(id, { latestCommit: { sha: SHA, shortSha: SHA.slice(0, 7), branch: 'master', committedAt: null, subject: xss } }), () => ({ systemId: 'AI-002', association: { state: 'associated' } })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText(new RegExp('Deploy'))).toBeInTheDocument();
    expect(fact('Latest default-branch commit')).toHaveTextContent(xss);
    expect(panel().querySelector('img')).toBeNull();
    expect((window as unknown as Record<string, unknown>).__qw06xss).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Refresh connected technical evidence for Claims Decision Agent' }));
    expect(await within(panel()).findByText(/unexpected shape, so it was not shown/)).toBeInTheDocument();
  });
});

describe('QUICKWIN-06 CI provenance (default branch and commit association)', () => {
  it('matching commit: default branch, latest commit, workflow and "Same commit" association are shown without approval wording', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openSystem(user);
    await within(panel()).findByText('Succeeded');
    expect(fact('Default branch')).toHaveTextContent('master');
    expect(fact('Latest default-branch commit')).toHaveTextContent('c0ffee0');
    expect(fact('Latest workflow run (default branch)')).toHaveTextContent('ran on commit c0ffee0');
    expect(fact('Workflow commit association')).toHaveTextContent(/^Same commitThe workflow run executed against the displayed latest default-branch commit\. Its result describes CI only\./);
    expect(fact('Observed')).toHaveTextContent(/2026/);
    expect(fact('Data source')).toHaveTextContent('Synthetic fixture (not retrieved from GitHub)');
    expect(within(panel()).queryByText(/does not verify the displayed latest commit/)).not.toBeInTheDocument();
    expect(within(panel()).queryByText(/\b(approved|certified|compliant)\b/i)).not.toBeInTheDocument();
  });

  it('different commit: warns that the workflow result does not verify the displayed latest commit, and still shows the run', async () => {
    const msg = 'This workflow result does not verify the displayed latest commit: it ran against a different commit (bada550) on the default branch.';
    fakeBackend([(id) => evidenceFor(id, { latestWorkflowRun: { available: true, name: 'CI', status: 'completed', conclusion: 'success', result: 'Succeeded', updatedAt: '2026-11-26T09:15:10.000Z', headSha: OLD_SHA, headShortSha: OLD_SHA.slice(0, 7), headBranch: 'master' }, commitAssociation: { state: 'DIFFERENT_COMMIT', message: msg } })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText(`⚠ ${msg}`)).toHaveAttribute('role', 'status');
    expect(fact('Workflow commit association')).toHaveTextContent(/^Different commit/);
    expect(fact('Latest default-branch commit')).toHaveTextContent('c0ffee0');
    expect(fact('Latest workflow run (default branch)')).toHaveTextContent(/^Succeeded CI.*ran on commit bada550/);
    await user.click(within(panel()).getByRole('button', { name: 'Inspect source metadata →' }));
    expect(fact('Run head commit SHA')).toHaveTextContent(OLD_SHA);
    expect(fact('Latest default-branch commit SHA')).toHaveTextContent(SHA);
    expect(fact('Commit association')).toHaveTextContent(/^DIFFERENT_COMMIT · Different commit/);
    expect(fact('Run updated / head branch')).toHaveTextContent(/master$/);
  });

  it('no workflow run: honest unavailable state, no CI result shown', async () => {
    fakeBackend([(id) => evidenceFor(id, { latestWorkflowRun: { available: false, reason: 'No workflow runs are recorded for the default branch (master).' }, commitAssociation: { state: 'NO_RUN', message: 'No workflow run was returned for the default branch (master). No CI result is available for the latest commit.' } })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText('No workflow runs are recorded for the default branch (master).')).toBeInTheDocument();
    expect(fact('Workflow commit association')).toHaveTextContent(/^No workflow run/);
    expect(within(panel()).queryByText(/Succeeded|Same commit/)).not.toBeInTheDocument();
  });

  it('unknown association state from the API is rejected, not rendered', async () => {
    fakeBackend([(id) => evidenceFor(id, { commitAssociation: { state: 'VERIFIED', message: 'Looks good' } })]);
    const user = userEvent.setup();
    await openSystem(user);
    expect(await within(panel()).findByText(/unexpected shape, so it was not shown/)).toBeInTheDocument();
    expect(within(panel()).queryByText('Looks good')).not.toBeInTheDocument();
  });
});

describe('QUICKWIN-06 connector status in Monitoring', () => {
  it('shows connector status in Source health and creates no governance signal from it', async () => {
    fakeBackend([(id) => evidenceFor(id)], connector({ status: 'CONNECTION_ERROR', error: 'Unable to complete the GitHub request.', lastSuccessfulFetchAt: null, lastFailedFetchAt: '2026-11-28T12:00:00.000Z' }));
    const user = userEvent.setup();
    render(<App />);
    await user.click(nav(/^Monitoring$/));
    const dt = await screen.findByText('GitHub connector', { selector: '.mon-health-facts dt' });
    await waitFor(() => expect(dt.nextElementSibling).toHaveTextContent(/^Configured · synthetic fixture · Unavailable/));
    expect(dt.nextElementSibling).toHaveTextContent('last success none');
    expect(screen.getByText('External platforms', { selector: 'dt' }).nextElementSibling).toHaveTextContent(/^None connected/);
    expect(await screen.findByText(/No signals: every loaded evidence record is recorded as Verified/)).toBeInTheDocument();
  });
});
