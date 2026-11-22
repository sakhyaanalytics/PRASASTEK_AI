# ADR-004 — Governed RAG Source-Level Authorization & Citation Assurance

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** RAG-specific limitations in `CURRENT_STATE_ARCHITECTURE.md` (workflow 3) and `API_CONTRACTS.md` endpoint 7; P01-T04 Foundation Acceptance — RAG port reclassified IMPLEMENTED (synthetic adapter only)
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — generalize the existing fail-closed gate to a real per-source entitlement port now (Option 2), with Snowflake Cortex Search named as the target real adapter (Option 3)
**Implementation status:** NOT IMPLEMENTED — the gate remains a lexical keyword match over query text; no entitlement port or real retrieval backend exists

## Context and business problem

CLAUDE.md's hard invariant states: "Unauthorized RAG chunks absent from retrieval, model context, cache and citations." Today's `/api/rag/query` gate is a single case-insensitive lexical regex over the query text (`/restricted|confidential|secret|salary|internal only|private|hr records/i`) — explicitly documented as "not real content-level access control, source-level ACL enforcement, or model-based classification." The target stack names Snowflake governed RAG with source-level ACL.

## Current architecture and verified limitations

- `server/domain/ragAuthorization.mjs` already has the *right shape*: `detectRestrictedKeywordMatch` (the heuristic) is kept structurally separate from `evaluateRagAuthorization` (the fail-closed ALLOW/DENY gate), and the gate's return type has no `sources`/`answer` field at all — a DENY decision cannot structurally carry citation content. This isolation is independently verified at three layers (domain type shape, application-service DENY-never-calls-source-port test, HTTP-level response-body assertion).
- The heuristic itself is keyword-matching over the **query string**, not over retrieved document chunks — there is no actual knowledge source, vector store, or chunk-level ACL anywhere in this repository.
- A known defect is disclosed, not hidden: the query is truncated to 600 characters **before** keyword detection, so a restricted term appearing only past character 600 is never seen.
- `getPermittedSources`/`generateAnswer` (`ragQueryService.mjs`) were reclassified from PARTIAL to IMPLEMENTED at P01-T04-S6-D — but explicitly as "synthetic local adapter only": two fixed sources, no real retrieval.

## Applicable governance requirements

- CLAUDE.md: "Unauthorized RAG chunks absent from retrieval, model context, cache and citations."
- CLAUDE.md target stack: "Snowflake governed RAG... behind adapters."

## Architectural options considered

1. **Keep the lexical keyword heuristic as the sole gate.** Lowest cost, but cannot satisfy the "unauthorized chunks absent from retrieval" invariant — it operates on the query, not on source content, and has a known truncation defect.
2. **Introduce a source-level ACL check that runs before any retrieval occurs, replacing the query-text heuristic.** The domain's `evaluateRagAuthorization` function already expects a boolean fact (`restrictedKeywordMatch`); this option generalizes that fact to "does the caller's role/entitlement permit the sources that would otherwise be retrieved," evaluated by a new Repository-shaped port **before** any chunk reaches a generation step — preserving the existing citation-isolation architecture (DENY still structurally cannot carry sources).
3. **Snowflake Cortex Search / embedding-based retrieval with row- or tag-level access policies**, as the real adapter behind the port introduced in Option 2. This is the target-stack-aligned real implementation, not a replacement architecture — it fits behind the same port shape already proven by `getPermittedSources`.
4. **Filter citations only after generation (post-hoc redaction).** Rejected: CLAUDE.md requires unauthorized chunks absent from "retrieval, model context, cache **and** citations" — filtering only the citation list after an LLM has already seen restricted content in its context window does not satisfy the invariant; the check must happen before retrieval/generation, not after.

## Security, privacy and compliance implications

- The current lexical heuristic gives a false sense of access control; any leadership-facing description of "governed RAG" must continue to disclose that today's gate is query-text keyword matching, not source-level ACL, until this ADR is implemented.
- A pre-retrieval ACL check must fail closed: if entitlement for a source cannot be determined, that source must be treated as unauthorized, consistent with the existing fail-closed pattern in `evaluateRagAuthorization` (missing/non-boolean/true facts all resolve to DENY).
- Caching introduces a distinct risk CLAUDE.md names explicitly ("absent from... cache"): any future caching layer for retrieved chunks or generated answers must itself be access-scoped, not a single shared cache across all callers/roles.

## Engineering complexity and operating-cost considerations

- Option 2 (generalizing the existing boolean-fact gate to a real entitlement check) is a moderate, incremental change that reuses the already-tested citation-isolation architecture rather than redesigning it.
- Option 3 (Snowflake Cortex Search integration) is a larger, separately scoped engineering and cost commitment — embedding generation, vector index maintenance, and Snowflake compute costs — and should not be assumed approved by this ADR alone.
- The 600-character truncation-before-detection defect should be fixed regardless of which retrieval backend is chosen, since it affects the current heuristic independent of this ADR's recommendation.

## Recommended option

**Option 2 now (generalize the existing fail-closed gate to a real per-source entitlement port), with Option 3 (Snowflake Cortex Search) as the target real adapter behind that port**, consistent with the target stack. This sequencing lets the architecture close the "check-before-retrieval" gap without making Snowflake integration a blocking precondition, mirroring the adapter-swap pattern already proven successful across every P01-T04 slice.

## Rejected alternatives and trade-offs

- Keeping the lexical heuristic as the permanent gate: rejected — cannot satisfy the governing invariant and has a known, disclosed truncation defect.
- Post-hoc citation filtering: rejected — explicitly contradicted by the "absent from retrieval, model context, cache and citations" wording, which requires the check before generation, not after.

## Consequences and known risks

- Replacing query-text keyword matching with source-entitlement checking is a behavior change to `/api/rag/query`'s DENY/ALLOW outcomes for any query that previously relied on the keyword heuristic rather than genuine entitlement — this must be explicitly tested, not assumed equivalent.
- Until Option 3's real adapter exists, the entitlement port's only implementation remains synthetic — this ADR does not claim real Snowflake-backed retrieval is delivered by adopting it.

## Migration and implementation dependencies

- Depends on: ADR-002 (trusted identity) for a real, verified caller identity/role to evaluate entitlement against — a synthetic-demo unauthenticated `role` field cannot support real source-level ACL.
- Should be sequenced before any claim that "Governed RAG" (M05) is production-capable.

## Validation and acceptance criteria

- A new or extended domain test suite proving: a source without a matching entitlement is never retrievable, never appears in `sources`, and never reaches `generateAnswer`'s input, mirroring the existing DENY-never-calls-source-port test pattern.
- The 600-character truncation-before-detection defect is fixed or explicitly re-accepted with rationale, not silently carried forward.
- A golden architecture test for any new Snowflake-backed adapter (no network/cloud-SDK dependency in the domain module itself).

## Required owner or stakeholder decision

1. Approve generalizing the existing keyword-fact gate to a real per-source entitlement check as the next RAG milestone.
2. Approve (separately, with budget) Snowflake Cortex Search as the real retrieval backend, versus an alternative vector-store choice.
3. Decide whether the 600-character truncation defect is fixed immediately or tracked as its own follow-up item.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **RESOLVED.** Generalizing the existing keyword-fact gate to a real per-source entitlement check (Option 2) is approved as the next RAG architecture milestone's direction.
2. **PARTIALLY RESOLVED / OUTSTANDING.** Snowflake Cortex Search is accepted as the named target retrieval backend (architecture direction); the associated budget/vendor commitment is **NOT GRANTED** by this acceptance — remains a separate, outstanding decision.
3. **OUTSTANDING.** Whether the 600-character truncation-before-detection defect is fixed immediately or tracked as a follow-up item has not been decided.
