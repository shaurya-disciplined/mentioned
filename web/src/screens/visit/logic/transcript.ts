import {
  apiError,
  SEGMENT_TEXT_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_SEGMENTS,
  VISIT_MAX_MS,
  type ApiError,
} from "@mentioned/core/contract";
import {
  truncateSafe,
  type TranscriptSegment,
  type VisitRecord,
  type VisitUncertainRange,
} from "@mentioned/core/store";
import { spanHasLiveActivity, type FullPassResult, type LiveChunkEntry } from "../../../audio";
import type { MergedTranscriptResult, UncertainRange } from "./types";

function clampMs(value: number, min = 0): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(VISIT_MAX_MS, Math.round(value)));
}

function sanitizeText(text: string): string {
  return truncateSafe(text.replaceAll("\u0000", "").trim(), SEGMENT_TEXT_MAX_CHARS);
}

export function enforceTranscriptBounds(
  segments: readonly TranscriptSegment[],
): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  let charBudget = TRANSCRIPT_MAX_CHARS;

  for (const seg of segments.slice(0, TRANSCRIPT_MAX_SEGMENTS)) {
    if (charBudget <= 0) break;
    const text = sanitizeText(seg.text);
    if (!text) continue;
    const startMs = seg.startMs !== undefined ? clampMs(seg.startMs) : undefined;
    const endMs =
      seg.endMs !== undefined
        ? clampMs(seg.endMs, startMs ?? 0)
        : undefined;

    if (text.length <= charBudget) {
      out.push({
        speaker: seg.speaker,
        text,
        ...(startMs !== undefined ? { startMs } : {}),
        ...(endMs !== undefined ? { endMs } : {}),
      });
      charBudget -= text.length;
    } else {
      const clipped = truncateSafe(text, charBudget);
      if (clipped) {
        out.push({
          speaker: seg.speaker,
          text: clipped,
          ...(startMs !== undefined ? { startMs } : {}),
          ...(endMs !== undefined ? { endMs } : {}),
        });
      }
      break;
    }
  }
  return out;
}

/**
 * Builds the saved visit transcript strictly from full-pass segments.
 * Live chunks are draft-only and are never merged into the saved transcript;
 * overlapping live activity on an empty full-pass span marks that span as
 * untranscribed so missing speech is flagged rather than treated as silent.
 */
export function buildFullPassTranscript(input: {
  fullPassResult: FullPassResult | null;
  liveChunks: readonly LiveChunkEntry[];
  hasRecordedAudio: boolean;
}): MergedTranscriptResult {
  const { fullPassResult, liveChunks, hasRecordedAudio } = input;

  // Case 1: Full pass did not produce a result (e.g. encoding failed or no recording run)
  if (!fullPassResult) {
    return {
      segments: [],
      plainText: "",
      uncertainRanges: hasRecordedAudio
        ? [{ segmentIndex: 0, startMs: 0, endMs: 0, reason: apiError("ai_busy") }]
        : [],
      hasUntranscribedAudio: hasRecordedAudio,
    };
  }

  // Case 2: Full pass ran (complete, partial, empty, or failed segments)
  const bounded = enforceTranscriptBounds(fullPassResult.segments);
  const failedRanges: UncertainRange[] = fullPassResult.missingParts.map((part) => ({
    segmentIndex: part.segmentIndex,
    startMs: part.startMs,
    endMs: part.endMs,
    reason: part.error,
  }));
  const failedIndices = new Set(failedRanges.map((r) => r.segmentIndex));
  const emptyWithLiveRanges: UncertainRange[] = (fullPassResult.emptySpans ?? [])
    .filter((span) => !failedIndices.has(span.segmentIndex) && spanHasLiveActivity(span, liveChunks))
    .map((span) => ({
      segmentIndex: span.segmentIndex,
      startMs: span.startMs,
      endMs: span.endMs,
      emptyFullPass: true,
    }));

  const uncertainRanges = [...failedRanges, ...emptyWithLiveRanges].sort(
    (a, b) => a.startMs - b.startMs || a.segmentIndex - b.segmentIndex,
  );

  return {
    segments: bounded,
    plainText: transcriptToPlainText(bounded),
    uncertainRanges,
    hasUntranscribedAudio: uncertainRanges.length > 0,
  };
}

function restoreUncertainReason(range: VisitUncertainRange): ApiError | undefined {
  if (!range.reasonCode) return undefined;
  switch (range.reasonCode) {
    case "ai_busy":
      return apiError("ai_busy", range.retryAfterSeconds);
    case "voice_not_set":
      return apiError("voice_not_set");
    case "invalid_request":
      return apiError("invalid_request");
    case "too_large":
      return apiError("too_large");
    default:
      return apiError("ai_busy");
  }
}

export function toStoredUncertainRanges(ranges: readonly UncertainRange[]): VisitUncertainRange[] {
  return ranges.map((range) => ({
    segmentIndex: range.segmentIndex,
    startMs: range.startMs,
    endMs: range.endMs,
    // Always false; retained to satisfy stored VisitUncertainRange schema validation.
    usedLiveFallback: false,
    ...(range.emptyFullPass ? { emptyFullPass: true } : {}),
    ...(range.reason ? { reasonCode: range.reason.code, reasonMessage: range.reason.message } : {}),
    ...(range.reason?.code === "ai_busy" && range.reason.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: range.reason.retryAfterSeconds }
      : {}),
  }));
}

export function fromStoredUncertainRanges(
  ranges: readonly VisitUncertainRange[] | undefined,
): UncertainRange[] {
  if (!ranges) return [];
  return ranges.map((range) => {
    const reason = restoreUncertainReason(range);
    return {
      segmentIndex: range.segmentIndex,
      startMs: range.startMs,
      endMs: range.endMs,
      ...(range.emptyFullPass ? { emptyFullPass: true } : {}),
      ...(reason ? { reason } : {}),
    };
  });
}

/** Rebuilds the transcript view from a saved visit, including untranscribed parts. */
export function transcriptFromStoredVisit(visit: VisitRecord): MergedTranscriptResult {
  const segments = visit.transcriptSegments;
  return {
    segments,
    plainText: transcriptToPlainText(segments),
    uncertainRanges: fromStoredUncertainRanges(visit.uncertainRanges),
    hasUntranscribedAudio: visit.hasUntranscribedParts === true,
  };
}

export function transcriptToPlainText(segments: readonly TranscriptSegment[]): string {
  return segments
    .map((s) => s.text.trim())
    .filter((t) => t.length > 0)
    .join(" ");
}

export function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
