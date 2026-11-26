# RBAC and ABAC — Role- and Attribute-Based Access Control

> **Reference:** General industry terminology; no single external standard is cited as
> authoritative for this page. For a general public reference on attribute-based access control
> concepts, see NIST Special Publication 800-162 ("Guide to Attribute Based Access Control (ABAC)
> Definition and Considerations"), published by the U.S. National Institute of Standards and
> Technology. This page is a general orientation only. No claim is made that this product
> implements real RBAC or ABAC, and this page is not security or compliance advice.

## What RBAC and ABAC generally mean

Role-based access control (RBAC) grants permissions based on a verified identity's assigned
role(s). Attribute-based access control (ABAC) generalizes this to arbitrary verified attributes
(role, resource sensitivity, time, location, and so on) evaluated by a policy engine. Both
presuppose a **verified identity** behind the attribute or role being checked — without that, a
"role" is just a claim, not a control.

## A. Implemented MVP capability

This product does **not** implement real RBAC or ABAC. What exists is precise and narrow: two
endpoints — `POST /api/agent/resolve` and `POST /api/approval` — require the request body to
contain `role === 'approver'`, enforced in
[`server/contracts/agentContract.mjs`](../../server/contracts/agentContract.mjs) and
[`server/contracts/approvalContract.mjs`](../../server/contracts/approvalContract.mjs)
respectively. This is a **plain string equality check against an unauthenticated,
client-supplied field** — there is no roles database, no session, no token, no identity
provider, and no server-side verification that the caller is who the `role` field claims. Anyone
who can call the API, including with a raw `curl` request, can claim `role: 'approver'`. The
UI's persona `<select>` is a demo convenience for switching which string gets sent; it is not an
identity system. See [12-security-access/README.md](../12-security-access/README.md) for the
full detail on what this does and does not mean, including the exact CLAUDE.md invariants this
gap affects (self-approval denial, independent authorization) — not duplicated here.

## B. Approved architecture

[ADR-002 (Trusted Identity, Authorization, RBAC & Separation of Duties)](../architecture/adr/ADR-002-trusted-identity-authorization.md)
proposes — as architecture direction only, not implementation — a cloud-neutral "verified
identity" port (keeping `server/domain/*` and `server/application/*` free of any cloud SDK
import), with an AWS Cognito-backed adapter as the first real implementation. The approved
direction: the application layer depends only on an abstract verified-identity shape (subject,
roles, issued-at, expiry); a specific adapter validates real tokens. Cognito itself, and the
associated AWS budget, remain **outstanding and not granted** per ADR-002's disposition record.
Whether separation-of-duties enforcement (an approver must differ from the proposer) ships with
the first real-identity milestone or later is also explicitly undecided.

## C. Proposed enterprise target state

A real implementation would need, in general terms: server-validated tokens (not client-supplied
strings) establishing a verified identity, a real role/permission model instead of a single
`'approver'` string, separation-of-duties enforcement wired into every approval-shaped decision,
and — eventually — real ABAC policy evaluation for finer-grained entitlements (for example,
per-source RAG entitlement, per
[ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md)'s proposed direction). None
of this is designed, scheduled, or decided here.

## D. Future engineering backlog

- Verified-identity port + Cognito adapter — architecture direction only,
  [ADR-002](../architecture/adr/ADR-002-trusted-identity-authorization.md); Cognito/budget
  approval outstanding.
- Separation-of-duties enforcement timing — explicitly undecided per ADR-002's disposition
  record.
- Real ABAC policy evaluation for RAG source entitlements — architecture direction only,
  [ADR-004 (Governed RAG Source-Level Authorization)](../architecture/adr/ADR-004-governed-rag-authorization.md);
  depends on ADR-002 for a real identity to evaluate entitlement against.
- No GAP ID is currently dedicated to the unauthenticated-role finding itself; it is documented
  as a standing limitation in [12-security-access/README.md](../12-security-access/README.md)
  and cross-referenced by [GAP-007](../../GAP_REGISTER.md).

## Related

- [12-security-access](../12-security-access/README.md) — full current-state detail, not
  duplicated here
- [06-approval-inbox](../06-approval-inbox/README.md), [08-agent-actions](../08-agent-actions/README.md)
- [docs/architecture/adr/ADR-002-trusted-identity-authorization.md](../architecture/adr/ADR-002-trusted-identity-authorization.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
