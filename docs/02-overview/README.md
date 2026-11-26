# Product Overview

**Status: Implemented (synthetic demonstration).** PRASASTEK AI — in this repository's own package metadata, "AI Trust Command Center" — is a nine-screen React/TypeScript + Node.js application that demonstrates enterprise AI-governance workflows end to end, using exclusively synthetic data. Source: [`src/App.tsx`](../../src/App.tsx), [`server/`](../../server/), [`README.md`](../../README.md) root.

## What problem this demonstrates

An enterprise adopting AI needs to answer, for every AI system in use: *Who owns it? What is its risk? Is there evidence it's under control? Who authorized it, and on what basis? Can it retrieve knowledge without leaking what it shouldn't? Can an autonomous agent take bounded action safely? What happens when something changes? Can we reconstruct the decision trail later?* This product walks through one answer to each question, using a synthetic three-system "AI estate" so the workflow — not the content — is the subject of the demonstration.

## The nine screens

| # | Screen | Governs | Documentation |
|---|---|---|---|
| 1 | Overview | Portfolio-level visibility | This section |
| 2 | AI Registry | Inventory and ownership | [03-ai-registry](../03-ai-registry/README.md) |
| 3 | Risk & Controls | Three-gate deterministic risk decision | [04-risk-controls](../04-risk-controls/README.md) |
| 4 | Evidence Vault | Control-evidence traceability | [05-evidence-vault](../05-evidence-vault/README.md) |
| 5 | Approval Inbox | Independent human authorization | [06-approval-inbox](../06-approval-inbox/README.md) |
| 6 | Governed RAG | Source-governed knowledge retrieval | [07-governed-rag](../07-governed-rag/README.md) |
| 7 | Agent Actions | Bounded autonomous agent action | [08-agent-actions](../08-agent-actions/README.md) |
| 8 | Monitoring | Change-triggered reassessment | [09-monitoring](../09-monitoring/README.md) |
| 9 | Audit Trail | Decision traceability and export | [10-audit-trail](../10-audit-trail/README.md) |

All nine are reachable from the sidebar `NAV` array and the six-scene guided walkthrough (`src/App.tsx`'s `scenes` array). Every screen carries the same **"● SYNTHETIC DEMO DATA"** banner in the top bar.

## User roles (demo personas)

The **Demo persona** selector (`src/App.tsx`, the `persona` state and the `<select id="persona">` control) offers four client-side roles — a UI convenience, not an authenticated identity (see [12-security-access](../12-security-access/README.md)):

| Persona | Label in UI | What it can do in this demo |
|---|---|---|
| `grc` | GRC Analyst | Default persona; views risk/evidence, cannot approve |
| `approver` | Independent Approver | The only persona that can act on the Approval Inbox and resolve Agent Actions |
| `owner` | Business Owner | Views registry/risk from an owner's vantage point |
| `auditor` | Auditor (read only) | Receives a distinct canned answer style in Governed RAG; intended as read-only |

## Target scope vs. today's implementation

The product's **target MVP scope is M01–M08**, approved by the project owner as a scope-of-intent decision (not an implementation-completeness claim) — see [`P01_T02_APPROVAL_RECORD.md`](../../P01_T02_APPROVAL_RECORD.md) and [`P01_T02_SCOPE_PROPOSAL.md`](../../P01_T02_SCOPE_PROPOSAL.md). Full detail and current status per capability is in [16-product-roadmap](../16-product-roadmap/README.md); summary:

| Code | Capability | Status today |
|---|---|---|
| M01 | AI inventory and ownership | Partially implemented — read-only; no create/edit/versioning |
| M02 | Three-gate governance decision | Simulated — deterministic demo rules, not a real policy engine |
| M03 | Evidence and review workflow | Partially implemented — display only; no admission/hashing pipeline |
| M04 | AI evidence assistant (Claude-drafted summaries) | **Not implemented** — no code exists for this capability anywhere in the repository |
| M05 | Governed RAG (Snowflake-backed) | Simulated — keyword-regex gate, not real governed retrieval |
| M06 | Mock bounded agent + approval | Simulated, mock-only **by design** (permanent for this MVP) |
| M07 | Alerts and audit report | Partially implemented — alert + JSON export; no HTML/PDF packet |
| M08 | Polished leadership UI | Partially implemented — most of the target UX; reset control and 2 walkthrough scenes absent |

**No capability above is complete.** This table is intentionally repeated, not merely linked, because it is the single fact most likely to be misunderstood by a new reader of this Help Center.

## Why this matters for governance professionals

Each module documents, where applicable, which of CLAUDE.md's hard safety/correctness invariants it is meant to eventually enforce (e.g., "Prohibited ⇒ BLOCK," "unscanned/expired/quarantined evidence inadmissible," "self-approval denied") and precisely how much of that is real today versus aspirational. See each module's `functional-guide.md` → "Current implementation limitations," and the consolidated [16-product-roadmap](../16-product-roadmap/README.md).

## Related

- [01-getting-started](../01-getting-started/README.md) — run it yourself
- [11-architecture](../11-architecture/README.md) — how it's built
- [14-governance-methodologies](../14-governance-methodologies/README.md) — how this relates to NIST AI RMF, EU AI Act, ISO/IEC 42001, and related frameworks
- [16-product-roadmap](../16-product-roadmap/README.md) — milestone history and what's next

---
*Last verified against source: 2026-11-21.*
