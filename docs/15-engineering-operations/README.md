# Engineering Operations

**Status: Implemented.** This page is for contributors making a code change. Source: `package.json`, `eslint.config.js`, `.secretlintrc.json`, `.github/workflows/ci.yml`, `BUILD_CHECKPOINT.md`.

## Local commands

| Command | Does | Current result (per `BUILD_CHECKPOINT.md`'s latest checkpoint) |
|---|---|---|
| `npm install` | Install dependencies | 250 packages, 0 vulnerabilities (clean-install verified in P01-T03) |
| `npm run dev` / `npm run dev:api` | Run frontend / backend locally | — |
| `npm run lint` | ESLint (flat config, `@eslint/js` + `typescript-eslint` recommended, React hooks/refresh rules) | 0 errors, 0 warnings |
| `npm run scan:secrets` | `secretlint` over the working tree | 0 findings |
| `npm run typecheck:server` | `tsc --project tsconfig.server.json --noEmit` — compiler-checks the 5 server contract modules + 5 application services against `server/contracts/apiContracts.d.ts` | Passing |
| `npm run typecheck:test` | `tsc --project tsconfig.test.json --noEmit` — frontend/test TypeScript | Passing |
| `npm test` | `test:api && test:web && test:ui` | **443 passing / 443**, 0 failing, 0 skipped |
| `npm run build` | `tsc --noEmit && vite build` | Passing — emits `dist/index.html`, `dist/assets/*` |

Re-run these yourself for current numbers — the table above is a snapshot from the cited checkpoint, not re-verified by this documentation task. See [11-architecture/ci-quality-gates.md](../11-architecture/ci-quality-gates.md) for how the same gates run in CI.

## Test suite shape

- `test:api` (`node --test`) — one file per backend vertical slice: domain unit tests, application-service unit tests, adapter unit tests, contract unit tests, and a self-contained HTTP-level test file per slice (each spawns its own server instance on a dedicated port range to avoid cross-test interference) — see `package.json`'s `test:api` script for the full explicit file list (not a glob).
- `test:web` (`node --test`) — one file per frontend client module (`apiClient`, `stateClient`, `riskClient`, `agentClient`, `approvalClient`, `ragClient`, `monitorClient`), asserting outcome-classification correctness for every response shape.
- `test:ui` (Vitest + jsdom + Testing Library) — `App.test.tsx`, `AgentApproval.test.tsx`, `RagMonitoring.test.tsx` — React behavioral tests against mocked `fetch`.
- **Golden architecture tests**: each of the five extracted domain modules (`riskEvaluation`, `agentAuthorization`, `ragAuthorization`, `approvalAuthorization`, `monitoringAuthorization`) has a dedicated test that strips all `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*` env vars, traps `globalThis.fetch` to throw if called, and dynamically re-imports the domain module to prove it needs no cloud credentials and makes no network call — enforcing CLAUDE.md's "domain core must not import AWS or Snowflake SDKs" invariant with a real test, not just an assertion.

## Code conventions observed in this repository

- **Hexagonal extraction pattern** (domain → application → adapter → contract), established across P01-T04-S1 through S5 — see [11-architecture/backend-architecture.md](../11-architecture/backend-architecture.md) and each module's `technical-design.md`.
- **No OpenAPI/JSON-schema** — the `.mjs` request validators plus JSDoc are the enforced, authoritative contract (see `docs/architecture/API_CONTRACTS.md`'s "OpenAPI decision" for the explicit rationale and when to revisit it).
- **One commit per controlled slice**, each with a `BUILD_CHECKPOINT.md` entry stating exact before/after test counts — see [16-product-roadmap](../16-product-roadmap/README.md) for the full milestone history.
- **Behavior-preserving refactors are verified byte-for-byte** against the pre-refactor handler wherever a route was extracted (documented per-slice in `BUILD_CHECKPOINT.md`).

## Branch and commit conventions

- `master` is the integration branch for accepted work; feature/fix work happens on topic branches (e.g. `feature/enterprise-ui-modernization`, `fix/p01-t06-ci-node24`, `docs/mvp-product-help-center`).
- This repository's own working convention (see `CLAUDE.md`'s "Working protocol") is: one task prompt per session, smallest coherent patch, exact test results stated, `BUILD_CHECKPOINT.md` updated before any commit.
- Documentation-only branches follow the same rule: no application code, test, or dependency file changes.

## Known engineering debt (not fixed by this documentation task)

See [GAP_REGISTER.md](../../GAP_REGISTER.md) for the authoritative, numbered list. Summary most relevant to a new contributor:
- `server/` is plain JavaScript; only 10 files (5 contracts + 5 application services) plus the shared `.d.ts` are compiler-checked via the narrowly-scoped `tsconfig.server.json` — the rest of `server/` (including `server/index.mjs` itself) is not.
- No real-browser end-to-end validation exists; behavioral tests run under jsdom.
- A tracked audit-seed discrepancy exists between the client's hardcoded seed (3 events) and the server's (2 events) — see [`P01_T02_SCOPE_PROPOSAL.md`](../../P01_T02_SCOPE_PROPOSAL.md) Section D. Not fixed as of this documentation pass.

## Related
- [11-architecture/ci-quality-gates.md](../11-architecture/ci-quality-gates.md)
- [16-product-roadmap](../16-product-roadmap/README.md)
- [`DOCUMENTATION_GOVERNANCE.md`](../DOCUMENTATION_GOVERNANCE.md) — how to keep this Help Center itself in sync with future changes

---
*Last verified against source: 2026-11-21.*
