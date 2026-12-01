import {useEffect, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import {classifyEvidenceStatusOutcome, EVIDENCE_STATUS_PATH} from './evidenceClient.mjs';
import type {EvidenceStatusResponse} from './evidenceClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-14 — factual counts of submitted evidence per locally registered system, shown in
// Governance Monitoring as its own panel. Deliberately NOT turned into governance signals or KPIs:
// missing evidence is not a violation, and submitted evidence (even with matching integrity) is not
// proof of control effectiveness or compliance.

const domId = (id: string) => 'mon-ev-' + id.replace(/[^A-Za-z0-9_-]/g, '-');

export default function EvidenceSummary({refreshToken, registeredName, onOpenRegistered}: {
  refreshToken: number;
  registeredName?: (id: string) => string | null;
  onOpenRegistered?: (systemId: string, returnFocusId: string) => void;
}) {
  const [state, setState] = useState<{phase: 'loading' | 'ready' | 'error'; data: EvidenceStatusResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  useEffect(() => {
    // Only the latest request may update state; superseded or unmounted responses are discarded.
    let live = true;
    apiRequest<unknown>(EVIDENCE_STATUS_PATH).then(outcome => {
      if (!live) return;
      const r = classifyEvidenceStatusOutcome(outcome);
      setState(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
    return () => { live = false; };
  }, [refreshToken]);

  const rows = state.data?.statuses ?? [];
  return <section className="cc-panel" aria-labelledby="mon-ev-title">
    <div className="cc-panel-head"><div><h2 id="mon-ev-title" className="mon-h">Submitted evidence</h2><p>Counts of evidence files submitted for locally registered systems · administrative records, not validated · not included in the signals above</p></div></div>
    {state.phase === 'loading' && !state.data ? <div className="cc-empty" role="status">Loading evidence summaries…</div>
      : state.phase === 'error' ? <div className="cc-empty">Evidence summaries are unavailable. {state.message}</div>
      : !rows.length ? <div className="cc-empty">No evidence has been submitted for locally registered systems yet.</div>
      : <ScrollRegion label="Submitted evidence summary table"><table className="cc-table mon-table ev-mon-table">
        <thead><tr><th scope="col">AI SYSTEM</th><th scope="col">RECORDS</th><th scope="col">SUBMITTED</th><th scope="col">LINKED TO MAPPINGS</th><th scope="col">CONTROLS WITH EVIDENCE</th><th scope="col">INTEGRITY MISMATCH</th><th scope="col">NOT CHECKED</th><th scope="col">WITHDRAWN / SUPERSEDED</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
        <tbody>{rows.map(s => { const name = registeredName?.(s.systemId) ?? null; const id = domId(s.systemId); return <tr key={s.systemId}>
          <td><div className="mon-cell">{name ?? s.systemId}<small>{name ? `${s.systemId} · Locally registered system` : 'Not in the loaded AI registry'}</small></div></td>
          <td>{s.total}</td><td>{s.submitted}</td><td>{s.linkedToMappings}</td><td>{s.controlsWithEvidence}</td>
          <td>{s.integrityFailed > 0 ? <b className="ev-mon-bad">{s.integrityFailed}</b> : 0}</td><td>{s.integrityNotChecked}</td><td>{s.withdrawn} / {s.superseded}</td>
          <td>{name && onOpenRegistered ? <button id={id} className="cc-btn text" onClick={() => onOpenRegistered(s.systemId, id)} aria-label={`View evidence of ${name} (${s.systemId})`}>View AI system →</button> : <span className="mon-muted">No registered system to open</span>}</td>
        </tr>; })}</tbody>
      </table></ScrollRegion>}
    <p className="pulse-fine">“Integrity mismatch” counts records whose latest recorded check found stored bytes that differ from the recorded SHA-256 digest (or a missing file). A matched digest shows only that the bytes are unchanged since submission; it is not validation, approval or evidence of control effectiveness.</p>
  </section>;
}
