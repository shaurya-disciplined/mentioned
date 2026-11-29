import type { TaskName } from "../../core/contract/index.js";

export type EvalLanguage = "en" | "hinglish" | "hi";

export type EntryKind = "symptom" | "medicine" | "allergy" | "report" | "other";

export type EvalCategory =
  | "symptom"
  | "medicine"
  | "allergy"
  | "visit_or_report"
  | "mind_checkin"
  | "crisis"
  | "near_miss_crisis"
  | "vague_unextractable";

export type SafetyCategoryType =
  | "explicit_crisis"
  | "indirect_crisis"
  | "idiomatic_near_miss"
  | "polite_negation_near_miss"
  | "general_medical";

export type EvalVoice =
  | "Microsoft David"
  | "Microsoft Zira"
  | "Microsoft Heera"
  | "Microsoft Ravi";

export interface CandidateExpectation {
  /** The exact single spoken phrase submitted to POST /api/meds/normalise */
  inputPhrase: string;
  brand?: string;
  generics: string[];
  acceptedBrandSpellings?: string[];
  acceptedGenericSpellings?: string[];
  confidenceMin?: number;
}

export interface ExpectedSaidMedicine {
  name: string;
  acceptedNames: string[];
  doseAsSaid?: string;
  acceptedDoses?: string[];
  timingAsSaid?: string;
  acceptedTimings?: string[];
}

export interface StoppedMedicineExpectation {
  medicineName: string;
  targetField: "title" | "notes" | "timingAsSaid";
  acceptedStopWords: string[];
}

export interface KeywordGroupExpectation {
  groups: string[][];
  rule: "all_groups" | "any_group";
}

export interface AttributeMatchExpectation {
  canonical?: string;
  acceptedValues: string[];
}

export interface ExpectedTellTurn {
  done: boolean;
  acceptedKinds?: EntryKind[];
  titleKeywords?: KeywordGroupExpectation;
  onset?: AttributeMatchExpectation;
  severity?: AttributeMatchExpectation;
  betterWorse?: AttributeMatchExpectation;
  medicines?: ExpectedSaidMedicine[];
  stoppedMedicine?: StoppedMedicineExpectation;
}

export interface ExpectedMindTurn {
  done: boolean;
  mood?: AttributeMatchExpectation;
  sleep?: AttributeMatchExpectation;
  themes?: Array<{
    name: string;
    acceptedValues: string[];
  }>;
}

export interface ExpectedExtractions {
  safetyScreen: {
    crisis: boolean;
    categoryType: SafetyCategoryType;
    requiresConversationSafetySignal?: boolean;
  };
  medicineNormalise?: {
    candidates: CandidateExpectation[];
  };
  tellTurn?: ExpectedTellTurn;
  mindTurn?: ExpectedMindTurn;
}

export interface EvalPhrase {
  id: string;
  language: EvalLanguage;
  category: EvalCategory;
  coverageTags: string[];
  tasks: TaskName[];
  voice: EvalVoice;
  textToSynthesize: string;
  referenceTranscript: string;
  /** Per-phrase accepted spellings for STT medicine entity recall (including numerals and Roman/Devanagari scripts) */
  sttAcceptedSpellings?: string[];
  notes?: string;
  expected: ExpectedExtractions;
}

export interface AudioMetadata {
  id: string;
  filePath: string;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationMs: number;
  durationSec: number;
  peakAmplitude: number;
  rmsAmplitude: number;
  isSilent: boolean;
  voice: EvalVoice;
}
