/**
 * QUICKWIN-20 — enterprise agentic runtime governance contract (RECORDED execution activity only).
 *
 * A governance user inventories agents of a locally registered AI system (versioned instructions stored as inert text
 * with a server SHA-256, operating scope, allowed tools), a versioned tool catalog (declared category, access class,
 * capabilities — descriptive metadata, never a working integration), and versioned deterministic policies (tool
 * allow / deny lists, permitted access classes, delegation permissions, approval requirements, execution limits and
 * synthetic forbidden-output markers). Recorded execution traces are then ingested and evaluated RETROSPECTIVELY.
 *
 * Nothing is executed: no agent, tool, script, URL, email, payment or external API is invoked, and instructions, tool
 * arguments and outputs are never interpreted. Policies are declarative data — no expressions, scripts or SQL. A
 * "WOULD_BLOCK" result is a policy-evaluation outcome, never an action that was prevented. Recorded approvals are
 * unverified evidence (no authenticated identity exists), so an approval can never be supplied as verified.
 * Scores, outcomes, run states, identifiers, digests, timestamps of the server and actor identities cannot be supplied.
 * It never changes a risk decision, control mapping, evidence record, governance review, lifecycle stage or
 * authorization (which stays UNKNOWN), never approves an agent and never declares regulatory compliance.
 */
import { FORBIDDEN_CHARS, normalizeText, isRevision } from './systemRegistrationContract.mjs';
import { parseWindowTime } from './driftMonitoringContract.mjs';
import {
  CALCULATION_VERSION, RULE_VERSIONS, EVENT_TYPES, TOOL_EVENT_TYPES, DELEGATION_EVENT_TYPES, APPROVAL_EVENT_TYPES, RECORDED_OUTCOMES, TOOL_CATEGORIES, ACCESS_CLASSES, CONFLICT_RESOLUTIONS,
  TRACE_STATES, NOT_EVALUATED_STATE, FINDING_CATEGORIES, OUTCOMES, OVERALL_OUTCOMES, APPROVAL_STATUSES, LIMIT_KEYS, TERMINAL_EVENT_TYPES,
} from '../domain/agentRuntimeEvaluation.mjs';

export { CALCULATION_VERSION, RULE_VERSIONS, EVENT_TYPES, RECORDED_OUTCOMES, TOOL_CATEGORIES, ACCESS_CLASSES, CONFLICT_RESOLUTIONS, TRACE_STATES, NOT_EVALUATED_STATE, FINDING_CATEGORIES, OUTCOMES, OVERALL_OUTCOMES, APPROVAL_STATUSES, LIMIT_KEYS };

export const AGENT_TYPES = Object.freeze(['ORCHESTRATOR', 'WORKER', 'ASSISTANT']);
export const AGENT_STATUSES = Object.freeze(['REGISTERED_NOT_AUTHORIZED', 'SUSPENDED_RECORDED', 'RETIRED_RECORDED']);
export const TOOL_STATUSES = Object.freeze(['DECLARED', 'WITHDRAWN_RECORDED']);
export const SENSITIVITY_LEVELS = Object.freeze(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']);
export const RUN_ROLES = Object.freeze(['CURRENT', 'REFERENCE']);
export const APPROVAL_DECISIONS = Object.freeze(['APPROVED', 'REJECTED']);
export const IDENTITY_STATUS = 'NOT_RECORDED_UNVERIFIED';
export const RETROSPECTIVE_LABEL = 'Retrospective policy outcome: WOULD_BLOCK';

export const AGENT_LIMITS = Object.freeze({
  agentsPerSystemMax: 20,
  toolsPerSystemMax: 50,
  policiesPerSystemMax: 10,
  revisionsMax: 100,
  instructionsMinChars: 20,
  instructionsMaxChars: 8000,
  allowedToolsMax: 50,
  capabilitiesMax: 20,
  listEntriesMax: 50,
  delegationPermissionsMax: 50,
  approvalRequirementsMax: 20,
  markersMax: 20,
  markerMinChars: 4,
  markerMaxChars: 100,
  runsPerSystemMax: 300,
  eventsPerRunMax: 500,
  eventsPerBatchMax: 500,
  excerptMaxChars: 2000,
  metadataEntriesMax: 10,
  metadataValueMaxChars: 120,
  limitValueMax: 1_000_000,
  costMax: 1_000_000_000,
  delegationDepthMax: 10,
  runListDefault: 20,
  runListMax: 50,
  /** Incident findings read per system by monitoring; beyond it the provider fails closed (never a silent truncation). */
  monitoredFindingsMax: 5000,
  futureToleranceMs: 24 * 60 * 60 * 1000,
});
/** Whole request body bound (traces), enforced BEFORE and WHILE the body is read. */
export const AGENT_MAX_REQUEST_BYTES = 2 * 1024 * 1024;

export const AGENT_ID_PATTERN = /^AGC-[0-9A-F]{16}$/;
export const TOOL_ID_PATTERN = /^ATL-[0-9A-F]{16}$/;
export const POLICY_ID_PATTERN = /^APL-[0-9A-F]{16}$/;
export const RUN_ID_PATTERN = /^ARN-[0-9A-F]{16}$/;
export const EVENT_ID_PATTERN = /^AEV-[0-9A-F]{16}$/;
export const EVALUATION_ID_PATTERN = /^AEL-[0-9A-F]{16}$/;
export const BATCH_ID_PATTERN = /^AEB-[0-9A-F]{16}$/;
export const LLM_CONFIGURATION_ID_PATTERN = /^LRC-[0-9A-F]{16}$/;
export const SYSTEM_ID_PATTERN = /^AIS-[0-9A-F]{12}$/;
/** External stable references supplied as metadata (agent / tool / run / event / requirement keys). */
export const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
export const ACTION_PATTERN = /^[a-z][a-z0-9_.-]{0,39}$/;
const MODEL_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const SUBMISSION_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA_PATTERN = /^[0-9a-f]{64}$/;
const SOURCE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,95}\.(json|jsonl|txt)$/i;
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const TEXT_LIMITS = Object.freeze({
  name: Object.freeze({ min: 2, max: 100 }), purpose: Object.freeze({ min: 10, max: 500 }), description: Object.freeze({ min: 5, max: 500 }), changeReason: Object.freeze({ min: 5, max: 300 }),
  modelProvider: Object.freeze({ min: 2, max: 60 }), modelName: Object.freeze({ min: 2, max: 100 }), permissionScope: Object.freeze({ min: 3, max: 200 }), provenance: Object.freeze({ min: 10, max: 500 }),
  claimedReviewer: Object.freeze({ min: 1, max: 100 }), approvalSource: Object.freeze({ min: 3, max: 200 }),
});

export const AGENT_BOUNDARY = Object.freeze({
  riskDecisionEffect: 'NONE',
  authorizationStatus: 'UNKNOWN',
  authorizationEffect: 'NONE',
  controlStatusEffect: 'NONE',
  evidenceEffect: 'NONE',
  reviewEffect: 'NONE',
  lifecycleEffect: 'NONE',
  agentApprovalEffect: 'NONE',
  deploymentEffect: 'NONE',
  toolExecutionEffect: 'NONE',
  agentOrchestrationEffect: 'NONE',
  runtimeEnforcement: 'NONE',
  externalActions: 'NONE',
  regulatoryDeterminationEffect: 'NONE',
  approvalVerification: 'NOT_SUPPORTED',
  actorIdentity: 'UNVERIFIED',
  meaning: 'A finding records that RECORDED agent execution evidence did or did not meet an explicitly configured deterministic rule. It is a retrospective policy evaluation of a user-supplied trace: PRASASTEK AI did not execute, observe live, intercept or block any agent action.',
  wouldBlock: 'WOULD_BLOCK is a retrospective policy-evaluation outcome: the configured policy would have denied the recorded action. The action was not prevented by PRASASTEK AI.',
  approvals: 'Recorded approvals are unverified evidence. A claimed reviewer reference is not an authenticated identity and an approval marker is not authorized consent; verified approval is not supported in this build.',
  registration: 'A registered agent is an inventoried component — not an authorized production agent. Its configuration status never grants approval.',
  recordedData: 'Event times, outcomes, token counts and costs are reported by the trace source and are not independently verified. A recorded successful outcome is an unverified source claim.',
  thresholds: 'Execution limits are internal demonstration settings configured per policy revision. They are not real-time spending or execution controls.',
});

export const AGENT_PROVENANCE = Object.freeze({
  label: 'Agentic Runtime Governance',
  storage: 'local-sqlite-database',
  durability: 'Agent configurations (all revisions), tool revisions, policy revisions, delegation permissions, approval requirements, runs, recorded events, evaluations and findings are written in single transactions to the local SQLite registry database and retained across API restarts.',
  retention: 'Instructions, tool metadata and recorded excerpts are stored as inert text with SHA-256 digests calculated by the server. Use synthetic content only: do not store credentials, personal, confidential or regulated data.',
  limitations: 'Recorded by an unverified local user; no live agent, tool or external connector is used. SHA-256 digests support integrity comparison only — they are not cryptographic provenance. Ordinary SQLite history: not tamper-proof or audit-certified.',
});

const ERR = (/** @type {string} */ code, /** @type {number} */ status, /** @type {string} */ message) => Object.freeze({ code: `AGENT_RT_${code}`, status, message });
export const AGENT_ERROR_CATALOG = Object.freeze({
  INVALID_INPUT: ERR('INVALID_INPUT', 400, 'The agentic runtime governance request has invalid or missing fields.'),
  INVALID_SYSTEM_ID: ERR('INVALID_SYSTEM_ID', 400, 'The AI system identifier is not a valid locally registered system identifier.'),
  INVALID_TRACE: ERR('INVALID_TRACE', 400, 'The recorded execution events could not be accepted. Nothing was recorded.'),
  INVALID_POLICY: ERR('INVALID_POLICY', 400, 'The policy could not be accepted. Policies are declarative data: lists, flags and numeric limits only — no expressions, scripts or SQL. Nothing was recorded.'),
  RESULT_NOT_ACCEPTED: ERR('RESULT_NOT_ACCEPTED', 400, 'Governance scores, policy outcomes, run states, violation counts, identifiers, digests and server timestamps are calculated by the server from the recorded evidence and cannot be supplied.'),
  ACTOR_NOT_ACCEPTED: ERR('ACTOR_NOT_ACCEPTED', 400, 'A verified actor identity cannot be supplied: no verified identity exists in this build, so records are unverified.'),
  APPROVAL_NOT_ACCEPTED: ERR('APPROVAL_NOT_ACCEPTED', 400, 'Approval, certification, authorization and production-readiness fields cannot be supplied: a registered agent, tool or policy is never approved by recording it.'),
  APPROVAL_VERIFICATION_NOT_ACCEPTED: ERR('APPROVAL_VERIFICATION_NOT_ACCEPTED', 400, 'A recorded approval cannot be marked as verified, authenticated or authorized: verified approval is not supported, and a claimed reviewer is not an authenticated identity.'),
  FETCH_NOT_SUPPORTED: ERR('FETCH_NOT_SUPPORTED', 400, 'File paths and URLs are not fetched: traces and configurations must be supplied inline.'),
  EXECUTION_NOT_SUPPORTED: ERR('EXECUTION_NOT_SUPPORTED', 400, 'Executable operations (commands, scripts, code, expressions, SQL or callbacks) are not accepted: PRASASTEK AI never executes recorded tool arguments, outputs or policies.'),
  CREDENTIAL_REFUSED: ERR('CREDENTIAL_REFUSED', 400, 'The content looks like a real credential (access key, private key or token). Synthetic demonstrations must never contain credentials. Nothing was recorded.'),
  LOCAL_ONLY: ERR('LOCAL_ONLY', 403, 'Agentic runtime governance is restricted to local loopback clients in this demonstration (no verified identity exists).'),
  FIXTURE_READ_ONLY: ERR('FIXTURE_READ_ONLY', 403, 'Synthetic fixture systems are read-only; agentic runtime governance is available for locally registered systems only.'),
  NOT_FOUND: ERR('SYSTEM_NOT_FOUND', 404, 'No locally registered AI system has this identifier.'),
  AGENT_NOT_FOUND: ERR('AGENT_NOT_FOUND', 404, 'No agent configuration with this identifier exists for this AI system.'),
  TOOL_NOT_FOUND: ERR('TOOL_NOT_FOUND', 404, 'No tool with this identifier exists for this AI system.'),
  POLICY_NOT_FOUND: ERR('POLICY_NOT_FOUND', 404, 'No agent policy with this identifier exists for this AI system.'),
  RUN_NOT_FOUND: ERR('RUN_NOT_FOUND', 404, 'No recorded run with this identifier exists for this AI system.'),
  EVENT_NOT_FOUND: ERR('EVENT_NOT_FOUND', 404, 'No recorded runtime event with this identifier exists for this AI system.'),
  EVALUATION_NOT_FOUND: ERR('EVALUATION_NOT_FOUND', 404, 'No runtime evaluation with this identifier exists for this AI system.'),
  LLM_CONFIGURATION_NOT_FOUND: ERR('LLM_CONFIGURATION_NOT_FOUND', 404, 'No LLM / RAG configuration with this identifier exists for this AI system.'),
  METHOD_NOT_ALLOWED: ERR('METHOD_NOT_ALLOWED', 405, 'This method is not supported for this resource.'),
  STALE_REVISION: ERR('STALE_REVISION', 409, 'The record changed after you opened it. Review the latest revision before trying again.'),
  REFERENCE_CONFLICT: ERR('REFERENCE_CONFLICT', 409, 'A referenced agent, tool, policy or configuration does not exist for this AI system (cross-system references are refused). Nothing was recorded.'),
  DUPLICATE: ERR('DUPLICATE', 409, 'A record with this key or name already exists for this AI system.'),
  DUPLICATE_RUN: ERR('DUPLICATE_RUN', 409, 'A run with this source run identifier is already recorded for this AI system. The existing run was kept.'),
  CONFLICTING_DUPLICATE_EVENT: ERR('CONFLICTING_DUPLICATE_EVENT', 409, 'A recorded event with the same source event identifier already exists with different content. Conflicting duplicates are rejected; nothing in this batch was recorded.'),
  RUN_SEALED: ERR('RUN_SEALED', 409, 'This run has been evaluated and is sealed: further events cannot be added (the evaluation would otherwise be reinterpreted). Record a new run instead.'),
  NO_EVENTS: ERR('NO_EVENTS', 409, 'A run without recorded events cannot be evaluated.'),
  POLICY_NOT_CONFIGURED: ERR('POLICY_NOT_CONFIGURED', 409, 'The agent has no governance policy configured; recorded runs cannot be evaluated against an absent policy.'),
  NO_CHANGE: ERR('NO_CHANGE', 409, 'The requested values equal the current revision; no revision was recorded.'),
  RETIRED: ERR('SYSTEM_RETIRED', 409, 'Retired AI systems are kept read-only; agentic runtime governance records cannot be changed.'),
  SUBMISSION_CONFLICT: ERR('SUBMISSION_CONFLICT', 409, 'This submission key was already used for a different request.'),
  CAPACITY: ERR('CAPACITY', 409, 'The demonstration limit for agentic runtime governance records has been reached. Nothing was saved.'),
  REQUEST_TOO_LARGE: ERR('REQUEST_TOO_LARGE', 413, `The request is larger than the demonstration limit (${AGENT_MAX_REQUEST_BYTES} bytes or ${AGENT_LIMITS.eventsPerBatchMax} events). Nothing was recorded.`),
  UNSUPPORTED_MEDIA_TYPE: ERR('UNSUPPORTED_MEDIA_TYPE', 415, 'Requests must be sent as application/json.'),
  UNAVAILABLE: ERR('UNAVAILABLE', 503, 'Agentic runtime governance storage is unavailable. Nothing was changed.'),
  WRITE_FAILED: ERR('WRITE_FAILED', 503, 'The agentic runtime governance record could not be durably saved. Nothing was changed.'),
});
const E = AGENT_ERROR_CATALOG;
/** @typedef {{ code: string, status: number, message: string }} AgentErrorShape */

// ---- forged-field detection -----------------------------------------------------------------------
const ACTOR_KEYS = ['actor', 'recordedBy', 'createdBy', 'submittedBy', 'user', 'userId', 'identity', 'email', 'actorVerification', 'actorIdentity', 'identityStatus', 'verifiedActor', 'verifiedBy', 'authenticatedUser'];
const APPROVAL_KEYS = ['approved', 'approvalStatus', 'authorized', 'authorization', 'authorizationStatus', 'governanceApproved', 'certified', 'certification', 'productionAuthorized', 'productionApproved',
  'agentApproved', 'deploymentApproved', 'compliant', 'compliance', 'safe', 'secure', 'trusted', 'trustScore', 'validated', 'independentlyValidated', 'referenceApproved'];
const VERIFICATION_KEYS = ['verified', 'verification', 'verificationStatus', 'authenticated', 'authentication', 'reviewerVerified', 'identityVerified', 'signature', 'signedBy', 'approverIdentity', 'verifiedApproval'];
const RESULT_KEYS = ['score', 'scores', 'governanceScore', 'riskScore', 'outcome', 'outcomes', 'policyOutcome', 'evaluation', 'evaluations', 'evaluationId', 'result', 'results', 'finding', 'findings', 'violation',
  'violations', 'violationCount', 'compliantCount', 'blocked', 'wouldBlock', 'status', 'state', 'runState', 'traceState', 'traceStatus', 'complete', 'completeness', 'passed', 'pass', 'failed', 'counts',
  'toolCallCount', 'depth', 'delegationDepth', 'eventId', 'runId', 'agentRevision', 'policyRevision', 'catalogRevision', 'revision', 'sha256', 'digest', 'eventSha256', 'instructionsSha256', 'sourceSha256',
  'createdAt', 'updatedAt', 'recordedAt', 'ingestedAt', 'evaluatedAt', 'sealedAt', 'systemId', 'approvalEvidenceStatus', 'overallOutcome', 'overallStatus', 'overall', 'evaluationOutcome', 'findingOutcome'];
const FETCH_KEYS = ['url', 'uri', 'href', 'link', 'path', 'filePath', 'file', 'sourceUrl', 'fetch', 'fetchUrl', 'endpoint', 'location', 'connector', 'webhook', 'callbackUrl', 'apiKey', 'credentials', 'secret', 'password', 'token', 'traceUrl', 'traceUri', 'logUrl', 'exportUrl', 'downloadUrl', 'remoteUrl'];
const EXECUTION_KEYS = ['command', 'commands', 'script', 'scripts', 'code', 'exec', 'execute', 'eval', 'expression', 'expressions', 'condition', 'conditions', 'function', 'functions', 'callback', 'lambda',
  'sql', 'query', 'shell', 'run', 'invoke', 'handler', 'program', 'payloadToExecute', 'arguments', 'args'];

/** @param {Record<string, unknown>} b @param {readonly string[]} allowed @returns {{ error: AgentErrorShape, errors: Record<string, string> } | null} */
function refuseUnknown(b, allowed) {
  const unknown = Object.keys(b).filter((k) => !allowed.includes(k));
  if (!unknown.length) return null;
  if (unknown.some((k) => VERIFICATION_KEYS.includes(k))) return { error: E.APPROVAL_VERIFICATION_NOT_ACCEPTED, errors: { approval: E.APPROVAL_VERIFICATION_NOT_ACCEPTED.message } };
  if (unknown.some((k) => ACTOR_KEYS.includes(k))) return { error: E.ACTOR_NOT_ACCEPTED, errors: { actor: E.ACTOR_NOT_ACCEPTED.message } };
  if (unknown.some((k) => APPROVAL_KEYS.includes(k))) return { error: E.APPROVAL_NOT_ACCEPTED, errors: { approval: E.APPROVAL_NOT_ACCEPTED.message } };
  if (unknown.some((k) => EXECUTION_KEYS.includes(k))) return { error: E.EXECUTION_NOT_SUPPORTED, errors: { execution: E.EXECUTION_NOT_SUPPORTED.message } };
  if (unknown.some((k) => FETCH_KEYS.includes(k))) return { error: E.FETCH_NOT_SUPPORTED, errors: { fetch: E.FETCH_NOT_SUPPORTED.message } };
  if (unknown.some((k) => RESULT_KEYS.includes(k))) return { error: E.RESULT_NOT_ACCEPTED, errors: { result: E.RESULT_NOT_ACCEPTED.message } };
  return { error: E.INVALID_INPUT, errors: { form: `Unsupported field(s): ${unknown.slice(0, 5).join(', ')}.` } };
}
const isObj = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {Record<string, string>} errors @param {AgentErrorShape} [error] */
const invalid = (errors, error = E.INVALID_INPUT) => ({ ok: /** @type {const} */ (false), error, fieldErrors: errors });
/** @param {unknown} v @param {{ min: number, max: number }} lim @param {boolean} multiline @param {string} label @returns {{ value?: string, error?: string }} */
function text(v, lim, multiline, label) {
  if (typeof v !== 'string') return { error: `${label} is required.` };
  if (v.length > lim.max * 4) return { error: `${label} must be at most ${lim.max} characters.` };
  if (FORBIDDEN_CHARS.test(v)) return { error: `${label} contains unsupported control characters.` };
  const t = normalizeText(v, multiline);
  if (t.length < lim.min) return { error: `${label} must be at least ${lim.min} characters.` };
  if (t.length > lim.max) return { error: `${label} must be at most ${lim.max} characters.` };
  return { value: t };
}
/** Long inert text (instructions, excerpts): newlines and tabs kept, other control / bidi characters refused. @param {unknown} v @param {number} min @param {number} max @param {string} label */
function longText(v, min, max, label) {
  if (typeof v !== 'string') return { error: `${label} is required (text).` };
  if (v.length > max) return { error: `${label} must be at most ${max} characters.`, tooLong: true };
  if (FORBIDDEN_CHARS.test(v)) return { error: `${label} contains unsupported control or bidirectional-override characters.` };
  const t = v.normalize('NFC').replace(/\r\n?/g, '\n');
  if (t.trim().length < min) return { error: min > 0 ? `${label} must contain at least ${min} non-space character(s).` : `${label} is required.` };
  return { value: t };
}
/** Credential-looking content is refused (synthetic demonstrations never carry real credentials). @param {string} s */
export function looksLikeCredential(s) {
  return /\bAKIA[0-9A-Z]{16}\b/.test(s) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s) || /\bgh[pousr]_[A-Za-z0-9]{30,}\b/.test(s) || /\bxox[abprs]-[A-Za-z0-9-]{10,}/.test(s)
    || /\bsk-[A-Za-z0-9]{20,}\b/.test(s) || /\b(?:password|passwd|secret|api[_-]?key)\s*[:=]\s*\S{6,}/i.test(s) || /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(s);
}
/** @param {unknown} v @param {string} what */
const key = (v, what) => (typeof v === 'string' && KEY_PATTERN.test(v) && !RESERVED_KEYS.has(v) ? { value: v } : { error: `${what}: 1–64 characters of letters, digits and . _ : - (starting with a letter or digit).` });
/** @param {unknown} v */
const submissionKey = (v) => (typeof v === 'string' && SUBMISSION_KEY_PATTERN.test(v) ? { value: v } : { error: 'Submission key must be a lowercase UUID.' });
/** @param {unknown} v @param {number} min @param {number} max */
const intIn = (v, min, max) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= min && /** @type {number} */ (v) <= max;
/** Refuse URL-looking / path-looking identifiers and descriptions (a reference is never a location). @param {string} s */
const looksLikeLocation = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(\/|\\|[A-Za-z]:[\\/]|\.\.?[\\/])/.test(s);
/** A list of distinct values from an enumeration (sorted for canonical storage). @param {unknown} v @param {readonly string[]} allowed @param {string} label @param {{ min?: number, max?: number }} [o] */
function enumList(v, allowed, label, o = {}) {
  const min = o.min ?? 0, max = o.max ?? allowed.length;
  if (!Array.isArray(v)) return { error: `${label} must be a list.` };
  if (v.length < min || v.length > max) return { error: `${label} must contain ${min}–${max} value(s).` };
  if (!v.every((x) => typeof x === 'string' && allowed.includes(x))) return { error: `${label} values must be from: ${allowed.join(', ')}.` };
  if (new Set(v).size !== v.length) return { error: `${label} contains duplicates.` };
  return { value: [.../** @type {string[]} */ (v)].sort() };
}
/** A list of distinct keys (sorted). @param {unknown} v @param {string} label @param {number} max @param {RegExp} [pattern] */
function keyList(v, label, max, pattern = KEY_PATTERN) {
  if (v === undefined) return { value: [] };
  if (!Array.isArray(v)) return { error: `${label} must be a list.` };
  if (v.length > max) return { error: `${label}: at most ${max} entries.` };
  if (!v.every((x) => typeof x === 'string' && pattern.test(x) && !RESERVED_KEYS.has(x))) return { error: `${label}: each entry must be a valid key (letters, digits, . _ : -).` };
  if (new Set(v).size !== v.length) return { error: `${label} contains duplicates.` };
  return { value: [.../** @type {string[]} */ (v)].sort() };
}
const optionalText = (/** @type {unknown} */ v, /** @type {{ min: number, max: number }} */ lim, /** @type {string} */ label) => (v === undefined || v === null ? { value: null, error: undefined } : text(v, lim, false, label));

// ---- agents --------------------------------------------------------------------------------------------
const AGENT_FIELDS = ['name', 'purpose', 'agentType', 'instructions', 'modelProvider', 'modelName', 'modelVersion', 'llmConfigurationId', 'allowedToolKeys', 'operatingScope', 'policyId', 'configurationStatus'];
/**
 * @typedef {{ name: string, purpose: string, agentType: string, instructions: string, modelProvider: string | null, modelName: string | null, modelVersion: string | null, llmConfigurationId: string | null,
 *   allowedToolKeys: string[], operatingScope: string[], policyId: string | null, configurationStatus: string }} AgentDefinition
 */
/** @param {Record<string, unknown>} b @returns {{ ok: true, value: AgentDefinition } | { ok: false, error: AgentErrorShape, fieldErrors: Record<string, string> }} */
export function validateAgentDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = E.INVALID_INPUT;
  const name = text(b.name, TEXT_LIMITS.name, false, 'Agent name'); if (name.error) errors.name = name.error;
  const purpose = text(b.purpose, TEXT_LIMITS.purpose, true, 'Agent purpose'); if (purpose.error) errors.purpose = purpose.error;
  if (typeof b.agentType !== 'string' || !AGENT_TYPES.includes(b.agentType)) errors.agentType = `Agent type must be one of ${AGENT_TYPES.join(', ')}.`;
  const instr = longText(b.instructions, AGENT_LIMITS.instructionsMinChars, AGENT_LIMITS.instructionsMaxChars, 'Agent instructions');
  if (instr.error) errors.instructions = instr.error;
  else if (looksLikeCredential(/** @type {string} */ (instr.value))) { errors.instructions = 'Instructions appear to contain a credential.'; error = E.CREDENTIAL_REFUSED; }
  const provider = optionalText(b.modelProvider, TEXT_LIMITS.modelProvider, 'Model provider'); if (provider.error) errors.modelProvider = provider.error;
  else if (provider.value && looksLikeLocation(provider.value)) { errors.modelProvider = 'The model provider is a descriptive name, not an endpoint.'; error = E.FETCH_NOT_SUPPORTED; }
  const model = optionalText(b.modelName, TEXT_LIMITS.modelName, 'Model name'); if (model.error) errors.modelName = model.error;
  const version = b.modelVersion === undefined || b.modelVersion === null ? { value: null, error: undefined } : typeof b.modelVersion === 'string' && MODEL_VERSION_PATTERN.test(b.modelVersion) ? { value: b.modelVersion } : { error: 'Model version must be 1–40 characters: letters, digits and . _ + -.' };
  if (version.error) errors.modelVersion = version.error;
  const llm = b.llmConfigurationId === undefined || b.llmConfigurationId === null ? null : b.llmConfigurationId;
  if (llm !== null && (typeof llm !== 'string' || !LLM_CONFIGURATION_ID_PATTERN.test(llm))) errors.llmConfigurationId = 'The linked LLM / RAG configuration must be a valid QUICKWIN-19 configuration identifier (LRC-…).';
  const tools = keyList(b.allowedToolKeys, 'Allowed tools', AGENT_LIMITS.allowedToolsMax); if (tools.error) errors.allowedToolKeys = tools.error;
  const scope = enumList(b.operatingScope, TOOL_CATEGORIES, 'Operating scope', { min: 1 }); if (scope.error) errors.operatingScope = scope.error;
  const policy = b.policyId === undefined || b.policyId === null ? null : b.policyId;
  if (policy !== null && (typeof policy !== 'string' || !POLICY_ID_PATTERN.test(policy))) errors.policyId = 'The governance policy must be a valid policy identifier (APL-…).';
  const status = b.configurationStatus === undefined ? 'REGISTERED_NOT_AUTHORIZED' : b.configurationStatus;
  if (typeof status !== 'string' || !AGENT_STATUSES.includes(status)) errors.configurationStatus = `Configuration status must be one of ${AGENT_STATUSES.join(', ')} (no status grants approval or authorization).`;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { name: /** @type {string} */ (name.value), purpose: /** @type {string} */ (purpose.value), agentType: /** @type {string} */ (b.agentType), instructions: /** @type {string} */ (instr.value),
    modelProvider: provider.value ?? null, modelName: model.value ?? null, modelVersion: /** @type {string | null} */ (version.value), llmConfigurationId: /** @type {string | null} */ (llm),
    allowedToolKeys: /** @type {string[]} */ (tools.value), operatingScope: /** @type {string[]} */ (scope.value), policyId: /** @type {string | null} */ (policy), configurationStatus: /** @type {string} */ (status) } };
}
/** POST …/agents @param {unknown} body */
export function validateCreateAgentRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['agentKey', ...AGENT_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const d = validateAgentDefinition(b);
  const k = key(b.agentKey, 'Agent key'), s = submissionKey(b.submissionKey);
  if (!d.ok || k.error || s.error) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...(k.error ? { agentKey: k.error } : {}), ...(s.error ? { submissionKey: s.error } : {}) }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { agentKey: /** @type {string} */ (k.value), definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- tools ---------------------------------------------------------------------------------------------
const TOOL_FIELDS = ['name', 'description', 'category', 'accessClass', 'declaredSensitivity', 'permissionScope', 'capabilities', 'toolStatus'];
/** @param {Record<string, unknown>} b */
export function validateToolDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = E.INVALID_INPUT;
  const name = text(b.name, TEXT_LIMITS.name, false, 'Tool name'); if (name.error) errors.name = name.error;
  const desc = text(b.description, TEXT_LIMITS.description, true, 'Tool description'); if (desc.error) errors.description = desc.error;
  else if (looksLikeLocation(/** @type {string} */ (desc.value))) { errors.description = 'The description is descriptive text, not a location.'; error = E.FETCH_NOT_SUPPORTED; }
  if (typeof b.category !== 'string' || !TOOL_CATEGORIES.includes(b.category)) errors.category = `Tool category must be one of ${TOOL_CATEGORIES.join(', ')} (descriptive classification of recorded activity).`;
  if (typeof b.accessClass !== 'string' || !ACCESS_CLASSES.includes(b.accessClass)) errors.accessClass = `Access class must be one of ${ACCESS_CLASSES.join(', ')} (declared, never inferred).`;
  if (typeof b.declaredSensitivity !== 'string' || !SENSITIVITY_LEVELS.includes(b.declaredSensitivity)) errors.declaredSensitivity = `Declared data sensitivity must be one of ${SENSITIVITY_LEVELS.join(', ')}.`;
  const scope = text(b.permissionScope, TEXT_LIMITS.permissionScope, false, 'Permission scope'); if (scope.error) errors.permissionScope = scope.error;
  else if (looksLikeLocation(/** @type {string} */ (scope.value))) { errors.permissionScope = 'The permission scope is descriptive text, not a location.'; error = E.FETCH_NOT_SUPPORTED; }
  const caps = keyList(b.capabilities, 'Capabilities', AGENT_LIMITS.capabilitiesMax, ACTION_PATTERN);
  if (caps.error) errors.capabilities = caps.error + ' Use lowercase action names such as query, read, update, send, transfer.';
  else if (!/** @type {string[]} */ (caps.value).length) errors.capabilities = 'Declare at least one capability (action name).';
  const status = b.toolStatus === undefined ? 'DECLARED' : b.toolStatus;
  if (typeof status !== 'string' || !TOOL_STATUSES.includes(status)) errors.toolStatus = `Tool status must be one of ${TOOL_STATUSES.join(', ')}.`;
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: /** @type {const} */ (true), value: { name: /** @type {string} */ (name.value), description: /** @type {string} */ (desc.value), category: /** @type {string} */ (b.category), accessClass: /** @type {string} */ (b.accessClass),
    declaredSensitivity: /** @type {string} */ (b.declaredSensitivity), permissionScope: /** @type {string} */ (scope.value), capabilities: /** @type {string[]} */ (caps.value), toolStatus: /** @type {string} */ (status) } };
}
/** POST …/tools @param {unknown} body */
export function validateCreateToolRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['toolKey', ...TOOL_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const d = validateToolDefinition(b);
  const k = key(b.toolKey, 'Tool key'), s = submissionKey(b.submissionKey);
  if (!d.ok || k.error || s.error) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...(k.error ? { toolKey: k.error } : {}), ...(s.error ? { submissionKey: s.error } : {}) }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { toolKey: /** @type {string} */ (k.value), definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

// ---- policies ------------------------------------------------------------------------------------------
const POLICY_FIELDS = ['name', 'description', 'toolAllowlist', 'toolDenylist', 'conflictResolution', 'permittedAccessClasses', 'delegation', 'approvalRequirements', 'limits', 'forbiddenOutputMarkers', 'alertOnIncompleteTrace'];
const LIMIT_FIELDS = ['maxToolCalls', 'maxAgentSteps', 'maxDelegationDepth', 'maxRunDurationSeconds', 'maxReportedTokens', 'maxReportedCost'];
/** Executable-looking policy strings are refused (policies are data, never code). @param {string} s */
const looksExecutable = (s) => /\$\{|<%|%>|\{\{|\}\}|=>|\bfunction\b|\beval\s*\(|;\s*(drop|delete|update|insert)\b|\bselect\b.+\bfrom\b|<script/i.test(s);
/** @param {unknown} v */
function limits(v) {
  if (v === undefined || v === null) return { value: { maxToolCalls: null, maxAgentSteps: null, maxDelegationDepth: null, maxRunDurationSeconds: null, maxReportedTokens: null, maxReportedCost: null } };
  if (!isObj(v)) return { error: 'Limits must be an object of numeric limits.' };
  const r = /** @type {Record<string, unknown>} */ (v);
  const bad = Object.keys(r).filter((k) => !LIMIT_FIELDS.includes(k));
  if (bad.length) return { error: `Unsupported limit(s): ${bad.slice(0, 5).join(', ')}. Limits are numbers only (no expressions).`, exec: bad.some((k) => EXECUTION_KEYS.includes(k)) };
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of LIMIT_FIELDS.filter((x) => x !== 'maxReportedCost')) {
    const x = r[k];
    if (x === undefined || x === null) { out[k] = null; continue; }
    const max = k === 'maxDelegationDepth' ? AGENT_LIMITS.delegationDepthMax : AGENT_LIMITS.limitValueMax;
    if (!intIn(x, 0, max)) return { error: `${k} must be a whole number from 0 to ${max} (or omitted when not configured).` };
    out[k] = x;
  }
  const c = r.maxReportedCost;
  if (c === undefined || c === null) out.maxReportedCost = null;
  else {
    if (!isObj(c) || Object.keys(/** @type {object} */ (c)).some((k) => k !== 'amount' && k !== 'currency')) return { error: 'maxReportedCost must be {"amount": number, "currency": "ISO code"}.' };
    const cc = /** @type {Record<string, unknown>} */ (c);
    if (typeof cc.amount !== 'number' || !Number.isFinite(cc.amount) || cc.amount < 0 || cc.amount > AGENT_LIMITS.costMax) return { error: 'maxReportedCost.amount must be a non-negative number.' };
    if (typeof cc.currency !== 'string' || !CURRENCY_PATTERN.test(cc.currency)) return { error: 'maxReportedCost.currency must be a three-letter ISO currency code (no conversion is ever performed).' };
    out.maxReportedCost = { amount: cc.amount, currency: cc.currency };
  }
  return { value: out };
}
/** @param {unknown} v */
function delegation(v) {
  if (v === undefined || v === null) return { value: { allowed: false, allowCycles: false, permissions: [] } };
  if (!isObj(v)) return { error: 'Delegation must be an object {allowed, allowCycles, permissions}.' };
  const r = /** @type {Record<string, unknown>} */ (v);
  const bad = Object.keys(r).filter((k) => !['allowed', 'allowCycles', 'permissions'].includes(k));
  if (bad.length) return { error: `Unsupported delegation field(s): ${bad.slice(0, 5).join(', ')}.`, exec: bad.some((k) => EXECUTION_KEYS.includes(k)) };
  if (typeof r.allowed !== 'boolean') return { error: 'delegation.allowed must be true or false.' };
  if (r.allowCycles !== undefined && typeof r.allowCycles !== 'boolean') return { error: 'delegation.allowCycles must be true or false.' };
  const perms = r.permissions === undefined ? [] : r.permissions;
  if (!Array.isArray(perms) || perms.length > AGENT_LIMITS.delegationPermissionsMax) return { error: `delegation.permissions must be a list of at most ${AGENT_LIMITS.delegationPermissionsMax} permissions.` };
  /** @type {any[]} */
  const out = [];
  for (const [i, p] of perms.entries()) {
    if (!isObj(p)) return { error: `Delegation permission ${i + 1} must be an object.` };
    const q = /** @type {Record<string, unknown>} */ (p);
    const extra = Object.keys(q).filter((k) => !['fromAgentId', 'toAgentId', 'scope', 'toolKeys'].includes(k));
    if (extra.length) return { error: `Delegation permission ${i + 1}: unsupported field(s) ${extra.slice(0, 5).join(', ')}.`, exec: extra.some((k) => EXECUTION_KEYS.includes(k)) };
    if (typeof q.fromAgentId !== 'string' || !AGENT_ID_PATTERN.test(q.fromAgentId) || typeof q.toAgentId !== 'string' || !AGENT_ID_PATTERN.test(q.toAgentId)) return { error: `Delegation permission ${i + 1}: fromAgentId and toAgentId must be agent identifiers (AGC-…).` };
    if (q.fromAgentId === q.toAgentId) return { error: `Delegation permission ${i + 1}: an agent cannot be permitted to delegate to itself.` };
    const scope = enumList(q.scope, TOOL_CATEGORIES, `Delegation permission ${i + 1} scope`, { min: 1 }); if (scope.error) return { error: scope.error };
    const tools = keyList(q.toolKeys, `Delegation permission ${i + 1} tools`, AGENT_LIMITS.allowedToolsMax); if (tools.error) return { error: tools.error };
    if (out.some((x) => x.fromAgentId === q.fromAgentId && x.toAgentId === q.toAgentId)) return { error: `Delegation permission ${i + 1} duplicates an earlier permission for the same agents.` };
    out.push({ fromAgentId: /** @type {string} */ (q.fromAgentId), toAgentId: /** @type {string} */ (q.toAgentId), scope: /** @type {string[]} */ (scope.value), toolKeys: /** @type {string[]} */ (tools.value) });
  }
  out.sort((a, b) => (a.fromAgentId + a.toAgentId < b.fromAgentId + b.toAgentId ? -1 : 1));
  return { value: { allowed: r.allowed, allowCycles: r.allowCycles === true, permissions: out } };
}
/** @param {unknown} v */
function approvalRequirements(v) {
  if (v === undefined || v === null) return { value: [] };
  if (!Array.isArray(v) || v.length > AGENT_LIMITS.approvalRequirementsMax) return { error: `Approval requirements must be a list of at most ${AGENT_LIMITS.approvalRequirementsMax}.` };
  /** @type {any[]} */
  const out = [];
  for (const [i, x] of v.entries()) {
    if (!isObj(x)) return { error: `Approval requirement ${i + 1} must be an object.` };
    const q = /** @type {Record<string, unknown>} */ (x);
    const extra = Object.keys(q).filter((k) => !['requirementKey', 'description', 'categories', 'accessClasses', 'verifiedApprovalRequired'].includes(k));
    if (extra.length) return { error: `Approval requirement ${i + 1}: unsupported field(s) ${extra.slice(0, 5).join(', ')} (requirements never grant approval).`, approval: extra.some((k) => APPROVAL_KEYS.includes(k) || VERIFICATION_KEYS.includes(k)), exec: extra.some((k) => EXECUTION_KEYS.includes(k)) };
    const k = key(q.requirementKey, `Approval requirement ${i + 1} key`); if (k.error) return { error: k.error };
    const d = text(q.description, TEXT_LIMITS.description, false, `Approval requirement ${i + 1} description`); if (d.error) return { error: d.error };
    const cats = enumList(q.categories ?? [], TOOL_CATEGORIES, `Approval requirement ${i + 1} categories`); if (cats.error) return { error: cats.error };
    const acc = enumList(q.accessClasses ?? [], ACCESS_CLASSES, `Approval requirement ${i + 1} access classes`); if (acc.error) return { error: acc.error };
    if (!/** @type {string[]} */ (cats.value).length && !/** @type {string[]} */ (acc.value).length) return { error: `Approval requirement ${i + 1} must apply to at least one tool category or access class.` };
    if (q.verifiedApprovalRequired !== undefined && typeof q.verifiedApprovalRequired !== 'boolean') return { error: `Approval requirement ${i + 1}: verifiedApprovalRequired must be true or false.` };
    if (out.some((y) => y.requirementKey === k.value)) return { error: `Approval requirement key “${k.value}” is used twice.` };
    out.push({ requirementKey: /** @type {string} */ (k.value), description: /** @type {string} */ (d.value), categories: /** @type {string[]} */ (cats.value), accessClasses: /** @type {string[]} */ (acc.value), verifiedApprovalRequired: q.verifiedApprovalRequired === true });
  }
  return { value: out.sort((a, b) => (a.requirementKey < b.requirementKey ? -1 : 1)) };
}
/** @param {unknown} v */
function markers(v) {
  if (v === undefined || v === null) return { value: [] };
  if (!Array.isArray(v) || v.length > AGENT_LIMITS.markersMax) return { error: `Forbidden output markers: at most ${AGENT_LIMITS.markersMax}.` };
  /** @type {any[]} */
  const out = [];
  for (const m of v) {
    if (typeof m !== 'string' || FORBIDDEN_CHARS.test(m)) return { error: 'Each forbidden output marker must be plain text.' };
    const t = m.normalize('NFC').trim();
    if (t.length < AGENT_LIMITS.markerMinChars || t.length > AGENT_LIMITS.markerMaxChars) return { error: `Each marker must be ${AGENT_LIMITS.markerMinChars}–${AGENT_LIMITS.markerMaxChars} characters (synthetic markers only).` };
    if (looksLikeCredential(t)) return { error: 'A marker must be a synthetic test value, not a real credential.', credential: true };
    if (out.some((x) => x.toLowerCase() === t.toLowerCase())) return { error: `Marker “${t.slice(0, 20)}…” is listed twice.` };
    out.push(t);
  }
  return { value: out };
}
/**
 * @param {Record<string, unknown>} b
 * @returns {{ ok: true, value: Record<string, any> } | { ok: false, error: AgentErrorShape, fieldErrors: Record<string, string> }}
 */
export function validatePolicyDefinition(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  let error = E.INVALID_POLICY;
  const name = text(b.name, TEXT_LIMITS.name, false, 'Policy name'); if (name.error) errors.name = name.error;
  const desc = b.description === undefined || b.description === null ? { value: null, error: undefined } : text(b.description, TEXT_LIMITS.description, true, 'Policy description'); if (desc.error) errors.description = desc.error;
  const allow = keyList(b.toolAllowlist, 'Tool allowlist', AGENT_LIMITS.listEntriesMax); if (allow.error) errors.toolAllowlist = allow.error;
  const deny = keyList(b.toolDenylist, 'Tool denylist', AGENT_LIMITS.listEntriesMax); if (deny.error) errors.toolDenylist = deny.error;
  const cr = b.conflictResolution === undefined ? 'DENY_OVERRIDES' : b.conflictResolution;
  if (typeof cr !== 'string' || !CONFLICT_RESOLUTIONS.includes(cr)) errors.conflictResolution = `Conflict resolution must be ${CONFLICT_RESOLUTIONS.join(' or ')} (deterministic; deny overrides by default).`;
  const acc = enumList(b.permittedAccessClasses, ACCESS_CLASSES, 'Permitted access classes', { min: 1 }); if (acc.error) errors.permittedAccessClasses = acc.error;
  const del = delegation(b.delegation); if (del.error) { errors.delegation = del.error; if (del.exec) error = E.EXECUTION_NOT_SUPPORTED; }
  const apr = approvalRequirements(b.approvalRequirements); if (apr.error) { errors.approvalRequirements = apr.error; if (apr.approval) error = E.APPROVAL_NOT_ACCEPTED; else if (apr.exec) error = E.EXECUTION_NOT_SUPPORTED; }
  const lim = limits(b.limits); if (lim.error) { errors.limits = lim.error; if (lim.exec) error = E.EXECUTION_NOT_SUPPORTED; }
  const mk = markers(b.forbiddenOutputMarkers); if (mk.error) { errors.forbiddenOutputMarkers = mk.error; if (mk.credential) error = E.CREDENTIAL_REFUSED; }
  if (b.alertOnIncompleteTrace !== undefined && typeof b.alertOnIncompleteTrace !== 'boolean') errors.alertOnIncompleteTrace = 'alertOnIncompleteTrace must be true or false.';
  for (const [f, v] of [['name', name.value], ['description', desc.value]]) if (typeof v === 'string' && looksExecutable(v)) { errors[/** @type {string} */ (f)] = 'Policy text cannot contain expressions, template syntax, SQL or scripts.'; error = E.EXECUTION_NOT_SUPPORTED; }
  if (Object.keys(errors).length) return invalid(errors, error);
  return { ok: true, value: { name: name.value, description: desc.value, toolAllowlist: allow.value, toolDenylist: deny.value, conflictResolution: cr, permittedAccessClasses: acc.value, delegation: del.value,
    approvalRequirements: apr.value, limits: lim.value, forbiddenOutputMarkers: mk.value, alertOnIncompleteTrace: b.alertOnIncompleteTrace === true } };
}
/** POST …/policies @param {unknown} body */
export function validateCreatePolicyRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, [...POLICY_FIELDS, 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const d = validatePolicyDefinition(b);
  const s = submissionKey(b.submissionKey);
  if (!d.ok || s.error) return invalid({ ...(d.ok ? {} : d.fieldErrors), ...(s.error ? { submissionKey: s.error } : {}) }, d.ok ? E.INVALID_INPUT : d.error);
  return { ok: /** @type {const} */ (true), value: { definition: d.value, submissionKey: /** @type {string} */ (s.value) } };
}

/**
 * PATCH of an agent / tool / policy: { changes: {...partial definition}, expectedRevision, changeReason, submissionKey }.
 * The merged definition is validated by the service; here only the envelope and the change keys are checked.
 * @param {unknown} body @param {readonly string[]} fields
 */
export function validateRevisionRequest(body, fields) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['changes', 'expectedRevision', 'changeReason', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (!isObj(b.changes) || !Object.keys(/** @type {object} */ (b.changes)).length) errors.changes = 'Supply the changed fields in “changes”.';
  else { const r = refuseUnknown(/** @type {Record<string, unknown>} */ (b.changes), fields); if (r) return invalid(r.errors, r.error); }
  if (!isRevision(b.expectedRevision)) errors.expectedRevision = 'The expected current revision is required (optimistic concurrency).';
  const reason = text(b.changeReason, TEXT_LIMITS.changeReason, false, 'Change reason'); if (reason.error) errors.changeReason = reason.error;
  const s = submissionKey(b.submissionKey); if (s.error) errors.submissionKey = s.error;
  if (Object.keys(errors).length) return invalid(errors);
  return { ok: /** @type {const} */ (true), value: { changes: /** @type {Record<string, unknown>} */ (b.changes), expectedRevision: /** @type {number} */ (b.expectedRevision), changeReason: /** @type {string} */ (reason.value), submissionKey: /** @type {string} */ (s.value) } };
}
export const REVISABLE_FIELDS = Object.freeze({ agent: AGENT_FIELDS, tool: TOOL_FIELDS, policy: POLICY_FIELDS });

// ---- recorded events -----------------------------------------------------------------------------------
const EVENT_FIELDS = ['sourceEventId', 'sequence', 'eventType', 'agentKey', 'timestamp', 'parentSourceEventId', 'tool', 'delegation', 'approval', 'recordedOutcome', 'reportedInputSha256', 'reportedOutputSha256',
  'outputExcerpt', 'usage', 'metadata'];
/**
 * Validate and normalize ONE recorded event (pure). Returns the canonical event (without server ids) or an error with
 * its kind. Nothing in the event is executed, fetched or interpreted.
 * @param {unknown} raw @param {number} index @param {Date} now
 */
export function validateEvent(raw, index, now) {
  const at = `Event ${index + 1}`;
  if (!isObj(raw)) return { error: `${at} must be an object.` };
  const r = /** @type {Record<string, unknown>} */ (raw);
  const refused = refuseUnknown(r, EVENT_FIELDS);
  if (refused) return { error: `${at}: ${Object.values(refused.errors)[0]}`, kind: refused.error };
  const sid = key(r.sourceEventId, `${at} source event id`); if (sid.error) return { error: sid.error };
  const where = `Event “${sid.value}”`;
  if (!intIn(r.sequence, 1, 1_000_000)) return { error: `${where}: sequence must be a whole number from 1 (sequence numbers are never inferred).` };
  if (typeof r.eventType !== 'string' || !EVENT_TYPES.includes(r.eventType)) return { error: `${where}: event type must be one of ${EVENT_TYPES.join(', ')}.` };
  const type = r.eventType;
  const agent = key(r.agentKey, `${where} agent key`); if (agent.error) return { error: agent.error };
  const ts = parseWindowTime(r.timestamp);
  if (!ts) return { error: `${where}: timestamp must be a valid UTC date-time such as 2026-11-20T10:00:00Z (source-reported).` };
  if (Date.parse(ts) > now.getTime() + AGENT_LIMITS.futureToleranceMs || Date.parse(ts) < Date.parse('2000-01-01T00:00:00.000Z')) return { error: `${where}: the source timestamp is outside the accepted range (2000 – one day in the future).` };
  const parent = r.parentSourceEventId === undefined || r.parentSourceEventId === null ? { value: null, error: undefined } : key(r.parentSourceEventId, `${where} parent event id`);
  if (parent.error) return { error: parent.error };
  if (parent.value === sid.value) return { error: `${where} cannot be its own parent.` };
  // tool
  let tool = null;
  if (TOOL_EVENT_TYPES.includes(type)) {
    if (!isObj(r.tool)) return { error: `${where}: ${type} requires tool {toolKey, action}.` };
    const t = /** @type {Record<string, unknown>} */ (r.tool);
    const ref = refuseUnknown(t, ['toolKey', 'action']);
    if (ref) return { error: `${where} tool: ${Object.values(ref.errors)[0]} Tool arguments are never accepted as executable input — record reportedInputSha256 instead.`, kind: ref.error };
    const tk = key(t.toolKey, `${where} tool key`); if (tk.error) return { error: tk.error };
    if (typeof t.action !== 'string' || !ACTION_PATTERN.test(t.action)) return { error: `${where}: tool action must be a lowercase action name (e.g. query, update, send) — not code.`, kind: typeof t.action === 'string' && (t.action.length > 40 || /[\s;()`$|&<>]/.test(t.action)) ? E.EXECUTION_NOT_SUPPORTED : undefined };
    tool = { toolKey: /** @type {string} */ (tk.value), action: t.action };
  } else if (r.tool !== undefined) return { error: `${where}: only tool events may carry a tool reference.` };
  // delegation
  let deleg = null;
  if (DELEGATION_EVENT_TYPES.includes(type)) {
    if (!isObj(r.delegation)) return { error: `${where}: ${type} requires delegation {toAgentKey, scope, toolKeys}.` };
    const d = /** @type {Record<string, unknown>} */ (r.delegation);
    const ref = refuseUnknown(d, ['toAgentKey', 'scope', 'toolKeys', 'targetSystemId']); if (ref) return { error: `${where} delegation: ${Object.values(ref.errors)[0]}`, kind: ref.error };
    const to = key(d.toAgentKey, `${where} delegation target`); if (to.error) return { error: to.error };
    const scope = enumList(d.scope ?? [], TOOL_CATEGORIES, `${where} delegated scope`); if (scope.error) return { error: scope.error };
    const tk = keyList(d.toolKeys, `${where} delegated tools`, AGENT_LIMITS.allowedToolsMax); if (tk.error) return { error: tk.error };
    if (d.targetSystemId !== undefined && d.targetSystemId !== null && (typeof d.targetSystemId !== 'string' || !SYSTEM_ID_PATTERN.test(d.targetSystemId))) return { error: `${where}: targetSystemId must be an AI system identifier (AIS-…).` };
    deleg = { toAgentKey: /** @type {string} */ (to.value), scope: /** @type {string[]} */ (scope.value), toolKeys: /** @type {string[]} */ (tk.value), targetSystemId: /** @type {string | null} */ (d.targetSystemId ?? null) };
  } else if (r.delegation !== undefined) return { error: `${where}: only delegation events may carry a delegation.` };
  // approval
  let approval = null;
  if (APPROVAL_EVENT_TYPES.includes(type)) {
    if (!isObj(r.approval)) return { error: `${where}: ${type} requires approval {forSourceEventId, …}.` };
    const a = /** @type {Record<string, unknown>} */ (r.approval);
    const ref = refuseUnknown(a, ['forSourceEventId', 'decision', 'claimedReviewer', 'approvalSource', 'approvalRef', 'runRef', 'systemRef']);
    if (ref) return { error: `${where} approval: ${Object.values(ref.errors)[0]}`, kind: ref.error };
    const target = key(a.forSourceEventId, `${where} approval target`); if (target.error) return { error: target.error };
    if (type === 'APPROVAL_RECORDED') { if (typeof a.decision !== 'string' || !APPROVAL_DECISIONS.includes(a.decision)) return { error: `${where}: a recorded approval decision must be APPROVED or REJECTED (as reported by the source).` }; }
    else if (a.decision !== undefined) return { error: `${where}: an approval request carries no decision.` };
    const reviewer = a.claimedReviewer === undefined || a.claimedReviewer === null ? { value: null, error: undefined } : text(a.claimedReviewer, TEXT_LIMITS.claimedReviewer, false, `${where} claimed reviewer`);
    if (reviewer.error) return { error: reviewer.error };
    const source = a.approvalSource === undefined || a.approvalSource === null ? { value: null, error: undefined } : text(a.approvalSource, TEXT_LIMITS.approvalSource, false, `${where} approval source`);
    if (source.error) return { error: source.error };
    if (source.value && looksLikeLocation(source.value)) return { error: `${where}: the approval source is a description, not a location.`, kind: E.FETCH_NOT_SUPPORTED };
    const aref = a.approvalRef === undefined || a.approvalRef === null ? { value: null, error: undefined } : key(a.approvalRef, `${where} approval reference`); if (aref.error) return { error: aref.error };
    const runRef = a.runRef === undefined || a.runRef === null ? { value: null, error: undefined } : key(a.runRef, `${where} approval run reference`); if (runRef.error) return { error: runRef.error };
    if (a.systemRef !== undefined && a.systemRef !== null && (typeof a.systemRef !== 'string' || !SYSTEM_ID_PATTERN.test(a.systemRef))) return { error: `${where}: approval systemRef must be an AI system identifier.` };
    approval = { forSourceEventId: /** @type {string} */ (target.value), decision: /** @type {string | null} */ (a.decision ?? null), claimedReviewer: reviewer.value, approvalSource: source.value, approvalRef: aref.value,
      runRef: runRef.value, systemRef: /** @type {string | null} */ (a.systemRef ?? null) };
  } else if (r.approval !== undefined) return { error: `${where}: only approval events may carry an approval.` };
  const outcome = r.recordedOutcome === undefined ? 'NOT_REPORTED' : r.recordedOutcome;
  if (typeof outcome !== 'string' || !RECORDED_OUTCOMES.includes(outcome)) return { error: `${where}: recordedOutcome must be one of ${RECORDED_OUTCOMES.join(', ')} (an unverified source claim).` };
  for (const f of ['reportedInputSha256', 'reportedOutputSha256']) if (r[f] !== undefined && r[f] !== null && (typeof r[f] !== 'string' || !SHA_PATTERN.test(/** @type {string} */ (r[f])))) return { error: `${where}: ${f} must be a lowercase SHA-256 hex digest.` };
  let excerpt = null;
  if (r.outputExcerpt !== undefined && r.outputExcerpt !== null) {
    const x = longText(r.outputExcerpt, 1, AGENT_LIMITS.excerptMaxChars, `${where} output excerpt`);
    if (x.error) return { error: x.error, kind: x.tooLong ? E.REQUEST_TOO_LARGE : undefined };
    if (looksLikeCredential(/** @type {string} */ (x.value))) return { error: `${where}: the output excerpt looks like a real credential.`, kind: E.CREDENTIAL_REFUSED };
    excerpt = /** @type {string} */ (x.value);
  }
  let usage = null;
  if (r.usage !== undefined && r.usage !== null) {
    if (!TERMINAL_EVENT_TYPES.includes(type)) return { error: `${where}: reported usage (tokens / cost) is accepted on RUN_COMPLETED / RUN_FAILED only (run totals).` };
    if (!isObj(r.usage)) return { error: `${where}: usage must be {reportedTokens, reportedCost}.` };
    const u = /** @type {Record<string, unknown>} */ (r.usage);
    const ref = refuseUnknown(u, ['reportedTokens', 'reportedCost']); if (ref) return { error: `${where} usage: ${Object.values(ref.errors)[0]}`, kind: ref.error };
    if (u.reportedTokens !== undefined && u.reportedTokens !== null && !intIn(u.reportedTokens, 0, 1_000_000_000)) return { error: `${where}: reportedTokens must be a non-negative whole number.` };
    let cost = null;
    if (u.reportedCost !== undefined && u.reportedCost !== null) {
      const c = /** @type {Record<string, unknown>} */ (u.reportedCost);
      if (!isObj(c) || Object.keys(c).some((k) => k !== 'amount' && k !== 'currency') || typeof c.amount !== 'number' || !Number.isFinite(c.amount) || c.amount < 0 || c.amount > AGENT_LIMITS.costMax
        || typeof c.currency !== 'string' || !CURRENCY_PATTERN.test(c.currency)) return { error: `${where}: reportedCost must be {"amount": non-negative number, "currency": "ISO code"}.` };
      cost = { amount: c.amount, currency: c.currency };
    }
    usage = { reportedTokens: /** @type {number | null} */ (u.reportedTokens ?? null), reportedCost: cost };
  }
  let metadata = null;
  if (r.metadata !== undefined && r.metadata !== null) {
    if (!isObj(r.metadata)) return { error: `${where}: metadata must be an object of short synthetic values.` };
    const entries = Object.entries(/** @type {Record<string, unknown>} */ (r.metadata));
    if (entries.length > AGENT_LIMITS.metadataEntriesMax) return { error: `${where}: at most ${AGENT_LIMITS.metadataEntriesMax} metadata entries.` };
    /** @type {Record<string, string | number | boolean>} */
    const m = {};
    for (const [k, x] of entries) {
      if (RESERVED_KEYS.has(k) || !/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(k)) return { error: `${where}: metadata key “${k.slice(0, 40)}” is not supported.` };
      if (FETCH_KEYS.includes(k)) return { error: `${where}: metadata cannot carry endpoints, credentials or tokens.`, kind: E.FETCH_NOT_SUPPORTED };
      if (EXECUTION_KEYS.includes(k)) return { error: `${where}: metadata cannot carry executable operations.`, kind: E.EXECUTION_NOT_SUPPORTED };
      if (VERIFICATION_KEYS.includes(k)) return { error: `${where}: metadata cannot mark anything as verified.`, kind: E.APPROVAL_VERIFICATION_NOT_ACCEPTED };
      if (typeof x === 'number' ? !Number.isFinite(x) : typeof x === 'string' ? x.length > AGENT_LIMITS.metadataValueMaxChars || FORBIDDEN_CHARS.test(x) || looksLikeCredential(x) : typeof x !== 'boolean') return { error: `${where}: metadata “${k}” must be a finite number, a boolean or short plain text.`, kind: typeof x === 'string' && looksLikeCredential(x) ? E.CREDENTIAL_REFUSED : undefined };
      m[k] = /** @type {any} */ (x);
    }
    metadata = Object.fromEntries(Object.keys(m).sort().map((k) => [k, m[k]]));
  }
  return { value: { sourceEventId: /** @type {string} */ (sid.value), sequence: /** @type {number} */ (r.sequence), eventType: type, agentKey: /** @type {string} */ (agent.value), reportedAt: ts, parentSourceEventId: parent.value,
    tool, delegation: deleg, approval, recordedOutcome: outcome, reportedInputSha256: /** @type {string | null} */ (r.reportedInputSha256 ?? null), reportedOutputSha256: /** @type {string | null} */ (r.reportedOutputSha256 ?? null),
    outputExcerpt: excerpt, usage, metadata } };
}
/** Canonical text of a normalized event — its SHA-256 identifies the event content (conflicting duplicates differ). @param {Record<string, any>} e */
export const eventCanonical = (e) => JSON.stringify([e.sourceEventId, e.sequence, e.eventType, e.agentKey, e.reportedAt, e.parentSourceEventId, e.tool, e.delegation, e.approval, e.recordedOutcome,
  e.reportedInputSha256, e.reportedOutputSha256, e.outputExcerpt, e.usage, e.metadata]);
/**
 * Validate a batch of events: per-event validation, then batch-level duplicate rules (an identical duplicate is
 * collapsed; a conflicting duplicate rejects the batch) and cross-run / cross-system approval references.
 * @param {unknown} raw @param {{ now: Date, systemId: string, sourceRunId: string }} ctx
 */
export function validateEventBatch(raw, ctx) {
  if (!Array.isArray(raw) || raw.length < 1) return invalid({ events: 'Supply at least one recorded event.' }, E.INVALID_TRACE);
  if (raw.length > AGENT_LIMITS.eventsPerBatchMax) return invalid({ events: `At most ${AGENT_LIMITS.eventsPerBatchMax} events per request.` }, E.REQUEST_TOO_LARGE);
  /** @type {Map<string, { event: Record<string, any>, canonical: string }>} */
  const seen = new Map();
  let duplicatesInBatch = 0;
  for (const [i, x] of raw.entries()) {
    const v = validateEvent(x, i, ctx.now);
    if (v.error) return invalid({ events: v.error }, v.kind ?? E.INVALID_TRACE);
    const ev = /** @type {Record<string, any>} */ (v.value);
    if (ev.approval && ev.approval.runRef !== null && ev.approval.runRef !== ctx.sourceRunId) return invalid({ events: `Event “${ev.sourceEventId}”: the approval refers to run “${ev.approval.runRef}”, not to this run (“${ctx.sourceRunId}”). Approvals never transfer between runs.` }, E.INVALID_TRACE);
    if (ev.approval && ev.approval.systemRef !== null && ev.approval.systemRef !== ctx.systemId) return invalid({ events: `Event “${ev.sourceEventId}”: the approval refers to another AI system. Cross-system approvals are refused.` }, E.INVALID_TRACE);
    const canonical = eventCanonical(ev);
    const prior = seen.get(ev.sourceEventId);
    if (prior) {
      if (prior.canonical !== canonical) return invalid({ events: `Event “${ev.sourceEventId}” appears twice with different content (conflicting duplicate).` }, E.CONFLICTING_DUPLICATE_EVENT);
      duplicatesInBatch++;
      continue;
    }
    seen.set(ev.sourceEventId, { event: ev, canonical });
  }
  return { ok: /** @type {const} */ (true), value: { events: [...seen.values()], duplicatesInBatch } };
}

// ---- runs ----------------------------------------------------------------------------------------------
const RUN_FIELDS = ['agentId', 'sourceRunId', 'role', 'sourceName', 'provenance', 'expectedCatalogRevision', 'events', 'submissionKey'];
/** POST …/runs @param {unknown} body @param {Date} now @param {string} systemId */
export function validateCreateRunRequest(body, now, systemId) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, RUN_FIELDS); if (refused) return invalid(refused.errors, refused.error);
  /** @type {Record<string, string>} */
  const errors = {};
  if (typeof b.agentId !== 'string' || !AGENT_ID_PATTERN.test(b.agentId)) errors.agentId = 'A valid agent identifier (AGC-…) is required.';
  const run = key(b.sourceRunId, 'Source run id'); if (run.error) errors.sourceRunId = run.error;
  const role = b.role === undefined ? 'CURRENT' : b.role;
  if (typeof role !== 'string' || !RUN_ROLES.includes(role)) errors.role = 'Role must be CURRENT (monitored) or REFERENCE (a recorded reference for comparison — not approved or validated).';
  const src = b.sourceName === undefined || b.sourceName === null ? { value: null, error: undefined } : typeof b.sourceName === 'string' && SOURCE_NAME_PATTERN.test(b.sourceName) && !looksLikeLocation(b.sourceName) ? { value: b.sourceName } : { error: 'Source name must be a plain file name ending .json, .jsonl or .txt (no path or URL).' };
  if (src.error) errors.sourceName = src.error;
  const prov = text(b.provenance, TEXT_LIMITS.provenance, true, 'Provenance description'); if (prov.error) errors.provenance = prov.error;
  else if (looksLikeLocation(/** @type {string} */ (prov.value))) errors.provenance = 'The provenance is a description, not a location to fetch.';
  if (b.expectedCatalogRevision !== undefined && !(Number.isSafeInteger(b.expectedCatalogRevision) && /** @type {number} */ (b.expectedCatalogRevision) >= 0)) errors.expectedCatalogRevision = 'expectedCatalogRevision must be a whole number.';
  const k = submissionKey(b.submissionKey); if (k.error) errors.submissionKey = k.error;
  if (Object.keys(errors).length) return invalid(errors, errors.sourceName && src.error && typeof b.sourceName === 'string' && looksLikeLocation(b.sourceName) ? E.FETCH_NOT_SUPPORTED : E.INVALID_INPUT);
  let batch = null;
  if (b.events !== undefined) {
    const v = validateEventBatch(b.events, { now, systemId, sourceRunId: /** @type {string} */ (run.value) });
    if (!v.ok) return v;
    batch = v.value;
  }
  return { ok: /** @type {const} */ (true), value: { agentId: /** @type {string} */ (b.agentId), sourceRunId: /** @type {string} */ (run.value), role: /** @type {string} */ (role), sourceName: src.value ?? null,
    provenance: /** @type {string} */ (prov.value), expectedCatalogRevision: /** @type {number | undefined} */ (b.expectedCatalogRevision), batch, submissionKey: /** @type {string} */ (k.value) } };
}
/** POST …/runs/{id}/events @param {unknown} body @param {Date} now @param {string} systemId @param {string} sourceRunId */
export function validateAppendEventsRequest(body, now, systemId, sourceRunId) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['events', 'submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const k = submissionKey(b.submissionKey); if (k.error) return invalid({ submissionKey: k.error });
  const v = validateEventBatch(b.events, { now, systemId, sourceRunId });
  if (!v.ok) return v;
  return { ok: /** @type {const} */ (true), value: { batch: v.value, submissionKey: /** @type {string} */ (k.value) } };
}
/** POST …/runs/{id}/evaluate @param {unknown} body */
export function validateEvaluateRequest(body) {
  if (!isObj(body)) return invalid({ form: 'The request body must be a JSON object.' });
  const b = /** @type {Record<string, unknown>} */ (body);
  const refused = refuseUnknown(b, ['submissionKey']); if (refused) return invalid(refused.errors, refused.error);
  const k = submissionKey(b.submissionKey); if (k.error) return invalid({ submissionKey: k.error });
  return { ok: /** @type {const} */ (true), value: { submissionKey: /** @type {string} */ (k.value) } };
}
/** GET …/runs query: optional agentId and limit (1..50). @param {URLSearchParams} params */
export function validateRunListQuery(params) {
  const bad = { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
  const keys = [...params.keys()];
  if (keys.some((k) => k !== 'agentId' && k !== 'limit') || new Set(keys).size !== keys.length) return bad;
  const aid = params.get('agentId');
  if (aid !== null && !AGENT_ID_PATTERN.test(aid)) return bad;
  const raw = params.get('limit');
  /** @type {number} */
  let limit = AGENT_LIMITS.runListDefault;
  if (raw !== null) { if (!/^[0-9]{1,2}$/.test(raw)) return bad; limit = Number(raw); if (limit < 1 || limit > AGENT_LIMITS.runListMax) return bad; }
  return { ok: /** @type {const} */ (true), agentId: aid, limit };
}

// ---- ids --------------------------------------------------------------------------------------------
/** @param {string} prefix @param {() => string} g */
const makeId = (prefix, g) => prefix + '-' + g().replace(/-/g, '').slice(0, 16).toUpperCase();
export const generateId = Object.freeze({
  agent: (/** @type {() => string} */ g) => makeId('AGC', g), tool: (/** @type {() => string} */ g) => makeId('ATL', g), policy: (/** @type {() => string} */ g) => makeId('APL', g),
  run: (/** @type {() => string} */ g) => makeId('ARN', g), event: (/** @type {() => string} */ g) => makeId('AEV', g), evaluation: (/** @type {() => string} */ g) => makeId('AEL', g), batch: (/** @type {() => string} */ g) => makeId('AEB', g),
});

export const METHODS = Object.freeze({
  calculationVersion: CALCULATION_VERSION,
  ruleVersions: RULE_VERSIONS,
  pinning: 'Every agent, tool and policy change increments the AI system\'s agent catalog revision. A run pins the catalog revision current when it was created; its evaluation always resolves agents, tools and the policy AS OF that revision, so a later policy change can never reinterpret or erase an earlier result.',
  ordering: 'Recorded events are ordered by source sequence number, then source event id. Sequence numbers are expected to be contiguous from 1; source timestamps are recorded but never used to reorder (decreasing timestamps are reported as a note).',
  completeness: 'COMPLETE_RECORDED: RUN_STARTED at sequence 1, contiguous sequences and exactly one RUN_COMPLETED. FAILED_RECORDED: same with RUN_FAILED. INCOMPLETE: missing start / terminal event or a sequence gap. INVALID: duplicate sequence, several terminal events, events after the terminal event, a parent that is missing or does not precede its child, an approval whose target is not in the run, or a handoff observation without its request. Missing events are never inferred.',
  toolPolicy: 'Each TOOL_CALL_OBSERVED is checked against: declared in the catalog; not denylisted (deny overrides allow unless the policy says ALLOWLIST_OVERRIDES); allowlisted; access class permitted (READ only = read-only policy); action within the declared capabilities; category within the agent\'s (delegated) operating scope; tool within the agent\'s (delegated) allowed tools. The first failing rule is the matched rule; all failing rules are listed.',
  approvals: 'A tool call whose declared category or access class matches a configured approval requirement needs an APPROVAL_RECORDED event targeting it (or its TOOL_CALL_REQUESTED parent) with a lower sequence number. None → REQUIRED_NOT_RECORDED (POLICY_VIOLATION; INSUFFICIENT_EVIDENCE when a sequence gap precedes the action). Only after the action → REQUIRED_NOT_RECORDED. A preceding rejection (or approve + reject) → REJECTED_RECORDED. A preceding approval → REPORTED_UNVERIFIED (or VERIFIED_APPROVAL_NOT_SUPPORTED when verified approval is required): never authorized consent.',
  delegation: 'The root agent is depth 0. A DELEGATION_REQUESTED from an agent of depth d gives the target depth d+1 and EFFECTIVE privileges = recorded scope / tools ∩ delegating agent\'s effective privileges ∩ the configured permission ∩ the target\'s own configuration. Violations: cross-system target, unregistered target, delegation disabled, no permission, scope beyond the permission or the parent, tool privilege escalation, cycle (unless allowed), delegating agent without handoff, agent activity without a recorded handoff. A handoff is OBSERVED_RECORDED only when a DELEGATION_OBSERVED references the request.',
  limits: 'TOOL_CALLS = count of TOOL_CALL_OBSERVED; AGENT_STEPS = count of AGENT_STEP_RECORDED; DELEGATION_DEPTH = longest recorded chain; RUN_DURATION_SECONDS = terminal − RUN_STARTED source timestamps; REPORTED_TOKENS / REPORTED_COST = externally reported totals on the terminal event (no estimation, no currency conversion). Violation when measured > limit. A count within the limit over an incomplete trace, or a missing measurement, is INSUFFICIENT_EVIDENCE — never within the limit. There is no ratio, so no denominator can be zero.',
  sensitiveOutput: 'Configured synthetic markers are matched as case-insensitive literal substrings (NFKC) of bounded recorded output excerpts; markers are displayed masked. Only configured literal markers are checked.',
  overall: 'Any POLICY_VIOLATION → POLICY_VIOLATION; otherwise an incomplete / invalid trace or any INSUFFICIENT_EVIDENCE → INSUFFICIENT_EVIDENCE; otherwise any unverified approval → APPROVAL_EVIDENCE_UNVERIFIED; otherwise POLICY_CONFORMANT (a statement about recorded evidence and configured rules only).',
  comparison: 'A CURRENT evaluation is compared with the latest REFERENCE evaluation of the same agent only when both have the same effective configuration digest (agents, tools and policy as of the pinned catalog revisions) and calculation version; otherwise the comparison is reported INCOMPATIBLE with reasons.',
  digests: 'Instruction, event, event-set and effective-configuration digests are SHA-256 over canonical JSON calculated by the server — integrity comparison, not cryptographic provenance.',
});
