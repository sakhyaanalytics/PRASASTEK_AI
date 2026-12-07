import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { REG, lin, call, must, seedLineageSystem } from './helpers/aiLineageFixtures.mjs';
import { supplierBody, offeringBody, dependencyBody, assessmentContent, requiredEvidence, evidenceBody, systemBody, key } from './helpers/thirdPartyRiskFixtures.mjs';
import { QUESTIONNAIRE_VERSION, TPR_MAX_REQUEST_BYTES } from '../server/contracts/thirdPartyRiskContract.mjs';

// QUICKWIN-22 — third-party AI risk over HTTP against the real server process (own port range 31000–31999): supplier
// directory, offerings, subprocessors, system dependencies with a validated QW21 lineage association, assessments with
// QW14 evidence reuse, revisions, concentration, impact, questionnaire, JSON / CSV exports with safe headers, the GMR-TPR
// alert lifecycle on the QUICKWIN-16 engine, boundary refusals (forged fields, media type, size, unknown query), consistent
// non-leaking errors, preservation of every QW13–QW21 record and a hard process kill + restart on the same temp databases.

const children = new Set();
/** @param {Record<string, string>} env */
async function start(env) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 31000 + Math.floor(Math.random() * 1000);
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
/** @param {{ status: number, body: any, text: string }} r @param {number} status @param {string} code */
const bad = (r, status, code) => { assert.equal(r.status, status, r.text); assert.equal(r.body?.code, code, r.text); assert.doesNotMatch(r.text, SAFE); };
const DIR = `${REG}/third-party-suppliers`;
const tpr = (/** @type {string} */ id, rest = '') => `${REG}/${id}/third-party-risk${rest}`;
/** @param {string} base @param {string} q */
const alerts = async (base, q) => must(await call(base, '/governance/alerts?' + q), 200).alerts;
/** @param {string} base */
const tprActive = async (base, /** @type {string} */ systemId) => (await alerts(base, `systemId=${systemId}`)).filter((/** @type {any} */ a) => a.category === 'THIRD_PARTY_RISK' && a.conditionState === 'ACTIVE');

/** Every QW13–QW21 record of the seeded system as served by its own API (alert identity / state only, not timestamps). @param {string} base @param {Record<string, any>} s */
async function governanceState(base, s) {
  const S = (/** @type {string} */ p) => `${REG}/${s.sys.id}${p}`;
  const get = async (/** @type {string} */ p) => must(await call(base, S(p)), 200);
  const strip = (/** @type {any} */ o) => { const { monitoring: _m, ...rest } = o ?? {}; return rest; };
  const nonTpr = (await alerts(base, `systemId=${s.sys.id}`)).filter((/** @type {any} */ a) => a.category !== 'THIRD_PARTY_RISK')
    .map((/** @type {any} */ a) => ({ alertId: a.alertId, ruleId: a.ruleId, conditionState: a.conditionState, acknowledgment: a.acknowledgment, severity: a.severity })).sort((a, b) => (a.alertId < b.alertId ? -1 : 1));
  return {
    system: await get('/history'),
    risk: await get('/risk-assessments'),
    mappings: await get('/control-mappings'),
    evidence: await get(`/evidence/${s.evidence.evidenceId}`),
    evidenceBytes: sha((await call(base, S(`/evidence/${s.evidence.evidenceId}/download`))).text),
    statement: await get(`/evidence/${s.unlinkedEvidence.evidenceId}`),
    review: await get(`/governance-reviews/${s.review.reviewId}`),
    drift: (await get(`/drift-monitoring/evaluations/${s.driftWindow.evaluation.evaluationId}`)).evaluation,
    perf: (await get(`/performance-monitoring/evaluations/${s.perfWindow.evaluation.evaluationId}`)).evaluation,
    llm: (await get(`/llm-rag-governance/evaluations/${s.llmEval.evaluation.evaluationId}`)).evaluation,
    agentEval: strip((await get(`/agent-runtime/evaluations/${s.agentEval.evaluationId}`)).evaluation),
    lineageComponents: (await get('/ai-lineage/components?limit=500')).components,
    lineageRelationships: (await get('/ai-lineage/relationships')).relationships,
    alerts: nonTpr,
  };
}

test('third-party AI risk end to end: directory, dependencies, assessments, revisions, concentration, impact, exports, alerts, preservation and hard restart', async () => {
  const env = tempRegistryEnv();
  let { base, child } = await start(env);
  const s = await seedLineageSystem(base, 'TPR Support Assistant');
  const id = s.sys.id;
  // A user-registered external lineage component (the only kind a dependency may reference).
  const comp = must(await call(base, lin(id, '/components'), { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: 'Synthetic hosted LLM', description: 'Synthetic external hosted model',
    provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared by the synthetic test team', submissionKey: randomUUID() })).component;
  const before = await governanceState(base, s);
  const rules = must(await call(base, '/governance/monitoring/rules'), 200);
  assert.equal(rules.rules.length, 48); // QUICKWIN-23 appends four GMR-REG rules; QUICKWIN-24 three GMR-INC rules; QUICKWIN-25 four GMR-OPS rules
  assert.deepEqual(rules.rules.slice(32, 37).map((/** @type {any} */ r) => r.ruleId), ['GMR-TPR-001', 'GMR-TPR-002', 'GMR-TPR-003', 'GMR-TPR-004', 'GMR-TPR-005']);

  // ---- questionnaire & empty directory -------------------------------------------------------------------------
  const qn = must(await call(base, `${REG}/third-party-questionnaire`), 200);
  assert.equal(qn.currentVersion, QUESTIONNAIRE_VERSION); assert.equal(qn.current.integrity, 'VERIFIED');
  assert.equal(qn.settings.questionnaire.questions.length, 20);
  const empty = must(await call(base, DIR), 200);
  assert.equal(empty.total, 0); assert.equal(empty.boundary.supplierApproval, 'NOT_SUPPORTED');

  // ---- supplier directory ----------------------------------------------------------------------------------------
  const sBody = supplierBody({ name: 'Synthetic Frontier Models', declaredProviderGroup: 'Synthetic Holdings', declaredAliases: ['Synthetic FM'] });
  const sup = must(await call(base, DIR, sBody)).supplier;
  assert.equal(sup.verification, 'NOT_VERIFIED'); assert.equal(sup.actorVerification, 'unverified'); assert.equal(sup.currentRevision, 1);
  const replay = must(await call(base, DIR, sBody), 200); assert.equal(replay.replayed, true);
  bad(await call(base, DIR, { ...sBody, description: 'A changed fictional description.' }), 409, 'THIRD_PARTY_SUBMISSION_CONFLICT');
  const dup = await call(base, DIR, supplierBody({ name: 'synthetic   FRONTIER models' }));
  bad(dup, 409, 'THIRD_PARTY_DUPLICATE_SUPPLIER'); assert.equal(dup.body.existingId, sup.supplierId);
  const alias = must(await call(base, DIR, supplierBody({ name: 'Synthetic FM' })));
  assert.equal(alias.aliasAdvisories[0].supplierId, sup.supplierId); assert.equal(alias.aliasAdvisories[0].merged, false);
  const host = must(await call(base, DIR, supplierBody({ name: 'Synthetic Cloud Hosting', classification: 'AI_CLOUD_HOSTING_PROVIDER', declaredProviderGroup: ' synthetic  HOLDINGS ' }))).supplier;
  // Concurrent duplicate registrations: exactly one wins.
  const race = await Promise.all([0, 1, 2].map(() => call(base, DIR, supplierBody({ name: 'Synthetic Race Supplier' }))));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409, 409]);
  const listed = must(await call(base, `${DIR}?classification=AI_CLOUD_HOSTING_PROVIDER`), 200);
  assert.deepEqual(listed.suppliers.map((/** @type {any} */ x) => x.supplierId), [host.supplierId]);
  assert.equal(must(await call(base, `${DIR}?q=frontier`), 200).suppliers.length, 1);

  // ---- offerings & subprocessors -----------------------------------------------------------------------------------
  const off = must(await call(base, `${DIR}/${sup.supplierId}/offerings`, offeringBody({ name: 'Synthetic Frontier LLM' }))).offering;
  assert.equal(off.supplierId, sup.supplierId);
  const hostOff = must(await call(base, `${DIR}/${host.supplierId}/offerings`, offeringBody({ name: 'Synthetic GPU Hosting', offeringType: 'MODEL_HOSTING', declaredVersion: null }))).offering;
  assert.equal(hostOff.declaredVersion, null);
  const spBody = { subprocessorSupplierId: host.supplierId, role: 'INFRASTRUCTURE_HOSTING', basis: 'SUPPLIER_DISCLOSURE_DECLARED', basisDescription: 'Listed in the synthetic supplier disclosure.', provenanceType: 'USER_DECLARED' };
  const sp = must(await call(base, `${DIR}/${sup.supplierId}/subprocessors`, { ...spBody, submissionKey: randomUUID() })).subprocessor;
  const cyc = await call(base, `${DIR}/${host.supplierId}/subprocessors`, { ...spBody, subprocessorSupplierId: sup.supplierId, submissionKey: randomUUID() });
  bad(cyc, 409, 'THIRD_PARTY_CYCLE_REFUSED'); assert.deepEqual(cyc.body.cycle, [host.supplierId, sup.supplierId, host.supplierId]);
  bad(await call(base, `${DIR}/${sup.supplierId}/subprocessors`, { ...spBody, subprocessorSupplierId: sup.supplierId, submissionKey: randomUUID() }), 400, 'THIRD_PARTY_SELF_REFERENCE');
  const unres = must(await call(base, `${DIR}/${sup.supplierId}/subprocessors`, { ...spBody, subprocessorSupplierId: undefined, declaredName: 'Synthetic Unlisted Support Desk', role: 'SUPPORT_SERVICES', submissionKey: randomUUID() }));
  assert.equal(unres.unresolved, true);
  const sd = must(await call(base, `${DIR}/${sup.supplierId}`), 200);
  assert.equal(sd.offerings.length, 1); assert.equal(sd.subprocessors.length, 2);
  assert.equal(must(await call(base, `${DIR}/${sup.supplierId}/subprocessors/${sp.subprocessorId}`), 200).subprocessor.subprocessorId, sp.subprocessorId);

  // ---- system dependency (QW21 association by id only) & GMR-TPR-001 ---------------------------------------------------
  const lc = must(await call(base, tpr(id, '/lineage-candidates')), 200);
  assert.deepEqual(lc.candidates.map((/** @type {any} */ c) => c.componentId), [comp.componentId]);
  bad(await call(base, tpr(id, '/dependencies'), dependencyBody(sup.supplierId, hostOff.offeringId)), 409, 'THIRD_PARTY_OFFERING_SUPPLIER_MISMATCH');
  bad(await call(base, tpr(id, '/dependencies'), dependencyBody(sup.supplierId, off.offeringId, { lineageComponentId: 'LCM-0000000000000000' })), 409, 'THIRD_PARTY_LINEAGE_REFERENCE_INVALID');
  const dep = must(await call(base, tpr(id, '/dependencies'), dependencyBody(sup.supplierId, off.offeringId, { lineageComponentId: comp.componentId, dataUseContext: 'CONFIDENTIAL_BUSINESS_DATA' }))).dependency;
  assert.equal(dep.runtimeConfirmation, 'NOT_CONFIRMED'); assert.equal(dep.lineageComponentId, comp.componentId);
  const a1 = await tprActive(base, id);
  assert.deepEqual(a1.map((/** @type {any} */ a) => [a.ruleId, a.sourceRecordId]), [['GMR-TPR-001', dep.dependencyId]]);
  const ov = must(await call(base, tpr(id)), 200);
  assert.equal(ov.counts.mandatoryActive, 1); assert.equal(ov.counts.withoutAssessment, 1); assert.equal(ov.boundary.authorizationStatus, 'UNKNOWN');
  assert.ok(Array.isArray(ov.settings.supplierClassifications));
  const ms = must(await call(base, tpr(id, '/monitoring-status')), 200);
  assert.equal(ms.counts.withoutAssessment, 1);

  // ---- assessment with QW14 evidence reuse (same system only), GMR-TPR-002 / 004 ----------------------------------------
  const ev = s.unlinkedEvidence.evidenceId;
  const other = must(await call(base, REG, systemBody('TPR Other System'))).record;
  const foreignEv = must(await call(base, `${REG}/${other.id}/evidence`, evidenceBody('Foreign statement'))).record;
  bad(await call(base, tpr(id, '/assessments'), { dependencyId: dep.dependencyId, ...assessmentContent({ evidence: requiredEvidence([foreignEv.evidenceId]) }), submissionKey: key() }), 409, 'THIRD_PARTY_EVIDENCE_NOT_FOUND');
  const asm = must(await call(base, tpr(id, '/assessments'), { dependencyId: dep.dependencyId, ...assessmentContent({ evidence: requiredEvidence([ev]), controls: { 'TPC-DPA': 'NOT_DOCUMENTED' } }), submissionKey: key() })).assessment;
  assert.equal(asm.latest.integrity, 'VERIFIED'); assert.equal(asm.latest.evidenceLinks[0].claimVerification, 'NOT_VERIFIED');
  assert.equal(asm.latest.exposure.dimensions.dataSensitivity.level, 'ELEVATED_RECORDED_EXPOSURE');
  assert.equal(JSON.stringify(asm).match(/"(score|riskScore|vendorRiskScore|approved|compliant)"/), null);
  const a2 = await tprActive(base, id);
  assert.deepEqual(a2.map((/** @type {any} */ a) => a.ruleId).sort(), ['GMR-TPR-004']);
  assert.equal(a2[0].context.controlId, 'TPC-DPA');
  bad(await call(base, tpr(id, '/assessments'), { dependencyId: dep.dependencyId, ...assessmentContent(), submissionKey: key() }), 409, 'THIRD_PARTY_ASSESSMENT_EXISTS');
  // revision 2 documents the DPA → GMR-TPR-004 clears; revision 1 stays retrievable unchanged
  const r1 = must(await call(base, tpr(id, `/assessments/${asm.assessmentId}/revisions/1`)), 200).revision;
  const rv = must(await call(base, tpr(id, `/assessments/${asm.assessmentId}/revisions`), { ...assessmentContent({ evidence: requiredEvidence([ev]) }), expectedRevision: 1, revisionReason: 'Synthetic DPA documented', submissionKey: key() }), 200);
  assert.equal(rv.assessment.currentRevision, 2);
  assert.deepEqual(must(await call(base, tpr(id, `/assessments/${asm.assessmentId}/revisions/1`)), 200).revision, r1);
  assert.equal((await tprActive(base, id)).length, 0);
  bad(await call(base, tpr(id, `/assessments/${asm.assessmentId}/revisions`), { ...assessmentContent(), expectedRevision: 1, revisionReason: 'Synthetic stale revision', submissionKey: key() }), 409, 'THIRD_PARTY_STALE_REVISION');
  bad(await call(base, tpr(id, `/assessments/${asm.assessmentId}/revisions/99`)), 404, 'THIRD_PARTY_REVISION_NOT_FOUND');
  // a material dependency revision → CONTEXT_CHANGED
  must(await call(base, tpr(id, `/dependencies/${dep.dependencyId}`), { changes: { dataUseContext: 'PERSONAL_DATA_DECLARED' }, expectedRevision: 1, changeReason: 'Synthetic data scope change', submissionKey: key() }, { method: 'PATCH' }), 200);
  assert.equal(must(await call(base, tpr(id, `/assessments/${asm.assessmentId}`)), 200).latest.currency.currency, 'CONTEXT_CHANGED');

  // ---- concentration (GMR-TPR-005) & impact ---------------------------------------------------------------------------------
  const sysIds = [id];
  for (const n of ['TPR Concentration B', 'TPR Concentration C']) {
    const x = must(await call(base, REG, systemBody(n))).record; sysIds.push(x.id);
    must(await call(base, tpr(x.id, '/dependencies'), dependencyBody(sup.supplierId, off.offeringId)));
  }
  const conc = must(await call(base, `${REG}/third-party-concentration`), 200).concentration;
  const row = conc.suppliers.find((/** @type {any} */ r) => r.supplierId === sup.supplierId);
  assert.equal(row.systemsWithMandatoryDependency, 3); assert.equal(row.thresholdReached, true);
  assert.equal(row.systemsWithActiveDependency.denominator, 3);
  assert.equal(conc.providerGroups.length, 1); assert.deepEqual(conc.providerGroups[0].supplierIds, [sup.supplierId, host.supplierId].sort());
  for (const sid of sysIds) assert.ok((await tprActive(base, sid)).some((/** @type {any} */ a) => a.ruleId === 'GMR-TPR-005' && a.severity === 'INFO'), sid);
  const imp = must(await call(base, `${DIR}/${host.supplierId}/impact`), 200).impact;
  assert.deepEqual(imp.potentiallyAffectedSystems.map((/** @type {any} */ x) => x.systemId).sort(), [...sysIds].sort());
  assert.ok(imp.potentiallyAffectedSystems.every((/** @type {any} */ x) => x.paths.every((/** @type {any} */ p) => p.basis === 'VIA_DECLARED_SUBPROCESSOR')));
  const supImp = must(await call(base, `${DIR}/${sup.supplierId}/impact`), 200);
  assert.deepEqual(supImp.impact.lineage.linkedComponents.map((/** @type {any} */ x) => [x.systemId, x.dependencyId, x.lineageComponentId]), [[id, dep.dependencyId, comp.componentId]]);
  assert.equal(supImp.impact.directSystems, 3);

  // ---- exports: JSON / CSV with safe headers, digest and verification text ---------------------------------------------------
  const ej = await call(base, tpr(id, '/export?format=json'));
  assert.equal(ej.status, 200); assert.match(String(ej.headers.get('content-type')), /application\/json/);
  assert.equal(ej.headers.get('x-third-party-export-sha256'), sha(ej.text));
  assert.equal(ej.headers.get('x-content-type-options'), 'nosniff'); assert.match(String(ej.headers.get('content-security-policy')), /sandbox/);
  assert.match(String(ej.headers.get('content-disposition')), /attachment; filename="third-party-ai-risk_AIS-/);
  assert.equal(ej.body.supplierEvidence, 'NOT_VERIFIED'); assert.equal(ej.body.scope, 'AI_SYSTEM');
  assert.doesNotMatch(ej.text, /[A-Z]:[\\/]|AppData|\/tmp\/|registry\.sqlite/, 'no server file path leaks into the export');
  // a formula-shaped supplier name is neutralised in CSV
  const formula = must(await call(base, DIR, supplierBody({ name: '=HYPERLINK("synthetic")' }))).supplier;
  const ecRaw = await fetch(`${base}${REG}/third-party-export?format=csv`);
  const ecBytes = Buffer.from(await ecRaw.arrayBuffer());
  const ec = { status: ecRaw.status, headers: ecRaw.headers, text: ecBytes.toString('utf8') };
  assert.equal(ec.status, 200); assert.match(String(ec.headers.get('content-type')), /text\/csv/);
  assert.equal(ec.text.charCodeAt(0), 0xfeff, 'UTF-8 BOM for spreadsheet tools');
  assert.equal(ec.headers.get('x-third-party-export-sha256'), createHash('sha256').update(ecBytes).digest('hex'), 'digest of the exact bytes served');
  assert.ok(ec.text.includes(formula.supplierId)); assert.ok(!ec.text.includes('"=HYPERLINK'));
  assert.match(ec.text, /Supplier evidence not verified/);
  bad(await call(base, tpr(id, '/export?format=xml')), 400, 'THIRD_PARTY_INVALID_INPUT');

  // ---- boundary refusals -------------------------------------------------------------------------------------------------------
  bad(await call(base, DIR, supplierBody({ verified: true })), 400, 'THIRD_PARTY_VERIFICATION_NOT_ACCEPTED');
  bad(await call(base, DIR, supplierBody({ approvedSupplier: true })), 400, 'THIRD_PARTY_APPROVAL_NOT_ACCEPTED');
  bad(await call(base, DIR, supplierBody({ vendorRiskScore: 12 })), 400, 'THIRD_PARTY_RESULT_NOT_ACCEPTED');
  bad(await call(base, DIR, supplierBody({ recordedBy: 'admin' })), 400, 'THIRD_PARTY_ACTOR_NOT_ACCEPTED');
  bad(await call(base, DIR, supplierBody({ website: 'synthetic' })), 400, 'THIRD_PARTY_FETCH_NOT_SUPPORTED');
  bad(await call(base, DIR, supplierBody({ description: 'Trust page https://synthetic.example/trust' })), 400, 'THIRD_PARTY_FETCH_NOT_SUPPORTED');
  bad(await call(base, tpr(id, '/assessments'), { dependencyId: dep.dependencyId, ...assessmentContent(), exposureLevel: 'LOW', submissionKey: key() }), 400, 'THIRD_PARTY_RESULT_NOT_ACCEPTED');
  bad(await call(base, tpr(id, '/assessments'), { dependencyId: dep.dependencyId, ...assessmentContent({ over: { questionnaireVersion: 'tpr-dd-2020.01-v0' } }), submissionKey: key() }), 400, 'THIRD_PARTY_QUESTIONNAIRE_VERSION_NOT_CURRENT');
  const media = await call(base, DIR, JSON.stringify(supplierBody()), { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(media.status, 415, media.text); assert.doesNotMatch(media.text, SAFE);
  bad(await call(base, DIR, JSON.stringify({ ...supplierBody(), description: 'x'.repeat(TPR_MAX_REQUEST_BYTES + 10) })), 413, 'THIRD_PARTY_REQUEST_TOO_LARGE');
  bad(await call(base, DIR, '{"name": '), 400, 'THIRD_PARTY_INVALID_INPUT');
  bad(await call(base, `${DIR}?sort=name`), 400, 'THIRD_PARTY_INVALID_INPUT');
  bad(await call(base, `${DIR}/TPS-FFFFFFFFFFFFFFFF`), 404, 'THIRD_PARTY_SUPPLIER_NOT_FOUND');
  bad(await call(base, `${DIR}/not-an-id`), 404, 'THIRD_PARTY_SUPPLIER_NOT_FOUND');
  bad(await call(base, tpr('AIS-FFFFFFFFFFFF')), 404, 'THIRD_PARTY_SYSTEM_NOT_FOUND');
  bad(await call(base, tpr('AI-001', '/dependencies'), dependencyBody(sup.supplierId, off.offeringId)), 403, 'THIRD_PARTY_FIXTURE_READ_ONLY');
  bad(await call(base, `${DIR}/${sup.supplierId}`, {}, { method: 'DELETE' }), 405, 'THIRD_PARTY_METHOD_NOT_ALLOWED');
  bad(await call(base, tpr(id, `/assessments/${asm.assessmentId}`), {}, { method: 'DELETE' }), 405, 'THIRD_PARTY_METHOD_NOT_ALLOWED');

  // ---- preservation of QW13–QW21 records -------------------------------------------------------------------------------
  const after = await governanceState(base, s);
  assert.deepEqual(after, before, 'third-party writes never change risk, controls, evidence, reviews, monitoring, LLM / agent or lineage records');

  // ---- hard kill + restart on the same databases ------------------------------------------------------------------------------
  const activeBefore = (await tprActive(base, id)).map((/** @type {any} */ a) => a.alertId).sort();
  const { generatedAt: _g, ...asmBefore } = must(await call(base, tpr(id, `/assessments/${asm.assessmentId}`)), 200);
  await stop(child, 'SIGKILL');
  ({ base, child } = await start(env));
  assert.deepEqual((await tprActive(base, id)).map((/** @type {any} */ a) => a.alertId).sort(), activeBefore, 'alerts survive the hard restart');
  { const { generatedAt: _g2, ...asmAfter } = must(await call(base, tpr(id, `/assessments/${asm.assessmentId}`)), 200); assert.deepEqual(asmAfter, asmBefore); }
  assert.equal(must(await call(base, DIR), 200).total, 5, 'primary, alias-advisory, host, race winner and formula-named suppliers');
  assert.equal(must(await call(base, `${DIR}/${sup.supplierId}`), 200).subprocessors.length, 2);
  assert.deepEqual(await governanceState(base, s), before, 'QW13–QW21 records unchanged after the restart');
  must(await call(base, '/governance/monitoring/evaluations', {}), 201);
  assert.deepEqual((await tprActive(base, id)).map((/** @type {any} */ a) => a.alertId).sort(), activeBefore, 'a fresh evaluation after restart raises nothing new and clears nothing');
  await stop(child);
});
