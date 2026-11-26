# Evidence Vault

**Status:** Implemented (static display only, synthetic fixtures) — no admission/scanning pipeline
exists; see [GAP-003](../../GAP_REGISTER.md).

## What this module is

The Evidence Vault is the `evidence` screen (nav id `evidence`, labeled "Evidence Vault") of the
PRASASTEK AI synthetic governance demo. It renders a fixed register of four synthetic evidence
records — a model card, an access-policy test result, a tool-authorization test result, and a
fairness evaluation — each tagged with a status (`Verified`, `Review`, or `Expired`), the control
it supports, and the system it belongs to.

It is the demo's answer to "can we trust the artifacts behind a governance decision?" (see the
guided-walkthrough scene list in [`src/App.tsx`](../../src/App.tsx), scene `03`, "Trusted
evidence"). It does **not** let anyone upload, scan, hash, quarantine, or admit a real file, and —
this is the most important fact about this module — **it does not feed evidence status into any
governance decision anywhere in the codebase.**

## Business value (as implemented today)

- Gives a GRC Analyst or Auditor one place to see what control evidence is claimed to exist for
  each registered AI system, with a status badge visible at a glance.
- Demonstrates, for stakeholder review, the *shape* of an evidence register — not a working
  evidence-admission system. There is no backend evidence store, no file upload, and no scanning.
- Makes the gap itself visible: the `Expired` fixture (`EV-121`) is left on screen, unfiltered and
  unflagged by any decision, so the limitation can be discussed openly rather than hidden.

## The invariant this module does not yet enforce

[`CLAUDE.md`](../../CLAUDE.md) states as a hard invariant: *"Unscanned, expired or quarantined
evidence inadmissible."* Today, no code path in this repository checks evidence status before a
risk or approval decision is made — not in `riskEvaluationService`, not in
`approvalGovernanceService`, not anywhere. This is a verified, disclosed limitation
([GAP-003](../../GAP_REGISTER.md), carried through `CURRENT_STATE_ARCHITECTURE.md`'s "Critical
evidence relationship" finding), not a hidden one. [ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md)
proposes a target design to close this gap; it is **accepted as architecture direction only** and
**not implemented**.

## Who uses it

Demo personas, selectable from the top-right "Demo persona" picker
(`personaLabel` in [`src/App.tsx:63`](../../src/App.tsx#L63)):

| Persona | Label in UI | Relevant to this screen |
|---|---|---|
| `grc` | GRC Analyst | Primary user — reviews the evidence register, attempts "Inspect" |
| `owner` | Business Owner | Can view; attributed as the party who would supply evidence |
| `approver` | Independent Approver | Can view; approval decisions happen in Approval Inbox and do **not** read this screen's data |
| `auditor` | Auditor (read only) | Can view; this screen is already read-only for everyone |

The persona selector does not gate any action on this screen — every persona sees the same four
rows and the same stub "Inspect"/"Add evidence" buttons.

## In this module

- [Functional guide](./functional-guide.md) — purpose, roles, workflows, field meanings, business
  rules (none enforced), FAQ, troubleshooting.
- [Technical design](./technical-design.md) — source files, data shapes, API contract, ports/adapters
  (none), tests, ADR-003 detail.
- [Workflows](./workflows.md) — current-reality diagram (dead-end, no decision linkage) and the
  ADR-003 proposed future flow.

## Related modules

- [AI Registry](../03-ai-registry/README.md) — each evidence record's `system` field points back to
  a registered AI system; the registry's own `evidence` percentage is a separate static fixture, not
  computed from these records.
- [Risk & Controls](../04-risk-controls/README.md) — the control catalogue shown there repeats the
  same four control IDs/status badges as this screen, but `riskEvaluationService` does not read the
  `evidence` array at all.
- [Approval Inbox](../06-approval-inbox/README.md) — approval decisions here do not consult evidence
  status either; see the functional guide's "Governance decisions and approval rules" section.

## Known limitation

This screen is tracked as **GAP-003** in [`GAP_REGISTER.md`](../../GAP_REGISTER.md): "Inspect" and
"Add evidence" are both UI stubs with no backend endpoint, and — more significantly — evidence
status is never consulted by any governance decision. Both are accepted for demo scope, not hidden
defects. See the functional and technical guides for full detail.
