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
