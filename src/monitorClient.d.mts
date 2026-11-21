import type { ApiOutcome } from './apiClient.d.mts';

export interface MonitorTriggerResponse {
  alertRaised: true;
  description: string;
}

export type MonitorOutcome =
  | { ok: true; result: MonitorTriggerResponse }
  | { ok: false; message: string };

export function isMonitorTriggerResponse(value: unknown): value is MonitorTriggerResponse;
export function classifyMonitorOutcome(outcome: ApiOutcome<unknown>): MonitorOutcome;
