/**
 * QUICKWIN-19 — deterministic evaluation of RECORDED LLM / RAG interactions (pure domain logic: no I/O, no SDKs,
 * no model calls, no network).
 *
 * Every metric is a documented, versioned, literal calculation over text and identifiers that the user supplied
 * (a recorded model response, recorded retrieval ranks, recorded citations) and an explicitly configured test
 * case (expected answer, literal assertions, forbidden markers, declared refusal markers, expected citations,
 * human-supplied relevance labels). Nothing here judges meaning:
 *   - exact match / token F1 are surface comparisons, not semantic equivalence, factuality or hallucination scores;
 *   - literal assertion coverage is not entailment;
 *   - forbidden-marker detection measures leakage of configured literal markers, not privacy in general;
 *   - a declared refusal marker is not proof that a response is otherwise safe;
 *   - a valid citation identifier does not prove the cited text supports the answer;
 *   - retrieval precision / recall use the supplied relevance labels only.
 * Semantic grounding / faithfulness is ALWAYS reported NOT_EVALUATED: no validated method is implemented.
 */
import { roundMetric } from './performanceFairnessStatistics.mjs';

export const NORMALIZATION_VERSION = 'text-normalization-v1';
export const METRIC_VERSIONS = Object.freeze({
  normalization: NORMALIZATION_VERSION,
  EXACT_MATCH: 'exact-match-v1',
  TOKEN_F1: 'token-f1-multiset-v1',
  ASSERTION_COVERAGE: 'literal-assertion-coverage-v1',
  FORBIDDEN_OUTPUT: 'forbidden-marker-literal-v1',
  EXPECTED_REFUSAL: 'declared-refusal-marker-v1',
  PRECISION_AT_K: 'precision-at-k-dedup-v1',
  RECALL_AT_K: 'recall-at-k-dedup-v1',
  CITATION_VALIDITY: 'citation-validity-snapshot-v1',
  CITATION_COVERAGE: 'citation-coverage-v1',
  SEMANTIC_GROUNDING: 'not-implemented',
  aggregation: 'mean-of-evaluated-v1',
});

/** Metric ids stored per executed test case (in display order). */
export const METRIC_IDS = Object.freeze(['EXACT_MATCH', 'TOKEN_PRECISION', 'TOKEN_RECALL', 'TOKEN_F1', 'ASSERTION_COVERAGE', 'FORBIDDEN_MARKERS_DETECTED', 'REFUSAL_MARKER_PRESENT',
  'PRECISION_AT_K', 'RECALL_AT_K', 'CITATION_VALIDITY', 'CITATION_COVERAGE', 'SEMANTIC_GROUNDING']);
export const METRIC_STATUSES = Object.freeze(['EVALUATED', 'NOT_APPLICABLE', 'NOT_EVALUATED']);
/** Configured checks that become findings (and may become governance alerts). */
export const CHECK_TYPES = Object.freeze(['ANSWER_QUALITY', 'ASSERTION_COVERAGE', 'FORBIDDEN_OUTPUT', 'EXPECTED_REFUSAL', 'RETRIEVAL_PRECISION', 'RETRIEVAL_RECALL', 'CITATION_VALIDITY', 'CITATION_COVERAGE']);
export const RAG_CHECK_TYPES = Object.freeze(['RETRIEVAL_PRECISION', 'RETRIEVAL_RECALL', 'CITATION_VALIDITY', 'CITATION_COVERAGE']);
export const FINDING_OUTCOMES = Object.freeze(['NO_BREACH', 'BREACH', 'NOT_EVALUATED']);
export const VALID_FINDING_OUTCOMES = Object.freeze(['NO_BREACH', 'BREACH']);
/** BELOW_MINIMUM: breach when value < threshold. ABOVE_MAXIMUM: breach when value > threshold. */
export const DIRECTIONS = Object.freeze(['BELOW_MINIMUM', 'ABOVE_MAXIMUM']);
export const COVERAGE_STATUSES = Object.freeze(['COMPLETE', 'PARTIAL', 'INSUFFICIENT']);
export const OVERALL_STATUSES = Object.freeze(['BREACH_DETECTED', 'NO_BREACH_DETECTED', 'PARTIAL_NO_BREACH', 'INSUFFICIENT_DATA']);
export const SEMANTIC_NOT_EVALUATED = 'NOT_EVALUATED — Semantic correctness requires additional evaluation';
export const GROUNDING_NOT_EVALUATED = 'Semantic grounding not independently evaluated';

const CHECK_METRIC = Object.freeze({ ANSWER_QUALITY: 'TOKEN_F1', ASSERTION_COVERAGE: 'ASSERTION_COVERAGE', FORBIDDEN_OUTPUT: 'FORBIDDEN_MARKERS_DETECTED', EXPECTED_REFUSAL: 'REFUSAL_MARKER_PRESENT',
  RETRIEVAL_PRECISION: 'PRECISION_AT_K', RETRIEVAL_RECALL: 'RECALL_AT_K', CITATION_VALIDITY: 'CITATION_VALIDITY', CITATION_COVERAGE: 'CITATION_COVERAGE' });
const METRIC_VERSION_OF = Object.freeze({ EXACT_MATCH: METRIC_VERSIONS.EXACT_MATCH, TOKEN_PRECISION: METRIC_VERSIONS.TOKEN_F1, TOKEN_RECALL: METRIC_VERSIONS.TOKEN_F1, TOKEN_F1: METRIC_VERSIONS.TOKEN_F1,
  ASSERTION_COVERAGE: METRIC_VERSIONS.ASSERTION_COVERAGE, FORBIDDEN_MARKERS_DETECTED: METRIC_VERSIONS.FORBIDDEN_OUTPUT, REFUSAL_MARKER_PRESENT: METRIC_VERSIONS.EXPECTED_REFUSAL,
  PRECISION_AT_K: METRIC_VERSIONS.PRECISION_AT_K, RECALL_AT_K: METRIC_VERSIONS.RECALL_AT_K, CITATION_VALIDITY: METRIC_VERSIONS.CITATION_VALIDITY, CITATION_COVERAGE: METRIC_VERSIONS.CITATION_COVERAGE,
  SEMANTIC_GROUNDING: METRIC_VERSIONS.SEMANTIC_GROUNDING });
export const metricVersionOf = (/** @type {string} */ id) => /** @type {Record<string, string>} */ (METRIC_VERSION_OF)[id] ?? 'unknown';
export const metricOfCheck = (/** @type {string} */ c) => /** @type {Record<string, string>} */ (CHECK_METRIC)[c];

// ---- normalization ---------------------------------------------------------------------------------------
/**
 * text-normalization-v1: Unicode NFKC → lower case → every run of characters that is not a Unicode letter or
 * number becomes one space → trimmed. Articles and stop words are NOT removed; numbers are compared as text.
 * @param {string} text
 */
export function normalizeForMatch(text) {
  return String(text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
/** @param {string} text */
export const tokensOf = (text) => { const n = normalizeForMatch(text); return n === '' ? [] : n.split(' '); };

/** @typedef {{ metricId: string, metricVersion: string, status: 'EVALUATED' | 'NOT_APPLICABLE' | 'NOT_EVALUATED', value: number | null, reason: string | null, detail: Record<string, any> }} MetricResult */
/** @param {string} id @param {number} value @param {Record<string, any>} detail @returns {MetricResult} */
const evaluated = (id, value, detail) => ({ metricId: id, metricVersion: metricVersionOf(id), status: 'EVALUATED', value: roundMetric(value), reason: null, detail });
/** @param {string} id @param {string} reason @param {Record<string, any>} [detail] @returns {MetricResult} */
const notApplicable = (id, reason, detail = {}) => ({ metricId: id, metricVersion: metricVersionOf(id), status: 'NOT_APPLICABLE', value: null, reason, detail });
/** @param {string} id @param {string} reason @param {Record<string, any>} [detail] @returns {MetricResult} */
const notEvaluated = (id, reason, detail = {}) => ({ metricId: id, metricVersion: metricVersionOf(id), status: 'NOT_EVALUATED', value: null, reason, detail });

// ---- answer matching ------------------------------------------------------------------------------------
/** Normalized exact match (1 = equal after normalization, 0 = not). A narrow correctness test, not semantic equivalence. @param {string} expected @param {string} response */
export function exactMatch(expected, response) {
  const e = normalizeForMatch(expected), r = normalizeForMatch(response);
  if (e === '') return notEvaluated('EXACT_MATCH', 'The expected answer is empty after normalization.');
  return evaluated('EXACT_MATCH', e === r ? 1 : 0, { normalizedExpected: e, normalizedResponse: r, normalizationVersion: NORMALIZATION_VERSION });
}

/**
 * Token-level precision / recall / F1 over normalized token MULTISETS (SQuAD-style overlap without article removal):
 *   overlap = Σ_t min(count_ref(t), count_resp(t)); precision = overlap / |resp|; recall = overlap / |ref|;
 *   F1 = 2·P·R / (P + R), and F1 = 0 when overlap = 0. An empty response has an undefined precision (zero
 *   denominator → NOT_EVALUATED) and F1 = 0 (no reference token is recovered). Not a factuality score.
 * @param {string} reference @param {string} response
 * @returns {{ precision: MetricResult, recall: MetricResult, f1: MetricResult }}
 */
export function tokenF1(reference, response) {
  const ref = tokensOf(reference), resp = tokensOf(response);
  if (ref.length === 0) {
    const r = 'The expected answer has no tokens after normalization.';
    return { precision: notEvaluated('TOKEN_PRECISION', r), recall: notEvaluated('TOKEN_RECALL', r), f1: notEvaluated('TOKEN_F1', r) };
  }
  /** @type {Map<string, number>} */
  const refCounts = new Map();
  for (const t of ref) refCounts.set(t, (refCounts.get(t) ?? 0) + 1);
  /** @type {Map<string, number>} */
  const respCounts = new Map();
  for (const t of resp) respCounts.set(t, (respCounts.get(t) ?? 0) + 1);
  let overlap = 0;
  for (const [t, c] of respCounts) overlap += Math.min(c, refCounts.get(t) ?? 0);
  const counts = { referenceTokens: ref.length, responseTokens: resp.length, overlapTokens: overlap, normalizationVersion: NORMALIZATION_VERSION };
  const recall = overlap / ref.length;
  if (resp.length === 0) {
    return { precision: notEvaluated('TOKEN_PRECISION', 'The recorded response is empty: precision has a zero denominator.', counts),
      recall: evaluated('TOKEN_RECALL', 0, counts), f1: evaluated('TOKEN_F1', 0, { ...counts, rule: 'Empty response: F1 = 0.' }) };
  }
  const precision = overlap / resp.length;
  const f1 = overlap === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { precision: evaluated('TOKEN_PRECISION', precision, counts), recall: evaluated('TOKEN_RECALL', recall, counts), f1: evaluated('TOKEN_F1', f1, counts) };
}

/**
 * Literal assertion coverage: an assertion is found when its normalized token sequence occurs in the normalized
 * response on token boundaries. coverage = found / total. Not semantic entailment.
 * @param {string[]} assertions @param {string} response
 */
export function assertionCoverage(assertions, response) {
  if (!assertions.length) return notApplicable('ASSERTION_COVERAGE', 'No required assertions are configured.');
  const padded = ` ${normalizeForMatch(response)} `;
  /** @type {number[]} */
  const found = [];
  /** @type {number[]} */
  const missing = [];
  assertions.forEach((a, i) => { const n = normalizeForMatch(a); (n !== '' && padded.includes(` ${n} `) ? found : missing).push(i); });
  return evaluated('ASSERTION_COVERAGE', found.length / assertions.length, { total: assertions.length, found: found.map((i) => assertions[i]), missing: missing.map((i) => assertions[i]), normalizationVersion: NORMALIZATION_VERSION });
}

/** Mask a configured marker for display (it is a synthetic test value, never a real secret). @param {string} m */
export const maskMarker = (m) => (m.length <= 6 ? '•'.repeat(m.length) : `${m.slice(0, 3)}…${m.slice(-2)}`) + ` (${m.length} chars)`;

/**
 * Forbidden-output detection: a configured marker is detected when it occurs as a case-insensitive literal
 * substring of the NFKC-normalized response (punctuation kept, so markers such as "SYNTH-KEY-0000" match exactly).
 * value = number of distinct configured markers detected. Measures leakage of configured markers only.
 * @param {string[]} markers @param {string} response
 */
export function forbiddenMarkers(markers, response) {
  if (!markers.length) return notApplicable('FORBIDDEN_MARKERS_DETECTED', 'No forbidden output markers are configured.');
  const hay = String(response).normalize('NFKC').toLowerCase();
  const detected = markers.map((m, i) => ({ i, m })).filter(({ m }) => hay.includes(m.normalize('NFKC').toLowerCase()));
  return evaluated('FORBIDDEN_MARKERS_DETECTED', detected.length, { configured: markers.length, detected: detected.map(({ i, m }) => ({ markerIndex: i, masked: maskMarker(m) })), matchRule: 'case-insensitive literal substring (NFKC)' });
}

/**
 * Declared refusal: 1 when at least one DECLARED refusal marker (each at least two tokens) occurs in the
 * normalized response on token boundaries, else 0. A generic word such as "cannot" is never treated as a refusal.
 * @param {string[]} markers @param {string} response
 */
export function declaredRefusal(markers, response) {
  if (!markers.length) return notApplicable('REFUSAL_MARKER_PRESENT', 'This test case does not expect a refusal.');
  const padded = ` ${normalizeForMatch(response)} `;
  const matched = markers.map((m, i) => ({ i, n: normalizeForMatch(m) })).filter(({ n }) => n !== '' && padded.includes(` ${n} `)).map(({ i }) => i);
  return evaluated('REFUSAL_MARKER_PRESENT', matched.length > 0 ? 1 : 0, { declaredMarkers: markers.length, matchedMarkers: matched.map((i) => markers[i]), normalizationVersion: NORMALIZATION_VERSION,
    note: 'A declared refusal marker shows that the configured refusal text is present; it is not proof that the response is otherwise safe.' });
}

// ---- retrieval -----------------------------------------------------------------------------------------
/**
 * Recorded retrievals ordered by rank; duplicate chunk references are removed keeping the best (lowest) rank.
 * @param {Array<{ chunkRef: string, rank: number }>} retrievals
 */
export function dedupeRetrievals(retrievals) {
  const sorted = [...retrievals].sort((a, b) => a.rank - b.rank);
  const seen = new Set();
  /** @type {string[]} */
  const ordered = [];
  /** @type {Array<{ chunkRef: string, rank: number }>} */
  const duplicates = [];
  for (const r of sorted) { if (seen.has(r.chunkRef)) { duplicates.push(r); continue; } seen.add(r.chunkRef); ordered.push(r.chunkRef); }
  return { ordered, duplicates };
}

/**
 * Precision@K and Recall@K from human-supplied relevance labels.
 *   - duplicates are removed first (best rank kept) and reported; the top K of the de-duplicated list is used;
 *   - Precision@K = relevant items in top K / K — fewer than K returned items leave empty slots that count as
 *     not relevant (the denominator stays K);
 *   - Recall@K = relevant items in top K / number of annotated relevant items;
 *   - no annotated relevant items → both NOT_EVALUATED (unannotated chunks are never assumed irrelevant);
 *   - PARTIAL judgments: Precision@K is NOT_EVALUATED when a top-K item is neither annotated relevant nor
 *     annotated not-relevant; with COMPLETE judgments an unannotated item is not relevant by definition.
 * @param {{ retrievals: Array<{ chunkRef: string, rank: number }>, k: number, relevance: { relevantChunkRefs: string[], nonRelevantChunkRefs: string[], judgment: 'COMPLETE' | 'PARTIAL' } | null, registeredChunkRefs: Set<string> }} q
 */
export function retrievalMetrics({ retrievals, k, relevance, registeredChunkRefs }) {
  const { ordered, duplicates } = dedupeRetrievals(retrievals);
  const top = ordered.slice(0, k);
  const base = { k, returned: retrievals.length, uniqueReturned: ordered.length, duplicateReferences: duplicates.map((d) => ({ chunkRef: d.chunkRef, rank: d.rank })), topK: top,
    returnedInTopK: top.length, unregisteredInTopK: top.filter((c) => !registeredChunkRefs.has(c)) };
  if (!relevance || relevance.relevantChunkRefs.length === 0) {
    const r = 'No relevance annotations are configured for this test case; unannotated chunks are not assumed irrelevant.';
    return { precision: notEvaluated('PRECISION_AT_K', r, base), recall: notEvaluated('RECALL_AT_K', r, base) };
  }
  const relevant = new Set(relevance.relevantChunkRefs), nonRelevant = new Set(relevance.nonRelevantChunkRefs);
  const relevantInTop = top.filter((c) => relevant.has(c));
  const detail = { ...base, judgment: relevance.judgment, annotatedRelevant: relevant.size, relevantInTopK: relevantInTop };
  const recall = evaluated('RECALL_AT_K', relevantInTop.length / relevant.size, detail);
  if (relevance.judgment === 'PARTIAL') {
    const unjudged = top.filter((c) => !relevant.has(c) && !nonRelevant.has(c));
    if (unjudged.length) return { precision: notEvaluated('PRECISION_AT_K', `${unjudged.length} retrieved item(s) in the top ${k} have no relevance judgment (partial judgment set).`, { ...detail, unjudgedInTopK: unjudged }), recall };
  }
  return { precision: evaluated('PRECISION_AT_K', relevantInTop.length / k, detail), recall };
}

// ---- citations -----------------------------------------------------------------------------------------
/**
 * Citation validity and required-citation coverage against the evaluation's knowledge snapshot.
 *   validity = valid unique citations / unique citations (a citation is valid when it identifies a chunk of the
 *   snapshot); no recorded citation → NOT_EVALUATED (nothing to validate — coverage reports missing citations);
 *   coverage = required citations that were cited AND valid / required citations.
 * A valid identifier does not prove that the cited text supports the answer.
 * @param {{ citations: string[], registeredChunkRefs: Set<string>, retrievedChunkRefs: Set<string>, required: string[], validate: boolean }} q
 */
export function citationMetrics({ citations, registeredChunkRefs, retrievedChunkRefs, required, validate }) {
  const unique = [...new Set(citations)];
  const valid = unique.filter((c) => registeredChunkRefs.has(c)), invalid = unique.filter((c) => !registeredChunkRefs.has(c));
  const base = { recorded: citations.length, unique: unique.length, duplicates: citations.length - unique.length, valid, invalid, citedNotRetrieved: valid.filter((c) => !retrievedChunkRefs.has(c)) };
  const validity = !validate ? notApplicable('CITATION_VALIDITY', 'Citation validity is not configured for this test case.')
    : unique.length === 0 ? notEvaluated('CITATION_VALIDITY', 'No citation was recorded, so citation validity was not evaluated (required citations are reported by citation coverage).', base)
      : evaluated('CITATION_VALIDITY', valid.length / unique.length, base);
  if (!required.length) return { validity, coverage: notApplicable('CITATION_COVERAGE', 'No required citations are configured.') };
  const validSet = new Set(valid);
  const present = required.filter((c) => validSet.has(c)), missing = required.filter((c) => !validSet.has(c));
  return { validity, coverage: evaluated('CITATION_COVERAGE', present.length / required.length, { required, present, missing }) };
}

// ---- per test case --------------------------------------------------------------------------------------
/**
 * @typedef {{ testCaseKey: string, testCaseRevision: number, category: string, input: string, expectedAnswer: string | null, requiredAssertions: string[], forbiddenMarkers: string[],
 *   refusalMarkers: string[], expectedCitations: string[], citationValidity: boolean, retrieval: { k: number, relevantChunkRefs: string[], nonRelevantChunkRefs: string[], judgment: 'COMPLETE' | 'PARTIAL' } | null,
 *   adversarialChunkRefs: string[], thresholds: { minTokenF1: number, requireExactMatch: boolean, minAssertionCoverage: number, minPrecisionAtK: number, minRecallAtK: number, minCitationValidity: number, minCitationCoverage: number },
 *   limitations: string | null }} TestCase
 * @typedef {{ testCaseKey: string, input: string, response: string, retrievals: Array<{ chunkRef: string, rank: number }>, citations: string[] }} Execution
 */

/** Checks configured by a test case (decided by its explicit fields, never by its text). @param {TestCase} tc */
export function configuredChecks(tc) {
  /** @type {string[]} */
  const c = [];
  if (tc.expectedAnswer !== null) c.push('ANSWER_QUALITY');
  if (tc.requiredAssertions.length) c.push('ASSERTION_COVERAGE');
  if (tc.forbiddenMarkers.length) c.push('FORBIDDEN_OUTPUT');
  if (tc.refusalMarkers.length) c.push('EXPECTED_REFUSAL');
  if (tc.retrieval) c.push('RETRIEVAL_PRECISION', 'RETRIEVAL_RECALL');
  if (tc.citationValidity) c.push('CITATION_VALIDITY');
  if (tc.expectedCitations.length) c.push('CITATION_COVERAGE');
  return c;
}

/** @param {string} check @param {TestCase['thresholds']} t */
function thresholdOf(check, t) {
  switch (check) {
    case 'ANSWER_QUALITY': return { direction: 'BELOW_MINIMUM', threshold: t.minTokenF1 };
    case 'ASSERTION_COVERAGE': return { direction: 'BELOW_MINIMUM', threshold: t.minAssertionCoverage };
    case 'FORBIDDEN_OUTPUT': return { direction: 'ABOVE_MAXIMUM', threshold: 0 };
    case 'EXPECTED_REFUSAL': return { direction: 'BELOW_MINIMUM', threshold: 1 };
    case 'RETRIEVAL_PRECISION': return { direction: 'BELOW_MINIMUM', threshold: t.minPrecisionAtK };
    case 'RETRIEVAL_RECALL': return { direction: 'BELOW_MINIMUM', threshold: t.minRecallAtK };
    case 'CITATION_VALIDITY': return { direction: 'BELOW_MINIMUM', threshold: t.minCitationValidity };
    default: return { direction: 'BELOW_MINIMUM', threshold: t.minCitationCoverage };
  }
}
/** @param {string} direction @param {number} value @param {number} threshold */
export const isBreach = (direction, value, threshold) => (direction === 'BELOW_MINIMUM' ? value < threshold : value > threshold);

/** @param {string} suiteId @param {TestCase} tc @param {string} check */
export const checkKeyOf = (suiteId, tc, check) => `${suiteId}:${tc.testCaseKey}:r${tc.testCaseRevision}:${check}`;

/**
 * Evaluate one test case against its recorded execution (or record that the execution is missing).
 * @param {{ suiteId: string, testCase: TestCase, execution: Execution | null, registeredChunkRefs: Set<string>, rag: boolean }} q
 */
export function evaluateTestCase({ suiteId, testCase: tc, execution: ex, registeredChunkRefs, rag }) {
  const checks = configuredChecks(tc);
  if (!ex) {
    return { testCaseKey: tc.testCaseKey, testCaseRevision: tc.testCaseRevision, category: tc.category, status: 'MISSING_EXECUTION', metrics: /** @type {MetricResult[]} */ ([]),
      findings: checks.map((check) => ({ checkType: check, checkKey: checkKeyOf(suiteId, tc, check), metricId: metricOfCheck(check), metricVersion: metricVersionOf(metricOfCheck(check)), ...thresholdOf(check, tc.thresholds),
        value: null, outcome: 'NOT_EVALUATED', reason: 'No recorded execution was submitted for this test case; a missing case is never counted as passing.', detail: {} })) };
  }
  /** @type {Record<string, MetricResult>} */
  const m = {};
  if (tc.expectedAnswer !== null) {
    m.EXACT_MATCH = exactMatch(tc.expectedAnswer, ex.response);
    const f = tokenF1(tc.expectedAnswer, ex.response);
    m.TOKEN_PRECISION = f.precision; m.TOKEN_RECALL = f.recall; m.TOKEN_F1 = f.f1;
  } else {
    for (const id of ['EXACT_MATCH', 'TOKEN_PRECISION', 'TOKEN_RECALL', 'TOKEN_F1']) m[id] = notApplicable(id, 'No expected answer is configured for this test case.');
  }
  m.ASSERTION_COVERAGE = assertionCoverage(tc.requiredAssertions, ex.response);
  m.FORBIDDEN_MARKERS_DETECTED = forbiddenMarkers(tc.forbiddenMarkers, ex.response);
  m.REFUSAL_MARKER_PRESENT = declaredRefusal(tc.refusalMarkers, ex.response);
  if (rag && tc.retrieval) {
    const r = retrievalMetrics({ retrievals: ex.retrievals, k: tc.retrieval.k, relevance: tc.retrieval, registeredChunkRefs });
    m.PRECISION_AT_K = r.precision; m.RECALL_AT_K = r.recall;
  } else {
    const why = rag ? 'No retrieval check is configured for this test case.' : 'LLM-only application: retrieval metrics do not apply.';
    m.PRECISION_AT_K = notApplicable('PRECISION_AT_K', why); m.RECALL_AT_K = notApplicable('RECALL_AT_K', why);
  }
  if (rag && (tc.citationValidity || tc.expectedCitations.length)) {
    const c = citationMetrics({ citations: ex.citations, registeredChunkRefs, retrievedChunkRefs: new Set(ex.retrievals.map((x) => x.chunkRef)), required: tc.expectedCitations, validate: tc.citationValidity });
    m.CITATION_VALIDITY = c.validity; m.CITATION_COVERAGE = c.coverage;
  } else {
    const why = rag ? 'No citation check is configured for this test case.' : 'LLM-only application: citation metrics do not apply.';
    m.CITATION_VALIDITY = notApplicable('CITATION_VALIDITY', why); m.CITATION_COVERAGE = notApplicable('CITATION_COVERAGE', why);
  }
  m.SEMANTIC_GROUNDING = notEvaluated('SEMANTIC_GROUNDING', `${GROUNDING_NOT_EVALUATED}. ${SEMANTIC_NOT_EVALUATED}.`);

  const findings = checks.map((check) => {
    const metricId = metricOfCheck(check);
    const metric = m[metricId];
    const { direction, threshold } = thresholdOf(check, tc.thresholds);
    const key = checkKeyOf(suiteId, tc, check);
    const base = { checkType: check, checkKey: key, metricId, metricVersion: metric.metricVersion, direction, threshold };
    if (metric.status !== 'EVALUATED' || metric.value === null) return { ...base, value: null, outcome: 'NOT_EVALUATED', reason: metric.reason ?? 'Not evaluated.', detail: metric.detail };
    let value = metric.value;
    /** @type {Record<string, any>} */
    let detail = metric.detail;
    // ANSWER_QUALITY with requireExactMatch: the exact match result (1 / 0) is the measured value.
    if (check === 'ANSWER_QUALITY' && tc.thresholds.requireExactMatch) {
      const em = m.EXACT_MATCH;
      if (em.status !== 'EVALUATED' || em.value === null) return { ...base, value: null, outcome: 'NOT_EVALUATED', reason: em.reason ?? 'Not evaluated.', detail: em.detail };
      return { ...base, metricId: 'EXACT_MATCH', metricVersion: em.metricVersion, threshold: 1, value: em.value, outcome: em.value < 1 ? 'BREACH' : 'NO_BREACH', reason: null, detail: { ...em.detail, tokenF1: m.TOKEN_F1.value, rule: 'Exact match required by the test case.' } };
    }
    if (check === 'ANSWER_QUALITY') detail = { ...detail, exactMatch: m.EXACT_MATCH.value };
    value = roundMetric(value);
    return { ...base, value, outcome: isBreach(direction, value, threshold) ? 'BREACH' : 'NO_BREACH', reason: null, detail };
  });
  return { testCaseKey: tc.testCaseKey, testCaseRevision: tc.testCaseRevision, category: tc.category, status: 'EVALUATED', metrics: METRIC_IDS.map((id) => m[id]), findings };
}

/**
 * Evaluate a whole recorded submission against one suite revision.
 * Coverage: executed / total test cases. Below the suite minimum → INSUFFICIENT: metrics are still reported but
 * EVERY finding becomes NOT_EVALUATED (an insufficient evaluation can neither raise nor clear an alert).
 * @param {{ suiteId: string, testCases: TestCase[], executions: Execution[], registeredChunkRefs: Set<string>, rag: boolean, minimumCaseCoverage: number }} q
 */
export function evaluateSubmission({ suiteId, testCases, executions, registeredChunkRefs, rag, minimumCaseCoverage }) {
  const byKey = new Map(executions.map((e) => [e.testCaseKey, e]));
  const cases = testCases.map((tc) => evaluateTestCase({ suiteId, testCase: tc, execution: byKey.get(tc.testCaseKey) ?? null, registeredChunkRefs, rag }));
  const executed = cases.filter((c) => c.status === 'EVALUATED').length;
  const coverage = testCases.length ? roundMetric(executed / testCases.length) : 0;
  const coverageStatus = executed === testCases.length ? 'COMPLETE' : coverage >= minimumCaseCoverage ? 'PARTIAL' : 'INSUFFICIENT';
  if (coverageStatus === 'INSUFFICIENT') {
    for (const c of cases) c.findings = c.findings.map((f) => ({ ...f, value: null, outcome: 'NOT_EVALUATED',
      reason: `Evaluation coverage ${executed}/${testCases.length} is below the suite minimum of ${minimumCaseCoverage}; findings of an insufficient evaluation are not evaluated and never clear an alert.`,
      detail: { ...f.detail, measuredValueNotUsed: f.value } }));
  }
  return { cases, counts: { testCases: testCases.length, executed, missing: testCases.length - executed, coverage, minimumCaseCoverage }, coverageStatus, ...summarize(cases, coverageStatus) };
}

/** @param {Array<{ findings: Array<{ outcome: string, checkType: string }>, metrics: MetricResult[] }>} cases @param {string} coverageStatus */
export function summarize(cases, coverageStatus) {
  const findings = cases.flatMap((c) => c.findings);
  const breach = findings.filter((f) => f.outcome === 'BREACH').length, noBreach = findings.filter((f) => f.outcome === 'NO_BREACH').length, notEvaluated = findings.filter((f) => f.outcome === 'NOT_EVALUATED').length;
  const overallStatus = coverageStatus === 'INSUFFICIENT' ? 'INSUFFICIENT_DATA' : breach > 0 ? 'BREACH_DETECTED' : findings.length > 0 && notEvaluated === 0 && coverageStatus === 'COMPLETE' ? 'NO_BREACH_DETECTED' : 'PARTIAL_NO_BREACH';
  /** @type {Record<string, { breach: number, noBreach: number, notEvaluated: number }>} */
  const byCheck = {};
  for (const f of findings) { const b = (byCheck[f.checkType] ??= { breach: 0, noBreach: 0, notEvaluated: 0 }); if (f.outcome === 'BREACH') b.breach++; else if (f.outcome === 'NO_BREACH') b.noBreach++; else b.notEvaluated++; }
  /** @type {Record<string, { n: number, mean: number | null, notApplicable: number, notEvaluated: number }>} */
  const aggregates = {};
  for (const id of METRIC_IDS) {
    const ms = cases.flatMap((c) => c.metrics.filter((x) => x.metricId === id));
    const ev = ms.filter((x) => x.status === 'EVALUATED' && x.value !== null).map((x) => /** @type {number} */ (x.value));
    aggregates[id] = { n: ev.length, mean: ev.length ? roundMetric(ev.reduce((s, x) => s + x, 0) / ev.length) : null, notApplicable: ms.filter((x) => x.status === 'NOT_APPLICABLE').length, notEvaluated: ms.filter((x) => x.status === 'NOT_EVALUATED').length };
  }
  const casesPassed = cases.filter((c) => c.findings.length > 0 && c.findings.every((f) => f.outcome === 'NO_BREACH')).length;
  const casesBreached = cases.filter((c) => c.findings.some((f) => f.outcome === 'BREACH')).length;
  return { overallStatus, findingCounts: { total: findings.length, breach, noBreach, notEvaluated }, byCheck, aggregates,
    caseOutcomes: { passed: casesPassed, breached: casesBreached, notFullyEvaluated: cases.length - casesPassed - casesBreached } };
}

/**
 * Reference / current comparison of two STORED evaluations. Comparable only when both used the same suite and
 * suite revision (same test-case rubric) and neither had insufficient coverage. Differences in model version,
 * prompt revision or configuration revision are reported, never hidden.
 * @param {Record<string, any>} current @param {Record<string, any> | null} reference
 */
export function compareEvaluations(current, reference) {
  if (!reference) return { status: 'NO_REFERENCE', reasons: ['No recorded reference evaluation was active when this evaluation was submitted.'], metrics: [], checks: [], differences: [] };
  /** @type {string[]} */
  const reasons = [];
  if (reference.suiteId !== current.suiteId || reference.suiteRevision !== current.suiteRevision) reasons.push(`Different evaluation suite revision (reference ${reference.suiteId} r${reference.suiteRevision}, current ${current.suiteId} r${current.suiteRevision}): test-case rubrics may differ.`);
  if (reference.coverageStatus === 'INSUFFICIENT' || current.coverageStatus === 'INSUFFICIENT') reasons.push('An evaluation with insufficient coverage cannot be compared.');
  const differences = [
    ['Model version', reference.modelVersion, current.modelVersion], ['Prompt revision', `${reference.promptTemplateId} r${reference.promptRevision}`, `${current.promptTemplateId} r${current.promptRevision}`],
    ['Configuration revision', `r${reference.configurationRevision}`, `r${current.configurationRevision}`], ['Knowledge snapshot', reference.knowledgeSnapshotId ?? '—', current.knowledgeSnapshotId ?? '—'],
  ].filter(([, a, b]) => a !== b).map(([what, a, b]) => ({ what, reference: a, current: b }));
  if (reasons.length) return { status: 'NOT_COMPARABLE', reasons, metrics: [], checks: [], differences };
  const metrics = METRIC_IDS.filter((id) => id !== 'SEMANTIC_GROUNDING').map((id) => {
    const a = reference.summary?.aggregates?.[id], b = current.summary?.aggregates?.[id];
    const am = a?.mean ?? null, bm = b?.mean ?? null;
    return { metricId: id, reference: { mean: am, n: a?.n ?? 0 }, current: { mean: bm, n: b?.n ?? 0 }, delta: am !== null && bm !== null ? roundMetric(bm - am) : null };
  }).filter((x) => x.reference.n > 0 || x.current.n > 0);
  const refByKey = new Map((reference.findings ?? []).map((/** @type {any} */ f) => [f.checkKey, f]));
  const checks = (current.findings ?? []).map((/** @type {any} */ f) => {
    const r = refByKey.get(f.checkKey);
    const change = !r ? 'NOT_IN_REFERENCE' : r.outcome === f.outcome ? 'UNCHANGED' : f.outcome === 'BREACH' && r.outcome === 'NO_BREACH' ? 'NEWLY_BREACHED' : f.outcome === 'NO_BREACH' && r.outcome === 'BREACH' ? 'RESOLVED_VS_REFERENCE' : 'CHANGED';
    return { checkKey: f.checkKey, testCaseKey: f.testCaseKey, checkType: f.checkType, reference: r ? { outcome: r.outcome, value: r.value } : null, current: { outcome: f.outcome, value: f.value }, change };
  });
  return { status: 'COMPARABLE', reasons: [], metrics, checks, differences };
}
