# PRASASTEK AI — Current-State Architecture

**Status:** Describes the architecture that actually exists in this repository today, as extracted across P01-T04-S1 through S5. It is not a target-state or future-enterprise architecture document. Every component below is either a pure in-process function, an in-memory adapter, or the existing Node `http` server — there is no database, no cloud SDK, and no external network call anywhere in this stack. See [API_CONTRACTS.md](API_CONTRACTS.md) for the exact per-endpoint contracts this architecture serves.

**RN04 authoritative text:** not found in this repository or the accessible filesystem (see the note at the top of `API_CONTRACTS.md` and GAP-000 in [GAP_REGISTER.md](../../GAP_REGISTER.md)). This document is built from the actual `server/` source tree, not from canonical RN04 prose.

---

## Layered architecture diagram

```mermaid
flowchart TD
    UI["React UI<br/>(src/App.tsx + src/*Client.mjs)"]
    HTTP["Node HTTP Adapter<br/>(server/index.mjs — routing, CORS, body parsing)"]
    APP["Application Services<br/>(server/application/*.mjs)"]
    DOM["Pure Domain Governance Rules<br/>(server/domain/*.mjs)"]

    UI -->|fetch via apiClient.mjs| HTTP
    HTTP --> APP
    APP --> DOM

    subgraph IMPLEMENTED["IMPLEMENTED — in-memory / local synthetic adapters"]
        direction LR
        A1["Local system facts adapter<br/>(localSystemFactsAdapter.mjs)"]
        A2["Mock pending-action store<br/>(inMemoryAgentPendingStore.mjs)"]
        A3["Synthetic RAG adapter<br/>(localRagKnowledgeAdapter.mjs)"]
        A4["Approval status store<br/>(inMemoryApprovalStatusStore.mjs)"]
        A5["Monitoring alert store<br/>(inMemoryAlertStateStore.mjs)"]
        A6["In-memory audit recording<br/>(log() closure in server/index.mjs)"]
    end

    APP -.->|injected port| A1
    APP -.->|injected port| A2
    APP -.->|injected port| A3
    APP -.->|injected port| A4
    APP -.->|injected port| A5
    APP -.->|injected port| A6

    subgraph FUTURE["NOT IMPLEMENTED — future enterprise integrations (no code exists for any of these)"]
        direction LR
        F1["PostgreSQL"]
        F2["S3 evidence storage"]
        F3["Cognito identity"]
        F4["Snowflake governed RAG / Cortex Search"]
        F5["Bedrock / real LLM"]
        F6["Real agent tool execution"]
        F7["Real telemetry / APM monitoring"]
    end

    A1 -.-x F4
    A3 -.-x F4
    A3 -.-x F5

    classDef implemented fill:#1f6f43,stroke:#0f3d25,color:#ffffff;
    classDef future fill:#6b1f1f,stroke:#3d0f0f,color:#ffffff,stroke-dasharray: 5 5;
    class A1,A2,A3,A4,A5,A6 implemented;
    class F1,F2,F3,F4,F5,F6,F7 future;
```

The dashed red boundary and the `-.-x` ("blocked"/not-wired) edges mark capabilities that **do not exist in this repository at all** — they are not partially built, stubbed, or feature-flagged off; there is zero code for them. The solid green boundary marks what genuinely runs today, entirely in-process, entirely synthetic.

---

## Five-workflow inventory

### 1. Risk evaluation (`POST /api/risk/evaluate`)

| Aspect | Detail |
|---|---|
| Domain module | [server/domain/riskEvaluation.mjs](../../server/domain/riskEvaluation.mjs) — `evaluateRisk(facts)` |
| Application service | [server/application/riskEvaluationService.mjs](../../server/application/riskEvaluationService.mjs) — `createRiskEvaluationService({getSystemRiskFacts, recordAudit})` |
| Contract module | [server/contracts/riskContract.mjs](../../server/contracts/riskContract.mjs) |
| Adapter | [server/adapters/localSystemFactsAdapter.mjs](../../server/adapters/localSystemFactsAdapter.mjs) — hardcoded 3-fixture fact map |
| Injected dependencies | `getSystemRiskFacts` (facts lookup), `recordAudit` (audit write) |
| State behavior | Stateless — pure decision over fixed facts; never mutates `systems`/`evidence`/`approvalStatus`/`alertRaised` |
| Audit behavior | Exactly one `RISK` event per call, outcome `DENIED`/`REVIEW` |
| Test coverage | `tests/riskEvaluationDomain.test.mjs`, `tests/riskEvaluationService.test.mjs`, `tests/localSystemFactsAdapter.test.mjs`, `tests/riskContract.test.mjs`, 4 cases in `tests/api.test.mjs` |
| Known limitations | Facts are 3 hardcoded fixtures, not a real legal/control/authorization source of record; no policy engine |

### 2. Mock action governance (`POST /api/agent/propose` + `POST /api/agent/resolve`)

| Aspect | Detail |
|---|---|
| Domain module | [server/domain/agentAuthorization.mjs](../../server/domain/agentAuthorization.mjs) — `evaluateMockAgentProposal`, `evaluateMockAgentResolution` |
| Application service | [server/application/agentGovernanceService.mjs](../../server/application/agentGovernanceService.mjs) — `createAgentGovernanceService({getPending, setPending, generateDecisionId, recordAudit})` |
| Contract module | [server/contracts/agentContract.mjs](../../server/contracts/agentContract.mjs) |
| Adapter | [server/adapters/inMemoryAgentPendingStore.mjs](../../server/adapters/inMemoryAgentPendingStore.mjs) — single-slot in-memory pending record |
| Injected dependencies | `getPending`/`setPending` (pending-state port), `generateDecisionId` (shares the same counter as audit ids — cosmetic only), `recordAudit` |
| State behavior | Single-slot: a new proposal always replaces any prior pending action, including an unresolved one; resolution clears pending only on success |
| Audit behavior | One `AGENT` event per propose call; one `AGENT` event per **successful** resolve call (rejected resolutions write no audit event) |
| Test coverage | `tests/agentApi.test.mjs`, `tests/agentAuthorizationDomain.test.mjs`, `tests/agentGovernanceService.test.mjs`, `tests/inMemoryAgentPendingStore.test.mjs`, `tests/agentContract.test.mjs` |
| Known limitations | `Number(null)===0` null-amount coercion quirk; `executed:false` always — no real tool call exists; id-bound stale/replay protection only, no expiry/nonce; `role==='approver'` is unauthenticated |

### 3. Synthetic RAG governance (`POST /api/rag/query`)

| Aspect | Detail |
|---|---|
| Domain module | [server/domain/ragAuthorization.mjs](../../server/domain/ragAuthorization.mjs) — `detectRestrictedKeywordMatch`, `evaluateRagAuthorization` |
| Application service | [server/application/ragQueryService.mjs](../../server/application/ragQueryService.mjs) — `createRagQueryService({getPermittedSources, generateAnswer, recordAudit})` |
| Contract module | [server/contracts/ragContract.mjs](../../server/contracts/ragContract.mjs) |
| Adapter | [server/adapters/localRagKnowledgeAdapter.mjs](../../server/adapters/localRagKnowledgeAdapter.mjs) — 2 fixed synthetic sources, 2 fixed answer strings |
| Injected dependencies | `getPermittedSources` (citation port, **never called on DENY**), `generateAnswer` (answer-text port), `recordAudit` |
| State behavior | Stateless — pure decision; never mutates any store |
| Audit behavior | One `RAG` event per call, `DENIED`/`ALLOWED` |
| Test coverage | `tests/ragApi.test.mjs`, `tests/ragAuthorizationDomain.test.mjs`, `tests/ragQueryService.test.mjs`, `tests/localRagKnowledgeAdapter.test.mjs`, `tests/ragContract.test.mjs` |
| Known limitations | Lexical keyword regex only, not content-level ACL; 600-char truncation occurs before keyword detection, so a restricted term past char 600 is undetected; no real Snowflake/Cortex/Bedrock integration anywhere |

### 4. Governance approval (`POST /api/approval`)

| Aspect | Detail |
|---|---|
| Domain module | [server/domain/approvalAuthorization.mjs](../../server/domain/approvalAuthorization.mjs) — `evaluateApprovalDecision` |
| Application service | [server/application/approvalGovernanceService.mjs](../../server/application/approvalGovernanceService.mjs) — `createApprovalGovernanceService({getApprovalStatus, setApprovalStatus, recordAudit})` |
| Contract module | [server/contracts/approvalContract.mjs](../../server/contracts/approvalContract.mjs) |
| Adapter | [server/adapters/inMemoryApprovalStatusStore.mjs](../../server/adapters/inMemoryApprovalStatusStore.mjs) — single in-memory status value |
| Injected dependencies | `getApprovalStatus`/`setApprovalStatus` (status port), `recordAudit` |
| State behavior | Overwrite-only, no idempotency guard; status written only on an authorized outcome |
| Audit behavior | One `APPROVAL` event only on an authorized outcome; an unauthorized (403) request writes neither state nor audit |
| Test coverage | `tests/approvalApi.test.mjs`, `tests/approvalAuthorizationDomain.test.mjs`, `tests/approvalGovernanceService.test.mjs`, `tests/inMemoryApprovalStatusStore.test.mjs`, `tests/approvalContract.test.mjs` |
| Known limitations | `role==='approver'` unauthenticated; no separation-of-duties check; no system/model-version binding; no evidence/critical-control check wired in; no durable/signed record; **state can change before the audit write, per GAP-007** |

### 5. Monitoring trigger (`POST /api/monitor/trigger`)

| Aspect | Detail |
|---|---|
| Domain module | [server/domain/monitoringAuthorization.mjs](../../server/domain/monitoringAuthorization.mjs) — `evaluateMonitoringTrigger` |
| Application service | [server/application/monitoringGovernanceService.mjs](../../server/application/monitoringGovernanceService.mjs) — `createMonitoringGovernanceService({getAlertRaised, setAlertRaised, recordAudit})` |
| Contract module | [server/contracts/monitorContract.mjs](../../server/contracts/monitorContract.mjs) — always accepts, empty error catalog |
| Adapter | [server/adapters/inMemoryAlertStateStore.mjs](../../server/adapters/inMemoryAlertStateStore.mjs) — single in-memory boolean |
| Injected dependencies | `getAlertRaised`/`setAlertRaised` (alert-state port), `recordAudit` |
| State behavior | Unconditional set-to-`true` on every call; nothing ever resets it to `false`; no idempotency |
| Audit behavior | One `MONITOR` event per call, unconditionally, growing unbounded on repeat triggers |
| Test coverage | `tests/monitorApi.test.mjs`, `tests/monitoringAuthorizationDomain.test.mjs`, `tests/monitoringGovernanceService.test.mjs`, `tests/inMemoryAlertStateStore.test.mjs`, `tests/monitorContract.test.mjs` |
| Known limitations | No real change-detection logic exists anywhere; this is a button, not a monitor; domain's fail-closed rejection branch is unreachable via the current HTTP contract; **state can change before the audit write, per GAP-008** |

---

## RN04 Ports & Adapters matrix

Distinguishing a genuinely injected, swappable function ("a valid injected function") from a complete enterprise integration, per this task's explicit instruction. **Reassessed by P01-T04-S6-D against RN04's six named port categories** (Repository, Evidence, Policy, RAG, LLM, Tool); no new port, adapter, or interface-only seam was added in this task — only a reclassification where the existing evidence was inconsistently scored, plus explicit deferral dispositions for the gaps that remain. **Updated at P01-T04 foundation-closure (2026-11-21):** the project owner explicitly accepted the four DEFERRED dispositions below for foundation-stage closure — see [P01_T04_FOUNDATION_ACCEPTANCE.md](P01_T04_FOUNDATION_ACCEPTANCE.md) Decision 2 and Decision 3, and `GAP_REGISTER.md` Section N for the full per-category rationale and the restrictions that bound each decision. Owner acceptance of a deferral is not implementation — none of the four deferred rows below is implemented by this update.

| Port | Classification | Evidence |
|---|---|---|
| Repository — risk-fact lookup | **IMPLEMENTED** — local synthetic adapter. | `getSystemRiskFacts` (`localSystemFactsAdapter.mjs`) is a real injected port, used by `riskEvaluationService`, covered by a unit test that swaps in a test double. Reclassified from PARTIAL in S6-B: the same bar already used for Audit/Approval-state/Monitoring-state below (real injected seam + working local adapter + swapped-test-double coverage) applies here too, regardless of the adapter being local/synthetic. |
| Repository — systems/evidence inventory access | **DEFERRED — OWNER ACCEPTED** (for foundation-stage deferral; not implemented) | `GET /api/state`/`GET /api/audit/export` read `systems`/`evidence` directly as module-level arrays from `server/data.mjs`, not through an injected repository port. No new repository abstraction was added for this read-only inventory path — it is not consulted by any governance decision, so wrapping it now would be a speculative abstraction with no current consumer. The project owner accepted this deferral for P01-T04 foundation closure on 2026-11-21 (see P01_T04_FOUNDATION_ACCEPTANCE.md Decision 2); the port remains unimplemented. |
| Evidence | **DEFERRED — OWNER ACCEPTED** (for foundation-stage deferral; not implemented) | `evidence` fixtures are readable via `GET /api/state`/`GET /api/audit/export`, but no governance decision consults evidence status, and connecting evidence into risk authorization requires a separately approved evidence-admissibility design that does not yet exist. No interface-only "evidence port" was added here: one with no real consumer would be an unused adapter manufactured to make a completeness checklist green. The project owner accepted this deferral for P01-T04 foundation closure on 2026-11-21 (see P01_T04_FOUNDATION_ACCEPTANCE.md Decision 2). See "Critical evidence relationship" below. |
| Policy | **PARTIAL BY DESIGN — OWNER ACCEPTED** | The domain/application separation is real (five pure domain modules, each injected into its application service, golden-architecture-tested for no HTTP/DB/network dependency). An external policy engine or LLM-dependent policy authorization is out of scope for this phase by explicit rule — the existing deterministic pure-function rules are the correct, complete implementation for this phase, not a gap to close. The project owner accepted this deterministic-partial design as appropriate for the current foundation on 2026-11-21 (see P01_T04_FOUNDATION_ACCEPTANCE.md Decision 3) — no complete enterprise policy-management engine exists or is claimed. |
| RAG | **IMPLEMENTED** — synthetic local adapter only. | `getPermittedSources`/`generateAnswer` (`ragQueryService.mjs`) is a real injected port pair with a working local adapter (`localRagKnowledgeAdapter.mjs`), covered by unit tests with swapped test doubles (including a dedicated test that the DENY path never calls the source port at all). Reclassified from PARTIAL in S6-B for the same consistency reason as risk-fact lookup above — the adapter being local/synthetic does not disqualify the port itself from IMPLEMENTED; introducing real Snowflake/embedding/network retrieval remains out of scope, so this synthetic adapter is the correct and complete implementation for this phase, not a partial one. |
| LLM | **DEFERRED — OWNER ACCEPTED** (for foundation-stage deferral; not implemented) | No dedicated LLM-shaped port or Bedrock SDK import exists. `ragQueryService`'s `generateAnswer` port (`(input:{role:string}) => string`) is already the de facto future swap-in point for a real LLM call, without any `ragQueryService` change. A second, parallel, never-called "LLM port" today would duplicate that seam solely for checklist appearance. The project owner accepted this deferral for P01-T04 foundation closure on 2026-11-21 (see P01_T04_FOUNDATION_ACCEPTANCE.md Decision 2). |
| Tool | **DEFERRED — OWNER ACCEPTED** (for foundation-stage deferral; not implemented) | No tool-invocation port exists; `mock_refund` is a label on a decision object, never a callable, and `resolvePendingAction` unconditionally returns `executed:false`. Real tool execution is prohibited and the `executed:false` invariant must be preserved — an interface-only "tool port" would have no permitted caller under that rule. The project owner accepted this deferral for P01-T04 foundation closure on 2026-11-21 (see P01_T04_FOUNDATION_ACCEPTANCE.md Decision 2). |
| Audit recording | **IMPLEMENTED as an injected port, not durable or atomic.** | A real, consistently injected `recordAudit` port is used by every one of the five application services (backed by the `log()` closure in `server/index.mjs`). The adapter is in-memory and non-durable (see GAP-004); the ordering relative to each port's primary state write is not atomic (see GAP-007/GAP-008/Section M). The port itself is a genuine, working seam — not an enterprise-grade (signed/durable, transactional) implementation. |
| Approval and monitoring state | **IMPLEMENTED as in-memory ports, not production persistence.** | `getApprovalStatus`/`setApprovalStatus` (`inMemoryApprovalStatusStore.mjs`) and `getAlertRaised`/`setAlertRaised` (`inMemoryAlertStateStore.mjs`) are real injected ports with working in-memory adapters. Not durable, not signed, not multi-instance safe, and not atomic with their corresponding audit write (GAP-007/GAP-008). |

No generic/abstract "port" was invented solely for architectural appearance — each port listed above is one actually used by production code and covered by at least one unit test that swaps in a test double. The four **DEFERRED — OWNER ACCEPTED** rows above (Repository inventory access, Evidence, LLM, Tool) reflect the project owner's explicit 2026-11-21 acceptance of foundation-stage deferral — see [P01_T04_FOUNDATION_ACCEPTANCE.md](P01_T04_FOUNDATION_ACCEPTANCE.md) and `GAP_REGISTER.md` Section N. Owner acceptance of a deferral changes only the approval status of deferring the work, never the implementation status of the port itself — none of the four becomes implemented by this acceptance.

---

## AI Governance capability boundaries (relationship to M01–M08)

M01–M08 are the approved target MVP capabilities per `P01_T02_APPROVAL_RECORD.md`/`P01_T02_SCOPE_PROPOSAL.md`. This section states, for each, what exists today versus what remains future work — it does not change scope or claim new completion.

| Capability | M-code | CURRENT IMPLEMENTATION | SYNTHETIC DEMONSTRATION | FUTURE ENTERPRISE IMPLEMENTATION | UNRESOLVED CONTROL GAP |
|---|---|---|---|---|---|
| AI inventory and ownership | M01 | Read-only registry display (3 fixed systems) | Entire system list is hardcoded fixture data | Create/edit/versioned registry backed by a real repository | No write/version/history layer exists at all |
| Governance decision rules | M02 | Three-gate precedence logic extracted into a pure domain function with explicit fact inputs (P01-T04-S1) | All facts for the 3 fixtures are hardcoded, not sourced from a real policy/control system | A real policy engine or rules source feeding the same gate function | No critical-control or evidence status is actually wired into this decision — see "Critical evidence relationship" below |
| Evidence admissibility | M03 | Evidence records are displayed with a `status` field (`Verified`/`Review`/`Expired`) | 4 hardcoded evidence fixtures; "Inspect"/"Add evidence" are UI stubs | Object hashing, malware scanning, quarantine workflow, and S3-backed storage | Expired/quarantined/unscanned evidence is **never checked** by any decision path — see below |
| Human approvals | — (Approval Inbox, adjacent to M02/M06) | Role-gated approve/reject decision, extracted into domain/application/adapter layers (P01-T04-S4) | `role` is an unauthenticated client-supplied string; no real identity | Authenticated independent approver identity, separation-of-duties enforcement, decision binding to a specific system/model version/policy snapshot | No self-approval prevention beyond the demo role label; no durable signed record; GAP-007 |
| RAG governance | M05 | Lexical-keyword ALLOW/DENY gate, extracted into domain/application/adapter layers (P01-T04-S3) | Keyword regex stands in for governed retrieval; 2 fixed citation sources | Snowflake Cortex Search / ABAC chunk-level filtering, real Bedrock-backed generation | 600-char truncation occurs before keyword detection; no source-level ACL system exists |
| Agentic AI governance | M06 | Threshold-bound mock refund proposal + approval-gated resolution, extracted into domain/application/adapter layers (P01-T04-S2) | `mock_refund` never executes; `executed:false` always | Real bounded tool execution with nonce/expiry-protected, parameter-bound one-use authorization | Mock-only by design (stated MVP-permanent in `P01_T02_SCOPE_PROPOSAL.md`); id-bound replay protection only, no expiry/nonce |
| Monitoring and reassessment | M07 (alerts half) | Unconditional alert trigger, extracted into domain/application/adapter layers (P01-T04-S5) | No actual change detection of any kind; a button that always fires | Real telemetry/APM-driven change detection triggering an automated reassessment | No automated reassessment exists anywhere; "governance reassessment required" is a label, not a performed action; GAP-008 |
| Leadership reporting and audit evidence | M07 (report half) / M08 | JSON audit export with an explicit non-compliance disclosure; polished UI shell | `GET /api/audit/export` is a literal in-memory JSON dump, not a generated packet | HTML/PDF assurance packet; durable, tamper-evident audit ledger | No durable or cryptographically verifiable audit trail; audit resets on process restart (GAP-004) |

### Critical evidence relationship (carried from S6-A, not modified here)

S6-A identified that the existing evidence records (`EV-102`, `EV-108`, `EV-115`, `EV-121` in `server/data.mjs`) are **not connected to the risk-evaluation or approval decision path** — `riskEvaluationService.evaluateSystemRisk` and `approvalGovernanceService.submitApprovalReview` never read `evidence` at all. This is documented here as an **enterprise capability gap**, consistent with CLAUDE.md's hard invariant that "unscanned, expired or quarantined evidence" must be inadmissible. **No test was added in this task asserting that expired evidence should be ignored, and no risk/approval behavior was modified** — per this task's explicit instruction, this gap is disclosed, not remediated. A future implementation must ensure expired, quarantined, or inadmissible evidence (e.g., the existing `EV-121` fixture, status `Expired`) cannot improperly support a favorable governance decision; today, nothing prevents it, because nothing consults evidence status during a decision at all.

---

## What this document deliberately does not claim

- No deployment architecture, AWS Amplify/ECS topology, or cloud cost model is described here — that remains in `deploy/aws/*` as unexecuted plans, per `CLAUDE.md`'s AWS-approval gate.
- No formal Architecture Decision Record (ADR) exists yet for any P01-T04 slice. RN04's own text names an ADR as a required output, but the Phase 01 execution plan (`PHASE_README.md`) separately assigns architecture decision records to **P01-T05**, a distinct, not-yet-started task. P01-T04-S6-D records this allocation explicitly rather than silently waiving it, and the project owner has now explicitly accepted that allocation for foundation closure (see [P01_T04_FOUNDATION_ACCEPTANCE.md](P01_T04_FOUNDATION_ACCEPTANCE.md) Decision 4) — see `GAP_REGISTER.md` Section N for the exact disposition.
- This document does not assert that P01-T04 (RN04) is "complete" in any broader enterprise-readiness sense — only that all five originally inline routes have now been extracted into the layered structure shown above. See `BUILD_CHECKPOINT.md`'s P01-T04-S5 "Remaining P01-T04 requirements" section for the unchanged list of what remains open.
- **Foundation acceptance record.** P01-T04 was accepted by the project owner as **FOUNDATION ACCEPTED WITH EXPLICIT DEFERRALS** on 2026-11-21, strictly for the cloud-neutral, synthetic-data architecture foundation described in this document — not for production readiness or full M01–M08 completion. See [P01_T04_FOUNDATION_ACCEPTANCE.md](P01_T04_FOUNDATION_ACCEPTANCE.md) for the full decision record.
