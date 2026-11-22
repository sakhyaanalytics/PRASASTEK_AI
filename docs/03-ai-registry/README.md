# AI Registry

**Status:** Implemented (read-only, synthetic data) — write path is a UI stub, GAP-002.

## What this module is

The AI Registry is the `systems` screen (nav id `systems`, labeled "AI Registry") of the
PRASASTEK AI synthetic governance demo. It presents a single table of registered AI
systems — name, business owner, risk tier, authorization status, and an evidence-completion
percentage — and lets a viewer search and filter that table in the browser.

It is the demo's answer to "what AI is deployed and who owns it?" (see the guided-walkthrough
scene list in [`src/App.tsx`](../../src/App.tsx), scene `01`). It does **not** let anyone
create, edit, version, or remove a system. All data is synthetic and hardcoded.

## Business value (as implemented today)

- Gives a GRC Analyst or Auditor one place to see every (synthetic) AI system the organization
  claims to operate, with owner and risk tier visible at a glance.
- Provides the entry point into per-system risk assessment (the "Review →" action hands off to
  the Risk & Controls module).
- Demonstrates, for stakeholder review, the *shape* of an AI inventory — not a working inventory
  system. There is no backend registry, no persistence, and no create/update capability.

## Who uses it

Demo personas, selectable from the top-right "Demo persona" picker (`personaLabel` in
[`src/App.tsx:63`](../../src/App.tsx#L63)):

| Persona | Label in UI | Relevant to this screen |
|---|---|---|
| `grc` | GRC Analyst | Primary user — searches/filters the inventory, opens Review |
| `owner` | Business Owner | Can view the inventory for systems they own |
| `approver` | Independent Approver | Can view; approval actions happen in Approval Inbox, not here |
| `auditor` | Auditor (read only) | Can view; this screen is already read-only for everyone |

The persona selector does not gate any action on this specific screen — every persona sees the
same table and the same stub "Register AI system" button.

## In this module

- [Functional guide](./functional-guide.md) — purpose, workflows, field meanings, FAQ, troubleshooting.
- [Technical design](./technical-design.md) — source files, data shapes, API contract, test coverage, gaps.
- [Workflows](./workflows.md) — step-by-step flows with diagrams, including the hand-off to Risk & Controls.

## Related modules

- [Risk & Controls](../04-risk-controls/README.md) — "Review →" on a registry row navigates here and
  triggers the real `/api/risk/evaluate` call for that system.
- [Evidence Vault](../05-evidence-vault/README.md) — the evidence-completion percentage shown per
  system is a static fixture value here; the underlying evidence records are managed there.

## Known limitation

This screen is tracked as **GAP-002** in [`GAP_REGISTER.md`](../../GAP_REGISTER.md): the
"Register AI system" button is a UI stub with no backend endpoint, accepted for demo scope, not
a defect. See the functional and technical guides for details.
