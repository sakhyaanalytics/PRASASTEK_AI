import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-12 — risk assessment of a locally registered AI system from its detail view. The fake
// backend mirrors server/index.mjs: the assessed system resolves by id, the declared facts plus a
// server-supplied authorization UNKNOWN go through the deterministic gate rules (so only BLOCKED or
// REVIEW_REQUIRED are reachable), every stored assessment is also a structured history event, and
// a reused submission key returns the stored record instead of creating another.

const FIXTURES = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-002', name: 'Claims Decision Agent', purpose: 'p', owner: 'Avery Lewis', type: 'Agentic AI', model: 'm', risk: 'High', status: 'Review', evidence: 75 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'p', owner: 'Jordan Patel', type: 'Generative AI', model: 'm', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const STATE = { systems: FIXTURES, evidence: [{ id: 'EV-102', name: 'Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' }], audit: [], approvalStatus: 'PENDING', alertRaised: false, pending: null };
const HEALTH = { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false };
const PROV = { label: 'Local AI System Registration', storage: 'local-sqlite-database', source: 'local-registration', durability: 'd', limitations: 'l' };
const HPROV = { label: 'Local AI System Change History', storage: 'local-sqlite-database', durability: 'd', limitations: 'Not tamper-proof' };
const APROV = { label: 'Registered AI System Risk Assessments', storage: 'local-sqlite-database', source: 'synthetic-demonstration', durability: 'd', limitations: 'l' };
const GPROV = { label: 'Persistent Local Governance History', storage: 'local-sqlite-database', source: 'synthetic-demonstration', durability: 'd', limitations: 'l' };
const SYS = 'AIS-00000000AAAA';
const OTHER = 'AIS-00000000BBBB';
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;
type Rec = Record<string, unknown>;
const sys = (over: Rec = {}): Rec => ({ schemaVersion: 1, id: SYS, name: 'Payments Fraud Scorer', purpose: 'Scores synthetic payments for fraud review', owner: 'Risk Analytics Team', systemType: 'ML', domain: 'Payments', lifecycleStage: 'DEVELOPMENT', description: null, registeredAt: '2026-11-30T08:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', ...over });
const eventId = (n: number) => `gae_00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

interface Opts { systems?: Rec[]; postResponder?: (body: Rec) => Response | Promise<Response> | null; delayPost?: () => Promise<void> }
function backend(opts: Opts = {}) {
  const systems = (opts.systems ?? [sys(), sys({ id: OTHER, name: 'Unassessed Helper Model', owner: 'Ops Team' })]).map(s => ({ ...s }));
  const revision: Record<string, number> = Object.fromEntries(systems.map(s => [s.id as string, 1]));
  const assessments: Rec[] = [];
  const keys = new Map<string, Rec>();
  const posts: Rec[] = [];
  let seq = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (url.endsWith('/api/health')) return json(200, HEALTH);
    if (url.endsWith('/api/state')) return json(200, STATE);
    if (url.endsWith('/api/technical-evidence/github/status')) return json(404, { error: 'not used' });
    if (url.includes('/api/governance/assessment-history')) {
      const records = [...assessments].reverse().map(a => ({ schemaVersion: 1, eventId: a.eventId, sequence: a.sequence, eventType: 'risk.assessment.completed', aiSystemId: a.aiSystemId, decision: a.decision, policyVersion: a.policyVersion, recordedAt: a.recordedAt, source: 'synthetic-demonstration', actorSubject: null, actorVerification: 'unverified' }));
      return json(200, { records, page: { limit: 20, returned: records.length, total: records.length, nextBefore: null }, filter: { systemId: null }, provenance: GPROV, integrity: { unreadableRecords: 0 } });
    }
    if (url.endsWith('/api/registry/systems') && method === 'GET') return json(200, { records: systems, total: systems.length, capacity: 500, provenance: PROV, integrity: { unreadableRecords: 0 } });
    if (url.endsWith('/api/registry/systems/assessment-status')) {
      const ids = [...new Set(assessments.map(a => a.aiSystemId as string))];
      const statuses = ids.map(id => { const mine = assessments.filter(a => a.aiSystemId === id); return { systemId: id, count: mine.length, latest: mine[mine.length - 1] }; });
      return json(200, { statuses, provenance: APROV });
    }
    const h = /\/api\/registry\/systems\/([^/]+)\/history$/.exec(url);
    if (h) { const s = systems.find(x => x.id === h[1]); return s ? json(200, { systemId: s.id, record: s, revision: revision[s.id as string], records: [], page: { limit: 20, returned: 0, total: 0 }, provenance: HPROV, integrity: { unreadableRecords: 0 } }) : json(404, { error: 'x' }); }
    const m = /\/api\/registry\/systems\/([^/]+)\/risk-assessments$/.exec(url);
    if (m && method === 'GET') {
      const records = assessments.filter(a => a.aiSystemId === m[1]).reverse();
      return json(200, { systemId: m[1], records: records.slice(0, 10), page: { limit: 10, returned: Math.min(10, records.length), total: records.length }, provenance: APROV, integrity: { unreadableRecords: 0 } });
    }
    if (m && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Rec;
      posts.push(body);
      if (opts.delayPost) await opts.delayPost();
      const custom = opts.postResponder?.(body);
      if (custom) return custom;
      const s = systems.find(x => x.id === m[1]);
      if (!s) return json(404, { error: 'No locally registered AI system has this identifier.', code: 'REGISTERED_ASSESSMENT_NOT_FOUND' });
      const prior = keys.get(body.submissionKey as string);
      if (prior) return json(200, { assessment: prior, replayed: true, provenance: APROV });
      if (body.expectedRevision !== revision[s.id as string]) return json(409, { error: 'This AI system was changed after you opened it. Review the latest details before assessing it.', code: 'REGISTERED_ASSESSMENT_STALE_REVISION' });
      const prohibited = body.legalApplicability === 'PROHIBITED';
      const n = ++seq;
      const a: Rec = {
        eventId: eventId(n), sequence: n, aiSystemId: s.id, decision: prohibited ? 'BLOCKED' : 'REVIEW_REQUIRED', policyVersion: 'demo-v1',
        recordedAt: new Date(Date.UTC(2026, 11, 1, 9, n)).toISOString(), source: 'synthetic-demonstration', actorVerification: 'unverified',
        legalGate: body.legalApplicability === 'PERMITTED' ? 'CLEARED_FOR_DEMO' : 'REQUIRES_LEGAL_REVIEW',
        controlGate: prohibited ? 'BLOCKED' : body.controlStatus === 'PASSED' ? 'PASSED' : body.controlStatus === 'DEFICIENT' ? 'OPEN_FINDINGS' : 'UNKNOWN_FINDINGS',
        authorizationGate: 'NOT_AUTHORIZED',
        facts: { legalApplicability: body.legalApplicability, controlStatus: body.controlStatus, authorizationStatus: 'UNKNOWN' },
        factProvenance: { legalApplicability: 'ASSESSOR_DECLARED_UNVERIFIED', controlStatus: 'ASSESSOR_DECLARED_UNVERIFIED', authorizationStatus: 'SERVER_NO_AUTHORIZATION_RECORD' },
        basis: String(body.basis).trim(),
        assessedSystem: { name: s.name, systemType: s.systemType, owner: s.owner, domain: s.domain, lifecycleStage: s.lifecycleStage, revision: revision[s.id as string] },
      };
      assessments.push(a);
      keys.set(body.submissionKey as string, a);
      return json(201, { assessment: a, replayed: false, provenance: APROV });
    }
    return json(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { posts, assessments, revision, systems };
}

async function openRegistry() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: 'AI Registry' }));
  await screen.findByRole('heading', { name: 'AI Systems Registry' });
  return user;
}
async function openDetail(user: ReturnType<typeof userEvent.setup>, name = 'Payments Fraud Scorer') {
  await user.click(await screen.findByRole('button', { name: `View details for ${name}` }));
  const heading = await screen.findByRole('heading', { name, level: 2 });
  return heading.closest('section') as HTMLElement;
}
const riskFact = (detail: HTMLElement) => within(detail).getByText('Risk assessment', { selector: 'dt' }).nextElementSibling as HTMLElement;
const assessSection = () => screen.getByRole('heading', { name: 'Risk assessment', level: 3 }).closest('section') as HTMLElement;
const historyRows = () => within(within(assessSection()).getByRole('table')).getAllByRole('row').slice(1);
describe('QUICKWIN-12 registered-system risk assessment', () => {
  it('Not Assessed → Assess AI System with explicit declared facts → actual decision, policy version and event ID; status and history derive from stored records', async () => {
    const api = backend();
    const user = await openRegistry();
    const row = within(screen.getByRole('table')).getByText('Payments Fraud Scorer').closest('tr') as HTMLElement;
    await waitFor(() => expect(row).toHaveTextContent('Not Assessed'));
    const detail = await openDetail(user);
    await waitFor(() => expect(within(riskFact(detail)).getByText('Not Assessed')).toBeInTheDocument());
    expect(assessSection()).toHaveTextContent('No completed assessment is recorded for this system.');
    expect(assessSection()).toHaveTextContent('No completed assessments have been recorded for this system.');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Assess AI System' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Assess AI System' }));
    expect(screen.getByRole('heading', { name: 'Assess AI system' })).toHaveFocus();
    const context = within(assessSection()).getByRole('group', { name: 'Assess AI system' });
    for (const text of ['Payments Fraud Scorer', SYS, 'ML', 'Risk Analytics Team', 'Payments', 'Development']) expect(context).toHaveTextContent(text);
    expect(context).toHaveTextContent('Authorization status: Unknown');

    // Nothing is preselected or inferred from the registration: an empty run is refused client-side.
    expect(screen.getAllByRole('radio').every(r => !(r as HTMLInputElement).checked)).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Run assessment' }));
    const summary = await screen.findByRole('alert');
    expect(summary).toHaveTextContent(/Legal applicability.*Control status.*Assessment basis/);
    expect(api.posts).toHaveLength(0);

    await user.click(within(screen.getByRole('group', { name: /Legal applicability/ })).getByRole('radio', { name: /^Permitted/ }));
    await user.click(within(screen.getByRole('group', { name: /critical controls/ })).getByRole('radio', { name: /^Passed/ }));
    await user.type(screen.getByLabelText(/Assessment basis/), 'Synthetic declaration for the demo <b>x</b>');
    await user.click(screen.getByRole('button', { name: 'Run assessment' }));

    const confirm = await screen.findByText(/Assessment recorded: Review required \(REVIEW_REQUIRED\) under policy demo-v1 · event gae_00000000-0000-4000-8000-000000000001/);
    await waitFor(() => expect(confirm.closest('[role="status"]')).toHaveFocus());
    expect(confirm).toHaveTextContent('Lifecycle, ownership and authorization are unchanged.');
    expect(api.posts).toHaveLength(1);
    expect(Object.keys(api.posts[0]).sort()).toEqual(['basis', 'controlStatus', 'expectedRevision', 'legalApplicability', 'submissionKey']);
    expect(api.posts[0]).toMatchObject({ legalApplicability: 'PERMITTED', controlStatus: 'PASSED', expectedRevision: 1 });

    await waitFor(() => expect(riskFact(detail)).toHaveTextContent(/REVIEW_REQUIRED.*Latest Recorded Assessment · Review required · policy demo-v1 \(assessment decision, not a risk tier\)/));
    const latest = screen.getByRole('heading', { name: 'Latest Recorded Assessment' }).parentElement as HTMLElement;
    expect(latest).toHaveTextContent('demo-v1');
    expect(latest).toHaveTextContent(eventId(1));
    expect(latest).toHaveTextContent('Legal gate: Cleared (demo) · Control gate: Passed · Authorization gate: Not authorized');
    expect(latest).toHaveTextContent('Legal applicability: Permitted — Declared by the assessor · not verified evidence');
    expect(latest).toHaveTextContent('Authorization status: Unknown — Set by the server · no authorization record exists');
    expect(latest).toHaveTextContent('Synthetic declaration for the demo <b>x</b>');
    expect(latest.querySelector('b b, script')).toBeNull();
    expect(historyRows()).toHaveLength(1);

    // Registration facts are unchanged: no approval, no risk tier, stage and owner as before.
    expect(within(detail).getByText('Not Reviewed')).toBeInTheDocument();
    expect(within(detail).getByText('Development', { selector: '.chg-current dd' })).toBeInTheDocument();
    expect(detail).not.toHaveTextContent(/\b(Low|Medium|High|Critical|Approved|Compliant|Eligible for approval)\b/);
    expect(api.systems[0].lifecycleStage).toBe('DEVELOPMENT');
  });

  it('reassessment adds a record (newest first, none overwritten); registry rows show the stored decision only for assessed systems; search context survives Back', async () => {
    backend();
    const user = await openRegistry();
    await user.type(screen.getByRole('textbox', { name: 'Search registered AI systems' }), 'Fraud');
    const detail = await openDetail(user);
    for (const [legal, control, basis] of [['Permitted', 'Passed', 'First synthetic assessment'], ['Prohibited', 'Unknown', 'Second synthetic assessment']]) {
      await waitFor(() => expect(screen.getByRole('button', { name: /^(Assess AI System|Reassess)$/ })).toBeEnabled());
      await user.click(screen.getByRole('button', { name: /^(Assess AI System|Reassess)$/ }));
      await user.click(within(screen.getByRole('group', { name: /Legal applicability/ })).getByRole('radio', { name: new RegExp('^' + legal) }));
      await user.click(within(screen.getByRole('group', { name: /critical controls/ })).getByRole('radio', { name: new RegExp('^' + control) }));
      await user.type(screen.getByLabelText(/Assessment basis/), basis);
      await user.click(screen.getByRole('button', { name: 'Run assessment' }));
      await screen.findByText(new RegExp(`Assessment recorded: .* event ${legal === 'Permitted' ? eventId(1) : eventId(2)}`));
    }
    await waitFor(() => expect(historyRows()).toHaveLength(2));
    expect(historyRows()[0]).toHaveTextContent(/BLOCKED.*Legal: Prohibited · Controls: Unknown · Authorization: Unknown.*gae_00000000-0000-4000-8000-000000000002/);
    expect(historyRows()[1]).toHaveTextContent(/REVIEW_REQUIRED.*Legal: Permitted · Controls: Passed.*gae_00000000-0000-4000-8000-000000000001/);
    expect(riskFact(detail)).toHaveTextContent('BLOCKED');
    expect(screen.getByRole('button', { name: 'Reassess' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '← Back to AI Registry' }));
    expect(screen.getByRole('textbox', { name: 'Search registered AI systems' })).toHaveValue('Fraud');
    const table = screen.getByRole('table');
    expect(within(table).queryByText('Unassessed Helper Model')).not.toBeInTheDocument();
    const row = within(table).getByText('Payments Fraud Scorer').closest('tr') as HTMLElement;
    await waitFor(() => expect(row).toHaveTextContent(/BLOCKED.*Latest recorded assessment · not a risk tier/));
    await waitFor(() => expect(screen.getByRole('button', { name: 'View details for Payments Fraud Scorer' })).toHaveFocus());
    await user.clear(screen.getByRole('textbox', { name: 'Search registered AI systems' }));
    const other = within(screen.getByRole('table')).getByText('Unassessed Helper Model').closest('tr') as HTMLElement;
    expect(other).toHaveTextContent('Not Assessed');
  });

  it('one Run action sends one request: a double click while in flight does not create a second assessment', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    const api = backend({ delayPost: () => gate });
    const user = await openRegistry();
    await openDetail(user);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assess AI System' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Assess AI System' }));
    await user.click(within(screen.getByRole('group', { name: /Legal applicability/ })).getByRole('radio', { name: /^Unknown/ }));
    await user.click(within(screen.getByRole('group', { name: /critical controls/ })).getByRole('radio', { name: /^Deficient/ }));
    await user.type(screen.getByLabelText(/Assessment basis/), 'Synthetic duplicate check');
    const run = screen.getByRole('button', { name: 'Run assessment' });
    await user.dblClick(run);
    expect(await screen.findByRole('button', { name: 'Running assessment…' })).toBeDisabled();
    release();
    await screen.findByText(/Assessment recorded: Review required/);
    expect(api.posts).toHaveLength(1);
    expect(api.assessments).toHaveLength(1);
  });

  it('storage failure: no success is shown, status stays Not Assessed and the form stays open with the sanitized message', async () => {
    const api = backend({ postResponder: () => json(503, { error: 'The assessment could not be durably recorded. No risk decision was recorded.', code: 'REGISTERED_ASSESSMENT_WRITE_FAILED' }) });
    const user = await openRegistry();
    const detail = await openDetail(user);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assess AI System' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Assess AI System' }));
    await user.click(within(screen.getByRole('group', { name: /Legal applicability/ })).getByRole('radio', { name: /^Permitted/ }));
    await user.click(within(screen.getByRole('group', { name: /critical controls/ })).getByRole('radio', { name: /^Passed/ }));
    await user.type(screen.getByLabelText(/Assessment basis/), 'Synthetic storage failure');
    await user.click(screen.getByRole('button', { name: 'Run assessment' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The assessment could not be durably recorded. No risk decision was recorded.');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.queryByText(/Assessment recorded/)).not.toBeInTheDocument();
    expect(within(riskFact(detail)).getByText('Not Assessed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run assessment' })).toBeEnabled();
    expect(api.assessments).toHaveLength(0);
  });

  it('stale revision is refused with an explanation; a retired system offers no assessment', async () => {
    const api = backend({ systems: [sys(), sys({ id: OTHER, name: 'Retired Legacy Model', lifecycleStage: 'RETIRED' })] });
    const user = await openRegistry();
    await openDetail(user);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assess AI System' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Assess AI System' }));
    api.revision[SYS] = 2; // changed elsewhere after the detail was loaded
    await user.click(within(screen.getByRole('group', { name: /Legal applicability/ })).getByRole('radio', { name: /^Permitted/ }));
    await user.click(within(screen.getByRole('group', { name: /critical controls/ })).getByRole('radio', { name: /^Passed/ }));
    await user.type(screen.getByLabelText(/Assessment basis/), 'Synthetic stale check');
    await user.click(screen.getByRole('button', { name: 'Run assessment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed after you opened it.*latest details have been reloaded/);
    expect(api.assessments).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: '← Back to AI Registry' }));
    await openDetail(user, 'Retired Legacy Model');
    await waitFor(() => expect(assessSection()).toHaveTextContent('Retired systems cannot be assessed in this demonstration.'));
    expect(screen.queryByRole('button', { name: /^(Assess AI System|Reassess)$/ })).not.toBeInTheDocument();
  });

  it('Monitoring and Governance Pulse resolve a registered-system assessment to that system (never a fixture) and link to its detail; Back to Monitoring returns', async () => {
    const api = backend();
    const user = await openRegistry();
    await openDetail(user);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assess AI System' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Assess AI System' }));
    await user.click(within(screen.getByRole('group', { name: /Legal applicability/ })).getByRole('radio', { name: /^Permitted/ }));
    await user.click(within(screen.getByRole('group', { name: /critical controls/ })).getByRole('radio', { name: /^Passed/ }));
    await user.type(screen.getByLabelText(/Assessment basis/), 'Synthetic monitoring check');
    await user.click(screen.getByRole('button', { name: 'Run assessment' }));
    await screen.findByText(/Assessment recorded/);
    expect(api.assessments[0].aiSystemId).toBe(SYS);

    await user.click(screen.getByRole('button', { name: 'Monitoring' }));
    const hist = (await screen.findByRole('list', { name: 'Persisted risk assessment events' }));
    const item = await within(hist).findByText(/Payments Fraud Scorer · Review required/);
    const li = item.closest('li') as HTMLElement;
    expect(li).toHaveTextContent(SYS);
    expect(li).toHaveTextContent('Locally registered system');
    expect(li).not.toHaveTextContent(/AI-00[123]|Customer Support RAG|Claims Decision Agent|HR Screening Copilot/);
    const signalRow = (await screen.findAllByText(/Locally registered system/, { selector: 'td small' }))[0].closest('tr') as HTMLElement;
    expect(signalRow).toHaveTextContent('Payments Fraud Scorer');
    const view = within(signalRow).getByRole('button', { name: /View registered AI system Payments Fraud Scorer/ });
    await user.click(view);
    await screen.findByRole('heading', { name: 'Payments Fraud Scorer', level: 2 });
    await user.click(screen.getByRole('button', { name: '← Back to Monitoring' }));
    await screen.findByRole('heading', { name: 'Monitoring & Alerts' });
    await waitFor(() => expect(document.getElementById(view.id)).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'AI Governance Pulse' }));
    const pulseHist = await screen.findByRole('list', { name: 'Persisted risk assessment events' });
    const open = await within(pulseHist).findByRole('button', { name: /Open registered AI system Payments Fraud Scorer \(AIS-00000000AAAA\)/ });
    await user.click(open);
    await screen.findByRole('heading', { name: 'Payments Fraud Scorer', level: 2 });
    expect(screen.getByRole('button', { name: '← Back to AI Registry' })).toBeInTheDocument();
  });
});
