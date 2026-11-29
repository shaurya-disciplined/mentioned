// core/meds/clash.ts
// Pure TypeScript clash engine: pairwise drug-drug interaction checker,
// duplicate ingredient detector, intra-combination exclusion, multi-origin retention,
// and ATC coverage model.
// No DOM, no browser APIs, no network, no runtime dependencies.

import type {
  CheckedNoneListedPair,
  ClashCheckResult,
  ClashRecord,
  DuplicateIngredientClash,
  Generic,
  InteractionPair,
  NotCoveredPair,
  ResolvedMedicine,
  SeverityLevel,
} from './types.js';
import { GENERICS, INTERACTIONS } from './data/index.js';
import { parseMedicineIdentity, resolveMedicine } from './resolver.js';

// Pre-index generics
const genericById = new Map<string, Generic>();
for (const g of GENERICS) {
  genericById.set(g.id, g);
}

// Pre-index interactions by sorted pair key: "genericA|genericB"
const interactionsMap = new Map<string, InteractionPair>();
for (const inter of INTERACTIONS) {
  const [g1, g2] = [inter.genericA, inter.genericB].sort();
  if (g1 && g2) {
    interactionsMap.set(`${g1}|${g2}`, inter);
  }
}

const SEVERITY_ORDER: Record<SeverityLevel, number> = {
  Major: 4,
  Moderate: 3,
  Minor: 2,
  Unknown: 1,
};

export interface CheckClashesOptions {
  sourceMap?: Record<string, 'user' | 'visit' | string>;
}

export interface MedicinePhraseInput {
  phrase: string;
  origin?: 'user' | 'visit' | string;
  source?: 'user' | 'visit' | string;
}

export type MedicineInput = string | ResolvedMedicine | MedicinePhraseInput;

function getIngredientSetSignature(item: ResolvedMedicine): string {
  return Array.from(new Set(item.ingredients.map((i) => i.genericId)))
    .sort()
    .join('+');
}

function getFamilyWord(item: ResolvedMedicine): string | undefined {
  if (item.familyName) return item.familyName;
  if (item.brand) return parseMedicineIdentity(item.brand.name).familyWord || undefined;
  return undefined;
}

function getVariantKey(item: ResolvedMedicine): string {
  if (item.brand) return parseMedicineIdentity(item.brand.name).variantKey;
  if (item.matchedName) return parseMedicineIdentity(item.matchedName).variantKey;
  if (item.familyName) return item.familyName.toLowerCase().trim();
  return parseMedicineIdentity(item.phrase).variantKey;
}

function getStrengthSignature(item: ResolvedMedicine): string {
  if (item.statedStrengths && item.statedStrengths.length > 0) {
    return item.statedStrengths.join(',');
  }
  const ingStrengths = item.ingredients
    .map((i) => (i.strength ?? '').toLowerCase().replace(/\s+/g, ''))
    .filter(Boolean);
  if (ingStrengths.length > 0) {
    return ingStrengths.join('+');
  }
  if (item.brand) {
    const parsed = parseMedicineIdentity(item.brand.name).strengths;
    if (parsed.length > 0) return parsed.join(',');
  }
  const phraseStrengths = parseMedicineIdentity(item.phrase).strengths;
  return phraseStrengths.join(',');
}

function hasExplicitStrength(item: ResolvedMedicine): boolean {
  return getStrengthSignature(item).length > 0;
}

function getProductSignature(item: ResolvedMedicine): string {
  if (item.brand) {
    return `brand:${item.brand.id}`;
  }
  if (item.generic) {
    const strengthSig = getStrengthSignature(item);
    return strengthSig ? `generic:${item.generic.id}|${strengthSig}` : `generic:${item.generic.id}`;
  }
  const ingSig = getIngredientSetSignature(item);
  if (item.familyName || item.matchedName) {
    const vk = getVariantKey(item) || (item.matchedName ?? item.familyName ?? '').toLowerCase().trim();
    const strengthSig = getStrengthSignature(item);
    return strengthSig ? `variant:${vk}|${strengthSig}|${ingSig}` : `variant:${vk}|${ingSig}`;
  }
  return `phrase:${item.phrase.toLowerCase().trim()}`;
}

function mergeOrigins(existing: string[], incoming: string): string[] {
  const set = new Set(existing);
  set.add(incoming);
  return Array.from(set).sort((a, b) => {
    if (a === 'user' && b !== 'user') return -1;
    if (b === 'user' && a !== 'user') return 1;
    return a.localeCompare(b);
  });
}

function formatOriginLabel(origins: string[]): string {
  if (origins.length === 0) return 'user';
  if (origins.length === 1) return origins[0] ?? 'user';
  return origins.join('+');
}

interface MergedProduct {
  product: ResolvedMedicine;
  signature: string;
  origins: string[];
  originLabel: string;
}

/**
 * Check drug-drug interactions and duplicate active ingredients across medicines.
 *
 * Rules:
 * 1. Clashes are sorted deterministically by severity (Major > Moderate > Minor > Unknown).
 * 2. Duplicate active ingredients across different products are reported as duplicates.
 * 3. Combination products containing multiple forms of the same ingredient or within-product
 *    pairs are NOT duplicate clashes.
 * 4. Deduplication preserves distinct product pairs clashing on the same generic pair.
 * 5. Medicine A corresponds to Generic A, and Medicine B to Generic B (never swapped).
 * 6. Origin ('user' | 'visit') is preserved on all records; if the same product appears in
 *    both user and visit lists, BOTH origins are retained (origins: ['user', 'visit'], origin: 'user+visit').
 * 7. Non-prescriptive wording: strictly uses "Ask your doctor about ..."; never declares combinations "safe".
 */
export function checkClashes(
  medicines: MedicineInput[],
  options?: CheckClashesOptions
): ClashCheckResult {
  const resolvedList: Array<{ resolved: ResolvedMedicine; origin: string }> = [];
  const unresolvedMedicines: ResolvedMedicine[] = [];

  // 1. Resolve all inputs and record origin
  for (const item of medicines) {
    let resolved: ResolvedMedicine;
    let itemOrigin: string;

    if (typeof item === 'string') {
      itemOrigin = options?.sourceMap?.[item] ?? 'user';
      resolved = resolveMedicine(item, { source: itemOrigin });
    } else if ('confidence' in item && 'ingredients' in item) {
      resolved = item;
      itemOrigin = item.origin ?? item.source ?? 'user';
    } else {
      const phrase = item.phrase || '';
      itemOrigin = item.origin ?? item.source ?? options?.sourceMap?.[phrase] ?? 'user';
      resolved = resolveMedicine(phrase, { source: itemOrigin });
    }

    resolved.origin = itemOrigin;

    if (resolved.confidence === 'exact' || resolved.confidence === 'alias') {
      resolvedList.push({ resolved, origin: itemOrigin });
    } else {
      unresolvedMedicines.push(resolved);
    }
  }

  // 2. Deduplicate identical medicine products while merging all observed origins ('user' & 'visit')
  const rawDistinctProducts: MergedProduct[] = [];
  const mergedBySignature = new Map<string, MergedProduct>();

  for (const { resolved, origin } of resolvedList) {
    const signature = getProductSignature(resolved);
    const existing = mergedBySignature.get(signature);
    if (!existing) {
      const origins = mergeOrigins([], origin);
      const merged: MergedProduct = {
        product: resolved,
        signature,
        origins,
        originLabel: formatOriginLabel(origins),
      };
      mergedBySignature.set(signature, merged);
      rawDistinctProducts.push(merged);
    } else {
      existing.origins = mergeOrigins(existing.origins, origin);
      existing.originLabel = formatOriginLabel(existing.origins);
    }
  }

  // 2b. Merge visit-only strengthless / unbranded references into matching explicit products
  // (e.g. "Voveran SR" into "Voveran SR 100mg", "Thyronorm" into "Thyronorm 50mcg",
  // "Paracetamol" into "Paracetamol 500mg" or matching user brand). Two separate entries in
  // the user's own medicine list are kept separate so user duplicates still warn.
  const absorbedSignatures = new Set<string>();
  const absorbOrigins = (target: MergedProduct, origins: readonly string[]) => {
    for (const o of origins) {
      target.origins = mergeOrigins(target.origins, o);
    }
    target.originLabel = formatOriginLabel(target.origins);
  };

  for (const entry of rawDistinctProducts) {
    const isVisitOnly = entry.origins.length === 1 && entry.origins[0] === 'visit';
    const prod = entry.product;
    if (prod.brand || prod.ingredients.length === 0) continue;
    const refIngSig = getIngredientSetSignature(prod);
    const refVariantKey = getVariantKey(prod);
    const refVariantWordsCount = parseMedicineIdentity(prod.matchedName ?? prod.phrase).variantWords.length;
    const entryStrengthless = !hasExplicitStrength(prod);
    if (!entryStrengthless) continue;

    if (!prod.generic && refVariantKey && (isVisitOnly || refVariantWordsCount > 1)) {
      const sameVariantTargets = rawDistinctProducts.filter((candidate) => {
        if (candidate === entry) return false;
        if (getIngredientSetSignature(candidate.product) !== refIngSig) return false;
        if (getVariantKey(candidate.product) !== refVariantKey) return false;
        return Boolean(candidate.product.brand) || hasExplicitStrength(candidate.product);
      });
      if (sameVariantTargets.length > 0) {
        for (const target of sameVariantTargets) {
          absorbOrigins(target, entry.origins);
        }
        absorbedSignatures.add(entry.signature);
        continue;
      }
    }

    if (!isVisitOnly) continue;

    if (prod.generic) {
      const sameGenericWithStrength = rawDistinctProducts.filter(
        (candidate) =>
          candidate !== entry &&
          candidate.product.generic?.id === prod.generic?.id &&
          hasExplicitStrength(candidate.product)
      );
      if (sameGenericWithStrength.length > 0) {
        for (const target of sameGenericWithStrength) {
          absorbOrigins(target, entry.origins);
        }
        absorbedSignatures.add(entry.signature);
        continue;
      }
    }

    const isGenericRef = Boolean(prod.generic);
    const isFamilyRef = !isGenericRef && Boolean(prod.familyName);
    if (!isGenericRef && !isFamilyRef) continue;

    const refFamily = prod.familyName;

    const matchingUserProducts = rawDistinctProducts.filter((candidate) => {
      if (candidate === entry) return false;
      if (!candidate.origins.includes('user')) return false;
      if (getIngredientSetSignature(candidate.product) !== refIngSig) return false;
      if (isFamilyRef) {
        return getFamilyWord(candidate.product) === refFamily;
      }
      return true;
    });

    if (matchingUserProducts.length > 0) {
      for (const target of matchingUserProducts) {
        absorbOrigins(target, entry.origins);
      }
      absorbedSignatures.add(entry.signature);
    }
  }

  const distinctProducts = rawDistinctProducts.filter(
    (entry) => !absorbedSignatures.has(entry.signature)
  );

  // 3. Detect duplicate ingredients across DIFFERENT products
  const ingredientToProducts = new Map<
    string,
    Map<
      string,
      {
        medicinePhrase: string;
        brandId?: string;
        brandName?: string;
        strength?: string;
        sourceUrl?: string;
        origin?: string;
        origins?: string[];
      }
    >
  >();

  for (const entry of distinctProducts) {
    const prod = entry.product;
    for (const ing of prod.ingredients) {
      let productMap = ingredientToProducts.get(ing.genericId);
      if (!productMap) {
        productMap = new Map();
        ingredientToProducts.set(ing.genericId, productMap);
      }

      if (!productMap.has(entry.signature)) {
        productMap.set(entry.signature, {
          medicinePhrase: prod.phrase,
          brandId: prod.brand?.id,
          brandName: prod.brand?.name,
          strength: ing.strength,
          sourceUrl: prod.brand?.sourceUrl,
          origin: entry.originLabel,
          origins: entry.origins,
        });
      }
    }
  }

  const duplicateIngredients: DuplicateIngredientClash[] = [];
  for (const [genericId, prodsMap] of ingredientToProducts.entries()) {
    const prods = Array.from(prodsMap.values());
    if (prods.length > 1) {
      const genObj = genericById.get(genericId);
      const genericName = genObj ? genObj.name : genericId;
      const namesList = prods.map((p) => p.brandName ?? p.medicinePhrase).join(' and ');

      duplicateIngredients.push({
        genericId,
        genericName,
        products: prods,
        advice: `Both ${namesList} contain ${genericName}. Ask your doctor or pharmacist about total daily intake to prevent accidental overdose.`,
      });
    }
  }

  // 4. Check interactions between distinct products
  const clashesMap = new Map<string, ClashRecord>();
  const checkedNoneMap = new Map<string, CheckedNoneListedPair>();
  const notCoveredMap = new Map<string, NotCoveredPair>();

  for (let i = 0; i < distinctProducts.length; i++) {
    const entryA = distinctProducts[i];
    if (!entryA) continue;
    for (let j = i + 1; j < distinctProducts.length; j++) {
      const entryB = distinctProducts[j];
      if (!entryB) continue;

      const prodA = entryA.product;
      const prodB = entryB.product;

      for (const ingA of prodA.ingredients) {
        for (const ingB of prodB.ingredients) {
          if (ingA.genericId === ingB.genericId) continue;

          const [gLow, gHigh] = [ingA.genericId, ingB.genericId].sort();
          if (!gLow || !gHigh) continue;
          const lookupKey = `${gLow}|${gHigh}`;

          const genA = genericById.get(ingA.genericId);
          const genB = genericById.get(ingB.genericId);
          const nameA = genA ? genA.name : ingA.genericId;
          const nameB = genB ? genB.name : ingB.genericId;

          const pairClashKey = `${entryA.signature}#${entryB.signature}#${ingA.genericId}#${ingB.genericId}`;

          const inter = interactionsMap.get(lookupKey);
          if (inter) {
            if (!clashesMap.has(pairClashKey)) {
              const ddIdA = ingA.genericId === inter.genericA ? inter.ddinterIdA : inter.ddinterIdB;
              const ddIdB = ingA.genericId === inter.genericA ? inter.ddinterIdB : inter.ddinterIdA;

              clashesMap.set(pairClashKey, {
                medicineA: prodA.phrase,
                medicineB: prodB.phrase,
                genericA: ingA.genericId,
                genericB: ingB.genericId,
                genericNameA: nameA,
                genericNameB: nameB,
                originA: entryA.originLabel,
                originB: entryB.originLabel,
                originsA: entryA.origins,
                originsB: entryB.origins,
                severity: inter.severity,
                status: 'clash_found',
                source: inter.source,
                sourceUrl: inter.sourceUrl,
                ddinterIdA: ddIdA,
                ddinterIdB: ddIdB,
                explanationKey: `interaction_${gLow}_${gHigh}`,
                explanationParams: {
                  drugA: nameA,
                  drugB: nameB,
                  severity: inter.severity,
                },
                advice: `Ask your doctor about taking ${nameA} and ${nameB} together.`,
              });
            }
          } else {
            const bothKnownToDDInter =
              Boolean(genA && genA.ddinterId) && Boolean(genB && genB.ddinterId);
            const atLeastOneCovered = Boolean(
              (genA && genA.coveredByDDInterDownload) ||
                (genB && genB.coveredByDDInterDownload)
            );

            if (bothKnownToDDInter && atLeastOneCovered) {
              if (!checkedNoneMap.has(pairClashKey)) {
                checkedNoneMap.set(pairClashKey, {
                  medicineA: prodA.phrase,
                  medicineB: prodB.phrase,
                  genericA: ingA.genericId,
                  genericB: ingB.genericId,
                  genericNameA: nameA,
                  genericNameB: nameB,
                  originA: entryA.originLabel,
                  originB: entryB.originLabel,
                  originsA: entryA.origins,
                  originsB: entryB.origins,
                  status: 'checked_none_listed',
                  advice: `No interaction between ${nameA} and ${nameB} is listed in DDInter 2.0. Ask your doctor about taking them together.`,
                });
              }
            } else {
              if (!notCoveredMap.has(pairClashKey)) {
                const reason: 'atc_not_downloaded' | 'drug_not_in_ddinter' =
                  !bothKnownToDDInter ? 'drug_not_in_ddinter' : 'atc_not_downloaded';

                notCoveredMap.set(pairClashKey, {
                  medicineA: prodA.phrase,
                  medicineB: prodB.phrase,
                  genericA: ingA.genericId,
                  genericB: ingB.genericId,
                  genericNameA: nameA,
                  genericNameB: nameB,
                  originA: entryA.originLabel,
                  originB: entryB.originLabel,
                  originsA: entryA.origins,
                  originsB: entryB.origins,
                  status: 'not_covered',
                  reason,
                  advice: `Interaction data for ${nameA} and ${nameB} is not covered in our current dataset. Ask your doctor or pharmacist.`,
                });
              }
            }
          }
        }
      }
    }
  }

  // 5. Deterministic sorting
  const clashes = Array.from(clashesMap.values()).sort((a, b) => {
    const diff = SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
    if (diff !== 0) return diff;
    const cmpA = a.genericNameA.localeCompare(b.genericNameA);
    if (cmpA !== 0) return cmpA;
    return a.genericNameB.localeCompare(b.genericNameB);
  });

  duplicateIngredients.sort((a, b) => a.genericName.localeCompare(b.genericName));

  const checkedNoneListed = Array.from(checkedNoneMap.values()).sort((a, b) => {
    const cmp = a.genericNameA.localeCompare(b.genericNameA);
    if (cmp !== 0) return cmp;
    return a.genericNameB.localeCompare(b.genericNameB);
  });

  const notCovered = Array.from(notCoveredMap.values()).sort((a, b) => {
    const cmp = a.genericNameA.localeCompare(b.genericNameA);
    if (cmp !== 0) return cmp;
    return a.genericNameB.localeCompare(b.genericNameB);
  });

  return {
    clashes,
    duplicateIngredients,
    checkedNoneListed,
    notCovered,
    unresolvedMedicines,
  };
}
