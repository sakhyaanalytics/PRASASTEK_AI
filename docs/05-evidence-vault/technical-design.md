# Evidence Vault — Technical Design

Every implementation-status claim below is traced to a specific source file and line. Primary
sources: [`src/App.tsx`](../../src/App.tsx), [`server/data.mjs`](../../server/data.mjs),
[`docs/architecture/API_CONTRACTS.md`](../architecture/API_CONTRACTS.md),
[`GAP_REGISTER.md`](../../GAP_REGISTER.md),
[`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md),
[`docs/architecture/adr/ADR-003-evidence-admissibility.md`](../architecture/adr/ADR-003-evidence-admissibility.md).

## 1. Component architecture

**There is none, by contrast with every other screen in this app.** Risk & Controls, Governed RAG,
Agent Actions, Approval Inbox, and Monitoring each have a dedicated
`server/domain/*` pure function, a `server/application/*Service.mjs` orchestrator, and a
`server/adapters/*` implementation, wired through a `server/contracts/*.mjs` validator (see the
module lists in [API_CONTRACTS.md](../architecture/API_CONTRACTS.md) endpoints 4–8). The Evidence
Vault has **none of this**: it is a direct array literal rendered by a template-literal-style JSX
map, with no domain, application, or adapter layer extracted for evidence at all. Confirmed absent
by filesystem search: no `server/domain/evidence*`, `server/application/evidence*`, or
`server/adapters/evidence*` file exists anywhere in this repository.

## 2. Source-code ownership and paths

| Concern | Path |
|---|---|
| Frontend render block | [`src/App.tsx:116`](../../src/App.tsx#L116) (`page==='evidence'`) |
| Frontend fixture + type | [`src/App.tsx:24`](../../src/App.tsx#L24) (`type Evidence`), [`src/App.tsx:41-46`](../../src/App.tsx#L41-L46) (`EVIDENCE` array) |
| Frontend row renderer | [`src/App.tsx:107`](../../src/App.tsx#L107) (`evidenceRows`) |
| Backend fixture | [`server/data.mjs:6-11`](../../server/data.mjs#L6-L11) (`export const evidence`) |
| Backend route exposing it | [`server/index.mjs`](../../server/index.mjs) `GET /api/state` (see [API_CONTRACTS.md §2](../architecture/API_CONTRACTS.md#2-get-apistate)) |
| Frontend state wiring | [`src/App.tsx:60`](../../src/App.tsx#L60) (`useState<Evidence[]>(EVIDENCE)`), [`src/App.tsx:64`](../../src/App.tsx#L64) (`setEvidence(result.state.evidence)` on `/state` resolution) |

No dedicated `evidenceClient.mjs`-style module exists (contrast with `riskClient.mjs`,
`agentClient.mjs`, `approvalClient.mjs`, `ragClient.mjs`, `monitorClient.mjs`) because this screen
makes no dedicated API call.

## 3. Frontend component structure

Flat, inline JSX inside the `App` function component — there is no extracted `EvidenceVault`
component, no sub-component for a row, and no separate hook. Structure, in render order:

```
page==='evidence' block (src/App.tsx:116)
├─ sectionTitle(...)                      — header, "＋ Add evidence" action button
├─ .cc-mini-kpi strip                      — 4 literal <span> counts
├─ Section "Evidence register"
│   └─ evidenceRows                        — one .cc-evidence-row per record (src/App.tsx:107)
│       ├─ file-type icon (e.type)
│       ├─ name / id / system / control
│       ├─ <Badge value={e.status}/>
│       └─ "Inspect" button → inform(...)
└─ .cc-info-strip                          — static disclosure text
```

`evidenceRows` is computed once per render from the `evidence` state array
([`src/App.tsx:107`](../../src/App.tsx#L107)); the mini-KPI counts just above it are **not**
derived from that same array — they are literal strings (`'04'`, `'02'`, `'01'`, `'01'`) hardcoded
in the JSX at [`src/App.tsx:116`](../../src/App.tsx#L116).

## 4. Backend routes / API contract

There is **no dedicated evidence endpoint**. `evidence` is one field of the general governance
snapshot returned by `GET /api/state` — see
[API_CONTRACTS.md, section "2. GET /api/state"](../architecture/API_CONTRACTS.md#2-get-apistate)
for the full response shape, error behavior (none specific), and test references. This document
does not duplicate that contract; refer to it directly for anything beyond the `evidence` field
itself. No `POST`/`PUT`/`DELETE` route for evidence exists anywhere in
[`server/index.mjs`](../../server/index.mjs)'s nine-route index.

## 5. Domain services and business rules

**None exist.** There is no `server/domain/evidenceAdmissibility.mjs` or equivalent pure function.
No business rule anywhere evaluates an evidence record's status, expiry, or admissibility. Compare
with `server/domain/riskEvaluation.mjs`, which *does* implement gate precedence logic for legal
applicability/control/authorization — evidence has no analog.

## 6. Data models

Frontend TypeScript type ([`src/App.tsx:24`](../../src/App.tsx#L24)):

```ts
type Evidence = { id: string; name: string; system: string; control: string; status: string; type: string };
```

Backend fixture shape ([`server/data.mjs:6-11`](../../server/data.mjs#L6-L11)) — plain object
literals with the identical five string fields (`id`, `name`, `system`, `control`, `status`,
`type`), no class, no schema validation, no JSON Schema/zod definition anywhere. `status` is an
unconstrained string at the type level (not a union/enum) — the three values currently used
(`Verified`, `Review`, `Expired`) are a convention observed in the fixture data, not enforced by
any type or runtime check.

## 7. Persistence

**None.** Evidence exists only as:
- A hardcoded `EVIDENCE` array in frontend module scope ([`src/App.tsx:41-46`](../../src/App.tsx#L41-L46)),
  used as the initial `useState` value and the fallback if `/api/state` is unreachable.
- A hardcoded `evidence` array in backend module scope ([`server/data.mjs:6-11`](../../server/data.mjs#L6-L11)),
  read directly by `GET /api/state`/`GET /api/audit/export` with no repository/port indirection
  (see [GAP_REGISTER.md](../../GAP_REGISTER.md), "Repository — systems/evidence inventory access"
  row).

Both arrays reset to their literal values on page reload / server restart. No database, file
store, or browser storage (`localStorage`, IndexedDB) is used for evidence.

## 8. Ports / adapters

**None exist today.** Confirmed by
[`CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s "RN04 Ports &
Adapters matrix," the "Evidence" row: classified **DEFERRED — OWNER ACCEPTED** (for foundation-stage
deferral; not implemented) — no interface-only "evidence port" was added, because one with no real
consumer would be, in the register's own words, "an unused adapter manufactured to make a
completeness checklist green." This contrasts with
[ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md)'s **proposed** Evidence Repository
port (Option 2: port + domain admissibility fact, synthetic adapter first) — proposed, not built.
See Section 14 below.

## 9. Auth / authz

**None.** The evidence screen itself has no gated action (every persona sees identical content and
identical stub buttons). The underlying `GET /api/state` call that supplies `evidence` has no
authentication or authorization of any kind (see
[API_CONTRACTS.md §2](../architecture/API_CONTRACTS.md#2-get-apistate): "Authorization assumptions:
none").

## 10. Error handling

**None, because no API call exists from this screen's own actions.** "Inspect" and "Add evidence"
both call the shared `inform(message)` toast helper directly ([`src/App.tsx:74`](../../src/App.tsx#L74))
with a hardcoded string — there is no `try/catch`, no HTTP request, and therefore no error path to
handle. The only error surface indirectly touching this screen is the generic `/api/state`
bootstrap fetch ([`src/App.tsx:64`](../../src/App.tsx#L64)), which is shared by every screen and
already covered under [API_CONTRACTS.md §2](../architecture/API_CONTRACTS.md#2-get-apistate).

## 11. Audit behavior

**None written by this screen.** Both button handlers skip the `log(...)` helper
([`src/App.tsx:71`](../../src/App.tsx#L71)) entirely — unlike risk evaluation, agent propose/resolve,
approval, and monitor-trigger, each of which calls `log(...)` on every successful and failed
outcome. Clicking "Inspect" or "Add evidence" produces zero entries in the Audit Trail screen.

## 12. Relevant tests

No test file specifically exercises evidence behavior beyond generic state-shape coverage:

- [`tests/stateClient.test.mjs`](../../tests/stateClient.test.mjs) includes `evidence` as part of
  the generic `StateResponse` fixture used to test `isStateResponse`'s array-type guard (lines 7-9,
  40, 47) — this validates that `evidence` must be an array and that each entry's fields have
  plausible types, as a side effect of testing the whole state shape, not evidence-specific logic.
- [`tests/App.test.tsx`](../../tests/App.test.tsx) line 247 navigates to "Evidence Vault" and asserts
  the heading "Evidence Vault" renders, as one of nine entries in a generic all-screens smoke-test
  loop (lines 243-259) — it does not click "Inspect"/"Add evidence," does not assert row content,
  and does not assert the mini-KPI counts.

**No test asserts:** that `EV-121`'s `Expired` status has any effect, that the four rows render
with correct field values, that "Inspect"/"Add evidence" show their specific toast text, or that
the mini-KPI counts match the array. This is consistent with there being no behavior here to test
beyond "the screen renders."

## 13. Known architectural limitations

- **The critical evidence-decision disconnect.** `riskEvaluationService.evaluateSystemRisk` and
  `approvalGovernanceService.submitApprovalReview` never read the `evidence` array
  ([`CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md), "Critical
  evidence relationship" section). This is the single most important gap in this module: CLAUDE.md's
  "unscanned, expired or quarantined evidence inadmissible" invariant has **no enforcement point**
  anywhere in the code today.
- **No admission pipeline.** No upload, hashing, malware scanning, or quarantine workflow exists
  (GAP-003). The target stack names S3 for evidence storage, but no ingestion code exists.
- **No repository port for the read path either.** Even the read-only `evidence`/`systems`
  inventory access bypasses any repository abstraction — `GET /api/state` reads
  `server/data.mjs` module-level arrays directly.
- **Static mini-KPI counts.** The four counts shown in the UI are literal strings, not derived from
  the `evidence` array — a maintenance hazard if fixtures ever change without updating those strings.

## 14. Related ADRs

[**ADR-003 — Evidence Ingestion, Admissibility & Version Binding**](../architecture/adr/ADR-003-evidence-admissibility.md)

- **Status:** ACCEPTED — OWNER APPROVED (architecture direction only). **Implementation status:
  NOT IMPLEMENTED** — no Evidence port exists; GAP-003 and the "Critical evidence relationship"
  finding remain OPEN (confirmed in [GAP_REGISTER.md](../../GAP_REGISTER.md) lines referencing
  ADR-003 and in [`docs/architecture/adr/README.md`](../architecture/adr/README.md)'s ADR index row
  for ADR-003).
- **Recommended option (Option 2):** introduce an Evidence Repository port and an explicit
  admissibility fact in the domain layer now, backed only by a synthetic adapter — mirroring the
  existing pattern used for `legalApplicability`/`controlStatus`/`authorizationStatus` in
  `riskEvaluation.mjs` — without yet building S3 ingestion or malware scanning.
- **Rejected alternatives:** do nothing (leaves the invariant permanently unenforceable); build the
  full S3/hashing/scanning pipeline before wiring anything into decisions (highest cost, most
  speculative-build risk); hardcode evidence status into the domain layer using today's four
  fixtures (rejected outright — violates the hexagonal boundary discipline established in P01-T04).
- **Fail-closed default:** unknown/missing/expired/quarantined evidence must be treated as
  inadmissible — approved as part of ADR-003's disposition (2026-11-21).
- **Outstanding:** no milestone or budget has been assigned for the real S3
  ingestion/hashing/malware-scanning pipeline; this remains unassigned and unfunded per ADR-003's
  own "Disposition of owner/stakeholder decisions" section, item 3.
- **Acceptance record:** direction approval traced to
  [`P01_T05_ARCHITECTURE_ACCEPTANCE.md`](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md); the
  underlying port deferral originates in
  [`P01_T04_FOUNDATION_ACCEPTANCE.md`](../architecture/P01_T04_FOUNDATION_ACCEPTANCE.md) Decision 2
  ("Evidence port" deferred for foundation-stage closure, not implemented).

## 15. Technical extension considerations

Implementing ADR-003's proposed Evidence Repository port would require, at minimum:

- A new `server/domain/evidenceAdmissibility.mjs` pure function producing a fail-closed
  admissibility fact (mirroring `riskEvaluation.mjs`'s existing fact-input pattern), with unit
  tests proving missing/unknown/expired/quarantined status never resolves to admissible.
- A new `server/application/evidenceAdmissibilityService.mjs` orchestrator and a synthetic
  `server/adapters/localEvidenceAdapter.mjs`, following the same contract-module validation
  pattern used by the five existing slices.
- Additive (non-breaking) changes to `evaluateRisk`/`evaluateApprovalDecision`'s signatures to
  accept the new evidence-admissibility fact — ADR-003 explicitly flags this as a real
  implementation cost requiring existing golden/unit tests to be extended, not a documentation-only
  change.
- A golden architecture test for the new port/adapter pair (no cloud-SDK import, no network call),
  consistent with the existing per-slice pattern.

**Connecting evidence status into Risk & Controls or Approval Inbox decisions is explicitly a
separately-approved-design requirement under this project's own governance rule**, independent of
ADR-003's architecture-direction approval. [GAP_REGISTER.md](../../GAP_REGISTER.md) Section N states
this directly: *"connecting evidence into risk authorization requires a separately approved
evidence-admissibility design that does not yet exist"* — ADR-003 provides that design's accepted
*direction*, but actually wiring it into `riskEvaluationService`/`approvalGovernanceService` is a
distinct implementation task that has not been scoped, approved for build, or budgeted.

---

Last verified against source: 2026-11-21.
