import type { ApiOutcome } from './apiClient.d.mts';

export type ReviewStatus = 'DRAFT' | 'SUBMITTED' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'REVIEW_COMPLETED' | 'CLOSED_WITHOUT_ENDORSEMENT';
export type ReviewOutcome = 'FURTHER_REVIEW_REQUIRED' | 'CHANGES_REQUIRED' | 'REVIEW_COMPLETED_NO_AUTHORIZATION' | 'NOT_ENDORSED';
export type ReviewAction = 'SUBMIT' | 'START_REVIEW' | 'REQUEST_CHANGES' | 'RESUME_REVIEW' | 'REFRESH_CONTEXT' | 'COMPLETE_REVIEW' | 'CLOSE_WITHOUT_ENDORSEMENT';
export type ContextStatus = 'CURRENT' | 'CHANGED' | 'NOT_CAPTURED' | 'UNAVAILABLE';
export type FindingStatus = 'OPEN' | 'REMEDIATION_DECLARED' | 'WITHDRAWN';
export type ReviewEventType = 'CREATED' | 'SUBMITTED' | 'REVIEW_STARTED' | 'CHANGES_REQUESTED' | 'REVIEW_RESUMED' | 'CONTEXT_REFRESHED' | 'FINDING_RECORDED' | 'FINDING_UPDATED' | 'REVIEW_COMPLETED' | 'CLOSED_WITHOUT_ENDORSEMENT';

export interface ContextAssessment { eventId: string; decision: 'BLOCKED' | 'REVIEW_REQUIRED' | 'ELIGIBLE_FOR_APPROVAL'; policyVersion: string; recordedAt: string; authorizationStatus: string }
export interface ContextMapping { mappingId: string; controlId: string; revision: number; applicability: string; implementationStatus: string }
export interface ContextEvidence { evidenceId: string; revision: number; status: 'SUBMITTED' | 'SUPERSEDED' | 'WITHDRAWN'; controlMappingId: string | null; sha256: string; integrityResult: 'MATCHED' | 'MISMATCH' | 'ARTIFACT_MISSING' | null }
export interface ReviewContext {
  system: { revision: number; owner: string; lifecycleStage: string };
  assessment: ContextAssessment | null;
  controlMappings: ContextMapping[];
  evidence: ContextEvidence[];
}
export interface ContextChange { kind: string; subjectId: string; previous: string | null; current: string | null }
export interface GovernanceReview {
  reviewId: string; systemId: string; title: string; reviewType: string; purpose: string; justification: string; status: ReviewStatus;
  outcome: ReviewOutcome | null; outcomeRationale: string | null; requestedAt: string; submittedAt: string | null; completedAt: string | null; updatedAt: string;
  revision: number; originalBaselineId: string | null; currentBaselineId: string | null; requestedBy: null; actorVerification: 'unverified';
}
export interface FindingCounts { total: number; open: number; remediationDeclared: number; withdrawn: number }
export interface ReviewListItem extends GovernanceReview {
  contextStatus: ContextStatus; contextChangeCount: number; baselineAssessment: ContextAssessment | null; findingCounts: FindingCounts;
}
export interface ReviewBaseline { baselineId: string; reviewId: string; systemId: string; capturedAt: string; captureReason: 'SUBMISSION' | 'REFRESH'; context: ReviewContext; contextFingerprint: string }
export interface ReviewFinding {
  findingId: string; reviewId: string; systemId: string; category: string; priority: 'LOW' | 'MEDIUM' | 'HIGH'; description: string; followUpAction: string;
  responsibleParty: string | null; status: FindingStatus; statusReason: string | null; recordedAt: string; updatedAt: string; recordedBy: null; actorVerification: 'unverified';
}
export interface ReviewEvent {
  eventId: string; reviewId: string; systemId: string; eventType: ReviewEventType; previousStatus: string | null; newStatus: string | null; outcome: ReviewOutcome | null;
  reason: string | null; findingId: string | null; baselineId: string | null; recordedAt: string; resultingRevision: number; recordedBy: null; actorVerification: 'unverified';
}
export interface GovernanceBoundary { formalApproval: 'UNAVAILABLE'; authorizationStatus: 'UNKNOWN'; authorizationEffect: 'NONE'; riskDecisionEffect: 'NONE'; reviewerIdentity: string; explanation: string }
export interface ReviewListResponse {
  systemId: string; system: { id: string; name: string; owner: string; lifecycleStage: string }; systemRevision: number;
  currentContext: ReviewContext | null; contextFingerprint: string | null; contextAvailable: boolean;
  records: ReviewListItem[]; total: number; activeReviewId: string | null; governanceBoundary: GovernanceBoundary; provenance: { limitations: string }; integrity: { unreadableRecords: number };
}
export interface ReviewDetailResponse {
  systemId: string; system: { id: string; name: string; owner: string; lifecycleStage: string }; systemRevision: number; review: GovernanceReview;
  contextStatus: ContextStatus; contextChanges: ContextChange[]; currentContext: ReviewContext | null; contextFingerprint: string | null;
  originalBaseline: ReviewBaseline | null; currentBaseline: ReviewBaseline | null; baselineCount: number;
  findings: ReviewFinding[]; findingCounts: FindingCounts; events: ReviewEvent[]; page: { limit: number; returned: number; total: number };
  governanceBoundary: GovernanceBoundary; provenance: { limitations: string }; integrity: { unreadableRecords: number };
}
export interface ReviewSummary {
  systemId: string; total: number; draft: number; submitted: number; inReview: number; changesRequested: number; completed: number; closedWithoutEndorsement: number;
  contextChanged: number; contextUnknown: number; openFindings: number; activeReviewId: string | null;
}
export interface ReviewStatusResponse { statuses: ReviewSummary[]; systemsWithoutReviews: number; registeredSystems: number; contextAvailable: boolean; governanceBoundary: GovernanceBoundary; integrity: { unreadableRecords: number } }

export type ReadFailure = { ok: false; reason: 'invalid' | 'network' | 'not-found' | 'unavailable' | 'forbidden' | 'rejected'; message: string };
type WriteReason = 'invalid' | 'invalid-input' | 'network' | 'approval-unavailable' | 'stale' | 'context-changed' | 'refresh-required' | 'active-exists' | 'unsupported-system'
  | 'invalid-transition' | 'conflict' | 'forbidden' | 'not-found' | 'unavailable' | 'rejected';
export type WriteFailure = { ok: false; reason: WriteReason; message: string; fieldErrors: Record<string, string>; activeReviewId?: string };
export type ReviewSaveOutcome = { ok: true; review: GovernanceReview; event: ReviewEvent; finding: ReviewFinding | null; replayed: boolean } | WriteFailure;
export interface Option { readonly value: string; readonly label: string }
export interface ReviewDraft { title: string; reviewType: string; purpose: string; justification: string }
export interface FindingDraft { category: string; priority: string; description: string; followUpAction: string; responsibleParty: string }
export interface ActionDef { readonly label: string; readonly from: readonly ReviewStatus[]; readonly reason: 'optional' | 'required'; readonly context: boolean; readonly help: string }
export interface ReviewCounts { total: number; open: number; inProgress: number; changesRequested: number; attention: number; completed: number }

export const REVIEW_STATUS_PATH: string;
export function reviewsPath(systemId: string): string;
export function reviewPath(systemId: string, reviewId: string): string;
export function reviewHistoryPath(systemId: string, reviewId: string): string;
export function findingsPath(systemId: string, reviewId: string): string;
export function findingPath(systemId: string, reviewId: string, findingId: string): string;
export const REVIEW_TEXT_LIMITS: { readonly titleMin: number; readonly titleMax: number; readonly purposeMin: number; readonly purposeMax: number; readonly justificationMin: number; readonly justificationMax: number; readonly reasonMin: number; readonly reasonMax: number; readonly optionalReasonMax: number };
export const FINDING_TEXT_LIMITS: { readonly descriptionMin: number; readonly descriptionMax: number; readonly followUpMin: number; readonly followUpMax: number; readonly ownerMin: number; readonly ownerMax: number; readonly reasonMin: number; readonly reasonMax: number };
export const REVIEW_TYPE_OPTIONS: readonly Option[];
export function reviewTypeLabel(value: string): string;
export const STATUS_LABELS: Readonly<Record<ReviewStatus, string>>;
export const ACTIVE_STATUSES: readonly ReviewStatus[];
export const FINAL_STATUSES: readonly ReviewStatus[];
export function statusLabel(value: string): string;
export const OUTCOME_LABELS: Readonly<Record<ReviewOutcome, string>>;
export const COMPLETION_OUTCOME_OPTIONS: readonly Option[];
export function outcomeLabel(value: string): string;
export const FINDING_CATEGORY_OPTIONS: readonly Option[];
export function findingCategoryLabel(value: string): string;
export const PRIORITY_LABELS: Readonly<Record<'LOW' | 'MEDIUM' | 'HIGH', string>>;
export const FINDING_STATUS_LABELS: Readonly<Record<FindingStatus, string>>;
export const FINDING_TRANSITIONS: Readonly<Record<FindingStatus, readonly FindingStatus[]>>;
export function findingStatusLabel(value: string): string;
export const EVENT_LABELS: Readonly<Record<ReviewEventType, string>>;
export const CONTEXT_STATUS_LABELS: Readonly<Record<ContextStatus, string>>;
export function contextStatusLabel(value: string): string;
export const CHANGE_KIND_LABELS: Readonly<Record<string, string>>;
export const FORMAL_APPROVAL_TITLE: string;
export const FORMAL_APPROVAL_TEXT: string;
export const ACTOR_LIMITATION: string;
export const ACTION_DEFS: Readonly<Record<ReviewAction, ActionDef>>;
export function actionsFor(status: string): ReviewAction[];
export function isReviewContext(value: unknown): value is ReviewContext;
export function isReviewRecord(value: unknown, systemId: string): value is GovernanceReview;
export function isReviewListItem(value: unknown, systemId: string): value is ReviewListItem;
export function isBaseline(value: unknown, systemId: string, reviewId: string): value is ReviewBaseline;
export function isFinding(value: unknown, systemId: string, reviewId: string): value is ReviewFinding;
export function isReviewEvent(value: unknown, systemId: string, reviewId: string): value is ReviewEvent;
export function isReviewListResponse(value: unknown, systemId: string): value is ReviewListResponse;
export function isReviewDetailResponse(value: unknown, systemId: string, reviewId: string): value is ReviewDetailResponse;
export function isReviewStatusResponse(value: unknown): value is ReviewStatusResponse;
export function classifyReviewListOutcome(outcome: ApiOutcome<unknown>, systemId: string): { ok: true; result: ReviewListResponse } | ReadFailure;
export function classifyReviewDetailOutcome(outcome: ApiOutcome<unknown>, systemId: string, reviewId: string): { ok: true; result: ReviewDetailResponse } | ReadFailure;
export function classifyReviewStatusOutcome(outcome: ApiOutcome<unknown>): { ok: true; result: ReviewStatusResponse } | ReadFailure;
export function classifyReviewSaveOutcome(outcome: ApiOutcome<unknown>, systemId: string, reviewId: string | null): ReviewSaveOutcome;
export function validateReviewDraft(draft: ReviewDraft): Record<string, string>;
export function validateActionDraft(action: string, reason: string, outcome: string): Record<string, string>;
export function validateFindingDraft(draft: FindingDraft): Record<string, string>;
export function validateFindingStatusDraft(from: string, to: string, reason: string): Record<string, string>;
export function toCreateRequest(draft: ReviewDraft, submissionKey: string): Record<string, unknown>;
export function toActionRequest(action: string, draft: { reason: string; outcome: string }, expectedRevision: number, fingerprint: string | null, submissionKey: string): Record<string, unknown>;
export function toFindingRequest(draft: FindingDraft, expectedRevision: number, submissionKey: string): Record<string, unknown>;
export function reviewCounts(records: ReviewListItem[]): ReviewCounts;
export function changeText(change: ContextChange): string;
