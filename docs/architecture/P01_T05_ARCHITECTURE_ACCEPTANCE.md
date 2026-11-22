# P01-T05 Architecture Acceptance Record

**Status:** This is a controlled administrative and documentation-only closure record. It records the project owner's explicit approval of the architecture *direction* recommended by all eight P01-T05 Architecture Decision Records (ADRs). It does not record, imply, or authorize implementation, AWS spend, cloud deployment, vendor procurement, production readiness, M01–M08 completion, or regulatory certification. See Section 10 ("Deployment and spending exclusions") below.

---

## 1. Milestone identity and scope

| Field | Value |
|---|---|
| Milestone ID | P01-T05 |
| Name | Document Architecture Decisions |
| Reference | RN01, RN04 — ADRs for data stores, IAM, RAG ACLs, mock tool, AWS hosting and offline fallback |
| Phase | Phase 01 — Foundation & Architecture |
| Scope of this record | Formal acceptance of the architecture direction proposed in the eight ADRs under `docs/architecture/adr/`; closure of the P01-T05 milestone |

---

## 2. Owner authorization and exact date

**Authorization date:** 2026-11-21

**Authorization instruction (verbatim, as supplied in the task prompt that requested this closure):**

> "what is next step ? Take all as my approvals"

**Evidence-type distinction (same convention as [P01_T02_APPROVAL_RECORD.md](../../P01_T02_APPROVAL_RECORD.md) and [P01_T04_FOUNDATION_ACCEPTANCE.md](P01_T04_FOUNDATION_ACCEPTANCE.md) Section 2):** this is **conversational/instructional product-governance decision evidence** — a recorded statement from the project owner directing this acceptance. It is explicitly **not** a handwritten signature, not a cryptographically verified or digitally signed document, and not an organizational approval-system record with an independently authenticated identity behind it. No legal name, organizational title, or signature is invented or implied for the owner.

**Interpretation of scope:** the instruction is interpreted as explicit approval of the **eight proposed architectural recommendations** in the existing P01-T05 ADR package, subject to the verification performed in Section 5 below. It is **not** interpreted as approval of any unspecified vendor selection, budget, procurement, deployment, or action outside those eight ADR recommendations, and no such broader approval is claimed. No approval from security, privacy, compliance, or cloud-finance stakeholders is claimed or invented.

---

## 3. Verified engineering baseline commit

| Field | Value |
|---|---|
| Branch | `master` |
| HEAD at task start | `c0eee172ddd64d6ad7ca75005399ac691d34011b` |
| Working tree at task start | Clean (verified: `git status --porcelain` empty) |
| Previous verified test baseline | 443/443 passing (P01-T04-S6-D / P01-T04-CLOSE, cited as historical evidence, not rerun in this documentation-only task) |
| P01-T04 status | CLOSED — FOUNDATION ACCEPTED WITH EXPLICIT DEFERRALS |
| P01-T05 status before this record | Eight proposed ADRs committed (`f76034b494ad55e2a3752e0f63c7163997dd473e`), owner review pending |

This closure does not rerun the 443-test suite — it is documentation-only and touches no `server/`, `src/`, `tests/`, or dependency/configuration file, consistent with CLAUDE.md's "do not invent implementation status" and "state exact results" rules. The 443/443 figure is cited as historical, already-recorded verification evidence from `BUILD_CHECKPOINT.md`'s P01-T04-S6-D entry and `P01_T04_FOUNDATION_ACCEPTANCE.md` Section 3.

---

## 4. Approved eight-ADR inventory

| ADR | Topic | Status after this acceptance |
|---|---|---|
| [ADR-001](adr/ADR-001-persistence-repository-ports.md) | Persistence, Repository ports & database selection | ACCEPTED — OWNER APPROVED (architecture direction only) |
| [ADR-002](adr/ADR-002-trusted-identity-authorization.md) | Trusted identity, authorization, RBAC & separation of duties | ACCEPTED — OWNER APPROVED (architecture direction only) |
| [ADR-003](adr/ADR-003-evidence-admissibility.md) | Evidence ingestion, admissibility & version binding | ACCEPTED — OWNER APPROVED (architecture direction only) |
| [ADR-004](adr/ADR-004-governed-rag-authorization.md) | Governed RAG source-level authorization & citation assurance | ACCEPTED — OWNER APPROVED (architecture direction only) |
| [ADR-005](adr/ADR-005-llm-integration-boundary.md) | LLM integration boundary & deterministic policy enforcement | ACCEPTED — OWNER APPROVED (architecture direction only) |
| [ADR-006](adr/ADR-006-tool-execution-human-approval.md) | Mock vs. real tool/action execution boundary & human approval | ACCEPTED — OWNER APPROVED (architecture direction only) |
| [ADR-007](adr/ADR-007-aws-hosting-offline-cost.md) | AWS hosting, network security, observability, offline fallback & cost | ACCEPTED — OWNER APPROVED (architecture direction only — does NOT authorize deployment or spend) |
| [ADR-008](adr/ADR-008-state-audit-atomicity.md) | State/audit transactional consistency | ACCEPTED — OWNER APPROVED (architecture direction only) |

All eight were verified against Phase B's consistency criteria (Section 5) before acceptance. None was found to contain a material architectural contradiction or an unaddressed critical defect that would block acceptance.

---

## 5. Verification performed before acceptance

Each ADR was independently re-read in full (not merely summarized from the index) and checked for:

1. An identifiable recommended architecture direction — present in every ADR's "Recommended option" section.
2. Material alternatives and trade-offs — present in every ADR's "Architectural options considered" and "Rejected alternatives and trade-offs" sections.
3. Security and privacy considerations — present in every ADR's "Security, privacy and compliance implications" section.
4. Dependencies and implementation prerequisites — present in every ADR's "Migration and implementation dependencies" section.
5. Testable future acceptance conditions — present in every ADR's "Validation and acceptance criteria" section.
6. Accurate current-vs.-target-state distinction — present in every ADR's "Current architecture and verified limitations" vs. "Recommended option" sections; none claims a target-state capability as already implemented.
7. No contradiction with PRASASTEK AI's governance invariants (CLAUDE.md) — confirmed.

**Cross-ADR consistency checks (all passed, no contradiction found):**

| Invariant checked | Result |
|---|---|
| Identity before production approval enforcement | ADR-002 (identity port) is named as a hard precondition by ADR-004 (RAG entitlement) and ADR-006 Option 3 (real tool execution); no ADR claims production approval enforcement without it |
| Evidence admissibility before evidence-based authorization | ADR-003 proposes the admissibility fact/port now (synthetic adapter); no ADR claims a decision is "evidence-aware" in production before ADR-003's real implementation |
| Authorization before RAG retrieval and generation | ADR-004 Option 2 requires the entitlement check before retrieval; ADR-005 explicitly depends on ADR-004 and states the LLM port "must only ever receive already-authorized content" |
| Deterministic policy enforcement independent of LLM decisions | ADR-005 states the LLM never sets a `decision`/`effect`/`approvalStatus`/gate field — enforced by construction, not convention |
| Independent approval before governed tool execution | ADR-006 names ADR-002 as a hard precondition for any real tool execution (Option 3); nonce/expiry hardening of the mock (Option 2) has no such dependency and is approved independently |
| Transactional or recoverable state/audit integrity | ADR-008 depends on ADR-001 and addresses GAP-007/GAP-008/Section M together, across all three affected services |
| Deployment, identity, observability and cost governance alignment | ADR-007 is independently deployable but explicitly requires any identity-aware authorization change to be tracked separately from the showcase posture; no conflict with ADR-002's sequencing |

**Minor editorial inconsistencies:** none requiring correction were found within the approved documentation scope.

No ADR was found to lack a sufficiently specific architectural recommendation; none required the acceptance to be blocked or an ADR's content to be fabricated.

---

## 6. Accepted architectural directions

| ADR | Approved direction (summary) |
|---|---|
| ADR-001 | PostgreSQL behind the existing injected ports (Option 2) — adapter-only migration, zero domain/application code change |
| ADR-002 | Cloud-neutral "verified identity" port with a Cognito-backed adapter (Option 3) |
| ADR-003 | Evidence Repository port + domain-level admissibility fact now, synthetic adapter only (Option 2); fail-closed default for unknown/missing/expired/quarantined evidence |
| ADR-004 | Generalize the existing fail-closed gate to a real per-source entitlement port now (Option 2), with Snowflake Cortex Search named as the target real adapter (Option 3) |
| ADR-005 | Narrowly-scoped, generation-only LLM port (Option 2), reusing the `generateAnswer` seam; explanatory-text generation (Option 3) in scope as a secondary extension; LLM never sets a decision/outcome field |
| ADR-006 | Nonce/expiry hardening of the existing mock immediately (Option 2); real tool execution (Option 3) is a separate, explicitly-gated future milestone that must not begin before ADR-002 |
| ADR-007 | IF and when AWS deployment is separately approved, deploy per the existing `DEPLOYMENT_GUIDE.md` plan as a password-protected synthetic showcase only (Option 2) |
| ADR-008 | Real database transaction wrapping state + audit writes (Option 2), landed together with ADR-001, across all three affected services |

**Implementation status for all eight: NOT IMPLEMENTED.** No application source, test, dependency, or configuration file was changed to produce this acceptance. No code was modified by this closure.

---

## 7. Major options and trade-offs (cross-reference)

Each ADR's full options analysis, rejected alternatives, and trade-offs are preserved unmodified in its own file (see Section 4 links) and are not restated here. The owner's approval covers the *recommended option* named in each ADR's "Recommended option" section — it does not retroactively approve or reject any alternative option an ADR itself already rejected or deferred.

---

## 8. Outstanding implementation obligations, unmade vendor/budget decisions, and remaining stakeholder approvals

This acceptance is **architecture direction only**. The following are explicitly **not** granted by this record, and remain open per each ADR's "Disposition of owner/stakeholder decisions" section (added to each ADR as part of this closure):

| ADR | Outstanding / unmade decision |
|---|---|
| ADR-001 | AWS/budget authorization for RDS/Aurora (NOT GRANTED); future milestone for the inventory Repository port (unassigned) |
| ADR-002 | AWS/budget authorization for Cognito (NOT GRANTED); separation-of-duties enforcement timing (undecided) |
| ADR-003 | Future milestone and budget line for the real S3 ingestion/hashing/malware-scanning pipeline (unassigned, unfunded) |
| ADR-004 | Budget/vendor approval for Snowflake Cortex Search (NOT GRANTED); timing of the 600-character truncation-defect fix (undecided) |
| ADR-005 | AWS/budget approval for Bedrock (NOT GRANTED); whether explanatory-text generation is in the same milestone as RAG answer generation (undecided) |
| ADR-006 | Whether real tool execution is ever in scope, and if so the specific first real tool and its risk classification (undecided; no tool named) |
| ADR-007 | **AWS deployment authorization and budget itself — NOT GRANTED** (the single largest outstanding item); offline-fallback behavior scoping (undecided) |
| ADR-008 | None outstanding beyond the hard dependency on ADR-001 landing first — all three required decisions were resolved by this acceptance |

**No vendor, product, infrastructure, or cost decision is finalized by this record.** Cognito, Snowflake Cortex Search, Bedrock, and RDS/Aurora are each accepted only as the *named target adapter* for their respective port — not as a procured, budgeted, or contracted vendor relationship.

**No stakeholder approval beyond the project owner is claimed.** No security-architecture, privacy, compliance, or cloud-finance sign-off is recorded or implied for any ADR.

---

## 9. Security, privacy and compliance dependencies

Carried forward unchanged from each ADR's own "Security, privacy and compliance implications" section; summarized cross-cutting dependencies:

- No real/regulated customer data may flow through any of these architecture directions until ADR-002 (trusted identity) and ADR-003 (evidence admissibility) are implemented and separately approved (CLAUDE.md hard invariant).
- Any real database (ADR-001), identity provider (ADR-002), retrieval backend (ADR-004), or model host (ADR-005) credential must go through a secrets manager, never a committed environment-variable literal, consistent with the existing `secretlint` gate.
- ADR-002's identity validation correctness must be adversarially tested (IDOR-style) before being relied upon — a misconfigured validator is a severe risk category, worse than the current explicit synthetic-demo disclosure.
- ADR-006's real tool-execution path (Option 3, not approved for implementation) is identified as the highest-risk component in the entire architecture, because it is the only place a decision could cause an irreversible real-world effect.

---

## 10. GAP-to-ADR traceability

| GAP ID | Addressed by | Status after this acceptance |
|---|---|---|
| GAP-004 (in-memory backend state) | ADR-001 | **OPEN** — architecture direction accepted; not implemented |
| GAP-003 (Evidence Vault stubs / "Critical evidence relationship") | ADR-003 | **OPEN** — architecture direction accepted; not implemented |
| GAP-007 (Approval/Audit atomicity) | ADR-008 | **OPEN** — architecture direction accepted; not implemented; owner-confirmed to remain OPEN until the transactional fix is validated |
| GAP-008 (Monitoring/Audit atomicity) | ADR-008 | **OPEN** — architecture direction accepted; not implemented; owner-confirmed to remain OPEN until the transactional fix is validated |
| Agent propose/resolve audit/state inconsistency (GAP_REGISTER.md Section M) | ADR-008 | **OPEN** — same disposition as GAP-007/GAP-008 |
| P01-T04 Decision 2 deferred ports (Evidence, LLM, Tool, inventory-Repository) | ADR-003, ADR-005, ADR-006, ADR-001 respectively | **STILL NOT IMPLEMENTED** — each ADR proposes a path forward; none is implemented by this acceptance |
| GAP-000 (canonical reference provenance) | Not addressed by any ADR | **Unchanged** — administrative closure (GAP_REGISTER.md Sections I/J) preserved; not reopened or re-litigated by this record |

**No GAP ID is closed, reclassified, or reduced in severity by this acceptance.** Architecture-direction approval is a decision about *what to build next*, not evidence that it has been built.

---

## 11. Deployment and spending exclusions

This acceptance does **not** establish, authorize, or imply:

- AWS resource provisioning or deployment of any kind.
- AWS, Cognito, Bedrock, Snowflake, RDS/Aurora, or any other cloud/vendor spend or budget commitment.
- Procurement or contracting with any named vendor (Cognito, Snowflake, Bedrock are accepted only as target adapters, not procured services).
- Production readiness or regulatory certification.
- Full M01–M08 implementation.
- Real identity, real RAG retrieval, real LLM invocation, or real tool execution.
- Any action by security, privacy, compliance, or cloud-finance stakeholders.
- Closure of GAP-003, GAP-004, GAP-007, GAP-008, or the Section M extension.

---

## 12. Evidence of validation

- `git branch --show-current`: `master`.
- `git rev-parse HEAD`: `c0eee172ddd64d6ad7ca75005399ac691d34011b` (matched expected baseline).
- `git status --porcelain`: empty (clean working tree, confirmed before any edit).
- All eight ADR files were read in full (not summarized from the index) before their status was changed.
- The ADR index (`docs/architecture/adr/README.md`) was cross-checked against each ADR's actual recommendation, dependencies, and related-GAP references; no drift was found beyond the status-field update this closure makes (Section 13 below).
- `GAP_REGISTER.md` was reviewed in full; no GAP is closed by this record (Section 10).
- No test suite was rerun; the historical 443/443 baseline is cited as such, not as freshly re-verified.

---

## 13. Formal milestone closure status

**P01-T05 — ARCHITECTURE DIRECTION ACCEPTED WITH DOCUMENTED IMPLEMENTATION CONDITIONS — CLOSED.**

This closes the P01-T05 milestone's documentation/decision scope: the eight ADRs are now owner-approved architecture direction, each with its outstanding vendor/budget/implementation conditions explicitly recorded (Section 8) rather than silently resolved. It does not close any GAP, does not implement any port or adapter, does not authorize any spend or deployment, and does not claim production readiness.

---

## Reference

This record formalizes the owner authorization referenced in `BUILD_CHECKPOINT.md`'s P01-T05 closure entry, and is cross-referenced from each of the eight ADRs' own "Approval evidence" fields and from the updated [docs/architecture/adr/README.md](adr/README.md) index. See [P01_T04_FOUNDATION_ACCEPTANCE.md](P01_T04_FOUNDATION_ACCEPTANCE.md) for the preceding foundation-acceptance record this milestone builds on.
