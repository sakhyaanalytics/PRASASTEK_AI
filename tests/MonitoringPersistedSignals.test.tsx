import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-08 — Monitoring assessment signals derived from the Persistent Local Governance History.
// The fake backend mirrors server/index.mjs: POST /api/risk/evaluate persists one structured record
// and links its in-memory ledger entry by assessmentEventId; `restart()` resets only the in-memory
// ledger (as a real process restart does) while the persisted history survives.

const SYSTEMS = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'p', owner: 'Jordan Patel', type: 'Generative AI', model: 'm', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const EVIDENCE = [
  { id: 'EV-102', name: 'Customer Support Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' },
  { id: 'EV-116', name: 'Claims Oversight Plan', system: 'AI-002', control: 'AGT-HITL-02', status: 'Expired', type: 'DOCX' },
];
const DECISIONS: Record<string, string> = { 'AI-001': 'ELIGIBLE_FOR_APPROVAL', 'AI-002': 'REVIEW_REQUIRED', 'AI-003': 'BLOCKED' };
const HEALTH = { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false };
const PROVENANCE = { label: 'Persistent Local Governance History', storage: 'local-sqlite-database', source: 'synthetic-demonstration', durability: 'd', limitations: 'l' };
const CONNECTOR = { provider: 'GitHub', mode: 'fixture', configured: true, repository: 'sakhyaanalytics/PRASASTEK_AI', status: 'CONNECTED', error: null, lastSuccessfulFetchAt: null, lastFailedFetchAt: null, sourceKind: 'synthetic-fixture', sourceLabel: 'Synthetic fixture (not retrieved from GitHub)' };
const BASE_AUDIT = [{ id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: '2026-11-28T08:00:00.000Z' }];
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;
const uuid = (n: number) => `gae_00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
type Rec = Record<string, unknown>;
const record = (seq: number, aiSystemId: string, decision: string): Rec => ({
  schemaVersion: 1, eventId: uuid(seq), sequence: seq, eventType: 'risk.assessment.completed', aiSystemId, decision, policyVersion: 'demo-v1',
  recordedAt: new Date(Date.UTC(2026, 10, 30, 9, seq)).toISOString(), source: 'synthetic-demonstration', actorSubject: null, actorVerification: 'unverified',
});

function backend({ history = [] as Rec[], historyStatus = 200, audit = BASE_AUDIT as Rec[] } = {}) {
  const db = { systems: structuredClone(SYSTEMS), history: [...history], audit: structuredClone(audit), historyStatus };
  let counter = 4100;
  const historyUrls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/health')) return json(200, HEALTH);
    if (url.endsWith('/api/state')) return json(200, { systems: db.systems, evidence: EVIDENCE, audit: db.audit, approvalStatus: 'PENDING', alertRaised: false, pending: null });
    if (url.includes('/api/governance/assessment-history')) {
      historyUrls.push(url);
      if (db.historyStatus !== 200) return json(db.historyStatus, { error: 'Assessment history storage is unavailable.' });
      const limit = Number(new URL(url, 'http://x').searchParams.get('limit'));
      const records = [...db.history].reverse().slice(0, limit);
      return json(200, { records, page: { limit, returned: records.length, total: db.history.length, nextBefore: null }, filter: { systemId: null }, provenance: PROVENANCE, integrity: { unreadableRecords: 0 } });
    }
    if (url.endsWith('/api/technical-evidence/github/status')) return json(200, CONNECTOR);
    if (url.endsWith('/api/risk/evaluate')) {
      const { systemId } = JSON.parse(String(init?.body));
      const decision = DECISIONS[systemId];
      const rec = record(db.history.length + 1, systemId, decision);
      db.history.push(rec);
      db.audit.unshift({ id: `EVT-${++counter}`, type: 'RISK', description: `${systemId} evaluated: ${decision}`, outcome: decision === 'BLOCKED' ? 'DENIED' : 'REVIEW', at: rec.recordedAt, assessmentEventId: rec.eventId });
      return json(200, { systemId, legalGate: 'CLEARED_FOR_DEMO', controlGate: 'OPEN_FINDINGS', authorizationGate: 'NOT_AUTHORIZED', decision, policyVersion: 'demo-v1', assessmentEventId: rec.eventId });
    }
    return json(404, { error: 'API route not found' });
  }));
  /** A process restart: the in-memory ledger is rebuilt from its seed; persisted history is kept. */
  const restart = () => { db.audit = structuredClone(BASE_AUDIT); counter = 4100; };
  return { db, restart, historyUrls };
}

const nav = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
const table = () => screen.getByRole('table') as HTMLElement;
const assessmentRows = () => within(table()).getAllByRole('row').slice(1).filter(r => r.textContent?.includes('Risk assessment event'));
const summary = () => screen.getByLabelText('Governance summary').textContent;
async function assess(user: ReturnType<typeof userEvent.setup>, systemId: string) {
  await user.click(nav(/Risk & Controls/));
  await screen.findByRole('heading', { name: /Three independent governance gates/i });
  await user.selectOptions(document.querySelector('select.cc-picker') as HTMLSelectElement, systemId);
  await user.click(screen.getByRole('button', { name: 'Re-run deterministic assessment' }));
  await screen.findByText(/Persisted to the Persistent Local Governance History/);
}
async function openMonitoring(user: ReturnType<typeof userEvent.setup>) {
  await user.click(nav(/^Monitoring$/));
  await screen.findByRole('heading', { name: 'Monitoring & Alerts' });
  await screen.findByRole('list', { name: 'Persisted risk assessment events' });
  await screen.findByRole('table');
}
const rowFor = (eventId: string) => within(table()).getByText(new RegExp('^' + eventId + ' ·')).closest('tr') as HTMLElement;

describe('QUICKWIN-08 persisted assessment history → Monitoring signals', () => {
  it('an assessment run in the UI appears once as a persisted-history signal with its event ID, system, decision and time', async () => {
    const { db, historyUrls } = backend();
    const user = userEvent.setup();
    render(<App />);
    await assess(user, 'AI-002');
    await openMonitoring(user);
    const rows = assessmentRows();
    expect(rows).toHaveLength(1);
    const row = rowFor(uuid(1));
    expect(row).toHaveTextContent('Risk assessment recorded REVIEW_REQUIRED');
    expect(row).toHaveTextContent('Claims Decision AgentAI-002');
    expect(row).toHaveTextContent('Persistent Local Governance History · demo API local SQLite (synthetic)');
    expect(within(row).getByText('REVIEW_REQUIRED', { selector: 'code' })).toBeInTheDocument();
    expect(within(row).getByText('Review')).toBeInTheDocument();
    // The linked ledger entry (EVT-4101) is the same assessment and is not a second signal.
    expect(within(table()).queryByText(/^EVT-4101 ·/)).toBeNull();
    expect(summary()).toContain('01 Risk assessment events1 from persistent history · 0 from the in-memory ledger only');
    expect(screen.getByText(/Assessment signals use the newest 1 of 1 persisted assessments \(display limit 10\)/)).toBeInTheDocument();
    // Bounded reads only.
    expect(historyUrls.length).toBeGreaterThan(0);
    expect(historyUrls.every(u => u.endsWith('?limit=10'))).toBe(true);
    // Evidence signals keep their existing behaviour.
    expect(within(table()).getByText(/^EV-116 ·/)).toBeInTheDocument();
    // No governance status change.
    expect(db.systems).toEqual(SYSTEMS);
  });

  it('after a backend restart (ledger reset) the same signal is rebuilt from persisted history, with the same time and no duplicates', async () => {
    const { restart } = backend();
    const user = userEvent.setup();
    const first = render(<App />);
    await assess(user, 'AI-002');
    await openMonitoring(user);
    const before = rowFor(uuid(1)).textContent;
    first.unmount();

    restart();
    render(<App />);
    await openMonitoring(user);
    expect(assessmentRows()).toHaveLength(1);
    expect(rowFor(uuid(1)).textContent).toBe(before);
    expect(summary()).toContain('1 from persistent history · 0 from the in-memory ledger only');
  });

  it('multiple persisted events are listed newest first; unknown systems are never linked', async () => {
    backend({ history: [record(1, 'AI-003', 'BLOCKED'), record(2, 'AI-777', 'REVIEW_REQUIRED'), record(3, 'AI-001', 'ELIGIBLE_FOR_APPROVAL')] });
    const user = userEvent.setup();
    render(<App />);
    await openMonitoring(user);
    expect(assessmentRows().map(r => r.querySelector('.mon-signal small')?.textContent?.split(' ·')[0])).toEqual([uuid(3), uuid(2), uuid(1)]);
    const unknown = rowFor(uuid(2));
    expect(unknown).toHaveTextContent('AI-777Not in the loaded AI registry');
    expect(within(unknown).queryByRole('button')).toBeNull();
    expect(unknown).toHaveTextContent('No registered system to open');
    expect(within(rowFor(uuid(1))).getByText('Needs Attention')).toBeInTheDocument();
    expect(within(rowFor(uuid(3))).getByText('Information')).toBeInTheDocument();
  });

  it('a persisted signal opens its AI system; Back to Monitoring restores filters and focus', async () => {
    backend({ history: [record(1, 'AI-002', 'REVIEW_REQUIRED')] });
    const user = userEvent.setup();
    render(<App />);
    await openMonitoring(user);
    await user.selectOptions(screen.getByLabelText('Filter signals by source type'), 'assessment');
    const name = `View AI system Claims Decision Agent (AI-002) for event ${uuid(1)}`;
    await user.click(screen.getByRole('button', { name }));
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '← Back to Monitoring' }));
    await screen.findByRole('heading', { name: 'Monitoring & Alerts' });
    await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
    expect(screen.getByLabelText('Filter signals by source type')).toHaveValue('assessment');
  });

  it('history API failure: explicit warning, ledger-only fallback, no persisted signal invented', async () => {
    const { db } = backend({ historyStatus: 503 });
    db.audit.unshift({ id: 'EVT-4101', type: 'RISK', description: 'AI-002 evaluated: REVIEW_REQUIRED', outcome: 'REVIEW', at: '2026-11-30T09:01:00.000Z', assessmentEventId: uuid(1) });
    const user = userEvent.setup();
    render(<App />);
    await user.click(nav(/^Monitoring$/));
    await screen.findByRole('table');
    expect(await screen.findByText(/Persisted assessment history could not be read, so assessment signals below come only from the in-memory ledger/)).toBeInTheDocument();
    const rows = assessmentRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('EVT-4101');
    expect(rows[0]).toHaveTextContent('Governance event ledger · demo API /api/state (in-memory)');
    expect(within(table()).queryByText(new RegExp(uuid(1)))).toBeNull();
    expect(summary()).toContain('0 from persistent history · 1 from the in-memory ledger only');
  });

  it('empty history and ledger: no assessment signals and an explicit empty-history message', async () => {
    backend();
    const user = userEvent.setup();
    render(<App />);
    await user.click(nav(/^Monitoring$/));
    expect(await screen.findByText(/No risk assessments have been persisted yet/)).toBeInTheDocument();
    await screen.findByRole('table');
    expect(assessmentRows()).toHaveLength(0);
    expect(summary()).toContain('00 Risk assessment events0 from persistent history · 0 from the in-memory ledger only');
  });

  it('GitHub connector source health and Governance Pulse history are unchanged (regression)', async () => {
    const { db } = backend({ history: [record(1, 'AI-002', 'REVIEW_REQUIRED')] });
    const user = userEvent.setup();
    render(<App />);
    await openMonitoring(user);
    const gh = screen.getByText('GitHub connector', { selector: '.mon-health-facts dt' }).nextElementSibling as HTMLElement;
    expect(gh).toHaveTextContent(/^Configured · synthetic fixture · /);
    expect(screen.getByText('External platforms', { selector: '.mon-health-facts dt' }).nextElementSibling).toHaveTextContent(/^None connected/);
    await user.click(nav(/AI Governance Pulse/));
    const item = within(await screen.findByRole('list', { name: 'Persisted risk assessment events' })).getAllByRole('listitem')[0];
    expect(item).toHaveTextContent('Claims Decision Agent · Review required');
    expect(db.systems.find(s => s.id === 'AI-002')).toMatchObject({ risk: 'High', status: 'Review' });
  });
});
