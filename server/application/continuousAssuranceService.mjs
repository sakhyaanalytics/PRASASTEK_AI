/**
 * QUICKWIN-26 — unified continuous assurance (application service).
 *
 * Orchestration only:
 *   1. a request is validated (continuousAssuranceContract.mjs); verdicts, scores, verified identities, server state,
 *      source changes and URLs are refused;
 *   2. "Evaluate now" reads the latest QW12 assessments (separate database) and hands the store a pure evaluation
 *      function; the store reads every other source area, evaluates and writes one immutable snapshot inside a single
 *      IMMEDIATE transaction (replay / stale / capacity are decided there);
 *   3. reads assemble stored snapshots, recompute their integrity digest and report live source freshness;
 *   4. comparison is computed from two immutable snapshots of the same scope and check-set version.
 * No source record is written, no monitoring evaluation is triggered, nothing is sent, fetched or scheduled.
 */
import {
  CA_ERROR_CATALOG, CA_BOUNDARY, CA_LIMITATIONS, CA_LIMITS, CA_METHODS, CA_CHECKSET_VERSION, CA_METHOD_VERSION, CHECKS, DOMAINS, SOURCE_AREAS, SOURCE_TYPES, OBSERVATION_CATEGORIES,
  APPLICABILITY_STATES, FRESHNESS_STATES, CHANGE_TYPES, EXPORT_SCHEMA_VERSION, NON_CERTIFICATION_STATEMENT, ID_PATTERNS,
  validateEvaluateRequest, validatePage, validateCompareQuery, validateExportQuery, validateOpenConcernsQuery,
} from '../contracts/continuousAssuranceContract.mjs';
import { evaluateAssurance, assuranceMetrics, domainCoverage, compareSnapshots, assuranceCsv, canonicalJson, CHANGE_EXPLANATIONS } from '../domain/continuousAssurance.mjs';

const E = CA_ERROR_CATALOG;
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);
const common = { boundary: CA_BOUNDARY, nonCertificationStatement: NON_CERTIFICATION_STATEMENT };

/**
 * @typedef {{ code: string, status: number, message: string }} CaError
 * @param {{ store: any, sha256Hex: (text: string) => string, now: () => Date,
 *   latestAssessments: (max: number) => { ok: boolean, bySystem?: Map<string, any> },
 *   findAssessment: (eventId: string) => { ok: boolean, record?: any },
 *   latestAssessment: (systemId: string) => { ok: boolean, record?: any } }} deps
 */
export function createContinuousAssuranceService({ store, sha256Hex, now, latestAssessments, findAssessment, latestAssessment }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @template T @param {() => T} fn @param {CaError} onError */
  const guarded = (fn, onError) => { if (!usable()) return { ok: no, error: E.UNAVAILABLE }; try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  const at = () => now().toISOString();
  /** Per-request memoised QW12 lookup for RISK_ASSESSMENT freshness. */
  const riskLookup = () => {
    /** @type {Map<string, { ok: boolean, token?: string | null }>} */
    const memo = new Map();
    return (/** @type {string} */ eventId) => {
      const hit = memo.get(eventId); if (hit) return hit;
      let out;
      try {
        const f = findAssessment(eventId);
        if (!f.ok) out = { ok: false };
        else if (!f.record) out = { ok: true, token: null };
        else {
          const l = latestAssessment(String(f.record.aiSystemId));
          out = !l.ok ? { ok: false } : { ok: true, token: l.record && l.record.eventId !== eventId ? `superseded-by:${l.record.eventId}` : eventId };
        }
      } catch { out = { ok: false }; }
      memo.set(eventId, out);
      return out;
    };
  };
  /** @param {string} id */
  const snapshot = (id) => guarded(() => store.caSnapshot(id), E.UNAVAILABLE);
  /** @param {any} ev */
  const metricsOf = (ev, /** @type {any[]} */ obs) => assuranceMetrics({ systemsInScope: ev.systemsInScope, systemsEvaluated: ev.systemsEvaluated, areas: ev.areas }, obs);
  /** @param {string} body @param {'json' | 'csv'} format @param {string} fileName */
  const exported = (body, format, fileName) => {
    if (Buffer.byteLength(body, 'utf8') > CA_LIMITS.exportMaxBytes) return { ok: no, error: E.EXPORT_TOO_LARGE };
    return { ok, format, fileName, contentType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8', body, contentSha256: sha256Hex(body) };
  };
  /** Compatibility rules for a direct comparison. @param {string} baseId @param {string} targetId */
  const comparePair = (baseId, targetId) => {
    const b = snapshot(baseId); if (!b.ok) return b;
    const t = snapshot(targetId); if (!t.ok) return t;
    if (!b.value || !t.value) return { ok: no, error: E.NOT_FOUND };
    const base = b.value, target = t.value;
    if (base.evaluation.scope.key !== target.evaluation.scope.key) return { ok: no, error: E.INCOMPATIBLE_SCOPE };
    if (base.evaluation.checksetVersion !== target.evaluation.checksetVersion) return { ok: no, error: E.CHECKSET_MISMATCH };
    if (base.evaluation.health === 'FAILED' || target.evaluation.health === 'FAILED' || base.seq >= target.seq) return { ok: no, error: E.NOT_COMPARABLE };
    return { ok, base, target, comparison: compareSnapshots(base, target) };
  };
  const summaryOf = (/** @type {any} */ ev) => ({ evaluationId: ev.evaluationId, scope: ev.scope, checksetVersion: ev.checksetVersion, evaluatedAt: ev.evaluatedAt, health: ev.health,
    declaredEvaluator: ev.declaredEvaluator, evaluatorIdentity: ev.evaluatorIdentity, observationCount: ev.observationCount, counts: ev.counts, previousEvaluationId: ev.previousEvaluationId,
    contentSha256: ev.contentSha256, immutable: true });

  return {
    boundary: CA_BOUNDARY,

    checks() {
      return { ok, checksetVersion: CA_CHECKSET_VERSION, methodVersion: CA_METHOD_VERSION, checks: CHECKS, domains: DOMAINS, sourceAreas: SOURCE_AREAS, sourceTypes: SOURCE_TYPES,
        categories: OBSERVATION_CATEGORIES, applicabilityStates: APPLICABILITY_STATES, freshnessStates: FRESHNESS_STATES, changeTypes: CHANGE_TYPES, changeExplanations: CHANGE_EXPLANATIONS,
        methods: CA_METHODS, limitations: CA_LIMITATIONS, limits: CA_LIMITS, monitoringIntegration: 'Continuous assurance consumes the existing QW16 monitoring results (48 rules) as source data and adds no monitoring rule.', ...common };
    },

    /** @param {unknown} body */
    evaluate(body) {
      const v = validateEvaluateRequest(body); if (!v.ok) return v;
      const q = v.value;
      if (!usable()) return { ok: no, error: E.UNAVAILABLE };
      if (q.scope.kind === 'AI_SYSTEM') {
        const s = guarded(() => store.caSystem(q.scope.systemId), E.UNAVAILABLE); if (!s.ok) return s;
        if (!s.value) return { ok: no, error: E.SYSTEM_NOT_FOUND };
      }
      const requestedAt = at();
      let risk;
      try { risk = latestAssessments(CA_LIMITS.systemsPerEvaluation * 10); } catch { risk = { ok: false }; }
      const fingerprint = sha256Hex(canonicalJson({ v: 'continuous-assurance-request/1', scope: q.scope, declaredEvaluator: q.declaredEvaluator, note: q.note, expectedLatestEvaluationId: q.expectedLatestEvaluationId }));
      const r = guarded(() => store.caEvaluate({ scope: q.scope, declaredEvaluator: q.declaredEvaluator, note: q.note, expectedLatestEvaluationId: q.expectedLatestEvaluationId,
        submissionKey: q.submissionKey, fingerprint, requestedAt, now: at, risk, sha256Hex, evaluate: (/** @type {any} */ facts) => evaluateAssurance(facts, sha256Hex) }), E.WRITE_FAILED);
      if (!r.ok) return r;
      const o = r.value;
      if (o.outcome === 'submission-conflict') return { ok: no, error: E.SUBMISSION_CONFLICT };
      if (o.outcome === 'stale') return { ok: no, error: E.STALE_EVALUATION, currentLatestEvaluationId: o.currentLatestEvaluationId };
      if (o.outcome === 'system-not-found') return { ok: no, error: E.SYSTEM_NOT_FOUND };
      if (o.outcome === 'capacity') return { ok: no, error: E.CAPACITY };
      const d = guarded(() => store.caEvaluationDetail(o.evaluationId, sha256Hex), E.UNAVAILABLE); if (!d.ok) return d;
      const fresh = o.outcome === 'recorded';
      return { ok, status: fresh ? 201 : 200, replayed: !fresh, evaluationId: o.evaluationId, ...d.value, sourceRecordsChanged: 0,
        note: 'The evaluation read source records only. No alert, incident, action, review, applicability or escalation was changed.', ...common };
    },

    /** @param {URLSearchParams} params */
    listEvaluations(params) {
      const q = validatePage(params, ['scope']); if (!q.ok) return q;
      const r = guarded(() => store.caListEvaluations({ scopeKey: q.value.filters.scope, limit: Math.min(q.value.limit, CA_LIMITS.evaluationsListMax), offset: q.value.offset }), E.UNAVAILABLE);
      if (!r.ok) return r;
      return { ok, items: r.value.items.map(summaryOf), total: r.value.total, ordering: 'Newest first. Stored evaluations are immutable.', ...common };
    },

    /** @param {string} id */
    evaluationDetail(id) {
      if (!ID_PATTERNS.evaluation.test(id)) return { ok: no, error: E.NOT_FOUND };
      const d = guarded(() => store.caEvaluationDetail(id, sha256Hex), E.UNAVAILABLE); if (!d.ok) return d;
      if (!d.value) return { ok: no, error: E.NOT_FOUND };
      const s = snapshot(id); if (!s.ok) return s;
      const obs = /** @type {any} */ (s.value).observations;
      return { ok, ...d.value, metrics: metricsOf(/** @type {any} */ (s.value).evaluation, obs), coverage: domainCoverage(obs), limitations: [...d.value.evaluation.limitations, ...CA_LIMITATIONS], ...common };
    },

    /** @param {string} id @param {URLSearchParams} params */
    observations(id, params) {
      if (!ID_PATTERNS.evaluation.test(id)) return { ok: no, error: E.NOT_FOUND };
      const q = validatePage(params, ['systemId', 'category', 'domain', 'checkId', 'attention']); if (!q.ok) return q;
      const r = guarded(() => store.caObservations(id, q.value, riskLookup()), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      return { ok, evaluationId: id, items: r.value.items, total: r.value.total, limit: q.value.limit, offset: q.value.offset,
        freshnessNote: 'Freshness compares each pinned revision / recorded digest with the source record now. It is not a statement about evidence adequacy.', ...common };
    },

    /** @param {string} id @param {URLSearchParams} params */
    sources(id, params) {
      if (!ID_PATTERNS.evaluation.test(id)) return { ok: no, error: E.NOT_FOUND };
      const q = validatePage(params, ['systemId']); if (!q.ok) return q;
      const r = guarded(() => store.caSources(id, q.value, riskLookup()), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      return { ok, evaluationId: id, items: r.value.items, total: r.value.total, limit: q.value.limit, offset: q.value.offset, ...common };
    },

    /** @param {URLSearchParams} params */
    compare(params) {
      const q = validateCompareQuery(params); if (!q.ok) return q;
      const c = comparePair(q.value.base, q.value.target); if (!c.ok) return c;
      const { base, target, comparison } = /** @type {any} */ (c);
      return { ok, base: summaryOf(base.evaluation), target: summaryOf(target.evaluation), ...comparison, ...common };
    },

    overview() {
      if (!usable()) return { ok: no, error: E.UNAVAILABLE };
      const live = guarded(() => store.caSystemCount(), E.UNAVAILABLE); if (!live.ok) return live;
      const recent = guarded(() => store.caListEvaluations({ scopeKey: null, limit: 10, offset: 0 }), E.UNAVAILABLE); if (!recent.ok) return recent;
      const latestId = guarded(() => store.caLatestOfScope('ENTERPRISE'), E.UNAVAILABLE); if (!latestId.ok) return latestId;
      const base = { ok, registeredSystemsNow: live.value, recentEvaluations: recent.value.items.map(summaryOf), totalEvaluations: recent.value.total, checksetVersion: CA_CHECKSET_VERSION,
        checkCount: CHECKS.length, limitations: CA_LIMITATIONS, methods: CA_METHODS, ...common };
      if (!latestId.value) return { ...base, state: 'NOT_EVALUATED', latestEnterpriseEvaluation: null, metrics: null, coverage: null, changesSincePrevious: null, attention: [],
        message: 'No enterprise assurance evaluation has been recorded. Nothing is known about coverage yet; this is not a healthy state.' };
      const d = guarded(() => store.caEvaluationDetail(latestId.value, sha256Hex), E.UNAVAILABLE); if (!d.ok) return d;
      const s = snapshot(/** @type {string} */ (latestId.value)); if (!s.ok) return s;
      const snap = /** @type {any} */ (s.value);
      const obs = snap.observations;
      /** @type {any} */
      let changes = null;
      if (snap.evaluation.previousEvaluationId) {
        const c = comparePair(snap.evaluation.previousEvaluationId, snap.evaluation.evaluationId);
        changes = c.ok ? { previousEvaluationId: snap.evaluation.previousEvaluationId, comparability: /** @type {any} */ (c).comparison.comparability, byPrimary: /** @type {any} */ (c).comparison.byPrimary,
          comparabilityLimitations: /** @type {any} */ (c).comparison.comparabilityLimitations }
          : { previousEvaluationId: snap.evaluation.previousEvaluationId, comparability: 'NOT_COMPARABLE', reason: /** @type {any} */ (c).error.message };
      }
      const order = ['OPEN_CONCERN', 'GAP_RECORDED', 'REVIEW_REQUIRED', 'SOURCE_UNAVAILABLE'];
      const attention = obs.filter((/** @type {any} */ o) => order.includes(o.category))
        .sort((/** @type {any} */ a, /** @type {any} */ b) => order.indexOf(a.category) - order.indexOf(b.category) || a.ordinal - b.ordinal).slice(0, 25)
        .map((/** @type {any} */ o) => ({ observationId: o.observationId, checkId: o.checkId, domain: o.domain, systemId: o.systemId, subjectType: o.subjectType, subjectId: o.subjectId, category: o.category, condition: o.condition, rationale: o.rationale }));
      return { ...base, state: 'EVALUATED', latestEnterpriseEvaluation: { ...summaryOf(d.value.evaluation), integrity: d.value.integrity, boundarySinceEvaluation: d.value.boundarySinceEvaluation, sourceHealth: d.value.sourceHealth },
        metrics: metricsOf(snap.evaluation, obs), coverage: domainCoverage(obs), changesSincePrevious: changes, attention, attentionTotal: obs.filter((/** @type {any} */ o) => order.includes(o.category)).length };
    },

    /** @param {string} systemId */
    system(systemId) {
      if (!ID_PATTERNS.system.test(systemId)) return { ok: no, error: E.SYSTEM_NOT_FOUND };
      const sys = guarded(() => store.caSystem(systemId), E.UNAVAILABLE); if (!sys.ok) return sys;
      if (!sys.value) return { ok: no, error: E.SYSTEM_NOT_FOUND };
      const evs = guarded(() => store.caEvaluationsForSystem(systemId, 50), E.UNAVAILABLE); if (!evs.ok) return evs;
      const history = evs.value.map(summaryOf);
      const base = { ok, system: { ...sys.value, ownerAuthority: 'QW11 AUTHORITATIVE RECORD (declared, unverified)' }, history, ...common };
      if (!history.length) return { ...base, state: 'NOT_EVALUATED', latestEvaluationId: null, observations: [], counts: null, changesSincePrevious: null,
        message: 'This system has not been included in an assurance evaluation yet. Nothing is known about its assurance coverage.' };
      const latest = history[0];
      const o = guarded(() => store.caObservations(latest.evaluationId, { limit: CA_LIMITS.observationsPerEvaluation, offset: 0, filters: { systemId } }, riskLookup()), E.UNAVAILABLE); if (!o.ok) return o;
      const items = /** @type {any} */ (o.value).items;
      /** @type {Record<string, number>} */
      const counts = Object.fromEntries(OBSERVATION_CATEGORIES.map((c) => [c, items.filter((/** @type {any} */ x) => x.category === c).length]));
      const prev = history.slice(1).find((h) => h.scope.key === latest.scope.key && h.health !== 'FAILED');
      /** @type {any} */
      let changes = null;
      if (prev && latest.health !== 'FAILED') {
        const c = comparePair(prev.evaluationId, latest.evaluationId);
        if (c.ok) {
          const mine = /** @type {any} */ (c).comparison.changes.filter((/** @type {any} */ x) => x.systemId === systemId);
          /** @type {Record<string, number>} */
          const byPrimary = Object.fromEntries(CHANGE_TYPES.map((t) => [t, mine.filter((/** @type {any} */ x) => x.primary === t).length]));
          changes = { previousEvaluationId: prev.evaluationId, comparability: /** @type {any} */ (c).comparison.comparability, byPrimary, changes: mine.filter((/** @type {any} */ x) => x.primary !== 'UNCHANGED') };
        }
      }
      return { ...base, state: 'EVALUATED', latestEvaluationId: latest.evaluationId, latestEvaluation: latest, observations: items, counts, changesSincePrevious: changes };
    },

    /** @param {URLSearchParams} params */
    openConcerns(params) {
      const q = validateOpenConcernsQuery(params); if (!q.ok) return q;
      const r = guarded(() => store.caOpenConcerns(q.value, at().slice(0, 10)), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, asOf: at().slice(0, 10), ...r.value, readOnly: true,
        note: 'Read-only consolidation of matters recorded in their source modules. Nothing here acknowledges, closes or changes them; open the source record to act.', ...common };
    },

    /** @param {string} id @param {URLSearchParams} params */
    exportEvaluation(id, params) {
      if (!ID_PATTERNS.evaluation.test(id)) return { ok: no, error: E.NOT_FOUND };
      const q = validateExportQuery(params); if (!q.ok) return q;
      const { format, kind, systemId } = q.value;
      const d = guarded(() => store.caEvaluationDetail(id, sha256Hex), E.UNAVAILABLE); if (!d.ok) return d;
      if (!d.value) return { ok: no, error: E.NOT_FOUND };
      const s = snapshot(id); if (!s.ok) return s;
      const snap = /** @type {any} */ (s.value);
      const ev = d.value.evaluation;
      const exportedAt = at();
      const look = riskLookup();
      const obs = snap.observations.filter((/** @type {any} */ o) => !systemId || o.systemId === systemId);
      const allRefs = obs.flatMap((/** @type {any} */ o) => o.sources);
      const fr = guarded(() => store.caFreshness(allRefs, look), E.UNAVAILABLE); if (!fr.ok) return fr;
      let k = 0;
      const withFresh = obs.map((/** @type {any} */ o) => ({ ...o, sources: o.sources.map((/** @type {any} */ r) => ({ ...r, freshnessAtExport: /** @type {any} */ (fr.value)[k++].state })) }));
      const meta = { schemaVersion: EXPORT_SCHEMA_VERSION, exportKind: kind, exportedAt, evaluationId: id, scope: ev.scope, checksetVersion: ev.checksetVersion, methodVersion: ev.methodVersion,
        evaluatedAt: ev.evaluatedAt, health: ev.health, declaredEvaluator: ev.declaredEvaluator, evaluatorIdentity: ev.evaluatorIdentity, systemFilter: systemId,
        integrity: { snapshotContentSha256: ev.contentSha256, snapshotIntegrityRecheck: d.value.integrity, exportDigest: 'The SHA-256 of these exact bytes is sent in the X-Continuous-Assurance-Export-Sha256 header.' },
        nonCertificationStatement: NON_CERTIFICATION_STATEMENT, boundary: CA_BOUNDARY, limitations: [...ev.limitations, ...CA_LIMITATIONS] };
      const base = `prasastek-continuous-assurance-${id}-${kind}${systemId ? `-${systemId}` : ''}`;
      const metrics = metricsOf(snap.evaluation, snap.observations), coverage = domainCoverage(snap.observations);
      if (format === 'json') {
        const doc = kind === 'snapshot' ? { ...meta, evaluation: ev, sourceHealth: d.value.sourceHealth, metrics, coverage, checks: CHECKS, methods: CA_METHODS, observations: withFresh }
          : kind === 'summary' ? { ...meta, counts: ev.counts, metrics, coverage, sourceHealth: d.value.sourceHealth }
            : kind === 'observations' ? { ...meta, observations: withFresh }
              : { ...meta, sources: withFresh.flatMap((/** @type {any} */ o) => o.sources.map((/** @type {any} */ r) => ({ observationId: o.observationId, checkId: o.checkId, systemId: o.systemId, category: o.category, ...r }))) };
        return exported(JSON.stringify(doc, null, 2) + '\n', 'json', `${base}.json`);
      }
      const csvMeta = { title: `PRASASTEK AI continuous assurance ${kind} export (${ev.scope.key}, check set ${ev.checksetVersion}, health ${ev.health}, snapshot sha256 ${ev.contentSha256})`,
        generatedAt: exportedAt, evaluationIds: [id], limitations: meta.limitations };
      if (kind === 'summary') {
        const cols = ['record_type', 'key', 'label', 'value', 'count', 'denominator', 'population', 'notes'];
        const rows = [
          ...Object.entries(metrics).map(([key, m]) => ({ record_type: 'METRIC', key, label: key, value: m.value, count: m.count, denominator: m.denominator, population: m.population, notes: /** @type {any} */ (m).notDeterminedReason ?? '' })),
          ...coverage.map((c) => ({ record_type: 'DOMAIN', key: c.domain, label: c.title, value: c.documented.value, count: c.observations, denominator: c.documented.denominator,
            population: `checks ${c.checks.join(' ')}`, notes: Object.entries(c.byCategory).map(([k2, n]) => `${k2}=${n}`).join('; ') })),
          ...d.value.sourceHealth.map((/** @type {any} */ h) => ({ record_type: 'SOURCE_HEALTH', key: h.sourceArea, label: `${h.label} (${h.module})`, value: h.state, count: h.recordsRead, denominator: '', population: '', notes: h.detail ?? '' })),
        ];
        return exported(assuranceCsv(csvMeta, cols, rows), 'csv', `${base}.csv`);
      }
      const cols = ['evaluation_id', 'observation_id', 'check_id', 'check_version', 'domain', 'system_id', 'subject_type', 'subject_id', 'category', 'applicability', 'condition', 'health', 'rationale',
        'source_type', 'source_module', 'source_id', 'revision_token', 'recorded_state', 'recorded_label', 'recorded_at', 'digest', 'digest_kind', 'availability', 'freshness_at_export', 'fingerprint'];
      const rows = withFresh.flatMap((/** @type {any} */ o) => (o.sources.length ? o.sources : [null]).map((/** @type {any} */ r) => ({ evaluation_id: id, observation_id: o.observationId, check_id: o.checkId,
        check_version: o.checkVersion, domain: o.domain, system_id: o.systemId ?? 'ENTERPRISE', subject_type: o.subjectType, subject_id: o.subjectId, category: o.category, applicability: o.applicability,
        condition: o.condition, health: o.health, rationale: kind === 'sources' ? '' : o.rationale, source_type: r?.sourceType, source_module: r?.sourceModule, source_id: r?.sourceId,
        revision_token: r?.revisionToken, recorded_state: r?.recordedState, recorded_label: r?.recordedLabel, recorded_at: r?.recordedAt, digest: r?.digest, digest_kind: r?.digestKind, availability: r?.availability,
        freshness_at_export: r?.freshnessAtExport, fingerprint: o.fingerprint })));
      return exported(assuranceCsv(csvMeta, cols, rows), 'csv', `${base}.csv`);
    },

    /** @param {URLSearchParams} params */
    exportComparison(params) {
      const q = validateCompareQuery(params, true); if (!q.ok) return q;
      const c = comparePair(q.value.base, q.value.target); if (!c.ok) return c;
      const { base, target, comparison } = /** @type {any} */ (c);
      const exportedAt = at();
      const name = `prasastek-continuous-assurance-compare-${q.value.base}-${q.value.target}`;
      if (q.value.format === 'json') {
        return exported(JSON.stringify({ schemaVersion: EXPORT_SCHEMA_VERSION, exportKind: 'comparison', exportedAt, base: summaryOf(base.evaluation), target: summaryOf(target.evaluation), ...comparison,
          nonCertificationStatement: NON_CERTIFICATION_STATEMENT, boundary: CA_BOUNDARY, limitations: CA_LIMITATIONS }, null, 2) + '\n', 'json', `${name}.json`);
      }
      const cols = ['primary_change', 'change_types', 'check_id', 'domain', 'system_id', 'subject_type', 'subject_id', 'base_category', 'target_category', 'base_condition', 'target_condition', 'source_changes', 'explanation'];
      const rows = comparison.changes.map((/** @type {any} */ x) => ({ primary_change: x.primary, change_types: x.changeTypes.join(' '), check_id: x.checkId, domain: x.domain, system_id: x.systemId ?? 'ENTERPRISE',
        subject_type: x.subjectType, subject_id: x.subjectId, base_category: x.base?.category ?? '', target_category: x.target?.category ?? '', base_condition: x.base?.condition ?? '', target_condition: x.target?.condition ?? '',
        source_changes: x.sourceChanges.map((/** @type {any} */ s) => `${s.change} ${s.sourceType} ${s.sourceId ?? ''} ${s.baseToken ?? '-'}→${s.targetToken ?? '-'}`).join('; '), explanation: x.explanation }));
      return exported(assuranceCsv({ title: `PRASASTEK AI continuous assurance comparison (${comparison.comparability})`, generatedAt: exportedAt, evaluationIds: [q.value.base, q.value.target],
        limitations: [...comparison.comparabilityLimitations, comparison.note, ...CA_LIMITATIONS] }, cols, rows), 'csv', `${name}.csv`);
    },
  };
}
