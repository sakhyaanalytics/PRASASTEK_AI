# PRASASTEK AI — Build checkpoint

## Milestone: P01-T02 — Frontend API Reliability and React Behavioral Testing

### Implemented scope
- Typed API request outcome handling (success / HTTP / network / parse-failure discrimination)
- Response shape validation (type guards) ahead of state updates
- Fail-closed governance decisions: malformed, missing, or ambiguous backend responses never resolve to an approval, allow, or success state
- Risk and agent concurrency controls
- Agent approval and HTTP 409 reconciliation (resolution conflicts handled without corrupting local state)
- RAG query failure reliability (ALLOW/DENY never fabricated on error)
- Monitoring alert reliability (no false-positive/false-negative alert raised on error)
- Audit provenance classification (backend-sourced vs local-fallback vs seeded-demonstration records distinguished)
- Inventory fallback transparency (local fallback clearly labeled, not silently presented as live backend data)
- React behavioral testing infrastructure (Vitest + jsdom + Testing Library)
- Accessibility and test-type-checking improvements for the new test suite

### Exact final test results
- Backend API tests (`npm run test:api`): **12 passing / 12**
- Client logic tests (`npm run test:web`): **102 passing / 102**
- React behavioral tests (`npm run test:ui`): **80 passing / 80**
- Aggregate (`npm test` = test:api && test:web && test:ui): **194 passing / 194**, 0 failing, 0 skipped

### Production build and TypeScript verification
- `npm run typecheck:test` (`tsc --project tsconfig.test.json --noEmit`): passed, no errors
- `npm run build` (`tsc --noEmit && vite build`): passed — production TypeScript check clean; Vite build succeeded (`dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js` emitted)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF line-ending notices on Windows)
- `npm ci --dry-run`: reported up to date — `package-lock.json` consistent with `package.json`

### Version and dependency information
- Node engines requirement: `>=22.12.0`
- Added dev dependencies: `vitest@^5.1.1`, `jsdom@^31.0.1`, `@testing-library/react@^16.3.3`, `@testing-library/dom@^10.4.2`, `@testing-library/jest-dom@^8.0.0`, `@testing-library/user-event@^14.6.13`
- `vite.config.ts` repointed `defineConfig` import to `vitest/config` and added a `test` block (`environment: 'jsdom'`, `include: ['tests/**/*.test.tsx']`, `setupFiles: ['tests/setupTests.ts']`, `globals: false`, `restoreMocks: true`)
- No production dependency version changes; no backend policy changes

### Known limitations
- Real-browser validation not verified (tests run under jsdom, not an actual browser)
- Guided-walkthrough modal accessibility incomplete
- No durable or tamper-evident governance ledger
- Synthetic data and simulated persona authorization only
- No production RAG retrieval integration
- No real agent tool execution
- Backend state is in-memory (not persisted)
- Clean `npm ci` reproducibility not independently verified in a clean environment (only `npm ci --dry-run` was run against the existing `node_modules`)
- Remaining test mock double assertions (some tests assert against mocked fetch/response doubles rather than a live backend)
- Potential stale informational message during overlapping reconciliation

### Implemented capabilities vs. future enterprise architecture
- Implemented now: typed client-side response validation, fail-closed handling of HTTP/network/parse failures across risk, agent, approval, RAG, and monitoring clients; behavioral test coverage of the React UI under those same failure modes.
- Deferred to future phases: durable/tamper-evident audit ledger, real identity/security/privacy/cloud approvals, production RAG retrieval and real agent tool execution, persistent backend state, independent reproducibility verification, and real-browser end-to-end validation.

### Git branch, commit scope, and checkpoint status
- Branch: `master`
- Intended commit scope: `package.json`, `package-lock.json`, `vite.config.ts`, `src/App.tsx`, the seven approved client `.mjs` modules and their `.d.mts` declarations, the approved test files and test setup, `tsconfig.test.json`, `BUILD_CHECKPOINT.md`
- Checkpoint status: **local engineering checkpoint only** — not production acceptance, not regulatory certification, no deployment authorized, no push performed

## P01-T01 canonical baseline audit (2026-11-21)

A read-only P01-T01 audit was performed against this checkpoint's commit (`072b1a650a10db728368ff28fbd16250c5e7413f`). Full findings, the nine-screen inventory, and the gap list are recorded in [GAP_REGISTER.md](GAP_REGISTER.md). Key outcomes:
- The 194/194 test count and clean production build above were independently re-executed during the audit and confirmed still current at this commit.
- The canonical P01-T01/RN01 reference documents (`Phase_01_Foundation_Architecture/`, `Task_Prompts/`, `RN_Reference_Prompts/`) were not found in this repository, so conformance to that canonical text could not be verified — see GAP-000 in the gap register.
- The canonical P01-T02 (MVP scope freeze: signed scope, non-goals, fixture inventory) is **not** satisfied by the "P01-T02 frontend API reliability and behavioral testing" milestone recorded above — no scope-freeze artifact exists in this repository. See GAP-001 and Section F of the gap register. Canonical P01-T02 remains open.

## P01-T01-R1 — canonical audit reconciliation and final acceptance (2026-11-21)

A reconciliation pass (task P01-T01-R1) finalized the above audit for acceptance. Repository state was confirmed unchanged (`HEAD` still `072b1a6`; no source, test, or dependency file modified). Full reconciliation detail is in [GAP_REGISTER.md Section I](GAP_REGISTER.md). Outcome:
- GAP-000 (canonical reference accessibility) was re-checked against the explicit path cited by this task; the `Canonical_References` directory still does not exist on the filesystem. Disposition unchanged: documentation-access limitation only, not an application defect, and does not block P01-T01 closure on repository evidence.
- GAP-001 (P01-T02 scope identity) reviewed: the historical `072b1a6` commit is preserved as valid API-reliability work; no scope-freeze artifact or approval exists or is claimed; canonical P01-T02 remains pending.
- GAP-002 through GAP-006 reviewed against current source; no change to any finding.
- **P01-T01 is ready to close on repository evidence.** Documentation-only change; no application code, tests, or dependencies were modified; nothing was staged, committed, or pushed.
- Recommended next task: canonical P01-T02 — MVP scope freeze (signed scope, non-goals, fixture inventory).

## Standing architecture decision and execution policy applied (2026-11-21)

Under the delegated Senior Solution Architect decision authority, the following is now formal status:

- **P01-T01: Accepted / closed on repository evidence.** GAP-000 closed administratively (documentation/reference-access process gap only; see GAP_REGISTER.md Sections I–J). GAP-001 through GAP-006 remain open/tracked as previously classified — no finding was closed by implementing new code, consistent with policy item 5 (accept synthetic-MVP limitations; do not build ahead of approved scope).
- **P01-T02 (canonical MVP scope freeze): drafted, not approved.** `P01-T02_SCOPE_PROPOSAL.md` proposes the MVP scope, exclusions, synthetic fixture inventory, and eight-minute demo journey, built from repository-observable evidence because the canonical authoritative product documents remain inaccessible (GAP-000). This is escalated to the product owner — see GAP_REGISTER.md Section K. No signature or approval has been fabricated.
- **P01-T03 (developer tooling): not started**, per policy item 9, pending P01-T02 scope approval.
- Baseline commit `072b1a650a10db728368ff28fbd16250c5e7413f` preserved unchanged throughout; no git push, commit, staging, or cloud/deployment action was taken.

## P01-T02 canonical scope freeze — APPROVED (2026-11-21)

The Product Owner approved the full M01–M08 target MVP scope as the intended delivery scope, delivered incrementally from the existing synthetic baseline. The exact decision and its boundaries are recorded in [P01_T02_APPROVAL_RECORD.md](P01_T02_APPROVAL_RECORD.md); the full scope matrix, eight-scene storyboard, synthetic fixture inventory, and accepted limitations are in [P01_T02_SCOPE_PROPOSAL.md](P01_T02_SCOPE_PROPOSAL.md) (now R4, with a consolidated fixture inventory added as Section C2).

**Target scope vs. implemented functionality — these are distinct and must not be conflated:**
- **Target MVP scope (M01–M08): APPROVED.** This is a scope-of-intent decision — it defines what the product is meant to become.
- **Implemented functionality: UNCHANGED by this approval.** Per `P01_T02_SCOPE_PROPOSAL.md` Sections A/B, no M01–M08 capability is complete today. M04 (AI evidence assistant) has no implementation at all. M01, M03, M07, M08 are partially implemented. M02, M05, M06 are simulated, not real. No application source code was modified to produce this approval.
- **Not approved by this decision:** budget/spend, cloud deployment, delivery dates, or acceptance of current implementation as complete. These remain separate, later gates per CLAUDE.md.
- The conversational nature of the Product Owner's approval (not a handwritten or cryptographic signature) is explicitly recorded in `P01_T02_APPROVAL_RECORD.md` rather than treated as a substitute for one.

GAP-001 (P01-T02 scope identity, GAP_REGISTER.md) is now resolved at the scope-of-intent level: a scope-freeze artifact exists, is approved, and is distinguished from implementation status. GAP-002 through GAP-006 (implementation gaps) remain open and tracked — this approval does not close them.

**P01-T03 (developer tooling) may now proceed**, per the Product Owner's explicit instruction to proceed after this checkpoint.

## P01-T03 — Developer tooling normalization (2026-11-21)

### Implemented scope
- **ESLint flat config** (`eslint.config.js`): `@eslint/js` recommended + `typescript-eslint` recommended (non-type-checked, proportionate to this app's size) applied repo-wide; browser globals for `src/**/*.{ts,tsx,mjs,mts}` and `tests/**/*.tsx`; Node globals for `server/**/*.mjs`, `tests/**/*.mjs`, `vite.config.ts`, `eslint.config.js`; `eslint-plugin-react-hooks` recommended rules and `eslint-plugin-react-refresh` (`only-export-components`) for `src`/`tests` TSX. `dist/`, `node_modules/`, `static-preview/` ignored. Two targeted, standard rule-option adjustments (not broad rule disables): `no-empty` with `allowEmptyCatch: true` (retry-loop pattern in `tests/api.test.mjs`) and `@typescript-eslint/no-unused-vars` with `ignoreRestSiblings: true` (the `const { x, ...rest } = obj` pattern used across the client-validator test files to build "missing field" payloads).
- Added `npm run lint` (`eslint .`).
- Fixed the 10 legitimate problems lint surfaced, all behavior-preserving:
  - `server/index.mjs`: unused `catch(e)` binding -> bindingless `catch`.
  - `src/App.tsx`: removed one genuinely dead local (`syntheticDemoStatus`, declared, never read, and triggering a separate `prefer-as-const` error) and one unused loop index in the audit timeline `.map`.
  - `src/apiClient.mjs`: removed a useless re-assignment of `data` to its already-current value (`null`) inside a catch block; added a one-line comment explaining why `data` is intentionally left `null` there. No change to the function's returned shape or the fail-closed HTTP-rejection behavior documented in the file's own header comment.
  - The remaining 6 were covered by the two rule-option adjustments above (rest-sibling destructuring in 3 test files; one empty `catch{}` in a startup-polling retry loop).
- **Secret scanning**: added `secretlint@^14.0.1` (MIT, pure JS, no binary download, actively maintained — a recognized free scanner) with `.secretlintrc.json` (the built-in `@secretlint/secretlint-rule-preset-recommend` preset) and `npm run scan:secrets` (`secretlint --secretlintrc .secretlintrc.json "**/*"`). Rejected candidates: the npm packages literally named `gitleaks`/`trufflehog`/`git-secrets` are unrelated/unmaintained squats on those names, not the real tools, and were not installed.
- Verified `.env.example` against actual `process.env`/`import.meta.env` usage in `server/index.mjs` and `src/apiClient.mjs`: all four documented variables (`VITE_API_BASE`, `PORT`, `DEMO_ONLY`, `CORS_ORIGIN`) are used; `NODE_ENV` is used but intentionally not listed (standard runtime-set variable, not a developer default). No credentials present. No changes made — already correct.
- Verified reproducible install in an isolated temp copy (outside this working tree, `node_modules`/`dist`/env files excluded) built from `git ls-files` plus the two new untracked tooling files: `npm ci` reproduced the full dependency tree from the committed lockfile (250 packages, 0 vulnerabilities), and `npm run lint` + `npm run build` both passed identically in that copy. The copy was deleted after verification; nothing in the main working tree was touched by it.

### Exact validation results (re-run after all P01-T03 changes)
- `node --version`: `v24.16.0`; `npm --version`: `11.13.0`
- `npm run lint`: **0 errors, 0 warnings** (exit 0)
- `npm run typecheck:test`: passed, no errors
- `npm run test:api`: **12 passing / 12**
- `npm run test:web`: **102 passing / 102**
- `npm run test:ui`: **80 passing / 80**
- `npm test` (aggregate): **194 passing / 194**, 0 failing, 0 skipped — unchanged from the P01-T02 checkpoint; no test was added or removed in P01-T03
- `npm run build`: passed — `tsc --noEmit` clean; Vite build succeeded (`dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js`)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF notices on Windows, consistent with prior checkpoints)

### Secret-scanning evidence and disclosed limitation
- `npm run scan:secrets` (working tree, respects `.gitignore`): **61 files scanned, 0 findings.**
- Git history: `secretlint` does not scan Git history. As a supplementary, explicitly non-comprehensive check, a regex sweep (`git log --all -p | grep -iE <api-key|secret-key|password=|AWS key id/secret patterns|private-key headers|GitHub/Slack/OpenAI-style token prefixes|bearer tokens>`) was run across the full history (all 5 commits at the time of this check): **0 matches.** This is a targeted pattern sweep, not a dedicated secret-scanning engine against history — it would miss secret formats outside the pattern list. Full confidence in history cleanliness is not claimed; only what was checked and found is reported.
- No paid or cloud-connected scanning service was used.

### Clean-install evidence
- Isolated copy (outside the repo, in the session scratch directory; `node_modules`, `dist`, and env files excluded): `npm ci` -> 250 packages added, 251 audited, 0 vulnerabilities, using the committed `package-lock.json` only.
- `npm run lint` and `npm run build` both passed in that isolated copy with output identical to the main working tree.
- External package retrieval: yes — `npm ci` resolved packages via npm's registry/cache mechanism (the same new devDependencies had already been fetched once earlier in this session's `npm install`); no package was manually vendored or copied into `node_modules`.

### Version and dependency information
- New devDependencies (all free, dev-only, no production impact): `eslint@^10.15.0`, `@eslint/js@^10.0.1`, `typescript-eslint@^8.73.0`, `eslint-plugin-react-hooks@^7.1.1`, `eslint-plugin-react-refresh@^0.5.8`, `globals@^17.14.0`, `secretlint@^14.0.1`.
- No production (`dependencies`) changes. No backend policy, governance, or authorization-semantics changes.

### Decisions accepted under delegated architecture authority
- Used `typescript-eslint` recommended (non-type-checked) rather than the stricter type-checked preset, proportionate to this repository's current size and to avoid a disproportionate `parserOptions.project` setup for a synthetic demo app.
- Used two narrow rule-option adjustments (`allowEmptyCatch`, `ignoreRestSiblings`) rather than broadly disabling `no-empty` / `no-unused-vars`, consistent with the instruction not to broadly disable important rules merely to pass.
- No CI pipeline, GitHub Actions, or branch policy was added (explicitly deferred to P01-T06).
- No backend persistence, authentication framework, policy engine, real RAG service, or agent integration was introduced.

### Known limitations / remaining risk carried forward
- Git-history secret scanning is a manual pattern sweep, not a dedicated scanner (see above) — unchanged risk, now explicitly disclosed rather than unaddressed.
- All P01-T02 known limitations (no durable audit ledger, synthetic-only data, no production RAG/agent execution, in-memory backend state, no real-browser end-to-end validation, the tracked client/server audit-seed mismatch) are unchanged by P01-T03 and remain open.
- Governance behavior (M02 three-gate logic, M06 mock-agent bounds, M05 RAG denial) was not touched by any lint fix — verified by the unchanged 194/194 test count and by review of each diff above.

## P01-T04-S1 — Hexagonal architecture: risk-evaluation vertical slice (2026-11-21)

### Scope
First controlled implementation slice of P01-T04 (RN04 — canonical API and Ports & Adapters). Only the `/api/risk/evaluate` vertical slice was extracted into domain/application/adapter layers. RAG, agents, approvals, monitoring and the UI were not touched. **P01-T04 is not fully complete** — see "Remaining P01-T04 work" below.

### Boundaries created
- **Domain** (`server/domain/riskEvaluation.mjs`): pure, deterministic `evaluateRisk(facts)`. Input facts (`legalApplicability`, `controlStatus`, `authorizationStatus`, each `PERMITTED/PROHIBITED/UNKNOWN`-shaped) and output decision (`decision`, `legalGate`, `controlGate`, `authorizationGate`) are explicit. No HTTP/DB/network/filesystem/env dependency, no AWS/Snowflake/LLM import. Gate precedence: a prohibited legal applicability blocks outright regardless of controls/authorization; otherwise approval requires legal-permitted AND controls-passed AND authorized — any unknown or failing fact among those falls back to `REVIEW_REQUIRED`, never `ELIGIBLE_FOR_APPROVAL`.
- **Application** (`server/application/riskEvaluationService.mjs`): `createRiskEvaluationService({ getSystemRiskFacts, recordAudit })` orchestrates lookup → domain decision → one audit record. No Express/HTTP request object, no React/frontend dependency; both ports are injected.
- **Adapters**: `server/adapters/localSystemFactsAdapter.mjs` holds the synthetic fixture-id-to-facts mapping (AI-001/002/003) — this is the only place system-specific synthetic identifiers appear; the domain module stays generic. A registered system outside that fixture map fails closed to fully `UNKNOWN` facts rather than guessing. The existing Node `http` entry point (`server/index.mjs`) is the adapter translating the parsed HTTP body into the service call and the result back into the existing JSON response.
- **Contracts** (`server/contracts/riskContract.mjs`): `validateRiskEvaluateRequest(body)` plus `RISK_ERROR_CATALOG` (`RISK_INVALID_REQUEST` → 400, `RISK_SYSTEM_NOT_FOUND` → 404).

### Request/response contract
- Request: unchanged — `POST /api/risk/evaluate { systemId: string }`.
- Success response: unchanged field set and values for all three existing fixtures — `{ systemId, legalGate, controlGate, authorizationGate, decision, policyVersion }`, `policyVersion: 'demo-v1'`, verified byte-for-byte against the pre-refactor handler for AI-001 (`ELIGIBLE_FOR_APPROVAL`), AI-002 (`REVIEW_REQUIRED`), AI-003 (`BLOCKED`).
- **Behavior change (additive, non-breaking to any existing test or UI code path):** a request with a missing/non-string/empty `systemId` now returns **400** `{ error: 'systemId is required and must be a non-empty string.' }` instead of falling through to a 404 lookup miss. An unknown-but-well-typed `systemId` still returns **404** `{ error: 'System not found' }`, unchanged. Verified no frontend code depended on the previous 400-vs-404 distinction for this edge case (`src/riskClient.mjs` only discriminates on the `apiRequest` outcome kind, not the specific status code or message).
- Audit behavior unchanged: exactly one `RISK` audit event per evaluation call, outcome `DENIED` for `BLOCKED`, `REVIEW` otherwise — same as the pre-refactor inline handler.

### Error catalog
| Code | HTTP status | Message |
|---|---|---|
| `RISK_INVALID_REQUEST` | 400 | `systemId is required and must be a non-empty string.` |
| `RISK_SYSTEM_NOT_FOUND` | 404 | `System not found` |

### Golden-test evidence
`tests/riskEvaluationDomain.test.mjs` includes two golden architecture tests:
1. Strips all `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*` env vars, traps `globalThis.fetch` to throw if called, then dynamically re-imports `server/domain/riskEvaluation.mjs` with a cache-busting query string and calls `evaluateRisk` — proving the module needs no cloud credentials and makes no network call to produce a correct decision (not just "no cloud config file exists").
2. Static source-text assertion that the domain file contains no `node:http`/`node:https`/`node:net`/`node:fs`/`node:dns`/`node:child_process`/`aws-sdk`/`@aws-sdk/`/`snowflake-sdk` import.

Both pass with no server process, no database, no external network, and no paid service.

### Full validation results (re-run after all P01-T04-S1 changes)
- `npm run lint`: 0 errors, 0 warnings
- `npm run scan:secrets`: 0 findings (working tree)
- `npm run typecheck:test`: passed, no errors
- `npm run test:api`: **42 passing / 42** (12 pre-existing HTTP tests unchanged + 4 new HTTP-level risk tests + 26 new domain/application/adapter/contract unit tests — corrected in the P01-T04-S2 checkpoint below; the total of 42 was already correct, only this internal split was previously mis-stated as 5+25)
- `npm run test:web`: **102 passing / 102** (unchanged)
- `npm run test:ui`: **80 passing / 80** (unchanged)
- `npm test` (aggregate): **224 passing / 224**, 0 failing, 0 skipped
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF Windows notices)
- Manual live-server smoke test (`node server/index.mjs`): confirmed AI-001 returns the full unchanged approval contract, `{}` returns the new 400, and an unknown system id returns the preserved 404.

### New test files
- `tests/riskEvaluationDomain.test.mjs` — domain unit tests (approved/review/prohibited fixtures, precedence, unknown-fact fail-closed cases, determinism, two golden architecture tests)
- `tests/localSystemFactsAdapter.test.mjs` — adapter unit tests (known fixtures, unknown system → null)
- `tests/riskEvaluationService.test.mjs` — application service unit tests (contract shape, SYSTEM_NOT_FOUND, audit recording)
- `tests/riskContract.test.mjs` — request validation unit tests
- `tests/api.test.mjs` — 4 new HTTP-level cases appended (approved fixture full contract, unknown system 404, malformed request 400, single-audit-event assertion); the 12 pre-existing cases are unmodified

### Remaining P01-T04 work (not done in this slice)
- RAG, agent-propose/resolve, approval and monitoring routes remain inline in `server/index.mjs` — not extracted into domain/application/adapter layers.
- No formal OpenAPI/JSON-schema document was produced; the typed contract is the `.mjs` validator plus its JSDoc, consistent with the existing `.mjs` + `.d.mts` pattern used for client code — a `.d.mts` contract file for the server was not added in this slice since `tsconfig.json`/`tsconfig.test.json` do not include `server/` (server remains plain JS, unchanged from prior checkpoints).
- No architecture decision record was written; reserved for P01-T05 per task instructions.
- Synthetic-only demo policy continues; this slice implements no real legal/control/authorization source of record and makes no such claim.

### Accepted limitations
- The `server/` directory is still not covered by `tsc` (no `allowJs`/`checkJs`, not in `tsconfig.json` includes) — consistent with pre-existing project structure, not a regression introduced here.
- The three synthetic fixture mappings (AI-001/002/003) remain hard demo identifiers inside the local adapter; a real facts source would require a new adapter implementing the same `getSystemRiskFacts(systemId)` port shape, not a domain change.

## P01-T04-S2 — Hexagonal architecture: mock-agent governance vertical slice (2026-11-21)

Approved baseline for this slice: commit `e5b8a7de06b9273fd34fed2e2ab43c36d12eb08b` (P01-T04-S1), 224 passing tests.

### Scope
Second controlled implementation slice of P01-T04 (RN04). Only the `/api/agent/propose` and `/api/agent/resolve` mock-agent vertical slice was extracted into domain/application/adapter/contract layers. RAG, risk-evaluation, approval and monitoring routes, and the React UI, were not touched. **P01-T04 is still not fully complete** — see "Remaining P01-T04 work" below.

### Boundaries created
- **Domain** (`server/domain/agentAuthorization.mjs`): two pure, deterministic functions.
  - `evaluateMockAgentProposal({ amount })` — amount ≤ 100 → `ALLOW`; 100 < amount ≤ 500 → `REQUIRE_APPROVAL`; amount > 500 → `DENY`. A missing/non-numeric/non-finite/negative amount fails closed to `DENY` (never `ALLOW`).
  - `evaluateMockAgentResolution({ pendingDecisionId, submittedDecisionId, role, allow })` — precedence: no pending action → rejected; submitted id ≠ pending id → rejected as stale (this is also how a replay after a prior resolution is caught, since the pending id is `null` by then); role ≠ `'approver'` → rejected as unauthorized; otherwise `APPROVED` only when `allow === true`, else `DENIED`.
  - Neither function performs any action, calls any tool, or has any HTTP/DB/network/filesystem/cloud-SDK/environment dependency.
- **Application** (`server/application/agentGovernanceService.mjs`): `createAgentGovernanceService({ getPending, setPending, generateDecisionId, recordAudit })`.
  - `proposeMockAction(amount)` — runs the domain proposal decision, generates a decision id, stores a pending record only when the effect is `REQUIRE_APPROVAL` (otherwise clears/replaces pending with `null`), records one audit event, returns the full response.
  - `resolvePendingAction({ decisionId, role, allow })` — reads current pending state, runs the domain resolution decision against it, and only on success records one audit event and clears pending; a rejected resolution leaves the pending action untouched.
- **Adapter** (`server/adapters/inMemoryAgentPendingStore.mjs`): `createInMemoryAgentPendingStore()` — single-slot in-memory `{getPending, setPending}` pair, matching the pre-existing single-pending-action semantics (a new proposal always replaces whatever was previously pending, resolved or not). Not durable, not shared across processes.
- **Contracts** (`server/contracts/agentContract.mjs`): `validateAgentProposeRequest(body)` plus `parseAgentResolveRequest(body)` and `AGENT_ERROR_CATALOG`.

The existing Node `http` entry point (`server/index.mjs`) remains the HTTP adapter: it now delegates to `agentGovernanceService` and reads/writes `agentPendingStore`, replacing the previous module-level `let pending` variable. The decision-id generator (`() => \`DEC-${++counter}\``) intentionally still shares the same `counter` variable used for audit event ids (`EVT-*`), preserving the exact pre-existing id-generation behavior; this is an implementation detail, not an externally observable contract.

### Request/response contracts (unchanged)
- `POST /api/agent/propose { amount: number }` → `{ decisionId, effect: 'ALLOW'|'REQUIRE_APPROVAL'|'DENY', reason, pending: { decisionId, amount, tool: 'mock_refund', status: 'PENDING' } | null }`. Verified byte-for-byte identical to the pre-refactor handler for amounts 0, 100, 100.01, 500, 500.01, 750.
- `POST /api/agent/resolve { decisionId, role, allow }` → success: `{ effect: 'APPROVED'|'DENIED', executed: false, note: 'No real tool was executed' }`. `executed: false` is always returned; no real tool is ever called.
- `GET /api/state` → `pending` field is now sourced from `agentPendingStore.getPending()` instead of a bare module variable; value and shape unchanged.

### Error catalog (agent)
| Code | HTTP status | Message |
|---|---|---|
| `AGENT_INVALID_AMOUNT` | 400 | `Amount must be between 0 and 100000` |
| `AGENT_NO_PENDING_ACTION` | 409 | `No action is pending` |
| `AGENT_STALE_DECISION` | 409 | `Decision is stale` |
| `AGENT_UNAUTHORIZED_ROLE` | 403 | `Independent approver role is required in demo` |

All four messages/status codes are byte-for-byte identical to the pre-refactor inline handler.

### Amount and approval invariants (verified)
- CAD 0 → `ALLOW`. CAD 100 (ceiling, inclusive) → `ALLOW`. CAD 100.01 (just above ceiling) → `REQUIRE_APPROVAL`. CAD 500 (hard cap, inclusive) → `REQUIRE_APPROVAL`, not `DENY`. CAD 500.01 and CAD 750 (above hard cap) → `DENY`.
- A denial above the hard cap cannot be overridden by any other fact — enforced by precedence in the domain function (checked unconditionally before the review-range check).
- Invalid/missing amount facts (`undefined`, non-finite, negative, non-numeric, object/array) fail closed to `DENY` at the domain level; at the HTTP boundary the same cases are rejected with 400 before ever reaching the domain (contract-level validation), so an invalid amount can never reach a pending/approved state by either path.
- A new proposal always replaces whatever was previously pending, including an unresolved one (single-pending-slot semantics) — preserved exactly as before; verified both at the application-service level (unit test) and over HTTP (integration test), including that the old decision id then resolves to `409 No action is pending`, not `409 Decision is stale`.

### Stale and replay protection evidence
- A submitted decision id that does not match the current pending action's id is rejected with `409 Decision is stale`, even when the role is a valid approver and `allow: true` — verified at the domain, application, and HTTP layers.
- Decision precedence: a stale/mismatched id is rejected as stale even when the role is simultaneously invalid, matching the pre-existing check order (stale check before role check) — verified with an explicit precedence test.
- Replay: resolving the same decision id again after it was already resolved is rejected with `409 No action is pending` (not re-approved, not treated as a new stale id, since pending is `null` once cleared) — verified at the application and HTTP layers.
- An unauthorized/unresolved attempt (wrong role, stale id) never clears the pending action — verified by re-reading `getPending()`/`GET /api/state` immediately afterward and confirming the pending record is still present.

### Mock-only execution guarantee
- `resolvePendingAction` always returns `executed: false` and the literal note `'No real tool was executed'` — unconditionally, for both `APPROVED` and `DENIED` outcomes.
- The domain and application modules call no HTTP client, no `fetch`, and reference no payment/refund/transfer API. Unit tests trap `globalThis.fetch` to throw during `proposeMockAction`/`resolvePendingAction` calls and assert no exception is raised, proving no network call is attempted.
- No real identity/IAM, no Cognito, no payment API, and no new persistence technology were introduced; the mock tool name (`'mock_refund'`) and its bound, one-use-per-decision-id nature are unchanged from the pre-existing implementation.

### Golden domain-isolation test
`tests/agentAuthorizationDomain.test.mjs` includes a behavioral (not merely static) isolation test: it strips all `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*` env vars, traps `globalThis.fetch` to throw on any call, dynamically re-imports `server/domain/agentAuthorization.mjs` with a cache-busting query string, and exercises both domain functions (`ALLOW`/`REQUIRE_APPROVAL`/`DENY` proposal outcomes and an `APPROVED` resolution) — asserting correct decisions and that no network call was ever attempted. Runs with no cloud credentials, no database, no backend server process, no network call, and no payment service.

### Full validation results (re-run after all P01-T04-S2 changes)
- `npm run lint`: 0 errors, 0 warnings (exit 0)
- `npm run scan:secrets`: 0 findings (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run test:api`: **120 passing / 120** (exit 0) — the 42 from P01-T04-S1 (unchanged) + 78 new: `tests/agentApi.test.mjs` (18 new HTTP-level cases), `tests/agentAuthorizationDomain.test.mjs` (27 domain unit/golden tests), `tests/agentGovernanceService.test.mjs` (12 application-service unit tests), `tests/inMemoryAgentPendingStore.test.mjs` (4 adapter unit tests), `tests/agentContract.test.mjs` (17 contract unit tests)
- `npm run test:web`: **102 passing / 102** (unchanged, exit 0)
- `npm run test:ui`: **80 passing / 80** (unchanged, exit 0)
- `npm test` (aggregate): **302 passing / 302**, 0 failing, 0 skipped (exit 0)
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (exit 0)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF Windows notices)
- Manual live-server smoke test (`node server/index.mjs`): confirmed CAD 500 → `REQUIRE_APPROVAL`, CAD 500.01 → `DENY`, an unauthorized-role resolve attempt → 403, a valid approver resolve → `{"effect":"APPROVED","executed":false,...}`, and a replay of the same decision id → 409.

### New test files
- `tests/agentAuthorizationDomain.test.mjs` — domain unit tests (all amount boundaries, invalid-fact fail-closed cases, resolution precedence including the stale-before-role-check order, determinism, golden domain-isolation test)
- `tests/inMemoryAgentPendingStore.test.mjs` — adapter unit tests
- `tests/agentGovernanceService.test.mjs` — application-service unit tests (propose/resolve orchestration, single-pending-slot replacement, audit side effects, replay rejection, no-network-call assertion)
- `tests/agentContract.test.mjs` — request validation/parsing unit tests, including the `Number(null) === 0` and `Number([]) === 0` coercion quirks inherited unchanged from the pre-existing `Number(b.amount)` logic
- `tests/agentApi.test.mjs` — new, self-contained HTTP-level test file (own spawned server instance) covering all amount boundaries, the full pending lifecycle, stale/replay/unauthorized-role rejection, explicit denial, audit side effects, and the unchanged successful contract shape; kept separate from `tests/api.test.mjs` to avoid disturbing that file's existing sequential-state-dependent test order

### Remaining P01-T04 work (not done in this slice)
- RAG, approval and monitoring routes remain inline in `server/index.mjs` — not extracted into domain/application/adapter layers.
- No formal OpenAPI/JSON-schema document was produced, consistent with the S1 decision to use `.mjs` validators plus JSDoc rather than a separate schema format.
- No architecture decision record was written; reserved for P01-T05.
- No real identity/authentication, IAM, Cognito, or payment integration was added or implied; the demo `role` field remains a client-supplied, unauthenticated persona selector, not trusted backend identity.

### Accepted limitations and material risks carried forward
- The demo "approver" role check (`role === 'approver'`) is a request-body field with no authentication, session, or signature behind it — anyone who can call the API can claim any role. This is unchanged from the pre-refactor implementation and is explicitly a synthetic-demo limitation, not a security control.
- The decision-id counter and audit-event counter remain the same shared in-process variable; this is cosmetic/implementation-only and not an externally observable or tested invariant, but is noted here for transparency.
- Pending state is in-memory and single-slot per process; it is not durable, not tamper-evident, and does not survive a process restart — unchanged from the pre-existing implementation and consistent with the synthetic-only demo scope.
- The three AGENT_ERROR_CATALOG rejection codes (`NO_PENDING_ACTION`, `STALE_DECISION`, `UNAUTHORIZED_ROLE`) are new internal names introduced by this slice for the pre-existing HTTP status/message pairs; they are not exposed in the HTTP response body (only `status` and `message` are), so no client-visible contract changed.
- **Carried-forward P01-T04-S2 limitation, to be hardened before full M06 capability acceptance or real integrations:** an explicit null mock-refund amount is coerced to zero under existing compatibility behavior (`Number(null) === 0` in `validateAgentProposeRequest`), so `{amount: null}` is treated as a valid CAD 0 request rather than rejected. This is unchanged by P01-T04-S3 (agent code was not touched in this slice) and remains open.

## P01-T04-S3 — Hexagonal architecture: governed RAG vertical slice (2026-11-21)

Approved baseline for this slice: commit `3cbda4f987a47aa9a98871719e98c1a1368a6d81` (P01-T04-S2), branch `master`, clean working tree, 302 passing tests.

### Scope
Third controlled implementation slice of P01-T04 (RN04 — canonical API and Ports & Adapters). Only the `/api/rag/query` synthetic governed-RAG vertical slice was extracted into domain/application/adapter/contract layers. Risk-evaluation, agent-propose/resolve, approval and monitoring routes, and the React UI, were not touched. This is an architecture extraction of the existing **synthetic** demo behavior, not an implementation of real Snowflake-backed retrieval, source-level ACL enforcement, or model inference — none of those existed before this slice and none were added. **P01-T04 is still not fully complete** — see "Remaining P01-T04 work" below.

### Existing vs. simulated behavior confirmed during baseline review (Phase A)
Before this slice, `/api/rag/query` was a single inline handler in `server/index.mjs`:
- Request fields: `query` (any type, coerced via `String(value || '')`), `role` (any type, coerced via `String(value || 'grc')`, defaulting to `'grc'`).
- Normalization: the coerced query was truncated to 600 characters (`.slice(0,600)`) *before* the empty/whitespace check and *before* restricted-keyword detection — an over-length query was silently truncated, never rejected, and a restricted term appearing only past character 600 was never seen.
- Demo role handling: only the literal role `'auditor'` was distinguished (a different synthetic answer string); every other role — including the default `'grc'`, any missing role, or any unrecognized string — received the same generic customer-support-persona answer. The role was never validated or rejected; it is a client-supplied, unauthenticated persona selector, not trusted identity.
- Restricted-query detection: a single case-insensitive regex over the (already-truncated) query text: `/restricted|confidential|secret|salary|internal only|private|hr records/i`. This is explicitly a **lexical keyword match over the query string itself**, not real content-level access control, source-level ACL enforcement, or any model-based classification — no actual knowledge source or document was ever consulted.
- Response fields: `effect` (`'ALLOW'`|`'DENY'`), `answer` (string), `sources` (array of `{label, id}`, empty on DENY), `policy` (always the literal `'RAG-ACL-02'`).
- Citation/source behavior: on ALLOW, exactly two fixed synthetic sources (`SRC-001 "Support Policy v1.3"`, `SRC-004 "Data Access Standard"`); on DENY, always an empty array — no source information was ever computed or available to leak on a denial.
- HTTP error behavior: an empty/whitespace-only (post-truncation) query → `400 {error:'Query required'}`. A request body that is the literal JSON `null` throws when `.query` is read off `null`, which is caught by the server's existing top-level try/catch and surfaces as `400 {error:'Invalid request body'}` — a different message than the empty-query case. Any other malformed-but-non-null body (a bare string, number, array, or boolean) safely returns `undefined` for `.query` via normal JS property access and falls through to the same `400 {error:'Query required'}` path.
- Audit-event side effects: exactly one audit event logged per call — `('RAG','Restricted source request denied','DENIED')` on DENY, `('RAG','Permitted synthetic knowledge question','ALLOWED')` on ALLOW.
- Confirmed: the pre-extraction handler performed no real Snowflake retrieval, no source-level ACL enforcement, and no model inference of any kind — it is entirely synthetic, deterministic string logic.

### Boundaries created
- **Domain** (`server/domain/ragAuthorization.mjs`): two pure, deterministic functions, deliberately kept separate.
  - `detectRestrictedKeywordMatch(normalizedQueryText)` — the lexical-only heuristic, explicitly documented in its own header comment as **not** real content-level access control. Fails closed to `true` (treated as restricted) on any non-string input.
  - `evaluateRagAuthorization({ restrictedKeywordMatch })` — the fail-closed gate decision over that explicit boolean fact. A missing, non-boolean, or `true` fact resolves to `DENY`; only an explicit `false` resolves to `ALLOW`. This function has no notion of sources, citations, or an answer at all — by construction, a DENY decision object cannot carry permitted-source information, because the type never has such a field.
  - Neither function has any HTTP, database, network, filesystem, cloud-SDK or environment dependency. The caller-supplied demo `role` is never read by either function — consistent with "do not treat the caller-supplied role as trusted authentication."
- **Application** (`server/application/ragQueryService.mjs`): `createRagQueryService({ getPermittedSources, generateAnswer, recordAudit })`. `evaluateQuery({ query, role })` derives the restricted-keyword fact, runs the domain decision, and on DENY returns `{effect:'DENY', answer:<fixed denial text>, sources:[], policy}` and records one `DENIED` audit event **without ever calling the source-lookup port** (verified by a unit test that makes that port throw on a DENY path and asserts it is never reached). On ALLOW, it calls the injected answer generator and source-lookup ports and records one `ALLOWED` audit event. No dependency throw is caught or swallowed — a failing injected port propagates as a thrown error rather than resolving to a fabricated success, and in that case **no audit event is recorded at all** (audit is only ever written after an evaluation actually completes).
- **Adapter** (`server/adapters/localRagKnowledgeAdapter.mjs`): `getPermittedSources()` returns the same two fixed synthetic sources as before (a fresh array copy each call, no shared mutable state); `generateSyntheticAnswer({role})` returns the same two fixed answer strings, byte-for-byte unchanged. This is explicitly documented as a local demo fixture, not a real retrieval system, vector store, or LLM call.
- **Contracts** (`server/contracts/ragContract.mjs`): `validateRagQueryRequest(body)` plus `RAG_ERROR_CATALOG`. Preserves every pre-extraction coercion quirk verbatim (see Phase A notes above), including the deliberate choice **not** to defensively guard against a `null` body, so that a literal null body still throws out of this function and is still caught by the same top-level HTTP handler in `server/index.mjs`, producing the same `400 "Invalid request body"` as before.
- `server/index.mjs` now delegates `/api/rag/query` to `validateRagQueryRequest` + `ragQueryService.evaluateQuery`, replacing the inline handler. No other route was touched.

### Request/response contract (unchanged)
- Request: unchanged — `POST /api/rag/query { query: string, role?: string }`.
- Success response: unchanged field set and values — `{ effect, answer, sources, policy }` — verified byte-for-byte against the pre-refactor handler for a permitted query, a restricted query, and the auditor-role variant.
- No behavior change to any existing test or UI code path: the frontend's `isRagQueryResponse`/`classifyRagOutcome` (`src/ragClient.mjs`) and the mocked-fetch React behavioral tests (`tests/RagMonitoring.test.tsx`) were not touched and continue to pass unmodified against this contract.

### Minimal error catalog
| Code | HTTP status | Message | When |
|---|---|---|---|
| `RAG_INVALID_REQUEST` | 400 | `Query required` | Query is empty/whitespace-only after normalization, or the body is a non-null, non-object-with-a-query-field value (string/number/array/boolean) |
| *(uncataloged, pre-existing)* | 400 | `Invalid request body` | Body is the literal JSON `null`, or the raw body is not valid JSON at all — both caught by the existing top-level HTTP handler, not by `ragContract.mjs` |

### Allowed vs. denied behavior and citation-isolation evidence
- ALLOW: returns the existing two fixed synthetic sources and the existing role-differentiated answer text (auditor vs. default), unchanged.
- DENY: returns the existing fixed denial answer text and an always-empty `sources: []`.
- Citation isolation is enforced at three independent layers, each separately tested: (1) the domain's `evaluateRagAuthorization` return type has no `sources`/`answer` field at all, so a DENY decision cannot structurally carry one; (2) the application service's DENY branch never calls `getPermittedSources`, verified by a unit test that makes that port throw if invoked; (3) an HTTP-level test asserts that a denied response's full JSON serialization contains none of the permitted source ids, labels, or any restricted keyword substrings the query itself contained. No test found any path by which a denied request's response body, audit description, or HTTP status could include permitted source content.

### Golden-test results
`tests/ragAuthorizationDomain.test.mjs` includes a golden architecture test following the same pattern as the S1/S2 slices: strips all `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*` env vars, traps `globalThis.fetch` to throw if called, dynamically re-imports `server/domain/ragAuthorization.mjs` with a cache-busting query string, and exercises both domain functions end to end (restricted detection → DENY, permitted detection → ALLOW) — asserting correct decisions and that no network call was ever attempted. A companion static-source test asserts the domain file contains no `node:http`/`node:https`/`node:net`/`node:fs`/`node:dns`/`node:child_process`/`aws-sdk`/`@aws-sdk/`/`snowflake-sdk` import. **Result: both pass**, with no server process, no database, no external network, and no paid service.

### Full validation results (re-run after all P01-T04-S3 changes)
- `npm run lint`: 0 errors, 0 warnings (exit 0)
- `npm run scan:secrets`: 0 findings (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run test:api`: **174 passing / 174** (exit 0) — the 120 from P01-T04-S2 (unchanged) + 54 new: `tests/ragApi.test.mjs` (16 new HTTP-level cases, self-contained spawned server on its own port, following the `agentApi.test.mjs` pattern), `tests/ragAuthorizationDomain.test.mjs` (14 domain unit/golden tests), `tests/ragQueryService.test.mjs` (11 application-service unit tests), `tests/localRagKnowledgeAdapter.test.mjs` (4 adapter unit tests), `tests/ragContract.test.mjs` (11 contract unit tests)
- `npm run test:web`: **102 passing / 102** (unchanged, exit 0) — `tests/ragClient.test.mjs` untouched and still passing against the unchanged frontend contract
- `npm run test:ui`: **80 passing / 80** (unchanged, exit 0) — `tests/RagMonitoring.test.tsx` untouched
- `npm test` (aggregate): **356 passing / 356**, 0 failing, 0 skipped (exit 0)
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (exit 0)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF Windows notices, consistent with every prior checkpoint)

### Existing vs. simulated features (explicit, per CLAUDE.md source-of-truth rule)
- **Actually implemented by this slice:** a pure domain decision function, an application orchestration service, a local adapter, and a request contract/error catalog for the pre-existing synthetic ALLOW/DENY behavior — a structural extraction, verified behavior-preserving by the full test suite.
- **Still simulated, not real (unchanged by this slice):** restricted-keyword detection is lexical string matching only, not content-level access control; there is no real Snowflake retrieval, no vector store, no source-level ACL system, and no LLM/Bedrock call anywhere in this path; the two "permitted sources" are hardcoded synthetic fixtures, not a real document registry.

### New test files
- `tests/ragAuthorizationDomain.test.mjs` — domain unit tests (permitted/restricted/case-insensitive/embedded-keyword detection, fail-closed invalid-fact handling, determinism, no sources/answer field on the decision type, golden domain-isolation test, static import-absence test)
- `tests/ragQueryService.test.mjs` — application-service unit tests (ALLOW/DENY orchestration, DENY never calls the source port, auditor vs. unsupported-role answer selection, exactly-one-audit-event on both paths, no-network-call assertion, no-fabricated-success-on-dependency-failure for both the answer generator and the source lookup, optional `recordAudit`)
- `tests/localRagKnowledgeAdapter.test.mjs` — adapter unit tests (existing fixed citation identifiers, fresh-array-per-call, auditor vs. default answer text)
- `tests/ragContract.test.mjs` — request validation/normalization unit tests, including the preserved 600-character-truncation-before-restricted-check quirk, the `String(value || ...)` coercion quirk, and the deliberate non-guarded `null`-body throw
- `tests/ragApi.test.mjs` — new, self-contained HTTP-level test file (own spawned server instance, port range 35000–35999) covering the full existing response contract for ALLOW/DENY, case-insensitive and embedded-keyword restriction, empty/whitespace query, literal-null-body and invalid-JSON 400 behavior, over-length-query truncation, auditor/unsupported/missing-role answer selection, citation-leakage absence on DENY, and exactly-one-audit-event on both ALLOW and DENY — kept separate from `tests/api.test.mjs` (whose single pre-existing RAG test is unmodified) to avoid disturbing that file's existing sequential-state-dependent test order, consistent with the `agentApi.test.mjs` precedent from P01-T04-S2.

### Remaining P01-T04 work (not done in this slice)
- Approval and monitoring routes remain inline in `server/index.mjs` — not extracted into domain/application/adapter layers.
- No formal OpenAPI/JSON-schema document was produced, consistent with the S1/S2 decision to use `.mjs` validators plus JSDoc rather than a separate schema format.
- No architecture decision record was written; reserved for P01-T05.
- This slice implements no real legal/content-level access control, no real Snowflake-backed RAG retrieval, and makes no such claim; the synthetic-only demo policy continues unchanged.
- The React UI, agent workflow, and risk evaluator were not modified, per this slice's explicit restriction.

### Accepted limitations
- The lexical restricted-keyword regex is, and remains, a demo heuristic — it is not source-level access control and would not catch a restricted-content request phrased without one of its fixed keywords. This is an unchanged pre-existing limitation, now explicitly documented rather than implicitly assumed.
- The 600-character truncate-before-check order means a restricted keyword placed only past character 600 of a query is never detected — an unchanged pre-existing quirk, now covered by an explicit regression test rather than being an undocumented edge case.
- `server/` remains outside `tsc` coverage (plain JS, no `.d.mts` contract files), consistent with the S1/S2 precedent.
- The previously accepted P01-T04-S2 limitation (null mock-refund amount coerced to zero) is unchanged and is restated above; agent code was not touched by this slice.

### Clerical correction (S3 file count)
The S3 checkpoint entry above does not itself state a file count; the actual `git` commit for P01-T04-S3 (`6f54c7074aa4e1cb9c32dcd37a7ee327af565f20`) lists **12 changed files**, not a different number — recorded here per the S4 task instruction to correct any clerical mismatch.

## P01-T04-S4 — Hexagonal architecture: approval governance vertical slice (2026-11-21)

Approved baseline for this slice: commit `6f54c7074aa4e1cb9c32dcd37a7ee327af565f20` (P01-T04-S3), branch `master`, clean working tree, 356 passing tests.

### Scope
Fourth controlled implementation slice of P01-T04 (RN04 — canonical API and Ports & Adapters). Only the `POST /api/approval` Approval Inbox vertical slice was extracted into domain/application/adapter/contract layers. Risk-evaluation, agent-propose/resolve, RAG-query and monitoring routes, and the React UI, were not touched. This is a distinct workflow from the mock-agent action-resolution workflow already extracted in P01-T04-S2 — the Approval Inbox reviews a governance decision directly (no pending-action lifecycle, no decision-id staleness/replay check), while the agent workflow resolves a proposed tool action. **P01-T04 is still not fully complete** — see "Remaining P01-T04 work" below.

### Existing behavior confirmed during baseline review (Phase A)
Before this slice, `POST /api/approval` was a single inline handler in `server/index.mjs`:
- Request fields: `role` (read directly off the parsed body, no coercion), `approve` (read directly, no coercion).
- Role check: `if (b.role !== 'approver') return 403 {error:'Independent approver role required'}` — a strict equality check against the literal demo role name; any other value (missing, wrong string, wrong type) is rejected the same way.
- Decision: `approvalStatus = b.approve === true ? 'APPROVED_DEMO' : 'REJECTED'` — a strict `true` check; any other `approve` value (missing, falsy, or a truthy non-boolean) resolves to `REJECTED`, never `APPROVED_DEMO`.
- State: a single module-level `let approvalStatus = 'PENDING'` variable, mutated in place by the handler and read back by `GET /api/state`.
- Audit: exactly one audit event per successful (i.e., role-authorized) decision — `('APPROVAL', 'Review decision: ' + approvalStatus, approvalStatus==='REJECTED' ? 'DENIED' : 'ALLOWED')`. An unauthorized (403) request never reaches this line, so it never records an audit event and never mutates `approvalStatus`.
- HTTP error behavior: a literal JSON `null` body throws when `.role` is read off it, caught by the server's existing top-level try/catch, surfacing as `400 {error:'Invalid request body'}` — the same pattern already documented for the S3 RAG slice. Any other non-null malformed body (string/number/array/boolean) returns `undefined` for `.role` via normal property access (no throw) and is rejected the same way as a missing role, with 403.
- Confirmed gaps (per CLAUDE.md "do not invent capabilities" and this task's Phase A instruction): the endpoint enforces **none** of trusted identity, independently verified separation of duties, system/model version binding, evidence readiness, critical-control closure, or expiration/replay protection. The `role` field is a client-supplied, unauthenticated persona selector — identical in nature to the `role` field already documented as untrusted in the P01-T04-S2 agent checkpoint.
- `src/approvalClient.mjs`/`.d.mts` (frontend response classifier) and `tests/AgentApproval.test.tsx` (React behavioral tests, mocked-fetch only) were inspected and confirmed unchanged by this slice; they only consume the unchanged `{approvalStatus}` response shape and never see server internals.

### Boundaries created
- **Domain** (`server/domain/approvalAuthorization.mjs`): one pure, deterministic function, `evaluateApprovalDecision({ role, approve })`. Precedence: a role other than the demo approver role (`'approver'`) rejects as `UNAUTHORIZED_ROLE` outright, regardless of `approve` — this also fails closed on a missing, non-string, or unsupported role. Otherwise, the outcome is `APPROVED_DEMO` only when `approve` is strictly `true`; any other value (including a missing or truthy non-boolean `approve`) resolves to `REJECTED`. Explicitly documented in its own header comment as simulated demo-role enforcement, not authenticated independent approval. No HTTP, database, network, filesystem, cloud-SDK or environment dependency; no side effects.
- **Application** (`server/application/approvalGovernanceService.mjs`): `createApprovalGovernanceService({ getApprovalStatus, setApprovalStatus, recordAudit })`. `submitApprovalReview({ role, approve })` runs the domain decision and, only on an authorized outcome, writes the new status through the injected port and records exactly one audit event; an unauthorized outcome returns `{ ok: false, rejection }` without calling either port. A thrown error from either injected port propagates rather than being swallowed into a fabricated success (verified by a unit test for each port).
- **Adapter** (`server/adapters/inMemoryApprovalStatusStore.mjs`): `createInMemoryApprovalStatusStore(initial='PENDING')` — a single in-memory status value, replacing the pre-existing module-level `let approvalStatus` variable. Not durable, not shared across processes, not a signed or tamper-evident record.
- **Contract** (`server/contracts/approvalContract.mjs`): `parseApprovalRequest(body)` plus `APPROVAL_ERROR_CATALOG`. Deliberately does not guard against a `null` body (same pattern as `ragContract.mjs` from S3), so a literal `null` body still throws and is still caught by the existing top-level HTTP handler, producing the same `400 "Invalid request body"` as before. All other body shapes are read without coercion, preserving the pre-existing strict `=== 'approver'` / `=== true` comparisons.
- `server/index.mjs` now delegates `POST /api/approval` to `parseApprovalRequest` + `approvalGovernanceService.submitApprovalReview`, replacing the inline handler, and `GET /api/state` now reads `approvalStatus` from `approvalStatusStore.getApprovalStatus()` instead of the removed module-level variable. No other route was touched.

### Request/response contract (unchanged)
- Request: unchanged — `POST /api/approval { role: string, approve: boolean }`.
- Success response: unchanged — `{ approvalStatus: 'APPROVED_DEMO' | 'REJECTED' }`, verified byte-for-byte against the pre-refactor handler for `{role:'approver',approve:true}` and `{role:'approver',approve:false}`.
- 403 response: unchanged — `{ error: 'Independent approver role required' }`.
- `GET /api/state`: `approvalStatus` field unchanged in shape and initial value (`'PENDING'`); now sourced from the adapter instead of a bare variable.
- No behavior change to any existing test or UI code path: `src/approvalClient.mjs`'s `isApprovalResponse`/`classifyApprovalOutcome` and `tests/AgentApproval.test.tsx`'s mocked-fetch React behavioral tests continue to pass unmodified against this contract.

### Error catalog
| Code | HTTP status | Message |
|---|---|---|
| `APPROVAL_UNAUTHORIZED_ROLE` | 403 | `Independent approver role required` |

Byte-for-byte identical to the pre-refactor inline handler's status and message.

### Approval, rejection and state/audit consistency (verified)
- An independent demo approver (`role:'approver'`) with `approve:true` -> `APPROVED_DEMO`; with `approve:false` -> `REJECTED`. Both transition `GET /api/state`'s `approvalStatus` and record exactly one audit event (`ALLOWED` / `DENIED` respectively).
- A missing role, the business-owner role, the GRC-analyst role, and the auditor role are all rejected with 403 and **never** mutate `approvalStatus` and **never** record an audit event — verified independently at the domain, application, and HTTP layers.
- A missing `approve` field, and a truthy non-boolean `approve` value (`'true'`, `1`, `'yes'`, `[]`, `{}`), for an otherwise-authorized role resolve to `REJECTED`, never `APPROVED_DEMO` — verified at all four layers.
- Existing repeated-submission semantics preserved exactly: there is no idempotency guard; a later authorized submission always overwrites whatever `approvalStatus` an earlier one produced (verified by resubmitting approve=true then approve=false and confirming the state reflects only the latest call).
- No fabricated approval following an application error: when the status-write port or the audit-record port throws, the thrown error propagates out of `submitApprovalReview` rather than being swallowed into a fabricated success, and no audit event is recorded when the failure occurred before that point — verified by two dedicated application-service unit tests.
- A literal JSON `null` request body is rejected with the pre-existing `400 "Invalid request body"` contract, confirmed both by an HTTP test and by a manual live-server smoke test.

### Golden-test evidence
`tests/approvalAuthorizationDomain.test.mjs` includes a golden architecture test following the same pattern as the S1/S2/S3 slices: strips all `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*` env vars, traps `globalThis.fetch` to throw if called, dynamically re-imports `server/domain/approvalAuthorization.mjs` with a cache-busting query string, and exercises `evaluateApprovalDecision` end to end (authorized approve/reject, unauthorized role) — asserting correct decisions and that no network call was ever attempted. A companion static-source test asserts the domain file contains no `node:http`/`node:https`/`node:net`/`node:fs`/`node:dns`/`node:child_process`/`aws-sdk`/`@aws-sdk/`/`snowflake-sdk` import. **Result: both pass**, with no server process, no database, no external network, and no paid service — this uses real function execution (not only a static source check), consistent with this task's explicit instruction.

### Full validation results (re-run after all P01-T04-S4 changes)
- `npm run lint`: 0 errors, 0 warnings (exit 0)
- `npm run scan:secrets`: 0 findings (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run test:api`: **225 passing / 225** (exit 0) — the 174 from P01-T04-S3 (unchanged) + 51 new: `tests/approvalApi.test.mjs` (12 new HTTP-level cases, self-contained spawned server on its own port range 36000-36999), `tests/approvalAuthorizationDomain.test.mjs` (18 domain unit/golden/static-source tests), `tests/approvalGovernanceService.test.mjs` (10 application-service unit tests), `tests/inMemoryApprovalStatusStore.test.mjs` (4 adapter unit tests), `tests/approvalContract.test.mjs` (7 contract unit tests). The `test:api` npm script was extended to include these five new files (it lists test files explicitly rather than globbing).
- `npm run test:web`: **102 passing / 102** (unchanged, exit 0) — `tests/approvalClient.test.mjs` untouched and still passing against the unchanged frontend contract
- `npm run test:ui`: **80 passing / 80** (unchanged, exit 0) — `tests/AgentApproval.test.tsx` untouched
- `npm test` (aggregate): **407 passing / 407**, 0 failing, 0 skipped (exit 0)
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (exit 0)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF Windows notices, consistent with every prior checkpoint)
- Manual live-server smoke test (`node server/index.mjs`): confirmed initial `approvalStatus` is `PENDING`; a missing role returns 403 `{error:'Independent approver role required'}` without mutating state; `{role:'approver',approve:true}` returns `{approvalStatus:'APPROVED_DEMO'}` and `GET /state` then reflects `APPROVED_DEMO` with exactly one new audit event; `{role:'auditor',approve:true}` returns 403; `{role:'approver',approve:false}` returns `{approvalStatus:'REJECTED'}`; a literal `null` body returns 400 `{error:'Invalid request body'}`.

### New test files
- `tests/approvalAuthorizationDomain.test.mjs` — domain unit tests (authorized approve/reject, missing/business-owner/GRC-analyst/auditor role rejection, missing-approve-field rejection, five truthy-non-boolean-approve cases, precedence, missing-facts fail-closed, determinism, no-side-effects, golden domain-isolation test, static import-absence test)
- `tests/approvalGovernanceService.test.mjs` — application-service unit tests (authorized approve/reject orchestration, unauthorized/missing-role no-mutation-no-audit, repeated-submission overwrite semantics, optional `recordAudit`, no-network-call assertion, no-fabricated-approval-on-port-failure for both the status-write port and the audit-record port)
- `tests/inMemoryApprovalStatusStore.test.mjs` — adapter unit tests (default/explicit initial value, mutation, instance isolation)
- `tests/approvalContract.test.mjs` — request parsing unit tests (well-formed body, missing-field, non-coerced truthy-non-boolean preservation, null-body throw, non-object-body no-throw, error-catalog shape/freeze)
- `tests/approvalApi.test.mjs` — new, self-contained HTTP-level test file (own spawned server instance, port range 36000-36999) covering initial state, all four unauthorized-role cases with no-state-mutation/no-audit assertions, missing-approve-field and truthy-non-boolean-approve rejection, the full successful approve/reject contract with exactly-one-audit-event assertions, repeated-submission overwrite semantics, and the literal-null-body 400 contract

### Remaining P01-T04 work (not done in this slice)
- The monitoring route (`POST /api/monitor/trigger`) remains inline in `server/index.mjs` — not extracted into domain/application/adapter layers. This is now the only remaining inline route from the original P01-T04 scope.
- No formal OpenAPI/JSON-schema document was produced, consistent with the S1/S2/S3 decision to use `.mjs` validators plus JSDoc rather than a separate schema format.
- No architecture decision record was written; reserved for P01-T05.
- The React UI, agent workflow, risk evaluator, and RAG query workflow were not modified, per this slice's explicit restriction.

### Accepted limitations and target-capability gaps (not completed implementation claims)
- **No trusted user identity.** The demo `role` field remains a client-supplied, unauthenticated persona selector with no authentication, session, or signature behind it — anyone who can call the API can claim any role. Unchanged from the pre-refactor implementation.
- **No independently verified separation of duties.** The endpoint does not check who proposed/requested the item under review versus who is approving it; "independent approver" is a label on a demo persona, not an enforced organizational control.
- **No binding to a model/system version.** The approval decision is not bound to any specific system, model version, or policy snapshot — `POST /api/approval` takes no system/version identifier at all.
- **No evidence-admissibility or critical-control check.** This endpoint does not consult evidence state, scan status, or control-closure status before recording a decision (those checks exist only in the separately extracted `/api/risk/evaluate` slice from P01-T04-S1, and are not wired to this endpoint).
- **No durable signed approval record.** `approvalStatus` is a single in-memory value with no cryptographic signature, no versioned history, and no tamper-evidence; it does not survive a process restart.
- **No production-ready replay/expiry policy.** There is no decision id, no expiry, and no replay protection on this endpoint at all — a repeated authorized submission simply overwrites the previous status every time (documented above as the preserved existing behavior, not a hardened control).
- These are capability gaps consistent with the synthetic-only demo policy in CLAUDE.md, not implementation defects introduced by this slice — the pre-extraction inline handler had the identical gaps.

### Preserved S3 disclosures (restated, unaffected by this slice)
- Lexical RAG filtering is not source-level ACL enforcement.
- Query truncation can misclassify restricted requests.
- No real Snowflake retrieval or LLM inference anywhere in this repository.

## P01-T04-S5 — Hexagonal architecture: monitoring and reassessment vertical slice (2026-11-21)

Approved baseline for this slice: commit `761550049679252e84201799eaec9cbfa5276ca1` (P01-T04-S4), branch `master`, clean working tree, 407 passing tests.

### Scope
Fifth and final controlled implementation slice of P01-T04 (RN04 — canonical API and Ports & Adapters). Only the `POST /api/monitor/trigger` Monitoring vertical slice was extracted into domain/application/adapter/contract layers. Risk-evaluation, agent-propose/resolve, RAG-query and approval routes, and the React UI, were not touched. This was the last remaining inline route from the original P01-T04 scope. **P01-T04 is now fully extracted into hexagonal boundaries at this level of depth, but P01-T04 itself is still not "complete" in the broader enterprise-readiness sense** — see "Remaining P01-T04 requirements" below.

### Existing behavior confirmed during baseline review (Phase A) — simulated trigger vs. real monitoring, stated explicitly
Before this slice, `POST /api/monitor/trigger` was a single inline handler in `server/index.mjs`:
`{alertRaised=true;log('MONITOR','Material model/configuration change detected','REVIEW');return send(res,200,{alertRaised:true,description:'Model configuration changed; governance reassessment required'})}`
- Request fields: **none**. The handler never reads any field from the parsed request body at all — unlike every other route extracted in S1–S4, which all read at least one field off the body. Any POST body (empty, arbitrary, or a literal JSON `null`) produces the identical result.
- HTTP status: always `200` for a successful route match (unless CORS origin rejection applies first, or the body is not valid JSON at all, in which case the pre-existing top-level handler already returns `400 "Invalid request body"` before the route is ever reached — confirmed this is a `body()`-parsing-stage behavior, not something the monitor handler itself produces).
- Response fields and values: fixed and unconditional — `{alertRaised:true, description:'Model configuration changed; governance reassessment required'}`. No branching exists; every successful call returns the identical object.
- Audit-event behavior: exactly one audit event per call — type `'MONITOR'`, description `'Material model/configuration change detected'` (note: this text differs from the response's `description` field — the two are separate fixed strings, both preserved exactly), outcome `'REVIEW'`.
- Alert-state behavior: a single module-level `let alertRaised=false`, set unconditionally to `true` on every trigger call. There is no logic anywhere that ever resets it back to `false`.
- Repeat-trigger semantics (confirmed, not assumed): calling the endpoint again after it has already fired does **not** error, does **not** change the response, and does **not** skip the audit write — it appends another identical-shaped `MONITOR`/`REVIEW` audit event every time. There is no idempotency guard and no trigger-count/rate limit.
- Initial state: `alertRaised` starts `false` at process startup, reported correctly by `GET /api/state`.
- `GET /api/state` integration: `alertRaised` is read directly from the module variable into the response.
- `GET /api/audit/export` integration: the full `audit` array (including any `MONITOR` entries) is included verbatim; confirmed by a live-server smoke test and an HTTP-level test.
- **Conclusion on genuine monitoring vs. simulation, verified by direct source inspection, not inferred from naming:** this endpoint performs **no actual observation of any control, model, or configuration state**. It does not compare a before/after snapshot, does not consult `systems`/`evidence`, and does not call any detection logic. Invoking it is, and always was, an **unconditional synthetic trigger** — a button that always produces the same "alert" regardless of what (if anything) actually changed. **No automated reassessment of any kind exists anywhere in this repository** — the response text "governance reassessment required" is a label describing what a human would need to do next, not a record of a reassessment that was performed. This was confirmed by reading the full pre-extraction handler and finding zero conditional logic, zero comparison against any other state, and zero call into `riskEvaluationService` or any other evaluation path.
- `src/monitorClient.mjs`/`.d.mts` (frontend response classifier, already documents this contract exactly — `isMonitorTriggerResponse`, `classifyMonitorOutcome`) and `tests/monitorClient.test.mjs` / `tests/RagMonitoring.test.tsx`'s monitoring-trigger behavioral tests were inspected and confirmed unchanged by this slice; they only consume the unchanged `{alertRaised, description}` response shape and never see server internals.

### Boundaries created
- **Domain** (`server/domain/monitoringAuthorization.mjs`): one pure, deterministic function, `evaluateMonitoringTrigger({ triggerRequested })`. Because the pre-existing endpoint has no request fields to validate, this function's single explicit fact is `triggerRequested` (a boolean marker meaning "this call is a trigger request"), supplied unconditionally as `true` by the application service on every HTTP invocation — there is no request-body-derived value that could make it otherwise under the current contract. A missing/falsy/non-boolean `triggerRequested` fails closed to `{ok:false, rejection:'INVALID_TRIGGER_REQUEST'}`; this branch is **not reachable via the current HTTP contract** (documented explicitly in the module's own header comment) — it exists for structural fail-closed correctness and any future direct caller, not as a currently-exercised production safeguard, and introducing it does not change the existing always-succeeds API behavior. On success, returns the fixed `{ok:true, alertRaised:true, description:'Model configuration changed; governance reassessment required'}` — the same literal text as the pre-existing handler. No HTTP, database, network, filesystem, cloud-SDK or environment dependency; no side effects.
- **Application** (`server/application/monitoringGovernanceService.mjs`): `createMonitoringGovernanceService({ getAlertRaised, setAlertRaised, recordAudit })`. `triggerMonitoringReview()` runs the domain decision and, on success, calls `setAlertRaised(true)` and then `recordAudit?.('MONITOR','Material model/configuration change detected','REVIEW')` — in that exact order, preserving the pre-existing `alertRaised=true;log(...)` sequence byte-for-byte. A thrown error from either injected port propagates rather than being swallowed into a fabricated success (verified by two dedicated unit tests, one per port).
- **Adapter** (`server/adapters/inMemoryAlertStateStore.mjs`): `createInMemoryAlertStateStore(initial=false)` — a single in-memory boolean, replacing the pre-existing module-level `let alertRaised` variable. Not durable, not shared across processes, not a real telemetry/monitoring integration.
- **Contract** (`server/contracts/monitorContract.mjs`): `validateMonitorTriggerRequest()` always returns `{ok:true}`, and `MONITOR_ERROR_CATALOG` is an empty frozen object — both explicitly documented as reflecting the pre-existing reality that this endpoint has no request-level validation or rejection path at all (unlike every other S1–S4 contract module, each of which has at least one real rejection case).
- `server/index.mjs` now delegates `/api/monitor/trigger` to `validateMonitorTriggerRequest()` + `monitoringGovernanceService.triggerMonitoringReview()`, replacing the inline handler, and `GET /api/state` now reads `alertRaised` from `alertStateStore.getAlertRaised()` instead of the removed module-level variable. No other route was touched.

### Request/response contract (unchanged)
- Request: unchanged — `POST /api/monitor/trigger`, no required fields, any body accepted and ignored.
- Success response: unchanged — `{alertRaised:true, description:'Model configuration changed; governance reassessment required'}`, verified byte-for-byte against the pre-refactor handler, including on a second/repeat call.
- `GET /api/state`: `alertRaised` field unchanged in shape, values, and initial value (`false`); now sourced from the adapter instead of a bare variable.
- A literal JSON `null` request body: **unlike** `/api/approval` and `/api/rag/query` (both of which throw when a field is read off a `null` body), `/api/monitor/trigger` never reads any field off the body at all — before or after this extraction — so a literal `null` body still returns the normal `200` success contract, not `400`. This distinction is confirmed by a dedicated HTTP test and a manual live-server smoke test, and is **not** a change introduced by this slice (the pre-existing inline handler had the identical property). A syntactically invalid (non-parseable) JSON body still returns the pre-existing `400 {error:'Invalid request body'}`, because that failure occurs in the shared `body()` parsing stage before any route is reached — unaffected by this or any other S1–S5 extraction.
- No behavior change to any existing test or UI code path: `src/monitorClient.mjs`'s `isMonitorTriggerResponse`/`classifyMonitorOutcome` and the mocked-fetch monitoring-trigger cases in `tests/RagMonitoring.test.tsx` continue to pass unmodified against this contract.

### Error catalog
No entries. `MONITOR_ERROR_CATALOG` is intentionally empty — this endpoint has no request-level rejection path, matching the pre-existing handler, which never rejected a request for any reason other than a top-level JSON-parse failure (handled upstream, not by this route).

### Alert-state and audit invariants (verified)
- Initial `alertRaised` is `false`, reported correctly by `GET /api/state` before any trigger call.
- A single trigger call sets `alertRaised` to `true` and appends exactly one audit event (`type:'MONITOR'`, `description:'Material model/configuration change detected'`, `outcome:'REVIEW'`) — verified at the domain, application, and HTTP layers, plus a manual live-server smoke test.
- Repeat-trigger semantics preserved exactly: a second trigger call returns the identical response, keeps `alertRaised` at `true`, and appends another audit event (no idempotency guard, no deduplication) — verified by an HTTP-level test asserting the audit array grows by exactly one on each call and by the manual smoke test.
- `GET /api/audit/export` includes any `MONITOR` audit events, consistent with every other audit type already in the array — verified by an HTTP test and the manual smoke test.
- No fabricated success after a failure: when the alert-state-write port throws, the thrown error propagates out of `triggerMonitoringReview` and no audit event is recorded (verified by a dedicated unit test). When the audit-record port throws, the thrown error still propagates (no swallowed/fabricated success) — but by that point `setAlertRaised(true)` has already run, so the alert state has changed with no corresponding audit record. This is the same partial-state characteristic already disclosed for the Approval Inbox in P01-T04-S4 — see Phase F below and GAP-007/GAP-008 in `GAP_REGISTER.md`.
- No duplicate unexpected side effects: each `triggerMonitoringReview()` call invokes `setAlertRaised` exactly once and `recordAudit` exactly once (verified by the application-service unit tests' event-count assertions).
- Independent in-memory store instances: two separately constructed `createInMemoryAlertStateStore()` instances do not share state (verified by a dedicated adapter unit test, mirroring the `inMemoryApprovalStatusStore` precedent).
- No external telemetry dependency, no network call, no paid service: the domain and application modules call no HTTP client, no `fetch`, and reference no monitoring/telemetry/APM vendor of any kind (verified by unit tests that trap `globalThis.fetch` to throw during both `evaluateMonitoringTrigger` and `triggerMonitoringReview`, asserting no exception is raised).
- Frontend response compatibility: `tests/monitorClient.test.mjs` (69 lines, unmodified) and the monitoring-trigger `describe` block in `tests/RagMonitoring.test.tsx` (unmodified) both still pass unchanged against this contract.

### Golden-test results
`tests/monitoringAuthorizationDomain.test.mjs` includes a golden architecture test following the same pattern as the S1–S4 slices: strips all `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*` env vars, traps `globalThis.fetch` to throw if called, dynamically re-imports `server/domain/monitoringAuthorization.mjs` with a cache-busting query string, and exercises `evaluateMonitoringTrigger` end to end (valid trigger -> success, invalid fact -> fail-closed rejection) — asserting correct decisions and that no network call was ever attempted. A companion static-source test asserts the domain file contains no `node:http`/`node:https`/`node:net`/`node:fs`/`node:dns`/`node:child_process`/`aws-sdk`/`@aws-sdk/`/`snowflake-sdk` import. **Result: both pass**, with no server process, no database, no external network, and no paid service — real function execution, not a static-only check.

### Full validation results (re-run after all P01-T04-S5 changes)
- `npm run lint`: 0 errors, 0 warnings (exit 0)
- `npm run scan:secrets`: 0 findings (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run test:api`: **257 passing / 257** (exit 0) — the 225 from P01-T04-S4 (unchanged) + 32 new: `tests/monitorApi.test.mjs` (9 new HTTP-level cases, self-contained spawned server on its own port range 37000-37999), `tests/monitoringAuthorizationDomain.test.mjs` (8 domain unit/golden/static-source tests), `tests/monitoringGovernanceService.test.mjs` (7 application-service unit tests), `tests/inMemoryAlertStateStore.test.mjs` (4 adapter unit tests), `tests/monitorContract.test.mjs` (4 contract unit tests). The `test:api` npm script was extended to include these five new files (it lists test files explicitly rather than globbing, consistent with the S1–S4 precedent).
- `npm run test:web`: **102 passing / 102** (unchanged, exit 0) — `tests/monitorClient.test.mjs` untouched and still passing against the unchanged frontend contract
- `npm run test:ui`: **80 passing / 80** (unchanged, exit 0) — `tests/RagMonitoring.test.tsx` untouched
- `npm test` (aggregate): **439 passing / 439**, 0 failing, 0 skipped (exit 0)
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (exit 0)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF Windows notices, consistent with every prior checkpoint)
- Manual live-server smoke test (`node server/index.mjs` on a dedicated port, process terminated by this session afterward): confirmed initial `alertRaised` is `false` with `audit.length===2`; a trigger call returns `{"alertRaised":true,"description":"Model configuration changed; governance reassessment required"}` and `GET /state` then reflects `alertRaised:true` with exactly one new `MONITOR`/`REVIEW` audit entry (`description:"Material model/configuration change detected"`); a repeat trigger returns the identical response and appends another audit entry; `GET /audit/export` includes the `MONITOR` entries; a literal `null` body still returns `200` (not `400`, confirming the documented difference from `/approval`/`/rag/query`); a syntactically invalid JSON body (`{bad`) returns `400 {"error":"Invalid request body"}`.

### New test files
- `tests/monitoringAuthorizationDomain.test.mjs` — domain unit tests (valid trigger, missing/falsy/non-boolean fact fail-closed cases, missing-facts-object fail-closed, determinism, no-side-effects, golden domain-isolation test, static import-absence test)
- `tests/monitoringGovernanceService.test.mjs` — application-service unit tests (state/audit orchestration, repeat-trigger no-idempotency-guard, optional `recordAudit`, no-network-call assertion, no-fabricated-success-on-port-failure for both the alert-state-write port and the audit-record port — the latter explicitly documents the partial-state risk rather than hiding it)
- `tests/inMemoryAlertStateStore.test.mjs` — adapter unit tests (default/explicit initial value, mutation, instance isolation)
- `tests/monitorContract.test.mjs` — request validation unit tests (always-accepts behavior across body shapes, empty/frozen error catalog)
- `tests/monitorApi.test.mjs` — new, self-contained HTTP-level test file (own spawned server instance, port range 37000-37999) covering initial state, the full unchanged success contract on an empty/arbitrary/null body, repeat-trigger semantics with audit-count growth, exactly-one-MONITOR-REVIEW-audit-event-per-call, `GET /api/audit/export` integration, and the malformed-JSON 400 contract

### Phase F — Failure consistency review (performed, not newly resolved)
- **Alert state may change before audit recording succeeds.** Confirmed: `triggerMonitoringReview()` calls `setAlertRaised(true)` strictly before `recordAudit?.(...)`. If the audit port throws after the state-write port already succeeded, `alertRaised` remains `true` with no corresponding audit record for that transition. Verified directly by a unit test that makes `recordAudit` throw and asserts `alertRaised` is `true` afterward.
- **Audit recording cannot succeed when alert-state updating fails**, because of the same ordering: if `setAlertRaised` throws, execution never reaches `recordAudit`, verified by a unit test asserting zero audit events are recorded in that case.
- **A failed request can produce an inconsistent alert/audit combination**: specifically, "alert raised, but no audit record of it" (via the audit-port-throws case above). The opposite combination ("audit recorded, but alert not raised") cannot occur with the current code order, since `recordAudit` is never reached unless `setAlertRaised` already succeeded.
- **No new transactional semantics were introduced to resolve this** in this extraction, per explicit instruction. The pre-existing order (`alertRaised=true;log(...)`) is preserved exactly.
- **This is the same class of issue already present in the Approval Inbox slice (P01-T04-S4): "the approval status can be updated before audit recording fails."** That finding was previously stated only in the S4 checkpoint narrative and had not yet been entered into `GAP_REGISTER.md`; it is now recorded as **GAP-007**, alongside this slice's equivalent monitoring finding as **GAP-008**. Both are treated as unresolved enterprise-readiness gaps. A future resolution (compensating action, write-ahead audit, or a real transactional boundary) should likely address both findings together, since they share the same root cause: two independently-injectable ports called in sequence with no atomicity guarantee between them.

### Existing vs. simulated vs. real reassessment — explicit distinction (per CLAUDE.md source-of-truth rule and this task's Phase H instruction)
- **Simulated alert trigger (what exists today, confirmed by source and tests):** `POST /api/monitor/trigger` unconditionally raises a fixed alert and logs a fixed audit description on every call, regardless of any actual system/control/model state. This is what this slice extracts and formalizes into domain/application/adapter/contract layers — a structural refactor, not new monitoring capability.
- **Actual change detection: does not exist.** No code anywhere in this repository compares a before/after state, inspects `systems`/`evidence`, or evaluates any real condition before raising the alert.
- **Actual reassessment execution: does not exist.** The response text "governance reassessment required" is a static label, not a record of any reassessment that ran. This endpoint never calls `riskEvaluationService` or any other evaluation logic.
- **Future continuous monitoring: does not exist and is not implied.** There is no polling loop, no scheduled job, no event subscription, and no real telemetry/APM integration anywhere in this repository. Nothing in this slice claims otherwise.

### Accepted limitations
- **No real monitoring detection logic.** The domain function's single `triggerRequested` fact is a structural formalization of "this is a trigger call," not a real monitoring signal; it does not and cannot detect an actual control, model, or configuration change, because no such detection existed before this slice and none is introduced by it.
- **The domain's fail-closed branch is not reachable via the current HTTP contract.** Because `/api/monitor/trigger` has no request field that could make `triggerRequested` false, the `INVALID_TRIGGER_REQUEST` rejection only exercises via direct unit/golden tests, not through any HTTP path today. This is disclosed explicitly rather than overclaiming a production safeguard that cannot currently trigger.
- **No idempotency, deduplication, or rate limiting on repeat triggers** — unchanged from the pre-existing implementation; each call is an independent, unconditional write.
- **State/audit atomicity gap (GAP-007/GAP-008, carried forward and newly recorded).** See Phase F above.
- `server/` remains outside `tsc` coverage (plain JS, no `.d.mts` contract files), consistent with the S1–S4 precedent.
- All P01-T04-S1 through S4 accepted limitations are unchanged and remain open (listed in their respective sections above).

### Remaining P01-T04 requirements before P01-T04 can be formally closed
- **This slice completes the extraction of all five originally-inline routes** (`/api/risk/evaluate`, `/api/agent/propose`+`/api/agent/resolve`, `/api/rag/query`, `/api/approval`, `/api/monitor/trigger`) into domain/application/adapter/contract boundaries across S1–S5. However, **P01-T04 (RN04 — canonical API and Ports & Adapters) is not thereby "fully complete" in the broader sense**, because:
  - No formal OpenAPI/JSON-schema document has been produced across any of S1–S5 — the typed contract remains `.mjs` validators plus JSDoc. This was explicitly deferred to a future consolidation task (OpenAPI consolidation) in every prior slice and remains deferred.
  - No architecture decision record (ADR) has been written for any slice; still reserved for a future task.
  - The state/audit atomicity gaps (GAP-007, GAP-008) remain open and unresolved by design (no new transactional semantics introduced).
  - All previously-accepted synthetic-only-demo limitations (no trusted identity, no durable/signed audit ledger, in-memory-only state, no real RAG/agent/monitoring integration) remain unchanged across every slice.
- Per this task's explicit instruction, **P01-T04-S5 does not claim P01-T04 is fully complete**, and this checkpoint does not automatically proceed to OpenAPI consolidation, P01-T05, or P01-T06.

## P01-T04-S6-B — Canonical API contracts, architecture documentation, controlled implementation (2026-11-21)

Approved baseline for this slice: commit `21e933dba6b3c933c8445d77815e265141d7465f` (P01-T04-S5), branch `master`, clean working tree, 439 passing tests. P01-T04-S6-A (read-only review) was reviewed and accepted but produced no commit.

### Scope
Documentation-first task: produce canonical API contract documentation, a current-state architecture reference, GAP-register reconciliation, and narrowly justified test additions only where a material, already-existing contract gap was demonstrated. No HTTP behavior, governance decision, or domain algorithm was modified.

### Requirements and RN04 source availability
The authoritative RN04 reference text was searched for again at this checkpoint (`Phase_01_Foundation_Architecture/`, `Task_Prompts/`, `RN_Reference_Prompts/`, any `RN04*` file, and a full-repo grep for "RN04"/"Ports & Adapters"/"canonical contract"/"hexagonal") and **remains unavailable** — this reconfirms GAP-000, already recorded by the P01-T01 audit. The two documents below are built from the actual `server/` source tree, the existing slice narratives in this file, and the approved `P01_T02_SCOPE_PROPOSAL.md`/`P01_T02_APPROVAL_RECORD.md`, not from canonical RN04 wording. No RN04 text is invented and full RN04 conformance is not claimed.

### Documentation created
- **[docs/architecture/API_CONTRACTS.md](docs/architecture/API_CONTRACTS.md)** — canonical reference for all nine endpoints (purpose, input/response DTOs, normalization/defaults, success/error statuses and exact error bodies, state transitions, audit side effects, authorization assumptions, synthetic limitations, source/test references), a consolidated four-category error catalog, a request/response DTO-coverage table per endpoint, and an explicit OpenAPI decision (not produced — rationale, and the criteria for when it should be).
- **[docs/architecture/CURRENT_STATE_ARCHITECTURE.md](docs/architecture/CURRENT_STATE_ARCHITECTURE.md)** — a Mermaid layered diagram (React UI → Node HTTP Adapter → Application Services → Pure Domain Governance Rules, with the six implemented in-memory side adapters in a solid green boundary and the not-implemented future integrations — PostgreSQL/S3/Cognito/Snowflake/Bedrock/real agent execution/real telemetry — in a dashed red boundary), a five-workflow inventory table, an RN04 Ports & Adapters implementation matrix (IMPLEMENTED/PARTIAL/PLANNED per port), and an AI Governance capability-boundary table mapping the five extracted workflows to M01–M08 (CURRENT/SYNTHETIC/FUTURE/GAP per capability), including the carried-forward "evidence not connected to any decision path" capability gap from S6-A.

### Endpoint coverage
All nine routes documented and cross-verified directly against the current route declarations in `server/index.mjs` and the five contract/domain/application/adapter module sets — none invented, none omitted.

### Error-catalog coverage
Four categories distinguished: contract-level validation (3 entries), application/domain decision rejections (5 entries), shared HTTP-level parsing/transport errors (5 conditions, including the previously-undocumented "payload >8192 bytes maps to the same generic message as a JSON-parse failure" and the per-route null-body-throws-vs-tolerates distinction), and unexpected application failures (currently unreachable — disclosed, not fixed). No new stable machine-readable error code was introduced; the API still returns only `{error: "<message>"}` strings.

### DTO coverage status
Every POST endpoint's response DTO is **Complete** (typed `.d.mts` interface + runtime type guard in the matching `src/*Client.mjs`) — consistent across all five slices. No endpoint's request DTO has a compile-time type on the server (`server/` remains plain JS, outside `tsc` coverage); request validation is real and enforced but **Runtime-validated only**. `GET /api/health` and `GET /api/audit/export` are **Missing** entirely (no client module, no typed response) because no UI screen calls them through a dedicated client wrapper.

### OpenAPI decision
**Not produced.** The existing `.mjs` validator + JSDoc pattern is already the authoritative, enforced contract; no authoritative requirement confirming an OpenAPI need could be verified (RN04 text unavailable); and generating one speculatively was explicitly disallowed by this task's own instructions. Criteria for introducing OpenAPI later are documented in `API_CONTRACTS.md`.

### Ports & Adapters assessment
Nine ports classified: audit recording, approval-state persistence, and monitoring-state persistence are **IMPLEMENTED** (real injected ports with working, non-durable in-memory adapters). Repository/data lookup, evidence access, policy evaluation, and RAG retrieval are **PARTIAL** (a real injected seam exists for some but not all data, or the "adapter" is a hardcoded local fixture rather than a swappable real integration). LLM integration and external tool/action integration are **PLANNED** (no port or call exists at all). No generic port was invented solely for architectural appearance.

### RN04 traceability status
Cannot be verified against canonical RN04 text (unavailable). What is verified is the actual structural separation achieved across P01-T04-S1–S5: five pure domain modules, five application services, five contract modules, five local/in-memory adapters, each with a golden architecture test proving no HTTP/DB/network/filesystem/cloud-SDK dependency in the domain layer.

### Evidence from quality gates (re-run after all P01-T04-S6-B changes)
- `npm run lint`: 0 errors, 0 warnings (exit 0)
- `npm run scan:secrets`: 0 findings (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run test:api`: **260 passing / 260** (exit 0) — the 257 from P01-T04-S5 (unchanged) + 3 new unit tests (see below)
- `npm run test:web`: **102 passing / 102** (unchanged, exit 0)
- `npm run test:ui`: **80 passing / 80** (unchanged, exit 0)
- `npm test` (aggregate): **442 passing / 442**, 0 failing, 0 skipped (exit 0) — baseline 439 + 3 new
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (exit 0)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF Windows notices)
- `git status --short` (pre-commit): `GAP_REGISTER.md` and two test files modified, `docs/` untracked — no unexpected file changed.

### New tests (narrowly justified, Phase H)
Phase H reviewed the existing 439 tests against the task's explicit checklist. Most items (shared HTTP malformed-body handling, approval/mock-agent null-body behavior at the contract-unit level, existing response contracts, domain purity, dependency isolation, governance decision invariants, RAG denied-citation isolation, monitoring repeat-trigger behavior) were already covered and were **not** duplicated. One real, demonstrated gap was found: three of the five application services (`approvalGovernanceService`, `monitoringGovernanceService`, `ragQueryService`) already had a unit test proving no fabricated success is produced when the `recordAudit` port throws, but the other two (`riskEvaluationService`, `agentGovernanceService`) did not. Three tests were added to close exactly that gap, with no production code change:
- `tests/riskEvaluationService.test.mjs` — one new test: a thrown `recordAudit` propagates rather than resolving to a fabricated risk decision.
- `tests/agentGovernanceService.test.mjs` — two new tests: (1) `proposeMockAction` writes pending state *before* calling `recordAudit`, so a thrown audit port leaves a pending action already recorded with no matching audit event — the same partial-state class already tracked as GAP-007/GAP-008; (2) `resolvePendingAction` calls `recordAudit` *before* clearing pending, so a thrown audit port leaves pending **not** cleared — the inverse ordering, a different partial-state risk. Both are now recorded in `GAP_REGISTER.md` Section M as an extension of GAP-007/GAP-008's existing root cause, not a new GAP ID (checked for duplication first, per Phase G).

### Outstanding architecture questions
- Whether a future consolidation task should move `server/` into TypeScript (or `allowJs`/`checkJs`) so request DTOs can be compile-time typed, not just runtime-validated — raised but not decided here.
- Whether the state/audit-atomicity pattern (GAP-007/GAP-008, now also confirmed in the agent-propose/resolve path) should be resolved by reordering, a compensating action, or a real transactional boundary, and whether to address all three call sites together — raised but not decided or implemented here.

### Known synthetic limitations
Unchanged from every prior P01-T04 slice: synthetic-only demo fixtures throughout; no real identity/IAM; in-memory, non-durable state everywhere; no real RAG/agent/monitoring integration; evidence records not connected to any governance decision path (newly named explicitly as a capability gap in `CURRENT_STATE_ARCHITECTURE.md`, not newly discovered — first identified in S6-A). No risk, approval, or any other governance decision behavior was changed by this task.

### S6-C acceptance prerequisites
- Independent review of `API_CONTRACTS.md` and `CURRENT_STATE_ARCHITECTURE.md` against the actual route/module code (this task asserts they are accurate as of this commit; S6-C should re-verify, not merely accept).
- A decision on whether GAP-000 (RN04 text unavailability) blocks any further RN04-labeled work, or whether repository-evidence-based documentation (as produced here) is accepted as sufficient going forward.
- No further action should proceed automatically to OpenAPI consolidation, P01-T05, or P01-T06 — S6-C is responsible for the final independent acceptance assessment, per this task's explicit stop condition.

### P01-T04 overall status after S6-B
P01-T04-S1 through S5 completed the extraction of all five originally-inline routes into domain/application/adapter/contract boundaries; P01-T04-S6-B adds canonical documentation and narrowly-scoped regression tests on top of that extraction. **P01-T04 (RN04 — canonical API and Ports & Adapters) is still not "fully complete" in the broader enterprise-readiness sense** — see "Remaining P01-T04 requirements" in the P01-T04-S5 section above, which is unchanged by this task except that the OpenAPI-document gap it names is now accompanied by an explicit, documented decision (see "OpenAPI decision" above) rather than being merely deferred silently. This checkpoint does not automatically proceed to OpenAPI consolidation, P01-T05, or P01-T06.

## P01-T04-S6-D — RN04 TypeScript contracts, Ports & Adapters, ADR disposition (2026-11-21)

Approved baseline for this task: commit `791758c7da92a62f688000092b9c2cd3c63459b5` (P01-T04-S6-B), branch `master`, clean working tree, 442 passing tests. The prior (S6-C) reconciliation recommendation was **CONDITIONAL CANDIDATE**, naming three specific acceptance gaps: (1) server-side request/response DTOs were runtime-validated only, never compiler-checked, because `server/` was outside every `tsconfig`; (2) the six RN04-named port categories (Repository, Evidence, Policy, RAG, LLM, Tool) had not been assessed against that explicit framework; (3) RN04 names an ADR as a required output with no disposition recorded. This task closes exactly those three gaps. **It does not close P01-T04** — see GAP_REGISTER.md Section N for the full reconciliation and the exact conditions still outstanding.

### Scope discipline
No governance-decision logic, HTTP response shape, or audit behavior was changed. No new port, adapter, or dependency was added. No AWS/Snowflake SDK, real LLM, or real tool execution was introduced. Changes are: one new TypeScript-only declaration file, JSDoc type annotations in existing files referencing it, one new narrowly-scoped tsconfig + npm script + regression test, and documentation (this file, GAP_REGISTER.md, both architecture docs).

### Phase B — TypeScript contract remediation
- **New file:** [server/contracts/apiContracts.d.ts](server/contracts/apiContracts.d.ts) — pure TypeScript interfaces for all nine endpoints' request/response DTOs (`RiskEvaluateRequest/Response`, `AgentProposeRequest/Response`, `AgentResolveRequest/Response`, `RagQueryRequest/Response`, `ApprovalRequest/Response`, `MonitorTriggerResponse`, plus `HealthResponse`/`StateResponse`/`AuditExportResponse`/shared fixture types for completeness, and `ErrorCatalogEntry`). No runtime code; imports nothing; exports nothing but types.
- **Wired, not standalone:** the five existing contract modules (`riskContract.mjs`, `agentContract.mjs`, `ragContract.mjs`, `approvalContract.mjs`) and the five application services (`riskEvaluationService.mjs`, `agentGovernanceService.mjs`, `ragQueryService.mjs`, `approvalGovernanceService.mjs`, `monitoringGovernanceService.mjs`) had their existing JSDoc `@param`/`@returns` annotations edited to reference these shared interfaces (via `import('./apiContracts.d.ts').XxxRequest`/`XxxResponse`) instead of inlining ad hoc shapes. This is the same JSDoc pattern already used throughout `server/domain/*.mjs`; no new annotation style was introduced.
- **New file:** [tsconfig.server.json](tsconfig.server.json) — `allowJs`/`checkJs`/`strict`/`noEmit`, scoped explicitly (by file list, not a glob) to exactly those ten `.mjs` files plus `apiContracts.d.ts`. `server/index.mjs`, the adapters, and `server/data.mjs` are intentionally out of scope (narrower blast radius; those files are not where RN04 asks for "contract modules").
- **New npm script:** `"typecheck:server": "tsc --project tsconfig.server.json --noEmit"`.
- **Genuinely wired into an executable typecheck, not an unused file:** [tests/serverContractsTypecheck.test.mjs](tests/serverContractsTypecheck.test.mjs) spawns the exact `tsc --project tsconfig.server.json --noEmit` command and asserts exit code 0; added to the explicit `test:api` file list in `package.json`, so it runs on every `npm run test:api`/`npm test`.
- **Demonstrated, not merely asserted, that the compiler actually checks the new contracts:** during this task, `policyVersion` was temporarily renamed to `policyVersionTYPO` in `riskEvaluationService.mjs`'s return statement; `npm run typecheck:server` immediately failed with `TS2561: Object literal may only specify known properties, but 'policyVersionTYPO' does not exist in type 'RiskEvaluateResponse'`. The typo was reverted and the typecheck re-confirmed clean (exit 0) before proceeding; `git diff` after revert showed only the intended JSDoc-type edit remaining.
- **Two real pre-existing defects found and fixed by wiring up the typecheck for the first time** (both comment-only/type-only, zero runtime behavior change, confirmed by the unchanged test results below):
  1. Three domain modules (`agentAuthorization.mjs`, `approvalAuthorization.mjs`, `monitoringAuthorization.mjs`) each had a multi-line union `@typedef` (e.g. `@typedef {\n  {ok:true,...} |\n  {ok:false,...}\n} Name`) that never actually parsed as valid JSDoc — `tsc` reported `TS1005: '}' expected` and `TS2304: Cannot find name 'Name'`. Rewritten as two single-line object `@typedef`s unioned by a third single-line `@typedef`, matching the already-working style used elsewhere in the same files. No code outside comments changed.
  2. `agentGovernanceService.mjs`'s `pendingRecord` object literal (`{decisionId, amount, tool, status: 'PENDING'}`) had its `status` field widened by inference from the literal `'PENDING'` to `string`, which is not assignable to `PendingMockAction['status']` (`'PENDING'`). Fixed with an explicit `/** @type {...PendingMockAction | null} */` annotation above the declaration — a type annotation only, not a logic change.
- **Four-way distinction maintained, not overclaimed** (per this task's explicit instruction): for all five POST endpoints, (1) static DTO typing is now genuinely compiler-checked (new); (2) runtime request validation was already real and is unchanged; (3) runtime response validation remains frontend-only — none was added on the server; (4) human-readable documentation (`API_CONTRACTS.md`) already existed and is updated to reflect (1)-(3) accurately, endpoint by endpoint. See the updated DTO-coverage table in `docs/architecture/API_CONTRACTS.md`.
- **No Zod/AJV or other validation dependency was added.** No duplicate validation logic was introduced — the JSDoc annotations type-check the *existing* validators' actual return values; they do not re-implement validation.
- All nine documented endpoints remain compatible; the byte-for-byte response contracts verified in S1–S5 are unchanged (confirmed by the full, unmodified existing test suite still passing).

### Phase C — Ports & Adapters remediation (documentation only; no new port/adapter code)
Full rationale: `docs/architecture/CURRENT_STATE_ARCHITECTURE.md` "RN04 Ports & Adapters matrix" (updated) and `GAP_REGISTER.md` Section N.
- **Reclassified PARTIAL → IMPLEMENTED** (documentation correction, not new code): risk-fact lookup (`getSystemRiskFacts`) and RAG retrieval (`getPermittedSources`/`generateAnswer`) — both already meet the exact bar already used for the audit/approval-state/monitoring-state ports (real injected seam, working adapter, swapped-test-double coverage); the adapter being local/synthetic does not disqualify a port from IMPLEMENTED under that bar, and this task's own rules forbid making either adapter non-synthetic right now anyway.
- **DEFERRED — OWNER APPROVAL REQUIRED** (no code added): Evidence access, LLM integration, External tool/action integration, and the systems/evidence inventory read path. Each was evaluated against this task's explicit anti-speculative-abstraction rule ("do not manufacture unused adapters merely to make a completeness checklist green") and found to have no current consumer that would justify a new seam without violating that rule or another explicit restriction (no evidence-authorization connection without separate approval; no LLM build/invocation; no real tool execution).
- **Policy evaluation: PARTIAL by design, not a gap to close.** This task's rule explicitly forbids an external policy engine or LLM-dependent policy authorization; the existing deterministic pure-function domain rules already are the correct, complete implementation for this phase.

### Phase D — ADR disposition
RN04's text names an ADR as a required output; `PHASE_README.md` separately assigns ADRs to P01-T05. This task records that allocation explicitly (not a silent waiver): P01-T05 is the correct owner, is gated on P01-T04's slices and this reconciliation existing first, and P01-T04 may close without its own ADR only if the milestone owner accepts that allocation. See GAP_REGISTER.md Section N, "ADR requirement — allocation disposition," for the full text. **No ADR content was fabricated; P01-T05 was not implemented.**

### Phase E — GAP Register reconciliation
GAP_REGISTER.md Section N added, distinguishing (per this task's explicit instruction) hash-verified adapted-reference recovery from unverified pre-adaptation-original status, from newly-assessed requirements conformance, from remaining technical gaps, from pending owner decisions. GAP-007, GAP-008, the Section M agent-workflow extension, the evidence-admissibility/RAG/monitoring limitations, and GAP-000's administrative-closure status are all preserved unchanged — none was reclassified as resolved.

### RN04 requirement-to-evidence matrix

| RN04 requirement | Status | Evidence |
|---|---|---|
| TypeScript contract module(s) | **IMPLEMENTED** | `server/contracts/apiContracts.d.ts`, wired into the five contract modules + five application services, verified by `npm run typecheck:server` and `tests/serverContractsTypecheck.test.mjs` |
| Request DTOs accurately represented | **IMPLEMENTED** | All five POST endpoints; see `API_CONTRACTS.md` DTO-coverage table |
| Response DTOs accurately represented | **IMPLEMENTED** | Same five endpoints, server-side; frontend-side DTOs pre-existed (S1–S5) |
| Golden test proving domain rules run without cloud config | **IMPLEMENTED (pre-existing, unchanged)** | One golden architecture test per domain module, S1–S5; untouched by this task |
| Ports & Adapters — Repository | **PARTIAL** (risk-fact lookup IMPLEMENTED; inventory read path DEFERRED) | See matrix above |
| Ports & Adapters — Evidence | **DEFERRED — OWNER APPROVAL REQUIRED** | See matrix above |
| Ports & Adapters — Policy | **PARTIAL — by design, out of scope** | See matrix above |
| Ports & Adapters — RAG | **IMPLEMENTED** | See matrix above |
| Ports & Adapters — LLM | **DEFERRED — OWNER APPROVAL REQUIRED** | See matrix above |
| Ports & Adapters — Tool | **DEFERRED — OWNER APPROVAL REQUIRED** | See matrix above |
| ADR | **DEFERRED — OWNER APPROVAL REQUIRED (allocated to P01-T05)** | GAP_REGISTER.md Section N |
| GAP-000 (reference accessibility) | **Not a technical requirement; administratively closed, unchanged** | GAP_REGISTER.md Sections I/J/N |

### Full validation results (re-run after all P01-T04-S6-D changes)
- `npm run lint`: 0 errors, 0 warnings (exit 0)
- `npm run scan:secrets`: 0 findings (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run typecheck:server` (new): passed, no errors (exit 0) — verified to genuinely fail on a deliberately introduced mismatch (see Phase B above) before being reverted
- `npm run test:api`: **261 passing / 261** (exit 0) — the 260 from P01-T04-S6-B (unchanged) + 1 new: `tests/serverContractsTypecheck.test.mjs`
- `npm run test:web`: **102 passing / 102** (unchanged, exit 0)
- `npm run test:ui`: **80 passing / 80** (unchanged, exit 0)
- `npm test` (aggregate): **443 passing / 443**, 0 failing, 0 skipped (exit 0) — baseline 442 + 1 new
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (exit 0)
- `git diff --check`: passed, no whitespace/conflict-marker errors (only benign LF→CRLF Windows notices, consistent with every prior checkpoint)

### Files created or changed
- New: `server/contracts/apiContracts.d.ts`, `tsconfig.server.json`, `tests/serverContractsTypecheck.test.mjs`
- Modified (JSDoc type annotations only, no logic change): `server/contracts/riskContract.mjs`, `server/contracts/agentContract.mjs`, `server/contracts/ragContract.mjs`, `server/contracts/approvalContract.mjs`; `server/application/riskEvaluationService.mjs`, `server/application/agentGovernanceService.mjs` (JSDoc + one `@type` cast fixing real literal-widening), `server/application/ragQueryService.mjs`, `server/application/approvalGovernanceService.mjs`, `server/application/monitoringGovernanceService.mjs`
- Modified (comment-only JSDoc syntax fix, no logic change): `server/domain/agentAuthorization.mjs`, `server/domain/approvalAuthorization.mjs`, `server/domain/monitoringAuthorization.mjs`
- Modified: `package.json` (`typecheck:server` script; `serverContractsTypecheck.test.mjs` appended to `test:api`'s explicit file list)
- Documentation: `docs/architecture/API_CONTRACTS.md`, `docs/architecture/CURRENT_STATE_ARCHITECTURE.md`, `GAP_REGISTER.md`, this file

### Remaining gaps and acceptance conditions (unchanged scope; not closed by this task)
- Everything listed as "Remaining P01-T04 requirements" after S5 and "S6-C acceptance prerequisites" after S6-B still applies: no OpenAPI document, GAP-007/GAP-008 state/audit atomicity unresolved, synthetic-only demo throughout, no trusted identity, in-memory-only state.
- Newly recorded by this task: four explicit DEFERRED port dispositions and the ADR-allocation decision, each requiring milestone-owner acceptance (see the matrix above and GAP_REGISTER.md Section N) — none should be read as resolved by this checkpoint.
- **This task does not close P01-T04.** Per its explicit stop condition, it also does not proceed to P01-T05/P01-T06, OpenAPI consolidation, or any further automatic action.

### P01-T04 recommendation
**CONDITIONAL CANDIDATE**, improved from the prior S6-C assessment: the three specific gaps that produced that rating (uncompiled DTOs, unreconciled port matrix, undecided ADR allocation) are now addressed with verified evidence rather than open questions. P01-T04 closure itself still requires milestone-owner sign-off on: the four DEFERRED port dispositions, the ADR-to-P01-T05 allocation, and the pre-existing GAP-007/GAP-008/OpenAPI/synthetic-demo limitations carried forward unchanged from S5/S6-B. This is not a PASS CANDIDATE recommendation, because those owner decisions are outstanding, not because any newly-identified technical defect remains unaddressed.

## P01-T04-CLOSE — FOUNDATION ACCEPTED WITH EXPLICIT DEFERRALS (2026-11-21)

**Owner authorization date:** 2026-11-21. The project owner explicitly authorized "P01-T04 foundation acceptance with the six proposed dispositions" and directed this controlled, documentation-only closure, stopping before P01-T05. Full text and evidence-type distinction recorded in [docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md](docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md) Section 2.

**Acceptance decision:** FOUNDATION ACCEPTED WITH EXPLICIT DEFERRALS — closing exactly the three CONDITIONAL CANDIDATE gaps named by the S6-D recommendation above (port-disposition sign-off, ADR allocation, carried-forward atomicity/OpenAPI/synthetic-demo limitations), by owner acceptance rather than further implementation.

**Previous S6-D implementation commit:** `791758c7da92a62f688000092b9c2cd3c63459b5` (P01-T04-S6-B baseline for S6-D) → S6-D itself committed at `164a3d292862c5e8d8bd9145d2046e466d179854`, which is the accepted baseline for this closure.

**S6-E independent verification baseline:** 443/443 tests passing (261 backend/API + 102 client + 80 React UI), server TypeScript check passing, test TypeScript check passing, lint passing, secret scan passing, build passing, clean git working tree — cited as previously recorded verification evidence, numerically identical to this file's own P01-T04-S6-D "Full validation results" entry above. No "S6-E" report file exists as a separate repository artifact (confirmed by a repository-wide search at this closure); this closure did not rerun the suite itself. See P01_T04_FOUNDATION_ACCEPTANCE.md Section 3 for the full distinction between locally retained and externally reported evidence.

**Reference to the formal acceptance record:** [docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md](docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md) (new).

**Requirement provenance:** this closure is built from `CLAUDE.md`, this file's own prior P01-T04 entries, `GAP_REGISTER.md`, `docs/architecture/API_CONTRACTS.md`/`CURRENT_STATE_ARCHITECTURE.md`, and the recovered, hash-verified `RN04_source_pack/` (a working-brand adaptation, not the independently authenticated pre-adaptation original — distinction preserved, not claimed away).

**Six owner dispositions recorded** (full text in P01_T04_FOUNDATION_ACCEPTANCE.md Section 5): (1) the `.d.ts`+JSDoc+`allowJs`/`checkJs` TypeScript contract approach accepted, scoped to the ten named files only; (2) Evidence, LLM, Tool, and inventory-Repository port deferrals accepted — none implemented; (3) deterministic pure-domain policy architecture accepted as sufficient for this foundation; (4) ADR allocation to P01-T05 accepted — no ADR delivered; (5) the recovered, hash-verified RN04 adaptation accepted as the operative requirements source, pre-adaptation original still unverified; (6) GAP-007, GAP-008, and the agent-workflow audit/state inconsistency accepted as deferred, non-blocking, still-OPEN risks.

**Remaining production blockers:** no trusted identity/authentication, no durable/tamper-evident audit ledger, no real RAG/LLM/tool integration, in-memory-only state throughout, GAP-007/GAP-008 atomicity unresolved, no ADR, no cloud deployment authorization — full list in P01_T04_FOUNDATION_ACCEPTANCE.md Sections 6–7.

**Confirmation that no executable implementation changed in this closure:** verified — only `docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md` (new), `docs/architecture/API_CONTRACTS.md`, `docs/architecture/CURRENT_STATE_ARCHITECTURE.md`, `GAP_REGISTER.md`, and this file were touched. No file under `server/`, `src/`, or `tests/`, and no `package.json`/`package-lock.json`/`tsconfig*.json`, was modified by this closure.

**Closure commit hash:** recorded in this session's final execution report (captured after the Phase H commit; not back-filled into this entry per this task's explicit instruction not to create a second commit to backfill a hash).

**Next task:** P01-T05 — Architecture Decision Records.

**Status — unambiguous:** P01-T04 is closed for its approved foundation scope only. Deferred RN04 outputs (Evidence/LLM/Tool/inventory-Repository ports, the ADR) and enterprise production controls (trusted identity, durable audit, atomicity fixes, real RAG/LLM/tool integration, cloud deployment) remain outstanding obligations, allocated to future, explicitly-named-where-possible milestones per the traceability table in P01_T04_FOUNDATION_ACCEPTANCE.md Section 7. **Phase 01 is not marked complete.** P01-T05 and P01-T06 have not been started.

## P01-T05 — Architecture Decision Records: proposed, owner review pending (2026-11-21)

**Baseline:** branch `master`, HEAD `f76034b494ad55e2a3752e0f63c7163997dd473e` (P01-T04-CLOSE), clean working tree confirmed at task start. This task is **documentation-only** — no `server/`, `src/`, or `tests/` file, and no `package.json`/`package-lock.json`/`tsconfig*.json`, was created or modified. The 443-passing-test baseline recorded in the P01-T04-S6-D/CLOSE entries above is unchanged and was not rerun, since nothing that could affect it was touched.

### Scope basis
No dedicated P01-T05/RN05 task-prompt file exists anywhere in this repository or the accessible filesystem — a targeted search of `RN04_source_pack/`, the repository tree, and the local Downloads archive set found none. The authoritative scope for this task is therefore (a) `PHASE_README.md` (recovered in `RN04_source_pack/`): "Create ADRs for data stores, IAM, RAG ACLs, mock tool, AWS hosting and offline fallback," and (b) the more detailed, project-owner-accepted Decision 4 list in `docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md` (data stores/persistence, IAM/trusted identity, RAG source authorization, mock-vs-real tool-execution boundaries, AWS hosting, offline fallback, state/audit atomicity, security/privacy/cost implications). No conflict was found between these sources and the task instructions.

### Deliverable
Eight ADRs plus an index, under `docs/architecture/adr/`:
- `ADR-001-persistence-repository-ports.md`
- `ADR-002-trusted-identity-authorization.md`
- `ADR-003-evidence-admissibility.md`
- `ADR-004-governed-rag-authorization.md`
- `ADR-005-llm-integration-boundary.md`
- `ADR-006-tool-execution-human-approval.md`
- `ADR-007-aws-hosting-offline-cost.md`
- `ADR-008-state-audit-atomicity.md`
- `README.md` — ADR index, dependency sequence, unresolved cross-cutting design choices, and Phase D invariant traceability

Every ADR is marked `PROPOSED — OWNER REVIEW REQUIRED`. None is an approved decision. Each distinguishes current (synthetic/in-memory/unauthenticated) state from proposed target state, names rejected alternatives with trade-offs, and ends with an explicit "Required owner or stakeholder decision" section — no recommendation is represented as accepted.

### GAP-to-ADR traceability
- ADR-001 ↔ GAP-004 (in-memory, non-durable backend state).
- ADR-003 ↔ GAP-003 (Evidence Vault stubs; "Critical evidence relationship" gap).
- ADR-008 ↔ GAP-007, GAP-008, and the Section M agent-workflow extension.
- ADR-002, ADR-004, ADR-005, ADR-006, ADR-007 map to the P01-T04 Foundation Acceptance Decision 2 deferred-port dispositions (Evidence/LLM/Tool/inventory-Repository ports) and Decision 4's named topics, rather than to a dedicated pre-existing GAP ID.

### What this task did not do
- Did not approve, select, or implement any architectural option named in any ADR.
- Did not close GAP-003, GAP-004, GAP-007, GAP-008, or the Section M extension — all remain OPEN in `GAP_REGISTER.md`.
- Did not alter `docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md` or any prior P01-T04 checkpoint entry.
- Did not provision any AWS resource, select a specific database/LLM/identity vendor as final, or authorize any spend.
- Did not begin P01-T06, Phase 02, cloud provisioning, real RAG/LLM integration, tool execution, or agent implementation.

### Validation performed
- `git status --short` reviewed before staging: only the new `docs/architecture/adr/` directory (9 files) plus this file and `GAP_REGISTER.md` changed.
- `git diff --check` run against the staged documentation change set — reported clean (no whitespace/conflict-marker errors).
- Cross-references between the ADR index, each ADR, `GAP_REGISTER.md`, and `P01_T04_FOUNDATION_ACCEPTANCE.md` were reviewed for consistency (GAP IDs, decision numbers, and file paths cited match the source documents).

### P01-T05 acceptance recommendation (superseded below)
**CANDIDATE FOR OWNER REVIEW — not self-accepted.** This task prepared the proposed ADR package per its explicit stop condition; it does not mark P01-T05 complete. Completion requires the project owner (or delegated security architect) to review and explicitly accept, reject, or request revision of each ADR's recommendation and open decision questions, per the ADR index's traceability table.

## P01-T05-APPROVE-CLOSE — Owner authorization received; eight ADRs accepted; milestone closed (2026-11-21)

**Baseline:** branch `master`, HEAD `c0eee172ddd64d6ad7ca75005399ac691d34011b` at task start, clean working tree confirmed. This task is **documentation-only** — no `server/`, `src/`, or `tests/` file, and no `package.json`/`package-lock.json`/`tsconfig*.json`, was created or modified. No test suite was rerun; the 443-passing-test baseline (P01-T04-S6-D/CLOSE) is cited as historical verification evidence only, consistent with CLAUDE.md's "state exact results" rule.

**Owner authorization received:** the project owner instructed "what is next step ? Take all as my approvals" on 2026-11-21, interpreted as explicit approval of the eight proposed ADR recommendations' architecture direction, subject to the verification performed in this task (Phase B of the task prompt). Full text, evidence-type distinction, and verification detail are recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md).

**Eight ADRs verified and accepted:** all eight ADRs (`ADR-001` through `ADR-008`) were re-read in full and cross-checked against the seven consistency criteria named in the task prompt (identity-before-production, evidence-before-authorization, authorization-before-RAG-retrieval, deterministic-policy-independent-of-LLM, independent-approval-before-tool-execution, transactional-atomicity, deployment/cost alignment). No material architectural contradiction or unaddressed critical defect was found. Each ADR's status changed from `PROPOSED — OWNER REVIEW REQUIRED` to `ACCEPTED — OWNER APPROVED (architecture direction only)`, with approval date (2026-11-21), approval authority (project owner, conversational instruction — not a signature), approval evidence link, decision scope (architecture direction only), and implementation status (NOT IMPLEMENTED for all eight) recorded directly in each ADR file. Each ADR also gained a "Disposition of owner/stakeholder decisions" section naming exactly which of its three numbered "Required owner or stakeholder decision" items were resolved by this acceptance versus which remain outstanding (vendor selection, AWS/Cognito/Bedrock/Snowflake/RDS budget approval, specific real-tool naming, deployment authorization).

**Architecture acceptance record created:** [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md) — milestone identity, owner authorization and date, verified baseline, approved eight-ADR inventory, accepted architectural directions, outstanding implementation obligations, GAP-to-ADR traceability, deployment/spending exclusions, evidence of validation, and formal closure status.

**ADRs remain subject to implementation prerequisites — no port, adapter, or transactional fix exists.** The ADR index (`docs/architecture/adr/README.md`) and `GAP_REGISTER.md` (new Section Q) were updated to reflect each ADR's new status while explicitly preserving every open finding:
- GAP-007 and GAP-008 remain **OPEN**.
- The agent state/audit inconsistency (GAP_REGISTER.md Section M) remains **OPEN**.
- Evidence-admissibility implementation remains outstanding (GAP-003 OPEN).
- Trusted identity remains outstanding (no dedicated GAP ID; ADR-002 direction accepted, not implemented).
- Durable audit/persistence remains outstanding (GAP-004 OPEN).
- Real RAG source authorization remains outstanding (ADR-004 direction accepted, not implemented).
- LLM and tool integrations remain deferred — ADR-005/ADR-006 directions accepted, not implemented, and not separately authorized.
- **AWS deployment is explicitly NOT authorized by this task** — ADR-007's direction is accepted only for if/when deployment is separately approved with its own budget; this task does not grant that approval.

**No executable application change was made.** No test file, package file, or dependency manifest changed.

### Validation performed
- `git branch --show-current` / `git rev-parse HEAD` / `git status --porcelain`: confirmed branch `master`, HEAD `c0eee172ddd64d6ad7ca75005399ac691d34011b`, clean working tree, matching the task's expected baseline exactly.
- All eight ADR files, the ADR index, `P01_T04_FOUNDATION_ACCEPTANCE.md`, `GAP_REGISTER.md`, `CURRENT_STATE_ARCHITECTURE.md`, and `API_CONTRACTS.md` were read in full before any edit.
- Every ADR recommendation was verified against the ADR's own actual file content, not the index summary alone.
- The ADR index was cross-checked against each ADR's updated status for consistency.
- All previously-open findings (GAP-003, GAP-004, GAP-007, GAP-008, Section M, GAP-000) were confirmed to remain open/unchanged in `GAP_REGISTER.md`.
- `git diff --check`: clean (no whitespace/conflict-marker errors).
- `git status --short` (pre-commit): reviewed — only the intended documentation files changed.
- A full regression test run was not performed for this documentation-only acceptance, per the task's explicit instruction; the existing 443-test baseline is reported as historical verification, not a fresh result.

### Next milestone
**P01-T06 — CI and Quality Gates.** Not started. Phase 01 is **not** marked complete. Production readiness is **not** achieved.

## P01-T06 — CI and engineering quality gates established (2026-11-21)

**Baseline:** branch `master`, HEAD `d9a517b95dc2c648813eab58379b86e9ab0c2d71` (P01-T05-APPROVE-CLOSE) at task start, clean working tree confirmed. No git remote is configured in this repository (`git remote -v` returns nothing).

### Authoritative requirements used
No dedicated canonical P01-T06/RN06 source document exists in this repository or the accessible filesystem (the same GAP-000 reference-access condition already recorded for every prior task). This task's own prompt is the operative requirements source: it explicitly names `.github/workflows/`, GitHub Actions-specific controls (`contents: read` permissions, no `pull_request_target`, SHA-pinned actions), and GitHub-style branch-protection terminology (required status checks, PR review) throughout Phases B–E. That level of GitHub Actions-specific detail is treated as the explicit provider decision for this task, distinct from a repository-level approval recorded elsewhere — **no git remote exists, so this is not corroborated by an established hosted-CI history; hosted execution has not run and cannot be claimed.**

### CI workflow implemented
`.github/workflows/ci.yml` — one job (`quality-gates`) on `ubuntu-latest`:
- **Triggers:** `pull_request` → `master`, `push` → `master`, `workflow_dispatch` (manual).
- **Permissions:** `contents: read` only (no write, no id-token, no other scope).
- **Actions used, SHA-pinned:** `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (`v7.0.1`), `actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1` (`v7.1.0`); both SHAs independently verified against the tag refs via `gh api repos/actions/<repo>/git/refs/tags/<tag>` in this session, not guessed.
- **Node:** `22.12.0` (matches `package.json` `engines.node: ">=22.12.0"` exactly), `cache: npm`.
- **Steps, in order, none with `continue-on-error`:** `npm ci` → `npm run lint` → `npm run scan:secrets` → `npm run typecheck:server` → `npm run typecheck:test` → `npm test` → `npm run build`. `npm test` runs `test:api && test:web && test:ui` once each; no suite is invoked twice.
- **No deployment step of any kind** — the workflow only validates; it does not build a container, publish an artifact, or contact any cloud provider.

### Security controls applied
- Least-privilege `permissions: contents: read` at the workflow level (no job-level override).
- No secrets block, no AWS/cloud credential, no environment-protected deployment target referenced anywhere in the file.
- No `pull_request_target` trigger (PR validation runs in the PR's own untrusted context only, via `pull_request`).
- No shell interpolation of any PR-controlled value (branch name, PR title, commit message) into a `run:` step — every `run:` line is a fixed `npm` command with no templated `${{ ... }}` expression.
- Every third-party action reference is pinned to a commit SHA, not a mutable tag.
- `npm ci` installs only from the committed `package-lock.json` (`lockfileVersion: 3`); no floating-version install.

### Local validation results (exact)
Re-run against the current working tree after adding the workflow file (no application/test/dependency file was touched by this task):
- `npm run lint`: **0 errors, 0 warnings** (exit 0)
- `npm run scan:secrets`: **0 findings** (exit 0)
- `npm run typecheck:server` (`tsc --project tsconfig.server.json --noEmit`): passed, no errors (exit 0)
- `npm run typecheck:test` (`tsc --project tsconfig.test.json --noEmit`): passed, no errors (exit 0)
- `npm run test:api`: **261 passing / 261** (exit 0)
- `npm run test:web`: **102 passing / 102** (exit 0)
- `npm run test:ui`: **80 passing / 80** (exit 0)
- `npm test` (aggregate): **443 passing / 443**, 0 failing, 0 skipped — **matches the 443-test baseline exactly; no test added, removed, or changed by this task**
- `npm run build` (`tsc --noEmit && vite build`): passed, `dist/index.html` + `dist/assets/*.css` + `dist/assets/*.js` emitted (exit 0)
- `git diff --check`: clean, no whitespace/conflict-marker errors (exit 0)
- Workflow YAML syntax: validated by parsing `.github/workflows/ci.yml` with `python -c "import yaml; yaml.safe_load(open(...))"` — parsed without error.

**LOCAL VALIDATION PASSED.** **REMOTE GITHUB ACTIONS EXECUTION NOT YET VERIFIED** — there is no git remote configured, nothing has been pushed, and no hosted workflow run exists to point to. No hosted CI result is claimed.

### Files created or modified
- `.github/workflows/ci.yml` (new)
- `BUILD_CHECKPOINT.md` (this entry)
- `GAP_REGISTER.md` (traceability note only — see Section R)

### Branch protection recommendations (documentation only — not applied via any API)
For the `master` branch, once a remote exists:
- Require a pull request before merging (no direct pushes to `master`).
- Require the status check named **`Quality gates (lint, secrets, typecheck, test, build)`** (the exact job name in `ci.yml`) to pass before merging.
- Do not allow administrators to bypass the required check.
- Require at least one independent code review approval before merging (consistent with CLAUDE.md's "self-approval denied" / independent-authorization invariant applied to engineering review).
- Keep `master` marked as a protected branch.
No GitHub API call was made and no repository setting was changed by this task — these are recommendations only, to be applied manually by a repository administrator once GitHub hosting is established.

### Remaining CI limitations
- No git remote is configured; the workflow has never executed on GitHub's infrastructure. Everything above is local-environment evidence only.
- No caching beyond `setup-node`'s built-in `npm` cache was added; no build-artifact caching, since none is needed for a validate-only workflow.
- No status-check-to-branch-protection wiring exists yet — Phase E above is a recommendation, not a configured setting.
- Windows-only local validation was performed in this session (this repository's prior checkpoints have also only ever validated on Windows); the workflow itself runs on `ubuntu-latest`, so first hosted execution is also the first validation of this codebase's checks on Linux — a platform difference not previously exercised.
- Secret-scanning and lint remain working-tree/point-in-time checks (unchanged pre-existing limitation, see P01-T03 above); CI running them on every PR raises their effective frequency but does not change their scanning depth.

### Evidence required for formal P01-T06 acceptance
1. A git remote (GitHub repository) configured and this branch/commit pushed to it.
2. At least one actual hosted Actions run completing with a visible pass/fail result for the `quality-gates` job, linkable by run URL or ID.
3. A deliberately-broken check (e.g., a temporary lint violation) shown to fail that same hosted job, confirming the gate is not silently skipped or soft-failing.
4. Branch protection actually configured on `master` in GitHub's repository settings (not merely recommended here), naming the exact required check above.
5. Project-owner/repository-administrator sign-off that the recommended branch-protection settings were applied as documented.

### What this task did not do
- Did not push any commit, branch, or tag to any remote.
- Did not call the GitHub API to enable branch protection or any repository setting.
- Did not provision any cloud resource, deploy any artifact, or modify any `deploy/aws/*` file.
- Did not modify any `src/`, `server/`, or `tests/` file, and did not change `package.json`/`package-lock.json`.
- Did not modify any P01-T04 or P01-T05 acceptance record.
- Did not mark hosted CI as verified, did not close P01-T06, and did not begin P01-T07 or Phase 02.

### P01-T06 acceptance recommendation
**CANDIDATE — LOCAL EVIDENCE ONLY, NOT SELF-CLOSED.** The CI workflow is implemented, locally validated end-to-end (443/443 tests, clean lint/secret-scan/typecheck/build, valid YAML), and security-reviewed against the required controls. Formal P01-T06 closure requires the five items listed above (a real push, a real hosted run, a real intentional-failure demonstration, actual branch-protection configuration, and owner sign-off) — none of which this task is authorized or able to perform without further instruction and, for the push, explicit approval.

## P01-T06-CI-REMEDIATE — Hosted CI Node runtime compatibility fix (2026-11-22)

**Baseline:** branch `master`, HEAD `4324e03cac35dca6b9c146ce083fc855918444de`, clean working tree. A git remote now exists (`origin` → `https://github.com/sakhyaanalytics/PRASASTEK_AI.git`, PRIVATE, owner `sakhyaanalytics`), confirmed via `gh repo view` and `gh api user`. Remote `master` confirmed identical to local HEAD (`git fetch` + `git rev-parse origin/master`) before any change.

### Failed hosted run (verified)
- Run ID `44976434240`, job `Quality gates (lint, secrets, typecheck, test, build)`, conclusion `failure`, head SHA `4324e03` (matches baseline exactly).
- Steps `Checkout`, `Setup Node.js`, `Install dependencies (npm ci)`, `Lint`, `Scan for secrets`, `Typecheck server contracts`, `Typecheck tests` all passed. Step `Run test suite (API + client + UI)` failed; `Build` was skipped as a consequence.
- `test:api` (261) and `test:web` (102) completed and passed inside that failing step before the crash. `test:ui` (`vitest run`) then crashed at startup with **0 of 80 tests executed** — all three suite files (`AgentApproval.test.tsx`, `RagMonitoring.test.tsx`, `App.test.tsx`) reported `Failed to start forks worker`.

### Root cause — verified, not assumed
Retrieved via `gh run view --log --job 137067284251`:
```
Error: [vitest-pool]: Failed to start forks worker for test files .../tests/AgentApproval.test.tsx.
Caused by: TypeError: Cannot read properties of undefined (reading 'bind')
  at Object.<anonymous> node_modules/undici/lib/interceptor/decompress.js:78:30
  ...
  at Object.<anonymous> node_modules/undici/index.js:56:15
```
Inspection of the installed `node_modules/undici/lib/interceptor/decompress.js` (line 78) shows:
```js
const { createInflate, createGunzip, createBrotliDecompress, createZstdDecompress, constants } = require('node:zlib')
...
zstd: createZstdDecompress.bind(null, { params: { [constants.ZSTD_d_windowLogMax]: 23 } })
```
This destructures `createZstdDecompress` from Node's built-in `node:zlib` and unconditionally calls `.bind()` on it at module-load time, with no feature-detection guard. `zlib.createZstdDecompress` was added to Node.js in **v22.15.0 / v23.8.0** (confirmed via Node.js documentation search, not assumed) — it does not exist in Node `22.12.0`, the version the hosted workflow was pinned to. On a Node runtime lacking that API, the destructured binding is `undefined`, so `.bind()` throws a `TypeError` the instant `undici` (a transitive dependency pulled in by `jsdom@31.0.1`, which `vitest`'s `environment: 'jsdom'` loads) is `require`d — before any test file's own code runs. This explains why the crash hit all three `.tsx` suites identically (each spins up its own forker worker, which `require`s jsdom → undici on startup) and why `test:api`/`test:web` (which never load jsdom) were unaffected.

**Supporting evidence:** local Node `24.16.0` has `zlib.createZstdDecompress` as a function (verified directly: `node -e "require('zlib').createZstdDecompress"` → `function`), and the full local suite — including `test:ui` — passes end to end on that version, consistent with the hosted failure being purely a Node-version/API-availability mismatch, not a code or test defect.

**Remaining uncertainty:** none material. The failure is deterministically reproducible from the installed dependency version and the documented Node API addition date; no other hypothesis (flaky test, environment-specific resource limit, network issue) is consistent with an identical `TypeError` at the identical source line across all three affected files, immediately on worker startup, every time.

### Minimal remediation implemented
`.github/workflows/ci.yml` — exactly one line changed: `node-version: "22.12.0"` → `node-version: "24.22.3"`. `24.22.3` ("Krypton") is the current Node.js 24 LTS patch release (Node.js November 2026 security release, 2026-11-11, 16 CVEs fixed), independently confirmed via Node.js's own release blog, not guessed. No other file, dependency, or workflow step was touched. `continue-on-error` was not introduced anywhere; all seven required steps (`npm ci`, lint, secret scan, server typecheck, test typecheck, `npm test`, build) remain blocking, in their original order, under the unchanged job name `Quality gates (lint, secrets, typecheck, test, build)`.

### Runtime compatibility consideration — Node 22 gap identified, not silently resolved
`package.json`'s `"engines": {"node": ">=22.12.0"}` was reviewed. This hosted failure is now concrete, reproducible evidence that the declared range is **not actually fully supported for running this project's own test suite**: any Node 22.x version below `22.15.0` (including the previously-pinned `22.12.0` itself) cannot execute `npm test` at all, because `test:ui` crashes at `require('undici')` time regardless of any test or source code change. This CI upgrade to Node 24 fixes the hosted pipeline; it does **not** establish or restore Node 22 compatibility, and `package.json`'s `engines` field was deliberately left unmodified (not silently narrowed or widened) per this task's explicit instruction. The gap — that `>=22.12.0` currently overstates actual runnable compatibility by roughly three patch releases (22.12.0–22.14.x) — is recorded as new finding **GAP-009** in `GAP_REGISTER.md`, for a future owner decision (e.g., bump `engines.node` to `>=22.15.0`, or accept Node 22 as untested/best-effort below that patch).

### Security and workflow validation
- `actionlint` is not installed in this environment and could not be fetched via `npx` in-session (no network-resolvable package found under that name); this is disclosed as a limitation rather than skipped silently. `python -c "import yaml; yaml.safe_load(...)"`-equivalent (`node` + `js-yaml`) parsing was re-run and the file parses as valid YAML — this is explicitly **not** claimed to be full GitHub Actions schema/semantic validation, consistent with this task's own instruction not to treat YAML parsing as sufficient.
- Manual review of the diff (a single scalar value change inside an already-reviewed `with:` block) confirms no change to: `permissions` (`contents: read`, unchanged), trigger list (`pull_request`→`master`, `push`→`master`, `workflow_dispatch`, unchanged), the two SHA-pinned action references (unchanged, still pinned to commit SHAs not tags), presence of `pull_request_target` (absent, unchanged), or any `run:` step's shell interpolation of a PR-controlled value (none exist, unchanged).

### Local validation results (exact, re-run after the change)
Local environment: Node `v24.16.0`, Windows (hosted CI runs Node `24.22.3` on `ubuntu-latest`) — **local success is evidence the test suite is correct under a Node 24.x runtime generally, and is not itself proof of the hosted Linux/24.22.3 combination**; that requires the hosted run in Phase I below.
- `npm run lint`: **0 errors, 0 warnings** (exit 0)
- `npm run scan:secrets`: **0 findings** (exit 0)
- `npm run typecheck:server`: passed, no errors (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run test:api`: **261 passing / 261** (exit 0)
- `npm run test:web`: **102 passing / 102** (exit 0)
- `npm run test:ui`: **80 passing / 80** (exit 0) — confirms the fix path (a Node runtime with `zlib.createZstdDecompress`) does not crash
- `npm test` (aggregate): **443 passing / 443**, 0 failing, 0 skipped — **matches the required 261/102/80/443 baseline exactly**
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (`dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js`), exit 0
- `git diff --check`: clean (only a benign LF→CRLF notice on `.github/workflows/ci.yml`, consistent with every prior Windows checkpoint; no whitespace or conflict-marker error)
- `git status --short`: only `.github/workflows/ci.yml` modified at the point these checks were run

### Files changed by this task
- `.github/workflows/ci.yml` (one line: Node version `22.12.0` → `24.22.3`)
- `BUILD_CHECKPOINT.md` (this entry)
- `GAP_REGISTER.md` (new finding GAP-009 — see Section S)

### What this task did not do
- Did not upgrade Vitest, jsdom, undici, Vite, React, TypeScript, or any application dependency.
- Did not modify any application business logic, any test file, or `package.json`/`package-lock.json`.
- Did not disable, skip, or weaken `test:ui` or any other mandatory check; no `continue-on-error` was added anywhere.
- Did not change `package.json`'s `engines.node` field.
- Did not merge the pull request, push to `master`, deploy, provision any cloud resource, change GitHub billing/visibility/branch-protection settings, close P01-T06, or begin P01-T07/Phase 02.

### Hosted verification status
See Phase I below for the pull request and hosted Actions run evidence. **P01-T06 remains open; this remediation is not self-closed.**

## GAP-009 — Node.js runtime compatibility remediation (2026-11-26)

**Baseline:** `origin/master` HEAD `a5dff50248ba68404c87778ab0edcd38fc475675` (PR #2 merge, matches the task's expected commit exactly), clean working tree. Isolated worktree created at `PRASASTEK_AI_gap009_worktree` on new branch `fix/gap-009-node-engine-floor`, cut directly from verified `origin/master`. `feature/enterprise-ui-modernization` and `docs/mvp-product-help-center` were not touched. The pre-existing local/remote branch `fix/p01-t06-ci-node24` was reviewed and confirmed already merged into `master` (as `e155f57`) — unrelated to this task's remaining work, not reused or altered.

### Scope
Narrowly scoped engineering-quality correction of GAP-009 (first recorded in `GAP_REGISTER.md` Section S during P01-T06-CI-REMEDIATE, 2026-11-22): `package.json`'s declared `engines.node` (`>=22.12.0`) overstated what was actually needed to run the project's own test suite. This task closes that gap by evidence, not by assumption.

### Root-cause re-verification (not merely re-cited)
The existing GAP-009 record already identified the cause: `undici` (pulled in transitively by `jsdom@31.0.1`, loaded by `vitest`'s `jsdom` environment) unconditionally destructures and `.bind()`s `zlib.createZstdDecompress` at module-load time; that API was added to Node.js only in `v22.15.0`/`v23.8.0`. This task independently re-confirmed the exact version boundary rather than trusting the prior citation at face value:
- Downloaded official portable Windows binaries for Node `v22.14.0` and `v22.15.0` directly from `nodejs.org` into an isolated scratch directory (no system install, no PATH change).
- `node -e "console.log(typeof require('zlib').createZstdDecompress)"` → **`undefined`** on `v22.14.0`, **`function`** on `v22.15.0` — confirms the API boundary lands exactly where the existing finding claimed, one patch release below the previously-pinned CI floor.

### Approach selection — A vs. B, decided on evidence
Both options from the task were evaluated:
- **Option A — raise the Node 22 minimum** to a version demonstrated to support all required APIs.
- **Option B — standardize on Node 24 LTS.**

Per the task's explicit caution not to assume Node 24.22.3 compatibility extends to every earlier Node 24 release, Option B would have required demonstrating a specific Node 24 floor (e.g. `24.0.0`) rather than inferring one — and no Node 24 version-management tooling or earlier-24.x binary was fetched or tested in this session, so that claim could not be made with the same directness as Option A. Option A was selected as **the smallest defensible correction supported by direct evidence**: using the same portable-binary technique, Node `v22.15.0` was proven, by actually running every mandatory quality gate against it (not just the one failing API), to fully support this project:
- `npm run lint` — 0 errors, 0 warnings
- `npm run scan:secrets` — 0 findings
- `npm run typecheck:server` — passed
- `npm run typecheck:test` — passed
- `npm test` (`test:api` 261 + `test:web` 102 + `test:ui` 80) — **443 passing / 443**, 0 failing
- `npm run build` — `tsc --noEmit` clean, Vite build succeeded

This is direct, executed evidence for the exact version chosen (`22.15.0`), not an inference from a different, higher version (`24.22.3`) — satisfying the task's evidentiary bar without repeating the reasoning error it explicitly warned against.

### Implementation
- `package.json`: `engines.node` raised from `>=22.12.0` to `>=22.15.0`.
- `package-lock.json`: regenerated via `npm install` (Node `v24.16.0`) to resync the root package's `engines` metadata to match. **Diff is exactly one line** (`"node": ">=22.12.0"` → `">=22.15.0"`) — confirmed via `git diff package-lock.json`; no dependency version changed, no package added or removed.
- `docs/01-getting-started/README.md`: collapsed the previous two-tier guidance ("app needs 22.12.0, tests actually need 22.15.0") into a single accurate floor (`>=22.15.0`), since the two are now the same number; cross-references GAP-009 as resolved.
- `docs/11-architecture/ci-quality-gates.md`: updated the GAP-009 section to past-tense "resolved," corrected the cited declared floor from `22.12.0` to `22.15.0`, and clarified that CI's `24.22.3` pin is retained because it is already tested and passing, not because it is still working around an open gap.
- `README.md` (root, AWS Amplify/ECS deployment variant): corrected the "Requires Node.js 22.12+" local-development line to `22.15+`, with a GAP-009 cross-reference. The historical "Key changes from v0.2" changelog entry documenting the original `>=22.12` relaxation decision was deliberately left as-is — it is a historical record of a past decision, not live version guidance, and rewriting it would misrepresent what was decided at that point in time.
- `CLAUDE.md`: "Target stack" line's `Node.js >=22.12 backend` corrected to `>=22.15` to keep the project's own checked-in source-of-truth consistent with the corrected `package.json`. No ADR covers the Node engine version (reviewed all eight ADRs under `docs/architecture/adr/` — none addresses it), so this is a factual correction, not a reopened architecture decision.
- `.github/workflows/ci.yml`: **not modified**, per explicit task restriction. Its Node `24.22.3` pin remains unchanged and was already independently valid both before and after this fix.

### Full validation results (worktree `PRASASTEK_AI_gap009_worktree`, branch `fix/gap-009-node-engine-floor`)
Local environment for this validation pass: Node `v24.16.0` (no version-manager tooling available locally; the `22.15.0` evidence above was gathered via a separately downloaded portable binary, not the environment default).
- `npm ci`: 250 packages added, 251 audited, **0 vulnerabilities**
- `npm run lint`: **0 errors, 0 warnings** (exit 0)
- `npm run scan:secrets`: **0 findings** (exit 0)
- `npm run typecheck:server`: passed, no errors (exit 0)
- `npm run typecheck:test`: passed, no errors (exit 0)
- `npm run test:api`: **261 passing / 261** (exit 0)
- `npm run test:web`: **102 passing / 102** (exit 0)
- `npm run test:ui`: **80 passing / 80** (exit 0)
- `npm test` (aggregate): **443 passing / 443**, 0 failing, 0 skipped — matches the required baseline exactly
- `npm run build`: passed — `tsc --noEmit` clean, Vite build succeeded (`dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js`), exit 0
- `git diff --check`: clean, no output (no whitespace or conflict-marker errors)

The same 443/443 result, plus lint/secrets/both typechecks/build, was **also independently re-confirmed directly on Node `v22.15.0`** (the portable binary described above) before any source file was changed — see "Approach selection" above.

### Files changed by this task
`package.json`, `package-lock.json`, `docs/01-getting-started/README.md`, `docs/11-architecture/ci-quality-gates.md`, `README.md`, `CLAUDE.md`, `BUILD_CHECKPOINT.md` (this entry), `GAP_REGISTER.md` (GAP-009 disposition update). `.github/workflows/ci.yml` was read for consistency-checking but not modified.

### What this task did not do
- Did not modify `.github/workflows/ci.yml`, GitHub Actions budgets, or GitHub billing/visibility settings.
- Did not update any dependency version (`npm install`/`npm ci` touched only the lockfile's `engines` metadata — verified by diff).
- Did not change any application feature, API contract, governance/authorization logic, or test content.
- Did not touch `feature/enterprise-ui-modernization` or the documentation branch.
- Did not close P01-T06 or begin P01-T07/Phase 02.
- Did not push to any remote or merge into `master`.

### GAP-009 disposition
**RESOLVED.** The declared `engines.node` floor now accurately reflects the minimum Node version demonstrated — by direct execution of the full quality-gate pipeline, not inference — to run this project's application and its complete test suite. See `GAP_REGISTER.md` Section T for the formal register disposition (Section S's original finding is preserved unchanged, per instruction not to erase prior findings).

### Remaining P01-T06 blockers (unchanged, carried forward, not addressed by this task)
Per `GAP_REGISTER.md` Section R: no hosted CI run exists against a git remote with branch protection configured, and formal P01-T06 acceptance still requires a real push, a real hosted run, a real intentional-failure demonstration, actual branch-protection configuration, and owner sign-off. This task performed none of those and does not claim to.

**Awaiting product-owner approval before pushing `fix/gap-009-node-engine-floor` or merging it into `master`.**

## P01-T06-DOCS-REMEDIATE — PR #2 documentation corrections (2026-11-22)

**Baseline:** branch `docs/mvp-product-help-center`, HEAD `24a170bda9f764d5fbbe8a4b1dcdd21a6432a41c` (PR #2, matching the hosted CI-green state recorded in the prior P01-T06 documentation audit), clean working tree. Targeted remediation only, per explicit task scope — not a new review, not a P01-T06 closure.

### Issues corrected (7 files, documentation only)
- **Stale cross-reference (confirmed false claim).** `docs/10-audit-trail/README.md` and `functional-guide.md` each stated "No `docs/09-monitoring/README.md` exists yet in this repository" — false; that module's `README.md` and `functional-guide.md` both exist and are complete. Both files now link to them directly.
- **Mislabeled "Related modules" links (confirmed, newly found during this remediation — not in the prior audit's broken-link check, since the links resolved to real files, just the wrong ones).** `docs/08-agent-actions/README.md` and `functional-guide.md` labeled links "Approval Inbox," "Governed RAG," "Monitoring," and "Audit Trail" that actually pointed into `docs/architecture/CURRENT_STATE_ARCHITECTURE.md`/`API_CONTRACTS.md` instead of each module's own page. Repo-wide grep confirmed this pattern exists only in these two files. All six links now point to the correct sibling module `README.md`.
- **Missing persona prerequisite callout.** Of the nine MVP modules, only Approval Inbox and Agent Actions gate part of their workflow to the Independent Approver persona (confirmed by grep across all ten functional guides). Both already documented this within their Section 4/5 body text, but not as an upfront, scannable prerequisite. Added one short blockquote each, directly under the title, pointing to the existing Section 5 detail — no renumbering, no new content duplicated verbatim.
- **Misleading Node.js version guidance (GAP-009, explicitly tasked).** `docs/01-getting-started/README.md` stated only "Node.js >= 22.12.0" with no caveat, which is accurate for running the app but not for running `npm test` (any Node 22.x below `22.15.0` crashes `test:ui` — GAP-009, already recorded in `GAP_REGISTER.md` Section S, not newly discovered). `docs/11-architecture/ci-quality-gates.md` likewise didn't state which Node version CI actually uses. Both now distinguish the declared `engines.node` floor (`>=22.12.0`, for running the app) from the actually-required test floor (`>=22.15.0`) and the Node version CI pins (`24.22.3`), cross-linking to each other and to GAP-009.

### Files changed
- `docs/10-audit-trail/README.md`, `docs/10-audit-trail/functional-guide.md`
- `docs/08-agent-actions/README.md`, `docs/08-agent-actions/functional-guide.md`
- `docs/06-approval-inbox/functional-guide.md`
- `docs/01-getting-started/README.md`
- `docs/11-architecture/ci-quality-gates.md`
- `BUILD_CHECKPOINT.md` (this entry)

### What this task did not do
- Did not modify `package.json`, any application source file, any test file, or `.github/workflows/ci.yml`.
- Did not invent any administrative or product capability not already implemented or already documented elsewhere (ADR status labels, GAP IDs, and implementation-status labels are unchanged).
- Did not rewrite any complete document or introduce repetitive content — all changes are either a corrected link target or a short, non-duplicative pointer/caveat.
- Did not push, merge PR #2, close P01-T06, begin P01-T07/Phase 02, deploy, or touch `feature/enterprise-ui-modernization`.
- Did not run GitHub Actions or incur hosted CI usage — all validation below is local.

### Local validation (exact, re-run after all changes above)
- `git diff --check`: clean (only benign LF→CRLF notices on the 6 edited `docs/*.md` files, consistent with every prior Windows checkpoint in this repository; no whitespace or conflict-marker error).
- `git status --short`: exactly the 7 files listed above modified, nothing else.
- `npm run scan:secrets` (`secretlint --secretlintrc .secretlintrc.json "**/*"`, covers the edited Markdown): **exit 0, 0 findings.**
- `npm run lint` (`eslint .`): **exit 0, 0 errors, 0 warnings.**
- All six new/corrected relative link targets confirmed to exist on disk: `docs/09-monitoring/README.md`, `docs/09-monitoring/functional-guide.md`, `docs/06-approval-inbox/README.md`, `docs/07-governed-rag/README.md`, `docs/10-audit-trail/README.md`, `docs/01-getting-started/README.md`, `docs/11-architecture/ci-quality-gates.md`.
- `npm test` and `npm run build` were **not** re-run — no application source, test, or dependency file was touched by this task, so they are not applicable evidence for a documentation-only change; the most recent recorded results (443/443 passing, clean build) are unchanged and uncontested.

### Remaining documentation gaps (not addressed by this task, out of scope)
- No standalone "Prerequisites" subsection exists on any of the nine module functional guides beyond the two persona callouts added here — acceptable, since only those two modules have a hard prerequisite; a product-owner may still choose to standardize the subsection format later.
- GAP-009 itself (the Node runtime floor) remains open and unresolved in code — this task only corrected the documentation describing it, per its explicit instruction not to modify `package.json`.

### P01-T06-DOCS-REMEDIATE disposition
**Documentation corrections applied and locally validated; not pushed, not merged, PR #2 not closed, P01-T06 not closed.** Awaiting product-owner review of this diff before any push.
