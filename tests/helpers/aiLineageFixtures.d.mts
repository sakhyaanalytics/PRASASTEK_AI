// QUICKWIN-21 — types of the synthetic AI lineage fixtures (tests only).
/* eslint-disable @typescript-eslint/no-explicit-any -- loosely-typed API responses in test fixtures only */
export const REG: string;
export function lin(id: string, rest?: string): string;
export function call(base: string, p: string, body?: unknown, o?: { method?: string; headers?: Record<string, string> }): Promise<{ status: number; body: Record<string, any> | null; text: string; headers: Headers }>;
export function must(r: { status: number; body: Record<string, any> | null; text: string }, status?: number): any;
export function traceWithUnregisteredTool(): Array<Record<string, unknown>>;
export function seedLineageSystem(base: string, name: string, opts?: { withAgents?: boolean; withLlm?: boolean; withMonitoring?: boolean }): Promise<Record<string, any>>;
