import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  caPath, labelOf, CATEGORY_LABELS, APPLICABILITY_LABELS, HEALTH_LABELS, AREA_STATE_LABELS, FRESHNESS_LABELS, DIGEST_KIND_LABELS, CHANGE_LABELS, COMPARABILITY_LABELS, DUE_LABELS,
  METRIC_LABELS, METRIC_KEYS, BOUNDARY_NOTE, READ_ONLY_NOTE, COMPARISON_NOTE, METRICS_NOTE, FRESHNESS_NOTE,
  classifyChecksOutcome, classifyOverviewOutcome, classifyEvaluationListOutcome, classifyEvaluationDetailOutcome, classifyEvaluateOutcome, classifyObservationsOutcome,
  classifySourcesOutcome, classifyCompareOutcome, classifySystemOutcome, classifyOpenConcernsOutcome, downloadCaExport,
  categoryTone, healthTone, freshnessTone, changeTone, metricText, sourceLink, linkText,
} from './continuousAssuranceClient.mjs';
import type {
  ChecksResult, OverviewResult, EvaluationListResult, EvaluationDetail, EvaluateResult, ObservationsResult, SourcesResult, CompareResult, SystemResult, OpenConcernsResult,
  EvaluationSummary, Observation, SourceRef, SourceLink, Metric, Change,
} from './continuousAssuranceClient.d.mts';

// QUICKWIN-26 — Continuous Assurance workspace. Reads stored, immutable assurance evaluations and the live source
// records they cite. It never edits a source record: every link opens the authoritative workflow. No score, verdict
// or certification is shown; unknown is never displayed as success. Untrusted text is rendered as React text only.

type Phase<T> = {phase: 'idle' | 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Tab = 'overview' | 'coverage' | 'observations' | 'traceability' | 'concerns' | 'history' | 'system' | 'exports';
type Notice = {ok: boolean; text: string} | null;
const TABS: Array<[Tab, string]> = [['overview', 'A. Assurance overview'], ['coverage', 'B. Coverage'], ['observations', 'C. Observations'], ['traceability', 'D. Evidence traceability'],
  ['concerns', 'E. Open governance concerns'], ['history', 'F. History & comparison'], ['system', 'G. System assurance'], ['exports', 'H. Reports & exports']];
const IDLE = {phase: 'idle' as const, data: null, message: ''};
const LOADING = {phase: 'loading' as const, data: null, message: ''};
const PAGE = 50;
const stamp = (iso: string | null | undefined) => { if (!iso) return '—'; const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; };
const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 12) + '…' : '—');
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const entries = (labels: Readonly<Record<string, string>>) => Object.entries(labels) as Array<[string, string]>;
const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_');
/** UI state restored when returning from a source record (module memory; nothing is persisted). Entering from navigation starts fresh. */
const memory: {tab: Tab; evaluationId: string | null; systemId: string} = {tab: 'overview', evaluationId: null, systemId: ''};

type Classify<T> = (o: unknown) => {ok: true; result: T} | {ok: false; message: string};
/** Load a classified response into a state setter; a response that is no longer the latest request for its key is dropped. */
function fetchInto<T>(counters: Record<string, number>, k: string, path: string, classify: Classify<T>, set: (p: Phase<T>) => void) {
  const n = (counters[k] = (counters[k] ?? 0) + 1);
  set(LOADING as Phase<T>);
  return apiRequest<unknown>(path).then(o => {
    if (counters[k] !== n) return;
    const c = classify(o);
    set(c.ok ? {phase: 'ready', data: c.result, message: ''} : {phase: 'error', data: null, message: c.message});
  });
}
function Tone({tone, children}: {tone: string; children: React.ReactNode}) {
  const icon = tone === 'ok' ? '●' : tone === 'warn' ? '◌' : tone === 'bad' ? '▲' : '◇';
  return <span className={'tpr-tone tpr-tone-' + tone}><span aria-hidden="true">{icon}</span> {children}</span>;
}
function Select({id, label, value, options, onChange, blank}: {id: string; label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void; blank?: string}) {
  return <label htmlFor={id}>{label}<select id={id} value={value} onChange={e => onChange(e.target.value)}>{blank !== undefined && <option value="">{blank}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}
function Status<T>({p, what}: {p: Phase<T>; what: string}) {
  if (p.phase === 'loading') return <p className="pulse-fine" role="status">Loading {what}…</p>;
  if (p.phase === 'error') return <div className="cc-info-strip pulse-warn" role="alert">⚠ {p.message}</div>;
  return null;
}

export default function ContinuousAssurance({registeredName, systems, onOpenSource, returnFocusId, onReturnConsumed}: {
  registeredName: (id: string) => string | null;
  systems: Array<{id: string; name: string}>;
  onOpenSource: (link: SourceLink, returnId: string) => void;
  returnFocusId?: string | null;
  onReturnConsumed?: () => void;
}) {
  const [returning] = useState(() => Boolean(returnFocusId));
  const [tab, setTab] = useState<Tab>(returning ? memory.tab : 'overview');
  const [checks, setChecks] = useState<Phase<ChecksResult>>(LOADING);
  const [overview, setOverview] = useState<Phase<OverviewResult>>(LOADING);
  const [evals, setEvals] = useState<Phase<EvaluationListResult>>(LOADING);
  const [evalId, setEvalId] = useState<string | null>(returning ? memory.evaluationId : null);
  const [detail, setDetail] = useState<Phase<EvaluationDetail>>(IDLE);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [obsOffset, setObsOffset] = useState(0);
  const [obs, setObs] = useState<Phase<ObservationsResult>>(IDLE);
  const [openObs, setOpenObs] = useState<string | null>(null);
  const [srcOffset, setSrcOffset] = useState(0);
  const [srcSystem, setSrcSystem] = useState('');
  const [sources, setSources] = useState<Phase<SourcesResult>>(IDLE);
  const [concernSystem, setConcernSystem] = useState('');
  const [concerns, setConcerns] = useState<Phase<OpenConcernsResult>>(IDLE);
  // Comparison choice: defaults to the shown evaluation against its previous evaluation; a user choice applies to that shown evaluation only.
  const [cmpChoice, setCmpChoice] = useState<{for: string | null; base: string; target: string} | null>(null);
  const [cmp, setCmp] = useState<Phase<CompareResult>>(IDLE);
  const [systemId, setSystemId] = useState(returning ? memory.systemId : '');
  const [sysView, setSysView] = useState<Phase<SystemResult>>(IDLE);
  const [evaluator, setEvaluator] = useState('');
  const [scopeSystem, setScopeSystem] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [evalNotice, setEvalNotice] = useState<Notice>(null);
  const [exportSystem, setExportSystem] = useState('');
  const [exportNotice, setExportNotice] = useState<Notice>(null);
  const keyRef = useRef<{fingerprint: string; key: string} | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => { memory.tab = tab; }, [tab]);
  useEffect(() => { memory.evaluationId = evalId; }, [evalId]);
  useEffect(() => { memory.systemId = systemId; }, [systemId]);

  // Stale responses are ignored: each loader keeps a request counter and only the latest response is applied.
  const req = useRef<Record<string, number>>({});
  const load = useCallback(<T,>(k: string, path: string, classify: Classify<T>, set: (p: Phase<T>) => void) => fetchInto(req.current, k, path, classify, set), []);
  const loadChecks = useCallback(() => load('checks', caPath('checks'), classifyChecksOutcome, setChecks), [load]);
  const loadOverview = useCallback(() => load('ov', caPath('overview'), classifyOverviewOutcome, setOverview), [load]);
  const loadEvals = useCallback(() => load('evals', caPath('evaluations', undefined, undefined, {limit: '100'}), classifyEvaluationListOutcome, setEvals), [load]);
  const refresh = useCallback(() => Promise.all([loadOverview(), loadEvals()]), [loadOverview, loadEvals]);
  useEffect(() => { void loadChecks(); void refresh(); }, [loadChecks, refresh]);
  useEffect(() => () => { for (const k of Object.keys(req.current)) req.current[k]++; }, []);

  const evalList = useMemo(() => evals.data?.items ?? [], [evals.data]);
  // Default selection: the remembered evaluation if it still exists, else the latest enterprise evaluation, else the newest.
  const shownId = useMemo(() => {
    if (evalId && evalList.some(e => e.evaluationId === evalId)) return evalId;
    return evalList.find(e => e.scope.kind === 'ENTERPRISE')?.evaluationId ?? evalList[0]?.evaluationId ?? null;
  }, [evalId, evalList]);
  const shown = evalList.find(e => e.evaluationId === shownId) ?? null;

  useEffect(() => { if (shownId) void load('detail', caPath('evaluations', shownId), o => classifyEvaluationDetailOutcome(o, shownId), setDetail); }, [shownId, load]);
  useEffect(() => {
    if (!shownId) return;
    void load('obs', caPath('evaluations', shownId, 'observations', {...filters, limit: String(PAGE), offset: String(obsOffset)}), o => classifyObservationsOutcome(o, shownId), setObs);
  }, [shownId, filters, obsOffset, load]);
  useEffect(() => {
    if (!shownId || tab !== 'traceability') return;
    void load('src', caPath('evaluations', shownId, 'sources', {systemId: srcSystem, limit: String(PAGE), offset: String(srcOffset)}), o => classifySourcesOutcome(o, shownId), setSources);
  }, [shownId, srcSystem, srcOffset, tab, load]);
  const loadConcerns = useCallback(() => load('oc', caPath('open-concerns', undefined, undefined, {systemId: concernSystem}), classifyOpenConcernsOutcome, setConcerns), [concernSystem, load]);
  useEffect(() => { if (tab === 'concerns') void loadConcerns(); }, [tab, loadConcerns]);
  const loadSystem = useCallback(() => (systemId ? load('sys', caPath('systems', systemId), o => classifySystemOutcome(o, systemId), setSysView) : Promise.resolve()), [systemId, load]);
  useEffect(() => { if (tab === 'system') void loadSystem(); }, [tab, loadSystem]);
  const cmpBase = cmpChoice && cmpChoice.for === shownId ? cmpChoice.base : shown?.previousEvaluationId ?? '';
  const cmpTarget = cmpChoice && cmpChoice.for === shownId ? cmpChoice.target : shown?.evaluationId ?? '';
  const cmpShown = cmp.data && cmp.data.base.evaluationId === cmpBase && cmp.data.target.evaluationId === cmpTarget ? cmp.data : null;
  const sysShown = sysView.data && sysView.data.system.systemId === systemId ? sysView.data : null;

  // Return from a source record: restore the element that opened it once it is rendered again.
  useEffect(() => {
    if (!returnFocusId) return;
    let tries = 0;
    const t = setInterval(() => { const el = document.getElementById(returnFocusId); tries++; if (el || tries > 40) { clearInterval(t); el?.focus(); onReturnConsumed?.(); } }, 50);
    return () => clearInterval(t);
  }, [returnFocusId, onReturnConsumed]);

  function onTabKey(e: React.KeyboardEvent, i: number) {
    const n = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i - 1 + TABS.length) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (n < 0) return;
    e.preventDefault(); setTab(TABS[n][0]); tabRefs.current[TABS[n][0]]?.focus();
  }
  const sysName = (id: string | null) => (id ? `${registeredName(id) ?? 'AI system'} (${id})` : 'Enterprise');
  const scopeName = (e: {scope: {kind: string; systemId: string | null}}) => (e.scope.kind === 'ENTERPRISE' ? 'Enterprise' : sysName(e.scope.systemId));
  const evalLabel = (e: EvaluationSummary) => `${stamp(e.evaluatedAt)} · ${scopeName(e)} · ${labelOf(HEALTH_LABELS, e.health).split(' —')[0]} · ${e.evaluationId}`;
  const systemOptions = useMemo(() => systems.map(s => [s.id, `${s.name} (${s.id})`] as [string, string]), [systems]);
  const domainOptions = useMemo(() => Object.entries(checks.data?.domains ?? {}).map(([k, v]) => [k, `${k}. ${v}`] as [string, string]), [checks.data]);
  const checkOptions = useMemo(() => (checks.data?.checks ?? []).map(c => [c.checkId, `${c.checkId} — ${c.title}`] as [string, string]), [checks.data]);
  const checkTitle = (id: string) => checks.data?.checks.find(c => c.checkId === id)?.title ?? id;

  // ---- Evaluate now ------------------------------------------------------------------------------------------------
  async function evaluate(kind: 'ENTERPRISE' | 'AI_SYSTEM', sid: string, noticeKey: string) {
    if (busy) return;
    if (evaluator.trim().length < 2) { setEvalNotice({ok: false, text: 'Enter your declared name (unverified) before evaluating.'}); return; }
    if (kind === 'AI_SYSTEM' && !sid) { setEvalNotice({ok: false, text: 'Choose the AI system to evaluate.'}); return; }
    const scopeKey = kind === 'ENTERPRISE' ? 'ENTERPRISE' : sid;
    // Stale protection: the evaluation is based on the latest evaluation of this scope that this page has shown.
    const expected = evalList.find(e => e.scope.key === scopeKey)?.evaluationId ?? null;
    const body = {scope: kind === 'ENTERPRISE' ? {kind} : {kind, systemId: sid}, declaredEvaluator: evaluator.trim(), expectedLatestEvaluationId: expected, ...(note.trim() ? {note: note.trim()} : {})};
    const fp = JSON.stringify(body);
    if (keyRef.current?.fingerprint !== fp) keyRef.current = {fingerprint: fp, key: newKey()};
    setBusy(noticeKey); setEvalNotice(null);
    const o = classifyEvaluateOutcome(await apiRequest<unknown>(caPath('evaluations'), {...body, submissionKey: keyRef.current.key}));
    setBusy(null);
    if (!o.ok) {
      // A refused request keeps no key; a network failure keeps it so a retry replays instead of duplicating.
      if (o.code !== null) keyRef.current = null;
      const stale = o.code === 'CONTINUOUS_ASSURANCE_STALE_EVALUATION';
      setEvalNotice({ok: false, text: stale ? `Another evaluation of this scope was recorded (${o.currentLatestEvaluationId ?? 'unknown'}) after this page loaded. The history has been refreshed; review it, then evaluate again if still needed.` : o.message});
      if (stale) await refresh();
      return;
    }
    keyRef.current = null;
    const r = o.result as EvaluateResult;
    setEvalNotice({ok: true, text: `${r.replayed ? 'Already recorded (replayed)' : 'Evaluation recorded'}: ${r.evaluationId} — ${labelOf(HEALTH_LABELS, r.evaluation.health)}. ${r.evaluation.observationCount} observations, ${r.evaluation.counts.attention} needing human review. Integrity ${r.integrity.matches ? 'verified' : 'NOT verified'}. No source record was changed.`});
    setNote('');
    setEvalId(r.evaluationId); setObsOffset(0);
    await refresh();
    if (kind === 'AI_SYSTEM' && tab === 'system') await loadSystem();
  }
  const evaluateForm = (idp: string, kind: 'ENTERPRISE' | 'AI_SYSTEM', sid: string) => <div className="ca-evaluate" role="group" aria-labelledby={`${idp}-title`}>
    <h5 id={`${idp}-title`}>Evaluate now{kind === 'AI_SYSTEM' ? ' — this AI system' : ' — enterprise'}</h5>
    <p className="pulse-fine">{READ_ONLY_NOTE}</p>
    <div className="gom-toolbar">
      <label htmlFor={`${idp}-who`}>Your declared name (unverified)<input id={`${idp}-who`} value={evaluator} onChange={e => setEvaluator(e.target.value)} placeholder="e.g. Synthetic Assurance Analyst" autoComplete="off"/></label>
      {kind === 'AI_SYSTEM' && sid === '' && <Select id={`${idp}-sys`} label="AI system" value={scopeSystem} blank="Choose a system" options={systemOptions} onChange={setScopeSystem}/>}
      <label htmlFor={`${idp}-note`}>Note (optional)<input id={`${idp}-note`} value={note} onChange={e => setNote(e.target.value)} maxLength={500} autoComplete="off"/></label>
      <button id={`${idp}-run`} className="cc-btn" disabled={busy !== null} onClick={() => { void evaluate(kind, sid || scopeSystem, idp); }}>{busy === idp ? 'Evaluating…' : 'Evaluate now'}</button>
    </div>
    {evalNotice && busy === null && <div className={'cc-info-strip' + (evalNotice.ok ? '' : ' pulse-warn')} role={evalNotice.ok ? 'status' : 'alert'}>{evalNotice.ok ? '✓' : '⚠'} {evalNotice.text}</div>}
  </div>;

  // ---- shared fragments --------------------------------------------------------------------------------------------
  const metricRow = (key: string, m: Metric | undefined) => m && <div key={key}><dt>{METRIC_LABELS[key] ?? key}</dt><dd><b>{metricText(m)}</b><small>{m.population}</small></dd></div>;
  const open = (link: SourceLink, returnId: string) => onOpenSource(link, returnId);
  const linkButton = (link: SourceLink | null, id: string) => link && <button id={id} className="cc-btn text" onClick={() => open(link, id)}>{linkText(link)}</button>;
  const sourceRow = (r: SourceRef, systemOfObservation: string | null, idp: string) => {
    const link = sourceLink(r, systemOfObservation);
    return <tr key={idp}>
      <td>{r.sourceType}<small>{r.sourceModule ?? '—'}{r.recordedLabel ? ` · ${r.recordedLabel}` : ''}</small>{r.sourceId && <code>{r.sourceId}</code>}</td>
      <td>{r.revisionToken ?? '—'}<small>{r.recordedState ?? ''}{r.recordedAt ? ` · ${stamp(r.recordedAt)}` : ''}</small></td>
      <td>{labelOf(DIGEST_KIND_LABELS, r.digestKind)}{r.digest && <small><code title={r.digest}>{short(r.digest)}</code></small>}</td>
      <td>{r.freshness ? <Tone tone={freshnessTone(r.freshness)}>{labelOf(FRESHNESS_LABELS, r.freshness)}</Tone> : '—'}{r.currentRevisionToken && r.currentRevisionToken !== r.revisionToken && <small>now {r.currentRevisionToken}</small>}
        {r.availability !== 'AVAILABLE' && <small>{labelOf(AREA_STATE_LABELS, r.availability)} at evaluation</small>}</td>
      <td>{linkButton(link, `${idp}-open`)}</td>
    </tr>;
  };
  const sourceTable = (refs: SourceRef[], systemOfObservation: string | null, idp: string, label: string) => <ScrollRegion label={label}><table className="dm-table tpr-table">
    <thead><tr><th scope="col">Source record</th><th scope="col">Pinned revision</th><th scope="col">Digest</th><th scope="col">Freshness now</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
    <tbody>{refs.map((r, i) => sourceRow(r, systemOfObservation, `${idp}-${i}`))}</tbody></table></ScrollRegion>;
  const observationTable = (items: Observation[], idp: string, label: string) => items.length === 0 ? null : <ScrollRegion label={label}><table className="dm-table tpr-table ca-obs">
    <thead><tr><th scope="col">Check</th><th scope="col">System · subject</th><th scope="col">Observation</th><th scope="col">Rationale</th><th scope="col">Sources</th></tr></thead>
    <tbody>{items.map(o => { const id = `${idp}-${safeId(o.observationId)}`; const changed = o.sources.filter(s => s.freshness && s.freshness !== 'CURRENT_AT_EVALUATION').length; return [
      <tr key={o.observationId}>
        <td><b>{o.checkId}</b><small>{checkTitle(o.checkId)}</small></td>
        <td>{o.systemId ? sysName(o.systemId) : 'Enterprise'}<small>{o.subjectType}{o.subjectId && o.subjectId !== o.systemId ? ` · ${o.subjectId}` : ''}</small></td>
        <td><Tone tone={categoryTone(o.category)}>{labelOf(CATEGORY_LABELS, o.category)}</Tone><small>{o.condition} · {labelOf(APPLICABILITY_LABELS, o.applicability)}</small></td>
        <td>{o.rationale}</td>
        <td><button id={`${id}-toggle`} className="cc-btn text" aria-expanded={openObs === o.observationId} aria-controls={`${id}-sources`} onClick={() => setOpenObs(openObs === o.observationId ? null : o.observationId)}>
          {o.sources.length} source{o.sources.length === 1 ? '' : 's'}{changed ? ` · ${changed} changed or unavailable` : ''}</button></td>
      </tr>,
      openObs === o.observationId && <tr key={o.observationId + '-src'} id={`${id}-sources`}><td colSpan={5}>
        {sourceTable(o.sources, o.systemId, id, `Sources of ${o.checkId}`)}
        {o.limitations.length > 0 && <ul className="gom-list">{o.limitations.map((l, i) => <li key={i}><small>{l}</small></li>)}</ul>}
        <small>Observation <code>{o.observationId}</code> · fingerprint <code title={o.fingerprint}>{short(o.fingerprint)}</code></small>
      </td></tr>,
    ]; })}</tbody></table></ScrollRegion>;
  const changeTable = (changes: Change[], label: string) => changes.length === 0 ? <p className="cc-empty">No change records.</p> : <ScrollRegion label={label}><table className="dm-table tpr-table">
    <thead><tr><th scope="col">Change</th><th scope="col">Check · system</th><th scope="col">Base → target</th><th scope="col">Explanation</th></tr></thead>
    <tbody>{changes.map(x => <tr key={x.identityKey}>
      <td><Tone tone={changeTone(x.primary)}>{labelOf(CHANGE_LABELS, x.primary)}</Tone>{x.changeTypes.length > 1 && <small>also: {x.changeTypes.slice(1).map(t => labelOf(CHANGE_LABELS, t)).join(', ')}</small>}</td>
      <td><b>{x.checkId}</b><small>{x.systemId ? sysName(x.systemId) : 'Enterprise'} · {x.subjectType}{x.subjectId && x.subjectId !== x.systemId ? ` ${x.subjectId}` : ''}</small></td>
      <td>{x.base ? labelOf(CATEGORY_LABELS, x.base.category) : 'not present'} → {x.target ? labelOf(CATEGORY_LABELS, x.target.category) : 'not present'}
        {x.sourceChanges.length > 0 && <small>{x.sourceChanges.map(s => `${s.change.replace(/_/g, ' ').toLowerCase()} ${s.sourceType} ${s.sourceId ?? ''} ${s.baseToken ?? '–'}→${s.targetToken ?? '–'}`).join('; ')}</small>}</td>
      <td>{x.explanation}</td></tr>)}</tbody></table></ScrollRegion>;
  const pager = (idp: string, offset: number, total: number, setOffset: (n: number) => void) => total > PAGE && <div className="tpr-actions" role="group" aria-label="Pages">
    <button id={`${idp}-prev`} className="cc-btn subtle" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</button>
    <span className="pulse-fine">{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
    <button id={`${idp}-next`} className="cc-btn subtle" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</button></div>;

  // ---- exports -------------------------------------------------------------------------------------------------------
  async function download(id: string, path: string) {
    if (busy) return;
    setBusy(id); setExportNotice(null);
    const r = await downloadCaExport(path);
    setBusy(null);
    if (!r.ok) { setExportNotice({ok: false, text: r.message}); return; }
    const url = URL.createObjectURL(new Blob([r.bytes], {type: r.mediaType}));
    const a = document.createElement('a'); a.href = url; a.download = r.fileName; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNotice({ok: true, text: `${r.fileName} — SHA-256 ${r.contentSha256}${r.digestChecked ? ' (checked against the received bytes)' : ' (header only; this browser could not compute the digest)'}. ${BOUNDARY_NOTE}`});
  }
  const exportButton = (id: string, label: string, path: string | null) => <button id={id} className="cc-btn" disabled={busy !== null || !path} onClick={() => { if (path) void download(id, path); }}>{busy === id ? 'Exporting…' : label}</button>;

  const ov = overview.data;
  const d = detail.data;
  const evaluationPicker = evalList.length > 0 && <Select id="ca-shown" label="Evaluation shown" value={shownId ?? ''} options={evalList.map(e => [e.evaluationId, evalLabel(e)])} onChange={v => { setEvalId(v); setObsOffset(0); setSrcOffset(0); setOpenObs(null); }}/>;
  const noEvaluation = <p className="cc-empty">No assurance evaluation has been recorded yet, so nothing is known about assurance coverage. This is not a healthy state. Use “Evaluate now” in A. Assurance overview.</p>;

  return <div className="gom-root ca-root tpr-section">
    <p className="cc-info-strip">{BOUNDARY_NOTE}</p>
    <div className="gom-toolbar">{evaluationPicker}<button id="ca-refresh" className="cc-btn subtle" onClick={() => { void refresh(); }}>Refresh</button></div>
    <Status p={evals} what="the evaluation history"/>
    <div className="gom-tabs" role="tablist" aria-label="Continuous assurance sections">
      {TABS.map(([id, label], i) => <button key={id} ref={el => { tabRefs.current[id] = el; }} id={`ca-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`ca-panel-${id}`} tabIndex={tab === id ? 0 : -1}
        className={'gom-tab' + (tab === id ? ' active' : '')} onKeyDown={e => onTabKey(e, i)} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    <div id={`ca-panel-${tab}`} role="tabpanel" aria-labelledby={`ca-tab-${tab}`} className="gom-panel">

      {tab === 'overview' && <section className="chg-card tpr-wide" aria-labelledby="ca-ov-title"><h4 id="ca-ov-title">A. Assurance overview</h4>
        <Status p={overview} what="the assurance overview"/>
        {ov?.state === 'NOT_EVALUATED' && <p className="cc-empty">{ov.message} {ov.registeredSystemsNow} AI system{ov.registeredSystemsNow === 1 ? ' is' : 's are'} registered now.</p>}
        {ov?.state === 'EVALUATED' && ov.latestEnterpriseEvaluation && ov.metrics && <>
          <dl className="pulse-facts dm-facts tpr-facts" aria-label="Latest enterprise evaluation">
            <div><dt>Latest enterprise evaluation</dt><dd><code>{ov.latestEnterpriseEvaluation.evaluationId}</code><small>{stamp(ov.latestEnterpriseEvaluation.evaluatedAt)} · declared by {ov.latestEnterpriseEvaluation.declaredEvaluator} (identity unverified)</small></dd></div>
            <div><dt>Evaluation health</dt><dd><Tone tone={healthTone(ov.latestEnterpriseEvaluation.health)}>{labelOf(HEALTH_LABELS, ov.latestEnterpriseEvaluation.health)}</Tone></dd></div>
            <div><dt>Snapshot integrity</dt><dd>{ov.latestEnterpriseEvaluation.integrity.matches ? <Tone tone="ok">Stored digest re-verified</Tone> : <Tone tone="bad">Stored digest does NOT match</Tone>}<small><code title={ov.latestEnterpriseEvaluation.contentSha256}>{short(ov.latestEnterpriseEvaluation.contentSha256)}</code></small></dd></div>
            <div><dt>Check set</dt><dd>{ov.checksetVersion}<small>{ov.checkCount} checks · {ov.registeredSystemsNow} systems registered now</small></dd></div>
          </dl>
          {ov.latestEnterpriseEvaluation.sourceHealth.some(h => h.state !== 'AVAILABLE') && <div className="cc-info-strip pulse-warn" role="alert">⚠ Some sources could not be read: {ov.latestEnterpriseEvaluation.sourceHealth.filter(h => h.state !== 'AVAILABLE').map(h => `${h.label} (${h.module})`).join(', ')}. Checks that need them report “Source unavailable”, never a healthy result.</div>}
          <h5>Requiring attention</h5>
          {ov.attention.length === 0 ? <p className="cc-empty">No observation in the latest enterprise evaluation is recorded as a gap, open concern, review item or unavailable source.</p>
            : <><ul className="gom-list">{ov.attention.map(a => <li key={a.observationId}><Tone tone={categoryTone(a.category)}>{labelOf(CATEGORY_LABELS, a.category)}</Tone> <b>{a.checkId}</b> {checkTitle(a.checkId)} — {a.systemId ? sysName(a.systemId) : 'Enterprise'}<small>{a.rationale}</small></li>)}</ul>
              {(ov.attentionTotal ?? 0) > ov.attention.length && <p className="pulse-fine">{ov.attention.length} of {ov.attentionTotal} shown. All are listed in C. Observations (filter “needing attention”).</p>}</>}
          <h5>Summary metrics</h5>
          <dl className="pulse-facts dm-facts tpr-facts" aria-label="Assurance metrics">{METRIC_KEYS.map(k => metricRow(k, ov.metrics?.[k]))}</dl>
          <p className="pulse-fine">{METRICS_NOTE}</p>
          <h5>Changes since the previous enterprise evaluation</h5>
          {!ov.changesSincePrevious ? <p className="cc-empty">There is no earlier enterprise evaluation to compare with.</p>
            : ov.changesSincePrevious.byPrimary ? <><p className="pulse-fine">{labelOf(COMPARABILITY_LABELS, ov.changesSincePrevious.comparability)} — compared with <code>{ov.changesSincePrevious.previousEvaluationId}</code>. {COMPARISON_NOTE}</p>
              <ul className="gom-list ca-counts">{Object.entries(ov.changesSincePrevious.byPrimary).filter(([, n]) => n > 0).map(([k, n]) => <li key={k}><Tone tone={changeTone(k)}>{labelOf(CHANGE_LABELS, k)}</Tone>: {n}</li>)}</ul></>
              : <p className="cc-info-strip pulse-warn">⚠ Not comparable with {ov.changesSincePrevious.previousEvaluationId}: {ov.changesSincePrevious.reason}</p>}
        </>}
        {evaluateForm('ca-eval', 'ENTERPRISE', '')}
        {ov && <><h5>Method and limitations</h5><ul className="gom-list">{ov.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul><p className="pulse-fine">{ov.nonCertificationStatement}</p></>}
      </section>}

      {tab === 'coverage' && <section className="chg-card tpr-wide" aria-labelledby="ca-cov-title"><h4 id="ca-cov-title">B. Assurance coverage</h4>
        {!shownId && noEvaluation}
        <Status p={detail} what="the evaluation"/>
        {d && <><p className="pulse-fine">Evaluation <code>{d.evaluation.evaluationId}</code> · {scopeName(d.evaluation)} · <Tone tone={healthTone(d.evaluation.health)}>{labelOf(HEALTH_LABELS, d.evaluation.health)}</Tone>. Denominators exclude observations recorded as not applicable.</p>
          <ScrollRegion label="Coverage by domain"><table className="dm-table tpr-table">
            <thead><tr><th scope="col">Domain</th><th scope="col">Documented</th><th scope="col">Needs attention</th><th scope="col">Not determined</th><th scope="col">Not applicable (recorded)</th><th scope="col">Source unavailable</th><th scope="col">Observations · systems</th></tr></thead>
            <tbody>{d.coverage.map(c => <tr key={c.domain}><th scope="row">{c.domain}. {c.title}<small>{c.checks.join(', ')}</small></th><td>{metricText(c.documented)}</td><td>{c.attention}</td><td>{c.byCategory.NOT_DETERMINED}</td>
              <td>{c.byCategory.NOT_APPLICABLE_RECORDED}</td><td>{c.byCategory.SOURCE_UNAVAILABLE > 0 ? <Tone tone="bad">{c.byCategory.SOURCE_UNAVAILABLE}</Tone> : 0}</td><td>{c.observations} · {c.systems}</td></tr>)}</tbody></table></ScrollRegion>
          <h5>Source areas read</h5>
          <ul className="gom-list ca-counts">{d.sourceHealth.map(h => <li key={h.sourceArea}><Tone tone={h.state === 'AVAILABLE' ? 'ok' : 'bad'}>{labelOf(AREA_STATE_LABELS, h.state)}</Tone> {h.label} ({h.module}) — {h.recordsRead} record{h.recordsRead === 1 ? '' : 's'} read{h.detail ? <small>{h.detail}</small> : null}</li>)}</ul>
        </>}
        <h5>Check catalog</h5>
        <Status p={checks} what="the check catalog"/>
        {checks.data && <><p className="pulse-fine">Check set {checks.data.checksetVersion} · method {checks.data.methodVersion}. {checks.data.monitoringIntegration}</p>
          {checks.data.checks.map(c => <details key={c.checkId} className="tpr-form" id={`ca-check-${c.checkId}`}><summary><b>{c.checkId}</b> {c.title} <small>v{c.version} · {c.reference}</small></summary>
            <dl className="pulse-facts dm-facts tpr-facts"><div><dt>What it reads</dt><dd>{c.description}</dd></div><div><dt>Applicability</dt><dd>{c.applicability}</dd></div><div><dt>Logic</dt><dd>{c.evaluationLogic}</dd></div>
              <div><dt>Required sources</dt><dd>{c.requiredSources.map(a => checks.data?.sourceAreas[a] ? `${checks.data.sourceAreas[a].label} (${checks.data.sourceAreas[a].module})` : a).join('; ')}</dd></div>
              <div><dt>Limitations</dt><dd>{c.limitations.join(' ')} {c.nonCertification}</dd></div></dl></details>)}</>}
      </section>}

      {tab === 'observations' && <section className="chg-card tpr-wide" aria-labelledby="ca-obs-title"><h4 id="ca-obs-title">C. Assurance observations</h4>
        {!shownId && noEvaluation}
        {shownId && <><div className="gom-toolbar" role="group" aria-label="Observation filters">
          <Select id="ca-f-system" label="AI system" value={filters.systemId ?? ''} blank="All systems" options={systemOptions} onChange={v => { setFilters(f => ({...f, systemId: v})); setObsOffset(0); }}/>
          <Select id="ca-f-domain" label="Domain" value={filters.domain ?? ''} blank="All domains" options={domainOptions} onChange={v => { setFilters(f => ({...f, domain: v})); setObsOffset(0); }}/>
          <Select id="ca-f-check" label="Check" value={filters.checkId ?? ''} blank="All checks" options={checkOptions} onChange={v => { setFilters(f => ({...f, checkId: v})); setObsOffset(0); }}/>
          <Select id="ca-f-category" label="Observation" value={filters.category ?? ''} blank="All observations" options={entries(CATEGORY_LABELS)} onChange={v => { setFilters(f => ({...f, category: v})); setObsOffset(0); }}/>
          <label htmlFor="ca-f-attention" className="ca-check"><input id="ca-f-attention" type="checkbox" checked={filters.attention === 'true'} onChange={e => { setFilters(f => ({...f, attention: e.target.checked ? 'true' : ''})); setObsOffset(0); }}/> Needing attention only</label>
        </div>
        <p className="pulse-fine">{FRESHNESS_NOTE}</p>
        <Status p={obs} what="the observations"/>
        {obs.data && (obs.data.items.length === 0 ? <p className="cc-empty">No observation matches these filters in this evaluation.</p> : <>
          <p className="pulse-fine">{obs.data.total} observation{obs.data.total === 1 ? '' : 's'} match.</p>
          {observationTable(obs.data.items, 'ca-obs', 'Observations')}{pager('ca-obs', obsOffset, obs.data.total, setObsOffset)}</>)}</>}
      </section>}

      {tab === 'traceability' && <section className="chg-card tpr-wide" aria-labelledby="ca-tr-title"><h4 id="ca-tr-title">D. Evidence traceability</h4>
        {!shownId && noEvaluation}
        {shownId && <><p className="pulse-fine">Every source record cited by evaluation <code>{shownId}</code>, with the revision pinned at evaluation and its freshness now. Recorded digests are shown as recorded by their module (not re-checked here); evidence bytes are never copied. {FRESHNESS_NOTE}</p>
          <div className="gom-toolbar"><Select id="ca-src-system" label="AI system" value={srcSystem} blank="All systems" options={systemOptions} onChange={v => { setSrcSystem(v); setSrcOffset(0); }}/></div>
          <Status p={sources} what="the source references"/>
          {sources.data && (sources.data.items.length === 0 ? <p className="cc-empty">No source references for this selection.</p> : <>
            <ScrollRegion label="Source references"><table className="dm-table tpr-table">
              <thead><tr><th scope="col">Observation</th><th scope="col">Source record</th><th scope="col">Pinned revision</th><th scope="col">Digest</th><th scope="col">Freshness now</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
              <tbody>{sources.data.items.map(s => { const id = `ca-src-${safeId(s.observationId)}-${s.ordinal ?? 0}`; const link = sourceLink(s, s.systemId); return <tr key={id}>
                <td><b>{s.checkId}</b><small>{s.systemId ? sysName(s.systemId) : 'Enterprise'} · {labelOf(CATEGORY_LABELS, s.category)}</small></td>
                <td>{s.sourceType}<small>{s.sourceModule ?? '—'}{s.recordedLabel ? ` · ${s.recordedLabel}` : ''}</small>{s.sourceId && <code>{s.sourceId}</code>}</td>
                <td>{s.revisionToken ?? '—'}<small>{s.recordedState ?? ''}{s.recordedAt ? ` · ${stamp(s.recordedAt)}` : ''}</small></td>
                <td>{labelOf(DIGEST_KIND_LABELS, s.digestKind)}{s.digest && <small><code title={s.digest}>{short(s.digest)}</code></small>}</td>
                <td>{s.freshness && <Tone tone={freshnessTone(s.freshness)}>{labelOf(FRESHNESS_LABELS, s.freshness)}</Tone>}{s.currentRevisionToken && s.currentRevisionToken !== s.revisionToken && <small>now {s.currentRevisionToken}</small>}</td>
                <td>{linkButton(link, `${id}-open`)}</td></tr>; })}</tbody></table></ScrollRegion>
            {pager('ca-src', srcOffset, sources.data.total, setSrcOffset)}</>)}</>}
      </section>}

      {tab === 'concerns' && <section className="chg-card tpr-wide" aria-labelledby="ca-oc-title"><h4 id="ca-oc-title">E. Open governance concerns</h4>
        <p className="pulse-fine">Read-only, live consolidation of matters recorded in QW15 reviews, QW16 alerts, QW22 supplier assessments, QW24 incidents and actions and QW25 escalations and follow-up actions. Nothing here acknowledges, closes or changes them — open the source workflow to act.</p>
        <div className="gom-toolbar"><Select id="ca-oc-system" label="AI system" value={concernSystem} blank="All systems and enterprise records" options={systemOptions} onChange={setConcernSystem}/>
          <button id="ca-oc-refresh" className="cc-btn subtle" onClick={() => { void loadConcerns(); }}>Refresh</button></div>
        <Status p={concerns} what="the open concerns"/>
        {concerns.data && <>
          {concerns.data.truncated.map((t, i) => <p key={i} className="cc-info-strip pulse-warn">⚠ {t}</p>)}
          {concerns.data.items.length === 0 ? <p className="cc-empty">No open matter is recorded in the source modules for this selection. Matters that were never recorded cannot appear here.</p> : <>
            <p className="pulse-fine">{concerns.data.total} open matter{concerns.data.total === 1 ? '' : 's'} as of {concerns.data.asOf}: {Object.entries(concerns.data.byModule).map(([m, n]) => `${m} ${n}`).join(' · ')}.</p>
            <ScrollRegion label="Open governance concerns"><table className="dm-table tpr-table">
              <thead><tr><th scope="col">Module · record</th><th scope="col">AI system</th><th scope="col">Recorded state</th><th scope="col">Owner declaration</th><th scope="col">Age · due</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
              <tbody>{concerns.data.items.map(c => { const id = `ca-oc-${safeId(c.recordType)}-${safeId(c.recordId)}`; return <tr key={id}>
                <td>{c.title}<small>{c.module} · {c.recordType.replace(/_/g, ' ').toLowerCase()}</small><code>{c.recordId}</code></td>
                <td>{c.systemId ? `${c.systemName ?? 'AI system'} (${c.systemId})` : 'Enterprise'}</td>
                <td>{c.recordedState}{c.severity && <small>{c.severity}</small>}</td>
                <td>{c.declaredOwner ?? '—'}<small>{c.ownerBasis}</small></td>
                <td>{c.ageDays === null ? '—' : `${c.ageDays} day${c.ageDays === 1 ? '' : 's'}`}<small>{c.dueDate ? `${c.dueDate} · ` : ''}{labelOf(DUE_LABELS, c.dueState)}</small></td>
                <td><button id={`${id}-open`} className="cc-btn text" onClick={() => open(c.link, `${id}-open`)}>{linkText(c.link)}</button></td></tr>; })}</tbody></table></ScrollRegion></>}</>}
      </section>}

      {tab === 'history' && <section className="chg-card tpr-wide" aria-labelledby="ca-hist-title"><h4 id="ca-hist-title">F. Assurance history and comparison</h4>
        {evalList.length === 0 ? noEvaluation : <>
          <p className="pulse-fine">Stored evaluations are immutable point-in-time records, newest first ({evals.data?.total ?? 0} in total).</p>
          <ScrollRegion label="Evaluation history"><table className="dm-table tpr-table">
            <thead><tr><th scope="col">Evaluated</th><th scope="col">Scope</th><th scope="col">Health</th><th scope="col">Observations</th><th scope="col">Snapshot digest</th><th scope="col"><span className="cc-sr">Show</span></th></tr></thead>
            <tbody>{evalList.map(e => <tr key={e.evaluationId} aria-current={e.evaluationId === shownId ? 'true' : undefined}>
              <td>{stamp(e.evaluatedAt)}<small>declared by {e.declaredEvaluator} (unverified)</small><code>{e.evaluationId}</code></td><td>{scopeName(e)}</td>
              <td><Tone tone={healthTone(e.health)}>{labelOf(HEALTH_LABELS, e.health).split(' —')[0]}</Tone></td>
              <td>{e.observationCount}<small>{e.counts.attention} needing attention · {e.counts.byCategory.SOURCE_UNAVAILABLE} source unavailable</small></td>
              <td><code title={e.contentSha256}>{short(e.contentSha256)}</code></td>
              <td><button id={`ca-hist-${e.evaluationId}`} className="cc-btn text" disabled={e.evaluationId === shownId} onClick={() => { setEvalId(e.evaluationId); setObsOffset(0); setSrcOffset(0); }}>{e.evaluationId === shownId ? 'Shown' : 'Show'}</button></td></tr>)}</tbody></table></ScrollRegion>
          <h5>Compare two evaluations</h5>
          <p className="pulse-fine">Only evaluations of the same scope and check set can be compared, older (base) to newer (target). {COMPARISON_NOTE}</p>
          <div className="gom-toolbar">
            <Select id="ca-cmp-base" label="Base (earlier)" value={cmpBase} blank="Choose" options={evalList.map(e => [e.evaluationId, evalLabel(e)])} onChange={v => setCmpChoice({for: shownId, base: v, target: cmpTarget})}/>
            <Select id="ca-cmp-target" label="Target (later)" value={cmpTarget} blank="Choose" options={evalList.map(e => [e.evaluationId, evalLabel(e)])} onChange={v => setCmpChoice({for: shownId, base: cmpBase, target: v})}/>
            <button id="ca-cmp-run" className="cc-btn" disabled={!cmpBase || !cmpTarget || cmp.phase === 'loading'} onClick={() => { void load('cmp', caPath('compare', undefined, undefined, {base: cmpBase, target: cmpTarget}), o => classifyCompareOutcome(o, cmpBase, cmpTarget), setCmp); }}>Compare</button>
          </div>
          <Status p={cmp} what="the comparison"/>
          {cmpShown && <>
            <p><Tone tone={cmpShown.comparability === 'DIRECTLY_COMPARABLE' ? 'ok' : 'warn'}>{labelOf(COMPARABILITY_LABELS, cmpShown.comparability)}</Tone></p>
            {cmpShown.comparabilityLimitations.length > 0 && <ul className="gom-list">{cmpShown.comparabilityLimitations.map((l, i) => <li key={i}>{l}</li>)}</ul>}
            <ul className="gom-list ca-counts">{Object.entries(cmpShown.byPrimary).filter(([, n]) => n > 0).map(([k, n]) => <li key={k}><Tone tone={changeTone(k)}>{labelOf(CHANGE_LABELS, k)}</Tone>: {n}</li>)}</ul>
            {changeTable(cmpShown.changes.filter(x => x.primary !== 'UNCHANGED'), 'Changes between evaluations')}
            <p className="pulse-fine">{cmpShown.byPrimary.UNCHANGED ?? 0} unchanged observation{(cmpShown.byPrimary.UNCHANGED ?? 0) === 1 ? '' : 's'} not listed. {cmpShown.note}</p></>}
        </>}
      </section>}

      {tab === 'system' && <section className="chg-card tpr-wide" aria-labelledby="ca-sys-title"><h4 id="ca-sys-title">G. System assurance</h4>
        <div className="gom-toolbar"><Select id="ca-sys-pick" label="AI system" value={systemId} blank="Choose a registered AI system" options={systemOptions} onChange={setSystemId}/></div>
        {systems.length === 0 && <p className="cc-empty">No AI system is registered yet. Register systems in the AI Registry first.</p>}
        {systemId && <Status p={sysView} what="the system assurance view"/>}
        {sysShown && (() => { const v = sysShown; return <>
          <dl className="pulse-facts dm-facts tpr-facts" aria-label="System identity">
            <div><dt>AI system</dt><dd>{v.system.name}<small><code>{v.system.systemId}</code> · {v.system.systemType} · {v.system.lifecycleStage} · revision {v.system.revision}</small></dd></div>
            <div><dt>Owner</dt><dd>{v.system.owner}<small>{v.system.ownerAuthority}</small></dd></div>
            <div><dt>Last evaluated</dt><dd>{v.history[0] ? <>{stamp(v.history[0].evaluatedAt)}<small>{scopeName(v.history[0])} · {labelOf(HEALTH_LABELS, v.history[0].health).split(' —')[0]}</small></> : 'Never'}</dd></div>
          </dl>
          <div className="tpr-actions"><button id="ca-sys-open" className="cc-btn subtle" onClick={() => open({target: 'registered', systemId: v.system.systemId, section: 'system', recordId: null}, 'ca-sys-open')}>Open AI Registry record</button></div>
          {v.state === 'NOT_EVALUATED' ? <p className="cc-empty">{v.message}</p> : <>
            {v.counts && <ul className="gom-list ca-counts">{Object.entries(v.counts).map(([k, n]) => <li key={k}><Tone tone={n > 0 ? categoryTone(k) : 'muted'}>{labelOf(CATEGORY_LABELS, k)}</Tone>: {n}</li>)}</ul>}
            <h5>Observations in the latest evaluation that includes this system</h5>
            {observationTable(v.observations, 'ca-sys-obs', `Observations for ${v.system.name}`)}
            <h5>Changes since the previous evaluation of the same scope</h5>
            {!v.changesSincePrevious ? <p className="cc-empty">There is no earlier comparable evaluation of this scope.</p> : <>
              <p className="pulse-fine">{labelOf(COMPARABILITY_LABELS, v.changesSincePrevious.comparability)} — compared with <code>{v.changesSincePrevious.previousEvaluationId}</code>.</p>
              {changeTable(v.changesSincePrevious.changes, `Changes for ${v.system.name}`)}</>}
            <h5>Evaluation history</h5>
            <ul className="gom-list">{v.history.map(h => <li key={h.evaluationId}>{evalLabel(h)}</li>)}</ul>
          </>}
          {evaluateForm('ca-sys-eval', 'AI_SYSTEM', v.system.systemId)}
        </>; })()}
      </section>}

      {tab === 'exports' && <section className="chg-card tpr-wide" aria-labelledby="ca-exp-title"><h4 id="ca-exp-title">H. Reports and exports</h4>
        <p className="pulse-fine">Every export carries the evaluation ID, scope, check-set version, source references with freshness at export, limitations, integrity metadata and the non-certification statement. The SHA-256 of the exact bytes is checked before saving; CSV cells are protected against formula injection. {BOUNDARY_NOTE}</p>
        {!shown ? noEvaluation : <>
          <p>Exporting evaluation <code>{shown.evaluationId}</code> — {scopeName(shown)}, {stamp(shown.evaluatedAt)}, <Tone tone={healthTone(shown.health)}>{labelOf(HEALTH_LABELS, shown.health)}</Tone></p>
          <h5>Snapshot and summary</h5>
          <div className="tpr-actions">
            {exportButton('ca-exp-snapshot', 'Assurance snapshot (JSON)', caPath('evaluations', shown.evaluationId, 'export', {format: 'json', kind: 'snapshot'}))}
            {exportButton('ca-exp-summary-csv', 'Assurance summary (CSV)', caPath('evaluations', shown.evaluationId, 'export', {format: 'csv', kind: 'summary'}))}
            {exportButton('ca-exp-summary-json', 'Assurance summary (JSON)', caPath('evaluations', shown.evaluationId, 'export', {format: 'json', kind: 'summary'}))}
          </div>
          <h5>Observations and source traceability</h5>
          <div className="gom-toolbar"><Select id="ca-exp-system" label="Limit to an AI system (optional)" value={exportSystem} blank="All systems in the evaluation" options={systemOptions} onChange={setExportSystem}/></div>
          <div className="tpr-actions">
            {exportButton('ca-exp-obs-csv', 'Observations (CSV)', caPath('evaluations', shown.evaluationId, 'export', {format: 'csv', kind: 'observations', systemId: exportSystem}))}
            {exportButton('ca-exp-obs-json', 'Observations (JSON)', caPath('evaluations', shown.evaluationId, 'export', {format: 'json', kind: 'observations', systemId: exportSystem}))}
            {exportButton('ca-exp-src-csv', 'Source traceability (CSV)', caPath('evaluations', shown.evaluationId, 'export', {format: 'csv', kind: 'sources', systemId: exportSystem}))}
            {exportButton('ca-exp-src-json', 'Source traceability (JSON)', caPath('evaluations', shown.evaluationId, 'export', {format: 'json', kind: 'sources', systemId: exportSystem}))}
          </div>
          <h5>Snapshot comparison</h5>
          {cmpBase && cmpTarget ? <p className="pulse-fine">Comparison of <code>{cmpBase}</code> (base) with <code>{cmpTarget}</code> (target), as chosen in F. History &amp; comparison.</p> : <p className="cc-empty">Choose a base and target evaluation in F. History &amp; comparison first.</p>}
          <div className="tpr-actions">
            {exportButton('ca-exp-cmp-csv', 'Comparison (CSV)', cmpBase && cmpTarget ? caPath('compare', 'export', undefined, {base: cmpBase, target: cmpTarget, format: 'csv'}) : null)}
            {exportButton('ca-exp-cmp-json', 'Comparison (JSON)', cmpBase && cmpTarget ? caPath('compare', 'export', undefined, {base: cmpBase, target: cmpTarget, format: 'json'}) : null)}
          </div>
        </>}
        {exportNotice && <div className={'cc-info-strip' + (exportNotice.ok ? '' : ' pulse-warn')} role={exportNotice.ok ? 'status' : 'alert'}>{exportNotice.ok ? '✓' : '⚠'} {exportNotice.text}</div>}
      </section>}
    </div>
  </div>;
}
