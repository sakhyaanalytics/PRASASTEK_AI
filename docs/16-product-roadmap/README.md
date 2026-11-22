# Product Roadmap

**Status: Target scope approved (scope-of-intent only); most capability remains future work.** Source: [`P01_T02_SCOPE_PROPOSAL.md`](../../P01_T02_SCOPE_PROPOSAL.md), [`P01_T02_APPROVAL_RECORD.md`](../../P01_T02_APPROVAL_RECORD.md), [`BUILD_CHECKPOINT.md`](../../BUILD_CHECKPOINT.md), [`GAP_REGISTER.md`](../../GAP_REGISTER.md), [docs/architecture/adr/README.md](../architecture/adr/README.md).

## A. Approved target MVP scope (M01–M08)

Approved by the project owner on 2026-11-21 as a **scope-of-intent decision** — *"I approve full M01–M08 as the intended PRASASTEK AI target MVP scope, delivered incrementally from the existing synthetic baseline. This does not approve budget, delivery dates, deployment, or claim completed implementation."* (`P01_T02_APPROVAL_RECORD.md`). **No row below is complete.**

| Code | Target capability | Classification | Current status | Documentation |
|---|---|---|---|---|
| M01 | Registry & portfolio dashboard — create/edit, versions, history | Partially implemented | Read-only display only; no write/version/history layer exists | [03-ai-registry](../03-ai-registry/README.md) |
| M02 | Three-gate deterministic decision | Simulated | Deterministic rules over 3 hardcoded fixtures; no real policy engine | [04-risk-controls](../04-risk-controls/README.md) |
| M03 | Evidence & review workflow — hashes, source, approver, admission gate | Partially implemented | Display only; no hashing/admission pipeline; evidence status not consulted by any decision | [05-evidence-vault](../05-evidence-vault/README.md) |
| M04 | AI evidence assistant (Claude-drafted summaries) | **Not implemented** | No code exists for this capability anywhere in the repository | — (no module; see Section C) |
| M05 | Governed RAG (Snowflake-backed, real ABAC) | Simulated | Keyword-regex gate; no real retrieval | [07-governed-rag](../07-governed-rag/README.md) |
| M06 | Mock bounded agent + approval | Simulated, **mock-only by design** (permanent for this MVP) | Amount-bound thresholds, no nonce/expiry, never executes a real tool | [08-agent-actions](../08-agent-actions/README.md) |
| M07 | Alerts & audit report (target: HTML/PDF packet) | Partially implemented | Alert trigger + JSON export built; no HTML/PDF packet | [09-monitoring](../09-monitoring/README.md), [10-audit-trail](../10-audit-trail/README.md) |
| M08 | Polished leadership UI | Partially implemented | Most of the target UX; reset control and 2 of 8 walkthrough scenes absent | [02-overview](../02-overview/README.md) |

M09/M10 remain optional enhancements, outside the mandatory M01–M08 boundary, with no committed phase.

## B. What is — and is not — approved

| Decision | Status |
|---|---|
| Target MVP scope (M01–M08) | **APPROVED** (scope-of-intent) |
| Full implementation acceptance | **NOT ACHIEVED** |
| Budget authorization | **NOT GRANTED** |
| Cloud deployment | **NOT AUTHORIZED** |
| 8 ADRs' architecture *direction* (ADR-001–008) | **ACCEPTED** (direction only — see each ADR's "Disposition of owner/stakeholder decisions") |
| Any specific vendor/budget decision (RDS, Cognito, Bedrock, Snowflake, ECS/Amplify) | **OUTSTANDING** |

## C. M04 — a deliberate gap, not an oversight

M04 ("AI evidence assistant — Claude drafts summaries with source references; summaries cannot automatically authorize deployments or issue legal conclusions") has **zero implementation** — confirmed by a direct repository search for `anthropic`/`claude-` finding no matches in `server/` or `src/`. It must not be confused with the Governed RAG module (M05), which is a separate capability. Building M04 would require a separate Claude/Anthropic API budget approval, independent of the M01–M08 scope decision itself.

## D. Milestone history (what actually happened, in order)

| Milestone | What it did |
|---|---|
| P01-T01 / P01-T01-R1 | Read-only baseline audit; nine-screen inventory; GAP-000 through GAP-006 opened |
| P01-T02 | MVP scope freeze (M01–M08) drafted, escalated, then **approved** by the project owner |
| P01-T03 | Developer tooling: ESLint, secret scanning, verified reproducible install |
| P01-T04-S1 … S5 | Five vertical slices extracted into domain/application/adapter/contract layers: risk evaluation, mock-agent governance, governed RAG, approval governance, monitoring |
| P01-T04-S6-B, S6-D | Canonical API contracts documented; compiler-checked server DTOs added; Ports & Adapters matrix reconciled |
| P01-T04-CLOSE | **FOUNDATION ACCEPTED WITH EXPLICIT DEFERRALS** — GAP-007/GAP-008 and four deferred ports accepted as deferred, not resolved |
| P01-T05 / P01-T05-APPROVE-CLOSE | 8 ADRs drafted, then their architecture *direction* accepted by the project owner |
| P01-T06 | GitHub Actions CI workflow added; locally validated (443/443 tests); hosted execution not independently confirmed by this documentation task |
| UI modernization pass | Design-system/accessibility pass on top of P01-T06 baseline (branch `feature/enterprise-ui-modernization`) — no business-logic or API change |
| **This documentation pass** | `docs/mvp-product-help-center` — documentation only, no application code change |

Full detail for every entry above: [`BUILD_CHECKPOINT.md`](../../BUILD_CHECKPOINT.md).

## E. What's open (backlog), by dependency order

See [11-architecture/adr-register.md](../11-architecture/adr-register.md) for the full ADR dependency graph. In short: persistence (ADR-001) is the foundational prerequisite for both state/audit atomicity (ADR-008, fixing GAP-007/GAP-008) and a durable evidence store (ADR-003); trusted identity (ADR-002) is the prerequisite for real RAG authorization (ADR-004) and gates any real tool execution (ADR-006); hosting (ADR-007) is independently deployable but does not change what the application actually does.

| Open gap | Tracked as | Target ADR |
|---|---|---|
| Backend state resets on restart | GAP-004 | ADR-001 |
| Evidence status not consulted by any decision | GAP-003 | ADR-003 |
| Approval status can change with no corresponding audit record | GAP-007 | ADR-008 |
| Monitoring alert can change with no corresponding audit record | GAP-008 | ADR-008 |
| Same pattern in agent propose/resolve | Section M (shares GAP-007/008 status) | ADR-008 |
| No real identity/RBAC/separation of duties | (cross-ref) | ADR-002 |
| No real RAG retrieval or source ACL | — | ADR-004 |
| No LLM integration anywhere | — | ADR-005 |
| No nonce/expiry on the mock agent | — | ADR-006 |
| Not deployed anywhere | — | ADR-007 |

None of the above is scheduled to a specific future milestone as of this documentation pass — each requires a separate project-owner decision to begin implementation, per the "Milestone-owner action required" language in `GAP_REGISTER.md` Section N and the ADR register.

## Related
- [02-overview](../02-overview/README.md)
- [11-architecture/adr-register.md](../11-architecture/adr-register.md)
- [GAP_REGISTER.md](../../GAP_REGISTER.md)

---
*Last verified against source: 2026-11-21.*
