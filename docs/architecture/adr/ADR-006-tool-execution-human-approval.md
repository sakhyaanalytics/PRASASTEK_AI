# ADR-006 — Governed Tool/Action Execution & Human Approval Boundary

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** P01-T04 Foundation Acceptance Decision 2 (Tool-execution port deferral); mock-agent limitations in `CURRENT_STATE_ARCHITECTURE.md` (workflow 2) and `API_CONTRACTS.md` endpoints 5–6
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — nonce/expiry hardening of the existing mock immediately (Option 2), with real tool execution (Option 3) treated as a separate, explicitly-gated future milestone that must not begin before ADR-002 is implemented
**Implementation status:** NOT IMPLEMENTED — the mock remains id-bound only, with no nonce/expiry protection; no tool-execution port exists; `executed:false` is unconditional

## Context and business problem

CLAUDE.md's hard invariant requires the mock CAD 500 refund to remain "one-use, parameter-bound, nonce/expiry-protected and never real." PRASASTEK AI is explicitly "an enterprise AI governance platform, not an autonomous agent development platform" (Phase D invariant 1, this task). This ADR addresses the boundary between the current mock tool and any future real tool execution — and how human approval must gate that boundary without the platform becoming an agent-execution runtime.

## Current architecture and verified limitations

- `server/domain/agentAuthorization.mjs` already enforces fixed CAD thresholds (`<=100` ALLOW, `100–500` REQUIRE_APPROVAL, `>500` DENY) and `resolvePendingAction` **always** returns `executed:false` with the literal note `"No real tool was executed"`, unconditionally for both APPROVED and DENIED outcomes.
- Replay/stale protection today is **id-bound only** — a pending decision has no expiry/TTL and "remains resolvable indefinitely until a new proposal replaces it" (`API_CONTRACTS.md`, endpoint 6). This does not yet meet the "nonce/expiry-protected" half of the CLAUDE.md invariant.
- No tool-invocation port exists: `mock_refund` is a label on a decision object, never a callable. P01-T04 explicitly declined to add an interface-only "tool port" because it would have no permitted caller while real execution remains prohibited.
- The `role === 'approver'` check gating resolution is unauthenticated (see ADR-002) — so today's "human approval" step is not yet backed by a verified human identity.

## Applicable governance requirements

- CLAUDE.md: "Agent mock CAD 500 refund is one-use, parameter-bound, nonce/expiry-protected and never real."
- Phase D invariant 1 (this task): "PRASASTEK AI is an enterprise AI governance platform, not an autonomous agent development platform."
- Phase D invariant 7 (this task): "Tool execution must not become real merely because a mock action has been approved."

## Architectural options considered

1. **Keep the mock-only, id-bound-only design indefinitely.** Satisfies "never real" trivially (nothing is ever executed), but does not close the "nonce/expiry-protected" gap, and the platform cannot demonstrate any real governed-action capability to leadership beyond the current mock.
2. **Add nonce/expiry protection to the existing mock without introducing any real tool-execution port.** A pending decision gains a generated nonce and a time-to-live; resolution requires both the matching decision id and an unexpired nonce. This closes the disclosed replay/expiry gap without touching the "never real" boundary at all.
3. **Introduce a real, allowlisted Tool-execution port, gated by: verified human approval (ADR-002) + a signed action digest + nonce/expiry + an explicit per-tool allowlist**, but do not connect any destructive/financial tool to it without a separate, named approval for that specific tool. This is the `SECURITY_GATES.md`-documented target state ("Allowlisted tools, per-action authz, HITL signed action digest, replay defense").
4. **Allow the LLM or agent logic to select which tool to call dynamically.** Rejected outright — contradicts Phase D invariant 1 (not an autonomous agent development platform) and invariant 7; any real tool call must be a deterministic, pre-approved, allowlisted action, never an LLM-chosen one.

## Security, privacy and compliance implications

- "Never real" is currently guaranteed only because no execution code exists — it is an absence, not a enforced boundary. Introducing Option 3 means the "never real" guarantee must become an explicit, tested boundary (e.g., a hard-coded allowlist check that cannot be bypassed), not merely "nothing is wired up yet."
- A real tool-execution path is the highest-risk component in this entire architecture, because it is the one place a governance decision could cause an irreversible real-world effect (e.g., an actual refund). Every other workflow in this repository (risk, RAG, approval, monitoring) only ever changes in-process state or returns text.
- Separation-of-duties (ADR-002) is a precondition, not a nice-to-have, for any real tool execution — the same identity must not be able to both propose and approve a real action.

## Engineering complexity and operating-cost considerations

- Option 2 (nonce/expiry hardening of the existing mock) is low-cost and should be pursued regardless of whether real tool execution is ever approved, since it closes a disclosed CLAUDE.md-named gap on its own.
- Option 3 (real tool execution) is a significant, security-sensitive engineering investment that should only begin after ADR-002 (real identity) is implemented and after a specific, named, lower-risk first real tool is chosen (not a financial refund, as a starting point) — this ADR does not propose a specific first real tool.

## Recommended option

**Option 2 immediately (nonce/expiry protection on the existing mock, no real execution added), with Option 3 as a separate, explicitly-gated future milestone that must not begin before ADR-002 (trusted identity) is in place.** This closes the one disclosed gap in the "never real" invariant's sibling requirement ("nonce/expiry-protected") without expanding the platform's execution surface, consistent with Phase D invariant 1.

## Rejected alternatives and trade-offs

- Dynamic/LLM-selected tool invocation: rejected outright per Phase D invariant 1 and invariant 7.
- Jumping directly to real tool execution without nonce/expiry hardening first: rejected — would add the highest-risk capability on top of an already-disclosed, unresolved lower-risk gap.

## Consequences and known risks

- Nonce/expiry hardening changes the existing `409 Decision is stale`/`409 No action is pending` precedence tested extensively in `tests/agentAuthorizationDomain.test.mjs` — any implementation must preserve or deliberately and visibly change that precedence, not silently alter it.
- Approving Option 3 in the future without first completing ADR-002 would mean "human approval" gating real execution is still just an unauthenticated string field — a severe risk that must block any real-tool milestone.

## Migration and implementation dependencies

- Option 2 has no dependency on any other ADR and can proceed independently.
- Option 3 depends on: ADR-002 (trusted identity and separation of duties) as a hard precondition; ADR-001 (persistence) for a durable, non-replayable action/approval record; ADR-008 (state/audit atomicity) so a real action's state change and its audit record cannot diverge.

## Validation and acceptance criteria

- A new or extended test suite proving a nonce/expiry-expired resolution attempt is rejected, mirroring the existing stale-decision-id test pattern.
- `executed:false` and the literal "No real tool was executed" note remain unconditionally true for every test until Option 3 is separately approved and implemented — any change to this must be an explicit, reviewed, and approved behavior change, never incidental.
- If/when Option 3 is implemented: a per-tool allowlist test proving a non-allowlisted tool call is structurally impossible to invoke, not merely policy-disallowed at runtime.

## Required owner or stakeholder decision

1. Approve nonce/expiry hardening of the existing mock action as the immediate next step (Option 2), independent of any real-execution decision.
2. Decide whether real tool execution (Option 3) is in scope for any future milestone at all, and if so, name the specific first real tool and its risk classification.
3. Confirm that real tool execution must not begin before ADR-002 (trusted identity) is implemented and approved.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **RESOLVED.** Nonce/expiry hardening of the existing mock action (Option 2) is approved as the immediate next step, independent of any real-execution decision.
2. **OUTSTANDING.** Whether real tool execution (Option 3) is ever in scope for any future milestone, and if so which specific first real tool and risk classification, has not been decided — no tool is named or approved.
3. **RESOLVED.** It is confirmed that real tool execution must not begin before ADR-002 (trusted identity) is implemented and approved — this gating condition is itself part of the approved architecture direction.
