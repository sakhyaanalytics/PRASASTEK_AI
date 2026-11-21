# PRASASTEK AI — P01-T02-R4 Final MVP Scope Acceptance Package

**Target MVP scope: APPROVED.**
**Solution Architect technical assessment: ACCEPTED.**
**Product Owner scope approval: APPROVED.**
**Full MVP implementation acceptance: NOT ACHIEVED.**
**Budget authorization: NOT GRANTED.**
**Cloud deployment: NOT AUTHORIZED.**

> See `P01_T02_APPROVAL_RECORD.md` for the recorded Product Owner decision, date, source, and scope boundaries.

> Approval sought in this document is approval of **intended scope** (what M01–M08 mean and that they remain the target MVP). It is **not** approval of implementation completeness, **not** a committed delivery date, and **not** authorization to spend. Those are each separate, later decisions.

## Architecture review decision (recorded, this pass)

- The corrected P01-T02-R2 scope crosswalk is **technically accepted** by the Solution Architect.
- P01-T02 defines the product's intended scope; it does not require all target functionality to be implemented before scope approval.
- **M01–M08 are preserved as mandatory target MVP capabilities.**
- The existing local React/Node synthetic demonstration is preserved as the **current implemented baseline** — not redesigned, not rebuilt, in this task.
- **M09/M10 remain optional enhancements**, outside the mandatory M01–M08 boundary.

The following are treated as **already determined by canonical requirements** and are **not reopened** as scope questions in this document: M01 create/edit is target scope; M04 (AI evidence assistant) is target scope; M03/M05 real integrations remain future implementation requirements; M06 is mock-only for this MVP; M07 targets HTML/PDF assurance reporting; the eight-scene demo journey is mandatory.

---

## A. Final M01–M08 scope matrix

Classification uses exactly these terms: **Currently implemented**, **Simulated**, **Partially implemented**, **Not implemented**, **Deferred future integration**. Where a capability has layers, the matrix names which layer each term applies to — no capability is marked complete merely because a matching screen exists.

| Req. ID | Canonical target requirement | Classification | Current implemented behavior | Missing / deferred | Source evidence |
|---|---|---|---|---|---|
| M01 | Registry and portfolio dashboard — create/edit synthetic AI systems and display versions, owners, status and history | **Partially implemented** — display: Currently implemented; create/edit, versions, history: Not implemented | Overview KPIs + read-only system table; AI Registry search/filter/browse over 3 synthetic systems with owner/risk/status | Write path, version field, per-system history — **Deferred future integration** (PostgreSQL-backed registry) | [src/App.tsx:23,77,106,115](src/App.tsx#L23); GAP_REGISTER.md GAP-002 |
| M02 | Three-gate deterministic decision — confirmed prohibited configurations block; unknown applicability requires review; critical-control failure cannot be offset by an aggregate score | **Simulated** — deterministic per-fixture rules stand in for a real policy engine | `/api/risk/evaluate` + 3-gate UI; fixed outcomes for the 3 fixtures (BLOCKED / REVIEW_REQUIRED / ELIGIBLE_FOR_APPROVAL); gate 3 realized via approver-gated Approval Inbox | Real policy/rules engine; scoring mechanism to test the non-offset invariant against — **Deferred future integration** | [server/index.mjs:26-30,48-50](server/index.mjs#L26-L30) |
| M03 | Evidence and review workflow — controlled synthetic evidence storage, hashes, source, validity, approver and status; expired/inadmissible evidence must not satisfy mandatory controls | **Partially implemented** — storage/display: Currently implemented; hash/source/approver fields, admission gate: Not implemented | Evidence Vault; 4 synthetic records with id/name/system/control/status/type | Hash/source/approver fields; evidence-validity-to-control-satisfaction gate; upload/scan pipeline — **Deferred future integration** (requires cloud/S3 approval) | [server/data.mjs:6-11](server/data.mjs#L6-L11); [src/App.tsx:108,117](src/App.tsx#L108); GAP_REGISTER.md GAP-003 |
| M04 | AI evidence assistant — Claude drafts summaries with source references; summaries cannot automatically authorize deployments or issue legal conclusions | **Not implemented** | None. No Claude/Anthropic API integration exists anywhere in `server/` or `src/` (verified by direct search). The separate Governed RAG screen maps to M05, not M04, and must not be conflated with it | The entire capability — **Deferred future integration** (requires separate Claude API budget approval, independent of this scope decision) | Repository search of `server/` and `src/` for `anthropic\|claude-` — no matches |
| M05 | Snowflake-backed governed RAG — authorized cited answers, with restricted chunks and citations excluded for unauthorized users | **Simulated** — keyword-regex denial stands in for governed retrieval | `/api/rag/query`; regex restricted-term denial; 2 fixed citations on ALLOW | Real Snowflake Cortex Search / ABAC chunk filtering; any Bedrock connection — **Deferred future integration** (requires cloud approval) | [server/index.mjs:32-36](server/index.mjs#L32-L36) |
| M06 | Mock bounded agent + approval — enforce action, amount, resource and identity before the mock tool; reject altered parameters and replay; no real transaction execution | **Simulated** — mock-only for this MVP by design (determined; not reopened) | `/api/agent/propose` + `/api/agent/resolve`; CAD mock-refund tool, amount-bound thresholds (≤100 ALLOW, 101–500 REQUIRE_APPROVAL, >500 DENY); decisionId-nonce-bound resolve; `executed:false` always | Multi-field (action/resource) re-validation at resolve time; time-based expiry — future engineering hardening, not a scope question; real execution remains permanently excluded from this MVP | [server/index.mjs:38-47](server/index.mjs#L38-L47); [src/App.tsx:80-99](src/App.tsx#L80-L99) |
| M07 | Alerts and audit report — material simulated change generates a traceable reassessment alert; target includes HTML/PDF assurance packet | **Partially implemented** — alert trigger + JSON export: Currently implemented; HTML/PDF packet: Not implemented | `/api/monitor/trigger`; Monitoring alert rows; Audit Trail with provenance-labeled events and JSON export | HTML/PDF assurance packet (target format per canonical requirement, currently JSON only) — **Deferred future integration** | [server/index.mjs:51](server/index.mjs#L51); [src/App.tsx:102,121,122](src/App.tsx#L102) |
| M08 | Polished leadership UI — synthetic fixtures, guided walkthrough, reset, accessible feedback, loading states and reliable navigation | **Partially implemented** — fixtures/loading/feedback/navigation: Currently implemented; reset control, 2 of 8 walkthrough scenes: Not implemented | 9-screen nav shell; synthetic-data disclosures; 6-scene guided walkthrough; busy/disabled states; toast feedback with ARIA roles | Reset-to-seed action; walkthrough coverage of remaining target scenes — near-term hardening | [src/App.tsx:52,60,110,125,126](src/App.tsx#L52) |

---

## B. Target-versus-current status

| Req. ID | Target MVP capability | Current status (one line) |
|---|---|---|
| M01 | Registry & portfolio dashboard | Read-only display built; write/version/history layer absent |
| M02 | Three-gate deterministic decision | Deterministic demo gates built on 3 hardcoded fixtures; no policy engine |
| M03 | Evidence & review workflow | Evidence display built; hashing/admission/approver layer absent |
| M04 | AI evidence assistant | **Not implemented — no code exists for this capability** |
| M05 | Governed RAG | Keyword-denial demo built; no real governed retrieval |
| M06 | Mock bounded agent + approval | Mock demo built to spec intent; real execution excluded by design (MVP-permanent) |
| M07 | Alerts & audit report | Alert + JSON export built; HTML/PDF packet absent |
| M08 | Polished leadership UI | Mostly built; reset control and 2 walkthrough scenes absent |

No row above is marked complete. The current repository is the accepted interim baseline toward M01–M08, not a finished MVP.

---

## C. Eight-scene demo readiness

The complete eight-scene target storyboard is preserved below in full (the demo journey is mandatory, not optional, per the architecture review decision):

| # | Scene | Target experience | Current readiness |
|---|---|---|---|
| 01 | Portfolio | 3 synthetic assets and posture | Built and scripted in the current walkthrough; posture-mix values are labeled illustrative |
| 02 | Assess | Applicability, risk and missing evidence | Built and scripted (3-gate outcome); "missing evidence" not yet surfaced inside this scene itself |
| 03 | Assist | Cited AI draft and human review | **Not built — depends entirely on M04, which is not implemented** |
| 04 | Approve | Independent version-bound authorization | Built (Approval Inbox, approver-gated); reachable by direct navigation; **not yet in the scripted walkthrough**; no version field exists to bind to yet (ties to M01) |
| 05 | RAG | Authorized citation and denied restricted source | Built and scripted; denial is keyword-based, not real governed retrieval (ties to M05) |
| 06 | Agent | Mock CAD $500 refund and parameter-bound human approval | Built and scripted; parameter binding limited to decisionId + role (ties to M06) |
| 07 | Change | Revoked permission triggers alert/reassessment | Built and scripted at a generic level; not yet modeled as a specific permission revocation tied to a prior authorization |
| 08 | Evidence | Assurance packet and decision history | Built (Audit Trail, JSON export); reachable by direct navigation; **not yet in the scripted walkthrough**; packet format is JSON, not HTML/PDF (ties to M07) |

**Readiness summary:** all 8 target scenes are accounted for; 3 are built and scripted today with noted simulation caveats (01, 05, 06); 2 are built but not yet scripted (04, 08); 1 is built but narratively thin against its target (07); 1 has a partial gap inside an otherwise-working scene (02); 1 has no underlying implementation yet because its capability (M04) does not exist (03). The storyboard itself is not reduced or made optional by this status — all 8 scenes remain mandatory target scope.

---

## C2. Synthetic fixture inventory

All data in the current baseline is synthetic and hardcoded in `server/data.mjs` and `server/index.mjs`. No external data source, customer data, or persisted store is used. This inventory is added to the scope record because `GAP_REGISTER.md` (GAP-related finding, prior pass) identifies a fixture inventory as a required P01-T02 deliverable that was not yet consolidated in one place.

| Fixture set | Count | Values | Source |
|---|---|---|---|
| AI systems (registry) | 3 | AI-001 Customer Support RAG (Medium/Approved); AI-002 Claims Decision Agent (High/Review); AI-003 HR Screening Copilot (Critical/Blocked) | [server/data.mjs:1-5](server/data.mjs#L1) |
| Evidence records | 4 | EV-102 Verified (PDF); EV-108 Verified (CSV); EV-115 Review (PDF); EV-121 Expired (PDF) | [server/data.mjs:6-11](server/data.mjs#L6) |
| Audit trail seed (server) | 2 | EVT-4001 AUTHZ/DENIED; EVT-4002 REGISTRY/INFO | [server/index.mjs:14](server/index.mjs#L14) |
| Audit trail seed (client) | 3 | Differs from server seed — see tracked discrepancy in Section D | [src/App.tsx:47-51](src/App.tsx#L47) |
| RAG fixed citations (on ALLOW) | 2 | SRC-001 "Support Policy v1.3"; SRC-004 "Data Access Standard" | [server/index.mjs:36](server/index.mjs#L36) |
| RAG restricted-term denial list | 1 regex, 7 terms | `restricted\|confidential\|secret\|salary\|internal only\|private\|hr records` | [server/index.mjs:34](server/index.mjs#L34) |
| Mock agent (CAD refund) amount bands | 3 | ≤100 ALLOW; 101–500 REQUIRE_APPROVAL; >500 DENY | [server/index.mjs:39-40](server/index.mjs#L39) |
| Three-gate risk fixtures | 3 (one per system) | AI-001 ELIGIBLE_FOR_APPROVAL; AI-002 REVIEW_REQUIRED (critical control missing); AI-003 BLOCKED (prohibited) | [server/index.mjs:28-29](server/index.mjs#L28) |

No fixture set above represents real customer, financial, or personal data; all labels, names, and figures are illustrative demo content.

---

## D. Accepted and deferred limitations

**Accepted synthetic MVP restrictions (current baseline, in force):**
- No real transactions — the mock agent never executes a real tool (`executed:false` always).
- No real customer data — all fixtures are synthetic.
- No unverified compliance claims — every export/UI surface carries an explicit synthetic/non-compliance disclosure.
- No production authentication claims — persona selection is a client-side demo control, not identity/Cognito.
- No cloud or paid integrations without authorization — no AWS, Snowflake, or paid Claude API usage exists or is enabled.

**Audit seed mismatch — recorded, not fixed, in this task:**
- Client seeds **3** initial audit events ([src/App.tsx:47-51](src/App.tsx#L47-L51)); backend seeds **2** ([server/index.mjs:14](server/index.mjs#L14)), with EVT-4002's content and type also differing between the two.
- **Classification: demonstration-integrity gap** (not a security or correctness defect — the client's seed is silently overwritten by the server's on a successful `/api/state` fetch).
- **Resolution: targeted future engineering correction, to be made before any external demonstration** of the product. **No source code was changed in this task** to perform that correction.

**Deferred for later, separately-authorized phases:** M01 write path, M03 evidence admission pipeline, M04 entire capability, M05 real governed retrieval, M06 parameter/expiry hardening, M07 HTML/PDF packet, M08 reset control and full walkthrough scripting. M09/M10 remain optional enhancements with no committed phase.

---

## E. Remaining material product-owner decision

All previously separate scope questions are now settled by canonical determination (Architecture review decision, above) and are **not** restated as open items here. Exactly **one** material decision remains:

> **"Approve the full M01–M08 target MVP as the intended delivery scope, implemented incrementally from the existing synthetic demonstration baseline, subject to separate budget, integration and deployment approvals."**

This decision does **not** ask the product owner to:
- Accept the current implementation as complete (it is not — see Sections A/B).
- Commit to a delivery date for any capability, including M04.
- Authorize any spend, cloud resource, or paid API call (each remains a separate, later gate per CLAUDE.md).

**Status of this decision: APPROVED — 2026-11-21.**

Exact Product Owner decision recorded (conversational approval, not a handwritten or cryptographically verified signature; see `P01_T02_APPROVAL_RECORD.md` for the full record and the distinction):

> "As product owner, I approve full M01–M08 as the intended PRASASTEK AI target MVP scope, delivered incrementally from the existing synthetic baseline. This does not approve budget, delivery dates, deployment, or claim completed implementation. Proceed with the P01-T02 documentation checkpoint and then P01-T03 developer tooling."

No signature is fabricated. This is recorded as conversational product-scope decision evidence, distinct from a handwritten or cryptographic signature; if a separate signed-document requirement is later imposed, this record does not itself satisfy it.

---

## F. Validation and Git status

- Branch: `master`. `HEAD`: `a4b6183a3000e087cd9c37c314eee1f058bb32f6` (confirmed current).
- All eight canonical requirements (M01–M08) verified present in Section A — 8 of 8.
- All eight target demo scenes verified present in Section C — 8 of 8.
- Source-evidence line references re-checked against the current file state; unchanged since R2 because no application source was modified in this task.
- Non-mutating content check performed on this file beyond `git diff --check`: scanned for trailing whitespace, tab characters, and non-ASCII control characters — see command output recorded alongside this submission; no application file was read-modified to perform the check.
- `git status --short` shows only this file as untracked; no other working-tree changes.

---

## G. Recommendation for formal P01-T02 scope sign-off — CLOSED

The product owner approved the single decision in Section E as a **scope-of-intent** approval only, per the decision recorded in Section E and in `P01_T02_APPROVAL_RECORD.md`. P01-T02 is closed as a scope-definition task: canonical M01–M08 and the eight-scene storyboard are documented, the current implementation is honestly classified against them (Sections A/B/C), the synthetic fixture inventory is consolidated (Section C2), and known limitations are explicitly carried forward rather than hidden (Section D). This sign-off is **not** implementation acceptance, a delivery commitment, or spend authorization. Each later integration (M03/M04/M05 cloud and paid-API work) must still pass through its own CLAUDE.md-mandated approval and budget gate before any such work begins.

**Approval:** APPROVED — 2026-11-21 — see `P01_T02_APPROVAL_RECORD.md`.
