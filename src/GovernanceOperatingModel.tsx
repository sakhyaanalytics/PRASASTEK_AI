import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  accountabilityTone, ACCOUNTABILITY_STATE_LABELS, ACTION_SOURCE_LABELS, ACTION_STATUS_LABELS, ACTIVITY_LABELS, ASSIGNMENT_STATUS_LABELS, BOUNDARY_NOTE, CADENCE_LABELS, CALENDAR_NOTE,
  classifyCandidatesOutcome, classifyDetailOutcome, classifyHistoryOutcome, classifyListOutcome, classifyOverviewOutcome, classifySaveOutcome, COLLECTIONS, CONCERN_LABELS, DUE_STATE_LABELS, dueTone,
  downloadGomExport, ESCALATION_NOTE, ESCALATION_STATUS_LABELS, EVENT_KIND_LABELS, gomPath, labelOf, metricText, METRICS_NOTE, OUTCOME_NOTE, OUTCOME_TYPE_LABELS, OWNERSHIP_STATE_LABELS,
  PRIORITY_LABELS, RACI_LABELS, RACI_NOTE, RECORD_STATUS_LABELS, REFERENCE_STATE_LABELS, REFERENCE_TYPE_LABELS, ROLE_CATEGORY_LABELS, RULE_TEXT, SCOPE_KIND_LABELS, SESSION_STATUS_LABELS,
  transitionWording,
} from './operatingModelClient.mjs';
import type {CandidatesResponse, Collection, DetailResponse, GomRecord, HistoryResponse, ListResponse, MatrixCell, MatrixRole, OverviewResponse, SaveResponse} from './operatingModelClient.d.mts';

// QUICKWIN-25 — Enterprise AI Governance Operating Model & Accountability Assurance.
// Every record here is DECLARED by an unverified local user: role holders, chairs, owners and participants are text
// (DECLARED / IDENTITY_UNVERIFIED). The RACI matrix is an accountability record, not an authorization engine; a recorded
// outcome is a recommendation, never an approval; references to QW10–QW24 records are read-only and pinned to the
// revision at link; metrics are counts with their population and never a score. Untrusted text renders as React text.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Result = {ok: true; text: string} | {ok: false; messages: string[]} | null;
type Tab = 'overview' | 'accountability' | 'forums' | 'calendar' | 'sessions' | 'escalations' | 'effectiveness' | 'traceability';
type Lists = Partial<Record<Collection, GomRecord[]>>;
type Form = Record<string, string>;
const TABS: Array<[Tab, string]> = [['overview', 'A. Overview'], ['accountability', 'B. Roles & accountability'], ['forums', 'C. Forums'], ['calendar', 'D. Oversight calendar'],
  ['sessions', 'E. Sessions'], ['escalations', 'F. Escalations & actions'], ['effectiveness', 'G. Operating effectiveness'], ['traceability', 'H. Traceability & export']];
const COLLECTION_NAMES = Object.keys(COLLECTIONS) as Collection[];
const LOADING = {phase: 'loading' as const, data: null, message: ''};
const ACCOUNTABILITY_CONCERNS = ['UNASSIGNED_ACCOUNTABILITY', 'CONFLICTING_ACCOUNTABILITY'];
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'; };
const errorList = (e: Record<string, unknown> | null) => e ? Object.entries(e).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : 'invalid'}`) : [];
const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const lines = (v: string | undefined) => (v ?? '').split('\n').map(s => s.trim()).filter(Boolean);
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const scopeLabel = (key: string | undefined, name: (id: string) => string | null) => (!key || key === 'ENTERPRISE' ? 'Enterprise' : `${name(key) ?? 'AI system'} (${key})`);
const roleName = (r: GomRecord | undefined) => (r ? `${r.title}${r.declaredAssignee ? ' — ' + r.declaredAssignee : ''}${r.status === 'INACTIVE' ? ' (inactive)' : ''}` : 'Unknown role');

function Tone({tone, children}: {tone: string; children: React.ReactNode}) {
  const icon = tone === 'ok' ? '●' : tone === 'warn' ? '◌' : tone === 'bad' ? '▲' : '◇';
  return <span className={'tpr-tone tpr-tone-' + tone}><span aria-hidden="true">{icon}</span> {children}</span>;
}
function Select({id, label, value, options, onChange, blank}: {id: string; label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void; blank?: string}) {
  return <label htmlFor={id}>{label}<select id={id} value={value} onChange={e => onChange(e.target.value)}>{blank !== undefined && <option value="">{blank}</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}
function Field({id, label, value, onChange, type, area, placeholder}: {id: string; label: string; value: string; onChange: (v: string) => void; type?: string; area?: boolean; placeholder?: string}) {
  return <label htmlFor={id}>{label}{area ? <textarea id={id} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}/> : <input id={id} type={type ?? 'text'} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}/>}</label>;
}
const entries = (labels: Readonly<Record<string, string>>) => Object.entries(labels) as Array<[string, string]>;

export default function GovernanceOperatingModel({registeredName, onOpenRegistered, onOpenMonitoring, focusRecord, onFocusConsumed}: {
  registeredName: (id: string) => string | null; onOpenRegistered: (id: string) => void; onOpenMonitoring: () => void; focusRecord?: string | null; onFocusConsumed?: () => void;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [asOf, setAsOf] = useState('');
  const [overview, setOverview] = useState<Phase<OverviewResponse>>(LOADING);
  const [lists, setLists] = useState<Lists>({});
  const [listError, setListError] = useState('');
  const [systems, setSystems] = useState<Array<{sourceId: string; label: string}>>([]);
  const [history, setHistory] = useState<Phase<HistoryResponse> | null>(null);
  const [selected, setSelected] = useState<{collection: Collection; id: string} | null>(null);
  const [detail, setDetail] = useState<Phase<DetailResponse> | null>(null);
  const [cands, setCands] = useState<Phase<CandidatesResponse> | null>(null);
  const [actor, setActor] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [forms, setForms] = useState<Record<string, Form>>({});
  const [exportInfo, setExportInfo] = useState<Result>(null);
  const keys = useRef<Record<string, string>>({});
  const returnFocus = useRef<string | null>(null);
  const selectedRef = useRef<{collection: Collection; id: string} | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const actorOk = actor.trim().length >= 2;

  const form = (name: string) => forms[name] ?? {};
  const setField = (name: string, key: string, value: string) => setForms(f => ({...f, [name]: {...(f[name] ?? {}), [key]: value}}));
  const resetForm = (name: string) => setForms(f => ({...f, [name]: {}}));
  const query = useMemo(() => (asOf ? {asOf} : undefined), [asOf]);

  // Stale responses are ignored: each loader keeps a request counter and only the latest response is applied.
  const req = useRef<Record<string, number>>({});
  const next = (k: string) => (req.current[k] = (req.current[k] ?? 0) + 1);
  const latest = (k: string, n: number) => req.current[k] === n;
  const loadOverview = useCallback(() => {
    const n = next('ov');
    return apiRequest<unknown>(gomPath('overview', undefined, undefined, query)).then(o => {
      if (!latest('ov', n)) return;
      const c = classifyOverviewOutcome(o);
      setOverview(c.ok ? {phase: 'ready', data: c.result as OverviewResponse, message: ''} : {phase: 'error', data: null, message: c.message});
    });
  }, [query]);
  const loadLists = useCallback(() => {
    const n = next('lists');
    return Promise.all(COLLECTION_NAMES.map(c => apiRequest<unknown>(gomPath(c, undefined, undefined, {limit: '200'})).then(o => [c, classifyListOutcome(o, c)] as const))).then(all => {
      if (!latest('lists', n)) return;
      const out: Lists = {};
      const failures: string[] = [];
      for (const [c, r] of all) { if (r.ok) out[c] = (r.result as ListResponse).items; else failures.push(r.message); }
      setLists(out); setListError(failures[0] ?? '');
    });
  }, []);
  const loadSystems = useCallback(() => apiRequest<unknown>(gomPath('reference-candidates')).then(o => {
    const c = classifyCandidatesOutcome(o);
    if (c.ok) setSystems(((c.result as CandidatesResponse).candidates.AI_SYSTEM ?? []).map(s => ({sourceId: s.sourceId, label: s.label})));
  }), []);
  const loadHistory = useCallback(() => {
    const n = next('hist');
    return apiRequest<unknown>(gomPath('history', undefined, undefined, {limit: '100'})).then(o => {
      if (!latest('hist', n)) return;
      const c = classifyHistoryOutcome(o);
      setHistory(c.ok ? {phase: 'ready', data: c.result as HistoryResponse, message: ''} : {phase: 'error', data: null, message: c.message});
    });
  }, []);
  const loadDetail = useCallback((collection: Collection, id: string) => {
    const n = next('detail');
    return apiRequest<unknown>(gomPath(collection, id, undefined, query)).then(o => {
      if (!latest('detail', n)) return;
      const c = classifyDetailOutcome(o, collection, id);
      setDetail(c.ok ? {phase: 'ready', data: c.result as DetailResponse, message: ''} : {phase: 'error', data: null, message: c.message});
    });
  }, [query]);
  const loadCands = useCallback((scope: string | null | undefined) => {
    const n = next('cands');
    setCands(LOADING);
    return apiRequest<unknown>(gomPath('reference-candidates', undefined, undefined, scope ? {scope} : undefined)).then(o => {
      if (!latest('cands', n)) return;
      const c = classifyCandidatesOutcome(o);
      setCands(c.ok ? {phase: 'ready', data: c.result as CandidatesResponse, message: ''} : {phase: 'error', data: null, message: c.message});
    });
  }, []);
  const refresh = useCallback(() => Promise.all([loadOverview(), loadLists(), loadHistory()]), [loadOverview, loadLists, loadHistory]);

  useEffect(() => { void loadOverview(); }, [loadOverview]);
  useEffect(() => { void loadLists(); void loadSystems(); void loadHistory(); }, [loadLists, loadSystems, loadHistory]);
  useEffect(() => () => { for (const k of Object.keys(req.current)) req.current[k]++; }, []);
  // A changed as-of date re-reads the open record so its due state follows the new date.
  useEffect(() => { if (selectedRef.current) void loadDetail(selectedRef.current.collection, selectedRef.current.id); }, [loadDetail]);
  useEffect(() => { if (detail?.phase === 'ready') document.getElementById('gom-detail-title')?.focus(); }, [detail?.phase, selected]);
  // Deep link from a GMR-OPS alert: open the record it concerns (deferred so it is not a synchronous effect update).
  useEffect(() => {
    if (!focusRecord) return;
    const c = COLLECTION_NAMES.find(k => COLLECTIONS[k].pattern.test(focusRecord));
    void Promise.resolve().then(() => {
      if (c) { setTab(c === 'schedules' ? 'calendar' : c === 'actions' || c === 'escalations' ? 'escalations' : c === 'sessions' ? 'sessions' : 'accountability'); openRecord(c, focusRecord, null); }
      onFocusConsumed?.();
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRecord, onFocusConsumed]);

  const roles = useMemo(() => lists.roles ?? [], [lists.roles]);
  const roleById = useMemo(() => new Map(roles.map(r => [r.roleId as string, r])), [roles]);
  const forums = useMemo(() => lists.forums ?? [], [lists.forums]);
  const forumById = useMemo(() => new Map(forums.map(f => [f.forumId as string, f])), [forums]);

  function openRecord(collection: Collection, id: string, buttonId: string | null) {
    returnFocus.current = buttonId; selectedRef.current = {collection, id}; setSelected({collection, id}); setCands(null); setDetail(LOADING); resetForm('rev'); void loadDetail(collection, id);
  }
  const open = (collection: Collection, id: string, buttonId: string) => openRecord(collection, id, buttonId);
  function closeDetail() { selectedRef.current = null; setSelected(null); setDetail(null); setCands(null); const id = returnFocus.current; returnFocus.current = null; if (id) setTimeout(() => document.getElementById(id)?.focus(), 0); }
  function onTabKey(e: React.KeyboardEvent, i: number) {
    const next = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i - 1 + TABS.length) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault(); setTab(TABS[next][0]); tabRefs.current[TABS[next][0]]?.focus();
  }

  async function save(name: string, collection: Collection, path: string, body: Record<string, unknown>, method?: 'PATCH', after?: (r: SaveResponse) => void) {
    if (busy) return;
    if (!actorOk) { setResults(r => ({...r, [name]: {ok: false, messages: ['Enter your declared name (unverified) before recording.']}})); return; }
    setBusy(name);
    keys.current[name] ??= newKey();
    const payload = {...body, declaredActor: actor.trim(), submissionKey: keys.current[name]};
    const o = classifySaveOutcome(await apiRequest(path, payload, method ? {method} : {}), collection);
    setBusy(null);
    if (!o.ok) {
      // A refused request keeps no key; a network failure keeps it so a retry replays instead of duplicating.
      if (o.code !== null) delete keys.current[name];
      setResults(r => ({...r, [name]: {ok: false, messages: [o.message, ...errorList(o.fieldErrors), ...(o.unmet ?? [])]}}));
      return;
    }
    delete keys.current[name];
    const s = o.result as SaveResponse;
    const m = s.monitoring.triggered ? ` Monitoring re-evaluated (${s.monitoring.newAlerts ?? 0} new, ${s.monitoring.clearedAlerts ?? 0} cleared).` : ` ${s.monitoring.reason ?? ''}`;
    setResults(r => ({...r, [name]: {ok: true, text: `${s.replayed ? 'Already recorded (replayed)' : 'Recorded'}: ${s.subjectId}.${m}`}}));
    after?.(s);
    await refresh();
    if (selectedRef.current) await loadDetail(selectedRef.current.collection, selectedRef.current.id);
  }
  const res = (name: string) => { const r = results[name]; if (!r) return null; return r.ok ? <p className="pulse-fine" role="status">✓ {r.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">{r.messages.map((m, i) => <div key={i}>⚠ {m}</div>)}</div>; };
  const scopeFields = (name: string) => <>
    <Select id={`${name}-scope`} label="Scope" value={form(name).scopeKind ?? 'ENTERPRISE'} options={entries(SCOPE_KIND_LABELS)} onChange={v => setField(name, 'scopeKind', v)}/>
    {form(name).scopeKind === 'AI_SYSTEM' && <Select id={`${name}-sys`} label="AI system" value={form(name).scopeSystemId ?? ''} blank="Choose a registered AI system…" options={systems.map(s => [s.sourceId, s.label])} onChange={v => setField(name, 'scopeSystemId', v)}/>}
  </>;
  const scopeBody = (name: string) => (form(name).scopeKind === 'AI_SYSTEM' ? {scopeKind: 'AI_SYSTEM', scopeSystemId: form(name).scopeSystemId ?? ''} : {scopeKind: 'ENTERPRISE'});
  const recordButton = (collection: Collection, r: GomRecord, text: string) => {
    const id = r[COLLECTIONS[collection].idKey] as string;
    return <button id={`gom-open-${id}`} className="cc-btn text" aria-label={`Open ${COLLECTIONS[collection].label} ${text}`} onClick={() => open(collection, id, `gom-open-${id}`)}>Open</button>;
  };

  const ov = overview.data;
  const cells = ov?.matrix.cells ?? [];
  const gaps = cells.filter(c => c.state === 'NO_ACCOUNTABLE_RECORDED' || c.state === 'CONFLICTING_ACCOUNTABLE');
  const names = (xs: MatrixRole[]) => xs.map(x => `${x.roleTitle}${x.declaredAssignee ? ' (' + x.declaredAssignee + ')' : ''}`).join('; ');

  // ---- forms ----------------------------------------------------------------------------------------------------
  const roleForm = <details className="tpr-form"><summary>Record a governance role</summary>
    <p className="pulse-fine">A role records declared responsibilities. The declared assignee is text — no identity provider confirms membership or authority.</p>
    <div className="reg-grid">
      <Field id="gom-role-title" label="Role title" value={form('role').title ?? ''} onChange={v => setField('role', 'title', v)}/>
      <Select id="gom-role-cat" label="Functional category" value={form('role').category ?? 'AI_GOVERNANCE_LEAD'} options={entries(ROLE_CATEGORY_LABELS)} onChange={v => setField('role', 'category', v)}/>
      {form('role').category === 'CUSTOM' && <Field id="gom-role-custom" label="Custom category label" value={form('role').customCategoryLabel ?? ''} onChange={v => setField('role', 'customCategoryLabel', v)}/>}
      <Field id="gom-role-desc" label="Description" area value={form('role').description ?? ''} onChange={v => setField('role', 'description', v)}/>
      <Field id="gom-role-resp" label="Responsibilities (one per line)" area value={form('role').responsibilities ?? ''} onChange={v => setField('role', 'responsibilities', v)}/>
      <Field id="gom-role-assignee" label="Declared assignee (unverified)" value={form('role').declaredAssignee ?? ''} onChange={v => setField('role', 'declaredAssignee', v)}/>
      <Field id="gom-role-line" label="Declared reporting line" value={form('role').reportingLine ?? ''} onChange={v => setField('role', 'reportingLine', v)}/>
      <Field id="gom-role-eff" label="Effective date" type="date" value={form('role').effectiveDate ?? ''} onChange={v => setField('role', 'effectiveDate', v)}/>
      {scopeFields('role')}
    </div>
    <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('role'); void save('role', 'roles', gomPath('roles'), {title: f.title ?? '', category: f.category ?? 'AI_GOVERNANCE_LEAD',
      customCategoryLabel: (f.category ?? '') === 'CUSTOM' ? opt(f.customCategoryLabel) : null, description: f.description ?? '', responsibilities: lines(f.responsibilities), declaredAssignee: opt(f.declaredAssignee),
      reportingLine: opt(f.reportingLine), effectiveDate: f.effectiveDate ?? '', ...scopeBody('role')}, undefined, () => resetForm('role')); }}>Record role</button>{res('role')}
  </details>;
  const assignmentForm = <details className="tpr-form"><summary>Assign a responsibility (R / A / C / I)</summary>
    <p className="pulse-fine">{RACI_NOTE} Two Accountable roles for one activity and scope are shown as a conflict — never resolved automatically.</p>
    <div className="reg-grid">
      <Select id="gom-as-act" label="Governance activity" value={form('as').activity ?? 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP'} options={entries(ACTIVITY_LABELS)} onChange={v => setField('as', 'activity', v)}/>
      <Select id="gom-as-role" label="Role" value={form('as').roleId ?? ''} blank="Choose a role…" options={roles.filter(r => r.status === 'ACTIVE').map(r => [r.roleId as string, `${roleName(r)} · ${scopeLabel(r.scopeKey, registeredName)}`])} onChange={v => setField('as', 'roleId', v)}/>
      <Select id="gom-as-raci" label="Responsibility" value={form('as').raci ?? 'A'} options={entries(RACI_LABELS)} onChange={v => setField('as', 'raci', v)}/>
      <Field id="gom-as-rat" label="Rationale" value={form('as').rationale ?? ''} onChange={v => setField('as', 'rationale', v)}/>
      {scopeFields('as')}
    </div>
    <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('as'); void save('as', 'assignments', gomPath('assignments'), {activity: f.activity ?? 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP',
      roleId: f.roleId ?? '', raci: f.raci ?? 'A', rationale: f.rationale ?? '', ...scopeBody('as')}); }}>Record assignment</button>{res('as')}
  </details>;
  const roleOptions = roles.filter(r => r.status === 'ACTIVE').map(r => [r.roleId as string, `${roleName(r)} · ${scopeLabel(r.scopeKey, registeredName)}`] as [string, string]);
  const forumForm = <details className="tpr-form"><summary>Register a governance forum</summary>
    <p className="pulse-fine">An illustrative forum record. It does not establish that a committee is formally constituted or holds decision authority.</p>
    <div className="reg-grid">
      <Field id="gom-fm-name" label="Forum name" value={form('fm').name ?? ''} onChange={v => setField('fm', 'name', v)}/>
      <Field id="gom-fm-purpose" label="Declared purpose" area value={form('fm').purpose ?? ''} onChange={v => setField('fm', 'purpose', v)}/>
      <Select id="gom-fm-chair" label="Chair or coordinator role" value={form('fm').chairRoleId ?? ''} blank="Choose a role…" options={roleOptions} onChange={v => setField('fm', 'chairRoleId', v)}/>
      <fieldset className="gom-checks"><legend>Participant roles (declared)</legend>{roleOptions.map(([v, l]) => { const set = new Set((form('fm').participants ?? '').split(',').filter(Boolean)); return <label key={v} className="tpr-check" htmlFor={`gom-fm-p-${v}`}><input id={`gom-fm-p-${v}`} type="checkbox" checked={set.has(v)} onChange={e => { if (e.target.checked) set.add(v); else set.delete(v); setField('fm', 'participants', [...set].join(',')); }}/> {l}</label>; })}{roleOptions.length === 0 && <p className="cc-empty">Record roles first.</p>}</fieldset>
      <Field id="gom-fm-resp" label="Forum responsibilities (one per line)" area value={form('fm').responsibilities ?? ''} onChange={v => setField('fm', 'responsibilities', v)}/>
      <Select id="gom-fm-cad" label="Meeting cadence" value={form('fm').cadence ?? 'QUARTERLY'} options={entries(CADENCE_LABELS)} onChange={v => setField('fm', 'cadence', v)}/>
      <Field id="gom-fm-esc" label="Escalation route (text)" value={form('fm').escalationRoute ?? ''} onChange={v => setField('fm', 'escalationRoute', v)}/>
      <Field id="gom-fm-charter" label="Charter or policy reference (text, not a link)" value={form('fm').charterReference ?? ''} onChange={v => setField('fm', 'charterReference', v)}/>
      {scopeFields('fm')}
    </div>
    <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('fm'); void save('fm', 'forums', gomPath('forums'), {name: f.name ?? '', purpose: f.purpose ?? '', chairRoleId: f.chairRoleId ?? '',
      participantRoleIds: (f.participants ?? '').split(',').filter(Boolean), responsibilities: lines(f.responsibilities), cadence: f.cadence ?? 'QUARTERLY', escalationRoute: opt(f.escalationRoute),
      charterReference: opt(f.charterReference), ...scopeBody('fm')}, undefined, () => resetForm('fm')); }}>Register forum</button>{res('fm')}
  </details>;
  const forumOptions = forums.filter(f => f.status === 'ACTIVE').map(f => [f.forumId as string, `${f.name} · ${scopeLabel(f.scopeKey, registeredName)}`] as [string, string]);
  const scheduleForm = <details className="tpr-form"><summary>Record a review cadence</summary>
    <p className="pulse-fine">{CALENDAR_NOTE}</p>
    <div className="reg-grid">
      <Select id="gom-sc-forum" label="Forum" value={form('sc').forumId ?? ''} blank="Choose a forum…" options={forumOptions} onChange={v => setField('sc', 'forumId', v)}/>
      <Field id="gom-sc-topic" label="Review topic" value={form('sc').topic ?? ''} onChange={v => setField('sc', 'topic', v)}/>
      <Select id="gom-sc-cad" label="Cadence" value={form('sc').cadence ?? 'QUARTERLY'} options={entries(CADENCE_LABELS)} onChange={v => setField('sc', 'cadence', v)}/>
      <Field id="gom-sc-next" label="Next review date (optional)" type="date" value={form('sc').nextReviewDate ?? ''} onChange={v => setField('sc', 'nextReviewDate', v)}/>
      <Field id="gom-sc-coord" label="Declared review coordinator" value={form('sc').declaredCoordinator ?? ''} onChange={v => setField('sc', 'declaredCoordinator', v)}/>
      {scopeFields('sc')}
    </div>
    <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('sc'); void save('sc', 'schedules', gomPath('schedules'), {forumId: f.forumId ?? '', topic: f.topic ?? '', cadence: f.cadence ?? 'QUARTERLY',
      nextReviewDate: opt(f.nextReviewDate), declaredCoordinator: f.declaredCoordinator ?? '', ...scopeBody('sc')}, undefined, () => resetForm('sc')); }}>Record schedule</button>{res('sc')}
  </details>;
  const sessionForm = <details className="tpr-form"><summary>Schedule an oversight session</summary>
    <p className="pulse-fine">A session takes the forum’s scope. Participants and the chair are declared names; nothing is sent to anyone.</p>
    <div className="reg-grid">
      <Select id="gom-ss-forum" label="Forum" value={form('ss').forumId ?? ''} blank="Choose a forum…" options={forumOptions} onChange={v => setField('ss', 'forumId', v)}/>
      <Select id="gom-ss-sched" label="Schedule cycle (optional)" value={form('ss').scheduleId ?? ''} blank="No schedule" options={(lists.schedules ?? []).filter(s => s.status === 'ACTIVE' && s.forumId === form('ss').forumId).map(s => [s.scheduleId as string, `${s.topic}${s.nextReviewDate ? ' — cycle ' + s.nextReviewDate : ''}`])} onChange={v => setField('ss', 'scheduleId', v)}/>
      <Field id="gom-ss-title" label="Session title" value={form('ss').title ?? ''} onChange={v => setField('ss', 'title', v)}/>
      <Field id="gom-ss-date" label="Scheduled date" type="date" value={form('ss').scheduledDate ?? ''} onChange={v => setField('ss', 'scheduledDate', v)}/>
      <Field id="gom-ss-chair" label="Declared chair" value={form('ss').declaredChair ?? ''} onChange={v => setField('ss', 'declaredChair', v)}/>
      <Field id="gom-ss-part" label="Declared participants (one per line)" area value={form('ss').participantNames ?? ''} onChange={v => setField('ss', 'participantNames', v)}/>
      <Field id="gom-ss-agenda" label="Agenda topics (one per line)" area value={form('ss').agendaTopics ?? ''} onChange={v => setField('ss', 'agendaTopics', v)}/>
    </div>
    <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('ss'); void save('ss', 'sessions', gomPath('sessions'), {forumId: f.forumId ?? '', ...(f.scheduleId ? {scheduleId: f.scheduleId} : {}),
      title: f.title ?? '', scheduledDate: f.scheduledDate ?? '', declaredChair: f.declaredChair ?? '', participantNames: lines(f.participantNames), agendaTopics: lines(f.agendaTopics)}, undefined, () => resetForm('ss')); }}>Schedule session</button>{res('ss')}
  </details>;
  const escForm = <details className="tpr-form" onToggle={e => { if ((e.target as HTMLDetailsElement).open && !cands) void loadCands(null); }}><summary>Open a governance escalation</summary>
    <p className="pulse-fine">{ESCALATION_NOTE}</p>
    <div className="reg-grid">
      <Select id="gom-es-type" label="Concern type" value={form('es').concernType ?? 'UNASSIGNED_ACCOUNTABILITY'} options={entries(CONCERN_LABELS)} onChange={v => setField('es', 'concernType', v)}/>
      {ACCOUNTABILITY_CONCERNS.includes(form('es').concernType ?? 'UNASSIGNED_ACCOUNTABILITY')
        ? <Select id="gom-es-act" label="Governance activity" value={form('es').activity ?? 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP'} options={entries(ACTIVITY_LABELS)} onChange={v => setField('es', 'activity', v)}/>
        : <>{referencePicker('es')}</>}
      <Field id="gom-es-concern" label="Recorded concern" area value={form('es').concern ?? ''} onChange={v => setField('es', 'concern', v)}/>
      <Select id="gom-es-pri" label="Priority (declared)" value={form('es').priority ?? 'MEDIUM'} options={entries(PRIORITY_LABELS)} onChange={v => setField('es', 'priority', v)}/>
      <Field id="gom-es-prat" label="Priority rationale" value={form('es').priorityRationale ?? ''} onChange={v => setField('es', 'priorityRationale', v)}/>
      <Field id="gom-es-owner" label="Declared escalation owner" value={form('es').declaredOwner ?? ''} onChange={v => setField('es', 'declaredOwner', v)}/>
      <Field id="gom-es-target" label="Target review date (optional)" type="date" value={form('es').targetReviewDate ?? ''} onChange={v => setField('es', 'targetReviewDate', v)}/>
      <Select id="gom-es-session" label="Originating session (optional)" value={form('es').sessionId ?? ''} blank="None" options={(lists.sessions ?? []).map(s => [s.sessionId as string, `${s.title} (${s.scheduledDate})`])} onChange={v => setField('es', 'sessionId', v)}/>
      {scopeFields('es')}
    </div>
    <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('es'); const type = f.concernType ?? 'UNASSIGNED_ACCOUNTABILITY'; const acc = ACCOUNTABILITY_CONCERNS.includes(type);
      void save('es', 'escalations', gomPath('escalations'), {concernType: type, ...(acc ? {activity: f.activity ?? 'AI_SYSTEM_REGISTRATION_AND_OWNERSHIP'} : {sourceType: f.sourceType ?? 'AI_SYSTEM', sourceId: f.sourceId ?? ''}),
        concern: f.concern ?? '', priority: f.priority ?? 'MEDIUM', priorityRationale: f.priorityRationale ?? '', declaredOwner: f.declaredOwner ?? '', targetReviewDate: opt(f.targetReviewDate),
        ...(f.sessionId ? {sessionId: f.sessionId} : {}), ...scopeBody('es')}, undefined, () => resetForm('es')); }}>Open escalation</button>{res('es')}
  </details>;
  function referencePicker(name: string) {
    const type = form(name).sourceType ?? 'AI_SYSTEM';
    const items = cands?.data?.candidates[type] ?? [];
    return <>
      <Select id={`${name}-rtype`} label="Referenced record type" value={type} options={entries(REFERENCE_TYPE_LABELS)} onChange={v => { setField(name, 'sourceType', v); setField(name, 'sourceId', ''); }}/>
      <Select id={`${name}-rid`} label="Referenced record (read-only)" value={form(name).sourceId ?? ''} blank={cands?.phase === 'loading' ? 'Loading records…' : items.length ? 'Choose a record…' : 'No records of this type'} options={items.map(c => [c.sourceId, `${c.label} — ${c.sourceId}${c.state ? ' · ' + c.state : ''}`])} onChange={v => setField(name, 'sourceId', v)}/>
      {cands?.phase === 'error' && <p className="cc-info-strip pulse-warn">⚠ {cands.message}</p>}
    </>;
  }
  const actionForm = <details className="tpr-form" onToggle={e => { if ((e.target as HTMLDetailsElement).open && !cands) void loadCands(null); }}><summary>Record a governance follow-up action</summary>
    <p className="pulse-fine">A follow-up action is tracked here only. Linking a QW24 incident action never updates or completes it.</p>
    <div className="reg-grid">
      <Select id="gom-ac-kind" label="Action source" value={form('ac').sourceKind ?? 'ESCALATION'} options={entries(ACTION_SOURCE_LABELS)} onChange={v => { setField('ac', 'sourceKind', v); setField('ac', 'sourceId', ''); }}/>
      <Select id="gom-ac-src" label="Source record" value={form('ac').sourceId ?? ''} blank="Choose…" options={(form('ac').sourceKind ?? 'ESCALATION') === 'SESSION'
        ? (lists.sessions ?? []).map(s => [s.sessionId as string, `${s.title} (${labelOf(SESSION_STATUS_LABELS, s.status)})`]) : (lists.escalations ?? []).map(s => [s.escalationId as string, `${labelOf(CONCERN_LABELS, s.concernType)} — ${s.concern.slice(0, 60)}`])} onChange={v => setField('ac', 'sourceId', v)}/>
      <Field id="gom-ac-desc" label="Description" area value={form('ac').description ?? ''} onChange={v => setField('ac', 'description', v)}/>
      <Field id="gom-ac-owner" label="Declared owner" value={form('ac').declaredOwner ?? ''} onChange={v => setField('ac', 'declaredOwner', v)}/>
      <Field id="gom-ac-due" label="Due date (optional)" type="date" value={form('ac').dueDate ?? ''} onChange={v => setField('ac', 'dueDate', v)}/>
      {referencePicker('acref')}
    </div>
    <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('ac'); void save('ac', 'actions', gomPath('actions'), {sourceKind: f.sourceKind ?? 'ESCALATION', sourceId: f.sourceId ?? '',
      description: f.description ?? '', declaredOwner: f.declaredOwner ?? '', dueDate: opt(f.dueDate), references: form('acref').sourceId ? [{sourceType: form('acref').sourceType ?? 'AI_SYSTEM', sourceId: form('acref').sourceId}] : []}, undefined, () => { resetForm('ac'); resetForm('acref'); }); }}>Record action</button>{res('ac')}
  </details>;

  // ---- detail panel --------------------------------------------------------------------------------------------
  const d = detail?.data ?? null;
  const rec = d?.record ?? null;
  const col = selected?.collection ?? null;
  const editable = rec && col && !(['OUTCOME_RECORDED', 'CANCELLED_WITH_REASON', 'CLOSED_RECORDED', 'COMPLETED_RECORDED', 'WITHDRAWN'].includes(rec.status as string));
  function revise(name: string, changes: Record<string, unknown>, reason: string) {
    if (!rec || !col || !selected) return;
    void save(name, col, gomPath(col, selected.id), {changes, expectedRevision: rec.currentRevision, changeReason: reason}, 'PATCH', () => resetForm(name));
  }
  const reviseFields: Record<Collection, Array<[string, string, 'text' | 'date' | 'area' | 'list' | 'roles']>> = {
    roles: [['declaredAssignee', 'Declared assignee', 'text'], ['reportingLine', 'Reporting line', 'text'], ['responsibilities', 'Responsibilities (one per line)', 'list']],
    assignments: [], forums: [['participantRoleIds', 'Participant roles', 'roles'], ['purpose', 'Purpose', 'area']],
    schedules: [['nextReviewDate', 'Next review date', 'date'], ['declaredCoordinator', 'Declared coordinator', 'text']],
    sessions: [['actualDate', 'Recorded session date', 'date'], ['discussionSummary', 'Discussion summary (structured minutes)', 'area'], ['participantNames', 'Declared participants (one per line)', 'list'], ['cancellationReason', 'Cancellation reason', 'text']],
    escalations: [['declaredOwner', 'Declared owner', 'text'], ['targetReviewDate', 'Target review date', 'date'], ['referredTo', 'Referred to (declared)', 'text'], ['response', 'Recorded response', 'area'], ['dispositionRationale', 'Disposition rationale', 'area']],
    actions: [['declaredOwner', 'Declared owner', 'text'], ['dueDate', 'Due date', 'date'], ['statusReason', 'Status reason', 'text'], ['completionRationale', 'Completion rationale', 'area']],
  };
  function reviseChanges(): Record<string, unknown> {
    if (!rec || !col) return {};
    const f = form('rev');
    const out: Record<string, unknown> = {};
    for (const [k, , kind] of reviseFields[col]) {
      if (!(k in f)) continue;
      if (kind === 'list') out[k] = lines(f[k]);
      else if (kind === 'roles') out[k] = f[k].split(',').filter(Boolean);
      else out[k] = opt(f[k]);
    }
    if (f.status) out.status = f.status;
    if (f.raci) out.raci = f.raci;
    return out;
  }
  const statusChoices: Array<[string, string]> = !rec || !col ? [] : col === 'roles' || col === 'forums' || col === 'schedules'
    ? entries(RECORD_STATUS_LABELS).filter(([v]) => v !== rec.status) : col === 'assignments' ? [['WITHDRAWN', 'Withdraw (history preserved)']]
      : (d?.allowedTransitions ?? []).map(t => [t, transitionWording(t, col === 'sessions' ? SESSION_STATUS_LABELS : col === 'escalations' ? ESCALATION_STATUS_LABELS : ACTION_STATUS_LABELS)]);
  const detailPanel = selected && <section className="chg-card tpr-wide gom-detail" aria-labelledby="gom-detail-title">
    {detail?.phase === 'loading' && <p className="pulse-fine" role="status">Loading the record…</p>}
    {detail?.phase === 'error' && <><div className="cc-info-strip pulse-warn" role="alert">⚠ {detail.message}</div><button className="cc-btn subtle" onClick={closeDetail}>Close</button></>}
    {d && rec && col && <>
      <div className="gom-detail-head"><h4 id="gom-detail-title" tabIndex={-1}>{labelOf(Object.fromEntries(COLLECTION_NAMES.map(n => [n, COLLECTIONS[n].label])), col)} — {String(rec.title ?? rec.name ?? rec.topic ?? rec.concern ?? rec.description ?? (rec.activity ? labelOf(ACTIVITY_LABELS, rec.activity) : selected.id)).slice(0, 90)}</h4>
        <button className="cc-btn subtle" onClick={closeDetail}>Close record</button></div>
      <dl className="pulse-facts dm-facts tpr-facts" aria-label="Record">
        <div><dt>Identifier</dt><dd><code>{selected.id}</code> <small>revision {rec.currentRevision}</small></dd></div>
        <div><dt>Status</dt><dd>{labelOf(COLLECTIONS[col].statuses, rec.status)}{d.dueState && <> · <Tone tone={dueTone(d.dueState)}>{labelOf(DUE_STATE_LABELS, d.dueState)}</Tone></>}</dd></div>
        <div><dt>Scope</dt><dd>{scopeLabel(rec.scopeKey, registeredName)}{rec.scopeSystemId && <> <button className="cc-btn text" onClick={() => onOpenRegistered(rec.scopeSystemId as string)}>Open AI system record</button></>}</dd></div>
        <div><dt>Recorded by</dt><dd>{rec.declaredActor} <small>declared, identity unverified</small></dd></div>
        {col === 'roles' && <><div><dt>Category</dt><dd>{labelOf(ROLE_CATEGORY_LABELS, rec.category)}{rec.customCategoryLabel ? ` — ${rec.customCategoryLabel}` : ''}</dd></div>
          <div><dt>Declared assignee</dt><dd>{rec.declaredAssignee ?? 'Not declared'} <small>DECLARED / IDENTITY_UNVERIFIED</small></dd></div>
          <div><dt>Responsibilities</dt><dd>{(rec.responsibilities as string[]).join(' · ')}</dd></div><div><dt>Effective</dt><dd>{rec.effectiveDate}</dd></div></>}
        {col === 'assignments' && <><div><dt>Activity</dt><dd>{labelOf(ACTIVITY_LABELS, rec.activity)}</dd></div><div><dt>Responsibility</dt><dd>{labelOf(RACI_LABELS, rec.raci)} <small>grants no permission</small></dd></div>
          <div><dt>Role</dt><dd>{d.role ? `${d.role.title}${d.role.declaredAssignee ? ' — ' + d.role.declaredAssignee : ''}` : rec.roleId}</dd></div><div><dt>Rationale</dt><dd>{rec.rationale}</dd></div></>}
        {col === 'forums' && <><div><dt>Purpose</dt><dd>{rec.purpose}</dd></div><div><dt>Chair</dt><dd>{roleName(roleById.get(rec.chairRoleId))}</dd></div>
          <div><dt>Participants</dt><dd>{(rec.participantRoleIds as string[]).map(id => roleName(roleById.get(id))).join('; ') || 'None declared'}</dd></div>
          <div><dt>Cadence</dt><dd>{labelOf(CADENCE_LABELS, rec.cadence)}</dd></div><div><dt>Constitution</dt><dd>Not verified — illustrative record</dd></div></>}
        {col === 'schedules' && <><div><dt>Forum</dt><dd>{forumById.get(rec.forumId)?.name ?? rec.forumId}</dd></div><div><dt>Next review</dt><dd>{rec.nextReviewDate ?? 'Not scheduled'}</dd></div>
          <div><dt>Coordinator</dt><dd>{rec.declaredCoordinator} <small>declared</small></dd></div></>}
        {col === 'sessions' && <><div><dt>Forum</dt><dd>{forumById.get(rec.forumId)?.name ?? rec.forumId}</dd></div><div><dt>Dates</dt><dd>scheduled {rec.scheduledDate}{rec.actualDate ? ` · held ${rec.actualDate} (recorded)` : ''}</dd></div>
          <div><dt>Chair · participants</dt><dd>{rec.declaredChair}{(rec.participantNames as string[]).length ? ' · ' + (rec.participantNames as string[]).join(', ') : ''} <small>declared names</small></dd></div>
          <div><dt>Agenda</dt><dd>{(rec.agendaTopics as string[]).join(' · ')}</dd></div>{rec.discussionSummary && <div><dt>Minutes</dt><dd>{rec.discussionSummary}</dd></div>}</>}
        {col === 'escalations' && <><div><dt>Concern</dt><dd>{labelOf(CONCERN_LABELS, rec.concernType)}{rec.activity ? ` — ${labelOf(ACTIVITY_LABELS, rec.activity)}` : ''}<small>{rec.concern}</small></dd></div>
          <div><dt>Priority</dt><dd>{labelOf(PRIORITY_LABELS, rec.priority)} <small>{rec.priorityRationale}</small></dd></div><div><dt>Owner · target</dt><dd>{rec.declaredOwner} · {rec.targetReviewDate ?? 'no target date'}</dd></div>
          {rec.referredTo && <div><dt>Referred to</dt><dd>{rec.referredTo}</dd></div>}{rec.response && <div><dt>Response</dt><dd>{rec.response}</dd></div>}{rec.dispositionRationale && <div><dt>Disposition</dt><dd>{rec.dispositionRationale}</dd></div>}</>}
        {col === 'actions' && <><div><dt>Source</dt><dd>{labelOf(ACTION_SOURCE_LABELS, rec.sourceKind)} <code>{rec.sourceId}</code></dd></div><div><dt>Owner · due</dt><dd>{rec.declaredOwner} · {rec.dueDate ?? 'no due date'}</dd></div>
          <div><dt>Description</dt><dd>{rec.description}</dd></div>{rec.statusReason && <div><dt>Status reason</dt><dd>{rec.statusReason}</dd></div>}
          {rec.status === 'COMPLETED_RECORDED' && <div><dt>Completion</dt><dd>{rec.completionRationale} <small>recorded, not validated</small></dd></div>}</>}
      </dl>
      {col === 'escalations' && <p className="pulse-fine">{ESCALATION_NOTE}</p>}
      {d.outcomes && <><h5>Recorded outcomes</h5><p className="pulse-fine">{OUTCOME_NOTE}</p>
        {d.outcomes.length === 0 ? <p className="cc-empty">No outcome is recorded.</p> : <ul className="gom-list">{d.outcomes.map(o => <li key={o.outcomeId}><b>{labelOf(OUTCOME_TYPE_LABELS, o.outcomeType)}</b>{o.superseded && ' (superseded)'} — {o.rationale}
          <small> Declared decision owner {o.declaredDecisionOwner} (unverified) · not an approval · authorization effect none · <code>{o.outcomeId}</code></small></li>)}</ul>}</>}
      <h5>Referenced governance records</h5>
      {d.references.length === 0 ? <p className="cc-empty">No records are referenced.</p> : <ScrollRegion label="Referenced records"><table className="dm-table tpr-table">
        <thead><tr><th scope="col">Record</th><th scope="col">Why</th><th scope="col">At link</th><th scope="col">Now</th></tr></thead>
        <tbody>{d.references.map(r => <tr key={r.referenceId}><td>{labelOf(REFERENCE_TYPE_LABELS, r.sourceType)}<small>{r.sourceLabelAtLink}</small><code>{r.sourceId}</code>
          {r.sourceSystemId && <button className="cc-btn text" onClick={() => onOpenRegistered(r.sourceSystemId as string)}>Open source system</button>}</td>
          <td>{r.reason}{r.agendaTopic && <small>agenda: {r.agendaTopic}</small>}</td><td><small>{r.sourceRevisionAtLink.length === 64 ? r.sourceRevisionAtLink.slice(0, 12) + '…' : r.sourceRevisionAtLink}{r.sourceStateAtLink ? ' · ' + r.sourceStateAtLink : ''}</small></td>
          <td>{labelOf(REFERENCE_STATE_LABELS, r.liveState)}{r.changedSinceLink && <small>changed since linked</small>}<small>source unchanged by this record</small></td></tr>)}</tbody></table></ScrollRegion>}
      {col === 'sessions' && editable && <details className="tpr-form" onToggle={e => { if ((e.target as HTMLDetailsElement).open) void loadCands(rec.scopeSystemId as string | null); }}><summary>Add an agenda item linked to a governance record</summary>
        <div className="reg-grid">{referencePicker('ref')}
          <Field id="gom-ref-topic" label="Agenda topic (optional)" value={form('ref').agendaTopic ?? ''} onChange={v => setField('ref', 'agendaTopic', v)}/>
          <Field id="gom-ref-reason" label="Why this record is on the agenda" value={form('ref').reason ?? ''} onChange={v => setField('ref', 'reason', v)}/></div>
        <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('ref'); void save('ref', 'sessions', gomPath('sessions', selected.id, 'references'), {sourceType: f.sourceType ?? 'AI_SYSTEM', sourceId: f.sourceId ?? '',
          agendaTopic: opt(f.agendaTopic), reason: f.reason ?? ''}, undefined, () => resetForm('ref')); }}>Add reference</button>{res('ref')}
      </details>}
      {col === 'sessions' && rec.status === 'IN_PROGRESS' && <details className="tpr-form"><summary>Record a non-authorizing outcome</summary>
        <p className="pulse-fine">{OUTCOME_NOTE}</p>
        <div className="reg-grid">
          <Select id="gom-oc-type" label="Outcome type" value={form('oc').outcomeType ?? 'RECOMMENDATION_RECORDED'} options={entries(OUTCOME_TYPE_LABELS)} onChange={v => setField('oc', 'outcomeType', v)}/>
          <Select id="gom-oc-subj" label="Subject (optional)" value={form('oc').subjectReferenceId ?? ''} blank="The session as a whole" options={d.references.map(r => [r.referenceId, `${labelOf(REFERENCE_TYPE_LABELS, r.sourceType)} — ${r.sourceLabelAtLink}`])} onChange={v => setField('oc', 'subjectReferenceId', v)}/>
          <Field id="gom-oc-rat" label="Rationale" area value={form('oc').rationale ?? ''} onChange={v => setField('oc', 'rationale', v)}/>
          <Field id="gom-oc-owner" label="Declared decision owner" value={form('oc').declaredDecisionOwner ?? ''} onChange={v => setField('oc', 'declaredDecisionOwner', v)}/>
          <Field id="gom-oc-sup" label="Supporting reference (text, optional)" value={form('oc').supportingReference ?? ''} onChange={v => setField('oc', 'supportingReference', v)}/>
          <Select id="gom-oc-supersede" label="Supersedes an earlier outcome (optional)" value={form('oc').supersedesOutcomeId ?? ''} blank="No" options={(d.outcomes ?? []).filter(o => !o.superseded).map(o => [o.outcomeId, `${labelOf(OUTCOME_TYPE_LABELS, o.outcomeType)} — ${o.outcomeId}`])} onChange={v => setField('oc', 'supersedesOutcomeId', v)}/>
          {form('oc').supersedesOutcomeId && <Field id="gom-oc-why" label="Reason for the correction" value={form('oc').changeReason ?? ''} onChange={v => setField('oc', 'changeReason', v)}/>}
        </div>
        <button className="cc-btn" disabled={busy !== null} onClick={() => { const f = form('oc'); void save('oc', 'sessions', gomPath('sessions', selected.id, 'outcomes'), {outcomeType: f.outcomeType ?? 'RECOMMENDATION_RECORDED',
          ...(f.subjectReferenceId ? {subjectReferenceId: f.subjectReferenceId} : {}), rationale: f.rationale ?? '', declaredDecisionOwner: f.declaredDecisionOwner ?? '', supportingReference: opt(f.supportingReference),
          ...(f.supersedesOutcomeId ? {supersedesOutcomeId: f.supersedesOutcomeId, changeReason: f.changeReason ?? ''} : {})}, undefined, () => resetForm('oc')); }}>Record outcome</button>{res('oc')}
      </details>}
      {editable && <details className="tpr-form"><summary>Revise this record</summary>
        <p className="pulse-fine">A revision appends to the history; earlier revisions stay readable. Leave fields untouched to keep their current values.</p>
        <div className="reg-grid">
          {col === 'assignments' && <Select id="gom-rev-raci" label="Responsibility" value={form('rev').raci ?? ''} blank="Keep current" options={entries(RACI_LABELS).filter(([v]) => v !== rec.raci)} onChange={v => setField('rev', 'raci', v)}/>}
          {reviseFields[col].map(([k, l, kind]) => kind === 'roles'
            ? <fieldset key={k} className="gom-checks"><legend>{l}</legend>{roleOptions.map(([v, rl]) => { const cur = form('rev')[k] ?? (rec[k] as string[]).join(','); const set = new Set(cur.split(',').filter(Boolean));
              return <label key={v} className="tpr-check" htmlFor={`gom-rev-${k}-${v}`}><input id={`gom-rev-${k}-${v}`} type="checkbox" checked={set.has(v)} onChange={e => { if (e.target.checked) set.add(v); else set.delete(v); setField('rev', k, [...set].join(',')); }}/> {rl}</label>; })}</fieldset>
            : <Field key={k} id={`gom-rev-${k}`} label={l} type={kind === 'date' ? 'date' : 'text'} area={kind === 'area' || kind === 'list'} value={form('rev')[k] ?? (kind === 'list' ? ((rec[k] as string[] | null) ?? []).join('\n') : (rec[k] as string | null) ?? '')} onChange={v => setField('rev', k, v)}/>)}
          {statusChoices.length > 0 && <Select id="gom-rev-status" label="Status change (optional)" value={form('rev').status ?? ''} blank="Keep current status" options={statusChoices} onChange={v => setField('rev', 'status', v)}/>}
          <Field id="gom-rev-reason" label="Reason for the change" value={form('rev').changeReason ?? ''} onChange={v => setField('rev', 'changeReason', v)}/>
        </div>
        <button className="cc-btn" disabled={busy !== null} onClick={() => revise('rev', reviseChanges(), form('rev').changeReason ?? '')}>Record revision</button>{res('rev')}
      </details>}
      {!editable && <p className="cc-info-strip">This record is in a terminal state and kept read-only. Its history remains available.</p>}
      {d.actions && d.actions.length > 0 && <><h5>Follow-up actions from this record</h5><ul className="gom-list">{d.actions.map(a => <li key={a.actionId as string}>{a.description} — {labelOf(ACTION_STATUS_LABELS, a.status)} · {a.declaredOwner} · {a.dueDate ?? 'no due date'} <code>{a.actionId}</code></li>)}</ul></>}
      <h5>Revision history</h5>
      <ScrollRegion label="Revision history"><table className="dm-table tpr-table"><thead><tr><th scope="col">Revision</th><th scope="col">Event</th><th scope="col">Status</th><th scope="col">Reason</th><th scope="col">Recorded</th></tr></thead>
        <tbody>{d.history.map(h => <tr key={h.revision}><td>r{h.revision}</td><td>{h.eventType}</td><td>{labelOf(COLLECTIONS[col].statuses, h.status)}</td><td>{h.changeReason ?? '—'}</td><td>{stamp(h.recordedAt)}<small>{h.declaredActor} (unverified)</small></td></tr>)}</tbody></table></ScrollRegion>
    </>}
  </section>;

  // ---- sections ------------------------------------------------------------------------------------------------
  const list = (c: Collection) => lists[c] ?? [];
  const m = ov?.metrics;
  const metricRow = (k: string, label: string) => m && m[k] ? <div key={k}><dt>{label}</dt><dd>{metricText(m[k])}<small>{m[k].population}{m[k].note ? ' ' + m[k].note : ''}</small></dd></div> : null;
  const matrixTable = (scopeKey: string) => <ScrollRegion label={`Responsibility matrix — ${scopeLabel(scopeKey, registeredName)}`}><table className="dm-table tpr-table gom-matrix">
    <thead><tr><th scope="col">Governance activity</th><th scope="col">Accountable</th><th scope="col">Responsible</th><th scope="col">Consulted</th><th scope="col">Informed</th><th scope="col">State</th></tr></thead>
    <tbody>{cells.filter(c => c.scopeKey === scopeKey).map((c: MatrixCell) => <tr key={c.activity}><th scope="row">{labelOf(ACTIVITY_LABELS, c.activity)}</th>
      <td>{names(c.accountable) || '—'}</td><td>{names(c.responsible) || '—'}</td><td>{names(c.consulted) || '—'}</td><td>{names(c.informed) || '—'}</td>
      <td><Tone tone={accountabilityTone(c.state)}>{labelOf(ACCOUNTABILITY_STATE_LABELS, c.state)}</Tone></td></tr>)}</tbody></table></ScrollRegion>;
  const recordTable = (c: Collection, cols: Array<[string, (r: GomRecord) => React.ReactNode]>, text: (r: GomRecord) => string) => list(c).length === 0
    ? <p className="cc-empty">No {COLLECTIONS[c].label} records yet.</p>
    : <ScrollRegion label={`${COLLECTIONS[c].label} records`}><table className="dm-table tpr-table"><thead><tr>{cols.map(([h]) => <th key={h} scope="col">{h}</th>)}<th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
      <tbody>{list(c).map(r => <tr key={r[COLLECTIONS[c].idKey] as string}>{cols.map(([h, f]) => <td key={h}>{f(r)}</td>)}<td>{recordButton(c, r, text(r))}</td></tr>)}</tbody></table></ScrollRegion>;

  return <div className="gom-root tpr-section">
    <p className="cc-info-strip">{BOUNDARY_NOTE}</p>
    <div className="gom-toolbar">
      <label htmlFor="gom-actor">Your declared name (unverified)<input id="gom-actor" value={actor} onChange={e => setActor(e.target.value)} placeholder="e.g. Synthetic Governance Analyst"/></label>
      <label htmlFor="gom-asof">As-of date (UTC; blank = today)<input id="gom-asof" type="date" value={asOf} onChange={e => setAsOf(e.target.value)}/></label>
      <button className="cc-btn subtle" onClick={() => { void refresh(); }}>Refresh</button>
    </div>
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="alert">⚠ {overview.message}</div>}
    {listError && <div className="cc-info-strip pulse-warn" role="alert">⚠ {listError}</div>}
    <div className="gom-tabs" role="tablist" aria-label="Governance operating model sections">
      {TABS.map(([id, label], i) => <button key={id} ref={el => { tabRefs.current[id] = el; }} id={`gom-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`gom-panel-${id}`} tabIndex={tab === id ? 0 : -1}
        className={'gom-tab' + (tab === id ? ' active' : '')} onKeyDown={e => onTabKey(e, i)} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    <div id={`gom-panel-${tab}`} role="tabpanel" aria-labelledby={`gom-tab-${tab}`} className="gom-panel">
      {overview.phase === 'loading' && <p className="pulse-fine" role="status">Loading the operating model…</p>}
      {tab === 'overview' && ov && m && <section className="chg-card tpr-wide" aria-labelledby="gom-ov-title"><h4 id="gom-ov-title">A. Operating model overview</h4>
        {ov.counts.roles === 0 && ov.counts.forums === 0 && <p className="cc-empty">The enterprise operating model is not configured yet: no roles, responsibilities or forums are recorded. Start in “B. Roles &amp; accountability”.</p>}
        <dl className="pulse-facts dm-facts tpr-facts" aria-label="Operating model summary">
          {metricRow('activeRoles', 'Active roles')}{metricRow('accountabilityAssigned', 'Activities with one accountable role')}{metricRow('accountabilityConflicts', 'Conflicting accountability')}
          {metricRow('activeForums', 'Active forums')}{metricRow('plannedSessions', 'Planned sessions')}{metricRow('openEscalations', 'Open escalations')}{metricRow('openActions', 'Open follow-up actions')}
        </dl>
        {gaps.length > 0 && <><h5>Accountability needing attention</h5><ul className="gom-list">{gaps.map(c => <li key={c.scopeKey + c.activity}><Tone tone={accountabilityTone(c.state)}>{labelOf(ACCOUNTABILITY_STATE_LABELS, c.state)}</Tone> — {labelOf(ACTIVITY_LABELS, c.activity)} · {scopeLabel(c.scopeKey, registeredName)}</li>)}</ul></>}
        <p className="pulse-fine">As of {ov.asOf} ({ov.asOfSource === 'REQUESTED' ? 'requested date' : 'today, UTC'}). {METRICS_NOTE}</p>
      </section>}
      {tab === 'accountability' && <section className="chg-card tpr-wide" aria-labelledby="gom-acc-title"><h4 id="gom-acc-title">B. Governance roles and accountability</h4>
        <p className="pulse-fine">{RACI_NOTE}</p>
        <h5>Role registry</h5>
        {recordTable('roles', [['Role', r => <>{r.title}<small>{labelOf(ROLE_CATEGORY_LABELS, r.category)}{r.customCategoryLabel ? ' — ' + r.customCategoryLabel : ''}</small></>], ['Declared assignee', r => <>{r.declaredAssignee ?? 'Not declared'}<small>identity unverified</small></>],
          ['Scope', r => scopeLabel(r.scopeKey, registeredName)], ['Status', r => <>{labelOf(RECORD_STATUS_LABELS, r.status)}<small>r{r.currentRevision}</small></>]], r => r.title)}
        {roleForm}
        <h5>Responsibility matrix (RACI)</h5>
        {(ov?.matrix.scopes ?? []).map(s => <div key={s.scopeKey}><h6>{scopeLabel(s.scopeKey, registeredName)}</h6>{matrixTable(s.scopeKey)}</div>)}
        <h5>Assignments</h5>
        {recordTable('assignments', [['Activity', r => labelOf(ACTIVITY_LABELS, r.activity)], ['Role', r => roleName(roleById.get(r.roleId))], ['R/A/C/I', r => labelOf(RACI_LABELS, r.raci)],
          ['Scope', r => scopeLabel(r.scopeKey, registeredName)], ['Status', r => <>{labelOf(ASSIGNMENT_STATUS_LABELS, r.status)}<small>r{r.currentRevision}</small></>]], r => `${r.raci} ${labelOf(ACTIVITY_LABELS, r.activity)}`)}
        {assignmentForm}
        <h5>Declared accountability compared with QW11 system ownership</h5>
        <p className="pulse-fine">The QW11 system owner is the authoritative system record and is never changed here. A difference is shown as a governance gap for people to resolve.</p>
        {(ov?.ownership ?? []).length === 0 ? <p className="cc-empty">No AI system has an operating-model role or assignment recorded yet, so there is nothing to compare. A registered system without any recorded role is not counted as matching its QW11 owner.</p> : <ScrollRegion label="Ownership comparison"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">AI system</th><th scope="col">QW11 owner (authoritative)</th><th scope="col">Declared accountable</th><th scope="col">Comparison</th></tr></thead>
          <tbody>{(ov?.ownership ?? []).map(o => <tr key={o.systemId}><td>{o.systemName}<code>{o.systemId}</code><button className="cc-btn text" onClick={() => onOpenRegistered(o.systemId)}>Open system record</button></td><td>{o.qw11Owner}</td>
            <td>{o.accountableAssignee ?? '—'}</td><td><Tone tone={o.gap ? 'warn' : 'ok'}>{labelOf(OWNERSHIP_STATE_LABELS, o.state)}</Tone><small>QW11 owner unchanged</small></td></tr>)}</tbody></table></ScrollRegion>}
      </section>}
      {tab === 'forums' && <section className="chg-card tpr-wide" aria-labelledby="gom-fm-title"><h4 id="gom-fm-title">C. Governance forums</h4>
        {recordTable('forums', [['Forum', r => <>{r.name}<small>{r.purpose}</small></>], ['Chair', r => roleName(roleById.get(r.chairRoleId))], ['Participants', r => `${(r.participantRoleIds as string[]).length} declared role(s)`],
          ['Cadence', r => labelOf(CADENCE_LABELS, r.cadence)], ['Status', r => <>{labelOf(RECORD_STATUS_LABELS, r.status)}<small>r{r.currentRevision}</small></>]], r => r.name)}
        {forumForm}
      </section>}
      {tab === 'calendar' && <section className="chg-card tpr-wide" aria-labelledby="gom-cal-title"><h4 id="gom-cal-title">D. Oversight calendar</h4>
        <p className="pulse-fine">{CALENDAR_NOTE}</p>
        {(ov?.schedules ?? []).length === 0 ? <p className="cc-empty">No review cadences are recorded.</p> : <ScrollRegion label="Oversight schedules"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">Review topic</th><th scope="col">Forum</th><th scope="col">Cadence</th><th scope="col">Next review</th><th scope="col">As of {ov?.asOf}</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
          <tbody>{(ov?.schedules ?? []).map(s => { const r = list('schedules').find(x => x.scheduleId === s.scheduleId); return <tr key={s.scheduleId}><td>{s.topic}<small>{scopeLabel(s.scopeKey, registeredName)}</small></td><td>{forumById.get(s.forumId)?.name ?? s.forumId}</td>
            <td>{labelOf(CADENCE_LABELS, s.cadence)}</td><td>{s.nextReviewDate ?? 'Not scheduled'}</td><td><Tone tone={dueTone(s.dueState)}>{labelOf(DUE_STATE_LABELS, s.dueState)}</Tone></td><td>{r && recordButton('schedules', r, s.topic)}</td></tr>; })}</tbody></table></ScrollRegion>}
        {scheduleForm}
      </section>}
      {tab === 'sessions' && <section className="chg-card tpr-wide" aria-labelledby="gom-sessions-title"><h4 id="gom-sessions-title">E. Governance sessions</h4>
        {recordTable('sessions', [['Session', r => <>{r.title}<small>{forumById.get(r.forumId)?.name ?? r.forumId}</small></>], ['Scheduled', r => r.scheduledDate], ['Chair', r => <>{r.declaredChair}<small>declared</small></>],
          ['Status', r => <>{labelOf(SESSION_STATUS_LABELS, r.status)}<small>r{r.currentRevision}</small></>]], r => r.title)}
        {sessionForm}
        <p className="pulse-fine">{OUTCOME_NOTE}</p>
      </section>}
      {tab === 'escalations' && <section className="chg-card tpr-wide" aria-labelledby="gom-es-title"><h4 id="gom-es-title">F. Escalations and actions</h4>
        <h5>Escalations</h5>
        {recordTable('escalations', [['Concern', r => <>{labelOf(CONCERN_LABELS, r.concernType)}<small>{r.concern}</small></>], ['Priority', r => labelOf(PRIORITY_LABELS, r.priority)], ['Owner · target', r => <>{r.declaredOwner}<small>{r.targetReviewDate ?? 'no target date'}</small></>],
          ['Status', r => <>{labelOf(ESCALATION_STATUS_LABELS, r.status)}<small>r{r.currentRevision}</small></>]], r => labelOf(CONCERN_LABELS, r.concernType))}
        {escForm}
        <h5>Follow-up actions</h5>
        {recordTable('actions', [['Action', r => <>{r.description}<small>{labelOf(ACTION_SOURCE_LABELS, r.sourceKind)} {r.sourceId}</small></>], ['Owner · due', r => <>{r.declaredOwner}<small>{r.dueDate ?? 'no due date'}</small></>],
          ['Status', r => <>{labelOf(ACTION_STATUS_LABELS, r.status)}<small>r{r.currentRevision}</small></>]], r => r.description)}
        {actionForm}
        <p className="pulse-fine">{ESCALATION_NOTE} QW24 incident response actions are separate records and are only ever referenced from here.</p>
      </section>}
      {tab === 'effectiveness' && ov && m && <section className="chg-card tpr-wide" aria-labelledby="gom-eff-title"><h4 id="gom-eff-title">G. Operating effectiveness (factual)</h4>
        <p className="pulse-fine">{METRICS_NOTE}</p>
        <dl className="pulse-facts dm-facts tpr-facts" aria-label="Operating metrics">
          {metricRow('activeRoles', 'Active roles')}{metricRow('accountabilityAssigned', 'Accountable recorded')}{metricRow('accountabilityMissing', 'No accountable recorded')}{metricRow('accountabilityConflicts', 'Conflicting accountable')}
          {metricRow('ownershipGaps', 'Ownership comparison gaps')}{metricRow('activeForums', 'Active forums')}{metricRow('overdueOversight', 'Overdue oversight reviews')}{metricRow('plannedSessions', 'Planned sessions')}
          {metricRow('sessionsWithOutcomes', 'Sessions with a recorded outcome')}{metricRow('openEscalations', 'Open escalations')}{metricRow('awaitingHumanReview', 'Awaiting human review')}{metricRow('openActions', 'Open follow-up actions')}
          {metricRow('overdueActions', 'Overdue follow-up actions')}
        </dl>
        <p className="pulse-fine">{m.noScoreComputed}</p>
        {ov.overdueActions.length > 0 && <><h5>Follow-up actions past their due date</h5><ul className="gom-list">{ov.overdueActions.map(a => <li key={a.actionId}>{a.description} — {a.declaredOwner}, due {a.dueDate} <code>{a.actionId}</code></li>)}</ul></>}
        {ov.escalationsPastTarget.length > 0 && <><h5>Escalations past their target review date</h5><ul className="gom-list">{ov.escalationsPastTarget.map(e => <li key={e.escalationId}>{labelOf(CONCERN_LABELS, e.concernType)} — target {e.targetReviewDate} <code>{e.escalationId}</code></li>)}</ul></>}
        <h5>Monitoring rules for this module</h5>
        <ul className="gom-list">{ov.ruleIds.map(id => <li key={id}><code>{id}</code> — {RULE_TEXT[id] ?? id}</li>)}</ul>
        <button className="cc-btn subtle" onClick={onOpenMonitoring}>Open Monitoring &amp; Alerts</button>
        <h5>Limitations</h5><ul className="gom-list">{ov.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </section>}
      {tab === 'traceability' && <section className="chg-card tpr-wide" aria-labelledby="gom-tr-title"><h4 id="gom-tr-title">H. Traceability and export</h4>
        <div className="tpr-actions">{(['json', 'csv'] as const).map(fmt => <button key={fmt} className="cc-btn" disabled={busy !== null} onClick={async () => {
          setBusy('export'); const r = await downloadGomExport(gomPath('export', undefined, undefined, {format: fmt, ...(asOf ? {asOf} : {})})); setBusy(null);
          if (!r.ok) { setExportInfo({ok: false, messages: [r.message]}); return; }
          const url = URL.createObjectURL(new Blob([r.bytes], {type: r.mediaType})); const a = document.createElement('a'); a.href = url; a.download = r.fileName; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
          setExportInfo({ok: true, text: `${r.fileName} — SHA-256 ${r.contentSha256}${r.digestChecked ? ' (checked against the received bytes)' : ' (header only; this browser could not compute the digest)'}`});
        }}>Export {fmt.toUpperCase()}</button>)}</div>
        {exportInfo && (exportInfo.ok ? <p className="pulse-fine" role="status">✓ {exportInfo.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">⚠ {exportInfo.messages[0]}</div>)}
        <h5>Immutable event history</h5>
        {history?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="alert">⚠ {history.message}</div>}
        {history?.data && (history.data.events.length === 0 ? <p className="cc-empty">No events are recorded yet.</p> : <ScrollRegion label="Operating-model events"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">#</th><th scope="col">Record</th><th scope="col">Event</th><th scope="col">Recorded</th></tr></thead>
          <tbody>{history.data.events.map(e => <tr key={e.seq}><td>{e.seq}</td><td>{labelOf(EVENT_KIND_LABELS, e.recordKind)}<code>{e.recordId}{e.recordRevision ? ' r' + e.recordRevision : ''}</code></td><td>{e.summary}</td>
            <td>{stamp(e.recordedAt)}<small>{e.declaredActor} (unverified)</small></td></tr>)}</tbody></table></ScrollRegion>)}
        {history?.data && <p className="pulse-fine">{history.data.events.length} of {history.data.total} events shown, most recent first.</p>}
      </section>}
    </div>
    {detailPanel}
  </div>;
}
