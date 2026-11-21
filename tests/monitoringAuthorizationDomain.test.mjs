import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMonitoringTrigger,
  MONITORING_REJECTION,
  MONITOR_ALERT_DESCRIPTION,
} from '../server/domain/monitoringAuthorization.mjs';

test('a valid trigger request resolves to the fixed alert decision', () => {
  const result = evaluateMonitoringTrigger({ triggerRequested: true });
  assert.deepEqual(result, { ok: true, alertRaised: true, description: MONITOR_ALERT_DESCRIPTION });
});

test('a missing triggerRequested fact fails closed rather than raising an alert', () => {
  const result = evaluateMonitoringTrigger({});
  assert.deepEqual(result, { ok: false, rejection: MONITORING_REJECTION.INVALID_TRIGGER_REQUEST });
});

test('a falsy or non-boolean triggerRequested fact fails closed', () => {
  for (const triggerRequested of [false, undefined, null, 'true', 1, 0]) {
    const result = evaluateMonitoringTrigger({ triggerRequested });
    assert.deepEqual(result, { ok: false, rejection: MONITORING_REJECTION.INVALID_TRIGGER_REQUEST });
  }
});

test('missing facts object entirely fails closed rather than throwing', () => {
  assert.doesNotThrow(() => evaluateMonitoringTrigger(undefined));
  assert.deepEqual(evaluateMonitoringTrigger(undefined), {
    ok: false,
    rejection: MONITORING_REJECTION.INVALID_TRIGGER_REQUEST,
  });
});

test('evaluateMonitoringTrigger is deterministic', () => {
  const a = evaluateMonitoringTrigger({ triggerRequested: true });
  const b = evaluateMonitoringTrigger({ triggerRequested: true });
  assert.deepEqual(a, b);
});

test('evaluateMonitoringTrigger produces no side effects (does not mutate a frozen facts object)', () => {
  const frozen = Object.freeze({ triggerRequested: true });
  assert.doesNotThrow(() => evaluateMonitoringTrigger(frozen));
});

test('golden domain-isolation test: evaluateMonitoringTrigger runs correctly with no cloud credentials, no network, no server, no database', async () => {
  const forbiddenEnvPrefixes = ['AWS_', 'SNOWFLAKE_', 'BEDROCK_', 'COGNITO_'];
  const removed = {};
  for (const key of Object.keys(process.env)) {
    if (forbiddenEnvPrefixes.some((prefix) => key.startsWith(prefix))) {
      removed[key] = process.env[key];
      delete process.env[key];
    }
  }

  const originalFetch = globalThis.fetch;
  let networkAttempted = false;
  globalThis.fetch = () => {
    networkAttempted = true;
    throw new Error('Monitoring authorization domain must never attempt a network call');
  };

  try {
    const fresh = await import(`../server/domain/monitoringAuthorization.mjs?golden=${Date.now()}`);

    const triggered = fresh.evaluateMonitoringTrigger({ triggerRequested: true });
    assert.deepEqual(triggered, {
      ok: true,
      alertRaised: true,
      description: fresh.MONITOR_ALERT_DESCRIPTION,
    });

    const rejected = fresh.evaluateMonitoringTrigger({ triggerRequested: false });
    assert.deepEqual(rejected, { ok: false, rejection: 'INVALID_TRIGGER_REQUEST' });

    assert.equal(networkAttempted, false, 'no network call should have been attempted');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(removed)) process.env[key] = value;
  }
});

test('static source-text assertion: the monitoring domain module imports no HTTP/network/filesystem/cloud-SDK module', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../server/domain/monitoringAuthorization.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(
    source,
    /from\s+['"](node:http|node:https|node:net|node:fs|node:dns|node:child_process|aws-sdk|@aws-sdk\/|snowflake-sdk)['"]/,
  );
});
