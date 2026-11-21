import type { ApiOutcome } from './apiClient.d.mts';

export interface AgentPending {
  decisionId: string;
  amount: number;
}

export interface AgentProposeResponse {
  decisionId: string;
  effect: 'ALLOW' | 'DENY' | 'REQUIRE_APPROVAL';
  reason: string;
  pending: AgentPending | null;
}

export interface AgentResolveResponse {
  effect: 'APPROVED' | 'DENIED';
  executed: boolean;
  note: string;
}

export type AgentProposeOutcome =
  | { ok: true; result: AgentProposeResponse }
  | { ok: false; message: string };

export type AgentResolveOutcome =
  | { ok: true; result: AgentResolveResponse }
  | { ok: false; message: string };

export function isAgentProposeResponse(value: unknown): value is AgentProposeResponse;
export function isAgentResolveResponse(value: unknown): value is AgentResolveResponse;
export function classifyAgentProposeOutcome(outcome: ApiOutcome<unknown>): AgentProposeOutcome;
export function classifyAgentResolveOutcome(outcome: ApiOutcome<unknown>): AgentResolveOutcome;
