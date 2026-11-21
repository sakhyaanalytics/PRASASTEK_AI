/**
 * Pure governed-RAG query authorization domain logic (P01-T04-S3 / RN04
 * vertical slice).
 *
 * This module makes an ALLOW/DENY authorization decision only — it never
 * generates, selects or returns an answer, and it never returns source or
 * citation information. On DENY, nothing permitted-source-related is ever
 * produced by this module, by construction (it has no notion of sources at
 * all).
 *
 * Two separate concerns are kept apart on purpose:
 *   - `detectRestrictedKeywordMatch`: a lexical-only heuristic over the raw
 *     query text. This is a synthetic demo heuristic, NOT real content-level
 *     access control, source-level ACL enforcement, or model-based
 *     classification. It exists only to produce a deterministic boolean
 *     authorization fact for the demo.
 *   - `evaluateRagAuthorization`: the fail-closed gate decision over that
 *     explicit fact. A missing or invalid fact can never resolve to ALLOW.
 *
 * The caller-supplied demo `role` is never consulted here — it is not
 * trusted authentication and plays no part in this authorization decision
 * (role only affects which synthetic answer text is produced downstream,
 * after ALLOW has already been decided).
 *
 * No HTTP, database, network, filesystem, cloud SDK or environment
 * dependency. No AWS/Snowflake/Bedrock/LLM imports. Deterministic: same
 * facts in, same decision out.
 */

export const RAG_QUERY_POLICY_VERSION = 'RAG-ACL-02';

export const RAG_EFFECT = Object.freeze({
  ALLOW: 'ALLOW',
  DENY: 'DENY',
});

/**
 * Lexical-only restricted-keyword pattern. Preserved unchanged from the
 * pre-extraction inline implementation. A match here is a synthetic demo
 * signal, not a real content-level permission check.
 */
const RESTRICTED_KEYWORD_PATTERN = /restricted|confidential|secret|salary|internal only|private|hr records/i;

/**
 * Derive the (synthetic, lexical-only) restricted-keyword authorization
 * fact from normalized query text. A non-string input fails closed to
 * `true` (treated as a restricted match) rather than silently passing
 * through as unrestricted.
 *
 * @param {unknown} normalizedQueryText
 * @returns {boolean}
 */
export function detectRestrictedKeywordMatch(normalizedQueryText) {
  if (typeof normalizedQueryText !== 'string') return true;
  return RESTRICTED_KEYWORD_PATTERN.test(normalizedQueryText);
}

/**
 * @typedef {{ restrictedKeywordMatch: boolean }} RagAuthorizationFacts
 * @typedef {{ effect: 'ALLOW'|'DENY', policy: string }} RagAuthorizationDecision
 */

/**
 * Evaluate the governed-RAG authorization gate against an explicit
 * `restrictedKeywordMatch` fact. Fails closed to DENY when the fact is
 * missing or not strictly a boolean, as well as when it is `true`.
 *
 * @param {RagAuthorizationFacts} facts
 * @returns {RagAuthorizationDecision}
 */
export function evaluateRagAuthorization(facts) {
  const restrictedKeywordMatch = facts?.restrictedKeywordMatch;
  if (typeof restrictedKeywordMatch !== 'boolean' || restrictedKeywordMatch === true) {
    return { effect: RAG_EFFECT.DENY, policy: RAG_QUERY_POLICY_VERSION };
  }
  return { effect: RAG_EFFECT.ALLOW, policy: RAG_QUERY_POLICY_VERSION };
}
