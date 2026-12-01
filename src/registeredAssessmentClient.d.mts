import type { ApiOutcome } from './apiClient.d.mts';

export interface RegisteredAssessment {
  eventId: string;
  sequence: number;
  aiSystemId: string;
  decision: 'BLOCKED' | 'REVIEW_REQUIRED';
  policyVersion: string;
  recordedAt: string;
  source: 'synthetic-demonstration';
  actorVerification: 'unverified';
  legalGate: string;
  controlGate: string;
  authorizationGate: string;
  facts: { legalApplicability: 'PERMITTED' | 'PROHIBITED' | 'UNKNOWN'; controlStatus: 'PASSED' | 'DEFICIENT' | 'UNKNOWN'; authorizationStatus: 'UNKNOWN' };
  factProvenance: { legalApplicability: 'ASSESSOR_DECLARED_UNVERIFIED'; controlStatus: 'ASSESSOR_DECLARED_UNVERIFIED'; authorizationStatus: 'SERVER_NO_AUTHORIZATION_RECORD' };
  basis: string;
  assessedSystem: { name: string; systemType: string; owner: string; domain: string; lifecycleStage: string; revision: number };
}
export interface AssessmentListResponse {
  systemId: string;
  records: RegisteredAssessment[];
  page: { limit: number; returned: number; total: number };
  provenance: { label: string; storage: string; source: string; durability: string; limitations: string };
  integrity: { unreadableRecords: number };
}
export interface AssessmentDraft { legalApplicability: string; controlStatus: string; basis: string }
export interface AssessmentStatus { count: number; latest: RegisteredAssessment }

export type AssessmentListOutcome =
  | { ok: true; result: AssessmentListResponse }
  | { ok: false; reason: 'invalid' | 'network' | 'not-found' | 'unavailable' | 'forbidden' | 'rejected'; message: string };
export type AssessOutcome =
  | { ok: true; assessment: RegisteredAssessment; replayed: boolean }
  | { ok: false; reason: 'invalid' | 'invalid-input' | 'network' | 'stale' | 'unsupported' | 'conflict' | 'forbidden' | 'not-found' | 'unavailable' | 'rejected'; message: string; fieldErrors: Record<string, string> };
export type AssessmentStatusOutcome =
  | { ok: true; statuses: Map<string, AssessmentStatus> }
  | { ok: false; message: string };

export interface FactOption { readonly value: string; readonly label: string; readonly hint: string }

export const ASSESSMENT_STATUS_PATH: string;
export function assessmentPath(systemId: string): string;
export const LATEST_RECORDED: string;
export const BASIS_LIMITS: { readonly min: number; readonly max: number };
export const LEGAL_OPTIONS: readonly FactOption[];
export const CONTROL_OPTIONS: readonly FactOption[];
export const PROVENANCE_LABELS: Readonly<Record<string, string>>;
export function factLabel(value: string): string;
export function gateLabel(value: string): string;
export function isRegisteredAssessment(value: unknown): value is RegisteredAssessment;
export function isAssessmentListResponse(value: unknown, systemId: string): value is AssessmentListResponse;
export function isAssessmentStatusResponse(value: unknown): boolean;
export function classifyAssessmentListOutcome(outcome: ApiOutcome<unknown>, systemId: string): AssessmentListOutcome;
export function classifyAssessOutcome(outcome: ApiOutcome<unknown>, systemId: string): AssessOutcome;
export function classifyAssessmentStatusOutcome(outcome: ApiOutcome<unknown>): AssessmentStatusOutcome;
export function validateAssessmentDraft(draft: AssessmentDraft): Record<string, string>;
export function toAssessmentRequest(draft: AssessmentDraft, expectedRevision: number, submissionKey: string): AssessmentDraft & { expectedRevision: number; submissionKey: string };
