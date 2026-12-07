/**
 * QUICKWIN-22 — third-party AI risk persistence inside the AI system REGISTRY SQLite database.
 *
 * Additive tables only (no existing table is altered or written). QW14 evidence records / events and QW21 lineage
 * components / relationships are READ through fixed SELECT statements and never modified.
 *
 * Guarantees:
 *   - each mutation is one IMMEDIATE transaction that re-checks the submission key (idempotent replay), the owning
 *     system (exists, not retired) for system-scoped records, every supplier / offering / lineage / evidence reference
 *     and any expected revision; any failure rolls everything back;
 *   - revisions, assessment revisions, evidence links, questionnaire versions and submission keys are never updated or
 *     deleted; pointer identities never change, revisions move forward one at a time and retired records are never
 *     re-activated (triggers refuse it — defence in depth, not tamper-proofing);
 *   - the schema refuses a dependency whose offering is not recorded under its supplier, a supplier declared as its own
 *     subprocessor, a verified actor and an assessment digest that is not 64 hex characters;
 *   - a source that cannot be read (or is truncated) is reported as such — never interpreted as empty / favourable.
 * Nothing here contacts a supplier, fetches anything or infers a supplier fact from a name.
 */
import { createHash } from 'node:crypto';
import {
  SUPPLIER_CLASSIFICATIONS, SUPPLIER_STATUSES, CRITICALITY_LEVELS, SUBPROCESSOR_DISCLOSURES, DECLARABLE_PROVENANCE, OFFERING_TYPES, DEPLOYMENT_MODELS, DATA_PROCESSING_ROLES, OFFERING_STATUSES,
  DEPENDENCY_ROLES, REQUIREMENTS, DATA_USE_CONTEXTS, ALTERNATIVE_PROVIDER_STATES, RECORD_STATUSES, DISPOSITIONS, SUBPROCESSOR_ROLES, SUBPROCESSOR_BASES, REVISION_EVENT_TYPES, QUESTIONNAIRE,
  CONTROL_CATALOG, QUESTIONNAIRE_VERSION, CONTROL_CATALOG_VERSION, TPR_LIMITS as L, normalizeName, validateSupplierDefinition, validateOfferingDefinition, validateDependencyDefinition,
  validateSubprocessorAttributes,
} from '../contracts/thirdPartyRiskContract.mjs';
import { correlationKey } from '../contracts/governanceAlertContract.mjs';
import {
  canonicalJson, evidenceLinkState, deriveAnswerStates, deriveControlStates, exposureIndicators, assessmentGaps, assessmentCurrency, findSubprocessorCycle, concentrationAnalysis, supplierImpact,
} from '../domain/thirdPartyRisk.mjs';

const list = (/** @type {readonly string[]} */ xs) => xs.map((x) => `'${x}'`).join(',');
const ACTOR = `recorded_by TEXT CHECK (recorded_by IS NULL),
  actor_verification TEXT NOT NULL CHECK (actor_verification = 'unverified')`;
const RETAINED = 'Third-party AI risk records are retained unchanged';
const HISTORY_TABLES = ['tpr_supplier_revisions', 'tpr_offering_revisions', 'tpr_dependency_revisions', 'tpr_subprocessor_revisions', 'tpr_questionnaire_versions', 'tpr_assessment_revisions',
  'tpr_evidence_links', 'tpr_submissions'];
const ID = (/** @type {string} */ col, /** @type {string} */ prefix) => `${col} GLOB '${prefix}-[0-9A-F]*' AND length(${col}) = 20`;
const SHA = (/** @type {string} */ col) => `length(${col}) = 64 AND ${col} NOT GLOB '*[^0-9a-f]*'`;
const DATE = (/** @type {string} */ col) => `(${col} IS NULL OR (length(${col}) = 10 AND ${col} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'))`;

export const THIRD_PARTY_RISK_TABLES = Object.freeze(['tpr_suppliers', 'tpr_supplier_revisions', 'tpr_offerings', 'tpr_offering_revisions', 'tpr_dependencies', 'tpr_dependency_revisions',
  'tpr_subprocessors', 'tpr_subprocessor_revisions', 'tpr_questionnaire_versions', 'tpr_assessments', 'tpr_assessment_revisions', 'tpr_evidence_links', 'tpr_submissions']);

export const THIRD_PARTY_RISK_SCHEMA = `
CREATE TABLE IF NOT EXISTS tpr_suppliers (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id          TEXT    NOT NULL UNIQUE CHECK (${ID('supplier_id', 'TPS')}),
  normalized_name      TEXT    NOT NULL UNIQUE,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  relationship_status  TEXT    NOT NULL CHECK (relationship_status IN (${list(SUPPLIER_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_supplier_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id          TEXT    NOT NULL REFERENCES tpr_suppliers(supplier_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(REVISION_EVENT_TYPES)})),
  name                 TEXT    NOT NULL,
  normalized_name      TEXT    NOT NULL,
  classification       TEXT    NOT NULL CHECK (classification IN (${list(SUPPLIER_CLASSIFICATIONS)})),
  service_role         TEXT    NOT NULL,
  description          TEXT    NOT NULL,
  declared_jurisdiction TEXT,
  relationship_owner   TEXT    NOT NULL,
  relationship_status  TEXT    NOT NULL CHECK (relationship_status IN (${list(SUPPLIER_STATUSES)})),
  criticality          TEXT    NOT NULL CHECK (criticality IN (${list(CRITICALITY_LEVELS)})),
  declared_provider_group TEXT,
  declared_aliases     TEXT    NOT NULL,
  subprocessor_disclosure TEXT NOT NULL CHECK (subprocessor_disclosure IN (${list(SUBPROCESSOR_DISCLOSURES)})),
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(DECLARABLE_PROVENANCE)})),
  provenance_description TEXT  NOT NULL,
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (supplier_id, revision),
  CHECK ((event_type = 'RECORDED') = (revision = 1)),
  CHECK ((event_type = 'RETIRED') = (relationship_status = 'RETIRED')),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_offerings (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  offering_id          TEXT    NOT NULL UNIQUE CHECK (${ID('offering_id', 'TPO')}),
  supplier_id          TEXT    NOT NULL REFERENCES tpr_suppliers(supplier_id),
  normalized_name      TEXT    NOT NULL,
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  offering_status      TEXT    NOT NULL CHECK (offering_status IN (${list(OFFERING_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  UNIQUE (supplier_id, normalized_name)
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_offering_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  offering_id          TEXT    NOT NULL REFERENCES tpr_offerings(offering_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  supplier_id          TEXT    NOT NULL REFERENCES tpr_suppliers(supplier_id),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(REVISION_EVENT_TYPES)})),
  name                 TEXT    NOT NULL,
  offering_type        TEXT    NOT NULL CHECK (offering_type IN (${list(OFFERING_TYPES)})),
  description          TEXT    NOT NULL,
  declared_version     TEXT,
  deployment_model     TEXT    NOT NULL CHECK (deployment_model IN (${list(DEPLOYMENT_MODELS)})),
  data_processing_role TEXT    NOT NULL CHECK (data_processing_role IN (${list(DATA_PROCESSING_ROLES)})),
  operational_criticality TEXT NOT NULL CHECK (operational_criticality IN (${list(CRITICALITY_LEVELS)})),
  offering_status      TEXT    NOT NULL CHECK (offering_status IN (${list(OFFERING_STATUSES)})),
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(DECLARABLE_PROVENANCE)})),
  provenance_description TEXT  NOT NULL,
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (offering_id, revision),
  CHECK ((event_type = 'RECORDED') = (revision = 1)),
  CHECK ((event_type = 'RETIRED') = (offering_status = 'RETIRED')),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_dependencies (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  dependency_id        TEXT    NOT NULL UNIQUE CHECK (${ID('dependency_id', 'TPD')}),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  supplier_id          TEXT    NOT NULL REFERENCES tpr_suppliers(supplier_id),
  offering_id          TEXT    NOT NULL REFERENCES tpr_offerings(offering_id),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  dependency_status    TEXT    NOT NULL CHECK (dependency_status IN (${list(RECORD_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS tpr_dependencies_by_system ON tpr_dependencies (system_id, seq);
CREATE INDEX IF NOT EXISTS tpr_dependencies_by_supplier ON tpr_dependencies (supplier_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS tpr_dependencies_one_active ON tpr_dependencies (system_id, offering_id) WHERE dependency_status = 'ACTIVE';
CREATE TABLE IF NOT EXISTS tpr_dependency_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  dependency_id        TEXT    NOT NULL REFERENCES tpr_dependencies(dependency_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(REVISION_EVENT_TYPES)})),
  purpose              TEXT    NOT NULL,
  dependency_role      TEXT    NOT NULL CHECK (dependency_role IN (${list(DEPENDENCY_ROLES)})),
  materiality          TEXT    NOT NULL CHECK (materiality IN (${list(CRITICALITY_LEVELS)})),
  requirement          TEXT    NOT NULL CHECK (requirement IN (${list(REQUIREMENTS)})),
  data_use_context     TEXT    NOT NULL CHECK (data_use_context IN (${list(DATA_USE_CONTEXTS)})),
  alternative_provider TEXT    NOT NULL CHECK (alternative_provider IN (${list(ALTERNATIVE_PROVIDER_STATES)})),
  lineage_component_id TEXT    REFERENCES ai_lineage_components(component_id),
  evidence_id          TEXT    REFERENCES evidence_records(evidence_id),
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(DECLARABLE_PROVENANCE)})),
  provenance_description TEXT  NOT NULL,
  dependency_status    TEXT    NOT NULL CHECK (dependency_status IN (${list(RECORD_STATUSES)})),
  supplier_revision    INTEGER NOT NULL CHECK (supplier_revision >= 1),
  offering_revision    INTEGER NOT NULL CHECK (offering_revision >= 1),
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (dependency_id, revision),
  CHECK ((event_type = 'RECORDED') = (revision = 1)),
  CHECK ((event_type = 'RETIRED') = (dependency_status = 'RETIRED_RECORDED')),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_subprocessors (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  subprocessor_id      TEXT    NOT NULL UNIQUE CHECK (${ID('subprocessor_id', 'TPX')}),
  supplier_id          TEXT    NOT NULL REFERENCES tpr_suppliers(supplier_id),
  subprocessor_supplier_id TEXT REFERENCES tpr_suppliers(supplier_id),
  declared_name        TEXT,
  normalized_declared_name TEXT,
  offering_id          TEXT    REFERENCES tpr_offerings(offering_id),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  declaration_status   TEXT    NOT NULL CHECK (declaration_status IN (${list(RECORD_STATUSES)})),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL,
  CHECK ((subprocessor_supplier_id IS NULL) <> (declared_name IS NULL)),
  CHECK ((declared_name IS NULL) = (normalized_declared_name IS NULL)),
  CHECK (subprocessor_supplier_id IS NULL OR subprocessor_supplier_id <> supplier_id)
) STRICT;
CREATE INDEX IF NOT EXISTS tpr_subprocessors_by_supplier ON tpr_subprocessors (supplier_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS tpr_subprocessors_one_active ON tpr_subprocessors (supplier_id, ifnull(subprocessor_supplier_id, ''), ifnull(normalized_declared_name, ''), ifnull(offering_id, ''))
  WHERE declaration_status = 'ACTIVE';
CREATE TABLE IF NOT EXISTS tpr_subprocessor_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  subprocessor_id      TEXT    NOT NULL REFERENCES tpr_subprocessors(subprocessor_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  supplier_id          TEXT    NOT NULL REFERENCES tpr_suppliers(supplier_id),
  event_type           TEXT    NOT NULL CHECK (event_type IN (${list(REVISION_EVENT_TYPES)})),
  role                 TEXT    NOT NULL CHECK (role IN (${list(SUBPROCESSOR_ROLES)})),
  basis                TEXT    NOT NULL CHECK (basis IN (${list(SUBPROCESSOR_BASES)})),
  basis_description    TEXT    NOT NULL,
  provenance_type      TEXT    NOT NULL CHECK (provenance_type IN (${list(DECLARABLE_PROVENANCE)})),
  declaration_status   TEXT    NOT NULL CHECK (declaration_status IN (${list(RECORD_STATUSES)})),
  change_reason        TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (subprocessor_id, revision),
  CHECK ((event_type = 'RECORDED') = (revision = 1)),
  CHECK ((event_type = 'RETIRED') = (declaration_status = 'RETIRED_RECORDED')),
  CHECK ((revision = 1) = (change_reason IS NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_questionnaire_versions (
  questionnaire_version TEXT   PRIMARY KEY,
  questionnaire        TEXT    NOT NULL,
  questionnaire_sha256 TEXT    NOT NULL CHECK (${SHA('questionnaire_sha256')}),
  control_catalog_version TEXT NOT NULL,
  control_catalog      TEXT    NOT NULL,
  control_catalog_sha256 TEXT  NOT NULL CHECK (${SHA('control_catalog_sha256')}),
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_assessments (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_id        TEXT    NOT NULL UNIQUE CHECK (${ID('assessment_id', 'TPA')}),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  dependency_id        TEXT    NOT NULL UNIQUE REFERENCES tpr_dependencies(dependency_id),
  current_revision     INTEGER NOT NULL CHECK (current_revision >= 1),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS tpr_assessments_by_system ON tpr_assessments (system_id, seq);
CREATE TABLE IF NOT EXISTS tpr_assessment_revisions (
  seq                  INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_id        TEXT    NOT NULL REFERENCES tpr_assessments(assessment_id),
  revision             INTEGER NOT NULL CHECK (revision >= 1),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  dependency_id        TEXT    NOT NULL REFERENCES tpr_dependencies(dependency_id),
  dependency_revision  INTEGER NOT NULL CHECK (dependency_revision >= 1),
  supplier_id          TEXT    NOT NULL REFERENCES tpr_suppliers(supplier_id),
  supplier_revision    INTEGER NOT NULL CHECK (supplier_revision >= 1),
  offering_id          TEXT    NOT NULL REFERENCES tpr_offerings(offering_id),
  offering_revision    INTEGER NOT NULL CHECK (offering_revision >= 1),
  questionnaire_version TEXT   NOT NULL REFERENCES tpr_questionnaire_versions(questionnaire_version),
  control_catalog_version TEXT NOT NULL,
  content              TEXT    NOT NULL,
  content_sha256       TEXT    NOT NULL CHECK (${SHA('content_sha256')}),
  assessment_date      TEXT    NOT NULL CHECK (${DATE('assessment_date')}),
  review_disposition   TEXT    NOT NULL CHECK (review_disposition IN (${list(DISPOSITIONS)})),
  next_reassessment_date TEXT  CHECK (${DATE('next_reassessment_date')}),
  material_change      INTEGER NOT NULL CHECK (material_change IN (0, 1)),
  revision_reason      TEXT,
  recorded_at          TEXT    NOT NULL,
  ${ACTOR},
  UNIQUE (assessment_id, revision),
  CHECK ((revision = 1) = (revision_reason IS NULL)),
  CHECK (revision > 1 OR material_change = 0)
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_evidence_links (
  assessment_id        TEXT    NOT NULL,
  revision             INTEGER NOT NULL,
  evidence_id          TEXT    NOT NULL REFERENCES evidence_records(evidence_id),
  system_id            TEXT    NOT NULL REFERENCES registered_ai_systems(system_id),
  evidence_status_at_record TEXT NOT NULL CHECK (evidence_status_at_record = 'SUBMITTED'),
  evidence_sha256_at_record TEXT NOT NULL,
  link_reason          TEXT    NOT NULL,
  declared_issued_on   TEXT    CHECK (${DATE('declared_issued_on')}),
  declared_expires_on  TEXT    CHECK (${DATE('declared_expires_on')}),
  PRIMARY KEY (assessment_id, revision, evidence_id),
  FOREIGN KEY (assessment_id, revision) REFERENCES tpr_assessment_revisions(assessment_id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS tpr_submissions (
  submission_key       TEXT    PRIMARY KEY,
  kind                 TEXT    NOT NULL,
  scope                TEXT    NOT NULL,
  fingerprint          TEXT    NOT NULL,
  record_id            TEXT    NOT NULL,
  recorded_at          TEXT    NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS tpr_dependencies_offering_matches BEFORE INSERT ON tpr_dependencies
  WHEN NOT EXISTS (SELECT 1 FROM tpr_offerings o WHERE o.offering_id = NEW.offering_id AND o.supplier_id = NEW.supplier_id)
  BEGIN SELECT RAISE(ABORT, 'a dependency offering must be recorded under the dependency supplier'); END;
CREATE TRIGGER IF NOT EXISTS tpr_subprocessors_offering_matches BEFORE INSERT ON tpr_subprocessors
  WHEN NEW.offering_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tpr_offerings o WHERE o.offering_id = NEW.offering_id AND o.supplier_id = NEW.supplier_id)
  BEGIN SELECT RAISE(ABORT, 'a subprocessor declaration offering must be recorded under the declaring supplier'); END;
CREATE TRIGGER IF NOT EXISTS tpr_assessments_dependency_matches BEFORE INSERT ON tpr_assessments
  WHEN NOT EXISTS (SELECT 1 FROM tpr_dependencies d WHERE d.dependency_id = NEW.dependency_id AND d.system_id = NEW.system_id)
  BEGIN SELECT RAISE(ABORT, 'an assessment belongs to a dependency of the same AI system'); END;
CREATE TRIGGER IF NOT EXISTS tpr_suppliers_identity BEFORE UPDATE ON tpr_suppliers
  WHEN NEW.supplier_id IS NOT OLD.supplier_id OR NEW.created_at IS NOT OLD.created_at OR NEW.current_revision <> OLD.current_revision + 1 OR OLD.relationship_status = 'RETIRED'
  BEGIN SELECT RAISE(ABORT, 'a recorded supplier keeps its identity, moves forward one revision at a time and is never re-activated'); END;
CREATE TRIGGER IF NOT EXISTS tpr_offerings_identity BEFORE UPDATE ON tpr_offerings
  WHEN NEW.offering_id IS NOT OLD.offering_id OR NEW.supplier_id IS NOT OLD.supplier_id OR NEW.created_at IS NOT OLD.created_at OR NEW.current_revision <> OLD.current_revision + 1 OR OLD.offering_status = 'RETIRED'
  BEGIN SELECT RAISE(ABORT, 'a recorded offering keeps its identity and supplier, moves forward one revision at a time and is never re-activated'); END;
CREATE TRIGGER IF NOT EXISTS tpr_dependencies_identity BEFORE UPDATE ON tpr_dependencies
  WHEN NEW.dependency_id IS NOT OLD.dependency_id OR NEW.system_id IS NOT OLD.system_id OR NEW.supplier_id IS NOT OLD.supplier_id OR NEW.offering_id IS NOT OLD.offering_id
    OR NEW.created_at IS NOT OLD.created_at OR NEW.current_revision <> OLD.current_revision + 1 OR OLD.dependency_status = 'RETIRED_RECORDED'
  BEGIN SELECT RAISE(ABORT, 'a declared supplier dependency keeps its identity, moves forward one revision at a time and is never re-activated'); END;
CREATE TRIGGER IF NOT EXISTS tpr_subprocessors_identity BEFORE UPDATE ON tpr_subprocessors
  WHEN NEW.subprocessor_id IS NOT OLD.subprocessor_id OR NEW.supplier_id IS NOT OLD.supplier_id OR NEW.subprocessor_supplier_id IS NOT OLD.subprocessor_supplier_id OR NEW.declared_name IS NOT OLD.declared_name
    OR NEW.normalized_declared_name IS NOT OLD.normalized_declared_name OR NEW.offering_id IS NOT OLD.offering_id OR NEW.created_at IS NOT OLD.created_at OR NEW.current_revision <> OLD.current_revision + 1
    OR OLD.declaration_status = 'RETIRED_RECORDED'
  BEGIN SELECT RAISE(ABORT, 'a subprocessor declaration keeps its identity, moves forward one revision at a time and is never re-activated'); END;
CREATE TRIGGER IF NOT EXISTS tpr_assessments_identity BEFORE UPDATE ON tpr_assessments
  WHEN NEW.assessment_id IS NOT OLD.assessment_id OR NEW.system_id IS NOT OLD.system_id OR NEW.dependency_id IS NOT OLD.dependency_id OR NEW.created_at IS NOT OLD.created_at
    OR NEW.current_revision <> OLD.current_revision + 1
  BEGIN SELECT RAISE(ABORT, 'a supplier assessment keeps its identity and moves forward one revision at a time'); END;
${['tpr_suppliers', 'tpr_offerings', 'tpr_dependencies', 'tpr_subprocessors', 'tpr_assessments'].map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
${HISTORY_TABLES.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${RETAINED}'); END;`).join('\n')}
`;

const sha256 = (/** @type {string} */ s) => createHash('sha256').update(s, 'utf8').digest('hex');
/** @param {unknown} s */
const json = (s) => { try { return JSON.parse(String(s)); } catch { return null; } };
const nStr = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));

/**
 * Seed the current questionnaire / control-catalog version (immutable; an existing row is never replaced). Called
 * inside the migration transaction.
 * @param {import('node:sqlite').DatabaseSync} db @param {string} at
 */
export function seedThirdPartyQuestionnaire(db, at) {
  const q = canonicalJson(QUESTIONNAIRE), c = canonicalJson(CONTROL_CATALOG);
  db.prepare(`INSERT OR IGNORE INTO tpr_questionnaire_versions (questionnaire_version, questionnaire, questionnaire_sha256, control_catalog_version, control_catalog, control_catalog_sha256, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(QUESTIONNAIRE_VERSION, q, sha256(q), CONTROL_CATALOG_VERSION, c, sha256(c), at);
}

const SUP_COLS = `s.supplier_id, s.current_revision, s.relationship_status AS pointer_status, s.created_at, s.updated_at, r.name, r.classification, r.service_role, r.description, r.declared_jurisdiction,
  r.relationship_owner, r.criticality, r.declared_provider_group, r.declared_aliases, r.subprocessor_disclosure, r.provenance_type, r.provenance_description, r.recorded_at, r.change_reason, r.event_type`;
const SUP_FROM = 'FROM tpr_suppliers s JOIN tpr_supplier_revisions r ON r.supplier_id = s.supplier_id AND r.revision = s.current_revision';
const SUP_REV_COLS = `r.supplier_id, r.revision, r.event_type, r.name, r.classification, r.service_role, r.description, r.declared_jurisdiction, r.relationship_owner, r.relationship_status AS pointer_status,
  r.criticality, r.declared_provider_group, r.declared_aliases, r.subprocessor_disclosure, r.provenance_type, r.provenance_description, r.change_reason, r.recorded_at`;
const OFF_COLS = `o.offering_id, o.supplier_id, o.current_revision, o.offering_status AS pointer_status, o.created_at, o.updated_at, r.name, r.offering_type, r.description, r.declared_version, r.deployment_model,
  r.data_processing_role, r.operational_criticality, r.provenance_type, r.provenance_description, r.recorded_at, r.change_reason, r.event_type`;
const OFF_FROM = 'FROM tpr_offerings o JOIN tpr_offering_revisions r ON r.offering_id = o.offering_id AND r.revision = o.current_revision';
const OFF_REV_COLS = `r.offering_id, r.supplier_id, r.revision, r.event_type, r.name, r.offering_type, r.description, r.declared_version, r.deployment_model, r.data_processing_role, r.operational_criticality,
  r.offering_status AS pointer_status, r.provenance_type, r.provenance_description, r.change_reason, r.recorded_at`;
const DEP_COLS = `d.dependency_id, d.system_id, d.supplier_id, d.offering_id, d.current_revision, d.dependency_status AS pointer_status, d.created_at, d.updated_at, r.purpose, r.dependency_role, r.materiality,
  r.requirement, r.data_use_context, r.alternative_provider, r.lineage_component_id, r.evidence_id, r.provenance_type, r.provenance_description, r.supplier_revision, r.offering_revision, r.change_reason,
  r.recorded_at, r.event_type, sr.name AS supplier_name, s.relationship_status AS supplier_status, s.current_revision AS supplier_current_revision, orv.name AS offering_name, o.offering_status,
  o.current_revision AS offering_current_revision`;
const DEP_FROM = `FROM tpr_dependencies d JOIN tpr_dependency_revisions r ON r.dependency_id = d.dependency_id AND r.revision = d.current_revision
  JOIN tpr_suppliers s ON s.supplier_id = d.supplier_id JOIN tpr_supplier_revisions sr ON sr.supplier_id = s.supplier_id AND sr.revision = s.current_revision
  JOIN tpr_offerings o ON o.offering_id = d.offering_id JOIN tpr_offering_revisions orv ON orv.offering_id = o.offering_id AND orv.revision = o.current_revision`;
const DEP_REV_COLS = `r.dependency_id, r.revision, r.system_id, r.event_type, r.purpose, r.dependency_role, r.materiality, r.requirement, r.data_use_context, r.alternative_provider, r.lineage_component_id,
  r.evidence_id, r.provenance_type, r.provenance_description, r.dependency_status AS pointer_status, r.supplier_revision, r.offering_revision, r.change_reason, r.recorded_at`;
const SPX_COLS = `x.subprocessor_id, x.supplier_id, x.subprocessor_supplier_id, x.declared_name, x.offering_id, x.current_revision, x.declaration_status AS pointer_status, x.created_at, x.updated_at, r.role, r.basis,
  r.basis_description, r.provenance_type, r.change_reason, r.recorded_at, r.event_type, (SELECT sr.name FROM tpr_suppliers s2 JOIN tpr_supplier_revisions sr ON sr.supplier_id = s2.supplier_id AND sr.revision = s2.current_revision
  WHERE s2.supplier_id = x.subprocessor_supplier_id) AS subprocessor_name, (SELECT sr.name FROM tpr_suppliers s3 JOIN tpr_supplier_revisions sr ON sr.supplier_id = s3.supplier_id AND sr.revision = s3.current_revision
  WHERE s3.supplier_id = x.supplier_id) AS supplier_name`;
const SPX_FROM = 'FROM tpr_subprocessors x JOIN tpr_subprocessor_revisions r ON r.subprocessor_id = x.subprocessor_id AND r.revision = x.current_revision';
const ASR_COLS = `v.assessment_id, v.revision, v.system_id, v.dependency_id, v.dependency_revision, v.supplier_id, v.supplier_revision, v.offering_id, v.offering_revision, v.questionnaire_version,
  v.control_catalog_version, v.content, v.content_sha256, v.assessment_date, v.review_disposition, v.next_reassessment_date, v.material_change, v.revision_reason, v.recorded_at`;

const identity = Object.freeze({ recordedBy: null, actorVerification: 'unverified', identityStatus: 'UNVERIFIED_LOCAL_ACTOR' });
const declared = Object.freeze({ verification: 'NOT_VERIFIED', recordBasis: 'RECORDED_DECLARATION' });

/** @param {any} r */
const supplierRecord = (r) => ({ supplierId: String(r.supplier_id), currentRevision: Number(r.current_revision ?? r.revision), relationshipStatus: String(r.pointer_status), name: String(r.name),
  classification: String(r.classification), serviceRole: String(r.service_role), description: String(r.description), declaredJurisdiction: nStr(r.declared_jurisdiction), relationshipOwner: String(r.relationship_owner),
  criticality: String(r.criticality), declaredProviderGroup: nStr(r.declared_provider_group), declaredAliases: /** @type {string[]} */ (json(r.declared_aliases) ?? []), subprocessorDisclosure: String(r.subprocessor_disclosure),
  provenanceType: String(r.provenance_type), provenanceDescription: String(r.provenance_description), createdAt: nStr(r.created_at), updatedAt: nStr(r.updated_at), recordedAt: String(r.recorded_at), ...declared, ...identity });
/** @param {any} r */
const supplierRevision = (r) => ({ ...supplierRecord(r), revision: Number(r.revision), eventType: String(r.event_type), changeReason: nStr(r.change_reason) });
/** @param {any} r */
const offeringRecord = (r) => ({ offeringId: String(r.offering_id), supplierId: String(r.supplier_id), currentRevision: Number(r.current_revision ?? r.revision), offeringStatus: String(r.pointer_status), name: String(r.name),
  offeringType: String(r.offering_type), description: String(r.description), declaredVersion: nStr(r.declared_version), deploymentModel: String(r.deployment_model), dataProcessingRole: String(r.data_processing_role),
  operationalCriticality: String(r.operational_criticality), provenanceType: String(r.provenance_type), provenanceDescription: String(r.provenance_description), createdAt: nStr(r.created_at), updatedAt: nStr(r.updated_at),
  recordedAt: String(r.recorded_at), ...declared, ...identity });
/** @param {any} r */
const offeringRevision = (r) => ({ ...offeringRecord(r), revision: Number(r.revision), eventType: String(r.event_type), changeReason: nStr(r.change_reason) });
/** @param {any} r */
const dependencyRecord = (r) => ({ dependencyId: String(r.dependency_id), systemId: String(r.system_id), supplierId: String(r.supplier_id), offeringId: String(r.offering_id), currentRevision: Number(r.current_revision),
  dependencyStatus: String(r.pointer_status), purpose: String(r.purpose), dependencyRole: String(r.dependency_role), materiality: String(r.materiality), requirement: String(r.requirement), dataUseContext: String(r.data_use_context),
  alternativeProvider: String(r.alternative_provider), lineageComponentId: nStr(r.lineage_component_id), evidenceId: nStr(r.evidence_id), provenanceType: String(r.provenance_type), provenanceDescription: String(r.provenance_description),
  pinnedSupplierRevision: Number(r.supplier_revision), pinnedOfferingRevision: Number(r.offering_revision), supplierName: String(r.supplier_name), supplierStatus: String(r.supplier_status),
  supplierCurrentRevision: Number(r.supplier_current_revision), offeringName: String(r.offering_name), offeringStatus: String(r.offering_status), offeringCurrentRevision: Number(r.offering_current_revision),
  createdAt: String(r.created_at), updatedAt: String(r.updated_at), recordedAt: String(r.recorded_at), runtimeConfirmation: 'NOT_CONFIRMED', ...declared, ...identity });
/** @param {any} r */
const dependencyRevision = (r) => ({ dependencyId: String(r.dependency_id), revision: Number(r.revision), systemId: String(r.system_id), eventType: String(r.event_type), purpose: String(r.purpose), dependencyRole: String(r.dependency_role),
  materiality: String(r.materiality), requirement: String(r.requirement), dataUseContext: String(r.data_use_context), alternativeProvider: String(r.alternative_provider), lineageComponentId: nStr(r.lineage_component_id),
  evidenceId: nStr(r.evidence_id), provenanceType: String(r.provenance_type), provenanceDescription: String(r.provenance_description), dependencyStatus: String(r.pointer_status), supplierRevision: Number(r.supplier_revision),
  offeringRevision: Number(r.offering_revision), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), ...identity });
/** @param {any} r */
const subprocessorRecord = (r) => ({ subprocessorId: String(r.subprocessor_id), supplierId: String(r.supplier_id), supplierName: nStr(r.supplier_name), subprocessorSupplierId: nStr(r.subprocessor_supplier_id),
  subprocessorName: r.subprocessor_supplier_id ? nStr(r.subprocessor_name) : nStr(r.declared_name), resolution: r.subprocessor_supplier_id ? 'REGISTERED_SUPPLIER' : 'UNRESOLVED_DECLARED_NAME', offeringId: nStr(r.offering_id),
  currentRevision: Number(r.current_revision), declarationStatus: String(r.pointer_status), role: String(r.role), basis: String(r.basis), basisDescription: String(r.basis_description), provenanceType: String(r.provenance_type),
  createdAt: String(r.created_at), updatedAt: String(r.updated_at), recordedAt: String(r.recorded_at), ...declared, ...identity });

/**
 * @param {{
 *   getDb: () => import('node:sqlite').DatabaseSync | null,
 *   isAvailable: () => boolean,
 *   rollback: () => void,
 *   StoreError: new (code: 'UNAVAILABLE' | 'INVALID_RECORD' | 'WRITE_FAILED') => Error,
 *   options?: { today?: () => string },
 * }} deps
 */
export function createThirdPartyRiskOps({ getDb, isAvailable, rollback, StoreError, options }) {
  /** @type {Record<string, string>} */
  const SQL = {
    system: 'SELECT system_id, name, purpose, owner, lifecycle_stage, revision FROM registered_ai_systems WHERE system_id = ?',
    systemsAll: 'SELECT system_id, name, lifecycle_stage FROM registered_ai_systems ORDER BY seq ASC LIMIT ?',
    // ---- suppliers ----
    supplierById: `SELECT ${SUP_COLS} ${SUP_FROM} WHERE s.supplier_id = ?`,
    supplierByName: 'SELECT supplier_id FROM tpr_suppliers WHERE normalized_name = ?',
    suppliersAll: `SELECT ${SUP_COLS} ${SUP_FROM} ORDER BY s.seq ASC LIMIT ?`,
    supplierCount: 'SELECT COUNT(*) AS n FROM tpr_suppliers',
    supplierRevisions: `SELECT ${SUP_REV_COLS} FROM tpr_supplier_revisions r WHERE r.supplier_id = ? ORDER BY r.revision DESC LIMIT ?`,
    supplierInsert: 'INSERT INTO tpr_suppliers (supplier_id, normalized_name, current_revision, relationship_status, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)',
    supplierBump: 'UPDATE tpr_suppliers SET current_revision = current_revision + 1, normalized_name = ?, relationship_status = ?, updated_at = ? WHERE supplier_id = ? AND current_revision = ?',
    supplierRevisionInsert: `INSERT INTO tpr_supplier_revisions (supplier_id, revision, event_type, name, normalized_name, classification, service_role, description, declared_jurisdiction, relationship_owner, relationship_status,
      criticality, declared_provider_group, declared_aliases, subprocessor_disclosure, provenance_type, provenance_description, change_reason, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    // ---- offerings ----
    offeringById: `SELECT ${OFF_COLS} ${OFF_FROM} WHERE o.offering_id = ?`,
    offeringByName: 'SELECT offering_id FROM tpr_offerings WHERE supplier_id = ? AND normalized_name = ?',
    offeringsFor: `SELECT ${OFF_COLS} ${OFF_FROM} WHERE o.supplier_id = ? ORDER BY o.seq ASC LIMIT ?`,
    offeringsAll: `SELECT ${OFF_COLS} ${OFF_FROM} ORDER BY o.seq ASC LIMIT ?`,
    offeringCountFor: 'SELECT COUNT(*) AS n FROM tpr_offerings WHERE supplier_id = ?',
    offeringRevisions: `SELECT ${OFF_REV_COLS} FROM tpr_offering_revisions r WHERE r.offering_id = ? ORDER BY r.revision DESC LIMIT ?`,
    offeringInsert: 'INSERT INTO tpr_offerings (offering_id, supplier_id, normalized_name, current_revision, offering_status, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)',
    offeringBump: 'UPDATE tpr_offerings SET current_revision = current_revision + 1, normalized_name = ?, offering_status = ?, updated_at = ? WHERE offering_id = ? AND current_revision = ?',
    offeringRevisionInsert: `INSERT INTO tpr_offering_revisions (offering_id, revision, supplier_id, event_type, name, offering_type, description, declared_version, deployment_model, data_processing_role,
      operational_criticality, offering_status, provenance_type, provenance_description, change_reason, recorded_at, recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    // ---- dependencies ----
    dependencyById: `SELECT ${DEP_COLS} ${DEP_FROM} WHERE d.dependency_id = ?`,
    dependenciesFor: `SELECT ${DEP_COLS} ${DEP_FROM} WHERE d.system_id = ? ORDER BY d.seq ASC LIMIT ?`,
    dependenciesAll: `SELECT ${DEP_COLS} ${DEP_FROM} ORDER BY d.seq ASC LIMIT ?`,
    dependenciesForSupplier: `SELECT ${DEP_COLS} ${DEP_FROM} WHERE d.supplier_id = ? ORDER BY d.seq ASC LIMIT ?`,
    dependencyCountFor: 'SELECT COUNT(*) AS n FROM tpr_dependencies WHERE system_id = ?',
    dependencyCount: 'SELECT COUNT(*) AS n FROM tpr_dependencies',
    activeDependencyFor: "SELECT dependency_id FROM tpr_dependencies WHERE system_id = ? AND offering_id = ? AND dependency_status = 'ACTIVE'",
    dependencyRevisions: `SELECT ${DEP_REV_COLS} FROM tpr_dependency_revisions r WHERE r.dependency_id = ? ORDER BY r.revision DESC LIMIT ?`,
    dependencyRevisionAt: `SELECT ${DEP_REV_COLS} FROM tpr_dependency_revisions r WHERE r.dependency_id = ? AND r.revision = ?`,
    dependencyInsert: "INSERT INTO tpr_dependencies (dependency_id, system_id, supplier_id, offering_id, current_revision, dependency_status, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 'ACTIVE', ?, ?)",
    dependencyBump: 'UPDATE tpr_dependencies SET current_revision = current_revision + 1, dependency_status = ?, updated_at = ? WHERE dependency_id = ? AND current_revision = ?',
    dependencyRevisionInsert: `INSERT INTO tpr_dependency_revisions (dependency_id, revision, system_id, event_type, purpose, dependency_role, materiality, requirement, data_use_context, alternative_provider,
      lineage_component_id, evidence_id, provenance_type, provenance_description, dependency_status, supplier_revision, offering_revision, change_reason, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    // ---- subprocessors ----
    subprocessorById: `SELECT ${SPX_COLS} ${SPX_FROM} WHERE x.subprocessor_id = ?`,
    subprocessorsFor: `SELECT ${SPX_COLS} ${SPX_FROM} WHERE x.supplier_id = ? ORDER BY x.seq ASC LIMIT ?`,
    subprocessorsOf: `SELECT ${SPX_COLS} ${SPX_FROM} WHERE x.subprocessor_supplier_id = ? ORDER BY x.seq ASC LIMIT ?`,
    subprocessorsAll: `SELECT ${SPX_COLS} ${SPX_FROM} ORDER BY x.seq ASC LIMIT ?`,
    subprocessorCountFor: 'SELECT COUNT(*) AS n FROM tpr_subprocessors WHERE supplier_id = ?',
    subprocessorCount: 'SELECT COUNT(*) AS n FROM tpr_subprocessors',
    subprocessorEdges: "SELECT supplier_id, subprocessor_supplier_id FROM tpr_subprocessors WHERE declaration_status = 'ACTIVE' AND subprocessor_supplier_id IS NOT NULL ORDER BY seq ASC LIMIT ?",
    subprocessorActiveDuplicate: `SELECT subprocessor_id FROM tpr_subprocessors WHERE supplier_id = ? AND ifnull(subprocessor_supplier_id, '') = ifnull(?, '') AND ifnull(normalized_declared_name, '') = ifnull(?, '')
      AND ifnull(offering_id, '') = ifnull(?, '') AND declaration_status = 'ACTIVE'`,
    subprocessorRevisions: `SELECT r.subprocessor_id, r.revision, r.event_type, r.role, r.basis, r.basis_description, r.provenance_type, r.declaration_status, r.change_reason, r.recorded_at
      FROM tpr_subprocessor_revisions r WHERE r.subprocessor_id = ? ORDER BY r.revision DESC LIMIT ?`,
    subprocessorInsert: `INSERT INTO tpr_subprocessors (subprocessor_id, supplier_id, subprocessor_supplier_id, declared_name, normalized_declared_name, offering_id, current_revision, declaration_status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 'ACTIVE', ?, ?)`,
    subprocessorBump: 'UPDATE tpr_subprocessors SET current_revision = current_revision + 1, declaration_status = ?, updated_at = ? WHERE subprocessor_id = ? AND current_revision = ?',
    subprocessorRevisionInsert: `INSERT INTO tpr_subprocessor_revisions (subprocessor_id, revision, supplier_id, event_type, role, basis, basis_description, provenance_type, declaration_status, change_reason, recorded_at,
      recorded_by, actor_verification) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    // ---- questionnaire ----
    questionnaireByVersion: 'SELECT questionnaire_version, questionnaire, questionnaire_sha256, control_catalog_version, control_catalog, control_catalog_sha256, recorded_at FROM tpr_questionnaire_versions WHERE questionnaire_version = ?',
    questionnaireVersions: 'SELECT questionnaire_version, questionnaire_sha256, control_catalog_version, control_catalog_sha256, recorded_at FROM tpr_questionnaire_versions ORDER BY questionnaire_version ASC LIMIT 50',
    // ---- assessments ----
    assessmentById: 'SELECT assessment_id, system_id, dependency_id, current_revision, created_at, updated_at FROM tpr_assessments WHERE assessment_id = ?',
    assessmentByDependency: 'SELECT assessment_id, system_id, dependency_id, current_revision, created_at, updated_at FROM tpr_assessments WHERE dependency_id = ?',
    assessmentsFor: 'SELECT assessment_id, system_id, dependency_id, current_revision, created_at, updated_at FROM tpr_assessments WHERE system_id = ? ORDER BY seq ASC LIMIT ?',
    assessmentRevisionAt: `SELECT ${ASR_COLS} FROM tpr_assessment_revisions v WHERE v.assessment_id = ? AND v.revision = ?`,
    assessmentRevisions: `SELECT ${ASR_COLS} FROM tpr_assessment_revisions v WHERE v.assessment_id = ? ORDER BY v.revision DESC LIMIT ?`,
    assessmentInsert: 'INSERT INTO tpr_assessments (assessment_id, system_id, dependency_id, current_revision, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)',
    assessmentBump: 'UPDATE tpr_assessments SET current_revision = current_revision + 1, updated_at = ? WHERE assessment_id = ? AND current_revision = ?',
    assessmentRevisionInsert: `INSERT INTO tpr_assessment_revisions (assessment_id, revision, system_id, dependency_id, dependency_revision, supplier_id, supplier_revision, offering_id, offering_revision,
      questionnaire_version, control_catalog_version, content, content_sha256, assessment_date, review_disposition, next_reassessment_date, material_change, revision_reason, recorded_at, recorded_by, actor_verification)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unverified')`,
    linksAt: `SELECT evidence_id, evidence_status_at_record, evidence_sha256_at_record, link_reason, declared_issued_on, declared_expires_on FROM tpr_evidence_links
      WHERE assessment_id = ? AND revision = ? ORDER BY evidence_id ASC`,
    linkInsert: `INSERT INTO tpr_evidence_links (assessment_id, revision, evidence_id, system_id, evidence_status_at_record, evidence_sha256_at_record, link_reason, declared_issued_on, declared_expires_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    // ---- QW14 evidence / QW21 lineage (read-only) ----
    evidenceById: 'SELECT evidence_id, system_id, status, title, sha256 FROM evidence_records WHERE evidence_id = ?',
    latestIntegrity: "SELECT integrity_result FROM evidence_events WHERE evidence_id = ? AND event_type = 'INTEGRITY_CHECKED' ORDER BY seq DESC LIMIT 1",
    lineageComponent: `SELECT c.component_id, c.system_id, c.category, c.reference_kind, c.component_status, c.current_revision, r.display_name, r.declared_provider, r.declared_version
      FROM ai_lineage_components c JOIN ai_lineage_component_revisions r ON r.component_id = c.component_id AND r.revision = c.current_revision WHERE c.component_id = ?`,
    lineageCandidates: `SELECT c.component_id, c.category, c.current_revision, r.display_name, r.declared_provider, r.declared_version FROM ai_lineage_components c
      JOIN ai_lineage_component_revisions r ON r.component_id = c.component_id AND r.revision = c.current_revision
      WHERE c.system_id = ? AND c.component_status = 'ACTIVE' AND c.reference_kind = 'EXTERNAL_DECLARED' ORDER BY c.seq ASC LIMIT ?`,
    lineageRelationshipsOfComponent: `SELECT relationship_id, system_id, relationship_type, source_key, target_key FROM ai_lineage_relationships
      WHERE relationship_status = 'ACTIVE' AND (source_component_id = ? OR target_component_id = ?) ORDER BY seq ASC LIMIT ?`,
    lineageSystemDependents: `SELECT relationship_id, system_id FROM ai_lineage_relationships WHERE target_system_id = ? AND relationship_status = 'ACTIVE' ORDER BY seq ASC LIMIT ?`,
    // ---- alerts (read-only) ----
    alertsFor: `SELECT alert_id, rule_id, severity, source_record_id, title, condition_state, acknowledgment, occurrence, first_detected_at, updated_at FROM governance_alerts
      WHERE system_id = ? AND category = 'THIRD_PARTY_RISK' ORDER BY seq DESC LIMIT ?`,
    alertActive: "SELECT 1 AS present FROM governance_alerts WHERE correlation_key = ? AND condition_state = 'ACTIVE'",
    // ---- submissions ----
    submission: 'SELECT submission_key, kind, scope, fingerprint, record_id FROM tpr_submissions WHERE submission_key = ?',
    submissionInsert: 'INSERT INTO tpr_submissions (submission_key, kind, scope, fingerprint, record_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?)',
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
  /** Bounded read: more rows than `max` ⇒ the source is reported unavailable (never silently truncated). @param {string} name @param {number} max @param {...any} args */
  const all = (name, max, ...args) => { const rows = /** @type {any[]} */ (st()[name].all(...args, max + 1)); if (rows.length > max) throw new StoreError('UNAVAILABLE'); return rows; };

  // ---- transaction helpers ----------------------------------------------------------------------------------
  /** @param {unknown} e @returns {never} */
  const fail = (e) => { rollback(); if (e instanceof StoreError) throw e; throw new StoreError('WRITE_FAILED'); };
  /** @template T @param {() => T} fn @returns {T} */
  const read = (fn) => {
    const db = ready();
    try { db.exec('BEGIN'); } catch { throw new StoreError('UNAVAILABLE'); }
    try { return fn(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('UNAVAILABLE'); } finally { rollback(); }
  };
  /**
   * @param {{ systemId: string | null, submissionKey: string, fingerprint: string, kind: string, onReplay: (recordId: string) => Record<string, any> | null, body: () => Record<string, any> }} m
   */
  const mutate = ({ systemId, submissionKey, fingerprint, kind, onReplay, body }) => {
    const db = ready();
    try { db.exec('BEGIN IMMEDIATE'); } catch { throw new StoreError('WRITE_FAILED'); }
    const scope = systemId ?? 'GLOBAL';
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

  // ---- lookups ------------------------------------------------------------------------------------------------
  const getSupplier = (/** @type {string} */ id) => /** @type {any} */ (st().supplierById.get(id)) ?? null;
  /** @param {string} supplierId @param {string} offeringId */
  const ownOffering = (supplierId, offeringId) => { const o = /** @type {any} */ (st().offeringById.get(offeringId)); return o && String(o.supplier_id) === supplierId ? o : null; };
  /** @param {string} systemId @param {string} id */
  const ownDependency = (systemId, id) => { const d = /** @type {any} */ (st().dependencyById.get(id)); return d && String(d.system_id) === systemId ? d : null; };
  /** @param {string} supplierId @param {string} id */
  const ownSubprocessor = (supplierId, id) => { const x = /** @type {any} */ (st().subprocessorById.get(id)); return x && String(x.supplier_id) === supplierId ? x : null; };
  /** @param {string} systemId @param {string} id */
  const ownAssessment = (systemId, id) => { const a = /** @type {any} */ (st().assessmentById.get(id)); return a && String(a.system_id) === systemId ? a : null; };

  /** Live admissibility of one QW14 evidence reference (read-only). @param {string} systemId @param {string} evidenceId @param {string | null} declaredExpiresOn */
  const evidenceState = (systemId, evidenceId, declaredExpiresOn) => {
    const e = /** @type {any} */ (st().evidenceById.get(evidenceId));
    const integ = e ? /** @type {any} */ (st().latestIntegrity.get(evidenceId)) : null;
    const state = evidenceLinkState({ record: e ? { status: String(e.status), systemId: String(e.system_id) } : null, systemId, latestIntegrityResult: integ ? nStr(integ.integrity_result) : null, declaredExpiresOn, today: today() });
    return { state, record: e && String(e.system_id) === systemId ? e : null };
  };
  /** @param {string} systemId @param {string | null} evidenceId */
  const dependencyEvidenceProblem = (systemId, evidenceId) => {
    if (!evidenceId) return null;
    const { state } = evidenceState(systemId, evidenceId, null);
    if (state === 'NOT_FOUND') return { outcome: 'evidence-not-found', fieldErrors: { evidenceId: 'No evidence record with this identifier exists for this AI system.' } };
    if (state !== 'AVAILABLE') return { outcome: 'evidence-not-admissible', fieldErrors: { evidenceId: `The evidence record is ${state}; it cannot be linked as supporting evidence.` } };
    return null;
  };
  /** QW21 association: an ACTIVE user-registered EXTERNAL_DECLARED component of the same system (never matched by name). @param {string} systemId @param {string | null} componentId */
  const lineageProblem = (systemId, componentId) => {
    if (!componentId) return null;
    const c = /** @type {any} */ (st().lineageComponent.get(componentId));
    if (!c || String(c.system_id) !== systemId || String(c.component_status) !== 'ACTIVE' || String(c.reference_kind) !== 'EXTERNAL_DECLARED') {
      return { outcome: 'lineage-invalid', fieldErrors: { lineageComponentId: 'Select an ACTIVE external declared lineage component registered for this AI system (QW21).' } };
    }
    return null;
  };
  /** @param {string} version */
  const questionnaireFor = (version) => {
    const r = /** @type {any} */ (st().questionnaireByVersion.get(version));
    if (!r) return null;
    const qOk = sha256(String(r.questionnaire)) === String(r.questionnaire_sha256), cOk = sha256(String(r.control_catalog)) === String(r.control_catalog_sha256);
    return { version: String(r.questionnaire_version), controlCatalogVersion: String(r.control_catalog_version), integrity: qOk && cOk ? 'VERIFIED' : 'DIGEST_MISMATCH',
      questionnaire: qOk ? json(r.questionnaire) : null, controlCatalog: cOk ? json(r.control_catalog) : null, questionnaireSha256: String(r.questionnaire_sha256), controlCatalogSha256: String(r.control_catalog_sha256),
      recordedAt: String(r.recorded_at) };
  };

  /**
   * Derived view of one assessment revision (pinned questionnaire + catalog, pinned dependency revision, LIVE evidence states).
   * @param {any} v assessment revision row @param {{ current?: { dependencyRevision: number, offeringRevision: number, supplierRevision: number } | null }} [opts]
   */
  const assessmentView = (v, opts = {}) => {
    const systemId = String(v.system_id);
    const raw = String(v.content);
    const integrity = sha256(raw) === String(v.content_sha256) ? 'VERIFIED' : 'DIGEST_MISMATCH';
    const content = integrity === 'VERIFIED' ? json(raw) : null;
    const qn = questionnaireFor(String(v.questionnaire_version));
    const depRev = /** @type {any} */ (st().dependencyRevisionAt.get(String(v.dependency_id), Number(v.dependency_revision)));
    const links = /** @type {any[]} */ (st().linksAt.all(String(v.assessment_id), Number(v.revision))).map((l) => {
      const live = evidenceState(systemId, String(l.evidence_id), nStr(l.declared_expires_on));
      return { evidenceId: String(l.evidence_id), linkReason: String(l.link_reason), declaredIssuedOn: nStr(l.declared_issued_on), declaredExpiresOn: nStr(l.declared_expires_on),
        statusAtRecord: String(l.evidence_status_at_record), sha256AtRecord: String(l.evidence_sha256_at_record), liveState: live.state, title: live.record ? String(live.record.title) : null,
        contentChangedSinceLink: live.record ? String(live.record.sha256) !== String(l.evidence_sha256_at_record) : null, claimVerification: 'NOT_VERIFIED' };
    });
    const base = { assessmentId: String(v.assessment_id), revision: Number(v.revision), systemId, dependencyId: String(v.dependency_id), pinned: { dependencyRevision: Number(v.dependency_revision),
      supplierId: String(v.supplier_id), supplierRevision: Number(v.supplier_revision), offeringId: String(v.offering_id), offeringRevision: Number(v.offering_revision), questionnaireVersion: String(v.questionnaire_version),
      controlCatalogVersion: String(v.control_catalog_version) }, contentSha256: String(v.content_sha256), integrity, assessmentDate: String(v.assessment_date), reviewDisposition: String(v.review_disposition),
      nextReassessmentDate: nStr(v.next_reassessment_date), materialChange: Number(v.material_change) === 1, revisionReason: nStr(v.revision_reason), recordedAt: String(v.recorded_at), evidenceLinks: links,
      dispositionEffect: 'LOCAL_NOTE_ONLY — not supplier approval and no change to any risk decision, review outcome or authorization.', ...identity };
    if (!content || !qn || qn.integrity !== 'VERIFIED' || !depRev) return { ...base, integrity: 'DIGEST_MISMATCH', derivable: false, content: null };
    const states = new Map(links.map((l) => [l.evidenceId, l.liveState]));
    const answerStates = deriveAnswerStates(qn.questionnaire, content.answers, states);
    const controlStates = deriveControlStates(qn.controlCatalog, content.controls, states);
    const dependency = { materiality: String(depRev.materiality), requirement: String(depRev.requirement), dataUseContext: String(depRev.data_use_context), alternativeProvider: String(depRev.alternative_provider) };
    const view = { ...base, derivable: true, content, declaredAssessor: String(content.declaredAssessor), findings: content.findings, dispositionNote: content.dispositionNote, answerStates, controlStates,
      exposure: exposureIndicators({ dependency, answerStates, controlStates }), gaps: assessmentGaps(answerStates, controlStates, states), pinnedDependencyAttributes: dependency };
    if (opts.current) return { ...view, currency: assessmentCurrency({ nextReassessmentDate: base.nextReassessmentDate, pinned: { dependencyRevision: base.pinned.dependencyRevision, offeringRevision: base.pinned.offeringRevision,
      supplierRevision: base.pinned.supplierRevision }, current: opts.current, today: today() }) };
    return view;
  };
  /** @param {any} dep dependency row (current) */
  const currentRevs = (dep) => ({ dependencyRevision: Number(dep.current_revision), offeringRevision: Number(dep.offering_current_revision), supplierRevision: Number(dep.supplier_current_revision) });
  /** Compact assessment summary for lists. @param {any} dep */
  const assessmentSummaryFor = (dep) => {
    const a = /** @type {any} */ (st().assessmentByDependency.get(String(dep.dependency_id)));
    if (!a) return null;
    const v = /** @type {any} */ (st().assessmentRevisionAt.get(String(a.assessment_id), Number(a.current_revision)));
    if (!v) throw new StoreError('UNAVAILABLE');
    const view = /** @type {any} */ (assessmentView(v, { current: currentRevs(dep) }));
    return { assessmentId: String(a.assessment_id), currentRevision: Number(a.current_revision), assessmentDate: view.assessmentDate, reviewDisposition: view.reviewDisposition, integrity: view.integrity,
      nextReassessmentDate: view.nextReassessmentDate, currency: view.currency ?? null, completeness: view.derivable ? view.exposure.assessmentCompleteness : null,
      exposureLevels: view.derivable ? Object.fromEntries(Object.entries(view.exposure.dimensions).map(([k, x]) => [k, /** @type {any} */ (x).level])) : null,
      evidenceProblemCount: view.derivable ? view.gaps.requiredEvidenceNotLinked.length + view.gaps.evidenceUnavailable.length : null, recordedContractualGaps: view.derivable ? view.gaps.contractualGaps.length : null };
  };

  // ---- global datasets (bounded; truncation ⇒ unavailable) ---------------------------------------------------------
  const globalData = () => {
    const systems = all('systemsAll', 10_000).map((s) => ({ systemId: String(s.system_id), name: String(s.name), lifecycleStage: String(s.lifecycle_stage) }));
    const suppliers = all('suppliersAll', L.suppliersMax).map((s) => ({ supplierId: String(s.supplier_id), name: String(s.name), relationshipStatus: String(s.pointer_status), criticality: String(s.criticality),
      declaredProviderGroup: nStr(s.declared_provider_group) }));
    const offerings = all('offeringsAll', L.suppliersMax * L.offeringsPerSupplierMax).map((o) => ({ offeringId: String(o.offering_id), supplierId: String(o.supplier_id), name: String(o.name), offeringStatus: String(o.pointer_status) }));
    const depRows = all('dependenciesAll', L.dependenciesTotalMax);
    const dependencies = depRows.map((d) => ({ dependencyId: String(d.dependency_id), systemId: String(d.system_id), supplierId: String(d.supplier_id), offeringId: String(d.offering_id), status: String(d.pointer_status),
      requirement: String(d.requirement), materiality: String(d.materiality), alternativeProvider: String(d.alternative_provider), lineageComponentId: nStr(d.lineage_component_id) }));
    const subprocessors = all('subprocessorsAll', L.subprocessorsTotalMax).map((x) => ({ subprocessorId: String(x.subprocessor_id), supplierId: String(x.supplier_id), subprocessorSupplierId: nStr(x.subprocessor_supplier_id),
      status: String(x.pointer_status), role: String(x.role) }));
    return { systems, suppliers, offerings, dependencies, subprocessors };
  };
  const concentrationOf = (/** @type {ReturnType<typeof globalData>} */ g) => concentrationAnalysis({ systems: g.systems, suppliers: g.suppliers, offerings: g.offerings, dependencies: g.dependencies, normalize: normalizeName });

  /** Supplier impact + recorded QW21 downstream dependents (read-only). @param {string} supplierId */
  const impactOf = (supplierId) => {
    const g = globalData();
    const impact = supplierImpact({ supplierId, suppliers: g.suppliers, offerings: g.offerings, dependencies: g.dependencies, systems: g.systems, subprocessors: g.subprocessors });
    const depById = new Map(g.dependencies.map((d) => [d.dependencyId, d]));
    const affectedIds = new Set(impact.potentiallyAffectedSystems.map((s) => String(s.systemId)));
    /** @type {any[]} */
    const lineageLinks = [];
    /** @type {any[]} */
    const downstreamSystems = [];
    for (const s of impact.potentiallyAffectedSystems) {
      for (const p of /** @type {any[]} */ (s.paths)) {
        const lcm = depById.get(p.dependencyId)?.lineageComponentId;
        if (!lcm || lineageLinks.length >= L.lineageLinksMax) continue;
        const rels = /** @type {any[]} */ (st().lineageRelationshipsOfComponent.all(lcm, lcm, L.lineageLinksMax));
        lineageLinks.push({ systemId: s.systemId, dependencyId: p.dependencyId, lineageComponentId: lcm, recordedRelationships: rels.map((r) => ({ relationshipId: String(r.relationship_id), relationshipType: String(r.relationship_type),
          sourceKey: String(r.source_key), targetKey: String(r.target_key) })), basis: 'QW21_DECLARED_RELATIONSHIPS' });
      }
      for (const r of /** @type {any[]} */ (st().lineageSystemDependents.all(s.systemId, L.lineageLinksMax))) {
        const from = String(r.system_id);
        if (affectedIds.has(from) || downstreamSystems.some((x) => x.systemId === from)) continue;
        const sys = g.systems.find((x) => x.systemId === from);
        downstreamSystems.push({ systemId: from, name: sys?.name ?? from, lifecycleStage: sys?.lifecycleStage ?? 'UNKNOWN', dependsOnSystemId: s.systemId, relationshipId: String(r.relationship_id), basis: 'QW21_DECLARED_SYSTEM_DEPENDENCY' });
      }
    }
    return { ...impact, lineage: { linkedComponents: lineageLinks, downstreamSystems: downstreamSystems.sort((a, b) => (a.systemId < b.systemId ? -1 : 1)),
      statement: 'Recorded QW21 lineage relationships of linked components and systems that declared a dependency on a potentially affected system. Read-only; nothing is matched by name.' } };
  };

  // ---- revision helpers ---------------------------------------------------------------------------------------
  /** @param {Record<string, any>} d */
  const supplierCur = (d) => ({ name: String(d.name), classification: String(d.classification), serviceRole: String(d.service_role), description: String(d.description), declaredJurisdiction: nStr(d.declared_jurisdiction),
    relationshipOwner: String(d.relationship_owner), relationshipStatus: String(d.pointer_status), criticality: String(d.criticality), declaredProviderGroup: nStr(d.declared_provider_group),
    declaredAliases: /** @type {string[]} */ (json(d.declared_aliases) ?? []), subprocessorDisclosure: String(d.subprocessor_disclosure), provenanceType: String(d.provenance_type), provenanceDescription: String(d.provenance_description) });
  /** @param {Record<string, any>} d */
  const offeringCur = (d) => ({ name: String(d.name), offeringType: String(d.offering_type), description: String(d.description), declaredVersion: nStr(d.declared_version), deploymentModel: String(d.deployment_model),
    dataProcessingRole: String(d.data_processing_role), operationalCriticality: String(d.operational_criticality), offeringStatus: String(d.pointer_status), provenanceType: String(d.provenance_type),
    provenanceDescription: String(d.provenance_description) });
  /** @param {Record<string, any>} d */
  const dependencyCur = (d) => ({ purpose: String(d.purpose), dependencyRole: String(d.dependency_role), materiality: String(d.materiality), requirement: String(d.requirement), dataUseContext: String(d.data_use_context),
    alternativeProvider: String(d.alternative_provider), lineageComponentId: nStr(d.lineage_component_id), evidenceId: nStr(d.evidence_id), provenanceType: String(d.provenance_type),
    provenanceDescription: String(d.provenance_description), dependencyStatus: String(d.pointer_status) });
  /** Alias advisories: other suppliers whose name or declared alias normalizes to this supplier's name / aliases (never merged). @param {string} selfId @param {string} name @param {string[]} aliases */
  const aliasAdvisories = (selfId, name, aliases) => {
    const mine = new Set([name, ...aliases].map(normalizeName));
    return all('suppliersAll', L.suppliersMax).filter((s) => String(s.supplier_id) !== selfId)
      .filter((s) => [String(s.name), ...(/** @type {string[]} */ (json(s.declared_aliases) ?? []))].some((x) => mine.has(normalizeName(x))))
      .map((s) => ({ supplierId: String(s.supplier_id), name: String(s.name), basis: 'NAME_OR_DECLARED_ALIAS_MATCH', merged: false }));
  };

  /** @param {string} assessmentId @param {number} revision @param {string} systemId @param {any} dep @param {Record<string, any>} content @param {boolean} material @param {string | null} reason @param {string} at */
  const insertAssessmentRevision = (assessmentId, revision, systemId, dep, content, material, reason, at) => {
    // Write-time evidence admissibility: same system, SUBMITTED, integrity not failed, declared expiry not past.
    /** @type {Record<string, string>} */
    const fieldErrors = {};
    let outcome = null;
    /** @type {Array<{ link: any, record: any }>} */
    const resolved = [];
    for (const link of content.evidenceLinks) {
      const { state, record } = evidenceState(systemId, link.evidenceId, link.declaredExpiresOn);
      if (state === 'NOT_FOUND') { fieldErrors[`evidenceLinks.${link.evidenceId}`] = 'No evidence record with this identifier exists for this AI system.'; outcome = outcome ?? 'evidence-not-found'; }
      else if (state !== 'AVAILABLE') { fieldErrors[`evidenceLinks.${link.evidenceId}`] = `The evidence record is ${state}; it cannot be linked as supporting evidence.`; outcome = outcome === 'evidence-not-found' ? outcome : 'evidence-not-admissible'; }
      else resolved.push({ link, record });
    }
    if (outcome) return { outcome, fieldErrors };
    const raw = canonicalJson(content);
    st().assessmentRevisionInsert.run(assessmentId, revision, systemId, String(dep.dependency_id), Number(dep.current_revision), String(dep.supplier_id), Number(dep.supplier_current_revision), String(dep.offering_id),
      Number(dep.offering_current_revision), QUESTIONNAIRE_VERSION, CONTROL_CATALOG_VERSION, raw, sha256(raw), content.assessmentDate, content.reviewDisposition, content.nextReassessmentDate, material ? 1 : 0, reason, at);
    for (const { link, record } of resolved) st().linkInsert.run(assessmentId, revision, link.evidenceId, systemId, 'SUBMITTED', String(record.sha256), link.linkReason, link.declaredIssuedOn, link.declaredExpiresOn);
    return null;
  };
  /** @param {string} systemId @param {string} assessmentId */
  const assessmentRecord = (systemId, assessmentId) => {
    const a = ownAssessment(systemId, assessmentId);
    if (!a) return null;
    const dep = ownDependency(systemId, String(a.dependency_id));
    const v = /** @type {any} */ (st().assessmentRevisionAt.get(assessmentId, Number(a.current_revision)));
    if (!dep || !v) throw new StoreError('UNAVAILABLE');
    return { assessmentId, systemId, dependencyId: String(a.dependency_id), currentRevision: Number(a.current_revision), createdAt: String(a.created_at), updatedAt: String(a.updated_at),
      supplierId: String(dep.supplier_id), supplierName: String(dep.supplier_name), offeringId: String(dep.offering_id), offeringName: String(dep.offering_name), dependencyStatus: String(dep.pointer_status),
      latest: assessmentView(v, { current: currentRevs(dep) }) };
  };

  const ops = {
    // ---- reads: global supplier directory ---------------------------------------------------------------------
    /** @param {{ classification?: string | null, relationshipStatus?: string | null, q?: string | null }} f */
    tprListSuppliers(f = {}) {
      return read(() => {
        const rows = all('suppliersAll', L.suppliersMax);
        const deps = all('dependenciesAll', L.dependenciesTotalMax);
        const out = rows.map(supplierRecord).filter((s) => (!f.classification || s.classification === f.classification) && (!f.relationshipStatus || s.relationshipStatus === f.relationshipStatus)
          && (!f.q || [s.name, ...s.declaredAliases].some((x) => normalizeName(x).includes(/** @type {string} */ (f.q)))))
          .map((s) => {
            const mine = deps.filter((d) => String(d.supplier_id) === s.supplierId);
            const active = mine.filter((d) => String(d.pointer_status) === 'ACTIVE');
            return { ...s, offeringCount: n(st().offeringCountFor.get(s.supplierId)), subprocessorDeclarationCount: n(st().subprocessorCountFor.get(s.supplierId)), activeDependencies: active.length,
              systemsWithActiveDependency: new Set(active.map((d) => String(d.system_id))).size };
          });
        return { suppliers: out, total: rows.length, filtered: out.length };
      });
    },
    /** @param {{ supplierId: string }} x */
    tprSupplier({ supplierId }) {
      return read(() => {
        const s = getSupplier(supplierId);
        if (!s) return null;
        const deps = all('dependenciesForSupplier', L.dependenciesTotalMax, supplierId);
        return { supplier: supplierRecord(s), revisions: /** @type {any[]} */ (st().supplierRevisions.all(supplierId, L.revisionsMax)).map(supplierRevision),
          offerings: all('offeringsFor', L.offeringsPerSupplierMax, supplierId).map(offeringRecord), subprocessors: all('subprocessorsFor', L.subprocessorsPerSupplierMax, supplierId).map(subprocessorRecord),
          declaredAsSubprocessorBy: all('subprocessorsOf', L.subprocessorsTotalMax, supplierId).map(subprocessorRecord),
          dependencySummary: { active: deps.filter((d) => String(d.pointer_status) === 'ACTIVE').length, retired: deps.filter((d) => String(d.pointer_status) !== 'ACTIVE').length,
            systemsWithActiveDependency: [...new Set(deps.filter((d) => String(d.pointer_status) === 'ACTIVE').map((d) => String(d.system_id)))].sort(),
            // Linked AI systems: one row per recorded dependency (declared — runtime use not confirmed).
            linkedSystems: deps.map((d) => { const sys = /** @type {any} */ (st().system.get(String(d.system_id))); return { systemId: String(d.system_id), name: sys ? String(sys.name) : String(d.system_id),
              lifecycleStage: sys ? String(sys.lifecycle_stage) : 'UNKNOWN', dependencyId: String(d.dependency_id), offeringId: String(d.offering_id), offeringName: String(d.offering_name), requirement: String(d.requirement),
              materiality: String(d.materiality), dependencyStatus: String(d.pointer_status), runtimeConfirmation: 'NOT_CONFIRMED' }; }) },
          aliasAdvisories: aliasAdvisories(supplierId, String(s.name), /** @type {string[]} */ (json(s.declared_aliases) ?? [])) };
      });
    },
    /** @param {{ supplierId: string, offeringId: string }} x */
    tprOffering({ supplierId, offeringId }) {
      return read(() => {
        if (!getSupplier(supplierId)) return null;
        const o = ownOffering(supplierId, offeringId);
        if (!o) return { notFound: 'offering' };
        return { offering: offeringRecord(o), revisions: /** @type {any[]} */ (st().offeringRevisions.all(offeringId, L.revisionsMax)).map(offeringRevision) };
      });
    },
    /** @param {{ supplierId: string, subprocessorId: string }} x */
    tprSubprocessor({ supplierId, subprocessorId }) {
      return read(() => {
        if (!getSupplier(supplierId)) return null;
        const x = ownSubprocessor(supplierId, subprocessorId);
        if (!x) return { notFound: 'subprocessor' };
        return { subprocessor: subprocessorRecord(x), revisions: /** @type {any[]} */ (st().subprocessorRevisions.all(subprocessorId, L.revisionsMax)).map((r) => ({ subprocessorId: String(r.subprocessor_id),
          revision: Number(r.revision), eventType: String(r.event_type), role: String(r.role), basis: String(r.basis), basisDescription: String(r.basis_description), provenanceType: String(r.provenance_type),
          declarationStatus: String(r.declaration_status), changeReason: nStr(r.change_reason), recordedAt: String(r.recorded_at), ...identity })) };
      });
    },
    tprConcentration() { return read(() => concentrationOf(globalData())); },
    /** @param {{ supplierId: string }} x */
    tprImpact({ supplierId }) { return read(() => (getSupplier(supplierId) ? impactOf(supplierId) : null)); },
    tprQuestionnaire() {
      return read(() => {
        const cur = questionnaireFor(QUESTIONNAIRE_VERSION);
        if (!cur) throw new StoreError('UNAVAILABLE');
        return { current: cur, versions: /** @type {any[]} */ (st().questionnaireVersions.all()).map((r) => ({ questionnaireVersion: String(r.questionnaire_version), questionnaireSha256: String(r.questionnaire_sha256),
          controlCatalogVersion: String(r.control_catalog_version), controlCatalogSha256: String(r.control_catalog_sha256), recordedAt: String(r.recorded_at) })) };
      });
    },
    tprGlobalExportData() {
      return read(() => {
        const g = globalData();
        return { suppliers: all('suppliersAll', L.suppliersMax).map(supplierRecord), offerings: all('offeringsAll', L.suppliersMax * L.offeringsPerSupplierMax).map(offeringRecord),
          subprocessors: all('subprocessorsAll', L.subprocessorsTotalMax).map(subprocessorRecord), concentration: concentrationOf(g) };
      });
    },

    // ---- reads: system scope ----------------------------------------------------------------------------------
    /** @param {{ systemId: string }} x */
    tprSystemOverview({ systemId }) {
      return read(() => {
        const sys = /** @type {any} */ (st().system.get(systemId));
        if (!sys) return null;
        const deps = all('dependenciesFor', L.dependenciesPerSystemMax, systemId);
        return { system: { id: String(sys.system_id), name: String(sys.name), purpose: String(sys.purpose), owner: String(sys.owner), lifecycleStage: String(sys.lifecycle_stage), revision: Number(sys.revision) },
          dependencies: deps.map((d) => ({ ...dependencyRecord(d), assessment: assessmentSummaryFor(d) })), total: deps.length, evaluatedOn: today() };
      });
    },
    /** @param {{ systemId: string, dependencyId: string }} x */
    tprDependency({ systemId, dependencyId }) {
      return read(() => {
        const d = ownDependency(systemId, dependencyId);
        if (!d) return null;
        return { dependency: dependencyRecord(d), revisions: /** @type {any[]} */ (st().dependencyRevisions.all(dependencyId, L.revisionsMax)).map(dependencyRevision), assessment: assessmentSummaryFor(d) };
      });
    },
    /** @param {{ systemId: string, assessmentId: string }} x */
    tprAssessment({ systemId, assessmentId }) {
      return read(() => {
        const rec = assessmentRecord(systemId, assessmentId);
        if (!rec) return null;
        const revisions = /** @type {any[]} */ (st().assessmentRevisions.all(assessmentId, L.assessmentRevisionsMax)).map((v) => ({ revision: Number(v.revision), assessmentDate: String(v.assessment_date),
          reviewDisposition: String(v.review_disposition), nextReassessmentDate: nStr(v.next_reassessment_date), materialChange: Number(v.material_change) === 1, revisionReason: nStr(v.revision_reason),
          contentSha256: String(v.content_sha256), questionnaireVersion: String(v.questionnaire_version), dependencyRevision: Number(v.dependency_revision), recordedAt: String(v.recorded_at) }));
        return { ...rec, revisions };
      });
    },
    /** @param {{ systemId: string, assessmentId: string, revision: number }} x */
    tprAssessmentRevision({ systemId, assessmentId, revision }) {
      return read(() => {
        if (!ownAssessment(systemId, assessmentId)) return null;
        const v = /** @type {any} */ (st().assessmentRevisionAt.get(assessmentId, revision));
        return v ? { revision: assessmentView(v) } : { notFound: 'revision' };
      });
    },
    /** @param {{ systemId: string }} x */
    tprLineageCandidates({ systemId }) {
      return read(() => ({ candidates: /** @type {any[]} */ (st().lineageCandidates.all(systemId, L.listMax)).map((c) => ({ componentId: String(c.component_id), category: String(c.category), revision: Number(c.current_revision),
        displayName: String(c.display_name), declaredProvider: nStr(c.declared_provider), declaredVersion: nStr(c.declared_version), referenceKind: 'EXTERNAL_DECLARED' })),
        statement: 'ACTIVE external declared lineage components registered for this AI system (QW21). Association is an explicit user choice; nothing is matched by name.' }));
    },
    /** @param {{ systemId: string }} x */
    tprMonitoringStatus({ systemId }) {
      return read(() => {
        let state = null, available = true;
        try { state = ops.thirdPartyStateForMonitoring(systemId); } catch { available = false; }
        return { available, conditions: state ? state.results : [], evaluatedOn: today(), alerts: /** @type {any[]} */ (st().alertsFor.all(systemId, 100)).map((a) => ({ alertId: String(a.alert_id), ruleId: String(a.rule_id),
          severity: String(a.severity), sourceRecordId: String(a.source_record_id), title: String(a.title), conditionState: String(a.condition_state), acknowledgment: String(a.acknowledgment),
          occurrence: Number(a.occurrence), firstDetectedAt: String(a.first_detected_at), updatedAt: String(a.updated_at) })) };
      });
    },
    /** @param {{ systemId: string }} x */
    tprSystemExportData({ systemId }) {
      return read(() => {
        const sys = /** @type {any} */ (st().system.get(systemId));
        if (!sys) return null;
        const deps = all('dependenciesFor', L.dependenciesPerSystemMax, systemId);
        const supplierIds = [...new Set(deps.map((d) => String(d.supplier_id)))].sort();
        const assessments = all('assessmentsFor', L.dependenciesPerSystemMax, systemId).map((a) => assessmentRecord(systemId, String(a.assessment_id)));
        const g = globalData();
        const conc = concentrationOf(g);
        return { system: { id: String(sys.system_id), name: String(sys.name), lifecycleStage: String(sys.lifecycle_stage), revision: Number(sys.revision) },
          dependencies: deps.map(dependencyRecord), assessments, suppliers: supplierIds.map((id) => supplierRecord(getSupplier(id))),
          subprocessors: supplierIds.flatMap((id) => all('subprocessorsFor', L.subprocessorsPerSupplierMax, id).map(subprocessorRecord)),
          concentration: { ...conc, suppliers: conc.suppliers.filter((s) => supplierIds.includes(s.supplierId)) }, evaluatedOn: today() };
      });
    },

    // ---- writes: suppliers / offerings / subprocessors (global) ------------------------------------------------
    /** @param {{ supplierId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    tprRegisterSupplier({ supplierId, definition: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: 'supplier',
        onReplay: (id) => { const s = getSupplier(id); return s ? { supplier: supplierRecord(s), aliasAdvisories: [] } : null; },
        body: () => {
          if (n(st().supplierCount.get()) >= L.suppliersMax) return { outcome: 'capacity' };
          const norm = normalizeName(d.name);
          const dup = /** @type {any} */ (st().supplierByName.get(norm));
          if (dup) return { outcome: 'duplicate-supplier', existingId: String(dup.supplier_id), fieldErrors: { name: `A supplier with this normalized name is already recorded (${dup.supplier_id}).` } };
          st().supplierInsert.run(supplierId, norm, d.relationshipStatus, at, at);
          st().supplierRevisionInsert.run(supplierId, 1, 'RECORDED', d.name, norm, d.classification, d.serviceRole, d.description, d.declaredJurisdiction, d.relationshipOwner, d.relationshipStatus, d.criticality,
            d.declaredProviderGroup, JSON.stringify(d.declaredAliases), d.subprocessorDisclosure, d.provenanceType, d.provenanceDescription, null, at);
          return { outcome: 'created', recordId: supplierId, at, supplier: supplierRecord(getSupplier(supplierId)), aliasAdvisories: aliasAdvisories(supplierId, d.name, d.declaredAliases) };
        } });
    },
    /** @param {{ supplierId: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    tprReviseSupplier({ supplierId, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: 'supplier-revision',
        onReplay: (id) => { const s = getSupplier(id); return s ? { supplier: supplierRecord(s) } : null; },
        body: () => {
          const s = getSupplier(supplierId);
          if (!s) return { outcome: 'supplier-not-found' };
          if (String(s.pointer_status) === 'RETIRED') return { outcome: changes.relationshipStatus && changes.relationshipStatus !== 'RETIRED' ? 'invalid-transition' : 'retired-record' };
          if (Number(s.current_revision) !== expectedRevision) return { outcome: 'stale', currentRevision: Number(s.current_revision) };
          if (Number(s.current_revision) >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = supplierCur(s);
          const v = validateSupplierDefinition({ ...cur, ...changes });
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          const d = v.value;
          if (canonicalJson(cur) === canonicalJson(d)) return { outcome: 'no-change' };
          const norm = normalizeName(d.name);
          const dup = /** @type {any} */ (st().supplierByName.get(norm));
          if (dup && String(dup.supplier_id) !== supplierId) return { outcome: 'duplicate-supplier', existingId: String(dup.supplier_id), fieldErrors: { name: `A supplier with this normalized name is already recorded (${dup.supplier_id}).` } };
          const retiring = d.relationshipStatus === 'RETIRED';
          if (Number(st().supplierBump.run(norm, d.relationshipStatus, at, supplierId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          st().supplierRevisionInsert.run(supplierId, expectedRevision + 1, retiring ? 'RETIRED' : 'REVISED', d.name, norm, d.classification, d.serviceRole, d.description, d.declaredJurisdiction, d.relationshipOwner,
            d.relationshipStatus, d.criticality, d.declaredProviderGroup, JSON.stringify(d.declaredAliases), d.subprocessorDisclosure, d.provenanceType, d.provenanceDescription, changeReason, at);
          return { outcome: retiring ? 'record-retired' : 'revised', recordId: supplierId, at, supplier: supplierRecord(getSupplier(supplierId)) };
        } });
    },
    /** @param {{ supplierId: string, offeringId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    tprRegisterOffering({ supplierId, offeringId, definition: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: `offering:${supplierId}`,
        onReplay: (id) => { const o = ownOffering(supplierId, id); return o ? { offering: offeringRecord(o) } : null; },
        body: () => {
          const s = getSupplier(supplierId);
          if (!s) return { outcome: 'supplier-not-found' };
          if (String(s.pointer_status) === 'RETIRED') return { outcome: 'supplier-retired' };
          if (n(st().offeringCountFor.get(supplierId)) >= L.offeringsPerSupplierMax) return { outcome: 'capacity' };
          const norm = normalizeName(d.name);
          const dup = /** @type {any} */ (st().offeringByName.get(supplierId, norm));
          if (dup) return { outcome: 'duplicate-offering', existingId: String(dup.offering_id), fieldErrors: { name: `An offering with this normalized name is already recorded for this supplier (${dup.offering_id}).` } };
          st().offeringInsert.run(offeringId, supplierId, norm, d.offeringStatus, at, at);
          st().offeringRevisionInsert.run(offeringId, 1, supplierId, 'RECORDED', d.name, d.offeringType, d.description, d.declaredVersion, d.deploymentModel, d.dataProcessingRole, d.operationalCriticality, d.offeringStatus,
            d.provenanceType, d.provenanceDescription, null, at);
          return { outcome: 'created', recordId: offeringId, at, offering: offeringRecord(ownOffering(supplierId, offeringId)) };
        } });
    },
    /** @param {{ supplierId: string, offeringId: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    tprReviseOffering({ supplierId, offeringId, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: `offering-revision:${supplierId}`,
        onReplay: (id) => { const o = ownOffering(supplierId, id); return o ? { offering: offeringRecord(o) } : null; },
        body: () => {
          if (!getSupplier(supplierId)) return { outcome: 'supplier-not-found' };
          const o = ownOffering(supplierId, offeringId);
          if (!o) return { outcome: 'offering-not-found' };
          if (String(o.pointer_status) === 'RETIRED') return { outcome: changes.offeringStatus && changes.offeringStatus !== 'RETIRED' ? 'invalid-transition' : 'retired-record' };
          if (Number(o.current_revision) !== expectedRevision) return { outcome: 'stale', currentRevision: Number(o.current_revision) };
          if (Number(o.current_revision) >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = offeringCur(o);
          const v = validateOfferingDefinition({ ...cur, ...changes });
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          const d = v.value;
          if (canonicalJson(cur) === canonicalJson(d)) return { outcome: 'no-change' };
          const norm = normalizeName(d.name);
          const dup = /** @type {any} */ (st().offeringByName.get(supplierId, norm));
          if (dup && String(dup.offering_id) !== offeringId) return { outcome: 'duplicate-offering', existingId: String(dup.offering_id), fieldErrors: { name: 'An offering with this normalized name is already recorded for this supplier.' } };
          const retiring = d.offeringStatus === 'RETIRED';
          if (Number(st().offeringBump.run(norm, d.offeringStatus, at, offeringId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          st().offeringRevisionInsert.run(offeringId, expectedRevision + 1, supplierId, retiring ? 'RETIRED' : 'REVISED', d.name, d.offeringType, d.description, d.declaredVersion, d.deploymentModel, d.dataProcessingRole,
            d.operationalCriticality, d.offeringStatus, d.provenanceType, d.provenanceDescription, changeReason, at);
          return { outcome: retiring ? 'record-retired' : 'revised', recordId: offeringId, at, offering: offeringRecord(ownOffering(supplierId, offeringId)) };
        } });
    },
    /** @param {{ supplierId: string, subprocessorId: string, declaration: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    tprDeclareSubprocessor({ supplierId, subprocessorId, declaration: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: `subprocessor:${supplierId}`,
        onReplay: (id) => { const x = ownSubprocessor(supplierId, id); return x ? { subprocessor: subprocessorRecord(x), unresolved: !x.subprocessor_supplier_id } : null; },
        body: () => {
          const s = getSupplier(supplierId);
          if (!s) return { outcome: 'supplier-not-found' };
          if (String(s.pointer_status) === 'RETIRED') return { outcome: 'supplier-retired' };
          if (n(st().subprocessorCountFor.get(supplierId)) >= L.subprocessorsPerSupplierMax || n(st().subprocessorCount.get()) >= L.subprocessorsTotalMax) return { outcome: 'capacity' };
          if (d.subprocessorSupplierId) {
            if (d.subprocessorSupplierId === supplierId) return { outcome: 'self-reference', fieldErrors: { subprocessorSupplierId: 'A supplier cannot be declared as its own subprocessor.' } };
            if (!getSupplier(d.subprocessorSupplierId)) return { outcome: 'supplier-not-found', fieldErrors: { subprocessorSupplierId: 'No recorded supplier has this identifier.' } };
          }
          if (d.offeringId && !ownOffering(supplierId, d.offeringId)) return { outcome: 'offering-not-found', fieldErrors: { offeringId: 'No offering with this identifier is recorded for the declaring supplier.' } };
          const normDeclared = d.declaredName ? normalizeName(d.declaredName) : null;
          if (st().subprocessorActiveDuplicate.get(supplierId, d.subprocessorSupplierId, normDeclared, d.offeringId)) return { outcome: 'duplicate-subprocessor' };
          if (d.subprocessorSupplierId) {
            const edges = all('subprocessorEdges', L.subprocessorsTotalMax).map((e) => ({ supplierId: String(e.supplier_id), subprocessorSupplierId: nStr(e.subprocessor_supplier_id) }));
            const cycle = findSubprocessorCycle(edges, supplierId, d.subprocessorSupplierId);
            if (cycle) return { outcome: 'cycle', cycle, fieldErrors: { subprocessorSupplierId: `Declaring this subprocessor would create a declared cycle: ${cycle.join(' → ')}.` } };
          }
          st().subprocessorInsert.run(subprocessorId, supplierId, d.subprocessorSupplierId, d.declaredName, normDeclared, d.offeringId, at, at);
          st().subprocessorRevisionInsert.run(subprocessorId, 1, supplierId, 'RECORDED', d.role, d.basis, d.basisDescription, d.provenanceType, 'ACTIVE', null, at);
          return { outcome: 'created', recordId: subprocessorId, at, subprocessor: subprocessorRecord(ownSubprocessor(supplierId, subprocessorId)), unresolved: !d.subprocessorSupplierId };
        } });
    },
    /** @param {{ supplierId: string, subprocessorId: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    tprReviseSubprocessor({ supplierId, subprocessorId, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId: null, submissionKey, fingerprint, kind: `subprocessor-revision:${supplierId}`,
        onReplay: (id) => { const x = ownSubprocessor(supplierId, id); return x ? { subprocessor: subprocessorRecord(x) } : null; },
        body: () => {
          if (!getSupplier(supplierId)) return { outcome: 'supplier-not-found' };
          const x = ownSubprocessor(supplierId, subprocessorId);
          if (!x) return { outcome: 'subprocessor-not-found' };
          if (String(x.pointer_status) === 'RETIRED_RECORDED') return { outcome: changes.declarationStatus === 'ACTIVE' ? 'invalid-transition' : 'retired-record' };
          if (Number(x.current_revision) !== expectedRevision) return { outcome: 'stale', currentRevision: Number(x.current_revision) };
          if (Number(x.current_revision) >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = { role: String(x.role), basis: String(x.basis), basisDescription: String(x.basis_description), provenanceType: String(x.provenance_type), declarationStatus: String(x.pointer_status) };
          const v = validateSubprocessorAttributes({ ...cur, ...changes });
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          if (canonicalJson(cur) === canonicalJson(v.value)) return { outcome: 'no-change' };
          const retiring = v.value.declarationStatus === 'RETIRED_RECORDED';
          if (Number(st().subprocessorBump.run(v.value.declarationStatus, at, subprocessorId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          st().subprocessorRevisionInsert.run(subprocessorId, expectedRevision + 1, supplierId, retiring ? 'RETIRED' : 'REVISED', v.value.role, v.value.basis, v.value.basisDescription, v.value.provenanceType,
            v.value.declarationStatus, changeReason, at);
          return { outcome: retiring ? 'record-retired' : 'revised', recordId: subprocessorId, at, subprocessor: subprocessorRecord(ownSubprocessor(supplierId, subprocessorId)) };
        } });
    },

    // ---- writes: system dependencies and assessments -------------------------------------------------------------
    /** @param {{ systemId: string, dependencyId: string, supplierId: string, offeringId: string, definition: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    tprDeclareDependency({ systemId, dependencyId, supplierId, offeringId, definition: d, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'dependency',
        onReplay: (id) => { const x = ownDependency(systemId, id); return x ? { dependency: dependencyRecord(x) } : null; },
        body: () => {
          if (n(st().dependencyCountFor.get(systemId)) >= L.dependenciesPerSystemMax || n(st().dependencyCount.get()) >= L.dependenciesTotalMax) return { outcome: 'capacity' };
          const s = getSupplier(supplierId);
          if (!s) return { outcome: 'supplier-not-found', fieldErrors: { supplierId: 'No recorded supplier has this identifier.' } };
          if (String(s.pointer_status) === 'RETIRED') return { outcome: 'supplier-retired' };
          const any = /** @type {any} */ (st().offeringById.get(offeringId));
          if (!any) return { outcome: 'offering-not-found', fieldErrors: { offeringId: 'No recorded offering has this identifier.' } };
          if (String(any.supplier_id) !== supplierId) return { outcome: 'offering-supplier-mismatch', fieldErrors: { offeringId: 'The offering is recorded under a different supplier.' } };
          if (String(any.pointer_status) === 'RETIRED') return { outcome: 'offering-retired' };
          if (st().activeDependencyFor.get(systemId, offeringId)) return { outcome: 'duplicate-dependency' };
          const lp = lineageProblem(systemId, d.lineageComponentId); if (lp) return lp;
          const ep = dependencyEvidenceProblem(systemId, d.evidenceId); if (ep) return ep;
          st().dependencyInsert.run(dependencyId, systemId, supplierId, offeringId, at, at);
          st().dependencyRevisionInsert.run(dependencyId, 1, systemId, 'RECORDED', d.purpose, d.dependencyRole, d.materiality, d.requirement, d.dataUseContext, d.alternativeProvider, d.lineageComponentId, d.evidenceId,
            d.provenanceType, d.provenanceDescription, 'ACTIVE', Number(s.current_revision), Number(any.current_revision), null, at);
          return { outcome: 'created', recordId: dependencyId, at, dependency: dependencyRecord(ownDependency(systemId, dependencyId)) };
        } });
    },
    /** @param {{ systemId: string, dependencyId: string, changes: Record<string, any>, expectedRevision: number, changeReason: string, submissionKey: string, fingerprint: string, at: string }} x */
    tprReviseDependency({ systemId, dependencyId, changes, expectedRevision, changeReason, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'dependency-revision',
        onReplay: (id) => { const x = ownDependency(systemId, id); return x ? { dependency: dependencyRecord(x) } : null; },
        body: () => {
          const x = ownDependency(systemId, dependencyId);
          if (!x) return { outcome: 'dependency-not-found' };
          if (String(x.pointer_status) === 'RETIRED_RECORDED') return { outcome: changes.dependencyStatus === 'ACTIVE' ? 'invalid-transition' : 'retired-record' };
          if (Number(x.current_revision) !== expectedRevision) return { outcome: 'stale', currentRevision: Number(x.current_revision) };
          if (Number(x.current_revision) >= L.revisionsMax) return { outcome: 'capacity' };
          const cur = dependencyCur(x);
          const v = validateDependencyDefinition({ ...cur, ...changes });
          if (!v.ok) return { outcome: 'invalid', error: v.error, fieldErrors: v.fieldErrors };
          const d = v.value;
          if (canonicalJson(cur) === canonicalJson(d)) return { outcome: 'no-change' };
          if (d.lineageComponentId !== cur.lineageComponentId) { const lp = lineageProblem(systemId, d.lineageComponentId); if (lp) return lp; }
          if (d.evidenceId !== cur.evidenceId) { const ep = dependencyEvidenceProblem(systemId, d.evidenceId); if (ep) return ep; }
          const retiring = d.dependencyStatus === 'RETIRED_RECORDED';
          if (Number(st().dependencyBump.run(d.dependencyStatus, at, dependencyId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          st().dependencyRevisionInsert.run(dependencyId, expectedRevision + 1, systemId, retiring ? 'RETIRED' : 'REVISED', d.purpose, d.dependencyRole, d.materiality, d.requirement, d.dataUseContext, d.alternativeProvider,
            d.lineageComponentId, d.evidenceId, d.provenanceType, d.provenanceDescription, d.dependencyStatus, Number(x.supplier_current_revision), Number(x.offering_current_revision), changeReason, at);
          return { outcome: retiring ? 'record-retired' : 'revised', recordId: dependencyId, at, dependency: dependencyRecord(ownDependency(systemId, dependencyId)) };
        } });
    },
    /** @param {{ systemId: string, assessmentId: string, dependencyId: string, content: Record<string, any>, submissionKey: string, fingerprint: string, at: string }} x */
    tprRecordAssessment({ systemId, assessmentId, dependencyId, content, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'assessment',
        onReplay: (id) => { const r = assessmentRecord(systemId, id); return r ? { assessment: r } : null; },
        body: () => {
          const dep = ownDependency(systemId, dependencyId);
          if (!dep) return { outcome: 'dependency-not-found', fieldErrors: { dependencyId: 'No supplier dependency with this identifier exists for this AI system.' } };
          const existing = /** @type {any} */ (st().assessmentByDependency.get(dependencyId));
          if (existing) return { outcome: 'assessment-exists', existingId: String(existing.assessment_id) };
          if (!questionnaireFor(QUESTIONNAIRE_VERSION)) throw new StoreError('UNAVAILABLE');
          st().assessmentInsert.run(assessmentId, systemId, dependencyId, at, at);
          const problem = insertAssessmentRevision(assessmentId, 1, systemId, dep, content, false, null, at);
          if (problem) return problem;
          return { outcome: 'created', recordId: assessmentId, at, assessment: assessmentRecord(systemId, assessmentId) };
        } });
    },
    /** @param {{ systemId: string, assessmentId: string, content: Record<string, any>, expectedRevision: number, revisionReason: string, materialChange: boolean, submissionKey: string, fingerprint: string, at: string }} x */
    tprReviseAssessment({ systemId, assessmentId, content, expectedRevision, revisionReason, materialChange, submissionKey, fingerprint, at }) {
      return mutate({ systemId, submissionKey, fingerprint, kind: 'assessment-revision',
        onReplay: (id) => { const r = assessmentRecord(systemId, id); return r ? { assessment: r } : null; },
        body: () => {
          const a = ownAssessment(systemId, assessmentId);
          if (!a) return { outcome: 'assessment-not-found' };
          if (Number(a.current_revision) !== expectedRevision) return { outcome: 'stale', currentRevision: Number(a.current_revision) };
          if (Number(a.current_revision) >= L.assessmentRevisionsMax) return { outcome: 'capacity' };
          const dep = ownDependency(systemId, String(a.dependency_id));
          const latest = /** @type {any} */ (st().assessmentRevisionAt.get(assessmentId, expectedRevision));
          if (!dep || !latest) throw new StoreError('UNAVAILABLE');
          const raw = canonicalJson(content);
          const samePins = Number(latest.dependency_revision) === Number(dep.current_revision) && Number(latest.supplier_revision) === Number(dep.supplier_current_revision)
            && Number(latest.offering_revision) === Number(dep.offering_current_revision) && String(latest.questionnaire_version) === QUESTIONNAIRE_VERSION;
          if (samePins && sha256(raw) === String(latest.content_sha256)) return { outcome: 'no-change' };
          if (Number(st().assessmentBump.run(at, assessmentId, expectedRevision).changes) !== 1) throw new StoreError('WRITE_FAILED');
          const problem = insertAssessmentRevision(assessmentId, expectedRevision + 1, systemId, dep, content, materialChange, revisionReason, at);
          if (problem) return problem;
          return { outcome: 'revised', recordId: assessmentId, at, assessment: assessmentRecord(systemId, assessmentId) };
        } });
    },

    /**
     * QUICKWIN-16 integration — called INSIDE the monitoring evaluation transaction. Returns, for one AI system, the
     * recorded conditions of GMR-TPR-001..005 (see the rule definitions). Fails closed: any unreadable / truncated
     * source, an assessment whose digest or pinned questionnaire cannot be verified, or a missing pinned dependency
     * revision throws (→ SOURCE_UNAVAILABLE, alerts kept). Once an alert is ACTIVE, retiring a dependency or changing
     * its materiality keeps the condition reported (suspended); only an observed absence of the condition clears it.
     * @param {string} systemId
     */
    thirdPartyStateForMonitoring(systemId) {
      const deps = all('dependenciesFor', L.dependenciesPerSystemMax, systemId);
      if (deps.length === 0) return { results: [] };
      const active = (/** @type {string} */ rule, /** @type {string} */ key) => !!st().alertActive.get(correlationKey(systemId, rule, key));
      const t = today();
      /** @type {Array<Record<string, any>>} */
      const results = [];
      for (const dep of deps) {
        const rec = dependencyRecord(dep);
        const isActive = rec.dependencyStatus === 'ACTIVE';
        const mandatory = isActive && rec.requirement === 'MANDATORY';
        const material = isActive && (rec.requirement === 'MANDATORY' || rec.materiality === 'HIGH' || rec.materiality === 'CRITICAL');
        const why = !isActive ? 'dependency retired (recorded)' : rec.requirement !== 'MANDATORY' ? 'dependency now optional' : null;
        const base = { supplierId: rec.supplierId, supplierName: rec.supplierName, offeringId: rec.offeringId, offeringName: rec.offeringName, dependencyId: rec.dependencyId, requirement: rec.requirement,
          materiality: rec.materiality, status: rec.dependencyStatus };
        const a = /** @type {any} */ (st().assessmentByDependency.get(rec.dependencyId));
        if (!a) {
          if (mandatory || active('GMR-TPR-001', rec.dependencyId)) results.push({ kind: 'DEPENDENCY', ...base, revision: rec.currentRevision, tpr001: true, suspended: !mandatory, suspendedReason: mandatory ? null : why });
          continue;
        }
        const assessmentId = String(a.assessment_id);
        const v = /** @type {any} */ (st().assessmentRevisionAt.get(assessmentId, Number(a.current_revision)));
        if (!v) throw new StoreError('UNAVAILABLE');
        const view = /** @type {any} */ (assessmentView(v));
        if (!view.derivable) throw new StoreError('UNAVAILABLE');
        // GMR-TPR-002
        // Linked-evidence states first (the most specific information), then per-question adequacy problems.
        const problems = [
          ...view.evidenceLinks.filter((/** @type {any} */ l) => l.liveState !== 'AVAILABLE').map((/** @type {any} */ l) => ({ evidenceId: l.evidenceId, state: l.liveState })),
          ...view.answerStates.filter((/** @type {any} */ s) => s.evidenceAdequacy === 'EVIDENCE_NOT_LINKED' || s.evidenceAdequacy === 'EVIDENCE_UNAVAILABLE').map((/** @type {any} */ s) => ({ questionId: s.questionId, problem: s.evidenceAdequacy })),
        ];
        const tpr002 = problems.length > 0 && (isActive || active('GMR-TPR-002', assessmentId));
        // GMR-TPR-003 — a revision without a date never clears an active alert.
        const next = view.nextReassessmentDate;
        const due = next !== null && next < t;
        const k3 = `${assessmentId}:reassessment`;
        const tpr003 = (due && (isActive || active('GMR-TPR-003', k3))) || (next === null && active('GMR-TPR-003', k3));
        if (tpr002 || tpr003) results.push({ kind: 'ASSESSMENT', ...base, assessmentId, revision: view.revision, questionnaireVersion: view.pinned.questionnaireVersion, tpr002, tpr003, evidenceProblems: problems,
          nextReassessmentDate: next, today: t, suspended: !isActive, suspendedReason: isActive ? null : why });
        // GMR-TPR-004 — per catalog control of the pinned catalog.
        for (const c of view.controlStates) {
          const gap = c.status === 'NOT_DOCUMENTED' || c.status === 'EXCEPTION_RECORDED';
          const resolved = c.status === 'DOCUMENTED_DECLARATION' || c.status === 'NOT_APPLICABLE_DECLARED';
          const was = active('GMR-TPR-004', `${assessmentId}:${c.controlId}`);
          const keep = (gap && (material || was)) || (!gap && !resolved && was);
          if (!keep) continue;
          const reason = !material ? (why ?? 'dependency no longer declared material') : !gap ? `control now ${c.status}` : null;
          results.push({ kind: 'CONTROL', ...base, assessmentId, revision: view.revision, controlId: c.controlId, controlTitle: c.title, status: c.status, tpr004: true, suspended: reason !== null, suspendedReason: reason });
        }
      }
      // GMR-TPR-005 — complete read of every recorded dependency (bounded; truncation ⇒ unavailable).
      const g = globalData();
      const conc = concentrationOf(g);
      const mine = new Set(deps.filter((d) => String(d.pointer_status) === 'ACTIVE' && String(d.requirement) === 'MANDATORY').map((d) => String(d.supplier_id)));
      const sysStage = g.systems.find((s) => s.systemId === systemId)?.lifecycleStage;
      for (const row of conc.suppliers) {
        if (!row.thresholdReached || !mine.has(row.supplierId) || sysStage === 'RETIRED') continue;
        const systemIds = [...new Set(g.dependencies.filter((d) => d.supplierId === row.supplierId && d.status === 'ACTIVE' && d.requirement === 'MANDATORY'
          && g.systems.find((s) => s.systemId === d.systemId)?.lifecycleStage !== 'RETIRED').map((d) => d.systemId))].sort();
        results.push({ kind: 'CONCENTRATION', supplierId: row.supplierId, supplierName: row.name, offeringId: null, offeringName: 'all offerings', dependencyId: null, count: row.systemsWithMandatoryDependency,
          threshold: conc.threshold, systemIds, calculationVersion: conc.calculationVersion, tpr005: true, suspended: false, suspendedReason: null });
      }
      return { results };
    },
  };
  return ops;
}
