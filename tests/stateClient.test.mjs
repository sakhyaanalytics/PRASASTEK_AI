import test from 'node:test';
import assert from 'node:assert/strict';
import { isStateResponse, classifyStateOutcome, classifyAuditSourceLabel } from '../src/stateClient.mjs';

const validState = {
  systems: [
    { id: 'AI-001', name: 'Customer Support RAG', purpose: 'Support answers', owner: 'Maya Chen', type: 'RAG Application', model: 'Claude via Bedrock', risk: 'Medium', status: 'Approved', evidence: 100 },
  ],
  evidence: [
    { id: 'EV-102', name: 'Model Card', system: 'AI-001', control: 'AI-DOC-01', status: 'Verified', type: 'PDF' },
  ],
  audit: [
    { id: 'EVT-4001', type: 'AUTHZ', description: 'Access denied', outcome: 'DENIED', at: new Date().toISOString() },
  ],
  approvalStatus: 'PENDING',
  alertRaised: false,
  pending: null,
};

test('isStateResponse accepts a well-formed /state payload', () => {
  assert.equal(isStateResponse(validState), true);
});

test('isStateResponse accepts a well-formed payload with a pending action', () => {
  assert.equal(isStateResponse({ ...validState, pending: { decisionId: 'DEC-1', amount: 220 } }), true);
});

test('isStateResponse rejects null and non-object values', () => {
  assert.equal(isStateResponse(null), false);
  assert.equal(isStateResponse(undefined), false);
  assert.equal(isStateResponse('state'), false);
  assert.equal(isStateResponse(42), false);
});

test('isStateResponse rejects a payload missing required fields', () => {
  const { approvalStatus, ...missing } = validState;
  assert.equal(isStateResponse(missing), false);
});

test('isStateResponse rejects non-array systems/evidence/audit', () => {
  assert.equal(isStateResponse({ ...validState, systems: {} }), false);
  assert.equal(isStateResponse({ ...validState, evidence: null }), false);
  assert.equal(isStateResponse({ ...validState, audit: 'none' }), false);
});

test('isStateResponse rejects a system record with a wrongly typed field', () => {
  const badSystems = [{ ...validState.systems[0], evidence: '100' }];
  assert.equal(isStateResponse({ ...validState, systems: badSystems }), false);
});

test('isStateResponse rejects alertRaised and pending of the wrong type', () => {
  assert.equal(isStateResponse({ ...validState, alertRaised: 'false' }), false);
  assert.equal(isStateResponse({ ...validState, pending: { decisionId: 'DEC-1' } }), false);
  assert.equal(isStateResponse({ ...validState, pending: 'none' }), false);
});

test('classifyStateOutcome marks a valid success response as API-sourced with an info notice', () => {
  const result = classifyStateOutcome({ ok: true, kind: 'success', status: 200, data: validState });
  assert.equal(result.source, 'api');
  assert.deepEqual(result.state, validState);
  assert.equal(result.notice.severity, 'info');
});

test('classifyStateOutcome falls back to local inventory on a network failure', () => {
  const result = classifyStateOutcome({ ok: false, kind: 'network', error: 'fetch failed' });
  assert.equal(result.source, 'local');
  assert.equal(result.state, null);
  assert.equal(result.notice.severity, 'warning');
});

test('classifyStateOutcome falls back to local inventory on an HTTP rejection', () => {
  const result = classifyStateOutcome({ ok: false, kind: 'http', status: 500, data: { error: 'rejected' } });
  assert.equal(result.source, 'local');
  assert.equal(result.state, null);
  assert.equal(result.notice.severity, 'warning');
});

test('classifyStateOutcome falls back to local inventory on malformed JSON', () => {
  const result = classifyStateOutcome({ ok: false, kind: 'parse', status: 200, error: 'Unexpected token in JSON' });
  assert.equal(result.source, 'local');
  assert.equal(result.state, null);
  assert.equal(result.notice.severity, 'warning');
});

test('classifyStateOutcome never treats structurally invalid 200 data as API-sourced', () => {
  const result = classifyStateOutcome({ ok: true, kind: 'success', status: 200, data: { systems: [], unexpected: true } });
  assert.equal(result.source, 'local');
  assert.equal(result.state, null);
  assert.equal(result.notice.severity, 'warning');
  assert.match(result.notice.message, /unexpected data shape/i);
});

test('classifyAuditSourceLabel labels a backend-sourced record distinctly from a local one', () => {
  assert.equal(classifyAuditSourceLabel('api'), 'Backend-supplied synthetic record');
  assert.equal(classifyAuditSourceLabel('local'), 'Browser-created local record');
});

test('classifyAuditSourceLabel labels a seeded demonstration record distinctly from backend/local records', () => {
  assert.equal(classifyAuditSourceLabel('seed'), 'Seeded demonstration record');
});

test('classifyAuditSourceLabel never classifies a missing or unrecognized source as a known seeded record', () => {
  assert.equal(classifyAuditSourceLabel(undefined), 'Unspecified or unverified record source');
  assert.equal(classifyAuditSourceLabel('unexpected-value'), 'Unspecified or unverified record source');
  assert.notEqual(classifyAuditSourceLabel(undefined), classifyAuditSourceLabel('seed'));
});
