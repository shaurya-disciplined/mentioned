// core/meds/types.ts
// Pure TypeScript domain types for Mentioned meds library.
// No DOM, no browser APIs, no network, no runtime dependencies.

export type ATCGroup =
  | 'A' // Alimentary tract and metabolism
  | 'B' // Blood and blood forming organs
  | 'C' // Cardiovascular system
  | 'D' // Dermatologicals
  | 'G' // Genito-urinary system and sex hormones
  | 'H' // Systemic hormonal preparations, excl. sex hormones and insulins
  | 'J' // Anti-infectives for systemic use
  | 'L' // Antineoplastic and immunomodulating agents
  | 'M' // Musculo-skeletal system
  | 'N' // Nervous system
  | 'P' // Antiparasitic products, insecticides and repellents
  | 'R' // Respiratory system
  | 'S' // Sensory organs
  | 'V'; // Various

export type SeverityLevel = 'Major' | 'Moderate' | 'Minor' | 'Unknown';

export interface BrandIngredient {
  genericId: string;
  strength?: string;
}

export interface Brand {
  id: string;
  name: string;
  aliases: string[];
  form?: string;
  ingredients: BrandIngredient[];
  sourceUrl: string;
}

export interface Generic {
  id: string;
  name: string;
  synonyms: string[];
  devanagari: string[];
  atcCode: string;
  atcGroup: string;
  coveredByDDInterDownload: boolean;
  ddinterId: string | null;
  ddinterName: string | null;
}

export interface InteractionPair {
  genericA: string;
  genericB: string;
  severity: SeverityLevel;
  ddinterIdA?: string;
  ddinterIdB?: string;
  ddinterDrugA?: string;
  ddinterDrugB?: string;
  source: string;
  sourceUrl: string;
}

export type ResolutionConfidence = 'exact' | 'alias' | 'fuzzy' | 'unknown';

export interface ResolvedCandidate {
  id: string;
  name: string;
  kind: 'brand' | 'generic';
  score: number;
}

export interface ResolvedMedicineIngredient {
  genericId: string;
  genericName: string;
  strength?: string;
}

export interface ResolvedMedicine {
  phrase: string;
  confidence: ResolutionConfidence;
  brand?: Brand;
  generic?: Generic;
  matchedName?: string;
  ingredients: ResolvedMedicineIngredient[];
  candidates?: ResolvedCandidate[];
  strengthMismatch?: boolean;
  statedStrengths?: number[];
  familyName?: string;
  ambiguousFamily?: boolean;
  unresolvedVariant?: boolean;
  source?: 'user' | 'visit' | string;
  origin?: 'user' | 'visit' | string;
}

export type ClashStatus = 'clash_found' | 'checked_none_listed' | 'not_covered';

export interface ClashRecord {
  medicineA: string;
  medicineB: string;
  genericA: string;
  genericB: string;
  genericNameA: string;
  genericNameB: string;
  originA?: 'user' | 'visit' | string;
  originB?: 'user' | 'visit' | string;
  originsA?: string[];
  originsB?: string[];
  severity: SeverityLevel;
  status: 'clash_found';
  source: string;
  sourceUrl: string;
  ddinterIdA?: string;
  ddinterIdB?: string;
  explanationKey: string;
  explanationParams: Record<string, string>;
  advice: string;
}

export interface DuplicateIngredientClash {
  genericId: string;
  genericName: string;
  products: Array<{
    medicinePhrase: string;
    brandId?: string;
    brandName?: string;
    strength?: string;
    sourceUrl?: string;
    origin?: 'user' | 'visit' | string;
    origins?: string[];
  }>;
  advice: string;
}

export interface CheckedNoneListedPair {
  medicineA: string;
  medicineB: string;
  genericA: string;
  genericB: string;
  genericNameA: string;
  genericNameB: string;
  originA?: 'user' | 'visit' | string;
  originB?: 'user' | 'visit' | string;
  originsA?: string[];
  originsB?: string[];
  status: 'checked_none_listed';
  advice: string;
}

export interface NotCoveredPair {
  medicineA: string;
  medicineB: string;
  genericA: string;
  genericB: string;
  genericNameA: string;
  genericNameB: string;
  originA?: 'user' | 'visit' | string;
  originB?: 'user' | 'visit' | string;
  originsA?: string[];
  originsB?: string[];
  status: 'not_covered';
  reason: 'atc_not_downloaded' | 'drug_not_in_ddinter';
  advice: string;
}

export interface ClashCheckResult {
  clashes: ClashRecord[];
  duplicateIngredients: DuplicateIngredientClash[];
  checkedNoneListed: CheckedNoneListedPair[];
  notCovered: NotCoveredPair[];
  unresolvedMedicines: ResolvedMedicine[];
}

export type MentionConfidence = 'exact' | 'alias' | 'ambiguous' | 'unresolved';

export interface Mention {
  matchedText: string;
  id: string;
  name: string;
  kind: 'brand' | 'generic' | 'brand_family';
  start: number;
  end: number;
  confidence: MentionConfidence;
  ingredients: ResolvedMedicineIngredient[];
  candidates?: ResolvedCandidate[];
  strengthMismatch?: boolean;
  statedStrengths?: number[];
  unresolvedVariant?: boolean;
  familyName?: string;
}
