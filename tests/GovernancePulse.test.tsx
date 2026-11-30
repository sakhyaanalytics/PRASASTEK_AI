import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import GovernancePulse from '../src/GovernancePulse.tsx';
import App from '../src/App.tsx';

const SYSTEMS = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'Answers based on governed knowledge', owner: 'Maya Chen', type: 'RAG Application', model: 'Claude via Bedrock', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'Claims triage', owner: 'Avery Lewis', type: 'Agentic AI', model: 'Claude via Bedrock', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'Candidate assessment demo', owner: 'Jordan Patel', type: 'Generative AI', model: 'Synthetic model', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const EVIDENCE = [
  { id: 'EV-102', name: 'Customer Support Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' },
  { id: 'EV-115', name: 'Claims Tool Authorization Results', system: 'AI-002', control: 'AGT-AUTH-01', status: 'Review', type: 'PDF' },
  { id: 'EV-121', name: 'HR Fairness Evaluation', system: 'AI-003', control: 'AI-FAIR-03', status: 'Expired', type: 'PDF' },
];
const AUDIT = [{ id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: '2026-11-28T10:00:00.000Z' }];
const HEALTH = { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false };

function state(overrides: Record<string, unknown> = {}) {
  return { systems: SYSTEMS, evidence: EVIDENCE, audit: AUDIT, approvalStatus: 'PENDING', alertRaised: false, pending: null, ...overrides };
}
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response;

/** Routes /api/health and /api/state; any value may be a Response, a function, or 'network' to reject. */
function mockApi(routes: { health?: unknown; state?: unknown }) {
  const fn = vi.fn(async (url: string) => {
    const key = url.endsWith('/api/health') ? 'health' : url.endsWith('/api/state') ? 'state' : null;
    const v = key ? routes[key] : undefined;
    if (v === 'network') throw new TypeError('Failed to fetch');
    if (typeof v === 'function') return (v as () => Response | Promise<Response>)();
    return v ?? json({ error: 'not found' }, 404);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

async function renderReady() {
  render(<GovernancePulse />);
  await screen.findByRole('heading', { name: 'AI systems portfolio' });
}

describe('AI Governance Pulse', () => {
  it('shows a loading state before data arrives', async () => {
    let release: (r: Response) => void = () => {};
    mockApi({ health: json(HEALTH), state: () => new Promise<Response>((r) => { release = r; }) });
    render(<GovernancePulse />);
    expect(screen.getByRole('status')).toHaveTextContent(/Loading governance records/);
    release(json(state()));
    expect(await screen.findByRole('heading', { name: 'AI systems portfolio' })).toBeInTheDocument();
  });

  it('renders KPIs computed from API records with DEMO DATA labeling and honest unsupported states', async () => {
    mockApi({ health: json(HEALTH), state: json(state()) });
    await renderReady();
    expect(screen.getAllByText('DEMO DATA').length).toBeGreaterThan(0);
    const kpi = (label: string) => screen.getByText(label, { selector: '.cc-kpi-top span' }).closest('article') as HTMLElement;
    expect(within(kpi('Registered AI systems')).getByText('3')).toBeInTheDocument();
    expect(within(kpi('Risk posture')).getByText('2')).toBeInTheDocument();
    expect(within(kpi('Control coverage')).getByText('Not yet assessed')).toBeInTheDocument();
    expect(within(kpi('Open findings')).getByText('Not available')).toBeInTheDocument();
    expect(kpi('Evidence status')).toHaveTextContent('1 / 3');
    expect(within(kpi('API health')).getByText('Connected')).toBeInTheDocument();
    expect(screen.queryByText(/\d+%/, { selector: '.cc-kpi strong' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Risk distribution' })).getByRole('button', { name: 'Critical: 1 system (33%). Filter table by Critical' })).toBeInTheDocument();
    expect(screen.getByText('Restricted RAG source access denied')).toBeInTheDocument();
  });

  it('shows an empty state with zero records', async () => {
    mockApi({ health: json(HEALTH), state: json(state({ systems: [], evidence: [], audit: [] })) });
    await renderReady();
    expect(screen.getByText('No AI systems are registered yet')).toBeInTheDocument();
    expect(screen.getAllByText('No AI systems to chart')).toHaveLength(2);
    expect(screen.getByText('No activity records returned by the API')).toBeInTheDocument();
  });

  it('shows an error state (no figures) when the API is unreachable, and recovers on retry', async () => {
    const fetchMock = mockApi({ health: 'network', state: 'network' });
    render(<GovernancePulse />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Governance data unavailable/);
    expect(screen.queryByText('Registered AI systems')).toBeNull();
    fetchMock.mockImplementation(async (url: string) => json(url.endsWith('/health') ? HEALTH : state()));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'AI systems portfolio' })).toBeInTheDocument();
  });

  it('treats a malformed /state response as an error rather than rendering it', async () => {
    mockApi({ health: json(HEALTH), state: json({ systems: 'nope' }) });
    render(<GovernancePulse />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/unexpected shape/);
  });

  it('refresh re-fetches, keeps last good data and reports failure; health becomes Unavailable', async () => {
    const fetchMock = mockApi({ health: json(HEALTH), state: json(state()) });
    await renderReady();
    const before = fetchMock.mock.calls.length;
    fetchMock.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    await userEvent.setup().click(screen.getByRole('button', { name: /Refresh/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Refresh failed/);
    // QUICKWIN-07: refresh re-reads health, state and the persistent assessment history — nothing else.
    expect(fetchMock.mock.calls.slice(before).map(([u]) => String(u).replace(/^.*\/api/, '/api').replace(/\?.*$/, '')).sort()).toEqual(['/api/governance/assessment-history', '/api/health', '/api/state']);
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText('Claims Decision Agent', { selector: 'td b' })).toBeInTheDocument();
  });

  it('search, risk filter, status filter and reset work on the table', async () => {
    mockApi({ health: json(HEALTH), state: json(state()) });
    await renderReady();
    const user = userEvent.setup();
    const table = () => screen.getByRole('table');
    await user.type(screen.getByRole('searchbox', { name: /Search AI systems/ }), 'claims');
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    await user.clear(screen.getByRole('searchbox', { name: /Search AI systems/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by risk level' }), 'Critical');
    expect(within(table()).getByText('HR Screening Copilot')).toBeInTheDocument();
    expect(within(table()).queryByText('Customer Support RAG')).toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by governance status' }), 'Approved');
    expect(screen.getByText('No systems match these filters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(within(table()).getAllByRole('row')).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: /High: 1 system.*Filter table by High/ }));
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
  });

  it('opens a system detail view with its real record and returns to the dashboard', async () => {
    mockApi({ health: json(HEALTH), state: json(state()) });
    await renderReady();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'View details for HR Screening Copilot' }));
    const detail = screen.getByRole('region', { name: 'HR Screening Copilot' });
    expect(detail).toHaveTextContent('Jordan Patel');
    expect(detail).toHaveTextContent('Critical');
    expect(detail).toHaveTextContent('Blocked');
    expect(detail).toHaveTextContent('HR Fairness Evaluation');
    expect(detail).toHaveTextContent('Evidence EV-121 expired');
    await user.click(screen.getByRole('button', { name: /Back to AI Governance Pulse/ }));
    expect(screen.getByRole('heading', { name: 'AI systems portfolio' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View details for HR Screening Copilot' })).toHaveFocus();
  });

  it('labels the source as unverified (not DEMO, not live) when health does not declare a mode', async () => {
    mockApi({ health: 'network', state: json(state()) });
    await renderReady();
    expect(screen.getAllByText('SOURCE UNVERIFIED').length).toBeGreaterThan(0);
    expect(screen.queryByText('DEMO DATA')).toBeNull();
    expect(screen.queryByText(/LIVE/)).toBeNull();
  });

  it('renders untrusted names and metadata as inert text, ignoring unexpected fields', async () => {
    const evil = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>';
    mockApi({ health: json(HEALTH), state: json(state({
      systems: [{ ...SYSTEMS[0], name: evil, owner: '<b>bold</b>', __proto_extra: '<svg onload=alert(1)>', html: '<iframe>' }],
      evidence: [], audit: [{ ...AUDIT[0], description: '<a href="javascript:alert(1)">x</a>' }],
    })) });
    const { container } = render(<GovernancePulse />);
    await screen.findByRole('heading', { name: 'AI systems portfolio' });
    expect(screen.getAllByText(evil).length).toBeGreaterThan(0);
    expect(screen.getByText('<b>bold</b>', { selector: 'td' })).toBeInTheDocument();
    expect(container.querySelector('img, script, iframe, svg, a[href]')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('is read-only: only GET requests, no role or credential sent', async () => {
    const fetchMock = mockApi({ health: json(HEALTH), state: json(state()) });
    render(<StrictMode><GovernancePulse /></StrictMode>);
    await screen.findByRole('heading', { name: 'AI systems portfolio' });
    for (const [, init] of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(init.method).toBe('GET');
      expect(init.body).toBeUndefined();
    }
  });

  it('is reachable from the application navigation', async () => {
    mockApi({ health: json(HEALTH), state: json(state()) });
    render(<App />);
    await userEvent.setup().click(screen.getByRole('button', { name: /AI Governance Pulse/ }));
    expect(await screen.findByRole('heading', { name: 'AI Governance Pulse', level: 1 })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AI systems portfolio' })).toBeInTheDocument());
  });
});
