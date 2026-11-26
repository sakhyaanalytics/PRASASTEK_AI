# Audit Trail — Technical Design

## 1. Component architecture

There is no dedicated Audit Trail component, service, or module. It is one inline render branch
inside the single-file `App` component in [`src/App.tsx`](../../src/App.tsx), gated on
`page==='audit'` ([`src/App.tsx:121`](../../src/App.tsx#L121)). What makes this module
architecturally distinct from the other screens is that it has no producing logic of its own —
it only renders what the shared `recordAudit` port already wrote, and what the client's own
`log()` mirror already appended.

```mermaid
flowchart LR
    subgraph Backend["Backend services — fan-in via recordAudit port"]
        RISK["riskEvaluationService\n(server/index.mjs:33)"]
        AGENT["agentGovernanceService\n(server/index.mjs:35)"]
        RAG["ragQueryService\n(server/index.mjs:36)"]
        APPROVAL["approvalGovernanceService\n(server/index.mjs:38)"]
        MONITOR["monitoringGovernanceService\n(server/index.mjs:40)"]
    end
    LOG["log() closure\n(server/index.mjs:32)\nshared recordAudit port"]
    AUDITARR["audit[] in-memory array\n(server/index.mjs:29)\nGAP-004: resets on restart"]

    RISK -->|recordAudit| LOG
    AGENT -->|recordAudit| LOG
    RAG -->|recordAudit| LOG
    APPROVAL -->|recordAudit| LOG
    MONITOR -->|recordAudit| LOG
    LOG --> AUDITARR

    AUDITARR --> STATE["GET /api/state\n(server/index.mjs:44)"]
    AUDITARR --> EXPORT["GET /api/audit/export\n(server/index.mjs:45)"]

    STATE --> CLIENTAUDIT["audit state in App()\n(src/App.tsx:60)"]
    CLIENTLOG["client log() mirror\n(src/App.tsx:71)\nsource:'local'"] --> CLIENTAUDIT
    CLIENTAUDIT --> TABLE["Audit Trail table\n(src/App.tsx:121)"]
    CLIENTAUDIT --> BLOB["exportAudit() Blob download\n(src/App.tsx:101)\nseparate from GET /api/audit/export"]
```

## 2. Source-code ownership / file paths

| File | Role |
|---|---|
| [`src/App.tsx:3`](../../src/App.tsx#L3) | Import of `classifyAuditSourceLabel` from `stateClient.mjs` |
| [`src/App.tsx:25-31`](../../src/App.tsx#L25-L31) | Comment block explaining `source` provenance semantics |
| [`src/App.tsx:32`](../../src/App.tsx#L32) | `Audit` TypeScript type, including the `source?:'local'\|'api'\|'seed'` field |
| [`src/App.tsx:47-51`](../../src/App.tsx#L47-L51) | `START_AUDIT` — three hardcoded seed rows shown before `/state` resolves |
| [`src/App.tsx:52`](../../src/App.tsx#L52) | `NAV` array entry `['audit','Audit Trail','≡']` |
| [`src/App.tsx:60`](../../src/App.tsx#L60) | `audit`/`setAudit` state hook, initialized to `START_AUDIT` |
| [`src/App.tsx:64`](../../src/App.tsx#L64) | `/state` bootstrap effect — on a classified `'api'` outcome, replaces `audit` with `result.state.audit.map(a=>({...a,source:'api' as const}))` |
| [`src/App.tsx:69-71`](../../src/App.tsx#L69-L71) | Comment + `log()` — the client-side local audit mirror, always tagged `source:'local'` |
| [`src/App.tsx:101`](../../src/App.tsx#L101) | `exportAudit` — client-side `Blob` download |
| [`src/App.tsx:121`](../../src/App.tsx#L121) | `page==='audit'` render block (ledger table + export button) |
| [`src/stateClient.mjs:114-119`](../../src/stateClient.mjs#L114-L119) | `classifyAuditSourceLabel` |
| [`server/index.mjs:29`](../../server/index.mjs#L29) | `audit` array initialization with its two seed events |
| [`server/index.mjs:30`](../../server/index.mjs#L30) | `let counter=4100` — shared id counter |
| [`server/index.mjs:32`](../../server/index.mjs#L32) | `log()` closure — the shared `recordAudit` port implementation |
| [`server/index.mjs:33,35,36,38,40`](../../server/index.mjs#L33) | The five application services each wired with `recordAudit:log` |
| [`server/index.mjs:44`](../../server/index.mjs#L44) | `GET /api/state` route |
| [`server/index.mjs:45`](../../server/index.mjs#L45) | `GET /api/audit/export` route |

**Verified drift note:** [`GAP_REGISTER.md`](../../GAP_REGISTER.md)'s GAP-004 row cites
`server/index.mjs:14-18` for the in-memory state variables; in the current worktree, lines 14-18
are import statements, and the `audit` array/counter/log closure are at lines 29/30/32
respectively. This is a citation drift in the register (the same kind of one-line drift already
disclosed for GAP-002 in `docs/03-ai-registry/technical-design.md`), not a behavior difference —
the underlying fact (in-memory, resets on restart) is unchanged and independently verified here.

## 3. Frontend component structure

No separate `AuditTrail`/`Ledger` component exists — everything is inline JSX inside `App()`.
Relevant state (declared in the single `useState` chain at
[`src/App.tsx:60`](../../src/App.tsx#L60)):

| Hook | Type | Purpose |
|---|---|---|
| `audit` | `Audit[]` | The in-memory event list rendered by this screen, and read by the Overview "Live governance activity" panel ([`src/App.tsx:108`](../../src/App.tsx#L108)) and the "Denied policy actions" KPI ([`src/App.tsx:76`](../../src/App.tsx#L76)) |

Rendering ([`src/App.tsx:121`](../../src/App.tsx#L121)):
```tsx
{audit.map((a,i)=><tr key={a.id+'-'+i}>
  <td className="cc-id">{a.id}</td>
  <td><b>{a.description}</b><small>{a.type} · demo-policy-v1 · {classifyAuditSourceLabel(a.source)}</small></td>
  <td><Badge value={a.outcome==='DENIED'?'Denied':a.outcome==='ALLOWED'?'Allowed':'Info'}/></td>
  <td>{formatTime(a.at)}</td>
</tr>)}
```
The export button calls `exportAudit` directly:
```tsx
button('↓ Export synthetic JSON', exportAudit, 'primary')
```

## 4. Backend routes and API contract

Two read-only `GET` routes back this screen; both are documented authoritatively in
[API_CONTRACTS.md](../architecture/API_CONTRACTS.md) and not duplicated here:

- [API_CONTRACTS.md §2 — `GET /api/state`](../architecture/API_CONTRACTS.md#2-get-apistate) —
  the full governance snapshot, including the `audit` field consumed by this screen's bootstrap.
- [API_CONTRACTS.md §3 — `GET /api/audit/export`](../architecture/API_CONTRACTS.md#3-get-apiauditexport) —
  the backend's own synthetic "export," returned inline as JSON with an explicit `warning` field.

**The UI's "Export synthetic JSON" button does not call `GET /api/audit/export`.** `exportAudit`
([`src/App.tsx:101`](../../src/App.tsx#L101)) builds its own payload entirely client-side from
state already held in `App()` (`systems`, `evidence`, `audit`, `approvalStatus`) and its own
separate `warning` string — see section 6 for both payload shapes side by side. These are two
independent, non-interacting "export" code paths that happen to express the same disclosure.

## 5. Domain services and business rules

None exist for this module, by design. Unlike Risk, RAG, Agent, Approval, and Monitoring (each
of which has a domain/application/adapter extraction per the P01-T04 foundation work and
[ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md)), audit recording is a
cross-cutting **port**, not a domain of its own — it has no decision logic, only a record-keeping
function (`log()`) consumed by five other domains' application services. There is nothing to
extract into a sixth domain module because there is no decision made here.

## 6. Data models

**Frontend type** ([`src/App.tsx:32`](../../src/App.tsx#L32)):
```ts
type Audit = {
  id: string; type: string; description: string; outcome: string; at: string;
  source?: 'local' | 'api' | 'seed';
};
```
The `source` field's purpose is fully explained in the comment at
[`src/App.tsx:25-31`](../../src/App.tsx#L25-L31) (quoted in full in
[functional-guide.md §6](./functional-guide.md#6-field-and-status-meanings)).

**Backend event shape** (constructed by `log()`, [`server/index.mjs:32`](../../server/index.mjs#L32)):
```js
{ id: `EVT-${++counter}`, type, description, outcome, at: new Date().toISOString() }
```
Note the backend shape has **no `source` field** — provenance tagging (`'api'`) is applied only
on the frontend, when the `/state` bootstrap effect maps the response
([`src/App.tsx:64`](../../src/App.tsx#L64): `result.state.audit.map(a=>({...a,source:'api' as const}))`).

**Two distinct export payload shapes** exist, confirming they are separate mechanisms (section 4):

| | Backend `GET /api/audit/export` | UI `exportAudit` Blob |
|---|---|---|
| `warning` text | `"Synthetic demonstration; not a compliance certification or immutable audit log"` | `'Synthetic UI demonstration; not legal compliance evidence'` |
| Fields | `warning`, `generatedAt`, `systems`, `evidence`, `audit` | `warning`, `generatedAt`, `systems`, `evidence`, `audit`, `approvalStatus` |
| Source | [server/index.mjs:45](../../server/index.mjs#L45) | [`src/App.tsx:101`](../../src/App.tsx#L101) |

No `.d.mts`/JSDoc response type exists for `GET /api/audit/export` — it is a literal inline
object in `server/index.mjs`, per [API_CONTRACTS.md's endpoint-type table](../architecture/API_CONTRACTS.md).

## 7. Persistence

**None — in-memory only (GAP-004, full detail).** The backend `audit` array
([`server/index.mjs:29`](../../server/index.mjs#L29)) is a plain module-level JavaScript array,
mutated in place by `log()`'s `.unshift(...)` call. There is:

- **No database.** Nothing is written to PostgreSQL, a file, or any store outside process memory.
- **A restart resets state to defaults.** Every server restart replaces `audit` with exactly the
  two hardcoded seed events at [`server/index.mjs:29`](../../server/index.mjs#L29) — any event
  written since the last restart is permanently lost.
- **No multi-instance consistency.** Running two API processes behind a load balancer would give
  each caller a different, diverging audit history, since each process holds its own in-memory
  array.
- **No retention policy.** The array grows unbounded for the lifetime of the process (most
  visibly from repeated `MONITOR` triggers, which have no idempotency guard).

This is tracked as **GAP-004** in [GAP_REGISTER.md](../../GAP_REGISTER.md) ("Backend
persistence... All governance state resets on server restart; no multi-instance consistency; not
suitable beyond single-process demo"). The frontend's React `audit` state is likewise a plain
in-memory array, lost on page reload (replaced by `START_AUDIT` seed rows until `/state`
resolves again) or lost entirely on tab close.

## 8. Ports and adapters

The `recordAudit` port is the audit mechanism's one architectural seam. Per
[CURRENT_STATE_ARCHITECTURE.md's Ports & Adapters matrix](../architecture/CURRENT_STATE_ARCHITECTURE.md),
"Audit recording" row:

> "**IMPLEMENTED as an injected port, not durable or atomic.** A real, consistently injected
> `recordAudit` port is used by every one of the five application services (backed by the
> `log()` closure in `server/index.mjs`). The adapter is in-memory and non-durable (see
> GAP-004); the ordering relative to each port's primary state write is not atomic (see
> GAP-007/GAP-008/Section M). The port itself is a genuine, working seam — not an
> enterprise-grade (signed/durable, transactional) implementation."

Each of the five consuming services receives `recordAudit:log` as a constructor argument
([server/index.mjs:33](../../server/index.mjs#L33) risk,
[:35](../../server/index.mjs#L35) agent,
[:36](../../server/index.mjs#L36) RAG,
[:38](../../server/index.mjs#L38) approval,
[:40](../../server/index.mjs#L40) monitoring) rather than importing `log` directly — this is what
makes it a genuine injected port (each service is unit-tested with a swapped audit-recording
test double) rather than a shared global function call.

## 9. Auth/authz behavior

None. Both `GET /api/state` and `GET /api/audit/export` have no authorization assumptions —
confirmed in [API_CONTRACTS.md's endpoint index](../architecture/API_CONTRACTS.md#endpoint-index)
("Auth assumption: None" for both). Any caller, with no identity, token, or session, can read
the full audit history or trigger the backend's synthetic export. The frontend persona selector
does not gate any action on this screen (section 3).

## 10. Error handling

None specific to these two `GET` routes. Both are unconditional reads with a fixed `200`
response and no request body parsing — there is no validation path, and no documented error
status specific to either route (see [API_CONTRACTS.md §2](../architecture/API_CONTRACTS.md#2-get-apistate)
and [§3](../architecture/API_CONTRACTS.md#3-get-apiauditexport), both: "Error statuses: none
specific to this route"). The only failure path reachable from this screen is the shared
`/state` bootstrap at [`src/App.tsx:64`](../../src/App.tsx#L64) — if it fails, the seed rows
remain displayed rather than being replaced (see
[functional-guide.md §9](./functional-guide.md#9-error-empty-and-exception-states)).

## 11. Audit behavior

**This module is the audit mechanism itself**, so "audit behavior" here describes how events are
produced, not how this screen reacts to them.

**Id-counter scheme.** `let counter=4100` ([server/index.mjs:30](../../server/index.mjs#L30)) is
incremented every time `log()` writes an event: `id: \`EVT-${++counter}\``
([server/index.mjs:32](../../server/index.mjs#L32)). This counter is **shared cosmetically with
the Agent Actions module's decision-id generator** — `generateDecisionId:()=>\`DEC-${++counter}\``
([server/index.mjs:35](../../server/index.mjs#L35)) — meaning an `EVT-` audit id and a `DEC-`
agent decision id can be numerically adjacent or interleaved depending on call order, purely
because they draw from the same counter variable. This has no functional consequence (the
`EVT-`/`DEC-` prefixes keep the two id spaces visually distinct) but is worth knowing before
relying on numeric id ordering as a sequence guarantee.

**Cross-cutting atomicity risk (GAP-007 / GAP-008 / Section M).** Three of the five services that
write audit events via this port pair that write with a primary state write, with no
transactional guarantee between the two:

| Service | Order | GAP reference |
|---|---|---|
| `approvalGovernanceService.submitApprovalReview` | state write (`setApprovalStatus`), then audit write | GAP-007 |
| `monitoringGovernanceService.triggerMonitoringReview` | state write (`setAlertRaised`), then audit write | GAP-008 |
| `agentGovernanceService.proposeMockAction` | state write (`setPending`), then audit write (same direction as GAP-007/008) | Section M |
| `agentGovernanceService.resolvePendingAction` | audit write, then state write (clear pending) — the **inverse** order | Section M |

If the audit-recording port throws after the paired state write already succeeded (or, for
`resolvePendingAction`, if the state-clearing step fails after the audit write already
succeeded), the two records diverge: a state change with no corresponding audit entry, or a
resolved-looking audit entry with a pending action still stuck. Audit recording is the common
element across all three findings — it is the same architectural root cause
(two independently-injectable ports, called in sequence, with no atomicity guarantee) surfacing
in three different services. Full per-module detail, including the specific unit tests that
verify each failure mode, lives in each module's own docs and in
[GAP_REGISTER.md](../../GAP_REGISTER.md) Sections L and M — it is not re-derived here. See:

- [Approval Inbox](../06-approval-inbox/README.md) for GAP-007.
- Monitoring for GAP-008 (no dedicated docs folder exists yet; see
  [CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md)).
- [Agent Actions](../08-agent-actions/README.md) for the Section M extension (both directions).

The proposed fix for all three is [ADR-008](../architecture/adr/ADR-008-state-audit-atomicity.md)
(section 14).

## 12. Relevant tests

No dedicated audit-export test file exists. What was actually found, searched directly in
`tests/`:

- [`tests/api.test.mjs`](../../tests/api.test.mjs) — `'risk evaluation records exactly one audit
  event per call'` (asserts `audit.length` grows by one via `/state` before/after a risk call)
  and `'monitoring and audit export'` (asserts `(await req('/monitor/trigger', {})).body.alertRaised === true`
  and `(await req('/audit/export')).body.audit.length > 2` — the only direct assertion against
  `GET /api/audit/export`'s response in this codebase).
- [`tests/stateClient.test.mjs`](../../tests/stateClient.test.mjs) — tests `classifyAuditSourceLabel`
  directly: distinct labels for `'api'`, `'local'`, `'seed'`, and that an undefined/unrecognized
  value gets its own "Unspecified or unverified record source" label, never silently reclassified
  as `'seed'`. Also tests `isStateResponse` rejecting a non-array `audit` field.
- [`tests/App.test.tsx`](../../tests/App.test.tsx) — includes "Audit Trail" in a full nine-screen
  navigation assertion; no dedicated audit-table or export-button test beyond that navigation
  check was found.
- Every per-module backend test file (`tests/riskEvaluationService.test.mjs`,
  `tests/approvalGovernanceService.test.mjs`, `tests/monitoringGovernanceService.test.mjs`,
  `tests/agentGovernanceService.test.mjs`, `tests/ragQueryService.test.mjs`) includes a test
  asserting its own service's `recordAudit` call — these exercise the shared port from each
  producer's side, not from this module's own test suite.

No test exercises the UI's "Export synthetic JSON" button (`exportAudit`) directly.

## 13. Known architectural limitations

- **GAP-004 (full).** No database; resets on restart; no multi-instance consistency; not
  tamper-evident; no retention policy (section 7).
- **Not atomic with the writes it records** — GAP-007, GAP-008, Section M (section 11).
- **Two independent, non-interacting "export" mechanisms** (backend JSON route vs. client Blob
  download) that happen to express the same disclosure differently — not a shared implementation
  (section 4, section 6).
- **No `.d.mts`/typed response contract for `GET /api/audit/export`** — a literal object in
  `server/index.mjs`, per [API_CONTRACTS.md](../architecture/API_CONTRACTS.md)'s endpoint-type
  table.
- **Shared, cosmetic id counter with Agent Actions' decision ids** (section 11) — not a
  functional defect, but a coupling worth knowing before changing either id scheme.
- **No authentication or authorization on either read route** (section 9).

## 14. Related ADRs

- [ADR-001 — Persistence, Repository Ports & Database Selection](../architecture/adr/ADR-001-persistence-repository-ports.md).
  **Status: ACCEPTED — architecture direction only; NOT IMPLEMENTED.** Proposes PostgreSQL behind
  the existing injected ports — including `recordAudit`, explicitly named among the ports the
  ADR lists ("The `log()` closure in `server/index.mjs` (in-memory audit array)") — as new
  adapter modules, with zero changes to domain/application code. This is the direct remedy for
  GAP-004 as applied to audit specifically. Not implemented: no Postgres adapter exists for
  audit or any other port today.
- [ADR-008 — State/Audit Transactional Consistency](../architecture/adr/ADR-008-state-audit-atomicity.md).
  **Status: ACCEPTED — architecture direction only; NOT IMPLEMENTED; hard-sequenced behind
  ADR-001.** Proposes wrapping each affected service's primary state write and its audit write in
  one real database transaction (so both commit or neither does), rather than reordering the two
  calls (explicitly rejected as "only a relocation of the same underlying risk"). Targets
  `approvalGovernanceService`, `monitoringGovernanceService`, and `agentGovernanceService`
  together, as one remediation covering GAP-007, GAP-008, and the Section M extension. Not
  implemented: this fix cannot be built against today's in-memory adapters and is not attempted
  until ADR-001 lands.

## 15. Technical extension considerations (backlog, not a commitment)

A durable, tamper-evident, signed audit ledger — the enterprise-grade version of this module —
would need, at minimum:

- **Append-only storage.** A PostgreSQL table (or equivalent) that the application layer can
  only `INSERT` into, never `UPDATE`/`DELETE`, consistent with ADR-001's proposed
  PostgreSQL-behind-ports direction.
- **Cryptographic chaining or WORM storage.** Either a hash-chain (each event's hash includes
  the previous event's hash, so any retroactive edit is detectable) or genuinely
  write-once-read-many storage (e.g. an S3 Object Lock-backed sink), to make tampering provable,
  not merely discouraged by access control.
- **A real transactional write** for each producing service's state-plus-audit pair, per
  ADR-008's proposed direction — this closes the GAP-007/GAP-008/Section M partial-write window.
- **A retention policy.** An explicit, documented minimum retention period (and, if applicable,
  a maximum/anonymization policy), rather than today's unbounded in-memory growth with no policy
  at all.
- **A real export/signing mechanism.** Generating an actual file artifact (not an inline JSON
  response or an in-browser `Blob`), optionally signed or notarized, so a downloaded export can
  itself be verified against the ledger it claims to represent.

None of this exists today, and this section is a backlog direction, not a promise of a
committed delivery date — both ADR-001 and ADR-008 are explicitly "architecture direction only,"
and ADR-008 is itself sequenced behind ADR-001.

---
Last verified against source: 2026-11-21.
