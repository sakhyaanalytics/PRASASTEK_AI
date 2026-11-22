# ADR-008 — State/Audit Transactional Consistency

**Status:** ACCEPTED — OWNER APPROVED (architecture direction only)
**Phase:** P01-T05 (Architecture Decision Records)
**Related GAP IDs:** GAP-007, GAP-008, GAP_REGISTER.md Section M (agent propose/resolve extension of the same root cause)
**Approval date:** 2026-11-21
**Approval authority:** Project owner — user-provided authorization ("what is next step ? Take all as my approvals")
**Approval evidence:** Explicit owner instruction dated 2026-11-21, recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../P01_T05_ARCHITECTURE_ACCEPTANCE.md)
**Decision scope:** Architecture direction only — real database transaction wrapping state + audit writes (Option 2), sequenced to land together with ADR-001's PostgreSQL adoption, across all three affected services
**Implementation status:** NOT IMPLEMENTED — GAP-007, GAP-008, and the Section M extension remain OPEN; this ADR's acceptance does not resolve them (resolution requires ADR-001 first, then the validated transactional fix)

## Context and business problem

Phase D invariant 5 (this task) requires audit integrity and state consistency to "address GAP-007, GAP-008 and the analogous agent workflow failures." Three independent application services in this codebase share one root cause: a primary state write and its corresponding audit-record write are two separate port calls with no atomicity guarantee between them.

## Current architecture and verified limitations

- **GAP-007 (Approval/Audit atomicity):** `approvalGovernanceService.submitApprovalReview` calls `setApprovalStatus(outcome.approvalStatus)`, then `recordAudit?.(...)` immediately after. If the audit write throws after the status write already succeeded, `approvalStatus` has changed with no corresponding audit event. Verified by a dedicated unit test.
- **GAP-008 (Monitoring/Audit atomicity):** `monitoringGovernanceService.triggerMonitoringReview` has the identical ordering: `setAlertRaised(true)` then `recordAudit?.(...)`. Same failure mode, same verification approach.
- **Section M extension (agent workflow, both directions):** `agentGovernanceService.proposeMockAction` writes state (`setPending`) before audit (same direction as GAP-007/008); `resolvePendingAction` writes audit **before** clearing state (the inverse order) — meaning a thrown audit call here leaves a resolved action's pending record stuck, rather than silently advancing with no trail. Both directions are verified by dedicated unit tests.
- All three services currently accept `recordAudit` as an optional-call (`recordAudit?.(...)`) injected port, called from in-memory, synchronous adapters that in practice never throw today — but the ordering risk is a structural property of the port composition, not dependent on the current adapters' reliability.
- No compensating-action or transactional wrapper exists anywhere in this codebase; this is explicitly disclosed as an accepted, open risk in the P01-T04 foundation acceptance (Decision 6), not resolved by it.

## Applicable governance requirements

- Phase D invariant 5 (this task): audit integrity and state consistency must address GAP-007, GAP-008, and the Section M extension.
- CLAUDE.md's broader governance-correctness posture implies that a governance state change without a corresponding audit record is an unacceptable long-term condition for any production use, even though it is accepted as a disclosed foundation-stage limitation today.

## Architectural options considered

1. **Reorder to audit-before-state-write everywhere.** Removes the "state changed, no audit" failure mode but introduces the opposite one uniformly: if the subsequent state write fails, an audit record exists describing a state change that never actually happened. Not a net improvement, only a relocation of the same underlying risk.
2. **Wrap both writes in a real database transaction (two-phase: state + audit as one atomic commit).** Requires a transactional data store (see ADR-001) — once real persistence exists behind a single transactional boundary, both writes can commit or roll back together, eliminating the partial-write window entirely. This is the structurally correct fix, not a reordering workaround.
3. **Keep two separate writes but add a compensating action**: if the audit write fails after a successful state write, automatically attempt to revert the state write (or vice versa for the inverse-order case). Adds meaningful complexity (compensating logic must itself be reliable) and does not fully eliminate the inconsistency window — only shrinks it.
4. **Introduce an outbox-pattern**: write the intended state change and its audit record as a single local transaction to one table, with a separate asynchronous process propagating the audit entry to any external audit sink. Defers full external-system correctness to an eventually-consistent process, appropriate if the audit sink is ever a separate service from the primary state store, but adds operational complexity not currently justified by this codebase's single-database target.

## Security, privacy and compliance implications

- An approval or alert state that silently diverges from its audit trail is a direct threat to audit integrity — exactly the property a governance platform exists to guarantee. This is a higher-severity concern than ordinary application bugs because it affects the evidentiary record itself.
- Any fix must not weaken the existing fail-closed behavior already verified at each service (no fabricated success is ever returned when a port throws) — the goal is eliminating the partial-write window, not merely hiding it behind a caught exception.

## Engineering complexity and operating-cost considerations

- Option 2 (real database transaction) has the best risk/complexity ratio **once ADR-001's persistence decision is implemented** — it is a natural, low-incremental-cost consequence of moving off in-memory adapters, not a separate large engineering effort.
- Option 1 (reordering) is effectively free but is explicitly rejected below because it does not reduce risk, only relocates it.
- Option 3 (compensating actions) and Option 4 (outbox pattern) are higher-complexity options appropriate only if a single transactional database (Option 2) turns out not to be feasible (e.g., if audit must live in a separate system from primary state) — not recommended as the first choice while both still live in the same conceptual store.

## Recommended option

**Option 2 — real transactional writes, sequenced to land together with ADR-001's PostgreSQL adoption**, for all three affected services (`approvalGovernanceService`, `monitoringGovernanceService`, `agentGovernanceService`). Until ADR-001 is implemented, the existing GAP-007/GAP-008/Section M findings remain correctly OPEN and accepted-as-deferred, consistent with the P01-T04 foundation acceptance record — this ADR does not recommend a stopgap reordering (Option 1) as a substitute for the real fix.

## Rejected alternatives and trade-offs

- Reordering (Option 1): rejected — does not reduce the inconsistency risk, only changes which side of the write pair can be left dangling.
- Compensating actions (Option 3) and outbox pattern (Option 4): not rejected outright, but deprioritized behind Option 2 while audit and primary state are expected to live in the same transactional store.

## Consequences and known risks

- This fix cannot be implemented independently of ADR-001 — recommending it now, without a transactional store, would require choosing Option 1 or 3 as an interim measure, neither of which this ADR endorses as a destination architecture.
- Once implemented, the exact HTTP-visible behavior on a port failure (e.g., does a transaction rollback surface as a 500 rather than today's unreachable-in-practice in-memory failure path?) must be explicitly tested, not assumed unchanged.

## Migration and implementation dependencies

- Hard dependency: ADR-001 (persistence/database selection) must be decided and implemented first; this ADR's recommendation cannot be executed against in-memory adapters.
- Should be implemented for all three affected services together, since they share one root cause — fixing one in isolation while leaving the others open would be an incomplete remediation of a single named architectural issue.

## Validation and acceptance criteria

- A new test proving that a simulated failure during the combined state+audit transaction leaves **neither** the state change **nor** the audit record persisted (full rollback), for each of the three affected services.
- The existing fail-closed unit tests (no fabricated success on a thrown port) continue to pass unmodified in spirit, even if their exact mechanics change from "two sequential calls" to "one transactional call."
- GAP-007, GAP-008, and the Section M extension are only marked resolved in `GAP_REGISTER.md` once this validation passes against the real implementation — not when this ADR is merely written.

## Required owner or stakeholder decision

1. Approve sequencing this fix to land together with ADR-001's PostgreSQL adoption, rather than attempting an interim in-memory reordering fix.
2. Confirm that all three affected services (approval, monitoring, agent propose/resolve) must be remediated together under one implementation milestone.
3. Approve the acceptance criterion that GAP-007/GAP-008/Section M remain OPEN until the transactional fix is validated, not closed by this ADR's existence alone.

## Disposition of owner/stakeholder decisions (2026-11-21)

1. **RESOLVED.** Sequencing this fix to land together with ADR-001's PostgreSQL adoption (rather than an interim in-memory reordering fix) is approved.
2. **RESOLVED.** It is confirmed that all three affected services (approval, monitoring, agent propose/resolve) must be remediated together under one implementation milestone.
3. **RESOLVED.** It is approved that GAP-007, GAP-008, and the Section M extension remain OPEN in `GAP_REGISTER.md` until the real transactional fix is implemented and validated — this ADR's acceptance does not itself close any of them.
