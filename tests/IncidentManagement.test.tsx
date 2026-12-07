import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import RegisteredSystemIncidents from '../src/RegisteredSystemIncidents.tsx';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-24 — AI Incident Management workspace against the REAL local API process (isolated temporary SQLite files; the
// browser fetch is forwarded to it, own port range 56000–56499): honest empty state (no incident ≠ no incident occurred),
// sections A–I, registration through the form with server-decided defaults, triage / transition through the forms, a
// closed incident shown read-only with its recorded unresolved items, an affected system that can read but not write,
// untrusted text rendered inert, avoided wording absent, and GMR-INC alerts in the Governance Alerting register.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed API records in this test only
type Rec = Record<string, any>;
// Affirmative claims only (the UI states the negations, e.g. “does not establish … a legal violation”).
const BANNED = /\bincident confirmed by PRASASTEK|serious incident determined|reporting deadline:|notification (sent|submitted) by PRASASTEK|root cause confirmed|\bis compliant\b|certified|tamper-proof audit/i;
const XSS = `<img src=x onerror="window.__incXss = 1"> Synthetic <b>bold</b> description of the reported behaviour`;
let child: ChildProcess | null = null;
let base = '';
const realFetch = globalThis.fetch;
const api = async (p: string, body?: unknown, method?: string): Promise<Rec> => {
  const r = await realFetch(`${base}/api${p}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j)}`);
  return j;
};
const systemBody = (name: string) => ({ name, purpose: 'Synthetic system for incident management UI tests', owner: 'AI Platform Team', systemType: 'GENERATIVE_AI_LLM', domain: 'Retail', lifecycleStage: 'PRODUCTION' });
const record = (id: string, name: string, lifecycleStage = 'PRODUCTION') => ({ schemaVersion: 1, id, name, purpose: 'p', owner: 'o', systemType: 'GENERATIVE_AI_LLM', domain: 'Retail', lifecycleStage, description: null,
  registeredAt: '2026-11-01T00:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', revision: 1, updatedAt: '2026-11-01T00:00:00.000Z', retiredAt: null }) as unknown as Parameters<typeof RegisteredSystemIncidents>[0]['record'];
const forward = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => realFetch(`${base}${new URL(url, 'http://x').pathname}${new URL(url, 'http://x').search}`, init)));
const I = (id: string, rest = '') => `/registry/systems/${id}/incidents${rest}`;
const seed: Rec = {};
const section = (title: RegExp | string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;
const k = () => randomUUID();

beforeAll(async () => {
  const env = tempRegistryEnv();
  const port = 56000 + Math.floor(Math.random() * 500);
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) { try { if ((await realFetch(base + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  seed.empty = (await api('/registry/systems', systemBody('INC UI Empty'))).record;
  seed.form = (await api('/registry/systems', systemBody('INC UI Form'))).record;
  seed.sys = (await api('/registry/systems', systemBody('INC UI Assistant'))).record;
  seed.aff = (await api('/registry/systems', systemBody('INC UI Affected'))).record;
  const S = seed.sys.id;
  // A closed incident (XSS-like description, one open action carried forward, evidence exception) and an open one awaiting triage past its due date.
  const reg = await api(I(S), { title: 'Assistant quoted an outdated refund window', description: XSS, category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT', detectionSource: 'USER_OR_CUSTOMER_REPORT',
    reporterName: 'Synthetic Support Agent', affectedSystemIds: [seed.aff.id], regulatoryReviewRequired: true, submissionKey: k() });
  seed.closed = reg.incidentId;
  const id = seed.closed;
  await api(I(S, `/${id}/triage`), { changes: { assignedOwner: 'Support AI Owner', severity: 'HIGH', severityRationale: 'About forty customers received a wrong refund window.', severityBasis: { affectedPeople: 'About 40 customers (declared)' } },
    expectedRevision: 1, changeReason: 'Initial triage recorded', declaredActor: 'Triage Lead', submissionKey: k() }, 'PATCH');
  let rev = 2;
  for (const to of ['TRIAGED', 'INVESTIGATING', 'RESPONSE_IN_PROGRESS', 'RECOVERING', 'POST_INCIDENT_REVIEW']) await api(I(S, `/${id}/transitions`), { toStatus: to, reason: `Moving to ${to} after review`, declaredActor: 'Incident Lead', expectedRevision: rev++, submissionKey: k() });
  seed.action = (await api(I(S, `/${id}/actions`), { actionType: 'CONTAINMENT', description: 'Withdraw the refund answer template (declared).', owner: 'Support Ops', targetDate: '2026-01-05', declaredActor: 'Incident Lead', submissionKey: k() })).subjectId;
  await api(I(S, `/${id}/post-incident-review`), { summary: 'An outdated policy document remained in the knowledge source.', rootCauseState: 'HYPOTHESIS_RECORDED', rootCause: 'Stale document in the RAG source', declaredReviewOwner: 'Review Owner', expectedRevision: 0, submissionKey: k() });
  await api(I(S, `/${id}/closure`), { closureRationale: 'All declared response steps recorded by the team after the review.', closureDisposition: 'RESPONSE_COMPLETED_RECORDED', evidenceException: 'Transcripts are held by the support team outside this demo (declared).',
    actionDispositions: [{ actionId: seed.action, disposition: 'CARRIED_FORWARD_RECORDED', note: 'Carried into the support backlog' }], declaredActor: 'Incident Lead', expectedRevision: rev, submissionKey: k() });
  seed.open = (await api(I(S), { title: 'Retrieval returned another customer note', description: 'Synthetic: a retrieval result included an unrelated synthetic note.', category: 'SECURITY_OR_PRIVACY_CONCERN',
    detectionSource: 'INTERNAL_STAFF_REPORT', reporterName: 'Synthetic Analyst', assignedOwner: 'Retrieval Owner', triageDueOn: '2026-01-02', submissionKey: k() })).incidentId;
}, 120000);
afterAll(() => { child?.kill('SIGKILL'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete (window as unknown as Rec).__incXss; });

describe('AI incident management on a registered system (real local API)', () => {
  it('shows an honest empty workspace: no incident recorded is not evidence that none occurred (A, B)', async () => {
    forward();
    render(<RegisteredSystemIncidents record={record(seed.empty.id, seed.empty.name)} focusRecordId={null}/>);
    expect(await screen.findByText('No incidents are recorded for this AI system. That is not evidence that no incident occurred.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'AI Incident Management & Response Assurance' })).toBeInTheDocument();
    for (const h of ['A. Incident overview', 'B. Incident register']) expect(screen.getByRole('heading', { name: h })).toBeInTheDocument();
    const counts = screen.getByLabelText('Incident overview counts');
    expect(counts.textContent).toMatch(/Incident records0/);
    expect(counts.textContent).toMatch(/0 of 0 records/);
    expect(screen.queryByRole('heading', { name: /^C\. / })).toBeNull();
    expect(screen.getByText(/does not establish that an AI system failed/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('records an incident through the form with server-decided defaults, then records triage and a transition (B, C, D, I)', async () => {
    forward();
    const user = userEvent.setup();
    const onRecorded = vi.fn();
    render(<RegisteredSystemIncidents record={record(seed.form.id, seed.form.name)} focusRecordId={null} onRecorded={onRecorded}/>);
    await screen.findByText(/That is not evidence that no incident occurred/);
    await user.click(screen.getByText('Record a new incident'));
    await user.type(screen.getByLabelText('Incident title'), 'Chat summary attributed the wrong order');
    await user.type(screen.getByLabelText('Description'), 'Synthetic: the summary named the wrong order number for a customer chat.');
    await user.type(screen.getByLabelText('Declared reporter'), 'Synthetic Agent');
    await user.selectOptions(screen.getByLabelText("Reporter's initial severity (not the recorded severity)"), 'HIGH');
    await user.click(screen.getByRole('button', { name: 'Record incident' }));
    const title = await screen.findByRole('heading', { name: /C\. Incident record & triage — Chat summary attributed the wrong order/ }, { timeout: 10000 });
    const facts = within(title.closest('section') as HTMLElement).getByLabelText('Incident record');
    // Independently: a new incident is REPORTED, classification SUSPECTED, recorded severity UNDETERMINED — the reporter's HIGH is kept apart.
    expect(facts.textContent).toMatch(/^Status\W*Reported revision 1/); expect(facts.textContent).toMatch(/Classification\W*Suspected/);
    expect(facts.textContent).toMatch(/Recorded severity\W*Undetermined/); expect(facts.textContent).toMatch(/reporter's initial severity High \(recorded\)/);
    expect(facts.textContent).toMatch(/Synthetic Agent declared, unverified/);
    for (const h of [/^D\. Lifecycle/, /^E\. Linked governance records/, /^F\. Response actions/, /^G\. Regulatory reporting review/, /^H\. Post-incident review/, /^I\. Timeline/]) expect(screen.getByRole('heading', { name: h })).toBeInTheDocument();
    expect(onRecorded).toHaveBeenCalled();
    // Triage: owner + a declared actor; the lifecycle then offers only the next step.
    await user.click(screen.getByText('Record triage (classification, severity, owner)'));
    await user.type(screen.getByLabelText('Assigned owner', { selector: '#inc-t-owner' }), 'Summaries Owner');
    await user.type(screen.getByLabelText('Change reason', { selector: '#inc-t-reason' }), 'Owner recorded during triage');
    await user.type(document.querySelector('#inc-t-actor') as HTMLElement, 'Triage Lead');
    await user.click(screen.getByRole('button', { name: 'Record triage revision' }));
    expect(await screen.findByText(/Recorded triage revision 2/, {}, { timeout: 10000 })).toBeInTheDocument();
    const life = section(/^D\. Lifecycle/);
    expect(within(life).getAllByRole('button').map((b) => b.textContent)).toEqual(['Mark as triaged']);
    await user.type(within(life).getByLabelText('Documented reason'), 'Owner assigned and triage reviewed');
    await user.click(within(life).getByRole('button', { name: 'Mark as triaged' }));
    await waitFor(() => expect(within(section(/^D\. Lifecycle/)).getByRole('button', { name: 'Mark as investigating' })).toBeInTheDocument(), { timeout: 10000 });
    expect(screen.getByLabelText('Incident lifecycle').querySelector('[aria-current="step"]')?.textContent).toBe('Triaged');
    await waitFor(() => expect(section(/^I\. Timeline/).textContent).toMatch(/Incident registered[\s\S]*Triage revised[\s\S]*Status changed/));
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('shows a closed incident read-only with its recorded unresolved items; untrusted text stays inert (C, F, H, I)', async () => {
    forward();
    const user = userEvent.setup();
    render(<RegisteredSystemIncidents record={record(seed.sys.id, seed.sys.name)} focusRecordId={seed.closed}/>);
    await screen.findByRole('heading', { name: /C\. Incident record & triage — Assistant quoted an outdated refund window/ }, { timeout: 10000 });
    const counts = screen.getByLabelText('Incident overview counts');
    expect(counts.textContent).toMatch(/1 of 2 records/); // one open, one closed, denominator 2
    expect(screen.getByText(/Closed \(recorded\) — read-only/)).toBeInTheDocument();
    const closure = screen.getByLabelText('Recorded closure');
    expect(closure.textContent).toMatch(/Evidence exception documented/);
    expect(closure.textContent).toMatch(/1 response action\(s\) remain open \(disposed at closure, not completed\)\./);
    expect(closure.textContent).toMatch(/A regulatory reporting review is marked as required and no concluded human review is recorded\./);
    expect(closure.textContent).toMatch(/Root cause: HYPOTHESIS_RECORDED/);
    // Read-only: no triage form, no revise buttons, the only lifecycle step offered is reopening.
    expect(screen.queryByText('Record triage (classification, severity, owner)')).toBeNull();
    expect(screen.queryByRole('button', { name: `Revise action ${seed.action}` })).toBeNull();
    expect(within(section(/^D\. Lifecycle/)).getAllByRole('button').map((b) => b.textContent)).toEqual(['Reopen (back to investigating)']);
    // The XSS-like description is shown as text, never executed or parsed as markup.
    expect(screen.getAllByText(/<img src=x onerror=/).length).toBeGreaterThanOrEqual(1);
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect((window as unknown as Rec).__incXss).toBeUndefined();
    const alerts = screen.getByLabelText('Incident-management alerts');
    expect(alerts.textContent).toMatch(/Open response action after its recorded target date — active/);
    expect(alerts.textContent).toMatch(/Regulatory reporting review marked as required — active/);
    await user.click(screen.getByText(/Incident revisions \(8\)/));
    expect(within(section(/^I\. Timeline/)).getAllByRole('row').length).toBe(9); // header + eight revisions
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('an explicitly linked affected system reads the incident but cannot change it (C, D)', async () => {
    forward();
    render(<RegisteredSystemIncidents record={record(seed.aff.id, seed.aff.name)} focusRecordId={seed.closed}/>);
    expect(await screen.findByText(/This AI system is an explicitly linked affected system/, {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByText(/Affected system \(read-only here\)/)).toBeInTheDocument();
    expect(within(section(/^D\. Lifecycle/)).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('Link an existing governance record')).toBeNull();
    expect(screen.queryByText('Record a response action')).toBeNull();
  }, 60000);

  it('filters the register by status with counts and opens an incident from the list (B)', async () => {
    forward();
    const user = userEvent.setup();
    render(<RegisteredSystemIncidents record={record(seed.sys.id, seed.sys.name)} focusRecordId={null}/>);
    expect(await screen.findByText('Showing 2 of 2 incident records.', {}, { timeout: 10000 })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Status', { selector: '#inc-f-status' }), 'OPEN');
    expect(await screen.findByText('Showing 1 of 2 incident records.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open incident Retrieval returned another customer note' }));
    const h = await screen.findByRole('heading', { name: /C\. Incident record & triage — Retrieval returned another customer note/ }, { timeout: 10000 });
    expect(within(h.closest('section') as HTMLElement).getByLabelText('Incident-management alerts').textContent).toMatch(/Incident awaiting triage after its recorded due date — active/);
  }, 60000);

  it('records closure through the form and keeps the confirmation visible once the incident is closed (H) — regression found in Chrome acceptance', async () => {
    // Own system and incident (no due dates, no required review, no action) so no GMR-INC alert or other test's counts change.
    const sys = (await api('/registry/systems', systemBody('INC UI Closure'))).record;
    const id = (await api(I(sys.id), { title: 'Summary named the wrong product line', description: 'Synthetic: a generated summary named the wrong product line.', category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT',
      detectionSource: 'INTERNAL_STAFF_REPORT', reporterName: 'Synthetic Analyst', assignedOwner: 'Summaries Owner', submissionKey: k() })).incidentId;
    let rev = 1;
    for (const to of ['TRIAGED', 'INVESTIGATING', 'RESPONSE_IN_PROGRESS', 'RECOVERING', 'POST_INCIDENT_REVIEW']) await api(I(sys.id, `/${id}/transitions`), { toStatus: to, reason: `Moving to ${to} after review`, declaredActor: 'Incident Lead', expectedRevision: rev++, submissionKey: k() });
    await api(I(sys.id, `/${id}/post-incident-review`), { summary: 'A template referenced a retired product line.', rootCauseState: 'HYPOTHESIS_RECORDED', rootCause: 'Retired product line left in a summary template (hypothesis)', declaredReviewOwner: 'Review Owner', expectedRevision: 0, submissionKey: k() });
    forward();
    const user = userEvent.setup();
    render(<RegisteredSystemIncidents record={record(sys.id, sys.name)} focusRecordId={id}/>);
    await screen.findByRole('heading', { name: /C\. Incident record & triage — Summary named the wrong product line/ }, { timeout: 10000 });
    await user.click(screen.getByText('Record closure', { selector: 'summary' }));
    await user.type(screen.getByLabelText('Closure rationale'), 'Declared response recorded by the team after the review.');
    await user.type(screen.getByLabelText('Evidence exception (when no admissible evidence is linked)'), 'Synthetic demo: no evidence record is held for this incident (declared).');
    await user.type(document.querySelector('#inc-c-actor') as HTMLElement, 'Incident Lead');
    await user.click(screen.getByRole('button', { name: 'Record closure' }));
    // The closure form unmounts once the status is CLOSED; the confirmation must still be shown.
    // Wait for the CLOSED detail first (the form has unmounted by then), THEN require the confirmation to still be shown.
    expect(await screen.findByText(/Closed \(recorded\) — read-only/, {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByText(/Recorded closure\. Closing an incident does not clear governance alerts/)).toBeInTheDocument();
    expect(screen.getByLabelText('Recorded closure').textContent).toMatch(/Evidence exception documented/);
    expect(screen.queryByText('Record closure', { selector: 'summary' })).toBeNull();
  }, 60000);

  it('lists GMR-INC alerts in the Governance Alerting register under Incident management', async () => {
    forward();
    const user = userEvent.setup();
    render(<GovernanceAlerting refreshToken={0} registeredName={(id: string) => (id === seed.sys.id ? seed.sys.name : null)} onOpenSource={() => undefined}/>);
    await user.selectOptions(await screen.findByLabelText('Filter alerts by category'), 'INCIDENT_MANAGEMENT');
    // Independently: active GMR-INC conditions are the late open action (002), the open reporting review (003) of the closed incident,
    // and the overdue triage (001) of the open incident — three alerts.
    await waitFor(() => expect(screen.getAllByRole('button', { name: /View details of alert GAL-/ }).length).toBe(3), { timeout: 10000 });
    expect(document.body.textContent).toMatch(/Incident management/);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);
});
