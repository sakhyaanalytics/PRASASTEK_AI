// QUICKWIN-22 — third-party AI risk domain (pure): evidence admissibility, answer / control states, documented exposure
// indicators (no composite score), currency, subprocessor cycles, concentration, bounded impact and safe CSV.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evidenceLinkState, deriveAnswerStates, deriveControlStates, exposureIndicators, assessmentGaps, assessmentCurrency, findSubprocessorCycle, concentrationAnalysis, supplierImpact, tprCsv, CSV_COLUMNS,
} from '../server/domain/thirdPartyRisk.mjs';
import { QUESTIONNAIRE, CONTROL_CATALOG, normalizeName, EXPOSURE_CALCULATION_VERSION } from '../server/contracts/thirdPartyRiskContract.mjs';

const SYS = 'AIS-000000000001';
const all = (/** @type {string} */ response, /** @type {Record<string, string[]>} */ ev = {}) => QUESTIONNAIRE.questions.map((q) => ({ questionId: q.questionId, response, rationale: null, evidenceIds: ev[q.questionId] ?? [] }));
const ctrls = (/** @type {string} */ status, /** @type {Record<string, string[]>} */ ev = {}) => CONTROL_CATALOG.controls.map((c) => ({ controlId: c.controlId, status, note: null, evidenceIds: ev[c.controlId] ?? [] }));
const requiredQs = QUESTIONNAIRE.questions.filter((q) => q.evidenceExpectation === 'REQUIRED_FOR_AFFIRMATIVE').map((q) => q.questionId);
const dep = (/** @type {Record<string, string>} */ x = {}) => ({ materiality: 'HIGH', requirement: 'MANDATORY', dataUseContext: 'SYNTHETIC_DATA_ONLY', alternativeProvider: 'ALTERNATIVE_DECLARED', ...x });

test('evidence link state precedence: NOT_FOUND > WITHDRAWN > SUPERSEDED > INTEGRITY_CHECK_FAILED > EXPIRED_DECLARED > AVAILABLE', () => {
  const s = (/** @type {any} */ x) => evidenceLinkState({ record: { status: 'SUBMITTED', systemId: SYS }, systemId: SYS, latestIntegrityResult: null, declaredExpiresOn: null, today: '2026-12-06', ...x });
  assert.equal(s({}), 'AVAILABLE');
  assert.equal(s({ record: null }), 'NOT_FOUND');
  assert.equal(s({ record: { status: 'SUBMITTED', systemId: 'AIS-000000000002' } }), 'NOT_FOUND', 'another system\'s evidence is never reused');
  assert.equal(s({ record: { status: 'WITHDRAWN', systemId: SYS }, latestIntegrityResult: 'MISMATCH' }), 'WITHDRAWN');
  assert.equal(s({ record: { status: 'SUPERSEDED', systemId: SYS } }), 'SUPERSEDED');
  assert.equal(s({ latestIntegrityResult: 'MISMATCH', declaredExpiresOn: '2020-01-01' }), 'INTEGRITY_CHECK_FAILED');
  assert.equal(s({ latestIntegrityResult: 'ARTIFACT_MISSING' }), 'INTEGRITY_CHECK_FAILED');
  assert.equal(s({ latestIntegrityResult: 'MATCH' }), 'AVAILABLE');
  assert.equal(s({ declaredExpiresOn: '2026-12-05' }), 'EXPIRED_DECLARED');
  assert.equal(s({ declaredExpiresOn: '2026-12-06' }), 'AVAILABLE', 'expires at the end of the declared day');
});

test('answer states: a missing answer is NOT_EVALUATED (never favourable); required evidence adequacy is explicit', () => {
  const states = new Map([['EVD-A', 'AVAILABLE'], ['EVD-W', 'WITHDRAWN']]);
  const answers = all('YES_REPORTED').filter((a) => a.questionId !== 'TPR-SEC-02');
  answers[0] = { ...answers[0], evidenceIds: ['EVD-A'] }; // TPR-SEC-01 (required) → available
  const idx = answers.findIndex((a) => a.questionId === 'TPR-PRV-02'); answers[idx] = { ...answers[idx], evidenceIds: ['EVD-A', 'EVD-W'] };
  const r = deriveAnswerStates(QUESTIONNAIRE, answers, states);
  const by = Object.fromEntries(r.map((s) => [s.questionId, s]));
  assert.equal(r.length, QUESTIONNAIRE.questions.length);
  assert.equal(by['TPR-SEC-02'].response, 'NOT_EVALUATED'); assert.equal(by['TPR-SEC-02'].missing, true); assert.equal(by['TPR-SEC-02'].completion, 'MISSING');
  assert.equal(by['TPR-SEC-01'].evidenceAdequacy, 'EVIDENCE_AVAILABLE');
  assert.equal(by['TPR-PRV-02'].evidenceAdequacy, 'EVIDENCE_UNAVAILABLE', 'one withdrawn reference makes the support unavailable');
  assert.equal(by['TPR-RET-01'].evidenceAdequacy, 'EVIDENCE_NOT_LINKED');
  assert.equal(by['TPR-ABU-01'].evidenceAdequacy, 'NOT_REQUIRED');
  const unk = deriveAnswerStates(QUESTIONNAIRE, all('UNKNOWN'), new Map());
  assert.ok(unk.every((s) => s.completion === 'UNKNOWN_RECORDED' && s.evidenceAdequacy === 'NOT_REQUIRED'));
});

test('control states: undeclared controls are NOT_EVALUATED; gaps are NOT_DOCUMENTED / EXCEPTION_RECORDED; documented without evidence is flagged', () => {
  const states = new Map([['EVD-A', 'AVAILABLE']]);
  const cs = ctrls('DOCUMENTED_DECLARATION', { 'TPC-DPA': ['EVD-A'] }).filter((c) => c.controlId !== 'TPC-EXIT');
  cs[cs.findIndex((c) => c.controlId === 'TPC-AUDIT')] = { controlId: 'TPC-AUDIT', status: 'EXCEPTION_RECORDED', note: 'x', evidenceIds: [] };
  const r = deriveControlStates(CONTROL_CATALOG, cs, states);
  const by = Object.fromEntries(r.map((s) => [s.controlId, s]));
  assert.equal(by['TPC-EXIT'].status, 'NOT_EVALUATED'); assert.equal(by['TPC-EXIT'].missing, true);
  assert.equal(by['TPC-AUDIT'].recordedGap, true);
  assert.equal(by['TPC-DPA'].evidenceAdequacy, 'EVIDENCE_AVAILABLE');
  assert.equal(by['TPC-CONTRACT'].evidenceAdequacy, 'EVIDENCE_NOT_LINKED');
  const gaps = assessmentGaps(deriveAnswerStates(QUESTIONNAIRE, [], new Map()), r, new Map([['EVD-W', 'WITHDRAWN']]));
  assert.deepEqual(gaps.contractualGaps, [{ controlId: 'TPC-AUDIT', status: 'EXCEPTION_RECORDED' }]);
  assert.deepEqual(gaps.controlsNotEvaluated, ['TPC-EXIT']);
  assert.ok(gaps.contractualEvidenceUnavailable.includes('TPC-CONTRACT') && !gaps.contractualEvidenceUnavailable.includes('TPC-DPA'));
  assert.equal(gaps.missingAnswers.length, QUESTIONNAIRE.questions.length);
  assert.deepEqual(gaps.evidenceUnavailable, [{ evidenceId: 'EVD-W', state: 'WITHDRAWN' }]);
});

test('exposure indicators: per-dimension documented levels with numerators and denominators — never a composite score', () => {
  const ev = Object.fromEntries(requiredQs.map((q) => [q, ['EVD-A']]));
  const st = new Map([['EVD-A', 'AVAILABLE']]);
  const answerStates = deriveAnswerStates(QUESTIONNAIRE, all('YES_REPORTED', ev), st);
  const controlStates = deriveControlStates(CONTROL_CATALOG, ctrls('DOCUMENTED_DECLARATION', Object.fromEntries(CONTROL_CATALOG.controls.map((c) => [c.controlId, ['EVD-A']]))), st);
  const x = exposureIndicators({ dependency: dep(), answerStates, controlStates });
  assert.equal(x.calculationVersion, EXPOSURE_CALCULATION_VERSION);
  assert.match(x.statement, /Not a composite score/);
  assert.equal(JSON.stringify(x).match(/"score"|riskScore|overall/i), null, 'no composite / overall score field');
  const d = x.dimensions;
  assert.equal(d.dataSensitivity.level, 'LOW_RECORDED_EXPOSURE');
  assert.equal(d.dependencyCriticality.level, 'HIGH_RECORDED_EXPOSURE');
  assert.equal(d.securityUncertainty.level, 'LOW_RECORDED_EXPOSURE'); assert.equal(d.securityUncertainty.denominator, 2);
  assert.equal(d.contractualEvidenceGaps.level, 'LOW_RECORDED_EXPOSURE'); assert.equal(d.contractualEvidenceGaps.denominator, 13);
  assert.equal(d.operationalContinuity.level, 'ELEVATED_RECORDED_EXPOSURE');
  assert.equal(d.exitPortability.level, 'LOW_RECORDED_EXPOSURE');
  assert.equal(x.assessmentCompleteness.level, 'COMPLETE_RECORDED');

  // YES without the required evidence counts as uncertain; UNKNOWN counts as uncertain; all NOT_APPLICABLE → NOT_DETERMINED.
  const noEv = exposureIndicators({ dependency: dep(), answerStates: deriveAnswerStates(QUESTIONNAIRE, all('YES_REPORTED'), new Map()), controlStates });
  assert.equal(noEv.dimensions.securityUncertainty.level, 'HIGH_RECORDED_EXPOSURE'); // 1 of 2 uncertain → 2×1 ≥ 2
  assert.deepEqual(noEv.dimensions.securityUncertainty.uncertainQuestionIds, ['TPR-SEC-01']);
  const na = exposureIndicators({ dependency: dep(), answerStates: deriveAnswerStates(QUESTIONNAIRE, all('NOT_APPLICABLE_DECLARED'), new Map()), controlStates: deriveControlStates(CONTROL_CATALOG, ctrls('NOT_APPLICABLE_DECLARED'), new Map()) });
  assert.equal(na.dimensions.securityUncertainty.level, 'NOT_DETERMINED'); assert.equal(na.dimensions.securityUncertainty.reason, 'ALL_NOT_APPLICABLE');
  assert.equal(na.dimensions.contractualEvidenceGaps.level, 'NOT_DETERMINED');
  // Mostly unanswered → NOT_DETERMINED (insufficient), completeness INSUFFICIENT; never LOW.
  const empty = exposureIndicators({ dependency: dep({ materiality: 'NOT_ASSESSED', dataUseContext: 'NOT_DETERMINED', alternativeProvider: 'NOT_EVALUATED' }), answerStates: deriveAnswerStates(QUESTIONNAIRE, [], new Map()), controlStates: deriveControlStates(CONTROL_CATALOG, [], new Map()) });
  for (const k of ['dataSensitivity', 'dependencyCriticality', 'securityUncertainty', 'modelDataTransparency', 'subprocessorVisibility', 'contractualEvidenceGaps', 'operationalContinuity', 'exitPortability']) {
    assert.equal(/** @type {any} */ (empty.dimensions)[k].level, 'NOT_DETERMINED', k);
  }
  assert.equal(empty.assessmentCompleteness.level, 'INSUFFICIENT'); assert.equal(empty.assessmentCompleteness.missingCount, QUESTIONNAIRE.questions.length);
  // Data sensitivity mapping and exit portability with two unfavourable inputs.
  assert.equal(exposureIndicators({ dependency: dep({ dataUseContext: 'SENSITIVE_PERSONAL_DATA_DECLARED' }), answerStates, controlStates }).dimensions.dataSensitivity.level, 'HIGH_RECORDED_EXPOSURE');
  assert.equal(exposureIndicators({ dependency: dep({ dataUseContext: 'PERSONAL_DATA_DECLARED' }), answerStates, controlStates }).dimensions.dataSensitivity.level, 'ELEVATED_RECORDED_EXPOSURE');
  const exitBad = deriveControlStates(CONTROL_CATALOG, ctrls('DOCUMENTED_DECLARATION').map((c) => c.controlId === 'TPC-EXIT' ? { ...c, status: 'NOT_DOCUMENTED' } : c), st);
  assert.equal(exposureIndicators({ dependency: dep({ alternativeProvider: 'NO_ALTERNATIVE_DECLARED' }), answerStates, controlStates: exitBad }).dimensions.exitPortability.level, 'HIGH_RECORDED_EXPOSURE');
  assert.equal(exposureIndicators({ dependency: dep({ requirement: 'OPTIONAL' }), answerStates, controlStates }).dimensions.operationalContinuity.level, 'LOW_RECORDED_EXPOSURE');
  // Deterministic.
  assert.deepEqual(exposureIndicators({ dependency: dep(), answerStates, controlStates }), x);
});

test('assessment currency precedence: REASSESSMENT_DUE > CONTEXT_CHANGED > DATE_NOT_DECLARED > CURRENT_RECORDED', () => {
  const p = { dependencyRevision: 1, offeringRevision: 1, supplierRevision: 1 };
  const c = (/** @type {any} */ x) => assessmentCurrency({ nextReassessmentDate: '2027-01-01', pinned: p, current: p, today: '2026-12-06', ...x });
  assert.equal(c({}).currency, 'CURRENT_RECORDED');
  assert.equal(c({ nextReassessmentDate: '2026-12-05' }).currency, 'REASSESSMENT_DUE');
  assert.equal(c({ nextReassessmentDate: '2026-12-06' }).currency, 'CURRENT_RECORDED');
  const changed = c({ current: { ...p, supplierRevision: 2 } });
  assert.equal(changed.currency, 'CONTEXT_CHANGED'); assert.deepEqual(changed.contextChanges, ['supplier r1→r2']);
  assert.equal(c({ nextReassessmentDate: '2026-01-01', current: { ...p, offeringRevision: 3 } }).currency, 'REASSESSMENT_DUE');
  assert.equal(c({ nextReassessmentDate: null }).currency, 'REASSESSMENT_DATE_NOT_DECLARED');
});

test('subprocessor cycles: direct, indirect and none', () => {
  const edges = [{ supplierId: 'A', subprocessorSupplierId: 'B' }, { supplierId: 'B', subprocessorSupplierId: 'C' }, { supplierId: 'C', subprocessorSupplierId: null }];
  assert.deepEqual(findSubprocessorCycle(edges, 'C', 'A'), ['C', 'A', 'B', 'C']);
  assert.deepEqual(findSubprocessorCycle(edges, 'B', 'A'), ['B', 'A', 'B']);
  assert.equal(findSubprocessorCycle(edges, 'A', 'C'), null);
  assert.equal(findSubprocessorCycle([], 'A', 'B'), null);
});

/** Fixture: four systems (one retired), three suppliers (one retired), dependencies including retired ones. */
function world() {
  const systems = [1, 2, 3, 4].map((i) => ({ systemId: `AIS-00000000000${i}`, name: `Synthetic System ${i}`, lifecycleStage: i === 4 ? 'RETIRED' : 'PRODUCTION' }));
  const suppliers = [
    { supplierId: 'TPS-A', name: 'Synthetic A', relationshipStatus: 'ACTIVE', criticality: 'HIGH', declaredProviderGroup: 'Synthetic Group' },
    { supplierId: 'TPS-B', name: 'Synthetic B', relationshipStatus: 'ACTIVE', criticality: 'LOW', declaredProviderGroup: ' synthetic  GROUP ' },
    { supplierId: 'TPS-C', name: 'Synthetic C', relationshipStatus: 'RETIRED', criticality: 'LOW', declaredProviderGroup: null },
  ];
  const offerings = [{ offeringId: 'TPO-A', supplierId: 'TPS-A', name: 'A LLM', offeringStatus: 'ACTIVE' }, { offeringId: 'TPO-B', supplierId: 'TPS-B', name: 'B Embed', offeringStatus: 'ACTIVE' }, { offeringId: 'TPO-C', supplierId: 'TPS-C', name: 'C Old', offeringStatus: 'ACTIVE' }];
  const d = (/** @type {string} */ id, /** @type {number} */ sys, /** @type {string} */ sup, /** @type {Record<string, string>} */ x = {}) => ({ dependencyId: id, systemId: `AIS-00000000000${sys}`, supplierId: `TPS-${sup}`, offeringId: `TPO-${sup}`, status: 'ACTIVE', requirement: 'MANDATORY', materiality: 'HIGH', alternativeProvider: 'NO_ALTERNATIVE_DECLARED', ...x });
  const dependencies = [d('D1', 1, 'A'), d('D2', 2, 'A', { materiality: 'CRITICAL' }), d('D3', 3, 'A', { requirement: 'OPTIONAL', alternativeProvider: 'NOT_EVALUATED', materiality: 'NOT_ASSESSED' }), d('D4', 4, 'A'),
    d('D5', 1, 'B'), d('D6', 2, 'B', { status: 'RETIRED_RECORDED' }), d('D7', 3, 'C')];
  return { systems, suppliers, offerings, dependencies };
}

test('concentration: counted vs excluded records, stated denominators, declared groups only, threshold on mandatory systems', () => {
  const w = world();
  const c = concentrationAnalysis({ ...w, normalize: normalizeName });
  assert.deepEqual(c.denominators, { systemsWithAnyActiveDependency: 3, registeredSystems: 4, activeDependenciesCounted: 4 });
  assert.deepEqual(c.exclusions, { retiredDependencies: 1, dependenciesOfRetiredSystems: 1, dependenciesOnRetiredSuppliers: 1, retiredSuppliers: ['TPS-C'] });
  const a = /** @type {any} */ (c.suppliers.find((s) => s.supplierId === 'TPS-A'));
  assert.deepEqual([a.systemsWithActiveDependency.numerator, a.systemsWithActiveDependency.denominator, a.systemsWithActiveDependency.value], [3, 3, 1]);
  assert.equal(a.systemsWithMandatoryDependency, 2); assert.equal(a.thresholdReached, false, 'threshold 3 counts MANDATORY systems only');
  assert.deepEqual([a.singleProviderDependencies.numerator, a.singleProviderDependencies.denominator], [2, 2]);
  assert.equal(a.unknownCriticality.numerator, 1); assert.equal(a.missingAlternativeDeclarations.numerator, 1);
  assert.equal(a.systemsDeclaredCritical.numerator, 1);
  assert.deepEqual(a.dependentSystemIds, ['AIS-000000000001', 'AIS-000000000002', 'AIS-000000000003']);
  assert.equal(c.providerGroups.length, 1, 'declared group text compared after normalization only');
  assert.deepEqual(c.providerGroups[0].supplierIds, ['TPS-A', 'TPS-B']); assert.equal(c.providerGroups[0].basis, 'DECLARED_PROVIDER_GROUP');
  assert.equal(concentrationAnalysis({ ...w, threshold: 2, normalize: normalizeName }).suppliersAtOrAboveThreshold.join(), 'TPS-A');
  const none = concentrationAnalysis({ systems: [], suppliers: [], offerings: [], dependencies: [], normalize: normalizeName });
  assert.equal(none.denominators.systemsWithAnyActiveDependency, 0); assert.deepEqual(none.suppliers, []);
  const zero = concentrationAnalysis({ ...w, dependencies: [], normalize: normalizeName });
  assert.equal(/** @type {any} */ (zero.suppliers[0]).systemsWithActiveDependency.calculable, false, 'zero denominator is not calculable, never 0%');
  assert.match(c.statement, /does not by itself prove operational failure risk/);
});

test('impact: direct and indirect (declared subprocessor) paths, bounded depth, cycle-safe, unresolved declarations listed', () => {
  const w = world();
  const subprocessors = [
    { subprocessorId: 'X1', supplierId: 'TPS-B', subprocessorSupplierId: 'TPS-A', status: 'ACTIVE', role: 'MODEL_PROVIDER' },
    { subprocessorId: 'X2', supplierId: 'TPS-A', subprocessorSupplierId: 'TPS-B', status: 'ACTIVE', role: 'DATA_STORAGE' }, // cycle (recorded data only — cycles are refused on write, the domain is still safe)
    { subprocessorId: 'X3', supplierId: 'TPS-A', subprocessorSupplierId: null, status: 'ACTIVE', role: 'SUPPORT_SERVICES' },
    { subprocessorId: 'X4', supplierId: 'TPS-C', subprocessorSupplierId: 'TPS-A', status: 'RETIRED_RECORDED', role: 'MODEL_PROVIDER' },
  ];
  const r = supplierImpact({ supplierId: 'TPS-A', ...w, subprocessors });
  assert.deepEqual(r.potentiallyAffectedSystems.map((s) => s.systemId), ['AIS-000000000001', 'AIS-000000000002', 'AIS-000000000003', 'AIS-000000000004']);
  const s1 = /** @type {any} */ (r.potentiallyAffectedSystems[0]);
  assert.deepEqual(s1.paths.map((/** @type {any} */ p) => [p.basis, p.viaSupplierId, p.depth]), [['DIRECT_RECORDED_DEPENDENCY', 'TPS-A', 0], ['VIA_DECLARED_SUBPROCESSOR', 'TPS-B', 1]]);
  assert.deepEqual(r.suppliersReached.map((s) => s.supplierId), ['TPS-A', 'TPS-B'], 'retired subprocessor declarations are not followed');
  assert.deepEqual(r.unresolvedDeclaredSubprocessors, ['X3']);
  assert.equal(r.completeness, 'COMPLETE_FOR_RECORDED_DATA');
  assert.match(r.statement, /No outage, failure or service change is predicted/);
  // Depth bound: chain E→D→C'→B'→A (4 levels) with maxDepth 3 → INCOMPLETE.
  const chain = ['P1', 'P2', 'P3', 'P4'].map((s, i, arr) => ({ subprocessorId: `Y${i}`, supplierId: s, subprocessorSupplierId: i === 0 ? 'TPS-A' : arr[i - 1], status: 'ACTIVE', role: 'MODEL_PROVIDER' }));
  const deep = supplierImpact({ supplierId: 'TPS-A', ...w, subprocessors: chain });
  assert.equal(deep.completeness, 'INCOMPLETE'); assert.equal(Math.max(...deep.suppliersReached.map((s) => s.depth)), 3);
});

test('CSV export: BOM, CRLF, quoted cells, formula injection neutralised, verification text and limitations rows', () => {
  const csv = tprCsv({ exportedAt: '2026-12-06T00:00:00.000Z', scope: 'GLOBAL', rows: [{ record_type: 'SUPPLIER', id: 'TPS-1', name: '=HYPERLINK("http://x")', detail: '+cmd|calc', verification: 'Supplier evidence not verified' }, { record_type: 'SUPPLIER', id: 'TPS-2', name: '@SUM(A1)', detail: '-2+3' }], limitations: ['Limitation one.'] });
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.endsWith('\r\n'));
  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines[0], CSV_COLUMNS.map((c) => `"${c}"`).join(','));
  assert.equal(lines.length, 1 + 1 + 2 + 1);
  for (const bad of ['"=HYPERLINK', '"+cmd', '"@SUM', '"-2+3']) assert.ok(!csv.includes(bad), `${bad} must be neutralised`);
  assert.match(lines[1], /Supplier evidence not verified/);
  assert.match(lines.at(-1) ?? '', /LIMITATION/);
});
