# Governance Methodologies

**This section is not legal or compliance advice, and it is not a claim that PRASASTEK AI is compliant with, certified against, or validated under any framework named below.** PRASASTEK AI is a **synthetic, non-production demonstration** of enterprise AI-governance *workflow patterns* (risk gating, evidence tracking, human approval, bounded agent action, monitoring, audit). Every page in this section honestly separates what exists in this specific repository from what a real enterprise program addressing that framework would eventually need — and names the gap in between.

## Why this section exists

Prospective customers, auditors, and internal stakeholders reasonably ask "how does this relate to NIST / ISO / the EU AI Act / GDPR / RBAC / etc.?" This section answers that question for each major framework or methodology without overstating what the product does. If a framework's actual subject matter has nothing to evaluate against in this codebase yet (several do not), the relevant page says so plainly rather than stretching for relevance.

## The A/B/C/D structure used on every page

Every page in this section uses exactly these four headings, in this order:

| Heading | What it answers |
|---|---|
| **A. Implemented MVP capability** | What *in this repository, today* does something related to this framework's concerns — with exact file/module citations. For most topics this is short, or states plainly that nothing implements the framework's requirements. |
| **B. Approved architecture** | What any of the project's eight Architecture Decision Records (all status `ACCEPTED — OWNER APPROVED, architecture direction only`) propose that relates to this topic, if any — cited by ADR number. Direction approval is **not** implementation, budget, or vendor authorization. |
| **C. Proposed enterprise target state** | What a full enterprise implementation addressing this framework would eventually need, described in general terms and explicitly framed as **not yet decided**. |
| **D. Future engineering backlog** | Concrete backlog items, cross-referenced to [`GAP_REGISTER.md`](../../GAP_REGISTER.md) finding IDs or ADR numbers where applicable. |

Every page also carries a version/source-reference field naming the framework's official title, number, version/year, and publishing body, with a pointer to consult the authoritative published text and an explicit statement that no legal validation is claimed.

## Index

| Topic | One-line description | Page |
|---|---|---|
| NIST AI RMF | Govern/Map/Measure/Manage risk-management functions for AI systems | [nist-ai-rmf.md](nist-ai-rmf.md) |
| NIST Generative AI Profile | GenAI-specific risk companion to the AI RMF | [nist-genai-profile.md](nist-genai-profile.md) |
| EU AI Act | EU risk-tiered AI regulation and conformity obligations | [eu-ai-act.md](eu-ai-act.md) |
| ISO/IEC 42001 | AI management system (AIMS) standard | [iso-42001.md](iso-42001.md) |
| ISO/IEC 23894 | AI risk-management guidance extending ISO 31000 | [iso-23894.md](iso-23894.md) |
| ISO/IEC 42005 | AI system impact-assessment guidance | [iso-42005.md](iso-42005.md) |
| GDPR & privacy regulation | EU data-protection regulation and the general privacy-regulation landscape | [gdpr-privacy.md](gdpr-privacy.md) |
| RBAC / ABAC | Role- and attribute-based access control | [rbac-abac.md](rbac-abac.md) |
| Semantic & context intelligence | Embeddings, vector retrieval, and contextual reasoning | [semantic-context-intelligence.md](semantic-context-intelligence.md) |
| AI technical assurance (TEVV) | Test, Evaluation, Verification, and Validation of AI systems | [ai-technical-assurance-tevv.md](ai-technical-assurance-tevv.md) |
| AI agent governance | Bounded authority, human-in-the-loop approval, tool-use safety | [ai-agent-governance.md](ai-agent-governance.md) |
| Enterprise connector architecture | How a governance platform connects to systems of record | [enterprise-connector-architecture.md](enterprise-connector-architecture.md) |

## How to read these pages

- A short "A" section is a *finding*, not an omission — do not read it as the page being incomplete.
- "B" cites architecture **direction** approval only. Every ADR's own "Disposition of owner/stakeholder decisions" section (see [docs/architecture/adr/README.md](../architecture/adr/README.md)) states exactly which vendor, budget, and implementation decisions remain outstanding and **not** granted.
- "C" is deliberately general and non-committal — it is not a roadmap commitment or delivery date.
- "D" items are traceable to [`GAP_REGISTER.md`](../../GAP_REGISTER.md) or a specific ADR so a reader can independently verify the citation.
- Applicability of any regulation (GDPR, the EU AI Act, etc.) to any real deployment is a legal determination outside this Help Center's scope — these pages describe what the regulation generally concerns and what this product does or does not currently do that is relevant, never a legal conclusion.

## Related

- [12-security-access](../12-security-access/README.md)
- [08-agent-actions](../08-agent-actions/README.md)
- [docs/architecture/adr/README.md](../architecture/adr/README.md) — the full ADR index and disposition record
- [`GAP_REGISTER.md`](../../GAP_REGISTER.md) — the authoritative, numbered gap list

---
*Last reviewed for this Help Center: 2026-11-21.*
