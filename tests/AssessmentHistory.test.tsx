import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-07 — Persistent Local Governance History in Risk & Controls, the Governance Pulse and
// Monitoring. The fake backend mirrors server/index.mjs: POST /api/risk/evaluate persists one
// structured record, returns its assessmentEventId, and links the in-memory ledger entry to it.

const SYSTEMS = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'p', owner: 'Jordan Patel', type: 'Generative AI', model: 'm', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const DECISIONS: Record<string, string> = { 'AI-001': 'ELIGIBLE_FOR_APPROVAL', 'AI-002': 'REVIEW_REQUIRED', 'AI-003': 'BLOCKED' };
const HEALTH = { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false };
const PROVENANCE = { label: 'Persistent Local Governance History', storage: 'local-sqlite-database', source: 'synthetic-demonstration', durability: 'd', limitations: 'l' };
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;
const uuid = (n: number) => `gae_00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
type Rec = Record<string, unknown>;
const record = (seq: number, aiSystemId: string, decision: string): Rec => ({
  schemaVersion: 1, eventId: uuid(seq), sequence: seq, eventType: 'risk.assessment.completed', aiSystemId, decision, policyVersion: 'demo-v1',
  recordedAt: new Date(Date.UTC(2026, 10, 28, 9, seq)).toISOString(), source: 'synthetic-demonstration', actorSubject: null, actorVerification: 'unverified',
});

function backend({ history = [] as Rec[], historyStatus = 200, rawHistory = null as unknown } = {}) {
  const db = { systems: structuredClone(SYSTEMS), history: [...history], audit: [{ id: 'EVT-4001', type: 'AUTHZ', description: 'Restricted RAG source access denied', outcome: 'DENIED', at: '2026-11-28T08:00:00.000Z' }] as Rec[] };
  let counter = 4100;
  const calls = { evaluate: 0 };
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/health')) return json(200, HEALTH);
    if (url.endsWith('/api/state')) return json(200, { systems: db.systems, evidence: [], audit: db.audit, approvalStatus: 'PENDING', alertRaised: false, pending: null });
    if (url.includes('/api/governance/assessment-history')) {
      if (rawHistory !== null) return json(200, rawHistory);
      if (historyStatus !== 200) return json(historyStatus, { error: 'Assessment history storage is unavailable.' });
      const records = [...db.history].reverse().slice(0, 10);
      return json(200, { records, page: { limit: 10, returned: records.length, total: db.history.length, nextBefore: null }, filter: { systemId: null }, provenance: PROVENANCE, integrity: { unreadableRecords: 0 } });
    }
    if (url.endsWith('/api/technical-evidence/github/status')) return json(404, { error: 'API route not found' });
    if (url.endsWith('/api/risk/evaluate')) {
      calls.evaluate += 1;
      const { systemId } = JSON.parse(String(init?.body));
      const decision = DECISIONS[systemId];
      const rec = record(db.history.length + 1, systemId, decision);
      db.history.push(rec);
      db.audit.unshift({ id: `EVT-${++counter}`, type: 'RISK', description: `${systemId} evaluated: ${decision}`, outcome: decision === 'BLOCKED' ? 'DENIED' : 'REVIEW', at: rec.recordedAt, assessmentEventId: rec.eventId });
      return json(200, { systemId, legalGate: 'CLEARED_FOR_DEMO', controlGate: 'OPEN_FINDINGS', authorizationGate: 'NOT_AUTHORIZED', decision, policyVersion: 'demo-v1', assessmentEventId: rec.eventId });
    }
    return json(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fn);
  return { db, calls, fn };
}

const nav = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
const historyList = async () => screen.findByRole('list', { name: 'Persisted risk assessment events' });
const historyPanel = async () => (await screen.findByRole('heading', { name: 'Persistent Local Governance History' })).closest('section') as HTMLElement;
async function assess(user: ReturnType<typeof userEvent.setup>, systemId: string) {
  await user.click(nav(/Risk & Controls/));
  await screen.findByRole('heading', { name: /Three independent governance gates/i });
  await user.selectOptions(document.querySelector('select.cc-picker') as HTMLSelectElement, systemId);
  await user.click(screen.getByRole('button', { name: 'Re-run deterministic assessment' }));
  return screen.findByText(/Persisted to the Persistent Local Governance History/);
}

describe('QUICKWIN-07 Persistent Local Governance History', () => {
  it('one click persists exactly one assessment and shows its recorded event ID on Risk & Controls', async () => {
    const { calls } = backend();
    const user = userEvent.setup();
    render(<App />);
    const confirm = await assess(user, 'AI-002');
    expect(calls.evaluate).toBe(1);
    expect(confirm.closest('[role="status"]')).toHaveTextContent(`Claims Decision Agent (AI-002): REVIEW_REQUIRED · policy demo-v1. Persisted to the Persistent Local Governance History as event ${uuid(1)}`);
  });

  it('Pulse shows the persisted event linked to its system, highlights it, and does not repeat the ledger entry', async () => {
    const { db } = backend();
    const user = userEvent.setup();
    render(<App />);
    await assess(user, 'AI-002');
    await user.click(screen.getByRole('button', { name: 'View in Governance Pulse →' }));
    const list = await historyList();
    const item = within(list).getAllByRole('listitem')[0];
    expect(item).toHaveTextContent('Claims Decision Agent · Review required');
    expect(item).toHaveTextContent(uuid(1));
    expect(item).toHaveTextContent('2026-11-28T09:01:00.000Z');
    expect(item).toHaveTextContent('actor not verified');
    expect(item).toHaveTextContent('Your latest assessment');
    expect(await historyPanel()).toHaveTextContent('Persistent Local Governance History · synthetic');
    // The ledger entry for the same assessment is linked by assessmentEventId and is not repeated.
    const activity = screen.getByText('Recent governance activity').closest('section') as HTMLElement;
    expect(within(activity).queryByText('AI-002 evaluated: REVIEW_REQUIRED')).toBeNull();
    expect(within(activity).getByText('Restricted RAG source access denied')).toBeInTheDocument();
    expect(activity).toHaveTextContent('In-memory demo ledger · cleared on API restart');
    // Registry risk tier and status are unchanged by the assessment.
    expect(db.systems.find(s => s.id === 'AI-002')).toMatchObject({ risk: 'High', status: 'Review' });
    // Assessment → system navigation uses the structured aiSystemId, and back restores focus.
    await user.click(within(item).getByRole('button', { name: `Open AI system Claims Decision Agent (AI-002) for assessment event ${uuid(1)}` }));
    expect(await screen.findByRole('heading', { name: 'Claims Decision Agent', level: 2 })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '← Back to AI Governance Pulse' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /for assessment event gae_00000000-0000-4000-8000-000000000001/ })).toHaveFocus());
  });

  it('Monitoring shows the same persisted event; opening its system and returning preserves context and focus', async () => {
    backend({ history: [record(1, 'AI-003', 'BLOCKED'), record(2, 'AI-002', 'REVIEW_REQUIRED')] });
    const user = userEvent.setup();
    render(<App />);
    await user.click(nav(/^Monitoring$/));
    const list = await historyList();
    const items = within(list).getAllByRole('listitem');
    expect(items.map(i => i.querySelector('code')?.textContent)).toEqual([uuid(2), uuid(1)]);
    const name = `Open AI system HR Screening Copilot (AI-003) for assessment event ${uuid(1)}`;
    await user.click(within(items[1]).getByRole('button', { name }));
    expect(await screen.findByRole('heading', { name: 'HR Screening Copilot', level: 2 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '← Back to Monitoring' }));
    await screen.findByRole('heading', { name: 'Monitoring & Alerts' });
    await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
  });

  it('a second assessment creates a separate record; the earlier record is unchanged', async () => {
    const { db } = backend();
    const user = userEvent.setup();
    render(<App />);
    await assess(user, 'AI-002');
    const first = structuredClone(db.history[0]);
    await assess(user, 'AI-002');
    await user.click(nav(/^Monitoring$/));
    const items = within(await historyList()).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[1]).toHaveTextContent(String(first.eventId));
    expect(db.history[0]).toEqual(first);
  });

  it('unregistered system IDs are shown without a link; storage failure is explicit with no records shown', async () => {
    backend({ history: [record(1, 'AI-777', 'BLOCKED')] });
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(nav(/^Monitoring$/));
    const item = within(await historyList()).getByRole('listitem');
    expect(item).toHaveTextContent('Not in the loaded AI registry');
    expect(within(item).queryByRole('button')).toBeNull();
    unmount();

    backend({ historyStatus: 503 });
    render(<App />);
    await user.click(nav(/^Monitoring$/));
    expect(await within(await historyPanel()).findByText(/Persistent history storage is unavailable on the demo API/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Persisted risk assessment events' })).toBeNull();
  });

  it('untrusted values are never rendered as HTML; a malformed record rejects the whole response', async () => {
    const evil = { ...record(1, 'AI-002', 'BLOCKED'), aiSystemId: '<img src=x onerror="window.__qw07xss=1">' };
    backend({ rawHistory: { records: [evil], page: { limit: 10, returned: 1, total: 1, nextBefore: null }, filter: { systemId: null }, provenance: PROVENANCE, integrity: { unreadableRecords: 0 } } });
    const user = userEvent.setup();
    render(<App />);
    await user.click(nav(/AI Governance Pulse/));
    expect(await within(await historyPanel()).findByText(/unexpected shape, so none are shown/)).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect((window as unknown as { __qw07xss?: number }).__qw07xss).toBeUndefined();
  });
});
