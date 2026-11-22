# ADR-002 — Trusted Identity, Authorization, RBAC & Separation of Duties

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** None assigned a dedicated GAP ID yet; documented throughout `CURRENT_STATE_ARCHITECTURE.md` ("No trusted user identity" disclosures) and `API_CONTRACTS.md` endpoint-by-endpoint "Authorization assumptions" notes; cross-referenced by GAP-007.
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — cloud-neutral "verified identity" port with a Cognito-backed adapter as the first real implementation (Option 3)
**Implementation status:** NOT IMPLEMENTED — no identity port, JWT validation, or RBAC exists; `role` remains an unauthenticated client-supplied field

## Context and business problem

Every "role" check in the current system (`role === 'approver'`) is a plain, client-supplied request-body string with no session, token, or signature behind it. CLAUDE.md's hard invariants require: "Trusted backend decides legal applicability, risk/critical controls and independent authorization," "Self-approval denied," and "authorization binds exact version/policy/evidence snapshot." None of these can be satisfied today because there is no trusted identity to bind a decision to.

## Current architecture and verified limitations

- `POST /api/agent/resolve` and `POST /api/approval` both gate on a strict string match against an unauthenticated `role` field — "anyone who can call the API can claim any role" (`BUILD_CHECKPOINT.md`, P01-T04-S2).
- No separation-of-duties check exists: the approval endpoint does not verify that the approver is a different principal from whoever proposed the action under review.
- No decision is bound to a specific authenticated identity, system version, policy version, or evidence snapshot — `policyVersion: 'demo-v1'` is a hardcoded literal, not a real version binding.
- The target stack names AWS Cognito as the intended identity provider, but no Cognito integration, JWT validation, or RBAC/ABAC enforcement exists anywhere in `server/`.
- `deploy/aws/SECURITY_GATES.md` already states the production requirement explicitly: "Verified Cognito/OIDC JWT validation at API" and "Server-authoritative RBAC and ABAC; test IDOR" — these are documented target-state requirements, not implemented capabilities.

## Applicable governance requirements

- CLAUDE.md: "Trusted backend decides legal applicability, risk/critical controls and independent authorization."
- CLAUDE.md: "Self-approval denied; authorization binds exact version/policy/evidence snapshot."
- CLAUDE.md: "Material change invalidates prior authorization."
- CLAUDE.md target stack: Cognito for identity.

## Architectural options considered

1. **Continue the unauthenticated role-selector pattern.** Zero cost, but cannot satisfy any of the self-approval, independent-authorization, or version-binding invariants; acceptable only for a synthetic demo that is explicitly disclosed as such (current state).
2. **AWS Cognito-issued JWT, validated server-side, mapped to RBAC roles.** Aligns with the target stack; the API would validate a signed token (issuer, audience, expiry, signature) on every request requiring authorization, and derive the caller's role(s) from verified token claims instead of a request-body field.
3. **A separate, cloud-neutral identity provider (e.g., a generic OIDC provider) behind an adapter, deferring the specific Cognito binding.** Preserves cloud-neutral domain code (consistent with "Domain core must not import AWS or Snowflake SDKs") by putting Cognito-specific JWKS/validation logic in an adapter, with the application layer depending only on an abstract "verified identity" port shape (subject, roles, issued-at, expiry).
4. **Full ABAC (attribute-based access control) from day one**, binding every decision to system id, model version, policy version, and evidence snapshot simultaneously. More complete but significantly higher engineering cost than the RBAC step needed to close the most pressing gaps (self-approval, independent authorization).

## Security, privacy and compliance implications

- Moving to real identity is the precondition for every other "independent authorization" and "self-approval denied" invariant in CLAUDE.md — without it, those invariants are currently unenforceable by construction.
- A compromised or misconfigured JWT validation step (wrong issuer, no expiry check, no signature verification) would be worse than the current explicit synthetic-demo disclosure, because it would look authoritative while not being secure — validation correctness must be tested adversarially (IDOR-style tests), consistent with `SECURITY_GATES.md`.
- No regulated or real customer data should flow through this system until identity is real and verified (CLAUDE.md hard invariant), so this ADR's recommendation does not by itself authorize handling real data.

## Engineering complexity and operating-cost considerations

- Option 3 (adapter-isolated identity port) adds a layer of indirection but preserves the cloud-neutral domain-core invariant and reduces the cost of ever swapping identity providers; recommended complexity trade-off given CLAUDE.md's explicit domain-core constraint.
- Cognito itself has a free tier for low user counts but is a new AWS dependency requiring budget approval (CLAUDE.md gate) before any real deployment.
- Separation-of-duties enforcement (proposer ≠ approver) requires each governance workflow to record the proposer's verified identity, which is a schema and application-service change layered on top of ADR-001's persistence work.

## Recommended option

**Option 3 — a cloud-neutral "verified identity" port, with a Cognito-backed adapter as the first real implementation.** This mirrors the pattern already proven successful in P01-T04: domain/application code depends only on an abstract port shape; a specific cloud adapter satisfies it. It keeps the domain core free of AWS SDK imports (CLAUDE.md hard invariant) while still delivering the target-stack-aligned Cognito integration the business architecture calls for.

## Rejected alternatives and trade-offs

- Continuing unauthenticated role selection: rejected as a production path; retained only as the explicit, disclosed synthetic-demo behavior until this ADR is acted on.
- Binding directly to the Cognito SDK from the application layer (skipping the port abstraction): rejected — would violate the domain-core cloud-neutrality invariant and make a future identity-provider change far more expensive.
- Full ABAC on day one: deferred, not rejected — recommended as a follow-on decision once RBAC and separation-of-duties are in place, since it is a strict superset of complexity.

## Consequences and known risks

- Every existing endpoint's authorization check (`role === 'approver'`) must be redesigned around verified claims, which is a breaking change to the current unauthenticated contract — existing demo behavior (anyone can act as any role) will no longer be possible once real identity is enforced, which is the intended outcome but should be explicitly communicated to anyone relying on the current demo mode.
- Misconfigured token validation is a severe risk category (false sense of security); acceptance criteria below require adversarial (IDOR) testing, not just happy-path testing.

## Migration and implementation dependencies

- Depends on: AWS/budget approval for Cognito (CLAUDE.md gate).
- Should be sequenced after or alongside ADR-001 (persistence), since separation-of-duties enforcement needs a durable record of who proposed an action.
- Feeds into ADR-006 (tool execution/human approval) and ADR-008 (state/audit atomicity), both of which currently rely on the same unauthenticated role field.

## Validation and acceptance criteria

- A verified-identity port with at least one real adapter (Cognito) and one test-double adapter, following the exact pattern already used for the five existing P01-T04 ports.
- Negative/adversarial tests proving: an invalid/expired/unsigned token is rejected; a token for role X cannot be used to perform a role-Y-only action; a proposer cannot approve their own proposal (self-approval denied).
- No governance decision becomes authoritative based solely on a client-supplied string field after this ADR is implemented.

## Required owner or stakeholder decision

1. Approve Cognito (or a named alternative OIDC provider) as the identity provider, and the associated AWS/budget approval.
2. Approve the cloud-neutral port-abstraction approach versus a direct Cognito-SDK dependency in the application layer.
3. Decide whether separation-of-duties enforcement is required before or can be deferred past the first real-identity milestone.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **PARTIALLY RESOLVED / OUTSTANDING.** Cognito is accepted as the named target adapter for the identity port (architecture direction); the associated AWS/budget approval for Cognito itself is a separate spend gate under CLAUDE.md and is **NOT GRANTED** by this acceptance — remains outstanding.
2. **RESOLVED.** The cloud-neutral port-abstraction approach (Option 3) is approved over a direct Cognito-SDK dependency in the application layer.
3. **OUTSTANDING.** Timing of separation-of-duties enforcement relative to the first real-identity milestone has not been decided and is deferred to the milestone owner.
