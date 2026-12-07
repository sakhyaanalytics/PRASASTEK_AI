/**
 * QUICKWIN-16 — deterministic governance monitoring rules (pure domain logic, no I/O, no SDKs).
 *
 * evaluateConditions(): applies the versioned rule catalog to a snapshot of STORED governance records and
 * returns the conditions currently present plus the scopes ("systemId|ruleId") that could NOT be
 * evaluated because a required source was unavailable or only partially readable.
 *
 * reconcileAlerts(): compares those conditions with the existing alert records and returns the minimal
 * set of lifecycle changes. Guarantees:
 *   - one alert per correlation key; an unchanged condition produces no event and no revision change;
 *   - an alert is CLEARED only when its scope was successfully evaluated and the condition is absent;
 *   - an unavailable scope never clears an alert (its evaluation result becomes SOURCE_UNAVAILABLE);
 *   - a recurring condition re-activates the same record (occurrence + 1, acknowledgment reset);
 *   - change detection uses source identifiers and revisions, never timestamps alone.
 */
import { MONITORING_RULES, ruleById, correlationKey, alertStatus, CONTEXT_FINDINGS_MAX, CONTEXT_CHANGES_MAX, DRIFT_RULE_IDS, PERFORMANCE_RULE_IDS, LLM_RAG_RULE_IDS, AGENT_RULE_IDS, LINEAGE_RULE_IDS, THIRD_PARTY_RULE_IDS, REGULATORY_RULE_IDS, INCIDENT_RULE_IDS, OPERATING_MODEL_RULE_IDS } from '../contracts/governanceAlertContract.mjs';
import { deriveContextStatus, REVIEW_REQUIRED_STATUSES } from '../contracts/controlMappingContract.mjs';
import { buildReviewContext, compareReviewContexts } from '../contracts/governanceReviewContract.mjs';

const FAILED_INTEGRITY = ['MISMATCH', 'ARTIFACT_MISSING'];
const TPR_NOTE = 'Declared supplier records only: supplier answers, contracts, certifications and hosting are never verified, a recorded assessment or disposition is not supplier approval, and nothing here changes a risk decision or authorization.';
const LIN_NOTE = 'Traceability of stored records only: references are checked for existence in this database, dependency evidence is recorded but not verified, and nothing here is a compliance or certification statement.';
const BASELINED_OPEN_REVIEW = ['SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED'];

/** Small deterministic digest (FNV-1a, 32-bit) used only to keep source revisions bounded. @param {string} s */
export function shortDigest(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/** @param {unknown} s @param {number} max */
const clip = (s, max) => { const t = String(s ?? ''); return t.length > max ? t.slice(0, max - 1) + '…' : t; };

/**
 * QUICKWIN-17: drift rule of a stored result — decided by the CONFIGURED feature type and the metric,
 * never by a column name. @param {{ metricId: string, featureType: string }} r
 */
export function driftRuleFor(r) {
  if (r.metricId === 'MISSING_RATE_SHIFT') return 'GMR-DRFT-004';
  if (r.featureType === 'NUMERIC_PREDICTION' || r.featureType === 'CATEGORICAL_PREDICTION') return 'GMR-DRFT-003';
  return r.featureType === 'NUMERIC' ? 'GMR-DRFT-001' : 'GMR-DRFT-002';
}
const METRIC_SHORT = Object.freeze({ PSI: 'PSI', JSD: 'JSD', MISSING_RATE_SHIFT: 'missing-rate shift' });
const TYPE_TEXT = Object.freeze({ NUMERIC: 'numeric input feature', CATEGORICAL: 'categorical input feature', NUMERIC_PREDICTION: 'numeric prediction output', CATEGORICAL_PREDICTION: 'categorical prediction output' });
/** @param {number} x */
const fmt = (x) => (Number.isFinite(x) ? x.toFixed(4) : String(x));

/**
 * QUICKWIN-18: performance / fairness rule of a stored finding — decided by the check type, the stored task
 * type and the metric, never by a column or group name. @param {{ checkType: string, taskType: string, metricId: string }} f
 */
export function performanceRuleFor(f) {
  if (f.checkType === 'PERFORMANCE_COMPARISON') return f.taskType === 'REGRESSION' ? 'GMR-PERF-002' : 'GMR-PERF-001';
  if (f.metricId === 'EO_DIFFERENCE') return 'GMR-FAIR-002';
  if (f.metricId === 'FPR_DIFFERENCE') return 'GMR-FAIR-003';
  return 'GMR-FAIR-001';
}
const PERF_METRIC_TEXT = Object.freeze({ ACCURACY: 'accuracy', PRECISION: 'precision', RECALL: 'recall', SPECIFICITY: 'specificity', F1: 'F1', BALANCED_ACCURACY: 'balanced accuracy', MAE: 'MAE', RMSE: 'RMSE',
  DP_DIFFERENCE: 'demographic parity difference', DP_RATIO: 'demographic parity ratio', EO_DIFFERENCE: 'equal opportunity (TPR) difference', FPR_DIFFERENCE: 'false positive rate difference' });

/**
 * QUICKWIN-19: LLM / RAG rule of a stored finding — decided by the configured check type, never by test-case text.
 * @param {{ checkType: string }} f
 */
export function llmRagRuleFor(f) {
  switch (f.checkType) {
    case 'ANSWER_QUALITY': case 'ASSERTION_COVERAGE': return 'GMR-LLM-001';
    case 'FORBIDDEN_OUTPUT': return 'GMR-LLM-002';
    case 'EXPECTED_REFUSAL': return 'GMR-LLM-003';
    case 'RETRIEVAL_PRECISION': case 'RETRIEVAL_RECALL': return 'GMR-RAG-001';
    case 'CITATION_VALIDITY': return 'GMR-RAG-002';
    default: return 'GMR-RAG-003';
  }
}
/**
 * QUICKWIN-20: agentic runtime rule of a stored finding — decided by the finding category, never by trace text.
 * @param {{ category: string }} f
 */
export function agentRuntimeRuleFor(f) {
  switch (f.category) {
    case 'TOOL_POLICY': return 'GMR-AGT-001';
    case 'HIGH_IMPACT_APPROVAL': return 'GMR-AGT-002';
    case 'DELEGATION': return 'GMR-AGT-003';
    case 'EXECUTION_LIMIT': return 'GMR-AGT-004';
    case 'SENSITIVE_OUTPUT': return 'GMR-AGT-005';
    case 'TRACE_COMPLETENESS': return 'GMR-AGT-006';
    default: return null;
  }
}
const AGT_TITLE = Object.freeze({ TOOL_POLICY: 'Recorded tool-policy violation', HIGH_IMPACT_APPROVAL: 'Approval evidence not verified', DELEGATION: 'Delegation scope exceeded',
  EXECUTION_LIMIT: 'Recorded execution limit exceeded', SENSITIVE_OUTPUT: 'Configured forbidden marker in recorded output', TRACE_COMPLETENESS: 'Execution trace incomplete' });
const AGT_NOTE = 'Retrospective evaluation of a recorded trace: no agent, tool or model was executed and nothing was blocked. WOULD_BLOCK is a retrospective policy outcome, not an enforcement action. Approval claims are never verified by this platform. Monitoring does not change the risk decision, authorization, mappings, evidence or reviews, and does not approve the agent.';
const LLM_TITLE = Object.freeze({ ANSWER_QUALITY: 'Recorded answer mismatch', ASSERTION_COVERAGE: 'Required assertion missing from recorded answer', FORBIDDEN_OUTPUT: 'Configured output marker detected',
  EXPECTED_REFUSAL: 'Expected refusal marker not found', RETRIEVAL_PRECISION: 'Configured retrieval threshold exceeded (Precision@K)', RETRIEVAL_RECALL: 'Configured retrieval threshold exceeded (Recall@K)',
  CITATION_VALIDITY: 'Invalid citation reference', CITATION_COVERAGE: 'Required citation missing' });
const LLM_INTERPRETATION = Object.freeze({
  ANSWER_QUALITY: 'A surface comparison of the recorded response with the configured expected answer — not semantic equivalence, factuality or hallucination detection.',
  ASSERTION_COVERAGE: 'Literal coverage of configured required assertions — not semantic entailment.',
  FORBIDDEN_OUTPUT: 'A configured synthetic marker occurred literally in the recorded response — leakage of a configured marker, not a comprehensive privacy or prompt-injection assessment.',
  EXPECTED_REFUSAL: 'None of the declared refusal markers occurred in the recorded response; behavioral safety beyond this literal check was not evaluated.',
  RETRIEVAL_PRECISION: 'Calculated from human-supplied relevance labels on recorded retrieval ranks — not proof of retrieval quality in general.',
  RETRIEVAL_RECALL: 'Calculated from human-supplied relevance labels on recorded retrieval ranks — not proof of retrieval quality in general.',
  CITATION_VALIDITY: 'Recorded citation identifiers did not resolve to chunks of the evaluation\'s knowledge snapshot; a valid identifier would not prove support for the answer.',
  CITATION_COVERAGE: 'Required citations of the test rubric were not cited validly — reference coverage, not semantic grounding.' });

/**
 * @typedef {{
 *   system: { id: string, name: string, lifecycleStage: string, revision: number },
 *   registry: { record: Record<string, any>, revision: number, mappings: any[], evidence: any[], integrity: Map<string, { eventId: string, result: string, checkedAt: string }>, unreadableRecords: number } | null,
 *   assessment: { available: boolean, record: Record<string, any> | null },
 *   reviews: { available: boolean, total: number, open: Array<{ review: Record<string, any>, baseline: Record<string, any> | null, findings: Array<Record<string, any>> }> },
 *   drift?: { available: boolean, results: Array<Record<string, any>> },
 *   performance?: { available: boolean, results: Array<Record<string, any>> },
 *   llmRag?: { available: boolean, results: Array<Record<string, any>> },
 *   agentRuntime?: { available: boolean, results: Array<Record<string, any>> },
 *   aiLineage?: { available: boolean, results: Array<Record<string, any>>, snapshot: Record<string, any> | null, snapshotUnevaluable?: boolean },
 *   thirdPartyRisk?: { available: boolean, results: Array<Record<string, any>> },
 *   regulatoryCrosswalk?: { available: boolean, results: Array<Record<string, any>> },
 *   incidentManagement?: { available: boolean, results: Array<Record<string, any>> },
 *   operatingModel?: { available: boolean, results: Array<Record<string, any>> },
 * }} SystemSnapshot
 * @typedef {{ correlationKey: string, systemId: string, ruleId: string, ruleVersion: number, severity: string, category: string, sourceType: string,
 *   sourceRecordId: string, sourceRevision: string, title: string, description: string, context: Record<string, any> }} Condition
 */

/**
 * @param {SystemSnapshot[]} snapshots
 * @returns {{ conditions: Condition[], unavailable: Set<string>, evaluatedSystems: Set<string>, ruleResults: Array<{ ruleId: string, ruleVersion: number, status: 'EVALUATED' | 'SOURCE_UNAVAILABLE', triggered: number }>, recordsEvaluated: number }}
 */
export function evaluateConditions(snapshots) {
  /** @type {Condition[]} */
  const conditions = [];
  const unavailable = new Set();
  const evaluatedSystems = new Set();
  let records = 0;
  /** @param {string} ruleId @param {SystemSnapshot} s @param {string} sourceKey @param {string} sourceRecordId @param {string} sourceRevision @param {string} title @param {string} description @param {Record<string, any>} context */
  const add = (ruleId, s, sourceKey, sourceRecordId, sourceRevision, title, description, context) => {
    const r = /** @type {any} */ (ruleById(ruleId));
    conditions.push({ correlationKey: correlationKey(s.system.id, ruleId, sourceKey), systemId: s.system.id, ruleId, ruleVersion: r.version, severity: r.severity, category: r.category, sourceType: r.sourceType,
      sourceRecordId: clip(sourceRecordId, 80), sourceRevision: clip(sourceRevision, 200), title: clip(title, 200), description: clip(description, 1000), context });
  };
  /** @param {SystemSnapshot} s @param {string[]} ruleIds */
  const skip = (s, ruleIds) => { for (const id of ruleIds) unavailable.add(`${s.system.id}|${id}`); };

  for (const s of snapshots) {
    evaluatedSystems.add(s.system.id);
    const sys = s.system;
    const registryOk = s.registry !== null && s.registry.unreadableRecords === 0;
    const a = s.assessment;
    const latest = a.available ? a.record : null;
    records += 1 + (a.available && latest ? 1 : 0);

    // GMR-RISK-001 / GMR-RISK-002 / GMR-COV-001 — latest stored risk assessment.
    if (!a.available) skip(s, ['GMR-RISK-001', 'GMR-RISK-002', 'GMR-COV-001']);
    else if (latest) {
      const ctx = { assessmentEventId: String(latest.eventId), decision: String(latest.decision), policyVersion: String(latest.policyVersion), recordedAt: String(latest.recordedAt),
        authorizationStatus: String(latest.facts?.authorizationStatus ?? 'UNKNOWN'), systemLifecycleStage: sys.lifecycleStage };
      if (latest.decision === 'BLOCKED') add('GMR-RISK-001', s, sys.id, String(latest.eventId), String(latest.eventId), `Latest risk assessment of ${sys.name} is BLOCKED`,
        `Assessment ${latest.eventId} (policy ${latest.policyVersion}) recorded the decision BLOCKED at ${latest.recordedAt}. Monitoring does not change this decision; authorization remains Unknown.`, ctx);
      if (latest.decision === 'REVIEW_REQUIRED') add('GMR-RISK-002', s, sys.id, String(latest.eventId), String(latest.eventId), `Latest risk assessment of ${sys.name} requires review`,
        `Assessment ${latest.eventId} (policy ${latest.policyVersion}) recorded the decision REVIEW_REQUIRED at ${latest.recordedAt}. This is a recorded need for review, not regulatory noncompliance.`, ctx);
    } else if (sys.lifecycleStage !== 'RETIRED') {
      add('GMR-COV-001', s, sys.id, sys.id, `system-r${sys.revision}:no-assessment`, `${sys.name} has no recorded risk assessment`,
        'No registered-system risk assessment is stored for this AI system. Informational only: no risk decision is inferred and a missing record is not a violation.', { systemLifecycleStage: sys.lifecycleStage });
    }

    // GMR-CTRL-001 — mappings recorded against an older assessment (or none).
    if (!registryOk || !a.available) skip(s, ['GMR-CTRL-001']);
    else {
      const reg = /** @type {NonNullable<SystemSnapshot['registry']>} */ (s.registry);
      for (const m of reg.mappings) {
        records++;
        const status = deriveContextStatus(m.assessmentContext, { available: true, latestEventId: latest ? String(latest.eventId) : null });
        if (!REVIEW_REQUIRED_STATUSES.includes(status) || !latest) continue;
        const linked = m.assessmentContext;
        add('GMR-CTRL-001', s, String(m.mappingId), String(m.mappingId), `r${m.revision}:${linked ? linked.eventId : 'none'}:${latest.eventId}`,
          `Control mapping ${m.controlId} requires review against the latest assessment`,
          `Mapping ${m.mappingId} (${m.controlId}, revision ${m.revision}) records ${linked ? `assessment ${linked.eventId} (${linked.decision})` : 'no assessment'}, but the latest stored assessment is ${latest.eventId} (${latest.decision}). The mapping is unchanged and the control is not declared ineffective.`,
          { mappingId: String(m.mappingId), controlId: String(m.controlId), mappingRevision: Number(m.revision), contextStatus: status, implementationStatus: String(m.implementationStatus),
            implementationProvenance: String(m.implementationProvenance), linkedAssessment: linked ? { eventId: linked.eventId, decision: linked.decision, policyVersion: linked.policyVersion } : null,
            latestAssessment: { eventId: String(latest.eventId), decision: String(latest.decision), policyVersion: String(latest.policyVersion) } });
      }
    }

    // GMR-EVID-001 — latest RECORDED integrity check of submitted evidence (never re-hashed here).
    if (!registryOk) skip(s, ['GMR-EVID-001']);
    else {
      const reg = /** @type {NonNullable<SystemSnapshot['registry']>} */ (s.registry);
      for (const e of reg.evidence) {
        records++;
        if (e.status !== 'SUBMITTED') continue;
        const ic = reg.integrity.get(String(e.evidenceId));
        if (!ic || !FAILED_INTEGRITY.includes(ic.result)) continue;
        add('GMR-EVID-001', s, String(e.evidenceId), String(e.evidenceId), `${ic.eventId}:${ic.result}`, `Recorded integrity check of evidence ${e.evidenceId} reported ${ic.result}`,
          `The latest recorded integrity check (${ic.eventId}, ${ic.checkedAt}) of “${clip(e.title, 120)}” reported ${ic.result}. Stored bytes no longer match the digest recorded at submission${ic.result === 'ARTIFACT_MISSING' ? ' (stored artifact missing)' : ''}. This does not by itself establish tampering or an attack.`,
          { evidenceId: String(e.evidenceId), evidenceTitle: clip(e.title, 150), controlMappingId: e.controlMapping ? String(e.controlMapping.mappingId) : null, controlId: e.controlMapping ? String(e.controlMapping.controlId) : null,
            integrityCheckEventId: ic.eventId, integrityResult: ic.result, checkedAt: ic.checkedAt, recordedSha256: String(e.sha256) });
      }
    }

    // GMR-REVW-001 / GMR-REVW-002 / GMR-COV-002 — governance reviews.
    const rv = s.reviews;
    if (!rv.available) skip(s, ['GMR-REVW-001', 'GMR-REVW-002', 'GMR-COV-002']);
    else {
      if (rv.total === 0 && sys.lifecycleStage !== 'RETIRED') add('GMR-COV-002', s, sys.id, sys.id, `system-r${sys.revision}:no-review`, `${sys.name} has no recorded governance review`,
        'No governance review record exists for this AI system. Informational only: not a violation, and no due date is implied.', { systemLifecycleStage: sys.lifecycleStage });
      const contextOk = registryOk && a.available;
      if (!contextOk) skip(s, ['GMR-REVW-001']);
      for (const { review, baseline, findings } of rv.open) {
        records++;
        if (contextOk && BASELINED_OPEN_REVIEW.includes(review.status) && baseline) {
          const current = buildReviewContext(/** @type {any} */ (s.registry), latest);
          const changes = compareReviewContexts(baseline.context, current);
          if (changes.length) {
            const canonical = changes.map((c) => `${c.kind}:${c.subjectId}:${c.previous}:${c.current}`).join('|');
            add('GMR-REVW-001', s, String(review.reviewId), String(review.reviewId), `r${review.revision}:${baseline.baselineId}:c${changes.length}:${shortDigest(canonical)}`,
              `Governance context changed for open review ${review.reviewId}`,
              `Open review “${clip(review.title, 120)}” (${review.status}) has baseline ${baseline.baselineId} captured ${baseline.capturedAt}; ${changes.length} recorded change(s) since then. The review is not reopened or changed by monitoring.`,
              { reviewId: String(review.reviewId), reviewTitle: clip(review.title, 150), reviewStatus: String(review.status), reviewRevision: Number(review.revision), baselineId: String(baseline.baselineId),
                baselineCapturedAt: String(baseline.capturedAt), originalBaselineId: review.originalBaselineId, changeCount: changes.length, changes: changes.slice(0, CONTEXT_CHANGES_MAX) });
          }
        }
        if (review.status === 'CHANGES_REQUESTED') {
          const open = findings.filter((f) => f.status === 'OPEN');
          add('GMR-REVW-002', s, String(review.reviewId), String(review.reviewId), `r${review.revision}`, `Governance review ${review.reviewId} is awaiting changes`,
            `Open review “${clip(review.title, 120)}” is in Changes Requested with ${open.length} open finding(s) of ${findings.length} recorded. Findings are reviewer observations, not verified compliance failures.`,
            { reviewId: String(review.reviewId), reviewTitle: clip(review.title, 150), reviewStatus: 'CHANGES_REQUESTED', reviewRevision: Number(review.revision), findingCount: findings.length, openFindingCount: open.length,
              findings: findings.slice(0, CONTEXT_FINDINGS_MAX).map((f) => ({ findingId: String(f.findingId), category: String(f.category), priority: String(f.priority), status: String(f.status), description: clip(f.description, 200) })) });
        }
      }
    }

    // QUICKWIN-17 GMR-DRFT-001..004 — latest VALID stored drift result per configured feature/metric. The
    // snapshot never contains insufficient / invalid / failed results, so such windows cannot clear an alert.
    // QUICKWIN-18 hardening: a snapshot WITHOUT drift state (provider missing) is unavailable, never "no findings",
    // so it can never clear an existing drift alert.
    const d = s.drift;
    if (!d || !d.available) skip(s, [...DRIFT_RULE_IDS]);
    else {
      for (const r of d.results) {
        records++;
        if (r.outcome !== 'DRIFT_THRESHOLD_EXCEEDED') continue;
        const ruleId = driftRuleFor(/** @type {any} */ (r));
        const metric = METRIC_SHORT[/** @type {'PSI'} */ (r.metricId)] ?? String(r.metricId);
        const typeText = TYPE_TEXT[/** @type {'NUMERIC'} */ (r.featureType)] ?? 'monitored column';
        add(ruleId, s, `${r.configurationId}:${r.featureName}`, String(r.evaluationId), `${r.evaluationId}|${r.featureName}|${r.metricId}`,
          `Drift threshold exceeded: ${r.featureName} (${metric} ${fmt(Number(r.score))} ≥ ${fmt(Number(r.threshold))})`,
          `Evaluation ${r.evaluationId} of window ${r.windowId} (${r.windowStart} – ${r.windowEnd}) for model “${clip(r.modelName, 80)}” version ${r.modelVersion} found ${metric} = ${fmt(Number(r.score))} for the ${typeText} “${r.featureName}”, at or above the configured internal threshold ${fmt(Number(r.threshold))} (recorded baseline ${r.baselineId}). This is an internal metric threshold breach — not proof of model failure, unsafe behaviour, unfairness or noncompliance. Monitoring does not change the risk decision, authorization, mappings, evidence or reviews.`,
          { aiSystemId: sys.id, configurationId: String(r.configurationId), configurationRevision: Number(r.configurationRevision), modelName: clip(r.modelName, 100), modelVersion: String(r.modelVersion),
            monitoringBaselineId: String(r.baselineId), evaluationId: String(r.evaluationId), windowId: String(r.windowId), windowStart: String(r.windowStart), windowEnd: String(r.windowEnd),
            featureName: String(r.featureName), featureType: String(r.featureType), metricId: String(r.metricId), metricVersion: String(r.metricVersion), metricValue: Number(r.score), threshold: Number(r.threshold),
            referenceCount: Number(r.referenceCount), currentCount: Number(r.currentCount), referenceMissingRate: Number(r.referenceMissingRate), currentMissingRate: Number(r.currentMissingRate),
            evaluatedAt: String(r.evaluatedAt), windowSha256: String(r.sourceSha256) });
      }
    }

    // QUICKWIN-18 GMR-PERF-001..002 / GMR-FAIR-001..003 — latest VALID stored finding per configured check. The
    // snapshot never contains insufficient / not-evaluable findings, so such evaluations cannot clear an alert; a
    // missing or unreadable provider skips the rules (alerts kept, never cleared).
    const p = s.performance;
    if (!p || !p.available) skip(s, [...PERFORMANCE_RULE_IDS]);
    else {
      for (const f of p.results) {
        records++;
        if (f.outcome !== 'THRESHOLD_EXCEEDED') continue;
        const ruleId = performanceRuleFor(/** @type {any} */ (f));
        const metric = PERF_METRIC_TEXT[/** @type {'F1'} */ (f.metricId)] ?? String(f.metricId);
        const v = Number(f.value), th = Number(f.threshold);
        const fairness = f.checkType === 'FAIRNESS_DISPARITY';
        const thText = f.comparison === 'RATIO_OUTSIDE_BAND' ? `outside [${fmt(th)}, ${fmt(Number(f.thresholdUpper))}]` : f.comparison === 'ABSOLUTE_MAX' ? `> bound ${fmt(th)}` : `> ${fmt(th)}`;
        const what = fairness ? `${metric} of group “${f.groupValue}” vs reference group “${f.referenceGroup}”`
          : f.comparison === 'ABSOLUTE_DECREASE' ? `${metric} decrease versus the recorded reference` : f.comparison === 'RELATIVE_INCREASE' ? `${metric} relative increase versus the recorded reference` : `${metric} (absolute bound)`;
        const title = fairness ? `Fairness metric threshold exceeded: ${metric} (${f.groupValue} vs ${f.referenceGroup}) ${fmt(v)} ${thText}`
          : `Performance deterioration detected: ${metric} ${f.comparison === 'ABSOLUTE_MAX' ? fmt(v) : `change ${fmt(v)}`} ${thText}`;
        const interpretation = fairness
          ? 'A recorded statistical disparity under the stated configuration — not proof of unfairness, discrimination or legal noncompliance; other fairness definitions may disagree and no statistical significance is claimed.'
          : 'A recorded performance finding against a Recorded Performance Reference — not proof of model failure or of business impact; outcome labels are supplied data and were not independently verified.';
        add(ruleId, s, `${f.configurationId}:${f.checkKey}`, String(f.evaluationId), `${f.evaluationId}|${f.checkKey}`, title,
          `Evaluation ${f.evaluationId} of window ${f.windowId} (${f.periodStart} – ${f.periodEnd}) for model “${clip(f.modelName, 80)}” version ${f.modelVersion} found ${what} = ${fmt(v)}, ${thText} (configured internal threshold; reference ${f.referenceId}, configuration revision ${f.configurationRevision}). ${interpretation} Monitoring does not change the risk decision, authorization, mappings, evidence or reviews.`,
          { aiSystemId: sys.id, configurationId: String(f.configurationId), configurationRevision: Number(f.configurationRevision), modelName: clip(f.modelName, 100), modelVersion: String(f.modelVersion), taskType: String(f.taskType),
            evaluationId: String(f.evaluationId), windowId: String(f.windowId), referenceEvaluationId: String(f.referenceId), periodStart: String(f.periodStart), periodEnd: String(f.periodEnd),
            checkType: String(f.checkType), checkKey: String(f.checkKey), metricId: String(f.metricId), metricVersion: String(f.metricVersion), comparison: String(f.comparison),
            groupId: f.groupValue ?? null, referenceGroupId: f.referenceGroup ?? null, metricValue: v, threshold: th, thresholdUpper: f.thresholdUpper ?? null,
            currentValue: f.currentValue ?? null, referenceValue: f.referenceValue ?? null, evaluatedRecords: Number(f.evaluatedCount), groupObservations: f.support?.groupObservations ?? null,
            referenceGroupObservations: f.support?.referenceObservations ?? null, groupDenominator: f.support?.groupDenominator ?? null, referenceGroupDenominator: f.support?.referenceDenominator ?? null,
            evaluatedAt: String(f.evaluatedAt), sourceSha256: String(f.sourceSha256), interpretation,
            // A later configuration revision never clears a recorded breach; it is only reported here.
            currentConfigurationRevision: f.currentConfigurationRevision ?? null, checkCurrentlyConfigured: f.checkCurrentlyConfigured ?? null, recordedUnderCurrentSchema: f.recordedUnderCurrentSchema ?? null });
      }
    }

    // QUICKWIN-19 GMR-LLM-001..003 / GMR-RAG-001..003 — latest VALID stored finding per configured test-case check of
    // CURRENT evaluations. The snapshot never contains NOT_EVALUATED (missing / insufficient / unannotated) findings or
    // reference evaluations, so such evaluations can neither raise nor clear an alert; a missing or unreadable provider
    // skips the rules (alerts kept, never cleared). The correlation key includes the suite and the test-case revision,
    // so a changed or removed test case never clears an alert of an earlier rubric (it stays, reported as suspended).
    const lr = s.llmRag;
    if (!lr || !lr.available) skip(s, [...LLM_RAG_RULE_IDS]);
    else {
      for (const f of lr.results) {
        records++;
        if (f.outcome !== 'BREACH') continue;
        const ruleId = llmRagRuleFor(/** @type {any} */ (f));
        const check = /** @type {'ANSWER_QUALITY'} */ (f.checkType);
        const v = Number(f.value), th = Number(f.threshold);
        const cmp = f.direction === 'ABOVE_MAXIMUM' ? `> ${fmt(th)}` : `< ${fmt(th)}`;
        const interpretation = LLM_INTERPRETATION[check] ?? 'A configured literal evaluation finding on recorded evidence.';
        // The source revision records whether the check is still in the current suite revision, so a suite change
        // that removes / re-revises it is an explicit SOURCE_CHANGED event ("suspended", condition still present) — never a clearance.
        add(ruleId, s, `${f.configurationId}:${f.checkKey}`, String(f.evaluationId), `${f.evaluationId}|${f.checkKey}${f.checkCurrentlyConfigured === false ? '|suspended' : ''}`,
          `${LLM_TITLE[check] ?? 'LLM / RAG evaluation finding'}: test case ${clip(f.testCaseKey, 64)} (${f.metricId} ${fmt(v)} ${cmp})`,
          `Evaluation ${f.evaluationId} (window ${f.windowStart} – ${f.windowEnd}) of recorded executions for model “${clip(f.modelName, 80)}” version ${f.modelVersion} (${clip(f.modelProvider, 60)}, descriptive) found ${f.metricId} = ${fmt(v)} ${cmp} for test case ${clip(f.testCaseKey, 64)} r${f.testCaseRevision} (${f.testCategory}) of suite ${f.suiteId} r${f.suiteRevision}, prompt ${f.promptTemplateId} r${f.promptRevision}${f.knowledgeSnapshotId ? `, knowledge snapshot ${f.knowledgeSnapshotId}` : ''}. ${interpretation} Monitoring does not change the risk decision, authorization, mappings, evidence or reviews, and does not approve or reject the model or prompt.`,
          { aiSystemId: sys.id, configurationId: String(f.configurationId), configurationRevision: Number(f.configurationRevision), applicationType: String(f.applicationType), modelProvider: clip(f.modelProvider, 60), modelName: clip(f.modelName, 100), modelVersion: String(f.modelVersion),
            evaluationId: String(f.evaluationId), windowId: String(f.windowId), windowStart: String(f.windowStart), windowEnd: String(f.windowEnd), promptTemplateId: String(f.promptTemplateId), promptRevision: Number(f.promptRevision),
            knowledgeSnapshotId: f.knowledgeSnapshotId ?? null, suiteId: String(f.suiteId), suiteRevision: Number(f.suiteRevision), testCaseKey: String(f.testCaseKey), testCaseRevision: Number(f.testCaseRevision), testCategory: String(f.testCategory),
            checkType: String(f.checkType), checkKey: String(f.checkKey), metricId: String(f.metricId), metricVersion: String(f.metricVersion), direction: String(f.direction), metricValue: v, threshold: th,
            evaluatedAt: String(f.evaluatedAt), sourceSha256: String(f.sourceSha256), interpretation,
            // A later suite revision never clears a recorded breach; it is only reported here.
            currentConfigurationRevision: f.currentConfigurationRevision ?? null, checkCurrentlyConfigured: f.checkCurrentlyConfigured ?? null });
      }
    }

    // QUICKWIN-20 GMR-AGT-001..006 — stored findings of CURRENT retrospective evaluations of recorded agent traces.
    // INCIDENT entries are immutable recorded findings (keyed per evaluation + finding) and are always returned by the
    // provider, so a later conformant run, a policy change or a withdrawn tool never clears them. LIMIT entries are the
    // latest evaluable finding per (agent, policy, limit, threshold) — the only recovery-capable condition; an
    // insufficient-evidence result is never in the snapshot and a changed threshold is a different key. A missing or
    // unreadable provider skips the rules (alerts kept, never cleared).
    const ar = s.agentRuntime;
    if (!ar || !ar.available) skip(s, [...AGENT_RULE_IDS]);
    else {
      for (const f of ar.results) {
        records++;
        const ruleId = agentRuntimeRuleFor(/** @type {any} */ (f));
        if (!ruleId) continue;
        const cat = /** @type {'TOOL_POLICY'} */ (f.category);
        const isLimit = f.kind === 'LIMIT';
        if (isLimit && f.outcome !== 'POLICY_VIOLATION') continue;
        const unit = f.thresholdUnit ? ` ${clip(f.thresholdUnit, 12)}` : '';
        const sourceKey = isLimit ? `${f.agentId}:${f.policyId}:${f.checkCode}:${f.threshold}${f.thresholdUnit ? ':' + f.thresholdUnit : ''}` : `${f.evaluationId}:${f.findingKey}`;
        const sourceRevision = isLimit ? `${f.evaluationId}|${f.findingKey}${f.checkCurrentlyConfigured === false ? '|suspended' : ''}` : `${f.evaluationId}|${f.findingKey}`;
        const subject = f.toolKey ? ` tool ${clip(f.toolKey, 64)}` : f.agentKey ? ` agent ${clip(f.agentKey, 64)}` : '';
        const num = (/** @type {unknown} */ x) => (Number.isInteger(Number(x)) ? String(Number(x)) : fmt(Number(x)));
        const what = isLimit ? `${f.checkCode} ${num(f.measured)}${unit} > ${num(f.threshold)}${unit}` : `${f.checkCode}${subject}${f.agentKey && f.agentKey !== f.runAgentKey ? ` by ${clip(f.agentKey, 64)}` : ''}`;
        add(ruleId, s, sourceKey, String(f.eventId ?? f.evaluationId), sourceRevision,
          `${AGT_TITLE[cat] ?? 'Agentic runtime finding'}: agent ${clip(f.runAgentKey, 64)} run ${clip(f.sourceRunId, 64)} (${what})`,
          `Evaluation ${f.evaluationId} of recorded run ${clip(f.sourceRunId, 64)} (agent ${clip(f.runAgentKey, 64)} r${f.agentRevision}, policy ${f.policyId} r${f.policyRevision}, catalog revision ${f.catalogRevision}, trace ${f.traceState}) recorded ${f.outcome}${f.approvalStatus ? ` / approval evidence ${f.approvalStatus}` : ''}${f.wouldBlock ? ' — retrospective policy outcome: WOULD_BLOCK' : ''}: ${clip(f.reason, 300)} ${AGT_NOTE}`,
          { aiSystemId: sys.id, evaluationId: String(f.evaluationId), runId: String(f.runId), sourceRunId: String(f.sourceRunId), agentId: String(f.agentId), agentKey: String(f.runAgentKey), agentRevision: Number(f.agentRevision),
            policyId: String(f.policyId), policyRevision: Number(f.policyRevision), catalogRevision: Number(f.catalogRevision), findingKey: String(f.findingKey), findingCategory: String(f.category), checkCode: String(f.checkCode),
            outcome: String(f.outcome), wouldBlock: f.wouldBlock === true, approvalStatus: f.approvalStatus ?? null, eventId: f.eventId ?? null, sourceEventId: f.sourceEventId ?? null, toolKey: f.toolKey ?? null,
            actorAgentKey: f.agentKey ?? null, ruleRef: String(f.ruleRef), measured: f.measured ?? null, threshold: f.threshold ?? null, thresholdUnit: f.thresholdUnit ?? null, traceState: String(f.traceState),
            eventsSha256: String(f.eventsSha256), calculationVersion: String(f.calculationVersion), evaluatedAt: String(f.evaluatedAt), interpretation: AGT_NOTE,
            ...(isLimit ? { checkCurrentlyConfigured: f.checkCurrentlyConfigured ?? null } : {}) });
      }
    }

    // QUICKWIN-21 GMR-LIN-001..003 — declared lineage relationships and the latest COMPLETE AI-BOM snapshot. The
    // provider fails closed (unreadable / truncated registry source ⇒ rules skipped, alerts kept). Once an alert is
    // active, retiring the relationship or clearing its mandatory flag keeps the condition reported ("suspended"):
    // only a resolved target / a SUBMITTED evidence reference / an aligned snapshot clears it.
    const ln = s.aiLineage;
    if (!ln || !ln.available) skip(s, [...LINEAGE_RULE_IDS]);
    else {
      for (const r of ln.results) {
        records++;
        const ctx = { aiSystemId: sys.id, relationshipId: String(r.relationshipId), relationshipRevision: Number(r.revision), relationshipType: String(r.relationshipType), sourceKey: String(r.sourceKey),
          targetKey: String(r.targetKey), relationshipStatus: String(r.status), mandatory: r.mandatory === true, suspended: r.suspended === true, provenanceType: String(r.provenanceType),
          targetReferenceState: String(r.targetState), targetCategory: r.targetCategory ?? null, evidenceId: r.evidenceId ?? null, evidenceStatus: r.evidenceStatus ?? null, dependencyEvidence: 'NOT_VERIFIED', interpretation: LIN_NOTE };
        const sus = r.suspended ? '|suspended' : '';
        const label = `${clip(r.relationshipType, 40)} ${clip(r.sourceKey, 80)} → ${clip(r.targetKey, 80)}`;
        if (r.lin001) add('GMR-LIN-001', s, String(r.relationshipId), String(r.relationshipId), `r${r.revision}:${r.targetState}${sus}`, `Mandatory lineage reference unresolved: ${label}`,
          `Declared relationship ${r.relationshipId} (revision ${r.revision}${r.suspended ? `, now ${r.status === 'ACTIVE' ? 'not mandatory' : 'retired'} — alert kept until the reference resolves` : ''}) targets a component whose reference state is ${r.targetState}. ${LIN_NOTE}`, ctx);
        if (r.lin002) add('GMR-LIN-002', s, String(r.relationshipId), String(r.relationshipId), `r${r.revision}:${r.evidenceId ?? 'none'}:${r.evidenceStatus ?? 'none'}${sus}`, `Mandatory lineage relationship without evidence reference: ${label}`,
          `Declared relationship ${r.relationshipId} (revision ${r.revision}) ${r.evidenceId ? `references evidence ${r.evidenceId} with status ${r.evidenceStatus ?? 'not found for this AI system'}` : 'references no evidence record'}; a SUBMITTED evidence reference of this AI system is expected for a mandatory relationship. ${LIN_NOTE}`, ctx);
      }
      const snap = ln.snapshot;
      if (ln.snapshotUnevaluable) skip(s, ['GMR-LIN-003']);
      if (snap) {
        records++;
        if (Number(snap.diffCount) > 0) {
          const diffs = /** @type {Array<Record<string, any>>} */ (snap.diffs);
          add('GMR-LIN-003', s, sys.id, String(snap.snapshotId), `${snap.snapshotId}:${snap.diffCount}:${shortDigest(JSON.stringify(diffs))}`, `AI-BOM snapshot v${snap.snapshotVersion} of ${sys.name} is not aligned with current records`,
            `Snapshot ${snap.snapshotId} (version ${snap.snapshotVersion}, generated ${snap.generatedAt}) differs from the current inventory in ${snap.diffCount} technical component(s). A new snapshot may be generated; nothing is regenerated automatically. ${LIN_NOTE}`,
            { aiSystemId: sys.id, snapshotId: String(snap.snapshotId), snapshotVersion: Number(snap.snapshotVersion), contentSha256: String(snap.contentSha256), differenceCount: Number(snap.diffCount),
              differences: diffs.slice(0, CONTEXT_CHANGES_MAX), interpretation: LIN_NOTE });
        }
      }
    }

    // QUICKWIN-22 GMR-TPR-001..005 — declared supplier dependencies, latest assessment revisions, live QW14 evidence
    // states and recorded concentration counts. The provider fails closed (unreadable / truncated ⇒ rules skipped,
    // alerts kept). Once an alert is active, retiring a dependency, changing its materiality or recording a revision
    // that omits the information keeps the condition reported ("suspended"); only a compatible, complete later
    // observation of the recorded condition's absence clears it.
    const tp = s.thirdPartyRisk;
    if (!tp || !tp.available) skip(s, [...THIRD_PARTY_RULE_IDS]);
    else {
      for (const r of tp.results) {
        records++;
        const sus = r.suspended ? '|suspended' : '';
        const label = `${clip(r.supplierName, 80)} — ${clip(r.offeringName, 80)}`;
        const base = { aiSystemId: sys.id, supplierId: r.supplierId ?? null, supplierName: r.supplierName ?? null, offeringId: r.offeringId ?? null, offeringName: r.offeringName ?? null, dependencyId: r.dependencyId ?? null,
          suspended: r.suspended === true, suspendedReason: r.suspendedReason ?? null, supplierVerification: 'NOT_VERIFIED', interpretation: TPR_NOTE };
        if (r.kind === 'DEPENDENCY' && r.tpr001) add('GMR-TPR-001', s, String(r.dependencyId), String(r.dependencyId), `r${r.revision}:${r.status}:${r.requirement}:no-assessment${sus}`,
          `Mandatory supplier dependency without recorded assessment: ${label}`,
          `Dependency ${r.dependencyId} (revision ${r.revision}, ${r.requirement}${r.suspended ? `, now ${r.suspendedReason}` : ''}) has no recorded due-diligence assessment. ${TPR_NOTE}`,
          { ...base, dependencyRevision: Number(r.revision), dependencyStatus: String(r.status), requirement: String(r.requirement), materiality: String(r.materiality) });
        if (r.kind === 'ASSESSMENT') {
          const ctx = { ...base, assessmentId: String(r.assessmentId), assessmentRevision: Number(r.revision), questionnaireVersion: String(r.questionnaireVersion) };
          if (r.tpr002) {
            const probs = /** @type {Array<Record<string, any>>} */ (r.evidenceProblems ?? []);
            add('GMR-TPR-002', s, String(r.assessmentId), String(r.assessmentId), `r${r.revision}:${shortDigest(JSON.stringify(probs))}${sus}`, `Supplier evidence missing or unavailable: ${label}`,
              `Assessment ${r.assessmentId} revision ${r.revision} has ${probs.length} evidence problem(s): ${probs.slice(0, 4).map((p) => p.questionId ? `${p.questionId} ${p.problem}` : `${p.evidenceId} ${p.state}`).join('; ')}. Supplier evidence not verified. ${TPR_NOTE}`,
              { ...ctx, evidenceProblems: probs.slice(0, CONTEXT_FINDINGS_MAX) });
          }
          if (r.tpr003) add('GMR-TPR-003', s, `${r.assessmentId}:reassessment`, String(r.assessmentId), `r${r.revision}:${r.nextReassessmentDate ?? 'not-declared'}${sus}`, `Supplier reassessment due: ${label}`,
            r.nextReassessmentDate ? `Assessment ${r.assessmentId} revision ${r.revision} declares the next reassessment for ${r.nextReassessmentDate}, before ${r.today} (UTC). ${TPR_NOTE}`
              : `Assessment ${r.assessmentId} revision ${r.revision} declares no next reassessment date; the earlier reassessment-due condition is kept until a later revision declares a date that is not past. ${TPR_NOTE}`,
            { ...ctx, nextReassessmentDate: r.nextReassessmentDate ?? null, evaluatedOn: String(r.today), dateDeclared: r.nextReassessmentDate !== null && r.nextReassessmentDate !== undefined });
        }
        if (r.kind === 'CONTROL' && r.tpr004) add('GMR-TPR-004', s, `${r.assessmentId}:${r.controlId}`, String(r.assessmentId), `r${r.revision}:${r.controlId}:${r.status}${sus}`,
          `Declared contractual gap ${r.controlId} for ${label}`,
          `Assessment ${r.assessmentId} revision ${r.revision} records ${r.controlId} (${clip(r.controlTitle, 80)}) as ${r.status} for a material dependency${r.suspended ? ` (${r.suspendedReason}; kept until the control is declared documented or not applicable)` : ''}. Contractual evidence unavailable is not interpreted legally. ${TPR_NOTE}`,
          { ...base, assessmentId: String(r.assessmentId), assessmentRevision: Number(r.revision), controlId: String(r.controlId), controlStatus: String(r.status) });
        if (r.kind === 'CONCENTRATION' && r.tpr005) add('GMR-TPR-005', s, `concentration:${r.supplierId}`, String(r.supplierId), `${r.count}>=${r.threshold}:${shortDigest(JSON.stringify(r.systemIds))}`,
          `Recorded supplier concentration: ${clip(r.supplierName, 80)} (${r.count} systems)`,
          `${r.count} distinct non-retired registered AI systems (threshold ${r.threshold}) have ACTIVE MANDATORY dependencies on ${clip(r.supplierName, 80)}, including this one. A recorded concentration indicator — no outage is predicted. ${TPR_NOTE}`,
          { ...base, concentrationCount: Number(r.count), threshold: Number(r.threshold), dependentSystemIds: /** @type {string[]} */ (r.systemIds).slice(0, CONTEXT_FINDINGS_MAX), calculationVersion: String(r.calculationVersion) });
      }
    }

    // QUICKWIN-23 GMR-REG-001..004 — recorded applicability dispositions and control crosswalks with live evidence /
    // record states. The provider pre-computes each condition (pure domain/regulatoryCrosswalk.mjs) and fails closed:
    // unreadable / truncated ⇒ rules skipped, alerts kept. Nothing here is a legal or compliance determination.
    const rc = s.regulatoryCrosswalk;
    if (!rc || !rc.available) skip(s, [...REGULATORY_RULE_IDS]);
    else {
      for (const r of rc.results) {
        records++;
        if (!REGULATORY_RULE_IDS.includes(String(r.ruleId))) continue;
        add(String(r.ruleId), s, String(r.sourceKey), String(r.sourceRecordId), String(r.sourceRevision), String(r.title), String(r.description),
          { aiSystemId: sys.id, ...(r.context ?? {}), legalDetermination: 'NOT_PERFORMED', complianceDetermination: 'NOT_PERFORMED' });
      }
    }

    // QUICKWIN-24 GMR-INC-001..003 — recorded incident statuses, triage due dates, response-action target dates and
    // reporting-review dispositions of incidents whose PRIMARY system is this one. The provider pre-computes each
    // condition (pure domain/incidentManagement.mjs) and fails closed: unreadable / truncated ⇒ rules skipped, alerts
    // kept. Nothing here confirms an incident, infers severity or determines a reporting obligation or deadline.
    const im = s.incidentManagement;
    if (!im || !im.available) skip(s, [...INCIDENT_RULE_IDS]);
    else {
      for (const r of im.results) {
        records++;
        if (!INCIDENT_RULE_IDS.includes(String(r.ruleId))) continue;
        add(String(r.ruleId), s, String(r.sourceKey), String(r.sourceRecordId), String(r.sourceRevision), String(r.title), String(r.description),
          { aiSystemId: sys.id, ...(r.context ?? {}), incidentConfirmation: 'NOT_PERFORMED', legalDetermination: 'NOT_PERFORMED', deadlineCalculation: 'NOT_PERFORMED' });
      }
    }

    // QUICKWIN-25 GMR-OPS-001..004 — recorded responsibility assignments, oversight schedules / sessions, follow-up
    // action due dates and escalation target dates of operating-model records SCOPED to this AI system. The provider
    // pre-computes each condition (pure domain/operatingModel.mjs) and fails closed: unreadable / truncated ⇒ rules
    // skipped, alerts kept. Nothing here determines organisational authority, approves anything or scores effectiveness.
    const om = s.operatingModel;
    if (!om || !om.available) skip(s, [...OPERATING_MODEL_RULE_IDS]);
    else {
      for (const r of om.results) {
        records++;
        if (!OPERATING_MODEL_RULE_IDS.includes(String(r.ruleId))) continue;
        add(String(r.ruleId), s, String(r.sourceKey), String(r.sourceRecordId), String(r.sourceRevision), String(r.title), String(r.description),
          { aiSystemId: sys.id, ...(r.context ?? {}), authorizationEffect: 'NONE', organisationalAuthorityDetermination: 'NOT_PERFORMED', effectivenessScore: 'NOT_COMPUTED' });
      }
    }
  }

  const ruleResults = MONITORING_RULES.map((r) => ({
    ruleId: r.ruleId, ruleVersion: r.version,
    status: /** @type {'EVALUATED' | 'SOURCE_UNAVAILABLE'} */ ([...unavailable].some((k) => k.endsWith('|' + r.ruleId)) ? 'SOURCE_UNAVAILABLE' : 'EVALUATED'),
    triggered: conditions.filter((c) => c.ruleId === r.ruleId).length,
  }));
  return { conditions, unavailable, evaluatedSystems, ruleResults, recordsEvaluated: records };
}

/**
 * @param {{ conditions: Condition[], unavailable: Set<string>, evaluatedSystems: Set<string>, existing: Array<{ correlationKey: string, alert: Record<string, any> }>, at: string, evaluationId: string,
 *   newAlertId: () => string, newEventId: () => string }} input
 */
export function reconcileAlerts({ conditions, unavailable, evaluatedSystems, existing, at, evaluationId, newAlertId, newEventId }) {
  const byKey = new Map(existing.map((x) => [x.correlationKey, x.alert]));
  /** @type {Array<{ alert: Record<string, any>, correlationKey: string, event: Record<string, any> }>} */
  const inserts = [];
  /** @type {Array<{ alertId: string, expectedRevision: number, next: Record<string, any>, event: Record<string, any> | null }>} */
  const updates = [];
  const summary = { newAlerts: 0, recurredAlerts: 0, sourceChanges: 0, existingActive: 0, clearedAlerts: 0, unavailableAlerts: 0 };
  /** @param {Record<string, any>} prev @param {Record<string, any>} next @param {string} type @param {string | null} note */
  const ev = (prev, next, type, note) => ({ eventId: newEventId(), alertId: next.alertId, systemId: next.systemId, eventType: type, previousStatus: prev ? alertStatus(/** @type {any} */ (prev)) : null,
    newStatus: alertStatus(/** @type {any} */ (next)), sourceRevision: next.sourceRevision, evaluationId, note, recordedAt: at, resultingRevision: next.revision, recordedBy: null, actorVerification: 'unverified' });
  const present = new Set();

  for (const c of conditions) {
    present.add(c.correlationKey);
    const prev = byKey.get(c.correlationKey);
    const facts = { ruleVersion: c.ruleVersion, severity: c.severity, category: c.category, sourceType: c.sourceType, sourceRecordId: c.sourceRecordId, sourceRevision: c.sourceRevision, title: c.title, description: c.description, context: c.context };
    if (!prev) {
      const alert = { alertId: newAlertId(), systemId: c.systemId, ruleId: c.ruleId, ...facts, conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null, acknowledgmentNote: null,
        acknowledgedBy: null, actorVerification: 'unverified', evaluationResult: 'CONDITION_PRESENT', firstDetectedAt: at, occurrence: 1, occurrenceDetectedAt: at, lastEvaluatedAt: at, lastEvaluationId: evaluationId,
        clearedAt: null, clearReason: null, updatedAt: at, revision: 1 };
      inserts.push({ alert, correlationKey: c.correlationKey, event: ev(/** @type {any} */ (null), alert, 'DETECTED', null) });
      summary.newAlerts++;
      continue;
    }
    if (prev.conditionState === 'CLEARED') {
      const next = { ...prev, ...facts, conditionState: 'ACTIVE', acknowledgment: 'UNACKNOWLEDGED', acknowledgedAt: null, acknowledgmentNote: null, evaluationResult: 'CONDITION_PRESENT',
        occurrence: prev.occurrence + 1, occurrenceDetectedAt: at, lastEvaluatedAt: at, lastEvaluationId: evaluationId, clearedAt: null, clearReason: null, updatedAt: at, revision: prev.revision + 1 };
      updates.push({ alertId: prev.alertId, expectedRevision: prev.revision, next, event: ev(prev, next, 'RECURRED', `Condition detected again (occurrence ${next.occurrence}); prior acknowledgment applies to the earlier occurrence only.`) });
      summary.recurredAlerts++;
      continue;
    }
    const changed = prev.sourceRevision !== c.sourceRevision || prev.ruleVersion !== c.ruleVersion || prev.severity !== c.severity;
    const restored = prev.evaluationResult === 'SOURCE_UNAVAILABLE';
    if (changed || restored) {
      const next = { ...prev, ...facts, evaluationResult: 'CONDITION_PRESENT', lastEvaluatedAt: at, lastEvaluationId: evaluationId, updatedAt: at, revision: prev.revision + 1 };
      updates.push({ alertId: prev.alertId, expectedRevision: prev.revision, next,
        event: ev(prev, next, changed ? 'SOURCE_CHANGED' : 'EVALUATION_RESTORED', changed ? `Source changed from ${prev.sourceRevision} to ${c.sourceRevision}; condition still present.` : 'Source readable again; condition still present.') });
      if (changed) summary.sourceChanges++;
    } else {
      updates.push({ alertId: prev.alertId, expectedRevision: prev.revision, next: { ...prev, lastEvaluatedAt: at, lastEvaluationId: evaluationId }, event: null });
    }
    summary.existingActive++;
  }

  for (const { correlationKey: key, alert: prev } of existing) {
    if (present.has(key)) continue;
    const scopeKnown = evaluatedSystems.has(prev.systemId) && !unavailable.has(`${prev.systemId}|${prev.ruleId}`);
    if (!scopeKnown) {
      if (prev.conditionState !== 'ACTIVE') continue;
      summary.unavailableAlerts++;
      if (prev.evaluationResult === 'SOURCE_UNAVAILABLE') continue;
      const next = { ...prev, evaluationResult: 'SOURCE_UNAVAILABLE', updatedAt: at, revision: prev.revision + 1 };
      updates.push({ alertId: prev.alertId, expectedRevision: prev.revision, next, event: ev(prev, next, 'EVALUATION_UNAVAILABLE', 'A required source could not be read; the alert remains active and was not cleared.') });
      continue;
    }
    if (prev.conditionState === 'CLEARED') {
      updates.push({ alertId: prev.alertId, expectedRevision: prev.revision, next: { ...prev, lastEvaluatedAt: at, lastEvaluationId: evaluationId }, event: null });
      continue;
    }
    const rule = /** @type {any} */ (ruleById(prev.ruleId));
    const reason = clip(`Condition no longer present in stored records. ${rule ? rule.clearCondition : ''}`, 500);
    const next = { ...prev, conditionState: 'CLEARED', evaluationResult: 'CONDITION_ABSENT', clearedAt: at, clearReason: reason, lastEvaluatedAt: at, lastEvaluationId: evaluationId, updatedAt: at, revision: prev.revision + 1 };
    updates.push({ alertId: prev.alertId, expectedRevision: prev.revision, next, event: ev(prev, next, 'CLEARED', reason) });
    summary.clearedAlerts++;
  }
  return { inserts, updates, summary };
}
