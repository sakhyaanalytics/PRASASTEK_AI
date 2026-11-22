# PRASASTEK AI — P01-T05 Architecture Decision Record Index

**Status:** All ADRs in this directory are **PROPOSED — OWNER REVIEW REQUIRED**. None are approved decisions. None authorize implementation, AWS spend, or deployment. This index and the ADRs it references are documentation-only outputs of task P01-T05, prepared against the P01-T04 foundation-accepted baseline (commit `164a3d292862c5e8d8bd9145d2046e466d179854`, 443 passing tests) at HEAD `f76034b494ad55e2a3752e0f63c7163997dd473e`.

## Scope basis

No dedicated P01-T05/RN05 task-prompt file exists anywhere in this repository or the accessible filesystem (checked against `RN04_source_pack/`, the repository tree, and the local Downloads archive set). The authoritative scope for this ADR package is therefore:

1. `PHASE_README.md` (recovered in `RN04_source_pack/`): "P01-T05 — Document architecture decisions (RN01,RN04): Create ADRs for data stores, IAM, RAG ACLs, mock tool, AWS hosting and offline fallback. Evidence: ADRs identify accepted/deferred choices, security risks and costs."
2. The more detailed, project-owner-accepted list in [P01_T04_FOUNDATION_ACCEPTANCE.md](../P01_T04_FOUNDATION_ACCEPTANCE.md) Decision 4, which explicitly names: data stores/persistence, IAM/trusted identity, RAG source authorization, mock-vs-real tool-execution boundaries, AWS hosting architecture, offline fallback, state/audit atomicity (GAP-007/GAP-008/Section M), and relevant security/privacy/cost implications.

No conflict was found between these two sources and the P01-T05 task instructions that requested this package; both were read before drafting (CLAUDE.md, `BUILD_CHECKPOINT.md`, `GAP_REGISTER.md`, `docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md`, `docs/architecture/API_CONTRACTS.md`, `docs/architecture/CURRENT_STATE_ARCHITECTURE.md`, `P01_T02_APPROVAL_RECORD.md`, `RN04_source_pack/PHASE_README.md`).

## ADR index

| ADR ID | Decision topic | Recommendation | Status | Related GAP IDs | Dependencies | Owner approval required |
|---|---|---|---|---|---|---|
| [ADR-001](ADR-001-persistence-repository-ports.md) | Persistence, Repository ports & database selection | PostgreSQL behind existing injected ports; new adapters only, no domain/application change | PROPOSED | GAP-004 | None (foundational) | AWS/budget approval for RDS/Aurora; adapter-only approach vs. interim SQLite |
| [ADR-002](ADR-002-trusted-identity-authorization.md) | Trusted identity, authorization, RBAC & separation of duties | Cloud-neutral verified-identity port with a Cognito-backed adapter | PROPOSED | (none dedicated; cross-ref GAP-007) | ADR-001 (recommended sequencing) | Cognito/budget approval; port-abstraction approach; separation-of-duties timing |
| [ADR-003](ADR-003-evidence-admissibility.md) | Evidence ingestion, admissibility & version binding | Introduce Evidence Repository port + domain admissibility fact now, synthetic adapter only | PROPOSED | GAP-003 | ADR-001 (durable store later) | Approve port+fact now vs. full pipeline first; fail-closed default; S3/scanning budget |
| [ADR-004](ADR-004-governed-rag-authorization.md) | Governed RAG source-level authorization & citation assurance | Generalize existing fail-closed gate to a real per-source entitlement port; Snowflake Cortex Search as target adapter | PROPOSED | (none dedicated; RAG limitations in `CURRENT_STATE_ARCHITECTURE.md`) | ADR-002 (real identity for entitlement) | Entitlement-port approach; Snowflake/budget approval; truncation-defect fix timing |
| [ADR-005](ADR-005-llm-integration-boundary.md) | LLM integration boundary & deterministic policy enforcement | Narrowly-scoped generation-only LLM port; LLM never sets a decision/outcome field | PROPOSED | (none dedicated; P01-T04 LLM port deferral) | ADR-004 (authorized content only) | Generation-only boundary rule; Bedrock/budget approval; explanatory-text scope |
| [ADR-006](ADR-006-tool-execution-human-approval.md) | Mock vs. real tool/action execution boundary & human approval | Immediate nonce/expiry hardening of the mock; real execution deferred behind ADR-002 | PROPOSED | (none dedicated; P01-T04 Tool port deferral) | ADR-002 (hard precondition for any real execution) | Nonce/expiry hardening now; whether/which first real tool; ADR-002 gating confirmation |
| [ADR-007](ADR-007-aws-hosting-offline-cost.md) | AWS hosting, network security, observability, offline fallback & cost | Deploy per existing `DEPLOYMENT_GUIDE.md` plan as a password-protected synthetic showcase only | PROPOSED | (none dedicated) | None (independently deployable) | AWS deployment + budget approval; accepted risk disclosure; offline-fallback scoping |
| [ADR-008](ADR-008-state-audit-atomicity.md) | State/audit transactional consistency | Real database transaction wrapping state + audit writes, landed together with ADR-001 | PROPOSED | GAP-007, GAP-008, Section M | ADR-001 (hard dependency) | Sequencing with ADR-001; remediate all three services together; closure criterion |

## Dependency sequence for future implementation

This sequence reflects technical prerequisites only — it does not authorize or schedule any implementation work.

```
ADR-001 (Persistence)
   |
   +--> ADR-008 (State/Audit Atomicity)        [hard dependency: needs a transactional store]
   |
   +--> ADR-003 (Evidence Admissibility)        [durable evidence store once synthetic adapter is replaced]
   |
   +--> ADR-002 (Trusted Identity)              [recommended sequencing: separation-of-duties needs durable proposer records]
          |
          +--> ADR-004 (Governed RAG Authorization)   [needs real identity for entitlement checks]
          |       |
          |       +--> ADR-005 (LLM Integration Boundary)  [must only receive already-authorized content]
          |
          +--> ADR-006 (Tool/Action Execution)   [real execution is a hard-gated future step behind ADR-002;
                                                    nonce/expiry hardening of the mock has no dependency and
                                                    may proceed independently at any time]

ADR-007 (AWS Hosting/Offline/Cost) — independently deployable; does not block or get blocked by the above,
                                      except that any production/real-data consideration must wait on
                                      ADR-002/ADR-003 regardless of hosting status.
```

## Unresolved design choices requiring project-owner or security-architecture input

None of the following are finalized by this ADR package; each ADR's "Required owner or stakeholder decision" section states its own specific open questions. At the package level, the following cross-cutting choices remain open:

1. **Sequencing priority.** Whether ADR-001 (persistence) should be pursued before ADR-002 (identity), or the reverse — both ADRs recommend persistence first for separation-of-duties support, but this is a recommendation, not a decision only the owner can ratify.
2. **AWS budget scope.** ADR-001, ADR-002, ADR-005, and ADR-007 each separately require AWS/budget approval for different services (RDS/Aurora, Cognito, Bedrock, ECS/Amplify respectively) — whether these are approved individually or as one combined budget decision is unresolved.
3. **Whether real tool execution (ADR-006, Option 3) is in scope for this product at all**, versus permanently remaining a hardened mock. This is a product-scope question, not a purely technical one.
4. **The specific real retrieval backend for Governed RAG (ADR-004)** — Snowflake Cortex Search is recommended as target-stack-aligned, but no vendor contract or cost commitment is implied or decided here.
5. **Offline-fallback behavior (ADR-007)** has no proposed design yet — only a recommendation that it be scoped as a separate task once hosting is approved.

## Governance invariant traceability (Phase D)

| Invariant (this task, Phase D) | Addressed by |
|---|---|
| 1. Not an autonomous agent development platform | ADR-006 (tool-execution boundary explicitly excludes dynamic/LLM-selected tool invocation) |
| 2. Deterministic governance controls must not depend on LLM-generated approval decisions | ADR-005 (generation-only LLM boundary; LLM never sets a decision/outcome field) |
| 3. Human approvals require trusted identity, authorization and separation of duties | ADR-002 |
| 4. Evidence must be admissible, attributable and bound to relevant versions before production reliance | ADR-003 |
| 5. Audit integrity and state consistency must address GAP-007, GAP-008 and the agent workflow failures | ADR-008 |
| 6. RAG retrieval must enforce authorization before content is released to generation | ADR-004 (and its ordering constraint referenced by ADR-005) |
| 7. Tool execution must not become real merely because a mock action has been approved | ADR-006 |
| 8. Production assumptions must remain separated from the current synthetic implementation | All eight ADRs — each explicitly distinguishes current (synthetic) state from proposed (target) state and names no capability as already delivered |

## What this package does not do

- Does not approve any ADR's recommendation.
- Does not close GAP-003, GAP-004, GAP-007, GAP-008, or the Section M extension — all remain OPEN in `GAP_REGISTER.md`.
- Does not alter P01-T04's foundation acceptance record.
- Does not modify any application source, test, dependency, or configuration file.
- Does not begin P01-T06, Phase 02, cloud provisioning, real RAG/LLM integration, tool execution, or agent implementation.
