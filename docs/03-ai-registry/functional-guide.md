# AI Registry — Functional Guide

## 1. Purpose and business value

The AI Registry is a single-screen, read-only inventory of the AI systems an organization
claims to operate. In this synthetic demo it shows three hardcoded example systems and lets a
user search/filter them client-side. Its business value is illustrative: it demonstrates what an
AI inventory view could look like (name, owner, risk tier, authorization status, evidence
coverage) so stakeholders can evaluate the concept — it does not implement a working registry.

## 2. Intended user roles

Selected from the "Demo persona" picker (top-right of every screen):

- **GRC Analyst** (`grc`) — primary intended user; browses the inventory, drills into risk review.
- **Business Owner** (`owner`) — would view systems they own.
- **Independent Approver** (`approver`) — can view; approval itself happens in Approval Inbox.
- **Auditor (read only)** (`auditor`) — can view; this screen is read-only for every persona.

No persona unlocks additional actions on this screen — the table and the stub "Register AI
system" button behave identically for all four.

## 3. Feature overview

- A table of registered AI systems with columns: AI System (name/id/type), Business Owner,
  Risk Tier, Authorization, Evidence (percentage meter), and a per-row "Review →" action.
- A free-text search box (by system name, owner, or id).
- A status filter dropdown: All / Approved / Review / Blocked.
- A record count and data-source line ("N records · from the local synthetic demo API" or
  "browser fallback inventory (backend data unavailable)").
- A disabled-in-effect "＋ Register AI system" button (it runs, but only shows a toast).

## 4. Navigation and available UI actions

| Action | Effect |
|---|---|
| Click "AI Registry" in the left nav | Opens this screen |
| Type in the search box | Filters the visible rows client-side |
| Change the status dropdown | Filters the visible rows client-side |
| Click "＋ Register AI system" | Shows a toast: "Registration form is planned for the connected backend." No data changes. |
| Click "Review →" on a row | Navigates to the Risk & Controls screen and starts a real risk evaluation call for that system |

## 5. Step-by-step user workflows

**Find a system by owner**
1. Open AI Registry.
2. Type the owner's name (e.g. "Avery") into the search box.
3. The table narrows to rows where the combined name+owner+id string contains the text, case-insensitively.

**Filter by status**
1. Open AI Registry.
2. Choose a value from the status dropdown (e.g. "Blocked").
3. Only systems with that exact `status` value remain visible. Combine with search text for a
   further narrowing (both conditions apply together, not either/or).

**Attempt to register a new system and see the current limitation**
1. Open AI Registry.
2. Click "＋ Register AI system".
3. A toast reading "Registration form is planned for the connected backend" appears for a few
   seconds, then disappears. No form opens, nothing is saved, and the table is unchanged. This is
   the expected, documented behavior (GAP-002) — not a bug to report.

## 6. Field definitions

| Field | Meaning | Values seen |
|---|---|---|
| AI System | Name, id, and type of the system | e.g. "Customer Support RAG", `AI-001`, "RAG Application" |
| Business Owner | Person accountable for the system in the demo data | e.g. "Maya Chen" |
| Risk Tier | Fixture-assigned risk category | Medium / High / Critical |
| Authorization (status) | Fixture-assigned governance status | Approved / Review / Blocked |
| Evidence | A percentage meter, static per system | 100% / 75% / 50% in the shipped fixtures |

Status meanings as used by this demo's fixture data only (no server-side rule enforces these
here — see Section 7):
- **Approved** — shown with a positive badge; implies the demo considers the system cleared.
- **Review** — shown with a caution badge; implies open governance work.
- **Blocked** — shown with a negative badge; implies the system is not authorized.

## 7. Business rules and validation behavior

None are enforced by this screen or by any backend route behind it. Specifically:
- The search/filter logic is pure client-side JavaScript over whatever `systems` array is
  currently in memory — it validates nothing and calls no API.
- There is no server-side validation because there is no write request to validate: clicking
  "Register AI system" never reaches the backend.
- Risk tier, authorization status, and evidence percentage are fixed values from the fixture
  data; nothing on this screen recomputes or checks them.

## 8. Governance decisions and approval rules

None are made on this screen. Risk gating happens in the Risk & Controls module (triggered by
"Review →"), and authorization approval happens in the Approval Inbox module. This screen only
displays the outcome fields (`risk`, `status`) that those other processes assign in the fixture
data.

## 9. Error, empty, and exception states

- **No matches:** if the search text and status filter together exclude every row, the panel
  shows the empty state `<Empty text="No systems match these filters"/>` instead of a table.
- **Backend unavailable:** if the initial `GET /api/state` call fails or returns an unexpected
  shape, the screen keeps working against the local hardcoded fixture and the record-count line
  reads "browser fallback inventory (backend data unavailable)" instead of "from the local
  synthetic demo API." No error dialog blocks the screen.

## 10. Realistic synthetic examples

The three fixture systems shipped with the demo (identical in [`src/App.tsx`](../../src/App.tsx)
and [`server/data.mjs`](../../server/data.mjs), with minor purpose-text wording differences):

| ID | Name | Owner | Type | Model | Risk | Status | Evidence |
|---|---|---|---|---|---|---|---|
| AI-001 | Customer Support RAG | Maya Chen | RAG Application | Claude via Bedrock | Medium | Approved | 100% |
| AI-002 | Claims Decision Agent | Avery Lewis | Agentic AI | Claude via Bedrock | High | Review | 75% |
| AI-003 | HR Screening Copilot | Jordan Patel | Generative AI | Synthetic model | Critical | Blocked | 50% |

## 11. Current implementation limitations

- **GAP-002** (see [`GAP_REGISTER.md`](../../GAP_REGISTER.md)): "Register AI system" is a UI
  stub — no backend endpoint, no persistence, no write path at all. Accepted as an in-scope
  limitation for the current demo, not a defect.
- No create, edit, delete, or versioning of systems exists anywhere in the product.
- No real AI inventory, ownership workflow, or dependency tracking exists; everything is three
  hardcoded rows.
- Search and filter only ever operate on whatever array is already in memory (API result or
  local fixture) — there is no server-side search endpoint.

## 12. Related modules

- [Risk & Controls](../04-risk-controls/README.md) — reached via "Review →"; runs the real
  three-gate risk evaluation for the selected system.
- [Evidence Vault](../05-evidence-vault/README.md) — owns the underlying evidence records that
  the Evidence percentage here is meant to represent (the percentage itself is a static fixture
  field, not computed from the Evidence Vault's records).

## 13. FAQ

**Can I add a new AI system?**
No. The "＋ Register AI system" button only shows a toast saying the form is planned for a
future connected backend. Nothing is created or saved.

**Can I edit an existing system's owner or risk tier?**
No. There is no edit action anywhere on this screen.

**Why does the owner/risk/status data never change?**
It is hardcoded fixture data (three rows), either served by the demo backend's `GET /api/state`
or, if that call fails, a local copy in the browser. Neither path supports writes.

**What does "Review →" actually do?**
It navigates to the Risk & Controls screen and triggers a real call to
`/api/risk/evaluate` for that system — this is the one real backend interaction connected to
this screen's rows.

**Why does my search sometimes find nothing even though I can see the system in the list elsewhere (e.g. Overview)?**
See the troubleshooting entry below.

## 14. Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| Search finds nothing | The status filter dropdown is narrowing results too | Reset the status filter to "All" before searching |
| Search finds nothing (2) | Typo or search targets a field not indexed | Search only matches system name, owner, or id — not purpose, type, or model |
| Record count line says "browser fallback inventory" | The initial `/api/state` call failed or returned an unexpected shape | This is expected when the demo backend is not running; the table still works against local fixture data |
| "Register AI system" seems to do nothing useful | Expected — GAP-002, UI stub only | No fix needed; this is documented, accepted demo scope |

---
Last verified against source: 2026-11-21.
