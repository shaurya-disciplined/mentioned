// core/meds/resolver.ts
// Pure TypeScript medicine resolver implementing exact variant + strength matching,
// strict no-invented-strength guarantees, derived family disambiguation,
// Devanagari curated lookups, and strict whole-name fuzzy suggestions.
// No DOM, no browser APIs, no network, no runtime dependencies.

import type {
  Brand,
  Generic,
  ResolvedCandidate,
  ResolvedMedicine,
  ResolvedMedicineIngredient,
} from './types.js';
import { BRANDS, GENERICS } from './data/index.js';

// Words ignored as dosage forms, units, or pack qualifiers (never treated as variant words)
export const IGNORED_FORM_UNIT_WORDS = new Set([
  'mg', 'mcg', 'gm', 'g', 'ml', 'iu', 'au',
  'tablet', 'tablets', 'tab', 'tabs',
  'capsule', 'capsules', 'cap', 'caps',
  'syrup', 'syrups', 'suspension', 'suspensions',
  'expectorant', 'inhaler', 'respules', 'rotacaps',
  'injection', 'drops', 'drop', 'puff', 'puffs',
  'spoon', 'spoons', 'chamach', 'chammach', 'sachet', 'sachets',
  'strip', 'strips', 'bottle', 'bottles',
  'chewable', 'effervescent', 'dispersible',
  'goli', 'goliyan', 'golian', 'pill', 'pills', 'dawa', 'medicine', 'medicines',
  'गोली', 'गोलियां', 'गोलियाँ', 'टैबलेट', 'कैप्सूल', 'चम्मच', 'बूंद', 'बूंदें',
]);

const STRENGTH_UNIT_WORDS = new Set(['mg', 'mcg', 'gm', 'g', 'ml', 'iu', 'au']);

const FREQUENCY_WORDS = new Set([
  'time', 'times', 'baar', 'bar', 'dafa', 'martaba',
  'बार', 'दफा', 'मर्तबा',
]);

const STANDALONE_FREQUENCY_WORDS = new Set([
  'once', 'twice', 'thrice', 'daily', 'roz', 'रोज', 'रोज़',
]);

const PLURAL_COUNT_WORDS = new Set([
  'tablets', 'tabs', 'capsules', 'caps', 'goliyan', 'golian', 'pills',
  'drops', 'puffs', 'spoons', 'sachets', 'strips', 'bottles',
  'गोलियां', 'गोलियाँ', 'बूंदें',
]);

const SINGULAR_COUNT_FORM_WORDS = new Set([
  'tablet', 'tab', 'capsule', 'cap', 'goli', 'pill', 'drop', 'puff',
  'spoon', 'chamach', 'chammach', 'sachet', 'strip', 'bottle',
  'syrup', 'syrups', 'suspension', 'suspensions', 'expectorant',
  'inhaler', 'respules', 'rotacaps', 'injection',
  'chewable', 'effervescent', 'dispersible', 'dawa', 'medicine', 'medicines',
  'गोली', 'टैबलेट', 'कैप्सूल', 'चम्मच', 'बूंद',
]);

const NUMBER_WORDS = new Set([
  'one', 'two', 'three', 'four', 'five', 'six', 'half', 'quarter',
  'ek', 'do', 'teen', 'char', 'chaar', 'paanch', 'panch', 'aadhi', 'aadha', 'adha', 'adhi',
  'एक', 'दो', 'तीन', 'चार', 'पांच', 'पाँच', 'आधी', 'आधा',
]);

/** Max numeric count treated as a pill count when followed by a singular dosage form (e.g. "1 tablet", "2 goli"). */
const MAX_SINGULAR_PILL_COUNT = 6;

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'] as const;

export function normalizeDevanagariDigits(text: string): string {
  return text.replace(/[०-९]/g, (ch) => {
    const idx = DEVANAGARI_DIGITS.indexOf(ch as (typeof DEVANAGARI_DIGITS)[number]);
    return idx >= 0 ? String(idx) : ch;
  });
}

// Common English words that must NEVER trigger standalone mentions in free text.
// Note: Words that are ALSO mixed brand families (e.g. "pan") stay unmatched in
// transcript mentions when used alone, while returning family candidates in a typed
// medicine field via resolveMedicine("Pan").
export const ORDINARY_WORD_GUARDS = new Set([
  'can', 'pan', 'nice', 'nice-o', 'may', 'it', 'so', 'as', 'at', 'be',
  'do', 'on', 'in', 'an', 'to', 'or', 'and', 'for', 'of', 'pain',
  'all', 'the', 'is', 'me', 'my', 'he', 'we', 'no', 'not', 'up',
  'have', 'had', 'has', 'was', 'were', 'well', 'she', 'they', 'them',
  'him', 'her', 'us', 'you', 'your', 'ours', 'our', 'what', 'which',
  'who', 'how', 'when', 'where', 'why', 'with', 'about', 'from', 'by',
  'take', 'took', 'pill', 'tablet', 'syrup', 'capsule', 'mg', 'ml',
]);

// Curated Devanagari bare family names mapped to Latin family words.
// Never stored in brands.json aliases so family composition rules apply uniformly.
export const DEVANAGARI_FAMILY_MAP = new Map<string, string>([
  ['डोलो', 'dolo'],
  ['कैलपोल', 'calpol'],
  ['क्रोसिन', 'crocin'],
  ['टेल्मा', 'telma'],
  ['पैन', 'pan'],
  ['ओमेज', 'omez'],
  ['ज़िरोदोल', 'zerodol'],
  ['जीरोडोल', 'zerodol'],
  ['मेफ्टाल', 'meftal'],
  ['इकोस्प्रिन', 'ecosprin'],
  ['थायरोनॉर्म', 'thyronorm'],
  ['ग्लाइकोमेट', 'glycomet'],
  ['एलेग्रा', 'allegra'],
  ['मॉन्टैर', 'montair'],
  ['पैंटोसिड', 'pantocid'],
  ['राज़ो', 'razo'],
  ['राजो', 'razo'],
  ['एसिलॉक', 'aciloc'],
  ['रैनटैक', 'rantac'],
  ['ऑगमेंटिन', 'augmentin'],
  ['एजिथ्रल', 'azithral'],
  ['एमरिल', 'amaryl'],
  ['फ्लेक्सन', 'flexon'],
  ['एस्कॉरिल', 'ascoril'],
  ['अस्थालिन', 'asthalin'],
]);

export interface ParsedIdentity {
  normalizedRaw: string;
  familyWord: string;
  variantWords: string[];
  variantKey: string;
  strengths: number[];
  units: string[];
}

export function normalizePhrase(text: string): string {
  return normalizeDevanagariDigits(text)
    .trim()
    .toLowerCase()
    .replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g|ml|iu|au)\b/gi, '$1 $2')
    .replace(/[-_/(),]+/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s.]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNumericToken(tok: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(tok);
}

function consumeScheduleTail(tokens: string[], idx: number): number {
  let i = idx;
  while (i < tokens.length) {
    const cur = tokens[i];
    const next = tokens[i + 1];
    const third = tokens[i + 2];
    if (!cur) break;
    if (cur === 'in' && next === 'a' && third === 'day') {
      i += 3;
      continue;
    }
    if ((cur === 'a' || cur === 'per' || cur === 'every' || cur === 'each') && next === 'day') {
      i += 2;
      continue;
    }
    if ((cur === 'din' && (next === 'mein' || next === 'me')) || (cur === 'दिन' && next === 'में')) {
      i += 2;
      continue;
    }
    if (cur === 'daily' || cur === 'roz' || cur === 'रोज' || cur === 'रोज़') {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

function isCountOrFrequencyStart(tokens: string[], idx: number): boolean {
  const tok = tokens[idx];
  const next = tokens[idx + 1];
  if (!tok) return false;
  if (STANDALONE_FREQUENCY_WORDS.has(tok)) return true;
  if (
    ((tok === 'din' && (next === 'mein' || next === 'me')) || (tok === 'दिन' && next === 'में')) &&
    idx + 2 < tokens.length
  ) {
    return isCountOrFrequencyStart(tokens, idx + 2);
  }
  if (!next) return false;
  if (isNumericToken(tok)) {
    const val = Number(tok);
    if (FREQUENCY_WORDS.has(next) || PLURAL_COUNT_WORDS.has(next)) return true;
    if (SINGULAR_COUNT_FORM_WORDS.has(next) && Number.isFinite(val) && val <= MAX_SINGULAR_PILL_COUNT) {
      return true;
    }
  }
  if (
    NUMBER_WORDS.has(tok) &&
    (FREQUENCY_WORDS.has(next) || PLURAL_COUNT_WORDS.has(next) || SINGULAR_COUNT_FORM_WORDS.has(next))
  ) {
    return true;
  }
  return false;
}

/**
 * Strip trailing count/frequency phrases (e.g. "1 goli", "2 baar", "2 times a day")
 * while keeping leading product tokens intact.
 */
export function stripTrailingCountFrequency(rawText: string): string {
  const tokens = normalizeDevanagariDigits(rawText)
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  for (let i = 1; i < tokens.length; i++) {
    if (isCountOrFrequencyStart(tokens, i)) {
      return tokens.slice(0, i).join(' ');
    }
  }
  return tokens.join(' ');
}

/**
 * Parse a phrase into its exact variant words (family word + all non-numeric variant tokens)
 * and numeric strength values, ignoring dosage form, unit, pill-count, and frequency phrases.
 */
export function parseMedicineIdentity(rawText: string): ParsedIdentity {
  const normalizedRaw = normalizePhrase(rawText);
  const variantWords: string[] = [];
  const strengths: number[] = [];
  const units: string[] = [];

  if (!normalizedRaw) {
    return {
      normalizedRaw: '',
      familyWord: '',
      variantWords,
      variantKey: '',
      strengths,
      units,
    };
  }

  const tokens = normalizedRaw
    .split(' ')
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (!tok) {
      i += 1;
      continue;
    }
    const next = tokens[i + 1];

    // Skip "din mein <count/freq>" / "दिन में <count/freq>" when preceding a frequency expression
    if (
      variantWords.length > 0 &&
      ((tok === 'din' && (next === 'mein' || next === 'me')) || (tok === 'दिन' && next === 'में')) &&
      i + 2 < tokens.length &&
      isCountOrFrequencyStart(tokens, i + 2)
    ) {
      i += 2;
      continue;
    }

    if (isNumericToken(tok)) {
      const val = Number(tok);
      if (next && STRENGTH_UNIT_WORDS.has(next)) {
        if (Number.isFinite(val)) strengths.push(val);
        units.push(next);
        i += 2;
        continue;
      }
      if (next && (FREQUENCY_WORDS.has(next) || PLURAL_COUNT_WORDS.has(next))) {
        // Count or frequency phrase -> never a strength
        i = consumeScheduleTail(tokens, i + 2);
        continue;
      }
      if (next && SINGULAR_COUNT_FORM_WORDS.has(next)) {
        if (Number.isFinite(val) && val <= MAX_SINGULAR_PILL_COUNT) {
          // Small pill count (e.g. "1 goli", "1 tablet", "2 goli") -> never a strength
          i = consumeScheduleTail(tokens, i + 2);
          continue;
        }
        // Strength followed by dosage form (e.g. "650 tablet", "500 goli")
        if (Number.isFinite(val)) strengths.push(val);
        i += 2;
        continue;
      }
      if (Number.isFinite(val)) {
        strengths.push(val);
      }
      i += 1;
      continue;
    }

    if (
      NUMBER_WORDS.has(tok) &&
      next &&
      (FREQUENCY_WORDS.has(next) || PLURAL_COUNT_WORDS.has(next) || SINGULAR_COUNT_FORM_WORDS.has(next))
    ) {
      i = consumeScheduleTail(tokens, i + 2);
      continue;
    }

    if (variantWords.length > 0 && STANDALONE_FREQUENCY_WORDS.has(tok)) {
      i = consumeScheduleTail(tokens, i + 1);
      continue;
    }

    if (IGNORED_FORM_UNIT_WORDS.has(tok)) {
      if (STRENGTH_UNIT_WORDS.has(tok)) {
        units.push(tok);
      }
      i += 1;
      continue;
    }

    variantWords.push(tok);
    i += 1;
  }

  const familyWord = variantWords[0] ?? '';
  return {
    normalizedRaw,
    familyWord,
    variantWords,
    variantKey: variantWords.join(' '),
    strengths,
    units,
  };
}

function strengthsEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function unitsCompatible(qUnits: string[], pUnits: string[]): boolean {
  if (qUnits.length === 0 || pUnits.length === 0) return true;
  if (qUnits.length !== pUnits.length) return false;
  for (let i = 0; i < qUnits.length; i++) {
    if (qUnits[i] !== pUnits[i]) return false;
  }
  return true;
}

function getIngredientSignature(brand: Brand): string {
  const uniqueIds = new Set(brand.ingredients.map((i) => i.genericId));
  return Array.from(uniqueIds).sort().join('+');
}

// --- Precomputed Lookups & Derived Brand Family Structures ---

const genericByIdMap = new Map<string, Generic>();
for (const g of GENERICS) {
  genericByIdMap.set(g.id, g);
}

interface IndexedBrand {
  brand: Brand;
  identity: ParsedIdentity;
  nameLowerNormalized: string;
  ingredientSig: string;
}

const indexedBrands: IndexedBrand[] = [];
const productsByVariantKey = new Map<string, IndexedBrand[]>();
const productsByFamilyWord = new Map<string, IndexedBrand[]>();
const exactProductAliasMap = new Map<string, IndexedBrand>();

for (const brand of BRANDS) {
  const identity = parseMedicineIdentity(brand.name);
  const entry: IndexedBrand = {
    brand,
    identity,
    nameLowerNormalized: normalizePhrase(brand.name),
    ingredientSig: getIngredientSignature(brand),
  };
  indexedBrands.push(entry);

  if (identity.variantKey) {
    const vList = productsByVariantKey.get(identity.variantKey) ?? [];
    vList.push(entry);
    productsByVariantKey.set(identity.variantKey, vList);
  }

  if (identity.familyWord) {
    const fList = productsByFamilyWord.get(identity.familyWord) ?? [];
    fList.push(entry);
    productsByFamilyWord.set(identity.familyWord, fList);
  }

  // Index explicit non-conflicting alias spellings (already enforced conflict-free at build)
  exactProductAliasMap.set(normalizePhrase(brand.name), entry);
  exactProductAliasMap.set(brand.name.toLowerCase().trim(), entry);
  for (const alias of brand.aliases) {
    const rawKey = alias.toLowerCase().trim();
    const normKey = normalizePhrase(alias);
    if (rawKey && !exactProductAliasMap.has(rawKey)) {
      exactProductAliasMap.set(rawKey, entry);
    }
    if (normKey && !exactProductAliasMap.has(normKey)) {
      exactProductAliasMap.set(normKey, entry);
    }
  }
}

export const KNOWN_FAMILY_WORDS: ReadonlySet<string> = new Set(productsByFamilyWord.keys());

interface IndexedGeneric {
  generic: Generic;
  isExactName: boolean;
  variantKey: string;
  familyWord: string;
  variantWords: string[];
  isDevanagari: boolean;
}

const exactGenericMap = new Map<string, IndexedGeneric>();
const allGenericEntries: IndexedGeneric[] = [];

function registerGenericTerm(raw: string, generic: Generic, isExactName: boolean, isDevanagari: boolean): void {
  const low = raw.trim().toLowerCase();
  if (!low || ORDINARY_WORD_GUARDS.has(low)) return;
  const parsed = parseMedicineIdentity(raw);
  const entry: IndexedGeneric = {
    generic,
    isExactName,
    variantKey: parsed.variantKey || low,
    familyWord: parsed.familyWord || low,
    variantWords: parsed.variantWords.length > 0 ? parsed.variantWords : [low],
    isDevanagari,
  };
  if (!exactGenericMap.has(low) || isExactName) {
    exactGenericMap.set(low, entry);
  }
  if (parsed.variantKey && (!exactGenericMap.has(parsed.variantKey) || isExactName)) {
    exactGenericMap.set(parsed.variantKey, entry);
  }
  allGenericEntries.push(entry);
}

for (const gen of GENERICS) {
  registerGenericTerm(gen.name, gen, true, false);
  for (const syn of gen.synonyms) {
    registerGenericTerm(syn, gen, false, false);
  }
  for (const dev of gen.devanagari) {
    registerGenericTerm(dev, gen, false, true);
  }
}

export const KNOWN_GENERIC_FIRST_WORDS: ReadonlySet<string> = new Set(
  allGenericEntries.map((e) => e.familyWord).filter(Boolean)
);

function buildIngredientsWithoutStrength(genericIds: string[]): ResolvedMedicineIngredient[] {
  const seen = new Set<string>();
  const out: ResolvedMedicineIngredient[] = [];
  for (const gid of genericIds) {
    if (seen.has(gid)) continue;
    seen.add(gid);
    const g = genericByIdMap.get(gid);
    out.push({
      genericId: gid,
      genericName: g ? g.name : gid,
    });
  }
  return out;
}

function buildMatchedBrandIngredients(brand: Brand, includeStrengths: boolean): ResolvedMedicineIngredient[] {
  return brand.ingredients.map((ing) => {
    const g = genericByIdMap.get(ing.genericId);
    return {
      genericId: ing.genericId,
      genericName: g ? g.name : ing.genericId,
      ...(includeStrengths && ing.strength ? { strength: ing.strength } : {}),
    };
  });
}

function damerauLevenshtein(a: string, b: string): number {
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;

  const matrix: number[][] = Array.from({ length: al + 1 }, () => Array<number>(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) {
    const row = matrix[i];
    if (row) row[0] = i;
  }
  for (let j = 0; j <= bl; j++) {
    const row0 = matrix[0];
    if (row0) row0[j] = j;
  }

  for (let i = 1; i <= al; i++) {
    const row = matrix[i];
    const prevRow = matrix[i - 1];
    if (!row || !prevRow) continue;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const del = (prevRow[j] ?? 0) + 1;
      const ins = (row[j - 1] ?? 0) + 1;
      const sub = (prevRow[j - 1] ?? 0) + cost;
      let best = Math.min(del, ins, sub);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        const prevPrevRow = matrix[i - 2];
        const trans = (prevPrevRow?.[j - 2] ?? 0) + 1;
        if (trans < best) best = trans;
      }
      row[j] = best;
    }
  }

  return matrix[al]?.[bl] ?? Math.max(al, bl);
}

function variantSuffixMatches(qWords: string[], tWords: string[]): boolean {
  if (qWords.length !== tWords.length) return false;
  for (let i = 1; i < qWords.length; i++) {
    if (qWords[i] !== tWords[i]) return false;
  }
  return true;
}

export interface ResolveInternalOptions {
  source?: 'user' | 'visit' | string;
  mode?: 'field' | 'mention';
}

/**
 * Resolve a medicine phrase (brand, variant, generic, or curated Devanagari) strictly under rules 8-12:
 * - Variant identity = family word + all non-numeric variant words (every variant word matters).
 * - Resolves to a single product ONLY when variant words match AND stated strength equals product's.
 * - Never fabricates or implies an unstated strength (omits brand if brand name implies a strength).
 * - Bare mixed-composition family returns candidates (`confidence: 'fuzzy'`, `ambiguousFamily: true`).
 * - Unknown variant word on a known family returns unresolved (`confidence: 'unknown'`, `unresolvedVariant: true`).
 * - Strict whole-name fuzzy suggestions require same first letter, same variant words, and close edit distance.
 */
export function resolveMedicine(
  phrase: string,
  options?: ResolveInternalOptions
): ResolvedMedicine {
  const rawTrimmed = (phrase || '').trim();
  const source = options?.source ?? 'user';
  const mode = options?.mode ?? 'field';

  if (!rawTrimmed) {
    return { phrase: rawTrimmed, confidence: 'unknown', ingredients: [], source };
  }

  const rawLower = rawTrimmed.toLowerCase();
  const asciiDigitsLower = normalizeDevanagariDigits(rawTrimmed).toLowerCase();
  const strippedCountLower = stripTrailingCountFrequency(rawTrimmed);

  // In mention mode, standalone ordinary English words must stay unmatched even if a word
  // doubles as a brand family (e.g. "oil in a pan" stays unmatched, whereas resolveMedicine("Pan")
  // in a typed field proceeds to family candidates).
  if (mode === 'mention' && ORDINARY_WORD_GUARDS.has(rawLower)) {
    return { phrase: rawTrimmed, confidence: 'unknown', ingredients: [], source };
  }

  // Non-brand ordinary English words always stay unmatched
  if (ORDINARY_WORD_GUARDS.has(rawLower) && !productsByFamilyWord.has(rawLower)) {
    return { phrase: rawTrimmed, confidence: 'unknown', ingredients: [], source };
  }

  // 1. Check direct curated Devanagari product aliases & Devanagari family map
  const directAliasHit =
    exactProductAliasMap.get(rawLower) ??
    exactProductAliasMap.get(asciiDigitsLower) ??
    exactProductAliasMap.get(normalizePhrase(rawTrimmed)) ??
    exactProductAliasMap.get(strippedCountLower);
  if (directAliasHit) {
    const strippedForExact = rawLower
      .replace(/^(tablet|capsule|syrup|goli|pill)s?\s+/i, '')
      .replace(/\s+(tablet|capsule|syrup|goli|pill)s?$/i, '')
      .trim();
    const isExactDisplay =
      directAliasHit.brand.name.toLowerCase().trim() === rawLower ||
      directAliasHit.brand.name.toLowerCase().trim() === strippedForExact;
    return {
      phrase: rawTrimmed,
      confidence: isExactDisplay ? 'exact' : 'alias',
      brand: directAliasHit.brand,
      matchedName: directAliasHit.brand.name,
      ingredients: buildMatchedBrandIngredients(
        directAliasHit.brand,
        directAliasHit.identity.strengths.length > 0
      ),
      source,
    };
  }

  // Map Devanagari family word if present (e.g. "टेल्मा" -> "telma", "डोलो ६५०" -> "dolo 650")
  let normalizedQuery = normalizeDevanagariDigits(rawTrimmed);
  const firstRawToken = normalizedQuery.split(/\s+/)[0] ?? '';
  const devMappedFamily = DEVANAGARI_FAMILY_MAP.get(firstRawToken);
  if (devMappedFamily) {
    const rest = normalizedQuery.slice(firstRawToken.length).trim();
    normalizedQuery = rest ? `${devMappedFamily} ${rest}` : devMappedFamily;
  }

  // Direct Devanagari generic check (before Latin parsing)
  const devGeneric = exactGenericMap.get(rawLower) ?? exactGenericMap.get(strippedCountLower);
  if (devGeneric && devGeneric.isDevanagari) {
    return {
      phrase: rawTrimmed,
      confidence: 'alias',
      generic: devGeneric.generic,
      matchedName: devGeneric.generic.name,
      ingredients: [{ genericId: devGeneric.generic.id, genericName: devGeneric.generic.name }],
      source,
    };
  }

  const q = parseMedicineIdentity(normalizedQuery);
  if (!q.variantKey || q.variantWords.length === 0) {
    return { phrase: rawTrimmed, confidence: 'unknown', ingredients: [], source };
  }

  // In mention mode, check ordinary word guard against form-stripped base too
  if (mode === 'mention' && ORDINARY_WORD_GUARDS.has(q.variantKey)) {
    return { phrase: rawTrimmed, confidence: 'unknown', ingredients: [], source };
  }
  if (ORDINARY_WORD_GUARDS.has(q.variantKey) && !productsByFamilyWord.has(q.variantKey)) {
    return { phrase: rawTrimmed, confidence: 'unknown', ingredients: [], source };
  }

  // 2. Exact Product Match (Rule 9: exact variant words + exact strength match + unit compatibility)
  const exactVariantProducts = productsByVariantKey.get(q.variantKey);
  if (exactVariantProducts && exactVariantProducts.length > 0) {
    const strengthMatched = exactVariantProducts.filter(
      (p) =>
        strengthsEqual(q.strengths, p.identity.strengths) &&
        unitsCompatible(q.units, p.identity.units)
    );

    if (strengthMatched.length === 1) {
      const hit = strengthMatched[0];
      if (hit) {
        const speakerStatedStrength = q.strengths.length > 0;
        const isExactName =
          q.normalizedRaw === hit.nameLowerNormalized ||
          hit.identity.normalizedRaw === q.normalizedRaw ||
          (q.variantKey === hit.identity.variantKey && q.strengths.length === hit.identity.strengths.length);
        return {
          phrase: rawTrimmed,
          confidence: isExactName ? 'exact' : 'alias',
          brand: hit.brand,
          matchedName: hit.brand.name,
          ingredients: buildMatchedBrandIngredients(hit.brand, speakerStatedStrength),
          source,
        };
      }
    }

    // Rule 10 & Rule 11: Exact variant words matched >= 1 product, but strength did NOT match
    // (either speaker omitted strength on a strength-bearing product, e.g. "Telma H" or "Dolo",
    // or speaker stated a strength no product has, e.g. "Dolo 1000", "Crocin 500", "Pan-D 40").

    // Case A: Bare family name (1 variant word, NO strength stated) -> Rule 11 checks ENTIRE family including suffixed products!
    if (q.variantWords.length === 1 && q.strengths.length === 0) {
      const fullFamily = productsByFamilyWord.get(q.familyWord) ?? exactVariantProducts;
      const familySignatures = new Set(fullFamily.map((p) => p.ingredientSig));
      if (familySignatures.size === 1) {
        const first = fullFamily[0];
        if (first) {
          const genericIds = first.brand.ingredients.map((i) => i.genericId);
          return {
            phrase: rawTrimmed,
            confidence: 'alias',
            matchedName: first.brand.name.split(/\s+/)[0] ?? q.familyWord,
            familyName: q.familyWord,
            // No brand object that implies a strength, and no strength reported!
            ingredients: buildIngredientsWithoutStrength(genericIds),
            source,
          };
        }
      }

      // Mixed composition across family -> return family products as candidates
      return {
        phrase: rawTrimmed,
        confidence: 'fuzzy',
        familyName: q.familyWord,
        ambiguousFamily: true,
        candidates: fullFamily.map((p) => ({
          id: p.brand.id,
          name: p.brand.name,
          kind: 'brand' as const,
          score: 0.95,
        })),
        ingredients: [],
        source,
      };
    }

    // Case B: Exact multi-word variant with unstated strength (e.g. "Telma H", "Telma AM")
    // OR exact variant with unmatched stated strength (e.g. "Dolo 1000", "Crocin 500", "Eltroxin 100", "Pan-D 40")
    const variantSignatures = new Set(exactVariantProducts.map((p) => p.ingredientSig));
    const hasStrengthMismatch = q.strengths.length > 0;
    if (variantSignatures.size === 1) {
      const first = exactVariantProducts[0];
      if (first) {
        const genericIds = first.brand.ingredients.map((i) => i.genericId);
        return {
          phrase: rawTrimmed,
          confidence: 'alias',
          matchedName: q.variantWords
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' '),
          familyName: q.familyWord,
          // Never imply a brand object whose name states another strength, and never report unstated/mismatched strength!
          ingredients: buildIngredientsWithoutStrength(genericIds),
          ...(hasStrengthMismatch
            ? { strengthMismatch: true, statedStrengths: q.strengths }
            : {}),
          source,
        };
      }
    }

    return {
      phrase: rawTrimmed,
      confidence: 'fuzzy',
      familyName: q.familyWord,
      ambiguousFamily: true,
      ...(hasStrengthMismatch ? { strengthMismatch: true, statedStrengths: q.strengths } : {}),
      candidates: exactVariantProducts.map((p) => ({
        id: p.brand.id,
        name: p.brand.name,
        kind: 'brand' as const,
        score: 0.9,
      })),
      ingredients: [],
      source,
    };
  }

  // 3. Bare family name where base family only exists as multi-word variants (e.g. "Crocin" if only Crocin Advance, or "pan" -> Pan D / Pan 40mg, "meftal", "zerodol", "glycomet", "omez")
  if (q.variantWords.length === 1 && productsByFamilyWord.has(q.familyWord)) {
    const fullFamily = productsByFamilyWord.get(q.familyWord) ?? [];
    const familySignatures = new Set(fullFamily.map((p) => p.ingredientSig));
    if (familySignatures.size === 1 && q.strengths.length === 0) {
      const first = fullFamily[0];
      if (first) {
        const genericIds = first.brand.ingredients.map((i) => i.genericId);
        return {
          phrase: rawTrimmed,
          confidence: 'alias',
          matchedName: q.familyWord.charAt(0).toUpperCase() + q.familyWord.slice(1),
          familyName: q.familyWord,
          ingredients: buildIngredientsWithoutStrength(genericIds),
          source,
        };
      }
    }

    if (q.strengths.length === 0) {
      return {
        phrase: rawTrimmed,
        confidence: 'fuzzy',
        familyName: q.familyWord,
        ambiguousFamily: true,
        candidates: fullFamily.map((p) => ({
          id: p.brand.id,
          name: p.brand.name,
          kind: 'brand' as const,
          score: 0.95,
        })),
        ingredients: [],
        source,
      };
    }

    // Bare family word WITH stated strength when all family variants are multi-word (rare): cannot safely pick one unless uniform
    if (familySignatures.size === 1) {
      const first = fullFamily[0];
      if (first) {
        return {
          phrase: rawTrimmed,
          confidence: 'alias',
          matchedName: q.familyWord.charAt(0).toUpperCase() + q.familyWord.slice(1),
          familyName: q.familyWord,
          ingredients: buildIngredientsWithoutStrength(first.brand.ingredients.map((i) => i.genericId)),
          strengthMismatch: true,
          statedStrengths: q.strengths,
          source,
        };
      }
    }
  }

  // 4. Known family word followed by unknown variant word(s) (Rule 11: NEVER resolve to another product, NEVER fuzzy-fallback)
  // e.g. "Rantac D", "Pantocid D", "Ecosprin Plus"
  if (q.variantWords.length > 1 && productsByFamilyWord.has(q.familyWord)) {
    return {
      phrase: rawTrimmed,
      confidence: 'unknown',
      familyName: q.familyWord,
      unresolvedVariant: true,
      ingredients: [],
      source,
    };
  }

  // 5. Generic exact / synonym lookup
  const genericHit = exactGenericMap.get(q.variantKey) ?? exactGenericMap.get(rawLower);
  if (genericHit) {
    const strengthStr =
      q.strengths.length === 1 && q.units.length === 1
        ? `${q.strengths[0]} ${q.units[0]}`
        : undefined;
    return {
      phrase: rawTrimmed,
      confidence: genericHit.isExactName && q.variantKey === normalizePhrase(genericHit.generic.name)
        ? 'exact'
        : 'alias',
      generic: genericHit.generic,
      matchedName: genericHit.generic.name,
      ingredients: [
        {
          genericId: genericHit.generic.id,
          genericName: genericHit.generic.name,
          ...(strengthStr ? { strength: strengthStr } : {}),
        },
      ],
      source,
    };
  }

  // 6. Strict Whole-Name Fuzzy Suggestions (Rule 12: never resolves, same first letter,
  // same variant words, <= 1 edit for short <= 7 chars, <= 2 for long >= 8 chars)
  const candidates: ResolvedCandidate[] = [];
  if (q.familyWord.length >= 4) {
    const seenVariantTargets = new Set<string>();

    // Candidate brands (grouped by unique variantKey + strengths or brand)
    for (const ib of indexedBrands) {
      if (!variantSuffixMatches(q.variantWords, ib.identity.variantWords)) continue;
      if (q.familyWord[0] !== ib.identity.familyWord[0]) continue;
      if (q.strengths.length > 0 && !strengthsEqual(q.strengths, ib.identity.strengths)) continue;

      const maxLen = Math.max(q.familyWord.length, ib.identity.familyWord.length);
      const allowedDist = maxLen <= 7 ? 1 : 2;
      const dist = damerauLevenshtein(q.familyWord, ib.identity.familyWord);
      if (dist > 0 && dist <= allowedDist) {
        const score = Math.round((1 - dist / maxLen) * 100) / 100;
        if (score >= 0.75 && !seenVariantTargets.has(ib.brand.id)) {
          seenVariantTargets.add(ib.brand.id);
          candidates.push({
            id: ib.brand.id,
            name: ib.brand.name,
            kind: 'brand',
            score,
          });
        }
      }
    }

    // Candidate generics
    for (const ig of allGenericEntries) {
      if (ig.isDevanagari) continue;
      if (!variantSuffixMatches(q.variantWords, ig.variantWords)) continue;
      if (q.familyWord[0] !== ig.familyWord[0]) continue;

      const maxLen = Math.max(q.familyWord.length, ig.familyWord.length);
      const allowedDist = maxLen <= 7 ? 1 : 2;
      const dist = damerauLevenshtein(q.familyWord, ig.familyWord);
      if (dist > 0 && dist <= allowedDist) {
        const score = Math.round((1 - dist / maxLen) * 100) / 100;
        if (score >= 0.75 && !seenVariantTargets.has(ig.generic.id)) {
          seenVariantTargets.add(ig.generic.id);
          candidates.push({
            id: ig.generic.id,
            name: ig.generic.name,
            kind: 'generic',
            score,
          });
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  if (candidates.length > 0) {
    return {
      phrase: rawTrimmed,
      confidence: 'fuzzy',
      candidates: candidates.slice(0, 5),
      ingredients: [],
      source,
    };
  }

  return {
    phrase: rawTrimmed,
    confidence: 'unknown',
    ingredients: [],
    source,
  };
}
