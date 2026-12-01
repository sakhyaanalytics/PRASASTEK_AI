import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-04 — Evidence Vault "Inspect" opens a read-only detail view of the actual evidence
// record. Only fields present on the record are shown; everything else is stated as not recorded.
// The fake backend mirrors the /api/state contract of server/index.mjs (unchanged).

const SYSTEMS = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
];
const XSS_NAME = '<img src=x onerror="window.__qw04xss=1">Bias Report';
const EVIDENCE = [
  { id: 'EV-102', name: 'Customer Support Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' },
  { id: 'EV-115', name: 'Claims Tool Authorization Results', system: 'AI-002', control: 'AGT-AUTH-01', status: 'Review', type: 'PDF' },
  { id: 'EV-116', name: 'Claims Oversight Plan', system: 'AI-002', control: 'AGT-HITL-02', status: 'Expired', type: 'DOCX' },
  // Untrusted values: markup in the name, a system ID absent from the registry, an empty control.
  { id: 'EV-900', name: XSS_NAME, system: 'AI-099', control: '', status: 'Quarantined', type: 'CSV' },
];
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

function fakeBackend(opts: { stateGate?: Promise<void> } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/api/health')) return json(200, { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false });
    if (url.endsWith('/api/state')) {
      if (opts.stateGate) await opts.stateGate;
      return json(200, { systems: SYSTEMS, evidence: EVIDENCE, audit: [], approvalStatus: 'PENDING', alertRaised: false, pending: null });
    }
    return json(404, { error: 'API route not found' });
  }));
}

const nav = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
const kpis = () => (document.querySelector('.cc-mini-kpi') as HTMLElement).textContent;
const facts = () => document.querySelector('.ev-detail dl') as HTMLElement;
const fact = (term: string) => within(facts()).getByText(term, { selector: 'dt' }).nextElementSibling as HTMLElement;

async function openVault(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await screen.findByText(/Connected to backend/);
  await user.click(nav(/Evidence Vault/));
  return screen.findByRole('heading', { name: 'Evidence Vault' });
}
async function openClaimsEvidence(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await screen.findByText(/Connected to backend/);
  await user.click(nav(/AI Governance Pulse/));
  await screen.findByRole('heading', { name: 'AI systems portfolio' });
  await user.click(screen.getByRole('button', { name: 'View details for Claims Decision Agent' }));
  await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 });
  await user.click(screen.getByRole('button', { name: 'Open in Evidence Vault →' }));
  await screen.findByText(/Showing evidence for/);
}

describe('QUICKWIN-04 Evidence Vault → Inspect', () => {
  it('opens the selected record and shows its recorded metadata, with focus on the detail heading', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    await user.click(screen.getByRole('button', { name: 'Inspect evidence EV-115: Claims Tool Authorization Results' }));

    expect(screen.getByRole('heading', { name: 'Claims Tool Authorization Results', level: 2 })).toHaveFocus();
    expect(fact('Evidence ID')).toHaveTextContent('EV-115');
    expect(fact('Artifact type')).toHaveTextContent('PDF');
    expect(fact('AI system')).toHaveTextContent('Claims Decision Agent (AI-002)');
    expect(fact('Related control')).toHaveTextContent('AGT-AUTH-01');
    expect(fact('Recorded status')).toHaveTextContent('Review');
    expect(fact('Record source')).toHaveTextContent('synthetic demo API');
    expect(document.querySelector('.cc-crumb')).toHaveTextContent('Evidence Vault/EV-115');
    // The list (and its other records) is replaced by the detail view.
    expect(screen.queryByText('Customer Support Model Card')).not.toBeInTheDocument();
  });

  it('states unavailable attributes instead of inventing them', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-900:/ }));

    expect(fact('Related control')).toHaveTextContent('Not recorded');
    expect(fact('Collected / verified / expiry dates')).toHaveTextContent(/^Not recorded/);
    expect(fact('Artifact origin')).toHaveTextContent(/^Not recorded/);
    expect(fact('Artifact file')).toHaveTextContent(/^Not available/);
  });

  it('links evidence to its registered system and opens that system detail', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-115:/ }));
    await user.click(screen.getByRole('button', { name: 'View Claims Decision Agent details →' }));
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
  });

  it('does not link an evidence record whose system ID is not in the registry', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-900:/ }));
    expect(fact('AI system')).toHaveTextContent('AI-099No registered AI system with this ID in the loaded records');
    expect(screen.queryByRole('button', { name: /^View .* details →$/ })).not.toBeInTheDocument();
  });

  it('renders untrusted evidence metadata as text (no HTML injection)', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    expect(screen.getByText(XSS_NAME)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Inspect evidence EV-900: ${XSS_NAME}` }));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(XSS_NAME);
    expect(document.querySelector('img')).toBeNull();
    expect((window as unknown as Record<string, unknown>).__qw04xss).toBeUndefined();
  });

  it('makes no verification, preview, download or integrity claims, and keeps synthetic labels', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-102:/ }));
    const detail = document.querySelector('.ev-detail') as HTMLElement;

    expect(fact('Recorded status')).toHaveTextContent('Verified');
    expect(detail).toHaveTextContent("does not mean the artifact's content has been independently verified");
    expect(detail.querySelector('a, iframe, embed, object')).toBeNull();
    expect(within(detail).queryByRole('button', { name: /download|preview|open file/i })).not.toBeInTheDocument();
    expect(detail.textContent).not.toMatch(/sha-?256|checksum|integrity verified|scanned clean/i);
    expect(within(detail).getByText('● Synthetic record')).toBeInTheDocument();
    expect(screen.getByText('● SYNTHETIC DEMO DATA')).toBeInTheDocument();
  });

  it('closes back to the full vault with counts unchanged and focus on the Inspect button', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    const before = kpis();
    expect(before).toBe('04 Registered artifacts01 Verified (fixture status)01 Needs review01 Expired');

    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-116:/ }));
    await user.click(screen.getByRole('button', { name: '← Back to Evidence Vault' }));

    expect(screen.getByRole('heading', { name: 'Evidence Vault' })).toBeInTheDocument();
    expect(kpis()).toBe(before);
    expect(screen.getByRole('button', { name: /^Inspect evidence EV-116:/ })).toHaveFocus();
  });

  it('supports the keyboard: Enter opens, Escape closes and restores focus', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    screen.getByRole('button', { name: /^Inspect evidence EV-102:/ }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Customer Support Model Card', level: 2 })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('heading', { name: 'Evidence Vault' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Inspect evidence EV-102:/ })).toHaveFocus();
  });

  it('sidebar navigation leaves no stale detail view', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openVault(user);
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-102:/ }));
    await user.click(nav(/Evidence Vault/));
    expect(screen.getByRole('heading', { name: 'Evidence Vault' })).toBeInTheDocument();
    expect(document.querySelector('.ev-detail')).toBeNull();
  });

  it('handles an evidence ID that disappears from the loaded records safely', async () => {
    let release!: () => void;
    fakeBackend({ stateGate: new Promise<void>(r => { release = r; }) });
    const user = userEvent.setup();
    render(<App />);
    // Before /api/state answers, the vault shows the browser fallback list, which includes EV-121.
    await user.click(nav(/Evidence Vault/));
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-121:/ }));
    expect(fact('Record source')).toHaveTextContent('browser fallback records');

    release();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Evidence record not found');
    expect(alert).toHaveTextContent('Evidence EV-121 is not present in the records currently loaded (synthetic demo API).');
    await user.click(screen.getByRole('button', { name: '← Back to Evidence Vault' }));
    await waitFor(() => expect(kpis()).toBe('04 Registered artifacts01 Verified (fixture status)01 Needs review01 Expired'));
  });
});

describe('QUICKWIN-04 Governance Pulse → system → evidence → Inspect → return', () => {
  it('returns to the selected AI system details', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openClaimsEvidence(user);
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-116:/ }));
    expect(fact('AI system')).toHaveTextContent('Claims Decision Agent (AI-002)');
    // The system is already the return target, so no duplicate "View … details" link is offered.
    expect(screen.queryByRole('button', { name: 'View Claims Decision Agent details →' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '← Back to Claims Decision Agent details' }));
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
  });

  it('closing keeps the vault scoped to the system (filter preserved)', async () => {
    fakeBackend();
    const user = userEvent.setup();
    await openClaimsEvidence(user);
    await user.click(screen.getByRole('button', { name: /^Inspect evidence EV-115:/ }));
    await user.click(screen.getByRole('button', { name: '← Back to Evidence Vault' }));

    expect(screen.getByText(/Showing evidence for/).closest('[role="status"]')).toHaveTextContent('Showing evidence for Claims Decision Agent (AI-002) · 2 records');
    expect(kpis()).toBe('02 Registered artifacts00 Verified (fixture status)01 Needs review01 Expired');
    expect(screen.queryByText('Customer Support Model Card')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Inspect evidence EV-115:/ })).toHaveFocus();
    expect(screen.getByRole('button', { name: '← Back to Claims Decision Agent details' })).toBeInTheDocument();
  });
});
