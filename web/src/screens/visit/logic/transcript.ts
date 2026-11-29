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
import type { FullPassResult, LiveChunkEntry } from "../../../audio";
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
 * Merges full-pass speaker-labelled segments with live-chunk fallback text for any
 * failed full-pass segments (or when the full pass did not run / completely failed).
 * Tracks which parts are uncertain and whether any part was not transcribed at all.
 */
export function mergeFullPassWithLiveFallback(input: {
  fullPassResult: FullPassResult | null;
  liveChunks: readonly LiveChunkEntry[];
  hasRecordedAudio: boolean;
  liveFailedCount?: number;
}): MergedTranscriptResult {
  const { fullPassResult, liveChunks, hasRecordedAudio } = input;
  const doneLiveChunks = liveChunks
    .filter((c) => c.status === "done" && c.text.trim().length > 0)
    .slice()
    .sort((a, b) => a.index - b.index);

  const liveFailedCount =
    input.liveFailedCount ?? liveChunks.filter((c) => c.status === "failed").length;

  // Case 1: No full pass result at all (e.g. AI was down, mic died early, or recovery without full pass)
  if (!fullPassResult) {
    const fallbackSegments = enforceTranscriptBounds(
      doneLiveChunks.map((chunk) => ({
        speaker: "other" as const,
        text: chunk.text,
        startMs: clampMs(chunk.startMs),
        endMs: Math.max(clampMs(chunk.startMs), clampMs(chunk.endMs)),
      })),
    );
    const hasUntranscribedAudio =
      hasRecordedAudio && (fallbackSegments.length === 0 || liveFailedCount > 0);
    return {
      segments: fallbackSegments,
      plainText: transcriptToPlainText(fallbackSegments),
      uncertainRanges: [],
      hasUntranscribedAudio,
      usedAnyLiveFallback: fallbackSegments.length > 0,
    };
  }

  // Case 2: Full pass ran (complete, partial, empty, or failed segments)
  const fullSegments = fullPassResult.segments.slice();
  const missingParts = fullPassResult.missingParts.slice();
  const maxLiveEndMs = doneLiveChunks.reduce((max, c) => Math.max(max, c.endMs), 0);
  const emptySpans =
    fullPassResult.emptySpans !== undefined
      ? fullPassResult.emptySpans.slice()
      : fullSegments.length === 0 &&
          missingParts.length === 0 &&
          (fullPassResult.durationMs > 0 || maxLiveEndMs > 0)
        ? [{ segmentIndex: 0, startMs: 0, endMs: Math.max(fullPassResult.durationMs, maxLiveEndMs) }]
        : [];

  if (missingParts.length === 0 && emptySpans.length === 0) {
    const bounded = enforceTranscriptBounds(fullSegments);
    const hasUntranscribedAudio =
      hasRecordedAudio && fullPassResult.durationMs > 0 && bounded.length === 0 && liveFailedCount > 0;
    return {
      segments: bounded,
      plainText: transcriptToPlainText(bounded),
      uncertainRanges: [],
      hasUntranscribedAudio,
      usedAnyLiveFallback: false,
    };
  }

  const uncertainRanges: UncertainRange[] = [];
  const usedChunkIndices = new Set<number>();
  const combined: Array<{ seg: TranscriptSegment; sortMs: number; order: number }> = [];

  fullSegments.forEach((seg, idx) => {
    combined.push({
      seg,
      sortMs: seg.startMs ?? idx * 1000,
      order: idx,
    });
  });

  let usedAnyLiveFallback = false;
  let hasUncoveredGap = false;

  const appendLiveFallbackForSpan = (
    span: { segmentIndex: number; startMs: number; endMs: number },
    options: { error?: ApiError; emptyFullPass?: boolean; markUncoveredIfNoLive: boolean },
  ) => {
    const overlapping = doneLiveChunks.filter(
      (chunk) =>
        !usedChunkIndices.has(chunk.index) &&
        chunk.endMs > span.startMs &&
        (span.endMs === 0 || chunk.startMs < span.endMs),
    );

    if (overlapping.length > 0) {
      usedAnyLiveFallback = true;
      for (const chunk of overlapping) {
        usedChunkIndices.add(chunk.index);
        const startMs = clampMs(chunk.startMs);
        const endMs = Math.max(startMs, clampMs(chunk.endMs));
        combined.push({
          seg: {
            speaker: "other",
            text: chunk.text,
            startMs,
            endMs,
          },
          sortMs: startMs,
          order: 10_000 + chunk.index,
        });
      }
      uncertainRanges.push({
        segmentIndex: span.segmentIndex,
        startMs: span.startMs,
        endMs: span.endMs,
        usedLiveFallback: true,
        ...(options.error ? { reason: options.error } : {}),
        ...(options.emptyFullPass ? { emptyFullPass: true } : {}),
      });
    } else if (options.markUncoveredIfNoLive) {
      hasUncoveredGap = true;
      uncertainRanges.push({
        segmentIndex: span.segmentIndex,
        startMs: span.startMs,
        endMs: span.endMs,
        usedLiveFallback: false,
        ...(options.error ? { reason: options.error } : {}),
        ...(options.emptyFullPass ? { emptyFullPass: true } : {}),
      });
    }
  };

  for (const part of missingParts) {
    appendLiveFallbackForSpan(part, { error: part.error, markUncoveredIfNoLive: true });
  }

  for (const span of emptySpans) {
    appendLiveFallbackForSpan(span, {
      emptyFullPass: true,
      markUncoveredIfNoLive: liveFailedCount > 0,
    });
  }

  uncertainRanges.sort((a, b) => a.startMs - b.startMs || a.segmentIndex - b.segmentIndex);
  combined.sort((a, b) => a.sortMs - b.sortMs || a.order - b.order);
  const bounded = enforceTranscriptBounds(combined.map((item) => item.seg));

  return {
    segments: bounded,
    plainText: transcriptToPlainText(bounded),
    uncertainRanges,
    hasUntranscribedAudio:
      hasUncoveredGap ||
      (liveFailedCount > 0 && (missingParts.length > 0 || emptySpans.length > 0)),
    usedAnyLiveFallback,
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
    usedLiveFallback: range.usedLiveFallback,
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
      usedLiveFallback: range.usedLiveFallback,
      ...(range.emptyFullPass ? { emptyFullPass: true } : {}),
      ...(reason ? { reason } : {}),
    };
  });
}

/** Rebuilds the transcript view from a saved visit, including uncertain parts. */
export function transcriptFromStoredVisit(visit: VisitRecord): MergedTranscriptResult {
  const segments = visit.transcriptSegments;
  return {
    segments,
    plainText: transcriptToPlainText(segments),
    uncertainRanges: fromStoredUncertainRanges(visit.uncertainRanges),
    hasUntranscribedAudio: visit.hasUntranscribedParts === true,
    usedAnyLiveFallback: visit.usedLiveFallback === true,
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
