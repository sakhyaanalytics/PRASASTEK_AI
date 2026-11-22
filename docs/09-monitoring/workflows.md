# Monitoring — Workflows

Every step below is labeled **[client-only]** (runs entirely in the browser, no network request)
or **[calls backend]** (issues an HTTP request to the demo Node server). Source: `trigger()` at
[`src/App.tsx:100`](../../src/App.tsx#L100), the `page==='monitoring'` render block at
[`src/App.tsx:120`](../../src/App.tsx#L120), the route handler at
[`server/index.mjs:75`](../../server/index.mjs#L75), and
[`server/application/monitoringGovernanceService.mjs:37-47`](../../server/application/monitoringGovernanceService.mjs#L37-L47).

## 1. Simulate model change — the trigger flow

**This flow is identical regardless of request body content.** An empty object, an arbitrary
object with unrelated fields, or a literal JSON `null` all produce the exact same outcome,
because `validateMonitorTriggerRequest` never reads any field off the body
([`server/contracts/monitorContract.mjs:17-19`](../../server/contracts/monitorContract.mjs#L17-L19))
and the application service always supplies its own hardcoded `{triggerRequested: true}` to the
domain function, ignoring whatever the HTTP body actually contained
([`server/application/monitoringGovernanceService.mjs:38`](../../server/application/monitoringGovernanceService.mjs#L38)).

```mermaid
sequenceDiagram
    participant U as User
    participant UI as App.tsx trigger()
    participant Route as server/index.mjs route
    participant Contract as monitorContract.mjs
    participant Svc as monitoringGovernanceService.mjs
    participant Domain as monitoringAuthorization.mjs
    participant State as inMemoryAlertStateStore.mjs
    participant Audit as log() / recordAudit

    U->>UI: Click "⚡ Simulate model change" [client-only]
    UI->>UI: setMonitorBusy(true); setMonitorError('') [client-only]
    UI->>Route: POST /api/monitor/trigger { } (any body, even null) [calls backend]
    Route->>Contract: validateMonitorTriggerRequest(body)
    Contract-->>Route: { ok: true }  (always, regardless of body content)
    Route->>Svc: triggerMonitoringReview()
    Svc->>Domain: evaluateMonitoringTrigger({ triggerRequested: true })
    Domain-->>Svc: { ok: true, alertRaised: true, description: "..." }
    Svc->>State: setAlertRaised(true)
    Svc->>Audit: recordAudit('MONITOR', 'Material model/configuration change detected', 'REVIEW')
    Svc-->>Route: { alertRaised: true, description: "Model configuration changed; governance reassessment required" }
    Route-->>UI: 200 { alertRaised: true, description: "..." } [calls backend]
    UI->>UI: classifyMonitorOutcome(outcome) [client-only]
    UI->>UI: setAlert(true); log('MONITOR', description, 'REVIEW');\ninform('Material change alert created') [client-only]
    UI->>U: Third alert row appears;\n"Open signals" KPI 02→03 [client-only]
```

**Steps**
1. **[client-only]** User clicks "⚡ Simulate model change"; `monitorLock` guards against a second
   concurrent click; button shows "Simulating…" while `monitorBusy` is `true`.
2. **[calls backend]** `apiRequest('/monitor/trigger', {})` sends the request — the frontend
   always sends `{}`, but any other body shape would be handled identically server-side.
3. **[calls backend]** The contract layer accepts unconditionally; the application service calls
   the domain function with a hardcoded fact, writes alert state to `true`, then records one
   audit event, then returns the fixed response shape.
4. **[calls backend]** The route returns `200 { alertRaised: true, description: "Model
   configuration changed; governance reassessment required" }` — the same object every time.
5. **[client-only]** The frontend validates the response shape (`isMonitorTriggerResponse`); on a
   structurally valid success it sets `alert` to `true`, appends a local audit entry, and shows a
   toast. On any other outcome (network failure, non-2xx status, or an unexpected shape),
   `monitorError` is set instead and nothing else changes.

**Repeated triggers:** calling this flow again does not skip any step — it writes `alertRaised =
true` again (already `true`, so no visible state change) and appends another identical-shaped
audit event. There is no step anywhere in this flow that checks "has this already fired?"

## 2. GAP-008 — the partial-failure risk

The two writes inside `triggerMonitoringReview` — set alert state, then record audit — are
separate calls with no transactional wrapping between them. If the audit-recording port throws
*after* the state write already succeeded, the alert state is left changed with no audit record
to explain why. This is GAP-008, OPEN and accepted for deferral (see
[technical-design.md §12](./technical-design.md#12-audit-behavior-and-gap-008-in-full-detail)),
proven today by a dedicated unit test rather than observed in production, since the real adapters
in this codebase are synchronous and never throw.

```mermaid
flowchart TD
    A["triggerMonitoringReview() called"] --> B["setAlertRaised(true) succeeds\nalertRaised is now true"]
    B --> C["recordAudit(...) is called"]
    C -->|succeeds| D["One MONITOR audit event recorded\nalertRaised=true matches one audit entry — consistent"]
    C -->|throws| E["Error propagates to caller\n(no fabricated success returned)"]
    E --> F["alertRaised remains true\nNO audit event was recorded\n--> GAP-008 partial-failure window"]

    style F fill:#5a1a1a,stroke:#c0392b,color:#fff
    style D fill:#163c2f,stroke:#16a898,color:#fff
```

No compensating action exists to roll back the state write in the throw case (`F`) — the service
only guarantees it never fabricates a *success* response, not that state and audit stay
consistent with each other. [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md)'s
proposed fix (a real database transaction wrapping both writes, dependent on
[ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md)) would eliminate path `F`
entirely by making the two writes commit or roll back together — but that fix is not implemented.

---
Last verified against source: 2026-11-21.
