# ADR-003 — Evidence Ingestion, Admissibility & Version Binding

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** GAP-003, GAP_REGISTER.md "Critical evidence relationship" (Section N), P01-T04 Foundation Acceptance Decision 2 (Evidence port deferral)
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — introduce the Evidence Repository port and a domain-level admissibility fact now, backed by a synthetic adapter only (Option 2)
**Implementation status:** NOT IMPLEMENTED — no Evidence port exists; GAP-003 and the "Critical evidence relationship" finding remain OPEN

## Context and business problem

CLAUDE.md's hard invariants state: "Unscanned, expired or quarantined evidence inadmissible" and "authorization binds exact version/policy/evidence snapshot." Today, evidence exists only as four hardcoded display fixtures (`EV-102`, `EV-108`, `EV-115`, `EV-121`) with a `status` field — and is **never consulted by any governance decision**. This is a verified, disclosed gap (`CURRENT_STATE_ARCHITECTURE.md`'s "Critical evidence relationship" section), not a hidden one.

## Current architecture and verified limitations

- `riskEvaluationService.evaluateSystemRisk` and `approvalGovernanceService.submitApprovalReview` never read `evidence` at all — including the `EV-121` fixture, whose status is `Expired`.
- The Evidence Vault UI's "Inspect" and "Add evidence" actions are both stubs (`inform(...)`), with no hashing, malware scanning, or quarantine workflow (GAP-003).
- No Evidence port exists in the current Ports & Adapters inventory; this was an explicit, owner-accepted deferral during P01-T04 foundation closure, on the stated basis that adding an interface-only port with no real consumer would be "an unused adapter manufactured to make a completeness checklist green."
- The target stack names S3 for evidence storage, but no ingestion, hashing, or scanning pipeline exists anywhere in this repository.

## Applicable governance requirements

- CLAUDE.md: "Unscanned, expired or quarantined evidence inadmissible."
- CLAUDE.md: "Authorization binds exact version/policy/evidence snapshot."
- CLAUDE.md: "Material change invalidates prior authorization."
- CLAUDE.md target stack: S3 for evidence.

## Architectural options considered

1. **Do nothing; keep evidence display-only.** Lowest cost, but leaves the "unscanned/expired/quarantined inadmissible" invariant permanently unenforceable, and any future risk/approval decision remains unable to cite admissible evidence.
2. **Introduce an Evidence Repository port now, with only a local/synthetic adapter, and wire a consult-but-not-yet-gate step into `riskEvaluationService`/`approvalGovernanceService`.** Establishes the seam without requiring S3/hashing/scanning to exist yet; the domain decision functions would gain an explicit evidence-admissibility fact (mirroring how `legalApplicability`/`controlStatus`/`authorizationStatus` already work), fed by a synthetic adapter today and a real S3-backed admissibility service later.
3. **Full evidence admissibility pipeline (S3 ingestion, hashing, malware scan, quarantine state machine) before wiring anything into governance decisions.** Most complete, but highest cost and the one most exposed to speculative-build risk if requirements change before it is used.
4. **Wire evidence status into decisions using the existing four hardcoded fixtures only, without a port.** Rejected outright — would hardcode a synthetic-demo shortcut directly into the domain layer, which is exactly the kind of coupling P01-T04's extraction work was designed to avoid.

## Security, privacy and compliance implications

- Evidence admissibility is a named hard invariant, not a nice-to-have; a production governance decision made without consulting evidence status would directly violate CLAUDE.md.
- Any real evidence pipeline must treat uploaded content as untrusted until scanned (malware/virus scanning) and must never serve "quarantined" or "unscanned" content to a decision path — this is a security control, not just a data-modeling concern.
- Version binding ("exact evidence snapshot") implies evidence must be immutable once admitted and referenced by a specific version/hash, not a mutable "latest" pointer — this has implications for how ADR-001's persistence schema should be designed (append-only evidence versions, not update-in-place rows).

## Engineering complexity and operating-cost considerations

- Option 2 is the proportionate next step: it creates the architectural seam (an Evidence port, an admissibility fact in the domain decision functions) without committing to a full S3/scanning pipeline before that pipeline is separately scoped and approved.
- A full scanning pipeline (Option 3) requires a malware-scanning service integration (e.g., a managed AV scanning service) which is new operating cost and a new approval surface under CLAUDE.md's AWS-approval gate.
- Retrofitting evidence into decision functions later (deferring Option 2 entirely) would require re-touching the already-stable domain golden tests for risk evaluation and approval — cheaper to add the fact-shaped seam now, even with a synthetic adapter, than to retrofit it after further behavior accumulates around the current fact set.

## Recommended option

**Option 2 — introduce the Evidence Repository port and an explicit admissibility fact in the domain layer now, backed by a synthetic adapter, without yet building S3 ingestion or malware scanning.** This mirrors the exact successful pattern from P01-T04 (pure domain fact → application-service orchestration → swappable adapter) and directly addresses the "Critical evidence relationship" gap's core defect: that no decision path consults evidence status at all. It does not claim the admissibility pipeline is complete — only that the seam for evidence to matter to a decision now exists and is tested.

## Rejected alternatives and trade-offs

- Do-nothing: rejected — the invariant remains permanently unenforceable and the "Critical evidence relationship" gap would simply persist unaddressed through another milestone.
- Full pipeline before wiring: not rejected, but sequenced after Option 2 rather than before it — building the gate without the full pipeline lets risk/approval decisions start correctly rejecting inadmissible evidence (via a synthetic adapter today) without waiting on S3/scanning/budget approval.
- Hardcoding into the domain layer: rejected — violates the hexagonal boundary discipline already established and accepted in P01-T04.

## Consequences and known risks

- Adding an evidence-admissibility fact to `evaluateRisk`/`evaluateApprovalDecision` changes those functions' signatures (additive) and their existing golden/unit tests must be extended, not just left unmodified — this is a real, disclosed implementation cost, not a documentation-only change, when this ADR is acted on.
- Until the real S3/scanning pipeline exists, the "admissibility" fact is still synthetic — this ADR does not claim real malware-scanning or admissibility assurance is achieved by the seam alone.
- A wrong admissibility default (fail-open instead of fail-closed) would silently violate the inadmissible-evidence invariant — acceptance criteria below require a fail-closed default, consistent with every other domain fact in this codebase.

## Migration and implementation dependencies

- Depends on: ADR-001 (persistence) for a durable, versioned evidence store once the synthetic adapter is replaced.
- Should be sequenced before any risk/approval decision is described as "evidence-aware" in any marketing or leadership-facing material.
- Interacts with ADR-008 (state/audit atomicity): an evidence-admissibility check that mutates any state (e.g., marking evidence as "consulted") would introduce a new instance of the same atomicity question already open for GAP-007/GAP-008.

## Validation and acceptance criteria

- New domain-level tests proving a missing/unknown/expired/quarantined evidence fact fails closed (never silently treated as admissible), mirroring the existing fail-closed pattern for `legalApplicability`/`controlStatus`/`authorizationStatus`.
- A golden architecture test for the new Evidence port/adapter, consistent with the existing per-slice pattern (no cloud-SDK import, no network call).
- No existing risk/approval HTTP contract field is removed; any new field is additive.

## Required owner or stakeholder decision

1. Approve introducing the Evidence Repository port and domain-level admissibility fact now, with only a synthetic adapter, ahead of a full S3/scanning pipeline.
2. Decide the fail-closed default semantics for unknown/missing evidence status (recommended: treat as inadmissible, consistent with every existing fail-closed fact in this codebase).
3. Assign a future milestone and budget line for the real S3 ingestion/hashing/malware-scanning pipeline.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **RESOLVED.** Introducing the Evidence Repository port and admissibility fact now, with only a synthetic adapter, is approved (Option 2).
2. **RESOLVED.** The recommended fail-closed default (unknown/missing/expired/quarantined evidence treated as inadmissible) is approved.
3. **OUTSTANDING.** No future milestone or budget line has been assigned for the real S3 ingestion/hashing/malware-scanning pipeline; this remains unassigned and unfunded.
