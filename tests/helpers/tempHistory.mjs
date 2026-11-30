// QUICKWIN-07: isolated Persistent Local Governance History storage for tests that spawn the API.
// Each call creates a fresh OS temp directory; all are removed when the test process exits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dirs = [];
process.on('exit', () => { for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } } });

/** @returns {{ GOVERNANCE_HISTORY_PATH: string, dir: string }} */
export function tempHistoryEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prasastek-qw07-'));
  dirs.push(dir);
  return { GOVERNANCE_HISTORY_PATH: path.join(dir, 'history.sqlite'), dir };
}
