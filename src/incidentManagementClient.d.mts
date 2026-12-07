import type { ApiOutcome } from './apiClient.d.mts';

export interface Boundary {
  authorizationStatus: 'UNKNOWN'; riskDecisionEffect: 'NONE'; authorizationEffect: 'NONE'; incidentConfirmation: 'NOT_PERFORMED'; causalityInference: 'NOT_PERFORMED'; severityInference: 'NOT_PERFORMED';
  seriousIncidentDetermination: 'NOT_PERFORMED'; legalDeadlineCalculation: 'NOT_PERFORMED'; externalNotification: 'NONE'; technicalActionExecution: 'NONE'; alertEffect: 'NONE'; actorIdentity: 'UNVERIFIED'; [k: string]: string;
}
export interface Meta { boundary: Boundary; provenance?: Record<string, string> }
export interface Incident {
  incidentId: string; primarySystemId: string; revision: number; currentRevision: number; eventType: string; previousStatus: string | null; status: string; title: string; description: string; category: string;
  detectionSource: string; occurredAt: string | null; discoveredAt: string | null; reporterName: string; reporterVerification: 'UNVERIFIED'; reportedSeverity: string; classification: string;
  classificationRationale: string | null; severity: string; severityRationale: string | null; severityBasis: Record<string, string>; impactDescription: string | null; businessImpact: string | null;
  assignedOwner: string | null; investigationStatus: string; triageDueOn: string | null; regulatoryReviewRequired: boolean; reason: string | null; supportingReferences: string | null; declaredActor: string;
  actorVerification: 'UNVERIFIED'; closureRationale: string | null; closureDisposition: string | null; evidenceBasisState: string | null; evidenceException: string | null;
  actionDispositions: Array<{ actionId: string; disposition: string; note: string }> | null; unresolvedAtClosure: string[] | null; postReviewRevisionAtClosure: number | null;
  evidenceVerification: 'NOT_VERIFIED'; recordedAt: string; createdAt: string; updatedAt: string; incidentConfirmation: 'NOT_PERFORMED';
}
export interface IncidentSummary {
  incidentId: string; primarySystemId: string; role: 'PRIMARY' | 'AFFECTED'; title: string; description: string; category: string; detectionSource: string; status: string; classification: string; severity: string;
  reportedSeverity: string; investigationStatus: string; assignedOwner: string | null; triageDueOn: string | null; regulatoryReviewRequired: boolean; currentRevision: number; openActions: number; actionIds: string[]; createdAt: string; updatedAt: string;
}
export interface Overview {
  denominator: number; denominatorMeaning: string; open: number; closed: number; byStatus: Record<string, number>; bySeverity: Record<string, number>; byClassification: Record<string, number>; undeterminedSeverity: number;
}
export interface SourceLink {
  linkId: string; sourceType: string; sourceId: string; sourceSystemId: string | null; relationship: string; linkReason: string; evidenceBasis: string | null; limitations: string | null; declaredActor: string;
  actorVerification: 'UNVERIFIED'; sourceLabelAtLink: string; sourceRevisionAtLink: string; sourceStateAtLink: string | null; incidentRevisionAtLink: number; recordedAt: string; currentLabel: string | null;
  currentRevision: string | null; currentState: string | null; liveState: string; changedSinceLink: boolean | null; causalityInference: 'NOT_PERFORMED'; sourceRecordEffect: 'NONE';
}
export interface ActionEvidence { evidenceId: string; systemId: string; linkReason: string; statusAtRecord: string; sha256AtRecord: string; title: string | null; liveState: string; digestChanged: boolean | null }
export interface ResponseAction {
  actionId: string; incidentId: string; revision: number; currentRevision: number; eventType: string; actionType: string; description: string; owner: string; targetDate: string | null; status: string;
  statusReason: string | null; declaredCompletedOn: string | null; completionRationale: string | null; completionVerification: 'NOT_VALIDATED'; execution: 'NONE'; changeReason: string | null;
  declaredActor: string; actorVerification: 'UNVERIFIED'; incidentRevisionAtRecord: number; recordedAt: string; createdAt: string; updatedAt: string; open: boolean;
  evidenceLinks?: ActionEvidence[]; history?: ResponseAction[];
}
export interface ReportingReview {
  reviewId: string; seq: number; requirementId: string | null; editionId: string | null; requirementRevision: number | null; requirementLabelAtReview: string | null; jurisdiction: string | null; operatorRole: string;
  possibleRelevance: string | null; disposition: string; rationale: string | null; declaredReviewer: string | null; reviewerVerification: 'UNVERIFIED'; reviewDate: string | null; limitations: string | null;
  externalNotificationStatus: string; legalDetermination: 'NOT_PERFORMED'; deadlineCalculation: 'NOT_PERFORMED'; notificationSubmittedByPlatform: false; incidentRevisionAtReview: number; recordedAt: string;
}
export interface PostReview {
  revision: number; summary: string; rootCauseState: string; rootCause: string | null; evidenceBasis: string | null; contributingFactors: string | null; impactAssessment: string | null; responseEffectiveness: string | null;
  correctiveActionFindings: string | null; lessonsLearned: string | null; remainingUncertainties: string | null; followUpRecommendations: string | null; declaredReviewOwner: string; reviewOwnerVerification: 'UNVERIFIED';
  changeReason: string | null; incidentRevisionAtReview: number; recordedAt: string; causalityInference: 'NOT_PERFORMED';
}
export interface Alert { alertId: string; ruleId: string; severity: string; sourceRecordId: string; title: string; conditionState: string; acknowledgment: string; occurrence: number; firstDetectedAt: string; updatedAt: string }
export interface TimelineEvent { seq: number; eventType: string; subjectId: string; subjectRevision: number | null; incidentRevision: number; statusAfter: string; summary: string; declaredActor: string; actorVerification: 'UNVERIFIED'; recordedAt: string }
export interface Settings { [k: string]: unknown }
export interface ListResponse extends Meta {
  system: { id: string; name: string; lifecycleStage: string; revision: number }; incidents: IncidentSummary[]; total: number; filters: Record<string, string | null>; overview: Overview; evaluatedOn: string;
  settings: Settings; methods: Record<string, string>; limitations: string[]; ruleIds: string[];
}
export interface DetailResponse extends Meta {
  incident: Incident; role: 'PRIMARY' | 'AFFECTED'; primarySystem: { id: string; name: string | null; lifecycleStage: string | null }; affectedSystems: Array<{ systemId: string; name: string | null; lifecycleStage: string | null; addedRevision: number; recordedAt: string }>;
  history: Incident[]; links: SourceLink[]; actions: ResponseAction[]; reportingReviews: ReportingReview[]; reportingConcluded: boolean; postIncidentReviews: PostReview[]; admissibleEvidenceIds: string[];
  closureReadiness: { prerequisitesWithoutDispositions: Array<{ key: string; message: string }>; openActionIds: string[]; admissibleEvidenceCount: number; postReviewRevision: number } | null;
  unresolvedItems: string[]; allowedTransitions: string[]; alerts: Alert[]; evaluatedOn: string; settings?: Settings; methods?: Record<string, string>; limitations?: string[];
}
export interface TimelineResponse extends Meta { incidentId: string; primarySystemId: string; role: string; events: TimelineEvent[]; ordering: string }
export interface Candidate { sourceId: string; systemId: string | null; label: string; revision: string; state: string | null; liveState: string }
export interface CandidatesResponse extends Meta { incidentId: string; scopeSystemIds: string[]; candidates: Record<string, { items: Candidate[]; truncated: boolean }>; settings: Settings }
export interface SaveResponse extends Meta { replayed: boolean; subjectId: string; incidentId: string; detail: DetailResponse | null; monitoring: { triggered: boolean; [k: string]: unknown } }

export type Classified<T> = { ok: true; result: T } | { ok: false; message: string; code: string | null; fieldErrors: Record<string, string> | null; unmet: string[] | null };
type Labels = Readonly<Record<string, string>>;
export type IncKind = 'triage' | 'transitions' | 'closure' | 'links' | 'actions' | 'reporting-reviews' | 'post-incident-review' | 'timeline' | 'link-candidates' | 'export';

export function incPath(systemId: string, incidentId?: string, kind?: IncKind, id?: string): string;
export const CATEGORY_LABELS: Labels;
export const DETECTION_LABELS: Labels;
export const CLASSIFICATION_LABELS: Labels;
export const SEVERITY_LABELS: Labels;
export const SEVERITY_BASIS_LABELS: Labels;
export const STATUS_LABELS: Labels;
export const INVESTIGATION_LABELS: Labels;
export const EVENT_LABELS: Labels;
export const CLOSURE_DISPOSITION_LABELS: Labels;
export const OPEN_ACTION_DISPOSITION_LABELS: Labels;
export const EVIDENCE_BASIS_LABELS: Labels;
export const RELATIONSHIP_LABELS: Labels;
export const SOURCE_TYPE_LABELS: Labels;
export const LINK_STATE_LABELS: Labels;
export const ACTION_TYPE_LABELS: Labels;
export const ACTION_STATUS_LABELS: Labels;
export const REPORTING_DISPOSITION_LABELS: Labels;
export const NOTIFICATION_LABELS: Labels;
export const OPERATOR_ROLE_LABELS: Labels;
export const ROOT_CAUSE_LABELS: Labels;
export const ROLE_LABELS: Labels;
export const RULE_TEXT: Labels;
export const BOUNDARY_NOTE: string;
export const SEVERITY_NOTE: string;
export const LINK_NOTE: string;
export const ACTION_NOTE: string;
export const REPORTING_NOTE: string;
export const CLOSURE_NOTE: string;
export const COUNT_NOTE: string;
export function labelOf(labels: Labels, v: unknown): string;
export function boundaryOk(d: unknown): boolean;
export function isIncident(i: unknown): boolean;
export function isIncidentSummary(s: unknown): boolean;
export function isLink(l: unknown): boolean;
export function isAction(a: unknown): boolean;
export function isReportingReview(r: unknown): boolean;
export function isPostReview(p: unknown): boolean;
export function isEvent(e: unknown): boolean;
export function isOverview(o: unknown): boolean;
export function failureMessage(o: ApiOutcome, what: string): string;
export function classifyIncListOutcome(o: ApiOutcome, systemId: string): Classified<ListResponse>;
export function classifyIncDetailOutcome(o: ApiOutcome, incidentId: string): Classified<DetailResponse>;
export function classifyIncTimelineOutcome(o: ApiOutcome, incidentId: string): Classified<TimelineResponse>;
export function classifyIncCandidatesOutcome(o: ApiOutcome): Classified<CandidatesResponse>;
export function classifyIncSaveOutcome(o: ApiOutcome): Classified<SaveResponse>;
export function downloadIncExport(path: string, deps?: { fetch?: typeof fetch; apiBaseUrl?: string }): Promise<
  { ok: true; bytes: ArrayBuffer; fileName: string; mediaType: string; contentSha256: string; digestChecked: boolean } | { ok: false; message: string }>;
export function ofText(n: number, d: number, what: string): string;
export function severityTone(s: string): 'bad' | 'warn' | 'ok' | 'muted';
export function statusTone(s: string): 'bad' | 'warn' | 'ok' | 'muted';
export function transitionWording(from: string, to: string): string;
