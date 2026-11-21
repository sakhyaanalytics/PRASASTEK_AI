#!/usr/bin/env bash
set -euo pipefail
: "${AWS_REGION:?Set AWS_REGION, example ca-central-1}"
: "${AWS_ACCOUNT_ID:?Set AWS_ACCOUNT_ID from aws sts get-caller-identity}"
REPO="${ECR_REPO:-ai-trust-command-center-api}"
IMAGE="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO}"
aws ecr describe-repositories --repository-names "$REPO" --region "$AWS_REGION" >/dev/null 2>&1 ||   aws ecr create-repository --repository-name "$REPO" --image-scanning-configuration scanOnPush=true --region "$AWS_REGION" >/dev/null
aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
docker build --platform linux/amd64 -f Dockerfile.api -t "${REPO}:demo" .
docker tag "${REPO}:demo" "${IMAGE}:demo"
docker push "${IMAGE}:demo"
printf 'Image: %s\n' "${IMAGE}:demo"
printf 'Use this ECR image in the ECS Express Mode console.\n'
