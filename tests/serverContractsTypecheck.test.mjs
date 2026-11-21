/**
 * Proves the new server-side contract typecheck (P01-T04-S6-D / RN04) is a
 * real, executable gate, not an unused standalone TypeScript file: this
 * spawns the actual `tsc --project tsconfig.server.json --noEmit` command
 * and asserts it exits cleanly. If a future edit makes a contract module or
 * an application service's JSDoc-declared response diverge from the
 * canonical DTOs in `server/contracts/apiContracts.d.ts`, this test fails.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tscCli = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

test('server contract/application DTOs typecheck cleanly against tsconfig.server.json', () => {
  const result = spawnSync(process.execPath, [tscCli, '--project', 'tsconfig.server.json', '--noEmit'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `tsc --project tsconfig.server.json --noEmit failed:\n${result.stdout}${result.stderr}`);
});
