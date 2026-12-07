import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {apiRequest} from './apiClient.mjs';
import {
  allowedNextStages, CHANGE_TYPE_LABELS, changeValueLabel, classifyChangeHistoryOutcome, lifecycleLabel, NOT_ASSESSED, NOT_REVIEWED,
  REGISTERED_SOURCE_LABEL, registrySystemPath, systemTypeLabel,
} from './registrationClient.mjs';
import type {ChangeHistoryResponse, ChangeOutcome, ChangeType, RegisteredSystem} from './registrationClient.d.mts';
import SystemChangeEditor from './SystemChangeEditor';
import RegisteredSystemAssessment, {type AssessmentStatusState} from './RegisteredSystemAssessment';
import {decisionLabel} from './assessmentHistoryClient.mjs';
import {LATEST_RECORDED} from './registeredAssessmentClient.mjs';
import ScrollRegion from './ScrollRegion';
import RegisteredSystemControls from './RegisteredSystemControls';
import RegisteredSystemEvidence from './RegisteredSystemEvidence';
import {evidenceByMapping} from './evidenceClient.mjs';
import type {EvidenceRecord} from './evidenceClient.d.mts';
import RegisteredSystemReviews from './RegisteredSystemReviews';
import {statusLabel as reviewStatusLabel, ACTIVE_STATUSES as ACTIVE_REVIEW_STATUSES} from './governanceReviewClient.mjs';
import type {ReviewListItem} from './governanceReviewClient.d.mts';
import RegisteredSystemAlerts from './RegisteredSystemAlerts';
import type {AlertSection} from './governanceAlertClient.d.mts';
import RegisteredSystemDrift from './RegisteredSystemDrift';
import RegisteredSystemPerformance from './RegisteredSystemPerformance';
import RegisteredSystemLlmRag from './RegisteredSystemLlmRag';
import RegisteredSystemAgentRuntime from './RegisteredSystemAgentRuntime';
import RegisteredSystemAiLineage from './RegisteredSystemAiLineage';
import RegisteredSystemThirdPartyRisk from './RegisteredSystemThirdPartyRisk';
import RegisteredSystemRegulatoryCrosswalks from './RegisteredSystemRegulatoryCrosswalks';
import RegisteredSystemIncidents from './RegisteredSystemIncidents';

// QUICKWIN-10 — detail view of a locally registered AI system. Shows exactly what was entered plus
// server-generated id/time. Risk, authorization and evidence are shown as absent (Not Assessed /
// Not Reviewed / none linked): nothing is inferred or fabricated. All values are rendered as React
// text nodes (never as HTML).
// QUICKWIN-11 — adds Ownership and Lifecycle sections with Edit Ownership / Change Lifecycle Stage
// actions and a bounded, newest-first Change History. Current values and the revision used for the
// optimistic-concurrency check come from one server read (GET …/history). A change never alters
// risk, authorization or evidence.
// QUICKWIN-12 — adds the Risk assessment section (Assess AI System / Reassess, latest recorded
// assessment, persisted history). The "Risk assessment" fact is derived only from stored records:
// Not Assessed when none exists, Latest Recorded Assessment with its decision otherwise. A decision
// is never shown as a risk tier or approval; authorization stays Not Reviewed.
// QUICKWIN-14 — adds the Evidence management section (submit a real file, register, details, download,
// integrity check, administrative lifecycle). The "Evidence records" fact counts stored submissions
// only; submitted evidence is never shown as verified, and it changes no mapping, risk or authorization.
// QUICKWIN-15 — adds the Governance review section (create, submit, review, findings, non-authorizing
// outcome, context-change detection, history). Governance authorization stays Not Reviewed: a review
// is never formal approval.
// QUICKWIN-16 — adds a concise Governance alerts summary (server-evaluated, read-only) and, when opened
// from a Monitoring alert, moves focus to the section that holds the alert's source record.

// QUICKWIN-17 — adds the Model & Data Drift Monitoring section (configuration, recorded baseline, windows,
// server-calculated results, drilldown, history). A drift alert opened from Monitoring focuses its evaluation.
// QUICKWIN-18 — adds the Model Performance & Fairness section (configuration, recorded performance reference,
// labelled evaluation windows, confusion matrix, subgroup disparities, drilldown, history). A performance or fairness
// alert opened from Monitoring focuses its evaluation.
// QUICKWIN-19 — adds the LLM & RAG Governance section (configuration, prompt revisions, knowledge sources and snapshots,
// evaluation suites, recorded-execution evaluation, dashboard, drilldown, history). An LLM / RAG alert opened from
// Monitoring focuses its evaluation.
// QUICKWIN-25: operating-model alerts are enterprise records opened in the Operating Model workspace (App routes them there);
// the system detail only falls back to its own heading for that section.
// QUICKWIN-21 — adds the AI Lineage & AI-BOM section (read-only discovery of QW10–QW20 records, declared components and
// relationships, lineage viewer, impact analysis, immutable AI-BOM snapshots, comparison and JSON / CSV export). A GMR-LIN
// alert opened from Monitoring focuses its declared relationship or snapshot.
const SECTION_HEADINGS: Record<AlertSection, string> = {assessment: 'ra-title', controls: 'gc-section-title', evidence: 'ev-section-title', reviews: 'gr-section-title', system: 'reg-detail-title', drift: 'dm-section-title', performance: 'pf-section-title', llmRag: 'llm-section-title', agentRuntime: 'agt-section-title', aiLineage: 'lin-section-title', thirdPartyRisk: 'tpr-section-title', regulatoryCrosswalk: 'rcw-section-title', incidents: 'inc-section-title', operatingModel: 'reg-detail-title'};

const stamp = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString('en-CA', {year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
};

interface Props {
  requestedId: string;
  record: RegisteredSystem | null;
  onBack: () => void;
  badge: (value: string) => ReactNode;
  /** QUICKWIN-11: the server returned newer values for this system (after a save or a reload). */
  onUpdated?: (record: RegisteredSystem) => void;
  /** QUICKWIN-11: reload the registry list (e.g. after a concurrency conflict). */
  onReload?: () => void;
  /** QUICKWIN-12: an assessment was recorded (lets the registry list refresh its stored status). */
  onAssessed?: () => void;
  /** QUICKWIN-12: label of the back action (e.g. when opened from Monitoring). */
  backLabel?: string;
  /** QUICKWIN-16: section holding the source record of the alert this view was opened from. */
  focusSection?: AlertSection | null;
  /** QUICKWIN-17 / 18: record (drift or performance evaluation id) of the alert this view was opened from. */
  focusRecordId?: string | null;
  /** QUICKWIN-16: open Governance Monitoring filtered to this system's alerts. */
  onOpenMonitoring?: (systemId: string) => void;
}
type HistoryState = {phase: 'loading' | 'ready' | 'error'; data: ChangeHistoryResponse | null; message: string};

export default function RegisteredSystemDetail({requestedId, record, onBack, badge, onUpdated, onReload, onAssessed, backLabel = '← Back to AI Registry', focusSection = null, focusRecordId = null, onOpenMonitoring}: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<string | null>(null);
  const historyRequest = useRef(0);
  const updatedRef = useRef(onUpdated);
  const [history, setHistory] = useState<HistoryState>({phase: 'loading', data: null, message: ''});
  const [editing, setEditing] = useState<ChangeType | null>(null);
  const [confirmation, setConfirmation] = useState<{text: string; n: number} | null>(null);
  const [assessment, setAssessment] = useState<AssessmentStatusState>({phase: 'loading', latest: null});
  const [evidence, setEvidence] = useState<EvidenceRecord[] | null | undefined>(undefined);
  const [reviews, setReviews] = useState<ReviewListItem[] | null | undefined>(undefined);
  const [driftRuns, setDriftRuns] = useState(0);
  const systemId = record?.id ?? null;

  // Move focus to each new confirmation once it is rendered (after the editor has unmounted).
  useEffect(() => { if (confirmation) confirmRef.current?.focus(); }, [confirmation]);

  useEffect(() => { updatedRef.current = onUpdated; }, [onUpdated]);
  useEffect(() => { headingRef.current?.focus(); }, [record?.id]);
  // QUICKWIN-16: once the source section has rendered, scroll to it and move focus to its heading.
  useEffect(() => {
    if (!focusSection || !record?.id) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      const el = document.getElementById(SECTION_HEADINGS[focusSection]);
      if (el) { el.scrollIntoView?.({block: 'start'}); el.focus(); return; }
      if (++tries < 40) timer = setTimeout(attempt, 50);
    };
    timer = setTimeout(attempt, 0);
    return () => clearTimeout(timer);
  }, [focusSection, record?.id]);

  const loadHistory = useCallback(() => {
    if (!systemId) return Promise.resolve();
    const n = ++historyRequest.current;
    return apiRequest<unknown>(registrySystemPath(systemId, 'history')).then(outcome => {
      if (n !== historyRequest.current) return;
      const r = classifyChangeHistoryOutcome(outcome, systemId);
      if (r.ok) {
        setHistory({phase: 'ready', data: r.result, message: ''});
        updatedRef.current?.(r.result.record);
      } else setHistory(h => ({phase: 'error', data: h.data, message: r.message}));
    });
  }, [systemId]);

  useEffect(() => { if (systemId) loadHistory(); }, [systemId, loadHistory]);

  // Restore focus to the action that opened an editor once it closes (Cancel).
  useEffect(() => {
    if (editing === null && returnFocus.current) { document.getElementById(returnFocus.current)?.focus(); returnFocus.current = null; }
  }, [editing]);

  if (!record) return <div className="reg-detail">
    <button className="cc-btn subtle pulse-back" onClick={onBack}>{backLabel}</button>
    <div className="pulse-state" role="alert"><strong>System not found</strong><p>AI system {requestedId} is not present in the locally registered systems returned by the API.</p></div>
  </div>;

  // Values shown in the change sections come from the same server read as the revision.
  const current = history.data && history.data.record.id === record.id ? history.data.record : record;
  const revision = history.data?.revision ?? null;
  const ready = history.phase === 'ready' && revision !== null;
  const retired = current.lifecycleStage === 'RETIRED';
  const canChangeStage = allowedNextStages(current.lifecycleStage).length > 0;

  function open(kind: ChangeType, buttonId: string) {
    returnFocus.current = buttonId;
    setConfirmation(null);
    setEditing(kind);
  }
  function saved(result: Extract<ChangeOutcome, {ok: true}>) {
    returnFocus.current = null;
    const c = result.change;
    const text = `${result.replayed ? 'Change already saved' : 'Change saved'}: ${CHANGE_TYPE_LABELS[c.changeType]} changed from ${changeValueLabel(c, c.previousValue)} to ${changeValueLabel(c, c.newValue)}.`;
    setEditing(null);
    setConfirmation(c => ({text, n: (c?.n ?? 0) + 1}));
    if (history.data) setHistory({phase: 'ready', data: {...history.data, record: result.record, revision: result.revision}, message: ''});
    updatedRef.current?.(result.record);
    void loadHistory();
  }
  function stale() { void loadHistory(); onReload?.(); }
  // QUICKWIN-13: return path from a control mapping to the recorded risk assessment in this view.
  function openAssessment() { const el = document.getElementById('ra-title'); el?.scrollIntoView?.({block: 'start'}); el?.focus(); }

  const submittedEvidence = evidence ? evidence.filter(e => e.status === 'SUBMITTED').length : 0;
  const evidenceFact = evidence === undefined ? <span>Loading…</span>
    : evidence === null ? <span>Unavailable <small>(evidence records could not be loaded)</small></span>
    : evidence.length === 0 ? <span>None submitted</span>
    : <span>{evidence.length} recorded · {submittedEvidence} submitted <small>(not validated or approved)</small></span>;
  const activeReview = reviews ? reviews.find(r => ACTIVE_REVIEW_STATUSES.includes(r.status)) ?? null : null;
  const reviewFact = reviews === undefined ? <span>Loading…</span>
    : reviews === null ? <span>Unavailable <small>(governance reviews could not be loaded)</small></span>
    : reviews.length === 0 ? <span>No reviews recorded</span>
    : <span>{activeReview ? `Open review: ${reviewStatusLabel(activeReview.status)}${activeReview.contextStatus === 'CHANGED' ? ' · context changed' : ''}` : `${reviews.length} concluded`} <small>(not formal approval)</small></span>;
  // Reload the review context comparison whenever stored state seen here changes.
  const reviewContextKey = [assessment.phase === 'ready' ? assessment.latest?.eventId ?? 'none' : 'pending', revision ?? 0, current.owner, current.lifecycleStage,
    (evidence ?? []).map(e => `${e.evidenceId}:${e.revision}:${e.latestIntegrityCheck?.result ?? '-'}`).join(',')].join('|');
  const pending = !ready && <p className="pulse-fine">{history.phase === 'error' ? 'Changes are unavailable until the current details and change history load.' : 'Loading current details…'}</p>;

  const riskFact = assessment.phase === 'ready'
    ? assessment.latest
      ? <>{badge(assessment.latest.decision)} <small>{LATEST_RECORDED} · {decisionLabel(assessment.latest.decision)} · policy {assessment.latest.policyVersion} (assessment decision, not a risk tier)</small></>
      : badge(NOT_ASSESSED)
    : assessment.phase === 'error' ? <span>Status unavailable <small>(recorded assessments could not be loaded)</small></span> : <span>Loading…</span>;

  return <div className="reg-detail">
    <button className="cc-btn subtle pulse-back" onClick={onBack}>{backLabel}</button>
    <section className="cc-panel pulse-detail" aria-labelledby="reg-detail-title">
      <div className="cc-panel-head"><div><span className="cc-eyebrow">{record.id} · {systemTypeLabel(current.systemType)}</span><h2 id="reg-detail-title" ref={headingRef} tabIndex={-1}>{current.name}</h2><p className="reg-prewrap">{current.purpose}</p></div><span className="pulse-tag reg-source-tag">{REGISTERED_SOURCE_LABEL}</span></div>
      {confirmation && <div ref={confirmRef} tabIndex={-1} className="cc-info-strip cc-risk-confirm reg-saved chg-confirm" role="status">✓ {confirmation.text} Risk assessment and authorization are unchanged.</div>}
      <dl className="pulse-facts">
        <div><dt>System ID</dt><dd><code>{record.id}</code> <small>(generated by the server)</small></dd></div>
        <div><dt>AI system type</dt><dd>{systemTypeLabel(current.systemType)}</dd></div>
        <div><dt>Business domain</dt><dd>{current.domain}</dd></div>
        <div><dt>Registered</dt><dd>{stamp(current.registeredAt)} <small>(server time)</small></dd></div>
        <div><dt>Risk assessment</dt><dd>{riskFact}</dd></div>
        <div><dt>Governance authorization</dt><dd>{badge(NOT_REVIEWED)}</dd></div>
        <div><dt>Evidence records</dt><dd>{evidenceFact}</dd></div>
        <div><dt>Governance review</dt><dd>{reviewFact}</dd></div>
        <div><dt>Registered by</dt><dd>Not recorded <small>(this demonstration has no verified identity)</small></dd></div>
      </dl>
      <div className="chg-sections">
        <section className="chg-card" aria-labelledby="chg-owner-title">
          <h3 id="chg-owner-title">Ownership</h3>
          <dl className="chg-current"><dt>Business owner / responsible team</dt><dd>{current.owner}</dd></dl>
          <p className="pulse-fine">Entered as text. It is not a verified user identity and no ownership acceptance is recorded.</p>
          {editing === 'OWNERSHIP' && revision !== null
            ? <SystemChangeEditor kind="OWNERSHIP" record={current} revision={revision} onCancel={() => setEditing(null)} onSaved={saved} onStale={stale}/>
            : <>{pending}<button id="chg-edit-owner" className="cc-btn primary" disabled={!ready || editing !== null} onClick={() => open('OWNERSHIP', 'chg-edit-owner')}>Edit Ownership</button></>}
        </section>
        <section className="chg-card" aria-labelledby="chg-stage-title">
          <h3 id="chg-stage-title">Lifecycle</h3>
          <dl className="chg-current"><dt>Lifecycle stage</dt><dd>{lifecycleLabel(current.lifecycleStage)}</dd></dl>
          <p className="pulse-fine">{retired
            ? 'Retired is the final stage in this demonstration. The system stays in the registry with its change history and cannot be reactivated.'
            : 'A lifecycle stage is a classification. Moving a system to Production does not grant governance authorization, assess risk or verify evidence.'}</p>
          {editing === 'LIFECYCLE' && revision !== null
            ? <SystemChangeEditor kind="LIFECYCLE" record={current} revision={revision} onCancel={() => setEditing(null)} onSaved={saved} onStale={stale}/>
            : canChangeStage && <>{pending}<button id="chg-edit-stage" className="cc-btn primary" disabled={!ready || editing !== null} onClick={() => open('LIFECYCLE', 'chg-edit-stage')}>Change Lifecycle Stage</button></>}
        </section>
      </div>
      <section className="chg-history" aria-labelledby="chg-history-title">
        <h3 id="chg-history-title">Change history</h3>
        <p className="pulse-fine">Ownership and lifecycle changes recorded in the local SQLite registry, newest first. Times are server time. This is a local record, not a tamper-proof or audit-certified log, and no authenticated actor is recorded.</p>
        {history.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {history.message} <button className="cc-btn text" onClick={() => { void loadHistory(); }}>Retry</button></div>}
        {history.phase === 'loading' && !history.data && <p className="pulse-fine" role="status">Loading change history…</p>}
        {history.data && (history.data.records.length === 0
          ? <p className="cc-empty chg-empty">No ownership or lifecycle changes have been recorded for this system yet.</p>
          : <ScrollRegion label="Change history table"><table className="cc-table chg-table">
            <caption className="cc-sr">Change history for {current.name}, newest first</caption>
            <thead><tr><th scope="col">DATE / TIME</th><th scope="col">CHANGE</th><th scope="col">PREVIOUS VALUE</th><th scope="col">NEW VALUE</th><th scope="col">REASON</th></tr></thead>
            <tbody>{history.data.records.map(c => <tr key={c.changeId}>
              <td><time dateTime={c.changedAt}>{stamp(c.changedAt)}</time><small>{c.changedAt}</small></td>
              <td>{CHANGE_TYPE_LABELS[c.changeType]}</td>
              <td>{changeValueLabel(c, c.previousValue)}</td>
              <td><b>{changeValueLabel(c, c.newValue)}</b></td>
              <td className="reg-prewrap">{c.reason}</td>
            </tr>)}</tbody>
          </table></ScrollRegion>)}
        {history.data && history.data.page.total > history.data.records.length && <p className="pulse-fine">Showing the {history.data.records.length} most recent of {history.data.page.total} recorded changes.</p>}
      </section>
      <RegisteredSystemAlerts key={'ga-' + record.id} systemId={record.id} refreshKey={reviewContextKey + '|' + (reviews ?? []).map(r => `${r.reviewId}:${r.revision}`).join(',') + '|d' + driftRuns} onOpenMonitoring={onOpenMonitoring}/>
      <RegisteredSystemAssessment key={record.id} record={current} revision={revision} badge={badge} onStatus={setAssessment} onAssessed={onAssessed} onStale={stale}/>
      <RegisteredSystemControls key={'gc-' + record.id} record={current} badge={badge} assessmentKey={assessment.phase === 'ready' ? assessment.latest?.eventId ?? 'none' : null} onOpenAssessment={openAssessment} evidenceByMapping={evidence ? evidenceByMapping(evidence) : null}/>
      <RegisteredSystemEvidence key={'ev-' + record.id} record={current} badge={badge} assessmentKey={assessment.phase === 'ready' ? assessment.latest?.eventId ?? 'none' : null} onRecords={setEvidence}/>
      <RegisteredSystemDrift key={'dm-' + record.id} record={current} focusEvaluationId={focusSection === 'drift' ? focusRecordId : null} onEvaluated={() => setDriftRuns(n => n + 1)}/>
      <RegisteredSystemPerformance key={'pf-' + record.id} record={current} focusEvaluationId={focusSection === 'performance' ? focusRecordId : null} onEvaluated={() => setDriftRuns(n => n + 1)}/>
      <RegisteredSystemLlmRag key={'llm-' + record.id} record={current} focusEvaluationId={focusSection === 'llmRag' ? focusRecordId : null} onEvaluated={() => setDriftRuns(n => n + 1)}/>
      <RegisteredSystemAgentRuntime key={'agt-' + record.id} record={current} focusRecordId={focusSection === 'agentRuntime' ? focusRecordId : null} onEvaluated={() => setDriftRuns(n => n + 1)}/>
      <RegisteredSystemAiLineage key={'lin-' + record.id} record={current} focusRecordId={focusSection === 'aiLineage' ? focusRecordId : null} onRecorded={() => setDriftRuns(n => n + 1)}/>
      <RegisteredSystemThirdPartyRisk key={'tpr-' + record.id} record={current} focusRecordId={focusSection === 'thirdPartyRisk' ? focusRecordId : null} onRecorded={() => setDriftRuns(n => n + 1)} onOpenMonitoring={onOpenMonitoring}/>
      <RegisteredSystemRegulatoryCrosswalks key={'rcw-' + record.id} record={current} focusRecordId={focusSection === 'regulatoryCrosswalk' ? focusRecordId : null} onRecorded={() => setDriftRuns(n => n + 1)} onOpenMonitoring={onOpenMonitoring}/>
      <RegisteredSystemIncidents key={'inc-' + record.id} record={current} focusRecordId={focusSection === 'incidents' ? focusRecordId : null} onRecorded={() => setDriftRuns(n => n + 1)} onOpenMonitoring={onOpenMonitoring}/>
      <RegisteredSystemReviews key={'gr-' + record.id} record={current} badge={badge} contextKey={reviewContextKey} onRecords={setReviews} onBackToRegistry={onBack}/>
      <div className="pulse-detail-body">
        <h3>Description</h3>
        {current.description ? <p className="reg-prewrap">{current.description}</p> : <p className="pulse-fine">No description was provided.</p>}
        <div className="reg-unavailable" role="note" aria-labelledby="reg-assess-title">
          <strong id="reg-assess-title">Governance status</strong>
          <p>A risk assessment of this system records a deterministic demonstration decision from facts declared by the assessor; it is not a formal risk tier, a governance approval or a compliance determination. This system has not been approved. {evidence && evidence.length > 0 ? 'Evidence submitted for it has not been reviewed or validated, and its presence does not demonstrate control effectiveness or compliance.' : 'No evidence has been submitted for it.'} No technical-evidence connector is associated with it.</p>
        </div>
        <p className="pulse-fine">Source: local AI system registration stored in a local SQLite database on the demo API host. The information is as entered and has not been verified.</p>
      </div>
    </section>
  </div>;
}
