import { z } from "zod";
import { boundedArray, boundedString, idSchema, isoSchema } from "./common";
import { INVALID_ISSUE } from "./errors";
import {
  HISTORY_ALLERGY_MAX,
  HISTORY_CHECKIN_MAX,
  HISTORY_ENTRY_MAX,
  HISTORY_MEDICINE_MAX,
  HISTORY_VISIT_MAX,
  SHORT_TEXT_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  TEXT_MAX_CHARS,
  THEME_MAX,
  THEME_MAX_CHARS,
  TITLE_MAX_CHARS,
} from "./limits";

export const entryKindSchema = z.enum(["symptom", "medicine", "allergy", "report", "other"]);

export const historyEntrySchema = z.object({
  id: idSchema,
  at: isoSchema,
  kind: entryKindSchema,
  title: boundedString(TITLE_MAX_CHARS),
  onsetAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  severityAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  betterWorseAsSaid: boundedString(TEXT_MAX_CHARS).optional(),
  notes: boundedString(TEXT_MAX_CHARS).optional(),
});

export const historyMedicineSchema = z.object({
  id: idSchema,
  name: boundedString(TITLE_MAX_CHARS),
  doseAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  timingAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  startedAt: isoSchema.optional(),
});

export const historyAllergySchema = z.object({
  id: idSchema,
  substance: boundedString(TITLE_MAX_CHARS),
  reactionAsSaid: boundedString(TEXT_MAX_CHARS).optional(),
});

export const pastVisitSchema = z.object({
  id: idSchema,
  at: isoSchema,
  title: boundedString(TITLE_MAX_CHARS),
  notes: boundedString(TEXT_MAX_CHARS).optional(),
});

export const themeSchema = boundedString(THEME_MAX_CHARS);

export const checkInSchema = z.object({
  id: idSchema,
  at: isoSchema,
  summary: boundedString(SUMMARY_MAX_CHARS),
  mood: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  sleep: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  energy: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  stress: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  themes: boundedArray(themeSchema, THEME_MAX).optional(),
});

export const historyDigestSchema = z
  .object({
    entries: boundedArray(historyEntrySchema, HISTORY_ENTRY_MAX),
    medicines: boundedArray(historyMedicineSchema, HISTORY_MEDICINE_MAX),
    allergies: boundedArray(historyAllergySchema, HISTORY_ALLERGY_MAX),
    pastVisits: boundedArray(pastVisitSchema, HISTORY_VISIT_MAX),
    checkIns: boundedArray(checkInSchema, HISTORY_CHECKIN_MAX),
  })
  .superRefine((history, ctx) => {
    const ids = [
      ...history.entries.map((item) => item.id),
      ...history.medicines.map((item) => item.id),
      ...history.allergies.map((item) => item.id),
      ...history.pastVisits.map((item) => item.id),
      ...history.checkIns.map((item) => item.id),
    ];
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) {
        ctx.addIssue(INVALID_ISSUE);
        return;
      }
      seen.add(id);
    }
  });
