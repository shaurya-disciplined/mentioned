import type { ApiError } from "@mentioned/core/contract";
import {
  DEVANAGARI_FAMILY_MAP,
  findMentions,
  normalizeDevanagariDigits,
  parseMedicineIdentity,
  resolveMedicine,
  type Mention,
  type NotCoveredPair,
  type SeverityLevel,
} from "@mentioned/core/meds";
import type {
  BriefItem,
  HistoryDigest,
  TranscriptSegment,
  VisitBriefRecord,
  VisitCatchData,
} from "@mentioned/core/store";
import { BRIEF_KIND_LABELS } from "./brief";
import { transcriptToPlainText } from "./transcript";
import type {
  AmbiguousMedicineMention,
  ReconciledBetterAnswer,
  ReconciledBriefGapItem,
  ReconciledCatchReport,
  ReconciledClashGroup,
  ReconciledClashItem,
  ReconciledMedicineGapItem,
  VisitClashSummary,
} from "./types";

export type MedicineMentionKind = "mentioned" | "partial" | "none";

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  Major: 3,
  Moderate: 2,
  Minor: 1,
  Unknown: 0,
};

function ingredientIds(ingredients: readonly { genericId: string }[]): Set<string> {
  const ids = new Set<string>();
  for (const ingredient of ingredients) {
    if (ingredient.genericId) ids.add(ingredient.genericId);
  }
  return ids;
}

function sameIdSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size === 0 || right.size === 0 || left.size !== right.size) return false;
  for (const id of left) {
    if (!right.has(id)) return false;
  }
  return true;
}

function overlaps(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size === 0 || right.size === 0) return false;
  for (const id of left) {
    if (right.has(id)) return true;
  }
  return false;
}

function familyWord(name: string, explicit?: string): string {
  const fromExplicit = explicit?.trim().toLowerCase() ?? "";
  if (fromExplicit) return fromExplicit;
  return parseMedicineIdentity(name).familyWord.trim().toLowerCase();
}

function isBareFamilyMention(mention: Mention, mentionFamily: string): boolean {
  if (!mentionFamily || mention.unresolvedVariant) return false;
  let text = normalizeDevanagariDigits(mention.matchedText.trim());
  const firstTok = text.split(/\s+/)[0] ?? "";
  const devMapped = DEVANAGARI_FAMILY_MAP.get(firstTok);
  if (devMapped) {
    const rest = text.slice(firstTok.length).trim();
    text = rest ? `${devMapped} ${rest}` : devMapped;
  }
  const parsed = parseMedicineIdentity(text);
  return (
    parsed.variantWords.length === 1 &&
    parsed.familyWord === mentionFamily &&
    parsed.strengths.length === 0
  );
}

/**
 * A medicine is mentioned only for the same product, the same full ingredient
 * set, or its bare family name. A different variant of the same family with a
 * different ingredient set (or any partial ingredient overlap) is "partial".
 */
export function classifyMedicineMention(
  medicineName: string,
  mention: Mention,
): MedicineMentionKind {
  const resolved = resolveMedicine(medicineName);
  const medIds = ingredientIds(resolved.ingredients);
  const medFamily = familyWord(medicineName, resolved.familyName);
  const mentionFamily = familyWord(mention.matchedText, mention.familyName);
  const mentionIds = ingredientIds(mention.ingredients);
  const sameText =
    medicineName.trim().toLowerCase() === mention.matchedText.trim().toLowerCase();
  const sameProduct =
    sameText ||
    (resolved.brand !== undefined && mention.kind === "brand" && mention.id === resolved.brand.id) ||
    (resolved.generic !== undefined &&
      mention.kind === "generic" &&
      mention.id === resolved.generic.id);

  if (sameProduct && (mention.confidence === "exact" || mention.confidence === "alias" || sameText)) {
    return "mentioned";
  }
  if (sameIdSet(medIds, mentionIds)) return "mentioned";
  if (medFamily && mentionFamily && medFamily === mentionFamily) {
    if (medIds.size > 0 && mentionIds.size > 0 && !sameIdSet(medIds, mentionIds)) {
      return "partial";
    }
    if (isBareFamilyMention(mention, mentionFamily)) {
      return "mentioned";
    }
    return "partial";
  }

  let partial = overlaps(medIds, mentionIds);
  for (const candidate of mention.candidates ?? []) {
    if (resolved.brand && candidate.id === resolved.brand.id) partial = true;
    if (resolved.generic && candidate.id === resolved.generic.id) partial = true;
    const candidateIds = ingredientIds(resolveMedicine(candidate.name).ingredients);
    if (overlaps(medIds, candidateIds)) partial = true;
  }
  return partial ? "partial" : "none";
}

export function findBestMedicineMatch(
  medicineName: string,
  mentions: readonly Mention[],
): { kind: Exclude<MedicineMentionKind, "none">; mention: Mention } | null {
  let partial: Mention | null = null;
  for (const mention of mentions) {
    const kind = classifyMedicineMention(medicineName, mention);
    if (kind === "mentioned") return { kind, mention };
    if (kind === "partial" && !partial) partial = mention;
  }
  return partial ? { kind: "partial", mention: partial } : null;
}

function productPairKey(a: string, b: string): string {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  return left <= right ? `${left}\u0001${right}` : `${right}\u0001${left}`;
}

function orderedProductNames(a: string, b: string): { productA: string; productB: string } {
  const left = a.trim();
  const right = b.trim();
  if (left.toLowerCase() <= right.toLowerCase()) return { productA: left, productB: right };
  return { productA: right, productB: left };
}

function compareClashItems(a: ReconciledClashItem, b: ReconciledClashItem): number {
  const severity = SEVERITY_RANK[b.clash.severity] - SEVERITY_RANK[a.clash.severity];
  if (severity !== 0) return severity;
  const name = a.clash.genericNameA.localeCompare(b.clash.genericNameA);
  if (name !== 0) return name;
  return a.clash.genericNameB.localeCompare(b.clash.genericNameB);
}

/**
 * Groups ingredient-level clashes under the two products involved.
 * Major, Moderate and Minor stay in that order. Unknown severity is separate
 * so ungraded DDInter rows do not bury a real warning.
 */
export function groupReconciledClashes(clashes: readonly ReconciledClashItem[]): {
  gradedClashGroups: ReconciledClashGroup[];
  ungradedClashGroups: ReconciledClashGroup[];
} {
  const groups = new Map<string, { productA: string; productB: string; items: ReconciledClashItem[] }>();
  for (const item of clashes) {
    const names = orderedProductNames(item.clash.medicineA, item.clash.medicineB);
    const key = productPairKey(names.productA, names.productB);
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    else groups.set(key, { ...names, items: [item] });
  }

  const graded: ReconciledClashGroup[] = [];
  const ungraded: ReconciledClashGroup[] = [];
  for (const [key, group] of groups) {
    const gradedItems = group.items.filter((item) => item.clash.severity !== "Unknown");
    const ungradedItems = group.items.filter((item) => item.clash.severity === "Unknown");
    if (gradedItems.length > 0) {
      gradedItems.sort(compareClashItems);
      const highest = gradedItems.reduce<SeverityLevel>((best, item) => {
        return SEVERITY_RANK[item.clash.severity] > SEVERITY_RANK[best] ? item.clash.severity : best;
      }, gradedItems[0]!.clash.severity);
      graded.push({
        key,
        productA: group.productA,
        productB: group.productB,
        highestSeverity: highest,
        items: gradedItems,
      });
    }
    if (ungradedItems.length > 0) {
      ungradedItems.sort(compareClashItems);
      ungraded.push({
        key: `${key}\u0001ungraded`,
        productA: group.productA,
        productB: group.productB,
        highestSeverity: "Unknown",
        items: ungradedItems,
      });
    }
  }

  const byGroup = (a: ReconciledClashGroup, b: ReconciledClashGroup) => {
    const severity = SEVERITY_RANK[b.highestSeverity] - SEVERITY_RANK[a.highestSeverity];
    if (severity !== 0) return severity;
    const name = a.productA.localeCompare(b.productA);
    if (name !== 0) return name;
    return a.productB.localeCompare(b.productB);
  };
  graded.sort(byGroup);
  ungraded.sort(byGroup);
  return { gradedClashGroups: graded, ungradedClashGroups: ungraded };
}

function productWithIngredient(product: string, ingredient: string): string {
  const productName = product.trim();
  const ingredientName = ingredient.trim();
  if (productName.toLowerCase() === ingredientName.toLowerCase()) return productName;
  return `${productName} (${ingredientName})`;
}

/** Plain words for a pair the local interaction data could not check. */
export function describeUncheckedPair(pair: NotCoveredPair): string {
  const left = productWithIngredient(pair.medicineA, pair.genericNameA);
  const right = productWithIngredient(pair.medicineB, pair.genericNameB);
  const why =
    pair.reason === "atc_not_downloaded"
      ? "We have not loaded interaction data for this ingredient group yet."
      : "One of these ingredients is not in the DDInter list we have.";
  return `${left} and ${right}: ${why} Ask your doctor or pharmacist.`;
}

function extractQuoteAround(text: string, mention: Mention): string {
  const start = Math.max(0, mention.start - 30);
  const end = Math.min(text.length, mention.end + 40);
  const slice = text.slice(start, end).trim();
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${slice}${suffix}`;
}

function resolveHistorySourceLabel(history: HistoryDigest, historyId: string): string {
  const entry = history.entries.find((e) => e.id === historyId);
  if (entry) {
    const kindWord = entry.kind === "report" ? "Report" : entry.kind === "symptom" ? "Symptom" : "Note";
    return `${kindWord} (${entry.at.slice(0, 10)}): ${entry.title}`;
  }
  const med = history.medicines.find((m) => m.id === historyId);
  if (med) return `Current medicine: ${med.name}`;
  const allergy = history.allergies.find((a) => a.id === historyId);
  if (allergy) return `Allergy: ${allergy.substance}`;
  const past = history.pastVisits.find((v) => v.id === historyId);
  if (past) return `Past visit (${past.at.slice(0, 10)}): ${past.title}`;
  return "Saved health history";
}

function describeBriefSource(item: BriefItem): string {
  return `Visit brief — ${BRIEF_KIND_LABELS[item.kind]}`;
}

function currentMedCardCoversMedicine(cardText: string, medicineName: string): boolean {
  const cardMentions = findMentions(cardText);
  if (findBestMedicineMatch(medicineName, cardMentions) !== null) return true;
  const fold = (value: string) =>
    normalizeDevanagariDigits(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const hay = fold(cardText);
  const needle = fold(medicineName);
  return needle.length > 0 && hay.includes(needle);
}

/**
 * Reconciles AI Catch output against local `core/meds` truth and full-pass transcript
 * completeness. Live checklist ticks are provisional and never decide, soften, or hide
 * anything in the report; when Catch AI fails, it never substitutes live ticks.
 */
export function reconcileCatchReport(input: {
  brief: VisitBriefRecord | null;
  history: HistoryDigest;
  transcriptSegments: readonly TranscriptSegment[];
  clashSummary: VisitClashSummary;
  aiCatch: VisitCatchData | null;
  aiError?: ApiError;
  briefPrepareError?: ApiError;
  hasUntranscribedParts: boolean;
  crisisDetected: boolean;
}): ReconciledCatchReport {
  const plainText = transcriptToPlainText(input.transcriptSegments);
  const noSpeechHeard = plainText.length === 0 && !input.hasUntranscribedParts;
  const localMentions = findMentions(plainText);
  const briefItems = input.brief?.items ?? [];
  const briefById = new Map(briefItems.map((i) => [i.id, i]));
  const hasBrief = briefItems.length > 0;
  const loggedItemsChecked = briefItems.some((item) => item.kind !== "question");
  const questionsChecked = briefItems.some((item) => item.kind === "question");

  // 1. Clashes (data-backed only; AI only supplies optional explanation)
  const aiExplanations = new Map<string, string>();
  for (const c of input.aiCatch?.clashes ?? []) {
    aiExplanations.set(c.id, c.explanation);
  }
  const clashes: ReconciledClashItem[] = [];
  for (const [wireId, clash] of input.clashSummary.clashByWireId.entries()) {
    clashes.push({
      id: wireId,
      clash,
      aiExplanation: aiExplanations.get(wireId),
    });
  }

  const grouped = groupReconciledClashes(clashes);

  if (noSpeechHeard) {
    return {
      clashCheckEnabled: input.clashSummary.enabled,
      clashes,
      gradedClashGroups: grouped.gradedClashGroups,
      ungradedClashGroups: grouped.ungradedClashGroups,
      duplicateIngredients: input.clashSummary.duplicateIngredients,
      notCovered: input.clashSummary.notCovered,
      unresolvedMedicines: input.clashSummary.unresolvedMedicines,
      checkedNoneCount: input.clashSummary.checkedNoneCount,
      neverMentioned: [],
      questionsUnasked: [],
      medicinesNeverMentioned: [],
      possiblyMentionedMedicines: [],
      unknownItems: [],
      unknownMedicines: [],
      betterAnswers: [],
      hasBrief,
      loggedItemsChecked,
      questionsChecked,
      ...(input.briefPrepareError ? { briefPrepareError: input.briefPrepareError } : {}),
      hasTranscript: false,
      hasUntranscribedParts: false,
      noSpeechHeard: true,
      aiFailed: false,
      aiError: input.aiError,
      crisisDetected: input.crisisDetected,
    };
  }

  const hasTranscript = plainText.length > 0;

  // 2. Medicines never mentioned (strict no-false-claims guard; no live-tick substitution)
  const historyMedById = new Map(input.history.medicines.map((m) => [m.id, m]));
  const candidateMedIds = input.aiCatch
    ? input.aiCatch.medicinesNeverMentioned.map((m) => m.id)
    : input.hasUntranscribedParts
      ? input.history.medicines.map((m) => m.id)
      : [];

  const medicinesNeverMentioned: ReconciledMedicineGapItem[] = [];
  const possiblyMentionedMedicines: AmbiguousMedicineMention[] = [];
  const unknownMedicines: ReconciledMedicineGapItem[] = [];

  for (const medId of candidateMedIds) {
    const med = historyMedById.get(medId);
    if (!med) continue;

    const match = findBestMedicineMatch(med.name, localMentions);
    if (match?.kind === "mentioned") continue;
    if (match?.kind === "partial") {
      possiblyMentionedMedicines.push({
        medicineId: med.id,
        medicineName: med.name,
        matchedText: match.mention.matchedText,
        quote: extractQuoteAround(plainText, match.mention),
        ambiguous: true,
      });
      continue;
    }

    const medGap: ReconciledMedicineGapItem = {
      id: med.id,
      name: med.name,
      ...(med.doseAsSaid ? { doseAsSaid: med.doseAsSaid } : {}),
      ...(med.timingAsSaid ? { timingAsSaid: med.timingAsSaid } : {}),
      sourceLabel: `Current medicines — ${med.name}${med.doseAsSaid ? ` (${med.doseAsSaid})` : ""}`,
    };

    if (input.hasUntranscribedParts) {
      unknownMedicines.push(medGap);
    } else {
      medicinesNeverMentioned.push(medGap);
    }
  }

  // 3. Brief logged items and planned questions (never decided or softened by live ticks)
  const neverMentioned: ReconciledBriefGapItem[] = [];
  const questionsUnasked: ReconciledBriefGapItem[] = [];
  const unknownItems: ReconciledBriefGapItem[] = [];

  if (input.hasUntranscribedParts) {
    const candidateIds = input.aiCatch
      ? [...input.aiCatch.neverMentioned.map((x) => x.id), ...input.aiCatch.questionsUnasked.map((x) => x.id)]
      : briefItems.map((i) => i.id);
    const seenIds = new Set<string>();
    for (const id of candidateIds) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const item = briefById.get(id);
      if (!item) continue;
      if (item.kind === "current_medicine") {
        const itemMeds = findMentions(item.text);
        const anyExactFound = itemMeds.some(
          (im) => findBestMedicineMatch(im.matchedText, localMentions)?.kind === "mentioned",
        );
        if (anyExactFound) continue;
        // Avoid listing the same current medicine twice (brief card + Current medicines entry)
        if (unknownMedicines.some((med) => currentMedCardCoversMedicine(item.text, med.name))) {
          continue;
        }
      }
      unknownItems.push({
        id: item.id,
        kind: item.kind,
        text: item.text,
        sourceLabel: describeBriefSource(item),
      });
    }
  } else if (input.aiCatch) {
    for (const { id } of input.aiCatch.neverMentioned) {
      const item = briefById.get(id);
      if (!item || item.kind === "question") continue;
      if (item.kind === "current_medicine") {
        const itemMeds = findMentions(item.text);
        const anyExactFound = itemMeds.some(
          (im) => findBestMedicineMatch(im.matchedText, localMentions)?.kind === "mentioned",
        );
        if (anyExactFound) continue;
      }
      neverMentioned.push({
        id: item.id,
        kind: item.kind,
        text: item.text,
        sourceLabel: describeBriefSource(item),
      });
    }

    for (const { id } of input.aiCatch.questionsUnasked) {
      const item = briefById.get(id);
      if (!item || item.kind !== "question") continue;
      questionsUnasked.push({
        id: item.id,
        kind: item.kind,
        text: item.text,
        sourceLabel: describeBriefSource(item),
      });
    }
  }

  // 4. Better answers tied to question + history source
  const betterAnswers: ReconciledBetterAnswer[] = [];
  for (const ans of input.aiCatch?.betterAnswers ?? []) {
    const q = briefById.get(ans.questionId);
    if (!q) continue;
    betterAnswers.push({
      questionId: ans.questionId,
      questionText: q.text,
      historyId: ans.historyId,
      historySourceLabel: resolveHistorySourceLabel(input.history, ans.historyId),
      text: ans.text,
    });
  }

  return {
    clashCheckEnabled: input.clashSummary.enabled,
    clashes,
    gradedClashGroups: grouped.gradedClashGroups,
    ungradedClashGroups: grouped.ungradedClashGroups,
    duplicateIngredients: input.clashSummary.duplicateIngredients,
    notCovered: input.clashSummary.notCovered,
    unresolvedMedicines: input.clashSummary.unresolvedMedicines,
    checkedNoneCount: input.clashSummary.checkedNoneCount,
    neverMentioned,
    questionsUnasked,
    medicinesNeverMentioned,
    possiblyMentionedMedicines,
    unknownItems,
    unknownMedicines,
    betterAnswers,
    hasBrief,
    loggedItemsChecked,
    questionsChecked,
    ...(input.briefPrepareError ? { briefPrepareError: input.briefPrepareError } : {}),
    hasTranscript,
    hasUntranscribedParts: input.hasUntranscribedParts,
    noSpeechHeard: false,
    aiFailed: input.aiError !== undefined || (hasTranscript && input.aiCatch === null),
    aiError: input.aiError,
    crisisDetected: input.crisisDetected,
  };
}
