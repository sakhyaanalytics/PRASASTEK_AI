import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  APP_TYPE_LABELS, CATEGORY_LABELS, CHANGE_LABELS, CHECK_LABELS, classifyLlmEvaluationDetailOutcome, classifyLlmEvaluationListOutcome, classifyLlmEvaluationSaveOutcome, classifyLlmMonitoringOutcome,
  classifyLlmOverviewOutcome, classifyLlmPromptDetailOutcome, classifyLlmSaveOutcome, COVERAGE_LABELS, DASHBOARD_METRICS, findingsByCase, findingText, formatPct, formatValue, INJECTION_NOTE, lineDiff, llmEvaluationsPath,
  llmPath, METRIC_FORMULAS, METRIC_LABELS, METRIC_STATUS_LABELS, metricLabel, OBSERVATIONAL_NOTE, overallLabel, parseDocumentUpload, parseExecutionsUpload, parseGenerationConfig, parseTestCasesUpload, PROVIDER_NOTE,
  RECORDED_NOTE, ROLE_LABELS, SEMANTIC_NOTE, thresholdText, UPLOAD_MAX_CHARS,
} from './llmRagGovernanceClient.mjs';
import type {
  AppType, Configuration, EvaluationDetailResponse, EvaluationListResponse, EvaluationSaveResponse, Finding, MonitoringStatusResponse, OverviewResponse, PromptDetailResponse, SaveKey, SaveResponse, TestCase,
} from './llmRagGovernanceClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-19 — LLM & RAG Governance on a registered AI system's detail view. Configuration (descriptive provider /
// model / version), versioned prompt templates (stored as data, never executed; revisions diffed as text), a bounded
// synthetic knowledge registry with immutable snapshots, versioned evaluation suites of explicit test cases and the
// submission of RECORDED responses / retrieval ranks / citations. The local API calculates every metric; the browser
// only previews uploaded files (counts and matched keys). Untrusted text is rendered as React text — never as HTML or
// Markdown, and links in it are never followed. Results are never shown as hallucination-free, injection-proof,
// certified, compliant or approved; semantic grounding is shown as not evaluated; alerts are created by the existing
// Governance Monitoring engine. Nothing here changes risk, controls, evidence, reviews or authorization.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Picked = {name: string; size: number; text: string} | null;
type Busy = null | 'config' | 'prompt' | 'source' | 'document' | 'snapshot' | 'suite' | 'exec';
type Result = {ok: true; text: string} | {ok: false; messages: string[]} | null;
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'}); };
const day = (iso: string) => iso.slice(0, 10);
const short = (sha: string) => sha.slice(0, 12) + '…';
const kb = (n: number) => n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(1)} KB`;
const todayUtc = () => new Date().toISOString().slice(0, 10);
const daysAgoUtc = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const dateToUtc = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00.000Z')) ? new Date(Date.parse(d + 'T00:00:00.000Z')).toISOString() : null);
async function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => reject(fr.error); fr.readAsText(file); });
}
const FIELD_LABELS: Record<string, string> = {applicationName: 'Application name', applicationType: 'Application type', modelProvider: 'Model provider', modelName: 'Model name', modelVersion: 'Model version', purpose: 'Purpose',
  generationConfig: 'Generation parameters', retrievalConfig: 'Retrieval configuration', changeReason: 'Change reason', changeDescription: 'Change description', content: 'Prompt content', name: 'Name', title: 'Title', description: 'Description',
  sourceKey: 'Source key', documentKey: 'Document key', chunks: 'Chunks', label: 'Label', knowledgeSnapshotId: 'Knowledge snapshot', minimumCaseCoverage: 'Minimum case coverage', testCases: 'Test cases', executions: 'Recorded executions',
  windowStart: 'Window start', windowEnd: 'Window end', provenance: 'Provenance', promptRevision: 'Prompt revision', form: 'Request', actor: 'Request', approval: 'Request', result: 'Request', semantic: 'Request', fetch: 'Request'};
const errorList = (e: Record<string, string> | null) => e ? Object.entries(e).map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`) : [];
const EMPTY_CFG = {applicationName: '', applicationType: 'RAG' as AppType, modelProvider: '', modelName: '', modelVersion: '', purpose: '', generation: '', topK: '', changeReason: ''};
type CfgDraft = typeof EMPTY_CFG;

export function LlmBadge({status}: {status: string}) {
  const kind = status === 'BREACH' || status === 'BREACH_DETECTED' ? 'exceeded' : status === 'NO_BREACH' || status === 'NO_BREACH_DETECTED' ? 'none' : status === 'INSUFFICIENT_DATA' || status === 'PARTIAL_NO_BREACH' ? 'insufficient' : 'failed';
  const icon = kind === 'exceeded' ? '▲' : kind === 'none' ? '○' : kind === 'insufficient' ? '◌' : '–';
  const text = status === 'BREACH' ? 'Configured threshold breached' : status === 'NO_BREACH' ? 'Within configured threshold' : status === 'NOT_EVALUATED' ? 'Not evaluated' : overallLabel(status);
  return <span className={'dm-outcome dm-outcome-' + kind}><span aria-hidden="true">{icon}</span> {text}</span>;
}

interface Props {
  record: RegisteredSystem;
  /** Evaluation to open (e.g. arriving from a Governance Monitoring LLM / RAG alert). */
  focusEvaluationId?: string | null;
  /** Called after a new evaluation was stored (alerts may have changed). */
  onEvaluated?: () => void;
}

export default function RegisteredSystemLlmRag({record, focusEvaluationId = null, onEvaluated}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [overview, setOverview] = useState<Phase<OverviewResponse>>({phase: 'loading', data: null, message: ''});
  const [history, setHistory] = useState<Phase<EvaluationListResponse>>({phase: 'loading', data: null, message: ''});
  const [detail, setDetail] = useState<Phase<EvaluationDetailResponse>>({phase: 'loading', data: null, message: ''});
  const [monitor, setMonitor] = useState<MonitoringStatusResponse | null>(null);
  const [promptDetail, setPromptDetail] = useState<Phase<PromptDetailResponse>>({phase: 'loading', data: null, message: ''});
  const [configId, setConfigId] = useState<string | null>(null);
  const [promptId, setPromptId] = useState<string | null>(null);
  const [suiteId, setSuiteId] = useState<string | null>(null);
  const [editor, setEditor] = useState<null | 'create' | 'edit'>(null);
  const [cfg, setCfg] = useState<CfgDraft>(EMPTY_CFG);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<{text: string; n: number} | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [promptForm, setPromptForm] = useState({name: '', purpose: '', content: '', change: ''});
  const [diffRev, setDiffRev] = useState<number | null>(null);
  const [srcForm, setSrcForm] = useState({key: '', title: '', description: ''});
  const [docForm, setDocForm] = useState({source: '', key: '', title: '', change: ''});
  const [docFile, setDocFile] = useState<Picked>(null);
  const [snapLabel, setSnapLabel] = useState('');
  const [suiteForm, setSuiteForm] = useState({name: '', snapshot: '', coverage: '0.8', change: '', json: ''});
  const [suiteFile, setSuiteFile] = useState<Picked>(null);
  const [execForm, setExecForm] = useState({prompt: '', role: 'CURRENT', start: daysAgoUtc(7), end: todayUtc(), provenance: '', json: ''});
  const [execFile, setExecFile] = useState<Picked>(null);
  const [execResult, setExecResult] = useState<{ok: true; data: EvaluationSaveResponse} | {ok: false; messages: string[]} | null>(null);
  const [evalChoice, setEvalChoice] = useState<string | null>(null);
  const [selSel, setSel] = useState<{evalId: string; key: string} | null>(null);
  const keys = useRef<Record<string, string | null>>({});
  const lock = useRef(false);
  const ovReq = useRef(0), histReq = useRef(0), detReq = useRef(0), prReq = useRef(0);
  const noticeRef = useRef<HTMLDivElement>(null), drillRef = useRef<HTMLHeadingElement>(null), dashRef = useRef<HTMLHeadingElement>(null);

  const loadOverview = useCallback(() => {
    const n = ++ovReq.current;
    return apiRequest<unknown>(llmPath(systemId)).then(o => {
      if (n !== ovReq.current) return;
      const r = classifyLlmOverviewOutcome(o, systemId);
      setOverview(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
    });
  }, [systemId]);
  const loadHistory = useCallback(() => {
    const n = ++histReq.current;
    return Promise.all([apiRequest<unknown>(llmEvaluationsPath(systemId)), apiRequest<unknown>(llmPath(systemId, 'monitoring-status'))]).then(([o, m]) => {
      if (n !== histReq.current) return;
      const r = classifyLlmEvaluationListOutcome(o, systemId);
      setHistory(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
      const s = classifyLlmMonitoringOutcome(m, systemId);
      setMonitor(s.ok ? s.result : null);
    });
  }, [systemId]);
  const loadDetail = useCallback((id: string) => {
    const n = ++detReq.current;
    return apiRequest<unknown>(llmPath(systemId, 'evaluations', id)).then(o => {
      if (n !== detReq.current) return;
      const r = classifyLlmEvaluationDetailOutcome(o, id);
      setDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  const loadPrompt = useCallback((id: string) => {
    const n = ++prReq.current;
    return apiRequest<unknown>(llmPath(systemId, 'prompts', id)).then(o => {
      if (n !== prReq.current) return;
      const r = classifyLlmPromptDetailOutcome(o);
      setPromptDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  useEffect(() => { void loadOverview(); void loadHistory(); }, [loadOverview, loadHistory]);
  useEffect(() => () => { ovReq.current++; histReq.current++; detReq.current++; prReq.current++; }, []);
  useEffect(() => { if (notice) noticeRef.current?.focus(); }, [notice]);

  const configs = useMemo(() => overview.data?.configurations ?? [], [overview.data]);
  const config: Configuration | null = configs.find(c => c.configurationId === configId) ?? configs[0] ?? null;
  const rag = config?.applicationType === 'RAG';
  const prompt = config ? config.prompts.find(p => p.promptTemplateId === promptId) ?? config.prompts[0] ?? null : null;
  const suite = config ? config.suites.find(s => s.suiteId === suiteId) ?? config.suites[0] ?? null : null;
  const evalId = evalChoice ?? focusEvaluationId ?? config?.latestEvaluation?.evaluationId ?? null;
  const selKey = selSel && selSel.evalId === evalId ? selSel.key : null;
  const setSelKey = (key: string | null) => setSel(key && evalId ? {evalId, key} : null);
  useEffect(() => { if (evalId) void loadDetail(evalId); }, [evalId, loadDetail]);
  useEffect(() => { if (prompt) void loadPrompt(prompt.promptTemplateId); }, [prompt?.promptTemplateId, prompt?.currentRevision, loadPrompt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focusEvaluationId || detail.phase !== 'ready' || detail.data?.evaluation.evaluationId !== focusEvaluationId) return;
    document.getElementById('llm-eval-title')?.scrollIntoView?.({block: 'start'});
  }, [focusEvaluationId, detail.phase, detail.data]);
  useEffect(() => { if (selKey) drillRef.current?.focus(); }, [selKey]);
  const announce = (text: string) => setNotice(c => ({text, n: (c?.n ?? 0) + 1}));
  const setResult = (k: string, r: Result) => setResults(x => ({...x, [k]: r}));

  /** One guarded write: a submission key is kept until the server answers, so a retry is an idempotent replay. */
  async function save(kind: Exclude<Busy, null>, key: SaveKey, path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH', done: (r: SaveResponse) => string) {
    if (lock.current) return false;
    lock.current = true; setBusy(kind); setResult(kind, null);
    keys.current[kind] = keys.current[kind] ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(path, {...body, submissionKey: keys.current[kind]}, method === 'PATCH' ? {method: 'PATCH'} : undefined);
      const r = classifyLlmSaveOutcome(o, key);
      keys.current[kind] = null;
      if (!r.ok) { setResult(kind, {ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return false; }
      setResult(kind, {ok: true, text: done(r.result)});
      await loadOverview();
      return true;
    } finally { lock.current = false; setBusy(null); }
  }

  function openEditor(kind: 'create' | 'edit') {
    keys.current.config = null; setResult('config', null);
    setCfg(kind === 'edit' && config ? {...EMPTY_CFG, applicationName: config.applicationName, applicationType: config.applicationType, modelProvider: config.modelProvider, modelName: config.modelName, modelVersion: config.modelVersion,
      purpose: config.purpose, generation: Object.entries(config.generationConfig ?? {}).map(([k, v]) => `${k}=${v}`).join('\n'), topK: config.retrievalConfig?.topK ? String(config.retrievalConfig.topK) : ''} : EMPTY_CFG);
    setEditor(kind);
  }
  async function saveConfig() {
    const gen = parseGenerationConfig(cfg.generation);
    if (!gen.ok) { setResult('config', {ok: false, messages: [`Generation parameters: ${gen.message}`]}); return; }
    const def: Record<string, unknown> = {applicationName: cfg.applicationName, applicationType: cfg.applicationType, modelProvider: cfg.modelProvider, modelName: cfg.modelName, modelVersion: cfg.modelVersion.trim(), purpose: cfg.purpose,
      ...(gen.value ? {generationConfig: gen.value} : {}), ...(cfg.applicationType === 'RAG' && cfg.topK.trim() ? {retrievalConfig: {topK: Number(cfg.topK)}} : {})};
    if (editor === 'edit' && config) {
      const changes: Record<string, unknown> = {};
      for (const k of ['applicationName', 'modelProvider', 'modelName', 'modelVersion', 'purpose'] as const) if (def[k] !== config[k]) changes[k] = def[k];
      if (JSON.stringify(gen.value) !== JSON.stringify(config.generationConfig)) changes.generationConfig = gen.value;
      const ok = await save('config', 'configuration', llmPath(systemId, 'configurations', config.configurationId), {...changes, expectedRevision: config.revision, changeReason: cfg.changeReason}, 'PATCH',
        r => `Configuration revision ${r.configuration.revision} recorded for ${r.configuration.applicationName} (${r.configuration.modelVersion}). Earlier revisions, prompts and evaluations are kept unchanged.`);
      if (ok) setEditor(null);
      return;
    }
    const ok = await save('config', 'configuration', llmPath(systemId, 'configurations'), def, 'POST', r => { setConfigId(r.configuration.configurationId); return `${APP_TYPE_LABELS[r.configuration.applicationType]} configuration recorded: ${r.configuration.applicationName} · ${r.configuration.modelName} ${r.configuration.modelVersion}. Risk, controls, evidence, reviews and authorization are unchanged.`; });
    if (ok) { setEditor(null); announce('LLM / RAG configuration recorded. The provider is descriptive metadata; no connector was created.'); }
  }
  async function savePrompt() {
    if (!config) return;
    if (!prompt) {
      const ok = await save('prompt', 'prompt', llmPath(systemId, 'prompts'), {configurationId: config.configurationId, name: promptForm.name, purpose: promptForm.purpose, content: promptForm.content}, 'POST',
        r => `Prompt template ${r.prompt.name} recorded as revision 1 (SHA-256 ${short(r.prompt.current.contentSha256)}). Not approved: a prompt revision is a record, not an approval.`);
      if (ok) setPromptForm({name: '', purpose: '', content: '', change: ''});
      return;
    }
    const ok = await save('prompt', 'prompt', llmPath(systemId, 'prompts', prompt.promptTemplateId), {expectedRevision: prompt.currentRevision, content: promptForm.content, changeDescription: promptForm.change}, 'PATCH',
      r => `Prompt revision ${r.prompt.currentRevision} recorded (SHA-256 ${short(r.prompt.current.contentSha256)}); revision ${r.prompt.currentRevision - 1} is kept unchanged. Not approved.`);
    if (ok) setPromptForm(f => ({...f, content: '', change: ''}));
  }
  async function saveSource() {
    if (!config) return;
    const ok = await save('source', 'source', llmPath(systemId, 'knowledge-sources'), {configurationId: config.configurationId, sourceKey: srcForm.key, title: srcForm.title, description: srcForm.description}, 'POST',
      r => `Knowledge source ${r.source.sourceKey} recorded (not verified, not trusted as instructions).`);
    if (ok) setSrcForm({key: '', title: '', description: ''});
  }
  const docUpload = docFile ? (docFile.text ? parseDocumentUpload(docFile.name, docFile.text) : {ok: false as const, message: 'The file could not be read or is larger than the demonstration limit.'}) : null;
  const existingDoc = config?.documents.find(d => d.documentKey === docForm.key.trim()) ?? null;
  async function saveDocument() {
    if (!config || !docUpload?.ok) return;
    const ok = existingDoc
      ? await save('document', 'document', llmPath(systemId, 'documents', existingDoc.documentId), {expectedRevision: existingDoc.currentRevision, title: docForm.title || existingDoc.current.title, ...docUpload.body, changeDescription: docForm.change}, 'PATCH',
        r => `Document ${r.document.documentKey} revision ${r.document.currentRevision} recorded (${r.document.current.chunkCount} chunks, SHA-256 ${short(r.document.current.contentSha256)}). Earlier revisions and snapshots are unchanged.`)
      : await save('document', 'document', llmPath(systemId, 'documents'), {knowledgeSourceId: docForm.source || config.knowledgeSources[0]?.knowledgeSourceId, documentKey: docForm.key, title: docForm.title, ...docUpload.body}, 'POST',
        r => `Document ${r.document.documentKey} recorded (${r.document.current.chunkCount} chunks, server SHA-256 ${short(r.document.current.contentSha256)}).`);
    if (ok) { setDocForm(f => ({...f, key: '', title: '', change: ''})); setDocFile(null); }
  }
  async function saveSnapshot() {
    if (!config) return;
    const ok = await save('snapshot', 'snapshot', llmPath(systemId, 'snapshots'), {configurationId: config.configurationId, label: snapLabel}, 'POST',
      r => `Snapshot ${r.snapshot.snapshotId} pins ${r.snapshot.documentCount} document revision(s) and ${r.snapshot.chunkCount} chunks (SHA-256 ${short(r.snapshot.snapshotSha256)}). Snapshots are immutable.`);
    if (ok) setSnapLabel('');
  }
  const suiteText = suiteFile?.text || suiteForm.json;
  const suiteUpload = suiteText.trim() ? parseTestCasesUpload(suiteText) : null;
  async function saveSuite(revise: boolean) {
    if (!config || !suiteUpload?.ok) return;
    const coverage = Number(suiteForm.coverage);
    const snapshot = suiteForm.snapshot || config.snapshots[0]?.snapshotId;
    const ok = revise && suite
      ? await save('suite', 'suite', llmPath(systemId, 'suites', suite.suiteId), {expectedRevision: suite.currentRevision, testCases: suiteUpload.testCases, minimumCaseCoverage: coverage, changeReason: suiteForm.change, ...(rag && suiteForm.snapshot ? {knowledgeSnapshotId: suiteForm.snapshot} : {})}, 'PATCH',
        r => `Suite revision ${r.suite.currentRevision} recorded (${r.suite.current.testCaseCount} test cases). Changed test cases get a new test-case revision; earlier evaluations and findings are never reinterpreted or cleared by this change.`)
      : await save('suite', 'suite', llmPath(systemId, 'suites'), {configurationId: config.configurationId, name: suiteForm.name, minimumCaseCoverage: coverage, testCases: suiteUpload.testCases, ...(rag ? {knowledgeSnapshotId: snapshot} : {})}, 'POST',
        r => { setSuiteId(r.suite.suiteId); return `Evaluation suite ${r.suite.name} recorded as revision 1 with ${r.suite.current.testCaseCount} test cases.`; });
    if (ok) { setSuiteForm(f => ({...f, name: '', change: '', json: ''})); setSuiteFile(null); }
  }
  const execText = execFile?.text || execForm.json;
  const execUpload = execText.trim() && suite ? parseExecutionsUpload(execText, suite.current.testCases.map(t => t.testCaseKey)) : null;
  async function submitExecutions() {
    if (lock.current || !config || !suite || !execUpload?.ok) return;
    const [ptId, ptRev] = (execForm.prompt || (prompt ? `${prompt.promptTemplateId}|${prompt.currentRevision}` : '|')).split('|');
    const start = dateToUtc(execForm.start), end = dateToUtc(execForm.end);
    if (!start || !end) { setExecResult({ok: false, messages: ['Enter a valid evaluation window (start and end dates).']}); return; }
    lock.current = true; setBusy('exec'); setExecResult(null);
    keys.current.exec = keys.current.exec ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(llmPath(systemId, 'evaluations'), {configurationId: config.configurationId, expectedConfigurationRevision: config.revision, suiteId: suite.suiteId, suiteRevision: suite.currentRevision,
        promptTemplateId: ptId, promptRevision: Number(ptRev), ...(rag ? {knowledgeSnapshotId: suite.current.knowledgeSnapshotId} : {}), modelVersion: config.modelVersion, role: execForm.role, windowStart: start, windowEnd: end,
        sourceName: execFile?.name ?? 'pasted-executions.json', provenance: execForm.provenance, executions: execUpload.executions, submissionKey: keys.current.exec});
      const r = classifyLlmEvaluationSaveOutcome(o);
      keys.current.exec = null;
      if (!r.ok) { setExecResult({ok: false, messages: [r.message, ...errorList(r.fieldErrors), ...(r.evaluationId ? [`Existing evaluation: ${r.evaluationId}`] : [])]}); return; }
      setExecResult({ok: true, data: r.result});
      setEvalChoice(r.result.evaluation.evaluationId);
      await Promise.all([loadOverview(), loadHistory()]);
      onEvaluated?.();
      dashRef.current?.focus();
    } finally { lock.current = false; setBusy(null); }
  }
  async function pick(file: File | null, set: (p: Picked) => void) {
    if (!file) { set(null); return; }
    if (file.size > UPLOAD_MAX_CHARS * 2) { set({name: file.name, size: file.size, text: ''}); return; }
    try { set({name: file.name, size: file.size, text: await readText(file)}); } catch { set({name: file.name, size: file.size, text: ''}); }
  }

  const ev = detail.data && detail.data.evaluation.evaluationId === evalId ? detail.data.evaluation : null;
  const det = ev ? detail.data : null;
  const detailPhase = ev ? detail.phase : detail.phase === 'error' ? 'error' : 'loading';
  const selected: Finding | null = ev && selKey ? ev.findings.find(f => f.checkKey === selKey) ?? null : null;
  const selCase: TestCase | null = selected && det ? det.testCases.find(t => t.testCaseKey === selected.testCaseKey) ?? null : null;
  const selExec = selected && ev ? ev.executions.find(x => x.testCaseKey === selected.testCaseKey) ?? null : null;
  const selMetrics = selected && ev ? ev.metrics.filter(m => m.testCaseKey === selected.testCaseKey) : [];
  const latest = config?.latestEvaluation ?? null;
  const prevRevision = promptDetail.data && prompt && promptDetail.data.prompt.promptTemplateId === prompt.promptTemplateId ? promptDetail.data.revisions : [];
  const diffTarget = diffRev ?? prompt?.currentRevision ?? null;
  const diffA = prevRevision.find(r => r.revision === (diffTarget ?? 0) - 1), diffB = prevRevision.find(r => r.revision === diffTarget);
  const activeBreaches = monitor ? monitor.findings.filter(f => f.outcome === 'BREACH' && f.configurationId === config?.configurationId) : [];
  const res = (k: string) => { const r = results[k]; return <div role="status">{r && (r.ok ? <p className="cc-info-strip cc-risk-confirm">✓ {r.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">⚠ {r.messages[0]}{r.messages.length > 1 && <ul>{r.messages.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>; };
  const inp = (id: string, label: string, value: string, on: (v: string) => void, hint?: string, extra: Record<string, unknown> = {}) => <label htmlFor={id}>{label}<input id={id} value={value} onChange={e => on(e.target.value)} {...extra}/>{hint && <span className="reg-hint">{hint}</span>}</label>;

  return <section className="chg-history dm-section llm-section" aria-labelledby="llm-section-title">
    <h3 id="llm-section-title" tabIndex={-1}>LLM &amp; RAG Governance</h3>
    <p className="pulse-fine">Deterministic evaluation of <b>recorded</b> LLM and RAG interactions against explicit, versioned test cases — calculated by the local API from the synthetic evidence you supply. No model is invoked. {OBSERVATIONAL_NOTE}</p>
    <div ref={noticeRef} tabIndex={-1} role="status">{notice && <div className="cc-info-strip cc-risk-confirm">✓ {notice.text}</div>}</div>
    {overview.phase === 'loading' && !overview.data && <p className="pulse-fine" role="status">Loading LLM &amp; RAG governance…</p>}
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ LLM &amp; RAG governance unavailable: {overview.message} <button className="cc-btn text" onClick={() => { void loadOverview(); }}>Retry</button></div>}

    {overview.data && <>
      <p className="pf-label-note"><b>Semantic grounding not evaluated.</b> {SEMANTIC_NOTE.replace(/^Semantic grounding not evaluated\. /, '')}</p>
      <dl className="pulse-facts dm-facts llm-facts">
        <div><dt>Application type</dt><dd>{config ? <>{APP_TYPE_LABELS[config.applicationType]} <small>{config.applicationName} · revision {config.revision}</small></> : 'Not configured'}</dd></div>
        <div><dt>Model / provider / version</dt><dd>{config ? <>{config.modelName} <small>{config.modelProvider} (descriptive) · version {config.modelVersion}</small></> : '—'}</dd></div>
        <div><dt>Prompt revision</dt><dd>{prompt ? <>{prompt.name} r{prompt.currentRevision} <small>SHA-256 {short(prompt.current.contentSha256)} · not approved</small></> : config ? 'No prompt template recorded' : '—'}</dd></div>
        <div><dt>Knowledge sources</dt><dd>{!config ? '—' : !rag ? <span className="pulse-fine">Not applicable (LLM-only)</span> : <>{config.knowledgeSources.length} source(s) · {config.documents.length} document(s) <small>{config.snapshots.length} snapshot(s){config.snapshots[0] ? ` · latest ${config.snapshots[0].snapshotId}` : ''}</small></>}</dd></div>
        <div><dt>Evaluation suite</dt><dd>{suite ? <>{suite.name} r{suite.currentRevision} <small>{suite.current.testCaseCount} test cases · minimum coverage {suite.current.minimumCaseCoverage}</small></> : config ? 'No suite recorded' : '—'}</dd></div>
        <div><dt>Latest evaluation</dt><dd>{latest ? <><LlmBadge status={latest.overallStatus}/> <small>{latest.evaluationId} · {latest.summary.counts.executed}/{latest.summary.counts.testCases} cases · {stamp(latest.evaluatedAt)}</small></> : 'Not evaluated'}</dd></div>
        <div><dt>Recent findings</dt><dd>{monitor ? <>{activeBreaches.length} monitored breach(es) <small>{monitor.counts.suspendedBreaches > 0 ? `${monitor.counts.suspendedBreaches} suspended (check no longer in the current suite revision — not cleared) · ` : ''}latest valid finding per check</small></> : '—'} {(history.data?.page.total ?? 0) > 0 && <a className="dm-link" href="#llm-history-title" onClick={e => { e.preventDefault(); const h = document.getElementById('llm-history-title'); h?.scrollIntoView?.({block: 'start'}); h?.focus(); }}>Evaluation history ↓</a>}</dd></div>
      </dl>

      <div className="cc-toolrow dm-toolrow">
        {configs.length > 1 && <label>Configuration <select id="llm-config-select" value={config?.configurationId ?? ''} onChange={e => { setConfigId(e.target.value); setEvalChoice(null); setPromptId(null); setSuiteId(null); setExecResult(null); }}>
          {configs.map(c => <option key={c.configurationId} value={c.configurationId}>{c.applicationName} · {c.modelName} {c.modelVersion} ({APP_TYPE_LABELS[c.applicationType]})</option>)}</select></label>}
        {!retired && editor === null && <>
          {config && <button id="llm-edit-config" className="cc-btn subtle" onClick={() => openEditor('edit')}>Edit configuration</button>}
          {configs.length < 5 && <button id="llm-new-config" className={'cc-btn ' + (config ? 'text' : 'primary')} onClick={() => openEditor('create')}>{config ? '+ Add configuration' : 'Configure LLM / RAG evaluation'}</button>}
        </>}
        {retired && <p className="pulse-fine">Retired systems are read-only: LLM &amp; RAG governance records are kept but cannot be changed.</p>}
      </div>
      {editor === null && res('config')}

      {editor && <form className="reg-form dm-form llm-form" aria-labelledby="llm-form-title" noValidate onSubmit={e => { e.preventDefault(); void saveConfig(); }}>
        <h4 id="llm-form-title">{editor === 'edit' ? `Edit configuration (new revision of ${config?.revision})` : 'New LLM / RAG evaluation configuration'}</h4>
        <p className="pulse-fine">{PROVIDER_NOTE} Use synthetic content only.</p>
        <div className="reg-grid">
          {inp('llm-cfg-applicationName', 'Application name *', cfg.applicationName, v => setCfg(c => ({...c, applicationName: v})))}
          <label htmlFor="llm-cfg-applicationType">Application type *<select id="llm-cfg-applicationType" value={cfg.applicationType} disabled={editor === 'edit'} onChange={e => setCfg(c => ({...c, applicationType: e.target.value as AppType}))}>
            <option value="RAG">RAG application (retrieval + generation)</option><option value="LLM">LLM application (no retrieval)</option></select>
            <span className="reg-hint">Agents and tools are not supported in this build.{editor === 'edit' ? ' The type cannot be changed.' : ''}</span></label>
          {inp('llm-cfg-modelProvider', 'Model provider (descriptive) *', cfg.modelProvider, v => setCfg(c => ({...c, modelProvider: v})), 'A name, not an endpoint. No connector is created.')}
          {inp('llm-cfg-modelName', 'Model name *', cfg.modelName, v => setCfg(c => ({...c, modelName: v})))}
          {inp('llm-cfg-modelVersion', 'Model version *', cfg.modelVersion, v => setCfg(c => ({...c, modelVersion: v})))}
          {cfg.applicationType === 'RAG' && inp('llm-cfg-topK', 'Retrieval top-K (descriptive, optional)', cfg.topK, v => setCfg(c => ({...c, topK: v})), undefined, {inputMode: 'numeric'})}
        </div>
        <label htmlFor="llm-cfg-purpose">Application purpose *<textarea id="llm-cfg-purpose" rows={2} value={cfg.purpose} onChange={e => setCfg(c => ({...c, purpose: e.target.value}))}/></label>
        <label htmlFor="llm-cfg-generation">Generation parameters (optional, one key=value per line)<textarea id="llm-cfg-generation" rows={2} value={cfg.generation} onChange={e => setCfg(c => ({...c, generation: e.target.value}))}/>
          <span className="reg-hint">Recorded exactly as supplied, e.g. temperature=0.2. Credentials and endpoints are refused.</span></label>
        {editor === 'edit' && inp('llm-cfg-changeReason', 'Change reason *', cfg.changeReason, v => setCfg(c => ({...c, changeReason: v})), 'A new revision is recorded; earlier revisions and evaluations are kept and never reinterpreted.')}
        {res('config')}
        <div className="dm-actions"><button type="submit" className="cc-btn primary" disabled={busy !== null}>{busy === 'config' ? 'Saving…' : editor === 'edit' ? 'Record new revision' : 'Save configuration'}</button>
          <button type="button" className="cc-btn subtle" onClick={() => { setEditor(null); document.getElementById(editor === 'edit' ? 'llm-edit-config' : 'llm-new-config')?.focus(); }}>Cancel</button></div>
      </form>}

      {config && !editor && <div className="chg-sections dm-cards llm-cards">
        <section className="chg-card" aria-labelledby="llm-prompt-title">
          <h4 id="llm-prompt-title">Prompt governance</h4>
          <p className="pulse-fine">Prompts are stored as data and never executed. Only <code>{'{{variable}}'}</code> placeholders are accepted; every revision keeps its own server-calculated SHA-256. A revision is a record, not an approval.</p>
          {config.prompts.length > 1 && <label>Prompt template <select id="llm-prompt-select" value={prompt?.promptTemplateId ?? ''} onChange={e => { setPromptId(e.target.value); setDiffRev(null); }}>{config.prompts.map(p => <option key={p.promptTemplateId} value={p.promptTemplateId}>{p.name} (r{p.currentRevision})</option>)}</select></label>}
          {prompt && <>
            <ScrollRegion label="Prompt revisions"><table className="cc-table llm-table">
              <caption className="cc-sr">Revisions of prompt template {prompt.name}</caption>
              <thead><tr><th scope="col">REVISION</th><th scope="col">MODEL</th><th scope="col">SHA-256</th><th scope="col">CHANGE</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
              <tbody>{prevRevision.map(r => <tr key={r.revision} className={diffTarget === r.revision ? 'ga-row-selected' : undefined}><td>r{r.revision}<small> {stamp(r.recordedAt)}</small></td><td>{r.modelVersion}</td><td><code className="ev-hash">{short(r.contentSha256)}</code></td>
                <td>{r.changeDescription ?? 'Initial revision'}<small> · variables: {r.variables.join(', ') || 'none'} · not approved</small></td>
                <td>{r.revision > 1 && <button className="cc-btn text" onClick={() => setDiffRev(r.revision)} aria-label={`Show changes in prompt revision ${r.revision}`}>Diff →</button>}</td></tr>)}</tbody>
            </table></ScrollRegion>
            {promptDetail.phase === 'error' && <p className="cc-info-strip pulse-warn" role="status">⚠ {promptDetail.message}</p>}
            {diffA && diffB && <figure className="llm-diff" id="llm-prompt-diff" aria-label={`Changes from prompt revision ${diffA.revision} to ${diffB.revision}`}>
              <figcaption>Changes r{diffA.revision} → r{diffB.revision} <small>(text comparison; prompts are never executed)</small></figcaption>
              <pre className="llm-pre">{lineDiff(diffA.content, diffB.content).map((l, i) => <span key={i} className={'llm-diff-' + l.kind}>{l.kind === 'added' ? '+ ' : l.kind === 'removed' ? '− ' : '  '}{l.text}{'\n'}</span>)}</pre>
            </figure>}
            {!diffA && <details className="llm-details"><summary>Current prompt text (r{prompt.currentRevision})</summary><pre className="llm-pre">{prompt.current.content}</pre></details>}
          </>}
          {!retired && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void savePrompt(); }} aria-label={prompt ? 'Register a new prompt revision' : 'Register a prompt template'}>
            {!prompt && <div className="reg-grid">{inp('llm-prompt-name', 'Template name *', promptForm.name, v => setPromptForm(f => ({...f, name: v})))}{inp('llm-prompt-purpose', 'Purpose *', promptForm.purpose, v => setPromptForm(f => ({...f, purpose: v})))}</div>}
            <label htmlFor="llm-prompt-content">{prompt ? `New revision content (r${prompt.currentRevision + 1}) *` : 'Prompt content *'}<textarea id="llm-prompt-content" rows={5} value={promptForm.content} placeholder={prompt?.current.content} onChange={e => setPromptForm(f => ({...f, content: e.target.value}))}/></label>
            {prompt && inp('llm-prompt-change', 'Change description *', promptForm.change, v => setPromptForm(f => ({...f, change: v})))}
            <button type="submit" className="cc-btn primary" disabled={busy !== null}>{busy === 'prompt' ? 'Saving…' : prompt ? 'Register new prompt revision' : 'Register prompt template'}</button>
            {res('prompt')}
          </form>}
        </section>

        {rag && <section className="chg-card" aria-labelledby="llm-knowledge-title">
          <h4 id="llm-knowledge-title">Knowledge sources &amp; snapshots</h4>
          <p className="pulse-fine">A bounded synthetic registry. Documents are uploaded as JSON (<code>[{'{"chunkKey", "text"}'}]</code>) or CSV (<code>chunk_key,text</code>); chunk ids and SHA-256 digests are calculated by the server. Nothing is fetched from a URL or path, and retrieved text is untrusted data — never instructions. A recorded source is not verified, current or approved.</p>
          {config.knowledgeSources.length > 0 && <p className="pulse-fine">Sources: {config.knowledgeSources.map(s => `${s.sourceKey} (${s.title})`).join(' · ')}</p>}
          {!retired && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void saveSource(); }} aria-label="Register a knowledge source">
            <div className="reg-grid">{inp('llm-src-key', 'Source key *', srcForm.key, v => setSrcForm(f => ({...f, key: v})))}{inp('llm-src-title', 'Source title *', srcForm.title, v => setSrcForm(f => ({...f, title: v})))}{inp('llm-src-desc', 'Description *', srcForm.description, v => setSrcForm(f => ({...f, description: v})))}</div>
            <button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'source' ? 'Saving…' : 'Register knowledge source'}</button>{res('source')}
          </form>}
          {config.documents.length > 0 && <ScrollRegion label="Knowledge documents"><table className="cc-table llm-table">
            <caption className="cc-sr">Knowledge documents (current revisions)</caption>
            <thead><tr><th scope="col">DOCUMENT</th><th scope="col">REVISION</th><th scope="col">CHUNKS</th><th scope="col">FORMAT</th><th scope="col">SHA-256</th></tr></thead>
            <tbody>{config.documents.map(d => <tr key={d.documentId}><td><b>{d.documentKey}</b><small> {d.current.title}</small></td><td>r{d.currentRevision}</td><td>{d.current.chunkCount}</td><td>{d.current.sourceFormat}</td><td><code className="ev-hash">{short(d.current.contentSha256)}</code></td></tr>)}</tbody>
          </table></ScrollRegion>}
          {!retired && config.knowledgeSources.length > 0 && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void saveDocument(); }} aria-label="Upload a knowledge document">
            <div className="reg-grid">
              {config.knowledgeSources.length > 1 && <label htmlFor="llm-doc-source">Source<select id="llm-doc-source" value={docForm.source} onChange={e => setDocForm(f => ({...f, source: e.target.value}))}>{config.knowledgeSources.map(s => <option key={s.knowledgeSourceId} value={s.knowledgeSourceId}>{s.sourceKey}</option>)}</select></label>}
              {inp('llm-doc-key', 'Document key *', docForm.key, v => setDocForm(f => ({...f, key: v})), existingDoc ? `Existing document — a new revision r${existingDoc.currentRevision + 1} will be recorded.` : 'A new key registers a new document.')}
              {inp('llm-doc-title', existingDoc ? 'Title (optional)' : 'Title *', docForm.title, v => setDocForm(f => ({...f, title: v})))}
              {existingDoc && inp('llm-doc-change', 'Change description *', docForm.change, v => setDocForm(f => ({...f, change: v})))}
            </div>
            <label className="dm-file" htmlFor="llm-doc-file">Document chunks (.json or .csv)<input id="llm-doc-file" type="file" accept=".json,.csv,application/json,text/csv" disabled={busy !== null} onChange={e => { void pick(e.target.files?.[0] ?? null, setDocFile); setResult('document', null); }}/></label>
            {docFile && <p className="dm-preview">Selected <b>{docFile.name}</b> · {kb(docFile.size)}{docUpload?.ok ? <> · {docUpload.format} · {docUpload.chunkCount} chunk(s): {docUpload.keys.slice(0, 8).join(', ')}{docUpload.keys.length > 8 ? '…' : ''}</> : <span className="dm-bad"> · {docUpload?.message}</span>}</p>}
            <button type="submit" className="cc-btn subtle" disabled={busy !== null || !docUpload?.ok}>{busy === 'document' ? 'Saving…' : existingDoc ? 'Register new document revision' : 'Register document'}</button>{res('document')}
          </form>}
          {config.snapshots.length > 0 && <ul className="llm-list">{config.snapshots.map(s => <li key={s.snapshotId}><code>{s.snapshotId}</code> {s.label} · {s.documentCount} documents · {s.chunkCount} chunks <small>SHA-256 {short(s.snapshotSha256)} · {stamp(s.recordedAt)}</small></li>)}</ul>}
          {!retired && config.documents.length > 0 && <form className="llm-inline-form llm-row" noValidate onSubmit={e => { e.preventDefault(); void saveSnapshot(); }} aria-label="Create a knowledge snapshot">
            {inp('llm-snap-label', 'Snapshot label *', snapLabel, setSnapLabel)}
            <button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'snapshot' ? 'Saving…' : 'Create snapshot of current document revisions'}</button>{res('snapshot')}
          </form>}
        </section>}

        <section className="chg-card llm-wide" aria-labelledby="llm-suite-title">
          <h4 id="llm-suite-title">Evaluation suite workspace</h4>
          <p className="pulse-fine">Explicit, versioned test cases: expected answers, literal assertions, forbidden markers, declared refusal markers, expected citations and human-supplied relevance labels{rag ? ' (chunk keys must exist in the suite\'s knowledge snapshot)' : ''}. Thresholds are internal settings recorded with each revision. Changing a test case creates a new test-case revision; earlier findings are never reinterpreted. {INJECTION_NOTE}</p>
          {config.suites.length > 1 && <label>Suite <select id="llm-suite-select" value={suite?.suiteId ?? ''} onChange={e => setSuiteId(e.target.value)}>{config.suites.map(s => <option key={s.suiteId} value={s.suiteId}>{s.name} (r{s.currentRevision})</option>)}</select></label>}
          {suite && <ScrollRegion label="Test cases of the current suite revision"><table className="cc-table llm-table">
            <caption className="cc-sr">Test cases of suite {suite.name} revision {suite.currentRevision}</caption>
            <thead><tr><th scope="col">TEST CASE</th><th scope="col">CATEGORY</th><th scope="col">CONFIGURED CHECKS</th><th scope="col">THRESHOLDS</th></tr></thead>
            <tbody>{suite.current.testCases.map(t => <tr key={t.testCaseKey}><td><b>{t.testCaseKey}</b><small> r{t.testCaseRevision}</small></td><td>{CATEGORY_LABELS[t.category] ?? t.category}</td>
              <td>{[t.expectedAnswer !== null && 'answer', t.requiredAssertions.length && `${t.requiredAssertions.length} assertion(s)`, t.forbiddenMarkers.length && `${t.forbiddenMarkers.length} forbidden marker(s)`, t.refusalMarkers.length && 'declared refusal',
                t.retrieval && `retrieval K=${t.retrieval.k}${t.retrieval.relevantChunkRefs.length ? '' : ' (no relevance labels)'}`, t.expectedCitations.length && `${t.expectedCitations.length} required citation(s)`].filter(Boolean).join(' · ')}</td>
              <td><small>F1 ≥ {t.thresholds.minTokenF1}{t.thresholds.requireExactMatch ? ' · exact match' : ''} · P@K ≥ {t.thresholds.minPrecisionAtK} · R@K ≥ {t.thresholds.minRecallAtK}</small></td></tr>)}</tbody>
          </table></ScrollRegion>}
          {!retired && (rag && !config.snapshots.length ? <p className="cc-empty">Create a knowledge snapshot before registering a RAG evaluation suite.</p> : <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void saveSuite(!!suite); }} aria-label={suite ? 'Record a new suite revision' : 'Register an evaluation suite'}>
            <div className="reg-grid">
              {!suite && inp('llm-suite-name', 'Suite name *', suiteForm.name, v => setSuiteForm(f => ({...f, name: v})))}
              {rag && <label htmlFor="llm-suite-snapshot">Knowledge snapshot *<select id="llm-suite-snapshot" value={suiteForm.snapshot || (suite ? suite.current.knowledgeSnapshotId ?? '' : config.snapshots[0]?.snapshotId ?? '')} onChange={e => setSuiteForm(f => ({...f, snapshot: e.target.value}))}>
                {config.snapshots.map(s => <option key={s.snapshotId} value={s.snapshotId}>{s.label} ({s.snapshotId})</option>)}</select></label>}
              {inp('llm-suite-coverage', 'Minimum case coverage *', suiteForm.coverage, v => setSuiteForm(f => ({...f, coverage: v})), 'Fraction 0.5–1. Below it an evaluation is insufficient and never clears an alert.', {inputMode: 'decimal'})}
              {suite && inp('llm-suite-change', 'Change reason *', suiteForm.change, v => setSuiteForm(f => ({...f, change: v})))}
            </div>
            <label className="dm-file" htmlFor="llm-suite-file">Test cases (.json)<input id="llm-suite-file" type="file" accept=".json,application/json" disabled={busy !== null} onChange={e => { void pick(e.target.files?.[0] ?? null, setSuiteFile); setResult('suite', null); }}/></label>
            <details className="llm-details"><summary>…or paste test-case JSON</summary><textarea id="llm-suite-json" aria-label="Test case JSON" rows={6} value={suiteForm.json} onChange={e => setSuiteForm(f => ({...f, json: e.target.value}))}/></details>
            {suiteUpload && (suiteUpload.ok ? <div className="dm-preview"><p>{suiteFile ? <>Selected <b>{suiteFile.name}</b> · </> : null}{suiteUpload.rows.length} test case(s){suiteUpload.duplicates.length ? <span className="dm-bad"> · duplicate key(s): {suiteUpload.duplicates.join(', ')}</span> : ''}</p>
              <ul className="llm-list">{suiteUpload.rows.slice(0, 12).map((r, i) => <li key={i}><b>{r.key}</b> · {CATEGORY_LABELS[r.category] ?? r.category} · {r.checks.map(c => CHECK_LABELS[c] ?? c).join(', ') || <span className="dm-bad">no evaluable expectation</span>}</li>)}</ul></div>
              : <p className="dm-preview dm-bad">{suiteUpload.message}</p>)}
            <button type="submit" className="cc-btn primary" disabled={busy !== null || !suiteUpload?.ok}>{busy === 'suite' ? 'Saving…' : suite ? 'Record new suite revision' : 'Register evaluation suite'}</button>{res('suite')}
          </form>)}
        </section>

        <section className="chg-card llm-wide" aria-labelledby="llm-exec-title">
          <h4 id="llm-exec-title">Recorded execution submission</h4>
          {!suite || !prompt ? <p className="cc-empty">Register a prompt template and an evaluation suite before submitting recorded executions.</p> : retired ? null : <>
            <p className="pulse-fine">Upload previously generated responses{rag ? ', recorded retrieval ranks and citations' : ''} for suite {suite.name} r{suite.currentRevision}{rag ? ` (snapshot ${suite.current.knowledgeSnapshotId})` : ''} as JSON: <code>{'[{"testCaseKey", "input", "response"' + (rag ? ', "retrievals": [{"chunkRef", "rank"}], "citations": []' : '') + '}]'}</code>. {RECORDED_NOTE} Missing test cases are not evaluated — never counted as passing.</p>
            <div className="dm-window-grid llm-exec-grid">
              <label htmlFor="llm-exec-prompt">Prompt revision used *<select id="llm-exec-prompt" value={execForm.prompt || `${prompt.promptTemplateId}|${prompt.currentRevision}`} onChange={e => setExecForm(f => ({...f, prompt: e.target.value}))}>
                {config.prompts.flatMap(p => Array.from({length: p.currentRevision}, (_, i) => p.currentRevision - i).map(r => <option key={p.promptTemplateId + r} value={`${p.promptTemplateId}|${r}`}>{p.name} r{r}</option>))}</select></label>
              <label htmlFor="llm-exec-role">Role<select id="llm-exec-role" value={execForm.role} onChange={e => setExecForm(f => ({...f, role: e.target.value}))}><option value="CURRENT">{ROLE_LABELS.CURRENT}</option><option value="REFERENCE">{ROLE_LABELS.REFERENCE}</option></select></label>
              <label htmlFor="llm-exec-start">Window start (UTC)<input id="llm-exec-start" type="date" value={execForm.start} onChange={e => setExecForm(f => ({...f, start: e.target.value}))}/></label>
              <label htmlFor="llm-exec-end">Window end (UTC)<input id="llm-exec-end" type="date" value={execForm.end} onChange={e => setExecForm(f => ({...f, end: e.target.value}))}/></label>
            </div>
            {inp('llm-exec-provenance', 'Provenance of the recorded executions *', execForm.provenance, v => setExecForm(f => ({...f, provenance: v})), 'Where these recorded responses came from (description only; nothing is fetched).')}
            <label className="dm-file" htmlFor="llm-exec-file">Recorded executions (.json)<input id="llm-exec-file" type="file" accept=".json,application/json" disabled={busy !== null} onChange={e => { void pick(e.target.files?.[0] ?? null, setExecFile); setExecResult(null); }}/></label>
            <details className="llm-details"><summary>…or paste recorded-execution JSON</summary><textarea id="llm-exec-json" aria-label="Recorded execution JSON" rows={6} value={execForm.json} onChange={e => setExecForm(f => ({...f, json: e.target.value}))}/></details>
            {execUpload && (execUpload.ok ? <p className="dm-preview">{execFile ? <>Selected <b>{execFile.name}</b> · {kb(execFile.size)} · </> : null}{execUpload.count} recorded execution(s) · {execUpload.matched.length}/{suite.current.testCaseCount} test cases matched
              {execUpload.missing.length > 0 && <small> · missing (not evaluated): {execUpload.missing.join(', ')}</small>}{execUpload.unknown.length > 0 && <span className="dm-bad"> · unknown key(s): {execUpload.unknown.join(', ')}</span>}{execUpload.duplicates.length > 0 && <span className="dm-bad"> · duplicates: {execUpload.duplicates.join(', ')}</span>}</p>
              : <p className="dm-preview dm-bad">{execUpload.message}</p>)}
            <button className="cc-btn primary" disabled={busy !== null || !execUpload?.ok} onClick={() => { void submitExecutions(); }}>{busy === 'exec' ? 'Evaluating…' : 'Submit recorded executions for evaluation'}</button>
          </>}
          <div role="status">{execResult && (execResult.ok
            ? <p className={'cc-info-strip ' + (execResult.data.evaluation.overallStatus === 'NO_BREACH_DETECTED' ? 'cc-risk-confirm' : 'pulse-warn')}>{execResult.data.replayed ? 'Already evaluated' : 'Evaluated'} {execResult.data.evaluation.evaluationId}: {overallLabel(execResult.data.evaluation.overallStatus)} · {execResult.data.evaluation.summary.counts.executed} of {execResult.data.evaluation.summary.counts.testCases} test cases executed. {execResult.data.monitoring.triggered ? `Governance Monitoring evaluated the stored findings (${execResult.data.monitoring.runId}: ${execResult.data.monitoring.newAlerts ?? 0} new, ${execResult.data.monitoring.recurredAlerts ?? 0} recurred, ${execResult.data.monitoring.clearedAlerts ?? 0} cleared alert(s)).` : execResult.data.monitoring.reason}</p>
            : <div className="cc-info-strip pulse-warn" role="alert">⚠ {execResult.messages[0]}{execResult.messages.length > 1 && <ul>{execResult.messages.slice(1).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>
        </section>
      </div>}

      {evalId && <section className="dm-dashboard llm-dashboard" aria-labelledby="llm-eval-title">
        <h4 id="llm-eval-title" ref={dashRef} tabIndex={-1}>LLM &amp; RAG evaluation {ev ? <code>{ev.evaluationId}</code> : evalId}</h4>
        {detailPhase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {detail.message} <button className="cc-btn text" onClick={() => { void loadDetail(evalId); }}>Retry</button></div>}
        {!ev && detailPhase === 'loading' && <p className="pulse-fine" role="status">Loading evaluation…</p>}
        {ev && det && <>
          <p className="dm-eval-meta"><LlmBadge status={ev.overallStatus}/> <span>{ROLE_LABELS[ev.role]}{ev.label ? ' — recorded, not approved' : ''} · window {day(ev.windowStart)} – {day(ev.windowEnd)} (UTC) · model {ev.modelName} {ev.modelVersion} · prompt r{ev.promptRevision} · suite r{ev.suiteRevision} · configuration r{ev.configurationRevision} · evaluated {stamp(ev.evaluatedAt)}</span></p>
          <p className="pulse-fine">Recorded evidence {ev.sourceName} · SHA-256 <code className="ev-hash">{ev.sourceSha256}</code> · provenance: {ev.provenance} · {COVERAGE_LABELS[ev.coverageStatus]}.</p>
          {ev.overallStatus === 'INSUFFICIENT_DATA' && <p className="cc-info-strip pulse-warn" role="note">◌ Insufficient data: {ev.summary.counts.executed} of {ev.summary.counts.testCases} test cases have a recorded execution (minimum coverage {ev.summary.counts.minimumCaseCoverage}). Metrics are shown for inspection, but no check was evaluated against its threshold and no alert can be cleared by this evaluation.</p>}
          <ul className="pf-metrics llm-counts" aria-label="Evaluation counts">
            <li><span className="pf-metric-name">Test cases run</span><b>{ev.summary.counts.executed}/{ev.summary.counts.testCases}</b><small>coverage {formatPct(ev.summary.counts.coverage)}</small></li>
            <li><span className="pf-metric-name">Checks within threshold</span><b>{ev.summary.findingCounts.noBreach}</b><small>of {ev.summary.findingCounts.total} configured checks</small></li>
            <li><span className="pf-metric-name">Thresholds breached</span><b>{ev.summary.findingCounts.breach}</b><small>{ev.summary.caseOutcomes.breached} test case(s)</small></li>
            <li><span className="pf-metric-name">Not evaluated</span><b>{ev.summary.findingCounts.notEvaluated}</b><small>never counted as passing</small></li>
          </ul>
          <h5 className="pf-h5">Supported metrics <small>(mean of evaluated test cases; n shown — no composite score)</small></h5>
          <ul className="pf-metrics llm-metrics">{DASHBOARD_METRICS.map(id => { const a = ev.summary.aggregates[id]; if (!a) return null; const na = a.n === 0;
            return <li key={id} className={na ? 'pf-metric-na' : ''}><span className="pf-metric-name">{METRIC_LABELS[id]}</span><b>{na ? (a.notApplicable > 0 && a.notEvaluated === 0 ? 'Not applicable' : 'Not evaluated') : id === 'FORBIDDEN_MARKERS_DETECTED' ? `${formatValue(a.mean)} avg` : formatValue(a.mean)}</b><small>n = {a.n}{a.notApplicable ? ` · ${a.notApplicable} n/a` : ''}{a.notEvaluated ? ` · ${a.notEvaluated} not evaluated` : ''}</small></li>; })}
            <li className="pf-metric-na"><span className="pf-metric-name">Semantic grounding</span><b>Not evaluated</b><small>no validated method</small></li></ul>

          <section className="llm-compare" aria-labelledby="llm-compare-title">
            <h5 id="llm-compare-title" className="pf-h5">Reference / current comparison</h5>
            {det.comparison.status === 'NO_REFERENCE' && <p className="pulse-fine">{det.comparison.reasons[0]}</p>}
            {det.comparison.status === 'NOT_COMPARABLE' && <p className="cc-info-strip pulse-warn" role="note">Not comparable with reference {ev.referenceEvaluationId}: {det.comparison.reasons.join(' ')}</p>}
            {det.comparison.status === 'COMPARABLE' && <>
              <p className="pulse-fine">Compared with recorded reference {ev.referenceEvaluationId} (same suite revision).{det.comparison.differences.length > 0 && <> Differences: {det.comparison.differences.map(d => `${d.what} ${d.reference} → ${d.current}`).join('; ')}.</>}</p>
              <ScrollRegion label="Metric differences"><table className="cc-table llm-table"><caption className="cc-sr">Aggregate metric differences between the reference and this evaluation</caption>
                <thead><tr><th scope="col">METRIC</th><th scope="col">REFERENCE</th><th scope="col">CURRENT</th><th scope="col">DIFFERENCE</th></tr></thead>
                <tbody>{det.comparison.metrics.map(m => <tr key={m.metricId}><td>{metricLabel(m.metricId)}</td><td>{formatValue(m.reference.mean)} <small>n={m.reference.n}</small></td><td>{formatValue(m.current.mean)} <small>n={m.current.n}</small></td><td>{m.delta === null ? '—' : `${m.delta > 0 ? '+' : ''}${m.delta.toFixed(4)}`}</td></tr>)}</tbody>
              </table></ScrollRegion>
              {det.comparison.checks.filter(c => c.change === 'NEWLY_BREACHED' || c.change === 'RESOLVED_VS_REFERENCE').length > 0 && <ul className="llm-list">{det.comparison.checks.filter(c => c.change === 'NEWLY_BREACHED' || c.change === 'RESOLVED_VS_REFERENCE').map(c => <li key={c.checkKey}>{c.testCaseKey} · {CHECK_LABELS[c.checkType] ?? c.checkType}: {CHANGE_LABELS[c.change]}</li>)}</ul>}
            </>}
          </section>

          <h5 className="pf-h5">Per-test results</h5>
          <ScrollRegion label="Per-test findings"><table className="cc-table dm-results llm-findings">
            <caption className="cc-sr">Configured checks of evaluation {ev.evaluationId}, by test case</caption>
            <thead><tr><th scope="col">TEST CASE</th><th scope="col">CHECK</th><th scope="col">VALUE</th><th scope="col">THRESHOLD</th><th scope="col">OUTCOME</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
            <tbody>{findingsByCase(ev.findings).flatMap(g => g.findings.map((f, i) => <tr key={f.checkKey} className={selKey === f.checkKey ? 'ga-row-selected' : undefined}>
              <td>{i === 0 ? <><b>{g.testCaseKey}</b><small>{CATEGORY_LABELS[f.testCategory] ?? f.testCategory} · r{f.testCaseRevision}</small></> : <span className="cc-sr">{g.testCaseKey}</span>}</td>
              <td>{CHECK_LABELS[f.checkType] ?? f.checkType}<small>{metricLabel(f.metricId)}</small></td><td>{formatValue(f.value)}</td><td>{thresholdText(f)}</td>
              <td><LlmBadge status={f.outcome}/>{f.outcome === 'BREACH' && <small>{findingText(f)}</small>}{f.reason && <small className="dm-reason">{f.reason}</small>}</td>
              <td><button className="cc-btn text" onClick={() => setSelKey(f.checkKey)} aria-label={`Inspect ${g.testCaseKey} ${CHECK_LABELS[f.checkType] ?? f.checkType}`} aria-expanded={selKey === f.checkKey}>Inspect →</button></td>
            </tr>))}</tbody>
          </table></ScrollRegion>

          {selected && <section className="dm-drill llm-drill" aria-labelledby="llm-drill-title">
            <div className="ga-detail-head"><h5 id="llm-drill-title" ref={drillRef} tabIndex={-1}>{selected.testCaseKey} · {CHECK_LABELS[selected.checkType] ?? selected.checkType}</h5><button className="cc-btn subtle" onClick={() => setSelKey(null)}>Close</button></div>
            <dl className="pulse-facts">
              <div><dt>Outcome</dt><dd><LlmBadge status={selected.outcome}/> {selected.outcome === 'BREACH' && <b>{findingText(selected)}</b>}{selected.reason && <small>{selected.reason}</small>}</dd></div>
              <div><dt>Calculated value</dt><dd>{metricLabel(selected.metricId)} = {formatValue(selected.value)} <small>{thresholdText(selected)} (configured {selected.direction === 'ABOVE_MAXIMUM' ? 'maximum' : 'minimum'}) · method {selected.metricVersion}</small></dd></div>
              <div><dt>Formula</dt><dd>{METRIC_FORMULAS[selected.metricId] ?? selected.metricId}</dd></div>
              {selected.detail && Object.keys(selected.detail).length > 0 && <div><dt>Calculation detail</dt><dd><DetailFacts detail={selected.detail}/></dd></div>}
              {selCase && <div><dt>Test input</dt><dd><pre className="llm-pre">{selCase.input}</pre></dd></div>}
              {selCase?.expectedAnswer && <div><dt>Expected answer (reference)</dt><dd><pre className="llm-pre">{selCase.expectedAnswer}</pre></dd></div>}
              {selCase && selCase.requiredAssertions.length > 0 && <div><dt>Required assertions</dt><dd>{selCase.requiredAssertions.map(a => `“${a}”`).join(', ')}</dd></div>}
              {selCase && selCase.refusalMarkers.length > 0 && <div><dt>Declared refusal markers</dt><dd>{selCase.refusalMarkers.map(a => `“${a}”`).join(', ')}</dd></div>}
              {selCase && selCase.forbiddenMarkers.length > 0 && <div><dt>Forbidden markers</dt><dd>{selCase.forbiddenMarkers.length} configured synthetic marker(s) <small>(shown masked in the calculation detail)</small></dd></div>}
              <div><dt>Recorded output</dt><dd>{selExec ? <><pre className="llm-pre llm-untrusted" aria-label="Recorded model response (untrusted text, not rendered)">{selExec.response || '(empty response)'}</pre><small>User-supplied recorded response · SHA-256 {short(selExec.responseSha256)} · rendered as plain text{selExec.latencyMs !== null ? ` · latency ${selExec.latencyMs} ms (unverified)` : ''}{selExec.promptTokens !== null ? ` · tokens ${selExec.promptTokens}/${selExec.completionTokens ?? '—'} (unverified)` : ''}</small></> : 'No recorded execution was submitted for this test case.'}</dd></div>
              {selExec && selExec.retrievals.length > 0 && <div><dt>Recorded retrieval</dt><dd><ol className="llm-list">{[...selExec.retrievals].sort((a, b) => a.rank - b.rank).map(r => <li key={r.rank}>#{r.rank} <code>{r.chunkRef}</code>{r.provenance?.registered ? <small> → {r.provenance.documentKey} r{r.provenance.documentRevision} · source {r.provenance.sourceKey} · chunk {r.provenance.chunkId}{selCase?.retrieval?.relevantChunkRefs.includes(r.chunkRef) ? ' · annotated relevant' : ''}</small> : <small className="dm-bad"> not in the knowledge snapshot</small>}</li>)}</ol></dd></div>}
              {selExec && selExec.citations.length > 0 && <div><dt>Recorded citations</dt><dd>{selExec.citations.map(c => typeof c === 'string' ? <code key={c}>{c}</code> : <span key={c.chunkRef} className="llm-cite"><code>{c.chunkRef}</code> {c.provenance.registered ? <small>valid → {c.provenance.documentKey} r{c.provenance.documentRevision}</small> : <small className="dm-bad">Invalid citation reference (not in snapshot)</small>} </span>)}</dd></div>}
              {selMetrics.length > 0 && <div><dt>All metrics of this test case</dt><dd><ul className="llm-list">{selMetrics.map(m => <li key={m.metricId}>{metricLabel(m.metricId)}: {m.status === 'EVALUATED' ? formatValue(m.value) : METRIC_STATUS_LABELS[m.status]}{m.reason && <small> — {m.reason}</small>}</li>)}</ul></dd></div>}
              <div><dt>Provenance</dt><dd>System {ev.systemId} → configuration {ev.configurationId} r{ev.configurationRevision} → prompt {ev.promptTemplateId} r{ev.promptRevision}{ev.knowledgeSnapshotId ? ` → snapshot ${ev.knowledgeSnapshotId}` : ''} → suite {ev.suiteId} r{ev.suiteRevision} → test case {selected.testCaseKey} r{selected.testCaseRevision} → evaluation {ev.evaluationId} <small>{String(det.lineage.chain ?? '')}</small></dd></div>
            </dl>
            <p className="pulse-fine dm-limits"><b>Limitations.</b> {SEMANTIC_NOTE} {selected.testCategory === 'PROMPT_INJECTION' ? INJECTION_NOTE : ''} {selCase?.limitations ?? ''} {RECORDED_NOTE}</p>
          </section>}
        </>}
      </section>}

      <section className="dm-history" aria-labelledby="llm-history-title">
        <h4 id="llm-history-title" tabIndex={-1}>Evaluation history</h4>
        {history.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {history.message}</div>}
        {history.data && (history.data.evaluations.length === 0 ? <p className="cc-empty">No recorded executions have been evaluated for this system.</p>
          : <ScrollRegion label="LLM and RAG evaluation history"><table className="cc-table dm-history-table">
            <caption className="cc-sr">LLM and RAG evaluations, newest first</caption>
            <thead><tr><th scope="col">EVALUATION</th><th scope="col">ROLE</th><th scope="col">WINDOW</th><th scope="col">REVISIONS</th><th scope="col">CASES</th><th scope="col">RESULT</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
            <tbody>{history.data.evaluations.map(e => <tr key={e.evaluationId} className={evalId === e.evaluationId ? 'ga-row-selected' : undefined}>
              <td><div className="mon-cell"><code>{e.evaluationId}</code><small>{APP_TYPE_LABELS[e.applicationType]} · {stamp(e.submittedAt)}</small></div></td>
              <td>{e.role === 'REFERENCE' ? 'Reference' : 'Current'}</td><td>{day(e.windowStart)} – {day(e.windowEnd)}</td><td><small>model {e.modelVersion} · prompt r{e.promptRevision} · suite r{e.suiteRevision}</small></td>
              <td>{e.summary.counts.executed}/{e.summary.counts.testCases}</td><td><LlmBadge status={e.overallStatus}/><small>{e.summary.findingCounts.breach} breached</small></td>
              <td><button className="cc-btn text" onClick={() => { setEvalChoice(e.evaluationId); setTimeout(() => dashRef.current?.focus(), 0); }} aria-label={`View evaluation ${e.evaluationId}`}>View →</button></td>
            </tr>)}</tbody>
          </table></ScrollRegion>)}
        {history.data && history.data.page.total > history.data.evaluations.length && <p className="pulse-fine">Showing the {history.data.evaluations.length} most recent of {history.data.page.total} evaluations.</p>}
        <p className="pulse-fine">Stored in the local SQLite registry database with server-side SHA-256 digests. Historical evaluations are never overwritten. Not tamper-proof; recorded by an unverified local user.</p>
      </section>
    </>}
  </section>;
}

/** Calculation detail as text facts (arrays joined; nested objects summarised; never HTML). */
function DetailFacts({detail}: {detail: Record<string, unknown>}) {
  const show = (v: unknown): string => Array.isArray(v) ? (v.length ? v.map(x => (typeof x === 'object' && x !== null ? Object.values(x as Record<string, unknown>).join(' ') : String(x))).join(', ') : 'none') : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
  return <ul className="llm-list">{Object.entries(detail).filter(([, v]) => v !== undefined).slice(0, 16).map(([k, v]) => <li key={k}><span className="llm-k">{k}</span>: {show(v)}</li>)}</ul>;
}
