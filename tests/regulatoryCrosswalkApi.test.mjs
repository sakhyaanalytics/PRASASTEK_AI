import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { REG, call, must, seedLineageSystem } from './helpers/aiLineageFixtures.mjs';
import { RCW_MAX_REQUEST_BYTES } from '../server/contracts/regulatoryCrosswalkContract.mjs';

// QUICKWIN-23 — regulatory crosswalks over HTTP against the real server process (own port range 33000–33499): seeded
// reference catalog (classification, provenance, source limitations, historical proposal), user-registered documents,
// editions and requirements, NOT_ASSESSED default, recorded applicability, many-to-many QW13 control crosswalks with QW14
// evidence and QW15/QW17 record links, coverage with explicit denominators, edition comparison, JSON / CSV exports with
// safe headers, the GMR-REG alert lifecycle, boundary refusals (forged compliance / verification / actor fields,
// credentials, URLs and fetch fields, media type, size, origin, loopback), non-leaking errors, preservation of every
// QW13–QW21 record and a hard process kill + restart on the same temp databases. Expected values are written out
// independently of the implementation.

const children = new Set();
/** @param {Record<string, string>} env */
async function start(env) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 33000 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, ['--experimental-sqlite', 'server/index.mjs'], { env: { ...process.env, GOVERNANCE_MONITORING_INTERVAL_SECONDS: '0', ...env, PORT: String(port) } });
    children.add(child);
    child.on('exit', () => children.delete(child));
    const base = `http://127.0.0.1:${port}/api`;
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
      try { const h = await fetch(base + '/health', { signal: AbortSignal.timeout(1000) }); if (h.ok && (await h.json())?.status) return { base, child }; } catch { /* starting */ }
      await new Promise((r) => setTimeout(r, 60));
    }
    await stop(child);
  }
  throw new Error('API startup timed out');
}
/** @param {import('node:child_process').ChildProcess} child @param {NodeJS.Signals} [signal] */
async function stop(child, signal) { if (child.exitCode !== null || child.signalCode !== null) return; const exited = once(child, 'exit'); child.kill(signal); await exited; }
test.after(async () => { for (const c of [...children]) await stop(c); });
const sha = (/** @type {string} */ t) => createHash('sha256').update(t, 'utf8').digest('hex');
const SAFE = /stack|sqlite|SQLITE|Error:|at \w+ \(|[A-Z]:[\\/]|\/tmp\/|AppData/;
/** @param {{ status: number, body: any, text: string }} r @param {number} status @param {string} [code] */
const bad = (r, status, code) => { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body?.code, `REGULATORY_CROSSWALK_${code}`, r.text); assert.doesNotMatch(r.text, SAFE); };
const CAT = `${REG}/regulatory-catalog`;
const rcw = (/** @type {string} */ id, rest = '') => `${REG}/${id}/regulatory-crosswalks${rest}`;
const key = () => randomUUID();

// Seeded identifiers (fixed by the catalog; written out here independently).
const NIST_DOC = 'RCD-5EED000000000001', NIST_ED = 'RCE-5EED000000000011', EU_DOC = 'RCD-5EED000000000005', AIDA_DOC = 'RCD-5EED000000000007';
const GOV11 = 'RCR-5EED000000000101', GOV15 = 'RCR-5EED000000000102', MEAS211 = 'RCR-5EED000000000108', EU_ART9 = 'RCR-5EED000000000501';

const applicable = (/** @type {string} */ requirementId, over = {}) => ({ requirementId, disposition: 'APPLICABLE_RECORDED', jurisdictionContext: 'Voluntary adoption by the synthetic organization',
  operatorRole: 'ORGANIZATION_ADOPTING_VOLUNTARY_FRAMEWORK', rationale: 'The synthetic governance team records adoption of this outcome for the assistant.', declaredReviewer: 'Synthetic Governance Lead', submissionKey: key(), ...over });
const crosswalk = (/** @type {string} */ requirementId, /** @type {string} */ controlId, over = {}) => ({ requirementId, controlId, relationship: 'SUPPORTING_CONTROL',
  rationale: 'The control documents the practice described by the requirement summary.', reviewDisposition: 'REVIEW_RECORDED', declaredReviewer: 'Synthetic Reviewer', submissionKey: key(), ...over });
const docBody = (over = {}) => ({ title: 'Synthetic Internal AI Policy', publisher: 'Synthetic Policy Office', citation: 'SYN-POL-1', classification: 'GUIDANCE_OR_RECOMMENDED_PRACTICE',
  jurisdiction: 'Synthetic organization only', sourceAddress: 'https://policy.example.org/syn-pol-1', contentLimitation: 'Synthetic test document; internal summaries only.',
  provenanceNote: 'Created by the synthetic test team for automated tests.', firstEdition: { editionLabel: '2026.1', effectiveDateNote: 'Synthetic: no legal effective date.', changeProvenance: 'Initial synthetic edition for tests.' },
  submissionKey: key(), ...over });
const reqBody = (over = {}) => ({ requirementKey: 'POL-1', sectionReference: 'Section 1', summary: 'Synthetic: record an owner for each AI system.', category: 'GOVERNANCE_ACCOUNTABILITY', nature: 'GUIDANCE_STATEMENT',
  verificationNote: 'Synthetic summary written for tests.', submissionKey: key(), ...over });

/** @param {string} base @param {string} q */
const alerts = async (base, q) => must(await call(base, '/governance/alerts?' + q), 200).alerts;
const regActive = async (/** @type {string} */ base, /** @type {string} */ systemId) => (await alerts(base, `systemId=${systemId}`)).filter((/** @type {any} */ a) => a.category === 'REGULATORY_TRACEABILITY' && a.conditionState === 'ACTIVE');

/** Every QW13–QW21 record of the seeded system as served by its own API (non-regulatory alert identity / state only). @param {string} base @param {Record<string, any>} s */
async function governanceState(base, s) {
  const S = (/** @type {string} */ p) => `${REG}/${s.sys.id}${p}`;
  const get = async (/** @type {string} */ p) => must(await call(base, S(p)), 200);
  const strip = (/** @type {any} */ o) => { const { monitoring: _m, ...rest } = o ?? {}; return rest; };
  const other = (await alerts(base, `systemId=${s.sys.id}`)).filter((/** @type {any} */ a) => a.category !== 'REGULATORY_TRACEABILITY')
    .map((/** @type {any} */ a) => ({ alertId: a.alertId, ruleId: a.ruleId, conditionState: a.conditionState, acknowledgment: a.acknowledgment, severity: a.severity })).sort((a, b) => (a.alertId < b.alertId ? -1 : 1));
  return {
    system: await get('/history'),
    risk: await get('/risk-assessments'),
    mappings: await get('/control-mappings'),
    evidence: await get(`/evidence/${s.evidence.evidenceId}`),
    evidenceBytes: sha((await call(base, S(`/evidence/${s.evidence.evidenceId}/download`))).text),
    review: await get(`/governance-reviews/${s.review.reviewId}`),
    drift: (await get(`/drift-monitoring/evaluations/${s.driftWindow.evaluation.evaluationId}`)).evaluation,
    perf: (await get(`/performance-monitoring/evaluations/${s.perfWindow.evaluation.evaluationId}`)).evaluation,
    llm: (await get(`/llm-rag-governance/evaluations/${s.llmEval.evaluation.evaluationId}`)).evaluation,
    agentEval: strip((await get(`/agent-runtime/evaluations/${s.agentEval.evaluationId}`)).evaluation),
    lineageComponents: (await get('/ai-lineage/components?limit=500')).components,
    lineageRelationships: (await get('/ai-lineage/relationships')).relationships,
    thirdParty: await get('/third-party-risk'),
    alerts: other,
  };
}

test('regulatory crosswalks end to end: catalog, applicability, crosswalks, traceability, coverage, comparison, exports, alerts, boundaries, preservation and hard restart', async (t) => {
  const env = tempRegistryEnv();
  let { base, child } = await start(env);
  const s = await seedLineageSystem(base, 'RCW Support Assistant');
  const other = must(await call(base, REG, { name: 'RCW Other System', purpose: 'Second synthetic system for isolation tests', owner: 'AI Platform Team', systemType: 'ML', domain: 'Retail', lifecycleStage: 'DEVELOPMENT' })).record;
  const id = s.sys.id;
  const before = await governanceState(base, s);

  // ---- [1, 5, 6, 9, 10] seeded catalog: classification, provenance, limitations, historical proposal -----------------------
  const cat = must(await call(base, CAT), 200);
  assert.equal(cat.documents.length, 7, 'seven seeded reference documents');
  const byId = new Map(cat.documents.map((/** @type {any} */ d) => [d.documentId, d]));
  assert.equal(byId.get(NIST_DOC).classification, 'VOLUNTARY_RISK_FRAMEWORK');
  assert.doesNotMatch(JSON.stringify(byId.get(NIST_DOC)), /"BINDING_LEGISLATION"/, 'a voluntary framework is never represented as legislation');
  assert.equal(byId.get(EU_DOC).classification, 'BINDING_LEGISLATION');
  assert.equal(byId.get(AIDA_DOC).classification, 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED');
  assert.equal(cat.boundary.legalDetermination, 'NOT_SUPPORTED'); assert.equal(cat.boundary.complianceCertification, 'NOT_SUPPORTED'); assert.equal(cat.boundary.remoteFetching, 'NONE');
  const eu = must(await call(base, `${CAT}/documents/${EU_DOC}`), 200);
  assert.ok(eu.editions.every((/** @type {any} */ e) => e.verificationState !== 'PUBLIC_SOURCE_CHECKED' || e.publicationDate), 'no fabricated publication dates');
  assert.ok(eu.editions[0].requirements.every((/** @type {any} */ q) => q.referenceState === 'SOURCE_UNVERIFIED'), 'EU article references are marked unverified (no consolidated text read)');
  const aida = must(await call(base, `${CAT}/documents/${AIDA_DOC}`), 200);
  assert.equal(aida.editions[0].requirements.length, 0, 'the historical proposal carries no requirements');

  // ---- [1, 2, 4, 5, 8] user-registered document / edition / requirement --------------------------------------------------------
  const doc = must(await call(base, `${CAT}/documents`, docBody())).document;
  assert.match(doc.documentId, /^RCD-[0-9A-F]{16}$/); assert.equal(doc.provenanceType, 'USER_DECLARED');
  bad(await call(base, `${CAT}/documents`, docBody({ title: 'synthetic internal ai policy' })), 409, 'DUPLICATE_DOCUMENT');
  bad(await call(base, `${CAT}/documents`, docBody({ classification: 'BINDING_LEGISLATION_AND_MORE' })), 400, 'INVALID_INPUT');
  bad(await call(base, `${CAT}/documents`, docBody({ title: 'Synthetic local source', sourceAddress: 'http://policy.example.org/x' })), 400);
  bad(await call(base, `${CAT}/documents`, docBody({ title: 'Synthetic IP source', sourceAddress: 'https://10.0.0.5/policy' })), 400);
  bad(await call(base, `${CAT}/documents`, docBody({ title: 'Synthetic localhost', sourceAddress: 'https://localhost/policy' })), 400);
  const edId = must(await call(base, `${CAT}/documents/${doc.documentId}`), 200).editions[0].editionId;
  const req = must(await call(base, `${CAT}/editions/${edId}/requirements`, reqBody())).requirement;
  assert.equal(req.currentRevision, 1); assert.equal(req.referenceState, 'SOURCE_UNVERIFIED');
  bad(await call(base, `${CAT}/editions/RCE-0000000000000000/requirements`, reqBody({ requirementKey: 'POL-9' })), 404, 'EDITION_NOT_FOUND');
  const rev = must(await call(base, `${CAT}/requirements/${req.requirementId}`, { changes: { summary: 'Synthetic: record an owner and a deputy.' }, expectedRevision: 1, changeReason: 'Synthetic change', submissionKey: key() }, { method: 'PATCH' }), 200).requirement;
  assert.equal(rev.currentRevision, 2);
  bad(await call(base, `${CAT}/requirements/${req.requirementId}`, { changes: { summary: 'Stale attempt.' }, expectedRevision: 1, changeReason: 'Synthetic change', submissionKey: key() }, { method: 'PATCH' }), 409, 'STALE_REVISION');
  assert.deepEqual(must(await call(base, `${CAT}/requirements/${req.requirementId}`), 200).revisions.map((/** @type {any} */ r) => r.revision), [2, 1], '[14, 17] immutable revision history');

  // ---- [18, 25, 26] NOT_ASSESSED default; no automatic classification ---------------------------------------------------------
  let o = must(await call(base, rcw(id, `?editionId=${NIST_ED}`)), 200);
  assert.ok(o.requirements.length >= 9 && o.requirements.every((/** @type {any} */ r) => r.disposition === 'NOT_ASSESSED'));
  assert.equal(o.coverage.state, 'NOT_DETERMINED', '[45] no requirement recorded as applicable ⇒ not determined');
  assert.equal(o.system.legalClassification, 'NOT_DETERMINED');
  assert.doesNotMatch(JSON.stringify(o), /"(highRisk|compliant|complianceScore|percentage)"/);

  // ---- [19, 20, 21, 22, 23, 27] applicability ---------------------------------------------------------------------------------
  const a1 = must(await call(base, rcw(id, '/applicability'), applicable(GOV11))).applicability;
  assert.match(a1.assessmentId, /^RCA-[0-9A-F]{16}$/);
  bad(await call(base, rcw(id, '/applicability'), applicable(GOV11)), 409, 'APPLICABILITY_EXISTS');
  bad(await call(base, rcw(id, '/applicability'), applicable(GOV15, { rationale: 'too short' })), 400);
  must(await call(base, rcw(id, '/applicability'), applicable(GOV15, { disposition: 'NOT_APPLICABLE_RECORDED', rationale: 'The synthetic assistant has no decision-making role covered by this outcome.' })));
  must(await call(base, rcw(id, '/applicability'), applicable(MEAS211)));
  const legal = must(await call(base, rcw(id, '/applicability'), { requirementId: EU_ART9, disposition: 'REQUIRES_LEGAL_REVIEW', jurisdictionContext: 'Synthetic EU deployment question', operatorRole: 'DEPLOYER_DECLARED', submissionKey: key() })).applicability;
  assert.equal(legal.disposition, 'REQUIRES_LEGAL_REVIEW');
  bad(await call(base, rcw(id, '/applicability'), applicable(EU_ART9, { submissionKey: key() })), 409);
  bad(await call(base, rcw(other.id, `/applicability/${a1.assessmentId}`)), 404, 'APPLICABILITY_NOT_FOUND');

  // ---- [28–36, 40] crosswalks with evidence and record links ------------------------------------------------------------------
  const x1 = must(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV11, 'GC-GOV-01', { evidenceLinks: [{ evidenceId: s.evidence.evidenceId, linkReason: 'Runbook documents the recorded process.' }],
    recordLinks: [{ recordType: 'GOVERNANCE_REVIEW', recordId: s.review.reviewId, linkReason: 'Initial review records ownership.' }, { recordType: 'DRIFT_EVALUATION', recordId: s.driftWindow.evaluation.evaluationId, linkReason: 'Drift evaluation recorded for monitoring.' }] }))).crosswalk;
  assert.match(x1.crosswalkId, /^RCX-[0-9A-F]{16}$/);
  must(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV11, 'GC-HUM-01', { relationship: 'PARTIAL_SUPPORT' })));
  must(await call(base, rcw(id, '/crosswalks'), crosswalk(MEAS211, 'GC-GOV-01', { relationship: 'PARTIAL_SUPPORT' })));
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV11, 'GC-GOV-01')), 409, 'DUPLICATE_CROSSWALK');
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV11, 'GC-XYZ-99')), 409, 'CONTROL_NOT_FOUND');
  const foreignEv = must(await call(base, `${REG}/${other.id}/evidence`, { title: 'Other system note', category: 'MONITORING_REPORT', fileName: 'other.txt', declaredMediaType: 'text/plain', contentBase64: Buffer.from('Synthetic other\n').toString('base64'), submissionKey: key() })).record;
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-GOV-01', { evidenceLinks: [{ evidenceId: foreignEv.evidenceId, linkReason: 'Evidence of another AI system.' }] })), 409, 'EVIDENCE_NOT_FOUND');
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-GOV-01', { recordLinks: [{ recordType: 'GOVERNANCE_REVIEW', recordId: 'GRV-0000000000000000', linkReason: 'Missing review.' }] })), 409, 'RECORD_NOT_FOUND');
  const xd = must(await call(base, rcw(id, `/crosswalks/${x1.crosswalkId}`)), 200);
  assert.equal(xd.crosswalk.evidenceAdequacy, 'NOT_EVALUATED', '[40] adequacy is never assumed'); assert.equal(xd.crosswalk.complianceDetermination, 'NOT_PERFORMED');
  assert.equal(xd.crosswalk.traceabilityState, 'REVIEWED_WITH_EVIDENCE_REFERENCES');
  assert.doesNotMatch(JSON.stringify(xd), /"compliant"|COMPLIANT|"certified"/, '[35] no compliance conclusion');

  // ---- [44, 47, 48, 51] coverage with explicit denominators ------------------------------------------------------------------
  o = must(await call(base, rcw(id, `?editionId=${NIST_ED}`)), 200);
  assert.equal(o.coverage.state, 'DETERMINED');
  assert.equal(o.coverage.crosswalkCoverage.denominator, 2, 'GOVERN 1.1 and MEASURE 2.11 recorded as applicable');
  assert.equal(o.coverage.crosswalkCoverage.numerator, 2);
  assert.equal(o.coverage.counts.notApplicableRecorded, 1);
  assert.equal(o.coverage.counts.mapped, 1); assert.equal(o.coverage.counts.partiallyMapped, 1);
  assert.equal(o.coverage.percentage, undefined, 'no percentage or score');
  const o2 = must(await call(base, rcw(id, `?editionId=${NIST_ED}`)), 200);
  assert.deepEqual(o2.coverage, o.coverage, 'deterministic');
  assert.equal(must(await call(base, rcw(other.id, `?editionId=${NIST_ED}`)), 200).coverage.state, 'NOT_DETERMINED', '[69] cross-system isolation');

  // ---- [52, 55] GMR-REG alerts: REG-004 for the legal review; acknowledgment is not remediation -------------------------------
  const act = await regActive(base, id);
  assert.ok(act.some((/** @type {any} */ a) => a.ruleId === 'GMR-REG-004'), JSON.stringify(act.map((/** @type {any} */ a) => a.ruleId)));
  const rl = act.find((/** @type {any} */ a) => a.ruleId === 'GMR-REG-004');
  const ack = await call(base, `/governance/alerts/${rl.alertId}/acknowledgments`, { note: 'Seen by the synthetic team; legal review not yet done.', expectedRevision: rl.revision, submissionKey: key() });
  assert.ok(ack.status === 200 || ack.status === 201, ack.text); assert.equal(ack.body.alert.status, 'ACKNOWLEDGED'); assert.equal(ack.body.alert.conditionState, 'ACTIVE');
  assert.ok((await regActive(base, id)).some((/** @type {any} */ a) => a.alertId === rl.alertId), 'acknowledgment never clears the condition');

  // ---- [17, 50] comparison of editions (literal, no migration) ----------------------------------------------------------------
  const ed2 = must(await call(base, `${CAT}/documents/${doc.documentId}/editions`, { editionLabel: '2026.2', supersedesEditionId: edId, effectiveDateNote: 'Synthetic: no legal effective date.', changeProvenance: 'Synthetic second edition.', submissionKey: key() })).edition;
  must(await call(base, `${CAT}/editions/${ed2.editionId}/requirements`, reqBody({ summary: 'Synthetic: record an owner and a deputy.' })));
  const cmp = must(await call(base, `${CAT}/compare?from=${edId}&to=${ed2.editionId}`), 200);
  assert.deepEqual(cmp.comparison.rows.map((/** @type {any} */ r) => [r.requirementKey, r.result, r.migration]), [['POL-1', 'RECORDED_FIELDS_IDENTICAL', 'NOT_PERFORMED']]);
  bad(await call(base, `${CAT}/compare?from=${edId}&to=${NIST_ED}`), 400);

  // ---- [65] exports: JSON / CSV with safe headers, digest, limitations and no certificate ------------------------------------
  const formula = must(await call(base, `${CAT}/documents`, docBody({ title: '=SUM(A1:A2) synthetic formula title', citation: '+SYN-2', sourceAddress: 'https://policy.example.org/f', submissionKey: key() })));
  assert.ok(formula.document);
  must(await call(base, rcw(id, '/crosswalks'), crosswalk(MEAS211, 'GC-EVL-01', { rationale: '=SUM(A1:A2) synthetic rationale that looks like a spreadsheet formula.' })));
  const ej = await call(base, rcw(id, '/export?format=json'));
  assert.equal(ej.status, 200); assert.match(String(ej.headers.get('content-type')), /application\/json/);
  assert.equal(ej.headers.get('x-regulatory-crosswalk-export-sha256'), sha(ej.text));
  assert.equal(ej.headers.get('x-content-type-options'), 'nosniff'); assert.match(String(ej.headers.get('content-security-policy')), /sandbox/);
  assert.equal(ej.body.exportSchemaVersion, 'prasastek.regulatory-crosswalk-export/1');
  assert.ok(Array.isArray(ej.body.limitations) && ej.body.limitations.length >= 5);
  assert.doesNotMatch(ej.text, /[A-Z]:[\\/]|AppData|\/tmp\/|registry\.sqlite/, 'no server file path leaks into the export');
  assert.doesNotMatch(ej.text, /"certificate"|"compliant"\s*:\s*true/);
  const ecRaw = await fetch(`${base}${rcw(id, '/export?format=csv')}`);
  const ecBytes = Buffer.from(await ecRaw.arrayBuffer()); const ecText = ecBytes.toString('utf8');
  assert.equal(ecRaw.status, 200); assert.match(String(ecRaw.headers.get('content-type')), /text\/csv/);
  assert.equal(ecText.charCodeAt(0), 0xfeff, 'UTF-8 BOM');
  assert.equal(ecRaw.headers.get('x-regulatory-crosswalk-export-sha256'), createHash('sha256').update(ecBytes).digest('hex'), 'digest of the exact bytes served');
  assert.ok(ecText.includes(x1.crosswalkId)); assert.ok(ecText.includes('=SUM(A1:A2)'), 'formula-like title is exported'); assert.ok(!/(^|,)"?[=+\-@]SUM\(/m.test(ecText), 'no live formula cell');
  bad(await call(base, rcw(id, '/export?format=xml')), 400, 'INVALID_INPUT');

  // ---- [58–64] boundary refusals ---------------------------------------------------------------------------------------------
  const before2 = must(await call(base, rcw(id, `?editionId=${NIST_ED}`)), 200).crosswalks.length;
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-EVL-01', { compliant: true })), 400, 'COMPLIANCE_NOT_ACCEPTED');
  bad(await call(base, rcw(id, '/applicability'), applicable(GOV15, { highRisk: true })), 400, 'COMPLIANCE_NOT_ACCEPTED');
  bad(await call(base, `${CAT}/documents`, docBody({ title: 'Forged verification', verified: true })), 400, 'VERIFICATION_NOT_ACCEPTED');
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-EVL-01', { verifiedReviewer: 'Chief Counsel' })), 400, 'ACTOR_NOT_ACCEPTED');
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-EVL-01', { rationale: `Uses key ${'AKIA' + 'ABCDEFGHIJKLMNOP'} for the mapping.` })), 400, 'CREDENTIAL_REFUSED');
  bad(await call(base, `${CAT}/documents`, docBody({ title: 'Fetch me', fetchUrl: 'https://policy.example.org/feed' })), 400, 'FETCH_NOT_SUPPORTED');
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-EVL-01', { rationale: 'See https://evil.example/clause for the mapping basis today.' })), 400, 'FETCH_NOT_SUPPORTED');
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-EVL-01', { crosswalkId: 'RCX-0000000000000001' })), 400, 'RESULT_NOT_ACCEPTED');
  const media = await call(base, rcw(id, '/crosswalks'), JSON.stringify(crosswalk(GOV15, 'GC-EVL-01')), { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(media.status, 415, media.text); assert.doesNotMatch(media.text, SAFE);
  bad(await call(base, rcw(id, '/crosswalks'), JSON.stringify({ ...crosswalk(GOV15, 'GC-EVL-01'), rationale: 'x'.repeat(RCW_MAX_REQUEST_BYTES + 10) })), 413, 'REQUEST_TOO_LARGE');
  bad(await call(base, rcw(id, '/crosswalks'), '{"requirementId": '), 400, 'INVALID_INPUT');
  bad(await call(base, rcw(id, '/crosswalks'), crosswalk(GOV15, 'GC-EVL-01'), { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, rcw(id), undefined, { headers: { Origin: 'http://evil.example' } }), 403);
  bad(await call(base, rcw(id, `?sort=name`)), 400, 'INVALID_INPUT');
  bad(await call(base, rcw('AIS-FFFFFFFFFFFF')), 404, 'SYSTEM_NOT_FOUND');
  bad(await call(base, rcw('AI-001', '/applicability'), applicable(GOV11)), 403, 'FIXTURE_READ_ONLY');
  bad(await call(base, rcw(id, `/crosswalks/${x1.crosswalkId}`), {}, { method: 'DELETE' }), 405, 'METHOD_NOT_ALLOWED');
  bad(await call(base, `${CAT}/documents/${doc.documentId}`, {}, { method: 'DELETE' }), 405, 'METHOD_NOT_ALLOWED');
  assert.equal(must(await call(base, rcw(id, `?editionId=${NIST_ED}`)), 200).crosswalks.length, before2, 'refused writes record nothing');
  const os = await import('node:os');
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (lan) {
    const remote = base.replace('127.0.0.1', lan.address);
    const r = await call(remote, rcw(id));
    assert.equal(r.status, 403); assert.equal(r.body.code, 'REGISTRATION_LOCAL_ONLY');
    assert.equal((await call(remote, CAT)).status, 403);
  } else t.diagnostic('no non-loopback IPv4 interface: loopback restriction covered by the shared registry guard tests');

  // ---- [41, 42, 43, 70] preservation of QW13–QW22 records --------------------------------------------------------------------
  assert.deepEqual(await governanceState(base, s), before, 'regulatory writes never change risk, controls, evidence, reviews, monitoring, LLM / agent, lineage or third-party records');

  // ---- [68] hard kill + restart on the same databases ------------------------------------------------------------------------
  const activeBefore = (await regActive(base, id)).map((/** @type {any} */ a) => a.alertId).sort();
  const { generatedAt: _g, evaluatedOn: _e, ...ovBefore } = must(await call(base, rcw(id, `?editionId=${NIST_ED}`)), 200);
  await stop(child, 'SIGKILL');
  ({ base, child } = await start(env));
  assert.deepEqual((await regActive(base, id)).map((/** @type {any} */ a) => a.alertId).sort(), activeBefore, 'alerts survive the hard restart');
  { const { generatedAt: _g2, evaluatedOn: _e2, ...ovAfter } = must(await call(base, rcw(id, `?editionId=${NIST_ED}`)), 200); assert.deepEqual(ovAfter, ovBefore); }
  assert.equal(must(await call(base, CAT), 200).documents.length, 9, 'seven seeded plus two user-registered documents');
  assert.deepEqual(await governanceState(base, s), before, 'QW13–QW22 records unchanged after the restart');
  must(await call(base, '/governance/monitoring/evaluations', {}), 201);
  assert.deepEqual((await regActive(base, id)).map((/** @type {any} */ a) => a.alertId).sort(), activeBefore, 'a fresh evaluation after restart raises nothing new and clears nothing');
  await stop(child);
});
