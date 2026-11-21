/**
 * Validation and classification helpers for the `/rag/query` governed RAG endpoint.
 *
 * PRASASTEK AI hard invariant: a governed RAG answer, its ALLOW/DENY effect,
 * and its source citations must never be fabricated client-side. Network
 * failures, HTTP rejections, malformed JSON and unexpected response shapes
 * must surface as explicit failures — never a locally generated assistant
 * answer, denial, or citation standing in for an actual backend decision.
 */

/**
 * Structural runtime check that `value` is a well-formed `/rag/query` response.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isRagQueryResponse(value) {
  if (typeof value !== 'object' || value === null) return false;
  const v = value;
  if (v.effect !== 'ALLOW' && v.effect !== 'DENY') return false;
  if (typeof v.answer !== 'string') return false;
  if (!Array.isArray(v.sources)) return false;
  return v.sources.every((s) => typeof s === 'object' && s !== null && typeof s.label === 'string');
}

/**
 * Classify an `apiRequest('/rag/query')` outcome into either a structurally
 * valid governed answer or an explicit, fail-closed failure. Never derives an
 * ALLOW/DENY effect, answer text or source citation from anything other than
 * a validated backend response.
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./ragClient.d.mts').RagOutcome}
 */
export function classifyRagOutcome(outcome) {
  if (outcome.kind === 'success' && isRagQueryResponse(outcome.data)) {
    return { ok: true, result: outcome.data };
  }
  if (outcome.kind === 'success') {
    return {
      ok: false,
      message: 'The governed RAG service returned an unexpected response. No answer was recorded.',
    };
  }
  if (outcome.kind === 'http') {
    return {
      ok: false,
      message: 'The governed RAG request was rejected. No answer was recorded.',
    };
  }
  if (outcome.kind === 'network') {
    return {
      ok: false,
      message: 'Could not reach the governed RAG service. No answer was recorded.',
    };
  }
  return {
    ok: false,
    message: 'The governed RAG response could not be read. No answer was recorded.',
  };
}
