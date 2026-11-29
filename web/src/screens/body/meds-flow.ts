import type { TaskResponseOf } from "@mentioned/core/contract";
import {
  resolveMedicine,
  type ResolvedCandidate,
  type ResolvedMedicine,
} from "@mentioned/core/meds";
import {
  createMedicineRecord,
  createStoreId,
  resolutionFromResolvedMedicine,
  type MedicineRecord,
  type StoredMedicineResolution,
} from "@mentioned/core/store";

export type ServerCandidate = TaskResponseOf<"medicineNormalise">["candidates"][number];

export type LocalDecision =
  | { kind: "confirm"; resolved: ResolvedMedicine }
  | { kind: "choose"; resolved: ResolvedMedicine }
  | { kind: "ask-server"; resolved: ResolvedMedicine };

export function decideLocal(phrase: string): LocalDecision {
  const resolved = resolveMedicine(phrase);
  if (resolved.confidence === "exact" || resolved.confidence === "alias") {
    return { kind: "confirm", resolved };
  }
  const choices = resolved.candidates?.length ?? 0;
  if (choices > 0 || resolved.ambiguousFamily === true || resolved.unresolvedVariant === true) {
    return { kind: "choose", resolved };
  }
  return { kind: "ask-server", resolved };
}

export function genericLine(resolved: Pick<ResolvedMedicine, "ingredients">): string {
  return resolved.ingredients
    .map((item) => (item.strength ? `${item.genericName} ${item.strength}` : item.genericName))
    .join(", ");
}

export function candidateLabel(candidate: ServerCandidate): string {
  if (candidate.brand && candidate.generics.length > 0) {
    return `${candidate.brand} (${candidate.generics.join(", ")})`;
  }
  return candidate.brand ?? candidate.generics.join(", ");
}

export function resolutionForCandidate(candidate: ServerCandidate): StoredMedicineResolution {
  const localName = candidate.brand ?? candidate.generics[0] ?? "";
  if (localName) {
    const local = resolveMedicine(localName);
    if (local.confidence === "exact" || local.confidence === "alias") {
      return resolutionFromResolvedMedicine(local);
    }
  }
  const genericName = candidate.generics[0];
  return {
    confidence: "unknown",
    ...(candidate.brand ? { brandName: candidate.brand } : {}),
    ...(genericName ? { genericName } : {}),
    ...(localName ? { matchedName: localName } : {}),
    ingredients: candidate.generics.map((name) => ({
      genericId: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "generic",
      genericName: name,
    })),
  };
}

export function resolutionForLocalCandidate(candidate: ResolvedCandidate): StoredMedicineResolution {
  const local = resolveMedicine(candidate.name);
  if (local.confidence === "exact" || local.confidence === "alias") {
    return resolutionFromResolvedMedicine(local);
  }
  return {
    confidence: "unknown",
    matchedName: candidate.name,
    ...(candidate.kind === "brand" ? { brandName: candidate.name } : { genericName: candidate.name }),
    ingredients: local.ingredients.map((item) => ({
      genericId: item.genericId,
      genericName: item.genericName,
      ...(item.strength ? { strength: item.strength } : {}),
    })),
  };
}

export function typedResolution(): StoredMedicineResolution {
  return { confidence: "unknown", ingredients: [] };
}

export function medicineFromResolution(input: {
  phrase: string;
  resolved: StoredMedicineResolution;
  now: string;
  existing?: MedicineRecord;
  doseAsSaid?: string;
  timingAsSaid?: string;
  startedAt?: string;
  notes?: string;
}): MedicineRecord {
  const record = createMedicineRecord({
    id: input.existing?.id ?? createStoreId("med"),
    phraseAsSaid: input.phrase,
    resolved: input.resolved,
    ...(input.doseAsSaid !== undefined ? { doseAsSaid: input.doseAsSaid } : {}),
    ...(input.timingAsSaid !== undefined ? { timingAsSaid: input.timingAsSaid } : {}),
    ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    origin: input.existing?.origin ?? "user",
    ...(input.existing?.visitId !== undefined ? { visitId: input.existing.visitId } : {}),
    now: input.now,
  });
  if (!input.existing) return record;
  return {
    ...record,
    createdAt: input.existing.createdAt,
    updatedAt: input.now,
    ...(input.existing.stoppedAt !== undefined ? { stoppedAt: input.existing.stoppedAt } : {}),
  };
}
