import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {apiRequest} from './apiClient.mjs';
import {decisionLabel} from './assessmentHistoryClient.mjs';
import type {RegisteredSystem} from './registrationClient.d.mts';
import {classifyMappingListOutcome, contextStatusDetail, contextStatusLabel, mappingsPath, REVIEW_REQUIRED} from './controlMappingClient.mjs';
import type {AssessmentContext, ControlMapping} from './controlMappingClient.d.mts';
import {assessmentPath, classifyAssessmentListOutcome} from './registeredAssessmentClient.mjs';
import type {RegisteredAssessment} from './registeredAssessmentClient.d.mts';
import {
  ACCEPT_ATTRIBUTE, bytesToBase64, CATEGORY_OPTIONS, categoryLabel, classifyEvidenceHistoryOutcome, classifyEvidenceListOutcome, classifyEvidenceSaveOutcome,
  classifyIntegrityOutcome, downloadEvidence, evidenceCounts, evidenceDownloadPath, evidenceHistoryPath, evidenceItemPath, evidencePath, EVENT_LABELS,
  formatBytes, integrityCheckPath, INTEGRITY_EXPLANATION, integrityLabel, MAX_FILE_BYTES, mediaTypeForFileName, sha256Hex, statusLabel, SUPPORTED_TYPES_TEXT,
  TEXT_LIMITS, toSubmitRequest, VALIDATION_LABEL, validateEvidenceDraft, validateLifecycleDraft,
} from './evidenceClient.mjs';
import type {EvidenceDraft, EvidenceHistoryResponse, EvidenceListResponse, EvidenceRecord, IntegrityCheck} from './evidenceClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-14 — Evidence Management section of a locally registered AI system. Submit a real file
// (bytes are sent to the API, which stores them with a server-computed SHA-256 digest), associate it
// with one of this system's control mappings and/or recorded assessments, review the register, open
// details, download the original artifact, run an integrity check and record an administrative
// lifecycle change. Every value shown comes from validated server records. Submitted evidence is never
// shown as verified, approved, compliant or effective, and submitting it changes no control mapping,
// risk decision, authorization, lifecycle stage or owner.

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
async function readBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
    fr.onerror = () => reject(fr.error);
    fr.readAsArrayBuffer(file);
  });
}
function saveFile(bytes: Uint8Array, mediaType: string, fileName: string): boolean {
  if (typeof URL.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], {type: mediaType || 'application/octet-stream'}));
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.rel = 'noopener'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
}

const EMPTY: EvidenceDraft = {title: '', description: '', category: '', controlMappingId: '', assessmentEventId: ''};
const LABELS: Record<string, string> = {title: 'Evidence title', description: 'Description', category: 'Category', file: 'File', fileName: 'File', declaredMediaType: 'File type', controlMappingId: 'Control mapping', assessmentEventId: 'Assessment', reason: 'Reason', supersededByEvidenceId: 'Replacement', status: 'Status', serverDecided: 'Request', form: 'Request'};
type Mode = null | {kind: 'create'} | {kind: 'detail'; evidenceId: string};
type Phase = 'idle' | 'reading' | 'uploading';
type Lifecycle = null | {status: 'WITHDRAWN' | 'SUPERSEDED'; reason: string; supersededBy: string};
interface Props {
  record: RegisteredSystem;
  badge: (value: string) => ReactNode;
  /** Changes when the detail view sees a different latest stored assessment (reload mapping context). */
  assessmentKey: string | null;
  /** Reports the loaded evidence records (null when unavailable) to the detail view. */
  onRecords?: (records: EvidenceRecord[] | null) => void;
}

export default function RegisteredSystemEvidence({record, badge, assessmentKey, onRecords}: Props) {
  const systemId = record.id;
  const [list, setList] = useState<{phase: 'loading' | 'ready' | 'error'; data: EvidenceListResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const [mappings, setMappings] = useState<{phase: 'loading' | 'ready' | 'error'; records: ControlMapping[]}>({phase: 'loading', records: []});
  const [assessments, setAssessments] = useState<{phase: 'idle' | 'loading' | 'ready' | 'error'; records: RegisteredAssessment[]}>({phase: 'idle', records: []});
  const [mode, setMode] = useState<Mode>(null);
  const [draft, setDraft] = useState<EvidenceDraft>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [confirmation, setConfirmation] = useState<{text: string; n: number} | null>(null);
  const [history, setHistory] = useState<{phase: 'loading' | 'ready' | 'error'; data: EvidenceHistoryResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const [check, setCheck] = useState<{phase: 'idle' | 'busy' | 'done' | 'error'; result: IntegrityCheck | null; message: string}>({phase: 'idle', result: null, message: ''});
  const [download, setDownload] = useState<{phase: 'idle' | 'busy' | 'done' | 'error'; message: string; matched: boolean | null}>({phase: 'idle', message: '', matched: null});
  const [lifecycle, setLifecycle] = useState<Lifecycle>(null);
  const [lcErrors, setLcErrors] = useState<Record<string, string>>({});
  const [lcError, setLcError] = useState('');
  const [lcBusy, setLcBusy] = useState(false);
  const lock = useRef(false);
  const submissionKey = useRef(newSubmissionKey());
  const lcKey = useRef(newSubmissionKey());
  const listRequest = useRef(0), historyRequest = useRef(0), mappingRequest = useRef(0);
  const mounted = useRef(true);
  const onRecordsRef = useRef(onRecords);
  const fileInput = useRef<HTMLInputElement>(null);
  const formHeading = useRef<HTMLHeadingElement>(null), summaryRef = useRef<HTMLDivElement>(null), confirmRef = useRef<HTMLDivElement>(null), detailHeading = useRef<HTMLHeadingElement>(null), lcSummary = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<string | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onRecordsRef.current = onRecords; }, [onRecords]);

  const loadList = useCallback(() => {
    const n = ++listRequest.current;
    return apiRequest<unknown>(evidencePath(systemId)).then(outcome => {
      if (!mounted.current || n !== listRequest.current) return;
      const r = classifyEvidenceListOutcome(outcome, systemId);
      // A failed re-read never keeps showing earlier records as if they were current.
      setList(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
      onRecordsRef.current?.(r.ok ? r.result.records : null);
    });
  }, [systemId]);
  useEffect(() => { void loadList(); }, [loadList]);

  const loadMappings = useCallback(() => {
    const n = ++mappingRequest.current;
    return apiRequest<unknown>(mappingsPath(systemId)).then(outcome => {
      if (!mounted.current || n !== mappingRequest.current) return;
      const r = classifyMappingListOutcome(outcome, systemId);
      setMappings(r.ok ? {phase: 'ready', records: r.result.records} : {phase: 'error', records: []});
    });
  }, [systemId]);
  // Mapping context (e.g. "review required") is needed only when some evidence links to a mapping;
  // the form and the details view load it on open.
  const needMappings = (list.data?.records ?? []).some(r => r.controlMapping !== null);
  useEffect(() => { if (needMappings) void loadMappings(); }, [needMappings, loadMappings, assessmentKey]);

  const loadAssessments = useCallback(() => {
    setAssessments(a => ({phase: 'loading', records: a.records}));
    return apiRequest<unknown>(assessmentPath(systemId)).then(outcome => {
      if (!mounted.current) return;
      const r = classifyAssessmentListOutcome(outcome, systemId);
      setAssessments(r.ok ? {phase: 'ready', records: r.result.records} : {phase: 'error', records: []});
    });
  }, [systemId]);

  const fetchHistory = useCallback((evidenceId: string) => {
    const n = ++historyRequest.current;
    return apiRequest<unknown>(evidenceHistoryPath(systemId, evidenceId)).then(outcome => {
      if (!mounted.current || n !== historyRequest.current) return;
      const r = classifyEvidenceHistoryOutcome(outcome, systemId, evidenceId);
      setHistory(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  const loadHistory = useCallback((evidenceId: string) => {
    setHistory(h => ({phase: 'loading', data: h.data?.record.evidenceId === evidenceId ? h.data : null, message: ''}));
    return fetchHistory(evidenceId);
  }, [fetchHistory]);

  useEffect(() => { if (mode?.kind === 'create') formHeading.current?.focus(); else if (mode?.kind === 'detail') detailHeading.current?.focus(); }, [mode]);
  useEffect(() => { if (confirmation) confirmRef.current?.focus(); }, [confirmation]);
  useEffect(() => {
    if (mode === null && returnFocus.current) { const id = returnFocus.current; returnFocus.current = null; requestAnimationFrame(() => document.getElementById(id)?.focus()); }
  }, [mode]);

  const data = list.data;
  const records = useMemo(() => data?.records ?? [], [data]);
  const mappingById = useMemo(() => new Map(mappings.records.map(m => [m.mappingId, m])), [mappings.records]);
  const reviewMappings = useMemo(() => new Set(mappings.records.filter(m => REVIEW_REQUIRED.includes(m.contextStatus)).map(m => m.mappingId)), [mappings.records]);
  const counts = evidenceCounts(records, reviewMappings);
  const retired = (data?.system.lifecycleStage ?? record.lifecycleStage) === 'RETIRED';
  const busy = phase !== 'idle';
  const canWrite = !retired && list.phase === 'ready' && mode === null;
  const btnId = (e: EvidenceRecord) => `ev-view-${e.evidenceId}`;
  const mappingText = (link: EvidenceRecord['controlMapping']) => link ? `${link.controlId}` : '—';

  function edit(field: keyof EvidenceDraft, value: string) {
    setDraft(d => ({...d, [field]: value}));
    submissionKey.current = newSubmissionKey(); // edited details are a new action, never a replay
    if (errors[field]) setErrors(e => { const n = {...e}; delete n[field]; return n; });
  }
  function pickFile(f: File | null) {
    setFile(f);
    submissionKey.current = newSubmissionKey();
    setErrors(e => { const n = {...e}; delete n.file; return n; });
    if (f) {
      const pre = validateEvidenceDraft({title: 'xxx', description: '', category: 'OTHER'}, {name: f.name, size: f.size});
      if (pre.file) setErrors(e => ({...e, file: pre.file}));
    }
  }
  function openCreate() {
    returnFocus.current = 'ev-submit-open';
    setConfirmation(null); setErrors({}); setFormError(''); setDraft(EMPTY); setFile(null); setPhase('idle');
    submissionKey.current = newSubmissionKey();
    setMode({kind: 'create'});
    void loadMappings(); void loadAssessments();
  }
  function openDetail(e: EvidenceRecord) {
    returnFocus.current = btnId(e);
    setConfirmation(null);
    setCheck({phase: 'idle', result: null, message: ''});
    setDownload({phase: 'idle', message: '', matched: null});
    setLifecycle(null); setLcErrors({}); setLcError('');
    setMode({kind: 'detail', evidenceId: e.evidenceId});
    void loadHistory(e.evidenceId);
    if (e.controlMapping) void loadMappings();
  }
  function close() { setMode(null); setLifecycle(null); }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current || mode?.kind !== 'create') return;
    const found = validateEvidenceDraft(draft, file ? {name: file.name, size: file.size} : null);
    setFormError('');
    if (Object.keys(found).length) { setErrors(found); requestAnimationFrame(() => summaryRef.current?.focus()); return; }
    const f = file as File;
    const mediaType = mediaTypeForFileName(f.name) as string;
    lock.current = true; setErrors({}); setPhase('reading');
    try {
      let bytes: Uint8Array;
      try { bytes = await readBytes(f); } catch { setFormError('The selected file could not be read. Choose it again.'); requestAnimationFrame(() => summaryRef.current?.focus()); return; }
      if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) { setErrors({file: bytes.length === 0 ? 'The selected file is empty.' : 'The selected file is larger than 5 MiB.'}); requestAnimationFrame(() => summaryRef.current?.focus()); return; }
      const localDigest = await sha256Hex(bytes);
      if (!mounted.current) return;
      setPhase('uploading');
      const outcome = await apiRequest<unknown>(evidencePath(systemId), toSubmitRequest(draft, {fileName: f.name, mediaType, contentBase64: bytesToBase64(bytes)}, submissionKey.current));
      const r = classifyEvidenceSaveOutcome(outcome, systemId);
      if (!mounted.current) return;
      if (r.ok) {
        const digest = localDigest === null ? 'Your browser could not compute a local digest for comparison.' : localDigest === r.record.sha256 ? 'The server digest matches the digest computed in your browser.' : 'Warning: the server digest differs from the digest computed in your browser.';
        returnFocus.current = null;
        setMode(null);
        setConfirmation(n => ({text: `${r.replayed ? 'Already submitted' : 'Evidence submitted'}: ${r.record.title} (${r.record.evidenceId}, ${formatBytes(r.record.sizeBytes)}, SHA-256 ${r.record.sha256.slice(0, 12)}…). ${digest} Status: Submitted — not validated or approved.`, n: (n?.n ?? 0) + 1}));
        void loadList();
        return;
      }
      setErrors(r.fieldErrors);
      setFormError(r.message);
      if (r.reason === 'network' || r.reason === 'invalid' || r.reason === 'conflict') { submissionKey.current = newSubmissionKey(); void loadList(); void loadMappings(); }
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally {
      lock.current = false;
      if (mounted.current) setPhase('idle');
    }
  }

  async function runCheck(evidenceId: string) {
    if (check.phase === 'busy') return;
    setCheck({phase: 'busy', result: null, message: ''});
    const outcome = await apiRequest<unknown>(integrityCheckPath(systemId, evidenceId), {submissionKey: newSubmissionKey()});
    const r = classifyIntegrityOutcome(outcome, systemId, evidenceId);
    if (!mounted.current) return;
    if (r.ok) { setCheck({phase: 'done', result: r.integrity, message: ''}); void fetchHistory(evidenceId); void loadList(); }
    else setCheck({phase: 'error', result: null, message: r.message});
  }

  async function runDownload(rec: EvidenceRecord) {
    if (download.phase === 'busy') return;
    setDownload({phase: 'busy', message: '', matched: null});
    const r = await downloadEvidence(evidenceDownloadPath(systemId, rec.evidenceId));
    if (!mounted.current) return;
    if (!r.ok) { setDownload({phase: 'error', message: r.message, matched: null}); return; }
    const digest = await sha256Hex(r.bytes);
    if (!mounted.current) return;
    const matched = digest === null ? null : digest === rec.sha256;
    const saved = saveFile(r.bytes, r.mediaType, rec.fileName);
    const digestText = matched === null ? 'Your browser could not compute a digest of the downloaded file.' : matched ? 'The SHA-256 digest of the downloaded file matches the recorded digest.' : 'The SHA-256 digest of the downloaded file does NOT match the recorded digest.';
    setDownload({phase: 'done', matched, message: `${saved ? 'Downloaded' : 'Retrieved'} ${rec.fileName} (${formatBytes(r.bytes.length)}). ${digestText}`});
  }

  async function saveLifecycle(e: FormEvent, rec: EvidenceRecord) {
    e.preventDefault();
    if (!lifecycle || lcBusy) return;
    const found = validateLifecycleDraft(lifecycle.status, lifecycle.reason, lifecycle.supersededBy);
    setLcError('');
    if (Object.keys(found).length) { setLcErrors(found); requestAnimationFrame(() => lcSummary.current?.focus()); return; }
    setLcBusy(true); setLcErrors({});
    try {
      const body = {status: lifecycle.status, reason: lifecycle.reason, expectedRevision: rec.revision, submissionKey: lcKey.current, ...(lifecycle.status === 'SUPERSEDED' ? {supersededByEvidenceId: lifecycle.supersededBy} : {})};
      const outcome = await apiRequest<unknown>(evidenceItemPath(systemId, rec.evidenceId), body, {method: 'PATCH'});
      const r = classifyEvidenceSaveOutcome(outcome, systemId);
      if (!mounted.current) return;
      if (r.ok) {
        setLifecycle(null);
        setConfirmation(n => ({text: `${r.replayed ? 'Already recorded' : 'Status changed'}: ${r.record.evidenceId} is now ${statusLabel(r.record.status)} (revision ${r.record.revision}). The stored file was not deleted or changed.`, n: (n?.n ?? 0) + 1}));
        void fetchHistory(rec.evidenceId); void loadList();
        return;
      }
      setLcErrors(r.fieldErrors); setLcError(r.message);
      if (r.reason === 'stale' || r.reason === 'conflict') { lcKey.current = newSubmissionKey(); void fetchHistory(rec.evidenceId); void loadList(); }
      requestAnimationFrame(() => lcSummary.current?.focus());
    } finally { if (mounted.current) setLcBusy(false); }
  }

  const contextText = (c: AssessmentContext | null, none: string) => c
    ? <>{badge(c.decision)} <span>{decisionLabel(c.decision)} · policy <code>{c.policyVersion}</code> · {stamp(c.recordedAt)} · <code className="ra-event">{c.eventId}</code></span></>
    : <span>{none}</span>;
  const integrityPill = (c: EvidenceRecord['latestIntegrityCheck']) => <span className={`ev-pill ${!c ? 'ev-none' : c.result === 'MATCHED' ? 'ev-matched' : 'ev-failed'}`}>{integrityLabel(c)}</span>;
  const statusPill = (s: string) => <span className={`ev-pill ev-status-${s.toLowerCase()}`}>{statusLabel(s)}</span>;
  const describedBy = (f: string) => [`ev-${f}-hint`, errors[f] ? `ev-${f}-error` : ''].filter(Boolean).join(' ');
  const fieldError = (f: string) => errors[f] ? <span id={`ev-${f}-error`} className="reg-error">{errors[f]}</span> : null;
  const latest = data?.latestAssessment ?? null;

  const form = mode?.kind === 'create' && <div className="chg-editor ev-editor" role="group" aria-labelledby="ev-form-title">
    <h4 id="ev-form-title" ref={formHeading} tabIndex={-1}>Submit evidence</h4>
    <p className="pulse-fine">The file is stored with a SHA-256 digest computed by the server. It is not scanned for malware, its content is not validated, and submitting it does not mark any control as implemented or change the risk decision or authorization.</p>
    {(Object.keys(errors).length > 0 || formError) && <div ref={summaryRef} tabIndex={-1} className="reg-summary chg-summary" role="alert">
      <strong>{formError || 'Please correct the highlighted fields.'}</strong>
      {Object.keys(errors).length > 0 && <ul>{Object.entries(errors).map(([k, m]) => <li key={k}>{LABELS[k] ? `${LABELS[k]}: ` : ''}{m}</li>)}</ul>}
    </div>}
    <form className="cc-form reg-form chg-form ev-form" onSubmit={submit} noValidate>
      <label htmlFor="ev-title">Evidence title <span aria-hidden="true">*</span>
        <input id="ev-title" value={draft.title} maxLength={TEXT_LIMITS.titleMax} aria-required="true" aria-invalid={!!errors.title} aria-describedby={describedBy('title')} disabled={busy} onChange={e => edit('title', e.target.value)}/>
        <span id="ev-title-hint" className="reg-hint">{TEXT_LIMITS.titleMin}–{TEXT_LIMITS.titleMax} characters</span>{fieldError('title')}</label>
      <label htmlFor="ev-description">Description
        <textarea id="ev-description" value={draft.description} maxLength={TEXT_LIMITS.descriptionMax} aria-invalid={!!errors.description} aria-describedby={describedBy('description')} disabled={busy} onChange={e => edit('description', e.target.value)}/>
        <span id="ev-description-hint" className="reg-hint">Optional · {draft.description.length} / {TEXT_LIMITS.descriptionMax}</span>{fieldError('description')}</label>
      <label htmlFor="ev-category">Category <span aria-hidden="true">*</span>
        <select id="ev-category" value={draft.category} aria-required="true" aria-invalid={!!errors.category} aria-describedby={describedBy('category')} disabled={busy} onChange={e => edit('category', e.target.value)}>
          <option value="">Select a category…</option>
          {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span id="ev-category-hint" className="reg-hint">What kind of document this is. A category is a label, not a validation.</span>{fieldError('category')}</label>
      <label htmlFor="ev-file">File <span aria-hidden="true">*</span>
        <input id="ev-file" ref={fileInput} type="file" accept={ACCEPT_ATTRIBUTE} aria-required="true" aria-invalid={!!errors.file} aria-describedby={describedBy('file')} disabled={busy} onChange={e => pickFile(e.target.files?.[0] ?? null)}/>
        <span id="ev-file-hint" className="reg-hint">{file ? <>Selected: <b>{file.name}</b> · {formatBytes(file.size)}. </> : 'No file selected. '}Supported: {SUPPORTED_TYPES_TEXT}. Maximum 5 MiB.</span>{fieldError('file')}</label>
      <label htmlFor="ev-controlMappingId">Control mapping (optional)
        <select id="ev-controlMappingId" value={draft.controlMappingId} aria-invalid={!!errors.controlMappingId} aria-describedby={describedBy('controlMappingId')} disabled={busy || mappings.phase !== 'ready'} onChange={e => edit('controlMappingId', e.target.value)}>
          <option value="">No control mapping</option>
          {mappings.records.map(m => <option key={m.mappingId} value={m.mappingId}>{m.controlId} · {m.mappingId}{REVIEW_REQUIRED.includes(m.contextStatus) ? ' (review required)' : ''}</option>)}
        </select>
        <span id="ev-controlMappingId-hint" className="reg-hint">{mappings.phase === 'error' ? 'Control mappings could not be loaded; evidence can still be submitted without one.' : mappings.records.length === 0 && mappings.phase === 'ready' ? 'No controls are mapped to this system yet.' : 'Only this system’s mappings are listed. Linking evidence does not change the mapping or its declared implementation status.'}</span>{fieldError('controlMappingId')}</label>
      <label htmlFor="ev-assessmentEventId">Recorded risk assessment (optional)
        <select id="ev-assessmentEventId" value={draft.assessmentEventId} aria-invalid={!!errors.assessmentEventId} aria-describedby={describedBy('assessmentEventId')} disabled={busy || assessments.phase !== 'ready' || assessments.records.length === 0} onChange={e => edit('assessmentEventId', e.target.value)}>
          <option value="">{assessments.phase === 'ready' && assessments.records.length === 0 ? 'Not Assessed — no recorded assessment' : 'No assessment association'}</option>
          {assessments.records.map(a => <option key={a.eventId} value={a.eventId}>{decisionLabel(a.decision)} · {stamp(a.recordedAt)} · {a.eventId.slice(0, 13)}…</option>)}
        </select>
        <span id="ev-assessmentEventId-hint" className="reg-hint">{assessments.phase === 'error' ? 'Recorded assessments could not be loaded.' : 'The server checks that the assessment belongs to this system and copies its recorded context. No assessment is created.'}</span>{fieldError('assessmentEventId')}</label>
      <div className="cc-buttons reg-actions">
        <button type="button" className="cc-btn subtle" onClick={close} disabled={busy}>Cancel</button>
        <button type="submit" className="cc-btn primary" disabled={busy}>{phase === 'reading' ? 'Reading file…' : phase === 'uploading' ? 'Uploading and storing…' : 'Submit evidence'}</button>
      </div>
      {busy && <span className="cc-sr" role="status">{phase === 'reading' ? 'Reading the selected file in your browser…' : 'Uploading the file and waiting for the server to store it…'}</span>}
    </form>
  </div>;

  const detailId = mode?.kind === 'detail' ? mode.evidenceId : null;
  const h = detailId && history.data && history.data.record.evidenceId === detailId ? history.data : null;
  const ev = detailId ? h?.record ?? records.find(x => x.evidenceId === detailId) ?? null : null;
  const linked = ev?.controlMapping ? mappingById.get(ev.controlMapping.mappingId) ?? null : null;
  const replacements = ev ? records.filter(x => x.evidenceId !== ev.evidenceId && x.status === 'SUBMITTED') : [];
  const lcDescribed = (f: string) => [`ev-lc-${f}-hint`, lcErrors[f] ? `ev-lc-${f}-error` : ''].filter(Boolean).join(' ');
  const lcFieldError = (f: string) => lcErrors[f] ? <span id={`ev-lc-${f}-error`} className="reg-error">{lcErrors[f]}</span> : null;
  const detail = detailId !== null &&
    <div className="chg-editor ev-detail" role="group" aria-labelledby="ev-detail-title">
      <button className="cc-btn subtle ev-back" onClick={close}>← Back to Evidence Management</button>
      <h4 id="ev-detail-title" ref={detailHeading} tabIndex={-1}>{ev ? `${ev.title}` : 'Evidence details'}</h4>
      {history.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {history.message} <button className="cc-btn text" onClick={() => { void loadHistory(detailId); }}>Retry</button></div>}
      {ev && <>
        <dl className="pulse-facts ev-facts">
          <div><dt>Evidence ID</dt><dd><code>{ev.evidenceId}</code> <small>(server generated · revision {ev.revision})</small></dd></div>
          <div><dt>AI system</dt><dd>{record.name} <code>{record.id}</code></dd></div>
          <div><dt>Category</dt><dd>{categoryLabel(ev.category)}</dd></div>
          <div><dt>File</dt><dd>{ev.fileName} <small>({ev.mediaType} · {formatBytes(ev.sizeBytes)} · {ev.sizeBytes} bytes)</small></dd></div>
          <div><dt>SHA-256 (recorded at submission)</dt><dd><code className="ev-hash">{ev.sha256}</code></dd></div>
          <div><dt>Administrative status</dt><dd>{statusPill(ev.status)}{ev.statusReason && <small> {ev.statusReason}</small>}{ev.supersededByEvidenceId && <small> Replaced by <code>{ev.supersededByEvidenceId}</code></small>}</dd></div>
          <div><dt>Validation</dt><dd>{VALIDATION_LABEL}</dd></div>
          <div><dt>Control mapping</dt><dd>{ev.controlMapping
            ? <>{ev.controlMapping.controlId} <code>{ev.controlMapping.mappingId}</code> <small>(mapping revision {ev.controlMapping.mappingRevision} at submission)</small>{linked && <span className="ev-map-ctx"> {badge(contextStatusLabel(linked.contextStatus))} <small>{contextStatusDetail(linked.contextStatus)}</small></span>}</>
            : <span>Not associated with a control mapping</span>}</dd></div>
          <div><dt>Assessment context</dt><dd>{contextText(ev.assessmentContext, latest?.assessment ? 'No assessment associated' : 'Not Assessed — no assessment is recorded for this system')}</dd></div>
          <div><dt>Submitted</dt><dd>{stamp(ev.submittedAt)} <small>(server time)</small></dd></div>
          <div><dt>Submitted by</dt><dd>Not recorded <small>(no verified identity in this demonstration)</small></dd></div>
          <div><dt>Source</dt><dd>Local user submission</dd></div>
        </dl>
        <div className="ev-integrity" role="group" aria-labelledby="ev-integrity-title">
          <h5 id="ev-integrity-title">File integrity</h5>
          <p className="ev-integrity-state">Latest check: {integrityPill(ev.latestIntegrityCheck)}{ev.latestIntegrityCheck && <small> {stamp(ev.latestIntegrityCheck.checkedAt)}</small>}</p>
          <div className="cc-buttons">
            <button id="ev-check" className="cc-btn primary" disabled={check.phase === 'busy'} onClick={() => { void runCheck(ev.evidenceId); }}>{check.phase === 'busy' ? 'Checking…' : 'Check integrity'}</button>
            <button id="ev-download" className="cc-btn subtle" disabled={download.phase === 'busy'} onClick={() => { void runDownload(ev); }}>{download.phase === 'busy' ? 'Downloading…' : 'Download original'}</button>
          </div>
          <div role="status" className="ev-results">
            {check.phase === 'done' && check.result && <p className={check.result.result === 'MATCHED' ? 'ev-result' : 'ev-result ev-result-bad'}>
              <b>{integrityLabel(check.result)}</b>. Recorded <code className="ev-hash">{check.result.recordedSha256}</code> · computed {check.result.computedSha256 ? <code className="ev-hash">{check.result.computedSha256}</code> : 'nothing (the stored file is missing)'}.
              {check.result.result !== 'MATCHED' && ' The stored file is not served for download.'}</p>}
            {check.phase === 'error' && <p className="ev-result ev-result-bad">⚠ {check.message}</p>}
            {download.phase === 'done' && <p className={download.matched === false ? 'ev-result ev-result-bad' : 'ev-result'}>{download.message}</p>}
            {download.phase === 'error' && <p className="ev-result ev-result-bad">⚠ {download.message}</p>}
          </div>
          <p className="pulse-fine">{INTEGRITY_EXPLANATION}</p>
        </div>
        {ev.status === 'SUBMITTED' && !retired && <div className="ev-lifecycle">
          <h5 id="ev-lc-title">Administrative status</h5>
          {lifecycle === null
            ? <div className="cc-buttons">
              <button id="ev-withdraw" className="cc-btn subtle" onClick={() => { lcKey.current = newSubmissionKey(); setLcErrors({}); setLcError(''); setLifecycle({status: 'WITHDRAWN', reason: '', supersededBy: ''}); }}>Withdraw…</button>
              <button id="ev-supersede" className="cc-btn subtle" disabled={replacements.length === 0} onClick={() => { lcKey.current = newSubmissionKey(); setLcErrors({}); setLcError(''); setLifecycle({status: 'SUPERSEDED', reason: '', supersededBy: ''}); }}>Mark superseded…</button>
              {replacements.length === 0 && <span className="pulse-fine"> Submit the replacement first to mark this record superseded.</span>}
            </div>
            : <form className="cc-form reg-form chg-form ev-form" onSubmit={e => { void saveLifecycle(e, ev); }} noValidate aria-labelledby="ev-lc-title">
              {(Object.keys(lcErrors).length > 0 || lcError) && <div ref={lcSummary} tabIndex={-1} className="reg-summary chg-summary" role="alert"><strong>{lcError || 'Please correct the highlighted fields.'}</strong>{Object.keys(lcErrors).length > 0 && <ul>{Object.entries(lcErrors).map(([k, m]) => <li key={k}>{LABELS[k] ? `${LABELS[k]}: ` : ''}{m}</li>)}</ul>}</div>}
              <p className="pulse-fine">{lifecycle.status === 'WITHDRAWN' ? 'Withdraw marks this record as no longer offered as evidence.' : 'Superseded records point to the evidence that replaces them.'} The stored file and its history are kept; nothing is deleted.</p>
              {lifecycle.status === 'SUPERSEDED' && <label htmlFor="ev-lc-supersededByEvidenceId">Replaced by <span aria-hidden="true">*</span>
                <select id="ev-lc-supersededByEvidenceId" value={lifecycle.supersededBy} aria-required="true" aria-invalid={!!lcErrors.supersededByEvidenceId} aria-describedby={lcDescribed('supersededByEvidenceId')} disabled={lcBusy} onChange={e => setLifecycle({...lifecycle, supersededBy: e.target.value})}>
                  <option value="">Select the replacement…</option>
                  {replacements.map(x => <option key={x.evidenceId} value={x.evidenceId}>{x.title} · {x.evidenceId}</option>)}
                </select><span id="ev-lc-supersededByEvidenceId-hint" className="reg-hint">Another Submitted evidence record of this system.</span>{lcFieldError('supersededByEvidenceId')}</label>}
              <label htmlFor="ev-lc-reason">Reason <span aria-hidden="true">*</span>
                <textarea id="ev-lc-reason" value={lifecycle.reason} maxLength={TEXT_LIMITS.reasonMax} aria-required="true" aria-invalid={!!lcErrors.reason} aria-describedby={lcDescribed('reason')} disabled={lcBusy} onChange={e => { lcKey.current = newSubmissionKey(); setLifecycle({...lifecycle, reason: e.target.value}); }}/>
                <span id="ev-lc-reason-hint" className="reg-hint">{TEXT_LIMITS.reasonMin}–{TEXT_LIMITS.reasonMax} characters</span>{lcFieldError('reason')}</label>
              <div className="cc-buttons reg-actions">
                <button type="button" className="cc-btn subtle" onClick={() => setLifecycle(null)} disabled={lcBusy}>Cancel</button>
                <button type="submit" className="cc-btn primary" disabled={lcBusy}>{lcBusy ? 'Saving…' : lifecycle.status === 'WITHDRAWN' ? 'Withdraw evidence' : 'Mark superseded'}</button>
              </div>
            </form>}
        </div>}
      </>}
      <h5 id="ev-history-title">Evidence history</h5>
      {history.phase === 'loading' && !h && <p className="pulse-fine" role="status">Loading evidence history…</p>}
      {h && <ScrollRegion label="Evidence history table"><table className="cc-table chg-table ev-history">
        <caption className="cc-sr">History of evidence record {h.record.evidenceId}, newest first</caption>
        <thead><tr><th scope="col">DATE / TIME</th><th scope="col">EVENT</th><th scope="col">DETAILS</th><th scope="col">REASON</th></tr></thead>
        <tbody>{h.events.map(e => <tr key={e.eventId}>
          <td><time dateTime={e.recordedAt}>{stamp(e.recordedAt)}</time><small>{e.eventId}</small></td>
          <td>{EVENT_LABELS[e.eventType]}<small>revision {e.resultingRevision}</small></td>
          <td>{e.eventType === 'INTEGRITY_CHECKED' ? <>{integrityLabel({result: e.integrityResult as string})}{e.computedSha256 && <small className="ev-hash">{e.computedSha256}</small>}</> : e.previousStatus ? <>{statusLabel(e.previousStatus)} → {statusLabel(e.newStatus as string)}{e.supersededByEvidenceId && <small>replaced by {e.supersededByEvidenceId}</small>}</> : 'Submitted with server-computed digest'}</td>
          <td className="reg-prewrap">{e.reason ?? <span className="mon-muted">—</span>}</td>
        </tr>)}</tbody>
      </table></ScrollRegion>}
      {h && h.page.total > h.events.length && <p className="pulse-fine">Showing the {h.events.length} most recent of {h.page.total} recorded events.</p>}
      <p className="pulse-fine">Stored in the local SQLite registry, newest first. This is an application record, not a tamper-proof or audit-certified log; no authenticated actor is recorded.</p>
    </div>;

  return <section className="chg-history ev-section" aria-labelledby="ev-section-title">
    <h3 id="ev-section-title" tabIndex={-1}>Evidence management</h3>
    <p className="pulse-fine">Files submitted for this system. Submitted evidence has not been reviewed, validated or approved, and it is not proof of control effectiveness or compliance. Submitting evidence never changes control mappings, the risk decision, authorization, lifecycle stage or owner.</p>
    {confirmation && <div ref={confirmRef} tabIndex={-1} className="cc-info-strip cc-risk-confirm reg-saved ev-confirm" role="status">✓ {confirmation.text} Control mappings, risk decision and authorization are unchanged.</div>}
    {list.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {list.message} No evidence is shown. <button className="cc-btn text" onClick={() => { setList({phase: 'loading', data: null, message: ''}); void loadList(); }}>Retry</button></div>}

    {data && <div className="gc-summary ev-summary" role="group" aria-label="Evidence summary">
      <span><strong>{counts.total}</strong> Evidence records{data.total > records.length && <small>{records.length} shown of {data.total}</small>}</span>
      <span><strong>{counts.submitted}</strong> Submitted<small>not validated</small></span>
      <span><strong>{counts.linked}</strong> Linked to control mappings</span>
      <span><strong>{counts.matched}</strong> File integrity matched<small>{counts.notChecked} not checked · {counts.failed} failed</small></span>
      <span><strong>{counts.attention}</strong> Requiring attention<small>integrity failure or mapping review required</small></span>
    </div>}

    {mode?.kind === 'detail' ? detail : form || <>
      {retired
        ? <p className="pulse-fine gc-readonly">Retired systems are read-only: existing evidence, its history and downloads remain available, but new evidence cannot be submitted.</p>
        : <>{list.phase === 'loading' && !data ? <p className="pulse-fine" role="status">Loading evidence…</p> : null}
          <button id="ev-submit-open" className="cc-btn primary" disabled={!canWrite} onClick={openCreate}>Submit evidence</button></>}
    </>}

    {data && mode?.kind !== 'detail' && (records.length === 0
      ? <p className="cc-empty chg-empty">No evidence has been submitted for this system yet. Missing evidence is not a compliance finding.</p>
      : <ScrollRegion label="Evidence register table"><table className="cc-table chg-table ev-table">
        <caption className="cc-sr">Evidence register for {record.name}, newest first</caption>
        <thead><tr><th scope="col">EVIDENCE</th><th scope="col">CATEGORY</th><th scope="col">ASSOCIATED CONTROL</th><th scope="col">SUBMITTED</th><th scope="col">STATUS</th><th scope="col">INTEGRITY</th><th scope="col"><span className="cc-sr">Actions</span></th></tr></thead>
        <tbody>{records.map(e => <tr key={e.evidenceId}>
          <td><div className="gc-control"><code>{e.evidenceId}</code><b>{e.title}</b><small>{e.fileName} · {formatBytes(e.sizeBytes)}</small></div></td>
          <td>{categoryLabel(e.category)}</td>
          <td>{mappingText(e.controlMapping)}{e.controlMapping && reviewMappings.has(e.controlMapping.mappingId) && <small className="gc-review-note">Mapping review required</small>}</td>
          <td><time dateTime={e.submittedAt}>{stamp(e.submittedAt)}</time></td>
          <td>{statusPill(e.status)}</td>
          <td>{integrityPill(e.latestIntegrityCheck)}</td>
          <td><button id={btnId(e)} className="cc-btn text" onClick={() => openDetail(e)} aria-label={`View details of evidence ${e.evidenceId} (${e.title})`}>Details</button></td>
        </tr>)}</tbody>
      </table></ScrollRegion>)}
    {data && data.integrity.unreadableRecords > 0 && <p className="pulse-fine" role="status">{data.integrity.unreadableRecords} stored evidence record(s) could not be read and were skipped; they are not shown or reconstructed.</p>}
  </section>;
}
