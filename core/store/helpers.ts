import {
  HISTORY_ALLERGY_MAX,
  HISTORY_CHECKIN_MAX,
  HISTORY_ENTRY_MAX,
  HISTORY_MEDICINE_MAX,
  HISTORY_VISIT_MAX,
  historyDigestSchema,
  ID_MAX_CHARS,
  idSchema,
  isoSchema,
  SHORT_TEXT_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  TEXT_MAX_CHARS,
  THEME_MAX,
  THEME_MAX_CHARS,
  TITLE_MAX_CHARS,
} from "../contract";
import { resolveMedicine, type ResolvedMedicine } from "../meds";
import { storeError } from "./errors";
import type {
  AllergyRecord,
  BodyEntry,
  HistoryDigest,
  HistoryDigestOptions,
  HistoryDigestScope,
  MedicineRecord,
  MindCheckInRecord,
  MindThemeRecord,
  ReportRecord,
  StoredMedicineResolution,
  UserSettings,
  VisitRecord,
} from "./types";

export function defaultSettings(now = new Date().toISOString()): UserSettings {
  return {
    language: "en",
    clashCheckEnabled: true,
    researchModeEnabled: false,
    voiceEnabled: false,
    updatedAt: now,
  };
}

export function isClashCheckEnabledForVisit(
  visit: Pick<VisitRecord, "clashCheckOverride"> | undefined,
  settings: Pick<UserSettings, "clashCheckEnabled">,
): boolean {
  return visit?.clashCheckOverride ?? settings.clashCheckEnabled;
}

export function resolutionFromResolvedMedicine(
  resolved: ResolvedMedicine,
): StoredMedicineResolution {
  return {
    confidence: resolved.confidence,
    ...(resolved.brand ? { brandId: resolved.brand.id, brandName: resolved.brand.name } : {}),
    ...(resolved.generic ? { genericId: resolved.generic.id, genericName: resolved.generic.name } : {}),
    ...(resolved.matchedName ? { matchedName: resolved.matchedName } : {}),
    ingredients: resolved.ingredients.map((ing) => ({
      genericId: ing.genericId,
      genericName: ing.genericName,
      ...(ing.strength ? { strength: ing.strength } : {}),
    })),
    ...(resolved.familyName ? { familyName: resolved.familyName } : {}),
    ...(resolved.ambiguousFamily ? { ambiguousFamily: true } : {}),
    ...(resolved.unresolvedVariant ? { unresolvedVariant: true } : {}),
    ...(resolved.strengthMismatch ? { strengthMismatch: true } : {}),
  };
}

export function resolveMedicineToStored(phrase: string): StoredMedicineResolution {
  return resolutionFromResolvedMedicine(resolveMedicine(phrase));
}

export function createMedicineRecord(input: {
  id: string;
  phraseAsSaid: string;
  doseAsSaid?: string;
  timingAsSaid?: string;
  startedAt?: string;
  stoppedAt?: string;
  notes?: string;
  origin?: "user" | "visit";
  visitId?: string;
  now?: string;
  resolved?: StoredMedicineResolution;
}): MedicineRecord {
  const now = input.now ?? new Date().toISOString();
  const resolved = input.resolved ?? resolveMedicineToStored(input.phraseAsSaid);
  const displayName = resolved.brandName ?? resolved.genericName ?? resolved.matchedName ?? input.phraseAsSaid.trim();
  return {
    id: input.id,
    phraseAsSaid: input.phraseAsSaid.trim(),
    name: displayName,
    resolved,
    ...(input.doseAsSaid !== undefined ? { doseAsSaid: input.doseAsSaid } : {}),
    ...(input.timingAsSaid !== undefined ? { timingAsSaid: input.timingAsSaid } : {}),
    ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
    ...(input.stoppedAt !== undefined ? { stoppedAt: input.stoppedAt } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    origin: input.origin ?? "user",
    ...(input.visitId !== undefined ? { visitId: input.visitId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

let fallbackCounter = 0;

export function createStoreId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20) || "rec";
  const globalCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (globalCrypto && typeof globalCrypto.randomUUID === "function") {
    return `${cleanPrefix}-${globalCrypto.randomUUID()}`.slice(0, ID_MAX_CHARS);
  }
  fallbackCounter += 1;
  const rand = Math.floor(Math.random() * 0xfffff)
    .toString(36)
    .padStart(4, "0");
  return `${cleanPrefix}-${Date.now().toString(36)}-${fallbackCounter.toString(36)}-${rand}`.slice(
    0,
    ID_MAX_CHARS,
  );
}

function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 31 && code !== 127) {
      out += value.charAt(i);
    }
  }
  return out;
}

/**
 * Truncates text safely to at most `maxChars` code units without splitting
 * UTF-16 surrogate pairs or leaving NUL characters.
 */
export function truncateSafe(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  const cleaned = text.replaceAll("\u0000", "");
  if (cleaned.length <= maxChars) return cleaned;
  if (maxChars === 1) {
    const code = cleaned.charCodeAt(0);
    if (code >= 0xd800 && code <= 0xdbff) return "";
    return cleaned.slice(0, 1);
  }
  let cutEnd = maxChars - 1;
  const lastCode = cleaned.charCodeAt(cutEnd - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    cutEnd -= 1;
  }
  return `${cleaned.slice(0, cutEnd)}…`;
}

function optionalBounded(value: string | undefined, maxChars: number): string | undefined {
  if (value === undefined) return undefined;
  const cleaned = value.replaceAll("\u0000", "").trim();
  if (cleaned.length === 0) return undefined;
  return truncateSafe(cleaned, maxChars);
}

function requiredBounded(value: string, fallback: string, maxChars: number): string {
  const cleaned = value.replaceAll("\u0000", "").trim();
  const chosen = cleaned.length > 0 ? cleaned : fallback;
  return truncateSafe(chosen, maxChars);
}

function isoSortValue(iso: string | undefined): number {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function compareNewestFirst(aAt: string | undefined, bAt: string | undefined, aId: string, bId: string): number {
  const diff = isoSortValue(bAt) - isoSortValue(aAt);
  if (diff !== 0) return diff;
  return aId.localeCompare(bId);
}

function safeIso(value: string | undefined, fallback: string): string {
  if (value !== undefined && isoSchema.safeParse(value).success) return value;
  return fallback;
}

function optionalIso(value: string | undefined): string | undefined {
  if (value !== undefined && isoSchema.safeParse(value).success) return value;
  return undefined;
}

function sanitizeId(rawId: string, fallbackPrefix: string, usedIds: Set<string>): string {
  let base = stripControlChars(rawId.trim());
  if (base.length === 0 || !idSchema.safeParse(base).success) {
    base = createStoreId(fallbackPrefix);
  }
  base = base.slice(0, ID_MAX_CHARS);
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  let suffix = 2;
  while (suffix < 10_000) {
    const tag = `-${suffix}`;
    const candidate = `${base.slice(0, ID_MAX_CHARS - tag.length)}${tag}`;
    if (!usedIds.has(candidate) && idSchema.safeParse(candidate).success) {
      usedIds.add(candidate);
      return candidate;
    }
    suffix += 1;
  }
  const unique = createStoreId(fallbackPrefix);
  usedIds.add(unique);
  return unique;
}

export interface DigestSourceData {
  entries: readonly BodyEntry[];
  reports: readonly ReportRecord[];
  medicines: readonly MedicineRecord[];
  allergies: readonly AllergyRecord[];
  visits: readonly VisitRecord[];
  mindCheckIns: readonly MindCheckInRecord[];
}

/**
 * Words the person confirmed after a visit. A vague "after two weeks" stays as words.
 * Unconfirmed extraction is not memory, so it does not enter the next brief.
 */
export function confirmedVisitNotes(visit: VisitRecord): string | undefined {
  const confirmed = visit.afterConfirmed;
  if (!confirmed) return visit.afterNotes;
  const lines: string[] = [];
  for (const item of confirmed.instructions) {
    const text = item.text.trim();
    if (text) lines.push(text);
  }
  const when = confirmed.followUp?.whenAsSaid.trim() ?? "";
  if (when) lines.push(`Follow-up: ${when}`);
  if (lines.length === 0) return undefined;
  return lines.join(" | ");
}

/**
 * Builds an API-contract-valid `HistoryDigest` from stored health records for an explicit scope:
 * - `"body"`: body entries, reports, current medicines, allergies, completed visits (NO Mind check-ins)
 * - `"mind"`: Mind check-ins and current medicines (NO body entries, reports, allergies, or doctor visits)
 * - selects newest-first under every contract cap
 * - excludes stopped medicines and non-completed visits
 * - truncates over-long text safely without splitting surrogate pairs
 * - guarantees unique IDs across all 5 digest collections
 */
export function buildHistoryDigest(
  source: DigestSourceData,
  scope: HistoryDigestScope,
  options?: HistoryDigestOptions,
  fallbackIso = "2026-01-01",
): HistoryDigest {
  if (scope !== "body" && scope !== "mind") {
    throw storeError("validation_failed", "Invalid history digest scope.");
  }

  const usedIds = new Set<string>();
  const includeBody = scope === "body";
  const includeMind = scope === "mind";

  type CombinedEntry =
    | { sortAt: string; id: string; kind: "symptom" | "other"; item: BodyEntry }
    | { sortAt: string; id: string; kind: "report"; item: ReportRecord };

  const combinedEntries: CombinedEntry[] = includeBody
    ? [
        ...source.entries.map((item) => ({ sortAt: item.at, id: item.id, kind: item.kind, item })),
        ...source.reports.map((item) => ({
          sortAt: item.at,
          id: item.id,
          kind: "report" as const,
          item,
        })),
      ].sort((a, b) => compareNewestFirst(a.sortAt, b.sortAt, a.id, b.id))
    : [];

  const entries = combinedEntries.slice(0, HISTORY_ENTRY_MAX).map((row) => {
    if (row.kind === "report") {
      const r = row.item;
      const notes = optionalBounded(
        [r.sourceAsSaid, r.notes].filter((x) => x && x.trim().length > 0).join(" — "),
        TEXT_MAX_CHARS,
      );
      return {
        id: sanitizeId(r.id, "rep", usedIds),
        at: safeIso(r.at, fallbackIso),
        kind: "report" as const,
        title: requiredBounded(r.title, "Report", TITLE_MAX_CHARS),
        ...(notes !== undefined ? { notes } : {}),
      };
    }
    const e = row.item;
    const onsetAsSaid = optionalBounded(e.onsetAsSaid, SHORT_TEXT_MAX_CHARS);
    const severityAsSaid = optionalBounded(e.severityAsSaid, SHORT_TEXT_MAX_CHARS);
    const betterWorseAsSaid = optionalBounded(e.betterWorseAsSaid, TEXT_MAX_CHARS);
    const notes = optionalBounded(e.notes, TEXT_MAX_CHARS);
    return {
      id: sanitizeId(e.id, "ent", usedIds),
      at: safeIso(e.at, fallbackIso),
      kind: e.kind,
      title: requiredBounded(e.title, "Entry", TITLE_MAX_CHARS),
      ...(onsetAsSaid !== undefined ? { onsetAsSaid } : {}),
      ...(severityAsSaid !== undefined ? { severityAsSaid } : {}),
      ...(betterWorseAsSaid !== undefined ? { betterWorseAsSaid } : {}),
      ...(notes !== undefined ? { notes } : {}),
    };
  });

  const activeMedicines = source.medicines
    .filter((m) => m.stoppedAt === undefined)
    .slice()
    .sort((a, b) =>
      compareNewestFirst(a.startedAt ?? a.createdAt, b.startedAt ?? b.createdAt, a.id, b.id),
    )
    .slice(0, HISTORY_MEDICINE_MAX);

  const medicines = activeMedicines.map((m) => {
    const doseAsSaid = optionalBounded(m.doseAsSaid, SHORT_TEXT_MAX_CHARS);
    const timingAsSaid = optionalBounded(m.timingAsSaid, SHORT_TEXT_MAX_CHARS);
    const startedAt = optionalIso(m.startedAt);
    return {
      id: sanitizeId(m.id, "med", usedIds),
      name: requiredBounded(m.name || m.phraseAsSaid, "Medicine", TITLE_MAX_CHARS),
      ...(doseAsSaid !== undefined ? { doseAsSaid } : {}),
      ...(timingAsSaid !== undefined ? { timingAsSaid } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
    };
  });

  const allergies = includeBody
    ? source.allergies
        .slice()
        .sort((a, b) => compareNewestFirst(a.at, b.at, a.id, b.id))
        .slice(0, HISTORY_ALLERGY_MAX)
        .map((a) => {
          const reactionAsSaid = optionalBounded(a.reactionAsSaid, TEXT_MAX_CHARS);
          return {
            id: sanitizeId(a.id, "alg", usedIds),
            substance: requiredBounded(a.substance, "Allergy", TITLE_MAX_CHARS),
            ...(reactionAsSaid !== undefined ? { reactionAsSaid } : {}),
          };
        })
    : [];

  const cutoffMs = options?.beforeVisitAt ? Date.parse(options.beforeVisitAt) : Number.NaN;
  const pastVisits = includeBody
    ? source.visits
        .filter((v) => {
          if (v.status !== "completed") return false;
          if (options?.excludeVisitId && v.id === options.excludeVisitId) return false;
          if (Number.isFinite(cutoffMs)) {
            const visitMs = Date.parse(v.at);
            if (Number.isFinite(visitMs) && visitMs > cutoffMs) return false;
          }
          return true;
        })
        .slice()
        .sort((a, b) => compareNewestFirst(a.at, b.at, a.id, b.id))
        .slice(0, HISTORY_VISIT_MAX)
        .map((v) => {
          const notes = optionalBounded(confirmedVisitNotes(v), TEXT_MAX_CHARS);
          return {
            id: sanitizeId(v.id, "vis", usedIds),
            at: safeIso(v.at, fallbackIso),
            title: requiredBounded(v.title, "Past visit", TITLE_MAX_CHARS),
            ...(notes !== undefined ? { notes } : {}),
          };
        })
    : [];

  const checkIns = includeMind
    ? source.mindCheckIns
        .slice()
        .sort((a, b) => compareNewestFirst(a.at, b.at, a.id, b.id))
        .slice(0, HISTORY_CHECKIN_MAX)
        .map((c) => {
          const mood = optionalBounded(c.mood, SHORT_TEXT_MAX_CHARS);
          const sleep = optionalBounded(c.sleep, SHORT_TEXT_MAX_CHARS);
          const energy = optionalBounded(c.energy, SHORT_TEXT_MAX_CHARS);
          const stress = optionalBounded(c.stress, SHORT_TEXT_MAX_CHARS);
          const themes = c.themes
            .map((t) => optionalBounded(t, THEME_MAX_CHARS))
            .filter((t): t is string => t !== undefined)
            .slice(0, THEME_MAX);
          return {
            id: sanitizeId(c.id, "chk", usedIds),
            at: safeIso(c.at, fallbackIso),
            summary: requiredBounded(c.summary, "Check-in", SUMMARY_MAX_CHARS),
            ...(mood !== undefined ? { mood } : {}),
            ...(sleep !== undefined ? { sleep } : {}),
            ...(energy !== undefined ? { energy } : {}),
            ...(stress !== undefined ? { stress } : {}),
            ...(themes.length > 0 ? { themes } : {}),
          };
        })
    : [];

  const digest: HistoryDigest = {
    entries,
    medicines,
    allergies,
    pastVisits,
    checkIns,
  };

  return historyDigestSchema.parse(digest);
}

export function normalizeThemeKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Recomputes `MindThemeRecord[]` from the current set of check-ins so theme counts
 * and date bounds always match reality after additions, edits, or deletions.
 * Preserves `id`, `notes`, and `createdAt` for surviving themes.
 */
export function recomputeMindThemes(
  checkIns: readonly MindCheckInRecord[],
  existingThemes: readonly MindThemeRecord[],
): MindThemeRecord[] {
  const existingByKey = new Map<string, MindThemeRecord>();
  for (const theme of existingThemes) {
    const key = normalizeThemeKey(theme.name);
    if (key && !existingByKey.has(key)) {
      existingByKey.set(key, theme);
    }
  }

  const rebuilt = new Map<string, MindThemeRecord>();
  for (const checkIn of checkIns) {
    const seenInCheckIn = new Set<string>();
    for (const rawTheme of checkIn.themes) {
      const key = normalizeThemeKey(rawTheme);
      if (!key || seenInCheckIn.has(key)) continue;
      seenInCheckIn.add(key);

      const current = rebuilt.get(key);
      if (!current) {
        const prior = existingByKey.get(key);
        rebuilt.set(key, {
          id: prior?.id ?? createStoreId("thm"),
          name: prior?.name ?? rawTheme.trim(),
          firstSeenAt: checkIn.at,
          lastSeenAt: checkIn.at,
          count: 1,
          ...(prior?.notes !== undefined ? { notes: prior.notes } : {}),
          createdAt: prior?.createdAt ?? checkIn.createdAt,
          updatedAt: checkIn.updatedAt,
        });
      } else {
        current.count += 1;
        if (Date.parse(checkIn.at) < Date.parse(current.firstSeenAt)) {
          current.firstSeenAt = checkIn.at;
        }
        if (Date.parse(checkIn.at) > Date.parse(current.lastSeenAt)) {
          current.lastSeenAt = checkIn.at;
        }
        if (Date.parse(checkIn.updatedAt) > Date.parse(current.updatedAt)) {
          current.updatedAt = checkIn.updatedAt;
        }
      }
    }
  }

  return Array.from(rebuilt.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
}
