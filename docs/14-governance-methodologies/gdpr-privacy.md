# GDPR and Privacy Regulation, Generally

> **Reference:** Regulation (EU) 2016/679 (the General Data Protection Regulation, "GDPR"),
> Official Journal of the European Union. This page is a general orientation only; always
> consult the authoritative published text (and qualified legal counsel) for actual compliance
> work. No claim is made that any requirement of this regulation has been legally validated
> against this product, and this page is not legal or compliance advice. **Whether GDPR or any
> other privacy regulation applies to any particular real deployment of this or any product is a
> legal determination that this Help Center does not make.**

## What the regulation generally covers

GDPR generally concerns the lawful, fair, and transparent processing of personal data about
identifiable individuals within its scope — including a lawful basis for processing,
data-subject rights (such as access, correction, and erasure), and obligations around data
security and cross-border transfer. Other jurisdictions have comparable, but not identical,
privacy regimes — for example, various U.S. state privacy laws exist with their own distinct
requirements — mentioned here only by name, as this Help Center does not have or claim expertise
on jurisdictions other than the general GDPR orientation above.

## A. Implemented MVP capability

This product uses **only synthetic data**. Every system, evidence, audit-seed, RAG-citation, and
agent-action fixture in this repository is confirmed hardcoded demonstration content — see the
consolidated fixture inventory in
[`P01_T02_SCOPE_PROPOSAL.md`](../../P01_T02_SCOPE_PROPOSAL.md) Section C2, which enumerates every
fixture set (3 AI systems, 4 evidence records, 2–3 audit-seed events, 2 RAG citation sources, 3
mock-agent amount bands) and states explicitly: "No fixture set above represents real customer,
financial, or personal data; all labels, names, and figures are illustrative demo content." No
real end-user, customer, or employee personal data is processed, stored, or transmitted anywhere
in this repository today. Because there is no live personal-data processing activity to apply
them to, most GDPR obligations — lawful basis, data-subject rights handling, breach
notification, and so on — have nothing to operate on in this codebase as it stands. This is a
statement about the current repository's data, not a legal conclusion that GDPR (or any
comparable regime) would or would not apply to any future real deployment.

## B. Approved architecture

No ADR addresses GDPR, lawful basis, data-subject rights, or privacy-impact assessment directly
or indirectly — this is a genuine gap in the architecture package. CLAUDE.md's own hard
invariant — "No secrets, regulated customer data, or AWS deployment without explicit approval
and budget" — is the operative control today: it prevents this product from connecting to any
real personal-data source without a separate, explicit approval gate being passed first.

## C. Proposed enterprise target state

Before any real customer or personal data is ever connected to this product — which CLAUDE.md's
hard invariant prohibits without explicit approval — a real implementation would need, in
general terms: a documented lawful basis for each processing purpose, a mechanism for handling
data-subject rights requests, a data-protection/privacy impact assessment appropriate to the
processing involved, and a defined data-retention and cross-border-transfer posture. None of
this is designed, scheduled, or decided here.

## D. Future engineering backlog

- No ADR or GAP ID currently addresses lawful basis, data-subject rights, or privacy impact
  assessment — any such work would require a new, separately scoped decision, gated behind
  CLAUDE.md's explicit "no regulated customer data without approval" invariant.
- If evidence-admissibility work proceeds under
  [ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md) and persistence under
  [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md) (both architecture
  direction only, not implemented), any schema design for a future real-data connection should
  account for data-minimization and retention requirements from the outset — this is a
  recommendation for that future work, not a decision made here.
- Identity work under [ADR-002](../architecture/adr/ADR-002-trusted-identity-authorization.md)
  would be a precondition for any real personal-data processing requiring verified consent or
  access control.

## Related

- [P01_T02_SCOPE_PROPOSAL.md](../../P01_T02_SCOPE_PROPOSAL.md) Section C2 (fixture inventory)
- [12-security-access](../12-security-access/README.md)
- [CLAUDE.md](../../CLAUDE.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
