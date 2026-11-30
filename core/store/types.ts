import type { z } from "zod";
import type {
  ApiErrorCode,
  briefItemSchema,
  clashSchema,
  entryKindSchema,
  historyDigestSchema,
  languageSchema,
  speakerSchema,
  TaskResponseOf,
} from "../contract";
import type { ResolutionConfidence, ResolvedMedicineIngredient } from "../meds";

export const STORE_SCHEMA_VERSION = 1 as const;
export const STORE_EXPORT_FORMAT = "mentioned.export" as const;
export const STORE_EXPORT_VERSION = 1 as const;

export type Language = z.infer<typeof languageSchema>;
export type Speaker = z.infer<typeof speakerSchema>;
export type EntryKind = z.infer<typeof entryKindSchema>;
export type BriefItem = z.infer<typeof briefItemSchema>;
export type HistoryDigest = z.infer<typeof historyDigestSchema>;
export type WireClash = z.infer<typeof clashSchema>;

export type TranscriptSegment = TaskResponseOf<"fullStt">["segments"][number];
export type VisitAfterData = TaskResponseOf<"visitAfter">;
export type VisitCatchData = TaskResponseOf<"visitCatch">;
export type ResearchLookupData = TaskResponseOf<"researchLookup">;

/** What the person confirmed from a visit. Follow-up stays in their words. */
export interface ConfirmedAfterVisit {
  medicines: Array<{
    name: string;
    doseAsSaid?: string;
    timingAsSaid?: string;
    quote: string;
    medicineId: string;
    /** True when this save created the medicine row. An existing list row is left alone. */
    created: boolean;
  }>;
  instructions: Array<{ text: string; quote: string }>;
  followUp?: { whenAsSaid: string; quote: string };
}

export interface VisitResearchResult {
  claim: string;
  result: ResearchLookupData;
}
export type SessionAfterData = TaskResponseOf<"sessionAfter">;

export type StoreLifecycle = "uninitialized" | "seeded" | "cleared";
export type HistoryDigestScope = "body" | "mind";

export interface StoreMeta {
  id: "state";
  schemaVersion: number;
  lifecycle: StoreLifecycle;
  seededAt?: string;
  updatedAt: string;
}

/** One message of the conversation a record came from. Kept on the device; never part of an AI digest. */
export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
}

export interface BodyEntry {
  id: string;
  at: string;
  kind: "symptom" | "other";
  title: string;
  onsetAsSaid?: string;
  severityAsSaid?: string;
  betterWorseAsSaid?: string;
  notes?: string;
  conversation?: ConversationTurn[];
  createdAt: string;
  updatedAt: string;
}

export interface ReportRecord {
  id: string;
  at: string;
  title: string;
  sourceAsSaid?: string;
  notes?: string;
  conversation?: ConversationTurn[];
  createdAt: string;
  updatedAt: string;
}

export interface StoredMedicineResolution {
  confidence: ResolutionConfidence;
  brandId?: string;
  brandName?: string;
  genericId?: string;
  genericName?: string;
  matchedName?: string;
  ingredients: ResolvedMedicineIngredient[];
  familyName?: string;
  ambiguousFamily?: boolean;
  unresolvedVariant?: boolean;
  strengthMismatch?: boolean;
}

export interface MedicineRecord {
  id: string;
  phraseAsSaid: string;
  name: string;
  resolved?: StoredMedicineResolution;
  doseAsSaid?: string;
  timingAsSaid?: string;
  startedAt?: string;
  stoppedAt?: string;
  notes?: string;
  origin: "user" | "visit";
  visitId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AllergyRecord {
  id: string;
  at: string;
  substance: string;
  reactionAsSaid?: string;
  notes?: string;
  conversation?: ConversationTurn[];
  createdAt: string;
  updatedAt: string;
}

export type VisitStatus = "planned" | "in_progress" | "completed";

export interface VisitUncertainRange {
  segmentIndex: number;
  startMs: number;
  endMs: number;
  /** Retained for loading/validating stored IndexedDB records from older builds; always written false. */
  usedLiveFallback: boolean;
  reasonCode?: ApiErrorCode;
  reasonMessage?: string;
  retryAfterSeconds?: number;
  emptyFullPass?: boolean;
}

export interface VisitRecord {
  id: string;
  status: VisitStatus;
  at: string;
  scheduledAt?: string;
  title: string;
  doctorOrClinicAsSaid?: string;
  consentGiven: boolean;
  consentAt?: string;
  clashCheckOverride?: boolean;
  transcriptSegments: TranscriptSegment[];
  uncertainRanges?: VisitUncertainRange[];
  hasUntranscribedParts?: boolean;
  /** Retained for loading/validating stored IndexedDB records from older builds. */
  usedLiveFallback?: boolean;
  crisisDetected?: boolean;
  afterNotes?: string;
  afterExtracted?: VisitAfterData;
  afterConfirmed?: ConfirmedAfterVisit;
  researchResults?: VisitResearchResult[];
  audioId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VisitBriefRecord {
  id: string;
  visitId: string;
  at: string;
  language: Language;
  items: BriefItem[];
  mentionedItems: { id: string; quote: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface VisitQuestionRecord {
  id: string;
  visitId?: string;
  at: string;
  text: string;
  status: "open" | "asked" | "answered";
  source: "user" | "ai";
  createdAt: string;
  updatedAt: string;
}

export interface CatchReportRecord {
  id: string;
  visitId: string;
  briefId?: string;
  at: string;
  language: Language;
  report: VisitCatchData;
  clashesChecked: WireClash[];
  createdAt: string;
  updatedAt: string;
}

export interface MindCheckInRecord {
  id: string;
  at: string;
  mood?: string;
  sleep?: string;
  energy?: string;
  stress?: string;
  themes: string[];
  whatHappened?: string;
  summary: string;
  conversation?: ConversationTurn[];
  createdAt: string;
  updatedAt: string;
}

export interface MindThemeRecord {
  id: string;
  name: string;
  firstSeenAt: string;
  lastSeenAt: string;
  count: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TherapySuggestedItem {
  id: string;
  text: string;
  quote?: string;
  tried?: boolean;
}

export interface TherapyTopic {
  id: string;
  text: string;
}

export interface TherapySessionRecord {
  id: string;
  status: VisitStatus;
  at: string;
  scheduledAt?: string;
  title: string;
  consentGiven: boolean;
  consentAt?: string;
  plannedTopics: TherapyTopic[];
  transcriptSegments: TranscriptSegment[];
  notes: { text: string; quote: string }[];
  suggestedToTry: TherapySuggestedItem[];
  topicsNotReached: { id: string }[];
  reflectionPrompt?: string;
  audioId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AudioRecord {
  id: string;
  ownerKind: "visit" | "therapy" | "tell" | "mind";
  ownerId: string;
  at: string;
  mimeType: string;
  data: Uint8Array;
  durationMs?: number;
  createdAt: string;
}

export interface UserSettings {
  language: Language;
  clashCheckEnabled: boolean;
  researchModeEnabled: boolean;
  voiceEnabled: boolean;
  updatedAt: string;
}

export interface HistoryDigestOptions {
  /** Exclude this visit id (the visit being prepared/caught/reopened) from pastVisits. */
  excludeVisitId?: string;
  /** Exclude visits dated strictly after this ISO timestamp from pastVisits. */
  beforeVisitAt?: string;
}

export interface StoreDataPayload {
  entries: BodyEntry[];
  medicines: MedicineRecord[];
  allergies: AllergyRecord[];
  reports: ReportRecord[];
  visits: VisitRecord[];
  visitBriefs: VisitBriefRecord[];
  visitQuestions: VisitQuestionRecord[];
  catchReports: CatchReportRecord[];
  mindCheckIns: MindCheckInRecord[];
  mindThemes: MindThemeRecord[];
  therapySessions: TherapySessionRecord[];
}

export interface StoreExportV1 {
  format: typeof STORE_EXPORT_FORMAT;
  version: typeof STORE_EXPORT_VERSION;
  exportedAt: string;
  settings: UserSettings;
  data: StoreDataPayload;
}
