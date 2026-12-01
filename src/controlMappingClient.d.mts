import type { ApiOutcome } from './apiClient.d.mts';

export type Applicability = 'UNDETERMINED' | 'APPLICABLE' | 'NOT_APPLICABLE';
export type ImplementationStatus = 'NOT_EVALUATED' | 'PLANNED' | 'IN_PROGRESS' | 'IMPLEMENTED_DECLARED';
export type ContextStatus = 'CURRENT' | 'OLDER_ASSESSMENT' | 'ASSESSED_AFTER_MAPPING' | 'NOT_ASSESSED' | 'UNAVAILABLE';

export interface GovernanceControl {
  controlId: string; title: string; objective: string; description: string; category: string; catalogVersion: string;
  basis: 'ILLUSTRATIVE_INTERNAL_DEMO'; externalReferences: unknown[];
}
export interface ControlCategory { id: string; label: string }
export interface CatalogResponse {
  catalogVersion: string; categories: ControlCategory[]; controls: GovernanceControl[]; total: number;
  provenance: { label: string; source: string; version: string; basis: string; limitations: string };
}
export interface AssessmentContext { eventId: string; policyVersion: string; decision: 'BLOCKED' | 'REVIEW_REQUIRED' | 'ELIGIBLE_FOR_APPROVAL'; recordedAt: string }
export interface ControlMapping {
  mappingId: string; systemId: string; controlId: string; catalogVersion: string; applicability: Applicability; rationale: string | null;
  responsibleOwner: string | null; implementationStatus: ImplementationStatus; implementationProvenance: 'ASSESSOR_DECLARED_UNVERIFIED';
  assessmentContext: AssessmentContext | null; createdAt: string; updatedAt: string; revision: number; recordedBy: null; actorVerification: 'unverified';
  contextStatus: ContextStatus;
}
export interface LatestAssessment { available: boolean; assessment: AssessmentContext | null }
export interface MappingListResponse {
  systemId: string; system: { id: string; lifecycleStage: string; name: string; owner: string }; latestAssessment: LatestAssessment;
  records: ControlMapping[]; total: number; integrity: { unreadableRecords: number };
}
export interface MappingChange { field: 'applicability' | 'rationale' | 'responsibleOwner' | 'implementationStatus' | 'assessmentEventId'; previousValue: string | null; newValue: string | null }
export interface MappingEvent {
  eventId: string; mappingId: string; systemId: string; controlId: string; eventType: 'CREATED' | 'UPDATED'; changes: MappingChange[];
  reason: string | null; recordedAt: string; resultingRevision: number; assessmentContext: AssessmentContext | null; recordedBy: null; actorVerification: 'unverified';
}
export interface MappingHistoryResponse {
  systemId: string; mapping: ControlMapping; latestAssessment: LatestAssessment; events: MappingEvent[];
  page: { limit: number; returned: number; total: number }; integrity: { unreadableRecords: number };
}
export interface MappingStatus {
  systemId: string; mapped: number; applicability: Record<Applicability, number>; implementation: Record<ImplementationStatus, number>;
  applicableNotEvaluated: number; reviewRequired: number | null;
}
export interface MappingStatusResponse { statuses: MappingStatus[]; assessmentContextAvailable: boolean; integrity: { unreadableRecords: number } }

export type ReadFailure = { ok: false; reason: 'invalid' | 'network' | 'not-found' | 'unavailable' | 'forbidden' | 'rejected'; message: string };
export type SaveOutcome =
  | { ok: true; mapping: ControlMapping; event: MappingEvent; replayed: boolean }
  | { ok: false; reason: 'invalid' | 'invalid-input' | 'no-change' | 'network' | 'stale' | 'context-changed' | 'duplicate' | 'unsupported' | 'conflict' | 'forbidden' | 'not-found' | 'unavailable' | 'rejected'; message: string; fieldErrors: Record<string, string> };
export interface MappingDraft { controlId?: string; applicability: string; rationale: string; responsibleOwner: string; implementationStatus: string; reason?: string }
export interface Option { readonly value: string; readonly label: string; readonly hint?: string }
export type MappingCounts = Record<'mapped' | Applicability | ImplementationStatus | 'reviewRequired', number>;

export const CATALOG_PATH: string;
export const CONTROL_MAPPING_STATUS_PATH: string;
export function mappingsPath(systemId: string): string;
export function mappingPath(systemId: string, mappingId: string): string;
export function mappingHistoryPath(systemId: string, mappingId: string): string;
export const RATIONALE_LIMITS: { readonly max: number; readonly applicableMin: number; readonly notApplicableMin: number; readonly undeterminedMin: number };
export const OWNER_LIMITS: { readonly min: number; readonly max: number };
export const REASON_LIMITS: { readonly min: number; readonly max: number };
export const APPLICABILITY_OPTIONS: readonly Option[];
export const IMPLEMENTATION_OPTIONS: readonly Option[];
export const CONTEXT_STATUS_LABELS: Readonly<Record<ContextStatus, string>>;
export const CONTEXT_STATUS_DETAILS: Readonly<Record<ContextStatus, string>>;
export function contextStatusDetail(value: string): string;
export const REVIEW_REQUIRED: readonly ContextStatus[];
export const FIELD_LABELS: Readonly<Record<string, string>>;
export function applicabilityLabel(value: string): string;
export function implementationLabel(value: string): string;
export function contextStatusLabel(value: string): string;
export function isCatalogResponse(value: unknown): value is CatalogResponse;
export function isAssessmentContext(value: unknown): value is AssessmentContext | null;
export function isControlMapping(value: unknown, systemId: string): value is ControlMapping;
export function isMappingListResponse(value: unknown, systemId: string): value is MappingListResponse;
export function isMappingEvent(value: unknown, systemId: string, mappingId: string): value is MappingEvent;
export function isMappingHistoryResponse(value: unknown, systemId: string, mappingId: string): value is MappingHistoryResponse;
export function isMappingStatusResponse(value: unknown): value is MappingStatusResponse;
export function classifyCatalogOutcome(outcome: ApiOutcome<unknown>): { ok: true; result: CatalogResponse } | ReadFailure;
export function classifyMappingListOutcome(outcome: ApiOutcome<unknown>, systemId: string): { ok: true; result: MappingListResponse } | ReadFailure;
export function classifyMappingHistoryOutcome(outcome: ApiOutcome<unknown>, systemId: string, mappingId: string): { ok: true; result: MappingHistoryResponse } | ReadFailure;
export function classifyMappingStatusOutcome(outcome: ApiOutcome<unknown>): { ok: true; result: MappingStatusResponse } | ReadFailure;
export function classifySaveOutcome(outcome: ApiOutcome<unknown>, systemId: string): SaveOutcome;
export function validateMappingDraft(draft: MappingDraft, opts: { requireControl: boolean; requireReason: boolean }): Record<string, string>;
export function toCreateRequest(draft: MappingDraft, expectedAssessmentEventId: string | null, submissionKey: string): Record<string, unknown>;
export function toUpdateRequest(draft: MappingDraft, expectedAssessmentEventId: string | null, expectedRevision: number, submissionKey: string): Record<string, unknown>;
export function mappingCounts(records: ControlMapping[]): MappingCounts;
export function changeValueText(change: { field: string }, value: string | null): string;
