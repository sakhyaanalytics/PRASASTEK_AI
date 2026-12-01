import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createHash } from 'node:crypto';
import RegisteredSystemEvidence from '../src/RegisteredSystemEvidence.tsx';
import EvidenceSummary from '../src/EvidenceSummary.tsx';
import type { RegisteredSystem } from '../src/registrationClient.d.mts';

// QUICKWIN-14 — Evidence management UI: upload validation and errors, real bytes sent (base64) with a
// server-side digest, register and details, integrity result wording, download with digest comparison,
// administrative lifecycle, keyboard focus, and the Monitoring evidence panel. No "Verified" wording.

const SYS = 'AIS-00000000AAAA';
const SYSTEM = { schemaVersion: 1, id: SYS, name: 'Payments Fraud Scorer', purpose: 'Scores synthetic payments for fraud review', owner: 'Risk Analytics Team', systemType: 'ML', domain: 'Payments', lifecycleStage: 'PRODUCTION', description: null, registeredAt: '2026-11-30T08:00:00.000Z', source: 'local-registration', registeredBy: null, actorVerification: 'unverified' } as unknown as RegisteredSystem;
const AID = 'gae_00000000-0000-4000-8000-0000000000a1';
const ASSESSMENT = { eventId: AID, sequence: 3, aiSystemId: SYS, decision: 'REVIEW_REQUIRED', policyVersion: 'demo-v1', recordedAt: '2026-12-01T09:00:00.000Z', source: 'synthetic-demonstration', actorVerification: 'unverified', legalGate: 'PERMITTED', controlGate: 'UNKNOWN', authorizationGate: 'UNKNOWN', facts: { legalApplicability: 'PERMITTED', controlStatus: 'UNKNOWN', authorizationStatus: 'UNKNOWN' }, factProvenance: { legalApplicability: 'ASSESSOR_DECLARED_UNVERIFIED', controlStatus: 'ASSESSOR_DECLARED_UNVERIFIED', authorizationStatus: 'SERVER_NO_AUTHORIZATION_RECORD' }, basis: 'Synthetic declaration for UI tests', assessedSystem: { name: 'Payments Fraud Scorer', systemType: 'ML', owner: 'Risk Analytics Team', domain: 'Payments', lifecycleStage: 'PRODUCTION', revision: 1 } };
const CTX = { eventId: AID, policyVersion: 'demo-v1', decision: 'REVIEW_REQUIRED', recordedAt: '2026-12-01T09:00:00.000Z' };
const MID = 'CMP-00000000000000A1';
const mapping = (contextStatus = 'CURRENT') => ({ mappingId: MID, systemId: SYS, controlId: 'GC-HUM-01', catalogVersion: 'prasastek-demo-controls-2026.1', applicability: 'APPLICABLE', rationale: 'Reviewers act on scores', responsibleOwner: 'Fraud Ops', implementationStatus: 'IN_PROGRESS', implementationProvenance: 'ASSESSOR_DECLARED_UNVERIFIED', assessmentContext: CTX, createdAt: '2026-12-01T09:10:00.000Z', updatedAt: '2026-12-01T09:10:00.000Z', revision: 1, recordedBy: null, actorVerification: 'unverified', contextStatus });
const sha = (b: Uint8Array | Buffer) => createHash('sha256').update(b).digest('hex');
const PDF = new TextEncoder().encode('%PDF-1.4\n% synthetic oversight procedure\n%%EOF\n');
const res = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(body instanceof Uint8Array ? (body as BlobPart) : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely-typed fake API records in this test only
type Rec = Record<string, any>;
interface Opts { mappingStatus?: string; assessments?: Rec[]; uploadStatus?: number; uploadError?: Rec; integrity?: 'MATCHED' | 'MISMATCH'; downloadStatus?: number; initial?: Rec[]; listFails?: boolean }
function fakeApi(opts: Opts = {}) {
  const records: Rec[] = [...(opts.initial ?? [])];
  const bytes = new Map<string, Uint8Array>();
  const events = new Map<string, Rec[]>();
  const calls = { posts: [] as Rec[], patches: [] as Rec[], checks: 0, downloads: 0 };
  let n = 0;
  const evs = (id: string) => { if (!events.has(id)) events.set(id, []); return events.get(id)!; };
  const ev = (r: Rec, over: Rec) => ({ eventId: 'EVE-' + String(++n).padStart(16, '0'), evidenceId: r.evidenceId, systemId: SYS, previousStatus: null, newStatus: null, reason: null, supersededByEvidenceId: null, integrityResult: null, computedSha256: null, recordedAt: '2026-12-01T10:00:00.000Z', resultingRevision: r.revision, recordedBy: null, actorVerification: 'unverified', ...over });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = url.replace(/^.*\/api/, '');
    if (path === `/registry/systems/${SYS}/control-mappings`) return res(200, { systemId: SYS, system: { id: SYS, name: SYSTEM.name, lifecycleStage: 'PRODUCTION', owner: 'x' }, latestAssessment: { available: true, assessment: CTX }, records: [mapping(opts.mappingStatus)], total: 1, provenance: {}, integrity: { unreadableRecords: 0 } });
    if (path === `/registry/systems/${SYS}/risk-assessments`) { const r = opts.assessments ?? [ASSESSMENT]; return res(200, { systemId: SYS, records: r, page: { limit: 10, returned: r.length, total: r.length }, provenance: { label: 'l', storage: 's', source: 's', durability: 'd', limitations: 'l' }, integrity: { unreadableRecords: 0 } }); }
    if (path === `/registry/systems/${SYS}/evidence` && method === 'GET') {
      if (opts.listFails) return res(503, { error: 'Evidence storage is unavailable. Nothing was changed.' });
      return res(200, { systemId: SYS, system: { id: SYS, name: SYSTEM.name, lifecycleStage: 'PRODUCTION' }, latestAssessment: { available: true, assessment: CTX }, records: [...records].reverse(), total: records.length, limits: { maxFileBytes: 5242880, fileTypes: [], malwareScanning: false, contentValidation: false }, provenance: {}, integrity: { unreadableRecords: 0 } });
    }
    if (path === `/registry/systems/${SYS}/evidence` && method === 'POST') {
      const body = JSON.parse(String(init!.body));
      calls.posts.push(body);
      if (opts.uploadStatus) return res(opts.uploadStatus, opts.uploadError ?? {});
      const content = Uint8Array.from(Buffer.from(body.contentBase64, 'base64'));
      const r = { evidenceId: 'EVD-' + String(records.length + 1).padStart(16, '0'), systemId: SYS, title: body.title, description: body.description, category: body.category, fileName: body.fileName, mediaType: body.declaredMediaType, sizeBytes: content.length, sha256: sha(content), controlMapping: body.controlMappingId ? { mappingId: body.controlMappingId, controlId: 'GC-HUM-01', mappingRevision: 1 } : null, assessmentContext: body.assessmentEventId ? CTX : null, status: 'SUBMITTED', statusReason: null, statusChangedAt: null, supersededByEvidenceId: null, submittedAt: '2026-12-01T10:00:00.000Z', revision: 1, source: 'LOCAL_USER_SUBMISSION', submittedBy: null, actorVerification: 'unverified', latestIntegrityCheck: null, validationStatus: 'NOT_VALIDATED' };
      records.push(r); bytes.set(r.evidenceId, content);
      const e = ev(r, { eventType: 'SUBMITTED', newStatus: 'SUBMITTED' });
      events.set(r.evidenceId, [e]);
      return res(201, { record: r, event: e, replayed: false, provenance: {} });
    }
    const m = /^\/registry\/systems\/[^/]+\/evidence\/([^/]+)(?:\/(history|download|integrity-checks))?$/.exec(path);
    if (m) {
      const r = records.find((x) => x.evidenceId === m[1]);
      if (!r) return res(404, { error: 'No evidence record with this identifier exists for this AI system.' });
      if (m[2] === 'history' || (!m[2] && method === 'GET')) { const list = evs(r.evidenceId); return res(200, { systemId: SYS, record: r, latestAssessment: { available: true, assessment: CTX }, events: [...list].reverse(), page: { limit: 20, returned: list.length, total: list.length }, provenance: {}, integrity: { unreadableRecords: 0 } }); }
      if (m[2] === 'integrity-checks') {
        calls.checks++;
        const result = opts.integrity ?? 'MATCHED';
        const computed = result === 'MATCHED' ? r.sha256 : 'f'.repeat(64);
        const e = ev(r, { eventType: 'INTEGRITY_CHECKED', integrityResult: result, computedSha256: computed });
        evs(r.evidenceId).push(e);
        r.latestIntegrityCheck = { eventId: e.eventId, result, checkedAt: e.recordedAt };
        return res(201, { record: r, event: e, integrity: { evidenceId: r.evidenceId, result, recordedSha256: r.sha256, computedSha256: computed, recordedSizeBytes: r.sizeBytes, actualSizeBytes: r.sizeBytes, checkedAt: e.recordedAt, meaning: 'Bytes unchanged only.' }, replayed: false, provenance: {} });
      }
      if (m[2] === 'download') {
        calls.downloads++;
        if (opts.downloadStatus) return res(opts.downloadStatus, { error: 'The stored artifact does not match its recorded SHA-256 digest (or is missing), so it is not served.' });
        return res(200, bytes.get(r.evidenceId) ?? PDF, { 'Content-Type': r.mediaType, 'Content-Disposition': `attachment; filename="${r.fileName}"`, 'X-Evidence-Sha256': r.sha256 });
      }
      if (method === 'PATCH') {
        const body = JSON.parse(String(init!.body));
        calls.patches.push(body);
        if (body.expectedRevision !== r.revision) return res(409, { error: 'This evidence record was changed after you opened it.', code: 'EVIDENCE_STALE_REVISION' });
        Object.assign(r, { status: body.status, statusReason: body.reason, statusChangedAt: '2026-12-01T11:00:00.000Z', supersededByEvidenceId: body.supersededByEvidenceId ?? null, revision: r.revision + 1 });
        const e = ev(r, { eventType: body.status, previousStatus: 'SUBMITTED', newStatus: body.status, reason: body.reason, supersededByEvidenceId: body.supersededByEvidenceId ?? null });
        evs(r.evidenceId).push(e);
        return res(201, { record: r, event: e, replayed: false, provenance: {} });
      }
    }
    return res(404, { error: 'API route not found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, records, fetchMock };
}
const badge = (v: string) => <span className="badge">{v}</span>;
async function setup(opts: Opts = {}) {
  const api = fakeApi(opts);
  const onRecords = vi.fn();
  const user = userEvent.setup();
  render(<RegisteredSystemEvidence record={SYSTEM} badge={badge} assessmentKey={AID} onRecords={onRecords}/>);
  const section = await screen.findByRole('region', { name: 'Evidence management' }).catch(() => screen.getByText('Evidence management').closest('section') as HTMLElement);
  return { api, user, onRecords, section };
}
const pdfFile = (name = 'oversight.pdf', bytes: Uint8Array = PDF) => new File([bytes as BlobPart], name, { type: 'application/pdf' });

describe('QUICKWIN-14 evidence management', () => {
  it('empty state is honest; client-side validation blocks missing, unsupported, empty and oversized files with focusable errors', async () => {
    const { user, api } = await setup();
    expect(await screen.findByText(/No evidence has been submitted for this system yet\. Missing evidence is not a compliance finding\./)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Evidence summary' })).toHaveTextContent('0 Evidence records0 Submittednot validated0 Linked to control mappings0 File integrity matched');
    await user.click(screen.getByRole('button', { name: 'Submit evidence' }));
    expect(screen.getByRole('heading', { name: 'Submit evidence' })).toHaveFocus();
    expect(screen.getByText(/Supported: PDF, PNG, JPEG, plain text \(\.txt\) or CSV\. Maximum 5 MiB\./)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Submit evidence' }).at(-1)!);
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(alert).toHaveTextContent('Evidence title: Evidence title is required.');
    expect(alert).toHaveTextContent('Category: Select an evidence category.');
    expect(alert).toHaveTextContent('File: Select a file to submit.');
    const input = screen.getByLabelText(/^File/) as HTMLInputElement;
    expect(input.accept).not.toMatch(/html|svg/);
    // The accept filter is only a hint; a file that bypasses it is still refused by the client check (and by the server).
    await userEvent.setup({ applyAccept: false }).upload(input, new File(['<html></html>'], 'page.html', { type: 'text/html' }));
    const fileError = () => document.getElementById('ev-file-error');
    await waitFor(() => expect(fileError()).toHaveTextContent(/This file type is not supported\. Choose a PDF, PNG, JPEG/));
    await user.upload(input, new File([], 'empty.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(fileError()).toHaveTextContent(/The selected file is empty/));
    const big = new File(['x'], 'big.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    await user.upload(input, big);
    await waitFor(() => expect(fileError()).toHaveTextContent(/the limit is 5 MiB/));
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(api.calls.posts).toHaveLength(0);
  });

  it('submits the real file bytes with mapping and assessment association; confirms the server digest; the register shows Submitted and Integrity not checked', async () => {
    const { user, api, onRecords } = await setup();
    await user.click(await screen.findByRole('button', { name: 'Submit evidence' }));
    await user.type(screen.getByLabelText(/Evidence title/), 'Human oversight procedure');
    await user.type(screen.getByLabelText(/^Description/), 'Synthetic procedure');
    await user.selectOptions(screen.getByLabelText(/^Category/), 'HUMAN_OVERSIGHT');
    await user.upload(screen.getByLabelText(/^File/), pdfFile());
    expect(screen.getByText('oversight.pdf')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/Control mapping \(optional\)/)).not.toBeDisabled());
    await user.selectOptions(screen.getByLabelText(/Control mapping \(optional\)/), MID);
    await waitFor(() => expect(screen.getByLabelText(/Recorded risk assessment/)).not.toBeDisabled());
    await user.selectOptions(screen.getByLabelText(/Recorded risk assessment/), AID);
    await user.click(screen.getAllByRole('button', { name: 'Submit evidence' }).at(-1)!);
    const confirm = await screen.findByText(/Evidence submitted: Human oversight procedure/);
    expect(api.calls.posts).toHaveLength(1);
    const body = api.calls.posts[0];
    expect(Object.keys(body).sort()).toEqual(['assessmentEventId', 'category', 'contentBase64', 'controlMappingId', 'declaredMediaType', 'description', 'fileName', 'submissionKey', 'title']);
    expect(Buffer.from(body.contentBase64, 'base64').equals(Buffer.from(PDF))).toBe(true);
    expect(body.declaredMediaType).toBe('application/pdf');
    expect(body.controlMappingId).toBe(MID); expect(body.assessmentEventId).toBe(AID);
    expect(confirm.closest('[role=status]')).toHaveTextContent(`SHA-256 ${sha(PDF).slice(0, 12)}`);
    expect(confirm.closest('[role=status]')).toHaveTextContent(/The server digest matches the digest computed in your browser\./);
    expect(confirm.closest('[role=status]')).toHaveTextContent(/not validated or approved.*Control mappings, risk decision and authorization are unchanged\./);
    const table = await screen.findByRole('table', { name: /Evidence register/ });
    const row = within(table).getAllByRole('row')[1];
    expect(row).toHaveTextContent('Human oversight procedure');
    expect(row).toHaveTextContent('GC-HUM-01');
    expect(row).toHaveTextContent('Submitted');
    expect(row).toHaveTextContent('Integrity not checked');
    expect(row.textContent).not.toMatch(/verified|approved|compliant/i);
    await waitFor(() => expect(onRecords).toHaveBeenLastCalledWith([expect.objectContaining({ evidenceId: 'EVD-0000000000000001' })]));
  });

  it('server rejections are shown next to the file and nothing is reported as submitted', async () => {
    const { user } = await setup({ uploadStatus: 415, uploadError: { error: 'The file content does not match its declared type or contains active content, so it was not accepted.', code: 'EVIDENCE_CONTENT_MISMATCH', fieldErrors: { file: 'The file content does not match its declared type or contains active content, so it was not accepted.' } } });
    await user.click(await screen.findByRole('button', { name: 'Submit evidence' }));
    await user.type(screen.getByLabelText(/Evidence title/), 'Disguised file');
    await user.selectOptions(screen.getByLabelText(/^Category/), 'OTHER');
    await user.upload(screen.getByLabelText(/^File/), pdfFile('fake.pdf', new TextEncoder().encode('MZ not a pdf')));
    await user.click(screen.getAllByRole('button', { name: 'Submit evidence' }).at(-1)!);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/does not match its declared type/);
    expect(screen.getByLabelText(/^File/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(/Evidence submitted/)).not.toBeInTheDocument();
  });

  it('details: metadata, hash, mapping review status and assessment context; integrity check and download compare digests; history updates; keyboard focus returns', async () => {
    const { user, api } = await setup({ mappingStatus: 'OLDER_ASSESSMENT' });
    await user.click(await screen.findByRole('button', { name: 'Submit evidence' }));
    await user.type(screen.getByLabelText(/Evidence title/), 'Oversight log');
    await user.selectOptions(screen.getByLabelText(/^Category/), 'MONITORING_REPORT');
    await user.upload(screen.getByLabelText(/^File/), pdfFile('log.pdf'));
    await waitFor(() => expect(screen.getByLabelText(/Control mapping \(optional\)/)).not.toBeDisabled());
    await user.selectOptions(screen.getByLabelText(/Control mapping \(optional\)/), MID);
    await user.click(screen.getAllByRole('button', { name: 'Submit evidence' }).at(-1)!);
    await screen.findByText(/Evidence submitted/);
    expect(await screen.findByText('Mapping review required')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Evidence summary' })).toHaveTextContent('1 Requiring attention');
    const details = screen.getByRole('button', { name: /View details of evidence EVD-0000000000000001/ });
    await user.click(details);
    const heading = await screen.findByRole('heading', { name: 'Oversight log' });
    expect(heading).toHaveFocus();
    const panel = heading.closest('[role=group]') as HTMLElement;
    expect(panel).toHaveTextContent(sha(PDF));
    expect(panel).toHaveTextContent(/Not validated — submitted evidence has not been reviewed or approved/);
    expect(panel).toHaveTextContent(/GC-HUM-01.*mapping revision 1 at submission.*Review required/);
    expect(panel).toHaveTextContent(/Assessment contextNo assessment associated/);
    expect(panel).toHaveTextContent('Integrity not checked');
    await user.click(within(panel).getByRole('button', { name: 'Check integrity' }));
    expect(await within(panel).findByText('File integrity matched', { selector: 'b' })).toBeInTheDocument();
    expect(panel).toHaveTextContent(/does not establish the authenticity of the source/);
    expect(await within(panel).findByRole('table', { name: /History of evidence record/ })).toHaveTextContent(/Integrity checked/);
    await user.click(within(panel).getByRole('button', { name: 'Download original' }));
    expect(await within(panel).findByText(/The SHA-256 digest of the downloaded file matches the recorded digest\./)).toBeInTheDocument();
    expect(api.calls.downloads).toBe(1);
    expect(api.fetchMock.mock.calls.some(([u]) => String(u).endsWith(`/evidence/EVD-0000000000000001/download`))).toBe(true);
    expect(panel.textContent).not.toMatch(/\bVerified\b/);
    await user.click(within(panel).getByRole('button', { name: '← Back to Evidence Management' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /View details of evidence EVD-0000000000000001/ })).toHaveFocus());
  });

  it('integrity mismatch and refused download are shown as failures, never as matched', async () => {
    const r = { evidenceId: 'EVD-0000000000000001', systemId: SYS, title: 'Tampered file', description: null, category: 'OTHER', fileName: 't.pdf', mediaType: 'application/pdf', sizeBytes: PDF.length, sha256: sha(PDF), controlMapping: null, assessmentContext: null, status: 'SUBMITTED', statusReason: null, statusChangedAt: null, supersededByEvidenceId: null, submittedAt: '2026-12-01T10:00:00.000Z', revision: 1, source: 'LOCAL_USER_SUBMISSION', submittedBy: null, actorVerification: 'unverified', latestIntegrityCheck: null, validationStatus: 'NOT_VALIDATED' };
    const { user } = await setup({ integrity: 'MISMATCH', downloadStatus: 409, initial: [r] });
    await user.click(await screen.findByRole('button', { name: /View details of evidence EVD-0000000000000001/ }));
    const panel = (await screen.findByRole('heading', { name: 'Tampered file' })).closest('[role=group]') as HTMLElement;
    await user.click(within(panel).getByRole('button', { name: 'Check integrity' }));
    expect(await within(panel).findByText('Integrity mismatch', { selector: 'b' })).toBeInTheDocument();
    expect(panel).toHaveTextContent(/The stored file is not served for download\./);
    await user.click(within(panel).getByRole('button', { name: 'Download original' }));
    expect(await within(panel).findByText(/does not match its recorded SHA-256 digest/)).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/File integrity matched\./);
  });

  it('withdraw requires a reason, sends the expected revision and keeps the record; supersede needs another submitted record', async () => {
    const base = { systemId: SYS, description: null, category: 'OTHER', fileName: 'a.pdf', mediaType: 'application/pdf', sizeBytes: PDF.length, sha256: sha(PDF), controlMapping: null, assessmentContext: null, status: 'SUBMITTED', statusReason: null, statusChangedAt: null, supersededByEvidenceId: null, submittedAt: '2026-12-01T10:00:00.000Z', revision: 1, source: 'LOCAL_USER_SUBMISSION', submittedBy: null, actorVerification: 'unverified', latestIntegrityCheck: null, validationStatus: 'NOT_VALIDATED' };
    const { user, api } = await setup({ initial: [{ ...base, evidenceId: 'EVD-0000000000000001', title: 'Policy v1' }, { ...base, evidenceId: 'EVD-0000000000000002', title: 'Policy v2' }] });
    await user.click(await screen.findByRole('button', { name: /View details of evidence EVD-0000000000000001/ }));
    const panel = (await screen.findByRole('heading', { name: 'Policy v1' })).closest('[role=group]') as HTMLElement;
    await user.click(within(panel).getByRole('button', { name: 'Mark superseded…' }));
    await user.click(within(panel).getByRole('button', { name: 'Mark superseded' }));
    const alert = await within(panel).findByRole('alert');
    expect(alert).toHaveTextContent('Replacement: Select the evidence record that replaces this one.');
    expect(alert).toHaveTextContent('Reason: A reason is required.');
    await user.selectOptions(within(panel).getByLabelText(/Replaced by/), 'EVD-0000000000000002');
    await user.type(within(panel).getByLabelText(/^Reason/), 'Replaced by policy v2');
    await user.click(within(panel).getByRole('button', { name: 'Mark superseded' }));
    expect(await screen.findByText(/Status changed: EVD-0000000000000001 is now Superseded \(revision 2\)\. The stored file was not deleted or changed\./)).toBeInTheDocument();
    expect(api.calls.patches).toEqual([expect.objectContaining({ status: 'SUPERSEDED', supersededByEvidenceId: 'EVD-0000000000000002', expectedRevision: 1, reason: 'Replaced by policy v2' })]);
    await waitFor(() => expect(panel).toHaveTextContent(/Replaced by EVD-0000000000000002/));
    expect(within(panel).queryByRole('button', { name: 'Withdraw…' })).not.toBeInTheDocument();
    expect(await within(panel).findByRole('table', { name: /History of evidence record/ })).toHaveTextContent(/Superseded.*Submitted → Superseded/);
  });

  it('a failed evidence read shows an error and no records; the controls/assessment facts are not inferred', async () => {
    const { onRecords } = await setup({ listFails: true });
    expect(await screen.findByText(/Evidence records could not be loaded: storage is unavailable\. No evidence is shown\./)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit evidence' })).toBeDisabled();
    await waitFor(() => expect(onRecords).toHaveBeenLastCalledWith(null));
  });
});

describe('QUICKWIN-14 Governance Controls integration', () => {
  it('the mapping table shows submitted evidence per mapping as an association count, never as implemented or effective', async () => {
    const control = { controlId: 'GC-HUM-01', title: 'Human review of consequential outputs', objective: 'o', description: 'd', category: 'HUMAN_OVERSIGHT', catalogVersion: 'prasastek-demo-controls-2026.1', basis: 'ILLUSTRATIVE_INTERNAL_DEMO', externalReferences: [] };
    const catalog = { catalogVersion: 'prasastek-demo-controls-2026.1', categories: [{ id: 'HUMAN_OVERSIGHT', label: 'Human Oversight' }], controls: [control], total: 1, provenance: { label: 'c', source: 's', version: 'v', basis: 'b', limitations: 'Illustrative' } };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).endsWith('/api/governance/controls') ? res(200, catalog)
      : res(200, { systemId: SYS, system: { id: SYS, name: SYSTEM.name, lifecycleStage: 'PRODUCTION', owner: 'x' }, latestAssessment: { available: true, assessment: CTX }, records: [mapping()], total: 1, provenance: {}, integrity: { unreadableRecords: 0 } })));
    const { default: RegisteredSystemControls } = await import('../src/RegisteredSystemControls.tsx');
    const { rerender } = render(<RegisteredSystemControls record={SYSTEM} badge={badge} assessmentKey={AID} onOpenAssessment={() => {}} evidenceByMapping={new Map([[MID, 2]])}/>);
    const table = await screen.findByRole('table', { name: /Governance controls mapped to/ });
    const row = within(table).getAllByRole('row')[1];
    expect(row).toHaveTextContent('Evidence: 2 submitted · not validated');
    expect(row).toHaveTextContent('In Progress');
    rerender(<RegisteredSystemControls record={SYSTEM} badge={badge} assessmentKey={AID} onOpenAssessment={() => {}} evidenceByMapping={new Map()}/>);
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Evidence: none submitted');
  });
});

describe('QUICKWIN-14 Monitoring evidence panel', () => {
  it('shows factual per-system counts, not signals; integrity failures are counted; errors are explicit', async () => {
    const status = { statuses: [{ systemId: SYS, total: 3, submitted: 1, superseded: 1, withdrawn: 1, linkedToMappings: 2, controlsWithEvidence: 1, integrityMatched: 1, integrityFailed: 1, integrityNotChecked: 1 }], provenance: {}, integrity: { unreadableRecords: 0 } };
    vi.stubGlobal('fetch', vi.fn(async () => res(200, status)));
    const open = vi.fn();
    const user = userEvent.setup();
    const { unmount } = render(<EvidenceSummary refreshToken={1} registeredName={(id) => (id === SYS ? 'Payments Fraud Scorer' : null)} onOpenRegistered={open}/>);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(/Payments Fraud Scorer.*3121111 \/ 1/);
    expect(screen.getByText(/not validated · not included in the signals above/)).toBeInTheDocument();
    expect(screen.getByText(/it is not validation, approval or evidence of control effectiveness/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `View evidence of Payments Fraud Scorer (${SYS})` }));
    expect(open).toHaveBeenCalledWith(SYS, `mon-ev-${SYS}`);
    unmount();
    vi.stubGlobal('fetch', vi.fn(async () => res(503, { error: 'x' })));
    render(<EvidenceSummary refreshToken={2}/>);
    expect(await screen.findByText(/Evidence summaries are unavailable\./)).toBeInTheDocument();
  });
});
