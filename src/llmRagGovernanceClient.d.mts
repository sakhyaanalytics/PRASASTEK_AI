import type { ApiOutcome } from './apiClient.d.mts';

export type AppType = 'LLM' | 'RAG';
export type FindingOutcome = 'NO_BREACH' | 'BREACH' | 'NOT_EVALUATED';
export type MetricStatus = 'EVALUATED' | 'NOT_APPLICABLE' | 'NOT_EVALUATED';
export type Direction = 'BELOW_MINIMUM' | 'ABOVE_MAXIMUM';
export interface Unverified { recordedBy: null; actorVerification: 'unverified' }
export interface Metric { testCaseKey: string; metricId: string; metricVersion: string; status: MetricStatus; value: number | null; reason: string | null; detail: Record<string, unknown> }
export interface Finding {
  evaluationId: string; configurationRevision: number; role: string; suiteId: string; suiteRevision: number; testCaseKey: string; testCaseRevision: number; testCategory: string; checkType: string; checkKey: string;
  metricId: string; metricVersion: string; direction: Direction; value: number | null; threshold: number; outcome: FindingOutcome; reason: string | null; evaluatedAt: string; detail?: Record<string, unknown>;
}
export interface ChunkProvenance { registered: boolean; chunkKey: string; chunkId?: string; documentId?: string; documentKey?: string; documentRevision?: number; documentTitle?: string; knowledgeSourceId?: string; sourceKey?: string | null; textSha256?: string }
export interface Execution {
  testCaseKey: string; ordinal: number; input: string; response: string; responseSha256: string; retrievals: Array<{ chunkRef: string; rank: number; provenance?: ChunkProvenance }>;
  citations: Array<string | { chunkRef: string; provenance: ChunkProvenance }>; latencyMs: number | null; promptTokens: number | null; completionTokens: number | null; suppliedMetadata: 'USER_SUPPLIED_UNVERIFIED';
}
export interface Aggregate { n: number; mean: number | null; notApplicable: number; notEvaluated: number }
export interface EvaluationSummary {
  counts: { testCases: number; executed: number; missing: number; coverage: number; minimumCaseCoverage: number };
  findingCounts: { total: number; breach: number; noBreach: number; notEvaluated: number };
  byCheck: Record<string, { breach: number; noBreach: number; notEvaluated: number }>;
  aggregates: Record<string, Aggregate>;
  caseOutcomes: { passed: number; breached: number; notFullyEvaluated: number };
  semanticGrounding: string; semanticCorrectness: string; suppliedMetadata: string;
  testCaseOutcomes: Array<{ testCaseKey: string; testCaseRevision: number; category: string; status: string }>;
}
export interface Evaluation extends Unverified {
  evaluationId: string; windowId: string; systemId: string; configurationId: string; configurationRevision: number; applicationType: AppType; modelProvider: string; modelName: string; modelVersion: string;
  role: 'CURRENT' | 'REFERENCE'; label: string | null; suiteId: string; suiteRevision: number; promptTemplateId: string; promptRevision: number; knowledgeSnapshotId: string | null; referenceEvaluationId: string | null;
  windowStart: string; windowEnd: string; sourceName: string; provenance: string; sourceSha256: string; sourceBytes: number; executionCount: number; submittedAt: string; evaluatedAt: string;
  coverageStatus: 'COMPLETE' | 'PARTIAL' | 'INSUFFICIENT'; overallStatus: string; summary: EvaluationSummary; metricVersions: Record<string, string>; findings: Finding[]; executions?: Execution[]; metrics?: Metric[];
}
export interface PromptRevision extends Unverified { promptTemplateId: string; revision: number; configurationId: string; configurationRevision: number; modelVersion: string; content?: string; contentLength: number; variables: string[]; contentSha256: string; changeDescription: string | null; approvalState: 'NOT_APPROVED'; recordedAt: string }
export interface Prompt { promptTemplateId: string; configurationId: string; systemId: string; name: string; purpose: string; currentRevision: number; createdAt: string; updatedAt: string; current: PromptRevision & { content: string } }
export interface KnowledgeSource extends Unverified { knowledgeSourceId: string; configurationId: string; systemId: string; sourceKey: string; title: string; description: string; trustState: 'NOT_VERIFIED'; recordedAt: string }
export interface Chunk { chunkId: string; documentId: string; documentRevision: number; chunkKey: string; ordinal: number; text?: string; textLength?: number; textSha256: string }
export interface DocumentRevision extends Unverified { documentId: string; revision: number; title: string; sourceFormat: 'JSON' | 'CSV'; chunkCount: number; contentSha256: string; changeDescription: string | null; recordedAt: string }
export interface KnowledgeDocument { documentId: string; knowledgeSourceId: string; configurationId: string; systemId: string; documentKey: string; currentRevision: number; createdAt: string; updatedAt: string; current: DocumentRevision; chunks?: Chunk[] }
export interface Snapshot extends Unverified { snapshotId: string; configurationId: string; systemId: string; label: string; snapshotSha256: string; documentCount: number; chunkCount: number; recordedAt: string }
export interface TestCase {
  testCaseKey: string; testCaseRevision: number; category: string; input: string; expectedAnswer: string | null; requiredAssertions: string[]; forbiddenMarkers: string[]; refusalMarkers: string[]; expectedCitations: string[];
  citationValidity: boolean; retrieval: { k: number; relevantChunkRefs: string[]; nonRelevantChunkRefs: string[]; judgment: 'COMPLETE' | 'PARTIAL' } | null; adversarialChunkRefs: string[];
  thresholds: { minTokenF1: number; requireExactMatch: boolean; minAssertionCoverage: number; minPrecisionAtK: number; minRecallAtK: number; minCitationValidity: number; minCitationCoverage: number }; limitations: string | null; rubricSha256: string; ordinal: number;
}
export interface SuiteRevision extends Unverified { suiteId: string; revision: number; configurationId: string; knowledgeSnapshotId: string | null; minimumCaseCoverage: number; testCaseCount: number; changeReason: string | null; recordedAt: string; testCases: TestCase[] }
export interface Suite { suiteId: string; configurationId: string; systemId: string; name: string; currentRevision: number; createdAt: string; updatedAt: string; current: SuiteRevision }
export interface Configuration extends Unverified {
  configurationId: string; systemId: string; revision: number; applicationType: AppType; applicationName: string; modelProvider: string; modelName: string; modelVersion: string; purpose: string;
  generationConfig: Record<string, string | number | boolean> | null; retrievalConfig: { topK: number | null; description: string | null } | null; changeReason: string | null; recordedAt: string; createdAt: string; updatedAt: string;
  activeReferenceEvaluationId: string | null; activeReference: Evaluation | null; latestEvaluation: Evaluation | null; evaluationCount: number;
  prompts: Prompt[]; knowledgeSources: KnowledgeSource[]; documents: KnowledgeDocument[]; snapshots: Snapshot[]; suites: Suite[];
}
export interface Boundary { authorizationStatus: 'UNKNOWN'; liveInference: 'NONE'; [k: string]: string }
export interface OverviewResponse { systemId: string; configurations: Configuration[]; methods: Record<string, unknown>; settings: Record<string, unknown>; boundary: Boundary; provenance: Record<string, string> }
export interface Monitoring { triggered: boolean; reason?: string; runId?: string; outcome?: string; newAlerts?: number; recurredAlerts?: number; clearedAlerts?: number; existingActive?: number; sourceChanges?: number }
export interface EvaluationSaveResponse { evaluation: Evaluation; replayed: boolean; monitoring: Monitoring }
export interface Comparison { status: 'COMPARABLE' | 'NOT_COMPARABLE' | 'NO_REFERENCE'; reasons: string[]; metrics: Array<{ metricId: string; reference: { mean: number | null; n: number }; current: { mean: number | null; n: number }; delta: number | null }>;
  checks: Array<{ checkKey: string; testCaseKey: string; checkType: string; reference: { outcome: string; value: number | null } | null; current: { outcome: string; value: number | null }; change: string }>;
  differences: Array<{ what: string; reference: string; current: string }> }
export interface EvaluationDetailResponse { systemId: string; evaluation: Evaluation & { executions: Execution[]; metrics: Metric[] }; testCases: TestCase[]; reference: Evaluation | null; comparison: Comparison;
  configurationRevision: Record<string, unknown> | null; prompt: PromptRevision | null; lineage: Record<string, unknown>; methods: Record<string, unknown> }
export interface EvaluationListResponse { systemId: string; evaluations: Evaluation[]; page: { limit: number; returned: number; total: number } }
export interface PromptDetailResponse { prompt: Prompt; revisions: Array<PromptRevision & { content: string }> }
export interface MonitoringStatusResponse { systemId: string; findings: Array<{ configurationId: string; checkKey: string; checkType: string; testCaseKey: string; testCaseRevision: number; outcome: string; value: number | null; threshold: number; evaluationId: string; evaluatedAt: string; checkCurrentlyConfigured: boolean }>;
  counts: { checks: number; breaches: number; suspendedBreaches: number } }
type Failure = { ok: false; message: string; code: string | null; fieldErrors: Record<string, string> | null; evaluationId: string | null };
type Outcome<T> = { ok: true; result: T } | Failure;
export type SaveKey = 'configuration' | 'prompt' | 'source' | 'document' | 'snapshot' | 'suite';
export interface SaveResponse { replayed: boolean; configuration: Configuration; prompt: Prompt; source: KnowledgeSource; document: KnowledgeDocument & { chunks: Chunk[] }; snapshot: Snapshot; suite: Suite }

export function llmPath(systemId: string, kind?: string, id?: string): string;
export function llmEvaluationsPath(systemId: string, configurationId?: string | null): string;
export const APP_TYPE_LABELS: Readonly<Record<AppType, string>>;
export const CATEGORY_LABELS: Readonly<Record<string, string>>;
export const CHECK_LABELS: Readonly<Record<string, string>>;
export const BREACH_LABELS: Readonly<Record<string, string>>;
export const METRIC_LABELS: Readonly<Record<string, string>>;
export const METRIC_FORMULAS: Readonly<Record<string, string>>;
export const FINDING_LABELS: Readonly<Record<FindingOutcome, string>>;
export const METRIC_STATUS_LABELS: Readonly<Record<MetricStatus, string>>;
export const OVERALL_LABELS: Readonly<Record<string, string>>;
export const COVERAGE_LABELS: Readonly<Record<string, string>>;
export const ROLE_LABELS: Readonly<Record<'CURRENT' | 'REFERENCE', string>>;
export const CHANGE_LABELS: Readonly<Record<string, string>>;
export const DIRECTION_TEXT: Readonly<Record<Direction, string>>;
export const SEMANTIC_NOTE: string;
export const OBSERVATIONAL_NOTE: string;
export const PROVIDER_NOTE: string;
export const RECORDED_NOTE: string;
export const INJECTION_NOTE: string;
export const UPLOAD_MAX_CHARS: number;
export const DASHBOARD_METRICS: readonly string[];
export function overallLabel(v: string): string;
export function metricLabel(id: string): string;
export function findingText(f: { outcome: string; checkType: string }): string;
export function isMetric(m: unknown): boolean;
export function isFinding(f: unknown): boolean;
export function isEvaluation(e: unknown): boolean;
export function isConfiguration(c: unknown): boolean;
export function isPrompt(p: unknown): boolean;
export function isDocument(d: unknown): boolean;
export function isSnapshot(s: unknown): boolean;
export function isSuite(s: unknown): boolean;
export function failureMessage(o: ApiOutcome, what: string): string;
export function classifyLlmOverviewOutcome(o: ApiOutcome, systemId: string): Outcome<OverviewResponse>;
export function classifyLlmSaveOutcome(o: ApiOutcome, key: SaveKey): Outcome<SaveResponse>;
export function classifyLlmEvaluationSaveOutcome(o: ApiOutcome): Outcome<EvaluationSaveResponse>;
export function classifyLlmEvaluationListOutcome(o: ApiOutcome, systemId: string): Outcome<EvaluationListResponse>;
export function classifyLlmEvaluationDetailOutcome(o: ApiOutcome, evaluationId: string): Outcome<EvaluationDetailResponse>;
export function classifyLlmPromptDetailOutcome(o: ApiOutcome): Outcome<PromptDetailResponse>;
export function classifyLlmMonitoringOutcome(o: ApiOutcome, systemId: string): Outcome<MonitoringStatusResponse>;
export function parseTestCasesUpload(text: string): { ok: true; testCases: unknown[]; rows: Array<{ key: string; category: string; checks: string[] }>; duplicates: string[] } | { ok: false; message: string };
export function parseExecutionsUpload(text: string, suiteKeys: string[]): { ok: true; executions: unknown[]; count: number; matched: string[]; unknown: string[]; missing: string[]; duplicates: string[]; withRetrievals: number } | { ok: false; message: string };
export function parseDocumentUpload(name: string, text: string): { ok: true; format: 'JSON' | 'CSV'; body: Record<string, unknown>; chunkCount: number; keys: string[] } | { ok: false; message: string };
export function parseGenerationConfig(text: string): { ok: true; value: Record<string, string | number | boolean> | null } | { ok: false; message: string };
export function lineDiff(before: string, after: string): Array<{ kind: 'same' | 'added' | 'removed'; text: string }>;
export function formatValue(x: number | null | undefined): string;
export function formatPct(x: number | null | undefined): string;
export function thresholdText(f: { direction: Direction; threshold: number }): string;
export function findingsByCase(findings: Finding[]): Array<{ testCaseKey: string; findings: Finding[]; outcome: FindingOutcome }>;
