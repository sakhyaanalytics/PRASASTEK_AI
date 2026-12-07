/**
 * QUICKWIN-23 — regulatory crosswalk persistence inside the AI system REGISTRY SQLite database.
 *
 * Additive tables only (prefix rcw_); no existing table is altered or written. QW13 controls and control mappings,
 * QW14 evidence records / events and QW15–QW22 governance records are READ through fixed SELECT statements only.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), the owning
 *     system (exists, not retired), every requirement / edition / control / evidence / record reference and the
 *     expected revision; any failure rolls everything back;
 *   - documents and editions are immutable; requirement, applicability and crosswalk revisions, link rows and
 *     submission keys are never updated or deleted; pointers move forward one revision at a time and a retired record
 *     is never re-activated (triggers refuse it — defence in depth, not tamper-proofing);
 *   - an edition is superseded only by registering a newer edition of the same document; nothing is migrated;
 *   - a source that cannot be read (or is truncated) is reported unavailable — never interpreted as empty.
 * Nothing here fetches a URL, determines applicability or classifies a system.
 */
import { createHash } from 'node:crypto';
import {
  DOCUMENT_CLASSIFICATIONS, DOCUMENT_STATUSES, PROVENANCE_TYPES, VERIFICATION_STATES, REQUIREMENT_CATEGORIES, REQUIREMENT_NATURES, STORED_REQUIREMENT_STATES, TEXT_PROVENANCE, DISPOSITIONS,
  OPERATOR_ROLES, RELATIONSHIPS, REVIEW_DISPOSITIONS, RECORD_STATUSES, REVISION_EVENTS, RECORD_TYPE_IDS, SEED_DOCUMENTS, SEED_CATALOG_VERSION, RCW_LIMITS as L, CONTROL_CATALOG_VERSION,
  validateApplicabilityDefinition, validateCrosswalkDefinition, validateRequirementAttributes, normalizeKey,
} from '../contracts/regulatoryCrosswalkContract.mjs';
import { correlationKey } from '../contracts/governanceAlertContract.mjs';
import { canonicalJson } from '../domain/aiLineage.mjs';
import { evidenceLinkState } from '../domain/thirdPartyRisk.mjs';
import { derivedReferenceState, legalForceOf, applicableAdmissible, crosswalkTraceability, requirementStatus, coverage, compareEditions, regulatoryMonitoringResults, dispositionMeaning } from '../domain/regulatoryCrosswalk.mjs';
import { findControl } from '../domain/governanceControlCatalog.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const ACTOR = `recorded_by TEXT CHECK (recorded_by IS NULL),
  actor_verification TEXT NOT NULL CHECK (actor_verification = 'unverified')`;
const RETAINED = 'Regulatory crosswalk records are retained unchanged';
const ID = (/** @type {string} */ col, /** @type {string} */ prefix) => `${col} GLOB '${prefix}-[0-9A-F]*' AND length(${col}) = 20`;
const DATE = (/** @type {string} */ col) => `(${col} IS NULL OR (length(${col}) = 10 AND ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'))`;
const IMMUTABLE_TABLES = ['rcw_catalog_versions', 'rcw_documents', 'rcw_editions', 'rcw_requirement_revisions', 'rcw_applicability_revisions', 'rcw_crosswalk_revisions', 'rcw_crosswalk_evidence',
  'rcw_crosswalk_records', 'rcw_submissions'];

export const REGULATORY_CROSSWALK_TABLES = Object.freeze(['rcw_catalog_versions', 'rcw_documents', 'rcw_editions', 'rcw_requirements', 'rcw_requirement_revisions', 'rcw_applicability',
  'rcw_applicability_revisions', 'rcw_crosswalks', 'rcw_crosswalk_revisions', 'rcw_crosswalk_evidence', 'rcw_crosswalk_records', 'rcw_submissions']);

export const REGULATORY_CROSSWALK_SCHEMA = `
CREATE TABLE IF NOT EXISTS rcw_catalog_versions (
  catalog_version      TEXT    PRIMARY KEY,
  document_count       INTEGER NOT NULL CHECK (document_count >= 0),
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_documents (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id          TEXT    NOT NULL UNIQUE CHECK (${ID('document_id', 'RCD')}),
  reference_key        TEXT    UNIQUE,
  title                TEXT    NOT NULL,
  publisher            TEXT    NOT NULL,
  citation             TEXT    NOT NULL,
  normalized_citation  TEXT    NOT NULL UNIQUE,
  classification       TEXT    NOT NULL CHECK (classification IN (${list(DOCUMENT_CLASSIFICATIONS)})),
  jurisdiction         TEXT    NOT NULL,
  source_address       TEXT    NOT NULL CHECK (source_address GLOB 'https://*'),
  document_status      TEXT    NOT NULL CHECK (document_status IN (${list(DOCUMENT_STATUSES)})),
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(PROVENANCE_TYPES)})),
  verification_state   TEXT    NOT NULL CHECK (verification_state IN (${list(VERIFICATION_STATES)})),
  verification_note    TEXT    NOT NULL,
  content_limitation   TEXT    NOT NULL,
  catalog_version      TEXT,
  created_at           TEXT    NOT NULL,
  ${ACTOR},
  CHECK (classification <> 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED' OR document_status <> 'CURRENT_REFERENCE'),
  CHECK (classification = 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED' OR document_status <> 'HISTORICAL_PROPOSAL_NOT_ENACTED'),
  CHECK (provenance_type = 'SEEDED_CATALOG' OR verification_state = 'USER_DECLARED_UNVERIFIED')
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_editions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  edition_id           TEXT    NOT NULL UNIQUE CHECK (${ID('edition_id', 'RCE')}),
  document_id          TEXT    NOT NULL REFERENCES rcw_documents(document_id),
  edition_label        TEXT    NOT NULL,
  normalized_label     TEXT    NOT NULL,
  amendment_reference  TEXT,
  publication_date     TEXT    CHECK (${DATE('publication_date')}),
  consolidation_date   TEXT    CHECK (${DATE('consolidation_date')}),
  effective_date_note  TEXT    NOT NULL,
  supersedes_edition_id TEXT   UNIQUE REFERENCES rcw_editions(edition_id),
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(PROVENANCE_TYPES)})),
  verification_state   TEXT    NOT NULL CHECK (verification_state IN (${list(VERIFICATION_STATES)})),
  verification_note    TEXT    NOT NULL,
  created_at           TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (document_id, normalized_label),
  CHECK (supersedes_edition_id IS NULL OR supersedes_edition_id <> edition_id),
  CHECK (provenance_type = 'SEEDED_CATALOG' OR verification_state = 'USER_DECLARED_UNVERIFIED')
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_requirements (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  requirement_id       TEXT    NOT NULL UNIQUE CHECK (${ID('requirement_id', 'RCR')}),
  edition_id           TEXT    NOT NULL REFERENCES rcw_editions(edition_id),
  requirement_key      TEXT    NOT NULL,
  normalized_key       TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(PROVENANCE_TYPES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (edition_id, normalized_key)
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_requirement_revisions (
  requirement_id       TEXT    NOT NULL REFERENCES rcw_requirements(requirement_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  event_type           TEXT    NOT NULL CHECK (event_type IN ('RECORDED', 'REVISED')),
  section_reference    TEXT    NOT NULL,
  summary              TEXT    NOT NULL,
  category             TEXT    NOT NULL CHECK (category IN (${list(REQUIREMENT_CATEGORIES)})),
  nature               TEXT    NOT NULL CHECK (nature IN (${list(REQUIREMENT_NATURES)})),
  reference_state      TEXT    NOT NULL CHECK (reference_state IN (${list(STORED_REQUIREMENT_STATES)})),
  text_provenance      TEXT    NOT NULL CHECK (text_provenance IN (${list(TEXT_PROVENANCE)})),
  verification_note    TEXT    NOT NULL,
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  PRIMARY KEY (requirement_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_applicability (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_id        TEXT    NOT NULL UNIQUE CHECK (${ID('assessment_id', 'RCA')}),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  requirement_id       TEXT    NOT NULL REFERENCES rcw_requirements(requirement_id),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  record_status        TEXT    NOT NULL CHECK (record_status IN (${list(RECORD_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (system_id, requirement_id)
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_applicability_revisions (
  assessment_id        TEXT    NOT NULL REFERENCES rcw_applicability(assessment_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(REVISION_EVENTS)})),
  disposition          TEXT    NOT NULL CHECK (disposition IN (${list(DISPOSITIONS)})),
  jurisdiction_context TEXT,
  operator_role        TEXT    NOT NULL CHECK (operator_role IN (${list(OPERATOR_ROLES)})),
  system_context       TEXT,
  rationale            TEXT,
  review_date          TEXT    CHECK (${DATE('review_date')}),
  declared_reviewer    TEXT,
  reviewer_verification TEXT   NOT NULL CHECK (reviewer_verification = 'unverified'),
  verification_limitations TEXT,
  supporting_references TEXT,
  edition_id           TEXT    NOT NULL REFERENCES rcw_editions(edition_id),
  requirement_revision INTEGER NOT NULL CHECK (requirement_revision >= 1),
  record_status        TEXT    NOT NULL CHECK (record_status IN (${list(RECORD_STATUSES)})),
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  PRIMARY KEY (assessment_id, revision),
  CHECK (disposition NOT IN ('APPLICABLE_RECORDED', 'NOT_APPLICABLE_RECORDED') OR (rationale IS NOT NULL AND jurisdiction_context IS NOT NULL AND declared_reviewer IS NOT NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_crosswalks (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  crosswalk_id         TEXT    NOT NULL UNIQUE CHECK (${ID('crosswalk_id', 'RCX')}),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  requirement_id       TEXT    NOT NULL REFERENCES rcw_requirements(requirement_id),
  control_id           TEXT    NOT NULL REFERENCES governance_control_catalog(control_id),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  record_status        TEXT    NOT NULL CHECK (record_status IN (${list(RECORD_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (system_id, requirement_id, control_id)
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_crosswalk_revisions (
  crosswalk_id         TEXT    NOT NULL REFERENCES rcw_crosswalks(crosswalk_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(REVISION_EVENTS)})),
  relationship         TEXT    NOT NULL CHECK (relationship IN (${list(RELATIONSHIPS)})),
  rationale            TEXT    NOT NULL,
  mapping_scope        TEXT,
  review_disposition   TEXT    NOT NULL CHECK (review_disposition IN (${list(REVIEW_DISPOSITIONS)})),
  declared_reviewer    TEXT,
  reviewer_verification TEXT   NOT NULL CHECK (reviewer_verification = 'unverified'),
  edition_id           TEXT    NOT NULL REFERENCES rcw_editions(edition_id),
  requirement_revision INTEGER NOT NULL CHECK (requirement_revision >= 1),
  control_catalog_version TEXT NOT NULL,
  control_mapping_id   TEXT    REFERENCES governance_control_mappings(mapping_id),
  control_mapping_revision INTEGER,
  record_status        TEXT    NOT NULL CHECK (record_status IN (${list(RECORD_STATUSES)})),
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  PRIMARY KEY (crosswalk_id, revision),
  CHECK (review_disposition = 'NOT_REVIEWED' OR declared_reviewer IS NOT NULL),
  CHECK ((control_mapping_id IS NULL) = (control_mapping_revision IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_crosswalk_evidence (
  crosswalk_id         TEXT    NOT NULL,
  revision             INTEGER NOT NULL,
  evidence_id          TEXT    NOT NULL REFERENCES evidence_records(evidence_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  evidence_status_at_record TEXT NOT NULL CHECK (evidence_status_at_record = 'SUBMITTED'),
  evidence_sha256_at_record TEXT NOT NULL CHECK (length(evidence_sha256_at_record) = 64),
  link_reason          TEXT    NOT NULL,
  PRIMARY KEY (crosswalk_id, revision, evidence_id),
  FOREIGN KEY (crosswalk_id, revision) REFERENCES rcw_crosswalk_revisions(crosswalk_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_crosswalk_records (
  crosswalk_id         TEXT    NOT NULL,
  revision             INTEGER NOT NULL,
  record_type          TEXT    NOT NULL CHECK (record_type IN (${list(RECORD_TYPE_IDS)})),
  record_id            TEXT    NOT NULL,
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  link_reason          TEXT    NOT NULL,
  PRIMARY KEY (crosswalk_id, revision, record_type, record_id),
  FOREIGN KEY (crosswalk_id, revision) REFERENCES rcw_crosswalk_revisions(crosswalk_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS rcw_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL,
  scope                TEXT    NOT NULL,
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS rcw_applicability_by_system ON rcw_applicability (system_id, seq);
CREATE INDEX IF NOT EXISTS rcw_crosswalks_by_system ON rcw_crosswalks (system_id, seq);
CREATE INDEX IF NOT EXISTS rcw_requirements_by_edition ON rcw_requirements (edition_id, seq);
CREATE TRIGGER IF NOT EXISTS rcw_editions_supersede_same_document BEFORE INSERT ON rcw_editions
  WHEN NEW.supersedes_edition_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rcw_editions e WHERE e.edition_id = NEW.supersedes_edition_id AND e.document_id = NEW.document_id)
  BEGIN SELECT RAISE(ABORT, 'an edition supersedes only an edition of the same document'); END;
CREATE TRIGGER IF NOT EXISTS rcw_requirements_identity BEFORE UPDATE ON rcw_requirements
  WHEN NEW.requirement_id <> OLD.requirement_id OR NEW.edition_id <> OLD.edition_id OR NEW.normalized_key <> OLD.normalized_key OR NEW.requirement_key <> OLD.requirement_key
    OR NEW.current_revision <> OLD.current_revision + 1 OR NEW.provenance_type <> OLD.provenance_type OR NEW.created_at <> OLD.created_at
  BEGIN SELECT RAISE(ABORT, 'a requirement keeps its identity and edition and moves forward one revision at a time'); END;
CREATE TRIGGER IF NOT EXISTS rcw_applicability_identity BEFORE UPDATE ON rcw_applicability
  WHEN NEW.assessment_id <> OLD.assessment_id OR NEW.system_id <> OLD.system_id OR NEW.requirement_id <> OLD.requirement_id OR NEW.current_revision <> OLD.current_revision + 1
    OR NEW.created_at <> OLD.created_at OR OLD.record_status = 'RETIRED_RECORDED'
  BEGIN SELECT RAISE(ABORT, 'an applicability assessment keeps its identity, moves forward one revision at a time and is never re-activated'); END;
CREATE TRIGGER IF NOT EXISTS rcw_crosswalks_identity BEFORE UPDATE ON rcw_crosswalks
  WHEN NEW.crosswalk_id <> OLD.crosswalk_id OR NEW.system_id <> OLD.system_id OR NEW.requirement_id <> OLD.requirement_id OR NEW.control_id <> OLD.control_id
    OR NEW.current_revision <> OLD.current_revision + 1 OR NEW.created_at <> OLD.created_at OR OLD.record_status = 'RETIRED_RECORDED'
  BEGIN SELECT RAISE(ABORT, 'a crosswalk keeps its identity, moves forward one revision at a time and is never re-activated'); END;
CREATE TRIGGER IF NOT EXISTS rcw_crosswalk_evidence_same_system BEFORE INSERT ON rcw_crosswalk_evidence
  WHEN NOT EXISTS (SELECT 1 FROM rcw_crosswalks c JOIN evidence_records e ON e.evidence_id = NEW.evidence_id WHERE c.crosswalk_id = NEW.crosswalk_id AND c.system_id = NEW.system_id AND e.system_id = NEW.system_id)
  BEGIN SELECT RAISE(ABORT, 'crosswalk evidence belongs to the same AI system'); END;
${['rcw_requirements', 'rcw_applicability', 'rcw_crosswalks'].map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
${IMMUTABLE_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
`;

const sha256 = (/** @type {string} */ s) => createHash('sha256').update(s, 'utf8').digest('hex');
const nStr = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));
const nNum = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : Number(v));

/**
 * Seed the reference catalog (fixed identifiers; INSERT OR IGNORE — an existing row is never replaced or rewritten).
 * Called inside the migration transaction.
 * @param {import('node:sqlite').DatabaseSync} db @param {string} at
 */
export function seedRegulatoryCatalog(db, at) {
  const doc = db.prepare(`INSERT OR IGNORE INTO rcw_documents (document_id, reference_key, title, publisher, citation, normalized_citation, classification, jurisdiction, source_address, document_status,
    provenance_type, verification_state, verification_note, content_limitation, catalog_version, created_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SEEDED_CATALOG', ?, ?, ?, ?, ?, NULL, 'unverified')`);
  const ed = db.prepare(`INSERT OR IGNORE INTO rcw_editions (edition_id, document_id, edition_label, normalized_label, amendment_reference, publication_date, consolidation_date, effective_date_note, supersedes_edition_id,
    provenance_type, verification_state, verification_note, created_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'SEEDED_CATALOG', ?, ?, ?, NULL, 'unverified')`);
  const req = db.prepare(`INSERT OR IGNORE INTO rcw_requirements (requirement_id, edition_id, requirement_key, normalized_key, current_revision, provenance_type, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'SEEDED_CATALOG', ?, ?)`);
  const rev = db.prepare(`INSERT OR IGNORE INTO rcw_requirement_revisions (requirement_id, revision, event_type, section_reference, summary, category, nature, reference_state, text_provenance, verification_note, change_reason,
    recorded_at, recorded_by, actor_verification) VALUES (?, 1, 'RECORDED', ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, 'unverified')`);
  for (const d of SEED_DOCUMENTS) {
    doc.run(d.documentId, d.referenceKey, d.title, d.publisher, d.citation, normalizeKey(d.citation), d.classification, d.jurisdiction, d.sourceAddress, d.documentStatus, d.verificationState, d.verificationNote,
      d.contentLimitation, SEED_CATALOG_VERSION, at);
    for (const e of d.editions) {
      ed.run(e.editionId, d.documentId, e.editionLabel, normalizeKey(e.editionLabel), e.amendmentReference, e.publicationDate, e.consolidationDate, e.effectiveDateNote, e.verificationState, e.verificationNote, at);
      for (const r of e.requirements) {
        req.run(r.requirementId, e.editionId, r.requirementKey, normalizeKey(r.requirementKey), at, at);
        rev.run(r.requirementId, r.sectionReference, r.summary, r.category, r.nature, r.referenceState, r.textProvenance, r.verificationNote, at);
      }
    }
  }
  db.prepare('INSERT OR IGNORE INTO rcw_catalog_versions (catalog_version, document_count, recorded_at) VALUES (?, ?, ?)').run(SEED_CATALOG_VERSION, SEED_DOCUMENTS.length, at);
}

const DOC_COLS = `d.document_id, d.reference_key, d.title, d.publisher, d.citation, d.classification, d.jurisdiction, d.source_address, d.document_status, d.provenance_type, d.verification_state, d.verification_note,
  d.content_limitation, d.catalog_version, d.created_at`;
const ED_COLS = `e.edition_id, e.document_id, e.edition_label, e.amendment_reference, e.publication_date, e.consolidation_date, e.effective_date_note, e.supersedes_edition_id, e.provenance_type, e.verification_state,
  e.verification_note, e.created_at, (SELECT s.edition_id FROM rcw_editions s WHERE s.supersedes_edition_id = e.edition_id) AS superseded_by,
  (SELECT COUNT(*) FROM rcw_requirements q WHERE q.edition_id = e.edition_id) AS requirement_count`;
const REQ_COLS = `q.requirement_id, q.edition_id, q.requirement_key, q.current_revision, q.provenance_type, q.created_at, q.updated_at, r.section_reference, r.summary, r.category, r.nature, r.reference_state,
  r.text_provenance, r.verification_note, r.recorded_at AS revised_at`;
const REQ_FROM = 'FROM rcw_requirements q JOIN rcw_requirement_revisions r ON r.requirement_id = q.requirement_id AND r.revision = q.current_revision';
const APP_COLS = `a.assessment_id, a.system_id, a.requirement_id, a.current_revision, a.record_status AS pointer_status, a.created_at, a.updated_at, v.revision, v.event_type, v.disposition, v.jurisdiction_context,
  v.operator_role, v.system_context, v.rationale, v.review_date, v.declared_reviewer, v.reviewer_verification, v.verification_limitations, v.supporting_references, v.edition_id, v.requirement_revision,
  v.record_status, v.change_reason, v.recorded_at, v.actor_verification`;
const XW_COLS = `c.crosswalk_id, c.system_id, c.requirement_id, c.control_id, c.current_revision, c.record_status AS pointer_status, c.created_at, c.updated_at, v.revision, v.event_type, v.relationship, v.rationale,
  v.mapping_scope, v.review_disposition, v.declared_reviewer, v.reviewer_verification, v.edition_id, v.requirement_revision, v.control_catalog_version, v.control_mapping_id, v.control_mapping_revision,
  v.record_status, v.change_reason, v.recorded_at, v.actor_verification`;
const RECORD_SQL = Object.freeze({
  GOVERNANCE_REVIEW: 'SELECT system_id FROM governance_reviews WHERE review_id = ?',
  DRIFT_EVALUATION: 'SELECT system_id FROM drift_monitoring_windows WHERE evaluation_id = ?',
  PERFORMANCE_EVALUATION: 'SELECT system_id FROM performance_evaluation_windows WHERE evaluation_id = ?',
  LLM_RAG_EVALUATION: 'SELECT system_id FROM llm_rag_evaluations WHERE evaluation_id = ?',
  AGENT_RUNTIME_EVALUATION: 'SELECT system_id FROM agent_rt_evaluations WHERE evaluation_id = ?',
  AI_BOM_SNAPSHOT: 'SELECT system_id FROM ai_lineage_bom_snapshots WHERE snapshot_id = ?',
  THIRD_PARTY_ASSESSMENT: 'SELECT system_id FROM tpr_assessments WHERE assessment_id = ?',
  GOVERNANCE_ALERT: 'SELECT system_id FROM governance_alerts WHERE alert_id = ?',
});

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 *   options?: { today?: () => string },
 * }} deps
 */
export function createRegulatoryCrosswalkOps({ getDb, isAvailable, rollback, StoreError, options }) {
  /** @type {Record<string, string>} */
  const SQL = {
    system: 'SELECT system_id, name, purpose, owner, lifecycle_stage, revision FROM registered_ai_systems WHERE system_id = ?',
    // ---- catalog ----
    documentsAll: `SELECT ${DOC_COLS} FROM rcw_documents d ORDER BY d.seq ASC LIMIT ?`,
    documentById: `SELECT ${DOC_COLS} FROM rcw_documents d WHERE d.document_id = ?`,
    documentByCitation: 'SELECT document_id FROM rcw_documents WHERE normalized_citation = ?',
    documentCount: 'SELECT COUNT(*) AS n FROM rcw_documents',
    documentInsert: `INSERT INTO rcw_documents (document_id, reference_key, title, publisher, citation, normalized_citation, classification, jurisdiction, source_address, document_status, provenance_type,
      verification_state, verification_note, content_limitation, catalog_version, created_at, recorded_by, actor_verification)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'USER_DECLARED', 'USER_DECLARED_UNVERIFIED', ?, ?, NULL, ?, NULL, 'unverified')`,
    editionsFor: `SELECT ${ED_COLS} FROM rcw_editions e WHERE e.document_id = ? ORDER BY e.seq ASC LIMIT ?`,
    editionById: `SELECT ${ED_COLS} FROM rcw_editions e WHERE e.edition_id = ?`,
    editionByLabel: 'SELECT edition_id FROM rcw_editions WHERE document_id = ? AND normalized_label = ?',
    editionInsert: `INSERT INTO rcw_editions (edition_id, document_id, edition_label, normalized_label, amendment_reference, publication_date, consolidation_date, effective_date_note, supersedes_edition_id,
      provenance_type, verification_state, verification_note, created_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'USER_DECLARED', 'USER_DECLARED_UNVERIFIED', ?, ?, NULL, 'unverified')`,
    requirementsFor: `SELECT ${REQ_COLS} ${REQ_FROM} WHERE q.edition_id = ? ORDER BY q.seq ASC LIMIT ?`,
    requirementById: `SELECT ${REQ_COLS} ${REQ_FROM} WHERE q.requirement_id = ?`,
    requirementByKey: 'SELECT requirement_id FROM rcw_requirements WHERE edition_id = ? AND normalized_key = ?',
    requirementRevisions: `SELECT requirement_id, revision, event_type, section_reference, summary, category, nature, reference_state, text_provenance, verification_note, change_reason, recorded_at, actor_verification
      FROM rcw_requirement_revisions WHERE requirement_id = ? ORDER BY revision DESC LIMIT ?`,
    requirementRevisionAt: 'SELECT revision, summary FROM rcw_requirement_revisions WHERE requirement_id = ? AND revision = ?',
    requirementInsert: `INSERT INTO rcw_requirements (requirement_id, edition_id, requirement_key, normalized_key, current_revision, provenance_type, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'USER_DECLARED', ?, ?)`,
    requirementBump: 'UPDATE rcw_requirements SET current_revision = current_revision + 1, updated_at = ? WHERE requirement_id = ? AND current_revision = ?',
    requirementRevisionInsert: `INSERT INTO rcw_requirement_revisions (requirement_id, revision, event_type, section_reference, summary, category, nature, reference_state, text_provenance, verification_note, change_reason,
      recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    // ---- applicability ----
    applicabilityFor: `SELECT ${APP_COLS} FROM rcw_applicability a JOIN rcw_applicability_revisions v ON v.assessment_id = a.assessment_id AND v.revision = a.current_revision WHERE a.system_id = ? ORDER BY a.seq ASC LIMIT ?`,
    applicabilityById: `SELECT ${APP_COLS} FROM rcw_applicability a JOIN rcw_applicability_revisions v ON v.assessment_id = a.assessment_id AND v.revision = a.current_revision WHERE a.assessment_id = ?`,
    applicabilityByRequirement: 'SELECT assessment_id FROM rcw_applicability WHERE system_id = ? AND requirement_id = ?',
    applicabilityCount: 'SELECT COUNT(*) AS n FROM rcw_applicability WHERE system_id = ?',
    applicabilityHistory: `SELECT ${APP_COLS} FROM rcw_applicability a JOIN rcw_applicability_revisions v ON v.assessment_id = a.assessment_id WHERE a.assessment_id = ? ORDER BY v.revision DESC LIMIT ?`,
    applicabilityInsert: 'INSERT INTO rcw_applicability (assessment_id, system_id, requirement_id, current_revision, record_status, created_at, updated_at) VALUES (?, ?, ?, 1, \'ACTIVE\', ?, ?)',
    applicabilityBump: 'UPDATE rcw_applicability SET current_revision = current_revision + 1, record_status = ?, updated_at = ? WHERE assessment_id = ? AND current_revision = ?',
    applicabilityRevisionInsert: `INSERT INTO rcw_applicability_revisions (assessment_id, revision, event_type, disposition, jurisdiction_context, operator_role, system_context, rationale, review_date, declared_reviewer,
      reviewer_verification, verification_limitations, supporting_references, edition_id, requirement_revision, record_status, change_reason, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    pinnedApplicability: 'SELECT a.requirement_id, COUNT(*) AS n FROM rcw_applicability a JOIN rcw_requirements q ON q.requirement_id = a.requirement_id WHERE q.edition_id = ? AND a.system_id = ? AND a.record_status = \'ACTIVE\' GROUP BY a.requirement_id LIMIT ?',
    pinnedCrosswalks: 'SELECT c.requirement_id, COUNT(*) AS n FROM rcw_crosswalks c JOIN rcw_requirements q ON q.requirement_id = c.requirement_id WHERE q.edition_id = ? AND c.system_id = ? AND c.record_status = \'ACTIVE\' GROUP BY c.requirement_id LIMIT ?',
    // ---- crosswalks ----
    crosswalksFor: `SELECT ${XW_COLS} FROM rcw_crosswalks c JOIN rcw_crosswalk_revisions v ON v.crosswalk_id = c.crosswalk_id AND v.revision = c.current_revision WHERE c.system_id = ? ORDER BY c.seq ASC LIMIT ?`,
    crosswalkById: `SELECT ${XW_COLS} FROM rcw_crosswalks c JOIN rcw_crosswalk_revisions v ON v.crosswalk_id = c.crosswalk_id AND v.revision = c.current_revision WHERE c.crosswalk_id = ?`,
    crosswalkByTriple: 'SELECT crosswalk_id FROM rcw_crosswalks WHERE system_id = ? AND requirement_id = ? AND control_id = ?',
    crosswalkCount: 'SELECT COUNT(*) AS n FROM rcw_crosswalks WHERE system_id = ?',
    crosswalkHistory: `SELECT ${XW_COLS} FROM rcw_crosswalks c JOIN rcw_crosswalk_revisions v ON v.crosswalk_id = c.crosswalk_id WHERE c.crosswalk_id = ? ORDER BY v.revision DESC LIMIT ?`,
    crosswalkInsert: 'INSERT INTO rcw_crosswalks (crosswalk_id, system_id, requirement_id, control_id, current_revision, record_status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, \'ACTIVE\', ?, ?)',
    crosswalkBump: 'UPDATE rcw_crosswalks SET current_revision = current_revision + 1, record_status = ?, updated_at = ? WHERE crosswalk_id = ? AND current_revision = ?',
    crosswalkRevisionInsert: `INSERT INTO rcw_crosswalk_revisions (crosswalk_id, revision, event_type, relationship, rationale, mapping_scope, review_disposition, declared_reviewer, reviewer_verification, edition_id,
      requirement_revision, control_catalog_version, control_mapping_id, control_mapping_revision, record_status, change_reason, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unverified', ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    evidenceLinksAt: 'SELECT evidence_id, evidence_status_at_record, evidence_sha256_at_record, link_reason FROM rcw_crosswalk_evidence WHERE crosswalk_id = ? AND revision = ? ORDER BY evidence_id ASC',
    recordLinksAt: 'SELECT record_type, record_id, link_reason FROM rcw_crosswalk_records WHERE crosswalk_id = ? AND revision = ? ORDER BY record_type ASC, record_id ASC',
    evidenceLinkInsert: `INSERT INTO rcw_crosswalk_evidence (crosswalk_id, revision, evidence_id, system_id, evidence_status_at_record, evidence_sha256_at_record, link_reason) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    recordLinkInsert: 'INSERT INTO rcw_crosswalk_records (crosswalk_id, revision, record_type, record_id, system_id, link_reason) VALUES (?, ?, ?, ?, ?, ?)',
    // ---- QW13 / QW14 / records / alerts (read-only) ----
    controlExists: 'SELECT control_id, catalog_version, title FROM governance_control_catalog WHERE control_id = ?',
    controlMapping: 'SELECT mapping_id, revision, applicability, implementation_status FROM governance_control_mappings WHERE system_id = ? AND control_id = ?',
    evidenceById: 'SELECT evidence_id, system_id, status, title, sha256 FROM evidence_records WHERE evidence_id = ?',
    latestIntegrity: "SELECT integrity_result FROM evidence_events WHERE evidence_id = ? AND event_type = 'INTEGRITY_CHECKED' ORDER BY seq DESC LIMIT 1",
    evidenceFor: "SELECT evidence_id, title, status, category FROM evidence_records WHERE system_id = ? ORDER BY seq DESC LIMIT ?",
    ...Object.fromEntries(Object.entries(RECORD_SQL).map(([k, v]) => [`record_${k}`, v])),
    alertsFor: `SELECT alert_id, rule_id, severity, source_record_id, title, condition_state, acknowledgment, occurrence, first_detected_at, updated_at FROM governance_alerts
      WHERE system_id = ? AND category = 'REGULATORY_TRACEABILITY' ORDER BY seq DESC LIMIT ?`,
    alertActive: "SELECT 1 AS present FROM governance_alerts WHERE correlation_key = ? AND condition_state = 'ACTIVE'",
    // ---- submissions ----
    submission: 'SELECT submission_key, kind, scope, fingerprint, record_id FROM rcw_submissions WHERE submission_key = ?',
    submissionInsert: 'INSERT INTO rcw_submissions (submission_key, kind, scope, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)',
  };
  /** @type {Map<string, import('node:sqlite').StatementSync>} */
  const cache = new Map();
  /** @type {import('node:sqlite').DatabaseSync | null} */
  let cachedFor = null;
  const statements = /** @type {Record<string, import('node:sqlite').StatementSync>} */ (new Proxy({}, { get: (_t, name) => {
    const key = String(name);
    if (!cache.has(key)) cache.set(key, /** @type {import('node:sqlite').DatabaseSync} */ (getDb()).prepare(SQL[key]));
    return cache.get(key);
  } }));
  const st = () => {
    const db = getDb();
    if (!db) throw new StoreError('UNAVAILABLE');
    if (cachedFor !== db) { cache.clear(); cachedFor = db; }
    return statements;
  };
  const ready = () => { if (!isAvailable() || !getDb()) throw new StoreError('UNAVAILABLE'); return /** @type {import('node:sqlite').DatabaseSync} */ (getDb()); };
  const n = (/** @type {any} */ row) => Number(row.n);
  const today = () => (options?.today ? options.today() : new Date().toISOString().slice(0, 10));
  /** Bounded read: more rows than `max` ⇒ unavailable (never silently truncated). @param {string} name @param {number} max @param {...any} args */
  const all = (name, max, ...args) => { const rows = /** @type {any[]} */ (st()[name].all(...args, max + 1)); if (rows.length > max) throw new StoreError('UNAVAILABLE'); return rows; };

  /** @param {unknown} e @returns {never} */
  const fail = (e) => { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); };
  /** @template T @param {() => T} fn @returns {T} */
  const read = (fn) => {
    const db = ready();
    try { db.exec('BEGIN'); } catch { throw new StoreError('UNAVAILABLE'); }
    try { return fn(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('UNAVAILABLE'); } finally { rollback(); }
  };
  /** @param {{ systemId: string | null, submissionKey: string, fingerprint: string, kind: string, onReplay: (recordId: string) => Record<string, any> | null, body: () => Record<string, any> }} m */
  const mutate = ({ systemId, submissionKey, fingerprint, kind, onReplay, body }) => {
    const db = ready();
    try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
    const scope = systemId ?? 'CATALOG';
    try {
      const prior = /** @type {any} */ (st().submission.get(submissionKey));
      if (prior) {
        if (prior.fingerprint !== fingerprint || prior.scope !== scope || prior.kind !== kind) { rollback(); return { outcome: 'submission-conflict' }; }
        const v = onReplay(String(prior.record_id));
        rollback();
        return v ? { outcome: 'replayed', ...v } : { outcome: 'submission-conflict' };
      }
      if (systemId !== null) {
        const sys = /** @type {any} */ (st().system.get(systemId));
        if (!sys) { rollback(); return { outcome: 'system-not-found' }; }
        if (sys.lifecycle_stage === 'RETIRED') { rollback(); return { outcome: 'system-retired' }; }
      }
      const r = body();
      if (!r.recordId) { rollback(); return r; }
      st().submissionInsert.run(submissionKey, kind, scope, fingerprint, r.recordId, r.at);
      db.exec('COMMIT');
      const rest = { ...r };
      delete rest.recordId; delete rest.at;
      return rest;
    } catch (e) { return fail(e); }
  };

  // ---- record mapping ------------------------------------------------------------------------------------------
  /** @param {any} d */
  const documentRecord = (d) => ({ documentId: String(d.document_id), referenceKey: nStr(d.reference_key), title: String(d.title), publisher: String(d.publisher), citation: String(d.citation),
    classification: String(d.classification), legalForce: legalForceOf(String(d.classification)), jurisdiction: String(d.jurisdiction), sourceAddress: String(d.source_address), sourceFetched: false,
    documentStatus: String(d.document_status), provenanceType: String(d.provenance_type), verificationState: String(d.verification_state), verificationNote: String(d.verification_note),
    contentLimitation: String(d.content_limitation), catalogVersion: nStr(d.catalog_version), createdAt: String(d.created_at) });
  /** @param {any} e */
  const editionRecord = (e) => ({ editionId: String(e.edition_id), documentId: String(e.document_id), editionLabel: String(e.edition_label), amendmentReference: nStr(e.amendment_reference),
    publicationDate: nStr(e.publication_date), consolidationDate: nStr(e.consolidation_date), effectiveDateNote: String(e.effective_date_note), supersedesEditionId: nStr(e.supersedes_edition_id),
    supersededByEditionId: nStr(e.superseded_by), editionStatus: e.superseded_by ? 'SUPERSEDED' : 'CURRENT', provenanceType: String(e.provenance_type), verificationState: String(e.verification_state),
    verificationNote: String(e.verification_note), requirementCount: Number(e.requirement_count), createdAt: String(e.created_at) });
  /** @param {any} q @param {boolean} superseded */
  const requirementRecord = (q, superseded) => ({ requirementId: String(q.requirement_id), editionId: String(q.edition_id), requirementKey: String(q.requirement_key), currentRevision: Number(q.current_revision),
    provenanceType: String(q.provenance_type), sectionReference: String(q.section_reference), summary: String(q.summary), category: String(q.category), nature: String(q.nature),
    storedReferenceState: String(q.reference_state), referenceState: derivedReferenceState(String(q.reference_state), superseded), textProvenance: String(q.text_provenance),
    verificationNote: String(q.verification_note), createdAt: String(q.created_at), updatedAt: String(q.updated_at) });

  /** Request-scoped requirement context cache (requirement → edition → document). */
  const contextCache = () => {
    /** @type {Map<string, any>} */
    const m = new Map();
    /** @param {string} requirementId */
    return (requirementId) => {
      if (m.has(requirementId)) return m.get(requirementId);
      const q = /** @type {any} */ (st().requirementById.get(requirementId));
      if (!q) { m.set(requirementId, null); return null; }
      const e = /** @type {any} */ (st().editionById.get(String(q.edition_id)));
      const d = e ? /** @type {any} */ (st().documentById.get(String(e.document_id))) : null;
      if (!e || !d) throw new StoreError('UNAVAILABLE');
      const superseded = !!e.superseded_by;
      const v = { requirement: requirementRecord(q, superseded), edition: editionRecord(e), document: documentRecord(d), superseded };
      m.set(requirementId, v);
      return v;
    };
  };

  /** @param {string} evidenceId @param {string} systemId */
  const evidenceLive = (evidenceId, systemId) => {
    const e = /** @type {any} */ (st().evidenceById.get(evidenceId));
    const i = e ? /** @type {any} */ (st().latestIntegrity.get(evidenceId)) : null;
    return { record: e, state: evidenceLinkState({ record: e ? { systemId: String(e.system_id), status: String(e.status) } : null, systemId, latestIntegrityResult: i ? String(i.integrity_result) : null, declaredExpiresOn: null, today: today() }) };
  };
  /** @param {string} recordType @param {string} recordId @param {string} systemId */
  const recordLive = (recordType, recordId, systemId) => {
    const row = /** @type {any} */ (st()[`record_${recordType}`].get(recordId));
    return row && String(row.system_id) === systemId ? 'AVAILABLE' : 'NOT_FOUND';
  };

  /** @param {any} a @param {(id: string) => any} ctxOf */
  const applicabilityRecord = (a, ctxOf) => {
    const c = ctxOf(String(a.requirement_id));
    if (!c) throw new StoreError('UNAVAILABLE');
    const pinnedRevision = Number(a.requirement_revision);
    return { assessmentId: String(a.assessment_id), systemId: String(a.system_id), requirementId: String(a.requirement_id), requirementKey: c.requirement.requirementKey, documentId: c.document.documentId,
      documentTitle: c.document.title, classification: c.document.classification, legalForce: c.document.legalForce, editionId: String(a.edition_id), editionLabel: c.edition.editionLabel,
      revision: Number(a.revision), currentRevision: Number(a.current_revision), eventType: String(a.event_type), status: String(a.record_status), disposition: String(a.disposition),
      dispositionMeaning: dispositionMeaning(String(a.disposition), c.document.classification), jurisdictionContext: nStr(a.jurisdiction_context), operatorRole: String(a.operator_role),
      systemContext: nStr(a.system_context), rationale: nStr(a.rationale), reviewDate: nStr(a.review_date), declaredReviewer: nStr(a.declared_reviewer), reviewerVerification: 'UNVERIFIED',
      verificationLimitations: nStr(a.verification_limitations), supportingReferences: nStr(a.supporting_references), pinnedRequirementRevision: pinnedRevision,
      currentRequirementRevision: c.requirement.currentRevision, editionSuperseded: c.superseded, referenceOutdated: c.superseded || pinnedRevision !== c.requirement.currentRevision,
      changeReason: nStr(a.change_reason), recordedAt: String(a.recorded_at), createdAt: String(a.created_at), actorVerification: 'UNVERIFIED', legalDetermination: 'NOT_PERFORMED' };
  };
  /** @param {any} x @param {string} systemId @param {(id: string) => any} ctxOf */
  const crosswalkRecord = (x, systemId, ctxOf) => {
    const c = ctxOf(String(x.requirement_id));
    if (!c) throw new StoreError('UNAVAILABLE');
    const id = String(x.crosswalk_id), rev = Number(x.revision);
    const ev = /** @type {any[]} */ (st().evidenceLinksAt.all(id, rev)).map((l) => {
      const live = evidenceLive(String(l.evidence_id), systemId);
      return { evidenceId: String(l.evidence_id), title: live.record ? String(live.record.title) : null, linkReason: String(l.link_reason), statusAtRecord: String(l.evidence_status_at_record),
        sha256AtRecord: String(l.evidence_sha256_at_record), liveState: live.state, digestChanged: live.record ? String(live.record.sha256) !== String(l.evidence_sha256_at_record) : null };
    });
    const rl = /** @type {any[]} */ (st().recordLinksAt.all(id, rev)).map((l) => ({ recordType: String(l.record_type), recordId: String(l.record_id), linkReason: String(l.link_reason), liveState: recordLive(String(l.record_type), String(l.record_id), systemId) }));
    const mapping = /** @type {any} */ (st().controlMapping.get(systemId, String(x.control_id)));
    const control = findControl(String(x.control_id));
    const input = { crosswalkId: id, requirementId: String(x.requirement_id), controlId: String(x.control_id), revision: rev, status: String(x.record_status), relationship: String(x.relationship),
      reviewDisposition: String(x.review_disposition), pinnedRequirementRevision: Number(x.requirement_revision), editionId: String(x.edition_id), controlMappingId: nStr(x.control_mapping_id),
      controlMappingRevision: nNum(x.control_mapping_revision), evidenceLinks: ev, recordLinks: rl };
    const trace = crosswalkTraceability(input, { currentRequirementRevision: c.requirement.currentRevision, editionSuperseded: c.superseded, currentMappingId: mapping ? String(mapping.mapping_id) : null,
      currentMappingRevision: mapping ? Number(mapping.revision) : null });
    return { input, trace, record: { ...input, systemId: String(x.system_id), requirementKey: c.requirement.requirementKey, documentId: c.document.documentId, documentTitle: c.document.title,
      classification: c.document.classification, editionLabel: c.edition.editionLabel, controlTitle: control ? control.title : String(x.control_id), controlCatalogVersion: String(x.control_catalog_version),
      currentControlMapping: mapping ? { mappingId: String(mapping.mapping_id), revision: Number(mapping.revision), applicability: String(mapping.applicability), implementationStatus: String(mapping.implementation_status) } : null,
      currentRevision: Number(x.current_revision), eventType: String(x.event_type), rationale: String(x.rationale), mappingScope: nStr(x.mapping_scope), declaredReviewer: nStr(x.declared_reviewer),
      reviewerVerification: 'UNVERIFIED', changeReason: nStr(x.change_reason), recordedAt: String(x.recorded_at), createdAt: String(x.created_at), actorVerification: 'UNVERIFIED',
      traceabilityState: trace.state, eligibleForCoverage: trace.eligible, contextChanges: trace.contextChanges, evidenceAdequacy: trace.evidenceAdequacy, complianceDetermination: 'NOT_PERFORMED' } };
  };

  /** Everything recorded for one system, with derived traceability. */
  const systemState = (/** @type {string} */ systemId) => {
    const ctxOf = contextCache();
    const apps = all('applicabilityFor', L.applicabilityPerSystemMax, systemId).map((a) => applicabilityRecord(a, ctxOf));
    const xws = all('crosswalksFor', L.crosswalksPerSystemMax, systemId).map((x) => crosswalkRecord(x, systemId, ctxOf));
    // Fail closed: a pointer whose current revision row cannot be joined is never silently omitted.
    if (apps.length !== n(st().applicabilityCount.get(systemId)) || xws.length !== n(st().crosswalkCount.get(systemId))) throw new StoreError('UNAVAILABLE');
    return { ctxOf, apps, xws };
  };
  /** Per-requirement rows of one edition for one system. @param {ReturnType<typeof systemState>} s @param {string} editionId */
  const editionRows = (s, editionId) => {
    const e = /** @type {any} */ (st().editionById.get(editionId));
    if (!e) return null;
    const superseded = !!e.superseded_by;
    const reqs = all('requirementsFor', L.requirementsPerEditionMax, editionId).map((q) => requirementRecord(q, superseded));
    return reqs.map((q) => {
      const a = s.apps.find((x) => x.requirementId === q.requirementId) ?? null;
      const xs = s.xws.filter((x) => x.input.requirementId === q.requirementId);
      const st2 = requirementStatus({ applicability: a ? { assessmentId: a.assessmentId, requirementId: a.requirementId, revision: a.revision, status: a.status, disposition: a.disposition,
        pinnedRequirementRevision: a.pinnedRequirementRevision, editionId: a.editionId } : null, currentRequirementRevision: q.currentRevision, editionSuperseded: superseded, crosswalks: xs.map((x) => ({ crosswalk: x.input, trace: x.trace })) });
      return { requirement: q, applicability: a, crosswalks: xs.map((x) => x.record), status: st2.status, disposition: st2.disposition, traced: xs.map((x) => ({ crosswalk: x.input, trace: x.trace })) };
    });
  };
  const coverageOf = (/** @type {ReturnType<typeof editionRows>} */ rows) => coverage((rows ?? []).map((r) => ({ requirementId: r.requirement.requirementId, status: r.status, disposition: r.disposition, crosswalks: r.traced })));
  const catalogData = () => all('documentsAll', L.documentsMax).map((d) => ({ ...documentRecord(d), editions: all('editionsFor', L.editionsPerDocumentMax, String(d.document_id)).map(editionRecord) }));

  const ops = {
    // ---- catalog reads ------------------------------------------------------------------------------------------
    rcwCatalog() {
      return read(() => ({ documents: catalogData(), seedCatalogVersion: SEED_CATALOG_VERSION }));
    },
    /** @param {string} documentId */
    rcwDocument(documentId) {
      return read(() => {
        const d = /** @type {any} */ (st().documentById.get(documentId));
        if (!d) return null;
        const editions = all('editionsFor', L.editionsPerDocumentMax, documentId).map(editionRecord);
        return { document: documentRecord(d), editions: editions.map((e) => ({ ...e, requirements: all('requirementsFor', L.requirementsPerEditionMax, e.editionId).map((q) => requirementRecord(q, e.editionStatus === 'SUPERSEDED')) })) };
      });
    },
    /** @param {string} editionId */
    rcwEdition(editionId) {
      return read(() => {
        const e = /** @type {any} */ (st().editionById.get(editionId));
        if (!e) return null;
        return { edition: editionRecord(e), document: documentRecord(st().documentById.get(String(e.document_id))) };
      });
    },
    /** @param {string} requirementId */
    rcwRequirement(requirementId) {
      return read(() => {
        const c = contextCache()(requirementId);
        if (!c) return null;
        return { ...c, revisions: all('requirementRevisions', L.requirementRevisionsMax, requirementId).map((r) => ({ revision: Number(r.revision), eventType: String(r.event_type), sectionReference: String(r.section_reference),
          summary: String(r.summary), category: String(r.category), nature: String(r.nature), referenceState: String(r.reference_state), textProvenance: String(r.text_provenance),
          verificationNote: String(r.verification_note), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), actorVerification: 'UNVERIFIED' })) };
      });
    },
    /** Literal comparison of two editions of the same document (optionally with one system's pinned counts). @param {{ from: string, to: string, systemId?: string | null }} x */
    rcwCompare({ from, to, systemId }) {
      return read(() => {
        const f = /** @type {any} */ (st().editionById.get(from)), t = /** @type {any} */ (st().editionById.get(to));
        if (!f || !t) return { outcome: 'edition-not-found' };
        if (String(f.document_id) !== String(t.document_id)) return { outcome: 'different-documents' };
        const fr = all('requirementsFor', L.requirementsPerEditionMax, from).map((q) => requirementRecord(q, !!f.superseded_by));
        const tr = all('requirementsFor', L.requirementsPerEditionMax, to).map((q) => requirementRecord(q, !!t.superseded_by));
        /** @type {Map<string, { applicability: number, crosswalks: number }>} */
        const pinned = new Map();
        if (systemId) {
          for (const r of all('pinnedApplicability', L.requirementsPerEditionMax, from, systemId)) pinned.set(String(r.requirement_id), { applicability: Number(r.n), crosswalks: 0 });
          for (const r of all('pinnedCrosswalks', L.requirementsPerEditionMax, from, systemId)) { const p = pinned.get(String(r.requirement_id)) ?? { applicability: 0, crosswalks: 0 }; p.crosswalks = Number(r.n); pinned.set(String(r.requirement_id), p); }
        }
        const d = /** @type {any} */ (st().documentById.get(String(f.document_id)));
        return { outcome: 'ok', document: documentRecord(d), from: editionRecord(f), to: editionRecord(t), comparison: compareEditions(fr, tr, pinned) };
      });
    },

    // ---- catalog writes (global) ------------------------------------------------------------------------------
    /** @param {{ documentId: string, editionId: string, definition: Record<string, any>, firstEdition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    rcwRegisterDocument({ documentId, editionId, definition: d, firstEdition: e, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: 'document', onReplay: (id) => { const r = /** @type {any} */ (st().documentById.get(id)); return r ? { document: documentRecord(r) } : null; },
        body: () => {
          if (n(st().documentCount.get()) >= L.documentsMax) return { outcome: 'capacity' };
          const dup = /** @type {any} */ (st().documentByCitation.get(normalizeKey(d.citation)));
          if (dup) return { outcome: 'duplicate-document', fieldErrors: { citation: `A reference document with this citation is already recorded (${dup.document_id}).` } };
          st().documentInsert.run(documentId, d.title, d.publisher, d.citation, normalizeKey(d.citation), d.classification, d.jurisdiction, d.sourceAddress, d.documentStatus, d.provenanceNote, d.contentLimitation, at);
          st().editionInsert.run(editionId, documentId, e.editionLabel, normalizeKey(e.editionLabel), e.amendmentReference, e.publicationDate, e.consolidationDate, e.effectiveDateNote, null, e.changeProvenance, at);
          return { outcome: 'created', recordId: documentId, at, document: documentRecord(st().documentById.get(documentId)) };
        } });
    },
    /** @param {{ documentId: string, editionId: string, edition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    rcwRegisterEdition({ documentId, editionId, edition: e, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: `edition:${documentId}`, onReplay: (id) => { const r = /** @type {any} */ (st().editionById.get(id)); return r ? { edition: editionRecord(r) } : null; },
        body: () => {
          if (!st().documentById.get(documentId)) return { outcome: 'document-not-found' };
          if (all('editionsFor', L.editionsPerDocumentMax, documentId).length >= L.editionsPerDocumentMax) return { outcome: 'capacity' };
          if (st().editionByLabel.get(documentId, normalizeKey(e.editionLabel))) return { outcome: 'duplicate-edition', fieldErrors: { editionLabel: 'An edition with this label is already recorded for this document.' } };
          if (e.supersedesEditionId) {
            const s = /** @type {any} */ (st().editionById.get(e.supersedesEditionId));
            if (!s || String(s.document_id) !== documentId || s.superseded_by) return { outcome: 'supersession-invalid', fieldErrors: { supersedesEditionId: 'The superseded edition must be a current edition of this document.' } };
          }
          st().editionInsert.run(editionId, documentId, e.editionLabel, normalizeKey(e.editionLabel), e.amendmentReference, e.publicationDate, e.consolidationDate, e.effectiveDateNote, e.supersedesEditionId, e.changeProvenance, at);
          return { outcome: 'created', recordId: editionId, at, edition: editionRecord(st().editionById.get(editionId)) };
        } });
    },
    /** @param {{ editionId: string, requirementId: string, requirementKey: string, attributes: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    rcwRegisterRequirement({ editionId, requirementId, requirementKey, attributes: a, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: `requirement:${editionId}`, onReplay: (id) => { const c = contextCache()(id); return c ? { requirement: c.requirement } : null; },
        body: () => {
          const e = /** @type {any} */ (st().editionById.get(editionId));
          if (!e) return { outcome: 'edition-not-found' };
          if (e.superseded_by) return { outcome: 'edition-superseded' };
          if (Number(e.requirement_count) >= L.requirementsPerEditionMax) return { outcome: 'capacity' };
          if (st().requirementByKey.get(editionId, normalizeKey(requirementKey))) return { outcome: 'duplicate-requirement', fieldErrors: { requirementKey: 'A requirement with this identifier is already recorded in this edition.' } };
          st().requirementInsert.run(requirementId, editionId, requirementKey, normalizeKey(requirementKey), at, at);
          st().requirementRevisionInsert.run(requirementId, 1, 'RECORDED', a.sectionReference, a.summary, a.category, a.nature, a.referenceState, a.textProvenance, a.verificationNote, null, at);
          return { outcome: 'created', recordId: requirementId, at, requirement: /** @type {any} */ (contextCache()(requirementId)).requirement };
        } });
    },
    /** @param {{ requirementId: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    rcwReviseRequirement({ requirementId, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: `requirement-revision:${requirementId}`, onReplay: (id) => { const c = contextCache()(id); return c ? { requirement: c.requirement } : null; },
        body: () => {
          const c = contextCache()(requirementId);
          if (!c) return { outcome: 'requirement-not-found' };
          if (c.superseded) return { outcome: 'edition-superseded' };
          const cur = c.requirement;
          if (cur.currentRevision !== expectedRevision) return { outcome: 'stale', currentRevision: cur.currentRevision };
          if (cur.currentRevision >= L.requirementRevisionsMax) return { outcome: 'capacity' };
          const base = { sectionReference: cur.sectionReference, summary: cur.summary, category: cur.category, nature: cur.nature, referenceState: cur.storedReferenceState, textProvenance: cur.textProvenance, verificationNote: cur.verificationNote };
          const v = validateRequirementAttributes({ ...base, ...changes }, { licensed: c.document.classification === 'MANAGEMENT_SYSTEM_STANDARD' || /\bISO\b/i.test(c.document.citation) });
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          if (canonicalJson(v.value) === canonicalJson(base)) return { outcome: 'no-change' };
          const next = cur.currentRevision + 1;
          st().requirementBump.run(at, requirementId, cur.currentRevision);
          const a = v.value;
          st().requirementRevisionInsert.run(requirementId, next, 'REVISED', a.sectionReference, a.summary, a.category, a.nature, a.referenceState, a.textProvenance, a.verificationNote, changeReason, at);
          return { outcome: 'revised', recordId: requirementId, at, requirement: /** @type {any} */ (contextCache()(requirementId)).requirement };
        } });
    },

    // ---- system reads -------------------------------------------------------------------------------------------
    /** @param {{ systemId: string, editionId?: string | null }} x */
    rcwSystemOverview({ systemId, editionId }) {
      return read(() => {
        const sys = /** @type {any} */ (st().system.get(systemId));
        if (!sys) return null;
        const s = systemState(systemId);
        const catalog = catalogData();
        const editions = catalog.flatMap((d) => d.editions.map((e) => ({ editionId: e.editionId, documentId: d.documentId, documentTitle: d.title, citation: d.citation, classification: d.classification,
          legalForce: d.legalForce, documentStatus: d.documentStatus, editionLabel: e.editionLabel, editionStatus: e.editionStatus, requirementCount: e.requirementCount })));
        const used = new Set(s.apps.map((a) => a.editionId));
        const selected = editionId ?? (editions.find((e) => used.has(e.editionId) && e.editionStatus === 'CURRENT') ?? editions.find((e) => e.editionStatus === 'CURRENT' && e.requirementCount > 0) ?? editions[0])?.editionId ?? null;
        if (editionId && !editions.some((e) => e.editionId === editionId)) return { outcome: 'edition-not-found' };
        const rows = selected ? editionRows(s, selected) ?? [] : [];
        const perEdition = editions.filter((e) => used.has(e.editionId) || e.editionId === selected).map((e) => ({ ...e, coverage: coverageOf(editionRows(s, e.editionId)) }));
        return { outcome: 'ok', system: { id: String(sys.system_id), name: String(sys.name), lifecycleStage: String(sys.lifecycle_stage), revision: Number(sys.revision),
          legalClassification: 'NOT_DETERMINED' },
          catalog, editions, selectedEditionId: selected,
          requirements: rows.map((r) => ({ requirement: r.requirement, applicability: r.applicability, crosswalks: r.crosswalks, status: r.status, disposition: r.disposition })),
          coverage: coverageOf(rows), coverageByEdition: perEdition,
          applicability: s.apps, crosswalks: s.xws.map((x) => x.record),
          evidence: all('evidenceFor', 200, systemId).map((e) => ({ evidenceId: String(e.evidence_id), title: String(e.title), status: String(e.status), category: String(e.category) })),
          alerts: /** @type {any[]} */ (st().alertsFor.all(systemId, 100)).map((a) => ({ alertId: String(a.alert_id), ruleId: String(a.rule_id), severity: String(a.severity), sourceRecordId: String(a.source_record_id),
            title: String(a.title), conditionState: String(a.condition_state), acknowledgment: String(a.acknowledgment), occurrence: Number(a.occurrence), firstDetectedAt: String(a.first_detected_at), updatedAt: String(a.updated_at) })),
          evaluatedOn: today() };
      });
    },
    /** @param {{ systemId: string, assessmentId: string }} x */
    rcwApplicabilityDetail({ systemId, assessmentId }) {
      return read(() => {
        const a = /** @type {any} */ (st().applicabilityById.get(assessmentId));
        if (!a || String(a.system_id) !== systemId) return null;
        const ctxOf = contextCache();
        return { applicability: applicabilityRecord(a, ctxOf), history: all('applicabilityHistory', L.revisionsMax, assessmentId).map((h) => applicabilityRecord(h, ctxOf)) };
      });
    },
    /** @param {{ systemId: string, crosswalkId: string }} x */
    rcwCrosswalkDetail({ systemId, crosswalkId }) {
      return read(() => {
        const x = /** @type {any} */ (st().crosswalkById.get(crosswalkId));
        if (!x || String(x.system_id) !== systemId) return null;
        const ctxOf = contextCache();
        return { crosswalk: crosswalkRecord(x, systemId, ctxOf).record, history: all('crosswalkHistory', L.revisionsMax, crosswalkId).map((h) => crosswalkRecord(h, systemId, ctxOf).record) };
      });
    },
    /** @param {{ systemId: string, editionId: string | null }} x */
    rcwSystemExportData({ systemId, editionId }) {
      return read(() => {
        const sys = /** @type {any} */ (st().system.get(systemId));
        if (!sys) return null;
        const s = systemState(systemId);
        if (editionId && !st().editionById.get(editionId)) return { outcome: 'edition-not-found' };
        const editions = editionId ? [editionId] : [...new Set([...s.apps.map((a) => a.editionId), ...s.xws.map((x) => x.input.editionId)])].sort();
        const sections = editions.map((id) => { const rows = editionRows(s, id) ?? []; return { edition: editionRecord(st().editionById.get(id)), coverage: coverageOf(rows),
          requirements: rows.map((r) => ({ requirement: r.requirement, status: r.status, disposition: r.disposition, assessmentId: r.applicability?.assessmentId ?? null, crosswalkIds: r.crosswalks.map((c) => c.crosswalkId) })) }; });
        const docIds = [...new Set(sections.map((x) => x.edition.documentId))].sort();
        return { outcome: 'ok', system: { id: String(sys.system_id), name: String(sys.name), lifecycleStage: String(sys.lifecycle_stage), revision: Number(sys.revision) },
          documents: docIds.map((id) => documentRecord(st().documentById.get(id))), editions: sections, applicability: s.apps.filter((a) => !editionId || a.editionId === editionId),
          crosswalks: s.xws.map((x) => x.record).filter((x) => !editionId || x.editionId === editionId), evaluatedOn: today() };
      });
    },

    // ---- system writes ------------------------------------------------------------------------------------------
    /** @param {{ systemId: string, assessmentId: string, requirementId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    rcwRecordApplicability({ systemId, assessmentId, requirementId, definition: d, submissionKey, fingerprint, at }) {
      const replay = (/** @type {string} */ id) => { const a = /** @type {any} */ (st().applicabilityById.get(id)); return a && String(a.system_id) === systemId ? { applicability: applicabilityRecord(a, contextCache()) } : null; };
      return mutate({ systemId, submissionKey, fingerprint, kind: 'applicability', onReplay: replay,
        body: () => {
          const c = contextCache()(requirementId);
          if (!c) return { outcome: 'requirement-not-found' };
          if (c.superseded) return { outcome: 'edition-superseded' };
          if (d.disposition === 'APPLICABLE_RECORDED') {
            const adm = applicableAdmissible({ referenceState: c.requirement.referenceState, documentStatus: c.document.documentStatus, classification: c.document.classification, editionSuperseded: c.superseded });
            if (adm !== 'OK') return { outcome: adm === 'EDITION_SUPERSEDED' ? 'edition-superseded' : 'legal-force' };
          }
          if (st().applicabilityByRequirement.get(systemId, requirementId)) return { outcome: 'applicability-exists' };
          if (n(st().applicabilityCount.get(systemId)) >= L.applicabilityPerSystemMax) return { outcome: 'capacity' };
          st().applicabilityInsert.run(assessmentId, systemId, requirementId, at, at);
          st().applicabilityRevisionInsert.run(assessmentId, 1, 'RECORDED', d.disposition, d.jurisdictionContext, d.operatorRole, d.systemContext, d.rationale, d.reviewDate, d.declaredReviewer,
            d.verificationLimitations, d.supportingReferences, c.edition.editionId, c.requirement.currentRevision, 'ACTIVE', null, at);
          return { outcome: 'created', recordId: assessmentId, at, ...replay(assessmentId) };
        } });
    },
    /** @param {{ systemId: string, assessmentId: string, retire: boolean, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    rcwReviseApplicability({ systemId, assessmentId, retire, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      const replay = (/** @type {string} */ id) => { const a = /** @type {any} */ (st().applicabilityById.get(id)); return a && String(a.system_id) === systemId ? { applicability: applicabilityRecord(a, contextCache()) } : null; };
      return mutate({ systemId, submissionKey, fingerprint, kind: `applicability-revision:${assessmentId}`, onReplay: replay,
        body: () => {
          const a = /** @type {any} */ (st().applicabilityById.get(assessmentId));
          if (!a || String(a.system_id) !== systemId) return { outcome: 'applicability-not-found' };
          if (String(a.record_status) !== 'ACTIVE') return { outcome: 'retired-record' };
          const cur = Number(a.current_revision);
          if (cur !== expectedRevision) return { outcome: 'stale', currentRevision: cur };
          if (cur >= L.revisionsMax) return { outcome: 'capacity' };
          const c = contextCache()(String(a.requirement_id));
          if (!c) throw new StoreError('UNAVAILABLE');
          const base = { disposition: String(a.disposition), jurisdictionContext: nStr(a.jurisdiction_context), operatorRole: String(a.operator_role), systemContext: nStr(a.system_context), rationale: nStr(a.rationale),
            reviewDate: nStr(a.review_date), declaredReviewer: nStr(a.declared_reviewer), verificationLimitations: nStr(a.verification_limitations), supportingReferences: nStr(a.supporting_references) };
          let d = base;
          if (!retire) {
            const v = validateApplicabilityDefinition(/** @type {Record<string, unknown>} */ ({ ...base, ...changes }));
            if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
            d = v.value;
            if (d.disposition === 'APPLICABLE_RECORDED') {
              const adm = applicableAdmissible({ referenceState: c.requirement.referenceState, documentStatus: c.document.documentStatus, classification: c.document.classification, editionSuperseded: c.superseded });
              if (adm !== 'OK') return { outcome: adm === 'EDITION_SUPERSEDED' ? 'edition-superseded' : 'legal-force' };
            }
            const samePins = Number(a.requirement_revision) === c.requirement.currentRevision;
            if (samePins && canonicalJson(d) === canonicalJson(base)) return { outcome: 'no-change' };
          }
          st().applicabilityBump.run(retire ? 'RETIRED_RECORDED' : 'ACTIVE', at, assessmentId, cur);
          st().applicabilityRevisionInsert.run(assessmentId, cur + 1, retire ? 'RETIRED' : 'REVISED', d.disposition, d.jurisdictionContext, d.operatorRole, d.systemContext, d.rationale, d.reviewDate, d.declaredReviewer,
            d.verificationLimitations, d.supportingReferences, String(a.edition_id), retire ? Number(a.requirement_revision) : c.requirement.currentRevision, retire ? 'RETIRED_RECORDED' : 'ACTIVE', changeReason, at);
          return { outcome: retire ? 'retired' : 'revised', recordId: assessmentId, at, ...replay(assessmentId) };
        } });
    },
    /** @param {{ systemId: string, crosswalkId: string, requirementId: string, controlId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    rcwRecordCrosswalk({ systemId, crosswalkId, requirementId, controlId, definition: d, submissionKey, fingerprint, at }) {
      const replay = (/** @type {string} */ id) => { const x = /** @type {any} */ (st().crosswalkById.get(id)); return x && String(x.system_id) === systemId ? { crosswalk: crosswalkRecord(x, systemId, contextCache()).record } : null; };
      return mutate({ systemId, submissionKey, fingerprint, kind: 'crosswalk', onReplay: replay,
        body: () => {
          const c = contextCache()(requirementId);
          if (!c) return { outcome: 'requirement-not-found' };
          if (c.superseded) return { outcome: 'edition-superseded' };
          const control = /** @type {any} */ (st().controlExists.get(controlId));
          if (!control) return { outcome: 'control-not-found' };
          if (st().crosswalkByTriple.get(systemId, requirementId, controlId)) return { outcome: 'duplicate-crosswalk' };
          if (n(st().crosswalkCount.get(systemId)) >= L.crosswalksPerSystemMax) return { outcome: 'capacity' };
          const links = checkLinks(systemId, d);
          if (links.outcome) return links;
          const mapping = /** @type {any} */ (st().controlMapping.get(systemId, controlId));
          st().crosswalkInsert.run(crosswalkId, systemId, requirementId, controlId, at, at);
          writeCrosswalkRevision(crosswalkId, 1, 'RECORDED', d, c, String(control.catalog_version), mapping, 'ACTIVE', null, at, systemId, links.evidence);
          return { outcome: 'created', recordId: crosswalkId, at, ...replay(crosswalkId) };
        } });
    },
    /** @param {{ systemId: string, crosswalkId: string, retire: boolean, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    rcwReviseCrosswalk({ systemId, crosswalkId, retire, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      const replay = (/** @type {string} */ id) => { const x = /** @type {any} */ (st().crosswalkById.get(id)); return x && String(x.system_id) === systemId ? { crosswalk: crosswalkRecord(x, systemId, contextCache()).record } : null; };
      return mutate({ systemId, submissionKey, fingerprint, kind: `crosswalk-revision:${crosswalkId}`, onReplay: replay,
        body: () => {
          const x = /** @type {any} */ (st().crosswalkById.get(crosswalkId));
          if (!x || String(x.system_id) !== systemId) return { outcome: 'crosswalk-not-found' };
          if (String(x.record_status) !== 'ACTIVE') return { outcome: 'retired-record' };
          const cur = Number(x.current_revision);
          if (cur !== expectedRevision) return { outcome: 'stale', currentRevision: cur };
          if (cur >= L.revisionsMax) return { outcome: 'capacity' };
          const c = contextCache()(String(x.requirement_id));
          if (!c) throw new StoreError('UNAVAILABLE');
          const evPrev = /** @type {any[]} */ (st().evidenceLinksAt.all(crosswalkId, cur));
          const recPrev = /** @type {any[]} */ (st().recordLinksAt.all(crosswalkId, cur));
          const base = { relationship: String(x.relationship), rationale: String(x.rationale), mappingScope: nStr(x.mapping_scope), reviewDisposition: String(x.review_disposition), declaredReviewer: nStr(x.declared_reviewer),
            evidenceLinks: evPrev.map((l) => ({ evidenceId: String(l.evidence_id), linkReason: String(l.link_reason) })),
            recordLinks: recPrev.map((l) => ({ recordType: String(l.record_type), recordId: String(l.record_id), linkReason: String(l.link_reason) })) };
          const mapping = /** @type {any} */ (st().controlMapping.get(systemId, String(x.control_id)));
          const control = /** @type {any} */ (st().controlExists.get(String(x.control_id)));
          if (retire) {
            // Retirement keeps the latest definition and links (copied as recorded; nothing is re-validated or changed).
            st().crosswalkBump.run('RETIRED_RECORDED', at, crosswalkId, cur);
            st().crosswalkRevisionInsert.run(crosswalkId, cur + 1, 'RETIRED', base.relationship, base.rationale, base.mappingScope, base.reviewDisposition, base.declaredReviewer, String(x.edition_id),
              Number(x.requirement_revision), String(x.control_catalog_version), nStr(x.control_mapping_id), nNum(x.control_mapping_revision), 'RETIRED_RECORDED', changeReason, at);
            for (const l of evPrev) st().evidenceLinkInsert.run(crosswalkId, cur + 1, String(l.evidence_id), systemId, String(l.evidence_status_at_record), String(l.evidence_sha256_at_record), String(l.link_reason));
            for (const l of recPrev) st().recordLinkInsert.run(crosswalkId, cur + 1, String(l.record_type), String(l.record_id), systemId, String(l.link_reason));
            return { outcome: 'retired', recordId: crosswalkId, at, ...replay(crosswalkId) };
          }
          const v = validateCrosswalkDefinition(/** @type {Record<string, unknown>} */ ({ ...base, ...changes }));
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          const samePins = Number(x.requirement_revision) === c.requirement.currentRevision && nStr(x.control_mapping_id) === (mapping ? String(mapping.mapping_id) : null)
            && nNum(x.control_mapping_revision) === (mapping ? Number(mapping.revision) : null);
          const prev = validateCrosswalkDefinition(/** @type {Record<string, unknown>} */ (base));
          if (samePins && prev.ok && canonicalJson(v.value) === canonicalJson(prev.value)) return { outcome: 'no-change' };
          const carried = new Map(evPrev.map((l) => [String(l.evidence_id), String(l.evidence_sha256_at_record)]));
          const carriedRecords = new Set(recPrev.map((l) => `${l.record_type}:${l.record_id}`));
          const links = checkLinks(systemId, v.value, carried, carriedRecords);
          if (links.outcome) return links;
          st().crosswalkBump.run('ACTIVE', at, crosswalkId, cur);
          writeCrosswalkRevision(crosswalkId, cur + 1, 'REVISED', v.value, c, control ? String(control.catalog_version) : CONTROL_CATALOG_VERSION, mapping, 'ACTIVE', changeReason, at, systemId, links.evidence);
          return { outcome: 'revised', recordId: crosswalkId, at, ...replay(crosswalkId) };
        } });
    },

    // ---- monitoring provider (fail-closed: any read error propagates) -------------------------------------------
    /** @param {string} systemId */
    regulatoryStateForMonitoring(systemId) {
      const s = systemState(systemId);
      if (s.apps.length === 0 && s.xws.length === 0) return { results: [] };
      const results = regulatoryMonitoringResults({
        applicabilities: s.apps.map((a) => ({ assessmentId: a.assessmentId, requirementId: a.requirementId, revision: a.revision, status: a.status, disposition: a.disposition, pinnedRequirementRevision: a.pinnedRequirementRevision,
          editionId: a.editionId, requirementKey: a.requirementKey, documentTitle: a.documentTitle, editionSuperseded: a.editionSuperseded, currentRequirementRevision: a.currentRequirementRevision })),
        crosswalks: s.xws.map((x) => ({ crosswalk: x.input, trace: x.trace, requirementKey: x.record.requirementKey, documentTitle: x.record.documentTitle })),
        alertActive: (ruleId, key) => !!st().alertActive.get(correlationKey(systemId, ruleId, key)),
      });
      return { results };
    },
  };

  /**
   * Validate evidence / record references for a new crosswalk revision. A reference carried forward unchanged from the
   * previous revision keeps its recorded snapshot (its live state still shows e.g. WITHDRAWN); every newly added
   * reference must be admissible now.
   * @param {string} systemId @param {Record<string, any>} d @param {Map<string, string>} [carried] @param {Set<string>} [carriedRecords]
   */
  function checkLinks(systemId, d, carried = new Map(), carriedRecords = new Set()) {
    /** @type {Array<{ evidenceId: string, sha256: string, linkReason: string }>} */
    const evidence = [];
    for (const l of /** @type {Array<{ evidenceId: string, linkReason: string }>} */ (d.evidenceLinks)) {
      const prior = carried.get(l.evidenceId);
      if (prior) { evidence.push({ evidenceId: l.evidenceId, sha256: prior, linkReason: l.linkReason }); continue; }
      const live = evidenceLive(l.evidenceId, systemId);
      if (live.state === 'NOT_FOUND') return { outcome: 'evidence-not-found', fieldErrors: { evidenceLinks: `${l.evidenceId} is not an evidence record of this AI system.` }, evidence };
      if (live.state !== 'AVAILABLE') return { outcome: 'evidence-not-admissible', fieldErrors: { evidenceLinks: `${l.evidenceId} is ${live.state.toLowerCase().replace(/_/g, ' ')}.` }, evidence };
      evidence.push({ evidenceId: l.evidenceId, sha256: String(live.record.sha256), linkReason: l.linkReason });
    }
    for (const l of /** @type {Array<{ recordType: string, recordId: string }>} */ (d.recordLinks)) {
      if (carriedRecords.has(`${l.recordType}:${l.recordId}`)) continue;
      if (recordLive(l.recordType, l.recordId, systemId) !== 'AVAILABLE') return { outcome: 'record-not-found', fieldErrors: { recordLinks: `${l.recordId} is not a ${l.recordType.toLowerCase().replace(/_/g, ' ')} of this AI system.` }, evidence };
    }
    return { outcome: null, evidence };
  }
  /**
   * @param {string} id @param {number} revision @param {string} event @param {Record<string, any>} d @param {any} c @param {string} catalogVersion @param {any} mapping @param {string} status
   * @param {string | null} changeReason @param {string} at @param {string} systemId @param {Array<{ evidenceId: string, sha256: string, linkReason: string }>} evidence
   */
  function writeCrosswalkRevision(id, revision, event, d, c, catalogVersion, mapping, status, changeReason, at, systemId, evidence) {
    st().crosswalkRevisionInsert.run(id, revision, event, d.relationship, d.rationale, d.mappingScope, d.reviewDisposition, d.declaredReviewer, c.edition.editionId, c.requirement.currentRevision, catalogVersion,
      mapping ? String(mapping.mapping_id) : null, mapping ? Number(mapping.revision) : null, status, changeReason, at);
    for (const e of evidence) st().evidenceLinkInsert.run(id, revision, e.evidenceId, systemId, 'SUBMITTED', e.sha256, e.linkReason);
    for (const r of /** @type {Array<{ recordType: string, recordId: string, linkReason: string }>} */ (d.recordLinks)) st().recordLinkInsert.run(id, revision, r.recordType, r.recordId, systemId, r.linkReason);
  }
  return ops;
}

export { sha256 as rcwSha256 };
