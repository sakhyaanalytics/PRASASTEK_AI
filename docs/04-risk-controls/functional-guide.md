# Risk & Controls — Functional Guide

## 1. Purpose and business value

Risk & Controls lets a reviewer pick one registered AI system and get a deterministic,
explainable governance decision — eligible for approval, held for review, or blocked — built from
three independently evaluated gates (legal applicability, control assessment, deployment
authorization), rather than a single opaque score. In this demo the decision is produced by a
pure function over three hardcoded synthetic fact sets; it demonstrates the *shape* of a
three-gate governance decision, not a working legal/compliance engine. See
[README.md](./README.md) for why the three gates are kept separate.

## 2. User roles

| Persona (`persona` state) | Label shown in UI | What they can do here |
|---|---|---|
| `grc` | GRC Analyst | Select a system, run/re-run the assessment, read the explanation and control catalogue |
| `owner` | Business Owner | Same read/run access as GRC Analyst |
| `approver` | Independent Approver | Same read/run access; the actual authorization decision is made in the Approval Inbox, not here |
| `auditor` | Auditor (read only) | Same read/run access — this screen has no persona-gated action; everyone can trigger the same call |

Source: `personaLabel` map, [`src/App.tsx:63`](../../src/App.tsx#L63); the `page==='risk'` render
block has no `persona` check of its own.

## 3. Feature overview — the three-gate model

| Gate | UI label | What it represents |
|---|---|---|
| GATE 01 | Legal applicability | Is this use of AI permitted, prohibited, or not yet determined, independent of controls or authorization? |
| GATE 02 | Control assessment | Have the critical controls for this system passed, failed with open findings, or not been assessed? |
| GATE 03 | Deployment authorization | Has an independent human actually authorized this exact system for the demo? |

Each gate is rendered as its own card (`cc-gate`) with a step number, an icon, a name, a one-line
detail, and a status `Badge`. Source: `stages` array,
[`src/App.tsx:106`](../../src/App.tsx#L106); render loop,
[`src/App.tsx:115`](../../src/App.tsx#L115).

**Unverified/important nuance:** the gate badge text is computed client-side from which system id
is currently selected (`chosen`), not read back from the `legalGate`/`controlGate`/
`authorizationGate` fields of the `/api/risk/evaluate` response that `doRisk` receives. For the
three registered demo systems the two happen to agree, because the hardcoded `stages` branches
mirror the hardcoded backend fixtures exactly — but the badge values are not literally driven by
the API response object. This is a UI wiring characteristic worth knowing before extending the
module (see [technical-design.md](./technical-design.md#13-known-architectural-limitations)).

## 4. Navigation and UI actions

| Action | Where | Effect |
|---|---|---|
| System picker | Dropdown next to the page title (`cc-picker`), `page==='risk'` header | Sets `chosen` to the selected system id immediately — this alone changes which gate badges and explanation text are shown, without calling the API |
| "Review →" (from AI Registry table) | `tableSystems`, [`src/App.tsx:105`](../../src/App.tsx#L105) | Calls `doRisk(systemId)`, which sets `chosen`, calls `/api/risk/evaluate`, and navigates to this screen |
| "Re-run deterministic assessment" | Assessment explanation panel, [`src/App.tsx:115`](../../src/App.tsx#L115) | Calls `doRisk(chosen)` again for the currently selected system |
| "Inspect" (control catalogue rows) | Not on this screen — control catalogue rows here are static text with no action | — |

The re-run button and the picker are disabled/interactive independently: changing the picker does
not itself call the API, and the button label switches to "Assessing…" and disables while
`busy` is true (`doRisk`, [`src/App.tsx:77`](../../src/App.tsx#L77)).

## 5. Step-by-step workflow

1. **Select a system.** Either use the dropdown on the Risk & Controls screen, or click
   "Review →" on a row in the AI Registry table. Both set `chosen` to that system's id
   (`AI-001`, `AI-002`, or `AI-003`).
2. **Trigger the assessment.** Clicking "Review →" or "Re-run deterministic assessment" calls
   `doRisk(id)`, which POSTs `{ systemId: id }` to `/api/risk/evaluate`
   ([`src/App.tsx:77`](../../src/App.tsx#L77)).
3. **View the gate states.** The three `GATE 01/02/03` cards render based on the selected system
   id (see the nuance in section 3 above).
4. **Read the assessment explanation.** The "Assessment explanation" panel shows a one-line
   headline and a short paragraph, both selected by `chosen` (not by the API response), under the
   heading "Synthetic rule-based demonstration".
5. **View the control catalogue.** A fixed, illustrative list of four controls
   (`AI-DOC-01`, `RAG-ACL-02`, `AGT-AUTH-01`, `AI-FAIR-03`) with static badges — this list does
   not change with the selected system and is explicitly labeled "Illustrative mapping, not
   compliance certification."
6. **Observe the audit/log side effect.** A successful call logs one `RISK` audit event
   client-side and shows a toast: `"<id> → <decision> (synthetic backend decision)"`. The backend
   also records exactly one `RISK` audit event per call (see
   [technical-design.md](./technical-design.md#11-audit-behavior)).

## 6. Field and status meanings

Read exactly from [`server/domain/riskEvaluation.mjs`](../../server/domain/riskEvaluation.mjs)
(backend decision fields) and from the `stages` array in
[`src/App.tsx:106`](../../src/App.tsx#L106) (UI gate badge text, which uses different string
labels than the backend — see the table below).

| Backend decision field | Possible values | UI badge text shown (by selected system) |
|---|---|---|
| `legalGate` | `CLEARED_FOR_DEMO`, `REQUIRES_LEGAL_REVIEW` | `CLEARED` (AI-001, AI-002) / `HOLD` (AI-003) |
| `controlGate` | `PASSED`, `OPEN_FINDINGS`, `UNKNOWN_FINDINGS`, `BLOCKED` | `PASSED` (AI-001) / `OPEN FINDINGS` (AI-002) / `BLOCKED` (AI-003) |
| `authorizationGate` | `APPROVED_DEMO`, `NOT_AUTHORIZED` | `APPROVED` (AI-001) / `NOT AUTHORIZED` (AI-002, AI-003) |
| `decision` (overall) | `ELIGIBLE_FOR_APPROVAL`, `REVIEW_REQUIRED`, `BLOCKED` | Not rendered as its own badge; reflected in the audit log entry and toast text |
| `policyVersion` | Always the literal `'demo-v1'` | Not shown on this screen |

The UI badge strings (`CLEARED`/`HOLD`, `PASSED`/`OPEN FINDINGS`/`BLOCKED`,
`APPROVED`/`NOT AUTHORIZED`) are spelled slightly differently from the backend's own gate value
names (e.g. `CLEARED_FOR_DEMO` vs. `CLEARED`) because the `stages` array constructs its own
display strings per selected system id rather than formatting the API response fields directly.

## 7. Business rules and validation

**Gate precedence** (from [`server/domain/riskEvaluation.mjs:60-66`](../../server/domain/riskEvaluation.mjs#L60-L66), verified against `tests/riskEvaluationDomain.test.mjs`):

1. A **prohibited** legal applicability blocks the system outright (`decision: BLOCKED`),
   regardless of control status or existing authorization. This is a precedence rule, not part of
   an aggregate score — it is checked and returned before any other fact is even considered.
2. Otherwise, the overall decision is `ELIGIBLE_FOR_APPROVAL` only if legal applicability is
   `PERMITTED` **and** control status is `PASSED` **and** authorization status is `AUTHORIZED`.
3. Any other combination (an unknown fact, or a failing-but-not-prohibited fact) resolves to
   `REVIEW_REQUIRED` — **never** silently to approval. This is the fail-closed invariant: missing
   or unknown information is treated as "needs a human to look at this," not as a pass.

Request validation ([`server/contracts/riskContract.mjs`](../../server/contracts/riskContract.mjs)):
`systemId` is required, must be a string, and must be non-empty after trimming whitespace — a
request failing this check never reaches the domain decision logic at all.

## 8. Governance decisions and approval rules

This module only **evaluates and explains** risk; it does not grant deployment authorization.
Even when a system's decision is `ELIGIBLE_FOR_APPROVAL`, no state changes anywhere else in the
system as a result of calling `/api/risk/evaluate` — `systems`, `evidence`, `approvalStatus`, and
`alertRaised` are all untouched (pure, stateless decision over fixed facts). The actual human,
accountable authorization step is a separate workflow in the
[Approval Inbox](../06-approval-inbox/README.md), gated to the `approver` persona there — see that
module's docs for the authorization UI and rules. Risk & Controls and Approval Inbox are
intentionally separate concerns: one explains risk, the other grants authorization.

## 9. Error, empty, and exception states

| Condition | What the user sees | Source |
|---|---|---|
| Request succeeds | Three gate badges update for the selected system; a success toast appears | `doRisk`, [`src/App.tsx:77`](../../src/App.tsx#L77) |
| Backend returns `400` (malformed request) or `404` (unknown system) | A red alert strip above the gates: `⚠ <message>` (`riskError`, set from `classifyRiskOutcome`'s failure message) | [`src/riskClient.mjs`](../../src/riskClient.mjs), `page==='risk'` render block |
| Network failure (fetch throws) | Same alert strip pattern, message: "Could not reach the risk assessment service. No risk decision was recorded." | [`src/riskClient.mjs:51-55`](../../src/riskClient.mjs#L51-L55) |
| Malformed/unexpected success payload | Same alert strip pattern, message: "The risk service returned an unexpected response. No risk decision was recorded." | [`src/riskClient.mjs:39-44`](../../src/riskClient.mjs#L39-L44) |
| Request in flight | "Re-run deterministic assessment" button shows "Assessing…" and is disabled; the "Review →" button in the AI Registry table for the in-flight system also shows "Assessing…" | `busy` state, [`src/App.tsx:77`](../../src/App.tsx#L77) |
| No system selected | Not reachable — `chosen` always defaults to `'AI-001'` and the picker always has a value | [`src/App.tsx:60`](../../src/App.tsx#L60) |

A concurrent second click while a request is in flight is ignored via a ref-based lock
(`riskLock`, [`src/App.tsx:61`](../../src/App.tsx#L61)) — it does not queue or cancel the first
request.

## 10. Realistic synthetic examples

| System id | Name | Legal | Control | Authorization | Overall decision |
|---|---|---|---|---|---|
| `AI-001` | Customer Support RAG | Permitted | Passed | Authorized | `ELIGIBLE_FOR_APPROVAL` |
| `AI-002` | Claims Decision Agent | Permitted | Deficient | Not authorized | `REVIEW_REQUIRED` |
| `AI-003` | HR Screening Copilot | Prohibited | Unknown | Unknown | `BLOCKED` |

Source: [`server/adapters/localSystemFactsAdapter.mjs`](../../server/adapters/localSystemFactsAdapter.mjs),
confirmed by `tests/localSystemFactsAdapter.test.mjs` and the end-to-end cases in
`tests/api.test.mjs`. These three outcomes are fixed and will not change for any input other than
these three system ids (a fourth registered system with no fixture mapping would fail closed to
fully `UNKNOWN` facts, which resolves to `REVIEW_REQUIRED` — not currently reachable since all
three registered systems have explicit fixture mappings).

## 11. Current implementation limitations

- **Three hardcoded fixtures only.** Every fact set is a literal object keyed by system id in
  `localSystemFactsAdapter.mjs`; there is no real legal, control, or authorization source of
  record behind any of them.
- **No real policy engine.** The decision logic is a pure deterministic function with explicit
  precedence rules, not an external rules engine, LLM, or configurable policy store. This is the
  intended design for this phase, not an unfinished feature
  (`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`, "Policy" row, Ports & Adapters matrix).
- **Evidence is not consulted.** Evidence status (`Verified`/`Review`/`Expired`) for a system is
  never read by this decision, even though evidence records exist in the Evidence Vault for the
  same systems. This is a disclosed gap, not an implemented-but-hidden check — see
  `GAP_REGISTER.md`'s "Critical evidence relationship" finding.
- **UI gate badges are keyed by selected system id, not by the live API response fields** — see
  section 3 above and
  [technical-design.md](./technical-design.md#13-known-architectural-limitations).
- **No authentication or authorization on the endpoint itself.** Any caller may evaluate any
  registered system id; there is no identity check.
- **`policyVersion` is a fixed literal** (`'demo-v1'`), not a real versioned policy artifact.

## 12. Related modules

- [AI Registry](../03-ai-registry/README.md) — entry point via "Review →"; the source of the
  system list shown in this screen's picker.
- [Evidence Vault](../05-evidence-vault/README.md) — holds the evidence records for these systems,
  not currently read by this module's decision.
- [Approval Inbox](../06-approval-inbox/README.md) — where the actual human authorization decision
  is made, separate from this module's risk evaluation.

## 13. FAQ

**Does changing the system in the dropdown re-run the assessment automatically?**
No. Changing the dropdown only updates `chosen`, which changes the (client-side) gate badges and
explanation text for that system id. The actual `/api/risk/evaluate` call only happens via
"Review →" from the registry or "Re-run deterministic assessment" on this screen.

**Does `ELIGIBLE_FOR_APPROVAL` mean the system is approved?**
No. It means risk evaluation found no blocking or holding condition under the three-gate rules.
Actual authorization is a separate, human decision made in the Approval Inbox.

**Why does `AI-003` show `BLOCKED` instead of a review state?**
Because its legal applicability fact is `PROHIBITED`, which the precedence rule blocks outright —
its control and authorization facts are irrelevant to that outcome (see
[technical-design.md](./technical-design.md#5-domain-services-and-business-rules)).

**Can I evaluate a system that is not `AI-001`/`AI-002`/`AI-003`?**
Only if it exists in the registered systems list and the request reaches the backend; any
registered id with no explicit fixture mapping would fail closed to fully `UNKNOWN` facts
(`REVIEW_REQUIRED`), and an unregistered id returns `404`.

## 14. Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| Red alert strip with "No risk decision was recorded" | Backend returned 400/404, or the request failed outright | Confirm the backend process is running at the URL the frontend targets; check the browser network tab for the actual HTTP status |
| Gate badges don't match what you expected from the API response | The UI badges are computed from the selected system id, not the API response fields (see section 3) | Compare against the `tests/riskEvaluationDomain.test.mjs` fixtures and `docs/architecture/API_CONTRACTS.md` section 4 rather than assuming 1:1 wiring |
| "Re-run deterministic assessment" stays disabled | A request is still in flight (`busy === true`), or the ref lock (`riskLock`) is still held from a prior call that has not yet settled | Wait for the in-flight request to resolve; this is expected behavior, not a hang, under normal network conditions |
| Assessment outcome changed after a page reload | Not expected — all three outcomes are deterministic and fixed per system id. If this happens, check whether the frontend is pointed at a different backend instance or a stale build | Verify `server/adapters/localSystemFactsAdapter.mjs` has not been modified |

Last verified against source: 2026-11-21.
