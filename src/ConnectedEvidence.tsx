import {useCallback, useEffect, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import type {ApiOutcome} from './apiClient.d.mts';
import {classifyTechnicalEvidenceOutcome, connectorStatusText} from './technicalEvidenceClient.mjs';
import type {CommitAssociationState, TechnicalEvidenceResponse} from './technicalEvidenceClient.d.mts';

// QUICKWIN-06 — Connected Technical Evidence for one AI system (Governance Pulse system detail).
// Read-only view of normalized GitHub metadata served by the application API; the browser never
// talks to GitHub and never holds credentials. Observed technical metadata is kept distinct from
// reviewed governance evidence (Evidence Vault) and never changes risk or status. All values are
// rendered as React text, never HTML.

const REQUEST_TIMEOUT_MS = 12000;
const timed = <T,>(p: Promise<ApiOutcome<T>>): Promise<ApiOutcome<T>> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ApiOutcome<T>>(resolve => { timer = setTimeout(() => resolve({ok: false, kind: 'network', error: 'Request timed out'}), REQUEST_TIMEOUT_MS); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
};
const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-CA', {month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'}) : null);
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const NR = 'Not recorded';
// Commit-to-workflow association labels. MATCH means "same commit" only, never approval.
const ASSOC_LABEL: Record<CommitAssociationState, string> = {MATCH: 'Same commit', DIFFERENT_COMMIT: 'Different commit', NOT_VERIFIABLE: 'Not verifiable', NO_RUN: 'No workflow run'};
const ASSOC_CLASS: Record<CommitAssociationState, string> = {MATCH: 'assoc-match', DIFFERENT_COMMIT: 'assoc-different', NOT_VERIFIABLE: 'assoc-unverifiable', NO_RUN: 'assoc-none'};

export default function ConnectedEvidence({systemId, systemName}: {systemId: string; systemName: string}) {
  const [data, setData] = useState<TechnicalEvidenceResponse | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const requestId = useRef(0);
  const mounted = useRef(true);
  const inspectHeading = useRef<HTMLHeadingElement>(null);
  const inspectButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  const fetchEvidence = useCallback(() => {
    const id = ++requestId.current;
    return timed(apiRequest('/technical-evidence/github?systemId=' + encodeURIComponent(systemId))).then(outcome => {
      if (!mounted.current || id !== requestId.current) return;
      const c = classifyTechnicalEvidenceOutcome(outcome);
      if (c.ok) { setData(c.result); setError(''); setPhase('ready'); } else { setError(c.message); setPhase('error'); }
    });
  }, [systemId]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { fetchEvidence(); }, [fetchEvidence]);
  useEffect(() => {
    if (inspecting) inspectHeading.current?.focus();
    else if (returnFocus.current) { returnFocus.current = false; inspectButton.current?.focus(); }
  }, [inspecting]);

  function refresh() { setPhase('loading'); fetchEvidence(); }
  function closeInspect() { returnFocus.current = true; setInspecting(false); }

  const live = data?.source.kind === 'authorized-live';
  const sourceBadge = data && data.association.state === 'associated' && data.connector.configured
    ? <span className={'pulse-source ' + (live ? 'unverified' : 'demo')}>{live ? '● AUTHORIZED LIVE METADATA' : '● SYNTHETIC FIXTURE'}</span> : null;
  const head = <div className="te-head">
    <div><h3 id={'te-title-' + systemId}>Connected technical evidence</h3><p className="pulse-fine">Observed GitHub metadata · read-only · not reviewed governance evidence</p></div>
    <div className="te-head-actions">{sourceBadge}<button className="cc-btn subtle" onClick={refresh} disabled={phase === 'loading'} aria-label={`Refresh connected technical evidence for ${systemName}`}>{phase === 'loading' ? 'Refreshing…' : '↻ Refresh'}</button></div>
  </div>;

  let body;
  if (!data) {
    body = phase === 'error'
      ? <div className="cc-info-strip pulse-warn" role="status">⚠ Connected technical evidence unavailable: {error} No repository metadata is shown.</div>
      : <p className="pulse-fine" role="status">Loading connected technical evidence…</p>;
  } else if (data.association.state === 'none') {
    body = <div className="cc-empty te-empty">No repository is associated with {systemName}. Technical metadata is shown only for an explicitly configured association; none is inferred from names.</div>;
  } else if (!data.connector.configured) {
    body = <div className="cc-info-strip pulse-warn" role="status">GitHub connector not configured: {data.connector.error ?? 'no reason reported'} No metadata is shown.</div>;
  } else {
    const run = data.latestWorkflowRun, commit = data.latestCommit, repo = data.repository, assoc = data.commitAssociation;
    const fetchFailed = data.connector.status !== 'CONNECTED';
    body = <>
      {phase === 'error' && <div className="cc-info-strip pulse-warn" role="status">⚠ Refresh failed: {error} Showing metadata observed at {stamp(data.observedAt) ?? 'an unknown time'}</div>}
      {fetchFailed && <div className="cc-info-strip pulse-warn" role="status">⚠ GitHub source {connectorStatusText(data.connector.status).toLowerCase()}: {data.connector.error ?? 'no detail'} Metadata that could not be retrieved is not shown.</div>}
      {assoc && (assoc.state === 'DIFFERENT_COMMIT' || assoc.state === 'NOT_VERIFIABLE') && <div className="cc-info-strip pulse-warn" role="status">⚠ {assoc.message}</div>}
      <dl className="pulse-facts te-facts">
        <div><dt>Repository</dt><dd>{repo?.fullName ?? data.association.repository}<small>{repo ? (repo.visibility ?? 'visibility not reported') : 'Repository metadata not retrieved'}</small></dd></div>
        <div><dt>Default branch</dt><dd>{repo?.defaultBranch ?? <span className="mon-muted">Not verified</span>}<small>Commit and workflow run are read from this branch only</small></dd></div>
        <div><dt>Latest default-branch commit</dt><dd>{commit ? <><code>{commit.shortSha}</code> {commit.subject ?? 'No subject'}<small>{stamp(commit.committedAt) ?? 'Commit time not recorded'}</small></> : <span className="mon-muted">Not retrieved</span>}</dd></div>
        <div><dt>Latest workflow run (default branch)</dt><dd>{!run ? <span className="mon-muted">Not retrieved</span>
          : !run.available ? <span className="mon-muted">{run.reason}</span>
          : <><span className={'status ' + slug(run.result)}>{run.result}</span> <span className="te-run">{run.name ?? 'Unnamed workflow'}</span><small>{run.status ?? NR}{run.conclusion ? ' / ' + run.conclusion : ''} · {stamp(run.updatedAt) ?? 'time not recorded'}{run.headShortSha ? ' · ran on commit ' + run.headShortSha : ''}</small></>}</dd></div>
        <div><dt>Workflow commit association</dt><dd>{assoc ? <><span className={'status ' + ASSOC_CLASS[assoc.state]}>{ASSOC_LABEL[assoc.state]}</span><small>{assoc.message}</small></> : <span className="mon-muted">Not assessed</span>}</dd></div>
        <div><dt>Observed</dt><dd>{stamp(data.observedAt) ?? 'Not observed'}<small>When the application API collected this metadata</small></dd></div>
        <div><dt>Data source</dt><dd>{data.source.label}</dd></div>
        <div><dt>Connector status</dt><dd>{connectorStatusText(data.connector.status)}<small>Last success {stamp(data.connector.lastSuccessfulFetchAt) ?? 'none'} · last failure {stamp(data.connector.lastFailedFetchAt) ?? 'none'}</small></dd></div>
      </dl>
      <p className="pulse-fine te-notice">{data.notice}</p>
      <div className="pulse-detail-actions"><button ref={inspectButton} className="cc-btn text" onClick={() => setInspecting(true)}>Inspect source metadata →</button></div>
    </>;
  }

  if (inspecting && data) {
    const run = data.latestWorkflowRun, commit = data.latestCommit, repo = data.repository;
    const v = (x: string | null | undefined) => x ?? NR;
    return <div className="te-panel" role="region" aria-labelledby={'te-inspect-' + systemId} onKeyDown={e => { if (e.key === 'Escape') closeInspect(); }}>
      <button className="cc-btn subtle pulse-back" onClick={closeInspect}>← Back to connected evidence summary</button>
      <div className="te-head"><div><h3 id={'te-inspect-' + systemId} ref={inspectHeading} tabIndex={-1}>Source metadata · {v(repo?.fullName ?? data.association.repository)}</h3><p className="pulse-fine">Every field the application API returned for this observation. Read-only.</p></div>{sourceBadge}</div>
      <dl className="pulse-facts te-facts">
        <div><dt>Provider</dt><dd>GitHub</dd></div>
        <div><dt>Associated AI system</dt><dd>{systemName}<small>{systemId}</small></dd></div>
        <div><dt>Association basis</dt><dd>{data.association.basis}</dd></div>
        <div><dt>Repository</dt><dd>{v(repo?.fullName)}</dd></div>
        <div><dt>Visibility</dt><dd>{v(repo?.visibility)}</dd></div>
        <div><dt>Default branch</dt><dd>{v(repo?.defaultBranch)}</dd></div>
        <div><dt>Latest default-branch commit SHA</dt><dd><code className="te-sha">{v(commit?.sha)}</code></dd></div>
        <div><dt>Commit time</dt><dd>{stamp(commit?.committedAt ?? null) ?? NR}</dd></div>
        <div><dt>Commit subject (first line)</dt><dd>{v(commit?.subject)}</dd></div>
        <div><dt>Workflow run</dt><dd>{!run ? 'Not retrieved' : !run.available ? run.reason : v(run.name)}</dd></div>
        <div><dt>Run status / conclusion</dt><dd>{run && run.available ? `${v(run.status)} / ${v(run.conclusion)}` : NR}<small>{run && run.available ? 'Interpreted as: ' + run.result + ' (CI run only)' : ''}</small></dd></div>
        <div><dt>Run updated / head branch</dt><dd>{run && run.available ? `${stamp(run.updatedAt) ?? NR} · ${v(run.headBranch)}` : NR}</dd></div>
        <div><dt>Run head commit SHA</dt><dd><code className="te-sha">{run && run.available ? v(run.headSha) : NR}</code></dd></div>
        <div><dt>Commit association</dt><dd>{data.commitAssociation ? `${data.commitAssociation.state} · ${ASSOC_LABEL[data.commitAssociation.state]}` : NR}<small>{data.commitAssociation?.message ?? ''}</small></dd></div>
        <div><dt>Observed</dt><dd>{stamp(data.observedAt) ?? 'Not observed'}</dd></div>
        <div><dt>Data source</dt><dd>{data.source.label}</dd></div>
        <div><dt>Connector mode / status</dt><dd>{data.connector.mode} · {connectorStatusText(data.connector.status)}<small>{data.connector.error ?? 'No error reported'}</small></dd></div>
        <div><dt>Last successful / failed fetch</dt><dd>{stamp(data.connector.lastSuccessfulFetchAt) ?? 'None'} / {stamp(data.connector.lastFailedFetchAt) ?? 'None'}</dd></div>
        <div><dt>Not collected</dt><dd>File contents, source code, issue and pull-request bodies, author identities, workflow logs, secrets and URLs</dd></div>
      </dl>
      <p className="pulse-fine te-notice">{data.notice}</p>
    </div>;
  }

  return <div className="te-panel" role="region" aria-labelledby={'te-title-' + systemId}>{head}{body}</div>;
}
