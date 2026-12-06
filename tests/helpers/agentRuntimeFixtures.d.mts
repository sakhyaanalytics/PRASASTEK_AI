// QUICKWIN-20 — types of the synthetic agentic runtime fixtures (tests only).
export interface FixtureEvent {
  sourceEventId: string; sequence: number; eventType: string; agentKey: string; timestamp: string; parentSourceEventId?: string;
  tool?: { toolKey: string; action: string }; delegation?: { toAgentKey: string; scope: string[]; toolKeys: string[] };
  approval?: { forSourceEventId: string; decision: string; claimedReviewer?: string; approvalSource?: string; runRef?: string };
  recordedOutcome?: string; outputExcerpt?: string; usage?: { reportedTokens?: number; reportedCost?: { amount: number; currency: string } };
}
export const MARKER: string;
export const TOOLS: ReadonlyArray<Record<string, unknown> & { toolKey: string }>;
export const ORCHESTRATOR: Readonly<Record<string, unknown> & { agentKey: string }>;
export const WORKER: Readonly<Record<string, unknown> & { agentKey: string }>;
export function policy(orchestratorId: string, workerId: string, over?: Record<string, unknown>): Record<string, unknown>;
export function violatingEvents(runRef?: string): FixtureEvent[];
export function conformantEvents(): FixtureEvent[];
export function incompleteEvents(): FixtureEvent[];
