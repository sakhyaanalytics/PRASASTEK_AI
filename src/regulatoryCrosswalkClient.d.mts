import type { ApiOutcome } from './apiClient.d.mts';

export { withQuery } from './aiLineageClient.d.mts';

export interface Boundary { authorizationStatus: 'UNKNOWN'; riskDecisionEffect: 'NONE'; legalDetermination: 'NOT_SUPPORTED'; applicabilityInference: 'NOT_SUPPORTED'; highRiskClassification: 'NOT_SUPPORTED'; complianceCertification: 'NOT_SUPPORTED'; remoteFetching: 'NONE'; actorIdentity: 'UNVERIFIED'; [k: string]: string }
export interface Meta { boundary: Boundary; provenance?: Record<string, string> }
export interface Declared { actorVerification: 'UNVERIFIED'; reviewerVerification?: 'UNVERIFIED'; [k: string]: unknown }
export interface Requirement extends Declared {
  requirementId: string; editionId: string; documentId?: string; requirementKey: string; sectionReference: string; summary: string; category: string; nature: string; referenceState: string; storedReferenceState?: string;
  textProvenance: string; verificationNote: string; currentRevision: number; provenanceType: string; createdAt?: string; updatedAt?: string;
}
export interface RequirementRevision extends Requirement { revision: number; eventType: string; changeReason: string | null; recordedAt?: string }
export interface Edition {
  editionId: string; documentId: string; editionLabel: string; editionStatus: 'CURRENT' | 'SUPERSEDED' | string; amendmentReference: string | null; publicationDate: string | null; consolidationDate: string | null;
  effectiveDateNote: string; supersedesEditionId: string | null; supersededByEditionId: string | null; verificationState?: string; verificationNote?: string; provenanceType?: string; requirementCount: number;
  documentTitle?: string; citation?: string; classification?: string; legalForce?: string; documentStatus?: string;
  requirements?: Requirement[]; [k: string]: unknown;
}
export interface DocumentRecord {
  documentId: string; title: string; publisher: string; citation: string; classification: string; legalForce: string; jurisdiction: string; sourceAddress: string; documentStatus: string; catalogVersion?: string; createdAt?: string;
  contentLimitation: string; provenanceType: string; provenanceNote?: string; verificationState: string; verificationNote?: string; referenceKey?: string; sourceFetched: false; editions?: Edition[]; [k: string]: unknown;
}
export interface EvidenceLink { evidenceId: string; linkReason: string; liveState: string; title: string | null; statusAtRecord?: string; sha256AtRecord?: string; digestChanged?: boolean | null }
export interface RecordLink { recordType: string; recordId: string; linkReason: string; liveState: string }
export interface Applicability extends Declared {
  assessmentId: string; systemId: string; requirementId: string; currentRevision: number; status: 'ACTIVE' | 'RETIRED_RECORDED'; disposition: string; jurisdictionContext: string | null; operatorRole: string | null;
  rationale: string | null; declaredReviewer: string | null; referenceOutdated: boolean; dispositionMeaning?: string; legalDetermination: 'NOT_PERFORMED'; reviewerVerification: 'UNVERIFIED';
  revision: number; eventType?: string; changeReason?: string | null; recordedAt?: string;
}
export interface Crosswalk extends Declared {
  crosswalkId: string; systemId: string; requirementId: string; controlId: string; currentRevision: number; status: 'ACTIVE' | 'RETIRED_RECORDED'; relationship: string; rationale: string; mappingScope?: string | null;
  reviewDisposition: string; declaredReviewer: string | null; evidenceLinks: EvidenceLink[]; recordLinks: RecordLink[]; traceabilityState: string; eligibleForCoverage: boolean; contextChanges: string[];
  evidenceAdequacy: 'NOT_EVALUATED'; complianceDetermination: 'NOT_PERFORMED'; reviewerVerification: 'UNVERIFIED'; revision: number; eventType?: string; changeReason?: string | null; recordedAt?: string;
}
export interface CoverageMeasure { numerator: number; denominator: number; label: string }
export interface Coverage {
  calculationVersion: string; state: 'DETERMINED' | 'NOT_DETERMINED'; notDeterminedReason: string | null; crosswalkCoverage: CoverageMeasure; evidenceReferences: CoverageMeasure; counts: Record<string, number>; interpretation: string;
}
export interface RequirementRow { requirement: Requirement; applicability: Applicability | null; crosswalks: Crosswalk[]; status: string; disposition: string }
export interface Control { controlId: string; title: string; category: string }
export interface Alert { alertId: string; ruleId: string; conditionState: string; acknowledgment: string; severity: string; title: string; sourceRecordId: string; firstDetectedAt: string; occurrence?: number; updatedAt?: string }
export interface CatalogResponse extends Meta { documents: Array<DocumentRecord & { editions: Edition[] }>; controls: Control[]; settings: Record<string, unknown>; [k: string]: unknown }
export interface DocumentResponse extends Meta { document: DocumentRecord; editions: Array<Edition & { requirements: Requirement[] }> }
export interface OverviewResponse extends Meta {
  systemId: string; system: { systemId?: string; name: string; legalClassification: 'NOT_DETERMINED'; [k: string]: unknown }; catalog: DocumentRecord[]; editions: Edition[]; selectedEditionId: string | null;
  requirements: RequirementRow[]; coverage: Coverage; coverageByEdition: Array<{ editionId: string; documentId?: string; coverage: Coverage; [k: string]: unknown }>; applicability: Applicability[]; crosswalks: Crosswalk[];
  evidence: Array<{ evidenceId: string; title: string; status: string; category: string }>; alerts: Alert[]; filters?: Record<string, unknown>; methods?: Record<string, unknown>; controls: Control[]; limitations: string[]; ruleIds: string[]; settings: Record<string, unknown>; evaluatedOn?: string;
}
export interface CrosswalkDetailResponse extends Meta { crosswalk: Crosswalk; history: Crosswalk[] }
export interface ApplicabilityDetailResponse extends Meta { applicability: Applicability; history: Applicability[] }
export interface ComparisonRow { requirementKey: string; result: string; differingFields: string[]; fromRequirementId: string | null; toRequirementId: string | null; fromSummary: string | null; toSummary: string | null; recordsPinnedToFrom: { applicability: number; crosswalks: number }; migration: 'NOT_PERFORMED' }
export interface CompareResponse extends Meta { document: DocumentRecord; from: Edition; to: Edition; comparison: { comparisonVersion: string; rows: ComparisonRow[]; totals: Record<string, number>; interpretation: string } }
export interface SaveResponse extends Meta { replayed: boolean; retired?: boolean; monitoring: { triggered: boolean; [k: string]: unknown }; document?: DocumentRecord; edition?: Edition; requirement?: Requirement; applicability?: Applicability; crosswalk?: Crosswalk }

export type Classified<T> = { ok: true; result: T } | { ok: false; message: string; code: string | null; fieldErrors: Record<string, string> | null };
type Labels = Readonly<Record<string, string>>;

export function rcwPath(systemId: string, kind?: 'applicability' | 'crosswalks' | 'compare' | 'export', id?: string): string;
export function rcwCatalogPath(kind?: 'documents' | 'editions' | 'requirements' | 'compare', id?: string, sub?: 'editions' | 'requirements'): string;
export const CLASSIFICATION_LABELS: Labels;
export const DOCUMENT_STATUS_LABELS: Labels;
export const VERIFICATION_LABELS: Labels;
export const PROVENANCE_LABELS: Labels;
export const CATEGORY_LABELS: Labels;
export const NATURE_LABELS: Labels;
export const REFERENCE_STATE_LABELS: Labels;
export const TEXT_PROVENANCE_LABELS: Labels;
export const DISPOSITION_LABELS: Labels;
export const OPERATOR_ROLE_LABELS: Labels;
export const RELATIONSHIP_LABELS: Labels;
export const REVIEW_LABELS: Labels;
export const RECORD_STATUS_LABELS: Labels;
export const CROSSWALK_STATE_LABELS: Labels;
export const STATUS_LABELS: Labels;
export const LINK_STATE_LABELS: Labels;
export const COMPARISON_LABELS: Labels;
export const RULE_TEXT: Labels;
export const BOUNDARY_NOTE: string;
export const APPLICABILITY_NOTE: string;
export const COVERAGE_NOTE: string;
export const SOURCE_NOTE: string;
export const COMPARISON_NOTE: string;
export const OBSERVATIONAL_NOTE: string;
export function labelOf(labels: Labels, v: unknown): string;
export function boundaryOk(d: unknown): boolean;
export function isDocument(d: unknown): boolean;
export function isEdition(e: unknown): boolean;
export function isRequirement(q: unknown): boolean;
export function isApplicability(a: unknown): boolean;
export function isCrosswalk(x: unknown): boolean;
export function isCoverage(c: unknown): boolean;
export function failureMessage(o: ApiOutcome<unknown> | { kind: string }, what: string): string;
export function classifyRcwCatalogOutcome(o: ApiOutcome<unknown>): Classified<CatalogResponse>;
export function classifyRcwDocumentOutcome(o: ApiOutcome<unknown>, documentId: string): Classified<DocumentResponse>;
export function classifyRcwOverviewOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<OverviewResponse>;
export function classifyRcwCrosswalkDetailOutcome(o: ApiOutcome<unknown>, crosswalkId: string): Classified<CrosswalkDetailResponse>;
export function classifyRcwApplicabilityDetailOutcome(o: ApiOutcome<unknown>, assessmentId: string): Classified<ApplicabilityDetailResponse>;
export function classifyRcwCompareOutcome(o: ApiOutcome<unknown>): Classified<CompareResponse>;
export function classifyRcwSaveOutcome(o: ApiOutcome<unknown>, k: 'document' | 'edition' | 'requirement' | 'applicability' | 'crosswalk'): Classified<SaveResponse>;
export function downloadRcwExport(path: string, deps?: { fetch?: typeof fetch; apiBaseUrl?: string }): Promise<{ ok: true; bytes: ArrayBuffer; fileName: string; mediaType: string; contentSha256: string; digestChecked: boolean } | { ok: false; message: string }>;
export function countText(m: { numerator: number; denominator: number }, what: string): string;
export function statusTone(s: string): 'ok' | 'warn' | 'bad' | 'muted';
export function dispositionWording(disposition: string, classification: string): string;
export function applicableOffered(q: { referenceState: string }, d: { classification: string; documentStatus: string }): boolean;
