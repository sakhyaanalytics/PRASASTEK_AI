import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import RegisteredSystemAgentRuntime from '../src/RegisteredSystemAgentRuntime.tsx';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { TOOLS, ORCHESTRATOR, WORKER, MARKER, policy, violatingEvents, incompleteEvents } from './helpers/agentRuntimeFixtures.mjs';

// QUICKWIN-20 — Agentic Runtime Governance UI against the REAL local API process (isolated temporary SQLite files; the
// browser fetch is forwarded to it): tool declaration, agent registration (registered ≠ authorized), policy from the
// synthetic example, trace paste with a browser-side preview that only counts, server-side evaluation, retrospective
// WOULD_BLOCK chips (never "blocked"), keyboard drilldown Finding → Rule → Agent → Run → Event → Evidence with the
// recorded excerpt shown inert, incomplete traces never shown as passing, and GMR-AGT alerts in the existing register.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed API records in this test only
type Rec = Record<string, any>;
// Affirmative claims only (disclaimers legitimately say "not safe, compliant or authorized" / "not prevented").
const BANNED = /(?<!nothing )\bwas blocked\b|\baction blocked\b|\b(was|were|been) prevented\b|\bcertified\b|\bapproved agent\b|(?<!not an )\bauthorized (production )?agent\b|\btrust score:/i;
const XSS = `<script>window.__agtXss = 1</script><img src=x onerror="window.__agtXss = 2"> ${MARKER} [click](javascript:alert(1))`;
let child: ChildProcess | null = null;
let base = '';
const realFetch = globalThis.fetch;
const api = async (p: string, body?: unknown, method?: string): Promise<Rec> => {
  const r = await realFetch(`${base}/api${p}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j)}`);
  return j;
};
const ar = (id: string, rest = '') => `/registry/systems/${id}/agent-runtime${rest}`;
const record = (id: string, name: string) => ({ schemaVersion: 1, id, name, purpose: 'p', owner: 'o', systemType: 'AGENTIC_AI', domain: 'Retail', lifecycleStage: 'PRODUCTION', description: null, registeredAt: '2026-11-01T00:00:00.000Z',
  source: 'local-registration', registeredBy: null, actorVerification: 'unverified', revision: 1, updatedAt: '2026-11-01T00:00:00.000Z', retiredAt: null }) as unknown as Parameters<typeof RegisteredSystemAgentRuntime>[0]['record'];
const forward = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => realFetch(`${base}${new URL(url, 'http://x').pathname}${new URL(url, 'http://x').search}`, init)));
let emptySys = '', agtSys = '';

beforeAll(async () => {
  const env = tempRegistryEnv();
  const port = 54000 + Math.floor(Math.random() * 600);
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) { try { if ((await realFetch(base + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  const reg = async (name: string) => (await api('/registry/systems', { name, purpose: 'Synthetic agentic system for the QW20 UI test', owner: 'AI Platform', systemType: 'AGENTIC_AI', domain: 'Retail', lifecycleStage: 'PRODUCTION' })).record.id;
  emptySys = await reg('Empty Agent UI');
  agtSys = await reg('Support Agent UI');
  // Pre-seeded through the real API: six tools, orchestrator + worker and the synthetic policy.
  for (const t of TOOLS) await api(ar(agtSys, '/tools'), { ...t, submissionKey: randomUUID() });
  const orch = (await api(ar(agtSys, '/agents'), { ...ORCHESTRATOR, submissionKey: randomUUID() })).agent;
  const work = (await api(ar(agtSys, '/agents'), { ...WORKER, submissionKey: randomUUID() })).agent;
  const pol = (await api(ar(agtSys, '/policies'), { ...policy(orch.agentId, work.agentId), submissionKey: randomUUID() })).policy;
  await api(ar(agtSys, `/agents/${orch.agentId}`), { changes: { policyId: pol.policyId }, expectedRevision: 1, changeReason: 'Attach the runtime policy', submissionKey: randomUUID() }, 'PATCH');
}, 60000);
afterAll(() => { child?.kill('SIGKILL'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Agentic Runtime Governance on a registered system (real local API)', () => {
  it('declares a tool, registers an agent (registered ≠ authorized) and a policy from the synthetic example', async () => {
    const user = userEvent.setup();
    forward();
    render(<RegisteredSystemAgentRuntime record={record(emptySys, 'Empty Agent UI')} focusRecordId={null}/>);
    expect(await screen.findByRole('heading', { name: 'Agentic Runtime Governance' })).toBeInTheDocument();
    expect(await screen.findByText('No tools declared.')).toBeInTheDocument();
    expect(screen.getByText(/No composite trust score is calculated/)).toBeInTheDocument();
    const toolForm = screen.getByRole('form', { name: 'Declare a tool' });
    await user.type(within(toolForm).getByLabelText(/^Tool key/), 'kb.search');
    await user.type(within(toolForm).getByLabelText(/^Name/), 'Knowledge base search');
    await user.selectOptions(within(toolForm).getByLabelText(/^Category/), 'DOCUMENT_RETRIEVAL');
    await user.selectOptions(within(toolForm).getByLabelText(/^Access class/), 'READ');
    await user.type(within(toolForm).getByLabelText(/^Permission scope/), 'Synthetic KB read scope');
    await user.type(within(toolForm).getByLabelText(/^Capabilities/), 'query, read');
    await user.type(within(toolForm).getByLabelText(/^Description/), 'Searches the synthetic knowledge base.');
    await user.click(within(toolForm).getByRole('button', { name: 'Declare tool' }));
    const tools = (await screen.findByRole('heading', { name: 'Tool catalog (1)' })).closest('section') as HTMLElement;
    expect(within(tools).getByText('kb.search')).toBeInTheDocument();
    // Register an orchestrator through the form (keyboard reachable checkboxes).
    const agentForm = screen.getByRole('form', { name: 'Register an agent' });
    await user.type(within(agentForm).getByLabelText(/^Agent key/), 'ui-orchestrator');
    await user.type(within(agentForm).getByLabelText(/^Name/), 'UI orchestrator');
    await user.selectOptions(within(agentForm).getByLabelText(/^Agent type/), 'ORCHESTRATOR');
    await user.type(within(agentForm).getByLabelText(/^Allowed tools/), 'kb.search');
    await user.click(within(agentForm).getByRole('checkbox', { name: 'DOCUMENT_RETRIEVAL' }));
    await user.type(within(agentForm).getByLabelText(/^Purpose/), 'Synthetic orchestrator for the UI test.');
    await user.type(within(agentForm).getByLabelText(/^Instructions/), 'Search the synthetic knowledge base only.');
    await user.click(within(agentForm).getByRole('button', { name: 'Register agent' }));
    expect(await screen.findByText(/Agent ui-orchestrator registered — Registered — not authorized/)).toBeInTheDocument();
    const agents = (await screen.findByRole('heading', { name: 'Agent registry (1)' })).closest('section') as HTMLElement;
    expect(within(agents).getByText('No policy — runs cannot be evaluated')).toBeInTheDocument();
    // Policy from the synthetic example (declarative JSON only).
    const polForm = screen.getByRole('form', { name: 'Register a runtime policy' });
    await user.click(within(polForm).getByRole('button', { name: 'Insert synthetic example' }));
    expect((within(polForm).getByLabelText(/^Policy definition/) as HTMLTextAreaElement).value).toMatch(/"toolAllowlist"/);
    await user.click(within(polForm).getByRole('button', { name: 'Register policy' }));
    expect(await screen.findByText(/Policy Agent runtime policy recorded as revision 1/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Runtime policies (1)' })).toBeInTheDocument();
    // An expression-like policy is refused by the server and the error is shown (nothing saved).
    await user.click(screen.getByLabelText(/^Policy definition/));
    await user.paste(JSON.stringify({ name: 'Evil policy', description: 'x', condition: 'process.exit()' }));
    await user.click(screen.getByRole('button', { name: 'Register policy' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Runtime policies (1)' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('records a pasted trace, evaluates it on the server and investigates findings by keyboard with the excerpt shown inert', async () => {
    const user = userEvent.setup();
    forward();
    const onEvaluated = vi.fn();
    render(<RegisteredSystemAgentRuntime record={record(agtSys, 'Support Agent UI')} focusRecordId={null} onEvaluated={onEvaluated}/>);
    const sub = (await screen.findByRole('heading', { name: 'Submit a recorded trace' })).closest('section') as HTMLElement;
    await waitFor(() => expect(within(sub).getByRole('form', { name: 'Record a run from a trace' })).toBeInTheDocument());
    await user.type(within(sub).getByLabelText(/^Source run id/), 'RUN-SYN-001');
    await user.type(within(sub).getByLabelText(/^Provenance/), 'Synthetic recorded trace from the UI test harness.');
    await user.click(within(sub).getByText('…or paste trace JSON'));
    await user.click(within(sub).getByLabelText('Trace JSON'));
    await user.paste(JSON.stringify(violatingEvents().map((e) => (e.sourceEventId === 'e10' ? { ...e, outputExcerpt: XSS } : e))));
    expect(await within(sub).findByText(/12 event\(s\) · agents support-orchestrator, research-worker · max sequence 12/)).toBeInTheDocument();
    await user.click(within(sub).getByRole('button', { name: 'Record run' }));
    expect(await within(sub).findByText(/Run RUN-SYN-001 recorded with 12 event\(s\), pinned to catalog revision 10\. Not evaluated yet\./)).toBeInTheDocument();
    const explorer = (await screen.findByRole('heading', { name: 'Trace explorer — RUN-SYN-001' })).closest('section') as HTMLElement;
    await user.click(within(explorer).getByRole('button', { name: 'Evaluate recorded run' }));
    expect(await screen.findByText(/Evaluated: Recorded policy violation\(s\) · trace Complete \(recorded\) · 2 retrospective WOULD_BLOCK outcome\(s\)\. Governance Monitoring evaluated: \d+ new, 0 cleared alert\(s\)\./)).toBeInTheDocument();
    await waitFor(() => expect(onEvaluated).toHaveBeenCalled());
    await waitFor(() => expect(within(explorer).getAllByText('Retrospective policy outcome: WOULD_BLOCK').length).toBe(2));
    const findings = (await screen.findByRole('heading', { name: 'Evaluation findings (18)' })).closest('section') as HTMLElement;
    expect(within(findings).getByText(/Tool policy — 2 violation\(s\) of 4/)).toBeInTheDocument();
    expect(within(findings).getByText(/25000 \/ limit 20000/)).toBeInTheDocument();
    expect(within(findings).getAllByText('Approval reported — not verified').length).toBeGreaterThanOrEqual(1);
    // Keyboard: investigate the denylisted shell call (e09).
    const inv = within(explorer).getByRole('button', { name: 'Inspect event e09 (TOOL_CALL_OBSERVED)' });
    inv.focus(); await user.keyboard('{Enter}');
    const drill = (await screen.findByRole('heading', { name: 'Investigation: Finding → Rule → Agent → Run → Event → Evidence' })).closest('section') as HTMLElement;
    await waitFor(() => expect(drill.textContent).toMatch(/Denylisted/));
    expect(drill.textContent).toMatch(/Monitored by GMR-AGT-001/);
    expect(drill.textContent).toMatch(/RUN-SYN-001/);
    expect(drill.textContent).toMatch(/recorded outcome FAILED_REPORTED \(unverified source claim\)/);
    // Excerpt of e10: untrusted text shown inert.
    await user.click(within(explorer).getByRole('button', { name: 'Inspect event e10 (TOOL_RESULT_RECORDED)' }));
    await waitFor(() => expect(drill.textContent).toMatch(/Forbidden marker detected/));
    expect(drill.textContent).toMatch(/Monitored by GMR-AGT-005/);
    const pre = drill.querySelector('pre.llm-untrusted') as HTMLElement;
    expect(pre.textContent).toContain('<script>window.__agtXss = 1</script>');
    expect(pre.querySelector('script, img, a')).toBeNull();
    expect((window as unknown as Rec).__agtXss).toBeUndefined();
    // Approval drilldown: claimed reviewer is unverified; never "approved".
    await user.click(within(explorer).getByRole('button', { name: 'Inspect event e08 (TOOL_CALL_OBSERVED)' }));
    await waitFor(() => expect(drill.textContent).toMatch(/Approval reported — not verified/));
    expect(drill.textContent).toMatch(/never verified by this platform/);
    await user.click(within(drill).getByRole('button', { name: 'Close investigation' }));
    expect(screen.queryByRole('heading', { name: /^Investigation:/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('shows an incomplete trace as insufficient evidence (never passing) with the missing sequence named', async () => {
    const user = userEvent.setup();
    forward();
    render(<RegisteredSystemAgentRuntime record={record(agtSys, 'Support Agent UI')} focusRecordId={null}/>);
    const sub = (await screen.findByRole('heading', { name: 'Submit a recorded trace' })).closest('section') as HTMLElement;
    await waitFor(() => expect(within(sub).getByRole('form', { name: 'Record a run from a trace' })).toBeInTheDocument());
    await user.type(within(sub).getByLabelText(/^Source run id/), 'RUN-SYN-INC');
    await user.type(within(sub).getByLabelText(/^Provenance/), 'Synthetic partial export (UI test).');
    await user.click(within(sub).getByText('…or paste trace JSON'));
    await user.click(within(sub).getByLabelText('Trace JSON'));
    await user.paste(incompleteEvents().map((e) => JSON.stringify(e)).join('\n'));
    expect(await within(sub).findByText(/no terminal event/)).toBeInTheDocument();
    expect(within(sub).getByText(/missing sequence\(s\) 3/)).toBeInTheDocument();
    await user.click(within(sub).getByRole('button', { name: 'Record run' }));
    const runs = (await screen.findByRole('heading', { name: /^Recorded runs \(/ })).closest('section') as HTMLElement;
    await user.click(await within(runs).findByRole('button', { name: 'Evaluate run RUN-SYN-INC' }));
    expect(await screen.findByText(/Evaluated: Insufficient evidence — conformance not established · trace Incomplete trace/)).toBeInTheDocument();
    const explorer = (await screen.findByRole('heading', { name: 'Trace explorer — RUN-SYN-INC' })).closest('section') as HTMLElement;
    await waitFor(() => expect(within(explorer).getByRole('note').textContent).toMatch(/Missing events were not inferred; conformance could not be established\./));
    expect(explorer.textContent).not.toMatch(/No configured policy violation/);
  });

  it('lists GMR-AGT alerts in the existing Governance Alerting register with a link to the recorded event', async () => {
    const user = userEvent.setup();
    forward();
    const open = vi.fn();
    render(<GovernanceAlerting refreshToken={0} registeredName={(id: string) => (id === agtSys ? 'Support Agent UI' : null)} onOpenSource={open}/>);
    await user.selectOptions(await screen.findByLabelText('Filter alerts by category'), 'AGENT_RUNTIME');
    const buttons = await screen.findAllByRole('button', { name: /View details of alert GAL-/ });
    expect(buttons.length).toBe(6); // 5 from the violating run + GMR-AGT-006 from the incomplete run
    await user.click(buttons[0]);
    expect((await screen.findAllByText(/WOULD_BLOCK is a retrospective policy outcome/)).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Agentic runtime').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Pinned catalog revision')).toBeInTheDocument();
    const go = screen.getByRole('button', { name: /^Open agentic runtime governance (AEV|AEL)-[0-9A-F]{16} of Support Agent UI/ });
    await user.click(go);
    expect(open).toHaveBeenCalledWith(agtSys, 'agentRuntime', expect.stringMatching(/^ga-open-GAL-/), expect.stringMatching(/^(AEV|AEL)-[0-9A-F]{16}$/));
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('opens an alert focus target: event id → run explorer and investigation of that event', async () => {
    forward();
    const alerts = (await api('/governance/alerts?category=AGENT_RUNTIME&ruleId=GMR-AGT-005&limit=10')).alerts;
    expect(alerts.length).toBe(1);
    render(<RegisteredSystemAgentRuntime record={record(agtSys, 'Support Agent UI')} focusRecordId={alerts[0].sourceLink.recordId}/>);
    const drill = (await screen.findByRole('heading', { name: 'Investigation: Finding → Rule → Agent → Run → Event → Evidence' })).closest('section') as HTMLElement;
    await waitFor(() => expect(drill.textContent).toMatch(/Forbidden marker detected/));
    expect(await screen.findByRole('heading', { name: 'Trace explorer — RUN-SYN-001' })).toBeInTheDocument();
  });
});
