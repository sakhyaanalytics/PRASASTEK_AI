// QUICKWIN-10: isolated local SQLite storage (registry + history) for tests that spawn the API or
// open the registry store. Each call creates a fresh OS temp directory; all are removed when the
// test process exits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dirs = [];
process.on('exit', () => { for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } } });

/** @returns {{ AI_SYSTEM_REGISTRY_PATH: string, GOVERNANCE_HISTORY_PATH: string, dir: string }} */
export function tempRegistryEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prasastek-qw10-'));
  dirs.push(dir);
  return { AI_SYSTEM_REGISTRY_PATH: path.join(dir, 'registry.sqlite'), GOVERNANCE_HISTORY_PATH: path.join(dir, 'history.sqlite'), dir };
}
