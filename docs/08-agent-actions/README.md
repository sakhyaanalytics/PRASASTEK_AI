# Agent Actions

**Status:** Implemented (synthetic mock-only agent action) — extracted into domain/application/adapter
layers, P01-T04-S2; never executes a real action; no nonce/expiry protection yet.

## What this module is

Agent Actions is the `agent` screen (nav id `agent`, labeled "Agent Actions") of the PRASASTEK AI
synthetic governance demo. It demonstrates bounded autonomy for an agentic AI system: a caller
proposes a single synthetic mock refund (`claims.refund.create (mock)` / tool name `mock_refund`),
a fixed CAD-amount policy classifies it as auto-allowed, requiring human approval, or denied
outright, and — for the "requires approval" band — an Independent Approver persona resolves the
single pending action. It is the demo's answer to "can an autonomous agent be given bounded
authority with enforced human oversight?" (guided-walkthrough scene `05`, see
[`src/App.tsx`](../../src/App.tsx) `scenes`).

It is backed by two real backend endpoints — `POST /api/agent/propose` and
`POST /api/agent/resolve` — not a UI stub. **No real refund, payment, or external tool call is
ever made.** `resolvePendingAction` returns `executed:false` unconditionally for every outcome,
and no tool-invocation code path exists anywhere in the server.

## Business value (as implemented today)

- Demonstrates, concretely, the CLAUDE.md principle that a trusted backend — not an LLM or an
  agent — decides legal applicability, risk thresholds, and independent authorization: the
  CAD amount thresholds are enforced by a pure domain function, not a prompt or a model call.
- Shows a working human-in-the-loop pattern: amounts in the review band cannot resolve without a
  second, independently-selected persona (`approver`) acting on the exact pending decision id.
- Demonstrates safe failure handling for a stale/superseded decision (HTTP 409 reconciliation),
  a genuinely implemented reliability behavior worth showing to leadership, not a mocked happy path.

## Who uses it

Selected from the "Demo persona" picker (top-right of every screen):

| Persona | Label in UI | Relevant to this screen |
|---|---|---|
| `grc` | GRC Analyst | Can propose; cannot resolve a pending action |
| `owner` | Business Owner | Can propose; cannot resolve a pending action |
| `approver` | Independent Approver | Can propose **and** is the only persona that can resolve (approve/deny) a pending action |
| `auditor` | Auditor (read only) | Can propose (nothing on this screen is actually read-only-gated); cannot resolve |

The `role` value sent to `/api/agent/resolve` is the raw persona string — there is no real
identity or session behind it (see [technical-design.md §9](./technical-design.md#9-authauthz-behavior)).

## In this module

- [Functional guide](./functional-guide.md) — purpose, workflows, field meanings, FAQ, troubleshooting.
- [Technical design](./technical-design.md) — source files, data shapes, API contract, precedence rules, audit-ordering risks, test coverage, gaps.
- [Workflows](./workflows.md) — step-by-step flows with sequence diagrams, including the stale-decision reconciliation flow.

## Related modules

- [Approval Inbox](../../docs/architecture/CURRENT_STATE_ARCHITECTURE.md) — a separate human-approval
  workflow (`POST /api/approval`) for authorizing the AI-002 system pilot overall; distinct from,
  and not wired to, this module's per-action resolve step.
- [Governed RAG](../architecture/API_CONTRACTS.md#7-post-apiragquery) — another demo screen showing a
  different governance pattern (lexical ALLOW/DENY) alongside this one's threshold/approval pattern.
- [Monitoring](../architecture/CURRENT_STATE_ARCHITECTURE.md) — the Agent Actions guided-demo scene
  (`05`) hands off conceptually to the Monitoring scene (`06`) in the leadership walkthrough.
- [Audit Trail](../architecture/API_CONTRACTS.md#2-get-apistate) — every propose call and every
  successfully-resolved action writes one `AGENT` audit event, visible on the Audit Trail screen.

## Known limitations

- **No nonce/expiry protection.** Stale/replay protection is id-bound only (the single pending
  decision id must match exactly); a pending decision has no expiry/TTL and remains resolvable
  indefinitely until superseded by a new proposal. See
  [ADR-006](../architecture/adr/ADR-006-tool-execution-human-approval.md) (accepted direction,
  not implemented) and [GAP_REGISTER.md Section M](../../GAP_REGISTER.md).
- **`Number(null) === 0` coercion quirk.** A request body of `{"amount": null}` is treated as a
  valid CAD 0 request (→ `ALLOW`), not rejected. Disclosed in `GAP_REGISTER.md` Section L and
  `API_CONTRACTS.md` endpoint 5.
- **Unauthenticated role.** `role === 'approver'` is a client-supplied string with no session,
  token, or identity behind it.
- **Audit/state-write ordering risk (shares GAP-007/GAP-008's status, not a new gap ID).** See
  [technical-design.md §11](./technical-design.md#11-audit-behavior-and-section-m-partial-failure-risks).

---
See [functional-guide.md](./functional-guide.md), [technical-design.md](./technical-design.md), and
[workflows.md](./workflows.md) for full detail.
