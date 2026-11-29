export interface ParsedIngredient {
  genericId: string;
  strength: string;
}

export const EXACT_INGREDIENT_MAP: Map<string, string>;
export const REVIEWED_TRAILING_QUALIFIERS: string[];

export function extractStrengthAndName(rawPart: string): { nameText: string; strength: string };
export function resolveReviewedGeneric(nameText: string): string | null;
export function parseComposition(rawComp: string): ParsedIngredient[] | null;
export function cleanBrandDisplayName(rawName: string): string;
export function matchesPageProductName(candidateName: string, pageProductName: string): boolean;
