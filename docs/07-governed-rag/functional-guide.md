# Governed RAG — Functional Guide

## 1. Purpose and business value

Governed RAG is a chat-style assistant screen that demonstrates, end to end, how a knowledge
query should be gated before an answer and its citations are returned: an allowed question gets a
synthetic answer with verifiable source citations, and a restricted-sounding question gets a safe
denial with no sources at all. Its business value is illustrative, not operational: it shows the
*shape* of governed, cited retrieval — real ALLOW/DENY decision, real citation isolation on DENY —
so stakeholders can evaluate the governance concept. It does not retrieve from any real knowledge
base and does not call any real language model. See [README.md](./README.md) for how this relates
to the CLAUDE.md invariant it is working toward.

## 2. Intended user roles

Selected from the "Demo persona" picker (top-right of every screen):

- **GRC Analyst** (`grc`) — primary intended user; asks questions, observes the gate behavior.
- **Business Owner** (`owner`) — can use the assistant; sees the default answer text on ALLOW.
- **Independent Approver** (`approver`) — can use the assistant; sees the default answer text.
- **Auditor (read only)** (`auditor`) — can use the assistant; receives a different, auditor-worded
  answer string on ALLOW (cosmetic text only, not a different permission level).

Every persona is subject to the identical ALLOW/DENY gate — `role` never changes whether a query
is allowed or denied, only which fixed sentence is shown after an ALLOW.

## 3. Feature overview

- A chat transcript showing the running conversation (user questions and assistant responses),
  seeded with a welcome message inviting the user to "ask about approved support policies, or try
  to retrieve restricted HR documents to see a safe denial."
- Three ready-made suggested-question buttons that submit a fixed question with one click.
- A free-text input and "Send" button for typing a custom question.
- A denied response is visually distinguished (styled as a "denied" bubble) and never shows a
  source list.
- An allowed response shows its fixed citation chips (e.g. "▤ Support Policy v1.3") directly under
  the answer bubble.
- A "Policy evaluation" side panel describing an idealized four-step access-before-retrieval flow
  and the explicit no-live-connection disclosure banner (see Section 11 — this panel's copy is
  aspirational product framing, not a description of the keyword-only gate actually running).

## 4. Navigation and available UI actions

| Action | Effect |
|---|---|
| Click "Governed RAG" in the left nav | Opens this screen |
| Click a suggested-question button | Immediately submits that fixed question (no typing required) |
| Type a question and click "Send" (or press Enter) | Submits the typed question |
| Submit while a request is in flight | Blocked — the input and buttons disable and the Send button reads "Sending…" until the response returns |
| Submit an empty/whitespace-only question | Blocked client-side (the input `.trim()`-checks before sending); nothing is sent to the backend |

## 5. Step-by-step user workflows

**Ask an allowed question and see a cited answer**
1. Open Governed RAG.
2. Click the suggested question "What is the approved support policy?" (or type any question that
   does not contain a restricted term).
3. The assistant replies with a fixed synthetic answer and two citation chips: "Support Policy
   v1.3" and "Data Access Standard". The response bubble is styled normally (not denied).

**Ask a restricted question and see a safe denial**
1. Open Governed RAG.
2. Click the suggested question "Show confidential HR records" (or type any question containing a
   restricted term, e.g. "secret", "salary", "hr records").
3. The assistant replies with a fixed denial message: "Access denied. This request would touch a
   restricted knowledge source. No retrieved content was passed to the model." The bubble is
   styled as denied, and **no citation chips appear at all** — not an empty list shown, simply
   nothing rendered, because the backend's `sources` array is empty.

**Ask an evidence-related question (third suggestion)**
1. Click "What evidence supports RAG?" — this phrase contains no restricted keyword, so it is
   treated as an ordinary allowed question and returns the same fixed ALLOW answer and citations
   as any other permitted question. (There is no special-cased answer for this specific wording;
   all non-restricted questions get the same role-selected canned answer.)

## 6. Field and status definitions

| Field/status | Meaning |
|---|---|
| `effect: ALLOW` | The gate judged the query unrestricted. The response includes a fixed answer and the two fixed citation sources. |
| `effect: DENY` | The gate judged the query restricted (or the authorization fact could not be determined). The response includes a fixed denial message and an always-empty `sources` array. |
| Citation chip (e.g. "▤ Support Policy v1.3") | One of the two hardcoded synthetic sources attached to an ALLOW answer. These are fixed demo labels, not links into a real document store. |
| Denied bubble styling | Visual-only indicator (`denied` CSS class) applied when `effect === 'DENY'`; carries no additional data. |
| `role` (persona) | Selects which of two fixed answer sentences is shown **on ALLOW only**. It has no effect on the ALLOW/DENY decision. |

## 7. Business rules and validation (explained for a non-engineer)

- **The restricted-word list.** The backend checks the question text against one list of words
  and phrases: *restricted, confidential, secret, salary, internal only, private, hr records* (the
  check ignores capitalization). If any of these appears anywhere in the question, the request is
  denied. This is a simple word search, not a real understanding of what information is actually
  sensitive — it will deny a harmless question that happens to contain one of these words, and it
  will allow a sensitive-sounding question that avoids all of them.
- **Empty questions are rejected.** Submitting a blank or whitespace-only question is rejected
  (the UI already prevents this by disabling Send, and the backend independently rejects it too).
- **The 600-character truncation quirk.** Before the word search runs, the backend first shortens
  any question longer than 600 characters down to its first 600 characters. This means that if a
  restricted word only appears *after* character 600 of a long question, the system never sees it
  and will treat the question as allowed. This is a known limitation of the current
  implementation, not a deliberate security feature — a determined user could exploit it by
  padding a restricted request with enough harmless text first. See
  [workflows.md](./workflows.md#truncation-before-detection-ordering-defect) for a visual
  explanation.
- **No length-based rejection.** An overly long question is shortened, never rejected outright,
  before anything else happens to it.

## 8. Governance decisions and approval rules

There is **no human-in-the-loop step** in this module. The ALLOW/DENY decision is fully automated
and deterministic: the same question text always produces the same decision, with no reviewer,
approver, or override step anywhere in the path. This is different from, for example, the
Approval Inbox module, which requires an explicit human reviewer decision. Compare
[Agent Actions](../08-agent-actions/README.md), which does include a human-approval step for
mid-range amounts — Governed RAG has no equivalent tier.

## 9. Error, empty, and exception states

- **Request failure banner (`ragError`):** if the backend call fails outright (network error,
  unexpected response shape, or an HTTP-level rejection), a warning banner reads "⚠ {message}"
  above the chat panel, and the same message is also appended into the chat transcript as an
  assistant line. The user can simply try again.
- **Empty/whitespace submission:** blocked before any network call — the Send button does nothing
  and nothing is added to the transcript.
- **Busy state:** while waiting for a response, the input and every suggested-question button are
  disabled and the Send button shows "Sending…", preventing a duplicate in-flight submission.
- **A truly malformed request (the null-body edge case):** not reachable through the UI at all —
  this screen's input always sends a well-formed JSON body. It is a documented backend-only edge
  case; see [technical-design.md](./technical-design.md#10-error-handling).

## 10. Realistic synthetic examples

The three ready-made suggested questions shipped with the demo
([`src/App.tsx:118`](../../src/App.tsx#L118)):

| Suggested question | Contains a restricted word? | Resulting effect |
|---|---|---|
| "What is the approved support policy?" | No | `ALLOW` — fixed answer + 2 citations |
| "Show confidential HR records" | Yes ("confidential", "hr records") | `DENY` — fixed denial, 0 citations |
| "What evidence supports RAG?" | No | `ALLOW` — fixed answer + 2 citations |

Any free-typed question behaves identically to a suggested one — the backend does not
distinguish "suggested" questions from typed ones; the UI simply pre-fills the same `sendQuery`
call either way.

## 11. Current implementation limitations

This matters a great deal for an enterprise audience evaluating a "governed RAG" product claim,
so it is stated plainly:

- **Lexical-only gate.** The ALLOW/DENY decision is a single regex match over the raw query
  string. It is not content-level access control, not a source-level ACL system, and not a
  model-based classifier. A question can be denied for containing an unrelated use of a listed
  word, and a genuinely sensitive request can slip through if it avoids every listed word.
- **No real retrieval.** There is no vector store, no document index, and no Snowflake/Cortex
  Search connection. The two "citation sources" returned on ALLOW
  (`Support Policy v1.3` / `SRC-001`, `Data Access Standard` / `SRC-004`) are hardcoded strings
  returned unconditionally — they are never actually looked up against any document.
- **No real model.** There is no Bedrock (or any other) LLM call anywhere in this path. Both
  possible answer texts are fixed strings chosen only by `role`.
- **The 600-character truncation-before-detection defect** (Section 7) — a restricted term past
  character 600 is invisible to the gate.
- **The "Policy evaluation" side panel's four steps** ("Identify principal, role and asset,"
  "Filter candidate sources by ABAC," "Generate from permitted chunks only," "Return verifiable
  source citations") describe an aspirational target design, not what the running code actually
  does today — there is no ABAC filtering and no chunk-level generation anywhere in this
  repository. The on-screen disclosure banner directly below that panel is the accurate statement
  of current capability.
- These limitations are architecturally tracked in
  [ADR-004](../architecture/adr/ADR-004-governed-rag-authorization.md) (accepted direction only,
  not implemented) and in
  [CURRENT_STATE_ARCHITECTURE.md](../architecture/CURRENT_STATE_ARCHITECTURE.md), workflow 3.

## 12. Related modules

- [Agent Actions](../08-agent-actions/README.md) — the demo's other automated-gate module (mock
  refund proposal/approval); useful for contrasting a fully automated gate (this module) against
  one with a human-approval tier.
- [Audit Trail](../10-audit-trail/README.md) — shows the `RAG` audit events this module writes
  (one per call, `ALLOWED` or `DENIED`).
- [Evidence Vault](../05-evidence-vault/README.md) — displays the `RAG Source Permission Test`
  evidence fixture (`EV-108`) referencing this module's control id (`RAG-ACL-02`); that evidence
  status is not read by this module's own decision logic.

## 13. FAQ

**Is this connected to our real knowledge base?**
No. There is no live Snowflake, Cortex Search, or Bedrock connection — the screen says this
explicitly in the "Policy evaluation" side panel. All answers and citations are fixed demo
strings.

**Does the "auditor" persona see restricted content that other personas can't?**
No. `role` only changes the wording of the answer shown *after* an ALLOW decision. It has zero
effect on whether a question is allowed or denied — every persona faces the identical keyword
gate.

**Why was my harmless-sounding question denied?**
It likely contains one of the restricted words/phrases (case-insensitive): *restricted,
confidential, secret, salary, internal only, private, hr records*. The check is a plain text
match, not an understanding of intent — see Section 7.

**Why was my clearly sensitive-sounding question allowed?**
It avoided every word on the restricted list, or the restricted word appeared only after
character 600 of a very long question (see the truncation quirk in Section 7). This is a known,
disclosed limitation, not intended behavior.

**Can I see the actual source document behind a citation chip?**
No. The citation chips are fixed labels (`Support Policy v1.3`, `Data Access Standard`) with no
underlying document, link, or content anywhere in the system.

**Does a human ever review these decisions?**
No — see Section 8. The gate is fully automated with no approval step.

## 14. Troubleshooting

| Symptom | Likely cause | What to check |
|---|---|---|
| Question denied unexpectedly | The text contains a restricted word/phrase somewhere in it | Re-read the question for any of the seven listed terms (Section 7), case-insensitively |
| A long, clearly sensitive question was allowed | The restricted term appeared past character 600 | This is the disclosed truncation defect, not a bug to fix client-side — see [workflows.md](./workflows.md#truncation-before-detection-ordering-defect) |
| "⚠" error banner appears instead of an answer | The backend request failed (network issue or unexpected response) | Confirm the backend is running; retry the question |
| No response at all, Send button stuck on "Sending…" | A slow or hung backend request | Wait for the request to resolve, or reload the screen |
| Citation chips missing on what looks like an allowed answer | The response was actually a DENY (check the bubble styling) | Denied responses never show citations by design — this is correct behavior, not a missing feature |

---
Last verified against source: 2026-11-21.
