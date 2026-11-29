import { TEXT_MAX_CHARS } from "@mentioned/core/contract";
import {
  confirmedVisitNotes,
  createMedicineRecord,
  storeError,
  truncateSafe,
  type ConfirmedAfterVisit,
  type HealthStore,
  type MedicineRecord,
  type ResearchLookupData,
  type VisitRecord,
} from "@mentioned/core/store";
import { classifyHeardPrescriptions, resolveHeardPrescriptionPhrase } from "./clash";

export const RESEARCH_INTRO = "Here is what the research says. Discuss it with your doctor.";

/** Formats an ISO timestamp as the user's local calendar date (YYYY-MM-DD). */
export function localDateYmd(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return (iso ?? new Date().toISOString()).slice(0, 10);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface AfterMedicineDraft {
  included: boolean;
  name: string;
  doseAsSaid: string;
  timingAsSaid: string;
  quote: string;
}

export interface AfterInstructionDraft {
  included: boolean;
  text: string;
  quote: string;
}

export interface AfterFollowUpDraft {
  included: boolean;
  whenAsSaid: string;
  quote: string;
}

export interface AfterVisitSelection {
  medicines: AfterMedicineDraft[];
  instructions: AfterInstructionDraft[];
  followUp: AfterFollowUpDraft | null;
}

/** The words of one item. History, names of people, and the transcript are not added. */
export function researchClaim(parts: readonly (string | undefined)[]): string {
  return parts
    .map((part) => part?.replace(/\s+/g, " ").trim() ?? "")
    .filter((part) => part.length > 0)
    .join(" ")
    .trim();
}

function stableMedicineId(visitId: string, name: string, quote: string): string {
  let hash = 2166136261;
  const text = `${visitId}\n${name.trim().toLowerCase()}\n${quote}`;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `med-${(hash >>> 0).toString(36)}`;
}

/**
 * Puts each confirmed medicine back on the heard row it came from.
 * Two medicines can share one quote. A quote-only map would give both rows the last name,
 * and the next save would delete the other medicine.
 */
export function confirmedMedicineByHeardRow<T extends { name: string; quote: string }>(
  heard: readonly { name: string; quote: string }[],
  confirmed: readonly T[] | undefined,
): Array<T | undefined> {
  const assigned: Array<T | undefined> = heard.map(() => undefined);
  if (!confirmed) return assigned;
  const used = new Set<number>();
  const quoteCount = (rows: readonly { quote: string }[], quote: string) =>
    rows.reduce((sum, row) => sum + (row.quote === quote ? 1 : 0), 0);

  for (let index = 0; index < heard.length; index += 1) {
    const quote = heard[index]?.quote ?? "";
    if (quoteCount(heard, quote) !== 1 || quoteCount(confirmed, quote) !== 1) continue;
    const savedIndex = confirmed.findIndex((row) => row.quote === quote);
    if (savedIndex < 0) continue;
    assigned[index] = confirmed[savedIndex];
    used.add(savedIndex);
  }

  for (let index = 0; index < heard.length; index += 1) {
    if (assigned[index]) continue;
    const item = heard[index];
    if (!item) continue;
    const savedIndex = confirmed.findIndex(
      (row, rowIndex) => !used.has(rowIndex) && row.quote === item.quote && row.name === item.name,
    );
    if (savedIndex < 0) continue;
    assigned[index] = confirmed[savedIndex];
    used.add(savedIndex);
  }

  const leftoverHeard = new Map<string, number>();
  const leftoverSaved = new Map<string, number>();
  for (let index = 0; index < heard.length; index += 1) {
    if (assigned[index]) continue;
    const quote = heard[index]?.quote ?? "";
    leftoverHeard.set(quote, (leftoverHeard.get(quote) ?? 0) + 1);
  }
  confirmed.forEach((row, index) => {
    if (used.has(index)) return;
    leftoverSaved.set(row.quote, (leftoverSaved.get(row.quote) ?? 0) + 1);
  });
  for (let index = 0; index < heard.length; index += 1) {
    if (assigned[index]) continue;
    const quote = heard[index]?.quote ?? "";
    if ((leftoverHeard.get(quote) ?? 0) !== (leftoverSaved.get(quote) ?? 0)) continue;
    const savedIndex = confirmed.findIndex((row, rowIndex) => !used.has(rowIndex) && row.quote === quote);
    if (savedIndex < 0) continue;
    assigned[index] = confirmed[savedIndex];
    used.add(savedIndex);
  }

  return assigned;
}

function optionalText(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function confirmAfterVisit(
  store: HealthStore,
  visitId: string,
  selection: AfterVisitSelection,
  now = new Date().toISOString(),
): Promise<{ visit: VisitRecord; activeMedicines: MedicineRecord[] }> {
  const visit = await store.getVisit(visitId);
  if (!visit) throw storeError("not_found", "Visit not found.");
  const active = await store.listMedicines({ activeOnly: true });
  const confirmedMeds: ConfirmedAfterVisit["medicines"] = [];
  const keptCreated = new Set<string>();

  for (const item of selection.medicines) {
    if (!item.included) continue;
    const name = item.name.trim();
    const quote = item.quote.trim();
    if (!name || !quote) continue;
    const doseAsSaid = optionalText(item.doseAsSaid);
    const timingAsSaid = optionalText(item.timingAsSaid);
    const prescription = {
      name,
      quote,
      ...(doseAsSaid ? { doseAsSaid } : {}),
      ...(timingAsSaid ? { timingAsSaid } : {}),
    };
    const id = stableMedicineId(visitId, name, quote);
    const phrase = resolveHeardPrescriptionPhrase(prescription) || name;
    const existing = await store.getMedicine(id);
    if (existing) {
      const next = createMedicineRecord({
        id,
        phraseAsSaid: phrase,
        ...(doseAsSaid ? { doseAsSaid } : {}),
        ...(timingAsSaid ? { timingAsSaid } : {}),
        ...(existing.startedAt ? { startedAt: existing.startedAt } : { startedAt: localDateYmd(now) }),
        origin: "visit",
        visitId,
        now,
      });
      next.createdAt = existing.createdAt;
      await store.putMedicine(next);
      keptCreated.add(id);
      confirmedMeds.push({
        name,
        quote,
        ...(doseAsSaid ? { doseAsSaid } : {}),
        ...(timingAsSaid ? { timingAsSaid } : {}),
        medicineId: id,
        created: true,
      });
      continue;
    }

    const status = classifyHeardPrescriptions([prescription], active)[0];
    if (status?.status === "already_listed") {
      const matched = active.find((med) => (med.name || med.phraseAsSaid) === status.matchedActiveName);
      if (matched) {
        confirmedMeds.push({
          name,
          quote,
          ...(doseAsSaid ? { doseAsSaid } : {}),
          ...(timingAsSaid ? { timingAsSaid } : {}),
          medicineId: matched.id,
          created: false,
        });
        continue;
      }
    }

    const created = createMedicineRecord({
      id,
      phraseAsSaid: status?.resolvedPhrase || phrase,
      ...(doseAsSaid ? { doseAsSaid } : {}),
      ...(timingAsSaid ? { timingAsSaid } : {}),
      startedAt: localDateYmd(now),
      origin: "visit",
      visitId,
      now,
    });
    await store.putMedicine(created);
    active.push(created);
    keptCreated.add(id);
    confirmedMeds.push({
      name,
      quote,
      ...(doseAsSaid ? { doseAsSaid } : {}),
      ...(timingAsSaid ? { timingAsSaid } : {}),
      medicineId: id,
      created: true,
    });
  }

  for (const item of visit.afterConfirmed?.medicines ?? []) {
    if (!item.created || keptCreated.has(item.medicineId)) continue;
    await store.deleteMedicine(item.medicineId);
  }

  const instructions = selection.instructions.flatMap((item) => {
    if (!item.included) return [];
    const text = item.text.trim();
    const quote = item.quote.trim();
    return text && quote ? [{ text, quote }] : [];
  });
  const whenAsSaid = selection.followUp?.included ? selection.followUp.whenAsSaid.trim() : "";
  const followQuote = selection.followUp?.quote.trim() ?? "";
  const followUp = whenAsSaid && followQuote ? { whenAsSaid, quote: followQuote } : undefined;
  const afterConfirmed: ConfirmedAfterVisit = {
    medicines: confirmedMeds,
    instructions,
    ...(followUp ? { followUp } : {}),
  };
  const notes = confirmedVisitNotes({ ...visit, afterConfirmed });
  const next: VisitRecord = {
    ...visit,
    afterConfirmed,
    updatedAt: now,
  };
  if (notes) next.afterNotes = truncateSafe(notes, TEXT_MAX_CHARS);
  else delete next.afterNotes;
  await store.putVisit(next);
  return { visit: next, activeMedicines: await store.listMedicines({ activeOnly: true }) };
}

export async function saveResearchResult(
  store: HealthStore,
  visitId: string,
  claim: string,
  result: ResearchLookupData,
  now = new Date().toISOString(),
): Promise<VisitRecord> {
  const visit = await store.getVisit(visitId);
  if (!visit) throw storeError("not_found", "Visit not found.");
  const trimmed = claim.trim();
  const existing = visit.researchResults ?? [];
  if (existing.some((item) => item.claim === trimmed)) return visit;
  const next: VisitRecord = {
    ...visit,
    researchResults: [...existing, { claim: trimmed, result }],
    updatedAt: now,
  };
  await store.putVisit(next);
  return next;
}
