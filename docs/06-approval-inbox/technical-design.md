# Approval Inbox — Technical Design

## 1. Component architecture

The Approval Inbox slice follows the same domain/application/adapter extraction pattern used by
the other P01-T04 slices: an HTTP route parses the request, hands it to an application service,
which runs a pure domain decision and then — only on an authorized outcome — writes through two
injected ports.

```mermaid
flowchart LR
  UI["src/App.tsx\npage==='approvals'\napprove()"] -->|"POST /api/approval\n{role, approve}"| Route["server/index.mjs\n/api/approval route"]
  Route --> Contract["approvalContract.mjs\nparseApprovalRequest"]
  Contract --> Service["approvalGovernanceService.mjs\nsubmitApprovalReview"]
  Service --> Domain["approvalAuthorization.mjs\nevaluateApprovalDecision"]
  Domain -->|"ok:false (403)"| Route
  Domain -->|"ok:true"| Service
  Service -->|"1: setApprovalStatus"| Store["inMemoryApprovalStatusStore.mjs"]
  Service -->|"2: recordAudit"| Audit["recordAudit port\n(log() in index.mjs)"]
  Service --> Route
  Route -->|"200 or 403"| UI
```

The domain module has no HTTP, database, network, filesystem, cloud-SDK, or environment
dependency and produces no side effects — it is a pure function from facts to an outcome. The
application service is the only layer that calls the injected ports, and it calls them in a fixed
order (`setApprovalStatus` then `recordAudit`) with no transactional wrapping between the two —
see Section 9.

## 2. Source-code ownership / file paths

| File | Role |
|---|---|
| [`server/domain/approvalAuthorization.mjs:59-71`](../../server/domain/approvalAuthorization.mjs#L59-L71) | `evaluateApprovalDecision` — pure role/approve decision logic |
| [`server/application/approvalGovernanceService.mjs:20-45`](../../server/application/approvalGovernanceService.mjs#L20-L45) | `createApprovalGovernanceService` / `submitApprovalReview` — orchestration |
| [`server/adapters/inMemoryApprovalStatusStore.mjs:13-22`](../../server/adapters/inMemoryApprovalStatusStore.mjs#L13-L22) | `createInMemoryApprovalStatusStore` — single in-memory status value adapter |
| [`server/contracts/approvalContract.mjs:15-33`](../../server/contracts/approvalContract.mjs#L15-L33) | `APPROVAL_ERROR_CATALOG`, `parseApprovalRequest` |
| [`server/index.mjs:37-38`](../../server/index.mjs#L37-L38) | Wiring: store + service construction, `recordAudit:log` |
| [`server/index.mjs:69-74`](../../server/index.mjs#L69-L74) | `POST /api/approval` route handler |
| [`src/App.tsx:63`](../../src/App.tsx#L63) | `personaLabel` map (persona display names) |
| [`src/App.tsx:99`](../../src/App.tsx#L99) | `approve(allow)` — client-side persona gate + API call + logging |
| [`src/App.tsx:111`](../../src/App.tsx#L111) | Persona `<select>` (`grc`/`approver`/`owner`/`auditor`) |
| [`src/App.tsx:117`](../../src/App.tsx#L117) | `page==='approvals'` render block — pending-item card, buttons, `cc-rules` separation-of-duties text |
| [`src/approvalClient.mjs:17-57`](../../src/approvalClient.mjs#L17-L57) | `isApprovalResponse`, `classifyApprovalOutcome` — frontend response validation |
| [`src/approvalClient.d.mts`](../../src/approvalClient.d.mts) | `ApprovalResponse`, `ApprovalOutcome` TypeScript types |

## 3. Frontend component structure

No separate `Approval`/`Inbox` component exists — the screen is inline JSX inside the single
`App()` function, gated on `page==='approvals'`
([`src/App.tsx:117`](../../src/App.tsx#L117)). Relevant state, all declared in the single
`useState` chain at [`src/App.tsx:60`](../../src/App.tsx#L60):

| Hook | Type | Purpose |
|---|---|---|
| `persona` | `string` | Current demo persona (`'grc'`\|`'approver'`\|`'owner'`\|`'auditor'`); sent verbatim as `role` |
| `approval` | `string` | Current approval status (`'PENDING'`\|`'APPROVED_DEMO'`\|`'REJECTED'`) |
| `approvalBusy` | `boolean` | Disables both buttons and shows "Submitting…" while a request is in flight |
| `approvalError` | `string` | Last classified failure message, shown in the `cc-info-strip` alert |
| `approvalLock` (`useRef`) | `boolean` | Re-entrancy guard preventing a second submission while one is in flight |

`approve(allow)` ([`src/App.tsx:99`](../../src/App.tsx#L99)):
```ts
async function approve(allow: boolean) {
  if (persona !== 'approver') { inform('Select Independent Approver to review'); return }
  if (approvalLock.current) return;
  approvalLock.current = true; setApprovalBusy(true); setApprovalError('');
  try {
    const outcome = await apiRequest<ApprovalResponse>('/approval', { role: persona, approve: allow });
    const classified = classifyApprovalOutcome(outcome);
    if (classified.ok) {
      const s = classified.result.approvalStatus;
      setApproval(s);
      log('APPROVAL', 'Governance approval marked ' + s, s === 'REJECTED' ? 'DENIED' : 'ALLOWED');
      inform('Review completed: ' + s)
    } else {
      setApprovalError(classified.message); inform(classified.message)
    }
  } finally { approvalLock.current = false; setApprovalBusy(false) }
}
```
Note the persona gate runs entirely client-side, before any network call — it is a UX
convenience, not an authorization boundary (Section 9).

## 4. Backend routes and API contract

`POST /api/approval` ([`server/index.mjs:69-74`](../../server/index.mjs#L69-L74)) is fully
documented in
[API_CONTRACTS.md, section 8 — `POST /api/approval`](../architecture/API_CONTRACTS.md#8-post-apiapproval)
and is not duplicated here. In summary, the route: parses the body with `parseApprovalRequest`
(no coercion), calls `approvalGovernanceService.submitApprovalReview`, and maps a rejection
outcome to the matching `APPROVAL_ERROR_CATALOG` entry's HTTP status/message, or returns the
service's success result at `200`.

## 5. Domain services and business rules

`evaluateApprovalDecision` ([`server/domain/approvalAuthorization.mjs:59-71`](../../server/domain/approvalAuthorization.mjs#L59-L71))
is a two-step precedence rule, not aggregate scoring:

```js
export function evaluateApprovalDecision(facts) {
  const role = facts?.role;
  const approve = facts?.approve;
  if (role !== DEMO_APPROVER_ROLE) {               // DEMO_APPROVER_ROLE === 'approver'
    return { ok: false, rejection: APPROVAL_REJECTION.UNAUTHORIZED_ROLE };
  }
  return {
    ok: true,
    approvalStatus: approve === true ? APPROVAL_DECISION_STATUS.APPROVED_DEMO
                                      : APPROVAL_DECISION_STATUS.REJECTED,
  };
}
```
1. If `role` is not the exact string `'approver'` — including `undefined`, any other string, or
   any non-string value — the review is rejected as `UNAUTHORIZED_ROLE` before `approve` is even
   inspected.
2. Only once the role check passes does `approve === true` (strict) decide `APPROVED_DEMO`;
   every other value, including a missing or truthy non-boolean `approve`, decides `REJECTED`.

The function is pure: no HTTP, database, network, filesystem, cloud-SDK, or environment access,
and no mutation of its input (verified by the "produces no side effects" and "golden
domain-isolation" unit tests — Section 12).

## 6. Data models

**Request** (`server/contracts/approvalContract.mjs:31-33`, read with no coercion):
```ts
{ role: unknown, approve: unknown }
```

**Success response** (`src/approvalClient.d.mts`):
```ts
interface ApprovalResponse { approvalStatus: 'APPROVED_DEMO' | 'REJECTED' }
```

**Error response** (403 only): `{ error: string }`, exact text from `APPROVAL_ERROR_CATALOG`
(Section 10).

## 7. Persistence behavior

None. `createInMemoryApprovalStatusStore` holds exactly one mutable `approvalStatus` string in a
closure, defaulting to `'PENDING'`
([`server/adapters/inMemoryApprovalStatusStore.mjs:13-22`](../../server/adapters/inMemoryApprovalStatusStore.mjs#L13-L22)).
It is not durable, not shared across processes, and resets to `'PENDING'` on every server
restart. There is **no idempotency guard**: `setApprovalStatus` unconditionally overwrites
whatever value was previously stored — a later authorized submission always wins over an earlier
one, with no check of the current value before writing.

## 8. Ports and adapters

Per [CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s "RN04 Ports
and Adapters matrix" row "Approval and monitoring state": `getApprovalStatus`/`setApprovalStatus`
are "real injected ports with working in-memory adapters. Not durable, not signed, not
multi-instance safe, and not atomic with their corresponding audit write (GAP-007)." The same
document's "Audit recording" row classifies `recordAudit` itself as "a genuine, working seam... in
memory and non-durable... the ordering relative to each port's primary state write is not atomic."

| Port | Shape | Adapter used in `server/index.mjs` |
|---|---|---|
| `getApprovalStatus` | `() => string` | `inMemoryApprovalStatusStore.getApprovalStatus` |
| `setApprovalStatus` | `(next: string) => void` | `inMemoryApprovalStatusStore.setApprovalStatus` |
| `recordAudit` | `(type, description, outcome?) => unknown` (optional call, `recordAudit?.(...)`) | `log` closure in `server/index.mjs` |

No Repository interface wraps these ports beyond the plain function-shape injection already
shown — this is the same minimal-port pattern used by the sibling monitoring/agent slices, not a
richer enterprise abstraction.

## 9. Auth/authz behavior

**This is not real authorization.** `role` is an unauthenticated, client-supplied string taken
directly from the request body — identical in nature to every other role check in this codebase
(`POST /api/agent/resolve`'s role gate). There is no session, token, or signature behind it: any
HTTP client can send `{"role":"approver","approve":true}` and receive an authorized outcome.
Specifically absent:
- No verified identity of any kind (no Cognito/OIDC/JWT validation anywhere in `server/`).
- No separation-of-duties check — the endpoint never compares the caller's identity against
  whoever proposed or owns the system under review.
- No binding of the decision to a specific system version, policy version, or evidence snapshot;
  `approvalStatus` is a bare status string with no accompanying version metadata.

[ADR-002](../architecture/adr/ADR-002-trusted-identity-authorization.md) names exactly this gap as
its subject (Section 14).

## 10. Error handling

| Case | HTTP status | Response body | Source |
|---|---|---|---|
| `role !== 'approver'` (missing, wrong, or non-string) | 403 | `{"error":"Independent approver role required"}` | `APPROVAL_ERROR_CATALOG.UNAUTHORIZED_ROLE` ([`server/contracts/approvalContract.mjs:16-21`](../../server/contracts/approvalContract.mjs#L16-L21)) |
| Literal JSON `null` body | 400 | `{"error":"Invalid request body"}` | Thrown when `.role` is read off `null` inside `parseApprovalRequest`; caught by the shared top-level handler — an uncataloged path distinct from the 403 case |
| Authorized, any `approve` value | 200 | `{"approvalStatus":"APPROVED_DEMO"|"REJECTED"}` | — |

The exact catalog code/message is `APPROVAL_UNAUTHORIZED_ROLE` /
`"Independent approver role required"` — see
[API_CONTRACTS.md §8](../architecture/API_CONTRACTS.md#8-post-apiapproval) for the authoritative
text (not retyped beyond the table above). The frontend's `classifyApprovalOutcome`
([`src/approvalClient.mjs:41-46`](../../src/approvalClient.mjs#L41-L46)) does **not** forward this
literal backend message to the UI — any HTTP-status failure (403 included) is collapsed to the
generic "The approval request was rejected. No approval decision was recorded."

## 11. Audit behavior and the GAP-007 atomicity issue

Exactly one `APPROVAL` audit event is recorded, and only on an authorized outcome:
```js
// server/application/approvalGovernanceService.mjs:35-40
setApprovalStatus(outcome.approvalStatus);
recordAudit?.(
  'APPROVAL',
  `Review decision: ${outcome.approvalStatus}`,
  outcome.approvalStatus === APPROVAL_DECISION_STATUS.REJECTED ? 'DENIED' : 'ALLOWED',
);
```
**The GAP-007 atomicity issue, in full.** `setApprovalStatus(...)` executes first and
unconditionally; `recordAudit?.(...)` executes immediately after, with **no transactional
wrapping, no try/catch recovery, and no compensating action** between the two calls.

- **Specific risk:** if the `setApprovalStatus` port call succeeds but the subsequent
  `recordAudit` port call throws (e.g. a future durable/network-backed audit adapter that can
  fail), `approvalStatus` has already been mutated to its new value while **no corresponding
  audit event is ever written**. The approval record and the audit trail silently diverge — an
  authorized decision exists with no trace of why or when.
- **Why it isn't the opposite risk:** because the write order is state-then-audit (not
  audit-then-state), a failure cannot produce a fabricated audit entry describing a status change
  that never happened — the asymmetry is specifically "state changed, audit missing," not
  "audit recorded, state unchanged."
- **Current adapters never trigger it in practice:** both `inMemoryApprovalStatusStore` and the
  `log()`-backed `recordAudit` adapter are synchronous, in-memory, and do not throw under normal
  operation today. The risk is a structural property of the port composition (two independent
  calls, no transaction), not a defect that has ever been observed in production traffic — because
  there is no production traffic.
- **Proof — exact unit test:** `tests/approvalGovernanceService.test.mjs`, the test named
  `"no fabricated approval is produced when the audit-recording port throws (status was already
  set, but the thrown error still propagates rather than resolving to a swallowed success)"`
  ([`tests/approvalGovernanceService.test.mjs:110-122`](../../tests/approvalGovernanceService.test.mjs#L110-L122)).
  It injects a `setApprovalStatus` that succeeds (mutating a local `approvalStatus` variable) and
  a `recordAudit` that always throws, then asserts the thrown error propagates out of
  `submitApprovalReview` — proving the service never swallows the failure into a fabricated
  success, while the status variable has already been changed by the time the throw occurs.
- **Status:** tracked as **GAP-007** in [`GAP_REGISTER.md`](../../GAP_REGISTER.md) Section L,
  severity Medium. **Open** — the project owner explicitly accepted this as a disclosed
  enterprise-readiness deferral during P01-T04 foundation closure (Decision 6) and again during
  P01-T05 ADR acceptance; it is **not fixed** by any extraction slice, and no new transactional
  semantics were introduced to work around it.
- **Proposed (not implemented) remediation:** [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md)
  recommends wrapping both writes in one real database transaction, sequenced to land together
  with ADR-001's persistence adoption — see Section 14.

An unauthorized (403) request writes **neither** state **nor** audit — the entire two-write
sequence is skipped entirely when `evaluateApprovalDecision` returns `ok:false`.

## 12. Relevant tests

| File | What it proves |
|---|---|
| [`tests/approvalAuthorizationDomain.test.mjs`](../../tests/approvalAuthorizationDomain.test.mjs) | Pure domain correctness: role precedence over `approve`, strict `=== true` decision rule, fail-closed on missing/unknown role, determinism, no input mutation, no side effects, and a static source-text assertion that the module imports no HTTP/network/filesystem/cloud-SDK dependency. |
| [`tests/approvalGovernanceService.test.mjs`](../../tests/approvalGovernanceService.test.mjs) | Application-service orchestration: correct status/audit writes on authorized outcomes, no writes on unauthorized ones, no-idempotency (repeated submissions overwrite), `recordAudit` is optional, no network dependency, and the two GAP-007-relevant fail-closed tests (status-port throws; audit-port throws — the latter is the GAP-007 proof, Section 11). |
| [`tests/inMemoryApprovalStatusStore.test.mjs`](../../tests/inMemoryApprovalStatusStore.test.mjs) | Adapter correctness: default `'PENDING'`, explicit initial value, `setApprovalStatus`/`getApprovalStatus` round-trip, and that two store instances never share state. |
| [`tests/approvalContract.test.mjs`](../../tests/approvalContract.test.mjs) | Contract parsing: no coercion of `role`/`approve`, `null`-body throw behavior preserved, non-object bodies yield `undefined` fields without throwing, and the error catalog's exact status/message/frozen-ness. |
| [`tests/approvalApi.test.mjs`](../../tests/approvalApi.test.mjs) | End-to-end HTTP behavior against a running server: initial `PENDING` state, 403 for missing/wrong roles with no state mutation, successful approve/reject with exactly one audit event each, last-submission-wins overwrite semantics, and the `null`-body 400 path. |

## 13. Known architectural limitations

- No authenticated identity of any kind backs the `role` field (Section 9).
- No separation-of-duties enforcement — self-approval is not technically prevented.
- No binding of the decision to a system/model version, policy version, or evidence snapshot.
- No durable, signed, or tamper-evident approval record — a single in-memory value, reset on
  restart.
- **GAP-007** — approval/audit write-pair is not atomic (Section 11), open and
  accepted-for-deferral.
- No idempotency guard on the status write (Section 7) — not itself a named GAP, but a related,
  disclosed characteristic of the same in-memory adapter.

## 14. Related ADRs

**[ADR-002 — Trusted Identity, Authorization, RBAC & Separation of Duties](../architecture/adr/ADR-002-trusted-identity-authorization.md).**
Status: ACCEPTED — OWNER APPROVED (architecture direction only); NOT IMPLEMENTED. Proposes a
cloud-neutral "verified identity" port (Option 3) with an AWS Cognito-backed adapter as the first
real implementation, keeping the domain core free of AWS SDK imports. Recommends sequencing
after or alongside ADR-001 (persistence), since separation-of-duties enforcement needs a durable
record of who proposed an action. Owner disposition: the port-abstraction approach is approved;
Cognito/budget approval and the exact timing of separation-of-duties enforcement remain
outstanding/undecided.

**[ADR-008 — State/Audit Transactional Consistency](../architecture/adr/ADR-008-state-audit-atomicity.md).**
Status: ACCEPTED — OWNER APPROVED (architecture direction only); NOT IMPLEMENTED. Names GAP-007
(this module), GAP-008 (monitoring), and the agent-workflow Section M extension as one shared root
cause across three services. Considers four options (reorder; real transaction; compensating
action; outbox pattern) and recommends **Option 2 — a real database transaction wrapping both
writes**, explicitly sequenced to land together with ADR-001's PostgreSQL adoption, for all three
affected services together (not fixed in isolation). Owner disposition: all three decision points
are RESOLVED — sequencing with ADR-001, joint remediation across all three services, and that
GAP-007/008/Section M remain **OPEN** until the real fix is implemented and validated (not merely
approved in writing) are all explicitly confirmed.

Both ADRs are explicitly dependency-sequenced in
[`docs/architecture/adr/README.md`](../architecture/adr/README.md)'s "Dependency sequence for
future implementation" diagram: `ADR-001 (Persistence) --> ADR-008 (State/Audit Atomicity)` and,
separately, `ADR-001 --> ADR-002 (Trusted Identity)`. Neither ADR can be implemented against the
current in-memory adapters without ADR-001 landing first.

## 15. Technical extension considerations

Per the dependency sequencing in `docs/architecture/adr/README.md`, closing this module's two
named gaps for real would require, in order:

1. **ADR-001 (persistence)** implemented first — a transactional data store (e.g. PostgreSQL) is
   a hard prerequisite for ADR-008's recommended fix; neither GAP-007 nor ADR-002's
   separation-of-duties durable-proposer-record requirement can be built against the current
   in-memory adapters.
2. **ADR-008's transactional fix**, landed together with ADR-001 and applied to all three
   affected services (approval, monitoring, agent propose/resolve) at once — wrapping
   `setApprovalStatus` and `recordAudit` in one atomic commit/rollback boundary, plus a new test
   proving a simulated mid-transaction failure leaves **neither** write persisted.
3. **ADR-002's verified-identity port**, recommended to be sequenced after or alongside ADR-001,
   with a Cognito-backed adapter and a test-double adapter following the existing port pattern;
   this is also the hard precondition for implementing real separation-of-duties checking (does
   the approver's verified identity differ from the proposer's?) and for binding a decision to an
   authenticated identity rather than a role string.
4. Only once 1–3 exist does binding the decision to a specific system/model version and evidence
   snapshot become meaningful — today there is no version or evidence field on the approval
   record to bind at all.

None of this is scheduled or authorized by this document; it restates the dependency order and
acceptance criteria already recorded in ADR-002, ADR-008, and the ADR index.

---
Last verified against source: 2026-11-21.
