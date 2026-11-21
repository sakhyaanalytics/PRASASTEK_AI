#!/usr/bin/env bash
# REVIEW BEFORE EXECUTING. Creates billable AWS infrastructure.
set -euo pipefail
: "${AWS_REGION:?Set AWS_REGION}"
: "${AWS_ACCOUNT_ID:?Set AWS_ACCOUNT_ID}"
: "${CORS_ORIGIN:?Set CORS_ORIGIN to exact Amplify HTTPS URL; deploy Amplify first or update ECS later}"
IMAGE="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPO:-ai-trust-command-center-api}:demo"
aws ecs create-express-gateway-service \
  --region "$AWS_REGION" \
  --service-name ai-trust-command-center-demo-api \
  --execution-role-arn "arn:aws:iam::${AWS_ACCOUNT_ID}:role/ecsTaskExecutionRole" \
  --infrastructure-role-arn "arn:aws:iam::${AWS_ACCOUNT_ID}:role/ecsInfrastructureRoleForExpressServices" \
  --primary-container "$(printf '{"image":"%s","containerPort":3001,"environment":[{"name":"NODE_ENV","value":"production"},{"name":"DEMO_ONLY","value":"true"},{"name":"PORT","value":"3001"},{"name":"CORS_ORIGIN","value":"%s"}]}' "$IMAGE" "$CORS_ORIGIN")" \
  --health-check-path /api/health \
  --scaling-target '{"minTaskCount":1,"maxTaskCount":2}' \
  --monitor-resources
