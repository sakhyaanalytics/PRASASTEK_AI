// QUICKWIN-19 — types of the synthetic LLM / RAG fixtures (tests only).
export interface FixtureExecution { testCaseKey: string; input: string; response: string; retrievals: Array<{ chunkRef: string; rank: number }>; citations: string[]; latencyMs?: number; promptTokens?: number; completionTokens?: number }
export const RAG_CONFIG: Readonly<Record<string, unknown>>;
export const LLM_CONFIG: Readonly<Record<string, unknown>>;
export const PROMPT: Readonly<{ name: string; purpose: string; content: string }>;
export const PROMPT_REVISION_2: string;
export const SOURCE: Readonly<{ sourceKey: string; title: string; description: string }>;
export const DOCUMENTS: ReadonlyArray<{ documentKey: string; title: string; chunks: Array<{ chunkKey: string; text: string }> }>;
export const SHIPPING_CSV: string;
export const TEST_CASES: ReadonlyArray<Record<string, unknown> & { testCaseKey: string; input: string }>;
export const EXEC_BREACHING: ReadonlyArray<FixtureExecution>;
export const EXEC_RESOLVED: ReadonlyArray<FixtureExecution>;
export const EXEC_INSUFFICIENT: ReadonlyArray<FixtureExecution>;
export const EXEC_PARTIAL: ReadonlyArray<FixtureExecution>;
export const LLM_TEST_CASES: ReadonlyArray<Record<string, unknown> & { testCaseKey: string; input: string }>;
