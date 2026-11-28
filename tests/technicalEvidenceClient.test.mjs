import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTechnicalEvidenceOutcome, classifyConnectorStatusOutcome, isTechnicalEvidenceResponse, connectorStatusText,
} from '../src/technicalEvidenceClient.mjs';
import { createTechnicalEvidenceService } from '../server/application/technicalEvidenceService.mjs';
import { createFixtureGithubAdapter } from '../server/adapters/fixtureGithubAdapter.mjs';
import { APPROVED_REPOSITORY, DEMO_REPOSITORY_ASSOCIATIONS, ASSOCIATION_BASIS } from '../server/adapters/githubEvidenceConfig.mjs';

// QUICKWIN-06 — the browser accepts technical evidence only in the exact server contract shape.

const svc = (scenario = 'complete', mode = 'fixture') => createTechnicalEvidenceService({
  config: { mode, repository: APPROVED_REPOSITORY, reason: 'not authorized' },
  adapter: mode === 'disabled' ? null : createFixtureGithubAdapter({ scenario }),
  systemExists: (id) => ['AI-001', 'AI-002'].includes(id),
  associations: DEMO_REPOSITORY_ASSOCIATIONS,
  associationBasis: ASSOCIATION_BASIS,
});
const success = (data) => ({ ok: true, kind: 'success', status: 200, data });

test('every real server response variant passes client validation', async () => {
  for (const [scenario, mode, id] of [['complete', 'fixture', 'AI-002'], ['different-commit', 'fixture', 'AI-002'], ['no-workflow-runs', 'fixture', 'AI-002'], ['provider-unavailable', 'fixture', 'AI-002'], ['complete', 'fixture', 'AI-001'], ['complete', 'disabled', 'AI-002']]) {
    const { result } = await svc(scenario, mode).getSystemTechnicalEvidence(id);
    assert.equal(isTechnicalEvidenceResponse(result), true, `${scenario}/${mode}/${id}`);
    assert.deepEqual(classifyTechnicalEvidenceOutcome(success(result)), { ok: true, result });
  }
  assert.equal(classifyConnectorStatusOutcome(success(svc().getConnectorStatus())).ok, true);
});

test('malformed responses are rejected, never partially used', async () => {
  const { result } = await svc().getSystemTechnicalEvidence('AI-002');
  const variants = [
    null, 'x', {}, { ...result, association: { state: 'maybe' } }, { ...result, source: { kind: 'live', label: 'x' } },
    { ...result, latestCommit: { sha: 1 } }, { ...result, latestWorkflowRun: { available: true } }, { ...result, connector: { ...result.connector, provider: 'GitLab' } },
    { ...result, connector: { ...result.connector, mode: 'magic' } },
    { ...result, commitAssociation: { state: 'VERIFIED', message: 'x' } }, { ...result, commitAssociation: { state: 'MATCH' } },
    (({ commitAssociation, ...rest }) => rest)(result), { ...result, latestWorkflowRun: { ...result.latestWorkflowRun, headSha: 7 } },
  ];
  for (const v of variants) {
    const c = classifyTechnicalEvidenceOutcome(success(v));
    assert.equal(c.ok, false);
    assert.match(c.message, /unexpected shape/);
  }
});

test('transport failures map to explicit messages', () => {
  assert.match(classifyTechnicalEvidenceOutcome({ ok: false, kind: 'network', error: 'x' }).message, /could not be reached/);
  assert.match(classifyTechnicalEvidenceOutcome({ ok: false, kind: 'http', status: 404, data: {} }).message, /not known/);
  assert.match(classifyTechnicalEvidenceOutcome({ ok: false, kind: 'http', status: 403, data: {} }).message, /refused/);
  assert.match(classifyTechnicalEvidenceOutcome({ ok: false, kind: 'http', status: 502, data: {} }).message, /HTTP 502/);
  assert.match(classifyTechnicalEvidenceOutcome({ ok: false, kind: 'parse', status: 200, error: 'x' }).message, /could not be read/);
  assert.equal(classifyConnectorStatusOutcome(success({ provider: 'GitHub' })).ok, false);
});

test('connector status text never reports an unknown status as success', () => {
  assert.equal(connectorStatusText('CONNECTED'), 'Connected');
  assert.equal(connectorStatusText('NOT_CONFIGURED'), 'Not configured');
  assert.equal(connectorStatusText('constructor'), 'Unknown');
  assert.equal(connectorStatusText('SOMETHING'), 'Unknown');
});
