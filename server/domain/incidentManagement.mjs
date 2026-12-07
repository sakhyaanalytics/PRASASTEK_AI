/**
 * QUICKWIN-24 — pure incident-management domain logic (no I/O, no SDK imports).
 *
 *   - lifecycle: one controlled step forward at a time; re-triage returns to TRIAGED; only CLOSED can be reopened;
 *   - closure prerequisites are evaluated from stored facts and reported item by item (never silently waived);
 *   - overview counts are plain counts with their stated denominator — UNDETERMINED is its own value, never hidden;
 *   - GMR-INC monitoring conditions are derived from recorded dates and states only; missing information never
 *     clears an active condition (it is kept as "suspended");
 *   - nothing here infers severity, classification, causality, legal relevance or reporting deadlines.
 */
import { STATUSES, SEVERITIES, CLASSIFICATIONS, OPEN_ACTION_STATUSES, REPORTING_CONCLUDED } from '../contracts/incidentManagementContract.mjs';
import { csvCell } from './aiLineage.mjs';

export { csvCell };
const FORWARD = Object.freeze({ REPORTED: 'TRIAGED', TRIAGED: 'INVESTIGATING', INVESTIGATING: 'RESPONSE_IN_PROGRESS', RESPONSE_IN_PROGRESS: 'RECOVERING', RECOVERING: 'POST_INCIDENT_REVIEW', POST_INCIDENT_REVIEW: 'CLOSED' });
const RETRIAGE_FROM = Object.freeze(['INVESTIGATING', 'RESPONSE_IN_PROGRESS', 'RECOVERING', 'POST_INCIDENT_REVIEW']);

/**
 * Kind of a requested status change, or null when it is not allowed. CLOSED is reached only through closure.
 * @param {string} from @param {string} to @returns {'FORWARD' | 'RETRIAGE' | 'REOPEN' | 'CLOSE' | null}
 */
export function transitionKind(from, to) {
  if (!STATUSES.includes(from) || !STATUSES.includes(to) || from === to) return null;
  if (from === 'CLOSED') return to === 'INVESTIGATING' ? 'REOPEN' : null;
  if (/** @type {Record<string, string>} */ (FORWARD)[from] === to) return to === 'CLOSED' ? 'CLOSE' : 'FORWARD';
  if (to === 'TRIAGED' && RETRIAGE_FROM.includes(from)) return 'RETRIAGE';
  return null;
}
/** Statuses reachable from `from` through the transitions request (closure excluded). @param {string} from */
export const allowedTransitions = (from) => STATUSES.filter((to) => { const k = transitionKind(from, to); return k === 'FORWARD' || k === 'RETRIAGE' || k === 'REOPEN'; });

/**
 * Prerequisites of a forward transition that depend on recorded facts.
 * @param {{ from: string, to: string, assignedOwner: string | null }} x @returns {string[]} unmet prerequisite messages
 */
export function transitionPrerequisites({ from, to, assignedOwner }) {
  const unmet = [];
  if (from === 'REPORTED' && to === 'TRIAGED' && !assignedOwner) unmet.push('Record the responsible owner during triage before marking the incident TRIAGED.');
  return unmet;
}

/**
 * Closure prerequisites, item by item. Open actions must each be disposed exactly once; evidence is either an admissible
 * linked evidence record or a documented exception — missing evidence is never represented as complete.
 * @param {{ status: string, postReviewRevision: number, openActionIds: string[], dispositions: Array<{ actionId: string }>, admissibleEvidenceCount: number, evidenceException: string | null }} x
 * @returns {{ met: boolean, unmet: Array<{ key: string, message: string }>, evidenceBasisState: 'EVIDENCE_LINKED' | 'EXCEPTION_DOCUMENTED' | null }}
 */
export function closurePrerequisites({ status, postReviewRevision, openActionIds, dispositions, admissibleEvidenceCount, evidenceException }) {
  /** @type {Array<{ key: string, message: string }>} */
  const unmet = [];
  if (status !== 'POST_INCIDENT_REVIEW') unmet.push({ key: 'status', message: `An incident is closed from POST_INCIDENT_REVIEW (current status ${status}).` });
  if (postReviewRevision < 1) unmet.push({ key: 'postIncidentReview', message: 'Record a post-incident review before closing.' });
  const open = new Set(openActionIds);
  const disposed = new Set(dispositions.map((d) => d.actionId));
  const missing = [...open].filter((id) => !disposed.has(id)).sort();
  const extra = [...disposed].filter((id) => !open.has(id)).sort();
  if (missing.length) unmet.push({ key: 'actionDispositions', message: `Record a disposition for each open response action: ${missing.join(', ')}.` });
  if (extra.length) unmet.push({ key: 'actionDispositions', message: `Only open response actions are disposed at closure (not open: ${extra.join(', ')}).` });
  const evidenceBasisState = admissibleEvidenceCount > 0 ? 'EVIDENCE_LINKED' : evidenceException ? 'EXCEPTION_DOCUMENTED' : null;
  if (!evidenceBasisState) unmet.push({ key: 'evidenceException', message: 'Link at least one admissible evidence record, or document why supporting evidence is unavailable (evidence exception).' });
  return { met: unmet.length === 0, unmet, evidenceBasisState };
}

/**
 * Items that remain unresolved when an incident is closed (recorded with the closure; closure does not resolve them).
 * @param {{ openActionIds: string[], investigationStatus: string, regulatoryReviewRequired: boolean, reportingConcluded: boolean, rootCauseState: string | null }} x
 */
export function unresolvedItems({ openActionIds, investigationStatus, regulatoryReviewRequired, reportingConcluded, rootCauseState }) {
  const out = [];
  if (openActionIds.length) out.push(`${openActionIds.length} response action(s) remain open (disposed at closure, not completed).`);
  if (investigationStatus !== 'CONCLUDED_RECORDED') out.push(`Investigation status is ${investigationStatus}, not CONCLUDED_RECORDED.`);
  if (regulatoryReviewRequired && !reportingConcluded) out.push('A regulatory reporting review is marked as required and no concluded human review is recorded.');
  if (rootCauseState !== 'CONCLUSION_RECORDED') out.push(`Root cause: ${rootCauseState ?? 'NOT_DETERMINED'} (no recorded causal conclusion).`);
  return out;
}

/** Whether any recorded reporting review concluded (latest review per reference). @param {Array<{ requirementId: string | null, disposition: string, seq: number }>} reviews */
export function reportingConcluded(reviews) {
  /** @type {Map<string, { disposition: string, seq: number }>} */
  const latest = new Map();
  for (const r of reviews) { const k = r.requirementId ?? '-'; const p = latest.get(k); if (!p || r.seq > p.seq) latest.set(k, r); }
  return [...latest.values()].some((r) => REPORTING_CONCLUDED.includes(r.disposition));
}

/**
 * Counts with stated denominators. Every incident is counted once under each dimension; UNDETERMINED is a value.
 * @param {Array<{ status: string, severity: string, classification: string }>} incidents
 */
export function overviewCounts(incidents) {
  const by = (/** @type {readonly string[]} */ values, /** @type {'status' | 'severity' | 'classification'} */ k) => Object.fromEntries(values.map((v) => [v, incidents.filter((i) => i[k] === v).length]));
  const open = incidents.filter((i) => i.status !== 'CLOSED').length;
  return { denominator: incidents.length, denominatorMeaning: 'incident records in which this AI system is the primary or an explicitly linked affected system', open, closed: incidents.length - open,
    byStatus: by(STATUSES, 'status'), bySeverity: by(SEVERITIES, 'severity'), byClassification: by(CLASSIFICATIONS, 'classification'),
    undeterminedSeverity: incidents.filter((i) => i.severity === 'UNDETERMINED').length };
}

/**
 * GMR-INC-001..003 conditions for the incidents whose PRIMARY system is being evaluated.
 *   001 — an incident still REPORTED after its recorded triage due date;
 *   002 — an open response action after its recorded target date (whatever the incident status: closure does not complete it);
 *   003 — an incident marked for regulatory reporting review with no concluded recorded human review (closure does not conclude it).
 * Missing information never clears an active condition: when the date is removed while the alert is active, the condition is kept ("suspended").
 * @param {{ incidents: Array<Record<string, any>>, actions: Array<Record<string, any>>, reviews: Array<{ incidentId: string, requirementId: string | null, disposition: string, seq: number }>, today: string,
 *   alertActive: (ruleId: string, sourceKey: string) => boolean }} x
 */
export function incidentMonitoringResults({ incidents, actions, reviews, today, alertActive }) {
  /** @type {Array<{ ruleId: string, sourceKey: string, sourceRecordId: string, sourceRevision: string, title: string, description: string, context: Record<string, any> }>} */
  const results = [];
  const note = 'A recorded incident-management condition — not a determination that an incident occurred, a legal obligation exists or a deadline applies.';
  const byId = new Map(incidents.map((i) => [i.incidentId, i]));
  for (const i of incidents) {
    const ctx = { incidentId: i.incidentId, incidentRevision: i.revision, incidentStatus: i.status, recordedSeverity: i.severity, interpretation: note };
    const key1 = `${i.incidentId}:triage`;
    const overdue = i.status === 'REPORTED' && i.triageDueOn && i.triageDueOn < today;
    const suspended1 = !overdue && i.status === 'REPORTED' && !i.triageDueOn && alertActive('GMR-INC-001', key1);
    if (overdue || suspended1) results.push({ ruleId: 'GMR-INC-001', sourceKey: key1, sourceRecordId: i.incidentId, sourceRevision: `r${i.revision}:${overdue ? `due-${i.triageDueOn}` : 'due-removed'}${suspended1 ? '|suspended' : ''}`,
      title: `Incident awaiting triage after its recorded due date: ${i.title}`,
      description: `Incident ${i.incidentId} (revision ${i.revision}) is still REPORTED${overdue ? ` and its recorded triage due date ${i.triageDueOn} has passed` : '; its triage due date was removed while this condition was active, so the condition is kept until the incident is triaged'}. ${note}`,
      context: { ...ctx, triageDueOn: i.triageDueOn ?? null, suspended: suspended1 } });
    const key3 = `${i.incidentId}:reporting`;
    if (i.regulatoryReviewRequired && !reportingConcluded(reviews.filter((r) => r.incidentId === i.incidentId))) results.push({ ruleId: 'GMR-INC-003', sourceKey: key3, sourceRecordId: i.incidentId, sourceRevision: `r${i.revision}:reporting-review-open`,
      title: `Regulatory reporting review marked as required: ${i.title}`,
      description: `Incident ${i.incidentId} is marked for a regulatory reporting review and no concluded human review (NOT_RELEVANT_RECORDED or REVIEW_COMPLETED_RECORDED) is recorded${i.status === 'CLOSED' ? ' (the incident is closed; closure does not conclude the review)' : ''}. PRASASTEK AI does not determine reporting obligations or deadlines. ${note}`,
      context: { ...ctx, regulatoryReviewRequired: true } });
  }
  for (const a of actions) {
    const inc = byId.get(a.incidentId);
    if (!inc) continue;
    const key = a.actionId;
    const open = OPEN_ACTION_STATUSES.includes(a.status);
    const late = open && a.targetDate && a.targetDate < today;
    const suspended = open && !a.targetDate && alertActive('GMR-INC-002', key);
    if (late || suspended) results.push({ ruleId: 'GMR-INC-002', sourceKey: key, sourceRecordId: a.actionId, sourceRevision: `r${a.revision}:${late ? `target-${a.targetDate}` : 'target-removed'}:${a.status}${suspended ? '|suspended' : ''}`,
      title: `Open response action after its recorded target date: ${String(a.actionType).toLowerCase().replace(/_/g, ' ')}`,
      description: `Action ${a.actionId} (revision ${a.revision}, ${a.status}) of incident ${a.incidentId}${late ? ` has a recorded target date ${a.targetDate} that has passed` : ' had its target date removed while this condition was active; it is kept until the action is recorded as completed or cancelled'}${inc.status === 'CLOSED' ? ' (the incident is closed; closure does not complete open actions)' : ''}. ${note}`,
      context: { incidentId: a.incidentId, actionId: a.actionId, actionRevision: a.revision, actionStatus: a.status, actionType: a.actionType, targetDate: a.targetDate ?? null, incidentStatus: inc.status, suspended, interpretation: note } });
  }
  return results;
}

export const CSV_COLUMNS = Object.freeze(['record_type', 'record_id', 'revision', 'recorded_at', 'status', 'classification', 'severity', 'category_or_type', 'relationship', 'source_type', 'source_id',
  'source_system_id', 'source_revision_at_link', 'live_state', 'owner_or_actor', 'target_or_review_date', 'text', 'notes']);
/**
 * Deterministic CSV (UTF-8 with BOM, CRLF): header comment rows, one header row, data rows. Every cell is quoted and
 * formula-leading characters are neutralised.
 * @param {{ incidentId: string, systemId: string, generatedAt: string, limitations: readonly string[] }} meta @param {Array<Record<string, unknown>>} rows
 */
export function incidentCsv(meta, rows) {
  const lines = [
    [csvCell('# PRASASTEK AI incident export'), csvCell(`incident ${meta.incidentId}`), csvCell(`primary system ${meta.systemId}`), csvCell(`generated ${meta.generatedAt}`)].join(','),
    ...meta.limitations.map((l) => [csvCell('# limitation'), csvCell(l)].join(',')),
    CSV_COLUMNS.map(csvCell).join(','),
    ...rows.map((r) => CSV_COLUMNS.map((c) => csvCell(r[c])).join(',')),
  ];
  return '﻿' + lines.join('\r\n') + '\r\n';
}
