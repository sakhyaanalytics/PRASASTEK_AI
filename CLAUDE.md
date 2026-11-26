# PRASASTEK AI — Claude Code project rules

**Brand:** PRASASTEK AI. **Tagline:** Govern Intelligence. Assure Trust.

## Source of truth
1. Existing business case and PRD (`05_Leadership_MVP` in the master archive).
2. Existing technical architecture and 10-week runbook.
3. This phase-wise task index and the corresponding RN01–RN18 prompts.
4. Actual repository code and executed tests; do not invent implementation status.

## Target stack
React + TypeScript + Vite frontend; Node.js >=22.15 backend; cloud-neutral domain; AWS Amplify frontend and ECS API only after approval; PostgreSQL/S3/Cognito, Snowflake governed RAG and Bedrock behind adapters.

## Hard safety and correctness invariants
- Synthetic-only demo until real identity, security, privacy and cloud approvals.
- Trusted backend decides legal applicability, risk/critical controls and independent authorization.
- Prohibited => BLOCK; unknown => HOLD/REVIEW; failed critical control => BLOCK/HOLD.
- Unscanned, expired or quarantined evidence inadmissible.
- Self-approval denied; authorization binds exact version/policy/evidence snapshot.
- Material change invalidates prior authorization.
- Unauthorized RAG chunks absent from retrieval, model context, cache and citations.
- Agent mock CAD 500 refund is one-use, parameter-bound, nonce/expiry-protected and never real.
- No secrets, regulated customer data, or AWS deployment without explicit approval and budget.
- Domain core must not import AWS or Snowflake SDKs.

## Working protocol
One task prompt per Claude session. Read <=8 necessary files initially; make smallest coherent patch; execute targeted tests; state exact results. Do not paste full files. Update BUILD_CHECKPOINT.md and commit only after passing relevant tests.
