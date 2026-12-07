/**
 * QUICKWIN-23 — pure regulatory crosswalk logic: derived reference states, per-crosswalk traceability, per-requirement
 * status, coverage with explicit denominators, literal edition comparison, monitoring conditions and deterministic CSV.
 * No I/O, no clock, no SDK imports. Nothing here determines legal applicability or compliance.
 */
import { COVERAGE_CALCULATION_VERSION, TRACEABILITY_VERSION, COMPARISON_VERSION, SUPPORT_RELATIONSHIPS, LEGAL_FORCE } from '../contracts/regulatoryCrosswalkContract.mjs';
import { csvCell } from './aiLineage.mjs';

export { csvCell };

/** Stored state + edition supersession → displayed reference state. @param {string} stored @param {boolean} editionSuperseded */
export const derivedReferenceState = (stored, editionSuperseded) => (editionSuperseded ? 'SUPERSEDED_REFERENCE' : stored);

/** Legal-force wording is derived from the classification and never supplied. @param {string} classification */
export const legalForceOf = (classification) => LEGAL_FORCE[/** @type {keyof typeof LEGAL_FORCE} */ (classification)] ?? 'Unknown classification';

/**
 * Whether an APPLICABLE_RECORDED disposition is admissible for this reference. Pending, draft and historical material is
 * never existing law; superseded editions are read-only.
 * @param {{ referenceState: string, documentStatus: string, classification: string, editionSuperseded: boolean }} ctx
 * @returns {'OK' | 'NOT_EXISTING_LAW' | 'EDITION_SUPERSEDED'}
 */
export function applicableAdmissible(ctx) {
  if (ctx.editionSuperseded) return 'EDITION_SUPERSEDED';
  if (ctx.referenceState === 'DRAFT_REFERENCE' || ctx.referenceState === 'HISTORICAL_REFERENCE') return 'NOT_EXISTING_LAW';
  if (ctx.documentStatus !== 'CURRENT_REFERENCE' || ctx.classification === 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED') return 'NOT_EXISTING_LAW';
  return 'OK';
}

/** Neutral wording for an applicable disposition: voluntary adoption is never a legal obligation. @param {string} disposition @param {string} classification */
export function dispositionMeaning(disposition, classification) {
  if (disposition !== 'APPLICABLE_RECORDED') return null;
  return classification === 'BINDING_LEGISLATION' ? 'Recorded as applicable by an unverified user — not a legal determination by PRASASTEK AI'
    : classification === 'GOVERNMENT_POLICY_INSTRUMENT' ? 'Recorded as applicable within the instrument’s own scope — not a legal determination by PRASASTEK AI'
      : 'Recorded as adopted (voluntary adoption) — not a legal obligation';
}

/**
 * @typedef {{ evidenceId: string, liveState: string }} EvidenceLinkView
 * @typedef {{ recordType: string, recordId: string, liveState: string }} RecordLinkView
 * @typedef {{ crosswalkId: string, requirementId: string, controlId: string, revision: number, status: string, relationship: string, reviewDisposition: string,
 *   pinnedRequirementRevision: number, editionId: string, controlMappingId: string | null, controlMappingRevision: number | null,
 *   evidenceLinks: EvidenceLinkView[], recordLinks: RecordLinkView[] }} CrosswalkInput
 * @typedef {{ currentRequirementRevision: number, editionSuperseded: boolean, currentMappingId: string | null, currentMappingRevision: number | null }} CrosswalkContext
 */

/** Which pinned references moved since the crosswalk / applicability revision was recorded. @param {CrosswalkInput} c @param {CrosswalkContext} ctx */
export function contextChanges(c, ctx) {
  /** @type {string[]} */
  const changes = [];
  if (ctx.editionSuperseded) changes.push('EDITION_SUPERSEDED');
  if (c.pinnedRequirementRevision !== ctx.currentRequirementRevision) changes.push('REQUIREMENT_REVISED');
  if (c.controlMappingId !== null && (ctx.currentMappingId !== c.controlMappingId || ctx.currentMappingRevision !== c.controlMappingRevision)) changes.push('CONTROL_MAPPING_CHANGED');
  return changes;
}

/**
 * Traceability state of one crosswalk (latest revision); first match wins. Evidence adequacy is never evaluated.
 * @param {CrosswalkInput} c @param {CrosswalkContext} ctx
 */
export function crosswalkTraceability(c, ctx) {
  const changes = contextChanges(c, ctx);
  const links = [...c.evidenceLinks, ...c.recordLinks];
  const unavailable = links.filter((l) => l.liveState !== 'AVAILABLE');
  const state = c.status !== 'ACTIVE' ? 'RETIRED_RECORDED'
    : changes.length ? 'REFERENCE_CONTEXT_CHANGED'
      : unavailable.length ? 'EVIDENCE_UNAVAILABLE'
        : c.reviewDisposition === 'REVIEW_FINDING_RECORDED' ? 'REVIEW_FINDING_RECORDED'
          : c.reviewDisposition === 'NOT_REVIEWED' ? 'MAPPING_NOT_REVIEWED'
            : links.length === 0 ? 'NO_SUPPORTING_EVIDENCE' : 'REVIEWED_WITH_EVIDENCE_REFERENCES';
  const eligible = c.status === 'ACTIVE' && SUPPORT_RELATIONSHIPS.includes(c.relationship) && c.reviewDisposition === 'REVIEW_RECORDED' && changes.length === 0;
  return { state, eligible, contextChanges: changes, linkCount: links.length, unavailableLinks: unavailable.length, evidenceAdequacy: /** @type {const} */ ('NOT_EVALUATED'), traceabilityVersion: TRACEABILITY_VERSION };
}

/**
 * @typedef {{ assessmentId: string, requirementId: string, revision: number, status: string, disposition: string, pinnedRequirementRevision: number, editionId: string }} ApplicabilityInput
 * @typedef {{ crosswalk: CrosswalkInput, trace: ReturnType<typeof crosswalkTraceability> }} TracedCrosswalk
 */
/**
 * Neutral per-requirement status for one AI system. A retired or missing applicability is APPLICABILITY_UNDETERMINED.
 * @param {{ applicability: ApplicabilityInput | null, currentRequirementRevision: number, editionSuperseded: boolean, crosswalks: TracedCrosswalk[] }} x
 */
export function requirementStatus({ applicability, currentRequirementRevision, editionSuperseded, crosswalks }) {
  const a = applicability && applicability.status === 'ACTIVE' ? applicability : null;
  const disposition = a ? a.disposition : 'NOT_ASSESSED';
  const active = crosswalks.filter((x) => x.crosswalk.status === 'ACTIVE');
  const applicabilityOutdated = a !== null && (editionSuperseded || a.pinnedRequirementRevision !== currentRequirementRevision);
  if (applicabilityOutdated) return { status: 'REFERENCE_VERSION_CHANGED', disposition };
  if (disposition === 'NOT_ASSESSED') return { status: 'APPLICABILITY_UNDETERMINED', disposition };
  if (disposition === 'POTENTIALLY_APPLICABLE' || disposition === 'REQUIRES_LEGAL_REVIEW') return { status: 'REVIEW_PENDING', disposition };
  if (disposition === 'NOT_APPLICABLE_RECORDED') return { status: 'NOT_APPLICABLE_RECORDED', disposition };
  if (active.some((x) => x.trace.state === 'REFERENCE_CONTEXT_CHANGED')) return { status: 'REFERENCE_VERSION_CHANGED', disposition };
  const eligible = active.filter((x) => x.trace.eligible);
  if (eligible.some((x) => x.trace.unavailableLinks > 0)) return { status: 'EVIDENCE_UNAVAILABLE', disposition };
  if (eligible.some((x) => x.crosswalk.relationship === 'SUPPORTING_CONTROL')) return { status: 'MAPPED', disposition };
  if (eligible.length) return { status: 'PARTIALLY_MAPPED', disposition };
  if (active.some((x) => SUPPORT_RELATIONSHIPS.includes(x.crosswalk.relationship))) return { status: 'REVIEW_PENDING', disposition };
  return { status: 'UNMAPPED', disposition };
}

/**
 * Coverage within one edition and one AI system. Counts with explicit denominators; never a compliance percentage.
 * @param {Array<{ requirementId: string, status: string, disposition: string, crosswalks: TracedCrosswalk[] }>} rows
 */
export function coverage(rows) {
  const applicable = rows.filter((r) => r.disposition === 'APPLICABLE_RECORDED' && r.status !== 'REFERENCE_VERSION_CHANGED');
  const covered = applicable.filter((r) => r.crosswalks.some((x) => x.trace.eligible));
  const evidenced = applicable.filter((r) => {
    const el = r.crosswalks.filter((x) => x.trace.eligible);
    return el.length > 0 && el.some((x) => x.trace.linkCount > 0) && el.every((x) => x.trace.unavailableLinks === 0);
  });
  const count = (/** @type {string} */ s) => rows.filter((r) => r.status === s).length;
  const determined = applicable.length > 0;
  return {
    calculationVersion: COVERAGE_CALCULATION_VERSION,
    state: determined ? 'DETERMINED' : 'NOT_DETERMINED',
    notDeterminedReason: determined ? null : 'No current requirement in this edition is recorded as applicable for this AI system, so coverage is not determined (it is never shown as 0% or 100%).',
    crosswalkCoverage: { numerator: covered.length, denominator: applicable.length, label: 'Applicable requirements with at least one eligible reviewed control mapping' },
    evidenceReferences: { numerator: evidenced.length, denominator: applicable.length, label: 'Applicable requirements whose eligible mappings have evidence references, all currently available (availability is not adequacy)' },
    counts: {
      requirementsInScope: rows.length, applicableRecorded: rows.filter((r) => r.disposition === 'APPLICABLE_RECORDED').length, notAssessed: count('APPLICABILITY_UNDETERMINED'),
      potentiallyApplicable: rows.filter((r) => r.disposition === 'POTENTIALLY_APPLICABLE' && r.status === 'REVIEW_PENDING').length,
      requiresLegalReview: rows.filter((r) => r.disposition === 'REQUIRES_LEGAL_REVIEW' && r.status === 'REVIEW_PENDING').length,
      notApplicableRecorded: count('NOT_APPLICABLE_RECORDED'), unmapped: count('UNMAPPED'), partiallyMapped: count('PARTIALLY_MAPPED'), mapped: count('MAPPED'),
      mappingReviewPending: rows.filter((r) => r.disposition === 'APPLICABLE_RECORDED' && r.status === 'REVIEW_PENDING').length,
      evidenceUnavailable: count('EVIDENCE_UNAVAILABLE'), referenceVersionChanged: count('REFERENCE_VERSION_CHANGED'),
    },
    interpretation: 'Counts of recorded relationships with explicit denominators. Not a compliance percentage, score, readiness statement or certification. Not-assessed, potentially applicable and legal-review requirements are never counted as satisfied; not-applicable requirements are excluded from the denominator.',
  };
}

const COMPARED_FIELDS = Object.freeze(['sectionReference', 'summary', 'category', 'nature', 'referenceState', 'textProvenance']);
/**
 * Literal comparison of the recorded requirements of two explicitly selected editions, matched by requirement key.
 * @param {Array<Record<string, any>>} fromReqs @param {Array<Record<string, any>>} toReqs @param {Map<string, { applicability: number, crosswalks: number }>} [pinned]
 */
export function compareEditions(fromReqs, toReqs, pinned = new Map()) {
  const from = new Map(fromReqs.map((r) => [String(r.requirementKey), r]));
  const to = new Map(toReqs.map((r) => [String(r.requirementKey), r]));
  const keys = [...new Set([...from.keys(), ...to.keys()])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const rows = keys.map((key) => {
    const f = from.get(key), t = to.get(key);
    // Recorded values only: the derived SUPERSEDED_REFERENCE marker of the earlier edition is not a recorded difference.
    const val = (/** @type {Record<string, any>} */ r, /** @type {string} */ k) => String((k === 'referenceState' ? r.storedReferenceState ?? r.referenceState : r[k]) ?? '');
    const differing = f && t ? COMPARED_FIELDS.filter((k) => val(f, k) !== val(t, k)) : [];
    const result = !f ? 'ONLY_IN_TO_EDITION' : !t ? 'ONLY_IN_FROM_EDITION' : differing.length ? 'RECORDED_FIELDS_DIFFER' : 'RECORDED_FIELDS_IDENTICAL';
    const p = f ? pinned.get(String(f.requirementId)) : undefined;
    return { requirementKey: key, result, differingFields: differing, fromRequirementId: f ? String(f.requirementId) : null, toRequirementId: t ? String(t.requirementId) : null,
      fromSummary: f ? String(f.summary) : null, toSummary: t ? String(t.summary) : null,
      recordsPinnedToFrom: p ?? { applicability: 0, crosswalks: 0 }, migration: 'NOT_PERFORMED' };
  });
  const tally = (/** @type {string} */ k) => rows.filter((r) => r.result === k).length;
  return { comparisonVersion: COMPARISON_VERSION, rows, totals: { identical: tally('RECORDED_FIELDS_IDENTICAL'), differ: tally('RECORDED_FIELDS_DIFFER'), onlyInFrom: tally('ONLY_IN_FROM_EDITION'), onlyInTo: tally('ONLY_IN_TO_EDITION') },
    interpretation: 'Literal comparison of recorded fields matched by requirement identifier. Not a semantic or legal comparison; identical recorded fields do not prove that the source text is unchanged. Applicability and crosswalks recorded against the earlier edition are not migrated.' };
}

/**
 * GMR-REG-001..004 conditions for one AI system. Pure: callers supply the latest records, live link states and which
 * correlation keys already hold an ACTIVE alert (so a downgraded review keeps GMR-REG-002 reported as suspended).
 * @param {{ applicabilities: Array<ApplicabilityInput & { requirementKey: string, documentTitle: string, editionSuperseded: boolean, currentRequirementRevision: number }>,
 *   crosswalks: Array<{ crosswalk: CrosswalkInput, trace: ReturnType<typeof crosswalkTraceability>, requirementKey: string, documentTitle: string }>,
 *   alertActive: (ruleId: string, sourceKey: string) => boolean }} x
 */
export function regulatoryMonitoringResults({ applicabilities, crosswalks, alertActive }) {
  /** @type {Array<{ ruleId: string, sourceKey: string, sourceRecordId: string, sourceRevision: string, title: string, description: string, context: Record<string, any> }>} */
  const results = [];
  const note = 'A recorded traceability gap — not a compliance determination or legal finding.';
  const supportByReq = new Map();
  for (const x of crosswalks) if (x.crosswalk.status === 'ACTIVE' && SUPPORT_RELATIONSHIPS.includes(x.crosswalk.relationship)) supportByReq.set(x.crosswalk.requirementId, true);
  for (const a of applicabilities) {
    if (a.status !== 'ACTIVE') continue;
    const ctx = { assessmentId: a.assessmentId, assessmentRevision: a.revision, requirementId: a.requirementId, requirementKey: a.requirementKey, documentTitle: a.documentTitle, disposition: a.disposition, interpretation: note };
    if (a.disposition === 'APPLICABLE_RECORDED' && !supportByReq.has(a.requirementId)) results.push({ ruleId: 'GMR-REG-001', sourceKey: a.assessmentId, sourceRecordId: a.assessmentId, sourceRevision: `r${a.revision}:no-supporting-crosswalk`,
      title: `Applicable requirement without a control crosswalk: ${a.requirementKey}`,
      description: `${a.documentTitle} ${a.requirementKey} is recorded as applicable (assessment ${a.assessmentId} revision ${a.revision}) but no supporting or partial control crosswalk is recorded for this AI system. ${note}`, context: ctx });
    if (a.disposition === 'REQUIRES_LEGAL_REVIEW') results.push({ ruleId: 'GMR-REG-004', sourceKey: `${a.assessmentId}:legal-review`, sourceRecordId: a.assessmentId, sourceRevision: `r${a.revision}:legal-review`,
      title: `Requirement awaiting legal review: ${a.requirementKey}`,
      description: `${a.documentTitle} ${a.requirementKey} is recorded as requiring legal review (assessment ${a.assessmentId} revision ${a.revision}). PRASASTEK AI does not determine applicability. ${note}`, context: ctx });
    const outdated = a.editionSuperseded || a.pinnedRequirementRevision !== a.currentRequirementRevision;
    if (outdated) results.push({ ruleId: 'GMR-REG-003', sourceKey: `${a.assessmentId}:reference`, sourceRecordId: a.assessmentId, sourceRevision: `r${a.revision}:${a.editionSuperseded ? 'edition-superseded' : `req-r${a.pinnedRequirementRevision}<r${a.currentRequirementRevision}`}`,
      title: `Applicability references an outdated requirement version: ${a.requirementKey}`,
      description: `Assessment ${a.assessmentId} revision ${a.revision} references ${a.editionSuperseded ? 'a superseded edition' : `requirement revision ${a.pinnedRequirementRevision} (current ${a.currentRequirementRevision})`}. It was not migrated; re-assess or retire it. ${note}`, context: { ...ctx, editionSuperseded: a.editionSuperseded } });
  }
  for (const { crosswalk: c, trace, requirementKey, documentTitle } of crosswalks) {
    const ctx = { crosswalkId: c.crosswalkId, crosswalkRevision: c.revision, requirementId: c.requirementId, requirementKey, documentTitle, controlId: c.controlId, relationship: c.relationship, reviewDisposition: c.reviewDisposition, interpretation: note };
    const unavailable = [...c.evidenceLinks.map((l) => ({ ref: l.evidenceId, state: l.liveState })), ...c.recordLinks.map((l) => ({ ref: `${l.recordType}:${l.recordId}`, state: l.liveState }))].filter((l) => l.state !== 'AVAILABLE');
    const reviewed = c.status === 'ACTIVE' && c.reviewDisposition !== 'NOT_REVIEWED';
    const was = alertActive('GMR-REG-002', c.crosswalkId);
    if (unavailable.length && (reviewed || was)) {
      const suspended = !reviewed;
      results.push({ ruleId: 'GMR-REG-002', sourceKey: c.crosswalkId, sourceRecordId: c.crosswalkId, sourceRevision: `r${c.revision}:${unavailable.map((u) => `${u.ref}=${u.state}`).join(',').slice(0, 150)}${suspended ? '|suspended' : ''}`,
        title: `Crosswalk evidence reference unavailable: ${requirementKey} ↔ ${c.controlId}`,
        description: `Crosswalk ${c.crosswalkId} revision ${c.revision} links ${unavailable.length} reference(s) that are not available: ${unavailable.slice(0, 4).map((u) => `${u.ref} ${u.state}`).join('; ')}.${suspended ? ' The crosswalk is no longer an active reviewed mapping; the condition is kept until its latest revision links only available references.' : ''} ${note}`,
        context: { ...ctx, unavailable: unavailable.slice(0, 10), suspended } });
    }
    if (c.status === 'ACTIVE' && trace.contextChanges.length) results.push({ ruleId: 'GMR-REG-003', sourceKey: `${c.crosswalkId}:reference`, sourceRecordId: c.crosswalkId, sourceRevision: `r${c.revision}:${trace.contextChanges.join('+')}`,
      title: `Crosswalk references an outdated version: ${requirementKey} ↔ ${c.controlId}`,
      description: `Crosswalk ${c.crosswalkId} revision ${c.revision}: ${trace.contextChanges.join(', ').toLowerCase().replace(/_/g, ' ')}. Nothing was migrated; review and revise or retire the crosswalk. ${note}`, context: { ...ctx, contextChanges: trace.contextChanges } });
  }
  return results;
}

export const CSV_COLUMNS = Object.freeze(['record_type', 'record_id', 'revision', 'document', 'classification', 'legal_force', 'edition', 'requirement_key', 'requirement_state', 'disposition', 'operator_role',
  'control_id', 'relationship', 'review_disposition', 'traceability_state', 'requirement_status', 'evidence_references', 'record_references', 'declared_reviewer', 'notes']);
/**
 * Deterministic, spreadsheet-safe CSV (UTF-8 BOM, CRLF, every cell quoted, formula prefixes neutralised).
 * @param {{ systemId: string, generatedAt: string, limitations: readonly string[] }} meta @param {Array<Record<string, unknown>>} rows
 */
export function crosswalkCsv(meta, rows) {
  const lines = [CSV_COLUMNS.map(csvCell).join(',')];
  for (const r of rows) lines.push(CSV_COLUMNS.map((c) => csvCell(r[c] ?? '')).join(','));
  lines.push(CSV_COLUMNS.map((c, i) => csvCell(i === 0 ? 'EXPORT' : i === 1 ? meta.systemId : c === 'notes' ? `Generated ${meta.generatedAt}. Not legal advice, not a compliance or conformity statement.` : '')).join(','));
  for (const l of meta.limitations) lines.push(CSV_COLUMNS.map((c, i) => csvCell(i === 0 ? 'LIMITATION' : c === 'notes' ? l : '')).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
