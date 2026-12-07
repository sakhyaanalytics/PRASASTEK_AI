// QUICKWIN-21 — pure AI lineage domain: inventory assembly, placeholders, metrics, canonical content, traversal,
// impact analysis, snapshot comparison / alignment, declaration checks and CSV export. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  buildInventory, traceabilityMetrics, canonicalJson, buildBomContent, bomSections, traverse, impactAnalysis, compareBoms, snapshotAlignment, checkDeclaration, findPath, csvCell, bomCsv, CSV_COLUMNS,
  relationshipKey, IMPACT_BASIS,
} from '../server/domain/aiLineage.mjs';
import { LINEAGE_LIMITS, BOM_LIMITATIONS } from '../server/contracts/aiLineageContract.mjs';

const SYS = 'AIS-000000000001', OTHER = 'AIS-000000000002';
const SYSTEM = { id: SYS, name: 'Synthetic assistant', purpose: 'Synthetic', owner: 'Team', systemType: 'GENERATIVE_AI', domain: 'Retail', lifecycleStage: 'PRODUCTION', revision: 1 };
/** @param {string} key @param {string} category @param {string} subsystem @param {Record<string, any>} [x] */
const comp = (key, category, subsystem, x = {}) => ({ componentKey: key, systemId: SYS, category, displayName: key.split(':')[1], sourceSubsystem: subsystem, nativeRecordId: key.split(':')[1], revision: 1, digest: null,
  referenceState: 'RESOLVED_INTERNAL_RECORD', origin: 'DISCOVERED', provenanceType: 'INTERNAL_RECORD_REFERENCE', status: 'ACTIVE', ...x });
/** @param {string} type @param {string} s @param {string} t @param {Record<string, any>} [x] */
const rel = (type, s, t, x = {}) => ({ type, sourceKey: s, targetKey: t, sourceRevision: null, targetRevision: null, provenanceTypes: ['INTERNAL_RECORD_REFERENCE'], provenanceDescription: 'stored', sourceSubsystem: 'LLM_RAG_GOVERNANCE', sourceRecordId: 'x', ...x });
const K = { sys: `AI_SYSTEM:${SYS}`, cfg: 'MODEL_CONFIGURATION:LRC-00000000000000A1', prompt: 'PROMPT_TEMPLATE:LPT-00000000000000A1', src: 'RAG_KNOWLEDGE_SOURCE:LKS-00000000000000A1', doc: 'KNOWLEDGE_DOCUMENT:LKD-00000000000000A1',
  evalr: 'EVALUATION_RESULT:LEV-00000000000000A1', agent: 'AGENT_CONFIGURATION:AGC-00000000000000A1', tool: 'TOOL_CAPABILITY:ATL-00000000000000A1', ev: 'GOVERNANCE_EVIDENCE:EVD-00000000000000A1' };
/** A small, fully discovered synthetic inventory. @param {{ llm?: 'AVAILABLE' | 'UNAVAILABLE' | 'TRUNCATED', extra?: any[], registered?: any }} [o] */
function inventory({ llm = 'AVAILABLE', extra = [], registered } = {}) {
  const llmComps = llm === 'AVAILABLE' ? [comp(K.cfg, 'MODEL_CONFIGURATION', 'LLM_RAG_GOVERNANCE'), comp(K.prompt, 'PROMPT_TEMPLATE', 'LLM_RAG_GOVERNANCE', { revision: 2 }), comp(K.src, 'RAG_KNOWLEDGE_SOURCE', 'LLM_RAG_GOVERNANCE'),
    comp(K.doc, 'KNOWLEDGE_DOCUMENT', 'LLM_RAG_GOVERNANCE'), comp(K.evalr, 'EVALUATION_RESULT', 'LLM_RAG_GOVERNANCE')] : [];
  const llmRels = llm === 'AVAILABLE' ? [rel('USES_MODEL', K.sys, K.cfg), rel('USES_PROMPT', K.cfg, K.prompt), rel('RETRIEVES_FROM', K.cfg, K.src), rel('CONTAINS', K.src, K.doc), rel('EVALUATED_BY', K.cfg, K.evalr)] : [];
  return buildInventory({ systemId: SYS, parts: [
    { subsystem: 'AI_SYSTEM_REGISTRY', availability: 'AVAILABLE', recordCount: 1, components: [comp(K.sys, 'AI_SYSTEM', 'AI_SYSTEM_REGISTRY')], relationships: [] },
    { subsystem: 'LLM_RAG_GOVERNANCE', availability: llm, recordCount: llmComps.length, components: llmComps, relationships: llmRels },
    { subsystem: 'AGENT_RUNTIME', availability: 'AVAILABLE', recordCount: 2, components: [comp(K.agent, 'AGENT_CONFIGURATION', 'AGENT_RUNTIME'), comp(K.tool, 'TOOL_CAPABILITY', 'AGENT_RUNTIME')],
      relationships: [rel('USES_MODEL', K.agent, K.cfg, { sourceSubsystem: 'AGENT_RUNTIME' }), rel('DECLARES_TOOL', K.agent, K.tool, { sourceSubsystem: 'AGENT_RUNTIME' }), ...extra] },
    { subsystem: 'EVIDENCE', availability: 'AVAILABLE', recordCount: 1, components: [comp(K.ev, 'GOVERNANCE_EVIDENCE', 'EVIDENCE')], relationships: [] },
  ], registered });
}

test('canonical JSON is key-order independent and deterministic', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: null } }), canonicalJson({ a: { c: null, d: [3, { x: 2, y: 1 }] }, b: 1 }));
  assert.equal(canonicalJson({ a: undefined, b: 'é' }), '{"b":"é"}');
  assert.equal(relationshipKey('USES_MODEL', 'A:x', 'B:y'), 'USES_MODEL|A:x|B:y');
});

test('inventory: sorted, complete, every relationship endpoint is an inventory component', () => {
  const inv = inventory();
  assert.equal(inv.completeness, 'COMPLETE');
  assert.deepEqual(inv.incompleteReasons, []);
  const keys = inv.components.map((c) => c.componentKey);
  assert.deepEqual(keys, [...keys].sort());
  for (const r of inv.relationships) { assert.ok(keys.includes(r.sourceKey)); assert.ok(keys.includes(r.targetKey)); }
  assert.equal(inv.components.length, 9);
});

test('inventory: an unknown endpoint becomes an UNRESOLVED_REFERENCE placeholder — never dropped', () => {
  const ghost = 'TOOL_CAPABILITY:unresolved-key:vendor.lookup';
  const inv = inventory({ extra: [rel('INVOKES_TOOL', K.agent, ghost, { sourceSubsystem: 'AGENT_RUNTIME' })] });
  const p = inv.components.find((c) => c.componentKey === ghost);
  assert.ok(p);
  assert.equal(p.referenceState, 'UNRESOLVED_REFERENCE');
  assert.equal(p.origin, 'REFERENCED_PLACEHOLDER');
  assert.ok(inv.relationships.some((r) => r.targetKey === ghost));
});

test('inventory: an unavailable source is INCOMPLETE and its referenced records are SOURCE_UNAVAILABLE (not absent, not unresolved)', () => {
  const inv = inventory({ llm: 'UNAVAILABLE' });
  assert.equal(inv.completeness, 'INCOMPLETE');
  assert.deepEqual(inv.incompleteReasons, ['SOURCE_UNAVAILABLE']);
  const cfg = inv.components.find((c) => c.componentKey === K.cfg);
  assert.ok(cfg, 'agent → model reference keeps the model as a placeholder');
  assert.equal(cfg.referenceState, 'SOURCE_UNAVAILABLE');
  const t = inventory({ llm: 'TRUNCATED' });
  assert.deepEqual(t.incompleteReasons, ['INVENTORY_TRUNCATED', 'SOURCE_UNAVAILABLE'], 'a truncated source is partially read: never complete');
  assert.equal(t.completeness, 'INCOMPLETE');
});

test('inventory: the same edge from a record and a declaration keeps both provenances (never upgraded / merged away)', () => {
  const declared = { ...rel('USES_MODEL', K.agent, K.cfg), provenanceTypes: undefined, provenanceType: 'USER_DECLARED', sourceSubsystem: 'AI_LINEAGE_REGISTRY', relationshipIds: ['LRL-0000000000000001'], mandatory: true };
  const inv = inventory({ registered: { components: [], relationships: [declared], incoming: [] } });
  const r = inv.relationships.find((x) => x.relationshipKey === relationshipKey('USES_MODEL', K.agent, K.cfg));
  assert.deepEqual(r.provenanceTypes, ['INTERNAL_RECORD_REFERENCE', 'USER_DECLARED']);
  assert.equal(r.mandatory, true);
  assert.deepEqual(r.relationshipIds, ['LRL-0000000000000001']);
});

test('inventory: a cross-system DEPENDS_ON target becomes an AI_SYSTEM placeholder resolved only against the registry', () => {
  const dep = { ...rel('DEPENDS_ON', K.sys, `AI_SYSTEM:${OTHER}`), provenanceTypes: ['USER_DECLARED'], sourceSubsystem: 'AI_LINEAGE_REGISTRY', crossSystem: true };
  const a = inventory({ registered: { components: [], relationships: [dep], incoming: [] } });
  assert.equal(a.components.find((c) => c.componentKey === `AI_SYSTEM:${OTHER}`)?.referenceState, 'UNRESOLVED_REFERENCE');
  const b = buildInventory({ systemId: SYS, parts: [{ subsystem: 'AI_SYSTEM_REGISTRY', availability: 'AVAILABLE', recordCount: 1, components: [comp(K.sys, 'AI_SYSTEM', 'AI_SYSTEM_REGISTRY')], relationships: [] }],
    registered: { components: [], relationships: [dep], incoming: [] }, crossSystems: new Map([[OTHER, { name: 'Other system', exists: true }]]) });
  const o = b.components.find((c) => c.componentKey === `AI_SYSTEM:${OTHER}`);
  assert.equal(o?.referenceState, 'RESOLVED_INTERNAL_RECORD');
  assert.equal(o?.systemId, OTHER);
});

test('metrics: numerator / denominator always shown; zero denominators are not calculable (never 0% or 100%)', () => {
  const m = traceabilityMetrics({ components: [], relationships: [], sources: [] });
  for (const [k, v] of Object.entries(m)) { if (k === 'methodVersion') continue; assert.equal(v.value, null, k); assert.equal(v.calculable, false, k); assert.equal(v.denominator, 0, k); }
  const inv = inventory();
  assert.equal(inv.metrics.resolvedInternalReferences.numerator, 9);
  assert.equal(inv.metrics.resolvedInternalReferences.value, 1);
  assert.equal(inv.metrics.relationshipsWithRecordProvenance.value, 1);
  assert.equal(inv.metrics.relationshipsDeclarationOnly.value, 0);
  assert.equal(inv.metrics.unavailableDiscoverySources.numerator, 0);
});

test('BOM content: no timestamps, deterministic digest, limitations included; sections A–F', () => {
  const a = buildBomContent({ inv: inventory(), system: SYSTEM });
  const b = buildBomContent({ inv: inventory(), system: SYSTEM });
  const sha = (/** @type {unknown} */ x) => createHash('sha256').update(canonicalJson(x)).digest('hex');
  assert.equal(sha(a), sha(b));
  assert.doesNotMatch(canonicalJson(a), /\d{4}-\d{2}-\d{2}T\d{2}:/);
  assert.deepEqual(a.limitations, [...BOM_LIMITATIONS]);
  const changed = buildBomContent({ inv: inventory({ extra: [rel('INVOKES_TOOL', K.agent, K.tool, { sourceSubsystem: 'AGENT_RUNTIME' })] }), system: SYSTEM });
  assert.notEqual(sha(a), sha(changed));
  const s = bomSections(a);
  assert.deepEqual(Object.keys(s), ['A_systemContext', 'B_aiComponents', 'C_dependencyRelationships', 'D_governanceReferences', 'E_traceabilityStatus', 'F_limitations']);
  assert.ok(s.B_aiComponents.every((c) => c.category !== 'GOVERNANCE_EVIDENCE'));
  assert.ok(s.D_governanceReferences.some((c) => c.componentKey === K.ev));
  assert.equal(s.E_traceabilityStatus.completeness, 'COMPLETE');
  for (const r of a.relationships) assert.equal(r.dependencyEvidence, 'STORED_APPLICATION_RECORD');
  // no fabricated versions or licenses: discovered records carry no declared version / provider / owner unless stated
  for (const c of a.components) {
    assert.equal(c.declaredVersion, null, c.componentKey);
    assert.equal(c.declaredProvider, null, c.componentKey);
    assert.ok(!/licen[cs]e/i.test(canonicalJson(c)), `no licence field or value invented for ${c.componentKey}`);
  }
  assert.ok(!/licen[cs]e/i.test(canonicalJson(a).replace(/"limitations":\[[^\]]*\]/, '')), 'no licence anywhere outside the stated limitations');
});

test('traversal: upstream and downstream are deterministic with depth, path and basis', () => {
  const inv = inventory();
  const up = traverse(inv, K.agent, 'UPSTREAM');
  assert.ok(up);
  assert.equal(up.nodes[0].componentKey, K.agent);
  assert.equal(up.nodes[0].basis, null);
  assert.deepEqual(up.nodes.map((n) => n.componentKey).sort(), [K.agent, K.cfg, K.doc, K.evalr, K.prompt, K.src, K.tool].sort());
  assert.equal(up.nodes.find((n) => n.componentKey === K.doc)?.depth, 3);
  assert.ok(up.nodes.slice(1).every((n) => n.basis === IMPACT_BASIS.RECORDED));
  assert.deepEqual(traverse(inv, K.agent, 'UPSTREAM'), up);
  const down = traverse(inv, K.doc, 'DOWNSTREAM');
  assert.deepEqual(down?.nodes.map((n) => [n.componentKey, n.depth]), [[K.doc, 0], [K.src, 1], [K.cfg, 2], [K.sys, 3], [K.agent, 3]].sort((a, b) => Number(a[1]) - Number(b[1]) || (a[0] < b[0] ? -1 : 1)));
  assert.equal(traverse(inv, 'MODEL_CONFIGURATION:missing', 'UPSTREAM'), null);
});

test('traversal: depth, node and edge limits make the result INCOMPLETE (never silently cut)', () => {
  const inv = inventory();
  const d1 = traverse(inv, K.sys, 'UPSTREAM', { maxDepth: 1 });
  assert.equal(d1?.completeness, 'INCOMPLETE');
  assert.ok(d1?.incompleteReasons.includes('DEPTH_LIMIT_REACHED'));
  const n = traverse(inv, K.agent, 'UPSTREAM', { maxNodes: 2 });
  assert.ok(n?.incompleteReasons.includes('NODE_LIMIT_REACHED'));
  assert.ok((n?.nodes.length ?? 0) <= 2);
  const e = traverse(inv, K.agent, 'UPSTREAM', { maxEdges: 1 });
  assert.ok(e?.incompleteReasons.includes('EDGE_LIMIT_REACHED'));
  const full = traverse(inv, K.agent, 'UPSTREAM', { maxDepth: LINEAGE_LIMITS.traversalDepthMax });
  assert.equal(full?.completeness, 'COMPLETE');
  const un = traverse(inventory({ llm: 'UNAVAILABLE' }), K.agent, 'UPSTREAM');
  assert.ok(un?.incompleteReasons.includes('SOURCE_UNAVAILABLE'));
});

test('traversal: multiple dependency paths — a shared dependency is listed once at its shortest depth with every path counted', () => {
  const A = 'AGENT_CONFIGURATION:AGC-00000000000000C1', B = 'TOOL_CAPABILITY:ATL-00000000000000C1', C = 'TOOL_CAPABILITY:ATL-00000000000000C2', D = 'MODEL_CONFIGURATION:LRC-00000000000000C1';
  const inv = buildInventory({ systemId: SYS, parts: [{ subsystem: 'AGENT_RUNTIME', availability: 'AVAILABLE', recordCount: 4,
    components: [comp(A, 'AGENT_CONFIGURATION', 'AGENT_RUNTIME'), comp(B, 'TOOL_CAPABILITY', 'AGENT_RUNTIME'), comp(C, 'TOOL_CAPABILITY', 'AGENT_RUNTIME'), comp(D, 'MODEL_CONFIGURATION', 'AGENT_RUNTIME')],
    relationships: [rel('DECLARES_TOOL', A, B), rel('DECLARES_TOOL', A, C), rel('USES_MODEL', B, D), rel('USES_MODEL', C, D)] }] });
  // independent expectation: A→B→D and A→C→D — two paths of length 2; B and C one path each
  const t = traverse(inv, A, 'UPSTREAM');
  const byKey = new Map((t?.nodes ?? []).map((n) => [n.componentKey, n]));
  assert.equal(byKey.size, 4, 'D appears once');
  assert.equal(byKey.get(D)?.depth, 2);
  assert.equal(byKey.get(D)?.pathCount, 2);
  assert.equal(byKey.get(B)?.pathCount, 1); assert.equal(byKey.get(C)?.pathCount, 1);
  assert.deepEqual(byKey.get(D)?.path, [relationshipKey('DECLARES_TOOL', A, B), relationshipKey('USES_MODEL', B, D)], 'the reported path is the deterministic (sorted) first one');
  assert.equal(t?.edges.length, 4, 'every edge of both paths is listed');
  assert.equal(t?.cycles.length, 0, 'a diamond is not a cycle');
  const im = impactAnalysis(inv, D);
  assert.deepEqual(im?.directDependents.map((n) => n.componentKey), [B, C]);
  assert.deepEqual(im?.indirectDependents.map((n) => n.componentKey), [A]);
  assert.equal(im?.indirectDependents[0].pathCount, 2);
});

test('traversal: cycles are reported and not followed', () => {
  const a1 = 'AGENT_CONFIGURATION:AGC-00000000000000B1', a2 = 'AGENT_CONFIGURATION:AGC-00000000000000B2';
  const inv = buildInventory({ systemId: SYS, parts: [{ subsystem: 'AGENT_RUNTIME', availability: 'AVAILABLE', recordCount: 2, components: [comp(a1, 'AGENT_CONFIGURATION', 'AGENT_RUNTIME'), comp(a2, 'AGENT_CONFIGURATION', 'AGENT_RUNTIME')],
    relationships: [rel('DELEGATES_TO', a1, a2), rel('DELEGATES_TO', a2, a1)] }] });
  const t = traverse(inv, a1, 'UPSTREAM');
  assert.equal(t?.nodes.length, 2);
  assert.equal(t?.cycles.length, 1);
  assert.deepEqual(t?.cycles[0].cyclePath, [a1, a2, a1]);
});

test('impact: recorded dependents vs declared-path dependents; isolated component has no impact path', () => {
  const inv = inventory();
  const im = impactAnalysis(inv, K.doc);
  assert.ok(im);
  assert.equal(im.statement, 'RECORDED_DOWNSTREAM_DEPENDENCY');
  assert.deepEqual(im.directDependents.map((n) => n.componentKey), [K.src]);
  assert.ok(im.indirectDependents.some((n) => n.componentKey === K.sys));
  assert.deepEqual(im.relatedSystems, [SYS]);
  assert.ok(im.relatedEvaluations.some((e) => e.componentKey === K.evalr));
  assert.match(im.interpretation, /does not predict/);
  const extComp = comp('REGISTERED:LCM-0000000000000001', 'EXTERNAL_DECLARED_DEPENDENCY', 'AI_LINEAGE_REGISTRY', { origin: 'USER_REGISTERED', referenceState: 'DECLARED_EXTERNAL_RECORD', provenanceType: 'USER_DECLARED', revision: 1 });
  const declared = { ...rel('DEPENDS_ON', K.tool, extComp.componentKey), provenanceTypes: ['USER_DECLARED'], sourceSubsystem: 'AI_LINEAGE_REGISTRY' };
  const inv2 = inventory({ registered: { components: [extComp], relationships: [declared], incoming: [] } });
  const im2 = impactAnalysis(inv2, extComp.componentKey);
  assert.equal(im2?.statement, 'POTENTIAL_IMPACT_DECLARED_RELATIONSHIP');
  assert.ok(im2?.nodes.slice(1).every((n) => n.basis === IMPACT_BASIS.DECLARED));
  const im3 = impactAnalysis(inv, K.sys);
  assert.equal(im3?.statement, 'IMPACT_PATH_NOT_ESTABLISHED');
  assert.equal(im3?.nodes.length, 1);
  const im4 = impactAnalysis(inventory({ llm: 'UNAVAILABLE' }), K.tool);
  assert.ok(im4?.sourceNote);
});

test('compare: added / removed / revision changes; unavailable sources are not comparable (never removed); incompatible versions refused', () => {
  const base = buildBomContent({ inv: inventory(), system: SYSTEM });
  const inv2 = inventory();
  const p = inv2.components.find((c) => c.componentKey === K.prompt); if (p) p.revision = 3;
  const target = buildBomContent({ inv: inv2, system: SYSTEM });
  const c = compareBoms({ snapshotId: 'LBS-A', content: base }, { snapshotId: 'LBS-B', content: target });
  assert.equal(c.status, 'COMPARED');
  assert.deepEqual(c.components.changedRevision.map((x) => x.componentKey), [K.prompt]);
  assert.equal(c.summary.componentsAdded, 0);
  const lost = buildBomContent({ inv: inventory({ llm: 'UNAVAILABLE' }), system: SYSTEM });
  const c2 = compareBoms({ snapshotId: 'LBS-A', content: base }, { snapshotId: 'LBS-C', content: lost });
  assert.equal(c2.components.removed.length, 0, 'nothing reported removed when the source was unavailable');
  assert.ok(c2.components.notComparable.some((x) => x.componentKey === K.prompt && x.side === 'TARGET'));
  assert.ok(c2.sourceAvailabilityChanges.some((x) => x.subsystem === 'LLM_RAG_GOVERNANCE' && x.targetAvailability === 'UNAVAILABLE'));
  const removedTool = inventory(); removedTool.components = removedTool.components.filter((x) => x.componentKey !== K.tool); removedTool.relationships = removedTool.relationships.filter((r) => r.targetKey !== K.tool);
  const c3 = compareBoms({ snapshotId: 'LBS-A', content: base }, { snapshotId: 'LBS-D', content: buildBomContent({ inv: removedTool, system: SYSTEM }) });
  assert.deepEqual(c3.components.removed.map((x) => x.componentKey), [K.tool]);
  const bad = compareBoms({ snapshotId: 'LBS-A', content: base }, { snapshotId: 'LBS-E', content: { ...target, methodVersion: 'other' } });
  assert.equal(bad.status, 'INCOMPATIBLE');
  const other = compareBoms({ snapshotId: 'LBS-A', content: base }, { snapshotId: 'LBS-F', content: { ...target, systemId: OTHER } });
  assert.equal(other.status, 'INCOMPATIBLE');
  assert.match(c.interpretation, /not classified as improvements/);
});

test('snapshot alignment: technical components only, unavailable sources excluded', () => {
  const content = buildBomContent({ inv: inventory(), system: SYSTEM });
  assert.deepEqual(snapshotAlignment(content, inventory()), []);
  const inv2 = inventory(); const p = inv2.components.find((c) => c.componentKey === K.prompt); if (p) p.revision = 5;
  assert.deepEqual(snapshotAlignment(content, inv2).map((d) => [d.componentKey, d.change]), [[K.prompt, 'REVISION_CHANGED']]);
  assert.deepEqual(snapshotAlignment(content, inventory({ llm: 'UNAVAILABLE' })), [], 'an unavailable source never produces NO_LONGER_RECORDED');
});

test('declaration checks: endpoints, cross-system, type rules, revisions, duplicates, already-recorded, cycles', () => {
  const inv = inventory();
  const ctx = { systemId: SYS, targetSystem: null, activeDeclaredKeys: new Set() };
  const d = (/** @type {Record<string, any>} */ x) => ({ relationshipType: 'DEPENDS_ON', sourceKey: K.tool, targetKey: K.ev, sourceRevision: null, targetRevision: null, ...x });
  assert.equal(checkDeclaration(inv, d({}), ctx).ok, true);
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ sourceKey: 'TOOL_CAPABILITY:ATL-FFFFFFFFFFFFFFFF' }), ctx)).outcome, 'endpoint-not-found');
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ relationshipType: 'USES_MODEL', targetKey: K.ev }), ctx)).outcome, 'invalid-type');
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ sourceRevision: 9 }), ctx)).outcome, 'revision');
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({}), { ...ctx, activeDeclaredKeys: new Set([relationshipKey('DEPENDS_ON', K.tool, K.ev)]) })).outcome, 'duplicate');
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ relationshipType: 'USES_MODEL', sourceKey: K.agent, targetKey: K.cfg }), ctx)).outcome, 'already-recorded');
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ sourceKey: K.doc, targetKey: K.sys }), ctx)).outcome, 'cycle');
  assert.deepEqual(findPath(inv, K.sys, K.doc), [K.sys, K.cfg, K.src, K.doc]);
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ sourceKey: K.sys, targetKey: `AI_SYSTEM:${OTHER}` }), ctx)).outcome, 'unknown-target-system');
  const x = checkDeclaration(inv, d({ sourceKey: K.sys, targetKey: `AI_SYSTEM:${OTHER}` }), { ...ctx, targetSystem: { exists: true } });
  assert.equal(x.ok, true); assert.equal(/** @type {any} */ (x).crossSystem, true);
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ relationshipType: 'USES_MODEL', sourceKey: K.sys, targetKey: `AI_SYSTEM:${OTHER}` }), { ...ctx, targetSystem: { exists: true } })).outcome, 'cross-system');
  assert.equal(/** @type {any} */ (checkDeclaration(inv, d({ relationshipType: 'DECLARED_EXTERNAL_DEPENDENCY' }), ctx)).outcome, 'invalid-type');
});

test('CSV export: formula injection neutralised, declared rows marked unverified, BOM + CRLF, deterministic', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  for (const lead of ['+', '-', '@', '\t', '\r']) assert.ok(csvCell(lead + '1').startsWith(`"'`), JSON.stringify(lead));
  assert.equal(csvCell(null), '""');
  const extComp = comp('REGISTERED:LCM-0000000000000002', 'EXTERNAL_DECLARED_DEPENDENCY', 'AI_LINEAGE_REGISTRY', { origin: 'USER_REGISTERED', referenceState: 'DECLARED_EXTERNAL_RECORD', provenanceType: 'USER_DECLARED', displayName: '=cmd|calc', declaredProvider: 'Synthetic vendor' });
  const declared = { ...rel('DEPENDS_ON', K.tool, extComp.componentKey), provenanceTypes: ['USER_DECLARED'], sourceSubsystem: 'AI_LINEAGE_REGISTRY' };
  const content = buildBomContent({ inv: inventory({ registered: { components: [extComp], relationships: [declared], incoming: [] } }), system: SYSTEM });
  const meta = { snapshotId: 'LBS-0000000000000001', snapshotVersion: 1, label: 'v1', contentSha256: 'a'.repeat(64), generatedAt: '2026-12-01T00:00:00.000Z' };
  const csv = bomCsv(meta, content);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.endsWith('\r\n'));
  assert.equal(csv, bomCsv(meta, content));
  const lines = csv.slice(1).split('\r\n').filter(Boolean);
  assert.equal(lines[0], CSV_COLUMNS.map((c) => `"${c}"`).join(','));
  assert.ok(lines.some((l) => l.includes(`"'=cmd|calc"`)));
  assert.ok(lines.filter((l) => l.startsWith('"RELATIONSHIP"') && l.includes('USER_DECLARED')).every((l) => l.includes('Dependency evidence not verified')));
  assert.equal(lines.filter((l) => l.startsWith('"COMPONENT"')).length, content.components.length);
  assert.equal(lines.filter((l) => l.startsWith('"LIMITATION"')).length, BOM_LIMITATIONS.length);
});
