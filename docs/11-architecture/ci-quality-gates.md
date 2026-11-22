# CI and Quality Gates

**Status: Implemented locally; hosted execution not independently verified by this documentation task.** Source: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), `BUILD_CHECKPOINT.md`'s P01-T06 entry, `GAP_REGISTER.md` Section R.

## What the workflow does

One job, `quality-gates`, on `ubuntu-latest`, triggered on `pull_request`→`master`, `push`→`master`, and manual `workflow_dispatch`:

```mermaid
flowchart LR
    A[npm ci] --> B[npm run lint]
    B --> C[npm run scan:secrets]
    C --> D[npm run typecheck:server]
    D --> E[npm run typecheck:test]
    E --> F["npm test<br/>(test:api + test:web + test:ui)"]
    F --> G[npm run build]
```

No step uses `continue-on-error`; any failure stops the job. There is **no deployment step** — the workflow only validates.

## Security controls on the workflow itself
- `permissions: contents: read` only, at the workflow level (least privilege).
- No secrets block, no cloud credential, no environment-protected deployment target.
- No `pull_request_target` trigger (avoids running PR-controlled code with elevated trust).
- No shell interpolation of any PR-controlled value into a `run:` step.
- Third-party actions (`actions/checkout`, `actions/setup-node`) are pinned to a commit **SHA**, not a mutable tag — the SHAs were independently verified against the tag refs via the GitHub API when the workflow was authored.
- `npm ci` installs only from the committed `package-lock.json`.

## What each gate checks

| Command | Checks |
|---|---|
| `npm run lint` | ESLint flat config (`eslint.config.js`) — `@eslint/js` + `typescript-eslint` recommended, React hooks/refresh rules |
| `npm run scan:secrets` | `secretlint` against the working tree (`.secretlintrc.json`, recommended preset) |
| `npm run typecheck:server` | `tsc --project tsconfig.server.json --noEmit` — compiler-checked JSDoc types for the five server contract modules + five application services against `server/contracts/apiContracts.d.ts` |
| `npm run typecheck:test` | `tsc --project tsconfig.test.json --noEmit` — frontend/test TypeScript |
| `npm test` | `test:api` (`node --test`, backend unit+integration) + `test:web` (`node --test`, client logic) + `test:ui` (Vitest, React behavioral) |
| `npm run build` | `tsc --noEmit && vite build` — production frontend build |

## Current verified counts (as of the P01-T06 checkpoint, `BUILD_CHECKPOINT.md`)
- `npm test` aggregate: **443 passing / 443**, 0 failing, 0 skipped (`test:api` 261, `test:web` 102, `test:ui` 80)
- `npm run lint`, `npm run scan:secrets`, `npm run typecheck:server`, `npm run typecheck:test`, `npm run build`: all passing locally

These counts are a point-in-time snapshot from the cited checkpoint, not re-verified by this documentation task — re-run the commands yourself (see [15-engineering-operations](../15-engineering-operations/README.md)) for current numbers.

## What has — and has not — been verified
- **Local validation: passed**, per `BUILD_CHECKPOINT.md`.
- **Hosted GitHub Actions execution:** at the time the workflow was authored (`BUILD_CHECKPOINT.md`'s P01-T06 entry), no git remote existed and no hosted run had ever occurred. A GitHub remote (`https://github.com/sakhyaanalytics/PRASASTEK_AI`, private) now exists as of this documentation effort — but this documentation task did not check or confirm any hosted Actions run result, and no such confirmation should be inferred from this page.
- **Branch protection on `master`:** documented as a *recommendation* in `BUILD_CHECKPOINT.md` (required status check named `Quality gates (lint, secrets, typecheck, test, build)`, no admin bypass, independent review required) — not confirmed as actually configured in GitHub's repository settings.

## Related
- [15-engineering-operations](../15-engineering-operations/README.md) — running these same checks locally, and the documentation-maintenance checklist that mirrors this gate list
- [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md) and `GAP_REGISTER.md` Section R

---
*Last verified against source: 2026-11-21.*
