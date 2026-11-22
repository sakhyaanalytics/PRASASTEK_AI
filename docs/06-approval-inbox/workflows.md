# Approval Inbox — Workflows

## 1. Approve / reject flow, including the unauthorized-role branch

This is the full request path for a click on "Approve demo" or "Reject," covering both the
authorized outcome and the 403 unauthorized-role branch. Source: `approve()`
([`src/App.tsx:99`](../../src/App.tsx#L99)) through
`POST /api/approval` ([`server/index.mjs:69-74`](../../server/index.mjs#L69-L74)),
`submitApprovalReview` ([`server/application/approvalGovernanceService.mjs:29-43`](../../server/application/approvalGovernanceService.mjs#L29-L43)),
and `evaluateApprovalDecision` ([`server/domain/approvalAuthorization.mjs:59-71`](../../server/domain/approvalAuthorization.mjs#L59-L71)).

```mermaid
sequenceDiagram
    participant User
    participant UI as src/App.tsx (approve)
    participant Route as server/index.mjs<br/>/api/approval route
    participant Contract as approvalContract.mjs
    participant Service as approvalGovernanceService.mjs
    participant Domain as approvalAuthorization.mjs
    participant Store as inMemoryApprovalStatusStore.mjs
    participant Audit as recordAudit (log)

    User->>UI: Click "Approve demo" / "Reject"
    alt persona !== 'approver'
        UI->>User: toast "Select Independent Approver to review"
        Note over UI: Request never sent — client-side guard only
    else persona === 'approver'
        UI->>Route: POST /api/approval {role: persona, approve}
        Route->>Contract: parseApprovalRequest(body)
        Contract-->>Route: {role, approve} (no coercion)
        Route->>Service: submitApprovalReview({role, approve})
        Service->>Domain: evaluateApprovalDecision({role, approve})
        alt role !== 'approver'
            Domain-->>Service: {ok:false, rejection:'UNAUTHORIZED_ROLE'}
            Service-->>Route: {ok:false, rejection:'UNAUTHORIZED_ROLE'}
            Route-->>UI: 403 {"error":"Independent approver role required"}
            Note over Store,Audit: Neither port is called — no state or audit write
            UI->>User: error strip + toast (generic message,<br/>not the literal backend text)
        else role === 'approver'
            Domain-->>Service: {ok:true, approvalStatus: APPROVED_DEMO | REJECTED}
            Service->>Store: 1. setApprovalStatus(approvalStatus)
            Store-->>Service: (void)
            Service->>Audit: 2. recordAudit('APPROVAL', 'Review decision: <status>', ALLOWED|DENIED)
            Audit-->>Service: (void)
            Service-->>Route: {ok:true, result:{approvalStatus}}
            Route-->>UI: 200 {"approvalStatus": "APPROVED_DEMO" | "REJECTED"}
            UI->>User: status badge updates, toast "Review completed: <status>"
        end
    end
```

Key points this diagram makes explicit:
- The persona gate in the UI is a convenience, not a security boundary — a 403 is still possible
  server-side for any role other than `'approver'`.
- A 403 never reaches either port: `setApprovalStatus` and `recordAudit` are only ever called
  together, in that fixed order, on the authorized branch.
- The UI's displayed error text on a 403 is the frontend's generic HTTP-failure message, not the
  backend's literal `"Independent approver role required"` string (see
  [technical-design.md §10](./technical-design.md#10-error-handling)).

## 2. GAP-007 disclosed risk scenario — status write succeeds, audit write throws

**This diagram documents a disclosed, open risk (GAP-007), not a deliberate feature.** It shows
what the code in
[`server/application/approvalGovernanceService.mjs:35-40`](../../server/application/approvalGovernanceService.mjs#L35-L40)
does when the second of its two sequential, non-transactional port calls fails — exactly the
scenario proven by the unit test
`"no fabricated approval is produced when the audit-recording port throws..."` in
[`tests/approvalGovernanceService.test.mjs:110-122`](../../tests/approvalGovernanceService.test.mjs#L110-L122).
Today's actual adapters (in-memory, synchronous) do not throw in normal operation — this is a
structural risk in the port composition, exercised in tests via an injected failing port, not an
incident observed against real traffic.

```mermaid
sequenceDiagram
    participant Service as approvalGovernanceService.mjs<br/>submitApprovalReview
    participant Store as setApprovalStatus port
    participant Audit as recordAudit port

    Note over Service,Audit: Authorized outcome already confirmed<br/>(evaluateApprovalDecision returned ok:true)
    Service->>Store: setApprovalStatus('APPROVED_DEMO')
    Store-->>Service: succeeds — approvalStatus is now 'APPROVED_DEMO'
    Note over Store: Point of no return:<br/>no transaction, no rollback path exists
    Service->>Audit: recordAudit('APPROVAL', 'Review decision: APPROVED_DEMO', 'ALLOWED')
    Audit--xService: throws (e.g. a future durable/network audit sink fails)
    Note over Service: Error propagates out of submitApprovalReview.<br/>No fabricated success is returned (fail-closed on the call itself).
    Note over Store,Audit: Resulting state: approvalStatus = 'APPROVED_DEMO'<br/>but ZERO corresponding APPROVAL audit event exists.<br/>The approval record and the audit trail have silently diverged.
```

Why this matters: the HTTP caller sees a thrown/failed request (not a fabricated 200), so the
*caller* is not misled — but the system's own state has already changed by the time the audit
write fails, and nothing reverts it. A later read of `approvalStatus` (e.g. via `GET /api/state`)
would report `'APPROVED_DEMO'` with no audit trail explaining why or when that happened.

**Status:** tracked as **GAP-007** in [`GAP_REGISTER.md`](../../GAP_REGISTER.md) Section L —
**open**, accepted by the project owner as a disclosed deferral, not fixed by this or any P01-T04
slice. [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md) proposes (architecture
direction only, not implemented) wrapping both writes in one real database transaction once
ADR-001's persistence work lands, which would make this exact sequence impossible by making the
two writes atomic rather than sequential. See
[technical-design.md §11](./technical-design.md#11-audit-behavior-and-the-gap-007-atomicity-issue)
for the full write-up.
