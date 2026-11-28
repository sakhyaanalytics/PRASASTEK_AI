import { execFile } from 'node:child_process';

/**
 * QUICKWIN-06 — GitHub CLI process executor, reused from EXT-01
 * (experiments/ext01-github-readonly/adapter/ghExecutor.mjs @ 47cdbf5) with no behavioral change
 * other than a tighter output bound.
 *
 * Never assembles a shell string: execFile runs a fixed command with an argv array, so no argument
 * is interpreted by a shell. Bounded by a timeout and a maximum output size. stdout/stderr are
 * returned to the adapter for parsing/classification only and are never logged or sent to clients.
 * Only constructed when live mode has been explicitly authorized (see githubEvidenceConfig.mjs).
 */
export const DEFAULT_TIMEOUT_MS = 8000;
export const MAX_OUTPUT_BYTES = 512 * 1024;

/** @param {{timeoutMs?: number, command?: string}} [options] */
export function createGithubCliExecutor({ timeoutMs = DEFAULT_TIMEOUT_MS, command = 'gh' } = {}) {
  /** @param {readonly string[]} args */
  return function executeGhCommand(args) {
    return new Promise((resolve, reject) => {
      execFile(command, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: MAX_OUTPUT_BYTES }, (error, stdout, stderr) => {
        if (!error) { resolve({ stdout, stderr, exitCode: 0 }); return; }
        /** @type {Error & {stderr?: string, stdout?: string, timedOut?: boolean, exitCode?: number, spawnError?: string}} */
        const classified = new Error('gh command failed');
        classified.stderr = stderr ?? '';
        classified.stdout = stdout ?? '';
        classified.timedOut = /** @type {any} */ (error).killed === true;
        const code = /** @type {any} */ (error).code;
        if (typeof code === 'number') classified.exitCode = code;
        else if (typeof code === 'string') classified.spawnError = code;
        reject(classified);
      });
    });
  };
}
