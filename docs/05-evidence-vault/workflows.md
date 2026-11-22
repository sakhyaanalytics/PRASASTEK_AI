# Evidence Vault — Workflows

Two diagrams: (a) what the code actually does today, and (b) what
[ADR-003](../architecture/adr/ADR-003-evidence-admissibility.md) proposes — clearly labeled
**PROPOSED — NOT IMPLEMENTED**. Do not treat diagram (b) as a description of current behavior.

## (a) Current reality — pure display, no decision linkage

```mermaid
flowchart TD
    A["Browser loads App"] --> B["EVIDENCE fixture array\nsrc/App.tsx:41-46"]
    B --> C["useState(EVIDENCE)\nsrc/App.tsx:60"]
    D["GET /api/state\nserver/data.mjs:6-11"] -. "may replace state once resolved" .-> C
    C --> E["evidenceRows render\nsrc/App.tsx:107"]
    E --> F["Evidence register UI\nname / system / control / status badge"]
    F --> G{{"User clicks a row action"}}
    G -->|"Inspect"| H["inform('Synthetic evidence only —\nno file scanned or admitted')"]
    G -->|"＋ Add evidence"| I["inform('Uploads will use S3 quarantine\nand malware admission gates\nin the connected implementation')"]
    H --> J["Toast shown, 4.5s, then gone.\nNo state change. No audit event."]
    I --> J

    F -.->|"status field is display-only"| K["DEAD END:\nNOT consulted by any\ngovernance decision"]
    K -.-> L["riskEvaluationService.evaluateSystemRisk\n(never reads evidence)"]
    K -.-> M["approvalGovernanceService.submitApprovalReview\n(never reads evidence)"]

    classDef deadend fill:#3a1f1f,stroke:#c0392b,stroke-width:2px,color:#f5d6d6;
    class K deadend;
```

**Reading this diagram:** every arrow into the "DEAD END" box is dashed because no code path
actually makes that call — it illustrates the *absence* of a connection, not a connection that
exists. `EV-121` (status `Expired`) flows through this exact same path as every other record; the
diagram would look identical if its status were `Verified`.

## (b) ADR-003 proposed future flow — PROPOSED, NOT IMPLEMENTED

```mermaid
flowchart TD
    subgraph PROPOSED["PROPOSED — NOT IMPLEMENTED (ADR-003, architecture direction only)"]
        direction TD
        A2["Evidence Repository port\n(new)"] --> B2["Synthetic adapter first\n(real S3/hashing/scanning: unscoped, unfunded)"]
        B2 --> C2["Evidence admissibility domain fact\n(fail-closed default)"]
        C2 --> D2{{"Evidence status known,\nnot expired, not quarantined,\nscanned clean?"}}
        D2 -->|"No / Unknown"| E2["Fact = INADMISSIBLE\n(fail-closed, mirrors legalApplicability /\ncontrolStatus / authorizationStatus)"]
        D2 -->|"Yes"| F2["Fact = ADMISSIBLE"]
        E2 --> G2["Risk gate\n(evaluateRisk — additive signature change)"]
        F2 --> G2
        E2 --> H2["Approval gate\n(evaluateApprovalDecision — additive signature change)"]
        F2 --> H2
        G2 --> I2["BLOCK / HOLD if evidence inadmissible\n(per CLAUDE.md hard invariant)"]
        H2 --> I2
    end

    J2["Today's Evidence Vault UI\n(unchanged display)"] -.->|"would read from"| A2

    classDef proposed fill:#1f2a3a,stroke:#2e6da4,stroke-width:2px,color:#cfe3f7;
    class PROPOSED proposed;
```

**Reading this diagram:** the entire shaded region is proposed architecture direction, approved
2026-11-21 per
[`P01_T05_ARCHITECTURE_ACCEPTANCE.md`](../architecture/P01_T05_ARCHITECTURE_ACCEPTANCE.md), with
**no implementation, port, adapter, or test code existing yet**. Wiring evidence into the risk and
approval gates (the two bottom arrows into "Risk gate" / "Approval gate") is additionally gated by
this project's own rule that connecting evidence into a governance decision requires a separately
approved design — see [GAP_REGISTER.md](../../GAP_REGISTER.md) Section N and
[technical-design.md §15](./technical-design.md#15-technical-extension-considerations).

## Related

- [Functional guide — workflows](./functional-guide.md#5-step-by-step-workflows)
- [Technical design — ADR-003 detail](./technical-design.md#14-related-adrs)
- [ADR-003 full text](../architecture/adr/ADR-003-evidence-admissibility.md)
