/**
 * QUICKWIN-22 — enterprise third-party AI risk management & supplier dependency assurance (application service).
 *
 * Orchestration only:
 *   1. system-scoped requests resolve the system through the registry (fixtures are read-only, unknown ids 404);
 *      supplier-directory requests need only an available store;
 *   2. the request is validated (thirdPartyRiskContract.mjs); verification, certification, approval, actor, result,
 *      score, URL / endpoint / connector and credential-shaped input is refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay) before any work;
 *   4. the store re-checks every supplier / offering / lineage / evidence reference, duplicate, cycle and expected
 *      revision inside one IMMEDIATE transaction;
 *   5. the pure domain (domain/thirdPartyRisk.mjs) derives answer / control states, documented exposure indicators,
 *      currency, concentration, impact and the spreadsheet-safe CSV;
 *   6. after any write, the existing QUICKWIN-16 monitoring evaluation runs once so GMR-TPR alerts are created, kept or
 *      cleared by the established engine.
 * Nothing here approves a supplier, verifies a supplier claim, interprets a contract, changes a risk decision, review,
 * evidence record, lineage record, monitoring result or authorization, and nothing is fetched or discovered externally.
 */
import {
  TPR_ERROR_CATALOG, TPR_BOUNDARY, TPR_PROVENANCE, TPR_LIMITATIONS, TPR_LIMITS, METHODS, EXPORT_SCHEMA_VERSION, ID_PATTERNS, QUESTIONNAIRE_VERSION, CONTROL_CATALOG_VERSION,
  validateRegisterSupplierRequest, validateRegisterOfferingRequest, validateDeclareDependencyRequest, validateDeclareSubprocessorRequest, validateRevisionRequest, validateRecordAssessmentRequest,
  validateReviseAssessmentRequest, validateExportQuery, validateSupplierListQuery, generateId,
} from '../contracts/thirdPartyRiskContract.mjs';
import { THIRD_PARTY_RULE_IDS } from '../contracts/governanceAlertContract.mjs';
import { canonicalJson, tprCsv } from '../domain/thirdPartyRisk.mjs';

const E = TPR_ERROR_CATALOG;
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);

/**
 * @typedef {{ code: string, status: number, message: string }} TprError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 *   onThirdPartyRecorded?: () => Record<string, any>,
 * }} deps
 */
export function createThirdPartyRiskService({ resolveSystem, store, sha256Hex, generateUuid, now, onThirdPartyRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string } | { ok: false, error: TprError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: no, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: no, error: E.UNAVAILABLE };
    return { ok, id: String(r.record.id) };
  };
  /** @returns {{ ok: true } | { ok: false, error: TprError }} */
  const directory = () => (usable() ? { ok } : { ok: no, error: E.UNAVAILABLE });
  /** @type {Record<string, TprError>} */
  const OUTCOME = {
    'system-not-found': E.NOT_FOUND, 'system-retired': E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY, 'no-change': E.NO_CHANGE,
    'supplier-not-found': E.SUPPLIER_NOT_FOUND, 'offering-not-found': E.OFFERING_NOT_FOUND, 'dependency-not-found': E.DEPENDENCY_NOT_FOUND, 'assessment-not-found': E.ASSESSMENT_NOT_FOUND,
    'subprocessor-not-found': E.SUBPROCESSOR_NOT_FOUND, 'duplicate-supplier': E.DUPLICATE_SUPPLIER, 'duplicate-offering': E.DUPLICATE_OFFERING, 'duplicate-dependency': E.DUPLICATE_DEPENDENCY,
    'duplicate-subprocessor': E.DUPLICATE_SUBPROCESSOR, 'assessment-exists': E.ASSESSMENT_EXISTS, 'offering-supplier-mismatch': E.OFFERING_SUPPLIER_MISMATCH, 'supplier-retired': E.SUPPLIER_RETIRED,
    'offering-retired': E.OFFERING_RETIRED, 'retired-record': E.RETIRED_RECORD, 'invalid-transition': E.INVALID_TRANSITION, 'lineage-invalid': E.LINEAGE_REFERENCE_INVALID,
    'evidence-not-found': E.EVIDENCE_NOT_FOUND, 'evidence-not-admissible': E.EVIDENCE_NOT_ADMISSIBLE, cycle: E.CYCLE_REFUSED, 'self-reference': E.SELF_REFERENCE, invalid: E.INVALID_INPUT,
  };
  /** @param {Record<string, any>} r */
  const failure = (r) => ({ ok: no, error: r.error ?? OUTCOME[r.outcome] ?? E.WRITE_FAILED, ...(r.fieldErrors ? { fieldErrors: r.fieldErrors } : {}), ...(r.currentRevision ? { currentRevision: r.currentRevision } : {}),
    ...(r.existingId ? { existingId: r.existingId } : {}), ...(r.cycle ? { cycle: r.cycle } : {}) });
  /** @template T @param {() => T} fn @param {TprError} onError */
  const guarded = (fn, onError) => { try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  const at = () => now().toISOString();
  const fp = (/** @type {unknown} */ v) => sha256Hex(canonicalJson(v));
  const monitor = () => { if (!onThirdPartyRecorded) return { triggered: false, reason: 'Monitoring is not attached.' }; try { return onThirdPartyRecorded(); } catch { return { triggered: false, reason: 'Monitoring evaluation could not run.' }; } };
  /** @param {Record<string, any>} r @param {string} key @param {string[]} created */
  const saved = (r, key, created) => {
    if (!(created.includes(r.outcome) || r.outcome === 'replayed')) return failure(r);
    const fresh = created.includes(r.outcome);
    return { ok, status: fresh && r.outcome === 'created' ? 201 : 200, [key]: r[key], replayed: r.outcome === 'replayed', retired: r.outcome === 'record-retired',
      ...(r.aliasAdvisories ? { aliasAdvisories: r.aliasAdvisories } : {}), ...(r.unresolved !== undefined ? { unresolved: r.unresolved } : {}),
      monitoring: fresh ? monitor() : { triggered: false, reason: 'Replayed submission: nothing new was recorded.' } };
  };
  const common = { boundary: TPR_BOUNDARY, provenance: TPR_PROVENANCE };
  const idOk = (/** @type {keyof typeof ID_PATTERNS} */ kind, /** @type {unknown} */ id) => typeof id === 'string' && ID_PATTERNS[kind].test(id);
  /** @param {string} body @param {'json' | 'csv'} format @param {string} fileName */
  const exported = (body, format, fileName) => {
    if (Buffer.byteLength(body, 'utf8') > TPR_LIMITS.exportMaxBytes) return { ok: no, error: E.EXPORT_TOO_LARGE };
    return { ok, format, fileName, contentType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8', body, contentSha256: sha256Hex(body) };
  };
  const NV = 'Supplier evidence not verified';
  /** CSV rows shared by both exports. @param {Record<string, any>} d */
  const csvRows = (d) => [
    ...(d.suppliers ?? []).map((/** @type {any} */ s) => ({ record_type: 'SUPPLIER', id: s.supplierId, supplier_id: s.supplierId, name: s.name, classification_or_type: s.classification, status: s.relationshipStatus,
      revision: s.currentRevision, materiality: s.criticality, detail: [s.serviceRole, s.declaredJurisdiction ? `declared jurisdiction: ${s.declaredJurisdiction}` : null, s.declaredProviderGroup ? `declared group: ${s.declaredProviderGroup}` : null].filter(Boolean).join(' | '),
      provenance: s.provenanceType, verification: NV })),
    ...(d.offerings ?? []).map((/** @type {any} */ o) => ({ record_type: 'OFFERING', id: o.offeringId, supplier_id: o.supplierId, offering_id: o.offeringId, name: o.name, classification_or_type: o.offeringType,
      status: o.offeringStatus, revision: o.currentRevision, materiality: o.operationalCriticality, detail: `${o.deploymentModel} | ${o.dataProcessingRole}${o.declaredVersion ? ` | declared version ${o.declaredVersion}` : ''}`,
      provenance: o.provenanceType, verification: NV })),
    ...(d.subprocessors ?? []).map((/** @type {any} */ x) => ({ record_type: 'SUBPROCESSOR', id: x.subprocessorId, supplier_id: x.supplierId, offering_id: x.offeringId, name: x.subprocessorName, classification_or_type: x.role,
      status: x.declarationStatus, revision: x.currentRevision, detail: `${x.resolution} | ${x.basis}`, provenance: x.provenanceType, verification: NV })),
    ...(d.dependencies ?? []).map((/** @type {any} */ x) => ({ record_type: 'DEPENDENCY', id: x.dependencyId, system_id: x.systemId, supplier_id: x.supplierId, offering_id: x.offeringId, name: `${x.supplierName} — ${x.offeringName}`,
      classification_or_type: x.dependencyRole, status: x.dependencyStatus, revision: x.currentRevision, requirement: x.requirement, materiality: x.materiality,
      detail: `${x.dataUseContext} | alternative ${x.alternativeProvider}${x.lineageComponentId ? ` | QW21 ${x.lineageComponentId}` : ''}`, provenance: x.provenanceType, verification: 'Declared dependency — runtime use not confirmed' })),
    ...(d.assessments ?? []).filter(Boolean).map((/** @type {any} */ a) => ({ record_type: 'ASSESSMENT', id: a.assessmentId, system_id: a.systemId, supplier_id: a.supplierId, offering_id: a.offeringId,
      name: `${a.supplierName} — ${a.offeringName}`, classification_or_type: a.latest.pinned.questionnaireVersion, status: a.latest.currency ? a.latest.currency.currency : a.latest.integrity, revision: a.currentRevision,
      detail: a.latest.derivable ? `completeness ${a.latest.exposure.assessmentCompleteness.numerator}/${a.latest.exposure.assessmentCompleteness.denominator} | disposition ${a.latest.reviewDisposition} (local note) | ${Object.entries(a.latest.exposure.dimensions).map(([k, v]) => `${k}=${/** @type {any} */ (v).level}`).join('; ')}` : 'content digest mismatch — not derived',
      provenance: 'USER_DECLARED', verification: NV })),
    ...((d.concentration?.suppliers) ?? []).filter((/** @type {any} */ c) => c.activeDependencies > 0).map((/** @type {any} */ c) => ({ record_type: 'CONCENTRATION', id: c.supplierId, supplier_id: c.supplierId, name: c.name,
      status: c.thresholdReached ? 'THRESHOLD_REACHED' : 'BELOW_THRESHOLD', detail: `${c.systemsWithActiveDependency.numerator}/${c.systemsWithActiveDependency.denominator} systems with an ACTIVE dependency; ${c.systemsWithMandatoryDependency} with a MANDATORY dependency (threshold ${d.concentration.threshold}) — recorded indicator, no outage predicted`,
      verification: NV })),
  ];
  /** @param {URLSearchParams} params */
  const noQuery = (params) => { for (const k of params.keys()) return { ok: no, error: E.INVALID_INPUT, fieldErrors: { query: `Unsupported query parameter: ${k}.` } }; return null; };

  return {
    boundary: TPR_BOUNDARY, methods: METHODS, ruleIds: THIRD_PARTY_RULE_IDS,

    // ---- reads: supplier directory (global) --------------------------------------------------------------------
    /** @param {URLSearchParams} params */
    listSuppliers(params) {
      const q = validateSupplierListQuery(params); if (!q.ok) return q;
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprListSuppliers(q.value), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, ...r.value, filters: q.value, methods: METHODS, limitations: TPR_LIMITATIONS, ...common };
    },
    /** @param {unknown} supplierId */
    supplierDetail(supplierId) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprSupplier({ supplierId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      return { ok, ...r.value, ...common };
    },
    /** @param {unknown} supplierId @param {unknown} offeringId */
    offeringDetail(supplierId, offeringId) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      if (!idOk('offering', offeringId)) return { ok: no, error: E.OFFERING_NOT_FOUND };
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprOffering({ supplierId, offeringId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      if (r.value.notFound) return { ok: no, error: E.OFFERING_NOT_FOUND };
      return { ok, ...r.value, ...common };
    },
    /** @param {unknown} supplierId @param {unknown} subprocessorId */
    subprocessorDetail(supplierId, subprocessorId) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      if (!idOk('subprocessor', subprocessorId)) return { ok: no, error: E.SUBPROCESSOR_NOT_FOUND };
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprSubprocessor({ supplierId, subprocessorId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      if (r.value.notFound) return { ok: no, error: E.SUBPROCESSOR_NOT_FOUND };
      return { ok, ...r.value, ...common };
    },
    /** @param {URLSearchParams} params */
    concentration(params) {
      const q = noQuery(params); if (q) return q;
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprConcentration(), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, concentration: r.value, method: METHODS.concentration, ...common };
    },
    /** @param {unknown} supplierId @param {URLSearchParams} params */
    impact(supplierId, params) {
      const q = noQuery(params); if (q) return q;
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprImpact({ supplierId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      return { ok, impact: r.value, method: METHODS.impact, ...common };
    },
    /** @param {URLSearchParams} params */
    questionnaire(params) {
      const q = noQuery(params); if (q) return q;
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprQuestionnaire(), E.UNAVAILABLE); if (!r.ok) return r;
      if (r.value.current.integrity !== 'VERIFIED') return { ok: no, error: { ...E.UNAVAILABLE, message: 'The stored questionnaire version failed SHA-256 verification; it is not used. Nothing was changed.' } };
      return { ok, ...r.value, currentVersion: QUESTIONNAIRE_VERSION, controlCatalogVersion: CONTROL_CATALOG_VERSION, methods: METHODS, ...common };
    },
    /** Supplier-directory export: suppliers, offerings, subprocessor declarations and concentration (no evidence identifiers). @param {URLSearchParams} params */
    exportDirectory(params) {
      const q = validateExportQuery(params); if (!q.ok) return q;
      const d = directory(); if (!d.ok) return d;
      const r = guarded(() => store.tprGlobalExportData(), E.UNAVAILABLE); if (!r.ok) return r;
      const exportedAt = at();
      const stamp = exportedAt.slice(0, 19).replace(/[:T]/g, '-');
      if (q.value.format === 'csv') return exported(tprCsv({ exportedAt, scope: 'SUPPLIER_DIRECTORY', rows: csvRows(r.value), limitations: TPR_LIMITATIONS }), 'csv', `third-party-ai-suppliers_${stamp}.csv`);
      return exported(JSON.stringify({ exportSchemaVersion: EXPORT_SCHEMA_VERSION, scope: 'SUPPLIER_DIRECTORY', exportedAt, methods: METHODS, ...r.value, boundary: TPR_BOUNDARY, provenance: TPR_PROVENANCE,
        limitations: TPR_LIMITATIONS, supplierEvidence: 'NOT_VERIFIED' }, null, 2) + '\n', 'json', `third-party-ai-suppliers_${stamp}.json`);
    },

    // ---- reads: system scope -----------------------------------------------------------------------------------
    /** @param {unknown} systemId */
    overview(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.tprSystemOverview({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      const deps = /** @type {any[]} */ (r.value.dependencies);
      const act = deps.filter((x) => x.dependencyStatus === 'ACTIVE');
      return { ok, systemId: t.id, ...r.value, counts: { dependencies: deps.length, active: act.length, mandatoryActive: act.filter((x) => x.requirement === 'MANDATORY').length,
        withoutAssessment: act.filter((x) => !x.assessment).length, reassessmentDue: deps.filter((x) => x.assessment?.currency?.currency === 'REASSESSMENT_DUE').length,
        contextChanged: deps.filter((x) => x.assessment?.currency?.currency === 'CONTEXT_CHANGED').length, suppliers: new Set(act.map((x) => x.supplierId)).size },
        questionnaireVersion: QUESTIONNAIRE_VERSION, methods: METHODS, limitations: TPR_LIMITATIONS, ruleIds: THIRD_PARTY_RULE_IDS, ...common };
    },
    /** @param {unknown} systemId @param {unknown} dependencyId */
    dependencyDetail(systemId, dependencyId) {
      if (!idOk('dependency', dependencyId)) return { ok: no, error: E.DEPENDENCY_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.tprDependency({ systemId: t.id, dependencyId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.DEPENDENCY_NOT_FOUND };
      return { ok, systemId: t.id, ...r.value, ...common };
    },
    /** @param {unknown} systemId @param {unknown} assessmentId */
    assessmentDetail(systemId, assessmentId) {
      if (!idOk('assessment', assessmentId)) return { ok: no, error: E.ASSESSMENT_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.tprAssessment({ systemId: t.id, assessmentId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.ASSESSMENT_NOT_FOUND };
      return { ok, ...r.value, methods: METHODS, ...common };
    },
    /** @param {unknown} systemId @param {unknown} assessmentId @param {unknown} revision */
    assessmentRevision(systemId, assessmentId, revision) {
      if (!idOk('assessment', assessmentId)) return { ok: no, error: E.ASSESSMENT_NOT_FOUND };
      const rev = typeof revision === 'string' && /^[1-9][0-9]{0,5}$/.test(revision) ? Number(revision) : null;
      if (rev === null) return { ok: no, error: E.REVISION_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.tprAssessmentRevision({ systemId: t.id, assessmentId, revision: rev }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.ASSESSMENT_NOT_FOUND };
      if (r.value.notFound) return { ok: no, error: E.REVISION_NOT_FOUND };
      return { ok, systemId: t.id, ...r.value, methods: METHODS, ...common };
    },
    /** @param {unknown} systemId @param {URLSearchParams} params */
    lineageCandidates(systemId, params) {
      const q = noQuery(params); if (q) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.tprLineageCandidates({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, systemId: t.id, ...r.value };
    },
    /** The exact conditions the GMR-TPR rules read. @param {unknown} systemId */
    monitoringStatus(systemId) {
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.tprMonitoringStatus({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      const res = /** @type {any[]} */ (r.value.conditions);
      return { ok, systemId: t.id, ...r.value, ruleIds: THIRD_PARTY_RULE_IDS,
        note: r.value.available ? 'Conditions are evaluated from recorded declarations only; a recorded condition is not a verified supplier failure.'
          : 'A third-party record could not be fully read: GMR-TPR rules are not evaluated for this system and existing third-party alerts are kept (never cleared).',
        counts: { withoutAssessment: res.filter((x) => x.tpr001).length, evidenceProblems: res.filter((x) => x.tpr002).length, reassessmentDue: res.filter((x) => x.tpr003).length,
          contractualGaps: res.filter((x) => x.tpr004).length, concentration: res.filter((x) => x.tpr005).length, suspended: res.filter((x) => x.suspended).length } };
    },
    /** System export: dependencies, assessments (latest revision, derived), involved suppliers / subprocessors and their concentration rows. @param {unknown} systemId @param {URLSearchParams} params */
    exportSystem(systemId, params) {
      const q = validateExportQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.tprSystemExportData({ systemId: t.id }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      const exportedAt = at();
      const stamp = exportedAt.slice(0, 19).replace(/[:T]/g, '-');
      if (q.value.format === 'csv') return exported(tprCsv({ exportedAt, scope: t.id, rows: csvRows(r.value), limitations: TPR_LIMITATIONS }), 'csv', `third-party-ai-risk_${t.id}_${stamp}.csv`);
      return exported(JSON.stringify({ exportSchemaVersion: EXPORT_SCHEMA_VERSION, scope: 'AI_SYSTEM', exportedAt, methods: METHODS, ...r.value, boundary: TPR_BOUNDARY, provenance: TPR_PROVENANCE,
        limitations: TPR_LIMITATIONS, supplierEvidence: 'NOT_VERIFIED' }, null, 2) + '\n', 'json', `third-party-ai-risk_${t.id}_${stamp}.json`);
    },

    // ---- writes: supplier directory ----------------------------------------------------------------------------
    /** @param {unknown} body */
    registerSupplier(body) {
      const v = validateRegisterSupplierRequest(body); if (!v.ok) return v;
      const d0 = directory(); if (!d0.ok) return d0;
      const d = v.value.definition;
      const r = guarded(() => store.tprRegisterSupplier({ supplierId: generateId.supplier(generateUuid), definition: d, submissionKey: v.value.submissionKey, fingerprint: fp(['supplier', d]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'supplier', ['created']) : r;
    },
    /** @param {unknown} supplierId @param {unknown} body */
    reviseSupplier(supplierId, body) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      const v = validateRevisionRequest(body, 'supplier'); if (!v.ok) return v;
      const d0 = directory(); if (!d0.ok) return d0;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.tprReviseSupplier({ supplierId, changes, expectedRevision, changeReason, submissionKey, fingerprint: fp(['revise-supplier', supplierId, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'supplier', ['revised', 'record-retired']) : r;
    },
    /** @param {unknown} supplierId @param {unknown} body */
    registerOffering(supplierId, body) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      const v = validateRegisterOfferingRequest(body); if (!v.ok) return v;
      const d0 = directory(); if (!d0.ok) return d0;
      const d = v.value.definition;
      const r = guarded(() => store.tprRegisterOffering({ supplierId, offeringId: generateId.offering(generateUuid), definition: d, submissionKey: v.value.submissionKey, fingerprint: fp(['offering', supplierId, d]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'offering', ['created']) : r;
    },
    /** @param {unknown} supplierId @param {unknown} offeringId @param {unknown} body */
    reviseOffering(supplierId, offeringId, body) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      if (!idOk('offering', offeringId)) return { ok: no, error: E.OFFERING_NOT_FOUND };
      const v = validateRevisionRequest(body, 'offering'); if (!v.ok) return v;
      const d0 = directory(); if (!d0.ok) return d0;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.tprReviseOffering({ supplierId, offeringId, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-offering', supplierId, offeringId, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'offering', ['revised', 'record-retired']) : r;
    },
    /** @param {unknown} supplierId @param {unknown} body */
    declareSubprocessor(supplierId, body) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      const v = validateDeclareSubprocessorRequest(body); if (!v.ok) return v;
      const d0 = directory(); if (!d0.ok) return d0;
      const { submissionKey, ...declaration } = v.value;
      if (declaration.subprocessorSupplierId === supplierId) return { ok: no, error: E.SELF_REFERENCE, fieldErrors: { subprocessorSupplierId: 'A supplier cannot be declared as its own subprocessor.' } };
      const r = guarded(() => store.tprDeclareSubprocessor({ supplierId, subprocessorId: generateId.subprocessor(generateUuid), declaration, submissionKey, fingerprint: fp(['subprocessor', supplierId, declaration]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'subprocessor', ['created']) : r;
    },
    /** @param {unknown} supplierId @param {unknown} subprocessorId @param {unknown} body */
    reviseSubprocessor(supplierId, subprocessorId, body) {
      if (!idOk('supplier', supplierId)) return { ok: no, error: E.SUPPLIER_NOT_FOUND };
      if (!idOk('subprocessor', subprocessorId)) return { ok: no, error: E.SUBPROCESSOR_NOT_FOUND };
      const v = validateRevisionRequest(body, 'subprocessor'); if (!v.ok) return v;
      const d0 = directory(); if (!d0.ok) return d0;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.tprReviseSubprocessor({ supplierId, subprocessorId, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-subprocessor', supplierId, subprocessorId, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'subprocessor', ['revised', 'record-retired']) : r;
    },

    // ---- writes: system scope ----------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {unknown} body */
    declareDependency(systemId, body) {
      const v = validateDeclareDependencyRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { supplierId, offeringId, definition, submissionKey } = v.value;
      const r = guarded(() => store.tprDeclareDependency({ systemId: t.id, dependencyId: generateId.dependency(generateUuid), supplierId, offeringId, definition, submissionKey,
        fingerprint: fp(['dependency', t.id, supplierId, offeringId, definition]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'dependency', ['created']) : r;
    },
    /** @param {unknown} systemId @param {unknown} dependencyId @param {unknown} body */
    reviseDependency(systemId, dependencyId, body) {
      if (!idOk('dependency', dependencyId)) return { ok: no, error: E.DEPENDENCY_NOT_FOUND };
      const v = validateRevisionRequest(body, 'dependency'); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.tprReviseDependency({ systemId: t.id, dependencyId, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-dependency', t.id, dependencyId, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'dependency', ['revised', 'record-retired']) : r;
    },
    /** @param {unknown} systemId @param {unknown} body */
    recordAssessment(systemId, body) {
      const v = validateRecordAssessmentRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { dependencyId, content, submissionKey } = v.value;
      const r = guarded(() => store.tprRecordAssessment({ systemId: t.id, assessmentId: generateId.assessment(generateUuid), dependencyId, content, submissionKey,
        fingerprint: fp(['assessment', t.id, dependencyId, content]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'assessment', ['created']) : r;
    },
    /** @param {unknown} systemId @param {unknown} assessmentId @param {unknown} body */
    reviseAssessment(systemId, assessmentId, body) {
      if (!idOk('assessment', assessmentId)) return { ok: no, error: E.ASSESSMENT_NOT_FOUND };
      const v = validateReviseAssessmentRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { content, expectedRevision, revisionReason, materialChange, submissionKey } = v.value;
      const r = guarded(() => store.tprReviseAssessment({ systemId: t.id, assessmentId, content, expectedRevision, revisionReason, materialChange, submissionKey,
        fingerprint: fp(['revise-assessment', t.id, assessmentId, content, expectedRevision, revisionReason, materialChange]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'assessment', ['revised']) : r;
    },
  };
}
