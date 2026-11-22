# API Integration

**Status: Implemented (synthetic backend, 9 routes).** The authoritative, endpoint-by-endpoint contract is [`docs/architecture/API_CONTRACTS.md`](../architecture/API_CONTRACTS.md) — **this page does not duplicate it**. Use this page for "how do I call it" orientation; use that document as the source of truth for exact request/response shapes and error codes.

## Base URL and routing

- Local development: the Vite dev server (`npm run dev`, port 5173) proxies `/api/*` to the API (`npm run dev:api`, port 3001). No `VITE_API_BASE` is needed locally.
- Standalone: `npm start` (`node server/index.mjs`) serves both `/api/*` and the built `dist/` frontend on one port (`PORT` env, default 3001).
- There is no API versioning path segment and no published OpenAPI document — see API_CONTRACTS.md's "OpenAPI decision" section for why, and when one should be introduced.

## Endpoint index

| Method | Path | Module documentation |
|---|---|---|
| GET | `/api/health` | — (liveness only; no dedicated module) |
| GET | `/api/state` | Consumed across all modules; see [10-audit-trail](../10-audit-trail/technical-design.md) for the audit-array part |
| GET | `/api/audit/export` | [10-audit-trail](../10-audit-trail/README.md) |
| POST | `/api/risk/evaluate` | [04-risk-controls](../04-risk-controls/README.md) |
| POST | `/api/agent/propose` | [08-agent-actions](../08-agent-actions/README.md) |
| POST | `/api/agent/resolve` | [08-agent-actions](../08-agent-actions/README.md) |
| POST | `/api/rag/query` | [07-governed-rag](../07-governed-rag/README.md) |
| POST | `/api/approval` | [06-approval-inbox](../06-approval-inbox/README.md) |
| POST | `/api/monitor/trigger` | [09-monitoring](../09-monitoring/README.md) |

Full request/response DTOs, validation rules, status codes, and the consolidated error catalog: [docs/architecture/API_CONTRACTS.md](../architecture/API_CONTRACTS.md).

## Calling it directly (example)

```bash
curl -s http://localhost:3001/api/health
# {"status":"ok","mode":"synthetic-demo","version":"0.3.0","realAuthorization":false}

curl -s -X POST http://localhost:3001/api/risk/evaluate \
  -H 'Content-Type: application/json' \
  -d '{"systemId":"AI-001"}'
```

## Integration constraints (read before building any external integration)

- **CORS allow-list, not open.** Only `http://localhost:5173`/`http://127.0.0.1:5173` plus any origin listed in `CORS_ORIGIN` are permitted; any other browser `Origin` gets `403 {"error":"Origin not permitted"}`. A non-browser client (curl, server-to-server) is not subject to CORS at all, but see the next point.
- **No real authentication exists.** Every `role` field accepted by this API is a plain, unauthenticated string — see [12-security-access](../12-security-access/README.md). Do not build an integration that treats this API's decisions as a trusted authorization source for anything beyond this demonstration.
- **No stable machine-readable error codes.** Every error response is `{"error": "<message>"}` — the internal catalog codes named in API_CONTRACTS.md (`RISK_INVALID_REQUEST`, etc.) are source-code identifiers only and are never serialized into the response body. Do not parse error messages as a stable contract.
- **Request size cap:** 8192 bytes per POST body.
- **Synthetic data only.** Every response is demonstration data from hardcoded fixtures or in-memory state — see each module's `functional-guide.md` "current implementation limitations."

## Related
- [docs/architecture/API_CONTRACTS.md](../architecture/API_CONTRACTS.md) — authoritative contracts
- [12-security-access](../12-security-access/README.md)
- [11-architecture/backend-architecture.md](../11-architecture/backend-architecture.md)

---
*Last verified against source: 2026-11-21.*
