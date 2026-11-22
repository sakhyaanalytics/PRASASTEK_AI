# System Context

**Status: Implemented (local-only).** Source: [`src/App.tsx`](../../src/App.tsx), [`server/index.mjs`](../../server/index.mjs), [`deploy/aws/architecture.mmd`](../../deploy/aws/architecture.mmd) (unexecuted deployment plan, shown here for contrast only).

## Today — what actually runs

```mermaid
flowchart LR
    Browser["Browser<br/>React + TypeScript SPA<br/>(src/App.tsx + *Client.mjs)"]
    API["Node.js http server<br/>(server/index.mjs)<br/>:3001"]
    Browser <-->|fetch '/api/*'<br/>JSON over HTTP, CORS allow-list| API
    API --> Mem[("In-process memory<br/>systems/evidence fixtures,<br/>audit log, approval status,<br/>alert flag, pending action")]
```

There is **no database, no cloud service, no external network call, and no third-party API** anywhere in this runtime path — verified by the golden architecture tests described in each module's `technical-design.md` (each domain module is proven, by a real test that strips cloud env vars and traps `fetch`, to make no network call). Both processes run on the developer's own machine (`npm run dev` / `npm run dev:api`), or as a single process serving the built frontend (`npm start` → `node server/index.mjs`, which also serves `dist/` if built).

## Who/what interacts with it

| Actor | Interaction |
|---|---|
| A human using the browser | All nine screens, via the four demo personas — no real identity system is involved |
| The Vite dev server (`npm run dev`) | Proxies `/api/*` to the local API during development |
| The Node `http` server (`npm run dev:api` / `npm start`) | Serves `/api/*` and, when built, the static `dist/` frontend |
| Nothing else | No external system, vendor API, or cloud resource is contacted by any code path in this repository today |

## Planned (not built) — for contrast only

The repository contains an **unexecuted** AWS deployment plan (`deploy/aws/`, `amplify.yml`, `Dockerfile.api`) that would put the same two processes behind AWS Amplify Hosting (frontend) and ECS Express Mode (API), still with no real identity, database, or RAG/LLM backend connected — see [deployment-direction.md](deployment-direction.md) for exactly what that plan does and does not include, and [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s "NOT IMPLEMENTED — future enterprise integrations" diagram subgraph for the full list of future systems (PostgreSQL, S3, Cognito, Snowflake, Bedrock, real telemetry) that have zero code today.

## Related
- [frontend-architecture.md](frontend-architecture.md)
- [backend-architecture.md](backend-architecture.md)
- [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md) — the authoritative layered diagram one level down from this page

---
*Last verified against source: 2026-11-21.*
