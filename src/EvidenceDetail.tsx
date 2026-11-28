import {useEffect, useRef, type ReactNode} from 'react';

// QUICKWIN-04: read-only detail view for one evidence record, opened from the Evidence Vault's
// Inspect action. It shows only fields present on the record the app already holds (from
// /api/state, or the browser fallback list) and states plainly what is not recorded. It never
// implies the artifact itself was inspected: there is no stored file, preview, download or hash.
// All record values are rendered as React text (never as HTML).

export interface InspectableEvidence {id: string; name: string; system: string; control: string; status: string; type: string}
export interface LinkedSystem {id: string; name: string}

const NOT_RECORDED = 'Not recorded';
const text = (v: string) => v.trim() ? v : NOT_RECORDED;

export default function EvidenceDetail({requestedId, record, system, recordSource, statusBadge, closeLabel, onClose, onOpenSystem}: {
  requestedId: string;
  record: InspectableEvidence | null;
  // The registry record matching record.system, or null when no loaded system has that ID.
  system: LinkedSystem | null;
  recordSource: string;
  statusBadge: (status: string) => ReactNode;
  closeLabel: string;
  onClose: () => void;
  onOpenSystem?: (systemId: string) => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, [requestedId]);
  const back = <button className="cc-btn subtle pulse-back" onClick={onClose}>← {closeLabel}</button>;

  if (!record) {
    return <div onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      {back}
      <div className="pulse-state" role="alert"><h2 ref={headingRef} tabIndex={-1}>Evidence record not found</h2><p>Evidence <b>{requestedId}</b> is not present in the records currently loaded ({recordSource}).</p></div>
    </div>;
  }

  return <div onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
    {back}
    <section className="cc-panel pulse-detail ev-detail" aria-labelledby="ev-detail-title">
      <div className="cc-panel-head"><div><span className="cc-eyebrow">{record.id} · Evidence record</span><h2 id="ev-detail-title" ref={headingRef} tabIndex={-1}>{text(record.name)}</h2><p>Read-only view of the evidence record. Synthetic demonstration data.</p></div><span className="pulse-source demo">● Synthetic record</span></div>
      <dl className="pulse-facts">
        <div><dt>Evidence ID</dt><dd>{text(record.id)}</dd></div>
        <div><dt>Recorded status</dt><dd>{record.status.trim() ? statusBadge(record.status) : NOT_RECORDED}<small>Status recorded on the evidence record</small></dd></div>
        <div><dt>Artifact type</dt><dd>{text(record.type)}<small>Type recorded on the record</small></dd></div>
        <div><dt>AI system</dt><dd>{system
          ? <>{system.name} <span className="ev-muted">({system.id})</span></>
          : <>{text(record.system)}<small>No registered AI system with this ID in the loaded records</small></>}</dd></div>
        <div><dt>Related control</dt><dd>{text(record.control)}</dd></div>
        <div><dt>Record source</dt><dd>{recordSource}</dd></div>
        <div><dt>Collected / verified / expiry dates</dt><dd>{NOT_RECORDED}<small>No timestamps on evidence records in the current API</small></dd></div>
        <div><dt>Artifact origin</dt><dd>{NOT_RECORDED}<small>No source or provenance field in the current API</small></dd></div>
        <div><dt>Artifact file</dt><dd>Not available<small>No file is stored, previewed or hashed in this demo</small></dd></div>
      </dl>
      <p className="pulse-fine ev-note">The recorded status is a value on a synthetic record. It does not mean the artifact&apos;s content has been independently verified.</p>
      {system && onOpenSystem && <div className="pulse-detail-actions"><button className="cc-btn text" onClick={() => onOpenSystem(system.id)}>View {system.name} details →</button></div>}
    </section>
  </div>;
}
