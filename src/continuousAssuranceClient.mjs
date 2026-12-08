/**
 * QUICKWIN-26 — client helpers for unified continuous assurance & enterprise governance traceability.
 *
 * Framework-independent. Every response is shape-validated before it is shown; an inconsistent response is reported as
 * an error and never displayed or repaired — in particular a verdict, score, certification, compliance determination,
 * verified identity, changed source record or a boundary claiming any of these.
 * Wording rules:
 *   - an evaluation is a point-in-time record of recorded governance information, never an audit opinion or certification;
 *   - a condition that is no longer observed is never "remediated", "resolved" or "fixed";
 *   - metrics are "n of d" with their population; missing data is NOT_DETERMINED, never a success;
 *   - a SOURCE_UNAVAILABLE observation or a PARTIAL / FAILED evaluation is never presented as healthy.
 * Untrusted text is returned as plain strings for React text nodes — never HTML.
 */

export const CA_PATH = '/governance/continuous-assurance';
/** @param {'checks' | 'overview' | 'evaluations' | 'compare' | 'systems' | 'open-concerns'} resource @param {string} [id] @param {'observations' | 'sources' | 'export'} [sub] @param {Record<string, string>} [query] */
export const caPath = (resource, id, sub, query) => {
  const q = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v !== undefined && v !== null)).toString() : '';
  return `${CA_PATH}/${resource}${id ? '/' + encodeURIComponent(id) : ''}${sub ? '/' + sub : ''}${q ? '?' + q : ''}`;
};

export const CATEGORY_LABELS = Object.freeze({
  DOCUMENTED: 'Documented (recorded)', GAP_RECORDED: 'Gap recorded', OPEN_CONCERN: 'Open concern', REVIEW_REQUIRED: 'Human review required',
  NOT_APPLICABLE_RECORDED: 'Not applicable (recorded)', NOT_DETERMINED: 'Not determined', SOURCE_UNAVAILABLE: 'Source unavailable — not evaluated',
});
export const APPLICABILITY_LABELS = Object.freeze({
  APPLICABLE_RECORDED: 'Applicable (recorded)', APPLICABLE_NOT_DOCUMENTED: 'Applicable, not documented', NOT_APPLICABLE_RECORDED: 'Not applicable (recorded)',
  APPLICABILITY_NOT_DETERMINED: 'Applicability not determined', SOURCE_UNAVAILABLE: 'Source unavailable', NOT_EVALUATED: 'Not evaluated',
});
export const HEALTH_LABELS = Object.freeze({
  COMPLETE: 'Complete — every planned source was read', PARTIAL: 'Partial — some sources could not be read', FAILED: 'Failed — the evaluation could not run', NOT_EVALUATED: 'Not evaluated',
});
export const AREA_STATE_LABELS = Object.freeze({ AVAILABLE: 'Read', UNAVAILABLE: 'Unavailable', FAILED: 'Read failed' });
export const FRESHNESS_LABELS = Object.freeze({
  CURRENT_AT_EVALUATION: 'Unchanged since evaluation', CHANGED_SINCE_EVALUATION: 'Changed since evaluation', SOURCE_NOT_FOUND: 'Source record not found now',
  SOURCE_UNAVAILABLE: 'Source unavailable now', FRESHNESS_NOT_DETERMINED: 'Freshness not determined',
});
export const DIGEST_KIND_LABELS = Object.freeze({ RECORDED_SHA256_NOT_RECHECKED: 'Recorded SHA-256 (not re-checked here)', NONE: 'No digest recorded' });
export const CHANGE_LABELS = Object.freeze({
  NEWLY_OBSERVED_ISSUE: 'Newly observed issue', ISSUE_STILL_PRESENT: 'Issue still present', CONDITION_NO_LONGER_OBSERVED: 'Condition no longer observed in this evaluation',
  OBSERVATION_STATE_CHANGED: 'Recorded condition changed', SOURCE_REFERENCE_CHANGED: 'Source records changed', EVIDENCE_REVISION_CHANGED: 'Source revision / digest changed',
  APPLICABILITY_CHANGED: 'Applicability basis changed', SOURCE_BECAME_UNAVAILABLE: 'Source became unavailable', SOURCE_AVAILABILITY_RESTORED: 'Source availability restored',
  NEW_OBSERVATION: 'New observation', OBSERVATION_NOT_PRESENT: 'Observation not present', UNCHANGED: 'Unchanged',
});
export const COMPARABILITY_LABELS = Object.freeze({ DIRECTLY_COMPARABLE: 'Directly comparable', LIMITED_SOURCE_UNAVAILABLE: 'Limited — a source was unavailable in one evaluation' });
export const SCOPE_LABELS = Object.freeze({ ENTERPRISE: 'Enterprise', AI_SYSTEM: 'AI system' });
export const DUE_LABELS = Object.freeze({ NOT_SCHEDULED: 'Not scheduled (no date recorded)', PAST_DUE: 'Past recorded date', WITHIN_DUE: 'Within recorded date' });
export const METRIC_LABELS = Object.freeze({
  systemsEvaluated: 'AI systems evaluated', systemsWithOwner: 'Systems with a recorded owner', systemsWithRiskAssessment: 'Systems with a stored risk assessment',
  applicableMappingsWithEvidence: 'Applicable control mappings with available evidence', openConcerns: 'Open concerns', openIncidents: 'Open incidents', openEscalations: 'Open escalations',
  sourcesUnavailable: 'Source areas unavailable', attentionRequired: 'Observations needing human review', notDetermined: 'Not determined',
});
export const METRIC_KEYS = Object.freeze(Object.keys(METRIC_LABELS));

export const BOUNDARY_NOTE = 'Continuous assurance records the governance information PRASASTEK AI could read when an evaluation ran. It is not an audit opinion, certification, compliance or legal determination, readiness statement or safety assurance, and it authorizes nothing.';
export const READ_ONLY_NOTE = 'Evaluating reads source records only. No alert, incident, action, review, applicability record or escalation is changed; open the source record to act.';
export const COMPARISON_NOTE = 'A condition that is no longer observed has not thereby been shown to be remediated. A source revision change alone is not remediation, and an unavailable source is never an improvement.';
export const METRICS_NOTE = 'Factual counts with their populations ("n of d"). No assurance, compliance, maturity or readiness score is computed; where data is insufficient the value is “Not determined”.';
export const FRESHNESS_NOTE = 'Freshness compares the revision pinned at evaluation with the source record now. It says nothing about whether evidence is adequate.';

/** @param {Record<string, string>} labels @param {unknown} v */
export const labelOf = (labels, v) => (typeof v === 'string' && Object.hasOwn(labels, v) ? labels[v] : String(v ?? '—'));

const EVAL_ID = /^CAE-[0-9A-F]{16}$/;
const OBS_ID = /^CAO-[0-9A-F]{16}$/;
const SYSTEM_ID = /^AIS-[0-9A-F]{12}$/;
const CHECK_ID = /^CA-[A-K]-\d{2}$/;
const SHA = /^[0-9a-f]{64}$/;
const DECLARED = 'DECLARED_IDENTITY_UNVERIFIED';
/** Fields that must never appear on an assurance record: QW26 never carries verdicts, scores, certifications or verified identities. */
const FORBIDDEN_KEYS = ['verdict', 'overallStatus', 'passed', 'failed', 'score', 'assuranceScore', 'complianceScore', 'maturityScore', 'readinessScore', 'percentage', 'compliant', 'compliance',
  'certified', 'certification', 'approved', 'approval', 'authorized', 'verified', 'verifiedEvaluator', 'remediated', 'resolved', 'sourceUpdated', 'alertCleared', 'incidentClosed'];
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is string} */
const str = (v) => typeof v === 'string';
const nstr = (/** @type {unknown} */ v) => v === null || typeof v === 'string';
const count = (/** @type {unknown} */ v) => Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0;
const has = (/** @type {Record<string, unknown>} */ o, /** @type {unknown} */ k) => str(k) && Object.hasOwn(o, k);
const noForged = (/** @type {Record<string, any>} */ x) => FORBIDDEN_KEYS.every((k) => !Object.hasOwn(x, k));
const arrOf = (/** @type {unknown} */ v, /** @type {(x: any) => boolean} */ f) => Array.isArray(v) && v.every(f);
const scopeOk = (/** @type {any} */ s) => isObj(s) && ((s.kind === 'ENTERPRISE' && s.systemId === null && s.key === 'ENTERPRISE') || (s.kind === 'AI_SYSTEM' && SYSTEM_ID.test(String(s.systemId)) && s.key === s.systemId));
const countsOk = (/** @type {any} */ c) => isObj(c) && count(c.total) && count(c.attention) && isObj(c.byCategory) && Object.keys(CATEGORY_LABELS).every((k) => count(c.byCategory[k]))
  && Object.values(c.byCategory).reduce((a, b) => a + b, 0) === c.total;

/** Every response carries the assurance boundary unchanged. @param {any} d */
export const boundaryOk = (d) => isObj(d) && isObj(d.boundary) && str(d.nonCertificationStatement) && /not an audit opinion, a certification/.test(d.nonCertificationStatement)
  && d.boundary.overallVerdict === 'NONE' && d.boundary.complianceDetermination === 'NOT_PERFORMED' && d.boundary.certification === 'NOT_PERFORMED' && d.boundary.auditOpinion === 'NOT_PERFORMED'
  && d.boundary.legalDetermination === 'NOT_PERFORMED' && d.boundary.readinessDetermination === 'NOT_PERFORMED' && d.boundary.assuranceScore === 'NOT_COMPUTED'
  && d.boundary.authorizationStatus === 'UNKNOWN' && d.boundary.authorizationEffect === 'NONE' && d.boundary.sourceRecordEffect === 'NONE' && d.boundary.alertEffect === 'NONE'
  && d.boundary.incidentEffect === 'NONE' && d.boundary.actionEffect === 'NONE' && d.boundary.reviewEffect === 'NONE' && d.boundary.applicabilityEffect === 'NONE'
  && d.boundary.escalationEffect === 'NONE' && d.boundary.remediation === 'NONE' && d.boundary.controlExecution === 'NONE' && d.boundary.externalNotification === 'NONE'
  && d.boundary.remoteFetching === 'NONE' && d.boundary.backgroundScheduling === 'NONE' && d.boundary.identity === DECLARED;

/** "n of d" with a population, or NOT_DETERMINED — never a percentage or a score. @param {any} m */
export const isMetric = (m) => isObj(m) && count(m.count) && count(m.denominator) && m.count <= m.denominator && str(m.population) && noForged(m)
  && (m.value === 'NOT_DETERMINED' ? (m.denominator === 0 || str(m.notDeterminedReason)) : m.denominator > 0 && !('notDeterminedReason' in m) && m.value === `${m.count} of ${m.denominator}`);
/** @param {any} r */
export const isSourceRef = (r) => isObj(r) && str(r.sourceType) && nstr(r.sourceId) && nstr(r.revisionToken) && nstr(r.recordedState) && nstr(r.recordedAt)
  && (r.digest === null || SHA.test(String(r.digest))) && has(DIGEST_KIND_LABELS, r.digestKind) && (r.digestKind === 'NONE') === (r.digest === null)
  && has(AREA_STATE_LABELS, r.availability) && (r.freshness === undefined || has(FRESHNESS_LABELS, r.freshness)) && noForged(r);
/** @param {any} o */
export const isObservation = (o) => isObj(o) && OBS_ID.test(String(o.observationId)) && CHECK_ID.test(String(o.checkId)) && str(o.domain) && (o.systemId === null || SYSTEM_ID.test(String(o.systemId)))
  && str(o.subjectType) && nstr(o.subjectId) && has(CATEGORY_LABELS, o.category) && has(APPLICABILITY_LABELS, o.applicability) && str(o.condition) && str(o.rationale)
  && arrOf(o.limitations, str) && (o.health === 'SOURCE_UNAVAILABLE') === (o.category === 'SOURCE_UNAVAILABLE') && (o.health === 'EVALUATED' || o.health === 'SOURCE_UNAVAILABLE')
  && arrOf(o.sources, isSourceRef) && o.sources.length > 0 && SHA.test(String(o.identityKey)) && SHA.test(String(o.fingerprint)) && noForged(o);
/** @param {any} e */
export const isEvaluationSummary = (e) => isObj(e) && EVAL_ID.test(String(e.evaluationId)) && scopeOk(e.scope) && str(e.checksetVersion) && str(e.evaluatedAt) && has(HEALTH_LABELS, e.health)
  && e.health !== 'NOT_EVALUATED' && str(e.declaredEvaluator) && e.evaluatorIdentity === DECLARED && count(e.observationCount) && countsOk(e.counts) && e.counts.total === e.observationCount
  && (e.previousEvaluationId === null || EVAL_ID.test(String(e.previousEvaluationId))) && SHA.test(String(e.contentSha256)) && e.immutable === true && noForged(e);
/** @param {any} h */
const isSourceHealth = (h) => isObj(h) && str(h.sourceArea) && str(h.module) && str(h.label) && has(AREA_STATE_LABELS, h.state) && count(h.recordsRead) && nstr(h.detail);
/** A complete evaluation is never reported while a source area could not be read. @param {any} ev @param {any[]} health */
const healthConsistent = (ev, health) => (ev.health === 'COMPLETE' ? health.every((h) => h.state === 'AVAILABLE') && ev.counts.byCategory.SOURCE_UNAVAILABLE === 0 : true)
  && (ev.health === 'FAILED' ? health.some((h) => h.sourceArea === 'REGISTRY' && h.state !== 'AVAILABLE') : true);
/** @param {any} i */
const integrityOk = (i) => isObj(i) && SHA.test(String(i.storedSha256)) && SHA.test(String(i.recomputedSha256)) && i.matches === (i.storedSha256 === i.recomputedSha256);
/** @param {any} c */
const isCoverage = (c) => isObj(c) && str(c.domain) && str(c.title) && arrOf(c.checks, str) && count(c.observations) && count(c.attention) && isObj(c.byCategory) && isMetric(c.documented);
/** @param {any} m */
const metricsOk = (m) => isObj(m) && METRIC_KEYS.every((k) => isMetric(m[k])) && noForged(m);
/** @param {any} x */
export const isChange = (x) => isObj(x) && SHA.test(String(x.identityKey)) && CHECK_ID.test(String(x.checkId)) && has(CHANGE_LABELS, x.primary) && arrOf(x.changeTypes, (t) => has(CHANGE_LABELS, t))
  && x.changeTypes[0] === x.primary && str(x.explanation) && (x.base !== null || x.target !== null) && Array.isArray(x.sourceChanges) && noForged(x)
  && !/\b(resolved|fixed)\b/i.test(x.explanation) && (!/remediat/i.test(x.explanation) || /not (?:a determination that the matter was remediated|remediation)/i.test(x.explanation))
  && (x.primary !== 'CONDITION_NO_LONGER_OBSERVED' || /^Condition no longer observed in this evaluation/.test(x.explanation));
/** @param {any} c */
export const isConcern = (c) => isObj(c) && str(c.module) && str(c.recordType) && str(c.recordId) && (c.systemId === null || SYSTEM_ID.test(String(c.systemId))) && str(c.title) && str(c.recordedState)
  && has(DUE_LABELS, c.dueState) && (c.dueDate !== null || c.dueState === 'NOT_SCHEDULED') && isObj(c.link) && ['monitoring', 'registered', 'operating'].includes(c.link.target) && noForged(c);

/** Human-readable message for a failed request (never a fabricated success). @param {any} o @param {string} what */
export function failureMessage(o, what) {
  if (o.kind === 'network') return `The local API could not be reached, so ${what} could not be loaded or saved.`;
  if (o.kind === 'http') return isObj(o.data) && str(o.data.error) ? o.data.error : `The local API rejected the request (HTTP ${o.status}).`;
  if (o.kind === 'parse') return 'The local API returned a response that could not be read.';
  return `The local API returned ${what} in an unexpected shape, so nothing was shown.`;
}
/** @param {string} what */
const bad = (what) => ({ ok: /** @type {const} */ (false), message: `The local API returned ${what} in an unexpected shape, so nothing was shown.`, code: null, fieldErrors: null, currentLatestEvaluationId: null });
/** @param {any} o @param {string} what */
const failed = (o, what) => {
  const d = o.kind === 'http' && isObj(o.data) ? o.data : null;
  return { ok: /** @type {const} */ (false), message: failureMessage(o, what), code: d && str(d.code) ? d.code : null, fieldErrors: d && isObj(d.fieldErrors) ? d.fieldErrors : null,
    currentLatestEvaluationId: d && (d.currentLatestEvaluationId === null || EVAL_ID.test(String(d.currentLatestEvaluationId))) ? d.currentLatestEvaluationId ?? null : null };
};
/** @template T @param {T} result */
const good = (result) => ({ ok: /** @type {const} */ (true), result });
/** @param {any} o @param {string} what @param {(d: any) => boolean} check */
const classify = (o, what, check) => { if (!o.ok) return failed(o, what); return isObj(o.data) && boundaryOk(o.data) && check(o.data) ? good(o.data) : bad(what); };

/** @param {any} o */
export const classifyChecksOutcome = (o) => classify(o, 'the assurance check catalog', (d) => str(d.checksetVersion) && arrOf(d.checks, (c) => isObj(c) && CHECK_ID.test(String(c.checkId))
  && str(c.title) && str(c.description) && str(c.applicability) && str(c.evaluationLogic) && arrOf(c.requiredSources, str) && arrOf(c.limitations, str) && Number.isSafeInteger(c.version) && noForged(c))
  && isObj(d.domains) && isObj(d.sourceAreas) && isObj(d.methods) && Object.values(d.methods).every(str) && arrOf(d.limitations, str));
/** @param {any} o */
export const classifyOverviewOutcome = (o) => classify(o, 'the assurance overview', (d) => count(d.registeredSystemsNow) && arrOf(d.recentEvaluations, isEvaluationSummary) && count(d.totalEvaluations)
  && count(d.checkCount) && arrOf(d.limitations, str) && (d.state === 'NOT_EVALUATED'
    ? d.latestEnterpriseEvaluation === null && d.metrics === null && d.coverage === null && str(d.message)
    : d.state === 'EVALUATED' && isEvaluationSummary(d.latestEnterpriseEvaluation) && d.latestEnterpriseEvaluation.scope.kind === 'ENTERPRISE' && integrityOk(d.latestEnterpriseEvaluation.integrity)
      && arrOf(d.latestEnterpriseEvaluation.sourceHealth, isSourceHealth) && healthConsistent(d.latestEnterpriseEvaluation, d.latestEnterpriseEvaluation.sourceHealth)
      && metricsOk(d.metrics) && arrOf(d.coverage, isCoverage) && arrOf(d.attention, (a) => isObj(a) && OBS_ID.test(String(a.observationId)) && has(CATEGORY_LABELS, a.category) && str(a.rationale))
      && count(d.attentionTotal) && (d.changesSincePrevious === null || (isObj(d.changesSincePrevious) && EVAL_ID.test(String(d.changesSincePrevious.previousEvaluationId))))));
/** @param {any} o */
export const classifyEvaluationListOutcome = (o) => classify(o, 'the evaluation history', (d) => arrOf(d.items, isEvaluationSummary) && count(d.total) && d.items.length <= d.total
  && d.items.every((/** @type {any} */ e, /** @type {number} */ i) => i === 0 || e.evaluatedAt <= d.items[i - 1].evaluatedAt));
/** @param {any} o @param {string} id */
export const classifyEvaluationDetailOutcome = (o, id) => classify(o, 'the evaluation', (d) => isObj(d.evaluation) && d.evaluation.evaluationId === id && isEvaluationSummary(d.evaluation)
  && arrOf(d.sourceHealth, isSourceHealth) && healthConsistent(d.evaluation, d.sourceHealth) && integrityOk(d.integrity) && metricsOk(d.metrics) && arrOf(d.coverage, isCoverage)
  && arrOf(d.limitations, str) && (d.evaluation.health === 'COMPLETE' || d.limitations.length > 0) && isObj(d.boundarySinceEvaluation));
/** @param {any} o */
export const classifyEvaluateOutcome = (o) => classify(o, 'the new evaluation', (d) => typeof d.replayed === 'boolean' && EVAL_ID.test(String(d.evaluationId)) && isObj(d.evaluation)
  && d.evaluation.evaluationId === d.evaluationId && isEvaluationSummary(d.evaluation) && integrityOk(d.integrity) && d.sourceRecordsChanged === 0 && arrOf(d.sourceHealth, isSourceHealth)
  && healthConsistent(d.evaluation, d.sourceHealth));
/** @param {any} o @param {string} id */
export const classifyObservationsOutcome = (o, id) => classify(o, 'the observations', (d) => d.evaluationId === id && arrOf(d.items, isObservation) && count(d.total) && d.items.length <= d.total
  && d.items.every((/** @type {any} */ x) => x.sources.every((/** @type {any} */ s) => has(FRESHNESS_LABELS, s.freshness))));
/** @param {any} o @param {string} id */
export const classifySourcesOutcome = (o, id) => classify(o, 'the source references', (d) => d.evaluationId === id && arrOf(d.items, (s) => isSourceRef(s) && OBS_ID.test(String(s.observationId)) && has(FRESHNESS_LABELS, s.freshness))
  && count(d.total) && d.items.length <= d.total);
/** @param {any} o @param {string} base @param {string} target */
export const classifyCompareOutcome = (o, base, target) => classify(o, 'the comparison', (d) => isEvaluationSummary(d.base) && isEvaluationSummary(d.target) && d.base.evaluationId === base
  && d.target.evaluationId === target && d.base.scope.key === d.target.scope.key && d.base.checksetVersion === d.target.checksetVersion && has(COMPARABILITY_LABELS, d.comparability)
  && arrOf(d.comparabilityLimitations, str) && (d.comparability === 'DIRECTLY_COMPARABLE') === (d.comparabilityLimitations.length === 0) && arrOf(d.changes, isChange)
  && isObj(d.byPrimary) && Object.keys(CHANGE_LABELS).every((k) => count(d.byPrimary[k])) && Object.values(d.byPrimary).reduce((a, b) => a + b, 0) === d.changes.length && str(d.note));
/** @param {any} o @param {string} systemId */
export const classifySystemOutcome = (o, systemId) => classify(o, 'the system assurance view', (d) => isObj(d.system) && d.system.systemId === systemId && str(d.system.owner)
  && arrOf(d.history, isEvaluationSummary) && (d.state === 'NOT_EVALUATED'
    ? d.history.length === 0 && d.latestEvaluationId === null && Array.isArray(d.observations) && d.observations.length === 0 && str(d.message)
    : d.state === 'EVALUATED' && d.history.length > 0 && d.latestEvaluationId === d.history[0].evaluationId && arrOf(d.observations, (x) => isObservation(x) && x.systemId === systemId)
      && isObj(d.counts) && (d.changesSincePrevious === null || (isObj(d.changesSincePrevious) && arrOf(d.changesSincePrevious.changes, isChange)))));
/** @param {any} o */
export const classifyOpenConcernsOutcome = (o) => classify(o, 'the open concerns', (d) => d.readOnly === true && str(d.asOf) && arrOf(d.items, isConcern) && d.total === d.items.length
  && isObj(d.byModule) && arrOf(d.truncated, str));

// ---- export download -------------------------------------------------------------------------------------
/** @param {ArrayBuffer} buf */
async function sha256Hex(buf) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const h = new Uint8Array(await subtle.digest('SHA-256', buf));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/**
 * Download an assurance export. It must be an attachment whose X-Continuous-Assurance-Export-Sha256 header equals the
 * SHA-256 of the exact bytes received; a mismatch is refused and never saved.
 * @param {string} path @param {{ fetch?: typeof fetch, apiBaseUrl?: string }} [deps]
 */
export async function downloadCaExport(path, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const base = deps.apiBaseUrl ?? (/** @type {any} */ (import.meta).env?.VITE_API_BASE || '');
  let res;
  try { res = await fetchImpl(base + '/api' + path, { method: 'GET' }); } catch { return { ok: /** @type {const} */ (false), message: 'The local API could not be reached. Nothing was exported.' }; }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    return { ok: /** @type {const} */ (false), message: isObj(data) && str(data.error) ? data.error : `The export was refused (HTTP ${res.status}).` };
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const digest = res.headers.get('x-continuous-assurance-export-sha256') ?? '';
  if (!/^attachment;/i.test(disposition) || !SHA.test(digest)) return { ok: /** @type {const} */ (false), message: 'The export response was not a verified attachment, so it was not saved.' };
  let bytes;
  try { bytes = await res.arrayBuffer(); } catch { return { ok: /** @type {const} */ (false), message: 'The export was interrupted.' }; }
  const actual = await sha256Hex(bytes);
  if (actual !== null && actual !== digest) return { ok: /** @type {const} */ (false), message: 'The export content did not match its SHA-256 header, so it was not saved.' };
  const m = /filename="([^"]+)"/.exec(disposition);
  return { ok: /** @type {const} */ (true), bytes, fileName: m ? m[1] : 'continuous-assurance-export', mediaType: (res.headers.get('content-type') ?? '').split(';')[0], contentSha256: digest, digestChecked: actual !== null };
}

// ---- presentation ------------------------------------------------------------------------------------------
/** @param {string} c @returns {'ok' | 'warn' | 'bad' | 'muted'} */
export const categoryTone = (c) => (c === 'DOCUMENTED' ? 'ok' : c === 'OPEN_CONCERN' || c === 'SOURCE_UNAVAILABLE' ? 'bad' : c === 'GAP_RECORDED' || c === 'REVIEW_REQUIRED' ? 'warn' : 'muted');
/** @param {string} h @returns {'ok' | 'warn' | 'bad' | 'muted'} */
export const healthTone = (h) => (h === 'COMPLETE' ? 'ok' : h === 'PARTIAL' ? 'warn' : h === 'FAILED' ? 'bad' : 'muted');
/** @param {string} f @returns {'ok' | 'warn' | 'bad' | 'muted'} */
export const freshnessTone = (f) => (f === 'CURRENT_AT_EVALUATION' ? 'ok' : f === 'CHANGED_SINCE_EVALUATION' ? 'warn' : f === 'FRESHNESS_NOT_DETERMINED' ? 'muted' : 'bad');
/** @param {string} c @returns {'ok' | 'warn' | 'bad' | 'muted'} */
export const changeTone = (c) => (c === 'NEWLY_OBSERVED_ISSUE' || c === 'SOURCE_BECAME_UNAVAILABLE' ? 'bad' : c === 'ISSUE_STILL_PRESENT' || c === 'OBSERVATION_STATE_CHANGED' ? 'warn' : c === 'UNCHANGED' ? 'muted' : 'muted');
/** @param {{ value: string, notDeterminedReason?: string }} m */
export const metricText = (m) => (m.value === 'NOT_DETERMINED' ? `Not determined${m.notDeterminedReason ? ` — ${m.notDeterminedReason}` : ''}` : m.value);
/** @param {{ kind: string, systemId: string | null }} s @param {Record<string, string>} [names] */
export const scopeText = (s, names = {}) => (s.kind === 'ENTERPRISE' ? 'Enterprise (all registered AI systems)' : `AI system ${names[String(s.systemId)] ? `${names[String(s.systemId)]} (${s.systemId})` : s.systemId}`);

// ---- deep links to the authoritative source workflow ---------------------------------------------------------------
/** Source area → existing AI Registry detail section (the same sections monitoring alerts open). */
export const AREA_SECTIONS = Object.freeze({
  REGISTRY: 'system', RISK_HISTORY: 'assessment', CONTROL_MAPPINGS: 'controls', EVIDENCE: 'evidence', GOVERNANCE_REVIEWS: 'reviews', DRIFT: 'drift', PERFORMANCE: 'performance',
  LLM_RAG: 'llmRag', AGENT_RUNTIME: 'agentRuntime', LINEAGE: 'aiLineage', THIRD_PARTY: 'thirdPartyRisk', REGULATORY: 'regulatoryCrosswalk', INCIDENTS: 'incidents',
});
/**
 * Where a pinned source record is managed. Returns null when there is nothing to open (an unavailable source area, or a
 * system-bound record without a system). Opening a link never changes the record.
 * @param {{ sourceArea: string | null, sourceId: string | null, sourceSystemId: string | null, sourceType: string }} ref @param {string | null} observationSystemId
 * @returns {{ target: 'registered' | 'monitoring' | 'operating', systemId: string | null, section: string | null, recordId: string | null } | null}
 */
export function sourceLink(ref, observationSystemId) {
  if (!ref || ref.sourceType === 'SOURCE_AREA' || !ref.sourceArea) return null;
  const systemId = ref.sourceSystemId ?? observationSystemId ?? null;
  if (ref.sourceArea === 'OPERATING_MODEL') return { target: 'operating', systemId, section: null, recordId: ref.sourceId };
  if (ref.sourceArea === 'MONITORING') return { target: 'monitoring', systemId, section: null, recordId: ref.sourceId };
  const section = /** @type {Record<string, string>} */ (AREA_SECTIONS)[ref.sourceArea];
  if (!section || !systemId || !SYSTEM_ID.test(systemId)) return null;
  return { target: 'registered', systemId, section, recordId: ref.sourceId };
}
/** @param {{ target: string, section: string | null }} link */
export const linkText = (link) => (link.target === 'operating' ? 'Open in Operating Model' : link.target === 'monitoring' ? 'Open in Monitoring' : link.section === 'system' ? 'Open AI Registry record' : 'Open source record');
