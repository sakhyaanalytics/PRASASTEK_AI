// QUICKWIN-26 — types for the unified continuous assurance client.
export type Resource = 'checks' | 'overview' | 'evaluations' | 'compare' | 'systems' | 'open-concerns';
export type Tone = 'ok' | 'warn' | 'bad' | 'muted';
export const CA_PATH: string;
export function caPath(resource: Resource, id?: string, sub?: 'observations' | 'sources' | 'export', query?: Record<string, string>): string;

type Labels = Readonly<Record<string, string>>;
export const CATEGORY_LABELS: Labels;
export const APPLICABILITY_LABELS: Labels;
export const HEALTH_LABELS: Labels;
export const AREA_STATE_LABELS: Labels;
export const FRESHNESS_LABELS: Labels;
export const DIGEST_KIND_LABELS: Labels;
export const CHANGE_LABELS: Labels;
export const COMPARABILITY_LABELS: Labels;
export const SCOPE_LABELS: Labels;
export const DUE_LABELS: Labels;
export const METRIC_LABELS: Labels;
export const METRIC_KEYS: readonly string[];
export const BOUNDARY_NOTE: string;
export const READ_ONLY_NOTE: string;
export const COMPARISON_NOTE: string;
export const METRICS_NOTE: string;
export const FRESHNESS_NOTE: string;
export function labelOf(labels: Labels, v: unknown): string;

export type Scope = { kind: 'ENTERPRISE' | 'AI_SYSTEM'; systemId: string | null; key: string };
export type Metric = { count: number; denominator: number; population: string; value: string; notDeterminedReason?: string };
export type Counts = { total: number; attention: number; byCategory: Record<string, number>; byDomain: Record<string, number> };
export type SourceRef = {
  ordinal?: number; sourceType: string; sourceArea: string | null; sourceModule: string | null; sourceId: string | null; sourceSystemId: string | null; revisionToken: string | null;
  recordedState: string | null; recordedLabel: string | null; recordedAt: string | null; digest: string | null; digestKind: string; availability: string;
  freshness?: string; currentRevisionToken?: string | null; currentState?: string | null;
};
export type Observation = {
  observationId: string; evaluationId?: string; ordinal?: number; checkId: string; checkVersion: number; domain: string; systemId: string | null; subjectType: string; subjectId: string | null;
  category: string; applicability: string; condition: string; rationale: string; limitations: string[]; health: string; identityKey: string; fingerprint: string; sources: SourceRef[];
};
export type EvaluationSummary = {
  evaluationId: string; scope: Scope; checksetVersion: string; evaluatedAt: string; health: string; declaredEvaluator: string; evaluatorIdentity: string; observationCount: number;
  counts: Counts; previousEvaluationId: string | null; contentSha256: string; immutable: true;
};
export type SourceHealth = { sourceArea: string; module: string; label: string; state: string; recordsRead: number; detail: string | null };
export type Integrity = { storedSha256: string; recomputedSha256: string; matches: boolean; algorithm?: string };
export type Coverage = { domain: string; title: string; checks: string[]; observations: number; systems: number; byCategory: Record<string, number>; attention: number; documented: Metric };
export type Common = { boundary: Record<string, string>; nonCertificationStatement: string };
export type CheckDef = {
  checkId: string; version: number; domain: string; title: string; scope: string; reference: string; description: string; applicability: string; requiredSources: string[];
  evaluationLogic: string; limitations: string[]; nonCertification: string;
};
export type ChecksResult = Common & {
  checksetVersion: string; methodVersion: string; checks: CheckDef[]; domains: Record<string, string>; sourceAreas: Record<string, { module: string; label: string }>;
  methods: Record<string, string>; limitations: string[]; monitoringIntegration: string; changeExplanations: Record<string, string>;
};
export type AttentionItem = { observationId: string; checkId: string; domain: string; systemId: string | null; subjectType: string; subjectId: string | null; category: string; condition: string; rationale: string };
export type ChangeSummary = { previousEvaluationId: string; comparability: string; byPrimary?: Record<string, number>; comparabilityLimitations?: string[]; reason?: string };
export type OverviewResult = Common & {
  state: 'NOT_EVALUATED' | 'EVALUATED'; message?: string; registeredSystemsNow: number; recentEvaluations: EvaluationSummary[]; totalEvaluations: number; checksetVersion: string; checkCount: number;
  limitations: string[]; methods: Record<string, string>;
  latestEnterpriseEvaluation: (EvaluationSummary & { integrity: Integrity; sourceHealth: SourceHealth[]; boundarySinceEvaluation: { tablesWithNewRecords: string[]; note: string } }) | null;
  metrics: Record<string, Metric> | null; coverage: Coverage[] | null; changesSincePrevious: ChangeSummary | null; attention: AttentionItem[]; attentionTotal?: number;
};
export type EvaluationListResult = Common & { items: EvaluationSummary[]; total: number; ordering: string };
export type EvaluationDetail = Common & {
  evaluation: EvaluationSummary & { methodVersion: string; requestedAt: string; asOfDate: string; note: string | null; systemsInScope: number; systemsEvaluated: number; limitations: string[]; snapshotBoundary: unknown; observationsSha256: string };
  sourceHealth: SourceHealth[]; integrity: Integrity; boundarySinceEvaluation: { tablesWithNewRecords: string[]; note: string }; metrics: Record<string, Metric>; coverage: Coverage[]; limitations: string[];
};
export type EvaluateResult = Common & { replayed: boolean; evaluationId: string; evaluation: EvaluationSummary; sourceHealth: SourceHealth[]; integrity: Integrity; sourceRecordsChanged: 0; note: string };
export type ObservationsResult = Common & { evaluationId: string; items: Observation[]; total: number; limit: number; offset: number; freshnessNote: string };
export type SourcesResult = Common & { evaluationId: string; items: Array<SourceRef & { observationId: string; checkId: string; domain: string; systemId: string | null; category: string }>; total: number; limit: number; offset: number };
export type Change = {
  identityKey: string; checkId: string; domain: string; systemId: string | null; subjectType: string; subjectId: string | null; primary: string; changeTypes: string[]; explanation: string;
  base: { observationId: string | null; category: string; applicability: string; condition: string; health: string; fingerprint: string } | null;
  target: { observationId: string | null; category: string; applicability: string; condition: string; health: string; fingerprint: string } | null;
  sourceChanges: Array<{ change: string; sourceType: string; sourceId: string | null; baseToken: string | null; targetToken: string | null }>;
};
export type CompareResult = Common & {
  base: EvaluationSummary; target: EvaluationSummary; comparability: string; comparabilityLimitations: string[]; summary: Record<string, number>; byPrimary: Record<string, number>; changes: Change[]; note: string;
};
export type SystemResult = Common & {
  state: 'NOT_EVALUATED' | 'EVALUATED'; message?: string;
  system: { systemId: string; name: string; owner: string; lifecycleStage: string; systemType: string; revision: number; registeredAt: string; ownerAuthority: string };
  history: EvaluationSummary[]; latestEvaluationId: string | null; latestEvaluation?: EvaluationSummary; observations: Observation[]; counts: Record<string, number> | null;
  changesSincePrevious: { previousEvaluationId: string; comparability: string; byPrimary: Record<string, number>; changes: Change[] } | null;
};
export type Concern = {
  module: string; recordType: string; recordId: string; systemId: string | null; systemName: string | null; title: string; recordedState: string; severity: string | null; declaredOwner: string | null;
  ownerBasis: string; openedAt: string | null; ageDays: number | null; dueDate: string | null; dueState: string;
  link: { target: 'monitoring' | 'registered' | 'operating'; systemId: string | null; section: string | null; recordId: string };
};
export type OpenConcernsResult = Common & { asOf: string; items: Concern[]; total: number; byModule: Record<string, number>; truncated: string[]; readOnly: true; note: string };

export type Failure = { ok: false; message: string; code: string | null; fieldErrors: Record<string, string> | null; currentLatestEvaluationId: string | null };
export type Outcome<T> = { ok: true; result: T } | Failure;

export function boundaryOk(d: unknown): boolean;
export function isMetric(m: unknown): boolean;
export function isSourceRef(r: unknown): boolean;
export function isObservation(o: unknown): boolean;
export function isEvaluationSummary(e: unknown): boolean;
export function isChange(x: unknown): boolean;
export function isConcern(c: unknown): boolean;
export function failureMessage(o: unknown, what: string): string;
export function classifyChecksOutcome(o: unknown): Outcome<ChecksResult>;
export function classifyOverviewOutcome(o: unknown): Outcome<OverviewResult>;
export function classifyEvaluationListOutcome(o: unknown): Outcome<EvaluationListResult>;
export function classifyEvaluationDetailOutcome(o: unknown, id: string): Outcome<EvaluationDetail>;
export function classifyEvaluateOutcome(o: unknown): Outcome<EvaluateResult>;
export function classifyObservationsOutcome(o: unknown, id: string): Outcome<ObservationsResult>;
export function classifySourcesOutcome(o: unknown, id: string): Outcome<SourcesResult>;
export function classifyCompareOutcome(o: unknown, base: string, target: string): Outcome<CompareResult>;
export function classifySystemOutcome(o: unknown, systemId: string): Outcome<SystemResult>;
export function classifyOpenConcernsOutcome(o: unknown): Outcome<OpenConcernsResult>;

export type ExportDownload = { ok: true; bytes: ArrayBuffer; fileName: string; mediaType: string; contentSha256: string; digestChecked: boolean } | { ok: false; message: string };
export function downloadCaExport(path: string, deps?: { fetch?: typeof fetch; apiBaseUrl?: string }): Promise<ExportDownload>;

export function categoryTone(c: string): Tone;
export function healthTone(h: string): Tone;
export function freshnessTone(f: string): Tone;
export function changeTone(c: string): Tone;
export function metricText(m: { value: string; notDeterminedReason?: string }): string;
export function scopeText(s: { kind: string; systemId: string | null }, names?: Record<string, string>): string;

export type SourceLink = { target: 'registered' | 'monitoring' | 'operating'; systemId: string | null; section: string | null; recordId: string | null };
export const AREA_SECTIONS: Readonly<Record<string, string>>;
export function sourceLink(ref: { sourceArea: string | null; sourceId: string | null; sourceSystemId: string | null; sourceType: string }, observationSystemId: string | null): SourceLink | null;
export function linkText(link: { target: string; section: string | null }): string;
