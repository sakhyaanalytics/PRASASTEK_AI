import {useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {apiRequest} from './apiClient.mjs';
import {decisionLabel} from './assessmentHistoryClient.mjs';
import {lifecycleLabel, systemTypeLabel} from './registrationClient.mjs';
import type {RegisteredSystem} from './registrationClient.d.mts';
import {
  assessmentPath, BASIS_LIMITS, classifyAssessmentListOutcome, classifyAssessOutcome, CONTROL_OPTIONS, factLabel, gateLabel, LATEST_RECORDED,
  LEGAL_OPTIONS, PROVENANCE_LABELS, toAssessmentRequest, validateAssessmentDraft,
} from './registeredAssessmentClient.mjs';
import type {AssessmentListResponse, RegisteredAssessment} from './registeredAssessmentClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-12 — risk assessment of a locally registered AI system, inside its detail view.
// Registration metadata establishes no risk facts, so the assessor declares legal applicability and
// critical-control status with a written basis; the server supplies authorization UNKNOWN (no
// authorization record exists) and runs the existing deterministic evaluator. Results and history
// come only from the server's stored records. One Run action sends at most one request (in-flight
// lock + submission key). All values render as React text nodes.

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
  return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'});
};

export type AssessmentStatusState = {phase: 'loading' | 'error'; latest: null} | {phase: 'ready'; latest: RegisteredAssessment | null};
type ListState = {phase: 'loading' | 'ready' | 'error'; data: AssessmentListResponse | null; message: string};
interface Props {
  record: RegisteredSystem;
  /** Registry revision the detail view loaded (sent as expectedRevision); null until loaded. */
  revision: number | null;
  badge: (value: string) => ReactNode;
  /** Reports the derived assessment status (from stored records only) to the detail summary. */
  onStatus: (s: AssessmentStatusState) => void;
  /** A new assessment was recorded (e.g. to refresh the registry list status). */
  onAssessed?: () => void;
  /** The server reports the system changed since the detail was loaded. */
  onStale: () => void;
}

export default function RegisteredSystemAssessment({record, revision, badge, onStatus, onAssessed, onStale}: Props) {
  const systemId = record.id;
  const [list, setList] = useState<ListState>({phase: 'loading', data: null, message: ''});
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({legalApplicability: '', controlStatus: '', basis: ''});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{text: string; n: number} | null>(null);
  const lock = useRef(false);
  const submissionKey = useRef(newSubmissionKey());
  const request = useRef(0);
  const mounted = useRef(true);
  const formHeading = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef(onStatus);
  useEffect(() => { statusRef.current = onStatus; }, [onStatus]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const load = useCallback(() => {
    // Initial state is 'loading' (the component is keyed by system id); a manual Retry sets it explicitly.
    const n = ++request.current;
    return apiRequest<unknown>(assessmentPath(systemId)).then(outcome => {
      if (!mounted.current || n !== request.current) return;
      const r = classifyAssessmentListOutcome(outcome, systemId);
      // A failed re-read never keeps showing earlier records as if they were current.
      if (r.ok) { setList({phase: 'ready', data: r.result, message: ''}); statusRef.current({phase: 'ready', latest: r.result.records[0] ?? null}); }
      else { setList({phase: 'error', data: null, message: r.message}); statusRef.current({phase: 'error', latest: null}); }
    });
  }, [systemId]);
  useEffect(() => { statusRef.current({phase: 'loading', latest: null}); void load(); }, [load]);
  useEffect(() => { if (open) formHeading.current?.focus(); }, [open]);
  useEffect(() => { if (confirmation) confirmRef.current?.focus(); }, [confirmation]);

  const retired = record.lifecycleStage === 'RETIRED';
  const latest = list.data?.records[0] ?? null;
  const canAssess = !retired && list.phase === 'ready' && revision !== null && !open;

  function edit(field: 'legalApplicability' | 'controlStatus' | 'basis', value: string) {
    setDraft(d => ({...d, [field]: value}));
    // Edited details are a new action: a fresh key prevents the server treating it as a replay.
    submissionKey.current = newSubmissionKey();
    if (errors[field]) setErrors(e => { const n = {...e}; delete n[field]; return n; });
  }
  function startAssessment() {
    setConfirmation(null); setErrors({}); setFormError('');
    setDraft({legalApplicability: '', controlStatus: '', basis: ''});
    submissionKey.current = newSubmissionKey();
    setOpen(true);
  }
  function cancel() { setOpen(false); requestAnimationFrame(() => document.getElementById('ra-assess')?.focus()); }

  async function run(e: FormEvent) {
    e.preventDefault();
    if (lock.current || revision === null) return;
    const found = validateAssessmentDraft(draft);
    setFormError('');
    if (Object.keys(found).length) { setErrors(found); requestAnimationFrame(() => summaryRef.current?.focus()); return; }
    lock.current = true;
    setBusy(true);
    setErrors({});
    try {
      const outcome = await apiRequest<unknown>(assessmentPath(systemId), toAssessmentRequest(draft, revision, submissionKey.current));
      const r = classifyAssessOutcome(outcome, systemId);
      if (!mounted.current) return;
      if (r.ok) {
        const a = r.assessment;
        setOpen(false);
        setConfirmation(c => ({text: `${r.replayed ? 'Assessment already recorded' : 'Assessment recorded'}: ${decisionLabel(a.decision)} (${a.decision}) under policy ${a.policyVersion} · event ${a.eventId}.`, n: (c?.n ?? 0) + 1}));
        void load();
        onAssessed?.();
        return;
      }
      setErrors(r.fieldErrors);
      if (r.reason === 'stale') { setFormError(`${r.message} The latest details have been reloaded; review them before running the assessment again.`); submissionKey.current = newSubmissionKey(); onStale(); }
      else if (r.reason === 'invalid' || r.reason === 'network') { setFormError(r.message); void load(); }
      else setFormError(r.message);
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const describedBy = (f: string) => [`ra-${f}-hint`, errors[f] ? `ra-${f}-error` : ''].filter(Boolean).join(' ');
  const fieldError = (f: string) => errors[f] ? <span id={`ra-${f}-error`} className="reg-error">{errors[f]}</span> : null;
  const LABELS: Record<string, string> = {legalApplicability: 'Legal applicability', controlStatus: 'Control status', basis: 'Assessment basis'};
  const radios = (field: 'legalApplicability' | 'controlStatus', options: typeof LEGAL_OPTIONS, legend: string, hint: string) =>
    <fieldset className="ra-fieldset" aria-describedby={describedBy(field)} aria-invalid={!!errors[field]}>
      <legend>{legend} <span aria-hidden="true">*</span></legend>
      {options.map(o => <label key={o.value} className="ra-radio"><input type="radio" name={`ra-${field}`} id={`ra-${field}-${o.value}`} value={o.value} checked={draft[field] === o.value} disabled={busy} onChange={() => edit(field, o.value)}/> <span><b>{o.label}</b><small>{o.hint}</small></span></label>)}
      <span id={`ra-${field}-hint`} className="reg-hint">{hint}</span>{fieldError(field)}
    </fieldset>;

  return <section className="chg-history ra-section" aria-labelledby="ra-title">
    <h3 id="ra-title" tabIndex={-1}>Risk assessment</h3>
    <p className="pulse-fine">Runs the existing deterministic three-gate evaluation used in Risk &amp; Controls. Registration details do not establish legal, control or authorization facts, so they are declared here and recorded as unverified. The decision is not a formal risk tier, a governance approval or a compliance determination.</p>
    <div className="ra-status"><span>Assessment status</span>{list.phase === 'ready' ? <b>{latest ? LATEST_RECORDED : 'No completed assessment is recorded for this system.'}</b> : list.phase === 'error' ? <b>Unavailable</b> : <b>Loading…</b>}</div>
    {confirmation && <div ref={confirmRef} tabIndex={-1} className="cc-info-strip cc-risk-confirm reg-saved ra-confirm" role="status">✓ {confirmation.text} Lifecycle, ownership and authorization are unchanged.</div>}

    {open && revision !== null
      ? <div className="chg-editor ra-editor" role="group" aria-labelledby="ra-form-title">
        <h4 id="ra-form-title" ref={formHeading} tabIndex={-1}>Assess AI system</h4>
        <dl className="ra-context">
          <div><dt>AI system</dt><dd>{record.name} <code>{record.id}</code></dd></div>
          <div><dt>Type</dt><dd>{systemTypeLabel(record.systemType)}</dd></div>
          <div><dt>Owner / team</dt><dd>{record.owner}</dd></div>
          <div><dt>Business domain</dt><dd>{record.domain}</dd></div>
          <div><dt>Lifecycle stage</dt><dd>{lifecycleLabel(record.lifecycleStage)} <small>(revision {revision})</small></dd></div>
        </dl>
        {(Object.keys(errors).length > 0 || formError) && <div ref={summaryRef} tabIndex={-1} className="reg-summary chg-summary" role="alert">
          <strong>{formError || 'Please correct the highlighted fields.'}</strong>
          {Object.keys(errors).length > 0 && <ul>{Object.entries(errors).map(([k, m]) => <li key={k}>{LABELS[k] ? `${LABELS[k]}: ` : ''}{m}</li>)}</ul>}
        </div>}
        <form className="cc-form reg-form chg-form ra-form" onSubmit={run} noValidate>
          {radios('legalApplicability', LEGAL_OPTIONS, 'Legal applicability (declared)', 'Your declaration about whether the intended use is legally permitted. Recorded as declared by the assessor, not as verified evidence.')}
          {radios('controlStatus', CONTROL_OPTIONS, 'Status of critical controls (declared)', 'Your declaration about critical-control results. Recorded as declared by the assessor; no control test result is created.')}
          <div className="ra-server-fact"><b>Authorization status: Unknown</b> <small>Set by the server. No governance authorization record exists for locally registered systems, so this assessment cannot result in Eligible for approval.</small></div>
          <label htmlFor="ra-basis">Assessment basis <span aria-hidden="true">*</span>
            <textarea id="ra-basis" value={draft.basis} maxLength={BASIS_LIMITS.max} required aria-required="true" aria-invalid={!!errors.basis} aria-describedby={describedBy('basis')} disabled={busy} onChange={e => edit('basis', e.target.value)}/>
            <span id="ra-basis-hint" className="reg-hint">What the declarations are based on ({BASIS_LIMITS.min}–{BASIS_LIMITS.max} characters, synthetic information only) · {draft.basis.length} / {BASIS_LIMITS.max}</span>{fieldError('basis')}</label>
          <div className="cc-buttons reg-actions">
            <button type="button" className="cc-btn subtle" onClick={cancel} disabled={busy}>Cancel</button>
            <button type="submit" className="cc-btn primary" disabled={busy}>{busy ? 'Running assessment…' : 'Run assessment'}</button>
          </div>
          {busy && <span className="cc-sr" role="status">Running the deterministic assessment…</span>}
        </form>
      </div>
      : retired
        ? <p className="pulse-fine ra-unsupported">Retired systems cannot be assessed in this demonstration. Earlier assessments remain in the history below.</p>
        : <>{list.phase !== 'ready' || revision === null ? <p className="pulse-fine">{list.phase === 'error' ? 'Assessment is unavailable until the recorded assessments load.' : 'Loading recorded assessments…'}</p> : null}
          <button id="ra-assess" className="cc-btn primary" disabled={!canAssess} onClick={startAssessment}>{latest ? 'Reassess' : 'Assess AI System'}</button></>}

    {list.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {list.message} No assessments are shown. <button className="cc-btn text" onClick={() => { setList({phase: 'loading', data: null, message: ''}); void load(); }}>Retry</button></div>}

    {latest && <div className="ra-latest" aria-labelledby="ra-latest-title">
      <h4 id="ra-latest-title">{LATEST_RECORDED}</h4>
      <dl className="pulse-facts ra-facts">
        <div><dt>Decision</dt><dd>{badge(latest.decision)} <span>{decisionLabel(latest.decision)}</span></dd></div>
        <div><dt>Policy version</dt><dd><code>{latest.policyVersion}</code></dd></div>
        <div><dt>Assessed</dt><dd><time dateTime={latest.recordedAt}>{stamp(latest.recordedAt)}</time> <small>(server time · {latest.recordedAt})</small></dd></div>
        <div><dt>Event ID</dt><dd><code className="ra-event">{latest.eventId}</code></dd></div>
        <div><dt>Engine explanation</dt><dd>Legal gate: {gateLabel(latest.legalGate)} · Control gate: {gateLabel(latest.controlGate)} · Authorization gate: {gateLabel(latest.authorizationGate)}</dd></div>
        <div><dt>Data provenance</dt><dd><ul className="ra-prov">
          <li>Legal applicability: <b>{factLabel(latest.facts.legalApplicability)}</b> — {PROVENANCE_LABELS[latest.factProvenance.legalApplicability]}</li>
          <li>Control status: <b>{factLabel(latest.facts.controlStatus)}</b> — {PROVENANCE_LABELS[latest.factProvenance.controlStatus]}</li>
          <li>Authorization status: <b>{factLabel(latest.facts.authorizationStatus)}</b> — {PROVENANCE_LABELS[latest.factProvenance.authorizationStatus]}</li>
        </ul></dd></div>
        <div><dt>Assessment basis</dt><dd className="reg-prewrap">{latest.basis}</dd></div>
        <div><dt>Assessed record</dt><dd>{latest.assessedSystem.name} · {systemTypeLabel(latest.assessedSystem.systemType)} · {latest.assessedSystem.owner} · {lifecycleLabel(latest.assessedSystem.lifecycleStage)} <small>(registry revision {latest.assessedSystem.revision})</small></dd></div>
        <div><dt>Assessed by</dt><dd>Not recorded <small>(no verified identity in this demonstration)</small></dd></div>
      </dl>
    </div>}

    <h4 id="ra-history-title">Assessment history</h4>
    <p className="pulse-fine">Completed assessments stored in the Persistent Local Governance History (local SQLite), newest first. Reassessing adds a record; earlier records are kept.</p>
    {list.phase === 'loading' && !list.data && <p className="pulse-fine" role="status">Loading recorded assessments…</p>}
    {list.data && (list.data.records.length === 0
      ? <p className="cc-empty chg-empty">No completed assessments have been recorded for this system.</p>
      : <ScrollRegion label="Assessment history table"><table className="cc-table chg-table ra-table">
        <caption className="cc-sr">Assessment history for {record.name}, newest first</caption>
        <thead><tr><th scope="col">DATE / TIME</th><th scope="col">DECISION</th><th scope="col">POLICY</th><th scope="col">DECLARED FACTS</th><th scope="col">EVENT ID</th></tr></thead>
        <tbody>{list.data.records.map(a => <tr key={a.eventId}>
          <td><time dateTime={a.recordedAt}>{stamp(a.recordedAt)}</time><small>{a.recordedAt}</small></td>
          <td>{badge(a.decision)}</td>
          <td><code>{a.policyVersion}</code></td>
          <td>Legal: {factLabel(a.facts.legalApplicability)} · Controls: {factLabel(a.facts.controlStatus)} · Authorization: {factLabel(a.facts.authorizationStatus)}</td>
          <td><code className="ra-event">{a.eventId}</code></td>
        </tr>)}</tbody>
      </table></ScrollRegion>)}
    {list.data && list.data.page.total > list.data.records.length && <p className="pulse-fine">Showing the {list.data.records.length} most recent of {list.data.page.total} recorded assessments.</p>}
    {list.data && list.data.integrity.unreadableRecords > 0 && <p className="pulse-fine" role="status">{list.data.integrity.unreadableRecords} stored assessment(s) could not be read and were skipped; they are not shown or reconstructed.</p>}
  </section>;
}
