import type { ApiOutcome } from './apiClient.d.mts';

export interface HistoryRecord {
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

export interface HistoryResponse {
  records: HistoryRecord[];
  page: { limit: number; returned: number; total: number; nextBefore: number | null };
  filter: { systemId: string | null };
  provenance: { label: string; storage: string; source: string; durability: string; limitations: string };
  integrity: { unreadableRecords: number };
}

export type HistoryOutcome =
  | { ok: true; result: HistoryResponse }
  | { ok: false; reason: 'invalid' | 'forbidden' | 'unavailable' | 'rejected' | 'network'; message: string };

export const HISTORY_PATH: string;
export const HISTORY_DISPLAY_LIMIT: number;
export const PERSISTED_SOURCE_LABEL: string;
export const IN_MEMORY_SOURCE_LABEL: string;
export function isAssessmentEventId(value: unknown): value is string;
export function isHistoryRecord(value: unknown): value is HistoryRecord;
export function isHistoryResponse(value: unknown): value is HistoryResponse;
export function classifyHistoryOutcome(outcome: ApiOutcome<unknown>): HistoryOutcome;
export function withoutPersistedDuplicates<T extends { assessmentEventId?: unknown }>(ledger: T[], persisted: { eventId: string }[]): T[];
export function decisionLabel(decision: string): string;
