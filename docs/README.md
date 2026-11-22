# PRASASTEK AI — Product & Engineering Help Center

**PRASASTEK AI** — *Govern Intelligence. Assure Trust.*

This is the documentation and product help center for PRASASTEK AI, a **synthetic-only demonstration** of enterprise AI-governance workflows. It covers everything currently implemented in this repository, the architecture behind it, and a transparent, source-grounded account of what is still planned rather than built. **Nothing in this product or this documentation should be read as a real compliance certification, a real authorization, or evidence of regulatory compliance.**

> New here? Start with [01-getting-started](01-getting-started/README.md).

## Browse by product module

| Module | What it governs |
|---|---|
| [02-overview](02-overview/README.md) | Portfolio-level landing page |
| [03-ai-registry](03-ai-registry/README.md) | AI inventory and ownership |
| [04-risk-controls](04-risk-controls/README.md) | Three-gate deterministic risk decision |
| [05-evidence-vault](05-evidence-vault/README.md) | Control-evidence traceability |
| [06-approval-inbox](06-approval-inbox/README.md) | Independent human authorization |
| [07-governed-rag](07-governed-rag/README.md) | Source-governed knowledge retrieval |
| [08-agent-actions](08-agent-actions/README.md) | Bounded autonomous agent action |
| [09-monitoring](09-monitoring/README.md) | Change-triggered reassessment |
| [10-audit-trail](10-audit-trail/README.md) | Decision traceability and export |

Each module has a `README.md` (landing page), `functional-guide.md` (business workflows, field meanings, FAQ/troubleshooting), `technical-design.md` (architecture, source ownership, tests, ADR links), and `workflows.md` (Mermaid sequence diagrams).

## Browse by role

| Role | Start with |
|---|---|
| Executive / governance stakeholder | [02-overview](02-overview/README.md) → any module's `README.md` and `functional-guide.md` |
| GRC Analyst / Auditor | [04-risk-controls](04-risk-controls/functional-guide.md), [05-evidence-vault](05-evidence-vault/functional-guide.md), [10-audit-trail](10-audit-trail/functional-guide.md) |
| Independent Approver | [06-approval-inbox](06-approval-inbox/functional-guide.md), [08-agent-actions](08-agent-actions/functional-guide.md) |
| Software engineer (frontend) | [11-architecture/frontend-architecture.md](11-architecture/frontend-architecture.md) |
| Software engineer (backend) | [11-architecture/backend-architecture.md](11-architecture/backend-architecture.md), [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](architecture/CURRENT_STATE_ARCHITECTURE.md), [docs/architecture/API_CONTRACTS.md](architecture/API_CONTRACTS.md) |
| Security/compliance reviewer | [12-security-access](12-security-access/README.md), [14-governance-methodologies](14-governance-methodologies/README.md) |
| Contributor making a code change | [15-engineering-operations](15-engineering-operations/README.md) |
| Product/engineering leadership | [16-product-roadmap](16-product-roadmap/README.md) |

## Browse by common task

| I want to… | Go to |
|---|---|
| Run the app locally | [01-getting-started](01-getting-started/README.md) |
| Understand what's real vs. simulated, module by module | Any module's `functional-guide.md` → "Current implementation limitations" |
| Call the API directly | [13-api-integration](13-api-integration/README.md) |
| Understand why a decision can't be approved twice, or why audit can desync from state | [GAP_REGISTER.md](../GAP_REGISTER.md), and the relevant module's `technical-design.md` |
| See what's approved to build next (but not yet built) | [11-architecture/adr-register.md](11-architecture/adr-register.md), [16-product-roadmap](16-product-roadmap/README.md) |
| Add or update documentation myself | [DOCUMENTATION_GOVERNANCE.md](DOCUMENTATION_GOVERNANCE.md) |

## Browse by technical subject

- [11-architecture](11-architecture/README.md) — system context, frontend/backend architecture, CI, deployment direction, ADR register
- [12-security-access](12-security-access/README.md) — what's actually enforced vs. unauthenticated-by-design
- [13-api-integration](13-api-integration/README.md) — calling the 9 HTTP routes
- [docs/architecture/](architecture/) — the pre-existing, authoritative backend architecture and API-contract documents this Help Center indexes rather than duplicates

## Browse by governance framework

[14-governance-methodologies](14-governance-methodologies/README.md) — NIST AI RMF, NIST GenAI Profile, EU AI Act, ISO/IEC 42001, ISO/IEC 23894, ISO/IEC 42005, GDPR, RBAC/ABAC, semantic & context intelligence, AI technical assurance (TEVV), AI agent governance, enterprise connector architecture. **Every page there separates (A) what this repository implements, (B) what's architecture-approved-but-not-built, (C) a general proposed enterprise target state, and (D) backlog — never a compliance claim.**

## Browse by troubleshooting topic

| Symptom | See |
|---|---|
| "The app looks frozen / buttons do nothing" | The relevant module's `functional-guide.md` → "Troubleshooting" (often: wrong persona selected) |
| "My audit trail reset" | [10-audit-trail](10-audit-trail/functional-guide.md) — expected, backend state is in-memory only |
| "A decision got rejected as stale" | [08-agent-actions](08-agent-actions/workflows.md) — the 409 stale-decision reconciliation flow |
| "Tests are failing locally" | [15-engineering-operations](15-engineering-operations/README.md) |
| "I found a broken link in these docs" | [DOCUMENTATION_GOVERNANCE.md](DOCUMENTATION_GOVERNANCE.md) → "Broken-link and consistency checks" |

## Source-of-truth hierarchy

This Help Center is **additive documentation**, not a replacement source of truth. If anything here ever disagrees with the actual code, tests, or the pre-existing `docs/architecture/` documents, **the code is correct and this Help Center is stale** — see [DOCUMENTATION_GOVERNANCE.md](DOCUMENTATION_GOVERNANCE.md) for the full hierarchy and how to report/fix drift.

---
*Last verified against source: 2026-11-21. Baseline commit: `4324e03` (origin/master).*
