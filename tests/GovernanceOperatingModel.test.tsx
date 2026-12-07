import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import GovernanceOperatingModel from '../src/GovernanceOperatingModel.tsx';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-25 — Governance Operating Model workspace against the REAL local API process (isolated temporary SQLite
// files; the browser fetch is forwarded to it, own port range 57000–57499): honest empty state, sections A–H as a
// keyboard-operable tablist, recording a role and an assignment through the forms with a declared (unverified) actor,
// the RACI matrix and the QW11 ownership comparison, a terminal session shown read-only with its non-authorizing outcome,
// untrusted text rendered inert, avoided wording absent, a GMR-OPS alert focus that opens the record, and the responsive
// structure (wrapping tabs, labelled scroll regions) checked at the DOM / stylesheet level.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed API records in this test only
type Rec = Record<string, any>;
// Affirmative claims only (the UI states the negations, e.g. “not an approval”).
const BANNED = /\bapproved by the (board|committee)|committee approval recorded|\bis compliant\b|certified|ISO 42001 ready|effectiveness score:|authority verified|identity verified|notification sent/i;
const XSS = `<img src=x onerror="window.__gomXss = 1"> Synthetic <b>bold</b> minutes`;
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
const O = (rest = '') => `/governance/operating-model${rest}`;
const ACT = { declaredActor: 'Synthetic Governance Lead' };
const k = () => randomUUID();
const seed: Rec = {};
const names: Record<string, string> = {};
const props = (over: Partial<Parameters<typeof GovernanceOperatingModel>[0]> = {}) => ({ registeredName: (id: string) => names[id] ?? null, onOpenRegistered: vi.fn(), onOpenMonitoring: vi.fn(), ...over });
const tab = (name: RegExp) => screen.getByRole('tab', { name });

async function startServer() {
  const env = tempRegistryEnv();
  const port = 57000 + Math.floor(Math.random() * 500);
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) { try { if ((await realFetch(base + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
}

beforeAll(async () => { await startServer(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
afterAll(async () => { if (child && child.exitCode === null) { const done = new Promise((r) => child!.once('exit', r)); child.kill(); await done; } });

describe('Governance Operating Model workspace (real local API)', () => {
  it('shows an honest empty workspace with sections A–H as a keyboard-operable tablist (A, [45])', async () => {
    forward();
    render(<GovernanceOperatingModel {...props()} />);
    await screen.findByText(/The enterprise operating model is not configured yet/);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['A. Overview', 'B. Roles & accountability', 'C. Forums', 'D. Oversight calendar', 'E. Sessions', 'F. Escalations & actions',
      'G. Operating effectiveness', 'H. Traceability & export']);
    expect(tab(/A\. Overview/)).toHaveAttribute('aria-selected', 'true');
    expect(tabs.filter((t) => t.tabIndex === 0)).toHaveLength(1);
    expect(screen.getAllByText('Not determined (no records yet)', { exact: false }).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/%|score: \d/i);
    const user = userEvent.setup();
    tab(/A\. Overview/).focus();
    await user.keyboard('{ArrowRight}');
    expect(tab(/B\. Roles/)).toHaveFocus(); expect(tab(/B\. Roles/)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'gom-tab-accountability');
    await user.keyboard('{End}'); expect(tab(/H\. Traceability/)).toHaveFocus();
    await user.keyboard('{ArrowRight}'); expect(tab(/A\. Overview/)).toHaveFocus();
    await user.keyboard('{ArrowLeft}'); expect(tab(/H\. Traceability/)).toHaveFocus();
    await user.keyboard('{Home}'); expect(tab(/A\. Overview/)).toHaveFocus();
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('records a role and an Accountable assignment through the forms; declared actor required; the matrix and ownership comparison update (B, [1, 7, 10])', async () => {
    const sys = (await api('/registry/systems', { name: 'GOM UI Assistant', purpose: 'Synthetic system for operating-model UI tests', owner: 'AI Platform Team', systemType: 'GENERATIVE_AI_LLM', domain: 'Retail', lifecycleStage: 'PRODUCTION' })).record;
    seed.sys = sys; names[sys.id] = sys.name;
    forward();
    const user = userEvent.setup();
    render(<GovernanceOperatingModel {...props()} />);
    await user.click(await screen.findByRole('tab', { name: /B\. Roles/ }));
    const panel = screen.getByRole('tabpanel');
    await user.click(within(panel).getByText('Record a governance role'));
    await user.type(within(panel).getByLabelText('Role title'), 'Support AI Owner');
    await user.type(within(panel).getByLabelText('Description'), 'Synthetic: owns the support assistant on behalf of the platform team.');
    await user.type(within(panel).getByLabelText('Responsibilities (one per line)'), 'Keep the registration current');
    await user.type(within(panel).getByLabelText('Declared assignee (unverified)'), 'AI Platform Team');
    await user.type(within(panel).getByLabelText('Effective date'), '2026-12-01');
    await user.click(within(panel).getByRole('button', { name: 'Record role' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Enter your declared name (unverified) before recording.');
    expect((await api(O('/roles'))).total).toBe(0);
    await user.type(screen.getByLabelText('Your declared name (unverified)'), 'Synthetic Governance Analyst');
    await user.click(within(panel).getByRole('button', { name: 'Record role' }));
    expect(await within(panel).findByText(/✓ Recorded: GRL-[0-9A-F]{16}\./)).toBeInTheDocument();
    const roles = (await api(O('/roles'))).items;
    expect(roles).toHaveLength(1); expect(roles[0].declaredActor).toBe('Synthetic Governance Analyst'); expect(roles[0].actorIdentity).toBe('DECLARED_IDENTITY_UNVERIFIED');
    // assignment in the AI-system scope
    await user.click(within(panel).getByText('Assign a responsibility (R / A / C / I)'));
    await user.selectOptions(within(panel).getByLabelText('Role'), roles[0].roleId);
    await user.type(within(panel).getByLabelText('Rationale'), 'Declared accountable owner for registration');
    const scopes = within(panel).getAllByLabelText('Scope');
    await user.selectOptions(scopes[scopes.length - 1], 'AI_SYSTEM');
    await user.selectOptions(within(panel).getAllByLabelText('AI system').at(-1)!, sys.id);
    await user.click(within(panel).getByRole('button', { name: 'Record assignment' }));
    expect(await within(panel).findByText(/✓ Recorded: RAS-[0-9A-F]{16}\. Monitoring re-evaluated/)).toBeInTheDocument();
    // matrix for the system scope and the ownership comparison (QW11 owner unchanged)
    const matrix = (await screen.findByRole('heading', { name: `GOM UI Assistant (${sys.id})`, level: 6 })).parentElement as HTMLElement;
    const row = within(matrix).getByRole('rowheader', { name: 'AI system registration & ownership' }).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('Support AI Owner (AI Platform Team)'); expect(row).toHaveTextContent(/Accountable recorded/i);
    const own = screen.getByRole('columnheader', { name: 'QW11 owner (authoritative)' }).closest('table') as HTMLElement;
    expect(own).toHaveTextContent('AI Platform Team'); expect(own).toHaveTextContent('QW11 owner unchanged');
    expect((await api(`/registry/systems/${sys.id}/history`)).record?.owner ?? sys.owner).toBe('AI Platform Team');
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('shows a terminal session read-only with its non-authorizing outcome; untrusted text stays inert (E, [19, 20, 44])', async () => {
    const chair = (await api(O('/roles'), { title: 'Board Chair', category: 'AI_GOVERNANCE_LEAD', description: 'Synthetic chair role.', responsibilities: ['Chair the board'], effectiveDate: '2026-12-01', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: k() })).subjectId;
    const forum = (await api(O('/forums'), { name: `Board <script>window.__gomXss = 2</script>`, purpose: 'Illustrative oversight.', chairRoleId: chair, responsibilities: ['Review'], cadence: 'QUARTERLY', scopeKind: 'ENTERPRISE', ...ACT, submissionKey: k() })).subjectId;
    const sid = (await api(O('/sessions'), { forumId: forum, title: 'Q4 oversight session', scheduledDate: '2026-12-01', declaredChair: 'Synthetic Chair', agendaTopics: ['Accountability'], ...ACT, submissionKey: k() })).subjectId;
    await api(O(`/sessions/${sid}`), { changes: { status: 'IN_PROGRESS' }, expectedRevision: 1, changeReason: 'Session opened by the chair', ...ACT, submissionKey: k() }, 'PATCH');
    await api(O(`/sessions/${sid}/outcomes`), { outcomeType: 'RECOMMENDATION_RECORDED', rationale: 'Recommend a follow-up review.', declaredDecisionOwner: 'Synthetic Chair', ...ACT, submissionKey: k() });
    await api(O(`/sessions/${sid}`), { changes: { status: 'OUTCOME_RECORDED', actualDate: '2026-12-01', discussionSummary: XSS }, expectedRevision: 2, changeReason: 'Outcome and minutes recorded', ...ACT, submissionKey: k() }, 'PATCH');
    seed.session = sid;
    forward();
    const user = userEvent.setup();
    render(<GovernanceOperatingModel {...props()} />);
    await user.click(await screen.findByRole('tab', { name: /E\. Sessions/ }));
    await user.click(await screen.findByRole('button', { name: 'Open oversight session Q4 oversight session' }));
    const head = await screen.findByRole('heading', { name: /oversight session — Q4 oversight session/ });
    await waitFor(() => expect(head).toHaveFocus());
    const detail = head.closest('section') as HTMLElement;
    expect(detail).toHaveTextContent('This record is in a terminal state and kept read-only.');
    expect(within(detail).queryByText('Revise this record')).toBeNull();
    expect(within(detail).queryByText('Record a non-authorizing outcome')).toBeNull();
    expect(detail).toHaveTextContent(/not an approval · authorization effect none/);
    expect(detail).toHaveTextContent('<img src=x onerror="window.__gomXss = 1"> Synthetic <b>bold</b> minutes');
    expect(detail.querySelector('img')).toBeNull(); expect([...detail.querySelectorAll('b')].some((b) => b.textContent === 'bold')).toBe(false);
    expect((window as unknown as Rec).__gomXss).toBeUndefined();
    await user.click(within(detail).getByRole('button', { name: 'Close record' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open oversight session Q4 oversight session' })).toHaveFocus());
    await user.click(screen.getByRole('tab', { name: /C\. Forums/ }));
    expect(await screen.findByText('Board <script>window.__gomXss = 2</script>')).toBeInTheDocument();
    expect(document.querySelector('.gom-root script')).toBeNull();
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('a GMR-OPS alert focus opens the record; the alert appears in Governance Alerting under the operating-model category ([35, 23])', async () => {
    const S = seed.sys.id;
    const esc = (await api(O('/escalations'), { concernType: 'OTHER_IDENTIFIED_OVERSIGHT_ISSUE', sourceType: 'AI_SYSTEM', sourceId: S, concern: 'Oversight concern past its target date.', priority: 'HIGH',
      priorityRationale: 'Synthetic priority rationale', declaredOwner: 'Synthetic Lead', targetReviewDate: '2026-11-01', scopeKind: 'AI_SYSTEM', scopeSystemId: S, ...ACT, submissionKey: k() })).subjectId;
    const alerts = (await api(`/governance/alerts?systemId=${S}`)).alerts.filter((a: Rec) => a.ruleId === 'GMR-OPS-004' && a.conditionState === 'ACTIVE');
    expect(alerts).toHaveLength(1);
    forward();
    const consumed = vi.fn();
    render(<GovernanceOperatingModel {...props({ focusRecord: esc, onFocusConsumed: consumed })} />);
    expect(await screen.findByRole('heading', { name: /escalation — Oversight concern past its target date\./ })).toBeInTheDocument();
    expect(tab(/F\. Escalations/)).toHaveAttribute('aria-selected', 'true');
    expect(consumed).toHaveBeenCalled();
    expect(screen.getByText('Past target review date')).toBeInTheDocument();
    cleanup();
    render(<GovernanceAlerting refreshToken={0} registeredName={(id: string) => names[id] ?? null} onOpenSource={() => undefined} />);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Filter alerts by category'), 'GOVERNANCE_OPERATING_MODEL');
    // Independently: the only active GMR-OPS condition is the escalation past its target date (004); the Accountable assignment
    // recorded through the form left no system-scoped activity with only R/C/I roles (no 001).
    await waitFor(() => expect(screen.getAllByRole('button', { name: /View details of alert GAL-/ }).length).toBe(1), { timeout: 10000 });
    expect(document.body.textContent).toMatch(/GMR-OPS-004/);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('every element id is unique in each section with all forms open, so labels and aria-labelledby resolve to one element ([45]) — regression found in Chrome acceptance run A', async () => {
    forward();
    const user = userEvent.setup();
    render(<GovernanceOperatingModel {...props()} />);
    await screen.findByRole('heading', { name: 'A. Operating model overview' });
    for (const t of screen.getAllByRole('tab')) {
      await user.click(t);
      for (const s of [...document.querySelectorAll('.gom-root summary')]) if (!(s.parentElement as HTMLDetailsElement).open) await user.click(s as HTMLElement);
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
      const dupes = ids.filter((x, i) => ids.indexOf(x) !== i);
      expect(dupes, `${t.textContent}: duplicate ids`).toEqual([]);
      const panel = screen.getByRole('tabpanel');
      const heading = panel.querySelector('section[aria-labelledby]') as HTMLElement | null;
      if (heading) expect(document.getElementById(heading.getAttribute('aria-labelledby')!)?.tagName).toBe('H4');
    }
  }, 30000);

  it('keeps a responsive structure: wrapping tabs, labelled keyboard-scrollable tables, no fixed page width ([46])', async () => {
    forward();
    // jsdom does no layout: simulate a tablet-width container (820 px) narrower than the wide tables.
    const sw = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1400);
    const cw = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(820);
    try {
      const user = userEvent.setup();
      render(<GovernanceOperatingModel {...props()} />);
      await user.click(await screen.findByRole('tab', { name: /B\. Roles/ }));
      await screen.findAllByText('Scroll sideways to see all columns →');
      for (const r of screen.getAllByRole('region')) expect(r).toHaveAccessibleName(); // the section and every scroll region are named
      const regions = [...document.querySelectorAll('.gom-root .cc-table-scroll')] as HTMLElement[];
      expect(regions.length).toBeGreaterThanOrEqual(3); // role registry, matrices, assignments, ownership comparison
      for (const r of regions) { expect(r).toHaveAttribute('role', 'region'); expect(r).toHaveAccessibleName(/\(scrolls horizontally\)$/); expect(r).toHaveAttribute('tabindex', '0'); }
      for (const t of document.querySelectorAll('.gom-root table')) expect(t.closest('.cc-table-scroll')).not.toBeNull();
      expect(screen.getAllByText('Scroll sideways to see all columns →').length).toBe(regions.length);
    } finally { sw.mockRestore(); cw.mockRestore(); }
    const css = fs.readFileSync('src/polish.css', 'utf8');
    expect(css).toMatch(/\.gom-tabs\{[^}]*flex-wrap:wrap/);
    expect(css).toMatch(/\.gom-toolbar\{[^}]*flex-wrap:wrap/);
    expect(css).toMatch(/\.gom-root\{min-width:0\}/);
    expect(css).toMatch(/\.gom-tab:focus-visible\{outline:2px solid var\(--focus-ring\)/);
    const gomRules = css.split('\n').filter((l) => l.startsWith('.gom-')).join('\n');
    expect(gomRules).not.toMatch(/(^|[;{])width:\s*\d{3,}px/);
  });
});
