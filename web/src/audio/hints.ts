import { HINT_MAX_CHARS, HINT_MAX_COUNT } from "@mentioned/core/contract";
import { getSttHints } from "@mentioned/core/meds";
import { truncateSafe } from "@mentioned/core/store";

function cleanHint(raw: string): string | null {
  const normalized = raw.replaceAll("\u0000", "").replace(/\s+/g, " ").trim();
  if (normalized.length === 0) return null;
  return truncateSafe(normalized, HINT_MAX_CHARS);
}

/**
 * Builds speech-to-text vocabulary hints within contract caps:
 * user medicine names first, then curated Indian medicine hints, deduplicated.
 */
export function buildSttHints(
  userMedicineNames: readonly string[] = [],
  commonHints: readonly string[] = getSttHints(),
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const pushHint = (raw: string): boolean => {
    if (out.length >= HINT_MAX_COUNT) return false;
    const cleaned = cleanHint(raw);
    if (!cleaned) return true;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return true;
    seen.add(key);
    out.push(cleaned);
    return out.length < HINT_MAX_COUNT;
  };

  for (const name of userMedicineNames) {
    if (!pushHint(name)) return out;
  }
  for (const hint of commonHints) {
    if (!pushHint(hint)) return out;
  }
  return out;
}
