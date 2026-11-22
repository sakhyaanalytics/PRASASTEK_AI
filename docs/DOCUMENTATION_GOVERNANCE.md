# Documentation Maintenance Policy

This policy governs the `docs/` Help Center established by the `docs/mvp-product-help-center` branch. It does not govern the pre-existing `docs/architecture/` architecture/ADR documents, `BUILD_CHECKPOINT.md`, or `GAP_REGISTER.md`, each of which already has its own established authorship/update convention (one entry per completed task, never rewritten) — this Help Center links to those rather than owning them.

## Source-of-truth hierarchy

Per [`CLAUDE.md`](../CLAUDE.md):
1. The existing business case/PRD and technical architecture/runbook (external to this repository where not already reproduced here).
2. The phase-wise task index and RN01–RN18 prompts.
3. **Actual repository code and executed tests** — this always wins over any document, including this Help Center, if they disagree.
4. `BUILD_CHECKPOINT.md` and `GAP_REGISTER.md` — the chronological, append-only record of what was actually done and what remains open.
5. `docs/architecture/*` — the authoritative backend architecture/API-contract/ADR documents.
6. This Help Center (`docs/01-...` through `docs/16-...`) — a navigation and explanation layer over all of the above, never a competing source of truth.

## Ownership

- **Owner:** whoever owns the milestone that last touched a given module/area is responsible for that documentation staying accurate until reassigned.
- **Reviewer:** any reviewer of an application-code PR that changes a documented behavior should also review whether the corresponding Help Center page(s) need an update in the same PR or a promptly-following one.

## Status labels

Every page in this Help Center uses one of these labels, consistently:

| Label | Meaning |
|---|---|
| **Implemented** | Real code exists and is tested, operating on synthetic data |
| **Simulated / Demo** | Code exists but deliberately stands in for a real capability (e.g., keyword regex instead of real RAG) |
| **Partially implemented** | Some of the capability exists; a named part does not |
| **Architecture Approved** | An ADR's *direction* is accepted by the project owner; no code exists yet |
| **Planned / Not implemented** | No code exists; may or may not have an approved ADR |
| **Gap** | A tracked, numbered entry in `GAP_REGISTER.md` |

## Documentation versioning

- This Help Center does not use its own version numbers. Each page's "Last verified against source" footer line, combined with git history on that file, is the version record.
- When a page is substantively rewritten (not just a link fix), update its "Last verified against source" date.

## Last-verified source commit

This Help Center (all pages under `docs/01-...` through `docs/16-...`, plus this file and `docs/README.md`) was authored against:

- Branch: `docs/mvp-product-help-center`
- Base: `origin/master` at commit `4324e03` ("Establish P01-T06 automated CI quality gates")
- Verified test baseline referenced throughout: 443/443 passing (`BUILD_CHECKPOINT.md`'s P01-T06 entry)

## Documentation review triggers

Update the relevant page(s) in the same PR (or flag a follow-up PR) whenever:
- A route's request/response contract changes (update the module's `technical-design.md` and, if user-facing, `functional-guide.md`; the authoritative source remains `docs/architecture/API_CONTRACTS.md`, which should be updated first).
- A domain/application/adapter module is added, renamed, or moved (update "source-code ownership" tables).
- A GAP is opened, closed, or its disposition changes in `GAP_REGISTER.md` (update any Help Center page that cites that GAP ID).
- An ADR's status changes (update [11-architecture/adr-register.md](11-architecture/adr-register.md) and any module page citing it).
- A new module/screen is added (create a new numbered `docs/NN-module-name/` folder following the existing structure).
- M01–M08 scope or status changes (update [16-product-roadmap](16-product-roadmap/README.md) and [02-overview](02-overview/README.md)).

## Pull-request documentation checklist

For any PR that changes application behavior:
- [ ] Does this change any API request/response shape documented in `docs/architecture/API_CONTRACTS.md`? If yes, update it first.
- [ ] Does this change a module's user-facing workflow? If yes, update that module's `functional-guide.md` and `workflows.md`.
- [ ] Does this close, open, or change the disposition of a GAP or ADR? If yes, update the citing Help Center pages.
- [ ] Does this add a new screen/module? If yes, add a new `docs/NN-module-name/` folder with all four files.
- [ ] Did you avoid claiming a capability is "Implemented" when it is actually "Simulated," "Partially implemented," or "Planned"?

## Screenshot update process

This Help Center currently contains **no screenshots** — Phase 8 of the originating documentation task permits screenshots only when generated from or verified against the actual running application, and none were captured during this pass. If screenshots are added later: they must be captured from a running instance of this exact application (not mocked or fabricated), stored under a per-module `assets/` subfolder, referenced with relative paths, and re-captured whenever the referenced screen's layout changes materially.

## Broken-link and consistency checks

Before merging any change to this Help Center:
1. Grep for relative Markdown links (`\]\(\.\./`, `\]\(\./`) and spot-check that each target file exists.
2. Confirm every Mermaid code block (` ```mermaid `) parses — paste into any Mermaid live editor if unsure, or rely on the Artifact/renderer's native Mermaid support.
3. Confirm no page claims a capability is "Implemented" without a cited file path.

## Handling changes in regulations and standards

Pages under [14-governance-methodologies](14-governance-methodologies/README.md) describe externally-maintained frameworks (NIST, ISO, EU regulations, etc.) at a general-orientation level only, each with its own version/source-reference and applicability caveat. When a referenced framework is updated (new NIST profile revision, EU AI Act implementing act, a new ISO edition), update that specific page's reference line and "Last reviewed" date — do not treat these pages as needing to track every regulatory change in real time; they exist for orientation, not for current legal advice, which this Help Center explicitly never provides.

## Protection against exposing sensitive information

- Every fixture and example used throughout this Help Center is synthetic, drawn from the repository's own existing fixtures (`server/data.mjs`, `src/App.tsx`) — never real customer, financial, or personal data, consistent with CLAUDE.md's hard invariant.
- `npm run scan:secrets` (secretlint) covers this Help Center's own Markdown files the same as any other working-tree file — run it before committing new documentation that includes example payloads, environment variable names, or configuration snippets.
- Never add a real credential, API key, internal URL, or any real-customer reference to this Help Center, even as a "just an example" placeholder — use the existing synthetic fixtures (`AI-001`, `EV-102`, etc.) instead.

## Future implementation milestones and required documentation updates

Per [16-product-roadmap](16-product-roadmap/README.md), when any of the following begins, the named pages require an update as part of that milestone's own acceptance, not as an afterthought:

| Future milestone | Pages requiring update |
|---|---|
| ADR-001 (Persistence) implementation | [10-audit-trail](10-audit-trail/technical-design.md), [11-architecture/backend-architecture.md](11-architecture/backend-architecture.md), every module's "persistence behavior" section |
| ADR-002 (Trusted Identity) implementation | [12-security-access](12-security-access/README.md), [06-approval-inbox](06-approval-inbox/technical-design.md), [08-agent-actions](08-agent-actions/technical-design.md), [14-governance-methodologies/rbac-abac.md](14-governance-methodologies/rbac-abac.md) |
| ADR-003 (Evidence Admissibility) implementation | [05-evidence-vault](05-evidence-vault/), [04-risk-controls](04-risk-controls/) |
| ADR-004/ADR-005 (Governed RAG / LLM) implementation | [07-governed-rag](07-governed-rag/), [14-governance-methodologies/semantic-context-intelligence.md](14-governance-methodologies/semantic-context-intelligence.md), [14-governance-methodologies/nist-genai-profile.md](14-governance-methodologies/nist-genai-profile.md) |
| ADR-006 (Tool Execution) implementation | [08-agent-actions](08-agent-actions/), [14-governance-methodologies/ai-agent-governance.md](14-governance-methodologies/ai-agent-governance.md) |
| ADR-007 (AWS Hosting) — actual deployment | [11-architecture/deployment-direction.md](11-architecture/deployment-direction.md) |
| ADR-008 (State/Audit Atomicity) implementation | Every module currently citing GAP-007/GAP-008/Section M |
| M04 (AI evidence assistant) begins | [16-product-roadmap](16-product-roadmap/README.md), a new module folder, [14-governance-methodologies/nist-genai-profile.md](14-governance-methodologies/nist-genai-profile.md) |

---
*This policy itself: last verified against source 2026-11-21, baseline commit `4324e03`.*
