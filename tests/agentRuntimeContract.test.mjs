import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCreateAgentRequest, validateCreateToolRequest, validateCreatePolicyRequest, validateRevisionRequest, validateCreateRunRequest, validateAppendEventsRequest, validateEvaluateRequest, validateRunListQuery,
  validateEvent, validateEventBatch, eventCanonical, looksLikeCredential, REVISABLE_FIELDS, AGENT_LIMITS, AGENT_BOUNDARY, AGENT_PROVENANCE, RETROSPECTIVE_LABEL, generateId,
} from '../server/contracts/agentRuntimeContract.mjs';
import { TOOLS, ORCHESTRATOR, policy, violatingEvents } from './helpers/agentRuntimeFixtures.mjs';

// QUICKWIN-20 — request contract of agentic runtime governance: synthetic-only declarative data; forged results,
// verified actors / approvals, executable content, fetch locations and credential-like content are refused.
const SK = '8b0f6a1e-5d7c-4a8e-9c2b-1f3e5d7a9b0c';
const NOW = new Date('2026-12-05T12:00:00.000Z');
const SYS = 'AIS-0000000000A1';
const code = (r) => (r.ok ? 'OK' : r.error.code);
// Synthetic credential-shaped strings (format only; not real keys).
const FAKE_AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const FAKE_PEM = '-----BEGIN ' + 'RSA PRIVATE KEY-----';

test('agents: valid registration; status never approval; forged / actor / credential / endpoint fields refused', () => {
  const ok = validateCreateAgentRequest({ ...ORCHESTRATOR, submissionKey: SK });
  assert.equal(code(ok), 'OK');
  assert.equal(ok.value.definition.configurationStatus, 'REGISTERED_NOT_AUTHORIZED');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, configurationStatus: 'APPROVED', submissionKey: SK })), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, approved: true, submissionKey: SK })), 'AGENT_RT_APPROVAL_NOT_ACCEPTED');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, recordedBy: 'someone', submissionKey: SK })), 'AGENT_RT_ACTOR_NOT_ACCEPTED');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, governanceScore: 99, submissionKey: SK })), 'AGENT_RT_RESULT_NOT_ACCEPTED');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, instructions: `Use key ${FAKE_AWS} when calling.`, submissionKey: SK })), 'AGENT_RT_CREDENTIAL_REFUSED');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, modelProvider: 'https://api.example.invalid/v1', submissionKey: SK })), 'AGENT_RT_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, operatingScope: [], submissionKey: SK })), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, agentKey: 'bad key with spaces', submissionKey: SK })), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateCreateAgentRequest({ ...ORCHESTRATOR, llmConfigurationId: 'LRC-XYZ', submissionKey: SK })), 'AGENT_RT_INVALID_INPUT');
});

test('tools: declared metadata only; arguments / code / unknown category refused', () => {
  for (const t of TOOLS) assert.equal(code(validateCreateToolRequest({ ...t, submissionKey: SK })), 'OK', t.toolKey);
  assert.equal(code(validateCreateToolRequest({ ...TOOLS[0], category: 'ANYTHING', submissionKey: SK })), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateCreateToolRequest({ ...TOOLS[0], capabilities: ['rm -rf /'], submissionKey: SK })), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateCreateToolRequest({ ...TOOLS[0], command: 'curl x', submissionKey: SK })), 'AGENT_RT_EXECUTION_NOT_SUPPORTED');
  assert.equal(code(validateCreateToolRequest({ ...TOOLS[0], endpoint: 'https://x.invalid', submissionKey: SK })), 'AGENT_RT_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateCreateToolRequest({ ...TOOLS[0], permissionScope: 'https://tools.example.invalid/scope', submissionKey: SK })), 'AGENT_RT_FETCH_NOT_SUPPORTED');
});

test('policies: declarative only; expressions, approvals, credentials and self-delegation refused; deny overrides by default', () => {
  const p = policy('AGC-0000000000000001', 'AGC-0000000000000002');
  const ok = validateCreatePolicyRequest({ ...p, submissionKey: SK });
  assert.equal(code(ok), 'OK');
  assert.deepEqual(validateCreatePolicyRequest({ ...p, conflictResolution: undefined, submissionKey: SK }).value.definition.conflictResolution, 'DENY_OVERRIDES');
  assert.equal(code(validateCreatePolicyRequest({ ...p, limits: { maxToolCalls: '${calls * 2}' }, submissionKey: SK })), 'AGENT_RT_INVALID_POLICY');
  assert.equal(code(validateCreatePolicyRequest({ ...p, limits: { expression: 'calls > 5' }, submissionKey: SK })), 'AGENT_RT_EXECUTION_NOT_SUPPORTED');
  assert.equal(code(validateCreatePolicyRequest({ ...p, description: 'deny when ${tool} => true', submissionKey: SK })), 'AGENT_RT_EXECUTION_NOT_SUPPORTED');
  assert.equal(code(validateCreatePolicyRequest({ ...p, approvalRequirements: [{ ...p.approvalRequirements[0], approved: true }], submissionKey: SK })), 'AGENT_RT_APPROVAL_NOT_ACCEPTED');
  assert.equal(code(validateCreatePolicyRequest({ ...p, forbiddenOutputMarkers: [FAKE_PEM], submissionKey: SK })), 'AGENT_RT_CREDENTIAL_REFUSED');
  assert.equal(code(validateCreatePolicyRequest({ ...p, delegation: { allowed: true, permissions: [{ fromAgentId: 'AGC-0000000000000001', toAgentId: 'AGC-0000000000000001', scope: ['READ_ONLY_QUERY'], toolKeys: [] }] }, submissionKey: SK })), 'AGENT_RT_INVALID_POLICY');
  assert.equal(code(validateCreatePolicyRequest({ ...p, limits: { maxReportedCost: { amount: 2, currency: 'dollars' } }, submissionKey: SK })), 'AGENT_RT_INVALID_POLICY');
  assert.equal(code(validateCreatePolicyRequest({ ...p, permittedAccessClasses: [], submissionKey: SK })), 'AGENT_RT_INVALID_POLICY');
});

test('revisions: explicit expected revision and reason; only revisable fields; forged fields refused', () => {
  assert.equal(code(validateRevisionRequest({ changes: { instructions: 'New synthetic instructions for revision two.' }, expectedRevision: 1, changeReason: 'Tighten scope', submissionKey: SK }, REVISABLE_FIELDS.agent)), 'OK');
  assert.equal(code(validateRevisionRequest({ changes: { name: 'x' }, changeReason: 'No revision', submissionKey: SK }, REVISABLE_FIELDS.agent)), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateRevisionRequest({ changes: { agentKey: 'renamed' }, expectedRevision: 1, changeReason: 'Rename', submissionKey: SK }, REVISABLE_FIELDS.agent)), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateRevisionRequest({ changes: { instructionsSha256: 'a'.repeat(64) }, expectedRevision: 1, changeReason: 'Forge', submissionKey: SK }, REVISABLE_FIELDS.agent)), 'AGENT_RT_RESULT_NOT_ACCEPTED');
  assert.equal(code(validateRevisionRequest({ changes: {}, expectedRevision: 1, changeReason: 'Nothing', submissionKey: SK }, REVISABLE_FIELDS.policy)), 'AGENT_RT_INVALID_INPUT');
});

test('events: valid trace accepted; verified approvals, tool arguments, executable actions, usage misuse, bad times refused', () => {
  const ev = violatingEvents();
  for (const [i, e] of ev.entries()) assert.ok(!validateEvent(e, i, NOW).error, `${e.sourceEventId}: ${validateEvent(e, i, NOW).error}`);
  const one = (e) => validateEvent(e, 0, NOW);
  const appr = ev[6];
  assert.equal(one({ ...appr, approval: { ...appr.approval, verified: true } }).kind.code, 'AGENT_RT_APPROVAL_VERIFICATION_NOT_ACCEPTED');
  assert.equal(one({ ...appr, reviewerVerified: true }).kind.code, 'AGENT_RT_APPROVAL_VERIFICATION_NOT_ACCEPTED');
  assert.equal(one({ ...appr, verifiedBy: 'x' }).kind.code, 'AGENT_RT_ACTOR_NOT_ACCEPTED');
  assert.equal(one({ ...ev[1], tool: { ...ev[1].tool, arguments: { amount: 500 } } }).kind.code, 'AGENT_RT_EXECUTION_NOT_SUPPORTED');
  assert.equal(one({ ...ev[1], tool: { toolKey: 'kb.search', action: 'query; rm -rf /' } }).kind.code, 'AGENT_RT_EXECUTION_NOT_SUPPORTED');
  assert.equal(one({ ...ev[1], wouldBlock: false }).kind.code, 'AGENT_RT_RESULT_NOT_ACCEPTED');
  assert.match(one({ ...ev[1], usage: { reportedTokens: 5 } }).error, /RUN_COMPLETED \/ RUN_FAILED only/);
  assert.match(one({ ...ev[0], timestamp: '2026-11-20 10:00' }).error, /valid UTC date-time/);
  assert.match(one({ ...ev[0], timestamp: '2099-01-01T00:00:00Z' }).error, /outside the accepted range/);
  assert.match(one({ ...ev[0], sequence: 0 }).error, /sequence must be a whole number from 1/);
  assert.match(one({ ...ev[0], parentSourceEventId: 'e01' }).error, /own parent/);
  assert.equal(one({ ...ev[9], outputExcerpt: `token ${FAKE_PEM}` }).kind.code, 'AGENT_RT_CREDENTIAL_REFUSED');
  assert.equal(one({ ...ev[0], metadata: { webhook: 'x' } }).kind.code, 'AGENT_RT_FETCH_NOT_SUPPORTED');
  assert.equal(one({ ...ev[0], metadata: { note: 'x'.repeat(AGENT_LIMITS.metadataValueMaxChars + 1) } }).kind, undefined);
  assert.ok(looksLikeCredential(FAKE_AWS) && !looksLikeCredential('SYNTH-MARKER-ALPHA-7Q'));
});

test('event batches: identical duplicates collapsed, conflicting duplicates and cross-run / cross-system approvals refused', () => {
  const ev = violatingEvents('RUN-SYN-001');
  const ctx = { now: NOW, systemId: SYS, sourceRunId: 'RUN-SYN-001' };
  const dup = validateEventBatch([...ev, ev[3]], ctx);
  assert.equal(code(dup), 'OK'); assert.equal(dup.value.duplicatesInBatch, 1); assert.equal(dup.value.events.length, 12);
  assert.equal(code(validateEventBatch([...ev, { ...ev[3], timestamp: '2026-11-20T10:00:13Z' }], ctx)), 'AGENT_RT_CONFLICTING_DUPLICATE_EVENT');
  assert.equal(code(validateEventBatch(violatingEvents('RUN-OTHER'), ctx)), 'AGENT_RT_INVALID_TRACE');
  const cross = ev.map((e) => (e.approval ? { ...e, approval: { ...e.approval, runRef: undefined, systemRef: 'AIS-0000000000B2' } } : e));
  assert.equal(code(validateEventBatch(cross, ctx)), 'AGENT_RT_INVALID_TRACE');
  assert.equal(code(validateEventBatch([], ctx)), 'AGENT_RT_INVALID_TRACE');
  assert.equal(code(validateEventBatch(Array.from({ length: AGENT_LIMITS.eventsPerBatchMax + 1 }, (_, i) => ({ ...ev[1], sourceEventId: 'x' + i, sequence: i + 1 })), ctx)), 'AGENT_RT_REQUEST_TOO_LARGE');
  // canonical text is stable for identical content and differs for changed content
  const a = validateEvent(ev[1], 0, NOW).value, b = validateEvent({ ...ev[1] }, 0, NOW).value, c = validateEvent({ ...ev[1], recordedOutcome: 'FAILED_REPORTED' }, 0, NOW).value;
  assert.equal(eventCanonical(a), eventCanonical(b)); assert.notEqual(eventCanonical(a), eventCanonical(c));
});

test('runs: provenance required, locations refused; evaluate / list query validation; boundary wording', () => {
  const base = { agentId: 'AGC-0000000000000001', sourceRunId: 'RUN-SYN-001', provenance: 'Synthetic recorded trace', submissionKey: SK };
  assert.equal(code(validateCreateRunRequest({ ...base, events: violatingEvents() }, NOW, SYS)), 'OK');
  assert.equal(code(validateCreateRunRequest({ ...base, role: 'APPROVED_REFERENCE' }, NOW, SYS)), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateCreateRunRequest({ ...base, sourceName: 'C:/traces/run.json' }, NOW, SYS)), 'AGENT_RT_FETCH_NOT_SUPPORTED');
  assert.equal(code(validateCreateRunRequest({ ...base, traceState: 'COMPLETE_RECORDED' }, NOW, SYS)), 'AGENT_RT_RESULT_NOT_ACCEPTED');
  assert.equal(code(validateCreateRunRequest({ ...base, provenance: undefined }, NOW, SYS)), 'AGENT_RT_INVALID_INPUT');
  assert.equal(code(validateAppendEventsRequest({ events: violatingEvents(), submissionKey: SK }, NOW, SYS, 'RUN-SYN-001')), 'OK');
  assert.equal(code(validateEvaluateRequest({ submissionKey: SK })), 'OK');
  assert.equal(code(validateEvaluateRequest({ submissionKey: SK, outcome: 'POLICY_CONFORMANT' })), 'AGENT_RT_RESULT_NOT_ACCEPTED');
  assert.equal(validateRunListQuery(new URLSearchParams('limit=20')).ok, true);
  assert.equal(validateRunListQuery(new URLSearchParams('limit=500')).ok, false);
  assert.equal(validateRunListQuery(new URLSearchParams('sort=x')).ok, false);
  assert.match(generateId.event(() => '0123456789abcdef-x'), /^AEV-[0-9A-F]{16}$/);
  assert.equal(AGENT_BOUNDARY.runtimeEnforcement, 'NONE'); assert.equal(AGENT_BOUNDARY.approvalVerification, 'NOT_SUPPORTED'); assert.equal(AGENT_BOUNDARY.authorizationStatus, 'UNKNOWN');
  assert.equal(RETROSPECTIVE_LABEL, 'Retrospective policy outcome: WOULD_BLOCK');
  const text = JSON.stringify([AGENT_BOUNDARY, AGENT_PROVENANCE]);
  assert.doesNotMatch(text, /tamper-proof(?! or)|certified safe|guaranteed|compliant agent/i);
  assert.match(text, /not tamper-proof/i);
});
