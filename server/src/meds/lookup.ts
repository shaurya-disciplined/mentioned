import { resolveMedicine, type ResolvedMedicine } from "@mentioned/core/meds";
import { CANDIDATE_MAX, GENERIC_NAME_MAX, TITLE_MAX_CHARS } from "@mentioned/core/contract";

export type DataCandidate = {
  brand?: string;
  generics: string[];
  confidence: number;
  source: "data";
};

export type MedicineLookup = {
  decisive: boolean;
  candidates: DataCandidate[];
};

function clamp(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  if (value < 0 || value > 1) return null;
  return value;
}

function confidenceOf(resolved: ResolvedMedicine, score?: number): number | null {
  if (resolved.confidence === "exact") return 1;
  if (resolved.confidence === "alias") return 0.85;
  return clamp(score ?? 0.5);
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > TITLE_MAX_CHARS || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    out.push(trimmed);
    if (out.length >= GENERIC_NAME_MAX) break;
  }
  return out;
}

function fromResolved(resolved: ResolvedMedicine): DataCandidate[] {
  const directGenerics = unique([
    ...resolved.ingredients.map((item) => item.genericName),
    ...(resolved.generic ? [resolved.generic.name] : []),
  ]);
  const brand = resolved.brand?.name.trim();
  const direct: DataCandidate[] = [];
  if ((brand && brand.length <= TITLE_MAX_CHARS) || directGenerics.length > 0) {
    const confidence = confidenceOf(resolved);
    if (confidence !== null) {
      direct.push({
        ...(brand && brand.length <= TITLE_MAX_CHARS ? { brand } : {}),
        generics: directGenerics,
        confidence,
        source: "data",
      });
    }
  }
  if (direct.length > 0 && (resolved.confidence === "exact" || resolved.confidence === "alias")) return direct;
  const fuzzy: DataCandidate[] = [];
  for (const candidate of resolved.candidates ?? []) {
    const confidence = clamp(candidate.score);
    if (confidence === null || candidate.name.trim().length === 0 || candidate.name.length > TITLE_MAX_CHARS) continue;
    if (candidate.kind === "brand") {
      fuzzy.push({ brand: candidate.name.trim(), generics: [], confidence, source: "data" });
    } else {
      fuzzy.push({ generics: [candidate.name.trim()], confidence, source: "data" });
    }
    if (fuzzy.length >= CANDIDATE_MAX) break;
  }
  return [...direct, ...fuzzy].slice(0, CANDIDATE_MAX);
}

/** Reads `core/meds` and does not modify it. Data hits are marked `source: "data"`. */
export function lookupMedicine(phrase: string): MedicineLookup {
  let resolved: ResolvedMedicine;
  try {
    resolved = resolveMedicine(phrase, { mode: "field", source: "user" });
  } catch {
    return { decisive: false, candidates: [] };
  }
  const candidates = fromResolved(resolved).filter((item) => item.brand !== undefined || item.generics.length > 0);
  const decisive = (resolved.confidence === "exact" || resolved.confidence === "alias") && candidates.length > 0;
  return { decisive, candidates };
}
