/**
 * QUICKWIN-23 — regulatory crosswalks, standards mapping & governance requirements traceability (application service).
 *
 * Orchestration only:
 *   1. system-scoped requests resolve the system through the registry (fixtures read-only, unknown ids 404); catalog
 *      requests need only an available store;
 *   2. the request is validated (regulatoryCrosswalkContract.mjs); compliance / certification / legal-approval /
 *      high-risk, verification, actor, server-result, URL-fetch and credential-shaped input is refused;
 *   3. a reused submission key is answered from the stored record (idempotent replay);
 *   4. the store re-checks every requirement / edition / control / evidence / record reference, legal-force rule,
 *      duplicate and expected revision inside one IMMEDIATE transaction;
 *   5. the pure domain derives traceability states, coverage counts, literal edition comparisons and the CSV;
 *   6. after any system-scoped write, the existing QUICKWIN-16 monitoring evaluation runs once (GMR-REG rules).
 * Nothing here determines legal applicability, classifies a system as high-risk, certifies compliance, fetches a
 * source, or changes a risk decision, control mapping, evidence record, review, monitoring result or authorization.
 */
import {
  RCW_ERROR_CATALOG, RCW_BOUNDARY, RCW_PROVENANCE, RCW_LIMITATIONS, RCW_LIMITS, METHODS, EXPORT_SCHEMA_VERSION, ID_PATTERNS, RCW_SETTINGS, SEED_CATALOG_VERSION, CONTROL_CATALOG_VERSION, SYSTEM_ID_PATTERN,
  APPLICABILITY_REVISABLE, CROSSWALK_REVISABLE,
  validateRegisterDocumentRequest, validateRegisterEditionRequest, validateRegisterRequirementRequest, validateReviseRequirementRequest, validateRecordApplicabilityRequest, validateRecordCrosswalkRequest,
  validateRevisionRequest, validateCoverageQuery, validateCompareQuery, validateExportQuery, generateId,
} from '../contracts/regulatoryCrosswalkContract.mjs';
import { REGULATORY_RULE_IDS } from '../contracts/governanceAlertContract.mjs';
import { GOVERNANCE_CONTROLS } from '../domain/governanceControlCatalog.mjs';
import { canonicalJson } from '../domain/aiLineage.mjs';
import { crosswalkCsv } from '../domain/regulatoryCrosswalk.mjs';

const E = RCW_ERROR_CATALOG;
const ok = /** @type {const} */ (true);
const no = /** @type {const} */ (false);

/**
 * @typedef {{ code: string, status: number, message: string }} RcwError
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any> } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: any,
 *   sha256Hex: (text: string) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 *   onRegulatoryRecorded?: () => Record<string, any>,
 * }} deps
 */
export function createRegulatoryCrosswalkService({ resolveSystem, store, sha256Hex, generateUuid, now, onRegulatoryRecorded }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, id: string } | { ok: false, error: RcwError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (!r.ok) {
      const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
      return { ok: no, error: map[r.reason] ?? E.UNAVAILABLE };
    }
    if (!usable()) return { ok: no, error: E.UNAVAILABLE };
    return { ok, id: String(r.record.id) };
  };
  /** @returns {{ ok: true } | { ok: false, error: RcwError }} */
  const catalogReady = () => (usable() ? { ok } : { ok: no, error: E.UNAVAILABLE });
  /** @type {Record<string, RcwError>} */
  const OUTCOME = {
    'system-not-found': E.NOT_FOUND, 'system-retired': E.RETIRED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT, capacity: E.CAPACITY, 'no-change': E.NO_CHANGE,
    'document-not-found': E.DOCUMENT_NOT_FOUND, 'edition-not-found': E.EDITION_NOT_FOUND, 'requirement-not-found': E.REQUIREMENT_NOT_FOUND, 'applicability-not-found': E.APPLICABILITY_NOT_FOUND,
    'crosswalk-not-found': E.CROSSWALK_NOT_FOUND, 'control-not-found': E.CONTROL_NOT_FOUND, 'duplicate-document': E.DUPLICATE_DOCUMENT, 'duplicate-edition': E.DUPLICATE_EDITION,
    'duplicate-requirement': E.DUPLICATE_REQUIREMENT, 'applicability-exists': E.APPLICABILITY_EXISTS, 'duplicate-crosswalk': E.DUPLICATE_CROSSWALK, 'supersession-invalid': E.SUPERSESSION_INVALID,
    'edition-superseded': E.EDITION_SUPERSEDED, 'legal-force': E.LEGAL_FORCE_NOT_SUPPORTED, 'evidence-not-found': E.EVIDENCE_NOT_FOUND, 'evidence-not-admissible': E.EVIDENCE_NOT_ADMISSIBLE,
    'record-not-found': E.RECORD_NOT_FOUND, 'retired-record': E.RETIRED_RECORD, 'different-documents': E.INVALID_INPUT, invalid: E.INVALID_INPUT,
  };
  /** @param {Record<string, any>} r */
  const failure = (r) => ({ ok: no, error: r.error ?? OUTCOME[r.outcome] ?? E.WRITE_FAILED, ...(r.fieldErrors ? { fieldErrors: r.fieldErrors } : {}), ...(r.currentRevision ? { currentRevision: r.currentRevision } : {}) });
  /** @template T @param {() => T} fn @param {RcwError} onError */
  const guarded = (fn, onError) => { try { return { ok, value: fn() }; } catch { return { ok: no, error: onError }; } };
  const at = () => now().toISOString();
  const fp = (/** @type {unknown} */ v) => sha256Hex(canonicalJson(v));
  const monitor = () => { if (!onRegulatoryRecorded) return { triggered: false, reason: 'Monitoring is not attached.' }; try { return onRegulatoryRecorded(); } catch { return { triggered: false, reason: 'Monitoring evaluation could not run.' }; } };
  /**
   * Catalog writes also run one evaluation: a requirement revision or an edition supersession can make pinned
   * applicability / crosswalk records outdated (GMR-REG-003) for every system.
   * @param {Record<string, any>} r @param {string} key @param {string[]} created
   */
  const saved = (r, key, created) => {
    if (!(created.includes(r.outcome) || r.outcome === 'replayed')) return failure(r);
    const fresh = created.includes(r.outcome);
    return { ok, status: fresh && r.outcome === 'created' ? 201 : 200, [key]: r[key], replayed: r.outcome === 'replayed', retired: r.outcome === 'retired',
      monitoring: fresh ? monitor() : { triggered: false, reason: 'Replayed submission: nothing new was recorded.' } };
  };
  const common = { boundary: RCW_BOUNDARY, provenance: RCW_PROVENANCE };
  const idOk = (/** @type {keyof typeof ID_PATTERNS} */ kind, /** @type {unknown} */ id) => typeof id === 'string' && ID_PATTERNS[kind].test(id);
  /** @param {string} body @param {'json' | 'csv'} format @param {string} fileName */
  const exported = (body, format, fileName) => {
    if (Buffer.byteLength(body, 'utf8') > RCW_LIMITS.exportMaxBytes) return { ok: no, error: E.EXPORT_TOO_LARGE };
    return { ok, format, fileName, contentType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8', body, contentSha256: sha256Hex(body) };
  };
  /** @param {URLSearchParams} params */
  const noQuery = (params) => { for (const k of params.keys()) return { ok: no, error: E.INVALID_INPUT, fieldErrors: { query: `Unsupported query parameter: ${k}.` } }; return null; };
  const controls = GOVERNANCE_CONTROLS.map((c) => ({ controlId: c.controlId, title: c.title, category: c.category }));
  const licensedDoc = (/** @type {Record<string, any>} */ d) => d.classification === 'MANAGEMENT_SYSTEM_STANDARD' || /\bISO\b/i.test(String(d.citation));

  return {
    boundary: RCW_BOUNDARY, methods: METHODS, ruleIds: REGULATORY_RULE_IDS,

    // ---- catalog (global) ------------------------------------------------------------------------------------------
    /** @param {URLSearchParams} params */
    catalog(params) {
      const q = noQuery(params); if (q) return q;
      const d = catalogReady(); if (!d.ok) return d;
      const r = guarded(() => store.rcwCatalog(), E.UNAVAILABLE); if (!r.ok) return r;
      return { ok, ...r.value, controls, controlCatalogVersion: CONTROL_CATALOG_VERSION, settings: RCW_SETTINGS, methods: METHODS, limitations: RCW_LIMITATIONS, ...common };
    },
    /** @param {unknown} documentId */
    document(documentId) {
      if (!idOk('document', documentId)) return { ok: no, error: E.DOCUMENT_NOT_FOUND };
      const d = catalogReady(); if (!d.ok) return d;
      const r = guarded(() => store.rcwDocument(documentId), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.DOCUMENT_NOT_FOUND };
      return { ok, ...r.value, ...common };
    },
    /** @param {unknown} requirementId */
    requirement(requirementId) {
      if (!idOk('requirement', requirementId)) return { ok: no, error: E.REQUIREMENT_NOT_FOUND };
      const d = catalogReady(); if (!d.ok) return d;
      const r = guarded(() => store.rcwRequirement(requirementId), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.REQUIREMENT_NOT_FOUND };
      return { ok, ...r.value, ...common };
    },
    /** Literal comparison of two explicitly selected editions of one document. @param {URLSearchParams} params @param {unknown} [systemId] */
    compare(params, systemId) {
      const q = validateCompareQuery(params); if (!q.ok) return q;
      /** @type {string | null} */
      let sid = null;
      if (systemId !== undefined) { const t = resolve(systemId); if (!t.ok) return t; sid = t.id; } else { const d = catalogReady(); if (!d.ok) return d; }
      const r = guarded(() => store.rcwCompare({ ...q.value, systemId: sid }), E.UNAVAILABLE); if (!r.ok) return r;
      if (r.value.outcome === 'different-documents') return { ok: no, error: E.INVALID_INPUT, fieldErrors: { query: 'Editions can only be compared within the same reference document.' } };
      if (r.value.outcome !== 'ok') return failure(r.value);
      const { outcome: _o, ...rest } = r.value;
      return { ok, ...rest, systemId: sid, methods: METHODS, ...common };
    },
    /** @param {unknown} body */
    registerDocument(body) {
      const v = validateRegisterDocumentRequest(body); if (!v.ok) return v;
      const d = catalogReady(); if (!d.ok) return d;
      const { definition, firstEdition, submissionKey } = v.value;
      const r = guarded(() => store.rcwRegisterDocument({ documentId: generateId.document(generateUuid), editionId: generateId.edition(generateUuid), definition, firstEdition, submissionKey,
        fingerprint: fp(['document', definition, firstEdition]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'document', ['created']) : r;
    },
    /** @param {unknown} documentId @param {unknown} body */
    registerEdition(documentId, body) {
      if (!idOk('document', documentId)) return { ok: no, error: E.DOCUMENT_NOT_FOUND };
      const v = validateRegisterEditionRequest(body); if (!v.ok) return v;
      const d = catalogReady(); if (!d.ok) return d;
      const { edition, submissionKey } = v.value;
      const r = guarded(() => store.rcwRegisterEdition({ documentId, editionId: generateId.edition(generateUuid), edition, submissionKey, fingerprint: fp(['edition', documentId, edition]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'edition', ['created']) : r;
    },
    /** @param {unknown} editionId @param {unknown} body */
    registerRequirement(editionId, body) {
      if (!idOk('edition', editionId)) return { ok: no, error: E.EDITION_NOT_FOUND };
      const d = catalogReady(); if (!d.ok) return d;
      const ctx = guarded(() => store.rcwEdition(editionId), E.UNAVAILABLE); if (!ctx.ok) return ctx;
      if (!ctx.value) return { ok: no, error: E.EDITION_NOT_FOUND };
      const v = validateRegisterRequirementRequest(body, { licensed: licensedDoc(ctx.value.document) }); if (!v.ok) return v;
      const { requirementKey, attributes, submissionKey } = v.value;
      const r = guarded(() => store.rcwRegisterRequirement({ editionId, requirementId: generateId.requirement(generateUuid), requirementKey, attributes, submissionKey,
        fingerprint: fp(['requirement', editionId, requirementKey, attributes]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'requirement', ['created']) : r;
    },
    /** @param {unknown} requirementId @param {unknown} body */
    reviseRequirement(requirementId, body) {
      if (!idOk('requirement', requirementId)) return { ok: no, error: E.REQUIREMENT_NOT_FOUND };
      const v = validateReviseRequirementRequest(body); if (!v.ok) return v;
      const d = catalogReady(); if (!d.ok) return d;
      const { changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.rcwReviseRequirement({ requirementId, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-requirement', requirementId, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'requirement', ['revised']) : r;
    },

    // ---- system scope ---------------------------------------------------------------------------------------------
    /** @param {unknown} systemId @param {URLSearchParams} params */
    overview(systemId, params) {
      const q = validateCoverageQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.rcwSystemOverview({ systemId: t.id, editionId: q.value.editionId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      if (r.value.outcome !== 'ok') return failure(r.value);
      const { outcome: _o, ...rest } = r.value;
      const rows = /** @type {any[]} */ (rest.requirements).filter((x) => (!q.value.category || x.requirement.category === q.value.category) && (!q.value.status || x.status === q.value.status));
      return { ok, systemId: t.id, ...rest, requirements: rows, filters: q.value, controls, controlCatalogVersion: CONTROL_CATALOG_VERSION, seedCatalogVersion: SEED_CATALOG_VERSION,
        settings: RCW_SETTINGS, methods: METHODS, limitations: RCW_LIMITATIONS, ruleIds: REGULATORY_RULE_IDS, ...common };
    },
    /** @param {unknown} systemId @param {unknown} assessmentId */
    applicabilityDetail(systemId, assessmentId) {
      if (!idOk('applicability', assessmentId)) return { ok: no, error: E.APPLICABILITY_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.rcwApplicabilityDetail({ systemId: t.id, assessmentId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.APPLICABILITY_NOT_FOUND };
      return { ok, systemId: t.id, ...r.value, ...common };
    },
    /** @param {unknown} systemId @param {unknown} crosswalkId */
    crosswalkDetail(systemId, crosswalkId) {
      if (!idOk('crosswalk', crosswalkId)) return { ok: no, error: E.CROSSWALK_NOT_FOUND };
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.rcwCrosswalkDetail({ systemId: t.id, crosswalkId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.CROSSWALK_NOT_FOUND };
      return { ok, systemId: t.id, ...r.value, methods: METHODS, ...common };
    },
    /** @param {unknown} systemId @param {unknown} body */
    recordApplicability(systemId, body) {
      const v = validateRecordApplicabilityRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { requirementId, definition, submissionKey } = v.value;
      const r = guarded(() => store.rcwRecordApplicability({ systemId: t.id, assessmentId: generateId.applicability(generateUuid), requirementId, definition, submissionKey,
        fingerprint: fp(['applicability', t.id, requirementId, definition]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'applicability', ['created']) : r;
    },
    /** @param {unknown} systemId @param {unknown} assessmentId @param {unknown} body */
    reviseApplicability(systemId, assessmentId, body) {
      if (!idOk('applicability', assessmentId)) return { ok: no, error: E.APPLICABILITY_NOT_FOUND };
      const v = validateRevisionRequest(body, APPLICABILITY_REVISABLE); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { retire, changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.rcwReviseApplicability({ systemId: t.id, assessmentId, retire, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-applicability', t.id, assessmentId, retire, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'applicability', ['revised', 'retired']) : r;
    },
    /** @param {unknown} systemId @param {unknown} body */
    recordCrosswalk(systemId, body) {
      const v = validateRecordCrosswalkRequest(body); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { requirementId, controlId, definition, submissionKey } = v.value;
      const r = guarded(() => store.rcwRecordCrosswalk({ systemId: t.id, crosswalkId: generateId.crosswalk(generateUuid), requirementId, controlId, definition, submissionKey,
        fingerprint: fp(['crosswalk', t.id, requirementId, controlId, definition]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'crosswalk', ['created']) : r;
    },
    /** @param {unknown} systemId @param {unknown} crosswalkId @param {unknown} body */
    reviseCrosswalk(systemId, crosswalkId, body) {
      if (!idOk('crosswalk', crosswalkId)) return { ok: no, error: E.CROSSWALK_NOT_FOUND };
      const v = validateRevisionRequest(body, CROSSWALK_REVISABLE); if (!v.ok) return v;
      const t = resolve(systemId); if (!t.ok) return t;
      const { retire, changes, expectedRevision, changeReason, submissionKey } = v.value;
      const r = guarded(() => store.rcwReviseCrosswalk({ systemId: t.id, crosswalkId, retire, changes, expectedRevision, changeReason, submissionKey,
        fingerprint: fp(['revise-crosswalk', t.id, crosswalkId, retire, changes, expectedRevision, changeReason]), at: at() }), E.WRITE_FAILED);
      return r.ok ? saved(r.value, 'crosswalk', ['revised', 'retired']) : r;
    },
    /** JSON or CSV traceability export for one system. @param {unknown} systemId @param {URLSearchParams} params */
    exportSystem(systemId, params) {
      const q = validateExportQuery(params); if (!q.ok) return q;
      const t = resolve(systemId); if (!t.ok) return t;
      const r = guarded(() => store.rcwSystemExportData({ systemId: t.id, editionId: q.value.editionId }), E.UNAVAILABLE); if (!r.ok) return r;
      if (!r.value) return { ok: no, error: E.NOT_FOUND };
      if (r.value.outcome !== 'ok') return failure(r.value);
      const { outcome: _o, ...data } = r.value;
      const exportedAt = at();
      const stamp = exportedAt.slice(0, 19).replace(/[:T]/g, '-');
      const base = `regulatory-crosswalks_${t.id}_${stamp}`;
      if (q.value.format === 'csv') {
        const docs = new Map(/** @type {any[]} */ (data.documents).map((d) => [d.documentId, d]));
        const statusOf = new Map(/** @type {any[]} */ (data.editions).flatMap((e) => e.requirements.map((/** @type {any} */ x) => [x.requirement.requirementId, x.status])));
        /** @type {Array<Record<string, unknown>>} */
        const rows = [];
        for (const e of /** @type {any[]} */ (data.editions)) {
          const d = docs.get(e.edition.documentId);
          rows.push({ record_type: 'COVERAGE', record_id: e.edition.editionId, document: d?.title, classification: d?.classification, legal_force: d?.legalForce, edition: e.edition.editionLabel,
            notes: e.coverage.state === 'NOT_DETERMINED' ? `NOT_DETERMINED — ${e.coverage.notDeterminedReason}`
              : `${e.coverage.crosswalkCoverage.numerator} of ${e.coverage.crosswalkCoverage.denominator} applicable requirements with an eligible reviewed control mapping; ${e.coverage.evidenceReferences.numerator} of ${e.coverage.evidenceReferences.denominator} with available evidence references. Not a compliance percentage.` });
        }
        for (const a of /** @type {any[]} */ (data.applicability)) rows.push({ record_type: 'APPLICABILITY', record_id: a.assessmentId, revision: a.revision, document: a.documentTitle, classification: a.classification,
          legal_force: a.legalForce, edition: a.editionLabel, requirement_key: a.requirementKey, disposition: a.disposition, operator_role: a.operatorRole, requirement_status: statusOf.get(a.requirementId) ?? '',
          declared_reviewer: a.declaredReviewer ? `${a.declaredReviewer} (unverified)` : '', notes: [a.status, a.dispositionMeaning, a.rationale, a.referenceOutdated ? 'references an outdated requirement version' : null].filter(Boolean).join(' | ') });
        for (const x of /** @type {any[]} */ (data.crosswalks)) rows.push({ record_type: 'CROSSWALK', record_id: x.crosswalkId, revision: x.revision, document: x.documentTitle, classification: x.classification,
          edition: x.editionLabel, requirement_key: x.requirementKey, control_id: x.controlId, relationship: x.relationship, review_disposition: x.reviewDisposition, traceability_state: x.traceabilityState,
          requirement_status: statusOf.get(x.requirementId) ?? '', evidence_references: x.evidenceLinks.map((/** @type {any} */ l) => `${l.evidenceId}=${l.liveState}`).join('; '),
          record_references: x.recordLinks.map((/** @type {any} */ l) => `${l.recordType}:${l.recordId}=${l.liveState}`).join('; '), declared_reviewer: x.declaredReviewer ? `${x.declaredReviewer} (unverified)` : '',
          notes: [x.status, x.rationale, 'evidence adequacy NOT_EVALUATED'].join(' | ') });
        return exported(crosswalkCsv({ systemId: t.id, generatedAt: exportedAt, limitations: RCW_LIMITATIONS }, rows), 'csv', `${base}.csv`);
      }
      return exported(JSON.stringify({ exportSchemaVersion: EXPORT_SCHEMA_VERSION, exportedAt, scope: q.value.editionId ? 'EDITION' : 'ALL_RECORDED_EDITIONS', editionId: q.value.editionId, ...data,
        controlCatalogVersion: CONTROL_CATALOG_VERSION, seedCatalogVersion: SEED_CATALOG_VERSION, methods: METHODS, boundary: RCW_BOUNDARY, provenance: RCW_PROVENANCE, limitations: RCW_LIMITATIONS,
        complianceDetermination: 'NOT_PERFORMED', legalDetermination: 'NOT_PERFORMED' }, null, 2) + '\n', 'json', `${base}.json`);
    },
    /** For the router: only syntactically valid system ids reach the registry. */
    systemIdPattern: SYSTEM_ID_PATTERN,
  };
}
