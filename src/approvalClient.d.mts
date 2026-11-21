import type { ApiOutcome } from './apiClient.d.mts';

export interface ApprovalResponse {
  approvalStatus: 'APPROVED_DEMO' | 'REJECTED';
}

export type ApprovalOutcome =
  | { ok: true; result: ApprovalResponse }
  | { ok: false; message: string };

export function isApprovalResponse(value: unknown): value is ApprovalResponse;
export function classifyApprovalOutcome(outcome: ApiOutcome<unknown>): ApprovalOutcome;
