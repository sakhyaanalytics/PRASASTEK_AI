# AI Trust Command Center v0.3 — AWS Amplify + ECS Express Mode

Deployment-ready **source and configuration** for the existing nine-screen React/TypeScript synthetic governance demonstration. Uses a Node.js API on ECS Express Mode and a static Vite frontend on AWS Amplify Hosting. This is NOT a live deployed application, production IAM architecture, or GRC-certified service.

## Quick links

- `deploy/aws/DEPLOYMENT_GUIDE.md` — exact publishing steps, sequencing, risks
- `deploy/aws/SECURITY_GATES.md` — demo-versus-production safeguards
- `deploy/aws/CLAUDE_CODE_NEXT_STEPS.md` — implementation prompt
- `deploy/aws/architecture.mmd` — Mermaid deployment diagram
- `amplify.yml`, `customHttp.yml` — frontend build and security headers
- `Dockerfile.api`, `deploy/aws/push_ecr.sh` — API container image and ECR workflow

## Local development

Requires Node.js 22.15+ (see GAP-009, `GAP_REGISTER.md`); package versions taken from the previous prototype. Run in a networked environment:

```bash
npm install
npm run dev:api     # Terminal 1: API on http://localhost:3001
npm run dev         # Terminal 2: frontend on http://localhost:5173
npm test
npm run build
```

Local Vite `/api` proxy works with `VITE_API_BASE` unset. For Amplify set `VITE_API_BASE=https://<your-ecs-https-hostname>`; never put secrets in `VITE_` variables. The ECS API must have `CORS_ORIGIN=https://<your-amplify-hostname>`.

## Key changes from v0.2

1. Frontend API base configurable for separate Amplify and ECS domains.
2. CORS allow-list (no wildcard); rejected disallowed browser origins.
3. Dockerfile.api isolates Node API for Express Mode.
4. Amplify `amplify.yml` and security response headers.
5. ECS/ECR CLI helpers, detailed setup and future enterprise security gates.
6. Runtime refuses `NODE_ENV=production` unless `DEMO_ONLY=true`.
7. Node engine requirement relaxed to >=22.12 to match Amplify build availability.

## Validation in current authoring environment

- Node API tests and syntax checks run locally.
- Full Vite/React production build and Docker build cannot be completed here because npm registry/Docker are inaccessible. Run them in a connected development machine before deploying.
- AWS deployment not attempted; no AWS credentials or configured Git repository were supplied.

## License/data warning

All records are synthetic; real Snowflake, AWS Bedrock, IAM, evidence and transactions are **not** connected. Role switching is not authentication. The ECS HTTPS API can be called publicly; Amplify branch protection is not backend authorization. Secure both entry points with Cognito/OIDC before using real systems or data.
