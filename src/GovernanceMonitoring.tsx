import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {apiRequest} from './apiClient.mjs';
import type {ApiOutcome} from './apiClient.d.mts';
import ScrollRegion from './ScrollRegion';
import {classifyAuditSourceLabel, classifyStateOutcome} from './stateClient.mjs';
import type {StateResponse} from './stateClient.d.mts';
import {classifyHealthOutcome, detectDataSource, uniqueSystems} from './pulseMetrics.mjs';
import type {HealthState} from './pulseMetrics.d.mts';
import {buildGovernanceSignals, DEFAULT_SIGNAL_FILTERS, filterSignals, signalSummary, SIGNAL_CLASSES} from './monitoringSignals.mjs';
import type {GovernanceSignal, SignalFilters} from './monitoringSignals.d.mts';
import {classifyConnectorStatusOutcome, connectorStatusText} from './technicalEvidenceClient.mjs';
import type {ConnectorStatus} from './technicalEvidenceClient.d.mts';
import AssessmentHistory from './AssessmentHistory';
import {useAssessmentHistory} from './useAssessmentHistory';
import ControlMappingSummary from './ControlMappingSummary';
import EvidenceSummary from './EvidenceSummary';
import GovernanceReviewSummary from './GovernanceReviewSummary';
import GovernanceAlerting from './GovernanceAlerting';
import type {AlertSection} from './governanceAlertClient.d.mts';
import {HISTORY_DISPLAY_LIMIT, IN_MEMORY_SOURCE_LABEL, withoutPersistedDuplicates} from './assessmentHistoryClient.mjs';

// QUICKWIN-05 — Governance Monitoring. Read-only view over the existing GET /api/health and
// GET /api/state endpoints (same fetch/refresh pattern as the Governance Pulse). Signals are
// derived demonstration observations over recorded evidence statuses and in-memory ledger
// events (rules in src/monitoringSignals.mjs); nothing here is production monitoring, threat
// detection or compliance verification. Record values are rendered as React text, never HTML.

const KIND_LABEL: Record<string, string> = {evidence: 'Evidence status', assessment: 'Risk assessment event'};
const REQUEST_TIMEOUT_MS = 10000;
const timed = <T,>(p: Promise<ApiOutcome<T>>): Promise<ApiOutcome<T>> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ApiOutcome<T>>(resolve => {
    timer = setTimeout(() => resolve({ok: false, kind: 'network', error: 'Request timed out'}), REQUEST_TIMEOUT_MS);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
};
const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-CA', {hour: '2-digit', minute: '2-digit', second: '2-digit'}) : null);
const stamp = (iso: string) => new Date(iso).toLocaleString('en-CA', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
const domId = (key: string) => 'mon-act-' + key.replace(/[^A-Za-z0-9_-]/g, '-');
function stateError(outcome: ApiOutcome<unknown>) {
  if (outcome.kind === 'network') return 'The demo API could not be reached.';
  if (outcome.kind === 'http') return `The demo API rejected the request (HTTP ${outcome.status}).`;
  if (outcome.kind === 'parse') return 'The demo API returned a response that could not be read.';
  return 'The demo API returned records in an unexpected shape, so they were not used.';
}

export default function GovernanceMonitoring({alertRaised, refreshToken, filters, onFiltersChange, restoreFocusId, onFocusRestored, onInspectEvidence, onOpenSystem, registeredName, onOpenRegistered, onOpenAudit, badge, onOpenAlertSource, alertSystemId = null}: {
  /** Backend-confirmed material-change alert state held by App (from /api/state or /monitor/trigger). */
  alertRaised: boolean;
  /** Incremented by App after a backend-confirmed monitor trigger so the ledger is re-read. */
  refreshToken: number;
  filters: SignalFilters;
  onFiltersChange: (f: SignalFilters) => void;
  restoreFocusId: string | null;
  onFocusRestored: () => void;
  onInspectEvidence: (evidenceId: string, returnFocusId: string) => void;
  onOpenSystem: (systemId: string, returnFocusId: string) => void;
  /** QUICKWIN-12: name of a locally registered system with this exact id (never a fixture), or null. */
  registeredName?: (id: string) => string | null;
  onOpenRegistered?: (systemId: string, returnFocusId: string) => void;
  onOpenAudit: () => void;
  badge: (value: string) => ReactNode;
  /** QUICKWIN-16: open the registered system at the section holding an alert's source record. */
  onOpenAlertSource?: (systemId: string, section: AlertSection, returnFocusId: string, recordId?: string) => void;
  /** QUICKWIN-16: pre-select one system in the alert register. */
  alertSystemId?: string | null;
}) {
  const [data, setData] = useState<StateResponse | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [health, setHealth] = useState<HealthState | null>(null);
  const [lastHealthy, setLastHealthy] = useState<string | null>(null);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  // QUICKWIN-06: GitHub connector operational status (status only; never turned into a signal).
  const [connector, setConnector] = useState<ConnectorStatus | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(true);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // QUICKWIN-07: Persistent Local Governance History (recorded decisions). QUICKWIN-08: the same
  // bounded, validated page also feeds assessment signals, so they survive an API restart.
  const [history, reloadHistory] = useAssessmentHistory(refreshToken);

  // Only the latest request may update state; stale or unmounted responses are discarded.
  const fetchAll = useCallback(() => {
    const id = ++requestId.current;
    return Promise.all([timed(apiRequest('/health')), timed(apiRequest('/state')), timed(apiRequest('/technical-evidence/github/status'))]).then(([h, s, g]) => {
      if (!mounted.current || id !== requestId.current) return;
      const gs = classifyConnectorStatusOutcome(g);
      setConnector(gs.ok ? gs.result : null);
      const hs = classifyHealthOutcome(h);
      setHealth(hs);
      if (hs.state === 'connected') setLastHealthy(hs.checkedAt);
      const st = classifyStateOutcome(s);
      if (st.source === 'api') { setData(st.state); setError(''); setPhase('ready'); setRefreshedAt(new Date().toISOString()); }
      else { setError(stateError(s)); setPhase('error'); }
    });
  }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { fetchAll(); }, [fetchAll, refreshToken]);
  // QUICKWIN-13: control-mapping summary panel re-reads on manual refresh too.
  const [mapRefresh, setMapRefresh] = useState(0);
  function refresh() { setPhase('loading'); fetchAll(); reloadHistory(); setMapRefresh(n => n + 1); }
  // QUICKWIN-16: after Evaluate Now, re-read the mapping, evidence and review summary panels too.
  const refreshPanels = useCallback(() => setMapRefresh(n => n + 1), []);

  const systems = useMemo(() => uniqueSystems(data?.systems ?? []), [data]);
  const sysName = useCallback((id: string) => systems.find(s => s.id === id)?.name ?? null, [systems]);
  const persisted = useMemo(() => history.result?.records ?? [], [history]);
  const signals = useMemo(() => buildGovernanceSignals({evidence: data?.evidence, audit: data?.audit, systems: data?.systems, assessments: persisted}), [data, persisted]);
  const visible = useMemo(() => filterSignals(signals, filters, sysName), [signals, filters, sysName]);
  const summary = signalSummary(signals, data?.evidence);
  const fromHistory = signals.filter(s => s.origin === 'persisted').length;
  const fromLedger = summary.assessmentEvents - fromHistory;
  const activity = useMemo(() => withoutPersistedDuplicates([...(data?.audit ?? [])], persisted).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8), [data, persisted]);
  const changeRaised = alertRaised || data?.alertRaised === true;
  const changeEvent = activity.find(a => a.type === 'MONITOR') ?? null;
  const source = detectDataSource(health);
  const filtered = filters.search !== '' || filters.classification !== 'All' || filters.kind !== 'All';
  const set = (patch: Partial<SignalFilters>) => onFiltersChange({...filters, ...patch});

  // Restore focus to the action the user left from, once records are shown again.
  useEffect(() => {
    if (!restoreFocusId || phase === 'loading') return;
    const el = document.getElementById(restoreFocusId);
    if (el) el.focus(); else headingRef.current?.focus();
    onFocusRestored();
  }, [restoreFocusId, phase, onFocusRestored]);

  const healthLabel = health === null ? 'Not yet checked' : health.state === 'connected' ? 'Connected' : 'Unavailable';
  const pad2 = (n: number) => n.toString().padStart(2, '0');

  function systemCell(s: GovernanceSignal) {
    if (s.systemId) return <>{sysName(s.systemId)}<small>{s.systemId}</small></>;
    const reg = s.rawSystemId ? registeredName?.(s.rawSystemId) ?? null : null;
    if (s.rawSystemId && reg) return <>{reg}<small>{s.rawSystemId} · Locally registered system</small></>;
    if (s.rawSystemId) return <>{s.rawSystemId}<small>Not in the loaded AI registry</small></>;
    return <span className="mon-muted">Not identified in the record</span>;
  }
  function action(s: GovernanceSignal) {
    const id = domId(s.key);
    if (s.kind === 'evidence') {
      return s.recordId
        ? <button id={id} className="cc-btn text" onClick={() => onInspectEvidence(s.recordId as string, id)} aria-label={`Inspect evidence ${s.recordId}`}>Inspect evidence →</button>
        : <span className="mon-muted">No evidence ID recorded</span>;
    }
    const reg = !s.systemId && s.rawSystemId ? registeredName?.(s.rawSystemId) ?? null : null;
    return s.systemId
      ? <button id={id} className="cc-btn text" onClick={() => onOpenSystem(s.systemId as string, id)} aria-label={`View AI system ${sysName(s.systemId)} (${s.systemId}) for event ${s.recordId ?? 'without ID'}`}>View AI system →</button>
      : reg && onOpenRegistered
        ? <button id={id} className="cc-btn text" onClick={() => onOpenRegistered(s.rawSystemId as string, id)} aria-label={`View registered AI system ${reg} (${s.rawSystemId}) for event ${s.recordId ?? 'without ID'}`}>View AI system →</button>
        : <span className="mon-muted">No registered system to open</span>;
  }

  return <div className="mon">
    <div className="cc-info-strip mon-provenance"><span className="pulse-source demo">● SYNTHETIC DEMO</span><span>Signals are <b>derived demonstration observations</b> over recorded fixture statuses, persisted local assessment records and in-memory ledger events from the local demo API. This is not production monitoring, runtime threat detection or compliance verification.</span></div>

    <div className="mon-toolbar">
      <span className="pulse-updated">Last successful refresh <b>{clock(refreshedAt) ?? 'none yet'}</b></span>
      <button className="cc-btn subtle" onClick={refresh} disabled={phase === 'loading'}>{phase === 'loading' ? 'Refreshing…' : '↻ Refresh monitoring data'}</button>
    </div>
    {phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {data ? `Refresh failed: ${error} Showing records last retrieved at ${clock(refreshedAt)}` : `Governance records unavailable: ${error} No signals are shown because none could be derived.`}</div>}

    <div className="cc-mini-kpi mon-summary" aria-label="Governance summary">
      <span><strong>{data ? pad2(summary.evidenceSignals) : '—'}</strong> Evidence records needing review{data && <small>{`of ${summary.evidenceTotal} evidence records (recorded status not Verified)`}</small>}</span>
      <span><strong>{data ? pad2(summary.assessmentEvents) : '—'}</strong> Risk assessment events{data && <small>{`${fromHistory} from persistent history · ${fromLedger} from the in-memory ledger only`}</small>}</span>
      <span><strong className={'mon-health ' + healthLabel.toLowerCase().replace(/\s+/g, '-')}>{healthLabel}</strong> API status</span>
      <span><strong>{clock(refreshedAt) ?? '—'}</strong> Last successful refresh</span>
    </div>

    <GovernanceAlerting key={alertSystemId ?? 'all'} refreshToken={refreshToken * 1000 + mapRefresh} registeredName={registeredName} onOpenSource={onOpenAlertSource} initialSystemId={alertSystemId} onEvaluated={refreshPanels}/>

    <section className="cc-panel" aria-labelledby="mon-signals-title">
      <div className="cc-panel-head"><div><h2 id="mon-signals-title" ref={headingRef} tabIndex={-1} className="mon-h">Governance signals</h2><p>Derived from evidence statuses and risk-assessment events · {data ? `${visible.length} of ${signals.length} signals shown` : 'no records loaded'}</p></div></div>
      {data && (history.result
        ? <p className="pulse-fine mon-scope">Assessment signals use the newest {history.result.records.length} of {history.result.page.total} persisted assessments (display limit {HISTORY_DISPLAY_LIMIT}); a ledger entry linked to one of these by its event ID is not repeated.</p>
        : history.phase === 'error' && <div className="cc-info-strip pulse-warn mon-hist-warn" role="status">⚠ Persisted assessment history could not be read, so assessment signals below come only from the in-memory ledger, which is cleared when the API restarts.</div>)}
      <div className="cc-toolrow mon-filters">
        <input aria-label="Search governance signals" placeholder="⌕  Search by ID, system or status…" value={filters.search} onChange={e => set({search: e.target.value})}/>
        <select aria-label="Filter signals by classification" value={filters.classification} onChange={e => set({classification: e.target.value})}>{['All', ...SIGNAL_CLASSES].map(c => <option key={c} value={c}>{c === 'All' ? 'All classifications' : c}</option>)}</select>
        <select aria-label="Filter signals by source type" value={filters.kind} onChange={e => set({kind: e.target.value})}><option value="All">All source types</option><option value="evidence">Evidence status</option><option value="assessment">Risk assessment event</option></select>
        {filtered && <button className="cc-btn subtle" onClick={() => onFiltersChange(DEFAULT_SIGNAL_FILTERS)}>Clear filters</button>}
      </div>
      {changeRaised && <div className="cc-alert mon-change"><span className="cc-alert-dot amber"/><div><b>Material AI configuration change detected</b><small>Alert raised by the simulated “Simulate model change” trigger (demo API) · prior authorization requires reassessment · {changeEvent ? `ledger event ${changeEvent.id}` : 'no matching ledger event loaded'}</small></div>{badge('Review')}<button className="cc-btn text" onClick={onOpenAudit}>View audit trail →</button></div>}
      {!data ? <div className="cc-empty">{phase === 'loading' ? 'Loading governance records…' : 'No signals: governance records could not be loaded from the demo API.'}</div>
        : !signals.length ? <div className="cc-empty">No signals: every loaded evidence record is recorded as Verified and no risk-assessment events are recorded in the loaded history or ledger.</div>
        : !visible.length ? <div className="cc-empty">No signals match these filters</div>
        : <ScrollRegion label="Governance signals table"><table className="cc-table mon-table"><thead><tr><th>DERIVED SIGNAL</th><th>AI SYSTEM</th><th>SOURCE</th><th>RECORDED VALUE</th><th>OBSERVED</th><th><span className="cc-sr">Action</span></th></tr></thead><tbody>
          {visible.map(s => <tr key={s.key}>
            <td><div className="mon-signal">{badge(s.classification)}<b>{s.title}</b><small>{s.recordId ?? 'No record ID'} · {s.detail}</small></div></td>
            <td><div className="mon-cell">{systemCell(s)}</div></td>
            <td><div className="mon-cell">{KIND_LABEL[s.kind]}<small>{s.source}</small></div></td>
            <td><code className="mon-recorded">{s.recordedStatus}</code></td>
            <td>{s.observedAt ? stamp(s.observedAt) : <span className="mon-muted">Not recorded</span>}</td>
            <td>{action(s)}</td>
          </tr>)}
        </tbody></table></ScrollRegion>}
      <details className="mon-rules"><summary>How signals are classified</summary><ul>
        <li>Evidence recorded as <b>Expired</b> → Needs Attention; <b>Review</b> → Review; <b>Verified</b> → no signal; blank or any other value → Unknown (shown verbatim).</li>
        <li>Risk-assessment events: <b>BLOCKED</b> → Needs Attention; <b>REVIEW_REQUIRED</b> → Review; <b>ELIGIBLE_FOR_APPROVAL</b> → Information; unrecognized format → Unknown.</li>
        <li>The same rule applies to the structured decision of each persisted assessment record (event ID, AI system and recorded time are used as stored). A signal is a display label: it does not change the AI system’s risk tier, approval status, findings or evidence, and it is not an incident, control failure or compliance finding.</li>
        <li>The classification is a display label derived by these rules. The recorded value is the fixture or ledger value itself; it is not proof that a file was inspected or that a risk was confirmed. Evidence records carry no timestamps.</li>
      </ul></details>
    </section>

    <AssessmentHistory history={history} idPrefix="mon-hist" systemName={sysName} onOpenSystem={onOpenSystem} registeredName={registeredName} onOpenRegistered={onOpenRegistered} badge={badge}/>

    <ControlMappingSummary refreshToken={refreshToken * 1000 + mapRefresh} registeredName={registeredName} onOpenRegistered={onOpenRegistered}/>

    <EvidenceSummary refreshToken={refreshToken * 1000 + mapRefresh} registeredName={registeredName} onOpenRegistered={onOpenRegistered}/>

    <GovernanceReviewSummary refreshToken={refreshToken * 1000 + mapRefresh} registeredName={registeredName} onOpenRegistered={onOpenRegistered}/>

    <div className="cc-two-col">
      <section className="cc-panel" aria-labelledby="mon-activity-title">
        <div className="cc-panel-head"><div><h2 id="mon-activity-title" className="mon-h">Recent activity</h2><p>Newest events in the in-memory demo API ledger · synthetic · cleared when the API restarts. Assessments shown in the persistent history above are not repeated.</p></div><button className="cc-btn text" onClick={onOpenAudit}>Full audit trail →</button></div>
        {!data ? <div className="cc-empty">Ledger unavailable</div> : !activity.length ? <div className="cc-empty">The ledger holds no events</div>
          : <div className="cc-activity-list">{activity.map((a, i) => <div className="cc-activity" key={a.id + '-' + i}><div className="cc-grow"><b>{a.description}</b><small>{a.id} · {a.type} · {Number.isNaN(new Date(a.at).getTime()) ? 'Time not recorded' : stamp(a.at)} · {classifyAuditSourceLabel('api')} · {IN_MEMORY_SOURCE_LABEL}</small></div>{badge(a.outcome === 'DENIED' ? 'Denied' : a.outcome === 'ALLOWED' ? 'Allowed' : a.outcome === 'REVIEW' ? 'Review' : 'Info')}</div>)}</div>}
      </section>
      <section className="cc-panel" aria-labelledby="mon-health-title">
        <div className="cc-panel-head"><div><h2 id="mon-health-title" className="mon-h">Source health</h2><p>Local application API only</p></div></div>
        <dl className="pulse-facts mon-health-facts">
          <div><dt>API status</dt><dd>{healthLabel}<small>GET /api/health</small></dd></div>
          <div><dt>Last successful health check</dt><dd>{clock(lastHealthy) ?? 'None in this session'}</dd></div>
          <div><dt>Data source</dt><dd>{health?.state === 'connected' ? source.detail : 'Not identified (API not reachable)'}</dd></div>
          <div><dt>API version</dt><dd>{health?.version ?? 'Not reported'}</dd></div>
          <div><dt>Material-change alert</dt><dd>{changeRaised ? 'Raised' : data ? 'Not raised' : 'Unknown — state not loaded'}</dd></div>
          <div><dt>GitHub connector</dt><dd>{connector ? `${connector.configured ? 'Configured' : 'Not configured'} · ${connector.mode === 'live' ? 'authorized live' : connector.mode === 'fixture' ? 'synthetic fixture' : 'disabled'} · ${connectorStatusText(connector.status)}` : 'Status not available'}<small>{connector ? `${connector.repository} · last success ${clock(connector.lastSuccessfulFetchAt) ?? 'none'} · last failure ${clock(connector.lastFailedFetchAt) ?? 'none'}` : 'GET /api/technical-evidence/github/status did not return a valid status'}</small></dd></div>
          <div><dt>External platforms</dt><dd>{connector?.mode === 'live' ? 'GitHub (read-only, one approved repository)' : 'None connected'}<small>{connector?.mode === 'live' ? 'No AWS, GCP, Snowflake or other external source is connected' : 'GitHub metadata, if shown, is a synthetic fixture. No AWS, GCP, Snowflake or other external source is connected in this build'}</small></dd></div>
        </dl>
      </section>
    </div>
  </div>;
}
