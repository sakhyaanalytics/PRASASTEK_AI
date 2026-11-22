# Approval Inbox — Functional Guide

> **Prerequisite:** switch the "Demo persona" picker (top-right) to **Independent Approver**
> before Approve/Reject will have any effect — see Section 5.

## 1. Purpose and business value

Approval Inbox demonstrates the human-accountability checkpoint that governance frameworks
require before a consequential AI system goes live: an independent person, distinct from whoever
built or proposed the system, must explicitly accept the risk. In this synthetic demo there is a
single hardcoded pending item — **AI-002 Claims Decision Agent** — and the entire decision is a
client-supplied `role`/`approve` pair sent to `POST /api/approval`. Its business value is
illustrative: it shows stakeholders what a "someone has to say yes" control point looks like in
an AI governance product, and lets a reviewer exercise the approve/reject branch and see the
resulting audit entry. It does **not** implement real independent authorization — see Section 11.

## 2. Intended user roles

Selected from the "Demo persona" picker (top-right of every screen, `personaLabel` map in
[`src/App.tsx:63`](../../src/App.tsx#L63)):

- **GRC Analyst** (`grc`) — per the on-screen separation-of-duties policy text, "validates
  evidence and controls." Can view this screen but cannot submit a decision here.
- **Independent Approver** (`approver`) — per the same policy text, "accepts eligible
  deployment." The **only** role value `POST /api/approval` accepts; must be selected before
  Approve demo / Reject has any effect.
- **Business Owner** (`owner`) — per the policy text, "proposes and documents use." Can view;
  cannot submit a decision here.
- **Auditor (read only)** (`auditor`) — per the policy text, "can read the decision trail, not
  change it." Can view; cannot submit a decision here.

The exact separation-of-duties text rendered on this screen
([`src/App.tsx:117`](../../src/App.tsx#L117), inside the `cc-rules` block) is:

> ● Business owner proposes and documents use
> ● GRC analyst validates evidence and controls
> ● Independent approver accepts eligible deployment
> ● Auditor can read the decision trail, not change it

This is **policy copy displayed to the viewer**, not an enforced rule. See Section 7 for exactly
what is and is not checked server-side.

## 3. Feature overview

- A single pending-item card ("Claims Decision Agent") showing the current approval status
  badge, the system under review (AI-002, Agentic AI, High risk, 75% evidence completion), the
  proposed action, and a named open critical finding.
- Two action buttons: **Reject** and **Approve demo**.
- A fine-print reminder: "Switch persona to Independent Approver. Real approval requires verified
  identity, SoD and signed records."
- A separate "Approval policy" panel showing the four-role separation-of-duties text and the
  currently active demo persona label.
- An inline error strip (`approvalError`) shown above both panels when the last submission
  failed.

## 4. Navigation and available UI actions

| Action | Effect |
|---|---|
| Click "Approval Inbox" in the left nav | Opens this screen. A small `1` badge appears next to the nav label while `approval==='PENDING'`. |
| Change "Demo persona" to Independent Approver | Required before Approve/Reject can succeed — see Section 5. |
| Click "Reject" | Calls `POST /api/approval` with `{ role: persona, approve: false }` |
| Click "Approve demo" | Calls `POST /api/approval` with `{ role: persona, approve: true }` |

Both buttons are disabled while a submission is in flight (`approvalBusy`) and read "Submitting…"
during that window ([`src/App.tsx:99`](../../src/App.tsx#L99), [`src/App.tsx:117`](../../src/App.tsx#L117)).

## 5. Step-by-step user workflows

**Approve the pending item**
1. Open Approval Inbox.
2. Change the "Demo persona" picker (top-right) to **Independent Approver**. A toast confirms
   "Now viewing as Independent Approver."
3. Review the AI-002 pending-item card.
4. Click **Approve demo**.
5. The status badge changes to `APPROVED_DEMO`, a toast reads "Review completed: APPROVED_DEMO,"
   and exactly one `APPROVAL` audit event (outcome `ALLOWED`) is added to the Audit Trail.

**Reject the pending item**
1. Steps 1–3 as above.
2. Click **Reject**.
3. The status badge changes to `REJECTED`, a toast reads "Review completed: REJECTED," and
   exactly one `APPROVAL` audit event (outcome `DENIED`) is added.

**Attempt to act without the correct persona**
1. Open Approval Inbox while the persona picker is set to anything other than Independent
   Approver (the default on load is GRC Analyst).
2. Click either button.
3. Nothing is sent to the backend: a client-side guard
   (`if(persona!=='approver'){inform('Select Independent Approver to review');return}`,
   [`src/App.tsx:99`](../../src/App.tsx#L99)) short-circuits the call and shows a toast asking the
   viewer to select Independent Approver. The status is unchanged.

## 6. Field and status meanings

| Status value | Meaning |
|---|---|
| `PENDING` | No authorized review has been submitted yet (or the server process has restarted, resetting the in-memory store). |
| `APPROVED_DEMO` | The last authorized submission had `approve === true`. |
| `REJECTED` | The last authorized submission had `approve` anything other than strict `true` (including `false`, missing, or a truthy non-boolean value). |

The `_DEMO` suffix on the approved status is deliberate labeling: it is not meant to be read as a
production-grade approval record.

## 7. Business rules and validation behavior

- **Role gate (fail-closed):** only `role === 'approver'` (strict string equality) may produce an
  authorized outcome. Any other value — missing, `'business-owner'`, `'grc-analyst'`,
  `'auditor'`, or any other string — is rejected with HTTP 403 before any state or audit write
  occurs.
- **Decision rule:** `approve === true` (strict boolean) → `APPROVED_DEMO`; anything else
  (`false`, missing, `'true'`, `1`, `[]`, `{}`) → `REJECTED`. There is no partial or "needs more
  information" outcome.
- **No idempotency guard:** repeated authorized submissions always overwrite the current status —
  the *last* call wins. Submitting `approve:true` then `approve:false` leaves the final state at
  `REJECTED`, with no record that an approval briefly existed in between beyond the two separate
  audit events.
- **No role-identity verification:** `role` is read directly off the unauthenticated request body
  (`persona`, the value currently selected in the UI picker); nothing ties it to a signed-in
  user, a session, or a token.
- **No separation-of-duties enforcement:** nothing checks that the approver is a different
  principal from whoever proposed or owns AI-002 — any caller who sets `role:'approver'` can
  approve or reject, regardless of who "owns" the item on screen.
- **No version/policy/evidence binding:** the decision records only a status string; it is not
  bound to a specific system version, policy snapshot, or evidence snapshot.

## 8. Governance decisions and approval rules

This screen **is** the human-decision gate for AI-002's deployment authorization in the demo's
three-gate model (see [Risk & Controls](../04-risk-controls/README.md) gate 03, "Deployment
authorization"). It is the only place in the product where a governance "approve or reject" verb
is recorded against a named system. It is demo-only and carries **no legal or compliance weight**:
the `_DEMO` status suffix, the fine-print disclosure on screen, and the complete absence of
identity verification all exist specifically so this decision cannot be mistaken for a real
authorization record. No downstream system consults `approvalStatus` to actually gate deployment
of anything; it only drives this screen's badge and the Overview "Awaiting review" counter.

## 9. Error, empty, and exception states

- **Wrong/missing persona:** clicking either button while `persona !== 'approver'` never reaches
  the network; a toast reads "Select Independent Approver to review." (Section 5.)
- **403 from the backend** (possible if a request is crafted outside the UI's own guard, e.g. via
  a direct API call with an invalid role): the UI's generic HTTP-failure handling applies — the
  `approvalError` strip and toast show "The approval request was rejected. No approval decision
  was recorded." (the UI does not surface the backend's literal `"Independent approver role
  required"` message; see
  [technical-design.md](./technical-design.md#10-error-handling)). The status badge and audit trail
  are unchanged, matching the backend's guarantee that a 403 never mutates state.
- **Network/backend unreachable:** "Could not reach the approval service. No approval decision
  was recorded."
- **Malformed/unexpected success response:** "The approval service returned an unexpected
  response. No approval decision was recorded." The displayed status never changes unless a
  structurally valid `{approvalStatus:'APPROVED_DEMO'|'REJECTED'}` body was actually received.
- **No empty state exists** for this screen: there is exactly one pending item, always rendered;
  there is no "no items to review" case because the fixture never varies.

## 10. Realistic synthetic examples

The single hardcoded pending item ([`src/App.tsx:117`](../../src/App.tsx#L117)):

| Field | Value |
|---|---|
| System | AI-002 — Claims Decision Agent |
| System type / risk | Agentic AI · High risk |
| Evidence completion | 75% |
| Proposed action | "Authorize synthetic agent pilot" |
| Critical finding | "Tool authorization test requires review" |

This is the same AI-002 system shown with risk tier "High" and status "Review" in the
[AI Registry](../03-ai-registry/README.md) fixture table — the Approval Inbox card is a separate,
independently hardcoded description of the same system id, not data pulled live from the
registry or the Risk & Controls assessment.

## 11. Current implementation limitations

- **No real identity.** `role` is an unauthenticated string the client sends; anyone who can call
  the API, or simply switch the UI's persona picker, can act as the Independent Approver.
- **No separation-of-duties enforcement.** The system does not verify the approver is a different
  principal from whoever proposed or owns the system under review — self-approval is not
  technically prevented, only discouraged by on-screen policy text.
- **No version/policy/evidence-snapshot binding.** The decision is a bare status string, not tied
  to a specific system version, policy version, or evidence state at the time of decision.
- **No idempotency guard.** The last authorized submission always wins; there is no "already
  decided, cannot resubmit" protection.
- **GAP-007 — approval/audit atomicity risk (open, accepted-for-deferral).** The status write and
  the audit write are two separate, non-transactional steps; if the audit write fails after the
  status write already succeeded, the status changes with no corresponding audit record. See
  [technical-design.md](./technical-design.md#11-audit-behavior-and-the-gap-007-atomicity-issue) and
  [workflows.md](./workflows.md) for the full detail and a diagram of this specific risk.
- **No durable or signed record.** The approval status is a single in-memory value; it resets to
  `PENDING` on every server restart and has no tamper-evidence of any kind.

## 12. Related modules

- [Risk & Controls](../04-risk-controls/README.md) — evaluates and explains AI-002's eligibility;
  does not itself grant the authorization recorded here.
- [Agent Actions](../08-agent-actions/README.md) — a separate approver-gated decision
  (`POST /api/agent/resolve`) over a different pending item (a mock refund proposal), sharing the
  same unauthenticated-role pattern and the same state-before-audit ordering risk (GAP-007's
  sibling finding in the agent workflow).
- Audit Trail (`audit` nav screen) — displays the `APPROVAL` event this screen writes on every
  authorized decision.

## 13. FAQ

**Why can't I approve or reject anything?**
The persona picker (top-right) is probably not set to "Independent Approver." Switch it, then
retry — see Section 5.

**Does clicking "Approve demo" actually authorize AI-002 for production?**
No. This is a synthetic demonstration with no legal or compliance weight. The `_DEMO` suffix, the
on-screen fine print, and the complete lack of identity verification are deliberate signals that
this is not a real authorization record.

**Can the same person propose AI-002 and then approve it themselves?**
Nothing technically prevents it. The on-screen separation-of-duties text describes the intended
policy, but no server-side check verifies the approver is a different person from the proposer.

**If I approve and then reject, what's the final state?**
Whichever call was submitted last. There is no idempotency guard — the last authorized submission
always overwrites the current status.

**Is there more than one item to review?**
No. There is exactly one hardcoded pending item (AI-002) in this demo.

## 14. Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| Approve/Reject buttons do nothing | Persona is not set to Independent Approver | Switch the "Demo persona" picker to Independent Approver, then retry |
| Toast says "Select Independent Approver to review" | Same as above | Same as above — this is expected client-side behavior, not a bug |
| Error strip reads "The approval request was rejected. No approval decision was recorded." | A 403 (or other HTTP rejection) was returned by the backend | Confirm the persona picker is actually on Independent Approver before retrying; this message is generic and does not distinguish a 403 from other HTTP failures |
| Status badge shows `PENDING` after a page reload | The demo backend process restarted, resetting its in-memory store | Expected — no persistence exists; re-submit the decision |
| Approving then rejecting leaves the item "REJECTED" | No idempotency guard; last call wins | Expected behavior, not a bug — see Section 7 |

---
Last verified against source: 2026-11-21.
