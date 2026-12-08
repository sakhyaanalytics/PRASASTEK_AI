# PRASASTEK AI — Build checkpoint

## QUICKWIN-13 — Governance Control Catalog & Risk-to-Control Mapping (2026-12-01 UTC, UNCOMMITTED for review; 791/791 tests)

Branch `feature/quickwin-13-control-mapping` (worktree `PRASASTEK_AI_qw13_worktree`) from QUICKWIN-12 `8a9b800`.

- Server-owned illustrative catalog `server/domain/governanceControlCatalog.mjs`: 14 controls `GC-XXX-NN` in 7
  categories, version `prasastek-demo-controls-2026.1`, basis `ILLUSTRATIVE_INTERNAL_DEMO`, no external citations
  claimed. `GET /api/governance/controls` (read-only, no query parameters).
- `GET|POST /api/registry/systems/{id}/control-mappings`, `GET|PATCH …/control-mappings/{mappingId}`,
  `GET …/{mappingId}/history`, `GET /api/registry/systems/control-mapping-status` (registry loopback + JSON guard now
  also covers PATCH; CORS allows PATCH). Fixture ids 403, unknown 404, retired systems read-only (409).
- Registry SQLite DB gains `governance_control_catalog` (seeded anchor), `governance_control_mappings` and
  `governance_control_mapping_events` (additive migration, `PRAGMA foreign_keys=ON`, UNIQUE (system, control), CHECKs
  mirror the rules). Mapping + event written in one IMMEDIATE transaction; submission-key replay, expectedRevision,
  200-event cap per mapping.
- Rules: Not Applicable needs a ≥20-char rationale; Applicable needs rationale + responsible owner; implementation
  status beyond Not Evaluated only for Applicable; Implemented stored as `ASSESSOR_DECLARED_UNVERIFIED`. Assessment
  context is copied from the latest STORED QUICKWIN-12 assessment (client sends only `expectedAssessmentEventId`);
  a newer assessment marks mappings "Review required" without rewriting them. Risk decision, authorization (Unknown),
  lifecycle and owner are never changed. recordedBy is always null / unverified.
- UI: Control Catalog page (nav), Governance controls section in the registered-system detail (map, update with
  reason, details + history, return path to the risk assessment), factual mapping-count panel in Monitoring (not
  turned into signals or KPIs).
- Continuation fix: an open mapping details view re-reads its mapping when a newer assessment is recorded (it
  previously kept showing a superseded "Current"); +1 UI regression test.
- Tests: API 409, Web 176, UI 206 = 791. Browser evidence in `QW13_verification_evidence/` (outside repo).

## QUICKWIN-12 — Risk Assessment for Registered AI Systems (2026-12-01 UTC, UNCOMMITTED for review; 757/757 tests)

Branch `feature/quickwin-12-registered-system-risk` (worktree `PRASASTEK_AI_qw12_worktree`) from QUICKWIN-11 `ba52d97`.

- `GET|POST /api/registry/systems/{id}/risk-assessments`, `GET /api/registry/systems/assessment-status` (loopback +
  JSON content-type registry guard). Ids resolve server-side through the registry; fixture ids 403, unknown 404.
- The UNCHANGED `evaluateRisk` runs via `riskEvaluationService.evaluateSuppliedFacts`. Legal applicability and control
  status are assessor-declared (recorded `ASSESSOR_DECLARED_UNVERIFIED`) with a 10–500 char basis; authorization is
  always server-set `UNKNOWN` (no authorization record exists), so only BLOCKED / REVIEW_REQUIRED are reachable.
  Caller-supplied authorization/decision/tier/role/actor keys are refused.
- Same history SQLite DB: structured `assessment_events` row + new `registered_system_assessments` row in one
  IMMEDIATE transaction (DB CHECK pins authorization to UNKNOWN); submission-key replay, expectedRevision check,
  retired systems refused, 200/system cap, bounded newest-first reads. No registry/lifecycle/approval change.
- UI: Risk assessment section in the registered-system detail (Assess AI System / Reassess, latest recorded
  assessment, history); registry row shows the stored decision ("not a risk tier") or Not Assessed; Monitoring and
  Pulse history resolve registered ids by exact id with a "Locally registered system" label and link to the detail.
  Pulse KPIs unchanged (fixtures only).
- Tests: API 390, Web 169, UI 198 = 757. One QW10 UI assertion updated (obsolete "Assessment Not Available" note).
  Browser evidence (58/58) in `QW12_verification_evidence/` (outside repo).

## QUICKWIN-11 — AI System Ownership & Lifecycle Management (2026-12-01 UTC, UNCOMMITTED for review; 730/730 tests)

Branch `feature/quickwin-11-ownership-lifecycle` (worktree `PRASASTEK_AI_qw11_worktree`) from QUICKWIN-10 `74916bd`.
- API (same loopback + JSON content-type guard as registration, now applied to every path under /api/registry/systems):
  POST /api/registry/systems/{id}/ownership and /lifecycle (body: owner|lifecycleStage, reason 5–300 chars,
  expectedRevision, submissionKey UUID; unknown fields incl. risk/approval/evidence/actor rejected) → 201 applied / 200
  idempotent replay; 400 invalid id/input/transition/no-change; 403 synthetic fixture read-only; 404 unknown id;
  405 wrong method; 409 stale revision / submission conflict / per-system history cap (1000); 503 unavailable/write failed.
  GET /api/registry/systems/{id}/history?limit=1..50 (default 20) → current record + revision + newest-first changes.
- Lifecycle policy (local demo, not a regulatory gate; same five stages): Planning→Development|Retired;
  Development→Planning|Testing|Retired; Testing→Development|Production|Retired; Production→Testing|Retired; Retired terminal.
  Production is a classification only. Retired systems stay listed; ownership stays editable.
- Storage: same registry SQLite file. Additive migration adds `registered_ai_systems.revision` (default 1) and STRICT table
  `registered_ai_system_changes` (server change id `CHG-`+16 hex, UTC time, previous/new value, reason, resulting
  revision, changed_by NULL, actor_verification 'unverified', UNIQUE submission key). Update + change row in one
  BEGIN IMMEDIATE transaction with revision-guarded UPDATE; rollback on any failure. QUICKWIN-10 registration record
  shape and list API unchanged. Not tamper-proof/immutable/audit-certified.
- UI (registered-system detail only): Ownership and Lifecycle sections with Edit Ownership / Change Lifecycle Stage
  inline editors (required reason, permitted stages only, single-submission lock + submission key, 409 reload), focused
  confirmation, Change history table. Fixtures expose no edit action. Risk/authorization/evidence unchanged.
- Test change: `systemRegistryStore.test.mjs` table-list assertion now expects the change-history table too.
- Gates (Node 24.16.0): test:api 376/376, test:web 162/162, test:ui 192/192; tsc app/server/test, lint, build,
  secretlint, git diff --check exit 0. Logs: `QW11_verification_evidence/gates/` (outside repo).
- Browser (system Chrome headless, real backend 127.0.0.1:3111, taskkill /F + restart on the same SQLite file,
  1440 + 820, non-loopback requests blocked): 50/50 checks; evidence in `QW11_verification_evidence/browser/`.

## QUICKWIN-10 — AI System Registration and Onboarding (2026-12-01 UTC, UNCOMMITTED for review; 694/694 tests)

Branch `feature/quickwin-10-ai-system-intake` (worktree `PRASASTEK_AI_qw10_worktree`) from QUICKWIN-09 `43dc765`.
- API: POST /api/registry/systems (201 created / 200 idempotent replay; 400 field errors; 409 duplicate name, submission
  conflict or capacity; 415 non-JSON; 403 non-loopback; 503 storage unavailable/write failed, generic messages) and
  GET /api/registry/systems. Loopback check and JSON content-type check run BEFORE the body is read; the existing origin
  check and the 8 KB body cap still apply. Server-generated id `AIS-` + 12 hex digits (UNIQUE, regenerated on collision);
  caller ids, risk, status, approval or evidence fields are rejected. Fixture names are reserved. No actor recorded
  (registeredBy null, actorVerification 'unverified'); this is not enterprise authentication.
- Storage: separate local SQLite file `.local-data/ai-system-registry.sqlite` (AI_SYSTEM_REGISTRY_PATH, same allowed roots
  as history, via the new generic `resolveLocalSqlitePath`), STRICT table, BEGIN IMMEDIATE + synchronous=FULL,
  parameterized SQL, capacity 500. Independent of assessment-history logic.
- UI (AI Registry only): Register AI System form (client pre-validation, error summary, single-submission lock +
  submission key), registered rows merged into the Registry table with Locally registered / Synthetic fixture labels,
  Not Assessed / Not Reviewed / None linked, search (name/owner/id/domain/type/stage), status + record-source filters,
  read-only registered-system detail with "Assessment Not Available". Registered systems are deliberately NOT added to
  /api/state, Pulse, Overview KPIs, Risk & Controls, Evidence Vault or Monitoring (no KPI definition changed).
- Gates (Node 24.16.0): test:api 355/355, test:web 157/157, test:ui 182/182; tsc app/server/test, lint, build,
  secretlint, git diff --check exit 0. Logs: `QW10_verification_evidence/gates/` (outside repo).
- Browser (system Chrome headless, real backend 127.0.0.1:3101, taskkill /F + restart on the same SQLite file,
  1440 + 820, non-loopback requests blocked): 38/38 checks; evidence in `QW10_verification_evidence/browser/`.

## QUICKWIN-08 — Integrated governance monitoring and MVP demonstration (2026-11-30/12-01 UTC, UNCOMMITTED; 649/649 tests)

Branch `feature/quickwin-08-integrated-governance-mvp` (worktree `PRASASTEK_AI_qw08_worktree`) from QUICKWIN-07 `265979c`.
- Gap closed: Monitoring assessment signals were derived only from the in-memory ledger (free-text `"<id> evaluated: X"`),
  so they disappeared on API restart while persisted history remained. `buildGovernanceSignals` now also takes the
  already-validated, bounded (`limit=10`) history page Monitoring already loads (`assessments`): structured
  eventId/aiSystemId/decision/recordedAt, SAME `classifyAssessmentDecision` rule, source label "Persistent Local Governance
  History · demo API local SQLite (synthetic)". Ledger RISK entries whose server-written `assessmentEventId` matches a
  used persisted record are skipped (no duplicate); unlinked ledger entries keep the old rule. Assessment signals sorted
  newest-first by recorded time (stable). History failure => explicit warning + ledger-only fallback (nothing invented).
- UI (Monitoring only): scope note (newest N of total persisted, display limit 10), summary split "x from persistent
  history · y from the in-memory ledger only", rules text. No server, API contract, risk algorithm, registry, evidence,
  Pulse KPI or other screen change. `signalSummary` unchanged.
- Files: src/monitoringSignals.mjs/.d.mts, src/GovernanceMonitoring.tsx, src/polish.css (2 lines), tests
  (monitoringSignals +10, assessmentHistoryApi +2 incl. real process restart, new MonitoringPersistedSignals.test.tsx +7).
- Gates (Node 24.16.0, 2026-12-01): test:api 329/329, test:web 150/150, test:ui 170/170; tsc app/server/test, lint,
  build, secretlint, git diff --check exit 0. Logs: `QW08_verification_evidence/gates-final/` (outside repo).
- Browser (system Chrome headless, real backend 127.0.0.1:3081, hard kill taskkill /F + restart on same SQLite file,
  1440 + 820): 40/40 checks; evidence in `QW08_verification_evidence/browser/` (outside repo).
- NODE 22.12.0 VALIDATION: NOT EXECUTED (no local 22.12.0 binary). Finding: `Dockerfile.api` (`node:22-alpine`, floating)
  runs `node server/index.mjs` WITHOUT `--experimental-sqlite`; on 22.12 history would be disabled and assessments 503.
  Not changed (deployment out of scope).

## QUICKWIN-07 — Persistent Local Governance History (2026-11-29, SQLite revision 2026-11-30; final acceptance 2026-11-30, committed locally, not pushed; 630/630 tests)

Branch `feature/quickwin-07-persistent-governance-history` (worktree `PRASASTEK_AI_qw07_worktree`) from QUICKWIN-06 `0c4fa9b`.
- Each successful POST /api/risk/evaluate writes one structured `risk.assessment.completed` record (eventId `gae_<uuid>`,
  sequence, aiSystemId, decision, policyVersion, server UTC recordedAt, source `synthetic-demonstration`,
  actorSubject null / actorVerification `unverified`) BEFORE the in-memory ledger entry; a failed durable write fails
  closed (503, no decision returned, no ledger entry). Decision algorithm, registry fixtures and evidence unchanged.
- Storage: local SQLite via built-in `node:sqlite` (no new dependency) behind the narrow store interface
  (append/list/status/close): STRICT table `assessment_events`, AUTOINCREMENT sequence, UNIQUE event_id, CHECK on
  decision and actor_subject IS NULL, WAL + synchronous=FULL, parameterized SQL only. Default
  `<repo>/.local-data/governance-assessment-history.sqlite` (gitignored, plus *.sqlite-wal/-shm/-journal);
  GOVERNANCE_HISTORY_PATH must be a `.sqlite` file inside `.local-data` or the OS temp dir. Node 22.12 (engine floor/CI)
  needs `--experimental-sqlite`, so `start`, `dev:api`, `test:api` and test-spawned servers pass it; if `node:sqlite`
  cannot load, only history is disabled (assessments fail closed with 503). Supersedes the earlier JSONL adapter.
  Not tamper-proof, immutable or audit-certified.
- API: GET /api/governance/assessment-history?systemId&limit(1-50)&before (loopback clients + existing origin check;
  not enterprise authentication). Risk response gains additive `assessmentEventId`; in-memory RISK ledger entries carry
  the same id, which the UI uses to avoid showing one assessment twice.
- UI: event id on Risk & Controls; Persistent Local Governance History panel in the Pulse and Monitoring with
  open-system navigation (Monitoring return + focus restore). Monitoring signals still derive only from the ledger.
- Tests: 327 api + 140 web + 163 ui = 630 pass (592 baseline + 38). typecheck (app/server/test), lint, build,
  secretlint, git diff --check: exit 0. Browser-verified with a real backend stop/restart (127.0.0.1:3071, desktop
  1440 + tablet 820); evidence in `QW07_verification_evidence/sqlite-run/` (outside repo;
  32/32 checks, hard kill via taskkill /F then restart on the same database file).
- Final acceptance (2026-11-30T23:44Z, Node 24.16.0 local): gates re-run against the final code with saved logs and
  exit codes in `QW07_verification_evidence/final-acceptance/` (outside repo): test:api 327/327, test:web 140/140,
  test:ui 163/163, tsc app/server/test, lint, build, secretlint, git diff --check all exit 0. No source changed after the
  saved browser run. NOT executed locally: Node 22.12.0 engine-floor run (no local binary; CI pins 22.12.0).

## QUICKWIN-06 — Connected governance evidence via GitHub (2026-11-28, committed locally; 592/592 tests)

Branch `feature/quickwin-06-connected-governance-evidence` (worktree `PRASASTEK_AI_qw06_worktree`) from QUICKWIN-05 `61c3b87`.
- Read-only GitHub metadata connector for ONE approved repository (`sakhyaanalytics/PRASASTEK_AI`): repository,
  default branch, latest default-branch commit, latest default-branch Actions run, commit association, observation
  time, connector status. Adapter/executor adapted from EXT-01 `47cdbf5` (`gh api` GET argv, execFile, timeout,
  sanitized error classification); EXT-01 itself not merged.
- CI provenance correction: the first draft read the newest commit and the newest workflow run across ALL branches
  with no relationship check. Now the verified default branch is read first (validated by `isSafeBranchName`); commit
  (`commits?sha=<branch>`) and run (`actions/runs?branch=<branch>`) are read for that branch only, never unscoped. The
  run `head_sha`/`head_branch` is compared with the commit: `commitAssociation` = MATCH | DIFFERENT_COMMIT |
  NOT_VERIFIABLE | NO_RUN. No verified default branch => no commit/run read. UI shows default branch, association
  pill and a warning when the workflow result does not verify the displayed latest commit. Fixture scenarios:
  complete (match), different-commit, no-workflow-runs, provider-unavailable.
- Fixture adapter is the default. Live mode needs GITHUB_EVIDENCE_MODE=live + GITHUB_EVIDENCE_REPO=<approved> +
  GITHUB_EVIDENCE_LIVE_AUTHORIZED=true (ambient gh/token never sufficient) and is served to loopback clients only.
  Loopback restriction is exposure control, NOT enterprise authentication (no verified identity in this demo).
  GITHUB LIVE CONNECTIVITY: NOT EXECUTED (not authorized).
- API: GET /api/technical-evidence/github?systemId=… and /github/status. Demo association AI-002 → approved repo is a
  server-code constant (in memory). No risk/status/evidence/Pulse calculation change. A passing CI run is never
  presented as governance approval, security certification or compliance assurance.
- UI: Connected Technical Evidence panel in the Pulse system detail (inspect drill-down, refresh, empty/failure
  states); GitHub connector status in Monitoring Source health (no signals created from it).
- Tests: 301 api + 134 web + 157 ui = 592 pass (575 baseline + 17 provenance). typecheck (app/server/test), lint,
  build, secretlint: exit 0. Browser-verified (fixture mode, real server on 127.0.0.1:3106) desktop 1440 + tablet 820:
  62/62 checks; evidence in `QW06_verification_evidence/` (outside repo).

## QUICKWIN-05 — Governance monitoring and signals (2026-11-28, committed locally after gate re-run; 533/533 tests)

Branch `feature/quickwin-05-governance-monitoring` (worktree `PRASASTEK_AI_qw05_worktree`) from QUICKWIN-04 `d305f59`.
- Monitoring page: hardcoded KPIs ("Open signals", "Control finding", "Live incidents", "100% trace coverage") and static
  alert rows replaced by `src/GovernanceMonitoring.tsx` over GET /api/health + /api/state (Pulse fetch/refresh pattern).
- Derived signals (`src/monitoringSignals.mjs`, deterministic rules documented in the file): evidence recorded
  Expired → Needs Attention, Review → Review, blank/other → Unknown, Verified → none; RISK ledger events BLOCKED →
  Needs Attention, REVIEW_REQUIRED → Review, ELIGIBLE_FOR_APPROVAL → Information, unparseable → Unknown. Systems linked
  only when the ID is in the loaded registry. Evidence has no timestamps → "Not recorded".
- Journeys: signal → Evidence detail → "Back to Monitoring"/Escape; assessment event → Pulse system detail → "Back to
  Monitoring"; filters and focus restored (in-memory UI state; lost on full reload). Top-bar bell no longer shows a
  fabricated 2/3 count. Material-change alert row kept (backend-confirmed only).
- RagMonitoring.test.tsx: 3 assertions on the fabricated "02/03" KPI replaced by assertions on the recorded alert state.
- No server or /api contract change. Tests: 263 api + 130 web + 140 ui = 533 pass (11 + 15 new).
- Browser-verified (headless Chrome): desktop 1440 + tablet 820 (no horizontal overflow), journeys, refresh, API-down.
- Local integrated run needs `CORS_ORIGIN=http://localhost:<PORT>`: the server rejects same-origin POSTs otherwise
  (pre-existing; GETs unaffected).

## QUICKWIN-04 — Evidence inspection and traceability (2026-11-28, committed locally after gate re-run; 507/507 tests)

Branch `feature/quickwin-04-evidence-inspection` (worktree `PRASASTEK_AI_qw04_worktree`) from QUICKWIN-03 `a95d8a6`.
- Evidence Vault "Inspect" (was a toast) opens a read-only detail view (`src/EvidenceDetail.tsx`, reusing the Pulse
  detail panel/facts grid): evidence ID, artifact name, recorded type, AI system (name+ID when the ID is in the loaded
  registry; raw ID and "no registered AI system" otherwise, never linked), recorded status, related control, record
  source. Dates, artifact origin and file are shown as not recorded/not available; the status is explicitly not a
  claim of independent content verification. No preview, download or integrity data.
- Navigation: Pulse detail → Open in Evidence Vault → Inspect → "Back to <system> details"; Vault → Inspect →
  "Back to Evidence Vault" (or Escape) keeps the system scope, counts and focus on the originating Inspect button.
  Unknown/vanished evidence IDs show "Evidence record not found". Breadcrumb shows the evidence ID.
- No server or /api/state contract change; no risk, status or decision logic changed.
- Tests: 263 api + 119 web + 125 ui = 507 pass (12 new in tests/EvidenceInspection.test.tsx).

## QUICKWIN-03 — Unified governance UX (2026-11-28, committed locally after review; 495/495 tests)

Branch `feature/quickwin-03-unified-governance-ux` (worktree `PRASASTEK_AI_qw03_worktree`) from QUICKWIN-02 `d9c5119`.
- Overview: "Evidence coverage 81%" (illustrative) replaced by "Evidence verified", computed from evidence records
  (verified/total) with source label (synthetic demo API / browser fallback); portfolio ring and legend computed from
  recorded system statuses (was a hardcoded 1/1/1 illustrative mix); "Live governance activity" renamed "Recent";
  header action "Open Governance Pulse →". Uses existing pulseMetrics helpers; no governance rule changed.
- Navigation: Pulse system detail → "Open in Risk & Controls →" (system preselected) and "Open in Evidence Vault →"
  (vault scoped to the system, "Show all evidence"); both offer "← Back to <system> details" restoring the detail with
  focus. Breadcrumb shows the system on Pulse detail. Primary (sidebar) navigation clears contextual state.
- UI: removed redundant risk success toast (persistent role=status confirmation remains); table action "Review →"
  renamed "Assess risk →" (it runs an assessment) with per-row accessible names; internal links use → not ↗;
  wide tables get a scroll cue, edge shadows and a focusable labelled region only when overflowing (ScrollRegion).
- No server change. Existing App tests updated only for the renamed action and removed toast.

## QUICKWIN-02 — Risk assessment → Governance Pulse linkage (2026-11-28, approved for local commit)

Branch `feature/quickwin-02-risk-pulse-sync` (worktree `PRASASTEK_AI_qw02_worktree`) from QUICKWIN-01 `c3bf1bd`.
- Risk & Controls shows a persistent confirmation (system, decision, policy) with "View in Governance Pulse";
  cleared at the start of each run and on failure. Pulse re-fetches `/api/state`, shows the matching
  `RISK` ledger event, links events to systems only via the exact server format `<id> evaluated: <DECISION>`
  and only for IDs in the latest records, and offers "Back to Risk & Controls". Pulse filters persist across navigation.
- No server change. `/api/risk/evaluate` writes one in-memory audit event and never mutates systems/evidence.
- Gates: test:api 263/263, test:web 119/119, test:ui 102/102 (5 files), typecheck:test, typecheck:server,
  lint, build, scan:secrets, `git diff --check` all exit 0. Browser (Chrome headless, 1440x900 + 820x1180): 28/28 checks pass.

## QUICKWIN-01 — AI Governance Pulse Dashboard (2026-11-28, approved for local commit)

Branch `feature/quickwin-01-governance-pulse` (worktree `PRASASTEK_AI_qw01_worktree`), based on
`10e77e4`. Local commit only — no push, merge or PR.

### Implemented scope
- New read-only `AI Governance Pulse` page (`src/GovernancePulse.tsx`, nav id `pulse`, deep link `/#pulse`)
  over the existing `GET /api/health` and `GET /api/state` endpoints; no new API endpoints.
- Pure KPI selectors in `src/pulseMetrics.mjs` (+ `.d.mts`): risk/status distribution, evidence
  summary, attention list, filtering, health/data-source classification. Selectors never default a
  missing risk to a tier, never compute a percentage without a defensible denominator, and report
  `not-assessed` / `available:false` for control coverage, findings and evidence freshness because
  the current API has no such records.
- Data-source label is `DEMO DATA` only when the backend declares a synthetic mode; otherwise
  `SOURCE UNVERIFIED`. No local fallback inventory on this screen.
- Scoped CSS additions in `src/polish.css`; `src/App.tsx` adds the nav entry and hash deep link only.
- No changes to server code, domain logic, authorization/fail-closed behavior, or existing pages.

### Exact gate results (Node v24.16.0)
- `npm run test:api` exit 0 — 261/261 pass
- `npm run test:web` exit 0 — 116/116 pass (includes new `tests/pulseMetrics.test.mjs`)
- `npm run test:ui` exit 0 — 4 files, 92/92 pass (includes new `tests/GovernancePulse.test.tsx`)
- `npm run typecheck:test` exit 0; `npm run typecheck:server` exit 0
- `npm run lint` exit 0; `npm run build` exit 0; `npm run scan:secrets` exit 0
- `git diff --check` exit 0

## UI/UX Modernization — Enterprise design-system pass (2026-11-21, pending owner review)

Not a numbered P01-Txx milestone. Requested directly as a leadership-facing visual/accessibility
pass on top of the P01-T06 baseline (`4324e03`, `origin/master`). Branch: `feature/enterprise-ui-modernization`.
No merge, push, or milestone closure performed — scoped per the STOP CONDITION in the originating prompt.

### Implemented scope
- Rewrote `src/polish.css` as a token-based design system (typography scale, 8px spacing scale,
  color/status tokens, focus-ring tokens) — no new dependencies, same class names, same DOM structure
- Retyped the type scale to the enterprise target: main heading 32px, section headings 21px, KPI
  numbers 38px, KPI labels 15px, sidebar nav 15px, chart legends 14-15px, secondary metadata 13-14px
  (previous scale ran 9-11px for nearly all non-heading text, body base was 13px)
- Replaced the muted/status color palette with values verified against WCAG 2.2 AA contrast
  (>=4.5:1 for text at its actual rendered size); several previous grays measured 2.47-3.22:1
- Fixed a confirmed sidebar content-clipping defect: `.cc-side` was `height:100vh` with
  `overflow-y: visible` and no scroll; on realistic short viewports (measured: 824px of nav content
  in a 650px-tall viewport) the showcase CTA and version footer were pushed off-screen with no way
  to reach them. Fixed with `overflow-y:auto` on the sidebar.
- Fixed a mobile (<=770px) top-bar layout bug where the "SYNTHETIC DEMO DATA" pill wrapped to three
  lines and visually overlapped the breadcrumb and notification icon; top bar now wraps onto its own row
- Fixed a mobile banner text-wrap bug (`cc-banner`) where flex-wrap squeezed the heading into
  one word per line; now stacks as a column below 770px
- Fixed a pre-existing status-badge bug: the "Allow" policy-limit badge (Agent Actions) had no
  matching CSS rule (only `.status.allowed` existed, not `.status.allow`) and silently rendered
  as neutral gray instead of green; added the missing alias
- Added accessible names to icon-only controls that previously relied on a bare glyph or `title`
  (mobile menu toggle, monitoring-alerts bell, walkthrough-modal close button), `aria-current="page"`
  on the active sidebar item, and `role="dialog"`/`aria-modal` on the guided-walkthrough modal
- No changes to business logic, API contracts, authorization/fail-closed behavior, server code, or ADRs

### Root-cause note on the reported "clipped main heading"
Could not reproduce literal clipping of the page `<h1>` at 1440x900, 1366x768, 1280x800, 1024x768,
768px, or 390px viewports (verified visually and via DOM `getBoundingClientRect`/`scrollHeight`
measurement — the heading's box always matched its content height). The sidebar overflow defect
above is the closest confirmed, measurable clipping bug found in the current UI and has been fixed;
if the original report refers to something else, it was not reproducible in this audit.

### Exact test results (after the above changes)
- `npm run lint`: passed, 0 errors
- `npm run scan:secrets`: passed, 0 findings
- `npm run typecheck:server`: passed
- `npm run typecheck:test`: passed
- `npm test` (`test:api && test:web && test:ui`): **443 passing / 443**, 0 failing
  (test:api 261, test:web 102, test:ui/vitest 80 — matches the pre-change baseline count exactly)
- `npm run build` (`tsc --noEmit && vite build`): passed, `dist/index.html` + `dist/assets/*.css` + `dist/assets/*.js` emitted

### Verification method
Dev server (`npm run dev`) driven headlessly with Playwright/Chromium; screenshots captured at
1440x900, 1366x768, 1280x800, 1024x768, 768px and 390px for every nav destination, before and
after the CSS change, plus interactive passes (RAG query, agent proposal, keyboard focus order).

### Outstanding design limitations
- Dashboard panels (AI portfolio posture, RAG chat, Policy decision) still have more vertical
  whitespace than content at desktop widths in some states; reducing this further would mean
  changing panel content/data, which is out of scope (no fabricated metrics or new functionality)
- No visual regression tooling wired up (screenshots were ad hoc, not stored as a baseline)
- Real-browser validation was headless Chromium only, not cross-browser

### Git branch, commit scope, and checkpoint status
- Branch: `feature/enterprise-ui-modernization` (created from `origin/master` at `4324e03`, not from
  the in-flight `fix/p01-t06-ci-node24` CI branch, to avoid any conflict with that remediation)
- Commit scope: `src/polish.css`, `src/App.tsx` (accessibility attributes only), `BUILD_CHECKPOINT.md`
- Checkpoint status: **local engineering checkpoint only** — not merged, not pushed, no milestone closed,
  pending independent visual review and owner acceptance per the originating prompt's STOP CONDITION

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

## QUICKWIN-14 — Evidence submission & management (2026-12-01) — UNCOMMITTED, for review

Branch `feature/quickwin-14-evidence-management`, base `d4e0e0c` (QUICKWIN-13). Not committed, pushed or deployed.

- Real file upload for locally registered AI systems (JSON/base64 transport; 5 MiB decoded limit; request bounded before and while buffering → 413). Allowlist PDF/PNG/JPEG/TXT/CSV; server checks extension ↔ declared type ↔ content signature; HTML/SVG/scripts/executables refused; display filename sanitized and never used as a path.
- Artifact bytes, metadata and SUBMITTED event are written in ONE IMMEDIATE transaction in the registry SQLite database (`evidence_records`, `evidence_artifacts`, `evidence_events`; additive migration). SHA-256 computed server-side.
- Routes under `/api/registry/systems/{id}/evidence`: GET/POST list/submit, GET `/{evidenceId}` and `/history`, PATCH (Withdrawn/Superseded, optimistic revision), POST `/integrity-checks` (recorded), GET `/download` (attachment, nosniff, CSP sandbox, no-store; refused with 409 if bytes no longer match), GET `/api/registry/systems/evidence-status`.
- Optional association with one of the system's control mappings and/or a stored assessment of the same system (cross-system refused). Evidence never changes mappings, risk decisions, authorization, lifecycle or owner.
- Statuses are administrative only (Submitted/Superseded/Withdrawn). "File integrity matched" ≠ verified/approved/compliant/effective. No malware scanning or content validation.
- UI: Evidence management section on the registered-system detail; registry row and detail fact show real counts; controls table shows evidence per mapping; Monitoring "Submitted evidence" panel (not signals); legacy Evidence Vault relabelled "Verified (fixture status)".
- Tests: API 432, Web 184, UI 215 = 831 (baseline 791). Typecheck (app/server/test), lint, build, secret scan, `git diff --check` pass. Chrome: 72/72 at 1440/820 incl. hard restart. Evidence: `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW14_verification_evidence\`.

## QUICKWIN-15 — Governance review & decision documentation (2026-12-01) — UNCOMMITTED, for review

Branch `feature/quickwin-15-governance-review`, base `aeeaf11` (QUICKWIN-14). Not committed, pushed or deployed.

- Server-owned governance reviews for locally registered AI systems, stored in the registry SQLite database (`governance_reviews`, `governance_review_baselines`, `governance_review_findings`, `governance_review_events`; additive migration). Every mutation (review row + event, plus baseline or finding) is one IMMEDIATE transaction with read-back validation; optimistic revision; idempotent submission keys; at most one open review per system; retired systems read-only.
- Server-enforced state machine: Draft → Submitted → In Review ⇄ Changes Requested → Review Completed | Closed Without Endorsement (+ Refresh Context in Submitted/In Review/Changes Requested). Final reviews cannot be modified (also refused by SQLite triggers; baselines/events cannot be updated or deleted — defence in depth, not tamper-proofing).
- Non-authorizing outcomes only: Further Review Required, Changes Required, Review Completed — No Authorization Conferred, Not Endorsed. Approval-like actions/outcomes/fields → 400 `GOVERNANCE_REVIEW_FORMAL_APPROVAL_UNAVAILABLE`; forged actor fields refused. UI shows "Formal Approval — Unavailable". Risk decision, UNKNOWN authorization, mappings and evidence are never changed.
- Baseline on submission: system revision/owner/stage, latest stored assessment (decision, policy, authorization UNKNOWN), mapping ids+revisions+declared status, evidence ids+revisions+status+SHA-256+latest integrity result (no file content). Registry part read in the same transaction; assessment read from the separate history DB immediately before (not one atomic snapshot — a later assessment shows as a context change). Change detection by ids/revisions; completion/closure refused (409 `CONTEXT_REFRESH_REQUIRED`) until an explicit Refresh Context records a new baseline; original baseline retained.
- Findings: category, priority, description, follow-up, declared responsible party; status Open / Remediation declared (unverified) / Withdrawn, with reasons.
- Routes: GET/POST `/api/registry/systems/{id}/governance-reviews`, GET `/{reviewId}` and `/{reviewId}/history`, PATCH `/{reviewId}` (actions), POST `/{reviewId}/findings`, PATCH `/{reviewId}/findings/{findingId}`, GET `/api/registry/systems/governance-review-status`. Behind the existing loopback/JSON registry guard and origin check.
- UI: Governance review section + workspace on the registered-system detail; detail fact "Governance review"; Monitoring "Governance reviews" panel (factual counts, not signals or KPIs).
- Test-only fix: `tests/assessmentHistoryApi.test.mjs` moved to its own port range (it overlapped approvalApi/monitorApi and failed once from a port collision).
- Tests: API 452, Web 188, UI 222 = 862 (baseline 831). Typecheck (app/server/test), lint, build, secret scan, `git diff --check` pass. Chrome: 67/67 at 1440/820 incl. hard restart. Evidence: `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW15_verification_evidence\`.

## QUICKWIN-16 — Continuous governance monitoring & alerting (2026-12-01) — UNCOMMITTED, for review

Branch `feature/quickwin-16-governance-alerting`, base `9b2577a` (QUICKWIN-15). Not committed, pushed or deployed.

- Server-owned, versioned demo rule set `2026.12-qw16.1` (8 rules): GMR-RISK-001 Blocked assessment (Critical), GMR-RISK-002 Review required (Warning), GMR-CTRL-001 mapping assessment context outdated (Warning), GMR-EVID-001 recorded integrity MISMATCH/ARTIFACT_MISSING (High; recorded results reused, never re-hashed), GMR-REVW-001 open review context changed (Warning), GMR-REVW-002 review awaiting changes (Warning), GMR-COV-001/002 no assessment / no review (Informational, non-retired systems only). No user-defined rule code or expressions.
- Pure domain evaluation (`server/domain/governanceMonitoring.mjs`) reuses the QW13 mapping-context and QW15 review-context derivations. One alert per correlation key (system|rule|source) — UNIQUE in SQLite; recurrence re-activates the same record (occurrence + 1). Condition state (ACTIVE/CLEARED) is separate from acknowledgment; only a successful evaluation clears; unreadable sources mark alerts SOURCE_UNAVAILABLE and never clear them. Unchanged repeats write no history and keep revision/first-detected time.
- Registry SQLite (additive migration): `governance_monitoring_rules` (versioned definitions), `governance_monitoring_runs`, `governance_alerts`, `governance_alert_events`; FKs to systems/rule versions/runs; retention triggers. Evaluation snapshot + writes in one IMMEDIATE transaction; latest assessments read from the history DB before and re-read inside the transaction (retry, then PARTIAL with assessment rules unavailable) — not an atomic cross-file snapshot.
- Evaluation: Evaluate Now; bounded in-process timer chain (default 300 s, `GOVERNANCE_MONITORING_INTERVAL_SECONDS`, 0/off disables, 5–86400), startup catch-up, no overlap (service guard), unchanged scheduled runs coalesced (repeat count), clean stop on SIGINT/SIGTERM. Nothing is monitored while the API is stopped.
- Routes (loopback + JSON guard, origin check): GET `/api/governance/monitoring/rules`, POST `/api/governance/monitoring/evaluations`, GET `/api/governance/monitoring/evaluations/latest`, GET `/api/governance/alerts` (filters severity/status/systemId/ruleId/category, limit ≤ 200), GET `/api/governance/alerts/{id}` and `/history`, POST `/api/governance/alerts/{id}/acknowledgments` (note, expectedRevision, submissionKey; forged actor/state fields refused), GET `/api/registry/systems/{id}/governance-alerts`.
- UI: Governance alerts panel in Monitoring (summary, Evaluate Now with honest complete/partial/failed status, register + filters, details with rule/source/history, acknowledgment "Acknowledged locally — actor identity not verified", navigation to the source section); alert summary on the registered-system detail. Pulse KPIs and existing Monitoring panels unchanged.
- Fixes found during QW16: `send()` now returns true so `if(q)return q` query guards stop the handler — previously a query string on QW15 review writes (and the new routes) caused a double write and crashed the API process; refused monitoring requests are drained/closed.
- Test-only: Vitest `testTimeout` 15 s (App-level journeys 1.3–3 s alone exceeded 5 s under full-suite load); one QW15 UI test 20 s → 45 s; registry table-inventory assertion extended with the 4 new tables. No assertion weakened.
- Tests: API 478, Web 193, UI 228 = 899 (baseline 862). Typecheck (app/server/test), lint, build, secret scan, `git diff --check` pass. Chrome: 70/70 at 1440/820 incl. hard restart. Evidence: `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW16_verification_evidence\`.

## QUICKWIN-17 — Model & data drift monitoring (2026-12-02) — UNCOMMITTED, for review

Branch `feature/quickwin-17-model-drift`, base `04798c2` (QUICKWIN-16). Not committed, pushed or deployed.

- Pure statistics domain (`server/domain/driftStatistics.mjs`): strict bounded CSV reader (no formula evaluation; `= + - @` category values and non-decimal numbers refused), baseline profiles (count, valid/missing, min/max/mean/median/sd, nearest-rank quantile bins with explicit below/above-range bins; category frequencies, cardinality ≤ 20), PSI (`PSI-QUANTILE-BINS-v1`, ln, zero proportion → 0.0001 in both factors), Jensen–Shannon divergence (`JSD-LOG2-v1`, unseen categories kept with reference 0), missing-rate shift (`MISSING-RATE-ABS-DIFF-v1`). Outcomes NO_DRIFT_DETECTED / DRIFT_THRESHOLD_EXCEEDED / INSUFFICIENT_DATA / INVALID_INPUT / EVALUATION_FAILED; a window overall status is never "healthy". Performance drift: "Not evaluated: ground-truth outcomes unavailable".
- Registry SQLite (additive): `drift_monitoring_configurations`, `drift_monitoring_configuration_revisions`, `drift_feature_definitions`, `drift_reference_baselines`, `drift_baseline_distributions`, `drift_monitoring_windows`, `drift_feature_results`, `drift_monitoring_submissions`; FKs throughout, retention triggers, CHECKs that a stored score agrees with its outcome. Aggregates + SHA-256 only — no data rows stored; unconfigured columns ignored. Revision-controlled configurations (optimistic concurrency); model version / column / bin changes deactivate (never delete) the baseline; idempotent submission keys; duplicate-window detection.
- QW16 integration: rules GMR-DRFT-001..004 (numeric, categorical, prediction, missing-value; ruleset `2026.12-qw17.1`; the eight QW16 rule definitions are byte-identical, pinned by SHA-256 in a test). Drift conditions come from the latest VALID stored result per configured feature/metric inside the existing evaluation transaction — insufficient/invalid/failed windows never clear; scheduler never re-reads datasets. A stored window triggers one existing monitoring evaluation (trigger MANUAL). Existing QW16 databases: `governance_alerts` rebuilt once (CHECK lists extended) with every row, seq and history event preserved (verified on a copy of a real QW16 browser DB).
- Routes (registry loopback/JSON guard, origin check; dataset uploads bounded at 2 MB before/while reading → 413): GET `/api/registry/systems/{id}/drift-monitoring`, GET/POST `…/configurations`, GET/PATCH `…/configurations/{cid}`, GET/POST `…/baselines`, GET `…/baselines/{bid}`, GET/POST `…/windows`, GET `…/evaluations`, GET `…/evaluations/{eid}`. Forged scores/outcomes, actors and approvals refused with distinct codes; cross-system references 404/409.
- UI: "Model & Data Drift Monitoring" section on the registered-system detail (summary, configuration form with explicit column types, baseline upload with preview and server statistics, window submission, dashboard, contributing columns, drilldown chart + table view, history); drift alerts in the existing alert register (category filter, open the drift evaluation). Fix found by Chrome at 820 px: wide-table sr-only captions escaped scroll regions (same containment as `.ev-section`).
- Tests updated (not weakened): rule catalog 8→12 with the QW16 digest pinned; registry table inventory +8 drift tables; drift rule count in the QW16 API test.
- Tests: API 506, Web 199, UI 234 = 939 (baseline 899). Typecheck (app/server/test), lint, build, secret scan, `git diff --check` pass. Chrome: 55/55 at 1440/820 incl. hard restart and QW16-DB migration. Evidence: `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW17_verification_evidence\`.

## QUICKWIN-18 — Model performance & subgroup fairness monitoring (2026-12-05) — UNCOMMITTED, for review

Branch `feature/quickwin-18-fairness-performance`, base `4c713bc` (QUICKWIN-17). Not committed, pushed or deployed.

- Pure statistics domain (`server/domain/performanceFairnessStatistics.mjs`): binary classification (explicit positive/negative label strings; TP/TN/FP/FN; accuracy, precision, recall/TPR, specificity/TNR, FPR, F1, balanced accuracy, selection rate — `BINARY-CONFUSION-v1`), regression (MAE, MSE, RMSE with Neumaier sums, units — `REGRESSION-ERROR-v1`), per-group confusion matrices and rates with configurable minimum support (`GROUP-RATE-v1`), DP / EO / FPR differences (`GROUP-DISPARITY-ABS-v1`), DP ratio (`GROUP-RATIO-v1`, optional band), equalized-odds diagnostic (`EQUALIZED-ODDS-MAX-ABS-v1`, not thresholded), reference comparisons (`REFERENCE-COMPARISON-v1`: absolute decrease for classification; relative increase and/or absolute bound for regression). Zero denominators → NOT_EVALUABLE with a reason; insufficient support → INSUFFICIENT_DATA; values rounded to 12 dp before storing/comparing; thresholds exceeded only when strictly greater. Missing labels/predictions excluded and counted, never imputed; out-of-domain values reject the dataset; optional record-id column rejects duplicates.
- Registry SQLite (additive): `performance_monitoring_configurations`, `performance_configuration_revisions`, `performance_group_definitions`, `performance_references`, `performance_evaluation_windows`, `performance_metric_results`, `performance_group_results`, `performance_findings`, `performance_monitoring_submissions`; FKs, retention triggers, CHECKs that a finding's outcome agrees with its value/threshold and group matrices sum. Revisioned configs; schema changes (model version, columns, labels, unit, groups) deactivate — never delete — the reference; thresholds are recorded with every evaluation.
- Alerts: rules GMR-PERF-001/002 and GMR-FAIR-001/002/003 (categories MODEL_PERFORMANCE / MODEL_FAIRNESS, source PERFORMANCE_EVALUATION, ruleset `2026.12-qw18.1`; the 12 QW16/17 rules byte-identical, pinned by SHA-256). Latest VALID finding per (configuration, check) — since the spec comparison, also when a later revision removed the check or changed the schema (only a newer valid evaluation supersedes it); insufficient / not-evaluable evaluations never clear. Alerts table rebuilt once (CHECK lists) with rows/seq/indexes/triggers/history preserved — verified on a real QW17-created database copy; rebuild now restores the PRIOR foreign_keys setting.
- QW17 hardening: a missing `readDriftState` provider (and missing/failed performance provider) is reported unavailable instead of "available with no results", in the alert ops, the monitoring service and the domain — it can no longer clear drift alerts. Regression tests added.
- Routes (registry loopback/JSON guard, origin check, 2 MB bounded uploads → 413): GET `/api/registry/systems/{id}/performance-monitoring`, GET/POST `…/configurations`, GET/PATCH `…/configurations/{cid}`, GET/POST `…/references`, GET `…/references/{rid}`, GET/POST `…/windows`, GET `…/evaluations`, GET `…/evaluations/{eid}`.
- UI: "Model Performance & Fairness" section on the registered-system detail (config form, reference + window upload with label/group coverage preview, confusion matrix, metric cards, reference comparison, group table, grouped rate chart + table view, disparity table, keyboard drilldown, limitations, history); alert register categories, explanatory notes and navigation to the evaluation.
- Tests updated (not weakened): rule catalog 12→17 with a second SHA-256 pin; registry table inventory +9 tables; rule count in the QW16 API test.
- Tests: API 546, Web 207, UI 240 = 993 (baseline 939). Typecheck (app/server/test), lint, build, secret scan, `git diff --check` pass. Chrome: 40/40 at 1440/820 incl. hard restart. Evidence: `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW18_verification_evidence\`.
- Re-verification (2026-12-05): fail-closed guard added — `performanceStateForMonitoring` reports UNAVAILABLE when stored configurations exceed the bounded read (a truncated read could otherwise clear alerts as "no longer configured"); +1 regression test, proven to fail without the guard. Fresh run: API 547, Web 207, UI 240 = 994; all gates exit 0; Chrome 40/40; real QW17→QW18 migration pass. Evidence: `QW18_verification_evidence\reverification\`.
- Specification comparison (2026-12-05, against `QW18_Implementation_Specification.txt`, §1–§23). Verified gaps corrected, each with a regression test that fails on the earlier code:
  1. Clearance correctness: a configuration revision that removed a check, or changed the schema (model version / fields / labels / groups), cleared the active alerts of the earlier breach at the next scheduled run, without any newer evaluation. `performanceStateForMonitoring` now keeps the latest valid finding and only reports `checkCurrentlyConfigured` / `recordedUnderCurrentSchema` in the alert context; a finding of an unread configuration is UNAVAILABLE.
  2. Regression revisions: every PATCH of a regression configuration was refused ("A prediction-score column applies to binary classification only") because the stored definition carries `score: null`. An explicit null is now "no score column"; a real score column is still refused. Found by real Chrome.
  3. Provider hardening: a monitoring provider returning anything other than `{ results: [objects] }` is unavailable (`providerState`); before, `{}` or `{ available: true }` counted as "available, no findings".
  4. QW17 hardening (§13): `driftStateForMonitoring` fails closed on a truncated configuration read and on a result of an unread configuration (the original QW17 code COMPLETED the run and cleared drift alerts). Drift calculations, history and the QW17 "feature no longer configured" semantics are unchanged.
  5. Migration: the alert-table rebuild now also verifies, inside its transaction, that no named index/trigger is lost and the AUTOINCREMENT counter does not move backwards (the earlier rebuild reset a counter above MAX(seq) to MAX(seq) and silently dropped unknown triggers); any difference rolls back.
  6. Test isolation: `performanceMonitoringApi` used ports 47000–47999, overlapping `assessmentHistoryApi` (47000–48499) → a parallel-run collision failed `storage unavailable (refused path)` (200 ≠ 503). Moved to 50100–51099.
  7. UX language (§16): fairness results without a breach read "No configured disparity threshold exceeded".
  Fresh run: API 550, Web 207, UI 241 = 998; typecheck app/server/test, lint, build, secret scan, `git diff --check` exit 0; Chrome 42/42 at 1440/820 incl. hard restart; real QW17→QW18 migration pass. Evidence: `QW18_verification_evidence\spec-comparison\`.

## QUICKWIN-19 — Enterprise LLM & RAG governance of recorded interactions (2026-12-05) — UNCOMMITTED, for review

Branch `feature/quickwin-19-llm-rag-governance`, base `b48a76e` (QUICKWIN-18). Not committed, pushed or deployed. Recorded interactions only: no live model, vector database or external connector.

- Pure evaluation domain (`server/domain/llmRagEvaluation.mjs`, versioned): normalization `text-normalization-v1` (NFKC, lower case, non-letter/number runs → space; articles kept); normalized exact match; token-multiset precision / recall / F1 (empty response → precision NOT_EVALUATED, F1 0); literal assertion coverage on token boundaries; forbidden-marker detection (case-insensitive literal; markers masked in details); declared refusal (≥ 2-word declared markers only — "cannot" alone never counts); Precision@K / Recall@K from human relevance labels (duplicates removed at best rank, K fixed denominator, missing annotations → NOT_EVALUATED, PARTIAL judgments with unjudged top-K → precision NOT_EVALUATED); citation validity against the knowledge snapshot and required-citation coverage. Semantic grounding is always NOT_EVALUATED. Coverage below the suite minimum → INSUFFICIENT_DATA with every finding NOT_EVALUATED; missing test cases are NOT_EVALUATED, never passing. Reference / current comparison only for the same suite revision.
- Registry SQLite (additive, 18 `llm_rag_*` tables): configurations + revisions, prompt templates + revisions (content, variables, SHA-256, model association, `approval_state = NOT_APPROVED`), knowledge sources (`NOT_VERIFIED`), documents + revisions, chunks (server ids / digests; chunk keys unique per configuration), immutable snapshots, suites + revisions, test cases (rubric SHA-256, test-case revision bumps only when the rubric changes), evaluations, recorded executions, metric results, findings, submission keys. FKs, retention triggers and CHECKs (finding outcome ⇔ value/threshold/direction; semantic grounding can never be stored as evaluated; insufficient ⇔ INSUFFICIENT_DATA; references must be complete).
- Alerts on the existing engine: GMR-LLM-001..003, GMR-RAG-001..003 (categories LLM_EVALUATION / RAG_EVALUATION, source LLM_RAG_EVALUATION, correlation EVALUATION_CHECK, ruleset `2026.12-qw19.1`; the 17 QW16–18 rules byte-identical, third SHA-256 pin). Provider `llmRagStateForMonitoring` returns the latest VALID finding per (configuration, `suite:testCase:rRevision:check`) of CURRENT evaluations; fails closed on a truncated configuration read; missing / throwing / malformed provider → SOURCE_UNAVAILABLE. A suite revision that changes or removes a test case records SOURCE_CHANGED ("suspended", `checkCurrentlyConfigured: false`) and never clears. The QW17/18 CHECK-list rebuild migrates QW18 databases (verified on a real QW18-created copy, incl. injected-failure rollback).
- Routes (registry loopback/JSON guard, origin check, 3 MB bounded writes → 413): GET `/api/registry/systems/{id}/llm-rag-governance`, `…/configurations` GET/POST, `…/configurations/{id}` GET/PATCH, `…/prompts` POST, `…/prompts/{id}` GET/PATCH, `…/knowledge-sources` POST, `…/documents` POST, `…/documents/{id}` GET/PATCH, `…/snapshots` POST, `…/snapshots/{id}` GET, `…/suites` POST, `…/suites/{id}` GET/PATCH, `…/evaluations` GET/POST, `…/evaluations/{id}` GET (comparison + lineage), `…/monitoring-status` GET. Forged scores / outcomes / ids / digests, semantic metrics, actors, approvals and URL / path fetch fields are refused.
- UI: "LLM & RAG Governance" on the registered-system detail (facts, configuration form, prompt governance with text diff, knowledge sources / documents (JSON + CSV) / snapshots, suite workspace with JSON preview, recorded-execution upload with key matching, dashboard with counts and metric means with n, reference comparison, per-test results, keyboard drilldown with inert recorded text and retrieval / citation provenance, history); LLM / RAG alerts in the existing register with provenance facts and navigation. Visual review fix: stacked labels and full-width cards.
- Tests updated (extended, not weakened): rule catalog 17→23 with a third pin; registry table inventory +18; rule count / ruleset version in the QW16 and QW18 API tests.
- Tests: API 578, Web 214, UI 246 = 1038 (baseline 998; +40). Typecheck (app/server/test), lint, build, secret scan, `git diff --check` pass. Chrome: 48/48 at 1440/820 incl. hard restart. Baseline note: one QW18 API test showed a pre-existing intermittent restart timeout under parallel load (passed 3/3 alone, and in every later full run). Evidence: `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW19_verification_evidence\`.

## QUICKWIN-20 — Enterprise agentic runtime governance of recorded traces (2026-12-06) — UNCOMMITTED, for review

Branch `feature/quickwin-20-agentic-runtime-governance`, base `4aa8345` (QUICKWIN-19). Not committed, pushed or deployed. Retrospective evaluation of RECORDED agent traces only: no live enforcement, tool interception, orchestration or model call. `WOULD_BLOCK` is a policy-evaluation outcome only. Approval claims are never verified.

- **Pure domain** (`server/domain/agentRuntimeEvaluation.mjs`, `agent-runtime-eval-v1`):
  - Trace reconstruction by sequence, with trace states COMPLETE_RECORDED / FAILED_RECORDED / INCOMPLETE / INVALID / NOT_EVALUATED. Missing events are never inferred.
  - Tool policy: allowlist, denylist (deny overrides), agent scope.
  - Delegation: permission, scope and tool escalation, depth, cycles, cross-system.
  - High-impact approval evidence: never verified; at best REPORTED_UNVERIFIED.
  - Execution limits: tool calls, steps, depth, duration, reported tokens and cost. Missing usage is INSUFFICIENT_EVIDENCE.
  - Configured forbidden markers, masked in details.
- **Contract** (`agentRuntimeContract.mjs`): refuses forged results, outcomes, approvals, verification, actors, fetch / URL fields, executable code fields and credential-shaped values.
- **SQLite** (additive, 16 `agent_rt_*` tables):
  - Agents, tools and policies, each with revisions and a catalog revision.
  - Runs pin the catalog revision; evaluation is AS OF the pinned revisions.
  - Evaluating a run seals it: appending returns 409 `AGENT_RT_RUN_SEALED`; re-evaluating replays.
  - Immutability triggers.
  - Migration verified on a byte-copy of a real QW19 database, including injected-failure rollback.
- **Alerts on the existing QW16 engine:** GMR-AGT-001..006 (category AGENT_RUNTIME, correlation RUNTIME_FINDING, ruleset `2026.12-qw20.1`; the first 23 rules are unchanged).
  - Recorded incidents never clear.
  - GMR-AGT-004 limit conditions clear only on the latest compatible evaluable finding. A limit no longer configured is suspended.
  - A missing, throwing or malformed provider gives SOURCE_UNAVAILABLE. The provider fails closed above 5000 findings.
- **Routes:** `/api/registry/systems/{id}/agent-runtime[/agents|tools|policies|runs|evaluations|events|monitoring-status[/{id}[/events|evaluate]]]`. They use the registry loopback / JSON / origin guards and bounded bodies (413).
- **UI:** the "Agentic Runtime Governance" section on the registered-system detail page. It covers:
  - tool catalog, agents with revisions, and a JSON policy editor
  - trace upload (JSON / JSONL) with a browser preview
  - trace explorer with timeline and WOULD_BLOCK chips
  - keyboard investigation Finding → Rule → Agent → Run → Event → Evidence, with inert excerpts
  - AGT alerts in the existing register, with navigation to the exact event
- **Changes to existing tests (extended, not weakened):** rule catalog 23→29; the QW19 contract loop is bounded to `slice(17, 23)`; table inventory +16; rule counts / ruleset in the QW16, QW18 and QW19 API tests.
- **Tests:** API 603, Web 220, UI 251 = 1074 (baseline 1038; +36). Typecheck (app/server/test), lint, build, secret scan and `git diff --check` pass.
- **Chrome:** 45/45 at 1440/820, including the hard restart.
- **Flake note:** one pre-existing `controlMappingApi` test hit a random-port collision once (409); it passed 3/3 alone and in the full re-run.
- **Evidence:** `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW20_verification_evidence\`.

## QUICKWIN-21 — AI lineage & AI-BOM of recorded components (2026-12-06) — UNCOMMITTED, for review

Branch `feature/quickwin-21-ai-lineage-bom`, base `c095005` (QUICKWIN-20). Not committed, pushed or deployed. A traceability view of identifiers stored by PRASASTEK AI plus user declarations. It does no infrastructure discovery, runtime attestation or supplier verification, and it does not validate against an external SBOM / AI-BOM standard.

- **Pure domain** (`server/domain/aiLineage.mjs`):
  - Read-only inventory built from the QW10–QW20 records. Missing records become explicit UNRESOLVED_REFERENCE placeholders.
  - Typed relationships and declaration checks: duplicates, invalid types or endpoints, self-references and cycles are refused.
  - Upstream / downstream traversal that is deterministic, reports cycles without following them, and applies depth / node / edge limits. Hitting a limit or an unavailable source gives INCOMPLETE.
  - Impact analysis that states only recorded potential dependencies.
  - AI-BOM content in sections A–F, with canonical JSON, a SHA-256 digest, CSV export and compare. Incompatible versions are refused, and an unavailable source is never reported as removed.
- **Contract** (`aiLineageContract.mjs`): refuses forged provenance, reference states, digests, verification and actor fields. User declarations are never upgraded to internal-record provenance.
- **SQLite** (additive, 9 `ai_lineage_*` tables):
  - Registered components and declared relationships, each with revisions.
  - Immutable snapshots with component / relationship / source rows, plus submission keys.
  - Immutability triggers. Cross-system attachment is refused.
  - The `governance_alerts` CHECK lists are extended with AI_LINEAGE / AI_LINEAGE_RECORD.
  - Migration verified on a byte-copy of a real QW20 database (10/10, re-run on the final code). An injected failure rolls back completely.
- **Alerts on the existing QW16 engine:** GMR-LIN-001..003 (category AI_LINEAGE, ruleset `2026.12-qw21.1`). The first 29 rules are pinned by SHA-256 to c095005.
  - GMR-LIN-001: mandatory reference unresolved.
  - GMR-LIN-002: mandatory relationship without evidence. Acknowledging or making it optional does not clear it; only same-system SUBMITTED evidence does.
  - GMR-LIN-003 (INFO): latest COMPLETE snapshot not aligned with the inventory. A tampered or incompatible snapshot never clears it.
- **Routes:** `/api/registry/systems/{id}/ai-lineage[/components|relationships|lineage|impact|snapshots|compare|monitoring-status[/{id}[/export]]]`. They use the registry loopback / JSON / origin guards.
- **UI:** the "AI Lineage & AI-BOM" section on the registered-system detail page. It covers:
  - discovery sources, traceability metrics and a component explorer
  - registration and declaration forms
  - lineage viewer (diagram + table) and impact analysis
  - snapshots: generate, compare and export JSON / CSV
  - GMR-LIN alerts in the existing register, with focus navigation
- **Changes to existing tests (extended, not weakened):** rule catalog 29→32; QW20 rule loop bounded to `slice(23, 29)` plus a SHA-256 pin; ruleset id; table inventory +9; lineage tables excluded from QW20 migration sequence / object comparisons.
- **Tests (run 5):** API 639, Web 229, UI 256 = 1124 (baseline 1074; +50). Typecheck (app/server/test), lint, build, secret scan and `git diff --check` pass. AiLineageBom + AgentRuntimeGovernance UI files passed 3/3 repeated runs.
- **Chrome:** 62/62 at 1440/820, including the hard restart, exports, traversal and the alert lifecycle.
- **Flake note:** pre-existing random-port test harness.
  - Run 4: `controlMappingApi` 409 collision.
  - Run 5: `governanceAlertApi` hung on port 49666, which is owned by Windows `svchost`. It was killed after diagnosis; the standalone rerun passed 639/639.
  - Recommended follow-up: move test ports out of the Windows dynamic range and add a fetch timeout.
- **Evidence:** `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW21_verification_evidence\` (`RESULTS_SUMMARY.md`).

## QUICKWIN-22 — Third-party AI risk & supplier dependency assurance (2026-12-07) — UNCOMMITTED, for review

Branch `feature/quickwin-22-third-party-ai-risk`, base `921b92e` (QUICKWIN-21). Nothing committed, pushed, merged or deployed. All records are user declarations of supplier relationships. There is no supplier verification, vendor connector, infrastructure discovery, contract/legal interpretation, certification or residency check, supplier approval, or runtime dependency confirmation.

- **Contract** (`server/contracts/thirdPartyRiskContract.mjs`):
  - Enumerations for suppliers, offerings, subprocessors, dependencies, assessments and queries.
  - Versioned illustrative questionnaire `tpr-dd-2026.12-v1`: 10 domains, 20 questions, 8 of them expecting evidence for an affirmative answer.
  - 13-control contractual catalog.
  - Refuses forged verification, approval, score, actor and result fields.
  - Screens URLs, file paths and credentials out of free text.
- **Pure domain** (`server/domain/thirdPartyRisk.mjs`, no SDK imports):
  - Evidence-state precedence, answer and control states, and exposure indicators per dimension. There is no composite score; unknown or missing gives NOT_DETERMINED.
  - Reassessment currency, including CONTEXT_CHANGED after a material dependency revision.
  - Subprocessor cycle detection.
  - Concentration with stated numerators and denominators. Provider groups are aggregated only when declared.
  - Bounded, depth-limited impact traversal, direct and via declared subprocessors.
  - CSV formula neutralisation.
- **SQLite** (additive): 13 `tpr_*` tables — suppliers, offerings, subprocessors and dependencies (each with revisions), questionnaire versions, immutable assessment revisions, evidence links and submission keys.
  - The `governance_alerts` CHECK lists gain THIRD_PARTY_RISK / THIRD_PARTY_RECORD through the existing rows-preserved rebuild.
  - Linked QW14 evidence must be same-system and SUBMITTED. A QW21 link must be an ACTIVE user-registered external component of the same system, referenced by id.
  - Migration verified on a byte copy of a real QW21 browser database: 75 of 76 tables byte-identical, 13 tables added, rule rows only appended, integrity ok. An injected failure rolled back completely and the next open succeeded. The original's SHA-256 was unchanged.
- **Alerts on the QW16 engine:** GMR-TPR-001..005, ruleset `2026.12-qw22.1`. The 32 earlier rule definitions are pinned by SHA-256 to `921b92e`.
  - GMR-TPR-001: mandatory dependency without an assessment.
  - GMR-TPR-002: required evidence missing or unavailable.
  - GMR-TPR-003: reassessment due.
  - GMR-TPR-004: contractual gap on a material dependency.
  - GMR-TPR-005 (INFO): recorded concentration at or above 3 systems.
  - A revision that omits information, or a retired or optional dependency, keeps the finding active (suspended). Acknowledging a finding does not clear it.
- **Routes:**
  - `/api/registry/systems/third-party-(suppliers[/{id}[/offerings|subprocessors|impact[/{id}]]]|concentration|questionnaire|export)`
  - `/api/registry/systems/{id}/third-party-risk[/dependencies|assessments[/{id}[/revisions[/{n}]]]|monitoring-status|export|lineage-candidates]`
  - Both use the existing loopback / JSON / origin / size guards.
  - Exports are JSON / CSV attachments with `X-Third-Party-Export-Sha256` over the exact bytes (BOM included), plus nosniff and no-store.
- **UI:** a "Third-Party AI Risk Management" section on the registered-system detail page:
  - A: overview and exports
  - B: supplier directory, offerings, subprocessors and linked systems
  - C: dependency workspace with the QW21 link
  - D: due diligence with revision history
  - E: contractual controls
  - F: exposure, concentration and impact
  - G: findings
  - GMR-TPR alerts also appear in the existing Governance Alerting register, with source focus.
- **Changes to existing tests (extended, not weakened):**
  - Rule catalog 32→37, with a new SHA-256 pin over the 32 earlier definitions.
  - Ruleset id updated.
  - Table inventory +13.
  - `tpr_*` excluded from the older-version migration sequence and object comparisons.
- **Tests:** API 672, Web 237, UI 261, total 1170 (QW21 baseline 1124; +46). Typecheck (app, server, test), lint, build, secret scan and `git diff --check` pass.
- **Flake note:** in the first full run, one existing `systemChangeApi` test got a 409 on a fresh database. Its `start()` does not verify that the server answering `/health` is its own child. A reproduction (two servers on one port: the second exits with `EADDRINUSE`, then a registration returns 409 from the first server's database) shows that a port collision is sufficient to cause this; that run's stderr was not captured, so the exact cause is not proven. 3 standalone and 2 full re-runs passed. No test was changed; the harness fix is an open item.
- **Chrome:** 53/53 checks at 1440 and 820 (run 3), covering spec steps 1–43 including the hard restart. Run 3 was served from a bundle built after the last production-source change, and no production source changed afterwards. Runs 1 (43/51, runner bugs) and 2 (51/53, machine sleep plus a volatile timestamp) are kept with their causes.
- **Evidence:** `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW22_verification_evidence\` (`RESULTS_SUMMARY.md`).

## QUICKWIN-23 — Regulatory crosswalks, standards mapping & requirements traceability (2026-12-07) — UNCOMMITTED, for review

Branch `feature/quickwin-23-regulatory-crosswalks`, base `424e6e1` (QUICKWIN-22). Nothing committed, pushed, merged or deployed.

Records are internal references, recorded human applicability determinations and recorded control crosswalks. There is:
- no legal advice or legal applicability determination;
- no compliance certification;
- no high-risk classification;
- no source fetching or authenticity attestation;
- no legal change monitoring.

- **Contract** (`server/contracts/regulatoryCrosswalkContract.mjs`):
  - Strict schemas with server-generated IDs.
  - Refuses forged compliance, verification, actor, result and fetch fields.
  - Screens credentials and URLs out of free text.
  - Refuses `http:`, IP and `localhost` source addresses. A source address is stored as metadata only and is never dereferenced.
- **Pure domain** (`server/domain/regulatoryCrosswalk.mjs`, no SDK imports):
  - Admissibility and status precedence.
  - Coverage as counts with explicit denominators. There is no percentage or score, and a denominator of 0 is NOT_DETERMINED.
  - Edition comparison of recorded fields, with no migration and legal interpretation `NOT_PERFORMED`.
  - GMR-REG conditions.
  - CSV formula neutralisation.
- **SQLite** (additive, in one transaction, rolled back on failure):
  - 12 `rcw_*` tables: catalog versions, documents, editions, requirements with immutable revisions, applicability with revisions, crosswalks with revisions, evidence and record links, and submission keys.
  - Triggers refuse updates and deletes of revisions and links, and enforce same-system evidence.
  - The `governance_alerts` CHECK lists gain REGULATORY_TRACEABILITY / REGULATORY_CROSSWALK_RECORD through the existing rebuild that preserves rows.
  - A byte copy of a real QW22 Chrome database (taken with `VACUUM INTO`) was verified:
    - 89 → 101 tables, and only `governance_monitoring_rules` gained rows (37 → 41, prefix preserved);
    - integrity ok;
    - an injected failure left every table unchanged, and the next open migrated the copy.
- **Seeded catalog** (7 documents):
  - **NIST AI RMF 1.0:** 9 subcategory references, internal paraphrases checked on 2026-12-07.
  - **NIST AI 600-1** and the **Canada Directive on Automated Decision-Making:** public sources checked.
  - **ISO/IEC 42001 and 23894:** SOURCE_NOT_ACCESSIBLE; placeholders only, with no normative text.
  - **EU AI Act:** SOURCE_NOT_ACCESSIBLE; edition "Consolidation not verified", with no application dates recorded.
  - **Bill C-27 / AIDA:** a historical proposal that was not enacted, and can never be recorded as applicable.
  - Users can register further documents, editions and requirements, labelled as user declared and unverified.
- **Applicability:**
  - The default is NOT_ASSESSED.
  - An affirmative disposition needs a context, an operator role, a declared reviewer and a rationale.
  - REQUIRES_LEGAL_REVIEW is supported.
  - Wording follows legal force: voluntary adoption is never shown as a legal obligation.
- **Crosswalks:**
  - Many-to-many links to QW13 controls.
  - Relationships are SUPPORTING_CONTROL / PARTIAL_SUPPORT / … .
  - Links go to same-system SUBMITTED QW14 evidence and to existing QW15–QW22 records, read-only.
  - Revisions are immutable.
  - `evidenceAdequacy` is NOT_EVALUATED and `complianceDetermination` is NOT_PERFORMED.
- **Alerts:**
  - GMR-REG-001 to GMR-REG-004 are appended. The ruleset is `2026.12-qw23.1`, and the 37 earlier definitions are pinned by SHA-256 to `424e6e1`.
  - Acknowledging an alert does not clear it. An alert clears only through a new evaluation.
  - An unreadable source skips the GMR-REG rules and keeps their alerts.
- **Routes:**
  - `/api/registry/systems/regulatory-catalog[/documents|editions|requirements|compare…]`
  - `/api/registry/systems/{id}/regulatory-crosswalks[/applicability|crosswalks|compare|export[/{id}]]`
  - Both use the existing loopback, JSON, origin and size guards.
  - Exports are JSON or CSV attachments, with `X-Regulatory-Crosswalk-Export-Sha256` over the exact bytes, plus nosniff, no-store and a sandbox CSP.
- **UI:** a "Regulatory Crosswalks" section on the registered-system detail page, with sections A–H:
  - A: overview
  - B: catalog
  - C: applicability
  - D: crosswalks
  - E: traceability
  - F: coverage
  - G: change and monitoring
  - H: export and limitations

  GMR-REG alerts appear in Governance Alerting, with focus on the source record.
- **Changes to existing tests (extended, not weakened):**
  - Rule catalog 37 → 41, with a new SHA-256 pin.
  - Ruleset id updated in five API tests.
  - The store downgrade helpers drop and exclude `rcw_*` and assert its inventory.
  - Table inventory +12.
  - A regex in `governanceAlertContract.test.mjs` had been corrupted during editing (a literal backspace character) and was corrected to `\b(compliant|certified|legally required)\b`.
- **Tests:**
  - API 693, Web 244, UI 265, total 1202 (QW22 baseline 1170; +32).
  - Typecheck (app, server, test), lint, build, secret scan and `git diff --check` pass.
  - Spec test cases 1–70 are tagged in the test titles.
- **Flake note:** in development, the full UI suite failed in 3 of 6 runs:
  - the existing QW21 `AiLineageBom` alert-filter test hit a race;
  - a QW23 UI test hit a race, and that test was fixed;
  - the existing QW19 `LlmRagGovernance` `beforeAll` got ECONNREFUSED in its start window, which skipped 5 tests.

  The final full run passed 265/265. No existing test was changed. The harness hardening is an open item.
- **Chrome:** 53/53 checks at 1440 and 820 (run 4), covering spec steps 1–45 including the hard restart.
  - Runs 1–3 (49/54, 48/54 and 52/53) failed on runner bugs and timing only. They are kept with their causes.
  - No production source changed after the bundle used for run 1 was built.
- **Disclosure:** opening the QW22 Chrome database read-only, to copy it for the migration check, rebuilt its `-shm` WAL-index file in the QW22 worktree's git-ignored `.local-data`. The `.sqlite` and `-wal` bytes are unchanged, and QW22's `git status` is clean.
- **Evidence:** `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW23_verification_evidence\` (`RESULTS_SUMMARY.md`).

## QUICKWIN-24 — Enterprise AI incident management & response assurance (2026-12-07) — UNCOMMITTED, for review

Branch `feature/quickwin-24-ai-incident-management`, base `a76cb8a` (QUICKWIN-23). Nothing is committed, pushed, merged or deployed.

Incident records document what an unverified local user reported, decided and declared. There is:
- no confirmation that an incident occurred (`incidentConfirmation: NOT_PERFORMED`, even when a person records CONFIRMED_RECORDED);
- no inferred severity or causality;
- no serious-incident or legal determination, and no deadline calculation;
- no execution of response actions;
- no external notification;
- no remote fetching.

Actor identities are unverified text.

- **Contract** (`server/contracts/incidentManagementContract.mjs`):
  - Strict schemas with server-generated `INC-` / `INA-` ids.
  - Refuses forged state, severity, classification, verification, actor-identity, determination, execution and fetch fields.
  - Screens URLs and credentials out of free text.
  - Error codes are prefixed `AI_INCIDENT_`.
- **Pure domain** (`server/domain/incidentManagement.mjs`, no SDK imports):
  - Lifecycle `REPORTED → TRIAGED → INVESTIGATING → RESPONSE_IN_PROGRESS → RECOVERING → POST_INCIDENT_REVIEW → CLOSED`, one step at a time, with re-triage and reopen (`CLOSED → INVESTIGATING`).
  - Closure prerequisites are reported item by item, and unresolved items are recorded at closure.
  - Counts with explicit denominators; UNDETERMINED is counted as its own value.
  - GMR-INC conditions.
  - Deterministic CSV with formula neutralisation.
- **SQLite** (additive, one transaction, rolled back on failure):
  - 11 `inc_*` tables, with triggers refusing UPDATE/DELETE of revisions, links and events.
  - The `governance_alerts` CHECK lists gain INCIDENT_MANAGEMENT / INCIDENT_RECORD through the existing row-preserving rebuild.
  - Verified on a file copy of the QW23 Chrome database: 101 tables compared row for row, and only `governance_monitoring_rules` changed (41 → 44, prefix identical). Integrity ok. An injected failure left everything unchanged.
- **Links:** read-only references to QW13–QW23 records (16 source types), limited to the primary and explicitly linked affected systems.
  - Each link pins the source revision or digest and the incident revision; the live state is computed on read.
  - `causalityInference: NOT_PERFORMED`. "Recorded causal finding" is a human statement and needs an evidence basis and limitations.
- **Response actions:** declarations only (`execution: NONE`, completion NOT_VALIDATED), with immutable revisions; terminal actions are read-only.
- **Reporting reviews:** pinned to a QW23 requirement revision. No legal determination, deadline or notification (`notificationSubmittedByPlatform: false`).
- **Post-incident review:** revisions; root cause is a recorded human statement.
- **Alerts:**
  - GMR-INC-001 (overdue triage), GMR-INC-002 (open action past its target date) and GMR-INC-003 (required reporting review not concluded) are appended. The ruleset is `2026.12-qw24.1`.
  - The 41 earlier definitions are pinned by SHA-256 to `a76cb8a`.
  - Closure clears no alert. Acknowledging an alert does not clear it. An unreadable incident source skips the rules and keeps their alerts.
- **Routes:** `/api/registry/systems/{id}/incidents[/{incidentId}[/triage|transitions|closure|links|actions[/{actionId}]|reporting-reviews|post-incident-review|timeline|link-candidates|export]]`.
  - The existing loopback, JSON, origin and size guards apply.
  - JSON / CSV exports are attachments, with `X-Incident-Export-Sha256` over the exact bytes, plus nosniff, no-store and a sandbox CSP.
- **UI:** an "AI Incident Management & Response Assurance" section on the registered-system detail page, with sections A–I:
  - A: overview
  - B: register
  - C: record & triage
  - D: lifecycle
  - E: linked records
  - F: response actions
  - G: reporting review
  - H: post-incident review & closure
  - I: timeline, revisions & export

  GMR-INC alerts appear in Governance Alerting.
- **Defects found and fixed during verification:**
  - The client rejected every real save response, because the embedded detail had no boundary.
  - The closure confirmation disappeared after a successful closure. A UI regression test was added and mutation-checked.
  - The GMR-INC-003 trigger sentence was garbled; it was reworded, and the logic is unchanged.
- **Test added during verification:** a fail-closed GMR-INC domain test (mutation-checked).
- **Changes to existing tests (extended, not weakened):**
  - Rule catalog 41 → 44, with an eighth SHA-256 pin.
  - Ruleset id updated.
  - The store downgrade helpers remove `inc_*`.
  - Table inventory +11.
- **Tests:**
  - API 710, Web 251, UI 272, total 1233 (QW23 baseline 1202; +31).
  - Typecheck (server, test, and app via build), lint, build, secret scan and `git diff --check` pass. Gate runs 2, 3 and 4 were all green.
- **Windows test-harness findings (pre-existing; `vite.config.ts` and `tests/setupTests.ts` are unchanged since `a76cb8a`):**
  - When the process working directory has a lowercase drive letter (`d:\…`, e.g. the IDE terminal), vitest fails to collect **every** UI file with "failed to find the current suite". This reproduced 2/2 times. From `D:\…` the same files run.
  - One UI run "timed out" after 1,099.6 s of wall time, because Windows was in Modern Standby: Kernel-Power 507 "exiting Modern Standby" at the resume time.
  - One earlier single-file failure (about 12:33) was not captured, and its cause is unknown.
- **Chrome:** 48/48 checks at 1440 and 820 (final run F), covering spec steps 1–39 including `taskkill /F /T` restart persistence and QW10–QW23 preservation with full alert histories.
  - Earlier runs failed on runner bugs and races, and on the closure defect above. All runs are kept with their causes in `browser/RUN_HISTORY.md`.
- **Known limitations:**
  - There is no EU AI Act Art. 73 requirement in the QW23 seed, so reviews pin existing QW23 requirements only.
  - Closed incidents are read-only until reopened.
  - GMR-INC-002/003 persist across closure by design.
  - The `rcw_` sequence counters advance on each open (pre-existing QW23 seed behaviour).
- **Evidence:** `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW24_verification_evidence\` (`RESULTS_SUMMARY.md`).

## QUICKWIN-25 — Enterprise AI governance operating model & accountability assurance (2026-12-07) — UNCOMMITTED, for review

Branch `feature/quickwin-25-governance-operating-model`, base `6325887` (QUICKWIN-24). Nothing is committed, pushed, merged or deployed.

Operating-model records document roles, RACI responsibilities, forums, oversight schedules, sessions, recommendations, escalations and follow-up actions **as declared by an unverified local user**. None of the following is performed:
- authorization or permission grant;
- determination of organisational authority;
- committee approval;
- legal, compliance or certification determination;
- effectiveness score;
- outbound notification or calendar integration;
- background scheduling;
- remote fetching;
- production RBAC.

- **Contract** (`server/contracts/operatingModelContract.mjs`):
  - Strict create and revise schemas with server-generated ids: GRL, RAS, GFM, OSC, OSS, ORF, OOC, GES and OFA.
  - Refuses forged state, actor, verification, authorization, determination, source-change, notification, fetch and credential fields.
  - Request bodies are capped at 32 KiB.
  - `GOM_BOUNDARY`: all effects NONE; determinations NOT_PERFORMED; score NOT_COMPUTED; identity `DECLARED_IDENTITY_UNVERIFIED`.
- **Pure domain** (`server/domain/operatingModel.mjs`, no SDK imports):
  - Accountability matrix (enterprise scope + system scopes with recorded roles or assignments) × 10 activities. Conflicts are shown and never resolved.
  - QW11 ownership comparison; QW11 stays authoritative and is never written.
  - UTC date-only due states: a missing date is NOT_SCHEDULED, never overdue.
  - Lifecycles.
  - "n of d" metrics with populations; NOT_DETERMINED rather than success.
  - GMR-OPS conditions.
  - Deterministic CSV.
- **SQLite:**
  - 18 additive `gom_` tables, created in one transaction and rolled back on failure.
  - Triggers refuse DELETE of every row and UPDATE of revisions, outcomes, references and events.
  - `expectedRevision` (stale → 409) and `Idempotency-Key` replay and conflict.
  - Outcomes are CHECK-constrained to authorization effect NONE / NOT_AN_APPROVAL.
- **References:** read-only to QW11 and QW13–QW24 records (and QW25 schedules, sessions and actions), limited to the scope. Each pins the source revision at link time; the live state is computed on read. QW15 reviews, QW16 alerts, QW23 applicability and QW24 incidents and incident actions are never changed.
- **Alerts:** GMR-OPS-001..004 appended to the QW16 engine:
  - 001: activity without an Accountable;
  - 002: oversight review past its date;
  - 003: follow-up action past its due date;
  - 004: escalation past its target.

  Ruleset `2026.12-qw25.1`, 48 rules. The 44 earlier definitions are SHA-256-pinned to `6325887`. Acknowledging is not clearing; removing a date while active keeps the alert (suspended); an unreadable source fails closed. Only system-scoped records can raise alerts, because the alert store binds alerts to registered systems; enterprise gaps appear in the effectiveness view.
- **Routes:** `/api/governance/operating-model/{overview|roles|assignments|forums|schedules|sessions|escalations|actions|reference-candidates|history|export}` with references, outcomes and revisions sub-resources.
  - The existing loopback, JSON, Origin, size and method guards apply.
  - JSON / CSV exports are attachments with `X-Operating-Model-Export-Sha256` over the exact bytes.
- **UI:** an "Operating Model" workspace entry with tabs:
  - A: overview
  - B: roles & accountability
  - C: forums
  - D: oversight calendar
  - E: sessions
  - F: escalations & actions
  - G: operating effectiveness
  - H: traceability & export

  Keyboard tablist; response-validating client; GMR-OPS alerts in Governance Alerting open the record they concern.
- **Defects found and fixed during verification:**
  - A duplicate element id (`gom-ss-title`, shared by the sessions heading and the session form field) was found by Chrome run A. A UI regression test was added; it fails on the old code.
  - Client due-state labels did not match the server enumeration. They are now pinned to the contract enums by a test.
- **Changes to existing tests (extended, not weakened):**
  - Rule count 44 → 48, with a ninth SHA-256 pin.
  - Ruleset id updated.
  - Older-database downgrade helpers also drop `gom_` tables and GMR-OPS rows.
  - Sequence and index comparisons exclude `gom_`, as they already excluded `inc_`.
- **Tests:**
  - API 728, Web 258, UI 278 (27 files), total 1264 (QW24 baseline 1233; +31).
  - Typecheck (app, server, test), lint, build, secret scan and `git diff --check` pass.
  - At base, before changes, one `controlMappingApi` 409 flake occurred (709/710); that file is unchanged and passed in every later run.
- **Migration:** verified on **copies** of the QW24 Chrome database; the original's SHA-256 was unchanged. Result 29/29:
  - all 112 tables row for row;
  - 44 rules untouched, 4 appended;
  - non-`rcw_` sequences identical;
  - indexes and triggers kept;
  - 130 tables;
  - integrity and foreign keys ok;
  - injected-failure rollback leaves everything unchanged.

  The `rcw_` counters advance on open exactly as the unmodified QW24 code does (pre-existing). The failed first run is retained.
- **Chrome:** 58/58 checks at 1440 and 820 (final run F):
  - the 43 spec steps plus additional checks;
  - `taskkill /F /T` hard stop, connection refused and restart on the same SQLite files, with identical state;
  - QW10–QW24 preservation (20 areas identical).

  Runs A–E are retained with their causes in `browser/RUN_HISTORY.md`:
  - A 31/44: duplicate-id defect plus runner bugs;
  - B 54/58 and C 56/58: runner races and a claims-heuristic false positive;
  - D 58/58;
  - E 58/58.
- **Known limitations:**
  - Identities are declared text.
  - There are no enterprise-scope alerts.
  - QW12 risk assessments are referenced through the AI system.
  - The SQLite history is not tamper-proof.
  - The vitest UI suite must be run from an uppercase `D:\` working directory (pre-existing harness behaviour, as recorded for QW24).
- **Evidence:** `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW25_verification_evidence\` (`RESULTS_SUMMARY.md`).

## QUICKWIN-26 — Unified continuous assurance & enterprise governance traceability (2026-12-07) — UNCOMMITTED, for review

Branch `feature/quickwin-26-unified-continuous-assurance`, base `8cf63bc` (QUICKWIN-25). Nothing is committed, pushed, merged or deployed.

A read-only assurance layer over QW10–QW25. It records **point-in-time, immutable evaluations** of what the source modules hold. None of the following is performed: score, overall verdict, compliance, legal or readiness determination, certification, audit opinion, authorization, remediation, source-record change, alert, incident or escalation change, notification, background scheduling or remote fetching. Evaluator identity is declared and unverified.

- **Contract** (`server/contracts/continuousAssuranceContract.mjs`): 19 versioned checks across domains A–K (check set `prasastek-continuous-assurance-2026.12-qw26.1`). Seven observation categories (unknown is `NOT_DETERMINED` or `SOURCE_UNAVAILABLE`, never success). Strict request validation refuses determinations, verified actors, state overrides, source-change flags, URLs and secret-like text.
- **Pure domain** (`server/domain/continuousAssurance.mjs`, no SDK imports): observation derivation, health (COMPLETE / PARTIAL / FAILED), "n of d" metrics, coverage by domain, snapshot comparison ("Condition no longer observed in this evaluation" — explicitly not remediation) and CSV formula neutralisation.
- **SQLite:** 5 additive `ca_` tables (`ca_checksets`, `ca_evaluations`, `ca_observations`, `ca_observation_sources`, `ca_source_health`), created in one transaction and rolled back on failure. 10 triggers refuse UPDATE/DELETE. One `BEGIN IMMEDIATE` per evaluation. A submission key gives replay; a stale expected-latest is refused with 409. The stored SHA-256 is re-verified on read.
- **Monitoring:** no rule added. 48 rules, `2026.12-qw25.1`, unchanged.
- **Routes:** `/api/governance/continuous-assurance/{checks|overview|evaluations|compare|systems/:id|open-concerns}`, plus evaluation `observations`, `sources` and `export`, and `compare/export`. Loopback, Origin, JSON, size and method guards apply. JSON/CSV exports are attachments carrying `X-Continuous-Assurance-Export-Sha256`.
- **UI:** a "Continuous Assurance" workspace with tabs A–H:
  - A: overview;
  - B: coverage;
  - C: observations;
  - D: evidence traceability;
  - E: open governance concerns (live, read-only);
  - F: history & comparison;
  - G: system assurance;
  - H: reports & exports.

  Source links open the authoritative QW11 / QW16 / QW25 record and return with "← Back to Continuous Assurance". The tablist is keyboard-operable.
- **Defects found and fixed during verification:**
  - Tab D overflowed horizontally at 1440 and 820. The visually-hidden "Open" header escaped the scroll region; it is now contained by `.ca-root .cc-table-scroll{position:relative}`.
  - The sources CSV lacked `recorded_label`. The column was added, and an API test now asserts that a formula-named label is exported inert.
- **Changes to existing tests (extended, not weakened):**
  - `operatingModelStore.test.mjs`: the QW24 downgrade also drops the 5 `ca_` tables (asserting the exact list); the index and trigger comparison excludes `ca_`; the 130 earlier tables are still asserted, plus the `ca_` list and 135 in total.
  - `systemRegistryStore.test.mjs`: the table inventory includes `ca_`.
- **Tests:**
  - API 752/752 (+24) and Web 268/268 (+10).
  - UI 285/287 (+9 new, all passing). The **2 failures** are in the unmodified QW25 `GovernanceOperatingModel.test.tsx`: a 15 s timeout, which the test takes 13 s to approach even alone, plus a cascade. They reproduce identically on a pristine export of `8cf63bc`, so the cause is environmental timing. The UI gate is **not green** in this environment.
  - Typecheck (app, server, test), lint, build, secret scan and `git diff --check` pass.
  - The first full API run stalled inside the unmodified QW16 `governanceAlertApi.test.mjs` and was killed; the log is retained.
- **Migration:** verified on copies of the final QW25 Chrome database, 33/33:
  - all 130 tables preserved row for row (553 rows);
  - 48 rules;
  - non-`rcw_` sequences identical;
  - 135 tables;
  - integrity and foreign keys ok;
  - an evaluation on real QW25 data is COMPLETE;
  - injected-failure rollback leaves everything unchanged;
  - the originals' SHA-256 is unchanged.
- **Chrome:** 53/53 checks at 1440 and 820 in final run D: all 44 spec steps plus 9 additional checks. The run covered:
  - a `taskkill /F /T` hard stop, connection refused, and a restart on the same SQLite files with identical snapshots, observations and source references;
  - QW10–QW25 records identical;
  - 5 UI downloads with independently matching SHA-256.

  Runs A 42/50, B 49/53 and C 52/53 are retained, with their causes, in `browser/RUN_HISTORY.md`.
- **Known limitations:**
  - Evaluations are point-in-time only.
  - QW12 is read just before the registry snapshot, not in the same transaction.
  - Freshness is not adequacy.
  - Recorded digests are not re-checked.
  - No source outage was forced in Chrome; it is covered by store tests.
  - There is no scheduler.
- **Evidence:** `D:\PRASASTEK_AI_Phase1_Step1_Source_Starter\QW26_verification_evidence\` (`RESULTS_SUMMARY.md`).
