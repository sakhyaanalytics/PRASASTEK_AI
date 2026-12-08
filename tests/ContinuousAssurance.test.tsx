import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import ContinuousAssurance from '../src/ContinuousAssurance.tsx';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-26 — Continuous Assurance workspace against the REAL local API process (isolated temporary SQLite files; the
// browser fetch is forwarded to it, own port range 58000–58499): an honest NOT_EVALUATED state, sections A–H as a
// keyboard-operable tablist, "Evaluate now" with a declared (unverified) evaluator, "n of d" metrics, observations with
// source links that open the authoritative workflow, read-only open concerns, comparison wording, stale-evaluation
// handling, untrusted text rendered inert, unique ids, verified exports and the responsive structure.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed API records in this test only
type Rec = Record<string, any>;
// Affirmative claims only (the UI states the negations, e.g. "not an audit opinion").
const BANNED = /\bis compliant\b|\bcertified compliant|assurance score:|\b\d{1,3}%|(?<!that the matter )\b(was|were|has been|have been) (remediated|resolved|fixed)\b|identity verified|audit passed/i;
const XSS = `<img src=x onerror="window.__caXss = 1"> Synthetic <b>Hostile</b>`;
let child: ChildProcess | null = null;
let base = '';
const realFetch = globalThis.fetch;
const api = async (p: string, body?: unknown, method?: string): Promise<Rec> => {
  const r = await realFetch(`${base}/api${p}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j)}`);
  return j;
};
const forward = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => realFetch(`${base}${new URL(url, 'http://x').pathname}${new URL(url, 'http://x').search}`, init)));
const C = (rest = '') => `/governance/continuous-assurance${rest}`;
const k = () => randomUUID();
const seed: Rec = {};
const systems: Array<{ id: string; name: string }> = [];
const props = (over: Partial<Parameters<typeof ContinuousAssurance>[0]> = {}) => ({
  registeredName: (id: string) => systems.find((s) => s.id === id)?.name ?? null, systems, onOpenSource: vi.fn(), ...over });
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const sysBody = (name: string) => ({ name, purpose: 'Synthetic assurance UI test system', owner: 'Synthetic Platform Team', systemType: 'GENERATIVE_AI_LLM', domain: 'Retail', lifecycleStage: 'PRODUCTION', submissionKey: k() });

async function startServer() {
  const env = tempRegistryEnv();
  const port = 58000 + Math.floor(Math.random() * 500);
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) { try { if ((await realFetch(base + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
}

beforeAll(async () => { await startServer(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
afterAll(async () => { if (child && child.exitCode === null) { const done = new Promise((r) => child!.once('exit', r)); child.kill(); await done; } });

describe('Continuous Assurance workspace (real local API)', () => {
  it('shows an honest NOT_EVALUATED state with sections A–H as a keyboard-operable tablist', async () => {
    forward();
    const user = userEvent.setup();
    render(<ContinuousAssurance {...props()} />);
    await screen.findByText(/No enterprise assurance evaluation has been recorded\. Nothing is known about coverage yet; this is not a healthy state\./);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['A. Assurance overview', 'B. Coverage', 'C. Observations', 'D. Evidence traceability',
      'E. Open governance concerns', 'F. History & comparison', 'G. System assurance', 'H. Reports & exports']);
    const a = tab(/^A\./);
    expect(a).toHaveAttribute('aria-selected', 'true'); expect(a).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', a.id);
    a.focus();
    await user.keyboard('{ArrowRight}');
    expect(tab(/^B\./)).toHaveFocus(); expect(tab(/^B\./)).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}'); expect(tab(/^H\./)).toHaveFocus();
    await user.keyboard('{ArrowRight}'); expect(tab(/^A\./)).toHaveFocus();
    await user.keyboard('{ArrowLeft}'); expect(tab(/^H\./)).toHaveFocus();
    expect(screen.getByText(/No assurance evaluation has been recorded yet, so nothing is known about assurance coverage/)).toBeInTheDocument();
    await user.keyboard('{Home}'); expect(tab(/^A\./)).toHaveFocus();
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 30000);

  it('evaluates now with a declared evaluator; metrics are "n of d"; hostile text is inert', async () => {
    const s1 = (await api('/registry/systems', sysBody('Synthetic Claims Assistant'))).record;
    const s2 = (await api('/registry/systems', sysBody(XSS))).record;
    systems.push({ id: s1.id, name: s1.name }, { id: s2.id, name: s2.name });
    seed.s1 = s1; seed.s2 = s2;
    seed.incident = await api(`/registry/systems/${s1.id}/incidents`, { title: 'Synthetic assurance incident', description: 'Synthetic: incident for the assurance UI test.', category: 'OTHER_AI_GOVERNANCE_CONCERN',
      detectionSource: 'INTERNAL_STAFF_REPORT', reporterName: 'Synthetic Reporter', triageDueOn: '2026-01-01', submissionKey: k() });
    forward();
    const user = userEvent.setup();
    render(<ContinuousAssurance {...props()} />);
    const run = await screen.findByRole('button', { name: 'Evaluate now' });
    await user.click(run);
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your declared name (unverified) before evaluating.');
    await user.type(screen.getByLabelText('Your declared name (unverified)'), 'Synthetic Assurance Analyst');
    await user.click(run);
    const ok = await screen.findByText(/^✓ Evaluation recorded: CAE-[0-9A-F]{16}/, {}, { timeout: 10000 });
    expect(ok.textContent).toMatch(/No source record was changed\./);
    expect(ok.textContent).toMatch(/Integrity verified/);
    const metrics = await screen.findByRole('group', { name: 'Assurance metrics' }).catch(() => screen.getByLabelText('Assurance metrics'));
    expect(within(metrics).getByText('AI systems evaluated').parentElement).toHaveTextContent('2 of 2');
    expect(within(metrics).getByText('Open incidents').parentElement).toHaveTextContent('1 of 1');
    expect(within(metrics).getByText('Systems with a stored risk assessment').parentElement).toHaveTextContent('0 of 2');
    expect(screen.getByText('Requiring attention')).toBeInTheDocument();
    // hostile text is rendered as text, never as markup
    await user.click(tab(/^C\./));
    await screen.findAllByText(new RegExp('Synthetic <b>Hostile</b>'.replace(/[<>/]/g, (c) => `\\${c}`)));
    expect(document.querySelector('.ca-root img')).toBeNull();
    expect(document.querySelector('.ca-root b')?.textContent).not.toBe('Hostile');
    expect((window as unknown as Rec).__caXss).toBeUndefined();
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('observations filter, sources disclose progressively and open the authoritative workflow (never an edit)', async () => {
    forward();
    const user = userEvent.setup();
    const onOpenSource = vi.fn();
    render(<ContinuousAssurance {...props({ onOpenSource })} />);
    await user.click(await screen.findByRole('tab', { name: /^C\./ }));
    await user.selectOptions(await screen.findByLabelText('Check'), 'CA-J-01');
    await user.selectOptions(screen.getByLabelText('AI system'), seed.s1.id);
    const row = (await screen.findByText(/Incident "Synthetic assurance incident" is REPORTED/)).closest('tr') as HTMLElement;
    expect(within(row).getByText('Open concern')).toBeInTheDocument();
    const toggle = within(row).getByRole('button', { name: /1 source/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const region = document.getElementById(toggle.getAttribute('aria-controls')!) as HTMLElement;
    expect(within(region).getByText('Unchanged since evaluation')).toBeInTheDocument();
    const openBtn = within(region).getByRole('button', { name: 'Open source record' });
    await user.click(openBtn);
    expect(onOpenSource).toHaveBeenCalledWith({ target: 'registered', systemId: seed.s1.id, section: 'incidents', recordId: seed.incident.incidentId }, openBtn.id);
    // Evidence traceability lists the same pinned record
    await user.click(tab(/^D\./));
    expect(await screen.findAllByText(seed.incident.incidentId)).not.toHaveLength(0);
  }, 30000);

  it('open concerns are read-only and link to the source module', async () => {
    forward();
    const user = userEvent.setup();
    const onOpenSource = vi.fn();
    render(<ContinuousAssurance {...props({ onOpenSource })} />);
    await user.click(await screen.findByRole('tab', { name: /^E\./ }));
    const row = (await screen.findByText('Synthetic assurance incident')).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('REPORTED'); expect(row).toHaveTextContent('Past recorded date'); expect(row).toHaveTextContent('No owner declared');
    expect(screen.getByText(/Nothing here acknowledges, closes or changes them/)).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /close|acknowledge|resolve/i })).toBeNull();
    await user.click(within(row).getByRole('button', { name: 'Open source record' }));
    expect(onOpenSource.mock.calls[0][0]).toMatchObject({ target: 'registered', section: 'incidents', recordId: seed.incident.incidentId });
  }, 30000);

  it('history and comparison: a revision change is shown as such, never as remediation; a stale evaluation is refused and refreshed', async () => {
    const latest = (await api(C('/evaluations?scope=ENTERPRISE&limit=1'))).items[0].evaluationId;
    await api(`/registry/systems/${seed.s2.id}/ownership`, { owner: 'Synthetic Successor Team', reason: 'Synthetic ownership change', expectedRevision: 1, submissionKey: k() });
    forward();
    const user = userEvent.setup();
    render(<ContinuousAssurance {...props()} />);
    await user.type(await screen.findByLabelText('Your declared name (unverified)'), 'Synthetic Assurance Analyst');
    // another tab records an evaluation after this page loaded
    const other = await api(C('/evaluations'), { scope: { kind: 'ENTERPRISE' }, declaredEvaluator: 'Other Synthetic Analyst', expectedLatestEvaluationId: latest, submissionKey: k() });
    await user.click(screen.getByRole('button', { name: 'Evaluate now' }));
    const stale = await screen.findByText(/Another evaluation of this scope was recorded/, {}, { timeout: 10000 });
    expect(stale.textContent).toContain(other.evaluationId);
    await user.click(tab(/^F\./));
    await screen.findByRole('heading', { name: 'F. Assurance history and comparison' });
    await waitFor(() => expect(screen.getByLabelText('Target (later)')).toHaveValue(other.evaluationId));
    expect(screen.getByLabelText('Base (earlier)')).toHaveValue(latest);
    await user.click(screen.getByRole('button', { name: 'Compare' }));
    await screen.findByText('Directly comparable');
    expect((await screen.findAllByText('Source revision / digest changed')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/A revision change alone is not remediation/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('system assurance shows the authoritative QW11 owner and links back to the AI Registry', async () => {
    forward();
    const user = userEvent.setup();
    const onOpenSource = vi.fn();
    render(<ContinuousAssurance {...props({ onOpenSource })} />);
    await user.click(await screen.findByRole('tab', { name: /^G\./ }));
    await user.selectOptions(screen.getByLabelText('AI system'), seed.s2.id);
    await screen.findByText('QW11 AUTHORITATIVE RECORD (declared, unverified)');
    expect(screen.getByText('Synthetic Successor Team')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open AI Registry record' }));
    expect(onOpenSource).toHaveBeenCalledWith({ target: 'registered', systemId: seed.s2.id, section: 'system', recordId: null }, 'ca-sys-open');
  }, 30000);

  it('exports are saved only when the SHA-256 header matches the received bytes', async () => {
    forward();
    const create = vi.fn(() => 'blob:ca'); const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      const user = userEvent.setup();
      render(<ContinuousAssurance {...props()} />);
      await user.click(await screen.findByRole('tab', { name: /^H\./ }));
      await user.click(await screen.findByRole('button', { name: 'Assurance summary (CSV)' }));
      const done = await screen.findByText(/SHA-256 [0-9a-f]{64} \(checked against the received bytes\)/);
      expect(done.textContent).toMatch(/prasastek-continuous-assurance-CAE-[0-9A-F]{16}-summary\.csv/);
      expect(click).toHaveBeenCalledTimes(1);
      // a tampered body is refused and never saved
      vi.stubGlobal('fetch', vi.fn(async () => new Response('tampered', { status: 200, headers: { 'content-disposition': 'attachment; filename="x.csv"', 'x-continuous-assurance-export-sha256': createHash('sha256').update('original').digest('hex') } })));
      await user.click(screen.getByRole('button', { name: 'Observations (CSV)' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('did not match its SHA-256 header, so it was not saved');
      expect(click).toHaveBeenCalledTimes(1);
    } finally { click.mockRestore(); }
  }, 30000);

  it('every element id is unique in each section with all details open', async () => {
    forward();
    const user = userEvent.setup();
    render(<ContinuousAssurance {...props()} />);
    await screen.findByRole('heading', { name: 'A. Assurance overview' });
    for (const t of screen.getAllByRole('tab')) {
      await user.click(t);
      if (/^G\./.test(t.textContent ?? '')) { await user.selectOptions(screen.getByLabelText('AI system'), seed.s1.id); await screen.findByText('QW11 AUTHORITATIVE RECORD (declared, unverified)'); }
      await new Promise((r) => setTimeout(r, 150));
      for (const s of [...document.querySelectorAll('.ca-root summary')]) if (!(s.parentElement as HTMLDetailsElement).open) await user.click(s as HTMLElement);
      for (const b of [...document.querySelectorAll('.ca-root button[aria-expanded=false]')].slice(0, 5)) await user.click(b as HTMLElement);
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
      expect(ids.filter((x, i) => ids.indexOf(x) !== i), `${t.textContent}: duplicate ids`).toEqual([]);
      const section = screen.getByRole('tabpanel').querySelector('section[aria-labelledby]') as HTMLElement | null;
      if (section) expect(document.getElementById(section.getAttribute('aria-labelledby')!)?.tagName).toBe('H4');
      for (const l of document.querySelectorAll('.ca-root label[for]')) expect(document.getElementById(l.getAttribute('for')!), l.textContent ?? '').not.toBeNull();
    }
  }, 60000);

  it('keeps a responsive structure: wrapping tabs, labelled keyboard-scrollable tables, no fixed page width', async () => {
    forward();
    const sw = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1400);
    const cw = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(820);
    try {
      const user = userEvent.setup();
      render(<ContinuousAssurance {...props()} />);
      await user.click(await screen.findByRole('tab', { name: /^F\./ }));
      await screen.findAllByText('Scroll sideways to see all columns →');
      const regions = [...document.querySelectorAll('.ca-root .cc-table-scroll')] as HTMLElement[];
      expect(regions.length).toBeGreaterThanOrEqual(1);
      for (const r of regions) { expect(r).toHaveAttribute('role', 'region'); expect(r).toHaveAccessibleName(/\(scrolls horizontally\)$/); expect(r).toHaveAttribute('tabindex', '0'); }
      for (const t of document.querySelectorAll('.ca-root table')) expect(t.closest('.cc-table-scroll')).not.toBeNull();
    } finally { sw.mockRestore(); cw.mockRestore(); }
    const css = fs.readFileSync('src/polish.css', 'utf8');
    expect(css).toMatch(/\.ca-root\{min-width:0\}/);
    expect(css).toMatch(/\.ca-counts\{[^}]*flex-wrap:wrap/);
    const caRules = css.split('\n').filter((l) => l.startsWith('.ca-')).join('\n');
    expect(caRules).not.toMatch(/(^|[;{])width:\s*\d{3,}px/);
  });
});
