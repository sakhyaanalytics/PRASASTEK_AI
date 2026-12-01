export type SignalClass = 'Needs Attention' | 'Review' | 'Information' | 'Unknown';
export type SignalKind = 'evidence' | 'assessment';

export interface GovernanceSignal {
  key: string;
  kind: SignalKind;
  /** Assessment signals only: built from a persisted history record or an in-memory ledger entry. */
  origin?: 'persisted' | 'ledger';
  classification: SignalClass;
  title: string;
  detail: string;
  recordId: string | null;
  recordedStatus: string;
  rawSystemId: string | null;
  /** Set only when rawSystemId is a system present in the loaded registry. */
  systemId: string | null;
  source: string;
  /** ISO time recorded on the source record; null when the record has none. */
  observedAt: string | null;
}

export interface SignalFilters { search: string; classification: string; kind: string }

export const SIGNAL_CLASSES: SignalClass[];
export const SIGNAL_KINDS: SignalKind[];
export const DEFAULT_SIGNAL_FILTERS: Readonly<SignalFilters>;
export const EVIDENCE_SOURCE: string;
export const ASSESSMENT_SOURCE: string;
export const PERSISTED_ASSESSMENT_SOURCE: string;
export function classifyEvidenceStatus(status: unknown): 'Needs Attention' | 'Review' | 'Unknown' | null;
export function classifyAssessmentDecision(decision: unknown): SignalClass;
export function buildGovernanceSignals(records?: {evidence?: unknown; audit?: unknown; systems?: unknown; assessments?: unknown}): GovernanceSignal[];
export function filterSignals(signals: ReadonlyArray<GovernanceSignal>, filters?: Partial<SignalFilters>, systemName?: (id: string) => string | null): GovernanceSignal[];
export function signalSummary(signals: ReadonlyArray<GovernanceSignal>, evidence: unknown): {evidenceSignals: number; evidenceTotal: number; assessmentEvents: number};
