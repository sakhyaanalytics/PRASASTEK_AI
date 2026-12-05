import type { ApiOutcome } from './apiClient.d.mts';

export type TaskType = 'BINARY_CLASSIFICATION' | 'REGRESSION';
export type MetricStatus = 'EVALUATED' | 'NOT_EVALUABLE' | 'INSUFFICIENT_DATA';
export type FindingOutcome = 'NO_THRESHOLD_BREACH' | 'THRESHOLD_EXCEEDED' | 'INSUFFICIENT_DATA' | 'NOT_EVALUABLE';
export interface Metric { metricId: string; metricVersion: string; status: MetricStatus; value: number | null; numerator: number | null; denominator: number | null; unit: string; reason: string | null }
export interface Rate { status: MetricStatus; value: number | null; numerator: number; denominator: number; required: number; reason: string | null }
export interface Confusion { tp: number; tn: number; fp: number; fn: number }
export interface RegressionThreshold { maxRelativeIncrease?: number; absoluteMax?: number }
export interface ValueRef { value: number | null; numerator: number | null; denominator: number | null; status: string }
export interface FindingDetail { rate?: string; group?: ValueRef; reference?: ValueRef | null; current?: ValueRef | null; groupObservations?: number; referenceObservations?: number; required?: number; formula?: string; unit?: string | null; metric?: string; [k: string]: unknown }
export interface GroupComparison { group: string; referenceGroup: string; EQUALIZED_ODDS_MAX?: { status: string; value: number | null }; [k: string]: unknown }
export interface GroupResult {
  groupField: string; group: string; isReference: boolean; observations: number; confusion: Confusion; actualPositive: number; actualNegative: number; predictedPositive: number; predictedNegative: number;
  rates: { SELECTION_RATE: Rate; TRUE_POSITIVE_RATE: Rate; FALSE_POSITIVE_RATE: Rate };
}
export interface Finding {
  evaluationId: string; windowId: string; configurationRevision: number; referenceId: string; checkType: 'PERFORMANCE_COMPARISON' | 'FAIRNESS_DISPARITY'; checkKey: string; metricId: string; metricVersion: string;
  comparison: 'ABSOLUTE_DECREASE' | 'RELATIVE_INCREASE' | 'ABSOLUTE_MAX' | 'ABSOLUTE_DIFFERENCE' | 'RATIO_OUTSIDE_BAND'; groupValue: string | null; referenceGroup: string | null; value: number | null;
  currentValue: number | null; referenceValue: number | null; threshold: number; thresholdUpper: number | null; outcome: FindingOutcome; reason: string | null; evaluatedAt: string; detail?: FindingDetail;
}
export interface EvaluationSummary {
  counts: { records: number; evaluated: number; excluded: number; missingActual: number; missingPrediction: number; labelCoverage: number; minimumRecords: number; sufficient: boolean; ignoredColumns: string[] };
  confusion: Confusion | null; support: { actualPositive: number; actualNegative: number; predictedPositive: number; predictedNegative: number } | null;
  score: { field: string; validCount: number; missing: number; meanActualPositive: number | null; meanActualNegative: number | null; note: string } | null;
  regression: { unit: string; actualRange: { min: number; max: number } | null; predictionRange: { min: number; max: number } | null } | null;
  comparisons: GroupComparison[]; limitations: string[]; labelStatement: string;
  groupCoverage: { field: string; referenceGroup: string; policy: string; missingGroup: number; unrecognized: number; assigned: number; minimumSupport: { groupObservations: number; rateDenominator: number }; sizes: Record<string, number> } | null;
  findings?: { total: number; exceeding: number; unevaluable: number; byOutcome: Record<string, number> };
}
export interface Reference {
  referenceId: string; systemId: string; configurationId: string; configurationRevision: number; referenceVersion: number; modelVersion: string; taskType: TaskType; schemaFingerprint: string; label: 'RECORDED_PERFORMANCE_REFERENCE';
  periodStart: string; periodEnd: string; sourceName: string; sourceSha256: string; sourceBytes: number; recordCount: number; evaluatedCount: number; thresholds: Record<string, unknown>; summary: EvaluationSummary;
  recordedAt: string; recordedBy: null; actorVerification: 'unverified'; identityStatus: string; metrics: Metric[]; groups?: GroupResult[]; active?: boolean;
}
export interface Evaluation {
  evaluationId: string; windowId: string; systemId: string; configurationId: string; configurationRevision: number; modelVersion: string; taskType: TaskType; schemaFingerprint: string; referenceId: string;
  periodStart: string; periodEnd: string; sourceName: string; sourceSha256: string; sourceBytes: number; recordCount: number; evaluatedCount: number; labelCoverage: number; submittedAt: string; evaluatedAt: string;
  overallStatus: string; performanceStatus: string; fairnessStatus: string; summary: EvaluationSummary; thresholds: { performance: Record<string, unknown>; fairness: Record<string, number | null> | null; minimumSupport: Record<string, number> | null };
  minimumSamples: { reference: number; evaluation: number }; metricVersions: Record<string, unknown>; recordedBy: null; actorVerification: 'unverified'; metrics: Metric[]; findings: Finding[]; groups?: GroupResult[];
}
export interface FairnessConfig { groupField: string; groups: string[]; referenceGroup: string; unrecognizedGroupPolicy: 'REJECT' | 'EXCLUDE'; thresholds: { dpDifference: number; eoDifference: number; fprDifference: number; dpRatioMin: number | null }; minimumSupport: { groupObservations: number; rateDenominator: number } }
export interface Configuration {
  configurationId: string; systemId: string; revision: number; modelName: string; modelVersion: string; taskType: TaskType; purpose: string; dataSource: string;
  fields: { actual: string; prediction: string; score: string | null; recordId: string | null }; labels: { positive: string; negative: string } | null; outcomeUnit: string | null;
  performanceThresholds: { [metric: string]: number | RegressionThreshold | undefined }; fairness: FairnessConfig | null; minimumSamples: { reference: number; evaluation: number }; schemaFingerprint: string; metricVersions: Record<string, unknown>;
  changeReason: string | null; referenceReset: boolean; recordedAt: string; subgroupDefinitions: Array<{ groupField: string; groupValue: string; isReference: boolean }>;
  createdAt: string; updatedAt: string; activeReferenceId: string | null; activeReference: Reference | null; latestEvaluation: Evaluation | null; windowCount: number; recordedBy: null; actorVerification: 'unverified'; identityStatus: string;
}
export interface OverviewResponse { systemId: string; configurations: Configuration[]; boundary: Record<string, string>; methods: Record<string, unknown>; settings: Record<string, unknown>; provenance: Record<string, string> }
export interface WindowSaveResponse { evaluation: Evaluation; replayed: boolean; monitoring: { triggered: boolean; reason?: string; runId?: string; outcome?: string; newAlerts?: number; clearedAlerts?: number; recurredAlerts?: number; existingActive?: number } }
export interface EvaluationListResponse { systemId: string; evaluations: Evaluation[]; page: { limit: number; returned: number; total: number } }
export interface EvaluationDetailResponse { systemId: string; evaluation: Evaluation & { groups: GroupResult[] }; reference: Reference; configurationRevision: Configuration | null; methods: Record<string, unknown> }
export type Failure = { ok: false; message: string; code: string | null; fieldErrors: Record<string, string> | null; status?: number | null };
export interface PerfDraft {
  modelName: string; modelVersion: string; taskType: TaskType; purpose: string; dataSource: string; actualField: string; predictionField: string; scoreField: string; recordIdField: string;
  positiveLabel: string; negativeLabel: string; outcomeUnit: string; perf: Record<string, string>; maeRel: string; maeAbs: string; rmseRel: string; rmseAbs: string;
  fairnessEnabled: boolean; groupField: string; groups: string; referenceGroup: string; policy: 'REJECT' | 'EXCLUDE'; dpDifference: string; eoDifference: string; fprDifference: string; dpRatioMin: string;
  groupObservations: string; rateDenominator: string; minReference: string; minEvaluation: string;
}
export type Preview = { ok: true; header: string[]; rows: number; missing: string[]; labelled: number; unlabelled: number | null; groupCounts: Record<string, number> | null; otherGroup: number | null } | { ok: false; message: string };

export function perfPath(systemId: string, kind?: string, id?: string): string;
export function perfEvaluationsPath(systemId: string, configurationId?: string | null): string;
export const TASK_LABELS: Readonly<Record<TaskType, string>>;
export const METRIC_LABELS: Readonly<Record<string, string>>;
export const METRIC_FORMULAS: Readonly<Record<string, string>>;
export const CLASSIFICATION_METRICS: readonly string[];
export const CLASSIFICATION_MONITORED: readonly string[];
export const REGRESSION_METRICS: readonly string[];
export const FAIRNESS_LABELS: Readonly<Record<string, string>>;
export const RATE_LABELS: Readonly<Record<'SELECTION_RATE' | 'TRUE_POSITIVE_RATE' | 'FALSE_POSITIVE_RATE', string>>;
export const COMPARISON_LABELS: Readonly<Record<string, string>>;
export const FINDING_LABELS: Readonly<Record<FindingOutcome, string>>;
export const OVERALL_LABELS: Readonly<Record<string, string>>;
export const METRIC_STATUS_LABELS: Readonly<Record<MetricStatus, string>>;
export const VALID_FINDINGS: readonly FindingOutcome[];
export const REFERENCE_LABEL_TEXT: string;
export const LABEL_STATEMENT: string;
export const THRESHOLD_NOTE: string;
export const FAIRNESS_NOTE: string;
export const GROUP_NOTE: string;
export const OBSERVATIONAL_NOTE: string;
export const DATASET_MAX_CHARS: number;
export const DEFAULTS: Readonly<{ classification: Readonly<Record<string, string>>; disparity: string; groupObservations: string; rateDenominator: string; reference: string; evaluation: string; relative: string }>;
export function overallLabel(v: string): string;
export function findingLabel(v: string): string;
export function metricLabel(id: string): string;
export function isMetric(m: unknown): boolean;
export function isFinding(f: unknown): boolean;
export function isGroup(g: unknown): boolean;
export function isReference(r: unknown): boolean;
export function isEvaluation(e: unknown): boolean;
export function isConfiguration(c: unknown): boolean;
export function failureMessage(o: ApiOutcome<unknown>, what: string): string;
export function classifyPerfOverviewOutcome(o: ApiOutcome<unknown>, systemId: string): { ok: true; result: OverviewResponse } | Failure;
export function classifyPerfConfigurationSaveOutcome(o: ApiOutcome<unknown>): { ok: true; result: { configuration: Configuration; replayed: boolean } } | Failure;
export function classifyReferenceSaveOutcome(o: ApiOutcome<unknown>): { ok: true; result: { reference: Reference; replayed: boolean } } | Failure;
export function classifyPerfWindowSaveOutcome(o: ApiOutcome<unknown>): { ok: true; result: WindowSaveResponse } | (Failure & { evaluationId?: string | null });
export function classifyPerfEvaluationListOutcome(o: ApiOutcome<unknown>, systemId: string): { ok: true; result: EvaluationListResponse } | Failure;
export function classifyPerfEvaluationDetailOutcome(o: ApiOutcome<unknown>, evaluationId: string): { ok: true; result: EvaluationDetailResponse } | Failure;
export function parseGroupList(text: string): string[];
export function validatePerfDraft(d: PerfDraft): Record<string, string>;
export function perfDefinition(d: PerfDraft): Record<string, unknown>;
export function toPerfUpdateRequest(d: PerfDraft, current: Configuration, reason: string, submissionKey: string): Record<string, unknown>;
export function previewLabelledCsv(text: string, o: { columns: string[]; actual: string; groupField?: string | null; groups?: string[] }): Preview;
export function dateToUtc(date: string): string | null;
export function formatValue(x: number | null | undefined): string;
export function formatPct(x: number | null | undefined): string;
export function comparisonText(f: Finding): string;
export function thresholdText(f: Finding): string;
export function breachList(findings: Finding[]): Array<Finding & { ratio: number }>;
