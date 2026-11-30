import type {ReactNode} from 'react';
import {decisionLabel, PERSISTED_SOURCE_LABEL} from './assessmentHistoryClient.mjs';
import type {HistoryState} from './useAssessmentHistory';

// QUICKWIN-07 — Persistent Local Governance History panel, shared by the Governance Pulse and
// Monitoring. Read-only view over GET /api/governance/assessment-history. Each row is a recorded
// deterministic assessment decision as persisted by the local demo API — not a derived signal, a
// confirmed violation, an incident or an audit finding. All values render as React text nodes.

const stamp = (iso: string) => new Date(iso).toLocaleString('en-CA', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'});

export default function AssessmentHistory({history, idPrefix, systemName, onOpenSystem, highlightEventId = null, badge}: {
  history: HistoryState;
  /** Unique DOM-id prefix per screen, used for return focus. */
  idPrefix: string;
  /** Name of a system in the loaded registry, or null when it is not registered/loaded. */
  systemName: (id: string) => string | null;
  onOpenSystem?: (systemId: string, returnFocusId: string) => void;
  /** eventId of the assessment this user just ran, if the backend reported one. */
  highlightEventId?: string | null;
  badge: (value: string) => ReactNode;
}) {
  const result = history.result;
  const records = result?.records ?? [];
  const titleId = idPrefix + '-title';
  return <section className="cc-panel qw7-history" aria-labelledby={titleId}>
    <div className="cc-panel-head"><div>
      <h2 id={titleId} className="mon-h">Persistent Local Governance History</h2>
      <p>Recorded risk-assessment decisions persisted by the local demo API · retained across API restarts{result ? ` · ${records.length} of ${result.page.total} shown, newest first` : ''}</p>
    </div><span className="pulse-source demo">● {PERSISTED_SOURCE_LABEL}</span></div>
    {history.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ {history.error} No persisted records are shown.</div>}
    {!result ? (history.phase === 'loading' ? <div className="cc-empty">Loading persistent history…</div> : null)
      : !records.length ? <div className="cc-empty">No risk assessments have been persisted yet. Run a deterministic assessment from Risk &amp; Controls.</div>
      : <ul className="qw7-list" aria-label="Persisted risk assessment events">{records.map(r => {
        const name = systemName(r.aiSystemId);
        const bid = `${idPrefix}-${r.eventId}`;
        const mine = highlightEventId !== null && r.eventId === highlightEventId;
        return <li key={r.eventId} className={mine ? 'qw7-mine' : undefined}>
          <div className="cc-grow">
            <b>{name ?? r.aiSystemId} · {decisionLabel(r.decision)}</b>
            <small>{r.aiSystemId} · recorded {stamp(r.recordedAt)} · policy {r.policyVersion}</small>
            <small className="qw7-meta"><code>{r.eventId}</code> · {r.recordedAt} · actor not verified (no authenticated identity)</small>
            <div className="pulse-activity-tags">
              {mine && <span className="pulse-tag">Your latest assessment</span>}
              {name && onOpenSystem
                ? <button id={bid} className="pulse-link" onClick={() => onOpenSystem(r.aiSystemId, bid)} aria-label={`Open AI system ${name} (${r.aiSystemId}) for assessment event ${r.eventId}`}>Open {name} →</button>
                : !name ? <span className="mon-muted">Not in the loaded AI registry</span> : null}
            </div>
          </div>
          {badge(r.decision)}
        </li>;
      })}</ul>}
    {result && result.integrity.unreadableRecords > 0 && <p className="pulse-fine" role="status">{result.integrity.unreadableRecords} stored record(s) could not be read and were skipped; they are not shown or reconstructed.</p>}
    <p className="pulse-fine">A recorded assessment is a deterministic demo decision, not a confirmed compliance violation, security incident or audit finding. This local SQLite store is not tamper-proof, immutable or an audit certification.</p>
  </section>;
}
