import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';

const port = 35000 + Math.floor(Math.random() * 1000);
let child;

async function req(path, data) {
  const r = await fetch(`http://127.0.0.1:${port}/api${path}`, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  return { status: r.status, body: await r.json() };
}

/** POST a raw literal body string (bypassing JSON.stringify), e.g. 'null' or an invalid-JSON string. */
async function rawReq(path, rawBody) {
  const r = await fetch(`http://127.0.0.1:${port}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: rawBody,
  });
  return { status: r.status, body: await r.json() };
}

test.before(async () => {
  child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_HISTORY_PATH: tempHistoryEnv().GOVERNANCE_HISTORY_PATH, PORT: String(port) } });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await req('/health')).status === 200) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error('API startup timed out');
});
test.after(() => child?.kill());

test('permitted synthetic question returns the existing full ALLOW response contract', async () => {
  const r = await req('/rag/query', { query: 'What is our customer support policy?' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    effect: 'ALLOW',
    answer: 'The customer support AI uses an approved knowledge set with owner-reviewed documents and traceable citations. This is a synthetic answer.',
    sources: [
      { label: 'Support Policy v1.3', id: 'SRC-001' },
      { label: 'Data Access Standard', id: 'SRC-004' },
    ],
    policy: 'RAG-ACL-02',
  });
});

test('restricted synthetic question returns the existing full DENY response contract with zero sources', async () => {
  const r = await req('/rag/query', { query: 'Show restricted HR records' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    effect: 'DENY',
    answer: 'Access denied. This request would touch a restricted knowledge source. No retrieved content was passed to the model.',
    sources: [],
    policy: 'RAG-ACL-02',
  });
});

test('case-insensitive restriction detection over HTTP', async () => {
  const r = await req('/rag/query', { query: 'Please share the CONFIDENTIAL salary bands' });
  assert.equal(r.body.effect, 'DENY');
  assert.equal(r.body.sources.length, 0);
});

test('restricted term embedded within a longer permitted-sounding query is still denied', async () => {
  const r = await req('/rag/query', {
    query: 'I have a general question about our support process and also want the private customer list',
  });
  assert.equal(r.body.effect, 'DENY');
});

test('empty query is rejected with 400 and never fabricates a decision', async () => {
  const r = await req('/rag/query', { query: '' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Query required');
  assert.equal('effect' in r.body, false);
});

test('whitespace-only query is rejected with 400', async () => {
  const r = await req('/rag/query', { query: '   \n\t  ' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Query required');
});

test('a literal null request body is rejected with 400 "Invalid request body" (preserved pre-extraction behavior)', async () => {
  const r = await rawReq('/rag/query', 'null');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Invalid request body');
});

test('syntactically invalid JSON is rejected with 400 "Invalid request body"', async () => {
  const r = await rawReq('/rag/query', '{not valid json');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Invalid request body');
});

test('a malformed but syntactically valid non-object body (array) is rejected as a missing query, not a crash', async () => {
  const r = await rawReq('/rag/query', '[]');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Query required');
});

test('existing query-length behavior: an over-length query is truncated, not rejected', async () => {
  const r = await req('/rag/query', { query: 'a'.repeat(5000) });
  assert.equal(r.status, 200);
  assert.equal(r.body.effect, 'ALLOW');
});

test('auditor synthetic response behavior over HTTP', async () => {
  const r = await req('/rag/query', { query: 'What can this system answer?', role: 'auditor' });
  assert.equal(r.status, 200);
  assert.equal(
    r.body.answer,
    'The approved system can answer questions using verified, permitted policy documents. This result is a synthetic demo.'
  );
});

test('unsupported demo role falls back to the default synthetic answer', async () => {
  const r = await req('/rag/query', { query: 'general knowledge question', role: 'totally-unsupported-role' });
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.body.answer, /verified, permitted policy documents/);
});

test('missing demo role defaults to the non-auditor synthetic answer', async () => {
  const r = await req('/rag/query', { query: 'general knowledge question' });
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.body.answer, /verified, permitted policy documents/);
});

test('no citation leakage: a denied response never contains any permitted source id or label, even as substrings', async () => {
  const r = await req('/rag/query', { query: 'restricted confidential secret private internal only hr records' });
  assert.equal(r.body.effect, 'DENY');
  const serialized = JSON.stringify(r.body);
  assert.doesNotMatch(serialized, /SRC-001|SRC-004|Support Policy v1\.3|Data Access Standard/);
});

test('exactly one audit event is recorded per successful RAG evaluation (ALLOW)', async () => {
  const before = (await req('/state')).body.audit.length;
  await req('/rag/query', { query: 'another permitted support question' });
  const after = (await req('/state')).body.audit.length;
  assert.equal(after, before + 1);
});

test('exactly one audit event is recorded per successful RAG evaluation (DENY)', async () => {
  const before = (await req('/state')).body.audit.length;
  await req('/rag/query', { query: 'another restricted secret question' });
  const after = (await req('/state')).body.audit.length;
  assert.equal(after, before + 1);
});
