import test from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest } from '../src/apiClient.mjs';

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function call(path, payload, fetchImpl) {
  return apiRequest(path, payload, { fetch: fetchImpl, apiBaseUrl: '' });
}

test('HTTP 200 with valid JSON returns kind: success', async () => {
  const result = await call('/state', undefined, async () => jsonResponse(200, { systems: [] }));
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'success');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { systems: [] });
});

for (const status of [401, 403, 409, 500]) {
  test(`HTTP ${status} preserves status and returns kind: http`, async () => {
    const result = await call(
      '/risk/evaluate',
      { systemId: 'AI-001' },
      async () => jsonResponse(status, { error: 'rejected' }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.kind, 'http');
    assert.equal(result.status, status);
    assert.deepEqual(result.data, { error: 'rejected' });
  });
}

test('network failure returns kind: network', async () => {
  const result = await call('/state', undefined, async () => {
    throw new TypeError('fetch failed');
  });
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'network');
  assert.equal(result.error, 'fetch failed');
});

test('invalid JSON on HTTP 200 returns kind: parse', async () => {
  const result = await call('/state', undefined, async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError('Unexpected token in JSON');
    },
  }));
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'parse');
  assert.equal(result.status, 200);
  assert.equal(result.error, 'Unexpected token in JSON');
});

test('GET requests preserve URL, method and headers', async () => {
  let capturedUrl;
  let capturedOptions;
  await call('/state', undefined, async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return jsonResponse(200, { ok: true });
  });
  assert.equal(capturedUrl, '/api/state');
  assert.equal(capturedOptions.method, 'GET');
  assert.deepEqual(capturedOptions.headers, { 'Content-Type': 'application/json' });
  assert.equal(capturedOptions.body, undefined);
});

test('POST requests preserve URL, method, JSON body and headers', async () => {
  let capturedUrl;
  let capturedOptions;
  const payload = { systemId: 'AI-002' };
  await call('/risk/evaluate', payload, async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return jsonResponse(200, { decision: 'REVIEW_REQUIRED' });
  });
  assert.equal(capturedUrl, '/api/risk/evaluate');
  assert.equal(capturedOptions.method, 'POST');
  assert.deepEqual(capturedOptions.headers, { 'Content-Type': 'application/json' });
  assert.equal(capturedOptions.body, JSON.stringify(payload));
});

test('no unsuccessful response produces a successful governance decision', async () => {
  const unsuccessfulStatuses = [401, 403, 409, 500];
  for (const status of unsuccessfulStatuses) {
    const result = await call(
      '/risk/evaluate',
      { systemId: 'AI-003' },
      async () => jsonResponse(status, { decision: 'BLOCKED' }),
    );
    assert.equal(result.ok, false, `status ${status} must not be treated as ok`);
    assert.notEqual(result.kind, 'success', `status ${status} must not report kind: success`);
  }

  const result = await call('/risk/evaluate', { systemId: 'AI-003' }, async () => {
    throw new Error('network unreachable');
  });
  assert.equal(result.ok, false);
  assert.notEqual(result.kind, 'success');
});
