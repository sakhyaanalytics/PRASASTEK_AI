import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  buildAssessmentEvent, isAssessmentEventRecord, validateHistoryQuery, ASSESSMENT_EVENT_TYPE, HISTORY_LIMIT_MAX,
} from '../server/contracts/assessmentHistoryContract.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteAssessmentHistoryStore, HistoryStoreError } from '../server/adapters/sqliteAssessmentHistoryStore.mjs';
import { resolveAssessmentHistoryPath, prepareHistoryLocation, HISTORY_FILE_NAME } from '../server/adapters/assessmentHistoryConfig.mjs';
import { createRiskEvaluationService } from '../server/application/riskEvaluationService.mjs';
import { getSystemRiskFacts } from '../server/adapters/localSystemFactsAdapter.mjs';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';

// QUICKWIN-07 — Persistent Local Governance History: contract, SQLite store, path config and the
// risk service's fail-closed persistence port. All storage is in isolated OS temp directories.

const FIXED = new Date('2026-11-28T12:00:00.000Z');
const event = (over = {}) => buildAssessmentEvent({ aiSystemId: 'AI-002', decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1', ...over }, { generateUuid: randomUUID, now: () => FIXED });

test('buildAssessmentEvent creates the structured contract with server-side id and timestamp, no actor', () => {
  const e = event();
  assert.match(e.eventId, /^gae_[0-9a-f-]{36}$/);
  assert.equal(e.eventType, ASSESSMENT_EVENT_TYPE);
  assert.equal(e.aiSystemId, 'AI-002');
  assert.equal(e.decision, 'REVIEW_REQUIRED');
  assert.equal(e.policyVersion, 'demo-v1');
  assert.equal(e.recordedAt, '2026-11-28T12:00:00.000Z');
  assert.equal(e.source, 'synthetic-demonstration');
  assert.equal(e.actorSubject, null);
  assert.equal(e.actorVerification, 'unverified');
  assert.equal('sequence' in e, false);
});

test('isAssessmentEventRecord rejects extra keys, fabricated actors, bad decisions and non-UTC times', () => {
  const ok = { ...event(), sequence: 1 };
  assert.equal(isAssessmentEventRecord(ok), true);
  assert.equal(isAssessmentEventRecord({ ...ok, prompt: 'raw text' }), false);
  assert.equal(isAssessmentEventRecord({ ...ok, actorSubject: 'alice@example.com' }), false);
  assert.equal(isAssessmentEventRecord({ ...ok, actorVerification: 'verified' }), false);
  assert.equal(isAssessmentEventRecord({ ...ok, decision: 'APPROVED' }), false);
  assert.equal(isAssessmentEventRecord({ ...ok, recordedAt: '2026-11-28 12:00' }), false);
  assert.equal(isAssessmentEventRecord({ ...ok, aiSystemId: '<script>' }), false);
  assert.equal(isAssessmentEventRecord({ ...ok, sequence: 0 }), false);
  assert.equal(isAssessmentEventRecord(null), false);
});

test('store: append assigns increasing sequence, unique ids, and survives reopen (restart) unchanged', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const a = createSqliteAssessmentHistoryStore({ filePath: file });
  const r1 = a.append(event());
  const r2 = a.append(event({ decision: 'BLOCKED', aiSystemId: 'AI-003' }));
  assert.equal(r1.sequence, 1);
  assert.equal(r2.sequence, 2);
  assert.notEqual(r1.eventId, r2.eventId);
  a.close();
  const b = createSqliteAssessmentHistoryStore({ filePath: file });
  const page = b.list({ limit: 10 });
  assert.deepEqual(page.records, [r2, r1]);
  assert.equal(b.status().recordCount, 2);
  const r3 = b.append(event());
  assert.equal(r3.sequence, 3, 'sequence continues after reopen');
  b.close();
});

test('store: newest-first pagination with before cursor, and system filter', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: file });
  const made = [];
  for (let i = 0; i < 5; i++) made.push(s.append(event({ aiSystemId: i % 2 ? 'AI-001' : 'AI-002', decision: i % 2 ? 'ELIGIBLE_FOR_APPROVAL' : 'REVIEW_REQUIRED' })));
  const p1 = s.list({ limit: 2 });
  assert.deepEqual(p1.records.map((r) => r.sequence), [5, 4]);
  assert.equal(p1.nextBefore, 4);
  assert.equal(p1.total, 5);
  const p2 = s.list({ limit: 2, before: p1.nextBefore });
  assert.deepEqual(p2.records.map((r) => r.sequence), [3, 2]);
  const p3 = s.list({ limit: 2, before: p2.nextBefore });
  assert.deepEqual(p3.records.map((r) => r.sequence), [1]);
  assert.equal(p3.nextBefore, null);
  const f = s.list({ systemId: 'AI-001', limit: 10 });
  assert.deepEqual(f.records.map((r) => r.sequence), [4, 2]);
  assert.ok(f.records.every((r) => r.aiSystemId === 'AI-001'));
  assert.equal(f.total, 2);
  s.close();
});

test('store: a returned record is a copy, so callers cannot rewrite stored history', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: file });
  const r = s.append(event());
  r.decision = 'ELIGIBLE_FOR_APPROVAL';
  s.list({ limit: 1 }).records[0].decision = 'BLOCKED';
  assert.equal(s.list({ limit: 1 }).records[0].decision, 'REVIEW_REQUIRED');
  s.close();
});

test('store: duplicate event id and invalid records are refused without writing', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: file });
  const e = event();
  s.append(e);
  assert.throws(() => s.append(e), (err) => err instanceof HistoryStoreError && err.code === 'INVALID_RECORD');
  assert.throws(() => s.append({ ...event(), actorSubject: 'spoofed' }), (err) => err.code === 'INVALID_RECORD');
  assert.equal(s.status().recordCount, 1);
  const raw = new DatabaseSync(file);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM assessment_events').get().n, 1);
  raw.close();
  s.close();
});

test('store: database initialization creates the table, unique event_id and parameterized-safe schema', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: file });
  assert.deepEqual(s.status(), { available: true, recordCount: 0, unreadableRecords: 0 });
  s.close();
  const raw = new DatabaseSync(file);
  const cols = raw.prepare('PRAGMA table_info(assessment_events)').all().map((c) => c.name);
  assert.deepEqual(cols, ['sequence', 'event_id', 'schema_version', 'event_type', 'ai_system_id', 'decision', 'policy_version', 'recorded_at', 'source', 'actor_subject', 'actor_verification']);
  assert.ok(raw.prepare('PRAGMA index_list(assessment_events)').all().some((i) => i.unique === 1), 'event_id has a UNIQUE index');
  raw.close();
});

test('store: SQL-looking values are stored as data, never executed', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: file });
  // The contract refuses injection-shaped ids before storage; list() filter values are bound parameters.
  assert.throws(() => s.append(event({ aiSystemId: "AI-002'; DROP TABLE assessment_events;--" })), (err) => err.code === 'INVALID_RECORD');
  s.append(event());
  assert.deepEqual(s.list({ systemId: "x' OR '1'='1", limit: 10 }).records, []);
  assert.equal(s.list({ limit: 10 }).records.length, 1);
  s.close();
});

test('store: rows edited outside the API that break the contract are skipped and counted, never shown', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: file });
  const good = s.append(event());
  const raw = new DatabaseSync(file);
  raw.prepare("INSERT INTO assessment_events (event_id, schema_version, event_type, ai_system_id, decision, policy_version, recorded_at, source, actor_subject, actor_verification) VALUES ('not-a-gae-id', 1, 'risk.assessment.completed', 'AI-002', 'BLOCKED', 'demo-v1', 'yesterday', 'synthetic-demonstration', NULL, 'unverified')").run();
  assert.throws(() => raw.prepare("INSERT INTO assessment_events (event_id, schema_version, event_type, ai_system_id, decision, policy_version, recorded_at, source, actor_subject, actor_verification) VALUES ('gae_y', 1, 'risk.assessment.completed', 'AI-002', 'APPROVED', 'demo-v1', 'x', 'synthetic-demonstration', NULL, 'unverified')").run(), /CHECK constraint/);
  assert.throws(() => raw.prepare("INSERT INTO assessment_events (event_id, schema_version, event_type, ai_system_id, decision, policy_version, recorded_at, source, actor_subject, actor_verification) VALUES ('gae_z', 1, 'risk.assessment.completed', 'AI-002', 'BLOCKED', 'demo-v1', 'x', 'synthetic-demonstration', 'alice', 'unverified')").run(), /CHECK constraint/);
  raw.close();
  assert.equal(s.status().unreadableRecords, 1);
  assert.deepEqual(s.list({ limit: 10 }).records, [good]);
  s.close();
});

test('store: write failure throws WRITE_FAILED and stores nothing (no false success); recovers afterwards', () => {
  const { GOVERNANCE_HISTORY_PATH: file } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: file });
  s.append(event());
  // Simulate a real storage-engine failure on insert (as a full disk or I/O error would surface).
  const raw = new DatabaseSync(file);
  raw.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON assessment_events BEGIN SELECT RAISE(ABORT, 'simulated I/O failure'); END;");
  const attempted = event();
  assert.throws(() => s.append(attempted), (err) => err instanceof HistoryStoreError && err.code === 'WRITE_FAILED');
  assert.equal(s.status().recordCount, 1);
  assert.ok(s.list({ limit: 10 }).records.every((r) => r.eventId !== attempted.eventId));
  raw.exec('DROP TRIGGER fail_insert');
  raw.close();
  s.append(event());
  assert.equal(s.status().recordCount, 2);
  s.close();
});

test('store: unusable location (path is a directory) reports unavailable; append and list throw', () => {
  const { dir } = tempHistoryEnv();
  const s = createSqliteAssessmentHistoryStore({ filePath: dir });
  assert.equal(s.status().available, false);
  assert.throws(() => s.append(event()), (err) => err.code === 'UNAVAILABLE');
  assert.throws(() => s.list({ limit: 1 }), (err) => err.code === 'UNAVAILABLE');
});

test('config: default is <root>/.local-data; traversal, other dirs, NUL and non-.sqlite are refused', () => {
  const root = path.resolve('/srv/app');
  const tmp = path.resolve(os.tmpdir());
  assert.deepEqual(resolveAssessmentHistoryPath({}, { root, tmpdir: tmp }), { ok: true, filePath: path.join(root, '.local-data', HISTORY_FILE_NAME), allowedRoot: path.join(root, '.local-data') });
  assert.equal(resolveAssessmentHistoryPath({ GOVERNANCE_HISTORY_PATH: '.local-data/demo.sqlite' }, { root, tmpdir: tmp }).ok, true);
  assert.equal(resolveAssessmentHistoryPath({ GOVERNANCE_HISTORY_PATH: path.join(tmp, 'x', 'h.sqlite') }, { root, tmpdir: tmp }).ok, true);
  for (const bad of ['.local-data/../server/index.sqlite', '../outside.sqlite', path.join(root, 'server', 'h.sqlite'), '.local-data/h.db', '.local-data/h\0.sqlite', '.local-data/.sqlite/../../package.sqlite']) {
    assert.equal(resolveAssessmentHistoryPath({ GOVERNANCE_HISTORY_PATH: bad }, { root, tmpdir: tmp }).ok, false, bad);
  }
  assert.equal(resolveAssessmentHistoryPath({ GOVERNANCE_HISTORY_PATH: '.local-data' }, { root, tmpdir: tmp }).ok, false);
});

test('config: prepareHistoryLocation creates the directory and returns a contained real path', () => {
  const { dir } = tempHistoryEnv();
  const loc = resolveAssessmentHistoryPath({ GOVERNANCE_HISTORY_PATH: path.join(dir, 'nested', 'h.sqlite') }, { root: path.resolve('/srv/app') });
  assert.equal(loc.ok, true);
  const real = prepareHistoryLocation(/** @type {any} */ (loc));
  assert.equal(path.basename(real), 'h.sqlite');
  assert.ok(fs.statSync(path.dirname(real)).isDirectory());
});

test('validateHistoryQuery: bounds, unknown/duplicate params, malformed and unknown system ids', () => {
  const exists = (id) => ['AI-001', 'AI-002'].includes(id);
  const q = (s) => validateHistoryQuery(new URLSearchParams(s), exists);
  assert.deepEqual(q(''), { ok: true, systemId: null, limit: 20, before: null });
  assert.deepEqual(q('systemId=AI-002&limit=5&before=9'), { ok: true, systemId: 'AI-002', limit: 5, before: 9 });
  assert.equal(q(`limit=${HISTORY_LIMIT_MAX}`).ok, true);
  for (const bad of ['limit=0', `limit=${HISTORY_LIMIT_MAX + 1}`, 'limit=abc', 'limit=-1', 'before=0', 'before=1.5', 'role=approver', 'systemId=AI-001&systemId=AI-002', 'systemId=%3Cscript%3E', 'systemId=../etc', 'systemId=']) {
    const r = q(bad);
    assert.equal(r.ok, false, bad);
    assert.equal(r.ok === false && r.error.status, 400, bad);
  }
  const unknown = q('systemId=AI-404');
  assert.equal(unknown.ok === false && unknown.error.status, 404);
});

test('risk service: persists before the ledger, links the ledger entry, and only adds assessmentEventId to the response', () => {
  const calls = [];
  const svc = createRiskEvaluationService({
    getSystemRiskFacts,
    recordAssessment: (input) => { calls.push(['persist', input]); return { eventId: 'gae_test' }; },
    recordAudit: (...args) => { calls.push(['audit', ...args]); },
  });
  const out = svc.evaluateSystemRisk('AI-002');
  assert.deepEqual(out, { ok: true, result: { systemId: 'AI-002', legalGate: 'CLEARED_FOR_DEMO', controlGate: 'OPEN_FINDINGS', authorizationGate: 'NOT_AUTHORIZED', decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1', assessmentEventId: 'gae_test' } });
  assert.deepEqual(calls, [
    ['persist', { aiSystemId: 'AI-002', decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1' }],
    ['audit', 'RISK', 'AI-002 evaluated: REVIEW_REQUIRED', 'REVIEW', { assessmentEventId: 'gae_test' }],
  ]);
});

test('risk service: a failed durable write fails closed — no success and no ledger entry', () => {
  let audited = 0;
  const svc = createRiskEvaluationService({ getSystemRiskFacts, recordAssessment: () => { throw new Error('disk full'); }, recordAudit: () => { audited++; } });
  assert.deepEqual(svc.evaluateSystemRisk('AI-001'), { ok: false, errorCode: 'HISTORY_WRITE_FAILED' });
  assert.equal(audited, 0);
});

test('risk service: unknown system never reaches persistence', () => {
  let persisted = 0;
  const svc = createRiskEvaluationService({ getSystemRiskFacts, recordAssessment: () => { persisted++; return { eventId: 'x' }; } });
  assert.deepEqual(svc.evaluateSystemRisk('AI-404'), { ok: false, errorCode: 'SYSTEM_NOT_FOUND' });
  assert.equal(persisted, 0);
});
