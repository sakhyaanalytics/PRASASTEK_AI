import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import ScrollRegion from './ScrollRegion';
import {
  AVAILABILITY_LABELS, BOM_NOTE, CATEGORY_LABELS, categoryLabel, classifyLinCompareOutcome, classifyLinComponentDetailOutcome, classifyLinComponentListOutcome, classifyLinImpactOutcome, classifyLinMonitoringOutcome,
  classifyLinOverviewOutcome, classifyLinRelationshipListOutcome, classifyLinSaveOutcome, classifyLinSnapshotDetailOutcome, classifyLinSnapshotListOutcome, classifyLinTraversalOutcome, COMPLETENESS_LABELS,
  DECLARABLE_TYPES, DECLARED_NOTE, downloadBomExport, IMPACT_LABELS, IMPACT_NOTE, INCOMPLETE_LABELS, lineageColumns, linPath, measureText, METRIC_LABELS, OBSERVATIONAL_NOTE, ORIGIN_LABELS, PROVENANCE_LABELS,
  provenanceText, REFERENCE_STATE_LABELS, relationshipLabel, RELATIONSHIP_LABELS, shortKey, stateLabel, stateTone, STATUS_LABELS, subsystemLabel, TRACEABILITY_NOTE, withQuery,
} from './aiLineageClient.mjs';
import type {
  CompareResponse, Component, ComponentDetailResponse, ComponentListResponse, DeclaredRelationship, ImpactResponse, MonitoringResponse, OverviewResponse, RelationshipListResponse, SaveResponse,
  SnapshotDetailResponse, SnapshotListResponse, TraversalResponse,
} from './aiLineageClient.d.mts';
import type {RegisteredSystem} from './registrationClient.d.mts';

// QUICKWIN-21 — AI Lineage, Dependency Traceability & AI-BOM on a registered AI system's detail view. The local API
// discovers components and relationships READ-ONLY from the QW10–QW20 records of this system, keeps user-declared
// components and relationships as "declared — dependency evidence not verified", traverses upstream / downstream
// lineage within bounded limits, lists recorded potential dependents (impact analysis), and records versioned,
// immutable AI-BOM snapshots (canonical JSON + SHA-256) that can be compared and exported as JSON or CSV. Nothing is
// fetched, crawled or executed, and nothing here changes risk, controls, evidence, reviews, monitoring results,
// evaluations, agent runs or authorization. Alerts come from the existing Governance Monitoring engine (GMR-LIN-*).
// Untrusted text is rendered as React text — never as HTML or Markdown.

type Phase<T> = {phase: 'loading' | 'ready' | 'error'; data: T | null; message: string};
type Busy = null | 'component' | 'revise' | 'relationship' | 'relRevise' | 'snapshot' | 'export';
type Result = {ok: true; text: string} | {ok: false; messages: string[]} | null;
const LOADING = {phase: 'loading' as const, data: null, message: ''};
const stamp = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC'}) + ' UTC'; };
const short = (sha: string | null | undefined) => (sha ? sha.slice(0, 12) + '…' : '—');
const errorList = (e: Record<string, unknown> | null) => e ? Object.entries(e).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : 'invalid'}`) : [];
const REGISTERABLE = Object.keys(CATEGORY_LABELS).filter(c => c !== 'AI_SYSTEM');
const EMPTY_COMPONENT = {category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: '', description: '', nativeRecordId: '', declaredVersion: '', declaredProvider: '', declaredOwner: '', provenanceType: 'USER_DECLARED', provenanceDescription: ''};
const EMPTY_REL = {relationshipType: 'DEPENDS_ON', sourceKey: '', targetKey: '', provenanceType: 'USER_DECLARED', provenanceDescription: '', mandatory: false, evidenceId: ''};
const RULE_TEXT: Record<string, string> = {'GMR-LIN-001': 'Mandatory declared dependency is unresolved', 'GMR-LIN-002': 'Mandatory declared dependency has no submitted evidence', 'GMR-LIN-003': 'Latest complete AI-BOM snapshot differs from the current inventory'};

export function StateBadge({state}: {state: string}) {
  const tone = stateTone(state);
  const icon = tone === 'ok' ? '●' : tone === 'muted' ? '◇' : tone === 'warn' ? '◌' : '▲';
  return <span className={'lin-state lin-state-' + tone}><span aria-hidden="true">{icon}</span> {stateLabel(state)}</span>;
}
function Completeness({completeness, reasons}: {completeness: string; reasons: string[]}) {
  return <span className={'lin-complete lin-complete-' + completeness.toLowerCase()}>{COMPLETENESS_LABELS[completeness as 'COMPLETE'] ?? completeness}{reasons.length > 0 && <> — {reasons.map(r => INCOMPLETE_LABELS[r] ?? r).join('; ')}</>}</span>;
}

interface Props {
  record: RegisteredSystem;
  /** Declared relationship (LRL-…) or AI-BOM snapshot (LBS-…) to open, e.g. arriving from a GMR-LIN alert. */
  focusRecordId?: string | null;
  /** Called after a fresh lineage write (alerts may have changed). */
  onRecorded?: () => void;
}

export default function RegisteredSystemAiLineage({record, focusRecordId = null, onRecorded}: Props) {
  const systemId = record.id;
  const retired = record.lifecycleStage === 'RETIRED';
  const [overview, setOverview] = useState<Phase<OverviewResponse>>(LOADING);
  const [list, setList] = useState<Phase<ComponentListResponse>>(LOADING);
  const [rels, setRels] = useState<Phase<RelationshipListResponse>>(LOADING);
  const [snaps, setSnaps] = useState<Phase<SnapshotListResponse>>(LOADING);
  const [monitor, setMonitor] = useState<MonitoringResponse | null>(null);
  const [filters, setFilters] = useState({category: '', referenceState: '', provenance: '', origin: '', q: ''});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<Phase<ComponentDetailResponse>>(LOADING);
  const [trav, setTrav] = useState<{componentKey: string; direction: 'UPSTREAM' | 'DOWNSTREAM'; maxDepth: number; snapshotId: string}>({componentKey: '', direction: 'UPSTREAM', maxDepth: 4, snapshotId: ''});
  const [traversal, setTraversal] = useState<Phase<TraversalResponse> | null>(null);
  const [impact, setImpact] = useState<Phase<ImpactResponse> | null>(null);
  const [view, setView] = useState<'diagram' | 'table'>('diagram');
  const [snapId, setSnapId] = useState<string | null>(null);
  const [snapDetail, setSnapDetail] = useState<Phase<SnapshotDetailResponse> | null>(null);
  const [cmp, setCmp] = useState({base: '', target: ''});
  const [comparison, setComparison] = useState<Phase<CompareResponse> | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [compForm, setCompForm] = useState(EMPTY_COMPONENT);
  const [relForm, setRelForm] = useState(EMPTY_REL);
  const [snapForm, setSnapForm] = useState({label: '', purpose: ''});
  const [compEdit, setCompEdit] = useState<{displayName: string; description: string; declaredVersion: string; componentStatus: string; changeReason: string} | null>(null);
  const [relEdit, setRelEdit] = useState<{rel: DeclaredRelationship; mandatory: boolean; evidenceId: string; provenanceDescription: string; relationshipStatus: string; changeReason: string} | null>(null);
  const keys = useRef<Record<string, string | null>>({});
  const lock = useRef(false);
  const req = useRef<Record<string, number>>({});
  const focusDone = useRef<string | null>(null);
  const next = (k: string) => (req.current[k] = (req.current[k] ?? 0) + 1);
  const current = (k: string, n: number) => req.current[k] === n;

  const loadOverview = useCallback(() => {
    const n = next('ov');
    return Promise.all([apiRequest<unknown>(linPath(systemId)), apiRequest<unknown>(linPath(systemId, 'monitoring-status'))]).then(([o, m]) => {
      if (!current('ov', n)) return;
      const r = classifyLinOverviewOutcome(o, systemId);
      setOverview(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
      const s = classifyLinMonitoringOutcome(m, systemId);
      setMonitor(s.ok ? s.result : null);
    });
  }, [systemId]);
  const loadList = useCallback(() => {
    const n = next('list');
    return apiRequest<unknown>(withQuery(linPath(systemId, 'components'), {...filters, limit: 500})).then(o => {
      if (!current('list', n)) return;
      const r = classifyLinComponentListOutcome(o, systemId);
      setList(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
    });
  }, [systemId, filters]);
  const loadRels = useCallback(() => {
    const n = next('rels');
    return apiRequest<unknown>(linPath(systemId, 'relationships')).then(o => {
      if (!current('rels', n)) return;
      const r = classifyLinRelationshipListOutcome(o, systemId);
      setRels(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
    });
  }, [systemId]);
  const loadSnaps = useCallback(() => {
    const n = next('snaps');
    return apiRequest<unknown>(linPath(systemId, 'snapshots')).then(o => {
      if (!current('snaps', n)) return;
      const r = classifyLinSnapshotListOutcome(o, systemId);
      setSnaps(r.ok ? {phase: 'ready', data: r.result, message: ''} : st => ({phase: 'error', data: st.data, message: r.message}));
    });
  }, [systemId]);
  const loadDetail = useCallback((key: string) => {
    const n = next('detail');
    return apiRequest<unknown>(linPath(systemId, 'components', key)).then(o => {
      if (!current('detail', n)) return;
      const r = classifyLinComponentDetailOutcome(o, key);
      setDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  const loadSnapshot = useCallback((id: string) => {
    const n = next('snap');
    return apiRequest<unknown>(linPath(systemId, 'snapshots', id)).then(o => {
      if (!current('snap', n)) return;
      const r = classifyLinSnapshotDetailOutcome(o, id);
      setSnapDetail(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, [systemId]);
  const refreshAll = useCallback(() => Promise.all([loadOverview(), loadList(), loadRels(), loadSnaps()]), [loadOverview, loadList, loadRels, loadSnaps]);

  useEffect(() => { void loadOverview(); void loadRels(); void loadSnaps(); }, [loadOverview, loadRels, loadSnaps]);
  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => () => { for (const k of Object.keys(req.current)) req.current[k]++; }, []);
  const openComponent = (key: string) => { setSelectedKey(key); setCompEdit(null); setDetail(LOADING); void loadDetail(key); };
  const openSnapshot = (id: string) => { setSnapId(id); setSnapDetail(LOADING); void loadSnapshot(id); };
  // Arriving from a GMR-LIN alert: a relationship id opens the declared relationship's target; a snapshot id opens the snapshot.
  useEffect(() => {
    if (!focusRecordId || focusDone.current === focusRecordId) return;
    const id = focusRecordId;
    if (/^LBS-/.test(id)) { focusDone.current = id; void loadSnapshot(id).then(() => { setSnapId(id); document.getElementById('lin-bom-title')?.scrollIntoView?.({block: 'start'}); }); return; }
    if (/^LRL-/.test(id) && rels.data) {
      focusDone.current = id;
      const r = rels.data.declared.find(x => x.relationshipId === id);
      if (r) void loadDetail(r.targetKey).then(() => { setSelectedKey(r.targetKey); document.getElementById('lin-declared-' + r.relationshipId)?.scrollIntoView?.({block: 'center'}); });
    }
  }, [focusRecordId, rels.data, loadSnapshot, loadDetail]);

  const ov = overview.data;
  const comps = useMemo(() => list.data?.components ?? [], [list.data]);
  const [allComps, setAllComps] = useState<Component[]>([]);
  // Unfiltered component list for pickers (relationship endpoints, traversal root, evidence).
  useEffect(() => {
    const n = next('all');
    void apiRequest<unknown>(withQuery(linPath(systemId, 'components'), {limit: 500})).then(o => { if (!current('all', n)) return; const r = classifyLinComponentListOutcome(o, systemId); if (r.ok) setAllComps(r.result.components); });
  }, [systemId, ov]);
  const byKey = useMemo(() => new Map(allComps.map(c => [c.componentKey, c])), [allComps]);
  const nameOf = (k: string) => byKey.get(k)?.displayName ?? shortKey(k);
  const evidenceComps = allComps.filter(c => c.category === 'GOVERNANCE_EVIDENCE' && c.nativeRecordId && /^EVD-/.test(c.nativeRecordId));
  const snapshots = snaps.data?.snapshots ?? [];
  const declared = rels.data?.declared ?? [];

  const setResult = (k: string, r: Result) => setResults(x => ({...x, [k]: r}));
  const res = (k: string) => { const r = results[k]; return <div role="status">{r && (r.ok ? <p className="cc-info-strip cc-risk-confirm">✓ {r.text}</p> : <div className="cc-info-strip pulse-warn" role="alert">⚠ {r.messages[0]}{r.messages.length > 1 && <ul>{r.messages.slice(1, 8).map(m => <li key={m}>{m}</li>)}</ul>}</div>)}</div>; };
  const monitorText = (r: SaveResponse) => r.monitoring.triggered ? ` Governance Monitoring evaluated: ${r.monitoring.newAlerts ?? 0} new, ${r.monitoring.clearedAlerts ?? 0} cleared alert(s).` : ` ${r.monitoring.reason ?? ''}`;

  /** One guarded write: a submission key is kept until the server answers, so a retry is an idempotent replay. */
  async function save(kind: Exclude<Busy, null>, k: 'component' | 'relationship' | 'snapshot', path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH', done: (r: SaveResponse) => string) {
    if (lock.current) return null;
    lock.current = true; setBusy(kind); setResult(kind, null);
    keys.current[kind] = keys.current[kind] ?? crypto.randomUUID();
    try {
      const o = await apiRequest<unknown>(path, {...body, submissionKey: keys.current[kind]}, method === 'PATCH' ? {method: 'PATCH'} : undefined);
      const r = classifyLinSaveOutcome(o, k);
      keys.current[kind] = null;
      if (!r.ok) { setResult(kind, {ok: false, messages: [r.message, ...errorList(r.fieldErrors)]}); return null; }
      setResult(kind, {ok: true, text: done(r.result) + monitorText(r.result)});
      await refreshAll();
      if (r.result.monitoring.triggered) onRecorded?.();
      return r.result;
    } finally { lock.current = false; setBusy(null); }
  }
  async function registerComponent() {
    const f = compForm;
    const body: Record<string, unknown> = {category: f.category, referenceKind: f.referenceKind, displayName: f.displayName, description: f.description, provenanceType: f.provenanceType, provenanceDescription: f.provenanceDescription};
    if (f.referenceKind === 'INTERNAL_REFERENCE') body.nativeRecordId = f.nativeRecordId.trim();
    for (const k of ['declaredVersion', 'declaredProvider', 'declaredOwner'] as const) if (f[k].trim()) body[k] = f[k].trim();
    const ok = await save('component', 'component', linPath(systemId, 'components'), body, 'POST',
      r => `Component ${r.component?.displayName} registered as ${r.component?.componentKey} (${stateLabel(r.component?.referenceState ?? '')}). ${DECLARED_NOTE.split('.')[0]}.`);
    if (ok) setCompForm(EMPTY_COMPONENT);
  }
  async function reviseComponent(d: ComponentDetailResponse) {
    if (!compEdit || !d.record) return;
    const rec = d.record;
    const changes: Record<string, unknown> = {};
    if (compEdit.displayName !== rec.displayName) changes.displayName = compEdit.displayName;
    if (compEdit.description !== (rec.description ?? '')) changes.description = compEdit.description;
    if (compEdit.declaredVersion !== (rec.declaredVersion ?? '')) changes.declaredVersion = compEdit.declaredVersion || null;
    if (compEdit.componentStatus !== rec.status) changes.componentStatus = compEdit.componentStatus;
    const ok = await save('revise', 'component', linPath(systemId, 'components', rec.componentKey), {changes, expectedRevision: rec.currentRevision, changeReason: compEdit.changeReason}, 'PATCH',
      r => `Component revision r${r.component?.currentRevision} recorded.`);
    if (ok) { setCompEdit(null); if (selectedKey) void loadDetail(selectedKey); }
  }
  async function declareRelationship() {
    const f = relForm;
    const body: Record<string, unknown> = {relationshipType: f.relationshipType, sourceKey: f.sourceKey.trim(), targetKey: f.targetKey.trim(), provenanceType: f.provenanceType, provenanceDescription: f.provenanceDescription, mandatory: f.mandatory};
    if (f.evidenceId) body.evidenceId = f.evidenceId;
    const ok = await save('relationship', 'relationship', linPath(systemId, 'relationships'), body, 'POST',
      r => `Relationship ${r.relationship?.relationshipId} declared (${relationshipLabel(r.relationship?.relationshipType ?? '')}${r.relationship?.mandatory ? ', mandatory' : ''}). Declared — dependency evidence not verified.${r.warnings?.length ? ` ${r.warnings.length} warning(s) recorded.` : ''}`);
    if (ok) setRelForm(EMPTY_REL);
  }
  async function reviseRelationship() {
    if (!relEdit) return;
    const r0 = relEdit.rel, changes: Record<string, unknown> = {};
    if (relEdit.mandatory !== r0.mandatory) changes.mandatory = relEdit.mandatory;
    if ((relEdit.evidenceId || null) !== r0.evidenceId) changes.evidenceId = relEdit.evidenceId || null;
    if (relEdit.provenanceDescription !== r0.provenanceDescription) changes.provenanceDescription = relEdit.provenanceDescription;
    if (relEdit.relationshipStatus !== r0.status) changes.relationshipStatus = relEdit.relationshipStatus;
    const ok = await save('relRevise', 'relationship', linPath(systemId, 'relationships', r0.relationshipId), {changes, expectedRevision: r0.currentRevision, changeReason: relEdit.changeReason}, 'PATCH',
      r => r.relationship?.status === 'RETIRED_RECORDED' ? `Relationship ${r.relationship.relationshipId} retired (recorded). History is kept.` : `Relationship revision r${r.relationship?.currentRevision} recorded.`);
    if (ok) setRelEdit(null);
  }
  async function generateSnapshot() {
    const body: Record<string, unknown> = {label: snapForm.label};
    if (snapForm.purpose.trim()) body.purpose = snapForm.purpose;
    const ok = await save('snapshot', 'snapshot', linPath(systemId, 'snapshots'), body, 'POST',
      r => r.duplicateOfLatest ? `The inventory is unchanged since snapshot v${r.snapshot?.snapshotVersion}: no new snapshot was recorded.` : `AI-BOM snapshot v${r.snapshot?.snapshotVersion} recorded (${COMPLETENESS_LABELS[r.snapshot?.completeness ?? 'COMPLETE']}, SHA-256 ${short(r.snapshot?.contentSha256)}).`);
    if (ok?.snapshot) { setSnapForm({label: '', purpose: ''}); openSnapshot(ok.snapshot.snapshotId); }
  }
  async function exportSnapshot(id: string, format: 'json' | 'csv') {
    if (lock.current) return;
    lock.current = true; setBusy('export'); setResult('export', null);
    try {
      const r = await downloadBomExport(withQuery(linPath(systemId, 'snapshots', id, 'export'), {format}));
      if (!r.ok) { setResult('export', {ok: false, messages: [r.message]}); return; }
      if (typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(new Blob([r.text], {type: r.mediaType || 'application/octet-stream'}));
        const a = document.createElement('a'); a.href = url; a.download = r.fileName; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      setResult('export', {ok: true, text: `Exported ${r.fileName} (${format.toUpperCase()}, content SHA-256 ${short(r.contentSha256)}). A recorded inventory — not a certified AI-BOM.`});
    } finally { lock.current = false; setBusy(null); }
  }
  async function runTraversal(kind: 'lineage' | 'impact', override?: Partial<typeof trav>) {
    const t = {...trav, ...override};
    if (override) setTrav(t);
    if (!t.componentKey) return;
    const params = {componentKey: t.componentKey, maxDepth: t.maxDepth, snapshotId: t.snapshotId || null, ...(kind === 'lineage' ? {direction: t.direction} : {})};
    const n = next(kind);
    const set = kind === 'lineage' ? setTraversal : setImpact;
    set(LOADING as never);
    const o = await apiRequest<unknown>(withQuery(linPath(systemId, kind), params));
    if (!current(kind, n)) return;
    if (kind === 'lineage') { const r = classifyLinTraversalOutcome(o, t.componentKey); setTraversal(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message}); }
    else { const r = classifyLinImpactOutcome(o, t.componentKey); setImpact(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message}); }
    document.getElementById(kind === 'lineage' ? 'lin-viewer-title' : 'lin-impact-title')?.scrollIntoView?.({block: 'start'});
  }
  async function runCompare() {
    if (!cmp.base || !cmp.target) return;
    const n = next('cmp');
    setComparison(LOADING);
    const o = await apiRequest<unknown>(withQuery(linPath(systemId, 'compare'), {base: cmp.base, target: cmp.target}));
    if (!current('cmp', n)) return;
    const r = classifyLinCompareOutcome(o, cmp.base, cmp.target);
    setComparison(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: [r.message, ...errorList(r.fieldErrors)].join(' ')});
  }

  const inp = (id: string, label: string, value: string, on: (v: string) => void, hint?: string) => <label htmlFor={id}>{label}<input id={id} value={value} onChange={e => on(e.target.value)}/>{hint && <span className="reg-hint">{hint}</span>}</label>;
  const sel = (id: string, label: string, value: string, options: readonly string[], on: (v: string) => void, labels?: Record<string, string>, blank?: string) => <label htmlFor={id}>{label}<select id={id} value={value} onChange={e => on(e.target.value)}>
    {blank !== undefined && <option value="">{blank}</option>}{options.map(o => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}</select></label>;
  const compOptions = (cs: Component[]) => cs.map(c => <option key={c.componentKey} value={c.componentKey}>{categoryLabel(c.category)} — {c.displayName} ({shortKey(c.componentKey)})</option>);
  const keyCell = (k: string) => <><span>{nameOf(k)}</span><small><code>{k}</code></small></>;

  const tv = traversal?.data ?? null;
  const im = impact?.data ?? null;
  const sd = snapDetail?.data && snapDetail.data.snapshot.snapshotId === snapId ? snapDetail.data : null;
  const cd = detail.data && detail.data.component.componentKey === selectedKey ? detail.data : null;
  const cmpData = comparison?.data ?? null;

  return <section className="chg-history dm-section lin-section" aria-labelledby="lin-section-title">
    <h3 id="lin-section-title" tabIndex={-1}>AI Lineage &amp; AI-BOM</h3>
    <p className="pulse-fine">Dependency traceability across the <b>stored records</b> of this AI system — discovered read-only from risk assessments, control mappings, evidence, reviews, drift, performance &amp; fairness, LLM &amp; RAG and agentic runtime records — plus components and relationships you <b>declare</b>. {TRACEABILITY_NOTE} {OBSERVATIONAL_NOTE}</p>
    {overview.phase === 'loading' && !ov && <p className="pulse-fine" role="status">Loading AI lineage…</p>}
    {overview.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ AI lineage unavailable: {overview.message} <button className="cc-btn text" onClick={() => { void refreshAll(); }}>Retry</button></div>}
    {retired && <p className="pulse-fine">Retired systems are read-only: lineage is still discovered and snapshots can be viewed and exported, but nothing new can be recorded.</p>}

    {ov && <>
      <dl className="pulse-facts dm-facts lin-facts" aria-label="AI lineage summary">
        <div><dt>Inventory</dt><dd><Completeness completeness={ov.completeness} reasons={ov.incompleteReasons}/></dd></div>
        <div><dt>Components / relationships</dt><dd>{ov.counts.components} / {ov.counts.relationships} <small>recorded in this inventory</small></dd></div>
        <div><dt>Reference states</dt><dd><ul className="agt-tally">{Object.entries(ov.counts.byReferenceState).map(([k, n]) => <li key={k}><StateBadge state={k}/> {n}</li>)}</ul></dd></div>
        <div><dt>Latest AI-BOM snapshot</dt><dd>{ov.latestSnapshot ? <>v{ov.latestSnapshot.snapshotVersion} · {ov.latestSnapshot.label} <small>{stamp(ov.latestSnapshot.generatedAt)} · SHA-256 {short(ov.latestSnapshot.contentSha256)}</small>
          {ov.snapshotAlignment && <small>{ov.snapshotAlignment.error ? ov.snapshotAlignment.error : ov.snapshotAlignment.differences?.length ? `${ov.snapshotAlignment.differences.length} difference(s) from the current inventory` : 'Technical components match the current inventory'}</small>}</> : 'None recorded'}</dd></div>
        <div><dt>Lineage monitoring</dt><dd>{monitor ? monitor.available ? <>{monitor.counts?.unresolvedMandatory ?? 0} unresolved mandatory · {monitor.counts?.missingEvidence ?? 0} without evidence <small>read by {monitor.ruleIds.join(', ')}</small></> : <span className="dm-bad">Not evaluated — {monitor.note}</span> : '—'}</dd></div>
      </dl>

      <div className="chg-sections dm-cards lin-cards">
        <section className="chg-card" aria-labelledby="lin-sources-title">
          <h4 id="lin-sources-title">Discovery sources</h4>
          <ScrollRegion label="Discovery sources"><table className="dm-table lin-table"><thead><tr><th>Source</th><th>Read status</th><th>Components</th></tr></thead>
            <tbody>{ov.sources.map(s => <tr key={s.subsystem} className={s.availability !== 'AVAILABLE' ? 'lin-row-warn' : undefined}><td>{subsystemLabel(s.subsystem)}</td><td>{AVAILABILITY_LABELS[s.availability] ?? s.availability}</td><td>{s.recordCount}</td></tr>)}</tbody></table></ScrollRegion>
          <p className="pulse-fine">An unavailable or truncated source makes the inventory incomplete. Its components are not reported as removed.</p>
        </section>
        <section className="chg-card" aria-labelledby="lin-metrics-title">
          <h4 id="lin-metrics-title">Traceability metrics</h4>
          <ScrollRegion label="Traceability metrics"><table className="dm-table lin-table"><thead><tr><th>Measure</th><th>Value</th></tr></thead>
            <tbody>{Object.entries(METRIC_LABELS).map(([k, label]) => { const m = ov.metrics[k]; return m ? <tr key={k}><td>{label}<small>{m.definition}</small></td><td>{measureText(m)}</td></tr> : null; })}</tbody></table></ScrollRegion>
          <p className="pulse-fine">Counts of stored records only. No composite traceability or trust score is calculated.</p>
        </section>
      </div>

      <section className="chg-card lin-wide" aria-labelledby="lin-explorer-title">
        <h4 id="lin-explorer-title">Component explorer</h4>
        <div className="reg-grid lin-filters" role="group" aria-label="Component filters">
          {sel('lin-f-category', 'Category', filters.category, Object.keys(CATEGORY_LABELS), v => setFilters(f => ({...f, category: v})), CATEGORY_LABELS, 'All categories')}
          {sel('lin-f-state', 'Reference state', filters.referenceState, Object.keys(REFERENCE_STATE_LABELS), v => setFilters(f => ({...f, referenceState: v})), REFERENCE_STATE_LABELS, 'All states')}
          {sel('lin-f-prov', 'Provenance', filters.provenance, Object.keys(PROVENANCE_LABELS), v => setFilters(f => ({...f, provenance: v})), PROVENANCE_LABELS, 'All provenance')}
          {sel('lin-f-origin', 'Origin', filters.origin, Object.keys(ORIGIN_LABELS), v => setFilters(f => ({...f, origin: v})), ORIGIN_LABELS, 'All origins')}
          {inp('lin-f-q', 'Search name or key', filters.q, v => setFilters(f => ({...f, q: v})))}
        </div>
        {list.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {list.message}</div>}
        {list.data && <p className="pulse-fine" role="status">{list.data.matched} of {list.data.total} component(s){list.data.truncated ? ' — first 500 shown' : ''}.</p>}
        {comps.length === 0 && list.phase === 'ready' ? <p className="cc-empty">No components match these filters.</p> : <ScrollRegion label="Components"><table className="dm-table lin-table"><thead><tr><th>Component</th><th>Category</th><th>Source</th><th>Revision</th><th>Reference state</th><th>Provenance</th><th/></tr></thead>
          <tbody>{comps.map(c => <tr key={c.componentKey} className={c.componentKey === selectedKey ? 'lin-row-selected' : undefined}><td>{c.displayName}<small><code>{c.componentKey}</code></small></td><td>{categoryLabel(c.category)}</td><td>{subsystemLabel(c.sourceSubsystem)}<small>{ORIGIN_LABELS[c.origin]}</small></td>
            <td>{c.revision ?? '—'}</td><td><StateBadge state={c.referenceState}/></td><td>{PROVENANCE_LABELS[c.provenanceType]}{c.status === 'RETIRED_RECORDED' && <small>{STATUS_LABELS.RETIRED_RECORDED}</small>}</td>
            <td><button className="cc-btn text" onClick={() => openComponent(c.componentKey)} aria-label={`Open component ${c.displayName}`}>Details</button></td></tr>)}</tbody></table></ScrollRegion>}

        {selectedKey && <div className="lin-detail" aria-live="polite">
          {detail.phase === 'loading' && <p className="pulse-fine" role="status">Loading component…</p>}
          {detail.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {detail.message}</div>}
          {cd && <>
            <h5 id="lin-detail-title">{cd.component.displayName} <StateBadge state={cd.component.referenceState}/></h5>
            <dl className="agt-kv">
              <div><dt>Component key</dt><dd><code>{cd.component.componentKey}</code></dd></div>
              <div><dt>Category</dt><dd>{categoryLabel(cd.component.category)}</dd></div>
              <div><dt>Source</dt><dd>{subsystemLabel(cd.component.sourceSubsystem)} <small>{ORIGIN_LABELS[cd.component.origin]}</small></dd></div>
              <div><dt>Native record</dt><dd>{cd.component.nativeRecordId ? <code>{cd.component.nativeRecordId}</code> : '—'}{cd.component.revision !== null && <small>revision {cd.component.revision}</small>}</dd></div>
              <div><dt>Provenance</dt><dd>{PROVENANCE_LABELS[cd.component.provenanceType]}{cd.component.provenanceType !== 'INTERNAL_RECORD_REFERENCE' && <small>Declared — dependency evidence not verified</small>}</dd></div>
              {cd.component.digest && <div><dt>Recorded digest</dt><dd><code>{short(cd.component.digest)}</code> <small>as stored by the source record</small></dd></div>}
              {cd.record && <div><dt>Declared details</dt><dd>{cd.record.declaredVersion ? `version ${cd.record.declaredVersion}` : 'no version'}{cd.record.declaredProvider ? ` · provider ${cd.record.declaredProvider}` : ''}{cd.record.declaredOwner ? ` · owner ${cd.record.declaredOwner}` : ''}
                <small>r{cd.record.currentRevision} · {STATUS_LABELS[cd.record.status]} · recorded by an unverified actor</small></dd></div>}
            </dl>
            <div className="lin-two">
              <div><b>Upstream (depends on) — {cd.upstream.length}</b>{cd.upstream.length === 0 ? <p className="cc-empty">No recorded upstream relationships.</p> : <ul className="lin-rel-list">{cd.upstream.map(r => <li key={r.relationshipKey}>{relationshipLabel(r.type)} → {nameOf(r.targetKey)} <small>{provenanceText(r)}</small></li>)}</ul>}</div>
              <div><b>Downstream (used by) — {cd.downstream.length}</b>{cd.downstream.length === 0 ? <p className="cc-empty">No recorded downstream relationships.</p> : <ul className="lin-rel-list">{cd.downstream.map(r => <li key={r.relationshipKey}>{nameOf(r.sourceKey)} — {relationshipLabel(r.type)} <small>{provenanceText(r)}</small></li>)}</ul>}</div>
            </div>
            <p><b>Linked governance alerts:</b> {cd.linkedAlerts === null ? 'Alerts could not be read.' : cd.linkedAlerts.length === 0 ? 'None.' : cd.linkedAlerts.map(a => `${a.ruleId} (${a.severity}, ${a.conditionState})`).join(' · ')}</p>
            <div className="dm-actions">
              <button className="cc-btn subtle" onClick={() => { void runTraversal('lineage', {componentKey: cd.component.componentKey, direction: 'UPSTREAM'}); }}>View upstream lineage</button>
              <button className="cc-btn subtle" onClick={() => { void runTraversal('lineage', {componentKey: cd.component.componentKey, direction: 'DOWNSTREAM'}); }}>View downstream lineage</button>
              <button className="cc-btn subtle" onClick={() => { void runTraversal('impact', {componentKey: cd.component.componentKey}); }}>Impact analysis</button>
              {cd.record && !retired && !compEdit && <button className="cc-btn text" onClick={() => { const rec = cd.record!; setCompEdit({displayName: rec.displayName, description: rec.description ?? '', declaredVersion: rec.declaredVersion ?? '', componentStatus: rec.status, changeReason: ''}); keys.current.revise = null; }}>Record new revision…</button>}
            </div>
            {cd.record && compEdit && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void reviseComponent(cd); }} aria-label="Record a component revision">
              <div className="reg-grid">
                {inp('lin-ce-name', 'Display name', compEdit.displayName, v => setCompEdit(x => x && {...x, displayName: v}))}
                {inp('lin-ce-version', 'Declared version', compEdit.declaredVersion, v => setCompEdit(x => x && {...x, declaredVersion: v}))}
                {sel('lin-ce-status', 'Status', compEdit.componentStatus, ['ACTIVE', 'RETIRED_RECORDED'], v => setCompEdit(x => x && {...x, componentStatus: v}), STATUS_LABELS)}
              </div>
              {inp('lin-ce-desc', 'Description', compEdit.description, v => setCompEdit(x => x && {...x, description: v}))}
              {inp('lin-ce-reason', 'Change reason *', compEdit.changeReason, v => setCompEdit(x => x && {...x, changeReason: v}))}
              <div className="dm-actions"><button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'revise' ? 'Saving…' : 'Record revision'}</button><button type="button" className="cc-btn subtle" onClick={() => setCompEdit(null)}>Cancel</button></div>
            </form>}
            {res('revise')}
          </>}
        </div>}
      </section>

      <section className="chg-card lin-wide" aria-labelledby="lin-viewer-title">
        <h4 id="lin-viewer-title" tabIndex={-1}>Lineage viewer</h4>
        <form className="reg-grid lin-filters" noValidate onSubmit={e => { e.preventDefault(); void runTraversal('lineage'); }} aria-label="Lineage traversal">
          <label htmlFor="lin-t-root">Component<select id="lin-t-root" value={trav.componentKey} onChange={e => setTrav(t => ({...t, componentKey: e.target.value}))}><option value="">Select a component…</option>{compOptions(allComps)}</select></label>
          {sel('lin-t-dir', 'Direction', trav.direction, ['UPSTREAM', 'DOWNSTREAM'], v => setTrav(t => ({...t, direction: v as 'UPSTREAM' | 'DOWNSTREAM'})), {UPSTREAM: 'Upstream (what it depends on)', DOWNSTREAM: 'Downstream (what depends on it)'})}
          {sel('lin-t-depth', 'Maximum depth', String(trav.maxDepth), ['1', '2', '3', '4', '5', '6', '8', '10'], v => setTrav(t => ({...t, maxDepth: Number(v)})))}
          <label htmlFor="lin-t-snap">Inventory<select id="lin-t-snap" value={trav.snapshotId} onChange={e => setTrav(t => ({...t, snapshotId: e.target.value}))}><option value="">Current (live) inventory</option>{snapshots.map(s => <option key={s.snapshotId} value={s.snapshotId}>Snapshot v{s.snapshotVersion} — {s.label}</option>)}</select></label>
          <div className="dm-actions"><button type="submit" className="cc-btn subtle" disabled={!trav.componentKey}>Show lineage</button><button type="button" className="cc-btn subtle" disabled={!trav.componentKey} onClick={() => { void runTraversal('impact'); }}>Impact analysis</button></div>
        </form>
        {traversal?.phase === 'loading' && <p className="pulse-fine" role="status">Tracing lineage…</p>}
        {traversal?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {traversal.message}</div>}
        {tv && <>
          <p role="status">{tv.direction === 'UPSTREAM' ? 'Upstream' : 'Downstream'} of <b>{nameOf(tv.rootKey)}</b> · {tv.source === 'SNAPSHOT' ? 'recorded snapshot' : 'live inventory'} · {tv.counts.nodes - 1} component(s), {tv.counts.edges} relationship(s){tv.counts.cycles ? `, ${tv.counts.cycles} cycle(s) reported` : ''} · <Completeness completeness={tv.completeness} reasons={tv.incompleteReasons}/></p>
          <div className="dm-actions" role="group" aria-label="Lineage view"><button className={'cc-btn ' + (view === 'diagram' ? 'subtle' : 'text')} aria-pressed={view === 'diagram'} onClick={() => setView('diagram')}>Diagram</button><button className={'cc-btn ' + (view === 'table' ? 'subtle' : 'text')} aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button></div>
          {view === 'diagram' ? <ScrollRegion label="Lineage diagram"><div className="lin-columns" role="group" aria-label="Lineage diagram — columns by depth; the Table view lists the same relationships">{lineageColumns(tv).map(col => <div key={col.depth} className="lin-col"><b className="lin-col-head">{col.depth === 0 ? 'Selected' : `Depth ${col.depth}`}</b>
            {col.keys.map(k => { const n = tv.nodes.find(x => x.componentKey === k)!; const via = tv.edges.filter(e => (tv.direction === 'UPSTREAM' ? e.targetKey : e.sourceKey) === k);
              return <div key={k} className={'lin-node lin-node-' + stateTone(n.referenceState) + (n.basis === 'POTENTIAL_IMPACT_DECLARED_RELATIONSHIP' ? ' lin-node-declared' : '')}>
                <span className="lin-node-cat">{categoryLabel(n.category)}</span><span className="lin-node-name">{n.displayName}</span><StateBadge state={n.referenceState}/>
                {via.length > 0 && (labels => <small>{labels.slice(0, 3).join(' · ')}{labels.length > 3 ? ` +${labels.length - 3}` : ''}{via.length > labels.length ? ` (${via.length} relationships)` : ''}</small>)([...new Set(via.map(e => `${relationshipLabel(e.type)}${e.declaredOnly ? ' (declared)' : ''}`))])}</div>; })}</div>)}</div></ScrollRegion>
            : <ScrollRegion label="Lineage relationships"><table className="dm-table lin-table"><caption className="cc-sr">Lineage relationships</caption><thead><tr><th>From</th><th>Relationship</th><th>To</th><th>Provenance</th><th>Depth</th></tr></thead>
              <tbody>{tv.edges.map(e => <tr key={e.relationshipKey + e.fromDepth}><td>{keyCell(e.sourceKey)}</td><td>{relationshipLabel(e.type)}{e.mandatory && <small>mandatory</small>}</td><td>{keyCell(e.targetKey)}</td><td>{provenanceText(e)}</td><td>{e.fromDepth + 1}</td></tr>)}</tbody></table></ScrollRegion>}
          {tv.cycles.length > 0 && <p className="pulse-fine">Cycles (reported, not followed): {tv.cycles.map(c => c.cyclePath.map(nameOf).join(' → ')).join(' ; ')}</p>}
          <p className="pulse-fine">Unresolved references stay visible in the graph; they are never dropped. {DECLARED_NOTE}</p>
        </>}
      </section>

      <section className="chg-card lin-wide" aria-labelledby="lin-impact-title">
        <h4 id="lin-impact-title" tabIndex={-1}>Impact analysis</h4>
        <p className="pulse-fine">{IMPACT_NOTE}</p>
        {impact?.phase === 'loading' && <p className="pulse-fine" role="status">Analysing recorded dependents…</p>}
        {impact?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {impact.message}</div>}
        {!impact && <p className="cc-empty">Select a component and choose “Impact analysis”.</p>}
        {im && <>
          <p role="status"><b>{im.selected.displayName}</b> — {IMPACT_LABELS[im.statement]}: {im.statementText} · <Completeness completeness={im.completeness} reasons={im.incompleteReasons}/></p>
          {im.sourceNote && <p className="cc-info-strip pulse-warn">⚠ {im.sourceNote}</p>}
          <dl className="pulse-facts dm-facts lin-facts">
            <div><dt>Direct dependents</dt><dd>{im.directDependents.length}</dd></div><div><dt>Indirect dependents</dt><dd>{im.indirectDependents.length}</dd></div>
            <div><dt>Related AI systems</dt><dd>{im.relatedSystems.length ? im.relatedSystems.join(', ') : '—'}</dd></div><div><dt>Related evaluations / reviews</dt><dd>{im.relatedEvaluations.length}</dd></div>
            <div><dt>Unresolved paths</dt><dd>{im.unresolvedPaths.length}</dd></div><div><dt>Linked alerts</dt><dd>{im.linkedAlerts === null ? 'Could not be read' : im.linkedAlerts.length}</dd></div>
          </dl>
          {im.nodes.length > 1 && <ScrollRegion label="Recorded potential dependents"><table className="dm-table lin-table"><thead><tr><th>Dependent</th><th>Category</th><th>Depth</th><th>Basis</th><th>Reference state</th></tr></thead>
            <tbody>{[...im.directDependents, ...im.indirectDependents].map(n => <tr key={n.componentKey}><td>{n.displayName}<small><code>{n.componentKey}</code></small></td><td>{categoryLabel(n.category)}</td><td>{n.depth}</td><td>{n.basis ? IMPACT_LABELS[n.basis] : '—'}</td><td><StateBadge state={n.referenceState}/></td></tr>)}</tbody></table></ScrollRegion>}
          <p className="pulse-fine">{im.interpretation}</p>
        </>}
      </section>

      <div className="chg-sections dm-cards lin-cards">
        <section className="chg-card" aria-labelledby="lin-register-title">
          <h4 id="lin-register-title">Register a component</h4>
          {retired ? <p className="pulse-fine">Not available for a retired system.</p> : <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void registerComponent(); }} aria-label="Register a component">
            <div className="reg-grid">
              {sel('lin-c-kind', 'Reference kind *', compForm.referenceKind, ['EXTERNAL_DECLARED', 'INTERNAL_REFERENCE'], v => setCompForm(f => ({...f, referenceKind: v})), {EXTERNAL_DECLARED: 'External declared dependency', INTERNAL_REFERENCE: 'Reference to a PRASASTEK AI record'})}
              {sel('lin-c-category', 'Category *', compForm.category, REGISTERABLE, v => setCompForm(f => ({...f, category: v})), CATEGORY_LABELS)}
              {inp('lin-c-name', 'Display name *', compForm.displayName, v => setCompForm(f => ({...f, displayName: v})))}
              {compForm.referenceKind === 'INTERNAL_REFERENCE' && inp('lin-c-native', 'Record identifier *', compForm.nativeRecordId, v => setCompForm(f => ({...f, nativeRecordId: v})), 'e.g. LRC-…, ATL-…, EVD-… — checked against this system\'s records')}
              {inp('lin-c-version', 'Declared version', compForm.declaredVersion, v => setCompForm(f => ({...f, declaredVersion: v})))}
              {inp('lin-c-provider', 'Declared provider', compForm.declaredProvider, v => setCompForm(f => ({...f, declaredProvider: v})), 'Synthetic name — not verified')}
              {inp('lin-c-owner', 'Declared owner', compForm.declaredOwner, v => setCompForm(f => ({...f, declaredOwner: v})))}
              {sel('lin-c-prov', 'Provenance *', compForm.provenanceType, ['USER_DECLARED', 'IMPORTED_UNVERIFIED'], v => setCompForm(f => ({...f, provenanceType: v})), PROVENANCE_LABELS)}
            </div>
            {inp('lin-c-desc', 'Description *', compForm.description, v => setCompForm(f => ({...f, description: v})))}
            {inp('lin-c-provdesc', 'Provenance description *', compForm.provenanceDescription, v => setCompForm(f => ({...f, provenanceDescription: v})), 'Where this declaration comes from')}
            <button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'component' ? 'Saving…' : 'Register component'}</button>{res('component')}
          </form>}
        </section>
        <section className="chg-card" aria-labelledby="lin-declare-title">
          <h4 id="lin-declare-title">Declare a relationship</h4>
          {retired ? <p className="pulse-fine">Not available for a retired system.</p> : <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void declareRelationship(); }} aria-label="Declare a relationship">
            <div className="reg-grid">
              {sel('lin-r-type', 'Relationship type *', relForm.relationshipType, DECLARABLE_TYPES, v => setRelForm(f => ({...f, relationshipType: v})), RELATIONSHIP_LABELS)}
              <label htmlFor="lin-r-source">Source (depends on the target) *<select id="lin-r-source" value={relForm.sourceKey} onChange={e => setRelForm(f => ({...f, sourceKey: e.target.value}))}><option value="">Select…</option>{compOptions(allComps.filter(c => c.origin !== 'REFERENCED_PLACEHOLDER'))}</select></label>
              <label htmlFor="lin-r-target">Target *<select id="lin-r-target" value={byKey.has(relForm.targetKey) || !relForm.targetKey ? relForm.targetKey : '__other'} onChange={e => setRelForm(f => ({...f, targetKey: e.target.value === '__other' ? 'AI_SYSTEM:' : e.target.value}))}>
                <option value="">Select…</option>{compOptions(allComps.filter(c => c.origin !== 'REFERENCED_PLACEHOLDER'))}<option value="__other">Another AI system (AI_SYSTEM:AIS-…)</option></select></label>
              {!byKey.has(relForm.targetKey) && relForm.targetKey !== '' && inp('lin-r-target-key', 'Target component key *', relForm.targetKey, v => setRelForm(f => ({...f, targetKey: v})), 'Cross-system DEPENDS_ON only')}
              {sel('lin-r-prov', 'Provenance *', relForm.provenanceType, ['USER_DECLARED', 'IMPORTED_UNVERIFIED'], v => setRelForm(f => ({...f, provenanceType: v})), PROVENANCE_LABELS)}
              <label htmlFor="lin-r-evidence">Supporting evidence<select id="lin-r-evidence" value={relForm.evidenceId} onChange={e => setRelForm(f => ({...f, evidenceId: e.target.value}))}><option value="">None</option>{evidenceComps.map(c => <option key={c.componentKey} value={c.nativeRecordId!}>{c.displayName} ({c.nativeRecordId})</option>)}</select></label>
              <label htmlFor="lin-r-mandatory" className="lin-check"><input id="lin-r-mandatory" type="checkbox" checked={relForm.mandatory} onChange={e => setRelForm(f => ({...f, mandatory: e.target.checked}))}/> Mandatory dependency <span className="reg-hint">Monitored by GMR-LIN-001 / 002</span></label>
            </div>
            {inp('lin-r-provdesc', 'Provenance description *', relForm.provenanceDescription, v => setRelForm(f => ({...f, provenanceDescription: v})))}
            <p className="pulse-fine">{DECLARED_NOTE}</p>
            <button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'relationship' ? 'Saving…' : 'Declare relationship'}</button>{res('relationship')}
          </form>}
        </section>
      </div>

      <section className="chg-card lin-wide" aria-labelledby="lin-declared-title">
        <h4 id="lin-declared-title">Declared relationships ({declared.length})</h4>
        {rels.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {rels.message}</div>}
        {declared.length === 0 ? <p className="cc-empty">No relationships declared. Discovered relationships appear in the lineage viewer.</p> : <ScrollRegion label="Declared relationships"><table className="dm-table lin-table"><thead><tr><th>Relationship</th><th>Source</th><th>Target</th><th>Mandatory · evidence</th><th>Status</th><th/></tr></thead>
          <tbody>{declared.map(r => { const t = byKey.get(r.targetKey); return <tr key={r.relationshipId} id={'lin-declared-' + r.relationshipId} className={focusRecordId === r.relationshipId ? 'lin-row-selected' : undefined}>
            <td>{relationshipLabel(r.relationshipType)}<small><code>{r.relationshipId}</code> · r{r.currentRevision} · {PROVENANCE_LABELS[r.provenanceType]}</small></td><td>{keyCell(r.sourceKey)}</td>
            <td>{keyCell(r.targetKey)}{t && <StateBadge state={t.referenceState}/>}</td><td>{r.mandatory ? 'Mandatory' : 'Optional'}<small>{r.evidenceId ? `${r.evidenceId} (link not verified)` : 'No evidence linked'}</small></td>
            <td>{STATUS_LABELS[r.status]}{r.contradictions.length > 0 && <small>{r.contradictions.length} recorded contradiction(s)</small>}</td>
            <td>{!retired && r.status === 'ACTIVE' && <button className="cc-btn text" onClick={() => { setRelEdit({rel: r, mandatory: r.mandatory, evidenceId: r.evidenceId ?? '', provenanceDescription: r.provenanceDescription, relationshipStatus: r.status, changeReason: ''}); keys.current.relRevise = null; }} aria-label={`Revise relationship ${r.relationshipId}`}>Revise / retire…</button>}</td></tr>; })}</tbody></table></ScrollRegion>}
        {relEdit && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void reviseRelationship(); }} aria-label={`Revise relationship ${relEdit.rel.relationshipId}`}>
          <p><b>Revise {relEdit.rel.relationshipId}</b> (r{relEdit.rel.currentRevision})</p>
          <div className="reg-grid">
            <label htmlFor="lin-re-mandatory" className="lin-check"><input id="lin-re-mandatory" type="checkbox" checked={relEdit.mandatory} onChange={e => setRelEdit(x => x && {...x, mandatory: e.target.checked})}/> Mandatory</label>
            <label htmlFor="lin-re-evidence">Supporting evidence<select id="lin-re-evidence" value={relEdit.evidenceId} onChange={e => setRelEdit(x => x && {...x, evidenceId: e.target.value})}><option value="">None</option>{evidenceComps.map(c => <option key={c.componentKey} value={c.nativeRecordId!}>{c.displayName} ({c.nativeRecordId})</option>)}</select></label>
            {sel('lin-re-status', 'Status', relEdit.relationshipStatus, ['ACTIVE', 'RETIRED_RECORDED'], v => setRelEdit(x => x && {...x, relationshipStatus: v}), STATUS_LABELS)}
          </div>
          {inp('lin-re-provdesc', 'Provenance description', relEdit.provenanceDescription, v => setRelEdit(x => x && {...x, provenanceDescription: v}))}
          {inp('lin-re-reason', 'Change reason *', relEdit.changeReason, v => setRelEdit(x => x && {...x, changeReason: v}))}
          <div className="dm-actions"><button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'relRevise' ? 'Saving…' : 'Record revision'}</button><button type="button" className="cc-btn subtle" onClick={() => setRelEdit(null)}>Cancel</button></div>
        </form>}
        {res('relRevise')}
      </section>

      <section className="chg-card lin-wide" aria-labelledby="lin-bom-title">
        <h4 id="lin-bom-title" tabIndex={-1}>AI-BOM snapshots ({snapshots.length})</h4>
        <p className="pulse-fine">{BOM_NOTE}</p>
        {!retired && <form className="llm-inline-form" noValidate onSubmit={e => { e.preventDefault(); void generateSnapshot(); }} aria-label="Generate an AI-BOM snapshot">
          <div className="reg-grid">{inp('lin-s-label', 'Snapshot label *', snapForm.label, v => setSnapForm(f => ({...f, label: v})))}{inp('lin-s-purpose', 'Purpose', snapForm.purpose, v => setSnapForm(f => ({...f, purpose: v})))}</div>
          <button type="submit" className="cc-btn subtle" disabled={busy !== null}>{busy === 'snapshot' ? 'Generating…' : 'Generate AI-BOM snapshot'}</button>{res('snapshot')}
        </form>}
        {snaps.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {snaps.message}</div>}
        {snapshots.length === 0 ? <p className="cc-empty">No AI-BOM snapshots recorded.</p> : <ScrollRegion label="AI-BOM snapshot history"><table className="dm-table lin-table"><thead><tr><th>Version</th><th>Label</th><th>Generated</th><th>Contents</th><th>Completeness</th><th>Content SHA-256</th><th/></tr></thead>
          <tbody>{snapshots.map(s => <tr key={s.snapshotId} className={s.snapshotId === snapId ? 'lin-row-selected' : undefined}><td>v{s.snapshotVersion}</td><td>{s.label}<small><code>{s.snapshotId}</code></small></td><td>{stamp(s.generatedAt)}</td><td>{s.componentCount} components · {s.relationshipCount} relationships</td>
            <td><Completeness completeness={s.completeness} reasons={s.incompleteReasons}/></td><td><code>{short(s.contentSha256)}</code></td><td><button className="cc-btn text" onClick={() => openSnapshot(s.snapshotId)} aria-label={`Open snapshot v${s.snapshotVersion}`}>Open</button></td></tr>)}</tbody></table></ScrollRegion>}
        {snapDetail?.phase === 'loading' && <p className="pulse-fine" role="status">Verifying snapshot…</p>}
        {snapDetail?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {snapDetail.message}</div>}
        {sd && <div className="lin-detail">
          <h5>Snapshot v{sd.snapshot.snapshotVersion} — {sd.snapshot.label}</h5>
          <p>{sd.snapshot.integrity === 'VERIFIED' ? <span className="lin-state lin-state-ok">● Content SHA-256 re-verified</span> : <span className="lin-state lin-state-bad">▲ Digest mismatch — content withheld</span>} <small>method {sd.snapshot.methodVersion} · schema {sd.snapshot.schemaVersion} · recorded by an unverified actor</small></p>
          {sd.sections && <>
            <details className="llm-details" open><summary>A. System context</summary><dl className="agt-kv">{Object.entries(sd.sections.A_systemContext).filter(([, v]) => typeof v !== 'object' || v === null).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{String(v ?? '—')}</dd></div>)}</dl></details>
            <details className="llm-details"><summary>B. AI components ({sd.sections.B_aiComponents.length})</summary><ScrollRegion label="AI components"><table className="dm-table lin-table"><thead><tr><th>Component</th><th>Category</th><th>Revision</th><th>Reference state</th><th>Provenance</th></tr></thead>
              <tbody>{sd.sections.B_aiComponents.map(c => <tr key={c.componentKey}><td>{c.displayName}<small><code>{c.componentKey}</code></small></td><td>{categoryLabel(c.category)}</td><td>{c.revision ?? '—'}</td><td><StateBadge state={c.referenceState}/></td><td>{PROVENANCE_LABELS[c.provenanceType]}</td></tr>)}</tbody></table></ScrollRegion></details>
            <details className="llm-details"><summary>C. Dependency relationships ({sd.sections.C_dependencyRelationships.length})</summary><ScrollRegion label="Dependency relationships"><table className="dm-table lin-table"><thead><tr><th>Source</th><th>Relationship</th><th>Target</th><th>Provenance</th></tr></thead>
              <tbody>{sd.sections.C_dependencyRelationships.map(r => <tr key={r.relationshipKey}><td><code>{r.sourceKey}</code></td><td>{relationshipLabel(r.type)}</td><td><code>{r.targetKey}</code></td><td>{provenanceText(r)}</td></tr>)}</tbody></table></ScrollRegion></details>
            <details className="llm-details"><summary>D. Governance references ({sd.sections.D_governanceReferences.length})</summary><ul className="lin-rel-list">{sd.sections.D_governanceReferences.map(c => <li key={c.componentKey}>{categoryLabel(c.category)} — {c.displayName} <StateBadge state={c.referenceState}/></li>)}</ul></details>
            <details className="llm-details"><summary>E. Traceability status</summary><dl className="agt-kv">
              <div><dt>Completeness</dt><dd><Completeness completeness={sd.sections.E_traceabilityStatus.completeness} reasons={sd.sections.E_traceabilityStatus.incompleteReasons}/></dd></div>
              <div><dt>Resolved internal references</dt><dd>{sd.sections.E_traceabilityStatus.resolvedInternalReferences}</dd></div>
              <div><dt>Declared external dependencies</dt><dd>{sd.sections.E_traceabilityStatus.declaredExternalDependencies.length}</dd></div>
              <div><dt>Unresolved references</dt><dd>{sd.sections.E_traceabilityStatus.unresolvedReferences.length ? sd.sections.E_traceabilityStatus.unresolvedReferences.map(u => <small key={u.componentKey}><code>{u.componentKey}</code> — {stateLabel(u.referenceState)}</small>) : 'None'}</dd></div>
              <div><dt>Missing mandatory references</dt><dd>{sd.sections.E_traceabilityStatus.missingMandatoryReferences.length || 'None'}</dd></div>
              <div><dt>Unavailable sources</dt><dd>{sd.sections.E_traceabilityStatus.unavailableSources.length ? sd.sections.E_traceabilityStatus.unavailableSources.map(s => subsystemLabel(s.subsystem)).join(', ') : 'None'}</dd></div>
            </dl></details>
            <details className="llm-details"><summary>F. Limitations</summary><ul>{sd.sections.F_limitations.map(l => <li key={l}>{l}</li>)}</ul></details>
            <div className="dm-actions"><button className="cc-btn subtle" disabled={busy !== null} onClick={() => { void exportSnapshot(sd.snapshot.snapshotId, 'json'); }}>Export JSON</button><button className="cc-btn subtle" disabled={busy !== null} onClick={() => { void exportSnapshot(sd.snapshot.snapshotId, 'csv'); }}>Export CSV</button>
              <button className="cc-btn text" onClick={() => { void runTraversal('impact', {snapshotId: sd.snapshot.snapshotId, componentKey: trav.componentKey || `AI_SYSTEM:${systemId}`}); }}>Impact analysis on this snapshot</button></div>
            {res('export')}
          </>}
        </div>}

        {snapshots.length >= 2 && <form className="reg-grid lin-filters" noValidate onSubmit={e => { e.preventDefault(); void runCompare(); }} aria-label="Compare AI-BOM snapshots">
          {sel('lin-cmp-base', 'Base snapshot', cmp.base, snapshots.map(s => s.snapshotId), v => setCmp(c => ({...c, base: v})), Object.fromEntries(snapshots.map(s => [s.snapshotId, `v${s.snapshotVersion} — ${s.label}`])), 'Select…')}
          {sel('lin-cmp-target', 'Target snapshot', cmp.target, snapshots.map(s => s.snapshotId), v => setCmp(c => ({...c, target: v})), Object.fromEntries(snapshots.map(s => [s.snapshotId, `v${s.snapshotVersion} — ${s.label}`])), 'Select…')}
          <div className="dm-actions"><button type="submit" className="cc-btn subtle" disabled={!cmp.base || !cmp.target || cmp.base === cmp.target}>Compare snapshots</button></div>
        </form>}
        {comparison?.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {comparison.message}</div>}
        {cmpData && <div className="lin-detail" aria-label="Snapshot comparison">
          <h5>v{cmpData.base.snapshotVersion} → v{cmpData.target.snapshotVersion}</h5>
          <dl className="pulse-facts dm-facts lin-facts">{Object.entries(cmpData.comparison.summary).map(([k, v]) => <div key={k}><dt>{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</dt><dd>{v}</dd></div>)}</dl>
          {cmpData.comparison.components.added.length > 0 && <p><b>Added:</b> {cmpData.comparison.components.added.map(c => String(c.displayName ?? c.componentKey)).join(', ')}</p>}
          {cmpData.comparison.components.removed.length > 0 && <p><b>Removed:</b> {cmpData.comparison.components.removed.map(c => String(c.displayName ?? c.componentKey)).join(', ')}</p>}
          {cmpData.comparison.components.changedRevision.length > 0 && <p><b>Revision changed:</b> {cmpData.comparison.components.changedRevision.map(c => `${String(c.displayName)} (${c.baseRevision ?? '—'} → ${c.targetRevision ?? '—'})`).join(', ')}</p>}
          {cmpData.comparison.referenceStates.newlyUnresolved.length > 0 && <p><b>Newly unresolved:</b> {cmpData.comparison.referenceStates.newlyUnresolved.map(c => c.componentKey).join(', ')}</p>}
          {cmpData.comparison.components.notComparable.length > 0 && <p className="cc-info-strip pulse-warn">⚠ Not comparable (source unavailable): {cmpData.comparison.components.notComparable.map(c => c.componentKey).join(', ')}</p>}
          <p className="pulse-fine">{cmpData.comparison.interpretation}</p>
        </div>}
      </section>

      <section className="chg-card lin-wide" aria-labelledby="lin-monitor-title">
        <h4 id="lin-monitor-title">Lineage monitoring findings</h4>
        {!monitor ? <p className="cc-empty">Monitoring status unavailable.</p> : !monitor.available ? <p className="cc-info-strip pulse-warn">⚠ {monitor.note}</p> : monitor.conditions.length === 0 && !(monitor.snapshot && monitor.snapshot.diffCount > 0) ? <p className="cc-empty">No GMR-LIN conditions are present.</p> :
          <ul className="lin-rel-list">{monitor.conditions.map(c => <li key={c.relationshipId}>{c.lin001 && <b>{RULE_TEXT['GMR-LIN-001']}</b>}{c.lin001 && c.lin002 && ' · '}{c.lin002 && <b>{RULE_TEXT['GMR-LIN-002']}</b>}: {nameOf(c.sourceKey)} → {c.targetName ?? shortKey(c.targetKey)} <small><code>{c.relationshipId}</code> · target {stateLabel(c.targetState)}{c.suspended ? ' · no longer mandatory / active — alert kept until the condition clears' : ''}</small></li>)}
            {monitor.snapshot && monitor.snapshot.diffCount > 0 && <li><b>{RULE_TEXT['GMR-LIN-003']}</b>: {monitor.snapshot.diffCount} difference(s) <small><code>{monitor.snapshot.snapshotId}</code></small></li>}</ul>}
        <p className="pulse-fine">Alerts are raised and cleared by the Governance Monitoring engine. An alert clears only when its condition was evaluated and is absent.</p>
      </section>
    </>}
  </section>;
}
