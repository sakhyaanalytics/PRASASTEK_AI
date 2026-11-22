# Enterprise Connector Architecture

> **Reference:** General industry terminology (systems-of-record integration, identity-provider
> federation, SIEM/ITSM connectors); no single external standard governs this topic. This page
> is a general orientation only. No claim is made that this product implements any real
> enterprise connector, and this page is not security or integration advice.

## What this topic generally covers

An enterprise AI-governance platform typically needs to connect to external systems of record —
identity providers, data warehouses, document/evidence stores, ticketing/ITSM systems, and
security monitoring (SIEM) platforms — rather than operating on its own isolated data. How that
connection layer is architected (tightly coupled vs. ported/adapted, synchronous vs.
event-driven) materially affects how swappable and auditable those integrations are.

## A. Implemented MVP capability

This repository has a real, consistently used **injected-ports pattern**: every governance
decision depends on an abstract port shape (e.g., `getSystemRiskFacts`,
`getPermittedSources`/`generateAnswer`, `getApprovalStatus`/`setApprovalStatus`,
`getAlertRaised`/`setAlertRaised`, `getPending`/`setPending`, `recordAudit`), resolved by a
concrete adapter at the HTTP layer in [`server/index.mjs`](../../server/index.mjs). See
[11-architecture/backend-architecture.md](../11-architecture/backend-architecture.md) and
[`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s
Ports & Adapters matrix for the full detail, not duplicated here. This is genuinely the *seam* a
real connector would plug into — each port is unit-tested with a swapped test double, proving
the abstraction is real, not decorative.

What does **not** exist: zero real external connectors. Every adapter today is in-memory or a
local hardcoded fixture —
[`server/adapters/localSystemFactsAdapter.mjs`](../../server/adapters/localSystemFactsAdapter.mjs),
[`server/adapters/localRagKnowledgeAdapter.mjs`](../../server/adapters/localRagKnowledgeAdapter.mjs),
[`server/adapters/inMemoryAgentPendingStore.mjs`](../../server/adapters/inMemoryAgentPendingStore.mjs),
[`server/adapters/inMemoryApprovalStatusStore.mjs`](../../server/adapters/inMemoryApprovalStatusStore.mjs),
[`server/adapters/inMemoryAlertStateStore.mjs`](../../server/adapters/inMemoryAlertStateStore.mjs).
No identity provider, data warehouse, document store, ticketing system, or SIEM is connected
anywhere in this repository.

## B. Approved architecture

Four accepted ADRs each name a specific future connector direction, as architecture direction
only — none implemented, and each with its own outstanding budget/vendor gate:

- [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md) — PostgreSQL behind
  the existing ports; AWS/budget approval for RDS/Aurora outstanding.
- [ADR-002](../architecture/adr/ADR-002-trusted-identity-authorization.md) — a cloud-neutral
  identity port with an AWS Cognito-backed adapter; Cognito/budget approval outstanding.
- [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md) — a real per-source
  entitlement port, with Snowflake Cortex Search named as the target retrieval adapter;
  Snowflake budget/vendor commitment outstanding.
- [ADR-005](../architecture/adr/ADR-005-llm-integration-boundary.md) — a generation-only LLM
  port, with AWS Bedrock named as the target model host; Bedrock budget approval outstanding.

See each ADR's own "Disposition of owner/stakeholder decisions" section for the exact
outstanding items; not re-summarized further here.

## C. Proposed enterprise target state

A real enterprise connector layer would need, in general terms: a documented
connector-onboarding process (how a new systems-of-record integration is scoped, approved, and
secured), credential management through a secrets manager rather than code, and — likely — SIEM
export for security monitoring, ITSM ticketing integration for operational workflows (e.g.,
escalating a REVIEW outcome to a ticket), and document-management-system evidence ingestion.
None of this is designed, scheduled, or decided here.

## D. Future engineering backlog

- The four named ADR connector directions above (PostgreSQL, Cognito, Snowflake Cortex Search,
  Bedrock) — each architecture direction only, each with a distinct outstanding budget/vendor
  gate per its own disposition record.
- **SIEM export, ITSM ticketing integration, and document-management-system evidence ingestion
  are entirely future and undecided — no ADR addresses any of these three specifically.** This
  is noted here as an open backlog item in its own right, not implied by any existing ADR or GAP
  ID.
- The deferred systems/evidence inventory Repository port (`GET /api/state`/
  `GET /api/audit/export` currently read `server/data.mjs` arrays directly, bypassing the port
  pattern) — owner-accepted deferral, tracked in `GAP_REGISTER.md` Section N/O and addressed in
  direction only by [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md).

## Related

- [11-architecture/backend-architecture.md](../11-architecture/backend-architecture.md)
- [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)
- [docs/architecture/adr/README.md](../architecture/adr/README.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
