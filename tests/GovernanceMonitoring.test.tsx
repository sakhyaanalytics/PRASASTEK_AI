import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-05 — Governance Monitoring. The fake backend mirrors the unchanged /api/health and
// /api/state contracts of server/index.mjs. Signals must come only from these records.

const AT = '2026-11-28T10:00:00.000Z';
const SYSTEMS = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
];
const XSS_NAME = '<img src=x onerror="window.__qw05xss=1">Bias Report';
const XSS_EVENT = '<script>window.__qw05xss=2</script>note';
const EVIDENCE = [
  { id: 'EV-102', name: 'Customer Support Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' },
  { id: 'EV-115', name: 'Claims Tool Authorization Results', system: 'AI-002', control: 'AGT-AUTH-01', status: 'Review', type: 'PDF' },
  { id: 'EV-116', name: 'Claims Oversight Plan', system: 'AI-002', control: 'AGT-HITL-02', status: 'Expired', type: 'DOCX' },
  { id: 'EV-900', name: XSS_NAME, system: 'AI-099', control: '', status: 'Quarantined', type: 'CSV' },
];
const AUDIT = [
  { id: 'EVT-4102', type: 'RISK', description: 'AI-777 evaluated: BLOCKED', outcome: 'DENIED', at: AT },
  { id: 'EVT-4101', type: 'RISK', description: 'AI-002 evaluated: REVIEW_REQUIRED', outcome: 'REVIEW', at: AT },
  { id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: AT },
  { id: 'EVT-4002', type: 'REGISTRY', description: XSS_EVENT, outcome: 'INFO', at: AT },
];
type State = Record<string, unknown>;
const STATE: State = { systems: SYSTEMS, evidence: EVIDENCE, audit: AUDIT, approvalStatus: 'PENDING', alertRaised: false, pending: null };
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;
const HEALTH = { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false };

/** Each call to /api/state takes the next queued response (the last one repeats). */
function fakeBackend({ states = [STATE as State | 'down'], health = 'ok' as 'ok' | 'down' } = {}) {
  let n = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/api/health')) {
      if (health === 'down') throw new TypeError('Failed to fetch');
      return json(200, HEALTH);
    }
    if (url.endsWith('/api/state')) {
      const s = states[Math.min(n++, states.length - 1)];
      if (s === 'down') throw new TypeError('Failed to fetch');
      return json(200, s);
    }
    return json(404, { error: 'API route not found' });
  }));
}

const nav = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
const table = () => screen.getByRole('table') as HTMLElement;
const rows = () => within(table()).getAllByRole('row').slice(1);
const healthFact = (term: string) => screen.getByText(term, { selector: '.mon-health-facts dt' }).nextElementSibling as HTMLElement;
const summary = () => screen.getByLabelText('Governance summary').textContent;

async function openMonitoring(user: ReturnType<typeof userEvent.setup>, ready = true) {
  render(<App />);
  await user.click(nav(/^Monitoring$/));
  await screen.findByRole('heading', { name: 'Monitoring & Alerts' });
  if (ready) await screen.findByRole('table');
}

describe('QUICKWIN-05 Governance Monitoring — signals from recorded data', () => {
  it('derives evidence and assessment signals only from returned records, with separate summary counts', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);

    expect(rows()).toHaveLength(5); // EV-115, EV-116, EV-900, EVT-4102, EVT-4101
    expect(summary()).toContain('03 Evidence records needing review');
    expect(summary()).toContain('of 4 evidence records');
    expect(summary()).toContain('02 Risk assessment events');
    expect(summary()).toContain('Connected API status');
    // Verified evidence, AUTHZ denials and other ledger events are not signals, incidents or findings.
    expect(within(table()).queryByText(/EV-102/)).not.toBeInTheDocument();
    expect(within(table()).queryByText(/Restricted RAG source access denied/)).not.toBeInTheDocument();
    expect(table().textContent).not.toMatch(/incident|critical|threat|confirmed/i);
  });

  it('shows recorded status, source, association and "Not recorded" time for evidence', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    const row = within(table()).getByText(/^EV-116 ·/).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('Needs Attention');
    expect(row).toHaveTextContent('Evidence status recorded as Expired');
    expect(row).toHaveTextContent('Claims Decision AgentAI-002');
    expect(row).toHaveTextContent('Evidence record · demo API /api/state (synthetic fixture)');
    expect(within(row).getByText('Expired', { selector: 'code' })).toBeInTheDocument();
    expect(within(row).getByText('Not recorded')).toBeInTheDocument();
  });

  it('keeps unknown statuses and unregistered systems unknown, without links', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    const ev900 = within(table()).getByText(/^EV-900 ·/).closest('tr') as HTMLElement;
    expect(ev900).toHaveTextContent('Unknown');
    expect(ev900).toHaveTextContent('AI-099Not in the loaded AI registry');
    const blocked = within(table()).getByText(/^EVT-4102 ·/).closest('tr') as HTMLElement;
    expect(blocked).toHaveTextContent('Risk assessment recorded BLOCKED');
    expect(blocked).toHaveTextContent('AI-777Not in the loaded AI registry');
    expect(within(blocked).queryByRole('button')).not.toBeInTheDocument();
    expect(blocked).toHaveTextContent('No registered system to open');
  });

  it('labels synthetic data, derived signals and the in-memory ledger accurately', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    expect(screen.getByText('● SYNTHETIC DEMO')).toBeInTheDocument();
    expect(screen.getByText('derived demonstration observations')).toBeInTheDocument();
    expect(screen.getByText(/not production monitoring, runtime threat detection or compliance verification/)).toBeInTheDocument();
    expect(screen.getByText(/in-memory demo API ledger · synthetic · cleared when the API restarts/)).toBeInTheDocument();
    expect(healthFact('External platforms')).toHaveTextContent(/^None connected/);
    expect(healthFact('Data source')).toHaveTextContent('Synthetic records from the local API (mode: synthetic-demo)');
    expect(document.body.textContent).not.toMatch(/immutable ledger|durable ledger|real-time surveillance/i);
  });

  it('renders untrusted record values as text', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    expect(within(table()).getByText(new RegExp('EV-900 · ' + XSS_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(screen.getByText(XSS_EVENT)).toBeInTheDocument();
    expect(document.querySelector('main img, main script')).toBeNull();
    expect((window as unknown as Record<string, unknown>).__qw05xss).toBeUndefined();
  });

  it('filters by classification, source type and search', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    await user.selectOptions(screen.getByLabelText('Filter signals by classification'), 'Needs Attention');
    expect(rows().map(r => r.textContent)).toEqual([expect.stringContaining('EV-116'), expect.stringContaining('EVT-4102')]);
    await user.selectOptions(screen.getByLabelText('Filter signals by source type'), 'assessment');
    expect(rows()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await user.type(screen.getByLabelText('Search governance signals'), 'claims decision');
    expect(rows().map(r => r.textContent)).toEqual([expect.stringContaining('EV-115'), expect.stringContaining('EV-116'), expect.stringContaining('EVT-4101')]);
    await user.type(screen.getByLabelText('Search governance signals'), 'zzz');
    expect(screen.getByText('No signals match these filters')).toBeInTheDocument();
  });
});

describe('QUICKWIN-05 Monitoring journeys', () => {
  it('Monitoring → evidence signal → evidence detail → back, with filters and focus restored', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    await user.type(screen.getByLabelText('Search governance signals'), 'EV-11');
    await user.click(screen.getByRole('button', { name: 'Inspect evidence EV-116' }));

    expect(screen.getByRole('heading', { name: 'Claims Oversight Plan', level: 2 })).toHaveFocus();
    expect(document.querySelector('.cc-crumb')).toHaveTextContent('Evidence Vault/EV-116');
    await user.click(screen.getByRole('button', { name: '← Back to Monitoring' }));

    await screen.findByRole('heading', { name: 'Monitoring & Alerts' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect evidence EV-116' })).toHaveFocus());
    expect(screen.getByLabelText('Search governance signals')).toHaveValue('EV-11');
    expect(rows()).toHaveLength(2);
  });

  it('Escape in the evidence detail also returns to Monitoring', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    screen.getByRole('button', { name: 'Inspect evidence EV-115' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Claims Tool Authorization Results', level: 2 })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect evidence EV-115' })).toHaveFocus());
  });

  it('Monitoring → assessment event → associated AI system → back to Monitoring', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    await user.selectOptions(screen.getByLabelText('Filter signals by source type'), 'assessment');
    await user.click(screen.getByRole('button', { name: 'View AI system Claims Decision Agent (AI-002) for event EVT-4101' }));

    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '← Back to Monitoring' }));
    await screen.findByRole('heading', { name: 'Monitoring & Alerts' });
    await waitFor(() => expect(screen.getByRole('button', { name: /for event EVT-4101$/ })).toHaveFocus());
    expect(screen.getByLabelText('Filter signals by source type')).toHaveValue('assessment');
  });

  it('sidebar navigation drops the Monitoring return context', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openMonitoring(user);
    await user.click(screen.getByRole('button', { name: 'Inspect evidence EV-116' }));
    await user.click(nav(/Evidence Vault/));
    expect(screen.queryByRole('button', { name: '← Back to Monitoring' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-116:/ }));
    expect(screen.getByRole('button', { name: '← Back to Evidence Vault' })).toBeInTheDocument();
  });
});

describe('QUICKWIN-05 Monitoring health, refresh, failure and empty states', () => {
  it('reports an unavailable API without signals or invented values', async () => {
    fakeBackend({ states: ['down'], health: 'down' });
    const user = userEvent.setup();
    await openMonitoring(user, false);
    expect(await screen.findByText(/Governance records unavailable: The demo API could not be reached/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(summary()).toContain('Unavailable API status');
    expect(summary()).toContain('— Last successful refresh');
    expect(healthFact('Last successful health check')).toHaveTextContent('None in this session');
    expect(healthFact('Data source')).toHaveTextContent('Not identified');
    expect(healthFact('Material-change alert')).toHaveTextContent('Unknown — state not loaded');
    expect(screen.getByText('Ledger unavailable')).toBeInTheDocument();
  });

  it('keeps the last records and says so when a refresh fails; a later refresh recovers', async () => {
    // The App bootstrap and the Monitoring mount each read /api/state once before the first refresh.
    fakeBackend({ states: [STATE, STATE, 'down', STATE] });
    const user = userEvent.setup();
    await openMonitoring(user);
    await user.click(screen.getByRole('button', { name: '↻ Refresh monitoring data' }));
    expect(await screen.findByText(/Refresh failed: The demo API could not be reached\. Showing records last retrieved at/)).toBeInTheDocument();
    expect(rows()).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: '↻ Refresh monitoring data' }));
    await waitFor(() => expect(screen.queryByText(/Refresh failed/)).not.toBeInTheDocument());
    expect(rows()).toHaveLength(5);
  });

  it('treats a malformed /api/state response as unavailable', async () => {
    fakeBackend({ states: [{ systems: 'oops', evidence: [{ id: 1 }] }] });
    const user = userEvent.setup();
    await openMonitoring(user, false);
    expect(await screen.findByText(/unexpected shape, so they were not used/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows an explicit empty state when nothing needs review', async () => {
    fakeBackend({ states: [{ ...STATE, evidence: [EVIDENCE[0]], audit: [AUDIT[2]] }] });
    const user = userEvent.setup();
    await openMonitoring(user, false);
    expect(await screen.findByText(/No signals: every loaded evidence record is recorded as Verified/)).toBeInTheDocument();
    expect(summary()).toContain('00 Evidence records needing review');
  });

  it('shows a recorded material-change alert with its ledger event', async () => {
    const monitorEvt = { id: 'EVT-4200', type: 'MONITOR', description: 'Material model/configuration change detected', outcome: 'REVIEW', at: AT };
    fakeBackend({ states: [{ ...STATE, alertRaised: true, audit: [monitorEvt, ...AUDIT] }] });
    const user = userEvent.setup();
    await openMonitoring(user);
    const change = screen.getByText('Material AI configuration change detected').closest('.cc-alert') as HTMLElement;
    expect(change).toHaveTextContent('simulated');
    expect(change).toHaveTextContent('ledger event EVT-4200');
    expect(healthFact('Material-change alert')).toHaveTextContent(/^Raised$/);
  });
});
