/**
 * QUICKWIN-17 — model & data drift monitoring (application service).
 *
 * Orchestration only:
 *   1. the system id resolves through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (driftMonitoringContract.mjs); client-calculated scores, outcomes,
 *      distributions, ids, timestamps, actor and approval fields are refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay) before any work;
 *   4. the CURRENT configuration revision and active baseline are read; the declared model version,
 *      revision and baseline must match them (no evaluation against an unrelated baseline or model);
 *   5. the dataset text is digested (SHA-256), parsed and evaluated by the pure domain functions;
 *   6. the store re-checks revision / baseline / replay / duplicates inside one IMMEDIATE transaction and
 *      writes the server-calculated aggregates (never individual rows);
 *   7. after a NEW window is stored, the existing QUICKWIN-16 monitoring evaluation runs once so drift
 *      alerts are created, kept or cleared by the established engine.
 * It never changes a risk decision, mapping, evidence, review, owner, lifecycle stage or authorization.
 */
import {
  DRIFT_ERROR_CATALOG, DRIFT_LIMITS, DRIFT_BOUNDARY, METHODS, PERFORMANCE_DRIFT, METHOD_VERSIONS, CONFIGURATION_ID_PATTERN, BASELINE_ID_PATTERN, EVALUATION_ID_PATTERN,
  validateCreateConfigurationRequest, validateUpdateConfigurationRequest, validateBaselineRequest, validateWindowRequest, validateEvaluationListQuery, schemaCanonical,
  generateConfigurationId, generateBaselineId, generateWindowId, generateEvaluationId,
} from '../contracts/driftMonitoringContract.mjs';
import { normalizeText } from '../contracts/systemRegistrationContract.mjs';
import { parseCsv, extractColumns, profileBaseline, evaluateWindow, summarizeResults } from '../domain/driftStatistics.mjs';

const E = DRIFT_ERROR_CATALOG;

/**
 * @typedef {{ code: string, status: number, message: string }} DriftError
 * @typedef {{ ok: false, error: DriftError, fieldErrors?: Record<string, string>, evaluationId?: string }} Failure
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 *   onWindowEvaluated?: () => Record<string, any>,
 * }} deps
 */
export function createDriftMonitoringService({ resolveSystem, store, sha256Hex, generateUuid, now, onWindowEvaluated }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string, record: Record<string, any> } | Failure} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: false, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: false, error: E.UNAVAILABLE };
    return { ok: true, id: String(r.record.id), record: r.record };
  };
  /** @param {{ outcome: string }} r @returns {DriftError} */
  const failure = (r) => {
    /** @type {Record<string, DriftError>} */
    const map = { 'not-found': E.NOT_FOUND, 'configuration-not-found': E.CONFIGURATION_NOT_FOUND, retired: E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT,
      capacity: E.CAPACITY, 'duplicate-configuration': E.DUPLICATE_CONFIGURATION, 'baseline-mismatch': E.BASELINE_MISMATCH, 'duplicate-window': E.DUPLICATE_WINDOW, 'no-change': E.INVALID_INPUT };
    return map[r.outcome] ?? E.WRITE_FAILED;
  };
  /** Wrap a store call: storage errors become 503 (nothing is reported as saved). @template T @param {() => T} fn @param {DriftError} onError */
  const guarded = (fn, onError) => { try { return { ok: /** @type {const} */ (true), value: fn() }; } catch { return { ok: /** @type {const} */ (false), error: onError }; } };
  /** @param {Record<string, any>} def */
  const revisionOf = (def) => ({ modelName: def.modelName, modelVersion: def.modelVersion, purpose: def.purpose, features: def.features, thresholds: def.thresholds, minimumSamples: def.minimumSamples,
    numericBins: def.numericBins, methodVersions: { ...METHOD_VERSIONS }, schemaFingerprint: sha256Hex(schemaCanonical(/** @type {any} */ (def))) });
  /** @param {string} name */
  const nameKey = (name) => normalizeText(name, false).toLocaleLowerCase('en');
  /** @param {string} dataset @param {Array<{ name: string }>} features */
  const parseDataset = (dataset, features) => {
    const parsed = parseCsv(dataset, { maxRows: DRIFT_LIMITS.datasetMaxRows, maxColumns: DRIFT_LIMITS.datasetMaxColumns, maxCellLength: DRIFT_LIMITS.cellMaxChars });
    if (!parsed.ok) return { ok: /** @type {const} */ (false), error: E.INVALID_DATASET, fieldErrors: { dataset: parsed.message } };
    const cols = extractColumns(parsed, features);
    if (!cols.ok) return { ok: /** @type {const} */ (false), error: E.SCHEMA_MISMATCH, fieldErrors: { dataset: `Missing configured column(s): ${cols.missing.join(', ')}. Column names must match the configured feature names exactly.` } };
    return { ok: /** @type {const} */ (true), cols };
  };

  return {
    boundary: DRIFT_BOUNDARY, methods: METHODS, performanceDrift: PERFORMANCE_DRIFT,

    /** @param {unknown} systemId */
    listConfigurations(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.driftListConfigurations({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok: /** @type {const} */ (true), systemId: t.id, configurations: r.value.configurations };
    },

    /** @param {unknown} systemId @param {unknown} body */
    createConfiguration(systemId, body) {
      const v = validateCreateConfigurationRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const def = v.value.definition;
      const fingerprint = JSON.stringify(['create', t.id, def]);
      const r = guarded(() => store.driftCreateConfiguration({ systemId: t.id, submissionKey: v.value.submissionKey, fingerprint,
        build: () => ({ configurationId: generateConfigurationId(generateUuid), at: now().toISOString(), revision: revisionOf(def), modelNameKey: nameKey(def.modelName) }) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'created' || r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: r.value.outcome === 'created' ? 201 : 200, configuration: r.value.configuration, replayed: r.value.outcome === 'replayed' };
      return { ok: /** @type {const} */ (false), error: failure(r.value) };
    },

    /** @param {unknown} systemId @param {unknown} configurationId */
    configurationDetail(systemId, configurationId) {
      if (typeof configurationId !== 'string' || !CONFIGURATION_ID_PATTERN.test(configurationId)) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.driftConfigurationDetail({ systemId: t.id, configurationId }), E.UNAVAILABLE); if (!r.ok) return r;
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
      const r = guarded(() => store.driftReviseConfiguration({ systemId: t.id, configurationId, expectedRevision, submissionKey, fingerprint,
        decide: (/** @type {Record<string, any>} */ cur) => {
          const def = { modelName: cur.modelName, modelVersion: cur.modelVersion, purpose: cur.purpose, features: cur.features.map((/** @type {any} */ f) => ({ name: f.name, type: f.type })),
            thresholds: cur.thresholds, minimumSamples: cur.minimumSamples, numericBins: cur.numericBins, ...changes };
          const next = revisionOf(def);
          const same = JSON.stringify([def.modelName, def.purpose, def.thresholds, def.minimumSamples, next.schemaFingerprint]) === JSON.stringify([cur.modelName, cur.purpose, cur.thresholds, cur.minimumSamples, cur.schemaFingerprint]);
          if (same) return { outcome: 'no-change' };
          // A change of model version, monitored features or binning invalidates the active baseline (it is kept,
          // never deleted, but is no longer used); threshold / purpose / sample-size changes keep it.
          return { revision: next, modelNameKey: nameKey(def.modelName), changeReason, resetBaseline: next.schemaFingerprint !== cur.schemaFingerprint, at: now().toISOString() };
        } }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'revised' || r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: r.value.outcome === 'revised' ? 201 : 200, configuration: r.value.configuration, replayed: r.value.outcome === 'replayed' };
      if (r.value.outcome === 'no-change') return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT, fieldErrors: { form: 'The requested values equal the current configuration; no revision was recorded.' } };
      return { ok: /** @type {const} */ (false), error: failure(r.value) };
    },

    /** @param {unknown} systemId @param {unknown} body */
    recordBaseline(systemId, body) {
      const v = validateBaselineRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const sourceSha256 = sha256Hex(q.dataset);
      const fingerprint = JSON.stringify(['baseline', t.id, q.configurationId, q.expectedConfigurationRevision, q.modelVersion, q.sourceName, sourceSha256]);
      const replay = guarded(() => store.driftReplay({ submissionKey: q.submissionKey, fingerprint, systemId: t.id, kind: 'BASELINE_RECORDED' }), E.UNAVAILABLE); if (!replay.ok) return replay;
      if (replay.value?.outcome === 'submission-conflict') return { ok: /** @type {const} */ (false), error: E.SUBMISSION_CONFLICT };
      if (replay.value?.outcome === 'replayed') {
        const d = guarded(() => store.driftBaselineDetail({ systemId: t.id, baselineId: replay.value.recordId }), E.UNAVAILABLE); if (!d.ok) return d;
        if (!d.value.found) return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED };
        return { ok: /** @type {const} */ (true), status: 200, baseline: d.value.baseline, replayed: true };
      }
      const c = guarded(() => store.driftEvaluationContext({ systemId: t.id, configurationId: q.configurationId }), E.UNAVAILABLE); if (!c.ok) return c;
      if (!c.value.found) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      const rev = c.value.revision;
      if (t.record.lifecycleStage === 'RETIRED') return { ok: /** @type {const} */ (false), error: E.RETIRED };
      if (c.value.currentRevision !== q.expectedConfigurationRevision) return { ok: /** @type {const} */ (false), error: E.STALE_REVISION };
      if (q.modelVersion !== rev.modelVersion) return { ok: /** @type {const} */ (false), error: E.MODEL_VERSION_MISMATCH, fieldErrors: { modelVersion: `The configuration monitors model version ${rev.modelVersion}.` } };
      const p = parseDataset(q.dataset, rev.features); if (!p.ok) return p;
      const prof = profileBaseline(rev.features, p.cols.columns, p.cols.rowCount, { minimumBaselineRows: rev.minimumSamples.baseline, numericBins: rev.numericBins, categoryMax: DRIFT_LIMITS.categoryMax });
      if (!prof.ok) return { ok: /** @type {const} */ (false), error: prof.kind === 'INSUFFICIENT' ? E.INSUFFICIENT_BASELINE : E.INVALID_DATASET, fieldErrors: prof.fieldErrors };
      const r = guarded(() => store.driftRecordBaseline({ systemId: t.id, configurationId: q.configurationId, expectedRevision: q.expectedConfigurationRevision, schemaFingerprint: rev.schemaFingerprint,
        submissionKey: q.submissionKey, fingerprint,
        build: () => ({ baselineId: generateBaselineId(generateUuid), at: now().toISOString(), modelVersion: rev.modelVersion, sourceName: q.sourceName, sourceSha256,
          sourceBytes: Buffer.byteLength(q.dataset, 'utf8'), rowCount: p.cols.rowCount, ignoredColumns: p.cols.ignoredColumns.slice(0, DRIFT_LIMITS.datasetMaxColumns), profiles: prof.profiles }) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'created' || r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: r.value.outcome === 'created' ? 201 : 200, baseline: { ...r.value.baseline, active: true }, replayed: r.value.outcome === 'replayed' };
      return { ok: /** @type {const} */ (false), error: failure(r.value) };
    },

    /** @param {unknown} systemId */
    listBaselines(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.driftListBaselines({ systemId: t.id, limit: DRIFT_LIMITS.baselinesPerConfigurationMax }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok: /** @type {const} */ (true), systemId: t.id, baselines: r.value.baselines };
    },

    /** @param {unknown} systemId @param {unknown} baselineId */
    baselineDetail(systemId, baselineId) {
      if (typeof baselineId !== 'string' || !BASELINE_ID_PATTERN.test(baselineId)) return { ok: /** @type {const} */ (false), error: E.BASELINE_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.driftBaselineDetail({ systemId: t.id, baselineId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: /** @type {const} */ (false), error: E.BASELINE_NOT_FOUND };
      return { ok: /** @type {const} */ (true), systemId: t.id, baseline: r.value.baseline };
    },

    /** @param {unknown} systemId @param {unknown} body */
    submitWindow(systemId, body) {
      const v = validateWindowRequest(body, now()); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const q = v.value;
      const sourceSha256 = sha256Hex(q.dataset);
      const fingerprint = JSON.stringify(['window', t.id, q.configurationId, q.expectedConfigurationRevision, q.baselineId, q.modelVersion, q.windowStart, q.windowEnd, q.sourceName, sourceSha256]);
      const replay = guarded(() => store.driftReplay({ submissionKey: q.submissionKey, fingerprint, systemId: t.id, kind: 'WINDOW_EVALUATED' }), E.UNAVAILABLE); if (!replay.ok) return replay;
      if (replay.value?.outcome === 'submission-conflict') return { ok: /** @type {const} */ (false), error: E.SUBMISSION_CONFLICT };
      if (replay.value?.outcome === 'replayed') {
        const d = guarded(() => store.driftEvaluationDetail({ systemId: t.id, evaluationId: replay.value.recordId }), E.UNAVAILABLE); if (!d.ok) return d;
        if (!d.value.found) return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED };
        return { ok: /** @type {const} */ (true), status: 200, evaluation: d.value.evaluation, replayed: true, monitoring: { triggered: false, reason: 'Replayed submission: nothing new was evaluated.' } };
      }
      const c = guarded(() => store.driftEvaluationContext({ systemId: t.id, configurationId: q.configurationId }), E.UNAVAILABLE); if (!c.ok) return c;
      if (!c.value.found) return { ok: /** @type {const} */ (false), error: E.CONFIGURATION_NOT_FOUND };
      const rev = c.value.revision, baseline = c.value.baseline;
      if (t.record.lifecycleStage === 'RETIRED') return { ok: /** @type {const} */ (false), error: E.RETIRED };
      if (c.value.currentRevision !== q.expectedConfigurationRevision) return { ok: /** @type {const} */ (false), error: E.STALE_REVISION };
      if (q.modelVersion !== rev.modelVersion) return { ok: /** @type {const} */ (false), error: E.MODEL_VERSION_MISMATCH, fieldErrors: { modelVersion: `The configuration monitors model version ${rev.modelVersion}.` } };
      if (!baseline || baseline.schemaFingerprint !== rev.schemaFingerprint || baseline.modelVersion !== rev.modelVersion) return { ok: /** @type {const} */ (false), error: E.NO_ACTIVE_BASELINE };
      if (baseline.baselineId !== q.baselineId) return { ok: /** @type {const} */ (false), error: E.BASELINE_MISMATCH };
      const p = parseDataset(q.dataset, rev.features); if (!p.ok) return p;
      const results = evaluateWindow(rev.features, baseline.distributions, p.cols.columns, p.cols.rowCount, rev.thresholds,
        { minimumWindowRows: rev.minimumSamples.window, categoryMaxWindow: DRIFT_LIMITS.categoryMaxWindow, unseenListMax: DRIFT_LIMITS.unseenListMax });
      const summary = summarizeResults(results);
      const r = guarded(() => store.driftRecordWindow({ systemId: t.id, configurationId: q.configurationId, expectedRevision: q.expectedConfigurationRevision, baselineId: q.baselineId, sourceSha256,
        windowStart: q.windowStart, windowEnd: q.windowEnd, submissionKey: q.submissionKey, fingerprint,
        build: () => ({ windowId: generateWindowId(generateUuid), evaluationId: generateEvaluationId(generateUuid), at: now().toISOString(), modelVersion: rev.modelVersion, sourceName: q.sourceName,
          sourceBytes: Buffer.byteLength(q.dataset, 'utf8'), recordCount: p.cols.rowCount, ignoredColumns: p.cols.ignoredColumns.slice(0, DRIFT_LIMITS.datasetMaxColumns), summary,
          thresholds: rev.thresholds, minimumSamples: rev.minimumSamples, results }) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      if (r.value.outcome === 'replayed') return { ok: /** @type {const} */ (true), status: 200, evaluation: r.value.evaluation, replayed: true, monitoring: { triggered: false, reason: 'Replayed submission: nothing new was evaluated.' } };
      if (r.value.outcome !== 'created') return { ok: /** @type {const} */ (false), error: failure(r.value), ...(r.value.evaluationId ? { evaluationId: r.value.evaluationId } : {}) };
      // The established QUICKWIN-16 engine turns stored results into alerts (create / keep / clear).
      /** @type {Record<string, any>} */
      let monitoring;
      try { monitoring = onWindowEvaluated ? onWindowEvaluated() : { triggered: false, reason: 'Governance monitoring is not attached.' }; } catch { monitoring = { triggered: false, reason: 'Governance monitoring evaluation could not be started; alerts update at the next evaluation.' }; }
      return { ok: /** @type {const} */ (true), status: 201, evaluation: r.value.evaluation, replayed: false, monitoring };
    },

    /** @param {unknown} systemId @param {URLSearchParams} params */
    listEvaluations(systemId, params) {
      const q = validateEvaluationListQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.driftListEvaluations({ systemId: t.id, configurationId: q.configurationId, limit: q.limit }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok: /** @type {const} */ (true), systemId: t.id, evaluations: r.value.evaluations, total: r.value.total, limit: q.limit };
    },

    /** @param {unknown} systemId @param {unknown} evaluationId */
    evaluationDetail(systemId, evaluationId) {
      if (typeof evaluationId !== 'string' || !EVALUATION_ID_PATTERN.test(evaluationId)) return { ok: /** @type {const} */ (false), error: E.EVALUATION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.driftEvaluationDetail({ systemId: t.id, evaluationId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value.found) return { ok: /** @type {const} */ (false), error: E.EVALUATION_NOT_FOUND };
      return { ok: /** @type {const} */ (true), systemId: t.id, evaluation: r.value.evaluation, baseline: r.value.baseline, configurationRevision: r.value.revision };
    },
  };
}
