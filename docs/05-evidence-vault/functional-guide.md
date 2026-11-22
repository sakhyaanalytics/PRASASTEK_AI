# Evidence Vault — Functional Guide

Covers the `evidence` screen of the PRASASTEK AI synthetic governance demo
([`src/App.tsx`](../../src/App.tsx), `page==='evidence'` render block,
[`src/App.tsx:116`](../../src/App.tsx#L116)). Every claim below is checked against that file,
[`server/data.mjs`](../../server/data.mjs), [`GAP_REGISTER.md`](../../GAP_REGISTER.md), and
[`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md).

## 1. Purpose and business value

Governance decisions (risk gates, deployment authorization, approval) are only as trustworthy as
the evidence behind them — a model card, an access-control test, a fairness evaluation. Evidence
traceability matters because a governance program that cannot show *what* evidence exists, *who*
it belongs to, and *whether it is still valid* cannot credibly claim the controls it asserts.

This screen demonstrates that traceability idea for stakeholder review: a register of evidence
records, each linked to a system and a control, each carrying a status. It is explicitly a
**display demonstration**, not a working evidence-admission system — see Section 11.

## 2. User roles

| Persona | Label in UI | What they can do here |
|---|---|---|
| `grc` | GRC Analyst | Default/primary viewer; browses the register, tries "Inspect" |
| `owner` | Business Owner | Views the register; conceptually the party who would supply evidence |
| `approver` | Independent Approver | Views the register; this screen plays no role in the actual approval decision (see Section 8) |
| `auditor` | Auditor (read only) | Views the register; no persona has any additional write capability here — the screen is read-only for everyone |

Source: `personaLabel` map, [`src/App.tsx:63`](../../src/App.tsx#L63); `NAV`,
[`src/App.tsx:52`](../../src/App.tsx#L52).

## 3. Feature overview

- A mini-KPI strip summarizing the register (counts of total/Verified/Review/Expired records).
- A scrollable list of evidence rows, each showing a file-type icon, name, ID, owning system,
  control ID, a status badge, and an "Inspect" action.
- An "＋ Add evidence" header action.
- An info strip disclosing what production evidence admission would require.

## 4. Navigation / UI actions

| Element | Behavior |
|---|---|
| Left nav → "Evidence Vault" (▤) | Navigates to this screen (`go('evidence')`) |
| Mini-KPI strip | Four hardcoded counts: `04` Registered artifacts, `02` Verified, `01` Needs review, `01` Expired — literal text in [`src/App.tsx:116`](../../src/App.tsx#L116), **not computed** from the `evidence` array at render time |
| "Inspect" (per row) | Shows a toast: *"Synthetic evidence only — no file scanned or admitted"*. No navigation, no state change, no API call. |
| "＋ Add evidence" (header) | Shows a toast: *"Uploads will use S3 quarantine and malware admission gates in the connected implementation"*. No file picker, no upload, no state change, no API call. |
| Info strip (bottom) | Static text: *"Production evidence admission requires object hashing, malware inspection, provenance, classification, and independent verification."* |

Both buttons call the same `inform(message)` toast helper used across the app
([`src/App.tsx:74`](../../src/App.tsx#L74)) — a 4.5-second auto-dismissing notice, nothing more.

## 5. Step-by-step workflows

**Workflow A — view the evidence register**
1. Click "Evidence Vault" in the left nav.
2. The four fixture rows render immediately (from local state, pre-populated from `EVIDENCE`, and
   possibly replaced by the `/api/state` response once it resolves — both sources contain the same
   four records today).
3. Nothing further happens; there is no pagination, sort, search, or filter control on this screen.

**Workflow B — attempt to inspect a record**
1. Click "Inspect" on any row (e.g., `EV-121`, the Expired fairness evaluation).
2. A toast reads *"Synthetic evidence only — no file scanned or admitted"*.
3. **What actually happens:** nothing persists. No file is opened, downloaded, hashed, or scanned.
   No audit event is written. The row's status is unchanged.

**Workflow C — attempt to add evidence**
1. Click "＋ Add evidence" at the top of the screen.
2. A toast reads *"Uploads will use S3 quarantine and malware admission gates in the connected
   implementation"*.
3. **What actually happens:** nothing persists. No file picker opens. No record is added to the
   register, the mini-KPI counts, or the backend. No audit event is written.

## 6. Field and status meanings

| Field | Meaning |
|---|---|
| `id` | Evidence record identifier (e.g., `EV-102`) |
| `name` | Human-readable evidence artifact name (e.g., "Customer Support Model Card") |
| `system` | The AI system ID this evidence supports (e.g., `AI-001`) — cross-references the AI Registry |
| `control` | The control ID this evidence is claimed to satisfy (e.g., `AI-DOC-01`) — cross-references the Risk & Controls catalogue |
| `type` | File type label shown in the row's icon (`PDF`, `CSV`) — display only, not a validated MIME type |
| `status` | One of `Verified`, `Review`, `Expired` (see below) |

| Status | Shown meaning | What it actually changes in the system |
|---|---|---|
| `Verified` | Evidence has been checked and is current | Nothing — purely a display badge |
| `Review` | Evidence needs human review | Nothing — purely a display badge |
| `Expired` | Evidence is out of date | Nothing — purely a display badge; **no decision excludes this record** |

## 7. Business rules and validation

**None are enforced today.** There is no rule anywhere in this codebase that:
- Rejects an "Expired" or "Review" record from being displayed, counted, or referenced.
- Requires a `type`, `control`, or `system` value to be valid before a record is shown.
- Validates file content, size, hash, or malware status (no file is ever actually submitted).
- Expires a record automatically based on a date (there is no date field on an `Evidence` record
  at all — `status` is a static string set once in the fixture).

The only "validation" that exists is TypeScript's compile-time shape check on the `Evidence` type
([`src/App.tsx:24`](../../src/App.tsx#L24)) — a structural guarantee that the fixture objects have
the right fields, not a business rule.

## 8. Governance decisions and approval rules

**None are made on this screen, and — critically — evidence status is not currently consulted by
any other governance decision in this codebase either.** Specifically:

- `riskEvaluationService.evaluateSystemRisk` (used by the [Risk & Controls](../04-risk-controls/README.md)
  screen) never reads the `evidence` array.
- `approvalGovernanceService.submitApprovalReview` (used by the [Approval Inbox](../06-approval-inbox/README.md)
  screen) never reads the `evidence` array.

This means an `Expired` evidence record — `EV-121` in the current fixtures — has **no effect** on
whether its associated system (`AI-003`) can be risk-assessed or approved. This is a direct,
disclosed gap against [`CLAUDE.md`](../../CLAUDE.md)'s hard invariant "unscanned, expired or
quarantined evidence inadmissible." See [GAP-003](../../GAP_REGISTER.md) and
[ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md) for the proposed (not implemented)
remediation. Do not read this screen's status badges as having any enforcement effect elsewhere in
the product.

## 9. Error / empty / exception states

- **Empty state:** none observed or reachable — the fixture array always has four entries, and
  there is no delete/filter action that could reduce it to zero in the UI.
- **Error state:** none — "Inspect" and "Add evidence" never call an API, so there is no network
  error, validation error, or failure toast specific to this screen.
- **Loading state:** the screen renders synchronously from local fixture state; the backend
  `/api/state` call that may later replace `evidence` happens silently in the background
  ([`src/App.tsx:64`](../../src/App.tsx#L64)) with no loading indicator on this screen specifically.

## 10. Realistic synthetic examples

The four hardcoded records ([`src/App.tsx:41-46`](../../src/App.tsx#L41-L46),
[`server/data.mjs:6-11`](../../server/data.mjs#L6-L11)):

| ID | Name | System | Control | Status | Type |
|---|---|---|---|---|---|
| `EV-102` | Customer Support Model Card | `AI-001` | `AI-DOC-01` | Verified | PDF |
| `EV-108` | RAG Source Permission Test | `AI-001` | `RAG-ACL-02` | Verified | CSV |
| `EV-115` | Claims Tool Authorization Results | `AI-002` | `AGT-AUTH-01` | Review | PDF |
| `EV-121` | HR Fairness Evaluation | `AI-003` | `AI-FAIR-03` | **Expired** | PDF |

`EV-121` is the deliberate example of the unenforced invariant: it is `Expired`, it supports a
`Critical`-risk, `Blocked` system (`AI-003`, per the AI Registry fixtures), and yet nothing in the
code treats its expiry as disqualifying anything.

## 11. Current implementation limitations

This is the most important section of this guide — read it in full before describing this module
as "working" in any leadership-facing material.

- **No admission pipeline exists.** There is no upload endpoint, no file storage, no hashing, no
  malware/virus scanning, and no quarantine state machine anywhere in this repository. The "Add
  evidence" button's toast describes a future S3-backed implementation that does not exist today.
- **No inspection exists.** "Inspect" never opens, downloads, or renders any file — there is no file
  behind any record to inspect.
- **Evidence status is cosmetic.** `Verified`/`Review`/`Expired` are static strings with no
  underlying check, expiry date, or re-verification process.
- **No decision consults evidence.** This is the gap that matters most under
  [`CLAUDE.md`](../../CLAUDE.md)'s hard invariants: risk evaluation and approval both ignore the
  `evidence` array entirely. An expired or unscanned record cannot currently block anything,
  because nothing looks at it.
- **No persistence.** The register lives in React state (seeded from a hardcoded array) and,
  optionally, the demo backend's in-memory `/api/state` response — both reset on reload/restart.
  Nothing a user does on this screen is saved anywhere.
- **No audit trail.** Clicking "Inspect" or "Add evidence" writes no audit event — unlike most
  other action buttons in this app (risk evaluation, agent actions, approvals, monitoring triggers
  all call `log(...)`; this screen's two buttons do not).
- **Mini-KPI counts are hardcoded**, not computed from the live `evidence` array — if the array
  ever changed shape, these four numbers would not update to match.

## 12. Related modules

- [AI Registry](../03-ai-registry/README.md) — owns the `system` IDs each evidence record
  references, and shows its own separate, unrelated evidence-completion percentage.
- [Risk & Controls](../04-risk-controls/README.md) — shows the same four control IDs and status
  badges in its "Control catalogue" panel, but does not read this screen's data or vice versa.
- [Approval Inbox](../06-approval-inbox/README.md) — makes approval decisions without consulting
  evidence status (Section 8).

## 13. FAQ

**Does an Expired evidence record block approval?**
No. Today, nothing in the approval or risk-evaluation code checks evidence status at all, so an
`Expired` record (like `EV-121`) has no effect on whether its system can be approved.

**Can I upload a real file here?**
No. "Add evidence" is a stub toast; no file picker, upload endpoint, or storage exists.

**What does "Inspect" actually show me?**
A toast message only. There is no file to inspect — no document viewer, download, or detail panel.

**Why does the mini-KPI strip always say "04 / 02 / 01 / 01"?**
Those four numbers are literal text in the component, not a computed aggregate of the `evidence`
array. They happen to match the four current fixtures but would not automatically update if the
fixtures changed.

**Is this the same as the evidence-completion percentage on the AI Registry screen?**
No. That percentage is a separate, independent static field on each `System` fixture — it is not
computed from, or linked to, the records shown on this screen.

**Will a future version actually enforce "unscanned/expired/quarantined evidence inadmissible"?**
That is the explicit target of [ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md),
which is approved as architecture *direction* only. No implementation, budget, or milestone has
been assigned yet.

## 14. Troubleshooting

| Symptom | Explanation |
|---|---|
| "Inspect" does nothing but show a toast | Expected — this is a stub, by design, for this demo phase (GAP-003). |
| "Add evidence" does nothing but show a toast | Expected — same stub pattern; no upload path exists. |
| An Expired record doesn't seem to affect anything elsewhere in the app | Expected and disclosed — see Section 8; no decision path consults evidence status. |
| The mini-KPI numbers don't match after I imagine adding/removing a record | Expected — those counts are hardcoded text, not a live computation. |
| No audit entry appears after clicking Inspect/Add evidence | Expected — neither action calls `log(...)`; this screen writes no audit events. |

---

Last verified against source: 2026-11-21.
