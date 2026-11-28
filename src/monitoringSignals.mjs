/**
 * QUICKWIN-05 — Governance Signals: pure, read-only selectors over records the app already holds.
 *
 * A "signal" here is a DERIVED DEMONSTRATION OBSERVATION over an existing record. It is never a
 * confirmed finding, incident, threat or compliance result. Each signal keeps the record's own
 * recorded value (`recordedStatus`) separate from the derived `classification` below.
 *
 * Deterministic classification rules (the only rules; no scoring, no severity invention):
 *   Evidence record (from /api/state `evidence`), by its recorded `status`, case-insensitive:
 *     'verified'                 -> no signal
 *     'expired'                  -> Needs Attention
 *     'review' | 'needs review'  -> Review
 *     blank / missing            -> Unknown   (recordedStatus 'Not recorded')
 *     any other value            -> Unknown   (value shown verbatim, not interpreted)
 *   Risk-assessment ledger event (type 'RISK', server format `<systemId> evaluated: <DECISION>`):
 *     BLOCKED                    -> Needs Attention
 *     REVIEW_REQUIRED            -> Review
 *     ELIGIBLE_FOR_APPROVAL      -> Information
 *     type 'RISK' in any other format -> Unknown (no decision or system is inferred)
 *   Other ledger events are activity, not signals.
 *
 * Evidence records carry no timestamps, so evidence signals have `observedAt: null` (never "now").
 * A system is linked only when its id is present in the loaded registry (see eventSystemId).
 */
import { cleanLabel, NOT_RECORDED, parseRiskEvent, uniqueSystems } from './pulseMetrics.mjs';

export const SIGNAL_CLASSES = ['Needs Attention', 'Review', 'Information', 'Unknown'];
export const SIGNAL_KINDS = ['evidence', 'assessment'];
export const DEFAULT_SIGNAL_FILTERS = Object.freeze({ search: '', classification: 'All', kind: 'All' });
export const EVIDENCE_SOURCE = 'Evidence record · demo API /api/state (synthetic fixture)';
export const ASSESSMENT_SOURCE = 'Governance event ledger · demo API /api/state (in-memory)';

/** @returns {'Needs Attention' | 'Review' | 'Unknown' | null} null = no signal */
export function classifyEvidenceStatus(status) {
  const s = cleanLabel(status);
  if (s === null) return 'Unknown';
  const k = s.toLowerCase();
  if (k === 'verified') return null;
  if (k === 'expired') return 'Needs Attention';
  if (k === 'review' || k === 'needs review') return 'Review';
  return 'Unknown';
}

/** @returns {'Needs Attention' | 'Review' | 'Information' | 'Unknown'} */
export function classifyAssessmentDecision(decision) {
  if (decision === 'BLOCKED') return 'Needs Attention';
  if (decision === 'REVIEW_REQUIRED') return 'Review';
  if (decision === 'ELIGIBLE_FOR_APPROVAL') return 'Information';
  return 'Unknown';
}

const validTime = (v) => (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()) ? v : null);
const isObj = (v) => typeof v === 'object' && v !== null;

/**
 * Build signals from the latest records. Inputs are treated as untrusted: non-object entries are
 * skipped and missing fields are reported as not recorded, never filled in.
 * @param {{evidence?: unknown, audit?: unknown, systems?: unknown}} records
 */
export function buildGovernanceSignals({ evidence, audit, systems } = {}) {
  const known = new Set(uniqueSystems(Array.isArray(systems) ? systems : []).map((s) => s.id));
  const used = new Set();
  const keyFor = (base) => { let k = base, n = 2; while (used.has(k)) k = `${base}-${n++}`; used.add(k); return k; };
  const out = [];

  for (const e of Array.isArray(evidence) ? evidence : []) {
    if (!isObj(e)) continue;
    const classification = classifyEvidenceStatus(e.status);
    if (classification === null) continue;
    const recordedStatus = cleanLabel(e.status) ?? NOT_RECORDED;
    const recordId = cleanLabel(e.id);
    const rawSystemId = cleanLabel(e.system);
    out.push({
      key: keyFor('ev-' + (recordId ?? 'unidentified')),
      kind: 'evidence',
      classification,
      title: `Evidence status recorded as ${recordedStatus}`,
      detail: cleanLabel(e.name) ?? NOT_RECORDED,
      recordId,
      recordedStatus,
      rawSystemId,
      systemId: rawSystemId !== null && known.has(rawSystemId) ? rawSystemId : null,
      source: EVIDENCE_SOURCE,
      observedAt: null,
    });
  }

  for (const a of Array.isArray(audit) ? audit : []) {
    if (!isObj(a) || a.type !== 'RISK') continue;
    const parsed = parseRiskEvent(a);
    const recordId = cleanLabel(a.id);
    out.push({
      key: keyFor('evt-' + (recordId ?? 'unidentified')),
      kind: 'assessment',
      classification: classifyAssessmentDecision(parsed?.decision),
      title: parsed ? `Risk assessment recorded ${parsed.decision}` : 'Risk assessment event in an unrecognized format',
      detail: cleanLabel(a.description) ?? NOT_RECORDED,
      recordId,
      recordedStatus: parsed ? parsed.decision : NOT_RECORDED,
      rawSystemId: parsed ? parsed.systemId : null,
      systemId: parsed && known.has(parsed.systemId) ? parsed.systemId : null,
      source: ASSESSMENT_SOURCE,
      observedAt: validTime(a.at),
    });
  }
  return out;
}

/**
 * Search (record id, title, detail, recorded status, system id or registered name) plus exact
 * classification and kind filters. 'All' disables a filter.
 * @param {ReadonlyArray<any>} signals
 * @param {{search?: string, classification?: string, kind?: string}} filters
 * @param {(id: string) => string | null} [systemName]
 */
export function filterSignals(signals, { search = '', classification = 'All', kind = 'All' } = {}, systemName = () => null) {
  const q = search.trim().toLowerCase();
  return (Array.isArray(signals) ? signals : []).filter((s) =>
    (classification === 'All' || s.classification === classification)
    && (kind === 'All' || s.kind === kind)
    && (!q || [s.recordId, s.title, s.detail, s.recordedStatus, s.rawSystemId, s.systemId ? systemName(s.systemId) : null]
      .filter(Boolean).join(' ').toLowerCase().includes(q)));
}

/**
 * Separate, non-combined summary counts. Evidence figures count evidence records; the assessment
 * figure counts ledger events. They are different measurement types and are never summed.
 */
export function signalSummary(signals, evidence) {
  const list = Array.isArray(signals) ? signals : [];
  return {
    evidenceSignals: list.filter((s) => s.kind === 'evidence').length,
    evidenceTotal: (Array.isArray(evidence) ? evidence : []).filter(isObj).length,
    assessmentEvents: list.filter((s) => s.kind === 'assessment').length,
  };
}
