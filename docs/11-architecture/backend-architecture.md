# Backend Architecture (Index)

**Status: Implemented.** The backend's architecture is already fully and authoritatively documented in two existing project documents — this page is a short index into them, not a replacement.

## Go here for the real content

| Question | Go to |
|---|---|
| What are the layers (domain/application/adapter/HTTP) and how do they fit together? | [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md) — layered Mermaid diagram, five-workflow inventory table, RN04 Ports & Adapters matrix |
| What does each of the 9 HTTP routes accept/return/error on? | [docs/architecture/API_CONTRACTS.md](../architecture/API_CONTRACTS.md) — endpoint-by-endpoint, with the consolidated error catalog |
| Which capability (M01–M08) maps to which code, and what's missing? | [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s "AI Governance capability boundaries" table |
| What's the per-module detail (domain file, tests, limitations)? | Each module's own `technical-design.md` under [03-ai-registry](../03-ai-registry/) through [10-audit-trail](../10-audit-trail/) |

## One-paragraph summary (for orientation only — not a substitute for the above)

`server/index.mjs` is a single Node `http` server (no framework) exposing 9 `/api/*` routes. Five of them (`risk/evaluate`, `agent/propose`+`resolve`, `rag/query`, `approval`, `monitor/trigger`) are extracted into a hexagonal layering: a pure **domain** function (no HTTP/DB/network dependency, proven by a golden architecture test per slice), wrapped by an **application** service that orchestrates injected **ports** (state read/write, audit recording) resolved by in-memory **adapters**, in front of a request-shape **contract** validator. The remaining three routes (`health`, `state`, `audit/export`) are simple reads with no domain logic to extract. All state is **in-process memory only** — no database, no file persistence, no cloud SDK anywhere in the stack (CLAUDE.md's "domain core must not import AWS or Snowflake SDKs" invariant is verified, not merely asserted, by the golden tests referenced in `CURRENT_STATE_ARCHITECTURE.md`).

## Related
- [system-context.md](system-context.md)
- [frontend-architecture.md](frontend-architecture.md) — the other half of the stack
- [adr-register.md](adr-register.md) — what's proposed to come next
- [12-security-access](../12-security-access/README.md) — auth/authz specifically
- [13-api-integration](../13-api-integration/README.md) — calling the API from outside the bundled frontend

---
*Last verified against source: 2026-11-21.*
