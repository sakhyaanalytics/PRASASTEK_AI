# Monitoring — Functional Guide

## 1. Purpose and business value

AI governance does not stop at the moment a system is first authorized. A model swap, a
configuration change, or a control regression after deployment can invalidate the conditions that
earlier authorization relied on — this is why CLAUDE.md names "material change invalidates prior
authorization" as a target invariant. The Monitoring screen demonstrates, for stakeholder review,
what a continuous-assurance reassessment trigger could look like: a visible alert plus an audit
trail entry appearing the moment a material change is flagged. In this synthetic demo, that flag
is raised by a human clicking a button, not by any system observing anything — see Section 11 for
why this distinction matters.

## 2. Intended user roles

Selected from the "Demo persona" picker (top-right of every screen):

- **GRC Analyst** (`grc`) — primary intended user; reviews open signals, simulates a change.
- **Business Owner** (`owner`) — can view and trigger; no persona gate exists on this screen.
- **Independent Approver** (`approver`) — can view and trigger; approval of any resulting
  reassessment would happen in the Approval Inbox, not here.
- **Auditor (read only)** (`auditor`) — can view and trigger; this screen has no persona-specific
  restriction at all, including for the auditor persona.

No persona unlocks or blocks any action on this screen — every persona sees the same two
hardcoded alert rows and the same "⚡ Simulate model change" button, and every persona can click it.

## 3. Feature overview

- A mini-KPI row: "Open signals" (02, or 03 once triggered), "Control finding" (01, fixed),
  "Live incidents" (00, fixed), "Synthetic trace coverage" (100%, fixed).
- A "Risk and control signals" panel with two always-present hardcoded alert rows, plus a third
  row that appears only after a successful trigger.
- One primary action button: "⚡ Simulate model change."
- A banner linking onward to the Audit Trail screen.

## 4. Navigation and available UI actions

| Action | Effect |
|---|---|
| Click "Monitoring" in the left nav | Opens this screen |
| Click "⚡ Simulate model change" | Calls `POST /api/monitor/trigger`; on success, shows a third alert row, bumps "Open signals" from 02 to 03, and logs one `MONITOR` audit event |
| Click the bell icon (top-right header) | Navigates to this screen from anywhere; its badge count also reflects `alert` (`3` once triggered, else `2`) |
| Click "Inspect audit trail →" | Navigates to the Audit Trail screen |

Source: [`src/App.tsx:120`](../../src/App.tsx#L120) (screen body), `trigger` function at
[`src/App.tsx:100`](../../src/App.tsx#L100), bell icon at [`src/App.tsx:111`](../../src/App.tsx#L111).

## 5. Step-by-step user workflow

**View existing signals, then simulate a change**
1. Open Monitoring. Two alert rows are already visible: "Restricted knowledge access denied"
   (Denied) and "Claims tool authorization review" (Review).
2. Click "⚡ Simulate model change." The button label changes to "Simulating…" while the request
   is in flight (`monitorBusy`).
3. On success: a third alert row appears — "Material AI configuration change detected" (Review) —
   the "Open signals" KPI changes from `02` to `03`, a toast reads "Material change alert
   created," and one new `MONITOR` audit event is logged (visible immediately in the local audit
   feed and on the Audit Trail screen).
4. Clicking the button again repeats the same result: the third row was already shown, a new
   audit event is appended regardless, and nothing indicates that the alert was "already raised."

## 6. Field and status meanings

| Element | Meaning |
|---|---|
| "Denied" badge | This signal's underlying governance action was blocked (shown on the hardcoded RAG-denial row) |
| "Review" badge | This signal requires human review (shown on the hardcoded claims-authorization row and the post-trigger configuration-change row) |
| "Open signals" KPI | `02` before any trigger, `03` after — driven directly by the `alert` boolean, not a computed count of distinct signal types |
| "Control finding" / "Live incidents" / "Synthetic trace coverage" KPIs | Fixed illustrative values (`01`, `00`, `100%`); they never change regardless of any action on this screen |

Source: mini-KPI row and alert rows at [`src/App.tsx:120`](../../src/App.tsx#L120).

## 7. Business rules and validation

**None exist.** The request contract (`validateMonitorTriggerRequest`,
[`server/contracts/monitorContract.mjs:17`](../../server/contracts/monitorContract.mjs#L17))
always returns `{ok:true}` regardless of body content, and the domain decision
(`evaluateMonitoringTrigger`) is always invoked with a hardcoded `{triggerRequested:true}` by the
application service — so the trigger action always succeeds. There is no minimum interval, no
confirmation step, and no check against any other screen's data before the alert fires. See
[technical-design.md §5](./technical-design.md#5-domain-services-and-business-rules) for the one
domain-level branch that exists in source but can never actually be reached today.

## 8. Governance decisions and approval rules

**None are made on this screen.** Monitoring only raises a signal (sets `alertRaised` to `true`
and writes an audit event); it never itself approves, denies, blocks, or holds anything. Any
actual reassessment, re-approval, or deployment decision that a real "material change detected"
alert should trigger would need to happen in the Risk & Controls and Approval Inbox modules — no
code path connects this screen's trigger to either of those today.

## 9. Error, empty, and exception states

- **`monitorError` display:** if the fetch call fails at the network level, returns a non-2xx
  HTTP status, or returns a response shape `classifyMonitorOutcome` cannot validate, an
  `cc-info-strip` banner shows the classified message (e.g. "Could not reach the monitoring
  service. No alert was raised.") and no alert row or audit event is added
  ([`src/App.tsx:120`](../../src/App.tsx#L120), classifier in
  [`src/monitorClient.mjs`](../../src/monitorClient.mjs)).
- **This is a largely theoretical display path.** Because the backend route accepts any body
  shape (including a literal JSON `null`) and the request's own contract never rejects anything,
  the only realistic way to see `monitorError` today is a genuine network failure (server not
  running, CORS origin rejection) or malformed/non-parseable JSON — not a validation failure, since
  none exists.
- **No empty state exists** for the alert list: it always shows at least the two hardcoded rows.

## 10. Realistic synthetic examples

The two rows always shown, plus the one conditional row after a successful trigger
([`src/App.tsx:120`](../../src/App.tsx#L120)):

| Row | Label | Detail | Badge | Shown when |
|---|---|---|---|---|
| 1 | Restricted knowledge access denied | RAG source-level policy preserved across retrieval | Denied | Always |
| 2 | Claims tool authorization review | Human oversight needed for sensitive actions | Review | Always |
| 3 | Material AI configuration change detected | Prior authorization requires reassessment | Review | Only after `alert` is `true` (i.e., after at least one successful trigger) |

The audit event written by a trigger always reads type `MONITOR`, description "Material
model/configuration change detected," outcome `REVIEW` — a fixed string distinct from (though
similarly worded to) the API response's `description` field, "Model configuration changed;
governance reassessment required."

## 11. Current implementation limitations

**This is the most important section of this document.** Read it before assuming any automated
capability exists:

- **This is a manual button, not a detector.** Every "signal" on this screen is either hardcoded
  UI content or the single deterministic result of the user clicking "Simulate model change."
  Nothing is observed, measured, polled, or compared against any real or synthetic system state.
- **No telemetry or APM integration exists anywhere in this repository.** There is no metrics
  pipeline, no log-shipping, no model-registry webhook, no configuration-drift detector, and no
  scheduled job of any kind that could call this endpoint on its own.
- **Nothing ever resets the alert back to `false`.** Once triggered (in a given server process
  lifetime), `alertRaised` stays `true` until the server restarts — there is no "acknowledge,"
  "resolve," or "clear" action on this screen or anywhere in the backend.
- **No idempotency or rate limiting.** Clicking the button repeatedly appends a new, identical
  `MONITOR` audit event every single time, unbounded.
- **GAP-008 (state/audit non-atomicity) is OPEN, accepted for deferral — not resolved.** See
  [technical-design.md §12](./technical-design.md#12-audit-behavior-and-gap-008-in-full-detail).
- **Material-change detection is a stated target invariant that is not implemented here.**
  CLAUDE.md names "material change invalidates prior authorization" as a hard invariant for the
  product direction; this screen demonstrates the *presentation* of such an event, not the
  detection logic the invariant actually requires.

## 12. Related modules

- [Risk & Controls](../04-risk-controls/README.md) — the kind of control findings this screen's
  signal rows illustrate; no code path connects the two modules today.
- [Audit Trail](../10-audit-trail/README.md) — every trigger writes one `MONITOR` event there;
  the "Inspect audit trail →" banner is the one navigational hand-off from this screen.

## 13. FAQ

**Does this automatically detect real model or configuration changes?**
No. It is a manual simulation. Clicking "⚡ Simulate model change" always produces the same fixed
result regardless of whether anything about any system actually changed.

**What does the alert description mean — "governance reassessment required"?**
It is a label describing what a human should do next (re-run a reassessment), not a record that a
reassessment actually ran. No reassessment logic executes anywhere in this codebase as a result
of this trigger.

**If I click the button twice, does anything different happen the second time?**
No new state is introduced — `alertRaised` was already `true` — but a second, identical audit
event is still appended. There is no deduplication.

**Can I clear or acknowledge the alert once it is raised?**
No. There is no action anywhere in the product that sets `alertRaised` back to `false` short of
restarting the backend process (which resets all in-memory state).

**Does triggering this screen approve or deny anything?**
No. It only raises a signal and writes an audit event. No governance decision (block/hold/allow)
is made by this screen.

## 14. Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| Button stays on "Simulating…" and nothing happens | Network request still in flight, or the backend is unreachable | Wait briefly; if it persists, check that the demo backend process is running |
| `monitorError` banner appears | Network failure, non-2xx HTTP status, or an unparseable response | Confirm the backend is running and reachable; this is not a validation error — none exists for this endpoint |
| Clicking the button repeatedly does nothing visibly new after the first click | Expected — the third alert row and KPI bump already happened on the first success; subsequent clicks only add invisible duplicate audit events | No fix needed; see Section 11 |
| "Open signals" KPI never goes back to `02` | Expected — nothing in the product resets `alertRaised` to `false` | No fix needed; restart the backend process to reset all in-memory demo state |
| Clicking the bell icon shows a different count than expected | The badge reflects the same `alert` boolean as this screen's KPI, not a separate count | Confirm whether a trigger has already succeeded in this session |

---
Last verified against source: 2026-11-21.
