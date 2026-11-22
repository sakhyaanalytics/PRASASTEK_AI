# PRASASTEK AI — Canonical API Contracts

**Status:** Synthetic-only demo backend. Every decision described below is deterministic demo logic operating on hardcoded fixtures and in-memory state — none of it is a real legal, security, or compliance determination. No endpoint here performs real identity verification, real RAG retrieval, real agent tool execution, or real monitoring/telemetry.

**Scope:** All nine HTTP routes exposed by `server/index.mjs` on the embedded Node `http` server. This document describes **actual implemented behavior**, verified directly against the route declarations in [server/index.mjs](../../server/index.mjs) and the five extracted vertical slices (`server/domain/`, `server/application/`, `server/adapters/`, `server/contracts/`) produced across P01-T04-S1–S5. It is not a specification of intended future behavior.

**Authoritative requirements note:** The task that requested this document (P01-T04-S6-B) is traced to "RN04 — canonical API and Ports & Adapters." The authoritative RN04 reference text was searched for across the repository and the accessible filesystem (`Phase_01_Foundation_Architecture/`, `Task_Prompts/`, `RN_Reference_Prompts/`, and any `RN04*` file) and **was not found** — this reconfirms the same limitation already recorded as GAP-000 in [GAP_REGISTER.md](../../GAP_REGISTER.md). This document is therefore built from the actual repository code, the existing `BUILD_CHECKPOINT.md` slice narratives (P01-T04-S1 through S5), and the approved scope records (`P01_T02_SCOPE_PROPOSAL.md`, `P01_T02_APPROVAL_RECORD.md`), not from canonical RN04 prose. No RN04 wording is invented, and full RN04 conformance is not claimed.

**Runtime authority:** The `.mjs` request validators in `server/contracts/*.mjs` are the actual enforcement mechanism at runtime. Everything in this document is descriptive of that code, not a separate or competing specification — if this document and the code ever disagree, the code is correct and this document is stale.

---

## Endpoint index

| # | Method | Path | Purpose | Auth assumption |
|---|---|---|---|---|
| 1 | GET | `/api/health` | Liveness + synthetic-mode disclosure | None |
| 2 | GET | `/api/state` | Full governance snapshot | None |
| 3 | GET | `/api/audit/export` | Synthetic audit export | None |
| 4 | POST | `/api/risk/evaluate` | Three-gate risk decision for a registered demo system | None |
| 5 | POST | `/api/agent/propose` | Propose a mock CAD refund action | None |
| 6 | POST | `/api/agent/resolve` | Resolve the currently pending mock action | Client-supplied `role` string, unauthenticated |
| 7 | POST | `/api/rag/query` | Synthetic governed-RAG query | Client-supplied `role` string, unauthenticated, not used for the ACL decision |
| 8 | POST | `/api/approval` | Approval Inbox review decision | Client-supplied `role` string, unauthenticated |
| 9 | POST | `/api/monitor/trigger` | Unconditional synthetic monitoring alert trigger | None |

**None of these endpoints implement real authentication, session management, or identity binding.** Every `role` field mentioned above is a plain request-body string with no signature, token, or server-side session behind it — see GAP-004/the "No trusted user identity" disclosures repeated throughout this document.

---

## 1. GET /api/health

**Purpose:** Liveness probe that also discloses the synthetic-demo mode and disables any claim of real authorization.

- **Method/path:** `GET /api/health`
- **Input DTO:** none.
- **Response DTO:**
  ```json
  { "status": "ok", "mode": "synthetic-demo", "version": "0.3.0", "realAuthorization": false }
  ```
- **Success status:** `200`, unconditionally.
- **Error statuses:** none defined for this route specifically (a CORS origin rejection or malformed-body 400 can still occur upstream of routing — see [Phase C](#shared-http-level-error-handling)).
- **Validation behavior:** none — no request body is read.
- **State transitions / audit side effects:** none.
- **Authorization assumptions:** none.
- **Synthetic limitation:** `version` and `mode` are literal constants in [server/index.mjs:43](../../server/index.mjs#L43); `realAuthorization:false` is a hardcoded disclosure, not a computed security check.
- **Source:** [server/index.mjs:43](../../server/index.mjs#L43). No dedicated test file or frontend client module exists for this route.

---

## 2. GET /api/state

**Purpose:** Returns the full in-memory governance snapshot consumed by the React UI on load/poll.

- **Method/path:** `GET /api/state`
- **Input DTO:** none.
- **Response DTO** (`StateResponse`, [src/stateClient.d.mts](../../src/stateClient.d.mts)):
  ```json
  {
    "systems": [{"id":"AI-001","name":"Customer Support RAG","purpose":"...","owner":"Maya Chen","type":"RAG Application","model":"Claude via Bedrock","risk":"Medium","status":"Approved","evidence":100}],
    "evidence": [{"id":"EV-102","name":"Customer Support Model Card","system":"AI-001","control":"AI-DOC-01","status":"Verified","type":"PDF"}],
    "audit": [{"id":"EVT-4102","type":"RISK","description":"AI-001 evaluated: ELIGIBLE_FOR_APPROVAL","outcome":"REVIEW","at":"2026-11-21T00:00:00.000Z"}],
    "approvalStatus": "PENDING",
    "alertRaised": false,
    "pending": null
  }
  ```
  *(Example values are synthetic.)*
- **Success status:** `200`, unconditionally.
- **Error statuses:** none specific to this route.
- **Validation behavior:** none — no request body is read.
- **State transitions:** none — this is a pure read across four sources: the fixed `systems`/`evidence` fixtures ([server/data.mjs](../../server/data.mjs)), the mutable `audit` array, `approvalStatusStore.getApprovalStatus()`, `alertStateStore.getAlertRaised()`, and `agentPendingStore.getPending()`.
- **Audit side effects:** none — reading state never writes an audit event.
- **Authorization assumptions:** none.
- **Synthetic limitation:** `systems`/`evidence` are three/four hardcoded fixture records; `audit` is process-memory only and resets on restart (GAP-004).
- **Source:** [server/index.mjs:44](../../server/index.mjs#L44), [src/stateClient.d.mts](../../src/stateClient.d.mts), [src/stateClient.mjs](../../src/stateClient.mjs). Tested indirectly through every slice's HTTP test file (each asserts `GET /api/state` reflects its own store's latest value) and `tests/stateClient.test.mjs`.

---

## 3. GET /api/audit/export

**Purpose:** Synthetic "export" of the audit trail with an explicit non-compliance disclosure.

- **Method/path:** `GET /api/audit/export`
- **Input DTO:** none.
- **Response DTO:**
  ```json
  {
    "warning": "Synthetic demonstration; not a compliance certification or immutable audit log",
    "generatedAt": "2026-11-21T00:00:00.000Z",
    "systems": [ /* same fixture array as GET /api/state */ ],
    "evidence": [ /* same fixture array as GET /api/state */ ],
    "audit": [ /* same in-memory audit array as GET /api/state */ ]
  }
  ```
- **Success status:** `200`, unconditionally.
- **Error statuses:** none specific to this route.
- **Validation behavior:** none.
- **State transitions / audit side effects:** none — exporting never writes an audit event.
- **Authorization assumptions:** none.
- **Synthetic limitation:** this is **not** a real export — it is a JSON object returned inline, with no file generation, no signing, no durable storage, and no actual compliance-certification value, as the `warning` field itself discloses. The frontend's own "export" affordance (audit screen) performs a client-side `Blob` download of this same data.
- **Source:** [server/index.mjs:45](../../server/index.mjs#L45). No dedicated test file or frontend client module exists for this route.

---

## 4. POST /api/risk/evaluate

**Purpose:** Produces a deterministic three-gate (legal applicability / critical-control status / authorization status) governance decision for one of the three registered synthetic demo systems.

- **Method/path:** `POST /api/risk/evaluate`
- **Input DTO:** `{ systemId: string }`
  - Required: `systemId` — must be a string and non-empty after `.trim()`.
  - No optional fields, no normalization/defaulting beyond the type/emptiness check.
- **Validation** ([server/contracts/riskContract.mjs](../../server/contracts/riskContract.mjs)): a missing, non-string, or empty/whitespace-only `systemId` is rejected before the domain layer is ever reached.
- **Response DTO on success:**
  ```json
  { "systemId": "AI-001", "legalGate": "CLEARED_FOR_DEMO", "controlGate": "PASSED", "authorizationGate": "APPROVED_DEMO", "decision": "ELIGIBLE_FOR_APPROVAL", "policyVersion": "demo-v1" }
  ```
  *(Synthetic example. `policyVersion` is always the literal `'demo-v1'`.)*
- **Success status:** `200`.
- **Error statuses:**
  - `400` — invalid/missing `systemId`.
  - `404` — well-typed `systemId` that does not match any of the three registered system fixtures.
- **Gate precedence** ([server/domain/riskEvaluation.mjs](../../server/domain/riskEvaluation.mjs)): a prohibited legal applicability `BLOCK`s outright regardless of controls/authorization. Otherwise, approval (`ELIGIBLE_FOR_APPROVAL`) requires legal-permitted **AND** controls-passed **AND** authorized; any unknown or failing fact among those falls back to `REVIEW_REQUIRED`, never silently to approval.
- **State transitions:** none — this endpoint is a pure, repeatable decision function over fixed fixtures; it never mutates `systems`, `evidence`, `approvalStatus`, or `alertRaised`.
- **Audit side effects:** exactly one `RISK` audit event per call, description `"<systemId> evaluated: <decision>"`, outcome `DENIED` when `decision === 'BLOCKED'`, else `REVIEW`.
- **Authorization assumptions:** none — any caller may evaluate any registered system id.
- **Synthetic/simulated limitations:** the three fact sets (for `AI-001`/`AI-002`/`AI-003`) are hardcoded in [server/adapters/localSystemFactsAdapter.mjs](../../server/adapters/localSystemFactsAdapter.mjs); this is not a real legal/control/authorization source of record. A registered system id with no explicit fixture mapping would fail closed to fully `UNKNOWN` facts rather than guessing — not currently reachable since all three registered systems have explicit mappings.
- **Source/tests:** [server/domain/riskEvaluation.mjs](../../server/domain/riskEvaluation.mjs), [server/application/riskEvaluationService.mjs](../../server/application/riskEvaluationService.mjs), [server/adapters/localSystemFactsAdapter.mjs](../../server/adapters/localSystemFactsAdapter.mjs), [server/contracts/riskContract.mjs](../../server/contracts/riskContract.mjs); `tests/riskEvaluationDomain.test.mjs`, `tests/riskEvaluationService.test.mjs`, `tests/localSystemFactsAdapter.test.mjs`, `tests/riskContract.test.mjs`, 4 cases in `tests/api.test.mjs`.

---

## 5. POST /api/agent/propose

**Purpose:** Proposes a synthetic mock CAD refund action and classifies it as autonomous-allow, requires-human-approval, or deny, by fixed amount thresholds.

- **Method/path:** `POST /api/agent/propose`
- **Input DTO:** `{ amount: number }`
  - Required: `amount`, coerced via `Number(body.amount)` ([server/contracts/agentContract.mjs](../../server/contracts/agentContract.mjs)).
  - **Explicit null-amount coercion quirk (compatibility disclosure):** `Number(null) === 0`, so a request body of `{"amount": null}` is treated as a **valid CAD 0 request** (→ `ALLOW`), not rejected. This is pre-existing coercion behavior, carried through unchanged by the P01-T04-S2 extraction, and is an accepted but disclosed gap — see GAP note below.
  - A missing amount (`Number(undefined) === NaN`) is rejected.
- **Validation:** must be finite, `>= 0`, and `<= 100000`; otherwise `400`.
- **Response DTO on success:**
  ```json
  { "decisionId": "DEC-4101", "effect": "REQUIRE_APPROVAL", "reason": "Human approval required above CAD 100", "pending": {"decisionId":"DEC-4101","amount":250,"tool":"mock_refund","status":"PENDING"} }
  ```
  *(Synthetic example.)* `pending` is `null` for `ALLOW`/`DENY` effects.
- **Success status:** `200`.
- **Error status:** `400` — `AGENT_INVALID_AMOUNT`, `"Amount must be between 0 and 100000"`.
- **Thresholds (mock-agent transaction thresholds):** amount `<= 100` → `ALLOW`; `100 < amount <= 500` → `REQUIRE_APPROVAL`; `500 < amount <= 100000` → `DENY`. A negative/non-finite/non-numeric amount fails closed to `DENY` at the domain level (defense in depth — unreachable via HTTP today since the contract already rejects those with 400 first).
- **State transitions:** a successful proposal **always replaces** whatever was previously pending (single-slot semantics) — including clobbering an earlier unresolved `REQUIRE_APPROVAL` action. `ALLOW`/`DENY` clear pending to `null`.
- **Audit side effects:** exactly one `AGENT` audit event per call, description `"Mock refund CAD <amount> -> <effect>"`, outcome `DENIED`/`ALLOWED`/`REVIEW` mapped from `DENY`/`ALLOW`/`REQUIRE_APPROVAL`.
- **Authorization assumptions:** none — proposing is unauthenticated and unrestricted.
- **Synthetic/mock limitations:** `mock_refund` never calls any real payment/refund API; this endpoint only ever produces a decision object.
- **Source/tests:** [server/domain/agentAuthorization.mjs](../../server/domain/agentAuthorization.mjs), [server/application/agentGovernanceService.mjs](../../server/application/agentGovernanceService.mjs), [server/adapters/inMemoryAgentPendingStore.mjs](../../server/adapters/inMemoryAgentPendingStore.mjs), [server/contracts/agentContract.mjs](../../server/contracts/agentContract.mjs); `tests/agentApi.test.mjs`, `tests/agentAuthorizationDomain.test.mjs`, `tests/agentGovernanceService.test.mjs`, `tests/inMemoryAgentPendingStore.test.mjs`, `tests/agentContract.test.mjs`.

---

## 6. POST /api/agent/resolve

**Purpose:** Resolves (approves or denies) the single currently pending mock-agent action.

- **Method/path:** `POST /api/agent/resolve`
- **Input DTO:** parsed, never rejected at the parsing stage ([server/contracts/agentContract.mjs](../../server/contracts/agentContract.mjs) `parseAgentResolveRequest`):
  `{ decisionId: String(body.decisionId || ''), role: String(body.role || ''), allow: body.allow === true }`
- **Response DTO on success:**
  ```json
  { "effect": "APPROVED", "executed": false, "note": "No real tool was executed" }
  ```
- **Success status:** `200`.
- **Error statuses and precedence** ([server/domain/agentAuthorization.mjs](../../server/domain/agentAuthorization.mjs) `evaluateMockAgentResolution`), checked in this exact order:
  1. `409` `AGENT_NO_PENDING_ACTION` — no action is currently pending.
  2. `409` `AGENT_STALE_DECISION` — the submitted `decisionId` does not match the currently pending one. **This is also how replay of an already-resolved decision is caught**, because `pending` is cleared to `null` once resolved, so a second resolve attempt with the same id hits case 1 (`NO_PENDING_ACTION`), not case 2 — the stale-id case fires only when a *different* pending action is now active.
  3. `403` `AGENT_UNAUTHORIZED_ROLE` — `role !== 'approver'` (checked only after the id is confirmed current, so a stale id with a bad role is still reported as stale, not unauthorized).
  4. Otherwise: `allow === true` → `APPROVED`; anything else → `DENIED`.
- **Validation behavior:** no request-shape rejection; all authorization enforcement happens in the domain/application layer per the precedence above.
- **State transitions:** pending is cleared to `null` **only** on a successful (`ok:true`) resolution; a rejected resolution leaves the pending record untouched.
- **Audit side effects:** exactly one `AGENT` audit event, **only on a successful resolution** — description `"Mock agent action <effect>"`, outcome `ALLOWED`/`DENIED`. A rejected resolution (409/403) never writes an audit event.
- **Authorization assumptions:** `role === 'approver'` is a strict string match against a client-supplied, **unauthenticated** request field — there is no session, token, or signature behind it. Anyone who can call this endpoint can claim this role.
- **Mock-agent stale and replay handling:** one-use per decision id (enforced by the single-pending-slot store, not a nonce), id-bound (must match exactly), but has no expiry/TTL — a decision remains resolvable indefinitely until a new proposal replaces it.
- **Synthetic/mock limitations:** `executed` is always `false`; the literal note `"No real tool was executed"` is returned unconditionally for both outcomes. No real identity/IAM backs the `role` check.
- **Source/tests:** same modules as endpoint 5; `tests/agentApi.test.mjs` (full pending lifecycle, stale/replay/unauthorized-role precedence), `tests/agentAuthorizationDomain.test.mjs`, `tests/agentGovernanceService.test.mjs`, `tests/agentContract.test.mjs`.

---

## 7. POST /api/rag/query

**Purpose:** Synthetic governed-RAG query with a lexical-keyword ALLOW/DENY gate and two fixed synthetic citation sources.

- **Method/path:** `POST /api/rag/query`
- **Input DTO:** `{ query: unknown, role?: unknown }`, coerced in [server/contracts/ragContract.mjs](../../server/contracts/ragContract.mjs):
  - `query`: `String(body.query || '')`, **then truncated to 600 characters**, **before** the empty-check and **before** restricted-keyword detection.
  - `role`: `String(body.role || 'grc')` — defaults to `'grc'` when missing/falsy.
- **RAG lexical keyword restrictions:** a single case-insensitive regex, `/restricted|confidential|secret|salary|internal only|private|hr records/i`, applied to the (already-truncated) query text. **This is a lexical string match only — not real content-level access control, source-level ACL enforcement, or model-based classification.** No actual document or knowledge source is ever consulted to make this decision.
- **RAG 600-character truncation:** because truncation happens before keyword detection, **a restricted term appearing only past character 600 of the query is never detected** and the query proceeds as if unrestricted. An over-length query is silently truncated, never rejected for length.
- **Validation:** after truncation, an empty/whitespace-only query → `400` `RAG_INVALID_REQUEST` `"Query required"`.
- **Malformed JSON handling specific to this route:** a request body that is the literal JSON `null` throws when `.query` is read off it inside `validateRagQueryRequest` (deliberately not guarded) — this is caught by the shared top-level handler in `server/index.mjs`, producing `400 {"error":"Invalid request body"}`, a **different message** than the `RAG_INVALID_REQUEST` catalog entry. Any other non-null malformed body (bare string/number/array/boolean) safely yields `undefined` for `.query` via normal property access (no throw) and falls into the same `400 "Query required"` path as an empty query.
- **Response DTO on success:**
  ```json
  { "effect": "ALLOW", "answer": "The customer support AI uses an approved knowledge set with owner-reviewed documents and traceable citations. This is a synthetic answer.", "sources": [{"label":"Support Policy v1.3","id":"SRC-001"},{"label":"Data Access Standard","id":"SRC-004"}], "policy": "RAG-ACL-02" }
  ```
  On `DENY`:
  ```json
  { "effect": "DENY", "answer": "Access denied. This request would touch a restricted knowledge source. No retrieved content was passed to the model.", "sources": [], "policy": "RAG-ACL-02" }
  ```
- **Success status:** `200` for both `ALLOW` and `DENY` — the gate decision is carried in the `effect` field, not the HTTP status.
- **Error statuses:** `400` (empty query / null body, as above).
- **Denied citation handling:** on `DENY`, `sources` is **always** an empty array. Citation isolation is structural, not just a response-shaping choice: the domain's `evaluateRagAuthorization` decision type has no `sources`/`answer` field at all, and [server/application/ragQueryService.mjs](../../server/application/ragQueryService.mjs) never calls the source-lookup port (`getPermittedSources`) on the `DENY` branch — verified by a unit test that makes that port throw if invoked on `DENY`.
- **Role-based answer text (not an ACL decision):** on `ALLOW`, `role === 'auditor'` receives a different fixed answer string than every other role (including the default `'grc'`) — this is purely cosmetic text selection; `role` plays no part in the ALLOW/DENY decision itself.
- **State transitions:** none.
- **Audit side effects:** exactly one `RAG` audit event per call — `('RAG','Restricted source request denied','DENIED')` on `DENY`, `('RAG','Permitted synthetic knowledge question','ALLOWED')` on `ALLOW`.
- **Authorization assumptions:** `role` is unauthenticated and is never used for the authorization decision, only for answer-text selection.
- **Synthetic/simulated limitations:** no Snowflake/Cortex retrieval, no vector store, no LLM/Bedrock call anywhere in this path; the two "permitted sources" are hardcoded fixtures in [server/adapters/localRagKnowledgeAdapter.mjs](../../server/adapters/localRagKnowledgeAdapter.mjs), not a real document registry; there is no source-level authorization system — see GAP entries below.
- **Source/tests:** [server/domain/ragAuthorization.mjs](../../server/domain/ragAuthorization.mjs), [server/application/ragQueryService.mjs](../../server/application/ragQueryService.mjs), [server/adapters/localRagKnowledgeAdapter.mjs](../../server/adapters/localRagKnowledgeAdapter.mjs), [server/contracts/ragContract.mjs](../../server/contracts/ragContract.mjs); `tests/ragApi.test.mjs`, `tests/ragAuthorizationDomain.test.mjs`, `tests/ragQueryService.test.mjs`, `tests/localRagKnowledgeAdapter.test.mjs`, `tests/ragContract.test.mjs`.

---

## 8. POST /api/approval

**Purpose:** Records an Approval Inbox review decision (approve or reject) made by a demo "approver" persona.

- **Method/path:** `POST /api/approval`
- **Input DTO:** `{ role: unknown, approve: unknown }`, read directly off the body with **no coercion** ([server/contracts/approvalContract.mjs](../../server/contracts/approvalContract.mjs) `parseApprovalRequest`).
- **Approval demo-role validation:** `role !== 'approver'` (strict equality) → `403`, regardless of `approve`. This also fails closed on a missing, non-string, or any other role value (`'business-owner'`, `'grc-analyst'`, `'auditor'`, etc.).
- **Decision:** `approve === true` (strict) → `APPROVED_DEMO`; any other value — missing, `false`, or a truthy non-boolean like `'true'`/`1`/`[]`/`{}` — → `REJECTED`, never `APPROVED_DEMO`.
- **Approval null-body behavior:** a literal JSON `null` body throws when `.role` is read off it inside `parseApprovalRequest` (deliberately not guarded, matching the RAG contract's pattern) — caught by the shared top-level handler, producing `400 {"error":"Invalid request body"}`. This is a different, uncataloged error path from the `403` role-rejection case.
- **Response DTO on success:**
  ```json
  { "approvalStatus": "APPROVED_DEMO" }
  ```
  or `{ "approvalStatus": "REJECTED" }`.
- **Success status:** `200`.
- **Error status:** `403` — `APPROVAL_UNAUTHORIZED_ROLE`, `"Independent approver role required"`.
- **State transitions:** `approvalStatus` is written **only** on an authorized outcome (role check passed); an unauthorized (`403`) request never mutates state. **No idempotency guard exists** — a later authorized submission always overwrites whatever status an earlier one produced; repeatedly submitting `approve:true` then `approve:false` leaves the state at `REJECTED` (the last call wins).
- **Audit side effects:** exactly one `APPROVAL` audit event, **only on an authorized outcome**, description `"Review decision: <approvalStatus>"`, outcome `DENIED` if `REJECTED` else `ALLOWED`. An unauthorized request never writes an audit event.
- **Authorization assumptions:** `role === 'approver'` is a client-supplied, unauthenticated string with no session/signature behind it — identical in nature to the agent-resolve role check. No independently verified separation of duties exists (the endpoint does not check who proposed the item under review versus who is approving it), and the decision is not bound to any system/model version or policy snapshot.
- **Synthetic/simulated limitations:** no durable or signed approval record; `approvalStatus` is a single in-memory value with no cryptographic signature, no version history, and no replay/expiry policy at all.
- **Source/tests:** [server/domain/approvalAuthorization.mjs](../../server/domain/approvalAuthorization.mjs), [server/application/approvalGovernanceService.mjs](../../server/application/approvalGovernanceService.mjs), [server/adapters/inMemoryApprovalStatusStore.mjs](../../server/adapters/inMemoryApprovalStatusStore.mjs), [server/contracts/approvalContract.mjs](../../server/contracts/approvalContract.mjs); `tests/approvalApi.test.mjs`, `tests/approvalAuthorizationDomain.test.mjs`, `tests/approvalGovernanceService.test.mjs`, `tests/inMemoryApprovalStatusStore.test.mjs`, `tests/approvalContract.test.mjs`.

---

## 9. POST /api/monitor/trigger

**Purpose:** Unconditionally raises a fixed synthetic monitoring alert and logs a fixed audit description — a "button," not a detector.

- **Method/path:** `POST /api/monitor/trigger`
- **Monitoring request-body acceptance:** this route **never reads any field** from the request body. Any body — empty object, arbitrary object, or a literal JSON `null` — produces the identical result. `validateMonitorTriggerRequest()` always returns `{ok:true}` and takes no argument from the actual body.
- **Input DTO:** none (structurally — there is nothing to validate).
- **Response DTO (always identical):**
  ```json
  { "alertRaised": true, "description": "Model configuration changed; governance reassessment required" }
  ```
- **Monitoring unconditional trigger:** there is no branching logic of any kind. Every successful call returns the exact same response object; no comparison against `systems`/`evidence` or any other state is ever made. **No actual observation of any control, model, or configuration change occurs anywhere in this repository.** The response text is a label describing what a human should do next, not a record of a reassessment that ran.
- **Success status:** `200`, unconditionally for any syntactically valid JSON body (including literal `null` — this route is the one exception among the five POST routes where a `null` body does **not** throw, because no field is ever read off it).
- **Error statuses:** none — `MONITOR_ERROR_CATALOG` is intentionally empty. A syntactically invalid (non-parseable) JSON body still returns the shared `400 {"error":"Invalid request body"}`, but that failure occurs in the upstream `body()`-parsing stage before this route is ever reached, not inside this route's own logic.
- **Monitoring repeated-trigger behavior:** calling this endpoint again after it has already fired does not error, does not change the response, and does not skip the audit write — it appends another identical-shaped audit event every time. There is no idempotency guard, no deduplication, and no rate limit.
- **State transitions:** `alertRaised` is set unconditionally to `true` on every call. **There is no logic anywhere that ever resets it back to `false`.**
- **Audit side effects:** exactly one `MONITOR` audit event per call, description `"Material model/configuration change detected"` (distinct literal text from the response's `description` field — the two are separate fixed strings, both preserved exactly), outcome `REVIEW`. This grows unbounded across repeat triggers.
- **Authorization assumptions:** none at all.
- **Synthetic/simulated limitations:** no real telemetry/APM integration, no polling loop, no scheduled job, no event subscription; "governance reassessment required" names a future human action, not a thing this endpoint performed.
- **Source/tests:** [server/domain/monitoringAuthorization.mjs](../../server/domain/monitoringAuthorization.mjs), [server/application/monitoringGovernanceService.mjs](../../server/application/monitoringGovernanceService.mjs), [server/adapters/inMemoryAlertStateStore.mjs](../../server/adapters/inMemoryAlertStateStore.mjs), [server/contracts/monitorContract.mjs](../../server/contracts/monitorContract.mjs); `tests/monitorApi.test.mjs`, `tests/monitoringAuthorizationDomain.test.mjs`, `tests/monitoringGovernanceService.test.mjs`, `tests/inMemoryAlertStateStore.test.mjs`, `tests/monitorContract.test.mjs`.

---

## Consolidated error catalog

Four distinct error sources exist in this API. None of them return a stable machine-readable error code in the HTTP response body today — only an `{error: "<message>"}` string. The internal catalog codes (`RISK_INVALID_REQUEST`, `AGENT_STALE_DECISION`, etc.) shown below are **source-code identifiers only**; they are never serialized into the client-visible response.

### 1. Contract-level validation errors (rejected before the domain/application layer runs)

| Catalog code | Endpoint | HTTP status | Response body | Condition | Test reference |
|---|---|---|---|---|---|
| `RISK_INVALID_REQUEST` | `POST /api/risk/evaluate` | 400 | `{"error":"systemId is required and must be a non-empty string."}` | `systemId` missing, non-string, or empty/whitespace after trim | `tests/riskContract.test.mjs` |
| `AGENT_INVALID_AMOUNT` | `POST /api/agent/propose` | 400 | `{"error":"Amount must be between 0 and 100000"}` | `Number(amount)` is non-finite, `< 0`, or `> 100000` | `tests/agentContract.test.mjs` |
| `RAG_INVALID_REQUEST` | `POST /api/rag/query` | 400 | `{"error":"Query required"}` | Query is empty/whitespace-only after 600-char truncation | `tests/ragContract.test.mjs` |

### 2. Application/domain decision rejections (request shape was valid; the decision itself was denied/unauthorized)

| Catalog code | Endpoint | HTTP status | Response body | Condition | Test reference |
|---|---|---|---|---|---|
| `RISK_SYSTEM_NOT_FOUND` | `POST /api/risk/evaluate` | 404 | `{"error":"System not found"}` | Well-typed `systemId` not in the registered fixture list | `tests/riskEvaluationService.test.mjs` |
| `AGENT_NO_PENDING_ACTION` | `POST /api/agent/resolve` | 409 | `{"error":"No action is pending"}` | No action currently pending (incl. replay of an already-resolved decision) | `tests/agentAuthorizationDomain.test.mjs` |
| `AGENT_STALE_DECISION` | `POST /api/agent/resolve` | 409 | `{"error":"Decision is stale"}` | Submitted `decisionId` ≠ current pending id | `tests/agentAuthorizationDomain.test.mjs` |
| `AGENT_UNAUTHORIZED_ROLE` | `POST /api/agent/resolve` | 403 | `{"error":"Independent approver role is required in demo"}` | `role !== 'approver'` (checked after id-staleness) | `tests/agentAuthorizationDomain.test.mjs` |
| `APPROVAL_UNAUTHORIZED_ROLE` | `POST /api/approval` | 403 | `{"error":"Independent approver role required"}` | `role !== 'approver'` | `tests/approvalAuthorizationDomain.test.mjs` |

### 3. Shared HTTP-level parsing/transport errors (handled uniformly in `server/index.mjs`, not by any contract module)

| Condition | HTTP status | Response body | Applies to | Source |
|---|---|---|---|---|
| CORS origin not in the allow-list | 403 | `{"error":"Origin not permitted"}` | Every `/api/*` route | [server/index.mjs:82](../../server/index.mjs#L82) |
| Request body is not valid JSON (unparseable) | 400 | `{"error":"Invalid request body"}` | Every POST route | [server/index.mjs:87](../../server/index.mjs#L87) |
| Request body exceeds 8192 bytes | 400 | `{"error":"Invalid request body"}` | Every POST route (indistinguishable from a JSON-parse failure at the response level) | [server/index.mjs:41](../../server/index.mjs#L41), [server/index.mjs:87](../../server/index.mjs#L87) |
| Request body is the literal JSON `null`, and the route's contract reads a field off it without a null guard | 400 | `{"error":"Invalid request body"}` | `POST /api/rag/query`, `POST /api/approval` (**not** `/api/agent/propose`, `/api/agent/resolve`, or `/api/monitor/trigger`, which tolerate `null`/empty bodies by construction) | [server/index.mjs:87](../../server/index.mjs#L87) |
| Unknown path under `/api/` | 404 | `{"error":"API route not found"}` | Any unmatched route | [server/index.mjs:76](../../server/index.mjs#L76) |

**This error path is a byproduct of the shared top-level `try/catch`, not a dedicated null-body validator.** It is the same catch block that handles genuinely malformed JSON, so a `null` body, an over-large payload, and unparseable JSON are all reported with the identical generic message — the client cannot distinguish these three causes from the response alone.

### 4. Unexpected application failures (not currently reachable via any documented request shape)

No endpoint currently has a reachable path that throws an unhandled exception from inside the domain/application layer itself (every injected port in the current wiring is a simple in-memory function that cannot fail). If one did, the same shared top-level `catch` in `server/index.mjs` would convert it to the identical `400 {"error":"Invalid request body"}` response as a parsing failure — which would be a **misleading status/message for a 5xx-class failure**. This is disclosed as a design characteristic, not fixed in this task (fixing it would change existing HTTP behavior, which is out of scope for P01-T04-S6-B).

**No new stable machine-readable error codes are introduced by this document.** The API continues to return only `{error: "<message>"}` strings, as implemented.

---

## Request/Response DTO coverage

**Updated by P01-T04-S6-D.** A new canonical, compiler-checked DTO module, [server/contracts/apiContracts.d.ts](../../server/contracts/apiContracts.d.ts), now exists and is wired into a real `tsc` program via [tsconfig.server.json](../../tsconfig.server.json) (`allowJs`/`checkJs`/`strict`, scoped to the five contract modules and the five application services, run as `npm run typecheck:server`). There are **six** POST endpoints in this API (`risk/evaluate`, `agent/propose`, `agent/resolve`, `rag/query`, `approval`, `monitor/trigger`), but only **five** contract `.mjs` modules and **five** application services — `agentContract.mjs`/`agentGovernanceService.mjs` each cover both `agent/propose` and `agent/resolve`, so six endpoints do not mean six separate contract or application modules. This closes the server-side half of the "static DTO typing" gap named below for all six POST endpoints: their request validators' and application services' existing JSDoc `@param`/`@returns` annotations now reference these shared interfaces instead of ad hoc inline shapes, and `tsc` genuinely verifies the real implementation code against them — not merely an unused type file. [tests/serverContractsTypecheck.test.mjs](../../tests/serverContractsTypecheck.test.mjs) spawns that exact `tsc` invocation as a regression test, included in `npm run test:api`. Wiring this up surfaced and fixed two real pre-existing defects, neither a behavior change: three domain modules' multi-line union `@typedef`s never parsed correctly (a comment-only syntax fix restores the intended type), and one `pending` object literal in `agentGovernanceService.mjs` widened its `status` field from the literal `'PENDING'` to `string` without an explicit type annotation (fixed with a JSDoc `@type` cast, not a logic change). Neither defect was previously reachable by any typechecker, because `server/` was outside every tsconfig's `include` before this task.

**This does not add server-side runtime response validation** (see the four-way distinction below) — only new compile-time (JSDoc + `tsc`) typing of the request validators' and application services' existing runtime behavior.

| Endpoint | Static DTO typing | Runtime request validation | Runtime response validation | Response DTO (frontend) |
|---|---|---|---|---|
| `GET /api/health` | Missing | N/A (no fields) | N/A | **Missing** — no `.d.mts`/JSDoc type anywhere; literal object in `server/index.mjs` |
| `GET /api/state` | Missing (server-side) | N/A (no fields) | N/A | **Complete** — `StateResponse` in [src/stateClient.d.mts](../../src/stateClient.d.mts), with a runtime type guard (`isStateResponse`) |
| `GET /api/audit/export` | Missing | N/A (no fields) | N/A | **Missing** — no `.d.mts`/JSDoc type anywhere; literal object in `server/index.mjs` |
| `POST /api/risk/evaluate` | **Compiler-checked** — `RiskEvaluateRequest`/`RiskEvaluateResponse` in `apiContracts.d.ts`, referenced from [server/contracts/riskContract.mjs](../../server/contracts/riskContract.mjs) and [server/application/riskEvaluationService.mjs](../../server/application/riskEvaluationService.mjs), verified by `npm run typecheck:server` | Real, enforced (unchanged) | Frontend-only (unchanged) | **Complete** — `RiskEvaluationResponse` in [src/riskClient.d.mts](../../src/riskClient.d.mts) |
| `POST /api/agent/propose` | **Compiler-checked** — `AgentProposeRequest`/`AgentProposeResponse`, referenced from `agentContract.mjs`/`agentGovernanceService.mjs` | Real, enforced (unchanged) | Frontend-only (unchanged) | **Complete** — `AgentProposeResponse` in [src/agentClient.d.mts](../../src/agentClient.d.mts) |
| `POST /api/agent/resolve` | **Compiler-checked** — `AgentResolveRequest`/`AgentResolveResponse`, referenced from `agentContract.mjs`/`agentGovernanceService.mjs` | Never rejects at the parse stage (unchanged) | Frontend-only (unchanged) | **Complete** — `AgentResolveResponse` in [src/agentClient.d.mts](../../src/agentClient.d.mts) |
| `POST /api/rag/query` | **Compiler-checked** — `RagQueryRequest`/`RagQueryResponse`, referenced from `ragContract.mjs`/`ragQueryService.mjs` | Real, enforced (unchanged) | Frontend-only (unchanged) | **Complete** — `RagQueryResponse` in [src/ragClient.d.mts](../../src/ragClient.d.mts) |
| `POST /api/approval` | **Compiler-checked** — `ApprovalRequest`/`ApprovalResponse`, referenced from `approvalContract.mjs`/`approvalGovernanceService.mjs` | Never rejects at the parse stage (unchanged) | Frontend-only (unchanged) | **Complete** — `ApprovalResponse` in [src/approvalClient.d.mts](../../src/approvalClient.d.mts) |
| `POST /api/monitor/trigger` | **Compiler-checked** (response only — no request field exists to type) — `MonitorTriggerResponse`, referenced from `monitoringGovernanceService.mjs` | N/A — always accepts (unchanged) | Frontend-only (unchanged) | **Complete** — `MonitorTriggerResponse` in [src/monitorClient.d.mts](../../src/monitorClient.d.mts) |

**Pattern after S6-D:** all **six** POST endpoints now have a genuinely compiler-checked static DTO on the server (both request and response, via `apiContracts.d.ts` + `checkJs`), in addition to the pre-existing real runtime request validation and the pre-existing frontend-only compile-time response typing. That compiler coverage is delivered through **five** contract modules and **five** application services (not six of either — `agent/propose` and `agent/resolve` share one contract module and one application service each), each scoped explicitly by file list in `tsconfig.server.json`. `server/` as a whole remains plain JavaScript and outside `tsconfig.json`/`tsconfig.test.json` (the frontend typecheck used by `npm run build`) — only those ten files (five contract modules, five application services) plus `apiContracts.d.ts` are covered by the new, narrowly-scoped `tsconfig.server.json`. **Not all nine routes are typechecked**: `GET /api/health`, `GET /api/state`, and `GET /api/audit/export` remain untyped on the server side (see the DTO-coverage table above, where each is marked "Missing" or "N/A"), because no frontend screen calls them through a dedicated client wrapper and because this task's scope is the six existing POST endpoints' contract modules, not new DTO coverage for GET routes that have none today. Declaring a GET response type in `apiContracts.d.ts` (`HealthResponse`, `StateResponse`, `AuditExportResponse`, present "for completeness" per the S6-D checkpoint narrative) does not mean that route's implementation is compiler-checked against it — none of the three GET handlers in `server/index.mjs` is wired into `tsconfig.server.json`'s `include` list, so none is actually typechecked.

### OpenAPI decision

**No OpenAPI document is produced in this task.** Rationale:

- The existing `.mjs` validator + JSDoc pattern (established in P01-T04-S1 and repeated unchanged through S5) is already the authoritative, enforced contract — an OpenAPI document would be a second, parallel description of the same nine routes with no automatic guarantee of staying in sync, and no tooling in this repository currently generates or validates one against the other.
- This task's own instructions are explicit that OpenAPI must not be generated automatically or speculatively "merely to increase deliverable count," and must only be added if an authoritative requirement calls for it or it provides a clear, dependency-free completeness benefit. The authoritative RN04 text is unavailable (see the note at the top of this document), so no such requirement can be confirmed.
- Nine routes, no nested/polymorphic schemas, and no external API consumer currently exist for this synthetic demo — a hand-authored Markdown contract (this document) already gives complete, verified-accurate endpoint-by-endpoint coverage without introducing a new schema-validation framework or dependency, consistent with the project's stated preference for the smallest coherent artifact.

**Why Markdown is sufficient for this checkpoint:** this document is cross-referenced directly against the actual route declarations and the five extracted contract modules, so it can be kept accurate by inspection without a generator. The runtime `.mjs` validators remain the sole authoritative enforcement point regardless of what this document says.

**When OpenAPI should be introduced:** once (a) a real external consumer (a second frontend, a partner integration, or a generated SDK) needs a machine-readable contract, or (b) the authoritative RN04/canonical reference text becomes available and explicitly requires it. At that point, the additional acceptance criteria should include: schema validation wired into CI (not just documentation), the OpenAPI document checked for drift against the actual `server/contracts/*.mjs` validators (e.g., via a contract test), and a decision on whether to move the server into TypeScript (`allowJs`/`checkJs` or a full `.ts` conversion) so the OpenAPI types and the runtime types can share a single source of truth.

---

## Shared HTTP-level error handling (reference)

Every `/api/*` request passes through one shared pipeline in [server/index.mjs](../../server/index.mjs) before any route-specific logic runs:

1. **CORS gate:** the request's `Origin` header is checked against an explicit allow-list (`localhost:5173`/`127.0.0.1:5173` plus any `CORS_ORIGIN` env values). A disallowed origin gets `403 {"error":"Origin not permitted"}` before the body is even read. No wildcard origin is ever accepted.
2. **Preflight:** `OPTIONS` requests get `204` with no body.
3. **Body parsing:** `POST` bodies are read up to 8192 bytes and `JSON.parse`d; an empty body parses to `{}`. Any throw here (oversized payload, invalid JSON, or a route's own contract module throwing on a `null` body) is caught by one shared `try/catch` around the entire `route(...)` call and converted to `400 {"error":"Invalid request body"}` — this is the single mechanism documented route-by-route above as "null-body behavior" and "malformed JSON handling."
4. **Routing:** an unmatched path under `/api/` returns `404 {"error":"API route not found"}`.

This pipeline is unchanged by any of the P01-T04-S1–S5 extractions — all five slices replaced only the route-specific inline logic, not this shared wrapper.
