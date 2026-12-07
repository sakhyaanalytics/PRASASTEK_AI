import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  ACK_LIMITATION, ACK_NOTE_LIMITS, acknowledgmentsPath, alertListPath, alertPath, CATEGORY_LABELS, classifyAcknowledgmentOutcome, classifyAlertDetailOutcome, classifyAlertListOutcome,
  classifyEvaluationOutcome, classifyLatestEvaluationOutcome, classifyRulesOutcome, contextFacts, COVERAGE_DISCLAIMER, EVALUATIONS_PATH, EVENT_LABELS, HEALTH_LABELS, LATEST_EVALUATION_PATH,
  RESULT_LABELS, RULES_PATH, runSummaryText, SECTION_LABELS, SEVERITIES, SEVERITY_DISCLAIMER, severityLabel, SOURCE_LABELS, STATUS_LABELS, statusLabel, toAckRequest, TRIGGER_LABELS, validateAckDraft,
} from './governanceAlertClient.mjs';
import type {AlertDetailResponse, AlertListResponse, AlertSection, EvaluationRun, GovernanceAlert, LatestEvaluationResponse, RulesResponse} from './governanceAlertClient.d.mts';

// QUICKWIN-16 — Governance Alerting inside Governance Monitoring. Alerts are server-evaluated, persisted
// conditions over STORED records of locally registered AI systems (never fixtures, never fabricated in
// the browser). Acknowledgment is a local, unverified note — never remediation; only a server evaluation
// can clear a condition. Severity is an internal demonstration rule setting, not a risk tier. These counts
// are monitoring indicators, kept apart from Governance Pulse fixture KPIs and from the derived signals.

const stamp = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'});
};
const domId = (id: string) => 'ga-open-' + id.replace(/[^A-Za-z0-9_-]/g, '-');
// Sections whose alerts open one specific stored evaluation (QUICKWIN-17 drift, QUICKWIN-18 performance, QUICKWIN-19 LLM & RAG).
const RECORD_SECTIONS: AlertSection[] = ['drift', 'performance', 'llmRag', 'agentRuntime', 'aiLineage', 'thirdPartyRisk', 'regulatoryCrosswalk', 'incidents', 'operatingModel'];
interface AlertFilters {severity: string; status: string; systemId: string; ruleId: string; category: string}
const DEFAULT_ALERT_FILTERS: AlertFilters = {severity: 'All', status: 'ACTIVE', systemId: 'All', ruleId: 'All', category: 'All'};

function SeverityBadge({severity}: {severity: string}) {
  return <span className={'ga-sev ga-sev-' + severity.toLowerCase()}><span className="ga-sev-dot" aria-hidden="true"/>{severityLabel(severity)}<span className="cc-sr"> severity (monitoring rule setting)</span></span>;
}
function StatusBadge({status}: {status: string}) {
  return <span className={'ga-status ga-status-' + status.toLowerCase()}>{statusLabel(status)}</span>;
}

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};

export default function GovernanceAlerting({refreshToken, registeredName, onOpenSource, initialSystemId, onEvaluated}: {
  refreshToken: number;
  registeredName?: (id: string) => string | null;
  /** Open the affected registered AI system at the section that holds the source record. */
  onOpenSource?: (systemId: string, section: AlertSection, returnFocusId: string, recordId?: string) => void;
  /** Pre-select one system (e.g. arriving from a registered system's alert summary). */
  initialSystemId?: string | null;
  /** Called after an evaluation attempt so sibling Monitoring panels can re-read the same stored records. */
  onEvaluated?: () => void;
}) {
  const [filters, setFilters] = useState<AlertFilters>({...DEFAULT_ALERT_FILTERS, systemId: initialSystemId ?? 'All', status: initialSystemId ? 'All' : 'ACTIVE'});
  const [list, setList] = useState<Phase<AlertListResponse>>({phase: 'loading', data: null, message: ''});
  const [latest, setLatest] = useState<Phase<LatestEvaluationResponse>>({phase: 'loading', data: null, message: ''});
  const [rules, setRules] = useState<RulesResponse | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Phase<AlertDetailResponse>>({phase: 'loading', data: null, message: ''});
  const [evaluation, setEvaluation] = useState<{phase: 'idle' | 'running' | 'done' | 'error'; run: EvaluationRun | null; message: string}>({phase: 'idle', run: null, message: ''});
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [ackBusy, setAckBusy] = useState(false);
  const [ackMessage, setAckMessage] = useState<{text: string; error: boolean} | null>(null);
  const [allSystems, setAllSystems] = useState<string[]>([]);
  const listReq = useRef(0), latestReq = useRef(0), detailReq = useRef(0);
  const evalStatusRef = useRef<HTMLDivElement>(null), detailHeading = useRef<HTMLHeadingElement>(null), ackRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<string | null>(null);
  const evalLock = useRef(false), ackLock = useRef(false);
  const ackKey = useRef<string | null>(null);

  const loadList = useCallback((f: AlertFilters) => {
    const n = ++listReq.current;
    return apiRequest<unknown>(alertListPath(f)).then(o => {
      if (n !== listReq.current) return;
      const r = classifyAlertListOutcome(o);
      setList(r.ok ? {phase: 'ready', data: r.result, message: ''} : s => ({phase: 'error', data: s.data, message: r.message}));
    });
  }, []);
  const loadLatest = useCallback(() => {
    const n = ++latestReq.current;
    return apiRequest<unknown>(LATEST_EVALUATION_PATH).then(o => {
      if (n !== latestReq.current) return;
      const r = classifyLatestEvaluationOutcome(o);
      setLatest(r.ok ? {phase: 'ready', data: r.result, message: ''} : s => ({phase: 'error', data: s.data, message: r.message}));
    });
  }, []);
  const loadDetail = useCallback((id: string) => {
    const n = ++detailReq.current;
    return apiRequest<unknown>(alertPath(id) + '/history').then(o => {
      if (n !== detailReq.current) return;
      const r = classifyAlertDetailOutcome(o, id);
      setDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, []);
  // The system filter lists every system that has an alert (from an unfiltered read).
  const loadSystems = useCallback(() => apiRequest<unknown>(alertListPath({status: 'All'})).then(o => {
    const r = classifyAlertListOutcome(o);
    if (r.ok) setAllSystems([...new Set(r.result.alerts.map(a => a.systemId))]);
  }), []);

  useEffect(() => { void loadList(filters); }, [filters, loadList, refreshToken]);
  useEffect(() => { void loadLatest(); void loadSystems(); }, [loadLatest, loadSystems, refreshToken]);
  useEffect(() => { let live = true; apiRequest<unknown>(RULES_PATH).then(o => { const r = classifyRulesOutcome(o); if (live && r.ok) setRules(r.result); }); return () => { live = false; }; }, []);
  useEffect(() => () => { listReq.current++; latestReq.current++; detailReq.current++; }, []);
  useEffect(() => { if (selected) void loadDetail(selected); }, [selected, loadDetail]);
  useEffect(() => { if (selected && detail.phase === 'ready') detailHeading.current?.focus(); }, [selected, detail.phase]);
  useEffect(() => { if (!selected && returnFocus.current) { document.getElementById(returnFocus.current)?.focus(); returnFocus.current = null; } }, [selected]);
  useEffect(() => { if (ackMessage) ackRef.current?.focus(); }, [ackMessage]);

  async function evaluateNow() {
    if (evalLock.current) return;
    evalLock.current = true;
    setEvaluation({phase: 'running', run: null, message: ''});
    try {
      const o = await apiRequest<unknown>(EVALUATIONS_PATH, {});
      const r = classifyEvaluationOutcome(o);
      // Announce the result only once the register and summary show the state it describes.
      await Promise.all([loadList(filters), loadLatest(), loadSystems(), selected ? loadDetail(selected) : Promise.resolve()]);
      if (r.ok) setEvaluation({phase: 'done', run: r.result.run, message: ''});
      else setEvaluation({phase: 'error', run: null, message: r.message});
      onEvaluated?.();
    } finally { evalLock.current = false; }
    evalStatusRef.current?.focus();
  }

  function openDetail(id: string) { returnFocus.current = domId(id); setAckMessage(null); setNote(''); setNoteError(''); ackKey.current = null; setDetail({phase: 'loading', data: null, message: ''}); setSelected(id); }
  function closeDetail() { setSelected(null); setAckMessage(null); }

  async function acknowledge(a: GovernanceAlert) {
    if (ackLock.current) return;
    const errs = validateAckDraft(note);
    if (errs.note) { setNoteError(errs.note); document.getElementById('ga-ack-note')?.focus(); return; }
    setNoteError('');
    ackLock.current = true;
    setAckBusy(true);
    ackKey.current = ackKey.current ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(acknowledgmentsPath(a.alertId), toAckRequest(note, a.revision, ackKey.current));
      const r = classifyAcknowledgmentOutcome(o, a.alertId);
      if (r.ok) {
        ackKey.current = null;
        setNote('');
        setAckMessage({text: `${r.result.replayed ? 'Acknowledgment already recorded' : 'Acknowledgment recorded'}. ${ACK_LIMITATION}. The underlying condition is still present; only a later evaluation of the stored records can clear it.`, error: false});
      } else {
        ackKey.current = null;
        setAckMessage({text: r.message, error: true});
      }
      await Promise.all([loadDetail(a.alertId), loadList(filters), loadLatest()]);
    } finally { ackLock.current = false; setAckBusy(false); }
  }

  const counts = list.data?.counts ?? null;
  const lt = latest.data;
  const health = lt ? lt.health : null;
  const systemOptions = useMemo(() => [...new Set([...allSystems, ...(filters.systemId !== 'All' ? [filters.systemId] : [])])], [allSystems, filters.systemId]);
  const sysLabel = (id: string) => registeredName?.(id) ?? id;
  const set = (patch: Partial<AlertFilters>) => { setSelected(null); setFilters(f => ({...f, ...patch})); };
  const filtered = filters.severity !== 'All' || filters.status !== 'ACTIVE' || filters.systemId !== 'All' || filters.ruleId !== 'All' || filters.category !== 'All';
  const d = detail.data;
  const a = selected && d && d.alert.alertId === selected ? d.alert : null;

  return <section className="cc-panel ga-panel" aria-labelledby="ga-title">
    <div className="cc-panel-head">
      <div><h2 id="ga-title" className="mon-h">Governance alerts</h2><p>Persistent alerts from server-side evaluation of stored records of locally registered AI systems · rule set {rules?.rulesetVersion ?? '—'} · not compliance scores · synthetic fixture systems are not included</p></div>
      <button className="cc-btn primary" onClick={() => { void evaluateNow(); }} disabled={evaluation.phase === 'running'} aria-describedby="ga-eval-help">{evaluation.phase === 'running' ? 'Evaluating…' : '⟳ Evaluate Now'}</button>
    </div>
    <p id="ga-eval-help" className="pulse-fine ga-pad">Evaluate Now re-reads the stored risk assessments, control mappings, recorded evidence integrity results and governance reviews. {lt ? (lt.schedule.mode === 'PERIODIC' ? `While the local API runs it also evaluates every ${lt.schedule.intervalSeconds} seconds${lt.schedule.nextRunAt ? ` (next ≈ ${stamp(lt.schedule.nextRunAt)})` : ''}.` : `Periodic evaluation is off${lt.schedule.reason ? `: ${lt.schedule.reason}` : ''}.`) : ''} Nothing is monitored while the API is stopped.</p>

    <div ref={evalStatusRef} tabIndex={-1} className="ga-pad" role="status" aria-live="polite">
      {evaluation.phase === 'running' && <div className="cc-info-strip">Evaluation started…</div>}
      {evaluation.phase === 'done' && evaluation.run && <div className={'cc-info-strip ' + (evaluation.run.outcome === 'COMPLETED' ? 'cc-risk-confirm' : 'pulse-warn')}>
        <span>{evaluation.run.outcome === 'COMPLETED' ? '✓ Evaluation completed' : '⚠ Evaluation partially completed — some sources were unavailable and their alerts were neither created nor cleared'} at {stamp(evaluation.run.completedAt)} ({evaluation.run.runId}): {runSummaryText(evaluation.run)}.
          {evaluation.run.errors.length > 0 && <ul className="ga-errors">{evaluation.run.errors.map(e => <li key={e}>{e}</li>)}</ul>}</span>
      </div>}
      {evaluation.phase === 'error' && <div className="cc-info-strip pulse-warn">⚠ Evaluation failed: {evaluation.message} Existing alerts were not changed and are not shown as current.</div>}
    </div>

    <div className="ga-counts" role="group" aria-label="Governance alert summary">
      <span><strong>{counts ? counts.active : '—'}</strong> Active alerts<small>open + acknowledged</small></span>
      <span><strong>{counts ? counts.critical : '—'}</strong> Critical<small>active</small></span>
      <span><strong>{counts ? counts.high : '—'}</strong> High<small>active</small></span>
      <span><strong>{counts ? counts.warning : '—'}</strong> Warning<small>active</small></span>
      <span><strong>{counts ? counts.acknowledged : '—'}</strong> Acknowledged<small>not remediated</small></span>
      <span><strong>{counts ? counts.cleared : '—'}</strong> Cleared<small>by evaluation</small></span>
      <span><strong className="ga-time">{lt?.latestCompleted ? stamp(lt.latestCompleted.completedAt) : 'None'}</strong> Last successful evaluation<small>{lt?.latestCompleted ? TRIGGER_LABELS[lt.latestCompleted.trigger] : 'no complete evaluation recorded'}</small></span>
      <span><strong className={'ga-health ga-health-' + (health ?? 'unknown').toLowerCase()}>{health ? HEALTH_LABELS[health] : latest.phase === 'error' ? 'Unknown' : '—'}</strong> Evaluation health<small>{lt?.latest ? `latest run ${stamp(lt.latest.completedAt)}` : latest.phase === 'error' ? 'status could not be read' : 'no run recorded'}</small></span>
    </div>
    {lt?.lastFailure && health === 'FAILED' && <div className="cc-info-strip pulse-warn ga-pad-x" role="status">⚠ Last evaluation attempt failed at {stamp(lt.lastFailure.at)} ({TRIGGER_LABELS[lt.lastFailure.trigger] ?? lt.lastFailure.trigger}): {lt.lastFailure.message} Alerts shown are from the last successful evaluation.</div>}
    {lt?.latest?.outcome === 'PARTIAL' && health === 'PARTIAL' && <div className="cc-info-strip pulse-warn ga-pad-x" role="status">⚠ The latest evaluation could not read every source: {lt.latest.errors.join(' ')} Affected alerts were kept, not cleared.</div>}
    {counts && counts.sourceUnavailable > 0 && <p className="pulse-fine ga-pad">{counts.sourceUnavailable} active alert(s) could not be re-evaluated because a source was unavailable; they remain active.</p>}

    <div className="cc-toolrow ga-filters">
      <select aria-label="Filter alerts by severity" value={filters.severity} onChange={e => set({severity: e.target.value})}><option value="All">All severities</option>{SEVERITIES.map(s => <option key={s} value={s}>{severityLabel(s)}</option>)}</select>
      <select aria-label="Filter alerts by status" value={filters.status} onChange={e => set({status: e.target.value})}><option value="ACTIVE">Active (open + acknowledged)</option><option value="All">All statuses</option>{Object.entries(STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <select aria-label="Filter alerts by AI system" value={filters.systemId} onChange={e => set({systemId: e.target.value})}><option value="All">All AI systems</option>{systemOptions.map(id => <option key={id} value={id}>{sysLabel(id)}{registeredName?.(id) ? ` (${id})` : ''}</option>)}</select>
      <select aria-label="Filter alerts by category" value={filters.category} onChange={e => set({category: e.target.value})}><option value="All">All categories</option>{Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <select aria-label="Filter alerts by monitoring rule" value={filters.ruleId} onChange={e => set({ruleId: e.target.value})}><option value="All">All rules</option>{(rules?.rules ?? []).map(r => <option key={r.ruleId} value={r.ruleId}>{r.ruleId} · {r.name}</option>)}</select>
      {filtered && <button className="cc-btn subtle" onClick={() => set(DEFAULT_ALERT_FILTERS)}>Reset filters</button>}
    </div>

    {list.phase === 'error' && <div className="cc-info-strip pulse-warn ga-pad-x" role="status">⚠ {list.message} {list.data ? 'Showing alerts last retrieved.' : 'No alerts are shown because none could be read.'}</div>}
    {!list.data ? <div className="cc-empty" role="status">{list.phase === 'loading' ? 'Loading governance alerts…' : 'Governance alerts unavailable.'}</div>
      : !list.data.alerts.length ? <div className="cc-empty">{list.data.counts.total === 0 ? (lt?.latest ? 'No governance alerts have been recorded. This means no configured rule found its condition in the stored records — not that the systems are compliant or risk-free.' : 'No evaluation has been recorded yet. Use Evaluate Now to evaluate the stored governance records.') : 'No alerts match these filters.'}</div>
      : <ScrollRegion label="Governance alert register"><table className="cc-table mon-table ga-table">
        <caption className="cc-sr">Governance alert register · {list.data.total} matching alert(s)</caption>
        <thead><tr><th scope="col">ALERT</th><th scope="col">SEVERITY</th><th scope="col">AI SYSTEM</th><th scope="col">RULE</th><th scope="col">SOURCE</th><th scope="col">FIRST DETECTED</th><th scope="col">STATUS</th><th scope="col">LAST EVALUATED</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
        <tbody>{list.data.alerts.map(x => <tr key={x.alertId} className={selected === x.alertId ? 'ga-row-selected' : undefined}>
          <td><div className="mon-cell"><b>{x.title}</b><small>{x.alertId}{x.occurrence > 1 ? ` · occurrence ${x.occurrence}` : ''}</small></div></td>
          <td><SeverityBadge severity={x.severity}/></td>
          <td><div className="mon-cell">{sysLabel(x.systemId)}<small>{x.systemId}</small></div></td>
          <td><div className="mon-cell">{x.ruleName}<small>{x.ruleId} · v{x.ruleVersion}</small></div></td>
          <td><div className="mon-cell">{SOURCE_LABELS[x.sourceType] ?? x.sourceType}<small>{x.sourceRecordId}</small></div></td>
          <td>{stamp(x.firstDetectedAt)}</td>
          <td><StatusBadge status={x.status}/>{x.evaluationResult === 'SOURCE_UNAVAILABLE' && <small className="ga-unavail">Source unavailable</small>}</td>
          <td>{stamp(x.lastEvaluatedAt)}</td>
          <td><button id={domId(x.alertId)} className="cc-btn text" onClick={() => openDetail(x.alertId)} aria-label={`View details of alert ${x.alertId}: ${x.title}`} aria-expanded={selected === x.alertId}>Details →</button></td>
        </tr>)}</tbody>
      </table></ScrollRegion>}
    {list.data && list.data.total > list.data.alerts.length && <p className="pulse-fine ga-pad">Showing {list.data.alerts.length} of {list.data.total} matching alerts.</p>}

    {selected && <section className="ga-detail" aria-labelledby="ga-detail-title">
      {detail.phase === 'error' && !a && <div className="cc-info-strip pulse-warn" role="status">⚠ {detail.message} <button className="cc-btn text" onClick={() => { void loadDetail(selected); }}>Retry</button> <button className="cc-btn subtle" onClick={closeDetail}>Close</button></div>}
      {!a && detail.phase === 'loading' && <p className="pulse-fine" role="status">Loading alert details…</p>}
      {a && d && <>
        <div className="ga-detail-head">
          <div><span className="cc-eyebrow">{a.alertId} · {CATEGORY_LABELS[a.category] ?? a.category}</span><h3 id="ga-detail-title" ref={detailHeading} tabIndex={-1}>{a.title}</h3></div>
          <div className="ga-detail-badges"><SeverityBadge severity={a.severity}/><StatusBadge status={a.status}/><button className="cc-btn subtle" onClick={closeDetail}>Close details</button></div>
        </div>
        <p className="reg-prewrap">{a.description}</p>
        <dl className="pulse-facts ga-facts">
          <div><dt>AI system</dt><dd>{sysLabel(a.systemId)} <small>{a.systemId}</small></dd></div>
          <div><dt>Monitoring rule</dt><dd>{d.rule.name} <small>{d.rule.ruleId} · version {a.ruleVersion}</small></dd></div>
          <div><dt>Why it was generated</dt><dd>{d.rule.triggerCondition}</dd></div>
          <div><dt>When it clears</dt><dd>{d.rule.clearCondition}</dd></div>
          <div><dt>Supporting source record</dt><dd>{SOURCE_LABELS[a.sourceType] ?? a.sourceType} <code>{a.sourceRecordId}</code> <small>source reference {a.sourceRevision}</small></dd></div>
          <div><dt>Current condition</dt><dd>{RESULT_LABELS[a.evaluationResult]}{a.clearReason && <small>{a.clearReason}</small>}</dd></div>
          <div><dt>First detected</dt><dd>{stamp(a.firstDetectedAt)}{a.occurrence > 1 && <small>current occurrence {a.occurrence} detected {stamp(a.occurrenceDetectedAt)}</small>}</dd></div>
          <div><dt>Last evaluated</dt><dd>{stamp(a.lastEvaluatedAt)} <small>{a.lastEvaluationId}</small></dd></div>
          <div><dt>Acknowledgment</dt><dd>{a.acknowledgment === 'ACKNOWLEDGED' ? <>Acknowledged {stamp(a.acknowledgedAt)} <small>{ACK_LIMITATION}. “{a.acknowledgmentNote}”</small></> : 'Not acknowledged'}</dd></div>
          {a.status === 'CLEARED' && <div><dt>Cleared</dt><dd>{stamp(a.clearedAt)} <small>by a successful evaluation of stored records</small></dd></div>}
        </dl>
        {contextFacts(a.context).length > 0 && <><h4 className="ga-h4">Recorded facts</h4><dl className="ga-context">{contextFacts(a.context).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></>}
        {Array.isArray(a.context.changes) && (a.context.changes as Array<{kind: string; subjectId: string; previous: string | null; current: string | null}>).length > 0 && <><h4 className="ga-h4">Recorded context changes</h4><ul className="ga-list">{(a.context.changes as Array<{kind: string; subjectId: string; previous: string | null; current: string | null}>).map((c, i) => <li key={i}>{c.kind} · {c.subjectId}{c.previous !== null || c.current !== null ? `: ${c.previous ?? '—'} → ${c.current ?? '—'}` : ''}</li>)}</ul></>}
        {Array.isArray(a.context.findings) && (a.context.findings as Array<{findingId: string; category: string; priority: string; status: string; description: string}>).length > 0 && <><h4 className="ga-h4">Recorded review findings <small>(reviewer observations, not verified failures)</small></h4><ul className="ga-list">{(a.context.findings as Array<{findingId: string; category: string; priority: string; status: string; description: string}>).map(f => <li key={f.findingId}><code>{f.findingId}</code> · {f.category} · {f.priority} · {f.status} — {f.description}</li>)}</ul></>}
        {onOpenSource && registeredName?.(a.systemId) && <div className="gr-nav"><span>Investigate:</span><button id={'ga-src-' + a.alertId} className="cc-btn text" onClick={() => (RECORD_SECTIONS.includes(a.sourceLink.section) ? onOpenSource(a.systemId, a.sourceLink.section, domId(a.alertId), a.sourceLink.recordId) : onOpenSource(a.systemId, a.sourceLink.section, domId(a.alertId)))}>Open {SECTION_LABELS[a.sourceLink.section]}{RECORD_SECTIONS.includes(a.sourceLink.section) ? ` ${a.sourceLink.recordId}` : ''} of {sysLabel(a.systemId)} →</button></div>}
        {a.category === 'MODEL_DRIFT' && <p className="pulse-fine">A drift alert reports that an internal metric threshold was met or exceeded in a stored evaluation. It is not proof of model failure, unsafe behaviour, unfairness or noncompliance, and only a newer valid evaluation below the threshold clears it — an insufficient-data or failed window never does.</p>}
        {a.category === 'MODEL_PERFORMANCE' && <p className="pulse-fine">A performance alert records that a server-calculated metric deteriorated beyond a configured internal tolerance relative to a Recorded Performance Reference. Outcome labels are supplied data and were not independently verified. It is not proof of model failure, and only a newer valid evaluation within the tolerance clears it — an insufficient-data evaluation never does.</p>}
        {(a.category === 'LLM_EVALUATION' || a.category === 'RAG_EVALUATION') && <p className="pulse-fine">An LLM / RAG alert records that a server-calculated literal check on recorded responses or retrieval results was outside a configured internal threshold for an explicit test case. Semantic grounding was not independently evaluated; it is not proof of hallucination, unsafe behaviour or noncompliance. Only a newer valid evaluation of the same test-case check clears it — a missing execution, an insufficient-coverage evaluation or a changed test case never does{a.context.checkCurrentlyConfigured === false ? ' (this check is no longer in the current suite revision: suspended, not cleared)' : ''}.</p>}
        {a.category === 'AGENT_RUNTIME' && <p className="pulse-fine">An agentic runtime alert records a retrospective policy outcome of a server evaluation of a recorded agent trace. No agent, tool or model was executed and nothing was blocked: WOULD_BLOCK is a retrospective policy outcome, not an enforcement action. Approval claims in traces are never verified. Recorded incidents are never cleared by a later run or a policy change{a.ruleId === 'GMR-AGT-004' ? '; this execution-limit condition clears only when a newer evaluation of the same limit and threshold is within the limit' : ''}{a.context.checkCurrentlyConfigured === false ? ' (this limit is no longer configured in the current policy revision: suspended, not cleared)' : ''}.</p>}
        {a.category === 'AI_LINEAGE' && <p className="pulse-fine">An AI lineage alert records a condition of a declared lineage relationship or of the latest complete AI-BOM snapshot, read from stored records only. It does not prove that a real dependency is missing or broken, does not verify supplier or deployment facts and changes no risk decision, control, evidence or authorization. It clears only when its condition was evaluated and is absent{a.ruleId === 'GMR-LIN-003' ? ' — a new snapshot is never generated automatically' : ''}; when a discovery source is unavailable the rule is not evaluated and the alert is kept.</p>}
        {a.category === 'THIRD_PARTY_RISK' && <p className="pulse-fine">A third-party AI risk alert records a condition of a declared supplier dependency or a recorded supplier assessment. Supplier evidence is not verified: the alert does not prove a supplier failure, outage, contract breach or data-processing fact, approves or rejects no supplier and changes no risk decision, control, evidence or authorization. It clears only when its condition was evaluated and is absent; missing or not-evaluated information never clears it, and a retired or downgraded dependency keeps an active alert (suspended).{a.ruleId === 'GMR-TPR-005' ? ' Recorded concentration is a count of recorded dependencies — no outage is predicted.' : ''}</p>}
        {a.category === 'REGULATORY_TRACEABILITY' && <p className="pulse-fine">A regulatory traceability alert records a condition of a recorded applicability determination or control crosswalk. It is an observation, not a legal determination: it does not establish that a law applies, that a requirement is violated or met, or that the system is high-risk, and it changes no risk decision, control, evidence or authorization. It clears only when its condition was evaluated and is absent; acknowledging it records triage only.</p>}
        {a.category === 'GOVERNANCE_OPERATING_MODEL' && <p className="pulse-fine">A governance operating-model alert records a condition of a declared accountability assignment, oversight schedule, follow-up action or escalation scoped to this AI system (no Accountable role recorded, or a recorded date that has passed). It is not a compliance finding and does not determine organisational authority or governance effectiveness. Closing an escalation or completing an action never resolves another alert; this alert clears only when its condition was evaluated and is absent, and acknowledging it records triage only.</p>}
        {a.category === 'INCIDENT_MANAGEMENT' && <p className="pulse-fine">An incident-management alert records a condition of a recorded incident, response action or reporting-review requirement (a passed triage due date or target date, or an open review). It is an observation, not a determination: it does not establish that an incident occurred, its severity or cause, or any reporting obligation or deadline, and nothing is executed or sent. It clears only when its condition was evaluated and is absent; acknowledging it records triage only.</p>}
        {a.category === 'MODEL_FAIRNESS' && <p className="pulse-fine">A fairness alert records a statistical disparity between configured groups under the stated configuration and minimum group support. It is not a legal determination or proof of discrimination, fairness definitions can conflict, and only a newer valid evaluation within the threshold clears it — insufficient group support never does.</p>}
        {onOpenSource && !registeredName?.(a.systemId) && <p className="pulse-fine">The affected system is not in the loaded registry list, so it cannot be opened from here.</p>}

        <div ref={ackRef} tabIndex={-1} role="status">{ackMessage && <div className={'cc-info-strip ' + (ackMessage.error ? 'pulse-warn' : 'cc-risk-confirm')}>{ackMessage.error ? '⚠ ' : '✓ '}{ackMessage.text}</div>}</div>
        {a.status === 'OPEN' && <form className="ga-ack" onSubmit={e => { e.preventDefault(); void acknowledge(a); }} noValidate>
          <h4 className="ga-h4">Acknowledge alert</h4>
          <p className="pulse-fine">Acknowledging records that this alert has been seen and is being followed up. It does <b>not</b> mark the condition corrected and does not change the risk decision, mapping, evidence or review. {ACK_LIMITATION}.</p>
          <label htmlFor="ga-ack-note">Acknowledgment note <small>({ACK_NOTE_LIMITS.min}–{ACK_NOTE_LIMITS.max} characters)</small></label>
          <textarea id="ga-ack-note" value={note} maxLength={ACK_NOTE_LIMITS.max * 2} onChange={e => setNote(e.target.value)} aria-invalid={noteError ? true : undefined} aria-describedby={noteError ? 'ga-ack-note-error' : undefined}/>
          {noteError && <p id="ga-ack-note-error" className="reg-error" role="alert">{noteError}</p>}
          <button type="submit" className="cc-btn primary" disabled={ackBusy}>{ackBusy ? 'Recording…' : 'Acknowledge alert'}</button>
        </form>}
        {a.status === 'ACKNOWLEDGED' && <p className="pulse-fine">This occurrence is acknowledged. It stays active until an evaluation finds the condition no longer present in the stored records.</p>}

        <h4 className="ga-h4">Alert history</h4>
        {d.events.length === 0 ? <p className="cc-empty">No history events recorded.</p> : <ScrollRegion label="Alert history table"><table className="cc-table ga-history">
          <caption className="cc-sr">History of alert {a.alertId}, newest first</caption>
          <thead><tr><th scope="col">DATE / TIME</th><th scope="col">EVENT</th><th scope="col">STATUS</th><th scope="col">DETAIL</th></tr></thead>
          <tbody>{d.events.map(e => <tr key={e.eventId}>
            <td><time dateTime={e.recordedAt}>{stamp(e.recordedAt)}</time><small>{e.eventId}</small></td>
            <td>{EVENT_LABELS[e.eventType] ?? e.eventType}{e.eventType === 'ACKNOWLEDGED' && <small>{ACK_LIMITATION}</small>}</td>
            <td>{e.previousStatus ? `${statusLabel(e.previousStatus)} → ` : ''}{statusLabel(e.newStatus)}</td>
            <td className="reg-prewrap">{e.note ?? '—'}{e.evaluationId && <small>evaluation {e.evaluationId}</small>}</td>
          </tr>)}</tbody>
        </table></ScrollRegion>}
        {d.page.total > d.events.length && <p className="pulse-fine">Showing the {d.events.length} most recent of {d.page.total} history events.</p>}
      </>}
    </section>}

    {rules && <details className="mon-rules ga-rules"><summary>Monitoring rule catalog ({rules.rules.length} rules · {rules.rulesetVersion} · internal demonstration rule set)</summary>
      <ul>{rules.rules.map(r => <li key={r.ruleId}><b>{r.ruleId} · {r.name}</b> (v{r.version}, {severityLabel(r.severity)}, {r.coverage === 'INFORMATIONAL_GAP' ? 'informational' : 'recorded condition'}) — {r.description} <i>Triggers:</i> {r.triggerCondition} <i>Clears:</i> {r.clearCondition}</li>)}</ul>
      <p>These rules do not represent ISO/IEC 42001, NIST AI RMF or EU AI Act compliance.</p>
    </details>}
    <p className="pulse-fine ga-pad">{SEVERITY_DISCLAIMER} {COVERAGE_DISCLAIMER} Monitoring never changes risk decisions, authorization (Unknown), control mappings, evidence or governance reviews.</p>
  </section>;
}
