# Architecture

This section is a **navigation index** into the project's existing, already-authoritative architecture documentation under [`docs/architecture/`](../architecture/), plus a small number of pages that fill gaps that documentation set deliberately left outside its own scope (frontend architecture, a system-context view, CI, and deployment direction). **It does not duplicate or restate the content of the authoritative documents below** — where this section needs a backend fact, it links rather than re-describes.

## Authoritative source documents (pre-existing, not rewritten by this Help Center)

| Document | Covers |
|---|---|
| [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md) | The actual layered backend architecture (domain → application → adapter → HTTP), the five-workflow inventory, the RN04 Ports & Adapters matrix, and the AI-governance capability-boundaries table (M01–M08 vs. current code) |
| [docs/architecture/API_CONTRACTS.md](../architecture/API_CONTRACTS.md) | Every one of the 9 HTTP routes: request/response DTOs, validation, error catalog, state/audit side effects |
| [docs/architecture/adr/README.md](../architecture/adr/README.md) | Index of all 8 Architecture Decision Records, their approval status, and dependency sequencing |
| [docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md](../architecture/P01_T04_FOUNDATION_ACCEPTANCE.md) | The project owner's foundation-acceptance decision and its explicit deferrals |
| [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md) | The project owner's acceptance of each ADR's architecture *direction* (not implementation, not spend) |
| [GAP_REGISTER.md](../../GAP_REGISTER.md) | Every tracked open gap (GAP-000 through GAP-008 and the Section M/O/etc. extensions), with disposition history |
| [BUILD_CHECKPOINT.md](../../BUILD_CHECKPOINT.md) | Full chronological build/test-evidence log for every milestone referenced throughout this Help Center |

## This section's own pages

| Page | Covers |
|---|---|
| [system-context.md](system-context.md) | Who/what interacts with the system, at the level above "which file calls which file" |
| [frontend-architecture.md](frontend-architecture.md) | The React/TypeScript client — a layer the authoritative backend docs above don't cover |
| [backend-architecture.md](backend-architecture.md) | A short index/summary pointing into CURRENT_STATE_ARCHITECTURE.md and API_CONTRACTS.md, for readers who want the backend story without first navigating `docs/architecture/` |
| [ci-quality-gates.md](ci-quality-gates.md) | The GitHub Actions workflow and the local quality gates it runs |
| [deployment-direction.md](deployment-direction.md) | The (unexecuted) AWS Amplify + ECS deployment plan, and exactly what has and hasn't happened |
| [adr-register.md](adr-register.md) | A thin pointer into the 8 ADRs, organized by the decision each one addresses |

## How to read this section

1. If you want the **big picture** first: [system-context.md](system-context.md).
2. If you're a **frontend engineer**: [frontend-architecture.md](frontend-architecture.md).
3. If you're a **backend engineer**: [backend-architecture.md](backend-architecture.md), then go straight to [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md).
4. If you're deciding **what to build next**: [adr-register.md](adr-register.md) and [16-product-roadmap](../16-product-roadmap/README.md).
5. If you're asking **"is this deployed anywhere?"**: [deployment-direction.md](deployment-direction.md) — short answer, no.

---
*Last verified against source: 2026-11-21.*
