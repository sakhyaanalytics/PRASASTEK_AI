# Overview Screen — Functional Guide

**Status: Implemented (synthetic).** Source: `src/App.tsx`, `page==='overview'` render block.

## 1. Purpose and business value
A single leadership-facing landing page summarizing AI portfolio posture, recent governance activity, and the full system table, with a one-click entry point into a guided demonstration.

## 2. Intended user roles
All four demo personas can view this screen; it performs no persona-gated action itself.

## 3. Feature overview
- Four KPI tiles (registered systems, awaiting review, evidence coverage, denied policy actions)
- "AI portfolio posture" donut chart with a static illustrative legend
- "Live governance activity" feed (latest 4 audit events)
- Full registered-systems table (same table used on the AI Registry screen)
- A banner linking to Agent Actions
- "▶ Start guided demo" entry point into the six-scene walkthrough

## 4. Navigation and available UI actions
- **Start guided demo** → opens the walkthrough modal at scene 1
- **Open registry ↗** → navigates to AI Registry
- **View all events ↗** → navigates to Audit Trail
- **View full inventory ↗** → navigates to AI Registry
- Clicking **Review →** on any table row navigates to Risk & Controls and triggers a live risk evaluation for that system

## 5. Step-by-step workflows
1. Land on Overview after app load (the `/state` fetch populates KPIs, table, and audit feed from the backend if reachable, else falls back to local fixtures — see the `apiNotice` banner).
2. Scan the four KPI tiles for a portfolio snapshot.
3. Either click a table row's **Review →** to jump into a risk assessment, or click **Start guided demo** for the scripted six-scene tour.

## 6. Field definitions and status meanings
- **Registered AI systems** — count of systems (3 in this demo)
- **Awaiting review** — `01` if `approvalStatus==='PENDING'`, else `00`
- **Evidence coverage** — a fixed `81%` label; **explicitly not computed from live data** (the UI itself annotates this: "Illustrative figure, not computed from live data")
- **Denied policy actions** — count of audit events with `outcome==='DENIED'`
- Portfolio donut legend (Approved/Under review/Blocked, 1 each) is a **static illustrative mix**, not computed from the live registry table shown directly below it — the UI itself discloses this ("Illustrative example mix... not computed from the live registry above")

## 7. Business rules and validation behavior
None — this is a pure display/aggregation screen over state already fetched or seeded elsewhere.

## 8. Governance decisions and approval rules
None are made on this screen. It surfaces results of decisions made in Risk & Controls, Approval Inbox, and Agent Actions.

## 9. Error, empty and exception states
If `/api/state` is unreachable, an `apiNotice` strip is shown (severity `info`/`warning`) and the screen falls back to the local hardcoded `SYSTEMS`/`EVIDENCE`/`START_AUDIT` fixtures — labeled transparently, not silently substituted.

## 10. Realistic synthetic examples
AI-001 Customer Support RAG (Approved), AI-002 Claims Decision Agent (Review), AI-003 HR Screening Copilot (Blocked) — the same three fixtures used throughout the product.

## 11. Current implementation limitations
- Evidence-coverage KPI and the portfolio donut legend are both hardcoded illustrative values, not computed.
- "Denied policy actions" reflects only audit events present in the current in-memory session (resets on backend restart — see [10-audit-trail](../10-audit-trail/technical-design.md)).

## 12. Related modules
Every other module — this is the hub. See [03-ai-registry](../03-ai-registry/README.md) through [10-audit-trail](../10-audit-trail/README.md).

## 13. FAQ
**Q: Is the 81% evidence-coverage figure real?** No — the UI itself labels it illustrative, not computed from live data.
**Q: Does the donut chart reflect the table below it?** No — both show the same three systems but the donut's legend values are a fixed illustrative mix, independently of the table's live content.

## 14. Troubleshooting
If KPIs look stale after taking an action elsewhere in the app, that is expected unless you return to Overview after the action's own screen updates local state — this app does not globally re-poll `/state` after every action.

---
*Last verified against source: 2026-11-21.*
