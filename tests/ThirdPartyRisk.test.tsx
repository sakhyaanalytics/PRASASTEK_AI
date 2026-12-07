import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spawn, type ChildProcess } from 'node:child_process';
import RegisteredSystemThirdPartyRisk from '../src/RegisteredSystemThirdPartyRisk.tsx';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { supplierBody, offeringBody, dependencyBody, assessmentContent, evidenceBody, systemBody, key, QUESTION_IDS } from './helpers/thirdPartyRiskFixtures.mjs';

// QUICKWIN-22 — Third-Party AI Risk workspace against the REAL local API process (isolated temporary SQLite files; the
// browser fetch is forwarded to it, own port range 32000–32499): overview (A), supplier directory + detail with offerings,
// subprocessors and linked systems (B), dependency workspace (C), due diligence with incomplete / overdue / contractual gap
// states (D, E), recorded concentration and potential impact (F), monitoring (G), registering through the forms, untrusted
// text rendered inert, avoided assurance wording absent, and GMR-TPR alerts in the existing Governance Alerting register.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed API records in this test only
type Rec = Record<string, any>;
const BANNED = /certified supplier|approved production provider|verified supply chain|guaranteed data residency|fully compliant vendor|outage predicted/i;
const XSS = `<img src=x onerror="window.__tprXss = 1"> Synthetic <b>bold</b> supplier`;
let child: ChildProcess | null = null;
let base = '';
const realFetch = globalThis.fetch;
const api = async (p: string, body?: unknown, method?: string): Promise<Rec> => {
  const r = await realFetch(`${base}/api${p}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(j)}`);
  return j;
};
const record = (id: string, name: string, lifecycleStage = 'PRODUCTION') => ({ schemaVersion: 1, id, name, purpose: 'p', owner: 'o', systemType: 'GENERATIVE_AI_LLM', domain: 'Retail', lifecycleStage, description: null,
  registeredAt: '2026-11-01T00:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', revision: 1, updatedAt: '2026-11-01T00:00:00.000Z', retiredAt: null }) as unknown as Parameters<typeof RegisteredSystemThirdPartyRisk>[0]['record'];
const forward = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => realFetch(`${base}${new URL(url, 'http://x').pathname}${new URL(url, 'http://x').search}`, init)));
const DIR = '/registry/systems/third-party-suppliers';
const tpr = (id: string, rest = '') => `/registry/systems/${id}/third-party-risk${rest}`;
const seed: Rec = {};
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const tableOf = (header: string) => screen.getByRole('columnheader', { name: header }).closest('table') as HTMLElement;

beforeAll(async () => {
  const env = tempRegistryEnv();
  const port = 32000 + Math.floor(Math.random() * 500);
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) { try { if ((await realFetch(base + '/api/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  // Three synthetic systems depend mandatorily on one synthetic supplier (recorded concentration at the default threshold 3).
  seed.systems = [];
  for (const n of ['TPR UI Assistant', 'TPR UI Second', 'TPR UI Third']) seed.systems.push((await api('/registry/systems', systemBody(n))).record);
  seed.empty = (await api('/registry/systems', systemBody('TPR UI Empty'))).record;
  seed.sup = (await api(DIR, supplierBody({ name: 'Synthetic Frontier Models', description: XSS }))).supplier;
  seed.host = (await api(DIR, supplierBody({ name: 'Synthetic GPU Hosting Co', classification: 'AI_CLOUD_HOSTING_PROVIDER' }))).supplier;
  seed.off = (await api(`${DIR}/${seed.sup.supplierId}/offerings`, offeringBody({ name: 'Synthetic Frontier LLM' }))).offering;
  await api(`${DIR}/${seed.sup.supplierId}/subprocessors`, { subprocessorSupplierId: seed.host.supplierId, role: 'INFRASTRUCTURE_HOSTING', basis: 'SUPPLIER_DISCLOSURE_DECLARED',
    basisDescription: 'Listed in the synthetic supplier disclosure.', provenanceType: 'USER_DECLARED', submissionKey: key() });
  seed.deps = [];
  for (const s of seed.systems) seed.deps.push((await api(tpr(s.id, '/dependencies'), dependencyBody(seed.sup.supplierId, seed.off.offeringId))).dependency);
  seed.ev = (await api(`/registry/systems/${seed.systems[0].id}/evidence`, evidenceBody('Synthetic supplier security statement'))).record;
  // Assessment: two questions left unanswered (incomplete), DPA declared absent, next reassessment date already past
  // (2025-06-01 < today), every other control declared without evidence (contractual evidence unavailable).
  const omit = QUESTION_IDS.slice(0, 2);
  seed.asm = (await api(tpr(seed.systems[0].id, '/assessments'), { dependencyId: seed.deps[0].dependencyId, ...assessmentContent({ omitAnswers: omit, controls: { 'TPC-DPA': 'NOT_DOCUMENTED' },
    over: { assessmentDate: '2025-01-10', nextReassessmentDate: '2025-06-01' } }), submissionKey: key() })).assessment;
}, 120000);
afterAll(() => { child?.kill('SIGKILL'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Third-party AI risk on a registered system (real local API)', () => {
  it('shows an honest empty workspace for a system without supplier dependencies (sections A–G)', async () => {
    forward();
    render(<RegisteredSystemThirdPartyRisk record={record(seed.empty.id, seed.empty.name)} focusRecordId={null}/>);
    const facts = await screen.findByLabelText('Third-party AI risk summary');
    expect(facts.textContent).toMatch(/Recorded suppliers/);
    await waitFor(() => expect(screen.getByText(/No third-party findings are recorded for this AI system/)).toBeInTheDocument());
    for (const h of ['A. Supplier governance overview', 'B. Supplier directory', 'C. Supplier dependency workspace', 'F. Supplier risk and concentration', 'G. Third-party monitoring']) {
      expect(screen.getByRole('heading', { name: h })).toBeInTheDocument();
    }
    expect(screen.getByText('Open a supplier in the directory to list potentially affected systems.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('opens a recorded supplier, its declared AI service, subprocessor, linked systems and potential impact; untrusted text stays inert', async () => {
    const user = userEvent.setup();
    forward();
    const sys = seed.systems[0];
    render(<RegisteredSystemThirdPartyRisk record={record(sys.id, sys.name)} focusRecordId={null}/>);
    await user.click(await screen.findByRole('button', { name: 'Open supplier Synthetic Frontier Models' }));
    expect(await screen.findByRole('heading', { name: 'Recorded supplier: Synthetic Frontier Models' })).toBeInTheDocument();
    expect(screen.getAllByText('Supplier evidence not verified').length).toBeGreaterThanOrEqual(1);
    // The description is plain text: no element was created and no handler ran.
    expect(screen.getByText(XSS, { exact: false })).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect((window as unknown as Rec).__tprXss).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Open offering Synthetic Frontier LLM' })).toBeInTheDocument();
    expect(screen.getAllByText(/Synthetic GPU Hosting Co/).length).toBeGreaterThanOrEqual(1);
    const linked = screen.getByRole('heading', { name: 'Linked AI systems' });
    expect(linked).toBeInTheDocument();
    for (const s of seed.systems) expect(screen.getAllByText(s.name).length).toBeGreaterThanOrEqual(1);
    // Potential impact: three direct recorded dependencies (independently: three systems were seeded with one dependency each).
    await screen.findByRole('columnheader', { name: 'Potentially affected system' });
    const impact = tableOf('Potentially affected system');
    expect(within(impact).getAllByText('Direct recorded dependency').length).toBe(3);
    expect(screen.getByText(/3 direct and 0 indirect-only potentially affected system\(s\)/)).toBeInTheDocument();
    // Recorded concentration: 3 of 3 systems with an active dependency are mandatory on this supplier → threshold reached.
    const conc = tableOf('Systems with an active dependency');
    expect(within(conc).getAllByText('Recorded concentration').length).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('opens the dependency due diligence: incomplete, reassessment due, contractual gap and unavailable contractual evidence', async () => {
    const user = userEvent.setup();
    forward();
    const sys = seed.systems[0];
    render(<RegisteredSystemThirdPartyRisk record={record(sys.id, sys.name)} focusRecordId={null}/>);
    await user.click(await screen.findByRole('button', { name: 'Open dependency on Synthetic Frontier LLM' }));
    const status = await screen.findByLabelText('Assessment status');
    expect(status.textContent).toMatch(/Assessment incomplete/);
    // 20 questions in the illustrative questionnaire, 2 omitted → 18 answered.
    expect(status.textContent).toMatch(new RegExp(`${QUESTION_IDS.length - 2} / ${QUESTION_IDS.length} answered`));
    expect(within(status).getByText('Reassessment due')).toBeInTheDocument();
    expect(screen.getAllByText('Recorded gap').length).toBe(1);
    expect(screen.getAllByText('Contractual evidence unavailable').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/^Recorded exposure indicators — Synthetic Frontier Models/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View assessment revision 1' })).toBeInTheDocument();
    // GMR-TPR alerts are listed in section G (DPA declared absent on a HIGH-materiality dependency → GMR-TPR-004).
    await screen.findByRole('columnheader', { name: 'Finding' });
    const g = tableOf('Finding');
    expect(within(g).getAllByText(/GMR-TPR-004/).length).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('registers a supplier, a declared AI service and a dependency through the keyboard-accessible forms', async () => {
    const user = userEvent.setup();
    forward();
    const sys = (await api('/registry/systems', systemBody('TPR UI Form System'))).record;
    render(<RegisteredSystemThirdPartyRisk record={record(sys.id, sys.name)} focusRecordId={null}/>);
    await screen.findByLabelText('Third-party AI risk summary');
    await user.click(screen.getByText('Register a supplier'));
    await user.type(screen.getByLabelText('Supplier name'), 'Synthetic Embedding Vendor');
    await user.type(screen.getByLabelText('Declared service role'), 'Declared embedding service for synthetic demos');
    await user.type(screen.getByLabelText('Relationship owner'), 'Vendor Management (synthetic)');
    await user.type(byId('tpr-s-desc'), 'Fictional supplier record.');
    await user.type(byId('tpr-s-provd'), 'Declared by the synthetic UI test.');
    await user.click(screen.getByRole('button', { name: 'Record supplier' }));
    await waitFor(() => expect(screen.queryByText('Recording…')).toBeNull());
    if (screen.queryByRole('alert')) throw new Error('save refused: ' + screen.getByRole('alert').textContent);
    expect(await screen.findByText(/Recorded supplier Synthetic Embedding Vendor \(TPS-/)).toBeInTheDocument();
    // Offering via the supplier detail.
    await user.click(await screen.findByRole('button', { name: 'Open supplier Synthetic Embedding Vendor' }));
    await screen.findByRole('heading', { name: 'Recorded supplier: Synthetic Embedding Vendor' });
    await user.click(screen.getByText('Register an offering'));
    await user.type(screen.getByLabelText('Offering name'), 'Synthetic Embeddings API');
    await user.type(byId('tpr-o-desc'), 'Fictional embedding offering.');
    await user.type(byId('tpr-o-provd'), 'Declared by the synthetic UI test.');
    await user.click(screen.getByRole('button', { name: 'Record offering' }));
    expect(await screen.findByText(/Declared AI service Synthetic Embeddings API/)).toBeInTheDocument();
    // Dependency.
    await user.click(screen.getByText('Link an offering to this AI system'));
    const supSel = byId('tpr-d-sup') as HTMLSelectElement;
    const supOpt = [...supSel.options].find(o => o.text === 'Synthetic Embedding Vendor')!;
    await user.selectOptions(supSel, supOpt.value);
    const offSel = byId('tpr-d-off') as HTMLSelectElement;
    await waitFor(() => expect([...offSel.options].some(o => o.text === 'Synthetic Embeddings API')).toBe(true));
    await user.selectOptions(offSel, [...offSel.options].find(o => o.text === 'Synthetic Embeddings API')!.value);
    await user.type(byId('tpr-d-purpose'), 'Embedding generation for a synthetic assistant');
    await user.type(byId('tpr-d-provd'), 'Declared by the synthetic UI test.');
    await user.click(screen.getByRole('button', { name: 'Record dependency' }));
    expect(await screen.findByText(/Dependency TPD-[0-9A-F]+ recorded: Synthetic Embedding Vendor — Synthetic Embeddings API/)).toBeInTheDocument();
    // Persisted on the server (not just in component state).
    const ov = await api(tpr(sys.id));
    expect(ov.dependencies.map((d: Rec) => d.offeringName)).toEqual(['Synthetic Embeddings API']);
    expect(ov.dependencies[0].runtimeConfirmation).toBe('NOT_CONFIRMED');
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);

  it('lists GMR-TPR alerts in the Governance Alerting register and opens the third-party source', async () => {
    const user = userEvent.setup();
    forward();
    const sys = seed.systems[1];
    const open = vi.fn();
    render(<GovernanceAlerting refreshToken={0} registeredName={(id: string) => (id === sys.id ? sys.name : null)} onOpenSource={open}/>);
    await user.selectOptions(await screen.findByLabelText('Filter alerts by category'), 'THIRD_PARTY_RISK');
    const buttons = await screen.findAllByRole('button', { name: /View details of alert GAL-/ });
    // Independently: two of three systems have a mandatory HIGH-materiality dependency without an assessment (GMR-TPR-001
    // each); the assessed one has an overdue reassessment (GMR-TPR-003) and a contractual gap (GMR-TPR-004); the supplier reaches
    // the recorded concentration (GMR-TPR-005).
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    const detail = await (async () => {
      for (const b of buttons) { await user.click(b); const btn = screen.queryByRole('button', { name: new RegExp(`^Open third-party AI risk management TPD-[0-9A-F]+ of ${sys.name}`) }); if (btn) return btn; }
      return null;
    })();
    expect(detail).not.toBeNull();
    expect(screen.getAllByText(/Supplier evidence is not verified/).length).toBeGreaterThanOrEqual(1);
    await user.click(detail!);
    expect(open).toHaveBeenCalledWith(sys.id, 'thirdPartyRisk', expect.any(String), seed.deps[1].dependencyId);
    expect(document.body.textContent).not.toMatch(BANNED);
  }, 60000);
});
