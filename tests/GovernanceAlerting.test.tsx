import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';
import RegisteredSystemAlerts from '../src/RegisteredSystemAlerts.tsx';

// QUICKWIN-16 — Governance Alerting UI: summary indicators, alert register and filters, details with the
// rule, source record and history, navigation to the source, acknowledgment that never claims remediation
// ("Acknowledged locally — actor identity not verified"), honest Evaluate Now outcomes (complete, partial,
// failed), empty states that never imply compliance, and the registered-system summary.

const SYS = 'AIS-00000000AAAA';
const AT = '2026-12-01T10:00:00.000Z';
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed fake API records in this test only
type Rec = Record<string, any>;
const RULES = [
  { ruleId: 'GMR-RISK-001', version: 1, name: 'Blocked risk assessment', category: 'RISK_ASSESSMENT', sourceType: 'RISK_ASSESSMENT', severity: 'CRITICAL', correlation: 'SYSTEM', coverage: 'RECORDED_CONDITION', description: 'Latest decision BLOCKED.', triggerCondition: 'Latest stored registered-system assessment decision = BLOCKED.', clearCondition: 'A newer assessment is not BLOCKED.' },
  { ruleId: 'GMR-CTRL-001', version: 1, name: 'Control mapping assessment context outdated', category: 'CONTROL_MAPPING', sourceType: 'CONTROL_MAPPING', severity: 'WARNING', correlation: 'SOURCE_RECORD', coverage: 'RECORDED_CONDITION', description: 'Older assessment.', triggerCondition: 'Mapping context OLDER_ASSESSMENT.', clearCondition: 'Mapping updated.' },
];
const run = (over: Rec = {}) => ({ runId: 'GER-0000000000000009', rulesetVersion: '2026.12-qw16.1', trigger: 'MANUAL', startedAt: AT, completedAt: AT, outcome: 'COMPLETED', systemsEvaluated: 1, recordsEvaluated: 4,
  ruleResults: [{ ruleId: 'GMR-RISK-001', ruleVersion: 1, status: 'EVALUATED', triggered: 1 }], newAlerts: 0, recurredAlerts: 0, sourceChanges: 0, existingActive: 2, clearedAlerts: 0, unavailableAlerts: 0, errors: [], repeatCount: 1, lastRepeatedAt: null, ...over });
function mk(id: string, ruleId: string, severity: string, section: string, over: Rec = {}) {
  return { alertId: id, systemId: SYS, ruleId, ruleVersion: 1, ruleName: RULES.find(r => r.ruleId === ruleId)?.name ?? ruleId, severity, category: ruleId === 'GMR-RISK-001' ? 'RISK_ASSESSMENT' : 'CONTROL_MAPPING', sourceType: ruleId === 'GMR-RISK-001' ? 'RISK_ASSESSMENT' : 'CONTROL_MAPPING',
    sourceRecordId: ruleId === 'GMR-RISK-001' ? 'gae_00000000-0000-4000-8000-000000000001' : 'CMP-00000000000000A1', sourceRevision: 'r1', title: ruleId === 'GMR-RISK-001' ? 'Latest risk assessment of Payments Fraud Scorer is BLOCKED' : 'Control mapping GC-HUM-01 requires review against the latest assessment',
    description: 'Assessment recorded the decision BLOCKED. Monitoring does not change this decision.', context: ruleId === 'GMR-RISK-001' ? { assessmentEventId: 'gae_00000000-0000-4000-8000-000000000001', decision: 'BLOCKED', policyVersion: 'demo-v1' } : { mappingId: 'CMP-00000000000000A1', controlId: 'GC-HUM-01', linkedAssessment: null, latestAssessment: { eventId: 'gae_2', decision: 'BLOCKED' } },
    conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null, acknowledgmentNote: null, acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT',
    firstDetectedAt: AT, occurrence: 1, occurrenceDetectedAt: AT, lastEvaluatedAt: AT, lastEvaluationId: 'GER-0000000000000001', clearedAt: null, clearReason: null, updatedAt: AT, revision: 1, status: 'OPEN',
    sourceLink: { systemId: SYS, section, recordType: 'x', recordId: 'y' }, ...over };
}
function fakeApi(opts: { empty?: boolean; noRuns?: boolean; evaluate?: 'ok' | 'partial' | 'fail'; staleAck?: boolean } = {}) {
  const state = { alerts: opts.empty ? [] as Rec[] : [mk('GAL-0000000000000001', 'GMR-RISK-001', 'CRITICAL', 'assessment'), mk('GAL-0000000000000002', 'GMR-CTRL-001', 'WARNING', 'controls')], events: new Map<string, Rec[]>(), runs: opts.noRuns ? [] as Rec[] : [run({ runId: 'GER-0000000000000001' })] };
  for (const a of state.alerts) state.events.set(a.alertId, [{ eventId: 'GAH-' + a.alertId.slice(4), alertId: a.alertId, systemId: SYS, eventType: 'DETECTED', previousStatus: null, newStatus: 'OPEN', sourceRevision: 'r1', evaluationId: 'GER-0000000000000001', note: null, recordedAt: AT, resultingRevision: 1, recordedBy: null, actorVerification: 'unverified' }]);
  const calls = { lists: [] as string[], acks: [] as Rec[], evaluations: 0 };
  const counts = (xs: Rec[]) => { const act = xs.filter(a => a.conditionState === 'ACTIVE'); return { total: xs.length, active: act.length, open: act.filter(a => a.status === 'OPEN').length, acknowledged: act.filter(a => a.status === 'ACKNOWLEDGED').length, cleared: xs.length - act.length, critical: act.filter(a => a.severity === 'CRITICAL').length, high: act.filter(a => a.severity === 'HIGH').length, warning: act.filter(a => a.severity === 'WARNING').length, info: act.filter(a => a.severity === 'INFO').length, sourceUnavailable: 0 }; };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const u = new URL(url, 'http://x');
    const path = u.pathname.replace(/^\/api/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (path === '/governance/monitoring/rules') return res(200, { rulesetId: 'X', rulesetVersion: '2026.12-qw16.1', rules: RULES, total: RULES.length, boundary: {} });
    if (path === '/governance/monitoring/evaluations/latest') return res(200, { latest: state.runs[0] ?? null, latestCompleted: state.runs.find(r => r.outcome === 'COMPLETED') ?? null, recent: state.runs, totalRuns: state.runs.length, health: state.runs[0] ? (state.runs[0].outcome === 'COMPLETED' ? 'COMPLETE' : 'PARTIAL') : 'NOT_EVALUATED', running: false, lastFailure: null, schedule: { mode: 'PERIODIC', intervalSeconds: 300, nextRunAt: AT, active: true, reason: null } });
    if (path === '/governance/monitoring/evaluations' && method === 'POST') {
      calls.evaluations++;
      if (opts.evaluate === 'fail') return res(503, { error: 'Governance monitoring evaluation failed: the stored governance records could not be read.', code: 'GOVERNANCE_MONITORING_EVALUATION_FAILED', failure: { at: AT, message: 'x' } });
      const r = opts.evaluate === 'partial' ? run({ runId: 'GER-0000000000000010', outcome: 'PARTIAL', errors: ['Risk assessment history could not be read; assessment-dependent rules were not evaluated and their alerts were not cleared.'], unavailableAlerts: 1 }) : run({ runId: 'GER-0000000000000010' });
      state.runs.unshift(r);
      return res(201, { run: r, coalesced: false });
    }
    if (path === '/governance/alerts') {
      calls.lists.push(u.search);
      const sev = u.searchParams.get('severity'), st = u.searchParams.get('status'), rule = u.searchParams.get('ruleId');
      const xs = state.alerts.filter(a => (!sev || a.severity === sev) && (!rule || a.ruleId === rule) && (!st || (st === 'ACTIVE' ? a.conditionState === 'ACTIVE' : a.status === st)));
      return res(200, { alerts: xs, total: xs.length, counts: counts(state.alerts), boundary: {}, integrity: { unreadableRecords: 0 } });
    }
    const m = /^\/governance\/alerts\/(GAL-[0-9A-F]{16})(?:\/(history|acknowledgments))?$/.exec(path);
    if (m) {
      const a = state.alerts.find(x => x.alertId === m[1])!;
      if (m[2] === 'acknowledgments') {
        calls.acks.push(body);
        if (opts.staleAck) return res(409, { error: 'This alert changed after you opened it (for example a newer evaluation). Review the latest details before trying again.', code: 'GOVERNANCE_ALERT_STALE_REVISION' });
        Object.assign(a, { acknowledgment: 'ACKNOWLEDGED', acknowledgedAt: AT, acknowledgmentNote: body.note.trim(), status: 'ACKNOWLEDGED', revision: a.revision + 1 });
        const ev = { eventId: 'GAH-00000000000000F1', alertId: a.alertId, systemId: SYS, eventType: 'ACKNOWLEDGED', previousStatus: 'OPEN', newStatus: 'ACKNOWLEDGED', sourceRevision: 'r1', evaluationId: null, note: a.acknowledgmentNote, recordedAt: AT, resultingRevision: a.revision, recordedBy: null, actorVerification: 'unverified' };
        state.events.get(a.alertId)!.unshift(ev);
        return res(201, { alert: a, event: ev, replayed: false });
      }
      const events = state.events.get(a.alertId)!;
      return res(200, { alert: a, rule: RULES.find(r => r.ruleId === a.ruleId), events, page: { limit: 20, returned: events.length, total: events.length } });
    }
    if (path === `/registry/systems/${SYS}/governance-alerts`) return res(200, { systemId: SYS, alerts: state.alerts, counts: counts(state.alerts) });
    return res(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { state, calls };
}
const regName = (id: string) => (id === SYS ? 'Payments Fraud Scorer' : null);
const panel = () => screen.getByRole('region', { name: 'Governance alerts' });

describe('Governance alerts in Monitoring', () => {
  it('shows factual summary indicators, the alert register and filters by severity', async () => {
    const { calls } = fakeApi();
    const user = userEvent.setup();
    render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    const table = await screen.findByRole('table', { name: /Governance alert register/ });
    const summary = within(panel()).getByRole('group', { name: 'Governance alert summary' });
    expect(summary).toHaveTextContent(/2\s*Active alerts/);
    expect(summary).toHaveTextContent(/1\s*Critical/);
    expect(summary).toHaveTextContent(/Complete\s*Evaluation health/);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('Latest risk assessment of Payments Fraud Scorer is BLOCKED')).toBeInTheDocument();
    expect(within(table).getAllByText('Payments Fraud Scorer')).toHaveLength(2);
    expect(within(table).getByText(/^Critical/)).toHaveTextContent('Critical severity (monitoring rule setting)');
    expect(screen.getByText(/not a risk tier, regulatory classification or compliance determination/)).toBeInTheDocument();
    expect(calls.lists[0]).toContain('status=ACTIVE');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter alerts by severity' }), 'WARNING');
    await waitFor(() => expect(within(screen.getByRole('table', { name: /Governance alert register/ })).getAllByRole('row')).toHaveLength(2));
    expect(calls.lists.at(-1)).toContain('severity=WARNING');
    expect(screen.queryByText('Latest risk assessment of Payments Fraud Scorer is BLOCKED')).not.toBeInTheDocument();
  });

  it('opens details with rule, source record and history; navigates to the source section; acknowledges without claiming remediation', async () => {
    const { calls } = fakeApi();
    const user = userEvent.setup();
    const open = vi.fn();
    render(<GovernanceAlerting refreshToken={1} registeredName={regName} onOpenSource={open}/>);
    await user.click(await screen.findByRole('button', { name: /View details of alert GAL-0000000000000001/ }));
    const heading = await screen.findByRole('heading', { name: 'Latest risk assessment of Payments Fraud Scorer is BLOCKED' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByText('Latest stored registered-system assessment decision = BLOCKED.')).toBeInTheDocument();
    expect(screen.getByText('gae_00000000-0000-4000-8000-000000000001', { selector: 'code' })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: /History of alert GAL-0000000000000001/ })).getByText('Condition detected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open risk assessment of Payments Fraud Scorer →' }));
    expect(open).toHaveBeenCalledWith(SYS, 'assessment', 'ga-open-GAL-0000000000000001');

    await user.click(screen.getByRole('button', { name: 'Acknowledge alert' }));
    expect(await screen.findByText(/at least 10 characters/)).toBeInTheDocument();
    expect(calls.acks).toHaveLength(0);
    await user.type(screen.getByLabelText(/Acknowledgment note/), 'Escalated to the payments model owner');
    await user.click(screen.getByRole('button', { name: 'Acknowledge alert' }));
    expect(await screen.findByText(/Acknowledgment recorded\. Acknowledged locally — actor identity not verified\. The underlying condition is still present/)).toBeInTheDocument();
    expect(Object.keys(calls.acks[0]).sort()).toEqual(['expectedRevision', 'note', 'submissionKey']);
    expect(calls.acks[0].expectedRevision).toBe(1);
    await waitFor(() => expect(screen.getAllByText('Acknowledged — condition still present').length).toBeGreaterThan(0));
    expect(screen.queryByText('Cleared by evaluation', { selector: '.ga-status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Acknowledge alert' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: /History of alert GAL-0000000000000001/ })).getByText('Acknowledged locally')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close details' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /View details of alert GAL-0000000000000001/ })).toHaveFocus());
  });

  it('reports a stale acknowledgment conflict instead of a success', async () => {
    fakeApi({ staleAck: true });
    const user = userEvent.setup();
    render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    await user.click(await screen.findByRole('button', { name: /View details of alert GAL-0000000000000001/ }));
    await user.type(await screen.findByLabelText(/Acknowledgment note/), 'Escalated to the payments model owner');
    await user.click(screen.getByRole('button', { name: 'Acknowledge alert' }));
    expect(await screen.findByText(/changed after you opened it/)).toBeInTheDocument();
    expect(screen.queryByText(/Acknowledgment recorded/)).not.toBeInTheDocument();
  });

  it('Evaluate Now reports completed, partial and failed evaluations honestly', async () => {
    fakeApi({ evaluate: 'ok' });
    const user = userEvent.setup();
    const { unmount } = render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    await user.click(await screen.findByRole('button', { name: '⟳ Evaluate Now' }));
    expect(await screen.findByText(/✓ Evaluation completed/)).toBeInTheDocument();
    expect(screen.getByText(/1 registered system\(s\), 4 record\(s\) evaluated · 0 new · 0 recurred · 2 still active · 0 cleared/)).toBeInTheDocument();
    unmount();
    fakeApi({ evaluate: 'partial' });
    const p = render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    await user.click(await screen.findByRole('button', { name: '⟳ Evaluate Now' }));
    expect(await screen.findByText(/Evaluation partially completed — some sources were unavailable/)).toBeInTheDocument();
    expect(screen.getAllByText(/Risk assessment history could not be read/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/✓ Evaluation completed/)).not.toBeInTheDocument();
    p.unmount();
    fakeApi({ evaluate: 'fail' });
    render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    await user.click(await screen.findByRole('button', { name: '⟳ Evaluate Now' }));
    expect(await screen.findByText(/Evaluation failed: Governance monitoring evaluation failed/)).toBeInTheDocument();
    expect(screen.queryByText(/Evaluation completed/)).not.toBeInTheDocument();
  });

  it('empty states never imply compliance; unavailable alerts are not replaced by invented ones', async () => {
    fakeApi({ empty: true, noRuns: true });
    const { unmount } = render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    expect(await screen.findByText(/No evaluation has been recorded yet/)).toBeInTheDocument();
    expect(within(panel()).getByRole('group', { name: 'Governance alert summary' })).toHaveTextContent(/Not yet evaluated\s*Evaluation health/);
    unmount();
    fakeApi({ empty: true });
    const r = render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    expect(await screen.findByText(/not that the systems are compliant or risk-free/)).toBeInTheDocument();
    r.unmount();
    vi.stubGlobal('fetch', vi.fn(async () => res(503, { error: 'Governance alert storage is unavailable. Nothing was changed.', code: 'GOVERNANCE_ALERT_UNAVAILABLE' })));
    render(<GovernanceAlerting refreshToken={1} registeredName={regName}/>);
    expect(await screen.findByText(/Governance alert storage is unavailable\. Nothing was changed\. No alerts are shown because none could be read\./)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: /Governance alert register/ })).not.toBeInTheDocument();
  });

  it('registered-system summary lists active alerts and links to Monitoring', async () => {
    fakeApi();
    const user = userEvent.setup();
    const go = vi.fn();
    render(<RegisteredSystemAlerts systemId={SYS} refreshKey="k" onOpenMonitoring={go}/>);
    const section = await screen.findByRole('region', { name: 'Governance alerts' });
    expect(await within(section).findByText('Latest risk assessment of Payments Fraud Scorer is BLOCKED')).toBeInTheDocument();
    expect(within(section).getByText(/2/, { selector: 'b' })).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: /View this system’s alerts in Monitoring/ }));
    expect(go).toHaveBeenCalledWith(SYS);
  });
});
