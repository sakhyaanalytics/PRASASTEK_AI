# AI Technical Assurance (TEVV)

> **Reference:** "TEVV" (Test, Evaluation, Verification, and Validation) is terminology used in
> NIST AI RMF 1.0 (NIST AI 100-1, January 2023), published by the U.S. National Institute of
> Standards and Technology — publicly available at nist.gov. This page is a general orientation
> only; always consult the authoritative published text for actual AI-assurance work. No claim
> is made that any requirement of this terminology has been legally validated against this
> product, and this page is not legal or compliance advice.

## What TEVV generally covers

TEVV describes the practices used to assure that an AI system behaves as intended: testing for
correctness, evaluating performance against defined metrics, and verifying/validating behavior
against requirements — commonly including bias testing, robustness testing, and real-world
performance evaluation for systems built on trained models.

## A. Implemented MVP capability

This repository has real, verifiable engineering-assurance practices worth citing honestly — but
they are **software-engineering test/verification practices**, not AI-model TEVV, because there
is no trained AI model anywhere in this codebase's actual governance logic to evaluate. The
three-gate risk decision, the mock-agent threshold logic, the RAG keyword gate, approval gating,
and monitoring triggers are all deterministic, hand-written code — not a trained or fine-tuned
model — so bias testing, robustness testing, and model-performance evaluation (the substance of
AI-model TEVV) have no model-shaped subject to apply to here.

What does exist and is real:

- A 443-test automated suite (backend API, client logic, and React behavioral tests) — see
  [15-engineering-operations/README.md](../15-engineering-operations/README.md) for the current
  count and command-by-command breakdown.
- **Golden architecture tests**: a dedicated test per extracted domain module
  (`riskEvaluation`, `agentAuthorization`, `ragAuthorization`, `approvalAuthorization`,
  `monitoringAuthorization`) that strips all `AWS_*`/`SNOWFLAKE_*`/`BEDROCK_*`/`COGNITO_*`
  environment variables, traps `fetch` to throw if called, and dynamically re-imports the module
  to prove it needs no cloud credentials and makes no network call — a real, executed test of
  CLAUDE.md's "domain core must not import AWS or Snowflake SDKs" invariant, not merely an
  assertion in prose.
- CI quality gates (lint, secret scan, server typecheck, full test suite, build) running on
  every pull request — see [11-architecture/ci-quality-gates.md](../11-architecture/ci-quality-gates.md).

These practices verify that deterministic *code* behaves as written. They do not constitute
TEVV of an AI model, because this repository does not contain one.

## B. Approved architecture

No ADR addresses AI-model TEVV directly, because no ADR proposes deploying a trained/fine-tuned
model into the governance-decision path —
[ADR-005 (LLM Integration Boundary)](../architecture/adr/ADR-005-llm-integration-boundary.md)
explicitly keeps any future LLM to a generation-only role, never a decision-maker, which is
precisely why model-behavior TEVV (bias/robustness/performance of a decision-making model)
remains out of scope even if ADR-005 is eventually implemented.

## C. Proposed enterprise target state

Real AI-model TEVV would only become relevant once a real model is integrated — for example, if
M04 (an AI evidence assistant) or M05's real retrieval backend (per
[ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md)) is ever built. At that
point, a real program would need, in general terms: bias and fairness testing appropriate to the
model's actual use case, robustness/adversarial testing, and ongoing performance evaluation
against defined metrics — none of which is designed, scheduled, or decided here, because no such
model exists yet.

## D. Future engineering backlog

- Model-behavior TEVV has no GAP ID or ADR today — it cannot be scoped until a real model
  integration (M04, or real retrieval under ADR-004/ADR-005) is separately approved and built.
- Continue expanding golden-architecture-test coverage as new ports/adapters are added (e.g.,
  under [ADR-001](../architecture/adr/ADR-001-persistence-repository-ports.md)'s future Postgres
  adapters) — a software-engineering assurance practice, not AI TEVV.

## Related

- [15-engineering-operations](../15-engineering-operations/README.md)
- [11-architecture/ci-quality-gates.md](../11-architecture/ci-quality-gates.md)
- [nist-ai-rmf.md](nist-ai-rmf.md)

---
*Last reviewed for this Help Center: 2026-11-21.*
