import type { ApiOutcome } from './apiClient.d.mts';

export interface RiskEvaluationResponse {
  systemId: string;
  legalGate: string;
  controlGate: string;
  authorizationGate: string;
  decision: string;
  policyVersion: string;
}

export type RiskOutcome =
  | { ok: true; result: RiskEvaluationResponse }
  | { ok: false; message: string };

export function isRiskEvaluationResponse(value: unknown): value is RiskEvaluationResponse;
export function classifyRiskOutcome(outcome: ApiOutcome<unknown>): RiskOutcome;
