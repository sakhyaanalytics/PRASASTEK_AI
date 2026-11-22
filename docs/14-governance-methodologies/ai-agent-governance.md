# AI Agent Governance

> **Reference:** General industry terminology (bounded agent autonomy, human-in-the-loop
> approval, tool-use safety); no single external standard governs this topic, though it overlaps
> with NIST AI RMF (NIST AI 100-1) risk-management concerns discussed on
> [nist-ai-rmf.md](nist-ai-rmf.md). This page is a general orientation only. No claim is made
> that this product implements a production agent-governance system, and this page is not
> security advice.

## What this topic generally covers

AI agent governance concerns how an autonomous or semi-autonomous AI agent's authority is
bounded — what actions it may propose, what triggers mandatory human review, how approval is
verified and bound to the exact action approved, and how replay or parameter-tampering is
prevented before any real-world effect occurs.

## A. Implemented MVP capability

This is one of the better-covered topics in the actual repository. The mock agent-action
workflow — [`server/domain/agentAuthorization.mjs`](../../server/domain/agentAuthorization.mjs)
(`evaluateMockAgentProposal`, `evaluateMockAgentResolution`), orchestrated by
[`server/application/agentGovernanceService.mjs`](../../server/application/agentGovernanceService.mjs),
served by `POST /api/agent/propose`/`POST /api/agent/resolve` — is a real, tested demonstration
of bounded-agent-governance *patterns*, even though the agent itself is entirely mock. See
[08-agent-actions/README.md](../08-agent-actions/README.md) for full module detail; it is not
duplicated here.

What is real:

- Fixed CAD-amount thresholds enforced by a pure domain function, not a prompt or model call
  (`<=100` auto-ALLOW, `101–500` REQUIRE_APPROVAL, `>500` DENY, unconditionally — amounts above
  the cap cannot be overridden).
- A genuine human-approval gate: a `REQUIRE_APPROVAL` decision cannot resolve without a second
  call carrying the exact pending decision id and an `approver` role string.
- Stale/replay protection that is **id-bound**: a decision id must match the current single
  pending slot exactly; a mismatched or superseded id is rejected with HTTP 409.
- `executed:false` is returned **unconditionally** for every resolution outcome — no real
  refund, payment, or external tool call exists anywhere in the server; `mock_refund` is a label
  on a decision object, never a callable.

What is not real: there is **no nonce/expiry protection** — a pending decision has no
time-to-live and remains resolvable indefinitely until a new proposal replaces it, which does
not yet satisfy CLAUDE.md's "nonce/expiry-protected" half of the mock-refund invariant. The
`role === 'approver'` check is an **unauthenticated**, client-supplied string with no session or
identity behind it (see [rbac-abac.md](rbac-abac.md)). And `Number(null) === 0` is a disclosed
coercion quirk that treats a missing amount as a valid CAD 0 request.

## B. Approved architecture

[ADR-006 (Governed Tool/Action Execution & Human Approval Boundary)](../architecture/adr/ADR-006-tool-execution-human-approval.md)
proposes, as architecture direction only — not implementation: (1) immediate nonce/expiry
hardening of the existing mock, independent of any real-execution decision, approved as the next
step; and (2) real tool execution treated as a separate, explicitly-gated future milestone that
**must not begin before ADR-002** (trusted identity) is implemented and approved — this gating
condition is itself part of the approved direction, confirmed in ADR-006's disposition record.

## C. Proposed enterprise target state

A real bounded-agent-execution capability would need, in general terms: verified human identity
behind every approval (ADR-002), nonce/expiry-protected one-use authorization tokens, a durable
non-replayable action/approval record (ADR-001), and atomic state/audit writes so a real
action's effect and its audit trail cannot diverge (ADR-008) — before any real tool is ever
connected.

## D. Future engineering backlog

- Nonce/expiry hardening of the existing mock — approved direction,
  [ADR-006](../architecture/adr/ADR-006-tool-execution-human-approval.md); has no dependency and
  may proceed independently; not yet implemented.
- **Whether real tool execution is in scope for this product at all** is explicitly named as an
  unresolved, product-scope-level design choice in the
  [ADR register's "Unresolved design choices" section](../architecture/adr/README.md#unresolved-design-choices-requiring-project-owner-or-security-architecture-input),
  item 3 — not merely an engineering gap, and not decided by ADR-006's acceptance.
- If real execution is ever approved: ADR-002 (trusted identity) as a hard precondition, ADR-001
  (persistence) for a durable record, and ADR-008 (state/audit atomicity) so a real action's
  state change and audit record cannot diverge — all architecture direction only, none
  implemented.
- The audit/state-write ordering risk in both `proposeMockAction` and `resolvePendingAction` is
  tracked as the Section M extension of [GAP-007](../../GAP_REGISTER.md)/
  [GAP-008](../../GAP_REGISTER.md) in `GAP_REGISTER.md`.

## Related

- [08-agent-actions](../08-agent-actions/README.md) — full module detail, not duplicated here
- [rbac-abac.md](rbac-abac.md)
- [docs/architecture/adr/ADR-006-tool-execution-human-approval.md](../architecture/adr/ADR-006-tool-execution-human-approval.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
