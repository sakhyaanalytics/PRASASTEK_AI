import type { ApiOutcome } from './apiClient.d.mts';

export type FindingCategory = 'TOOL_POLICY' | 'HIGH_IMPACT_APPROVAL' | 'DELEGATION' | 'EXECUTION_LIMIT' | 'SENSITIVE_OUTPUT' | 'TRACE_COMPLETENESS';
export type Outcome = 'POLICY_CONFORMANT' | 'POLICY_VIOLATION' | 'APPROVAL_EVIDENCE_UNVERIFIED' | 'INSUFFICIENT_EVIDENCE' | 'NOT_APPLICABLE' | 'NOT_EVALUATED';
export type OverallOutcome = 'POLICY_CONFORMANT' | 'POLICY_VIOLATION' | 'APPROVAL_EVIDENCE_UNVERIFIED' | 'INSUFFICIENT_EVIDENCE';
export type TraceState = 'COMPLETE_RECORDED' | 'FAILED_RECORDED' | 'INCOMPLETE' | 'INVALID' | 'NOT_EVALUATED';
export interface Unverified { recordedBy: null; actorVerification: 'unverified'; identityStatus?: string }
export interface Finding {
  evaluationId: string; runId: string; agentId: string; policyId: string; policyRevision: number; role: string; findingKey: string; category: FindingCategory; checkCode: string; outcome: Outcome; wouldBlock: boolean;
  approvalStatus: string | null; eventId: string | null; sourceEventId: string | null; toolKey: string | null; agentKey: string | null; ruleRef: string; measured: number | null; threshold: number | null;
  thresholdUnit: string | null; reason: string; evaluatedAt: string; detail?: Record<string, unknown>; retrospectiveOutcome?: string | null; kind?: 'INCIDENT' | 'LIMIT'; checkCurrentlyConfigured?: boolean;
}
export interface Delegation { fromAgentKey: string; toAgentKey: string; recordedScope: string[]; recordedToolKeys: string[]; depth: number; permittedScope: string[] | null; permittedToolKeys: string[] | null; handoffEvidence: string; sourceEventId: string; eventId: string; violations: Array<{ code: string; reason: string }> }
export interface Evaluation extends Unverified {
  evaluationId: string; runId: string; systemId: string; agentId: string; agentRevision: number; policyId: string; policyRevision: number; catalogRevision: number; role: 'CURRENT' | 'REFERENCE';
  effectiveConfigSha256: string; eventsSha256: string; eventCount: number; traceState: TraceState; overallOutcome: OverallOutcome; counts: Record<string, number>;
  summary: { byCategory: Record<string, Record<string, number>>; traceIssues: Array<{ issue: string; sourceEventIds: string[]; detail?: Record<string, unknown> }>; delegations: Delegation[]; durationSeconds: number | null; durationBasis: string;
    reportedUsage: { reportedTokens: number | null; reportedCost: { amount: number; currency: string } | null } | null; orderedEventIds: string[]; wouldBlockCount: number; recordedOutcomeClaim: string; enforcement: string };
  calculationVersion: string; ruleVersions: Record<string, string>; incompleteTraceAlertable: boolean; referenceEvaluationId: string | null; evaluatedAt: string; findings: Finding[];
}
export interface RecordedEvent {
  eventId: string; runId: string; systemId: string; batchId: string; sourceEventId: string; sequence: number; eventType: string; agentKey: string; agentId: string | null;
  tool: { toolKey: string; action: string } | null; delegation: { toAgentKey: string; scope: string[]; toolKeys: string[]; targetSystemId: string | null } | null;
  approval: { forSourceEventId: string; decision: string | null; claimedReviewer: string | null; approvalSource: string | null; approvalRef: string | null; runRef: string | null; systemRef: string | null } | null;
  recordedOutcome: string; reportedAt: string; ingestedAt: string; parentSourceEventId: string | null; reportedInputSha256: string | null; reportedOutputSha256: string | null; outputExcerpt: string | null; outputExcerptSha256: string | null;
  usage: { reportedTokens: number | null; reportedCost: { amount: number; currency: string } | null } | null; metadata: Record<string, string | number | boolean> | null; eventSha256: string; provenance: 'RECORDED_SOURCE_CLAIM_UNVERIFIED';
}
export interface Run extends Unverified {
  runId: string; systemId: string; agentId: string; agentRevision: number; policyId: string | null; policyRevision: number | null; catalogRevision: number; effectiveConfigSha256: string | null; sourceRunId: string;
  role: 'CURRENT' | 'REFERENCE'; sourceName: string | null; provenance: string; createdAt: string; sealedAt: string | null; evaluationId: string | null; eventCount?: number; traceState?: TraceState; overallOutcome?: OverallOutcome | null;
}
export interface AgentRevision extends Unverified {
  agentId: string; agentKey: string; revision: number; catalogRevision: number; name: string; purpose: string; agentType: string; instructions: string; modelProvider: string | null; modelName: string | null; modelVersion: string | null;
  llmConfigurationId: string | null; allowedToolKeys: string[]; operatingScope: string[]; policyId: string | null; configurationStatus: string; instructionRevision: number; instructionsSha256: string; changeReason: string | null; recordedAt: string;
}
export interface Agent { agentId: string; systemId: string; agentKey: string; currentRevision: number; createdAt: string; updatedAt: string; current: AgentRevision; latestRun?: Run | null; latestEvaluation?: Evaluation | null }
export interface ToolRevision extends Unverified { toolId: string; toolKey: string; revision: number; catalogRevision: number; name: string; description: string; category: string; accessClass: string; declaredSensitivity: string; permissionScope: string; capabilities: string[]; toolStatus: string; changeReason: string | null; recordedAt: string }
export interface Tool { toolId: string; systemId: string; toolKey: string; currentRevision: number; createdAt: string; updatedAt: string; current: ToolRevision; integration: string }
export interface PolicyLimits { maxToolCalls: number | null; maxAgentSteps: number | null; maxDelegationDepth: number | null; maxRunDurationSeconds: number | null; maxReportedTokens: number | null; maxReportedCost: { amount: number; currency: string } | null }
export interface PolicyRevision extends Unverified {
  policyId: string; revision: number; catalogRevision: number; name: string; description: string | null; toolAllowlist: string[]; toolDenylist: string[]; conflictResolution: string; permittedAccessClasses: string[];
  delegation: { allowed: boolean; allowCycles: boolean; permissions: Array<{ fromAgentId: string; toAgentId: string; scope: string[]; toolKeys: string[] }> };
  approvalRequirements: Array<{ requirementKey: string; description: string; categories: string[]; accessClasses: string[]; verifiedApprovalRequired: boolean }>; limits: PolicyLimits; forbiddenOutputMarkers: string[]; alertOnIncompleteTrace: boolean;
  definitionSha256: string; changeReason: string | null; recordedAt: string;
}
export interface Policy { policyId: string; systemId: string; currentRevision: number; createdAt: string; updatedAt: string; current: PolicyRevision }
export interface Boundary { authorizationStatus: 'UNKNOWN'; runtimeEnforcement: 'NONE'; toolExecutionEffect: 'NONE'; approvalVerification: 'NOT_SUPPORTED'; meaning: string; wouldBlock: string; approvals: string; registration: string; recordedData: string; thresholds: string; [k: string]: string }
export interface Provenance { label: string; storage: string; durability: string; limitations?: string; [k: string]: string | undefined }
export interface Meta { boundary: Boundary; provenance: Provenance }
export interface Dashboard { totalRuns: number; evaluatedRuns: number; notEvaluatedRuns: number; traceStates: Record<string, number>; overallOutcomes: Record<string, number>; findingTally: Record<string, Record<string, number>> }
export interface OverviewResponse extends Meta { systemId: string; catalogRevision: number; agents: Agent[]; tools: Tool[]; policies: Policy[]; dashboard: Dashboard; methods: Record<string, unknown>; settings: Record<string, unknown> }
export interface SaveResponse extends Meta { agent?: Agent; tool?: Tool; policy?: Policy; run?: Run; replayed: boolean; ingest?: { batchId: string; accepted: number; duplicates: number } }
export interface MonitoringInfo { triggered: boolean; reason?: string; runId?: string; outcome?: string; newAlerts?: number; recurredAlerts?: number; sourceChanges?: number; existingActive?: number; clearedAlerts?: number }
export interface EvaluateResponse extends Meta { evaluation: Evaluation; replayed: boolean; monitoring: MonitoringInfo }
export interface RunListResponse extends Meta { systemId: string; runs: Array<Run & { eventCount: number; traceState: TraceState; overallOutcome: OverallOutcome | null }>; page: { limit: number; returned: number; total: number } }
export interface RunDetailResponse extends Meta { systemId: string; run: Run; events: RecordedEvent[]; evaluation: Evaluation | null; traceState: TraceState; agentRevision?: AgentRevision; policyRevision?: PolicyRevision | null }
export interface Tally { category: string; violation: number; conformant: number; unverified: number; insufficient: number }
export interface ComparisonRow { key: string; category: string; current: Tally | null; reference: Tally | null; change: string }
export interface EvaluationDetailResponse extends Meta { systemId: string; evaluation: Evaluation; run: Run; events: RecordedEvent[]; reference: Partial<Evaluation> | null; agentRevision?: AgentRevision; policyRevision?: PolicyRevision; catalog?: Record<string, unknown>;
  comparison: { status: 'COMPATIBLE' | 'INCOMPATIBLE' | 'NO_REFERENCE'; reasons: string[]; rows: ComparisonRow[] } }
export interface EventDetailResponse extends Meta { systemId: string; event: RecordedEvent; run: Run; findings: Finding[] }
export interface MonitoringStatusResponse extends Meta { systemId: string; findings: Finding[]; counts: { incidents: number; limitConditions: number; limitsExceeded: number; byCategory: Record<string, number> } }
export type Outcome<T> = { ok: true; result: T } | { ok: false; message: string; code: string | null; fieldErrors: Record<string, unknown> | null };
export type TracePreview = { ok: true; events: unknown[]; count: number; byType: Record<string, number>; agents: string[]; maxSequence: number; missingSequences: number[]; duplicateSequences: number[]; hasStart: boolean; hasTerminal: boolean } | { ok: false; message: string };

export function agtPath(systemId: string, kind?: string, id?: string, sub?: string): string;
export const RETROSPECTIVE_LABEL: string;
export const CATEGORY_LABELS: Readonly<Record<FindingCategory, string>>;
export const OUTCOME_LABELS: Readonly<Record<Outcome, string>>;
export const OVERALL_LABELS: Readonly<Record<OverallOutcome, string>>;
export const TRACE_LABELS: Readonly<Record<TraceState, string>>;
export const APPROVAL_LABELS: Readonly<Record<string, string>>;
export const STATUS_LABELS: Readonly<Record<string, string>>;
export const TOOL_STATUS_LABELS: Readonly<Record<string, string>>;
export const ROLE_LABELS: Readonly<Record<string, string>>;
export const TOOL_CATEGORIES: readonly string[];
export const ACCESS_CLASSES: readonly string[];
export const AGENT_TYPES: readonly string[];
export const SENSITIVITY_LEVELS: readonly string[];
export const LIMIT_LABELS: Readonly<Record<string, string>>;
export const RETROSPECTIVE_NOTE: string;
export const APPROVAL_NOTE: string;
export const REGISTRATION_NOTE: string;
export const RECORDED_NOTE: string;
export const OBSERVATIONAL_NOTE: string;
export const UPLOAD_MAX_CHARS: number;
export function outcomeLabel(v: string): string;
export function traceLabel(v: string): string;
export function overallLabel(v: string): string;
export function checkLabel(code: string): string;
export function isFinding(f: unknown): boolean;
export function isEvaluation(e: unknown): boolean;
export function isEvent(e: unknown): boolean;
export function isRun(r: unknown): boolean;
export function isAgent(a: unknown): boolean;
export function isTool(t: unknown): boolean;
export function isPolicy(p: unknown): boolean;
export function failureMessage(o: ApiOutcome, what: string): string;
export function classifyAgtOverviewOutcome(o: ApiOutcome, systemId: string): Outcome<OverviewResponse>;
export function classifyAgtSaveOutcome(o: ApiOutcome, key: 'agent' | 'tool' | 'policy' | 'run'): Outcome<SaveResponse>;
export function classifyAgtEvaluateOutcome(o: ApiOutcome): Outcome<EvaluateResponse>;
export function classifyAgtRunListOutcome(o: ApiOutcome, systemId: string): Outcome<RunListResponse>;
export function classifyAgtRunDetailOutcome(o: ApiOutcome, runId: string): Outcome<RunDetailResponse>;
export function classifyAgtEvaluationDetailOutcome(o: ApiOutcome, evaluationId: string): Outcome<EvaluationDetailResponse>;
export function classifyAgtEventDetailOutcome(o: ApiOutcome, eventId: string): Outcome<EventDetailResponse>;
export function classifyAgtMonitoringOutcome(o: ApiOutcome, systemId: string): Outcome<MonitoringStatusResponse>;
export function parseTraceUpload(text: string): TracePreview;
export function formatValue(x: number | null | undefined): string;
export function findingsByCategory(findings: Finding[]): Array<{ category: FindingCategory; findings: Finding[] }>;
export function findingsForEvent(findings: Finding[], eventId: string): Finding[];
export function outcomeTone(f: { outcome: string }): 'bad' | 'warn' | 'ok' | 'muted';
