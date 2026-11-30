/**
 * PRASASTEK AI — canonical, compiler-checked request/response DTOs for all
 * nine synthetic-demo HTTP endpoints (P01-T04-S6-D / RN04).
 *
 * This file is pure TypeScript type declarations — it has no runtime code,
 * imports nothing, and is never executed. It exists so the pre-existing
 * `.mjs` runtime validators in this directory and the application services
 * in `../application/*.mjs` can reference ONE shared, statically-typed
 * source of truth for each endpoint's DTO shape via JSDoc
 * `@param`/`@returns` annotations, and so that `tsc` (via
 * `tsconfig.server.json`, `checkJs: true`) actually verifies those
 * annotations against the real implementation code, not merely against an
 * unused standalone type file.
 *
 * These types describe actually-implemented behavior, cross-checked against
 * `server/index.mjs` and the five extracted vertical slices as of this
 * commit. They are descriptive of existing code, not a new specification —
 * see `docs/architecture/API_CONTRACTS.md` for the full human-readable
 * contract (including status codes, error catalogs and audit side effects,
 * none of which are repeated here).
 */

export interface ErrorCatalogEntry {
  code: string;
  status: number;
  message: string;
}

export interface ApiErrorBody {
  error: string;
}

// ---------------------------------------------------------------------------
// GET /api/health
// ---------------------------------------------------------------------------

export interface HealthResponse {
  status: 'ok';
  mode: 'synthetic-demo';
  version: string;
  realAuthorization: false;
}

// ---------------------------------------------------------------------------
// GET /api/state, GET /api/audit/export (shared fixture/record shapes)
// ---------------------------------------------------------------------------

export interface SystemFixture {
  id: string;
  name: string;
  purpose: string;
  owner: string;
  type: string;
  model: string;
  risk: string;
  status: string;
  evidence: number;
}

export interface EvidenceFixture {
  id: string;
  name: string;
  system: string;
  control: string;
  status: string;
  type: string;
}

export interface AuditEvent {
  id: string;
  type: string;
  description: string;
  outcome: string;
  at: string;
}

export interface PendingMockAction {
  decisionId: string;
  amount: number;
  tool: string;
  status: 'PENDING';
}

export interface StateResponse {
  systems: SystemFixture[];
  evidence: EvidenceFixture[];
  audit: AuditEvent[];
  approvalStatus: string;
  alertRaised: boolean;
  pending: PendingMockAction | null;
}

export interface AuditExportResponse {
  warning: string;
  generatedAt: string;
  systems: SystemFixture[];
  evidence: EvidenceFixture[];
  audit: AuditEvent[];
}

// ---------------------------------------------------------------------------
// POST /api/risk/evaluate
// ---------------------------------------------------------------------------

export interface RiskEvaluateRequest {
  systemId: string;
}

export interface RiskEvaluateResponse {
  systemId: string;
  legalGate: string;
  controlGate: string;
  authorizationGate: string;
  decision: 'BLOCKED' | 'REVIEW_REQUIRED' | 'ELIGIBLE_FOR_APPROVAL';
  policyVersion: string;
  /** QUICKWIN-07 (additive): eventId of the Persistent Local Governance History record. */
  assessmentEventId?: string;
}

// ---------------------------------------------------------------------------
// POST /api/agent/propose
// ---------------------------------------------------------------------------

export interface AgentProposeRequest {
  /** Pre-coercion input is `unknown`; the contract module coerces via `Number(...)`. */
  amount: number;
}

export interface AgentProposeResponse {
  decisionId: string;
  effect: 'ALLOW' | 'REQUIRE_APPROVAL' | 'DENY';
  reason: string;
  pending: PendingMockAction | null;
}

// ---------------------------------------------------------------------------
// POST /api/agent/resolve
// ---------------------------------------------------------------------------

export interface AgentResolveRequest {
  decisionId: string;
  role: string;
  allow: boolean;
}

export interface AgentResolveResponse {
  effect: 'APPROVED' | 'DENIED';
  executed: false;
  note: string;
}

// ---------------------------------------------------------------------------
// POST /api/rag/query
// ---------------------------------------------------------------------------

export interface RagQueryRequest {
  query: string;
  role: string;
}

export interface RagSource {
  label: string;
  id?: string;
}

export interface RagQueryResponse {
  effect: 'ALLOW' | 'DENY';
  answer: string;
  sources: RagSource[];
  policy: string;
}

// ---------------------------------------------------------------------------
// POST /api/approval
// ---------------------------------------------------------------------------

/** Read directly off the body with no coercion — both fields are `unknown` until the domain layer narrows them. */
export interface ApprovalRequest {
  role: unknown;
  approve: unknown;
}

export interface ApprovalResponse {
  approvalStatus: 'APPROVED_DEMO' | 'REJECTED';
}

// ---------------------------------------------------------------------------
// POST /api/monitor/trigger
// ---------------------------------------------------------------------------

/** No request field is ever read; this route has nothing to type. */
export type MonitorTriggerRequest = Record<string, never>;

export interface MonitorTriggerResponse {
  alertRaised: true;
  description: string;
}

// ---------------------------------------------------------------------------
// QUICKWIN-07 — Persistent Local Governance History
// GET /api/governance/assessment-history
// ---------------------------------------------------------------------------

export interface AssessmentEventRecord {
  schemaVersion: 1;
  eventId: string;
  sequence: number;
  eventType: 'risk.assessment.completed';
  aiSystemId: string;
  decision: 'BLOCKED' | 'REVIEW_REQUIRED' | 'ELIGIBLE_FOR_APPROVAL';
  policyVersion: string;
  recordedAt: string;
  source: 'synthetic-demonstration';
  actorSubject: null;
  actorVerification: 'unverified';
}

export interface AssessmentHistoryResponse {
  records: AssessmentEventRecord[];
  page: { limit: number; returned: number; total: number; nextBefore: number | null };
  filter: { systemId: string | null };
  provenance: { label: string; storage: string; source: string; durability: string; limitations: string };
  integrity: { unreadableRecords: number };
}
