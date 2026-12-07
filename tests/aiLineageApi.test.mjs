import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { tempRegistryEnv } from './helpers/tempRegistry.mjs';
import { REG, lin, call, must, seedLineageSystem } from './helpers/aiLineageFixtures.mjs';
import { canonicalJson } from '../server/domain/aiLineage.mjs';

// QUICKWIN-21 — AI lineage & AI-BOM over HTTP against the real server process (own port range 54000–54999): discovery
// of QW10–QW20 records stored through their public APIs, filters, component detail, upstream / downstream lineage, impact
// analysis, declared components and relationships, immutable AI-BOM snapshots, comparison, JSON / CSV export, the GMR-LIN
// alert lifecycle on the QUICKWIN-16 engine (acknowledge ≠ clear, no false clearance), preservation of every QW13–QW20
// record, boundary refusals, consistent errors and a hard process kill + restart on the same temp databases.

const children = new Set();
/** @param {Record<string, string>} env */
async function start(env) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 54000 + Math.floor(Math.random() * 1000);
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
const enc = encodeURIComponent;
/** @param {string} base @param {string} q */
const alerts = async (base, q) => must(await call(base, '/governance/alerts?' + q), 200).alerts;
/** @param {string} base */
const evaluate = async (base) => must(await call(base, '/governance/monitoring/evaluations', {}), 201).run;

/** Every QW13–QW20 record of the seeded system, as served by its own API. @param {string} base @param {Record<string, any>} s */
async function governanceState(base, s) {
  const S = (/** @type {string} */ p) => `${REG}/${s.sys.id}${p}`;
  const get = async (/** @type {string} */ p) => must(await call(base, S(p)), 200);
  const strip = (/** @type {any} */ o) => { const { monitoring: _m, ...rest } = o ?? {}; return rest; };
  return {
    system: (await get('/history')),
    risk: await get('/risk-assessments'),
    mappings: await get('/control-mappings'),
    evidence: (await get(`/evidence/${s.evidence.evidenceId}`)),
    evidenceBytes: sha((await call(base, S(`/evidence/${s.evidence.evidenceId}/download`))).text),
    review: await get(`/governance-reviews/${s.review.reviewId}`),
    drift: (await get(`/drift-monitoring/evaluations/${s.driftWindow.evaluation.evaluationId}`)).evaluation,
    perf: (await get(`/performance-monitoring/evaluations/${s.perfWindow.evaluation.evaluationId}`)).evaluation,
    llm: (await get(`/llm-rag-governance/evaluations/${s.llmEval.evaluation.evaluationId}`)).evaluation,
    agentEval: strip((await get(`/agent-runtime/evaluations/${s.agentEval.evaluationId}`)).evaluation),
    agents: (await get('/agent-runtime')).agents.map((/** @type {any} */ a) => a.current),
    pulse: must(await call(base, '/state'), 200),
  };
}

test('AI lineage end to end: discovery, explorer, lineage, impact, snapshots, comparison, export, alerts, preservation and hard restart', async () => {
  const env = tempRegistryEnv();
  let { base, child } = await start(env);
  const s = await seedLineageSystem(base, 'Lineage Support Assistant');
  const other = await seedLineageSystem(base, 'Lineage Upstream Platform', { withAgents: false, withLlm: false, withMonitoring: false });
  const id = s.sys.id;
  const before = await governanceState(base, s);
  const rulesBefore = must(await call(base, '/governance/monitoring/rules'), 200).rules;
  assert.equal(rulesBefore.length, 48); // QUICKWIN-22 appends five GMR-TPR rules after the lineage rules; QUICKWIN-23 four GMR-REG rules; QUICKWIN-24 three GMR-INC rules; QUICKWIN-25 four GMR-OPS rules
  assert.deepEqual(rulesBefore.slice(29, 32).map((/** @type {any} */ r) => r.ruleId), ['GMR-LIN-001', 'GMR-LIN-002', 'GMR-LIN-003']);

  // ---- overview & discovery -----------------------------------------------------------------------------------
  const ov = must(await call(base, lin(id)), 200);
  assert.equal(ov.completeness, 'COMPLETE');
  assert.equal(ov.boundary.authorizationStatus, 'UNKNOWN');
  assert.equal(ov.boundary.supplierVerification, 'NOT_SUPPORTED');
  assert.ok(ov.sources.every((/** @type {any} */ x) => x.availability === 'AVAILABLE'));
  for (const sub of ['AI_SYSTEM_REGISTRY', 'CONTROL_MAPPING', 'EVIDENCE', 'GOVERNANCE_REVIEW', 'RISK_ASSESSMENT', 'DRIFT_MONITORING', 'PERFORMANCE_MONITORING', 'LLM_RAG_GOVERNANCE', 'AGENT_RUNTIME']) {
    assert.ok(ov.sources.some((/** @type {any} */ x) => x.subsystem === sub), sub);
  }
  assert.equal(ov.latestSnapshot, null);
  assert.ok(ov.settings.limits);
  for (const m of Object.values(ov.metrics)) if (typeof m === 'object') assert.equal(m.value === null, m.denominator === 0);
  const all = must(await call(base, lin(id, '/components?limit=500')), 200);
  const keys = all.components.map((/** @type {any} */ c) => c.componentKey);
  for (const k of [`AI_SYSTEM:${id}`, `MODEL_CONFIGURATION:${s.llmConfig.configurationId}`, `PROMPT_TEMPLATE:${s.prompt.promptTemplateId}`, `RAG_KNOWLEDGE_SOURCE:${s.source.knowledgeSourceId}`,
    `KNOWLEDGE_SNAPSHOT:${s.knowledgeSnapshot.snapshotId}`, `AGENT_CONFIGURATION:${s.orchestrator.agentId}`, `AGENT_POLICY:${s.policy.policyId}`, `GOVERNANCE_EVIDENCE:${s.evidence.evidenceId}`,
    `GOVERNANCE_REVIEW:${s.review.reviewId}`, `EXECUTION_RUN:${s.run.runId}`, `EVALUATION_RESULT:${s.assessment.eventId}`]) assert.ok(keys.includes(k), k);
  for (const t of s.tools) assert.ok(keys.includes(`TOOL_CAPABILITY:${t.toolId}`), t.toolKey);
  const ghost = all.components.find((/** @type {any} */ c) => c.componentKey === 'TOOL_CAPABILITY:unresolved-key:vendor.lookup');
  assert.equal(ghost?.referenceState, 'UNRESOLVED_REFERENCE', 'a reported tool with no registered tool is kept as unresolved');
  assert.ok(!keys.some((/** @type {string} */ k) => k.includes(other.sys.id) && !k.startsWith('AI_SYSTEM:')), 'no records of another system');
  assert.ok(all.components.every((/** @type {any} */ c) => c.origin !== 'DISCOVERED' || c.provenanceType === 'INTERNAL_RECORD_REFERENCE'));
  const filtered = must(await call(base, lin(id, '/components?category=TOOL_CAPABILITY&referenceState=UNRESOLVED_REFERENCE')), 200);
  assert.deepEqual(filtered.components.map((/** @type {any} */ c) => c.componentKey), ['TOOL_CAPABILITY:unresolved-key:vendor.lookup']);
  assert.equal(must(await call(base, lin(id, '/components?q=orchestr')), 200).components.length >= 1, true);

  // ---- component detail, lineage, impact ------------------------------------------------------------------------
  const cfgKey = `MODEL_CONFIGURATION:${s.llmConfig.configurationId}`, agentKey = `AGENT_CONFIGURATION:${s.orchestrator.agentId}`;
  const det = must(await call(base, lin(id, `/components/${enc(agentKey)}`)), 200);
  assert.ok(det.upstream.some((/** @type {any} */ r) => r.targetKey === cfgKey && r.provenanceTypes.includes('INTERNAL_RECORD_REFERENCE')));
  assert.ok(Array.isArray(det.linkedAlerts));
  const up = must(await call(base, lin(id, `/lineage?componentKey=${enc(agentKey)}&direction=UPSTREAM&maxDepth=6`)), 200);
  assert.equal(up.nodes[0].componentKey, agentKey);
  assert.ok(up.nodes.some((/** @type {any} */ n) => n.componentKey === `PROMPT_TEMPLATE:${s.prompt.promptTemplateId}`));
  const runUp = must(await call(base, lin(id, `/lineage?componentKey=${enc(`EXECUTION_RUN:${s.run.runId}`)}&direction=UPSTREAM`)), 200);
  assert.ok(runUp.nodes.some((/** @type {any} */ n) => n.componentKey === 'TOOL_CAPABILITY:unresolved-key:vendor.lookup' && n.unresolved), 'unresolved references stay in the graph');
  assert.ok(runUp.nodes.some((/** @type {any} */ n) => n.componentKey === agentKey));
  assert.deepEqual(must(await call(base, lin(id, `/lineage?componentKey=${enc(agentKey)}&direction=UPSTREAM&maxDepth=6`)), 200).nodes, up.nodes, 'deterministic');
  const shallow = must(await call(base, lin(id, `/lineage?componentKey=${enc(`AI_SYSTEM:${id}`)}&direction=UPSTREAM&maxDepth=1`)), 200);
  assert.equal(shallow.completeness, 'INCOMPLETE');
  assert.ok(shallow.incompleteReasons.includes('DEPTH_LIMIT_REACHED'));
  const im = must(await call(base, lin(id, `/impact?componentKey=${enc(cfgKey)}`)), 200);
  assert.ok(im.directDependents.some((/** @type {any} */ n) => n.componentKey === agentKey));
  assert.ok(im.relatedEvaluations.length >= 1);
  assert.equal(im.statement, 'RECORDED_DOWNSTREAM_DEPENDENCY');
  assert.match(im.interpretation, /does not predict/);

  // ---- declared components and relationships -------------------------------------------------------------------
  const ext = must(await call(base, lin(id, '/components'), { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: 'Synthetic vector store', description: 'Synthetic external retrieval service',
    declaredProvider: 'Synthetic Vendor Ltd', declaredVersion: '4.2', provenanceType: 'USER_DECLARED', provenanceDescription: 'Declared in the synthetic architecture note', submissionKey: randomUUID() })).component;
  assert.equal(ext.referenceState, 'DECLARED_EXTERNAL_RECORD');
  assert.equal(ext.dependencyEvidence, 'NOT_VERIFIED');
  assert.equal(ext.recordedBy, null); assert.equal(ext.actorVerification, 'unverified');
  const relKey = randomUUID();
  const relBody = { relationshipType: 'DEPENDS_ON', sourceKey: agentKey, targetKey: ext.componentKey, mandatory: true, provenanceType: 'USER_DECLARED', provenanceDescription: 'The orchestrator calls the synthetic vector store', submissionKey: relKey };
  const rel = must(await call(base, lin(id, '/relationships'), relBody));
  assert.equal(rel.monitoring.triggered, true);
  const replay = must(await call(base, lin(id, '/relationships'), relBody), 200);
  assert.equal(replay.replayed, true); assert.equal(replay.relationship.relationshipId, rel.relationship.relationshipId);
  bad(await call(base, lin(id, '/relationships'), { ...relBody, submissionKey: randomUUID() }), 409, 'AI_LINEAGE_DUPLICATE_RELATIONSHIP');
  const rid = rel.relationship.relationshipId;
  const declaredEdge = must(await call(base, lin(id, '/relationships')), 200).relationships.find((/** @type {any} */ r) => r.targetKey === ext.componentKey);
  assert.deepEqual(declaredEdge.provenanceTypes, ['USER_DECLARED']);
  const im2 = must(await call(base, lin(id, `/impact?componentKey=${enc(ext.componentKey)}`)), 200);
  assert.equal(im2.statement, 'POTENTIAL_IMPACT_DECLARED_RELATIONSHIP');
  const cross = must(await call(base, lin(id, '/relationships'), { relationshipType: 'DEPENDS_ON', sourceKey: `AI_SYSTEM:${id}`, targetKey: `AI_SYSTEM:${other.sys.id}`, provenanceType: 'USER_DECLARED', provenanceDescription: 'Uses the synthetic upstream platform', submissionKey: randomUUID() }));
  assert.equal(cross.relationship.relationshipType, 'DEPENDS_ON');
  assert.ok(must(await call(base, lin(other.sys.id, '/relationships')), 200).incomingCrossSystem.some((/** @type {any} */ r) => r.relationshipId === cross.relationship.relationshipId));
  bad(await call(base, lin(id, '/relationships'), { ...relBody, sourceKey: `AI_SYSTEM:${id}`, targetKey: `GOVERNANCE_EVIDENCE:${other.evidence.evidenceId}`, relationshipType: 'SUPPORTED_BY_EVIDENCE', submissionKey: randomUUID() }), 409, 'AI_LINEAGE_ENDPOINT_NOT_FOUND');
  bad(await call(base, lin(id, '/relationships'), { ...relBody, relationshipType: 'USES_MODEL', submissionKey: randomUUID() }), 400, 'AI_LINEAGE_INVALID_RELATIONSHIP');

  // ---- GMR-LIN-002 lifecycle: acknowledge ≠ clear; only a SUBMITTED same-system evidence reference clears -------------
  let l2 = (await alerts(base, `systemId=${id}&ruleId=GMR-LIN-002`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid);
  assert.equal(l2.length, 1); assert.equal(l2[0].conditionState, 'ACTIVE'); assert.equal(l2[0].sourceLink.section, 'aiLineage'); assert.equal(l2[0].sourceLink.recordId, rid);
  must(await call(base, `/governance/alerts/${l2[0].alertId}/acknowledgments`, { note: 'Collecting the supplier statement', expectedRevision: l2[0].revision, submissionKey: randomUUID() }));
  await evaluate(base);
  l2 = (await alerts(base, `systemId=${id}&ruleId=GMR-LIN-002`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid);
  assert.equal(l2[0].conditionState, 'ACTIVE', 'acknowledgment never clears');
  const r2 = must(await call(base, lin(id, `/relationships/${rid}`), { changes: { mandatory: false }, expectedRevision: 1, changeReason: 'Not mandatory any more', submissionKey: randomUUID() }, { method: 'PATCH' }), 200);
  assert.equal(r2.relationship.currentRevision, 2);
  l2 = (await alerts(base, `systemId=${id}&ruleId=GMR-LIN-002`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid);
  assert.equal(l2[0].conditionState, 'ACTIVE', 'clearing the mandatory flag is not remediation (suspended, not cleared)');
  bad(await call(base, lin(id, `/relationships/${rid}`), { changes: { evidenceId: s.unlinkedEvidence.evidenceId }, expectedRevision: 1, changeReason: 'Stale', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'AI_LINEAGE_STALE_REVISION');
  bad(await call(base, lin(id, `/relationships/${rid}`), { changes: { evidenceId: other.evidence.evidenceId }, expectedRevision: 2, changeReason: 'Other system evidence', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'AI_LINEAGE_EVIDENCE_NOT_FOUND');
  must(await call(base, lin(id, `/relationships/${rid}`), { changes: { evidenceId: s.unlinkedEvidence.evidenceId, mandatory: true }, expectedRevision: 2, changeReason: 'Supplier statement submitted', submissionKey: randomUUID() }, { method: 'PATCH' }), 200);
  l2 = (await alerts(base, `systemId=${id}&ruleId=GMR-LIN-002`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid);
  assert.equal(l2[0].conditionState, 'CLEARED', 'a submitted evidence reference clears the condition');
  const rd = must(await call(base, lin(id, `/relationships/${rid}`)), 200);
  assert.deepEqual(rd.revisions.map((/** @type {any} */ r) => r.eventType), ['REVISED', 'REVISED', 'DECLARED'], 'newest first');

  // ---- snapshots, export, comparison, GMR-LIN-003 ------------------------------------------------------------------
  const s1 = must(await call(base, lin(id, '/snapshots'), { label: 'Release 1', purpose: 'Synthetic release review', submissionKey: randomUUID() })).snapshot;
  assert.equal(s1.snapshotVersion, 1); assert.equal(s1.completeness, 'COMPLETE');
  const dup = must(await call(base, lin(id, '/snapshots'), { label: 'Same content', submissionKey: randomUUID() }), 200);
  assert.equal(dup.duplicateOfLatest, true); assert.equal(dup.snapshot.snapshotId, s1.snapshotId);
  const sd = must(await call(base, lin(id, `/snapshots/${s1.snapshotId}`)), 200);
  assert.equal(sd.snapshot.integrity, 'VERIFIED');
  assert.equal(sha(canonicalJson(sd.snapshot.content)), s1.contentSha256);
  assert.deepEqual(Object.keys(sd.sections), ['A_systemContext', 'B_aiComponents', 'C_dependencyRelationships', 'D_governanceReferences', 'E_traceabilityStatus', 'F_limitations']);
  const ej = await call(base, lin(id, `/snapshots/${s1.snapshotId}/export?format=json`));
  assert.equal(ej.status, 200);
  assert.match(ej.headers.get('content-disposition') ?? '', /^attachment; filename="ai-bom_AIS-[0-9A-F]{12}_v1_LBS-[0-9A-F]{16}\.json"(;|$)/);
  assert.equal(ej.headers.get('x-ai-bom-content-sha256'), s1.contentSha256);
  assert.equal(ej.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(sha(canonicalJson(ej.body.content)), s1.contentSha256, 'exported content re-hashes to the recorded digest');
  assert.equal(ej.body.boundary.standardCompatibility, 'NOT_VALIDATED');
  const ec = await call(base, lin(id, `/snapshots/${s1.snapshotId}/export?format=csv`));
  assert.equal(ec.status, 200);
  assert.match(ec.headers.get('content-type') ?? '', /^text\/csv/);
  assert.ok(ec.text.includes('"Dependency evidence not verified"'));
  assert.ok(ec.text.split('\r\n').filter((l) => l.startsWith('"COMPONENT"')).length === sd.snapshot.componentCount);
  bad(await call(base, lin(id, `/snapshots/${s1.snapshotId}/export?format=xml`)), 400, 'AI_LINEAGE_INVALID_INPUT');
  // no confidential path disclosure: neither export nor the overview names the storage directory or database files
  const ovText = (await call(base, lin(id))).text;
  for (const t of [ej.text, ec.text, ovText, ej.headers.get('content-disposition') ?? '']) {
    assert.ok(!t.includes(env.dir) && !t.includes(env.dir.replaceAll('\\', '\\\\')) && !/registry\.sqlite|history\.sqlite|\.local-data/.test(t), 'no storage path in exported or served lineage data');
  }
  // a technical change after a COMPLETE snapshot → GMR-LIN-003 (informational); a new snapshot clears it
  must(await call(base, `${REG}/${id}/agent-runtime/tools`, { toolKey: 'kb.export', name: 'KB export', description: 'Synthetic export tool', category: 'READ_ONLY_QUERY', accessClass: 'READ', declaredSensitivity: 'INTERNAL', permissionScope: 'Synthetic KB', capabilities: ['export'], submissionKey: randomUUID() }));
  await evaluate(base);
  let l3 = await alerts(base, `systemId=${id}&ruleId=GMR-LIN-003`);
  assert.equal(l3.filter((/** @type {any} */ a) => a.conditionState === 'ACTIVE').length, 1);
  assert.equal(l3[0].severity, 'INFO'); assert.equal(l3[0].sourceRecordId, s1.snapshotId);
  const s2 = must(await call(base, lin(id, '/snapshots'), { label: 'Release 2', submissionKey: randomUUID() })).snapshot;
  assert.equal(s2.snapshotVersion, 2); assert.equal(s2.previousSnapshotId, s1.snapshotId);
  l3 = await alerts(base, `systemId=${id}&ruleId=GMR-LIN-003`);
  assert.equal(l3.filter((/** @type {any} */ a) => a.conditionState === 'ACTIVE').length, 0);
  const cmp = must(await call(base, lin(id, `/compare?base=${s1.snapshotId}&target=${s2.snapshotId}`)), 200);
  assert.equal(cmp.comparison.status, 'COMPARED');
  assert.ok(cmp.comparison.components.added.some((/** @type {any} */ c) => c.category === 'TOOL_CAPABILITY'));
  assert.equal(cmp.comparison.summary.componentsRemoved, 0);
  const otherSnap = must(await call(base, lin(other.sys.id, '/snapshots'), { label: 'Other', submissionKey: randomUUID() })).snapshot;
  bad(await call(base, lin(id, `/compare?base=${s1.snapshotId}&target=${otherSnap.snapshotId}`)), 404, 'AI_LINEAGE_SNAPSHOT_NOT_FOUND');
  const imSnap = must(await call(base, lin(id, `/impact?componentKey=${enc(cfgKey)}&snapshotId=${s1.snapshotId}`)), 200);
  assert.equal(imSnap.source, 'SNAPSHOT');
  const ms = must(await call(base, lin(id, '/monitoring-status')), 200);
  assert.equal(ms.available, true); assert.deepEqual(ms.ruleIds, ['GMR-LIN-001', 'GMR-LIN-002', 'GMR-LIN-003']);

  // ---- boundary refusals and consistent errors ---------------------------------------------------------------------
  const base1 = { category: 'EXTERNAL_DECLARED_DEPENDENCY', referenceKind: 'EXTERNAL_DECLARED', displayName: 'Forged', description: 'Synthetic forged request', provenanceType: 'USER_DECLARED', provenanceDescription: 'Synthetic forged declaration' };
  bad(await call(base, lin(id, '/components'), { ...base1, provenanceType: 'INTERNAL_RECORD_REFERENCE', submissionKey: randomUUID() }), 400, 'AI_LINEAGE_PROVENANCE_NOT_ACCEPTED');
  bad(await call(base, lin(id, '/components'), { ...base1, verified: true, submissionKey: randomUUID() }), 400, 'AI_LINEAGE_VERIFICATION_NOT_ACCEPTED');
  bad(await call(base, lin(id, '/components'), { ...base1, certified: true, submissionKey: randomUUID() }), 400, 'AI_LINEAGE_APPROVAL_NOT_ACCEPTED');
  bad(await call(base, lin(id, '/components'), { ...base1, recordedBy: 'admin', submissionKey: randomUUID() }), 400, 'AI_LINEAGE_ACTOR_NOT_ACCEPTED');
  bad(await call(base, lin(id, '/components'), { ...base1, url: 'https://vendor.invalid', submissionKey: randomUUID() }), 400, 'AI_LINEAGE_FETCH_NOT_SUPPORTED');
  bad(await call(base, lin(id, '/components'), { ...base1, referenceState: 'RESOLVED_INTERNAL_RECORD', submissionKey: randomUUID() }), 400, 'AI_LINEAGE_RESULT_NOT_ACCEPTED');
  bad(await call(base, lin(id, '/components'), { ...base1, description: 'token ghp_' + 'a'.repeat(36), submissionKey: randomUUID() }), 400, 'AI_LINEAGE_CREDENTIAL_REFUSED');
  bad(await call(base, lin(id, `/components/${enc(agentKey)}`), { changes: { displayName: 'x' }, expectedRevision: 1, changeReason: 'Not allowed', submissionKey: randomUUID() }, { method: 'PATCH' }), 405, 'AI_LINEAGE_METHOD_NOT_ALLOWED');
  bad(await call(base, lin(id, '/relationships'), { ...relBody, relationshipType: 'CONTAINS', submissionKey: randomUUID() }), 400, 'AI_LINEAGE_DISCOVERY_ONLY_TYPE');
  const media = await call(base, lin(id, '/components'), 'not json', { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(media.status, 415, media.text); assert.doesNotMatch(media.text, SAFE); // answered by the shared registry guard, as for QW19 / QW20
  // local-only: a foreign browser origin is refused on lineage reads and writes (nothing recorded)
  const snapsBeforeOrigin = must(await call(base, lin(id, '/snapshots')), 200).total;
  assert.equal((await call(base, lin(id), undefined, { headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await call(base, lin(id, '/snapshots'), { label: 'Foreign origin', submissionKey: randomUUID() }, { headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal(must(await call(base, lin(id, '/snapshots')), 200).total, snapsBeforeOrigin, 'a refused foreign-origin write records nothing');
  bad(await call(base, lin(id, '/components'), JSON.stringify({ ...base1, description: 'x'.repeat(300_000), submissionKey: randomUUID() })), 413, 'AI_LINEAGE_REQUEST_TOO_LARGE');
  bad(await call(base, lin(id, '/components?sql=1')), 400, 'AI_LINEAGE_INVALID_INPUT');
  bad(await call(base, lin(id, '/lineage?componentKey=x')), 400, 'AI_LINEAGE_INVALID_INPUT');
  bad(await call(base, lin(id, `/lineage?componentKey=${enc('TOOL_CAPABILITY:ATL-FFFFFFFFFFFFFFFF')}`)), 404, 'AI_LINEAGE_COMPONENT_NOT_FOUND');
  bad(await call(base, lin(id, '/snapshots/LBS-FFFFFFFFFFFFFFFF')), 404, 'AI_LINEAGE_SNAPSHOT_NOT_FOUND');
  bad(await call(base, lin('AIS-FFFFFFFFFFFF')), 404, 'AI_LINEAGE_SYSTEM_NOT_FOUND');
  bad(await call(base, lin('AI-001')), 403, 'AI_LINEAGE_FIXTURE_READ_ONLY');
  bad(await call(base, lin(id), {}), 405, 'AI_LINEAGE_METHOD_NOT_ALLOWED');
  bad(await call(base, lin(id, `/snapshots/${s1.snapshotId}`), {}, { method: 'DELETE' }), 405, 'AI_LINEAGE_METHOD_NOT_ALLOWED');

  // ---- preservation: no QW13–QW20 record, rule or Pulse state changed ----------------------------------------------
  const afterState = await governanceState(base, s);
  for (const k of Object.keys(before)) if (k !== 'agents') assert.deepEqual(/** @type {any} */ (afterState)[k], /** @type {any} */ (before)[k], k);
  assert.deepEqual(afterState.agents.slice(0, before.agents.length), before.agents);
  assert.deepEqual(must(await call(base, '/governance/monitoring/rules'), 200).rules, rulesBefore);

  // ---- hard kill and restart on the same databases ------------------------------------------------------------------
  await stop(child, 'SIGKILL');
  ({ base, child } = await start(env));
  const sd2 = must(await call(base, lin(id, `/snapshots/${s2.snapshotId}`)), 200);
  assert.equal(sd2.snapshot.integrity, 'VERIFIED'); assert.equal(sd2.snapshot.contentSha256, s2.contentSha256);
  assert.equal(must(await call(base, lin(id, '/snapshots')), 200).total, 2);
  const rd2 = must(await call(base, lin(id, `/relationships/${rid}`)), 200);
  assert.deepEqual(rd2.revisions, rd.revisions);
  const l2b = (await alerts(base, `systemId=${id}&ruleId=GMR-LIN-002`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid);
  assert.equal(l2b[0].conditionState, 'CLEARED'); assert.equal(l2b[0].acknowledgment, 'ACKNOWLEDGED');
  const ov2 = must(await call(base, lin(id)), 200);
  assert.equal(ov2.latestSnapshot.snapshotId, s2.snapshotId);
  assert.deepEqual(ov2.snapshotAlignment.differences, []);
  await stop(child);
});

test('GMR-LIN-001: a mandatory relationship to an unresolved internal reference raises a warning that retirement never clears', async () => {
  const env = tempRegistryEnv();
  const { base, child } = await start(env);
  const s = await seedLineageSystem(base, 'Unresolved Reference System', { withMonitoring: false, withLlm: false });
  const id = s.sys.id;
  const ghostRef = must(await call(base, lin(id, '/components'), { category: 'MODEL_CONFIGURATION', referenceKind: 'INTERNAL_REFERENCE', nativeRecordId: 'LRC-FFFFFFFFFFFFFFFF', displayName: 'Missing model configuration',
    description: 'References a configuration that is not recorded', provenanceType: 'USER_DECLARED', provenanceDescription: 'Synthetic dangling reference', submissionKey: randomUUID() })).component;
  assert.equal(ghostRef.referenceState, 'UNRESOLVED_REFERENCE');
  const rel = must(await call(base, lin(id, '/relationships'), { relationshipType: 'USES_MODEL', sourceKey: `AGENT_CONFIGURATION:${s.orchestrator.agentId}`, targetKey: ghostRef.componentKey, mandatory: true, evidenceId: s.evidence.evidenceId,
    provenanceType: 'IMPORTED_UNVERIFIED', provenanceDescription: 'Imported from a synthetic dependency sheet', submissionKey: randomUUID() }));
  const rid = rel.relationship.relationshipId;
  let a1 = (await alerts(base, `systemId=${id}&ruleId=GMR-LIN-001`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid);
  assert.equal(a1.length, 1); assert.equal(a1[0].severity, 'WARNING'); assert.equal(a1[0].conditionState, 'ACTIVE');
  assert.equal((await alerts(base, `systemId=${id}&ruleId=GMR-LIN-002`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid).length, 0, 'evidence reference is SUBMITTED');
  must(await call(base, lin(id, `/relationships/${rid}`), { changes: { relationshipStatus: 'RETIRED_RECORDED' }, expectedRevision: 1, changeReason: 'Retired in the synthetic design', submissionKey: randomUUID() }, { method: 'PATCH' }), 200);
  await evaluate(base);
  a1 = (await alerts(base, `systemId=${id}&ruleId=GMR-LIN-001`)).filter((/** @type {any} */ a) => a.sourceRecordId === rid);
  assert.equal(a1[0].conditionState, 'ACTIVE', 'retirement is not remediation');
  bad(await call(base, lin(id, `/relationships/${rid}`), { changes: { relationshipStatus: 'ACTIVE' }, expectedRevision: 2, changeReason: 'Reactivate', submissionKey: randomUUID() }, { method: 'PATCH' }), 409, 'AI_LINEAGE_RETIRED_RECORD');
  const ms = must(await call(base, lin(id, '/monitoring-status')), 200);
  assert.equal(ms.conditions.find((/** @type {any} */ c) => c.relationshipId === rid)?.suspended, true);
  await stop(child);
});
