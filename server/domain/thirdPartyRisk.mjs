/**
 * QUICKWIN-22 — third-party AI risk domain (pure, deterministic, no I/O).
 *
 *   - evidenceLinkState: live admissibility of a QW14 evidence reference (read, never modified);
 *   - deriveAnswerStates / deriveControlStates: per-question and per-control completion and evidence adequacy against
 *     the PINNED questionnaire / control catalog — a missing answer is NOT_EVALUATED, never favourable;
 *   - exposureIndicators: per-dimension documented indicators with stated inputs, denominators and thresholds — no
 *     composite score, no approval;
 *   - assessmentCurrency: CURRENT_RECORDED / REASSESSMENT_DUE / CONTEXT_CHANGED / REASSESSMENT_DATE_NOT_DECLARED;
 *   - findSubprocessorCycle: cycle detection over declared supplier → subprocessor edges;
 *   - concentrationAnalysis: recorded concentration indicators with numerators and denominators (declared groups only);
 *   - supplierImpact: bounded, cycle-safe "potentially affected systems" from recorded dependencies only;
 *   - tprCsv: spreadsheet-safe CSV export.
 * Nothing here infers a supplier fact from a name, predicts an outage or approves anything.
 */
import {
  RESPONSES, CONTROL_GAP_STATUSES, EXPOSURE_CALCULATION_VERSION, CONCENTRATION_VERSION, IMPACT_VERSION, TPR_LIMITS, ID_PATTERNS,
} from '../contracts/thirdPartyRiskContract.mjs';
import { csvCell } from './aiLineage.mjs';

export { canonicalJson, csvCell } from './aiLineage.mjs';

const cmp = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);
const FAILED_INTEGRITY = Object.freeze(['MISMATCH', 'ARTIFACT_MISSING']);
const AFFIRMATIVE = Object.freeze(['YES_REPORTED', 'PARTIALLY_REPORTED']);

/**
 * Live state of an evidence reference. Precedence: NOT_FOUND > WITHDRAWN > SUPERSEDED > INTEGRITY_CHECK_FAILED >
 * EXPIRED_DECLARED > AVAILABLE. "AVAILABLE" means the record is SUBMITTED, its latest recorded integrity check did not
 * fail and its declared expiry date has not passed — never that the document's claims are true.
 * @param {{ record: { status: string, systemId: string } | null, systemId: string, latestIntegrityResult: string | null, declaredExpiresOn: string | null, today: string }} x
 */
export function evidenceLinkState({ record, systemId, latestIntegrityResult, declaredExpiresOn, today }) {
  if (!record || record.systemId !== systemId) return 'NOT_FOUND';
  if (record.status === 'WITHDRAWN') return 'WITHDRAWN';
  if (record.status === 'SUPERSEDED') return 'SUPERSEDED';
  if (record.status !== 'SUBMITTED') return 'NOT_FOUND';
  if (latestIntegrityResult && FAILED_INTEGRITY.includes(latestIntegrityResult)) return 'INTEGRITY_CHECK_FAILED';
  if (declaredExpiresOn && declaredExpiresOn < today) return 'EXPIRED_DECLARED';
  return 'AVAILABLE';
}

/** @param {string[]} ids @param {Map<string, string>} states */
function adequacy(ids, states) {
  if (!ids.length) return 'EVIDENCE_NOT_LINKED';
  return ids.every((id) => states.get(id) === 'AVAILABLE') ? 'EVIDENCE_AVAILABLE' : 'EVIDENCE_UNAVAILABLE';
}

/**
 * @typedef {{ questionId: string, domain: string, text: string, evidenceExpectation: string }} Question
 * @typedef {{ questionId: string, response: string, rationale: string | null, evidenceIds: string[] }} Answer
 * @typedef {{ questionId: string, domain: string, response: string, missing: boolean, rationale: string | null, evidenceExpectation: string, evidenceIds: string[],
 *   evidenceAdequacy: 'NOT_REQUIRED' | 'EVIDENCE_AVAILABLE' | 'EVIDENCE_NOT_LINKED' | 'EVIDENCE_UNAVAILABLE', completion: 'RESPONSE_RECORDED' | 'UNKNOWN_RECORDED' | 'NOT_EVALUATED' | 'MISSING' }} AnswerState
 */
/**
 * Per-question state against the PINNED questionnaire. Evidence adequacy:
 *   - an affirmative (YES / PARTIAL) answer to a REQUIRED_FOR_AFFIRMATIVE question needs ≥ 1 linked evidence reference,
 *     all AVAILABLE → EVIDENCE_AVAILABLE; none linked → EVIDENCE_NOT_LINKED; any not available → EVIDENCE_UNAVAILABLE;
 *   - otherwise: no evidence linked → NOT_REQUIRED; linked → AVAILABLE / UNAVAILABLE as above.
 * @param {{ questions: readonly Question[] }} questionnaire @param {Answer[]} answers @param {Map<string, string>} evidenceStates
 * @returns {AnswerState[]}
 */
export function deriveAnswerStates(questionnaire, answers, evidenceStates) {
  const byId = new Map(answers.map((a) => [a.questionId, a]));
  return questionnaire.questions.map((q) => {
    const a = byId.get(q.questionId);
    const response = a && RESPONSES.includes(a.response) ? a.response : 'NOT_EVALUATED';
    const ids = a ? [...a.evidenceIds] : [];
    const required = q.evidenceExpectation === 'REQUIRED_FOR_AFFIRMATIVE' && AFFIRMATIVE.includes(response);
    const ev = required ? adequacy(ids, evidenceStates) : ids.length ? adequacy(ids, evidenceStates) : 'NOT_REQUIRED';
    const completion = !a ? 'MISSING' : response === 'NOT_EVALUATED' ? 'NOT_EVALUATED' : response === 'UNKNOWN' ? 'UNKNOWN_RECORDED' : 'RESPONSE_RECORDED';
    return { questionId: q.questionId, domain: q.domain, response, missing: !a, rationale: a ? a.rationale : null, evidenceExpectation: q.evidenceExpectation, evidenceIds: ids,
      evidenceAdequacy: /** @type {AnswerState['evidenceAdequacy']} */ (ev), completion: /** @type {AnswerState['completion']} */ (completion) };
  });
}

/**
 * @typedef {{ controlId: string, status: string, note: string | null, evidenceIds: string[] }} ControlDeclaration
 * @typedef {{ controlId: string, title: string, status: string, missing: boolean, note: string | null, evidenceIds: string[], recordedGap: boolean,
 *   evidenceAdequacy: 'NOT_APPLICABLE' | 'EVIDENCE_AVAILABLE' | 'EVIDENCE_NOT_LINKED' | 'EVIDENCE_UNAVAILABLE' }} ControlState
 */
/**
 * Per-control state against the PINNED control catalog. Undeclared controls are NOT_EVALUATED (missing). A recorded gap is
 * NOT_DOCUMENTED or EXCEPTION_RECORDED. A DOCUMENTED_DECLARATION without available evidence is reported as
 * "contractual evidence unavailable" (not a recorded gap: the declaration stands, but nothing supports it).
 * @param {{ controls: readonly { controlId: string, title: string }[] }} catalog @param {ControlDeclaration[]} controls @param {Map<string, string>} evidenceStates
 * @returns {ControlState[]}
 */
export function deriveControlStates(catalog, controls, evidenceStates) {
  const byId = new Map(controls.map((x) => [x.controlId, x]));
  return catalog.controls.map((ct) => {
    const d = byId.get(ct.controlId);
    const status = d ? d.status : 'NOT_EVALUATED';
    const ids = d ? [...d.evidenceIds] : [];
    const ev = status === 'DOCUMENTED_DECLARATION' ? adequacy(ids, evidenceStates) : 'NOT_APPLICABLE';
    return { controlId: ct.controlId, title: ct.title, status, missing: !d, note: d ? d.note : null, evidenceIds: ids, recordedGap: CONTROL_GAP_STATUSES.includes(status),
      evidenceAdequacy: /** @type {ControlState['evidenceAdequacy']} */ (ev) };
  });
}

const LOW = 'LOW_RECORDED_EXPOSURE', ELEVATED = 'ELEVATED_RECORDED_EXPOSURE', HIGH = 'HIGH_RECORDED_EXPOSURE', ND = 'NOT_DETERMINED';
/**
 * Question-domain uncertainty with integer comparisons (no floating-point thresholds).
 * @param {AnswerState[]} states @param {readonly string[]} domains @param {string} rule
 */
function questionUncertainty(states, domains, rule) {
  const inDim = states.filter((s) => domains.includes(s.domain));
  const applicable = inDim.filter((s) => s.response !== 'NOT_APPLICABLE_DECLARED');
  const notEvaluated = applicable.filter((s) => s.response === 'NOT_EVALUATED').length;
  const uncertainList = applicable.filter((s) => ['NO_REPORTED', 'PARTIALLY_REPORTED', 'UNKNOWN', 'NOT_EVALUATED'].includes(s.response)
    || (s.response === 'YES_REPORTED' && s.evidenceExpectation === 'REQUIRED_FOR_AFFIRMATIVE' && s.evidenceAdequacy !== 'EVIDENCE_AVAILABLE'));
  const u = uncertainList.length, d = applicable.length;
  let level = LOW, reason = 'NO_UNCERTAIN_RESPONSES';
  if (d === 0) { level = ND; reason = 'ALL_NOT_APPLICABLE'; }
  else if (notEvaluated * 2 > d) { level = ND; reason = 'INSUFFICIENT_RESPONSES'; }
  else if (u * 2 >= d) { level = HIGH; reason = 'AT_LEAST_HALF_UNCERTAIN'; }
  else if (u > 0) { level = ELEVATED; reason = 'SOME_UNCERTAIN'; }
  return { level, reason, numerator: u, denominator: d, notEvaluated, inputs: inDim.map((s) => ({ questionId: s.questionId, response: s.response, evidenceAdequacy: s.evidenceAdequacy })), uncertainQuestionIds: uncertainList.map((s) => s.questionId), rule };
}

/**
 * Per-dimension recorded exposure indicators (documented in METHODS; calculation version pinned in each result).
 * @param {{ dependency: { materiality: string, requirement: string, dataUseContext: string, alternativeProvider: string }, answerStates: AnswerState[], controlStates: ControlState[] }} x
 */
export function exposureIndicators({ dependency, answerStates, controlStates }) {
  const ctx = dependency.dataUseContext;
  const dataSensitivity = { level: ctx === 'SENSITIVE_PERSONAL_DATA_DECLARED' ? HIGH : ['PERSONAL_DATA_DECLARED', 'CONFIDENTIAL_BUSINESS_DATA'].includes(ctx) ? ELEVATED : ctx === 'NOT_DETERMINED' ? ND : LOW,
    inputs: { dataUseContext: ctx }, rule: 'dataSensitivity' };
  const mat = dependency.materiality, req = dependency.requirement;
  const dependencyCriticality = { level: mat === 'CRITICAL' || (mat === 'HIGH' && req === 'MANDATORY') ? HIGH : mat === 'HIGH' || mat === 'MODERATE' ? ELEVATED : mat === 'LOW' ? LOW : ND,
    inputs: { materiality: mat, requirement: req }, rule: 'dependencyCriticality' };
  const alt = dependency.alternativeProvider;
  const operationalContinuity = { level: req === 'OPTIONAL' ? LOW : alt === 'ALTERNATIVE_DECLARED' ? ELEVATED : alt === 'NO_ALTERNATIVE_DECLARED' ? HIGH : ND, inputs: { requirement: req, alternativeProvider: alt }, rule: 'operationalContinuity' };
  // Contractual evidence gaps.
  const applicable = controlStates.filter((s) => s.status !== 'NOT_APPLICABLE_DECLARED');
  const notEval = applicable.filter((s) => s.status === 'NOT_EVALUATED').length;
  const gaps = applicable.filter((s) => ['NOT_DOCUMENTED', 'EXCEPTION_RECORDED', 'NOT_EVALUATED'].includes(s.status) || (s.status === 'DOCUMENTED_DECLARATION' && s.evidenceAdequacy !== 'EVIDENCE_AVAILABLE'));
  const g = gaps.length, cd = applicable.length;
  const contractualEvidenceGaps = { level: cd === 0 ? ND : notEval * 2 > cd ? ND : g * 2 >= cd ? HIGH : g > 0 ? ELEVATED : LOW, reason: cd === 0 ? 'ALL_NOT_APPLICABLE' : notEval * 2 > cd ? 'INSUFFICIENT_RESPONSES' : g * 2 >= cd ? 'AT_LEAST_HALF_GAPS' : g > 0 ? 'SOME_GAPS' : 'NO_GAPS',
    numerator: g, denominator: cd, notEvaluated: notEval, gapControlIds: gaps.map((s) => s.controlId), rule: 'contractualGaps' };
  // Exit / portability.
  const exit = controlStates.find((s) => s.controlId === 'TPC-EXIT');
  const exitStatus = exit ? exit.status : 'NOT_EVALUATED';
  const unfavourable = (['NOT_DOCUMENTED', 'EXCEPTION_RECORDED'].includes(exitStatus) ? 1 : 0) + (alt === 'NO_ALTERNATIVE_DECLARED' ? 1 : 0);
  const favourableKnown = ['DOCUMENTED_DECLARATION', 'NOT_APPLICABLE_DECLARED'].includes(exitStatus) && alt === 'ALTERNATIVE_DECLARED';
  const exitPortability = { level: unfavourable === 2 ? HIGH : unfavourable === 1 ? ELEVATED : favourableKnown ? LOW : ND, inputs: { exitControlStatus: exitStatus, alternativeProvider: alt }, rule: 'exitPortability' };
  // Completeness.
  const total = answerStates.length;
  const recorded = answerStates.filter((s) => s.response !== 'NOT_EVALUATED').length;
  const assessmentCompleteness = { level: total > 0 && recorded === total ? 'COMPLETE_RECORDED' : recorded * 2 >= total && total > 0 ? 'PARTIAL' : 'INSUFFICIENT', numerator: recorded, denominator: total,
    unknownCount: answerStates.filter((s) => s.response === 'UNKNOWN').length, notEvaluatedCount: total - recorded, missingCount: answerStates.filter((s) => s.missing).length, rule: 'completeness' };
  return {
    calculationVersion: EXPOSURE_CALCULATION_VERSION,
    statement: 'Recorded exposure indicators over declared and supplier-reported inputs. Not a composite score, an approval or an independently validated supplier risk.',
    dimensions: {
      dataSensitivity, dependencyCriticality,
      securityUncertainty: questionUncertainty(answerStates, ['SEC'], 'questionUncertainty'),
      modelDataTransparency: questionUncertainty(answerStates, ['TRN', 'MOD', 'TRA'], 'questionUncertainty'),
      subprocessorVisibility: questionUncertainty(answerStates, ['SUB'], 'questionUncertainty'),
      contractualEvidenceGaps, operationalContinuity, exitPortability,
    },
    assessmentCompleteness,
  };
}

/**
 * Gaps of one assessment revision: unanswered questions, unknowns, missing / unavailable evidence and recorded contractual gaps.
 * @param {AnswerState[]} answerStates @param {ControlState[]} controlStates @param {Map<string, string>} evidenceStates
 */
export function assessmentGaps(answerStates, controlStates, evidenceStates) {
  return {
    missingAnswers: answerStates.filter((s) => s.missing).map((s) => s.questionId),
    notEvaluated: answerStates.filter((s) => s.response === 'NOT_EVALUATED').map((s) => s.questionId),
    unknownResponses: answerStates.filter((s) => s.response === 'UNKNOWN').map((s) => s.questionId),
    requiredEvidenceNotLinked: answerStates.filter((s) => s.evidenceAdequacy === 'EVIDENCE_NOT_LINKED').map((s) => s.questionId),
    evidenceUnavailable: [...evidenceStates.entries()].filter(([, st]) => st !== 'AVAILABLE').map(([evidenceId, state]) => ({ evidenceId, state })).sort((a, b) => cmp(a.evidenceId, b.evidenceId)),
    contractualGaps: controlStates.filter((s) => s.recordedGap).map((s) => ({ controlId: s.controlId, status: s.status })),
    contractualEvidenceUnavailable: controlStates.filter((s) => s.status === 'DOCUMENTED_DECLARATION' && s.evidenceAdequacy !== 'EVIDENCE_AVAILABLE').map((s) => s.controlId),
    controlsNotEvaluated: controlStates.filter((s) => s.status === 'NOT_EVALUATED').map((s) => s.controlId),
  };
}

/**
 * Currency of the LATEST assessment revision. Precedence: REASSESSMENT_DUE > CONTEXT_CHANGED > REASSESSMENT_DATE_NOT_DECLARED > CURRENT_RECORDED.
 * @param {{ nextReassessmentDate: string | null, pinned: { dependencyRevision: number, offeringRevision: number, supplierRevision: number }, current: { dependencyRevision: number, offeringRevision: number, supplierRevision: number }, today: string }} x
 */
export function assessmentCurrency({ nextReassessmentDate, pinned, current, today }) {
  const changes = /** @type {string[]} */ ([]);
  if (pinned.dependencyRevision !== current.dependencyRevision) changes.push(`dependency r${pinned.dependencyRevision}→r${current.dependencyRevision}`);
  if (pinned.offeringRevision !== current.offeringRevision) changes.push(`offering r${pinned.offeringRevision}→r${current.offeringRevision}`);
  if (pinned.supplierRevision !== current.supplierRevision) changes.push(`supplier r${pinned.supplierRevision}→r${current.supplierRevision}`);
  const due = nextReassessmentDate !== null && nextReassessmentDate < today;
  const currency = due ? 'REASSESSMENT_DUE' : changes.length ? 'CONTEXT_CHANGED' : nextReassessmentDate === null ? 'REASSESSMENT_DATE_NOT_DECLARED' : 'CURRENT_RECORDED';
  return { currency, reassessmentOverdue: due, contextChanges: changes, nextReassessmentDate, evaluatedOn: today };
}

/**
 * Would declaring `from → to` close a cycle over ACTIVE declared supplier → subprocessor edges? Returns the cycle path
 * (from … from) or null. Bounded by the declaration count.
 * @param {Array<{ supplierId: string, subprocessorSupplierId: string | null }>} edges @param {string} from @param {string} to
 */
export function findSubprocessorCycle(edges, from, to) {
  /** @type {Map<string, string[]>} */
  const out = new Map();
  for (const e of edges) if (e.subprocessorSupplierId) { const l = out.get(e.supplierId) ?? []; l.push(e.subprocessorSupplierId); out.set(e.supplierId, l); }
  for (const l of out.values()) l.sort();
  /** @type {Map<string, string | null>} */
  const parent = new Map([[to, null]]);
  const queue = [to];
  for (let i = 0; i < queue.length && i <= TPR_LIMITS.subprocessorsTotalMax; i++) {
    const n = queue[i];
    if (n === from) {
      /** @type {string[]} */
      const path = [];
      for (let k = /** @type {string | null} */ (n); k !== null; k = parent.get(k) ?? null) path.unshift(k);
      return [from, ...path];
    }
    for (const m of out.get(n) ?? []) if (!parent.has(m)) { parent.set(m, n); queue.push(m); }
  }
  return null;
}

/** @param {number} n @param {number} d @param {string} definition */
const measure = (n, d, definition) => ({ numerator: n, denominator: d, value: d === 0 ? null : Math.round((n / d) * 10000) / 10000, calculable: d !== 0, definition });

/**
 * @typedef {{ systemId: string, name: string, lifecycleStage: string }} SystemRow
 * @typedef {{ supplierId: string, name: string, relationshipStatus: string, criticality: string, declaredProviderGroup: string | null }} SupplierRow
 * @typedef {{ offeringId: string, supplierId: string, name: string, offeringStatus: string }} OfferingRow
 * @typedef {{ dependencyId: string, systemId: string, supplierId: string, offeringId: string, status: string, requirement: string, materiality: string, alternativeProvider: string }} DependencyRow
 */
/**
 * Recorded concentration indicators (deterministic; sorted by id). Counted: ACTIVE dependencies whose system is not RETIRED.
 * Excluded (reported): retired dependencies, dependencies of retired systems. Groups: DECLARED provider group text only,
 * compared after normalization (no inference).
 * @param {{ systems: SystemRow[], suppliers: SupplierRow[], offerings: OfferingRow[], dependencies: DependencyRow[], threshold?: number, normalize: (s: string) => string }} x
 */
export function concentrationAnalysis({ systems, suppliers, offerings, dependencies, threshold = TPR_LIMITS.concentrationThreshold, normalize }) {
  const sysById = new Map(systems.map((s) => [s.systemId, s]));
  const retiredSupplierIds = new Set(suppliers.filter((s) => s.relationshipStatus === 'RETIRED').map((s) => s.supplierId));
  const liveSystem = (/** @type {DependencyRow} */ d) => sysById.has(d.systemId) && sysById.get(d.systemId)?.lifecycleStage !== 'RETIRED';
  const counted = dependencies.filter((d) => d.status === 'ACTIVE' && liveSystem(d) && !retiredSupplierIds.has(d.supplierId));
  const excludedRetiredDependencies = dependencies.filter((d) => d.status !== 'ACTIVE').length;
  const excludedRetiredSystems = dependencies.filter((d) => d.status === 'ACTIVE' && !liveSystem(d)).length;
  const excludedRetiredSuppliers = dependencies.filter((d) => d.status === 'ACTIVE' && liveSystem(d) && retiredSupplierIds.has(d.supplierId)).length;
  const systemsWithDependencies = new Set(counted.map((d) => d.systemId));
  const D = systemsWithDependencies.size;
  const offeringById = new Map(offerings.map((o) => [o.offeringId, o]));
  const supplierRows = [...suppliers].sort((a, b) => cmp(a.supplierId, b.supplierId)).map((s) => {
    const deps = counted.filter((d) => d.supplierId === s.supplierId);
    const sys = new Set(deps.map((d) => d.systemId));
    const mandatory = deps.filter((d) => d.requirement === 'MANDATORY');
    const mandatorySystems = new Set(mandatory.map((d) => d.systemId));
    const criticalSystems = new Set(deps.filter((d) => d.materiality === 'CRITICAL').map((d) => d.systemId));
    const highOrCritical = new Set(deps.filter((d) => d.materiality === 'CRITICAL' || d.materiality === 'HIGH').map((d) => d.systemId));
    const single = mandatory.filter((d) => d.alternativeProvider === 'NO_ALTERNATIVE_DECLARED');
    const missingAlt = deps.filter((d) => d.alternativeProvider === 'NOT_EVALUATED');
    const unknownCrit = deps.filter((d) => d.materiality === 'NOT_ASSESSED');
    const offeringIds = [...new Set(deps.map((d) => d.offeringId))].sort();
    return {
      supplierId: s.supplierId, name: s.name, relationshipStatus: s.relationshipStatus, declaredProviderGroup: s.declaredProviderGroup, supplierCriticality: s.criticality,
      systemsWithActiveDependency: measure(sys.size, D, 'Distinct non-retired registered systems with an ACTIVE dependency on this supplier / systems with any ACTIVE supplier dependency.'),
      activeDependencies: deps.length,
      mandatoryDependencies: measure(mandatory.length, deps.length, 'MANDATORY ACTIVE dependencies / ACTIVE dependencies on this supplier.'),
      systemsWithMandatoryDependency: mandatorySystems.size,
      systemsDeclaredCritical: measure(criticalSystems.size, sys.size, 'Systems whose dependency materiality is declared CRITICAL / systems depending on this supplier.'),
      systemsDeclaredHighOrCritical: highOrCritical.size,
      singleProviderDependencies: measure(single.length, mandatory.length, 'MANDATORY dependencies with NO_ALTERNATIVE_DECLARED / MANDATORY dependencies on this supplier.'),
      missingAlternativeDeclarations: measure(missingAlt.length, deps.length, 'Dependencies whose alternative provider is NOT_EVALUATED / ACTIVE dependencies on this supplier.'),
      unknownCriticality: measure(unknownCrit.length, deps.length, 'Dependencies whose materiality is NOT_ASSESSED (unknown — not low) / ACTIVE dependencies on this supplier.'),
      offeringsInUse: offeringIds.map((id) => ({ offeringId: id, name: offeringById.get(id)?.name ?? id, systems: new Set(deps.filter((d) => d.offeringId === id).map((d) => d.systemId)).size })),
      thresholdReached: mandatorySystems.size >= threshold,
      dependentSystemIds: [...sys].sort(),
    };
  });
  /** @type {Map<string, { group: string, supplierIds: string[] }>} */
  const groups = new Map();
  for (const s of suppliers) if (s.declaredProviderGroup) {
    const k = normalize(s.declaredProviderGroup);
    const g = groups.get(k) ?? { group: s.declaredProviderGroup, supplierIds: [] };
    g.supplierIds.push(s.supplierId); groups.set(k, g);
  }
  const groupRows = [...groups.entries()].sort((a, b) => cmp(a[0], b[0])).map(([, g]) => {
    const deps = counted.filter((d) => g.supplierIds.includes(d.supplierId));
    const sys = new Set(deps.map((d) => d.systemId));
    return { declaredProviderGroup: g.group, supplierIds: [...g.supplierIds].sort(), basis: 'DECLARED_PROVIDER_GROUP',
      systemsWithActiveDependency: measure(sys.size, D, 'Distinct non-retired systems depending on any supplier with this DECLARED provider group / systems with any ACTIVE supplier dependency.'),
      mandatoryDependencies: deps.filter((d) => d.requirement === 'MANDATORY').length, activeDependencies: deps.length };
  });
  return {
    calculationVersion: CONCENTRATION_VERSION, threshold,
    statement: 'Recorded concentration indicators: counts of recorded dependencies. A high count does not by itself prove operational failure risk, and no outage is predicted.',
    denominators: { systemsWithAnyActiveDependency: D, registeredSystems: systems.length, activeDependenciesCounted: counted.length },
    exclusions: { retiredDependencies: excludedRetiredDependencies, dependenciesOfRetiredSystems: excludedRetiredSystems, dependenciesOnRetiredSuppliers: excludedRetiredSuppliers, retiredSuppliers: suppliers.filter((s) => s.relationshipStatus === 'RETIRED').map((s) => s.supplierId).sort() },
    suppliers: supplierRows, providerGroups: groupRows,
    suppliersAtOrAboveThreshold: supplierRows.filter((r) => r.thresholdReached).map((r) => r.supplierId),
  };
}

/**
 * Potentially affected systems of a supplier disruption or material change (recorded dependencies only).
 * @param {{ supplierId: string, suppliers: SupplierRow[], offerings: OfferingRow[], dependencies: DependencyRow[], systems: SystemRow[],
 *   subprocessors: Array<{ subprocessorId: string, supplierId: string, subprocessorSupplierId: string | null, status: string, role: string }>, maxDepth?: number }} x
 */
export function supplierImpact({ supplierId, suppliers, offerings, dependencies, systems, subprocessors, maxDepth = TPR_LIMITS.impactDepthMax }) {
  const sysById = new Map(systems.map((s) => [s.systemId, s]));
  const supById = new Map(suppliers.map((s) => [s.supplierId, s]));
  const offById = new Map(offerings.map((o) => [o.offeringId, o]));
  // Reverse edges: a supplier that declares `supplierId` as an ACTIVE subprocessor depends on it.
  /** @type {Map<string, Array<{ supplierId: string, subprocessorId: string, role: string }>>} */
  const dependents = new Map();
  for (const x of subprocessors) if (x.status === 'ACTIVE' && x.subprocessorSupplierId) {
    const l = dependents.get(x.subprocessorSupplierId) ?? []; l.push({ supplierId: x.supplierId, subprocessorId: x.subprocessorId, role: x.role }); dependents.set(x.subprocessorSupplierId, l);
  }
  for (const l of dependents.values()) l.sort((a, b) => cmp(a.supplierId, b.supplierId));
  /** @type {Map<string, { depth: number, via: string[] }>} */
  const reached = new Map([[supplierId, { depth: 0, via: [] }]]);
  const queue = [supplierId];
  let truncated = false;
  for (let i = 0; i < queue.length; i++) {
    const s = queue[i]; const at = /** @type {{ depth: number, via: string[] }} */ (reached.get(s));
    if (at.depth >= maxDepth) { if ((dependents.get(s) ?? []).some((d) => !reached.has(d.supplierId))) truncated = true; continue; }
    for (const d of dependents.get(s) ?? []) if (!reached.has(d.supplierId)) { reached.set(d.supplierId, { depth: at.depth + 1, via: [...at.via, d.subprocessorId] }); queue.push(d.supplierId); }
  }
  /** @type {Map<string, Record<string, any>>} */
  const affected = new Map();
  const active = dependencies.filter((d) => d.status === 'ACTIVE');
  for (const [sid, r] of [...reached.entries()].sort((a, b) => a[1].depth - b[1].depth || cmp(a[0], b[0]))) {
    for (const d of active.filter((x) => x.supplierId === sid).sort((a, b) => cmp(a.dependencyId, b.dependencyId))) {
      const sys = sysById.get(d.systemId);
      const entry = affected.get(d.systemId) ?? { systemId: d.systemId, name: sys?.name ?? d.systemId, lifecycleStage: sys?.lifecycleStage ?? 'UNKNOWN', paths: [] };
      entry.paths.push({ basis: r.depth === 0 ? 'DIRECT_RECORDED_DEPENDENCY' : 'VIA_DECLARED_SUBPROCESSOR', viaSupplierId: sid, viaSupplierName: supById.get(sid)?.name ?? sid, depth: r.depth,
        subprocessorDeclarationIds: r.via, dependencyId: d.dependencyId, offeringId: d.offeringId, offeringName: offById.get(d.offeringId)?.name ?? d.offeringId, requirement: d.requirement, materiality: d.materiality });
      affected.set(d.systemId, entry);
    }
  }
  const list = [...affected.values()].sort((a, b) => cmp(a.systemId, b.systemId)).slice(0, TPR_LIMITS.impactSystemsMax);
  const unresolved = subprocessors.filter((x) => x.supplierId === supplierId && x.status === 'ACTIVE' && !x.subprocessorSupplierId).map((x) => x.subprocessorId).sort();
  return {
    calculationVersion: IMPACT_VERSION, supplierId,
    statement: 'Potentially affected systems based on recorded dependencies and declared subprocessor relationships. No outage, failure or service change is predicted or confirmed.',
    potentiallyAffectedSystems: list, directSystems: list.filter((s) => s.paths.some((/** @type {any} */ p) => p.depth === 0)).length,
    indirectOnlySystems: list.filter((s) => s.paths.every((/** @type {any} */ p) => p.depth > 0)).length,
    suppliersReached: [...reached.entries()].map(([id, r]) => ({ supplierId: id, name: supById.get(id)?.name ?? id, depth: r.depth })).sort((a, b) => a.depth - b.depth || cmp(a.supplierId, b.supplierId)),
    unresolvedDeclaredSubprocessors: unresolved, completeness: truncated || affected.size > TPR_LIMITS.impactSystemsMax ? 'INCOMPLETE' : 'COMPLETE_FOR_RECORDED_DATA', depthLimit: maxDepth,
  };
}

export const CSV_COLUMNS = Object.freeze(['record_type', 'id', 'system_id', 'supplier_id', 'offering_id', 'name', 'classification_or_type', 'status', 'revision', 'requirement', 'materiality', 'detail', 'provenance', 'verification']);
/**
 * Spreadsheet-safe CSV (UTF-8 BOM, CRLF): every cell quoted, formula-leading characters neutralised (csvCell).
 * @param {{ exportedAt: string, scope: string, rows: Array<Record<string, unknown>>, limitations: readonly string[] }} x
 */
export function tprCsv({ exportedAt, scope, rows, limitations }) {
  const out = [CSV_COLUMNS.map(csvCell).join(',')];
  const row = (/** @type {Record<string, unknown>} */ r) => out.push(CSV_COLUMNS.map((k) => csvCell(r[k])).join(','));
  row({ record_type: 'EXPORT', id: scope, detail: `exported ${exportedAt}`, verification: 'Supplier evidence not verified' });
  for (const r of rows) row(r);
  for (const l of limitations) row({ record_type: 'LIMITATION', detail: l });
  return '﻿' + out.join('\r\n') + '\r\n';
}

/** @param {unknown} id */
export const isSupplierId = (id) => typeof id === 'string' && ID_PATTERNS.supplier.test(id);
