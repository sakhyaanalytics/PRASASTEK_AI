// QUICKWIN-21 — synthetic AI lineage fixtures (no real models, datasets, suppliers, customers or credentials).
// seedLineageSystem() records one fully governed synthetic AI system through the PUBLIC HTTP API of QW10–QW20
// (risk assessment, control mapping, evidence, review, drift, performance / fairness, LLM / RAG and agent runtime),
// so that lineage discovery can be tested against real stored records. Nothing here writes to the database directly.
import { randomUUID } from 'node:crypto';
import { syntheticCsv, DEMO_FEATURES } from './driftDatasets.mjs';
import { binaryCsv, BINARY_CONFIG, REFERENCE_GROUPS, DISPARITY_GROUPS } from './performanceDatasets.mjs';
import { RAG_CONFIG, PROMPT, SOURCE, DOCUMENTS, TEST_CASES, EXEC_BREACHING } from './llmRagFixtures.mjs';
import { TOOLS, ORCHESTRATOR, WORKER, policy } from './agentRuntimeFixtures.mjs';

export const REG = '/registry/systems';
/** @param {string} id @param {string} [rest] */
export const lin = (id, rest = '') => `${REG}/${id}/ai-lineage${rest}`;

/** @param {string} base @param {string} p @param {unknown} [body] @param {{ method?: string, headers?: Record<string, string> }} [o] */
export async function call(base, p, body, { method, headers = {} } = {}) {
  const r = await fetch(base + p, { method: method ?? (body !== undefined ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: json, text, headers: r.headers };
}
/** @param {{ status: number, body: any, text: string }} r @param {number} [status] */
export function must(r, status = 201) { if (r.status !== status) throw new Error(`expected ${status}, got ${r.status}: ${r.text.slice(0, 400)}`); return r.body; }

/** A recorded trace that reports one tool key no tool is registered for (an unresolved reference, by design). */
export const traceWithUnregisteredTool = () => [
  { sourceEventId: 'l01', sequence: 1, eventType: 'RUN_STARTED', agentKey: 'support-orchestrator', timestamp: '2026-11-21T09:00:00Z' },
  { sourceEventId: 'l02', sequence: 2, eventType: 'TOOL_CALL_OBSERVED', agentKey: 'support-orchestrator', timestamp: '2026-11-21T09:00:05Z', tool: { toolKey: 'kb.search', action: 'query' }, recordedOutcome: 'SUCCEEDED_REPORTED' },
  { sourceEventId: 'l03', sequence: 3, eventType: 'TOOL_CALL_OBSERVED', agentKey: 'support-orchestrator', timestamp: '2026-11-21T09:00:10Z', tool: { toolKey: 'vendor.lookup', action: 'query' }, recordedOutcome: 'SUCCEEDED_REPORTED' },
  { sourceEventId: 'l04', sequence: 4, eventType: 'RUN_COMPLETED', agentKey: 'support-orchestrator', timestamp: '2026-11-21T09:01:00Z', usage: { reportedTokens: 900, reportedCost: { amount: 0.05, currency: 'CAD' } } },
];

/**
 * Register and fully govern one synthetic AI system. Returns every identifier the lineage tests reference.
 * @param {string} base @param {string} name @param {{ withAgents?: boolean, withLlm?: boolean, withMonitoring?: boolean }} [opts]
 */
export async function seedLineageSystem(base, name, { withAgents = true, withLlm = true, withMonitoring = true } = {}) {
  const sys = must(await call(base, REG, { name, purpose: 'Synthetic customer-support assistant for QW21 lineage tests', owner: 'AI Platform Team', systemType: 'AGENTIC_AI', domain: 'Retail', lifecycleStage: 'PRODUCTION' })).record;
  const S = (/** @type {string} */ rest) => `${REG}/${sys.id}${rest}`;
  const assessment = must(await call(base, S('/risk-assessments'), { legalApplicability: 'PERMITTED', controlStatus: 'PASSED', basis: 'Synthetic declaration for QW21 tests', expectedRevision: 1, submissionKey: randomUUID() })).assessment;
  const mapping = must(await call(base, S('/control-mappings'), { controlId: 'GC-HUM-01', applicability: 'APPLICABLE', rationale: 'Humans approve refunds', responsibleOwner: 'Support Ops', implementationStatus: 'IN_PROGRESS',
    expectedAssessmentEventId: assessment.eventId, submissionKey: randomUUID() })).mapping;
  const TXT = Buffer.from('Synthetic lineage runbook v1\nNo real data.\n');
  const evidence = must(await call(base, S('/evidence'), { title: 'Lineage runbook', category: 'MONITORING_REPORT', fileName: 'runbook.txt', declaredMediaType: 'text/plain', contentBase64: TXT.toString('base64'),
    controlMappingId: mapping.mappingId, submissionKey: randomUUID() })).record;
  const unlinkedEvidence = must(await call(base, S('/evidence'), { title: 'Supplier statement (synthetic)', category: 'MONITORING_REPORT', fileName: 'supplier.txt', declaredMediaType: 'text/plain',
    contentBase64: Buffer.from('Synthetic supplier statement.\n').toString('base64'), submissionKey: randomUUID() })).record;
  const review = must(await call(base, S('/governance-reviews'), { title: 'Initial governance review', reviewType: 'INITIAL_GOVERNANCE_REVIEW', purpose: 'Review recorded risk, controls and evidence', justification: 'First review after registration', submissionKey: randomUUID() })).review;
  /** @type {Record<string, any>} */
  const out = { sys, assessment, mapping, evidence, unlinkedEvidence, review };
  if (withMonitoring) {
    out.driftConfig = must(await call(base, S('/drift-monitoring/configurations'), { modelName: 'Intent Classifier', modelVersion: '2.1.0', purpose: 'Monitor synthetic intent model drift', features: DEMO_FEATURES, submissionKey: randomUUID() })).configuration;
    out.driftBaseline = must(await call(base, S('/drift-monitoring/baselines'), { configurationId: out.driftConfig.configurationId, expectedConfigurationRevision: 1, modelVersion: '2.1.0', sourceName: 'r.csv', dataset: syntheticCsv({ rows: 400, seed: 1, profile: 'reference' }), submissionKey: randomUUID() })).baseline;
    out.driftWindow = must(await call(base, S('/drift-monitoring/windows'), { configurationId: out.driftConfig.configurationId, expectedConfigurationRevision: 1, baselineId: out.driftBaseline.baselineId, modelVersion: '2.1.0', windowStart: '2026-11-01T00:00:00Z',
      windowEnd: '2026-11-08T00:00:00Z', sourceName: 'w.csv', dataset: syntheticCsv({ rows: 300, seed: 7, profile: 'shifted' }), submissionKey: randomUUID() }));
    out.perfConfig = must(await call(base, S('/performance-monitoring/configurations'), { ...structuredClone(BINARY_CONFIG), submissionKey: randomUUID() })).configuration;
    out.perfReference = must(await call(base, S('/performance-monitoring/references'), { configurationId: out.perfConfig.configurationId, expectedConfigurationRevision: 1, modelVersion: out.perfConfig.modelVersion, periodStart: '2026-10-01T00:00:00Z',
      periodEnd: '2026-10-31T00:00:00Z', sourceName: 'reference.csv', dataset: binaryCsv({ groups: REFERENCE_GROUPS }), submissionKey: randomUUID() })).reference;
    out.perfWindow = must(await call(base, S('/performance-monitoring/windows'), { configurationId: out.perfConfig.configurationId, expectedConfigurationRevision: 1, referenceId: out.perfReference.referenceId, modelVersion: out.perfConfig.modelVersion,
      periodStart: '2026-11-01T00:00:00Z', periodEnd: '2026-11-08T00:00:00Z', sourceName: 'c.csv', dataset: binaryCsv({ groups: DISPARITY_GROUPS }), submissionKey: randomUUID() }));
  }
  if (withLlm) {
    const L = (/** @type {string} */ rest) => S(`/llm-rag-governance${rest}`);
    out.llmConfig = must(await call(base, L('/configurations'), { ...structuredClone(RAG_CONFIG), submissionKey: randomUUID() })).configuration;
    out.prompt = must(await call(base, L('/prompts'), { configurationId: out.llmConfig.configurationId, ...PROMPT, submissionKey: randomUUID() })).prompt;
    out.source = must(await call(base, L('/knowledge-sources'), { configurationId: out.llmConfig.configurationId, ...SOURCE, submissionKey: randomUUID() })).source;
    out.documents = [];
    for (const d of DOCUMENTS) out.documents.push(must(await call(base, L('/documents'), { knowledgeSourceId: out.source.knowledgeSourceId, ...structuredClone(d), submissionKey: randomUUID() })).document);
    out.knowledgeSnapshot = must(await call(base, L('/snapshots'), { configurationId: out.llmConfig.configurationId, label: 'Policy snapshot v1', submissionKey: randomUUID() })).snapshot;
    out.suite = must(await call(base, L('/suites'), { configurationId: out.llmConfig.configurationId, name: 'Regression suite', knowledgeSnapshotId: out.knowledgeSnapshot.snapshotId, testCases: structuredClone(TEST_CASES), submissionKey: randomUUID() })).suite;
    out.llmEval = must(await call(base, L('/evaluations'), { configurationId: out.llmConfig.configurationId, expectedConfigurationRevision: 1, suiteId: out.suite.suiteId, suiteRevision: 1, promptTemplateId: out.prompt.promptTemplateId, promptRevision: 1,
      knowledgeSnapshotId: out.knowledgeSnapshot.snapshotId, modelVersion: '2026.11', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-11-08T00:00:00Z', sourceName: 'recorded.json',
      provenance: 'Synthetic recorded executions for QW21 lineage tests.', executions: structuredClone(EXEC_BREACHING), submissionKey: randomUUID() }));
  }
  if (withAgents) {
    const A = (/** @type {string} */ rest) => S(`/agent-runtime${rest}`);
    out.tools = [];
    for (const t of TOOLS) out.tools.push(must(await call(base, A('/tools'), { ...t, submissionKey: randomUUID() })).tool);
    out.orchestrator = must(await call(base, A('/agents'), { ...ORCHESTRATOR, ...(out.llmConfig ? { llmConfigurationId: out.llmConfig.configurationId } : {}), submissionKey: randomUUID() })).agent;
    out.worker = must(await call(base, A('/agents'), { ...WORKER, submissionKey: randomUUID() })).agent;
    out.policy = must(await call(base, A('/policies'), { ...policy(out.orchestrator.agentId, out.worker.agentId), submissionKey: randomUUID() })).policy;
    out.orchestrator = must(await call(base, A(`/agents/${out.orchestrator.agentId}`), { changes: { policyId: out.policy.policyId }, expectedRevision: 1, changeReason: 'Attach the runtime policy', submissionKey: randomUUID() }, { method: 'PATCH' }), 201).agent;
    out.run = must(await call(base, A('/runs'), { agentId: out.orchestrator.agentId, sourceRunId: 'RUN-LIN-001', sourceName: 'trace.json', provenance: 'Synthetic recorded trace for QW21 lineage tests.', events: traceWithUnregisteredTool(), submissionKey: randomUUID() })).run;
    out.agentEval = must(await call(base, A(`/runs/${out.run.runId}/evaluate`), { submissionKey: randomUUID() })).evaluation;
  }
  return out;
}
