import type { ApiOutcome } from './apiClient.d.mts';

export interface SystemRecord {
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

export interface EvidenceRecord {
  id: string;
  name: string;
  system: string;
  control: string;
  status: string;
  type: string;
}

export interface AuditRecord {
  id: string;
  type: string;
  description: string;
  outcome: string;
  at: string;
  /** QUICKWIN-07: server-written link from an in-memory RISK entry to its persisted history record. */
  assessmentEventId?: string;
}

export interface PendingRecord {
  decisionId: string;
  amount: number;
}

export interface StateResponse {
  systems: SystemRecord[];
  evidence: EvidenceRecord[];
  audit: AuditRecord[];
  approvalStatus: string;
  alertRaised: boolean;
  pending: PendingRecord | null;
}

export interface StateNotice {
  message: string;
  severity: 'info' | 'warning' | 'error';
}

export type StateOutcome =
  | { source: 'api'; state: StateResponse; notice: StateNotice }
  | { source: 'local'; state: null; notice: StateNotice };

export function isStateResponse(value: unknown): value is StateResponse;
export function classifyStateOutcome(outcome: ApiOutcome<unknown>): StateOutcome;
export function classifyAuditSourceLabel(source?: string): string;
