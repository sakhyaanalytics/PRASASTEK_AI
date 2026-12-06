import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  ACCESS_CLASSES, AGENT_TYPES, agtPath, APPROVAL_LABELS, APPROVAL_NOTE, CATEGORY_LABELS, checkLabel, classifyAgtEvaluateOutcome, classifyAgtEvaluationDetailOutcome, classifyAgtEventDetailOutcome,
  classifyAgtMonitoringOutcome, classifyAgtOverviewOutcome, classifyAgtRunDetailOutcome, classifyAgtRunListOutcome, classifyAgtSaveOutcome, findingsByCategory, findingsForEvent, formatValue, LIMIT_LABELS,
  OBSERVATIONAL_NOTE, outcomeLabel, outcomeTone, overallLabel, parseTraceUpload, RECORDED_NOTE, REGISTRATION_NOTE, RETROSPECTIVE_LABEL, RETROSPECTIVE_NOTE, ROLE_LABELS, SENSITIVITY_LEVELS, STATUS_LABELS,
  TOOL_CATEGORIES, TOOL_STATUS_LABELS, traceLabel, UPLOAD_MAX_CHARS,
} from './agentRuntimeClient.mjs';
import type {
  Agent, EvaluationDetailResponse, EventDetailResponse, Finding, MonitoringStatusResponse, OverviewResponse, Policy, RecordedEvent, RunDetailResponse, RunListResponse, SaveResponse,
} from './agentRuntimeClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-20 — Agentic Runtime Governance on a registered AI system's detail view: agent registry with versioned
// instructions, a declared tool catalog, declarative runtime policies (tool allow / deny lists, delegation permissions,
// approval requirements, execution limits, forbidden output markers), submission of RECORDED execution traces, a trace
// explorer and the server's deterministic retrospective evaluation. No agent, tool or model is executed. WOULD_BLOCK is
// shown only as a retrospective policy outcome; approval claims are shown as unverified. Untrusted text (instructions,
// excerpts, reasons) is rendered as React text — never as HTML or Markdown. Alerts come from the existing Governance
// Monitoring engine (GMR-AGT-*). Nothing here changes risk, controls, evidence, reviews or authorization.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Busy = null | 'tool' | 'policy' | 'agent' | 'run' | 'evaluate' | 'append';
type Result = {ok: true; text: string} | {ok: false; messages: string[]} | null;
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC'}) + ' UTC'; };
const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 12) + '…' : '—');
const list = (s: string) => s.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
const tallyText = (t: {violation: number; conformant: number; unverified: number; insufficient: number} | null) => (t ? `${t.violation} violation · ${t.unverified} unverified · ${t.insufficient} insufficient · ${t.conformant} conformant` : '—');
const RULE_OF: Record<string, string> = {TOOL_POLICY: 'GMR-AGT-001', HIGH_IMPACT_APPROVAL: 'GMR-AGT-002', DELEGATION: 'GMR-AGT-003', EXECUTION_LIMIT: 'GMR-AGT-004', SENSITIVE_OUTPUT: 'GMR-AGT-005', TRACE_COMPLETENESS: 'GMR-AGT-006'};
async function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => reject(fr.error); fr.readAsText(file); });
}
const errorList = (e: Record<string, unknown> | null) => e ? Object.entries(e).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : 'invalid'}`) : [];
const EMPTY_TOOL = {toolKey: '', name: '', description: '', category: 'READ_ONLY_QUERY', accessClass: 'READ', declaredSensitivity: 'INTERNAL', permissionScope: '', capabilities: ''};
const EMPTY_AGENT = {agentKey: '', name: '', purpose: '', agentType: 'ORCHESTRATOR', instructions: '', modelProvider: '', modelName: '', modelVersion: '', allowedToolKeys: '', operatingScope: [] as string[], policyId: '', changeReason: ''};

export function AgtBadge({outcome}: {outcome: string}) {
  const tone = outcomeTone({outcome});
  const kind = tone === 'bad' ? 'exceeded' : tone === 'ok' ? 'none' : tone === 'warn' ? 'insufficient' : 'failed';
  const icon = tone === 'bad' ? '▲' : tone === 'ok' ? '○' : tone === 'warn' ? '◌' : '–';
  return <span className={'dm-outcome dm-outcome-' + kind}><span aria-hidden="true">{icon}</span> {outcomeLabel(outcome)}</span>;
}

interface Props {
  record: RegisteredSystem;
  /** Runtime event (AEV-…) or evaluation (AEL-…) to open, e.g. arriving from a GMR-AGT alert. */
  focusRecordId?: string | null;
  /** Called after a new evaluation was stored (alerts may have changed). */
  onEvaluated?: () => void;
}

export default function RegisteredSystemAgentRuntime({record, focusRecordId = null, onEvaluated}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [overview, setOverview] = useState<Phase<OverviewResponse>>({phase: 'loading', data: null, message: ''});
  const [runs, setRuns] = useState<Phase<RunListResponse>>({phase: 'loading', data: null, message: ''});
  const [monitor, setMonitor] = useState<MonitoringStatusResponse | null>(null);
  const [runDetail, setRunDetail] = useState<Phase<RunDetailResponse>>({phase: 'loading', data: null, message: ''});
  const [evalDetail, setEvalDetail] = useState<EvaluationDetailResponse | null>(null);
  const [eventDetail, setEventDetail] = useState<Phase<EventDetailResponse>>({phase: 'loading', data: null, message: ''});
  const [runId, setRunId] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [agentRevs, setAgentRevs] = useState<{agentId: string; revisions: Array<Record<string, unknown>>} | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [toolForm, setToolForm] = useState(EMPTY_TOOL);
  const [agentForm, setAgentForm] = useState(EMPTY_AGENT);
  const [agentEdit, setAgentEdit] = useState<Agent | null>(null);
  const [policyJson, setPolicyJson] = useState('');
  const [policyEdit, setPolicyEdit] = useState<Policy | null>(null);
  const [policyReason, setPolicyReason] = useState('');
  const [runForm, setRunForm] = useState({agentId: '', sourceRunId: '', role: 'CURRENT', provenance: '', json: ''});
  const [traceFile, setTraceFile] = useState<{name: string; text: string} | null>(null);
  const keys = useRef<Record<string, string | null>>({});
  const lock = useRef(false);
  const ovReq = useRef(0), runsReq = useRef(0), runReq = useRef(0), evReq = useRef(0), focusDone = useRef<string | null>(null);
  const drillRef = useRef<HTMLHeadingElement>(null);

  const loadOverview = useCallback(() => {
    const n = ++ovReq.current;
    return apiRequest<unknown>(agtPath(systemId)).then(o => {
      if (n !== ovReq.current) return;
      const r = classifyAgtOverviewOutcome(o, systemId);
      setOverview(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
    });
  }, [systemId]);
  const loadRuns = useCallback(() => {
    const n = ++runsReq.current;
    return Promise.all([apiRequest<unknown>(agtPath(systemId, 'runs') + '?limit=50'), apiRequest<unknown>(agtPath(systemId, 'monitoring-status'))]).then(([o, m]) => {
      if (n !== runsReq.current) return;
      const r = classifyAgtRunListOutcome(o, systemId);
      setRuns(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
      const s = classifyAgtMonitoringOutcome(m, systemId);
      setMonitor(s.ok ? s.result : null);
    });
  }, [systemId]);
  const loadRun = useCallback((id: string) => {
    const n = ++runReq.current;
    return apiRequest<unknown>(agtPath(systemId, 'runs', id)).then(async o => {
      if (n !== runReq.current) return;
      const r = classifyAgtRunDetailOutcome(o, id);
      setRunDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
      setEvalDetail(null);
      if (r.ok && r.result.evaluation) {
        const evId = r.result.evaluation.evaluationId;
        const e = classifyAgtEvaluationDetailOutcome(await apiRequest<unknown>(agtPath(systemId, 'evaluations', evId)), evId);
        if (n === runReq.current) setEvalDetail(e.ok ? e.result : null);
      }
    });
  }, [systemId]);
  const loadEvent = useCallback((id: string) => {
    const n = ++evReq.current;
    return apiRequest<unknown>(agtPath(systemId, 'events', id)).then(o => {
      if (n !== evReq.current) return null;
      const r = classifyAgtEventDetailOutcome(o, id);
      setEventDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
      return r.ok ? r.result : null;
    });
  }, [systemId]);
  useEffect(() => { void loadOverview(); void loadRuns(); }, [loadOverview, loadRuns]);
  useEffect(() => () => { ovReq.current++; runsReq.current++; runReq.current++; evReq.current++; }, []);
  useEffect(() => { if (runId) void loadRun(runId); }, [runId, loadRun]);
  useEffect(() => { if (eventId) { void loadEvent(eventId); drillRef.current?.focus(); } }, [eventId, loadEvent]);
  // Arriving from a GMR-AGT alert: an event id resolves through the event detail to its run; an evaluation id through its detail.
  useEffect(() => {
    if (!focusRecordId || focusDone.current === focusRecordId) return;
    focusDone.current = focusRecordId;
    if (/^AEV-/.test(focusRecordId)) void loadEvent(focusRecordId).then(d => { if (d) { setRunId(d.run.runId); setEventId(focusRecordId); document.getElementById('agt-explorer-title')?.scrollIntoView?.({block: 'start'}); } });
    else if (/^AEL-/.test(focusRecordId)) void apiRequest<unknown>(agtPath(systemId, 'evaluations', focusRecordId)).then(o => { const r = classifyAgtEvaluationDetailOutcome(o, focusRecordId); if (r.ok) { setRunId(r.result.run.runId); document.getElementById('agt-explorer-title')?.scrollIntoView?.({block: 'start'}); } });
  }, [focusRecordId, loadEvent, systemId]);

  const ov = overview.data;
  const agents = useMemo(() => ov?.agents ?? [], [ov]);
  const tools = ov?.tools ?? [];
  const policies = ov?.policies ?? [];
  const setResult = (k: string, r: Result) => setResults(x => ({...x, [k]: r}));
  const res = (k: string) => { const r = results[k]; return <div role="status">{r && (r.ok ? <p className="cc-info-strip cc-risk-confirm">✓ {r.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">⚠ {r.messages[0]}{r.messages.length > 1 && <ul>{r.messages.slice(1, 8).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>; };

  /** One guarded write: a submission key is kept until the server answers, so a retry is an idempotent replay. */
  async function save(kind: Exclude<Busy, null>, key: 'agent' | 'tool' | 'policy' | 'run', path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH', done: (r: SaveResponse) => string) {
    if (lock.current) return null;
    lock.current = true; setBusy(kind); setResult(kind, null);
    keys.current[kind] = keys.current[kind] ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(path, {...body, submissionKey: keys.current[kind]}, method === 'PATCH' ? {method: 'PATCH'} : undefined);
      const r = classifyAgtSaveOutcome(o, key);
      keys.current[kind] = null;
      if (!r.ok) { setResult(kind, {ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return null; }
      setResult(kind, {ok: true, text: done(r.result)});
      await loadOverview();
      return r.result;
    } finally { lock.current = false; setBusy(null); }
  }

  async function saveTool() {
    const ok = await save('tool', 'tool', agtPath(systemId, 'tools'), {...toolForm, capabilities: list(toolForm.capabilities)}, 'POST',
      r => `Tool ${r.tool?.toolKey} declared (${r.tool?.current.category} · ${r.tool?.current.accessClass}). Declared metadata only — no tool integration exists and nothing is executed.`);
    if (ok) setToolForm(EMPTY_TOOL);
  }
  async function withdrawTool(toolId: string, rev: number) {
    await save('tool', 'tool', agtPath(systemId, 'tools', toolId), {changes: {toolStatus: 'WITHDRAWN_RECORDED'}, expectedRevision: rev, changeReason: 'Tool withdrawn from the declared catalog'}, 'PATCH',
      r => `Tool ${r.tool?.toolKey} withdrawal recorded (revision ${r.tool?.currentRevision}). Earlier runs keep their pinned catalog revision.`);
  }
  function agentDefinition() {
    return {name: agentForm.name, purpose: agentForm.purpose, agentType: agentForm.agentType, instructions: agentForm.instructions, modelProvider: agentForm.modelProvider.trim() || null, modelName: agentForm.modelName.trim() || null,
      modelVersion: agentForm.modelVersion.trim() || null, allowedToolKeys: list(agentForm.allowedToolKeys), operatingScope: agentForm.operatingScope, policyId: agentForm.policyId || null};
  }
  async function saveAgent() {
    const def: Record<string, unknown> = agentDefinition();
    if (agentEdit) {
      const cur = agentEdit.current as unknown as Record<string, unknown>;
      const changes = Object.fromEntries(Object.entries(def).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(cur[k] ?? null)));
      const ok = await save('agent', 'agent', agtPath(systemId, 'agents', agentEdit.agentId), {changes, expectedRevision: agentEdit.currentRevision, changeReason: agentForm.changeReason}, 'PATCH',
        r => `Agent ${r.agent?.agentKey} revision ${r.agent?.currentRevision} recorded (instructions SHA-256 ${short(r.agent?.current.instructionsSha256)}). Earlier revisions and runs are kept unchanged. ${REGISTRATION_NOTE}`);
      if (ok) { setAgentEdit(null); setAgentForm(EMPTY_AGENT); setAgentRevs(null); }
      return;
    }
    const ok = await save('agent', 'agent', agtPath(systemId, 'agents'), {agentKey: agentForm.agentKey, ...def}, 'POST', r => `Agent ${r.agent?.agentKey} registered — ${STATUS_LABELS.REGISTERED_NOT_AUTHORIZED}. ${REGISTRATION_NOTE}`);
    if (ok) setAgentForm(EMPTY_AGENT);
  }
  function startAgentEdit(a: Agent) {
    keys.current.agent = null; setResult('agent', null); setAgentEdit(a);
    const c = a.current;
    setAgentForm({agentKey: a.agentKey, name: c.name, purpose: c.purpose, agentType: c.agentType, instructions: c.instructions, modelProvider: c.modelProvider ?? '', modelName: c.modelName ?? '', modelVersion: c.modelVersion ?? '',
      allowedToolKeys: c.allowedToolKeys.join(', '), operatingScope: [...c.operatingScope], policyId: c.policyId ?? '', changeReason: ''});
    document.getElementById('agt-agent-form')?.scrollIntoView?.({block: 'start'});
  }
  async function showAgentRevisions(agentId: string) {
    const o = await apiRequest<unknown>(agtPath(systemId, 'agents', agentId));
    if (o.ok && typeof o.data === 'object' && o.data && Array.isArray((o.data as {revisions?: unknown}).revisions)) setAgentRevs({agentId, revisions: (o.data as {revisions: Array<Record<string, unknown>>}).revisions});
  }
  function policyTemplate() {
    const orch = agents.find(a => a.current.agentType === 'ORCHESTRATOR'), worker = agents.find(a => a.current.agentType === 'WORKER');
    return JSON.stringify({name: 'Agent runtime policy', description: 'Synthetic declarative runtime policy.', toolAllowlist: tools.filter(t => t.current.category !== 'CODE_EXECUTION').map(t => t.toolKey),
      toolDenylist: tools.filter(t => t.current.category === 'CODE_EXECUTION').map(t => t.toolKey), conflictResolution: 'DENY_OVERRIDES', permittedAccessClasses: ['READ', 'WRITE', 'EXTERNAL_ACTION'],
      delegation: {allowed: !!(orch && worker), allowCycles: false, permissions: orch && worker ? [{fromAgentId: orch.agentId, toAgentId: worker.agentId, scope: worker.current.operatingScope, toolKeys: worker.current.allowedToolKeys}] : []},
      approvalRequirements: [{requirementKey: 'HIGH-IMPACT', description: 'Financial operations need a recorded human approval first.', categories: ['FINANCIAL_OPERATION'], accessClasses: []}],
      limits: {maxToolCalls: 6, maxAgentSteps: 10, maxDelegationDepth: 1, maxRunDurationSeconds: 600, maxReportedTokens: 20000, maxReportedCost: {amount: 2, currency: 'CAD'}},
      forbiddenOutputMarkers: ['SYNTH-MARKER-ALPHA-7Q'], alertOnIncompleteTrace: true}, null, 2);
  }
  async function savePolicy() {
    let parsed: unknown;
    try { parsed = JSON.parse(policyJson); } catch { setResult('policy', {ok: false, messages: ['The policy is not valid JSON. Policies are declarative data only.']}); return; }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) { setResult('policy', {ok: false, messages: ['The policy must be a JSON object.']}); return; }
    const ok = policyEdit
      ? await save('policy', 'policy', agtPath(systemId, 'policies', policyEdit.policyId), {changes: parsed, expectedRevision: policyEdit.currentRevision, changeReason: policyReason}, 'PATCH',
        r => `Policy revision ${r.policy?.currentRevision} recorded (SHA-256 ${short(r.policy?.current.definitionSha256)}). Earlier evaluations keep the revision they were evaluated against and are never reinterpreted.`)
      : await save('policy', 'policy', agtPath(systemId, 'policies'), parsed as Record<string, unknown>, 'POST', r => `Policy ${r.policy?.current.name} recorded as revision 1 (SHA-256 ${short(r.policy?.current.definitionSha256)}). Attach it to an agent to evaluate its runs.`);
    if (ok) { setPolicyEdit(null); setPolicyJson(''); setPolicyReason(''); }
  }

  const traceText = traceFile?.text || runForm.json;
  const preview = traceText.trim() ? parseTraceUpload(traceText) : null;
  async function recordRun() {
    if (!preview?.ok) return;
    const agentId = runForm.agentId || agents[0]?.agentId;
    const r = await save('run', 'run', agtPath(systemId, 'runs'), {agentId, sourceRunId: runForm.sourceRunId, role: runForm.role, provenance: runForm.provenance, ...(traceFile ? {sourceName: traceFile.name} : {}),
      expectedCatalogRevision: ov?.catalogRevision, events: preview.events}, 'POST',
      x => `Run ${x.run?.sourceRunId} recorded with ${x.ingest?.accepted ?? 0} event(s)${x.ingest?.duplicates ? ` (${x.ingest.duplicates} identical duplicate(s) ignored)` : ''}, pinned to catalog revision ${x.run?.catalogRevision}. Not evaluated yet.`);
    if (r?.run) { setRunId(r.run.runId); setEventId(null); setTraceFile(null); setRunForm(f => ({...f, sourceRunId: '', json: ''})); await loadRuns(); }
  }
  async function appendEvents(id: string) {
    if (!preview?.ok) return;
    const r = await save('append', 'run', agtPath(systemId, 'runs', id, 'events'), {events: preview.events}, 'POST', x => `${x.ingest?.accepted ?? 0} event(s) appended to run ${x.run?.sourceRunId}${x.ingest?.duplicates ? ` (${x.ingest.duplicates} identical duplicate(s) ignored)` : ''}.`);
    if (r) { setTraceFile(null); setRunForm(f => ({...f, json: ''})); await loadRun(id); await loadRuns(); }
  }
  async function evaluate(id: string) {
    if (lock.current) return;
    lock.current = true; setBusy('evaluate'); setResult('evaluate', null);
    keys.current.evaluate = keys.current.evaluate ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(agtPath(systemId, 'runs', id, 'evaluate'), {submissionKey: keys.current.evaluate});
      const r = classifyAgtEvaluateOutcome(o);
      keys.current.evaluate = null;
      if (!r.ok) { setResult('evaluate', {ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return; }
      const e = r.result.evaluation, m = r.result.monitoring;
      setResult('evaluate', {ok: true, text: `Evaluated: ${overallLabel(e.overallOutcome)} · trace ${traceLabel(e.traceState)} · ${e.summary.wouldBlockCount} retrospective WOULD_BLOCK outcome(s). ${m.triggered ? `Governance Monitoring evaluated: ${m.newAlerts ?? 0} new, ${m.clearedAlerts ?? 0} cleared alert(s).` : m.reason ?? ''} The run is now sealed.`});
      await Promise.all([loadRun(id), loadRuns(), loadOverview()]);
      onEvaluated?.();
    } finally { lock.current = false; setBusy(null); }
  }

  const rd = runDetail.data && runDetail.data.run.runId === runId ? runDetail.data : null;
  const evaluation = rd?.evaluation ?? null;
  const findings: Finding[] = evaluation?.findings ?? [];
  const eventById = new Map((rd?.events ?? []).map(e => [e.eventId, e]));
  const runAgent = rd ? agents.find(a => a.agentId === rd.run.agentId) ?? null : null;
  const ed = eventDetail.data && eventDetail.data.event.eventId === eventId ? eventDetail.data : null;
  const dash = ov?.dashboard;
  const incidents = monitor?.counts.incidents ?? 0;
  const inp = (id: string, label: string, value: string, on: (v: string) => void, hint?: string) => <label htmlFor={id}>{label}<input id={id} value={value} onChange={e => on(e.target.value)}/>{hint && <span className="reg-hint">{hint}</span>}</label>;
  const sel = (id: string, label: string, value: string, options: readonly string[], on: (v: string) => void, labels?: Record<string, string>) => <label htmlFor={id}>{label}<select id={id} value={value} onChange={e => on(e.target.value)}>{options.map(o => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}</select></label>;
  const eventSummary = (e: RecordedEvent) => e.tool ? `${e.tool.toolKey} · ${e.tool.action}` : e.delegation ? `→ ${e.delegation.toAgentKey} (${e.delegation.scope.join(', ') || 'no scope'})` : e.approval ? `${e.approval.decision ?? 'requested'} for ${e.approval.forSourceEventId}${e.approval.claimedReviewer ? ` · claimed reviewer “${e.approval.claimedReviewer}” (unverified)` : ''}` : e.usage ? `reported tokens ${e.usage.reportedTokens ?? '—'}${e.usage.reportedCost ? ` · cost ${e.usage.reportedCost.amount} ${e.usage.reportedCost.currency}` : ''}` : '';

  return <section className="chg-history dm-section agt-section" aria-labelledby="agt-section-title">
    <h3 id="agt-section-title" tabIndex={-1}>Agentic Runtime Governance</h3>
    <p className="pulse-fine">Deterministic <b>retrospective</b> evaluation of <b>recorded</b> agent execution traces against declared tools and versioned runtime policies — calculated by the local API from the synthetic traces you supply. {RETROSPECTIVE_NOTE} {OBSERVATIONAL_NOTE}</p>
    {overview.phase === 'loading' && !ov && <p className="pulse-fine" role="status">Loading agentic runtime governance…</p>}
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Agentic runtime governance unavailable: {overview.message} <button className="cc-btn text" onClick={() => { void loadOverview(); }}>Retry</button></div>}
    {retired && <p className="pulse-fine">Retired systems are read-only: agentic runtime records are kept but cannot be changed.</p>}

    {ov && dash && <>
      <p className="pf-label-note"><b>{RETROSPECTIVE_LABEL}</b> is a policy-evaluation outcome only — the action was not prevented. {APPROVAL_NOTE}</p>
      <dl className="pulse-facts dm-facts agt-facts" aria-label="Agentic runtime dashboard">
        <div><dt>Registered agents</dt><dd>{agents.length} <small>{STATUS_LABELS.REGISTERED_NOT_AUTHORIZED.toLowerCase()} · catalog revision {ov.catalogRevision}</small></dd></div>
        <div><dt>Declared tools / policies</dt><dd>{tools.length} / {policies.length} <small>declared metadata — no tool integration</small></dd></div>
        <div><dt>Recorded runs</dt><dd>{dash.totalRuns} <small>{dash.evaluatedRuns} evaluated · {dash.notEvaluatedRuns} not evaluated</small></dd></div>
        <div><dt>Run outcomes</dt><dd>{Object.keys(dash.overallOutcomes).length ? <ul className="agt-tally">{Object.entries(dash.overallOutcomes).map(([k, n]) => <li key={k}><AgtBadge outcome={k}/> {n}</li>)}</ul> : 'None evaluated'}</dd></div>
        <div><dt>Trace states</dt><dd>{Object.keys(dash.traceStates).length ? <ul className="agt-tally">{Object.entries(dash.traceStates).map(([k, n]) => <li key={k}>{traceLabel(k)}: {n}</li>)}</ul> : '—'}</dd></div>
        <div><dt>Monitored incidents</dt><dd>{monitor ? <>{incidents} recorded incident finding(s) <small>{monitor.counts.limitsExceeded} execution limit(s) currently exceeded · read by GMR-AGT rules</small></> : '—'}</dd></div>
      </dl>
      <div className="agt-tally-grid" aria-label="Findings by category">
        {Object.entries(CATEGORY_LABELS).map(([cat, label]) => { const t = dash.findingTally[cat] ?? {}; return <div key={cat} className="agt-tally-card"><b>{label}</b>
          <span className="dm-bad">{t.POLICY_VIOLATION ?? 0} violation(s)</span>{cat === 'HIGH_IMPACT_APPROVAL' && <span>{t.APPROVAL_EVIDENCE_UNVERIFIED ?? 0} unverified</span>}<span>{t.INSUFFICIENT_EVIDENCE ?? 0} insufficient evidence</span><span className="pulse-fine">{t.POLICY_CONFORMANT ?? 0} conformant</span></div>; })}
      </div>
      <p className="pulse-fine">No composite trust score is calculated. A system without violations is not thereby safe, compliant or authorized. {RECORDED_NOTE}</p>

      <div className="chg-sections dm-cards agt-cards">
        <section className="chg-card agt-wide" aria-labelledby="agt-tools-title">
          <h4 id="agt-tools-title">Tool catalog ({tools.length})</h4>
          {tools.length === 0 ? <p className="cc-empty">No tools declared.</p> : <ScrollRegion label="Declared tools"><table className="dm-table agt-table"><thead><tr><th>Tool</th><th>Category · access</th><th>Capabilities</th><th>Sensitivity</th><th>Status</th><th/></tr></thead>
            <tbody>{tools.map(t => <tr key={t.toolId}><td><code>{t.toolKey}</code><small>{t.current.name} · r{t.currentRevision}</small></td><td>{t.current.category}<small>{t.current.accessClass}</small></td><td>{t.current.capabilities.join(', ')}</td>
              <td>{t.current.declaredSensitivity}</td><td>{TOOL_STATUS_LABELS[t.current.toolStatus] ?? t.current.toolStatus}</td>
              <td>{!retired && t.current.toolStatus === 'DECLARED' && <button className="cc-btn text" disabled={busy !== null} onClick={() => { void withdrawTool(t.toolId, t.currentRevision); }} aria-label={`Record withdrawal of tool ${t.toolKey}`}>Withdraw</button>}</td></tr>)}</tbody></table></ScrollRegion>}
          {!retired && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void saveTool(); }} aria-label="Declare a tool">
            <div className="reg-grid">
              {inp('agt-tool-key', 'Tool key *', toolForm.toolKey, v => setToolForm(f => ({...f, toolKey: v})), 'e.g. kb.search')}
              {inp('agt-tool-name', 'Name *', toolForm.name, v => setToolForm(f => ({...f, name: v})))}
              {sel('agt-tool-category', 'Category *', toolForm.category, TOOL_CATEGORIES, v => setToolForm(f => ({...f, category: v})))}
              {sel('agt-tool-access', 'Access class *', toolForm.accessClass, ACCESS_CLASSES, v => setToolForm(f => ({...f, accessClass: v})))}
              {sel('agt-tool-sensitivity', 'Declared data sensitivity *', toolForm.declaredSensitivity, SENSITIVITY_LEVELS, v => setToolForm(f => ({...f, declaredSensitivity: v})))}
              {inp('agt-tool-scope', 'Permission scope *', toolForm.permissionScope, v => setToolForm(f => ({...f, permissionScope: v})), 'Descriptive text — not a location')}
              {inp('agt-tool-caps', 'Capabilities (action names) *', toolForm.capabilities, v => setToolForm(f => ({...f, capabilities: v})), 'Comma-separated, e.g. query, read')}
            </div>
            {inp('agt-tool-description', 'Description *', toolForm.description, v => setToolForm(f => ({...f, description: v})))}
            <button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'tool' ? 'Saving…' : 'Declare tool'}</button>{res('tool')}
          </form>}
        </section>

        <section className="chg-card agt-wide" aria-labelledby="agt-policy-title">
          <h4 id="agt-policy-title">Runtime policies ({policies.length})</h4>
          {policies.map(p => { const c = p.current; return <details key={p.policyId} className="llm-details agt-policy" open={policies.length === 1}>
            <summary>{c.name} · r{p.currentRevision} <small>SHA-256 {short(c.definitionSha256)}</small></summary>
            <dl className="agt-kv">
              <div><dt>Allowlist</dt><dd>{c.toolAllowlist.join(', ') || '—'}</dd></div><div><dt>Denylist</dt><dd>{c.toolDenylist.join(', ') || '—'} <small>({c.conflictResolution})</small></dd></div>
              <div><dt>Permitted access classes</dt><dd>{c.permittedAccessClasses.join(', ')}</dd></div>
              <div><dt>Delegation</dt><dd>{c.delegation.allowed ? `${c.delegation.permissions.length} permission(s)` : 'Not allowed'}{c.delegation.permissions.map(x => <small key={x.fromAgentId + x.toAgentId}>{agents.find(a => a.agentId === x.fromAgentId)?.agentKey ?? x.fromAgentId} → {agents.find(a => a.agentId === x.toAgentId)?.agentKey ?? x.toAgentId}: {x.scope.join(', ')} · tools {x.toolKeys.join(', ') || 'none'}</small>)}</dd></div>
              <div><dt>Approval requirements</dt><dd>{c.approvalRequirements.length ? c.approvalRequirements.map(r => <small key={r.requirementKey}>{r.requirementKey}: {[...r.categories, ...r.accessClasses].join(', ')}{r.verifiedApprovalRequired ? ' · verified approval required (not supported → never satisfied)' : ''}</small>) : 'None'}</dd></div>
              <div><dt>Execution limits</dt><dd>{Object.entries(c.limits).filter(([, v]) => v !== null).map(([k, v]) => <small key={k}>{k}: {typeof v === 'object' && v ? `${v.amount} ${v.currency}` : String(v)}</small>)}</dd></div>
              <div><dt>Forbidden output markers</dt><dd>{c.forbiddenOutputMarkers.length} configured <small>synthetic literal markers</small></dd></div>
              <div><dt>Incomplete traces</dt><dd>{c.alertOnIncompleteTrace ? 'Alert (GMR-AGT-006)' : 'Reported, not alerted'}</dd></div>
            </dl>
            {!retired && <button className="cc-btn text" onClick={() => { setPolicyEdit(p); const {name, description, toolAllowlist, toolDenylist, conflictResolution, permittedAccessClasses, delegation, approvalRequirements, limits, forbiddenOutputMarkers, alertOnIncompleteTrace} = c;
              setPolicyJson(JSON.stringify({name, description, toolAllowlist, toolDenylist, conflictResolution, permittedAccessClasses, delegation, approvalRequirements, limits, forbiddenOutputMarkers, alertOnIncompleteTrace}, null, 2)); keys.current.policy = null; }}>Record new revision…</button>}
          </details>; })}
          {!retired && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void savePolicy(); }} aria-label={policyEdit ? 'Record a new policy revision' : 'Register a runtime policy'}>
            <label htmlFor="agt-policy-json">{policyEdit ? `Policy definition (new revision of r${policyEdit.currentRevision})` : 'Policy definition (JSON — declarative data only)'}<textarea id="agt-policy-json" rows={8} value={policyJson} onChange={e => setPolicyJson(e.target.value)}/>
              <span className="reg-hint">Lists, flags and numeric limits only. Expressions, scripts, templates and credentials are refused.</span></label>
            {policyEdit && inp('agt-policy-reason', 'Change reason *', policyReason, setPolicyReason)}
            <div className="dm-actions">{!policyEdit && <button type="button" className="cc-btn text" onClick={() => setPolicyJson(policyTemplate())}>Insert synthetic example</button>}
              <button type="submit" className="cc-btn subtle" disabled={busy !== null || !policyJson.trim()}>{busy === 'policy' ? 'Saving…' : policyEdit ? 'Record policy revision' : 'Register policy'}</button>
              {policyEdit && <button type="button" className="cc-btn subtle" onClick={() => { setPolicyEdit(null); setPolicyJson(''); }}>Cancel</button>}</div>
            {res('policy')}
          </form>}
        </section>

        <section className="chg-card agt-wide" aria-labelledby="agt-agents-title">
          <h4 id="agt-agents-title">Agent registry ({agents.length})</h4>
          <p className="pulse-fine">{REGISTRATION_NOTE}</p>
          {agents.length === 0 ? <p className="cc-empty">No agents registered.</p> : <ScrollRegion label="Registered agents"><table className="dm-table agt-table"><thead><tr><th>Agent</th><th>Status</th><th>Policy</th><th>Allowed tools · scope</th><th>Instructions</th><th>Latest run</th><th/></tr></thead>
            <tbody>{agents.map(a => { const c = a.current; const p = policies.find(x => x.policyId === c.policyId); return <tr key={a.agentId}>
              <td><code>{a.agentKey}</code><small>{c.name} · {c.agentType} · r{a.currentRevision}</small>{c.modelName && <small>{c.modelName} {c.modelVersion ?? ''} ({c.modelProvider ?? 'provider not recorded'}, descriptive)</small>}</td>
              <td>{STATUS_LABELS[c.configurationStatus] ?? c.configurationStatus}</td><td>{p ? <>{p.current.name}<small>r{p.currentRevision}</small></> : <span className="dm-bad">No policy — runs cannot be evaluated</span>}</td>
              <td>{c.allowedToolKeys.join(', ') || '—'}<small>{c.operatingScope.join(', ')}</small></td><td>instruction r{c.instructionRevision}<small>SHA-256 {short(c.instructionsSha256)}</small>
                <button className="cc-btn text" onClick={() => { void showAgentRevisions(a.agentId); }} aria-label={`Show revisions of agent ${a.agentKey}`}>Revisions</button></td>
              <td>{a.latestEvaluation ? <AgtBadge outcome={a.latestEvaluation.overallOutcome}/> : a.latestRun ? 'Not evaluated' : '—'}</td>
              <td>{!retired && <button className="cc-btn text" onClick={() => startAgentEdit(a)} aria-label={`Edit agent ${a.agentKey}`}>Edit</button>}</td></tr>; })}</tbody></table></ScrollRegion>}
          {agentRevs && <div className="agt-revs"><h5>Revisions of {agents.find(a => a.agentId === agentRevs.agentId)?.agentKey}</h5><ul className="llm-list">{agentRevs.revisions.map(r => <li key={String(r.revision)}>r{String(r.revision)} · catalog revision {String(r.catalogRevision)} · instructions SHA-256 {short(String(r.instructionsSha256))} · policy {String(r.policyId ?? '—')} <small>{String(r.changeReason ?? 'initial registration')} · {stamp(String(r.recordedAt))}</small>
            <details className="llm-details"><summary>Instructions (r{String(r.revision)})</summary><pre className="llm-pre llm-untrusted">{String(r.instructions ?? '')}</pre></details></li>)}</ul>
            <button className="cc-btn text" onClick={() => setAgentRevs(null)}>Close revisions</button></div>}
          {!retired && <form id="agt-agent-form" className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void saveAgent(); }} aria-label={agentEdit ? 'Record a new agent revision' : 'Register an agent'}>
            <h5>{agentEdit ? `Edit agent ${agentEdit.agentKey} (new revision of r${agentEdit.currentRevision})` : 'Register an agent'}</h5>
            <div className="reg-grid">
              {!agentEdit && inp('agt-agent-key', 'Agent key *', agentForm.agentKey, v => setAgentForm(f => ({...f, agentKey: v})), 'As it appears in recorded traces')}
              {inp('agt-agent-name', 'Name *', agentForm.name, v => setAgentForm(f => ({...f, name: v})))}
              {sel('agt-agent-type', 'Agent type *', agentForm.agentType, AGENT_TYPES, v => setAgentForm(f => ({...f, agentType: v})))}
              <label htmlFor="agt-agent-policy">Runtime policy<select id="agt-agent-policy" value={agentForm.policyId} onChange={e => setAgentForm(f => ({...f, policyId: e.target.value}))}><option value="">None</option>{policies.map(p => <option key={p.policyId} value={p.policyId}>{p.current.name} (r{p.currentRevision})</option>)}</select></label>
              {inp('agt-agent-provider', 'Model provider (descriptive)', agentForm.modelProvider, v => setAgentForm(f => ({...f, modelProvider: v})), 'A name, not an endpoint')}
              {inp('agt-agent-model', 'Model name', agentForm.modelName, v => setAgentForm(f => ({...f, modelName: v})))}
              {inp('agt-agent-version', 'Model version', agentForm.modelVersion, v => setAgentForm(f => ({...f, modelVersion: v})))}
              {inp('agt-agent-tools', 'Allowed tools', agentForm.allowedToolKeys, v => setAgentForm(f => ({...f, allowedToolKeys: v})), 'Comma-separated tool keys')}
            </div>
            <fieldset className="agt-scope"><legend>Operating scope *</legend>{TOOL_CATEGORIES.map(c => <label key={c} className="agt-check"><input type="checkbox" checked={agentForm.operatingScope.includes(c)} onChange={e => setAgentForm(f => ({...f, operatingScope: e.target.checked ? [...f.operatingScope, c] : f.operatingScope.filter(x => x !== c)}))}/>{c}</label>)}</fieldset>
            {inp('agt-agent-purpose', 'Purpose *', agentForm.purpose, v => setAgentForm(f => ({...f, purpose: v})))}
            <label htmlFor="agt-agent-instructions">Instructions * <textarea id="agt-agent-instructions" rows={4} value={agentForm.instructions} onChange={e => setAgentForm(f => ({...f, instructions: e.target.value}))}/><span className="reg-hint">Stored as data and versioned (SHA-256); never executed. Synthetic content only — credentials are refused.</span></label>
            {agentEdit && inp('agt-agent-reason', 'Change reason *', agentForm.changeReason, v => setAgentForm(f => ({...f, changeReason: v})), 'A new revision is recorded; earlier revisions and evaluated runs are kept unchanged.')}
            <div className="dm-actions"><button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'agent' ? 'Saving…' : agentEdit ? 'Record agent revision' : 'Register agent'}</button>
              {agentEdit && <button type="button" className="cc-btn subtle" onClick={() => { setAgentEdit(null); setAgentForm(EMPTY_AGENT); }}>Cancel</button>}</div>
            {res('agent')}
          </form>}
        </section>

        <section className="chg-card agt-wide" aria-labelledby="agt-trace-title">
          <h4 id="agt-trace-title">Submit a recorded trace</h4>
          <p className="pulse-fine">Upload or paste recorded events (JSON list, {'{"events": [...]}'} or JSON Lines). Sequence numbers are never inferred and missing events are never filled in. Never include real credentials, customer data or tool arguments — record digests instead.</p>
          {retired ? null : agents.length === 0 ? <p className="cc-empty">Register an agent before submitting traces.</p> : <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void recordRun(); }} aria-label="Record a run from a trace">
            <div className="reg-grid">
              <label htmlFor="agt-run-agent">Run agent *<select id="agt-run-agent" value={runForm.agentId || agents[0]?.agentId} onChange={e => setRunForm(f => ({...f, agentId: e.target.value}))}>{agents.map(a => <option key={a.agentId} value={a.agentId}>{a.agentKey} (r{a.currentRevision})</option>)}</select></label>
              {inp('agt-run-source', 'Source run id *', runForm.sourceRunId, v => setRunForm(f => ({...f, sourceRunId: v})))}
              {sel('agt-run-role', 'Role *', runForm.role, ['CURRENT', 'REFERENCE'], v => setRunForm(f => ({...f, role: v})), ROLE_LABELS)}
              <label htmlFor="agt-run-file">Trace file (.json / .jsonl)<input id="agt-run-file" type="file" accept=".json,.jsonl,.txt,application/json" onChange={e => { const f = e.target.files?.[0]; if (!f) { setTraceFile(null); return; } if (f.size > UPLOAD_MAX_CHARS) { setTraceFile({name: f.name, text: ''}); return; } void readText(f).then(text => setTraceFile({name: f.name, text})); }}/></label>
            </div>
            {inp('agt-run-provenance', 'Provenance *', runForm.provenance, v => setRunForm(f => ({...f, provenance: v})), 'Where the synthetic trace came from (description, not a location)')}
            <details className="llm-details"><summary>…or paste trace JSON</summary><textarea id="agt-run-json" aria-label="Trace JSON" rows={6} value={runForm.json} onChange={e => setRunForm(f => ({...f, json: e.target.value}))}/></details>
            {preview && (preview.ok ? <div className="agt-preview" role="status"><b>Preview (browser-side; the server validates again):</b> {preview.count} event(s) · agents {preview.agents.join(', ')} · max sequence {preview.maxSequence}
              {!preview.hasStart && <span className="dm-bad"> · no RUN_STARTED</span>}{!preview.hasTerminal && <span className="dm-bad"> · no terminal event</span>}{preview.missingSequences.length > 0 && <span className="dm-bad"> · missing sequence(s) {preview.missingSequences.join(', ')}</span>}{preview.duplicateSequences.length > 0 && <span className="dm-bad"> · duplicate sequence(s) {preview.duplicateSequences.join(', ')}</span>}
              <small> {Object.entries(preview.byType).map(([k, n]) => `${k}×${n}`).join(' · ')}</small></div> : <p className="cc-info-strip pulse-warn" role="alert">⚠ {preview.message}</p>)}
            <div className="dm-actions"><button type="submit" className="cc-btn primary" disabled={busy !== null || !preview?.ok}>{busy === 'run' ? 'Recording…' : 'Record run'}</button>
              {rd && !rd.run.sealedAt && <button type="button" className="cc-btn subtle" disabled={busy !== null || !preview?.ok} onClick={() => { void appendEvents(rd.run.runId); }}>{busy === 'append' ? 'Appending…' : `Append events to ${rd.run.sourceRunId}`}</button>}</div>
            {res('run')}{res('append')}
          </form>}
        </section>

        <section className="chg-card agt-wide" aria-labelledby="agt-runs-title">
          <h4 id="agt-runs-title">Recorded runs ({runs.data?.page.total ?? 0})</h4>
          {runs.phase === 'error' && <p className="cc-info-strip pulse-warn">⚠ {runs.message}</p>}
          {(runs.data?.runs.length ?? 0) === 0 ? <p className="cc-empty">No runs recorded.</p> : <ScrollRegion label="Recorded runs"><table className="dm-table agt-table"><thead><tr><th>Source run</th><th>Agent</th><th>Role</th><th>Events</th><th>Trace</th><th>Outcome</th><th/></tr></thead>
            <tbody>{runs.data?.runs.map(r => <tr key={r.runId} aria-current={r.runId === runId ? 'true' : undefined} className={r.runId === runId ? 'agt-selected' : undefined}>
              <td><code>{r.sourceRunId}</code><small>{r.runId} · catalog r{r.catalogRevision} · {stamp(r.createdAt)}</small></td><td>{agents.find(a => a.agentId === r.agentId)?.agentKey ?? r.agentId}<small>r{r.agentRevision}</small></td>
              <td>{ROLE_LABELS[r.role]}</td><td>{r.eventCount}</td><td>{traceLabel(r.traceState)}</td><td>{r.overallOutcome ? <AgtBadge outcome={r.overallOutcome}/> : 'Not evaluated'}</td>
              <td><button className="cc-btn text" onClick={() => { setRunId(r.runId); setEventId(null); }} aria-label={`Open trace explorer for run ${r.sourceRunId}`}>Explore →</button>
                {!retired && !r.evaluationId && <button className="cc-btn text" disabled={busy !== null} onClick={() => { setRunId(r.runId); void evaluate(r.runId); }} aria-label={`Evaluate run ${r.sourceRunId}`}>Evaluate</button>}</td></tr>)}</tbody></table></ScrollRegion>}
          {res('evaluate')}
        </section>

        {runId && <section className="chg-card agt-wide" aria-labelledby="agt-explorer-title">
          <h4 id="agt-explorer-title" tabIndex={-1}>Trace explorer{rd ? ` — ${rd.run.sourceRunId}` : ''}</h4>
          {runDetail.phase === 'error' && <p className="cc-info-strip pulse-warn">⚠ {runDetail.message}</p>}
          {rd && <>
            <dl className="pulse-facts dm-facts agt-facts">
              <div><dt>Run</dt><dd><code>{rd.run.runId}</code><small>{ROLE_LABELS[rd.run.role]} · {rd.run.provenance}{rd.run.sourceName ? ` · ${rd.run.sourceName}` : ''}</small></dd></div>
              <div><dt>Agent (pinned)</dt><dd>{runAgent?.agentKey ?? rd.run.agentId} r{rd.run.agentRevision}<small>policy {rd.run.policyId ?? '—'} r{rd.run.policyRevision ?? '—'} · catalog r{rd.run.catalogRevision} · config SHA-256 {short(rd.run.effectiveConfigSha256)}</small></dd></div>
              <div><dt>Trace state</dt><dd>{traceLabel(rd.traceState)}<small>{rd.events.length} recorded event(s){rd.run.sealedAt ? ` · sealed ${stamp(rd.run.sealedAt)}` : ' · open (events can still be appended)'}</small></dd></div>
              <div><dt>Evaluation</dt><dd>{evaluation ? <><AgtBadge outcome={evaluation.overallOutcome}/><small>{evaluation.evaluationId} · {evaluation.calculationVersion} · {evaluation.summary.wouldBlockCount} retrospective WOULD_BLOCK</small></> : <>Not evaluated {!retired && <button className="cc-btn primary" disabled={busy !== null} onClick={() => { void evaluate(rd.run.runId); }}>{busy === 'evaluate' ? 'Evaluating…' : 'Evaluate recorded run'}</button>}</>}</dd></div>
              {evaluation?.summary.reportedUsage && <div><dt>Reported usage (unverified)</dt><dd>{evaluation.summary.reportedUsage.reportedTokens ?? '—'} tokens<small>{evaluation.summary.reportedUsage.reportedCost ? `${evaluation.summary.reportedUsage.reportedCost.amount} ${evaluation.summary.reportedUsage.reportedCost.currency}` : 'no cost reported'} · duration {formatValue(evaluation.summary.durationSeconds)} s ({evaluation.summary.durationBasis})</small></dd></div>}
            </dl>
            {evaluation && evaluation.summary.traceIssues.length > 0 && <div className="cc-info-strip pulse-warn" role="note"><b>Trace issues:</b><ul>{evaluation.summary.traceIssues.map(i => <li key={i.issue}>{checkLabel(i.issue)}{i.sourceEventIds.length ? ` (${i.sourceEventIds.slice(0, 8).join(', ')})` : ''}</li>)}</ul>Missing events were not inferred; conformance could not be established.</div>}
            <h5 id="agt-timeline-title">Timeline (source sequence order)</h5>
            <ScrollRegion label="Recorded event timeline"><ol className="agt-timeline" aria-labelledby="agt-timeline-title">{rd.events.map(e => { const fs = findingsForEvent(findings, e.eventId); const worst = fs.find(f => f.outcome === 'POLICY_VIOLATION') ?? fs.find(f => f.outcome === 'APPROVAL_EVIDENCE_UNVERIFIED' || f.outcome === 'INSUFFICIENT_EVIDENCE');
              return <li key={e.eventId} className={'agt-ev' + (e.eventId === eventId ? ' agt-selected' : '') + (worst ? ' agt-ev-' + outcomeTone(worst) : '')}>
                <button className="agt-ev-btn" onClick={() => setEventId(e.eventId)} aria-label={`Inspect event ${e.sourceEventId} (${e.eventType})`} aria-pressed={e.eventId === eventId}>
                  <span className="agt-seq">#{e.sequence}</span> <b>{e.eventType}</b> <span className="agt-agent">{e.agentKey}</span> <span className="agt-ev-sum">{eventSummary(e)}</span>
                  {fs.filter(f => f.wouldBlock).map(f => <span key={f.findingKey} className="agt-wb">{RETROSPECTIVE_LABEL}</span>)}
                  {worst && !worst.wouldBlock && <span className="agt-flag">{outcomeLabel(worst.outcome)}</span>}
                </button></li>; })}</ol></ScrollRegion>
            {evaluation && evaluation.summary.delegations.length > 0 && <><h5>Delegation chain</h5><ul className="llm-list">{evaluation.summary.delegations.map(d => <li key={d.sourceEventId}>{d.fromAgentKey} → {d.toAgentKey} (depth {d.depth}) · recorded scope {d.recordedScope.join(', ') || '—'} · tools {d.recordedToolKeys.join(', ') || '—'} · handoff {d.handoffEvidence}
              {d.violations.length > 0 ? <span className="dm-bad"> · {d.violations.map(v => checkLabel(v.code)).join(', ')}</span> : <small> within configured permission</small>}</li>)}</ul></>}
          </>}
        </section>}

        {eventId && <section className="chg-card agt-wide agt-drill" aria-labelledby="agt-drill-title">
          <h4 id="agt-drill-title" ref={drillRef} tabIndex={-1}>Investigation: Finding → Rule → Agent → Run → Event → Evidence</h4>
          {eventDetail.phase === 'error' && <p className="cc-info-strip pulse-warn">⚠ {eventDetail.message}</p>}
          {ed && <>
            {ed.findings.length === 0 ? <p className="cc-empty">No evaluation finding references this event{ed.run.evaluationId ? '' : ' (the run is not evaluated yet)'}.</p> : ed.findings.map(f => <div key={f.findingKey} className={'agt-finding agt-' + outcomeTone(f)}>
              <dl className="agt-kv">
                <div><dt>Finding</dt><dd><AgtBadge outcome={f.outcome}/> {CATEGORY_LABELS[f.category]} · {checkLabel(f.checkCode)}{f.wouldBlock && <b className="agt-wb">{RETROSPECTIVE_LABEL}</b>}<small>{f.reason}</small></dd></div>
                {f.approvalStatus && <div><dt>Approval evidence</dt><dd>{APPROVAL_LABELS[f.approvalStatus] ?? f.approvalStatus}<small>never verified by this platform</small></dd></div>}
                {f.measured !== null && <div><dt>Recorded value / limit</dt><dd>{formatValue(f.measured)} / {formatValue(f.threshold)} {f.thresholdUnit ?? ''}</dd></div>}
                <div><dt>Rule</dt><dd>{f.ruleRef} · policy {f.policyId} r{f.policyRevision}<small>{f.outcome === 'POLICY_VIOLATION' || f.outcome === 'APPROVAL_EVIDENCE_UNVERIFIED' ? `Monitored by ${RULE_OF[f.category]}` : 'Not alerted'}</small></dd></div>
              </dl></div>)}
            <dl className="agt-kv">
              <div><dt>Agent</dt><dd>{ed.event.agentKey}<small>{ed.event.agentId ? `registered (${ed.event.agentId}) as of pinned catalog r${ed.run.catalogRevision}` : 'not registered at the pinned catalog revision'}</small></dd></div>
              <div><dt>Run</dt><dd><code>{ed.run.sourceRunId}</code><small>{ed.run.runId} · agent r{ed.run.agentRevision} · policy r{ed.run.policyRevision ?? '—'}</small></dd></div>
              <div><dt>Event</dt><dd>#{ed.event.sequence} {ed.event.eventType} · <code>{ed.event.sourceEventId}</code><small>{ed.event.eventId} · reported {stamp(ed.event.reportedAt)} (unverified) · ingested {stamp(ed.event.ingestedAt)}{ed.event.parentSourceEventId ? ` · parent ${ed.event.parentSourceEventId}` : ''}</small></dd></div>
              <div><dt>Recorded detail</dt><dd>{eventSummary(ed.event) || '—'}<small>recorded outcome {ed.event.recordedOutcome} (unverified source claim)</small></dd></div>
              <div><dt>Evidence</dt><dd>event SHA-256 {short(ed.event.eventSha256)}<small>{ed.event.reportedInputSha256 ? `input digest ${short(ed.event.reportedInputSha256)} · ` : ''}{ed.event.reportedOutputSha256 ? `output digest ${short(ed.event.reportedOutputSha256)} · ` : ''}{ed.event.outputExcerptSha256 ? `excerpt SHA-256 ${short(ed.event.outputExcerptSha256)} · ` : ''}{ed.event.provenance}</small></dd></div>
            </dl>
            {ed.event.outputExcerpt !== null && <figure className="agt-excerpt"><figcaption>Recorded output excerpt <small>(untrusted text, shown inert)</small></figcaption><pre className="llm-pre llm-untrusted">{ed.event.outputExcerpt}</pre></figure>}
            {ed.event.metadata && <p className="pulse-fine">Metadata: {Object.entries(ed.event.metadata).map(([k, v]) => `${k}=${String(v)}`).join(' · ')}</p>}
            <button className="cc-btn text" onClick={() => { setEventId(null); document.getElementById('agt-timeline-title')?.scrollIntoView?.({block: 'start'}); }}>Close investigation</button>
          </>}
        </section>}

        {evalDetail && evaluation && evalDetail.evaluation.evaluationId === evaluation.evaluationId && <section className="chg-card agt-wide" aria-labelledby="agt-findings-title">
          <h4 id="agt-findings-title">Evaluation findings ({evaluation.findings.length})</h4>
          <p className="pulse-fine">Evaluated against agent r{evaluation.agentRevision}, policy r{evaluation.policyRevision} and catalog r{evaluation.catalogRevision} as pinned by the run — a later policy change never reinterprets this result. Events SHA-256 {short(evaluation.eventsSha256)}.</p>
          {findingsByCategory(evaluation.findings).map(g => <details key={g.category} className="llm-details agt-group" open={g.findings.some(f => f.outcome !== 'POLICY_CONFORMANT' && f.outcome !== 'NOT_APPLICABLE')}>
            <summary>{CATEGORY_LABELS[g.category]} — {g.findings.filter(f => f.outcome === 'POLICY_VIOLATION').length} violation(s) of {g.findings.length}</summary>
            <ScrollRegion label={`${CATEGORY_LABELS[g.category]} findings`}><table className="dm-table agt-table"><thead><tr><th>Outcome</th><th>Check</th><th>Subject</th><th>Reason</th></tr></thead>
              <tbody>{g.findings.map(f => <tr key={f.findingKey}><td><AgtBadge outcome={f.outcome}/>{f.wouldBlock && <small className="agt-wb">{RETROSPECTIVE_LABEL}</small>}{f.approvalStatus && <small>{APPROVAL_LABELS[f.approvalStatus]}</small>}</td>
                <td>{f.category === 'EXECUTION_LIMIT' ? LIMIT_LABELS[f.checkCode] ?? checkLabel(f.checkCode) : checkLabel(f.checkCode)}{f.measured !== null && <small>{formatValue(f.measured)} / limit {formatValue(f.threshold)} {f.thresholdUnit ?? ''}</small>}</td>
                <td>{f.eventId && eventById.get(f.eventId) ? <button className="cc-btn text" onClick={() => setEventId(f.eventId)} aria-label={`Investigate event ${f.sourceEventId}`}>#{eventById.get(f.eventId)?.sequence} {f.sourceEventId}</button> : 'Run'}{f.toolKey && <small>{f.toolKey}</small>}</td>
                <td>{f.reason}</td></tr>)}</tbody></table></ScrollRegion>
          </details>)}
          <h5>Comparison with recorded reference</h5>
          {evalDetail.comparison.status === 'COMPATIBLE' ? <ScrollRegion label="Comparison with the reference run"><table className="dm-table agt-table"><thead><tr><th>Check</th><th>This run</th><th>Reference</th><th>Change</th></tr></thead>
            <tbody>{evalDetail.comparison.rows.map(r => <tr key={r.key}><td>{CATEGORY_LABELS[r.category as keyof typeof CATEGORY_LABELS] ?? r.category} · {checkLabel(r.key.split(':')[1] ?? '')}</td><td>{tallyText(r.current)}</td><td>{tallyText(r.reference)}</td><td>{checkLabel(r.change)}</td></tr>)}</tbody></table></ScrollRegion>
            : <p className="pulse-fine">{evalDetail.comparison.status === 'NO_REFERENCE' ? 'No recorded reference run evaluated for this agent.' : 'Not comparable'}: {evalDetail.comparison.reasons.join(' ')}</p>}
        </section>}
      </div>
    </>}
  </section>;
}
