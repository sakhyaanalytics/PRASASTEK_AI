// QUICKWIN-24 — incident client helpers: label maps pinned to the server enums, paths, response validation (forged
// platform confirmations, serious-incident / deadline / causality / execution fields, verified identities, severity
// without rationale, closed incidents without closure facts, inconsistent counts and a boundary that claims a
// determination are reported — never displayed or repaired), export download guards (attachment + exact-byte SHA-256)
// and wording. Response fixtures were captured from the real local server (synthetic systems; identifiers and times
// normalised).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as C from '../src/incidentManagementClient.mjs';
import { INC_SETTINGS, LINK_STATES, EVIDENCE_BASIS_STATES, REVISION_EVENTS } from '../server/contracts/incidentManagementContract.mjs';
import { TIMELINE_EVENTS } from '../server/adapters/sqliteIncidentManagementOps.mjs';
import { INCIDENT_RULE_IDS } from '../server/contracts/governanceAlertContract.mjs';

const FIX = JSON.parse(fs.readFileSync(new URL('./fixtures/incidentManagementResponses.json', import.meta.url), 'utf8'));
const SYS = 'AIS-0000000000A1', AFF = 'AIS-0000000000B2';
const ok = (/** @type {unknown} */ data, status = 200) => ({ ok: true, kind: 'success', status, data });
const http = (/** @type {number} */ status, /** @type {unknown} */ data) => ({ ok: false, kind: 'http', status, data });
const INC = FIX.detail.incident.incidentId;
const detail = () => structuredClone(FIX.detail);

test('every label map equals the server enumeration (no drift, nothing invented)', () => {
  const pairs = { categories: 'CATEGORY_LABELS', detectionSources: 'DETECTION_LABELS', classifications: 'CLASSIFICATION_LABELS', severities: 'SEVERITY_LABELS', severityBasisKeys: 'SEVERITY_BASIS_LABELS',
    statuses: 'STATUS_LABELS', investigationStatuses: 'INVESTIGATION_LABELS', closureDispositions: 'CLOSURE_DISPOSITION_LABELS', openActionDispositions: 'OPEN_ACTION_DISPOSITION_LABELS',
    linkRelationships: 'RELATIONSHIP_LABELS', actionTypes: 'ACTION_TYPE_LABELS', actionStatuses: 'ACTION_STATUS_LABELS', reportingDispositions: 'REPORTING_DISPOSITION_LABELS',
    notificationStatuses: 'NOTIFICATION_LABELS', operatorRoles: 'OPERATOR_ROLE_LABELS', rootCauseStates: 'ROOT_CAUSE_LABELS' };
  const C2 = /** @type {Record<string, Record<string, string>>} */ (/** @type {unknown} */ (C));
  for (const [k, v] of Object.entries(pairs)) assert.deepEqual(Object.keys(C2[v]).sort(), [.../** @type {string[]} */ (/** @type {any} */ (INC_SETTINGS)[k])].sort(), `${v} ↔ ${k}`);
  assert.deepEqual(Object.keys(C.SOURCE_TYPE_LABELS).sort(), Object.keys(INC_SETTINGS.sourceTypes).sort());
  assert.deepEqual(Object.keys(C.EVENT_LABELS).sort(), [...new Set([...TIMELINE_EVENTS, ...REVISION_EVENTS])].sort(), 'timeline and revision events');
  assert.deepEqual(Object.keys(C.LINK_STATE_LABELS).sort(), [...LINK_STATES].sort());
  assert.deepEqual(Object.keys(C.EVIDENCE_BASIS_LABELS).sort(), [...EVIDENCE_BASIS_STATES].sort());
  assert.deepEqual(Object.keys(C.ROLE_LABELS).sort(), ['AFFECTED', 'PRIMARY']);
  assert.deepEqual(Object.keys(C.RULE_TEXT), [...INCIDENT_RULE_IDS]);
  assert.equal(C.labelOf(C.STATUS_LABELS, 'UNKNOWN_X'), 'UNKNOWN_X'); assert.equal(C.labelOf(C.STATUS_LABELS, null), '—');
  for (const l of Object.values(C.CLASSIFICATION_LABELS)) assert.doesNotMatch(l, /^Confirmed$/i, 'a recorded confirmation is never labelled as a plain confirmation');
});

test('paths encode identifiers and never leave the registry API', () => {
  assert.equal(C.incPath(SYS), `/registry/systems/${SYS}/incidents`);
  assert.equal(C.incPath(SYS, INC), `/registry/systems/${SYS}/incidents/${INC}`);
  assert.equal(C.incPath(SYS, INC, 'actions', 'INA-0000000000000001'), `/registry/systems/${SYS}/incidents/${INC}/actions/INA-0000000000000001`);
  assert.equal(C.incPath('a/b', '../x', 'export'), '/registry/systems/a%2Fb/incidents/..%2Fx/export');
});

test('real list, detail, timeline, candidates and save responses are accepted; other systems / incidents are refused', () => {
  const list = C.classifyIncListOutcome(ok(FIX.list), SYS);
  assert.equal(list.ok, true); assert.equal(list.ok && list.result.incidents[0].role, 'PRIMARY');
  assert.equal(C.classifyIncListOutcome(ok(FIX.list), AFF).ok, false, 'another system’s list is refused');
  const d = C.classifyIncDetailOutcome(ok(FIX.detail), INC);
  assert.equal(d.ok, true); assert.equal(d.ok && d.result.incident.status, 'CLOSED');
  assert.equal(C.classifyIncDetailOutcome(ok(FIX.detail), 'INC-0000000000000000').ok, false);
  const aff = C.classifyIncDetailOutcome(ok(FIX.affectedDetail), INC);
  assert.equal(aff.ok, true); assert.equal(aff.ok && aff.result.role, 'AFFECTED'); assert.deepEqual(aff.ok && aff.result.allowedTransitions, []);
  assert.equal(C.classifyIncTimelineOutcome(ok(FIX.timeline), INC).ok, true);
  assert.equal(C.classifyIncCandidatesOutcome(ok(FIX.candidates)).ok, true);
  const save = C.classifyIncSaveOutcome(ok(FIX.save));
  assert.equal(save.ok, true); assert.equal(save.ok && save.result.detail?.incident.status, 'CLOSED');
  assert.equal(C.classifyIncSaveOutcome(ok({ ...FIX.save, detail: null })).ok, true, 'a save whose detail could not be read is still reported as saved');
  assert.equal(Object.hasOwn(FIX.save.detail, 'boundary'), false, 'the embedded detail is checked under the save response boundary');
  assert.equal(C.classifyIncSaveOutcome(ok({ ...FIX.save, boundary: { ...FIX.save.boundary, seriousIncidentDetermination: 'PERFORMED' } })).ok, false);
  const forged = structuredClone(FIX.save); forged.detail.actions[0].execution = 'EXECUTED';
  assert.equal(C.classifyIncSaveOutcome(ok(forged)).ok, false, 'a forged embedded detail is refused');
});

test('forged or inconsistent records are refused, never displayed or repaired', () => {
  /** @param {(d: any) => void} mutate @param {string} why */
  const refuse = (mutate, why) => { const d = detail(); mutate(d); assert.equal(C.classifyIncDetailOutcome(ok(d), INC).ok, false, why); };
  refuse((d) => { d.incident.confirmedByPlatform = true; }, 'platform confirmation');
  refuse((d) => { d.incident.incidentConfirmation = 'PERFORMED'; }, 'confirmation performed');
  refuse((d) => { d.incident.seriousIncident = true; }, 'serious incident determination');
  refuse((d) => { d.incident.reportingDeadline = '2026-12-10'; }, 'deadline');
  refuse((d) => { d.incident.reporterVerification = 'VERIFIED'; }, 'verified reporter');
  refuse((d) => { d.incident.severityRationale = null; }, 'determined severity without rationale');
  refuse((d) => { d.incident.unresolvedAtClosure = null; }, 'closed without unresolved items');
  refuse((d) => { d.incident.status = 'RESOLVED'; }, 'unknown status');
  refuse((d) => { d.history.pop(); }, 'history shorter than the revision count');
  refuse((d) => { d.links[0].causalityInference = 'PERFORMED'; }, 'causality inferred from a link');
  refuse((d) => { d.links[0].causedBy = 'supplier'; }, 'causedBy');
  refuse((d) => { const l = d.links.find((/** @type {any} */ x) => x.relationship === 'RECORDED_CAUSAL_FINDING'); l.evidenceBasis = null; }, 'causal finding without basis');
  refuse((d) => { d.actions[0].execution = 'EXECUTED'; }, 'executed action');
  refuse((d) => { d.actions[0].executed = true; }, 'executed flag');
  refuse((d) => { d.actions[0].completionVerification = 'VALIDATED'; }, 'validated completion');
  refuse((d) => { d.reportingReviews[0].legalDetermination = 'PERFORMED'; }, 'legal determination');
  refuse((d) => { d.reportingReviews[0].notificationSubmittedByPlatform = true; }, 'platform notification');
  refuse((d) => { d.postIncidentReviews[0].causalityInference = 'PERFORMED'; }, 'post review causality');
  refuse((d) => { d.boundary.seriousIncidentDetermination = 'PERFORMED'; }, 'boundary determination');
  refuse((d) => { d.boundary.technicalActionExecution = 'PERFORMED'; }, 'boundary execution');
  refuse((d) => { d.role = 'AFFECTED'; }, 'affected role with write transitions');
  const list = structuredClone(FIX.list);
  list.overview.denominator += 1;
  assert.equal(C.classifyIncListOutcome(ok(list), SYS).ok, false, 'counts that do not add up to the denominator');
  const tl = structuredClone(FIX.timeline);
  tl.events.reverse();
  assert.equal(C.classifyIncTimelineOutcome(ok(tl), INC).ok, false, 'timeline out of order');
  for (const bad of [null, [], 'x', {}]) assert.equal(C.classifyIncDetailOutcome(ok(bad), INC).ok, false);
});

test('refusals keep the server message, code, field errors and unmet prerequisites; network / parse failures are explicit', () => {
  const r = C.classifyIncSaveOutcome(http(409, FIX.refusal));
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.code, 'AI_INCIDENT_INCIDENT_CLOSED'); assert.match(r.message, /closed and kept read-only/); }
  const u = C.classifyIncSaveOutcome(http(409, { error: 'Not yet', code: 'AI_INCIDENT_CLOSURE_PREREQUISITES', unmet: [{ key: 'postIncidentReview', message: 'Record a post-incident review before closing.' }] }));
  assert.deepEqual(!u.ok && u.unmet, ['Record a post-incident review before closing.']);
  const f = C.classifyIncSaveOutcome(http(400, { error: 'Invalid', code: 'AI_INCIDENT_INVALID_INPUT', fieldErrors: { title: 'Too short' } }));
  assert.deepEqual(!f.ok && f.fieldErrors, { title: 'Too short' });
  assert.match(C.failureMessage({ ok: false, kind: 'network', status: 0, data: null }, 'the incident'), /could not be reached/);
  assert.match(C.failureMessage({ ok: false, kind: 'parse', status: 200, data: null }, 'the incident'), /could not be read/);
});

test('export download: attachment + exact-byte SHA-256 required; mismatches and refusals are never saved', async () => {
  const body = Buffer.from('﻿"record_type"\r\n"incident"\r\n', 'utf8');
  const digest = createHash('sha256').update(body).digest('hex');
  const res = (/** @type {Record<string, string>} */ headers, status = 200, b = body) => async () => new Response(b, { status, headers });
  const good = await C.downloadIncExport('/x', { fetch: /** @type {any} */ (res({ 'Content-Disposition': 'attachment; filename="incident.csv"', 'X-Incident-Export-Sha256': digest, 'Content-Type': 'text/csv; charset=utf-8' })), apiBaseUrl: '' });
  assert.equal(good.ok, true);
  if (good.ok) { assert.equal(good.fileName, 'incident.csv'); assert.equal(good.mediaType, 'text/csv'); assert.equal(good.digestChecked, true); assert.equal(Buffer.from(good.bytes).length, body.length, 'the byte-order mark is kept'); }
  assert.equal((await C.downloadIncExport('/x', { fetch: /** @type {any} */ (res({ 'Content-Disposition': 'attachment; filename="incident.csv"', 'X-Incident-Export-Sha256': '0'.repeat(64) })) })).ok, false, 'digest mismatch');
  assert.equal((await C.downloadIncExport('/x', { fetch: /** @type {any} */ (res({ 'Content-Disposition': 'inline', 'X-Incident-Export-Sha256': digest })) })).ok, false, 'not an attachment');
  assert.equal((await C.downloadIncExport('/x', { fetch: /** @type {any} */ (res({ 'Content-Disposition': 'attachment; filename="a.csv"' })) })).ok, false, 'no digest');
  const refused = await C.downloadIncExport('/x', { fetch: /** @type {any} */ (res({ 'Content-Type': 'application/json' }, 413, Buffer.from(JSON.stringify({ error: 'Too large export' })))) });
  assert.deepEqual(refused, { ok: false, message: 'Too large export' });
  assert.equal((await C.downloadIncExport('/x', { fetch: /** @type {any} */ (async () => { throw new Error('offline'); }) })).ok, false);
});

test('wording: counts with denominators, tones, transitions; notes state what is never done', () => {
  assert.equal(C.ofText(2, 5, 'incident records'), '2 of 5 incident records');
  assert.equal(C.severityTone('CRITICAL'), 'bad'); assert.equal(C.severityTone('UNDETERMINED'), 'muted');
  assert.equal(C.statusTone('REPORTED'), 'warn'); assert.equal(C.statusTone('CLOSED'), 'muted');
  assert.equal(C.transitionWording('CLOSED', 'INVESTIGATING'), 'Reopen (back to investigating)');
  assert.equal(C.transitionWording('RECOVERING', 'TRIAGED'), 'Re-triage (back to triaged)');
  assert.match(C.transitionWording('REPORTED', 'TRIAGED'), /^Mark as /);
  const notes = [C.BOUNDARY_NOTE, C.SEVERITY_NOTE, C.LINK_NOTE, C.ACTION_NOTE, C.REPORTING_NOTE, C.CLOSURE_NOTE, C.COUNT_NOTE].join(' ');
  assert.doesNotMatch(notes, /\b(certified|compliant|guaranteed|tamper-proof audit)\b/i);
  assert.match(C.ACTION_NOTE, /execut/i); assert.match(C.REPORTING_NOTE, /deadline|notif/i); assert.match(C.CLOSURE_NOTE, /alert/i);
});
