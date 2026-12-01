import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App.tsx';

// QUICKWIN-13 — Governance Control Catalog page, the Governance Controls section of a registered
// system (map, update, details/history, validation, stale/context handling, retired rule) and the
// Monitoring summary panel. The fake backend mirrors server/index.mjs: the catalog is served by the
// API, mappings are keyed by (system, control), the assessment context is copied from the stored
// latest assessment and checked against expectedAssessmentEventId, and a reused submission key
// returns the stored result.

const FIXTURES = [
  { id: 'AI-001', name: 'Customer Support RAG', purpose: 'p', owner: 'Maya Chen', type: 'RAG Application', model: 'm', risk: 'Medium', status: 'Approved', evidence: 100 },
  { id: 'AI-003', name: 'HR Screening Copilot', purpose: 'p', owner: 'Jordan Patel', type: 'Generative AI', model: 'm', risk: 'Critical', status: 'Blocked', evidence: 50 },
];
const STATE = { systems: FIXTURES, evidence: [], audit: [], approvalStatus: 'PENDING', alertRaised: false, pending: null };
const HEALTH = { status: 'ok', mode: 'synthetic-demo', version: '0.3.0', realAuthorization: false };
const PROV = { label: 'l', storage: 'local-sqlite-database', source: 's', durability: 'd', limitations: 'l' };
const SYS = 'AIS-00000000AAAA';
const RET = 'AIS-00000000CCCC';
const VERSION = 'prasastek-demo-controls-2026.1';
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;
// The fake backend manipulates loosely-shaped JSON records like the real server does.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
const sys = (over: Rec = {}): Rec => ({ schemaVersion: 1, id: SYS, name: 'Claims Summariser LLM', purpose: 'Summarises synthetic insurance claims', owner: 'Claims Operations', systemType: 'GENERATIVE_AI_LLM', domain: 'Insurance', lifecycleStage: 'DEVELOPMENT', description: null, registeredAt: '2026-11-30T08:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified', ...over });
const CATEGORIES = [{ id: 'GOVERNANCE_ACCOUNTABILITY', label: 'AI governance & accountability' }, { id: 'HUMAN_OVERSIGHT', label: 'Human oversight' }, { id: 'DATA_GOVERNANCE_PRIVACY', label: 'Data governance & privacy' }];
const ctl = (controlId: string, category: string, title: string) => ({ controlId, title, objective: `${title} objective.`, description: `${title} description.`, category, catalogVersion: VERSION, basis: 'ILLUSTRATIVE_INTERNAL_DEMO', externalReferences: [] });
const CONTROLS = [ctl('GC-GOV-01', 'GOVERNANCE_ACCOUNTABILITY', 'Accountable owner assigned'), ctl('GC-HUM-01', 'HUMAN_OVERSIGHT', 'Human review of consequential outputs'), ctl('GC-DAT-02', 'DATA_GOVERNANCE_PRIVACY', 'Personal data minimised')];
const assessment = (n: number, decision = 'BLOCKED') => ({ eventId: `gae_00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`, policyVersion: 'demo-v1', decision, recordedAt: new Date(Date.UTC(2026, 11, 1, 9, n)).toISOString() });
const FULL = (a: Rec, id: string) => ({ ...a, sequence: Number.parseInt(a.eventId.slice(-12), 16), aiSystemId: id, source: 'synthetic-demonstration', actorVerification: 'unverified', legalGate: 'REQUIRES_LEGAL_REVIEW', controlGate: 'BLOCKED', authorizationGate: 'NOT_AUTHORIZED', facts: { legalApplicability: 'PROHIBITED', controlStatus: 'UNKNOWN', authorizationStatus: 'UNKNOWN' }, factProvenance: { legalApplicability: 'ASSESSOR_DECLARED_UNVERIFIED', controlStatus: 'ASSESSOR_DECLARED_UNVERIFIED', authorizationStatus: 'SERVER_NO_AUTHORIZATION_RECORD' }, basis: 'Synthetic declaration', assessedSystem: { name: 'n', systemType: 'ML', owner: 'o', domain: 'd', lifecycleStage: 'DEVELOPMENT', revision: 1 } });

interface Opts { systems?: Rec[]; assessments?: Record<string, Rec[]>; catalogFails?: boolean; patchResponder?: (body: Rec) => Response | null }
function backend(opts: Opts = {}) {
  const systems = opts.systems ?? [sys(), sys({ id: RET, name: 'Retired Pricing Model', lifecycleStage: 'RETIRED' })];
  const assessments: Record<string, Rec[]> = opts.assessments ?? {};
  const mappings: Rec[] = [];
  const events: Rec[] = [];
  const keys = new Map<string, Rec>();
  const writes: Rec[] = [];
  let n = 0;
  const latestOf = (id: string) => (assessments[id] ?? []).at(-1) ?? null;
  const ctxStatus = (m: Rec) => { const l = latestOf(m.systemId); return m.assessmentContext === null ? (l ? 'ASSESSED_AFTER_MAPPING' : 'NOT_ASSESSED') : m.assessmentContext.eventId === l?.eventId ? 'CURRENT' : 'OLDER_ASSESSMENT'; };
  const view = (m: Rec) => ({ ...m, contextStatus: ctxStatus(m) });
  const hex = (k: number) => k.toString(16).toUpperCase().padStart(16, '0');
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (url.endsWith('/api/health')) return json(200, HEALTH);
    if (url.endsWith('/api/state')) return json(200, STATE);
    if (url.endsWith('/api/governance/controls')) return opts.catalogFails ? json(503, { error: 'x' }) : json(200, { catalogVersion: VERSION, categories: CATEGORIES, controls: CONTROLS, total: CONTROLS.length, provenance: { label: 'c', source: 'server-owned-catalog', version: VERSION, basis: 'ILLUSTRATIVE_INTERNAL_DEMO', limitations: 'Illustrative' } });
    if (url.endsWith('/api/registry/systems') && method === 'GET') return json(200, { records: systems, total: systems.length, capacity: 500, provenance: PROV, integrity: { unreadableRecords: 0 } });
    if (url.endsWith('/api/registry/systems/assessment-status')) return json(200, { statuses: Object.entries(assessments).filter(([, l]) => l.length).map(([id, l]) => ({ systemId: id, count: l.length, latest: FULL(l.at(-1) as Rec, id) })), provenance: PROV });
    if (url.endsWith('/api/registry/systems/control-mapping-status')) {
      const ids = [...new Set(mappings.map(m => m.systemId))];
      return json(200, { statuses: ids.map(id => { const mine = mappings.filter(m => m.systemId === id); const ap = mine.filter(m => m.applicability === 'APPLICABLE'); return { systemId: id, mapped: mine.length, applicability: { UNDETERMINED: mine.filter(m => m.applicability === 'UNDETERMINED').length, APPLICABLE: ap.length, NOT_APPLICABLE: mine.filter(m => m.applicability === 'NOT_APPLICABLE').length }, implementation: { NOT_EVALUATED: ap.filter(m => m.implementationStatus === 'NOT_EVALUATED').length, PLANNED: ap.filter(m => m.implementationStatus === 'PLANNED').length, IN_PROGRESS: ap.filter(m => m.implementationStatus === 'IN_PROGRESS').length, IMPLEMENTED_DECLARED: ap.filter(m => m.implementationStatus === 'IMPLEMENTED_DECLARED').length }, applicableNotEvaluated: ap.filter(m => m.implementationStatus === 'NOT_EVALUATED').length, reviewRequired: mine.filter(m => ['OLDER_ASSESSMENT', 'ASSESSED_AFTER_MAPPING'].includes(ctxStatus(m))).length }; }), assessmentContextAvailable: true, provenance: PROV, integrity: { unreadableRecords: 0 } });
    }
    if (url.includes('/api/governance/assessment-history')) return json(200, { records: [], page: { limit: 20, returned: 0, total: 0, nextBefore: null }, filter: { systemId: null }, provenance: PROV, integrity: { unreadableRecords: 0 } });
    const h = /\/api\/registry\/systems\/([^/]+)\/history$/.exec(url);
    if (h) { const s = systems.find(x => x.id === h[1]); return s ? json(200, { systemId: s.id, record: s, revision: 1, records: [], page: { limit: 20, returned: 0, total: 0 }, provenance: PROV, integrity: { unreadableRecords: 0 } }) : json(404, { error: 'x' }); }
    const ra = /\/api\/registry\/systems\/([^/]+)\/risk-assessments$/.exec(url);
    if (ra && method === 'POST') {
      // A QUICKWIN-12 reassessment recorded from the same detail view (Prohibited => BLOCKED, as FULL() describes).
      const a = assessment(100 + (assessments[ra[1]] ?? []).length);
      (assessments[ra[1]] ??= []).push(a);
      return json(201, { assessment: FULL(a, ra[1]), replayed: false, provenance: PROV });
    }
    if (ra) { const list =[...(assessments[ra[1]] ?? [])].reverse().map(a => FULL(a, ra[1])); return json(200, { systemId: ra[1], records: list, page: { limit: 10, returned: list.length, total: list.length }, provenance: PROV, integrity: { unreadableRecords: 0 } }); }
    const mh = /\/api\/registry\/systems\/([^/]+)\/control-mappings\/([^/]+)\/history$/.exec(url);
    if (mh) { const m = mappings.find(x => x.mappingId === mh[2] && x.systemId === mh[1]); if (!m) return json(404, { error: 'No control mapping with this identifier exists for this AI system.' }); const evs = events.filter(e => e.mappingId === m.mappingId).reverse(); const l = latestOf(m.systemId); return json(200, { systemId: m.systemId, mapping: view(m), latestAssessment: { available: true, assessment: l }, events: evs, page: { limit: 20, returned: evs.length, total: evs.length }, provenance: PROV, integrity: { unreadableRecords: 0 } }); }
    const mp = /\/api\/registry\/systems\/([^/]+)\/control-mappings\/([^/]+)$/.exec(url);
    const ml = /\/api\/registry\/systems\/([^/]+)\/control-mappings$/.exec(url);
    if (ml && method === 'GET') { const s = systems.find(x => x.id === ml[1]); if (!s) return json(404, { error: 'x' }); return json(200, { systemId: s.id, system: s, latestAssessment: { available: true, assessment: latestOf(s.id) }, records: mappings.filter(m => m.systemId === s.id).map(view), total: mappings.filter(m => m.systemId === s.id).length, provenance: PROV, integrity: { unreadableRecords: 0 } }); }
    if ((ml && method === 'POST') || (mp && method === 'PATCH')) {
      const body = JSON.parse(String(init?.body)) as Rec;
      writes.push({ method, body });
      const sid = (ml ?? mp)![1];
      const prior = keys.get(body.submissionKey);
      if (prior) return json(200, { ...prior, replayed: true });
      if (method === 'PATCH') { const custom = opts.patchResponder?.(body); if (custom) return custom; }
      const l = latestOf(sid);
      if ((l?.eventId ?? null) !== body.expectedAssessmentEventId) return json(409, { error: 'The latest recorded risk assessment for this AI system has changed. Review the current assessment before saving.', code: 'CONTROL_MAPPING_ASSESSMENT_CONTEXT_CHANGED' });
      const at = new Date(Date.UTC(2026, 11, 1, 10, ++n)).toISOString();
      const ctx = l ? { ...l } : null;
      if (method === 'POST') {
        if (mappings.some(m => m.systemId === sid && m.controlId === body.controlId)) return json(409, { error: 'This control is already mapped to this AI system. Update the existing mapping instead.', code: 'CONTROL_MAPPING_DUPLICATE' });
        if (body.applicability === 'NOT_APPLICABLE' && (!body.rationale || body.rationale.trim().length < 20)) return json(400, { error: 'The control mapping has invalid or missing fields.', code: 'CONTROL_MAPPING_INVALID_INPUT', fieldErrors: { rationale: 'Server: explain why the control does not apply.' } });
        const m = { mappingId: `CMP-${hex(n)}`, systemId: sid, controlId: body.controlId, catalogVersion: VERSION, applicability: body.applicability, rationale: body.rationale, responsibleOwner: body.responsibleOwner, implementationStatus: body.implementationStatus, implementationProvenance: 'ASSESSOR_DECLARED_UNVERIFIED', assessmentContext: ctx, createdAt: at, updatedAt: at, revision: 1, recordedBy: null, actorVerification: 'unverified' };
        mappings.push(m);
        const ev = { eventId: `CME-${hex(n)}`, mappingId: m.mappingId, systemId: sid, controlId: m.controlId, eventType: 'CREATED', changes: ['applicability', 'rationale', 'responsibleOwner', 'implementationStatus'].map(f => ({ field: f, previousValue: null, newValue: (m as Rec)[f] })).concat([{ field: 'assessmentEventId', previousValue: null, newValue: ctx?.eventId ?? null }]), reason: null, recordedAt: at, resultingRevision: 1, assessmentContext: ctx, recordedBy: null, actorVerification: 'unverified' };
        events.push(ev);
        const res = { mapping: view(m), event: ev, provenance: PROV };
        keys.set(body.submissionKey, res);
        return json(201, { ...res, replayed: false });
      }
      const m = mappings.find(x => x.mappingId === mp![2] && x.systemId === sid);
      if (!m) return json(404, { error: 'x', code: 'CONTROL_MAPPING_NOT_FOUND' });
      if (body.expectedRevision !== m.revision) return json(409, { error: 'This mapping was changed after you opened it. Review the latest details before trying again.', code: 'CONTROL_MAPPING_STALE_REVISION' });
      const changes = ['applicability', 'rationale', 'responsibleOwner', 'implementationStatus'].filter(f => body[f] !== undefined && body[f] !== m[f]).map(f => ({ field: f, previousValue: m[f], newValue: body[f] }));
      if ((m.assessmentContext?.eventId ?? null) !== (ctx?.eventId ?? null)) changes.push({ field: 'assessmentEventId', previousValue: m.assessmentContext?.eventId ?? null, newValue: ctx?.eventId ?? null });
      if (!changes.length) return json(400, { error: 'Nothing differs from the current mapping. Nothing was changed.', code: 'CONTROL_MAPPING_NO_CHANGE', fieldErrors: { form: 'Nothing differs from the current mapping. Nothing was changed.' } });
      for (const c of changes) if (c.field !== 'assessmentEventId') m[c.field] = c.newValue;
      m.assessmentContext = ctx; m.revision++; m.updatedAt = at;
      const ev = { eventId: `CME-${hex(n)}`, mappingId: m.mappingId, systemId: sid, controlId: m.controlId, eventType: 'UPDATED', changes, reason: body.reason, recordedAt: at, resultingRevision: m.revision, assessmentContext: ctx, recordedBy: null, actorVerification: 'unverified' };
      events.push(ev);
      const res = { mapping: view(m), event: ev, provenance: PROV };
      keys.set(body.submissionKey, res);
      return json(201, { ...res, replayed: false });
    }
    return json(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { mappings, events, writes, assessments, fetchMock };
}

const navBtn = (label: RegExp) => within(screen.getByRole('navigation', { name: 'Workspace navigation' })).getByRole('button', { name: label });
async function openDetail(name = 'Claims Summariser LLM') {
  const user = userEvent.setup();
  render(<App />);
  await user.click(navBtn(/AI Registry/));
  await user.click(await screen.findByRole('button', { name: `View details for ${name}` }));
  await screen.findByRole('heading', { name, level: 2 });
  return user;
}
const controlsSection = () => screen.getByRole('heading', { name: 'Governance controls', level: 3 }).closest('section') as HTMLElement;
const mapButton = () => within(controlsSection()).getByRole('button', { name: 'Map a control' });
const mappedRows = () => within(within(controlsSection()).getByRole('table', { name: /Governance controls mapped/ })).getAllByRole('row').slice(1);

describe('QUICKWIN-13 governance control catalog and mappings', () => {
  it('catalog page: discoverable in navigation, rendered from the API, searchable and filterable, labelled illustrative', async () => {
    const api = backend();
    const user = userEvent.setup();
    render(<App />);
    await user.click(navBtn(/Control Catalog/));
    expect(await screen.findByRole('heading', { name: 'Governance Control Catalog', level: 1 })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: /Governance control catalog/ });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(table).toHaveTextContent('GC-HUM-01'); expect(table).toHaveTextContent('Human oversight');
    expect(api.fetchMock.mock.calls.some(([u]) => String(u).endsWith('/api/governance/controls'))).toBe(true);
    expect(screen.getByRole('note')).toHaveTextContent(/not certified requirements/);
    expect(screen.getByText(VERSION)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter controls by category' }), 'DATA_GOVERNANCE_PRIVACY');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter controls by category' }), 'All');
    await user.type(screen.getByRole('textbox', { name: 'Search governance controls' }), 'accountable');
    expect(within(table).getAllByRole('row').slice(1).map(r => r.textContent)).toEqual([expect.stringContaining('GC-GOV-01')]);
    await user.type(screen.getByRole('textbox', { name: 'Search governance controls' }), 'zzz');
    expect(screen.getByText('No controls match these filters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Map controls in AI Registry/ }));
    expect(await screen.findByRole('heading', { name: 'AI Systems Registry' })).toBeInTheDocument();
  });

  it('catalog failure: explicit error, no invented controls', async () => {
    backend({ catalogFails: true });
    const user = userEvent.setup();
    render(<App />);
    await user.click(navBtn(/Control Catalog/));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Governance controls could not be loaded: storage is unavailable/);
    expect(screen.queryByRole('table', { name: /Governance control catalog/ })).not.toBeInTheDocument();
    expect(screen.getByText('No controls: the catalog could not be loaded.')).toBeInTheDocument();
  });

  it('Not Assessed system: map a control with client and server validation, then see counts, row and truthful context', async () => {
    const api = backend();
    const user = await openDetail();
    const section = controlsSection();
    await waitFor(() => expect(mapButton()).toBeEnabled());
    expect(section).toHaveTextContent('No controls have been mapped to this system yet. Unmapped controls are not compliance findings.');
    expect(within(section).getByText('Assessment context').parentElement).toHaveTextContent('Not Assessed');

    await user.click(mapButton());
    expect(screen.getByRole('heading', { name: 'Map a governance control' })).toHaveFocus();
    const impl = screen.getByRole('combobox', { name: /Implementation status/ });
    expect(impl).toBeDisabled();
    // Empty control + Not Applicable without rationale: refused client-side, nothing sent.
    await user.click(screen.getByRole('radio', { name: /^Not Applicable/ }));
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    const summary = await screen.findByRole('alert');
    expect(summary).toHaveTextContent(/Control: Select a control/);
    expect(summary).toHaveTextContent(/Rationale: A written rationale is required when a control is marked Not Applicable/);
    expect(screen.getByLabelText(/^Rationale/)).toHaveAttribute('aria-invalid', 'true');
    expect(api.writes).toHaveLength(0);

    // Applicable requires a responsible owner; implementation status becomes available.
    await user.selectOptions(screen.getByRole('combobox', { name: /^Control/ }), 'GC-HUM-01');
    expect(screen.getByText(/Human review of consequential outputs objective\./)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /^Applicable/ }));
    expect(impl).toBeEnabled();
    await user.clear(screen.getByLabelText(/^Rationale/));
    await user.type(screen.getByLabelText(/^Rationale/), 'Adjusters act on the summaries');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Responsible owner \/ team: A responsible owner or team is required/);
    expect(api.writes).toHaveLength(0);
    await user.type(screen.getByRole('textbox', { name: /Responsible owner/ }), 'Claims Quality Team');
    await user.selectOptions(impl, 'IN_PROGRESS');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));

    expect(await screen.findByText(/Control mapped: GC-HUM-01 Human review of consequential outputs — Applicable · In Progress \(revision 1\)/)).toBeInTheDocument();
    expect(api.writes).toHaveLength(1);
    expect(api.writes[0].body).toMatchObject({ controlId: 'GC-HUM-01', applicability: 'APPLICABLE', responsibleOwner: 'Claims Quality Team', implementationStatus: 'IN_PROGRESS', expectedAssessmentEventId: null });
    expect(Object.keys(api.writes[0].body).sort()).toEqual(['applicability', 'controlId', 'expectedAssessmentEventId', 'implementationStatus', 'rationale', 'responsibleOwner', 'submissionKey']);
    await waitFor(() => expect(mappedRows()).toHaveLength(1));
    expect(mappedRows()[0]).toHaveTextContent(/GC-HUM-01.*Applicable.*In Progress.*Claims Quality Team.*Not Assessed/);
    const counts = within(controlsSection()).getByLabelText('Control mapping summary');
    expect(counts).toHaveTextContent(/1\s*Mapped/); expect(counts).toHaveTextContent(/1\s*Applicable/); expect(counts).toHaveTextContent(/0\s*Not Applicable/);

    // Already-mapped controls are not offered again (duplicate prevention in the form).
    await user.click(mapButton());
    const options = within(screen.getByRole('combobox', { name: /^Control/ })).getAllByRole('option').map(o => (o as HTMLOptionElement).value);
    expect(options).not.toContain('GC-HUM-01');
    // Server-side rule errors are shown next to the field.
    await user.selectOptions(screen.getByRole('combobox', { name: /^Control/ }), 'GC-DAT-02');
    await user.click(screen.getByRole('radio', { name: /^Not Applicable/ }));
    await user.type(screen.getByLabelText(/^Rationale/), 'x'.repeat(19) + ' ');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 20 characters/);
    await user.type(screen.getByLabelText(/^Rationale/), ' only synthetic de-identified text');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    await waitFor(() => expect(mappedRows()).toHaveLength(2));
    // Risk assessment remains Not Assessed: mapping never creates an assessment.
    expect(screen.getByText('No completed assessment is recorded for this system.')).toBeInTheDocument();
    // QUICKWIN-14: long multi-step flow (~3–4 s alone); the detail view now also renders the Evidence section,
    // so under full parallel load it can exceed the 5 s default. Assertions are unchanged.
  }, 15000);

  it('assessed system: context from the stored assessment; update with reason; stale handling; details and history; return paths', async () => {
    const a1 = assessment(1);
    const api = backend({ assessments: { [SYS]: [a1] } });
    const user = await openDetail();
    await waitFor(() => expect(mapButton()).toBeEnabled());
    expect(within(controlsSection()).getByText('Assessment context').parentElement).toHaveTextContent(/Latest Recorded Assessment · Blocked · policy demo-v1/);
    await user.click(mapButton());
    expect(screen.getByRole('group', { name: 'Map a governance control' })).toHaveTextContent(a1.eventId);
    await user.selectOptions(screen.getByRole('combobox', { name: /^Control/ }), 'GC-GOV-01');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    await waitFor(() => expect(mappedRows()).toHaveLength(1));
    expect(api.writes[0].body.expectedAssessmentEventId).toBe(a1.eventId);
    expect(mappedRows()[0]).toHaveTextContent(/Undetermined.*Not Evaluated.*Not assigned.*Current/);

    // Update requires a reason; the server's stored result is shown.
    await user.click(screen.getByRole('button', { name: 'Update mapping for GC-GOV-01' }));
    expect(screen.getByRole('heading', { name: 'Update mapping · GC-GOV-01' })).toHaveFocus();
    await user.click(screen.getByRole('radio', { name: /^Applicable/ }));
    await user.type(screen.getByLabelText(/^Rationale/), 'Ownership must be explicit for this LLM');
    await user.type(screen.getByRole('textbox', { name: /Responsible owner/ }), 'AI Governance Office');
    await user.selectOptions(screen.getByRole('combobox', { name: /Implementation status/ }), 'IMPLEMENTED_DECLARED');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Change reason: A change reason is required/);
    await user.type(screen.getByLabelText(/^Change reason/), 'Owner confirmed in review');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Mapping updated: GC-GOV-01 .* Applicable · Implemented — Assessor Declared \(revision 2\)/)).toBeInTheDocument();
    expect(api.writes[1].method).toBe('PATCH');
    expect(api.writes[1].body).toMatchObject({ expectedRevision: 1, reason: 'Owner confirmed in review', expectedAssessmentEventId: a1.eventId });
    // Declared Implemented never changes the recorded risk decision.
    expect(screen.getByText('Risk assessment', { selector: 'dt' }).nextElementSibling).toHaveTextContent('BLOCKED');

    // Details + history, then back with focus restored.
    await user.click(screen.getByRole('button', { name: 'View details and history for GC-GOV-01' }));
    expect(screen.getByRole('heading', { name: 'GC-GOV-01 · Accountable owner assigned' })).toHaveFocus();
    const hist = await screen.findByRole('table', { name: /Change history for mapping/ });
    const rows = within(hist).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Updated.*revision 2.*Applicability: Undetermined → Applicable.*Implementation status: Not Evaluated → Implemented — Assessor Declared.*Owner confirmed in review/);
    expect(rows[1]).toHaveTextContent(/Mapped.*revision 1/);
    expect(screen.getByText(/declared by the assessor · not verified effectiveness/)).toBeInTheDocument();
    expect(screen.getByText('Recorded by', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Not recorded');
    await user.click(screen.getByRole('button', { name: /View risk assessment/ }));
    expect(screen.getByRole('heading', { name: 'Risk assessment', level: 3 })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: '← Back to Governance Controls' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'View details and history for GC-GOV-01' })).toHaveFocus());

    // Stale revision: explicit message, mappings reloaded, no false success.
    await user.click(screen.getByRole('button', { name: 'Update mapping for GC-GOV-01' }));
    api.mappings[0].revision = 7;
    await user.selectOptions(screen.getByRole('combobox', { name: /Implementation status/ }), 'PLANNED');
    await user.type(screen.getByLabelText(/^Change reason/), 'Status corrected');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed after you opened it.*reloaded/);
    expect(screen.queryByText(/Mapping updated: GC-GOV-01 .* Planned/)).not.toBeInTheDocument();
    // Back to the registry.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: '← Back to AI Registry' }));
    expect(await screen.findByRole('heading', { name: 'AI Systems Registry' })).toBeInTheDocument();
    // QUICKWIN-14: see the note above — explicit budget for this long flow; assertions are unchanged.
  }, 15000);

  it('newer assessment: earlier mapping shows Review required and keeps its original context; saving records the review', async () => {
    const a1 = assessment(1), a2 = assessment(2, 'REVIEW_REQUIRED');
    const api = backend({ assessments: { [SYS]: [a1] } });
    const user = await openDetail();
    await waitFor(() => expect(mapButton()).toBeEnabled());
    await user.click(mapButton());
    await user.selectOptions(screen.getByRole('combobox', { name: /^Control/ }), 'GC-HUM-01');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    await waitFor(() => expect(mappedRows()).toHaveLength(1));
    // A newer assessment is recorded elsewhere; the open form would be stale against it.
    api.assessments[SYS].push(a2);
    await user.click(screen.getByRole('button', { name: 'Update mapping for GC-HUM-01' }));
    await user.type(screen.getByLabelText(/^Change reason/), 'Reviewed after reassessment');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/latest recorded risk assessment for this AI system has changed/);
    await waitFor(() => expect(mappedRows()[0]).toHaveTextContent(/Review required.*newer assessment was recorded/));
    expect(api.mappings[0].assessmentContext.eventId).toBe(a1.eventId);
    expect(screen.getByRole('group', { name: 'Update mapping · GC-HUM-01' })).toHaveTextContent(/Saving records a review against the current assessment/);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(mappedRows()[0]).toHaveTextContent('Current'));
    expect(api.events.at(-1)?.changes).toEqual([{ field: 'assessmentEventId', previousValue: a1.eventId, newValue: a2.eventId }]);
  });

  it('open mapping details are re-read when a newer assessment is recorded, so a superseded "Current" is never kept', async () => {
    const a1 = assessment(1);
    const api = backend({ assessments: { [SYS]: [a1] } });
    const user = await openDetail();
    await waitFor(() => expect(mapButton()).toBeEnabled());
    await user.click(mapButton());
    await user.selectOptions(screen.getByRole('combobox', { name: /^Control/ }), 'GC-HUM-01');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    await waitFor(() => expect(mappedRows()).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'View details and history for GC-HUM-01' }));
    const status = () => screen.getByText('Context status', { selector: 'dt' }).nextElementSibling as HTMLElement;
    await waitFor(() => expect(status()).toHaveTextContent(/Current.*Saved against the latest recorded assessment/));

    // Reassess from the same detail view while the mapping details stay open.
    await user.click(screen.getByRole('button', { name: 'Reassess' }));
    await user.click(within(screen.getByRole('group', { name: /Legal applicability/ })).getByRole('radio', { name: /^Prohibited/ }));
    await user.click(within(screen.getByRole('group', { name: /critical controls/ })).getByRole('radio', { name: /^Unknown/ }));
    await user.type(screen.getByLabelText(/Assessment basis/), 'Reassessed after a material change');
    await user.click(screen.getByRole('button', { name: 'Run assessment' }));
    await screen.findByText(/Assessment recorded: Blocked/);

    await waitFor(() => expect(status()).toHaveTextContent(/Review required.*newer assessment was recorded after this mapping/));
    // The recorded context is not rewritten and no mapping write happened.
    expect(screen.getByText('Assessment context', { selector: 'dt' }).nextElementSibling).toHaveTextContent(a1.eventId);
    expect(api.mappings[0].assessmentContext.eventId).toBe(a1.eventId);
    expect(api.writes).toHaveLength(1);
  });

  it('retired system: mappings read-only (no Map or Update action)', async () => {
    backend();
    await openDetail('Retired Pricing Model');
    await waitFor(() => expect(controlsSection()).toHaveTextContent(/Retired systems are read-only/));
    expect(within(controlsSection()).queryByRole('button', { name: 'Map a control' })).not.toBeInTheDocument();
  });

  it('monitoring: factual mapping counts per registered system, separate from signals; opens the system and returns', async () => {
    const api = backend({ assessments: { [SYS]: [assessment(1)] } });
    api.mappings.push({ mappingId: 'CMP-00000000000000AA', systemId: SYS, controlId: 'GC-HUM-01', catalogVersion: VERSION, applicability: 'APPLICABLE', rationale: 'Adjusters act on outputs', responsibleOwner: 'QA', implementationStatus: 'IMPLEMENTED_DECLARED', implementationProvenance: 'ASSESSOR_DECLARED_UNVERIFIED', assessmentContext: null, createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z', revision: 1, recordedBy: null, actorVerification: 'unverified' });
    const user = userEvent.setup();
    render(<App />);
    await user.click(navBtn(/^Monitoring$/));
    const panel = (await screen.findByRole('heading', { name: 'Governance control mappings' })).closest('section') as HTMLElement;
    const table = await within(panel).findByRole('table');
    await waitFor(() => expect(within(table).getAllByRole('row')[1]).toHaveTextContent(/Claims Summariser LLM.*1.*1.*0.*0.*1.*1/));
    expect(panel).toHaveTextContent(/not included in the signals above/);
    expect(panel).toHaveTextContent(/Implemented is assessor-declared and has not been independently verified/);
    await user.click(within(panel).getByRole('button', { name: /View governance controls of Claims Summariser LLM/ }));
    expect(await screen.findByRole('heading', { name: 'Claims Summariser LLM', level: 2 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '← Back to Monitoring' }));
    expect(await screen.findByRole('heading', { name: 'Governance control mappings' })).toBeInTheDocument();
  });
});
