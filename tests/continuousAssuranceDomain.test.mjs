import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import {
  evaluateAssurance, evaluationHealth, assuranceMetrics, domainCoverage, compareSnapshots, safeCsvCell, assuranceCsv, metric, dueState, identify, CHANGE_EXPLANATIONS,
} from '../server/domain/continuousAssurance.mjs';
import {
  CHECKS, CHECK_IDS, DOMAINS, SOURCE_AREA_KEYS, CHANGE_TYPES, OBSERVATION_CATEGORIES, CA_BOUNDARY, NON_CERTIFICATION_STATEMENT, CA_ERROR_CATALOG,
  validateEvaluateRequest, validateExportQuery, validateCompareQuery, validatePage,
} from '../server/contracts/continuousAssuranceContract.mjs';

// QUICKWIN-26 pure-domain checks for unified continuous assurance:
//   - every check is versioned and explains its scope, logic, required sources and limitations;
//   - an unavailable source yields SOURCE_UNAVAILABLE for the checks that need it — never a healthy observation;
//   - recorded decisions/dispositions are copied, never re-decided; missing facts are NOT_DETERMINED;
//   - comparison never calls a disappeared condition remediated; a source outage is not an improvement;
//   - metrics are "n of d" with a population, an empty population is NOT_DETERMINED, no composite score;
//   - CSV cells are protected against formula injection.
// Synthetic facts only. Expected values are written out independently of the implementation.

const sha = (/** @type {string} */ t) => createHash('sha256').update(t).digest('hex');
const SID = 'AIS-0000000000A1';
const allAreas = (over = {}) => ({ ...Object.fromEntries(SOURCE_AREA_KEYS.map((k) => [k, { state: 'AVAILABLE', recordsRead: 1 }])), ...over });
const system = (over = {}) => ({ systemId: SID, name: 'Synthetic Claims Triage', owner: 'Synthetic Owner A', lifecycleStage: 'PRODUCTION', systemType: 'CLASSICAL_ML', revision: 2, token: 'r2', registeredAt: '2026-11-01T00:00:00.000Z', ...over });
/** @param {Record<string, any>} [sys] @param {Record<string, any>} [o] */
const facts = (sys = {}, o = {}) => ({
  scope: { kind: 'ENTERPRISE', systemId: null }, areas: allAreas(o.areas), asOf: '2026-12-07', truncated: o.truncated ?? [], systemsInScope: 1, operatingModelConfigured: o.operatingModelConfigured ?? false,
  enterprise: o.enterprise ?? { escalations: [], actions: [] }, monitoringRun: null,
  systems: [{ system: system(o.system), alerts: [], ...sys }],
});
const byCheck = (/** @type {any} */ r, /** @type {string} */ id) => r.observations.filter((/** @type {any} */ x) => x.checkId === id);
const one = (/** @type {any} */ r, /** @type {string} */ id) => { const l = byCheck(r, id); assert.equal(l.length, 1, `${id}: ${JSON.stringify(l.map((/** @type {any} */ x) => x.condition))}`); return l[0]; };

test('the check catalog is versioned and every check explains itself; domains A–K are all covered', () => {
  assert.equal(CHECKS.length, 19);
  assert.deepEqual([...new Set(CHECKS.map((c) => c.domain))].sort(), Object.keys(DOMAINS).sort());
  assert.deepEqual(Object.keys(DOMAINS), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']);
  assert.equal(new Set(CHECK_IDS).size, CHECK_IDS.length, 'check ids are unique');
  for (const c of CHECKS) {
    assert.match(c.checkId, /^CA-[A-K]-\d{2}$/);
    assert.equal(c.version, 1);
    for (const k of ['title', 'scope', 'reference', 'description', 'applicability', 'evaluationLogic', 'nonCertification']) assert.ok(String(/** @type {any} */ (c)[k]).length > 5, `${c.checkId}.${k}`);
    assert.ok(c.requiredSources.length >= 1 && c.requiredSources.every((a) => SOURCE_AREA_KEYS.includes(a)), c.checkId);
    assert.ok(c.limitations.length >= 1, c.checkId);
    assert.ok(Object.isFrozen(c));
  }
  assert.ok(Object.values(CA_ERROR_CATALOG).every((e) => e.code.startsWith('CONTINUOUS_ASSURANCE_')));
});

test('the boundary never certifies, scores, authorizes or changes a source record', () => {
  const text = JSON.stringify(CA_BOUNDARY);
  assert.doesNotMatch(text, /"(CERTIFIED|COMPLIANT|APPROVED|GRANTED|AUTHORIZED)"/);
  assert.match(NON_CERTIFICATION_STATEMENT, /not/i);
  assert.doesNotMatch(JSON.stringify(CHECKS), /\b(compliant|certified|remediated)\b/i, 'no check claims compliance, certification or remediation');
});

test('a fully documented synthetic system: recorded facts are copied, never re-decided', () => {
  const r = evaluateAssurance(facts({ risk: { latest: { eventId: 'evt-1', decision: 'HOLD', policyVersion: 'p1', recordedAt: '2026-11-02T00:00:00.000Z', systemRevision: 2 } } }), sha);
  assert.equal(r.health, 'COMPLETE');
  const a = one(r, 'CA-A-01'); assert.equal(a.category, 'DOCUMENTED'); assert.match(a.rationale, /declared, unverified/);
  const b = one(r, 'CA-B-01'); assert.equal(b.category, 'DOCUMENTED'); assert.match(b.rationale, /decision HOLD/); assert.match(b.rationale, /not re-decided/);
  assert.equal(one(r, 'CA-B-02').condition, 'ASSESSED_REVISION_CURRENT');
  assert.equal(one(r, 'CA-C-01').category, 'GAP_RECORDED', 'assessed but no control mappings recorded');
  assert.equal(one(r, 'CA-K-01').condition, 'OPERATING_MODEL_NOT_CONFIGURED');
  for (const o of r.observations) {
    assert.ok(OBSERVATION_CATEGORIES.includes(o.category));
    assert.match(o.identityKey, /^[0-9a-f]{64}$/); assert.match(o.fingerprint, /^[0-9a-f]{64}$/);
    assert.ok(o.sources.length >= 1, `${o.checkId} cites its sources`);
  }
});

test('missing facts are gaps or NOT_DETERMINED, never documented', () => {
  const r = evaluateAssurance(facts({}, { system: { owner: '  ' } }), sha);
  assert.equal(one(r, 'CA-A-01').category, 'GAP_RECORDED');
  assert.equal(one(r, 'CA-B-01').category, 'GAP_RECORDED');
  assert.equal(one(r, 'CA-B-02').category, 'NOT_DETERMINED');
  assert.equal(one(r, 'CA-C-01').category, 'NOT_DETERMINED');
  assert.equal(one(r, 'CA-H-01').condition, 'NO_DEPENDENCIES_DECLARED');
  assert.match(one(r, 'CA-H-01').rationale, /not confirmation/);
  assert.equal(one(r, 'CA-I-01').category, 'NOT_DETERMINED');
  assert.match(one(r, 'CA-I-01').rationale, /does not determine legal applicability/);
  assert.equal(one(r, 'CA-J-01').category, 'NOT_DETERMINED');
  assert.ok(!r.observations.some((/** @type {any} */ o) => o.checkId === 'CA-A-01' && o.category === 'DOCUMENTED'));
});

test('a changed system record after assessment is REVIEW_REQUIRED (materiality is not decided)', () => {
  const r = evaluateAssurance(facts({ risk: { latest: { eventId: 'evt-1', decision: 'ALLOW', policyVersion: 'p1', recordedAt: '2026-11-02T00:00:00.000Z', systemRevision: 1 } } }), sha);
  const o = one(r, 'CA-B-02');
  assert.equal(o.category, 'REVIEW_REQUIRED'); assert.equal(o.condition, 'SYSTEM_CHANGED_AFTER_ASSESSMENT'); assert.match(o.rationale, /materiality is not determined/);
});

test('an unavailable source yields SOURCE_UNAVAILABLE for dependent checks; the evaluation is PARTIAL, never COMPLETE', () => {
  const r = evaluateAssurance(facts({}, { areas: { RISK_HISTORY: { state: 'UNAVAILABLE' }, INCIDENTS: { state: 'FAILED' } } }), sha);
  assert.equal(r.health, 'PARTIAL');
  for (const id of ['CA-B-01', 'CA-B-02', 'CA-J-01', 'CA-J-02']) {
    const o = one(r, id);
    assert.equal(o.category, 'SOURCE_UNAVAILABLE'); assert.equal(o.health, 'SOURCE_UNAVAILABLE'); assert.match(o.rationale, /not a healthy result/);
    assert.equal(o.sources[0].availability, 'UNAVAILABLE');
  }
  assert.equal(one(r, 'CA-A-01').category, 'DOCUMENTED', 'checks that do not need the failed source still run');
  assert.equal(r.limitations.length, 2);
  assert.equal(evaluationHealth(allAreas({ REGISTRY: { state: 'FAILED' } }), []), 'FAILED', 'without the registry nothing can be evaluated');
  assert.equal(evaluationHealth(allAreas(), ['systems capped at 100']), 'PARTIAL', 'a truncated read is never COMPLETE');
  assert.equal(evaluationHealth(allAreas(), []), 'COMPLETE');
});

test('incident, action, escalation and supplier states are copied; a missing date is not scheduled, never overdue', () => {
  assert.equal(dueState(null, '2026-12-07'), 'NOT_SCHEDULED');
  assert.equal(dueState('2026-12-06', '2026-12-07'), 'PAST_DUE');
  assert.equal(dueState('2026-12-07', '2026-12-07'), 'WITHIN_DUE');
  const r = evaluateAssurance(facts({
    incidents: [{ incidentId: 'INC-1', title: 'Synthetic incident', status: 'INVESTIGATING', severity: 'HIGH', assignedOwner: null, token: 'r1', createdAt: '2026-12-01T00:00:00Z' },
      { incidentId: 'INC-2', title: '=HYPERLINK("x")', status: 'CLOSED', severity: 'LOW', assignedOwner: 'A', token: 'r3', createdAt: '2026-12-01T00:00:00Z' }],
    incidentActions: [{ actionId: 'ACT-1', incidentId: 'INC-1', actionType: 'CORRECTIVE', status: 'IN_PROGRESS', targetDate: null, owner: 'Synthetic', token: 'r1', incidentToken: 'r1', incidentStatus: 'INVESTIGATING', updatedAt: 'x' }],
    dependencies: [{ dependencyId: 'DEP-1', supplierId: 'SUP-1', materiality: 'HIGH', token: 'r1', updatedAt: 'x', assessment: { assessmentId: 'TPA-1', disposition: 'FOLLOW_UP_REQUIRED', assessmentDate: '2026-11-01', token: 'r1', recordedAt: 'x', contentSha256: 'a'.repeat(64) } }],
    escalations: [{ escalationId: 'GES-1', status: 'OPEN', concernType: 'OTHER', priority: 'HIGH', targetReviewDate: '2026-12-01', declaredOwner: 'Synthetic', token: 'r1', updatedAt: 'x' }],
  }), sha);
  const inc = byCheck(r, 'CA-J-01');
  assert.deepEqual(inc.map((/** @type {any} */ x) => [x.subjectId, x.category, x.condition]), [['INC-1', 'OPEN_CONCERN', 'OPEN_INVESTIGATING'], ['INC-2', 'DOCUMENTED', 'CLOSED_RECORDED']]);
  assert.match(inc[1].rationale, /declared, not validated/);
  assert.equal(one(r, 'CA-J-02').condition, 'OPEN_NOT_SCHEDULED');
  assert.equal(one(r, 'CA-H-01').category, 'OPEN_CONCERN');
  assert.equal(one(r, 'CA-H-01').sources[1].digestKind, 'RECORDED_SHA256_NOT_RECHECKED');
  assert.equal(one(r, 'CA-K-02').condition, 'OPEN_PAST_DUE');
});

test('identity is stable across evaluations while the fingerprint follows the condition and pinned sources', () => {
  const base = { checkId: 'CA-A-01', checkVersion: 1, systemId: SID, subjectType: 'AI_SYSTEM', subjectId: SID, category: 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: 'OWNER_RECORDED', health: 'EVALUATED',
    sources: [{ sourceType: 'AI_SYSTEM', sourceId: SID, revisionToken: 'r1', recordedState: 'PRODUCTION', digest: null, availability: 'AVAILABLE' }] };
  const a = identify(sha, base);
  const b = identify(sha, { ...base, sources: [{ ...base.sources[0], revisionToken: 'r2' }] });
  const c = identify(sha, { ...base, category: 'GAP_RECORDED' });
  assert.equal(a.identityKey, b.identityKey); assert.equal(a.identityKey, c.identityKey);
  assert.notEqual(a.fingerprint, b.fingerprint); assert.notEqual(a.fingerprint, c.fingerprint);
  const r1 = evaluateAssurance(facts(), sha), r2 = evaluateAssurance(facts(), sha);
  assert.deepEqual(r1, r2, 'evaluation is deterministic');
});

test('metrics are "n of d" with a population; an empty population or unavailable source is NOT_DETERMINED; no score', () => {
  assert.deepEqual(metric(2, 3, 'p'), { count: 2, denominator: 3, population: 'p', value: '2 of 3' });
  assert.equal(metric(0, 0, 'p').value, 'NOT_DETERMINED');
  assert.equal(metric(1, 2, 'p', 'down').value, 'NOT_DETERMINED');
  const r = evaluateAssurance(facts({}, { areas: { RISK_HISTORY: { state: 'UNAVAILABLE' } } }), sha);
  const m = assuranceMetrics({ systemsInScope: 1, systemsEvaluated: 1, areas: allAreas({ RISK_HISTORY: { state: 'UNAVAILABLE' } }) }, r.observations);
  assert.equal(m.systemsWithOwner.value, '1 of 1');
  assert.equal(m.systemsWithRiskAssessment.value, 'NOT_DETERMINED');
  assert.equal(m.sourcesUnavailable.value, `1 of ${SOURCE_AREA_KEYS.length}`);
  for (const [k, v] of Object.entries(m)) { assert.ok(v.population.length > 5, k); assert.ok(v.value === 'NOT_DETERMINED' || /^\d+ of \d+$/.test(v.value), k); }
  assert.ok(!JSON.stringify(m).match(/score|percent|%/i));
  const cov = domainCoverage(r.observations);
  assert.deepEqual(cov.map((c) => c.domain), Object.keys(DOMAINS));
});

/** @param {any[]} obs @param {Record<string, any>} [areas] */
const snap = (obs, areas = allAreas()) => ({ evaluation: { areas }, observations: obs });
const obs = (/** @type {Record<string, any>} */ o) => ({ checkId: 'CA-J-01', domain: 'J', systemId: SID, subjectType: 'INCIDENT', subjectId: 'INC-1', category: 'OPEN_CONCERN', applicability: 'APPLICABLE_RECORDED',
  condition: 'OPEN_TRIAGE', health: 'EVALUATED', fingerprint: 'f', identityKey: `k-${o.subjectId ?? 'INC-1'}-${o.checkId ?? 'CA-J-01'}`, sources: [{ sourceType: 'INCIDENT', sourceId: 'INC-1', revisionToken: 'r1', recordedState: 'TRIAGE', digest: null }], ...o });

test('comparison: a disappeared issue is "no longer observed", never remediated; an outage is not an improvement', () => {
  const issue = obs({});
  const c1 = compareSnapshots(snap([issue]), snap([]));
  assert.equal(c1.changes[0].primary, 'CONDITION_NO_LONGER_OBSERVED');
  assert.match(c1.changes[0].explanation, /^Condition no longer observed in this evaluation\. This is not a determination that the matter was remediated/);
  assert.doesNotMatch(JSON.stringify(c1), /"remediated"|RESOLVED|FIXED/);
  const down = obs({ subjectType: 'SOURCE_AREA', subjectId: 'INCIDENTS', category: 'SOURCE_UNAVAILABLE', condition: 'SOURCE_UNAVAILABLE', health: 'SOURCE_UNAVAILABLE', identityKey: 'k-down', sources: [] });
  const c2 = compareSnapshots(snap([issue]), snap([down], allAreas({ INCIDENTS: { state: 'FAILED' } })));
  assert.equal(c2.comparability, 'LIMITED_SOURCE_UNAVAILABLE');
  assert.deepEqual(c2.changes.map((x) => x.primary).sort(), ['SOURCE_BECAME_UNAVAILABLE', 'SOURCE_BECAME_UNAVAILABLE']);
  assert.equal(c2.byPrimary.CONDITION_NO_LONGER_OBSERVED, 0, 'an outage never hides an issue as no longer observed');
  const c3 = compareSnapshots(snap([down], allAreas({ INCIDENTS: { state: 'FAILED' } })), snap([issue]));
  assert.ok(c3.changes.every((x) => x.changeTypes.includes('SOURCE_AVAILABILITY_RESTORED')));
});

test('comparison: still present, newly observed, state, applicability and revision changes; unchanged', () => {
  const a = obs({}), stillRev = obs({ sources: [{ sourceType: 'INCIDENT', sourceId: 'INC-1', revisionToken: 'r2', recordedState: 'TRIAGE', digest: null }] });
  const c1 = compareSnapshots(snap([a]), snap([stillRev]));
  assert.deepEqual(c1.changes[0].changeTypes, ['ISSUE_STILL_PRESENT', 'EVIDENCE_REVISION_CHANGED']);
  assert.equal(c1.changes[0].sourceChanges[0].change, 'REVISION_CHANGED');
  const doc = obs({ category: 'DOCUMENTED', condition: 'CLOSED_RECORDED' });
  const c2 = compareSnapshots(snap([doc]), snap([a]));
  assert.equal(c2.changes[0].primary, 'NEWLY_OBSERVED_ISSUE'); assert.ok(c2.changes[0].changeTypes.includes('OBSERVATION_STATE_CHANGED'));
  const c3 = compareSnapshots(snap([a]), snap([obs({ applicability: 'APPLICABILITY_NOT_DETERMINED' })]));
  assert.ok(c3.changes[0].changeTypes.includes('APPLICABILITY_CHANGED'));
  const c4 = compareSnapshots(snap([doc]), snap([doc]));
  assert.equal(c4.changes[0].primary, 'UNCHANGED'); assert.equal(c4.comparability, 'DIRECTLY_COMPARABLE');
  const c5 = compareSnapshots(snap([]), snap([doc]));
  assert.equal(c5.changes[0].primary, 'NEW_OBSERVATION');
  assert.deepEqual(Object.keys(c5.summary).sort(), [...CHANGE_TYPES].sort());
  assert.deepEqual(Object.keys(CHANGE_EXPLANATIONS).sort(), [...CHANGE_TYPES].sort());
});

test('CSV: formula injection (incl. leading whitespace and control characters) is neutralised; BOM, CRLF and statement rows', () => {
  for (const v of ['=1+1', '+SUM(A1)', '-2', '@cmd', ' =HYPERLINK("http://x")', '\t=1', '\r=1', '\n=1', '\tx']) assert.ok(safeCsvCell(v).startsWith(`"'`), JSON.stringify(v));
  assert.equal(safeCsvCell('plain "q"'), '"plain ""q"""');
  assert.equal(safeCsvCell(null), '""');
  assert.equal(safeCsvCell(3), '"3"');
  const csv = assuranceCsv({ title: 't', generatedAt: 'g', evaluationIds: ['CAE-1'], limitations: ['L1'] }, ['a', 'b'], [{ a: '=evil()', b: 'ok' }]);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(csv.slice(1)), 'every line ends CRLF');
  assert.match(csv, /"# statement"/); assert.match(csv, /"# limitation","L1"/); assert.match(csv, /"'=evil\(\)","ok"/);
});

test('request contract: verdicts, scores, server state, source changes, actors and URLs are refused', () => {
  const okBody = { scope: { kind: 'ENTERPRISE' }, declaredEvaluator: 'Synthetic Analyst', expectedLatestEvaluationId: null, submissionKey: '0b9f2a62-3c51-4f0e-9a8e-1c2d3e4f5a6b' };
  assert.equal(validateEvaluateRequest(okBody).ok, true);
  assert.equal(validateEvaluateRequest({ ...okBody, scope: { kind: 'AI_SYSTEM', systemId: SID } }).ok, true);
  const bad = (/** @type {any} */ b) => { const r = validateEvaluateRequest(b); assert.equal(r.ok, false, JSON.stringify(b)); return /** @type {any} */ (r).error.code; };
  assert.equal(bad({ ...okBody, health: 'COMPLETE' }), CA_ERROR_CATALOG.STATE_NOT_ACCEPTED.code);
  assert.equal(bad({ ...okBody, verifiedActor: 'x' }), CA_ERROR_CATALOG.ACTOR_NOT_ACCEPTED.code);
  assert.equal(bad({ ...okBody, url: 'http://x' }), CA_ERROR_CATALOG.FETCH_NOT_SUPPORTED.code);
  assert.equal(bad({ ...okBody, clearAlerts: true }), CA_ERROR_CATALOG.SOURCE_CHANGE_NOT_ACCEPTED.code);
  for (const k of ['compliant', 'score', 'certified']) assert.equal(bad({ ...okBody, [k]: true }), CA_ERROR_CATALOG.DETERMINATION_NOT_ACCEPTED.code, k);
  bad({ ...okBody, expectedLatestEvaluationId: undefined });
  bad({ ...okBody, submissionKey: 'not-a-uuid' });
  bad({ ...okBody, scope: { kind: 'AI_SYSTEM', systemId: 'AIS-1' } });
  bad({ ...okBody, declaredEvaluator: 'x' });
  bad({ ...okBody, unknownKey: 1 });
  bad(null); bad([]);
  assert.equal(validateExportQuery(new URLSearchParams('format=csv&kind=snapshot')).ok, false, 'snapshot export is JSON only');
  assert.equal(validateExportQuery(new URLSearchParams(`format=json&kind=summary&systemId=${SID}`)).ok, false);
  assert.equal(validateExportQuery(new URLSearchParams('format=csv&kind=observations')).ok, true);
  assert.equal(validateExportQuery(new URLSearchParams('format=xml&kind=observations')).ok, false);
  assert.equal(validateCompareQuery(new URLSearchParams('base=CAE-0000000000000001')).ok, false);
  assert.equal(validatePage(new URLSearchParams('limit=500'), []).ok, false);
  assert.equal(validatePage(new URLSearchParams('category=COMPLIANT'), ['category']).ok, false);
});

test('the domain core imports no cloud SDK, network or file-system module', () => {
  for (const f of ['server/domain/continuousAssurance.mjs', 'server/contracts/continuousAssuranceContract.mjs']) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /aws-sdk|@aws-sdk|snowflake|node:(fs|http|https|net|child_process)|fetch\(/, f);
  }
});
