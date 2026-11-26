# Risk & Controls

**Status:** Implemented (synthetic, deterministic fixtures) — extracted into domain/application/adapter
layers, P01-T04-S1.

## What this module is

Risk & Controls is the `risk` screen (nav id `risk`, labeled "Risk & Controls") of the PRASASTEK AI
synthetic governance demo. For one registered AI system at a time, it calls the backend
`POST /api/risk/evaluate` endpoint and renders the result as three independent governance gates —
"GATE 01" Legal applicability, "GATE 02" Control assessment, and "GATE 03" Deployment
authorization — plus a short natural-language explanation and an illustrative control catalogue.

It is the demo's answer to "is this AI system eligible for approval, and why?" (see the guided
walkthrough scene list in [`src/App.tsx`](../../src/App.tsx), scene `02`, "Accountable risk").
The decision is produced by a pure, deterministic domain function over three hardcoded synthetic
fact sets (`AI-001`, `AI-002`, `AI-003`) — **not** a real legal, compliance, or policy engine. See
[functional-guide.md](./functional-guide.md) and [technical-design.md](./technical-design.md) for
the exact rule precedence and its source.

## Why three independent gates

AI governance decisions in PRASASTEK AI are modeled as three separate questions rather than one
aggregate score, because each question has a different owner and a different failure mode:

1. **Legal applicability** — is this use of AI permitted at all, independent of how good the
   controls are? A prohibited use case cannot be engineered around.
2. **Control assessment** — given a permitted use, do the required critical controls actually
   pass? A permitted use with open control findings is not yet safe to deploy.
3. **Deployment authorization** — given permitted use and passing controls, has an independent
   human actually authorized this exact system? Passing controls does not substitute for
   accountable sign-off.

Collapsing these into a single score would let a strong result on one gate paper over a failure
on another. Keeping them as named, independently inspectable gates is what makes the "why was
this blocked/held" explanation possible, and is why the gate precedence (see
[functional-guide.md](./functional-guide.md#7-business-rules-and-validation)) treats a prohibited
legal result as an outright block that no amount of passing controls or prior authorization can
override, and treats any unknown or failing fact elsewhere as a hold rather than a silent
approval.

## Business value (as implemented today)

- Gives a GRC Analyst a repeatable, explainable way to see *why* a system is held, blocked, or
  eligible for approval — not just a single pass/fail flag.
- Demonstrates a fail-closed precedence rule (prohibited blocks outright; unknown never resolves
  to approval) that a leadership or audit reviewer can verify against three concrete, fixed
  example outcomes.
- Is the hand-off point into the Approval Inbox: this module evaluates risk, but — correctly —
  does **not** itself grant deployment authorization.

## Who uses it

Demo personas, selectable from the top-right "Demo persona" picker (`personaLabel` in
[`src/App.tsx:63`](../../src/App.tsx#L63)):

| Persona | Label in UI | Relevant to this screen |
|---|---|---|
| `grc` | GRC Analyst | Primary user — selects a system, runs the assessment, reads the gate explanation |
| `owner` | Business Owner | Can view the assessment for systems they own |
| `approver` | Independent Approver | Can view; the authorization decision itself happens in Approval Inbox, not here |
| `auditor` | Auditor (read only) | Can view; this screen has no write action for any persona |

The persona selector does not gate any action on this specific screen — every persona can select
a system and trigger the same `/api/risk/evaluate` call.

## In this module

- [Functional guide](./functional-guide.md) — purpose, workflows, field meanings, business rules,
  synthetic examples, limitations, FAQ, troubleshooting.
- [Technical design](./technical-design.md) — component architecture, source files, data models,
  ports and adapters, error handling, audit behavior, test coverage, known limitations.
- [Workflows](./workflows.md) — sequence diagrams for the success path and the 400/404 failure
  paths.

## Related modules

- [AI Registry](../03-ai-registry/README.md) — the "Review →" action on a registry row navigates
  here and triggers the real `/api/risk/evaluate` call for that row's system id.
- [Evidence Vault](../05-evidence-vault/README.md) — evidence records exist for each system, but
  this module's decision does **not** consult evidence status today; see the "Known limitation"
  below.
- [Approval Inbox](../06-approval-inbox/README.md) — the independent human authorization decision
  happens there, not in this module. Risk & Controls only evaluates and explains; it never grants
  authorization.

## Known limitation

Evidence status (`Verified`/`Review`/`Expired`) is **never consulted** by this decision, which is
a disclosed enterprise capability gap, not an oversight that was missed and left undocumented —
see `GAP_REGISTER.md`'s "Critical evidence relationship" finding and
[`docs/architecture/CURRENT_STATE_ARCHITECTURE.md`](../architecture/CURRENT_STATE_ARCHITECTURE.md)'s
"Governance decision rules | M02" row. See
[technical-design.md](./technical-design.md#13-known-architectural-limitations) for the full list of
current limitations, including the three-hardcoded-fixture scope and the absence of a real policy
source.
