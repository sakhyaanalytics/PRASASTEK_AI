# ADR-007 — AWS Hosting, Network Security, Observability, Offline Fallback & Cost Controls

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only — does NOT authorize deployment or spend)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** None assigned a dedicated GAP ID; sourced from `deploy/aws/DEPLOYMENT_GUIDE.md`, `deploy/aws/SECURITY_GATES.md`, and CLAUDE.md's AWS-approval hard invariant
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — IF and when AWS deployment is separately approved, use Option 2 (deploy exactly as documented in `DEPLOYMENT_GUIDE.md`, password-protected synthetic showcase only). **This acceptance does NOT itself authorize AWS deployment, resource provisioning, or spend** — CLAUDE.md's explicit AWS-approval-and-budget gate is a distinct, separate decision not granted here.
**Implementation status:** NOT IMPLEMENTED — no AWS resource has been provisioned; `deploy/aws/*` remain unexecuted plans

## Context and business problem

CLAUDE.md requires explicit approval and budget before any AWS deployment, and names AWS Amplify (frontend) and ECS (API) as the approved targets "only after approval." A deployment runbook (`deploy/aws/DEPLOYMENT_GUIDE.md`) and a security-gate table (`deploy/aws/SECURITY_GATES.md`) already exist as **unexecuted plans** — nothing has been provisioned. This ADR formalizes the hosting, network-security, observability, offline-fallback, and cost decisions that must be made before any such approval is sought or acted on.

## Current architecture and verified limitations

- No AWS resource exists; `deploy/aws/*` are prepared-but-unexecuted scripts and documentation, authored "locally, not deployed to AWS" per the guide's own status note.
- The documented first-deploy plan: ECS Express Mode (container port 3001, health path `/api/health`, `DEMO_ONLY=true`) behind no identity-aware authorization — "Anyone who knows the ECS API URL can call it without OIDC," and "Amplify password protection restricts only the frontend branch; it does not protect ECS API endpoints."
- `SECURITY_GATES.md` already distinguishes "synthetic showcase" gates (CloudWatch basic logging, no secrets needed) from "before any customer/production data" gates (Cognito/OIDC validation, least-privilege task roles, Secrets Manager, private subnets, security logs/alerting/SLO/DR).
- No offline-fallback design exists: the application has no documented behavior for degraded connectivity, partial outage, or regional failover.
- No cost estimate is quoted; the guide explicitly defers this to the AWS Pricing Calculator and requires AWS Budgets before any service creation.

## Applicable governance requirements

- CLAUDE.md: "No secrets, regulated customer data, or AWS deployment without explicit approval and budget."
- CLAUDE.md target stack: "AWS Amplify frontend and ECS API only after approval."
- `deploy/aws/SECURITY_GATES.md`'s explicit release rule: "the synthetic showcase must never be described as providing genuine legal compliance, production-grade authorization or immutable audit records."

## Architectural options considered

1. **No AWS deployment at all; continue local-only demonstration.** Zero cost, zero risk, but cannot support a leadership-facing hosted demo or any multi-user access to the application.
2. **Deploy exactly as documented in `DEPLOYMENT_GUIDE.md` (Amplify + ECS Express Mode), as a password-protected synthetic showcase only, with the explicit disclosures already written into that guide (no real data, `DEMO_ONLY=true`, no production IAM).** Matches CLAUDE.md's target stack and requires only the "synthetic showcase" row of `SECURITY_GATES.md`, not the full production row.
3. **Deploy with full production-grade hardening from the outset (Cognito/OIDC, private subnets, Secrets Manager, WAF, DR)** — effectively pulling forward every "before any customer/production data" gate in `SECURITY_GATES.md` before any real data exists. Higher cost and complexity than the current approved scope (synthetic-only) requires.
4. **A cloud-neutral deployment target (e.g., a generic container host) instead of AWS**, deferring the AWS-specific decision. Rejected as the default: CLAUDE.md's target stack already names AWS Amplify/ECS specifically, and the domain-core cloud-neutrality invariant is already satisfied by keeping AWS specifics in adapters/deploy scripts, not in `server/domain` or `server/application`.

## Security, privacy and compliance implications

- Option 2's documented posture — an unauthenticated ECS API reachable by anyone who knows the URL — is acceptable **only** because no real/regulated data will ever be sent to it (CLAUDE.md invariant) and because `SECURITY_GATES.md`'s release rule requires the showcase to never be described as production-grade. This ADR does not recommend changing that disclosure.
- CORS is explicitly not authentication (the guide states this directly); any reviewer must understand the allow-list only blocks unlisted *browser* origins, not script/API clients.
- Observability for the synthetic showcase (CloudWatch basic logging) is sufficient only for demo-debugging purposes, not for security incident response — that requires the full production gate row, which is out of scope until real data is approved.

## Engineering complexity and operating-cost considerations

- Option 2 matches the lowest-complexity path that still satisfies the target stack, since the runbook, Dockerfile, and `amplify.yml` already exist and only need review-and-execute, not authoring.
- Cost is not zero even for a demo: ECS Express Mode bills Fargate compute, ALB, CloudWatch logs, ECR storage, and data transfer continuously while running; Amplify hosting/build is billed separately. AWS Budgets and a billing alarm must exist **before** any resource is created, per the guide's own first-deploy step.
- Offline fallback has not been designed at any complexity level yet — this ADR identifies it as an open design question, not a solved one, and does not recommend a specific mechanism without further scoping (e.g., whether "offline" means the frontend degrading gracefully when the API is unreachable, or a fully disconnected/local-only operating mode for the demo).

## Recommended option

**Option 2 — deploy per the existing `DEPLOYMENT_GUIDE.md` plan as a password-protected synthetic showcase only**, with AWS Budgets/billing alarms configured before any resource creation (already step 2 of the guide), and with an explicit, scoped follow-up decision (not assumed by this ADR) before any real/regulated data is ever considered for this environment. Offline fallback behavior should be scoped as a separate, named design task once the hosting decision itself is approved, rather than bundled into the initial deployment approval.

## Rejected alternatives and trade-offs

- No AWS deployment at all: not rejected outright — remains the correct choice if leadership does not need a hosted, shareable demo; the owner decision below should state which is wanted.
- Full production-grade hardening before any real data exists: rejected as premature cost/complexity relative to the currently approved synthetic-only scope (CLAUDE.md, `P01_T02_APPROVAL_RECORD.md`).
- A non-AWS cloud-neutral host: not rejected on technical grounds, but not recommended as the default, since it would diverge from the already-recorded target stack without a stated reason to do so.

## Consequences and known risks

- Approving Option 2 means accepting, by design, that the ECS API endpoint is reachable by anyone with the URL — this must be clearly communicated to the owner as a known, accepted risk of the synthetic-showcase posture, not an oversight.
- Deploying without first setting AWS Budgets risks unbounded spend if the service is left running — the guide's own step 10 ("Delete stack/service after demo if no longer needed") is a manual, not automated, cost control today.
- Offline fallback remaining undesigned means the current application has no documented behavior under partial AWS outage — acceptable for a demo, but a named gap for any future production consideration.

## Migration and implementation dependencies

- Depends on: explicit owner approval and a funded AWS budget line (CLAUDE.md gate) — this ADR does not grant that approval.
- Should be sequenced after ADR-001 only if the deployed demo is expected to use real Postgres rather than in-memory state; the documented showcase plan does not require that by itself.
- Interacts with ADR-002: if any identity-aware authorization is added to the ECS API before a full Cognito implementation, that must be tracked as a separate, explicitly scoped change to the showcase posture, not silently folded into this ADR.

## Validation and acceptance criteria

- Before any resource creation: an AWS Budget and billing alarm are configured (guide step 2) and independently confirmed, not merely assumed.
- `GET /api/health` returns `mode:'synthetic-demo'`, `realAuthorization:false` from the deployed instance before it is shared with any reviewer.
- `CORS_ORIGIN` is set to the exact Amplify origin (no wildcard) before the service is considered ready for review, per the guide's existing step 8.
- A named teardown step (manual or automated) exists and is exercised at least once in a trial run before any recurring/long-lived deployment is approved.

## Required owner or stakeholder decision

1. Approve (or decline) AWS deployment of the synthetic showcase per the existing `DEPLOYMENT_GUIDE.md` plan, with an associated AWS budget.
2. Approve the explicit, disclosed risk that the ECS API is reachable by anyone with its URL, for the synthetic-showcase posture only.
3. Decide whether to scope offline-fallback behavior as a follow-on design task now or defer it until after the hosting decision is exercised at least once.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **NOT GRANTED — remains outstanding.** This acceptance approves only the architecture *direction* for the deployment plan described in `DEPLOYMENT_GUIDE.md` (Option 2); actual AWS deployment authorization and the associated AWS budget are a separate, explicit gate under CLAUDE.md and are **not** granted by this ADR acceptance.
2. **NOT ACTIONABLE — contingent on item 1.** The disclosed ECS-reachability risk cannot be "accepted in production" until deployment itself is separately approved; recorded here only as a known characteristic of the Option 2 plan if deployment is later authorized.
3. **OUTSTANDING.** Offline-fallback behavior scoping has not been decided — no design task has been created or scheduled.
