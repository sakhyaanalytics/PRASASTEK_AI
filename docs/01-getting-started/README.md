# Getting Started

**Status: Implemented.** PRASASTEK AI (product name in this repository: "AI Trust Command Center") is a **synthetic-only demonstration** of AI governance workflows — a React + TypeScript frontend and a Node.js backend, run entirely locally. There is no cloud deployment, no real identity provider, and no real customer data. See [`CLAUDE.md`](../../CLAUDE.md) for the project's hard invariants and [02-overview](../02-overview/README.md) for what the product does.

## What you need

- Node.js **>= 22.15.0** (`package.json` → `engines.node`) to run the app *and* its full test
  suite. Any Node 22.x below `22.15.0` (including the previously-declared `22.12.0` floor)
  crashes `test:ui` at startup — `undici` (pulled in transitively by `jsdom`) unconditionally
  calls `zlib.createZstdDecompress`, an API only added to Node in `22.15.0`/`23.8.0`. This was
  tracked as **GAP-009** (`GAP_REGISTER.md` Section S/T) and resolved by raising the declared
  floor to the version demonstrated to support it — verified by running the full quality-gate
  pipeline (lint, secret scan, both typechecks, all 443 tests, build) directly on Node `22.15.0`.
  Hosted CI pins Node **24.22.3** (also unaffected) — see
  [11-architecture/ci-quality-gates.md](../11-architecture/ci-quality-gates.md).
- npm (ships with Node)
- A networked environment for the first `npm install` (package registry access)

Verify versions:

```bash
node --version
npm --version
```

## Install and run

```bash
npm install
npm run dev:api     # Terminal 1 — API on http://localhost:3001
npm run dev         # Terminal 2 — frontend on http://localhost:5173 (Vite dev server, proxies /api)
```

Open `http://localhost:5173`. The Vite dev server proxies `/api/*` to the local API; no `VITE_API_BASE` is needed for local development. See [`README.md`](../../README.md) at the repository root for the Amplify/ECS deployment variant of these same steps (not deployed anywhere today — see [11-architecture/deployment-direction.md](../11-architecture/deployment-direction.md)).

## Run the test suite

```bash
npm test            # test:api (node --test) + test:web (node --test) + test:ui (vitest)
npm run build        # tsc --noEmit && vite build
npm run lint
npm run scan:secrets
npm run typecheck:server
npm run typecheck:test
```

See [15-engineering-operations](../15-engineering-operations/README.md) for what each check does and the current verified counts.

## Explore the product in 10 minutes

1. Open the app and click **▶ Start guided demo** on the Overview screen, or **▶ Guided walkthrough** in the sidebar — a six-scene scripted tour (`src/App.tsx`'s `scenes` array): portfolio visibility, accountable risk, trusted evidence, governed retrieval, agent safety, continuous assurance.
2. Switch the **Demo persona** selector (top-right) between GRC Analyst, Independent Approver, Business Owner, and Auditor (read only) — several actions are gated to the Independent Approver persona. Persona switching is a client-side UI control, **not authentication** — see [12-security-access](../12-security-access/README.md).
3. Walk the sidebar in order for the full nine-screen tour: Overview → AI Registry → Risk & Controls → Evidence Vault → Approval Inbox → Governed RAG → Agent Actions → Monitoring → Audit Trail. Each has its own guide under [03-ai-registry](../03-ai-registry/) through [10-audit-trail](../10-audit-trail/).

## Orientation for your role

| If you are a… | Start here |
|---|---|
| Business/governance stakeholder evaluating the product | [02-overview](../02-overview/README.md), then any module's `functional-guide.md` |
| Engineer onboarding to the codebase | [11-architecture](../11-architecture/README.md), then [docs/architecture/CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md) and [docs/architecture/API_CONTRACTS.md](../architecture/API_CONTRACTS.md) |
| Security/compliance reviewer | [12-security-access](../12-security-access/README.md) and [14-governance-methodologies](../14-governance-methodologies/README.md) |
| Contributor making a code change | [15-engineering-operations](../15-engineering-operations/README.md) |
| Anyone asking "what's real vs. demo?" | [16-product-roadmap](../16-product-roadmap/README.md) and the "current implementation limitations" section of any module's `functional-guide.md` |

## The single most important fact about this product

Every screen, every decision, and every "approval" in this application operates on **synthetic, hardcoded demonstration data** and **unauthenticated, client-selected personas**. Nothing here should be presented as, or mistaken for, a real compliance determination, a real authorization, or a real financial transaction. Every module's documentation in this Help Center repeats this distinction explicitly because it is the single most important thing for a new reader to internalize before using the product.

---
*Last verified against source: 2026-11-26.*
