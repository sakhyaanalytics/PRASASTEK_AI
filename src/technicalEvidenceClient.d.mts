import type { ApiOutcome } from './apiClient.d.mts';

export type SourceKind = 'synthetic-fixture' | 'authorized-live' | 'none';

export interface ConnectorStatus {
  provider: 'GitHub';
  mode: 'fixture' | 'live' | 'disabled';
  configured: boolean;
  repository: string;
  status: string;
  error: string | null;
  lastSuccessfulFetchAt: string | null;
  lastFailedFetchAt: string | null;
  sourceKind: SourceKind;
  sourceLabel: string;
}

export type WorkflowRunView =
  | { available: false; reason: string }
  | { available: true; name: string | null; status: string | null; conclusion: string | null; result: string; updatedAt: string | null; headSha: string | null; headShortSha: string | null; headBranch: string | null };

export type CommitAssociationState = 'MATCH' | 'DIFFERENT_COMMIT' | 'NOT_VERIFIABLE' | 'NO_RUN';
export interface CommitAssociation { state: CommitAssociationState; message: string }
export const COMMIT_ASSOCIATION_STATES: readonly CommitAssociationState[];

export interface TechnicalEvidenceResponse {
  systemId: string;
  association: { state: 'associated' | 'none'; repository: string | null; basis: string };
  notice: string;
  observedAt: string | null;
  repository: { fullName: string | null; visibility: string | null; defaultBranch: string | null } | null;
  latestCommit: { sha: string; shortSha: string; branch: string | null; committedAt: string | null; subject: string | null } | null;
  latestWorkflowRun: WorkflowRunView | null;
  commitAssociation: CommitAssociation | null;
  source: { kind: SourceKind; label: string };
  connector: ConnectorStatus;
}

export function connectorStatusText(status: string): string;
export function isConnectorStatus(value: unknown): value is ConnectorStatus;
export function isTechnicalEvidenceResponse(value: unknown): value is TechnicalEvidenceResponse;
export function classifyTechnicalEvidenceOutcome(outcome: ApiOutcome<unknown>): { ok: true; result: TechnicalEvidenceResponse } | { ok: false; message: string };
export function classifyConnectorStatusOutcome(outcome: ApiOutcome<unknown>): { ok: true; result: ConnectorStatus } | { ok: false; message: string };
