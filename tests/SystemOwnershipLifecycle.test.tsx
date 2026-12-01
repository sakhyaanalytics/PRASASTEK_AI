import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-11 — ownership and lifecycle management in the registered-system detail: editors,
// validation, server-confirmed updates, change history display/ordering, concurrency conflict,
// duplicate-submit protection, retired handling, fixtures read-only, keyboard and focus.

const FIXTURES = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'Answers', owner: 'Maya Chen', type: 'RAG Application', model: 'Claude via Bedrock', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'Claims', owner: 'Avery Lewis', type: 'Agentic AI', model: 'Claude via Bedrock', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'HR', owner: 'Jordan Patel', type: 'Generative AI', model: 'Synthetic model', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const STATE = { systems: FIXTURES, evidence: [{ id: 'EV-102', name: 'Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' }], audit: [], approvalStatus: 'PENDING', alertRaised: false, pending: null };
const PROV = { label: 'Local AI System Registration', storage: 'local-sqlite-database', source: 'local-registration', durability: 'd', limitations: 'l' };
const HPROV = { label: 'Local AI System Change History', storage: 'local-sqlite-database', durability: 'd', limitations: 'Not tamper-proof' };
const SYS = 'AIS-00000000AAAA';
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;
type Rec = Record<string, unknown>;
const base = (over: Rec = {}): Rec => ({ schemaVersion: 1, id: SYS, name: 'Payments Fraud Scorer', purpose: 'Scores synthetic payments for fraud review', owner: 'Risk Analytics Team', systemType: 'ML', domain: 'Payments', lifecycleStage: 'DEVELOPMENT', description: null, registeredAt: '2026-11-30T08:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', ...over });
const NEXT: Record<string, string[]> = { PLANNING: ['DEVELOPMENT', 'RETIRED'], DEVELOPMENT: ['PLANNING', 'TESTING', 'RETIRED'], TESTING: ['DEVELOPMENT', 'PRODUCTION', 'RETIRED'], PRODUCTION: ['TESTING', 'RETIRED'], RETIRED: [] };

interface Opts { initial?: Rec; historyStatus?: number; changeResponder?: (op: string, body: Rec) => Response | Promise<Response> | null }
function fakeApi(opts: Opts = {}) {
  let rec: Rec = { ...(opts.initial ?? base()) };
  let revision = 1;
  let seq = 0;
  const changes: Rec[] = [];
  const changePosts: { op: string; body: Rec }[] = [];
  let historyCalls = 0;
  const historyStatus = { value: opts.historyStatus ?? 200 };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (url.endsWith('/api/health')) return json(200, { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false });
    if (url.endsWith('/api/state')) return json(200, STATE);
    if (url.endsWith('/api/registry/systems') && method === 'GET') return json(200, { records: [rec], total: 1, capacity: 500, provenance: PROV, integrity: { unreadableRecords: 0 } });
    const m = /\/api\/registry\/systems\/([^/]+)\/(ownership|lifecycle|history)$/.exec(url);
    if (m && m[2] === 'history' && method === 'GET') {
      historyCalls++;
      if (historyStatus.value !== 200) return json(historyStatus.value, { error: 'AI system registry storage is unavailable. Nothing was changed.' });
      return json(200, { systemId: m[1], record: rec, revision, records: [...changes].reverse(), page: { limit: 20, returned: changes.length, total: changes.length }, provenance: HPROV, integrity: { unreadableRecords: 0 } });
    }
    if (m && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Rec;
      changePosts.push({ op: m[2], body });
      const custom = opts.changeResponder?.(m[2], body);
      if (custom) return custom;
      if (body.expectedRevision !== revision) return json(409, { error: 'This AI system was changed after you opened it. Review the latest details before trying again.', code: 'REGISTRY_CHANGE_STALE_REVISION' });
      const field = m[2] === 'ownership' ? 'owner' : 'lifecycleStage';
      const prev = String(rec[field]);
      const next = String(m[2] === 'ownership' ? body.owner : body.lifecycleStage).trim().replace(/\s+/g, ' ');
      if (m[2] === 'lifecycle' && !NEXT[prev].includes(next)) return json(400, { error: 'This lifecycle stage change is not permitted.', code: 'REGISTRY_CHANGE_INVALID_TRANSITION', fieldErrors: { lifecycleStage: 'This lifecycle stage change is not permitted.' } });
      revision++;
      rec = { ...rec, [field]: next };
      const change = { changeId: 'CHG-A' + String(++seq).padStart(15, '0'), systemId: SYS, changeType: m[2] === 'ownership' ? 'OWNERSHIP' : 'LIFECYCLE', previousValue: prev, newValue: next, reason: String(body.reason).trim(), changedAt: `2026-12-01T1${seq}:00:00.000Z`, resultingRevision: revision, changedBy: null, actorVerification: 'unverified' };
      changes.push(change);
      return json(201, { record: rec, change, revision, replayed: false, provenance: HPROV });
    }
    // QUICKWIN-12: the real API's reads when no assessment has been recorded.
    const APROV = { label: 'Registered AI System Risk Assessments', storage: 'local-sqlite-database', source: 'synthetic-demonstration', durability: 'd', limitations: 'l' };
    if (url.endsWith('/api/registry/systems/assessment-status')) return json(200, { statuses: [], provenance: APROV });
    const ra = /\/api\/registry\/systems\/([^/]+)\/risk-assessments$/.exec(url);
    if (ra && (init?.method ?? 'GET') === 'GET') return json(200, { systemId: decodeURIComponent(ra[1]), records: [], page: { limit: 10, returned: 0, total: 0 }, provenance: APROV, integrity: { unreadableRecords: 0 } });
    return json(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    changePosts, historyStatus, historyCalls: () => historyCalls,
    /** Simulate another screen changing the system on the server. */
    externalOwnerChange(owner: string) { revision++; const prev = rec.owner; rec = { ...rec, owner }; changes.push({ changeId: 'CHG-B' + String(++seq).padStart(15, '0'), systemId: SYS, changeType: 'OWNERSHIP', previousValue: prev, newValue: owner, reason: 'Changed elsewhere', changedAt: '2026-12-02T09:00:00.000Z', resultingRevision: revision, changedBy: null, actorVerification: 'unverified' }); },
  };
}

async function openDetail(initial?: Rec) {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: 'AI Registry' }));
  await screen.findByRole('heading', { name: 'AI Systems Registry' });
  const name = String((initial ?? base()).name);
  await user.click(await screen.findByRole('button', { name: `View details for ${name}` }));
  const heading = await screen.findByRole('heading', { name, level: 2 });
  return { user, detail: heading.closest('section') as HTMLElement };
}
const section = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;
const historyRows = () => within(section('Change history')).getAllByRole('row').slice(1);

describe('QUICKWIN-11 ownership & lifecycle management', () => {
  it('detail shows Ownership, Lifecycle and Change History sections; editor opens focused; Cancel sends nothing and restores focus', async () => {
    const api = fakeApi();
    const { user } = await openDetail();
    expect(within(section('Ownership')).getByText('Risk Analytics Team')).toBeInTheDocument();
    expect(within(section('Lifecycle')).getByText('Development')).toBeInTheDocument();
    expect(await within(section('Change history')).findByText(/No ownership or lifecycle changes have been recorded/)).toBeInTheDocument();
    const edit = await screen.findByRole('button', { name: 'Edit Ownership' });
    await waitFor(() => expect(edit).toBeEnabled());
    await user.click(edit);
    expect(screen.getByRole('heading', { name: 'Edit ownership' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Change Lifecycle Stage' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Ownership' })).toHaveFocus());
    expect(api.changePosts).toHaveLength(0);
  });

  it('ownership: required reason and invalid owner are caught before sending; a valid save updates detail, history and registry', async () => {
    const api = fakeApi();
    const { user, detail } = await openDetail();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Ownership' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Edit Ownership' }));
    await user.click(screen.getByRole('button', { name: 'Save ownership' }));
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.getByLabelText(/New business owner/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/Reason for change/)).toHaveAccessibleDescription(/A change reason is required\./);
    await user.type(screen.getByLabelText(/New business owner/), 'Risk Analytics Team');
    await user.type(screen.getByLabelText(/Reason for change/), 'Team reorganisation');
    await user.click(screen.getByRole('button', { name: 'Save ownership' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a different owner or team than the current one.');
    expect(api.changePosts).toHaveLength(0);

    await user.clear(screen.getByLabelText(/New business owner/));
    await user.type(screen.getByLabelText(/New business owner/), 'Payments Risk Team');
    await user.click(screen.getByRole('button', { name: 'Save ownership' }));
    const confirm = await screen.findByText(/Change saved: Ownership changed from Risk Analytics Team to Payments Risk Team\./);
    await waitFor(() => expect(confirm).toHaveFocus());
    expect(confirm).toHaveTextContent('Risk assessment and authorization are unchanged.');
    expect(api.changePosts).toHaveLength(1);
    expect(api.changePosts[0].op).toBe('ownership');
    expect(Object.keys(api.changePosts[0].body).sort()).toEqual(['expectedRevision', 'owner', 'reason', 'submissionKey']);
    expect(api.changePosts[0].body.expectedRevision).toBe(1);
    expect(within(section('Ownership')).getByText('Payments Risk Team')).toBeInTheDocument();
    await waitFor(() => expect(historyRows()).toHaveLength(1));
    expect(historyRows()[0]).toHaveTextContent(/Ownership.*Risk Analytics Team.*Payments Risk Team.*Team reorganisation/);
    expect(within(detail).getByText('Not Assessed')).toBeInTheDocument();
    expect(within(detail).getByText('Not Reviewed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '← Back to AI Registry' }));
    const row = within(screen.getByRole('table')).getByText('Payments Fraud Scorer').closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('Payments Risk Team');
  });

  it('lifecycle: only permitted stages are offered; Development → Testing updates detail and registry; two independent history entries newest first', async () => {
    const api = fakeApi();
    const { user, detail } = await openDetail();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Ownership' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Edit Ownership' }));
    await user.type(screen.getByLabelText(/New business owner/), 'Payments Risk Team');
    await user.type(screen.getByLabelText(/Reason for change/), 'Team reorganisation');
    await user.click(screen.getByRole('button', { name: 'Save ownership' }));
    await screen.findByText(/Change saved: Ownership/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change Lifecycle Stage' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Change Lifecycle Stage' }));
    expect(screen.getByRole('heading', { name: 'Change lifecycle stage' })).toHaveFocus();
    const select = screen.getByLabelText(/New lifecycle stage/);
    expect(within(select).getAllByRole('option').map(o => o.textContent)).toEqual(['Select a stage…', 'Planning', 'Testing', 'Retired']);
    expect(select).toHaveAccessibleDescription(/does not grant governance approval/);
    await user.selectOptions(select, 'TESTING');
    await user.type(screen.getByLabelText(/Reason for change/), 'Ready for validation');
    await user.click(screen.getByRole('button', { name: 'Save lifecycle stage' }));
    await screen.findByText(/Change saved: Lifecycle stage changed from Development to Testing\./);
    expect(api.changePosts[1].body.expectedRevision).toBe(2);
    expect(within(section('Lifecycle')).getByText('Testing')).toBeInTheDocument();
    await waitFor(() => expect(historyRows()).toHaveLength(2));
    expect(historyRows()[0]).toHaveTextContent(/Lifecycle stage.*Development.*Testing.*Ready for validation/);
    expect(historyRows()[1]).toHaveTextContent(/Ownership.*Risk Analytics Team.*Payments Risk Team/);
    expect(within(historyRows()[0]).getByText('2026-12-01T12:00:00.000Z')).toBeInTheDocument();
    expect(detail).not.toHaveTextContent(/\b(Low|Medium|High|Critical|Approved|Compliant)\b/);
    await user.click(screen.getByRole('button', { name: '← Back to AI Registry' }));
    const row = within(screen.getByRole('table')).getByText('Payments Fraud Scorer').closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('Testing');
    expect(row).toHaveTextContent('Not Assessed');
  });

  it('server rejection of a transition keeps the system unchanged and shows the field error', async () => {
    const api = fakeApi({ changeResponder: (op) => op === 'lifecycle' ? json(400, { error: 'This lifecycle stage change is not permitted.', code: 'REGISTRY_CHANGE_INVALID_TRANSITION', fieldErrors: { lifecycleStage: 'This lifecycle stage change is not permitted.' } }) : null });
    const { user } = await openDetail();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change Lifecycle Stage' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Change Lifecycle Stage' }));
    await user.selectOptions(screen.getByLabelText(/New lifecycle stage/), 'TESTING');
    await user.type(screen.getByLabelText(/Reason for change/), 'Ready for validation');
    await user.click(screen.getByRole('button', { name: 'Save lifecycle stage' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This lifecycle stage change is not permitted.');
    expect(screen.getByLabelText(/New lifecycle stage/)).toHaveAttribute('aria-invalid', 'true');
    expect(within(section('Lifecycle')).getByText('Development')).toBeInTheDocument();
    expect(api.changePosts).toHaveLength(1);
    expect(screen.queryByText(/Change saved/)).not.toBeInTheDocument();
  });

  it('concurrency: a save from an outdated screen gets a 409, the latest details are reloaded, nothing is overwritten', async () => {
    const api = fakeApi();
    const { user } = await openDetail();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Ownership' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Edit Ownership' }));
    api.externalOwnerChange('Someone Else Team');
    const calls = api.historyCalls();
    await user.type(screen.getByLabelText(/New business owner/), 'My Team');
    await user.type(screen.getByLabelText(/Reason for change/), 'Team reorganisation');
    await user.click(screen.getByRole('button', { name: 'Save ownership' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/changed after you opened it.*latest details have been reloaded/);
    await waitFor(() => expect(api.historyCalls()).toBeGreaterThan(calls));
    await waitFor(() => expect(within(section('Ownership')).getByText('Someone Else Team')).toBeInTheDocument());
    expect(historyRows()[0]).toHaveTextContent('Changed elsewhere');
    // Saving again now uses the reloaded revision.
    await user.click(screen.getByRole('button', { name: 'Save ownership' }));
    await screen.findByText(/Change saved: Ownership changed from Someone Else Team to My Team/);
    expect(api.changePosts.map(p => p.body.expectedRevision)).toEqual([1, 2]);
    expect(api.changePosts[0].body.submissionKey).not.toBe(api.changePosts[1].body.submissionKey);
  });

  it('duplicate-action protection: a double click sends a single request', async () => {
    const api = fakeApi();
    const { user } = await openDetail();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Ownership' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Edit Ownership' }));
    await user.type(screen.getByLabelText(/New business owner/), 'Payments Risk Team');
    await user.type(screen.getByLabelText(/Reason for change/), 'Team reorganisation');
    const save = screen.getByRole('button', { name: 'Save ownership' });
    await user.dblClick(save);
    await screen.findByText(/Change saved: Ownership/);
    expect(api.changePosts).toHaveLength(1);
  });

  it('history load failure: explicit message, change actions disabled; Retry recovers', async () => {
    const api = fakeApi({ historyStatus: 503 });
    const { user } = await openDetail();
    const status = await within(section('Change history')).findByText(/registry storage is unavailable/);
    expect(status.closest('[role="status"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Edit Ownership' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Change Lifecycle Stage' })).toBeDisabled();
    expect(screen.getAllByText('Changes are unavailable until the current details and change history load.').length).toBeGreaterThan(0);
    api.historyStatus.value = 200;
    await user.click(within(section('Change history')).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Ownership' })).toBeEnabled());
  });

  it('retired systems stay visible, cannot be reactivated from the UI, and keep an editable owner', async () => {
    fakeApi({ initial: base({ lifecycleStage: 'RETIRED' }) });
    const { user } = await openDetail();
    expect(within(section('Lifecycle')).getByText('Retired')).toBeInTheDocument();
    expect(within(section('Lifecycle')).getByText(/final stage in this demonstration.*cannot be reactivated/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change Lifecycle Stage' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Ownership' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: '← Back to AI Registry' }));
    expect(within(screen.getByRole('table')).getByText('Payments Fraud Scorer')).toBeInTheDocument();
  });

  it('synthetic fixtures expose no edit actions anywhere in the registry', async () => {
    fakeApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'AI Registry' }));
    await screen.findByText('Payments Fraud Scorer');
    expect(screen.queryByRole('button', { name: /Edit Ownership|Change Lifecycle Stage/ })).not.toBeInTheDocument();
    for (const f of FIXTURES) expect(within(screen.getByRole('table')).getByText(f.owner)).toBeInTheDocument();
  });

  it('keyboard-only: open the editor with Enter, fill with Tab, submit with Enter; focus lands on the confirmation', async () => {
    const api = fakeApi();
    const { user } = await openDetail();
    const edit = screen.getByRole('button', { name: 'Edit Ownership' });
    await waitFor(() => expect(edit).toBeEnabled());
    edit.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Edit ownership' })).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText(/New business owner/)).toHaveFocus();
    await user.keyboard('Keyboard Team');
    await user.tab();
    expect(screen.getByLabelText(/Reason for change/)).toHaveFocus();
    await user.keyboard('Keyboard-only change');
    screen.getByLabelText(/New business owner/).focus();
    await user.keyboard('{Enter}');
    const confirm = await screen.findByText(/Change saved: Ownership changed from Risk Analytics Team to Keyboard Team/);
    await waitFor(() => expect(confirm).toHaveFocus());
    expect(api.changePosts).toHaveLength(1);
  });
});
