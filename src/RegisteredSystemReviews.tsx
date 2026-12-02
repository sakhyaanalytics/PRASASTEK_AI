import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject} from 'react';
import {apiRequest} from './apiClient.mjs';
import {decisionLabel} from './assessmentHistoryClient.mjs';
import {applicabilityLabel, implementationLabel} from './controlMappingClient.mjs';
import {integrityLabel, statusLabel as evidenceStatusLabel} from './evidenceClient.mjs';
import {lifecycleLabel} from './registrationClient.mjs';
import type {RegisteredSystem} from './registrationClient.d.mts';
import {
  ACTION_DEFS, ACTOR_LIMITATION, actionsFor, changeText, classifyReviewDetailOutcome, classifyReviewListOutcome, classifyReviewSaveOutcome, COMPLETION_OUTCOME_OPTIONS,
  contextStatusLabel, EVENT_LABELS, FINDING_CATEGORY_OPTIONS, findingCategoryLabel, findingPath, findingsPath, findingStatusLabel, FINDING_TEXT_LIMITS, FINDING_TRANSITIONS,
  FORMAL_APPROVAL_TEXT, FORMAL_APPROVAL_TITLE, outcomeLabel, PRIORITY_LABELS, reviewCounts, reviewHistoryPath, reviewPath, reviewsPath, REVIEW_TEXT_LIMITS, REVIEW_TYPE_OPTIONS,
  reviewTypeLabel, statusLabel, toActionRequest, toCreateRequest, toFindingRequest, validateActionDraft, validateFindingDraft, validateFindingStatusDraft, validateReviewDraft,
} from './governanceReviewClient.mjs';
import type {
  FindingDraft, FindingStatus, ReviewAction, ReviewBaseline, ReviewContext, ReviewDetailResponse, ReviewDraft, ReviewFinding, ReviewListItem, ReviewListResponse,
} from './governanceReviewClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-15 — Governance Review section of a locally registered AI system. Create a review request,
// submit it (the server captures the governance context baseline from stored records), move it through
// the server-enforced workflow, record findings and a NON-AUTHORIZING outcome, detect changed context
// and inspect the full history. Every value shown comes from validated server records. A review never
// changes the risk decision, authorization, mappings or evidence, and formal approval is shown only as
// "Formal Approval — Unavailable".

function newKey(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const stamp = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
};
/** Scroll to another section of the system detail view and move focus there. */
function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.scrollIntoView?.({block: 'start'});
  el.focus();
}

const EMPTY_DRAFT: ReviewDraft = {title: '', reviewType: '', purpose: '', justification: ''};
const EMPTY_FINDING: FindingDraft = {category: '', priority: '', description: '', followUpAction: '', responsibleParty: ''};
const LABELS: Record<string, string> = {
  title: 'Review title', reviewType: 'Review type', purpose: 'Review purpose', justification: 'Justification', reason: 'Reason', outcome: 'Outcome', category: 'Category', priority: 'Priority',
  description: 'Finding description', followUpAction: 'Follow-up action', responsibleParty: 'Responsible team / owner', status: 'Status', approval: 'Approval', actor: 'Reviewer identity',
  serverDecided: 'Request', form: 'Request', expectedContextFingerprint: 'Governance context', expectedRevision: 'Revision', action: 'Action',
};
type Mode = null | {kind: 'create'} | {kind: 'detail'; reviewId: string};
type ActionForm = null | {action: ReviewAction; reason: string; outcome: string};
type StatusForm = null | {findingId: string; from: FindingStatus; to: string; reason: string};

interface Props {
  record: RegisteredSystem;
  badge: (value: string) => ReactNode;
  /** Changes whenever the detail view sees different stored assessment / evidence / system state (reload). */
  contextKey: string;
  /** Reports the loaded reviews (null when unavailable) to the detail view. */
  onRecords?: (records: ReviewListItem[] | null) => void;
  /** Return to the AI Registry list. */
  onBackToRegistry?: () => void;
}

function Summary({errors, message, refEl}: {errors: Record<string, string>; message: string; refEl: RefObject<HTMLDivElement | null>}) {
  if (!Object.keys(errors).length && !message) return null;
  return <div ref={refEl} tabIndex={-1} className="reg-summary chg-summary" role="alert">
    <strong>{message || 'Please correct the highlighted fields.'}</strong>
    {Object.keys(errors).length > 0 && <ul>{Object.entries(errors).map(([k, m]) => <li key={k}>{LABELS[k] ? `${LABELS[k]}: ` : ''}{m}</li>)}</ul>}
  </div>;
}

export default function RegisteredSystemReviews({record, badge, contextKey, onRecords, onBackToRegistry}: Props) {
  const systemId = record.id;
  const [list, setList] = useState<{phase: 'loading' | 'ready' | 'error'; data: ReviewListResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const [mode, setMode] = useState<Mode>(null);
  const [detail, setDetail] = useState<{phase: 'loading' | 'ready' | 'error'; data: ReviewDetailResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const [draft, setDraft] = useState<ReviewDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{text: string; n: number} | null>(null);
  const [actionForm, setActionForm] = useState<ActionForm>(null);
  const [findingForm, setFindingForm] = useState<FindingDraft | null>(null);
  const [statusForm, setStatusForm] = useState<StatusForm>(null);
  const [subErrors, setSubErrors] = useState<Record<string, string>>({});
  const [subError, setSubError] = useState('');
  const lock = useRef(false);
  const createKey = useRef(newKey()), subKey = useRef(newKey());
  const listRequest = useRef(0), detailRequest = useRef(0);
  const mounted = useRef(true);
  const onRecordsRef = useRef(onRecords);
  const formHeading = useRef<HTMLHeadingElement>(null), detailHeading = useRef<HTMLHeadingElement>(null), confirmRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null), subSummary = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<string | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onRecordsRef.current = onRecords; }, [onRecords]);

  const loadList = useCallback(() => {
    const n = ++listRequest.current;
    return apiRequest<unknown>(reviewsPath(systemId)).then(outcome => {
      if (!mounted.current || n !== listRequest.current) return;
      const r = classifyReviewListOutcome(outcome, systemId);
      // A failed re-read never keeps showing earlier records as if they were current.
      setList(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
      onRecordsRef.current?.(r.ok ? r.result.records : null);
    });
  }, [systemId]);
  const fetchDetail = useCallback((reviewId: string) => {
    const n = ++detailRequest.current;
    return apiRequest<unknown>(reviewHistoryPath(systemId, reviewId)).then(outcome => {
      if (!mounted.current || n !== detailRequest.current) return;
      const r = classifyReviewDetailOutcome(outcome, systemId, reviewId);
      setDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  const openId = mode?.kind === 'detail' ? mode.reviewId : null;
  // Re-read whenever the stored governance context seen by the detail view changes (assessment, evidence, owner/stage).
  useEffect(() => { void loadList(); }, [loadList, contextKey]);
  useEffect(() => { if (openId) void fetchDetail(openId); }, [openId, fetchDetail, contextKey]);

  useEffect(() => { if (mode?.kind === 'create') formHeading.current?.focus(); else if (mode?.kind === 'detail') detailHeading.current?.focus(); }, [mode]);
  useEffect(() => { if (confirmation) confirmRef.current?.focus(); }, [confirmation]);
  useEffect(() => {
    if (mode === null && returnFocus.current) { const id = returnFocus.current; returnFocus.current = null; requestAnimationFrame(() => document.getElementById(id)?.focus()); }
  }, [mode]);

  const data = list.data;
  const records = useMemo(() => data?.records ?? [], [data]);
  const counts = reviewCounts(records);
  const retired = (data?.system.lifecycleStage ?? record.lifecycleStage) === 'RETIRED';
  const active = records.find(r => r.reviewId === data?.activeReviewId) ?? null;
  const ctx = data?.currentContext ?? null;
  const openBtnId = (r: ReviewListItem) => `gr-open-${r.reviewId}`;

  function resetSub() { setSubErrors({}); setSubError(''); subKey.current = newKey(); }
  function openCreate() {
    returnFocus.current = 'gr-create-open';
    setConfirmation(null); setErrors({}); setFormError(''); setDraft(EMPTY_DRAFT);
    createKey.current = newKey();
    setMode({kind: 'create'});
    void loadList();
  }
  function openDetail(reviewId: string, focusId: string | null) {
    returnFocus.current = focusId;
    setActionForm(null); setFindingForm(null); setStatusForm(null); resetSub();
    setDetail(d => ({phase: 'loading', data: d.data?.review.reviewId === reviewId ? d.data : null, message: ''}));
    setMode({kind: 'detail', reviewId});
  }
  function close() { setMode(null); setActionForm(null); setFindingForm(null); setStatusForm(null); }
  function edit(field: keyof ReviewDraft, value: string) {
    setDraft(d => ({...d, [field]: value}));
    createKey.current = newKey(); // edited details are a new action, never a replay
    if (errors[field]) setErrors(e => { const n = {...e}; delete n[field]; return n; });
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const found = validateReviewDraft(draft);
    setFormError('');
    if (Object.keys(found).length) { setErrors(found); requestAnimationFrame(() => summaryRef.current?.focus()); return; }
    lock.current = true; setBusy(true); setErrors({});
    try {
      const r = classifyReviewSaveOutcome(await apiRequest<unknown>(reviewsPath(systemId), toCreateRequest(draft, createKey.current)), systemId, null);
      if (!mounted.current) return;
      if (r.ok) {
        setConfirmation(n => ({text: `${r.replayed ? 'Review already created' : 'Governance review created as Draft'}: ${r.review.title} (${r.review.reviewId}). Submit it to capture the governance context baseline.`, n: (n?.n ?? 0) + 1}));
        void loadList();
        openDetail(r.review.reviewId, null);
        return;
      }
      setErrors(r.fieldErrors); setFormError(r.message);
      if (r.reason !== 'invalid-input' && r.reason !== 'approval-unavailable') { createKey.current = newKey(); void loadList(); }
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }

  const d = openId && detail.data && detail.data.review.reviewId === openId ? detail.data : null;

  /** Shared handling of a mutation result inside the workspace. */
  async function mutate(path: string, body: Record<string, unknown>, method: 'PATCH' | undefined, describe: (rev: {title: string}) => string) {
    if (lock.current || !d) return;
    lock.current = true; setBusy(true);
    try {
      const outcome = await apiRequest<unknown>(path, body, method ? {method} : undefined);
      const r = classifyReviewSaveOutcome(outcome, systemId, d.review.reviewId);
      if (!mounted.current) return;
      if (r.ok) {
        setActionForm(null); setFindingForm(null); setStatusForm(null); resetSub();
        setConfirmation(n => ({text: `${r.replayed ? 'Already recorded' : 'Saved'}: ${describe(r.review)} Status: ${statusLabel(r.review.status)}${r.review.outcome ? ` · Outcome: ${outcomeLabel(r.review.outcome)}` : ''}.`, n: (n?.n ?? 0) + 1}));
        void fetchDetail(d.review.reviewId); void loadList();
        return;
      }
      setSubErrors(r.fieldErrors); setSubError(r.message);
      if (['stale', 'context-changed', 'refresh-required', 'conflict', 'invalid-transition', 'network', 'invalid'].includes(r.reason)) { subKey.current = newKey(); void fetchDetail(d.review.reviewId); void loadList(); }
      requestAnimationFrame(() => subSummary.current?.focus());
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  function submitAction(e: FormEvent) {
    e.preventDefault();
    if (!actionForm || !d) return;
    const found = validateActionDraft(actionForm.action, actionForm.reason, actionForm.outcome);
    setSubError('');
    if (Object.keys(found).length) { setSubErrors(found); requestAnimationFrame(() => subSummary.current?.focus()); return; }
    const def = ACTION_DEFS[actionForm.action];
    if (def.context && !d.contextFingerprint) { setSubError('The current governance context could not be read, so it cannot be captured or compared. Reload and try again.'); return; }
    void mutate(reviewPath(systemId, d.review.reviewId), toActionRequest(actionForm.action, actionForm, d.review.revision, d.contextFingerprint, subKey.current), 'PATCH', () => `${def.label}.`);
  }
  function submitFinding(e: FormEvent) {
    e.preventDefault();
    if (!findingForm || !d) return;
    const found = validateFindingDraft(findingForm);
    setSubError('');
    if (Object.keys(found).length) { setSubErrors(found); requestAnimationFrame(() => subSummary.current?.focus()); return; }
    void mutate(findingsPath(systemId, d.review.reviewId), toFindingRequest(findingForm, d.review.revision, subKey.current), undefined, () => 'Finding recorded (a reviewer observation, not a proven violation).');
  }
  function submitStatus(e: FormEvent) {
    e.preventDefault();
    if (!statusForm || !d) return;
    const found = validateFindingStatusDraft(statusForm.from, statusForm.to, statusForm.reason);
    setSubError('');
    if (Object.keys(found).length) { setSubErrors(found); requestAnimationFrame(() => subSummary.current?.focus()); return; }
    void mutate(findingPath(systemId, d.review.reviewId, statusForm.findingId), {status: statusForm.to, reason: statusForm.reason, expectedRevision: d.review.revision, submissionKey: subKey.current}, 'PATCH',
      () => `Finding status changed to ${findingStatusLabel(statusForm.to)}.`);
  }

  const describedBy = (prefix: string, f: string, errs: Record<string, string>) => [`${prefix}-${f}-hint`, errs[f] ? `${prefix}-${f}-error` : ''].filter(Boolean).join(' ');
  const fieldError = (prefix: string, f: string, errs: Record<string, string>) => errs[f] ? <span id={`${prefix}-${f}-error`} className="reg-error">{errs[f]}</span> : null;
  const decisionBadge = (a: ReviewContext['assessment'] | null | undefined) => a ? <>{badge(a.decision)} <span>{decisionLabel(a.decision)}</span></> : badge('Not Assessed');

  const approvalNote = <div className="gr-approval" role="group" aria-labelledby="gr-approval-title">
    <strong id="gr-approval-title">{FORMAL_APPROVAL_TITLE}</strong>
    <p>{FORMAL_APPROVAL_TEXT}</p>
  </div>;

  const contextSummary = (c: ReviewContext | null) => c === null
    ? <p className="pulse-fine">The current governance context could not be read completely, so it cannot be captured or compared right now.</p>
    : <dl className="pulse-facts gr-facts">
      <div><dt>Latest risk decision</dt><dd>{decisionBadge(c.assessment)}{c.assessment ? <small>policy <code>{c.assessment.policyVersion}</code> · {stamp(c.assessment.recordedAt)} · assessment decision, not a risk tier</small> : <small className="gr-flag">No risk assessment is recorded — the review will flag it as a gap.</small>}</dd></div>
      <div><dt>Authorization</dt><dd>Unknown <small>no authorization record exists for this system</small></dd></div>
      <div><dt>Control mappings</dt><dd>{c.controlMappings.length} <small>declared by assessors · not verified</small></dd></div>
      <div><dt>Evidence records</dt><dd>{c.evidence.length} <small>{c.evidence.filter(e => e.status === 'SUBMITTED').length} submitted · not validated</small></dd></div>
      <div><dt>Owner · lifecycle</dt><dd>{c.system.owner} · {lifecycleLabel(c.system.lifecycleStage)} <small>system revision {c.system.revision}</small></dd></div>
    </dl>;

  const baselineView = (b: ReviewBaseline, label: string) => <div className="gr-baseline" role="group" aria-labelledby={`gr-bl-${b.baselineId}`}>
    <h5 id={`gr-bl-${b.baselineId}`}>{label}</h5>
    <p className="pulse-fine"><code>{b.baselineId}</code> · captured {stamp(b.capturedAt)} at {b.captureReason === 'SUBMISSION' ? 'submission' : 'context refresh'} · fingerprint <code className="ev-hash">{b.contextFingerprint.slice(0, 16)}…</code></p>
    <dl className="pulse-facts gr-facts">
      <div><dt>System</dt><dd>{b.context.system.owner} · {lifecycleLabel(b.context.system.lifecycleStage)} <small>revision {b.context.system.revision}</small></dd></div>
      <div><dt>Risk assessment</dt><dd>{decisionBadge(b.context.assessment)}{b.context.assessment ? <small><code className="ra-event">{b.context.assessment.eventId}</code> · policy {b.context.assessment.policyVersion} · authorization {b.context.assessment.authorizationStatus === 'UNKNOWN' ? 'Unknown' : b.context.assessment.authorizationStatus}</small> : <small className="gr-flag">Not Assessed at capture</small>}</dd></div>
    </dl>
    {b.context.controlMappings.length === 0 ? <p className="pulse-fine">No control mappings were recorded.</p>
      : <ScrollRegion label={`${label} control mappings`}><table className="cc-table chg-table gr-table">
        <caption className="cc-sr">Control mappings referenced by {label}</caption>
        <thead><tr><th scope="col">CONTROL</th><th scope="col">APPLICABILITY</th><th scope="col">IMPLEMENTATION (DECLARED)</th></tr></thead>
        <tbody>{b.context.controlMappings.map(m => <tr key={m.mappingId}><td><b>{m.controlId}</b><small>{m.mappingId} · revision {m.revision}</small></td><td>{applicabilityLabel(m.applicability)}</td><td>{implementationLabel(m.implementationStatus)}</td></tr>)}</tbody>
      </table></ScrollRegion>}
    {b.context.evidence.length === 0 ? <p className="pulse-fine">No evidence records were present.</p>
      : <ScrollRegion label={`${label} evidence`}><table className="cc-table chg-table gr-table">
        <caption className="cc-sr">Evidence referenced by {label}</caption>
        <thead><tr><th scope="col">EVIDENCE</th><th scope="col">STATUS</th><th scope="col">FILE INTEGRITY</th></tr></thead>
        <tbody>{b.context.evidence.map(e => <tr key={e.evidenceId}><td><b>{e.evidenceId}</b><small>revision {e.revision}{e.controlMappingId ? ` · ${e.controlMappingId}` : ''} · SHA-256 {e.sha256.slice(0, 12)}…</small></td><td>{evidenceStatusLabel(e.status)}</td><td>{integrityLabel(e.integrityResult ? {result: e.integrityResult} : null)}</td></tr>)}</tbody>
      </table></ScrollRegion>}
  </div>;

  const form = mode?.kind === 'create' && <div className="chg-editor gr-editor" role="group" aria-labelledby="gr-form-title">
    <h4 id="gr-form-title" ref={formHeading} tabIndex={-1}>Create governance review</h4>
    <p className="pulse-fine">The review starts as a Draft. When you submit it, the server captures the governance context below from stored records — you never enter assessment, control or evidence identifiers.</p>
    <Summary errors={errors} message={formError} refEl={summaryRef}/>
    <form className="cc-form reg-form chg-form" onSubmit={e => { void create(e); }} noValidate>
      <label htmlFor="gr-title">Review title <span aria-hidden="true">*</span>
        <input id="gr-title" value={draft.title} maxLength={REVIEW_TEXT_LIMITS.titleMax} aria-required="true" aria-invalid={!!errors.title} aria-describedby={describedBy('gr', 'title', errors)} disabled={busy} onChange={e => edit('title', e.target.value)}/>
        <span id="gr-title-hint" className="reg-hint">{REVIEW_TEXT_LIMITS.titleMin}–{REVIEW_TEXT_LIMITS.titleMax} characters</span>{fieldError('gr', 'title', errors)}</label>
      <label htmlFor="gr-reviewType">Review type <span aria-hidden="true">*</span>
        <select id="gr-reviewType" value={draft.reviewType} aria-required="true" aria-invalid={!!errors.reviewType} aria-describedby={describedBy('gr', 'reviewType', errors)} disabled={busy} onChange={e => edit('reviewType', e.target.value)}>
          <option value="">Select a review type…</option>
          {REVIEW_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select><span id="gr-reviewType-hint" className="reg-hint">Why this review is taking place.</span>{fieldError('gr', 'reviewType', errors)}</label>
      <label htmlFor="gr-purpose">Review purpose <span aria-hidden="true">*</span>
        <textarea id="gr-purpose" value={draft.purpose} maxLength={REVIEW_TEXT_LIMITS.purposeMax} aria-required="true" aria-invalid={!!errors.purpose} aria-describedby={describedBy('gr', 'purpose', errors)} disabled={busy} onChange={e => edit('purpose', e.target.value)}/>
        <span id="gr-purpose-hint" className="reg-hint">{REVIEW_TEXT_LIMITS.purposeMin}–{REVIEW_TEXT_LIMITS.purposeMax} characters · what the review examines</span>{fieldError('gr', 'purpose', errors)}</label>
      <label htmlFor="gr-justification">Justification <span aria-hidden="true">*</span>
        <textarea id="gr-justification" value={draft.justification} maxLength={REVIEW_TEXT_LIMITS.justificationMax} aria-required="true" aria-invalid={!!errors.justification} aria-describedby={describedBy('gr', 'justification', errors)} disabled={busy} onChange={e => edit('justification', e.target.value)}/>
        <span id="gr-justification-hint" className="reg-hint">{REVIEW_TEXT_LIMITS.justificationMin}–{REVIEW_TEXT_LIMITS.justificationMax} characters · why the review is needed now</span>{fieldError('gr', 'justification', errors)}</label>
      <div className="gr-context-preview" role="group" aria-labelledby="gr-preview-title">
        <h5 id="gr-preview-title">Governance context to be referenced</h5>
        {contextSummary(ctx)}
      </div>
      <div className="cc-buttons reg-actions">
        <button type="button" className="cc-btn subtle" onClick={close} disabled={busy}>Cancel</button>
        <button type="submit" className="cc-btn primary" disabled={busy}>{busy ? 'Saving…' : 'Create draft review'}</button>
      </div>
    </form>
  </div>;

  const sub = (prefix: string) => ({described: (f: string) => describedBy(prefix, f, subErrors), error: (f: string) => fieldError(prefix, f, subErrors)});
  const r = d?.review ?? null;
  const canWrite = !!r && !retired && !busy;
  const actions = r && !retired ? actionsFor(r.status).filter(a => a !== 'REFRESH_CONTEXT') : [];
  const changed = d?.contextStatus === 'CHANGED';
  const blocked = (d?.currentBaseline?.context.assessment ?? d?.currentContext?.assessment)?.decision === 'BLOCKED';
  const af = sub('gr-act'), ff = sub('gr-f'), sf = sub('gr-fs');

  const actionPanel = r && actionForm && <form className="cc-form reg-form chg-form gr-action-form" onSubmit={submitAction} noValidate aria-labelledby="gr-action-title">
    <h5 id="gr-action-title">{ACTION_DEFS[actionForm.action].label}</h5>
    <Summary errors={subErrors} message={subError} refEl={subSummary}/>
    <p className="pulse-fine">{ACTION_DEFS[actionForm.action].help}{actionForm.action === 'COMPLETE_REVIEW' || actionForm.action === 'CLOSE_WITHOUT_ENDORSEMENT' ? ' No outcome confers approval or authorization, and the risk decision is unchanged.' : ''}</p>
    {actionForm.action === 'COMPLETE_REVIEW' && <label htmlFor="gr-act-outcome">Review outcome <span aria-hidden="true">*</span>
      <select id="gr-act-outcome" value={actionForm.outcome} aria-required="true" aria-invalid={!!subErrors.outcome} aria-describedby={af.described('outcome')} disabled={busy} onChange={e => { subKey.current = newKey(); setActionForm({...actionForm, outcome: e.target.value}); }}>
        <option value="">Select an outcome…</option>
        {COMPLETION_OUTCOME_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select><span id="gr-act-outcome-hint" className="reg-hint">Non-authorizing outcomes only. Formal approval is unavailable.</span>{af.error('outcome')}</label>}
    {actionForm.action === 'CLOSE_WITHOUT_ENDORSEMENT' && <p className="gr-outcome-fixed">Outcome: <b>{outcomeLabel('NOT_ENDORSED')}</b></p>}
    <label htmlFor="gr-act-reason">{actionForm.action === 'COMPLETE_REVIEW' || actionForm.action === 'CLOSE_WITHOUT_ENDORSEMENT' ? 'Decision rationale' : 'Reason'}{ACTION_DEFS[actionForm.action].reason === 'required' ? <span aria-hidden="true"> *</span> : <span className="reg-optional"> (optional)</span>}
      <textarea id="gr-act-reason" value={actionForm.reason} maxLength={REVIEW_TEXT_LIMITS.reasonMax} aria-required={ACTION_DEFS[actionForm.action].reason === 'required'} aria-invalid={!!subErrors.reason} aria-describedby={af.described('reason')} disabled={busy} onChange={e => { subKey.current = newKey(); setActionForm({...actionForm, reason: e.target.value}); }}/>
      <span id="gr-act-reason-hint" className="reg-hint">{ACTION_DEFS[actionForm.action].reason === 'required' ? `${REVIEW_TEXT_LIMITS.reasonMin}–${REVIEW_TEXT_LIMITS.reasonMax} characters` : `Optional · up to ${REVIEW_TEXT_LIMITS.optionalReasonMax} characters`}</span>{af.error('reason')}</label>
    <div className="cc-buttons reg-actions">
      <button type="button" className="cc-btn subtle" onClick={() => { setActionForm(null); resetSub(); }} disabled={busy}>Cancel</button>
      <button type="submit" className="cc-btn primary" disabled={busy}>{busy ? 'Saving…' : ACTION_DEFS[actionForm.action].label}</button>
    </div>
  </form>;

  const findingPanel = r && findingForm && <form className="cc-form reg-form chg-form gr-finding-form" onSubmit={submitFinding} noValidate aria-labelledby="gr-f-title">
    <h5 id="gr-f-title">Record finding</h5>
    <Summary errors={subErrors} message={subError} refEl={subSummary}/>
    <p className="pulse-fine">A finding is a reviewer observation. It is not a proven compliance violation, and it changes no mapping, evidence or risk decision.</p>
    <div className="reg-grid">
      <label htmlFor="gr-f-category">Category <span aria-hidden="true">*</span>
        <select id="gr-f-category" value={findingForm.category} aria-required="true" aria-invalid={!!subErrors.category} aria-describedby={ff.described('category')} disabled={busy} onChange={e => { subKey.current = newKey(); setFindingForm({...findingForm, category: e.target.value}); }}>
          <option value="">Select a category…</option>{FINDING_CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select><span id="gr-f-category-hint" className="reg-hint">Kind of gap or concern</span>{ff.error('category')}</label>
      <label htmlFor="gr-f-priority">Priority <span aria-hidden="true">*</span>
        <select id="gr-f-priority" value={findingForm.priority} aria-required="true" aria-invalid={!!subErrors.priority} aria-describedby={ff.described('priority')} disabled={busy} onChange={e => { subKey.current = newKey(); setFindingForm({...findingForm, priority: e.target.value}); }}>
          <option value="">Select a priority…</option>{Object.entries(PRIORITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select><span id="gr-f-priority-hint" className="reg-hint">Reviewer’s judgement of urgency</span>{ff.error('priority')}</label>
    </div>
    <label htmlFor="gr-f-description">Finding description <span aria-hidden="true">*</span>
      <textarea id="gr-f-description" value={findingForm.description} maxLength={FINDING_TEXT_LIMITS.descriptionMax} aria-required="true" aria-invalid={!!subErrors.description} aria-describedby={ff.described('description')} disabled={busy} onChange={e => { subKey.current = newKey(); setFindingForm({...findingForm, description: e.target.value}); }}/>
      <span id="gr-f-description-hint" className="reg-hint">{FINDING_TEXT_LIMITS.descriptionMin}–{FINDING_TEXT_LIMITS.descriptionMax} characters</span>{ff.error('description')}</label>
    <label htmlFor="gr-f-followUpAction">Required follow-up action <span aria-hidden="true">*</span>
      <textarea id="gr-f-followUpAction" value={findingForm.followUpAction} maxLength={FINDING_TEXT_LIMITS.followUpMax} aria-required="true" aria-invalid={!!subErrors.followUpAction} aria-describedby={ff.described('followUpAction')} disabled={busy} onChange={e => { subKey.current = newKey(); setFindingForm({...findingForm, followUpAction: e.target.value}); }}/>
      <span id="gr-f-followUpAction-hint" className="reg-hint">{FINDING_TEXT_LIMITS.followUpMin}–{FINDING_TEXT_LIMITS.followUpMax} characters</span>{ff.error('followUpAction')}</label>
    <label htmlFor="gr-f-responsibleParty">Responsible team / owner <span className="reg-optional">(optional)</span>
      <input id="gr-f-responsibleParty" value={findingForm.responsibleParty} maxLength={FINDING_TEXT_LIMITS.ownerMax} aria-invalid={!!subErrors.responsibleParty} aria-describedby={ff.described('responsibleParty')} disabled={busy} onChange={e => { subKey.current = newKey(); setFindingForm({...findingForm, responsibleParty: e.target.value}); }}/>
      <span id="gr-f-responsibleParty-hint" className="reg-hint">Declared as text · not a verified identity</span>{ff.error('responsibleParty')}</label>
    <div className="cc-buttons reg-actions">
      <button type="button" className="cc-btn subtle" onClick={() => { setFindingForm(null); resetSub(); }} disabled={busy}>Cancel</button>
      <button type="submit" className="cc-btn primary" disabled={busy}>{busy ? 'Saving…' : 'Record finding'}</button>
    </div>
  </form>;

  const statusPanel = (f: ReviewFinding) => statusForm && statusForm.findingId === f.findingId && <form className="cc-form reg-form chg-form gr-status-form" onSubmit={submitStatus} noValidate aria-label={`Change status of finding ${f.findingId}`}>
    <Summary errors={subErrors} message={subError} refEl={subSummary}/>
    <label htmlFor="gr-fs-status">New status <span aria-hidden="true">*</span>
      <select id="gr-fs-status" value={statusForm.to} aria-required="true" aria-invalid={!!subErrors.status} aria-describedby={sf.described('status')} disabled={busy} onChange={e => { subKey.current = newKey(); setStatusForm({...statusForm, to: e.target.value}); }}>
        <option value="">Select a status…</option>{FINDING_TRANSITIONS[f.status].map(s => <option key={s} value={s}>{findingStatusLabel(s)}</option>)}
      </select><span id="gr-fs-status-hint" className="reg-hint">Remediation can only be declared; nothing here verifies it.</span>{sf.error('status')}</label>
    <label htmlFor="gr-fs-reason">Reason <span aria-hidden="true">*</span>
      <textarea id="gr-fs-reason" value={statusForm.reason} maxLength={FINDING_TEXT_LIMITS.reasonMax} aria-required="true" aria-invalid={!!subErrors.reason} aria-describedby={sf.described('reason')} disabled={busy} onChange={e => { subKey.current = newKey(); setStatusForm({...statusForm, reason: e.target.value}); }}/>
      <span id="gr-fs-reason-hint" className="reg-hint">{FINDING_TEXT_LIMITS.reasonMin}–{FINDING_TEXT_LIMITS.reasonMax} characters</span>{sf.error('reason')}</label>
    <div className="cc-buttons reg-actions">
      <button type="button" className="cc-btn subtle" onClick={() => { setStatusForm(null); resetSub(); }} disabled={busy}>Cancel</button>
      <button type="submit" className="cc-btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save finding status'}</button>
    </div>
  </form>;

  const findingsAllowed = r?.status === 'IN_REVIEW';
  const findingStatusAllowed = r?.status === 'IN_REVIEW' || r?.status === 'CHANGES_REQUESTED';
  const formOpen = actionForm !== null || findingForm !== null || statusForm !== null;

  const workspace = openId !== null && <div className="chg-editor gr-detail" role="group" aria-labelledby="gr-detail-title">
    <button className="cc-btn subtle ev-back" onClick={close}>← Back to Governance Reviews</button>
    <h4 id="gr-detail-title" ref={detailHeading} tabIndex={-1}>{r ? r.title : 'Governance review'}</h4>
    {detail.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {detail.message} <button className="cc-btn text" onClick={() => { void fetchDetail(openId); }}>Retry</button></div>}
    {detail.phase === 'loading' && !d && <p className="pulse-fine" role="status">Loading review…</p>}
    {d && r && <>
      <div className="gr-status-row">
        <span className={`gr-pill gr-st-${r.status.toLowerCase()}`}>{statusLabel(r.status)}</span>
        {r.outcome && <span className="gr-pill gr-outcome">{outcomeLabel(r.outcome)}</span>}
        <span className={`gr-pill gr-ctx-${d.contextStatus.toLowerCase()}`}>{contextStatusLabel(d.contextStatus)}</span>
        <button className="cc-btn text" onClick={() => { void fetchDetail(r.reviewId); void loadList(); }} disabled={busy}>Reload review context</button>
      </div>

      <div className={blocked ? 'gr-boundary gr-boundary-blocked' : 'gr-boundary'} role="group" aria-labelledby="gr-boundary-title">
        <h5 id="gr-boundary-title">Risk decision and authorization (unchanged by this review)</h5>
        <dl className="pulse-facts gr-facts">
          <div><dt>Latest recorded risk decision</dt><dd>{decisionBadge(d.currentContext?.assessment ?? d.currentBaseline?.context.assessment)}{!(d.currentContext ?? d.currentBaseline?.context)?.assessment && <small className="gr-flag">Missing risk assessment — no decision is recorded for this system.</small>}</dd></div>
          <div><dt>Governance authorization</dt><dd>Unknown <small>no authorization record exists; a review cannot create one</small></dd></div>
          <div><dt>Formal approval</dt><dd><b>Unavailable</b> <button type="button" className="cc-btn subtle gr-approve-unavailable" disabled aria-describedby="gr-approval-title">{FORMAL_APPROVAL_TITLE}</button></dd></div>
        </dl>
        {blocked && <p className="gr-blocked-text"><b>Blocked.</b> The recorded risk decision is Blocked. This review cannot override the risk engine, and completing it is never permission to proceed.</p>}
        {!blocked && (d.currentContext ?? d.currentBaseline?.context)?.assessment?.decision === 'REVIEW_REQUIRED' && <p className="pulse-fine">The recorded decision remains Review Required. Completing this review documents follow-up; it is not risk clearance.</p>}
      </div>

      {changed && <div className="gr-changed" role="alert">
        <strong>{contextStatusLabel('CHANGED')}</strong>
        <p>The following stored records changed after the current baseline was captured. The baseline is kept unchanged; review the changes and refresh the context before an outcome can be recorded.</p>
        <ul>{d.contextChanges.map((c, i) => <li key={c.kind + c.subjectId + i}>{changeText(c)}</li>)}</ul>
        {canWrite && actionsFor(r.status).includes('REFRESH_CONTEXT') && !formOpen && <button id="gr-refresh" className="cc-btn primary" onClick={() => { resetSub(); setActionForm({action: 'REFRESH_CONTEXT', reason: '', outcome: ''}); }}>Refresh Review Context</button>}
      </div>}
      {d.contextStatus === 'CURRENT' && <p className="pulse-fine gr-current">Context current: the stored assessment, control mappings and evidence match the baseline captured {stamp(d.currentBaseline?.capturedAt ?? null)}.</p>}
      {d.contextStatus === 'UNAVAILABLE' && <p className="cc-info-strip pulse-warn" role="status">⚠ The current governance context could not be read, so changes cannot be detected. Outcomes cannot be recorded until it can.</p>}

      <dl className="pulse-facts gr-facts">
        <div><dt>Review ID</dt><dd><code>{r.reviewId}</code> <small>(server generated · revision {r.revision})</small></dd></div>
        <div><dt>Review type</dt><dd>{reviewTypeLabel(r.reviewType)}</dd></div>
        <div><dt>AI system</dt><dd>{record.name} <code>{record.id}</code></dd></div>
        <div><dt>Owner · lifecycle</dt><dd>{d.system.owner} · {lifecycleLabel(d.system.lifecycleStage)}</dd></div>
        <div><dt>Requested</dt><dd>{stamp(r.requestedAt)} <small>(server time)</small></dd></div>
        <div><dt>Submitted</dt><dd>{stamp(r.submittedAt)}</dd></div>
        <div><dt>Completed</dt><dd>{stamp(r.completedAt)}</dd></div>
        <div><dt>Requested / reviewed by</dt><dd>{ACTOR_LIMITATION}</dd></div>
      </dl>
      <div className="gr-text"><h5>Purpose</h5><p className="reg-prewrap">{r.purpose}</p><h5>Justification</h5><p className="reg-prewrap">{r.justification}</p>
        {r.outcome && <><h5>Outcome and decision rationale</h5><p><b>{outcomeLabel(r.outcome)}</b> — no authorization conferred.</p><p className="reg-prewrap">{r.outcomeRationale}</p></>}</div>

      <div className="gr-actions" role="group" aria-labelledby="gr-actions-title">
        <h5 id="gr-actions-title">Review actions</h5>
        {retired ? <p className="pulse-fine gc-readonly">This AI system is retired: its reviews are read-only. Existing records and history remain available.</p>
          : r.status === 'REVIEW_COMPLETED' || r.status === 'CLOSED_WITHOUT_ENDORSEMENT' ? <p className="pulse-fine">This review is final. Its outcome and history cannot be modified; create a new review if further governance evaluation is required.</p>
          : actionForm ? actionPanel
          : !formOpen && <div className="cc-buttons">
            {actions.map(a => <button key={a} id={`gr-act-${a}`} className={a === 'CLOSE_WITHOUT_ENDORSEMENT' ? 'cc-btn subtle' : 'cc-btn primary'} disabled={!canWrite || ((a === 'COMPLETE_REVIEW' || a === 'CLOSE_WITHOUT_ENDORSEMENT') && d.contextStatus !== 'CURRENT')}
              onClick={() => { resetSub(); setActionForm({action: a, reason: '', outcome: ''}); }}>{ACTION_DEFS[a].label}</button>)}
            {(r.status === 'IN_REVIEW') && d.contextStatus !== 'CURRENT' && <span className="pulse-fine">Outcomes can be recorded only when the review context is current.</span>}
          </div>}
      </div>

      <div className="gr-findings" role="group" aria-labelledby="gr-findings-title">
        <h5 id="gr-findings-title">Review findings</h5>
        <p className="pulse-fine">{d.findingCounts.total} recorded · {d.findingCounts.open} open · {d.findingCounts.remediationDeclared} remediation declared (unverified) · {d.findingCounts.withdrawn} withdrawn</p>
        {findingForm ? findingPanel : canWrite && findingsAllowed && !formOpen && <button id="gr-add-finding" className="cc-btn primary" onClick={() => { resetSub(); setFindingForm(EMPTY_FINDING); }}>Record finding</button>}
        {(r.status === 'DRAFT' || r.status === 'SUBMITTED') && <p className="pulse-fine">Findings can be recorded once the review is In Review.</p>}
        {d.findings.length === 0 ? <p className="cc-empty chg-empty">No findings have been recorded in this review.</p>
          : <ul className="gr-finding-list">{d.findings.map(f => <li key={f.findingId} className="gr-finding">
            <div className="gr-finding-head"><b>{findingCategoryLabel(f.category)}</b><span className={`gr-pill gr-pr-${f.priority.toLowerCase()}`}>{PRIORITY_LABELS[f.priority]} priority</span><span className={`gr-pill gr-fs-${f.status.toLowerCase()}`}>{findingStatusLabel(f.status)}</span><code>{f.findingId}</code></div>
            <p className="reg-prewrap">{f.description}</p>
            <p className="pulse-fine"><b>Follow-up:</b> {f.followUpAction} · <b>Responsible:</b> {f.responsibleParty ?? 'Not declared'} · recorded {stamp(f.recordedAt)}{f.statusReason && <> · <b>Status note:</b> {f.statusReason}</>}</p>
            {statusPanel(f) || (canWrite && findingStatusAllowed && !formOpen && FINDING_TRANSITIONS[f.status].length > 0 && <button id={`gr-fs-open-${f.findingId}`} className="cc-btn text" onClick={() => { resetSub(); setStatusForm({findingId: f.findingId, from: f.status, to: '', reason: ''}); }} aria-label={`Change status of finding ${f.findingId}`}>Change status</button>)}
          </li>)}</ul>}
      </div>

      {d.currentBaseline ? <>
        {baselineView(d.currentBaseline, d.currentBaseline.baselineId === d.originalBaseline?.baselineId ? 'Recorded review baseline' : 'Current review baseline (after refresh)')}
        {d.originalBaseline && d.originalBaseline.baselineId !== d.currentBaseline.baselineId && <details className="gr-original"><summary>Original submission baseline {d.originalBaseline.baselineId} (retained, {d.baselineCount} baselines recorded)</summary>{baselineView(d.originalBaseline, 'Original submission baseline')}</details>}
      </> : <div className="gr-context-preview" role="group" aria-labelledby="gr-draft-ctx"><h5 id="gr-draft-ctx">Governance context (captured on submission)</h5>{contextSummary(d.currentContext)}</div>}

      <nav className="gr-nav" aria-label="Related governance records">
        <span>Inspect underlying records:</span>
        <button className="cc-btn text" onClick={() => jump('ra-title')}>Risk assessments →</button>
        <button className="cc-btn text" onClick={() => jump('gc-section-title')}>Governance controls →</button>
        <button className="cc-btn text" onClick={() => jump('ev-section-title')}>Evidence management →</button>
        {onBackToRegistry && <button className="cc-btn text" onClick={onBackToRegistry}>AI Registry →</button>}
      </nav>

      <h5 id="gr-history-title">Review history</h5>
      {d.events.length > 0 && <ScrollRegion label="Review history table"><table className="cc-table chg-table gr-history">
        <caption className="cc-sr">History of governance review {r.reviewId}, newest first</caption>
        <thead><tr><th scope="col">DATE / TIME</th><th scope="col">EVENT</th><th scope="col">DETAILS</th><th scope="col">REASON / RATIONALE</th></tr></thead>
        <tbody>{d.events.map(e => <tr key={e.eventId}>
          <td><time dateTime={e.recordedAt}>{stamp(e.recordedAt)}</time><small>{e.eventId}</small></td>
          <td>{EVENT_LABELS[e.eventType]}<small>revision {e.resultingRevision}</small></td>
          <td>{e.findingId ? <>{e.previousStatus ? `${findingStatusLabel(e.previousStatus)} → ` : ''}{findingStatusLabel(e.newStatus ?? '')}<small>{e.findingId}</small></>
            : <>{e.previousStatus ? `${statusLabel(e.previousStatus)} → ` : ''}{statusLabel(e.newStatus ?? '')}{e.outcome && <small>Outcome: {outcomeLabel(e.outcome)}</small>}{e.baselineId && <small>Baseline {e.baselineId}</small>}</>}</td>
          <td className="reg-prewrap">{e.reason ?? <span className="mon-muted">—</span>}</td>
        </tr>)}</tbody>
      </table></ScrollRegion>}
      {d.page.total > d.events.length && <p className="pulse-fine">Showing the {d.events.length} most recent of {d.page.total} recorded events.</p>}
      <p className="pulse-fine">Stored in the local SQLite registry, newest first. An application record, not a tamper-proof or audit-certified log; no authenticated actor is recorded.</p>
    </>}
  </div>;

  return <section className="chg-history gr-section" aria-labelledby="gr-section-title">
    <h3 id="gr-section-title" tabIndex={-1}>Governance review</h3>
    <p className="pulse-fine">Structured, persistent review of this system’s recorded risk assessment, control mappings and evidence. A review documents findings and a non-authorizing outcome; it never changes the risk decision, authorization, mappings or evidence.</p>
    {approvalNote}
    {confirmation && <div ref={confirmRef} tabIndex={-1} className="cc-info-strip cc-risk-confirm reg-saved gr-confirm" role="status">✓ {confirmation.text} Risk decision and authorization are unchanged.</div>}
    {list.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {list.message} No reviews are shown. <button className="cc-btn text" onClick={() => { setList({phase: 'loading', data: null, message: ''}); void loadList(); }}>Retry</button></div>}
    {data && <div className="gc-summary gr-summary" role="group" aria-label="Governance review summary">
      <span><strong>{counts.total}</strong> Reviews{data.total > records.length && <small>{records.length} shown of {data.total}</small>}</span>
      <span><strong>{counts.open}</strong> Open<small>{active ? statusLabel(active.status) : 'none open'}</small></span>
      <span><strong>{counts.changesRequested}</strong> Awaiting changes</span>
      <span><strong>{counts.attention}</strong> Requiring attention<small>context changed or changes requested</small></span>
      <span><strong>{counts.completed}</strong> Completed / closed<small>no authorization conferred</small></span>
    </div>}

    {mode?.kind === 'detail' ? workspace : form || <>
      {retired ? <p className="pulse-fine gc-readonly">Retired systems are read-only: existing reviews and their history remain available, but new reviews cannot be created.</p>
        : active ? <p className="pulse-fine">An open review exists ({active.title}). Complete or close it before creating another. <button className="cc-btn text" onClick={() => openDetail(active.reviewId, openBtnId(active))}>Open the active review →</button></p>
        : <>{list.phase === 'loading' && !data ? <p className="pulse-fine" role="status">Loading governance reviews…</p> : null}
          <button id="gr-create-open" className="cc-btn primary" disabled={list.phase !== 'ready'} onClick={openCreate}>Create Review</button></>}
    </>}

    {data && mode?.kind !== 'detail' && mode?.kind !== 'create' && (records.length === 0
      ? <p className="cc-empty chg-empty">No governance reviews have been recorded for this system yet.{ctx && !ctx.assessment ? ' No risk assessment is recorded either.' : ''}</p>
      : <ScrollRegion label="Governance reviews table"><table className="cc-table chg-table gr-list">
        <caption className="cc-sr">Governance reviews of {record.name}, newest first</caption>
        <thead><tr><th scope="col">REVIEW</th><th scope="col">STATUS</th><th scope="col">BASELINE DECISION</th><th scope="col">CONTEXT</th><th scope="col">FINDINGS</th><th scope="col"><span className="cc-sr">Actions</span></th></tr></thead>
        <tbody>{records.map(x => <tr key={x.reviewId}>
          <td><div className="gc-control"><code>{x.reviewId}</code><b>{x.title}</b><small>{reviewTypeLabel(x.reviewType)} · requested {stamp(x.requestedAt)}</small></div></td>
          <td><span className={`gr-pill gr-st-${x.status.toLowerCase()}`}>{statusLabel(x.status)}</span>{x.outcome && <small className="gr-cell-note">{outcomeLabel(x.outcome)}</small>}</td>
          <td>{x.baselineAssessment ? badge(x.baselineAssessment.decision) : x.status === 'DRAFT' ? <span className="mon-muted">Not captured</span> : badge('Not Assessed')}</td>
          <td><span className={`gr-pill gr-ctx-${x.contextStatus.toLowerCase()}`}>{x.contextStatus === 'CHANGED' ? 'Context changed' : contextStatusLabel(x.contextStatus)}</span>{x.contextStatus === 'CHANGED' && <small className="gr-cell-note">{x.contextChangeCount} change(s) · review required</small>}</td>
          <td>{x.findingCounts.total}<small className="gr-cell-note">{x.findingCounts.open} open</small></td>
          <td><button id={openBtnId(x)} className="cc-btn text" onClick={() => openDetail(x.reviewId, openBtnId(x))} aria-label={`Open review ${x.reviewId} (${x.title})`}>Open review</button></td>
        </tr>)}</tbody>
      </table></ScrollRegion>)}
    {data && data.integrity.unreadableRecords > 0 && <p className="pulse-fine" role="status">{data.integrity.unreadableRecords} stored review record(s) could not be read and were skipped; they are not shown or reconstructed.</p>}
  </section>;
}
