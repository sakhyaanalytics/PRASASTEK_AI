import {useEffect, useRef, useState, type FormEvent} from 'react';
import {apiRequest} from './apiClient.mjs';
import {
  allowedNextStages, CHANGE_REASON_LIMITS, classifyChangeOutcome, FIELD_LIMITS, lifecycleLabel, registrySystemPath,
  toLifecycleRequest, toOwnershipRequest, validateLifecycleDraft, validateOwnershipDraft,
} from './registrationClient.mjs';
import type {ChangeOutcome, ChangeType, RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-11 — inline editor for one ownership or lifecycle change of a locally registered system.
// The server is authoritative: it validates, checks the transition against the stored stage, checks
// the revision this screen was opened at (409 if the system changed since), and generates the change
// id and time. One Save action sends at most one request (in-flight lock), with a submission key so
// a repeated delivery is stored once. No identity, approval, risk or evidence is entered or implied.

function newSubmissionKey(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

type Saved = Extract<ChangeOutcome, {ok: true}>;
interface Props {
  kind: ChangeType;
  record: RegisteredSystem;
  revision: number;
  onCancel: () => void;
  onSaved: (result: Saved) => void;
  /** Called when the server reports the system changed since this screen loaded it (or the outcome is unknown). */
  onStale: () => void;
}

export default function SystemChangeEditor({kind, record, revision, onCancel, onSaved, onStale}: Props) {
  const ownership = kind === 'OWNERSHIP';
  const prefix = ownership ? 'own' : 'stage';
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submissionKey = useRef(newSubmissionKey());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const options = allowedNextStages(record.lifecycleStage);
  const valueField = ownership ? 'owner' : 'lifecycleStage';
  const valueLabel = ownership ? 'New business owner / responsible team' : 'New lifecycle stage';

  useEffect(() => { mounted.current = true; headingRef.current?.focus(); return () => { mounted.current = false; }; }, []);

  function edit(field: 'value' | 'reason', next: string) {
    if (field === 'value') setValue(next); else setReason(next);
    // Edited details are a new save action: a fresh key prevents the server treating it as a replay.
    submissionKey.current = newSubmissionKey();
    const key = field === 'value' ? valueField : 'reason';
    if (errors[key]) setErrors(e => { const n = {...e}; delete n[key]; return n; });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const found = ownership
      ? validateOwnershipDraft({owner: value, reason}, record.owner)
      : validateLifecycleDraft({lifecycleStage: value, reason}, record.lifecycleStage);
    setFormError('');
    if (Object.keys(found).length) { setErrors(found); requestAnimationFrame(() => summaryRef.current?.focus()); return; }
    lock.current = true;
    setBusy(true);
    setErrors({});
    try {
      const body = ownership ? toOwnershipRequest({owner: value, reason}, revision, submissionKey.current) : toLifecycleRequest({lifecycleStage: value, reason}, revision, submissionKey.current);
      const outcome = await apiRequest<unknown>(registrySystemPath(record.id, ownership ? 'ownership' : 'lifecycle'), body);
      const result = classifyChangeOutcome(outcome, record.id, kind);
      if (!mounted.current) return;
      if (result.ok) { onSaved(result); return; }
      setErrors(result.fieldErrors);
      if (result.reason === 'stale') {
        setFormError(`${result.message} The latest details have been reloaded; review them before saving again.`);
        submissionKey.current = newSubmissionKey();
        onStale();
      } else if (result.reason === 'invalid' || result.reason === 'network') {
        setFormError(result.message);
        onStale();
      } else setFormError(result.message);
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const id = (f: string) => `${prefix}-${f}`;
  const describedBy = (f: string, hint: boolean) => [hint ? `${id(f)}-hint` : '', errors[f] ? `${id(f)}-error` : ''].filter(Boolean).join(' ') || undefined;
  const fieldError = (f: string) => errors[f] ? <span id={`${id(f)}-error`} className="reg-error">{errors[f]}</span> : null;
  const listed = [valueField, 'reason'].filter(f => errors[f]);
  const extra = Object.entries(errors).filter(([k]) => k !== valueField && k !== 'reason');
  const title = ownership ? 'Edit ownership' : 'Change lifecycle stage';

  return <div className="chg-editor" role="group" aria-labelledby={id('title')}>
    <h4 id={id('title')} ref={headingRef} tabIndex={-1}>{title}</h4>
    {(listed.length > 0 || formError || extra.length > 0) && <div ref={summaryRef} tabIndex={-1} className="reg-summary chg-summary" role="alert">
      <strong>{formError || 'Please correct the highlighted fields.'}</strong>
      {(listed.length > 0 || extra.length > 0) && <ul>{listed.map(f => <li key={f}><a href={`#${id(f)}`} onClick={ev => { ev.preventDefault(); document.getElementById(id(f))?.focus(); }}>{f === 'reason' ? 'Reason for change' : valueLabel}: {errors[f]}</a></li>)}{extra.map(([k, m]) => <li key={k}>{m}</li>)}</ul>}
    </div>}
    <form className="cc-form reg-form chg-form" onSubmit={save} noValidate>
      {ownership
        ? <label htmlFor={id(valueField)}>{valueLabel} <span aria-hidden="true">*</span>
          <input id={id(valueField)} value={value} maxLength={FIELD_LIMITS.owner.max} required aria-required="true" aria-invalid={!!errors[valueField]} aria-describedby={describedBy(valueField, true)} autoComplete="off" disabled={busy} onChange={e => edit('value', e.target.value)}/>
          <span id={`${id(valueField)}-hint`} className="reg-hint">Text entered here is a name or team, not a verified user identity.</span>{fieldError(valueField)}</label>
        : <label htmlFor={id(valueField)}>{valueLabel} <span aria-hidden="true">*</span>
          <select id={id(valueField)} value={value} required aria-required="true" aria-invalid={!!errors[valueField]} aria-describedby={describedBy(valueField, true)} disabled={busy} onChange={e => edit('value', e.target.value)}>
            <option value="">Select a stage…</option>{options.map(s => <option key={s} value={s}>{lifecycleLabel(s)}</option>)}
          </select>
          <span id={`${id(valueField)}-hint`} className="reg-hint">Permitted from {lifecycleLabel(record.lifecycleStage)}: {options.map(lifecycleLabel).join(', ')}. A lifecycle stage is a classification only; it does not grant governance approval.</span>{fieldError(valueField)}</label>}
      <label htmlFor={id('reason')}>Reason for change <span aria-hidden="true">*</span>
        <textarea id={id('reason')} value={reason} maxLength={CHANGE_REASON_LIMITS.max} required aria-required="true" aria-invalid={!!errors.reason} aria-describedby={describedBy('reason', true)} disabled={busy} onChange={e => edit('reason', e.target.value)}/>
        <span id={`${id('reason')}-hint`} className="reg-hint">Recorded in the change history ({CHANGE_REASON_LIMITS.min}–{CHANGE_REASON_LIMITS.max} characters) · {reason.length} / {CHANGE_REASON_LIMITS.max}</span>{fieldError('reason')}</label>
      <div className="cc-buttons reg-actions">
        <button type="button" className="cc-btn subtle" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="cc-btn primary" disabled={busy}>{busy ? 'Saving…' : ownership ? 'Save ownership' : 'Save lifecycle stage'}</button>
      </div>
      {busy && <span className="cc-sr" role="status">Saving change…</span>}
    </form>
  </div>;
}
