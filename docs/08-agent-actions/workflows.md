# Agent Actions — Workflows

Every step below is labeled **[client-only]** (runs entirely in the browser, no network request)
or **[calls backend]** (issues an HTTP request to the demo Node server). Source: `propose`,
`resolve`, `reconcileStaleDecision`, `retryReconcile` in
[`src/App.tsx`](../../src/App.tsx) (lines 79, 98, 85-96, 97) and the
`POST /api/agent/propose` / `POST /api/agent/resolve` routes in
[`server/index.mjs`](../../server/index.mjs) (lines 58-68).

## 1. Propose a low amount → auto-allow

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Agent screen (App.tsx)
    participant P as propose() (App.tsx:79)
    participant API as POST /api/agent/propose

    U->>UI: Enter amount 50, click "Evaluate tool authorization →" [client-only]
    UI->>P: propose() [client-only]
    P->>P: Validate amount client-side (finite, 0-100000) [client-only]
    P->>API: POST /api/agent/propose { amount: 50, reason } [calls backend]
    API->>API: validateAgentProposeRequest -> ok [calls backend]
    API->>API: evaluateMockAgentProposal({amount:50}) -> ALLOW [calls backend]
    API->>API: setPending(null); recordAudit('AGENT', ..., 'ALLOWED') [calls backend]
    API-->>P: 200 { decisionId, effect:'ALLOW', reason, pending:null } [calls backend]
    P->>UI: setDecision(...); setPending(null); log('AGENT', ..., 'ALLOWED') [client-only]
    UI->>U: Policy decision panel shows ALLOW; no pending card [client-only]
```

**Steps**
1. **[client-only]** User sets amount to 50 and clicks "Evaluate tool authorization →".
2. **[client-only]** `propose()` rejects client-side if the amount is not finite or out of
   0–100000 (toast "Enter a valid amount"); otherwise proceeds.
3. **[calls backend]** `POST /api/agent/propose { amount: 50, reason }`.
4. **[calls backend]** The server validates the amount, evaluates the threshold (`50 <= 100` →
   `ALLOW`), clears pending to `null`, and records one `AGENT` audit event with outcome `ALLOWED`.
5. **[client-only]** The client renders the `ALLOW` decision; no pending card appears because
   `pending` is `null`.

## 2. Propose a review-band amount → pending → approver resolves

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Agent screen (App.tsx)
    participant P as propose() (App.tsx:79)
    participant R as resolve() (App.tsx:98)
    participant API as Backend (propose + resolve routes)

    U->>UI: Enter amount 220, click "Evaluate tool authorization →" [client-only]
    UI->>P: propose() [client-only]
    P->>API: POST /api/agent/propose { amount: 220, reason } [calls backend]
    API->>API: evaluateMockAgentProposal -> REQUIRE_APPROVAL [calls backend]
    API->>API: setPending({decisionId:'DEC-X', amount:220, ...}); recordAudit(..., 'REVIEW') [calls backend]
    API-->>P: 200 { decisionId:'DEC-X', effect:'REQUIRE_APPROVAL', pending:{...} } [calls backend]
    P->>UI: setDecision(...); setPending({...}) [client-only]
    UI->>U: Pending card "Action is awaiting approval" shown [client-only]
    U->>UI: Switch persona to Independent Approver [client-only]
    U->>UI: Click "Approve mock" [client-only]
    UI->>R: resolve(true) [client-only]
    R->>R: Check persona === 'approver' -> proceed [client-only]
    R->>API: POST /api/agent/resolve { decisionId:'DEC-X', role:'approver', allow:true } [calls backend]
    API->>API: evaluateMockAgentResolution: pending matches, role ok, allow=true -> APPROVED [calls backend]
    API->>API: recordAudit(..., 'ALLOWED'); setPending(null) [calls backend]
    API-->>R: 200 { effect:'APPROVED', executed:false, note:'No real tool was executed' } [calls backend]
    R->>UI: setPending(null); setDecision(effect:'APPROVED'); log(...) [client-only]
    UI->>U: Toast "Decision recorded — no real tool was called"; pending card gone [client-only]
```

**Steps**
1. **[client-only]** User proposes CAD 220.
2. **[calls backend]** Server classifies `REQUIRE_APPROVAL`, stores the pending record, audits
   outcome `REVIEW`, and returns it in the response.
3. **[client-only]** Client renders the pending card: "Action is awaiting approval — Only the
   Independent Approver persona can resolve it."
4. **[client-only]** User switches persona to Independent Approver and clicks "Approve mock".
5. **[client-only]** `resolve(true)` first checks `persona==='approver'` client-side (blocks
   immediately with a toast otherwise, never sending a request).
6. **[calls backend]** `POST /api/agent/resolve { decisionId, role:'approver', allow:true }`.
7. **[calls backend]** The domain function confirms the id matches the pending one and the role is
   `'approver'`, resolves to `APPROVED`, records one `AGENT` audit event with outcome `ALLOWED`,
   then clears pending to `null`.
8. **[client-only]** Client clears the pending card, updates the decision panel to `APPROVED`, and
   shows the toast "Decision recorded — no real tool was called."

## 3. A second proposal supersedes a pending one → original resolve attempt gets 409 stale

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Agent screen (App.tsx)
    participant API as Backend (single pending slot)

    U->>UI: Propose CAD 220 [client-only]
    UI->>API: POST /api/agent/propose { amount:220 } [calls backend]
    API-->>UI: 200 { decisionId:'DEC-OLD', effect:'REQUIRE_APPROVAL', pending:{decisionId:'DEC-OLD',...} } [calls backend]
    Note over UI: pending = DEC-OLD on screen
    U->>UI: Propose CAD 300 (without resolving DEC-OLD) [client-only]
    UI->>API: POST /api/agent/propose { amount:300 } [calls backend]
    API->>API: setPending({decisionId:'DEC-NEW',...}) -- replaces DEC-OLD [calls backend]
    API-->>UI: 200 { decisionId:'DEC-NEW', effect:'REQUIRE_APPROVAL', pending:{decisionId:'DEC-NEW',...} } [calls backend]
    Note over UI: pending = DEC-NEW on screen; DEC-OLD no longer exists on the backend
    U->>UI: Attempt to resolve the earlier DEC-OLD decision [client-only]
    UI->>API: POST /api/agent/resolve { decisionId:'DEC-OLD', role:'approver', allow:true } [calls backend]
    API->>API: evaluateMockAgentResolution: pendingDecisionId='DEC-NEW' != 'DEC-OLD' [calls backend]
    API-->>UI: 409 { error: "Decision is stale" } (AGENT_STALE_DECISION) [calls backend]
    UI->>U: agentError shown; staleDecisionId set; reconciliation triggered [client-only]
```

**Steps**
1. **[client-only]** User proposes CAD 220; backend creates `DEC-OLD` and stores it as pending.
2. **[client-only]** Without resolving it, the user proposes CAD 300; the backend's single-slot
   store unconditionally replaces `DEC-OLD` with a new pending record `DEC-NEW`. `DEC-OLD` now
   has no corresponding pending entry anywhere on the backend.
3. **[calls backend]** An attempt to resolve `DEC-OLD` (e.g. stale client UI state, a delayed
   click, or a second browser tab) sends `decisionId:'DEC-OLD'`.
4. **[calls backend]** `evaluateMockAgentResolution` finds `pendingDecisionId` is now `'DEC-NEW'`,
   which does not match the submitted `'DEC-OLD'` → rejected `STALE_DECISION`, HTTP `409`.
5. **[client-only]** This precedence also means a **replay** of an already-resolved decision is
   caught differently: if `DEC-OLD` had instead already been *resolved* (pending cleared to
   `null`) rather than superseded, the same resolve attempt would hit `409 AGENT_NO_PENDING_ACTION`
   instead — "no pending" and "stale" are the two distinct 409 cases.

## 4. The HTTP 409 reconciliation flow in the UI

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Agent screen (App.tsx)
    participant R as resolve() (App.tsx:98)
    participant Recon as reconcileStaleDecision() (App.tsx:85-96)
    participant API as Backend

    U->>UI: Click "Approve mock" on a now-superseded pending card [client-only]
    UI->>R: resolve(true) [client-only]
    R->>API: POST /api/agent/resolve { decisionId: staleId, ... } [calls backend]
    API-->>R: 409 { error: "Decision is stale" } [calls backend]
    R->>R: setAgentError(message); setStaleDecisionId(staleId) [client-only]
    R->>Recon: await reconcileStaleDecision(staleId) [client-only]
    Recon->>API: GET /api/state [calls backend]
    API-->>Recon: { ..., pending: <current backend pending or null> } [calls backend]
    alt classification succeeds (source === 'api')
        Recon->>Recon: setPending(prev => prev.decisionId===staleId ? refreshed : prev) [client-only]
        Recon->>Recon: setStaleDecisionId(prev => prev===staleId ? null : prev) [client-only]
        alt a newer pending action exists
            Recon->>UI: inform("That decision was stale. A current pending action is now shown.") [client-only]
        else nothing is pending anymore
            Recon->>UI: inform("That decision was stale and has been cleared. No action is currently pending.") [client-only]
        end
    else classification fails (backend unreachable / bad payload)
        Recon->>UI: inform("Could not verify current decision state with the backend. Use Refresh state to try again.") [client-only]
        Note over UI: pending and staleDecisionId are left unchanged; the stale card persists
    end
    UI->>U: Pending card updates accordingly, or stays in "Decision state unverified" [client-only]
```

**Steps**
1. **[client-only]** User clicks Approve/Deny on a pending card whose decision id has actually
   been superseded on the backend.
2. **[calls backend]** The resolve call returns `409 Decision is stale`.
3. **[client-only]** `resolve()` sets `agentError` to the backend message, sets
   `staleDecisionId` to the id just rejected, and awaits `reconcileStaleDecision(staleId)`.
4. **[calls backend]** `reconcileStaleDecision` re-fetches `GET /api/state` (the same bootstrap
   endpoint used on page load) to learn the backend's current pending state.
5. **[client-only]** If the state classifies successfully:
   - `pending` is replaced with the refreshed backend value **only if** it still equals the stale
     id that triggered this reconciliation — a guard against a slow reconciliation clobbering a
     pending action that changed again in the meantime.
   - If a newer pending action exists, the UI shows it and informs the user a replacement action
     is now pending; if nothing is pending, the stale card is cleared with a "cleared" message.
6. **[client-only]** If the state call itself fails or returns an unclassifiable payload, nothing
   is mutated — the "Decision state unverified" card and its "Refresh state" button remain, and
   the user is told to try "Refresh state" again. No outcome is ever fabricated.
7. **[client-only]** "Refresh state" (`retryReconcile()`) lets the user re-trigger step 4 onward
   for the same `staleDecisionId` without re-attempting the resolve call itself.

---
Last verified against source: 2026-11-21.
