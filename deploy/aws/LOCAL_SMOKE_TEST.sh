#!/usr/bin/env bash
set -euo pipefail
node --check server/index.mjs
node --check server/data.mjs
npm test
printf 'Passed Node API tests. Frontend build requires npm dependencies (npm install && npm run build).\n'
