# EU Artificial Intelligence Act

> **Reference:** Regulation (EU) 2024/1689 (the Artificial Intelligence Act), Official Journal of
> the European Union. This page is a general orientation only; always consult the authoritative
> published text (and qualified legal counsel) for actual compliance work. No claim is made that
> any requirement of this regulation has been legally validated against this product, and this
> page is not legal or compliance advice. **Whether the EU AI Act applies to any particular real
> AI system, and if so at what risk tier, is a legal determination that this Help Center does not
> make.**

## What the regulation generally covers

The EU AI Act establishes risk-tiered obligations for AI systems placed on the EU market —
commonly described as unacceptable-risk (prohibited), high-risk (subject to
conformity-assessment and technical-documentation obligations), limited-risk (subject to
transparency obligations), and minimal-risk tiers. High-risk systems in particular face
obligations around risk management, technical documentation, logging, human oversight, and
conformity assessment before and after market placement.

## A. Implemented MVP capability

This product's three-gate outcome language — `BLOCK` for a prohibited legal applicability,
`HOLD`/`REVIEW` for unknown applicability, and `BLOCK`/`HOLD` for a failed critical control (per
CLAUDE.md's hard invariants and implemented in
[`server/domain/riskEvaluation.mjs`](../../server/domain/riskEvaluation.mjs)) is **thematically
similar** to the Act's idea of risk-tiered gating, in the loose sense that both use tiered
outcomes based on risk factors. It is explicitly **not** a conformity assessment, **not** a
risk-classification exercise under this regulation, and makes **no claim** that any of the three
synthetic fixture systems (`AI-001`/`AI-002`/`AI-003`) is or is not "high-risk" under the Act —
that determination is outside this Help Center's scope and would require a real legal and
technical analysis of a real system, which does not exist here. See
[04-risk-controls](../04-risk-controls/README.md) for the actual decision logic.

## B. Approved architecture

None of the eight accepted ADRs under [docs/architecture/adr/](../architecture/adr/README.md)
addresses EU AI Act conformity, risk classification, or technical documentation obligations.
This is a genuine gap in the architecture package, not an oversight being minimized — no ADR
should be read as implying otherwise.

## C. Proposed enterprise target state

A real program addressing this regulation would need, in general terms: a documented process for
determining whether a given AI system falls within the Act's scope and risk tier; technical
documentation meeting the Act's content expectations; logging and human-oversight mechanisms
sized to the system's actual risk tier; and, for any system classified high-risk, a
conformity-assessment process before market placement. None of this is designed, scheduled, or
decided — it is described here only as the general shape of what a compliance program would need
to build, not a roadmap commitment.

## D. Future engineering backlog

- No ADR or GAP ID currently addresses EU AI Act conformity assessment, risk classification, or
  technical documentation — this would require a new, separately scoped decision and is not
  implied by any existing backlog item.
- A durable, auditable record of risk-decision rationale (relevant to technical-documentation
  obligations generally) is tracked indirectly via [GAP-004](../../GAP_REGISTER.md) (in-memory
  audit) and [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md)/
  [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md) (architecture direction only,
  not implemented).
- Evidence-aware decisions (relevant to any future documentation of control satisfaction) are
  tracked via the "Critical evidence relationship" finding and
  [ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md).

## Related

- [04-risk-controls](../04-risk-controls/README.md)
- [06-approval-inbox](../06-approval-inbox/README.md)
- [docs/architecture/adr/README.md](../architecture/adr/README.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
