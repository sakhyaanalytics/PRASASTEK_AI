import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spawn, type ChildProcess } from 'node:child_process';
import RegisteredSystemAiLineage from '../src/RegisteredSystemAiLineage.tsx';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { seedLineageSystem } from './helpers/aiLineageFixtures.mjs';

// QUICKWIN-21 — AI Lineage & AI-BOM UI against the REAL local API process (isolated temporary SQLite files; the browser
// fetch is forwarded to it): summary with discovery sources and numerator / denominator metrics, component explorer with
// filters and an unresolved reference kept visible, component detail, upstream lineage as a diagram and an accessible
// table, impact analysis, a declared external component and a mandatory declared relationship (declared — not verified),
// GMR-LIN findings, AI-BOM snapshot generation / unchanged regeneration / sections / export, untrusted text rendered inert,
// alert focus, and GMR-LIN alerts in the existing Governance Alerting register.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed API records in this test only
type Rec = Record<string, any>;
// Affirmative claims only (disclaimers legitimately say "not a certified AI-BOM", "does not prove", "not verified").
const BANNED = /(?<!not a )\bcertified AI-BOM\b|(?<!not )\bverified dependenc|\bcomplete supply[- ]chain visibility\b(?! )|\bis compliant\b|\bsupplier verified\b|\btrust score:/i;
const XSS = `<img src=x onerror="window.__linXss = 1"> Synthetic <b>store</b>`;
let child: ChildProcess | null = null;
let base = '';
const realFetch = globalThis.fetch;
const api = async (p: string, body?: unknown, method?: string): Promise<Rec> => {
  const r = await realFetch(`${base}/api${p}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j)}`);
  return j;
};
const record = (id: string, name: string, lifecycleStage = 'PRODUCTION') => ({ schemaVersion: 1, id, name, purpose: 'p', owner: 'o', systemType: 'AGENTIC_AI', domain: 'Retail', lifecycleStage, description: null,
  registeredAt: '2026-11-01T00:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', revision: 1, updatedAt: '2026-11-01T00:00:00.000Z', retiredAt: null }) as unknown as Parameters<typeof RegisteredSystemAiLineage>[0]['record'];
const forward = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => realFetch(`${base}${new URL(url, 'http://x').pathname}${new URL(url, 'http://x').search}`, init)));
let emptySys = '';
let seeded: Rec = {};

beforeAll(async () => {
  const env = tempRegistryEnv();
  const port = 54600 + Math.floor(Math.random() * 400);
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) { try { if ((await realFetch(base + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  emptySys = (await api('/registry/systems', { name: 'Empty Lineage UI', purpose: 'Synthetic system without governance records', owner: 'AI Platform', systemType: 'ML', domain: 'Retail', lifecycleStage: 'DEVELOPMENT' })).record.id;
  seeded = await seedLineageSystem(`${base}/api`, 'Lineage Assistant UI');
}, 120000);
afterAll(() => { child?.kill('SIGKILL'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// Real-API journeys: 60 s per test like the QW19 / QW20 UI suites (they exceeded 15 s under full parallel load).
describe('AI Lineage & AI-BOM on a registered system (real local API)', () => {
  it('shows a complete but small inventory for a system without governance records — metrics show numerator / denominator', async () => {
    forward();
    render(<RegisteredSystemAiLineage record={record(emptySys, 'Empty Lineage UI', 'DEVELOPMENT')}/>);
    const summary = await screen.findByRole('group', { name: 'Component filters' });
    expect(summary).toBeInTheDocument();
    const facts = screen.getByLabelText('AI lineage summary');
    expect(facts.textContent).toMatch(/Complete \(all sources read\)/);
    expect(facts.textContent).toMatch(/None recorded/);
    const metrics = within(screen.getByRole('region', { name: 'Traceability metrics' }));
    expect(metrics.getAllByText(/^\d+ \/ \d+/).length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText('No AI-BOM snapshots recorded.')).toBeInTheDocument();
    expect(screen.getByText('No relationships declared. Discovered relationships appear in the lineage viewer.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('explores components, keeps an unresolved reference visible, traces upstream lineage (diagram + table) and impact', async () => {
    const user = userEvent.setup();
    forward();
    const sys = seeded.sys;
    render(<RegisteredSystemAiLineage record={record(sys.id, sys.name)}/>);
    await screen.findByLabelText('AI lineage summary');
    const sources = within(screen.getByRole('region', { name: 'Discovery sources' }));
    for (const s of ['Agentic runtime', 'LLM & RAG governance', 'Evidence', 'Risk assessments']) expect(sources.getByText(s)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Reference state'), 'UNRESOLVED_REFERENCE');
    await waitFor(() => expect(screen.getByText('TOOL_CAPABILITY:unresolved-key:vendor.lookup')).toBeInTheDocument());
    expect(screen.getAllByText(/Unresolved reference/).length).toBeGreaterThanOrEqual(1);
    await user.selectOptions(screen.getByLabelText('Reference state'), '');
    await user.selectOptions(screen.getByLabelText('Category'), 'AGENT_CONFIGURATION');
    const orchComp = (await api(`/registry/systems/${sys.id}/ai-lineage/components/${encodeURIComponent(`AGENT_CONFIGURATION:${seeded.orchestrator.agentId}`)}`)).component;
    const orchButton = await screen.findByRole('button', { name: `Open component ${orchComp.displayName}` });
    await user.click(orchButton);
    const detail = await waitFor(() => { const h = screen.getAllByRole('heading', { level: 5 }).find((x) => (x.textContent ?? '').startsWith(orchComp.displayName)); expect(h).toBeTruthy(); return h as HTMLElement; });
    const panel = detail.closest('.lin-detail') as HTMLElement;
    await waitFor(() => expect(panel.textContent).toMatch(/Upstream \(depends on\) — [1-9]/));
    expect(panel.textContent).toMatch(/Stored application record/);
    await user.click(within(panel).getByRole('button', { name: 'View upstream lineage' }));
    const viewer = screen.getByRole('heading', { name: 'Lineage viewer' }).closest('section') as HTMLElement;
    await waitFor(() => expect(viewer.textContent).toMatch(/Upstream of/));
    expect(within(viewer).getByRole('group', { name: /^Lineage diagram/ })).toBeInTheDocument();
    await user.click(within(viewer).getByRole('button', { name: 'Table' }));
    const table = within(viewer).getByRole('table');
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(3);
    expect(table.textContent).toMatch(/Uses model/);
    await user.click(within(panel).getByRole('button', { name: 'Impact analysis' }));
    const impact = screen.getByRole('heading', { name: 'Impact analysis' }).closest('section') as HTMLElement;
    await waitFor(() => expect(impact.textContent).toMatch(/Direct dependents/));
    expect(impact.textContent).toMatch(/does not predict/);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('registers an external component, declares a mandatory relationship (declared — not verified) and shows the GMR-LIN-002 finding; untrusted text stays inert', async () => {
    const user = userEvent.setup();
    forward();
    const sys = seeded.sys;
    render(<RegisteredSystemAiLineage record={record(sys.id, sys.name)}/>);
    await screen.findByLabelText('AI lineage summary');
    const reg = within(screen.getByRole('form', { name: 'Register a component' }));
    await user.click(reg.getByLabelText('Display name *')); await user.paste(XSS);
    await user.click(reg.getByLabelText(/^Declared provider/)); await user.paste('Synthetic Vendor Ltd');
    await user.click(reg.getByLabelText('Description *')); await user.paste('Synthetic external retrieval service');
    await user.click(reg.getByLabelText(/^Provenance description \*/)); await user.paste('Declared in the synthetic architecture note');
    await user.click(reg.getByRole('button', { name: 'Register component' }));
    await waitFor(() => expect(screen.getByText(/registered as REGISTERED:LCM-[0-9A-F]{16}/)).toBeInTheDocument());
    expect((window as unknown as Rec).__linXss).toBeUndefined();
    expect(document.querySelector('.lin-section img')).toBeNull();
    const ext = (await api(`/registry/systems/${sys.id}/ai-lineage/components?origin=USER_REGISTERED`)).components.find((c: Rec) => c.displayName.includes('Synthetic'));
    const dec = within(screen.getByRole('form', { name: 'Declare a relationship' }));
    await user.selectOptions(dec.getByLabelText('Source (depends on the target) *'), `AGENT_CONFIGURATION:${seeded.orchestrator.agentId}`);
    await waitFor(() => expect((dec.getByLabelText('Target *') as HTMLSelectElement).querySelector(`option[value="${ext.componentKey}"]`)).not.toBeNull());
    await user.selectOptions(dec.getByLabelText('Target *'), ext.componentKey);
    await user.click(dec.getByLabelText(/Mandatory dependency/));
    await user.click(dec.getByLabelText('Provenance description *')); await user.paste('The orchestrator calls the synthetic store');
    await user.click(dec.getByRole('button', { name: 'Declare relationship' }));
    await waitFor(() => expect(screen.getByText(/Relationship LRL-[0-9A-F]{16} declared \(Depends on, mandatory\)\. Declared — dependency evidence not verified\./)).toBeInTheDocument());
    // The declared list refreshes after the save message is shown: wait for it (same assertions).
    const declared = (await screen.findByRole('heading', { name: /Declared relationships \(1\)/ }, { timeout: 10000 })).closest('section') as HTMLElement;
    expect(declared.textContent).toMatch(/Mandatory/);
    expect(declared.textContent).toMatch(/No evidence linked/);
    const findings = screen.getByRole('heading', { name: 'Lineage monitoring findings' }).closest('section') as HTMLElement;
    await waitFor(() => expect(findings.textContent).toMatch(/Mandatory declared dependency has no submitted evidence/));
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('generates an AI-BOM snapshot, reports an unchanged regeneration, shows sections A–F and exports JSON / CSV', async () => {
    const user = userEvent.setup();
    forward();
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => { created.push(b); return 'blob:x'; }), revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const sys = seeded.sys;
    render(<RegisteredSystemAiLineage record={record(sys.id, sys.name)}/>);
    await screen.findByLabelText('AI lineage summary');
    const form = within(screen.getByRole('form', { name: 'Generate an AI-BOM snapshot' }));
    await user.click(form.getByLabelText('Snapshot label *')); await user.paste('Release 1');
    await user.click(form.getByRole('button', { name: 'Generate AI-BOM snapshot' }));
    await waitFor(() => expect(screen.getByText(/AI-BOM snapshot v1 recorded \(Complete \(all sources read\), SHA-256 [0-9a-f]{12}…\)/)).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('● Content SHA-256 re-verified')).toBeInTheDocument());
    for (const s of ['A. System context', /B\. AI components/, /C\. Dependency relationships/, /D\. Governance references/, 'E. Traceability status', 'F. Limitations']) expect(screen.getByText(s)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Export JSON' }));
    await waitFor(() => expect(screen.getByText(/Exported ai-bom_AIS-[0-9A-F]{12}_v1_LBS-[0-9A-F]{16}\.json \(JSON, content SHA-256 [0-9a-f]{12}…\)\. A recorded inventory — not a certified AI-BOM\./)).toBeInTheDocument());
    expect(JSON.parse(await created[0].text()).content.components.length).toBeGreaterThan(10);
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(screen.getByText(/Exported .*\.csv \(CSV/)).toBeInTheDocument());
    expect(await created[1].text()).toMatch(/Dependency evidence not verified/);
    expect(click).toHaveBeenCalledTimes(2);
    await user.click(form.getByLabelText('Snapshot label *')); await user.paste('Release 1 again');
    await user.click(form.getByRole('button', { name: 'Generate AI-BOM snapshot' }));
    await waitFor(() => expect(screen.getByText(/The inventory is unchanged since snapshot v1: no new snapshot was recorded\./)).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'AI-BOM snapshots (1)' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED);
    click.mockRestore();
  }, 60000);

  it('opens a GMR-LIN alert focus target and lists lineage alerts in the existing Governance Alerting register', async () => {
    const user = userEvent.setup();
    forward();
    const sys = seeded.sys;
    const alerts = (await api(`/governance/alerts?systemId=${sys.id}&ruleId=GMR-LIN-002`)).alerts;
    expect(alerts.length).toBe(1);
    render(<RegisteredSystemAiLineage record={record(sys.id, sys.name)} focusRecordId={alerts[0].sourceLink.recordId}/>);
    await waitFor(() => expect(document.getElementById('lin-declared-' + alerts[0].sourceLink.recordId)?.className).toMatch(/lin-row-selected/));
    await waitFor(() => expect(screen.getByRole('heading', { level: 5, name: /Synthetic/ })).toBeInTheDocument());
    cleanup();
    const open = vi.fn();
    render(<GovernanceAlerting refreshToken={0} registeredName={(id: string) => (id === sys.id ? sys.name : null)} onOpenSource={open}/>);
    await user.selectOptions(await screen.findByLabelText('Filter alerts by category'), 'AI_LINEAGE');
    const buttons = await screen.findAllByRole('button', { name: /View details of alert GAL-/ });
    expect(buttons.length).toBe(1);
    await user.click(buttons[0]);
    expect(await screen.findByText(/An AI lineage alert records a condition of a declared lineage relationship/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Open AI lineage & AI-BOM LRL-[0-9A-F]{16} of Lineage Assistant UI/ }));
    expect(open).toHaveBeenCalledWith(sys.id, 'aiLineage', expect.stringMatching(/^ga-open-GAL-/), expect.stringMatching(/^LRL-[0-9A-F]{16}$/));
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);
});
