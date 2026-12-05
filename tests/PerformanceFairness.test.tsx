import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegisteredSystemPerformance from '../src/RegisteredSystemPerformance.tsx';
import GovernanceAlerting from '../src/GovernanceAlerting.tsx';

// QUICKWIN-18 — Model Performance & Fairness UI: configuration form with explicit mappings, labels and groups
// (thresholds described as internal settings), reference upload with label / group coverage preview, window
// submission, performance dashboard (confusion matrix, metric cards, reference/current comparison), fairness
// dashboard (group sizes, per-group matrices, grouped rate chart with table view, disparities, insufficient
// support), explainable drilldown, server errors surfaced, alert-driven focus, and performance / fairness alerts
// in the existing Governance Alerting register. Never "fair", "bias free", "compliant", "approved" or "safe".

const SYS = 'AIS-00000000AAAA';
const AT = '2026-11-08T01:00:00.000Z';
const SHA = 'd'.repeat(64);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed fake API records in this test only
type Rec = Record<string, any>;
const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const record = { schemaVersion: 1, id: SYS, name: 'Loan Pre-Approval', purpose: 'p', owner: 'o', systemType: 'ML', domain: 'Lending', lifecycleStage: 'PRODUCTION', description: null, registeredAt: AT, source: 'local-registration', registeredBy: null, actorVerification: 'unverified' } as const;
const identity = { recordedBy: null, actorVerification: 'unverified', identityStatus: 'NOT_RECORDED_UNVERIFIED' };
const BANNED = /bias[- ]free|certified fair|legally compliant|model approved|safe for production|\bhealthy\b/i;
const m = (metricId: string, value: number | null, num: number | null, den: number | null, over: Rec = {}): Rec => ({ metricId, metricVersion: 'BINARY-CONFUSION-v1', status: value === null ? 'NOT_EVALUABLE' : 'EVALUATED', value, numerator: num, denominator: den, unit: 'proportion', reason: value === null ? 'zero denominator' : null, ...over });
const refMetrics = [m('ACCURACY', 0.8, 160, 200), m('PRECISION', 0.8, 80, 100), m('RECALL', 0.8, 80, 100), m('SPECIFICITY', 0.8, 80, 100), m('FALSE_POSITIVE_RATE', 0.2, 20, 100), m('F1', 0.8, 160, 200), m('BALANCED_ACCURACY', 0.8, null, null), m('SELECTION_RATE', 0.5, 100, 200)];
const rate = (num: number, den: number, required: number, ok = den >= required) => ({ status: ok ? 'EVALUATED' : 'INSUFFICIENT_DATA', value: ok ? Math.round((num / den) * 1e12) / 1e12 : null, numerator: num, denominator: den, required, reason: ok ? null : `Group has ${den}; at least ${required} are required by the configured internal minimum support.` });
const group = (g: string, isRef: boolean, c: { tp: number; fn: number; fp: number; tn: number }) => {
  const n = c.tp + c.fn + c.fp + c.tn;
  return { groupField: 'customer_segment', group: g, isReference: isRef, observations: n, confusion: { tp: c.tp, tn: c.tn, fp: c.fp, fn: c.fn }, actualPositive: c.tp + c.fn, actualNegative: c.tn + c.fp, predictedPositive: c.tp + c.fp, predictedNegative: c.tn + c.fn,
    rates: { SELECTION_RATE: rate(c.tp + c.fp, n, 30), TRUE_POSITIVE_RATE: rate(c.tp, c.tp + c.fn, 20), FALSE_POSITIVE_RATE: rate(c.fp, c.fp + c.tn, 20) } };
};
const fairFinding = (id: string, metricId: string, g: string, value: number | null, cur: number | null, ref: number | null, over: Rec = {}): Rec => ({ evaluationId: id, windowId: id.replace('PME', 'PMW'), configurationRevision: 1, referenceId: 'PMR-0000000000000001',
  checkType: 'FAIRNESS_DISPARITY', checkKey: `${metricId}:${g}`, metricId, metricVersion: 'GROUP-DISPARITY-ABS-v1', comparison: 'ABSOLUTE_DIFFERENCE', groupValue: g, referenceGroup: 'Segment_A', value, currentValue: cur, referenceValue: ref, threshold: 0.1, thresholdUpper: null,
  outcome: value === null ? 'INSUFFICIENT_DATA' : value > 0.1 ? 'THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH', reason: value === null ? 'Group “Segment_B” has 14 observation(s); at least 30 are required. No disparity result was inferred.' : null, evaluatedAt: AT,
  detail: { rate: metricId === 'DP_DIFFERENCE' ? 'SELECTION_RATE' : metricId === 'EO_DIFFERENCE' ? 'TRUE_POSITIVE_RATE' : 'FALSE_POSITIVE_RATE', group: { value: cur, numerator: 25, denominator: 50, status: 'EVALUATED' }, reference: { value: ref, numerator: 40, denominator: 50, status: 'EVALUATED' }, groupObservations: 100, referenceObservations: 100, required: 20 }, ...over });
const perfFinding = (id: string, metricId: string, ref: number, cur: number): Rec => { const v = Math.round((ref - cur) * 1e12) / 1e12; return { evaluationId: id, windowId: id.replace('PME', 'PMW'), configurationRevision: 1, referenceId: 'PMR-0000000000000001',
  checkType: 'PERFORMANCE_COMPARISON', checkKey: `${metricId}:ABSOLUTE_DECREASE`, metricId, metricVersion: 'REFERENCE-COMPARISON-v1', comparison: 'ABSOLUTE_DECREASE', groupValue: null, referenceGroup: null, value: v, currentValue: cur, referenceValue: ref, threshold: 0.05, thresholdUpper: null,
  outcome: v > 0.05 ? 'THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH', reason: null, evaluatedAt: AT, detail: { unit: 'proportion', current: { numerator: 50, denominator: 100 }, reference: { numerator: 80, denominator: 100 } } }; };
function evaluation(id: string, kind: 'disparity' | 'insufficient'): Rec {
  const disparity = kind === 'disparity';
  const groups = disparity ? [group('Segment_A', true, { tp: 40, fn: 10, fp: 5, tn: 45 }), group('Segment_B', false, { tp: 25, fn: 25, fp: 35, tn: 15 })] : [group('Segment_A', true, { tp: 40, fn: 10, fp: 10, tn: 40 }), group('Segment_B', false, { tp: 4, fn: 4, fp: 3, tn: 3 })];
  const findings = disparity
    ? [perfFinding(id, 'RECALL', 0.8, 0.65), fairFinding(id, 'DP_DIFFERENCE', 'Segment_B', 0.15, 0.6, 0.45), fairFinding(id, 'EO_DIFFERENCE', 'Segment_B', 0.3, 0.5, 0.8), fairFinding(id, 'FPR_DIFFERENCE', 'Segment_B', 0.6, 0.7, 0.1)]
    : [perfFinding(id, 'RECALL', 0.8, 0.7586), ...['DP_DIFFERENCE', 'EO_DIFFERENCE', 'FPR_DIFFERENCE'].map((x) => fairFinding(id, x, 'Segment_B', null, null, null))];
  const conf = disparity ? { tp: 65, tn: 60, fp: 40, fn: 35 } : { tp: 44, tn: 43, fp: 13, fn: 14 };
  return { evaluationId: id, windowId: id.replace('PME', 'PMW'), systemId: SYS, configurationId: 'PMC-0000000000000001', configurationRevision: 1, modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION', schemaFingerprint: SHA,
    referenceId: 'PMR-0000000000000001', periodStart: '2026-11-01T00:00:00.000Z', periodEnd: '2026-11-08T00:00:00.000Z', sourceName: 'current.csv', sourceSha256: SHA, sourceBytes: 900, recordCount: disparity ? 200 : 114, evaluatedCount: disparity ? 200 : 114,
    labelCoverage: 1, submittedAt: AT, evaluatedAt: AT, overallStatus: disparity ? 'PERFORMANCE_AND_FAIRNESS_THRESHOLDS_EXCEEDED' : 'PARTIALLY_EVALUATED', performanceStatus: disparity ? 'PERFORMANCE_THRESHOLD_EXCEEDED' : 'NO_THRESHOLD_BREACH',
    fairnessStatus: disparity ? 'FAIRNESS_THRESHOLD_EXCEEDED' : 'INSUFFICIENT_DATA',
    summary: { counts: { records: 200, evaluated: 200, excluded: 0, missingActual: 0, missingPrediction: 0, labelCoverage: 1, minimumRecords: 50, sufficient: true, ignoredColumns: ['note'] }, confusion: conf, support: null, score: null, regression: null,
      comparisons: [{ group: 'Segment_B', referenceGroup: 'Segment_A', EQUALIZED_ODDS_MAX: disparity ? { status: 'EVALUATED', value: 0.6 } : { status: 'NOT_EVALUABLE', value: null } }],
      limitations: ['Outcome labels are supplied evaluation data and have not been independently validated.', 'Group labels are user-supplied synthetic attributes.'], labelStatement: 'Outcome labels are supplied evaluation data and have not been independently validated.',
      groupCoverage: { field: 'customer_segment', referenceGroup: 'Segment_A', policy: 'REJECT', missingGroup: 0, unrecognized: 0, assigned: 200, minimumSupport: { groupObservations: 30, rateDenominator: 20 }, sizes: {} } },
    thresholds: { performance: { RECALL: 0.05 }, fairness: { dpDifference: 0.1, eoDifference: 0.1, fprDifference: 0.1, dpRatioMin: null }, minimumSupport: { groupObservations: 30, rateDenominator: 20 } }, minimumSamples: { reference: 100, evaluation: 50 },
    metricVersions: {}, recordedBy: null, actorVerification: 'unverified', metrics: [m('ACCURACY', 0.625, 125, 200), m('PRECISION', 0.619047619048, 65, 105), m('RECALL', 0.65, 65, 100), m('SPECIFICITY', 0.6, 60, 100), m('FALSE_POSITIVE_RATE', 0.4, 40, 100), m('F1', 0.634146341463, 130, 205), m('BALANCED_ACCURACY', 0.625, null, null), m('SELECTION_RATE', 0.525, 105, 200)],
    findings, groups };
}
const referenceRec = (): Rec => ({ referenceId: 'PMR-0000000000000001', systemId: SYS, configurationId: 'PMC-0000000000000001', configurationRevision: 1, referenceVersion: 1, modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION', schemaFingerprint: SHA,
  label: 'RECORDED_PERFORMANCE_REFERENCE', periodStart: '2026-10-01T00:00:00.000Z', periodEnd: '2026-10-31T00:00:00.000Z', sourceName: 'reference.csv', sourceSha256: SHA, sourceBytes: 900, recordCount: 200, evaluatedCount: 200, thresholds: {}, summary: {},
  recordedAt: AT, ...identity, metrics: refMetrics });

function fakeApi(opts: { configured?: boolean; withReference?: boolean; windowError?: Rec } = {}) {
  const state: Rec = { config: null as Rec | null, evaluations: [] as Rec[] };
  const calls: Rec[] = [];
  const strip = (e: Rec) => { const { groups: _g, ...rest } = e; return { ...rest, findings: e.findings.map(({ detail: _d, ...f }: Rec) => f) }; };
  const view = () => state.config && { ...state.config, latestEvaluation: state.evaluations[0] ? strip(state.evaluations[0]) : null, windowCount: state.evaluations.length };
  const make = (b: Rec): Rec => ({ configurationId: 'PMC-0000000000000001', systemId: SYS, revision: 1, modelName: b.modelName, modelVersion: b.modelVersion, taskType: b.taskType, purpose: b.purpose, dataSource: b.dataSource,
    fields: { score: null, recordId: null, ...b.fields }, labels: b.labels ?? null, outcomeUnit: b.outcomeUnit ?? null, performanceThresholds: b.performanceThresholds, fairness: b.fairness ?? null, minimumSamples: b.minimumSamples,
    schemaFingerprint: SHA, metricVersions: {}, changeReason: null, referenceReset: false, recordedAt: AT, subgroupDefinitions: [], createdAt: AT, updatedAt: AT, activeReferenceId: null, activeReference: null, ...identity });
  if (opts.configured) state.config = make({ modelName: 'Loan Pre-Approval', modelVersion: '3.2.0', taskType: 'BINARY_CLASSIFICATION', purpose: 'Monitor performance and fairness', dataSource: 'Synthetic', fields: { actual: 'actual_outcome', prediction: 'predicted_outcome', recordId: 'record_ref' },
    labels: { positive: '1', negative: '0' }, performanceThresholds: { RECALL: 0.05 }, fairness: { groupField: 'customer_segment', groups: ['Segment_A', 'Segment_B'], referenceGroup: 'Segment_A', unrecognizedGroupPolicy: 'REJECT', thresholds: { dpDifference: 0.1, eoDifference: 0.1, fprDifference: 0.1, dpRatioMin: null }, minimumSupport: { groupObservations: 30, rateDenominator: 20 } },
    minimumSamples: { reference: 100, evaluation: 50 } });
  if (opts.withReference && state.config) Object.assign(state.config, { activeReferenceId: 'PMR-0000000000000001', activeReference: referenceRec() });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method, path, body });
    const root = `/registry/systems/${SYS}/performance-monitoring`;
    if (path === root) return res(200, { systemId: SYS, configurations: state.config ? [view()] : [], boundary: { authorizationStatus: 'UNKNOWN' }, methods: {}, settings: {}, provenance: {} });
    if (path === root + '/configurations' && method === 'POST') { state.config = make(body); return res(201, { configuration: view(), replayed: false }); }
    if (path === root + '/references' && method === 'POST') { const r: Rec = { ...referenceRec(), groups: [group('Segment_A', true, { tp: 40, fn: 10, fp: 10, tn: 40 }), group('Segment_B', false, { tp: 40, fn: 10, fp: 10, tn: 40 })] }; Object.assign(state.config, { activeReferenceId: r.referenceId, activeReference: referenceRec() }); return res(201, { reference: r, replayed: false }); }
    if (path === root + '/windows' && method === 'POST') {
      if (opts.windowError) return res(opts.windowError.status, opts.windowError.body);
      const id = `PME-000000000000000${state.evaluations.length + 1}`;
      const ev = evaluation(id, body.dataset.split('\n').length < 60 ? 'insufficient' : 'disparity');
      state.evaluations.unshift(ev);
      return res(201, { evaluation: ev, replayed: false, monitoring: { triggered: true, runId: 'GER-0000000000000001', newAlerts: 4, clearedAlerts: 0 } });
    }
    if (path === root + '/evaluations') return res(200, { systemId: SYS, evaluations: state.evaluations.map(strip), page: { limit: 50, returned: state.evaluations.length, total: state.evaluations.length } });
    const mm = /\/evaluations\/(PME-[0-9A-F]{16})$/.exec(path);
    if (mm) { const ev = state.evaluations.find((e: Rec) => e.evaluationId === mm[1]); return ev ? res(200, { systemId: SYS, evaluation: ev, reference: referenceRec(), configurationRevision: state.config, methods: {} }) : res(404, { error: 'No performance evaluation with this identifier exists for this AI system.' }); }
    return res(404, { error: 'not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { state, calls };
}
const csv = (rows: number, header = 'record_ref,actual_outcome,predicted_outcome,customer_segment') => [header, ...Array.from({ length: rows }, (_, i) => `SYN-${i},${i % 3 ? 1 : ''},${i % 2},${i % 2 ? 'Segment_A' : 'Segment_B'}`)].join('\n') + '\n';
const file = (name: string, text: string) => new File([text], name, { type: 'text/csv' });

describe('Model Performance & Fairness on a registered system', () => {
  it('configures binary-classification monitoring with explicit mappings, labels and groups; validates locally; sends no metrics', async () => {
    const user = userEvent.setup();
    const { calls } = fakeApi();
    render(<RegisteredSystemPerformance record={record}/>);
    expect(await screen.findByRole('heading', { name: 'Model Performance & Fairness' })).toBeInTheDocument();
    expect(screen.getByText(/Outcome labels are supplied evaluation data and have not been independently validated/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Configure performance & fairness monitoring' }));
    expect(screen.getByText(/not universal acceptable limits, statistical-significance levels or legal safe harbors/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Model name/), 'Loan Pre-Approval');
    await user.type(screen.getByLabelText(/^Model version/), '3.2.0');
    await user.type(screen.getByLabelText(/^Data source/), 'Synthetic labelled outcomes');
    await user.type(screen.getByLabelText(/^Monitoring purpose/), 'Monitor performance and subgroup disparities');
    await user.type(screen.getByLabelText(/^Record identifier column/), 'record_ref');
    await user.click(screen.getByLabelText(/Evaluate disparities between explicitly configured groups/));
    expect(screen.getByText(/not assumed to be legally protected characteristics/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Group column/), 'customer_segment');
    await user.type(screen.getByLabelText(/^Group values/), 'Segment_A, Segment_B');
    await user.type(screen.getByLabelText(/^Reference group/), 'Segment_C');
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));
    expect(await screen.findByText('The reference group must be one of the listed group values.')).toBeInTheDocument();
    expect(calls.some(c => c.method === 'POST')).toBe(false);
    await user.clear(screen.getByLabelText(/^Reference group/)); await user.type(screen.getByLabelText(/^Reference group/), 'Segment_A');
    await user.click(screen.getByRole('button', { name: 'Save configuration' }));
    expect(await screen.findByText(/Performance monitoring configuration recorded for Loan Pre-Approval 3.2.0/)).toBeInTheDocument();
    const post = calls.find(c => c.method === 'POST')!.body;
    expect(post.fields).toEqual({ actual: 'actual_outcome', prediction: 'predicted_outcome', recordId: 'record_ref' });
    expect(post.labels).toEqual({ positive: '1', negative: '0' });
    expect(post.fairness).toMatchObject({ groupField: 'customer_segment', groups: ['Segment_A', 'Segment_B'], referenceGroup: 'Segment_A', unrecognizedGroupPolicy: 'REJECT', minimumSupport: { groupObservations: 30, rateDenominator: 20 } });
    expect(post.performanceThresholds).toEqual({ ACCURACY: 0.05, RECALL: 0.05, F1: 0.05 });
    for (const forged of ['accuracy', 'metrics', 'approved', 'recordedBy', 'overallStatus']) expect(post).not.toHaveProperty(forged);
    expect(screen.getByText('Binary classification')).toBeInTheDocument();
  });

  it('previews a labelled reference (label and group coverage counts only) and shows the server-calculated Recorded Performance Reference', async () => {
    const user = userEvent.setup();
    fakeApi({ configured: true });
    render(<RegisteredSystemPerformance record={record}/>);
    const input = await screen.findByLabelText('Labelled reference dataset (.csv)');
    await user.upload(input, file('bad.csv', csv(120, 'record_ref,actual_outcome,predicted_outcome')));
    expect(await screen.findByText(/missing column\(s\): customer_segment/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record performance reference' })).toBeDisabled();
    await user.upload(input, file('reference.csv', csv(150)));
    expect(await screen.findByText(/150 data rows/)).toBeInTheDocument();
    expect(screen.getByText(/label coverage 100\/150/)).toBeInTheDocument();
    expect(screen.getByText(/50 without an outcome label — excluded, never imputed/)).toBeInTheDocument();
    expect(screen.getByText(/groups: Segment_A 75, Segment_B 75/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record performance reference' }));
    expect(await screen.findByText(/Recorded Performance Reference saved: PMR-0000000000000001/)).toBeInTheDocument();
    expect(screen.getByText(/Not approved or independently validated/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('submits a window: confusion matrix, metrics, reference comparison, group rates and disparities with an explainable drilldown', async () => {
    const user = userEvent.setup();
    const onEvaluated = vi.fn();
    const { calls } = fakeApi({ configured: true, withReference: true });
    render(<RegisteredSystemPerformance record={record} onEvaluated={onEvaluated}/>);
    await user.upload(await screen.findByLabelText('Labelled current dataset (.csv)'), file('current.csv', csv(200)));
    await user.click(screen.getByRole('button', { name: 'Submit and evaluate window' }));
    expect(await screen.findByText(/Governance Monitoring evaluated the stored findings \(GER-0000000000000001: 4 new/)).toBeInTheDocument();
    const sent = calls.find(c => c.path.endsWith('/windows'))!.body;
    expect(sent.referenceId).toBe('PMR-0000000000000001'); expect(sent.modelVersion).toBe('3.2.0'); expect(sent.periodStart).toMatch(/T00:00:00.000Z$/);
    for (const forged of ['recall', 'findings', 'fairnessStatus', 'confusionMatrix']) expect(sent).not.toHaveProperty(forged);
    expect(onEvaluated).toHaveBeenCalled();
    const cm = await screen.findByRole('table', { name: /Confusion matrix \(200 evaluated observations\)/ });
    expect(within(cm).getByText('65')).toBeInTheDocument(); expect(within(cm).getByText('35')).toBeInTheDocument(); expect(within(cm).getByText('true positives (TP)')).toBeInTheDocument();
    expect(screen.getAllByText('0.6250')).toHaveLength(2); // accuracy and balanced accuracy (both 125/200 here)
    expect(screen.getByText(/65 \/ 100 · reference 0.8000/)).toBeInTheDocument(); // recall card
    const comparison = screen.getByRole('table', { name: /Performance comparisons of evaluation PME-0000000000000001/ });
    expect(within(comparison).getByText('−0.1500 (decrease)')).toBeInTheDocument(); expect(within(comparison).getByText('decrease > 0.05')).toBeInTheDocument();
    const groupsTable = screen.getByRole('table', { name: /Per-group sample sizes and confusion matrices/ });
    expect(within(groupsTable).getAllByRole('row')).toHaveLength(3);
    expect(screen.getByRole('img', { name: /Group rates/ })).toHaveAccessibleName(expect.stringContaining('Segment_B: Selection rate 60.0%, True positive rate 50.0%, False positive rate 70.0%'));
    const disparities = screen.getByRole('table', { name: /Group disparities of evaluation/ });
    expect(within(disparities).getAllByText('Threshold exceeded')).toHaveLength(3);
    const fprRow = within(disparities).getByText('False positive rate difference').closest('tr')!;
    expect(fprRow).toHaveTextContent('0.7000'); expect(fprRow).toHaveTextContent('0.1000'); expect(fprRow.querySelectorAll('td')[3]).toHaveTextContent('0.6000');
    expect(screen.getByRole('group', { name: /Configured thresholds exceeded/ })).toHaveTextContent('False positive rate difference · Segment_B vs Segment_A');
    expect(screen.getByText(/Equalized-odds diagnostic/)).toHaveTextContent('Segment_B: 0.6000');
    await user.click(screen.getByRole('button', { name: 'Inspect Equal opportunity (TPR) difference for Segment_B' }));
    const drill = await screen.findByRole('heading', { name: /Equal opportunity \(TPR\) difference · Segment_B vs Segment_A/ });
    await waitFor(() => expect(drill).toHaveFocus());
    const section = drill.closest('section')!;
    expect(section).toHaveTextContent('|TPR(group) − TPR(reference group)|');
    expect(section).toHaveTextContent('Segment_B: 25 / 50 · Segment_A: 40 / 50');
    expect(section).toHaveTextContent('configuration revision 1 · reference PMR-0000000000000001');
    expect(section).toHaveTextContent('not proof of discrimination');
    await user.click(screen.getByText('Table view'));
    expect(screen.getByRole('table', { name: /Group rates with numerators and denominators/ })).toHaveTextContent('70.0% (35/50)');
    expect(document.body.textContent).not.toMatch(BANNED);
  });

  it('shows insufficient subgroup support as such — never as equal or passing — and surfaces a server refusal without inventing a result', async () => {
    const user = userEvent.setup();
    fakeApi({ configured: true, withReference: true });
    render(<RegisteredSystemPerformance record={record}/>);
    await user.upload(await screen.findByLabelText('Labelled current dataset (.csv)'), file('small.csv', csv(40)));
    await user.click(screen.getByRole('button', { name: 'Submit and evaluate window' }));
    expect(await screen.findByText(/Insufficient subgroup support: at least one group did not meet the configured minimum/)).toBeInTheDocument();
    const disparities = screen.getByRole('table', { name: /Group disparities of evaluation/ });
    expect(within(disparities).getAllByText('Insufficient support')).toHaveLength(3);
    expect(within(disparities).queryByText('No configured threshold exceeded')).toBeNull();
    expect(screen.getByRole('img', { name: /Group rates/ })).toHaveAccessibleName(expect.stringContaining('Segment_B: Selection rate insufficient support'));
    expect(screen.getAllByText(/insufficient support \(14 < 30\)/).length).toBeGreaterThan(0);
    cleanup();
    fakeApi({ configured: true, withReference: true, windowError: { status: 409, body: { error: 'This dataset was already evaluated for the same period, configuration revision and reference. The existing evaluation was kept.', code: 'PERFORMANCE_MONITORING_DUPLICATE_WINDOW', evaluationId: 'PME-0000000000000009' } } });
    render(<RegisteredSystemPerformance record={record}/>);
    await user.upload(await screen.findByLabelText('Labelled current dataset (.csv)'), file('w.csv', csv(200)));
    await user.click(screen.getByRole('button', { name: 'Submit and evaluate window' }));
    expect(await screen.findByText(/already evaluated for the same period/)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: /Group disparities/ })).toBeNull();
  });

  it('opens the evaluation referenced by an alert and lists evaluation history with performance and fairness status', async () => {
    const { state } = fakeApi({ configured: true, withReference: true });
    state.evaluations.push(evaluation('PME-0000000000000002', 'insufficient'), evaluation('PME-0000000000000001', 'disparity'));
    render(<RegisteredSystemPerformance record={record} focusEvaluationId="PME-0000000000000001"/>);
    expect(await screen.findByRole('heading', { name: /Performance & fairness evaluation PME-0000000000000001/ })).toBeInTheDocument();
    const hist = await screen.findByRole('table', { name: /Performance and fairness evaluations, newest first/ });
    expect(within(hist).getAllByRole('row')).toHaveLength(3);
    expect(within(hist).getByText('Insufficient support')).toBeInTheDocument();
    expect(within(hist).getByText('Fairness metric threshold exceeded')).toBeInTheDocument();
    expect(within(hist).queryByText('No configured threshold exceeded', { selector: '.dm-outcome-none' })).toBeInTheDocument(); // performance of the insufficient-fairness window
  });

  it('labels a non-breaching fairness check precisely as “No configured disparity threshold exceeded” — never as fair', async () => {
    const { state } = fakeApi({ configured: true, withReference: true });
    const ev = evaluation('PME-0000000000000003', 'disparity');
    ev.findings = [perfFinding('PME-0000000000000003', 'RECALL', 0.8, 0.78), fairFinding('PME-0000000000000003', 'DP_DIFFERENCE', 'Segment_B', 0.04, 0.49, 0.45),
      fairFinding('PME-0000000000000003', 'EO_DIFFERENCE', 'Segment_B', 0.3, 0.5, 0.8), fairFinding('PME-0000000000000003', 'FPR_DIFFERENCE', 'Segment_B', null, null, null)];
    state.evaluations.push(ev);
    render(<RegisteredSystemPerformance record={record} focusEvaluationId="PME-0000000000000003"/>);
    const disparities = await screen.findByRole('table', { name: /Group disparities of evaluation/ });
    expect(within(disparities).getAllByText('No configured disparity threshold exceeded')).toHaveLength(1);
    expect(within(disparities).getAllByText('Threshold exceeded')).toHaveLength(1);
    expect(within(disparities).getAllByText('Insufficient support')).toHaveLength(1);
    expect(within(disparities).queryByText('No configured threshold exceeded')).toBeNull();
    expect(document.body.textContent).not.toMatch(BANNED);
  });
});

describe('performance and fairness alerts in the existing Governance Alerting register', () => {
  it('filters by the Subgroup fairness category, explains the alert without a legal claim and opens its evaluation', async () => {
    const user = userEvent.setup();
    const alert = { alertId: 'GAL-0000000000000002', systemId: SYS, ruleId: 'GMR-FAIR-002', ruleVersion: 1, ruleName: 'Equal opportunity disparity', severity: 'WARNING', category: 'MODEL_FAIRNESS', sourceType: 'PERFORMANCE_EVALUATION',
      sourceRecordId: 'PME-0000000000000001', sourceRevision: 'PME-0000000000000001|EO_DIFFERENCE:Segment_B', title: 'Fairness metric threshold exceeded: equal opportunity (TPR) difference (Segment_B vs Segment_A) 0.3000 > 0.1000',
      description: 'A recorded statistical disparity under the stated configuration — not proof of unfairness, discrimination or legal noncompliance.',
      context: { evaluationId: 'PME-0000000000000001', checkKey: 'EO_DIFFERENCE:Segment_B', groupId: 'Segment_B', referenceGroupId: 'Segment_A', metricValue: 0.3, threshold: 0.1, referenceEvaluationId: 'PMR-0000000000000001', groupDenominator: 50 },
      conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null, acknowledgmentNote: null, acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT', firstDetectedAt: AT, occurrence: 1,
      occurrenceDetectedAt: AT, lastEvaluatedAt: AT, lastEvaluationId: 'GER-0000000000000001', clearedAt: null, clearReason: null, updatedAt: AT, revision: 1, status: 'OPEN',
      sourceLink: { systemId: SYS, section: 'performance', recordType: 'PERFORMANCE_EVALUATION', recordId: 'PME-0000000000000001' } };
    const rule = { ruleId: 'GMR-FAIR-002', version: 1, name: 'Equal opportunity disparity', category: 'MODEL_FAIRNESS', sourceType: 'PERFORMANCE_EVALUATION', severity: 'WARNING', correlation: 'GROUP_COMPARISON', coverage: 'RECORDED_CONDITION', description: 'd', triggerCondition: 'EO difference > threshold', clearCondition: 'newer valid finding within threshold' };
    const counts = { total: 1, active: 1, open: 1, acknowledged: 0, cleared: 0, critical: 0, high: 0, warning: 1, info: 0, sourceUnavailable: 0 };
    const lists: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(url, 'http://x'); const path = u.pathname.replace(/^\/api/, '');
      if (path === '/governance/monitoring/rules') return res(200, { rulesetId: 'X', rulesetVersion: '2026.12-qw18.1', rules: [rule], total: 1, boundary: {} });
      if (path === '/governance/monitoring/evaluations/latest') return res(200, { latest: null, latestCompleted: null, recent: [], totalRuns: 0, health: 'NOT_EVALUATED', running: false, lastFailure: null, schedule: { mode: 'PERIODIC', intervalSeconds: 300, nextRunAt: AT, active: true, reason: null } });
      if (path === '/governance/alerts') { lists.push(u.search); return res(200, { alerts: [alert], total: 1, counts, boundary: {}, integrity: { unreadableRecords: 0 } }); }
      if (path === '/governance/alerts/GAL-0000000000000002/history') return res(200, { alert, rule, events: [], page: { limit: 20, returned: 0, total: 0 } });
      return res(404, { error: 'x' });
    }));
    const open = vi.fn();
    render(<GovernanceAlerting refreshToken={0} registeredName={() => 'Loan Pre-Approval'} onOpenSource={open}/>);
    await user.selectOptions(await screen.findByLabelText('Filter alerts by category'), 'MODEL_FAIRNESS');
    await waitFor(() => expect(lists.some(s => s.includes('category=MODEL_FAIRNESS'))).toBe(true));
    await user.click(await screen.findByRole('button', { name: /View details of alert GAL-0000000000000002/ }));
    expect(await screen.findByText(/It is not a legal determination or proof of discrimination/)).toBeInTheDocument();
    expect(screen.getAllByText('Performance & fairness evaluation').length).toBeGreaterThanOrEqual(2); // source type and the recorded-facts label
    expect(screen.getByText('Reference group')).toBeInTheDocument();
    expect(screen.queryByText('Drift evaluation')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Open performance & fairness evaluation PME-0000000000000001 of Loan Pre-Approval/ }));
    expect(open).toHaveBeenCalledWith(SYS, 'performance', 'ga-open-GAL-0000000000000002', 'PME-0000000000000001');
    expect(document.body.textContent).not.toMatch(BANNED);
  });
});
