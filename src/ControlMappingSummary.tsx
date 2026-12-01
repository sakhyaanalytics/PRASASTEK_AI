import {useEffect, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import {classifyMappingStatusOutcome, CONTROL_MAPPING_STATUS_PATH} from './controlMappingClient.mjs';
import type {MappingStatusResponse} from './controlMappingClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-13 — factual control-mapping counts per locally registered system, shown in Governance
// Monitoring as its own panel. Deliberately NOT turned into governance signals or KPIs: incomplete
// mappings are not violations and declared Implemented is not verified effectiveness.

const domId = (id: string) => 'mon-gc-' + id.replace(/[^A-Za-z0-9_-]/g, '-');

export default function ControlMappingSummary({refreshToken, registeredName, onOpenRegistered}: {
  refreshToken: number;
  registeredName?: (id: string) => string | null;
  onOpenRegistered?: (systemId: string, returnFocusId: string) => void;
}) {
  const [state, setState] = useState<{phase: 'loading' | 'ready' | 'error'; data: MappingStatusResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  useEffect(() => {
    // Only the latest request may update state; superseded or unmounted responses are discarded.
    let live = true;
    apiRequest<unknown>(CONTROL_MAPPING_STATUS_PATH).then(outcome => {
      if (!live) return;
      const r = classifyMappingStatusOutcome(outcome);
      setState(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
    return () => { live = false; };
  }, [refreshToken]);

  const rows = state.data?.statuses ?? [];
  const reviewCell = (v: number | null) => (v === null ? <span className="mon-muted">Unknown</span> : v);
  return <section className="cc-panel" aria-labelledby="mon-gc-title">
    <div className="cc-panel-head"><div><h2 id="mon-gc-title" className="mon-h">Governance control mappings</h2><p>Counts of recorded control mappings per locally registered system · declarations, not verified evidence · not included in the signals above</p></div></div>
    {state.phase === 'loading' && !state.data ? <div className="cc-empty" role="status">Loading control mapping summaries…</div>
      : state.phase === 'error' ? <div className="cc-empty">Control mapping summaries are unavailable. {state.message}</div>
      : !rows.length ? <div className="cc-empty">No governance controls have been mapped to locally registered systems yet.</div>
      : <ScrollRegion label="Governance control mapping summary table"><table className="cc-table mon-table gc-mon-table">
        <thead><tr><th scope="col">AI SYSTEM</th><th scope="col">MAPPED</th><th scope="col">APPLICABLE</th><th scope="col">APPLICABLE · NOT EVALUATED</th><th scope="col">IN PROGRESS (DECLARED)</th><th scope="col">IMPLEMENTED (DECLARED)</th><th scope="col">REVIEW REQUIRED</th><th scope="col"><span className="cc-sr">Action</span></th></tr></thead>
        <tbody>{rows.map(s => { const name = registeredName?.(s.systemId) ?? null; const id = domId(s.systemId); return <tr key={s.systemId}>
          <td><div className="mon-cell">{name ?? s.systemId}<small>{name ? `${s.systemId} · Locally registered system` : 'Not in the loaded AI registry'}</small></div></td>
          <td>{s.mapped}</td><td>{s.applicability.APPLICABLE}</td><td>{s.applicableNotEvaluated}</td><td>{s.implementation.IN_PROGRESS}</td><td>{s.implementation.IMPLEMENTED_DECLARED}</td><td>{reviewCell(s.reviewRequired)}</td>
          <td>{name && onOpenRegistered ? <button id={id} className="cc-btn text" onClick={() => onOpenRegistered(s.systemId, id)} aria-label={`View governance controls of ${name} (${s.systemId})`}>View AI system →</button> : <span className="mon-muted">No registered system to open</span>}</td>
        </tr>; })}</tbody>
      </table></ScrollRegion>}
    {state.data && !state.data.assessmentContextAvailable && <p className="pulse-fine">Assessment records could not be read, so “Review required” is shown as Unknown.</p>}
    <p className="pulse-fine">“Review required” counts mappings whose recorded assessment context is older than the system’s latest recorded assessment. Implemented is assessor-declared and has not been independently verified.</p>
  </section>;
}
