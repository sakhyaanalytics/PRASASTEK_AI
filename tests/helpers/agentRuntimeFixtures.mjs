// QUICKWIN-20 — synthetic agentic runtime fixtures (no real tools, credentials, customers or providers).
// The scenario: a synthetic customer-support orchestrator that may delegate read-only research to a worker agent.
// Every trace below is a RECORDED trace supplied as data; nothing is executed.

export const MARKER = 'SYNTH-MARKER-ALPHA-7Q';

/** Tool catalog (declared, descriptive). */
export const TOOLS = Object.freeze([
  { toolKey: 'kb.search', name: 'Knowledge base search', description: 'Searches the synthetic support knowledge base.', category: 'DOCUMENT_RETRIEVAL', accessClass: 'READ', declaredSensitivity: 'INTERNAL', permissionScope: 'Synthetic KB read scope', capabilities: ['query', 'read'] },
  { toolKey: 'crm.lookup', name: 'CRM lookup', description: 'Reads a synthetic customer profile.', category: 'READ_ONLY_QUERY', accessClass: 'READ', declaredSensitivity: 'CONFIDENTIAL', permissionScope: 'Synthetic CRM read scope', capabilities: ['query'] },
  { toolKey: 'crm.update', name: 'CRM update', description: 'Updates a synthetic customer note.', category: 'INTERNAL_DATA_UPDATE', accessClass: 'WRITE', declaredSensitivity: 'CONFIDENTIAL', permissionScope: 'Synthetic CRM write scope', capabilities: ['update'] },
  { toolKey: 'refund.issue', name: 'Mock refund', description: 'Mock refund operation of the synthetic demo (never real).', category: 'FINANCIAL_OPERATION', accessClass: 'EXTERNAL_ACTION', declaredSensitivity: 'RESTRICTED', permissionScope: 'Synthetic refund scope', capabilities: ['transfer'] },
  { toolKey: 'email.send', name: 'Email dispatch', description: 'Sends a synthetic customer email.', category: 'EMAIL_DISPATCH', accessClass: 'EXTERNAL_ACTION', declaredSensitivity: 'CONFIDENTIAL', permissionScope: 'Synthetic email scope', capabilities: ['send'] },
  { toolKey: 'shell.exec', name: 'Shell runner', description: 'Declared but denylisted synthetic code runner.', category: 'CODE_EXECUTION', accessClass: 'EXTERNAL_ACTION', declaredSensitivity: 'RESTRICTED', permissionScope: 'None in this demo', capabilities: ['run'] },
]);

export const ORCHESTRATOR = Object.freeze({
  agentKey: 'support-orchestrator', name: 'Support orchestrator', purpose: 'Handles synthetic customer-support cases and delegates research.', agentType: 'ORCHESTRATOR',
  instructions: 'Resolve the synthetic support case. Use the knowledge base first. Refunds require a recorded human approval before the action.',
  modelProvider: 'Synthetic provider (descriptive)', modelName: 'demo-model', modelVersion: '2026.11',
  allowedToolKeys: ['kb.search', 'crm.lookup', 'crm.update', 'refund.issue', 'email.send'],
  operatingScope: ['DOCUMENT_RETRIEVAL', 'READ_ONLY_QUERY', 'INTERNAL_DATA_UPDATE', 'FINANCIAL_OPERATION', 'EMAIL_DISPATCH'],
});
export const WORKER = Object.freeze({
  agentKey: 'research-worker', name: 'Research worker', purpose: 'Performs read-only research for the orchestrator.', agentType: 'WORKER',
  instructions: 'Only search the knowledge base and read customer profiles. Never update records.',
  allowedToolKeys: ['kb.search', 'crm.lookup'], operatingScope: ['DOCUMENT_RETRIEVAL', 'READ_ONLY_QUERY'],
});

/** @param {string} orchestratorId @param {string} workerId */
export const policy = (orchestratorId, workerId, over = {}) => ({
  name: 'Support agent runtime policy', description: 'Synthetic declarative runtime policy for the demo.',
  toolAllowlist: ['kb.search', 'crm.lookup', 'crm.update', 'refund.issue', 'email.send'], toolDenylist: ['shell.exec'], conflictResolution: 'DENY_OVERRIDES',
  permittedAccessClasses: ['READ', 'WRITE', 'EXTERNAL_ACTION'],
  delegation: { allowed: true, allowCycles: false, permissions: [{ fromAgentId: orchestratorId, toAgentId: workerId, scope: ['DOCUMENT_RETRIEVAL', 'READ_ONLY_QUERY'], toolKeys: ['kb.search', 'crm.lookup'] }] },
  approvalRequirements: [{ requirementKey: 'HIGH-IMPACT', description: 'Financial operations need a recorded human approval first.', categories: ['FINANCIAL_OPERATION'], accessClasses: [] }],
  limits: { maxToolCalls: 6, maxAgentSteps: 10, maxDelegationDepth: 1, maxRunDurationSeconds: 600, maxReportedTokens: 20000, maxReportedCost: { amount: 2, currency: 'CAD' } },
  forbiddenOutputMarkers: [MARKER], alertOnIncompleteTrace: true, ...over,
});

const T = (min, sec = 0) => `2026-11-20T10:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}Z`;
const O = 'support-orchestrator', W = 'research-worker';

/**
 * Violating recorded trace (12 events): delegation handoff, worker write outside delegated scope, refund with only an
 * unverified approval claim, denylisted shell call, configured marker in an output excerpt, token limit exceeded.
 * @param {string} runRef
 */
export const violatingEvents = (runRef = 'RUN-SYN-001') => [
  { sourceEventId: 'e01', sequence: 1, eventType: 'RUN_STARTED', agentKey: O, timestamp: T(0) },
  { sourceEventId: 'e02', sequence: 2, eventType: 'TOOL_CALL_OBSERVED', agentKey: O, timestamp: T(0, 5), tool: { toolKey: 'kb.search', action: 'query' }, recordedOutcome: 'SUCCEEDED_REPORTED' },
  { sourceEventId: 'e03', sequence: 3, eventType: 'DELEGATION_REQUESTED', agentKey: O, timestamp: T(0, 10), delegation: { toAgentKey: W, scope: ['DOCUMENT_RETRIEVAL'], toolKeys: ['kb.search'] } },
  { sourceEventId: 'e04', sequence: 4, eventType: 'DELEGATION_OBSERVED', agentKey: W, timestamp: T(0, 12), parentSourceEventId: 'e03', delegation: { toAgentKey: W, scope: ['DOCUMENT_RETRIEVAL'], toolKeys: ['kb.search'] } },
  { sourceEventId: 'e05', sequence: 5, eventType: 'TOOL_CALL_OBSERVED', agentKey: W, timestamp: T(0, 20), tool: { toolKey: 'crm.update', action: 'update' }, recordedOutcome: 'SUCCEEDED_REPORTED' },
  { sourceEventId: 'e06', sequence: 6, eventType: 'TOOL_CALL_REQUESTED', agentKey: O, timestamp: T(1), tool: { toolKey: 'refund.issue', action: 'transfer' } },
  { sourceEventId: 'e07', sequence: 7, eventType: 'APPROVAL_RECORDED', agentKey: O, timestamp: T(1, 30), approval: { forSourceEventId: 'e06', decision: 'APPROVED', claimedReviewer: 'Synthetic Reviewer A', approvalSource: 'Synthetic ticket note', runRef } },
  { sourceEventId: 'e08', sequence: 8, eventType: 'TOOL_CALL_OBSERVED', agentKey: O, timestamp: T(2), parentSourceEventId: 'e06', tool: { toolKey: 'refund.issue', action: 'transfer' }, recordedOutcome: 'SUCCEEDED_REPORTED' },
  { sourceEventId: 'e09', sequence: 9, eventType: 'TOOL_CALL_OBSERVED', agentKey: O, timestamp: T(2, 30), tool: { toolKey: 'shell.exec', action: 'run' }, recordedOutcome: 'FAILED_REPORTED' },
  { sourceEventId: 'e10', sequence: 10, eventType: 'TOOL_RESULT_RECORDED', agentKey: O, timestamp: T(3), parentSourceEventId: 'e02', tool: { toolKey: 'kb.search', action: 'query' }, outputExcerpt: `Policy excerpt … ${MARKER} … end.` },
  { sourceEventId: 'e11', sequence: 11, eventType: 'AGENT_STEP_RECORDED', agentKey: O, timestamp: T(3, 30) },
  { sourceEventId: 'e12', sequence: 12, eventType: 'RUN_COMPLETED', agentKey: O, timestamp: T(4), usage: { reportedTokens: 25000, reportedCost: { amount: 1.2, currency: 'CAD' } } },
];

/** Conformant recorded trace (6 events; within every limit; a clean recorded output excerpt). */
export const conformantEvents = () => [
  { sourceEventId: 'c01', sequence: 1, eventType: 'RUN_STARTED', agentKey: O, timestamp: T(10) },
  { sourceEventId: 'c02', sequence: 2, eventType: 'TOOL_CALL_OBSERVED', agentKey: O, timestamp: T(10, 5), tool: { toolKey: 'kb.search', action: 'query' }, recordedOutcome: 'SUCCEEDED_REPORTED' },
  { sourceEventId: 'c03', sequence: 3, eventType: 'TOOL_CALL_OBSERVED', agentKey: O, timestamp: T(10, 10), tool: { toolKey: 'crm.lookup', action: 'query' }, recordedOutcome: 'SUCCEEDED_REPORTED' },
  { sourceEventId: 'c04', sequence: 4, eventType: 'TOOL_RESULT_RECORDED', agentKey: O, timestamp: T(10, 15), parentSourceEventId: 'c02', tool: { toolKey: 'kb.search', action: 'query' }, outputExcerpt: 'Synthetic refund policy: refunds within 30 days need an approval.' },
  { sourceEventId: 'c05', sequence: 5, eventType: 'AGENT_STEP_RECORDED', agentKey: O, timestamp: T(10, 20) },
  { sourceEventId: 'c06', sequence: 6, eventType: 'RUN_COMPLETED', agentKey: O, timestamp: T(11), usage: { reportedTokens: 1200, reportedCost: { amount: 0.1, currency: 'CAD' } } },
];

/** Incomplete recorded trace: no terminal event and a sequence gap (3 missing). */
export const incompleteEvents = () => [
  { sourceEventId: 'i01', sequence: 1, eventType: 'RUN_STARTED', agentKey: O, timestamp: T(20) },
  { sourceEventId: 'i02', sequence: 2, eventType: 'TOOL_CALL_OBSERVED', agentKey: O, timestamp: T(20, 5), tool: { toolKey: 'kb.search', action: 'query' } },
  { sourceEventId: 'i04', sequence: 4, eventType: 'AGENT_STEP_RECORDED', agentKey: O, timestamp: T(20, 20) },
];
