import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';
import ScrollRegion from '../src/ScrollRegion.tsx';

// QUICKWIN-03 — unified governance UX: truthful Overview figures, Overview ↔ Pulse ↔ system
// detail ↔ Risk & Controls / Evidence Vault navigation with context preservation, no redundant
// success toast, and accessible horizontally scrolling tables. Governance logic is unchanged:
// the fake backend mirrors server/index.mjs and every decision still comes from it.

type Sys = { id: string; name: string; purpose: string; owner: string; type: string; model: string; risk: string; status: string; evidence: number };
const SYSTEMS: Sys[] = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-004', name: 'Forecast Assistant', purpose: 'p', owner: 'Sam Ito', type: 'Generative AI', model: 'm', risk: 'Low', status: 'Approved', evidence: 90 },
];
// Deliberately different from the old hardcoded Overview values (81%, 1/1/1 mix, 04/02/01/01).
const EVIDENCE = [
  { id: 'EV-102', name: 'Customer Support Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' },
  { id: 'EV-115', name: 'Claims Tool Authorization Results', system: 'AI-002', control: 'AGT-AUTH-01', status: 'Review', type: 'PDF' },
  { id: 'EV-116', name: 'Claims Oversight Plan', system: 'AI-002', control: 'AGT-HITL-02', status: 'Expired', type: 'PDF' },
];
const DECISIONS: Record<string, string> = { 'AI-001': 'ELIGIBLE_FOR_APPROVAL', 'AI-002': 'REVIEW_REQUIRED', 'AI-004': 'ELIGIBLE_FOR_APPROVAL' };
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

function fakeBackend({ stateFails = false } = {}) {
  const audit = [{ id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: '2026-11-28T09:00:00.000Z' }];
  let counter = 4100;
  const calls = { evaluate: 0 };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/health')) return json(200, { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false });
    if (url.endsWith('/api/state')) {
      if (stateFails) throw new TypeError('Failed to fetch');
      return json(200, { systems: SYSTEMS.map(s => ({ ...s })), evidence: EVIDENCE, audit: [...audit], approvalStatus: 'PENDING', alertRaised: false, pending: null });
    }
    if (url.endsWith('/api/risk/evaluate')) {
      calls.evaluate += 1;
      const { systemId } = JSON.parse(String(init?.body));
      const decision = DECISIONS[systemId];
      audit.unshift({ id: `EVT-${++counter}`, type: 'RISK', description: `${systemId} evaluated: ${decision}`, outcome: 'REVIEW', at: new Date(Date.UTC(2026, 10, 28, 10, counter - 4100)).toISOString() });
      return json(200, { systemId, legalGate: 'CLEARED_FOR_DEMO', controlGate: 'OPEN_FINDINGS', authorizationGate: 'NOT_AUTHORIZED', decision, policyVersion: 'demo-v1' });
    }
    return json(404, { error: 'API route not found' });
  }));
  return calls;
}

const nav = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
const crumb = () => document.querySelector('.cc-crumb') as HTMLElement;
const riskPicker = () => document.querySelector('select.cc-picker') as HTMLSelectElement;
async function openClaimsDetail(user: ReturnType<typeof userEvent.setup>) {
  await user.click(nav(/AI Governance Pulse/));
  await screen.findByRole('heading', { name: 'AI systems portfolio' });
  await user.click(screen.getByRole('button', { name: 'View details for Claims Decision Agent' }));
  return screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 });
}

describe('QUICKWIN-03 Overview: truthful, source-labelled figures', () => {
  it('computes evidence and portfolio posture from the API records instead of illustrative values', async () => {
    fakeBackend();
    render(<App />);
    await screen.findByText(/Connected to backend/);
    const kpi = screen.getByText('Evidence verified').closest('.cc-kpi') as HTMLElement;
    await waitFor(() => expect(kpi).toHaveTextContent('33%'));
    expect(kpi).toHaveTextContent('1 of 3 evidence records recorded as Verified · synthetic demo API');
    expect(document.body).not.toHaveTextContent('81%');
    expect(document.body).not.toHaveTextContent(/Illustrative example mix|Illustrative figure/);

    const ring = screen.getByRole('img', { name: /Governance status of 3 registered systems/ });
    expect(ring).toHaveAccessibleName('Governance status of 3 registered systems: Approved 2, Review 1');
    expect(ring).toHaveTextContent('3');
    expect(screen.getByText(/Computed from the 3 registry records currently loaded \(synthetic demo API\)/)).toBeInTheDocument();
    expect(screen.queryByText('Live governance activity')).not.toBeInTheDocument();
    expect(screen.getByText('Recent governance activity')).toBeInTheDocument();
    expect(screen.getByText('SYNTHETIC DEMO DATA', { exact: false })).toBeInTheDocument();
  });

  it('labels figures as browser fallback records when the API is unavailable', async () => {
    fakeBackend({ stateFails: true });
    render(<App />);
    await screen.findByText(/Backend data unavailable|unavailable/i);
    const kpi = screen.getByText('Evidence verified').closest('.cc-kpi') as HTMLElement;
    expect(kpi).toHaveTextContent('2 of 4 evidence records recorded as Verified · browser fallback records');
    expect(screen.getByText(/registry records currently loaded \(browser fallback records\)/)).toBeInTheDocument();
  });

  it('gives each table action an accessible, action-accurate name', async () => {
    fakeBackend();
    render(<App />);
    await screen.findByText(/Connected to backend/);
    expect(await screen.findByRole('button', { name: 'Assess risk for Claims Decision Agent' })).toHaveTextContent('Assess risk →');
    expect(screen.queryByRole('button', { name: /^Review →$/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByText(/↗/)).not.toBeInTheDocument();
  });
});

describe('QUICKWIN-03 navigation journeys', () => {
  it('Overview → Governance Pulse via the header action', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open Governance Pulse →' }));
    expect(await screen.findByRole('heading', { name: 'AI Governance Pulse', level: 1 })).toBeInTheDocument();
    expect(nav(/AI Governance Pulse/)).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText(/OPERATIONAL DETAIL/)).toBeInTheDocument();
  });

  it('Pulse → system detail shows a breadcrumb; detail → Risk & Controls preselects the system and returns to the same detail', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await openClaimsDetail(user);
    expect(crumb()).toHaveTextContent(/Workspace\s*\/AI Governance Pulse\/Claims Decision Agent$/);

    await user.click(screen.getByRole('button', { name: 'Open in Risk & Controls →' }));
    expect(await screen.findByRole('heading', { name: /Three independent governance gates/ })).toBeInTheDocument();
    expect(riskPicker().value).toBe('AI-002');
    expect(nav(/Risk & Controls/)).toHaveAttribute('aria-current', 'page');
    expect(crumb()).toHaveTextContent(/Workspace\s*\/Risk & Controls$/);

    await user.click(screen.getByRole('button', { name: '← Back to Claims Decision Agent details' }));
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
    expect(crumb()).toHaveTextContent('Claims Decision Agent');
  });

  it('detail → Risk & Controls → run assessment → Governance Pulse shows the assessment on the dashboard', async () => {
    const calls = fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await openClaimsDetail(user);
    await user.click(screen.getByRole('button', { name: 'Open in Risk & Controls →' }));
    await user.click(await screen.findByRole('button', { name: 'Re-run deterministic assessment' }));

    const strip = (await screen.findByText(/Assessment recorded for/)).closest('[role="status"]') as HTMLElement;
    expect(strip).toHaveTextContent('Claims Decision Agent (AI-002): REVIEW_REQUIRED');
    expect(calls.evaluate).toBe(1);
    expect(document.querySelector('.cc-toast')).toBeNull(); // no redundant toast over the content

    await user.click(within(strip).getByRole('button', { name: 'View in Governance Pulse →' }));
    expect(await screen.findByRole('heading', { name: 'Latest risk assessment' })).toHaveFocus();
    expect(screen.queryByRole('heading', { name: 'Claims Decision Agent', level: 2 })).not.toBeInTheDocument();
  });

  it('detail → Evidence Vault is scoped to the system, can show all, and returns to the detail', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await openClaimsDetail(user);
    await user.click(screen.getByRole('button', { name: 'Open in Evidence Vault →' }));
    expect(await screen.findByRole('heading', { name: 'Evidence Vault' })).toBeInTheDocument();
    const scope = screen.getByText(/Showing evidence for/).closest('[role="status"]') as HTMLElement;
    expect(scope).toHaveTextContent('Showing evidence for Claims Decision Agent (AI-002) · 2 records');
    expect(screen.getByText('Claims Tool Authorization Results')).toBeInTheDocument();
    expect(screen.queryByText('Customer Support Model Card')).not.toBeInTheDocument();
    const kpis = document.querySelector('.cc-mini-kpi') as HTMLElement;
    expect(kpis).toHaveTextContent('02 Registered artifacts00 Verified (fixture status)01 Needs review01 Expired');

    await user.click(within(scope).getByRole('button', { name: 'Show all evidence' }));
    expect(screen.getByText('Customer Support Model Card')).toBeInTheDocument();
    expect(kpis).toHaveTextContent('03 Registered artifacts01 Verified (fixture status)01 Needs review01 Expired');

    await user.click(screen.getByRole('button', { name: '← Back to Claims Decision Agent details' }));
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
  });

  it('primary navigation clears contextual state (no stale back links or scoped views)', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    await openClaimsDetail(user);
    await user.click(screen.getByRole('button', { name: 'Open in Evidence Vault →' }));
    await screen.findByText(/Showing evidence for/);

    await user.click(nav(/Evidence Vault/));
    expect(screen.queryByText(/Showing evidence for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Back to .* details/ })).not.toBeInTheDocument();
    expect(screen.getByText('Customer Support Model Card')).toBeInTheDocument();

    await user.click(nav(/AI Governance Pulse/));
    expect(await screen.findByRole('heading', { name: 'AI systems portfolio' })).toBeInTheDocument();
    expect(crumb()).toHaveTextContent(/Workspace\s*\/AI Governance Pulse$/);
    expect(crumb()).not.toHaveTextContent('Claims Decision Agent');
  });

  it('contextual navigation works with the keyboard alone', async () => {
    fakeBackend();
    render(<App />);
    const user = userEvent.setup();
    const heading = await openClaimsDetail(user);
    expect(heading).toHaveFocus();
    const riskLink = screen.getByRole('button', { name: 'Open in Risk & Controls →' });
    while (document.activeElement !== riskLink) await user.tab();
    await user.keyboard('{Enter}');
    const back = await screen.findByRole('button', { name: '← Back to Claims Decision Agent details' });
    back.focus();
    await user.keyboard(' ');
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
  });
});

describe('QUICKWIN-03 ScrollRegion (wide tables on tablet)', () => {
  const proto = HTMLElement.prototype;
  const original = { sw: Object.getOwnPropertyDescriptor(proto, 'scrollWidth'), cw: Object.getOwnPropertyDescriptor(proto, 'clientWidth') };
  afterEach(() => {
    if (original.sw) Object.defineProperty(proto, 'scrollWidth', original.sw);
    if (original.cw) Object.defineProperty(proto, 'clientWidth', original.cw);
  });
  const sized = (scrollWidth: number, clientWidth: number) => {
    Object.defineProperty(proto, 'scrollWidth', { configurable: true, get: () => scrollWidth });
    Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => clientWidth });
  };

  it('becomes a labelled, focusable region with a visible cue only when the table overflows', () => {
    sized(930, 770);
    render(<ScrollRegion label="AI systems portfolio table"><table><tbody><tr><td>x</td></tr></tbody></table></ScrollRegion>);
    const region = screen.getByRole('region', { name: 'AI systems portfolio table (scrolls horizontally)' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('cc-table-scroll', 'is-overflowing');
    expect(screen.getByText('Scroll sideways to see all columns →')).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders as the plain wrapper when the table fits', () => {
    sized(700, 770);
    const { container } = render(<ScrollRegion label="Table"><table><tbody><tr><td>x</td></tr></tbody></table></ScrollRegion>);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByText(/Scroll sideways/)).not.toBeInTheDocument();
    const wrapper = container.querySelector('.cc-table-scroll') as HTMLElement;
    expect(wrapper).not.toHaveAttribute('tabindex');
  });
});
