/**
 * QUICKWIN-16 — bounded periodic governance evaluation while the local API process runs.
 *
 * - One timer at a time: the next run is scheduled only after the previous one has finished
 *   (setTimeout chain, never setInterval), so scheduled runs cannot overlap each other; an explicit
 *   "Evaluate Now" that is running at the same moment is refused by the service's own guard and the
 *   scheduled tick is recorded as skipped (not retried in a tight loop).
 * - Startup catch-up: one STARTUP evaluation shortly after the API starts (state persisted before a
 *   restart is re-evaluated; nothing was monitored while the API was stopped).
 * - Errors are recorded (service lastFailure / FAILED run) and the schedule continues at the normal
 *   interval — no retry storm. stop() clears the pending timer; timers are unref'd so they never keep
 *   the process alive.
 */

/**
 * @param {{
 *   evaluate: (trigger: 'SCHEDULED' | 'STARTUP') => { ok: boolean, error?: { code: string } },
 *   mode: 'PERIODIC' | 'ON_DEMAND_ONLY', intervalSeconds: number | null, reason: string | null, startupDelayMs: number,
 *   now: () => Date,
 *   setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (t: any) => void,
 * }} deps
 */
export function createMonitoringScheduler({ evaluate, mode, intervalSeconds, reason, startupDelayMs, now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  /** @type {any} */
  let timer = null;
  let started = false;
  let stopped = false;
  /** @type {string | null} */
  let nextRunAt = null;
  const stats = { scheduledRuns: 0, skippedOverlaps: 0, failedRuns: 0, lastTickAt: /** @type {string | null} */ (null), lastTickOutcome: /** @type {string | null} */ (null) };

  /** @param {number} ms @param {'SCHEDULED' | 'STARTUP'} trigger */
  const arm = (ms, trigger) => {
    if (stopped) return;
    nextRunAt = new Date(now().getTime() + ms).toISOString();
    timer = setTimer(() => tick(trigger), ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  };
  /** @param {'SCHEDULED' | 'STARTUP'} trigger */
  function tick(trigger) {
    timer = null;
    nextRunAt = null;
    if (stopped) return;
    stats.lastTickAt = now().toISOString();
    let r;
    try { r = evaluate(trigger); } catch { r = { ok: false, error: { code: 'UNEXPECTED' } }; }
    if (r.ok) { stats.scheduledRuns++; stats.lastTickOutcome = 'RAN'; }
    else if (r.error?.code === 'GOVERNANCE_MONITORING_EVALUATION_IN_PROGRESS') { stats.skippedOverlaps++; stats.lastTickOutcome = 'SKIPPED_IN_PROGRESS'; }
    else { stats.failedRuns++; stats.lastTickOutcome = 'FAILED'; }
    if (mode === 'PERIODIC' && intervalSeconds) arm(intervalSeconds * 1000, 'SCHEDULED');
  }

  return {
    start() {
      if (started || stopped || mode !== 'PERIODIC' || !intervalSeconds) return;
      started = true;
      arm(startupDelayMs, 'STARTUP');
    },
    stop() {
      stopped = true;
      if (timer !== null) { clearTimer(timer); timer = null; }
      nextRunAt = null;
    },
    status() {
      return { mode, intervalSeconds, startupDelayMs: mode === 'PERIODIC' ? startupDelayMs : null, nextRunAt, active: started && !stopped, reason, ...stats };
    },
  };
}
