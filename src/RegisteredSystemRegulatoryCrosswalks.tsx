import {useCallback, useEffect, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  APPLICABILITY_NOTE, applicableOffered, BOUNDARY_NOTE, CATEGORY_LABELS, CLASSIFICATION_LABELS, classifyRcwApplicabilityDetailOutcome, classifyRcwCatalogOutcome, classifyRcwCompareOutcome,
  classifyRcwCrosswalkDetailOutcome, classifyRcwDocumentOutcome, classifyRcwOverviewOutcome, classifyRcwSaveOutcome, COMPARISON_LABELS, COMPARISON_NOTE, countText, COVERAGE_NOTE, CROSSWALK_STATE_LABELS,
  DISPOSITION_LABELS, dispositionWording, DOCUMENT_STATUS_LABELS, downloadRcwExport, labelOf, LINK_STATE_LABELS, NATURE_LABELS, OBSERVATIONAL_NOTE, OPERATOR_ROLE_LABELS, PROVENANCE_LABELS, rcwCatalogPath,
  rcwPath, RECORD_STATUS_LABELS, REFERENCE_STATE_LABELS, RELATIONSHIP_LABELS, REVIEW_LABELS, RULE_TEXT, SOURCE_NOTE, STATUS_LABELS, statusTone, TEXT_PROVENANCE_LABELS, VERIFICATION_LABELS, withQuery,
} from './regulatoryCrosswalkClient.mjs';
import type {
  ApplicabilityDetailResponse, CatalogResponse, CompareResponse, Crosswalk, CrosswalkDetailResponse, DocumentResponse, OverviewResponse, RequirementRow, SaveResponse,
} from './regulatoryCrosswalkClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-23 — Regulatory Crosswalks, Standards Mapping & Requirements Traceability on a registered AI system's detail
// view. The reference catalog records documents, editions and requirement references (identifiers and short internal
// summaries — no verbatim licensed text; nothing is fetched). Applicability is a RECORDED human determination (default
// NOT_ASSESSED; never inferred). Crosswalks relate a requirement to existing QW13 controls (many-to-many) and reference
// QW14 evidence and QW15–QW22 records read-only; evidence availability is never adequacy. Coverage is counts with explicit
// denominators — never a percentage, score or compliance statement. Untrusted text is rendered as React text only.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Result = {ok: true; text: string} | {ok: false; messages: string[]} | null;
type SaveKind = 'document' | 'edition' | 'requirement' | 'applicability' | 'crosswalk';
const LOADING = {phase: 'loading' as const, data: null, message: ''};
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'}) + ' UTC'; };
const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 12) + '…' : '—');
const errorList = (e: Record<string, unknown> | null) => e ? Object.entries(e).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : 'invalid'}`) : [];
const RECORD_TYPES: Record<string, string> = {GOVERNANCE_REVIEW: 'QW15 governance review (GRV-…)', DRIFT_EVALUATION: 'QW17 drift evaluation (DME-…)', PERFORMANCE_EVALUATION: 'QW18 performance / fairness evaluation (PME-…)',
  LLM_RAG_EVALUATION: 'QW19 LLM / RAG evaluation (LEV-…)', AGENT_RUNTIME_EVALUATION: 'QW20 agentic runtime evaluation (AEL-…)', AI_BOM_SNAPSHOT: 'QW21 AI-BOM snapshot (LBS-…)', THIRD_PARTY_ASSESSMENT: 'QW22 supplier assessment (TPA-…)',
  GOVERNANCE_ALERT: 'QW16 governance alert (GAL-…)'};
const EMPTY_DOC = {title: '', publisher: '', citation: '', classification: 'GUIDANCE_OR_RECOMMENDED_PRACTICE', jurisdiction: '', sourceAddress: '', contentLimitation: '', provenanceNote: '', editionLabel: '', effectiveDateNote: '', changeProvenance: ''};
const EMPTY_REQ = {requirementKey: '', sectionReference: '', summary: '', category: 'GOVERNANCE_ACCOUNTABILITY', nature: 'GUIDANCE_STATEMENT', verificationNote: ''};
const EMPTY_EDITION = {editionLabel: '', effectiveDateNote: '', changeProvenance: '', supersede: true};
const EMPTY_APP = {disposition: 'NOT_ASSESSED', jurisdictionContext: '', operatorRole: 'NOT_DECLARED', rationale: '', declaredReviewer: '', changeReason: ''};
const EMPTY_XW = {controlId: '', relationship: 'SUPPORTING_CONTROL', rationale: '', reviewDisposition: 'NOT_REVIEWED', declaredReviewer: '', evidenceId: '', evidenceReason: '', recordType: 'GOVERNANCE_REVIEW', recordId: '', recordReason: ''};

function Tone({tone, children}: {tone: string; children: React.ReactNode}) {
  const icon = tone === 'ok' ? '●' : tone === 'warn' ? '◌' : tone === 'bad' ? '▲' : '◇';
  return <span className={'tpr-tone tpr-tone-' + tone}><span aria-hidden="true">{icon}</span> {children}</span>;
}

interface Props {
  record: RegisteredSystem;
  /** Applicability (RCA-…) or crosswalk (RCX-…) to open, e.g. arriving from a GMR-REG alert. */
  focusRecordId?: string | null;
  /** Called after a fresh write (alerts may have changed). */
  onRecorded?: () => void;
  /** Opens the existing Governance Alerting experience for this system. */
  onOpenMonitoring?: (systemId: string) => void;
}

export default function RegisteredSystemRegulatoryCrosswalks({record, focusRecordId = null, onRecorded, onOpenMonitoring}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [catalog, setCatalog] = useState<Phase<CatalogResponse>>(LOADING);
  const [overview, setOverview] = useState<Phase<OverviewResponse>>(LOADING);
  const [editionId, setEditionId] = useState('');
  const [filter, setFilter] = useState({category: '', status: ''});
  const [docId, setDocId] = useState<string | null>(null);
  const [docDetail, setDocDetail] = useState<Phase<DocumentResponse> | null>(null);
  const [reqId, setReqId] = useState<string | null>(null);
  const [appHist, setAppHist] = useState<Phase<ApplicabilityDetailResponse> | null>(null);
  const [xwHist, setXwHist] = useState<Phase<CrosswalkDetailResponse> | null>(null);
  const [cmp, setCmp] = useState<Phase<CompareResponse> | null>(null);
  const [cmpForm, setCmpForm] = useState({from: '', to: ''});
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [docForm, setDocForm] = useState(EMPTY_DOC);
  const [edForm, setEdForm] = useState(EMPTY_EDITION);
  const [reqForm, setReqForm] = useState(EMPTY_REQ);
  const [appForm, setAppForm] = useState(EMPTY_APP);
  const [xwForm, setXwForm] = useState(EMPTY_XW);
  const [xwEdit, setXwEdit] = useState<null | {crosswalkId: string; expectedRevision: number; relationship: string; reviewDisposition: string; rationale: string; declaredReviewer: string; evidenceId: string; evidenceReason: string; changeReason: string}>(null);
  const keys = useRef<Record<string, string | null>>({});
  const lock = useRef(false);
  const req = useRef<Record<string, number>>({});
  const focusDone = useRef<string | null>(null);
  const next = (k: string) => (req.current[k] = (req.current[k] ?? 0) + 1);
  const current = (k: string, n: number) => req.current[k] === n;
  const phase = <T,>(r: {ok: true; result: T} | {ok: false; message: string}) => (r.ok ? {phase: 'ready' as const, data: r.result, message: ''} : {phase: 'error' as const, data: null, message: r.message});

  const loadCatalog = useCallback(() => {
    const n = next('cat');
    return apiRequest<unknown>(rcwCatalogPath()).then(o => { if (!current('cat', n)) return; const r = classifyRcwCatalogOutcome(o); setCatalog(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message})); });
  }, []);
  const loadOverview = useCallback(() => {
    const n = next('ov');
    const path = withQuery(rcwPath(systemId), {editionId: editionId || undefined, category: filter.category || undefined, status: filter.status || undefined});
    return apiRequest<unknown>(path).then(o => {
      if (!current('ov', n)) return;
      const r = classifyRcwOverviewOutcome(o, systemId);
      setOverview(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
      if (r.ok && !editionId && r.result.selectedEditionId) setEditionId(r.result.selectedEditionId);
    });
  }, [systemId, editionId, filter.category, filter.status]);
  const loadDocument = useCallback((id: string) => {
    const n = next('doc');
    return apiRequest<unknown>(rcwCatalogPath('documents', id)).then(o => { if (current('doc', n)) setDocDetail(phase(classifyRcwDocumentOutcome(o, id))); });
  }, []);
  const refreshAll = useCallback(() => Promise.all([loadCatalog(), loadOverview(), docId ? loadDocument(docId) : null]), [loadCatalog, loadOverview, loadDocument, docId]);
  useEffect(() => { void loadCatalog(); }, [loadCatalog]);
  useEffect(() => { void loadOverview(); }, [loadOverview]);
  useEffect(() => () => { for (const k of Object.keys(req.current)) req.current[k]++; }, []);

  const ov = overview.data;
  const rows: RequirementRow[] = ov?.requirements ?? [];
  const selected = rows.find(r => r.requirement.requirementId === reqId) ?? null;
  const docs = catalog.data?.documents ?? [];
  const docOf = (documentId: string | undefined) => docs.find(d => d.documentId === documentId) ?? null;
  const selEdition = ov?.editions.find(e => e.editionId === (editionId || ov.selectedEditionId)) ?? null;
  const selDoc = docOf(selEdition?.documentId);
  const controls = ov?.controls ?? catalog.data?.controls ?? [];
  const admissible = (ov?.evidence ?? []).filter(e => e.status === 'SUBMITTED');

  const openRequirement = (id: string) => {
    setReqId(id); setAppHist(null); setXwHist(null); setXwForm(EMPTY_XW); setXwEdit(null);
    const row = rows.find(r => r.requirement.requirementId === id);
    const a = row?.applicability;
    setAppForm(a ? {disposition: a.disposition, jurisdictionContext: a.jurisdictionContext ?? '', operatorRole: a.operatorRole ?? 'NOT_DECLARED', rationale: a.rationale ?? '', declaredReviewer: a.declaredReviewer ?? '', changeReason: ''} : EMPTY_APP);
    if (a) { const n = next('ah'); setAppHist(LOADING); void apiRequest<unknown>(rcwPath(systemId, 'applicability', a.assessmentId)).then(o => { if (current('ah', n)) setAppHist(phase(classifyRcwApplicabilityDetailOutcome(o, a.assessmentId))); }); }
    setTimeout(() => document.getElementById('rcw-app-title')?.scrollIntoView?.({block: 'start'}), 0);
  };
  const openCrosswalkHistory = (x: Crosswalk) => {
    const n = next('xh'); setXwHist(LOADING);
    void apiRequest<unknown>(rcwPath(systemId, 'crosswalks', x.crosswalkId)).then(o => { if (current('xh', n)) setXwHist(phase(classifyRcwCrosswalkDetailOutcome(o, x.crosswalkId))); });
  };
  // Arriving from a GMR-REG alert: an applicability or crosswalk identifier opens its requirement.
  useEffect(() => {
    if (!focusRecordId || focusDone.current === focusRecordId || !ov) return;
    const id = focusRecordId.split(':')[0];
    const a = ov.applicability.find(x => x.assessmentId === id) ?? null;
    const x = ov.crosswalks.find(c => c.crosswalkId === id) ?? null;
    const target = a?.requirementId ?? x?.requirementId ?? null;
    focusDone.current = focusRecordId;
    if (!target) return;
    const ed = (a?.editionId as string | undefined) ?? (x?.editionId as string | undefined);
    const switchEdition = !!ed && ed !== (editionId || ov.selectedEditionId);
    if (switchEdition) focusDone.current = null; // re-run once the overview of that edition has loaded
    void Promise.resolve().then(() => { if (switchEdition && ed) setEditionId(ed); else openRequirement(target); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRecordId, ov]);

  const setResult = (k: string, r: Result) => setResults(x => ({...x, [k]: r}));
  const res = (k: string) => { const r = results[k]; return <div role="status">{r && (r.ok ? <p className="cc-info-strip cc-risk-confirm">✓ {r.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">⚠ {r.messages[0]}{r.messages.length > 1 && <ul>{r.messages.slice(1, 8).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>; };
  const monitorText = (r: SaveResponse) => r.monitoring.triggered ? ` Governance Monitoring evaluated: ${String(r.monitoring.newAlerts ?? 0)} new, ${String(r.monitoring.clearedAlerts ?? 0)} cleared alert(s).` : '';

  /** One guarded write: a submission key is kept until the server answers, so a retry is an idempotent replay. */
  async function save(slot: string, k: SaveKind, path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH', done: (r: SaveResponse) => string) {
    if (lock.current) return null;
    lock.current = true; setBusy(slot); setResult(slot, null);
    keys.current[slot] = keys.current[slot] ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(path, {...body, submissionKey: keys.current[slot]}, method === 'PATCH' ? {method: 'PATCH'} : undefined);
      const r = classifyRcwSaveOutcome(o, k);
      keys.current[slot] = null;
      if (!r.ok) { setResult(slot, {ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return null; }
      setResult(slot, {ok: true, text: done(r.result) + monitorText(r.result)});
      await refreshAll();
      if (r.result.monitoring.triggered) onRecorded?.();
      return r.result;
    } finally { lock.current = false; setBusy(null); }
  }
  const opt = (v: string) => (v.trim() ? v.trim() : null);
  const affirmative = (d: string) => d === 'APPLICABLE_RECORDED' || d === 'NOT_APPLICABLE_RECORDED';

  async function saveDocument() {
    const f = docForm;
    const r = await save('document', 'document', rcwCatalogPath('documents'), {title: f.title.trim(), publisher: f.publisher.trim(), citation: f.citation.trim(), classification: f.classification, jurisdiction: f.jurisdiction.trim(),
      sourceAddress: f.sourceAddress.trim(), contentLimitation: f.contentLimitation.trim(), provenanceNote: f.provenanceNote.trim(),
      firstEdition: {editionLabel: f.editionLabel.trim(), effectiveDateNote: f.effectiveDateNote.trim(), changeProvenance: f.changeProvenance.trim()}}, 'POST', x => `Recorded reference document ${x.document?.documentId ?? ''} (user declared, source not verified).`);
    if (r?.document) { setDocForm(EMPTY_DOC); setDocId(r.document.documentId); setDocDetail(LOADING); void loadDocument(r.document.documentId); }
  }
  async function saveEdition(documentId: string, supersedesEditionId: string | null) {
    const f = edForm;
    const r = await save('edition', 'edition', rcwCatalogPath('documents', documentId, 'editions'), {editionLabel: f.editionLabel.trim(), effectiveDateNote: f.effectiveDateNote.trim(), changeProvenance: f.changeProvenance.trim(),
      supersedesEditionId: f.supersede ? supersedesEditionId : null}, 'POST', x => `Recorded edition ${x.edition?.editionLabel ?? ''}. Records pinned to earlier editions are not migrated.`);
    if (r) setEdForm(EMPTY_EDITION);
  }
  async function saveRequirement(edition: string) {
    const f = reqForm;
    const r = await save('requirement', 'requirement', rcwCatalogPath('editions', edition, 'requirements'), {requirementKey: f.requirementKey.trim(), sectionReference: f.sectionReference.trim(), summary: f.summary.trim(),
      category: f.category, nature: f.nature, verificationNote: f.verificationNote.trim()}, 'POST', x => `Recorded requirement reference ${x.requirement?.requirementKey ?? ''} (source unverified).`);
    if (r) setReqForm(EMPTY_REQ);
  }
  async function saveApplicability(row: RequirementRow) {
    const f = appForm;
    const def = {disposition: f.disposition, jurisdictionContext: opt(f.jurisdictionContext), operatorRole: f.operatorRole, rationale: opt(f.rationale), declaredReviewer: opt(f.declaredReviewer)};
    const a = row.applicability;
    const r = a ? await save('applicability', 'applicability', rcwPath(systemId, 'applicability', a.assessmentId), {changes: def, expectedRevision: a.currentRevision, changeReason: f.changeReason.trim()}, 'PATCH', x => `Revised applicability (revision ${x.applicability?.revision ?? ''}).`)
      : await save('applicability', 'applicability', rcwPath(systemId, 'applicability'), {requirementId: row.requirement.requirementId, ...def}, 'POST', () => 'Recorded applicability (a recorded human determination — not a legal determination).');
    if (r?.applicability) { const id = r.applicability.assessmentId; const n = next('ah'); void apiRequest<unknown>(rcwPath(systemId, 'applicability', id)).then(o => { if (current('ah', n)) setAppHist(phase(classifyRcwApplicabilityDetailOutcome(o, id))); }); setAppForm(x => ({...x, changeReason: ''})); }
  }
  async function saveCrosswalk(row: RequirementRow) {
    const f = xwForm;
    const r = await save('crosswalk', 'crosswalk', rcwPath(systemId, 'crosswalks'), {requirementId: row.requirement.requirementId, controlId: f.controlId, relationship: f.relationship, rationale: f.rationale.trim(),
      reviewDisposition: f.reviewDisposition, declaredReviewer: opt(f.declaredReviewer),
      evidenceLinks: f.evidenceId ? [{evidenceId: f.evidenceId, linkReason: f.evidenceReason.trim()}] : [], recordLinks: f.recordId.trim() ? [{recordType: f.recordType, recordId: f.recordId.trim(), linkReason: f.recordReason.trim()}] : []},
    'POST', x => `Recorded crosswalk ${x.crosswalk?.crosswalkId ?? ''} — a recorded relationship, not a compliance conclusion.`);
    if (r) setXwForm(EMPTY_XW);
  }
  const startRevise = (x: Crosswalk) => setXwEdit({crosswalkId: x.crosswalkId, expectedRevision: x.currentRevision, relationship: x.relationship, reviewDisposition: x.reviewDisposition, rationale: x.rationale,
    declaredReviewer: x.declaredReviewer ?? '', evidenceId: '', evidenceReason: '', changeReason: ''});
  /** A revision records a NEW immutable crosswalk revision; earlier revisions stay unchanged. Existing links are kept; one may be added. */
  async function reviseCrosswalk(x: Crosswalk) {
    const f = xwEdit; if (!f || f.crosswalkId !== x.crosswalkId) return;
    const changes: Record<string, unknown> = {relationship: f.relationship, reviewDisposition: f.reviewDisposition, rationale: f.rationale.trim(), declaredReviewer: opt(f.declaredReviewer)};
    if (f.evidenceId) changes.evidenceLinks = [...x.evidenceLinks.map(l => ({evidenceId: l.evidenceId, linkReason: l.linkReason})), {evidenceId: f.evidenceId, linkReason: f.evidenceReason.trim()}];
    const r = await save('xwrev', 'crosswalk', rcwPath(systemId, 'crosswalks', x.crosswalkId), {changes, expectedRevision: f.expectedRevision, changeReason: f.changeReason.trim()}, 'PATCH', y => `Recorded crosswalk revision ${y.crosswalk?.revision ?? ''} (earlier revisions unchanged).`);
    if (r) { setXwEdit(null); openCrosswalkHistory(x); }
  }
  async function retireCrosswalk(x: Crosswalk) {
    await save('xw-' + x.crosswalkId, 'crosswalk', rcwPath(systemId, 'crosswalks', x.crosswalkId), {retire: true, expectedRevision: x.currentRevision, changeReason: 'Retired from the crosswalk workspace'}, 'PATCH', () => 'Retired the crosswalk (history kept).');
  }
  async function runCompare() {
    const n = next('cmp'); setCmp(LOADING);
    const o = await apiRequest<unknown>(withQuery(rcwPath(systemId, 'compare'), {from: cmpForm.from, to: cmpForm.to}));
    if (current('cmp', n)) setCmp(phase(classifyRcwCompareOutcome(o)));
  }
  async function exportData(format: 'json' | 'csv') {
    if (lock.current) return;
    lock.current = true; setBusy('export'); setResult('export', null);
    try {
      const r = await downloadRcwExport(withQuery(rcwPath(systemId, 'export'), {format}));
      if (!r.ok) { setResult('export', {ok: false, messages: [r.message]}); return; }
      if (typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(new Blob([r.bytes], {type: r.mediaType || 'application/octet-stream'}));
        const el = document.createElement('a'); el.href = url; el.download = r.fileName; document.body.appendChild(el); el.click(); el.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      setResult('export', {ok: true, text: `Exported ${r.fileName} (${format.toUpperCase()}, SHA-256 ${short(r.contentSha256)}${r.digestChecked ? ', digest checked' : ''}). Not a certificate or compliance attestation.`});
    } finally { lock.current = false; setBusy(null); }
  }

  const cov = ov?.coverage ?? null;
  const k = cov?.counts ?? {};
  const unresolved = (k.notAssessed ?? 0) + (k.potentiallyApplicable ?? 0) + (k.requiresLegalReview ?? 0);
  const evidenceGaps = cov ? cov.evidenceReferences.denominator - cov.evidenceReferences.numerator : 0;
  const allEditions = ov?.editions ?? [];
  const docEditions = (documentId: string | undefined) => allEditions.filter(e => e.documentId === documentId);
  const needsReview = (ov?.crosswalks ?? []).filter(x => x.status === 'ACTIVE' && (x.contextChanges.length > 0 || x.reviewDisposition === 'NOT_REVIEWED' || x.traceabilityState === 'EVIDENCE_UNAVAILABLE'));
  const byControl = new Map<string, Crosswalk[]>();
  for (const x of (ov?.crosswalks ?? []).filter(c => c.status === 'ACTIVE')) byControl.set(x.controlId, [...(byControl.get(x.controlId) ?? []), x]);
  const controlTitle = (id: string) => controls.find(c => c.controlId === id)?.title ?? id;
  const dd = docDetail?.data && docDetail.data.document.documentId === docId ? docDetail.data : null;
  const editionForRow = selected ? allEditions.find(e => e.editionId === selected.requirement.editionId) : null;
  const rowDoc = editionForRow ? docOf(editionForRow.documentId) : null;
  const canApplicable = selected && rowDoc ? applicableOffered(selected.requirement, rowDoc) : false;
  const editX = xwEdit && selected ? selected.crosswalks.find(c => c.crosswalkId === xwEdit.crosswalkId) ?? null : null;

  return <section className="chg-history dm-section tpr-section rcw-section" aria-labelledby="rcw-section-title">
    <h3 id="rcw-section-title" tabIndex={-1}>Regulatory Crosswalks &amp; Requirements Traceability</h3>
    <p className="pulse-fine">{BOUNDARY_NOTE} {OBSERVATIONAL_NOTE}</p>
    {(overview.phase === 'loading' && !ov) && <p className="pulse-fine" role="status">Loading regulatory crosswalks…</p>}
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Regulatory crosswalks unavailable: {overview.message} <button className="cc-btn text" onClick={() => { void refreshAll(); }}>Retry</button></div>}
    {catalog.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Reference catalog unavailable: {catalog.message}</div>}
    {retired && <p className="pulse-fine">Retired systems are read-only: applicability and crosswalks can be viewed and exported, but nothing new can be recorded for this system.</p>}

    {/* ---- A. Overview ---- */}
    {ov && cov && <section className="chg-card tpr-wide" aria-labelledby="rcw-overview-title">
      <h4 id="rcw-overview-title">A. Regulatory traceability overview</h4>
      <label htmlFor="rcw-edition">Reference edition
        <select id="rcw-edition" value={editionId || ov.selectedEditionId || ''} onChange={e => { setEditionId(e.target.value); setReqId(null); }}>
          {allEditions.map(e => <option key={e.editionId} value={e.editionId}>{e.documentTitle ?? e.documentId} — {e.editionLabel}{e.editionStatus === 'SUPERSEDED' ? ' (superseded)' : ''}</option>)}
        </select></label>
      {selDoc && <p className="pulse-fine"><b>{labelOf(CLASSIFICATION_LABELS, selDoc.classification)}</b> — {selDoc.legalForce}. {labelOf(VERIFICATION_LABELS, selDoc.verificationState)}.</p>}
      <dl className="pulse-facts dm-facts tpr-facts" aria-label="Regulatory traceability summary">
        <div><dt>AI system</dt><dd>{ov.system.name} <small>legal classification: not determined by PRASASTEK AI</small></dd></div>
        <div><dt>Reference documents</dt><dd>{docs.length} <small>catalog-wide ({docs.filter(d => d.provenanceType === 'SEEDED_CATALOG').length} seeded)</small></dd></div>
        <div><dt>Editions</dt><dd>{allEditions.length} <small>{allEditions.filter(e => e.editionStatus === 'SUPERSEDED').length} superseded (kept)</small></dd></div>
        <div><dt>Requirements in this edition</dt><dd>{k.requirementsInScope ?? 0} <small>recorded references</small></dd></div>
        <div><dt>Recorded as applicable</dt><dd>{k.applicableRecorded ?? 0} <small>human determinations; {k.notApplicableRecorded ?? 0} not applicable (recorded)</small></dd></div>
        <div><dt>Mapped</dt><dd>{countText(cov.crosswalkCoverage, 'applicable requirements')} <small>eligible reviewed crosswalk</small></dd></div>
        <div><dt>Missing mappings</dt><dd>{(k.unmapped ?? 0) ? <Tone tone="bad">{k.unmapped}</Tone> : 0} <small>applicable, no supporting crosswalk</small></dd></div>
        <div><dt>Evidence gaps</dt><dd>{evidenceGaps ? <Tone tone="warn">{evidenceGaps}</Tone> : 0} <small>applicable without available evidence references (availability ≠ adequacy)</small></dd></div>
        <div><dt>Unresolved decisions</dt><dd>{unresolved ? <Tone tone="warn">{unresolved}</Tone> : 0} <small>not assessed, potentially applicable or awaiting legal review</small></dd></div>
        <div><dt>Outdated references</dt><dd>{(k.referenceVersionChanged ?? 0) ? <Tone tone="warn">{k.referenceVersionChanged}</Tone> : 0} <small>pinned to an earlier requirement revision or superseded edition</small></dd></div>
      </dl>
      <p className="pulse-fine">{COVERAGE_NOTE}</p>
    </section>}

    {/* ---- B. Catalog ---- */}
    <section className="chg-card tpr-wide" aria-labelledby="rcw-cat-title">
      <h4 id="rcw-cat-title">B. Reference catalog</h4>
      <p className="pulse-fine">{SOURCE_NOTE}</p>
      {docs.length === 0 && catalog.phase === 'ready' ? <p className="cc-empty">No reference documents are recorded.</p> : <ScrollRegion label="Reference documents"><table className="dm-table tpr-table">
        <thead><tr><th scope="col">Document</th><th scope="col">Type / legal force</th><th scope="col">Publisher · jurisdiction</th><th scope="col">Editions</th><th scope="col">Source</th><th scope="col">Limitations</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
        <tbody>{docs.map(d => <tr key={d.documentId} className={d.documentId === docId ? 'tpr-row-selected' : ''}><td>{d.title}<small>{d.citation}</small><code>{d.documentId}</code></td>
          <td>{labelOf(CLASSIFICATION_LABELS, d.classification)}<small>{d.legalForce}</small><small>{labelOf(DOCUMENT_STATUS_LABELS, d.documentStatus)}</small></td><td>{d.publisher}<small>{d.jurisdiction}</small></td>
          <td>{d.editions.map(e => <small key={e.editionId}>{e.editionLabel} — {e.editionStatus === 'SUPERSEDED' ? 'historical (superseded)' : 'current'}{e.publicationDate ? ` · published ${e.publicationDate}` : ''}</small>)}</td>
          <td>{labelOf(VERIFICATION_LABELS, d.verificationState)}<small>{labelOf(PROVENANCE_LABELS, d.provenanceType)}</small><small>{d.sourceAddress} (not fetched)</small></td><td><small>{d.contentLimitation}</small></td>
          <td><button className="cc-btn text" aria-label={`Open ${d.title}`} onClick={() => { setDocId(d.documentId); setDocDetail(LOADING); void loadDocument(d.documentId); }}>Open</button></td></tr>)}</tbody></table></ScrollRegion>}
      {docDetail?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {docDetail.message}</div>}
      {dd && <section className="tpr-detail" aria-labelledby="rcw-doc-title">
        <h5 id="rcw-doc-title">{dd.document.title}</h5>
        <p className="pulse-fine">{dd.document.verificationNote ?? ''} {dd.document.contentLimitation}</p>
        {dd.editions.map(e => <div key={e.editionId}>
          <h6>Edition {e.editionLabel} — {e.editionStatus === 'SUPERSEDED' ? 'historical (superseded, retained)' : 'current'}</h6>
          <p className="pulse-fine">{e.effectiveDateNote}{e.amendmentReference ? ` · ${e.amendmentReference}` : ''}{e.consolidationDate ? ` · consolidated ${e.consolidationDate}` : ''}</p>
          {e.requirements.length === 0 ? <p className="cc-empty">No requirement references are recorded in this edition.</p> : <ScrollRegion label={`Requirements of edition ${e.editionLabel}`}><table className="dm-table tpr-table">
            <thead><tr><th scope="col">Reference</th><th scope="col">Internal summary</th><th scope="col">Category · nature</th><th scope="col">Reference state</th><th scope="col">Text provenance</th></tr></thead>
            <tbody>{e.requirements.map(q => <tr key={q.requirementId}><td>{q.requirementKey}<small>{q.sectionReference}</small><code>{q.requirementId} · r{q.currentRevision}</code></td><td>{q.summary}</td>
              <td>{labelOf(CATEGORY_LABELS, q.category)}<small>{labelOf(NATURE_LABELS, q.nature)}</small></td><td>{labelOf(REFERENCE_STATE_LABELS, q.referenceState)}</td><td>{labelOf(TEXT_PROVENANCE_LABELS, q.textProvenance)}<small>{q.verificationNote}</small></td></tr>)}</tbody></table></ScrollRegion>}
          {e.editionStatus === 'CURRENT' && dd.document.provenanceType === 'USER_DECLARED' && <details className="tpr-form"><summary>Add a requirement reference to {e.editionLabel}</summary><div className="reg-grid">
            <label htmlFor="rcw-r-key">Requirement identifier<input id="rcw-r-key" value={reqForm.requirementKey} onChange={ev => setReqForm(f => ({...f, requirementKey: ev.target.value}))}/></label>
            <label htmlFor="rcw-r-sec">Cited section<input id="rcw-r-sec" value={reqForm.sectionReference} onChange={ev => setReqForm(f => ({...f, sectionReference: ev.target.value}))}/></label>
            <label htmlFor="rcw-r-cat">Category<select id="rcw-r-cat" value={reqForm.category} onChange={ev => setReqForm(f => ({...f, category: ev.target.value}))}>{Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="rcw-r-nat">Nature<select id="rcw-r-nat" value={reqForm.nature} onChange={ev => setReqForm(f => ({...f, nature: ev.target.value}))}>{Object.entries(NATURE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label htmlFor="rcw-r-sum">Internal summary (no verbatim licensed text)<textarea id="rcw-r-sum" value={reqForm.summary} onChange={ev => setReqForm(f => ({...f, summary: ev.target.value}))}/></label>
            <label htmlFor="rcw-r-note">Source / verification note<input id="rcw-r-note" value={reqForm.verificationNote} onChange={ev => setReqForm(f => ({...f, verificationNote: ev.target.value}))}/></label>
          </div><button className="cc-btn" disabled={busy !== null} onClick={() => { void saveRequirement(e.editionId); }}>Record requirement reference</button>{res('requirement')}</details>}
        </div>)}
        {dd.document.provenanceType === 'USER_DECLARED' && <details className="tpr-form"><summary>Register a new edition</summary><div className="reg-grid">
          <label htmlFor="rcw-e-label">Edition / version label<input id="rcw-e-label" value={edForm.editionLabel} onChange={ev => setEdForm(f => ({...f, editionLabel: ev.target.value}))}/></label>
          <label htmlFor="rcw-e-eff">Effective / application date note<input id="rcw-e-eff" value={edForm.effectiveDateNote} onChange={ev => setEdForm(f => ({...f, effectiveDateNote: ev.target.value}))}/></label>
          <label htmlFor="rcw-e-prov">Change provenance<input id="rcw-e-prov" value={edForm.changeProvenance} onChange={ev => setEdForm(f => ({...f, changeProvenance: ev.target.value}))}/></label>
          <label htmlFor="rcw-e-sup" className="tpr-check"><input id="rcw-e-sup" type="checkbox" checked={edForm.supersede} onChange={ev => { const v = ev.target.checked; setEdForm(f => ({...f, supersede: v})); }}/> Supersedes the current edition (explicit; nothing is migrated)</label>
        </div><button className="cc-btn" disabled={busy !== null} onClick={() => { void saveEdition(dd.document.documentId, dd.editions.find(x => x.editionStatus === 'CURRENT')?.editionId ?? null); }}>Record edition</button>{res('edition')}</details>}
      </section>}
      <details className="tpr-form"><summary>Register a reference document (user declared)</summary>
        <p className="pulse-fine">A user-registered document is recorded as declared and unverified. The source address is citation text only and is never fetched.</p>
        <div className="reg-grid">
          <label htmlFor="rcw-d-title">Title<input id="rcw-d-title" value={docForm.title} onChange={ev => setDocForm(f => ({...f, title: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-pub">Publisher / authority<input id="rcw-d-pub" value={docForm.publisher} onChange={ev => setDocForm(f => ({...f, publisher: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-cit">Citation identifier<input id="rcw-d-cit" value={docForm.citation} onChange={ev => setDocForm(f => ({...f, citation: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-class">Document type<select id="rcw-d-class" value={docForm.classification} onChange={ev => setDocForm(f => ({...f, classification: ev.target.value}))}>{Object.entries(CLASSIFICATION_LABELS).filter(([v]) => v !== 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-d-jur">Jurisdiction or scope<input id="rcw-d-jur" value={docForm.jurisdiction} onChange={ev => setDocForm(f => ({...f, jurisdiction: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-src">Source citation address (https, not fetched)<input id="rcw-d-src" value={docForm.sourceAddress} onChange={ev => setDocForm(f => ({...f, sourceAddress: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-lim">Content / license limitation<input id="rcw-d-lim" value={docForm.contentLimitation} onChange={ev => setDocForm(f => ({...f, contentLimitation: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-prov">Provenance note<input id="rcw-d-prov" value={docForm.provenanceNote} onChange={ev => setDocForm(f => ({...f, provenanceNote: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-ed">First edition label<input id="rcw-d-ed" value={docForm.editionLabel} onChange={ev => setDocForm(f => ({...f, editionLabel: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-eff">Effective date note<input id="rcw-d-eff" value={docForm.effectiveDateNote} onChange={ev => setDocForm(f => ({...f, effectiveDateNote: ev.target.value}))}/></label>
          <label htmlFor="rcw-d-chg">Edition provenance<input id="rcw-d-chg" value={docForm.changeProvenance} onChange={ev => setDocForm(f => ({...f, changeProvenance: ev.target.value}))}/></label>
        </div><button className="cc-btn" disabled={busy !== null} onClick={() => { void saveDocument(); }}>Register document</button>{res('document')}</details>
    </section>

    {/* ---- C. Applicability ---- */}
    {ov && <section className="chg-card tpr-wide" aria-labelledby="rcw-req-title">
      <h4 id="rcw-req-title">C. Applicability assessment</h4>
      <p className="pulse-fine">{APPLICABILITY_NOTE}</p>
      <div className="tpr-actions" role="group" aria-label="Requirement filters">
        <label htmlFor="rcw-f-cat">Category<select id="rcw-f-cat" value={filter.category} onChange={e => setFilter(f => ({...f, category: e.target.value}))}><option value="">All categories</option>{Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label htmlFor="rcw-f-status">Status<select id="rcw-f-status" value={filter.status} onChange={e => setFilter(f => ({...f, status: e.target.value}))}><option value="">All statuses</option>{Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      {rows.length === 0 ? <p className="cc-empty">No requirement references match this edition and filter.</p> : <ScrollRegion label="Requirements and applicability"><table className="dm-table tpr-table">
        <thead><tr><th scope="col">Requirement</th><th scope="col">Internal summary</th><th scope="col">Reference state</th><th scope="col">Applicability (recorded)</th><th scope="col">Traceability status</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.requirement.requirementId} className={r.requirement.requirementId === reqId ? 'tpr-row-selected' : ''}><td>{r.requirement.requirementKey}<small>{labelOf(CATEGORY_LABELS, r.requirement.category)}</small></td>
          <td>{r.requirement.summary}</td><td>{labelOf(REFERENCE_STATE_LABELS, r.requirement.referenceState)}</td><td>{dispositionWording(r.disposition, selDoc?.classification ?? '')}{r.applicability?.operatorRole ? <small>{labelOf(OPERATOR_ROLE_LABELS, r.applicability.operatorRole)}</small> : null}</td>
          <td><Tone tone={statusTone(r.status)}>{labelOf(STATUS_LABELS, r.status)}</Tone></td>
          <td><button className="cc-btn text" aria-label={`Review ${r.requirement.requirementKey}`} onClick={() => openRequirement(r.requirement.requirementId)}>Review</button></td></tr>)}</tbody></table></ScrollRegion>}
      {selected && <section className="tpr-detail" aria-labelledby="rcw-app-title">
        <h5 id="rcw-app-title" tabIndex={-1}>{selected.requirement.requirementKey} — applicability</h5>
        <p className="pulse-fine">{selected.requirement.summary} <small>({labelOf(TEXT_PROVENANCE_LABELS, selected.requirement.textProvenance)})</small></p>
        {selected.applicability ? <p className="pulse-fine">Recorded: <b>{dispositionWording(selected.applicability.disposition, rowDoc?.classification ?? '')}</b> (revision {selected.applicability.currentRevision}{selected.applicability.referenceOutdated ? ', reference version changed — review needed' : ''}). Reviewer “{selected.applicability.declaredReviewer ?? '—'}” is declared, not verified.</p>
          : <p className="pulse-fine">Not assessed. Nothing is assumed: no applicability, operator role or jurisdiction is inferred.</p>}
        {!retired && <div className="tpr-form" role="group" aria-label="Record applicability"><div className="reg-grid">
          <label htmlFor="rcw-a-disp">Disposition<select id="rcw-a-disp" value={appForm.disposition} onChange={e => setAppForm(f => ({...f, disposition: e.target.value}))}>
            {Object.entries(DISPOSITION_LABELS).filter(([v]) => v !== 'APPLICABLE_RECORDED' || canApplicable).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-a-role">Operator role (declared)<select id="rcw-a-role" value={appForm.operatorRole} onChange={e => setAppForm(f => ({...f, operatorRole: e.target.value}))}>{Object.entries(OPERATOR_ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-a-jur">Jurisdiction / adoption context<input id="rcw-a-jur" value={appForm.jurisdictionContext} onChange={e => setAppForm(f => ({...f, jurisdictionContext: e.target.value}))}/></label>
          <label htmlFor="rcw-a-rev">Declared reviewer (unverified){affirmative(appForm.disposition) ? ' — required' : ''}<input id="rcw-a-rev" value={appForm.declaredReviewer} onChange={e => setAppForm(f => ({...f, declaredReviewer: e.target.value}))}/></label>
          <label htmlFor="rcw-a-rat">Rationale{affirmative(appForm.disposition) ? ' — required (at least 25 characters)' : ''}<textarea id="rcw-a-rat" value={appForm.rationale} onChange={e => setAppForm(f => ({...f, rationale: e.target.value}))}/></label>
          {selected.applicability && <label htmlFor="rcw-a-why">Change reason<input id="rcw-a-why" value={appForm.changeReason} onChange={e => setAppForm(f => ({...f, changeReason: e.target.value}))}/></label>}
        </div><button className="cc-btn" disabled={busy !== null} onClick={() => { void saveApplicability(selected); }}>{selected.applicability ? 'Record revised applicability' : 'Record applicability'}</button>{res('applicability')}</div>}
        {appHist?.data && <ScrollRegion label="Applicability history"><table className="dm-table tpr-table"><thead><tr><th scope="col">Revision</th><th scope="col">Event</th><th scope="col">Disposition</th><th scope="col">Rationale</th><th scope="col">Reviewer (declared)</th><th scope="col">Recorded</th></tr></thead>
          <tbody>{appHist.data.history.map(h => <tr key={h.revision}><td>{h.revision}</td><td>{h.eventType ?? ''}{h.changeReason ? <small>{h.changeReason}</small> : null}</td><td>{labelOf(DISPOSITION_LABELS, h.disposition)}</td><td>{h.rationale ?? '—'}</td><td>{h.declaredReviewer ?? '—'}</td><td>{h.recordedAt ? stamp(h.recordedAt) : '—'}</td></tr>)}</tbody></table></ScrollRegion>}
      </section>}
    </section>}

    {/* ---- D. Crosswalk ---- */}
    {ov && <section className="chg-card tpr-wide" aria-labelledby="rcw-xw-title">
      <h4 id="rcw-xw-title">D. Control crosswalk</h4>
      <p className="pulse-fine">A crosswalk records how an existing governance control relates to a requirement reference. One control may support many requirements and one requirement may need many controls. A recorded relationship is not a compliance conclusion.</p>
      {byControl.size === 0 ? <p className="cc-empty">No active crosswalks are recorded for this edition.</p> : <ScrollRegion label="Crosswalks by control"><table className="dm-table tpr-table">
        <thead><tr><th scope="col">Control</th><th scope="col">Related requirements (relationship · review)</th></tr></thead>
        <tbody>{[...byControl.entries()].map(([cid, xs]) => <tr key={cid}><td>{controlTitle(cid)}<code>{cid}</code></td><td>{xs.map(x => <small key={x.crosswalkId}>{String(x.requirementKey ?? x.requirementId)} — {labelOf(RELATIONSHIP_LABELS, x.relationship)} · {labelOf(REVIEW_LABELS, x.reviewDisposition)}</small>)}</td></tr>)}</tbody></table></ScrollRegion>}
      {!selected ? <p className="cc-empty">Review a requirement in section C to record or inspect its crosswalks.</p> : <section className="tpr-detail" aria-labelledby="rcw-xwd-title">
        <h5 id="rcw-xwd-title">{selected.requirement.requirementKey} — crosswalks</h5>
        {selected.crosswalks.length === 0 ? <p className="cc-empty">No crosswalks are recorded for this requirement.</p> : <ScrollRegion label="Requirement crosswalks"><table className="dm-table tpr-table">
          <thead><tr><th scope="col">Control</th><th scope="col">Relationship</th><th scope="col">Rationale</th><th scope="col">Review (local note)</th><th scope="col">Traceability</th><th scope="col"><span className="cc-sr">Actions</span></th></tr></thead>
          <tbody>{selected.crosswalks.map(x => <tr key={x.crosswalkId}><td>{controlTitle(x.controlId)}<code>{x.controlId} · {x.crosswalkId} · r{x.currentRevision}</code></td><td>{labelOf(RELATIONSHIP_LABELS, x.relationship)}</td><td>{x.rationale}{x.evidenceLinks.map(l => <small key={l.evidenceId}>Evidence {l.title ?? l.evidenceId} — {labelOf(LINK_STATE_LABELS, l.liveState)}</small>)}</td>
            <td>{labelOf(REVIEW_LABELS, x.reviewDisposition)}{x.declaredReviewer ? <small>declared reviewer {x.declaredReviewer} (unverified)</small> : null}</td>
            <td><Tone tone={x.traceabilityState === 'REVIEWED_WITH_EVIDENCE_REFERENCES' || x.traceabilityState === 'NO_SUPPORTING_EVIDENCE' ? 'ok' : x.status !== 'ACTIVE' ? 'muted' : 'warn'}>{labelOf(CROSSWALK_STATE_LABELS, x.traceabilityState)}</Tone><small>{labelOf(RECORD_STATUS_LABELS, x.status)}</small></td>
            <td><button className="cc-btn text" aria-label={`History of ${x.crosswalkId}`} onClick={() => openCrosswalkHistory(x)}>History</button>
              {!retired && x.status === 'ACTIVE' && <button className="cc-btn text" disabled={busy !== null} aria-label={`Revise ${x.crosswalkId}`} onClick={() => startRevise(x)}>Revise</button>}
              {!retired && x.status === 'ACTIVE' && <button className="cc-btn text" disabled={busy !== null} aria-label={`Retire ${x.crosswalkId}`} onClick={() => { void retireCrosswalk(x); }}>Retire</button>}{res('xw-' + x.crosswalkId)}</td></tr>)}</tbody></table></ScrollRegion>}
        {res('xwrev')}
        {xwEdit && editX && <div className="tpr-form" role="group" aria-label={`Revise crosswalk ${editX.crosswalkId}`}>
          <h6>Revise {editX.controlId} ↔ {selected.requirement.requirementKey} (revision {editX.currentRevision} stays unchanged)</h6><div className="reg-grid">
          <label htmlFor="rcw-xr-rel">Relationship<select id="rcw-xr-rel" value={xwEdit.relationship} onChange={e => setXwEdit(f => f && ({...f, relationship: e.target.value}))}>{Object.entries(RELATIONSHIP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-xr-rev">Review disposition (local note)<select id="rcw-xr-rev" value={xwEdit.reviewDisposition} onChange={e => setXwEdit(f => f && ({...f, reviewDisposition: e.target.value}))}>{Object.entries(REVIEW_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-xr-rat">Rationale<textarea id="rcw-xr-rat" value={xwEdit.rationale} onChange={e => setXwEdit(f => f && ({...f, rationale: e.target.value}))}/></label>
          <label htmlFor="rcw-xr-who">Declared reviewer (unverified)<input id="rcw-xr-who" value={xwEdit.declaredReviewer} onChange={e => setXwEdit(f => f && ({...f, declaredReviewer: e.target.value}))}/></label>
          <label htmlFor="rcw-xr-ev">Add a QW14 evidence reference (optional)<select id="rcw-xr-ev" value={xwEdit.evidenceId} onChange={e => setXwEdit(f => f && ({...f, evidenceId: e.target.value}))}><option value="">No additional evidence</option>{admissible.filter(e => !editX.evidenceLinks.some(l => l.evidenceId === e.evidenceId)).map(e => <option key={e.evidenceId} value={e.evidenceId}>{e.title} ({e.evidenceId})</option>)}</select></label>
          {xwEdit.evidenceId && <label htmlFor="rcw-xr-evr">Evidence link reason<input id="rcw-xr-evr" value={xwEdit.evidenceReason} onChange={e => setXwEdit(f => f && ({...f, evidenceReason: e.target.value}))}/></label>}
          <label htmlFor="rcw-xr-why">Change reason<input id="rcw-xr-why" value={xwEdit.changeReason} onChange={e => setXwEdit(f => f && ({...f, changeReason: e.target.value}))}/></label>
        </div><div className="tpr-actions"><button className="cc-btn" disabled={busy !== null} onClick={() => { void reviseCrosswalk(editX); }}>Record crosswalk revision</button><button className="cc-btn text" onClick={() => setXwEdit(null)}>Cancel</button></div></div>}
        {xwHist?.data && <ScrollRegion label="Crosswalk history"><table className="dm-table tpr-table"><thead><tr><th scope="col">Revision</th><th scope="col">Event</th><th scope="col">Relationship</th><th scope="col">Review</th><th scope="col">Status</th><th scope="col">Recorded</th></tr></thead>
          <tbody>{xwHist.data.history.map(h => <tr key={h.revision}><td>{h.revision}</td><td>{h.eventType ?? ''}{h.changeReason ? <small>{h.changeReason}</small> : null}</td><td>{labelOf(RELATIONSHIP_LABELS, h.relationship)}</td><td>{labelOf(REVIEW_LABELS, h.reviewDisposition)}</td><td>{labelOf(RECORD_STATUS_LABELS, h.status)}</td><td>{h.recordedAt ? stamp(h.recordedAt) : '—'}</td></tr>)}</tbody></table></ScrollRegion>}
        {!retired && selected.requirement.referenceState !== 'SUPERSEDED_REFERENCE' && <details className="tpr-form"><summary>Record a crosswalk to a governance control</summary><div className="reg-grid">
          <label htmlFor="rcw-x-ctl">Governance control<select id="rcw-x-ctl" value={xwForm.controlId} onChange={e => setXwForm(f => ({...f, controlId: e.target.value}))}><option value="">Choose a control</option>{controls.map(c => <option key={c.controlId} value={c.controlId}>{c.controlId} — {c.title}</option>)}</select></label>
          <label htmlFor="rcw-x-rel">Relationship<select id="rcw-x-rel" value={xwForm.relationship} onChange={e => setXwForm(f => ({...f, relationship: e.target.value}))}>{Object.entries(RELATIONSHIP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-x-rat">Rationale<textarea id="rcw-x-rat" value={xwForm.rationale} onChange={e => setXwForm(f => ({...f, rationale: e.target.value}))}/></label>
          <label htmlFor="rcw-x-rev">Review disposition (local note)<select id="rcw-x-rev" value={xwForm.reviewDisposition} onChange={e => setXwForm(f => ({...f, reviewDisposition: e.target.value}))}>{Object.entries(REVIEW_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-x-who">Declared reviewer (unverified)<input id="rcw-x-who" value={xwForm.declaredReviewer} onChange={e => setXwForm(f => ({...f, declaredReviewer: e.target.value}))}/></label>
          <label htmlFor="rcw-x-ev">QW14 evidence reference (optional)<select id="rcw-x-ev" value={xwForm.evidenceId} onChange={e => setXwForm(f => ({...f, evidenceId: e.target.value}))}><option value="">No evidence reference</option>{admissible.map(e => <option key={e.evidenceId} value={e.evidenceId}>{e.title} ({e.evidenceId})</option>)}</select></label>
          {xwForm.evidenceId && <label htmlFor="rcw-x-evr">Evidence link reason<input id="rcw-x-evr" value={xwForm.evidenceReason} onChange={e => setXwForm(f => ({...f, evidenceReason: e.target.value}))}/></label>}
          <label htmlFor="rcw-x-rt">Governance record type (optional)<select id="rcw-x-rt" value={xwForm.recordType} onChange={e => setXwForm(f => ({...f, recordType: e.target.value}))}>{Object.entries(RECORD_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label htmlFor="rcw-x-rid">Governance record identifier<input id="rcw-x-rid" value={xwForm.recordId} onChange={e => setXwForm(f => ({...f, recordId: e.target.value}))}/></label>
          {xwForm.recordId && <label htmlFor="rcw-x-rr">Record link reason<input id="rcw-x-rr" value={xwForm.recordReason} onChange={e => setXwForm(f => ({...f, recordReason: e.target.value}))}/></label>}
        </div><button className="cc-btn" disabled={busy !== null || !xwForm.controlId} onClick={() => { void saveCrosswalk(selected); }}>Record crosswalk</button>{res('crosswalk')}</details>}
      </section>}
    </section>}

    {/* ---- E. Evidence traceability ---- */}
    {ov && <section className="chg-card tpr-wide" aria-labelledby="rcw-trace-title">
      <h4 id="rcw-trace-title">E. Evidence traceability</h4>
      <p className="pulse-fine">Each path reads requirement → control → referenced evidence or governance record. Records are referenced read-only; “available” means the record exists and is not withdrawn — its adequacy is not evaluated.</p>
      {(ov.crosswalks.filter(x => x.status === 'ACTIVE')).length === 0 ? <p className="cc-empty">No traceability paths are recorded.</p> : <ul className="rcw-paths">{ov.crosswalks.filter(x => x.status === 'ACTIVE').map(x => <li key={x.crosswalkId}>
        <b>{String(x.requirementKey ?? x.requirementId)}</b> → {x.controlId} {controlTitle(x.controlId)} → {x.evidenceLinks.length + x.recordLinks.length === 0 ? <span className="dm-bad">no evidence or record references (gap)</span>
          : [...x.evidenceLinks.map(l => `${l.title ?? l.evidenceId} (${labelOf(LINK_STATE_LABELS, l.liveState)})`), ...x.recordLinks.map(l => `${RECORD_TYPES[l.recordType] ?? l.recordType} ${l.recordId} (${labelOf(LINK_STATE_LABELS, l.liveState)})`)].join('; ')}
      </li>)}</ul>}
    </section>}

    {/* ---- F. Coverage and gaps ---- */}
    {ov && cov && <section className="chg-card tpr-wide" aria-labelledby="rcw-cov-title">
      <h4 id="rcw-cov-title">F. Coverage and gaps</h4>
      {cov.state === 'NOT_DETERMINED' ? <p className="cc-info-strip" role="status">Coverage not determined — {cov.notDeterminedReason}</p> : <dl className="pulse-facts dm-facts tpr-facts" aria-label="Coverage counts">
        <div><dt>Crosswalk coverage</dt><dd>{countText(cov.crosswalkCoverage, 'applicable requirements')}<small>{cov.crosswalkCoverage.label}</small></dd></div>
        <div><dt>Evidence references</dt><dd>{countText(cov.evidenceReferences, 'applicable requirements')}<small>{cov.evidenceReferences.label}</small></dd></div>
      </dl>}
      <ScrollRegion label="Coverage counts by status"><table className="dm-table tpr-table"><thead><tr><th scope="col">Recorded status</th><th scope="col">Requirements</th></tr></thead>
        <tbody>{([['Requirements in scope', 'requirementsInScope'], ['Recorded as applicable', 'applicableRecorded'], ['Not assessed', 'notAssessed'], ['Potentially applicable', 'potentiallyApplicable'], ['Awaiting legal review', 'requiresLegalReview'],
          ['Not applicable (recorded, excluded from denominator)', 'notApplicableRecorded'], ['Unmapped', 'unmapped'], ['Partially mapped', 'partiallyMapped'], ['Mapped', 'mapped'], ['Mapping review pending', 'mappingReviewPending'],
          ['Evidence unavailable', 'evidenceUnavailable'], ['Reference version changed', 'referenceVersionChanged']] as const).map(([l, key]) => <tr key={key}><td>{l}</td><td>{k[key] ?? 0}</td></tr>)}</tbody></table></ScrollRegion>
      <h5>By reference edition</h5>
      <ScrollRegion label="Coverage by edition"><table className="dm-table tpr-table"><thead><tr><th scope="col">Document · edition</th><th scope="col">Type</th><th scope="col">Crosswalk coverage</th><th scope="col">Not assessed</th></tr></thead>
        <tbody>{ov.coverageByEdition.map(e => <tr key={e.editionId}><td>{String(e.documentTitle ?? e.documentId ?? '')}<small>{String(e.editionLabel ?? '')}{e.editionStatus === 'SUPERSEDED' ? ' (superseded)' : ''}</small></td><td>{labelOf(CLASSIFICATION_LABELS, e.classification)}</td>
          <td>{e.coverage.state === 'NOT_DETERMINED' ? 'Not determined' : countText(e.coverage.crosswalkCoverage, 'applicable')}</td><td>{e.coverage.counts.notAssessed ?? 0}</td></tr>)}</tbody></table></ScrollRegion>
      <p className="pulse-fine">{cov.interpretation}</p>
    </section>}

    {/* ---- G. Change and monitoring ---- */}
    {ov && <section className="chg-card tpr-wide" aria-labelledby="rcw-chg-title">
      <h4 id="rcw-chg-title">G. Change and monitoring</h4>
      <p className="pulse-fine">There is no legal feed: new editions are registered explicitly and compared literally. {COMPARISON_NOTE}</p>
      <div className="reg-grid">
        <label htmlFor="rcw-c-from">Earlier edition<select id="rcw-c-from" value={cmpForm.from} onChange={e => setCmpForm(f => ({...f, from: e.target.value}))}><option value="">Choose</option>{allEditions.map(e => <option key={e.editionId} value={e.editionId}>{e.documentTitle ?? e.documentId} — {e.editionLabel}</option>)}</select></label>
        <label htmlFor="rcw-c-to">Later edition<select id="rcw-c-to" value={cmpForm.to} onChange={e => setCmpForm(f => ({...f, to: e.target.value}))}><option value="">Choose</option>{docEditions(allEditions.find(e => e.editionId === cmpForm.from)?.documentId).filter(e => e.editionId !== cmpForm.from).map(e => <option key={e.editionId} value={e.editionId}>{e.documentTitle ?? e.documentId} — {e.editionLabel}</option>)}</select></label>
      </div>
      <button className="cc-btn" disabled={!cmpForm.from || !cmpForm.to} onClick={() => { void runCompare(); }}>Compare editions</button>
      {cmp?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {cmp.message}</div>}
      {cmp?.data && <ScrollRegion label="Edition comparison"><table className="dm-table tpr-table"><thead><tr><th scope="col">Requirement</th><th scope="col">Result</th><th scope="col">Differing fields</th><th scope="col">Records pinned to the earlier edition</th></tr></thead>
        <tbody>{cmp.data.comparison.rows.map(r => <tr key={r.requirementKey}><td>{r.requirementKey}</td><td>{labelOf(COMPARISON_LABELS, r.result)}</td><td>{r.differingFields.join(', ') || '—'}</td><td>{r.recordsPinnedToFrom.applicability} applicability · {r.recordsPinnedToFrom.crosswalks} crosswalk(s) (not migrated)</td></tr>)}</tbody></table></ScrollRegion>}
      <h5>Mappings needing review</h5>
      {needsReview.length === 0 ? <p className="cc-empty">No active crosswalk is pinned to a changed reference, unreviewed or referencing unavailable evidence.</p> : <ul>{needsReview.map(x => <li key={x.crosswalkId}>{String(x.requirementKey ?? x.requirementId)} ↔ {x.controlId}: {labelOf(CROSSWALK_STATE_LABELS, x.traceabilityState)}{x.contextChanges.length ? ` (${x.contextChanges.join(', ').toLowerCase().replace(/_/g, ' ')})` : ''}</li>)}</ul>}
      <h5>Regulatory traceability findings</h5>
      <p className="pulse-fine">Raised by Governance Monitoring rules {ov.ruleIds.join(', ')} and acknowledged there; acknowledging records triage only — it does not clear or remediate a finding.</p>
      {ov.alerts.length === 0 ? <p className="cc-empty">No regulatory traceability findings are recorded for this AI system.</p> : <ScrollRegion label="Regulatory traceability findings"><table className="dm-table tpr-table"><thead><tr><th scope="col">Finding</th><th scope="col">Rule</th><th scope="col">Condition</th><th scope="col">Acknowledgment</th><th scope="col">First detected</th></tr></thead>
        <tbody>{ov.alerts.map(a => <tr key={a.alertId}><td>{a.title}<small><code>{a.alertId}</code> · source <code>{a.sourceRecordId}</code></small></td><td>{a.ruleId}<small>{RULE_TEXT[a.ruleId] ?? ''}</small></td>
          <td>{a.conditionState === 'ACTIVE' ? <Tone tone={a.severity === 'INFO' ? 'muted' : 'warn'}>Active ({a.severity.toLowerCase()})</Tone> : <Tone tone="ok">Cleared — condition evaluated and absent</Tone>}</td>
          <td>{a.acknowledgment === 'ACKNOWLEDGED' ? 'Acknowledged (not remediated)' : 'Unacknowledged'}</td><td>{stamp(a.firstDetectedAt)}</td></tr>)}</tbody></table></ScrollRegion>}
      {onOpenMonitoring && <button className="cc-btn text" onClick={() => onOpenMonitoring(systemId)}>Investigate and acknowledge in Governance Alerting →</button>}
    </section>}

    {/* ---- H. Export and limitations ---- */}
    {ov && <section className="chg-card tpr-wide" aria-labelledby="rcw-exp-title">
      <h4 id="rcw-exp-title">H. Export and limitations</h4>
      <p className="pulse-fine">Exports carry the schema version, source metadata, requirement identifiers, recorded applicability, crosswalk identifiers, evidence references, declared review provenance, calculation definitions and limitations. An export is not a certificate or compliance attestation.</p>
      <div className="tpr-actions" role="group" aria-label="Regulatory crosswalk exports">
        <button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('json'); }}>Export crosswalks (JSON)</button>
        <button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('csv'); }}>Export crosswalks (CSV)</button>
      </div>
      {res('export')}
      <details className="tpr-methods"><summary>Calculation definitions and limitations</summary>
        <dl>{Object.entries(ov.methods ?? {}).filter(([, v]) => typeof v === 'string').map(([key, v]) => <div key={key}><dt>{key}</dt><dd>{String(v)}</dd></div>)}</dl>
        <ul>{ov.limitations.map(l => <li key={l}>{l}</li>)}</ul></details>
    </section>}
  </section>;
}
