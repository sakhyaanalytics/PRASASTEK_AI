# Approval Inbox

**Status:** Implemented (synthetic, persona-gated, not authenticated) — extracted into
domain/application/adapter layers, P01-T04-S4. GAP-007 (approval/audit atomicity) open.

## What this module is

Approval Inbox is the `approvals` screen (nav id `approvals`, labeled "Approval Inbox") of the
PRASASTEK AI synthetic governance demo. It presents one hardcoded pending governance item —
**AI-002 Claims Decision Agent** — and lets whoever currently has the browser's "Demo persona"
picker set to **Independent Approver** record a single Approve/Reject decision by calling
`POST /api/approval`.

It is the demo's dramatization of "has an independent human actually authorized this exact
system?" (see [Risk & Controls](../04-risk-controls/README.md)'s gate 03, "Deployment
authorization"). It is **not** a real approval workflow: there is no authenticated identity
behind the persona picker, no verification that the approver differs from whoever proposed the
item, and no binding of the decision to a specific system/model version, policy version, or
evidence snapshot.

## Why independent human approval matters

CLAUDE.md's hard invariants state that a trusted backend — not a client — must decide
"independent authorization," that "self-approval" must be "denied," and that "authorization binds
exact version/policy/evidence snapshot." This module exists to demonstrate the *shape* of that
control point: a named human decision step, separate from risk assessment, that a leadership or
audit reviewer can see and exercise. Today's implementation demonstrates the UI and the
pass/fail branching of that decision; it does not yet implement the trusted-identity,
separation-of-duties, or version-binding guarantees those invariants require. See
[functional-guide.md](./functional-guide.md) and [technical-design.md](./technical-design.md) for
exactly what is and is not enforced.

## Who uses it

Demo personas, selectable from the top-right "Demo persona" picker (`personaLabel` in
[`src/App.tsx:63`](../../src/App.tsx#L63)):

| Persona | Label in UI | Relevant to this screen |
|---|---|---|
| `grc` | GRC Analyst | Can view the pending item; cannot submit a decision here |
| `approver` | **Independent Approver** | The only persona value that `POST /api/approval` accepts for `role`; the one that can click Approve demo / Reject |
| `owner` | Business Owner | Can view; cannot submit a decision here |
| `auditor` | Auditor (read only) | Can view; the audit trail this decision writes is read in [Audit Trail](../../docs/README.md) |

The separation-of-duties policy text rendered on this screen
([`src/App.tsx:117`](../../src/App.tsx#L117), `cc-rules` block) reads:

> ● Business owner proposes and documents use
> ● GRC analyst validates evidence and controls
> ● Independent approver accepts eligible deployment
> ● Auditor can read the decision trail, not change it

This text describes the *intended* separation of duties. It is policy copy displayed to the
viewer, not an enforced rule: nothing in `server/` checks who proposed AI-002, who validated its
evidence, or whether the current caller is a different principal from either — `role` is an
unauthenticated string the client sends on every request, and any persona can be selected by
anyone with the picker. See [technical-design.md](./technical-design.md#9-authauthz-behavior) for
the precise authorization behavior.

## In this module

- [Functional guide](./functional-guide.md) — purpose, user roles, workflow, field/status
  meanings, business rules, error states, synthetic examples, limitations, FAQ, troubleshooting.
- [Technical design](./technical-design.md) — component architecture, source files, data models,
  ports and adapters, auth behavior, the GAP-007 atomicity issue, tests, related ADRs.
- [Workflows](./workflows.md) — sequence diagrams for the approve/reject/403 paths and the
  GAP-007 partial-failure risk scenario.

## Related modules

- [Risk & Controls](../04-risk-controls/README.md) — evaluates and explains eligibility for
  deployment, but never itself grants authorization; this module is the hand-off point where that
  authorization decision is actually recorded.
- [Agent Actions](../08-agent-actions/README.md) — the mock-refund agent workflow has its own,
  separate approver-gated `resolve` action (`POST /api/agent/resolve`); it shares the same
  unauthenticated `role==='approver'` pattern and the same state-before-audit ordering risk, but
  is a distinct pending item from the Approval Inbox's AI-002 review.
- Audit Trail (`audit` nav screen) — every authorized review here writes exactly one `APPROVAL`
  audit event, viewable on the Audit Trail screen; an unauthorized (403) request writes neither
  state nor audit. See [CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)
  for the shared audit-ledger model.

## Known limitation

This module is tracked for **GAP-007** in [`GAP_REGISTER.md`](../../GAP_REGISTER.md) (Section L):
the approval-status write and the audit-record write are two separate, non-transactional calls —
if the audit write throws after the status write already succeeded, the approval status has
changed with no corresponding audit record. This is **open**, accepted by the project owner as a
disclosed deferral (not fixed), with a proposed-but-not-implemented remediation direction in
[ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md). See
[technical-design.md](./technical-design.md#11-audit-behavior-and-the-gap-007-atomicity-issue) for
the full detail.

Last verified against source: 2026-11-21.
