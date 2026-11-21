/**
 * Validation and classification helpers for the `/state` governance endpoint.
 *
 * PRASASTEK AI hard invariant: malformed or incomplete backend data must
 * never be silently classified as verified, API-sourced governance state.
 * `classifyStateOutcome` is the single place that decides whether a
 * `/state` response is trustworthy enough to replace the local synthetic
 * fallback inventory.
 */

function isSystemRecord(value) {
  if (typeof value !== 'object' || value === null) return false;
  return typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.purpose === 'string'
    && typeof value.owner === 'string'
    && typeof value.type === 'string'
    && typeof value.model === 'string'
    && typeof value.risk === 'string'
    && typeof value.status === 'string'
    && typeof value.evidence === 'number';
}

function isEvidenceRecord(value) {
  if (typeof value !== 'object' || value === null) return false;
  return typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.system === 'string'
    && typeof value.control === 'string'
    && typeof value.status === 'string'
    && typeof value.type === 'string';
}

function isAuditRecord(value) {
  if (typeof value !== 'object' || value === null) return false;
  return typeof value.id === 'string'
    && typeof value.type === 'string'
    && typeof value.description === 'string'
    && typeof value.outcome === 'string'
    && typeof value.at === 'string';
}

function isPendingRecord(value) {
  if (value === null) return true;
  if (typeof value !== 'object') return false;
  return typeof value.decisionId === 'string' && typeof value.amount === 'number';
}

/**
 * Structural runtime check that `value` is a well-formed `/state` response.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isStateResponse(value) {
  if (typeof value !== 'object' || value === null) return false;
  const v = value;
  return Array.isArray(v.systems) && v.systems.every(isSystemRecord)
    && Array.isArray(v.evidence) && v.evidence.every(isEvidenceRecord)
    && Array.isArray(v.audit) && v.audit.every(isAuditRecord)
    && typeof v.approvalStatus === 'string'
    && typeof v.alertRaised === 'boolean'
    && isPendingRecord(v.pending);
}

/**
 * Classify an `apiRequest('/state')` outcome into either API-sourced
 * governance state (only when the response is structurally valid) or a
 * local-fallback result, each paired with a connectivity notice describing
 * the latest initialization result.
 * @param {import('./apiClient.d.mts').ApiOutcome<unknown>} outcome
 * @returns {import('./stateClient.d.mts').StateOutcome}
 */
export function classifyStateOutcome(outcome) {
  if (outcome.kind === 'success' && isStateResponse(outcome.data)) {
    return {
      source: 'api',
      state: outcome.data,
      notice: {
        message: 'Connected to backend. Displaying API-sourced synthetic inventory.',
        severity: 'info',
      },
    };
  }
  if (outcome.kind === 'success') {
    return {
      source: 'local',
      state: null,
      notice: {
        message: 'Backend responded with an unexpected data shape. Displaying local synthetic demonstration data.',
        severity: 'warning',
      },
    };
  }
  return {
    source: 'local',
    state: null,
    notice: {
      message: 'Backend unavailable or request failed. Displaying local synthetic demonstration data.',
      severity: 'warning',
    },
  };
}

/**
 * Map an audit record's `source` tag to UI-facing provenance text. Each recognized tag gets its
 * own distinct label rather than being folded into a broader category: 'api' is a backend-
 * supplied record, 'local' is browser-created activity, and 'seed' is one of the hardcoded
 * demonstration rows shown before /state resolves. A missing property or any unrecognized value
 * is labeled as unspecified/unverified — it must never be reported as a known seeded record, or
 * as any other known provenance, since that was never established.
 * @param {string | undefined} source
 * @returns {string}
 */
export function classifyAuditSourceLabel(source) {
  if (source === 'api') return 'Backend-supplied synthetic record';
  if (source === 'local') return 'Browser-created local record';
  if (source === 'seed') return 'Seeded demonstration record';
  return 'Unspecified or unverified record source';
}
