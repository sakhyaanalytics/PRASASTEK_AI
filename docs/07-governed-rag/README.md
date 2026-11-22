# Governed RAG

**Status:** Implemented (synthetic, lexical keyword gate) — extracted into domain/application/adapter
layers, P01-T04-S3; no real retrieval or model exists.

## What this module is

Governed RAG is the `rag` screen (nav id `rag`, labeled "Governed RAG") of the PRASASTEK AI
synthetic governance demo. It presents a chat-style assistant backed by the real
`POST /api/rag/query` endpoint: a user types or picks a question, the backend returns either an
`ALLOW` decision with a canned answer and two fixed citation sources, or a `DENY` decision with a
safe denial message and zero sources.

It is the demo's answer to "can we show that restricted knowledge is withheld before it ever
reaches a model or a citation, not filtered out afterward?" The gate decision itself is real,
tested, and deterministic — but it is a **lexical keyword match over the query string**, not
content-level access control, source-level ACL enforcement, or model-based classification. There
is no vector store, no Snowflake/Cortex Search retrieval, and no Bedrock (or any other) model call
anywhere in this path. The UI discloses this directly (see
[`src/App.tsx:118`](../../src/App.tsx#L118)):

> "No live Snowflake, Cortex Search or Bedrock connection is active in this prototype. Denials are
> simulated."

## Business value (as implemented today)

- Demonstrates the *shape* of governed, cited retrieval — an ALLOW path that always returns
  verifiable citations, and a DENY path that structurally cannot leak source information — which
  is the architecture CLAUDE.md's "unauthorized RAG chunks absent from retrieval, model context,
  cache and citations" invariant ultimately requires.
- Proves, with a real passing test, that the citation/source-lookup port
  (`getPermittedSources`) is **never invoked** on the DENY branch — this is a structural isolation
  property of the code, not just a response-shaping choice (see
  [technical-design.md](./technical-design.md#8-ports-and-adapters)).
- Gives stakeholders a concrete, interactive artifact to evaluate the "governed RAG" concept
  against, with every synthetic limitation disclosed rather than hidden.

## The invariant this module does not yet fully enforce

[`CLAUDE.md`](../../CLAUDE.md) states as a hard invariant: *"Unauthorized RAG chunks absent from
retrieval, model context, cache and citations."* Today's gate only ever reasons about the raw
query **text**, not about document chunks, a knowledge source, or a model context — there is
nothing to be absent from retrieval because no retrieval exists. The citation-isolation half of
the invariant (DENY never carries sources) is real and tested; the content-level-ACL half is not
yet built. [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md) proposes a target
design (a real per-source entitlement port, Snowflake Cortex Search as the target adapter) to
close this gap; it is **accepted as architecture direction only** and **not implemented**.

## Who uses it

Selected from the "Demo persona" picker (`personaLabel` in
[`src/App.tsx:63`](../../src/App.tsx#L63)):

| Persona | Label in UI | Relevant to this screen |
|---|---|---|
| `grc` | GRC Analyst | Primary user — asks questions, evaluates the ALLOW/DENY gate |
| `owner` | Business Owner | Can use the assistant; sees the default (non-auditor) answer text |
| `approver` | Independent Approver | Can use the assistant; sees the default answer text |
| `auditor` | Auditor (read only) | Can use the assistant; receives a distinct, auditor-specific answer string on ALLOW |

`role` only ever selects which fixed answer string is shown after an ALLOW decision — it plays no
part in the ALLOW/DENY decision itself. See
[functional-guide.md](./functional-guide.md#6-field-and-status-definitions) and
[technical-design.md](./technical-design.md#9-authauthz) for detail.

## In this module

- [Functional guide](./functional-guide.md) — purpose, roles, workflows, field meanings, business
  rules, governance decisions, error states, synthetic examples, limitations, FAQ, troubleshooting.
- [Technical design](./technical-design.md) — component architecture, source files with line
  references, API contract link, domain rules, ports/adapters, tests, ADR detail.
- [Workflows](./workflows.md) — sequence diagrams for the ALLOW and DENY paths, and the
  truncation-before-detection ordering defect.

## Related modules

- [Agent Actions](../08-agent-actions/README.md) — the other governed-decision screen in the
  demo; uses the same "deterministic domain gate behind an application-service port" pattern as
  this module, applied to a mock refund action instead of a knowledge query.
- [Audit Trail](../10-audit-trail/README.md) — every ALLOW/DENY decision made here writes exactly
  one `RAG` audit event (`ALLOWED`/`DENIED`), visible there.
- [Evidence Vault](../05-evidence-vault/README.md) — holds the `RAG Source Permission Test`
  (`EV-108`) evidence fixture associated with this module's control (`RAG-ACL-02`); that evidence
  record is a static display fixture and is not consulted by this module's decision logic.

## Known limitations

- The ALLOW/DENY gate is a single case-insensitive lexical regex
  (`/restricted|confidential|secret|salary|internal only|private|hr records/i`) over the query
  string — not real content-level access control.
- The query is truncated to 600 characters **before** keyword detection, so a restricted term
  appearing only past character 600 is never seen and the query proceeds as ALLOW. See
  [workflows.md](./workflows.md#truncation-before-detection-ordering-defect) for the exact
  ordering.
- The two "permitted sources" and both answer strings are hardcoded fixtures; no real document
  registry, vector store, or LLM exists anywhere in this path.
- Full detail, including the authoritative endpoint contract, is in
  [functional-guide.md](./functional-guide.md#11-current-implementation-limitations) and
  [technical-design.md](./technical-design.md#13-known-architectural-limitations).
