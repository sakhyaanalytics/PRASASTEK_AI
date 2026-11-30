import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';

// QUICKWIN-06 — HTTP behaviour of /api/technical-evidence/github against the real server process.
// Live mode is only ever started to inspect configuration and exposure control: these tests never
// request live metadata, so no `gh` process runs and no GitHub request is made.

const CLEAN = { GITHUB_EVIDENCE_MODE: '', GITHUB_EVIDENCE_REPO: '', GITHUB_EVIDENCE_LIVE_AUTHORIZED: '', GITHUB_EVIDENCE_FIXTURE_SCENARIO: '' };
const servers = [];
async function start(env) {
  const port = 34000 + Math.floor(Math.random() * 1500);
  const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, ...CLEAN, GOVERNANCE_HISTORY_PATH: tempHistoryEnv().GOVERNANCE_HISTORY_PATH, ...env, PORT: String(port) } });
  servers.push(child);
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/health')).ok) return base; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 60)); }
  throw new Error('API startup timed out');
}
const get = async (url, init) => { const r = await fetch(url, init); return { status: r.status, body: await r.json(), raw: r }; };
test.after(() => servers.forEach((c) => c.kill()));

test('fixture mode by default: associated system returns labeled synthetic metadata', async () => {
  const base = await start({});
  const r = await get(base + '/technical-evidence/github?systemId=AI-002');
  assert.equal(r.status, 200);
  assert.equal(r.body.source.kind, 'synthetic-fixture');
  assert.equal(r.body.connector.mode, 'fixture');
  assert.equal(r.body.latestCommit.shortSha.length, 7);
  assert.equal(r.raw.headers.get('cache-control'), 'no-store');
  const s = await get(base + '/technical-evidence/github/status');
  assert.equal(s.body.status, 'CONNECTED');
  assert.equal(s.body.mode, 'fixture');
});

test('validation: unknown system 404, malformed id 400, write methods not routed', async () => {
  const base = await start({});
  assert.equal((await get(base + '/technical-evidence/github?systemId=AI-404')).status, 404);
  assert.equal((await get(base + '/technical-evidence/github?systemId=<x>')).status, 400);
  assert.equal((await get(base + '/technical-evidence/github')).status, 400);
  assert.equal((await get(base + '/technical-evidence/github?systemId=AI-002', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 404);
  assert.equal((await get(base + '/technical-evidence/github?systemId=AI-002', { method: 'DELETE' })).status, 404);
});

test('unapproved browser origin is refused', async () => {
  const base = await start({});
  assert.equal((await fetch(base + '/technical-evidence/github?systemId=AI-002', { headers: { Origin: 'https://unapproved.example' } })).status, 403);
});

test('live requested without explicit authorization: not configured, no data, no token echoed', async () => {
  const base = await start({ GITHUB_EVIDENCE_MODE: 'live', GITHUB_EVIDENCE_REPO: 'sakhyaanalytics/PRASASTEK_AI', GH_TOKEN: 'ghp_' + 'C'.repeat(36) });
  const r = await get(base + '/technical-evidence/github?systemId=AI-002');
  assert.equal(r.body.connector.mode, 'disabled');
  assert.equal(r.body.connector.status, 'NOT_CONFIGURED');
  assert.equal(r.body.latestCommit, null);
  assert.equal(JSON.stringify(r.body).includes('ghp_'), false);
});

test('provider-unavailable fixture scenario: failure state without fabricated metadata', async () => {
  const base = await start({ GITHUB_EVIDENCE_FIXTURE_SCENARIO: 'provider-unavailable' });
  const r = await get(base + '/technical-evidence/github?systemId=AI-002');
  assert.equal(r.status, 200);
  assert.equal(r.body.connector.status, 'CONNECTION_ERROR');
  assert.ok(r.body.connector.lastFailedFetchAt);
  assert.equal(r.body.repository, null);
});

test('fixture scenarios over HTTP: default-branch commit association is explicit', async () => {
  const match = await get((await start({})) + '/technical-evidence/github?systemId=AI-002');
  assert.equal(match.body.repository.defaultBranch, 'master');
  assert.equal(match.body.latestCommit.branch, 'master');
  assert.equal(match.body.commitAssociation.state, 'MATCH');
  const diff = await get((await start({ GITHUB_EVIDENCE_FIXTURE_SCENARIO: 'different-commit' })) + '/technical-evidence/github?systemId=AI-002');
  assert.equal(diff.body.commitAssociation.state, 'DIFFERENT_COMMIT');
  assert.notEqual(diff.body.latestWorkflowRun.headSha, diff.body.latestCommit.sha);
  const none = await get((await start({ GITHUB_EVIDENCE_FIXTURE_SCENARIO: 'no-workflow-runs' })) + '/technical-evidence/github?systemId=AI-002');
  assert.equal(none.body.commitAssociation.state, 'NO_RUN');
});

test('authorized live mode is restricted to loopback clients', async (t) => {
  const base = await start({ GITHUB_EVIDENCE_MODE: 'live', GITHUB_EVIDENCE_REPO: 'sakhyaanalytics/PRASASTEK_AI', GITHUB_EVIDENCE_LIVE_AUTHORIZED: 'true' });
  // Status only (no provider call): loopback client is served.
  const s = await get(base + '/technical-evidence/github/status');
  assert.equal(s.status, 200);
  assert.equal(s.body.mode, 'live');
  assert.equal(s.body.status, 'NOT_FETCHED');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan) { t.skip('no non-loopback IPv4 interface on this host'); return; }
  const remote = base.replace('127.0.0.1', lan.address);
  const denied = await get(remote + '/technical-evidence/github?systemId=AI-002');
  assert.equal(denied.status, 403);
  assert.match(denied.body.error, /restricted to local loopback/);
  assert.equal((await get(remote + '/technical-evidence/github/status')).status, 403);
});
