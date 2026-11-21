import type { ApiOutcome } from './apiClient.d.mts';

export interface RagSource {
  label: string;
  id?: string;
}

export interface RagQueryResponse {
  effect: 'ALLOW' | 'DENY';
  answer: string;
  sources: RagSource[];
  policy?: string;
}

export type RagOutcome =
  | { ok: true; result: RagQueryResponse }
  | { ok: false; message: string };

export function isRagQueryResponse(value: unknown): value is RagQueryResponse;
export function classifyRagOutcome(outcome: ApiOutcome<unknown>): RagOutcome;
