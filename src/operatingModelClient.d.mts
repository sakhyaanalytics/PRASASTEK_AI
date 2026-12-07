// QUICKWIN-25 — types for the governance operating model client.
export type Resource = 'overview' | 'roles' | 'assignments' | 'forums' | 'schedules' | 'sessions' | 'escalations' | 'actions' | 'reference-candidates' | 'history' | 'export';
export type Collection = 'roles' | 'assignments' | 'forums' | 'schedules' | 'sessions' | 'escalations' | 'actions';
export const GOM_PATH: string;
export function gomPath(resource: Resource, id?: string, sub?: 'references' | 'outcomes', query?: Record<string, string>): string;

type Labels = Readonly<Record<string, string>>;
export const ROLE_CATEGORY_LABELS: Labels;
export const ACTIVITY_LABELS: Labels;
export const RACI_LABELS: Labels;
export const ACCOUNTABILITY_STATE_LABELS: Labels;
export const OWNERSHIP_STATE_LABELS: Labels;
export const SCOPE_KIND_LABELS: Labels;
export const RECORD_STATUS_LABELS: Labels;
export const ASSIGNMENT_STATUS_LABELS: Labels;
export const CADENCE_LABELS: Labels;
export const DUE_STATE_LABELS: Labels;
export const SESSION_STATUS_LABELS: Labels;
export const OUTCOME_TYPE_LABELS: Labels;
export const CONCERN_LABELS: Labels;
export const PRIORITY_LABELS: Labels;
export const ESCALATION_STATUS_LABELS: Labels;
export const ACTION_STATUS_LABELS: Labels;
export const ACTION_SOURCE_LABELS: Labels;
export const REFERENCE_TYPE_LABELS: Labels;
export const REFERENCE_STATE_LABELS: Labels;
export const EVENT_KIND_LABELS: Labels;
export const RULE_TEXT: Labels;
export const BOUNDARY_NOTE: string;
export const RACI_NOTE: string;
export const OUTCOME_NOTE: string;
export const ESCALATION_NOTE: string;
export const CALENDAR_NOTE: string;
export const METRICS_NOTE: string;
export const COLLECTIONS: Readonly<Record<Collection, { idKey: string; pattern: RegExp; statuses: Labels; label: string }>>;
export function labelOf(labels: Labels, v: unknown): string;

export interface Boundary { [k: string]: string }
export interface Meta { boundary: Boundary; provenance?: Record<string, string> }
export interface GomRecord {
  revision: number; currentRevision: number; status: string; eventType: string; changeReason: string | null; declaredActor: string; actorIdentity: 'DECLARED_IDENTITY_UNVERIFIED';
  recordedAt: string; scopeKind?: 'ENTERPRISE' | 'AI_SYSTEM'; scopeSystemId?: string | null; scopeKey?: string; createdAt?: string; updatedAt?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- revision fields differ per collection and are shape-checked at runtime
  [k: string]: any;
}
export interface Reference {
  referenceId: string; ownerKind: string; ownerId: string; sourceType: string; sourceId: string; sourceModule: string; sourceSystemId: string | null; sourceLabelAtLink: string;
  sourceRevisionAtLink: string; sourceStateAtLink: string | null; agendaTopic: string | null; reason: string; ownerRevisionAtLink: number; declaredActor: string; recordedAt: string;
  sourceEffect: 'NONE'; liveState: string; liveLabel: string | null; liveRevision: string | null; liveRecordState: string | null; changedSinceLink: boolean;
}
export interface Outcome {
  outcomeId: string; sessionId: string; outcomeType: string; subjectReferenceId: string | null; rationale: string; declaredDecisionOwner: string; ownerIdentity: 'DECLARED_IDENTITY_UNVERIFIED';
  supportingReference: string | null; supersedesOutcomeId: string | null; supersededBy: string | null; superseded: boolean; changeReason: string | null; authorizationEffect: 'NONE';
  approvalStatus: 'NOT_AN_APPROVAL'; sessionRevisionAtRecord: number; declaredActor: string; recordedAt: string;
}
export interface GomEvent {
  seq: number; recordKind: string; recordId: string; parentId: string | null; recordRevision: number | null; eventType: string; summary: string; scopeKey: string; declaredActor: string;
  actorIdentity: 'DECLARED_IDENTITY_UNVERIFIED'; recordedAt: string;
}
export interface Metric { count: number; denominator: number; value: string; population: string; note?: string }
export interface MatrixRole { assignmentId: string; roleId: string; roleTitle: string; roleStatus: string; declaredAssignee: string | null; identity: string; raci: string; revision: number }
export interface MatrixCell {
  scopeKey: string; activity: string; state: string; accountable: MatrixRole[]; responsible: MatrixRole[]; consulted: MatrixRole[]; informed: MatrixRole[]; inactiveRoleAssignments: MatrixRole[];
}
export interface OwnershipRow {
  systemId: string; systemName: string; lifecycleStage: string; qw11Owner: string; qw11OwnerAuthority: string; accountableAssignee: string | null; accountableRoleIds: string[]; state: string;
  gap: boolean; qw11OwnerChanged: false; note: string;
}
export interface Settings { [k: string]: unknown; activities: string[]; roleCategories: string[]; raciCodes: string[]; cadences: string[]; outcomeTypes: string[]; escalationConcerns: string[];
  accountabilityConcerns: string[]; priorities: string[]; escalationStatuses: string[]; actionStatuses: string[]; sessionStatuses: string[]; referenceTypes: Record<string, unknown> }
export interface OverviewResponse extends Meta {
  asOf: string; asOfSource: string; metrics: Record<string, Metric> & { noScoreComputed: string; asOf: string };
  matrix: { scopes: Array<{ scopeKey: string; systemName: string | null }>; cells: MatrixCell[] }; ownership: OwnershipRow[];
  schedules: Array<{ scheduleId: string; topic: string; forumId: string; scopeKey: string; nextReviewDate: string | null; cadence: string; status: string; dueState: string }>;
  overdueActions: Array<{ actionId: string; description: string; dueDate: string; declaredOwner: string; scopeKey: string; status: string }>;
  escalationsPastTarget: Array<{ escalationId: string; concernType: string; targetReviewDate: string; scopeKey: string; status: string }>;
  counts: Record<string, number>; settings: Settings; methods: Record<string, string>; limitations: string[]; ruleIds: string[];
}
export interface ListResponse extends Meta { collection: Collection; items: GomRecord[]; total: number; limit: number; offset: number; nextOffset: number | null; asOf: string }
export interface DetailResponse extends Meta {
  collection: Collection; record: GomRecord; history: GomRecord[]; references: Reference[]; events: GomEvent[]; asOf: string; settings: Settings; limitations: string[];
  outcomes?: Outcome[]; allowedTransitions?: string[]; actions?: GomRecord[]; dueState?: string; sessionIds?: string[]; assignments?: GomRecord[];
  role?: { roleId: string; title: string; status: string; declaredAssignee: string | null; currentRevision: number } | null;
}
export interface Candidate { sourceId: string; systemId: string | null; label: string; revision: string; state: string | null }
export interface CandidatesResponse extends Meta { scopeSystemId: string | null; candidates: Record<string, Candidate[]>; referenceTypes: Record<string, unknown>; note: string }
export interface HistoryResponse extends Meta { events: GomEvent[]; total: number; limit: number; offset: number; ordering: string }
export interface Monitoring { triggered: boolean; reason?: string; runId?: string; outcome?: string; newAlerts?: number; existingActive?: number; clearedAlerts?: number }
export interface SaveResponse extends Meta { replayed: boolean; subjectId: string; recordId: string; detail: DetailResponse; monitoring: Monitoring }

export type Failure = { ok: false; message: string; code: string | null; fieldErrors: Record<string, unknown> | null; unmet: string[] | null };
export type Classified<T> = { ok: true; result: T } | Failure;
export function boundaryOk(d: unknown): boolean;
export function isRecord(collection: Collection, r: unknown): boolean;
export function isReference(r: unknown): boolean;
export function isOutcome(o: unknown): boolean;
export function isEvent(e: unknown): boolean;
export function isMetric(m: unknown): boolean;
export function failureMessage(o: unknown, what: string): string;
export function classifyOverviewOutcome(o: unknown): Classified<OverviewResponse>;
export function classifyListOutcome(o: unknown, collection: Collection): Classified<ListResponse>;
export function classifyDetailOutcome(o: unknown, collection: Collection, id: string): Classified<DetailResponse>;
export function classifyCandidatesOutcome(o: unknown): Classified<CandidatesResponse>;
export function classifyHistoryOutcome(o: unknown): Classified<HistoryResponse>;
export function classifySaveOutcome(o: unknown, collection: Collection): Classified<SaveResponse>;
export function downloadGomExport(path: string, deps?: { fetch?: typeof fetch; apiBaseUrl?: string }): Promise<
  | { ok: true; bytes: ArrayBuffer; fileName: string; mediaType: string; contentSha256: string; digestChecked: boolean }
  | { ok: false; message: string }>;
export function accountabilityTone(s: string): 'ok' | 'warn' | 'bad' | 'muted';
export function dueTone(s: string): 'ok' | 'warn' | 'bad' | 'muted';
export function metricText(m: { value: string }): string;
export function transitionWording(to: string, labels: Labels): string;
