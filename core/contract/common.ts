import { z } from "zod";
import { base64DecodedByteLength, base64Prefix, mp3Magic, wavMagic } from "./base64";
import { INVALID_ISSUE, TOO_LARGE_ISSUE } from "./errors";
import {
  HINT_MAX_CHARS,
  HINT_MAX_COUNT,
  ID_MAX_CHARS,
  ISO_YEAR_MAX,
  ISO_YEAR_MIN,
  QUOTE_MAX_CHARS,
  SEGMENT_TEXT_MAX_CHARS,
  TEXT_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_SEGMENTS,
} from "./limits";

type RefineCtx = { addIssue: (issue: string) => void };

export function boundedString(max: number, min = 1) {
  return z.string().superRefine((value, ctx) => {
    if (value.includes("\u0000")) {
      ctx.addIssue(INVALID_ISSUE);
      return;
    }
    if (value.length > max) {
      ctx.addIssue(TOO_LARGE_ISSUE);
      return;
    }
    if (value.length < min) ctx.addIssue(INVALID_ISSUE);
  });
}

function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

export const idSchema = z.string().superRefine((value, ctx) => {
  if (value.length > ID_MAX_CHARS) {
    ctx.addIssue(TOO_LARGE_ISSUE);
    return;
  }
  if (value.length < 1 || value !== value.trim() || hasControlChar(value)) {
    ctx.addIssue(INVALID_ISSUE);
  }
});

export function boundedArray<T extends z.ZodType>(item: T, max: number) {
  return z.array(item).superRefine((values, ctx) => {
    if (values.length > max) ctx.addIssue(TOO_LARGE_ISSUE);
  });
}

export function idList(max: number) {
  return z.array(idSchema).superRefine((ids, ctx) => {
    if (ids.length > max) {
      ctx.addIssue(TOO_LARGE_ISSUE);
      return;
    }
    rejectDuplicateIds(ids, ctx);
  });
}

export function rejectDuplicateIds(ids: readonly string[], ctx: RefineCtx): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      ctx.addIssue(INVALID_ISSUE);
      return;
    }
    seen.add(id);
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

function calendarOk(yearText: string, monthText: string, dayText: string): boolean {
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (year < ISO_YEAR_MIN || year > ISO_YEAR_MAX || month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isIso(value: string): boolean {
  const dateOnly = ISO_DATE.exec(value);
  if (dateOnly?.[1] !== undefined && dateOnly[2] !== undefined && dateOnly[3] !== undefined) {
    return calendarOk(dateOnly[1], dateOnly[2], dateOnly[3]);
  }
  const dateTime = ISO_DATE_TIME.exec(value);
  if (dateTime?.[1] === undefined || dateTime[2] === undefined || dateTime[3] === undefined) return false;
  return calendarOk(dateTime[1], dateTime[2], dateTime[3]) && Number.isFinite(Date.parse(value));
}

export const isoSchema = z.string().superRefine((value, ctx) => {
  if (!isIso(value)) ctx.addIssue(INVALID_ISSUE);
});

export const languageSchema = z.enum(["en", "hi", "hinglish"]);
export const speakerSchema = z.enum(["doctor", "patient", "other"]);

export const safetySignalSchema = z.strictObject({
  crisis: z.boolean(),
});

export const hintsSchema = boundedArray(boundedString(HINT_MAX_CHARS), HINT_MAX_COUNT);

export const conversationTurnSchema = z.strictObject({
  role: z.enum(["user", "assistant"]),
  text: boundedString(TEXT_MAX_CHARS),
});

export function audioBase64Schema(maxBytes: number) {
  const maxChars = Math.ceil(maxBytes / 3) * 4;
  return z.string().superRefine((value, ctx) => {
    if (value.length > maxChars) {
      ctx.addIssue(TOO_LARGE_ISSUE);
      return;
    }
    const bytes = base64DecodedByteLength(value);
    if (bytes === null || bytes < 12) {
      ctx.addIssue(INVALID_ISSUE);
      return;
    }
    if (bytes > maxBytes) ctx.addIssue(TOO_LARGE_ISSUE);
  });
}

export function audioMatchesFormat(format: "wav" | "mp3", audioBase64: string): boolean {
  const prefix = base64Prefix(audioBase64, 16);
  if (!prefix) return false;
  return format === "wav" ? wavMagic(prefix) : mp3Magic(prefix);
}

export function boundedInt(max: number, min = 0) {
  return z.number().superRefine((value, ctx) => {
    if (!Number.isInteger(value) || value < min || value > max) ctx.addIssue(INVALID_ISSUE);
  });
}

export function transcriptSchema(maxEndMs: number) {
  const segmentSchema = z
    .strictObject({
      speaker: speakerSchema,
      text: boundedString(SEGMENT_TEXT_MAX_CHARS),
      startMs: boundedInt(maxEndMs).optional(),
      endMs: boundedInt(maxEndMs).optional(),
    })
    .superRefine((segment, ctx) => {
      if (
        segment.startMs !== undefined &&
        segment.endMs !== undefined &&
        segment.endMs < segment.startMs
      ) {
        ctx.addIssue(INVALID_ISSUE);
      }
    });

  return z.strictObject({
    segments: z.array(segmentSchema).superRefine((segments, ctx) => {
      if (segments.length > TRANSCRIPT_MAX_SEGMENTS) {
        ctx.addIssue(TOO_LARGE_ISSUE);
        return;
      }
      let chars = 0;
      for (const segment of segments) {
        chars += segment.text.length;
        if (chars > TRANSCRIPT_MAX_CHARS) {
          ctx.addIssue(TOO_LARGE_ISSUE);
          return;
        }
      }
    }),
  });
}

export const quoteSchema = boundedString(QUOTE_MAX_CHARS);
