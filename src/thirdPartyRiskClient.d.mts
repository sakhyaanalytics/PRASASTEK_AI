import type { ApiOutcome } from './apiClient.d.mts';

export interface Declared { recordedBy: null; actorVerification: 'unverified'; verification: 'NOT_VERIFIED'; recordBasis: 'RECORDED_DECLARATION'; identityStatus?: string }
export interface Measure { numerator: number; denominator: number; value: number | null; calculable: boolean; definition: string }
export interface Boundary { authorizationStatus: 'UNKNOWN'; riskDecisionEffect: 'NONE'; authorizationEffect: 'NONE'; supplierApproval: 'NOT_SUPPORTED'; supplierVerification: 'NOT_SUPPORTED'; certificationVerification: 'NOT_SUPPORTED'; externalDiscovery: 'NONE'; actorIdentity: 'UNVERIFIED'; [k: string]: string }
export interface Meta { boundary: Boundary; provenance?: Record<string, string> }
export interface Supplier extends Declared {
  supplierId: string; currentRevision: number; relationshipStatus: string; name: string; classification: string; serviceRole: string; description: string; declaredJurisdiction: string | null; relationshipOwner: string;
  criticality: string; declaredProviderGroup: string | null; declaredAliases: string[]; subprocessorDisclosure: string; provenanceType: string; provenanceDescription: string; createdAt: string; updatedAt: string; recordedAt?: string;
  offeringCount?: number; subprocessorDeclarationCount?: number; activeDependencies?: number; systemsWithActiveDependency?: number;
}
export interface SupplierRevision extends Supplier { revision: number; eventType: 'RECORDED' | 'REVISED' | 'RETIRED'; changeReason: string | null }
export interface Offering extends Declared {
  offeringId: string; supplierId: string; currentRevision: number; offeringStatus: string; name: string; offeringType: string; description: string; declaredVersion: string | null; deploymentModel: string; dataProcessingRole: string;
  operationalCriticality: string; provenanceType: string; provenanceDescription: string; createdAt: string; updatedAt: string;
}
export interface OfferingRevision extends Offering { revision: number; eventType: string; changeReason: string | null; recordedAt?: string }
export interface Subprocessor extends Declared {
  subprocessorId: string; supplierId: string; supplierName: string; subprocessorSupplierId: string | null; subprocessorName: string; resolution: 'REGISTERED_SUPPLIER' | 'UNRESOLVED_DECLARED_NAME'; offeringId: string | null;
  currentRevision: number; declarationStatus: 'ACTIVE' | 'RETIRED_RECORDED'; role: string; basis: string; basisDescription: string; provenanceType: string; createdAt: string; updatedAt: string;
}
export interface Currency { currency: 'CURRENT_RECORDED' | 'REASSESSMENT_DUE' | 'CONTEXT_CHANGED' | 'REASSESSMENT_DATE_NOT_DECLARED'; reassessmentOverdue: boolean; contextChanges: string[]; nextReassessmentDate: string | null; evaluatedOn: string }
export interface Completeness { level: 'COMPLETE_RECORDED' | 'PARTIAL' | 'INSUFFICIENT'; numerator: number; denominator: number; unknownCount: number; notEvaluatedCount: number; missingCount: number }
export interface AssessmentSummary {
  assessmentId: string; currentRevision: number; assessmentDate: string; reviewDisposition: string; integrity: 'VERIFIED' | 'DIGEST_MISMATCH'; nextReassessmentDate: string | null; currency?: Currency;
  completeness?: Completeness; exposureLevels?: Record<string, string>; evidenceProblemCount?: number; recordedContractualGaps?: number;
}
export interface Dependency extends Declared {
  dependencyId: string; systemId: string; supplierId: string; offeringId: string; currentRevision: number; dependencyStatus: 'ACTIVE' | 'RETIRED_RECORDED'; purpose: string; dependencyRole: string; materiality: string;
  requirement: 'MANDATORY' | 'OPTIONAL'; dataUseContext: string; alternativeProvider: string; lineageComponentId: string | null; evidenceId: string | null; provenanceType: string; provenanceDescription: string;
  pinnedSupplierRevision: number; pinnedOfferingRevision: number; supplierName: string; supplierStatus: string; supplierCurrentRevision: number; offeringName: string; offeringStatus: string; offeringCurrentRevision: number;
  createdAt: string; updatedAt: string; runtimeConfirmation: 'NOT_CONFIRMED'; assessment?: AssessmentSummary | null;
}
export interface DependencyRevision { dependencyId: string; revision: number; eventType: string; dependencyStatus: string; requirement: string; materiality: string; dataUseContext: string; alternativeProvider: string; lineageComponentId: string | null; supplierRevision: number; offeringRevision: number; changeReason: string | null; recordedAt: string; recordedBy: null; actorVerification: 'unverified' }
export interface Dimension { level: string; reason?: string; numerator?: number; denominator?: number; notEvaluated?: number; inputs?: unknown; rule: string; uncertainQuestionIds?: string[]; gapControlIds?: string[] }
export interface Exposure { calculationVersion: string; statement: string; dimensions: Record<string, Dimension>; assessmentCompleteness: Completeness & { rule: string } }
export interface AnswerState { questionId: string; domain: string; response: string; missing: boolean; rationale: string | null; evidenceExpectation: string; evidenceIds: string[]; evidenceAdequacy: string; completion: string }
export interface ControlState { controlId: string; title: string; status: string; missing: boolean; note: string | null; evidenceIds: string[]; recordedGap: boolean; evidenceAdequacy: string }
export interface EvidenceLink { evidenceId: string; linkReason: string; declaredIssuedOn: string | null; declaredExpiresOn: string | null; statusAtRecord: string; sha256AtRecord: string | null; liveState: string; title: string | null; contentChangedSinceLink: boolean; claimVerification: 'NOT_VERIFIED' }
export interface Gaps { missingAnswers: string[]; notEvaluated: string[]; unknownResponses: string[]; requiredEvidenceNotLinked: string[]; evidenceUnavailable: Array<{ evidenceId: string; state: string }>; contractualGaps: Array<{ controlId: string; status: string }>; contractualEvidenceUnavailable: string[]; controlsNotEvaluated: string[] }
export interface AssessmentView {
  assessmentId: string; revision: number; systemId: string; dependencyId: string; pinned: { dependencyRevision: number; supplierId: string; supplierRevision: number; offeringId: string; offeringRevision: number; questionnaireVersion: string; controlCatalogVersion: string };
  contentSha256: string; integrity: 'VERIFIED' | 'DIGEST_MISMATCH'; assessmentDate: string; reviewDisposition: string; nextReassessmentDate: string | null; materialChange: boolean; revisionReason: string | null; recordedAt: string;
  evidenceLinks: EvidenceLink[]; dispositionEffect: string; recordedBy: null; actorVerification: 'unverified'; derivable: boolean; content: Record<string, unknown> | null; declaredAssessor?: string; findings?: string[];
  dispositionNote?: string | null; answerStates?: AnswerState[]; controlStates?: ControlState[]; exposure?: Exposure; gaps?: Gaps; pinnedDependencyAttributes?: Record<string, string>; currency?: Currency;
}
export interface Question { questionId: string; domain: string; text: string; answerType: string; evidenceExpectation: 'REQUIRED_FOR_AFFIRMATIVE' | 'OPTIONAL' }
export interface Settings {
  supplierClassifications: string[]; supplierStatuses: string[]; criticalityLevels: string[]; subprocessorDisclosures: string[]; declarableProvenance: string[]; offeringTypes: string[]; deploymentModels: string[];
  dataProcessingRoles: string[]; offeringStatuses: string[]; dependencyRoles: string[]; requirements: string[]; dataUseContexts: string[]; alternativeProviderStates: string[]; recordStatuses: string[]; responses: string[];
  rationaleResponses: string[]; controlStatuses: string[]; dispositions: string[]; subprocessorRoles: string[]; subprocessorBases: string[];
  questionnaire: { version: string; basis: string; statement: string; domains: Array<{ domainId: string; title: string }>; questions: Question[] };
  controlCatalog: { version: string; statement: string; controls: Array<{ controlId: string; title: string }> };
  limits: Record<string, number>; textLimits: Record<string, { min: number; max: number }>; maxRequestBytes: number;
}
export interface SupplierListResponse extends Meta { suppliers: Supplier[]; total: number; filtered?: number; filters: Record<string, string | null>; settings: Settings; methods?: Record<string, string>; limitations?: string[] }
export interface SupplierDetailResponse extends Meta {
  supplier: Supplier; revisions: SupplierRevision[]; offerings: Offering[]; subprocessors: Subprocessor[]; declaredAsSubprocessorBy: Subprocessor[];
  dependencySummary: { active: number; retired: number; systemsWithActiveDependency: string[]; linkedSystems: Array<{ systemId: string; name: string; lifecycleStage: string; dependencyId: string; offeringId: string; offeringName: string; requirement: string; materiality: string; dependencyStatus: string; runtimeConfirmation: 'NOT_CONFIRMED' }> };
  aliasAdvisories: Array<{ supplierId: string; name: string; matchedAlias?: string; merged: false }>;
}
export interface OfferingDetailResponse extends Meta { offering: Offering; revisions: OfferingRevision[] }
export interface ConcentrationRow {
  supplierId: string; name: string; relationshipStatus: string; declaredProviderGroup: string | null; supplierCriticality: string; systemsWithActiveDependency: Measure; activeDependencies: number; mandatoryDependencies: Measure;
  systemsWithMandatoryDependency: number; systemsDeclaredCritical: Measure; systemsDeclaredHighOrCritical: number; singleProviderDependencies: Measure; missingAlternativeDeclarations: Measure; unknownCriticality: Measure;
  offeringsInUse: Array<{ offeringId: string; name: string; systems: number }>; thresholdReached: boolean; dependentSystemIds: string[];
}
export interface Concentration {
  calculationVersion: string; threshold: number; statement: string; denominators: { systemsWithAnyActiveDependency: number; registeredSystems: number; activeDependenciesCounted: number };
  exclusions: { retiredDependencies: number; dependenciesOfRetiredSystems: number; dependenciesOnRetiredSuppliers: number; retiredSuppliers: string[] }; suppliers: ConcentrationRow[];
  providerGroups: Array<{ declaredProviderGroup: string; supplierIds: string[]; basis: 'DECLARED_PROVIDER_GROUP'; systemsWithActiveDependency: Measure; mandatoryDependencies: number; activeDependencies: number }>; suppliersAtOrAboveThreshold: string[];
}
export interface ConcentrationResponse extends Meta { concentration: Concentration; method: string }
export interface ImpactPath { basis: 'DIRECT_RECORDED_DEPENDENCY' | 'VIA_DECLARED_SUBPROCESSOR'; viaSupplierId: string; viaSupplierName: string; depth: number; subprocessorDeclarationIds: string[]; dependencyId: string; offeringId: string; offeringName: string; requirement: string; materiality: string }
export interface Impact {
  calculationVersion: string; supplierId: string; statement: string; potentiallyAffectedSystems: Array<{ systemId: string; name: string; lifecycleStage: string; paths: ImpactPath[] }>; directSystems: number; indirectOnlySystems: number;
  suppliersReached: Array<{ supplierId: string; name: string; depth: number }>; unresolvedDeclaredSubprocessors: string[]; completeness: 'COMPLETE_FOR_RECORDED_DATA' | 'INCOMPLETE'; depthLimit: number;
  lineage: { linkedComponents: Array<{ systemId: string; dependencyId: string; lineageComponentId: string; recordedRelationships: Array<Record<string, unknown>> }>; downstreamSystems: Array<{ systemId: string; name: string; dependsOnSystemId: string; basis: string }>; statement: string };
}
export interface ImpactResponse extends Meta { impact: Impact; method: string }
export interface QuestionnaireResponse extends Meta { current: { version: string; integrity: 'VERIFIED'; questionnaire: Settings['questionnaire']; controlCatalog: Settings['controlCatalog']; questionnaireSha256: string; recordedAt: string }; versions: Array<{ questionnaireVersion: string; questionnaireSha256: string; recordedAt: string }>; currentVersion: string; settings: Settings }
export interface OverviewResponse extends Meta {
  systemId: string; system: { id: string; name: string; lifecycleStage: string }; dependencies: Dependency[]; total?: number; evaluatedOn: string;
  counts: { dependencies: number; active: number; mandatoryActive: number; withoutAssessment: number; reassessmentDue: number; contextChanged: number; suppliers: number };
  questionnaireVersion: string; methods: Record<string, string>; limitations: string[]; ruleIds: string[]; settings: Settings;
}
export interface DependencyDetailResponse extends Meta { systemId: string; dependency: Dependency; revisions: DependencyRevision[]; assessment: AssessmentSummary | null }
export interface AssessmentResponse extends Meta {
  assessmentId: string; systemId: string; dependencyId: string; currentRevision: number; supplierId: string; supplierName: string; offeringId: string; offeringName: string; dependencyStatus: string; latest: AssessmentView;
  revisions: Array<{ revision: number; assessmentDate: string; reviewDisposition: string; nextReassessmentDate: string | null; materialChange: boolean; revisionReason: string | null; contentSha256: string; questionnaireVersion: string; dependencyRevision: number; recordedAt: string }>;
  methods: Record<string, string>;
}
export interface AssessmentRevisionResponse extends Meta { systemId: string; revision: AssessmentView }
export interface LineageCandidatesResponse { systemId: string; candidates: Array<{ componentId: string; category: string; revision: number; displayName: string; [k: string]: unknown }>; statement: string }
export interface MonitoringResponse {
  systemId: string; available: boolean; conditions: Array<Record<string, unknown> & { kind: string; suspended: boolean }>; evaluatedOn?: string; ruleIds: string[]; note: string;
  alerts: Array<{ alertId: string; ruleId: string; severity: string; sourceRecordId: string; title: string; conditionState: string; acknowledgment: string; occurrence: number; firstDetectedAt: string; updatedAt: string }>;
  counts: { withoutAssessment: number; evidenceProblems: number; reassessmentDue: number; contractualGaps: number; concentration: number; suspended: number };
}
export interface SaveResponse extends Meta {
  supplier?: Supplier; offering?: Offering; subprocessor?: Subprocessor; dependency?: Dependency; assessment?: AssessmentResponse; replayed: boolean; retired?: boolean; unresolved?: boolean;
  aliasAdvisories?: Array<{ supplierId: string; name: string; merged: false }>; monitoring: { triggered: boolean; newAlerts?: number; clearedAlerts?: number; reason?: string };
}
export type Classified<T> = { ok: true; result: T } | { ok: false; message: string; code: string | null; fieldErrors: Record<string, string> | null; existingId: string | null; cycle?: string[] | null };

export function withQuery(path: string, params: Record<string, string | number | null | undefined>): string;
export function tprPath(systemId: string, kind?: string, id?: string, sub?: string, rev?: string | number): string;
export function tprDirPath(kind: 'suppliers' | 'concentration' | 'questionnaire' | 'export', supplierId?: string, sub?: 'offerings' | 'subprocessors' | 'impact', itemId?: string): string;
export const CLASSIFICATION_LABELS: Readonly<Record<string, string>>;
export const SUPPLIER_STATUS_LABELS: Readonly<Record<string, string>>;
export const CRITICALITY_LABELS: Readonly<Record<string, string>>;
export const DISCLOSURE_LABELS: Readonly<Record<string, string>>;
export const PROVENANCE_LABELS: Readonly<Record<string, string>>;
export const OFFERING_TYPE_LABELS: Readonly<Record<string, string>>;
export const DEPLOYMENT_LABELS: Readonly<Record<string, string>>;
export const PROCESSING_ROLE_LABELS: Readonly<Record<string, string>>;
export const OFFERING_STATUS_LABELS: Readonly<Record<string, string>>;
export const ROLE_LABELS: Readonly<Record<string, string>>;
export const REQUIREMENT_LABELS: Readonly<Record<string, string>>;
export const DATA_USE_LABELS: Readonly<Record<string, string>>;
export const ALTERNATIVE_LABELS: Readonly<Record<string, string>>;
export const RECORD_STATUS_LABELS: Readonly<Record<string, string>>;
export const RESPONSE_LABELS: Readonly<Record<string, string>>;
export const CONTROL_STATUS_LABELS: Readonly<Record<string, string>>;
export const DISPOSITION_LABELS: Readonly<Record<string, string>>;
export const SUBPROCESSOR_ROLE_LABELS: Readonly<Record<string, string>>;
export const BASIS_LABELS: Readonly<Record<string, string>>;
export const EXPOSURE_LABELS: Readonly<Record<string, string>>;
export const COMPLETENESS_LABELS: Readonly<Record<string, string>>;
export const CURRENCY_LABELS: Readonly<Record<string, string>>;
export const LINK_STATE_LABELS: Readonly<Record<string, string>>;
export const ADEQUACY_LABELS: Readonly<Record<string, string>>;
export const DIMENSION_LABELS: Readonly<Record<string, string>>;
export const RULE_TEXT: Readonly<Record<string, string>>;
export const SUPPLIER_NOTE: string;
export const DEPENDENCY_NOTE: string;
export const ANSWER_NOTE: string;
export const CONTROL_NOTE: string;
export const INDICATOR_NOTE: string;
export const CONCENTRATION_NOTE: string;
export const IMPACT_NOTE: string;
export const DISPOSITION_NOTE: string;
export const OBSERVATIONAL_NOTE: string;
export function labelOf(labels: Readonly<Record<string, string>>, v: unknown): string;
export function boundaryOk(d: unknown): boolean;
export function isSupplier(s: unknown): boolean;
export function isOffering(o: unknown): boolean;
export function isSubprocessor(x: unknown): boolean;
export function isDependency(d: unknown): boolean;
export function isMeasure(m: unknown): boolean;
export function isExposure(x: unknown): boolean;
export function isAssessmentView(v: unknown): boolean;
export function failureMessage(o: ApiOutcome<unknown> | { kind: string }, what: string): string;
export function classifyTprSupplierListOutcome(o: ApiOutcome<unknown>): Classified<SupplierListResponse>;
export function classifyTprSupplierDetailOutcome(o: ApiOutcome<unknown>, supplierId: string): Classified<SupplierDetailResponse>;
export function classifyTprOfferingDetailOutcome(o: ApiOutcome<unknown>, offeringId: string): Classified<OfferingDetailResponse>;
export function classifyTprConcentrationOutcome(o: ApiOutcome<unknown>): Classified<ConcentrationResponse>;
export function classifyTprImpactOutcome(o: ApiOutcome<unknown>, supplierId: string): Classified<ImpactResponse>;
export function classifyTprQuestionnaireOutcome(o: ApiOutcome<unknown>): Classified<QuestionnaireResponse>;
export function classifyTprOverviewOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<OverviewResponse>;
export function classifyTprDependencyDetailOutcome(o: ApiOutcome<unknown>, dependencyId: string): Classified<DependencyDetailResponse>;
export function classifyTprAssessmentOutcome(o: ApiOutcome<unknown>, assessmentId: string): Classified<AssessmentResponse>;
export function classifyTprAssessmentRevisionOutcome(o: ApiOutcome<unknown>, assessmentId: string, revision: number): Classified<AssessmentRevisionResponse>;
export function classifyTprLineageCandidatesOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<LineageCandidatesResponse>;
export function classifyTprMonitoringOutcome(o: ApiOutcome<unknown>, systemId: string): Classified<MonitoringResponse>;
export function classifyTprSaveOutcome(o: ApiOutcome<unknown>, k: 'supplier' | 'offering' | 'subprocessor' | 'dependency' | 'assessment'): Classified<SaveResponse>;
export function downloadTprExport(path: string, deps?: { fetch?: typeof fetch; apiBaseUrl?: string }): Promise<{ ok: true; bytes: ArrayBuffer; fileName: string; mediaType: string; contentSha256: string; digestChecked: boolean } | { ok: false; message: string }>;
export function measureText(m: { numerator: number; denominator: number; value: number | null }): string;
export function exposureTone(l: string): 'ok' | 'warn' | 'bad' | 'muted';
export function currencyTone(c: string): 'ok' | 'warn' | 'bad';
export function byDomain<T extends { domain: string }>(states: T[], domains: Array<{ domainId: string; title: string }>): Array<{ domainId: string; title: string; states: T[] }>;
