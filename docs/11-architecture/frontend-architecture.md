# Frontend Architecture

**Status: Implemented.** Source: [`src/App.tsx`](../../src/App.tsx) (single-file component tree), `src/*Client.mjs`/`.d.mts` (one pair per backend workflow), [`vite.config.ts`](../../vite.config.ts), [`tsconfig.json`](../../tsconfig.json)/[`tsconfig.test.json`](../../tsconfig.test.json).

This page exists because the project's authoritative backend documentation (`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`, `API_CONTRACTS.md`) deliberately scopes itself to the server; the frontend has no equivalent document until now.

## Structure

- **One component file, no component library split.** `src/App.tsx` contains the entire UI: a top-level `App()` function, small local helper components (`Badge`, `Section`, `Empty`), and nine inline render blocks (`page==='overview'`, `page==='systems'`, …) switched on a single `page` state variable. There is no router — navigation is a `setPage` call (`go(p)` helper), not URL-addressable routes.
- **State:** a flat set of `useState` hooks in `App()` (systems, evidence, audit, approval, alert, search/filter, chat, agent form fields, busy/error flags for each async action, etc.) — no external state-management library (no Redux/Zustand/Context split). `useRef` locks (`riskLock`, `proposeLock`, etc.) guard against double-submission of in-flight async actions.
- **Client modules — one pair per backend workflow**, each with a plain `.mjs` implementation and a `.d.mts` type declaration:

  | Module | Workflow | Backend counterpart |
  |---|---|---|
  | `apiClient.mjs`/`.d.mts` | Shared typed fetch wrapper — discriminates success / http / network / parse-failure outcomes | All `/api/*` routes |
  | `stateClient.mjs`/`.d.mts` | `/api/state` response validation + audit-source-label classification | `GET /api/state` |
  | `riskClient.mjs`/`.d.mts` | Risk evaluation outcome classification | `POST /api/risk/evaluate` |
  | `agentClient.mjs`/`.d.mts` | Agent propose/resolve outcome classification | `POST /api/agent/propose`, `/resolve` |
  | `approvalClient.mjs`/`.d.mts` | Approval outcome classification | `POST /api/approval` |
  | `ragClient.mjs`/`.d.mts` | RAG query outcome classification | `POST /api/rag/query` |
  | `monitorClient.mjs`/`.d.mts` | Monitor trigger outcome classification | `POST /api/monitor/trigger` |

- **Fail-closed response handling.** Every client module's "classify" function returns a discriminated `{ok:true,result}` / `{ok:false,message}` shape; `App.tsx` never resolves a malformed, missing, or ambiguous backend response to an approval/allow/success state — this was the explicit subject of the P01-T02 milestone (`BUILD_CHECKPOINT.md`) and is covered by behavioral tests (`tests/*.test.tsx`, Vitest + Testing Library + jsdom).
- **Styling:** a single hand-authored CSS file, [`src/polish.css`](../../src/polish.css) — a token-based design system (typography scale, 8px spacing scale, color/status tokens, focus-ring tokens), introduced in the `feature/enterprise-ui-modernization` UI pass (`BUILD_CHECKPOINT.md`). No CSS framework/dependency.
- **Build:** Vite (`vite.config.ts`), React via `@vitejs/plugin-react`. `npm run build` runs `tsc --noEmit && vite build`.

## Data flow (typical action)

```mermaid
sequenceDiagram
    participant U as User
    participant App as App.tsx
    participant Client as e.g. riskClient.mjs
    participant API as apiClient.mjs
    participant Srv as server/index.mjs

    U->>App: click an action button
    App->>API: apiRequest('/risk/evaluate', body)
    API->>Srv: fetch POST /api/risk/evaluate
    Srv-->>API: JSON response or HTTP error
    API-->>App: discriminated outcome {kind: success|http|network|parse}
    App->>Client: classifyRiskOutcome(outcome)
    Client-->>App: {ok:true,result} or {ok:false,message}
    App->>App: update state only on ok:true; otherwise show an error, never fabricate success
```

## Testing

- `tests/*.test.mjs` (client logic, `node --test`) — one per client module, asserting outcome classification for every response shape.
- `tests/*.test.tsx` (React behavioral, Vitest + jsdom + Testing Library) — `App.test.tsx`, `AgentApproval.test.tsx`, `RagMonitoring.test.tsx` — exercise the rendered UI against mocked `fetch` responses, including failure modes (HTTP error, network error, malformed JSON).

## Known limitations
- No URL-based routing (a deep link to a specific screen is not possible; navigation state is in-memory only).
- No component-level code splitting — the whole UI ships as one component tree.
- No cross-browser real-browser validation beyond headless Chromium (see `BUILD_CHECKPOINT.md`'s UI-modernization entry); behavioral tests run under jsdom, not a real browser engine.
- Guided-walkthrough modal accessibility is noted as incomplete in `BUILD_CHECKPOINT.md`'s P01-T02 milestone (focus-trap semantics not fully confirmed), partially addressed (role="dialog"/aria-modal added) in the UI-modernization pass.

## Related
- [system-context.md](system-context.md)
- [backend-architecture.md](backend-architecture.md)
- [docs/architecture/API_CONTRACTS.md](../architecture/API_CONTRACTS.md) — the contracts each client module consumes
- [15-engineering-operations](../15-engineering-operations/README.md) — how the test suites are run

---
*Last verified against source: 2026-11-21.*
