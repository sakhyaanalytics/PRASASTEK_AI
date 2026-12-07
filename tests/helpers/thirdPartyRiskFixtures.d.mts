// Types for the QUICKWIN-22 synthetic third-party risk fixtures (used by the TypeScript UI tests).
type Rec = Record<string, unknown>;
export const key: () => string;
export const supplierBody: (over?: Rec) => Rec;
export const offeringBody: (over?: Rec) => Rec;
export const dependencyBody: (supplierId: string, offeringId: string, over?: Rec) => Rec;
export function assessmentContent(o?: { answers?: Record<string, string>; evidence?: Record<string, string[]>; controls?: Record<string, string>; controlEvidence?: Record<string, string[]>;
  links?: Array<Rec>; omitAnswers?: string[]; omitControls?: string[]; over?: Rec }): Rec;
export const requiredEvidence: (evidenceIds: string[]) => Record<string, string[]>;
export const evidenceBody: (title?: string) => Rec;
export const systemBody: (name?: string) => Rec;
export const QUESTION_IDS: readonly string[];
