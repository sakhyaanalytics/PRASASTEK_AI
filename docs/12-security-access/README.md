# Security and Access

**Status: Implemented security is minimal and explicitly disclosed; real identity/authorization is Planned (ADR-002, architecture-direction approved, not implemented).** Source: [`server/index.mjs`](../../server/index.mjs), [`CLAUDE.md`](../../CLAUDE.md), [`docs/architecture/adr/ADR-002-trusted-identity-authorization.md`](../architecture/adr/ADR-002-trusted-identity-authorization.md).

## A. Implemented today

| Control | Detail | Source |
|---|---|---|
| CORS allow-list | `localhost:5173`/`127.0.0.1:5173` plus any `CORS_ORIGIN` env values — **never a wildcard**; a disallowed `Origin` header gets `403` before the body is even read | `server/index.mjs` |
| Production-start guard | The server refuses to start with `NODE_ENV=production` unless `DEMO_ONLY=true` is also set | `server/index.mjs` |
| Response headers | `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` on API responses | `server/index.mjs` |
| Request size limit | POST bodies capped at 8192 bytes before JSON parsing | `server/index.mjs` |
| Secret scanning | `secretlint` (recommended preset) over the working tree, run in CI and locally (`npm run scan:secrets`) | [15-engineering-operations](../15-engineering-operations/README.md) |
| Role-gated actions | `POST /api/agent/resolve` and `POST /api/approval` require a request-body `role==='approver'` field | `server/contracts/agentContract.mjs`, `approvalContract.mjs` |

## B. What "role-gated" does **not** mean here

This is the single most important thing to understand on this page: **`role` is a plain, unauthenticated string the client sends in the request body.** There is no login, no session, no token, no signature behind it. Anyone who can call the API — including with a raw `curl` request — can claim `role:'approver'`. The persona `<select>` in the UI is a demo convenience for switching which canned string gets sent; it is not an identity system. This is disclosed directly in the product's own UI copy (Approval Inbox: *"Real approval requires verified identity, SoD and signed records"*) and in `README.md`'s root license/data warning (*"Role switching is not authentication"*).

| CLAUDE.md invariant (target) | Current reality |
|---|---|
| "Trusted backend decides legal applicability, risk/critical controls and independent authorization" | The backend *does* decide the risk/approval outcome deterministically — but the identity behind an approval request is not verified at all |
| "Self-approval denied" | No separation-of-duties check exists — the system does not verify an approver is a different person from whoever proposed the action |
| "Authorization binds exact version/policy/evidence snapshot" | No approval decision is bound to a system/model version or an evidence snapshot — `POST /api/approval` takes no such identifier |

## C. RBAC/ABAC — approved direction, not implemented

[ADR-002](../architecture/adr/ADR-002-trusted-identity-authorization.md) proposes a cloud-neutral verified-identity port with a Cognito-backed adapter, enabling real RBAC and eventually separation-of-duties enforcement. Its architecture *direction* was accepted by the project owner (2026-11-21) — Cognito/budget approval and separation-of-duties timing remain **outstanding**, per [`docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md`](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md). See [14-governance-methodologies/rbac-abac.md](../14-governance-methodologies/rbac-abac.md) for the broader methodology discussion (current MVP vs. proposed vs. enterprise target state vs. backlog).

## D. Data handling

- All demonstration data is synthetic. No real customer, financial, or personal data is used anywhere (verified fixture inventory: [`P01_T02_SCOPE_PROPOSAL.md`](../../P01_T02_SCOPE_PROPOSAL.md) Section C2).
- No secrets are committed — `.env.example` documents the four real environment variables used (`VITE_API_BASE`, `PORT`, `DEMO_ONLY`, `CORS_ORIGIN`); `npm run scan:secrets` enforces this on every commit/CI run.
- No regulated customer data, and no AWS deployment, may occur without explicit approval and budget, per CLAUDE.md.

## Related
- [11-architecture](../11-architecture/README.md)
- [06-approval-inbox](../06-approval-inbox/README.md) and [08-agent-actions](../08-agent-actions/README.md) — the two role-gated workflows, in full module-level detail
- [14-governance-methodologies/rbac-abac.md](../14-governance-methodologies/rbac-abac.md)
- [docs/architecture/adr/ADR-002-trusted-identity-authorization.md](../architecture/adr/ADR-002-trusted-identity-authorization.md)

---
*Last verified against source: 2026-11-21.*
