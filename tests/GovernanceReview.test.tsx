import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegisteredSystemReviews from '../src/RegisteredSystemReviews.tsx';
import GovernanceReviewSummary from '../src/GovernanceReviewSummary.tsx';
import type { RegisteredSystem } from '../src/registrationClient.d.mts';

// QUICKWIN-15 — Governance review UI: create form validation, workflow actions with reasons, findings,
// non-authorizing outcomes only ("Formal Approval — Unavailable"), BLOCKED decision prominence,
// governance-context-changed detection with explicit refresh, conflicts, history and the Monitoring
// review panel. The fake API enforces the same state machine as the server.

const SYS = 'AIS-00000000AAAA';
const SYSTEM = { schemaVersion: 1, id: SYS, name: 'Payments Fraud Scorer', purpose: 'Scores synthetic payments', owner: 'Risk Analytics Team', systemType: 'ML', domain: 'Payments', lifecycleStage: 'PRODUCTION', description: null, registeredAt: '2026-11-30T08:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified' } as unknown as RegisteredSystem;
const AT = '2026-12-01T10:00:00.000Z';
const FP = 'c'.repeat(64);
const BOUNDARY = { formalApproval: 'UNAVAILABLE', authorizationStatus: 'UNKNOWN', authorizationEffect: 'NONE', riskDecisionEffect: 'NONE', reviewerIdentity: 'UNVERIFIED', explanation: 'Not approval.' };
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed fake API records in this test only
type Rec = Record<string, any>;
function fakeApi(opts: { decision?: string | null; staleOnce?: boolean; retired?: boolean } = {}) {
  const ctx = () => ({ system: { revision: 1, owner: SYSTEM.owner, lifecycleStage: opts.retired ? 'RETIRED' : 'PRODUCTION' }, assessment: opts.decision === null ? null : { eventId: 'gae_00000000-0000-4000-8000-0000000000a1', decision: opts.decision ?? 'REVIEW_REQUIRED', policyVersion: 'demo-v1', recordedAt: AT, authorizationStatus: 'UNKNOWN' },
    controlMappings: [{ mappingId: 'CMP-00000000000000A1', controlId: 'GC-HUM-01', revision: 1, applicability: 'APPLICABLE', implementationStatus: 'IN_PROGRESS' }],
    evidence: [{ evidenceId: 'EVD-00000000000000A1', revision: 1, status: 'SUBMITTED', controlMappingId: 'CMP-00000000000000A1', sha256: 'b'.repeat(64), integrityResult: 'MATCHED' }] });
  const state = { review: null as Rec | null, baselines: [] as Rec[], findings: [] as Rec[], events: [] as Rec[], contextChanged: false, staleOnce: !!opts.staleOnce };
  const calls = { patches: [] as Rec[], posts: [] as Rec[] };
  let n = 0;
  const id = (p: string) => `${p}-${String(++n).padStart(16, '0')}`;
  const ev = (over: Rec) => { const e = { eventId: id('GRE'), reviewId: state.review!.reviewId, systemId: SYS, previousStatus: null, newStatus: null, outcome: null, reason: null, findingId: null, baselineId: null, recordedAt: AT, resultingRevision: state.review!.revision, recordedBy: null, actorVerification: 'unverified', ...over }; state.events.unshift(e); return e; };
  const counts = () => ({ total: state.findings.length, open: state.findings.filter(f => f.status === 'OPEN').length, remediationDeclared: state.findings.filter(f => f.status === 'REMEDIATION_DECLARED').length, withdrawn: state.findings.filter(f => f.status === 'WITHDRAWN').length });
  const changes = () => state.contextChanged ? [{ kind: 'EVIDENCE_STATUS_CHANGED', subjectId: 'EVD-00000000000000A1', previous: 'SUBMITTED', current: 'WITHDRAWN' }] : [];
  const ctxStatus = () => !state.review || state.review.status === 'DRAFT' ? 'NOT_CAPTURED' : state.contextChanged ? 'CHANGED' : 'CURRENT';
  const saved = (event: Rec, extra: Rec = {}) => res(201, { review: state.review, event, replayed: false, governanceBoundary: BOUNDARY, provenance: {}, ...extra });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = url.replace(/^.*\/api/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const base = `/registry/systems/${SYS}/governance-reviews`;
    if (path === base && method === 'GET') return res(200, { systemId: SYS, system: { id: SYS, name: SYSTEM.name, owner: SYSTEM.owner, lifecycleStage: opts.retired ? 'RETIRED' : 'PRODUCTION' }, systemRevision: 1, currentContext: ctx(), contextFingerprint: FP, contextAvailable: true,
      records: state.review ? [{ ...state.review, contextStatus: ctxStatus(), contextChangeCount: changes().length && ctxStatus() === 'CHANGED' ? 1 : 0, baselineAssessment: state.baselines.at(-1)?.context.assessment ?? null, findingCounts: counts() }] : [],
      total: state.review ? 1 : 0, activeReviewId: state.review && !['REVIEW_COMPLETED', 'CLOSED_WITHOUT_ENDORSEMENT'].includes(state.review.status) ? state.review.reviewId : null, governanceBoundary: BOUNDARY, provenance: { limitations: 'x' }, integrity: { unreadableRecords: 0 } });
    if (path === base && method === 'POST') {
      calls.posts.push(body);
      state.review = { reviewId: 'GRV-00000000000000A1', systemId: SYS, title: body.title, reviewType: body.reviewType, purpose: body.purpose, justification: body.justification, status: 'DRAFT', outcome: null, outcomeRationale: null, requestedAt: AT, submittedAt: null, completedAt: null, updatedAt: AT, revision: 1, originalBaselineId: null, currentBaselineId: null, requestedBy: null, actorVerification: 'unverified' };
      return saved(ev({ eventType: 'CREATED', newStatus: 'DRAFT' }));
    }
    const r = state.review!;
    if (path === `${base}/${r?.reviewId}/history`) {
      const cur = state.baselines.find(b => b.baselineId === r.currentBaselineId) ?? null;
      const orig = state.baselines.find(b => b.baselineId === r.originalBaselineId) ?? null;
      return res(200, { systemId: SYS, system: { id: SYS, name: SYSTEM.name, owner: SYSTEM.owner, lifecycleStage: 'PRODUCTION' }, systemRevision: 1, review: r, contextStatus: ctxStatus(), contextChanges: ctxStatus() === 'CHANGED' ? changes() : [], currentContext: ctx(), contextFingerprint: FP,
        originalBaseline: orig, currentBaseline: cur, baselineCount: state.baselines.length, findings: state.findings, findingCounts: counts(), events: state.events, page: { limit: 20, returned: state.events.length, total: state.events.length }, governanceBoundary: BOUNDARY, provenance: { limitations: 'x' }, integrity: { unreadableRecords: 0 } });
    }
    if (path === `${base}/${r?.reviewId}` && method === 'PATCH') {
      calls.patches.push(body);
      if (state.staleOnce) { state.staleOnce = false; return res(409, { error: 'This governance review was changed after you opened it. Review the latest details before trying again.', code: 'GOVERNANCE_REVIEW_STALE_REVISION' }); }
      if (body.expectedRevision !== r.revision) return res(409, { error: 'stale', code: 'GOVERNANCE_REVIEW_STALE_REVISION' });
      const prev = r.status;
      const next: Rec = { SUBMIT: 'SUBMITTED', START_REVIEW: 'IN_REVIEW', REQUEST_CHANGES: 'CHANGES_REQUESTED', RESUME_REVIEW: 'IN_REVIEW', REFRESH_CONTEXT: prev, COMPLETE_REVIEW: 'REVIEW_COMPLETED', CLOSE_WITHOUT_ENDORSEMENT: 'CLOSED_WITHOUT_ENDORSEMENT' };
      if ((body.action === 'COMPLETE_REVIEW' || body.action === 'CLOSE_WITHOUT_ENDORSEMENT') && state.contextChanged) return res(409, { error: 'Governance context changed since the review baseline.', code: 'GOVERNANCE_REVIEW_CONTEXT_REFRESH_REQUIRED' });
      let baselineId = null;
      if (body.action === 'SUBMIT' || body.action === 'REFRESH_CONTEXT') {
        const b = { baselineId: id('GRB'), reviewId: r.reviewId, systemId: SYS, capturedAt: AT, captureReason: body.action === 'SUBMIT' ? 'SUBMISSION' : 'REFRESH', context: ctx(), contextFingerprint: FP };
        state.baselines.push(b); baselineId = b.baselineId;
        if (body.action === 'SUBMIT') Object.assign(r, { submittedAt: AT, originalBaselineId: b.baselineId });
        r.currentBaselineId = b.baselineId; state.contextChanged = false;
      }
      if (body.outcome) Object.assign(r, { outcome: body.outcome, outcomeRationale: body.reason, completedAt: AT });
      Object.assign(r, { status: next[body.action], revision: r.revision + 1 });
      return saved(ev({ eventType: { SUBMIT: 'SUBMITTED', START_REVIEW: 'REVIEW_STARTED', REQUEST_CHANGES: 'CHANGES_REQUESTED', RESUME_REVIEW: 'REVIEW_RESUMED', REFRESH_CONTEXT: 'CONTEXT_REFRESHED', COMPLETE_REVIEW: 'REVIEW_COMPLETED', CLOSE_WITHOUT_ENDORSEMENT: 'CLOSED_WITHOUT_ENDORSEMENT' }[body.action as string], previousStatus: prev, newStatus: r.status, outcome: body.outcome ?? null, reason: body.reason ?? null, baselineId: baselineId ?? (body.outcome ? r.currentBaselineId : null) }));
    }
    if (path === `${base}/${r?.reviewId}/findings` && method === 'POST') {
      calls.posts.push(body);
      const f = { findingId: id('GRF'), reviewId: r.reviewId, systemId: SYS, category: body.category, priority: body.priority, description: body.description, followUpAction: body.followUpAction, responsibleParty: body.responsibleParty, status: 'OPEN', statusReason: null, recordedAt: AT, updatedAt: AT, recordedBy: null, actorVerification: 'unverified' };
      state.findings.push(f); r.revision++;
      return saved(ev({ eventType: 'FINDING_RECORDED', newStatus: 'OPEN', findingId: f.findingId }), { finding: f });
    }
    const fm = new RegExp(`^${base}/${r?.reviewId}/findings/([^/]+)$`).exec(path);
    if (fm && method === 'PATCH') {
      const f = state.findings.find(x => x.findingId === fm[1])!;
      const prev = f.status; Object.assign(f, { status: body.status, statusReason: body.reason }); r.revision++;
      return saved(ev({ eventType: 'FINDING_UPDATED', previousStatus: prev, newStatus: body.status, reason: body.reason, findingId: f.findingId }), { finding: f });
    }
    return res(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { state, calls, fetchMock };
}
const badge = (v: string) => <span data-testid="badge">{v}</span>;
const renderSection = () => render(<RegisteredSystemReviews record={SYSTEM} badge={badge} contextKey="k"/>);
const section = () => screen.getByRole('region', { name: /^Governance review$/ });

async function createDraft(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Create Review' }));
  await user.type(screen.getByLabelText(/Review title/), 'Initial governance review');
  await user.selectOptions(screen.getByLabelText(/Review type/), 'INITIAL_GOVERNANCE_REVIEW');
  await user.type(screen.getByLabelText(/Review purpose/), 'Review recorded risk, controls and evidence');
  await user.type(screen.getByLabelText(/Justification/), 'First review after registration');
  await user.click(screen.getByRole('button', { name: 'Create draft review' }));
  await screen.findByRole('heading', { name: 'Initial governance review', level: 4 });
}
async function doAction(user: ReturnType<typeof userEvent.setup>, label: string, reason?: string, outcome?: string) {
  await user.click(await screen.findByRole('button', { name: label }));
  if (outcome) await user.selectOptions(screen.getByLabelText(/Review outcome/), outcome);
  if (reason) await user.type(screen.getByLabelText(/^(Reason|Decision rationale)/), reason);
  const form = screen.getByRole('form', { name: label });
  await user.click(within(form).getByRole('button', { name: label }));
}

describe('Governance review section', () => {
  it('validates the create form, resolves context from records and shows Formal Approval — Unavailable', async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    renderSection();
    expect(await within(section()).findByText('Formal Approval — Unavailable')).toBeInTheDocument();
    expect(await screen.findByText(/No governance reviews have been recorded/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create Review' }));
    expect(screen.getByRole('heading', { name: 'Create governance review' })).toHaveFocus();
    // Context to be referenced comes from stored records; no id fields to type.
    const preview = screen.getByRole('group', { name: 'Governance context to be referenced' });
    expect(within(preview).getByText('REVIEW_REQUIRED')).toBeInTheDocument();
    expect(screen.queryByLabelText(/assessment.*id/i)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Create draft review' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Review title: Review title is required.');
    expect(alert).toHaveTextContent('Review type: Select a review type.');
    expect(api.calls.posts).toHaveLength(0);
    expect(screen.getByLabelText(/Review title/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('runs the full workflow: submit, start, finding, request changes, resume, non-authorizing outcome and history', { timeout: 45000 }, async () => {  // QUICKWIN-16: ~17 s alone; 20 s was exceeded under full-suite parallel load (assertions unchanged)
    const api = fakeApi();
    const user = userEvent.setup();
    renderSection();
    await createDraft(user);
    expect(api.calls.posts[0]).not.toHaveProperty('status');
    expect(screen.getByText(/Findings can be recorded once the review is In Review/)).toBeInTheDocument();
    await doAction(user, 'Submit Review');
    await waitFor(() => expect(api.state.review!.status).toBe('SUBMITTED'));
    expect(api.calls.patches[0]).toMatchObject({ action: 'SUBMIT', expectedRevision: 1, expectedContextFingerprint: FP });
    expect(await screen.findByRole('group', { name: 'Recorded review baseline' })).toBeInTheDocument();
    await doAction(user, 'Start Review');
    await waitFor(() => expect(api.state.review!.status).toBe('IN_REVIEW'));
    // Finding validation, then a valid finding.
    await user.click(await screen.findByRole('button', { name: 'Record finding' }));
    const ff = screen.getByRole('form', { name: 'Record finding' });
    await user.click(within(ff).getByRole('button', { name: 'Record finding' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Category: Select a finding category.');
    await user.selectOptions(screen.getByLabelText(/^Category/), 'EVIDENCE_GAP');
    await user.selectOptions(screen.getByLabelText(/^Priority/), 'HIGH');
    await user.type(screen.getByLabelText(/Finding description/), 'Oversight sign-off log is missing');
    await user.type(screen.getByLabelText(/Required follow-up action/), 'Provide the sign-off log');
    await user.click(within(screen.getByRole('form', { name: 'Record finding' })).getByRole('button', { name: 'Record finding' }));
    expect(await screen.findByText('Oversight sign-off log is missing')).toBeInTheDocument();
    // Request Changes requires a reason.
    await user.click(screen.getByRole('button', { name: 'Request Changes' }));
    await user.click(within(screen.getByRole('form', { name: 'Request Changes' })).getByRole('button', { name: 'Request Changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Reason is required');
    await user.type(screen.getByLabelText(/^Reason/), 'Please provide the sign-off log');
    await user.click(within(screen.getByRole('form', { name: 'Request Changes' })).getByRole('button', { name: 'Request Changes' }));
    await waitFor(() => expect(api.state.review!.status).toBe('CHANGES_REQUESTED'));
    // Declare remediation (unverified) on the finding, then resume.
    await user.click(await screen.findByRole('button', { name: /Change status of finding/ }));
    await user.selectOptions(screen.getByLabelText(/New status/), 'REMEDIATION_DECLARED');
    await user.type(screen.getByLabelText(/^Reason/), 'Owner states the log was added');
    await user.click(screen.getByRole('button', { name: 'Save finding status' }));
    expect(await screen.findByText('Remediation declared (unverified)', { selector: '.gr-pill' })).toBeInTheDocument();
    await doAction(user, 'Resume Review', 'Remediation declared by the owner');
    await waitFor(() => expect(api.state.review!.status).toBe('IN_REVIEW'));
    // Outcome options are non-authorizing only.
    await user.click(await screen.findByRole('button', { name: 'Record Review Outcome' }));
    const options = within(screen.getByLabelText(/Review outcome/)).getAllByRole('option').map(o => o.textContent);
    expect(options).toEqual(['Select an outcome…', 'Further Review Required', 'Changes Required', 'Review Completed — No Authorization Conferred']);
    expect(options.join(' ')).not.toMatch(/Approve|Authorized/);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await doAction(user, 'Record Review Outcome', 'Findings documented; remediation declared only', 'REVIEW_COMPLETED_NO_AUTHORIZATION');
    await waitFor(() => expect(api.state.review!.status).toBe('REVIEW_COMPLETED'));
    expect(await screen.findByText(/This review is final/)).toBeInTheDocument();
    expect(screen.getAllByText('Review Completed — No Authorization Conferred').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Formal Approval — Unavailable' })).toBeDisabled();
    // History lists every transition with reasons; actor limitation shown.
    const history = screen.getByRole('table', { name: /History of governance review/ });
    for (const label of ['Outcome recorded', 'Review resumed', 'Finding status changed', 'Changes requested', 'Finding recorded', 'Review started', 'Submitted (baseline captured)', 'Draft created']) expect(within(history).getByText(label)).toBeInTheDocument();
    expect(within(history).getByText('Please provide the sign-off log')).toBeInTheDocument();
    expect(screen.getByText(/no verified identity, so no reviewer or requester is recorded/)).toBeInTheDocument();
    // Back to the list: the review is listed as completed.
    await user.click(screen.getByRole('button', { name: '← Back to Governance Reviews' }));
    expect(await screen.findByRole('button', { name: /Open review GRV-00000000000000A1/ })).toBeInTheDocument();
  });

  it('flags Governance Context Changed, blocks outcomes until an explicit refresh, and keeps BLOCKED prominent', { timeout: 20000 }, async () => {
    const api = fakeApi({ decision: 'BLOCKED' });
    const user = userEvent.setup();
    renderSection();
    await createDraft(user);
    await doAction(user, 'Submit Review');
    await waitFor(() => expect(api.state.review!.status).toBe('SUBMITTED'));
    await doAction(user, 'Start Review');
    await waitFor(() => expect(api.state.review!.status).toBe('IN_REVIEW'));
    expect(await screen.findByText(/The recorded risk decision is Blocked. This review cannot override the risk engine/)).toBeInTheDocument();
    api.state.contextChanged = true;
    await user.click(screen.getByRole('button', { name: 'Reload review context' }));
    const changed = await screen.findByRole('alert');
    expect(changed).toHaveTextContent('Governance Context Changed — Review Required');
    expect(changed).toHaveTextContent('Evidence status changed EVD-00000000000000A1: SUBMITTED → WITHDRAWN');
    expect(screen.getByRole('button', { name: 'Record Review Outcome' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Close Without Endorsement' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Refresh Review Context' }));
    await user.type(screen.getByLabelText(/^Reason/), 'Reviewed the evidence withdrawal');
    await user.click(within(screen.getByRole('form', { name: 'Refresh Review Context' })).getByRole('button', { name: 'Refresh Review Context' }));
    await waitFor(() => expect(api.state.baselines).toHaveLength(2));
    expect(await screen.findByText(/Context current: the stored assessment/)).toBeInTheDocument();
    expect(screen.getByText(/Original submission baseline GRB-/)).toBeInTheDocument();
    await doAction(user, 'Close Without Endorsement', 'Decision is Blocked; not endorsed');
    await waitFor(() => expect(api.state.review!.status).toBe('CLOSED_WITHOUT_ENDORSEMENT'));
    expect(api.calls.patches.at(-1)).toMatchObject({ action: 'CLOSE_WITHOUT_ENDORSEMENT', outcome: 'NOT_ENDORSED' });
    expect(screen.getAllByText('Blocked').length).toBeGreaterThan(0);
  });

  it('shows a conflict message on a stale revision and reloads the review', async () => {
    const api = fakeApi({ staleOnce: true });
    const user = userEvent.setup();
    renderSection();
    await createDraft(user);
    await doAction(user, 'Submit Review');
    expect(await screen.findByRole('alert')).toHaveTextContent('This governance review was changed after you opened it');
    expect(api.state.review!.status).toBe('DRAFT');
    expect(api.fetchMock.mock.calls.filter(c => String(c[0]).endsWith('/history')).length).toBeGreaterThan(1);
  });

  it('flags a missing risk assessment and keeps retired systems read-only', async () => {
    fakeApi({ decision: null, retired: true });
    renderSection();
    expect(await screen.findByText(/Retired systems are read-only/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create Review' })).toBeNull();
    expect(screen.getByText(/No risk assessment is recorded either/)).toBeInTheDocument();
  });
});

describe('Monitoring governance review panel', () => {
  it('shows factual counts with no approval wording and opens the system', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(200, { statuses: [{ systemId: SYS, total: 2, draft: 0, submitted: 0, inReview: 1, changesRequested: 0, completed: 1, closedWithoutEndorsement: 0, contextChanged: 1, contextUnknown: 0, openFindings: 2, activeReviewId: 'GRV-00000000000000A1' }],
      systemsWithoutReviews: 3, registeredSystems: 4, contextAvailable: true, governanceBoundary: BOUNDARY, provenance: {}, integrity: { unreadableRecords: 0 } })));
    const open = vi.fn();
    const user = userEvent.setup();
    render(<GovernanceReviewSummary refreshToken={1} registeredName={id => id === SYS ? SYSTEM.name : null} onOpenRegistered={open}/>);
    const counts = await screen.findByRole('group', { name: 'Governance review counts' });
    expect(counts).toHaveTextContent('1 Open reviews');
    expect(counts).toHaveTextContent('1 Context changed');
    expect(counts).toHaveTextContent('3 Systems without reviews');
    expect(counts.textContent).not.toMatch(/Approved|Compliant|Verified/);
    await user.click(screen.getByRole('button', { name: `View governance reviews of ${SYSTEM.name} (${SYS})` }));
    expect(open).toHaveBeenCalledWith(SYS, 'mon-gr-AIS-00000000AAAA');
  });

  it('reports an unavailable summary without inventing counts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(503, { error: 'Governance review storage is unavailable. Nothing was changed.' })));
    render(<GovernanceReviewSummary refreshToken={1}/>);
    expect(await screen.findByText(/Governance review summaries are unavailable/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Governance review counts' })).toBeNull();
  });
});
