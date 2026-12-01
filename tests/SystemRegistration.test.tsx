import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-10 — AI System Registration in the AI Registry: form, validation, single submission,
// list refresh, search/filter, registered-system detail, failure states, keyboard/a11y, and no
// fabricated risk / approval / evidence.

const FIXTURES = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'Answers', owner: 'Maya Chen', type: 'RAG Application', model: 'Claude via Bedrock', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'Claims', owner: 'Avery Lewis', type: 'Agentic AI', model: 'Claude via Bedrock', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'HR', owner: 'Jordan Patel', type: 'Generative AI', model: 'Synthetic model', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const STATE = { systems: FIXTURES, evidence: [{ id: 'EV-102', name: 'Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' }], audit: [], approvalStatus: 'PENDING', alertRaised: false, pending: null };
const PROV = { label: 'Local AI System Registration', storage: 'local-sqlite-database', source: 'local-registration', durability: 'd', limitations: 'l' };
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

type Rec = Record<string, unknown>;
interface FakeOptions { listStatus?: number; postResponder?: (body: Rec) => Response | Promise<Response>; initial?: Rec[] }
function fakeApi(opts: FakeOptions = {}) {
  const stored: Rec[] = [...(opts.initial ?? [])];
  let n = stored.length;
  const posts: Rec[] = [];
  let listCalls = 0;
  const listStatus = { value: opts.listStatus ?? 200 };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/health')) return json(200, { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false });
    if (url.endsWith('/api/state')) return json(200, STATE);
    if (url.endsWith('/api/registry/systems') && (init?.method ?? 'GET') === 'GET') {
      listCalls++;
      if (listStatus.value !== 200) return json(listStatus.value, { error: 'AI system registration storage is unavailable. Nothing was saved.' });
      return json(200, { records: [...stored].reverse(), total: stored.length, capacity: 500, provenance: PROV, integrity: { unreadableRecords: 0 } });
    }
    if (url.endsWith('/api/registry/systems') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Rec;
      posts.push(body);
      if (opts.postResponder) return opts.postResponder(body);
      const rec = { schemaVersion: 1, id: 'AIS-' + (0xabc000000000 + ++n).toString(16).toUpperCase(), name: String(body.name).trim().replace(/\s+/g, ' '), purpose: String(body.purpose).trim(), owner: String(body.owner).trim(), systemType: body.systemType, domain: String(body.domain).trim(), lifecycleStage: body.lifecycleStage, description: body.description ? String(body.description).trim() : null, registeredAt: '2026-12-01T10:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified' };
      stored.push(rec);
      return json(201, { record: rec, replayed: false, provenance: PROV });
    }
    // QUICKWIN-12: the real API's reads when no assessment has been recorded.
    const APROV = { label: 'Registered AI System Risk Assessments', storage: 'local-sqlite-database', source: 'synthetic-demonstration', durability: 'd', limitations: 'l' };
    if (url.endsWith('/api/registry/systems/assessment-status')) return json(200, { statuses: [], provenance: APROV });
    const ra = /\/api\/registry\/systems\/([^/]+)\/risk-assessments$/.exec(url);
    if (ra && (init?.method ?? 'GET') === 'GET') return json(200, { systemId: decodeURIComponent(ra[1]), records: [], page: { limit: 10, returned: 0, total: 0 }, provenance: APROV, integrity: { unreadableRecords: 0 } });
    // QUICKWIN-14: the real API's reads when no evidence has been submitted.
    if (url.endsWith('/api/registry/systems/evidence-status')) return json(200, { statuses: [], provenance: {}, integrity: { unreadableRecords: 0 } });
    const ev = /\/api\/registry\/systems\/([^/]+)\/evidence$/.exec(url);
    if (ev && (init?.method ?? 'GET') === 'GET') { const id = decodeURIComponent(ev[1]); const sys = stored.find((r) => r.id === id); if (!sys) return json(404, { error: 'No locally registered AI system has this identifier.' }); return json(200, { systemId: id, system: { id, name: sys.name, lifecycleStage: sys.lifecycleStage }, latestAssessment: { available: true, assessment: null }, records: [], total: 0, limits: { maxFileBytes: 5242880, fileTypes: [], malwareScanning: false, contentValidation: false }, provenance: {}, integrity: { unreadableRecords: 0 } }); }
    return json(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { posts, stored, listCalls: () => listCalls, listStatus, fetchMock };
}
const existing = (over: Rec = {}): Rec => ({ schemaVersion: 1, id: 'AIS-00000000AAAA', name: 'Payments Fraud Scorer', purpose: 'Scores synthetic payments for fraud review', owner: 'Risk Analytics Team', systemType: 'ML', domain: 'Payments', lifecycleStage: 'PRODUCTION', description: null, registeredAt: '2026-11-30T08:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', ...over });

async function openRegistry() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: 'AI Registry' }));
  await screen.findByRole('heading', { name: 'AI Systems Registry' });
  return user;
}
async function fillValid(user: ReturnType<typeof userEvent.setup>, name = 'Invoice Triage Model') {
  await user.type(screen.getByLabelText(/AI system name/), name);
  await user.type(screen.getByLabelText(/Business owner \/ responsible team/), 'Finance Operations');
  await user.selectOptions(screen.getByLabelText(/AI system type/), 'GENERATIVE_AI_LLM');
  await user.selectOptions(screen.getByLabelText(/Lifecycle stage/), 'TESTING');
  await user.type(screen.getByLabelText(/Business domain/), 'Finance');
  await user.type(screen.getByLabelText(/Business purpose/), 'Routes synthetic invoices to the right queue');
}
const table = () => screen.getByRole('table');
const rowFor = (name: string) => within(table()).getByText(name).closest('tr') as HTMLElement;

describe('QUICKWIN-10 AI System Registration', () => {
  it('shows a visible Register AI System action; Cancel closes the form without a request and restores focus', async () => {
    const api = fakeApi();
    const user = await openRegistry();
    const open = screen.getByRole('button', { name: /Register AI System/ });
    await user.click(open);
    const heading = await screen.findByRole('heading', { name: 'Register AI system' });
    expect(heading).toHaveFocus();
    expect(screen.queryByRole('button', { name: /Register AI System/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'Register AI system' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /Register AI System/ })).toHaveFocus());
    expect(api.posts).toHaveLength(0);
  });

  it('required-field validation: summary alert receives focus, fields are marked invalid, nothing is sent', async () => {
    const api = fakeApi();
    const user = await openRegistry();
    await user.click(screen.getByRole('button', { name: /Register AI System/ }));
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(alert).toHaveTextContent('Please correct the highlighted fields.');
    for (const label of [/AI system name/, /Business purpose/, /Business owner/, /AI system type/, /Business domain/, /Lifecycle stage/]) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(screen.getByLabelText(/AI system name/)).toHaveAccessibleDescription('AI system name is required.');
    expect(screen.getByLabelText(/Description/)).toHaveAttribute('aria-invalid', 'false');
    // The summary links move focus to the field.
    await user.click(within(alert).getByRole('link', { name: /Business domain: Business domain is required/ }));
    expect(screen.getByLabelText(/Business domain/)).toHaveFocus();
    expect(api.posts).toHaveLength(0);
  });

  it('successful registration: posts no identifier, confirms with the server id, refreshes the list and shows the row as Not Assessed', async () => {
    const api = fakeApi();
    const user = await openRegistry();
    await waitFor(() => expect(api.listCalls()).toBe(1));
    await user.click(screen.getByRole('button', { name: /Register AI System/ }));
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    const status = await screen.findByText(/AI system registered:/);
    const saved = status.closest('[role="status"]') as HTMLElement;
    await waitFor(() => expect(saved).toHaveFocus());
    expect(saved).toHaveTextContent('Invoice Triage Model (AIS-ABC000000001)');
    expect(saved).toHaveTextContent('Risk assessment: Not Assessed · Authorization: Not Reviewed');
    expect(api.posts).toHaveLength(1);
    expect(Object.keys(api.posts[0]).sort()).toEqual(['domain', 'lifecycleStage', 'name', 'owner', 'purpose', 'submissionKey', 'systemType']);
    expect(api.posts[0].submissionKey).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(api.listCalls()).toBe(2));
    const row = rowFor('Invoice Triage Model');
    expect(row).toHaveTextContent('AIS-ABC000000001 · Generative AI / LLM · Testing');
    expect(row).toHaveTextContent('Locally registered');
    expect(row).toHaveTextContent('Finance Operations');
    expect(within(row).getByText('Not Assessed')).toBeInTheDocument();
    expect(within(row).getByText('Not Reviewed')).toBeInTheDocument();
    expect(row).toHaveTextContent('None submitted');
    expect(row).not.toHaveTextContent(/\b(Low|Medium|High|Critical|Approved)\b/);
    expect(within(row).queryByRole('button', { name: /Assess risk/ })).not.toBeInTheDocument();
    // Synthetic fixtures preserved and labelled.
    for (const f of FIXTURES) expect(rowFor(f.name)).toHaveTextContent('Synthetic fixture');
    expect(screen.getByText(/4 records · 3 synthetic fixtures from the local synthetic demo API · 1 locally registered/)).toBeInTheDocument();
  });

  it('a single Save action sends exactly one request even with repeated clicks and Enter presses', async () => {
    let release: (r: Response) => void = () => {};
    const api = fakeApi({ postResponder: () => new Promise<Response>(r => { release = r; }) });
    const user = await openRegistry();
    await user.click(screen.getByRole('button', { name: /Register AI System/ }));
    await fillValid(user);
    const save = screen.getByRole('button', { name: 'Save registration' });
    const form = save.closest('form') as HTMLFormElement;
    fireEvent.submit(form); fireEvent.submit(form); fireEvent.click(save); fireEvent.submit(form);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled());
    expect(screen.getByLabelText(/AI system name/)).toBeDisabled();
    expect(api.posts).toHaveLength(1);
    release(json(201, { record: existing({ id: 'AIS-0000000000B1', name: 'Invoice Triage Model' }), replayed: false, provenance: PROV }));
    await screen.findByText(/AI system registered:/);
    expect(api.posts).toHaveLength(1);
  });

  it('server-side conflict (duplicate name) is shown on the field; the form keeps the entered values', async () => {
    fakeApi({ postResponder: () => json(409, { error: 'An AI system with this name is already registered.', code: 'REGISTRATION_DUPLICATE_NAME', fieldErrors: { name: 'An AI system with this name is already registered.' } }) });
    const user = await openRegistry();
    await user.click(screen.getByRole('button', { name: /Register AI System/ }));
    await fillValid(user, 'Customer Support RAG');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('An AI system with this name is already registered.');
    expect(screen.getByLabelText(/AI system name/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/AI system name/)).toHaveValue('Customer Support RAG');
    expect(screen.getByLabelText(/Business domain/)).toHaveValue('Finance');
    expect(screen.queryByText(/AI system registered:/)).not.toBeInTheDocument();
  });

  it('storage failure (503) and network failure never claim a save; Save can be retried', async () => {
    let mode: 'fail' | 'network' | 'ok' = 'fail';
    const api = fakeApi({ postResponder: async () => {
      if (mode === 'fail') return json(503, { error: 'The AI system could not be durably saved. Nothing was registered.', code: 'REGISTRATION_WRITE_FAILED' });
      if (mode === 'network') throw new TypeError('Failed to fetch');
      return json(201, { record: existing({ id: 'AIS-0000000000C1', name: 'Invoice Triage Model' }), replayed: false, provenance: PROV });
    } });
    const user = await openRegistry();
    await user.click(screen.getByRole('button', { name: /Register AI System/ }));
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was registered.');
    mode = 'network';
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Nothing was confirmed as saved'));
    expect(screen.queryByText(/AI system registered:/)).not.toBeInTheDocument();
    mode = 'ok';
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    expect(await screen.findByText(/AI system registered:/)).toBeInTheDocument();
    expect(api.posts).toHaveLength(3);
    // The same unchanged action reuses its submission key so the server can de-duplicate retries.
    expect(new Set(api.posts.map(p => p.submissionKey)).size).toBe(1);
  });

  it('search and filters cover registered systems (domain/type search, status Not Reviewed, record source)', async () => {
    fakeApi({ initial: [existing()] });
    const user = await openRegistry();
    await screen.findByText('Payments Fraud Scorer');
    const search = screen.getByRole('textbox', { name: 'Search registered AI systems' });
    await user.type(search, 'payments');
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    expect(rowFor('Payments Fraud Scorer')).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'ais-00000000aaaa');
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    await user.clear(search);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by status' }), 'Approved');
    expect(within(table()).queryByText('Payments Fraud Scorer')).not.toBeInTheDocument();
    expect(rowFor('Customer Support RAG')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by status' }), 'Not Reviewed');
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by status' }), 'All');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by record source' }), 'fixtures');
    expect(within(table()).queryByText('Payments Fraud Scorer')).not.toBeInTheDocument();
    expect(within(table()).getAllByRole('row')).toHaveLength(4);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by record source' }), 'registered');
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    await user.type(search, 'no such system');
    expect(screen.getByText('No systems match these filters')).toBeInTheDocument();
  });

  it('registered system detail shows the entered information, Not Assessed / Not Reviewed and the governance-status note; Back restores focus', async () => {
    fakeApi({ initial: [existing({ description: 'Line one\nLine two <img src=x onerror=alert(1)>', name: '<b>Payments</b> Fraud Scorer' })] });
    const user = await openRegistry();
    const view = await screen.findByRole('button', { name: 'View details for <b>Payments</b> Fraud Scorer' });
    await user.click(view);
    const heading = await screen.findByRole('heading', { name: '<b>Payments</b> Fraud Scorer' });
    expect(heading).toHaveFocus();
    const detail = heading.closest('section') as HTMLElement;
    expect(detail).toHaveTextContent('AIS-00000000AAAA');
    expect(detail).toHaveTextContent('Risk Analytics Team');
    expect(detail).toHaveTextContent('Payments');
    expect(detail).toHaveTextContent('Production');
    expect(detail).toHaveTextContent('Scores synthetic payments for fraud review');
    expect(detail).toHaveTextContent('Line two <img src=x onerror=alert(1)>');
    expect(detail.querySelector('img')).toBeNull();
    expect(detail.querySelector('b')?.textContent).not.toBe('Payments');
    expect(within(detail).getByText('Not Assessed')).toBeInTheDocument();
    expect(within(detail).getByText('Not Reviewed')).toBeInTheDocument();
    expect(await within(detail).findByText('None submitted')).toBeInTheDocument();
    expect(detail).toHaveTextContent('Evidence recordsNone submitted');
    expect(detail).toHaveTextContent('Registered byNot recorded');
    // QUICKWIN-12: the QUICKWIN-10 "Assessment Not Available" note is replaced (registered systems can now be
    // assessed); the note still states that nothing is approved, linked or a risk tier.
    expect(within(detail).getByRole('note')).toHaveTextContent(/Governance status.*not a formal risk tier, a governance approval or a compliance determination.*has not been approved\. No evidence has been submitted for it/);
    expect(detail).not.toHaveTextContent(/\b(Low|Medium|High|Critical|Approved|Compliant)\b/);
    expect(screen.getByText('<b>Payments</b> Fraud Scorer', { selector: '.cc-crumb b' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '← Back to AI Registry' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'View details for <b>Payments</b> Fraud Scorer' })).toHaveFocus());
  });

  it('list load failure keeps fixtures visible with an explicit alert; Retry loads registered systems', async () => {
    const api = fakeApi({ listStatus: 503, initial: [existing()] });
    const user = await openRegistry();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('registration storage is unavailable');
    expect(rowFor('Claims Decision Agent')).toBeInTheDocument();
    expect(screen.getByText(/locally registered systems unavailable/)).toBeInTheDocument();
    api.listStatus.value = 200;
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Payments Fraud Scorer')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('empty state: with no registrations, the registered-only view says none are registered yet', async () => {
    fakeApi();
    const user = await openRegistry();
    await screen.findByText(/0 locally registered/);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by record source' }), 'registered');
    expect(screen.getByText('No AI systems have been registered locally yet')).toBeInTheDocument();
  });

  it('keyboard-only registration: open with Enter, move with Tab, submit with Enter', async () => {
    const api = fakeApi();
    const user = await openRegistry();
    screen.getByRole('button', { name: /Register AI System/ }).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Register AI system' })).toHaveFocus();
    await user.tab(); // required-fields note is not focusable; first field
    expect(screen.getByLabelText(/AI system name/)).toHaveFocus();
    await user.keyboard('Keyboard Entered System');
    await user.tab();
    expect(screen.getByLabelText(/Business owner/)).toHaveFocus();
    await user.keyboard('Accessibility Team');
    await user.tab();
    expect(screen.getByLabelText(/AI system type/)).toHaveFocus();
    await user.selectOptions(screen.getByLabelText(/AI system type/), 'AGENTIC_AI');
    await user.tab();
    expect(screen.getByLabelText(/Lifecycle stage/)).toHaveFocus();
    await user.selectOptions(screen.getByLabelText(/Lifecycle stage/), 'PLANNING');
    await user.tab();
    expect(screen.getByLabelText(/Business domain/)).toHaveFocus();
    await user.keyboard('Operations');
    await user.tab();
    expect(screen.getByLabelText(/Business purpose/)).toHaveFocus();
    await user.keyboard('Plans synthetic operational tasks');
    screen.getByLabelText(/Business domain/).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/AI system registered:/)).toBeInTheDocument();
    expect(api.posts).toHaveLength(1);
    expect(api.posts[0].systemType).toBe('AGENTIC_AI');
  });

  it('existing governance views are unchanged: Overview KPI counts fixtures only and the Risk picker lists fixtures only', async () => {
    fakeApi({ initial: [existing()] });
    const user = await openRegistry();
    await screen.findByText('Payments Fraud Scorer');
    await user.click(screen.getByRole('button', { name: 'Overview' }));
    const kpi = (await screen.findByText('Registered AI systems', { selector: '.cc-kpi-top span' })).closest('.cc-kpi') as HTMLElement;
    expect(kpi).toHaveTextContent('03');
    expect(screen.queryByText('Payments Fraud Scorer')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Risk & Controls' }));
    await screen.findByRole('heading', { name: 'Three independent governance gates' });
    const picker = document.querySelector('select.cc-picker') as HTMLSelectElement;
    expect(within(picker).getAllByRole('option').map(o => o.textContent)).toEqual(FIXTURES.map(f => f.name));
  });
});
