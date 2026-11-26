# PRASASTEK AI — Gap Register
## Phase 01 Roadmap Alignment — P01-T01 Canonical Baseline Audit

**Audit date:** 2026-11-21
**Branch:** `master`
**Baseline commit audited:** `072b1a650a10db728368ff28fbd16250c5e7413f` (HEAD at audit start, confirmed via `git rev-parse HEAD`)
**Auditor:** Claude Code, read-only repository inspection + targeted test/build execution
**Scope:** Evidence-based audit of the committed application only. No source, test, or dependency changes were made.

---

## 0. Canonical reference availability (process finding)

The task instructed this audit to read:
- `Phase_01_Foundation_Architecture/TASKS.csv`
- `Phase_01_Foundation_Architecture/PHASE_README.md`
- `Task_Prompts/P01-T01_Audit_existing_prototype.md`
- `RN_Reference_Prompts/RN01_Audit_baseline_and_freeze_MVP_scope.md`

**None of these files exist in this repository or anywhere else on the accessible filesystem.** A recursive search of the working tree and its parent directory found only `STEP_1_README.md`, `BUILD_CHECKPOINT.md`, and `CLAUDE.md` at the project root — no `Phase_01_Foundation_Architecture/`, `Task_Prompts/`, or `RN_Reference_Prompts/` directories are present.

Consequently, this register **cannot verify repository evidence against the canonical P01-T01/RN01 text**, because that text was not retrievable. Everything below is built from (a) the repository's own code, tests, and build output, and (b) `CLAUDE.md` / `BUILD_CHECKPOINT.md` / `STEP_1_README.md`, which *are* present. Where the task asks for a canonical "definition of done," this register states what the repository evidence shows and flags the comparison as unverifiable rather than inventing canonical text. See Finding **GAP-000**.

---

## A. Canonical P01-T01 definition of done

**Not available for verification** — see Section 0. No canonical P01-T01 task prompt or RN01 prompt text was found in the repository to compare against. This audit instead reconstructs what is *observable*: a repository containing a nine-screen React/TS + Node.js synthetic governance demo, with a committed test suite and build, and an existing `BUILD_CHECKPOINT.md` recording a prior engineering checkpoint. If a specific canonical P01-T01 acceptance checklist exists outside this repository, it should be added to the repo (e.g., under a `Phase_01_Foundation_Architecture/` directory) so future audits can verify against it directly rather than relying on restated instructions.

---

## B. Repository and runtime facts (verified)

### Versions
| Item | Value | Source |
|---|---|---|
| Frontend | React `^19.3.1`, React DOM `^19.3.1`, TypeScript `^5.8.3`, Vite `^8.3.8`, `@vitejs/plugin-react` `^6.3.0` | [package.json](package.json) |
| Backend | Node.js `http` built-in server, no framework; `engines.node >=22.12.0` | [package.json](package.json), [server/index.mjs](server/index.mjs) |
| Installed Node (this audit) | `v24.16.0` (satisfies `>=22.12.0`) | `node --version` |
| npm (this audit) | `11.13.0` | `npm --version` |
| App version string | `0.3.0` (package.json) / UI displays "v0.3" | [package.json](package.json), [src/App.tsx:111](src/App.tsx#L111) |
| Test infra | Node built-in `node --test` (API + client-logic tests), Vitest `^5.1.1` + jsdom `^31.0.1` + Testing Library (`@testing-library/react@16.3.3`, `/dom@10.4.2`, `/jest-dom@8.0.0`, `/user-event@14.6.13`) for React behavioral tests | [package.json](package.json), [vite.config.ts](vite.config.ts) |

### Automated test counts (re-executed during this audit, not merely read from the checkpoint)
| Suite | Command | Result |
|---|---|---|
| Backend API | `npm run test:api` | **12 / 12 passing** |
| Client logic | `npm run test:web` | **102 / 102 passing** |
| React behavioral (Vitest) | `npm run test:ui` | **80 / 80 passing** (3 test files) |
| **Aggregate** | `npm test` | **194 / 194 passing, 0 failing, 0 skipped** |

This matches the count previously recorded in `BUILD_CHECKPOINT.md` (194 passing) — re-execution confirms it is still current at this commit, not merely carried forward.

### Build verification (re-executed)
- `npm run build` (`tsc --noEmit && vite build`): **passed**. TypeScript check clean; Vite emitted `dist/index.html`, `dist/assets/index-*.css` (18.34 kB), `dist/assets/index-*.js` (260.95 kB), 23 modules transformed, built in 143ms.
- No `npm install` or dependency changes were performed; `node_modules` already present from prior setup.

### Runtime dependencies
Production: `react`, `react-dom`, `typescript`, `vite`, `@vitejs/plugin-react` (5 packages, all in `dependencies`). Dev-only: Vitest/jsdom/Testing Library stack + `@types/*` (9 packages). No backend framework dependency — `server/index.mjs` uses only Node's built-in `http`, `fs`, `path`, `url` modules. No AWS SDK or Snowflake SDK import anywhere in `src/` or `server/` (verified by inspection of all files under both directories) — consistent with the CLAUDE.md invariant that the domain core must not import AWS or Snowflake SDKs.

### API endpoints (server/index.mjs, all under `/api`)
| Method | Path | Behavior |
|---|---|---|
| GET | `/api/health` | Returns `{status:'ok', mode:'synthetic-demo', version, realAuthorization:false}` |
| GET | `/api/state` | Returns in-memory `{systems, evidence, audit, approvalStatus, alertRaised, pending}` |
| GET | `/api/audit/export` | Returns synthetic audit export with explicit non-compliance warning text |
| POST | `/api/risk/evaluate` | Deterministic/hardcoded decision by system ID (`AI-003`→`BLOCKED`, `AI-002`→`REVIEW_REQUIRED`, `AI-001`→`ELIGIBLE_FOR_APPROVAL`) |
| POST | `/api/rag/query` | Regex-based restricted-term detection (`restricted|confidential|secret|salary|internal only|private|hr records`) → `DENY`; otherwise canned `ALLOW` answer with 2 fixed citations |
| POST | `/api/agent/propose` | Threshold-based mock refund decision: `>500`→DENY, `101–500`→REQUIRE_APPROVAL (sets `pending`), `≤100`→ALLOW |
| POST | `/api/agent/resolve` | Resolves `pending` by exact `decisionId` match; rejects stale/mismatched IDs (409); requires `role==='approver'` (403 otherwise); never executes a real tool |
| POST | `/api/approval` | Sets `approvalStatus` to `APPROVED_DEMO`/`REJECTED`; requires `role==='approver'` |
| POST | `/api/monitor/trigger` | Sets `alertRaised=true`, logs a `MONITOR`/`REVIEW` audit event |

All server state (`audit`, `approvalStatus`, `alertRaised`, `pending`, `counter`) is **process-memory only** — confirmed by inspection; no database, file, or persistence layer exists in `server/index.mjs` or `server/data.mjs`.

CORS: explicit allow-list (`localhost:5173`/`127.0.0.1:5173` + `CORS_ORIGIN` env var), no wildcard — confirmed in [server/index.mjs:11-12](server/index.mjs#L11-L12) and [server/index.mjs:56-59](server/index.mjs#L56-L59). Production start is refused unless `DEMO_ONLY=true` ([server/index.mjs:8-10](server/index.mjs#L8-L10)).

---

## C. Nine-screen inventory (verified against `src/App.tsx:52` `NAV` array)

| # | Screen ID | Label | Status | Evidence |
|---|---|---|---|---|
| 1 | `overview` | Overview | **Implemented (synthetic)** — KPI tiles, portfolio donut (hardcoded legend counts, not computed), activity feed, system table, guided-demo entry point | [src/App.tsx:114](src/App.tsx#L114) |
| 2 | `systems` | AI Registry | **Implemented (synthetic), partially stubbed** — search/filter over 3 hardcoded systems works; "Register AI system" button is a stub (`inform('Registration form is planned...')`) | [src/App.tsx:115](src/App.tsx#L115) |
| 3 | `risk` | Risk & Controls | **Implemented (synthetic)** — calls `/api/risk/evaluate`; three-gate UI driven by deterministic per-ID backend logic, not a real policy engine | [src/App.tsx:116](src/App.tsx#L116), [server/index.mjs:26-31](server/index.mjs#L26-L31) |
| 4 | `evidence` | Evidence Vault | **Implemented (static display), stubbed actions** — 4 hardcoded evidence rows; "Inspect" and "Add evidence" are both stubs (`inform(...)`), no file scan, hashing, or upload exists | [src/App.tsx:117](src/App.tsx#L117) |
| 5 | `approvals` | Approval Inbox | **Implemented (synthetic)** — calls `/api/approval`; enforces `approver` persona client- and server-side; single hardcoded pending item (AI-002) | [src/App.tsx:118](src/App.tsx#L118), [server/index.mjs:48-50](server/index.mjs#L48-L50) |
| 6 | `rag` | Governed RAG | **Implemented (synthetic)** — calls `/api/rag/query`; regex keyword-based denial, no real retrieval, no Snowflake/Cortex/Bedrock connection (explicitly labeled in UI) | [src/App.tsx:119](src/App.tsx#L119), [server/index.mjs:32-37](server/index.mjs#L32-L37) |
| 7 | `agent` | Agent Actions | **Implemented (synthetic)** — calls `/api/agent/propose` + `/api/agent/resolve`; threshold-bound mock CAD refund, approver-gated, stale-decision (HTTP 409) reconciliation handled; no real tool execution | [src/App.tsx:120](src/App.tsx#L120), [server/index.mjs:38-47](server/index.mjs#L38-L47) |
| 8 | `monitoring` | Monitoring | **Implemented (synthetic)** — calls `/api/monitor/trigger`; two hardcoded alert rows + one conditional alert after trigger | [src/App.tsx:121](src/App.tsx#L121) |
| 9 | `audit` | Audit Trail | **Implemented (synthetic)** — renders client + API-sourced audit events with provenance labeling (`api`/`local`/`seed`); JSON export is a client-side `Blob` download, explicitly labeled non-compliance | [src/App.tsx:122](src/App.tsx#L122) |

All nine screens render and are reachable via the `NAV` sidebar and the six-scene guided walkthrough (`scenes` array, [src/App.tsx:110](src/App.tsx#L110)). This matches the nine-screen claim in [README.md:3](README.md#L3).

---

## D. Implemented vs. synthetic vs. partial vs. absent vs. deferred

**Implemented (real client/server logic, not just UI):**
- Typed, discriminated API outcome handling (`apiClient.mjs`) distinguishing success/http/network/parse failures, fail-closed on all non-success paths.
- Response shape validation (type guards) in `stateClient.mjs`, `riskClient.mjs`, `agentClient.mjs`, `approvalClient.mjs`, `ragClient.mjs`, `monitorClient.mjs` before any state update.
- Stale-decision (HTTP 409) reconciliation flow for agent resolve.
- CORS allow-list enforcement, `DEMO_ONLY` production guard.
- 194-test automated suite (unit + behavioral) and a clean TypeScript/Vite production build, both independently re-verified in this audit.

**Synthetic/simulated (by explicit design, not a defect):**
- All system, evidence, and audit seed data (`SYSTEMS`, `EVIDENCE`, `START_AUDIT` in `App.tsx`; `systems`, `evidence` in `server/data.mjs`).
- Risk decisions are per-hardcoded-ID branches, not a real policy/rules engine.
- RAG denial is a regex keyword match, not ABAC/retrieval-based.
- Agent "refund" never calls a real payment tool (`executed:false` always returned).
- Persona switching is UI-only role selection, not authentication (explicitly disclosed in `README.md`).

**Partial implementation:**
- "AI Registry" screen: read/search/filter works; registration (write path) is a stub.
- "Evidence Vault": display and status badges work; ingestion/inspection (admission, hashing, malware scan) is explicitly a stub pointing at future S3 gates.
- Guided-walkthrough modal: functional but accessibility is noted as incomplete in `BUILD_CHECKPOINT.md`.

**Absent:**
- Persistence layer (all backend state is in-process memory; restarting `server/index.mjs` resets everything).
- Identity/authentication (Cognito or otherwise) — persona is a client-side `<select>`.
- Real RAG retrieval (Snowflake/Cortex Search) and real model invocation (Bedrock) — UI explicitly discloses this.
- Durable/tamper-evident audit ledger.
- AWS deployment of any kind (no infrastructure has been provisioned; `deploy/aws/*` are plans/scripts only, not executed).

**Deferred enterprise architecture (by design, documented in `README.md` / `deploy/aws/`):**
- AWS Amplify (frontend hosting) and ECS Express Mode (API hosting) — configuration files exist (`amplify.yml`, `Dockerfile.api`, `deploy/aws/*`) but nothing has been deployed; CLAUDE.md requires explicit approval before any AWS use.
- PostgreSQL/S3/Cognito integration.
- Snowflake-governed RAG and Bedrock-backed model behind adapters.

---

## E. Verified gaps

| ID | Component | Source evidence | Severity | Impact | Recommended resolution phase | Status |
|---|---|---|---|---|---|---|
| GAP-000 | Audit process / canonical references | `Phase_01_Foundation_Architecture/`, `Task_Prompts/`, `RN_Reference_Prompts/` not present anywhere in the repository or accessible filesystem; re-checked at the explicit path `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\Canonical_References` on 2026-11-21 — directory does not exist | **High (process)** | This audit cannot verify repository state against the canonical P01-T01/RN01 acceptance text; "definition of done" conformance is unverifiable, not confirmed. This is a reference-access limitation, **not** an application defect. | Supply the canonical reference directory if/when it becomes available; no repository action required | **Closed (administrative) — 2026-11-21, under delegated Senior Solution Architect decision authority ("resolve documentation/reference-access issues administratively"). The underlying condition (canonical text unreachable) is unchanged and is not claimed to be resolved — only the process gate is closed, because Sections B–G show repository-evidence acceptance does not depend on it. See Section I and Section J.** |
| GAP-001 | P01-T02 scope identity | Commit `072b1a6` message: "Complete P01-T02 frontend API reliability and behavioral testing"; `BUILD_CHECKPOINT.md` milestone: "P01-T02 — Frontend API Reliability and React Behavioral Testing" | **High** | The work completed and labeled "P01-T02" is frontend reliability/testing, not an MVP scope-freeze artifact (signed scope, non-goals, fixture inventory). If the canonical P01-T02 is a scope-freeze task, this commit does not satisfy it under any reading — see Section F | Phase 01 — requires a separate, explicitly-scoped P01-T02 (or renumbering) before claiming scope freeze is done | **Open — deferred to canonical P01-T02 MVP scope-freeze task. `072b1a6` preserved as valid, separately-scoped API-reliability work; no scope-freeze document or approval exists or is claimed. Reconciled 2026-11-21, no change; see Section I.** |
| GAP-002 | AI Registry screen | [src/App.tsx:115](src/App.tsx#L115) — `onClick={()=>inform('Registration form is planned for the connected backend')}` | Low | "Register AI system" is a UI stub with no backend endpoint; acceptable for a synthetic demo, but should not be read as a working registration workflow | Later phase (backend-connected registry) | Open (accepted for demo scope) |
| GAP-003 | Evidence Vault screen | [src/App.tsx:108](src/App.tsx#L108), [src/App.tsx:117](src/App.tsx#L117) — "Inspect"/"Add evidence" both call `inform(...)` stubs | Low | No evidence admission, hashing, or scanning exists yet; explicitly disclosed in-UI ("Production evidence admission requires object hashing, malware inspection…") | Later phase (S3 quarantine/scan gates per CLAUDE.md) | Open (accepted for demo scope) |
| GAP-004 | Backend persistence | [server/index.mjs:14-18](server/index.mjs#L14-L18) — `audit`, `approvalStatus`, `alertRaised`, `pending` are plain in-process variables | Medium | All governance state resets on server restart; no multi-instance consistency; not suitable beyond single-process demo | Later phase (PostgreSQL-backed state) | Open (already listed as a known limitation in `BUILD_CHECKPOINT.md`) |
| GAP-005 | Reproducibility verification | `BUILD_CHECKPOINT.md` line 44: "Clean `npm ci` reproducibility not independently verified in a clean environment" | Low | Only `npm ci --dry-run` against existing `node_modules` has been checked; a true clean-environment install has not been verified in either the prior checkpoint or this audit | Before any CI/CD or deployment setup | Open (carried forward, not newly discovered) |
| GAP-006 | Guided walkthrough accessibility | `BUILD_CHECKPOINT.md` line 38: "Guided-walkthrough modal accessibility incomplete" | Low | Modal (`demo` state, [src/App.tsx:126](src/App.tsx#L126)) lacks confirmed focus-trap/ARIA-dialog semantics | Later UI-polish phase | Open (carried forward, not newly discovered) |

---

## F. P01-T02 reconciliation (explicit)

- The repository contains exactly one commit referencing "P01-T02": `072b1a6`, titled "Complete P01-T02 frontend API reliability and behavioral testing," and one corresponding `BUILD_CHECKPOINT.md` milestone of the same description.
- The task instruction for this audit states the *original* P01-T02 scope requirement is an **MVP scope-freeze deliverable**: signed MVP scope, non-goals, and fixture inventory.
- **No file in this repository contains a signed MVP scope document, a non-goals list, or a fixture inventory.** `git log --all` shows only three commits total (`e7e4dee` baseline, `5593a7c` dependency lock, `072b1a6` API reliability work) — none introduce such artifacts.
- **Conclusion: the canonical P01-T02 (scope-freeze) is NOT satisfied by the existing `072b1a6` commit.** That commit addresses a different, also-legitimate engineering concern (API reliability/testing) but is not evidence of a scope freeze. Per the task instruction, canonical P01-T02 must **not** be marked complete. This register treats `072b1a6` as valid, verified work under its own stated scope, not as closure of canonical P01-T02.

---

## G. Accepted limitations carried forward (not new defects)

Per `BUILD_CHECKPOINT.md` "Known limitations," the following are restated here for completeness and are **not** re-flagged as newly discovered:
- Real-browser validation not performed (tests run under jsdom).
- No durable/tamper-evident governance ledger.
- Synthetic data and simulated persona authorization only.
- No production RAG retrieval integration; no real agent tool execution.
- Backend state is in-memory (also tracked as GAP-004 above because it is independently verifiable from `server/index.mjs`, not solely because the checkpoint says so).
- Clean-environment `npm ci` reproducibility not independently verified (also tracked as GAP-005).
- Some tests assert against mocked fetch/response doubles rather than a live backend.
- Potential stale informational message during overlapping reconciliation.

---

## H. What this audit did not do

- Did not modify `src/`, `server/`, `tests/`, `package.json`, or `package-lock.json`.
- Did not install or upgrade any dependency.
- Did not access any cloud resource or attempt any deployment.
- Did not commit, stage, or push anything.
- Did not fabricate canonical P01-T01/RN01 text, approvals, or test results not actually produced in this session.

---

## I. Reconciliation pass — P01-T01-R1 (2026-11-21)

A follow-up reconciliation was performed against the authoritative Phase 01 playbook, under task P01-T01-R1, to finalize this baseline audit for acceptance. Repository state was re-checked and confirmed unchanged from the audited baseline: `git rev-parse HEAD` still returns `072b1a650a10db728368ff28fbd16250c5e7413f`, and `git status --short` shows only this register (untracked) and `BUILD_CHECKPOINT.md` (modified) — no change to `src/`, `server/`, `tests/`, or any dependency file. Because the source tree is unchanged, Sections B, C, D, E, F, and G above remain valid evidence and were not rewritten.

**GAP-000 (canonical reference accessibility) — re-checked, not resolved.** This task cited an explicit canonical reference path: `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\Canonical_References`. A direct check of that path, and a recursive search of its parent directory, confirmed the `Canonical_References` directory **does not exist on the filesystem** — only the sibling `PRASASTEK_AI` repository directory is present. The finding ID, severity, and underlying evidence are preserved unchanged. Disposition: this remains an **audit-process / reference-access limitation**, not a repository or application defect, and it is **not** reclassified as resolved because the condition that opened it (canonical text being unreachable) still holds. It continues to gate only the *canonical-text conformance* comparison in Section A; it does not gate the repository-evidence findings in Sections B–G, which were independently verified directly against source, tests, and build output.

**GAP-001 (P01-T02 scope identity) — reviewed, no change.** The historical commit `072b1a6` ("Complete P01-T02 frontend API reliability and behavioral testing") and its `BUILD_CHECKPOINT.md` milestone are preserved as valid, independently-verified engineering work under their own stated scope — not as evidence of a scope freeze. No signed MVP scope document, non-goals list, fixture inventory, or product-owner approval exists anywhere in this repository (`git log --all` still shows only the same three commits), and none is recorded as existing. Canonical P01-T02 (MVP scope freeze) remains **pending**, to be opened as its own explicitly-scoped task.

**GAP-002 through GAP-006 — reviewed against current source and `BUILD_CHECKPOINT.md`, no change.** Because no source file changed since the original audit, each of these was re-checked only for continued accuracy, not re-derived: all five remain correctly classified as either an accepted synthetic-demo limitation (GAP-002, GAP-003: UI stubs explicitly disclosed in-app) or a genuine, already-tracked implementation gap (GAP-004: in-memory backend state; GAP-005: clean-environment `npm ci` not independently verified; GAP-006: guided-walkthrough modal accessibility). No new findings were created and no existing finding was downgraded or upgraded.

**Documentation consistency check.** The nine-screen inventory (Section C), version table (Section B), and API endpoint list (Section B) were spot-checked against `src/App.tsx` and `server/index.mjs` line references cited in this register; no drift was found, consistent with the unchanged git status above. `git diff --check` was re-run and reported clean (only a benign LF→CRLF notice on `BUILD_CHECKPOINT.md`, no whitespace or conflict-marker errors).

**Test evidence.** The previously-executed 194/194 result (12 backend API + 102 client logic + 80 React behavioral) from the original P01-T01 audit is cited as-is and was not re-run in this reconciliation pass, per instruction, since no source or dependency file changed that could affect it.

**Disposition: P01-T01 is ready to close on repository evidence.** All repository-verifiable acceptance evidence (nine screens, versions, 194-test result, production build, API workflows, synthetic-demo invariants) is independently confirmed and consistent. The sole open item, GAP-000, is a documentation/reference-access gap in the audit process itself, not in the application, and does not block sign-off on the repository's own state. Canonical P01-T02 (MVP scope freeze) is the correct next task and remains explicitly not started.

---

## J. Decision log — standing architecture decision and execution policy (2026-11-21)

Under the delegated Senior Solution Architect decision authority established for this project, the following were accepted automatically, each within an explicitly auto-acceptable category, with rationale recorded here for traceability:

| Decision | Category | Rationale |
|---|---|---|
| Close GAP-000 administratively | Documentation/traceability improvement | The finding's only effect was gating canonical-text conformance (Section A); it never gated the independently-verified repository evidence in Sections B–G. Administrative closure removes a stale process blocker without claiming the missing files were found or fabricating their content. |
| Formally accept P01-T01 on repository evidence | Accepted synthetic-MVP limitation / verified low-risk correction | Section I already established repository-evidence readiness; this makes that acceptance explicit per the policy's "complete P01-T01 documentation acceptance requirements when verified." |
| Do not re-implement persistence, identity, real RAG/agent execution, or AWS deployment to "resolve" GAP-002–006 | Accepted synthetic-MVP limitation | Policy item 5 — accept known synthetic-only limitations without unnecessarily implementing future enterprise capabilities; these remain correctly tracked, not closed, not expanded. |
| Draft (not approve) a P01-T02 MVP scope proposal from repository-observable evidence | Documentation improvement, explicitly bounded | Canonical authoritative product documents (business case/PRD, `TASKS.csv`, `PHASE_README.md`, RN prompts) remain inaccessible (GAP-000). Drafting a proposal from the actual implemented fixtures/screens is reversible and non-binding; see `P01-T02_SCOPE_PROPOSAL.md`. Final scope approval is escalated, not decided here (Section K). |
| Do not begin P01-T03 | Scope control | Policy item 9 explicitly gates P01-T03 on canonical P01-T02 scope approval, which has not occurred. |

No governance semantics, authorization logic, security boundary, or approved contract was altered by any decision above. No code was changed.

---

## K. Escalation — material product-scope decision pending product-owner authorization

Per the policy's escalation rule ("fundamentally changes approved product scope") and decision-authority item 8, the following requires product-owner authorization and is **not** decided here:

1. **Verified issue and impact:** The authoritative Phase 01 product documents (business case/PRD "05_Leadership_MVP", technical architecture/runbook, `TASKS.csv`, `PHASE_README.md`, RN01–RN18 prompts) are not present anywhere in the accessible filesystem. `P01-T02_SCOPE_PROPOSAL.md` was therefore drafted from repository-observable evidence only (existing synthetic fixtures, screens, and `CLAUDE.md`), not from the canonical source documents named in `CLAUDE.md`'s own source-of-truth order. There is a real risk this proposal diverges from the actual canonical P01-T02 scope.
2. **Recommended solution:** Product owner reviews `P01-T02_SCOPE_PROPOSAL.md` against the actual master archive / canonical references and either (a) approves it as-is, (b) returns corrections, or (c) supplies the canonical documents so this register and the proposal can be re-reconciled directly against them.
3. **Reasonable alternatives:** (a) Treat this proposal as final without product-owner review — rejected, since it risks locking in an incorrect scope freeze under an enterprise governance product; (b) block all further Phase 01 work until the canonical documents are located — rejected as disproportionate, since P01-T01 closes cleanly on repository evidence alone.
4. **Cost/security/delivery implications:** No cost, security, or deployment impact either way — this is a documentation/scope decision only, with no code, dependency, or infrastructure change attached.
5. **Exact decision requiring approval:** Does the product owner approve `P01-T02_SCOPE_PROPOSAL.md` (MVP scope, exclusions, synthetic fixture inventory, eight-minute demo journey) as the canonical P01-T02 scope freeze — as-is, with corrections, or deferred pending the real canonical documents?

---

## L. State/audit atomicity findings (P01-T04-S4, P01-T04-S5)

| ID | Component | Source evidence | Severity | Impact | Recommended resolution phase | Status |
|---|---|---|---|---|---|---|
| GAP-007 | Approval–Audit atomicity | [server/application/approvalGovernanceService.mjs](server/application/approvalGovernanceService.mjs) `submitApprovalReview`: `setApprovalStatus(outcome.approvalStatus)` executes, then `recordAudit?.(...)` executes immediately after, with no transactional wrapping between the two | Medium | If the status-write port succeeds but the subsequent audit-record port throws, `approvalStatus` has already changed while no corresponding audit event was recorded — an inconsistent approval/audit combination. Verified by a dedicated unit test (`tests/approvalGovernanceService.test.mjs`, "no fabricated approval is produced when the audit-recording port throws") which confirms the thrown error propagates (no fabricated success) but also confirms the status was already mutated before the throw. First identified during the P01-T04-S4 checkpoint narrative but not previously entered in this register; recorded here per the P01-T04-S5 task instruction. | Future phase — would require either reordering (audit before state-write, accepting the opposite risk) or a real transactional/compensating-action design; not resolved by any P01-T04 slice | Open — accepted as a disclosed enterprise-readiness gap, not fixed in this extraction (no new transactional semantics introduced per instruction) |
| GAP-008 | Monitoring-trigger–Audit atomicity | [server/application/monitoringGovernanceService.mjs](server/application/monitoringGovernanceService.mjs) `triggerMonitoringReview`: `setAlertRaised(true)` executes, then `recordAudit?.(...)` executes immediately after, with no transactional wrapping between the two — the same ordering pattern as GAP-007, preserved unchanged from the pre-extraction inline handler (`alertRaised=true;log(...)`) | Medium | If the alert-state-write port succeeds but the subsequent audit-record port throws, `alertRaised` has already changed to `true` while no corresponding `MONITOR` audit event was recorded. Verified by a dedicated unit test (`tests/monitoringGovernanceService.test.mjs`, "no fabricated success is produced when the audit-recording port throws") which confirms the thrown error propagates and that `alertRaised` was already set to `true` before the throw. This is a pre-existing characteristic of the original handler, not a defect introduced by the P01-T04-S5 extraction. | Future phase — same resolution path as GAP-007; the two should likely be addressed together if a transactional/compensating-action design is introduced | Open — accepted as a disclosed enterprise-readiness gap, not fixed in this extraction |

Both findings are structural characteristics of the existing synthetic in-memory demo (no database transaction, no compensating action, no durable/tamper-evident audit ledger — see GAP-004) and were not introduced by either extraction slice; they are now explicitly documented rather than only implied by code inspection.

## M. State/audit atomicity — extended coverage confirmed in the mock-agent workflow (P01-T04-S6-B)

During the P01-T04-S6-B documentation task, the same root cause already tracked as GAP-007/GAP-008 (two independently-injectable ports called in sequence with no atomicity guarantee between them) was confirmed to also exist in [server/application/agentGovernanceService.mjs](server/application/agentGovernanceService.mjs), in **both directions** — this is recorded as an extension of GAP-007/GAP-008's root cause, not a new GAP ID, since it is the same underlying architectural characteristic (an existing finding was searched for before adding this entry, per the Phase G instruction not to duplicate under a different name).

- **`proposeMockAction`: state-before-audit (same direction as GAP-007/GAP-008).** `setPending(pendingRecord)` executes, then `recordAudit?.(...)` executes immediately after. If the audit port throws after the pending-state write already succeeded, a `REQUIRE_APPROVAL` pending action is left recorded with no corresponding audit event. Verified by a new unit test (`tests/agentGovernanceService.test.mjs`, "proposeMockAction: a thrown audit-recording port leaves the pending state already written").
- **`resolvePendingAction`: audit-before-state-clear (the inverse order from GAP-007/GAP-008).** `recordAudit?.(...)` executes, then `setPending(null)` executes immediately after. If the audit port throws, the pending action is **not** cleared (the opposite partial-state risk: an unresolved pending action can be left stuck, rather than a status silently advancing with no audit trail). Verified by a new unit test (`tests/agentGovernanceService.test.mjs`, "resolvePendingAction: a thrown audit-recording port propagates before clearing pending").

**Disposition:** no code was changed to fix either ordering — per this task's explicit instruction, only documentation and narrowly-scoped regression tests were added. Both orderings are pre-existing characteristics of the P01-T04-S2 extraction (unchanged by this task) and share GAP-007/GAP-008's existing "Open — accepted as a disclosed enterprise-readiness gap" status and future resolution path (a real transactional/compensating-action design addressing all three call sites together, since they share one root cause).

## N. P01-T04-S6-D — RN04 reconciliation: TypeScript contracts, Ports & Adapters, ADR disposition (2026-11-21)

Baseline for this task: commit `791758c7da92a62f688000092b9c2cd3c63459b5` (P01-T04-S6-B), branch `master`, clean working tree, 442 passing tests. The previous (S6-C) reconciliation pass recommended **CONDITIONAL CANDIDATE**, naming exactly the three gaps this task addresses: no compiler-checked server-side DTOs, an unreconciled six-category Ports & Adapters assessment, and an unresolved ADR allocation. This task authorizes only closing those three named gaps — not P01-T04 closure itself.

### GAP-000 — reconciliation of recovered-reference status vs. remaining technical conformance

GAP-000 (canonical RN04/P01-T01 reference text inaccessible) was previously closed **administratively** (process-gate only, Section J) and separately **reconfirmed unavailable** at every S1–S6-B checkpoint. This task distinguishes, as instructed, four things that were previously blurred together under one finding:

1. **Adapted reference text recovered and hash-verified.** `RN04_source_pack/` (`RN04_Define_canonical_API_and_Ports_and_Adapters.md`, `P01-T04_Define_hexagonal_boundaries.md`, `PHASE_README.md`) was read in full this session. Its own `SOURCE_MANIFEST.md` claims three SHA-256 hashes; this task independently recomputed `sha256sum` over the same three files and the digests matched exactly, character-for-character. The RN04 file explicitly self-identifies as "a working-brand adaptation of the original RN04 prompt... implementation intent unchanged" — this pack is therefore verified-authentic **project playbook wording**, not independent proof of an inaccessible pre-adaptation original. That distinction is preserved, not claimed away.
2. **Original pre-adaptation source: still unverified.** No claim is made, here or elsewhere, that the adapted text is byte-identical to whatever Anthropic/partner source document it was adapted from — that document has never been located in this repository or the accessible filesystem, consistent with every prior GAP-000 entry.
3. **Requirements conformance now assessed.** With the recovered text in hand, this task cross-checked its three concrete deliverable requirements ("TypeScript contract modules, tests and ADR", six named port categories, a golden test) against the actual repository state — see Phase B/C/D below and the requirement-to-evidence matrix in `BUILD_CHECKPOINT.md`'s P01-T04-S6-D entry.
4. **Remaining technical gaps and pending owner decisions.** Recorded below (Repository/Evidence/LLM/Tool deferrals) and in the ADR disposition — none of these are closed by this task, only precisely characterized.

**Disposition: GAP-000 remains closed administratively (unchanged from Section J); this entry adds the conformance assessment that administrative closure had deferred, without reopening or re-litigating the original process finding.**

### Ports & Adapters — deferred categories requiring milestone-owner approval

Full per-port rationale is in `docs/architecture/CURRENT_STATE_ARCHITECTURE.md`'s "RN04 Ports & Adapters matrix" (updated by this task). Summary of what changed and what remains open:

- **Reclassified (documentation only, no code change):** risk-fact lookup and RAG retrieval moved from PARTIAL to **IMPLEMENTED** — both already have a real injected port, a working local adapter, and swapped-test-double coverage, the identical bar already used for the audit/approval-state/monitoring-state ports. The prior PARTIAL label was inconsistent with that bar, not a sign of missing capability.
- **DEFERRED — OWNER APPROVAL REQUIRED (no code added, per this task's explicit anti-speculative-abstraction rule):**
  - **Evidence access.** No decision path consults evidence status. CLAUDE.md's "unscanned, expired or quarantined evidence inadmissible" invariant cannot be enforced until a separately approved evidence-admissibility design exists (this task's own Phase C rule forbids connecting evidence into risk authorization without that separate approval). Carries forward the existing "Critical evidence relationship" finding from S6-A/S6-B (`CURRENT_STATE_ARCHITECTURE.md`), not a new discovery.
  - **LLM integration.** No dedicated LLM-shaped port exists; this task's rule forbids building or invoking an LLM and permits only a non-operational interface if clearly justified. `ragQueryService`'s existing `generateAnswer` port is the de facto future swap-in seam; a second, parallel, never-called "LLM port" was judged to be exactly the "unused adapter manufactured to make a completeness checklist green" this task explicitly disallows, so none was added.
  - **External tool/action integration.** No tool-invocation port exists; this task's rule forbids real tool execution and requires preserving `executed:false`. An interface-only tool port would have no permitted caller under that rule, so none was added.
  - **Repository — systems/evidence inventory read path.** `GET /api/state`/`GET /api/audit/export` read `server/data.mjs` arrays directly, not through a port. Not consulted by any governance decision; wrapping it now would be speculative, so it is deferred rather than implemented.
- **Unchanged, out of scope by explicit instruction:** Policy evaluation remains PARTIAL **by design** — this task's rule forbids an external policy engine or LLM-dependent policy authorization, so the existing deterministic pure-function rules are the correct and complete implementation for this phase, not a gap to close.

**Milestone-owner action required:** accept or reject the four DEFERRED dispositions above. None of them were implemented, and none should be read as silently resolved.

### ADR requirement — allocation disposition

RN04's recovered text names an ADR ("architecture decision record") as a required output of this task. The Phase 01 execution plan (`PHASE_README.md`, read this session) separately and explicitly assigns ADRs to **P01-T05** ("Document architecture decisions... RN01,RN04... ADRs identify accepted/deferred choices, security risks and costs"), a distinct task that has not been started.

- **Why not yet fulfilled:** this task's own instructions explicitly prohibit implementing P01-T05 or producing its ADR package during S6-D; doing so would also duplicate effort against a task the Phase 01 plan already owns end-to-end (not just the P01-T04 slice of it).
- **Dependency:** P01-T05 is gated on P01-T04's five extracted slices (S1–S5) and this task's port/contract reconciliation (S6-D) existing first, since an ADR for "data stores, IAM, RAG ACLs, mock tool, AWS hosting and offline fallback" needs the current-state facts this task and its predecessors just established.
- **Milestone-owner approval needed on:** whether to allocate the RN04-named ADR entirely to P01-T05 (this task's assumption, consistent with `PHASE_README.md`), or require a narrower P01-T04-scoped ADR stub before P01-T05 starts.
- **Exact condition for P01-T04 closure on this point:** P01-T04 may close without its own ADR **only if** the milestone owner accepts the P01-T05 allocation above; absent that acceptance, P01-T04 remains open pending at minimum a documented ADR allocation decision (not a full ADR).

**Disposition: not waived.** No ADR content was fabricated and no claim is made that this requirement is satisfied by any existing document.

### What this task changed vs. did not change

**Changed (documentation + narrowly-scoped type annotations, zero governance-decision behavior change):** `server/contracts/apiContracts.d.ts` (new canonical DTO module); JSDoc `@param`/`@returns` in the five contract modules and five application services now reference it; `tsconfig.server.json` + `npm run typecheck:server` (new, real executable gate); one new regression test (`tests/serverContractsTypecheck.test.mjs`) proving that gate actually runs; two comment-only JSDoc syntax fixes in domain modules (multi-line `@typedef` unions that never parsed) and one JSDoc `@type` cast fix in `agentGovernanceService.mjs` (a literal-type-widening gap), both surfaced by actually wiring up the typecheck for the first time — neither is a runtime behavior change, confirmed by the unchanged 442-test baseline plus one new passing test (443 total) and an unchanged production build.

**Not changed:** no governance decision logic, no HTTP response shape, no audit behavior, no new port/adapter code, no new dependency, no AWS/Snowflake import, no real LLM/tool call, no ADR, no P01-T04 closure claim.

## O. P01-T04-CLOSE — Foundation acceptance disposition (2026-11-21)

The project owner explicitly authorized "P01-T04 foundation acceptance with the six proposed dispositions" on 2026-11-21 (recorded in full in [docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md](docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md)). This section records the resulting disposition of every open item this closure touches. **No existing finding ID is removed or overwritten below; every disposition is additive to the history already recorded in Sections 0/E/I/J/L/M/N.**

**GAP-000 (canonical reference provenance).** Administrative closure (Sections I/J) is preserved unchanged. Added to that history: the adapted RN04 reference recovered and hash-verified at S6-D (`RN04_source_pack/`, matching `SOURCE_MANIFEST.md`'s SHA-256 digests, re-confirmed present during this closure's Phase A baseline review) is now **accepted by the project owner as the operative project requirements source for foundation-stage acceptance** (P01_T04_FOUNDATION_ACCEPTANCE.md Decision 5). This is explicitly **not** a claim that the pre-adaptation original (never located in this repository or the accessible filesystem) has been recovered, authenticated, or proven byte-identical to any Anthropic/partner source — that distinction is preserved exactly as stated in Section N item 2. No provenance proof beyond the hash match against `SOURCE_MANIFEST.md` is claimed.

**GAP-007 (Approval/Audit atomicity) and GAP-008 (Monitoring/Audit atomicity).** Both **retain OPEN status**. The underlying atomicity risk is unchanged — no code was modified by this closure. The project owner has **accepted deferral of both for P01-T04 foundation closure** (P01_T04_FOUNDATION_ACCEPTANCE.md Decision 6); this is a decision to close the foundation milestone without resolving them, not a reclassification of either as resolved. A transactional or compensating-action design remains required before either can close, and is allocated to a future, not-yet-assigned milestone (see the traceability table in P01_T04_FOUNDATION_ACCEPTANCE.md Section 7).

**Agent proposal/resolution audit-state inconsistency (Section M extension of GAP-007/GAP-008's root cause).** The existing cross-reference to GAP-007/GAP-008 is preserved; its status **remains unresolved**. The project owner's Decision 6 acceptance covers this extension explicitly (named alongside GAP-007/GAP-008 in the owner's six dispositions) — again, deferral acceptance, not resolution.

**Evidence, LLM, Tool, and inventory-Repository port deferrals (Section N).** Approval status for each of these four deferrals is changed from **pending** to **OWNER ACCEPTED FOR FOUNDATION DEFERRAL** (P01_T04_FOUNDATION_ACCEPTANCE.md Decision 2). **Implementation status for all four is unchanged — still not implemented, still no port or adapter code exists for any of them.** Owner acceptance authorizes closing the foundation milestone without them, not building them.

**Policy (Section N: "PARTIAL — by design, not a gap to close here").** The project owner has accepted the deterministic pure-domain policy architecture as appropriate for the current foundation (P01_T04_FOUNDATION_ACCEPTANCE.md Decision 3). This records owner acceptance of the existing design; it does not change the PARTIAL-by-design classification and does not claim a complete enterprise policy-management engine exists.

**ADR requirement (Section N: "ADR requirement — allocation disposition").** The project owner has explicitly accepted allocating the RN04-named ADR to **P01-T05** (P01_T04_FOUNDATION_ACCEPTANCE.md Decision 4). **The ADR is not delivered by this closure** — P01-T05 has not been started, and no ADR content exists anywhere in this repository. This satisfies the "exact condition for P01-T04 closure on this point" already named in Section N: P01-T04 may close without its own ADR once the milestone owner accepts the P01-T05 allocation, which has now occurred.

**All other gaps (GAP-001 through GAP-006, and every synthetic-demo/security/privacy/identity/monitoring/production limitation recorded elsewhere in this register) retain their existing technical status, unchanged by this closure.**

**Overall disposition: P01-T04 — FOUNDATION ACCEPTED WITH EXPLICIT DEFERRALS.** This closes the foundation-architecture scope of P01-T04 on the project owner's explicit authorization. It does not close GAP-007, GAP-008, or the Section M extension; it does not implement any of the four deferred ports; it does not deliver the ADR; and it does not claim production readiness, full M01–M08 completion, or regulatory compliance. See [docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md](docs/architecture/P01_T04_FOUNDATION_ACCEPTANCE.md) for the complete record.

## P. P01-T05 — Architecture Decision Records prepared, no gap closed (2026-11-21)

Eight proposed ADRs plus an index were prepared under [docs/architecture/adr/](docs/architecture/adr/), per the P01-T04 Foundation Acceptance Decision 4 ADR allocation above. Every ADR is status `PROPOSED — OWNER REVIEW REQUIRED`; none is an approved architectural decision, and **no finding in this register is closed, reclassified, or reduced in severity by this entry.**

**References added for traceability only:**
- GAP-004 (backend persistence, in-memory) — addressed by [ADR-001](docs/architecture/adr/ADR-001-persistence-repository-ports.md)'s proposed PostgreSQL-behind-existing-ports recommendation. Remains **OPEN**.
- GAP-003 (Evidence Vault stubs) and the "Critical evidence relationship" finding (Section N) — addressed by [ADR-003](docs/architecture/adr/ADR-003-evidence-admissibility.md)'s proposed Evidence-port-and-admissibility-fact recommendation. Remains **OPEN**.
- GAP-007, GAP-008, and the Section M agent-workflow extension — addressed by [ADR-008](docs/architecture/adr/ADR-008-state-audit-atomicity.md)'s proposed real-transaction recommendation, explicitly sequenced behind ADR-001. All three remain **OPEN**, consistent with the P01-T04 Foundation Acceptance Decision 6 acceptance of deferral — that decision accepted deferring remediation, not resolving it, and this entry does not change that.
- The four P01-T04 Decision 2 deferred-port dispositions (Evidence, LLM, Tool, inventory-Repository) remain **OWNER ACCEPTED FOR FOUNDATION DEFERRAL, NOT IMPLEMENTED** — [ADR-002](docs/architecture/adr/ADR-002-trusted-identity-authorization.md), [ADR-004](docs/architecture/adr/ADR-004-governed-rag-authorization.md), [ADR-005](docs/architecture/adr/ADR-005-llm-integration-boundary.md), and [ADR-006](docs/architecture/adr/ADR-006-tool-execution-human-approval.md) each propose a path forward for the relevant deferral, but none is implemented or approved by this entry.
- AWS hosting, offline fallback, and cost ([ADR-007](docs/architecture/adr/ADR-007-aws-hosting-offline-cost.md)) has no dedicated prior GAP ID; this entry does not create one, since the underlying facts (unexecuted `deploy/aws/*` plans, no AWS resource provisioned) were already disclosed in Section D above.

**Disposition:** This section records that the ADR-allocation obligation named in Section N/O (Decision 4) has been **acted on by drafting the proposed package**, not that the obligation is discharged — discharge requires project-owner review and an explicit accept/reject/revise decision per ADR, per the traceability table in `docs/architecture/adr/README.md`. No code, test, dependency, or configuration file was changed to produce this section or the ADR package it references.

## Q. P01-T05-APPROVE-CLOSE — Owner approval of the eight ADRs' architecture direction (2026-11-21)

The project owner explicitly authorized "what is next step ? Take all as my approvals" on 2026-11-21, interpreted (per the task instruction that requested this closure) as explicit approval of the eight proposed ADR recommendations under `docs/architecture/adr/`, subject to the verification recorded in [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md). All eight ADRs were re-read in full and cross-checked for consistency before acceptance; no material architectural contradiction was found. Each ADR's status changed from `PROPOSED — OWNER REVIEW REQUIRED` to `ACCEPTED — OWNER APPROVED (architecture direction only)`, with an added "Disposition of owner/stakeholder decisions" section naming exactly which vendor/budget/implementation decisions remain outstanding and NOT granted by this acceptance (most notably: ADR-007's AWS deployment and budget authorization is explicitly **not** granted).

**No finding in this register is closed, reclassified, or reduced in severity by this section — architecture-direction approval is a decision about what to build next, not evidence that it has been built:**

- GAP-004 (backend persistence, in-memory) — ADR-001's direction accepted. Remains **OPEN**.
- GAP-003 (Evidence Vault stubs) and the "Critical evidence relationship" finding — ADR-003's direction accepted. Remains **OPEN**.
- GAP-007, GAP-008, and the Section M agent-workflow extension — ADR-008's direction accepted, including the owner's explicit confirmation that all three remain OPEN until the real transactional fix is implemented and validated (not merely approved in writing). All three remain **OPEN**.
- The four P01-T04 Decision 2 deferred-port dispositions (Evidence, LLM, Tool, inventory-Repository) remain **OWNER ACCEPTED FOR FOUNDATION DEFERRAL, NOT IMPLEMENTED** — ADR-002, ADR-004, ADR-005, and ADR-006's directions are now additionally accepted, but implementation status for all four is unchanged.
- GAP-000 (canonical reference provenance) — unchanged; this section does not reopen or re-litigate its administrative closure (Sections I/J/N/O).

**What this section does not do:** does not authorize any AWS resource, vendor contract, or spend; does not implement any port, adapter, or transactional fix; does not modify any application source, test, dependency, or configuration file; does not begin P01-T06, Phase 02, cloud provisioning, real RAG/LLM integration, tool execution, or agent implementation.

## R. P01-T06 — CI workflow added; no existing finding closed (2026-11-21)

`.github/workflows/ci.yml` was added, running `npm run lint`, `npm run scan:secrets`, `npm run typecheck:server`, `npm run typecheck:test`, `npm test`, and `npm run build` on every PR to and push to `master`. Full detail is in `BUILD_CHECKPOINT.md`'s P01-T06 entry.

- **GAP-005 (reproducibility verification)** — relevant but **not closed**. The workflow runs `npm ci` against the committed lockfile on a clean `ubuntu-latest` runner on every PR, which is exactly the kind of clean-environment install GAP-005 asks for — but only once it actually executes on GitHub's infrastructure. No git remote exists and no hosted run has occurred, so this remains **OPEN**; it will only be resolvable with the hosted-execution evidence named in `BUILD_CHECKPOINT.md`'s "Evidence required for formal P01-T06 acceptance" list.
- **No other open finding** (GAP-000 through GAP-008, or the Section M/O agent-workflow extension) is affected, closed, or reclassified by adding a CI workflow — none of them are testable by a lint/typecheck/build/secret-scan gate; they require code-level transactional, persistence, or identity changes not performed by this task.
- No new finding ID was opened for "no hosted CI run exists yet" — this is tracked as an explicit, named limitation and acceptance precondition in `BUILD_CHECKPOINT.md` rather than a GAP ID, since it is expected to close naturally once the remote/push/branch-protection steps occur, not through further code or architecture work.

## S. P01-T06-CI-REMEDIATE — Node 22 runtime compatibility gap (2026-11-22)

| ID | Component | Source evidence | Severity | Impact | Recommended resolution phase | Status |
|---|---|---|---|---|---|---|
| GAP-009 | `package.json` `engines.node` vs. actual runnable compatibility | Hosted run `44976434240` (job `137067284251`) failed `npm run test:ui` on Node `22.12.0` with `TypeError: Cannot read properties of undefined (reading 'bind')` at `node_modules/undici/lib/interceptor/decompress.js:78` — `undici@8.13.1` (pulled in transitively by `jsdom@31.0.1`) unconditionally destructures and `.bind()`s `zlib.createZstdDecompress`, an API added to Node.js only in `v22.15.0`/`v23.8.0`. `package.json` declares `"engines": {"node": ">=22.12.0"}` | Medium | The declared minimum supported Node version (`22.12.0`) cannot actually run this project's own test suite (`npm test` crashes at `test:ui` startup, 0 of 80 UI tests ever execute) — not a narrow edge case, a full inability to run the mandatory quality gate. Any Node 22.x patch below `22.15.0` (22.12.0 through 22.14.x) is affected identically, since the fault is a missing runtime API, not test content. Does not affect `test:api`/`test:web` (neither loads jsdom/undici). | Before any claim of Node 22 support is relied upon; immediate practical workaround already applied by pinning hosted CI to Node 24.22.3 (does not resolve this gap, only routes around it for CI) | Open — newly identified during P01-T06-CI-REMEDIATE; no code or `package.json` change made to resolve it, per that task's explicit instruction not to silently modify the declared runtime range. Owner decision needed: raise `engines.node` to `>=22.15.0` (truthful floor) or explicitly accept Node 22.12.0–22.14.x as unsupported/best-effort. |

This finding is scoped narrowly to the `undici`/`jsdom`/`zlib` dependency chain identified above; it does not imply any other Node 22.x incompatibility exists elsewhere in the codebase, and none was observed.

## T. GAP-009 — RESOLVED (2026-11-26)

**Disposition change only — Section S's original finding, evidence, and history are preserved unchanged above, per instruction not to erase prior findings.**

A dedicated remediation task (branch `fix/gap-009-node-engine-floor`, isolated worktree, cut from verified `origin/master` `a5dff50`) closed this gap with direct evidence rather than inference:

- Independently re-verified the exact API-availability boundary using official portable Node.js binaries (not assumed from documentation alone): `zlib.createZstdDecompress` is `undefined` on Node `v22.14.0` and a `function` on Node `v22.15.0`.
- Evaluated raising the Node 22 floor (Option A) against standardizing on Node 24 LTS (Option B), per the remediation task's instructions. Option B was not selected because it would have required demonstrating a specific Node 24 floor directly (the task explicitly warned against assuming Node 24.22.3 compatibility extends to every earlier Node 24 release), and no earlier Node 24.x binary was available or tested in that session. Option A was selected because it could be, and was, demonstrated directly: the full quality-gate pipeline (`lint`, `scan:secrets`, `typecheck:server`, `typecheck:test`, `npm test` — 443/443 passing, `build`) was executed end-to-end against Node `v22.15.0` itself and passed cleanly.
- `package.json`'s `engines.node` raised from `>=22.12.0` to `>=22.15.0`; `package-lock.json`'s mirrored `engines` field resynced via `npm install` (diff confirmed to be exactly that one field — no dependency version changed).
- Developer-facing Node version guidance corrected for consistency: `docs/01-getting-started/README.md`, `docs/11-architecture/ci-quality-gates.md`, root `README.md` (AWS deployment variant), and `CLAUDE.md`'s "Target stack" line.
- `.github/workflows/ci.yml` was deliberately **not modified** — its existing Node `24.22.3` pin remains valid and unchanged; this task corrects the declaration CI was already routing around, it does not change CI itself.

**Status: RESOLVED.** The declared engine minimum now matches a version demonstrated — by direct execution of every mandatory quality gate, not by citation of a different version's success — to run both the application and its complete test suite. Full evidence is in `BUILD_CHECKPOINT.md`'s "GAP-009 — Node.js runtime compatibility remediation" entry. This disposition change does not affect, close, or reclassify any other open finding in this register (GAP-000 through GAP-008, or the Section M/O/R items) — none of them concern the Node engine declaration.

**Not yet done by this task, carried forward:** the change has not been pushed, has not run on hosted CI, and has not been merged into `master` — those steps require product-owner approval, per this task's explicit stop condition. P01-T06's remaining hosted-verification blockers (Section R) are unaffected and unchanged.
