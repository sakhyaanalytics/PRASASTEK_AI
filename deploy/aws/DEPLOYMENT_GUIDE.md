# AWS deployment runbook — Amplify + ECS Express Mode

## Status and boundaries

**Prepared locally, not deployed to AWS.** No AWS account credentials, project repository or ECR image were available in the authoring session. This package contains a runnable Node API and React source, but npm dependencies could not be downloaded here.

The backend is an **unauthenticated synthetic demonstration**. Do not attach production IAM permissions, Bedrock, S3, Snowflake credentials, real evidence, or customer records. Role switching is simulated. Anyone who knows the ECS API URL can call it without OIDC. Amplify password protection restricts only the frontend branch; it does **not** protect ECS API endpoints.

## First deploy: review and bootstrap

1. Create a new **private GitHub repository** for this package. Do not reuse other applications' environments. Commit these files, excluding `.env` and secrets. Run `npm install` in a connected development machine to create `package-lock.json`, commit the lockfile, and switch Amplify preBuild from `npm install` to `npm ci`.
2. Set up an AWS budget and Billing alarms before deployment. Use a separate nonproduction AWS account if available.
3. Install AWS CLI v2 and Docker locally; configure IAM Identity Center / short-lived AWS credentials. Confirm `aws sts get-caller-identity`. Choose one Region, e.g. `ca-central-1` if organization policy permits. There is no tenant-specific region assumption in this package.
4. Set `AWS_REGION`, `AWS_ACCOUNT_ID`, and use `bash deploy/aws/push_ecr.sh` to build `Dockerfile.api` and push it to ECR.
5. In **Amazon ECS → Express mode**, create a service from the ECR image. Choose container port **3001**, health path **/api/health**, CPU/memory defaults or 0.5 vCPU / 1 GB if supported, scale 1–2, and select or create the **task execution** and **infrastructure** roles. Set environment `NODE_ENV=production`, `DEMO_ONLY=true`, `PORT=3001`. `CORS_ORIGIN` must later be set to the exact Amplify URL. The script `express_create_example.sh` is optional CLI reference and creates AWS resources; review before executing.
6. Copy the resulting ECS HTTPS URL (example `https://your-service.ecs.ca-central-1.on.aws`). Verify `GET /api/health` returns `synthetic-demo`, `realAuthorization:false`. Do not interpret that health response as security certification.
7. In **AWS Amplify Hosting → Create new app → GitHub**, select your private repo and branch. Build settings are in repository root `amplify.yml`; use Amazon Linux 2023 image with Node 22. In Amplify environment variables add `VITE_API_BASE` = the ECS HTTPS base URL **without** a trailing slash (public URL only, never tokens). Deploy.
8. Record exact generated Amplify hostname such as `https://main.abc123.amplifyapp.com`; update the ECS service container environment `CORS_ORIGIN` to that full origin (no trailing slash), then redeploy the ECS service. To use multiple approved Amplify preview branches, add comma-separated full origins. Never set `*`.
9. In Amplify **Hosting → Access control**, password-protect the demo branch. This is useful for leadership review but **does not** protect the ECS API. Add identity-aware API authorization (Cognito JWT validation) before any real data or tools.
10. Exercise a controlled test: dashboard loaded, `/api/health`, risk BLOCKED for `AI-003`, restricted RAG denial, mock action >500 denied, approver flow, audit export. Inspect CloudWatch. Delete stack/service after demo if no longer needed.

## IAM roles

AWS Express Mode requires `ecsTaskExecutionRole` and `ecsInfrastructureRoleForExpressServices`. The ECS console can create them if missing. AWS maintains official sample trust policies and managed-policy ARNs. Review actual IAM grants with your AWS administrator; prefer least privilege. The API requires no additional task-role permissions for the synthetic demo.

Official instructions: https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-first-run.html
CLI example: https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-getting-started.html
Amplify: https://docs.aws.amazon.com/amplify/latest/userguide/build-settings.html
Amplify access controls: https://docs.aws.amazon.com/amplify/latest/userguide/access-control.html

## API CORS behavior

- `CORS_ORIGIN` accepts comma-separated **exact** origins (scheme+hostname+optional port; no paths).
- localhost:5173 and 127.0.0.1:5173 remain allowed for development.
- Unlisted browser origins receive `403`. CORS is **not authentication**; scripts and other HTTP clients can still call the API.

## Enterprise hardening milestones (not implemented)

- Cognito OIDC + server-side JWT validation; exact RBAC/ABAC, object-level authorization and separation of duties.
- PostgreSQL/RDS encrypted with per-tenant isolation and proper schema migration.
- S3 evidence quarantine, malware scan outcomes, immutable evidence manifest and audit integrity.
- Bedrock role with constrained tool access; Snowflake RAG protected by verified source/chunk entitlements.
- Private VPC security groups, WAF/rate limits, secret management, alarms, backups, incident response and data residency validation.
- CI/CD immutable image digest, dependency lockfile, vulnerability scans, signing/provenance, integration/security tests.

## Estimated AWS cost

Not quoted in this kit: ECS Express Mode charges Fargate compute, ALB, CloudWatch logs, ECR and data transfer, even at low demo traffic. Amplify build/hosting is billed separately. Confirm region-specific spend in the AWS Pricing Calculator and apply AWS Budgets before creating services.
