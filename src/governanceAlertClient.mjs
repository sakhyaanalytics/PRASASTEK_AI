/**
 * QUICKWIN-16 — client helpers for governance monitoring & alerting.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an unexpected shape
 * (including a verified actor, an acknowledged-but-cleared contradiction or an unknown severity) is
 * reported as an error, never displayed or "repaired". Wording rules:
 *   - severity is the configured severity of an internal demonstration rule, never a risk tier or a
 *     compliance determination;
 *   - "Acknowledged" means a local note was recorded by an unverified actor — never remediation;
 *   - only a server evaluation of stored records can clear a condition;
 *   - an evaluation that could not read a source is never presented as successful.
 */
import { REGISTRY_PATH } from './registrationClient.mjs';

export const ALERTS_PATH = '/governance/alerts';
export const RULES_PATH = '/governance/monitoring/rules';
export const EVALUATIONS_PATH = '/governance/monitoring/evaluations';
export const LATEST_EVALUATION_PATH = `${EVALUATIONS_PATH}/latest`;
export const alertPath = (id) => `${ALERTS_PATH}/${encodeURIComponent(id)}`;
export const acknowledgmentsPath = (id) => `${alertPath(id)}/acknowledgments`;
export const systemAlertsPath = (systemId) => `${REGISTRY_PATH}/${encodeURIComponent(systemId)}/governance-alerts`;
/** @param {{ severity?: string, status?: string, systemId?: string, ruleId?: string, category?: string }} f */
export function alertListPath(f = {}) {
  const q = new URLSearchParams();
  for (const k of ['severity', 'status', 'systemId', 'ruleId', 'category']) if (f[k] && f[k] !== 'All') q.set(k, f[k]);
  q.set('limit', '200');
  return `${ALERTS_PATH}?${q.toString()}`;
}

export const SEVERITY_LABELS = Object.freeze({ CRITICAL: 'Critical', HIGH: 'High', WARNING: 'Warning', INFO: 'Informational' });
export const SEVERITIES = Object.freeze(Object.keys(SEVERITY_LABELS));
export const STATUS_LABELS = Object.freeze({ OPEN: 'Open', ACKNOWLEDGED: 'Acknowledged — condition still present', CLEARED: 'Cleared by evaluation' });
export const STATUSES = Object.freeze(Object.keys(STATUS_LABELS));
export const CATEGORY_LABELS = Object.freeze({ RISK_ASSESSMENT: 'Risk assessment', CONTROL_MAPPING: 'Control mapping', EVIDENCE: 'Evidence', GOVERNANCE_REVIEW: 'Governance review', COVERAGE: 'Coverage (informational)', MODEL_DRIFT: 'Model & data drift', MODEL_PERFORMANCE: 'Model performance', MODEL_FAIRNESS: 'Subgroup fairness', LLM_EVALUATION: 'LLM evaluation', RAG_EVALUATION: 'RAG evaluation', AGENT_RUNTIME: 'Agentic runtime', AI_LINEAGE: 'AI lineage', THIRD_PARTY_RISK: 'Third-party AI risk', REGULATORY_TRACEABILITY: 'Regulatory traceability', INCIDENT_MANAGEMENT: 'Incident management', GOVERNANCE_OPERATING_MODEL: 'Governance operating model' });
export const SOURCE_LABELS = Object.freeze({ RISK_ASSESSMENT: 'Risk assessment', CONTROL_MAPPING: 'Control mapping', EVIDENCE: 'Evidence record', GOVERNANCE_REVIEW: 'Governance review', REGISTERED_SYSTEM: 'Registered AI system', DRIFT_EVALUATION: 'Drift evaluation', PERFORMANCE_EVALUATION: 'Performance & fairness evaluation', LLM_RAG_EVALUATION: 'LLM & RAG evaluation', AGENT_RUNTIME_EVALUATION: 'Agentic runtime evaluation (recorded trace)', AI_LINEAGE_RECORD: 'AI lineage record (declared relationship or AI-BOM snapshot)', THIRD_PARTY_RECORD: 'Third-party AI risk record (declared supplier dependency or assessment)', REGULATORY_CROSSWALK_RECORD: 'Regulatory crosswalk record (recorded applicability or control crosswalk)', INCIDENT_RECORD: 'Incident record (recorded incident or response action)', OPERATING_MODEL_RECORD: 'Operating-model record (declared accountability, schedule, follow-up action or escalation)' });
export const RESULT_LABELS = Object.freeze({ CONDITION_PRESENT: 'Condition present', CONDITION_ABSENT: 'Condition no longer present', SOURCE_UNAVAILABLE: 'Source unavailable — not re-evaluated (not cleared)' });
export const EVENT_LABELS = Object.freeze({
  DETECTED: 'Condition detected', SOURCE_CHANGED: 'Source record changed (condition still present)', ACKNOWLEDGED: 'Acknowledged locally', CLEARED: 'Cleared by evaluation',
  RECURRED: 'Condition detected again', EVALUATION_UNAVAILABLE: 'Source unavailable during evaluation', EVALUATION_RESTORED: 'Source readable again',
});
export const HEALTH_LABELS = Object.freeze({ COMPLETE: 'Complete', PARTIAL: 'Partial — some sources unavailable', FAILED: 'Failed', NOT_EVALUATED: 'Not yet evaluated' });
export const TRIGGER_LABELS = Object.freeze({ MANUAL: 'Evaluate Now', SCHEDULED: 'Periodic (in-process)', STARTUP: 'Startup catch-up' });
export const SECTION_LABELS = Object.freeze({ assessment: 'risk assessment', controls: 'governance controls', evidence: 'evidence management', reviews: 'governance review', system: 'system details', drift: 'drift evaluation', performance: 'performance & fairness evaluation', llmRag: 'LLM & RAG evaluation', agentRuntime: 'agentic runtime governance', aiLineage: 'AI lineage & AI-BOM', thirdPartyRisk: 'third-party AI risk management', regulatoryCrosswalk: 'regulatory crosswalks & requirements traceability', incidents: 'AI incident management', operatingModel: 'governance operating model' });
export const ACK_LIMITATION = 'Acknowledged locally — actor identity not verified';
export const ACK_NOTE_LIMITS = Object.freeze({ min: 10, max: 500 });
export const SEVERITY_DISCLAIMER = 'Severity is the configured severity of an internal demonstration monitoring rule — not a risk tier, regulatory classification or compliance determination.';
export const COVERAGE_DISCLAIMER = 'A system with no triggered alerts is not thereby compliant, fair, secure or free of risk. Rules cover only the stored conditions in the rule catalog, and nothing is monitored while the local API is stopped.';
export const severityLabel = (v) => SEVERITY_LABELS[v] ?? v;
export const statusLabel = (v) => STATUS_LABELS[v] ?? v;

const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const ALERT_ID = /^GAL-[0-9A-F]{16}$/;
const EVENT_ID = /^GAH-[0-9A-F]{16}$/;
const RUN_ID = /^GER-[0-9A-F]{16}$/;
const RULE_ID = /^GMR-[A-Z]{3,4}-[0-9]{3}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => typeof v === 'string';
const iso = (v) => str(v) && ISO_UTC.test(v) && !Number.isNaN(Date.parse(v));
const nIso = (v) => v === null || iso(v);
const nStr = (v) => v === null || str(v);
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const pos = (v) => Number.isSafeInteger(v) && v >= 1;
const derived = (a) => (a.conditionState === 'CLEARED' ? 'CLEARED' : a.acknowledgment === 'ACKNOWLEDGED' ? 'ACKNOWLEDGED' : 'OPEN');

/** @param {any} a */
export function isAlert(a) {
  return isObj(a) && str(a.alertId) && ALERT_ID.test(a.alertId) && str(a.systemId) && SYSTEM_ID.test(a.systemId) && str(a.ruleId) && RULE_ID.test(a.ruleId) && pos(a.ruleVersion)
    && SEVERITIES.includes(a.severity) && Object.hasOwn(CATEGORY_LABELS, a.category) && Object.hasOwn(SOURCE_LABELS, a.sourceType) && str(a.sourceRecordId) && str(a.sourceRevision)
    && str(a.title) && str(a.description) && isObj(a.context) && ['ACTIVE', 'CLEARED'].includes(a.conditionState) && ['UNACKNOWLEDGED', 'ACKNOWLEDGED'].includes(a.acknowledgment)
    && (a.acknowledgment === 'ACKNOWLEDGED') === (a.acknowledgedAt !== null) && nIso(a.acknowledgedAt) && nStr(a.acknowledgmentNote)
    && a.acknowledgedBy === null && a.actorVerification === 'unverified' && Object.hasOwn(RESULT_LABELS, a.evaluationResult)
    && iso(a.firstDetectedAt) && pos(a.occurrence) && iso(a.occurrenceDetectedAt) && iso(a.lastEvaluatedAt) && str(a.lastEvaluationId) && RUN_ID.test(a.lastEvaluationId)
    && (a.conditionState === 'CLEARED') === (a.clearedAt !== null) && nIso(a.clearedAt) && nStr(a.clearReason) && iso(a.updatedAt) && pos(a.revision)
    && a.status === derived(a) && str(a.ruleName) && isObj(a.sourceLink) && a.sourceLink.systemId === a.systemId && Object.hasOwn(SECTION_LABELS, a.sourceLink.section);
}
/** @param {any} e */
export function isAlertEvent(e) {
  return isObj(e) && str(e.eventId) && EVENT_ID.test(e.eventId) && str(e.alertId) && ALERT_ID.test(e.alertId) && Object.hasOwn(EVENT_LABELS, e.eventType)
    && (e.previousStatus === null || STATUSES.includes(e.previousStatus)) && STATUSES.includes(e.newStatus) && nStr(e.sourceRevision)
    && (e.evaluationId === null || (str(e.evaluationId) && RUN_ID.test(e.evaluationId))) && nStr(e.note) && iso(e.recordedAt) && pos(e.resultingRevision)
    && e.recordedBy === null && e.actorVerification === 'unverified';
}
/** @param {any} r */
export function isRun(r) {
  return isObj(r) && str(r.runId) && RUN_ID.test(r.runId) && str(r.rulesetVersion) && Object.hasOwn(TRIGGER_LABELS, r.trigger) && iso(r.startedAt) && iso(r.completedAt)
    && ['COMPLETED', 'PARTIAL', 'FAILED'].includes(r.outcome) && count(r.systemsEvaluated) && count(r.recordsEvaluated) && Array.isArray(r.ruleResults)
    && r.ruleResults.every((x) => isObj(x) && str(x.ruleId) && ['EVALUATED', 'SOURCE_UNAVAILABLE'].includes(x.status) && count(x.triggered))
    && ['newAlerts', 'recurredAlerts', 'sourceChanges', 'existingActive', 'clearedAlerts', 'unavailableAlerts'].every((k) => count(r[k]))
    && Array.isArray(r.errors) && r.errors.every(str) && (r.outcome !== 'COMPLETED' || r.errors.length === 0) && pos(r.repeatCount) && nIso(r.lastRepeatedAt);
}
/** @param {any} r */
const isRule = (r) => isObj(r) && str(r.ruleId) && RULE_ID.test(r.ruleId) && pos(r.version) && str(r.name) && SEVERITIES.includes(r.severity) && Object.hasOwn(CATEGORY_LABELS, r.category)
  && str(r.description) && str(r.triggerCondition) && str(r.clearCondition) && ['RECORDED_CONDITION', 'INFORMATIONAL_GAP'].includes(r.coverage);
const COUNT_KEYS = ['total', 'active', 'open', 'acknowledged', 'cleared', 'critical', 'high', 'warning', 'info', 'sourceUnavailable'];
const isCounts = (c) => isObj(c) && COUNT_KEYS.every((k) => count(c[k])) && c.active === c.open + c.acknowledged && c.total === c.active + c.cleared;

/** Human-readable message for a failed request (never a fabricated success). @param {any} outcome @param {string} what */
export function failureMessage(outcome, what) {
  if (outcome.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded.`;
  if (outcome.kind === 'http') return isObj(outcome.data) && str(outcome.data.error) ? outcome.data.error : `The local API rejected the request (HTTP ${outcome.status}).`;
  if (outcome.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
const bad = (what) => ({ ok: false, message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null });
const failed = (o, what) => ({ ok: false, message: failureMessage(o, what), code: o.kind === 'http' && isObj(o.data) && str(o.data.code) ? o.data.code : null, status: o.kind === 'http' ? o.status : null });

/** @param {any} o */
export function classifyAlertListOutcome(o) {
  if (!o.ok) return failed(o, 'governance alerts');
  const d = o.data;
  if (!isObj(d) || !Array.isArray(d.alerts) || !d.alerts.every(isAlert) || !count(d.total) || !isCounts(d.counts)) return bad('governance alerts');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} systemId */
export function classifySystemAlertsOutcome(o, systemId) {
  if (!o.ok) return failed(o, 'governance alerts');
  const d = o.data;
  if (!isObj(d) || d.systemId !== systemId || !Array.isArray(d.alerts) || !d.alerts.every((a) => isAlert(a) && a.systemId === systemId) || !isCounts(d.counts)) return bad('governance alerts');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} alertId */
export function classifyAlertDetailOutcome(o, alertId) {
  if (!o.ok) return failed(o, 'the alert');
  const d = o.data;
  if (!isObj(d) || !isAlert(d.alert) || d.alert.alertId !== alertId || !isRule(d.rule) || d.rule.ruleId !== d.alert.ruleId || !Array.isArray(d.events) || !d.events.every((e) => isAlertEvent(e) && e.alertId === alertId)
    || !isObj(d.page) || !count(d.page.total)) return bad('the alert');
  return { ok: true, result: d };
}
/** @param {any} o @param {string} alertId */
export function classifyAcknowledgmentOutcome(o, alertId) {
  if (!o.ok) return failed(o, 'the acknowledgment');
  const d = o.data;
  // Acknowledgment must never come back as a cleared condition or a verified actor.
  if (!isObj(d) || !isAlert(d.alert) || d.alert.alertId !== alertId || d.alert.conditionState !== 'ACTIVE' || d.alert.acknowledgment !== 'ACKNOWLEDGED' || !isAlertEvent(d.event) || d.event.eventType !== 'ACKNOWLEDGED' || typeof d.replayed !== 'boolean') return bad('the acknowledgment');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyEvaluationOutcome(o) {
  if (!o.ok) return { ...failed(o, 'the evaluation result'), failure: o.kind === 'http' && isObj(o.data) && isObj(o.data.failure) ? o.data.failure : null };
  const d = o.data;
  if (!isObj(d) || !isRun(d.run) || typeof d.coalesced !== 'boolean') return bad('the evaluation result');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyLatestEvaluationOutcome(o) {
  if (!o.ok) return failed(o, 'the evaluation status');
  const d = o.data;
  if (!isObj(d) || !(d.latest === null || isRun(d.latest)) || !(d.latestCompleted === null || isRun(d.latestCompleted)) || !Array.isArray(d.recent) || !d.recent.every(isRun)
    || !Object.hasOwn(HEALTH_LABELS, d.health) || !isObj(d.schedule) || !['PERIODIC', 'ON_DEMAND_ONLY'].includes(d.schedule.mode) || typeof d.running !== 'boolean'
    || !(d.lastFailure === null || (isObj(d.lastFailure) && iso(d.lastFailure.at) && str(d.lastFailure.message)))) return bad('the evaluation status');
  return { ok: true, result: d };
}
/** @param {any} o */
export function classifyRulesOutcome(o) {
  if (!o.ok) return failed(o, 'the monitoring rules');
  const d = o.data;
  if (!isObj(d) || !str(d.rulesetVersion) || !Array.isArray(d.rules) || d.rules.length === 0 || !d.rules.every(isRule) || !isObj(d.boundary)) return bad('the monitoring rules');
  return { ok: true, result: d };
}

/** @param {string} note */
export function validateAckDraft(note) {
  const v = String(note ?? '').replace(/\r\n?/g, '\n').trim();
  if (v.length < ACK_NOTE_LIMITS.min) return { note: `Enter an acknowledgment note of at least ${ACK_NOTE_LIMITS.min} characters.` };
  if (v.length > ACK_NOTE_LIMITS.max) return { note: `The note must be at most ${ACK_NOTE_LIMITS.max} characters.` };
  return {};
}
/** @param {string} note @param {number} expectedRevision @param {string} submissionKey */
export const toAckRequest = (note, expectedRevision, submissionKey) => ({ note, expectedRevision, submissionKey });

/** Short text summary of an evaluation run (honest about partial and failed runs). @param {any} run */
export function runSummaryText(run) {
  const parts = [`${run.systemsEvaluated} registered system(s), ${run.recordsEvaluated} record(s) evaluated`, `${run.newAlerts} new`, `${run.recurredAlerts} recurred`, `${run.existingActive} still active`, `${run.clearedAlerts} cleared`];
  if (run.unavailableAlerts) parts.push(`${run.unavailableAlerts} not re-evaluated (source unavailable)`);
  return parts.join(' · ');
}
/** @param {Record<string, any>} ctx */
export function contextFacts(ctx) {
  /** @type {Array<[string, string]>} */
  const out = [];
  const label = { assessmentEventId: 'Assessment event', decision: 'Recorded decision', policyVersion: 'Policy version', recordedAt: 'Assessment recorded', authorizationStatus: 'Authorization (recorded)',
    mappingId: 'Control mapping', controlId: 'Control', mappingRevision: 'Mapping revision', contextStatus: 'Mapping context', implementationStatus: 'Declared implementation (unverified)',
    evidenceId: 'Evidence', evidenceTitle: 'Evidence title', controlMappingId: 'Linked control mapping', integrityCheckEventId: 'Integrity check event', integrityResult: 'Recorded integrity result', checkedAt: 'Checked at',
    reviewId: 'Governance review', reviewTitle: 'Review title', reviewStatus: 'Review status', baselineId: 'Current review baseline', baselineCapturedAt: 'Baseline captured', originalBaselineId: 'Original baseline',
    changeCount: 'Recorded context changes', findingCount: 'Recorded findings', openFindingCount: 'Open findings', systemLifecycleStage: 'Lifecycle stage',
    // QUICKWIN-17 drift alert references (all resolvable stored identifiers)
    modelName: 'Monitored model', modelVersion: 'Model version', configurationId: 'Monitoring configuration', configurationRevision: 'Configuration revision', monitoringBaselineId: 'Recorded monitoring baseline',
    evaluationId: 'Drift evaluation', windowId: 'Monitoring window', windowStart: 'Window start', windowEnd: 'Window end', featureName: 'Monitored column', featureType: 'Column type',
    metricId: 'Metric', metricVersion: 'Metric version', metricValue: 'Metric value', threshold: 'Configured internal threshold', referenceCount: 'Baseline count', currentCount: 'Current count',
    evaluatedAt: 'Evaluated at', windowSha256: 'Window data SHA-256',
    // QUICKWIN-18 performance / fairness alert references (stored identifiers and the recorded calculation)
    taskType: 'Model task type', referenceEvaluationId: 'Recorded performance reference', periodStart: 'Evaluation period start', periodEnd: 'Evaluation period end', checkKey: 'Monitored check',
    comparison: 'Comparison', groupId: 'Group', referenceGroupId: 'Reference group', thresholdUpper: 'Upper band limit', currentValue: 'Current / group value', referenceValue: 'Reference value',
    evaluatedRecords: 'Evaluated labelled records', groupObservations: 'Group observations', referenceGroupObservations: 'Reference group observations', groupDenominator: 'Group rate denominator',
    referenceGroupDenominator: 'Reference group rate denominator', sourceSha256: 'Dataset SHA-256', interpretation: 'Supported interpretation',
    // QUICKWIN-19 LLM / RAG alert references (stored identifiers, revisions and the recorded literal calculation)
    applicationType: 'Application type', modelProvider: 'Model provider (descriptive)', promptTemplateId: 'Prompt template', promptRevision: 'Prompt revision', knowledgeSnapshotId: 'Knowledge snapshot',
    suiteId: 'Evaluation suite', suiteRevision: 'Suite revision', testCaseKey: 'Test case', testCaseRevision: 'Test case revision', testCategory: 'Test category', checkType: 'Configured check', direction: 'Threshold direction',
    currentConfigurationRevision: 'Current configuration revision', checkCurrentlyConfigured: 'Check in current suite revision' };
  if (ctx.findingCategory !== undefined) Object.assign(label, {
    // QUICKWIN-20 agentic runtime alert references (stored identifiers of the recorded run, event and evaluation)
    evaluationId: 'Runtime evaluation', runId: 'Recorded run', sourceRunId: 'Source run id', agentId: 'Agent configuration', agentKey: 'Run agent', agentRevision: 'Agent revision', policyId: 'Agent policy',
    policyRevision: 'Policy revision', catalogRevision: 'Pinned catalog revision', findingKey: 'Finding', findingCategory: 'Finding category', checkCode: 'Matched check', outcome: 'Retrospective policy outcome',
    wouldBlock: 'Retrospective WOULD_BLOCK (not enforced)', approvalStatus: 'Approval evidence status (never verified)', eventId: 'Recorded event', sourceEventId: 'Source event id', toolKey: 'Tool', actorAgentKey: 'Acting agent',
    ruleRef: 'Policy rule reference', measured: 'Recorded value', threshold: 'Configured limit', thresholdUnit: 'Limit unit', traceState: 'Trace state', eventsSha256: 'Recorded events SHA-256',
    calculationVersion: 'Calculation version', checkCurrentlyConfigured: 'Limit in current policy revision' });
  if (ctx.checkKey !== undefined) label.evaluationId = ctx.testCaseKey !== undefined ? 'LLM & RAG evaluation' : 'Performance & fairness evaluation';
  if (ctx.testCaseKey !== undefined) { label.sourceSha256 = 'Recorded executions SHA-256'; label.windowStart = 'Evaluation window start'; label.windowEnd = 'Evaluation window end'; }
  for (const [k, l] of Object.entries(label)) if (ctx[k] !== undefined && ctx[k] !== null && typeof ctx[k] !== 'object') out.push([l, String(ctx[k])]);
  if (isObj(ctx.linkedAssessment)) out.push(['Linked assessment (mapping)', `${ctx.linkedAssessment.eventId} · ${ctx.linkedAssessment.decision}`]);
  else if (ctx.mappingId) out.push(['Linked assessment (mapping)', 'None recorded']);
  if (isObj(ctx.latestAssessment)) out.push(['Latest stored assessment', `${ctx.latestAssessment.eventId} · ${ctx.latestAssessment.decision}`]);
  return out;
}
