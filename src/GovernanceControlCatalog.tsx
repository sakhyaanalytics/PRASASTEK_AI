import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import {CATALOG_PATH, classifyCatalogOutcome} from './controlMappingClient.mjs';
import type {CatalogResponse} from './controlMappingClient.d.mts';
import ScrollRegion from './ScrollRegion';

// QUICKWIN-13 — Governance Control Catalog page. Read-only view of the server-owned catalog
// (GET /api/governance/controls); nothing here is duplicated as frontend data. The controls are
// illustrative internal demonstration controls, not certified framework requirements.

export default function GovernanceControlCatalog({onOpenRegistry}: {onOpenRegistry: () => void}) {
  const [state, setState] = useState<{phase: 'loading' | 'ready' | 'error'; data: CatalogResponse | null; message: string}>({phase: 'loading', data: null, message: ''});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const request = useRef(0);
  const mounted = useRef(true);
  const load = useCallback(() => {
    const n = ++request.current;
    return apiRequest<unknown>(CATALOG_PATH).then(outcome => {
      if (!mounted.current || n !== request.current) return;
      const r = classifyCatalogOutcome(outcome);
      setState(r.ok ? {phase: 'ready', data: r.result, message: ''} : {phase: 'error', data: null, message: r.message});
    });
  }, []);
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, [load]);

  const data = state.data;
  const catLabel = useCallback((id: string) => data?.categories.find(c => c.id === id)?.label ?? id, [data]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.controls ?? []).filter(c => (category === 'All' || c.category === category)
      && (q === '' || [c.controlId, c.title, c.objective, c.description, catLabel(c.category)].some(x => x.toLowerCase().includes(q))));
  }, [data, search, category, catLabel]);

  return <div className="gc-catalog">
    <div className="cc-info-strip gc-provenance" role="note"><span className="pulse-source demo">● ILLUSTRATIVE</span><span>Internal demonstration controls written for PRASASTEK AI. They are <b>not certified requirements</b> of ISO/IEC 42001, the NIST AI RMF or the EU AI Act, and implementing a control does not guarantee compliance.</span></div>
    {state.phase === 'error' && <div className="cc-info-strip pulse-warn" role="alert">⚠ {state.message} No controls are shown. <button className="cc-btn text" onClick={() => { setState({phase: 'loading', data: null, message: ''}); void load(); }}>Retry</button></div>}
    <div className="cc-mini-kpi gc-kpi" aria-label="Catalog summary">
      <span><strong>{data ? data.total.toString().padStart(2, '0') : '—'}</strong> Controls</span>
      <span><strong>{data ? data.categories.length.toString().padStart(2, '0') : '—'}</strong> Categories</span>
      <span><strong className="gc-version">{data?.catalogVersion ?? '—'}</strong> Catalog version</span>
    </div>
    <div className="cc-toolrow gc-filters">
      <input aria-label="Search governance controls" placeholder="⌕  Search by ID, title or objective…" value={search} onChange={e => setSearch(e.target.value)}/>
      <select aria-label="Filter controls by category" value={category} onChange={e => setCategory(e.target.value)}><option value="All">All categories</option>{data?.categories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
    </div>
    <section className="cc-panel" aria-labelledby="gc-catalog-title">
      <div className="cc-panel-head"><div><h2 id="gc-catalog-title" className="mon-h">Control catalog</h2><p>{data ? `${shown.length} of ${data.total} controls · served by the governance API` : state.phase === 'loading' ? 'Loading controls…' : 'Catalog unavailable'}</p></div><button className="cc-btn text" onClick={onOpenRegistry}>Map controls in AI Registry →</button></div>
      {state.phase === 'loading' && !data ? <div className="cc-empty" role="status">Loading governance controls…</div>
        : !data ? <div className="cc-empty">No controls: the catalog could not be loaded.</div>
        : !shown.length ? <div className="cc-empty">No controls match these filters</div>
        : <ScrollRegion label="Governance control catalog table"><table className="cc-table gc-table">
          <caption className="cc-sr">Governance control catalog, version {data.catalogVersion}</caption>
          <thead><tr><th scope="col">CONTROL</th><th scope="col">CATEGORY</th><th scope="col">OBJECTIVE</th></tr></thead>
          <tbody>{shown.map(c => <tr key={c.controlId}>
            <td><div className="gc-control"><code>{c.controlId}</code><b>{c.title}</b></div></td>
            <td><span className="pulse-tag gc-cat">{catLabel(c.category)}</span></td>
            <td><div className="gc-objective"><span>{c.objective}</span><small>{c.description}</small></div></td>
          </tr>)}</tbody>
        </table></ScrollRegion>}
    </section>
    <div className="cc-info-strip">⬡ Controls are mapped to a locally registered AI system from its details page in the AI Registry. A mapping records declarations; it is not evidence, a control test or an approval.</div>
  </div>;
}
