import type { ApiOutcome } from './apiClient.d.mts';

export type AlertSeverity = 'CRITICAL' | 'HIGH' | 'WARNING' | 'INFO';
export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'CLEARED';
export type AlertSection = 'assessment' | 'controls' | 'evidence' | 'reviews' | 'system' | 'drift' | 'performance' | 'llmRag' | 'agentRuntime' | 'aiLineage' | 'thirdPartyRisk' | 'regulatoryCrosswalk' | 'incidents' | 'operatingModel';
export type EvaluationHealth = 'COMPLETE' | 'PARTIAL' | 'FAILED' | 'NOT_EVALUATED';
export interface GovernanceAlert {
  alertId: string; systemId: string; ruleId: string; ruleVersion: number; ruleName: string; severity: AlertSeverity; category: string; sourceType: string;
  sourceRecordId: string; sourceRevision: string; title: string; description: string; context: Record<string, unknown>;
  conditionState: 'ACTIVE' | 'CLEARED'; acknowledgment: 'UNACKNOWLEDGED' | 'ACKNOWLEDGED'; acknowledgedAt: string | null; acknowledgmentNote: string | null;
  acknowledgedBy: null; actorVerification: 'unverified'; evaluationResult: 'CONDITION_PRESENT' | 'CONDITION_ABSENT' | 'SOURCE_UNAVAILABLE';
  firstDetectedAt: string; occurrence: number; occurrenceDetectedAt: string; lastEvaluatedAt: string; lastEvaluationId: string;
  clearedAt: string | null; clearReason: string | null; updatedAt: string; revision: number; status: AlertStatus;
  sourceLink: { systemId: string; section: AlertSection; recordType: string; recordId: string };
}
export interface AlertEvent {
  eventId: string; alertId: string; systemId: string; eventType: string; previousStatus: AlertStatus | null; newStatus: AlertStatus; sourceRevision: string | null;
  evaluationId: string | null; note: string | null; recordedAt: string; resultingRevision: number; recordedBy: null; actorVerification: 'unverified';
}
export interface AlertCounts { total: number; active: number; open: number; acknowledged: number; cleared: number; critical: number; high: number; warning: number; info: number; sourceUnavailable: number }
export interface MonitoringRule {
  ruleId: string; version: number; name: string; category: string; sourceType: string; severity: AlertSeverity; correlation: string; coverage: string;
  description: string; triggerCondition: string; clearCondition: string;
}
export interface EvaluationRun {
  runId: string; rulesetVersion: string; trigger: 'MANUAL' | 'SCHEDULED' | 'STARTUP'; startedAt: string; completedAt: string; outcome: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  systemsEvaluated: number; recordsEvaluated: number; ruleResults: Array<{ ruleId: string; ruleVersion: number; status: 'EVALUATED' | 'SOURCE_UNAVAILABLE'; triggered: number }>;
  newAlerts: number; recurredAlerts: number; sourceChanges: number; existingActive: number; clearedAlerts: number; unavailableAlerts: number; errors: string[]; repeatCount: number; lastRepeatedAt: string | null;
}
export interface AlertListResponse { alerts: GovernanceAlert[]; total: number; counts: AlertCounts; boundary: Record<string, string>; integrity: { unreadableRecords: number } }
export interface SystemAlertsResponse { systemId: string; alerts: GovernanceAlert[]; counts: AlertCounts }
export interface AlertDetailResponse { alert: GovernanceAlert; rule: MonitoringRule; events: AlertEvent[]; page: { limit: number; returned: number; total: number } }
export interface AckResponse { alert: GovernanceAlert; event: AlertEvent; replayed: boolean }
export interface EvaluationResponse { run: EvaluationRun; coalesced: boolean }
export interface LatestEvaluationResponse {
  latest: EvaluationRun | null; latestCompleted: EvaluationRun | null; recent: EvaluationRun[]; totalRuns: number; health: EvaluationHealth; running: boolean;
  lastFailure: { at: string; trigger: string; code: string; message: string; runRecorded: boolean } | null;
  schedule: { mode: 'PERIODIC' | 'ON_DEMAND_ONLY'; intervalSeconds: number | null; nextRunAt: string | null; active: boolean; reason: string | null };
}
export interface RulesResponse { rulesetId: string; rulesetVersion: string; rules: MonitoringRule[]; total: number; boundary: Record<string, string> }
export type ReadFailure = { ok: false; message: string; code: string | null; status?: number | null };

export const ALERTS_PATH: string;
export const RULES_PATH: string;
export const EVALUATIONS_PATH: string;
export const LATEST_EVALUATION_PATH: string;
export function alertPath(id: string): string;
export function acknowledgmentsPath(id: string): string;
export function systemAlertsPath(systemId: string): string;
export function alertListPath(f?: { severity?: string; status?: string; systemId?: string; ruleId?: string; category?: string }): string;
export const SEVERITY_LABELS: Readonly<Record<AlertSeverity, string>>;
export const SEVERITIES: readonly AlertSeverity[];
export const STATUS_LABELS: Readonly<Record<AlertStatus, string>>;
export const STATUSES: readonly AlertStatus[];
export const CATEGORY_LABELS: Readonly<Record<string, string>>;
export const SOURCE_LABELS: Readonly<Record<string, string>>;
export const RESULT_LABELS: Readonly<Record<string, string>>;
export const EVENT_LABELS: Readonly<Record<string, string>>;
export const HEALTH_LABELS: Readonly<Record<EvaluationHealth, string>>;
export const TRIGGER_LABELS: Readonly<Record<string, string>>;
export const SECTION_LABELS: Readonly<Record<AlertSection, string>>;
export const ACK_LIMITATION: string;
export const ACK_NOTE_LIMITS: Readonly<{ min: number; max: number }>;
export const SEVERITY_DISCLAIMER: string;
export const COVERAGE_DISCLAIMER: string;
export function severityLabel(v: string): string;
export function statusLabel(v: string): string;
export function isAlert(a: unknown): boolean;
export function isAlertEvent(e: unknown): boolean;
export function isRun(r: unknown): boolean;
export function failureMessage(outcome: ApiOutcome<unknown>, what: string): string;
export function classifyAlertListOutcome(o: ApiOutcome<unknown>): { ok: true; result: AlertListResponse } | ReadFailure;
export function classifySystemAlertsOutcome(o: ApiOutcome<unknown>, systemId: string): { ok: true; result: SystemAlertsResponse } | ReadFailure;
export function classifyAlertDetailOutcome(o: ApiOutcome<unknown>, alertId: string): { ok: true; result: AlertDetailResponse } | ReadFailure;
export function classifyAcknowledgmentOutcome(o: ApiOutcome<unknown>, alertId: string): { ok: true; result: AckResponse } | ReadFailure;
export function classifyEvaluationOutcome(o: ApiOutcome<unknown>): { ok: true; result: EvaluationResponse } | (ReadFailure & { failure?: { at: string; message: string } | null });
export function classifyLatestEvaluationOutcome(o: ApiOutcome<unknown>): { ok: true; result: LatestEvaluationResponse } | ReadFailure;
export function classifyRulesOutcome(o: ApiOutcome<unknown>): { ok: true; result: RulesResponse } | ReadFailure;
export function validateAckDraft(note: string): { note?: string };
export function toAckRequest(note: string, expectedRevision: number, submissionKey: string): { note: string; expectedRevision: number; submissionKey: string };
export function runSummaryText(run: EvaluationRun): string;
export function contextFacts(ctx: Record<string, unknown>): Array<[string, string]>;
