# Agent Actions — Technical Design

## 1. Component architecture

```mermaid
flowchart LR
    subgraph Frontend["src/App.tsx"]
        UI["page==='agent' render block\n(App.tsx:119)"]
        Propose["propose()\n(App.tsx:79)"]
        Resolve["resolve()\n(App.tsx:98)"]
        Reconcile["reconcileStaleDecision()\n(App.tsx:85-96)\nretryReconcile()\n(App.tsx:97)"]
    end
    subgraph Backend["server/"]
        Route["server/index.mjs\n/api/agent/propose, /api/agent/resolve\n(index.mjs:58-68)"]
        Contract["agentContract.mjs\nvalidateAgentProposeRequest\nparseAgentResolveRequest"]
        Service["agentGovernanceService.mjs\nproposeMockAction / resolvePendingAction"]
        Domain["agentAuthorization.mjs\nevaluateMockAgentProposal\nevaluateMockAgentResolution"]
        Store["inMemoryAgentPendingStore.mjs\ngetPending / setPending"]
        Audit["recordAudit (log, index.mjs:32)"]
    end
    UI --> Propose --> Route
    UI --> Resolve --> Route
    Resolve -. "on HTTP 409" .-> Reconcile
    Reconcile -->|"GET /api/state"| Route
    Route --> Contract --> Service
    Service --> Domain
    Service --> Store
    Service --> Audit
```

No real tool is ever reachable from this slice — there is no node in this diagram that calls a
payment, refund, or external API.

## 2. Source-code ownership / file paths

| File | Role |
|---|---|
| [`server/domain/agentAuthorization.mjs:62-74`](../../server/domain/agentAuthorization.mjs#L62-L74) | `evaluateMockAgentProposal` — pure threshold decision |
| [`server/domain/agentAuthorization.mjs:103-119`](../../server/domain/agentAuthorization.mjs#L103-L119) | `evaluateMockAgentResolution` — pure resolution-authorization decision, exact precedence |
| [`server/domain/agentAuthorization.mjs:24-47`](../../server/domain/agentAuthorization.mjs#L24-L47) | `AGENT_PROPOSAL_EFFECT`, `AGENT_AUTONOMY_LIMITS`, `AGENT_RESOLUTION_REJECTION`, `AGENT_RESOLUTION_EFFECT`, `DEMO_APPROVER_ROLE` constants |
| [`server/application/agentGovernanceService.mjs:21-69`](../../server/application/agentGovernanceService.mjs#L21-L69) | `createAgentGovernanceService` — orchestrates domain + ports |
| [`server/application/agentGovernanceService.mjs:27-44`](../../server/application/agentGovernanceService.mjs#L27-L44) | `proposeMockAction` |
| [`server/application/agentGovernanceService.mjs:50-67`](../../server/application/agentGovernanceService.mjs#L50-L67) | `resolvePendingAction` |
| [`server/application/agentGovernanceService.mjs:12`](../../server/application/agentGovernanceService.mjs#L12) | `MOCK_REFUND_TOOL_NAME = 'mock_refund'` |
| [`server/adapters/inMemoryAgentPendingStore.mjs:14-23`](../../server/adapters/inMemoryAgentPendingStore.mjs#L14-L23) | `createInMemoryAgentPendingStore` — single-slot adapter |
| [`server/contracts/agentContract.mjs:11-32`](../../server/contracts/agentContract.mjs#L11-L32) | `AGENT_ERROR_CATALOG` |
| [`server/contracts/agentContract.mjs:47-54`](../../server/contracts/agentContract.mjs#L47-L54) | `validateAgentProposeRequest` |
| [`server/contracts/agentContract.mjs:65-72`](../../server/contracts/agentContract.mjs#L65-L72) | `parseAgentResolveRequest` |
| [`server/index.mjs:34-35`](../../server/index.mjs#L34-L35) | Wiring: `agentPendingStore`, `agentGovernanceService` construction (`generateDecisionId` shares the audit-event `counter`) |
| [`server/index.mjs:58-62`](../../server/index.mjs#L58-L62) | `POST /api/agent/propose` route |
| [`server/index.mjs:63-68`](../../server/index.mjs#L63-L68) | `POST /api/agent/resolve` route |
| [`src/App.tsx:60`](../../src/App.tsx#L60) | Frontend state hooks: `amount`, `reason`, `decision`, `pending`, `staleDecisionId`, `proposeBusy`, `resolveBusy`, `agentError` |
| [`src/App.tsx:79`](../../src/App.tsx#L79) | `propose()` |
| [`src/App.tsx:85-96`](../../src/App.tsx#L85-L96) | `reconcileStaleDecision(staleId)` |
| [`src/App.tsx:97`](../../src/App.tsx#L97) | `retryReconcile()` |
| [`src/App.tsx:98`](../../src/App.tsx#L98) | `resolve(allow)` |
| [`src/App.tsx:119`](../../src/App.tsx#L119) | `page==='agent'` render block (form, decision panel, pending/stale cards) |

## 3. Frontend component structure

No separate `Agent`/`Propose` component exists — everything is inline JSX inside the single-file
`App()` component, gated on `page==='agent'` ([`src/App.tsx:119`](../../src/App.tsx#L119)).

Relevant state hooks (all declared in the single `useState` chain at
[`src/App.tsx:60`](../../src/App.tsx#L60)):

| Hook | Type | Purpose |
|---|---|---|
| `amount` | `number` | Current refund-amount input value |
| `reason` | `string` | Free-text justification (sent in the request body but not consulted by any backend decision — see §5) |
| `decision` | `AgentDecision \| null` | Last propose/resolve outcome shown in the Policy decision panel |
| `pending` | `AgentPending \| null` | Current pending action mirrored from the backend |
| `staleDecisionId` | `string \| null` | Set when a resolve attempt is rejected as stale (409); drives which pending-card variant renders |
| `proposeBusy` / `resolveBusy` | `boolean` | Button busy/disabled state, paired with `proposeLock`/`resolveLock` refs to prevent double-submit |
| `agentError` | `string` | Last backend-rejected propose/resolve message, rendered as the `⚠` banner |

**Stale-decision reconciliation state machine** (the one genuinely implemented reliability
behavior in this module):

1. `resolve(allow)` ([`src/App.tsx:98`](../../src/App.tsx#L98)) calls `POST /api/agent/resolve`.
   On any non-OK outcome it sets `agentError`. **Specifically on HTTP 409** it additionally calls
   `setStaleDecisionId(staleId)` and awaits `reconcileStaleDecision(staleId)`.
2. `reconcileStaleDecision(staleId)` ([`src/App.tsx:85-96`](../../src/App.tsx#L85-L96)) re-fetches
   `GET /api/state` and classifies the result:
   - If classification succeeds (`classified.source==='api'`): it conditionally replaces `pending`
     with the refreshed value **only if** the current `pending.decisionId` still equals `staleId`
     (`setPending(prev=>(prev&&prev.decisionId===staleId)?refreshed:prev)`) — this guards against a
     slow/late reconciliation clobbering a newer pending action that arrived in the meantime. It
     clears `staleDecisionId` under the same guard.
   - If classification fails (backend unreachable or malformed payload): it never mutates
     `pending` or `staleDecisionId`, and shows "Could not verify current decision state with the
     backend. Use Refresh state to try again." — the stale state persists until a reconciliation
     actually succeeds; nothing is ever fabricated as resolved.
3. `retryReconcile()` ([`src/App.tsx:97`](../../src/App.tsx#L97)) is the handler behind the
   "Refresh state" button. It is a no-op unless `pending` exists, no other resolve/reconcile call
   is in flight (`resolveLock.current` false), and `staleDecisionId === pending.decisionId` — i.e.
   it only re-triggers reconciliation for the exact decision currently flagged stale.
4. The render block ([`src/App.tsx:119`](../../src/App.tsx#L119)) branches on
   `staleDecisionId===pending.decisionId`: true renders the "Decision state unverified" card with
   only a "Refresh state" button; false renders the normal "Action is awaiting approval" card with
   Approve/Deny.

This state machine never fabricates an `APPROVED`/`DENIED` outcome or an audit success record on
reconciliation — it only ever applies a structurally validated backend state (comment,
[`src/App.tsx:80-84`](../../src/App.tsx#L80-L84)).

## 4. Backend routes and API contract

Full request/response shapes, validation, thresholds, status codes, and state-transition rules
are documented authoritatively in
[API_CONTRACTS.md §5 — `POST /api/agent/propose`](../architecture/API_CONTRACTS.md#5-post-apiagentpropose)
and
[§6 — `POST /api/agent/resolve`](../architecture/API_CONTRACTS.md#6-post-apiagentresolve)
and are **not duplicated here**. Route wiring only:
[`server/index.mjs:58-62`](../../server/index.mjs#L58-L62) (propose),
[`server/index.mjs:63-68`](../../server/index.mjs#L63-L68) (resolve).

## 5. Domain services and business rules

**Proposal thresholds** ([`evaluateMockAgentProposal`](../../server/domain/agentAuthorization.mjs#L62-L74)):
amount `<= 100` → `ALLOW`; `100 < amount <= 500` → `REQUIRE_APPROVAL`; `amount > 500` → `DENY`.
A missing/non-numeric/non-finite/negative amount fails closed to `DENY` (defense in depth — the
HTTP contract already rejects those with 400 first, so this path is unreachable via the current
API, but the domain function does not trust that).

**Resolution authorization — exact precedence**
([`evaluateMockAgentResolution`](../../server/domain/agentAuthorization.mjs#L103-L119), checked in
this order, documented in the function's own docstring at lines 88-98):

1. **No pending action** (`pendingDecisionId === null`) → rejected `NO_PENDING_ACTION`. Checked
   first, regardless of role or `allow`.
2. **Stale/replayed decision id** (`submittedDecisionId !== pendingDecisionId`) → rejected
   `STALE_DECISION`. Checked second — a stale id is reported as stale even if the role is also
   invalid (proven by `tests/agentAuthorizationDomain.test.mjs`, "decision precedence: a stale id
   is rejected as stale even when the role is also invalid"). This same check is how replay of an
   already-resolved decision is caught: resolution clears `pending` to `null` on success, so a
   second resolve attempt with the same id lands on step 1 (`NO_PENDING_ACTION`), not step 2.
3. **Unauthorized role** (`role !== 'approver'`) → rejected `UNAUTHORIZED_ROLE`. Checked only
   after the id is confirmed current.
4. **Otherwise:** `allow === true` (strict) → `APPROVED`; anything else (including a truthy
   non-boolean like the string `'true'`) → `DENIED`.

**Single-pending-slot rule**
([`proposeMockAction`](../../server/application/agentGovernanceService.mjs#L27-L44)): every
successful proposal calls `setPending(pendingRecord)` unconditionally — a new proposal always
replaces whatever was previously pending, including an unresolved `REQUIRE_APPROVAL` action.
Proven by `tests/agentGovernanceService.test.mjs`, "a new proposal always replaces whatever was
previously pending, even an unresolved one."

**`reason` is not a business rule input.** The textarea value is accepted by the frontend request
body shape but is not part of `validateAgentProposeRequest`'s parsed output and is never read by
any domain or application function — it is display/UX-only in this slice.

## 6. Data models

**Pending action record** (shared frontend/backend shape):
```ts
type PendingMockAction = {
  decisionId: string;   // e.g. "DEC-4101"
  amount: number;
  tool: string;          // always 'mock_refund' (MOCK_REFUND_TOOL_NAME)
  status: 'PENDING';
};
```

**Frontend decision type** ([`src/App.tsx:33`](../../src/App.tsx#L33)):
```ts
type AgentDecision = { decisionId: string; effect: string; reason: string };
```

**Propose response:** `{ decisionId, effect: 'ALLOW'|'REQUIRE_APPROVAL'|'DENY', reason, pending: PendingMockAction | null }`.
**Resolve response (success):** `{ effect: 'APPROVED'|'DENIED', executed: false, note: 'No real tool was executed' }`.
Full shapes: [`src/agentClient.d.mts`](../../src/agentClient.d.mts), cited from
[API_CONTRACTS.md](../architecture/API_CONTRACTS.md).

## 7. Persistence behavior

None. [`createInMemoryAgentPendingStore`](../../server/adapters/inMemoryAgentPendingStore.mjs#L14-L23)
holds exactly one pending-action slot (or `null`) in a closure variable — not a database, file, or
any durable store. A server restart resets it to `null`; it is not shared across processes. This
is an explicit, documented design choice matching "the pre-existing behavior where a new proposal
always replaces whatever was previously pending" (module docstring,
[`inMemoryAgentPendingStore.mjs:1-9`](../../server/adapters/inMemoryAgentPendingStore.mjs#L1-L9)).

## 8. Ports and adapters

| Port (injected dependency) | Adapter | Notes |
|---|---|---|
| `getPending` / `setPending` | [`createInMemoryAgentPendingStore`](../../server/adapters/inMemoryAgentPendingStore.mjs#L14-L23) | Single-slot pending-state port |
| `generateDecisionId` | `() => \`DEC-${++counter}\`` ([`server/index.mjs:35`](../../server/index.mjs#L35)) | **Shares the same incrementing `counter` as audit-event ids** — this is cosmetic only (both ids are drawn from one shared number sequence for convenience in this demo), not a security or correctness property; decision ids and audit-event ids can and do interleave in the same numeric space. |
| `recordAudit` | `log(type, description, outcome)` ([`server/index.mjs:32`](../../server/index.mjs#L32)) | Shared across every governance service in the server, not agent-specific |

No tool-invocation port exists — `mock_refund` is a string label on a decision object, never a
callable. P01-T04 explicitly declined to add an interface-only "tool port" because it would have
no permitted caller while real execution remains prohibited
([ADR-006](../architecture/adr/ADR-006-tool-execution-human-approval.md), "Current architecture
and verified limitations").

## 9. Auth/authz behavior

- **Propose:** no authorization assumptions at all — "proposing is unauthenticated and
  unrestricted" (`API_CONTRACTS.md` §5).
- **Resolve:** `role === 'approver'` is a strict string match against a client-supplied,
  unauthenticated request field. There is no session, token, signature, or real identity
  provider behind it — "anyone who can call this endpoint can claim this role" (`API_CONTRACTS.md`
  §6). This is the same unauthenticated-role pattern used by the Approval Inbox module.

## 10. Error handling / failure conditions

Full error catalog (codes, HTTP status, messages) is authoritative in
[API_CONTRACTS.md §5–6](../architecture/API_CONTRACTS.md#5-post-apiagentpropose) and is summarized,
not retyped, here:

| Code | Status | Trigger |
|---|---|---|
| `AGENT_INVALID_AMOUNT` | 400 | `Number(amount)` non-finite, `< 0`, or `> 100000` |
| `AGENT_NO_PENDING_ACTION` | 409 | No action pending (includes replay of an already-resolved decision) |
| `AGENT_STALE_DECISION` | 409 | Submitted `decisionId` ≠ current pending id |
| `AGENT_UNAUTHORIZED_ROLE` | 403 | `role !== 'approver'` (checked after id-staleness) |

Request-shape parsing: `validateAgentProposeRequest` rejects a malformed/out-of-range amount
before the domain layer ever runs; `parseAgentResolveRequest` **never rejects** — it coerces any
body shape into normalized fields (empty-string/false defaults), deferring all authorization
rejection to the domain/application precedence in §5
([`server/contracts/agentContract.mjs:56-72`](../../server/contracts/agentContract.mjs#L56-L72)).

**`Number(null) === 0` coercion quirk:** `validateAgentProposeRequest` computes
`Number(rawAmount)` ([`server/contracts/agentContract.mjs:49`](../../server/contracts/agentContract.mjs#L49))
before range-checking. Since `Number(null) === 0`, a request body of `{"amount": null}` passes
validation as a valid CAD 0 request (→ `ALLOW`), rather than being rejected as missing/invalid.
This is an explicit, disclosed defect carried through unchanged from pre-extraction behavior —
proven by `tests/agentContract.test.mjs`, "validateAgentProposeRequest coerces an explicit null
amount to 0 (Number(null) === 0)" — and tracked in `GAP_REGISTER.md` Section L and
`CURRENT_STATE_ARCHITECTURE.md` (M06 row, "known limitations"). It is **not** fixed by this
documentation task.

## 11. Audit behavior and Section M partial-failure risks

**Normal audit behavior:** `proposeMockAction` writes exactly one `AGENT` audit event per call
(description `"Mock refund CAD <amount> -> <effect>"`, outcome `DENIED`/`ALLOWED`/`REVIEW`).
`resolvePendingAction` writes exactly one `AGENT` audit event **only on a successful resolution**
(description `"Mock agent action <effect>"`, outcome `ALLOWED`/`DENIED`) — a rejected resolution
(409/403) writes no audit event at all.

**Both call sites have the opposite state/audit ordering, and both are disclosed, open
partial-failure risks — GAP_REGISTER.md Section M, an extension of GAP-007/GAP-008's root cause,
not a new GAP ID:**

- **`proposeMockAction` — state-before-audit** (same direction as GAP-007/GAP-008).
  [`server/application/agentGovernanceService.mjs:34`](../../server/application/agentGovernanceService.mjs#L34)
  (`setPending(pendingRecord)`) executes, then
  [line 41](../../server/application/agentGovernanceService.mjs#L41) (`recordAudit?.(...)`)
  executes immediately after, with no transactional wrapping between the two. **Failure mode:**
  if the audit port throws after the pending-state write already succeeded, a `REQUIRE_APPROVAL`
  pending action is left recorded with **no corresponding audit event** — a decision exists that
  nothing in the audit trail explains. Proven by
  `tests/agentGovernanceService.test.mjs`, "proposeMockAction: a thrown audit-recording port
  leaves the pending state already written (same partial-state class as GAP-007/GAP-008)", which
  asserts the thrown error propagates (no fabricated success) **and** that `store.getPending()`
  already reflects the written pending record before the throw.
- **`resolvePendingAction` — audit-before-state-clear** (the *inverse* order from GAP-007/GAP-008).
  [`server/application/agentGovernanceService.mjs:63`](../../server/application/agentGovernanceService.mjs#L63)
  (`recordAudit?.(...)`) executes, then
  [line 64](../../server/application/agentGovernanceService.mjs#L64) (`setPending(null)`)
  executes immediately after. **Failure mode (the opposite risk):** if the audit port throws, the
  pending action is **not** cleared — an unresolved pending action can be left stuck indefinitely,
  rather than a status silently advancing with no audit trail. Proven by
  `tests/agentGovernanceService.test.mjs`, "resolvePendingAction: a thrown audit-recording port
  propagates before clearing pending (inverse ordering from propose — pending is NOT cleared on
  this failure)", which asserts the thrown error propagates **and** that `store.getPending()` is
  still non-null afterward.

**Status:** neither ordering has been changed by any task to date. Both share GAP-007 (Approval–Audit
atomicity) and GAP-008 (Monitoring-trigger–Audit atomicity)'s existing **"Open — accepted as a
disclosed enterprise-readiness gap"** status and future resolution path (a real transactional or
compensating-action design addressing all affected call sites together, since they share one root
cause — two independently-injectable ports called in sequence with no atomicity guarantee between
them). The project owner's P01-T04 Foundation Acceptance Decision 6 explicitly accepted deferring
remediation of this Section M extension alongside GAP-007/GAP-008 — a decision to defer, not to
resolve (`GAP_REGISTER.md` Section O). No code was changed to fix either ordering; only
documentation and these narrowly-scoped regression tests were added.

## 12. Relevant tests

| File | Proves |
|---|---|
| [`tests/agentAuthorizationDomain.test.mjs`](../../tests/agentAuthorizationDomain.test.mjs) | Threshold boundaries (0, 100, 100.01, 500, 500.01, 750, 100000); invalid-amount fail-closed-to-DENY cases; resolution precedence (no-pending → stale → unauthorized-role → allow/deny), including that a stale id wins over an also-invalid role; a golden test with no cloud env vars and a `fetch` call that throws if ever invoked, confirming zero network/cloud dependency |
| [`tests/agentGovernanceService.test.mjs`](../../tests/agentGovernanceService.test.mjs) | End-to-end propose/resolve orchestration incl. single-slot replacement, replay-after-resolution rejected as `NO_PENDING_ACTION`, the two Section M audit-throw partial-failure tests (§11 above), and a test that `globalThis.fetch` throwing does not affect either function (no real tool execution) |
| [`tests/inMemoryAgentPendingStore.test.mjs`](../../tests/inMemoryAgentPendingStore.test.mjs) | Store starts `null`; `setPending`/`getPending` round-trip; `setPending(null)` clears; two store instances are independent |
| [`tests/agentContract.test.mjs`](../../tests/agentContract.test.mjs) | Amount validation incl. boundary values 0/100000, the `Number(null)===0` coercion quirk, numeric-string coercion, and that `parseAgentResolveRequest` never throws and never treats a truthy non-boolean `allow` as `true` |
| [`tests/agentApi.test.mjs`](../../tests/agentApi.test.mjs) | Full HTTP-level propose/resolve lifecycle against a live spawned server process, including the threshold boundaries and (per `API_CONTRACTS.md`) stale/replay/unauthorized-role precedence at the HTTP layer |

## 13. Known architectural limitations

- **No nonce/expiry protection.** Replay/stale protection is id-bound only; a pending decision has
  no TTL and remains resolvable indefinitely until superseded. This is the specific gap
  [ADR-006](../architecture/adr/ADR-006-tool-execution-human-approval.md) proposes to close next.
- **`decisionId` is id-bound only**, not cryptographically signed or nonce-protected — it is an
  opaque incrementing counter string (`DEC-<n>`), guessable/sequential, not a security token.
- **`Number(null) === 0` coercion quirk** (§10) — a disclosed, unfixed defect.
- **Unauthenticated `role`** (§9) — no real identity, session, or separation-of-duties enforcement
  beyond a client-supplied string.
- **No durable persistence** (§7) and **no transactional audit guarantee** (§11).

## 14. Related ADRs

[ADR-006 — Governed Tool/Action Execution & Human Approval Boundary](../architecture/adr/ADR-006-tool-execution-human-approval.md)
(**Status: ACCEPTED — OWNER APPROVED, architecture direction only; NOT IMPLEMENTED**) is the
ADR directly targeting this module. Summary of its accepted direction:

- **Immediate next step, approved, no dependency on anything else (Option 2):** add nonce/expiry
  protection to the existing mock without introducing any real tool-execution port — a pending
  decision would gain a generated nonce and a TTL; resolution would require both the matching
  decision id **and** an unexpired nonce. This closes the disclosed "nonce/expiry-protected" gap
  in CLAUDE.md's invariant without touching the "never real" boundary at all.
- **Real tool execution (Option 3) is a separate, explicitly-gated future milestone** that "must
  not begin before ADR-002 (trusted identity) is implemented" — real execution requires verified
  human approval (ADR-002), a signed action digest, nonce/expiry, and an explicit per-tool
  allowlist, and no specific first real tool has been named or approved.
- Explicitly rejected: dynamic/LLM-selected tool invocation (contradicts the platform's own
  invariant that it is "an enterprise AI governance platform, not an autonomous agent development
  platform").
- Disposition of owner decisions (2026-11-21): nonce/expiry hardening (Option 2) is **RESOLVED —
  approved as next step**; whether real execution (Option 3) is ever in scope is **OUTSTANDING —
  no tool named**; the ADR-002-before-Option-3 gating condition is **RESOLVED — confirmed**.

## 15. Technical extension considerations (backlog, not a commitment)

**Nonce/expiry hardening (per ADR-006 Option 2) would require, at minimum:**
- Extending the pending-action record with a server-generated nonce and an expiry timestamp.
- Extending `evaluateMockAgentResolution`'s precedence (§5) with a new, deliberately-ordered
  expiry check — ADR-006 explicitly flags that any implementation "must preserve or deliberately
  and visibly change" the existing 409-stale/409-no-pending precedence tested extensively in
  `tests/agentAuthorizationDomain.test.mjs`, not silently alter it.
- A new rejection code/message (e.g. an expired-decision case) added to `AGENT_ERROR_CATALOG` and
  `API_CONTRACTS.md`, plus a corresponding frontend UI state (likely a third pending-card variant
  alongside the normal and stale ones in §3).
- A regression test proving an expired resolution attempt is rejected, mirroring the existing
  stale-decision-id test pattern (ADR-006, "Validation and acceptance criteria").

**Real tool execution (per ADR-006 Option 3 / ADR-002 sequencing) would additionally require:**
- ADR-002 (trusted, verified human identity and separation of duties) implemented first — a hard
  precondition, not a parallel track.
- ADR-001 (durable persistence) for a non-replayable action/approval record, replacing today's
  in-memory single-slot store.
- ADR-008 (state/audit atomicity) so a real action's state change and its audit record cannot
  diverge — directly closing the Section M risk documented in §11.
- A real, allowlisted tool-execution port with a structurally-enforced per-tool allowlist (not
  merely a runtime policy check), and `executed:false`/"No real tool was executed" remaining true
  for every test until this option is separately approved and implemented as an explicit,
  reviewed behavior change — never incidental.

---
Last verified against source: 2026-11-21.
