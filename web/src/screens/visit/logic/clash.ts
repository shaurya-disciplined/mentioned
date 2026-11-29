import {
  CLASH_MAX,
  ID_MAX_CHARS,
  SHORT_TEXT_MAX_CHARS,
  TITLE_MAX_CHARS,
  URL_MAX_CHARS,
} from "@mentioned/core/contract";
import {
  checkClashes,
  findMentions,
  parseMedicineIdentity,
  resolveMedicine,
  type ClashRecord,
  type MedicineInput,
  type ResolvedMedicine,
} from "@mentioned/core/meds";
import {
  createMedicineRecord,
  createStoreId,
  isClashCheckEnabledForVisit,
  truncateSafe,
  type HealthStore,
  type MedicineRecord,
  type TranscriptSegment,
  type UserSettings,
  type VisitAfterData,
  type VisitRecord,
  type WireClash,
} from "@mentioned/core/store";
import { localDateYmd } from "./after";
import { transcriptToPlainText } from "./transcript";
import type { VisitClashSummary } from "./types";

function makeWireId(prefix: string, index: number, gA: string, gB: string): string {
  const cleanA = gA.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20);
  const cleanB = gB.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20);
  return `${prefix}-${index}-${cleanA}-${cleanB}`.slice(0, ID_MAX_CHARS);
}

function cleanRequired(value: string, fallback: string, maxChars: number): string {
  const cleaned = value.replaceAll("\u0000", "").trim();
  return truncateSafe(cleaned || fallback, maxChars) || fallback;
}

function cleanOptional(value: string | undefined, maxChars: number): string | undefined {
  if (!value) return undefined;
  const cleaned = value.replaceAll("\u0000", "").trim();
  if (!cleaned) return undefined;
  return truncateSafe(cleaned, maxChars) || undefined;
}

function mapPairFields(
  id: string,
  pair: {
    medicineA: string;
    medicineB: string;
    genericA: string;
    genericB: string;
    genericNameA: string;
    genericNameB: string;
    originA?: string;
    originB?: string;
    ddinterIdA?: string;
    ddinterIdB?: string;
  },
) {
  const originA = cleanOptional(pair.originA, SHORT_TEXT_MAX_CHARS);
  const originB = cleanOptional(pair.originB, SHORT_TEXT_MAX_CHARS);
  const ddinterIdA = cleanOptional(pair.ddinterIdA, SHORT_TEXT_MAX_CHARS);
  const ddinterIdB = cleanOptional(pair.ddinterIdB, SHORT_TEXT_MAX_CHARS);
  return {
    id,
    medicineA: cleanRequired(pair.medicineA || pair.genericNameA, "Medicine A", TITLE_MAX_CHARS),
    medicineB: cleanRequired(pair.medicineB || pair.genericNameB, "Medicine B", TITLE_MAX_CHARS),
    genericA: cleanRequired(pair.genericA, "unknown", TITLE_MAX_CHARS),
    genericB: cleanRequired(pair.genericB, "unknown", TITLE_MAX_CHARS),
    genericNameA: cleanRequired(pair.genericNameA, "Unknown", TITLE_MAX_CHARS),
    genericNameB: cleanRequired(pair.genericNameB, "Unknown", TITLE_MAX_CHARS),
    ...(originA ? { originA } : {}),
    ...(originB ? { originB } : {}),
    ...(ddinterIdA ? { ddinterIdA } : {}),
    ...(ddinterIdB ? { ddinterIdB } : {}),
  };
}

/**
 * Runs deterministic `core/meds` clash and duplicate-ingredient checks across:
 * - active current medicines (`origin: "user"`)
 * - medicines heard in the full transcript (`origin: "visit"`)
 * and maps results to contract-valid `WireClash[]` under `CLASH_MAX`.
 */
export function runVisitClashCheck(input: {
  visit?: Pick<VisitRecord, "clashCheckOverride">;
  settings: Pick<UserSettings, "clashCheckEnabled">;
  activeMedicines: readonly MedicineRecord[];
  transcriptSegments: readonly TranscriptSegment[];
  heardPrescriptions?: VisitAfterData["heardPrescriptions"];
}): VisitClashSummary {
  const enabled = isClashCheckEnabledForVisit(input.visit, input.settings);
  if (!enabled) {
    return {
      enabled: false,
      clashResult: null,
      wireClashes: [],
      clashByWireId: new Map(),
      duplicateIngredients: [],
      notCovered: [],
      unresolvedMedicines: [],
      checkedNoneCount: 0,
    };
  }

  const clashInputs: MedicineInput[] = [];

  for (const med of input.activeMedicines) {
    if (med.stoppedAt !== undefined) continue;
    const phrase = (med.phraseAsSaid || med.name).trim();
    if (!phrase) continue;
    clashInputs.push({ phrase, origin: "user" });
  }

  const plainText = transcriptToPlainText(input.transcriptSegments);
  const mentions = findMentions(plainText);
  for (const mention of mentions) {
    clashInputs.push({ phrase: mention.matchedText, origin: "visit" });
  }

  for (const rx of input.heardPrescriptions ?? []) {
    const phrase = resolveHeardPrescriptionPhrase(rx);
    if (!phrase) continue;
    clashInputs.push({ phrase, origin: "visit" });
  }

  const clashResult = checkClashes(clashInputs);
  const wireClashes: WireClash[] = [];
  const clashByWireId = new Map<string, ClashRecord>();

  // Prioritize actual clashes first, then not_covered, then checked_none_listed under CLASH_MAX.
  for (let i = 0; i < clashResult.clashes.length && wireClashes.length < CLASH_MAX; i += 1) {
    const c = clashResult.clashes[i]!;
    const id = makeWireId("clf", i, c.genericA, c.genericB);
    clashByWireId.set(id, c);
    wireClashes.push({
      ...mapPairFields(id, c),
      status: "clash_found",
      severity: c.severity,
      source: truncateSafe(c.source, SHORT_TEXT_MAX_CHARS) || "DDInter 2.0",
      sourceUrl: truncateSafe(c.sourceUrl, URL_MAX_CHARS) || "https://ddinter2.scbdd.com/",
    });
  }

  for (let i = 0; i < clashResult.notCovered.length && wireClashes.length < CLASH_MAX; i += 1) {
    const nc = clashResult.notCovered[i]!;
    const id = makeWireId("clnc", i, nc.genericA, nc.genericB);
    wireClashes.push({
      ...mapPairFields(id, nc),
      status: "not_covered",
      reason: nc.reason,
    });
  }

  for (
    let i = 0;
    i < clashResult.checkedNoneListed.length && wireClashes.length < CLASH_MAX;
    i += 1
  ) {
    const ok = clashResult.checkedNoneListed[i]!;
    const id = makeWireId("clok", i, ok.genericA, ok.genericB);
    wireClashes.push({
      ...mapPairFields(id, ok),
      status: "checked_none_listed",
    });
  }

  return {
    enabled: true,
    clashResult,
    wireClashes,
    clashByWireId,
    duplicateIngredients: clashResult.duplicateIngredients,
    notCovered: clashResult.notCovered,
    unresolvedMedicines: clashResult.unresolvedMedicines,
    checkedNoneCount: clashResult.checkedNoneListed.length,
  };
}

export interface HeardPrescriptionStatus {
  prescription: VisitAfterData["heardPrescriptions"][number];
  resolvedPhrase: string;
  status: "already_listed" | "changed" | "new";
  matchedActiveName?: string;
}

export function resolveHeardPrescriptionPhrase(
  rx: VisitAfterData["heardPrescriptions"][number],
): string {
  const base = rx.name.trim();
  if (!base) return "";
  const dose = rx.doseAsSaid?.trim() ?? "";
  if (dose && !/\d/.test(base) && /\d/.test(dose)) {
    const combined = `${base} ${dose}`;
    const baseRes = resolveMedicine(base);
    const combinedRes = resolveMedicine(combined);
    if (
      (combinedRes.confidence === "exact" || combinedRes.confidence === "alias") &&
      (combinedRes.brand !== undefined ||
        (combinedRes.generic !== undefined && combinedRes.ingredients.some((i) => i.strength)) ||
        (combinedRes.strengthMismatch === true && baseRes.brand === undefined))
    ) {
      return combined;
    }
  }
  return base;
}

function ingSignature(resolved: ResolvedMedicine): string {
  return Array.from(new Set(resolved.ingredients.map((i) => i.genericId)))
    .sort()
    .join("+");
}

function variantKeyOf(resolved: ResolvedMedicine): string {
  if (resolved.brand) return parseMedicineIdentity(resolved.brand.name).variantKey;
  if (resolved.matchedName) return parseMedicineIdentity(resolved.matchedName).variantKey;
  if (resolved.familyName) return resolved.familyName.toLowerCase().trim();
  return parseMedicineIdentity(resolved.phrase).variantKey;
}

function strengthSignatureOf(resolved: ResolvedMedicine): string {
  if (resolved.statedStrengths && resolved.statedStrengths.length > 0) {
    return resolved.statedStrengths.join(",");
  }
  const ingStr = resolved.ingredients
    .map((i) => (i.strength ?? "").toLowerCase().replace(/\s+/g, ""))
    .filter(Boolean);
  if (ingStr.length > 0) return ingStr.join("+");
  if (resolved.brand) {
    const brandStr = parseMedicineIdentity(resolved.brand.name).strengths;
    if (brandStr.length > 0) return brandStr.join(",");
  }
  return parseMedicineIdentity(resolved.phrase).strengths.join(",");
}

function compareIdentityAgainstMed(
  rxRes: ResolvedMedicine,
  medRes: ResolvedMedicine,
): "already_listed" | "changed" | "different" {
  if (rxRes.brand && medRes.brand) {
    if (rxRes.brand.id === medRes.brand.id) return "already_listed";
    if (
      variantKeyOf(rxRes) === variantKeyOf(medRes) &&
      ingSignature(rxRes) === ingSignature(medRes)
    ) {
      return "changed";
    }
    return "different";
  }
  if (rxRes.generic && medRes.generic && rxRes.generic.id === medRes.generic.id) {
    const rxStr = strengthSignatureOf(rxRes);
    const medStr = strengthSignatureOf(medRes);
    if (rxStr && medStr && rxStr !== medStr) return "changed";
    return "already_listed";
  }
  const rxIng = ingSignature(rxRes);
  const medIng = ingSignature(medRes);
  const rxVar = variantKeyOf(rxRes);
  const medVar = variantKeyOf(medRes);
  if (rxIng && medIng && rxIng === medIng && rxVar && medVar && rxVar === medVar) {
    const rxStr = strengthSignatureOf(rxRes);
    const medStr = strengthSignatureOf(medRes);
    if (!rxStr || !medStr || rxStr === medStr) return "already_listed";
    return "changed";
  }
  if (
    rxRes.confidence === "unknown" &&
    medRes.confidence === "unknown" &&
    parseMedicineIdentity(rxRes.phrase).normalizedRaw ===
      parseMedicineIdentity(medRes.phrase).normalizedRaw
  ) {
    return "already_listed";
  }
  return "different";
}

function isSameHeardMedicine(a: ResolvedMedicine, b: ResolvedMedicine): boolean {
  if (a.brand && b.brand) return a.brand.id === b.brand.id;
  if (a.generic && b.generic && a.generic.id === b.generic.id) {
    const sa = strengthSignatureOf(a);
    const sb = strengthSignatureOf(b);
    return !sa || !sb || sa === sb;
  }
  const ingA = ingSignature(a);
  const ingB = ingSignature(b);
  const varA = variantKeyOf(a);
  const varB = variantKeyOf(b);
  if (ingA && ingB && ingA === ingB && varA && varB && varA === varB) {
    const sa = strengthSignatureOf(a);
    const sb = strengthSignatureOf(b);
    return !sa || !sb || sa === sb;
  }
  return (
    parseMedicineIdentity(a.phrase).normalizedRaw ===
    parseMedicineIdentity(b.phrase).normalizedRaw
  );
}

function specificityRank(resolved: ResolvedMedicine): number {
  let score = 0;
  if (resolved.brand) score += 4;
  else if (resolved.generic) score += 2;
  if (strengthSignatureOf(resolved)) score += 2;
  if (resolved.confidence === "exact") score += 1;
  return score;
}

/**
 * Deduplicates heard prescriptions and classifies each against the user's active
 * medicines by `core/meds` identity so already-listed medicines are not offered as duplicates.
 */
export function classifyHeardPrescriptions(
  heard: VisitAfterData["heardPrescriptions"],
  activeMedicines: readonly MedicineRecord[],
): HeardPrescriptionStatus[] {
  const candidates: Array<{
    prescription: VisitAfterData["heardPrescriptions"][number];
    resolvedPhrase: string;
    resolved: ResolvedMedicine;
  }> = [];

  for (const rx of heard) {
    const resolvedPhrase = resolveHeardPrescriptionPhrase(rx);
    if (!resolvedPhrase) continue;
    const resolved = resolveMedicine(resolvedPhrase, { source: "visit" });
    const existingIdx = candidates.findIndex((c) => isSameHeardMedicine(c.resolved, resolved));
    if (existingIdx >= 0) {
      const existing = candidates[existingIdx]!;
      if (specificityRank(resolved) > specificityRank(existing.resolved)) {
        candidates[existingIdx] = { prescription: rx, resolvedPhrase, resolved };
      }
      continue;
    }
    candidates.push({ prescription: rx, resolvedPhrase, resolved });
  }

  const active = activeMedicines.filter((m) => m.stoppedAt === undefined);
  const activeResolved = active.map((med) => ({
    med,
    resolved: resolveMedicine((med.phraseAsSaid || med.name).trim()),
  }));

  return candidates.map(({ prescription, resolvedPhrase, resolved }) => {
    let changedMatch: string | undefined;
    for (const item of activeResolved) {
      const cmp = compareIdentityAgainstMed(resolved, item.resolved);
      if (cmp === "already_listed") {
        return {
          prescription,
          resolvedPhrase,
          status: "already_listed" as const,
          matchedActiveName: item.med.name || item.med.phraseAsSaid,
        };
      }
      if (cmp === "changed" && !changedMatch) {
        changedMatch = item.med.name || item.med.phraseAsSaid;
      }
    }
    if (changedMatch) {
      return {
        prescription,
        resolvedPhrase,
        status: "changed" as const,
        matchedActiveName: changedMatch,
      };
    }
    return {
      prescription,
      resolvedPhrase,
      status: "new" as const,
    };
  });
}

/**
 * Re-reads active medicines from the store and saves only genuinely new or changed
 * heard prescriptions, making repeated clicks and post-reload retries harmless.
 */
export async function saveHeardPrescriptionsToStore(
  store: HealthStore,
  items: VisitAfterData["heardPrescriptions"],
  visitId: string,
  now = new Date().toISOString(),
): Promise<MedicineRecord[]> {
  const active = await store.listMedicines({ activeOnly: true });
  const classified = classifyHeardPrescriptions(items, active);
  const toSave = classified.filter((entry) => entry.status !== "already_listed");
  const saved: MedicineRecord[] = [];
  for (const entry of toSave) {
    const rec = createMedicineRecord({
      id: createStoreId("med"),
      phraseAsSaid: entry.resolvedPhrase,
      doseAsSaid: entry.prescription.doseAsSaid,
      timingAsSaid: entry.prescription.timingAsSaid,
      startedAt: localDateYmd(now),
      origin: "visit",
      visitId,
      now,
    });
    await store.putMedicine(rec);
    saved.push(rec);
  }
  return saved;
}
