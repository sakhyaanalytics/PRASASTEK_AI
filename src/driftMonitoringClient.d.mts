import type { ApiOutcome } from './apiClient.d.mts';

export type FeatureType = 'NUMERIC' | 'CATEGORICAL' | 'NUMERIC_PREDICTION' | 'CATEGORICAL_PREDICTION';
export type MetricId = 'PSI' | 'JSD' | 'MISSING_RATE_SHIFT';
export type Outcome = 'NO_DRIFT_DETECTED' | 'DRIFT_THRESHOLD_EXCEEDED' | 'INSUFFICIENT_DATA' | 'INVALID_INPUT' | 'EVALUATION_FAILED';
export type OverallStatus = Outcome | 'PARTIALLY_EVALUATED';
export interface Thresholds { psi: number; jsd: number; missingRateShift: number }
export interface MonitoredFeature { name: string; type: FeatureType; metricId: 'PSI' | 'JSD'; metricVersion: string; missingMetricId: 'MISSING_RATE_SHIFT' }
export interface NumericBin { kind: 'BELOW_RANGE' | 'IN_RANGE' | 'ABOVE_RANGE'; lower: number | null; upper: number | null; lowerInclusive: boolean; upperInclusive: boolean; count: number; proportion: number }
export interface FeatureProfile {
  featureName: string; featureType: FeatureType; kind: 'NUMERIC' | 'CATEGORICAL'; recordCount: number; validCount: number; missingCount: number; missingRate: number;
  min?: number; max?: number; mean?: number; median?: number; stdDev?: number; constant?: boolean; bins?: NumericBin[];
  cardinality?: number; categories?: Array<{ value: string; count: number; proportion: number }>;
}
export interface Baseline {
  baselineId: string; systemId: string; configurationId: string; configurationRevision: number; baselineVersion: number; modelVersion: string; schemaFingerprint: string; label: 'RECORDED_MONITORING_BASELINE';
  sourceName: string; sourceSha256: string; sourceBytes: number; rowCount: number; ignoredColumns: string[]; recordedAt: string; recordedBy: null; actorVerification: 'unverified'; identityStatus: string;
  active?: boolean; distributions?: FeatureProfile[];
}
export interface FeatureResult {
  evaluationId: string; windowId: string; featureName: string; featureType: FeatureType; metricId: MetricId; metricVersion: string; referenceCount: number; currentCount: number;
  referenceMissingRate: number; currentMissingRate: number; score: number | null; threshold: number; outcome: Outcome; reason: string | null; evaluatedAt: string; detail?: Record<string, unknown> & { belowRangeCount?: number; aboveRangeCount?: number; unseenCategoryCount?: number; unseenCurrentCount?: number; referenceMissing?: number; currentMissing?: number };
}
export interface Evaluation {
  evaluationId: string; windowId: string; systemId: string; configurationId: string; configurationRevision: number; modelVersion: string; baselineId: string; windowStart: string; windowEnd: string;
  sourceName: string; sourceSha256: string; sourceBytes: number; recordCount: number; ignoredColumns: string[]; submittedAt: string; evaluatedAt: string;
  evaluationStatus: 'COMPLETED' | 'PARTIAL' | 'NOT_EVALUABLE'; overallStatus: OverallStatus;
  summary: { featuresMonitored: number; featuresExceeding: number; featuresUnevaluable: number; resultCount: number; byOutcome: Record<Outcome, number> };
  thresholds: Thresholds; minimumSamples: { baseline: number; window: number }; results: FeatureResult[]; recordedBy: null; actorVerification: 'unverified';
}
export interface Configuration {
  configurationId: string; systemId: string; revision: number; modelName: string; modelVersion: string; purpose: string; features: MonitoredFeature[]; thresholds: Thresholds;
  minimumSamples: { baseline: number; window: number }; numericBins: number; methodVersions: Record<string, string>; schemaFingerprint: string; changeReason: string | null; recordedAt: string;
  createdAt: string; updatedAt: string; activeBaselineId: string | null; activeBaseline: Baseline | null; latestEvaluation: Evaluation | null; windowCount: number;
  recordedBy: null; actorVerification: 'unverified'; identityStatus: string;
}
export interface OverviewResponse {
  systemId: string; configurations: Configuration[]; boundary: Record<string, string>; performanceDrift: { status: 'NOT_EVALUATED'; label: string; reason: string };
  methods: Record<string, { metricId: string; version: string; name: string; formula: string; [k: string]: unknown }>; provenance: Record<string, string>;
}
export interface WindowSaveResponse { evaluation: Evaluation; replayed: boolean; monitoring: { triggered: boolean; reason?: string; runId?: string; outcome?: string; newAlerts?: number; clearedAlerts?: number; existingActive?: number } }
export interface EvaluationListResponse { systemId: string; evaluations: Evaluation[]; page: { limit: number; returned: number; total: number } }
export interface EvaluationDetailResponse { systemId: string; evaluation: Evaluation; baseline: Baseline; configurationRevision: Configuration | null }
export type Failure = { ok: false; message: string; code: string | null; fieldErrors: Record<string, string> | null; status?: number | null };
export interface ConfigurationDraft { modelName: string; modelVersion: string; purpose: string; features: Array<{ name: string; type: string }>; psi: string; jsd: string; missingRateShift: string; minBaseline: string; minWindow: string; numericBins: string }
export interface DistributionRow { label: string; reference: number; current: number; referenceCount: number; currentCount: number; contribution: number | null; unseen: boolean }

export function driftPath(systemId: string, kind?: string, id?: string): string;
export function evaluationsPath(systemId: string, configurationId?: string | null): string;
export const FEATURE_TYPE_LABELS: Readonly<Record<FeatureType, string>>;
export const FEATURE_TYPES: readonly FeatureType[];
export const PREDICTION_TYPES: readonly FeatureType[];
export const METRIC_LABELS: Readonly<Record<MetricId, string>>;
export const METRIC_SHORT: Readonly<Record<MetricId, string>>;
export const OUTCOME_LABELS: Readonly<Record<Outcome, string>>;
export const OVERALL_LABELS: Readonly<Record<OverallStatus, string>>;
export const EVALUATION_STATUS_LABELS: Readonly<Record<string, string>>;
export const VALID_OUTCOMES: readonly Outcome[];
export const BASELINE_LABEL_TEXT: string;
export const PERFORMANCE_DRIFT_TEXT: string;
export const THRESHOLD_NOTE: string;
export const INTERPRETATION_LIMITS: string;
export const OBSERVATIONAL_NOTE: string;
export const DATASET_MAX_CHARS: number;
export const DEFAULT_THRESHOLDS: Readonly<Thresholds>;
export const DEFAULT_MINIMUM_SAMPLES: Readonly<{ baseline: number; window: number }>;
export const DEFAULT_NUMERIC_BINS: number;
export function metricForType(type: string): 'PSI' | 'JSD';
export function outcomeLabel(v: string): string;
export function overallLabel(v: string): string;
export function isBaseline(b: unknown): boolean;
export function isResult(r: unknown): boolean;
export function isEvaluation(e: unknown): boolean;
export function isConfiguration(c: unknown): boolean;
export function failureMessage(o: ApiOutcome<unknown>, what: string): string;
export function classifyOverviewOutcome(o: ApiOutcome<unknown>, systemId: string): { ok: true; result: OverviewResponse } | Failure;
export function classifyConfigurationSaveOutcome(o: ApiOutcome<unknown>): { ok: true; result: { configuration: Configuration; replayed: boolean } } | Failure;
export function classifyBaselineSaveOutcome(o: ApiOutcome<unknown>): { ok: true; result: { baseline: Baseline; replayed: boolean } } | Failure;
export function classifyWindowSaveOutcome(o: ApiOutcome<unknown>): { ok: true; result: WindowSaveResponse } | (Failure & { evaluationId?: string | null });
export function classifyEvaluationListOutcome(o: ApiOutcome<unknown>, systemId: string): { ok: true; result: EvaluationListResponse } | Failure;
export function classifyEvaluationDetailOutcome(o: ApiOutcome<unknown>, evaluationId: string): { ok: true; result: EvaluationDetailResponse } | Failure;
export function validateConfigurationDraft(d: ConfigurationDraft): Record<string, string>;
export function draftDefinition(d: ConfigurationDraft): Record<string, unknown>;
export function toCreateConfigurationRequest(d: ConfigurationDraft, submissionKey: string): Record<string, unknown>;
export function toUpdateConfigurationRequest(d: ConfigurationDraft, current: Configuration, reason: string, submissionKey: string): Record<string, unknown>;
export function previewCsv(text: string, features: Array<{ name: string }>): { ok: true; header: string[]; rows: number; missing: string[]; ignored: string[] } | { ok: false; message: string };
export function dateToUtc(date: string): string | null;
export function formatScore(x: number | null): string;
export function formatRate(x: number): string;
export function binLabel(b: { kind: string; lower: number | null; upper: number | null; lowerInclusive: boolean }): string;
export function distributionRows(result: FeatureResult): DistributionRow[];
export function breachRanking(results: FeatureResult[]): Array<FeatureResult & { ratio: number }>;
