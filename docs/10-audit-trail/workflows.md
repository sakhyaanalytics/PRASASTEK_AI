# Audit Trail — Workflows

Every step below is labeled **[client-only]** (runs entirely in the browser, no network request)
or **[calls backend]** (issues an HTTP request to the demo Node server). Source: the
`page==='audit'` render block, `log()`, and `exportAudit` in
[`src/App.tsx`](../../src/App.tsx) (lines 71, 101, 121), and the `log()` closure and two `GET`
routes in [`server/index.mjs`](../../server/index.mjs) (lines 32, 44, 45).

## 1. Fan-in: five governance modules write into one shared ledger

No workflow on this screen produces an audit event — every event shown here was written by one
of five other modules' backend calls, via the one shared `recordAudit` port, plus the client's
own local mirror of that same action. This diagram shows the fan-in (producers → shared port →
storage) and the fan-out (storage → the two read paths this screen and its export rely on).

```mermaid
flowchart TD
    RISK["Risk & Controls\nPOST /api/risk/evaluate"] -->|recordAudit: RISK event| LOG
    APPROVAL["Approval Inbox\nPOST /api/approval\n(authorized outcomes only)"] -->|recordAudit: APPROVAL event| LOG
    RAG["Governed RAG\nPOST /api/rag/query"] -->|recordAudit: RAG event| LOG
    AGENT["Agent Actions\nPOST /api/agent/propose,\nPOST /api/agent/resolve\n(resolve: success only)"] -->|recordAudit: AGENT event| LOG
    MONITOR["Monitoring\nPOST /api/monitor/trigger"] -->|recordAudit: MONITOR event| LOG

    LOG["log() closure — shared recordAudit port\n(server/index.mjs:32)"] --> AUDITARR[("audit[] in-memory array\n(server/index.mjs:29)\nGAP-004: resets on restart")]

    AUDITARR --> STATE["GET /api/state\n(server/index.mjs:44)"]
    AUDITARR --> EXPORT["GET /api/audit/export\n(server/index.mjs:45)\nwarning: non-compliance disclosure"]

    STATE --> UI["Audit Trail screen\n(src/App.tsx:121)\nevent ledger table"]
    LOCALLOG["Client log() mirror\n(src/App.tsx:71)\nsource:'local', per client action"] --> UI
    UI --> BLOBEXPORT["'Export synthetic JSON' button\nexportAudit() — client Blob download\n(src/App.tsx:101)\nseparate warning string"]
```

**Notes**

- `EXPORT` (`GET /api/audit/export`) and `BLOBEXPORT` (the UI's export button) are **not
  connected** — the UI button never calls that backend route; it builds its own payload from
  state already in the browser. Both exist, both carry a disclosure warning, but they are two
  independent mechanisms (see [technical-design.md §4](./technical-design.md#4-backend-routes-and-api-contract)).
- `LOCALLOG` runs for every client action across every module (risk, agent propose/resolve,
  rag, approval, monitor, and the export action itself) — it is not specific to any one
  producer.

## 2. Export flow — no server-side file is generated

The UI's "Export synthetic JSON" button never reaches the backend. This sequence makes that
explicit, contrasting it with what a real export mechanism would require.

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Audit Trail screen (App.tsx:121)
    participant Export as exportAudit() (App.tsx:101)
    participant Browser as Browser Blob/URL API

    U->>UI: Click "↓ Export synthetic JSON" [client-only]
    UI->>Export: exportAudit() [client-only]
    Export->>Export: Build payload { warning, generatedAt,\nsystems, evidence, audit, approvalStatus }\nfrom current in-memory state [client-only]
    Note over Export: warning = 'Synthetic UI demonstration;\nnot legal compliance evidence'\n— NO call to GET /api/audit/export
    Export->>Browser: new Blob([JSON.stringify(payload)]) [client-only]
    Browser->>Browser: URL.createObjectURL(blob) [client-only]
    Export->>Browser: Trigger <a download> click\n→ AI_Trust_Demo_Audit.json [client-only]
    Browser->>U: Browser downloads the file [client-only]
    Export->>Export: URL.revokeObjectURL(href) [client-only]
    Export->>UI: log('AUDIT','Synthetic evidence package exported','INFO') [client-only]
    UI->>U: New AUDIT row appears at top of ledger [client-only]
```

**No server-side file is generated at any point in this flow.** Everything happens in the
browser: the payload is assembled from state already held in `App()`, serialized to a string,
wrapped in a `Blob`, and handed to the browser's native download mechanism. The separate backend
route, `GET /api/audit/export`, exists and returns its own inline JSON with its own `warning`
field (`"Synthetic demonstration; not a compliance certification or immutable audit log"`,
[server/index.mjs:45](../../server/index.mjs#L45)) — but it is never called by this button, and
it likewise never writes to a file: it is a plain HTTP JSON response, with no attachment
headers, no signing, and no durable storage, exactly as documented in
[API_CONTRACTS.md §3](../architecture/API_CONTRACTS.md#3-get-apiauditexport).

## 3. Perform an action, then observe it on this screen

The typical path a reviewer follows: trigger a governance action on some other screen, then
navigate here to see it recorded.

```mermaid
flowchart TD
    A["User performs an action on another screen\n(e.g. Risk & Controls 'Review →')"] -->|calls backend| B["Backend application service runs\nits decision logic"]
    B -->|recordAudit| C["Shared log() writes one event\nto audit[] (server/index.mjs:32)"]
    B -->|response| D["Client classifies the response"]
    D -->|client log() mirror| E["Client-side audit state gets\none new source:'local' row\n(src/App.tsx:71)"]
    A -->|navigate| F["User opens Audit Trail screen"]
    F --> G["Table renders current audit state —\nmay include both the backend-confirmed\nrow (once /state is re-fetched) and/or\nthe local mirror row, depending on\nwhether /state has been re-fetched since"]
    G --> H["User clicks '↓ Export synthetic JSON'\nto download the current snapshot\n(see workflow 2)"]
```

Whether the row the user sees is labeled "Backend-supplied synthetic record" (`'api'`) or
"Browser-created local record" (`'local'`) depends only on whether `/state` has been re-fetched
since that action completed — both can describe the same real action; see
[functional-guide.md §6](./functional-guide.md#6-field-and-status-meanings) for the full
provenance-label explanation.

---
Last verified against source: 2026-11-21.
