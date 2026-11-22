# Architecture Decision Record Register (Index)

**Status: All 8 ADRs are "ACCEPTED — OWNER APPROVED (architecture direction only)."** Direction approval is **not** implementation, spend, or deployment authorization — each ADR's own "Disposition of owner/stakeholder decisions" section states exactly which vendor/budget/implementation decisions remain outstanding. The authoritative, complete register is [`docs/architecture/adr/README.md`](../architecture/adr/README.md) — this page is a short pointer organized by the decision each ADR addresses, for readers who don't yet know the ADR numbers.

| If you're wondering about… | See | Addresses gap(s) |
|---|---|---|
| Why backend state resets on restart | [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md) — PostgreSQL behind existing ports | GAP-004 |
| Why personas aren't real identity | [ADR-002](../architecture/adr/ADR-002-trusted-identity-authorization.md) — cloud-neutral identity port, Cognito adapter | (cross-ref GAP-007) |
| Why an Expired evidence record doesn't block anything | [ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md) — Evidence Repository port + admissibility fact | GAP-003 |
| Why RAG denial is just a keyword regex | [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md) — real per-source entitlement port, Snowflake Cortex Search target | — |
| How a real LLM would plug in without it deciding authorization | [ADR-005](../architecture/adr/ADR-005-llm-integration-boundary.md) — generation-only LLM port | — |
| Why the mock agent has no nonce/expiry | [ADR-006](../architecture/adr/ADR-006-tool-execution-human-approval.md) — nonce/expiry hardening now, real execution gated behind ADR-002 | — |
| Whether/how this gets deployed | [ADR-007](../architecture/adr/ADR-007-aws-hosting-offline-cost.md) — Amplify + ECS per `DEPLOYMENT_GUIDE.md`; **deployment/spend NOT authorized** | — |
| Why a state write can succeed while its audit event is lost | [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md) — real DB transaction, landed with ADR-001 | GAP-007, GAP-008, Section M |

## Dependency order (from the authoritative register)

```
ADR-001 (Persistence)
   +--> ADR-008 (State/Audit Atomicity)   [hard dependency]
   +--> ADR-003 (Evidence Admissibility)
   +--> ADR-002 (Trusted Identity)
          +--> ADR-004 (Governed RAG Authorization)
          |       +--> ADR-005 (LLM Integration Boundary)
          +--> ADR-006 (Tool/Action Execution — nonce/expiry hardening has no dependency)

ADR-007 (AWS Hosting) — independently deployable, but any production/real-data
                        consideration still waits on ADR-002/ADR-003 regardless of hosting.
```

None of this sequence is scheduled — see [16-product-roadmap](../16-product-roadmap/README.md) for what's actually next.

## Related
- [docs/architecture/adr/README.md](../architecture/adr/README.md) — full register, with required-owner-decision detail per ADR
- [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md)
- [GAP_REGISTER.md](../../GAP_REGISTER.md)

---
*Last verified against source: 2026-11-21.*
