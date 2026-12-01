import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {apiRequest} from './apiClient.mjs';
import type {ApiOutcome} from './apiClient.d.mts';
import ScrollRegion from './ScrollRegion';
import {classifyStateOutcome} from './stateClient.mjs';
import type {StateResponse, SystemRecord} from './stateClient.d.mts';
import {
  attentionList, classifyHealthOutcome, controlCoverage, detectDataSource, eventSystemId, evidenceSummary, filterSystems,
  findAssessmentEvent, findingsSummary, referencedControls, riskDistribution, riskOf, statusDistribution, statusOf, uniqueSystems,
} from './pulseMetrics.mjs';
import type {CountRow, HealthState} from './pulseMetrics.d.mts';
import AssessmentHistory from './AssessmentHistory';
import {useAssessmentHistory} from './useAssessmentHistory';
import {IN_MEMORY_SOURCE_LABEL, withoutPersistedDuplicates} from './assessmentHistoryClient.mjs';

// QUICKWIN-01 — AI Governance Pulse. Read-only view over the existing GET /api/health and
// GET /api/state endpoints. Every figure is computed by src/pulseMetrics.mjs from records the
// backend returned; nothing is hardcoded and there is no local fallback inventory on this screen.
// All record values are rendered as React text nodes (never as HTML).
//
// QUICKWIN-02: when opened after a backend-confirmed risk assessment, the page re-fetches
// /api/state (it remounts on navigation), locates the matching RISK event in the returned ledger
// and links it to the AI system only when that association is provable (see pulseMetrics.mjs).

/** A risk assessment the backend confirmed (validated /risk/evaluate response), passed from App. */
// QUICKWIN-07: assessmentEventId is the persisted history record id reported by the backend, if any.
export interface AssessmentContext { systemId: string; systemName: string | null; decision: string; policyVersion: string; assessmentEventId?: string | null }
export interface PulseFilters { search: string; risk: string; status: string }
const DEFAULT_PULSE_FILTERS: PulseFilters = {search: '', risk: 'All', status: 'All'};
interface PulseProps {
  assessment?: AssessmentContext | null;
  onReturn?: () => void;
  initialFilters?: PulseFilters;
  onFiltersChange?: (filters: PulseFilters) => void;
  // QUICKWIN-03: system-detail context, so App can return the user to the same system detail
  // after following a contextual link to Risk & Controls or the Evidence Vault.
  initialSelectedId?: string | null;
  onSelectionChange?: (systemId: string | null) => void;
  onOpenRisk?: (systemId: string) => void;
  onOpenEvidence?: (systemId: string) => void;
  // QUICKWIN-06: extra read-only content for the open system detail (Connected Technical Evidence).
  detailExtras?: (system: SystemRecord) => ReactNode;
  /** QUICKWIN-12: resolves a persisted assessment of a locally registered system (exact id) to its name. */
  registeredName?: (id: string) => string | null;
  onOpenRegistered?: (systemId: string, returnFocusId: string) => void;
}

const REQUEST_TIMEOUT_MS = 10000;
const timed = <T,>(p: Promise<ApiOutcome<T>>): Promise<ApiOutcome<T>> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ApiOutcome<T>>(resolve => {
    timer = setTimeout(() => resolve({ok: false, kind: 'network', error: 'Request timed out'}), REQUEST_TIMEOUT_MS);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
};
const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-CA', {hour: '2-digit', minute: '2-digit', second: '2-digit'}) : '—');
const stamp = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
};
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '-');
function tone(label: string) {
  const k = slug(label);
  if (['critical', 'blocked', 'expired', 'denied', 'rejected', 'failed'].includes(k)) return 'bad';
  if (['high', 'review', 'pending', 'hold', 'review-required'].includes(k)) return 'warn';
  if (['medium', 'eligible-for-approval'].includes(k)) return 'info';
  if (['low', 'approved', 'verified', 'allowed', 'connected'].includes(k)) return 'ok';
  return 'neutral';
}
function Pill({value}: {value: string}) {
  return <span className={'pulse-pill tone-' + tone(value)}><span className="badge-dot" aria-hidden="true"/>{value}</span>;
}
function stateError(outcome: ApiOutcome<unknown>) {
  if (outcome.kind === 'network') return 'The governance API could not be reached. Check that the backend is running (npm run dev:api) and retry.';
  if (outcome.kind === 'http') return `The governance API rejected the request (HTTP ${outcome.status}).`;
  if (outcome.kind === 'parse') return 'The governance API returned a response that could not be read.';
  return 'The governance API returned records in an unexpected shape, so they were not displayed.';
}

function BarChart({title, rows, unit, onSelect, active}: {title: string; rows: CountRow[]; unit: string; onSelect?: (label: string) => void; active?: string}) {
  const total = rows.reduce((n, r) => n + r.count, 0);
  if (total === 0) return <div className="cc-empty">No AI systems to chart</div>;
  return <ul className="pulse-bars" aria-label={title}>
    {rows.map(r => {
      const pct = Math.round((r.count / total) * 100);
      const text = `${r.label}: ${r.count} ${r.count === 1 ? unit : unit + 's'} (${pct}%)`;
      const inner = <><span className="pulse-bar-label">{r.label}</span><span className="pulse-bar-track" aria-hidden="true"><i className={'tone-' + tone(r.label)} style={{width: pct + '%'}}/></span><span className="pulse-bar-count">{r.count}<small> ({pct}%)</small></span></>;
      return <li key={r.label}>{onSelect && r.count > 0
        ? <button type="button" className={'pulse-bar-row' + (active === r.label ? ' active' : '')} aria-pressed={active === r.label} aria-label={`${text}. Filter table by ${r.label}`} onClick={() => onSelect(r.label)}>{inner}</button>
        : <div className="pulse-bar-row" aria-label={text} role="group">{inner}</div>}</li>;
    })}
  </ul>;
}

export default function GovernancePulse({assessment = null, onReturn, initialFilters = DEFAULT_PULSE_FILTERS, onFiltersChange, initialSelectedId = null, onSelectionChange, onOpenRisk, onOpenEvidence, detailExtras, registeredName, onOpenRegistered}: PulseProps = {}) {
  const [data, setData] = useState<StateResponse | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [health, setHealth] = useState<HealthState | null>(null);
  const [lastHealthy, setLastHealthy] = useState<string | null>(null);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState(initialFilters.search);
  const [risk, setRisk] = useState(initialFilters.risk);
  const [status, setStatus] = useState(initialFilters.status);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [history, reloadHistory] = useAssessmentHistory();
  const requestId = useRef(0);
  const mounted = useRef(true);
  const returnFocus = useRef<string | null>(null);
  const tableRef = useRef<HTMLHeadingElement>(null);
  const detailRef = useRef<HTMLHeadingElement>(null);
  const assessRef = useRef<HTMLHeadingElement>(null);
  const assessFocused = useRef(false);
  const filtersCallback = useRef(onFiltersChange);
  useEffect(() => { filtersCallback.current = onFiltersChange; });
  const selectionCallback = useRef(onSelectionChange);
  useEffect(() => { selectionCallback.current = onSelectionChange; });

  // Only the latest request may update state; stale/unmounted responses are discarded.
  const fetchAll = useCallback(() => {
    const id = ++requestId.current;
    return Promise.all([timed(apiRequest('/health')), timed(apiRequest('/state'))]).then(([h, s]) => ({id, h, s}));
  }, []);
  const apply = useCallback(({id, h, s}: {id: number; h: ApiOutcome<unknown>; s: ApiOutcome<unknown>}) => {
    if (!mounted.current || id !== requestId.current) return;
    const hs = classifyHealthOutcome(h);
    setHealth(hs);
    if (hs.state === 'connected') setLastHealthy(hs.checkedAt);
    const st = classifyStateOutcome(s);
    if (st.source === 'api') {
      setData(st.state);
      setError('');
      setPhase('ready');
      setRefreshedAt(new Date().toISOString());
    } else {
      setError(stateError(s));
      setPhase('error');
    }
    setRefreshing(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    fetchAll().then(apply);
    return () => { mounted.current = false; };
  }, [fetchAll, apply]);

  // `hasData` lets a detail view restored on mount (initialSelectedId) receive focus once records load.
  const hasData = data !== null;
  useEffect(() => {
    if (selectedId) detailRef.current?.focus();
    else if (returnFocus.current) { document.getElementById(returnFocus.current)?.focus(); returnFocus.current = null; }
  }, [selectedId, hasData]);
  useEffect(() => { selectionCallback.current?.(selectedId); }, [selectedId]);

  // Report filter changes so the parent can restore them when the user navigates back here.
  useEffect(() => { filtersCallback.current?.({search, risk, status}); }, [search, risk, status]);

  // On arrival from an assessment, move keyboard focus to the assessment summary once data is shown.
  useEffect(() => {
    if (assessment && data && !selectedId && !assessFocused.current) { assessFocused.current = true; assessRef.current?.focus(); }
  }, [assessment, data, selectedId]);

  function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setPhase('loading');
    fetchAll().then(apply);
    reloadHistory();
  }

  const systems = useMemo(() => uniqueSystems(data?.systems ?? []), [data]);
  const evidence = useMemo(() => data?.evidence ?? [], [data]);
  const risks = useMemo(() => riskDistribution(systems), [systems]);
  const statuses = useMemo(() => statusDistribution(systems), [systems]);
  const ev = useMemo(() => evidenceSummary(evidence, systems), [evidence, systems]);
  const coverage = controlCoverage(undefined); // /api/state exposes no control assessment records
  const findings = findingsSummary(undefined); // /api/state exposes no findings entity
  const attention = useMemo(() => attentionList(systems, evidence), [systems, evidence]);
  const visible = useMemo(() => filterSystems(systems, {search, risk, status}), [systems, search, risk, status]);
  // QUICKWIN-07: ledger entries already shown as persisted records are not listed a second time.
  const persisted = useMemo(() => history.result?.records ?? [], [history]);
  const activity = useMemo(() => withoutPersistedDuplicates([...(data?.audit ?? [])], persisted).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 6), [data, persisted]);
  const assessed = useMemo(() => findAssessmentEvent(data?.audit ?? [], assessment), [data, assessment]);
  const assessedSystem = assessment ? systems.find(s => s.id === assessment.systemId) ?? null : null;
  const source = detectDataSource(health);
  const filtered = search !== '' || risk !== 'All' || status !== 'All';
  const severe = risks.filter(r => r.label === 'Critical' || r.label === 'High').reduce((n, r) => n + r.count, 0);

  function resetFilters() { setSearch(''); setRisk('All'); setStatus('All'); }
  function showTable(next?: {risk?: string; status?: string}) {
    setSearch(''); setRisk(next?.risk ?? 'All'); setStatus(next?.status ?? 'All');
    tableRef.current?.scrollIntoView?.({behavior: 'smooth', block: 'start'});
    tableRef.current?.focus();
  }
  function open(s: SystemRecord, triggerId: string) { returnFocus.current = triggerId; setSelectedId(s.id); window.scrollTo(0, 0); }

  const healthLabel = health === null ? 'Unknown' : health.state === 'connected' ? 'Connected' : 'Unavailable';
  const header = <div className="cc-heading">
    <div><div className="cc-eyebrow">◉ AI GOVERNANCE · OPERATIONAL DETAIL</div><h1>AI Governance Pulse</h1><p>Portfolio risk, governance status and evidence across registered AI systems — computed from the records the governance API returns.</p></div>
    <div className="cc-actions pulse-meta">
      <span className={'pulse-source ' + source.kind} title={source.detail}>{source.kind === 'demo' ? '● ' : '⚠ '}{source.label}</span>
      <span className="pulse-updated">Last updated <b>{clock(refreshedAt)}</b></span>
      <button className="cc-btn primary" onClick={refresh} disabled={refreshing || (phase === 'loading' && !data)}>{refreshing ? 'Refreshing…' : '↻ Refresh'}</button>
    </div>
  </div>;

  if (!data) {
    return <div className="pulse">{header}
      {phase === 'error'
        ? <div className="pulse-state error" role="alert"><strong>Governance data unavailable</strong><p>{error}</p><p className="pulse-fine">No figures are shown because none could be verified. API health: {healthLabel}.</p><button className="cc-btn primary" onClick={refresh} disabled={refreshing}>Retry</button></div>
        : <div className="pulse-state" role="status" aria-live="polite"><span className="pulse-spinner" aria-hidden="true"/><strong>Loading governance records…</strong><p>Requesting /api/health and /api/state.</p></div>}
    </div>;
  }

  const selected = selectedId ? systems.find(s => s.id === selectedId) ?? null : null;
  if (selectedId) {
    const recs = evidence.filter(e => e.system === selectedId);
    const reasons = attention.find(a => a.system.id === selectedId)?.reasons ?? [];
    return <div className="pulse">
      <button className="cc-btn subtle pulse-back" onClick={() => setSelectedId(null)}>← Back to AI Governance Pulse</button>
      {!selected
        ? <div className="pulse-state" role="alert"><strong>System not found</strong><p>AI system {selectedId} is not present in the latest data from the API.</p></div>
        : <section className="cc-panel pulse-detail" aria-labelledby="pulse-detail-title">
          <div className="cc-panel-head"><div><span className="cc-eyebrow">{selected.id} · {selected.type}</span><h2 id="pulse-detail-title" ref={detailRef} tabIndex={-1}>{selected.name}</h2><p>{selected.purpose}</p></div><span className={'pulse-source ' + source.kind}>{source.label}</span></div>
          <dl className="pulse-facts">
            <div><dt>Owner</dt><dd>{selected.owner.trim() || 'Not assigned'}</dd></div>
            <div><dt>Risk level</dt><dd><Pill value={riskOf(selected)}/></dd></div>
            <div><dt>Governance status</dt><dd><Pill value={statusOf(selected)}/></dd></div>
            <div><dt>Model</dt><dd>{selected.model}</dd></div>
            <div><dt>Recorded evidence completion</dt><dd>{selected.evidence}% <small>(value recorded on the system record)</small></dd></div>
            <div><dt>Open findings</dt><dd>Not available <small>(no findings records in API)</small></dd></div>
          </dl>
          {onOpenRisk && <div className="pulse-detail-actions"><button className="cc-btn primary" onClick={() => onOpenRisk(selected.id)}>Open in Risk &amp; Controls →</button><small>Review the three governance gates and run a deterministic assessment for this system.</small></div>}
          <div className="pulse-detail-body">
            <h3>Attention reasons</h3>
            {reasons.length ? <ul className="pulse-reasons">{reasons.map(r => <li key={r}>{r}</li>)}</ul> : <p className="pulse-fine">No attention reasons in the current records.</p>}
            <div className="pulse-detail-subhead"><h3>Evidence records ({recs.length})</h3>{onOpenEvidence && recs.length > 0 && <button className="cc-btn text" onClick={() => onOpenEvidence(selected.id)}>Open in Evidence Vault →</button>}</div>
            {recs.length ? <ScrollRegion label={`Evidence records for ${selected.name}`}><table className="cc-table"><thead><tr><th>EVIDENCE</th><th>CONTROL</th><th>TYPE</th><th>RECORDED STATUS</th></tr></thead><tbody>{recs.map(e => <tr key={e.id}><td><b>{e.name}</b><small>{e.id}</small></td><td>{e.control}</td><td>{e.type}</td><td><Pill value={e.status}/></td></tr>)}</tbody></table></ScrollRegion> : <p className="pulse-fine">No evidence records are linked to this system.</p>}
            {detailExtras?.(selected)}
          </div>
        </section>}
    </div>;
  }

  return <div className="pulse">{header}
    {phase === 'error' && <div className="cc-info-strip pulse-warn" role="alert">⚠ Refresh failed: {error} Showing data last retrieved at {clock(refreshedAt)}. <button className="cc-btn text" onClick={refresh}>Retry</button></div>}
    {phase === 'loading' && <div className="cc-sr" role="status">Refreshing governance records…</div>}
    <div className="pulse-demo-note"><b>{source.label}</b> {source.detail}. These records are not live cloud, compliance or organizational governance data.</div>

    {assessment && <section className="cc-panel pulse-assessment" aria-labelledby="pulse-assessment-title">
      <div className="cc-panel-head"><div><h2 id="pulse-assessment-title" ref={assessRef} tabIndex={-1}>Latest risk assessment</h2><p>Deterministic assessment run from Risk &amp; Controls (policy {assessment.policyVersion}).</p></div>
        {onReturn && <button className="cc-btn subtle" onClick={onReturn}>← Back to Risk &amp; Controls</button>}</div>
      <div className="pulse-assessment-body">
        {assessed
          ? <div className="pulse-assessment-event"><div className="cc-grow"><b>{assessed.description}</b><small>Recorded in API ledger as {assessed.id} · {stamp(assessed.at)}{assessment.assessmentEventId ? <> · persisted as <code>{assessment.assessmentEventId}</code></> : null}</small></div><Pill value={assessment.decision}/></div>
          : <p role="status">The backend confirmed this assessment ({assessment.systemId}: {assessment.decision}), but no matching event is present in the latest API records. Select Refresh to check again.</p>}
        {assessedSystem
          ? <p className="pulse-assessment-system">AI system: <button id="pulse-assess-open" className="pulse-link" onClick={() => open(assessedSystem, 'pulse-assess-open')}>{assessedSystem.name} ({assessedSystem.id}) →</button> · Recorded risk <Pill value={riskOf(assessedSystem)}/> · Status <Pill value={statusOf(assessedSystem)}/></p>
          : <p className="pulse-fine">AI system {assessment.systemId} is not present in the latest registry records, so it cannot be linked.</p>}
        <p className="pulse-fine">The assessment endpoint writes a structured record to the Persistent Local Governance History (retained across API restarts) and an event to the in-memory ledger (cleared when the API restarts). It does not write to AI system records; risk and status shown here are the latest values returned by the API.</p>
      </div>
    </section>}

    <div className="pulse-kpis" aria-busy={phase === 'loading'}>
      <article className="cc-kpi pulse-kpi"><div className="cc-kpi-top"><span>Registered AI systems</span><span className="cc-kpi-symbol blue" aria-hidden="true">▦</span></div><strong>{systems.length}</strong><small>Unique records in the AI registry</small><button className="cc-btn text pulse-kpi-link" onClick={() => showTable()}>View systems →</button></article>
      <article className="cc-kpi pulse-kpi"><div className="cc-kpi-top"><span>Risk posture</span><span className="cc-kpi-symbol rose" aria-hidden="true">⬡</span></div><strong>{severe}</strong><small>Critical or High risk</small>
        <div className="pulse-chips">{risks.filter(r => r.count > 0).map(r => <button key={r.label} className={'pulse-chip tone-' + tone(r.label)} onClick={() => showTable({risk: r.label})} aria-label={`${r.label}: ${r.count}. Show these systems`}>{r.label} {r.count}</button>)}</div></article>
      <article className="cc-kpi pulse-kpi"><div className="cc-kpi-top"><span>Control coverage</span><span className="cc-kpi-symbol teal" aria-hidden="true">✓</span></div><strong className="pulse-na">{coverage.percent === null ? 'Not yet assessed' : coverage.percent + '%'}</strong><small>{coverage.reason}. {referencedControls(evidence)} control IDs are referenced by evidence (a reference is not an assessment).</small></article>
      <article className="cc-kpi pulse-kpi"><div className="cc-kpi-top"><span>Open findings</span><span className="cc-kpi-symbol amber" aria-hidden="true">!</span></div><strong className="pulse-na">{findings.available ? findings.open : 'Not available'}</strong><small>{findings.reason}. See “Requiring attention” for source-backed issues.</small></article>
      <article className="cc-kpi pulse-kpi"><div className="cc-kpi-top"><span>Evidence status</span><span className="cc-kpi-symbol teal" aria-hidden="true">▤</span></div><strong>{ev.verified}<span className="pulse-of"> / {ev.total}</span></strong><small>Verified, as recorded. Freshness: not available (no expiry dates).</small>
        <div className="pulse-chips">{ev.byStatus.map(r => <span key={r.label} className={'pulse-chip static tone-' + tone(r.label)}>{r.label} {r.count}</span>)}</div></article>
      <article className="cc-kpi pulse-kpi"><div className="cc-kpi-top"><span>API health</span><span className={'cc-kpi-symbol ' + (health?.state === 'connected' ? 'teal' : 'rose')} aria-hidden="true">⌁</span></div><strong className={'pulse-health ' + slug(healthLabel)}>{healthLabel}</strong><small>Last successful check {clock(lastHealthy)}{health?.version ? ` · API v${health.version}` : ''}{health?.mode ? ` · ${health.mode}` : ''}</small></article>
    </div>

    <div className="pulse-grid">
      <section className="cc-panel"><div className="cc-panel-head"><div><strong>Risk distribution</strong><p>AI systems by recorded risk classification. Select a tier to filter the table.</p></div></div><BarChart title="Risk distribution" rows={risks} unit="system" onSelect={l => showTable({risk: l})} active={risk}/></section>
      <section className="cc-panel"><div className="cc-panel-head"><div><strong>Governance status</strong><p>AI systems by recorded governance status (only statuses present in source records).</p></div></div><BarChart title="Governance status" rows={statuses} unit="system" onSelect={l => showTable({status: l})} active={status}/></section>
    </div>

    <div className="pulse-grid">
      <section className="cc-panel"><div className="cc-panel-head"><div><strong>Systems requiring attention</strong><p>High/Critical risk, unassessed risk, non-approved status, or evidence not recorded as verified.</p></div></div>
        {attention.length ? <ul className="pulse-attention">{attention.map(a => <li key={a.system.id}>
          <div className="cc-grow"><button id={'pulse-att-' + slug(a.system.id)} className="pulse-link" onClick={() => open(a.system, 'pulse-att-' + slug(a.system.id))}>{a.system.name}</button><small>{a.system.id} · {a.system.owner.trim() || 'Not assigned'}</small>
            <div className="pulse-reason-chips">{a.reasons.map(r => <span key={r}>{r}</span>)}</div></div><Pill value={a.risk}/></li>)}</ul>
          : <div className="cc-empty">No systems currently meet an attention condition</div>}
      </section>
      <section className="cc-panel"><div className="cc-panel-head"><div><strong>Recent governance activity</strong><p>Latest events from the local API's in-memory synthetic event ledger ({IN_MEMORY_SOURCE_LABEL}). Assessments already listed in the persistent history below are not repeated. Not continuous monitoring.</p></div></div>
        {activity.length ? <ul className="pulse-activity">{activity.map((a, i) => {
          const sid = eventSystemId(a, systems);
          const sys = sid ? systems.find(s => s.id === sid) ?? null : null;
          const bid = 'pulse-act-open-' + i;
          const mine = assessed !== null && a.id === assessed.id;
          return <li key={a.id + '-' + i} className={mine ? 'pulse-activity-mine' : undefined}><div className="cc-grow"><b>{a.description}</b><small>{a.id} · {a.type} · {stamp(a.at)}</small>
            {(mine || sys) && <div className="pulse-activity-tags">{mine && <span className="pulse-tag">Your latest assessment</span>}{sys && <button id={bid} className="pulse-link" onClick={() => open(sys, bid)} aria-label={`View details for ${sys.name} (related to event ${a.id})`}>View {sys.name} →</button>}</div>}</div>
            <Pill value={a.outcome === 'DENIED' ? 'Denied' : a.outcome === 'ALLOWED' ? 'Allowed' : a.outcome === 'REVIEW' ? 'Review' : 'Info'}/></li>;
        })}</ul>
          : <div className="cc-empty">No activity records returned by the API</div>}
      </section>
    </div>

    <AssessmentHistory history={history} idPrefix="pulse-hist" systemName={id => systems.find(s => s.id === id)?.name ?? null}
      onOpenSystem={(id, bid) => { const s = systems.find(x => x.id === id); if (s) open(s, bid); }}
      registeredName={registeredName} onOpenRegistered={onOpenRegistered}
      highlightEventId={assessment?.assessmentEventId ?? null} badge={v => <Pill value={v}/>}/>

    <section className="cc-panel pulse-table-panel" aria-labelledby="pulse-table-title">
      <div className="cc-panel-head"><div><h2 id="pulse-table-title" ref={tableRef} tabIndex={-1}>AI systems portfolio</h2><p>Showing {visible.length} of {systems.length} systems</p></div></div>
      <div className="cc-toolrow pulse-filters">
        <input type="search" aria-label="Search AI systems by name, owner or ID" placeholder="⌕  Search by system, owner or ID…" value={search} onChange={e => setSearch(e.target.value)}/>
        <select aria-label="Filter by risk level" value={risk} onChange={e => setRisk(e.target.value)}><option value="All">All risk levels</option>{risks.filter(r => r.count > 0).map(r => <option key={r.label} value={r.label}>{r.label}</option>)}</select>
        <select aria-label="Filter by governance status" value={status} onChange={e => setStatus(e.target.value)}><option value="All">All statuses</option>{statuses.map(r => <option key={r.label} value={r.label}>{r.label}</option>)}</select>
        <button className="cc-btn subtle" onClick={resetFilters} disabled={!filtered}>Reset filters</button>
      </div>
      {systems.length === 0 ? <div className="cc-empty">No AI systems are registered yet</div>
        : visible.length === 0 ? <div className="cc-empty">No systems match these filters</div>
        : <ScrollRegion label="AI systems portfolio table"><table className="cc-table"><thead><tr><th>AI SYSTEM</th><th>OWNER</th><th>RISK LEVEL</th><th>GOVERNANCE STATUS</th><th>EVIDENCE</th><th>ACTION</th></tr></thead>
          <tbody>{visible.map(s => {
            const recs = evidence.filter(e => e.system === s.id);
            const ok = recs.filter(e => e.status.toLowerCase() === 'verified').length;
            const bid = 'pulse-open-' + slug(s.id);
            return <tr key={s.id}><td><b>{s.name}</b><small>{s.id} · {s.type}</small></td><td>{s.owner.trim() || 'Not assigned'}</td><td><Pill value={riskOf(s)}/></td><td><Pill value={statusOf(s)}/></td><td>{ok} of {recs.length} verified<small>{s.evidence}% completion recorded</small></td><td><button id={bid} className="cc-btn text" onClick={() => open(s, bid)} aria-label={`View details for ${s.name}`}>View details →</button></td></tr>;
          })}</tbody></table></ScrollRegion>}
      <p className="pulse-fine pulse-table-note">Findings and last-updated timestamps are not recorded on AI system records in the current API, so those columns are not shown.</p>
    </section>
  </div>;
}
