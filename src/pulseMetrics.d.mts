import type { ApiOutcome } from './apiClient.d.mts';
import type { SystemRecord, EvidenceRecord, AuditRecord } from './stateClient.d.mts';

export interface CountRow { label: string; count: number }

export const RISK_ORDER: readonly string[];
export const UNASSESSED: string;
export const NOT_RECORDED: string;

export function cleanLabel(value: unknown): string | null;
export function uniqueSystems<T extends { id: string }>(systems: readonly T[]): T[];
export function riskOf(system: Partial<SystemRecord>): string;
export function statusOf(system: Partial<SystemRecord>): string;
export function riskDistribution(systems: readonly SystemRecord[]): CountRow[];
export function statusDistribution(systems: readonly SystemRecord[]): CountRow[];

export interface EvidenceSummary {
  total: number;
  verified: number;
  notVerified: number;
  byStatus: CountRow[];
  unlinked: number;
  freshness: { available: false; reason: string };
}
export function evidenceSummary(evidence: readonly EvidenceRecord[], systems: readonly SystemRecord[]): EvidenceSummary;

export interface ControlAssessment { id: string; applicable: boolean; result: 'satisfied' | 'failed' | 'not-assessed' }
export interface ControlCoverage {
  state: 'assessed' | 'not-assessed';
  percent: number | null;
  satisfied: number;
  failed: number;
  notAssessed: number;
  assessed: number;
  reason: string | null;
}
export function controlCoverage(controlAssessments: unknown): ControlCoverage;
export function referencedControls(evidence: readonly EvidenceRecord[]): number;

export type FindingsSummary =
  | { available: false; open: null; reason: string }
  | { available: true; open: number; reason: null };
export function findingsSummary(findings: unknown): FindingsSummary;

export interface AttentionItem { system: SystemRecord; risk: string; status: string; reasons: string[] }
export function attentionList(systems: readonly SystemRecord[], evidence: readonly EvidenceRecord[]): AttentionItem[];

export function filterSystems(
  systems: readonly SystemRecord[],
  filters?: { search?: string; risk?: string; status?: string },
): SystemRecord[];

export interface HealthState {
  state: 'connected' | 'unavailable';
  mode: string | null;
  version: string | null;
  checkedAt: string | null;
}
export function classifyHealthOutcome(outcome: ApiOutcome<unknown>, now?: Date): HealthState;

export interface DataSource { kind: 'demo' | 'unverified'; label: string; detail: string }
export function detectDataSource(health: { mode: string | null } | null): DataSource;

export const RISK_DECISIONS: readonly string[];
export function parseRiskEvent(record: Partial<AuditRecord> | null | undefined): { systemId: string; decision: string } | null;
export function eventSystemId(record: Partial<AuditRecord> | null | undefined, systems: readonly SystemRecord[]): string | null;
export function findAssessmentEvent(
  audit: readonly AuditRecord[] | null | undefined,
  assessment: { systemId: string; decision: string } | null | undefined,
): AuditRecord | null;
