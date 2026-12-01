/**
 * QUICKWIN-07 — where the Persistent Local Governance History SQLite database lives.
 *
 * GOVERNANCE_HISTORY_PATH may point at a `.sqlite` file, but only inside an allowed root:
 *   - `<repo>/.local-data/` (default location, excluded from Git), or
 *   - the operating-system temporary directory (used by automated tests).
 * Anything else (other directories, traversal, NUL bytes, other extensions, symlinked parents
 * escaping the root) is refused, and the store then reports itself unavailable — assessments fail
 * closed instead of writing somewhere unexpected.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HISTORY_FILE_NAME = 'governance-assessment-history.sqlite';

/** @param {string} p */
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
/** @param {string} child @param {string} parent */
const within = (child, parent) => {
  const rel = path.relative(norm(parent), norm(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ root: string, tmpdir?: string }} where
 * @returns {{ ok: true, filePath: string, allowedRoot: string } | { ok: false, reason: string }}
 */
export function resolveAssessmentHistoryPath(env, { root, tmpdir = os.tmpdir() }) {
  return resolveLocalSqlitePath(env, { root, tmpdir, variable: 'GOVERNANCE_HISTORY_PATH', defaultFileName: HISTORY_FILE_NAME });
}

/**
 * Generic form of the rule above for any local SQLite file (QUICKWIN-10 reuses it for the AI
 * system registry): default `<repo>/.local-data/<defaultFileName>`, override only via `variable`
 * and only to a `.sqlite` file inside `.local-data` or the OS temporary directory.
 * @param {Record<string, string | undefined>} env
 * @param {{ root: string, tmpdir?: string, variable: string, defaultFileName: string }} options
 * @returns {{ ok: true, filePath: string, allowedRoot: string } | { ok: false, reason: string }}
 */
export function resolveLocalSqlitePath(env, { root, tmpdir = os.tmpdir(), variable, defaultFileName }) {
  const localRoot = path.join(root, '.local-data');
  const raw = (env[variable] ?? '').trim();
  if (raw === '') return { ok: true, filePath: path.join(localRoot, defaultFileName), allowedRoot: localRoot };
  if (raw.includes('\0') || !raw.toLowerCase().endsWith('.sqlite')) return { ok: false, reason: `${variable} must name a .sqlite file.` };
  const filePath = path.resolve(root, raw);
  const allowedRoot = [localRoot, path.resolve(tmpdir)].find((r) => within(filePath, r));
  if (!allowedRoot) return { ok: false, reason: `${variable} must be inside <repo>/.local-data or the OS temporary directory.` };
  return { ok: true, filePath, allowedRoot };
}

/**
 * Create the parent directory if needed and confirm, after resolving symlinks, that it is still
 * inside the allowed root. Throws on any violation.
 * @param {{ filePath: string, allowedRoot: string }} location
 */
export function prepareHistoryLocation({ filePath, allowedRoot }) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const realDir = fs.realpathSync(dir);
  const realRoot = fs.realpathSync(allowedRoot);
  if (norm(realDir) !== norm(realRoot) && !within(realDir, realRoot)) throw new Error('History directory resolves outside the allowed root.');
  return path.join(realDir, path.basename(filePath));
}
