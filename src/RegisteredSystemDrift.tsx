import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  BASELINE_LABEL_TEXT, breachRanking, classifyBaselineSaveOutcome, classifyConfigurationSaveOutcome, classifyEvaluationDetailOutcome, classifyEvaluationListOutcome, classifyOverviewOutcome,
  classifyWindowSaveOutcome, dateToUtc, DATASET_MAX_CHARS, DEFAULT_MINIMUM_SAMPLES, DEFAULT_NUMERIC_BINS, DEFAULT_THRESHOLDS, distributionRows, driftPath, EVALUATION_STATUS_LABELS, evaluationsPath,
  FEATURE_TYPE_LABELS, FEATURE_TYPES, formatRate, formatScore, INTERPRETATION_LIMITS, METRIC_LABELS, METRIC_SHORT, metricForType, OBSERVATIONAL_NOTE, outcomeLabel, overallLabel, PERFORMANCE_DRIFT_TEXT,
  PREDICTION_TYPES, previewCsv, THRESHOLD_NOTE, toCreateConfigurationRequest, toUpdateConfigurationRequest, validateConfigurationDraft,
} from './driftMonitoringClient.mjs';
import type {
  Baseline, Configuration, ConfigurationDraft, DistributionRow, Evaluation, EvaluationDetailResponse, EvaluationListResponse, FeatureProfile, FeatureResult, OverviewResponse, WindowSaveResponse,
} from './driftMonitoringClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-17 — Model & Data Drift Monitoring on a registered AI system's detail view. Configuration,
// baseline registration and monitoring windows are sent to the local API, which calculates every statistic
// (PSI, Jensen–Shannon divergence, missing-value rate shift) from the supplied synthetic data. The browser
// only previews a selected file (header and row count). Results are never shown as "healthy" or
// "compliant", a baseline is "recorded" (not approved), and drift alerts are created by the existing
// Governance Monitoring engine. Nothing here changes risk, controls, evidence, reviews or authorization.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Picked = {name: string; size: number; text: string} | null;
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'}); };
const day = (iso: string) => iso.slice(0, 10);
const kb = (n: number) => n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(1)} KB`;
const todayUtc = () => new Date().toISOString().slice(0, 10);
const daysAgoUtc = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const resultKey = (r: FeatureResult) => `${r.featureName}|${r.metricId}`;
async function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => reject(fr.error); fr.readAsText(file); });
}
const EMPTY_DRAFT: ConfigurationDraft = {modelName: '', modelVersion: '', purpose: '', features: [{name: '', type: 'NUMERIC'}], psi: String(DEFAULT_THRESHOLDS.psi), jsd: String(DEFAULT_THRESHOLDS.jsd),
  missingRateShift: String(DEFAULT_THRESHOLDS.missingRateShift), minBaseline: String(DEFAULT_MINIMUM_SAMPLES.baseline), minWindow: String(DEFAULT_MINIMUM_SAMPLES.window), numericBins: String(DEFAULT_NUMERIC_BINS)};
const draftFrom = (c: Configuration): ConfigurationDraft => ({modelName: c.modelName, modelVersion: c.modelVersion, purpose: c.purpose, features: c.features.map(f => ({name: f.name, type: f.type})),
  psi: String(c.thresholds.psi), jsd: String(c.thresholds.jsd), missingRateShift: String(c.thresholds.missingRateShift), minBaseline: String(c.minimumSamples.baseline), minWindow: String(c.minimumSamples.window), numericBins: String(c.numericBins)});
const FIELD_LABELS: Record<string, string> = {modelName: 'Model name', modelVersion: 'Model version', purpose: 'Monitoring purpose', features: 'Monitored features', thresholds: 'Thresholds', psi: 'PSI threshold', jsd: 'JSD threshold',
  missingRateShift: 'Missing-rate threshold', minimumSamples: 'Minimum samples', minBaseline: 'Baseline minimum', minWindow: 'Window minimum', numericBins: 'Numeric bins', changeReason: 'Change reason', dataset: 'Dataset',
  windowStart: 'Window start', windowEnd: 'Window end', sourceName: 'File name', form: 'Request', actor: 'Request', approval: 'Request', result: 'Request', baselineId: 'Baseline', configurationId: 'Configuration',
  expectedConfigurationRevision: 'Configuration', expectedRevision: 'Configuration', submissionKey: 'Request'};
const errorList = (e: Record<string, string> | null) => e ? Object.entries(e).map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`) : [];

export function OutcomeBadge({outcome}: {outcome: string}) {
  const kind = outcome === 'DRIFT_THRESHOLD_EXCEEDED' ? 'exceeded' : outcome === 'NO_DRIFT_DETECTED' ? 'none' : outcome === 'INSUFFICIENT_DATA' || outcome === 'PARTIALLY_EVALUATED' ? 'insufficient' : 'failed';
  const icon = kind === 'exceeded' ? '▲' : kind === 'none' ? '○' : kind === 'insufficient' ? '◌' : '✕';
  return <span className={'dm-outcome dm-outcome-' + kind}><span aria-hidden="true">{icon}</span> {overallLabel(outcome)}</span>;
}

/** Baseline vs current proportions as paired horizontal bars, with a legend and a table view. */
export function DistributionChart({rows, caption}: {rows: DistributionRow[]; caption: string}) {
  const max = Math.max(0.0001, ...rows.flatMap(r => [r.reference, r.current]));
  return <figure className="dm-chart">
    <figcaption><b>{caption}</b> <span className="dm-legend" aria-hidden="true"><span><i className="dm-key dm-key-ref"/>Recorded baseline</span><span><i className="dm-key dm-key-cur"/>Current window</span></span></figcaption>
    <div className="dm-bars" role="img" aria-label={`${caption}: ${rows.map(r => `${r.label} baseline ${formatRate(r.reference)}, current ${formatRate(r.current)}`).join('; ')}`}>
      {rows.map(r => <div className="dm-bar-row" key={r.label}>
        <span className="dm-bar-label">{r.label}</span>
        <span className="dm-bar-pair">
          <span className="dm-bar dm-bar-ref" style={{width: `${(r.reference / max) * 100}%`}} title={`${r.label} — baseline ${formatRate(r.reference)} (${r.referenceCount})`}/>
          <span className="dm-bar dm-bar-cur" style={{width: `${(r.current / max) * 100}%`}} title={`${r.label} — current ${formatRate(r.current)} (${r.currentCount})`}/>
        </span>
        <span className="dm-bar-vals">{formatRate(r.reference)} → <b>{formatRate(r.current)}</b></span>
      </div>)}
    </div>
    <details className="dm-table-view"><summary>Table view</summary>
      <ScrollRegion label={caption + ' table'}><table className="cc-table dm-table">
        <caption className="cc-sr">{caption}</caption>
        <thead><tr><th scope="col">BIN / CATEGORY</th><th scope="col">BASELINE COUNT</th><th scope="col">BASELINE %</th><th scope="col">CURRENT COUNT</th><th scope="col">CURRENT %</th><th scope="col">TERM</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.label}><td>{r.label}</td><td>{r.referenceCount}</td><td>{formatRate(r.reference)}</td><td>{r.currentCount}</td><td>{formatRate(r.current)}</td><td>{formatScore(r.contribution)}</td></tr>)}</tbody>
      </table></ScrollRegion>
    </details>
  </figure>;
}

function ProfileSummary({p}: {p: FeatureProfile}) {
  if (p.kind === 'NUMERIC') return <>{p.validCount} valid · {p.missingCount} missing · min {p.min} · max {p.max} · mean {formatScore(p.mean ?? null)} · median {p.median} · sd {formatScore(p.stdDev ?? null)}{p.constant ? ' · constant value' : ''} · {(p.bins ?? []).length} bins</>;
  return <>{p.validCount} valid · {p.missingCount} missing · {p.cardinality} categories: {(p.categories ?? []).slice(0, 6).map(c => `${c.value} ${formatRate(c.proportion)}`).join(', ')}{(p.categories ?? []).length > 6 ? ', …' : ''}</>;
}

interface Props {
  record: RegisteredSystem;
  /** Evaluation to open (e.g. arriving from a Governance Monitoring drift alert). */
  focusEvaluationId?: string | null;
  /** Called after a new window was evaluated (alerts may have changed). */
  onEvaluated?: () => void;
}

export default function RegisteredSystemDrift({record, focusEvaluationId = null, onEvaluated}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [overview, setOverview] = useState<Phase<OverviewResponse>>({phase: 'loading', data: null, message: ''});
  const [configId, setConfigId] = useState<string | null>(null);
  const [editor, setEditor] = useState<null | 'create' | 'edit'>(null);
  const [draft, setDraft] = useState<ConfigurationDraft>(EMPTY_DRAFT);
  const [reason, setReason] = useState('');
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<null | 'config' | 'baseline' | 'window'>(null);
  const [notice, setNotice] = useState<{text: string; error: boolean; n: number} | null>(null);
  const [baselineFile, setBaselineFile] = useState<Picked>(null);
  const [baselineResult, setBaselineResult] = useState<{ok: true; baseline: Baseline; replayed: boolean} | {ok: false; messages: string[]} | null>(null);
  const [windowFile, setWindowFile] = useState<Picked>(null);
  const [windowStart, setWindowStart] = useState(daysAgoUtc(7));
  const [windowEnd, setWindowEnd] = useState(todayUtc());
  const [versionEdit, setVersionEdit] = useState<{key: string; value: string} | null>(null);
  const [windowResult, setWindowResult] = useState<{ok: true; data: WindowSaveResponse} | {ok: false; messages: string[]} | null>(null);
  const [history, setHistory] = useState<Phase<EvaluationListResponse>>({phase: 'loading', data: null, message: ''});
  const [evalChoice, setEvalChoice] = useState<string | null>(null);
  const [detail, setDetail] = useState<Phase<EvaluationDetailResponse>>({phase: 'loading', data: null, message: ''});
  const [featureSel, setFeatureSel] = useState<{evalId: string; key: string} | null>(null);
  const keys = useRef<Record<string, string | null>>({config: null, baseline: null, window: null});
  const lock = useRef(false);
  const ovReq = useRef(0), histReq = useRef(0), detReq = useRef(0);
  const noticeRef = useRef<HTMLDivElement>(null), drillRef = useRef<HTMLHeadingElement>(null), dashRef = useRef<HTMLHeadingElement>(null);

  const loadOverview = useCallback(() => {
    const n = ++ovReq.current;
    return apiRequest<unknown>(driftPath(systemId)).then(o => {
      if (n !== ovReq.current) return;
      const r = classifyOverviewOutcome(o, systemId);
      setOverview(r.ok ? {phase: 'ready', data: r.result, message: ''} : s => ({phase: 'error', data: s.data, message: r.message}));
    });
  }, [systemId]);
  const loadHistory = useCallback(() => {
    const n = ++histReq.current;
    return apiRequest<unknown>(evaluationsPath(systemId)).then(o => {
      if (n !== histReq.current) return;
      const r = classifyEvaluationListOutcome(o, systemId);
      setHistory(r.ok ? {phase: 'ready', data: r.result, message: ''} : s => ({phase: 'error', data: s.data, message: r.message}));
    });
  }, [systemId]);
  const loadDetail = useCallback((id: string) => {
    const n = ++detReq.current;
    return apiRequest<unknown>(driftPath(systemId, 'evaluations', id)).then(o => {
      if (n !== detReq.current) return;
      const r = classifyEvaluationDetailOutcome(o, id);
      setDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);

  useEffect(() => { void loadOverview(); void loadHistory(); }, [loadOverview, loadHistory]);
  useEffect(() => () => { ovReq.current++; histReq.current++; detReq.current++; }, []);
  useEffect(() => { if (notice) noticeRef.current?.focus(); }, [notice]);

  const configs = useMemo(() => overview.data?.configurations ?? [], [overview.data]);
  const config = configs.find(c => c.configurationId === configId) ?? configs[0] ?? null;
  // The declared model version starts as the configured one; an edit applies to that configuration version only.
  const versionKey = config ? `${config.configurationId}|${config.modelVersion}` : '';
  const windowVersion = versionEdit && versionEdit.key === versionKey ? versionEdit.value : config?.modelVersion ?? '';
  // Shown evaluation: the user's choice, else the one requested by an alert, else the latest of the configuration.
  const evalId = evalChoice ?? focusEvaluationId ?? config?.latestEvaluation?.evaluationId ?? null;
  const featureKey = featureSel && featureSel.evalId === evalId ? featureSel.key : null;
  const setFeatureKey = (key: string | null) => setFeatureSel(key && evalId ? {evalId, key} : null);
  useEffect(() => { if (evalId) void loadDetail(evalId); }, [evalId, loadDetail]);
  useEffect(() => {
    if (!focusEvaluationId || detail.phase !== 'ready' || detail.data?.evaluation.evaluationId !== focusEvaluationId) return;
    const el = document.getElementById('dm-eval-title'); el?.scrollIntoView?.({block: 'start'});
  }, [focusEvaluationId, detail.phase, detail.data]);

  const announce = (text: string, error = false) => setNotice(c => ({text, error, n: (c?.n ?? 0) + 1}));

  function openEditor(kind: 'create' | 'edit') {
    keys.current.config = null; setServerErrors([]); setDraftErrors({}); setReason('');
    setDraft(kind === 'edit' && config ? draftFrom(config) : EMPTY_DRAFT); setEditor(kind);
  }
  async function saveConfig() {
    if (lock.current) return;
    const errs = validateConfigurationDraft(draft);
    if (editor === 'edit' && (reason.trim().length < 5 || reason.trim().length > 300)) errs.changeReason = 'Enter a change reason of 5–300 characters.';
    setDraftErrors(errs); setServerErrors([]);
    if (Object.keys(errs).length) { const k = Object.keys(errs)[0]; document.getElementById(k === 'features' ? 'dm-f-name-0' : 'dm-cfg-' + k)?.focus(); return; }
    lock.current = true; setBusy('config');
    keys.current.config = keys.current.config ?? crypto.randomUUID();
    try {
      const o = editor === 'edit' && config
        ? await apiRequest<unknown>(driftPath(systemId, 'configurations', config.configurationId), toUpdateConfigurationRequest(draft, config, reason, keys.current.config), {method: 'PATCH'})
        : await apiRequest<unknown>(driftPath(systemId, 'configurations'), toCreateConfigurationRequest(draft, keys.current.config));
      const r = classifyConfigurationSaveOutcome(o);
      if (!r.ok) { keys.current.config = null; setServerErrors([r.message, ...errorList(r.fieldErrors)]); return; }
      keys.current.config = null;
      const c = r.result.configuration;
      setEditor(null); setConfigId(c.configurationId);
      announce(`${r.result.replayed ? 'Configuration already saved' : editor === 'edit' ? `Configuration revision ${c.revision} recorded` : 'Monitoring configuration recorded'} for ${c.modelName} ${c.modelVersion}.${editor === 'edit' && !c.activeBaselineId ? ' The model version, features or binning changed, so a new baseline must be recorded before evaluating; earlier baselines and results are kept unchanged.' : ''} Risk, controls, evidence, reviews and authorization are unchanged.`);
      await loadOverview();
    } finally { lock.current = false; setBusy(null); }
  }

  async function pick(file: File | null, set: (p: Picked) => void, clear: () => void) {
    clear();
    if (!file) { set(null); return; }
    if (file.size > DATASET_MAX_CHARS * 2) { set({name: file.name, size: file.size, text: ''}); return; }
    try { set({name: file.name, size: file.size, text: await readText(file)}); } catch { set({name: file.name, size: file.size, text: ''}); }
  }
  const preview = (p: Picked) => p && config ? (p.text ? previewCsv(p.text, config.features) : {ok: false as const, message: 'The file could not be read or is larger than the demonstration limit.'}) : null;
  const baselinePreview = preview(baselineFile), windowPreview = preview(windowFile);

  async function recordBaseline() {
    if (lock.current || !config || !baselineFile || !baselinePreview?.ok) return;
    lock.current = true; setBusy('baseline'); setBaselineResult(null);
    keys.current.baseline = keys.current.baseline ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(driftPath(systemId, 'baselines'), {configurationId: config.configurationId, expectedConfigurationRevision: config.revision, modelVersion: config.modelVersion,
        sourceName: baselineFile.name, dataset: baselineFile.text, submissionKey: keys.current.baseline});
      const r = classifyBaselineSaveOutcome(o);
      keys.current.baseline = null;
      if (!r.ok) { setBaselineResult({ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return; }
      setBaselineResult({ok: true, baseline: r.result.baseline, replayed: r.result.replayed});
      await loadOverview();
    } finally { lock.current = false; setBusy(null); }
  }

  async function submitWindow() {
    if (lock.current || !config || !windowFile || !windowPreview?.ok) return;
    const start = dateToUtc(windowStart), end = dateToUtc(windowEnd);
    if (!start || !end) { setWindowResult({ok: false, messages: ['Enter a valid monitoring period (start and end dates).']}); return; }
    lock.current = true; setBusy('window'); setWindowResult(null);
    keys.current.window = keys.current.window ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(driftPath(systemId, 'windows'), {configurationId: config.configurationId, expectedConfigurationRevision: config.revision, baselineId: config.activeBaselineId,
        modelVersion: windowVersion.trim(), windowStart: start, windowEnd: end, sourceName: windowFile.name, dataset: windowFile.text, submissionKey: keys.current.window});
      const r = classifyWindowSaveOutcome(o);
      keys.current.window = null;
      if (!r.ok) { setWindowResult({ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return; }
      setWindowResult({ok: true, data: r.result});
      setEvalChoice(r.result.evaluation.evaluationId);
      await Promise.all([loadOverview(), loadHistory()]);
      onEvaluated?.();
      dashRef.current?.focus();
    } finally { lock.current = false; setBusy(null); }
  }

  // Only the evaluation that is currently selected is shown (a previous one is never shown in its place).
  const ev: Evaluation | null = detail.data && detail.data.evaluation.evaluationId === evalId ? detail.data.evaluation : null;
  const detailPhase = ev ? detail.phase : detail.phase === 'error' ? 'error' : 'loading';
  const selectedResult = ev && featureKey ? ev.results.find(r => resultKey(r) === featureKey) ?? null : null;
  useEffect(() => { if (featureKey) drillRef.current?.focus(); }, [featureKey]);
  const latest = config?.latestEvaluation ?? null;
  const exceedingLatest = latest ? latest.summary.featuresExceeding : 0;
  const predictions = config ? config.features.filter(f => PREDICTION_TYPES.includes(f.type)) : [];

  return <section className="chg-history dm-section" aria-labelledby="dm-section-title">
    <h3 id="dm-section-title" tabIndex={-1}>Model &amp; Data Drift Monitoring</h3>
    <p className="pulse-fine">Statistical comparison of a recorded reference dataset with current monitoring windows, calculated by the local API from the synthetic data you supply. {OBSERVATIONAL_NOTE}</p>
    <div ref={noticeRef} tabIndex={-1} role="status">{notice && <div className={'cc-info-strip ' + (notice.error ? 'pulse-warn' : 'cc-risk-confirm')}>{notice.error ? '⚠ ' : '✓ '}{notice.text}</div>}</div>
    {overview.phase === 'loading' && !overview.data && <p className="pulse-fine" role="status">Loading drift monitoring…</p>}
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Drift monitoring unavailable: {overview.message} <button className="cc-btn text" onClick={() => { void loadOverview(); }}>Retry</button></div>}

    {overview.data && <>
      <dl className="pulse-facts dm-facts">
        <div><dt>Monitored model</dt><dd>{config ? <>{config.modelName} <small>version {config.modelVersion}</small></> : 'Not configured'}</dd></div>
        <div><dt>Monitoring configuration</dt><dd>{config ? <>Revision {config.revision} · {config.features.length} monitored column(s) <small>{predictions.length ? `${predictions.length} prediction output(s): ${predictions.map(p => p.name).join(', ')}` : 'no prediction outputs configured'} · {config.configurationId}</small></> : 'None recorded'}</dd></div>
        <div><dt>{BASELINE_LABEL_TEXT}</dt><dd>{config?.activeBaseline ? <>Version {config.activeBaseline.baselineVersion} · {config.activeBaseline.rowCount} rows <small>{config.activeBaseline.baselineId} · {stamp(config.activeBaseline.recordedAt)} · not an approved baseline</small></> : config ? 'None recorded for the current configuration' : '—'}</dd></div>
        <div><dt>Latest evaluation</dt><dd>{latest ? <>{day(latest.windowStart)} – {day(latest.windowEnd)} <small>{latest.evaluationId} · submitted {stamp(latest.submittedAt)} · {latest.recordCount} rows</small></> : 'None recorded'}</dd></div>
        <div><dt>Drift status (latest window)</dt><dd>{latest ? <OutcomeBadge outcome={latest.overallStatus}/> : 'Not evaluated'}</dd></div>
        <div><dt>Features exceeding thresholds</dt><dd>{latest ? <>{exceedingLatest} of {latest.summary.featuresMonitored} <small>{latest.summary.featuresUnevaluable} not evaluable</small></> : '—'} {(history.data?.page.total ?? 0) > 0 && <a className="dm-link" href="#dm-history-title" onClick={e => { e.preventDefault(); const h = document.getElementById('dm-history-title'); h?.scrollIntoView?.({block: 'start'}); h?.focus(); }}>Evaluation history ↓</a>}</dd></div>
      </dl>
      <p className="dm-perf" role="note"><b>{PERFORMANCE_DRIFT_TEXT}.</b> Accuracy, precision, recall or degradation are not reported because no verified outcome labels exist.</p>

      <div className="cc-toolrow dm-toolrow">
        {configs.length > 1 && <label>Configuration <select value={config?.configurationId ?? ''} onChange={e => { setConfigId(e.target.value); setEvalChoice(null); setBaselineResult(null); setWindowResult(null); }}>
          {configs.map(c => <option key={c.configurationId} value={c.configurationId}>{c.modelName} {c.modelVersion} ({c.configurationId})</option>)}</select></label>}
        {!retired && editor === null && <>
          {config && <button id="dm-edit-config" className="cc-btn subtle" onClick={() => openEditor('edit')}>Edit configuration</button>}
          {configs.length < 5 && <button id="dm-new-config" className={'cc-btn ' + (config ? 'text' : 'primary')} onClick={() => openEditor('create')}>{config ? '+ Add configuration' : 'Configure drift monitoring'}</button>}
        </>}
        {retired && <p className="pulse-fine">Retired systems are read-only: drift monitoring records are kept but cannot be changed.</p>}
      </div>

      {editor && <form className="reg-form dm-form" aria-labelledby="dm-form-title" noValidate onSubmit={e => { e.preventDefault(); void saveConfig(); }}>
        <h4 id="dm-form-title">{editor === 'edit' ? `Edit monitoring configuration (new revision of ${config?.revision})` : 'New monitoring configuration'}</h4>
        <p className="pulse-fine">{THRESHOLD_NOTE} Columns are monitored only as you define them here: a column is a prediction output only if you mark it as one, and nothing is classified as a protected attribute or identifier. Do not use sensitive personal data.</p>
        <div className="reg-grid">
          <label htmlFor="dm-cfg-modelName">Model name <span aria-hidden="true">*</span><input id="dm-cfg-modelName" value={draft.modelName} onChange={e => setDraft({...draft, modelName: e.target.value})} aria-invalid={!!draftErrors.modelName}/>{draftErrors.modelName && <span className="reg-error">{draftErrors.modelName}</span>}</label>
          <label htmlFor="dm-cfg-modelVersion">Model version <span aria-hidden="true">*</span><input id="dm-cfg-modelVersion" value={draft.modelVersion} onChange={e => setDraft({...draft, modelVersion: e.target.value})} aria-invalid={!!draftErrors.modelVersion}/>{draftErrors.modelVersion && <span className="reg-error">{draftErrors.modelVersion}</span>}</label>
        </div>
        <label htmlFor="dm-cfg-purpose">Monitoring purpose <span aria-hidden="true">*</span><textarea id="dm-cfg-purpose" rows={2} value={draft.purpose} onChange={e => setDraft({...draft, purpose: e.target.value})} aria-invalid={!!draftErrors.purpose}/>{draftErrors.purpose && <span className="reg-error">{draftErrors.purpose}</span>}</label>
        <fieldset className="dm-features" aria-describedby={draftErrors.features ? 'dm-cfg-features-err' : undefined}>
          <legend>Monitored columns <small>(column names must match the CSV header exactly)</small></legend>
          {draft.features.map((f, i) => <div className="dm-feature-row" key={i}>
            <label htmlFor={`dm-f-name-${i}`}><span className="cc-sr">Column {i + 1} name</span><input id={`dm-f-name-${i}`} placeholder="e.g. income" value={f.name} onChange={e => setDraft({...draft, features: draft.features.map((x, j) => j === i ? {...x, name: e.target.value} : x)})}/></label>
            <label htmlFor={`dm-f-type-${i}`}><span className="cc-sr">Column {i + 1} type</span><select id={`dm-f-type-${i}`} value={f.type} onChange={e => setDraft({...draft, features: draft.features.map((x, j) => j === i ? {...x, type: e.target.value} : x)})}>
              {FEATURE_TYPES.map(t => <option key={t} value={t}>{FEATURE_TYPE_LABELS[t]}</option>)}</select></label>
            <span className="dm-metric">{METRIC_SHORT[metricForType(f.type)]} + missing-rate shift</span>
            <button type="button" className="cc-btn text" disabled={draft.features.length <= 1} onClick={() => setDraft({...draft, features: draft.features.filter((_, j) => j !== i)})} aria-label={`Remove column ${f.name || i + 1}`}>Remove</button>
          </div>)}
          {draft.features.length < 20 && <button type="button" className="cc-btn subtle" onClick={() => setDraft({...draft, features: [...draft.features, {name: '', type: 'NUMERIC'}]})}>+ Add column</button>}
          {draftErrors.features && <p id="dm-cfg-features-err" className="reg-error" role="alert">{draftErrors.features}</p>}
        </fieldset>
        <div className="dm-thresholds">
          {([['psi', 'PSI threshold (numeric)'], ['jsd', 'JSD threshold (categorical)'], ['missingRateShift', 'Missing-rate shift threshold'], ['minBaseline', 'Baseline minimum rows'], ['minWindow', 'Window minimum rows'], ['numericBins', 'Numeric bins']] as const).map(([k, l]) =>
            <label key={k} htmlFor={'dm-cfg-' + k}>{l}<input id={'dm-cfg-' + k} inputMode="decimal" value={draft[k]} onChange={e => setDraft({...draft, [k]: e.target.value})} aria-invalid={!!draftErrors[k]}/>{draftErrors[k] && <span className="reg-error">{draftErrors[k]}</span>}</label>)}
        </div>
        {editor === 'edit' && <label htmlFor="dm-cfg-changeReason">Change reason <span aria-hidden="true">*</span><input id="dm-cfg-changeReason" value={reason} onChange={e => setReason(e.target.value)} aria-invalid={!!draftErrors.changeReason}/>{draftErrors.changeReason && <span className="reg-error">{draftErrors.changeReason}</span>}
          <span className="reg-hint">A new revision is recorded; earlier revisions, baselines and results are kept. Changing the model version, columns or bins requires a new baseline.</span></label>}
        {serverErrors.length > 0 && <div className="cc-info-strip pulse-warn" role="alert">⚠ {serverErrors[0]}{serverErrors.length > 1 && <ul>{serverErrors.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>}
        <div className="dm-actions"><button type="submit" className="cc-btn primary" disabled={busy !== null}>{busy === 'config' ? 'Saving…' : editor === 'edit' ? 'Record new revision' : 'Save configuration'}</button>
          <button type="button" className="cc-btn subtle" onClick={() => { setEditor(null); document.getElementById(editor === 'edit' ? 'dm-edit-config' : 'dm-new-config')?.focus(); }}>Cancel</button></div>
      </form>}

      {config && !editor && <div className="chg-sections dm-cards">
        <section className="chg-card" aria-labelledby="dm-baseline-title">
          <h4 id="dm-baseline-title">Reference baseline</h4>
          <p className="pulse-fine">Upload a synthetic CSV with a header row containing every configured column ({config.features.map(f => f.name).join(', ')}). At least {config.minimumSamples.baseline} rows. Empty cells are missing values. The server calculates the distributions; individual rows are not stored.</p>
          {!retired && <>
            <label className="dm-file" htmlFor="dm-baseline-file">Reference dataset (.csv)<input id="dm-baseline-file" type="file" accept=".csv,text/csv" disabled={busy !== null} onChange={e => { void pick(e.target.files?.[0] ?? null, setBaselineFile, () => setBaselineResult(null)); }}/></label>
            {baselineFile && <p className="dm-preview">Selected <b>{baselineFile.name}</b> · {kb(baselineFile.size)}{baselinePreview?.ok ? <> · {baselinePreview.rows} data rows · {baselinePreview.missing.length ? <span className="dm-bad">missing column(s): {baselinePreview.missing.join(', ')}</span> : 'all configured columns present'}{baselinePreview.ignored.length > 0 && <small> · ignored (not stored): {baselinePreview.ignored.join(', ')}</small>}</> : <span className="dm-bad"> · {baselinePreview?.message}</span>}</p>}
            <button className="cc-btn primary" disabled={busy !== null || !baselinePreview?.ok || baselinePreview.missing.length > 0} onClick={() => { void recordBaseline(); }}>{busy === 'baseline' ? 'Calculating…' : 'Record monitoring baseline'}</button>
          </>}
          <div role="status">{baselineResult && (baselineResult.ok
            ? <div className="dm-result"><p className="cc-info-strip cc-risk-confirm">✓ {baselineResult.replayed ? 'Baseline already recorded' : 'Recorded Monitoring Baseline saved'}: {baselineResult.baseline.baselineId} (version {baselineResult.baseline.baselineVersion}, {baselineResult.baseline.rowCount} rows, SHA-256 <code className="ev-hash">{baselineResult.baseline.sourceSha256}</code>). Not an approved baseline.</p>
              <ul className="dm-profiles">{(baselineResult.baseline.distributions ?? []).map(p => <li key={p.featureName}><b>{p.featureName}</b> <small>({FEATURE_TYPE_LABELS[p.featureType]})</small>: <ProfileSummary p={p}/></li>)}</ul></div>
            : <div className="cc-info-strip pulse-warn">⚠ {baselineResult.messages[0]}{baselineResult.messages.length > 1 && <ul>{baselineResult.messages.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>
          {!baselineResult && config.activeBaseline && <p className="pulse-fine">Active: {config.activeBaseline.baselineId} · {config.activeBaseline.sourceName} · {config.activeBaseline.rowCount} rows · recorded {stamp(config.activeBaseline.recordedAt)} by an unverified local user. Recording a new baseline keeps the earlier ones.</p>}
        </section>
        <section className="chg-card" aria-labelledby="dm-window-title">
          <h4 id="dm-window-title">Current monitoring window</h4>
          {!config.activeBaseline ? <p className="cc-empty">Record a monitoring baseline for the current configuration before submitting a monitoring window.</p> : retired ? null : <>
            <p className="pulse-fine">Evaluated against baseline {config.activeBaseline.baselineId} with configuration revision {config.revision}. Windows with fewer than {config.minimumSamples.window} valid values are reported as Insufficient data, never as passing.</p>
            <div className="dm-window-grid">
              <label htmlFor="dm-win-start">Period start (UTC)<input id="dm-win-start" type="date" value={windowStart} onChange={e => setWindowStart(e.target.value)}/></label>
              <label htmlFor="dm-win-end">Period end (UTC)<input id="dm-win-end" type="date" value={windowEnd} onChange={e => setWindowEnd(e.target.value)}/></label>
              <label htmlFor="dm-win-version">Model version<input id="dm-win-version" value={windowVersion} onChange={e => setVersionEdit({key: versionKey, value: e.target.value})}/></label>
            </div>
            <label className="dm-file" htmlFor="dm-window-file">Current dataset (.csv)<input id="dm-window-file" type="file" accept=".csv,text/csv" disabled={busy !== null} onChange={e => { void pick(e.target.files?.[0] ?? null, setWindowFile, () => setWindowResult(null)); }}/></label>
            {windowFile && <p className="dm-preview">Selected <b>{windowFile.name}</b> · {kb(windowFile.size)}{windowPreview?.ok ? <> · {windowPreview.rows} data rows · {windowPreview.missing.length ? <span className="dm-bad">missing column(s): {windowPreview.missing.join(', ')}</span> : 'all configured columns present'}</> : <span className="dm-bad"> · {windowPreview?.message}</span>}</p>}
            <button className="cc-btn primary" disabled={busy !== null || !windowPreview?.ok || windowPreview.missing.length > 0} onClick={() => { void submitWindow(); }}>{busy === 'window' ? 'Evaluating…' : 'Submit and evaluate window'}</button>
          </>}
          <div role="status">{windowResult && (windowResult.ok
            ? <p className={'cc-info-strip ' + (windowResult.data.evaluation.overallStatus === 'NO_DRIFT_DETECTED' ? 'cc-risk-confirm' : 'pulse-warn')}>{windowResult.data.replayed ? 'Already evaluated' : 'Evaluated'} {windowResult.data.evaluation.evaluationId}: {overallLabel(windowResult.data.evaluation.overallStatus)} · {windowResult.data.evaluation.recordCount} rows · {windowResult.data.evaluation.summary.featuresExceeding} feature(s) exceeding thresholds. {windowResult.data.monitoring.triggered ? `Governance Monitoring evaluated the stored results (${windowResult.data.monitoring.runId}: ${windowResult.data.monitoring.newAlerts ?? 0} new, ${windowResult.data.monitoring.clearedAlerts ?? 0} cleared alert(s)).` : windowResult.data.monitoring.reason}</p>
            : <div className="cc-info-strip pulse-warn">⚠ {windowResult.messages[0]}{windowResult.messages.length > 1 && <ul>{windowResult.messages.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>
        </section>
      </div>}

      {evalId && <section className="dm-dashboard" aria-labelledby="dm-eval-title">
        <h4 id="dm-eval-title" ref={dashRef} tabIndex={-1}>Drift evaluation {ev ? <code>{ev.evaluationId}</code> : evalId}</h4>
        {detailPhase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {detail.message} {evalId && <button className="cc-btn text" onClick={() => { void loadDetail(evalId); }}>Retry</button>}</div>}
        {!ev && detailPhase === 'loading' && <p className="pulse-fine" role="status">Loading evaluation…</p>}
        {ev && <>
          <p className="dm-eval-meta"><OutcomeBadge outcome={ev.overallStatus}/> <span>Window {day(ev.windowStart)} – {day(ev.windowEnd)} (UTC) · {ev.recordCount} rows · model {ev.modelVersion} · configuration revision {ev.configurationRevision} · baseline {ev.baselineId} · evaluated {stamp(ev.evaluatedAt)} · {EVALUATION_STATUS_LABELS[ev.evaluationStatus]}</span></p>
          <p className="pulse-fine">Data source {ev.sourceName} · SHA-256 <code className="ev-hash">{ev.sourceSha256}</code>. This is a historical window for the period shown, not live production data.</p>
          {breachRanking(ev.results).length > 0 && <div className="dm-contrib" role="group" aria-labelledby="dm-contrib-title"><b id="dm-contrib-title">Columns contributing to the drift finding</b> <small>(ranked by score ÷ threshold)</small>
            <ol>{breachRanking(ev.results).map(r => <li key={resultKey(r)}><button className="cc-btn text" onClick={() => setFeatureKey(resultKey(r))}>{r.featureName}</button> · {METRIC_SHORT[r.metricId]} {formatScore(r.score)} ≥ {formatScore(r.threshold)} ({r.ratio.toFixed(1)}× threshold)</li>)}</ol></div>}
          <ScrollRegion label="Drift results by feature"><table className="cc-table dm-results">
            <caption className="cc-sr">Per-feature drift results of evaluation {ev.evaluationId}</caption>
            <thead><tr><th scope="col">COLUMN</th><th scope="col">TYPE</th><th scope="col">METRIC</th><th scope="col">SCORE</th><th scope="col">THRESHOLD</th><th scope="col">MISSING RATE</th><th scope="col">RESULT</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
            <tbody>{ev.results.map(r => <tr key={resultKey(r)} className={featureKey === resultKey(r) ? 'ga-row-selected' : undefined}>
              <td><b>{r.featureName}</b></td><td>{FEATURE_TYPE_LABELS[r.featureType]}</td><td>{METRIC_SHORT[r.metricId]}</td><td>{formatScore(r.score)}</td><td>{formatScore(r.threshold)}</td>
              <td>{formatRate(r.referenceMissingRate)} → {formatRate(r.currentMissingRate)}</td>
              <td><OutcomeBadge outcome={r.outcome}/>{r.reason && <small className="dm-reason">{r.reason}</small>}</td>
              <td><button className="cc-btn text" onClick={() => setFeatureKey(resultKey(r))} aria-label={`Inspect ${METRIC_SHORT[r.metricId]} result of ${r.featureName}`} aria-expanded={featureKey === resultKey(r)}>Inspect →</button></td>
            </tr>)}</tbody>
          </table></ScrollRegion>
          {selectedResult && <section className="dm-drill" aria-labelledby="dm-drill-title">
            <div className="ga-detail-head"><h5 id="dm-drill-title" ref={drillRef} tabIndex={-1}>{selectedResult.featureName} · {METRIC_LABELS[selectedResult.metricId]}</h5><button className="cc-btn subtle" onClick={() => setFeatureKey(null)}>Close</button></div>
            <dl className="pulse-facts">
              <div><dt>Result</dt><dd><OutcomeBadge outcome={selectedResult.outcome}/>{selectedResult.reason && <small>{selectedResult.reason}</small>}</dd></div>
              <div><dt>Calculated score</dt><dd>{formatScore(selectedResult.score)} <small>configured internal threshold {formatScore(selectedResult.threshold)} · method {selectedResult.metricVersion}</small></dd></div>
              <div><dt>Supporting counts</dt><dd>Baseline {selectedResult.referenceCount} · current {selectedResult.currentCount} <small>missing rate {formatRate(selectedResult.referenceMissingRate)} → {formatRate(selectedResult.currentMissingRate)}</small></dd></div>
              <div><dt>Monitoring period</dt><dd>{day(ev.windowStart)} – {day(ev.windowEnd)} <small>{ev.windowId}</small></dd></div>
              <div><dt>Method</dt><dd>{(overview.data?.methods?.[selectedResult.metricId]?.formula as string) ?? METRIC_LABELS[selectedResult.metricId]}</dd></div>
              {selectedResult.metricId === 'PSI' && <div><dt>Binning &amp; smoothing</dt><dd>Bins from the recorded baseline (with explicit below / above range bins); zero proportions → 0.0001 in both factors.{selectedResult.detail?.belowRangeCount !== undefined && <small>{selectedResult.detail.belowRangeCount} current value(s) below and {selectedResult.detail.aboveRangeCount} above the baseline range</small>}</dd></div>}
              {selectedResult.metricId === 'JSD' && <div><dt>Unseen categories</dt><dd>{selectedResult.detail?.unseenCategoryCount ?? 0} <small>categories absent from the baseline ({selectedResult.detail?.unseenCurrentCount ?? 0} current values) are compared with a baseline proportion of 0</small></dd></div>}
            </dl>
            {selectedResult.metricId === 'MISSING_RATE_SHIFT' && selectedResult.detail
              ? <DistributionChart caption={`Missing values of ${selectedResult.featureName}`} rows={[{label: 'Missing', reference: selectedResult.referenceMissingRate, current: selectedResult.currentMissingRate, referenceCount: Number(selectedResult.detail.referenceMissing), currentCount: Number(selectedResult.detail.currentMissing), contribution: selectedResult.score, unseen: false}]}/>
              : distributionRows(selectedResult).length > 0
                ? <DistributionChart caption={`Distribution of ${selectedResult.featureName}: baseline vs current (share of valid values)`} rows={distributionRows(selectedResult)}/>
                : <p className="cc-empty">No distribution comparison was calculated for this result ({outcomeLabel(selectedResult.outcome)}).</p>}
            <p className="pulse-fine dm-limits"><b>Interpretation limits.</b> {INTERPRETATION_LIMITS} {THRESHOLD_NOTE}</p>
          </section>}
        </>}
      </section>}

      <section className="dm-history" aria-labelledby="dm-history-title">
        <h4 id="dm-history-title" tabIndex={-1}>Evaluation history</h4>
        {history.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {history.message}</div>}
        {history.data && (history.data.evaluations.length === 0 ? <p className="cc-empty">No monitoring windows have been evaluated for this system.</p>
          : <ScrollRegion label="Drift evaluation history"><table className="cc-table dm-history-table">
            <caption className="cc-sr">Drift evaluations, newest first</caption>
            <thead><tr><th scope="col">EVALUATION</th><th scope="col">PERIOD</th><th scope="col">MODEL</th><th scope="col">ROWS</th><th scope="col">RESULT</th><th scope="col">EXCEEDING</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
            <tbody>{history.data.evaluations.map(e => <tr key={e.evaluationId} className={evalId === e.evaluationId ? 'ga-row-selected' : undefined}>
              <td><div className="mon-cell"><code>{e.evaluationId}</code><small>submitted {stamp(e.submittedAt)}</small></div></td>
              <td>{day(e.windowStart)} – {day(e.windowEnd)}</td><td>{e.modelVersion} <small>rev {e.configurationRevision}</small></td><td>{e.recordCount}</td>
              <td><OutcomeBadge outcome={e.overallStatus}/></td><td>{e.summary.featuresExceeding} of {e.summary.featuresMonitored}</td>
              <td><button className="cc-btn text" onClick={() => { setEvalChoice(e.evaluationId); setTimeout(() => dashRef.current?.focus(), 0); }} aria-label={`View evaluation ${e.evaluationId}`}>View →</button></td>
            </tr>)}</tbody>
          </table></ScrollRegion>)}
        {history.data && history.data.page.total > history.data.evaluations.length && <p className="pulse-fine">Showing the {history.data.evaluations.length} most recent of {history.data.page.total} evaluations.</p>}
        <p className="pulse-fine">Stored in the local SQLite registry database (aggregates and digests only — no individual rows). Not tamper-proof; recorded by an unverified local user.</p>
      </section>
    </>}
  </section>;
}
