// QUICKWIN-22 — synthetic third-party AI risk fixtures. Every supplier, offering and statement here is fictional
// ("Synthetic …" names); no real vendor, certification, contract, hosting location, endpoint or customer data is used.
import { randomUUID } from 'node:crypto';
import { QUESTIONNAIRE, CONTROL_CATALOG, QUESTIONNAIRE_VERSION } from '../../server/contracts/thirdPartyRiskContract.mjs';

export const key = () => randomUUID();

/** @param {Record<string, unknown>} [over] */
export const supplierBody = (over = {}) => ({
  name: 'Synthetic Model Supplier ' + randomUUID().slice(0, 6), classification: 'FOUNDATION_MODEL_PROVIDER', serviceRole: 'Declared hosted foundation model for synthetic demos',
  description: 'Fictional supplier record used only in automated tests.', declaredJurisdiction: 'Declared: fictional region', relationshipOwner: 'Vendor Management (synthetic)', relationshipStatus: 'ACTIVE',
  criticality: 'HIGH', declaredProviderGroup: null, declaredAliases: [], subprocessorDisclosure: 'NOT_EVALUATED', provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team.',
  submissionKey: key(), ...over });

/** @param {Record<string, unknown>} [over] */
export const offeringBody = (over = {}) => ({
  name: 'Synthetic Hosted LLM ' + randomUUID().slice(0, 6), offeringType: 'HOSTED_LLM_API', description: 'Fictional hosted model offering for tests.', declaredVersion: '2026.11', deploymentModel: 'SAAS_API',
  dataProcessingRole: 'PROCESSOR_DECLARED', operationalCriticality: 'HIGH', provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team.', submissionKey: key(), ...over });

/** @param {string} supplierId @param {string} offeringId @param {Record<string, unknown>} [over] */
export const dependencyBody = (supplierId, offeringId, over = {}) => ({
  supplierId, offeringId, purpose: 'Primary inference for a synthetic assistant', dependencyRole: 'PRIMARY_INFERENCE', materiality: 'HIGH', requirement: 'MANDATORY', dataUseContext: 'SYNTHETIC_DATA_ONLY',
  alternativeProvider: 'NO_ALTERNATIVE_DECLARED', provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team.', submissionKey: key(), ...over });

/**
 * Assessment content. `answer` maps questionId → response (default YES_REPORTED for every question); `evidence` maps
 * questionId → evidence ids; `controls` maps controlId → status (default DOCUMENTED_DECLARATION with no evidence).
 * @param {{ answers?: Record<string, string>, evidence?: Record<string, string[]>, controls?: Record<string, string>, controlEvidence?: Record<string, string[]>, links?: Array<Record<string, unknown>>, omitAnswers?: string[], omitControls?: string[], over?: Record<string, unknown> }} [o]
 */
export function assessmentContent(o = {}) {
  const answers = QUESTIONNAIRE.questions.filter((q) => !(o.omitAnswers ?? []).includes(q.questionId)).map((q) => {
    const response = o.answers?.[q.questionId] ?? 'YES_REPORTED';
    const needsRationale = ['NO_REPORTED', 'PARTIALLY_REPORTED', 'NOT_APPLICABLE_DECLARED'].includes(response);
    const ev = ['NOT_EVALUATED', 'NOT_APPLICABLE_DECLARED'].includes(response) ? [] : (o.evidence?.[q.questionId] ?? []);
    return { questionId: q.questionId, response, ...(needsRationale ? { rationale: `Synthetic rationale for ${q.questionId} response.` } : {}), ...(ev.length ? { evidenceIds: ev } : {}) };
  });
  const controls = CONTROL_CATALOG.controls.filter((c) => !(o.omitControls ?? []).includes(c.controlId)).map((c) => {
    const status = o.controls?.[c.controlId] ?? 'DOCUMENTED_DECLARATION';
    const needsNote = status === 'EXCEPTION_RECORDED' || status === 'NOT_APPLICABLE_DECLARED';
    const ev = status === 'DOCUMENTED_DECLARATION' ? (o.controlEvidence?.[c.controlId] ?? []) : [];
    return { controlId: c.controlId, status, ...(needsNote ? { note: `Synthetic note for ${c.controlId}.` } : {}), ...(ev.length ? { evidenceIds: ev } : {}) };
  });
  const referenced = [...new Set([...answers.flatMap((a) => a.evidenceIds ?? []), ...controls.flatMap((c) => c.evidenceIds ?? [])])].sort();
  const links = o.links ?? referenced.map((evidenceId) => ({ evidenceId, linkReason: 'Synthetic supplier statement supporting the reported answer.' }));
  return { questionnaireVersion: QUESTIONNAIRE_VERSION, assessmentDate: '2026-11-20', declaredAssessor: 'Synthetic Assessor', answers, controls, evidenceLinks: links, findings: [],
    reviewDisposition: 'NOT_REVIEWED', nextReassessmentDate: '2027-11-20', ...(o.over ?? {}) };
}
/** Every REQUIRED_FOR_AFFIRMATIVE question answered YES with the given evidence. @param {string[]} evidenceIds */
export const requiredEvidence = (evidenceIds) => Object.fromEntries(QUESTIONNAIRE.questions.filter((q) => q.evidenceExpectation === 'REQUIRED_FOR_AFFIRMATIVE').map((q) => [q.questionId, evidenceIds]));

/** Synthetic QW14 evidence upload body. @param {string} [title] */
export const evidenceBody = (title = 'Synthetic supplier statement') => ({ title, category: 'MONITORING_REPORT', fileName: 'supplier-statement.txt', declaredMediaType: 'text/plain',
  contentBase64: Buffer.from(`${title}\nSynthetic only. No real supplier.\n`).toString('base64'), submissionKey: key() });

/** Registered-system body. @param {string} [name] */
export const systemBody = (name = 'Synthetic TPR System ' + randomUUID().slice(0, 6)) => ({ name, purpose: 'Synthetic AI assistant for QW22 third-party risk tests', owner: 'AI Platform Team', systemType: 'GENERATIVE_AI_LLM',
  domain: 'Retail', lifecycleStage: 'PRODUCTION', submissionKey: key() });

/** Question ids of the current illustrative questionnaire, in catalog order (for UI tests that cannot import the contract). */
export const QUESTION_IDS = Object.freeze(QUESTIONNAIRE.questions.map((q) => q.questionId));
