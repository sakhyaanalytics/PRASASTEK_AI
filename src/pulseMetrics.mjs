/**
 * AI Governance Pulse — pure, framework-independent KPI selectors (QUICKWIN-01).
 *
 * PRASASTEK AI hard invariant: every figure shown on the Pulse dashboard must be derived from
 * records actually returned by the running backend. These selectors never assign default risk
 * levels, never invent statuses, never compute a percentage without a defensible denominator, and
 * report `available: false` / `state: 'not-assessed'` instead of a fabricated value.
 */

/** Canonical risk tiers, most severe first. Always shown (with honest zero counts). */
export const RISK_ORDER = ['Critical', 'High', 'Medium', 'Low'];
export const UNASSESSED = 'Unassessed';
export const NOT_RECORDED = 'Not recorded';

/** @param {unknown} value @returns {string | null} trimmed non-empty string, else null */
export function cleanLabel(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * De-duplicate systems by id so a repeated record can never be double-counted.
 * First occurrence wins; records without a usable id are dropped.
 * @param {ReadonlyArray<{id: string}>} systems
 */
export function uniqueSystems(systems) {
  const seen = new Set();
  const out = [];
  for (const s of Array.isArray(systems) ? systems : []) {
    const id = cleanLabel(s?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(s);
  }
  return out;
}

function rank(label) {
  const i = RISK_ORDER.findIndex((r) => r.toLowerCase() === label.toLowerCase());
  return i === -1 ? RISK_ORDER.length : i;
}

/** Normalized risk label for a system; never defaults an absent value to a tier. */
export function riskOf(system) {
  const label = cleanLabel(system?.risk);
  if (!label) return UNASSESSED;
  const canonical = RISK_ORDER.find((r) => r.toLowerCase() === label.toLowerCase());
  return canonical ?? label;
}

/** Normalized governance status for a system. */
export function statusOf(system) {
  return cleanLabel(system?.status) ?? NOT_RECORDED;
}

function tally(labels) {
  const counts = new Map();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  return counts;
}

/**
 * Systems by risk tier. Canonical tiers always appear (zero is a real answer); any other recorded
 * value appears as-is; Unassessed appears only when at least one system lacks a risk value.
 */
export function riskDistribution(systems) {
  const counts = tally(uniqueSystems(systems).map(riskOf));
  const rows = RISK_ORDER.map((label) => ({ label, count: counts.get(label) ?? 0 }));
  for (const [label, count] of counts) {
    if (!RISK_ORDER.includes(label) && label !== UNASSESSED) rows.push({ label, count });
  }
  if (counts.get(UNASSESSED)) rows.push({ label: UNASSESSED, count: counts.get(UNASSESSED) });
  return rows;
}

/** Systems by recorded governance status — only statuses present in the source records. */
export function statusDistribution(systems) {
  const counts = tally(uniqueSystems(systems).map(statusOf));
  return [...counts].map(([label, count]) => ({ label, count }));
}

/**
 * Evidence summary. Status values are reported exactly as recorded on each evidence record; this
 * function does NOT derive expiry, because the source contains no expiry dates or freshness policy.
 */
export function evidenceSummary(evidence, systems) {
  const list = Array.isArray(evidence) ? evidence : [];
  const ids = new Set(uniqueSystems(systems).map((s) => s.id));
  const byStatus = [...tally(list.map((e) => cleanLabel(e?.status) ?? NOT_RECORDED))].map(([label, count]) => ({ label, count }));
  const verified = list.filter((e) => cleanLabel(e?.status)?.toLowerCase() === 'verified').length;
  return {
    total: list.length,
    verified,
    notVerified: list.length - verified,
    byStatus,
    unlinked: list.filter((e) => !ids.has(e?.system)).length,
    freshness: { available: false, reason: 'No evidence expiry dates or freshness policy in source records' },
  };
}

/**
 * Control coverage = satisfied applicable controls / assessed applicable controls.
 * Records: {id, applicable: boolean, result: 'satisfied' | 'failed' | 'not-assessed'}.
 * Not-applicable controls are excluded; not-assessed controls are excluded from the denominator
 * and reported separately (never conflated with failed). Returns state 'not-assessed' with no
 * percentage when there is no assessed applicable control.
 * @param {unknown} controlAssessments
 */
export function controlCoverage(controlAssessments) {
  if (!Array.isArray(controlAssessments) || controlAssessments.length === 0) {
    return { state: 'not-assessed', percent: null, satisfied: 0, failed: 0, notAssessed: 0, assessed: 0, reason: 'No control assessment or applicability records are available' };
  }
  const applicable = controlAssessments.filter((c) => c && c.applicable === true);
  const satisfied = applicable.filter((c) => c.result === 'satisfied').length;
  const failed = applicable.filter((c) => c.result === 'failed').length;
  const notAssessed = applicable.length - satisfied - failed;
  const assessed = satisfied + failed;
  if (assessed === 0) {
    return { state: 'not-assessed', percent: null, satisfied, failed, notAssessed, assessed, reason: 'No applicable control has been assessed' };
  }
  return { state: 'assessed', percent: Math.round((satisfied / assessed) * 100), satisfied, failed, notAssessed, assessed, reason: null };
}

/** Distinct control IDs referenced by evidence records (a reference, not an assessment). */
export function referencedControls(evidence) {
  return new Set((Array.isArray(evidence) ? evidence : []).map((e) => cleanLabel(e?.control)).filter(Boolean)).size;
}

/**
 * Open findings. The current /state contract has no findings entity, so anything other than an
 * array of {status} records yields `available: false` rather than a substituted count.
 */
export function findingsSummary(findings) {
  if (!Array.isArray(findings)) return { available: false, open: null, reason: 'No findings records exist in the current API' };
  return { available: true, open: findings.filter((f) => cleanLabel(f?.status)?.toLowerCase() === 'open').length, reason: null };
}

/**
 * Systems requiring attention, each with the concrete source-backed reasons. A system with no
 * reason is omitted. Ordered by risk severity, then name.
 */
export function attentionList(systems, evidence) {
  const ev = Array.isArray(evidence) ? evidence : [];
  const out = [];
  for (const s of uniqueSystems(systems)) {
    const reasons = [];
    const risk = riskOf(s);
    const status = statusOf(s);
    if (risk === 'Critical' || risk === 'High') reasons.push(`${risk} risk`);
    if (risk === UNASSESSED) reasons.push('Risk not assessed');
    if (status.toLowerCase() !== 'approved') reasons.push(`Status: ${status}`);
    for (const e of ev.filter((x) => x?.system === s.id)) {
      const st = cleanLabel(e?.status) ?? NOT_RECORDED;
      if (st.toLowerCase() !== 'verified') reasons.push(`Evidence ${cleanLabel(e?.id) ?? ''} ${st.toLowerCase()}`.replace(/\s+/g, ' '));
    }
    if (reasons.length) out.push({ system: s, risk, status, reasons });
  }
  return out.sort((a, b) => rank(a.risk) - rank(b.risk) || String(a.system.name).localeCompare(String(b.system.name)));
}

/** Search (name, owner, id) + risk + status filter. 'All' disables a filter. */
export function filterSystems(systems, { search = '', risk = 'All', status = 'All' } = {}) {
  const q = search.trim().toLowerCase();
  return uniqueSystems(systems).filter((s) =>
    (risk === 'All' || riskOf(s) === risk)
    && (status === 'All' || statusOf(s) === status)
    && (!q || `${s.name} ${s.owner} ${s.id}`.toLowerCase().includes(q)));
}

/**
 * Classify an apiRequest('/health') outcome. Only an explicit `status: 'ok'` body counts as
 * connected; anything else is unavailable. Never reports health that was not observed.
 */
export function classifyHealthOutcome(outcome, now = new Date()) {
  const data = outcome && outcome.kind === 'success' ? outcome.data : null;
  if (data && typeof data === 'object' && data.status === 'ok') {
    return {
      state: 'connected',
      mode: typeof data.mode === 'string' ? data.mode : null,
      version: typeof data.version === 'string' ? data.version : null,
      checkedAt: now.toISOString(),
    };
  }
  return { state: 'unavailable', mode: null, version: null, checkedAt: null };
}

/**
 * Data-source provenance. 'demo' only when the backend itself declares a synthetic mode;
 * otherwise 'unverified' — the dashboard never claims live data.
 */
export function detectDataSource(health) {
  if (health && typeof health.mode === 'string' && /synthetic|demo/i.test(health.mode)) {
    return { kind: 'demo', label: 'DEMO DATA', detail: `Synthetic records from the local API (mode: ${health.mode})` };
  }
  return { kind: 'unverified', label: 'SOURCE UNVERIFIED', detail: 'Backend did not declare its data mode; treat records as unverified, not live.' };
}

/**
 * QUICKWIN-02 — risk-assessment events.
 *
 * POST /api/risk/evaluate records exactly one in-memory audit event of type 'RISK' with the
 * server-generated description `<systemId> evaluated: <DECISION>` (server/application/
 * riskEvaluationService.mjs). The event has no structured systemId field and the response carries
 * no event id, so association is derived ONLY from that exact server format, and only for a
 * system id present in the latest /api/state records. Anything else yields null (no invented link).
 */
export const RISK_DECISIONS = ['BLOCKED', 'REVIEW_REQUIRED', 'ELIGIBLE_FOR_APPROVAL'];
const RISK_EVENT_PATTERN = /^(\S+) evaluated: (BLOCKED|REVIEW_REQUIRED|ELIGIBLE_FOR_APPROVAL)$/;

/** @returns {{systemId: string, decision: string} | null} */
export function parseRiskEvent(record) {
  if (!record || record.type !== 'RISK' || typeof record.description !== 'string') return null;
  const m = RISK_EVENT_PATTERN.exec(record.description);
  return m ? { systemId: m[1], decision: m[2] } : null;
}

/** System id an audit record reliably refers to, or null when no known system can be proven. */
export function eventSystemId(record, systems) {
  const parsed = parseRiskEvent(record);
  if (!parsed) return null;
  return uniqueSystems(systems).some((s) => s.id === parsed.systemId) ? parsed.systemId : null;
}

/**
 * The newest ledger event matching a backend-confirmed assessment (same system and decision).
 * Returns null when the latest records contain no such event — callers must then say so rather
 * than display a substitute.
 * @param {ReadonlyArray<{id: string, type: string, description: string, outcome: string, at: string}>} audit
 * @param {{systemId: string, decision: string} | null | undefined} assessment
 */
export function findAssessmentEvent(audit, assessment) {
  if (!assessment || !Array.isArray(audit)) return null;
  const matches = audit.filter((a) => {
    const p = parseRiskEvent(a);
    return p !== null && p.systemId === assessment.systemId && p.decision === assessment.decision;
  });
  if (!matches.length) return null;
  // The server ledger is newest-first; a stable sort by timestamp keeps that order for ties.
  return [...matches].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
}
