# AI Registry — Workflows

Every step below is labeled **[client-only]** (runs entirely in the browser, no network request)
or **[calls backend]** (issues an HTTP request to the demo Node server). Source: the `visible`
memo and `page==='systems'` block in [`src/App.tsx`](../../src/App.tsx) (lines 75, 105, 114) and
the `doRisk` function ([`src/App.tsx:77`](../../src/App.tsx#L77)).

## 1. Search and filter the registry (entirely client-side)

No step in this workflow ever reaches the backend. Typing in the search box or choosing a status
filter only re-runs the `visible` memo over the `systems` array already held in React state.

```mermaid
flowchart TD
    A["User opens AI Registry screen [client-only]"] --> B["React renders table from current\n`systems` state (API data, or local\nSYSTEMS fixture if /state failed) [client-only]"]
    B --> C{"User types in search box\nor changes status dropdown? [client-only]"}
    C -->|yes| D["`visible` memo re-filters:\nstatus match AND name+owner+id\nsubstring match [client-only]"]
    D --> E{"Any rows match? [client-only]"}
    E -->|yes| F["Render filtered table rows [client-only]"]
    E -->|no| G["Render Empty state:\n'No systems match these filters' [client-only]"]
    C -->|no| F
```

**Steps**
1. **[client-only]** User navigates to AI Registry (`go('systems')`).
2. **[client-only]** Table renders from whatever `systems` array is currently in memory — either
   the API-sourced result from the earlier `GET /api/state` bootstrap, or the local `SYSTEMS`
   fixture if that call failed (see [technical-design.md §10](./technical-design.md#10-error-handling--failure-conditions)).
3. **[client-only]** User types search text and/or picks a status filter.
4. **[client-only]** The `visible` memo recomputes: `(filter==='All' || status matches) &&
   (name+owner+id substring matches search, case-insensitive)`.
5. **[client-only]** If no rows satisfy both conditions, the panel shows
   `<Empty text="No systems match these filters"/>`; otherwise the filtered table renders.

No request is sent for any part of this workflow — it is pure in-memory filtering of data that
was already loaded.

## 2. Click "Review →" — hand-off to Risk & Controls

This is the one workflow on this screen that reaches the backend, and it does so only after
navigation is already underway. The call is `POST /api/risk/evaluate` with `{ systemId }` — the
actual risk-decision contract belongs to the Risk & Controls module
([../04-risk-controls/README.md](../04-risk-controls/README.md)); it is shown here only at the
boundary where this screen hands off to it.

```mermaid
sequenceDiagram
    participant U as User
    participant UI as AI Registry row (App.tsx)
    participant Risk as doRisk() (App.tsx:77)
    participant API as Backend /api/risk/evaluate

    U->>UI: Click "Review →" on a system row [client-only]
    UI->>Risk: doRisk(systemId) [client-only]
    Risk->>Risk: setChosen(id); setBusy(true) [client-only]
    Risk->>API: POST /api/risk/evaluate { systemId } [calls backend]
    API-->>Risk: 3-gate decision result (or error) [calls backend]
    Risk->>Risk: classify outcome; log audit entry;\nshow toast with decision [client-only]
    Risk->>UI: setPage('risk') — navigate away\n(runs regardless of success/failure) [client-only]
    UI->>U: Risk & Controls screen now shown,\nwith this system pre-selected [client-only]
```

**Steps**
1. **[client-only]** User clicks "Review →" on a row; button shows "Assessing…" while busy.
2. **[client-only]** `doRisk(id)` sets `chosen` to that system's id and `busy` to `true`.
3. **[calls backend]** `apiRequest('/risk/evaluate', { systemId: id })` sends the request.
4. **[calls backend]** The backend returns a deterministic three-gate decision (or an error) —
   contract documented in the Risk & Controls module, not duplicated here.
5. **[client-only]** The response is classified; on success an audit entry is logged locally and
   a toast shows the decision; on failure a `riskError` message is set instead.
6. **[client-only]** Regardless of outcome, the `finally` block calls `setPage('risk')` — the
   user always lands on the Risk & Controls screen after clicking Review, with `chosen` set to
   the system they clicked from.

## Notes

- The Review hand-off is the **only** backend call reachable from this screen. Search, filter,
  and the "＋ Register AI system" stub never call the backend (the Register button only shows a
  toast — see [functional-guide.md §5](./functional-guide.md#5-step-by-step-user-workflows)).
- No workflow on this screen writes to, versions, or persists any system record — see
  [technical-design.md §7](./technical-design.md#7-persistence-behavior).

---
Last verified against source: 2026-11-21.
