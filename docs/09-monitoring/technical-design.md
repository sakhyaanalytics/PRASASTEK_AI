# Monitoring — Technical Design

## 1. Component architecture

```mermaid
flowchart LR
    UI["src/App.tsx\npage==='monitoring'\ntrigger()"] -->|POST /api/monitor/trigger| Route["server/index.mjs\nroute handler"]
    Route --> Contract["monitorContract.mjs\nvalidateMonitorTriggerRequest\n(always ok:true)"]
    Route --> Service["monitoringGovernanceService.mjs\ntriggerMonitoringReview()"]
    Service --> Domain["monitoringAuthorization.mjs\nevaluateMonitoringTrigger()"]
    Service --> StatePort["inMemoryAlertStateStore.mjs\nsetAlertRaised(true)"]
    Service --> AuditPort["log() in server/index.mjs\n(recordAudit port)"]
```

This is the P01-T04-S5 / RN04 vertical slice: a pre-existing inline handler
(`alertRaised=true; log(...)`) extracted into domain → application → adapter layers, with the
contract layer formalizing the pre-existing always-accept behavior rather than introducing new
validation.

## 2. Source-code ownership / file paths

| File | Role |
|---|---|
| [`server/domain/monitoringAuthorization.mjs:44-49`](../../server/domain/monitoringAuthorization.mjs#L44-L49) | `evaluateMonitoringTrigger` — pure decision function |
| [`server/domain/monitoringAuthorization.mjs:27-29`](../../server/domain/monitoringAuthorization.mjs#L27-L29) | `MONITORING_REJECTION.INVALID_TRIGGER_REQUEST` constant |
| [`server/domain/monitoringAuthorization.mjs:31`](../../server/domain/monitoringAuthorization.mjs#L31) | `MONITOR_ALERT_DESCRIPTION` fixed response text |
| [`server/application/monitoringGovernanceService.mjs:29-49`](../../server/application/monitoringGovernanceService.mjs#L29-L49) | `createMonitoringGovernanceService` / `triggerMonitoringReview` |
| [`server/adapters/inMemoryAlertStateStore.mjs:13-22`](../../server/adapters/inMemoryAlertStateStore.mjs#L13-L22) | `createInMemoryAlertStateStore` — single boolean adapter |
| [`server/contracts/monitorContract.mjs:12`](../../server/contracts/monitorContract.mjs#L12) | `MONITOR_ERROR_CATALOG` — intentionally empty |
| [`server/contracts/monitorContract.mjs:17-19`](../../server/contracts/monitorContract.mjs#L17-L19) | `validateMonitorTriggerRequest` — always returns `{ok:true}` |
| [`server/index.mjs:18-20`](../../server/index.mjs#L18-L20) | Monitoring-related imports |
| [`server/index.mjs:39`](../../server/index.mjs#L39) | `alertStateStore` instantiation (`createInMemoryAlertStateStore(false)`) |
| [`server/index.mjs:40`](../../server/index.mjs#L40) | `monitoringGovernanceService` instantiation, wiring `log` as `recordAudit` |
| [`server/index.mjs:32`](../../server/index.mjs#L32) | `log(type, description, outcome)` — the shared in-memory audit adapter used as `recordAudit` |
| [`server/index.mjs:75`](../../server/index.mjs#L75) | `POST /api/monitor/trigger` route handler |
| [`src/App.tsx:52`](../../src/App.tsx#L52) | `NAV` entry `['monitoring','Monitoring','⌁']` |
| [`src/App.tsx:60`](../../src/App.tsx#L60) | `monitorBusy`, `monitorError`, `alert` state hooks declared |
| [`src/App.tsx:61`](../../src/App.tsx#L61) | `monitorLock` ref (re-entrancy guard) |
| [`src/App.tsx:100`](../../src/App.tsx#L100) | `trigger()` — calls `/monitor/trigger`, classifies the outcome, updates `alert`/audit/toast |
| [`src/App.tsx:109`](../../src/App.tsx#L109) | Guided-walkthrough scene `06`, "Continuous assurance" |
| [`src/App.tsx:120`](../../src/App.tsx#L120) | `page==='monitoring'` render block: heading, button, mini-KPI row, two hardcoded alert rows, conditional third alert row, banner |
| [`src/monitorClient.mjs`](../../src/monitorClient.mjs) | `isMonitorTriggerResponse`, `classifyMonitorOutcome` — frontend response validation |
| [`src/monitorClient.d.mts`](../../src/monitorClient.d.mts) | `MonitorTriggerResponse`, `MonitorOutcome` type declarations |

## 3. Frontend component structure

No dedicated `Monitoring` component exists — it is one inline render branch inside the
single-file `App` component, gated on `page==='monitoring'`
([`src/App.tsx:120`](../../src/App.tsx#L120)). Relevant state (declared in the single `useState`
chain at [`src/App.tsx:60`](../../src/App.tsx#L60)):

| Hook | Type | Purpose |
|---|---|---|
| `alert` | `boolean` | Drives the conditional third alert row, the "Open signals" KPI (`02`→`03`), and the header bell badge count (`2`→`3`) |
| `monitorBusy` | `boolean` | Disables the button and shows "Simulating…" while the request is in flight |
| `monitorError` | `string` | Holds the classified failure message, shown in an `cc-info-strip` banner |

`monitorLock` (a `useRef(false)`, [`src/App.tsx:61`](../../src/App.tsx#L61)) prevents a second
`trigger()` call from starting while one is already in flight — it does not prevent two
*sequential, completed* calls from both succeeding.

## 4. Backend routes and API contract

This module exposes exactly one route: `POST /api/monitor/trigger`. The full request/response
contract — including the unconditional-trigger behavior, the `null`-body tolerance unique among
the five POST routes, and the no-reset-to-false behavior — is documented authoritatively in
[API_CONTRACTS.md, section 9 — `POST /api/monitor/trigger`](../architecture/API_CONTRACTS.md#9-post-apimonitortrigger)
and is **not duplicated here**.

## 5. Domain services and business rules

`evaluateMonitoringTrigger` ([`server/domain/monitoringAuthorization.mjs:44-49`](../../server/domain/monitoringAuthorization.mjs#L44-L49))
is a pure function with one real branch:

```js
export function evaluateMonitoringTrigger(facts) {
  if (facts?.triggerRequested !== true) {
    return { ok: false, rejection: MONITORING_REJECTION.INVALID_TRIGGER_REQUEST };
  }
  return { ok: true, alertRaised: true, description: MONITOR_ALERT_DESCRIPTION };
}
```

**The `ok: false` fail-closed branch is currently unreachable via the HTTP contract.** The
application service always calls `evaluateMonitoringTrigger({ triggerRequested: true })`
verbatim ([`server/application/monitoringGovernanceService.mjs:38`](../../server/application/monitoringGovernanceService.mjs#L38)),
and `validateMonitorTriggerRequest` never produces a field that could make this fact false or
missing. This is a real, deliberate design detail worth preserving for future extension — if a
future caller (a real telemetry integration, see Section 15) supplies `triggerRequested` as
anything other than literal `true`, the domain layer already fails closed rather than silently
raising an alert. It is documented in the module's own header comment
([`server/domain/monitoringAuthorization.mjs:15-21`](../../server/domain/monitoringAuthorization.mjs#L15-L21))
as intentional, not dead code left by mistake.

No other business rule, threshold, or comparison exists anywhere in this slice.

## 6. Data models

**Domain outcome** (`MonitoringTriggerOutcome`, JSDoc typedef at
[`server/domain/monitoringAuthorization.mjs:34-38`](../../server/domain/monitoringAuthorization.mjs#L34-L38)):
```ts
type MonitoringTriggerFacts = { triggerRequested: unknown };
type MonitoringTriggerSuccess = { ok: true; alertRaised: true; description: string };
type MonitoringTriggerRejected = { ok: false; rejection: 'INVALID_TRIGGER_REQUEST' };
```

**HTTP response** (`MonitorTriggerResponse`, [`src/monitorClient.d.mts:3-6`](../../src/monitorClient.d.mts#L3-L6)):
```ts
interface MonitorTriggerResponse {
  alertRaised: true;
  description: string;
}
```
This is the one POST route's response DTO with no corresponding request DTO — there is nothing to
type on the request side, because no field is ever read from it (Section 4; see
API_CONTRACTS.md §9).

## 7. Persistence behavior

**None.** `createInMemoryAlertStateStore` ([`server/adapters/inMemoryAlertStateStore.mjs:13-22`](../../server/adapters/inMemoryAlertStateStore.mjs#L13-L22))
holds a single `let alertRaised` closure variable, defaulted to `false` at
[`server/index.mjs:39`](../../server/index.mjs#L39). Nothing is written to a database, file, or
any external store. A server process restart resets `alertRaised` to `false` — this is the only
way it is ever reset in the current codebase; **no code path inside a running process ever sets
it back to `false`.**

## 8. Ports and adapters

| Port | Shape | Adapter (current) |
|---|---|---|
| Alert-state read | `getAlertRaised: () => boolean` | `inMemoryAlertStateStore.mjs` closure read |
| Alert-state write | `setAlertRaised: (next: boolean) => void` | `inMemoryAlertStateStore.mjs` closure write |
| Audit recording | `recordAudit?: (type, description, outcome?) => unknown` | `log()` in `server/index.mjs:32`, shared across every governance service in this backend |

Both ports are injected into `createMonitoringGovernanceService`
([`server/application/monitoringGovernanceService.mjs:29`](../../server/application/monitoringGovernanceService.mjs#L29)),
keeping the domain layer free of any HTTP, storage, or audit-sink dependency. `recordAudit` is
called with the optional-chaining operator (`recordAudit?.(...)`,
[`server/application/monitoringGovernanceService.mjs:44`](../../server/application/monitoringGovernanceService.mjs#L44)),
so a caller may omit it entirely without the service throwing (verified by
`tests/monitoringGovernanceService.test.mjs`, "recordAudit is optional and omitting it does not
throw").

## 9. Auth/authz behavior

**None at all.** No role check, session, token, or identity binding exists anywhere in this
route, service, or domain function — any caller that can reach `POST /api/monitor/trigger` can
raise the alert and write an audit event. The frontend's persona picker does not gate the
"Simulate model change" button for any of the four personas.

## 10. Error handling

`MONITOR_ERROR_CATALOG` is **intentionally empty** —
[`server/contracts/monitorContract.mjs:12`](../../server/contracts/monitorContract.mjs#L12):
```js
export const MONITOR_ERROR_CATALOG = Object.freeze({});
```
This is not an oversight: the module's header comment states it directly — "`MONITOR_ERROR_CATALOG`
is empty because no request-level rejection existed before this slice and none is introduced by
it" ([`server/contracts/monitorContract.mjs:6-9`](../../server/contracts/monitorContract.mjs#L6-L9)).
The only error path reachable for this route is the shared upstream body-parsing failure (`400
{"error":"Invalid request body"}` for genuinely malformed JSON), which occurs in
[`server/index.mjs`](../../server/index.mjs) before this route's own logic ever runs — see
API_CONTRACTS.md §9 and §Shared HTTP-level error handling.

## 11. Audit behavior

Exactly one `MONITOR` audit event is written per successful call, via
`recordAudit?.('MONITOR', 'Material model/configuration change detected', 'REVIEW')`
([`server/application/monitoringGovernanceService.mjs:44`](../../server/application/monitoringGovernanceService.mjs#L44)).
This text is a separate fixed literal from the HTTP response's `description` field — both are
preserved exactly and never computed. Repeat triggers append a new, identical-shaped event every
time, unbounded — there is no deduplication or rate limit (verified by
`tests/monitoringGovernanceService.test.mjs`, "a repeat trigger call sets alert state again and
records another audit event each time").

## 12. Audit behavior and GAP-008 in full detail

`triggerMonitoringReview` preserves the pre-extraction operation order **exactly**:

```js
// server/application/monitoringGovernanceService.mjs:43-44
setAlertRaised(true);
recordAudit?.('MONITOR', 'Material model/configuration change detected', 'REVIEW');
```

**State is written before audit, with no transactional wrapping between the two calls.** If the
`recordAudit` port throws after `setAlertRaised(true)` has already succeeded, `alertRaised` is
left `true` with **no corresponding audit event** — a governance-relevant state change that the
audit trail does not reflect. This is tracked as **GAP-008** in
[`GAP_REGISTER.md`, Section L](../../GAP_REGISTER.md) (same root cause and direction as GAP-007
in the Approval Inbox service) and its status is confirmed in
[`GAP_REGISTER.md`, Section O](../../GAP_REGISTER.md): "Both **retain OPEN status**... accepted
deferral of both for P01-T04 foundation closure... not a reclassification of either as resolved."

**Regression test proving the partial-failure scenario:**
[`tests/monitoringGovernanceService.test.mjs`](../../tests/monitoringGovernanceService.test.mjs#L89-L102),
"no fabricated success is produced when the audit-recording port throws":
```js
test('no fabricated success is produced when the audit-recording port throws (alert state was already set, but the thrown error still propagates rather than resolving to a swallowed success)', () => {
  let alertRaised = false;
  const service = createMonitoringGovernanceService({
    getAlertRaised: () => alertRaised,
    setAlertRaised: (next) => { alertRaised = next; },
    recordAudit: () => { throw new Error('simulated audit failure'); },
  });
  assert.throws(() => service.triggerMonitoringReview(), /simulated audit failure/);
  assert.equal(alertRaised, true, 'documents the existing partial-state risk: alert state is set before audit recording is attempted');
});
```
This test proves two things at once: (1) the service never fabricates a success response when a
port throws — the error propagates to the caller rather than being swallowed; and (2)
`alertRaised` is nonetheless left `true` before that throw, which is exactly GAP-008's partial-
failure window. A companion test at the same file's lines 74-87 confirms the opposite case (a
throw in `setAlertRaised` itself) records zero audit events, since that failure happens before
any state mutation.

**Disposition:** OPEN, owner-accepted-for-deferral, not resolved. No code was changed to fix the
ordering by any P01-T04 slice or later documentation task — see Section 14 below for the proposed
(not implemented) remediation path.

## 13. Relevant tests

| File | What it proves |
|---|---|
| [`tests/monitorApi.test.mjs`](../../tests/monitorApi.test.mjs) | End-to-end HTTP behavior against a real spawned server: unconditional trigger and fixed response shape; empty/arbitrary/literal-`null` bodies all succeed identically; repeat triggers both keep `alertRaised` true and append a new audit event each time; `GET /api/audit/export` includes the `MONITOR` event; malformed (non-JSON) body still returns the shared 400 |
| [`tests/monitoringAuthorizationDomain.test.mjs`](../../tests/monitoringAuthorizationDomain.test.mjs) | Pure domain-function correctness: the success path; the fail-closed rejection branch for missing/falsy/non-boolean `triggerRequested` (proving it is real, reachable logic even though the HTTP contract never exercises it); determinism; no side effects on a frozen input; a "golden" isolation test with cloud env-vars stripped and `fetch` poisoned to confirm no network/cloud dependency; a static source-text assertion that the module imports no HTTP/network/filesystem/cloud-SDK module |
| [`tests/monitoringGovernanceService.test.mjs`](../../tests/monitoringGovernanceService.test.mjs) | Application-service orchestration: correct state/audit transition on success; repeat-trigger non-idempotency; `recordAudit` is optional; no network dependency; **the GAP-008 partial-failure test (Section 12)**; the companion state-write-failure test (zero audit events when `setAlertRaised` itself throws) |
| [`tests/inMemoryAlertStateStore.test.mjs`](../../tests/inMemoryAlertStateStore.test.mjs) | Adapter correctness: defaults to `false`; accepts an explicit initial value; `setAlertRaised` updates what `getAlertRaised` returns; two independent store instances do not share state |
| [`tests/monitorContract.test.mjs`](../../tests/monitorContract.test.mjs) | Contract correctness: accepts an empty object and any arbitrary body shape (including `null`, arrays, primitives) without inspecting it; `MONITOR_ERROR_CATALOG` is empty and frozen (mutation attempt throws `TypeError`) |

## 14. Known architectural limitations

- **No real change-detection logic exists anywhere** in this repository — the domain, service,
  contract, and adapter layers all formalize a pre-existing "button," not a monitor.
- **Unbounded audit growth on repeat triggers:** every call appends one more `MONITOR` event with
  no cap, deduplication, or rate limit (Section 11).
- **No reset-to-false path:** `alertRaised` can only return to `false` by restarting the server
  process (Section 7) — there is no acknowledge/resolve/clear action anywhere in the product.
- **GAP-008** (Section 12) — state/audit non-atomicity, OPEN, accepted for deferral.
- **No authentication or authorization** on the route or service (Section 9).
- **The domain's fail-closed branch is unreachable** via the current HTTP contract (Section 5) —
  correct and intentional today, but a latent extension point, not a currently-exercised safety
  control.

This matches
[`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s
"5. Monitoring trigger" workflow table and its capability-boundaries table row "Monitoring and
reassessment | M07 (alerts half)": *"No actual change detection of any kind; a button that always
fires"* and *"No automated reassessment exists anywhere; 'governance reassessment required' is a
label, not a performed action; GAP-008."*

## 15. Related ADRs and technical extension considerations

[ADR-008 — State/Audit Transactional Consistency](../architecture/adr/ADR-008-state-audit-atomicity.md)
addresses GAP-007 and GAP-008 together (both services share the identical state-before-audit
ordering and root cause). Its status is **ACCEPTED — OWNER APPROVED (architecture direction
only)**; **NOT IMPLEMENTED**. Summary of its proposed direction:

- **Recommended option:** wrap the state write and the audit write in a real database transaction
  (Option 2 of four considered), so both commit or roll back together — eliminating the partial-
  write window structurally rather than by reordering or adding compensating logic.
- **Hard dependency on [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md):**
  this fix cannot be implemented against the current in-memory adapters at all — a real
  transactional data store must exist first. ADR-001 itself is also architecture-direction-only,
  not implemented.
- **Scope:** all three affected services (`approvalGovernanceService`, `monitoringGovernanceService`,
  `agentGovernanceService`) must be remediated together under one implementation milestone, since
  they share one root cause — fixing monitoring alone was explicitly rejected as an incomplete
  remediation.
- **Rejected alternatives:** reordering to audit-before-state (relocates the risk rather than
  reducing it); compensating actions and an outbox pattern (both deprioritized behind a real
  transaction while state and audit live in the same conceptual store).
- **Acceptance criterion:** GAP-008 is only marked resolved in `GAP_REGISTER.md` once a test
  proves a simulated mid-transaction failure leaves **neither** the alert state **nor** the audit
  record persisted — not when the ADR is merely written or approved.

**What a real telemetry/APM-driven detector would require**, without breaking the existing
audit/alert contract:
- A new adapter (e.g. a webhook receiver, polling job, or event-stream consumer) that observes an
  actual model-registry, configuration-management, or control-status change and translates it
  into the same `{ triggerRequested: true }` fact shape the domain function already expects — no
  change to `evaluateMonitoringTrigger`'s signature would be needed.
- A trustworthy source of "what changed and why" to populate a more specific `description` than
  today's single fixed string, without breaking the existing frontend contract
  (`MonitorTriggerResponse`) that still expects `alertRaised: true` and a `description: string`.
- Making the domain's existing fail-closed branch (Section 5) actually reachable: a real detector
  could legitimately fail to confirm a change (e.g. an ambiguous telemetry signal), and should be
  able to supply `triggerRequested: false` or omit the fact — behavior the domain function already
  handles correctly, today, with zero code change required there.
- The GAP-008 transactional fix (above) landing first or alongside — an automated detector calling
  this path far more frequently than a human clicking a button would make the existing partial-
  failure window materially more likely to be hit in practice, not just a theoretical risk.
- A real reset-to-false path (e.g. tied to confirmation that the reassessment this alert names was
  actually completed) — today's permanent-until-restart behavior (Section 7) is tolerable for a
  manual demo button but not for a system a real detector could trigger repeatedly.

---
Last verified against source: 2026-11-21.
