# Risk & Controls — Technical Design

## 1. Component architecture

A hexagonal (ports-and-adapters) slice: a pure domain function, wrapped by an application
service that depends only on injected ports, wired to HTTP by a thin contract + route layer, with
the frontend as a separate, independently-testable client.

```mermaid
flowchart LR
  UI["src/App.tsx\ndoRisk()"] -->|"POST /risk/evaluate"| Client["src/riskClient.mjs\nclassifyRiskOutcome"]
  Client -->|HTTP| Route["server/index.mjs\n/api/risk/evaluate route"]
  Route --> Contract["server/contracts/riskContract.mjs\nvalidateRiskEvaluateRequest"]
  Contract --> Service["server/application/riskEvaluationService.mjs\nevaluateSystemRisk"]
  Service --> Adapter["server/adapters/localSystemFactsAdapter.mjs\ngetSystemRiskFacts"]
  Service --> Domain["server/domain/riskEvaluation.mjs\nevaluateRisk(facts)"]
  Service --> Audit["recordAudit port\n(log() closure)"]
```

The domain module has no knowledge of HTTP, the application service, or any adapter; the
application service has no knowledge of HTTP request/response objects; the route is the only
layer that touches `http`/JSON wire format.

## 2. Source-code ownership

| Layer | File | Responsibility |
|---|---|---|
| Domain | [`server/domain/riskEvaluation.mjs`](../../server/domain/riskEvaluation.mjs) | Pure `evaluateRisk(facts)` — the three-gate precedence logic, zero dependencies |
| Application | [`server/application/riskEvaluationService.mjs`](../../server/application/riskEvaluationService.mjs) | `createRiskEvaluationService({getSystemRiskFacts, recordAudit})` — orchestration, audit side effect, response shaping |
| Adapter | [`server/adapters/localSystemFactsAdapter.mjs`](../../server/adapters/localSystemFactsAdapter.mjs) | `getSystemRiskFacts(systemId)` — the 3-fixture synthetic fact map |
| Contract | [`server/contracts/riskContract.mjs`](../../server/contracts/riskContract.mjs) | `validateRiskEvaluateRequest`, `RISK_ERROR_CATALOG` |
| HTTP route | [`server/index.mjs`](../../server/index.mjs), lines 46-52 | Wires validation → service → `send()` |
| Frontend client | [`src/riskClient.mjs`](../../src/riskClient.mjs) / [`src/riskClient.d.mts`](../../src/riskClient.d.mts) | `isRiskEvaluationResponse`, `classifyRiskOutcome` — fail-closed response classification |
| Frontend UI | [`src/App.tsx`](../../src/App.tsx) | `doRisk` ([line 77](../../src/App.tsx#L77)), `stages` ([line 106](../../src/App.tsx#L106)), `page==='risk'` render block ([line 115](../../src/App.tsx#L115)) |

## 3. Frontend component structure

There is no dedicated `Risk.tsx` component — the screen is one branch of the single-file `App`
component in [`src/App.tsx`](../../src/App.tsx):

- `doRisk(id: string)` ([line 77](../../src/App.tsx#L77)) — the only function that calls the API.
  Guards re-entrancy with `riskLock` (a `useRef` boolean), sets `chosen`, `busy`, clears
  `riskError`, calls `apiRequest('/risk/evaluate', {systemId: id})`, classifies the outcome with
  `classifyRiskOutcome`, and on success logs a `RISK` audit row client-side and shows a toast; on
  failure sets `riskError` and logs an `INFO` row. Always navigates to `page: 'risk'` in its
  `finally` block.
- `stages` ([line 106](../../src/App.tsx#L106)) — a plain array built from `chosen` (not from the
  API response), used to render the three `GATE 0N` cards.
- The `page==='risk'` JSX block ([line 115](../../src/App.tsx#L115)) — renders the system picker,
  the `riskError` alert strip, the gate cards, the assessment-explanation panel (with the re-run
  button), and the static control catalogue.

## 4. Backend routes and API contract

**Route:** `POST /api/risk/evaluate` — [`server/index.mjs:46-52`](../../server/index.mjs#L46-L52).

The authoritative request/response contract, status codes, and worked examples are documented in
[`docs/architecture/API_CONTRACTS.md`](../architecture/API_CONTRACTS.md), section "4. POST
/api/risk/evaluate" — refer there rather than duplicating it; a summary of the fields is in
section 6 below.

## 5. Domain services and business rules

`evaluateRisk(facts)` ([`server/domain/riskEvaluation.mjs:71-110`](../../server/domain/riskEvaluation.mjs#L71-L110)):

```js
if (legalApplicability === LEGAL_APPLICABILITY.PROHIBITED) {
  return { decision: BLOCKED, legalGate: 'REQUIRES_LEGAL_REVIEW', controlGate: 'BLOCKED', authorizationGate: 'NOT_AUTHORIZED' };
}
// otherwise:
legalCleared = legalApplicability === PERMITTED
controlsPassed = controlStatus === PASSED
isAuthorized = authorizationStatus === AUTHORIZED
if (legalCleared && controlsPassed && isAuthorized) return ELIGIBLE_FOR_APPROVAL (...)
return REVIEW_REQUIRED (...)  // any other combination, including any UNKNOWN fact
```

Precedence, read directly from the code (not from memory or inference):

1. **Prohibited legal applicability blocks outright** (lines 76-83) — checked first, and the
   function returns immediately, before `controlStatus` or `authorizationStatus` are consulted at
   all. This is why a prohibited-but-otherwise-perfect fact set still resolves to `BLOCKED`
   (proven by `tests/riskEvaluationDomain.test.mjs`'s "decision precedence" test).
2. **Approval requires all three facts to be affirmatively satisfied** (lines 95-102) —
   `legalCleared && controlsPassed && isAuthorized`, a logical AND with no partial-credit scoring.
3. **Everything else falls back to `REVIEW_REQUIRED`** (lines 104-109) — including every case
   where a fact is `UNKNOWN` rather than explicitly failing. The per-gate value returned in this
   branch (`legalGate`, `controlGate`, `authorizationGate`) still reflects the individual fact,
   but the overall `decision` is `REVIEW_REQUIRED` in every one of these cases, never
   `ELIGIBLE_FOR_APPROVAL`. `controlGate` has four possible values because it distinguishes
   `DEFICIENT` (`OPEN_FINDINGS`) from a merely-unassessed `UNKNOWN` (`UNKNOWN_FINDINGS`), a
   distinction the legal and authorization gates do not make (each of those has only two output
   labels).

A missing/malformed `facts` object (`facts?.legalApplicability` etc., lines 72-74) does not throw
— every field defaults to `undefined`, which matches none of the known enum values, so the
function still returns a structurally valid `REVIEW_REQUIRED` result (`tests/riskEvaluationDomain.test.mjs`,
"missing facts object is treated as fully unknown and fails closed, not a thrown error").

## 6. Data models

**Input facts** (`RiskFacts` typedef, [`server/domain/riskEvaluation.mjs:41-45`](../../server/domain/riskEvaluation.mjs#L41-L45)):

```ts
{
  legalApplicability: 'PROHIBITED' | 'PERMITTED' | 'UNKNOWN';
  controlStatus:      'PASSED' | 'DEFICIENT' | 'UNKNOWN';
  authorizationStatus:'AUTHORIZED' | 'NOT_AUTHORIZED' | 'UNKNOWN';
}
```

**Domain decision output** (`RiskDecision` typedef, [`server/domain/riskEvaluation.mjs:47-52`](../../server/domain/riskEvaluation.mjs#L47-L52)):

```ts
{
  decision: 'BLOCKED' | 'REVIEW_REQUIRED' | 'ELIGIBLE_FOR_APPROVAL';
  legalGate: 'REQUIRES_LEGAL_REVIEW' | 'CLEARED_FOR_DEMO';
  controlGate: 'BLOCKED' | 'OPEN_FINDINGS' | 'UNKNOWN_FINDINGS' | 'PASSED';
  authorizationGate: 'APPROVED_DEMO' | 'NOT_AUTHORIZED';
}
```

**HTTP response DTO** (adds `systemId` and `policyVersion`; see
[`src/riskClient.d.mts`](../../src/riskClient.d.mts) and
[`API_CONTRACTS.md` §4](../architecture/API_CONTRACTS.md) for the exact wire shape):

```ts
{ systemId: string; legalGate: string; controlGate: string; authorizationGate: string; decision: string; policyVersion: string }
```

`policyVersion` is always the literal `'demo-v1'` — `RISK_EVALUATION_POLICY_VERSION`,
[`server/application/riskEvaluationService.mjs:12`](../../server/application/riskEvaluationService.mjs#L12).

## 7. Persistence behavior

None. `evaluateSystemRisk` performs no read-modify-write of any store; it reads fixed fixture
facts through `getSystemRiskFacts` and returns a freshly computed decision. No field of
`systems`, `evidence`, `approvalStatus`, or `alertRaised` is read or written by this endpoint.
Calling it twice with the same `systemId` is idempotent and side-effect-free apart from the audit
log append described in section 10.

## 8. Ports and adapters

Per [`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s
"RN04 Ports & Adapters matrix," the risk-fact lookup port is classified **IMPLEMENTED** (not
merely a stub): "`getSystemRiskFacts` (`localSystemFactsAdapter.mjs`) is a real injected port,
used by `riskEvaluationService`, covered by a unit test that swaps in a test double." The two
ports genuinely injected into `createRiskEvaluationService`
([`server/application/riskEvaluationService.mjs:19`](../../server/application/riskEvaluationService.mjs#L19)) are:

- **`getSystemRiskFacts(systemId)`** — facts-lookup port. Production wiring uses
  `localSystemFactsAdapter.mjs`'s hardcoded 3-fixture map; `tests/riskEvaluationService.test.mjs`
  swaps in a `fakeFacts(map)` test double, proving the service has no hidden dependency on the
  real adapter.
- **`recordAudit(type, description, outcome?)`** — audit-write port, optional (the service does
  not throw if it is omitted). Production wiring uses the `log()` closure in
  [`server/index.mjs`](../../server/index.mjs); tests swap in a call-recording stub.

Both are "a valid injected function," not a complete enterprise integration — the adapter being
local/synthetic does not by itself disqualify the port from being a real, swappable seam (same
classification bar applied to every other port in the matrix).

## 9. Auth/authz

None. `evaluateSystemRisk` performs no identity, role, or permission check; any caller who can
reach `POST /api/risk/evaluate` may evaluate any registered system id. `API_CONTRACTS.md` §4 lists
"Authorization assumptions: none" explicitly.

## 10. Error handling

| Status | Error code | Trigger | Catalog source |
|---|---|---|---|
| 400 | `RISK_INVALID_REQUEST` | `systemId` missing, non-string, or empty/whitespace after trim | [`server/contracts/riskContract.mjs:10-14`](../../server/contracts/riskContract.mjs#L10-L14) |
| 404 | `RISK_SYSTEM_NOT_FOUND` | well-typed `systemId` not in the registered fixture list | [`server/contracts/riskContract.mjs:15-19`](../../server/contracts/riskContract.mjs#L15-L19) |

Exact response bodies and additional detail are in
[`API_CONTRACTS.md` §4](../architecture/API_CONTRACTS.md) rather than retyped here. A malformed
request never reaches the domain or application layer at all — validation runs strictly before
`riskEvaluationService.evaluateSystemRisk` is called ([`server/index.mjs:47-49`](../../server/index.mjs#L47-L49)).

## 11. Audit behavior

Exactly one `RISK` audit event per successful call
([`server/application/riskEvaluationService.mjs:33`](../../server/application/riskEvaluationService.mjs#L33)):

- Description: `"<systemId> evaluated: <decision>"`.
- Outcome: `DENIED` when `decision === 'BLOCKED'`; `REVIEW` otherwise (i.e. for both
  `REVIEW_REQUIRED` and `ELIGIBLE_FOR_APPROVAL` — there is no distinct `ALLOWED` outcome for a
  risk evaluation, only `DENIED`/`REVIEW`).

A request rejected by contract validation (400/404) writes **no** audit event, because
`recordAudit` is only called after a successful `evaluateRisk` call inside
`evaluateSystemRisk` — a 404 (`SYSTEM_NOT_FOUND`) returns before that point
([`server/application/riskEvaluationService.mjs:26-29`](../../server/application/riskEvaluationService.mjs#L26-L29)).
If `recordAudit` itself throws, the error propagates rather than being swallowed into a
fabricated success (`tests/riskEvaluationService.test.mjs`, "no fabricated risk decision is
produced when the audit-recording port throws").

## 12. Relevant tests

| File | What it proves |
|---|---|
| [`tests/riskEvaluationDomain.test.mjs`](../../tests/riskEvaluationDomain.test.mjs) | All three fixture-equivalent outcomes; precedence (prohibited blocks regardless of other facts); that a control deficiency or any unknown fact can never resolve to approval; determinism; a missing facts object fails closed without throwing; **two golden architecture tests** — one proves `evaluateRisk` still produces the correct decision with `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*` env vars removed and `fetch` replaced with a throwing stub (no network/cloud-credential dependency), the other statically greps the domain module's source for forbidden imports (`node:http`, `node:net`, `node:fs`, `node:dns`, `node:child_process`, `aws-sdk`, `@aws-sdk/`, `snowflake-sdk`) and asserts none are present |
| [`tests/riskEvaluationService.test.mjs`](../../tests/riskEvaluationService.test.mjs) | Full response-contract shape on success; `SYSTEM_NOT_FOUND` for an unregistered id without invoking the domain; exactly one audit event per call with correct `DENIED`/`REVIEW` outcome mapping; no throw when `recordAudit` is omitted; an error thrown by `recordAudit` propagates rather than being swallowed |
| [`tests/localSystemFactsAdapter.test.mjs`](../../tests/localSystemFactsAdapter.test.mjs) | Each of the three fixtures maps to its documented facts; an unknown system id returns `null` rather than fabricated facts |
| [`tests/riskContract.test.mjs`](../../tests/riskContract.test.mjs) | Valid request accepted; missing/non-object/non-string/empty-or-whitespace `systemId` all rejected as `RISK_INVALID_REQUEST` (400) |
| `tests/api.test.mjs` (risk cases) | End-to-end HTTP: `AI-003` → `BLOCKED`; `AI-002` → `REVIEW_REQUIRED`; `AI-001` → the full contract shape; unknown id → 404; missing `systemId` → 400 without fabricating a decision; exactly one audit event per call |

## 13. Known architectural limitations

- **Three hardcoded fixtures, no real policy source.** `localSystemFactsAdapter.mjs` is the
  entire fact source; there is no external policy/control/legal system behind it.
- **Evidence is not consulted.** `evaluateSystemRisk` never reads `evidence` records. This is
  disclosed in `GAP_REGISTER.md`'s "Critical evidence relationship" finding and in
  `CURRENT_STATE_ARCHITECTURE.md`'s "Governance decision rules | M02" row ("No critical-control or
  evidence status is actually wired into this decision"). CLAUDE.md's "unscanned, expired or
  quarantined evidence inadmissible" invariant is therefore **not yet enforced** anywhere in this
  decision path — an expired evidence record (e.g. the existing `EV-121` fixture) cannot
  improperly support a favorable decision only because nothing currently reads evidence status at
  all, not because an admissibility check exists and passes it.
- **UI badge values are keyed by selected system id, not read from the live API response.** The
  `stages` array in `src/App.tsx` reconstructs gate-badge text from `chosen` using its own string
  literals, which only happen to match the backend fixtures for the three registered systems. A
  future system or fixture change would need the `stages` array updated in lockstep with the
  backend fixtures, or wired to consume the actual `legalGate`/`controlGate`/`authorizationGate`
  response fields, to stay correct.
- **No authentication/authorization on the endpoint.** Any caller can evaluate any registered
  system id.
- **Policy layer is deterministic by design, not partial-by-accident.** Per the Ports & Adapters
  matrix, this is the correct, complete implementation for this phase — not a stand-in for a
  policy engine that was simply not finished.

## 14. Related ADRs

- [ADR-001 — Persistence, Repository Ports & Database Selection](../architecture/adr/ADR-001-persistence-repository-ports.md) —
  status ACCEPTED (architecture direction only, NOT IMPLEMENTED). Names
  `localSystemFactsAdapter.mjs` explicitly as one of the in-memory/local adapters a future
  PostgreSQL-backed repository would replace, behind the *same* `getSystemRiskFacts` port
  signature already proven by this module — recommending Option 2 (PostgreSQL behind the existing
  injected ports) with zero required changes to `server/domain/*` or `server/application/*`.
- The evidence-not-consulted gap is tracked separately under ADR-003 (evidence admissibility),
  referenced in `GAP_REGISTER.md`; this module's own doc set does not restate ADR-003's content.

## 15. Technical extension considerations

A real policy/facts source for this module would need, at minimum:

- A `getSystemRiskFacts` adapter backed by a durable store (per ADR-001's recommended pattern),
  implementing the exact same `(systemId) => {system, facts} | null` signature, so
  `riskEvaluationService` and `evaluateRisk` require no change.
- A defined source of truth for each of the three fact enums (`legalApplicability`,
  `controlStatus`, `authorizationStatus`) — e.g., a real legal/jurisdiction rules table, a control
  test-result feed, and an authorization record store — each capable of returning `UNKNOWN`
  explicitly rather than only ever returning a definitive value, to preserve the fail-closed
  property this domain function already relies on.
- A resolved design for consulting evidence admissibility (expired/quarantined/unscanned) before
  it can safely be wired into this decision, per the deferred ADR-003 evidence-admissibility work
  — connecting evidence into risk authorization without that design is explicitly out of scope per
  the existing gap disposition.
- Authentication/authorization on the route itself, since the current implementation accepts any
  caller for any registered system id.
- If the frontend is to show gate badges that always reflect the live decision (removing the
  limitation in section 13), `src/App.tsx` would need to store the `/api/risk/evaluate` response
  in component state and render `legalGate`/`controlGate`/`authorizationGate` directly, instead of
  deriving `stages` from the selected system id.

Last verified against source: 2026-11-21.
