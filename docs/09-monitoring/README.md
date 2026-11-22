# Monitoring

**Status:** Implemented (manual trigger only, not real change detection) — extracted into
domain/application/adapter layers, P01-T04-S5; GAP-008 open.

## What this module is

Monitoring is the `monitoring` screen (nav id `monitoring`, labeled "Monitoring") of the
PRASASTEK AI synthetic governance demo. It presents two hardcoded risk/control signal rows and
one button, "⚡ Simulate model change," which calls the backend `POST /api/monitor/trigger`
endpoint. That endpoint unconditionally raises a fixed synthetic alert and writes one audit
event — it does not observe, compare against, or detect any real system, model, or configuration
state.

It is the demo's answer to "what happens when something material changes after a system was
already authorized?" (see the guided-walkthrough scene list in
[`src/App.tsx:109`](../../src/App.tsx#L109), scene `06`, "Continuous assurance"). **This screen
is a manual button that simulates a signal, not an automated change detector of any kind.** No
telemetry, APM, polling loop, or event subscription exists anywhere in this repository that could
trigger this endpoint on its own.

## Why this module exists (business value, as implemented today)

CLAUDE.md states "material change invalidates prior authorization" as a target governance
invariant: once an AI system is authorized, a material change to its model, configuration, or
control posture should require a fresh reassessment before the prior authorization can still be
relied on. This module demonstrates, for stakeholder review, the *shape* of that reassessment
trigger — a visible alert plus an audit trail entry — without yet implementing the detection half
of the invariant. Clicking the button shows what a leadership or GRC reviewer would see *if* a
real change were detected; it does not itself detect one.

## Who uses it

Demo personas, selectable from the top-right "Demo persona" picker:

| Persona | Relevant to this screen |
|---|---|
| GRC Analyst | Primary user — reviews open signals, can simulate a change |
| Business Owner | Can view and trigger; no persona gate exists on this screen |
| Independent Approver | Can view and trigger; reassessment approval itself happens elsewhere (Approval Inbox) |
| Auditor (read only) | Can view and trigger; the audit trail records whatever any persona does here |

There is no server-side or client-side role check on this screen or its endpoint — see
[technical-design.md §9](./technical-design.md#9-authauthz-behavior).

## In this module

- [Functional guide](./functional-guide.md) — purpose, user roles, workflows, field meanings,
  business rules, synthetic examples, current limitations, FAQ, troubleshooting.
- [Technical design](./technical-design.md) — component architecture, source files, domain/
  application/adapter breakdown, data models, error handling, GAP-008 in full detail, tests,
  related ADR.
- [Workflows](./workflows.md) — sequence diagram of the trigger flow and a callout diagram of the
  GAP-008 partial-failure risk.

## Related modules

- [Risk & Controls](../04-risk-controls/README.md) — produces the kind of control findings this
  screen's mini-KPI row and alert rows illustrate; Monitoring does not call or consult Risk &
  Controls, the two are presented together only as a narrative pairing in the UI.
- [Audit Trail](../10-audit-trail/README.md) — every trigger call writes exactly one `MONITOR`
  audit event, visible there; this screen's "Inspect audit trail →" banner link is the hand-off
  point between the two.

## Known limitation

This screen is tracked as **GAP-008** in [`GAP_REGISTER.md`](../../GAP_REGISTER.md): the
application service sets alert state to `true` and then records an audit event as two separate,
non-transactional writes, so a thrown audit-port error would leave alert state changed with no
corresponding audit record. GAP-008 is **OPEN, owner-accepted for deferral** — not resolved — per
`GAP_REGISTER.md` Section O. See [technical-design.md](./technical-design.md#12-audit-behavior-and-gap-008-in-full-detail)
for the full detail and [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md) for the
proposed (not implemented) fix.
