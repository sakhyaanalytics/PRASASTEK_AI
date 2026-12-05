import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  breachList, classifyPerfConfigurationSaveOutcome, classifyPerfEvaluationDetailOutcome, classifyPerfEvaluationListOutcome, classifyPerfOverviewOutcome, classifyPerfWindowSaveOutcome, classifyReferenceSaveOutcome,
  CLASSIFICATION_METRICS, CLASSIFICATION_MONITORED, COMPARISON_LABELS, comparisonText, DATASET_MAX_CHARS, dateToUtc, DEFAULTS, FAIRNESS_LABELS, FAIRNESS_NOTE, findingLabel, formatPct, formatValue, GROUP_NOTE,
  LABEL_STATEMENT, METRIC_FORMULAS, METRIC_LABELS, metricLabel, OBSERVATIONAL_NOTE, overallLabel, perfDefinition, perfEvaluationsPath, perfPath, previewLabelledCsv, RATE_LABELS, REFERENCE_LABEL_TEXT,
  REGRESSION_METRICS, TASK_LABELS, THRESHOLD_NOTE, thresholdText, toPerfUpdateRequest, validatePerfDraft,
} from './performanceMonitoringClient.mjs';
import type {
  Configuration, EvaluationDetailResponse, EvaluationListResponse, Finding, GroupResult, Metric, OverviewResponse, PerfDraft, Preview, Reference, RegressionThreshold, WindowSaveResponse,
} from './performanceMonitoringClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-18 — Model Performance & Fairness on a registered AI system's detail view. Configuration, a Recorded
// Performance Reference and labelled evaluation windows are sent to the local API, which calculates every metric
// (confusion matrix, accuracy … balanced accuracy, MAE / MSE / RMSE, per-group selection / true-positive / false-
// positive rates and their disparities) from the synthetic data supplied. The browser only previews a selected file
// (header, row count, label and group coverage counts). Results are never shown as fair, bias-free, compliant,
// approved or safe; insufficient support is shown as such; outcome labels are not independently verified; alerts
// are created by the existing Governance Monitoring engine. Nothing here changes risk, controls, evidence, reviews
// or authorization.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Picked = {name: string; size: number; text: string} | null;
type Busy = null | 'config' | 'reference' | 'window';
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'}); };
const day = (iso: string) => iso.slice(0, 10);
const kb = (n: number) => n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(1)} KB`;
const todayUtc = () => new Date().toISOString().slice(0, 10);
const daysAgoUtc = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
async function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => reject(fr.error); fr.readAsText(file); });
}
const EMPTY: PerfDraft = {modelName: '', modelVersion: '', taskType: 'BINARY_CLASSIFICATION', purpose: '', dataSource: '', actualField: 'actual_outcome', predictionField: 'predicted_outcome', scoreField: '', recordIdField: '',
  positiveLabel: '1', negativeLabel: '0', outcomeUnit: '', perf: {...DEFAULTS.classification}, maeRel: DEFAULTS.relative, maeAbs: '', rmseRel: DEFAULTS.relative, rmseAbs: '',
  fairnessEnabled: false, groupField: '', groups: '', referenceGroup: '', policy: 'REJECT', dpDifference: DEFAULTS.disparity, eoDifference: DEFAULTS.disparity, fprDifference: DEFAULTS.disparity, dpRatioMin: '',
  groupObservations: DEFAULTS.groupObservations, rateDenominator: DEFAULTS.rateDenominator, minReference: DEFAULTS.reference, minEvaluation: DEFAULTS.evaluation};
const s = (x: number | null | undefined) => (x === null || x === undefined ? '' : String(x));
const regT = (c: Configuration, m: 'MAE' | 'RMSE') => c.performanceThresholds[m] as RegressionThreshold | undefined;
const draftFrom = (c: Configuration): PerfDraft => ({
  ...EMPTY, modelName: c.modelName, modelVersion: c.modelVersion, taskType: c.taskType, purpose: c.purpose, dataSource: c.dataSource, actualField: c.fields.actual, predictionField: c.fields.prediction,
  scoreField: c.fields.score ?? '', recordIdField: c.fields.recordId ?? '', positiveLabel: c.labels?.positive ?? '', negativeLabel: c.labels?.negative ?? '', outcomeUnit: c.outcomeUnit ?? '',
  perf: c.taskType === 'BINARY_CLASSIFICATION' ? Object.fromEntries(CLASSIFICATION_MONITORED.map(k => [k, s(c.performanceThresholds[k] as number | undefined)])) : {},
  maeRel: s(regT(c, 'MAE')?.maxRelativeIncrease), maeAbs: s(regT(c, 'MAE')?.absoluteMax), rmseRel: s(regT(c, 'RMSE')?.maxRelativeIncrease), rmseAbs: s(regT(c, 'RMSE')?.absoluteMax),
  fairnessEnabled: !!c.fairness, groupField: c.fairness?.groupField ?? '', groups: c.fairness?.groups.join(', ') ?? '', referenceGroup: c.fairness?.referenceGroup ?? '', policy: c.fairness?.unrecognizedGroupPolicy ?? 'REJECT',
  dpDifference: s(c.fairness?.thresholds.dpDifference ?? 0.1), eoDifference: s(c.fairness?.thresholds.eoDifference ?? 0.1), fprDifference: s(c.fairness?.thresholds.fprDifference ?? 0.1), dpRatioMin: s(c.fairness?.thresholds.dpRatioMin),
  groupObservations: s(c.fairness?.minimumSupport.groupObservations ?? 30), rateDenominator: s(c.fairness?.minimumSupport.rateDenominator ?? 20), minReference: s(c.minimumSamples.reference), minEvaluation: s(c.minimumSamples.evaluation),
});
const FIELD_LABELS: Record<string, string> = {modelName: 'Model name', modelVersion: 'Model version', taskType: 'Task type', purpose: 'Monitoring purpose', dataSource: 'Data source', fields: 'Field mappings', labels: 'Labels',
  outcomeUnit: 'Outcome unit', performanceThresholds: 'Performance thresholds', fairness: 'Fairness settings', minimumSamples: 'Minimum samples', changeReason: 'Change reason', dataset: 'Dataset', periodStart: 'Period start',
  periodEnd: 'Period end', sourceName: 'File name', form: 'Request', actor: 'Request', approval: 'Request', result: 'Request', referenceId: 'Reference', configurationId: 'Configuration', expectedConfigurationRevision: 'Configuration',
  expectedRevision: 'Configuration', submissionKey: 'Request'};
const errorList = (e: Record<string, string> | null) => e ? Object.entries(e).map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`) : [];
const columnsOf = (c: Configuration) => [c.fields.actual, c.fields.prediction, ...(c.fields.score ? [c.fields.score] : []), ...(c.fields.recordId ? [c.fields.recordId] : []), ...(c.fairness ? [c.fairness.groupField] : [])];

export function PerfBadge({status, disparity = false}: {status: string; disparity?: boolean}) {
  const kind = /EXCEEDED/.test(status) ? 'exceeded' : status === 'NO_THRESHOLD_BREACH' || status === 'EVALUATED' ? 'none' : status === 'INSUFFICIENT_DATA' || status === 'PARTIALLY_EVALUATED' ? 'insufficient' : 'failed';
  const icon = kind === 'exceeded' ? '▲' : kind === 'none' ? '○' : kind === 'insufficient' ? '◌' : '✕';
  // Fairness results use the precise disparity wording; it never says "fair" or "bias free".
  const text = disparity && status === 'NO_THRESHOLD_BREACH' ? 'No configured disparity threshold exceeded'
    : status === 'THRESHOLD_EXCEEDED' || status === 'INSUFFICIENT_DATA' || status === 'NOT_EVALUABLE' ? findingLabel(status) : overallLabel(status);
  return <span className={'dm-outcome dm-outcome-' + kind}><span aria-hidden="true">{icon}</span> {text}</span>;
}

function ConfusionMatrix({c, labels, caption}: {c: {tp: number; tn: number; fp: number; fn: number}; labels: {positive: string; negative: string} | null; caption: string}) {
  const pos = labels?.positive ?? 'positive', neg = labels?.negative ?? 'negative';
  return <table className="cc-table pf-confusion"><caption>{caption}</caption>
    <thead><tr><th scope="col"><span className="cc-sr">Actual outcome</span></th><th scope="col">PREDICTED {pos}</th><th scope="col">PREDICTED {neg}</th></tr></thead>
    <tbody>
      <tr><th scope="row">ACTUAL {pos}</th><td className="pf-cm-good"><b>{c.tp}</b><small>true positives (TP)</small></td><td className="pf-cm-bad"><b>{c.fn}</b><small>false negatives (FN)</small></td></tr>
      <tr><th scope="row">ACTUAL {neg}</th><td className="pf-cm-bad"><b>{c.fp}</b><small>false positives (FP)</small></td><td className="pf-cm-good"><b>{c.tn}</b><small>true negatives (TN)</small></td></tr>
    </tbody></table>;
}

function MetricCards({metrics, reference, ids}: {metrics: Metric[]; reference: Metric[] | null; ids: readonly string[]}) {
  const byId = (xs: Metric[] | null) => new Map((xs ?? []).map(m => [m.metricId, m]));
  const cur = byId(metrics), ref = byId(reference);
  return <ul className="pf-metrics">{ids.map(id => { const m = cur.get(id); const r = ref.get(id); if (!m) return null;
    return <li key={id} className={m.status === 'EVALUATED' ? '' : 'pf-metric-na'}>
      <span className="pf-metric-name">{METRIC_LABELS[id]}</span>
      <b>{m.status === 'EVALUATED' ? formatValue(m.value) : m.status === 'INSUFFICIENT_DATA' ? 'Insufficient data' : 'Not evaluable'}</b>
      <small>{m.unit}{m.denominator !== null && m.numerator !== null && m.status === 'EVALUATED' && CLASSIFICATION_METRICS.includes(id) ? ` · ${m.numerator} / ${m.denominator}` : ''}{r ? ` · reference ${r.status === 'EVALUATED' ? formatValue(r.value) : 'n/a'}` : ''}</small>
      {m.reason && <small className="dm-reason">{m.reason}</small>}
    </li>; })}</ul>;
}

/** Grouped bars of the three group rates (only evaluated rates are drawn; insufficient ones are labelled, never drawn as 0). */
export function GroupRateChart({groups}: {groups: GroupResult[]}) {
  const keys = ['SELECTION_RATE', 'TRUE_POSITIVE_RATE', 'FALSE_POSITIVE_RATE'] as const;
  const label = (g: GroupResult) => `${g.group}${g.isReference ? ' (reference)' : ''}`;
  const aria = groups.map(g => `${label(g)}: ${keys.map(k => `${RATE_LABELS[k]} ${g.rates[k].status === 'EVALUATED' ? formatPct(g.rates[k].value) : 'insufficient support'}`).join(', ')}`).join('; ');
  return <figure className="dm-chart pf-chart">
    <figcaption><b>Group rates (share of the group's relevant denominator)</b> <span className="dm-legend" aria-hidden="true">{keys.map((k, i) => <span key={k}><i className={'dm-key pf-key-' + i}/>{RATE_LABELS[k]}</span>)}</span></figcaption>
    <div className="pf-groups" role="img" aria-label={`Group rates: ${aria}`}>
      {groups.map(g => <div className="pf-group" key={g.group}>
        <span className="dm-bar-label">{label(g)} <small>n = {g.observations}</small></span>
        {keys.map((k, i) => { const r = g.rates[k]; return <span className="pf-bar-row" key={k}>
          {r.status === 'EVALUATED' ? <span className={'pf-bar pf-bar-' + i} style={{width: `${Math.max(0.5, (r.value ?? 0) * 100)}%`}} title={`${RATE_LABELS[k]} ${formatPct(r.value)} (${r.numerator}/${r.denominator})`}/> : <span className="pf-bar-na">insufficient support ({r.denominator} &lt; {r.required})</span>}
          <span className="dm-bar-vals">{r.status === 'EVALUATED' ? <>{formatPct(r.value)} <small>{r.numerator}/{r.denominator}</small></> : '—'}</span>
        </span>; })}
      </div>)}
    </div>
    <details className="dm-table-view"><summary>Table view</summary>
      <ScrollRegion label="Group rates table"><table className="cc-table dm-table">
        <caption className="cc-sr">Group rates with numerators and denominators</caption>
        <thead><tr><th scope="col">GROUP</th>{keys.map(k => <th key={k} scope="col">{RATE_LABELS[k].toUpperCase()}</th>)}</tr></thead>
        <tbody>{groups.map(g => <tr key={g.group}><td>{label(g)}</td>{keys.map(k => { const r = g.rates[k]; return <td key={k}>{r.status === 'EVALUATED' ? `${formatPct(r.value)} (${r.numerator}/${r.denominator})` : `Insufficient support (${r.denominator}/${r.required} required)`}</td>; })}</tr>)}</tbody>
      </table></ScrollRegion>
    </details>
  </figure>;
}

interface Props {
  record: RegisteredSystem;
  /** Evaluation to open (e.g. arriving from a Governance Monitoring performance / fairness alert). */
  focusEvaluationId?: string | null;
  /** Called after a new evaluation was stored (alerts may have changed). */
  onEvaluated?: () => void;
}

export default function RegisteredSystemPerformance({record, focusEvaluationId = null, onEvaluated}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [overview, setOverview] = useState<Phase<OverviewResponse>>({phase: 'loading', data: null, message: ''});
  const [configId, setConfigId] = useState<string | null>(null);
  const [editor, setEditor] = useState<null | 'create' | 'edit'>(null);
  const [draft, setDraft] = useState<PerfDraft>(EMPTY);
  const [reason, setReason] = useState('');
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<{text: string; n: number} | null>(null);
  const [refFile, setRefFile] = useState<Picked>(null);
  const [refStart, setRefStart] = useState(daysAgoUtc(60));
  const [refEnd, setRefEnd] = useState(daysAgoUtc(30));
  const [refResult, setRefResult] = useState<{ok: true; reference: Reference; replayed: boolean} | {ok: false; messages: string[]} | null>(null);
  const [winFile, setWinFile] = useState<Picked>(null);
  const [winStart, setWinStart] = useState(daysAgoUtc(7));
  const [winEnd, setWinEnd] = useState(todayUtc());
  const [winResult, setWinResult] = useState<{ok: true; data: WindowSaveResponse} | {ok: false; messages: string[]} | null>(null);
  const [history, setHistory] = useState<Phase<EvaluationListResponse>>({phase: 'loading', data: null, message: ''});
  const [evalChoice, setEvalChoice] = useState<string | null>(null);
  const [detail, setDetail] = useState<Phase<EvaluationDetailResponse>>({phase: 'loading', data: null, message: ''});
  const [findingSel, setFindingSel] = useState<{evalId: string; key: string} | null>(null);
  const keys = useRef<Record<string, string | null>>({config: null, reference: null, window: null});
  const lock = useRef(false);
  const ovReq = useRef(0), histReq = useRef(0), detReq = useRef(0);
  const noticeRef = useRef<HTMLDivElement>(null), drillRef = useRef<HTMLHeadingElement>(null), dashRef = useRef<HTMLHeadingElement>(null);

  const loadOverview = useCallback(() => {
    const n = ++ovReq.current;
    return apiRequest<unknown>(perfPath(systemId)).then(o => {
      if (n !== ovReq.current) return;
      const r = classifyPerfOverviewOutcome(o, systemId);
      setOverview(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
    });
  }, [systemId]);
  const loadHistory = useCallback(() => {
    const n = ++histReq.current;
    return apiRequest<unknown>(perfEvaluationsPath(systemId)).then(o => {
      if (n !== histReq.current) return;
      const r = classifyPerfEvaluationListOutcome(o, systemId);
      setHistory(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
    });
  }, [systemId]);
  const loadDetail = useCallback((id: string) => {
    const n = ++detReq.current;
    return apiRequest<unknown>(perfPath(systemId, 'evaluations', id)).then(o => {
      if (n !== detReq.current) return;
      const r = classifyPerfEvaluationDetailOutcome(o, id);
      setDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  useEffect(() => { void loadOverview(); void loadHistory(); }, [loadOverview, loadHistory]);
  useEffect(() => () => { ovReq.current++; histReq.current++; detReq.current++; }, []);
  useEffect(() => { if (notice) noticeRef.current?.focus(); }, [notice]);

  const configs = useMemo(() => overview.data?.configurations ?? [], [overview.data]);
  const config = configs.find(c => c.configurationId === configId) ?? configs[0] ?? null;
  const evalId = evalChoice ?? focusEvaluationId ?? config?.latestEvaluation?.evaluationId ?? null;
  const findingKey = findingSel && findingSel.evalId === evalId ? findingSel.key : null;
  const setFindingKey = (key: string | null) => setFindingSel(key && evalId ? {evalId, key} : null);
  useEffect(() => { if (evalId) void loadDetail(evalId); }, [evalId, loadDetail]);
  useEffect(() => {
    if (!focusEvaluationId || detail.phase !== 'ready' || detail.data?.evaluation.evaluationId !== focusEvaluationId) return;
    document.getElementById('pf-eval-title')?.scrollIntoView?.({block: 'start'});
  }, [focusEvaluationId, detail.phase, detail.data]);
  useEffect(() => { if (findingKey) drillRef.current?.focus(); }, [findingKey]);
  const announce = (text: string) => setNotice(c => ({text, n: (c?.n ?? 0) + 1}));

  function openEditor(kind: 'create' | 'edit') {
    keys.current.config = null; setServerErrors([]); setDraftErrors({}); setReason('');
    setDraft(kind === 'edit' && config ? draftFrom(config) : EMPTY); setEditor(kind);
  }
  async function saveConfig() {
    if (lock.current) return;
    const errs = validatePerfDraft(draft);
    if (editor === 'edit' && (reason.trim().length < 5 || reason.trim().length > 300)) errs.changeReason = 'Enter a change reason of 5–300 characters.';
    setDraftErrors(errs); setServerErrors([]);
    if (Object.keys(errs).length) { const k = Object.keys(errs)[0]; (document.getElementById('pf-cfg-' + k) ?? document.getElementById('pf-cfg-modelName'))?.focus(); return; }
    lock.current = true; setBusy('config');
    keys.current.config = keys.current.config ?? crypto.randomUUID();
    try {
      const o = editor === 'edit' && config
        ? await apiRequest<unknown>(perfPath(systemId, 'configurations', config.configurationId), toPerfUpdateRequest(draft, config, reason, keys.current.config), {method: 'PATCH'})
        : await apiRequest<unknown>(perfPath(systemId, 'configurations'), {...perfDefinition(draft), submissionKey: keys.current.config});
      const r = classifyPerfConfigurationSaveOutcome(o);
      keys.current.config = null;
      if (!r.ok) { setServerErrors([r.message, ...errorList(r.fieldErrors)]); return; }
      const c = r.result.configuration;
      setEditor(null); setConfigId(c.configurationId); setRefResult(null); setWinResult(null);
      announce(`${r.result.replayed ? 'Configuration already saved' : editor === 'edit' ? `Configuration revision ${c.revision} recorded` : 'Performance monitoring configuration recorded'} for ${c.modelName} ${c.modelVersion}.${editor === 'edit' && !c.activeReferenceId ? ' The model version, columns, labels or groups changed, so a new reference must be recorded; earlier references and evaluations are kept unchanged.' : ''} Risk, controls, evidence, reviews and authorization are unchanged.`);
      await loadOverview();
    } finally { lock.current = false; setBusy(null); }
  }

  async function pick(file: File | null, set: (p: Picked) => void, clear: () => void) {
    clear();
    if (!file) { set(null); return; }
    if (file.size > DATASET_MAX_CHARS * 2) { set({name: file.name, size: file.size, text: ''}); return; }
    try { set({name: file.name, size: file.size, text: await readText(file)}); } catch { set({name: file.name, size: file.size, text: ''}); }
  }
  const preview = (p: Picked): Preview | null => p && config ? (p.text ? previewLabelledCsv(p.text, {columns: columnsOf(config), actual: config.fields.actual, groupField: config.fairness?.groupField ?? null, groups: config.fairness?.groups ?? []}) : {ok: false, message: 'The file could not be read or is larger than the demonstration limit.'}) : null;
  const refPreview = preview(refFile), winPreview = preview(winFile);

  async function recordReference() {
    if (lock.current || !config || !refFile || !refPreview?.ok) return;
    const start = dateToUtc(refStart), end = dateToUtc(refEnd);
    if (!start || !end) { setRefResult({ok: false, messages: ['Enter a valid reference period (start and end dates).']}); return; }
    lock.current = true; setBusy('reference'); setRefResult(null);
    keys.current.reference = keys.current.reference ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(perfPath(systemId, 'references'), {configurationId: config.configurationId, expectedConfigurationRevision: config.revision, modelVersion: config.modelVersion,
        periodStart: start, periodEnd: end, sourceName: refFile.name, dataset: refFile.text, submissionKey: keys.current.reference});
      const r = classifyReferenceSaveOutcome(o);
      keys.current.reference = null;
      if (!r.ok) { setRefResult({ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return; }
      setRefResult({ok: true, reference: r.result.reference, replayed: r.result.replayed});
      await loadOverview();
    } finally { lock.current = false; setBusy(null); }
  }
  async function submitWindow() {
    if (lock.current || !config || !winFile || !winPreview?.ok || !config.activeReferenceId) return;
    const start = dateToUtc(winStart), end = dateToUtc(winEnd);
    if (!start || !end) { setWinResult({ok: false, messages: ['Enter a valid evaluation period (start and end dates).']}); return; }
    lock.current = true; setBusy('window'); setWinResult(null);
    keys.current.window = keys.current.window ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(perfPath(systemId, 'windows'), {configurationId: config.configurationId, expectedConfigurationRevision: config.revision, referenceId: config.activeReferenceId,
        modelVersion: config.modelVersion, periodStart: start, periodEnd: end, sourceName: winFile.name, dataset: winFile.text, submissionKey: keys.current.window});
      const r = classifyPerfWindowSaveOutcome(o);
      keys.current.window = null;
      if (!r.ok) { setWinResult({ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return; }
      setWinResult({ok: true, data: r.result});
      setEvalChoice(r.result.evaluation.evaluationId);
      await Promise.all([loadOverview(), loadHistory()]);
      onEvaluated?.();
      dashRef.current?.focus();
    } finally { lock.current = false; setBusy(null); }
  }

  const ev = detail.data && detail.data.evaluation.evaluationId === evalId ? detail.data.evaluation : null;
  const evRef = ev ? detail.data?.reference ?? null : null;
  const evRev = ev ? detail.data?.configurationRevision ?? null : null;
  const detailPhase = ev ? detail.phase : detail.phase === 'error' ? 'error' : 'loading';
  const selected: Finding | null = ev && findingKey ? ev.findings.find(f => f.checkKey === findingKey) ?? null : null;
  const latest = config?.latestEvaluation ?? null;
  const perfFindings = ev ? ev.findings.filter(f => f.checkType === 'PERFORMANCE_COMPARISON') : [];
  const fairFindings = ev ? ev.findings.filter(f => f.checkType === 'FAIRNESS_DISPARITY') : [];
  const binary = ev ? ev.taskType === 'BINARY_CLASSIFICATION' : config?.taskType === 'BINARY_CLASSIFICATION';
  const set = (patch: Partial<PerfDraft>) => setDraft(d => ({...d, ...patch}));
  const field = (k: keyof PerfDraft & string, label: string, hint?: string, mode: 'text' | 'decimal' = 'text') => <label key={k} htmlFor={'pf-cfg-' + k}>{label}
    <input id={'pf-cfg-' + k} inputMode={mode === 'decimal' ? 'decimal' : undefined} value={String(draft[k])} onChange={e => set({[k]: e.target.value} as Partial<PerfDraft>)} aria-invalid={!!draftErrors[k]}/>
    {hint && <span className="reg-hint">{hint}</span>}{draftErrors[k] && <span className="reg-error">{draftErrors[k]}</span>}</label>;
  const count = (st: string) => ev ? ev.findings.filter(f => f.outcome === st).length : 0;

  return <section className="chg-history dm-section pf-section" aria-labelledby="pf-section-title">
    <h3 id="pf-section-title" tabIndex={-1}>Model Performance &amp; Fairness</h3>
    <p className="pulse-fine">Labelled-data evaluation of model performance against a recorded reference and of subgroup disparities, calculated by the local API from the synthetic data you supply. {OBSERVATIONAL_NOTE}</p>
    <div ref={noticeRef} tabIndex={-1} role="status">{notice && <div className="cc-info-strip cc-risk-confirm">✓ {notice.text}</div>}</div>
    {overview.phase === 'loading' && !overview.data && <p className="pulse-fine" role="status">Loading performance monitoring…</p>}
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Performance monitoring unavailable: {overview.message} <button className="cc-btn text" onClick={() => { void loadOverview(); }}>Retry</button></div>}

    {overview.data && <>
      <p className="pf-label-note" role="note"><b>Outcome labels not independently verified.</b> {LABEL_STATEMENT}</p>
      <dl className="pulse-facts dm-facts">
        <div><dt>Monitored model</dt><dd>{config ? <>{config.modelName} <small>version {config.modelVersion}</small></> : 'Not configured'}</dd></div>
        <div><dt>Task type</dt><dd>{config ? <>{TASK_LABELS[config.taskType]} <small>revision {config.revision} · {config.configurationId}</small></> : '—'}</dd></div>
        <div><dt>{REFERENCE_LABEL_TEXT}</dt><dd>{config?.activeReference ? <>Version {config.activeReference.referenceVersion} · {config.activeReference.evaluatedCount} labelled rows <small>{config.activeReference.referenceId} · {day(config.activeReference.periodStart)} – {day(config.activeReference.periodEnd)} · not approved or validated</small></> : config ? 'None recorded for the current configuration' : '—'}</dd></div>
        <div><dt>Latest evaluation</dt><dd>{latest ? <><PerfBadge status={latest.overallStatus}/> <small>{latest.evaluationId} · {day(latest.periodStart)} – {day(latest.periodEnd)} · evaluated {stamp(latest.evaluatedAt)}</small></> : 'Not evaluated'}</dd></div>
        <div><dt>Performance findings</dt><dd>{latest ? <>{overallLabel(latest.performanceStatus)} <small>{latest.findings.filter(f => f.checkType === 'PERFORMANCE_COMPARISON' && f.outcome === 'THRESHOLD_EXCEEDED').length} exceeded</small></> : '—'}</dd></div>
        <div><dt>Fairness findings</dt><dd>{latest ? <>{overallLabel(latest.fairnessStatus)} <small>{latest.findings.filter(f => f.checkType === 'FAIRNESS_DISPARITY' && f.outcome === 'THRESHOLD_EXCEEDED').length} exceeded · {latest.findings.filter(f => f.checkType === 'FAIRNESS_DISPARITY' && f.outcome === 'INSUFFICIENT_DATA').length} insufficient support</small></> : '—'} {(history.data?.page.total ?? 0) > 0 && <a className="dm-link" href="#pf-history-title" onClick={e => { e.preventDefault(); const h = document.getElementById('pf-history-title'); h?.scrollIntoView?.({block: 'start'}); h?.focus(); }}>Evaluation history ↓</a>}</dd></div>
      </dl>

      <div className="cc-toolrow dm-toolrow">
        {configs.length > 1 && <label>Configuration <select value={config?.configurationId ?? ''} onChange={e => { setConfigId(e.target.value); setEvalChoice(null); setRefResult(null); setWinResult(null); }}>
          {configs.map(c => <option key={c.configurationId} value={c.configurationId}>{c.modelName} {c.modelVersion} · {TASK_LABELS[c.taskType]} ({c.configurationId})</option>)}</select></label>}
        {!retired && editor === null && <>
          {config && <button id="pf-edit-config" className="cc-btn subtle" onClick={() => openEditor('edit')}>Edit configuration</button>}
          {configs.length < 5 && <button id="pf-new-config" className={'cc-btn ' + (config ? 'text' : 'primary')} onClick={() => openEditor('create')}>{config ? '+ Add configuration' : 'Configure performance & fairness monitoring'}</button>}
        </>}
        {retired && <p className="pulse-fine">Retired systems are read-only: monitoring records are kept but cannot be changed.</p>}
      </div>

      {editor && <form className="reg-form dm-form pf-form" aria-labelledby="pf-form-title" noValidate onSubmit={e => { e.preventDefault(); void saveConfig(); }}>
        <h4 id="pf-form-title">{editor === 'edit' ? `Edit monitoring configuration (new revision of ${config?.revision})` : 'New performance & fairness monitoring configuration'}</h4>
        <p className="pulse-fine">{THRESHOLD_NOTE} Columns are used only as you map them here: nothing is inferred from column names, and predictions are never used as ground truth. Use synthetic data only.</p>
        <div className="reg-grid">
          {field('modelName', 'Model name *')}
          {field('modelVersion', 'Model version *')}
          <label htmlFor="pf-cfg-taskType">Model task type *<select id="pf-cfg-taskType" value={draft.taskType} disabled={editor === 'edit'} onChange={e => set({taskType: e.target.value as PerfDraft['taskType'], perf: e.target.value === 'BINARY_CLASSIFICATION' ? {...DEFAULTS.classification} : {}})}>
            {Object.entries(TASK_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <span className="reg-hint">Multiclass, ranking, LLM / RAG and agent evaluation are not supported.{editor === 'edit' ? ' The task type cannot be changed.' : ''}</span></label>
          {field('dataSource', 'Data source / provenance *', 'Where the labelled synthetic data comes from.')}
        </div>
        <label htmlFor="pf-cfg-purpose">Monitoring purpose *<textarea id="pf-cfg-purpose" rows={2} value={draft.purpose} onChange={e => set({purpose: e.target.value})} aria-invalid={!!draftErrors.purpose}/>{draftErrors.purpose && <span className="reg-error">{draftErrors.purpose}</span>}</label>
        <fieldset className="pf-fieldset"><legend>Field mappings <small>(must match the CSV header exactly)</small></legend>
          <div className="reg-grid">
            {field('actualField', 'Actual outcome (ground truth) column *')}
            {field('predictionField', 'Prediction column *')}
            {binary && field('scoreField', 'Prediction score column (optional, 0–1)')}
            {field('recordIdField', 'Record identifier column (optional)', 'Used only to reject duplicate observations; never stored.')}
          </div>
          {draft.taskType === 'BINARY_CLASSIFICATION'
            ? <div className="reg-grid">{field('positiveLabel', 'Positive label value *', 'Exact cell value meaning the positive outcome.')}{field('negativeLabel', 'Negative label value *')}{draftErrors.labels && <p className="reg-error" role="alert">{draftErrors.labels}</p>}</div>
            : <div className="reg-grid">{field('outcomeUnit', 'Outcome unit *', 'e.g. CAD, days. MAE and RMSE use this unit; MSE its square.')}</div>}
        </fieldset>
        <fieldset className="pf-fieldset"><legend>Performance thresholds <small>(compared with the Recorded Performance Reference)</small></legend>
          {draft.taskType === 'BINARY_CLASSIFICATION'
            ? <><p className="pulse-fine">Maximum tolerated <b>absolute decrease</b> in proportion points (0.05 = five points, not 5%). Leave empty to not monitor a metric.</p>
              <div className="dm-thresholds">{CLASSIFICATION_MONITORED.map(k => <label key={k} htmlFor={'pf-cfg-perf_' + k}>{METRIC_LABELS[k]}<input id={'pf-cfg-perf_' + k} inputMode="decimal" value={draft.perf[k] ?? ''} onChange={e => set({perf: {...draft.perf, [k]: e.target.value}})} aria-invalid={!!draftErrors['perf_' + k]}/>{draftErrors['perf_' + k] && <span className="reg-error">{draftErrors['perf_' + k]}</span>}</label>)}</div></>
            : <><p className="pulse-fine">Relative increase is a fraction of the reference value (0.2 = +20%); an absolute bound is in outcome units. Leave empty to skip a check.</p>
              <div className="dm-thresholds">{field('maeRel', 'MAE max relative increase', undefined, 'decimal')}{field('maeAbs', 'MAE absolute bound', undefined, 'decimal')}{field('rmseRel', 'RMSE max relative increase', undefined, 'decimal')}{field('rmseAbs', 'RMSE absolute bound', undefined, 'decimal')}</div></>}
          {draftErrors.perf && <p className="reg-error" role="alert">{draftErrors.perf}</p>}
          <div className="dm-thresholds">{field('minReference', 'Reference minimum labelled rows', undefined, 'decimal')}{field('minEvaluation', 'Evaluation minimum labelled rows', undefined, 'decimal')}</div>
        </fieldset>
        {draft.taskType === 'BINARY_CLASSIFICATION' && <fieldset className="pf-fieldset"><legend>Subgroup fairness</legend>
          <label className="pf-check" htmlFor="pf-cfg-fairnessEnabled"><input id="pf-cfg-fairnessEnabled" type="checkbox" checked={draft.fairnessEnabled} onChange={e => set({fairnessEnabled: e.target.checked})}/> Evaluate disparities between explicitly configured groups</label>
          <p className="pulse-fine">{GROUP_NOTE}</p>
          {draft.fairnessEnabled && <>
            <div className="reg-grid">
              {field('groupField', 'Group column *')}
              {field('groups', 'Group values (comma-separated) *', 'e.g. Segment_A, Segment_B')}
              {field('referenceGroup', 'Reference group *', 'Each group is compared with this group.')}
              <label htmlFor="pf-cfg-policy">Unrecognized group values<select id="pf-cfg-policy" value={draft.policy} onChange={e => set({policy: e.target.value as PerfDraft['policy']})}><option value="REJECT">Reject the dataset</option><option value="EXCLUDE">Exclude from group analysis</option></select></label>
            </div>
            <div className="dm-thresholds">
              {field('dpDifference', 'Demographic parity difference >', undefined, 'decimal')}{field('eoDifference', 'Equal opportunity (TPR) difference >', undefined, 'decimal')}{field('fprDifference', 'False positive rate difference >', undefined, 'decimal')}
              {field('dpRatioMin', 'Parity ratio band minimum (optional)', 'Empty = ratio reported only. Not a legal rule.', 'decimal')}
              {field('groupObservations', 'Minimum observations per group', undefined, 'decimal')}{field('rateDenominator', 'Minimum actual positives / negatives per rate', undefined, 'decimal')}
            </div>
          </>}
        </fieldset>}
        {editor === 'edit' && <label htmlFor="pf-cfg-changeReason">Change reason *<input id="pf-cfg-changeReason" value={reason} onChange={e => setReason(e.target.value)} aria-invalid={!!draftErrors.changeReason}/>{draftErrors.changeReason && <span className="reg-error">{draftErrors.changeReason}</span>}
          <span className="reg-hint">A new revision is recorded; earlier revisions, references and evaluations are kept and are never reinterpreted. Changing the model version, columns, labels or groups requires a new reference.</span></label>}
        {serverErrors.length > 0 && <div className="cc-info-strip pulse-warn" role="alert">⚠ {serverErrors[0]}{serverErrors.length > 1 && <ul>{serverErrors.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>}
        <div className="dm-actions"><button type="submit" className="cc-btn primary" disabled={busy !== null}>{busy === 'config' ? 'Saving…' : editor === 'edit' ? 'Record new revision' : 'Save configuration'}</button>
          <button type="button" className="cc-btn subtle" onClick={() => { setEditor(null); document.getElementById(editor === 'edit' ? 'pf-edit-config' : 'pf-new-config')?.focus(); }}>Cancel</button></div>
      </form>}

      {config && !editor && <div className="chg-sections dm-cards">
        <section className="chg-card" aria-labelledby="pf-ref-title">
          <h4 id="pf-ref-title">{REFERENCE_LABEL_TEXT}</h4>
          <p className="pulse-fine">Upload a labelled synthetic CSV with the columns {columnsOf(config).join(', ')}. At least {config.minimumSamples.reference} rows with both an actual outcome and a prediction. The server calculates the reference metrics; individual rows are not stored. A recorded reference is not approved, certified or validated.</p>
          {!retired && <>
            <div className="dm-window-grid">
              <label htmlFor="pf-ref-start">Reference period start (UTC)<input id="pf-ref-start" type="date" value={refStart} onChange={e => setRefStart(e.target.value)}/></label>
              <label htmlFor="pf-ref-end">Reference period end (UTC)<input id="pf-ref-end" type="date" value={refEnd} onChange={e => setRefEnd(e.target.value)}/></label>
            </div>
            <label className="dm-file" htmlFor="pf-ref-file">Labelled reference dataset (.csv)<input id="pf-ref-file" type="file" accept=".csv,text/csv" disabled={busy !== null} onChange={e => { void pick(e.target.files?.[0] ?? null, setRefFile, () => setRefResult(null)); }}/></label>
            <PreviewLine picked={refFile} preview={refPreview}/>
            <button className="cc-btn primary" disabled={busy !== null || !refPreview?.ok || refPreview.missing.length > 0} onClick={() => { void recordReference(); }}>{busy === 'reference' ? 'Calculating…' : 'Record performance reference'}</button>
          </>}
          <div role="status">{refResult && (refResult.ok
            ? <div className="dm-result"><p className="cc-info-strip cc-risk-confirm">✓ {refResult.replayed ? 'Reference already recorded' : `${REFERENCE_LABEL_TEXT} saved`}: {refResult.reference.referenceId} (version {refResult.reference.referenceVersion}, {refResult.reference.evaluatedCount} of {refResult.reference.recordCount} rows evaluated, SHA-256 <code className="ev-hash">{refResult.reference.sourceSha256}</code>). Not approved or independently validated.</p>
              <MetricCards metrics={refResult.reference.metrics} reference={null} ids={refResult.reference.taskType === 'BINARY_CLASSIFICATION' ? CLASSIFICATION_METRICS : REGRESSION_METRICS}/></div>
            : <div className="cc-info-strip pulse-warn">⚠ {refResult.messages[0]}{refResult.messages.length > 1 && <ul>{refResult.messages.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>
          {!refResult && config.activeReference && <p className="pulse-fine">Active: {config.activeReference.referenceId} · {config.activeReference.sourceName} · {config.activeReference.evaluatedCount} labelled rows · recorded {stamp(config.activeReference.recordedAt)} by an unverified local user. Recording a new reference keeps the earlier ones.</p>}
        </section>
        <section className="chg-card" aria-labelledby="pf-win-title">
          <h4 id="pf-win-title">Labelled evaluation window</h4>
          {!config.activeReference ? <p className="cc-empty">Record a performance reference for the current configuration before submitting an evaluation window.</p> : retired ? null : <>
            <p className="pulse-fine">Compared with reference {config.activeReference.referenceId} under configuration revision {config.revision}. Fewer than {config.minimumSamples.evaluation} labelled rows, or groups below the minimum support, are reported as insufficient — never as passing.</p>
            <div className="dm-window-grid">
              <label htmlFor="pf-win-start">Period start (UTC)<input id="pf-win-start" type="date" value={winStart} onChange={e => setWinStart(e.target.value)}/></label>
              <label htmlFor="pf-win-end">Period end (UTC)<input id="pf-win-end" type="date" value={winEnd} onChange={e => setWinEnd(e.target.value)}/></label>
            </div>
            <label className="dm-file" htmlFor="pf-win-file">Labelled current dataset (.csv)<input id="pf-win-file" type="file" accept=".csv,text/csv" disabled={busy !== null} onChange={e => { void pick(e.target.files?.[0] ?? null, setWinFile, () => setWinResult(null)); }}/></label>
            <PreviewLine picked={winFile} preview={winPreview}/>
            <button className="cc-btn primary" disabled={busy !== null || !winPreview?.ok || winPreview.missing.length > 0} onClick={() => { void submitWindow(); }}>{busy === 'window' ? 'Evaluating…' : 'Submit and evaluate window'}</button>
          </>}
          <div role="status">{winResult && (winResult.ok
            ? <p className={'cc-info-strip ' + (winResult.data.evaluation.overallStatus === 'NO_THRESHOLD_BREACH' ? 'cc-risk-confirm' : 'pulse-warn')}>{winResult.data.replayed ? 'Already evaluated' : 'Evaluated'} {winResult.data.evaluation.evaluationId}: {overallLabel(winResult.data.evaluation.overallStatus)} · {winResult.data.evaluation.evaluatedCount} of {winResult.data.evaluation.recordCount} rows evaluated. {winResult.data.monitoring.triggered ? `Governance Monitoring evaluated the stored findings (${winResult.data.monitoring.runId}: ${winResult.data.monitoring.newAlerts ?? 0} new, ${winResult.data.monitoring.clearedAlerts ?? 0} cleared alert(s)).` : winResult.data.monitoring.reason}</p>
            : <div className="cc-info-strip pulse-warn">⚠ {winResult.messages[0]}{winResult.messages.length > 1 && <ul>{winResult.messages.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>
        </section>
      </div>}

      {evalId && <section className="dm-dashboard" aria-labelledby="pf-eval-title">
        <h4 id="pf-eval-title" ref={dashRef} tabIndex={-1}>Performance &amp; fairness evaluation {ev ? <code>{ev.evaluationId}</code> : evalId}</h4>
        {detailPhase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {detail.message} <button className="cc-btn text" onClick={() => { void loadDetail(evalId); }}>Retry</button></div>}
        {!ev && detailPhase === 'loading' && <p className="pulse-fine" role="status">Loading evaluation…</p>}
        {ev && <>
          <p className="dm-eval-meta"><PerfBadge status={ev.overallStatus}/> <span>Period {day(ev.periodStart)} – {day(ev.periodEnd)} (UTC) · {ev.evaluatedCount} of {ev.recordCount} rows evaluated (label coverage {formatPct(ev.labelCoverage)}) · model {ev.modelVersion} · configuration revision {ev.configurationRevision} · reference {ev.referenceId} · evaluated {stamp(ev.evaluatedAt)}</span></p>
          <p className="pulse-fine">Data source {ev.sourceName} · SHA-256 <code className="ev-hash">{ev.sourceSha256}</code> · {count('THRESHOLD_EXCEEDED')} threshold(s) exceeded · {count('NO_THRESHOLD_BREACH')} within threshold · {count('INSUFFICIENT_DATA') + count('NOT_EVALUABLE')} not evaluated. Thresholds shown are those recorded with this evaluation.</p>
          {breachList(ev.findings).length > 0 && <div className="dm-contrib" role="group" aria-labelledby="pf-breach-title"><b id="pf-breach-title">Configured thresholds exceeded</b> <small>(ranked by value ÷ threshold)</small>
            <ol>{breachList(ev.findings).map(f => <li key={f.checkKey}><button className="cc-btn text" onClick={() => setFindingKey(f.checkKey)}>{metricLabel(f.metricId)}{f.groupValue ? ` · ${f.groupValue} vs ${f.referenceGroup}` : ''}</button> · {comparisonText(f)} ({thresholdText(f)})</li>)}</ol></div>}

          <h5 className="pf-h5">Model performance</h5>
          <div className="pf-perf-grid">
            {binary && ev.summary.confusion && <ConfusionMatrix c={ev.summary.confusion} labels={evRev?.labels ?? null} caption={`Confusion matrix (${ev.evaluatedCount} evaluated observations)`}/>}
            <MetricCards metrics={ev.metrics} reference={evRef?.metrics ?? null} ids={binary ? CLASSIFICATION_METRICS : REGRESSION_METRICS}/>
          </div>
          {!binary && ev.summary.regression && <p className="pulse-fine">Unit: {ev.summary.regression.unit} (MSE in {ev.summary.regression.unit}²). Actual range {formatValue(ev.summary.regression.actualRange?.min)} – {formatValue(ev.summary.regression.actualRange?.max)}; prediction range {formatValue(ev.summary.regression.predictionRange?.min)} – {formatValue(ev.summary.regression.predictionRange?.max)}.</p>}
          <FindingTable title="Reference / current comparison" caption={`Performance comparisons of evaluation ${ev.evaluationId} with reference ${ev.referenceId}`} findings={perfFindings} selected={findingKey} onInspect={setFindingKey} fairness={false}/>

          {ev.groups && ev.groups.length > 0 && <>
            <h5 className="pf-h5">Subgroup fairness <small>({ev.summary.groupCoverage?.field} · reference group {ev.summary.groupCoverage?.referenceGroup})</small></h5>
            <p className="pulse-fine">{FAIRNESS_NOTE}</p>
            {ev.groups.some(g => Object.values(g.rates).some(r => r.status !== 'EVALUATED')) && <p className="cc-info-strip pulse-warn" role="note">◌ Insufficient subgroup support: at least one group did not meet the configured minimum ({ev.summary.groupCoverage?.minimumSupport.groupObservations} observations; {ev.summary.groupCoverage?.minimumSupport.rateDenominator} actual positives / negatives per rate). Those comparisons are not evaluated and are not treated as equal.</p>}
            <ScrollRegion label="Per-group confusion matrices"><table className="cc-table pf-groups-table">
              <caption className="cc-sr">Per-group sample sizes and confusion matrices</caption>
              <thead><tr><th scope="col">GROUP</th><th scope="col">N</th><th scope="col">ACTUAL +</th><th scope="col">ACTUAL −</th><th scope="col">PREDICTED +</th><th scope="col">TP</th><th scope="col">FN</th><th scope="col">FP</th><th scope="col">TN</th></tr></thead>
              <tbody>{ev.groups.map(g => <tr key={g.group}><td><b>{g.group}</b>{g.isReference && <small> reference</small>}</td><td>{g.observations}</td><td>{g.actualPositive}</td><td>{g.actualNegative}</td><td>{g.predictedPositive}</td><td>{g.confusion.tp}</td><td>{g.confusion.fn}</td><td>{g.confusion.fp}</td><td>{g.confusion.tn}</td></tr>)}</tbody>
            </table></ScrollRegion>
            {ev.summary.groupCoverage && (ev.summary.groupCoverage.missingGroup + ev.summary.groupCoverage.unrecognized) > 0 && <p className="pulse-fine">{ev.summary.groupCoverage.missingGroup} row(s) without a group value and {ev.summary.groupCoverage.unrecognized} with an unrecognized value count towards overall performance only.</p>}
            <GroupRateChart groups={ev.groups}/>
            <FindingTable title="Calculated disparities" caption={`Group disparities of evaluation ${ev.evaluationId}`} findings={fairFindings} selected={findingKey} onInspect={setFindingKey} fairness/>
            {(ev.summary.comparisons ?? []).length > 0 && <p className="pulse-fine">Equalized-odds diagnostic (maximum of the TPR and FPR differences, not thresholded): {(ev.summary.comparisons ?? []).map(c => `${c.group}: ${c.EQUALIZED_ODDS_MAX?.status === 'EVALUATED' ? formatValue(c.EQUALIZED_ODDS_MAX.value) : 'not evaluated'}`).join('; ')}. A single aggregate does not establish equalized odds for every population.</p>}
          </>}
          {ev.taskType === 'BINARY_CLASSIFICATION' && !ev.groups?.length && <p className="pulse-fine">Subgroup fairness: {overallLabel(ev.fairnessStatus)}.</p>}

          {selected && <section className="dm-drill" aria-labelledby="pf-drill-title">
            <div className="ga-detail-head"><h5 id="pf-drill-title" ref={drillRef} tabIndex={-1}>{metricLabel(selected.metricId)}{selected.groupValue ? ` · ${selected.groupValue} vs ${selected.referenceGroup}` : ''}</h5><button className="cc-btn subtle" onClick={() => setFindingKey(null)}>Close</button></div>
            <dl className="pulse-facts">
              <div><dt>Outcome</dt><dd><PerfBadge status={selected.outcome} disparity={selected.checkType === 'FAIRNESS_DISPARITY'}/>{selected.reason && <small>{selected.reason}</small>}</dd></div>
              <div><dt>Calculated value</dt><dd>{comparisonText(selected)} <small>{COMPARISON_LABELS[selected.comparison]} · configured internal threshold: {thresholdText(selected)} · method {selected.metricVersion}</small></dd></div>
              <div><dt>Formula</dt><dd>{METRIC_FORMULAS[selected.metricId] ?? selected.metricId}{selected.checkType === 'PERFORMANCE_COMPARISON' && <small>{selected.comparison === 'ABSOLUTE_DECREASE' ? 'deterioration = reference − current (absolute proportion points)' : selected.comparison === 'RELATIVE_INCREASE' ? 'relative increase = (current − reference) / reference' : 'current value compared with an absolute bound in outcome units'}</small>}</dd></div>
              <div><dt>Values compared</dt><dd>{selected.checkType === 'FAIRNESS_DISPARITY' ? `group ${formatValue(selected.currentValue)} · reference group ${formatValue(selected.referenceValue)}` : `current ${formatValue(selected.currentValue)} · reference ${formatValue(selected.referenceValue)}`}</dd></div>
              {selected.detail && selected.checkType === 'FAIRNESS_DISPARITY' && <div><dt>Raw counts</dt><dd>{selected.groupValue}: {selected.detail.group?.numerator} / {selected.detail.group?.denominator} · {selected.referenceGroup}: {selected.detail.reference?.numerator} / {selected.detail.reference?.denominator} <small>{RATE_LABELS[selected.detail.rate as 'SELECTION_RATE'] ?? selected.detail.rate}; groups of {selected.detail.groupObservations} and {selected.detail.referenceObservations} observations; minimum support {selected.detail.required}</small></dd></div>}
              {selected.detail && selected.checkType === 'PERFORMANCE_COMPARISON' && <div><dt>Raw counts</dt><dd>current {selected.detail.current?.numerator ?? '—'} / {selected.detail.current?.denominator ?? '—'} · reference {selected.detail.reference?.numerator ?? '—'} / {selected.detail.reference?.denominator ?? '—'} <small>{selected.detail.unit}</small></dd></div>}
              <div><dt>Provenance</dt><dd>Evaluation {ev.evaluationId} · window {ev.windowId} · model {ev.modelVersion} · configuration revision {selected.configurationRevision} · reference {selected.referenceId} <small>dataset SHA-256 {ev.sourceSha256.slice(0, 16)}…</small></dd></div>
            </dl>
            <p className="pulse-fine dm-limits"><b>Interpretation limits.</b> {selected.checkType === 'FAIRNESS_DISPARITY' ? FAIRNESS_NOTE : 'A performance finding compares supplied labelled data with a recorded reference; it depends on how representative both datasets are and is not proof of model failure or business impact.'} {LABEL_STATEMENT} {THRESHOLD_NOTE}</p>
          </section>}
          {ev.summary.limitations.length > 0 && <details className="pf-limits"><summary>Evaluation limitations ({ev.summary.limitations.length})</summary><ul>{ev.summary.limitations.map(l => <li key={l}>{l}</li>)}</ul></details>}
        </>}
      </section>}

      <section className="dm-history" aria-labelledby="pf-history-title">
        <h4 id="pf-history-title" tabIndex={-1}>Evaluation history</h4>
        {history.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {history.message}</div>}
        {history.data && (history.data.evaluations.length === 0 ? <p className="cc-empty">No labelled evaluation windows have been evaluated for this system.</p>
          : <ScrollRegion label="Performance evaluation history"><table className="cc-table dm-history-table">
            <caption className="cc-sr">Performance and fairness evaluations, newest first</caption>
            <thead><tr><th scope="col">EVALUATION</th><th scope="col">PERIOD</th><th scope="col">MODEL</th><th scope="col">ROWS</th><th scope="col">PERFORMANCE</th><th scope="col">FAIRNESS</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
            <tbody>{history.data.evaluations.map(e => <tr key={e.evaluationId} className={evalId === e.evaluationId ? 'ga-row-selected' : undefined}>
              <td><div className="mon-cell"><code>{e.evaluationId}</code><small>{TASK_LABELS[e.taskType]} · {stamp(e.submittedAt)}</small></div></td>
              <td>{day(e.periodStart)} – {day(e.periodEnd)}</td><td>{e.modelVersion} <small>rev {e.configurationRevision}</small></td><td>{e.evaluatedCount}/{e.recordCount}</td>
              <td><PerfBadge status={e.performanceStatus}/></td><td>{e.fairnessStatus === 'NOT_CONFIGURED' ? <span className="pulse-fine">Not configured</span> : <PerfBadge status={e.fairnessStatus} disparity/>}</td>
              <td><button className="cc-btn text" onClick={() => { setEvalChoice(e.evaluationId); setTimeout(() => dashRef.current?.focus(), 0); }} aria-label={`View evaluation ${e.evaluationId}`}>View →</button></td>
            </tr>)}</tbody>
          </table></ScrollRegion>)}
        {history.data && history.data.page.total > history.data.evaluations.length && <p className="pulse-fine">Showing the {history.data.evaluations.length} most recent of {history.data.page.total} evaluations.</p>}
        <p className="pulse-fine">Stored in the local SQLite registry database (aggregates, group confusion matrices and digests only — no individual rows). Not tamper-proof; recorded by an unverified local user.</p>
      </section>
    </>}
  </section>;
}

function PreviewLine({picked, preview}: {picked: Picked; preview: Preview | null}) {
  if (!picked) return null;
  return <p className="dm-preview">Selected <b>{picked.name}</b> · {kb(picked.size)}{preview?.ok
    ? <> · {preview.rows} data rows · {preview.missing.length ? <span className="dm-bad">missing column(s): {preview.missing.join(', ')}</span> : 'all configured columns present'}
      {preview.unlabelled !== null && <> · label coverage {preview.labelled}/{preview.rows}{preview.unlabelled > 0 && <small> ({preview.unlabelled} without an outcome label — excluded, never imputed)</small>}</>}
      {preview.groupCounts && <> · groups: {Object.entries(preview.groupCounts).map(([g, n]) => `${g} ${n}`).join(', ')}{(preview.otherGroup ?? 0) > 0 && <small> · {preview.otherGroup} missing / other</small>}</>}</>
    : <span className="dm-bad"> · {preview?.message}</span>}</p>;
}

function FindingTable({title, caption, findings, selected, onInspect, fairness}: {title: string; caption: string; findings: Finding[]; selected: string | null; onInspect: (k: string) => void; fairness: boolean}) {
  if (!findings.length) return <p className="pulse-fine">{title}: no checks configured.</p>;
  return <><h6 className="pf-h6">{title}</h6><ScrollRegion label={title}><table className="cc-table dm-results pf-findings">
    <caption className="cc-sr">{caption}</caption>
    <thead><tr><th scope="col">{fairness ? 'METRIC · GROUP' : 'METRIC'}</th><th scope="col">{fairness ? 'GROUP VALUE' : 'REFERENCE'}</th><th scope="col">{fairness ? 'REFERENCE GROUP' : 'CURRENT'}</th><th scope="col">{fairness ? 'DISPARITY' : 'CHANGE'}</th><th scope="col">THRESHOLD</th><th scope="col">OUTCOME</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
    <tbody>{findings.map(f => <tr key={f.checkKey} className={selected === f.checkKey ? 'ga-row-selected' : undefined}>
      <td><b>{fairness ? FAIRNESS_LABELS[f.metricId] ?? f.metricId : METRIC_LABELS[f.metricId] ?? f.metricId}</b>{fairness && <small>{f.groupValue} vs {f.referenceGroup}</small>}</td>
      <td>{fairness ? formatValue(f.currentValue) : formatValue(f.referenceValue)}</td><td>{fairness ? formatValue(f.referenceValue) : formatValue(f.currentValue)}</td>
      <td>{comparisonText(f)}</td><td>{thresholdText(f)}</td>
      <td><PerfBadge status={f.outcome} disparity={fairness}/>{f.reason && <small className="dm-reason">{f.reason}</small>}</td>
      <td><button className="cc-btn text" onClick={() => onInspect(f.checkKey)} aria-label={`Inspect ${metricLabel(f.metricId)}${f.groupValue ? ` for ${f.groupValue}` : ''}`} aria-expanded={selected === f.checkKey}>Inspect →</button></td>
    </tr>)}</tbody>
  </table></ScrollRegion></>;
}
