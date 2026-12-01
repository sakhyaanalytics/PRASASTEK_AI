/**
 * QUICKWIN-14 — evidence submission & management (application service).
 *
 * Orchestration only:
 *   1. the system id is resolved through the registry (fixtures are read-only, unknown ids 404);
 *   2. the request is validated (evidenceContract.mjs): size, type, content signature, safe display
 *      name, strict base64, no server-decided fields;
 *   3. an optional assessment reference must be a STORED assessment of this same system (read from
 *      the Persistent Local Governance History); its context is snapshotted from that stored record;
 *   4. the SHA-256 digest and size are computed here from the received bytes;
 *   5. the registry store writes artifact bytes, metadata and the SUBMITTED event in one transaction
 *      (replay, retired, mapping-ownership and capacity checks happen inside it).
 * It never changes a control mapping, a risk decision, the assessment history, authorization,
 * lifecycle stage or owner, never reads document content beyond the type check, and never asserts an
 * actor or a verification.
 */
import {
  validateCreateEvidenceRequest, validateUpdateEvidenceRequest, validateIntegrityCheckRequest, validateEvidenceHistoryQuery, compareIntegrity,
  generateEvidenceId, generateEvidenceEventId, EVIDENCE_ERROR_CATALOG, EVIDENCE_ID_PATTERN, EVIDENCE_PER_SYSTEM_MAX, EVIDENCE_STORAGE_MAX_BYTES,
  EVIDENCE_HISTORY_CAPACITY, EVIDENCE_SOURCE, EVIDENCE_VALIDATION_STATUS, EVIDENCE_STATUSES, INTEGRITY_MEANING,
} from '../contracts/evidenceContract.mjs';
import { contextFromAssessment } from '../contracts/controlMappingContract.mjs';

const E = EVIDENCE_ERROR_CATALOG;

/**
 * @typedef {{ code: string, status: number, message: string }} EvidenceError
 * @typedef {{ eventId: string, result: string, checkedAt: string }} IntegritySummary
 * @param {{
 *   resolveSystem: (id: unknown) => ({ ok: true, record: Record<string, any>, revision: number } | { ok: false, reason: 'fixture' | 'invalid-id' | 'not-found' | 'unavailable' }),
 *   store: {
 *     status: () => { available: boolean },
 *     createEvidence: (input: any) => any, updateEvidenceStatus: (input: any) => any, recordIntegrityCheck: (input: any) => any,
 *     readEvidenceArtifact: (q: { systemId: string, evidenceId: string }) => any,
 *     listEvidence: (q: { systemId: string, limit: number }) => any,
 *     evidenceHistory: (q: { systemId: string, evidenceId: string, limit: number }) => any,
 *     allEvidence: (limit: number) => { records: Record<string, any>[], integrity: Map<string, IntegritySummary>, unreadableRecords: number },
 *   } | null,
 *   findAssessment: (eventId: string) => ({ ok: true, record: Record<string, any> | null } | { ok: false }),
 *   latestAssessment: (systemId: string) => ({ ok: true, record: Record<string, any> | null } | { ok: false }),
 *   sha256Hex: (bytes: Uint8Array) => string,
 *   generateUuid: () => string,
 *   now: () => Date,
 * }} deps
 */
export function createEvidenceService({ resolveSystem, store, findAssessment, latestAssessment, sha256Hex, generateUuid, now }) {
  const usable = () => { try { return store !== null && store.status().available; } catch { return false; } };
  /** @param {unknown} systemId @returns {{ ok: true, record: Record<string, any> } | { ok: false, error: EvidenceError }} */
  const resolve = (systemId) => {
    const r = resolveSystem(systemId);
    if (r.ok) return r;
    const map = { fixture: E.FIXTURE_READ_ONLY, 'invalid-id': E.INVALID_SYSTEM_ID, 'not-found': E.NOT_FOUND, unavailable: E.UNAVAILABLE };
    return { ok: false, error: map[r.reason] ?? E.UNAVAILABLE };
  };
  /** @param {Record<string, any>} r @param {IntegritySummary | null | undefined} integrity */
  const view = (r, integrity) => ({ ...r, latestIntegrityCheck: integrity ?? null, validationStatus: EVIDENCE_VALIDATION_STATUS });
  /** @param {Record<string, any>} ev */
  const integrityOf = (ev) => (ev.eventType === 'INTEGRITY_CHECKED' ? { eventId: ev.eventId, result: ev.integrityResult, checkedAt: ev.recordedAt } : null);
  /** @param {string} id */
  const latestView = (id) => {
    try {
      const r = latestAssessment(id);
      return r.ok ? { available: true, assessment: contextFromAssessment(/** @type {any} */ (r.record)) } : { available: false, assessment: null };
    } catch { return { available: false, assessment: null }; }
  };
  /** @param {{ outcome: string }} r */
  const failure = (r) => {
    /** @type {Record<string, EvidenceError>} */
    const map = {
      'not-found': E.NOT_FOUND, 'evidence-not-found': E.EVIDENCE_NOT_FOUND, retired: E.NOT_SUPPORTED, stale: E.STALE_REVISION, 'submission-conflict': E.SUBMISSION_CONFLICT,
      'invalid-transition': E.INVALID_TRANSITION, 'invalid-reference': E.INVALID_REFERENCE, 'invalid-mapping': E.INVALID_REFERENCE, capacity: E.CAPACITY,
    };
    return map[r.outcome] ?? E.WRITE_FAILED;
  };
  /** @param {unknown} evidenceId */
  const validEvidenceId = (evidenceId) => typeof evidenceId === 'string' && EVIDENCE_ID_PATTERN.test(evidenceId);

  return {
    /**
     * Evidence records of one registered system (newest first, bounded) with each record's latest
     * integrity check, plus the system's latest recorded assessment (Not Assessed => null).
     * @param {unknown} systemId @param {URLSearchParams} params
     */
    list(systemId, params) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if ([...params.keys()].length) return { ok: /** @type {const} */ (false), error: E.INVALID_INPUT };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      let page;
      try { page = store.listEvidence({ systemId: id, limit: EVIDENCE_PER_SYSTEM_MAX }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      if (!page.found) return { ok: /** @type {const} */ (false), error: E.NOT_FOUND };
      return {
        ok: /** @type {const} */ (true), systemId: id, system: page.record, latestAssessment: latestView(id),
        records: page.records.map((/** @type {any} */ r) => view(r, page.integrity.get(r.evidenceId))), total: page.total, unreadableRecords: page.unreadableRecords,
      };
    },

    /**
     * @param {unknown} systemId @param {unknown} body
     * @returns {{ ok: true, status: 200 | 201, record: Record<string, any>, event: Record<string, any>, replayed: boolean }
     *   | { ok: false, error: EvidenceError, fieldErrors?: Record<string, string> }}
     */
    create(systemId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      const v = validateCreateEvidenceRequest(body);
      if (!v.ok) return { ok: false, error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: false, error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const { title, description, category, fileName, mediaType, content, controlMappingId, assessmentEventId, submissionKey } = v.value;
      /** @type {ReturnType<typeof contextFromAssessment>} */
      let ctx = null;
      if (assessmentEventId !== null) {
        let found;
        try { found = findAssessment(assessmentEventId); } catch { found = { ok: false }; }
        if (!found.ok) return { ok: false, error: E.UNAVAILABLE };
        const rec = /** @type {{ ok: true, record: Record<string, any> | null }} */ (found).record;
        // An assessment of another system and an unknown id are refused identically.
        if (!rec || rec.aiSystemId !== id) return { ok: false, error: E.INVALID_REFERENCE, fieldErrors: { assessmentEventId: 'No recorded risk assessment of this AI system has this identifier.' } };
        ctx = contextFromAssessment(/** @type {any} */ (rec));
      }
      const sha256 = sha256Hex(content);
      const fingerprint = JSON.stringify([id, title, description, category, fileName, mediaType, content.length, sha256, controlMappingId, assessmentEventId]);
      let r;
      try {
        r = store.createEvidence({
          systemId: id, controlMappingId, submissionKey, fingerprint, content, perSystemMax: EVIDENCE_PER_SYSTEM_MAX, storageMaxBytes: EVIDENCE_STORAGE_MAX_BYTES,
          build: (/** @type {{ controlMapping: any }} */ x) => {
            const at = now().toISOString();
            const evidenceId = generateEvidenceId(generateUuid);
            return {
              record: {
                evidenceId, systemId: id, title, description, category, fileName, mediaType, sizeBytes: content.length, sha256,
                controlMapping: x.controlMapping, assessmentContext: ctx, status: 'SUBMITTED', statusReason: null, statusChangedAt: null, supersededByEvidenceId: null,
                submittedAt: at, revision: 1, source: EVIDENCE_SOURCE, submittedBy: null, actorVerification: 'unverified',
              },
              event: {
                eventId: generateEvidenceEventId(generateUuid), evidenceId, systemId: id, eventType: 'SUBMITTED', previousStatus: null, newStatus: 'SUBMITTED',
                reason: null, supersededByEvidenceId: null, integrityResult: null, computedSha256: null, recordedAt: at, resultingRevision: 1, recordedBy: null, actorVerification: 'unverified',
              },
            };
          },
        });
      } catch { return { ok: false, error: E.WRITE_FAILED }; }
      if (r.outcome === 'created' || r.outcome === 'replayed') {
        const replayed = r.outcome === 'replayed';
        return { ok: true, status: replayed ? 200 : 201, record: view(r.record, null), event: r.event, replayed };
      }
      if (r.outcome === 'invalid-mapping') return { ok: false, error: E.INVALID_REFERENCE, fieldErrors: { controlMappingId: 'No control mapping of this AI system has this identifier.' } };
      return { ok: false, error: failure(r) };
    },

    /**
     * One evidence record with its bounded newest-first history (GET …/{evidenceId} and …/history).
     * @param {unknown} systemId @param {unknown} evidenceId @param {URLSearchParams} params
     */
    history(systemId, evidenceId, params) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validEvidenceId(evidenceId)) return { ok: /** @type {const} */ (false), error: E.INVALID_EVIDENCE_ID };
      const q = validateEvidenceHistoryQuery(params);
      if (!q.ok) return q;
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      let page;
      try { page = store.evidenceHistory({ systemId: id, evidenceId: /** @type {string} */ (evidenceId), limit: q.limit }); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      if (!page.found) return { ok: /** @type {const} */ (false), error: page.missing === 'system' ? E.NOT_FOUND : E.EVIDENCE_NOT_FOUND };
      return {
        ok: /** @type {const} */ (true), systemId: id, record: view(page.evidence, page.latestIntegrity), latestAssessment: latestView(id),
        events: page.events, total: page.total, limit: q.limit, unreadableRecords: page.unreadableRecords,
      };
    },

    /**
     * Administrative lifecycle change (Withdrawn / Superseded). Never deletes or rewrites the artifact.
     * @param {unknown} systemId @param {unknown} evidenceId @param {unknown} body
     */
    update(systemId, evidenceId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validEvidenceId(evidenceId)) return { ok: /** @type {const} */ (false), error: E.INVALID_EVIDENCE_ID };
      const v = validateUpdateEvidenceRequest(body);
      if (!v.ok) return { ok: /** @type {const} */ (false), error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const evId = /** @type {string} */ (evidenceId);
      const { status, reason, supersededByEvidenceId, expectedRevision, submissionKey } = v.value;
      const fingerprint = JSON.stringify([id, evId, status, reason, supersededByEvidenceId, expectedRevision]);
      let r;
      try {
        r = store.updateEvidenceStatus({
          systemId: id, evidenceId: evId, status, supersededBy: supersededByEvidenceId, expectedRevision, submissionKey, fingerprint, historyCapacity: EVIDENCE_HISTORY_CAPACITY,
          buildEvent: (/** @type {{ resultingRevision: number }} */ x) => ({
            eventId: generateEvidenceEventId(generateUuid), evidenceId: evId, systemId: id, eventType: status, previousStatus: 'SUBMITTED', newStatus: status, reason,
            supersededByEvidenceId, integrityResult: null, computedSha256: null, recordedAt: now().toISOString(), resultingRevision: x.resultingRevision, recordedBy: null, actorVerification: 'unverified',
          }),
        });
      } catch { return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED }; }
      if (r.outcome === 'applied' || r.outcome === 'replayed') {
        const replayed = r.outcome === 'replayed';
        return { ok: /** @type {const} */ (true), status: replayed ? 200 : 201, record: view(r.record, null), event: r.event, replayed };
      }
      if (r.outcome === 'invalid-reference') return { ok: /** @type {const} */ (false), error: E.INVALID_REFERENCE, fieldErrors: { supersededByEvidenceId: 'The replacement must be a different Submitted evidence record of this AI system.' } };
      return { ok: /** @type {const} */ (false), error: failure(r) };
    },

    /**
     * Recompute the SHA-256 digest of the stored bytes, compare with the recorded digest/size and
     * record the result in the evidence history.
     * @param {unknown} systemId @param {unknown} evidenceId @param {unknown} body
     */
    checkIntegrity(systemId, evidenceId, body) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validEvidenceId(evidenceId)) return { ok: /** @type {const} */ (false), error: E.INVALID_EVIDENCE_ID };
      const v = validateIntegrityCheckRequest(body);
      if (!v.ok) return { ok: /** @type {const} */ (false), error: v.error, fieldErrors: v.fieldErrors };
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      const id = String(target.record.id);
      const evId = /** @type {string} */ (evidenceId);
      let r;
      try {
        r = store.recordIntegrityCheck({
          systemId: id, evidenceId: evId, submissionKey: v.value.submissionKey, fingerprint: JSON.stringify([id, evId, 'INTEGRITY_CHECK']), historyCapacity: EVIDENCE_HISTORY_CAPACITY,
          evaluate: (/** @type {Record<string, any>} */ record, /** @type {Buffer | null} */ content) => compareIntegrity(/** @type {any} */ (record), content, sha256Hex),
          buildEvent: (/** @type {{ result: string, computedSha256: string | null, resultingRevision: number }} */ x) => ({
            eventId: generateEvidenceEventId(generateUuid), evidenceId: evId, systemId: id, eventType: 'INTEGRITY_CHECKED', previousStatus: null, newStatus: null, reason: null,
            supersededByEvidenceId: null, integrityResult: x.result, computedSha256: x.computedSha256, recordedAt: now().toISOString(), resultingRevision: x.resultingRevision,
            recordedBy: null, actorVerification: 'unverified',
          }),
        });
      } catch { return { ok: /** @type {const} */ (false), error: E.WRITE_FAILED }; }
      if (r.outcome !== 'recorded' && r.outcome !== 'replayed') return { ok: /** @type {const} */ (false), error: failure(r) };
      const ev = r.event;
      return {
        ok: /** @type {const} */ (true), status: r.outcome === 'replayed' ? 200 : 201, replayed: r.outcome === 'replayed', event: ev,
        record: view(r.record, integrityOf(ev)),
        integrity: {
          evidenceId: evId, result: ev.integrityResult, recordedSha256: r.record.sha256, computedSha256: ev.computedSha256, recordedSizeBytes: r.record.sizeBytes,
          actualSizeBytes: r.outcome === 'recorded' ? r.actualSizeBytes : null, checkedAt: ev.recordedAt, meaning: INTEGRITY_MEANING,
        },
      };
    },

    /**
     * The original stored bytes, served only when they still match the recorded digest and size.
     * @param {unknown} systemId @param {unknown} evidenceId
     * @returns {{ ok: true, record: Record<string, any>, content: Buffer } | { ok: false, error: EvidenceError }}
     */
    download(systemId, evidenceId) {
      const target = resolve(systemId);
      if (!target.ok) return target;
      if (!validEvidenceId(evidenceId)) return { ok: false, error: E.INVALID_EVIDENCE_ID };
      if (!store || !usable()) return { ok: false, error: E.UNAVAILABLE };
      let a;
      try { a = store.readEvidenceArtifact({ systemId: String(target.record.id), evidenceId: /** @type {string} */ (evidenceId) }); } catch { return { ok: false, error: E.UNAVAILABLE }; }
      if (!a.found) return { ok: false, error: a.missing === 'system' ? E.NOT_FOUND : E.EVIDENCE_NOT_FOUND };
      if (compareIntegrity(a.record, a.content, sha256Hex).result !== 'MATCHED') return { ok: false, error: E.INTEGRITY_FAILED };
      return { ok: true, record: a.record, content: /** @type {Buffer} */ (a.content) };
    },

    /**
     * Per-system factual evidence counts (systems with at least one record). Not compliance KPIs:
     * absence of evidence is not a violation and presence is not proof of effectiveness.
     * @param {number} maxSystems
     */
    summary(maxSystems) {
      if (!store || !usable()) return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE };
      let page;
      try { page = store.allEvidence(maxSystems * EVIDENCE_PER_SYSTEM_MAX); } catch { return { ok: /** @type {const} */ (false), error: E.UNAVAILABLE }; }
      /** @type {Map<string, any>} */
      const out = new Map();
      /** @type {Map<string, Set<string>>} */
      const controls = new Map();
      for (const r of page.records) {
        let s = out.get(r.systemId);
        if (!s) {
          s = { systemId: r.systemId, total: 0, ...Object.fromEntries(EVIDENCE_STATUSES.map((x) => [x.toLowerCase(), 0])), linkedToMappings: 0, controlsWithEvidence: 0, integrityMatched: 0, integrityFailed: 0, integrityNotChecked: 0 };
          out.set(r.systemId, s);
          controls.set(r.systemId, new Set());
        }
        s.total++;
        s[String(r.status).toLowerCase()]++;
        if (r.controlMapping) {
          s.linkedToMappings++;
          if (r.status === 'SUBMITTED') /** @type {Set<string>} */ (controls.get(r.systemId)).add(r.controlMapping.controlId);
        }
        const check = page.integrity.get(r.evidenceId);
        if (!check) s.integrityNotChecked++;
        else if (check.result === 'MATCHED') s.integrityMatched++;
        else s.integrityFailed++;
      }
      for (const [sid, set] of controls) out.get(sid).controlsWithEvidence = set.size;
      return { ok: /** @type {const} */ (true), statuses: [...out.values()], unreadableRecords: page.unreadableRecords };
    },
  };
}
