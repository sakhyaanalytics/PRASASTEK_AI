# CI and Quality Gates

**Status: Implemented locally; hosted execution not independently verified by this documentation task.** Source: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), `BUILD_CHECKPOINT.md`'s P01-T06 entry, `GAP_REGISTER.md` Section R.

## What the workflow does

One job, `quality-gates`, on `ubuntu-latest`, using Node **`24.22.3`** (`actions/setup-node`'s
`node-version`), triggered on `pull_request`→`master`, `push`→`master`, and manual
`workflow_dispatch`. This is newer than `package.json`'s declared `engines.node` floor
(`>=22.15.0`) but both are now independently capable of running the full suite — see
**GAP-009** below for the history of why CI was pinned above the then-declared floor.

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

## GAP-009 — declared engine minimum vs. actual runnable floor (resolved)

`package.json`'s `engines.node` field previously declared `>=22.12.0`, which was accurate for
*running* the app but not for running `npm test`: any Node 22.x below `22.15.0` crashed `test:ui`
at startup (`undici`'s unconditional use of `zlib.createZstdDecompress`, added to Node only in
`22.15.0`/`23.8.0`). CI originally worked around this by pinning Node `24.22.3`, which routed
around the gap for the hosted pipeline without resolving the underlying declaration. The
GAP-009 remediation task raised `engines.node` to `>=22.15.0` — the exact version demonstrated,
by directly running the full local quality-gate pipeline on that version, to support the API the
test suite needs — closing the gap between declared and actual compatibility. CI's Node
`24.22.3` pin is left unchanged (already tested, already passing) rather than lowered to match.
See `GAP_REGISTER.md` Section S/T for the full root-cause record and resolution evidence.

## Related
- [01-getting-started](../01-getting-started/README.md) — local Node version guidance reflecting this same gap
- [15-engineering-operations](../15-engineering-operations/README.md) — running these same checks locally, and the documentation-maintenance checklist that mirrors this gate list
- [docs/architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md) and `GAP_REGISTER.md` Section R

---
*Last verified against source: 2026-11-26.*
