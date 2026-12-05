/**
 * QUICKWIN-18 — model performance & subgroup fairness monitoring (application service).
 *
 * Orchestration only:
 *   1. the system id resolves through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (performanceMonitoringContract.mjs); client-calculated metrics, outcomes,
 *      confusion matrices, ids, timestamps, actor and approval fields are refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay) before any work;
 *   4. the CURRENT configuration revision and active reference are read; the declared model version,
 *      revision and reference must match them (no comparison with an unrelated reference or model);
 *   5. the dataset text is digested (SHA-256), parsed and evaluated by the pure domain functions;
 *   6. the store re-checks revision / reference / replay / duplicates inside one IMMEDIATE transaction and
 *      writes the server-calculated aggregates (never individual rows);
 *   7. after a NEW evaluation is stored, the existing QUICKWIN-16 monitoring evaluation runs once so
 *      performance / fairness alerts are created, kept or cleared by the established engine.
 * It never changes a risk decision, mapping, evidence, review, owner, lifecycle stage or authorization.
 */
import {
  PERF_ERROR_CATALOG, PERF_LIMITS, PERF_BOUNDARY, METHODS, METRIC_VERSIONS, CONFIGURATION_ID_PATTERN, REFERENCE_ID_PATTERN, EVALUATION_ID_PATTERN, LABEL_STATEMENT,
  validateCreateConfigurationRequest, validateUpdateConfigurationRequest, validateReferenceRequest, validateWindowRequest, validateEvaluationListQuery, validateDefinition, schemaCanonical,
  generateConfigurationId, generateReferenceId, generateWindowId, generateEvaluationId,
} from '../contracts/performanceMonitoringContract.mjs';
import { normalizeText } from '../contracts/systemRegistrationContract.mjs';
import { parseCsv, evaluateDataset, performanceFindings, summarizeEvaluation } from '../domain/performanceFairnessStatistics.mjs';

const E = PERF_ERROR_CATALOG;
const DEFINITION_KEYS = ['modelName', 'modelVersion', 'taskType', 'purpose', 'dataSource', 'fields', 'labels', 'outcomeUnit', 'performanceThresholds', 'fairness', 'minimumSamples'];

/**
 * @typedef {{ code: string, status: number, message: string }} PerfError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 *   onEvaluationRecorded?: () => Record<string, any>,
 * }} deps
 */
export function createPerformanceMonitoringService({ resolveSystem, store, sha256Hex, generateUuid, now, onEvaluationRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string, record: Record<string, any> } | { ok: false, error: PerfError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: false, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: false, error: E.UNAVAILABLE };
    return { ok: true, id: String(r.record.id), record: r.record };
  };
  /** @param {{ outcome: string }} r @returns {PerfError} */
  const failure = (r) => {
    /** @type {Record<string, PerfError>} */
    const map = { 'not-found': E.NOT_FOUND, 'configuration-not-found': E.CONFIGURATION_NOT_FOUND, retired: E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT,
      capacity: E.CAPACITY, 'duplicate-configuration': E.DUPLICATE_CONFIGURATION, 'reference-mismatch': E.REFERENCE_MISMATCH, 'duplicate-window': E.DUPLICATE_WINDOW, 'no-change': E.INVALID_INPUT, invalid: E.INVALID_INPUT };
    return map[r.outcome] ?? E.WRITE_FAILED;
  };
  /** @template T @param {() => T} fn @param {PerfError} onError */
  const guarded = (fn, onError) => { try { return { ok: /** @type {const} */ (true), value: fn() }; } catch { return { ok: /** @type {const} */ (false), error: onError }; } };
  /** @param {import('../contracts/performanceMonitoringContract.mjs').PerformanceDefinition} def */
  const revisionOf = (def) => ({ definition: def, schemaFingerprint: sha256Hex(schemaCanonical(def)), metricVersions: { ...METRIC_VERSIONS } });
  /** @param {string} name */
  const nameKey = (name) => normalizeText(name, false).toLocaleLowerCase('en');
  /** Thresholds recorded with every reference and evaluation (a later change never reinterprets them). @param {Record<string, any>} rev */
  const thresholdsOf = (rev) => ({ performance: rev.performanceThresholds, fairness: rev.fairness ? rev.fairness.thresholds : null, minimumSupport: rev.fairness ? rev.fairness.minimumSupport : null });
  /** @param {Record<string, any>} rev */
  const definitionOf = (rev) => /** @type {any} */ (Object.fromEntries(DEFINITION_KEYS.map((k) => [k, rev[k]])));
  /** @param {string} text @param {Record<string, any>} rev @param {number} minimumRecords */
  const evaluate = (text, rev, minimumRecords) => {
    const parsed = parseCsv(text, { maxRows: PERF_LIMITS.datasetMaxRows, maxColumns: PERF_LIMITS.datasetMaxColumns, maxCellLength: PERF_LIMITS.cellMaxChars });
    if (!parsed.ok) return { ok: /** @type {const} */ (false), error: E.INVALID_DATASET, fieldErrors: { dataset: parsed.message } };
    const r = evaluateDataset(/** @type {any} */ (rev), parsed, { minimumRecords });
    if (!r.ok) {
      if (r.kind === 'SCHEMA') return { ok: /** @type {const} */ (false), error: E.SCHEMA_MISMATCH, fieldErrors: { dataset: `Missing configured column(s): ${(/** @type {any} */ (r)).missing.join(', ')}. Column names must match the configured names exactly.` } };
      return { ok: /** @type {const} */ (false), error: E.INVALID_DATASET, fieldErrors: /** @type {any} */ (r).fieldErrors };
    }
    return { ok: /** @type {const} */ (true), result: r.result };
  };
  /** Aggregate summary stored with a reference / evaluation (no individual rows). @param {Record<string, any>} res */
  const summaryOf = (res) => ({ counts: res.counts, confusion: res.confusion, support: res.support, score: res.score, regression: res.regression, comparisons: res.comparisons, limitations: res.limitations,
    groupCoverage: res.groups ? { field: res.groups.field, referenceGroup: res.groups.referenceGroup, policy: res.groups.unrecognizedGroupPolicy, missingGroup: res.groups.missingGroup, unrecognized: res.groups.unrecognized,
      assigned: res.groups.assigned, minimumSupport: res.groups.minimumSupport, sizes: Object.fromEntries(res.groups.groups.map((/** @type {any} */ g) => [g.group, g.observations])) } : null,
    labelStatement: LABEL_STATEMENT });

  return {
    boundary: PERF_BOUNDARY, methods: METHODS,

    /** @param {unknown} systemId */
    listConfigurations(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.perfListConfigurations({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok: /** @type {const} */ (true), systemId: t.id, configurations: r.value.configurations };
    },

    /** @param {unknown} systemId @param {unknown} body */
    createConfiguration(systemId, body) {
      const v = validateCreateConfigurationRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const def = v.value.definition;
      const fingerprint = JSON.stringify(['create', t.id, def]);
      const r = guarded(() => store.perfCreateConfiguration({ systemId: t.id, submissionKey: v.value.submissionKey, fingerprint, taskType: def.taskType,
        build: () => ({ configurationId: generateConfigurationId(generateUuid), at: now().toISOString(), revision: revisionOf(def), modelNameKey: nameKey(def.modelName) }) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'created' || r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: r.value.outcome === 'created' ? 201 : 200, configuration: r.value.configuration, replayed: r.value.outcome === 'replayed' };
      return { ok: /** @type {const} */ (false), error: failure(r.value) };
    },

    /** @param {unknown} systemId @param {unknown} configurationId */
    configurationDetail(systemId, configurationId) {
      if (typeof configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(configurationId)) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.perfConfigurationDetail({ systemId: t.id, configurationId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      return { ok: /** @type {const} */ (true), systemId: t.id, configuration: r.value.configuration, revisions: r.value.revisions };
    },

    /** @param {unknown} systemId @param {unknown} configurationId @param {unknown} body */
    updateConfiguration(systemId, configurationId, body) {
      if (typeof configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(configurationId)) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      const v = validateUpdateConfigurationRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const fingerprint = JSON.stringify(['revise', t.id, configurationId, changes, expectedRevision, changeReason]);
      /** @type {Record<string, string> | null} */
      let fieldErrors = null;
      const r = guarded(() => store.perfReviseConfiguration({ systemId: t.id, configurationId, expectedRevision, submissionKey, fingerprint,
        decide: (/** @type {Record<string, any>} */ cur) => {
          const merged = { ...definitionOf(cur), ...changes };
          const d = validateDefinition(merged);
          if (!d.ok) { fieldErrors = d.fieldErrors; return { outcome: 'invalid' }; }
          const next = revisionOf(d.value);
          if (JSON.stringify(d.value) === JSON.stringify(definitionOf(cur))) return { outcome: 'no-change' };
          // A change of model version, columns, labels, unit or groups invalidates the active reference (it is kept,
          // never deleted, but is no longer used); threshold / purpose / sample-size changes keep it.
          return { revision: next, modelNameKey: nameKey(d.value.modelName), changeReason, resetReference: next.schemaFingerprint !== cur.schemaFingerprint, at: now().toISOString() };
        } }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'revised' || r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: r.value.outcome === 'revised' ? 201 : 200, configuration: r.value.configuration, replayed: r.value.outcome === 'replayed' };
      if (r.value.outcome === 'no-change') return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT, fieldErrors: { form: 'The requested values equal the current configuration; no revision was recorded.' } };
      if (r.value.outcome === 'invalid') return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT, fieldErrors: fieldErrors ?? { form: 'The resulting configuration is not valid.' } };
      return { ok: /** @type {const} */ (false), error: failure(r.value) };
    },

    /** @param {unknown} systemId @param {unknown} body */
    recordReference(systemId, body) {
      const v = validateReferenceRequest(body, now()); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const sourceSha256 = sha256Hex(q.dataset);
      const fingerprint = JSON.stringify(['reference', t.id, q.configurationId, q.expectedConfigurationRevision, q.modelVersion, q.periodStart, q.periodEnd, q.sourceName, sourceSha256]);
      const replay = guarded(() => store.perfReplay({ submissionKey: q.submissionKey, fingerprint, systemId: t.id, kind: 'REFERENCE_RECORDED' }), E.UNAVAILABLE); if (!replay.ok) return replay;
      if (replay.value?.outcome === 'submission-conflict') return { ok: /** @type {const} */ (false), error: E.SUBMISSION_CONFLICT };
      if (replay.value?.outcome === 'replayed') {
        const d = guarded(() => store.perfReferenceDetail({ systemId: t.id, referenceId: replay.value.recordId }), E.UNAVAILABLE); if (!d.ok) return d;
        if (!d.value.found) return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED };
        return { ok: /** @type {const} */ (true), status: 200, reference: d.value.reference, replayed: true };
      }
      const c = guarded(() => store.perfEvaluationContext({ systemId: t.id, configurationId: q.configurationId }), E.UNAVAILABLE); if (!c.ok) return c;
      if (!c.value.found) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      const rev = c.value.revision;
      if (t.record.lifecycleStage === 'RETIRED') return { ok: /** @type {const} */ (false), error: E.RETIRED };
      if (c.value.currentRevision !== q.expectedConfigurationRevision) return { ok: /** @type {const} */ (false), error: E.STALE_REVISION };
      if (q.modelVersion !== rev.modelVersion) return { ok: /** @type {const} */ (false), error: E.MODEL_VERSION_MISMATCH, fieldErrors: { modelVersion: `The configuration monitors model version ${rev.modelVersion}.` } };
      const ev = evaluate(q.dataset, rev, rev.minimumSamples.reference); if (!ev.ok) return ev;
      const res = ev.result;
      if (!res.counts.sufficient) return { ok: /** @type {const} */ (false), error: E.INSUFFICIENT_REFERENCE, fieldErrors: { dataset: `${res.counts.evaluated} of ${res.counts.records} row(s) have both an actual outcome and a prediction; at least ${rev.minimumSamples.reference} are required for a reference.` } };
      const r = guarded(() => store.perfRecordReference({ systemId: t.id, configurationId: q.configurationId, expectedRevision: q.expectedConfigurationRevision, schemaFingerprint: rev.schemaFingerprint,
        submissionKey: q.submissionKey, fingerprint,
        build: () => ({ referenceId: generateReferenceId(generateUuid), at: now().toISOString(), modelVersion: rev.modelVersion, taskType: rev.taskType, periodStart: q.periodStart, periodEnd: q.periodEnd,
          sourceName: q.sourceName, sourceSha256, sourceBytes: Buffer.byteLength(q.dataset, 'utf8'), recordCount: res.counts.records, evaluatedCount: res.counts.evaluated, thresholds: thresholdsOf(rev),
          summary: summaryOf(res), metrics: res.metrics, groups: res.groups }) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'created' || r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: r.value.outcome === 'created' ? 201 : 200, reference: { ...r.value.reference, active: true }, replayed: r.value.outcome === 'replayed' };
      return { ok: /** @type {const} */ (false), error: failure(r.value) };
    },

    /** @param {unknown} systemId */
    listReferences(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.perfListReferences({ systemId: t.id, limit: PERF_LIMITS.referencesPerConfigurationMax }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok: /** @type {const} */ (true), systemId: t.id, references: r.value.references };
    },

    /** @param {unknown} systemId @param {unknown} referenceId */
    referenceDetail(systemId, referenceId) {
      if (typeof referenceId !== 'string' || !REFERENCE_ID_PATTERN.test(referenceId)) return { ok: /** @type {const} */ (false), error: E.REFERENCE_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.perfReferenceDetail({ systemId: t.id, referenceId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: /** @type {const} */ (false), error: E.REFERENCE_NOT_FOUND };
      return { ok: /** @type {const} */ (true), systemId: t.id, reference: r.value.reference };
    },

    /** @param {unknown} systemId @param {unknown} body */
    submitWindow(systemId, body) {
      const v = validateWindowRequest(body, now()); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const sourceSha256 = sha256Hex(q.dataset);
      const fingerprint = JSON.stringify(['window', t.id, q.configurationId, q.expectedConfigurationRevision, q.referenceId, q.modelVersion, q.periodStart, q.periodEnd, q.sourceName, sourceSha256]);
      const replay = guarded(() => store.perfReplay({ submissionKey: q.submissionKey, fingerprint, systemId: t.id, kind: 'WINDOW_EVALUATED' }), E.UNAVAILABLE); if (!replay.ok) return replay;
      if (replay.value?.outcome === 'submission-conflict') return { ok: /** @type {const} */ (false), error: E.SUBMISSION_CONFLICT };
      const replayed = { triggered: false, reason: 'Replayed submission: nothing new was evaluated.' };
      if (replay.value?.outcome === 'replayed') {
        const d = guarded(() => store.perfEvaluationDetail({ systemId: t.id, evaluationId: replay.value.recordId }), E.UNAVAILABLE); if (!d.ok) return d;
        if (!d.value.found) return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED };
        return { ok: /** @type {const} */ (true), status: 200, evaluation: d.value.evaluation, replayed: true, monitoring: replayed };
      }
      const c = guarded(() => store.perfEvaluationContext({ systemId: t.id, configurationId: q.configurationId }), E.UNAVAILABLE); if (!c.ok) return c;
      if (!c.value.found) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      const rev = c.value.revision, ref = c.value.reference;
      if (t.record.lifecycleStage === 'RETIRED') return { ok: /** @type {const} */ (false), error: E.RETIRED };
      if (c.value.currentRevision !== q.expectedConfigurationRevision) return { ok: /** @type {const} */ (false), error: E.STALE_REVISION };
      if (q.modelVersion !== rev.modelVersion) return { ok: /** @type {const} */ (false), error: E.MODEL_VERSION_MISMATCH, fieldErrors: { modelVersion: `The configuration monitors model version ${rev.modelVersion}.` } };
      if (!ref || ref.schemaFingerprint !== rev.schemaFingerprint || ref.modelVersion !== rev.modelVersion) return { ok: /** @type {const} */ (false), error: E.NO_ACTIVE_REFERENCE };
      if (ref.referenceId !== q.referenceId) return { ok: /** @type {const} */ (false), error: E.REFERENCE_MISMATCH };
      const ev = evaluate(q.dataset, rev, rev.minimumSamples.evaluation); if (!ev.ok) return ev;
      const res = ev.result;
      const perf = performanceFindings(rev.taskType, ref.metrics.map((/** @type {any} */ m) => ({ ...m, version: m.metricVersion })), res.metrics, rev.performanceThresholds);
      const fair = res.counts.sufficient ? res.fairnessFindings : [];
      const status = summarizeEvaluation({ sufficient: res.counts.sufficient, performance: perf, fairness: fair, fairnessConfigured: !!rev.fairness });
      const r = guarded(() => store.perfRecordWindow({ systemId: t.id, configurationId: q.configurationId, expectedRevision: q.expectedConfigurationRevision, schemaFingerprint: rev.schemaFingerprint, referenceId: q.referenceId,
        sourceSha256, periodStart: q.periodStart, periodEnd: q.periodEnd, submissionKey: q.submissionKey, fingerprint,
        build: () => ({ windowId: generateWindowId(generateUuid), evaluationId: generateEvaluationId(generateUuid), at: now().toISOString(), modelVersion: rev.modelVersion, taskType: rev.taskType, sourceName: q.sourceName,
          sourceBytes: Buffer.byteLength(q.dataset, 'utf8'), recordCount: res.counts.records, evaluatedCount: res.counts.evaluated, labelCoverage: res.counts.labelCoverage,
          status: { overallStatus: status.overallStatus, performanceStatus: status.performanceStatus, fairnessStatus: status.fairnessStatus },
          summary: { ...summaryOf(res), findings: { total: status.findingCount, exceeding: status.exceeding, unevaluable: status.unevaluable, byOutcome: status.byOutcome } },
          thresholds: thresholdsOf(rev), minimumSamples: rev.minimumSamples, metricVersions: rev.metricVersions, metrics: res.metrics, groups: res.groups, findings: [...perf, ...fair] }) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: 200, evaluation: r.value.evaluation, replayed: true, monitoring: replayed };
      if (r.value.outcome !== 'created') return { ok: /** @type {const} */ (false), error: failure(r.value), ...(r.value.evaluationId ? { evaluationId: r.value.evaluationId } : {}) };
      /** @type {Record<string, any>} */
      let monitoring;
      try { monitoring = onEvaluationRecorded ? onEvaluationRecorded() : { triggered: false, reason: 'Governance monitoring is not attached.' }; } catch { monitoring = { triggered: false, reason: 'Governance monitoring evaluation could not be started; alerts update at the next evaluation.' }; }
      return { ok: /** @type {const} */ (true), status: 201, evaluation: r.value.evaluation, replayed: false, monitoring };
    },

    /** @param {unknown} systemId @param {URLSearchParams} params */
    listEvaluations(systemId, params) {
      const q = validateEvaluationListQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.perfListEvaluations({ systemId: t.id, configurationId: q.configurationId, limit: q.limit }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok: /** @type {const} */ (true), systemId: t.id, evaluations: r.value.evaluations, total: r.value.total, limit: q.limit };
    },

    /** @param {unknown} systemId @param {unknown} evaluationId */
    evaluationDetail(systemId, evaluationId) {
      if (typeof evaluationId !== 'string' || !EVALUATION_ID_PATTERN.test(evaluationId)) return { ok: /** @type {const} */ (false), error: E.EVALUATION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.perfEvaluationDetail({ systemId: t.id, evaluationId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: /** @type {const} */ (false), error: E.EVALUATION_NOT_FOUND };
      return { ok: /** @type {const} */ (true), systemId: t.id, evaluation: r.value.evaluation, reference: r.value.reference, configurationRevision: r.value.revision };
    },
  };
}
