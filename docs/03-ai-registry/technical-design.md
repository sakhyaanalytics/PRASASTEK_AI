# AI Registry — Technical Design

## 1. Component architecture

There is no dedicated component, module, or service for the AI Registry. It is one inline render
branch inside the single-file `App` component in
[`src/App.tsx`](../../src/App.tsx), gated on `page==='systems'`
([`src/App.tsx:114`](../../src/App.tsx#L114)). It reuses small shared helpers (`Badge`,
`Section`, `Empty`, `tableSystems`) that are also used by other screens in the same file.

## 2. Source-code ownership / file paths

| File | Role |
|---|---|
| [`src/App.tsx:23`](../../src/App.tsx#L23) | `System` TypeScript type |
| [`src/App.tsx:36-40`](../../src/App.tsx#L36-L40) | `SYSTEMS` — hardcoded browser-fallback fixture array |
| [`src/App.tsx:52`](../../src/App.tsx#L52) | `NAV` array entry `['systems','AI Registry','▣']` |
| [`src/App.tsx:60`](../../src/App.tsx#L60) | `systems`, `search`, `filter`, `inventorySource` state hooks declared |
| [`src/App.tsx:64`](../../src/App.tsx#L64) | `/state` bootstrap effect that populates `systems` and sets `inventorySource` |
| [`src/App.tsx:75`](../../src/App.tsx#L75) | `visible` memo — the client-side search/filter logic |
| [`src/App.tsx:105`](../../src/App.tsx#L105) | `tableSystems` — renders the table markup, shared with the Overview screen |
| [`src/App.tsx:114`](../../src/App.tsx#L114) | `page==='systems'` render block (screen body, toolbar, Register button, Empty state) |
| [`server/data.mjs:1-5`](../../server/data.mjs#L1-L5) | `systems` export — backend-side fixture returned by `GET /api/state` |

GAP_REGISTER.md cites the stub button at `src/App.tsx:115`
([`GAP_REGISTER.md`](../../GAP_REGISTER.md), GAP-002 row); the current worktree places the same
`inform('Registration form is planned for the connected backend')` call on line 114 (verified by
direct search). This is a one-line drift in the gap register's citation, not a behavior
difference.

## 3. Frontend component structure

No separate `Systems`/`Registry` component exists — everything is inline JSX inside `App()`.
Relevant state hooks (all declared in the single `useState` chain at
[`src/App.tsx:60`](../../src/App.tsx#L60)):

| Hook | Type | Purpose |
|---|---|---|
| `systems` | `System[]` | Current inventory, from API or local fixture |
| `search` | `string` | Free-text filter input |
| `filter` | `string` | Status filter (`'All'`\|`'Approved'`\|`'Review'`\|`'Blocked'`) |
| `inventorySource` | `'api'\|'local'` | Drives the "from API" vs "browser fallback" caption |

Derived value:
```ts
// src/App.tsx:75
const visible = useMemo(
  () => systems.filter(s =>
    (filter === 'All' || s.status === filter) &&
    (s.name + ' ' + s.owner + ' ' + s.id).toLowerCase().includes(search.toLowerCase())
  ),
  [systems, filter, search]
);
```
Rendering calls `tableSystems(visible)` if `visible.length`, else `<Empty text="No systems match these filters"/>` ([`src/App.tsx:114`](../../src/App.tsx#L114)).

## 4. Backend routes and API contracts

This module makes no dedicated API call of its own. Its only data source is the `systems` field
of the shared bootstrap response, documented in full in
[API_CONTRACTS.md, section 2 — `GET /api/state`](../architecture/API_CONTRACTS.md#2-get-apistate)
(not duplicated here). There is **no dedicated registry write endpoint** — no `POST`, `PUT`, or
`PATCH` route for systems exists anywhere in `server/`.

## 5. Domain services and business rules

None exist for this module. Unlike the Risk, RAG, Agent, Approval, and Monitoring slices (which
each have domain/application/adapter extraction per
[`P01_T04` foundation work](../../docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md) and
[ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md)), the AI Registry has had
no such extraction. The `systems` fixture is read directly by `GET /api/state`
([server/data.mjs](../../server/data.mjs)), bypassing the Repository-port pattern used by every
decision-relevant slice. This was an explicit, documented deferral (see Section 8).

## 6. Data models

**Frontend type** ([`src/App.tsx:23`](../../src/App.tsx#L23)):
```ts
type System = {
  id: string; name: string; purpose: string; owner: string;
  type: string; model: string; risk: string; status: string; evidence: number;
};
```

**Backend fixture shape** ([`server/data.mjs:1-5`](../../server/data.mjs#L1-L5)):
```js
export const systems = [
  {id:'AI-001', name:'Customer Support RAG', purpose:'Answers based on governed knowledge',
   owner:'Maya Chen', type:'RAG Application', model:'Claude via Bedrock',
   risk:'Medium', status:'Approved', evidence:100},
  // AI-002, AI-003 similarly
];
```
The frontend's local `SYSTEMS` fallback array ([`src/App.tsx:36-40`](../../src/App.tsx#L36-L40))
matches this shape field-for-field, with minor `purpose` wording differences from the backend
copy — both describe the same three systems and ids.

## 7. Persistence behavior

None. Both copies are plain in-memory JavaScript arrays/module constants; nothing is written to
a database, file, or any store. A server or page restart resets everything to the fixture
defaults.

## 8. Ports / adapters / integration boundaries

None exist for this module. Per ADR-001: "`server/data.mjs` — `systems`/`evidence` fixture
arrays, read **directly** by `GET /api/state` ..., not through any injected port" and "this was
explicitly identified and deferred during P01-T04 foundation closure ... because no governance
decision currently consults it" ([ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md)).
There is no Repository interface, no adapter, and no port boundary around `systems` data today.

## 9. Auth/authz behavior

None. `GET /api/state` has no authorization assumptions
([API_CONTRACTS.md §2](../architecture/API_CONTRACTS.md#2-get-apistate): "Authorization
assumptions: none"), and the frontend persona selector does not gate any action on this screen.

## 10. Error handling / failure conditions

The only failure path is the shared `/state` bootstrap
([`src/App.tsx:64`](../../src/App.tsx#L64)): if `apiRequest('/state')` rejects, times out, or
returns a payload `classifyStateOutcome` cannot validate, `inventorySource` stays `'local'` and
`systems` stays at its initial value (the hardcoded `SYSTEMS` fixture) rather than being
overwritten. The screen's caption text reflects this directly:
`${inventorySource==='api' ? 'from the local synthetic demo API' : 'browser fallback inventory (backend data unavailable)'}`
([`src/App.tsx:114`](../../src/App.tsx#L114)). No modal, error boundary, or retry control exists
specific to this screen.

## 11. Audit/evidence behavior

None. Nothing on this screen writes an audit entry (`log(...)`) or evidence record. The only
audit entry connected to a registry row is written by the Risk & Controls hand-off (`doRisk`,
[`src/App.tsx:77`](../../src/App.tsx#L77)), which belongs to that module, not this one.

## 12. Relevant tests

[`tests/App.test.tsx`](../../tests/App.test.tsx) is the only test file referencing this screen,
and it does so specifically (not only through generic state tests):
- Clicks the "AI Registry" nav button and asserts on the search textbox
  (`getByRole('textbox', { name: /search registered ai systems/i })`) — lines ~141, ~161, ~188,
  ~215, ~238-265.
- Asserts the record-count caption text differs between API-sourced and fallback inventory
  ("from the local synthetic demo API" vs "browser fallback inventory (backend data
  unavailable)") across four scenarios: healthy API, network failure, structurally invalid
  payload, and HTTP/JSON-parse failure (lines ~130-221).
- A full nine-screen navigation test confirms the AI Registry's search input value survives a
  round trip to other screens and back (lines ~238-265).
No test exercises the "Register AI system" button's toast, nor the status-filter dropdown or
row-level "Review →" click, specifically for this screen — beyond what is listed above, there is
no dedicated AI-Registry test suite; coverage is incidental to the broader `App.test.tsx` and
`tests/stateClient.test.mjs` state-shape tests.

## 13. Known architectural limitations

- No backend registry service exists; `systems` is read, never written, by any route.
- No create/update/delete endpoint, no versioning field, and no per-system history exist.
- This matches the gap already recorded in
  [CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md), "AI inventory
  and ownership | M01" row: "No write/version/history layer exists at all."
- The `systems` data path bypasses the Repository-port pattern used by every other
  decision-relevant slice (Section 8) — adding a real registry would mean introducing that port
  for the first time here, not extending an existing one.

## 14. Related ADRs

No ADR targets the AI Registry directly today. The closest future-relevant one is
[ADR-001 — Persistence, Repository Ports & Database Selection](../architecture/adr/ADR-001-persistence-repository-ports.md),
which names `server/data.mjs`'s direct, unported read of `systems`/`evidence` as a known
deferral and states PostgreSQL-behind-adapters as the target direction — but ADR-001's status is
"architecture direction only... NOT IMPLEMENTED." It is cited here as a future dependency, not a
current implementation.

## 15. Technical extension considerations (backlog, not a commitment)

A real AI registry would need, at minimum:
- A `SystemsRepository`-style port (mirroring the pattern already used for risk facts, RAG
  sources, approval status, etc.) so the domain/application layers do not depend on a storage
  technology directly.
- `POST`/`PUT` endpoints with request validation, replacing the current client-only stub toast.
- A version or revision field per system, plus a history/audit trail for changes to
  owner/risk/status — the M01 gap in
  [CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md) and the M01 row
  in [`P01_T02_SCOPE_PROPOSAL.md`](../../P01_T02_SCOPE_PROPOSAL.md) ("Write path, version field,
  per-system history — Deferred future integration (PostgreSQL-backed registry)").
- A PostgreSQL-backed adapter, consistent with ADR-001's direction, once that ADR moves from
  "architecture direction only" to implementation.

---
Last verified against source: 2026-11-21.
