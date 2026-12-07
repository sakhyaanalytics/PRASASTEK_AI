// QUICKWIN-23 — regulatory crosswalk client helpers: label maps pinned to the server enums, paths, response validation
// (forged compliance / high-risk / percentage fields, a voluntary framework presented as enforceable law, a fetched
// source, verified reviewers, determined coverage with a zero denominator, a boundary claiming a legal determination are
// reported — never displayed or repaired), export download guards (attachment + exact-byte SHA-256) and wording.
// Response fixtures were captured from the real local server (synthetic system; identifiers and times normalised).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as C from '../src/regulatoryCrosswalkClient.mjs';
import { RCW_SETTINGS } from '../server/contracts/regulatoryCrosswalkContract.mjs';

const FIX = JSON.parse(fs.readFileSync(new URL('./fixtures/regulatoryCrosswalkResponses.json', import.meta.url), 'utf8'));
const SYS = 'AIS-0000000000A1';
const ok = (/** @type {unknown} */ data) => ({ ok: true, kind: 'success', status: 200, data });
const clone = () => structuredClone(FIX.overview);

test('every label map equals the server enumeration (no drift, nothing invented)', () => {
  const pairs = { classifications: 'CLASSIFICATION_LABELS', documentStatuses: 'DOCUMENT_STATUS_LABELS', verificationStates: 'VERIFICATION_LABELS', requirementCategories: 'CATEGORY_LABELS', requirementNatures: 'NATURE_LABELS',
    requirementStates: 'REFERENCE_STATE_LABELS', textProvenance: 'TEXT_PROVENANCE_LABELS', dispositions: 'DISPOSITION_LABELS', operatorRoles: 'OPERATOR_ROLE_LABELS', relationships: 'RELATIONSHIP_LABELS',
    reviewDispositions: 'REVIEW_LABELS', crosswalkStates: 'CROSSWALK_STATE_LABELS', requirementStatuses: 'STATUS_LABELS' };
  for (const [k, v] of Object.entries(pairs)) assert.deepEqual(Object.keys(C[v]).sort(), [...RCW_SETTINGS[k]].sort(), `${v} ↔ ${k}`);
  assert.deepEqual(Object.keys(C.RULE_TEXT), ['GMR-REG-001', 'GMR-REG-002', 'GMR-REG-003', 'GMR-REG-004']);
  assert.equal(C.labelOf(C.STATUS_LABELS, 'MAPPED'), 'Mapped'); assert.equal(C.labelOf(C.STATUS_LABELS, 'UNKNOWN_X'), 'UNKNOWN_X'); assert.equal(C.labelOf(C.STATUS_LABELS, null), '—');
});

test('paths encode identifiers and never leave the registry API', () => {
  assert.equal(C.rcwPath(SYS), `/registry/systems/${SYS}/regulatory-crosswalks`);
  assert.equal(C.rcwPath(SYS, 'crosswalks', 'RCX-0000000000000001'), `/registry/systems/${SYS}/regulatory-crosswalks/crosswalks/RCX-0000000000000001`);
  assert.equal(C.rcwPath('a/b', 'export'), '/registry/systems/a%2Fb/regulatory-crosswalks/export');
  assert.equal(C.rcwCatalogPath('editions', 'RCE-1', 'requirements'), '/registry/systems/regulatory-catalog/editions/RCE-1/requirements');
  assert.equal(C.rcwCatalogPath(), '/registry/systems/regulatory-catalog');
});

test('real catalog and overview responses are accepted', () => {
  const cat = C.classifyRcwCatalogOutcome(ok(FIX.catalog));
  assert.equal(cat.ok, true); assert.equal(cat.ok && cat.result.documents.length, 7);
  const ov = C.classifyRcwOverviewOutcome(ok(clone()), SYS);
  assert.equal(ov.ok, true);
  assert.equal(C.classifyRcwOverviewOutcome(ok(clone()), 'AIS-0000000000B2').ok, false, 'another system’s overview is refused');
});

test('forged or inconsistent fields are reported, never displayed or repaired', () => {
  const cases = /** @type {Array<[string, (o: any) => void]>} */ ([
    ['compliance on a crosswalk', (o) => { o.crosswalks[0].compliant = true; }],
    ['score on coverage', (o) => { o.coverage.percentage = 100; }],
    ['high-risk on an applicability', (o) => { o.applicability[0].highRisk = true; }],
    ['legal classification determined', (o) => { o.system.legalClassification = 'HIGH_RISK'; }],
    ['verified reviewer', (o) => { o.crosswalks[0].reviewerVerification = 'VERIFIED'; }],
    ['evidence adequacy asserted', (o) => { o.crosswalks[0].evidenceAdequacy = 'ADEQUATE'; }],
    ['legal determination on applicability', (o) => { o.applicability[0].legalDetermination = 'PERFORMED'; }],
    ['voluntary framework as enforceable law', (o) => { o.catalog[0].legalForce = 'Enforceable law'; }],
    ['fetched source', (o) => { o.catalog[0].sourceFetched = true; }],
    ['boundary claims a legal determination', (o) => { o.boundary.legalDetermination = 'SUPPORTED'; }],
    ['determined coverage with zero denominator', (o) => { o.coverage.crosswalkCoverage.denominator = 0; o.coverage.crosswalkCoverage.numerator = 0; o.coverage.evidenceReferences.denominator = 0; o.coverage.evidenceReferences.numerator = 0; }],
    ['numerator above denominator', (o) => { o.coverage.crosswalkCoverage.numerator = 5; }],
    ['historical proposal shown as current', (o) => { const d = o.catalog.find((/** @type {any} */ x) => x.classification === 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED'); d.documentStatus = 'CURRENT_REFERENCE'; }],
  ]);
  for (const [name, mutate] of cases) {
    const o = clone(); mutate(o);
    const r = C.classifyRcwOverviewOutcome(ok(o), SYS);
    assert.equal(r.ok, false, name); assert.match(r.ok ? '' : r.message, /unexpected shape/, name);
  }
});

test('failures carry the server message and code; network / parse failures never fabricate success', () => {
  const http = C.classifyRcwSaveOutcome({ ok: false, kind: 'http', status: 400, data: { error: 'Forged fields are refused.', code: 'REGULATORY_CROSSWALK_COMPLIANCE_NOT_ACCEPTED', fieldErrors: { compliant: 'x' } } }, 'crosswalk');
  assert.deepEqual(http, { ok: false, message: 'Forged fields are refused.', code: 'REGULATORY_CROSSWALK_COMPLIANCE_NOT_ACCEPTED', fieldErrors: { compliant: 'x' } });
  assert.match(C.failureMessage({ kind: 'network' }, 'the catalog'), /could not be reached/);
  assert.match(C.failureMessage({ kind: 'parse' }, 'the catalog'), /could not be read/);
  const save = { crosswalk: FIX.overview.crosswalks[0], replayed: false, monitoring: { triggered: true }, boundary: FIX.overview.boundary };
  assert.equal(C.classifyRcwSaveOutcome(ok(save), 'crosswalk').ok, true);
  assert.equal(C.classifyRcwSaveOutcome(ok({ ...save, monitoring: undefined }), 'crosswalk').ok, false);
});

test('wording: coverage is N of M (never a percentage), voluntary adoption is never a legal obligation', () => {
  assert.equal(C.countText({ numerator: 2, denominator: 5 }, 'applicable requirements'), '2 of 5 applicable requirements');
  assert.match(C.countText({ numerator: 0, denominator: 0 }, 'x'), /^Not determined/);
  assert.match(C.dispositionWording('APPLICABLE_RECORDED', 'VOLUNTARY_RISK_FRAMEWORK'), /not a legal obligation/);
  assert.match(C.dispositionWording('APPLICABLE_RECORDED', 'BINDING_LEGISLATION'), /not a legal determination/);
  assert.equal(C.dispositionWording('NOT_ASSESSED', 'BINDING_LEGISLATION'), 'Not assessed');
  assert.equal(C.applicableOffered({ referenceState: 'SUPERSEDED_REFERENCE' }, { classification: 'VOLUNTARY_RISK_FRAMEWORK', documentStatus: 'CURRENT_REFERENCE' }), false);
  assert.equal(C.applicableOffered({ referenceState: 'CURRENT_REFERENCE' }, { classification: 'PROPOSAL_WITHDRAWN_OR_SUPERSEDED', documentStatus: 'HISTORICAL_PROPOSAL_NOT_ENACTED' }), false);
  assert.equal(C.applicableOffered({ referenceState: 'CURRENT_REFERENCE' }, { classification: 'VOLUNTARY_RISK_FRAMEWORK', documentStatus: 'CURRENT_REFERENCE' }), true);
  assert.equal(C.statusTone('MAPPED'), 'ok'); assert.equal(C.statusTone('UNMAPPED'), 'bad'); assert.equal(C.statusTone('APPLICABILITY_UNDETERMINED'), 'muted');
  for (const note of [C.BOUNDARY_NOTE, C.APPLICABILITY_NOTE, C.COVERAGE_NOTE, C.SOURCE_NOTE, C.COMPARISON_NOTE, C.OBSERVATIONAL_NOTE]) assert.doesNotMatch(note, /\bis compliant\b|\bcertified\b|\bguarantee/i);
});

test('export download: attachment with a matching exact-byte SHA-256 only', async () => {
  const body = '﻿EXPORT,prasastek.regulatory-crosswalk-export/1\r\n';
  const bytes = Buffer.from(body, 'utf8');
  const digest = createHash('sha256').update(bytes).digest('hex');
  const res = (/** @type {Record<string, string>} */ h, status = 200) => async () => new Response(bytes, { status, headers: h });
  const good = await C.downloadRcwExport('/x', { fetch: /** @type {any} */ (res({ 'content-disposition': 'attachment; filename="rcw.csv"', 'x-regulatory-crosswalk-export-sha256': digest, 'content-type': 'text/csv; charset=utf-8' })), apiBaseUrl: '' });
  assert.equal(good.ok, true); assert.equal(good.ok && good.fileName, 'rcw.csv'); assert.equal(good.ok && good.mediaType, 'text/csv');
  const mismatch = await C.downloadRcwExport('/x', { fetch: /** @type {any} */ (res({ 'content-disposition': 'attachment; filename="rcw.csv"', 'x-regulatory-crosswalk-export-sha256': 'a'.repeat(64) })), apiBaseUrl: '' });
  assert.equal(mismatch.ok, false);
  const inline = await C.downloadRcwExport('/x', { fetch: /** @type {any} */ (res({ 'content-disposition': 'inline', 'x-regulatory-crosswalk-export-sha256': digest })), apiBaseUrl: '' });
  assert.equal(inline.ok, false);
  const down = await C.downloadRcwExport('/x', { fetch: /** @type {any} */ (async () => { throw new Error('offline'); }), apiBaseUrl: '' });
  assert.equal(down.ok, false);
});
