import type { ApiOutcome } from './apiClient.d.mts';
import type { AssessmentContext, LatestAssessment } from './controlMappingClient.d.mts';

export type EvidenceStatus = 'SUBMITTED' | 'SUPERSEDED' | 'WITHDRAWN';
export type IntegrityResult = 'MATCHED' | 'MISMATCH' | 'ARTIFACT_MISSING';
export type EvidenceEventType = 'SUBMITTED' | 'WITHDRAWN' | 'SUPERSEDED' | 'INTEGRITY_CHECKED';
export interface IntegritySummary { eventId: string; result: IntegrityResult; checkedAt: string }
export interface MappingLink { mappingId: string; controlId: string; mappingRevision: number }
export interface EvidenceRecord {
  evidenceId: string; systemId: string; title: string; description: string | null; category: string; fileName: string; mediaType: string;
  sizeBytes: number; sha256: string; controlMapping: MappingLink | null; assessmentContext: AssessmentContext | null; status: EvidenceStatus;
  statusReason: string | null; statusChangedAt: string | null; supersededByEvidenceId: string | null; submittedAt: string; revision: number;
  source: 'LOCAL_USER_SUBMISSION'; submittedBy: null; actorVerification: 'unverified'; latestIntegrityCheck: IntegritySummary | null; validationStatus: 'NOT_VALIDATED';
}
export interface EvidenceLimits { maxFileBytes: number; fileTypes: Array<{ mediaType: string; extensions: string[]; label: string }>; malwareScanning: boolean; contentValidation: boolean }
export interface EvidenceListResponse {
  systemId: string; system: { id: string; name: string; lifecycleStage: string }; latestAssessment: LatestAssessment; records: EvidenceRecord[]; total: number;
  limits: EvidenceLimits; provenance: { limitations: string }; integrity: { unreadableRecords: number };
}
export interface EvidenceEvent {
  eventId: string; evidenceId: string; systemId: string; eventType: EvidenceEventType; previousStatus: EvidenceStatus | null; newStatus: EvidenceStatus | null;
  reason: string | null; supersededByEvidenceId: string | null; integrityResult: IntegrityResult | null; computedSha256: string | null; recordedAt: string;
  resultingRevision: number; recordedBy: null; actorVerification: 'unverified';
}
export interface EvidenceHistoryResponse {
  systemId: string; record: EvidenceRecord; latestAssessment: LatestAssessment; events: EvidenceEvent[];
  page: { limit: number; returned: number; total: number }; integrity: { unreadableRecords: number };
}
export interface IntegrityCheck {
  evidenceId: string; result: IntegrityResult; recordedSha256: string; computedSha256: string | null; recordedSizeBytes: number;
  actualSizeBytes: number | null; checkedAt: string; meaning: string;
}
export interface EvidenceSummary {
  systemId: string; total: number; submitted: number; superseded: number; withdrawn: number; linkedToMappings: number; controlsWithEvidence: number;
  integrityMatched: number; integrityFailed: number; integrityNotChecked: number;
}
export interface EvidenceStatusResponse { statuses: EvidenceSummary[]; integrity: { unreadableRecords: number } }

export type ReadFailure = { ok: false; reason: 'invalid' | 'network' | 'not-found' | 'unavailable' | 'forbidden' | 'rejected'; message: string };
type WriteReason = 'invalid' | 'invalid-input' | 'network' | 'too-large' | 'unsupported' | 'stale' | 'unsupported-system' | 'conflict' | 'forbidden' | 'not-found' | 'unavailable' | 'rejected';
export type WriteFailure = { ok: false; reason: WriteReason; message: string; fieldErrors: Record<string, string> };
export type EvidenceSaveOutcome = { ok: true; record: EvidenceRecord; event: EvidenceEvent; replayed: boolean } | WriteFailure;
export type IntegrityOutcome = { ok: true; record: EvidenceRecord; integrity: IntegrityCheck; replayed: boolean } | WriteFailure;
export type DownloadOutcome =
  | { ok: true; bytes: Uint8Array; mediaType: string; recordedSha256: string | null }
  | { ok: false; reason: 'network' | 'integrity' | 'rejected' | 'invalid'; message: string };
export interface EvidenceDraft { title: string; description: string; category: string; controlMappingId: string; assessmentEventId: string }
export interface Option { readonly value: string; readonly label: string }
export interface EvidenceCounts { total: number; submitted: number; withdrawn: number; superseded: number; linked: number; matched: number; failed: number; notChecked: number; attention: number }

export const EVIDENCE_STATUS_PATH: string;
export function evidencePath(systemId: string): string;
export function evidenceItemPath(systemId: string, evidenceId: string): string;
export function evidenceHistoryPath(systemId: string, evidenceId: string): string;
export function evidenceDownloadPath(systemId: string, evidenceId: string): string;
export function integrityCheckPath(systemId: string, evidenceId: string): string;
export const MAX_FILE_BYTES: number;
export const TEXT_LIMITS: { readonly titleMin: number; readonly titleMax: number; readonly descriptionMax: number; readonly reasonMin: number; readonly reasonMax: number };
export const FILE_TYPES: ReadonlyArray<{ readonly mediaType: string; readonly extensions: readonly string[]; readonly label: string }>;
export const ACCEPT_ATTRIBUTE: string;
export const SUPPORTED_TYPES_TEXT: string;
export const CATEGORY_OPTIONS: readonly Option[];
export function categoryLabel(value: string): string;
export const STATUS_LABELS: Readonly<Record<EvidenceStatus, string>>;
export function statusLabel(value: string): string;
export const INTEGRITY_LABELS: Readonly<Record<IntegrityResult, string>>;
export const INTEGRITY_NOT_CHECKED: string;
export function integrityLabel(check: { result: string } | null): string;
export const INTEGRITY_EXPLANATION: string;
export const VALIDATION_LABEL: string;
export const EVENT_LABELS: Readonly<Record<EvidenceEventType, string>>;
export function isEvidenceRecord(value: unknown, systemId: string): value is EvidenceRecord;
export function isEvidenceListResponse(value: unknown, systemId: string): value is EvidenceListResponse;
export function isEvidenceEvent(value: unknown, systemId: string, evidenceId: string): value is EvidenceEvent;
export function isEvidenceHistoryResponse(value: unknown, systemId: string, evidenceId: string): value is EvidenceHistoryResponse;
export function isIntegrityResponse(value: unknown, systemId: string, evidenceId: string): boolean;
export function isEvidenceStatusResponse(value: unknown): value is EvidenceStatusResponse;
export function classifyEvidenceListOutcome(outcome: ApiOutcome<unknown>, systemId: string): { ok: true; result: EvidenceListResponse } | ReadFailure;
export function classifyEvidenceHistoryOutcome(outcome: ApiOutcome<unknown>, systemId: string, evidenceId: string): { ok: true; result: EvidenceHistoryResponse } | ReadFailure;
export function classifyEvidenceStatusOutcome(outcome: ApiOutcome<unknown>): { ok: true; result: EvidenceStatusResponse } | ReadFailure;
export function classifyEvidenceSaveOutcome(outcome: ApiOutcome<unknown>, systemId: string): EvidenceSaveOutcome;
export function classifyIntegrityOutcome(outcome: ApiOutcome<unknown>, systemId: string, evidenceId: string): IntegrityOutcome;
export function mediaTypeForFileName(fileName: string): string | null;
export function formatBytes(n: number): string;
export function validateEvidenceDraft(draft: { title: string; description: string; category: string }, file: { name: string; size: number } | null): Record<string, string>;
export function validateLifecycleDraft(status: string, reason: string, supersededBy?: string): Record<string, string>;
export function bytesToBase64(bytes: Uint8Array): string;
export function sha256Hex(bytes: Uint8Array): Promise<string | null>;
export function toSubmitRequest(draft: EvidenceDraft, file: { fileName: string; mediaType: string; contentBase64: string }, submissionKey: string): Record<string, unknown>;
export function downloadEvidence(path: string, deps?: { fetch?: typeof fetch; apiBaseUrl?: string }): Promise<DownloadOutcome>;
export function evidenceCounts(records: EvidenceRecord[], reviewRequiredMappings?: Set<string>): EvidenceCounts;
export function evidenceByMapping(records: EvidenceRecord[]): Map<string, number>;
