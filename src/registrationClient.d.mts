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
