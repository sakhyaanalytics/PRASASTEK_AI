import {useCallback, useEffect, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  ACTION_NOTE, ACTION_STATUS_LABELS, ACTION_TYPE_LABELS, BOUNDARY_NOTE, CATEGORY_LABELS, CLASSIFICATION_LABELS, classifyIncCandidatesOutcome, classifyIncDetailOutcome, classifyIncListOutcome,
  classifyIncSaveOutcome, classifyIncTimelineOutcome, CLOSURE_DISPOSITION_LABELS, CLOSURE_NOTE, COUNT_NOTE, DETECTION_LABELS, downloadIncExport, EVENT_LABELS, EVIDENCE_BASIS_LABELS, incPath,
  INVESTIGATION_LABELS, labelOf, LINK_NOTE, LINK_STATE_LABELS, NOTIFICATION_LABELS, ofText, OPEN_ACTION_DISPOSITION_LABELS, OPERATOR_ROLE_LABELS, RELATIONSHIP_LABELS, REPORTING_DISPOSITION_LABELS,
  REPORTING_NOTE, ROLE_LABELS, ROOT_CAUSE_LABELS, RULE_TEXT, SEVERITY_BASIS_LABELS, SEVERITY_LABELS, SEVERITY_NOTE, severityTone, SOURCE_TYPE_LABELS, STATUS_LABELS, statusTone, transitionWording,
} from './incidentManagementClient.mjs';
import type {CandidatesResponse, DetailResponse, ListResponse, ResponseAction, SaveResponse, TimelineResponse} from './incidentManagementClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-24 — Enterprise AI Incident Management & Response Assurance on a registered AI system's detail view.
// Incident records document what an unverified local user REPORTED, decided and declared: classification and severity
// are recorded human statements (severity is never inferred or scored); links to QW13–QW23 records are references, never
// causality; response actions record what people report doing (nothing is executed); reporting reviews are recorded
// human reviews (no legal determination or deadline; nothing is sent); closure never clears alerts or resolves risk.
// Untrusted text is rendered as React text only.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Result = {ok: true; text: string} | {ok: false; messages: string[]} | null;
const LOADING = {phase: 'loading' as const, data: null, message: ''};
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'}) + ' UTC'; };
const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 12) + '…' : '—');
const errorList = (e: Record<string, unknown> | null) => e ? Object.entries(e).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : 'invalid'}`) : [];
const opt = (v: string) => (v.trim() ? v.trim() : null);
const EMPTY_REG = {title: '', description: '', category: 'MODEL_PERFORMANCE_OR_INCORRECT_OUTPUT', detectionSource: 'INTERNAL_STAFF_REPORT', occurredAt: '', discoveredAt: '', reporterName: '', reportedSeverity: 'UNDETERMINED',
  impactDescription: '', businessImpact: '', assignedOwner: '', triageDueOn: '', regulatoryReviewRequired: false, affectedSystemIds: ''};
const EMPTY_LINK = {sourceType: 'GOVERNANCE_ALERT', sourceId: '', relationship: 'REPORTED_IN_CONNECTION', linkReason: '', evidenceBasis: '', limitations: ''};
const EMPTY_ACTION = {actionType: 'INVESTIGATION', description: '', owner: '', targetDate: '', evidenceId: '', evidenceReason: ''};
const EMPTY_RR = {requirementId: '', jurisdiction: '', operatorRole: 'NOT_DECLARED', possibleRelevance: '', disposition: 'NOT_ASSESSED', rationale: '', declaredReviewer: '', reviewDate: '', limitations: '', externalNotificationStatus: 'NOT_RECORDED'};
const EMPTY_PIR = {summary: '', rootCauseState: 'NOT_DETERMINED', rootCause: '', evidenceBasis: '', contributingFactors: '', impactAssessment: '', responseEffectiveness: '', correctiveActionFindings: '', lessonsLearned: '',
  remainingUncertainties: '', followUpRecommendations: '', declaredReviewOwner: '', changeReason: ''};
const BASIS_KEYS = Object.keys(SEVERITY_BASIS_LABELS);
type TriageForm = {classification: string; classificationRationale: string; severity: string; severityRationale: string; severityBasis: Record<string, string>; assignedOwner: string; investigationStatus: string;
  triageDueOn: string; regulatoryReviewRequired: boolean; impactDescription: string; addAffected: string; changeReason: string};

function Tone({tone, children}: {tone: string; children: React.ReactNode}) {
  const icon = tone === 'ok' ? '●' : tone === 'warn' ? '◌' : tone === 'bad' ? '▲' : '◇';
  return <span className={'tpr-tone tpr-tone-' + tone}><span aria-hidden="true">{icon}</span> {children}</span>;
}

interface Props {
  record: RegisteredSystem;
  /** Incident (INC-…) or response action (INA-…) to open, e.g. arriving from a GMR-INC alert. */
  focusRecordId?: string | null;
  /** Called after a fresh write (alerts may have changed). */
  onRecorded?: () => void;
  /** Opens the existing Governance Alerting experience for this system. */
  onOpenMonitoring?: (systemId: string) => void;
}

export default function RegisteredSystemIncidents({record, focusRecordId = null, onRecorded, onOpenMonitoring}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [list, setList] = useState<Phase<ListResponse>>(LOADING);
  const [filter, setFilter] = useState({status: '', severity: '', category: '', classification: '', q: ''});
  const [incId, setIncId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Phase<DetailResponse> | null>(null);
  const [timeline, setTimeline] = useState<Phase<TimelineResponse> | null>(null);
  const [cands, setCands] = useState<Phase<CandidatesResponse> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [regForm, setRegForm] = useState(EMPTY_REG);
  const [triage, setTriageState] = useState<TriageForm | null>(null);
  const setTriage = (u: TriageForm | ((t: TriageForm) => TriageForm)) => setTriageState(t => (typeof u === 'function' ? (t ? u(t) : t) : u));
  const [trans, setTrans] = useState({toStatus: '', reason: '', supportingReferences: '', declaredActor: ''});
  const [linkForm, setLinkForm] = useState(EMPTY_LINK);
  const [actForm, setActForm] = useState(EMPTY_ACTION);
  const [actEdit, setActEdit] = useState<null | {actionId: string; expectedRevision: number; status: string; targetDate: string; statusReason: string; declaredCompletedOn: string; completionRationale: string; changeReason: string}>(null);
  const [rrForm, setRrForm] = useState(EMPTY_RR);
  const [pirForm, setPirForm] = useState(EMPTY_PIR);
  const [closeForm, setCloseForm] = useState({closureRationale: '', closureDisposition: 'RESPONSE_COMPLETED_RECORDED', evidenceException: '', supportingReferences: '', dispositions: {} as Record<string, {disposition: string; note: string}>});
  const [actor, setActor] = useState('');
  const keys = useRef<Record<string, string | null>>({});
  const lock = useRef(false);
  const req = useRef<Record<string, number>>({});
  const focusDone = useRef<string | null>(null);
  const next = (k: string) => (req.current[k] = (req.current[k] ?? 0) + 1);
  const current = (k: string, n: number) => req.current[k] === n;
  const phase = <T,>(r: {ok: true; result: T} | {ok: false; message: string}) => (r.ok ? {phase: 'ready' as const, data: r.result, message: ''} : {phase: 'error' as const, data: null, message: r.message});

  const loadList = useCallback(() => {
    const n = next('list');
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    const path = incPath(systemId) + (q.toString() ? '?' + q.toString() : '');
    return apiRequest<unknown>(path).then(o => { if (!current('list', n)) return; const r = classifyIncListOutcome(o, systemId); setList(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message})); });
  }, [systemId, filter]);
  const loadDetail = useCallback((id: string) => {
    const n = next('det');
    return apiRequest<unknown>(incPath(systemId, id)).then(o => {
      if (!current('det', n)) return;
      const r = classifyIncDetailOutcome(o, id);
      setDetail(st => (r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: st?.data?.incident.incidentId === id ? st.data : null, message: r.message}));
      if (r.ok) { const i = r.result.incident; setTriage({classification: i.classification, classificationRationale: i.classificationRationale ?? '', severity: i.severity, severityRationale: i.severityRationale ?? '',
        severityBasis: {...i.severityBasis}, assignedOwner: i.assignedOwner ?? '', investigationStatus: i.investigationStatus, triageDueOn: i.triageDueOn ?? '', regulatoryReviewRequired: i.regulatoryReviewRequired,
        impactDescription: i.impactDescription ?? '', addAffected: '', changeReason: ''}); }
    });
  }, [systemId]);
  const loadTimeline = useCallback((id: string) => {
    const n = next('tl');
    return apiRequest<unknown>(incPath(systemId, id, 'timeline')).then(o => { if (current('tl', n)) setTimeline(phase(classifyIncTimelineOutcome(o, id))); });
  }, [systemId]);
  const loadCands = useCallback((id: string) => {
    const n = next('cand');
    return apiRequest<unknown>(incPath(systemId, id, 'link-candidates')).then(o => { if (current('cand', n)) setCands(phase(classifyIncCandidatesOutcome(o))); });
  }, [systemId]);
  const refresh = useCallback(() => Promise.all([loadList(), incId ? loadDetail(incId) : null, incId ? loadTimeline(incId) : null]), [loadList, loadDetail, loadTimeline, incId]);
  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => () => { for (const k of Object.keys(req.current)) req.current[k]++; }, []);

  const open = (id: string) => {
    setIncId(id); setDetail(LOADING); setTimeline(LOADING); setCands(null); setActEdit(null); setLinkForm(EMPTY_LINK); setActForm(EMPTY_ACTION); setRrForm(EMPTY_RR); setPirForm(EMPTY_PIR);
    setTrans({toStatus: '', reason: '', supportingReferences: '', declaredActor: ''});
    setCloseForm({closureRationale: '', closureDisposition: 'RESPONSE_COMPLETED_RECORDED', evidenceException: '', supportingReferences: '', dispositions: {}});
    void loadDetail(id); void loadTimeline(id);
    setTimeout(() => document.getElementById('inc-detail-title')?.scrollIntoView?.({block: 'start'}), 0);
  };
  // Arriving from a GMR-INC alert: an incident (INC-…) or response action (INA-…) identifier opens its incident.
  useEffect(() => {
    const data = list.data;
    if (!focusRecordId || focusDone.current === focusRecordId || !data) return;
    focusDone.current = focusRecordId;
    const id = focusRecordId.split(':')[0];
    const hit = data.incidents.find(i => i.incidentId === id || i.actionIds.includes(id));
    if (hit) void Promise.resolve().then(() => open(hit.incidentId));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRecordId, list.data]);

  const setResult = (k: string, r: Result) => setResults(x => ({...x, [k]: r}));
  const res = (k: string) => { const r = results[k]; return <div role="status">{r && (r.ok ? <p className="cc-info-strip cc-risk-confirm">✓ {r.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">⚠ {r.messages[0]}{r.messages.length > 1 && <ul>{r.messages.slice(1, 8).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>; };
  const monitorText = (r: SaveResponse) => r.monitoring.triggered ? ` Governance Monitoring evaluated: ${String(r.monitoring.newAlerts ?? 0)} new, ${String(r.monitoring.clearedAlerts ?? 0)} cleared alert(s).` : '';

  /** One guarded write: a submission key is kept until the server answers, so a retry is an idempotent replay. */
  async function save(slot: string, path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH', done: (r: SaveResponse) => string) {
    if (lock.current) return null;
    lock.current = true; setBusy(slot); setResult(slot, null);
    keys.current[slot] = keys.current[slot] ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(path, {...body, submissionKey: keys.current[slot]}, method === 'PATCH' ? {method: 'PATCH'} : undefined);
      const r = classifyIncSaveOutcome(o);
      keys.current[slot] = null;
      if (!r.ok) { setResult(slot, {ok: false, messages: [r.message, ...(r.unmet ?? []), ...errorList(r.fieldErrors)]}); return null; }
      setResult(slot, {ok: true, text: done(r.result) + (r.result.replayed ? ' (replayed — nothing new recorded)' : '') + monitorText(r.result)});
      await loadList();
      if (r.result.detail) { const d = {...r.result.detail, boundary: r.result.boundary}; setDetail({phase: 'ready', data: d, message: ''}); }
      const id = r.result.incidentId;
      if (incId === id || slot === 'register') { if (slot === 'register') open(id); else { void loadDetail(id); void loadTimeline(id); } }
      if (r.result.monitoring.triggered) onRecorded?.();
      return r.result;
    } finally { lock.current = false; setBusy(null); }
  }

  async function register() {
    const f = regForm;
    const ids = f.affectedSystemIds.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    const r = await save('register', incPath(systemId), {title: f.title.trim(), description: f.description.trim(), category: f.category, detectionSource: f.detectionSource, occurredAt: opt(f.occurredAt),
      discoveredAt: opt(f.discoveredAt), reporterName: f.reporterName.trim(), reportedSeverity: f.reportedSeverity, impactDescription: opt(f.impactDescription), businessImpact: opt(f.businessImpact),
      assignedOwner: opt(f.assignedOwner), triageDueOn: opt(f.triageDueOn), regulatoryReviewRequired: f.regulatoryReviewRequired, affectedSystemIds: ids}, 'POST',
    x => `Recorded incident ${x.incidentId} as REPORTED (classification Suspected, recorded severity Undetermined until triage). A record — not a confirmation that an incident occurred.`);
    if (r) setRegForm(EMPTY_REG);
  }

  const d = detail?.data && detail.data.incident.incidentId === incId ? detail.data : null;
  const inc = d?.incident ?? null;
  const primary = d?.role === 'PRIMARY';
  const writable = !!inc && primary && !retired && inc.status !== 'CLOSED';
  const actorOk = actor.trim().length >= 2;

  async function saveTriage() {
    if (!inc || !triage) return;
    const t = triage;
    const basis = Object.fromEntries(BASIS_KEYS.map(k => [k, (t.severityBasis[k] ?? '').trim()]).filter(([, v]) => v));
    const changes: Record<string, unknown> = {classification: t.classification, classificationRationale: opt(t.classificationRationale), severity: t.severity, severityRationale: opt(t.severityRationale), severityBasis: basis,
      assignedOwner: opt(t.assignedOwner), investigationStatus: t.investigationStatus, triageDueOn: opt(t.triageDueOn), regulatoryReviewRequired: t.regulatoryReviewRequired, impactDescription: opt(t.impactDescription)};
    const add = String(t.addAffected).split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    await save('triage', incPath(systemId, inc.incidentId, 'triage'), {changes, addAffectedSystemIds: add, expectedRevision: inc.currentRevision, changeReason: String(t.changeReason).trim(), declaredActor: actor.trim()}, 'PATCH',
      x => `Recorded triage revision ${x.detail?.incident.currentRevision ?? ''} (recorded human statements; earlier revisions unchanged).`);
  }
  async function transition(to: string) {
    if (!inc) return;
    const r = await save('transition', incPath(systemId, inc.incidentId, 'transitions'), {toStatus: to, reason: trans.reason.trim(), supportingReferences: opt(trans.supportingReferences), declaredActor: actor.trim(), expectedRevision: inc.currentRevision}, 'POST',
      () => `Recorded status ${labelOf(STATUS_LABELS, to)} (reason and actor recorded as declared).`);
    if (r) setTrans(x => ({...x, reason: '', supportingReferences: ''}));
  }
  async function saveLink() {
    if (!inc) return;
    const f = linkForm;
    const r = await save('link', incPath(systemId, inc.incidentId, 'links'), {sourceType: f.sourceType, sourceId: f.sourceId.trim(), relationship: f.relationship, linkReason: f.linkReason.trim(), evidenceBasis: opt(f.evidenceBasis),
      limitations: opt(f.limitations), declaredActor: actor.trim()}, 'POST', x => `Linked ${f.sourceId.trim()} (${x.subjectId}) — a reference only; causality is not inferred and the linked record is unchanged.`);
    if (r) setLinkForm(EMPTY_LINK);
  }
  async function saveAction() {
    if (!inc) return;
    const f = actForm;
    const r = await save('action', incPath(systemId, inc.incidentId, 'actions'), {actionType: f.actionType, description: f.description.trim(), owner: f.owner.trim(), targetDate: opt(f.targetDate),
      evidenceLinks: f.evidenceId.trim() ? [{evidenceId: f.evidenceId.trim(), linkReason: f.evidenceReason.trim()}] : [], declaredActor: actor.trim()}, 'POST',
    x => `Recorded response action ${x.subjectId} as Not started. Nothing is executed by PRASASTEK AI.`);
    if (r) setActForm(EMPTY_ACTION);
  }
  async function reviseAction(a: ResponseAction) {
    if (!inc || !actEdit || actEdit.actionId !== a.actionId) return;
    const f = actEdit;
    const changes: Record<string, unknown> = {status: f.status, targetDate: opt(f.targetDate), statusReason: opt(f.statusReason)};
    if (f.status === 'COMPLETED_RECORDED') { changes.declaredCompletedOn = opt(f.declaredCompletedOn); changes.completionRationale = opt(f.completionRationale); }
    else { changes.declaredCompletedOn = null; changes.completionRationale = null; }
    const r = await save('action-rev', incPath(systemId, inc.incidentId, 'actions', a.actionId), {changes, expectedRevision: f.expectedRevision, changeReason: f.changeReason.trim(), declaredActor: actor.trim()}, 'PATCH',
      () => f.status === 'COMPLETED_RECORDED' ? 'Recorded the action as completed (declared — not operationally validated).' : `Recorded action status ${labelOf(ACTION_STATUS_LABELS, f.status)}.`);
    if (r) setActEdit(null);
  }
  async function saveReportingReview() {
    if (!inc) return;
    const f = rrForm;
    const r = await save('reporting', incPath(systemId, inc.incidentId, 'reporting-reviews'), {requirementId: opt(f.requirementId), jurisdiction: opt(f.jurisdiction), operatorRole: f.operatorRole, possibleRelevance: opt(f.possibleRelevance),
      disposition: f.disposition, rationale: opt(f.rationale), declaredReviewer: opt(f.declaredReviewer), reviewDate: opt(f.reviewDate), limitations: opt(f.limitations), externalNotificationStatus: f.externalNotificationStatus}, 'POST',
    () => 'Recorded the reporting review (a human review — no legal determination or deadline; nothing was sent).');
    if (r) setRrForm(EMPTY_RR);
  }
  async function savePostReview() {
    if (!inc || !d) return;
    const f = pirForm;
    const body: Record<string, unknown> = {summary: f.summary.trim(), rootCauseState: f.rootCauseState, declaredReviewOwner: f.declaredReviewOwner.trim(), expectedRevision: d.postIncidentReviews.length,
      ...(d.postIncidentReviews.length ? {changeReason: f.changeReason.trim()} : {})};
    for (const k of ['rootCause', 'evidenceBasis', 'contributingFactors', 'impactAssessment', 'responseEffectiveness', 'correctiveActionFindings', 'lessonsLearned', 'remainingUncertainties', 'followUpRecommendations'] as const) body[k] = opt(f[k]);
    const r = await save('pir', incPath(systemId, inc.incidentId, 'post-incident-review'), body, 'POST', () => `Recorded post-incident review revision ${d.postIncidentReviews.length + 1} (root cause is a recorded human statement).`);
    if (r) setPirForm(x => ({...x, changeReason: ''}));
  }
  async function close() {
    if (!inc || !d) return;
    const f = closeForm;
    const open = d.actions.filter(a => a.open);
    const r = await save('closure', incPath(systemId, inc.incidentId, 'closure'), {closureRationale: f.closureRationale.trim(), closureDisposition: f.closureDisposition, evidenceException: opt(f.evidenceException),
      supportingReferences: opt(f.supportingReferences), actionDispositions: open.map(a => ({actionId: a.actionId, disposition: f.dispositions[a.actionId]?.disposition ?? 'CARRIED_FORWARD_RECORDED', note: (f.dispositions[a.actionId]?.note ?? '').trim()})),
      declaredActor: actor.trim(), expectedRevision: inc.currentRevision}, 'POST', () => `Recorded closure. ${CLOSURE_NOTE}`);
    if (r) setCloseForm(x => ({...x, closureRationale: '', evidenceException: ''}));
  }
  async function exportData(format: 'json' | 'csv') {
    if (lock.current || !inc) return;
    lock.current = true; setBusy('export'); setResult('export', null);
    try {
      const r = await downloadIncExport(incPath(systemId, inc.incidentId, 'export') + '?format=' + format);
      if (!r.ok) { setResult('export', {ok: false, messages: [r.message]}); return; }
      if (typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(new Blob([r.bytes], {type: r.mediaType || 'application/octet-stream'}));
        const el = document.createElement('a'); el.href = url; el.download = r.fileName; document.body.appendChild(el); el.click(); el.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      setResult('export', {ok: true, text: `Exported ${r.fileName} (${format.toUpperCase()}, SHA-256 ${short(r.contentSha256)}${r.digestChecked ? ', digest checked' : ''}). A record export — not proof that an incident occurred or an attestation.`});
    } finally { lock.current = false; setBusy(null); }
  }

  const lst = list.data;
  const ov = lst?.overview ?? null;
  const candItems = cands?.data?.candidates[linkForm.sourceType]?.items ?? [];
  const reqCands = cands?.data?.candidates.REGULATORY_REQUIREMENT?.items ?? [];
  const evidenceCands = cands?.data?.candidates.EVIDENCE?.items ?? [];
  const openActions = d?.actions.filter(a => a.open) ?? [];
  const latestPir = d?.postIncidentReviews.at(-1) ?? null;
  const editAction = actEdit && d ? d.actions.find(x => x.actionId === actEdit.actionId) ?? null : null;
  const actorField = (id: string) => <label htmlFor={id}>Declared actor (recorded as unverified text)<input id={id} value={actor} onChange={e => setActor(e.target.value)} autoComplete="off"/></label>;

  return <section className="chg-history dm-section tpr-section inc-section" aria-labelledby="inc-section-title">
    <h3 id="inc-section-title" tabIndex={-1}>AI Incident Management &amp; Response Assurance</h3>
    <p className="pulse-fine">{BOUNDARY_NOTE}</p>
    {list.phase === 'loading' && !lst && <p className="pulse-fine" role="status">Loading incident records…</p>}
    {list.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Incident records unavailable: {list.message} <button className="cc-btn text" onClick={() => { void refresh(); }}>Retry</button></div>}
    {retired && <p className="pulse-fine">Retired systems are read-only: incidents can be viewed and exported, but nothing new can be recorded for this system.</p>}

    {/* ---- A. Overview ---- */}
    {lst && ov && <section className="chg-card tpr-wide" aria-labelledby="inc-overview-title">
      <h4 id="inc-overview-title">A. Incident overview</h4>
      <dl className="pulse-facts dm-facts tpr-facts" aria-label="Incident overview counts">
        <div><dt>Incident records</dt><dd>{ov.denominator} <small>{ov.denominatorMeaning}</small></dd></div>
        <div><dt>Open</dt><dd>{ofText(ov.open, ov.denominator, 'records')} <small>not closed</small></dd></div>
        <div><dt>Closed (recorded)</dt><dd>{ofText(ov.closed, ov.denominator, 'records')}</dd></div>
        <div><dt>Awaiting triage</dt><dd>{ov.byStatus.REPORTED ? <Tone tone="warn">{ov.byStatus.REPORTED}</Tone> : 0} <small>still Reported</small></dd></div>
        <div><dt>Severity undetermined</dt><dd>{ov.undeterminedSeverity} <small>counted as its own value</small></dd></div>
        <div><dt>Recorded severity</dt><dd>{['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map(s => `${labelOf(SEVERITY_LABELS, s).replace(' (recorded)', '')} ${ov.bySeverity[s] ?? 0}`).join(' · ')}</dd></div>
        <div><dt>Recorded classification</dt><dd>{Object.entries(ov.byClassification).map(([k, v]) => `${labelOf(CLASSIFICATION_LABELS, k)} ${v}`).join(' · ')}</dd></div>
      </dl>
      <p className="pulse-fine">{COUNT_NOTE} {SEVERITY_NOTE}</p>
      {onOpenMonitoring && <button className="cc-btn text" onClick={() => onOpenMonitoring(systemId)}>Open Governance Alerting for this system →</button>}
    </section>}

    {/* ---- B. Register ---- */}
    {lst && <section className="chg-card tpr-wide" aria-labelledby="inc-register-title">
      <h4 id="inc-register-title">B. Incident register</h4>
      <div className="tpr-actions" role="group" aria-label="Filter incidents">
        <label htmlFor="inc-f-status">Status<select id="inc-f-status" value={filter.status} onChange={e => setFilter(f => ({...f, status: e.target.value}))}><option value="">All</option><option value="OPEN">Open (not closed)</option>{Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label htmlFor="inc-f-sev">Recorded severity<select id="inc-f-sev" value={filter.severity} onChange={e => setFilter(f => ({...f, severity: e.target.value}))}><option value="">All</option>{Object.entries(SEVERITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label htmlFor="inc-f-cat">Category<select id="inc-f-cat" value={filter.category} onChange={e => setFilter(f => ({...f, category: e.target.value}))}><option value="">All</option>{Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label htmlFor="inc-f-q">Search title or description<input id="inc-f-q" value={filter.q} maxLength={100} onChange={e => setFilter(f => ({...f, q: e.target.value}))}/></label>
      </div>
      <p className="pulse-fine" role="status">Showing {lst.incidents.length} of {lst.total} incident records.</p>
      {lst.incidents.length === 0 ? <p className="cc-empty">{lst.total === 0 ? 'No incidents are recorded for this AI system. That is not evidence that no incident occurred.' : 'No incident records match these filters.'}</p>
        : <ScrollRegion label="Incident records"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">Incident</th><th scope="col">Status</th><th scope="col">Recorded severity</th><th scope="col">Classification</th><th scope="col">Owner · due</th><th scope="col">Open actions</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
          <tbody>{lst.incidents.map(i => <tr key={i.incidentId} className={i.incidentId === incId ? 'tpr-row-selected' : ''}>
            <td>{i.title}<small>{labelOf(CATEGORY_LABELS, i.category)} · {labelOf(ROLE_LABELS, i.role)}</small><code>{i.incidentId} · r{i.currentRevision}</code></td>
            <td><Tone tone={statusTone(i.status)}>{labelOf(STATUS_LABELS, i.status)}</Tone></td><td><Tone tone={severityTone(i.severity)}>{labelOf(SEVERITY_LABELS, i.severity)}</Tone></td>
            <td>{labelOf(CLASSIFICATION_LABELS, i.classification)}</td><td>{i.assignedOwner ?? 'Not assigned'}<small>{i.triageDueOn ? `triage due ${i.triageDueOn}` : 'no triage due date'}</small></td><td>{i.openActions}</td>
            <td><button className="cc-btn text" aria-label={`Open incident ${i.title}`} onClick={() => open(i.incidentId)}>Open</button></td></tr>)}</tbody></table></ScrollRegion>}
      {!retired && <details className="tpr-form"><summary>Record a new incident</summary>
        <p className="pulse-fine">A new incident starts as Reported, classification Suspected and recorded severity Undetermined. Use synthetic or non-sensitive text only — no customer data or credentials.</p>
        <div className="reg-grid">
          <label htmlFor="inc-r-title">Incident title<input id="inc-r-title" value={regForm.title} onChange={e => setRegForm(f => ({...f, title: e.target.value}))}/></label>
          <label htmlFor="inc-r-cat">Category<select id="inc-r-cat" value={regForm.category} onChange={e => setRegForm(f => ({...f, category: e.target.value}))}>{Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="inc-r-desc">Description<textarea id="inc-r-desc" value={regForm.description} onChange={e => setRegForm(f => ({...f, description: e.target.value}))}/></label>
          <label htmlFor="inc-r-det">Detected or reported through<select id="inc-r-det" value={regForm.detectionSource} onChange={e => setRegForm(f => ({...f, detectionSource: e.target.value}))}>{Object.entries(DETECTION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="inc-r-rep">Declared reporter<input id="inc-r-rep" value={regForm.reporterName} onChange={e => setRegForm(f => ({...f, reporterName: e.target.value}))}/></label>
          <label htmlFor="inc-r-sev">Reporter's initial severity (not the recorded severity)<select id="inc-r-sev" value={regForm.reportedSeverity} onChange={e => setRegForm(f => ({...f, reportedSeverity: e.target.value}))}>{Object.entries(SEVERITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="inc-r-occ">Declared occurrence (YYYY-MM-DD or UTC date-time)<input id="inc-r-occ" value={regForm.occurredAt} placeholder="2026-12-01" onChange={e => setRegForm(f => ({...f, occurredAt: e.target.value}))}/></label>
          <label htmlFor="inc-r-disc">Declared discovery<input id="inc-r-disc" value={regForm.discoveredAt} placeholder="2026-12-02T09:30Z" onChange={e => setRegForm(f => ({...f, discoveredAt: e.target.value}))}/></label>
          <label htmlFor="inc-r-imp">Impact description<textarea id="inc-r-imp" value={regForm.impactDescription} onChange={e => setRegForm(f => ({...f, impactDescription: e.target.value}))}/></label>
          <label htmlFor="inc-r-bus">Business impact context<input id="inc-r-bus" value={regForm.businessImpact} onChange={e => setRegForm(f => ({...f, businessImpact: e.target.value}))}/></label>
          <label htmlFor="inc-r-owner">Assigned owner<input id="inc-r-owner" value={regForm.assignedOwner} onChange={e => setRegForm(f => ({...f, assignedOwner: e.target.value}))}/></label>
          <label htmlFor="inc-r-due">Triage due date<input id="inc-r-due" type="date" value={regForm.triageDueOn} onChange={e => setRegForm(f => ({...f, triageDueOn: e.target.value}))}/></label>
          <label htmlFor="inc-r-aff">Other affected AI systems (AIS-… identifiers, comma separated)<input id="inc-r-aff" value={regForm.affectedSystemIds} onChange={e => setRegForm(f => ({...f, affectedSystemIds: e.target.value}))}/></label>
          <label htmlFor="inc-r-reg" className="tpr-check"><input id="inc-r-reg" type="checkbox" checked={regForm.regulatoryReviewRequired} onChange={e => { const v = e.target.checked; setRegForm(f => ({...f, regulatoryReviewRequired: v})); }}/> Mark for a regulatory reporting review (a human review — PRASASTEK AI determines nothing)</label>
        </div>
        <button className="cc-btn" disabled={busy !== null} onClick={() => { void register(); }}>Record incident</button>{res('register')}
      </details>}
    </section>}

    {detail?.phase === 'loading' && !d && <p className="pulse-fine" role="status">Loading the incident…</p>}
    {detail?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {detail.message}</div>}
    {d && inc && <>
      {/* ---- C. Record & triage ---- */}
      <section className="chg-card tpr-wide" aria-labelledby="inc-detail-title">
        <h4 id="inc-detail-title" tabIndex={-1}>C. Incident record &amp; triage — {inc.title}</h4>
        {!primary && <p className="cc-info-strip pulse-warn">This AI system is an explicitly linked affected system. Changes are recorded through the primary system {d.primarySystem.name ?? ''} <code>{inc.primarySystemId}</code>.</p>}
        {inc.status === 'CLOSED' && <p className="cc-info-strip pulse-warn">Closed (recorded) — read-only. Reopen with a documented reason to record further changes. {CLOSURE_NOTE}</p>}
        <dl className="pulse-facts dm-facts tpr-facts" aria-label="Incident record">
          <div><dt>Status</dt><dd><Tone tone={statusTone(inc.status)}>{labelOf(STATUS_LABELS, inc.status)}</Tone> <small>revision {inc.currentRevision}</small></dd></div>
          <div><dt>Classification</dt><dd>{labelOf(CLASSIFICATION_LABELS, inc.classification)} <small>{inc.classificationRationale ?? 'no rationale recorded'}</small></dd></div>
          <div><dt>Recorded severity</dt><dd><Tone tone={severityTone(inc.severity)}>{labelOf(SEVERITY_LABELS, inc.severity)}</Tone> <small>{inc.severityRationale ?? 'not determined'}; reporter's initial severity {labelOf(SEVERITY_LABELS, inc.reportedSeverity)}</small></dd></div>
          <div><dt>Severity basis</dt><dd>{Object.keys(inc.severityBasis).length ? Object.entries(inc.severityBasis).map(([k, v]) => `${labelOf(SEVERITY_BASIS_LABELS, k)}: ${v}`).join(' · ') : 'None recorded'}</dd></div>
          <div><dt>Category</dt><dd>{labelOf(CATEGORY_LABELS, inc.category)} <small>{labelOf(DETECTION_LABELS, inc.detectionSource)}</small></dd></div>
          <div><dt>Declared times</dt><dd>occurred {inc.occurredAt ?? 'not declared'} · discovered {inc.discoveredAt ?? 'not declared'} <small>as declared, not verified</small></dd></div>
          <div><dt>Reporter</dt><dd>{inc.reporterName} <small>declared, unverified</small></dd></div>
          <div><dt>Owner</dt><dd>{inc.assignedOwner ?? 'Not assigned'} <small>{inc.triageDueOn ? `triage due ${inc.triageDueOn}` : 'no triage due date'}</small></dd></div>
          <div><dt>Investigation</dt><dd>{labelOf(INVESTIGATION_LABELS, inc.investigationStatus)}</dd></div>
          <div><dt>Affected systems</dt><dd>{d.primarySystem.name ?? inc.primarySystemId} (primary){d.affectedSystems.map(a => `, ${a.name ?? a.systemId}`).join('')} <small>explicit links only — impact is never inferred</small></dd></div>
          <div><dt>Regulatory reporting review</dt><dd>{inc.regulatoryReviewRequired ? (d.reportingConcluded ? 'Required — a concluded human review is recorded' : <Tone tone="warn">Required — no concluded review recorded</Tone>) : 'Not marked as required'}</dd></div>
        </dl>
        <p className="pulse-fine">{inc.description}</p>
        {inc.impactDescription && <p className="pulse-fine">Impact (declared): {inc.impactDescription}</p>}
        {d.alerts.length > 0 && <ul aria-label="Incident-management alerts">{d.alerts.map(a => <li key={a.alertId}>{RULE_TEXT[a.ruleId] ?? a.ruleId} — {a.conditionState === 'ACTIVE' ? 'active' : 'cleared'} <code>{a.alertId}</code></li>)}</ul>}
        {writable && triage && <details className="tpr-form"><summary>Record triage (classification, severity, owner)</summary>
          <p className="pulse-fine">{SEVERITY_NOTE} A classification of Confirmed (recorded) remains a recorded human statement — PRASASTEK AI does not confirm incidents.</p>
          <div className="reg-grid">
            <label htmlFor="inc-t-class">Classification<select id="inc-t-class" value={triage.classification} onChange={e => setTriage(t => ({...t, classification: e.target.value}))}>{Object.entries(CLASSIFICATION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-t-crat">Classification rationale<textarea id="inc-t-crat" value={triage.classificationRationale} onChange={e => setTriage(t => ({...t, classificationRationale: e.target.value}))}/></label>
            <label htmlFor="inc-t-sev">Recorded severity<select id="inc-t-sev" value={triage.severity} onChange={e => setTriage(t => ({...t, severity: e.target.value}))}>{Object.entries(SEVERITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-t-srat">Severity rationale<textarea id="inc-t-srat" value={triage.severityRationale} onChange={e => setTriage(t => ({...t, severityRationale: e.target.value}))}/></label>
            {BASIS_KEYS.map(k => <label key={k} htmlFor={'inc-t-b-' + k}>Basis — {labelOf(SEVERITY_BASIS_LABELS, k)}<input id={'inc-t-b-' + k} value={triage.severityBasis[k] ?? ''} onChange={e => { const v = e.target.value; setTriage(t => ({...t, severityBasis: {...t.severityBasis, [k]: v}})); }}/></label>)}
            <label htmlFor="inc-t-owner">Assigned owner<input id="inc-t-owner" value={triage.assignedOwner} onChange={e => setTriage(t => ({...t, assignedOwner: e.target.value}))}/></label>
            <label htmlFor="inc-t-inv">Investigation status<select id="inc-t-inv" value={triage.investigationStatus} onChange={e => setTriage(t => ({...t, investigationStatus: e.target.value}))}>{Object.entries(INVESTIGATION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-t-due">Triage due date<input id="inc-t-due" type="date" value={triage.triageDueOn} onChange={e => setTriage(t => ({...t, triageDueOn: e.target.value}))}/></label>
            <label htmlFor="inc-t-imp">Impact description<textarea id="inc-t-imp" value={triage.impactDescription} onChange={e => setTriage(t => ({...t, impactDescription: e.target.value}))}/></label>
            <label htmlFor="inc-t-aff">Link additional affected systems (AIS-…)<input id="inc-t-aff" value={triage.addAffected} onChange={e => setTriage(t => ({...t, addAffected: e.target.value}))}/></label>
            <label htmlFor="inc-t-reg" className="tpr-check"><input id="inc-t-reg" type="checkbox" checked={triage.regulatoryReviewRequired} onChange={e => { const v = e.target.checked; setTriage(t => ({...t, regulatoryReviewRequired: v})); }}/> Regulatory reporting review required</label>
            <label htmlFor="inc-t-reason">Change reason<input id="inc-t-reason" value={triage.changeReason} onChange={e => setTriage(t => ({...t, changeReason: e.target.value}))}/></label>
            {actorField('inc-t-actor')}
          </div>
          <button className="cc-btn" disabled={busy !== null || !actorOk} onClick={() => { void saveTriage(); }}>Record triage revision</button>{res('triage')}
        </details>}
      </section>

      {/* ---- D. Lifecycle ---- */}
      <section className="chg-card tpr-wide" aria-labelledby="inc-life-title">
        <h4 id="inc-life-title">D. Lifecycle &amp; status</h4>
        <ol className="inc-lifecycle" aria-label="Incident lifecycle">{Object.entries(STATUS_LABELS).map(([s, l]) => <li key={s} aria-current={s === inc.status ? 'step' : undefined}>{s === inc.status ? <b>{l}</b> : l}</li>)}</ol>
        {primary && !retired && d.allowedTransitions.length > 0 && <div className="tpr-form">
          <div className="reg-grid">
            <label htmlFor="inc-tr-reason">Documented reason<input id="inc-tr-reason" value={trans.reason} onChange={e => setTrans(t => ({...t, reason: e.target.value}))}/></label>
            <label htmlFor="inc-tr-refs">Supporting references (text)<input id="inc-tr-refs" value={trans.supportingReferences} onChange={e => setTrans(t => ({...t, supportingReferences: e.target.value}))}/></label>
            {actorField('inc-tr-actor')}
          </div>
          <div className="tpr-actions">{d.allowedTransitions.map(to => <button key={to} className="cc-btn" disabled={busy !== null || !actorOk} onClick={() => { void transition(to); }}>{transitionWording(inc.status, to)}</button>)}</div>
          {inc.status === 'POST_INCIDENT_REVIEW' && <p className="pulse-fine">Closing is recorded in section H, with its prerequisites.</p>}
          {res('transition')}
        </div>}
      </section>

      {/* ---- E. Linked records ---- */}
      <section className="chg-card tpr-wide" aria-labelledby="inc-links-title">
        <h4 id="inc-links-title">E. Linked governance records</h4>
        <p className="pulse-fine">{LINK_NOTE}</p>
        {d.links.length === 0 ? <p className="cc-empty">No governance records are linked.</p> : <ScrollRegion label="Linked records"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">Record</th><th scope="col">Relationship</th><th scope="col">Reason</th><th scope="col">State now</th><th scope="col">At link</th></tr></thead>
          <tbody>{d.links.map(l => <tr key={l.linkId}><td>{labelOf(SOURCE_TYPE_LABELS, l.sourceType)}<small>{l.currentLabel ?? l.sourceLabelAtLink}</small><code>{l.sourceId}</code></td>
            <td>{labelOf(RELATIONSHIP_LABELS, l.relationship)}{l.relationship === 'RECORDED_CAUSAL_FINDING' && <small>basis: {l.evidenceBasis} · limitations: {l.limitations}</small>}</td><td>{l.linkReason}<small>{l.declaredActor} (unverified)</small></td>
            <td>{labelOf(LINK_STATE_LABELS, l.liveState)}{l.changedSinceLink && <small>changed since linked</small>}</td><td><small>{l.sourceRevisionAtLink.length === 64 ? short(l.sourceRevisionAtLink) : l.sourceRevisionAtLink} · incident r{l.incidentRevisionAtLink}</small></td></tr>)}</tbody></table></ScrollRegion>}
        {writable && <details className="tpr-form" onToggle={e => { if ((e.target as HTMLDetailsElement).open && !cands) { setCands(LOADING); void loadCands(inc.incidentId); } }}><summary>Link an existing governance record</summary>
          {cands?.phase === 'error' && <p className="cc-info-strip pulse-warn">⚠ {cands.message}</p>}
          <div className="reg-grid">
            <label htmlFor="inc-l-type">Record type<select id="inc-l-type" value={linkForm.sourceType} onChange={e => setLinkForm(f => ({...f, sourceType: e.target.value, sourceId: ''}))}>{Object.entries(SOURCE_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-l-id">Record<select id="inc-l-id" value={linkForm.sourceId} onChange={e => setLinkForm(f => ({...f, sourceId: e.target.value}))}><option value="">Choose a record…</option>{candItems.map(c => <option key={c.sourceId} value={c.sourceId}>{c.label} — {c.sourceId}{c.liveState !== 'AVAILABLE' ? ` (${labelOf(LINK_STATE_LABELS, c.liveState)})` : ''}</option>)}</select></label>
            <label htmlFor="inc-l-rel">Relationship<select id="inc-l-rel" value={linkForm.relationship} onChange={e => setLinkForm(f => ({...f, relationship: e.target.value}))}>{Object.entries(RELATIONSHIP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-l-reason">Link reason<input id="inc-l-reason" value={linkForm.linkReason} onChange={e => setLinkForm(f => ({...f, linkReason: e.target.value}))}/></label>
            {linkForm.relationship === 'RECORDED_CAUSAL_FINDING' && <>
              <label htmlFor="inc-l-basis">Evidence basis for the recorded finding<textarea id="inc-l-basis" value={linkForm.evidenceBasis} onChange={e => setLinkForm(f => ({...f, evidenceBasis: e.target.value}))}/></label>
              <label htmlFor="inc-l-lim">Limitations<input id="inc-l-lim" value={linkForm.limitations} onChange={e => setLinkForm(f => ({...f, limitations: e.target.value}))}/></label></>}
            {actorField('inc-l-actor')}
          </div>
          <button className="cc-btn" disabled={busy !== null || !actorOk || !linkForm.sourceId} onClick={() => { void saveLink(); }}>Link record</button>{res('link')}
        </details>}
      </section>

      {/* ---- F. Response actions ---- */}
      <section className="chg-card tpr-wide" aria-labelledby="inc-actions-title">
        <h4 id="inc-actions-title">F. Response actions</h4>
        <p className="pulse-fine">{ACTION_NOTE}</p>
        {d.actions.length === 0 ? <p className="cc-empty">No response actions are recorded.</p> : <ScrollRegion label="Response actions"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">Action</th><th scope="col">Status</th><th scope="col">Owner · target</th><th scope="col">Evidence</th><th scope="col"><span className="cc-sr">Revise</span></th></tr></thead>
          <tbody>{d.actions.map(a => <tr key={a.actionId}><td>{labelOf(ACTION_TYPE_LABELS, a.actionType)}<small>{a.description}</small><code>{a.actionId} · r{a.currentRevision}</code></td>
            <td>{labelOf(ACTION_STATUS_LABELS, a.status)}{a.statusReason && <small>{a.statusReason}</small>}{a.status === 'COMPLETED_RECORDED' && <small>declared {a.declaredCompletedOn}: {a.completionRationale}</small>}</td>
            <td>{a.owner}<small>{a.targetDate ? `target ${a.targetDate}` : 'no target date'}</small></td>
            <td>{(a.evidenceLinks ?? []).length ? (a.evidenceLinks ?? []).map(e => <small key={e.evidenceId}>{e.title ?? e.evidenceId} — {labelOf(LINK_STATE_LABELS, e.liveState)}</small>) : <small>none</small>}</td>
            <td>{writable && a.open && <button className="cc-btn text" aria-label={`Revise action ${a.actionId}`} onClick={() => setActEdit({actionId: a.actionId, expectedRevision: a.currentRevision, status: a.status, targetDate: a.targetDate ?? '', statusReason: a.statusReason ?? '', declaredCompletedOn: '', completionRationale: '', changeReason: ''})}>Revise</button>}</td></tr>)}</tbody></table></ScrollRegion>}
        {actEdit && writable && editAction && <div className="tpr-form" aria-label={`Revise action ${editAction.actionId}`}>
          <div className="reg-grid">
            <label htmlFor="inc-ae-status">Action status<select id="inc-ae-status" value={actEdit.status} onChange={e => setActEdit(x => x && ({...x, status: e.target.value}))}>{Object.entries(ACTION_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-ae-target">Target date<input id="inc-ae-target" type="date" value={actEdit.targetDate} onChange={e => setActEdit(x => x && ({...x, targetDate: e.target.value}))}/></label>
            <label htmlFor="inc-ae-reason">Status reason (blocked / cancelled)<input id="inc-ae-reason" value={actEdit.statusReason} onChange={e => setActEdit(x => x && ({...x, statusReason: e.target.value}))}/></label>
            {actEdit.status === 'COMPLETED_RECORDED' && <>
              <label htmlFor="inc-ae-done">Declared completion date<input id="inc-ae-done" type="date" value={actEdit.declaredCompletedOn} onChange={e => setActEdit(x => x && ({...x, declaredCompletedOn: e.target.value}))}/></label>
              <label htmlFor="inc-ae-rat">Completion rationale (declared, not validated)<textarea id="inc-ae-rat" value={actEdit.completionRationale} onChange={e => setActEdit(x => x && ({...x, completionRationale: e.target.value}))}/></label></>}
            <label htmlFor="inc-ae-change">Change reason<input id="inc-ae-change" value={actEdit.changeReason} onChange={e => setActEdit(x => x && ({...x, changeReason: e.target.value}))}/></label>
            {actorField('inc-ae-actor')}
          </div>
          <div className="tpr-actions"><button className="cc-btn" disabled={busy !== null || !actorOk} onClick={() => { void reviseAction(editAction); }}>Record action revision</button><button className="cc-btn text" onClick={() => setActEdit(null)}>Cancel</button></div>
        </div>}
        {res('action-rev')}
        {writable && <details className="tpr-form" onToggle={e => { if ((e.target as HTMLDetailsElement).open && !cands) { setCands(LOADING); void loadCands(inc.incidentId); } }}><summary>Record a response action</summary>
          <div className="reg-grid">
            <label htmlFor="inc-a-type">Action type<select id="inc-a-type" value={actForm.actionType} onChange={e => setActForm(f => ({...f, actionType: e.target.value}))}>{Object.entries(ACTION_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-a-desc">What people will do or did (recorded, not executed)<textarea id="inc-a-desc" value={actForm.description} onChange={e => setActForm(f => ({...f, description: e.target.value}))}/></label>
            <label htmlFor="inc-a-owner">Action owner<input id="inc-a-owner" value={actForm.owner} onChange={e => setActForm(f => ({...f, owner: e.target.value}))}/></label>
            <label htmlFor="inc-a-target">Target date<input id="inc-a-target" type="date" value={actForm.targetDate} onChange={e => setActForm(f => ({...f, targetDate: e.target.value}))}/></label>
            <label htmlFor="inc-a-ev">Supporting evidence (optional)<select id="inc-a-ev" value={actForm.evidenceId} onChange={e => setActForm(f => ({...f, evidenceId: e.target.value}))}><option value="">None</option>{evidenceCands.filter(c => c.liveState === 'AVAILABLE').map(c => <option key={c.sourceId} value={c.sourceId}>{c.label} — {c.sourceId}</option>)}</select></label>
            {actForm.evidenceId && <label htmlFor="inc-a-evr">Evidence link reason<input id="inc-a-evr" value={actForm.evidenceReason} onChange={e => setActForm(f => ({...f, evidenceReason: e.target.value}))}/></label>}
            {actorField('inc-a-actor')}
          </div>
          <button className="cc-btn" disabled={busy !== null || !actorOk} onClick={() => { void saveAction(); }}>Record response action</button>{res('action')}
        </details>}
      </section>

      {/* ---- G. Regulatory reporting review ---- */}
      <section className="chg-card tpr-wide" aria-labelledby="inc-rr-title">
        <h4 id="inc-rr-title">G. Regulatory reporting review</h4>
        <p className="pulse-fine">{REPORTING_NOTE}</p>
        {d.reportingReviews.length === 0 ? <p className="cc-empty">No reporting review is recorded.</p> : <ScrollRegion label="Reporting reviews"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">Reference</th><th scope="col">Disposition</th><th scope="col">Reviewer · date</th><th scope="col">External notification (declared)</th><th scope="col">Rationale · limitations</th></tr></thead>
          <tbody>{d.reportingReviews.map(v => <tr key={v.reviewId}><td>{v.requirementLabelAtReview ?? 'No reference selected'}{v.requirementId && <code>{v.requirementId} · r{v.requirementRevision}</code>}<small>{labelOf(OPERATOR_ROLE_LABELS, v.operatorRole)}{v.jurisdiction ? ` · ${v.jurisdiction}` : ''}</small></td>
            <td>{labelOf(REPORTING_DISPOSITION_LABELS, v.disposition)}</td><td>{v.declaredReviewer ?? 'Not declared'}<small>{v.reviewDate ?? '—'} (unverified)</small></td><td>{labelOf(NOTIFICATION_LABELS, v.externalNotificationStatus)}<small>nothing is sent by PRASASTEK AI</small></td>
            <td>{v.rationale ?? v.possibleRelevance ?? '—'}<small>{v.limitations ?? ''}</small></td></tr>)}</tbody></table></ScrollRegion>}
        {writable && <details className="tpr-form" onToggle={e => { if ((e.target as HTMLDetailsElement).open && !cands) { setCands(LOADING); void loadCands(inc.incidentId); } }}><summary>Record a reporting review</summary>
          <div className="reg-grid">
            <label htmlFor="inc-rr-req">Regulatory reference (QW23 requirement, pinned)<select id="inc-rr-req" value={rrForm.requirementId} onChange={e => setRrForm(f => ({...f, requirementId: e.target.value}))}><option value="">No specific reference</option>{reqCands.map(c => <option key={c.sourceId} value={c.sourceId}>{c.label}</option>)}</select></label>
            <label htmlFor="inc-rr-jur">Declared jurisdiction<input id="inc-rr-jur" value={rrForm.jurisdiction} onChange={e => setRrForm(f => ({...f, jurisdiction: e.target.value}))}/></label>
            <label htmlFor="inc-rr-role">Declared operator role<select id="inc-rr-role" value={rrForm.operatorRole} onChange={e => setRrForm(f => ({...f, operatorRole: e.target.value}))}>{Object.entries(OPERATOR_ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-rr-rel">Possible reporting relevance<textarea id="inc-rr-rel" value={rrForm.possibleRelevance} onChange={e => setRrForm(f => ({...f, possibleRelevance: e.target.value}))}/></label>
            <label htmlFor="inc-rr-disp">Review disposition<select id="inc-rr-disp" value={rrForm.disposition} onChange={e => setRrForm(f => ({...f, disposition: e.target.value}))}>{Object.entries(REPORTING_DISPOSITION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-rr-rat">Rationale<textarea id="inc-rr-rat" value={rrForm.rationale} onChange={e => setRrForm(f => ({...f, rationale: e.target.value}))}/></label>
            <label htmlFor="inc-rr-rev">Declared reviewer<input id="inc-rr-rev" value={rrForm.declaredReviewer} onChange={e => setRrForm(f => ({...f, declaredReviewer: e.target.value}))}/></label>
            <label htmlFor="inc-rr-date">Review date<input id="inc-rr-date" type="date" value={rrForm.reviewDate} onChange={e => setRrForm(f => ({...f, reviewDate: e.target.value}))}/></label>
            <label htmlFor="inc-rr-lim">Uncertainty or limitations<input id="inc-rr-lim" value={rrForm.limitations} onChange={e => setRrForm(f => ({...f, limitations: e.target.value}))}/></label>
            <label htmlFor="inc-rr-not">External notification status (declared)<select id="inc-rr-not" value={rrForm.externalNotificationStatus} onChange={e => setRrForm(f => ({...f, externalNotificationStatus: e.target.value}))}>{Object.entries(NOTIFICATION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          </div>
          <button className="cc-btn" disabled={busy !== null} onClick={() => { void saveReportingReview(); }}>Record reporting review</button>{res('reporting')}
        </details>}
      </section>

      {/* ---- H. Post-incident review & closure ---- */}
      <section className="chg-card tpr-wide" aria-labelledby="inc-pir-title">
        <h4 id="inc-pir-title">H. Post-incident review &amp; closure</h4>
        {latestPir ? <dl className="pulse-facts dm-facts tpr-facts" aria-label="Latest post-incident review">
          <div><dt>Review revision</dt><dd>{latestPir.revision} <small>{latestPir.declaredReviewOwner} (unverified) · {stamp(latestPir.recordedAt)}</small></dd></div>
          <div><dt>Root cause</dt><dd>{labelOf(ROOT_CAUSE_LABELS, latestPir.rootCauseState)} <small>{latestPir.rootCause ?? ''}</small></dd></div>
          <div><dt>Summary</dt><dd>{latestPir.summary}</dd></div>
          {latestPir.remainingUncertainties && <div><dt>Remaining uncertainties</dt><dd>{latestPir.remainingUncertainties}</dd></div>}
          {latestPir.lessonsLearned && <div><dt>Lessons learned</dt><dd>{latestPir.lessonsLearned}</dd></div>}
        </dl> : <p className="cc-empty">No post-incident review is recorded.</p>}
        {writable && inc.status !== 'REPORTED' && <details className="tpr-form"><summary>{latestPir ? 'Record a revised post-incident review' : 'Record the post-incident review'}</summary>
          <div className="reg-grid">
            <label htmlFor="inc-p-sum">Incident summary<textarea id="inc-p-sum" value={pirForm.summary} onChange={e => setPirForm(f => ({...f, summary: e.target.value}))}/></label>
            <label htmlFor="inc-p-rcs">Root-cause state<select id="inc-p-rcs" value={pirForm.rootCauseState} onChange={e => setPirForm(f => ({...f, rootCauseState: e.target.value}))}>{Object.entries(ROOT_CAUSE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-p-rc">Root-cause hypothesis or conclusion<textarea id="inc-p-rc" value={pirForm.rootCause} onChange={e => setPirForm(f => ({...f, rootCause: e.target.value}))}/></label>
            <label htmlFor="inc-p-basis">Evidence basis<textarea id="inc-p-basis" value={pirForm.evidenceBasis} onChange={e => setPirForm(f => ({...f, evidenceBasis: e.target.value}))}/></label>
            <label htmlFor="inc-p-contrib">Contributing factors<textarea id="inc-p-contrib" value={pirForm.contributingFactors} onChange={e => setPirForm(f => ({...f, contributingFactors: e.target.value}))}/></label>
            <label htmlFor="inc-p-eff">Response effectiveness<textarea id="inc-p-eff" value={pirForm.responseEffectiveness} onChange={e => setPirForm(f => ({...f, responseEffectiveness: e.target.value}))}/></label>
            <label htmlFor="inc-p-lessons">Lessons learned<textarea id="inc-p-lessons" value={pirForm.lessonsLearned} onChange={e => setPirForm(f => ({...f, lessonsLearned: e.target.value}))}/></label>
            <label htmlFor="inc-p-unc">Remaining uncertainties<textarea id="inc-p-unc" value={pirForm.remainingUncertainties} onChange={e => setPirForm(f => ({...f, remainingUncertainties: e.target.value}))}/></label>
            <label htmlFor="inc-p-fu">Follow-up recommendations<textarea id="inc-p-fu" value={pirForm.followUpRecommendations} onChange={e => setPirForm(f => ({...f, followUpRecommendations: e.target.value}))}/></label>
            <label htmlFor="inc-p-owner">Declared review owner<input id="inc-p-owner" value={pirForm.declaredReviewOwner} onChange={e => setPirForm(f => ({...f, declaredReviewOwner: e.target.value}))}/></label>
            {latestPir && <label htmlFor="inc-p-change">Change reason<input id="inc-p-change" value={pirForm.changeReason} onChange={e => setPirForm(f => ({...f, changeReason: e.target.value}))}/></label>}
          </div>
          <button className="cc-btn" disabled={busy !== null} onClick={() => { void savePostReview(); }}>Record post-incident review</button>{res('pir')}
        </details>}
        {inc.status === 'CLOSED' && <dl className="pulse-facts dm-facts tpr-facts" aria-label="Recorded closure">
          <div><dt>Closure disposition</dt><dd>{labelOf(CLOSURE_DISPOSITION_LABELS, inc.closureDisposition)} <small>{inc.closureRationale}</small></dd></div>
          <div><dt>Evidence basis</dt><dd>{labelOf(EVIDENCE_BASIS_LABELS, inc.evidenceBasisState)} {inc.evidenceException && <small>exception: {inc.evidenceException}</small>}</dd></div>
          <div><dt>Unresolved at closure</dt><dd>{(inc.unresolvedAtClosure ?? []).length ? <ul>{(inc.unresolvedAtClosure ?? []).map(u => <li key={u}>{u}</li>)}</ul> : 'None recorded'}</dd></div>
        </dl>}
        {writable && inc.status === 'POST_INCIDENT_REVIEW' && <details className="tpr-form"><summary>Record closure</summary>
          <p className="pulse-fine">{CLOSURE_NOTE}</p>
          {d.closureReadiness && d.closureReadiness.prerequisitesWithoutDispositions.filter(u => u.key !== 'actionDispositions' && u.key !== 'evidenceException').length > 0 && <ul className="cc-info-strip pulse-warn" aria-label="Closure prerequisites not yet recorded">
            {d.closureReadiness.prerequisitesWithoutDispositions.filter(u => u.key !== 'actionDispositions' && u.key !== 'evidenceException').map(u => <li key={u.key + u.message}>{u.message}</li>)}</ul>}
          <p className="pulse-fine">Admissible linked evidence: {d.admissibleEvidenceIds.length} record(s) (submitted, not verified). {d.admissibleEvidenceIds.length === 0 ? 'Document an evidence exception to close without one.' : ''}</p>
          <div className="reg-grid">
            <label htmlFor="inc-c-rat">Closure rationale<textarea id="inc-c-rat" value={closeForm.closureRationale} onChange={e => setCloseForm(f => ({...f, closureRationale: e.target.value}))}/></label>
            <label htmlFor="inc-c-disp">Closure disposition<select id="inc-c-disp" value={closeForm.closureDisposition} onChange={e => setCloseForm(f => ({...f, closureDisposition: e.target.value}))}>{Object.entries(CLOSURE_DISPOSITION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="inc-c-exc">Evidence exception (when no admissible evidence is linked)<textarea id="inc-c-exc" value={closeForm.evidenceException} onChange={e => setCloseForm(f => ({...f, evidenceException: e.target.value}))}/></label>
            {openActions.map(a => <fieldset key={a.actionId}><legend>Open action {a.actionId} — {labelOf(ACTION_TYPE_LABELS, a.actionType)}</legend>
              <label htmlFor={'inc-c-ad-' + a.actionId}>Disposition<select id={'inc-c-ad-' + a.actionId} value={closeForm.dispositions[a.actionId]?.disposition ?? 'CARRIED_FORWARD_RECORDED'} onChange={e => { const v = e.target.value; setCloseForm(f => ({...f, dispositions: {...f.dispositions, [a.actionId]: {note: f.dispositions[a.actionId]?.note ?? '', disposition: v}}})); }}>{Object.entries(OPEN_ACTION_DISPOSITION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label htmlFor={'inc-c-an-' + a.actionId}>Disposition note<input id={'inc-c-an-' + a.actionId} value={closeForm.dispositions[a.actionId]?.note ?? ''} onChange={e => { const v = e.target.value; setCloseForm(f => ({...f, dispositions: {...f.dispositions, [a.actionId]: {disposition: f.dispositions[a.actionId]?.disposition ?? 'CARRIED_FORWARD_RECORDED', note: v}}})); }}/></label>
            </fieldset>)}
            {actorField('inc-c-actor')}
          </div>
          <button className="cc-btn" disabled={busy !== null || !actorOk} onClick={() => { void close(); }}>Record closure</button>
        </details>}
        {/* Outside the disclosure: after a successful closure the form unmounts (status CLOSED) but the confirmation stays visible. */}
        {primary && res('closure')}
        {d.unresolvedItems.length > 0 && inc.status !== 'CLOSED' && <><h5>Currently unresolved</h5><ul>{d.unresolvedItems.map(u => <li key={u}>{u}</li>)}</ul></>}
      </section>

      {/* ---- I. Timeline, history & export ---- */}
      <section className="chg-card tpr-wide" aria-labelledby="inc-tl-title">
        <h4 id="inc-tl-title">I. Timeline, revision history &amp; export</h4>
        {timeline?.phase === 'error' && <p className="cc-info-strip pulse-warn">⚠ {timeline.message}</p>}
        {timeline?.data && <ScrollRegion label="Incident timeline"><ol className="inc-timeline">{timeline.data.events.map(e => <li key={e.seq}><b>{labelOf(EVENT_LABELS, e.eventType)}</b> — {e.summary} <small>{stamp(e.recordedAt)} · {e.declaredActor} (unverified) · status {labelOf(STATUS_LABELS, e.statusAfter)} · #{e.seq}</small></li>)}</ol></ScrollRegion>}
        <details><summary>Incident revisions ({d.history.length})</summary><ScrollRegion label="Incident revisions"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">Revision</th><th scope="col">Event</th><th scope="col">Status</th><th scope="col">Classification · severity</th><th scope="col">Reason · actor</th></tr></thead>
          <tbody>{d.history.map(h => <tr key={h.revision}><td>r{h.revision}<small>{stamp(h.recordedAt)}</small></td><td>{labelOf(EVENT_LABELS, h.eventType)}</td><td>{labelOf(STATUS_LABELS, h.status)}{h.previousStatus && <small>from {labelOf(STATUS_LABELS, h.previousStatus)}</small>}</td>
            <td>{labelOf(CLASSIFICATION_LABELS, h.classification)}<small>{labelOf(SEVERITY_LABELS, h.severity)}</small></td><td>{h.reason ?? 'Registered'}<small>{h.declaredActor} (unverified)</small></td></tr>)}</tbody></table></ScrollRegion></details>
        <div className="tpr-actions"><button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('json'); }}>Export JSON</button><button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('csv'); }}>Export CSV</button></div>
        {res('export')}
      </section>
    </>}
  </section>;
}
