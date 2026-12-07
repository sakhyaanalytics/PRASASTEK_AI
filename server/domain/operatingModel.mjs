/**
 * QUICKWIN-25 — pure governance operating-model domain logic (no I/O, no SDK imports).
 *
 *   - status changes follow small explicit transition tables; prerequisites are reported item by item;
 *   - the responsibility matrix is CLASSIFIED (never resolved): conflicts stay visible, inactive roles never count;
 *   - the QW11 owner comparison is informational text comparison only — no record is changed;
 *   - dates are UTC calendar dates; a missing date is NOT_SCHEDULED, never overdue and never "on time";
 *   - metrics are counts with a stated population; a ratio is NOT_DETERMINED when its denominator is zero;
 *   - GMR-OPS conditions never clear because information went missing (kept as "suspended").
 * Nothing here authorizes, approves, certifies, scores effectiveness or determines organisational authority.
 */
import { GOVERNANCE_ACTIVITIES, OWNERSHIP_ACTIVITY, OPEN_ACTION_STATUSES, OPEN_ESCALATION_STATUSES, TERMINAL_SESSION_STATUSES, normalizeKey } from '../contracts/operatingModelContract.mjs';
import { csvCell } from './aiLineage.mjs';

export { csvCell };

// ---- transitions ------------------------------------------------------------------------------------------------
const SESSION_NEXT = Object.freeze({ PLANNED: ['IN_PROGRESS', 'CANCELLED_WITH_REASON'], IN_PROGRESS: ['OUTCOME_RECORDED', 'CANCELLED_WITH_REASON'] });
const ESCALATION_NEXT = Object.freeze({
  OPEN: ['UNDER_REVIEW', 'REFERRED', 'RESPONSE_RECORDED', 'CLOSED_RECORDED'], UNDER_REVIEW: ['REFERRED', 'RESPONSE_RECORDED', 'CLOSED_RECORDED'],
  REFERRED: ['UNDER_REVIEW', 'RESPONSE_RECORDED', 'CLOSED_RECORDED'], RESPONSE_RECORDED: ['UNDER_REVIEW', 'CLOSED_RECORDED'],
});
const ACTION_NEXT = Object.freeze({
  NOT_STARTED: ['IN_PROGRESS', 'BLOCKED', 'COMPLETED_RECORDED', 'CANCELLED_WITH_REASON'], IN_PROGRESS: ['BLOCKED', 'COMPLETED_RECORDED', 'CANCELLED_WITH_REASON'],
  BLOCKED: ['IN_PROGRESS', 'COMPLETED_RECORDED', 'CANCELLED_WITH_REASON'],
});
const TABLES = Object.freeze({ session: SESSION_NEXT, escalation: ESCALATION_NEXT, action: ACTION_NEXT });
/** Statuses reachable in one step (empty for terminal statuses). @param {'session' | 'escalation' | 'action'} kind @param {string} from @returns {string[]} */
export const allowedTransitions = (kind, from) => [...(/** @type {Record<string, string[]>} */ (TABLES[kind])[from] ?? [])];
/** @param {'session' | 'escalation' | 'action'} kind @param {string} from */
export const isTerminal = (kind, from) => allowedTransitions(kind, from).length === 0;

/**
 * Prerequisites of a status change, evaluated on the MERGED state of the revision (current values plus changes).
 * @param {'session' | 'escalation' | 'action'} kind @param {string} to @param {Record<string, any>} merged @param {{ currentOutcomes?: number }} [facts]
 * @returns {Array<{ key: string, message: string }>}
 */
export function transitionPrerequisites(kind, to, merged, facts = {}) {
  const unmet = [];
  const need = (/** @type {string} */ key, /** @type {string} */ message) => { if (!merged[key]) unmet.push({ key, message }); };
  if (kind === 'session') {
    if (to === 'OUTCOME_RECORDED') {
      if (!(facts.currentOutcomes ?? 0)) unmet.push({ key: 'outcomes', message: 'Record at least one outcome before marking the session OUTCOME_RECORDED.' });
      need('actualDate', 'Record the date the session took place.');
      need('discussionSummary', 'Record a short discussion summary (structured minutes).');
    }
    if (to === 'CANCELLED_WITH_REASON') need('cancellationReason', 'Record why the session was cancelled.');
  }
  if (kind === 'escalation') {
    if (to === 'REFERRED') need('referredTo', 'Record where the escalation was referred (declared).');
    if (to === 'RESPONSE_RECORDED') need('response', 'Record the response received.');
    if (to === 'CLOSED_RECORDED') need('dispositionRationale', 'Record the resolution or disposition rationale.');
  }
  if (kind === 'action') {
    if (to === 'COMPLETED_RECORDED') need('completionRationale', 'Record a completion rationale (declared; completion is not validated).');
    if (to === 'BLOCKED' || to === 'CANCELLED_WITH_REASON') need('statusReason', `Record why the action is ${to === 'BLOCKED' ? 'blocked' : 'cancelled'}.`);
  }
  return unmet;
}

// ---- responsibility matrix --------------------------------------------------------------------------------------
/**
 * Classify every (scope, activity) cell of the population. Active assignments to INACTIVE roles are listed but never
 * counted. Conflicts (two or more Accountable) are shown, never resolved.
 * @param {{ scopes: string[], roles: Map<string, { roleId: string, title: string, status: string, declaredAssignee: string | null }>,
 *   assignments: Array<{ assignmentId: string, activity: string, scopeKey: string, roleId: string, raci: string, revision: number }> }} x
 */
export function accountabilityMatrix({ scopes, roles, assignments }) {
  const cells = [];
  for (const scopeKey of scopes) {
    for (const activity of GOVERNANCE_ACTIVITIES) {
      const here = assignments.filter((a) => a.scopeKey === scopeKey && a.activity === activity);
      const entry = (/** @type {typeof here[number]} */ a) => { const r = roles.get(a.roleId); return { assignmentId: a.assignmentId, roleId: a.roleId, roleTitle: r?.title ?? null, roleStatus: r?.status ?? 'NOT_FOUND',
        declaredAssignee: r?.declaredAssignee ?? null, identity: 'DECLARED_IDENTITY_UNVERIFIED', raci: a.raci, revision: a.revision }; };
      const counted = here.filter((a) => roles.get(a.roleId)?.status === 'ACTIVE');
      const by = (/** @type {string} */ code) => counted.filter((a) => a.raci === code).map(entry);
      const accountable = by('A');
      const state = accountable.length === 1 ? 'ACCOUNTABLE_RECORDED' : accountable.length > 1 ? 'CONFLICTING_ACCOUNTABLE' : counted.length ? 'NO_ACCOUNTABLE_RECORDED' : 'NOT_CONFIGURED';
      cells.push({ scopeKey, activity, state, accountable, responsible: by('R'), consulted: by('C'), informed: by('I'),
        inactiveRoleAssignments: here.filter((a) => roles.get(a.roleId)?.status !== 'ACTIVE').map(entry) });
    }
  }
  return cells;
}

/**
 * Informational comparison of the declared Accountable assignee for AI system registration & ownership with the QW11
 * recorded owner. Text comparison only (case / space-insensitive); neither record is changed.
 * @param {Array<{ systemId: string, name: string, owner: string, lifecycleStage: string }>} systems @param {ReturnType<typeof accountabilityMatrix>} cells
 */
export function ownershipComparison(systems, cells) {
  return systems.map((s) => {
    const cell = cells.find((c) => c.scopeKey === s.systemId && c.activity === OWNERSHIP_ACTIVITY);
    const acc = cell?.accountable ?? [];
    const assignee = acc.length === 1 ? acc[0].declaredAssignee : null;
    const state = !cell || cell.state === 'NOT_CONFIGURED' || cell.state === 'NO_ACCOUNTABLE_RECORDED' ? 'NO_ACCOUNTABLE_RECORDED'
      : cell.state === 'CONFLICTING_ACCOUNTABLE' ? 'CONFLICTING_ACCOUNTABLE'
        : !assignee ? 'ACCOUNTABLE_ASSIGNEE_NOT_DECLARED'
          : normalizeKey(assignee) === normalizeKey(s.owner) ? 'DECLARED_NAMES_MATCH' : 'DECLARED_NAMES_DIFFER';
    return { systemId: s.systemId, systemName: s.name, lifecycleStage: s.lifecycleStage, qw11Owner: s.owner, qw11OwnerAuthority: 'AUTHORITATIVE_SYSTEM_RECORD', accountableAssignee: assignee,
      accountableRoleIds: acc.map((a) => a.roleId), state, gap: state !== 'DECLARED_NAMES_MATCH', qw11OwnerChanged: false,
      note: state === 'DECLARED_NAMES_MATCH' ? 'Declared names match as text; neither identity is verified.' : 'Shown as a governance gap. The QW11 owner is unchanged; reconcile through the AI Registry if appropriate.' };
  });
}

// ---- schedules ----------------------------------------------------------------------------------------------------
/**
 * Due state of a schedule's current cycle against the evaluation-as-of date.
 * @param {{ status: string, nextReviewDate: string | null }} schedule @param {Array<{ status: string, scheduleCycleDate: string | null }>} sessions sessions created from this schedule @param {string} asOf
 */
export function scheduleDueState(schedule, sessions, asOf) {
  if (schedule.status !== 'ACTIVE') return 'INACTIVE';
  const d = schedule.nextReviewDate;
  if (!d) return 'NOT_SCHEDULED';
  const cycle = sessions.filter((s) => s.scheduleCycleDate === d);
  if (cycle.some((s) => s.status === 'OUTCOME_RECORDED')) return 'OUTCOME_RECORDED_FOR_CYCLE';
  if (cycle.some((s) => s.status === 'CANCELLED_WITH_REASON')) return 'CANCELLED_FOR_CYCLE';
  return d < asOf ? 'OVERDUE' : d === asOf ? 'DUE_TODAY' : 'UPCOMING';
}
/** @param {{ status: string, dueDate: string | null }} a @param {string} asOf */
export const actionDueState = (a, asOf) => (!OPEN_ACTION_STATUSES.includes(a.status) ? 'CLOSED_RECORDED' : !a.dueDate ? 'NOT_SCHEDULED' : a.dueDate < asOf ? 'OVERDUE' : a.dueDate === asOf ? 'DUE_TODAY' : 'UPCOMING');
/** @param {{ status: string, targetReviewDate: string | null }} e @param {string} asOf */
export const escalationDueState = (e, asOf) => (!OPEN_ESCALATION_STATUSES.includes(e.status) ? 'CLOSED_RECORDED' : !e.targetReviewDate ? 'NOT_SCHEDULED' : e.targetReviewDate < asOf ? 'PAST_TARGET' : 'WITHIN_TARGET');

// ---- metrics ------------------------------------------------------------------------------------------------------
/** @param {number} n @param {number} d @param {string} population @param {string} [note] */
const ratio = (n, d, population, note) => ({ count: n, denominator: d, value: d > 0 ? `${n} of ${d}` : 'NOT_DETERMINED', population, ...(note ? { note } : {}) });
/**
 * Factual operating metrics. Every figure is a count with its population; nothing is a score.
 * @param {{ asOf: string, roles: Array<{ status: string }>, cells: ReturnType<typeof accountabilityMatrix>, ownership: ReturnType<typeof ownershipComparison>, forums: Array<{ status: string }>,
 *   schedules: Array<{ dueState: string }>, sessions: Array<{ status: string }>, outcomes: Array<{ outcomeType: string, superseded: boolean }>,
 *   escalations: Array<{ status: string, targetReviewDate: string | null }>, actions: Array<{ status: string, dueDate: string | null }>, sourcesAvailable: boolean }} x
 */
export function operatingMetrics({ asOf, roles, cells, ownership, forums, schedules, sessions, outcomes, escalations, actions, sourcesAvailable }) {
  const count = (/** @type {Array<any>} */ xs, /** @type {(x: any) => boolean} */ f) => xs.filter(f).length;
  const st = (/** @type {string} */ s) => count(cells, (c) => c.state === s);
  const openEsc = escalations.filter((e) => OPEN_ESCALATION_STATUSES.includes(e.status));
  const openAct = actions.filter((a) => OPEN_ACTION_STATUSES.includes(a.status));
  const nd = (/** @type {Record<string, any>} */ m) => (sourcesAvailable ? m : { ...m, value: 'NOT_DETERMINED', note: 'A source could not be read; nothing is reported as complete.' });
  return {
    asOf,
    activeRoles: ratio(count(roles, (r) => r.status === 'ACTIVE'), roles.length, 'Recorded governance roles (active of all recorded).'),
    accountabilityAssigned: nd(ratio(st('ACCOUNTABLE_RECORDED'), cells.length, 'Matrix cells: the enterprise scope plus each AI-system scope with a recorded role or assignment, × 10 defined activities.',
      'Exactly one active Accountable role recorded. Recorded accountability, not verified authority.')),
    accountabilityMissing: nd(ratio(st('NO_ACCOUNTABLE_RECORDED') + st('NOT_CONFIGURED'), cells.length, 'Same matrix cells.',
      `${st('NO_ACCOUNTABLE_RECORDED')} with participants but no Accountable; ${st('NOT_CONFIGURED')} with no assignment at all. Neither is counted as covered.`)),
    accountabilityConflicts: nd(ratio(st('CONFLICTING_ACCOUNTABLE'), cells.length, 'Same matrix cells.', 'Two or more active Accountable roles; shown, never resolved automatically.')),
    ownershipGaps: nd(ratio(count(ownership, (o) => o.gap), ownership.length, 'AI-system scopes in the matrix population, compared with their QW11 recorded owner.')),
    activeForums: ratio(count(forums, (f) => f.status === 'ACTIVE'), forums.length, 'Recorded governance forums (a record is not proof of a constituted committee).'),
    overdueOversight: nd(ratio(count(schedules, (s) => s.dueState === 'OVERDUE'), count(schedules, (s) => s.dueState !== 'INACTIVE'), 'Active oversight schedules.',
      `${count(schedules, (s) => s.dueState === 'NOT_SCHEDULED')} have no next review date (NOT_SCHEDULED — not counted as overdue or on time).`)),
    plannedSessions: ratio(count(sessions, (s) => s.status === 'PLANNED' || s.status === 'IN_PROGRESS'), sessions.length, 'Recorded oversight sessions (planned or in progress of all).'),
    sessionsWithOutcomes: ratio(count(sessions, (s) => s.status === 'OUTCOME_RECORDED'), sessions.length, 'Recorded oversight sessions.',
      `${count(outcomes, (o) => !o.superseded)} current recorded outcome(s); recommendations are not approvals.`),
    openEscalations: ratio(openEsc.length, escalations.length, 'Recorded escalations (OPEN, UNDER_REVIEW, REFERRED or RESPONSE_RECORDED of all).',
      `${count(openEsc, (e) => e.targetReviewDate && e.targetReviewDate < asOf)} past their target review date; ${count(openEsc, (e) => !e.targetReviewDate)} without a target date.`),
    openActions: ratio(openAct.length, actions.length, 'Recorded governance follow-up actions (open of all).'),
    overdueActions: nd(ratio(count(openAct, (a) => a.dueDate && a.dueDate < asOf), openAct.length, 'Open governance follow-up actions.',
      `${count(openAct, (a) => !a.dueDate)} open action(s) have no due date (NOT_SCHEDULED — not counted as on time).`)),
    awaitingHumanReview: ratio(count(escalations, (e) => e.status === 'OPEN' || e.status === 'RESPONSE_RECORDED') + count(outcomes, (o) => !o.superseded && o.outcomeType === 'ADDITIONAL_REVIEW_REQUESTED'),
      escalations.length + count(outcomes, (o) => !o.superseded), 'Escalations not yet picked up (OPEN) or with a response awaiting disposition (RESPONSE_RECORDED), plus current outcomes requesting additional review — of all escalations and current outcomes.'),
    noScoreComputed: 'No governance-effectiveness, compliance or readiness score is computed. A recorded role, meeting or outcome does not show that governance is operating effectively.',
  };
}

// ---- monitoring ---------------------------------------------------------------------------------------------------
/**
 * GMR-OPS-001..004 conditions for records SCOPED to one registered AI system. Missing information never clears an
 * active condition: a removed date or an emptied matrix cell keeps it ("suspended").
 * @param {{ systemId: string, today: string, cells: ReturnType<typeof accountabilityMatrix>, schedules: Array<Record<string, any>>, escalations: Array<Record<string, any>>,
 *   actions: Array<Record<string, any>>, alertActive: (ruleId: string, sourceKey: string) => boolean }} x
 */
export function operatingModelMonitoringResults({ systemId, today, cells, schedules, escalations, actions, alertActive }) {
  /** @type {Array<{ ruleId: string, sourceKey: string, sourceRecordId: string, sourceRevision: string, title: string, description: string, context: Record<string, any> }>} */
  const results = [];
  const note = 'A recorded operating-model condition — not a compliance finding, not a determination of organisational authority and not a measure of governance effectiveness.';
  for (const c of cells.filter((x) => x.scopeKey === systemId)) {
    const key = `${c.activity}:accountable`;
    const gap = c.state === 'NO_ACCOUNTABLE_RECORDED';
    const suspended = !gap && c.state === 'NOT_CONFIGURED' && alertActive('GMR-OPS-001', key);
    if (!gap && !suspended) continue;
    const members = [...c.responsible, ...c.consulted, ...c.informed, ...c.inactiveRoleAssignments].map((m) => `${m.assignmentId}r${m.revision}`).sort().join(',');
    results.push({ ruleId: 'GMR-OPS-001', sourceKey: key, sourceRecordId: c.activity, sourceRevision: `${gap ? 'no-accountable' : 'cell-emptied|suspended'}:${members || 'none'}`.slice(0, 200),
      title: `No accountable role recorded: ${c.activity.toLowerCase().replace(/_/g, ' ')}`,
      description: gap ? `The governance activity ${c.activity} has recorded responsibility assignments for this AI system but no ACTIVE Accountable role${c.inactiveRoleAssignments.length ? ' (an Accountable assignment to an inactive role does not count)' : ''}. ${note}`
        : `Every assignment of ${c.activity} for this AI system was withdrawn while this condition was active; it is kept until an Accountable role is recorded. ${note}`,
      context: { activity: c.activity, scopeKey: c.scopeKey, accountabilityState: c.state, suspended, assignmentIds: [...c.responsible, ...c.consulted, ...c.informed].map((m) => m.assignmentId), interpretation: note } });
  }
  for (const s of schedules) {
    const key = s.scheduleId;
    const overdue = s.dueState === 'OVERDUE';
    const suspended = !overdue && s.dueState === 'NOT_SCHEDULED' && alertActive('GMR-OPS-002', key);
    if (!overdue && !suspended) continue;
    results.push({ ruleId: 'GMR-OPS-002', sourceKey: key, sourceRecordId: s.scheduleId, sourceRevision: `r${s.revision}:${overdue ? `due-${s.nextReviewDate}` : 'date-removed|suspended'}`,
      title: `Oversight review past its recorded date: ${s.topic}`,
      description: overdue ? `Schedule ${s.scheduleId} (revision ${s.revision}) records ${s.nextReviewDate} as the next review date, which is before ${today}, and no session for that cycle is recorded with an outcome or as cancelled. ${note}`
        : `The next review date of schedule ${s.scheduleId} was removed while this condition was active; it is kept until the cycle is completed, the schedule is deactivated or a date is recorded again. ${note}`,
      context: { scheduleId: s.scheduleId, scheduleRevision: s.revision, forumId: s.forumId, nextReviewDate: s.nextReviewDate ?? null, dueState: s.dueState, suspended, evaluatedOn: today, interpretation: note } });
  }
  for (const a of actions) {
    const key = a.actionId;
    const open = OPEN_ACTION_STATUSES.includes(a.status);
    const late = open && a.dueDate && a.dueDate < today;
    const suspended = open && !a.dueDate && alertActive('GMR-OPS-003', key);
    if (!late && !suspended) continue;
    results.push({ ruleId: 'GMR-OPS-003', sourceKey: key, sourceRecordId: a.actionId, sourceRevision: `r${a.revision}:${late ? `due-${a.dueDate}` : 'due-removed|suspended'}:${a.status}`,
      title: `Governance follow-up action past its due date`,
      description: late ? `Follow-up action ${a.actionId} (revision ${a.revision}, ${a.status}) has a recorded due date ${a.dueDate} before ${today}. ${note}`
        : `The due date of follow-up action ${a.actionId} was removed while this condition was active; it is kept until the action is recorded as completed or cancelled. ${note}`,
      context: { actionId: a.actionId, actionRevision: a.revision, actionStatus: a.status, dueDate: a.dueDate ?? null, sourceKind: a.sourceKind, sourceId: a.sourceId, suspended, interpretation: note } });
  }
  for (const e of escalations) {
    const key = e.escalationId;
    const open = OPEN_ESCALATION_STATUSES.includes(e.status);
    const late = open && e.targetReviewDate && e.targetReviewDate < today;
    const suspended = open && !e.targetReviewDate && alertActive('GMR-OPS-004', key);
    if (!late && !suspended) continue;
    results.push({ ruleId: 'GMR-OPS-004', sourceKey: key, sourceRecordId: e.escalationId, sourceRevision: `r${e.revision}:${late ? `target-${e.targetReviewDate}` : 'target-removed|suspended'}:${e.status}`,
      title: `Unresolved escalation past its target review date`,
      description: late ? `Escalation ${e.escalationId} (revision ${e.revision}, ${e.status}, priority ${e.priority}) has a recorded target review date ${e.targetReviewDate} before ${today}. ${note}`
        : `The target review date of escalation ${e.escalationId} was removed while this condition was active; it is kept until the escalation is recorded as closed. ${note}`,
      context: { escalationId: e.escalationId, escalationRevision: e.revision, escalationStatus: e.status, priority: e.priority, targetReviewDate: e.targetReviewDate ?? null, concernType: e.concernType, suspended, interpretation: note } });
  }
  return results;
}

// ---- export ---------------------------------------------------------------------------------------------------------
export const CSV_COLUMNS = Object.freeze(['record_type', 'record_id', 'revision', 'recorded_at', 'scope', 'status', 'category_or_type', 'activity', 'raci', 'role_id', 'owner_or_assignee',
  'identity', 'date', 'source_type', 'source_id', 'source_revision_at_link', 'live_state', 'text', 'notes']);
/**
 * Deterministic CSV (UTF-8 with BOM, CRLF): header comment rows, one header row, data rows. Every cell is quoted and
 * formula-leading characters are neutralised.
 * @param {{ generatedAt: string, asOf: string, limitations: readonly string[] }} meta @param {Array<Record<string, unknown>>} rows
 */
export function operatingModelCsv(meta, rows) {
  const lines = [
    [csvCell('# PRASASTEK AI governance operating model export'), csvCell(`as of ${meta.asOf}`), csvCell(`generated ${meta.generatedAt}`), csvCell('declared records — identities unverified')].join(','),
    ...meta.limitations.map((l) => [csvCell('# limitation'), csvCell(l)].join(',')),
    CSV_COLUMNS.map(csvCell).join(','),
    ...rows.map((r) => CSV_COLUMNS.map((c) => csvCell(r[c])).join(',')),
  ];
  return '﻿' + lines.join('\r\n') + '\r\n';
}
export { TERMINAL_SESSION_STATUSES };
