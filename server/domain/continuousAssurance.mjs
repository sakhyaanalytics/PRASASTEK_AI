/**
 * QUICKWIN-26 — pure continuous assurance domain logic (no I/O, no SDK imports).
 *
 *   - every check reads recorded facts supplied by the adapter and returns observations; nothing is decided that the
 *     source module did not record (risk decisions, review outcomes, applicability and incident states are copied);
 *   - an unavailable source yields SOURCE_UNAVAILABLE for every check that needs it — never a healthy observation;
 *   - applicability is "recorded" only when a recorded fact establishes it; otherwise NOT_DETERMINED;
 *   - observations are ordered deterministically and identified by (check, system, subject) so snapshots compare;
 *   - metrics are "n of d" with their population; a metric with no population or an unavailable source is NOT_DETERMINED;
 *   - comparison never calls a disappeared condition remediated.
 * Nothing here scores, certifies, authorizes or determines compliance.
 */
import { canonicalJson } from './aiLineage.mjs';
import {
  CHECKS, CHECK_IDS, SOURCE_TYPES, SOURCE_AREAS, SOURCE_AREA_KEYS, ATTENTION_CATEGORIES, OBSERVATION_CATEGORIES, DOMAINS, CHANGE_TYPES, NON_CERTIFICATION_STATEMENT,
} from '../contracts/continuousAssuranceContract.mjs';

export { canonicalJson };
const CHECK_BY_ID = new Map(CHECKS.map((c) => [c.checkId, c]));
const inList = (/** @type {readonly string[]} */ list, /** @type {unknown} */ v) => list.includes(String(v));
const checkOrder = (/** @type {string} */ id) => CHECK_IDS.indexOf(id);
const cmp = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);
export const isAttention = (/** @type {string} */ category) => ATTENTION_CATEGORIES.includes(category);

/** UTC date-only due state: a missing date is NOT_SCHEDULED, never overdue. @param {string | null} date @param {string} asOf */
export const dueState = (date, asOf) => (!date ? 'NOT_SCHEDULED' : date < asOf ? 'PAST_DUE' : 'WITHIN_DUE');

/**
 * A pinned source reference. Only identifiers, recorded state and recorded digests are kept — never source bytes.
 * @param {string} sourceType @param {{ id?: string | null, systemId?: string | null, token?: string | null, state?: string | null, label?: string | null, at?: string | null, digest?: string | null, availability?: string }} r
 */
export function ref(sourceType, r) {
  const t = /** @type {any} */ (SOURCE_TYPES)[sourceType];
  if (!t) throw new Error(`unknown source type ${sourceType}`);
  const digest = r.digest && /^[0-9a-f]{64}$/.test(r.digest) ? r.digest : null;
  return {
    sourceType, sourceArea: t.area, sourceModule: t.area ? /** @type {any} */ (SOURCE_AREAS)[t.area].module : null, sourceId: r.id ?? null, sourceSystemId: r.systemId ?? null,
    revisionToken: r.token ?? null, recordedState: r.state ?? null, recordedLabel: r.label ?? null, recordedAt: r.at ?? null, digest, digestKind: digest ? 'RECORDED_SHA256_NOT_RECHECKED' : 'NONE',
    availability: r.availability ?? 'AVAILABLE',
  };
}
/** @param {string} area */
const areaRef = (area) => ({ sourceType: 'SOURCE_AREA', sourceArea: area, sourceModule: /** @type {any} */ (SOURCE_AREAS)[area].module, sourceId: null, sourceSystemId: null, revisionToken: null,
  recordedState: null, recordedLabel: /** @type {any} */ (SOURCE_AREAS)[area].label, recordedAt: null, digest: null, digestKind: 'NONE', availability: 'UNAVAILABLE' });

/**
 * Identity (stable across evaluations) and fingerprint (changes with the observed condition or pinned sources).
 * @param {(text: string) => string} sha256Hex @param {Record<string, any>} o
 */
export function identify(sha256Hex, o) {
  const identityKey = sha256Hex(canonicalJson(['continuous-assurance-identity/1', o.checkId, o.systemId ?? 'ENTERPRISE', o.subjectType, o.subjectId ?? '-']));
  const fingerprint = sha256Hex(canonicalJson({ v: 'continuous-assurance-fingerprint/1', checkId: o.checkId, checkVersion: o.checkVersion, systemId: o.systemId, subjectType: o.subjectType,
    subjectId: o.subjectId, category: o.category, applicability: o.applicability, condition: o.condition, health: o.health,
    sources: o.sources.map((/** @type {any} */ s) => [s.sourceType, s.sourceId, s.revisionToken, s.recordedState, s.digest, s.availability]) }));
  return { identityKey, fingerprint };
}

/**
 * Evaluate the planned checks for a scope.
 * @param {{
 *   scope: { kind: 'ENTERPRISE' | 'AI_SYSTEM', systemId: string | null },
 *   areas: Record<string, { state: 'AVAILABLE' | 'UNAVAILABLE' | 'FAILED', recordsRead?: number, detail?: string }>,
 *   systems: Array<Record<string, any>>, enterprise: { escalations: any[], actions: any[] } | null, monitoringRun: Record<string, any> | null,
 *   operatingModelConfigured: boolean, asOf: string, truncated: string[], systemsInScope: number,
 * }} facts
 * @param {(text: string) => string} sha256Hex
 */
export function evaluateAssurance(facts, sha256Hex) {
  const { areas, asOf } = facts;
  const up = (/** @type {string} */ a) => areas[a]?.state === 'AVAILABLE';
  /** @type {Array<Record<string, any>>} */
  const out = [];
  /**
   * @param {string} checkId @param {string | null} systemId @param {Record<string, any>} o
   */
  const add = (checkId, systemId, o) => {
    const c = /** @type {any} */ (CHECK_BY_ID.get(checkId));
    const obs = { checkId, checkVersion: c.version, domain: c.domain, systemId, subjectType: o.subjectType, subjectId: o.subjectId ?? null, category: o.category, applicability: o.applicability,
      condition: o.condition, rationale: o.rationale, limitations: [...c.limitations, ...(o.limitations ?? [])], health: o.category === 'SOURCE_UNAVAILABLE' ? 'SOURCE_UNAVAILABLE' : 'EVALUATED',
      sources: o.sources };
    out.push({ ...obs, ...identify(sha256Hex, obs) });
  };
  /** One SOURCE_UNAVAILABLE observation when a required area is not readable. Returns true when the check must stop. @param {string} checkId @param {string | null} systemId */
  const blocked = (checkId, systemId) => {
    const c = /** @type {any} */ (CHECK_BY_ID.get(checkId));
    const missing = c.requiredSources.filter((/** @type {string} */ a) => !up(a));
    if (!missing.length) return false;
    add(checkId, systemId, { subjectType: 'SOURCE_AREA', subjectId: missing.join('+'), category: 'SOURCE_UNAVAILABLE', applicability: 'SOURCE_UNAVAILABLE', condition: 'SOURCE_UNAVAILABLE',
      rationale: `The check could not run because ${missing.map((/** @type {string} */ a) => `${/** @type {any} */ (SOURCE_AREAS)[a].label} (${/** @type {any} */ (SOURCE_AREAS)[a].module})`).join(' and ')} could not be read. This is not a healthy result.`,
      sources: missing.map(areaRef) });
    return true;
  };
  const cap = (/** @type {any[]} */ list) => list; // bounding happens in the adapter; truncation is recorded in facts.truncated

  for (const f of facts.systems) {
    const s = f.system;
    const sid = s.systemId;
    const sysRef = ref('AI_SYSTEM', { id: sid, systemId: sid, token: s.token, state: s.lifecycleStage, label: `${s.name} (QW11 owner: ${s.owner})`, at: s.registeredAt });
    const retiredNote = s.lifecycleStage === 'RETIRED' ? ' The system is recorded as RETIRED.' : '';

    // A-01 owner
    if (!blocked('CA-A-01', sid)) {
      const has = typeof s.owner === 'string' && s.owner.trim().length > 0;
      add('CA-A-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: has ? 'DOCUMENTED' : 'GAP_RECORDED', applicability: 'APPLICABLE_RECORDED', condition: has ? 'OWNER_RECORDED' : 'OWNER_MISSING',
        rationale: (has ? `QW11 records the owner "${s.owner}" (declared, unverified).` : 'No owner is recorded on the QW11 registry record.') + retiredNote, sources: [sysRef] });
    }
    // B-01 / B-02 risk assessment
    const risk = f.risk?.latest ?? null;
    const riskRef = risk ? ref('RISK_ASSESSMENT', { id: risk.eventId, systemId: sid, token: risk.eventId, state: risk.decision, label: `QW12 decision ${risk.decision} (policy ${risk.policyVersion})`, at: risk.recordedAt }) : null;
    if (!blocked('CA-B-01', sid)) {
      add('CA-B-01', sid, risk
        ? { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: 'ASSESSMENT_RECORDED',
          rationale: `A QW12 risk assessment is stored (recorded ${risk.recordedAt}, decision ${risk.decision} — the recorded decision is shown, not re-decided; authorization remains UNKNOWN).`, sources: [sysRef, /** @type {any} */ (riskRef)] }
        : { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: 'NO_ASSESSMENT',
          rationale: 'No QW12 risk assessment is stored for this registered system.', sources: [sysRef] });
    }
    if (!blocked('CA-B-02', sid)) {
      if (!risk) add('CA-B-02', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NO_ASSESSMENT',
        rationale: 'Currency cannot be determined because no risk assessment is stored.', sources: [sysRef] });
      else {
        const same = risk.systemRevision === s.revision;
        add('CA-B-02', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: same ? 'DOCUMENTED' : 'REVIEW_REQUIRED', applicability: 'APPLICABLE_RECORDED', condition: same ? 'ASSESSED_REVISION_CURRENT' : 'SYSTEM_CHANGED_AFTER_ASSESSMENT',
          rationale: same ? `The latest assessment captured system revision ${risk.systemRevision}, which is the current QW11 revision.`
            : `The latest assessment captured system revision ${risk.systemRevision}; the QW11 record is now at revision ${s.revision}. A human should decide whether reassessment is needed (materiality is not determined here).`,
          sources: [sysRef, /** @type {any} */ (riskRef)] });
      }
    }
    // C-01 control mappings
    const mappings = cap(f.mappings ?? []);
    const mapRef = (/** @type {any} */ m) => ref('CONTROL_MAPPING', { id: m.mappingId, systemId: sid, token: m.token, state: `${m.applicability} / ${m.implementationStatus}`, label: `${m.controlId} mapping`, at: m.updatedAt });
    if (!blocked('CA-C-01', sid)) {
      const applicable = mappings.filter((m) => m.applicability === 'APPLICABLE');
      const notApplicable = mappings.filter((m) => m.applicability === 'NOT_APPLICABLE');
      if (!risk && !mappings.length) add('CA-C-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NOT_ASSESSED',
        rationale: 'No risk assessment is stored, so whether control mappings are expected is not determined.', sources: [sysRef] });
      else if (applicable.length) add('CA-C-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: 'APPLICABLE_MAPPINGS_RECORDED',
        rationale: `${applicable.length} control mapping(s) are recorded APPLICABLE (${mappings.length} mapping(s) in total). Implementation status is assessor-declared and not verified.`, sources: [sysRef, ...mappings.map(mapRef)] });
      else if (mappings.length && notApplicable.length === mappings.length) add('CA-C-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_APPLICABLE_RECORDED', applicability: 'NOT_APPLICABLE_RECORDED', condition: 'ALL_MAPPINGS_NOT_APPLICABLE',
        rationale: `All ${mappings.length} recorded mapping(s) are NOT_APPLICABLE with a recorded rationale.`, sources: [sysRef, ...mappings.map(mapRef)] });
      else if (mappings.length) add('CA-C-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'MAPPINGS_UNDETERMINED',
        rationale: `${mappings.length} mapping(s) are recorded but none is APPLICABLE; ${mappings.length - notApplicable.length} remain UNDETERMINED.`, sources: [sysRef, ...mappings.map(mapRef)] });
      else add('CA-C-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: 'NO_MAPPINGS',
        rationale: 'A risk assessment is stored but no control mapping is recorded for this system.', sources: [sysRef, /** @type {any} */ (riskRef)] });
    }
    // C-02 evidence per applicable mapping
    if (!blocked('CA-C-02', sid)) {
      for (const m of mappings.filter((x) => x.applicability === 'APPLICABLE')) {
        const ev = /** @type {any[]} */ (f.evidence ?? []).filter((e) => e.mappingId === m.mappingId);
        const evRefs = ev.map((/** @type {any} */ e) => ref('EVIDENCE', { id: e.evidenceId, systemId: sid, token: e.token, state: e.status + (e.integrity ? ` / integrity ${e.integrity.result}` : ''), label: e.title, at: e.submittedAt, digest: e.sha256 }));
        const available = ev.filter((e) => e.status === 'SUBMITTED');
        const broken = available.filter((e) => e.integrity && e.integrity.result !== 'MATCHED');
        if (broken.length) add('CA-C-02', sid, { subjectType: 'CONTROL_MAPPING', subjectId: m.mappingId, category: 'OPEN_CONCERN', applicability: 'APPLICABLE_RECORDED', condition: 'EVIDENCE_INTEGRITY_CONCERN',
          rationale: `The latest QW14 integrity check of ${broken.length} linked evidence record(s) reported ${[...new Set(broken.map((e) => e.integrity.result))].join(', ')} for control ${m.controlId}.`, sources: [mapRef(m), ...evRefs] });
        else if (available.length) add('CA-C-02', sid, { subjectType: 'CONTROL_MAPPING', subjectId: m.mappingId, category: 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: 'EVIDENCE_AVAILABLE',
          rationale: `${available.length} submitted evidence record(s) are linked to control ${m.controlId}. Recorded SHA-256 digests are shown; adequacy is not assessed.`, sources: [mapRef(m), ...evRefs] });
        else add('CA-C-02', sid, { subjectType: 'CONTROL_MAPPING', subjectId: m.mappingId, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: ev.length ? 'EVIDENCE_NOT_AVAILABLE' : 'NO_EVIDENCE',
          rationale: ev.length ? `Control ${m.controlId} has ${ev.length} linked evidence record(s), but none is available (withdrawn or superseded).` : `No evidence is linked to applicable control ${m.controlId}.`,
          sources: [mapRef(m), ...evRefs] });
      }
    }
    // D-01 reviews
    if (!blocked('CA-D-01', sid)) {
      const reviews = cap(f.reviews ?? []);
      if (!reviews.length) add('CA-D-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NO_REVIEWS',
        rationale: 'No QW15 governance review is recorded. Whether a review is required is not determined here.', sources: [sysRef] });
      for (const r of reviews) {
        const decided = r.outcome !== null && r.outcome !== undefined;
        add('CA-D-01', sid, { subjectType: 'GOVERNANCE_REVIEW', subjectId: r.reviewId, category: decided ? 'DOCUMENTED' : 'REVIEW_REQUIRED', applicability: 'APPLICABLE_RECORDED',
          condition: decided ? 'OUTCOME_RECORDED' : 'AWAITING_DECISION',
          rationale: decided ? `Review "${r.title}" has the recorded outcome ${r.outcome} (not an authorization).` : `Review "${r.title}" is ${r.status} and awaits a recorded decision.`,
          sources: [ref('GOVERNANCE_REVIEW', { id: r.reviewId, systemId: sid, token: r.token, state: r.status + (decided ? ` / ${r.outcome}` : ''), label: r.title, at: r.updatedAt })] });
      }
    }
    // E-01 alerts
    if (!blocked('CA-E-01', sid)) {
      const run = facts.monitoringRun;
      const runRef = run ? ref('MONITORING_RUN', { id: run.runId, token: run.token, state: run.outcome, label: `Monitoring run (${run.rulesetVersion})`, at: run.completedAt }) : null;
      const alerts = cap(f.alerts ?? []);
      for (const a of alerts) add('CA-E-01', sid, { subjectType: 'GOVERNANCE_ALERT', subjectId: a.alertId, category: 'OPEN_CONCERN', applicability: 'APPLICABLE_RECORDED', condition: `ACTIVE_${a.acknowledgment}`,
        rationale: `${a.ruleId} (${a.severity}) is ACTIVE since ${a.firstDetectedAt}: ${a.title}.${a.acknowledgment === 'ACKNOWLEDGED' ? ' It is acknowledged; an acknowledgment is not a resolution.' : ''}`,
        sources: [ref('GOVERNANCE_ALERT', { id: a.alertId, systemId: sid, token: a.token, state: `ACTIVE / ${a.acknowledgment}`, label: `${a.ruleId}: ${a.title}`, at: a.firstDetectedAt })] });
      if (!alerts.length) {
        if (!run) add('CA-E-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NO_MONITORING_RUN',
          rationale: 'No QW16 monitoring run is recorded, so alert conditions have not been evaluated.', sources: [sysRef] });
        else if (run.outcome === 'FAILED') add('CA-E-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'SOURCE_UNAVAILABLE', applicability: 'SOURCE_UNAVAILABLE', condition: 'MONITORING_RUN_FAILED',
          rationale: `The latest QW16 monitoring run (${run.completedAt}) FAILED; the absence of alerts cannot be relied on.`, sources: [sysRef, /** @type {any} */ (runRef)] });
        else add('CA-E-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: run.outcome === 'PARTIAL' ? 'NO_ACTIVE_ALERT_PARTIAL_RUN' : 'NO_ACTIVE_ALERT',
          rationale: `No ACTIVE governance alert is recorded for this system as of the latest monitoring run (${run.completedAt}, ${run.outcome}). This is not evidence of the absence of risk.`,
          sources: [sysRef, /** @type {any} */ (runRef)] });
      }
    }
    // E-02 drift, E-03 performance
    for (const [checkId, key, cfgType, evType, breach, review, okStatus, label] of /** @type {const} */ ([
      ['CA-E-02', 'drift', 'DRIFT_CONFIGURATION', 'DRIFT_EVALUATION', ['DRIFT_THRESHOLD_EXCEEDED'], ['PARTIALLY_EVALUATED', 'INSUFFICIENT_DATA', 'INVALID_INPUT', 'EVALUATION_FAILED'], ['NO_DRIFT_DETECTED'], 'drift'],
      ['CA-E-03', 'performance', 'PERFORMANCE_CONFIGURATION', 'PERFORMANCE_EVALUATION', ['PERFORMANCE_THRESHOLD_EXCEEDED', 'FAIRNESS_THRESHOLD_EXCEEDED', 'PERFORMANCE_AND_FAIRNESS_THRESHOLDS_EXCEEDED'],
        ['PARTIALLY_EVALUATED', 'INSUFFICIENT_DATA', 'NOT_EVALUABLE'], ['NO_THRESHOLD_BREACH'], 'performance / fairness'],
    ])) {
      if (blocked(checkId, sid)) continue;
      const m = f[key] ?? { configs: [], latest: null };
      const cfgRefs = m.configs.map((/** @type {any} */ c) => ref(cfgType, { id: c.configurationId, systemId: sid, token: c.token, label: `${label} configuration`, at: c.updatedAt }));
      if (!m.configs.length && !m.latest) { add(checkId, sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NOT_CONFIGURED',
        rationale: `No ${label} monitoring configuration is recorded, so applicability is not recorded.`, sources: [sysRef] }); continue; }
      const l = m.latest;
      if (!l) { add(checkId, sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: 'CONFIGURED_NOT_EVALUATED',
        rationale: `${m.configs.length} ${label} configuration(s) are recorded but no evaluation has been submitted.`, sources: cfgRefs }); continue; }
      const evRef = ref(evType, { id: l.evaluationId, systemId: sid, token: l.token, state: l.overallStatus, label: `${label} evaluation`, at: l.submittedAt, digest: l.sha256 });
      const category = inList(breach, l.overallStatus) ? 'OPEN_CONCERN' : inList(review, l.overallStatus) ? 'REVIEW_REQUIRED' : inList(okStatus, l.overallStatus) ? 'DOCUMENTED' : 'REVIEW_REQUIRED';
      add(checkId, sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category, applicability: 'APPLICABLE_RECORDED', condition: l.overallStatus,
        rationale: `The latest ${label} evaluation (submitted ${l.submittedAt}) recorded ${l.overallStatus}. Thresholds are those recorded in the source module.`, sources: [...cfgRefs, evRef] });
    }
    // F-01 LLM / RAG, F-02 agent runtime
    for (const [checkId, key, applicableTypes, naTypes, cfgType, evType, breach, review, okStatus, label] of /** @type {const} */ ([
      ['CA-F-01', 'llm', ['GENERATIVE_AI_LLM', 'RAG'], ['ML', 'AGENTIC_AI'], 'LLM_RAG_CONFIGURATION', 'LLM_RAG_EVALUATION', ['BREACH_DETECTED'], ['PARTIAL_NO_BREACH', 'INSUFFICIENT_DATA'], ['NO_BREACH_DETECTED'], 'LLM / RAG'],
      ['CA-F-02', 'agent', ['AGENTIC_AI'], ['ML', 'GENERATIVE_AI_LLM', 'RAG'], 'AGENT', 'AGENT_RUNTIME_EVALUATION', ['POLICY_VIOLATION'], ['APPROVAL_EVIDENCE_UNVERIFIED', 'INSUFFICIENT_EVIDENCE'], ['POLICY_CONFORMANT'], 'agent runtime'],
    ])) {
      if (blocked(checkId, sid)) continue;
      const m = f[key] ?? { configs: [], latest: null };
      const cfgRefs = m.configs.map((/** @type {any} */ c) => ref(cfgType, { id: c.configurationId, systemId: sid, token: c.token, label: `${label} ${cfgType === 'AGENT' ? 'agent' : 'configuration'}`, at: c.updatedAt }));
      const byType = /** @type {readonly string[]} */ (applicableTypes).includes(s.systemType);
      if (!m.configs.length && !m.latest && !byType) {
        const na = /** @type {readonly string[]} */ (naTypes).includes(s.systemType);
        add(checkId, sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: na ? 'NOT_APPLICABLE_RECORDED' : 'NOT_DETERMINED', applicability: na ? 'NOT_APPLICABLE_RECORDED' : 'APPLICABILITY_NOT_DETERMINED',
          condition: na ? 'NOT_APPLICABLE_BY_RECORDED_TYPE' : 'NOT_CONFIGURED',
          rationale: na ? `The recorded system type is ${s.systemType} and no ${label} record exists (basis: the QW10 registry record).` : `No ${label} record exists and the recorded system type (${s.systemType}) does not establish applicability.`,
          sources: [sysRef] });
        continue;
      }
      const l = m.latest;
      if (!l) { add(checkId, sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: 'APPLICABLE_NOT_EVALUATED',
        rationale: `${m.configs.length ? `${m.configs.length} ${label} record(s) exist` : `The recorded system type is ${s.systemType}`}, but no current ${label} evaluation is recorded.`, sources: [sysRef, ...cfgRefs] }); continue; }
      const evRef = ref(evType, { id: l.evaluationId, systemId: sid, token: l.token, state: l.overallStatus, label: `${label} evaluation`, at: l.submittedAt, digest: l.sha256 });
      const category = inList(breach, l.overallStatus) ? 'OPEN_CONCERN' : inList(review, l.overallStatus) ? 'REVIEW_REQUIRED' : inList(okStatus, l.overallStatus) ? 'DOCUMENTED' : 'REVIEW_REQUIRED';
      add(checkId, sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category, applicability: 'APPLICABLE_RECORDED', condition: l.overallStatus,
        rationale: `The latest current ${label} evaluation (${l.submittedAt}) recorded ${l.overallStatus}.`, sources: [sysRef, ...cfgRefs, evRef] });
    }
    // G-01 AI-BOM
    if (!blocked('CA-G-01', sid)) {
      const g = f.lineage ?? { componentCount: 0, latest: null };
      const l = g.latest;
      if (!l && !g.componentCount) add('CA-G-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NO_LINEAGE_RECORDS',
        rationale: 'No lineage component is registered; whether an AI-BOM is required is not determined here.', sources: [sysRef] });
      else if (!l) add('CA-G-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: 'COMPONENTS_WITHOUT_SNAPSHOT',
        rationale: `${g.componentCount} lineage component(s) are registered but no AI-BOM snapshot has been recorded.`, sources: [sysRef] });
      else add('CA-G-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: l.completeness === 'COMPLETE' ? 'DOCUMENTED' : 'REVIEW_REQUIRED', applicability: 'APPLICABLE_RECORDED', condition: `SNAPSHOT_${l.completeness}`,
        rationale: `AI-BOM snapshot v${l.version} (${l.generatedAt}) is recorded ${l.completeness}${g.componentCount ? ` with ${g.componentCount} registered component(s)` : ''}. Its recorded content SHA-256 is pinned.`,
        sources: [sysRef, ref('AI_BOM_SNAPSHOT', { id: l.snapshotId, systemId: sid, token: l.token, state: l.completeness, label: `AI-BOM snapshot v${l.version}`, at: l.generatedAt, digest: l.contentSha256 })] });
    }
    // H-01 supplier dependencies
    if (!blocked('CA-H-01', sid)) {
      const deps = cap(f.dependencies ?? []);
      if (!deps.length) add('CA-H-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NO_DEPENDENCIES_DECLARED',
        rationale: 'No active supplier dependency is declared. The absence of a declaration is not confirmation that no third party is used.', sources: [sysRef] });
      for (const d of deps) {
        const dRef = ref('THIRD_PARTY_DEPENDENCY', { id: d.dependencyId, systemId: sid, token: d.token, state: `ACTIVE / materiality ${d.materiality}`, label: `Dependency on ${d.supplierId}`, at: d.updatedAt });
        const a = d.assessment;
        if (!a) { add('CA-H-01', sid, { subjectType: 'THIRD_PARTY_DEPENDENCY', subjectId: d.dependencyId, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: 'NOT_ASSESSED',
          rationale: `No supplier assessment is recorded for the declared dependency on ${d.supplierId} (materiality ${d.materiality}).`, sources: [dRef] }); continue; }
        const concern = ['FOLLOW_UP_REQUIRED', 'ESCALATION_RECORDED', 'EXIT_PLANNING_RECORDED'].includes(a.disposition);
        add('CA-H-01', sid, { subjectType: 'THIRD_PARTY_DEPENDENCY', subjectId: d.dependencyId, category: concern ? 'OPEN_CONCERN' : a.disposition === 'NOT_REVIEWED' ? 'REVIEW_REQUIRED' : 'DOCUMENTED',
          applicability: 'APPLICABLE_RECORDED', condition: a.disposition,
          rationale: `The current supplier assessment (dated ${a.assessmentDate}) records the disposition ${a.disposition}.${a.nextReassessmentDate ? ` Next reassessment recorded for ${a.nextReassessmentDate}.` : ''}`,
          sources: [dRef, ref('THIRD_PARTY_ASSESSMENT', { id: a.assessmentId, systemId: sid, token: a.token, state: a.disposition, label: 'Supplier assessment', at: a.recordedAt, digest: a.contentSha256 })] });
      }
    }
    // I-01 regulatory applicability
    if (!blocked('CA-I-01', sid)) {
      const recs = cap(f.applicability ?? []);
      if (!recs.length) add('CA-I-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NO_APPLICABILITY_RECORDED',
        rationale: 'No regulatory applicability is recorded for this system. PRASASTEK AI does not determine legal applicability.', sources: [sysRef] });
      for (const r of recs) {
        const map = /** @type {Record<string, [string, string]>} */ ({ APPLICABLE_RECORDED: ['DOCUMENTED', 'APPLICABLE_RECORDED'], NOT_APPLICABLE_RECORDED: ['NOT_APPLICABLE_RECORDED', 'NOT_APPLICABLE_RECORDED'],
          POTENTIALLY_APPLICABLE: ['REVIEW_REQUIRED', 'APPLICABILITY_NOT_DETERMINED'], REQUIRES_LEGAL_REVIEW: ['REVIEW_REQUIRED', 'APPLICABILITY_NOT_DETERMINED'], NOT_ASSESSED: ['NOT_DETERMINED', 'APPLICABILITY_NOT_DETERMINED'] });
        const [category, applicability] = map[r.disposition] ?? ['NOT_DETERMINED', 'APPLICABILITY_NOT_DETERMINED'];
        add('CA-I-01', sid, { subjectType: 'REGULATORY_APPLICABILITY', subjectId: r.assessmentId, category, applicability, condition: r.disposition,
          rationale: `Requirement ${r.requirementKey}: the human-recorded disposition is ${r.disposition}${r.reviewDate ? ` (review date ${r.reviewDate})` : ''}. This is an interpretation, not a legal determination.`,
          sources: [ref('REGULATORY_APPLICABILITY', { id: r.assessmentId, systemId: sid, token: r.token, state: r.disposition, label: `Applicability: ${r.requirementKey}`, at: r.updatedAt })] });
      }
    }
    // J-01 incidents, J-02 incident actions
    if (!blocked('CA-J-01', sid)) {
      const incs = cap(f.incidents ?? []);
      if (!incs.length) add('CA-J-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'NO_INCIDENTS_RECORDED',
        rationale: 'No AI incident is recorded for this system. Incidents that were not recorded cannot be observed.', sources: [sysRef] });
      for (const i of incs) {
        const open = i.status !== 'CLOSED';
        add('CA-J-01', sid, { subjectType: 'INCIDENT', subjectId: i.incidentId, category: open ? 'OPEN_CONCERN' : 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: open ? `OPEN_${i.status}` : 'CLOSED_RECORDED',
          rationale: open ? `Incident "${i.title}" is ${i.status} (severity ${i.severity}${i.assignedOwner ? `, declared owner ${i.assignedOwner}` : ', no owner declared'}).`
            : `Incident "${i.title}" is recorded CLOSED (closure is declared, not validated).`,
          sources: [ref('INCIDENT', { id: i.incidentId, systemId: sid, token: i.token, state: `${i.status} / severity ${i.severity}`, label: i.title, at: i.createdAt })] });
      }
    }
    if (!blocked('CA-J-02', sid)) {
      for (const a of cap(f.incidentActions ?? [])) {
        const open = ['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED'].includes(a.status);
        const due = dueState(a.targetDate, asOf);
        add('CA-J-02', sid, { subjectType: 'INCIDENT_ACTION', subjectId: a.actionId, category: open ? 'OPEN_CONCERN' : 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: open ? `OPEN_${due}` : a.status,
          rationale: open ? `${a.actionType} action of incident ${a.incidentId} is ${a.status}; ${due === 'PAST_DUE' ? `its target date ${a.targetDate} has passed` : due === 'WITHIN_DUE' ? `target date ${a.targetDate}` : 'no target date is recorded (not scheduled)'}; declared owner ${a.owner}.`
            : `${a.actionType} action of incident ${a.incidentId} is recorded ${a.status} (completion is not validated).`,
          sources: [ref('INCIDENT_ACTION', { id: a.actionId, systemId: sid, token: a.token, state: a.status, label: `${a.actionType} action`, at: a.updatedAt }),
            ref('INCIDENT', { id: a.incidentId, systemId: sid, token: a.incidentToken, state: a.incidentStatus, label: 'Parent incident', at: null })] });
      }
    }
    // K-01 accountability
    if (!blocked('CA-K-01', sid)) {
      const om = f.operatingModel ?? { cell: null };
      const acc = om.cell?.accountable ?? [];
      const accRefs = acc.map((/** @type {any} */ x) => ref('GOM_ASSIGNMENT', { id: x.assignmentId, systemId: sid, token: x.token, state: 'A (Accountable)', label: `Accountable: ${x.declaredAssignee ?? 'no declared assignee'}`, at: x.updatedAt }));
      if (!facts.operatingModelConfigured) add('CA-K-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'NOT_DETERMINED', applicability: 'APPLICABILITY_NOT_DETERMINED', condition: 'OPERATING_MODEL_NOT_CONFIGURED',
        rationale: 'No QW25 responsibility assignment is recorded anywhere, so an accountability expectation is not established.', sources: [sysRef] });
      else if (!acc.length) add('CA-K-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'GAP_RECORDED', applicability: 'APPLICABLE_NOT_DOCUMENTED', condition: 'NO_ACCOUNTABLE_RECORDED',
        rationale: 'The operating model is configured, but no active Accountable assignment for "AI system registration and ownership" is recorded in this system’s scope.', sources: [sysRef] });
      else if (acc.length > 1) add('CA-K-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: 'OPEN_CONCERN', applicability: 'APPLICABLE_RECORDED', condition: 'CONFLICTING_ACCOUNTABLE',
        rationale: `${acc.length} Accountable assignments are recorded for AI system ownership; the conflict needs human resolution (it is never resolved automatically).`, sources: [sysRef, ...accRefs] });
      else {
        const assignee = acc[0].declaredAssignee;
        const norm = (/** @type {string} */ x) => x.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
        const match = assignee && norm(assignee) === norm(s.owner);
        add('CA-K-01', sid, { subjectType: 'AI_SYSTEM', subjectId: sid, category: match ? 'DOCUMENTED' : 'REVIEW_REQUIRED', applicability: 'APPLICABLE_RECORDED',
          condition: !assignee ? 'ACCOUNTABLE_ASSIGNEE_NOT_DECLARED' : match ? 'DECLARED_NAMES_MATCH' : 'DECLARED_NAMES_DIFFER',
          rationale: !assignee ? 'The Accountable role has no declared assignee.' : match ? `The declared Accountable "${assignee}" matches the QW11 owner as text (neither identity is verified).`
            : `The declared Accountable "${assignee}" differs from the QW11 owner "${s.owner}". The QW11 owner is unchanged; reconcile through the AI Registry or the operating model if appropriate.`,
          sources: [sysRef, ...accRefs] });
      }
    }
    escalationsAndActions(sid, f.escalations ?? [], f.gomActions ?? []);
  }
  if (facts.enterprise) escalationsAndActions(null, facts.enterprise.escalations, facts.enterprise.actions);

  /** K-02 / K-03 for one scope (a system id or null for enterprise-scoped records). @param {string | null} sid @param {any[]} escalations @param {any[]} actions */
  function escalationsAndActions(sid, escalations, actions) {
    if (!blocked('CA-K-02', sid)) for (const e of escalations) {
      const open = e.status !== 'CLOSED_RECORDED';
      const due = dueState(e.targetReviewDate, asOf);
      add('CA-K-02', sid, { subjectType: 'GOM_ESCALATION', subjectId: e.escalationId, category: open ? 'OPEN_CONCERN' : 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: open ? `OPEN_${due}` : 'CLOSED_RECORDED',
        rationale: open ? `Escalation (${e.concernType}, priority ${e.priority} declared) is ${e.status}; ${due === 'PAST_DUE' ? `past its target review date ${e.targetReviewDate}` : due === 'WITHIN_DUE' ? `target review date ${e.targetReviewDate}` : 'no target review date recorded'}; declared owner ${e.declaredOwner}.`
          : 'Escalation is recorded closed (its source record is not changed by closure).',
        sources: [ref('GOM_ESCALATION', { id: e.escalationId, systemId: sid, token: e.token, state: e.status, label: `Escalation: ${e.concernType}`, at: e.updatedAt })] });
    }
    if (!blocked('CA-K-03', sid)) for (const a of actions) {
      const open = ['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED'].includes(a.status);
      const due = dueState(a.dueDate, asOf);
      add('CA-K-03', sid, { subjectType: 'GOM_ACTION', subjectId: a.actionId, category: open ? 'OPEN_CONCERN' : 'DOCUMENTED', applicability: 'APPLICABLE_RECORDED', condition: open ? `OPEN_${due}` : a.status,
        rationale: open ? `Follow-up action is ${a.status}; ${due === 'PAST_DUE' ? `its due date ${a.dueDate} has passed` : due === 'WITHIN_DUE' ? `due ${a.dueDate}` : 'no due date recorded (not scheduled)'}; declared owner ${a.declaredOwner}.`
          : `Follow-up action is recorded ${a.status} (completion is not validated).`,
        sources: [ref('GOM_ACTION', { id: a.actionId, systemId: sid, token: a.token, state: a.status, label: 'Follow-up action', at: a.updatedAt })] });
    }
  }

  out.sort((a, b) => cmp(a.systemId ?? '~ENTERPRISE', b.systemId ?? '~ENTERPRISE') || checkOrder(a.checkId) - checkOrder(b.checkId) || cmp(a.subjectType, b.subjectType) || cmp(a.subjectId ?? '', b.subjectId ?? ''));
  const health = evaluationHealth(areas, facts.truncated);
  return { observations: out, health, counts: countObservations(out), limitations: healthLimitations(areas, facts.truncated) };
}

/** @param {Record<string, { state: string }>} areas @param {string[]} truncated */
export function evaluationHealth(areas, truncated) {
  if (areas.REGISTRY?.state !== 'AVAILABLE') return 'FAILED';
  return SOURCE_AREA_KEYS.every((k) => areas[k]?.state === 'AVAILABLE') && !truncated.length ? 'COMPLETE' : 'PARTIAL';
}
/** @param {Record<string, { state: string, detail?: string }>} areas @param {string[]} truncated */
export function healthLimitations(areas, truncated) {
  const out = [];
  for (const k of SOURCE_AREA_KEYS) if (areas[k]?.state !== 'AVAILABLE') out.push(`${/** @type {any} */ (SOURCE_AREAS)[k].label} (${/** @type {any} */ (SOURCE_AREAS)[k].module}) could not be read (${areas[k]?.state ?? 'NOT_READ'}); checks that need it report SOURCE_UNAVAILABLE.`);
  for (const t of truncated) out.push(`Bounded read: ${t}`);
  return out;
}
/** @param {Array<Record<string, any>>} obs */
export function countObservations(obs) {
  /** @type {Record<string, number>} */
  const byCategory = Object.fromEntries(OBSERVATION_CATEGORIES.map((c) => [c, 0]));
  /** @type {Record<string, number>} */
  const byDomain = Object.fromEntries(Object.keys(DOMAINS).map((d) => [d, 0]));
  for (const o of obs) { byCategory[o.category]++; byDomain[o.domain]++; }
  return { total: obs.length, attention: obs.filter((o) => isAttention(o.category)).length, byCategory, byDomain };
}

// ---- metrics & coverage ---------------------------------------------------------------------------------------------
/** @param {number} count @param {number} denominator @param {string} population @param {string | null} [unavailable] */
export const metric = (count, denominator, population, unavailable = null) => ({ count, denominator, population,
  value: unavailable || denominator === 0 ? 'NOT_DETERMINED' : `${count} of ${denominator}`, ...(unavailable ? { notDeterminedReason: unavailable } : denominator === 0 ? { notDeterminedReason: 'The population is empty.' } : {}) });

/**
 * Executive metrics of one evaluation. Every metric names its population; no composite score.
 * @param {{ systemsInScope: number, systemsEvaluated: number, areas: Record<string, { state: string }> }} e @param {Array<Record<string, any>>} obs
 */
export function assuranceMetrics(e, obs) {
  const of = (/** @type {string} */ checkId) => obs.filter((o) => o.checkId === checkId);
  const unavailable = (/** @type {Array<Record<string, any>>} */ list) => (list.some((o) => o.category === 'SOURCE_UNAVAILABLE') ? 'A required source was unavailable for at least one system.' : null);
  const a01 = of('CA-A-01'), b01 = of('CA-B-01'), c02 = of('CA-C-02').filter((o) => o.subjectType === 'CONTROL_MAPPING'), j01 = of('CA-J-01').filter((o) => o.subjectType === 'INCIDENT');
  const k02 = of('CA-K-02').filter((o) => o.subjectType === 'GOM_ESCALATION');
  const areaKeys = Object.keys(e.areas);
  const down = areaKeys.filter((k) => e.areas[k].state !== 'AVAILABLE');
  return {
    systemsEvaluated: metric(e.systemsEvaluated, e.systemsInScope, 'Registered AI systems in the evaluation scope (evaluated of registered).'),
    systemsWithOwner: metric(a01.filter((o) => o.category === 'DOCUMENTED').length, a01.filter((o) => o.subjectType === 'AI_SYSTEM').length, 'Evaluated systems with a recorded QW11 owner.', unavailable(a01)),
    systemsWithRiskAssessment: metric(b01.filter((o) => o.category === 'DOCUMENTED').length, b01.filter((o) => o.subjectType === 'AI_SYSTEM').length, 'Evaluated systems with a stored QW12 risk assessment.', unavailable(b01)),
    applicableMappingsWithEvidence: metric(c02.filter((o) => o.category === 'DOCUMENTED').length, c02.length, 'Control mappings recorded APPLICABLE that have available linked evidence.', unavailable(of('CA-C-02'))),
    openConcerns: metric(obs.filter((o) => o.category === 'OPEN_CONCERN').length, obs.length, 'Observations in this evaluation recorded as an open concern.'),
    openIncidents: metric(j01.filter((o) => o.category === 'OPEN_CONCERN').length, j01.length, 'Recorded AI incidents in scope that are not closed.', unavailable(of('CA-J-01'))),
    openEscalations: metric(k02.filter((o) => o.category === 'OPEN_CONCERN').length, k02.length, 'Recorded governance escalations in scope that are not closed.', unavailable(of('CA-K-02'))),
    sourcesUnavailable: metric(down.length, areaKeys.length, 'Planned source areas that could not be read in this evaluation.'),
    attentionRequired: metric(obs.filter((o) => isAttention(o.category)).length, obs.length, 'Observations needing human review (gap recorded, open concern or review required).'),
    notDetermined: metric(obs.filter((o) => o.category === 'NOT_DETERMINED').length, obs.length, 'Observations whose applicability or condition could not be determined from recorded facts.'),
  };
}
/** Domain coverage table with transparent counts. @param {Array<Record<string, any>>} obs */
export function domainCoverage(obs) {
  return Object.entries(DOMAINS).map(([domain, title]) => {
    const here = obs.filter((o) => o.domain === domain);
    /** @type {Record<string, number>} */
    const byCategory = Object.fromEntries(OBSERVATION_CATEGORIES.map((c) => [c, here.filter((o) => o.category === c).length]));
    return { domain, title, checks: CHECKS.filter((c) => c.domain === domain).map((c) => c.checkId), observations: here.length,
      systems: new Set(here.map((o) => o.systemId ?? 'ENTERPRISE')).size, byCategory, attention: here.filter((o) => isAttention(o.category)).length,
      documented: metric(byCategory.DOCUMENTED, here.length - byCategory.NOT_APPLICABLE_RECORDED, 'Observations in this domain recorded as documented, of those not recorded as not applicable.') };
  });
}

// ---- comparison -------------------------------------------------------------------------------------------------------
const PRIMARY_ORDER = ['SOURCE_BECAME_UNAVAILABLE', 'SOURCE_AVAILABILITY_RESTORED', 'NEWLY_OBSERVED_ISSUE', 'CONDITION_NO_LONGER_OBSERVED', 'ISSUE_STILL_PRESENT', 'OBSERVATION_STATE_CHANGED',
  'APPLICABILITY_CHANGED', 'SOURCE_REFERENCE_CHANGED', 'EVIDENCE_REVISION_CHANGED', 'NEW_OBSERVATION', 'OBSERVATION_NOT_PRESENT', 'UNCHANGED'];
export const CHANGE_EXPLANATIONS = Object.freeze({
  NEWLY_OBSERVED_ISSUE: 'Newly observed issue: the condition calls for human attention in the target evaluation but did not in the base evaluation.',
  ISSUE_STILL_PRESENT: 'Previously observed issue still present.',
  CONDITION_NO_LONGER_OBSERVED: 'Condition no longer observed in this evaluation. This is not a determination that the matter was remediated; open the source record to see what changed.',
  OBSERVATION_STATE_CHANGED: 'The recorded condition of this observation changed.',
  SOURCE_REFERENCE_CHANGED: 'The set of source records behind this observation changed.',
  EVIDENCE_REVISION_CHANGED: 'A referenced source / evidence record has a different revision or recorded digest. A revision change alone is not remediation.',
  APPLICABILITY_CHANGED: 'How applicability was established changed.',
  SOURCE_BECAME_UNAVAILABLE: 'A source needed by this check was unavailable in the target evaluation; the condition could not be evaluated (this is not an improvement).',
  SOURCE_AVAILABILITY_RESTORED: 'A source that was unavailable in the base evaluation could be read in the target evaluation.',
  NEW_OBSERVATION: 'New observation that does not call for attention.',
  OBSERVATION_NOT_PRESENT: 'An observation that did not call for attention is not present in the target evaluation.',
  UNCHANGED: 'Unchanged.',
});

/**
 * Compare two snapshots of the same scope and check set (the caller enforces compatibility).
 * @param {{ evaluation: Record<string, any>, observations: Array<Record<string, any>> }} base @param {{ evaluation: Record<string, any>, observations: Array<Record<string, any>> }} target
 */
export function compareSnapshots(base, target) {
  const bMap = new Map(base.observations.map((o) => [o.identityKey, o]));
  const tMap = new Map(target.observations.map((o) => [o.identityKey, o]));
  const unavailableIn = (/** @type {Array<Record<string, any>>} */ obs) => new Set(obs.filter((o) => o.category === 'SOURCE_UNAVAILABLE').map((o) => `${o.checkId}|${o.systemId ?? 'ENTERPRISE'}`));
  const tUnavail = unavailableIn(target.observations), bUnavail = unavailableIn(base.observations);
  const keys = [...new Set([...bMap.keys(), ...tMap.keys()])];
  const brief = (/** @type {Record<string, any> | undefined} */ o) => (o ? { observationId: o.observationId ?? null, category: o.category, applicability: o.applicability, condition: o.condition, health: o.health, fingerprint: o.fingerprint } : null);
  const changes = keys.map((k) => {
    const b = bMap.get(k), t = tMap.get(k);
    const o = /** @type {Record<string, any>} */ (t ?? b);
    const group = `${o.checkId}|${o.systemId ?? 'ENTERPRISE'}`;
    /** @type {Set<string>} */
    const types = new Set();
    /** @type {Array<Record<string, any>>} */
    const sourceChanges = [];
    if (!b && t) {
      if (t.category === 'SOURCE_UNAVAILABLE') types.add('SOURCE_BECAME_UNAVAILABLE');
      else {
        if (bUnavail.has(group)) types.add('SOURCE_AVAILABILITY_RESTORED');
        types.add(isAttention(t.category) ? 'NEWLY_OBSERVED_ISSUE' : 'NEW_OBSERVATION');
      }
    } else if (b && !t) {
      if (b.category === 'SOURCE_UNAVAILABLE') types.add('SOURCE_AVAILABILITY_RESTORED');
      else if (tUnavail.has(group)) types.add('SOURCE_BECAME_UNAVAILABLE');
      else types.add(isAttention(b.category) ? 'CONDITION_NO_LONGER_OBSERVED' : 'OBSERVATION_NOT_PRESENT');
    } else if (b && t) {
      if (b.category !== 'SOURCE_UNAVAILABLE' && t.category === 'SOURCE_UNAVAILABLE') types.add('SOURCE_BECAME_UNAVAILABLE');
      if (b.category === 'SOURCE_UNAVAILABLE' && t.category !== 'SOURCE_UNAVAILABLE') types.add('SOURCE_AVAILABILITY_RESTORED');
      const bi = isAttention(b.category), ti = isAttention(t.category);
      if (!types.has('SOURCE_BECAME_UNAVAILABLE')) {
        if (!bi && ti) types.add('NEWLY_OBSERVED_ISSUE');
        if (bi && !ti) types.add('CONDITION_NO_LONGER_OBSERVED');
        if (bi && ti) types.add('ISSUE_STILL_PRESENT');
      }
      if (b.category !== t.category || b.condition !== t.condition) types.add('OBSERVATION_STATE_CHANGED');
      if (b.applicability !== t.applicability) types.add('APPLICABILITY_CHANGED');
      const sk = (/** @type {any} */ s) => `${s.sourceType}|${s.sourceId ?? '-'}`;
      const bs = new Map(b.sources.map((/** @type {any} */ s) => [sk(s), s])), ts = new Map(t.sources.map((/** @type {any} */ s) => [sk(s), s]));
      for (const [key, s] of ts) if (!bs.has(key)) sourceChanges.push({ change: 'ADDED', sourceType: s.sourceType, sourceId: s.sourceId, baseToken: null, targetToken: s.revisionToken });
      for (const [key, s] of bs) if (!ts.has(key)) sourceChanges.push({ change: 'REMOVED', sourceType: s.sourceType, sourceId: s.sourceId, baseToken: s.revisionToken, targetToken: null });
      if (sourceChanges.length) types.add('SOURCE_REFERENCE_CHANGED');
      for (const [key, s] of ts) {
        const p = bs.get(key);
        if (p && (p.revisionToken !== s.revisionToken || p.digest !== s.digest || p.recordedState !== s.recordedState)) {
          sourceChanges.push({ change: 'REVISION_CHANGED', sourceType: s.sourceType, sourceId: s.sourceId, baseToken: p.revisionToken, targetToken: s.revisionToken, baseDigest: p.digest, targetDigest: s.digest,
            baseState: p.recordedState, targetState: s.recordedState });
          types.add('EVIDENCE_REVISION_CHANGED');
        }
      }
      if (!types.size) types.add('UNCHANGED');
    }
    const changeTypes = PRIMARY_ORDER.filter((x) => types.has(x));
    const primary = changeTypes[0];
    return { identityKey: k, checkId: o.checkId, domain: o.domain, systemId: o.systemId, subjectType: o.subjectType, subjectId: o.subjectId, primary, changeTypes,
      explanation: /** @type {any} */ (CHANGE_EXPLANATIONS)[primary], base: brief(b), target: brief(t), sourceChanges };
  });
  changes.sort((a, b) => PRIMARY_ORDER.indexOf(a.primary) - PRIMARY_ORDER.indexOf(b.primary) || cmp(a.systemId ?? '~', b.systemId ?? '~') || checkOrder(a.checkId) - checkOrder(b.checkId) || cmp(a.subjectId ?? '', b.subjectId ?? ''));
  /** @type {Record<string, number>} */
  const summary = Object.fromEntries(CHANGE_TYPES.map((c) => [c, changes.filter((x) => x.changeTypes.includes(c)).length]));
  /** @type {Record<string, number>} */
  const byPrimary = Object.fromEntries(CHANGE_TYPES.map((c) => [c, changes.filter((x) => x.primary === c).length]));
  const downB = Object.entries(base.evaluation.areas).filter(([, v]) => /** @type {any} */ (v).state !== 'AVAILABLE').map(([k]) => k);
  const downT = Object.entries(target.evaluation.areas).filter(([, v]) => /** @type {any} */ (v).state !== 'AVAILABLE').map(([k]) => k);
  const limited = downB.length || downT.length;
  return {
    comparability: limited ? 'LIMITED_SOURCE_UNAVAILABLE' : 'DIRECTLY_COMPARABLE',
    comparabilityLimitations: [
      ...downB.map((k) => `Base evaluation could not read ${/** @type {any} */ (SOURCE_AREAS)[k].label} (${/** @type {any} */ (SOURCE_AREAS)[k].module}).`),
      ...downT.map((k) => `Target evaluation could not read ${/** @type {any} */ (SOURCE_AREAS)[k].label} (${/** @type {any} */ (SOURCE_AREAS)[k].module}).`),
    ],
    summary, byPrimary, changes,
    note: 'Conditions that are no longer observed are not described as remediated. Source revision changes alone are not remediation.',
  };
}

// ---- CSV ------------------------------------------------------------------------------------------------------------------
/** CSV cell with formula-injection protection (also leading whitespace before a formula character). @param {unknown} v */
export function safeCsvCell(v) {
  let s = v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[\s]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
/**
 * Deterministic CSV (UTF-8 BOM, CRLF) with header comment rows: what it is, the non-certification statement and limitations.
 * @param {{ title: string, generatedAt: string, evaluationIds: string[], limitations: readonly string[] }} meta @param {readonly string[]} columns @param {Array<Record<string, unknown>>} rows
 */
export function assuranceCsv(meta, columns, rows) {
  const lines = [
    [safeCsvCell(`# ${meta.title}`), safeCsvCell(`generated ${meta.generatedAt}`), safeCsvCell(`evaluation ${meta.evaluationIds.join(' vs ')}`)].join(','),
    [safeCsvCell('# statement'), safeCsvCell(NON_CERTIFICATION_STATEMENT)].join(','),
    ...meta.limitations.map((l) => [safeCsvCell('# limitation'), safeCsvCell(l)].join(',')),
    columns.map(safeCsvCell).join(','),
    ...rows.map((r) => columns.map((c) => safeCsvCell(r[c])).join(',')),
  ];
  return '﻿' + lines.join('\r\n') + '\r\n';
}
