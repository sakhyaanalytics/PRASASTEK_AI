# ADR-001 — Persistence, Repository Ports & Database Selection

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** GAP-004, GAP-000 (provenance), P01-T04 Foundation Acceptance Decision 2 (Repository — systems/evidence inventory port deferral)
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — PostgreSQL behind the existing injected ports (Option 2), adapter-only migration approach, no domain/application code change
**Implementation status:** NOT IMPLEMENTED — no Postgres adapter exists; all state remains in-memory (GAP-004 unchanged, still OPEN)

## Context and business problem

Every governance workflow in the current repository (risk evaluation, mock-agent propose/resolve, governed RAG, approval, monitoring) is implemented behind an injected Repository-style port, but every existing adapter is an **in-memory, single-process** implementation:

- `server/adapters/localSystemFactsAdapter.mjs` (risk facts — 3 hardcoded fixtures)
- `server/adapters/inMemoryAgentPendingStore.mjs` (single-slot pending mock action)
- `server/adapters/localRagKnowledgeAdapter.mjs` (2 fixed RAG sources/answers)
- `server/adapters/inMemoryApprovalStatusStore.mjs` (single approval status value)
- `server/adapters/inMemoryAlertStateStore.mjs` (single alert boolean)
- The `log()` closure in `server/index.mjs` (in-memory audit array)
- `server/data.mjs` — `systems`/`evidence` fixture arrays, read **directly** by `GET /api/state` and `GET /api/audit/export`, not through any injected port

PRASASTEK AI's target stack (CLAUDE.md) names PostgreSQL as the intended persistence technology, behind adapters, with the domain core never importing cloud SDKs. No database currently exists in this repository, and none has been selected through a documented decision process — this ADR is that decision point.

## Current architecture and verified limitations

- All governance state (`audit`, `approvalStatus`, `alertRaised`, `pending`) is process-memory only; a server restart silently resets it to defaults (GAP-004).
- There is no multi-instance consistency: running two API processes behind a load balancer would give each caller a different, diverging state.
- The `systems`/`evidence` inventory is read directly from `server/data.mjs` module-level arrays by two GET routes, bypassing the Repository port pattern used everywhere else. This was explicitly identified and deferred during P01-T04 foundation closure (Decision 2) because no governance decision currently consults it — wrapping it then would have been a speculative abstraction with no caller.
- The five *decision-relevant* ports (risk facts, pending-action state, RAG sources/answers, approval status, alert state, audit recording) are genuinely swappable — each is unit-tested with a swapped test double — so the domain/application layers established in P01-T04 do not need to change to add real persistence; only new adapters are required.

## Applicable governance requirements

- CLAUDE.md target stack: "PostgreSQL/S3/Cognito... behind adapters."
- CLAUDE.md hard invariant: "Domain core must not import AWS or Snowflake SDKs" — any Postgres/RDS client must live only in a new adapter module, never in `server/domain/*` or `server/application/*`.
- CLAUDE.md hard invariant: "No secrets, regulated customer data, or AWS deployment without explicit approval and budget."

## Architectural options considered

1. **Continue in-memory only.** Zero migration cost, but GAP-004 remains open indefinitely; not viable once any multi-instance or durability requirement is approved.
2. **PostgreSQL behind the existing injected ports (target-stack aligned).** New adapter modules implement the exact same port function signatures already proven by the in-memory adapters (`getSystemRiskFacts`, `getApprovalStatus`/`setApprovalStatus`, `getAlertRaised`/`setAlertRaised`, `getPending`/`setPending`, `recordAudit`, plus a new systems/evidence inventory repository port). No domain or application file changes are required — only `server/index.mjs`'s wiring changes which adapter is injected.
3. **A different managed database (e.g., DynamoDB or another NoSQL store).** Rejected: contradicts the explicit PostgreSQL target-stack decision already recorded in CLAUDE.md, and the audit/evidence/approval data model is naturally relational (foreign-key relationships between systems, evidence, audit events, and approvals).
4. **An embedded file-based database (e.g., SQLite) as an interim durability step short of full PostgreSQL/RDS.** Offers durability without new AWS spend, but diverges from the target stack and would require a second migration later; only worth considering if the owner wants durability before AWS/budget approval exists.

## Security, privacy and compliance implications

- A real database introduces encryption-at-rest, network-isolation (private subnet, per `deploy/aws/SECURITY_GATES.md`), and retention-policy obligations that do not exist for an in-memory store.
- Until real identity (ADR-002) and evidence admissibility (ADR-003) exist, a durable database does **not** by itself make any decision admissible, authoritative, or compliant — it only changes where synthetic data is stored.
- Credentials for any real adapter must go through a secrets manager, never environment-variable literals committed to the repository (consistent with the existing `secretlint` gate).

## Engineering complexity and operating-cost considerations

- Complexity: schema design (systems, evidence, audit, approval, pending-action tables), a migration framework, and connection-pool management — moderate, bounded by the small number of existing ports.
- Cost: RDS/Aurora is new recurring AWS spend, gated by CLAUDE.md's explicit no-AWS-without-budget-approval invariant; this ADR does not request or assume that approval.
- Testing: CI would need either a real ephemeral Postgres instance (e.g., a container) or a continued in-memory double for fast unit tests, with a smaller integration-test layer against real Postgres.

## Recommended option

**Option 2 — PostgreSQL behind the existing injected ports**, implemented only as new adapter modules, with zero changes to `server/domain/*.mjs` or `server/application/*.mjs`. This is the option that is both target-stack aligned and lowest-risk, because the hexagonal boundary work already completed in P01-T04 is the exact enabling precondition: every decision-relevant port is already a real, swappable seam.

This recommendation also resolves the deferred systems/evidence inventory Repository port (P01-T04 Decision 2) by giving that read path a real injected port backed by the same database, rather than continuing to read `server/data.mjs` arrays directly.

## Rejected alternatives and trade-offs

- In-memory only: rejected as a long-term answer — only acceptable for continued synthetic-demo-only operation, not for any future production or multi-instance requirement.
- Non-relational store: rejected — contradicts the already-recorded target stack and the natural relational shape of this data.
- SQLite interim step: not rejected outright, but not recommended as the default path; flagged as an option the owner may choose if AWS budget approval is delayed but durability is wanted sooner.

## Consequences and known risks

- Adds a new infrastructure dependency and a new class of operational failure (database unavailability) that the current in-memory design cannot experience.
- Requires a migration/versioning strategy for schema changes going forward.
- Does not, by itself, address GAP-007/GAP-008 (state/audit atomicity) — see ADR-008; a relational database makes a future transactional fix easier but does not implement it automatically.

## Migration and implementation dependencies

- Depends on: AWS/budget approval (CLAUDE.md gate) before any RDS/Aurora resource is provisioned.
- Depends on: a schema design pass covering systems, evidence, audit, approval-status, and pending-action entities.
- Should be sequenced before or alongside ADR-003 (evidence admissibility), since evidence records are a natural beneficiary of real persistence.
- Should be sequenced before ADR-008 (state/audit atomicity) if a transactional fix is desired, since atomic multi-table writes require a real transactional database.

## Validation and acceptance criteria

- Each new Postgres-backed adapter passes the identical existing unit-test suite currently run against its in-memory counterpart, with only the test double swapped.
- The existing per-slice golden architecture tests (no `node:fs`/`aws-sdk`/`@aws-sdk/`/`snowflake-sdk` import in any `server/domain/*.mjs`) continue to pass unmodified.
- No change to any existing HTTP response contract (`API_CONTRACTS.md`).
- A documented data-retention and encryption policy exists before any real (non-synthetic) data is stored.

## Required owner or stakeholder decision

1. Approve (or defer) AWS/budget authorization for an RDS/Aurora PostgreSQL instance.
2. Approve the recommended "adapter-only" migration approach versus an interim SQLite step.
3. Assign a future milestone to implement the systems/evidence inventory Repository port on the same database.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **NOT GRANTED — remains outstanding.** AWS/budget authorization for RDS/Aurora is a separate spend/deployment gate under CLAUDE.md ("No secrets, regulated customer data, or AWS deployment without explicit approval and budget") and is explicitly not covered by this architecture-direction approval.
2. **RESOLVED.** The adapter-only migration approach (Option 2) is approved as the architecture direction; the SQLite-interim alternative is not adopted.
3. **OUTSTANDING.** No future milestone or owner has been assigned for the systems/evidence inventory Repository port; this remains unassigned.
