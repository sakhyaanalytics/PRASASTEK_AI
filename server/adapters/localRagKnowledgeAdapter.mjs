/**
 * Local synthetic RAG knowledge adapter (P01-T04-S3 / RN04 vertical slice).
 *
 * Provides the fixed synthetic permitted sources and the role-differentiated
 * synthetic answer text for the governed RAG demo, preserved unchanged from
 * the pre-extraction inline implementation. This is a local demo fixture,
 * not a real Snowflake-backed retrieval system, vector store, or LLM call —
 * no model inference happens here.
 */

const PERMITTED_SOURCES = Object.freeze([
  Object.freeze({ label: 'Support Policy v1.3', id: 'SRC-001' }),
  Object.freeze({ label: 'Data Access Standard', id: 'SRC-004' }),
]);

/**
 * @returns {Array<{ label: string, id: string }>}
 */
export function getPermittedSources() {
  return PERMITTED_SOURCES.map((source) => ({ ...source }));
}

/**
 * @param {{ role: string }} input
 * @returns {string}
 */
export function generateSyntheticAnswer({ role }) {
  if (role === 'auditor') {
    return 'The approved system can answer questions using verified, permitted policy documents. This result is a synthetic demo.';
  }
  return 'The customer support AI uses an approved knowledge set with owner-reviewed documents and traceable citations. This is a synthetic answer.';
}
