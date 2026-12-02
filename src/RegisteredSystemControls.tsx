import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {apiRequest} from './apiClient.mjs';
import {decisionLabel} from './assessmentHistoryClient.mjs';
import type {RegisteredSystem} from './registrationClient.d.mts';
import {
  APPLICABILITY_OPTIONS, applicabilityLabel, CATALOG_PATH, changeValueText, classifyCatalogOutcome, classifyMappingHistoryOutcome, classifyMappingListOutcome,
  classifySaveOutcome, contextStatusDetail, contextStatusLabel, FIELD_LABELS, IMPLEMENTATION_OPTIONS, implementationLabel, mappingCounts, mappingHistoryPath, mappingPath, mappingsPath,
  RATIONALE_LIMITS, REASON_LIMITS, REVIEW_REQUIRED, toCreateRequest, toUpdateRequest, validateMappingDraft,
} from './controlMappingClient.mjs';
import type {AssessmentContext, CatalogResponse, ControlMapping, MappingDraft, MappingHistoryResponse, MappingListResponse} from './controlMappingClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-13 — Governance Controls section of a locally registered AI system. Lists the system's
// control mappings with factual counts, lets the user map a catalog control (applicability,
// rationale, responsible owner, declared implementation status), update a mapping with a reason,
// and inspect its details and change history. Every value shown comes from validated server
// records. The assessment context of a save is the latest STORED assessment the server reported;
// the server re-checks it. Mapping never changes the risk decision, authorization, lifecycle or owner.

function newSubmissionKey(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const stamp = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
};
const EMPTY: MappingDraft = {controlId: '', applicability: 'UNDETERMINED', rationale: '', responsibleOwner: '', implementationStatus: 'NOT_EVALUATED', reason: ''};
const LABELS: Record<string, string> = {controlId: 'Control', ...FIELD_LABELS, reason: 'Change reason', serverDecided: 'Request', form: 'Request'};

type Mode = null | {kind: 'create'} | {kind: 'edit'; mappingId: string} | {kind: 'detail'; mappingId: string};
interface Props {
  record: RegisteredSystem;
  badge: (value: string) => ReactNode;
  /** Changes when the detail view sees a different latest stored assessment (reload context). */
  assessmentKey: string | null;
  /** Move to the Risk assessment section of the same detail view. */
  onOpenAssessment: () => void;
  /** QUICKWIN-14: Submitted evidence per mapping id (null while unknown). Association only — not effectiveness. */
  evidenceByMapping?: Map<string, number> | null;
}

export default function RegisteredSystemControls({record, badge, assessmentKey, onOpenAssessment, evidenceByMapping = null}: Props) {
  const systemId = record.id;
  const [catalog, setCatalog] = useState<{phase: 'loading' | 'ready' | 'error'; data: CatalogResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const [list, setList] = useState<{phase: 'loading' | 'ready' | 'error'; data: MappingListResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const [mode, setMode] = useState<Mode>(null);
  const [draft, setDraft] = useState<MappingDraft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{text: string; n: number} | null>(null);
  const [history, setHistory] = useState<{phase: 'loading' | 'ready' | 'error'; data: MappingHistoryResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const lock = useRef(false);
  const submissionKey = useRef(newSubmissionKey());
  const listRequest = useRef(0), historyRequest = useRef(0);
  const mounted = useRef(true);
  const formHeading = useRef<HTMLHeadingElement>(null), summaryRef = useRef<HTMLDivElement>(null), confirmRef = useRef<HTMLDivElement>(null), detailHeading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<string | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    let live = true;
    apiRequest<unknown>(CATALOG_PATH).then(outcome => {
      if (!live) return;
      const r = classifyCatalogOutcome(outcome);
      setCatalog(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
    return () => { live = false; };
  }, []);

  const loadList = useCallback(() => {
    const n = ++listRequest.current;
    return apiRequest<unknown>(mappingsPath(systemId)).then(outcome => {
      if (!mounted.current || n !== listRequest.current) return;
      const r = classifyMappingListOutcome(outcome, systemId);
      // A failed re-read never keeps showing earlier records as if they were current.
      setList(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  useEffect(() => { void loadList(); }, [loadList, assessmentKey]);

  /** Re-read one mapping with its history; state changes only when the (latest) response arrives. */
  const fetchHistory = useCallback((mappingId: string) => {
    const n = ++historyRequest.current;
    return apiRequest<unknown>(mappingHistoryPath(systemId, mappingId)).then(outcome => {
      if (!mounted.current || n !== historyRequest.current) return;
      const r = classifyMappingHistoryOutcome(outcome, systemId, mappingId);
      setHistory(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  const loadHistory = useCallback((mappingId: string) => {
    setHistory(h => ({phase: 'loading', data: h.data?.mapping.mappingId === mappingId ? h.data : null, message: ''}));
    return fetchHistory(mappingId);
  }, [fetchHistory]);

  // A newer stored assessment changes every mapping's derived context status: an open details view
  // re-reads its mapping so it never keeps showing a superseded status (e.g. "Current").
  const seenAssessmentKey = useRef(assessmentKey);
  useEffect(() => {
    if (seenAssessmentKey.current === assessmentKey) return;
    seenAssessmentKey.current = assessmentKey;
    if (mode?.kind === 'detail') void fetchHistory(mode.mappingId);
  }, [assessmentKey, mode, fetchHistory]);

  useEffect(() => { if (mode?.kind === 'create' || mode?.kind === 'edit') formHeading.current?.focus(); else if (mode?.kind === 'detail') detailHeading.current?.focus(); }, [mode]);
  useEffect(() => { if (confirmation) confirmRef.current?.focus(); }, [confirmation]);
  useEffect(() => {
    if (mode === null && returnFocus.current) { const id = returnFocus.current; returnFocus.current = null; requestAnimationFrame(() => document.getElementById(id)?.focus()); }
  }, [mode]);

  const data = list.data;
  const records = useMemo(() => data?.records ?? [], [data]);
  const controls = useMemo(() => catalog.data?.controls ?? [], [catalog.data]);
  const control = (id: string) => controls.find(c => c.controlId === id) ?? null;
  const catLabel = (id: string) => catalog.data?.categories.find(c => c.id === id)?.label ?? id;
  const counts = mappingCounts(records);
  const retired = (data?.system.lifecycleStage ?? record.lifecycleStage) === 'RETIRED';
  const latest = data?.latestAssessment ?? null;
  const contextReady = list.phase === 'ready' && latest !== null && latest.available;
  const unmapped = controls.filter(c => !records.some(m => m.controlId === c.controlId));
  const canWrite = !retired && contextReady && catalog.phase === 'ready' && mode === null;
  const editing = mode?.kind === 'edit' ? records.find(m => m.mappingId === mode.mappingId) ?? null : null;
  const btnId = (kind: string, m: ControlMapping) => `gc-${kind}-${m.mappingId}`;

  function edit(field: keyof MappingDraft, value: string) {
    setDraft(d => {
      const next = {...d, [field]: value};
      // Implementation status is recorded only for an Applicable control.
      if (field === 'applicability' && value !== 'APPLICABLE') next.implementationStatus = 'NOT_EVALUATED';
      return next;
    });
    submissionKey.current = newSubmissionKey(); // edited details are a new action, never a replay
    if (errors[field]) setErrors(e => { const n = {...e}; delete n[field]; return n; });
  }
  function openCreate() {
    returnFocus.current = 'gc-map-open';
    setConfirmation(null); setErrors({}); setFormError(''); setDraft(EMPTY);
    submissionKey.current = newSubmissionKey();
    setMode({kind: 'create'});
  }
  function openEdit(m: ControlMapping) {
    returnFocus.current = btnId('edit', m);
    setConfirmation(null); setErrors({}); setFormError('');
    setDraft({applicability: m.applicability, rationale: m.rationale ?? '', responsibleOwner: m.responsibleOwner ?? '', implementationStatus: m.implementationStatus, reason: ''});
    submissionKey.current = newSubmissionKey();
    setMode({kind: 'edit', mappingId: m.mappingId});
  }
  function openDetail(m: ControlMapping) {
    returnFocus.current = btnId('view', m);
    setConfirmation(null);
    setMode({kind: 'detail', mappingId: m.mappingId});
    void loadHistory(m.mappingId);
  }
  function close() { setMode(null); }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (lock.current || !mode || mode.kind === 'detail' || !latest) return;
    const isCreate = mode.kind === 'create';
    const found = validateMappingDraft(draft, {requireControl: isCreate, requireReason: !isCreate});
    setFormError('');
    if (Object.keys(found).length) { setErrors(found); requestAnimationFrame(() => summaryRef.current?.focus()); return; }
    if (!isCreate && !editing) return;
    lock.current = true; setBusy(true); setErrors({});
    const expected = latest.assessment?.eventId ?? null;
    try {
      const outcome = isCreate
        ? await apiRequest<unknown>(mappingsPath(systemId), toCreateRequest(draft, expected, submissionKey.current))
        : await apiRequest<unknown>(mappingPath(systemId, (editing as ControlMapping).mappingId), toUpdateRequest(draft, expected, (editing as ControlMapping).revision, submissionKey.current), {method: 'PATCH'});
      const r = classifySaveOutcome(outcome, systemId);
      if (!mounted.current) return;
      if (r.ok) {
        const c = control(r.mapping.controlId);
        const what = `${r.mapping.controlId}${c ? ` ${c.title}` : ''}`;
        returnFocus.current = null;
        setMode(null);
        setConfirmation(n => ({text: `${r.replayed ? 'Already saved' : isCreate ? 'Control mapped' : 'Mapping updated'}: ${what} — ${applicabilityLabel(r.mapping.applicability)} · ${implementationLabel(r.mapping.implementationStatus)} (revision ${r.mapping.revision}).`, n: (n?.n ?? 0) + 1}));
        void loadList();
        return;
      }
      setErrors(r.fieldErrors);
      if (r.reason === 'stale' || r.reason === 'context-changed' || r.reason === 'duplicate') {
        setFormError(`${r.message} The latest mappings and assessment context have been reloaded; review them before saving again.`);
        submissionKey.current = newSubmissionKey();
        void loadList();
      } else if (r.reason === 'invalid' || r.reason === 'network') { setFormError(r.message); void loadList(); }
      else setFormError(r.message);
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const contextText = (c: AssessmentContext | null) => c
    ? <>{badge(c.decision)} <span>{decisionLabel(c.decision)} · policy <code>{c.policyVersion}</code> · {stamp(c.recordedAt)} · <code className="ra-event">{c.eventId}</code></span></>
    : <span>Not Assessed <small>(no recorded assessment)</small></span>;

  const describedBy = (f: string) => [`gc-${f}-hint`, errors[f] ? `gc-${f}-error` : ''].filter(Boolean).join(' ');
  const fieldError = (f: string) => errors[f] ? <span id={`gc-${f}-error`} className="reg-error">{errors[f]}</span> : null;
  const groups = catalog.data?.categories.map(cat => ({cat, items: unmapped.filter(c => c.category === cat.id)})).filter(g => g.items.length) ?? [];
  const selected = draft.controlId ? control(draft.controlId) : null;

  const form = (mode?.kind === 'create' || (mode?.kind === 'edit' && editing)) && latest && <div className="chg-editor gc-editor" role="group" aria-labelledby="gc-form-title">
    <h4 id="gc-form-title" ref={formHeading} tabIndex={-1}>{mode?.kind === 'create' ? 'Map a governance control' : `Update mapping · ${editing?.controlId}`}</h4>
    <dl className="ra-context gc-form-context">
      <div><dt>AI system</dt><dd>{record.name} <code>{record.id}</code></dd></div>
      <div><dt>Assessment context</dt><dd>{contextText(latest.assessment)}</dd></div>
      {editing && <div><dt>Recorded context</dt><dd>{contextText(editing.assessmentContext)} {REVIEW_REQUIRED.includes(editing.contextStatus) && <b className="gc-review-note">Saving records a review against the current assessment.</b>}</dd></div>}
    </dl>
    {(Object.keys(errors).length > 0 || formError) && <div ref={summaryRef} tabIndex={-1} className="reg-summary chg-summary" role="alert">
      <strong>{formError || 'Please correct the highlighted fields.'}</strong>
      {Object.keys(errors).length > 0 && <ul>{Object.entries(errors).map(([k, m]) => <li key={k}>{LABELS[k] ? `${LABELS[k]}: ` : ''}{m}</li>)}</ul>}
    </div>}
    <form className="cc-form reg-form chg-form gc-form" onSubmit={save} noValidate>
      {mode?.kind === 'create' && <label htmlFor="gc-controlId">Control <span aria-hidden="true">*</span>
        <select id="gc-controlId" value={draft.controlId} aria-required="true" aria-invalid={!!errors.controlId} aria-describedby={describedBy('controlId')} disabled={busy} onChange={e => edit('controlId', e.target.value)}>
          <option value="">Select a control…</option>
          {groups.map(g => <optgroup key={g.cat.id} label={g.cat.label}>{g.items.map(c => <option key={c.controlId} value={c.controlId}>{c.controlId} · {c.title}</option>)}</optgroup>)}
        </select>
        <span id="gc-controlId-hint" className="reg-hint">{selected ? `${selected.objective} (${catLabel(selected.category)})` : `${unmapped.length} unmapped catalog controls. Controls already mapped are updated from the table.`}</span>{fieldError('controlId')}</label>}
      <fieldset className="ra-fieldset" aria-describedby={describedBy('applicability')} aria-invalid={!!errors.applicability}>
        <legend>Applicability <span aria-hidden="true">*</span></legend>
        {APPLICABILITY_OPTIONS.map(o => <label key={o.value} className="ra-radio"><input type="radio" name="gc-applicability" id={`gc-applicability-${o.value}`} value={o.value} checked={draft.applicability === o.value} disabled={busy} onChange={() => edit('applicability', o.value)}/> <span><b>{o.label}</b><small>{o.hint}</small></span></label>)}
        <span id="gc-applicability-hint" className="reg-hint">Declared by you. Not mapping a control is not a compliance finding.</span>{fieldError('applicability')}
      </fieldset>
      <label htmlFor="gc-rationale">Rationale {draft.applicability !== 'UNDETERMINED' && <span aria-hidden="true">*</span>}
        <textarea id="gc-rationale" value={draft.rationale} maxLength={RATIONALE_LIMITS.max} aria-required={draft.applicability !== 'UNDETERMINED'} aria-invalid={!!errors.rationale} aria-describedby={describedBy('rationale')} disabled={busy} onChange={e => edit('rationale', e.target.value)}/>
        <span id="gc-rationale-hint" className="reg-hint">{draft.applicability === 'NOT_APPLICABLE' ? `Why the control does not apply (at least ${RATIONALE_LIMITS.notApplicableMin} characters)` : draft.applicability === 'APPLICABLE' ? `Why the control applies (at least ${RATIONALE_LIMITS.applicableMin} characters)` : 'Optional while undetermined'} · {draft.rationale.length} / {RATIONALE_LIMITS.max}</span>{fieldError('rationale')}</label>
      <label htmlFor="gc-responsibleOwner">Responsible owner / team {draft.applicability === 'APPLICABLE' && <span aria-hidden="true">*</span>}
        <input id="gc-responsibleOwner" value={draft.responsibleOwner} maxLength={100} aria-required={draft.applicability === 'APPLICABLE'} aria-invalid={!!errors.responsibleOwner} aria-describedby={describedBy('responsibleOwner')} disabled={busy} onChange={e => edit('responsibleOwner', e.target.value)}/>
        <span id="gc-responsibleOwner-hint" className="reg-hint">Entered as text; not a verified identity. System owner: {record.owner}</span>{fieldError('responsibleOwner')}</label>
      <label htmlFor="gc-implementationStatus">Implementation status (declared) <span aria-hidden="true">*</span>
        <select id="gc-implementationStatus" value={draft.implementationStatus} aria-invalid={!!errors.implementationStatus} aria-describedby={describedBy('implementationStatus')} disabled={busy || draft.applicability !== 'APPLICABLE'} onChange={e => edit('implementationStatus', e.target.value)}>
          {IMPLEMENTATION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span id="gc-implementationStatus-hint" className="reg-hint">{draft.applicability === 'APPLICABLE' ? 'Your declaration. Implemented is recorded as assessor-declared, not verified effectiveness.' : 'Available only when the control is Applicable.'}</span>{fieldError('implementationStatus')}</label>
      {mode?.kind === 'edit' && <label htmlFor="gc-reason">Change reason <span aria-hidden="true">*</span>
        <textarea id="gc-reason" value={draft.reason ?? ''} maxLength={REASON_LIMITS.max} aria-required="true" aria-invalid={!!errors.reason} aria-describedby={describedBy('reason')} disabled={busy} onChange={e => edit('reason', e.target.value)}/>
        <span id="gc-reason-hint" className="reg-hint">Why this mapping is being changed or reviewed ({REASON_LIMITS.min}–{REASON_LIMITS.max} characters)</span>{fieldError('reason')}</label>}
      <div className="cc-buttons reg-actions">
        <button type="button" className="cc-btn subtle" onClick={close} disabled={busy}>Cancel</button>
        <button type="submit" className="cc-btn primary" disabled={busy}>{busy ? 'Saving…' : mode?.kind === 'create' ? 'Save mapping' : 'Save changes'}</button>
      </div>
      {busy && <span className="cc-sr" role="status">Saving the control mapping…</span>}
    </form>
  </div>;

  const detailId = mode?.kind === 'detail' ? mode.mappingId : null;
  const h = detailId && history.data && history.data.mapping.mappingId === detailId ? history.data : null;
  const m = detailId ? h?.mapping ?? records.find(x => x.mappingId === detailId) ?? null : null;
  const c = m ? control(m.controlId) : null;
  const detail = detailId !== null &&
    <div className="chg-editor gc-detail" role="group" aria-labelledby="gc-detail-title">
      <button className="cc-btn subtle gc-back" onClick={close}>← Back to Governance Controls</button>
      <h4 id="gc-detail-title" ref={detailHeading} tabIndex={-1}>{m ? `${m.controlId} · ${c?.title ?? 'Control'}` : 'Mapping details'}</h4>
      {history.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {history.message} <button className="cc-btn text" onClick={() => { void loadHistory(detailId); }}>Retry</button></div>}
      {m && <dl className="pulse-facts gc-facts">
        <div><dt>Mapping ID</dt><dd><code>{m.mappingId}</code> <small>(revision {m.revision})</small></dd></div>
        {c && <div><dt>Control objective</dt><dd>{c.objective} <small>({catLabel(c.category)})</small></dd></div>}
        <div><dt>Applicability</dt><dd>{applicabilityLabel(m.applicability)}</dd></div>
        <div><dt>Rationale</dt><dd className="reg-prewrap">{m.rationale ?? <span className="mon-muted">None recorded</span>}</dd></div>
        <div><dt>Responsible owner / team</dt><dd>{m.responsibleOwner ?? <span className="mon-muted">Not assigned</span>}</dd></div>
        <div><dt>Implementation status</dt><dd>{implementationLabel(m.implementationStatus)} <small>(declared by the assessor · not verified effectiveness)</small></dd></div>
        <div><dt>Assessment context</dt><dd>{contextText(m.assessmentContext)}</dd></div>
        <div><dt>Context status</dt><dd>{badge(contextStatusLabel(m.contextStatus))} <small>{contextStatusDetail(m.contextStatus)}</small></dd></div>
        <div><dt>Created / updated</dt><dd>{stamp(m.createdAt)} · {stamp(m.updatedAt)} <small>(server time)</small></dd></div>
        <div><dt>Recorded by</dt><dd>Not recorded <small>(no verified identity in this demonstration)</small></dd></div>
      </dl>}
      <h4 id="gc-history-title">Mapping change history</h4>
      {history.phase === 'loading' && !h && <p className="pulse-fine" role="status">Loading mapping history…</p>}
      {h && <ScrollRegion label="Mapping change history table"><table className="cc-table chg-table gc-history">
        <caption className="cc-sr">Change history for mapping {h.mapping.mappingId}, newest first</caption>
        <thead><tr><th scope="col">DATE / TIME</th><th scope="col">EVENT</th><th scope="col">CHANGES</th><th scope="col">REASON</th><th scope="col">ASSESSMENT CONTEXT</th></tr></thead>
        <tbody>{h.events.map(ev => <tr key={ev.eventId}>
          <td><time dateTime={ev.recordedAt}>{stamp(ev.recordedAt)}</time><small>{ev.eventId}</small></td>
          <td>{ev.eventType === 'CREATED' ? 'Mapped' : 'Updated'}<small>revision {ev.resultingRevision}</small></td>
          <td><ul className="gc-changes">{ev.changes.map(ch => <li key={ch.field}><b>{FIELD_LABELS[ch.field]}</b>: {ev.eventType === 'CREATED' ? changeValueText(ch, ch.newValue) : <>{changeValueText(ch, ch.previousValue)} → {changeValueText(ch, ch.newValue)}</>}</li>)}</ul></td>
          <td className="reg-prewrap">{ev.reason ?? <span className="mon-muted">—</span>}</td>
          <td>{ev.assessmentContext ? <>{decisionLabel(ev.assessmentContext.decision)}<small>{ev.assessmentContext.eventId}</small></> : 'Not Assessed'}</td>
        </tr>)}</tbody>
      </table></ScrollRegion>}
      {h && h.page.total > h.events.length && <p className="pulse-fine">Showing the {h.events.length} most recent of {h.page.total} recorded changes.</p>}
      <p className="pulse-fine">Stored in the local SQLite registry with each mapping change, newest first. Not tamper-proof or audit-certified; no authenticated actor is recorded.</p>
    </div>;

  return <section className="chg-history gc-section" aria-labelledby="gc-section-title">
    <h3 id="gc-section-title" tabIndex={-1}>Governance controls</h3>
    <p className="pulse-fine">Declarations about catalog controls for this system. Applicable does not mean implemented, Implemented is assessor-declared (not verified), and an unmapped control is simply not yet reviewed. Mapping never changes the risk decision, authorization, lifecycle stage or owner.</p>
    {confirmation && <div ref={confirmRef} tabIndex={-1} className="cc-info-strip cc-risk-confirm reg-saved gc-confirm" role="status">✓ {confirmation.text} Risk decision and authorization are unchanged.</div>}
    {list.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {list.message} No mappings are shown. <button className="cc-btn text" onClick={() => { setList({phase: 'loading', data: null, message: ''}); void loadList(); }}>Retry</button></div>}
    {catalog.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {catalog.message} Control titles are unavailable and new mappings cannot be added.</div>}

    {data && <>
      <div className="gc-summary" role="group" aria-label="Control mapping summary">
        <span><strong>{counts.mapped}</strong> Mapped{catalog.data && <small>of {catalog.data.total} catalog controls</small>}</span>
        <span><strong>{counts.APPLICABLE}</strong> Applicable</span>
        <span><strong>{counts.NOT_APPLICABLE}</strong> Not Applicable</span>
        <span><strong>{counts.UNDETERMINED}</strong> Undetermined</span>
        <span><strong>{counts.reviewRequired}</strong> Review required<small>assessment context changed</small></span>
      </div>
      {counts.APPLICABLE > 0 && <p className="pulse-fine gc-impl">Declared implementation of applicable controls: Not Evaluated {counts.NOT_EVALUATED} · Planned {counts.PLANNED} · In Progress {counts.IN_PROGRESS} · Implemented — Assessor Declared {counts.IMPLEMENTED_DECLARED}</p>}
      <div className="ra-status gc-context"><span>Assessment context</span>{latest?.available ? <b>{latest.assessment ? <>Latest Recorded Assessment · {decisionLabel(latest.assessment.decision)} · policy {latest.assessment.policyVersion}</> : 'Not Assessed'}</b> : <b>Unavailable — mappings cannot be saved until assessment records can be read</b>}{latest?.assessment && <button className="cc-btn text" onClick={onOpenAssessment}>View risk assessment →</button>}</div>
    </>}

    {mode?.kind === 'detail' ? detail : form || <>
      {retired
        ? <p className="pulse-fine gc-readonly">Retired systems are read-only: existing mappings and their history remain available, but controls cannot be mapped or updated.</p>
        : <>{list.phase === 'loading' && !data ? <p className="pulse-fine" role="status">Loading control mappings…</p> : null}
          <button id="gc-map-open" className="cc-btn primary" disabled={!canWrite || unmapped.length === 0} onClick={openCreate}>Map a control</button>
          {data && catalog.data && unmapped.length === 0 && <span className="pulse-fine"> Every catalog control is mapped.</span>}</>}
    </>}

    {data && mode?.kind !== 'detail' && (records.length === 0
      ? <p className="cc-empty chg-empty">No controls have been mapped to this system yet. Unmapped controls are not compliance findings.</p>
      : <ScrollRegion label="Mapped governance controls table"><table className="cc-table chg-table gc-table">
        <caption className="cc-sr">Governance controls mapped to {record.name}</caption>
        <thead><tr><th scope="col">CONTROL</th><th scope="col">APPLICABILITY</th><th scope="col">IMPLEMENTATION (DECLARED)</th><th scope="col">RESPONSIBLE</th><th scope="col">ASSESSMENT CONTEXT</th><th scope="col"><span className="cc-sr">Actions</span></th></tr></thead>
        <tbody>{records.map(m => { const c = control(m.controlId); return <tr key={m.mappingId}>
          <td><div className="gc-control"><code>{m.controlId}</code><b>{c?.title ?? 'Title unavailable'}</b>{c && <small>{catLabel(c.category)}</small>}{evidenceByMapping !== null && <small className="gc-evidence">Evidence: {evidenceByMapping.get(m.mappingId) ? `${evidenceByMapping.get(m.mappingId)} submitted · not validated` : 'none submitted'}</small>}</div></td>
          <td>{applicabilityLabel(m.applicability)}</td>
          <td>{implementationLabel(m.implementationStatus)}</td>
          <td>{m.responsibleOwner ?? <span className="mon-muted">Not assigned</span>}</td>
          <td><div className="gc-ctx">{badge(contextStatusLabel(m.contextStatus))}<small>{contextStatusDetail(m.contextStatus)}</small></div></td>
          <td><div className="gc-actions"><button id={btnId('view', m)} className="cc-btn text" onClick={() => openDetail(m)} aria-label={`View details and history for ${m.controlId}`}>Details</button>{!retired && <button id={btnId('edit', m)} className="cc-btn text" disabled={!canWrite} onClick={() => openEdit(m)} aria-label={`Update mapping for ${m.controlId}`}>Update</button>}</div></td>
        </tr>; })}</tbody>
      </table></ScrollRegion>)}
    {data && data.integrity.unreadableRecords > 0 && <p className="pulse-fine" role="status">{data.integrity.unreadableRecords} stored mapping(s) could not be read and were skipped; they are not shown or reconstructed.</p>}
  </section>;
}
