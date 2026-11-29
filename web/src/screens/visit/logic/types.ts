import type { ApiError } from "@mentioned/core/contract";
import type { ClashCheckResult, ClashRecord, DuplicateIngredientClash, NotCoveredPair, ResolvedMedicine, SeverityLevel } from "@mentioned/core/meds";
import type {
  BriefItem,
  CatchReportRecord,
  HistoryDigest,
  Language,
  MedicineRecord,
  TranscriptSegment,
  VisitAfterData,
  VisitBriefRecord,
  VisitRecord,
  WireClash,
} from "@mentioned/core/store";

export type VisitStage = "prepare" | "consent" | "live" | "ending" | "catch";

export type VisitProcessingStep =
  | "saving"
  | "checking_medicines"
  | "preparing_brief"
  | "writing_report";

export const BRIEF_USER_ID_PREFIX = "bi-usr-";
export const BRIEF_EDITED_ID_PREFIX = "bi-edt-";
export const BRIEF_AI_ID_PREFIX = "bi-ai-";

export const DDINTER_CREDIT =
  "Interaction data from DDInter 2.0 (CBDD, Central South University), licensed under CC BY-NC-SA 4.0.";

export const DOCTORS_JUDGEMENT_NOTE =
  "Your doctor's judgement always comes first. Mentioned does not give medical advice or diagnose — use this to ask your doctor.";

export interface UncertainRange {
  segmentIndex: number;
  startMs: number;
  endMs: number;
  usedLiveFallback: boolean;
  reason?: ApiError;
  emptyFullPass?: boolean;
}

export interface MergedTranscriptResult {
  segments: TranscriptSegment[];
  plainText: string;
  uncertainRanges: UncertainRange[];
  hasUntranscribedAudio: boolean;
  usedAnyLiveFallback: boolean;
}

export interface VisitClashSummary {
  enabled: boolean;
  clashResult: ClashCheckResult | null;
  wireClashes: WireClash[];
  clashByWireId: Map<string, ClashRecord>;
  duplicateIngredients: DuplicateIngredientClash[];
  notCovered: NotCoveredPair[];
  unresolvedMedicines: ResolvedMedicine[];
  checkedNoneCount: number;
}

export interface ReconciledClashItem {
  id: string;
  clash: ClashRecord;
  aiExplanation?: string;
}

export interface ReconciledClashGroup {
  key: string;
  productA: string;
  productB: string;
  highestSeverity: SeverityLevel;
  items: ReconciledClashItem[];
}

export interface ReconciledBriefGapItem {
  id: string;
  kind: BriefItem["kind"];
  text: string;
  sourceLabel: string;
  partlyCovered?: boolean;
  heardQuote?: string;
}

export interface ReconciledMedicineGapItem {
  id: string;
  name: string;
  doseAsSaid?: string;
  timingAsSaid?: string;
  sourceLabel: string;
}

export interface AmbiguousMedicineMention {
  medicineId: string;
  medicineName: string;
  matchedText: string;
  quote: string;
  ambiguous: boolean;
}

export interface ReconciledBetterAnswer {
  questionId: string;
  questionText: string;
  historyId: string;
  historySourceLabel: string;
  text: string;
}

export interface ReconciledCatchReport {
  clashCheckEnabled: boolean;
  clashes: ReconciledClashItem[];
  gradedClashGroups: ReconciledClashGroup[];
  ungradedClashGroups: ReconciledClashGroup[];
  duplicateIngredients: DuplicateIngredientClash[];
  notCovered: NotCoveredPair[];
  unresolvedMedicines: ResolvedMedicine[];
  checkedNoneCount: number;
  neverMentioned: ReconciledBriefGapItem[];
  partlyCoveredItems: ReconciledBriefGapItem[];
  questionsUnasked: ReconciledBriefGapItem[];
  partlyCoveredQuestions: ReconciledBriefGapItem[];
  medicinesNeverMentioned: ReconciledMedicineGapItem[];
  possiblyMentionedMedicines: AmbiguousMedicineMention[];
  unknownItems: ReconciledBriefGapItem[];
  unknownMedicines: ReconciledMedicineGapItem[];
  betterAnswers: ReconciledBetterAnswer[];
  hasBrief: boolean;
  loggedItemsChecked: boolean;
  questionsChecked: boolean;
  briefPrepareError?: ApiError;
  hasUntranscribedParts: boolean;
  noSpeechHeard: boolean;
  aiFailed: boolean;
  aiError?: ApiError;
  crisisDetected: boolean;
}

export interface CompleteVisitOutcome {
  visit: VisitRecord;
  brief: VisitBriefRecord | null;
  activeMedicines: MedicineRecord[];
  mergedTranscript: MergedTranscriptResult;
  clashSummary: VisitClashSummary;
  catchReport: CatchReportRecord | null;
  reconciled: ReconciledCatchReport;
  afterData: VisitAfterData | null;
  afterError: ApiError | null;
  briefPrepareError?: ApiError;
  crisisDetected: boolean;
}

export interface PrepareBriefDependencies {
  language: Language;
  history: HistoryDigest;
}
