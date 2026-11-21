import test from 'node:test';
import assert from 'node:assert/strict';
import { getPermittedSources, generateSyntheticAnswer } from '../server/adapters/localRagKnowledgeAdapter.mjs';

test('getPermittedSources returns the existing permitted citation identifiers', () => {
  assert.deepEqual(getPermittedSources(), [
    { label: 'Support Policy v1.3', id: 'SRC-001' },
    { label: 'Data Access Standard', id: 'SRC-004' },
  ]);
});

test('getPermittedSources returns a fresh array each call (no shared mutable state leak)', () => {
  const first = getPermittedSources();
  first[0].label = 'tampered';
  const second = getPermittedSources();
  assert.equal(second[0].label, 'Support Policy v1.3');
});

test('generateSyntheticAnswer: auditor persona gets the existing auditor-specific synthetic answer', () => {
  assert.equal(
    generateSyntheticAnswer({ role: 'auditor' }),
    'The approved system can answer questions using verified, permitted policy documents. This result is a synthetic demo.'
  );
});

test('generateSyntheticAnswer: any non-auditor role (including unsupported or missing) gets the default synthetic answer', () => {
  const expected = 'The customer support AI uses an approved knowledge set with owner-reviewed documents and traceable citations. This is a synthetic answer.';
  assert.equal(generateSyntheticAnswer({ role: 'grc' }), expected);
  assert.equal(generateSyntheticAnswer({ role: 'unsupported-role' }), expected);
  assert.equal(generateSyntheticAnswer({ role: '' }), expected);
  assert.equal(generateSyntheticAnswer({ role: undefined }), expected);
});
