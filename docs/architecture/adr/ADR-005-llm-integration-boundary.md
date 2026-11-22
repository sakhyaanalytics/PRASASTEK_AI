# ADR-005 — LLM Integration Boundary & Deterministic Policy Enforcement

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** P01-T04 Foundation Acceptance Decision 2 (LLM port deferral)
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — a narrowly-scoped, generation-only LLM port (Option 2), reusing the existing `generateAnswer` seam, with explanatory-text generation (Option 3) as an in-scope secondary extension; the LLM never sets a decision/outcome field
**Implementation status:** NOT IMPLEMENTED — no LLM port or Bedrock integration exists; `generateAnswer` still returns two fixed strings

## Context and business problem

PRASASTEK AI's core design principle (CLAUDE.md, reinforced by this task's Phase D invariants) is that **deterministic governance controls must not depend on LLM-generated approval decisions**. No LLM is invoked anywhere in this repository today. The target stack names AWS Bedrock as the intended model host, behind an adapter. This ADR addresses where, if ever, an LLM call may legitimately sit in the architecture — and draws the line that keeps it out of governance decisions.

## Current architecture and verified limitations

- No dedicated LLM-shaped port or Bedrock SDK import exists anywhere in `server/`.
- `ragQueryService.mjs`'s `generateAnswer({role}) => string` port is already the de facto future swap-in seam for a real LLM call — it currently returns one of two fixed strings based on role, with no model inference.
- P01-T04 explicitly declined to add a second, parallel, never-called "LLM port" purely to make a completeness checklist green, since it would have had no permitted caller under that task's rules.
- Every actual governance decision (risk evaluation, agent propose/resolve, RAG ALLOW/DENY, approval, monitoring) is implemented as a pure, deterministic domain function with no LLM dependency — verified by golden architecture tests that strip cloud env vars and trap `fetch` to prove no network/model call occurs.

## Applicable governance requirements

- Phase D invariant 2 (this task): "Deterministic governance controls must not depend on LLM-generated approval decisions."
- CLAUDE.md target stack: Bedrock behind adapters.
- CLAUDE.md: "Trusted backend decides legal applicability, risk/critical controls and independent authorization" — implicitly excluding an LLM from being that trusted decider.

## Architectural options considered

1. **No LLM integration at all, indefinitely.** Simplest and safest with respect to the deterministic-governance invariant, but forecloses the legitimate use case of LLM-assisted *answer generation* for the Governed RAG workflow (M05) and any future AI evidence assistant (M04), neither of which require the LLM to make a governance decision.
2. **A narrowly-scoped "generation-only" LLM port, used exclusively for producing human-readable text (RAG answers, evidence-assistant drafts) from already-authorized content, with the authorization/ACL decision made entirely by deterministic domain code before the LLM is ever called.** This is the option that fits the existing `ragQueryService.generateAnswer` seam without expanding its role.
3. **Allow the LLM to participate in decision-adjacent tasks (e.g., summarizing why a risk was flagged) but never to set `decision`/`effect`/`approvalStatus` fields itself.** A middle position: LLM output is descriptive/explanatory text attached to a decision already made deterministically, never the decision itself.
4. **Allow the LLM to propose a decision subject to mandatory deterministic override.** Rejected outright — any path where an LLM-proposed decision could reach a user without being provably re-derived by the deterministic domain function violates the stated invariant, even if an override mechanism theoretically exists; "subject to override" is not the same as "never produced the decision."

## Security, privacy and compliance implications

- An LLM given access to unauthorized content before an ACL check (the opposite ordering from ADR-004's recommendation) would itself become a data-leakage vector — reinforcing why ADR-004 requires the entitlement check to happen before any content reaches `generateAnswer`.
- Prompt injection and data-exfiltration risks apply to any future LLM integration; this ADR does not design those mitigations, but flags that a "generation-only" port (Option 2/3) narrows the attack surface compared to letting an LLM touch decision logic.
- No regulated/customer data should be sent to any LLM endpoint until the identity (ADR-002), evidence (ADR-003), and RAG authorization (ADR-004) ADRs are implemented and approved — an LLM call is a new place sensitive content could leave the trusted boundary.

## Engineering complexity and operating-cost considerations

- Option 2 is the lowest-complexity option that still delivers real business value (natural-language answers instead of two fixed strings) — it reuses the exact `generateAnswer` port signature already in place.
- Bedrock usage is metered, per-token cost — a new recurring operating cost requiring budget approval under CLAUDE.md's AWS-approval gate, separate from any compute/hosting cost in ADR-007.
- Option 3 (explanatory text attached to a deterministic decision) is a modest extension of Option 2's scope and should be considered together with it rather than as a separate milestone.

## Recommended option

**Option 2 — a narrowly-scoped, generation-only LLM port, reusing and formalizing the existing `generateAnswer` seam, with Option 3's explanatory-text use case as an explicitly in-scope but secondary extension.** The LLM never sets a `decision`, `effect`, `legalGate`, `controlGate`, `authorizationGate`, or `approvalStatus` field — those remain exclusively the output of the existing pure domain functions. This satisfies the business need for natural-language output (RAG answers; potentially a future AI evidence assistant, M04) while preserving the deterministic-governance invariant by construction, not by convention.

## Rejected alternatives and trade-offs

- No LLM integration at all: not rejected as inherently wrong, but rejected as overly conservative relative to the already-approved M05 (Governed RAG) scope, which implies natural-language answers.
- LLM-proposed decisions subject to override: rejected — incompatible with the stated invariant regardless of override mechanics.

## Consequences and known risks

- Formalizing the LLM port means `ragQueryService`'s `generateAnswer` port signature may need to grow (e.g., to pass authorized source content, not just `role`) — this is an additive, backward-compatible-in-principle change but must be verified against existing tests, not assumed safe.
- Any future expansion of LLM involvement beyond "generation-only" must be treated as a new architectural decision, not an incremental extension of this one, given how directly it touches the deterministic-governance invariant.

## Migration and implementation dependencies

- Depends on: ADR-004 (RAG authorization) — the LLM port must only ever receive already-authorized content, so the entitlement check must exist and run first.
- Depends on: AWS/budget approval for Bedrock usage.
- Interacts with ADR-003 (evidence admissibility) if a future AI evidence assistant (M04) is built on the same generation-only port.

## Required owner or stakeholder decision

1. Approve the "generation-only" scope boundary (LLM never sets a decision/outcome field) as a standing architectural rule, not just a current-implementation fact.
2. Approve Bedrock as the specific model host, with associated budget, versus an alternative or continued two-fixed-string placeholder.
3. Decide whether explanatory-text generation (Option 3) is in scope for the same milestone as RAG answer generation (Option 2) or deferred separately.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **RESOLVED.** The "generation-only" scope boundary — the LLM never sets a `decision`/`effect`/`legalGate`/`controlGate`/`authorizationGate`/`approvalStatus` field — is approved as a standing architectural rule.
2. **PARTIALLY RESOLVED / OUTSTANDING.** Bedrock is accepted as the named target model host (architecture direction); the associated AWS/budget approval is **NOT GRANTED** by this acceptance — remains a separate, outstanding decision.
3. **OUTSTANDING.** Whether explanatory-text generation (Option 3) is in scope for the same milestone as RAG answer generation (Option 2), or deferred separately, has not been decided.
