import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import RegisteredSystemRegulatoryCrosswalks from '../src/RegisteredSystemRegulatoryCrosswalks.tsx';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';

// QUICKWIN-23 — Regulatory Crosswalks workspace against the REAL local API process (isolated temporary SQLite files; the
// browser fetch is forwarded to it, own port range 55000–55499): honest NOT_ASSESSED / NOT_DETERMINED state (A, C, F), the
// seeded catalog with classification, legal force and source limitations (B), recording applicability and a crosswalk
// through the forms (C, D), traceability paths (E), coverage with denominators (F), findings (G), export / limitations (H),
// untrusted text rendered inert, avoided compliance wording absent, and GMR-REG alerts in the Governance Alerting register.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed API records in this test only
type Rec = Record<string, any>;
// Affirmative claims only (the UI states the negations, e.g. “not compliance scores”, “does not establish … high-risk”).
const BANNED = /\bis compliant\b|fully compliant|compliance score:|certified compliant|legally applicable to this|classified as high-risk|guaranteed compliance|\d+(\.\d+)?\s?% (compliant|coverage)/i;
const XSS = `<img src=x onerror="window.__rcwXss = 1"> Synthetic <b>bold</b> rationale for the mapping`;
let child: ChildProcess | null = null;
let base = '';
const realFetch = globalThis.fetch;
const api = async (p: string, body?: unknown, method?: string): Promise<Rec> => {
  const r = await realFetch(`${base}/api${p}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j)}`);
  return j;
};
const systemBody = (name: string) => ({ name, purpose: 'Synthetic system for regulatory crosswalk UI tests', owner: 'AI Platform Team', systemType: 'GENERATIVE_AI_LLM', domain: 'Retail', lifecycleStage: 'PRODUCTION' });
const record = (id: string, name: string, lifecycleStage = 'PRODUCTION') => ({ schemaVersion: 1, id, name, purpose: 'p', owner: 'o', systemType: 'GENERATIVE_AI_LLM', domain: 'Retail', lifecycleStage, description: null,
  registeredAt: '2026-11-01T00:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', revision: 1, updatedAt: '2026-11-01T00:00:00.000Z', retiredAt: null }) as unknown as Parameters<typeof RegisteredSystemRegulatoryCrosswalks>[0]['record'];
const forward = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => realFetch(`${base}${new URL(url, 'http://x').pathname}${new URL(url, 'http://x').search}`, init)));
const rcw = (id: string, rest = '') => `/registry/systems/${id}/regulatory-crosswalks${rest}`;
const GOV11 = 'RCR-5EED000000000101', MEAS211 = 'RCR-5EED000000000108', EU_ART9 = 'RCR-5EED000000000501';
const seed: Rec = {};
const section = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;

beforeAll(async () => {
  const env = tempRegistryEnv();
  const port = 55000 + Math.floor(Math.random() * 500);
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) { try { if ((await realFetch(base + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  seed.empty = (await api('/registry/systems', systemBody('RCW UI Empty'))).record;
  seed.sys = (await api('/registry/systems', systemBody('RCW UI Assistant'))).record;
  const S = seed.sys.id;
  // GOVERN 1.1 adopted + mapped (with an XSS-like rationale); MEASURE 2.11 adopted, no crosswalk (GMR-REG-001); EU Art. 9 awaiting legal review (GMR-REG-004).
  const adopt = (requirementId: string) => ({ requirementId, disposition: 'APPLICABLE_RECORDED', jurisdictionContext: 'Voluntary adoption by the synthetic organization', operatorRole: 'ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK',
    rationale: 'The synthetic governance team records adoption of this outcome for the assistant.', declaredReviewer: 'Synthetic Governance Lead', submissionKey: randomUUID() });
  await api(rcw(S, '/applicability'), adopt(GOV11));
  await api(rcw(S, '/applicability'), adopt(MEAS211));
  seed.legal = (await api(rcw(S, '/applicability'), { requirementId: EU_ART9, disposition: 'REQUIRES_LEGAL_REVIEW', jurisdictionContext: 'Synthetic EU deployment question', operatorRole: 'DEPLOYER_DECLARED', submissionKey: randomUUID() })).applicability;
  seed.xw = (await api(rcw(S, '/crosswalks'), { requirementId: GOV11, controlId: 'GC-GOV-01', relationship: 'SUPPORTING_CONTROL', rationale: XSS, reviewDisposition: 'REVIEW_RECORDED', declaredReviewer: 'Synthetic Reviewer', submissionKey: randomUUID() })).crosswalk;
}, 120000);
afterAll(() => { child?.kill('SIGKILL'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Regulatory crosswalks on a registered system (real local API)', () => {
  it('shows an honest NOT_ASSESSED / NOT_DETERMINED workspace and the seeded catalog with legal force and source limitations (A–H)', async () => {
    forward();
    render(<RegisteredSystemRegulatoryCrosswalks record={record(seed.empty.id, seed.empty.name)} focusRecordId={null}/>);
    const facts = await screen.findByLabelText('Regulatory traceability summary');
    expect(facts.textContent).toMatch(/legal classification: not determined by PRASASTEK AI/);
    for (const h of ['A. Regulatory traceability overview', 'B. Reference catalog', 'C. Applicability assessment', 'D. Control crosswalk', 'E. Evidence traceability', 'F. Coverage and gaps', 'G. Change and monitoring', 'H. Export and limitations']) {
      expect(screen.getByRole('heading', { name: h })).toBeInTheDocument();
    }
    expect(within(section('F. Coverage and gaps')).getByText(/Coverage not determined/)).toBeInTheDocument();
    const reqs = within(section('C. Applicability assessment'));
    expect(reqs.getAllByText('Not assessed').length).toBe(9);
    // Independently: the catalog lists 7 documents; NIST is voluntary (not enforceable), Bill C-27 is a historical proposal.
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Open / }).length).toBe(7));
    const cat = within(section('B. Reference catalog'));
    expect(cat.getAllByText('Voluntary framework — not enforceable law').length).toBeGreaterThanOrEqual(1);
    expect(cat.getByText(/Historical proposal — not enacted/)).toBeInTheDocument();
    expect(cat.getAllByText(/Source not accessible — limitation recorded/).length).toBeGreaterThanOrEqual(2);
    expect(cat.getAllByText(/\(not fetched\)/).length).toBe(7);
    expect(screen.getByText('No regulatory traceability findings are recorded for this AI system.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('shows recorded applicability, many-to-many crosswalks, traceability paths, coverage denominators and findings; untrusted text stays inert', async () => {
    const user = userEvent.setup();
    forward();
    render(<RegisteredSystemRegulatoryCrosswalks record={record(seed.sys.id, seed.sys.name)} focusRecordId={null}/>);
    await screen.findByLabelText('Regulatory traceability summary');
    const f = within(section('F. Coverage and gaps'));
    // Independently: 2 of 9 NIST outcomes recorded as adopted; GOVERN 1.1 mapped, MEASURE 2.11 unmapped ⇒ 1 of 2; 0 of 2 with evidence references.
    await waitFor(() => expect(f.getAllByText('1 of 2 applicable requirements').length).toBeGreaterThanOrEqual(1));
    expect(f.getByText('0 of 2 applicable requirements')).toBeInTheDocument();
    const c = within(section('C. Applicability assessment'));
    expect(c.getAllByText('Adopted — voluntary adoption, not a legal obligation').length).toBe(2);
    const reqTable = within(c.getByRole('table'));
    expect(reqTable.getByText('Mapped')).toBeInTheDocument(); expect(reqTable.getByText('Unmapped')).toBeInTheDocument();
    const e = within(section('E. Evidence traceability'));
    expect(e.getByText(/no evidence or record references \(gap\)/)).toBeInTheDocument();
    const g = within(section('G. Change and monitoring'));
    expect(g.getAllByText(/GMR-REG-001/).length).toBeGreaterThanOrEqual(1);
    // XSS-like rationale is text only.
    await user.click(c.getByRole('button', { name: 'Review GOVERN 1.1' }));
    await screen.findByRole('heading', { name: 'GOVERN 1.1 — crosswalks' });
    expect(screen.getByText(XSS)).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect((window as unknown as Rec).__rcwXss).toBeUndefined();
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('records applicability and a crosswalk through the forms (no auto-complete; an affirmative disposition needs a rationale)', async () => {
    const user = userEvent.setup();
    forward();
    const sys = (await api('/registry/systems', systemBody('RCW UI Form System'))).record;
    render(<RegisteredSystemRegulatoryCrosswalks record={record(sys.id, sys.name)} focusRecordId={null}/>);
    await screen.findByLabelText('Regulatory traceability summary');
    await user.click(screen.getByRole('button', { name: 'Review GOVERN 1.5' }));
    await screen.findByRole('heading', { name: 'GOVERN 1.5 — applicability' });
    expect((screen.getByLabelText('Disposition') as HTMLSelectElement).value).toBe('NOT_ASSESSED');
    await user.selectOptions(screen.getByLabelText('Disposition'), 'APPLICABLE_RECORDED');
    await user.click(screen.getByRole('button', { name: 'Record applicability' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid or missing/);
    await user.selectOptions(screen.getByLabelText('Operator role (declared)'), 'ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK');
    await user.type(screen.getByLabelText('Jurisdiction / adoption context'), 'Voluntary adoption by the synthetic organization');
    await user.type(screen.getByLabelText(/^Declared reviewer \(unverified\)/, { selector: '#rcw-a-rev' }), 'Synthetic Governance Lead');
    await user.type(screen.getByLabelText(/^Rationale/, { selector: '#rcw-a-rat' }), 'The synthetic team records adoption of this risk-management outcome.');
    await user.click(screen.getByRole('button', { name: 'Record applicability' }));
    expect(await screen.findByText(/Recorded applicability \(a recorded human determination — not a legal determination\)/)).toBeInTheDocument();
    await user.click(screen.getByText('Record a crosswalk to a governance control'));
    await user.selectOptions(screen.getByLabelText('Governance control'), 'GC-GOV-01');
    await user.type(screen.getByLabelText('Rationale', { selector: '#rcw-x-rat' }), 'The control records accountable ownership described by the outcome.');
    await user.selectOptions(screen.getByLabelText('Review disposition (local note)'), 'REVIEW_RECORDED');
    await user.type(screen.getByLabelText('Declared reviewer (unverified)', { selector: '#rcw-x-who' }), 'Synthetic Reviewer');
    await user.click(screen.getByRole('button', { name: 'Record crosswalk' }));
    expect(await screen.findByText(/a recorded relationship, not a compliance conclusion/)).toBeInTheDocument();
    await waitFor(() => expect(within(section('F. Coverage and gaps')).getAllByText('1 of 1 applicable requirements').length).toBeGreaterThanOrEqual(1));
    const stored = await api(rcw(sys.id, '?editionId=RCE-5EED000000000011'));
    expect(stored.applicability.length).toBe(1); expect(stored.crosswalks.length).toBe(1);
    expect(stored.applicability[0].requirementId).toBe('RCR-5EED000000000102');
    // A revision records revision 2; revision 1 stays unchanged in the history.
    const xid = stored.crosswalks[0].crosswalkId;
    await user.click(screen.getByRole('button', { name: `Revise ${xid}` }));
    await user.selectOptions(screen.getByLabelText('Relationship', { selector: '#rcw-xr-rel' }), 'PARTIAL_SUPPORT');
    await user.type(screen.getByLabelText('Change reason', { selector: '#rcw-xr-why' }), 'Synthetic review narrowed the support');
    await user.click(screen.getByRole('button', { name: 'Record crosswalk revision' }));
    expect(await screen.findByText(/Recorded crosswalk revision 2 \(earlier revisions unchanged\)/)).toBeInTheDocument();
    // The history table lists both revisions (header row + 2).
    await waitFor(() => expect(screen.getAllByRole('table').some((t) => /RevisionEventRelationshipReviewStatusRecorded/.test(t.querySelector('thead')?.textContent ?? '') && t.querySelectorAll('tbody tr').length === 2)).toBe(true));
    const detail = await api(rcw(sys.id, `/crosswalks/${xid}`));
    expect(detail.history.map((h: Rec) => [h.revision, h.relationship])).toEqual([[2, 'PARTIAL_SUPPORT'], [1, 'SUPPORTING_CONTROL']]);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('lists GMR-REG alerts in the Governance Alerting register and opens the regulatory source', async () => {
    const user = userEvent.setup();
    forward();
    const open = vi.fn();
    render(<GovernanceAlerting refreshToken={0} registeredName={(id: string) => (id === seed.sys.id ? seed.sys.name : null)} onOpenSource={open}/>);
    await user.selectOptions(await screen.findByLabelText('Filter alerts by category'), 'REGULATORY_TRACEABILITY');
    // Independently: the only ACTIVE regulatory findings are MEASURE 2.11 adopted without a crosswalk (GMR-REG-001) and EU Art. 9
    // awaiting legal review (GMR-REG-004); GOVERN 1.1 / GOVERN 1.5 were mapped, so their GMR-REG-001 alerts are cleared. Wait for the
    // filtered list (the unfiltered register is shown until the category filter's response arrives).
    await waitFor(() => expect(screen.getAllByRole('button', { name: /View details of alert GAL-/ }).length).toBe(2), { timeout: 10000 });
    const buttons = screen.getAllByRole('button', { name: /View details of alert GAL-/ });
    const detail = await (async () => {
      for (const b of buttons) { await user.click(b); const btn = screen.queryByRole('button', { name: new RegExp(`^Open regulatory crosswalks & requirements traceability ${seed.legal.assessmentId} of ${seed.sys.name}`) }); if (btn) return btn; }
      return null;
    })();
    expect(detail).not.toBeNull();
    expect(screen.getAllByText(/not a legal determination/).length).toBeGreaterThanOrEqual(1);
    await user.click(detail!);
    expect(open).toHaveBeenCalledWith(seed.sys.id, 'regulatoryCrosswalk', expect.any(String), seed.legal.assessmentId);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);
});
