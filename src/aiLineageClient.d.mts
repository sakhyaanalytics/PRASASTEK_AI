import type { ApiOutcome } from './apiClient.d.mts';

export type Category = 'AI_SYSTEM' | 'MODEL_CONFIGURATION' | 'DATASET' | 'RAG_KNOWLEDGE_SOURCE' | 'KNOWLEDGE_DOCUMENT' | 'KNOWLEDGE_SNAPSHOT' | 'PROMPT_TEMPLATE' | 'PROMPT_REVISION' | 'EVALUATION_CONFIGURATION'
  | 'EVALUATION_RESULT' | 'AGENT_CONFIGURATION' | 'AGENT_POLICY' | 'TOOL_CAPABILITY' | 'EXECUTION_RUN' | 'GOVERNANCE_CONTROL' | 'GOVERNANCE_EVIDENCE' | 'GOVERNANCE_REVIEW' | 'MONITORING_RULE' | 'EXTERNAL_DECLARED_DEPENDENCY';
export type ReferenceState = 'RESOLVED_INTERNAL_RECORD' | 'DECLARED_EXTERNAL_RECORD' | 'UNRESOLVED_REFERENCE' | 'SOURCE_UNAVAILABLE' | 'INVALID_REFERENCE' | 'NOT_EVALUATED';
export type ProvenanceType = 'INTERNAL_RECORD_REFERENCE' | 'USER_DECLARED' | 'IMPORTED_UNVERIFIED';
export type Completeness = 'COMPLETE' | 'INCOMPLETE';
export type ImpactBasis = 'RECORDED_DOWNSTREAM_DEPENDENCY' | 'POTENTIAL_IMPACT_DECLARED_RELATIONSHIP' | 'IMPACT_PATH_NOT_ESTABLISHED';
export interface Unverified { recordedBy: null; actorVerification: 'unverified' }
export interface Source { subsystem: string; availability: 'AVAILABLE' | 'UNAVAILABLE' | 'TRUNCATED'; recordCount: number }
export interface Measure { numerator: number; denominator: number; value: number | null; calculable: boolean; definition: string }
export interface Component {
  componentKey: string; category: Category; displayName: string; description?: string | null; sourceSubsystem: string; nativeRecordId: string | null; revision: number | null; digest: string | null;
  referenceState: ReferenceState; origin: 'DISCOVERED' | 'USER_REGISTERED' | 'REFERENCED_PLACEHOLDER'; provenanceType: ProvenanceType; status: 'ACTIVE' | 'RETIRED_RECORDED'; systemId?: string; ownerSystemId?: string;
  referenceKind?: string | null; resolvedComponentKey?: string | null; declaredVersion?: string | null; declaredProvider?: string | null; declaredOwner?: string | null; provenanceDescription?: string | null; [k: string]: unknown;
}
export interface Relationship {
  relationshipKey: string; type: string; sourceKey: string; targetKey: string; sourceRevision: number | null; targetRevision: number | null; provenanceTypes: ProvenanceType[]; provenanceDescription: string;
  sourceSubsystem: string; mandatory?: boolean; relationshipIds?: string[]; declaredRelationshipIds?: string[]; [k: string]: unknown;
}
export interface DeclaredRelationship extends Unverified {
  relationshipId: string; systemId: string; relationshipType: string; sourceKey: string; targetKey: string; sourceRevision: number | null; targetRevision: number | null; currentRevision: number;
  status: 'ACTIVE' | 'RETIRED_RECORDED'; provenanceType: 'USER_DECLARED' | 'IMPORTED_UNVERIFIED'; provenanceDescription: string; mandatory: boolean; evidenceId: string | null; dependencyEvidence: 'NOT_VERIFIED';
  contradictions: Array<Record<string, unknown>>; createdAt?: string; updatedAt?: string; [k: string]: unknown;
}
export interface RelationshipRevision extends Unverified { relationshipId: string; revision: number; eventType: 'DECLARED' | 'REVISED' | 'RETIRED'; status: string; provenanceType: string; provenanceDescription?: string; mandatory?: boolean; evidenceId?: string | null; changeReason?: string | null; recordedAt: string }
export interface ComponentRecord extends Unverified {
  componentId: string; componentKey: string; systemId: string; category: Category; referenceKind: 'EXTERNAL_DECLARED' | 'INTERNAL_REFERENCE'; currentRevision: number; status: 'ACTIVE' | 'RETIRED_RECORDED';
  displayName: string; description?: string; nativeRecordId?: string | null; declaredVersion?: string | null; declaredProvider?: string | null; declaredOwner?: string | null; provenanceType: 'USER_DECLARED' | 'IMPORTED_UNVERIFIED';
  provenanceDescription?: string; referenceState: ReferenceState; dependencyEvidence: 'NOT_VERIFIED'; [k: string]: unknown;
}
export interface SnapshotSummary extends Unverified {
  snapshotId: string; systemId: string; snapshotVersion: number; label: string; purpose?: string | null; schemaVersion: string; methodVersion: string; contentSha256: string; completeness: Completeness; incompleteReasons: string[];
  componentCount: number; relationshipCount: number; previousSnapshotId: string | null; generatedAt: string;
}
export interface Boundary { authorizationStatus: 'UNKNOWN'; riskDecisionEffect: 'NONE'; authorizationEffect: 'NONE'; supplierVerification: 'NOT_SUPPORTED'; runtimeAttestation: 'NOT_SUPPORTED'; standardCompatibility: 'NOT_VALIDATED'; remediationEffect: 'NONE'; [k: string]: string }
export interface Meta { boundary: Boundary; provenance?: Record<string, string> }
export interface Alignment { snapshotId: string; snapshotVersion?: number; completeness?: Completeness; differences?: Array<Record<string, unknown>>; error?: string }
export interface OverviewResponse extends Meta {
  systemId: string; system: Record<string, unknown>; completeness: Completeness; incompleteReasons: string[]; sources: Source[]; metrics: Record<string, Measure>;
  counts: { components: number; relationships: number; byCategory: Record<string, number>; byReferenceState: Record<string, number>; byOrigin: Record<string, number>; bySubsystem: Record<string, number>; relationshipsByType: Record<string, number>; [k: string]: unknown };
  latestSnapshot: SnapshotSummary | null; snapshotAlignment: Alignment | null; methods: Record<string, unknown>; limitations: string[]; settings: Record<string, unknown>;
}
export interface ComponentListResponse { systemId: string; components: Component[]; matched: number; total: number; truncated: boolean; completeness: Completeness; incompleteReasons: string[]; sources: Source[] }
export interface LinkedAlert { alertId: string; ruleId: string; severity: string; category: string; title: string; conditionState: string; acknowledgment: string; evaluationResult: string; componentKey?: string }
export interface ComponentDetailResponse extends Meta {
  systemId: string; component: Component; record: ComponentRecord | null; revisions: Array<Record<string, unknown>>; upstream: Relationship[]; downstream: Relationship[]; linkedAlerts: LinkedAlert[] | null; linkedAlertsAvailable: boolean;
  completeness: Completeness; incompleteReasons: string[];
}
export interface RelationshipListResponse extends Meta { systemId: string; relationships: Relationship[]; declared: DeclaredRelationship[]; incomingCrossSystem: DeclaredRelationship[]; declaredTotal: number; completeness: Completeness; incompleteReasons: string[] }
export interface RelationshipDetailResponse extends Meta { systemId: string; relationship: DeclaredRelationship; revisions: RelationshipRevision[] }
export interface TraversalNode {
  componentKey: string; depth: number; path: string[]; pathCount: number; category: Category; displayName: string; sourceSubsystem: string; nativeRecordId: string | null; revision: number | null;
  referenceState: ReferenceState; origin: string; ownerSystemId: string | null; unresolved: boolean; basis: ImpactBasis | null;
}
export interface TraversalEdge { relationshipKey: string; type: string; sourceKey: string; targetKey: string; sourceRevision: number | null; targetRevision: number | null; provenanceTypes: ProvenanceType[]; declaredOnly: boolean; mandatory: boolean; fromDepth: number }
export interface TraversalResponse extends Meta {
  systemId: string; snapshotId: string | null; source: 'LIVE' | 'SNAPSHOT'; traversalVersion: string; rootKey: string; direction: 'UPSTREAM' | 'DOWNSTREAM'; limits: { maxDepth: number; maxNodes: number; maxEdges: number };
  nodes: TraversalNode[]; edges: TraversalEdge[]; cycles: Array<{ relationshipKey: string; fromKey: string; toKey: string; cyclePath: string[] }>; completeness: Completeness; incompleteReasons: string[];
  counts: { nodes: number; edges: number; cycles: number; unresolvedNodes: number };
}
export interface ImpactResponse extends TraversalResponse {
  selected: { componentKey: string; category: Category; displayName: string; revision: number | null; referenceState: ReferenceState };
  directDependents: TraversalNode[]; indirectDependents: TraversalNode[]; relatedSystems: string[]; relatedEvaluations: Array<{ componentKey: string; category: Category; displayName: string; referenceState: ReferenceState; linkedVia: string[] }>;
  unresolvedPaths: Array<{ componentKey: string; referenceState: ReferenceState; path: string[] }>; statement: ImpactBasis; statementText: string; sourceNote: string | null; interpretation: string;
  linkedAlerts: LinkedAlert[] | null; linkedAlertsAvailable: boolean;
}
export interface SnapshotListResponse extends Meta { systemId: string; snapshots: SnapshotSummary[]; total: number }
export interface BomSections {
  A_systemContext: Record<string, unknown>; B_aiComponents: Component[]; C_dependencyRelationships: Relationship[]; D_governanceReferences: Component[];
  E_traceabilityStatus: { resolvedInternalReferences: number; declaredExternalDependencies: string[]; unresolvedReferences: Array<{ componentKey: string; referenceState: string; referencedBy: string[] }>;
    missingMandatoryReferences: string[]; unavailableSources: Source[]; latestRecordedRevisions: Array<{ componentKey: string; revision: number }>; completeness: Completeness; incompleteReasons: string[]; metrics: Record<string, Measure> };
  F_limitations: string[];
}
export interface SnapshotDetailResponse extends Meta { systemId: string; snapshot: SnapshotSummary & { integrity: 'VERIFIED' | 'DIGEST_MISMATCH'; content: { components: Component[]; relationships: Relationship[]; [k: string]: unknown } | null }; sections: BomSections | null }
export interface CompareResponse extends Meta {
  systemId: string;
  base: { snapshotId: string; snapshotVersion: number; label: string; completeness: Completeness; contentSha256: string; generatedAt: string };
  target: { snapshotId: string; snapshotVersion: number; label: string; completeness: Completeness; contentSha256: string; generatedAt: string };
  comparison: {
    status: 'COMPARED'; baseSnapshotId: string; targetSnapshotId: string; baseCompleteness: Completeness; targetCompleteness: Completeness;
    components: { added: Array<Record<string, unknown>>; removed: Array<Record<string, unknown>>; changedRevision: Array<Record<string, unknown>>; notComparable: Array<{ componentKey: string; side: string; reason: string }> };
    referenceStates: { changes: Array<{ componentKey: string; baseState: string | null; targetState: string }>; newlyUnresolved: Array<{ componentKey: string; baseState: string | null; targetState: string }>; resolved: Array<{ componentKey: string; baseState: string; targetState: string }> };
    relationships: { added: Array<Record<string, unknown>>; removed: Array<Record<string, unknown>>; provenanceChanged: Array<Record<string, unknown>>; notComparable: Array<{ relationshipKey: string; side: string }> };
    externalDependencies: { added: string[]; removed: string[]; changed: string[] }; sourceAvailabilityChanges: Array<{ subsystem: string; baseAvailability: string; targetAvailability: string }>;
    summary: Record<string, number>; interpretation: string;
  };
}
export interface MonitoringCondition {
  relationshipId: string; revision: number; relationshipType: string; sourceKey: string; targetKey: string; status: string; mandatory: boolean; suspended: boolean; targetState: string;
  targetCategory: string | null; targetName: string | null; evidenceId: string | null; evidenceStatus: string | null; provenanceType: string; lin001: boolean; lin002: boolean;
}
export interface MonitoringResponse {
  systemId: string; available: boolean; ruleIds: string[]; conditions: MonitoringCondition[]; snapshot: { snapshotId: string; diffCount: number; [k: string]: unknown } | null; note?: string;
  counts?: { unresolvedMandatory: number; missingEvidence: number; suspended: number; snapshotDifferences: number | null };
}
export interface MonitoringInfo { triggered: boolean; reason?: string; newAlerts?: number; recurredAlerts?: number; clearedAlerts?: number; [k: string]: unknown }
export interface SaveResponse extends Meta { component?: ComponentRecord; relationship?: DeclaredRelationship; snapshot?: SnapshotSummary; replayed: boolean; duplicateOfLatest?: boolean; warnings?: Array<Record<string, unknown> | string>; monitoring: MonitoringInfo }

type Ok<T> = { ok: true; result: T };
type Fail = { ok: false; message: string; code: string | null; fieldErrors: Record<string, unknown> | null };
export type Classified<T> = Ok<T> | Fail;

export function linPath(systemId: string, kind?: string, id?: string, sub?: string): string;
export function withQuery(path: string, params: Record<string, string | number | null | undefined>): string;
export const CATEGORY_LABELS: Readonly<Record<Category, string>>;
export const RELATIONSHIP_LABELS: Readonly<Record<string, string>>;
export const DISCOVERY_ONLY_TYPES: readonly string[];
export const DECLARABLE_TYPES: readonly string[];
export const REFERENCE_STATE_LABELS: Readonly<Record<ReferenceState, string>>;
export const PROVENANCE_LABELS: Readonly<Record<ProvenanceType, string>>;
export const ORIGIN_LABELS: Readonly<Record<string, string>>;
export const SUBSYSTEM_LABELS: Readonly<Record<string, string>>;
export const AVAILABILITY_LABELS: Readonly<Record<string, string>>;
export const COMPLETENESS_LABELS: Readonly<Record<Completeness, string>>;
export const INCOMPLETE_LABELS: Readonly<Record<string, string>>;
export const STATUS_LABELS: Readonly<Record<string, string>>;
export const IMPACT_LABELS: Readonly<Record<ImpactBasis, string>>;
export const METRIC_LABELS: Readonly<Record<string, string>>;
export const TRACEABILITY_NOTE: string;
export const DECLARED_NOTE: string;
export const BOM_NOTE: string;
export const IMPACT_NOTE: string;
export const OBSERVATIONAL_NOTE: string;
export function categoryLabel(v: string): string;
export function relationshipLabel(v: string): string;
export function stateLabel(v: string): string;
export function subsystemLabel(v: string): string;
export function isComponent(c: unknown): boolean;
export function isRelationship(r: unknown): boolean;
export function isDeclaredRelationship(r: unknown): boolean;
export function isComponentRecord(c: unknown): boolean;
export function isSnapshotSummary(s: unknown): boolean;
export function isMeasure(m: unknown): boolean;
export function failureMessage(o: ApiOutcome<unknown>, what: string): string;
export function classifyLinOverviewOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<OverviewResponse>;
export function classifyLinComponentListOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<ComponentListResponse>;
export function classifyLinComponentDetailOutcome(o: ApiOutcome<unknown>, componentKey: string): Classified<ComponentDetailResponse>;
export function classifyLinRelationshipListOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<RelationshipListResponse>;
export function classifyLinRelationshipDetailOutcome(o: ApiOutcome<unknown>, relationshipId: string): Classified<RelationshipDetailResponse>;
export function classifyLinTraversalOutcome(o: ApiOutcome<unknown>, componentKey: string): Classified<TraversalResponse>;
export function classifyLinImpactOutcome(o: ApiOutcome<unknown>, componentKey: string): Classified<ImpactResponse>;
export function classifyLinSnapshotListOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<SnapshotListResponse>;
export function classifyLinSnapshotDetailOutcome(o: ApiOutcome<unknown>, snapshotId: string): Classified<SnapshotDetailResponse>;
export function classifyLinCompareOutcome(o: ApiOutcome<unknown>, base: string, target: string): Classified<CompareResponse>;
export function classifyLinMonitoringOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<MonitoringResponse>;
export function classifyLinSaveOutcome(o: ApiOutcome<unknown>, k: 'component' | 'relationship' | 'snapshot'): Classified<SaveResponse>;
export function downloadBomExport(path: string, deps?: { fetch?: typeof fetch; apiBaseUrl?: string }): Promise<{ ok: true; text: string; fileName: string; mediaType: string; contentSha256: string } | { ok: false; message: string }>;
export function measureText(m: { numerator: number; denominator: number; value: number | null }): string;
export function stateTone(s: string): 'ok' | 'muted' | 'warn' | 'bad';
export function provenanceText(r: { provenanceTypes: string[] }): string;
export function lineageColumns(t: { nodes: Array<{ componentKey: string; depth: number }>; edges: Array<{ sourceKey: string; targetKey: string }> }): Array<{ depth: number; keys: string[] }>;
export function shortKey(k: string): string;
