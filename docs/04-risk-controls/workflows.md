# Risk & Controls — Workflows

Source for every step below: [`src/App.tsx`](../../src/App.tsx) (`doRisk`,
[line 77](../../src/App.tsx#L77)), [`src/riskClient.mjs`](../../src/riskClient.mjs),
[`server/index.mjs`](../../server/index.mjs) (lines 46-52),
[`server/contracts/riskContract.mjs`](../../server/contracts/riskContract.mjs),
[`server/domain/riskEvaluation.mjs`](../../server/domain/riskEvaluation.mjs),
[`server/application/riskEvaluationService.mjs`](../../server/application/riskEvaluationService.mjs).

## 1. Success path

1. The user selects a system (via the picker or "Review →" in the AI Registry) and triggers
   `doRisk(systemId)`.
2. `doRisk` sets `busy = true`, clears any previous `riskError`, and calls
   `apiRequest('/risk/evaluate', {systemId})`.
3. The backend route validates the request body via `validateRiskEvaluateRequest`.
4. `riskEvaluationService.evaluateSystemRisk(systemId)` looks up facts via
   `getSystemRiskFacts`, and — if found — calls the pure `evaluateRisk(facts)` domain function.
5. The application service records exactly one `RISK` audit event (`DENIED` for `BLOCKED`,
   `REVIEW` otherwise) and returns the full response DTO.
6. The route sends `200` with the response body; the frontend classifies it with
   `classifyRiskOutcome`, logs a client-side `RISK` audit row, shows a success toast, and renders
   the three gate badges (see the UI-wiring caveat in
   [technical-design.md](./technical-design.md#13-known-architectural-limitations)).

```mermaid
sequenceDiagram
    actor User
    participant UI as App.tsx (doRisk)
    participant Client as riskClient.mjs
    participant Route as server/index.mjs
    participant Contract as riskContract.mjs
    participant Service as riskEvaluationService.mjs
    participant Adapter as localSystemFactsAdapter.mjs
    participant Domain as riskEvaluation.mjs (evaluateRisk)

    User->>UI: Select system / click "Review" or "Re-run"
    UI->>Client: apiRequest POST /risk/evaluate {systemId}
    Client->>Route: HTTP POST /api/risk/evaluate
    Route->>Contract: validateRiskEvaluateRequest(body)
    Contract-->>Route: ok: true, systemId
    Route->>Service: evaluateSystemRisk(systemId)
    Service->>Adapter: getSystemRiskFacts(systemId)
    Adapter-->>Service: {system, facts}
    Service->>Domain: evaluateRisk(facts)
    Domain-->>Service: {decision, legalGate, controlGate, authorizationGate}
    Service->>Service: recordAudit('RISK', description, DENIED|REVIEW)
    Service-->>Route: {ok:true, result}
    Route-->>Client: 200 {systemId, legalGate, controlGate, authorizationGate, decision, policyVersion}
    Client->>Client: classifyRiskOutcome -> {ok:true, result}
    Client-->>UI: result
    UI->>UI: log('RISK', ...), inform(toast), render gate badges
```

## 2. Failure paths

Two failure branches are possible before the domain function is ever invoked; a third is a
client-side network/parsing failure after the request leaves the browser.

1. **400 `RISK_INVALID_REQUEST`** — `systemId` missing, non-string, or empty/whitespace after
   trim. `validateRiskEvaluateRequest` rejects the request before `riskEvaluationService` is
   called at all.
2. **404 `RISK_SYSTEM_NOT_FOUND`** — a well-typed `systemId` that does not match any of the three
   registered fixtures. `getSystemRiskFacts` returns `null`; `evaluateSystemRisk` returns
   `{ok:false, errorCode:'SYSTEM_NOT_FOUND'}` without ever calling `evaluateRisk`, and **without**
   recording an audit event.
3. **Network/parse failure** — `apiRequest` throws or returns a non-`success` outcome kind;
   `classifyRiskOutcome` maps it to an explicit failure message rather than fabricating a
   decision.

In every failure case, `riskError` is set and shown as a `⚠` alert strip on the Risk & Controls
screen; no `stages`/gate badge is updated as a fresh success, and no favorable decision is ever
synthesized client-side.

```mermaid
sequenceDiagram
    actor User
    participant UI as App.tsx (doRisk)
    participant Client as riskClient.mjs
    participant Route as server/index.mjs
    participant Contract as riskContract.mjs
    participant Service as riskEvaluationService.mjs
    participant Adapter as localSystemFactsAdapter.mjs

    User->>UI: Trigger assessment
    UI->>Client: apiRequest POST /risk/evaluate {systemId}
    Client->>Route: HTTP POST /api/risk/evaluate

    alt Invalid request (missing/empty/non-string systemId)
        Route->>Contract: validateRiskEvaluateRequest(body)
        Contract-->>Route: ok:false, 400 RISK_INVALID_REQUEST
        Route-->>Client: 400 {"error":"systemId is required and must be a non-empty string."}
    else Unknown systemId
        Route->>Contract: validateRiskEvaluateRequest(body)
        Contract-->>Route: ok:true, systemId
        Route->>Service: evaluateSystemRisk(systemId)
        Service->>Adapter: getSystemRiskFacts(systemId)
        Adapter-->>Service: null
        Service-->>Route: {ok:false, errorCode:'SYSTEM_NOT_FOUND'}
        Route-->>Client: 404 {"error":"System not found"}
    else Network or malformed-response failure
        Client-xClient: fetch throws, or payload fails isRiskEvaluationResponse()
    end

    Client->>Client: classifyRiskOutcome -> {ok:false, message}
    Client-->>UI: {ok:false, message}
    UI->>UI: setRiskError(message), log('RISK', ..., 'INFO'); no gate badge treated as a fresh success
```
