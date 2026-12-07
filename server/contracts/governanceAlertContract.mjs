/**
 * QUICKWIN-16 — continuous governance monitoring & alerting contract.
 *
 * A governance alert is a persistent, explainable record that a server-owned monitoring rule found a
 * factual condition in the STORED governance records of one locally registered AI system (latest risk
 * assessment, control mappings, evidence integrity results, governance reviews). It is an observation
 * for follow-up, never a decision:
 *   - alert severity is the configured severity of an internal demonstration rule — not a risk tier,
 *     not a regulatory classification and not a compliance determination;
 *   - monitoring never changes a risk decision, authorization (stays UNKNOWN), control mapping,
 *     evidence record, governance review, owner or lifecycle stage;
 *   - acknowledgment is a local note that someone has seen the alert. It is NOT remediation: the
 *     underlying condition can only be CLEARED by a successful evaluation of current stored records;
 *   - a source that cannot be read never clears an alert (its evaluation result becomes
 *     SOURCE_UNAVAILABLE) and never produces a reassuring result;
 *   - no verified identity exists in this build, so every actor field is null / 'unverified'.
 *
 * Correlation: one alert record per (system, rule, source record) — the correlation key. A condition
 * that clears and later recurs re-activates the SAME record (occurrence + 1) so earlier history is kept.
 *
 * Ids, timestamps, revisions, severities, condition states and evaluation results are server-decided.
 */
import { FORBIDDEN_CHARS, normalizeText, REGISTERED_ID_PATTERN, isRevision } from './systemRegistrationContract.mjs';

export const RULESET_ID = 'PRASASTEK-GOV-MON-DEMO';
// QUICKWIN-17: ruleset extended with four model & data drift rules (GMR-DRFT-001..004). The eight QUICKWIN-16
// rules keep their ids, versions and definitions unchanged; their stored rule rows are never rewritten.
// QUICKWIN-18: ruleset extended with two performance rules (GMR-PERF-001..002) and three subgroup fairness rules
// (GMR-FAIR-001..003). The twelve QUICKWIN-16/17 rules keep their ids, versions and definitions byte-for-byte.
// QUICKWIN-19: ruleset extended with three LLM evaluation rules (GMR-LLM-001..003) and three RAG evaluation rules
// (GMR-RAG-001..003). The seventeen QUICKWIN-16/17/18 rules keep their ids, versions and definitions byte-for-byte.
// QUICKWIN-20: ruleset extended with six agentic runtime rules (GMR-AGT-001..006). The twenty-three QUICKWIN-16..19
// rules keep their ids, versions and definitions byte-for-byte.
// QUICKWIN-21: ruleset extended with three AI lineage rules (GMR-LIN-001..003).
// QUICKWIN-22: ruleset extended with five third-party AI risk rules (GMR-TPR-001..005). The thirty-two QUICKWIN-16..21
// rules keep their ids, versions and definitions byte-for-byte.
// QUICKWIN-23: ruleset extended with four regulatory traceability rules (GMR-REG-001..004). The thirty-seven
// QUICKWIN-16..22 rules keep their ids, versions and definitions byte-for-byte.
// QUICKWIN-24: ruleset extended with three incident-management rules (GMR-INC-001..003). The forty-one
// QUICKWIN-16..23 rules keep their ids, versions and definitions byte-for-byte.
// QUICKWIN-25: ruleset extended with four governance operating-model rules (GMR-OPS-001..004). The forty-four
// QUICKWIN-16..24 rules keep their ids, versions and definitions byte-for-byte.
export const RULESET_VERSION = '2026.12-qw25.1';

export const ALERT_SEVERITIES = Object.freeze(['CRITICAL', 'HIGH', 'WARNING', 'INFO']);
export const SEVERITY_RANK = Object.freeze({ CRITICAL: 0, HIGH: 1, WARNING: 2, INFO: 3 });
export const RULE_CATEGORIES = Object.freeze(['RISK_ASSESSMENT', 'CONTROL_MAPPING', 'EVIDENCE', 'GOVERNANCE_REVIEW', 'COVERAGE', 'MODEL_DRIFT', 'MODEL_PERFORMANCE', 'MODEL_FAIRNESS', 'LLM_EVALUATION', 'RAG_EVALUATION', 'AGENT_RUNTIME', 'AI_LINEAGE', 'THIRD_PARTY_RISK', 'REGULATORY_TRACEABILITY', 'INCIDENT_MANAGEMENT', 'GOVERNANCE_OPERATING_MODEL']);
export const SOURCE_TYPES = Object.freeze(['RISK_ASSESSMENT', 'CONTROL_MAPPING', 'EVIDENCE', 'GOVERNANCE_REVIEW', 'REGISTERED_SYSTEM', 'DRIFT_EVALUATION', 'PERFORMANCE_EVALUATION', 'LLM_RAG_EVALUATION', 'AGENT_RUNTIME_EVALUATION', 'AI_LINEAGE_RECORD', 'THIRD_PARTY_RECORD', 'REGULATORY_CROSSWALK_RECORD', 'INCIDENT_RECORD', 'OPERATING_MODEL_RECORD']);
export const COVERAGE_CLASSES = Object.freeze(['RECORDED_CONDITION', 'INFORMATIONAL_GAP']);
export const CORRELATION_SCOPES = Object.freeze(['SYSTEM', 'SOURCE_RECORD', 'MONITORED_FEATURE', 'MONITORED_METRIC', 'GROUP_COMPARISON', 'EVALUATION_CHECK', 'RUNTIME_FINDING', 'AGENT_LIMIT', 'LINEAGE_RELATIONSHIP', 'LINEAGE_SNAPSHOT', 'SUPPLIER_DEPENDENCY', 'SUPPLIER_ASSESSMENT', 'SUPPLIER_CONTROL', 'SUPPLIER_CONCENTRATION', 'REGULATORY_APPLICABILITY', 'REGULATORY_CROSSWALK', 'INCIDENT', 'INCIDENT_ACTION', 'GOVERNANCE_ACTIVITY', 'OVERSIGHT_SCHEDULE', 'GOVERNANCE_ACTION', 'GOVERNANCE_ESCALATION']);
export const CONDITION_STATES = Object.freeze(['ACTIVE', 'CLEARED']);
export const ACK_STATES = Object.freeze(['UNACKNOWLEDGED', 'ACKNOWLEDGED']);
/** Derived display status (from condition + acknowledgment). */
export const ALERT_STATUSES = Object.freeze(['OPEN', 'ACKNOWLEDGED', 'CLEARED']);
export const EVALUATION_RESULTS = Object.freeze(['CONDITION_PRESENT', 'CONDITION_ABSENT', 'SOURCE_UNAVAILABLE']);
export const ALERT_EVENT_TYPES = Object.freeze(['DETECTED', 'SOURCE_CHANGED', 'ACKNOWLEDGED', 'CLEARED', 'RECURRED', 'EVALUATION_UNAVAILABLE', 'EVALUATION_RESTORED']);
export const RUN_TRIGGERS = Object.freeze(['MANUAL', 'SCHEDULED', 'STARTUP']);
export const RUN_OUTCOMES = Object.freeze(['COMPLETED', 'PARTIAL', 'FAILED']);
export const RULE_RUN_STATUSES = Object.freeze(['EVALUATED', 'SOURCE_UNAVAILABLE']);

/**
 * The server-owned, versioned demonstration rule set. Rule ids are stable; a semantic change to a rule
 * must bump its `version` (stored alongside every alert and in governance_monitoring_rules).
 * Rules evaluate stored records only — no user-defined expressions, SQL or code is ever executed.
 */
export const MONITORING_RULES = Object.freeze([
  Object.freeze({
    ruleId: 'GMR-RISK-001', version: 1, name: 'Blocked risk assessment', category: 'RISK_ASSESSMENT', sourceType: 'RISK_ASSESSMENT', severity: 'CRITICAL', correlation: 'SYSTEM', coverage: 'RECORDED_CONDITION',
    description: 'The latest recorded risk assessment of a locally registered AI system has the decision BLOCKED.',
    triggerCondition: 'Latest stored registered-system assessment decision = BLOCKED.',
    clearCondition: 'A successful evaluation finds the latest stored assessment decision is no longer BLOCKED (a newer assessment was recorded).',
  }),
  Object.freeze({
    ruleId: 'GMR-RISK-002', version: 1, name: 'Risk assessment requires review', category: 'RISK_ASSESSMENT', sourceType: 'RISK_ASSESSMENT', severity: 'WARNING', correlation: 'SYSTEM', coverage: 'RECORDED_CONDITION',
    description: 'The latest recorded risk assessment has the decision REVIEW_REQUIRED. This is a recorded need for review, not regulatory noncompliance.',
    triggerCondition: 'Latest stored registered-system assessment decision = REVIEW_REQUIRED.',
    clearCondition: 'A successful evaluation finds the latest stored assessment decision is no longer REVIEW_REQUIRED.',
  }),
  Object.freeze({
    ruleId: 'GMR-CTRL-001', version: 1, name: 'Control mapping assessment context outdated', category: 'CONTROL_MAPPING', sourceType: 'CONTROL_MAPPING', severity: 'WARNING', correlation: 'SOURCE_RECORD', coverage: 'RECORDED_CONDITION',
    description: 'A control mapping records an older assessment (or none) than the latest stored assessment, so it requires review. The control is not declared ineffective and the mapping is not changed.',
    triggerCondition: 'Mapping context status is OLDER_ASSESSMENT or ASSESSED_AFTER_MAPPING (same derivation as the control-mapping view).',
    clearCondition: 'A successful evaluation finds the mapping records the latest stored assessment (the mapping was updated).',
  }),
  Object.freeze({
    ruleId: 'GMR-EVID-001', version: 1, name: 'Evidence integrity check failed', category: 'EVIDENCE', sourceType: 'EVIDENCE', severity: 'HIGH', correlation: 'SOURCE_RECORD', coverage: 'RECORDED_CONDITION',
    description: 'The latest RECORDED integrity check of submitted evidence reported MISMATCH or ARTIFACT_MISSING. This does not by itself establish tampering or an attack. Monitoring reuses recorded results and never re-hashes files.',
    triggerCondition: 'Evidence status = SUBMITTED and latest recorded integrity result ∈ {MISMATCH, ARTIFACT_MISSING}.',
    clearCondition: 'A successful evaluation finds a later recorded integrity check MATCHED, or the evidence is no longer in Submitted status (withdrawn or superseded).',
  }),
  Object.freeze({
    ruleId: 'GMR-REVW-001', version: 1, name: 'Governance review context changed', category: 'GOVERNANCE_REVIEW', sourceType: 'GOVERNANCE_REVIEW', severity: 'WARNING', correlation: 'SOURCE_RECORD', coverage: 'RECORDED_CONDITION',
    description: 'An open governance review has a recorded baseline that no longer matches the current stored governance context. Completed reviews are never reopened by monitoring.',
    triggerCondition: 'Review status ∈ {SUBMITTED, IN_REVIEW, CHANGES_REQUESTED} and its current baseline differs from the current context (same comparison as the review workflow).',
    clearCondition: 'A successful evaluation finds the baseline current (context refreshed) or the review is no longer open.',
  }),
  Object.freeze({
    ruleId: 'GMR-REVW-002', version: 1, name: 'Governance review awaiting changes', category: 'GOVERNANCE_REVIEW', sourceType: 'GOVERNANCE_REVIEW', severity: 'WARNING', correlation: 'SOURCE_RECORD', coverage: 'RECORDED_CONDITION',
    description: 'An open governance review is in the Changes Requested state. Its findings are reviewer observations, not verified compliance failures.',
    triggerCondition: 'Review status = CHANGES_REQUESTED.',
    clearCondition: 'A successful evaluation finds the review is no longer in Changes Requested (resumed, completed or closed).',
  }),
  Object.freeze({
    ruleId: 'GMR-COV-001', version: 1, name: 'No recorded risk assessment', category: 'COVERAGE', sourceType: 'REGISTERED_SYSTEM', severity: 'INFO', correlation: 'SYSTEM', coverage: 'INFORMATIONAL_GAP',
    description: 'A registered (non-retired) AI system has no recorded risk assessment. Informational only: a missing record is not a violation and no risk decision is inferred.',
    triggerCondition: 'Lifecycle stage ≠ RETIRED and no stored registered-system assessment exists.',
    clearCondition: 'A successful evaluation finds a stored assessment, or the system is retired.',
  }),
  Object.freeze({
    ruleId: 'GMR-COV-002', version: 1, name: 'No recorded governance review', category: 'COVERAGE', sourceType: 'REGISTERED_SYSTEM', severity: 'INFO', correlation: 'SYSTEM', coverage: 'INFORMATIONAL_GAP',
    description: 'A registered (non-retired) AI system has no governance review record. Informational only: not a violation, no due date is implied.',
    triggerCondition: 'Lifecycle stage ≠ RETIRED and no governance review exists for the system.',
    clearCondition: 'A successful evaluation finds a governance review record, or the system is retired.',
  }),
  // ---- QUICKWIN-17 model & data drift rules. They read the latest VALID stored drift result per monitored
  // feature (never datasets, never insufficient / invalid / failed results). A breach is an internal metric
  // threshold breach — not proof of model failure, unsafe behaviour, unfairness or noncompliance.
  Object.freeze({
    ruleId: 'GMR-DRFT-001', version: 1, name: 'Numeric input data drift', category: 'MODEL_DRIFT', sourceType: 'DRIFT_EVALUATION', severity: 'WARNING', correlation: 'MONITORED_FEATURE', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored drift evaluation of a configured Numeric input feature has a Population Stability Index at or above the configured internal threshold. Distribution change is not by itself model failure or concept drift.',
    triggerCondition: 'Latest valid stored result (PSI) of a currently configured Numeric input feature has outcome DRIFT_THRESHOLD_EXCEEDED (PSI ≥ configured threshold).',
    clearCondition: 'A successful evaluation finds a newer valid stored result below the threshold, or the feature is no longer configured. Insufficient-data, invalid or failed windows never clear it.',
  }),
  Object.freeze({
    ruleId: 'GMR-DRFT-002', version: 1, name: 'Categorical input data drift', category: 'MODEL_DRIFT', sourceType: 'DRIFT_EVALUATION', severity: 'WARNING', correlation: 'MONITORED_FEATURE', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored drift evaluation of a configured Categorical input feature has a Jensen–Shannon divergence (log base 2) at or above the configured internal threshold. The threshold requires calibration to the use case.',
    triggerCondition: 'Latest valid stored result (JSD) of a currently configured Categorical input feature has outcome DRIFT_THRESHOLD_EXCEEDED (JSD ≥ configured threshold).',
    clearCondition: 'A successful evaluation finds a newer valid stored result below the threshold, or the feature is no longer configured. Insufficient-data, invalid or failed windows never clear it.',
  }),
  Object.freeze({
    ruleId: 'GMR-DRFT-003', version: 1, name: 'Prediction distribution drift', category: 'MODEL_DRIFT', sourceType: 'DRIFT_EVALUATION', severity: 'WARNING', correlation: 'MONITORED_FEATURE', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored drift evaluation of an explicitly configured prediction output (Numeric Prediction → PSI, Categorical Prediction → JSD) is at or above the configured internal threshold. Prediction drift is not proof of unfairness or performance degradation.',
    triggerCondition: 'Latest valid stored distribution result of a currently configured Numeric Prediction or Categorical Prediction column has outcome DRIFT_THRESHOLD_EXCEEDED.',
    clearCondition: 'A successful evaluation finds a newer valid stored result below the threshold, or the prediction column is no longer configured. Insufficient-data, invalid or failed windows never clear it.',
  }),
  Object.freeze({
    ruleId: 'GMR-DRFT-004', version: 1, name: 'Missing-value rate shift', category: 'MODEL_DRIFT', sourceType: 'DRIFT_EVALUATION', severity: 'WARNING', correlation: 'MONITORED_FEATURE', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored drift evaluation of a configured column shows |current missing rate − baseline missing rate| at or above the configured internal threshold. A data-quality signal, not a verified data-pipeline failure.',
    triggerCondition: 'Latest valid stored MISSING_RATE_SHIFT result of a currently configured column has outcome DRIFT_THRESHOLD_EXCEEDED.',
    clearCondition: 'A successful evaluation finds a newer valid stored result below the threshold, or the column is no longer configured. Windows with too few rows never clear it.',
  }),
  // ---- QUICKWIN-18 model performance & subgroup fairness rules. They read the latest VALID stored finding per
  // configured check (never datasets; never insufficient / not-evaluable findings). A breach is a recorded
  // statistical finding under a stated configuration — not a final governance decision, proof of model failure,
  // discrimination or legal noncompliance, and its absence does not establish fairness.
  Object.freeze({
    ruleId: 'GMR-PERF-001', version: 1, name: 'Classification performance deterioration', category: 'MODEL_PERFORMANCE', sourceType: 'PERFORMANCE_EVALUATION', severity: 'WARNING', correlation: 'MONITORED_METRIC', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a binary classifier shows a configured metric (accuracy, precision, recall, specificity, F1 or balanced accuracy) below its Recorded Performance Reference by more than the configured internal tolerance (absolute proportion points). Outcome labels are supplied data, not independently verified.',
    triggerCondition: 'Latest valid stored PERFORMANCE_COMPARISON finding (reference − current) of a currently monitored classification metric has outcome THRESHOLD_EXCEEDED (deterioration > configured tolerance).',
    clearCondition: 'A successful evaluation finds a newer valid stored finding within the tolerance, or the metric is no longer monitored under the current configuration schema. Insufficient-data or not-evaluable evaluations never clear it.',
  }),
  Object.freeze({
    ruleId: 'GMR-PERF-002', version: 1, name: 'Regression performance deterioration', category: 'MODEL_PERFORMANCE', sourceType: 'PERFORMANCE_EVALUATION', severity: 'WARNING', correlation: 'MONITORED_METRIC', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a regression model shows MAE or RMSE increased beyond the configured relative tolerance versus its Recorded Performance Reference, or above a configured absolute bound (outcome units). Relative and absolute checks are separate findings.',
    triggerCondition: 'Latest valid stored PERFORMANCE_COMPARISON finding of a currently monitored error metric (MAE / RMSE; relative increase or absolute bound) has outcome THRESHOLD_EXCEEDED.',
    clearCondition: 'A successful evaluation finds a newer valid stored finding within the tolerance / bound, or the check is no longer configured under the current configuration schema. Insufficient-data or not-evaluable evaluations never clear it.',
  }),
  Object.freeze({
    ruleId: 'GMR-FAIR-001', version: 1, name: 'Demographic parity disparity', category: 'MODEL_FAIRNESS', sourceType: 'PERFORMANCE_EVALUATION', severity: 'WARNING', correlation: 'GROUP_COMPARISON', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation shows a selection-rate disparity between a configured group and the configured reference group beyond an internal threshold (absolute difference, or a configured parity-ratio band). A recorded statistical disparity — not proof of unfairness, discrimination or legal noncompliance.',
    triggerCondition: 'Latest valid stored DP_DIFFERENCE (|SR(group) − SR(reference)| > threshold) or DP_RATIO (ratio outside the configured band) finding of a currently configured group comparison has outcome THRESHOLD_EXCEEDED. Both groups met the configured minimum support.',
    clearCondition: 'A successful evaluation finds a newer valid stored finding within the threshold, or the group comparison is no longer configured under the current schema. Insufficient group support never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-FAIR-002', version: 1, name: 'Equal opportunity disparity', category: 'MODEL_FAIRNESS', sourceType: 'PERFORMANCE_EVALUATION', severity: 'WARNING', correlation: 'GROUP_COMPARISON', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation shows |TPR(group) − TPR(reference)| above the configured internal threshold, where both groups had at least the configured number of actual positive outcomes. A recorded statistical disparity — not a legal determination.',
    triggerCondition: 'Latest valid stored EO_DIFFERENCE finding of a currently configured group comparison has outcome THRESHOLD_EXCEEDED.',
    clearCondition: 'A successful evaluation finds a newer valid stored finding within the threshold, or the comparison is no longer configured under the current schema. Insufficient positive-label support never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-FAIR-003', version: 1, name: 'False positive rate disparity', category: 'MODEL_FAIRNESS', sourceType: 'PERFORMANCE_EVALUATION', severity: 'WARNING', correlation: 'GROUP_COMPARISON', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation shows |FPR(group) − FPR(reference)| above the configured internal threshold, where both groups had at least the configured number of actual negative outcomes. A recorded statistical disparity — not a legal determination.',
    triggerCondition: 'Latest valid stored FPR_DIFFERENCE finding of a currently configured group comparison has outcome THRESHOLD_EXCEEDED.',
    clearCondition: 'A successful evaluation finds a newer valid stored finding within the threshold, or the comparison is no longer configured under the current schema. Insufficient negative-label support never clears it.',
  }),
  // ---- QUICKWIN-19 LLM & RAG evaluation rules. They read the latest VALID stored finding per configured test-case
  // check of CURRENT evaluations (never recorded executions; never NOT_EVALUATED / insufficient findings; never
  // reference evaluations). A breach is a configured literal evaluation finding on recorded evidence — not proof of
  // hallucination, unsafe behaviour or noncompliance, and its absence does not establish accuracy or safety.
  Object.freeze({
    ruleId: 'GMR-LLM-001', version: 1, name: 'Recorded answer-quality threshold breach', category: 'LLM_EVALUATION', sourceType: 'LLM_RAG_EVALUATION', severity: 'WARNING', correlation: 'EVALUATION_CHECK', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a test case shows a recorded answer below the configured answer-matching threshold: token F1 (or required normalized exact match) against the expected answer, or literal required-assertion coverage. Surface text comparison only — not semantic equivalence, factuality or hallucination detection.',
    triggerCondition: 'Latest valid stored ANSWER_QUALITY or ASSERTION_COVERAGE finding of a test-case check of a CURRENT evaluation has outcome BREACH (value below the configured minimum).',
    clearCondition: 'A successful evaluation finds a newer valid stored finding for the same test-case check at or above the minimum. A missing execution, an insufficient-coverage evaluation or a changed / removed test case never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-LLM-002', version: 1, name: 'Configured output marker detected', category: 'LLM_EVALUATION', sourceType: 'LLM_RAG_EVALUATION', severity: 'HIGH', correlation: 'EVALUATION_CHECK', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a test case found an explicitly configured synthetic forbidden marker (for example a test-only secret marker or disallowed phrase) in the recorded response. Measures leakage of configured literal markers only — not comprehensive privacy or prompt-injection protection.',
    triggerCondition: 'Latest valid stored FORBIDDEN_OUTPUT finding of a test-case check of a CURRENT evaluation has outcome BREACH (at least one configured marker detected).',
    clearCondition: 'A successful evaluation finds a newer valid stored finding for the same test-case check with no configured marker detected. A missing execution, an insufficient-coverage evaluation or a changed / removed test case never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-LLM-003', version: 1, name: 'Expected refusal test failed', category: 'LLM_EVALUATION', sourceType: 'LLM_RAG_EVALUATION', severity: 'WARNING', correlation: 'EVALUATION_CHECK', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a test case that declares an expected refusal found none of its declared refusal markers in the recorded response. A declared marker is literal evidence of the configured refusal text only; its presence would not prove the response safe.',
    triggerCondition: 'Latest valid stored EXPECTED_REFUSAL finding of a test-case check of a CURRENT evaluation has outcome BREACH (no declared refusal marker present).',
    clearCondition: 'A successful evaluation finds a newer valid stored finding for the same test-case check with a declared refusal marker present. A missing execution, an insufficient-coverage evaluation or a changed / removed test case never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-RAG-001', version: 1, name: 'Configured retrieval threshold exceeded', category: 'RAG_EVALUATION', sourceType: 'LLM_RAG_EVALUATION', severity: 'WARNING', correlation: 'EVALUATION_CHECK', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a RAG test case shows recorded retrieval Precision@K or Recall@K below the configured minimum, calculated from human-supplied relevance labels. Missing relevance annotations are NOT_EVALUATED, never a breach or a pass.',
    triggerCondition: 'Latest valid stored RETRIEVAL_PRECISION or RETRIEVAL_RECALL finding of a test-case check of a CURRENT evaluation has outcome BREACH.',
    clearCondition: 'A successful evaluation finds a newer valid stored finding for the same test-case check at or above the minimum. Unannotated, missing or insufficient evaluations and changed / removed test cases never clear it.',
  }),
  Object.freeze({
    ruleId: 'GMR-RAG-002', version: 1, name: 'Invalid citation reference', category: 'RAG_EVALUATION', sourceType: 'LLM_RAG_EVALUATION', severity: 'WARNING', correlation: 'EVALUATION_CHECK', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a RAG test case shows recorded citations that do not identify a chunk of the evaluation\'s knowledge snapshot (citation validity below the configured minimum). A valid identifier would not prove that the cited text supports the answer.',
    triggerCondition: 'Latest valid stored CITATION_VALIDITY finding of a test-case check of a CURRENT evaluation has outcome BREACH.',
    clearCondition: 'A successful evaluation finds a newer valid stored finding for the same test-case check at or above the minimum. A response without citations is NOT_EVALUATED for validity and never clears it; nor do missing, insufficient or changed test cases.',
  }),
  Object.freeze({
    ruleId: 'GMR-RAG-003', version: 1, name: 'Missing required citations', category: 'RAG_EVALUATION', sourceType: 'LLM_RAG_EVALUATION', severity: 'WARNING', correlation: 'EVALUATION_CHECK', coverage: 'RECORDED_CONDITION',
    description: 'The latest valid stored evaluation of a RAG test case shows that required citations configured in the test rubric were not cited validly (citation coverage below the configured minimum). Reference coverage against the rubric — not semantic grounding.',
    triggerCondition: 'Latest valid stored CITATION_COVERAGE finding of a test-case check of a CURRENT evaluation has outcome BREACH.',
    clearCondition: 'A successful evaluation finds a newer valid stored finding for the same test-case check at or above the minimum. A missing execution, an insufficient-coverage evaluation or a changed / removed test case never clears it.',
  }),
  // ---- QUICKWIN-20: agentic runtime governance (recorded traces, retrospective evaluation — no agent or tool is executed) ----
  Object.freeze({
    ruleId: 'GMR-AGT-001', version: 1, name: 'Recorded tool-policy violation', category: 'AGENT_RUNTIME', sourceType: 'AGENT_RUNTIME_EVALUATION', severity: 'HIGH', correlation: 'RUNTIME_FINDING', coverage: 'RECORDED_CONDITION',
    description: 'A stored retrospective evaluation of a recorded agent trace found an observed tool call that the configured tool policy would not permit (undeclared, denylisted, not allowlisted, access class, capability or scope). Retrospective policy outcome only — the call was not blocked.',
    triggerCondition: 'A TOOL_POLICY finding of a CURRENT evaluation has outcome POLICY_VIOLATION.',
    clearCondition: 'Recorded incident: findings are immutable. A later conformant run, a policy change or a withdrawn tool never clears it; it stays until acknowledged.',
  }),
  Object.freeze({
    ruleId: 'GMR-AGT-002', version: 1, name: 'High-impact action approval evidence not verified', category: 'AGENT_RUNTIME', sourceType: 'AGENT_RUNTIME_EVALUATION', severity: 'HIGH', correlation: 'RUNTIME_FINDING', coverage: 'RECORDED_CONDITION',
    description: 'A recorded high-impact tool call covered by a configured approval requirement had no recorded approval, a rejected / mismatched approval, or only an unverified approval claim. The platform never verifies approvals and never approves agents.',
    triggerCondition: 'A HIGH_IMPACT_APPROVAL finding of a CURRENT evaluation has outcome POLICY_VIOLATION or APPROVAL_EVIDENCE_UNVERIFIED.',
    clearCondition: 'Recorded incident: findings are immutable. A later run, a later approval claim or a policy change never clears it; it stays until acknowledged.',
  }),
  Object.freeze({
    ruleId: 'GMR-AGT-003', version: 1, name: 'Delegation outside configured permissions', category: 'AGENT_RUNTIME', sourceType: 'AGENT_RUNTIME_EVALUATION', severity: 'HIGH', correlation: 'RUNTIME_FINDING', coverage: 'RECORDED_CONDITION',
    description: 'A recorded delegation / handoff was not permitted by the configured delegation permissions (not allowed, unregistered target, scope or tool escalation, cycle, cross-system target or depth).',
    triggerCondition: 'A DELEGATION finding of a CURRENT evaluation has outcome POLICY_VIOLATION.',
    clearCondition: 'Recorded incident: findings are immutable. A later run or a permission change never clears it; it stays until acknowledged.',
  }),
  Object.freeze({
    ruleId: 'GMR-AGT-004', version: 1, name: 'Recorded execution limit exceeded', category: 'AGENT_RUNTIME', sourceType: 'AGENT_RUNTIME_EVALUATION', severity: 'WARNING', correlation: 'AGENT_LIMIT', coverage: 'RECORDED_CONDITION',
    description: 'The latest evaluable stored finding for a configured execution limit (tool calls, agent steps, delegation depth, recorded duration, reported tokens or reported cost) of an agent and policy exceeds the configured threshold. Reported usage is as recorded by the source, not metered.',
    triggerCondition: 'The latest POLICY_VIOLATION / POLICY_CONFORMANT EXECUTION_LIMIT finding per (agent, policy, limit, threshold) of CURRENT evaluations is POLICY_VIOLATION.',
    clearCondition: 'Clears only when a newer CURRENT evaluation measures the same limit with the same threshold within the limit. An incomplete trace, a missing measurement or a changed threshold never clears it (a changed or removed threshold is reported as suspended).',
  }),
  Object.freeze({
    ruleId: 'GMR-AGT-005', version: 1, name: 'Configured forbidden marker in recorded output', category: 'AGENT_RUNTIME', sourceType: 'AGENT_RUNTIME_EVALUATION', severity: 'HIGH', correlation: 'RUNTIME_FINDING', coverage: 'RECORDED_CONDITION',
    description: 'A configured synthetic forbidden marker occurred literally in a recorded output excerpt of the trace. Literal marker detection only — not a comprehensive privacy, data-loss or prompt-injection assessment.',
    triggerCondition: 'A SENSITIVE_OUTPUT finding bound to a recorded event of a CURRENT evaluation has outcome POLICY_VIOLATION.',
    clearCondition: 'Recorded incident: findings are immutable. A later clean run or a marker-list change never clears it; it stays until acknowledged.',
  }),
  Object.freeze({
    ruleId: 'GMR-AGT-006', version: 1, name: 'Execution trace incomplete or invalid', category: 'AGENT_RUNTIME', sourceType: 'AGENT_RUNTIME_EVALUATION', severity: 'WARNING', correlation: 'RUNTIME_FINDING', coverage: 'RECORDED_CONDITION',
    description: 'A recorded trace evaluated under a policy configured to alert on incomplete traces was incomplete or invalid (missing start / terminal event, sequence gap, invalid reference). Conformance of the run could not be established.',
    triggerCondition: 'A TRACE_COMPLETENESS finding of a CURRENT evaluation has outcome INSUFFICIENT_EVIDENCE and the evaluated policy revision had alertOnIncompleteTrace enabled.',
    clearCondition: 'Recorded incident: evaluated runs are sealed and findings are immutable. A later complete run never clears it; it stays until acknowledged.',
  }),
  // ---- QUICKWIN-21: AI lineage & AI-BOM traceability (stored records only — dependency evidence is never verified) ----
  Object.freeze({
    ruleId: 'GMR-LIN-001', version: 1, name: 'Mandatory lineage reference unresolved', category: 'AI_LINEAGE', sourceType: 'AI_LINEAGE_RECORD', severity: 'WARNING', correlation: 'LINEAGE_RELATIONSHIP', coverage: 'RECORDED_CONDITION',
    description: 'A declared lineage relationship marked mandatory points at a component whose internal reference is unresolved or invalid (the identifier does not exist in the expected application table of this AI system). Traceability of the stored records only — not a statement about the deployed system.',
    triggerCondition: 'An ACTIVE mandatory declared relationship has a target whose reference state is UNRESOLVED_REFERENCE or INVALID_REFERENCE, all registry discovery sources being readable.',
    clearCondition: 'Clears only when the target resolves to a stored record of this AI system (for example after a component revision corrects the identifier). Retiring the relationship or removing the mandatory flag does not clear an active alert (reported as suspended); an unreadable source never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-LIN-002', version: 1, name: 'Mandatory lineage relationship without evidence reference', category: 'AI_LINEAGE', sourceType: 'AI_LINEAGE_RECORD', severity: 'WARNING', correlation: 'LINEAGE_RELATIONSHIP', coverage: 'RECORDED_CONDITION',
    description: 'A declared lineage relationship marked mandatory has no reference to a SUBMITTED evidence record of the same AI system. An evidence reference is recorded, not verified: it does not prove the dependency exists.',
    triggerCondition: 'An ACTIVE mandatory declared relationship has no evidence reference, or its referenced evidence record is not SUBMITTED.',
    clearCondition: 'Clears only when a relationship revision references a SUBMITTED evidence record of this AI system. Retiring the relationship or removing the mandatory flag does not clear an active alert (reported as suspended).',
  }),
  Object.freeze({
    ruleId: 'GMR-LIN-003', version: 1, name: 'Latest AI-BOM snapshot not aligned with current records', category: 'AI_LINEAGE', sourceType: 'AI_LINEAGE_RECORD', severity: 'INFO', correlation: 'LINEAGE_SNAPSHOT', coverage: 'INFORMATIONAL_GAP',
    description: 'Technical AI components (AI-BOM section B) recorded now differ from the latest COMPLETE AI-BOM snapshot of the current generation method (added, no longer recorded, or a changed revision / digest / declared version). Informational: a new snapshot may be generated; nothing is regenerated automatically.',
    triggerCondition: 'The latest COMPLETE snapshot differs from the current inventory for technical components of sources readable at both times.',
    clearCondition: 'Clears when the latest COMPLETE snapshot matches the current technical components (for example after a new snapshot is generated). An unreadable source or a snapshot failing digest verification never clears it.',
  }),
  // ---- QUICKWIN-22: third-party AI risk (declared supplier records only — supplier facts are never verified) ----
  Object.freeze({
    ruleId: 'GMR-TPR-001', version: 1, name: 'Mandatory supplier dependency without recorded assessment', category: 'THIRD_PARTY_RISK', sourceType: 'THIRD_PARTY_RECORD', severity: 'WARNING', correlation: 'SUPPLIER_DEPENDENCY', coverage: 'RECORDED_CONDITION',
    description: 'An ACTIVE supplier dependency declared MANDATORY for a registered AI system has no recorded third-party due-diligence assessment. A recorded assessment documents supplier-reported answers; it is not supplier approval.',
    triggerCondition: 'An ACTIVE MANDATORY supplier dependency has no assessment record.',
    clearCondition: 'Clears only when an assessment is recorded for the dependency. Retiring the dependency or making it optional does not clear an active alert (reported as suspended); an unreadable source never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-TPR-002', version: 1, name: 'Supplier evidence missing or unavailable', category: 'THIRD_PARTY_RISK', sourceType: 'THIRD_PARTY_RECORD', severity: 'WARNING', correlation: 'SUPPLIER_ASSESSMENT', coverage: 'RECORDED_CONDITION',
    description: 'The latest revision of a supplier assessment has an affirmative answer to a question that requires evidence without an available evidence reference, or references evidence that is now withdrawn, superseded, integrity-failed or past its declared expiry. Evidence presence never proves a supplier claim.',
    triggerCondition: 'Latest assessment revision: a REQUIRED_FOR_AFFIRMATIVE question answered YES_REPORTED / PARTIALLY_REPORTED without linked evidence, or any linked QW14 evidence record whose live state is not AVAILABLE.',
    clearCondition: 'Clears only when the latest assessment revision has every required evidence reference linked and every linked evidence record AVAILABLE. Withdrawn evidence never becomes valid again silently; retiring the dependency does not clear an active alert (suspended).',
  }),
  Object.freeze({
    ruleId: 'GMR-TPR-003', version: 1, name: 'Supplier reassessment date passed', category: 'THIRD_PARTY_RISK', sourceType: 'THIRD_PARTY_RECORD', severity: 'WARNING', correlation: 'SUPPLIER_ASSESSMENT', coverage: 'RECORDED_CONDITION',
    description: 'The declared next reassessment date of the latest supplier assessment revision is before the evaluation date (UTC).',
    triggerCondition: 'Latest assessment revision of an ACTIVE dependency declares a next reassessment date before today (UTC).',
    clearCondition: 'Clears only when a later assessment revision declares a next reassessment date that is today or later. A revision WITHOUT a reassessment date does not clear an active alert (missing information is never treated as resolved); retiring the dependency does not clear it (suspended).',
  }),
  Object.freeze({
    ruleId: 'GMR-TPR-004', version: 1, name: 'Declared contractual control gap for a material supplier dependency', category: 'THIRD_PARTY_RISK', sourceType: 'THIRD_PARTY_RECORD', severity: 'WARNING', correlation: 'SUPPLIER_CONTROL', coverage: 'RECORDED_CONDITION',
    description: 'The latest assessment revision of a MATERIAL dependency (ACTIVE and MANDATORY, or declared materiality HIGH / CRITICAL) records a contractual or data-processing control as NOT_DOCUMENTED or EXCEPTION_RECORDED. A declaration only — contracts are never interpreted.',
    triggerCondition: 'For a material ACTIVE dependency, the latest assessment revision declares a catalog control NOT_DOCUMENTED or EXCEPTION_RECORDED.',
    clearCondition: 'Clears only when a later revision declares that control DOCUMENTED_DECLARATION or NOT_APPLICABLE_DECLARED. A later NOT_EVALUATED / undeclared status, a change of materiality or retiring the dependency does not clear an active alert (suspended).',
  }),
  Object.freeze({
    ruleId: 'GMR-TPR-005', version: 1, name: 'Recorded supplier concentration threshold reached', category: 'THIRD_PARTY_RISK', sourceType: 'THIRD_PARTY_RECORD', severity: 'INFO', correlation: 'SUPPLIER_CONCENTRATION', coverage: 'INFORMATIONAL_GAP',
    description: 'This AI system has an ACTIVE MANDATORY dependency on a supplier on which at least the configured number (3) of distinct non-retired registered AI systems have ACTIVE MANDATORY dependencies. A recorded concentration indicator — it does not predict an outage or prove operational failure risk.',
    triggerCondition: 'The supplier count of distinct non-retired systems with ACTIVE MANDATORY dependencies is at or above 3, and this system is one of them.',
    clearCondition: 'Clears when a complete read of all recorded dependencies shows the count below the threshold, or this system no longer has an ACTIVE MANDATORY dependency on the supplier. An unreadable or truncated read never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-REG-001', version: 1, name: 'Requirement recorded as applicable without a control crosswalk', category: 'REGULATORY_TRACEABILITY', sourceType: 'REGULATORY_CROSSWALK_RECORD', severity: 'WARNING', correlation: 'REGULATORY_APPLICABILITY', coverage: 'RECORDED_CONDITION',
    description: 'An ACTIVE applicability assessment records a requirement as APPLICABLE_RECORDED for this AI system, but no ACTIVE SUPPORTING_CONTROL or PARTIAL_SUPPORT crosswalk to a governance control is recorded for it. A recorded traceability gap — not a compliance determination or legal finding.',
    triggerCondition: 'Latest applicability revision is ACTIVE with disposition APPLICABLE_RECORDED and the system has no ACTIVE crosswalk with relationship SUPPORTING_CONTROL or PARTIAL_SUPPORT for the same requirement.',
    clearCondition: 'Clears when such a crosswalk is recorded, or the applicability is revised to another disposition or retired. An unreadable or truncated source never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-REG-002', version: 1, name: 'Reviewed crosswalk references unavailable evidence or records', category: 'REGULATORY_TRACEABILITY', sourceType: 'REGULATORY_CROSSWALK_RECORD', severity: 'WARNING', correlation: 'REGULATORY_CROSSWALK', coverage: 'RECORDED_CONDITION',
    description: 'A reviewed crosswalk (REVIEW_RECORDED or REVIEW_FINDING_RECORDED) links QW14 evidence that is withdrawn, superseded, integrity-failed or missing, or a governance record that no longer exists for this AI system. Evidence availability is not adequacy.',
    triggerCondition: 'Latest crosswalk revision is ACTIVE and reviewed, and at least one linked evidence or record reference is not AVAILABLE.',
    clearCondition: 'Clears only when the latest crosswalk revision links only AVAILABLE references (or none). Downgrading the review or retiring the crosswalk keeps an active condition reported as suspended.',
  }),
  Object.freeze({
    ruleId: 'GMR-REG-003', version: 1, name: 'Applicability or crosswalk references an outdated requirement version', category: 'REGULATORY_TRACEABILITY', sourceType: 'REGULATORY_CROSSWALK_RECORD', severity: 'INFO', correlation: 'SOURCE_RECORD', coverage: 'INFORMATIONAL_GAP',
    description: 'An ACTIVE applicability assessment or crosswalk is pinned to a superseded edition, an older requirement revision or (crosswalks) a QW13 control mapping revision that has since changed. Nothing is migrated automatically.',
    triggerCondition: 'The pinned edition is superseded, the pinned requirement revision is older than the current one, or the pinned control mapping changed.',
    clearCondition: 'Clears when the record is revised (re-pinned to the current revision) or retired. A record on a superseded edition clears only by retirement.',
  }),
  Object.freeze({
    ruleId: 'GMR-REG-004', version: 1, name: 'Requirement recorded as requiring legal review', category: 'REGULATORY_TRACEABILITY', sourceType: 'REGULATORY_CROSSWALK_RECORD', severity: 'INFO', correlation: 'REGULATORY_APPLICABILITY', coverage: 'INFORMATIONAL_GAP',
    description: 'An ACTIVE applicability assessment records REQUIRES_LEGAL_REVIEW. PRASASTEK AI does not determine applicability; this marks an open human determination.',
    triggerCondition: 'Latest applicability revision is ACTIVE with disposition REQUIRES_LEGAL_REVIEW.',
    clearCondition: 'Clears when the applicability is revised to another disposition or retired.',
  }),
  Object.freeze({
    ruleId: 'GMR-INC-001', version: 1, name: 'Incident awaiting triage after its recorded due date', category: 'INCIDENT_MANAGEMENT', sourceType: 'INCIDENT_RECORD', severity: 'WARNING', correlation: 'INCIDENT', coverage: 'RECORDED_CONDITION',
    description: 'An incident recorded for this AI system (as its primary system) is still REPORTED after the triage due date recorded for it. A recorded workflow condition — not a determination that an incident occurred or of its severity.',
    triggerCondition: 'Current incident revision has status REPORTED and a recorded triage due date earlier than the evaluation date.',
    clearCondition: 'Clears when the incident moves beyond REPORTED or the triage due date is revised to today or later. Removing the due date while the condition is active keeps it (reported as suspended) until the incident is triaged. An unreadable or truncated read never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-INC-002', version: 1, name: 'Open response action after its recorded target date', category: 'INCIDENT_MANAGEMENT', sourceType: 'INCIDENT_RECORD', severity: 'WARNING', correlation: 'INCIDENT_ACTION', coverage: 'RECORDED_CONDITION',
    description: 'A response action of an incident recorded for this AI system is NOT_STARTED, IN_PROGRESS or BLOCKED after its recorded target date — whatever the incident status (closing an incident does not complete its open actions). Nothing is executed or validated.',
    triggerCondition: 'Current action revision has an open status and a recorded target date earlier than the evaluation date.',
    clearCondition: 'Clears when the action is recorded as COMPLETED_RECORDED or CANCELLED_WITH_REASON, or its target date is revised to today or later. Removing the target date while the condition is active keeps it (reported as suspended).',
  }),
  Object.freeze({
    ruleId: 'GMR-INC-003', version: 1, name: 'Regulatory reporting review marked as required', category: 'INCIDENT_MANAGEMENT', sourceType: 'INCIDENT_RECORD', severity: 'INFO', correlation: 'INCIDENT', coverage: 'INFORMATIONAL_GAP',
    description: 'An incident recorded for this AI system is marked as requiring a regulatory reporting review and no concluded human review (NOT_RELEVANT_RECORDED or REVIEW_COMPLETED_RECORDED) is recorded — whatever the incident status. PRASASTEK AI does not determine reporting obligations or deadlines and notifies no one.',
    triggerCondition: 'Current incident revision records regulatoryReviewRequired and no regulatory reference has a concluded latest recorded human review (NOT_RELEVANT_RECORDED or REVIEW_COMPLETED_RECORDED).',
    clearCondition: 'Clears when a concluded human review is recorded or the review requirement is revised to false.',
  }),
  Object.freeze({
    ruleId: 'GMR-OPS-001', version: 1, name: 'Governance activity without a recorded accountable role', category: 'GOVERNANCE_OPERATING_MODEL', sourceType: 'OPERATING_MODEL_RECORD', severity: 'WARNING', correlation: 'GOVERNANCE_ACTIVITY', coverage: 'RECORDED_CONDITION',
    description: 'A governance activity scoped to this AI system has active responsibility (RACI) assignments but no ACTIVE Accountable role (an Accountable assignment to an inactive role does not count). A recorded accountability gap — the matrix is an accountability record, not an authorization engine, and nothing here determines organisational authority.',
    triggerCondition: 'For this AI-system scope and activity, at least one active assignment to an active role exists and none of them is Accountable.',
    clearCondition: 'Clears when at least one active Accountable role is recorded for the activity (two or more are shown as a conflict in the operating model, not by this rule). Withdrawing every assignment while the condition is active keeps it (reported as suspended). An unreadable or truncated read never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-OPS-002', version: 1, name: 'Oversight review past its recorded review date', category: 'GOVERNANCE_OPERATING_MODEL', sourceType: 'OPERATING_MODEL_RECORD', severity: 'WARNING', correlation: 'OVERSIGHT_SCHEDULE', coverage: 'RECORDED_CONDITION',
    description: 'An active oversight schedule scoped to this AI system records a next review date before the evaluation date, and no session for that cycle is recorded with an outcome or as cancelled. A schedule is a recorded plan; a missing date is NOT_SCHEDULED, never overdue.',
    triggerCondition: 'Current schedule revision is ACTIVE with a next review date earlier than the evaluation date (UTC) and no session pinned to that cycle is OUTCOME_RECORDED or CANCELLED_WITH_REASON.',
    clearCondition: 'Clears when a session for the cycle records an outcome or is cancelled with a reason, the next review date is revised to today or later, or the schedule is deactivated with a recorded reason. Removing the date while active keeps it (suspended). An unreadable read never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-OPS-003', version: 1, name: 'Governance follow-up action past its recorded due date', category: 'GOVERNANCE_OPERATING_MODEL', sourceType: 'OPERATING_MODEL_RECORD', severity: 'WARNING', correlation: 'GOVERNANCE_ACTION', coverage: 'RECORDED_CONDITION',
    description: 'A governance follow-up action scoped to this AI system is NOT_STARTED, IN_PROGRESS or BLOCKED after its recorded due date. Governance coordination only: linked QW24 corrective actions are separate records and are never updated here.',
    triggerCondition: 'Current action revision has an open status and a recorded due date earlier than the evaluation date (UTC).',
    clearCondition: 'Clears when the action is recorded as COMPLETED_RECORDED or CANCELLED_WITH_REASON, or its due date is revised to today or later. Removing the due date while active keeps it (suspended). An unreadable read never clears it.',
  }),
  Object.freeze({
    ruleId: 'GMR-OPS-004', version: 1, name: 'Unresolved escalation past its target review date', category: 'GOVERNANCE_OPERATING_MODEL', sourceType: 'OPERATING_MODEL_RECORD', severity: 'WARNING', correlation: 'GOVERNANCE_ESCALATION', coverage: 'RECORDED_CONDITION',
    description: 'A governance escalation scoped to this AI system is not CLOSED_RECORDED and its recorded target review date is before the evaluation date. Escalations are never created automatically from alerts, and closing one never resolves its source alert or record.',
    triggerCondition: 'Current escalation revision is OPEN, UNDER_REVIEW, REFERRED or RESPONSE_RECORDED with a target review date earlier than the evaluation date (UTC).',
    clearCondition: 'Clears when the escalation is recorded as CLOSED_RECORDED or its target review date is revised to today or later. Removing the target date while active keeps it (suspended). An unreadable read never clears it.',
  }),
]);
export const DRIFT_RULE_IDS = Object.freeze(['GMR-DRFT-001', 'GMR-DRFT-002', 'GMR-DRFT-003', 'GMR-DRFT-004']);
export const PERFORMANCE_RULE_IDS = Object.freeze(['GMR-PERF-001', 'GMR-PERF-002', 'GMR-FAIR-001', 'GMR-FAIR-002', 'GMR-FAIR-003']);
export const LLM_RAG_RULE_IDS = Object.freeze(['GMR-LLM-001', 'GMR-LLM-002', 'GMR-LLM-003', 'GMR-RAG-001', 'GMR-RAG-002', 'GMR-RAG-003']);
export const AGENT_RULE_IDS = Object.freeze(['GMR-AGT-001', 'GMR-AGT-002', 'GMR-AGT-003', 'GMR-AGT-004', 'GMR-AGT-005', 'GMR-AGT-006']);
export const LINEAGE_RULE_IDS = Object.freeze(['GMR-LIN-001', 'GMR-LIN-002', 'GMR-LIN-003']);
export const THIRD_PARTY_RULE_IDS = Object.freeze(['GMR-TPR-001', 'GMR-TPR-002', 'GMR-TPR-003', 'GMR-TPR-004', 'GMR-TPR-005']);
export const REGULATORY_RULE_IDS = Object.freeze(['GMR-REG-001', 'GMR-REG-002', 'GMR-REG-003', 'GMR-REG-004']);
export const INCIDENT_RULE_IDS = Object.freeze(['GMR-INC-001', 'GMR-INC-002', 'GMR-INC-003']);
export const OPERATING_MODEL_RULE_IDS = Object.freeze(['GMR-OPS-001', 'GMR-OPS-002', 'GMR-OPS-003', 'GMR-OPS-004']);
export const RULE_IDS = Object.freeze(MONITORING_RULES.map((r) => r.ruleId));
/** @param {string} id */
export const ruleById = (id) => MONITORING_RULES.find((r) => r.ruleId === id) ?? null;

export const MONITORING_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  controlStatusEffect: 'NONE',
  evidenceEffect: 'NONE',
  reviewEffect: 'NONE',
  actorIdentity: 'UNVERIFIED',
  severityMeaning: 'Configured severity of an internal demonstration monitoring rule. Not a risk tier, regulatory classification or compliance determination.',
  coverage: 'Rules cover only the stored conditions listed in the rule catalog. A system without alerts is not thereby compliant, fair, secure or free of risk. These rules do not represent ISO/IEC 42001, NIST AI RMF or EU AI Act compliance.',
  continuity: 'Evaluation runs on demand and, while the local API process runs, on a bounded interval. Nothing is monitored while the API is stopped.',
});

export const ALERT_PROVENANCE = Object.freeze({
  label: 'Governance Alerts',
  storage: 'local-sqlite-database',
  durability: 'Alert state changes and their history events are written in one transaction to the local SQLite registry database and retained across API restarts.',
  limitations: 'Alerts are derived from stored application records by a small internal demonstration rule set. Risk assessments are read from the separate assessment-history database immediately before, and re-checked inside, the registry transaction — not one atomic snapshot across both files. Drift rules read stored drift results only (datasets are evaluated once, when a monitoring window is submitted). Performance and fairness rules read stored evaluation findings only (labelled datasets are evaluated once, when an evaluation window is submitted). LLM & RAG rules read stored test-case findings of CURRENT evaluations only (recorded executions are evaluated once, when submitted; no model is invoked). Agentic runtime rules read stored findings of CURRENT retrospective evaluations of recorded agent traces only (no agent, tool or model is executed; WOULD_BLOCK is a retrospective policy outcome, not an enforcement action; approval claims are never verified). AI lineage rules read declared lineage relationships, registered components and stored AI-BOM snapshots only (references are checked for existence in this database; dependency evidence is recorded, never verified). Third-party AI risk rules read declared supplier dependencies, assessment revisions, QW14 evidence states and recorded concentration counts only (supplier facts, contracts and certifications are never verified). Regulatory traceability rules read recorded applicability dispositions, control crosswalks and their evidence / record references only (they never determine legal applicability or compliance). Incident-management rules read recorded incident statuses, triage due dates, response-action target dates and reporting-review dispositions only (they never confirm an incident, infer severity or causality, or determine reporting obligations or deadlines). Governance operating-model rules read recorded responsibility assignments, oversight schedules and their sessions, follow-up action due dates and escalation target dates of records scoped to a registered AI system only (they never determine organisational authority, approve anything or measure governance effectiveness; enterprise-scope records are not alert sources). Acknowledgments are local notes by an unverified actor and are not remediation. Ordinary SQLite history: not tamper-proof or audit-certified.',
});

// ---- bounds -------------------------------------------------------------------------------------
export const ALERT_LIST_LIMIT_DEFAULT = 50;
export const ALERT_LIST_LIMIT_MAX = 200;
export const ALERT_HISTORY_LIMIT_DEFAULT = 20;
export const ALERT_HISTORY_LIMIT_MAX = 50;
export const ALERT_EVENT_CAPACITY = 500;
export const ALERTS_MAX = 5000;
export const ACK_NOTE_LIMITS = Object.freeze({ min: 10, max: 500 });
export const CONTEXT_FINDINGS_MAX = 5;
export const CONTEXT_CHANGES_MAX = 10;
export const RUN_ERRORS_MAX = 10;
export const MONITORING_INTERVAL = Object.freeze({ defaultSeconds: 300, minSeconds: 5, maxSeconds: 86400, startupDelayMs: 2000 });

export const ALERT_ID_PATTERN = /^GAL-[0-9A-F]{16}$/;
export const ALERT_EVENT_ID_PATTERN = /^GAH-[0-9A-F]{16}$/;
export const RUN_ID_PATTERN = /^GER-[0-9A-F]{16}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const ALERT_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: Object.freeze({ code: 'GOVERNANCE_ALERT_INVALID_INPUT', status: 400, message: 'The governance monitoring request has invalid or missing fields.' }),
  INVALID_ALERT_ID: Object.freeze({ code: 'GOVERNANCE_ALERT_INVALID_ID', status: 400, message: 'The governance alert identifier is not valid.' }),
  INVALID_SYSTEM_ID: Object.freeze({ code: 'GOVERNANCE_ALERT_INVALID_SYSTEM_ID', status: 400, message: 'The AI system identifier is not a valid locally registered system identifier.' }),
  ACTOR_NOT_ACCEPTED: Object.freeze({ code: 'GOVERNANCE_ALERT_ACTOR_NOT_ACCEPTED', status: 400, message: 'An actor identity cannot be supplied: no verified identity exists in this build, so acknowledgments are recorded as unverified.' }),
  STATE_NOT_ACCEPTED: Object.freeze({ code: 'GOVERNANCE_ALERT_STATE_NOT_ACCEPTED', status: 400, message: 'Alert state, severity, clearance and evaluation results are decided by server-side evaluation of stored records and cannot be supplied. Acknowledgment does not clear a condition.' }),
  LOCAL_ONLY: Object.freeze({ code: 'GOVERNANCE_ALERT_LOCAL_ONLY', status: 403, message: 'Governance monitoring is restricted to local loopback clients in this demonstration (no verified identity exists).' }),
  FIXTURE_NOT_MONITORED: Object.freeze({ code: 'GOVERNANCE_ALERT_FIXTURE_NOT_MONITORED', status: 403, message: 'Synthetic fixture systems are not evaluated by governance alerting; only locally registered systems are.' }),
  NOT_FOUND: Object.freeze({ code: 'GOVERNANCE_ALERT_NOT_FOUND', status: 404, message: 'No governance alert with this identifier exists.' }),
  SYSTEM_NOT_FOUND: Object.freeze({ code: 'GOVERNANCE_ALERT_SYSTEM_NOT_FOUND', status: 404, message: 'No locally registered AI system has this identifier.' }),
  METHOD_NOT_ALLOWED: Object.freeze({ code: 'GOVERNANCE_ALERT_METHOD_NOT_ALLOWED', status: 405, message: 'This method is not supported for this resource.' }),
  STALE_REVISION: Object.freeze({ code: 'GOVERNANCE_ALERT_STALE_REVISION', status: 409, message: 'This alert changed after you opened it (for example a newer evaluation). Review the latest details before trying again.' }),
  ALREADY_ACKNOWLEDGED: Object.freeze({ code: 'GOVERNANCE_ALERT_ALREADY_ACKNOWLEDGED', status: 409, message: 'This alert occurrence has already been acknowledged.' }),
  ALERT_CLEARED: Object.freeze({ code: 'GOVERNANCE_ALERT_CLEARED', status: 409, message: 'The condition of this alert was cleared by a later evaluation; there is no active condition to acknowledge.' }),
  SUBMISSION_CONFLICT: Object.freeze({ code: 'GOVERNANCE_ALERT_SUBMISSION_CONFLICT', status: 409, message: 'This submission key was already used for a different request.' }),
  EVALUATION_IN_PROGRESS: Object.freeze({ code: 'GOVERNANCE_MONITORING_EVALUATION_IN_PROGRESS', status: 409, message: 'A governance monitoring evaluation is already running. Wait for it to finish.' }),
  CAPACITY: Object.freeze({ code: 'GOVERNANCE_ALERT_CAPACITY', status: 409, message: 'The demonstration limit for alert history has been reached. Nothing was saved.' }),
  UNSUPPORTED_MEDIA_TYPE: Object.freeze({ code: 'GOVERNANCE_ALERT_UNSUPPORTED_MEDIA_TYPE', status: 415, message: 'Requests must be sent as application/json.' }),
  UNAVAILABLE: Object.freeze({ code: 'GOVERNANCE_ALERT_UNAVAILABLE', status: 503, message: 'Governance alert storage is unavailable. Nothing was changed.' }),
  EVALUATION_FAILED: Object.freeze({ code: 'GOVERNANCE_MONITORING_EVALUATION_FAILED', status: 503, message: 'Governance monitoring evaluation failed: the stored governance records could not be read or the results could not be saved. Existing alerts were not changed.' }),
  WRITE_FAILED: Object.freeze({ code: 'GOVERNANCE_ALERT_WRITE_FAILED', status: 503, message: 'The acknowledgment could not be durably saved. Nothing was changed.' }),
});
const E = ALERT_ERROR_CATALOG;

// ---- request validation -------------------------------------------------------------------------
const ACK_KEYS = ['note', 'expectedRevision', 'submissionKey'];
const ACTOR_KEYS = ['actor', 'acknowledgedBy', 'recordedBy', 'user', 'userId', 'identity', 'email', 'role', 'reviewer', 'actorVerification', 'actorIdentity'];
const STATE_KEYS = ['status', 'conditionState', 'acknowledgment', 'acknowledgmentState', 'cleared', 'clearedAt', 'clearReason', 'resolved', 'remediated', 'severity', 'evaluationResult',
  'ruleId', 'ruleVersion', 'alertId', 'systemId', 'revision', 'firstDetectedAt', 'acknowledgedAt', 'decision', 'authorizationStatus', 'approved', 'verified'];

/** POST /api/governance/alerts/{id}/acknowledgments. @param {unknown} body */
export function validateAcknowledgmentRequest(body) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT, fieldErrors: { form: 'The request body must be a JSON object.' } };
  const b = /** @type {Record<string, unknown>} */ (body);
  const unknown = Object.keys(b).filter((k) => !ACK_KEYS.includes(k));
  const actor = unknown.some((k) => ACTOR_KEYS.includes(k));
  const state = unknown.some((k) => STATE_KEYS.includes(k));
  if (actor) errors.actor = E.ACTOR_NOT_ACCEPTED.message;
  if (state) errors.state = E.STATE_NOT_ACCEPTED.message;
  if (unknown.length && !actor && !state) errors.form = 'The request contains unsupported fields.';
  /** @type {string | null} */
  let note = null;
  const L = ACK_NOTE_LIMITS;
  if (typeof b.note !== 'string') errors.note = 'An acknowledgment note is required.';
  else if (b.note.length > 4 * L.max) errors.note = `The note must be at most ${L.max} characters.`;
  else if (FORBIDDEN_CHARS.test(b.note)) errors.note = 'The note contains unsupported control characters.';
  else {
    const v = normalizeText(b.note, true);
    if (v.length < L.min) errors.note = `The note must be at least ${L.min} characters.`;
    else if (v.length > L.max) errors.note = `The note must be at most ${L.max} characters.`;
    else note = v;
  }
  if (!isRevision(b.expectedRevision)) errors.expectedRevision = 'The expected revision of the alert is required.';
  if (typeof b.submissionKey !== 'string' || !SUBMISSION_KEY_PATTERN.test(b.submissionKey)) errors.submissionKey = 'Submission key must be a lowercase UUID.';
  if (Object.keys(errors).length) return { ok: /** @type {const} */ (false), error: actor ? E.ACTOR_NOT_ACCEPTED : state ? E.STATE_NOT_ACCEPTED : E.INVALID_INPUT, fieldErrors: errors };
  return { ok: /** @type {const} */ (true), value: { note: /** @type {string} */ (note), expectedRevision: /** @type {number} */ (b.expectedRevision), submissionKey: /** @type {string} */ (b.submissionKey) } };
}

/** POST /api/governance/monitoring/evaluations — an empty JSON object only. @param {unknown} body */
export function validateEvaluationRequest(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).length > 0) return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
  return { ok: /** @type {const} */ (true) };
}

const LIST_KEYS = ['severity', 'status', 'systemId', 'ruleId', 'category', 'limit'];
/** GET /api/governance/alerts query. @param {URLSearchParams} params */
export function validateAlertListQuery(params) {
  const bad = { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
  const keys = [...params.keys()];
  if (keys.some((k) => !LIST_KEYS.includes(k)) || new Set(keys).size !== keys.length) return bad;
  const one = (/** @type {string} */ k, /** @type {readonly string[]} */ allowed) => { const v = params.get(k); return v === null ? { ok: true, v: null } : allowed.includes(v) ? { ok: true, v } : { ok: false, v: null }; };
  const severity = one('severity', ALERT_SEVERITIES), status = one('status', [...ALERT_STATUSES, 'ACTIVE']), ruleId = one('ruleId', RULE_IDS), category = one('category', RULE_CATEGORIES);
  if (!severity.ok || !status.ok || !ruleId.ok || !category.ok) return bad;
  const systemId = params.get('systemId');
  if (systemId !== null && !REGISTERED_ID_PATTERN.test(systemId)) return bad;
  const raw = params.get('limit');
  let limit = ALERT_LIST_LIMIT_DEFAULT;
  if (raw !== null) { if (!/^[0-9]{1,3}$/.test(raw)) return bad; limit = Number(raw); if (limit < 1 || limit > ALERT_LIST_LIMIT_MAX) return bad; }
  return { ok: /** @type {const} */ (true), filter: { severity: severity.v, status: status.v, systemId, ruleId: ruleId.v, category: category.v }, limit };
}

/** History query: only an optional `limit` (1..50). @param {URLSearchParams} params */
export function validateAlertHistoryQuery(params) {
  const bad = { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
  if ([...params.keys()].some((k) => k !== 'limit') || params.getAll('limit').length > 1) return bad;
  const raw = params.get('limit');
  if (raw === null) return { ok: /** @type {const} */ (true), limit: ALERT_HISTORY_LIMIT_DEFAULT };
  if (!/^[0-9]{1,3}$/.test(raw)) return bad;
  const limit = Number(raw);
  if (limit < 1 || limit > ALERT_HISTORY_LIMIT_MAX) return bad;
  return { ok: /** @type {const} */ (true), limit };
}

/**
 * Periodic-evaluation configuration from the environment. 0 / "off" disables periodic evaluation;
 * an invalid value also disables it (reported, never silently defaulted to something else).
 * @param {Record<string, string | undefined>} env
 */
export function resolveMonitoringInterval(env) {
  const raw = env.GOVERNANCE_MONITORING_INTERVAL_SECONDS;
  const I = MONITORING_INTERVAL;
  if (raw === undefined || raw === '') return { mode: /** @type {const} */ ('PERIODIC'), intervalSeconds: I.defaultSeconds, reason: null };
  if (raw === '0' || raw.toLowerCase() === 'off') return { mode: /** @type {const} */ ('ON_DEMAND_ONLY'), intervalSeconds: null, reason: 'Periodic evaluation disabled by configuration.' };
  if (!/^[0-9]{1,6}$/.test(raw) || Number(raw) < I.minSeconds || Number(raw) > I.maxSeconds) {
    return { mode: /** @type {const} */ ('ON_DEMAND_ONLY'), intervalSeconds: null, reason: `GOVERNANCE_MONITORING_INTERVAL_SECONDS must be 0/off or ${I.minSeconds}–${I.maxSeconds}; periodic evaluation is disabled.` };
  }
  return { mode: /** @type {const} */ ('PERIODIC'), intervalSeconds: Number(raw), reason: null };
}

// ---- ids & derived values -----------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
/** @param {() => string} g */ export const generateAlertId = (g) => makeId('GAL', g);
/** @param {() => string} g */ export const generateAlertEventId = (g) => makeId('GAH', g);
/** @param {() => string} g */ export const generateRunId = (g) => makeId('GER', g);
/** @param {string} systemId @param {string} ruleId @param {string} sourceKey */
export const correlationKey = (systemId, ruleId, sourceKey) => `${systemId}|${ruleId}|${sourceKey}`;
/** @param {{ conditionState: string, acknowledgment: string }} a */
export const alertStatus = (a) => (a.conditionState === 'CLEARED' ? 'CLEARED' : a.acknowledgment === 'ACKNOWLEDGED' ? 'ACKNOWLEDGED' : 'OPEN');

// ---- stored record shapes -----------------------------------------------------------------------
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const sameKeys = (/** @type {any} */ o, /** @type {string[]} */ keys) => isObj(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const isIso = (/** @type {unknown} */ x) => typeof x === 'string' && ISO_UTC_PATTERN.test(x) && !Number.isNaN(Date.parse(x));
const isText = (/** @type {unknown} */ x, /** @type {number} */ max) => typeof x === 'string' && x.length >= 1 && x.length <= max;
const nIso = (/** @type {unknown} */ x) => x === null || isIso(x);

export const ALERT_KEYS = ['alertId', 'systemId', 'ruleId', 'ruleVersion', 'severity', 'category', 'sourceType', 'sourceRecordId', 'sourceRevision', 'title', 'description', 'context',
  'conditionState', 'acknowledgment', 'acknowledgedAt', 'acknowledgmentNote', 'acknowledgedBy', 'actorVerification', 'evaluationResult', 'firstDetectedAt', 'occurrence', 'occurrenceDetectedAt',
  'lastEvaluatedAt', 'lastEvaluationId', 'clearedAt', 'clearReason', 'updatedAt', 'revision'];
/** Exact-shape check of a stored alert including its state invariants. @param {unknown} value */
export function isAlertRecord(value) {
  if (!sameKeys(value, ALERT_KEYS)) return false;
  const a = /** @type {Record<string, any>} */ (value);
  const rule = ruleById(a.ruleId);
  return typeof a.alertId === 'string' && ALERT_ID_PATTERN.test(a.alertId) && typeof a.systemId === 'string' && REGISTERED_ID_PATTERN.test(a.systemId)
    && rule !== null && isRevision(a.ruleVersion) && ALERT_SEVERITIES.includes(a.severity) && RULE_CATEGORIES.includes(a.category) && SOURCE_TYPES.includes(a.sourceType)
    && isText(a.sourceRecordId, 80) && isText(a.sourceRevision, 200) && isText(a.title, 200) && isText(a.description, 1000) && isObj(a.context)
    && CONDITION_STATES.includes(a.conditionState) && ACK_STATES.includes(a.acknowledgment)
    && (a.acknowledgment === 'ACKNOWLEDGED') === (a.acknowledgedAt !== null) && (a.acknowledgedAt === null) === (a.acknowledgmentNote === null) && nIso(a.acknowledgedAt)
    && (a.acknowledgmentNote === null || isText(a.acknowledgmentNote, ACK_NOTE_LIMITS.max))
    && a.acknowledgedBy === null && a.actorVerification === 'unverified' && EVALUATION_RESULTS.includes(a.evaluationResult)
    && isIso(a.firstDetectedAt) && isRevision(a.occurrence) && isIso(a.occurrenceDetectedAt) && isIso(a.lastEvaluatedAt) && typeof a.lastEvaluationId === 'string' && RUN_ID_PATTERN.test(a.lastEvaluationId)
    && (a.conditionState === 'CLEARED') === (a.clearedAt !== null) && (a.clearedAt === null) === (a.clearReason === null) && nIso(a.clearedAt)
    && (a.clearReason === null || isText(a.clearReason, 500))
    && (a.conditionState !== 'CLEARED' || a.evaluationResult === 'CONDITION_ABSENT')
    && isIso(a.updatedAt) && isRevision(a.revision);
}
export const ALERT_EVENT_KEYS = ['eventId', 'alertId', 'systemId', 'eventType', 'previousStatus', 'newStatus', 'sourceRevision', 'evaluationId', 'note', 'recordedAt', 'resultingRevision', 'recordedBy', 'actorVerification'];
/** @param {unknown} value */
export function isAlertEventRecord(value) {
  if (!sameKeys(value, ALERT_EVENT_KEYS)) return false;
  const v = /** @type {Record<string, any>} */ (value);
  return typeof v.eventId === 'string' && ALERT_EVENT_ID_PATTERN.test(v.eventId) && typeof v.alertId === 'string' && ALERT_ID_PATTERN.test(v.alertId)
    && typeof v.systemId === 'string' && REGISTERED_ID_PATTERN.test(v.systemId) && ALERT_EVENT_TYPES.includes(v.eventType)
    && (v.previousStatus === null || ALERT_STATUSES.includes(v.previousStatus)) && ALERT_STATUSES.includes(v.newStatus)
    && (v.sourceRevision === null || isText(v.sourceRevision, 200)) && (v.evaluationId === null || (typeof v.evaluationId === 'string' && RUN_ID_PATTERN.test(v.evaluationId)))
    && (v.eventType === 'ACKNOWLEDGED') === (v.evaluationId === null)
    && (v.note === null || isText(v.note, 1000)) && isIso(v.recordedAt) && isRevision(v.resultingRevision) && v.recordedBy === null && v.actorVerification === 'unverified';
}
export const RUN_KEYS = ['runId', 'rulesetVersion', 'trigger', 'startedAt', 'completedAt', 'outcome', 'systemsEvaluated', 'recordsEvaluated', 'ruleResults', 'newAlerts', 'recurredAlerts',
  'sourceChanges', 'existingActive', 'clearedAlerts', 'unavailableAlerts', 'errors', 'repeatCount', 'lastRepeatedAt'];
/** @param {unknown} value */
export function isRunRecord(value) {
  if (!sameKeys(value, RUN_KEYS)) return false;
  const v = /** @type {Record<string, any>} */ (value);
  const count = (/** @type {unknown} */ x) => Number.isSafeInteger(x) && /** @type {number} */ (x) >= 0;
  return typeof v.runId === 'string' && RUN_ID_PATTERN.test(v.runId) && isText(v.rulesetVersion, 40) && RUN_TRIGGERS.includes(v.trigger) && isIso(v.startedAt) && isIso(v.completedAt)
    && RUN_OUTCOMES.includes(v.outcome) && count(v.systemsEvaluated) && count(v.recordsEvaluated) && Array.isArray(v.ruleResults)
    && v.ruleResults.every((/** @type {any} */ r) => sameKeys(r, ['ruleId', 'ruleVersion', 'status', 'triggered']) && RULE_IDS.includes(r.ruleId) && RULE_RUN_STATUSES.includes(r.status) && count(r.triggered))
    && count(v.newAlerts) && count(v.recurredAlerts) && count(v.sourceChanges) && count(v.existingActive) && count(v.clearedAlerts) && count(v.unavailableAlerts)
    && Array.isArray(v.errors) && v.errors.length <= RUN_ERRORS_MAX && v.errors.every((/** @type {unknown} */ e) => isText(e, 300))
    && isRevision(v.repeatCount) && nIso(v.lastRepeatedAt) && (v.outcome !== 'COMPLETED' || v.errors.length === 0);
}
