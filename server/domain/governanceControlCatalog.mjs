/**
 * QUICKWIN-13 — PRASASTEK AI governance control catalog (server-owned, illustrative).
 *
 * A compact, curated set of INTERNAL DEMONSTRATION controls with stable, deterministic identifiers.
 * They are written in PRASASTEK AI's own words and are NOT certified requirements of ISO/IEC 42001,
 * the NIST AI RMF, the EU AI Act or any other framework; no external citation or crosswalk is
 * claimed, and implementing a control does not guarantee compliance with anything. Formal framework
 * mappings are deliberately left to a later quickwin (`externalReferences` is always empty here).
 *
 * Pure data: no I/O, no SDK imports. Identifiers must never be renumbered or reused; a changed
 * control gets a new identifier and the catalog version is incremented.
 */

export const CATALOG_VERSION = 'prasastek-demo-controls-2026.1';
export const CONTROL_BASIS = 'ILLUSTRATIVE_INTERNAL_DEMO';
export const CONTROL_ID_PATTERN = /^GC-[A-Z]{3}-[0-9]{2}$/;

export const CONTROL_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'GOVERNANCE_ACCOUNTABILITY', label: 'AI governance & accountability' }),
  Object.freeze({ id: 'RISK_ASSESSMENT', label: 'AI risk assessment' }),
  Object.freeze({ id: 'DATA_GOVERNANCE_PRIVACY', label: 'Data governance & privacy' }),
  Object.freeze({ id: 'AI_SECURITY', label: 'AI security' }),
  Object.freeze({ id: 'HUMAN_OVERSIGHT', label: 'Human oversight' }),
  Object.freeze({ id: 'EVALUATION_MONITORING', label: 'Model evaluation & monitoring' }),
  Object.freeze({ id: 'THIRD_PARTY_AI', label: 'Third-party AI oversight' }),
]);

/** @param {string} controlId @param {string} category @param {string} title @param {string} objective @param {string} description */
const control = (controlId, category, title, objective, description) => Object.freeze({
  controlId, title, objective, description, category, catalogVersion: CATALOG_VERSION, basis: CONTROL_BASIS, externalReferences: Object.freeze([]),
});

export const GOVERNANCE_CONTROLS = Object.freeze([
  control('GC-GOV-01', 'GOVERNANCE_ACCOUNTABILITY', 'Accountable owner assigned',
    'Every AI system has a named accountable owner or team.',
    'A business owner or responsible team is recorded for the AI system and kept current when responsibility changes.'),
  control('GC-GOV-02', 'GOVERNANCE_ACCOUNTABILITY', 'AI system inventory record maintained',
    'The AI system is recorded in the organisation\'s AI inventory.',
    'Purpose, type, business domain and lifecycle stage are recorded and updated as the system changes.'),
  control('GC-RSK-01', 'RISK_ASSESSMENT', 'Risk assessment recorded before deployment',
    'A documented risk assessment exists before the system is used in production.',
    'The intended use, legal applicability and critical-control position are assessed and the result is recorded.'),
  control('GC-RSK-02', 'RISK_ASSESSMENT', 'Reassessment after material change',
    'Material changes to the system trigger a new risk assessment.',
    'Changes to model, data, purpose or deployment context are reviewed and, where material, reassessed.'),
  control('GC-DAT-01', 'DATA_GOVERNANCE_PRIVACY', 'Data sources documented',
    'Training, grounding and input data sources are known and documented.',
    'The origin, permitted use and owner of each significant data source used by the system are recorded.'),
  control('GC-DAT-02', 'DATA_GOVERNANCE_PRIVACY', 'Personal data minimised',
    'Personal data is used only where necessary for the stated purpose.',
    'The need for personal data is justified, and unnecessary personal data is excluded or removed.'),
  control('GC-SEC-01', 'AI_SECURITY', 'Access to models and prompts restricted',
    'Only authorised people and services can change or invoke the system.',
    'Access to model configuration, prompts, keys and administrative functions is limited and reviewed.'),
  control('GC-SEC-02', 'AI_SECURITY', 'Adversarial and misuse testing performed',
    'Known misuse and adversarial inputs are tested before release.',
    'Testing covers relevant threats such as prompt injection, data leakage and unsafe tool use.'),
  control('GC-HUM-01', 'HUMAN_OVERSIGHT', 'Human review of consequential outputs',
    'People review outputs that can materially affect individuals or the business.',
    'The points where a person must review, approve or can reject an AI output are defined and followed.'),
  control('GC-HUM-02', 'HUMAN_OVERSIGHT', 'Override and escalation path defined',
    'Users can stop, override or escalate the system\'s behaviour.',
    'A documented route exists to halt the system or escalate concerns, with named responders.'),
  control('GC-EVL-01', 'EVALUATION_MONITORING', 'Pre-release performance evaluation',
    'Performance is evaluated against defined acceptance criteria before release.',
    'Evaluation results, test data and acceptance thresholds are recorded for the released version.'),
  control('GC-EVL-02', 'EVALUATION_MONITORING', 'Production monitoring plan defined',
    'The system\'s behaviour in use is monitored against expectations.',
    'Monitoring measures, thresholds and responsibilities for responding to degradation are defined.'),
  control('GC-TPA-01', 'THIRD_PARTY_AI', 'Third-party AI supplier due diligence',
    'Externally sourced models and AI services are reviewed before use.',
    'The supplier, terms of use, data handling and known limitations of third-party AI components are reviewed.'),
  control('GC-TPA-02', 'THIRD_PARTY_AI', 'Third-party model change notification',
    'Changes to externally provided models are identified and reviewed.',
    'A process exists to learn about supplier model or service changes and to assess their impact.'),
]);

const BY_ID = new Map(GOVERNANCE_CONTROLS.map((c) => [c.controlId, c]));

/** @param {unknown} controlId */
export const findControl = (controlId) => (typeof controlId === 'string' ? BY_ID.get(controlId) ?? null : null);

export const CATALOG_PROVENANCE = Object.freeze({
  label: 'PRASASTEK AI Governance Control Catalog',
  source: 'server-owned-catalog',
  version: CATALOG_VERSION,
  basis: CONTROL_BASIS,
  limitations: 'Illustrative internal demonstration controls written for PRASASTEK AI. They are not certified requirements of ISO/IEC 42001, the NIST AI RMF, the EU AI Act or any other framework, no external citation is claimed, and implementing a control does not guarantee compliance.',
});
