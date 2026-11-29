import { z } from "zod";
import { boundedString, idSchema, rejectDuplicateIds } from "./common";
import { TOO_LARGE_ISSUE } from "./errors";
import { CLASH_MAX, SHORT_TEXT_MAX_CHARS, TITLE_MAX_CHARS, URL_MAX_CHARS } from "./limits";

/**
 * Wire shape for a medicine pair. Field names and the three statuses match the
 * meds clash records (clash_found, checked_none_listed, not_covered) without
 * importing them. The caller adds `id`. Advice text is not on the wire.
 * `not_covered` is a missing data set, not a "safe" result.
 */
const pairFields = {
  id: idSchema,
  medicineA: boundedString(TITLE_MAX_CHARS),
  medicineB: boundedString(TITLE_MAX_CHARS),
  genericA: boundedString(TITLE_MAX_CHARS),
  genericB: boundedString(TITLE_MAX_CHARS),
  genericNameA: boundedString(TITLE_MAX_CHARS),
  genericNameB: boundedString(TITLE_MAX_CHARS),
  originA: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  originB: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  ddinterIdA: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  ddinterIdB: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
};

export const severitySchema = z.enum(["Major", "Moderate", "Minor", "Unknown"]);

export const clashReasonSchema = z.enum(["atc_not_downloaded", "drug_not_in_ddinter"]);

export const clashSchema = z.discriminatedUnion("status", [
  z.object({
    ...pairFields,
    status: z.literal("clash_found"),
    severity: severitySchema,
    source: boundedString(SHORT_TEXT_MAX_CHARS),
    sourceUrl: boundedString(URL_MAX_CHARS),
  }),
  z.object({
    ...pairFields,
    status: z.literal("checked_none_listed"),
  }),
  z.object({
    ...pairFields,
    status: z.literal("not_covered"),
    reason: clashReasonSchema,
  }),
]);

export const clashListSchema = z.array(clashSchema).superRefine((clashes, ctx) => {
  if (clashes.length > CLASH_MAX) {
    ctx.addIssue(TOO_LARGE_ISSUE);
    return;
  }
  rejectDuplicateIds(
    clashes.map((clash) => clash.id),
    ctx,
  );
});
