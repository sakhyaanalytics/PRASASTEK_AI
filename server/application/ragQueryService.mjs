/**
 * Governed-RAG query application service (P01-T04-S3 / RN04 vertical slice).
 *
 * Orchestrates: derive the synthetic restricted-keyword fact, run the pure
 * domain authorization decision, and either (a) on DENY, return an explicit
 * denial with zero sources and record a DENIED audit event, or (b) on
 * ALLOW, produce the synthetic answer and permitted citations through
 * injected ports and record an ALLOWED audit event. No Express/HTTP request
 * object, no React/frontend dependency, and no LLM or external retrieval
 * call — both the answer generator and the source list are injected ports
 * backed by local synthetic adapters.
 *
 * Nothing here catches or swallows a dependency failure: if an injected
 * port throws, that error propagates to the caller rather than resolving
 * to a fabricated success.
 */
import { detectRestrictedKeywordMatch, evaluateRagAuthorization, RAG_EFFECT } from '../domain/ragAuthorization.mjs';

export const RAG_DENIAL_ANSWER = 'Access denied. This request would touch a restricted knowledge source. No retrieved content was passed to the model.';

/**
 * @param {object} deps
 * @param {() => Array<{ label: string, id?: string }>} deps.getPermittedSources
 * @param {(input: { role: string }) => string} deps.generateAnswer
 * @param {(type: string, description: string, outcome?: string) => unknown} [deps.recordAudit]
 */
export function createRagQueryService({ getPermittedSources, generateAnswer, recordAudit }) {
  return {
    /**
     * @param {{ query: string, role: string }} input
     * @returns {{ effect: 'ALLOW'|'DENY', answer: string, sources: Array<{ label: string, id?: string }>, policy: string }}
     */
    evaluateQuery({ query, role }) {
      const restrictedKeywordMatch = detectRestrictedKeywordMatch(query);
      const decision = evaluateRagAuthorization({ restrictedKeywordMatch });

      if (decision.effect === RAG_EFFECT.DENY) {
        recordAudit?.('RAG', 'Restricted source request denied', 'DENIED');
        return { effect: RAG_EFFECT.DENY, answer: RAG_DENIAL_ANSWER, sources: [], policy: decision.policy };
      }

      const answer = generateAnswer({ role });
      const sources = getPermittedSources();
      recordAudit?.('RAG', 'Permitted synthetic knowledge question', 'ALLOWED');
      return { effect: RAG_EFFECT.ALLOW, answer, sources, policy: decision.policy };
    },
  };
}
