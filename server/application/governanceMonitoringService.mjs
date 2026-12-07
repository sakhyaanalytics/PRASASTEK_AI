/**
 * QUICKWIN-16 — governance monitoring & alerting (application service).
 *
 * Evaluation (explicit "Evaluate Now", the bounded periodic scheduler and the startup catch-up all use
 * evaluate()):
 *   1. at most one evaluation runs at a time (re-entrant calls are refused, never queued silently);
 *   2. the latest stored assessment of every registered system is read from the assessment-history
 *      database BEFORE the registry transaction and READ AGAIN inside it. If the two reads differ the
 *      evaluation retries; if they keep differing (or a read fails) the assessment-dependent rules are
 *      reported SOURCE_UNAVAILABLE for this run — never evaluated against a possibly inconsistent view;
 *   3. inside the registry store's IMMEDIATE transaction the pure domain rules are applied to the stored
 *      records and the resulting alert lifecycle changes, history events and run summary are written;
 *   4. a run whose sources were only partly readable is PARTIAL (and says which); a run that could not
 *      read the registry or save its results is FAILED and changes no alert. Neither is shown as healthy.
 * Unchanged scheduled runs are coalesced into the previous unchanged scheduled run (repeat count) so
 * periodic evaluation does not grow the run table or rewrite alert history.
 *
 * Monitoring never writes to assessments, mappings, evidence, reviews, owner, lifecycle or authorization.
 * QUICKWIN-17: drift rules read the latest VALID stored drift result per monitored feature from the same
 * registry transaction; datasets are never re-parsed and statistics are never recomputed here.
 * QUICKWIN-18: performance & fairness rules read the latest VALID stored finding per configured check from the
 * same transaction. Hardening: a snapshot whose drift or performance state is missing (provider not attached)
 * or unreadable is treated as SOURCE_UNAVAILABLE for those rules — never as "available with no findings" — so
 * it cannot clear an existing alert, and the run is reported PARTIAL.
 * QUICKWIN-19: LLM & RAG rules read the latest VALID stored test-case finding of CURRENT evaluations from the same
 * transaction (recorded executions are never re-processed and no model is invoked); an unavailable provider is
 * SOURCE_UNAVAILABLE for those rules, exactly like drift and performance.
 */
import {
  ALERT_ERROR_CATALOG, MONITORING_RULES, RULESET_ID, RULESET_VERSION, MONITORING_BOUNDARY, ALERT_PROVENANCE, ALERT_ID_PATTERN, ALERT_EVENT_CAPACITY, RUN_ERRORS_MAX,
  validateAcknowledgmentRequest, validateAlertListQuery, validateAlertHistoryQuery, generateAlertId, generateAlertEventId, generateRunId, ruleById, alertStatus,
} from '../contracts/governanceAlertContract.mjs';
import { evaluateConditions, reconcileAlerts } from '../domain/governanceMonitoring.mjs';

const E = ALERT_ERROR_CATALOG;
const ASSESSMENT_RECHECK_ATTEMPTS = 3;
const SECTION_BY_SOURCE = Object.freeze({ RISK_ASSESSMENT: 'assessment', CONTROL_MAPPING: 'controls', EVIDENCE: 'evidence', GOVERNANCE_REVIEW: 'reviews', REGISTERED_SYSTEM: 'system', DRIFT_EVALUATION: 'drift', PERFORMANCE_EVALUATION: 'performance', LLM_RAG_EVALUATION: 'llmRag', AGENT_RUNTIME_EVALUATION: 'agentRuntime', AI_LINEAGE_RECORD: 'aiLineage', THIRD_PARTY_RECORD: 'thirdPartyRisk', REGULATORY_CROSSWALK_RECORD: 'regulatoryCrosswalk', INCIDENT_RECORD: 'incidents', OPERATING_MODEL_RECORD: 'operatingModel' });

/**
 * @param {{
 *   store: any,
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   latestAssessments: (max: number) => ({ ok: true, bySystem: Map<string, Record<string, any>> } | { ok: false }),
 *   systemLimit: number,
 *   generateUuid: () => string,
 *   now: () => Date,
 * }} deps
 */
export function createGovernanceMonitoringService({ store, resolveSystem, latestAssessments, systemLimit, generateUuid, now }) {
  let running = false;
  /** @type {{ at: string, trigger: string, code: string, message: string, runRecorded: boolean } | null} */
  let lastFailure = null;
  /** @type {() => Record<string, any>} */
  let scheduleStatus = () => ({ mode: 'ON_DEMAND_ONLY', intervalSeconds: null, nextRunAt: null, reason: 'No scheduler attached.' });
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  const readAssessments = () => { try { const r = latestAssessments(systemLimit); return r.ok ? r : { ok: /** @type {const} */ (false) }; } catch { return { ok: /** @type {const} */ (false) }; } };
  /** @param {{ ok: boolean, bySystem?: Map<string, any> }} a @param {{ ok: boolean, bySystem?: Map<string, any> }} b */
  const sameLatest = (a, b) => {
    if (!a.ok || !b.ok || !a.bySystem || !b.bySystem || a.bySystem.size !== b.bySystem.size) return false;
    for (const [k, v] of a.bySystem) if (b.bySystem.get(k)?.eventId !== v.eventId) return false;
    return true;
  };
  const failedRuleResults = () => MONITORING_RULES.map((r) => ({ ruleId: r.ruleId, ruleVersion: r.version, status: 'SOURCE_UNAVAILABLE', triggered: 0 }));

  /** @param {'MANUAL' | 'SCHEDULED' | 'STARTUP'} trigger @param {string} startedAt @param {string} runId @param {string} message */
  const fail = (trigger, startedAt, runId, message) => {
    const at = now().toISOString();
    let runRecorded = false;
    if (usable()) {
      try { store.recordFailedRun({ runId, rulesetVersion: RULESET_VERSION, trigger, startedAt, completedAt: at, outcome: 'FAILED', systemsEvaluated: 0, recordsEvaluated: 0, ruleResults: failedRuleResults(),
        newAlerts: 0, recurredAlerts: 0, sourceChanges: 0, existingActive: 0, clearedAlerts: 0, unavailableAlerts: 0, errors: [message.slice(0, 300)] }); runRecorded = true; } catch { runRecorded = false; }
    }
    lastFailure = { at, trigger, code: E.EVALUATION_FAILED.code, message, runRecorded };
    return { ok: /** @type {const} */ (false), error: E.EVALUATION_FAILED, failure: lastFailure };
  };

  /** @param {'MANUAL' | 'SCHEDULED' | 'STARTUP'} trigger */
  function runOnce(trigger) {
    const startedAt = now().toISOString();
    const runId = generateRunId(generateUuid);
    if (!usable()) return fail(trigger, startedAt, runId, 'The registry database is unavailable, so no governance records could be evaluated.');
    let pre = readAssessments();
    for (let attempt = 1; attempt <= ASSESSMENT_RECHECK_ATTEMPTS; attempt++) {
      let r;
      try {
        r = store.evaluate({
          systemLimit,
          decide: (/** @type {any} */ x) => {
            /** @type {{ ok: boolean, bySystem?: Map<string, any> }} */
            let assess = pre;
            /** @type {string[]} */
            const errors = [];
            if (pre.ok) {
              const again = readAssessments();
              if (!sameLatest(pre, again)) {
                if (attempt < ASSESSMENT_RECHECK_ATTEMPTS) return { outcome: 'assessment-changed', again };
                assess = { ok: false };
                errors.push('Risk assessments changed while being evaluated; assessment-dependent rules were not evaluated in this run.');
              }
            } else errors.push('Risk assessment history could not be read; assessment-dependent rules were not evaluated and their alerts were not cleared.');
            const snapshots = [];
            for (const s of x.systems) {
              if (!s.registry) { errors.push(`Registry records of ${s.systemId} could not be read; its alerts were not evaluated.`); continue; }
              if (s.registry.unreadableRecords > 0) errors.push(`Some control mapping or evidence records of ${s.systemId} could not be read completely; dependent rules were not evaluated for it.`);
              if (!s.reviews.available) errors.push(`Governance reviews of ${s.systemId} could not be read; review rules were not evaluated for it.`);
              if (!s.drift || !s.drift.available) errors.push(`Stored drift results of ${s.systemId} could not be read; drift rules were not evaluated for it and its drift alerts were not cleared.`);
              if (!s.performance || !s.performance.available) errors.push(`Stored performance and fairness findings of ${s.systemId} could not be read; performance and fairness rules were not evaluated for it and their alerts were not cleared.`);
              if (!s.llmRag || !s.llmRag.available) errors.push(`Stored LLM & RAG evaluation findings of ${s.systemId} could not be read; LLM and RAG rules were not evaluated for it and their alerts were not cleared.`);
              if (!s.agentRuntime || !s.agentRuntime.available) errors.push(`Stored agentic runtime evaluation findings of ${s.systemId} could not be read; agentic runtime rules were not evaluated for it and their alerts were not cleared.`);
              if (!s.aiLineage || !s.aiLineage.available) errors.push(`AI lineage records of ${s.systemId} could not be fully read (a discovery source was unavailable or truncated); AI lineage rules were not evaluated for it and their alerts were not cleared.`);
              if (!s.thirdPartyRisk || !s.thirdPartyRisk.available) errors.push(`Third-party AI risk records of ${s.systemId} could not be fully read; third-party rules were not evaluated for it and their alerts were not cleared.`);
              if (!s.regulatoryCrosswalk || !s.regulatoryCrosswalk.available) errors.push(`Regulatory crosswalk records of ${s.systemId} could not be fully read; regulatory traceability rules were not evaluated for it and their alerts were not cleared.`);
              if (!s.incidentManagement || !s.incidentManagement.available) errors.push(`Incident records of ${s.systemId} could not be fully read; incident-management rules were not evaluated for it and their alerts were not cleared.`);
              if (!s.operatingModel || !s.operatingModel.available) errors.push(`Operating-model records scoped to ${s.systemId} could not be fully read; governance operating-model rules were not evaluated for it and their alerts were not cleared.`);
              const rec = s.registry.record;
              snapshots.push({
                system: { id: s.systemId, name: String(rec.name), lifecycleStage: String(rec.lifecycleStage), revision: Number(s.registry.revision) },
                registry: s.registry,
                assessment: assess.ok ? { available: true, record: assess.bySystem?.get(s.systemId) ?? null } : { available: false, record: null },
                reviews: s.reviews,
                drift: s.drift ?? { available: false, results: [] },
                performance: s.performance ?? { available: false, results: [] },
                llmRag: s.llmRag ?? { available: false, results: [] },
                agentRuntime: s.agentRuntime ?? { available: false, results: [] },
                aiLineage: s.aiLineage ?? { available: false, results: [], snapshot: null },
                thirdPartyRisk: s.thirdPartyRisk ?? { available: false, results: [] },
                regulatoryCrosswalk: s.regulatoryCrosswalk ?? { available: false, results: [] },
                incidentManagement: s.incidentManagement ?? { available: false, results: [] },
                operatingModel: s.operatingModel ?? { available: false, results: [] },
              });
            }
            const ev = evaluateConditions(snapshots);
            const completedAt = now().toISOString();
            const bounded = errors.length > RUN_ERRORS_MAX ? [...errors.slice(0, RUN_ERRORS_MAX - 1), `${errors.length - RUN_ERRORS_MAX + 1} further source problems were not listed.`] : errors;
            const outcome = bounded.length ? 'PARTIAL' : 'COMPLETED';
            const reconcile = (/** @type {string} */ evaluationId) => reconcileAlerts({ conditions: ev.conditions, unavailable: ev.unavailable, evaluatedSystems: ev.evaluatedSystems, existing: x.existing,
              at: completedAt, evaluationId, newAlertId: () => generateAlertId(generateUuid), newEventId: () => generateAlertEventId(generateUuid) });
            let plan = reconcile(runId);
            const run = { runId, rulesetVersion: RULESET_VERSION, trigger, startedAt, completedAt, outcome, systemsEvaluated: snapshots.length, recordsEvaluated: ev.recordsEvaluated,
              ruleResults: ev.ruleResults, ...plan.summary, errors: bounded };
            const L = x.latestRun;
            const unchanged = plan.inserts.length === 0 && plan.updates.every((u) => u.event === null);
            const coalesce = trigger === 'SCHEDULED' && outcome === 'COMPLETED' && unchanged && L && L.trigger === 'SCHEDULED' && L.outcome === 'COMPLETED' && !L.changed && L.rulesetVersion === RULESET_VERSION
              && L.systemsEvaluated === run.systemsEvaluated && L.recordsEvaluated === run.recordsEvaluated && L.existingActive === run.existingActive && JSON.stringify(L.ruleResults) === JSON.stringify(run.ruleResults);
            if (coalesce) plan = reconcile(L.runId);
            return { run, coalesceInto: coalesce ? L.runId : null, inserts: plan.inserts, updates: plan.updates };
          },
        });
      } catch { return fail(trigger, startedAt, runId, 'The governance records could not be read or the evaluation results could not be saved; no alert was changed.'); }
      if (r.outcome === 'applied') {
        if (r.run.outcome !== 'FAILED') lastFailure = null;
        return { ok: /** @type {const} */ (true), run: r.run, coalesced: r.coalesced };
      }
      pre = /** @type {any} */ (r).again ?? readAssessments();
    }
    return fail(trigger, startedAt, runId, 'The evaluation could not obtain a consistent view of the stored records.');
  }

  /** @param {Record<string, any>} a */
  const sourceLink = (a) => ({ systemId: a.systemId, section: SECTION_BY_SOURCE[/** @type {'EVIDENCE'} */ (a.sourceType)] ?? 'system', recordType: a.sourceType, recordId: a.sourceRecordId });
  /** @param {Record<string, any>} a */
  const view = (a) => ({ ...a, status: alertStatus(/** @type {any} */ (a)), ruleName: ruleById(a.ruleId)?.name ?? a.ruleId, sourceLink: sourceLink(a) });
  /** @param {Array<Record<string, any>>} alerts */
  const counts = (alerts) => {
    const c = { total: alerts.length, active: 0, open: 0, acknowledged: 0, cleared: 0, critical: 0, high: 0, warning: 0, info: 0, sourceUnavailable: 0 };
    for (const a of alerts) {
      const st = alertStatus(/** @type {any} */ (a));
      if (st === 'CLEARED') { c.cleared++; continue; }
      c.active++;
      if (st === 'OPEN') c.open++; else c.acknowledged++;
      c[/** @type {'critical'} */ (String(a.severity).toLowerCase())]++;
      if (a.evaluationResult === 'SOURCE_UNAVAILABLE') c.sourceUnavailable++;
    }
    return c;
  };
  /** @param {Record<string, any>} a @param {Record<string, any>} f */
  const matches = (a, f) => (!f.severity || a.severity === f.severity) && (!f.systemId || a.systemId === f.systemId) && (!f.ruleId || a.ruleId === f.ruleId) && (!f.category || a.category === f.category)
    && (!f.status || (f.status === 'ACTIVE' ? a.conditionState === 'ACTIVE' : alertStatus(/** @type {any} */ (a)) === f.status));

  return {
    /** Re-entrant calls are refused. @param {'MANUAL' | 'SCHEDULED' | 'STARTUP'} trigger */
    evaluate(trigger) {
      if (running) return { ok: /** @type {const} */ (false), error: E.EVALUATION_IN_PROGRESS };
      running = true;
      try { return runOnce(trigger); } finally { running = false; }
    },
    isRunning: () => running,
    /** @param {() => Record<string, any>} fn */
    attachSchedule(fn) { scheduleStatus = fn; },

    rules() {
      return { rulesetId: RULESET_ID, rulesetVersion: RULESET_VERSION, rules: MONITORING_RULES, total: MONITORING_RULES.length, boundary: MONITORING_BOUNDARY, provenance: ALERT_PROVENANCE };
    },

    latest() {
      const schedule = scheduleStatus();
      if (!store || !usable()) return { ok: /** @type {const} */ (true), latest: null, latestCompleted: null, recent: [], totalRuns: 0, lastFailure, schedule, running, health: 'FAILED', storageAvailable: false };
      let r;
      try { r = store.recentRuns(5); } catch { return { ok: /** @type {const} */ (true), latest: null, latestCompleted: null, recent: [], totalRuns: 0, lastFailure, schedule, running, health: 'FAILED', storageAvailable: false }; }
      const latest = r.recent[0] ?? null;
      const failedAfter = lastFailure && (!latest || lastFailure.at >= latest.completedAt);
      const health = failedAfter ? 'FAILED' : !latest ? 'NOT_EVALUATED' : latest.outcome === 'COMPLETED' ? 'COMPLETE' : latest.outcome === 'PARTIAL' ? 'PARTIAL' : 'FAILED';
      return { ok: /** @type {const} */ (true), latest, latestCompleted: r.latestCompleted, recent: r.recent, totalRuns: r.total, lastFailure, schedule, running, health, storageAvailable: true };
    },

    /** @param {URLSearchParams} params */
    list(params) {
      const q = validateAlertListQuery(params);
      if (!q.ok) return q;
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      let r;
      try { r = store.listAlerts(); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      const filtered = r.alerts.filter((/** @type {any} */ a) => matches(a, q.filter));
      return { ok: /** @type {const} */ (true), alerts: filtered.slice(0, q.limit).map(view), total: filtered.length, limit: q.limit, filter: q.filter, counts: counts(r.alerts), unreadableRecords: r.unreadableRecords };
    },

    /** @param {unknown} systemId */
    systemAlerts(systemId) {
      const t = resolveSystem(systemId);
      if (!t.ok) {
        const map = { fixture: E.FIXTURE_NOT_MONITORED, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.SYSTEM_NOT_FOUND, unavailable: E.UNAVAILABLE };
        return { ok: /** @type {const} */ (false), error: map[t.reason] ?? E.UNAVAILABLE };
      }
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      let r;
      try { r = store.listAlerts(); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      const id = String(t.record.id);
      const mine = r.alerts.filter((/** @type {any} */ a) => a.systemId === id);
      return { ok: /** @type {const} */ (true), systemId: id, alerts: mine.map(view), counts: counts(mine), unreadableRecords: r.unreadableRecords };
    },

    /** @param {unknown} alertId @param {URLSearchParams} params */
    detail(alertId, params) {
      if (typeof alertId !== 'string' || !ALERT_ID_PATTERN.test(alertId)) return { ok: /** @type {const} */ (false), error: E.INVALID_ALERT_ID };
      const q = validateAlertHistoryQuery(params);
      if (!q.ok) return q;
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      let d;
      try { d = store.alertDetail({ alertId, eventLimit: q.limit }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      if (!d.found) return { ok: /** @type {const} */ (false), error: E.NOT_FOUND };
      return { ok: /** @type {const} */ (true), alert: view(d.alert), rule: ruleById(d.alert.ruleId), events: d.events, totalEvents: d.totalEvents, limit: q.limit, unreadableRecords: d.unreadableRecords };
    },

    /** @param {unknown} alertId @param {unknown} body */
    acknowledge(alertId, body) {
      if (typeof alertId !== 'string' || !ALERT_ID_PATTERN.test(alertId)) return { ok: /** @type {const} */ (false), error: E.INVALID_ALERT_ID };
      const v = validateAcknowledgmentRequest(body);
      if (!v.ok) return v;
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const { note, expectedRevision, submissionKey } = v.value;
      const fingerprint = JSON.stringify([alertId, note, expectedRevision]);
      let r;
      try {
        r = store.acknowledge({ alertId, expectedRevision, submissionKey, fingerprint, historyCapacity: ALERT_EVENT_CAPACITY, build: () => ({ at: now().toISOString(), note, eventId: generateAlertEventId(generateUuid) }) });
      } catch { return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED }; }
      if (r.outcome === 'applied' || r.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: r.outcome === 'replayed' ? 200 : 201, alert: view(r.alert), event: r.event, replayed: r.outcome === 'replayed' };
      const map = { 'not-found': E.NOT_FOUND, cleared: E.ALERT_CLEARED, 'already-acknowledged': E.ALREADY_ACKNOWLEDGED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY };
      return { ok: /** @type {const} */ (false), error: map[/** @type {'stale'} */ (r.outcome)] ?? E.WRITE_FAILED };
    },
  };
}
