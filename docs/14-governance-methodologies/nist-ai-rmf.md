# NIST AI Risk Management Framework (AI RMF)

> **Reference:** NIST AI Risk Management Framework 1.0 (NIST AI 100-1, January 2023), published
> by the U.S. National Institute of Standards and Technology — publicly available at nist.gov.
> This page is a general orientation only; always consult the authoritative published text for
> actual risk-management or compliance work. No claim is made that any requirement of this
> framework has been legally validated against this product, and this page is not legal or
> compliance advice.

## What the framework generally covers

The NIST AI RMF organizes voluntary AI risk-management activity into four functions commonly
summarized as **Govern** (culture, policy, accountability), **Map** (context and risk
identification), **Measure** (analyzing and tracking risk), and **Manage** (prioritizing and
responding to risk). It is a general-purpose, sector-neutral framework, not a certification
scheme, and it does not itself impose legal requirements.

## A. Implemented MVP capability

This repository contains a deterministic, three-gate decision function —
[`server/domain/riskEvaluation.mjs`](../../server/domain/riskEvaluation.mjs) — that encodes a
fixed precedence rule (a prohibited legal applicability blocks outright; a critical-control
deficiency cannot be offset; unknown facts resolve to review, never approval) over three
hardcoded fixture systems, plus an append-only in-memory audit log recording every decision.
These are the closest conceptual analogs in this codebase to RMF "Measure" (tracking an outcome)
and "Manage" (acting on it) *activities* — but they are **not** a real risk-measurement process.
There is no risk taxonomy, no stakeholder input, no real-world risk data, and no measurement
methodology; the three outcomes are pre-assigned per fixture ID in
[`server/index.mjs`](../../server/index.mjs), not computed from assessed risk. See
[04-risk-controls](../04-risk-controls/README.md) for the full module detail.

No code in this repository implements a "Govern" function (organizational policy/accountability
structures) or a "Map" function (systematic risk/context identification) in the RMF sense — the
three fixtures are hardcoded, not the output of a mapping exercise.

## B. Approved architecture

None of the eight accepted ADRs under [docs/architecture/adr/](../architecture/adr/README.md)
explicitly targets NIST AI RMF alignment as a decision topic. ADR-001 (persistence) and ADR-008
(state/audit atomicity) would, if implemented, make the audit trail more durable and consistent —
relevant to a "Measure/Manage" record-keeping need — but neither ADR frames itself as an
RMF-conformance decision, and no ADR should be read as one.

## C. Proposed enterprise target state

A real RMF-aligned program would need, at minimum: a documented risk taxonomy appropriate to the
organization's actual AI use cases; a genuine measurement methodology (not fixed-per-ID
outcomes); stakeholder engagement across the AI lifecycle; and documented governance processes
(roles, policy, escalation) that exist independently of any one application. None of this is
decided or scheduled — it is described here only as the general shape of what "RMF-aligned" would
mean, not a committed roadmap.

## D. Future engineering backlog

- Durable, non-resettable audit trail — tracked as [GAP-004](../../GAP_REGISTER.md) (in-memory
  state) and addressed in architecture direction only by
  [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md).
- Audit/state write atomicity — [GAP-007](../../GAP_REGISTER.md), [GAP-008](../../GAP_REGISTER.md),
  and the Section M agent-workflow extension, addressed in architecture direction only by
  [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md).
- A real risk-measurement methodology replacing the three hardcoded fixture outcomes — no ADR or
  GAP ID currently covers this; it would require a new, separately scoped decision.
- Evidence-aware risk decisions — the "Critical evidence relationship" finding in
  [`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md),
  addressed in architecture direction only by
  [ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md).

## Related

- [04-risk-controls](../04-risk-controls/README.md)
- [10-audit-trail](../10-audit-trail/README.md)
- [docs/architecture/adr/README.md](../architecture/adr/README.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
