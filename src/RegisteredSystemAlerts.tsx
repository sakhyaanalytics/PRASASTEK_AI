import {useEffect, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import {classifySystemAlertsOutcome, COVERAGE_DISCLAIMER, severityLabel, statusLabel, systemAlertsPath} from './governanceAlertClient.mjs';
import type {SystemAlertsResponse} from './governanceAlertClient.d.mts';

// QUICKWIN-16 — concise Governance Alerts summary on a registered AI system's detail view. Shows the
// active alerts recorded by server-side evaluation for this system only and links to Monitoring. It never
// evaluates anything in the browser and an empty list is not presented as compliance or "no risk".

export default function RegisteredSystemAlerts({systemId, refreshKey, onOpenMonitoring}: {
  systemId: string;
  /** Changes when stored state shown on the page changes, so the summary is re-read. */
  refreshKey: string;
  onOpenMonitoring?: (systemId: string) => void;
}) {
  const [state, setState] = useState<{phase: 'loading' | 'ready' | 'error'; data: SystemAlertsResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  useEffect(() => {
    let live = true;
    apiRequest<unknown>(systemAlertsPath(systemId)).then(o => {
      if (!live) return;
      const r = classifySystemAlertsOutcome(o, systemId);
      setState(r.ok ? {phase: 'ready', data: r.result, message: ''} : s => ({phase: 'error', data: s.data, message: r.message}));
    });
    return () => { live = false; };
  }, [systemId, refreshKey]);

  const active = (state.data?.alerts ?? []).filter(a => a.conditionState === 'ACTIVE');
  const c = state.data?.counts;
  return <section className="chg-history ga-sys" aria-labelledby="ga-sys-title">
    <h3 id="ga-sys-title" tabIndex={-1}>Governance alerts</h3>
    <p className="pulse-fine">Conditions found by the last server-side monitoring evaluation of this system’s stored records. Alerts are observations for follow-up; they do not change the risk decision, controls, evidence, reviews or authorization.</p>
    {state.phase === 'loading' && !state.data && <p className="pulse-fine" role="status">Loading governance alerts…</p>}
    {state.phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Governance alerts unavailable: {state.message}</div>}
    {c && <p className="ga-sys-counts"><b>{c.active}</b> active ({c.critical} critical · {c.high} high · {c.warning} warning · {c.info} informational) · <b>{c.acknowledged}</b> acknowledged (not remediated) · <b>{c.cleared}</b> cleared by evaluation</p>}
    {state.data && (active.length === 0
      ? <p className="cc-empty">{c && c.total > 0 ? 'No active governance alerts for this system.' : 'No governance alerts have been recorded for this system.'} {COVERAGE_DISCLAIMER}</p>
      : <ul className="ga-sys-list">{active.slice(0, 6).map(a => <li key={a.alertId}><span className={'ga-sev ga-sev-' + a.severity.toLowerCase()}><span className="ga-sev-dot" aria-hidden="true"/>{severityLabel(a.severity)}</span> <b>{a.title}</b> <small>{a.alertId} · {statusLabel(a.status)}</small></li>)}</ul>)}
    {active.length > 6 && <p className="pulse-fine">and {active.length - 6} more.</p>}
    {onOpenMonitoring && <button className="cc-btn text" onClick={() => onOpenMonitoring(systemId)}>View this system’s alerts in Monitoring →</button>}
  </section>;
}
