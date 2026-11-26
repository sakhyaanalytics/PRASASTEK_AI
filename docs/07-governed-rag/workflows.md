# Governed RAG — Workflows

## ALLOW and DENY sequence

The diagram below traces one `POST /api/rag/query` call through every layer, using `alt` to show
both outcomes side by side. The point to notice: the `getPermittedSources` call (the citation/
source-lookup port) appears **only inside the ALLOW branch**. It is not merely skipped by a
runtime check inside a shared code path — the DENY branch's source code
([`server/application/ragQueryService.mjs:37-40`](../../server/application/ragQueryService.mjs#L37-L40))
returns before that line is ever reached, so the port is structurally unreachable on DENY, a fact
proven by a unit test in which that port throws if invoked on a DENY path
([`tests/ragQueryService.test.mjs`](../../tests/ragQueryService.test.mjs)).

```mermaid
sequenceDiagram
    actor User
    participant UI as App.tsx (sendQuery)
    participant HTTP as server/index.mjs (route)
    participant Contract as ragContract.mjs
    participant Service as ragQueryService.evaluateQuery
    participant Domain as ragAuthorization.mjs
    participant Adapter as localRagKnowledgeAdapter.mjs
    participant Audit as audit log (log())

    User->>UI: Type/click a question
    UI->>HTTP: POST /api/rag/query {query, role}
    HTTP->>Contract: validateRagQueryRequest(body)
    Note over Contract: truncate to 600 chars,<br/>then check non-empty
    Contract-->>HTTP: {ok, query, role} or 400 error
    HTTP->>Service: evaluateQuery({query, role})
    Service->>Domain: detectRestrictedKeywordMatch(query)
    Domain-->>Service: restrictedKeywordMatch: boolean
    Service->>Domain: evaluateRagAuthorization({restrictedKeywordMatch})
    Domain-->>Service: {effect, policy}

    alt effect === DENY
        Service->>Audit: recordAudit('RAG','Restricted source request denied','DENIED')
        Note over Service,Adapter: getPermittedSources is NEVER called here —<br/>not skipped by a check, simply absent<br/>from this branch's code path
        Service-->>HTTP: {effect:'DENY', answer: RAG_DENIAL_ANSWER, sources: [], policy}
    else effect === ALLOW
        Service->>Adapter: generateAnswer({role})
        Adapter-->>Service: fixed answer string (role-selected)
        Service->>Adapter: getPermittedSources()
        Adapter-->>Service: 2 fixed sources
        Service->>Audit: recordAudit('RAG','Permitted synthetic knowledge question','ALLOWED')
        Service-->>HTTP: {effect:'ALLOW', answer, sources: [2 items], policy}
    end

    HTTP-->>UI: 200 JSON (effect carries the outcome, not the HTTP status)
    UI->>User: Render chat bubble (+ citation chips only if sources.length > 0)
```

## Truncation-before-detection ordering defect

A restricted term is only ever caught if it appears within the **first 600 characters** of the
query, because `validateRagQueryRequest`
([`server/contracts/ragContract.mjs:47`](../../server/contracts/ragContract.mjs#L47)) truncates
the query *before* it is handed to `detectRestrictedKeywordMatch`. A term placed after character
600 is never part of the string the keyword check ever sees.

```mermaid
flowchart LR
    subgraph Q["Original query text"]
        direction LR
        A["characters 1–600<br/>(scanned by the keyword check)"]
        B["characters 601+<br/>(discarded before truncation,<br/>never reaches the keyword check)"]
    end
    A -->|"String(query).slice(0, 600)"| T["Truncated query<br/>(≤ 600 chars)"]
    T --> K{"RESTRICTED_KEYWORD_PATTERN.test(...)"}
    K -->|match found in 1–600| DENY["effect: DENY"]
    K -->|no match in 1–600| ALLOW["effect: ALLOW<br/>(even if a restricted word<br/>sits in the discarded tail)"]

    style B fill:#fdecea,stroke:#c0392b,stroke-dasharray: 4 3
    style ALLOW fill:#fff8e1,stroke:#d4a017
```

**Concrete illustration:** a query consisting of 600 filler characters followed by the word
"confidential" is truncated to exactly the 600 filler characters before the keyword check ever
runs — `confidential` is not part of the string being tested, so the gate returns `ALLOW`. This
exact case is covered by
[`tests/ragContract.test.mjs`](../../tests/ragContract.test.mjs) ("a restricted keyword appearing
only past character 600 is truncated away") and by
[`tests/ragApi.test.mjs`](../../tests/ragApi.test.mjs) ("an over-length query is truncated, not
rejected") at the HTTP level. This ordering is a disclosed, preserved limitation — see
[`API_CONTRACTS.md` §7](../architecture/API_CONTRACTS.md#7-post-apiragquery) and
[technical-design.md §13](./technical-design.md#13-known-architectural-limitations) — not a fix
made by this documentation task.

---
Last verified against source: 2026-11-21.
