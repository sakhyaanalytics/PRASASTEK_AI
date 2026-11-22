# Audit Trail

**Status:** Implemented (synthetic, in-memory, non-durable) — not a compliance-grade ledger; GAP-004.

## What this module is

Audit Trail is the `audit` screen (nav id `audit`, labeled "Audit Trail") of the PRASASTEK AI
synthetic governance demo. It is the single aggregation point where every other governance
screen's actions land as a readable event ledger: a table of `EVENT` id, `DESCRIPTION`, `RESULT`
badge (Denied/Allowed/Info), and `TIMESTAMP`, plus a client-side "Export synthetic JSON" download.

It is the demo's answer to "can we reconstruct who did what, which rule was used, and why a
decision was made?" (guided-walkthrough scene `06` hands off here from Monitoring — see
[`src/App.tsx`](../../src/App.tsx) `scenes`, and the `page==='audit'` render block,
[`src/App.tsx:121`](../../src/App.tsx#L121)).

**This module has no audit logic of its own.** Every RISK, AGENT, RAG, APPROVAL, and MONITOR
event shown here is written by the shared `recordAudit` port (the `log()` closure in
[`server/index.mjs:32`](../../server/index.mjs#L32)) consumed by each of those five other
services, plus the client's own `log()` mirror
([`src/App.tsx:71`](../../src/App.tsx#L71)). Audit Trail only reads and renders what those
modules already wrote — it is not an independent source of truth.

## Business value (as implemented today)

- Gives a single screen where a GRC Analyst, Independent Approver, or Auditor can reconstruct
  the governance narrative — which rule fired, what the outcome was, and when — across every
  other module, without visiting each screen separately.
- Demonstrates the *shape* of a who-did-what-and-why evidentiary trail for stakeholder review —
  not a working compliance ledger. There is no durable storage, no tamper-evidence, and no real
  export mechanism behind it (see [technical-design.md](./technical-design.md) section 7).
- Surfaces provenance labeling (`api`/`local`/`seed`/unspecified) so a viewer can distinguish a
  backend-confirmed record from a browser-only mirror of an action the client just took — see
  [functional-guide.md](./functional-guide.md) section 6.

## Who uses it

Demo personas, selectable from the top-right "Demo persona" picker (`personaLabel` in
[`src/App.tsx:63`](../../src/App.tsx#L63)):

| Persona | Label in UI | Relevant to this screen |
|---|---|---|
| `grc` | GRC Analyst | Can view the full ledger and export it |
| `owner` | Business Owner | Can view and export; no owner-specific gating exists |
| `approver` | Independent Approver | Can view and export; approval decisions made elsewhere appear here as `APPROVAL` events |
| `auditor` | Auditor (read only) | Primary intended persona for this screen — can view and export; this screen is already read-only for every persona, so "read only" describes the Auditor's role across the whole app, not a gate unique to this screen |

No persona check exists on the `page==='audit'` render block or on `exportAudit`
([`src/App.tsx:101`](../../src/App.tsx#L101)) — every persona sees the identical ledger and can
trigger the identical export.

## In this module

- [Functional guide](./functional-guide.md) — purpose, workflows, field meanings, FAQ, troubleshooting.
- [Technical design](./technical-design.md) — source files, data shapes, API contract, the shared
  `recordAudit` port, atomicity risks, test coverage, gaps.
- [Workflows](./workflows.md) — fan-in/fan-out diagrams and the export sequence flow.

## Related modules

Every one of these writes into the shared audit ledger rendered on this screen:

- [Risk & Controls](../04-risk-controls/README.md) — each `/api/risk/evaluate` call writes one
  `RISK` audit event.
- [Approval Inbox](../06-approval-inbox/README.md) — each authorized `/api/approval` review
  writes one `APPROVAL` audit event; an unauthorized (403) request writes none.
- [Governed RAG](../07-governed-rag/README.md) — each `/api/rag/query` call writes one `RAG`
  audit event (`DENIED` or `ALLOWED`).
- [Agent Actions](../08-agent-actions/README.md) — each `/api/agent/propose` call, and each
  **successfully resolved** `/api/agent/resolve` call, writes one `AGENT` audit event.
- Monitoring — each `/api/monitor/trigger` call writes one `MONITOR` audit event, growing
  unbounded on repeat triggers. (No `docs/09-monitoring/README.md` exists yet in this
  repository; see [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)
  for the current description of that module.)

## Known limitations

- **GAP-004 — in-memory only, resets on restart.** The backend `audit` array is a plain
  process-memory variable ([server/index.mjs:29](../../server/index.mjs#L29)); a server restart
  silently resets it to its two hardcoded seed events. See
  [GAP_REGISTER.md](../../GAP_REGISTER.md) and [technical-design.md](./technical-design.md)
  section 7 for full detail.
- **Not tamper-evident.** No hashing, signing, or append-only/WORM storage exists anywhere in
  this codebase.
- **Export is not a real compliance artifact.** Both the backend's `GET /api/audit/export` and
  the UI's "Export synthetic JSON" button carry their own explicit non-compliance warning string
  (quoted exactly in [functional-guide.md](./functional-guide.md) section 11) — neither generates
  a signed file or durable record.
- **Not atomic with the writes it records.** Three other services' primary state writes and
  their audit writes are two separate, non-transactional port calls (GAP-007, GAP-008, and the
  GAP_REGISTER.md Section M agent-workflow extension) — see
  [technical-design.md](./technical-design.md) section 11 for the cross-cutting summary and
  links to each module's own detail.

---
See [functional-guide.md](./functional-guide.md), [technical-design.md](./technical-design.md), and
[workflows.md](./workflows.md) for full detail.
