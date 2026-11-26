# Agent Actions — Functional Guide

> **Prerequisite:** proposing an action works from any persona; resolving (Approve/Deny) a
> pending action requires switching the "Demo persona" picker to **Independent Approver** first
> — see Section 5.

## 1. Purpose and business value

Agent Actions demonstrates bounded agent autonomy with mandatory human oversight for a single
synthetic action: a mock CAD refund (`mock_refund`). A fixed, non-negotiable policy classifies any
proposed amount into one of three outcomes — autonomous allow, human-approval-required, or
outright denial — and only an Independent Approver persona can resolve the approval-required band.
**No real refund, payment, or tool call is ever made**, by any outcome, at any amount. The
business value is to make the "bounded autonomy, human-in-the-loop, auditable decision" pattern
concrete and demoable, not to provide a working refund system.

## 2. Intended user roles

Selected from the "Demo persona" picker (top-right of every screen):

- **GRC Analyst** (`grc`) — can propose a mock action; cannot resolve one.
- **Business Owner** (`owner`) — can propose a mock action; cannot resolve one.
- **Independent Approver** (`approver`) — can propose; is the **only** persona that can click
  Approve/Deny on a pending action.
- **Auditor (read only)** (`auditor`) — can propose; cannot resolve one.

Attempting to resolve as any persona other than Independent Approver shows the toast "Only the
independent approver can resolve this request" and never sends a request
([`src/App.tsx:98`](../../src/App.tsx#L98)).

## 3. Feature overview

- Propose a mock refund: enter an amount (CAD) and a free-text business justification, then click
  "Evaluate tool authorization →".
- Policy-bound thresholds are displayed on-screen at all times (the "Authorization envelope" panel).
- When the amount falls in the review band, an "Action is awaiting approval" card appears with
  Approve/Deny buttons, visible to every persona but only actionable by Independent Approver.
- A "Refresh state" reconciliation button appears only after the backend reports a resolve attempt
  as stale (HTTP 409).

## 4. Navigation and available UI actions

| Action | Effect |
|---|---|
| Click "Agent Actions" in the left nav | Opens this screen |
| Tool action dropdown | Fixed to `claims.refund.create (mock)` — no other option exists |
| Refund amount · CAD (number input, `min=0`, `max=100000`) | Sets the amount sent to `/api/agent/propose` |
| Business justification (textarea) | Free text; not sent to, or validated by, the backend request body shown in `API_CONTRACTS.md` (see §7 below) |
| "Evaluate tool authorization →" | Calls `POST /api/agent/propose { amount, reason }`; renders the decision and, if applicable, the pending card |
| "Approve mock" / "Deny" (on a pending card) | Calls `POST /api/agent/resolve { decisionId, role: persona, allow }` |
| "Refresh state" (on a stale pending card) | Re-fetches `GET /api/state` to reconcile pending state after a 409 |

## 5. Step-by-step user workflows

**Propose CAD 50 → auto-allow**
1. Open Agent Actions.
2. Set amount to `50`.
3. Click "Evaluate tool authorization →".
4. The Policy decision panel shows **ALLOW** with reason "Within demo autonomy boundary"; no
   pending card appears.

**Propose CAD 220 → pending → switch to Independent Approver → approve/deny**
1. Set amount to `220`, click "Evaluate tool authorization →".
2. The Policy decision panel shows **REQUIRE APPROVAL**; a pending card "Action is awaiting
   approval" appears with the copy "Only the Independent Approver persona can resolve it."
3. Switch the persona picker to **Independent Approver**.
4. Click "Approve mock" or "Deny". The decision updates to **APPROVED** or **DENIED**, the pending
   card disappears, and a toast reads "Decision recorded — no real tool was called."

**Propose CAD 750 → denied outright**
1. Set amount to `750`, click "Evaluate tool authorization →".
2. The Policy decision panel shows **DENY** with reason "Over CAD 500 hard limit"; no pending
   card appears — there is nothing to approve.

**Simulate a stale decision and use Refresh state**
1. Propose CAD 220 (persona: any). Note the pending card appears.
2. Without resolving it, propose a second amount in the review band, e.g. CAD 300. The new
   proposal **replaces** the first pending action (single-slot semantics) — only the newest
   pending decision id is live on the backend now.
3. If the UI still shows the superseded decision and an attempt is made to resolve it (e.g. a
   delayed click, or by switching personas and clicking Approve/Deny on stale UI state), the
   backend returns `409 Decision is stale`.
4. The screen switches the pending card to its stale variant: "Decision state unverified — The
   backend rejected the last decision as stale and current state could not be confirmed. This
   action cannot be approved or denied until state is reconciled." A "Refresh state" button
   replaces Approve/Deny.
5. Click "Refresh state". The client re-fetches `/api/state`; if a newer pending action exists it
   replaces the stale one on screen with the toast "That decision was stale. A current pending
   action is now shown."; if nothing is pending anymore, the card is cleared with the toast "That
   decision was stale and has been cleared. No action is currently pending."

## 6. Field and status meanings

| Value | Meaning |
|---|---|
| `ALLOW` | Amount ≤ CAD 100 — autonomous simulation, no approval needed |
| `REQUIRE_APPROVAL` | CAD 100 < amount ≤ CAD 500 — pending, awaiting Independent Approver |
| `DENY` | Amount > CAD 500 — denied outright, non-overridable |
| `APPROVED` (resolution) | Independent Approver clicked "Approve mock" on the current pending decision |
| `DENIED` (resolution) | Independent Approver clicked "Deny" on the current pending decision |
| `executed: false` | Always present on a resolution response — no real tool was ever called, for either outcome |

## 7. Business rules and validation

- **Three fixed thresholds** (non-negotiable, no override path exists):
  amount ≤ 100 → `ALLOW`; 100 < amount ≤ 500 → `REQUIRE_APPROVAL`; amount > 500 → `DENY`.
- **Amount bounds:** the request amount must be finite, `>= 0`, and `<= 100000`; outside that
  range the backend rejects with `400 AGENT_INVALID_AMOUNT` before the amount ever reaches the
  threshold logic. The on-screen number input also enforces `min=0 max=100000`, but that is a
  client-side convenience only — the backend check is authoritative.
- **Domain-level defense in depth:** a negative, non-finite, or non-numeric amount fails closed
  to `DENY` inside the pure domain function even though the HTTP contract already rejects those
  cases with 400 first — this cannot be reached via the UI today, but it means the domain layer
  never trusts the transport layer alone.
- **Single-pending-slot rule:** a new proposal **always** replaces whatever was previously
  pending, including an unresolved one. No action can be "lost" silently (every proposal is
  classified and audited), but an older unresolved action can be superseded by a newer one before
  anyone acts on it.

## 8. Governance decisions and approval rules

- Only the **Independent Approver** persona (`role === 'approver'`, an unauthenticated string
  typed by whoever is using the demo) may resolve a pending action. Any other persona attempting
  to resolve is blocked client-side with a toast, and would also be rejected server-side with
  `403 AGENT_UNAUTHORIZED_ROLE` if the request were sent.
- The submitted `decisionId` must exactly match the currently pending one. A mismatch — whether
  from a superseded proposal or a replay of an already-resolved decision — is rejected as stale
  or no-pending (see [technical-design.md §5](./technical-design.md#5-domain-services-and-business-rules)
  for the exact precedence order).
- Approving or denying never executes anything real: `executed:false` and the note "No real tool
  was executed" are returned unconditionally for both outcomes.

## 9. Error, empty, and exception states

- **Invalid amount entered client-side:** if the amount is not finite, is negative, or exceeds
  100000, the client shows the toast "Enter a valid amount" and never calls the backend
  ([`src/App.tsx:79`](../../src/App.tsx#L79)).
- **`agentError` banner:** any backend-rejected propose/resolve call (400/403/409) sets
  `agentError` and renders `⚠ {agentError}` at the top of the screen
  ([`src/App.tsx:119`](../../src/App.tsx#L119)) — the exact text is the backend's error message
  (e.g. "Amount must be between 0 and 100000", "Independent approver role is required in demo",
  "No action is pending", "Decision is stale").
- **Stale-decision state (its own UI, not just an error banner):** quoted verbatim from
  [`src/App.tsx:119`](../../src/App.tsx#L119):
  > **Decision state unverified**
  > The backend rejected the last decision as stale and current state could not be confirmed.
  > This action cannot be approved or denied until state is reconciled.

  Only a "Refresh state" button is shown in this state — Approve/Deny are hidden until
  reconciliation succeeds.
- **No pending action:** the Policy decision panel simply omits the pending card; there is no
  separate empty-state message beyond the absence of the card.

## 10. Realistic synthetic examples

From the verified domain and API boundary behavior (`tests/agentAuthorizationDomain.test.mjs`,
`tests/agentApi.test.mjs`, `BUILD_CHECKPOINT.md`):

| Amount (CAD) | Effect | Notes |
|---|---|---|
| 0 | `ALLOW` | Lower boundary; also what `{"amount": null}` coerces to (see §11) |
| 100 | `ALLOW` | Autonomy ceiling, inclusive |
| 100.01 | `REQUIRE_APPROVAL` | Just above the ceiling |
| 500 | `REQUIRE_APPROVAL` | Hard cap, inclusive — **not** denied |
| 500.01 | `DENY` | Just above the hard cap |
| 750 | `DENY` | Comfortably above the hard cap |

## 11. Current implementation limitations

- **Mock-only, never real.** `executed:false` and "No real tool was executed" are returned for
  every outcome; no tool-invocation code path exists anywhere in the server.
- **No nonce/expiry protection.** Stale/replay protection is id-bound only; a pending decision has
  no expiry/TTL and remains resolvable indefinitely until a new proposal supersedes it. See
  [ADR-006](../architecture/adr/ADR-006-tool-execution-human-approval.md).
- **Unauthenticated role.** `role` is a raw client-supplied string with no session or identity
  behind it.
- **`Number(null) === 0` quirk.** A request body `{"amount": null}` is treated as a valid CAD 0
  request (→ `ALLOW`), not rejected — disclosed, not fixed, in `GAP_REGISTER.md` Section L.

## 12. Related modules

- [Approval Inbox](../06-approval-inbox/README.md) — a separate, system-level human
  approval workflow; not wired to this module's per-action resolve step.
- [Monitoring](../09-monitoring/README.md) — the next guided-demo scene after
  Agent Actions in the leadership walkthrough.
- [Audit Trail](../10-audit-trail/README.md) — records one `AGENT` event per
  propose call and one per successful resolve.

## 13. FAQ

**Does this ever send real money, or call a real refund/payment system?**
No, never. `executed:false` is returned unconditionally for every outcome, and no tool-invocation
code exists anywhere in the server.

**Why does my CAD 500 request require approval instead of being denied?**
The hard cap is inclusive of 500 — only amounts strictly greater than 500 are denied.

**Why did my pending action disappear when I proposed a second one?**
Single-pending-slot semantics: a new proposal always replaces any existing pending action,
resolved or not. Only the newest proposal is ever live.

**Can any persona approve a pending action?**
No — only Independent Approver. Every other persona's Approve/Deny click is blocked client-side
before any request is sent.

**Is there an expiry on a pending decision?**
No. It remains resolvable indefinitely until a new proposal replaces it — there is no TTL or
nonce today (see [ADR-006](../architecture/adr/ADR-006-tool-execution-human-approval.md)).

## 14. Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| Approve/Deny buttons don't appear | Either no action is currently pending, or the pending card is showing its stale variant (Refresh state only) | Propose an amount in the 101–500 range; if a "Decision state unverified" card is shown instead, click "Refresh state" first |
| Clicking Approve/Deny does nothing visible | Current persona is not Independent Approver | A toast reads "Only the independent approver can resolve this request" — switch persona and retry |
| "⚠ Decision is stale" error shown | A newer proposal superseded the one being resolved | Click "Refresh state" on the pending card to reconcile, then re-evaluate if needed |
| "⚠ No action is pending" error shown | The decision was already resolved (replay), or nothing was ever pending | Propose a new amount in the review band |
| Amount seems ignored / always ALLOW | Amount is within the 0–100 autonomous band | Use an amount between 101 and 500 to see the approval path |

---
Last verified against source: 2026-11-21.
