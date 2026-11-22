# Semantic and Context Intelligence

> **Reference:** General industry terminology (embeddings, vector retrieval, retrieval-augmented
> generation, contextual reasoning); no single external standard governs this topic. This page
> is a general orientation only. No claim is made that this product implements semantic search
> or embedding-based retrieval, and this page is not technical advice about any specific vendor
> technology.

## What this topic generally covers

"Semantic and context intelligence" refers to how AI systems represent meaning numerically
(embeddings) and retrieve or reason over content by similarity rather than exact keyword match —
the technique underlying modern retrieval-augmented generation (RAG) and much of agentic
reasoning. It is distinct from lexical/keyword matching, which compares literal text tokens.

## A. Implemented MVP capability

**None.** This product's "Governed RAG" screen has no embedding model, no vector store, and no
semantic search of any kind anywhere in this repository — verified by a direct search of
`server/` for embedding/vector/Cortex/Pinecone/FAISS/Chroma-related code, which returns no
implementation matches (only a code comment in
[`server/adapters/localRagKnowledgeAdapter.mjs`](../../server/adapters/localRagKnowledgeAdapter.mjs)
explicitly stating it is "not a real Snowflake-backed retrieval system, vector store, or LLM
call," and UI copy in [`src/App.tsx`](../../src/App.tsx) disclosing "No live Snowflake, Cortex
Search or Bedrock connection is active in this prototype"). What exists instead is
[`server/domain/ragAuthorization.mjs`](../../server/domain/ragAuthorization.mjs)'s
`detectRestrictedKeywordMatch`: a case-insensitive lexical regex over the raw query string. This
is purely lexical pattern matching, not semantic understanding of any kind — it has no notion of
meaning, synonymy, or similarity. See
[07-governed-rag/technical-design.md](../07-governed-rag/technical-design.md) for the exact
logic.

## B. Approved architecture

Two accepted ADRs name future directions relevant to this topic, as architecture direction only
— neither is implemented:

- [ADR-004 (Governed RAG Source-Level Authorization & Citation Assurance)](../architecture/adr/ADR-004-governed-rag-authorization.md)
  — proposes generalizing the current query-text keyword gate to a real per-source entitlement
  check, with **Snowflake Cortex Search** named as the target real retrieval adapter (a
  vendor-specific semantic/vector-search product), behind the same port shape already used by
  the synthetic adapter today.
- [ADR-005 (LLM Integration Boundary & Deterministic Policy Enforcement)](../architecture/adr/ADR-005-llm-integration-boundary.md)
  — proposes a generation-only LLM port that would receive only already-authorized content;
  relevant to context intelligence in the sense that a real LLM call is where "contextual
  reasoning" over retrieved content would eventually occur, but the ADR itself only addresses
  the authorization boundary, not retrieval technique.

## C. Proposed enterprise target state

A real semantic-retrieval capability would need, in general terms: an embedding model and
pipeline, a vector store or managed semantic-search service (such as the Snowflake Cortex Search
named in ADR-004), relevance-ranking and chunking strategy decisions, and integration with the
entitlement/authorization check so that unauthorized content is excluded *before* retrieval, not
filtered afterward. None of this is designed, scheduled, or decided here.

## D. Future engineering backlog

- Real per-source entitlement check (precondition for any real retrieval) — architecture
  direction only, [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md).
- Snowflake Cortex Search (or any real semantic retrieval backend) — named as target in ADR-004;
  budget/vendor commitment explicitly **NOT GRANTED** per its disposition record.
- Generation-only LLM port for reasoning over retrieved content — architecture direction only,
  [ADR-005](../architecture/adr/ADR-005-llm-integration-boundary.md).
- The existing 600-character truncation-before-keyword-detection defect in the current lexical
  gate is disclosed but not fixed — tracked in
  [`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md)
  workflow 3 and ADR-004's "Required owner or stakeholder decision" item 3 (undecided).

## Related

- [07-governed-rag](../07-governed-rag/README.md)
- [nist-genai-profile.md](nist-genai-profile.md)
- [docs/architecture/adr/ADR-004-governed-rag-authorization.md](../architecture/adr/ADR-004-governed-rag-authorization.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
