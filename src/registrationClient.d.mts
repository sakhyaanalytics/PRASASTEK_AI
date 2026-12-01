import type { ApiOutcome } from './apiClient.d.mts';

export type SystemTypeValue = 'ML' | 'GENERATIVE_AI_LLM' | 'RAG' | 'AGENTIC_AI' | 'OTHER';
export type LifecycleValue = 'PLANNING' | 'DEVELOPMENT' | 'TESTING' | 'PRODUCTION' | 'RETIRED';

export interface RegisteredSystem {
  schemaVersion: 1;
  id: string;
  name: string;
  purpose: string;
  owner: string;
  systemType: SystemTypeValue;
  domain: string;
  lifecycleStage: LifecycleValue;
  description: string | null;
  registeredAt: string;
  source: 'local-registration';
  registeredBy: null;
  actorVerification: 'unverified';
}

export interface RegistryListResponse {
  records: RegisteredSystem[];
  total: number;
  capacity: number;
  provenance: { label: string; storage: string; source: string; durability: string; limitations: string };
  integrity: { unreadableRecords: number };
}

export interface RegistrationDraft {
  name: string;
  purpose: string;
  owner: string;
  systemType: string;
  domain: string;
  lifecycleStage: string;
  description: string;
}

export type RegistryListOutcome =
  | { ok: true; result: RegistryListResponse }
  | { ok: false; reason: 'invalid' | 'forbidden' | 'unavailable' | 'rejected' | 'network'; message: string };

export type RegisterOutcome =
  | { ok: true; record: RegisteredSystem; replayed: boolean }
  | { ok: false; reason: 'invalid' | 'invalid-input' | 'conflict' | 'forbidden' | 'unavailable' | 'rejected' | 'network'; message: string; fieldErrors: Record<string, string> };

export interface Option { readonly value: string; readonly label: string }

export const REGISTRY_PATH: string;
export const REGISTERED_SOURCE_LABEL: string;
export const FIXTURE_SOURCE_LABEL: string;
export const NOT_ASSESSED: string;
export const NOT_REVIEWED: string;
export const SYSTEM_TYPE_OPTIONS: readonly Option[];
export const LIFECYCLE_OPTIONS: readonly Option[];
export const FIELD_LIMITS: Readonly<Record<'name' | 'purpose' | 'owner' | 'domain' | 'description', { readonly min: number; readonly max: number }>>;
export function systemTypeLabel(value: string): string;
export function lifecycleLabel(value: string): string;
export function isRegisteredSystem(value: unknown): value is RegisteredSystem;
export function isRegistryListResponse(value: unknown): value is RegistryListResponse;
export function classifyRegistryListOutcome(outcome: ApiOutcome<unknown>): RegistryListOutcome;
export function classifyRegisterOutcome(outcome: ApiOutcome<unknown>): RegisterOutcome;
export function validateRegistrationDraft(draft: RegistrationDraft): Record<string, string>;
export function toRegistrationRequest(draft: RegistrationDraft, submissionKey: string): Record<string, string>;
export function matchesRegisteredSearch(record: RegisteredSystem, search: string): boolean;

// QUICKWIN-11 — ownership / lifecycle changes and change history.
export type ChangeType = 'OWNERSHIP' | 'LIFECYCLE';
export interface ChangeRecord {
  changeId: string;
  systemId: string;
  changeType: ChangeType;
  previousValue: string;
  newValue: string;
  reason: string;
  changedAt: string;
  resultingRevision: number;
  changedBy: null;
  actorVerification: 'unverified';
}
export interface ChangeHistoryResponse {
  systemId: string;
  /** Current record, read in the same transaction as `revision` and the history page. */
  record: RegisteredSystem;
  revision: number;
  records: ChangeRecord[];
  page: { limit: number; returned: number; total: number };
  provenance: { label: string; storage: string; durability: string; limitations: string };
  integrity: { unreadableRecords: number };
}
export type ChangeHistoryOutcome =
  | { ok: true; result: ChangeHistoryResponse }
  | { ok: false; reason: 'invalid' | 'network' | 'not-found' | 'unavailable' | 'forbidden' | 'rejected'; message: string };
export type ChangeOutcome =
  | { ok: true; record: RegisteredSystem; change: ChangeRecord; revision: number; replayed: boolean }
  | { ok: false; reason: 'invalid' | 'network' | 'stale' | 'invalid-input' | 'conflict' | 'forbidden' | 'not-found' | 'unavailable' | 'rejected'; message: string; fieldErrors: Record<string, string> };
export interface OwnershipDraft { owner: string; reason: string }
export interface LifecycleDraft { lifecycleStage: string; reason: string }

export const CHANGE_REASON_LIMITS: { readonly min: number; readonly max: number };
export const LIFECYCLE_TRANSITIONS: Readonly<Record<LifecycleValue, readonly LifecycleValue[]>>;
export const CHANGE_TYPE_LABELS: Readonly<Record<ChangeType, string>>;
export function allowedNextStages(stage: string): LifecycleValue[];
export function registrySystemPath(systemId: string, op: 'ownership' | 'lifecycle' | 'history'): string;
export function changeValueLabel(change: { changeType: string }, value: string): string;
export function isChangeRecord(value: unknown): value is ChangeRecord;
export function isChangeHistoryResponse(value: unknown, systemId: string): value is ChangeHistoryResponse;
export function classifyChangeHistoryOutcome(outcome: ApiOutcome<unknown>, systemId: string): ChangeHistoryOutcome;
export function classifyChangeOutcome(outcome: ApiOutcome<unknown>, systemId: string, changeType: ChangeType): ChangeOutcome;
export function validateOwnershipDraft(draft: OwnershipDraft, currentOwner: string): Record<string, string>;
export function validateLifecycleDraft(draft: LifecycleDraft, currentStage: string): Record<string, string>;
export function toOwnershipRequest(draft: OwnershipDraft, expectedRevision: number, submissionKey: string): { owner: string; reason: string; expectedRevision: number; submissionKey: string };
export function toLifecycleRequest(draft: LifecycleDraft, expectedRevision: number, submissionKey: string): { lifecycleStage: string; reason: string; expectedRevision: number; submissionKey: string };
