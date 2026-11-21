# Production feature gates

| Gate | Synthetic showcase | Before any customer/production data |
|---|---|---|
| Identity | Password protection of Amplify frontend (optional) | Verified Cognito/OIDC JWT validation at API |
| Authorization | Simulated role switch | Server-authoritative RBAC and ABAC; test IDOR |
| Storage | Process memory only | Encrypted RDS and S3 with tenant isolation, retention |
| Audit | Mutable memory, export JSON | Append-only tamper-evident events, approver identity, hashes |
| RAG | Synthetic answers; keyword deny demonstration | Source/chunk access check BEFORE generation; negative tests |
| Agent actions | Mock only | Allowlisted tools, per-action authz, HITL signed action digest, replay defense |
| Cloud and secrets | No secrets needed | Least privilege task roles, Secrets Manager, private subnets where feasible |
| Observability | CloudWatch basic logging | Security logs, alerting, SLO, DR, change reassessment |

**Release rule:** the synthetic showcase must never be described as providing genuine legal compliance, production-grade authorization or immutable audit records.
