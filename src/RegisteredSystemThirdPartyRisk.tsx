import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {classifyEvidenceListOutcome, evidencePath} from './evidenceClient.mjs';
import {
  ADEQUACY_LABELS, ALTERNATIVE_LABELS, ANSWER_NOTE, BASIS_LABELS, byDomain, CLASSIFICATION_LABELS, classifyTprAssessmentOutcome, classifyTprAssessmentRevisionOutcome, classifyTprConcentrationOutcome,
  classifyTprDependencyDetailOutcome, classifyTprImpactOutcome, classifyTprLineageCandidatesOutcome, classifyTprMonitoringOutcome, classifyTprOfferingDetailOutcome, classifyTprOverviewOutcome, classifyTprSaveOutcome,
  classifyTprSupplierDetailOutcome, classifyTprSupplierListOutcome, COMPLETENESS_LABELS, CONCENTRATION_NOTE, CONTROL_NOTE, CONTROL_STATUS_LABELS, CRITICALITY_LABELS, CURRENCY_LABELS, currencyTone, DATA_USE_LABELS,
  DEPENDENCY_NOTE, DEPLOYMENT_LABELS, DIMENSION_LABELS, DISCLOSURE_LABELS, DISPOSITION_LABELS, DISPOSITION_NOTE, downloadTprExport, EXPOSURE_LABELS, exposureTone, IMPACT_NOTE, INDICATOR_NOTE, labelOf, LINK_STATE_LABELS,
  measureText, OBSERVATIONAL_NOTE, OFFERING_STATUS_LABELS, OFFERING_TYPE_LABELS, PROCESSING_ROLE_LABELS, PROVENANCE_LABELS, RECORD_STATUS_LABELS, REQUIREMENT_LABELS, RESPONSE_LABELS, ROLE_LABELS, RULE_TEXT,
  SUBPROCESSOR_ROLE_LABELS, SUPPLIER_NOTE, SUPPLIER_STATUS_LABELS, tprDirPath, tprPath, withQuery,
} from './thirdPartyRiskClient.mjs';
import type {
  AssessmentResponse, AssessmentRevisionResponse, AssessmentView, ConcentrationResponse, DependencyDetailResponse, ImpactResponse, LineageCandidatesResponse, MonitoringResponse, OfferingDetailResponse,
  OverviewResponse, SaveResponse, Settings, SupplierDetailResponse, SupplierListResponse,
} from './thirdPartyRiskClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-22 — Third-Party AI Risk Management on a registered AI system's detail view. Suppliers, offerings and
// subprocessors are RECORDED declarations (supplier evidence not verified); a dependency links a declared AI service to
// this system (runtime use not confirmed) and, optionally, to an explicit QW21 external lineage component by identifier.
// Due-diligence answers are supplier-REPORTED, contractual controls are declarations, exposure / concentration are
// documented recorded indicators (no composite score) and impact lists potentially affected systems (no outage is
// predicted). GMR-TPR-* findings come from the existing Governance Monitoring engine and are acknowledged there.
// Untrusted text is rendered as React text — never as HTML or Markdown.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Busy = null | 'supplier' | 'offering' | 'subprocessor' | 'dependency' | 'depRevise' | 'assessment' | 'export';
type Result = {ok: true; text: string} | {ok: false; messages: string[]} | null;
type SaveKind = 'supplier' | 'offering' | 'subprocessor' | 'dependency' | 'assessment';
type AnswerForm = {response: string; rationale: string; evidenceId: string};
type ControlForm = {status: string; note: string; evidenceId: string};
const LOADING = {phase: 'loading' as const, data: null, message: ''};
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'}) + ' UTC'; };
const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 12) + '…' : '—');
const errorList = (e: Record<string, unknown> | null) => e ? Object.entries(e).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : 'invalid'}`) : [];
const today = () => new Date().toISOString().slice(0, 10);
const EMPTY_SUPPLIER = {name: '', classification: 'FOUNDATION_MODEL_PROVIDER', serviceRole: '', description: '', declaredJurisdiction: '', relationshipOwner: '', relationshipStatus: 'PROSPECTIVE', criticality: 'NOT_ASSESSED',
  declaredProviderGroup: '', declaredAliases: '', subprocessorDisclosure: 'NOT_EVALUATED', provenanceType: 'USER_DECLARED', provenanceDescription: ''};
const EMPTY_OFFERING = {name: '', offeringType: 'HOSTED_LLM_API', description: '', declaredVersion: '', deploymentModel: 'NOT_DECLARED', dataProcessingRole: 'NOT_DETERMINED', operationalCriticality: 'NOT_ASSESSED', provenanceType: 'USER_DECLARED', provenanceDescription: ''};
const EMPTY_SUBPROCESSOR = {mode: 'registered' as 'registered' | 'unresolved', subprocessorSupplierId: '', declaredName: '', role: 'INFRASTRUCTURE_HOSTING', basis: 'SUPPLIER_DISCLOSURE_DECLARED', basisDescription: '', provenanceType: 'USER_DECLARED'};
const EMPTY_DEPENDENCY = {supplierId: '', offeringId: '', purpose: '', dependencyRole: 'PRIMARY_INFERENCE', materiality: 'NOT_ASSESSED', requirement: 'MANDATORY', dataUseContext: 'NOT_DETERMINED', alternativeProvider: 'NOT_EVALUATED',
  lineageComponentId: '', provenanceType: 'USER_DECLARED', provenanceDescription: ''};

function Tone({tone, children}: {tone: string; children: React.ReactNode}) {
  const icon = tone === 'ok' ? '●' : tone === 'warn' ? '◌' : tone === 'bad' ? '▲' : '◇';
  return <span className={'tpr-tone tpr-tone-' + tone}><span aria-hidden="true">{icon}</span> {children}</span>;
}

interface Props {
  record: RegisteredSystem;
  /** Dependency (TPD-…) or assessment (TPA-…) to open, e.g. arriving from a GMR-TPR alert. */
  focusRecordId?: string | null;
  /** Called after a fresh third-party write (alerts may have changed). */
  onRecorded?: () => void;
  /** Opens the existing Governance Alerting experience for this system. */
  onOpenMonitoring?: (systemId: string) => void;
}

export default function RegisteredSystemThirdPartyRisk({record, focusRecordId = null, onRecorded, onOpenMonitoring}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [overview, setOverview] = useState<Phase<OverviewResponse>>(LOADING);
  const [directory, setDirectory] = useState<Phase<SupplierListResponse>>(LOADING);
  const [conc, setConc] = useState<Phase<ConcentrationResponse>>(LOADING);
  const [monitor, setMonitor] = useState<MonitoringResponse | null>(null);
  const [cands, setCands] = useState<LineageCandidatesResponse | null>(null);
  const [evidence, setEvidence] = useState<Array<{evidenceId: string; title: string; status: string}>>([]);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [supDetail, setSupDetail] = useState<Phase<SupplierDetailResponse> | null>(null);
  const [offDetail, setOffDetail] = useState<Phase<OfferingDetailResponse> | null>(null);
  const [impact, setImpact] = useState<Phase<ImpactResponse> | null>(null);
  const [depId, setDepId] = useState<string | null>(null);
  const [depDetail, setDepDetail] = useState<Phase<DependencyDetailResponse> | null>(null);
  const [asm, setAsm] = useState<Phase<AssessmentResponse> | null>(null);
  const [revView, setRevView] = useState<Phase<AssessmentRevisionResponse> | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [supForm, setSupForm] = useState(EMPTY_SUPPLIER);
  const [offForm, setOffForm] = useState(EMPTY_OFFERING);
  const [spForm, setSpForm] = useState(EMPTY_SUBPROCESSOR);
  const [depForm, setDepForm] = useState(EMPTY_DEPENDENCY);
  const [depOff, setDepOff] = useState<{supplierId: string; offerings: SupplierDetailResponse['offerings']}>({supplierId: '', offerings: []});
  const [depEdit, setDepEdit] = useState<{requirement: string; materiality: string; dataUseContext: string; alternativeProvider: string; dependencyStatus: string; changeReason: string} | null>(null);
  const [asmForm, setAsmForm] = useState<null | {mode: 'record' | 'revise'; answers: Record<string, AnswerForm>; controls: Record<string, ControlForm>; assessmentDate: string; declaredAssessor: string;
    reviewDisposition: string; dispositionNote: string; nextReassessmentDate: string; findings: string; linkReason: string; revisionReason: string; materialChange: boolean}>(null);
  const keys = useRef<Record<string, string | null>>({});
  const lock = useRef(false);
  const req = useRef<Record<string, number>>({});
  const focusDone = useRef<string | null>(null);
  const next = (k: string) => (req.current[k] = (req.current[k] ?? 0) + 1);
  const current = (k: string, n: number) => req.current[k] === n;
  const phase = <T,>(r: {ok: true; result: T} | {ok: false; message: string}) => (r.ok ? {phase: 'ready' as const, data: r.result, message: ''} : {phase: 'error' as const, data: null, message: r.message});

  const loadOverview = useCallback(() => {
    const n = next('ov');
    return Promise.all([apiRequest<unknown>(tprPath(systemId)), apiRequest<unknown>(tprPath(systemId, 'monitoring-status')), apiRequest<unknown>(tprPath(systemId, 'lineage-candidates')), apiRequest<unknown>(evidencePath(systemId))])
      .then(([o, m, c, e]) => {
        if (!current('ov', n)) return;
        const r = classifyTprOverviewOutcome(o, systemId);
        setOverview(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
        const s = classifyTprMonitoringOutcome(m, systemId); setMonitor(s.ok ? s.result : null);
        const l = classifyTprLineageCandidatesOutcome(c, systemId); setCands(l.ok ? l.result : null);
        const v = classifyEvidenceListOutcome(e, systemId); setEvidence(v.ok ? v.result.records.map(x => ({evidenceId: x.evidenceId, title: x.title, status: x.status})) : []);
      });
  }, [systemId]);
  const loadDirectory = useCallback(() => {
    const n = next('dir');
    return Promise.all([apiRequest<unknown>(tprDirPath('suppliers')), apiRequest<unknown>(tprDirPath('concentration'))]).then(([d, c]) => {
      if (!current('dir', n)) return;
      const r = classifyTprSupplierListOutcome(d);
      setDirectory(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
      const k = classifyTprConcentrationOutcome(c);
      setConc(k.ok ? {phase: 'ready', data: k.result, message: ''} : st => ({phase: 'error', data: st.data, message: k.message}));
    });
  }, []);
  const loadSupplier = useCallback((id: string) => {
    const n = next('sup');
    return Promise.all([apiRequest<unknown>(tprDirPath('suppliers', id)), apiRequest<unknown>(tprDirPath('suppliers', id, 'impact'))]).then(([d, i]) => {
      if (!current('sup', n)) return;
      setSupDetail(phase(classifyTprSupplierDetailOutcome(d, id)));
      setImpact(phase(classifyTprImpactOutcome(i, id)));
    });
  }, []);
  const loadDependency = useCallback((id: string) => {
    const n = next('dep');
    return apiRequest<unknown>(tprPath(systemId, 'dependencies', id)).then(async o => {
      if (!current('dep', n)) return;
      const r = classifyTprDependencyDetailOutcome(o, id);
      setDepDetail(phase(r));
      const aid = r.ok ? r.result.assessment?.assessmentId ?? null : null;
      if (!aid) { setAsm(null); return; }
      const a = await apiRequest<unknown>(tprPath(systemId, 'assessments', aid));
      if (!current('dep', n)) return;
      setAsm(phase(classifyTprAssessmentOutcome(a, aid)));
    });
  }, [systemId]);
  const refreshAll = useCallback(() => Promise.all([loadOverview(), loadDirectory(), supplierId ? loadSupplier(supplierId) : null, depId ? loadDependency(depId) : null]),
    [loadOverview, loadDirectory, loadSupplier, loadDependency, supplierId, depId]);

  useEffect(() => { void loadOverview(); void loadDirectory(); }, [loadOverview, loadDirectory]);
  useEffect(() => () => { for (const k of Object.keys(req.current)) req.current[k]++; }, []);
  const openSupplier = (id: string) => { setSupplierId(id); setSupDetail(LOADING); setOffDetail(null); setImpact(null); setOffForm(EMPTY_OFFERING); setSpForm(EMPTY_SUBPROCESSOR); void loadSupplier(id); };
  const openOffering = (sid: string, oid: string) => {
    const n = next('off'); setOffDetail(LOADING);
    void apiRequest<unknown>(tprDirPath('suppliers', sid, 'offerings', oid)).then(o => { if (current('off', n)) setOffDetail(phase(classifyTprOfferingDetailOutcome(o, oid))); });
  };
  const openDependency = (id: string) => { setDepId(id); setDepDetail(LOADING); setAsm(null); setRevView(null); setDepEdit(null); setAsmForm(null); void loadDependency(id); };
  const openRevision = (aid: string, rev: number) => {
    const n = next('rev'); setRevView(LOADING);
    void apiRequest<unknown>(tprPath(systemId, 'assessments', aid, 'revisions', rev)).then(o => { if (current('rev', n)) setRevView(phase(classifyTprAssessmentRevisionOutcome(o, aid, rev))); });
  };
  // Arriving from a GMR-TPR alert: a dependency id opens it; an assessment id opens its dependency.
  useEffect(() => {
    if (!focusRecordId || focusDone.current === focusRecordId || !overview.data) return;
    const id = focusRecordId;
    const dep = overview.data.dependencies.find(d => d.dependencyId === id || d.assessment?.assessmentId === id);
    focusDone.current = id;
    if (dep) void Promise.resolve().then(() => { openDependency(dep.dependencyId); setTimeout(() => document.getElementById('tpr-dd-title')?.scrollIntoView?.({block: 'start'}), 0); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRecordId, overview.data]);
  // Offerings of the supplier chosen in the dependency form (explicit selection — never inferred).
  useEffect(() => {
    const sid = depForm.supplierId;
    if (!sid) return;
    const n = next('depoff');
    void apiRequest<unknown>(tprDirPath('suppliers', sid)).then(o => { if (!current('depoff', n)) return; const r = classifyTprSupplierDetailOutcome(o, sid); setDepOff({supplierId: sid, offerings: r.ok ? r.result.offerings.filter(x => x.offeringStatus !== 'RETIRED') : []}); });
  }, [depForm.supplierId]);
  const depOfferings = depOff.supplierId && depOff.supplierId === depForm.supplierId ? depOff.offerings : [];

  const ov = overview.data;
  const settings: Settings | null = ov?.settings ?? directory.data?.settings ?? null;
  const suppliers = useMemo(() => directory.data?.suppliers ?? [], [directory.data]);
  const deps = ov?.dependencies ?? [];
  const c = conc.data?.concentration ?? null;
  const activeAlerts = (monitor?.alerts ?? []).filter(a => a.conditionState === 'ACTIVE');
  const admissible = evidence.filter(e => e.status === 'SUBMITTED');

  const setResult = (k: string, r: Result) => setResults(x => ({...x, [k]: r}));
  const res = (k: string) => { const r = results[k]; return <div role="status">{r && (r.ok ? <p className="cc-info-strip cc-risk-confirm">✓ {r.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">⚠ {r.messages[0]}{r.messages.length > 1 && <ul>{r.messages.slice(1, 8).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>; };
  const monitorText = (r: SaveResponse) => r.monitoring.triggered ? ` Governance Monitoring evaluated: ${r.monitoring.newAlerts ?? 0} new, ${r.monitoring.clearedAlerts ?? 0} cleared alert(s).` : ` ${r.monitoring.reason ?? ''}`;

  /** One guarded write: a submission key is kept until the server answers, so a retry is an idempotent replay. */
  async function save(kind: Exclude<Busy, null>, k: SaveKind, path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH', done: (r: SaveResponse) => string) {
    if (lock.current) return null;
    lock.current = true; setBusy(kind); setResult(kind, null);
    keys.current[kind] = keys.current[kind] ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(path, {...body, submissionKey: keys.current[kind]}, method === 'PATCH' ? {method: 'PATCH'} : undefined);
      const r = classifyTprSaveOutcome(o, k);
      keys.current[kind] = null;
      if (!r.ok) {
        const extra = [...(r.existingId ? [`Existing record: ${r.existingId}`] : []), ...(r.cycle ? [`Declared cycle: ${r.cycle.join(' → ')}`] : []), ...errorList(r.fieldErrors)];
        setResult(kind, {ok: false, messages: [r.message, ...extra]}); return null;
      }
      setResult(kind, {ok: true, text: done(r.result) + monitorText(r.result)});
      await refreshAll();
      if (r.result.monitoring.triggered) onRecorded?.();
      return r.result;
    } finally { lock.current = false; setBusy(null); }
  }
  async function registerSupplier() {
    const f = supForm;
    const body: Record<string, unknown> = {name: f.name, classification: f.classification, serviceRole: f.serviceRole, description: f.description, relationshipOwner: f.relationshipOwner, relationshipStatus: f.relationshipStatus,
      criticality: f.criticality, subprocessorDisclosure: f.subprocessorDisclosure, provenanceType: f.provenanceType, provenanceDescription: f.provenanceDescription,
      declaredAliases: f.declaredAliases.split(',').map(s => s.trim()).filter(Boolean)};
    if (f.declaredJurisdiction.trim()) body.declaredJurisdiction = f.declaredJurisdiction;
    if (f.declaredProviderGroup.trim()) body.declaredProviderGroup = f.declaredProviderGroup;
    const ok = await save('supplier', 'supplier', tprDirPath('suppliers'), body, 'POST', r => `Recorded supplier ${r.supplier?.name} (${r.supplier?.supplierId}). Supplier evidence not verified.${r.aliasAdvisories?.length ? ` Advisory: the name matches a declared alias of ${r.aliasAdvisories.map(a => a.name).join(', ')} — records were not merged.` : ''}`);
    if (ok?.supplier) { setSupForm(EMPTY_SUPPLIER); openSupplier(ok.supplier.supplierId); }
  }
  async function registerOffering() {
    if (!supplierId) return;
    const f = offForm;
    const body: Record<string, unknown> = {name: f.name, offeringType: f.offeringType, description: f.description, deploymentModel: f.deploymentModel, dataProcessingRole: f.dataProcessingRole, operationalCriticality: f.operationalCriticality,
      provenanceType: f.provenanceType, provenanceDescription: f.provenanceDescription};
    if (f.declaredVersion.trim()) body.declaredVersion = f.declaredVersion.trim();
    const ok = await save('offering', 'offering', tprDirPath('suppliers', supplierId, 'offerings'), body, 'POST', r => `Declared AI service ${r.offering?.name} recorded (${r.offering?.offeringId}). Supplier evidence not verified.`);
    if (ok) setOffForm(EMPTY_OFFERING);
  }
  async function declareSubprocessor() {
    if (!supplierId) return;
    const f = spForm;
    const body: Record<string, unknown> = {role: f.role, basis: f.basis, basisDescription: f.basisDescription, provenanceType: f.provenanceType};
    if (f.mode === 'registered') body.subprocessorSupplierId = f.subprocessorSupplierId; else body.declaredName = f.declaredName;
    const ok = await save('subprocessor', 'subprocessor', tprDirPath('suppliers', supplierId, 'subprocessors'), body, 'POST',
      r => `Subprocessor declaration ${r.subprocessor?.subprocessorId} recorded${r.unresolved ? ' as an unresolved declared name (not matched to any supplier)' : ''}. Declared — not verified.`);
    if (ok) setSpForm(EMPTY_SUBPROCESSOR);
  }
  async function declareDependency() {
    const f = depForm;
    const body: Record<string, unknown> = {supplierId: f.supplierId, offeringId: f.offeringId, purpose: f.purpose, dependencyRole: f.dependencyRole, materiality: f.materiality, requirement: f.requirement,
      dataUseContext: f.dataUseContext, alternativeProvider: f.alternativeProvider, provenanceType: f.provenanceType, provenanceDescription: f.provenanceDescription};
    if (f.lineageComponentId) body.lineageComponentId = f.lineageComponentId;
    const ok = await save('dependency', 'dependency', tprPath(systemId, 'dependencies'), body, 'POST',
      r => `Dependency ${r.dependency?.dependencyId} recorded: ${r.dependency?.supplierName} — ${r.dependency?.offeringName}${r.dependency?.lineageComponentId ? `, linked to QW21 component ${r.dependency.lineageComponentId}` : ''}. Declared AI service — runtime use not confirmed.`);
    if (ok?.dependency) { setDepForm(EMPTY_DEPENDENCY); openDependency(ok.dependency.dependencyId); }
  }
  async function reviseDependency(d: DependencyDetailResponse) {
    if (!depEdit) return;
    const dep = d.dependency, changes: Record<string, unknown> = {};
    for (const k of ['requirement', 'materiality', 'dataUseContext', 'alternativeProvider', 'dependencyStatus'] as const) if (depEdit[k] !== dep[k]) changes[k] = depEdit[k];
    const ok = await save('depRevise', 'dependency', tprPath(systemId, 'dependencies', dep.dependencyId), {changes, expectedRevision: dep.currentRevision, changeReason: depEdit.changeReason}, 'PATCH',
      r => r.dependency?.dependencyStatus === 'RETIRED_RECORDED' ? `Dependency retired (recorded); history is kept. Retiring a dependency does not clear an active alert.` : `Dependency revision r${r.dependency?.currentRevision} recorded.`);
    if (ok) setDepEdit(null);
  }
  function startAssessment(mode: 'record' | 'revise', latest: AssessmentView | null) {
    if (!settings) return;
    const content = (latest?.content ?? {}) as {answers?: Array<{questionId: string; response: string; rationale: string | null; evidenceIds: string[]}>; controls?: Array<{controlId: string; status: string; note: string | null; evidenceIds: string[]}>;
      evidenceLinks?: Array<{linkReason: string}>; findings?: string[]; declaredAssessor?: string; dispositionNote?: string | null};
    const answers: Record<string, AnswerForm> = {}, controls: Record<string, ControlForm> = {};
    for (const q of settings.questionnaire.questions) { const a = content.answers?.find(x => x.questionId === q.questionId); answers[q.questionId] = {response: a?.response ?? '', rationale: a?.rationale ?? '', evidenceId: a?.evidenceIds[0] ?? ''}; }
    for (const ct of settings.controlCatalog.controls) { const x = content.controls?.find(y => y.controlId === ct.controlId); controls[ct.controlId] = {status: x?.status ?? '', note: x?.note ?? '', evidenceId: x?.evidenceIds[0] ?? ''}; }
    setAsmForm({mode, answers, controls, assessmentDate: latest?.assessmentDate ?? today(), declaredAssessor: content.declaredAssessor ?? '', reviewDisposition: latest?.reviewDisposition ?? 'NOT_REVIEWED',
      dispositionNote: content.dispositionNote ?? '', nextReassessmentDate: latest?.nextReassessmentDate ?? '', findings: (content.findings ?? []).join('\n'), linkReason: content.evidenceLinks?.[0]?.linkReason ?? 'Supplier statement supporting the recorded answers.',
      revisionReason: '', materialChange: false});
    setTimeout(() => document.getElementById('tpr-asm-form-title')?.scrollIntoView?.({block: 'start'}), 0);
  }
  async function saveAssessment() {
    if (!asmForm || !depId) return;
    const f = asmForm;
    const answers = Object.entries(f.answers).filter(([, a]) => a.response).map(([questionId, a]) => ({questionId, response: a.response, ...(a.rationale.trim() ? {rationale: a.rationale} : {}),
      ...(a.evidenceId && !['NOT_EVALUATED', 'NOT_APPLICABLE_DECLARED'].includes(a.response) ? {evidenceIds: [a.evidenceId]} : {})}));
    const controls = Object.entries(f.controls).filter(([, x]) => x.status).map(([controlId, x]) => ({controlId, status: x.status, ...(x.note.trim() ? {note: x.note} : {}),
      ...(x.evidenceId && x.status === 'DOCUMENTED_DECLARATION' ? {evidenceIds: [x.evidenceId]} : {})}));
    const used = [...new Set([...answers.flatMap(a => a.evidenceIds ?? []), ...controls.flatMap(x => x.evidenceIds ?? [])])].sort();
    const body: Record<string, unknown> = {questionnaireVersion: settings?.questionnaire.version, assessmentDate: f.assessmentDate, declaredAssessor: f.declaredAssessor, answers, controls,
      evidenceLinks: used.map(evidenceId => ({evidenceId, linkReason: f.linkReason})), findings: f.findings.split('\n').map(s => s.trim()).filter(Boolean), reviewDisposition: f.reviewDisposition,
      ...(f.dispositionNote.trim() ? {dispositionNote: f.dispositionNote} : {}), nextReassessmentDate: f.nextReassessmentDate || null};
    const a = asm?.data;
    const ok = f.mode === 'record'
      ? await save('assessment', 'assessment', tprPath(systemId, 'assessments'), {...body, dependencyId: depId}, 'POST', r => `Assessment ${r.assessment?.assessmentId} recorded (revision 1, SHA-256 ${short(r.assessment?.latest.contentSha256)}). Answers are supplier-reported — not verified.`)
      : a ? await save('assessment', 'assessment', tprPath(systemId, 'assessments', a.assessmentId, 'revisions'), {...body, expectedRevision: a.currentRevision, revisionReason: f.revisionReason, materialChange: f.materialChange}, 'POST',
        r => `Assessment revision ${r.assessment?.currentRevision} recorded. Earlier revisions are kept unchanged.`) : null;
    if (ok) setAsmForm(null);
  }
  async function exportData(scope: 'system' | 'directory', format: 'json' | 'csv') {
    if (lock.current) return;
    lock.current = true; setBusy('export'); setResult('export', null);
    try {
      const path = scope === 'system' ? withQuery(tprPath(systemId, 'export'), {format}) : withQuery(tprDirPath('export'), {format});
      const r = await downloadTprExport(path);
      if (!r.ok) { setResult('export', {ok: false, messages: [r.message]}); return; }
      if (typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(new Blob([r.bytes], {type: r.mediaType || 'application/octet-stream'}));
        const el = document.createElement('a'); el.href = url; el.download = r.fileName; document.body.appendChild(el); el.click(); el.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      setResult('export', {ok: true, text: `Exported ${r.fileName} (${format.toUpperCase()}, SHA-256 ${short(r.contentSha256)}${r.digestChecked ? ', digest checked' : ''}). Supplier evidence not verified.`});
    } finally { lock.current = false; setBusy(null); }
  }

  const inp = (id: string, label: string, value: string, on: (v: string) => void, hint?: string, type = 'text') => <label htmlFor={id}>{label}<input id={id} type={type} value={value} onChange={e => on(e.target.value)}/>{hint && <span className="reg-hint">{hint}</span>}</label>;
  const area = (id: string, label: string, value: string, on: (v: string) => void, hint?: string) => <label htmlFor={id}>{label}<textarea id={id} rows={2} value={value} onChange={e => on(e.target.value)}/>{hint && <span className="reg-hint">{hint}</span>}</label>;
  const sel = (id: string, label: string, value: string, options: readonly string[], on: (v: string) => void, labels?: Readonly<Record<string, string>>, blank?: string) => <label htmlFor={id}>{label}<select id={id} value={value} onChange={e => on(e.target.value)}>
    {blank !== undefined && <option value="">{blank}</option>}{options.map(o => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}</select></label>;
  const lvl = (l: string) => <Tone tone={exposureTone(l)}>{labelOf(EXPOSURE_LABELS, l)}</Tone>;
  const sd = supDetail?.data && supDetail.data.supplier.supplierId === supplierId ? supDetail.data : null;
  const dd = depDetail?.data && depDetail.data.dependency.dependencyId === depId ? depDetail.data : null;
  const ad = asm?.data && dd && asm.data.dependencyId === dd.dependency.dependencyId ? asm.data : null;
  const latest = ad?.latest ?? null;
  const evTitle = (id: string) => evidence.find(e => e.evidenceId === id)?.title ?? id;
  const counts = {
    suppliers: directory.data?.total ?? 0, offerings: suppliers.reduce((n, s) => n + (s.offeringCount ?? 0), 0), systems: c?.denominators.systemsWithAnyActiveDependency ?? 0,
    assessed: deps.filter(d => d.assessment).length, reassessGaps: deps.filter(d => d.dependencyStatus === 'ACTIVE' && (!d.assessment || (d.assessment.currency && d.assessment.currency.currency !== 'CURRENT_RECORDED'))).length,
    evidenceGaps: deps.reduce((n, d) => n + (d.assessment?.evidenceProblemCount ?? 0), 0), concentration: c?.suppliersAtOrAboveThreshold.length ?? 0, findings: activeAlerts.length,
  };

  return <section className="chg-history dm-section tpr-section" aria-labelledby="tpr-section-title">
    <h3 id="tpr-section-title" tabIndex={-1}>Third-Party AI Risk Management</h3>
    <p className="pulse-fine">Recorded suppliers, declared AI services and their dependencies for this AI system, with supplier-reported due diligence, declared contractual controls, recorded concentration and potential impact. {SUPPLIER_NOTE} {OBSERVATIONAL_NOTE}</p>
    {(overview.phase === 'loading' && !ov) && <p className="pulse-fine" role="status">Loading third-party AI risk…</p>}
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Third-party AI risk unavailable: {overview.message} <button className="cc-btn text" onClick={() => { void refreshAll(); }}>Retry</button></div>}
    {directory.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Supplier directory unavailable: {directory.message}</div>}
    {retired && <p className="pulse-fine">Retired systems are read-only: supplier dependencies and assessments can be viewed and exported, but nothing new can be recorded for this system.</p>}

    {/* ---- A. Supplier governance overview ---- */}
    {ov && <section className="chg-card tpr-wide" aria-labelledby="tpr-overview-title">
      <h4 id="tpr-overview-title">A. Supplier governance overview</h4>
      <dl className="pulse-facts dm-facts tpr-facts" aria-label="Third-party AI risk summary">
        <div><dt>Recorded suppliers</dt><dd>{counts.suppliers} <small>directory-wide</small></dd></div>
        <div><dt>Recorded offerings</dt><dd>{counts.offerings} <small>declared AI services</small></dd></div>
        <div><dt>Systems with supplier dependencies</dt><dd>{counts.systems} <small>non-retired, ACTIVE dependency</small></dd></div>
        <div><dt>This system</dt><dd>{ov.counts.active} active · {ov.counts.mandatoryActive} mandatory <small>{ov.counts.suppliers} supplier(s)</small></dd></div>
        <div><dt>Active assessments</dt><dd>{counts.assessed} <small>of {ov.counts.dependencies} dependencies</small></dd></div>
        <div><dt>Reassessment gaps</dt><dd>{counts.reassessGaps ? <Tone tone="warn">{counts.reassessGaps}</Tone> : 0} <small>not assessed, due, changed or undated</small></dd></div>
        <div><dt>Evidence gaps</dt><dd>{counts.evidenceGaps ? <Tone tone="warn">{counts.evidenceGaps}</Tone> : 0} <small>required evidence not linked or unavailable</small></dd></div>
        <div><dt>Recorded concentration</dt><dd>{counts.concentration} <small>supplier(s) at or above {c?.threshold ?? '—'} mandatory systems</small></dd></div>
        <div><dt>Active third-party findings</dt><dd>{monitor ? monitor.available ? counts.findings : <span className="dm-bad">Not evaluated — {monitor.note}</span> : '—'}</dd></div>
      </dl>
      <div className="tpr-actions" role="group" aria-label="Third-party exports">
        <button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('system', 'json'); }}>Export this system (JSON)</button>
        <button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('system', 'csv'); }}>Export this system (CSV)</button>
        <button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('directory', 'json'); }}>Export supplier directory (JSON)</button>
        <button className="cc-btn" disabled={busy !== null} onClick={() => { void exportData('directory', 'csv'); }}>Export supplier directory (CSV)</button>
      </div>
      {res('export')}
    </section>}

    {/* ---- B. Supplier directory ---- */}
    <section className="chg-card tpr-wide" aria-labelledby="tpr-dir-title">
      <h4 id="tpr-dir-title">B. Supplier directory</h4>
      <p className="pulse-fine">{SUPPLIER_NOTE} Similar names are never merged automatically; declared aliases only raise an advisory.</p>
      {suppliers.length === 0 && directory.phase === 'ready' ? <p className="cc-empty">No suppliers are recorded yet.</p> : <ScrollRegion label="Recorded suppliers"><table className="dm-table tpr-table">
        <caption className="cc-sr">Recorded suppliers</caption>
        <thead><tr><th scope="col">Recorded supplier</th><th scope="col">Classification</th><th scope="col">Relationship</th><th scope="col">Criticality</th><th scope="col">Offerings</th><th scope="col">Linked systems</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
        <tbody>{suppliers.map(s => <tr key={s.supplierId} className={s.supplierId === supplierId ? 'tpr-row-selected' : undefined}>
          <td>{s.name}<small><code>{s.supplierId}</code> · r{s.currentRevision}{s.declaredProviderGroup ? ` · declared group: ${s.declaredProviderGroup}` : ''}</small></td>
          <td>{labelOf(CLASSIFICATION_LABELS, s.classification)}</td><td>{labelOf(SUPPLIER_STATUS_LABELS, s.relationshipStatus)}</td><td>{labelOf(CRITICALITY_LABELS, s.criticality)}</td>
          <td>{s.offeringCount ?? 0}</td><td>{s.systemsWithActiveDependency ?? 0}</td>
          <td><button className="cc-btn text" aria-label={`Open supplier ${s.name}`} onClick={() => openSupplier(s.supplierId)}>Open</button></td></tr>)}</tbody></table></ScrollRegion>}
      <details className="tpr-form">
        <summary>Register a supplier</summary>
        <div className="reg-grid">
          {inp('tpr-s-name', 'Supplier name', supForm.name, v => setSupForm(f => ({...f, name: v})))}
          {sel('tpr-s-class', 'Classification', supForm.classification, settings?.supplierClassifications ?? Object.keys(CLASSIFICATION_LABELS), v => setSupForm(f => ({...f, classification: v})), CLASSIFICATION_LABELS)}
          {inp('tpr-s-role', 'Declared service role', supForm.serviceRole, v => setSupForm(f => ({...f, serviceRole: v})))}
          {inp('tpr-s-owner', 'Relationship owner', supForm.relationshipOwner, v => setSupForm(f => ({...f, relationshipOwner: v})))}
          {sel('tpr-s-status', 'Relationship status', supForm.relationshipStatus, (settings?.supplierStatuses ?? Object.keys(SUPPLIER_STATUS_LABELS)).filter(s => s !== 'RETIRED'), v => setSupForm(f => ({...f, relationshipStatus: v})), SUPPLIER_STATUS_LABELS)}
          {sel('tpr-s-crit', 'Criticality', supForm.criticality, Object.keys(CRITICALITY_LABELS), v => setSupForm(f => ({...f, criticality: v})), CRITICALITY_LABELS)}
          {inp('tpr-s-jur', 'Declared jurisdiction (optional)', supForm.declaredJurisdiction, v => setSupForm(f => ({...f, declaredJurisdiction: v})), 'As declared — not verified.')}
          {inp('tpr-s-group', 'Declared provider group (optional)', supForm.declaredProviderGroup, v => setSupForm(f => ({...f, declaredProviderGroup: v})), 'Used for grouping only when declared.')}
          {inp('tpr-s-alias', 'Declared aliases (comma-separated)', supForm.declaredAliases, v => setSupForm(f => ({...f, declaredAliases: v})))}
          {sel('tpr-s-disc', 'Subprocessor disclosure', supForm.subprocessorDisclosure, Object.keys(DISCLOSURE_LABELS), v => setSupForm(f => ({...f, subprocessorDisclosure: v})), DISCLOSURE_LABELS)}
          {sel('tpr-s-prov', 'Provenance', supForm.provenanceType, Object.keys(PROVENANCE_LABELS), v => setSupForm(f => ({...f, provenanceType: v})), PROVENANCE_LABELS)}
          {area('tpr-s-desc', 'Description', supForm.description, v => setSupForm(f => ({...f, description: v})))}
          {area('tpr-s-provd', 'Provenance description', supForm.provenanceDescription, v => setSupForm(f => ({...f, provenanceDescription: v})), 'Descriptive text only — URLs and file paths are refused (nothing is fetched).')}
        </div>
        <button className="cc-btn primary" disabled={busy !== null} onClick={() => { void registerSupplier(); }}>{busy === 'supplier' ? 'Recording…' : 'Record supplier'}</button>
        {res('supplier')}
      </details>

      {supDetail?.phase === 'loading' && <p className="pulse-fine" role="status">Loading supplier…</p>}
      {supDetail?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {supDetail.message}</div>}
      {sd && <section className="tpr-detail" aria-labelledby="tpr-sup-title">
        <h5 id="tpr-sup-title" tabIndex={-1}>Recorded supplier: {sd.supplier.name}</h5>
        <p className="pulse-fine"><Tone tone="muted">Supplier evidence not verified</Tone> · {labelOf(PROVENANCE_LABELS, sd.supplier.provenanceType)}: {sd.supplier.provenanceDescription}</p>
        <dl className="pulse-facts dm-facts">
          <div><dt>Declared service role</dt><dd>{sd.supplier.serviceRole}</dd></div>
          <div><dt>Relationship owner (declared)</dt><dd>{sd.supplier.relationshipOwner}</dd></div>
          <div><dt>Declared jurisdiction</dt><dd>{sd.supplier.declaredJurisdiction ?? 'Not declared'}</dd></div>
          <div><dt>Declared provider group</dt><dd>{sd.supplier.declaredProviderGroup ?? 'Not declared'}</dd></div>
          <div><dt>Declared aliases</dt><dd>{sd.supplier.declaredAliases.length ? sd.supplier.declaredAliases.join(', ') : 'None'}</dd></div>
          <div><dt>Subprocessor disclosure</dt><dd>{labelOf(DISCLOSURE_LABELS, sd.supplier.subprocessorDisclosure)}</dd></div>
        </dl>
        <p className="reg-prewrap">{sd.supplier.description}</p>
        {sd.aliasAdvisories.length > 0 && <p className="cc-info-strip">Advisory: similar declared aliases exist ({sd.aliasAdvisories.map(a => a.name).join(', ')}). Records are never merged automatically.</p>}

        <h6>Offering catalog</h6>
        {sd.offerings.length === 0 ? <p className="cc-empty">No offerings recorded.</p> : <ScrollRegion label="Offerings"><table className="dm-table tpr-table"><thead><tr><th scope="col">Declared AI service</th><th scope="col">Type</th><th scope="col">Deployment</th><th scope="col">Data-processing role</th><th scope="col">Status</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
          <tbody>{sd.offerings.map(o => <tr key={o.offeringId}><td>{o.name}<small><code>{o.offeringId}</code> · r{o.currentRevision}{o.declaredVersion ? ` · declared version ${o.declaredVersion}` : ' · version not declared'}</small></td><td>{labelOf(OFFERING_TYPE_LABELS, o.offeringType)}</td>
            <td>{labelOf(DEPLOYMENT_LABELS, o.deploymentModel)}</td><td>{labelOf(PROCESSING_ROLE_LABELS, o.dataProcessingRole)}</td><td>{labelOf(OFFERING_STATUS_LABELS, o.offeringStatus)}</td>
            <td><button className="cc-btn text" aria-label={`Open offering ${o.name}`} onClick={() => openOffering(sd.supplier.supplierId, o.offeringId)}>Details</button></td></tr>)}</tbody></table></ScrollRegion>}
        {offDetail?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {offDetail.message}</div>}
        {offDetail?.data && <div className="tpr-subdetail" aria-label="Offering details"><p><b>{offDetail.data.offering.name}</b> — {offDetail.data.offering.description}</p>
          <ul className="pulse-fine">{offDetail.data.revisions.map(r => <li key={r.revision}>r{r.revision} · {r.eventType} · {stamp(r.recordedAt ?? r.createdAt)}{r.changeReason ? ` — ${r.changeReason}` : ''}</li>)}</ul></div>}
        {sd.supplier.relationshipStatus !== 'RETIRED' && <details className="tpr-form"><summary>Register an offering</summary><div className="reg-grid">
          {inp('tpr-o-name', 'Offering name', offForm.name, v => setOffForm(f => ({...f, name: v})))}
          {sel('tpr-o-type', 'Offering type', offForm.offeringType, settings?.offeringTypes ?? Object.keys(OFFERING_TYPE_LABELS), v => setOffForm(f => ({...f, offeringType: v})), OFFERING_TYPE_LABELS)}
          {inp('tpr-o-ver', 'Declared version (optional)', offForm.declaredVersion, v => setOffForm(f => ({...f, declaredVersion: v})), 'Leave empty if not declared — no version is invented.')}
          {sel('tpr-o-dep', 'Deployment model', offForm.deploymentModel, Object.keys(DEPLOYMENT_LABELS), v => setOffForm(f => ({...f, deploymentModel: v})), DEPLOYMENT_LABELS)}
          {sel('tpr-o-role', 'Data-processing role', offForm.dataProcessingRole, Object.keys(PROCESSING_ROLE_LABELS), v => setOffForm(f => ({...f, dataProcessingRole: v})), PROCESSING_ROLE_LABELS)}
          {sel('tpr-o-crit', 'Operational criticality', offForm.operationalCriticality, Object.keys(CRITICALITY_LABELS), v => setOffForm(f => ({...f, operationalCriticality: v})), CRITICALITY_LABELS)}
          {sel('tpr-o-prov', 'Provenance', offForm.provenanceType, Object.keys(PROVENANCE_LABELS), v => setOffForm(f => ({...f, provenanceType: v})), PROVENANCE_LABELS)}
          {area('tpr-o-desc', 'Description', offForm.description, v => setOffForm(f => ({...f, description: v})))}
          {area('tpr-o-provd', 'Provenance description', offForm.provenanceDescription, v => setOffForm(f => ({...f, provenanceDescription: v})))}
        </div><button className="cc-btn primary" disabled={busy !== null} onClick={() => { void registerOffering(); }}>{busy === 'offering' ? 'Recording…' : 'Record offering'}</button>{res('offering')}</details>}

        <h6>Linked AI systems</h6>
        {sd.dependencySummary.linkedSystems.length === 0 ? <p className="cc-empty">No AI system dependencies are recorded on this supplier.</p> : <ScrollRegion label="Linked AI systems"><table className="dm-table tpr-table"><thead><tr><th scope="col">AI system</th><th scope="col">Offering</th><th scope="col">Requirement</th><th scope="col">Materiality</th><th scope="col">Status</th></tr></thead>
          <tbody>{sd.dependencySummary.linkedSystems.map(l => <tr key={l.dependencyId}><td>{l.name}<small><code>{l.systemId}</code> · {l.lifecycleStage}</small></td><td>{l.offeringName}</td><td>{labelOf(REQUIREMENT_LABELS, l.requirement)}</td><td>{labelOf(CRITICALITY_LABELS, l.materiality)}</td>
            <td>{labelOf(RECORD_STATUS_LABELS, l.dependencyStatus)}<small>runtime use not confirmed</small></td></tr>)}</tbody></table></ScrollRegion>}

        <h6>Declared subprocessors</h6>
        <p className="pulse-fine">Declared fourth parties recorded here only — full supply-chain visibility is not claimed. An unregistered name stays unresolved and is never matched to a supplier by name.</p>
        {sd.subprocessors.length === 0 ? <p className="cc-empty">No subprocessors declared.</p> : <ScrollRegion label="Declared subprocessors"><table className="dm-table tpr-table"><thead><tr><th scope="col">Subprocessor</th><th scope="col">Role</th><th scope="col">Basis</th><th scope="col">Status</th></tr></thead>
          <tbody>{sd.subprocessors.map(x => <tr key={x.subprocessorId}><td>{x.subprocessorName}<small>{x.resolution === 'REGISTERED_SUPPLIER' ? <code>{x.subprocessorSupplierId}</code> : 'Unresolved declared name'}</small></td><td>{labelOf(SUBPROCESSOR_ROLE_LABELS, x.role)}</td>
            <td>{labelOf(BASIS_LABELS, x.basis)}<small>{x.basisDescription}</small></td><td>{labelOf(RECORD_STATUS_LABELS, x.declarationStatus)}</td></tr>)}</tbody></table></ScrollRegion>}
        {sd.declaredAsSubprocessorBy.length > 0 && <p className="pulse-fine">Declared as a subprocessor by: {sd.declaredAsSubprocessorBy.map(x => x.supplierName).join(', ')}.</p>}
        {sd.supplier.relationshipStatus !== 'RETIRED' && <details className="tpr-form"><summary>Declare a subprocessor</summary><div className="reg-grid">
          {sel('tpr-x-mode', 'Subprocessor', spForm.mode, ['registered', 'unresolved'], v => setSpForm(f => ({...f, mode: v as 'registered' | 'unresolved'})), {registered: 'A recorded supplier', unresolved: 'An unregistered declared name'})}
          {spForm.mode === 'registered'
            ? sel('tpr-x-sup', 'Recorded supplier', spForm.subprocessorSupplierId, suppliers.filter(s => s.supplierId !== sd.supplier.supplierId).map(s => s.supplierId), v => setSpForm(f => ({...f, subprocessorSupplierId: v})), Object.fromEntries(suppliers.map(s => [s.supplierId, s.name])), 'Choose a supplier')
            : inp('tpr-x-name', 'Declared name', spForm.declaredName, v => setSpForm(f => ({...f, declaredName: v})))}
          {sel('tpr-x-role', 'Role', spForm.role, Object.keys(SUBPROCESSOR_ROLE_LABELS), v => setSpForm(f => ({...f, role: v})), SUBPROCESSOR_ROLE_LABELS)}
          {sel('tpr-x-basis', 'Relationship basis', spForm.basis, Object.keys(BASIS_LABELS), v => setSpForm(f => ({...f, basis: v})), BASIS_LABELS)}
          {area('tpr-x-desc', 'Basis description', spForm.basisDescription, v => setSpForm(f => ({...f, basisDescription: v})))}
        </div><button className="cc-btn primary" disabled={busy !== null} onClick={() => { void declareSubprocessor(); }}>{busy === 'subprocessor' ? 'Recording…' : 'Record subprocessor declaration'}</button>{res('subprocessor')}</details>}

        <h6>Supplier revision history</h6>
        <ScrollRegion label="Supplier revision history"><table className="dm-table tpr-table"><thead><tr><th scope="col">Revision</th><th scope="col">Event</th><th scope="col">Status</th><th scope="col">Criticality</th><th scope="col">Reason</th><th scope="col">Recorded</th></tr></thead>
          <tbody>{sd.revisions.map(r => <tr key={r.revision}><td>r{r.revision}</td><td>{r.eventType}</td><td>{labelOf(SUPPLIER_STATUS_LABELS, r.relationshipStatus)}</td><td>{labelOf(CRITICALITY_LABELS, r.criticality)}</td><td>{r.changeReason ?? '—'}</td><td>{stamp(r.recordedAt ?? r.createdAt)}<small>unverified local actor</small></td></tr>)}</tbody></table></ScrollRegion>
      </section>}
    </section>

    {/* ---- C. Supplier dependency workspace ---- */}
    {ov && <section className="chg-card tpr-wide" aria-labelledby="tpr-dep-title">
      <h4 id="tpr-dep-title">C. Supplier dependency workspace</h4>
      <p className="cc-info-strip tpr-declared-note" role="note"><b>Registered supplier metadata — not a verified infrastructure integration.</b> {DEPENDENCY_NOTE}</p>
      {deps.length === 0 ? <p className="cc-empty">No supplier dependencies are recorded for this AI system.</p> : <ScrollRegion label="Supplier dependencies"><table className="dm-table tpr-table">
        <caption className="cc-sr">Supplier dependencies of {record.name}</caption>
        <thead><tr><th scope="col">Recorded supplier — declared AI service</th><th scope="col">Role</th><th scope="col">Requirement</th><th scope="col">Materiality</th><th scope="col">Data use (declared)</th><th scope="col">QW21 link</th><th scope="col">Assessment</th><th scope="col"><span className="cc-sr">Open</span></th></tr></thead>
        <tbody>{deps.map(d => <tr key={d.dependencyId} className={d.dependencyId === depId ? 'tpr-row-selected' : undefined}>
          <td>{d.supplierName} — {d.offeringName}<small><code>{d.dependencyId}</code> · r{d.currentRevision} · {labelOf(RECORD_STATUS_LABELS, d.dependencyStatus)} · runtime use not confirmed</small></td>
          <td>{labelOf(ROLE_LABELS, d.dependencyRole)}</td><td>{labelOf(REQUIREMENT_LABELS, d.requirement)}</td><td>{labelOf(CRITICALITY_LABELS, d.materiality)}</td><td>{labelOf(DATA_USE_LABELS, d.dataUseContext)}</td>
          <td>{d.lineageComponentId ? <><code>{d.lineageComponentId}</code><small>explicit identifier — declaration</small></> : '—'}</td>
          <td>{d.assessment ? d.assessment.currency ? <Tone tone={currencyTone(d.assessment.currency.currency)}>{labelOf(CURRENCY_LABELS, d.assessment.currency.currency)}</Tone> : <Tone tone="bad">Digest mismatch — not derived</Tone> : <Tone tone="warn">Not assessed</Tone>}</td>
          <td><button className="cc-btn text" aria-label={`Open dependency on ${d.offeringName}`} onClick={() => openDependency(d.dependencyId)}>Open</button></td></tr>)}</tbody></table></ScrollRegion>}
      {!retired && <details className="tpr-form"><summary>Link an offering to this AI system</summary><div className="reg-grid">
        {sel('tpr-d-sup', 'Recorded supplier', depForm.supplierId, suppliers.filter(s => s.relationshipStatus !== 'RETIRED').map(s => s.supplierId), v => setDepForm(f => ({...f, supplierId: v, offeringId: ''})), Object.fromEntries(suppliers.map(s => [s.supplierId, s.name])), 'Choose a supplier')}
        {sel('tpr-d-off', 'Declared AI service (offering)', depForm.offeringId, depOfferings.map(o => o.offeringId), v => setDepForm(f => ({...f, offeringId: v})), Object.fromEntries(depOfferings.map(o => [o.offeringId, o.name])), depForm.supplierId ? 'Choose an offering' : 'Choose a supplier first')}
        {sel('tpr-d-role', 'Dependency role', depForm.dependencyRole, settings?.dependencyRoles ?? Object.keys(ROLE_LABELS), v => setDepForm(f => ({...f, dependencyRole: v})), ROLE_LABELS)}
        {sel('tpr-d-req', 'Requirement', depForm.requirement, ['MANDATORY', 'OPTIONAL'], v => setDepForm(f => ({...f, requirement: v})), REQUIREMENT_LABELS)}
        {sel('tpr-d-mat', 'Declared materiality', depForm.materiality, Object.keys(CRITICALITY_LABELS), v => setDepForm(f => ({...f, materiality: v})), CRITICALITY_LABELS)}
        {sel('tpr-d-data', 'Data-use context (declared)', depForm.dataUseContext, Object.keys(DATA_USE_LABELS), v => setDepForm(f => ({...f, dataUseContext: v})), DATA_USE_LABELS)}
        {sel('tpr-d-alt', 'Alternative provider', depForm.alternativeProvider, Object.keys(ALTERNATIVE_LABELS), v => setDepForm(f => ({...f, alternativeProvider: v})), ALTERNATIVE_LABELS)}
        {sel('tpr-d-lcm', 'QW21 external dependency (optional)', depForm.lineageComponentId, (cands?.candidates ?? []).map(x => x.componentId), v => setDepForm(f => ({...f, lineageComponentId: v})), Object.fromEntries((cands?.candidates ?? []).map(x => [x.componentId, `${x.displayName} (${x.componentId})`])), cands?.candidates.length ? 'No QW21 link' : 'No ACTIVE declared external component')}
        {area('tpr-d-purpose', 'Dependency purpose', depForm.purpose, v => setDepForm(f => ({...f, purpose: v})))}
        {area('tpr-d-provd', 'Provenance description', depForm.provenanceDescription, v => setDepForm(f => ({...f, provenanceDescription: v})))}
      </div>
      <p className="pulse-fine">Only ACTIVE user-registered external lineage components of this AI system can be linked, by identifier. Supplier and component names are never matched.</p>
      <button className="cc-btn primary" disabled={busy !== null || !depForm.supplierId || !depForm.offeringId} onClick={() => { void declareDependency(); }}>{busy === 'dependency' ? 'Recording…' : 'Record dependency'}</button>{res('dependency')}</details>}

      {depDetail?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {depDetail.message}</div>}
      {dd && <section className="tpr-detail" aria-labelledby="tpr-depd-title">
        <h5 id="tpr-depd-title" tabIndex={-1}>Dependency {dd.dependency.dependencyId}: {dd.dependency.supplierName} — {dd.dependency.offeringName}</h5>
        <p className="pulse-fine">{dd.dependency.purpose} · {labelOf(PROVENANCE_LABELS, dd.dependency.provenanceType)}: {dd.dependency.provenanceDescription} · pinned supplier r{dd.dependency.pinnedSupplierRevision}, offering r{dd.dependency.pinnedOfferingRevision}</p>
        <ScrollRegion label="Dependency history"><table className="dm-table tpr-table"><thead><tr><th scope="col">Revision</th><th scope="col">Event</th><th scope="col">Status</th><th scope="col">Requirement</th><th scope="col">Materiality</th><th scope="col">Data use</th><th scope="col">Reason</th></tr></thead>
          <tbody>{dd.revisions.map(r => <tr key={r.revision}><td>r{r.revision}</td><td>{r.eventType}</td><td>{labelOf(RECORD_STATUS_LABELS, r.dependencyStatus)}</td><td>{labelOf(REQUIREMENT_LABELS, r.requirement)}</td><td>{labelOf(CRITICALITY_LABELS, r.materiality)}</td><td>{labelOf(DATA_USE_LABELS, r.dataUseContext)}</td><td>{r.changeReason ?? '—'}</td></tr>)}</tbody></table></ScrollRegion>
        {!retired && dd.dependency.dependencyStatus === 'ACTIVE' && (depEdit === null
          ? <button className="cc-btn" onClick={() => setDepEdit({requirement: dd.dependency.requirement, materiality: dd.dependency.materiality, dataUseContext: dd.dependency.dataUseContext, alternativeProvider: dd.dependency.alternativeProvider, dependencyStatus: dd.dependency.dependencyStatus, changeReason: ''})}>Revise dependency</button>
          : <div className="tpr-form" role="group" aria-label="Revise dependency"><div className="reg-grid">
            {sel('tpr-de-req', 'Requirement', depEdit.requirement, ['MANDATORY', 'OPTIONAL'], v => setDepEdit(e => e && ({...e, requirement: v})), REQUIREMENT_LABELS)}
            {sel('tpr-de-mat', 'Declared materiality', depEdit.materiality, Object.keys(CRITICALITY_LABELS), v => setDepEdit(e => e && ({...e, materiality: v})), CRITICALITY_LABELS)}
            {sel('tpr-de-data', 'Data-use context', depEdit.dataUseContext, Object.keys(DATA_USE_LABELS), v => setDepEdit(e => e && ({...e, dataUseContext: v})), DATA_USE_LABELS)}
            {sel('tpr-de-alt', 'Alternative provider', depEdit.alternativeProvider, Object.keys(ALTERNATIVE_LABELS), v => setDepEdit(e => e && ({...e, alternativeProvider: v})), ALTERNATIVE_LABELS)}
            {sel('tpr-de-status', 'Status', depEdit.dependencyStatus, Object.keys(RECORD_STATUS_LABELS), v => setDepEdit(e => e && ({...e, dependencyStatus: v})), RECORD_STATUS_LABELS)}
            {inp('tpr-de-reason', 'Change reason', depEdit.changeReason, v => setDepEdit(e => e && ({...e, changeReason: v})))}
          </div><button className="cc-btn primary" disabled={busy !== null} onClick={() => { void reviseDependency(dd); }}>{busy === 'depRevise' ? 'Recording…' : 'Record revision'}</button> <button className="cc-btn text" onClick={() => setDepEdit(null)}>Cancel</button>{res('depRevise')}</div>)}
      </section>}
    </section>}

    {/* ---- D. Due-diligence workspace & E. Contractual controls ---- */}
    {dd && <section className="chg-card tpr-wide" aria-labelledby="tpr-dd-title">
      <h4 id="tpr-dd-title" tabIndex={-1}>D. Due-diligence workspace — {dd.dependency.supplierName} — {dd.dependency.offeringName}</h4>
      <p className="pulse-fine">{ANSWER_NOTE} Questionnaire {settings?.questionnaire.version} (illustrative internal demonstration). A missing answer is recorded as not evaluated — never as favourable.</p>
      {asm?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {asm.message}</div>}
      {!dd.assessment && <p className="cc-empty">No assessment is recorded for this dependency{dd.dependency.requirement === 'MANDATORY' ? ' — a mandatory dependency without an assessment raises GMR-TPR-001' : ''}.</p>}
      {latest && <>
        <dl className="pulse-facts dm-facts" aria-label="Assessment status">
          <div><dt>Assessment</dt><dd><code>{ad?.assessmentId}</code> · revision {latest.revision} of {ad?.currentRevision}</dd></div>
          <div><dt>Integrity</dt><dd>{latest.integrity === 'VERIFIED' ? <>Digest matches <small>SHA-256 {short(latest.contentSha256)} — consistency check only</small></> : <Tone tone="bad">Digest mismatch — content not derived</Tone>}</dd></div>
          {latest.exposure && <div><dt>Completeness</dt><dd>{labelOf(COMPLETENESS_LABELS, latest.exposure.assessmentCompleteness.level)} <small>{latest.exposure.assessmentCompleteness.numerator} / {latest.exposure.assessmentCompleteness.denominator} answered · {latest.exposure.assessmentCompleteness.unknownCount} unknown · {latest.exposure.assessmentCompleteness.missingCount} missing</small></dd></div>}
          {latest.currency && <div><dt>Reassessment</dt><dd><Tone tone={currencyTone(latest.currency.currency)}>{labelOf(CURRENCY_LABELS, latest.currency.currency)}</Tone> <small>next: {latest.nextReassessmentDate ?? 'not declared'}{latest.currency.contextChanges.length ? ` · ${latest.currency.contextChanges.join(', ')}` : ''}</small></dd></div>}
          <div><dt>Review disposition</dt><dd>{labelOf(DISPOSITION_LABELS, latest.reviewDisposition)} <small>{DISPOSITION_NOTE}</small></dd></div>
          <div><dt>Declared assessor</dt><dd>{latest.declaredAssessor ?? '—'} <small>assessment date {latest.assessmentDate} · unverified local actor</small></dd></div>
        </dl>
        {latest.answerStates && settings && <div className="tpr-domains">{byDomain(latest.answerStates, settings.questionnaire.domains).map(dom => <section key={dom.domainId} aria-labelledby={'tpr-dom-' + dom.domainId}>
          <h6 id={'tpr-dom-' + dom.domainId}>{dom.title}</h6>
          <ScrollRegion label={dom.title}><table className="dm-table tpr-table"><thead><tr><th scope="col">Question</th><th scope="col">Recorded answer</th><th scope="col">Evidence reference</th><th scope="col">Evidence state</th></tr></thead>
            <tbody>{dom.states.map(s => { const q = settings.questionnaire.questions.find(x => x.questionId === s.questionId); return <tr key={s.questionId} className={s.missing || s.response === 'NOT_EVALUATED' ? 'tpr-row-missing' : undefined}>
              <td><code>{s.questionId}</code> {q?.text}{s.evidenceExpectation === 'REQUIRED_FOR_AFFIRMATIVE' && <small>evidence expected for an affirmative answer</small>}</td>
              <td>{s.missing ? <Tone tone="warn">Missing response</Tone> : labelOf(RESPONSE_LABELS, s.response)}{s.rationale && <small>{s.rationale}</small>}</td>
              <td>{s.evidenceIds.length ? s.evidenceIds.map(id => <span key={id}>{evTitle(id)} <small><code>{id}</code></small></span>) : '—'}</td>
              <td>{s.evidenceAdequacy === 'NOT_REQUIRED' ? '—' : <Tone tone={s.evidenceAdequacy === 'EVIDENCE_AVAILABLE' ? 'ok' : 'warn'}>{labelOf(ADEQUACY_LABELS, s.evidenceAdequacy)}</Tone>}</td></tr>; })}</tbody></table></ScrollRegion>
        </section>)}</div>}
        {latest.evidenceLinks.length > 0 && <><h6>Linked QW14 evidence</h6><ScrollRegion label="Linked evidence"><table className="dm-table tpr-table"><thead><tr><th scope="col">Evidence</th><th scope="col">Link reason</th><th scope="col">State at record</th><th scope="col">Current state</th></tr></thead>
          <tbody>{latest.evidenceLinks.map(l => <tr key={l.evidenceId}><td>{l.title ?? l.evidenceId}<small><code>{l.evidenceId}</code></small></td><td>{l.linkReason}</td><td>{l.statusAtRecord}</td>
            <td><Tone tone={l.liveState === 'AVAILABLE' ? 'ok' : 'bad'}>{labelOf(LINK_STATE_LABELS, l.liveState)}</Tone>{l.contentChangedSinceLink && <small>content changed since linking</small>}</td></tr>)}</tbody></table></ScrollRegion>
          <p className="pulse-fine">Supplier evidence not verified: an available evidence record supports a reported answer; it does not prove the claim.</p></>}

        {/* E. Contractual controls */}
        {latest.controlStates && <section aria-labelledby="tpr-ctl-title"><h5 id="tpr-ctl-title">E. Contractual controls</h5>
          <p className="pulse-fine">{CONTROL_NOTE}</p>
          <ScrollRegion label="Contractual controls"><table className="dm-table tpr-table"><thead><tr><th scope="col">Control</th><th scope="col">Declared status</th><th scope="col">Evidence reference</th><th scope="col">Gap</th></tr></thead>
            <tbody>{latest.controlStates.map(s => <tr key={s.controlId} className={s.recordedGap ? 'tpr-row-gap' : s.missing ? 'tpr-row-missing' : undefined}><td>{s.title}<small><code>{s.controlId}</code></small></td>
              <td>{s.missing ? <Tone tone="warn">Not evaluated (not declared)</Tone> : labelOf(CONTROL_STATUS_LABELS, s.status)}{s.note && <small>{s.note}</small>}</td>
              <td>{s.evidenceIds.length ? s.evidenceIds.map(id => <span key={id}>{evTitle(id)} <small><code>{id}</code></small></span>) : '—'}</td>
              <td>{s.recordedGap ? <Tone tone="bad">Recorded gap</Tone> : s.status === 'DOCUMENTED_DECLARATION' && s.evidenceAdequacy !== 'EVIDENCE_AVAILABLE' ? <Tone tone="warn">Contractual evidence unavailable</Tone> : s.status === 'NOT_EVALUATED' ? <Tone tone="muted">Unknown</Tone> : '—'}</td></tr>)}</tbody></table></ScrollRegion>
        </section>}

        <h6>Assessment history</h6>
        <ScrollRegion label="Assessment history"><table className="dm-table tpr-table"><thead><tr><th scope="col">Revision</th><th scope="col">Assessment date</th><th scope="col">Next reassessment</th><th scope="col">Disposition (local note)</th><th scope="col">Reason</th><th scope="col">SHA-256</th><th scope="col"><span className="cc-sr">View</span></th></tr></thead>
          <tbody>{ad?.revisions.map(r => <tr key={r.revision}><td>r{r.revision}{r.materialChange && <small>material change</small>}</td><td>{r.assessmentDate}</td><td>{r.nextReassessmentDate ?? 'Not declared'}</td><td>{labelOf(DISPOSITION_LABELS, r.reviewDisposition)}</td>
            <td>{r.revisionReason ?? 'Initial assessment'}</td><td><code>{short(r.contentSha256)}</code></td><td><button className="cc-btn text" aria-label={`View assessment revision ${r.revision}`} onClick={() => ad && openRevision(ad.assessmentId, r.revision)}>View</button></td></tr>)}</tbody></table></ScrollRegion>
        {revView?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {revView.message}</div>}
        {revView?.data && <div className="tpr-subdetail" aria-label={`Assessment revision ${revView.data.revision.revision}`}>
          <p><b>Revision {revView.data.revision.revision}</b> (immutable, recorded {stamp(revView.data.revision.recordedAt)}) · SHA-256 <code>{short(revView.data.revision.contentSha256)}</code> · questionnaire {revView.data.revision.pinned.questionnaireVersion} · dependency r{revView.data.revision.pinned.dependencyRevision}</p>
          {revView.data.revision.answerStates && <ul className="tpr-rev-answers">{revView.data.revision.answerStates.map(s => <li key={s.questionId}><code>{s.questionId}</code> {s.missing ? 'Missing response' : labelOf(RESPONSE_LABELS, s.response)}</li>)}</ul>}
          {revView.data.revision.gaps && revView.data.revision.gaps.contractualGaps.length > 0 && <p className="pulse-fine">Recorded contractual gaps: {revView.data.revision.gaps.contractualGaps.map(g => `${g.controlId} (${labelOf(CONTROL_STATUS_LABELS, g.status)})`).join(', ')}</p>}
        </div>}
      </>}
      {!retired && dd.dependency.dependencyStatus === 'ACTIVE' && !asmForm && <div className="tpr-actions">
        {!dd.assessment ? <button className="cc-btn primary" disabled={!settings} onClick={() => startAssessment('record', null)}>Record due-diligence assessment</button>
          : latest && <button className="cc-btn primary" onClick={() => startAssessment('revise', latest)}>Record reassessment (new revision)</button>}
      </div>}
      {asmForm && settings && <section className="tpr-form tpr-asm-form" aria-labelledby="tpr-asm-form-title">
        <h5 id="tpr-asm-form-title" tabIndex={-1}>{asmForm.mode === 'record' ? 'Record due-diligence assessment' : `Record reassessment (revision ${(ad?.currentRevision ?? 0) + 1})`}</h5>
        <p className="pulse-fine">Leave a response empty to record it as not evaluated (missing). No / partially / not applicable need a rationale. Evidence must be a submitted evidence record of this AI system; withdrawn, superseded, integrity-failed, expired or foreign evidence is refused.</p>
        <div className="reg-grid">
          {inp('tpr-a-date', 'Assessment date', asmForm.assessmentDate, v => setAsmForm(f => f && ({...f, assessmentDate: v})), undefined, 'date')}
          {inp('tpr-a-assessor', 'Declared assessor', asmForm.declaredAssessor, v => setAsmForm(f => f && ({...f, declaredAssessor: v})), 'Recorded as declared — identity not verified.')}
          {inp('tpr-a-next', 'Next reassessment date', asmForm.nextReassessmentDate, v => setAsmForm(f => f && ({...f, nextReassessmentDate: v})), undefined, 'date')}
          {sel('tpr-a-disp', 'Review disposition (local note)', asmForm.reviewDisposition, Object.keys(DISPOSITION_LABELS), v => setAsmForm(f => f && ({...f, reviewDisposition: v})), DISPOSITION_LABELS)}
          {area('tpr-a-dnote', 'Disposition note', asmForm.dispositionNote, v => setAsmForm(f => f && ({...f, dispositionNote: v})))}
          {inp('tpr-a-link', 'Evidence link reason', asmForm.linkReason, v => setAsmForm(f => f && ({...f, linkReason: v})))}
          {area('tpr-a-findings', 'Findings (one per line)', asmForm.findings, v => setAsmForm(f => f && ({...f, findings: v})))}
        </div>
        {settings.questionnaire.domains.map(dom => <fieldset key={dom.domainId} className="tpr-fieldset"><legend>{dom.title}</legend>
          {settings.questionnaire.questions.filter(q => q.domain === dom.domainId).map(q => { const a = asmForm.answers[q.questionId]; const noEv = !a.response || ['NOT_EVALUATED', 'NOT_APPLICABLE_DECLARED'].includes(a.response); return <div key={q.questionId} className="tpr-q">
            <p><code>{q.questionId}</code> {q.text}</p>
            <div className="reg-grid">
              {sel('tpr-q-' + q.questionId, 'Response', a.response, settings.responses, v => setAsmForm(f => f && ({...f, answers: {...f.answers, [q.questionId]: {...f.answers[q.questionId], response: v}}})), RESPONSE_LABELS, 'Not answered (missing)')}
              {inp('tpr-qr-' + q.questionId, 'Rationale', a.rationale, v => setAsmForm(f => f && ({...f, answers: {...f.answers, [q.questionId]: {...f.answers[q.questionId], rationale: v}}})))}
              <label htmlFor={'tpr-qe-' + q.questionId}>Evidence reference<select id={'tpr-qe-' + q.questionId} value={noEv ? '' : a.evidenceId} disabled={noEv} onChange={e => { const v = e.target.value; setAsmForm(f => f && ({...f, answers: {...f.answers, [q.questionId]: {...f.answers[q.questionId], evidenceId: v}}})); }}>
                <option value="">No evidence</option>{evidence.map(e => <option key={e.evidenceId} value={e.evidenceId}>{e.title} ({e.evidenceId}{e.status !== 'SUBMITTED' ? ` — ${e.status}` : ''})</option>)}</select></label>
            </div></div>; })}
        </fieldset>)}
        <fieldset className="tpr-fieldset"><legend>Contractual controls (declarations)</legend>
          {settings.controlCatalog.controls.map(ct => { const x = asmForm.controls[ct.controlId]; return <div key={ct.controlId} className="reg-grid tpr-q">
            {sel('tpr-c-' + ct.controlId, ct.title, x.status, settings.controlStatuses, v => setAsmForm(f => f && ({...f, controls: {...f.controls, [ct.controlId]: {...f.controls[ct.controlId], status: v}}})), CONTROL_STATUS_LABELS, 'Not declared (not evaluated)')}
            {inp('tpr-cn-' + ct.controlId, 'Note', x.note, v => setAsmForm(f => f && ({...f, controls: {...f.controls, [ct.controlId]: {...f.controls[ct.controlId], note: v}}})))}
            <label htmlFor={'tpr-ce-' + ct.controlId}>Evidence reference<select id={'tpr-ce-' + ct.controlId} value={x.status === 'DOCUMENTED_DECLARATION' ? x.evidenceId : ''} disabled={x.status !== 'DOCUMENTED_DECLARATION'} onChange={e => { const v = e.target.value; setAsmForm(f => f && ({...f, controls: {...f.controls, [ct.controlId]: {...f.controls[ct.controlId], evidenceId: v}}})); }}>
              <option value="">No evidence</option>{evidence.map(e => <option key={e.evidenceId} value={e.evidenceId}>{e.title} ({e.evidenceId})</option>)}</select></label>
          </div>; })}
        </fieldset>
        {asmForm.mode === 'revise' && <div className="reg-grid">
          {inp('tpr-a-reason', 'Revision reason', asmForm.revisionReason, v => setAsmForm(f => f && ({...f, revisionReason: v})))}
          <label htmlFor="tpr-a-material" className="tpr-check"><input id="tpr-a-material" type="checkbox" checked={asmForm.materialChange} onChange={e => { const v = e.target.checked; setAsmForm(f => f && ({...f, materialChange: v})); }}/> Material change</label>
        </div>}
        <p className="pulse-fine">{admissible.length} submitted evidence record(s) of this AI system can be linked. {DISPOSITION_NOTE}</p>
        <button className="cc-btn primary" disabled={busy !== null} onClick={() => { void saveAssessment(); }}>{busy === 'assessment' ? 'Recording…' : asmForm.mode === 'record' ? 'Record assessment' : 'Record revision'}</button> <button className="cc-btn text" onClick={() => setAsmForm(null)}>Cancel</button>
      </section>}
      {res('assessment')}
    </section>}

    {/* ---- F. Supplier risk & concentration ---- */}
    <section className="chg-card tpr-wide" aria-labelledby="tpr-risk-title">
      <h4 id="tpr-risk-title">F. Supplier risk and concentration</h4>
      {latest?.exposure && <><h5>Recorded exposure indicators — {dd?.dependency.supplierName} — {dd?.dependency.offeringName}</h5>
        <p className="pulse-fine">{INDICATOR_NOTE} Calculation {latest.exposure.calculationVersion}; inputs from the pinned dependency revision r{latest.pinned.dependencyRevision}.</p>
        <ScrollRegion label="Recorded exposure indicators"><table className="dm-table tpr-table"><thead><tr><th scope="col">Dimension</th><th scope="col">Recorded level</th><th scope="col">Basis</th></tr></thead>
          <tbody>{Object.entries(DIMENSION_LABELS).map(([k, label]) => { const dim = latest.exposure?.dimensions[k]; return dim ? <tr key={k}><td>{label}</td><td>{lvl(dim.level)}{dim.reason && <small>{dim.reason.replaceAll('_', ' ').toLowerCase()}</small>}</td>
            <td>{dim.denominator !== undefined ? `${dim.numerator} / ${dim.denominator}${dim.notEvaluated ? ` (${dim.notEvaluated} not evaluated)` : ''}` : dim.inputs ? Object.entries(dim.inputs as Record<string, string>).map(([ik, iv]) => `${ik}: ${iv}`).join(' · ') : '—'}<small>rule: {dim.rule}</small></td></tr> : null; })}</tbody></table></ScrollRegion></>}
      <h5>Recorded concentration</h5>
      <p className="pulse-fine">{CONCENTRATION_NOTE}</p>
      {conc.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {conc.message}</div>}
      {c && <>
        <p className="pulse-fine">Denominator: {c.denominators.systemsWithAnyActiveDependency} non-retired AI system(s) with an ACTIVE supplier dependency ({c.denominators.activeDependenciesCounted} counted dependencies of {c.denominators.registeredSystems} registered systems). Not counted: {c.exclusions.retiredDependencies} retired dependencies, {c.exclusions.dependenciesOfRetiredSystems} of retired systems, {c.exclusions.dependenciesOnRetiredSuppliers} on retired suppliers. Threshold: {c.threshold} systems with a MANDATORY dependency.</p>
        <ScrollRegion label="Recorded concentration by supplier"><table className="dm-table tpr-table"><thead><tr><th scope="col">Recorded supplier</th><th scope="col">Systems with an active dependency</th><th scope="col">Mandatory systems</th><th scope="col">Single-provider (mandatory, no alternative)</th><th scope="col">Unknown criticality</th><th scope="col">Shared offerings</th><th scope="col">Indicator</th></tr></thead>
          <tbody>{c.suppliers.filter(r => r.activeDependencies > 0).map(r => <tr key={r.supplierId}><td>{r.name}<small><code>{r.supplierId}</code></small></td><td>{measureText(r.systemsWithActiveDependency)}</td><td>{r.systemsWithMandatoryDependency}</td>
            <td>{measureText(r.singleProviderDependencies)}</td><td>{measureText(r.unknownCriticality)}</td><td>{r.offeringsInUse.map(o => `${o.name} (${o.systems})`).join(', ')}</td>
            <td>{r.thresholdReached ? <Tone tone="warn">Recorded concentration</Tone> : 'Below threshold'}</td></tr>)}</tbody></table></ScrollRegion>
        {c.suppliers.every(r => r.activeDependencies === 0) && <p className="cc-empty">No active supplier dependencies are recorded.</p>}
        {c.providerGroups.length > 0 && <p className="pulse-fine">Declared provider groups: {c.providerGroups.map(g => `${g.declaredProviderGroup} — ${measureText(g.systemsWithActiveDependency)} systems, ${g.supplierIds.length} supplier(s)`).join('; ')}.</p>}
      </>}
      <h5>Potential downstream impact{sd ? ` — ${sd.supplier.name}` : ''}</h5>
      <p className="pulse-fine">{IMPACT_NOTE}</p>
      {!supplierId && <p className="cc-empty">Open a supplier in the directory to list potentially affected systems.</p>}
      {impact?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {impact.message}</div>}
      {impact?.data && <>
        <p className="pulse-fine">{impact.data.impact.directSystems} direct and {impact.data.impact.indirectOnlySystems} indirect-only potentially affected system(s) · {impact.data.impact.completeness === 'COMPLETE_FOR_RECORDED_DATA' ? 'complete for recorded data' : `incomplete — depth limit ${impact.data.impact.depthLimit} reached`}{impact.data.impact.unresolvedDeclaredSubprocessors.length ? ` · ${impact.data.impact.unresolvedDeclaredSubprocessors.length} unresolved declared subprocessor(s) not followed` : ''}.</p>
        {impact.data.impact.potentiallyAffectedSystems.length === 0 ? <p className="cc-empty">No potentially affected systems are recorded.</p> : <ScrollRegion label="Potentially affected systems"><table className="dm-table tpr-table"><thead><tr><th scope="col">Potentially affected system</th><th scope="col">Path</th><th scope="col">Requirement</th><th scope="col">Materiality</th></tr></thead>
          <tbody>{impact.data.impact.potentiallyAffectedSystems.flatMap(s => s.paths.map((p, i) => <tr key={s.systemId + i}><td>{s.name}<small><code>{s.systemId}</code></small></td>
            <td>{p.basis === 'DIRECT_RECORDED_DEPENDENCY' ? 'Direct recorded dependency' : `Via declared subprocessor of ${p.viaSupplierName} (depth ${p.depth})`}<small>{p.offeringName}</small></td><td>{labelOf(REQUIREMENT_LABELS, p.requirement)}</td><td>{labelOf(CRITICALITY_LABELS, p.materiality)}</td></tr>))}</tbody></table></ScrollRegion>}
        {(impact.data.impact.lineage.linkedComponents.length > 0 || impact.data.impact.lineage.downstreamSystems.length > 0) && <p className="pulse-fine">QW21 lineage: {impact.data.impact.lineage.linkedComponents.length} linked component(s); {impact.data.impact.lineage.downstreamSystems.length} further system(s) with a recorded QW21 dependency on an affected system{impact.data.impact.lineage.downstreamSystems.length ? ` (${impact.data.impact.lineage.downstreamSystems.map(x => x.name).join(', ')})` : ''}.</p>}
      </>}
      {ov && <details className="tpr-methods"><summary>Calculation basis</summary><dl>{Object.entries(ov.methods).filter(([, v]) => typeof v === 'string' && v.length > 40).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <ul>{ov.limitations.map(l => <li key={l}>{l}</li>)}</ul></details>}
    </section>

    {/* ---- G. Monitoring integration ---- */}
    {monitor && <section className="chg-card tpr-wide" aria-labelledby="tpr-mon-title">
      <h4 id="tpr-mon-title">G. Third-party monitoring</h4>
      <p className="pulse-fine">{monitor.note} Findings are raised by Governance Monitoring rules {monitor.ruleIds.join(', ')} and acknowledged there; acknowledging records triage only — it does not clear or remediate a finding.</p>
      {monitor.alerts.length === 0 ? <p className="cc-empty">No third-party findings are recorded for this AI system.</p> : <ScrollRegion label="Third-party findings"><table className="dm-table tpr-table"><thead><tr><th scope="col">Finding</th><th scope="col">Rule</th><th scope="col">Condition</th><th scope="col">Acknowledgment</th><th scope="col">First detected</th></tr></thead>
        <tbody>{monitor.alerts.map(a => <tr key={a.alertId}><td>{a.title}<small><code>{a.alertId}</code> · source <code>{a.sourceRecordId}</code></small></td><td>{a.ruleId}<small>{RULE_TEXT[a.ruleId] ?? ''}</small></td>
          <td>{a.conditionState === 'ACTIVE' ? <Tone tone={a.severity === 'INFO' ? 'muted' : 'warn'}>Active ({a.severity.toLowerCase()})</Tone> : <Tone tone="ok">Cleared — condition evaluated and absent</Tone>}</td>
          <td>{a.acknowledgment === 'ACKNOWLEDGED' ? 'Acknowledged (not remediated)' : 'Unacknowledged'}</td><td>{stamp(a.firstDetectedAt)}</td></tr>)}</tbody></table></ScrollRegion>}
      {monitor.counts.suspended > 0 && <p className="pulse-fine">{monitor.counts.suspended} condition(s) are suspended: the record changed (for example retired or made optional) but the finding was never resolved, so the active alert is kept.</p>}
      {onOpenMonitoring && <button className="cc-btn text" onClick={() => onOpenMonitoring(systemId)}>Investigate and acknowledge in Governance Alerting →</button>}
    </section>}
  </section>;
}
