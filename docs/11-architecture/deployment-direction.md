# Deployment Direction

**Status: Not deployed. Plan exists; execution requires explicit approval per CLAUDE.md.** Source: [`README.md`](../../README.md) root, [`deploy/aws/`](../../deploy/aws/), [`amplify.yml`](../../amplify.yml), [`Dockerfile.api`](../../Dockerfile.api), [`docs/architecture/adr/ADR-007-aws-hosting-offline-cost.md`](../architecture/adr/ADR-007-aws-hosting-offline-cost.md).

## The plan, if/when authorized

```mermaid
flowchart TB
    User[Leadership demo viewers] --> Amplify["Amplify Hosting<br/>(React static site)"]
    Amplify -->|HTTPS, VITE_API_BASE| ECS["Amazon ECS Express Mode<br/>(public HTTPS)"]
    ECS --> API[Node.js synthetic-only API]
    API --> Logs[CloudWatch Logs]
    subgraph NotConnected["Enterprise roadmap — NOT connected, no code exists"]
        Cognito[Cognito + OIDC]
        RDS[PostgreSQL/RDS]
        S3[S3 evidence]
        Snowflake[Snowflake RAG]
        Bedrock[Bedrock agents]
    end
    API -.-> Cognito
    API -.-> RDS
    API -.-> S3
    API -.-> Snowflake
    API -.-> Bedrock
```
*(Source diagram: `deploy/aws/architecture.mmd`.)*

Supporting plan documents already in the repository:
- [`deploy/aws/DEPLOYMENT_GUIDE.md`](../../deploy/aws/DEPLOYMENT_GUIDE.md) — exact publishing steps, sequencing, risks
- [`deploy/aws/SECURITY_GATES.md`](../../deploy/aws/SECURITY_GATES.md) — demo-vs-production safeguards
- [`deploy/aws/CLAUDE_CODE_NEXT_STEPS.md`](../../deploy/aws/CLAUDE_CODE_NEXT_STEPS.md) — implementation prompt for a future session
- [`amplify.yml`](../../amplify.yml), [`customHttp.yml`](../../customHttp.yml) — frontend build and security response headers
- [`Dockerfile.api`](../../Dockerfile.api), [`deploy/aws/push_ecr.sh`](../../deploy/aws/push_ecr.sh) — API container image and ECR workflow

## What this plan is — and is not

- Even if deployed exactly as planned, the result would still be the **same synthetic-only application** described throughout this Help Center — Amplify/ECS hosting changes *where* the code runs, not *what* it does. No identity (Cognito), database (RDS), evidence storage (S3), governed RAG (Snowflake), or agent model (Bedrock) would be connected — the diagram above marks all five explicitly as "NOT connected, no code exists."
- Server start already **self-guards**: `server/index.mjs` refuses to start with `NODE_ENV=production` unless `DEMO_ONLY=true` is also set — a code-level safeguard against accidentally treating a deployed instance as production.
- CORS is an explicit allow-list (`localhost:5173`/`127.0.0.1:5173` plus any `CORS_ORIGIN` env values) — never a wildcard.

## Current status
- **No AWS resource has been provisioned.** No deployment has occurred.
- Per [`CLAUDE.md`](../../CLAUDE.md): *"No secrets, regulated customer data, or AWS deployment without explicit approval and budget."* [ADR-007](../architecture/adr/ADR-007-aws-hosting-offline-cost.md)'s architecture *direction* was accepted by the project owner (2026-11-21) — but [`docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md`](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md) is explicit that this **does not** authorize any AWS resource, spend, or actual deployment; that remains a separate, outstanding decision.
- Offline-fallback behavior (what happens if the hosted instance can't reach anything) has no proposed design yet — ADR-007 names this as a follow-on task once hosting is separately approved.

## Related
- [system-context.md](system-context.md)
- [docs/architecture/adr/ADR-007-aws-hosting-offline-cost.md](../architecture/adr/ADR-007-aws-hosting-offline-cost.md)
- [16-product-roadmap](../16-product-roadmap/README.md)

---
*Last verified against source: 2026-11-21.*
