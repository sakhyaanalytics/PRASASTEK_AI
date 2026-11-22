# Audit Trail — Functional Guide

## 1. Purpose and business value

Audit Trail lets a reviewer reconstruct who did what, which rule was used, and why a demo
decision was made, across every other governance screen — without visiting each screen
separately. It is the aggregation point for RISK, AGENT, RAG, APPROVAL, and MONITOR events; it
has no governance decision logic of its own. In this demo the "ledger" is a plain in-memory
array rendered as a table, with a client-side JSON export — it demonstrates the *shape* of a
who-did-what-and-why evidentiary trail, not a working compliance ledger. See
[README.md](./README.md) for why this module has no audit logic of its own.

## 2. User roles

| Persona (`persona` state) | Label shown in UI | What they can do here |
|---|---|---|
| `grc` | GRC Analyst | View the full ledger; export |
| `owner` | Business Owner | View the full ledger; export |
| `approver` | Independent Approver | View the full ledger; export |
| `auditor` | Auditor (read only) | View the full ledger; export — the screen is already read-only for everyone, so this persona's label describes its intended role, not a UI gate unique to this screen |

Source: `personaLabel` map, [`src/App.tsx:63`](../../src/App.tsx#L63); the `page==='audit'`
render block has no `persona` check of its own.

## 3. Feature overview

| Feature | What it is |
|---|---|
| Event ledger table | A table of every audit event currently held in client state — `EVENT` id, `DESCRIPTION` (plus type, policy version label, and provenance), `RESULT` badge, `TIMESTAMP`. Source: `audit.map(...)`, [`src/App.tsx:121`](../../src/App.tsx#L121). |
| "Export synthetic JSON" | A button that performs a client-side `Blob` download of the current `systems`, `evidence`, `audit`, and `approvalStatus` state, plus a literal non-compliance `warning` string. Source: `exportAudit`, [`src/App.tsx:101`](../../src/App.tsx#L101). |

There is no separate "backend export" the UI calls for this button — `exportAudit` builds its
own payload client-side from state already in memory; it does not call
`GET /api/audit/export` (see [technical-design.md §4](./technical-design.md#4-backend-routes-and-api-contract)
for how that separate backend route relates).

## 4. Navigation and UI actions

| Action | Where | Effect |
|---|---|---|
| "Audit Trail" nav item | Left sidebar, `≡` icon | Navigates to `page==='audit'` |
| "↓ Export synthetic JSON" | Page header action button | Calls `exportAudit()` — builds a JSON payload, triggers a browser file download named `AI_Trust_Demo_Audit.json`, then logs one local `AUDIT` event back into the ledger |
| "View all events →" (Overview screen) | Overview → "Live governance activity" panel | Navigates to this screen |
| "Inspect audit trail →" (Monitoring screen) | Monitoring → banner | Navigates to this screen |

Source: [`src/App.tsx:121`](../../src/App.tsx#L121) (this screen's render block), and the two
cross-screen links at [`src/App.tsx:113`](../../src/App.tsx#L113) and
[`src/App.tsx:120`](../../src/App.tsx#L120).

## 5. Step-by-step workflow

1. **Perform an action elsewhere in the app** — e.g. run a Risk & Controls assessment, submit an
   Approval Inbox review, ask the Governed RAG assistant a restricted question, propose/resolve
   an Agent Action, or trigger a Monitoring alert. Each of these calls the backend, which writes
   one audit event via the shared `log()`/`recordAudit` port
   ([`server/index.mjs:32`](../../server/index.mjs#L32)); the client also mirrors the same action
   into its own `audit` state via its own `log()` helper
   ([`src/App.tsx:71`](../../src/App.tsx#L71)), tagged `source:'local'`.
2. **Return to the Audit Trail screen.** Navigate via the sidebar, or via one of the cross-screen
   "View all events →" / "Inspect audit trail →" links.
3. **See the new event at the top of the table.** Both the backend's `audit` array
   (`unshift`, [`server/index.mjs:32`](../../server/index.mjs#L32)) and the client's local mirror
   (`setAudit(prev=>[newEntry,...prev])`, [`src/App.tsx:71`](../../src/App.tsx#L71)) prepend new
   events, so the most recent action always appears first.
4. **Export the current ledger.** Click "↓ Export synthetic JSON" to download a JSON file of the
   current `systems`, `evidence`, `audit`, and `approvalStatus` state, with the UI's own
   non-compliance warning baked in (see section 11). This export action itself then logs one
   more local `AUDIT` event ("Synthetic evidence package exported").

## 6. Field and status meanings

| Column / field | Meaning |
|---|---|
| `EVENT` (`a.id`) | A synthetic event id, e.g. `EVT-4102`. Backend ids come from a shared counter (`++counter`, starting at `4100`) that the Agent Actions module's decision ids (`DEC-...`) also draw from — see [technical-design.md §11](./technical-design.md#11-audit-behavior). Client-local ids are a random number in the `5000`–`8000` range and are not guaranteed unique against backend ids. |
| `DESCRIPTION` | A short human-readable string describing what happened, e.g. "AI-001 evaluated: ELIGIBLE_FOR_APPROVAL". Below it, in small text: the event `type` (`RISK`/`AGENT`/`RAG`/`APPROVAL`/`MONITOR`/`AUTHZ`/`REGISTRY`/`AUDIT`), a fixed cosmetic label `demo-policy-v1`, and the provenance label described below. |
| `RESULT` badge | `Denied` (outcome `DENIED`), `Allowed` (outcome `ALLOWED`), or `Info` (anything else, including `REVIEW`). |
| `TIMESTAMP` | `formatTime(a.at)` — a locale-formatted rendering of the event's ISO timestamp. |
| Provenance label (small text next to the description) | Distinguishes **where this row's data came from**, not whether it is trustworthy or durable. `classifyAuditSourceLabel` ([`src/stateClient.mjs:114-119`](../../src/stateClient.mjs#L114-L119)) renders: `'api'` → "Backend-supplied synthetic record" (returned by the most recent `GET /api/state` call); `'local'` → "Browser-created local record" (constructed in-browser right after this client's own action completed, not re-fetched from the backend); `'seed'` → "Seeded demonstration record" (one of the hardcoded rows shown before `/state` resolves); anything missing or unrecognized → "Unspecified or unverified record source" — a distinct fourth label, never guessed as `'api'` or `'seed'`. |

The exact comment in [`src/App.tsx:25-31`](../../src/App.tsx#L25-L31) explains this distinction:
> `` `source` records provenance only, not a trust or durability guarantee: 'api' is a synthetic record returned by the demo backend's /state endpoint (not durable, tamper-evident, or compliance-certified); 'local' is a record this client constructed in the browser after its own request completed; 'seed' is one of the hardcoded rows the UI shows before /state resolves. classifyAuditSourceLabel (stateClient.mjs) turns this into UI text and gives a missing/unrecognized value its own "unspecified" label, distinct from both 'api' and 'seed', rather than guessing either. ``

## 7. Business rules and validation

None. This screen performs no validation and makes no governance decision of its own — it is a
read/export surface over state written by other modules. The only "rule" that exists here is
purely cosmetic rendering logic (which badge color/text to show for a given `outcome` string).

## 8. Governance decisions and approval rules

None are made here. Every governance decision rendered on this screen (RISK, AGENT, RAG,
APPROVAL, MONITOR) was made by its own module's domain/application logic before being written
to the shared audit ledger; this screen is the record of those decisions, not a place where new
ones are made. See each module's own functional guide ([README.md §Related modules](./README.md#related-modules))
for its governance rules.

## 9. Error, empty, and exception states

| Condition | What the user sees | Source |
|---|---|---|
| Normal state | The ledger table renders every event currently in `audit` state, newest first | `page==='audit'`, [`src/App.tsx:121`](../../src/App.tsx#L121) |
| `/state` bootstrap has not yet resolved | The three hardcoded `START_AUDIT` seed rows are shown, each labeled "Seeded demonstration record" | [`src/App.tsx:47-51`](../../src/App.tsx#L47-L51), [`src/App.tsx:60`](../../src/App.tsx#L60) |
| `/state` bootstrap fails or returns an invalid payload | The seed rows remain shown (never cleared), since `setAudit` is only called on a classified `'api'` outcome | [`src/App.tsx:64`](../../src/App.tsx#L64) |
| Server restarted since the page loaded | No client-visible error — the next successful `/state` fetch (e.g. a future page reload) would return only the backend's two fresh seed events, replacing whatever was shown before | [server/index.mjs:29](../../server/index.mjs#L29) (GAP-004) |
| Export clicked | No error path exists for `exportAudit` — it is synchronous, client-side, and has no network dependency; it always succeeds and always triggers a browser download | [`src/App.tsx:101`](../../src/App.tsx#L101) |

There is no explicit "no events" empty state in the UI — the table always has at least the
three seed rows or the backend's two seed rows, so an empty `audit` array is not reachable
through normal use.

## 10. Realistic synthetic examples

**The two backend seed events** (present immediately after a server restart, before any action
is taken):

| EVENT | DESCRIPTION | RESULT | Provenance |
|---|---|---|---|
| `EVT-4001` | Restricted RAG source access denied | Denied | api (once `/state` resolves) |
| `EVT-4002` | Customer Support RAG registered | Info | api (once `/state` resolves) |

Source: [`server/index.mjs:29`](../../server/index.mjs#L29).

**A freshly logged local event**, after clicking "↓ Export synthetic JSON":

| EVENT | DESCRIPTION | RESULT | Provenance |
|---|---|---|---|
| `EVT-6417` (random, illustrative) | Synthetic evidence package exported | Info | Browser-created local record |

Source: `log('AUDIT','Synthetic evidence package exported','INFO')`,
[`src/App.tsx:101`](../../src/App.tsx#L101).

## 11. Current implementation limitations

- **Non-durable, in-memory only (GAP-004).** The backend `audit` array is a plain
  process-memory variable; a server restart silently resets it to the two seed events above.
  See [GAP_REGISTER.md](../../GAP_REGISTER.md).
- **Resets on restart.** There is no database, file, or any persistent store behind either the
  backend array or the client's React state.
- **Not tamper-evident.** No hashing, signing, sequence-chaining, or append-only/WORM storage
  exists anywhere in this codebase.
- **The backend export is not a real export mechanism.** `GET /api/audit/export`'s response
  includes this literal warning field, quoted exactly:
  > `"warning": "Synthetic demonstration; not a compliance certification or immutable audit log"`

  Source: [server/index.mjs:45](../../server/index.mjs#L45).
- **The UI's own export is a separate, distinct warning string**, baked into the client-side
  `Blob` payload, quoted exactly:
  > `warning: 'Synthetic UI demonstration; not legal compliance evidence'`

  Source: [`src/App.tsx:101`](../../src/App.tsx#L101). These are two different strings in two
  different places — both real, both quoted here verbatim, neither should be paraphrased as
  stronger than it is.
- **No file is generated by either export.** The backend route returns an inline JSON object
  with no attachment headers; the UI's "export" is a `Blob` constructed and downloaded entirely
  in the browser. Neither is signed or placed in durable storage.

## 12. Related modules

- [Risk & Controls](../04-risk-controls/README.md) — writes `RISK` audit events.
- [Approval Inbox](../06-approval-inbox/README.md) — writes `APPROVAL` audit events on authorized outcomes only.
- [Governed RAG](../07-governed-rag/README.md) — writes `RAG` audit events.
- [Agent Actions](../08-agent-actions/README.md) — writes `AGENT` audit events on propose and on successful resolve.
- Monitoring — writes `MONITOR` audit events on every trigger (no dedicated docs folder exists
  yet; see [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)).

## 13. FAQ

**Is this export legally admissible?**
No — explicitly not. Both the backend and the UI export paths carry their own literal
non-compliance warning string (quoted in section 11). There is no identity verification,
signing, durability, or chain-of-custody behind either.

**Does exporting clear or reset the ledger?**
No. `exportAudit` only reads current state and downloads a snapshot; it then adds one more
"export performed" event to the ledger — it never removes or modifies existing rows.

**Why do some rows say "Backend-supplied synthetic record" and others "Browser-created local record"?**
They describe where that row's data came from, not whether one is more trustworthy than the
other — see section 6 and the exact comment quoted there.

**If two browser tabs are open, will they show the same ledger?**
Only the subset each tab fetched from `GET /api/state` at its own last bootstrap, plus
whatever each tab's own local actions have added. The backend's `audit` array is shared across
tabs/requests, but each tab's React state is an independent snapshot that only resyncs on its
own `/state` call.

## 14. Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| My audit trail is empty — or only shows two old-looking events — after a restart | Expected. The backend `audit` array is in-memory only (GAP-004) and resets to its two seed events on every process restart | [server/index.mjs:29](../../server/index.mjs#L29); confirm whether the backend process was restarted |
| An action I just took elsewhere isn't showing up | Check whether that module's action actually succeeded — a rejected/unauthorized action (e.g. a 403 Approval review) writes no audit event at all in some modules | See that module's own functional guide for which outcomes write an audit event |
| The exported JSON file doesn't match what I expected to see on screen | `exportAudit` exports exactly the client's current in-memory `systems`/`evidence`/`audit`/`approvalStatus` state at click time — if the page hasn't re-fetched `/state` recently, the export reflects what's currently rendered, not necessarily the backend's latest value | Reload the page to force a fresh `/state` fetch before exporting, if you need the backend's current state |
| Two different browser sessions show different event counts | Expected — the backend audit array is shared, but each session's local (`source:'local'`) events are never sent back to the server, so they only ever appear in the tab that created them | Treat `source:'local'` rows as that tab's own working mirror, not a cross-session record |

---
Last verified against source: 2026-11-21.
