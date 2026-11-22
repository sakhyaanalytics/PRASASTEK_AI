# Governed RAG — Technical Design

## 1. Component architecture

```mermaid
flowchart TD
    UI["src/App.tsx — sendQuery (L78)<br/>page==='rag' render block (L118)"]
    Client["src/ragClient.mjs — classifyRagOutcome"]
    Route["server/index.mjs — POST /api/rag/query (L53-57)"]
    Contract["server/contracts/ragContract.mjs<br/>validateRagQueryRequest"]
    Service["server/application/ragQueryService.mjs<br/>createRagQueryService().evaluateQuery"]
    Domain["server/domain/ragAuthorization.mjs<br/>detectRestrictedKeywordMatch + evaluateRagAuthorization"]
    Adapter["server/adapters/localRagKnowledgeAdapter.mjs<br/>getPermittedSources / generateSyntheticAnswer"]
    Audit["in-memory audit log (log() in server/index.mjs)"]

    UI -->|"fetch POST"| Client --> Route --> Contract --> Service
    Service --> Domain
    Domain -->|"decision.effect"| Service
    Service -->|"ALLOW only"| Adapter
    Service -->|"always, 1 event"| Audit
    Service -->|"RagQueryResponse"| Route --> Client --> UI

    style Adapter fill:#e8f4ff,stroke:#4a90d9
    classDef deny stroke:#c0392b,stroke-width:2px
    class Domain deny
```

**The key structural fact this diagram is drawn to make visible:** the edge from `Service` to
`Adapter`'s `getPermittedSources` exists **only on the ALLOW branch**. On DENY,
[`server/application/ragQueryService.mjs:37-40`](../../server/application/ragQueryService.mjs#L37-L40)
returns immediately after `recordAudit`, before `getPermittedSources` is ever referenced in that
code path — there is no conditional guard being skipped, the call simply does not appear in the
DENY branch's source text. This is verified by a unit test that makes `getPermittedSources` throw
if invoked on a DENY path (see Section 12).

## 2. Source-code ownership and paths

| Layer | File | Key exports/lines |
|---|---|---|
| Domain | [`server/domain/ragAuthorization.mjs`](../../server/domain/ragAuthorization.mjs) | `RESTRICTED_KEYWORD_PATTERN` (L42), `detectRestrictedKeywordMatch` (L53-56), `evaluateRagAuthorization` (L71-77), `RAG_QUERY_POLICY_VERSION` (L30), `RAG_EFFECT` (L32-35) |
| Application | [`server/application/ragQueryService.mjs`](../../server/application/ragQueryService.mjs) | `RAG_DENIAL_ANSWER` (L19), `createRagQueryService` (L27-48), DENY branch (L37-40), ALLOW branch (L42-45) |
| Adapter | [`server/adapters/localRagKnowledgeAdapter.mjs`](../../server/adapters/localRagKnowledgeAdapter.mjs) | `PERMITTED_SOURCES` (L11-14), `getPermittedSources` (L19-21), `generateSyntheticAnswer` (L27-32) |
| Contract | [`server/contracts/ragContract.mjs`](../../server/contracts/ragContract.mjs) | `MAX_QUERY_LENGTH=600` (L24), `DEFAULT_ROLE='grc'` (L25), `RAG_ERROR_CATALOG` (L27-33), `validateRagQueryRequest` (L46-53) |
| HTTP route | [`server/index.mjs`](../../server/index.mjs) | imports (L12-14), service wiring (L36), route handler (L53-57) |
| Frontend client | [`src/ragClient.mjs`](../../src/ragClient.mjs) / [`src/ragClient.d.mts`](../../src/ragClient.d.mts) | `isRagQueryResponse`, `classifyRagOutcome` |
| Frontend UI | [`src/App.tsx`](../../src/App.tsx) | NAV entry (L52), chat/query/`ragBusy`/`ragError` state (L60), `sendQuery` (L78), `page==='rag'` render block (L118) |

## 3. Frontend component structure

There is no dedicated `RagScreen` component — the entire screen is inlined directly in the
`page==='rag'` branch of the single `App()` function component
([`src/App.tsx:118`](../../src/App.tsx#L118)), consistent with every other screen in this
codebase. It renders: a `Section` wrapping the chat transcript (`chat.map(...)`), a suggestions
row of three fixed-question buttons, a chat input `<form>` wired to `sendQuery`, and a
`cc-rag-aside` panel with a static four-step "Policy evaluation" illustration and the fixed
no-live-connection disclosure string. `sendQuery` (L78) is the only function that talks to the
backend: it guards against empty input and concurrent submission (`ragLock`), optimistically
appends the user's message, calls `apiRequest('/rag/query', {query, role: persona})`, classifies
the result via `classifyRagOutcome`, and appends either the classified answer (with
`denied: effect==='DENY'` and mapped `sources`) or the failure message to `chat`, then logs one
local `'RAG'` audit mirror entry.

## 4. Backend route and API contract

`POST /api/rag/query` is wired at [`server/index.mjs:53-57`](../../server/index.mjs#L53-L57):
validate via `validateRagQueryRequest`, on failure return the catalog error status/message, on
success call `ragQueryService.evaluateQuery({query, role})` and return its result as `200` JSON
regardless of `ALLOW`/`DENY` (the decision rides in the `effect` field, not the HTTP status).

**The full authoritative request/response contract, error catalog, and edge cases (null-body
handling, malformed-JSON handling, the 600-char-truncation-before-keyword-detection defect) are
documented in [`API_CONTRACTS.md` §7](../architecture/API_CONTRACTS.md#7-post-apiragquery) and are
not duplicated here** — if this document and that one ever disagree, `API_CONTRACTS.md` (verified
directly against the route code) is authoritative.

## 5. Domain services and business rules

[`server/domain/ragAuthorization.mjs`](../../server/domain/ragAuthorization.mjs) holds two pure
functions with no HTTP/DB/network/cloud dependency:

```js
// L42
const RESTRICTED_KEYWORD_PATTERN = /restricted|confidential|secret|salary|internal only|private|hr records/i;

// L53-56
export function detectRestrictedKeywordMatch(normalizedQueryText) {
  if (typeof normalizedQueryText !== 'string') return true;   // fails closed on bad input
  return RESTRICTED_KEYWORD_PATTERN.test(normalizedQueryText);
}

// L71-77
export function evaluateRagAuthorization(facts) {
  const restrictedKeywordMatch = facts?.restrictedKeywordMatch;
  if (typeof restrictedKeywordMatch !== 'boolean' || restrictedKeywordMatch === true) {
    return { effect: RAG_EFFECT.DENY, policy: RAG_QUERY_POLICY_VERSION };
  }
  return { effect: RAG_EFFECT.ALLOW, policy: RAG_QUERY_POLICY_VERSION };
}
```

Business rule: a query matches the restricted pattern (case-insensitive) if it contains
*restricted*, *confidential*, *secret*, *salary*, *internal only*, *private*, or *hr records*
anywhere as a substring. `evaluateRagAuthorization` fails closed — a missing, non-boolean, or
`true` fact all resolve to `DENY`; only an explicit `false` resolves to `ALLOW`. `role` is never
read by either function (see Section 9). The gate's return type (`{effect, policy}`) structurally
has no `sources`/`answer` field, so a DENY decision cannot carry citation content even in
principle — this is enforced by a dedicated test (Section 12).

## 6. Data models

| Shape | Fields | Source |
|---|---|---|
| `RagAuthorizationFacts` | `{ restrictedKeywordMatch: boolean }` | `ragAuthorization.mjs` JSDoc typedef |
| `RagAuthorizationDecision` | `{ effect: 'ALLOW'\|'DENY', policy: string }` | `ragAuthorization.mjs` JSDoc typedef |
| `RagQueryRequest` (server contract) | `{ query: unknown, role?: unknown }` → normalized `{ query: string, role: string }` | `server/contracts/apiContracts.d.ts`, enforced by `ragContract.mjs` |
| `RagQueryResponse` (server) | `{ effect, answer, sources: Array<{label, id?}>, policy }` | `server/contracts/apiContracts.d.ts`; mirrored on the frontend by [`src/ragClient.d.mts`](../../src/ragClient.d.mts) |
| `RagSource` (frontend) | `{ label: string, id?: string }` | `src/ragClient.d.mts:3-6` |

The frontend's `RagQueryResponse` type and the server's are independently declared but
structurally identical for the fields both sides use; the frontend adds a runtime type guard
(`isRagQueryResponse`) that the server-side DTO does not need since it originates the shape.

## 7. Persistence

None. This module is entirely stateless — no database, no file, no in-memory store is read or
written for the decision itself. The only state effect of a call is appending one entry to the
shared in-memory `audit` array (Section 11), which is common to every module in this demo and
resets on process restart.

## 8. Ports and adapters

[`CURRENT_STATE_ARCHITECTURE.md`'s Ports & Adapters matrix](../architecture/CURRENT_STATE_ARCHITECTURE.md)
classifies RAG governance (M05) as **IMPLEMENTED at the synthetic-adapter level**: a real injected
port exists and has a working local adapter with swapped-test-double coverage — the same bar used
for every other P01-T04 slice — but the adapter itself is a fixture, not a real retrieval backend.

Three ports are injected into `createRagQueryService` (
[`server/application/ragQueryService.mjs:27`](../../server/application/ragQueryService.mjs#L27)):

| Port | Signature | Current adapter | Called on DENY? |
|---|---|---|---|
| `getPermittedSources` | `() => Array<{label, id?}>` | `localRagKnowledgeAdapter.getPermittedSources` — 2 fixed sources | **Never** |
| `generateAnswer` | `({role}) => string` | `localRagKnowledgeAdapter.generateSyntheticAnswer` — 2 fixed strings, selected by `role==='auditor'` | Never (DENY returns `RAG_DENIAL_ANSWER` directly, not via this port) |
| `recordAudit` | `(type, description, outcome?) => unknown` | `log()` in `server/index.mjs`, in-memory array | Yes — exactly once, on both ALLOW and DENY |

Target direction (not implemented): [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md)
proposes generalizing `getPermittedSources` into a real per-source entitlement port with Snowflake
Cortex Search as the adapter; [ADR-005](../architecture/adr/ADR-005-llm-integration-boundary.md)
proposes formalizing `generateAnswer` into a narrowly-scoped, generation-only LLM port.

## 9. Auth/authz

`role` is a plain, client-supplied string with no session, token, or signature behind it —
identical in nature to every other `role` field in this API (see
[`API_CONTRACTS.md` §7](../architecture/API_CONTRACTS.md#7-post-apiragquery), "Authorization
assumptions"). It defaults to `'grc'` when missing/falsy
([`ragContract.mjs:25`](../../server/contracts/ragContract.mjs#L25)) and is used **exclusively**
for selecting which of two fixed answer strings `generateSyntheticAnswer` returns on ALLOW
([`localRagKnowledgeAdapter.mjs:27-32`](../../server/adapters/localRagKnowledgeAdapter.mjs#L27-L32)).
`evaluateRagAuthorization` never receives or reads `role` at all — the ALLOW/DENY decision is
computed purely from `restrictedKeywordMatch`. There is no authentication of the caller and no
authorization check gating who may call this endpoint.

## 10. Error handling

- **Empty/whitespace query (after truncation):** `400 RAG_INVALID_REQUEST`, body
  `{"error":"Query required"}` ([`ragContract.mjs:49-51`](../../server/contracts/ragContract.mjs#L49-L51)).
- **Literal JSON `null` body:** `validateRagQueryRequest` reads `body.query` without a null guard
  (deliberately preserved behavior), which throws and is caught by the shared top-level handler in
  `server/index.mjs`, producing `400 {"error":"Invalid request body"}` — a **different** message
  from the `RAG_INVALID_REQUEST` catalog entry. Full detail, including why this is intentional and
  how it differs from other malformed-but-non-null bodies, is in
  [`API_CONTRACTS.md` §7](../architecture/API_CONTRACTS.md#7-post-apiragquery) and the shared
  HTTP-level error-handling reference at the end of that document.
- No 5xx-class error path exists today because every injected port in current wiring is a simple
  in-memory function that cannot fail.

## 11. Audit behavior

Exactly one `RAG` audit event is recorded per call, written inside the application service
itself — not the route handler — so it cannot be skipped by a caller:

- DENY: `recordAudit('RAG', 'Restricted source request denied', 'DENIED')`
  ([`ragQueryService.mjs:38`](../../server/application/ragQueryService.mjs#L38)).
- ALLOW: `recordAudit('RAG', 'Permitted synthetic knowledge question', 'ALLOWED')`
  ([`ragQueryService.mjs:44`](../../server/application/ragQueryService.mjs#L44)).

`recordAudit` is optional in the port signature (`deps.recordAudit`) — omitting it is tolerated
and does not throw (tested; see Section 12), but the real wiring in `server/index.mjs` always
supplies `log`.

## 12. Relevant tests

| File | What it proves |
|---|---|
| [`tests/ragAuthorizationDomain.test.mjs`](../../tests/ragAuthorizationDomain.test.mjs) | Keyword matching (including case-insensitivity and a term embedded in a longer query), fail-closed behavior on missing/invalid facts, that the decision type never carries `sources`/`answer`, a golden architecture test (no network/cloud env vars touched), and a source-text scan proving no HTTP/DB/filesystem/cloud SDK import exists in the domain module |
| [`tests/ragQueryService.test.mjs`](../../tests/ragQueryService.test.mjs) | ALLOW/DENY response shape, **`getPermittedSources` throws if called on a DENY path and the test still passes with zero sources** (the structural-isolation proof referenced in Section 1), exactly one audit event per call with correct outcome, no fabricated success when a port throws, `recordAudit` is optional |
| [`tests/localRagKnowledgeAdapter.test.mjs`](../../tests/localRagKnowledgeAdapter.test.mjs) | The two fixed sources and their exact labels/ids, that `getPermittedSources` returns a fresh array each call (no shared-mutation leak), and the auditor-vs-default answer selection |
| [`tests/ragContract.test.mjs`](../../tests/ragContract.test.mjs) | Role defaulting, empty/whitespace rejection, the 600-character truncation (including that a restricted word placed just past character 600 is truncated away before detection), non-string coercion quirks, and that a literal `null` body throws (not silently rejected) |
| [`tests/ragApi.test.mjs`](../../tests/ragApi.test.mjs) | Full HTTP-level coverage: ALLOW/DENY response bodies, case-insensitive and embedded-term detection over HTTP, empty/whitespace/null/malformed-JSON bodies, the truncation quirk end-to-end, auditor/default/unsupported-role answer text, **no citation leakage even as substrings in the serialized DENY response**, and exactly one audit event per call for both ALLOW and DENY |

## 13. Known architectural limitations

- **Lexical-only detection.** `detectRestrictedKeywordMatch` is a single regex over the query
  string — not content-level ACL, source-level entitlement, or model-based classification. See
  [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md), "Current architecture and
  verified limitations."
- **600-character truncation-before-detection defect.** Per
  [`API_CONTRACTS.md` §7](../architecture/API_CONTRACTS.md#7-post-apiragquery): `validateRagQueryRequest`
  truncates `query` to 600 characters ([`ragContract.mjs:47`](../../server/contracts/ragContract.mjs#L47))
  **before** the empty-check and before the string ever reaches `detectRestrictedKeywordMatch`. A
  restricted term that appears only at or after character 601 of the original query is never part
  of the string the regex sees, so the query proceeds as if unrestricted — the gate evaluates a
  false-negative "unrestricted" fact for a query a human reviewer would likely flag. This is a
  disclosed limitation of existing, preserved pre-extraction behavior, not a new defect introduced
  by the P01-T04-S3 extraction, and its fix timing is explicitly listed as outstanding in
  [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md)'s disposition record.
- **No real retrieval or model.** No Snowflake/Cortex Search, vector store, or Bedrock/LLM call
  exists anywhere in this path; the two "permitted sources" are hardcoded fixtures, not a document
  registry.
- **Null-body edge case.** A literal JSON `null` body throws inside the contract module by design
  (preserving pre-extraction behavior) and is caught by the shared top-level handler rather than by
  a dedicated guard — see [`API_CONTRACTS.md` §7](../architecture/API_CONTRACTS.md#7-post-apiragquery)
  and its "Shared HTTP-level error handling" reference section.

## 14. Related ADRs

- [ADR-004 — Governed RAG Source-Level Authorization & Citation Assurance](../architecture/adr/ADR-004-governed-rag-authorization.md).
  **Status:** ACCEPTED — owner-approved architecture direction only; **NOT IMPLEMENTED**. Proposes
  generalizing the existing boolean-fact gate (`evaluateRagAuthorization`) into a real per-source
  entitlement port that runs *before* any retrieval, with Snowflake Cortex Search named as the
  target real adapter. Recommends rejecting post-hoc citation filtering outright, since CLAUDE.md
  requires unauthorized chunks absent from retrieval/context/cache/citations, not just the final
  citation list. Explicitly flags the 600-char truncation defect as something to fix "regardless of
  which retrieval backend is chosen." Depends on ADR-002 (trusted identity) for a real caller
  identity to evaluate entitlement against. Snowflake budget/vendor approval and the truncation-fix
  timing are both recorded as **outstanding**, not granted, by the 2026-11-21 disposition.
- [ADR-005 — LLM Integration Boundary & Deterministic Policy Enforcement](../architecture/adr/ADR-005-llm-integration-boundary.md).
  **Status:** ACCEPTED — owner-approved architecture direction only; **NOT IMPLEMENTED**. Proposes
  formalizing the existing `generateAnswer` seam into a narrowly-scoped, generation-only LLM port:
  the LLM would only ever produce human-readable text from **already-authorized** content, and must
  never set a `decision`/`effect`/`approvalStatus` (or any other governance outcome) field itself —
  that remains exclusively the output of the deterministic domain functions. Bedrock is named as
  the target model host; its budget approval is recorded as **outstanding**, not granted.
- **Dependency ordering (per the [ADR README](../architecture/adr/README.md)'s dependency-sequence
  diagram):** ADR-005 depends directly on ADR-004 — "the LLM port must only ever receive
  already-authorized content, so the entitlement check must exist and run first." Both ADRs in turn
  sit behind ADR-002 (trusted identity), since source-level entitlement checking needs a real,
  verified caller identity that today's unauthenticated `role` string cannot provide.

## 15. Technical extension considerations

Implementing ADR-004 and ADR-005 for real would require, at minimum:

- A real per-source entitlement port shaped like `getPermittedSources` but taking the caller's
  verified identity/role as input and returning only the sources that identity is entitled to —
  replacing the query-text heuristic, not supplementing it, per ADR-004's rejection of
  post-hoc-only filtering.
- An embedding/retrieval backend (Snowflake Cortex Search, per ADR-004's recommendation, or an
  equivalent vector store) with row- or tag-level access policies evaluated *before* any chunk is
  retrieved, so that an unauthorized chunk is never fetched in the first place — not merely
  excluded from the final citation list.
- A generation-only LLM port (ADR-005) that receives **only** already-authorized chunk content as
  its input, and whose output is constrained to human-readable text — the ALLOW/DENY decision and
  every governance outcome field must continue to come exclusively from deterministic domain code,
  never from the model, even indirectly via a "propose, then override" pattern (ADR-005 explicitly
  rejects that pattern).
- A cache-scoping rule: CLAUDE.md names "cache" explicitly in the "absent from retrieval, model
  context, cache and citations" invariant, so any future caching layer for retrieved chunks or
  generated answers must itself be access-scoped per caller/role, never a single shared cache.
- Fixing or explicitly re-accepting the 600-character truncation-before-detection ordering, since
  it would remain a defect independent of which retrieval backend is eventually chosen.
- Real identity (ADR-002) as a hard precondition — a synthetic, unauthenticated `role` string
  cannot support real source-level entitlement checking, which is why ADR-004 lists ADR-002 as a
  dependency rather than something it can bypass.

---
Last verified against source: 2026-11-21.
