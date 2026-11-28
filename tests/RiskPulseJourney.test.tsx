import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-02 — Risk & Controls → assessment → AI Governance Pulse → related activity → return.
// The fake backend below mirrors server/index.mjs: POST /api/risk/evaluate appends one RISK event
// (`<id> evaluated: <DECISION>`) to an in-memory ledger and does NOT modify system records;
// GET /api/state returns the current ledger. Nothing on the Pulse is asserted from client state.

type Sys = { id: string; name: string; purpose: string; owner: string; type: string; model: string; risk: string; status: string; evidence: number };
type Evt = { id: string; type: string; description: string; outcome: string; at: string };

const baseSystems = (): Sys[] => [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'p', owner: 'Jordan Patel', type: 'Generative AI', model: 'm', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const EVIDENCE = [{ id: 'EV-115', name: 'Claims Tool Authorization Results', system: 'AI-002', control: 'AGT-AUTH-01', status: 'Review', type: 'PDF' }];
const DECISIONS: Record<string, string> = { 'AI-001': 'ELIGIBLE_FOR_APPROVAL', 'AI-002': 'REVIEW_REQUIRED', 'AI-003': 'BLOCKED' };
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

interface FakeOptions {
  evaluate?: (systemId: string) => Response | Promise<Response> | 'default';
  /** Optional authoritative change applied by the backend after an assessment. */
  afterEvaluate?: (systems: Sys[]) => void;
  recordEvent?: boolean;
  audit?: Evt[];
}
function fakeBackend(opts: FakeOptions = {}) {
  const db = { systems: baseSystems(), audit: [...(opts.audit ?? [{ id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: '2026-11-28T09:00:00.000Z' }])] };
  let counter = 4100;
  const calls = { evaluate: 0, state: 0 };
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/health')) return json(200, { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false });
    if (url.endsWith('/api/state')) {
      calls.state += 1;
      return json(200, { systems: db.systems.map(s => ({ ...s })), evidence: EVIDENCE, audit: [...db.audit], approvalStatus: 'PENDING', alertRaised: false, pending: null });
    }
    if (url.endsWith('/api/risk/evaluate')) {
      calls.evaluate += 1;
      const { systemId } = JSON.parse(String(init?.body));
      const custom = opts.evaluate?.(systemId);
      if (custom && custom !== 'default') return custom;
      const decision = DECISIONS[systemId];
      if (opts.recordEvent !== false) {
        db.audit.unshift({ id: `EVT-${++counter}`, type: 'RISK', description: `${systemId} evaluated: ${decision}`, outcome: decision === 'BLOCKED' ? 'DENIED' : 'REVIEW', at: new Date(Date.UTC(2026, 10, 28, 10, counter - 4100)).toISOString() });
      }
      opts.afterEvaluate?.(db.systems);
      return json(200, { systemId, legalGate: 'CLEARED_FOR_DEMO', controlGate: 'OPEN_FINDINGS', authorizationGate: 'NOT_AUTHORIZED', decision, policyVersion: 'demo-v1' });
    }
    return json(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fn);
  return { db, calls, fn };
}

const nav = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
const riskPicker = () => document.querySelector('select.cc-picker') as HTMLSelectElement;

async function runAssessment(user: ReturnType<typeof userEvent.setup>, systemId: string) {
  await user.click(nav(/Risk & Controls/));
  await screen.findByRole('heading', { name: /Three independent governance gates/i });
  await user.selectOptions(riskPicker(), systemId);
  await user.click(screen.getByRole('button', { name: 'Re-run deterministic assessment' }));
}
const assessmentPanel = async () => (await screen.findByRole('heading', { name: 'Latest risk assessment' })).closest('section') as HTMLElement;
const portfolioRow = (systemId: string) => within(screen.getByRole('table')).getByText(new RegExp(`^${systemId} ·`)).closest('tr') as HTMLElement;

describe('QUICKWIN-02 risk assessment → Governance Pulse', () => {
  it('runs one assessment, confirms it, and shows the recorded API event on a freshly fetched Pulse', async () => {
    const { calls, fn } = fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await runAssessment(user, 'AI-002');

    const confirm = await screen.findByText(/Assessment recorded for/);
    const strip = confirm.closest('[role="status"]') as HTMLElement;
    expect(strip).toHaveTextContent('Assessment recorded for Claims Decision Agent (AI-002): REVIEW_REQUIRED · policy demo-v1');
    expect(strip).toHaveTextContent(/does not change registry risk tiers or statuses/);
    expect(strip).not.toHaveTextContent(/improv|compliant|compliance increased/i);
    expect(calls.evaluate).toBe(1);
    const evaluateCall = fn.mock.calls.find(([u]) => String(u).endsWith('/api/risk/evaluate'))!;
    expect(JSON.parse(String(evaluateCall[1]?.body))).toEqual({ systemId: 'AI-002' });

    const stateCallsBefore = calls.state;
    await user.click(within(strip).getByRole('button', { name: 'View in Governance Pulse →' }));
    const panel = await assessmentPanel();
    expect(calls.state).toBeGreaterThan(stateCallsBefore);
    expect(within(panel).getByText('AI-002 evaluated: REVIEW_REQUIRED')).toBeInTheDocument();
    expect(within(panel).getByText(/Recorded in API ledger as EVT-4101/)).toBeInTheDocument();
    expect(panel).toHaveTextContent(/in-memory ledger \(cleared when the API restarts\)/);
    expect(screen.getByRole('heading', { name: 'Latest risk assessment' })).toHaveFocus();

    // Recent activity shows the same event, marked and linked to the provable system.
    const activity = screen.getByText('Recent governance activity').closest('section') as HTMLElement;
    const item = within(activity).getByText('AI-002 evaluated: REVIEW_REQUIRED').closest('li') as HTMLElement;
    expect(within(item).getByText('Your latest assessment')).toBeInTheDocument();
    expect(within(item).getByRole('button', { name: /View details for Claims Decision Agent \(related to event EVT-4101\)/ })).toBeInTheDocument();

    // DEMO DATA labeling still comes from the backend's declared synthetic mode.
    expect(screen.getAllByText('DEMO DATA').length).toBeGreaterThan(0);
  });

  it('keeps risk and status unchanged when the authoritative records did not change', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await runAssessment(user, 'AI-002');
    await user.click(await screen.findByRole('button', { name: 'View in Governance Pulse →' }));
    const panel = await assessmentPanel();
    expect(within(panel).getByText('High')).toBeInTheDocument();
    expect(within(panel).getByText('Review', { selector: '.pulse-pill' })).toBeInTheDocument();
    const row = portfolioRow('AI-002');
    expect(within(row).getByText('High')).toBeInTheDocument();
    expect(within(row).getByText('Review')).toBeInTheDocument();
  });

  it('shows an updated risk value only because the authoritative API state changed', async () => {
    fakeBackend({ afterEvaluate: (systems) => { systems[1].risk = 'Critical'; } });
    render(<App />);
    const user = userEvent.setup();
    await runAssessment(user, 'AI-002');
    await user.click(await screen.findByRole('button', { name: 'View in Governance Pulse →' }));
    const panel = await assessmentPanel();
    expect(within(panel).getByText('Critical')).toBeInTheDocument();
    expect(within(portfolioRow('AI-002')).getByText('Critical')).toBeInTheDocument();
    const attention = screen.getByText('Systems requiring attention').closest('section') as HTMLElement;
    const item = within(attention).getByRole('button', { name: 'Claims Decision Agent' }).closest('li') as HTMLElement;
    expect(within(item).getByText('Critical risk')).toBeInTheDocument();
    expect(within(item).queryByText('High risk')).not.toBeInTheDocument();
  });

  it('lets the user inspect the affected system and return to Risk & Controls with the same system selected', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await runAssessment(user, 'AI-002');
    await user.click(await screen.findByRole('button', { name: 'View in Governance Pulse →' }));
    const panel = await assessmentPanel();

    await user.click(within(panel).getByRole('button', { name: 'Claims Decision Agent (AI-002) →' }));
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '← Back to AI Governance Pulse' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Claims Decision Agent (AI-002) →' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: '← Back to Risk & Controls' }));
    expect(await screen.findByRole('heading', { name: /Three independent governance gates/i })).toBeInTheDocument();
    expect(riskPicker().value).toBe('AI-002');
    expect(screen.getByText(/Assessment recorded for/)).toBeInTheDocument();
  });

  it('preserves Pulse filters across navigation', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await user.click(nav(/AI Governance Pulse/));
    await screen.findByRole('heading', { name: 'AI systems portfolio' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by risk level' }), 'High');
    await user.type(screen.getByRole('searchbox', { name: /Search AI systems/ }), 'Claims');
    await user.click(nav(/Risk & Controls/));
    await screen.findByRole('heading', { name: /Three independent governance gates/i });
    await user.click(nav(/AI Governance Pulse/));
    await screen.findByRole('heading', { name: 'AI systems portfolio' });
    expect(screen.getByRole('combobox', { name: 'Filter by risk level' })).toHaveValue('High');
    expect(screen.getByRole('searchbox', { name: /Search AI systems/ })).toHaveValue('Claims');
    expect(screen.getByText('Showing 1 of 3 systems')).toBeInTheDocument();
  });

  it('on failure shows the error, no success confirmation, no Pulse assessment, and allows a safe retry', async () => {
    let fail = true;
    const { db, calls } = fakeBackend({ evaluate: () => (fail ? json(500, { error: 'Internal failure detail' }) : 'default') });
    render(<App />);
    const user = userEvent.setup();
    await runAssessment(user, 'AI-002');

    expect(await screen.findByRole('alert')).toHaveTextContent('The risk assessment request was rejected. No risk decision was recorded.');
    expect(screen.queryByText(/Internal failure detail/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Assessment recorded for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View in Governance Pulse →' })).not.toBeInTheDocument();
    expect(db.audit.some(e => e.type === 'RISK')).toBe(false);

    await user.click(nav(/AI Governance Pulse/));
    await screen.findByRole('heading', { name: 'AI systems portfolio' });
    expect(screen.queryByRole('heading', { name: 'Latest risk assessment' })).not.toBeInTheDocument();
    expect(screen.queryByText('Your latest assessment')).not.toBeInTheDocument();

    fail = false;
    await user.click(nav(/Risk & Controls/));
    const retry = await screen.findByRole('button', { name: 'Re-run deterministic assessment' });
    expect(retry).toBeEnabled();
    await user.click(retry);
    expect(await screen.findByText(/Assessment recorded for/)).toBeInTheDocument();
    expect(calls.evaluate).toBe(2);
  });

  it('clears a previous success confirmation when a later assessment fails', async () => {
    let fail = false;
    fakeBackend({ evaluate: () => (fail ? json(500, { error: 'x' }) : 'default') });
    render(<App />);
    const user = userEvent.setup();
    await runAssessment(user, 'AI-002');
    expect(await screen.findByText(/Assessment recorded for/)).toBeInTheDocument();
    fail = true;
    await user.click(screen.getByRole('button', { name: 'Re-run deterministic assessment' }));
    await screen.findByRole('alert');
    expect(screen.queryByText(/Assessment recorded for/)).not.toBeInTheDocument();
  });

  it('says so, rather than substituting another event, when no matching ledger event is returned', async () => {
    fakeBackend({ recordEvent: false });
    render(<App />);
    const user = userEvent.setup();
    await runAssessment(user, 'AI-002');
    await user.click(await screen.findByRole('button', { name: 'View in Governance Pulse →' }));
    const panel = await assessmentPanel();
    expect(panel).toHaveTextContent('no matching event is present in the latest API records');
    expect(screen.queryByText('Your latest assessment')).not.toBeInTheDocument();
  });

  it('submits only one assessment for rapid duplicate clicks', async () => {
    let release: (r: Response) => void = () => {};
    const { calls } = fakeBackend({ evaluate: () => new Promise<Response>(r => { release = r; }) });
    render(<App />);
    const user = userEvent.setup();
    await user.click(nav(/Risk & Controls/));
    const btn = await screen.findByRole('button', { name: 'Re-run deterministic assessment' });
    act(() => {
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(calls.evaluate).toBe(1);
    release(json(200, { systemId: 'AI-001', legalGate: 'CLEARED_FOR_DEMO', controlGate: 'PASSED', authorizationGate: 'APPROVED_DEMO', decision: 'ELIGIBLE_FOR_APPROVAL', policyVersion: 'demo-v1' }));
    expect(await screen.findByText(/Assessment recorded for/)).toBeInTheDocument();
  });

  it('renders untrusted event text literally and never links events to unknown systems', async () => {
    fakeBackend({
      audit: [
        { id: 'EVT-9001', type: 'RISK', description: 'AI-002 evaluated: BLOCKED<img src=x onerror="window.__pwned=1">', outcome: 'DENIED', at: '2026-11-28T09:02:00.000Z' },
        { id: 'EVT-9002', type: 'RISK', description: 'AI-999 evaluated: BLOCKED', outcome: 'DENIED', at: '2026-11-28T09:01:00.000Z' },
      ],
    });
    render(<App />);
    const user = userEvent.setup();
    await user.click(nav(/AI Governance Pulse/));
    await screen.findByRole('heading', { name: 'AI systems portfolio' });
    const activity = screen.getByText('Recent governance activity').closest('section') as HTMLElement;
    expect(within(activity).getByText('AI-002 evaluated: BLOCKED<img src=x onerror="window.__pwned=1">')).toBeInTheDocument();
    expect(activity.querySelector('img')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    expect(within(activity).queryByRole('button', { name: /View details/ })).not.toBeInTheDocument();
  });
});
