import {useEffect, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import {classifyReviewStatusOutcome, REVIEW_STATUS_PATH} from './governanceReviewClient.mjs';
import type {ReviewStatusResponse} from './governanceReviewClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-15 — factual governance-review workflow counts per locally registered system, shown in
// Governance Monitoring as its own panel. Deliberately NOT turned into signals, KPIs or assurance
// scores: a completed review confers no authorization and is not verified assurance, and a system
// without a review is not a compliance violation. Governance Pulse fixture KPIs are untouched.

const domId = (id: string) => 'mon-gr-' + id.replace(/[^A-Za-z0-9_-]/g, '-');

export default function GovernanceReviewSummary({refreshToken, registeredName, onOpenRegistered}: {
  refreshToken: number;
  registeredName?: (id: string) => string | null;
  onOpenRegistered?: (systemId: string, returnFocusId: string) => void;
}) {
  const [state, setState] = useState<{phase: 'loading' | 'ready' | 'error'; data: ReviewStatusResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  useEffect(() => {
    // Only the latest request may update state; superseded or unmounted responses are discarded.
    let live = true;
    apiRequest<unknown>(REVIEW_STATUS_PATH).then(outcome => {
      if (!live) return;
      const r = classifyReviewStatusOutcome(outcome);
      setState(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
    return () => { live = false; };
  }, [refreshToken]);

  const rows = state.data?.statuses ?? [];
  const sum = (k: 'draft' | 'submitted' | 'inReview' | 'changesRequested' | 'completed' | 'closedWithoutEndorsement' | 'contextChanged') => rows.reduce((n, s) => n + s[k], 0);
  const open = sum('draft') + sum('submitted') + sum('inReview') + sum('changesRequested');
  return <section className="cc-panel" aria-labelledby="mon-gr-title">
    <div className="cc-panel-head"><div><h2 id="mon-gr-title" className="mon-h">Governance reviews</h2><p>Workflow status of reviews of locally registered systems · factual counts, not assurance or approval · not included in the signals above</p></div></div>
    {state.phase === 'loading' && !state.data ? <div className="cc-empty" role="status">Loading governance review summaries…</div>
      : state.phase === 'error' ? <div className="cc-empty">Governance review summaries are unavailable. {state.message}</div>
      : <>
        <div className="mon-gr-counts" role="group" aria-label="Governance review counts">
          <span><strong>{open}</strong> Open reviews</span>
          <span><strong>{sum('inReview')}</strong> In review</span>
          <span><strong>{sum('changesRequested')}</strong> Awaiting changes</span>
          <span><strong>{sum('contextChanged')}</strong> Context changed<small>refresh required</small></span>
          <span><strong>{sum('completed') + sum('closedWithoutEndorsement')}</strong> Completed / closed<small>no authorization conferred</small></span>
          <span><strong>{state.data?.systemsWithoutReviews ?? 0}</strong> Systems without reviews<small>not a violation</small></span>
        </div>
        {!rows.length ? <div className="cc-empty">No governance reviews have been recorded for locally registered systems yet.</div>
          : <ScrollRegion label="Governance review summary table"><table className="cc-table mon-table gr-mon-table">
            <thead><tr><th scope="col">AI SYSTEM</th><th scope="col">REVIEWS</th><th scope="col">OPEN</th><th scope="col">AWAITING CHANGES</th><th scope="col">CONTEXT CHANGED</th><th scope="col">OPEN FINDINGS</th><th scope="col">COMPLETED / CLOSED</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
            <tbody>{rows.map(s => { const name = registeredName?.(s.systemId) ?? null; const id = domId(s.systemId); return <tr key={s.systemId}>
              <td><div className="mon-cell">{name ?? s.systemId}<small>{name ? `${s.systemId} · Locally registered system` : 'Not in the loaded AI registry'}</small></div></td>
              <td>{s.total}</td><td>{s.draft + s.submitted + s.inReview + s.changesRequested}</td><td>{s.changesRequested}</td>
              <td>{s.contextChanged > 0 ? <b className="ev-mon-bad">{s.contextChanged}</b> : 0}</td><td>{s.openFindings}</td><td>{s.completed} / {s.closedWithoutEndorsement}</td>
              <td>{name && onOpenRegistered ? <button id={id} className="cc-btn text" onClick={() => onOpenRegistered(s.systemId, id)} aria-label={`View governance reviews of ${name} (${s.systemId})`}>View AI system →</button> : <span className="mon-muted">No registered system to open</span>}</td>
            </tr>; })}</tbody>
          </table></ScrollRegion>}
      </>}
    <p className="pulse-fine">A governance review documents findings and a non-authorizing outcome. Formal approval is unavailable in this build; reviews never change risk decisions, risk scores or authorization. “Context changed” counts open reviews whose stored assessment, control mappings, evidence, owner or lifecycle stage differ from the review baseline.</p>
  </section>;
}
