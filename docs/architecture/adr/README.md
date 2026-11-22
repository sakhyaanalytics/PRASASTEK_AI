# PRASASTEK AI — P01-T05 Architecture Decision Record Index

**Status:** All eight ADRs in this directory are **ACCEPTED — OWNER APPROVED (architecture direction only)**, effective 2026-11-21. See [P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md) for the full acceptance record. Owner approval covers the recommended architecture *direction* in each ADR only — it does **not** authorize implementation, AWS spend, vendor procurement, or deployment; each ADR's own "Disposition of owner/stakeholder decisions" section (added 2026-11-21) states exactly which vendor/budget/implementation decisions remain outstanding. No application source, test, dependency, or configuration file was changed to produce this acceptance. This index and the ADRs it references were originally prepared as documentation-only outputs of task P01-T05, against the P01-T04 foundation-accepted baseline (commit `164a3d292862c5e8d8bd9145d2046e466d179854`, 443 passing tests) at HEAD `f76034b494ad55e2a3752e0f63c7163997dd473e`.

## Scope basis

No dedicated P01-T05/RN05 task-prompt file exists anywhere in this repository or the accessible filesystem (checked against `RN04_source_pack/`, the repository tree, and the local Downloads archive set). The authoritative scope for this ADR package is therefore:

1. `PHASE_README.md` (recovered in `RN04_source_pack/`): "P01-T05 — Document architecture decisions (RN01,RN04): Create ADRs for data stores, IAM, RAG ACLs, mock tool, AWS hosting and offline fallback. Evidence: ADRs identify accepted/deferred choices, security risks and costs."
2. The more detailed, project-owner-accepted list in [P01_T04_FOUNDATION_ACCEPTANCE.md](../P01_T04_FOUNDATION_ACCEPTANCE.md) Decision 4, which explicitly names: data stores/persistence, IAM/trusted identity, RAG source authorization, mock-vs-real tool-execution boundaries, AWS hosting architecture, offline fallback, state/audit atomicity (GAP-007/GAP-008/Section M), and relevant security/privacy/cost implications.

No conflict was found between these two sources and the P01-T05 task instructions that requested this package; both were read before drafting (CLAUDE.md, `BUILD_CHECKPOINT.md`, `GAP_REGISTER.md`, `docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md`, `docs/architecture/API_CONTRACTS.md`, `docs/architecture/CURRENT_STATE_ARCHITECTURE.md`, `P01_T02_APPROVAL_RECORD.md`, `RN04_source_pack/PHASE_README.md`).

## ADR index

| ADR ID | Decision topic | Recommendation | Status | Related GAP IDs | Dependencies | Owner approval required |
|---|---|---|---|---|---|---|
| [ADR-001](ADR-001-persistence-repository-ports.md) | Persistence, Repository ports & database selection | PostgreSQL behind existing injected ports; new adapters only, no domain/application change | **ACCEPTED — OWNER APPROVED** (direction only) | GAP-004 (OPEN) | None (foundational) | Direction approved; AWS/budget approval for RDS/Aurora still **outstanding**; inventory-port milestone still unassigned |
| [ADR-002](ADR-002-trusted-identity-authorization.md) | Trusted identity, authorization, RBAC & separation of duties | Cloud-neutral verified-identity port with a Cognito-backed adapter | **ACCEPTED — OWNER APPROVED** (direction only) | (none dedicated; cross-ref GAP-007) | ADR-001 (recommended sequencing) | Direction + port-abstraction approach approved; Cognito/budget approval still **outstanding**; separation-of-duties timing still undecided |
| [ADR-003](ADR-003-evidence-admissibility.md) | Evidence ingestion, admissibility & version binding | Introduce Evidence Repository port + domain admissibility fact now, synthetic adapter only | **ACCEPTED — OWNER APPROVED** (direction only) | GAP-003 (OPEN) | ADR-001 (durable store later) | Direction + fail-closed default approved; S3/scanning pipeline milestone and budget still unassigned |
| [ADR-004](ADR-004-governed-rag-authorization.md) | Governed RAG source-level authorization & citation assurance | Generalize existing fail-closed gate to a real per-source entitlement port; Snowflake Cortex Search as target adapter | **ACCEPTED — OWNER APPROVED** (direction only) | (none dedicated; RAG limitations in `CURRENT_STATE_ARCHITECTURE.md`) | ADR-002 (real identity for entitlement) | Entitlement-port direction approved; Snowflake/budget approval still **outstanding**; truncation-defect fix timing still undecided |
| [ADR-005](ADR-005-llm-integration-boundary.md) | LLM integration boundary & deterministic policy enforcement | Narrowly-scoped generation-only LLM port; LLM never sets a decision/outcome field | **ACCEPTED — OWNER APPROVED** (direction only) | (none dedicated; P01-T04 LLM port deferral) | ADR-004 (authorized content only) | Generation-only boundary rule approved; Bedrock/budget approval still **outstanding**; explanatory-text scope still undecided |
| [ADR-006](ADR-006-tool-execution-human-approval.md) | Mock vs. real tool/action execution boundary & human approval | Immediate nonce/expiry hardening of the mock; real execution deferred behind ADR-002 | **ACCEPTED — OWNER APPROVED** (direction only) | (none dedicated; P01-T04 Tool port deferral) | ADR-002 (hard precondition for any real execution) | Nonce/expiry hardening approved now; whether/which first real tool still undecided; ADR-002 gating confirmed |
| [ADR-007](ADR-007-aws-hosting-offline-cost.md) | AWS hosting, network security, observability, offline fallback & cost | Deploy per existing `DEPLOYMENT_GUIDE.md` plan as a password-protected synthetic showcase only | **ACCEPTED — OWNER APPROVED** (direction only — **deployment/spend NOT authorized**) | (none dedicated) | None (independently deployable) | Plan direction approved **if/when deployment is separately authorized**; AWS deployment + budget approval remain **outstanding and NOT granted**; offline-fallback scoping still undecided |
| [ADR-008](ADR-008-state-audit-atomicity.md) | State/audit transactional consistency | Real database transaction wrapping state + audit writes, landed together with ADR-001 | **ACCEPTED — OWNER APPROVED** (direction only) | GAP-007 (OPEN), GAP-008 (OPEN), Section M (OPEN) | ADR-001 (hard dependency) | Sequencing with ADR-001 and joint remediation approved; GAP-007/008/Section M confirmed to remain OPEN until implemented and validated |

**See [P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md) for the full acceptance record, including the per-ADR "Disposition of owner/stakeholder decisions" detail.**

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

## What this package does (as of the 2026-11-21 owner acceptance) and does not do

**Now does:** Records the project owner's explicit approval of each ADR's recommended architecture *direction* (Section 2 of [P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)).

**Still does not do:**
- Does not authorize any vendor selection, budget, procurement, or spend — each ADR's "Disposition of owner/stakeholder decisions" section names exactly which of those remain outstanding and NOT granted.
- Does not close GAP-003, GAP-004, GAP-007, GAP-008, or the Section M extension — all remain OPEN in `GAP_REGISTER.md`.
- Does not alter P01-T04's foundation acceptance record.
- Does not modify any application source, test, dependency, or configuration file.
- Does not begin P01-T06, Phase 02, cloud provisioning, real RAG/LLM integration, tool execution, or agent implementation.
- Does not authorize AWS deployment of any kind (ADR-007 direction is accepted only for *if/when* deployment is separately approved).
