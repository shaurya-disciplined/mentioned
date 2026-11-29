import {
  SEGMENT_TEXT_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_SEGMENTS,
  VISIT_MAX_MS,
  type ApiError,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import { truncateSafe, type TranscriptSegment } from "@mentioned/core/store";
import type { FullPassSegmentSpan } from "./chunker";
import type { EmptyAudioSpan, LiveChunkEntry, MissingAudioPart } from "./types";

export function assembleLiveTranscript(chunks: readonly LiveChunkEntry[]): string {
  return chunks
    .slice()
    .sort((a, b) => a.index - b.index)
    .filter((chunk) => chunk.status === "done" && chunk.text.trim().length > 0)
    .map((chunk) => chunk.text.trim())
    .join(" ");
}

function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

function sanitizeSegmentText(text: string): string {
  return text.replaceAll("\u0000", "").trim();
}

/**
 * Returns true if any overlapping live chunk either recognized speech or failed cleanly
 * (so an empty full-pass span cannot safely be assumed silent).
 */
export function spanHasLiveActivity(
  span: { startMs: number; endMs: number },
  liveChunks: readonly Pick<LiveChunkEntry, "startMs" | "endMs" | "status" | "text">[],
): boolean {
  return liveChunks.some((chunk) => {
    const overlaps = chunk.endMs > span.startMs && (span.endMs === 0 || chunk.startMs < span.endMs);
    if (!overlaps) return false;
    return (chunk.status === "done" && chunk.text.trim().length > 0) || chunk.status === "failed";
  });
}

export interface FullPassSegmentOutcome {
  span: FullPassSegmentSpan;
  segments?: readonly TranscriptSegment[];
  error?: ApiError;
  confirmedEmpty?: boolean;
}

/**
 * Combines full-pass segment responses in order, offsetting timestamps by segment start,
 * enforcing every transcript contract bound, and listing any failed segments as missing parts.
 */
export function assembleFullTranscript(outcomes: readonly FullPassSegmentOutcome[]): {
  transcript: TaskResponseOf<"fullStt">;
  segments: TranscriptSegment[];
  missingParts: MissingAudioPart[];
  emptySpans: EmptyAudioSpan[];
  partial: boolean;
} {
  const sorted = outcomes.slice().sort((a, b) => a.span.segmentIndex - b.span.segmentIndex);
  const rawSegments: TranscriptSegment[] = [];
  const missingParts: MissingAudioPart[] = [];
  const emptySpans: EmptyAudioSpan[] = [];

  for (const item of sorted) {
    if (!item.segments) {
      if (item.error) {
        missingParts.push({
          segmentIndex: item.span.segmentIndex,
          startMs: item.span.startMs,
          endMs: item.span.endMs,
          error: item.error,
        });
      }
      continue;
    }

    let spanSegmentCount = 0;
    for (const seg of item.segments) {
      const cleaned = sanitizeSegmentText(seg.text);
      if (cleaned.length === 0) continue;
      const text = truncateSafe(cleaned, SEGMENT_TEXT_MAX_CHARS);
      if (text.length === 0) continue;

      const startMs =
        seg.startMs !== undefined
          ? clampInt(item.span.startMs + seg.startMs, 0, VISIT_MAX_MS)
          : undefined;
      const endMs =
        seg.endMs !== undefined
          ? clampInt(item.span.startMs + seg.endMs, startMs ?? 0, VISIT_MAX_MS)
          : undefined;

      rawSegments.push({
        speaker: seg.speaker,
        text,
        ...(startMs !== undefined ? { startMs } : {}),
        ...(endMs !== undefined ? { endMs } : {}),
      });
      spanSegmentCount += 1;
    }

    if (spanSegmentCount === 0 && !item.confirmedEmpty) {
      emptySpans.push({
        segmentIndex: item.span.segmentIndex,
        startMs: item.span.startMs,
        endMs: item.span.endMs,
      });
    }
  }

  let bounded = rawSegments;
  if (bounded.length > TRANSCRIPT_MAX_SEGMENTS) {
    bounded = coalesceAdjacentSameSpeaker(bounded);
    if (bounded.length > TRANSCRIPT_MAX_SEGMENTS) {
      bounded = bounded.slice(0, TRANSCRIPT_MAX_SEGMENTS);
    }
  }

  const finalSegments: TranscriptSegment[] = [];
  let charBudget = TRANSCRIPT_MAX_CHARS;
  for (const seg of bounded) {
    if (charBudget <= 0) break;
    if (seg.text.length <= charBudget) {
      finalSegments.push(seg);
      charBudget -= seg.text.length;
    } else {
      const clipped = truncateSafe(seg.text, charBudget);
      if (clipped.length > 0) {
        finalSegments.push({ ...seg, text: clipped });
      }
      break;
    }
  }

  return {
    transcript: { segments: finalSegments },
    segments: finalSegments,
    missingParts,
    emptySpans,
    partial: missingParts.length > 0,
  };
}

function coalesceAdjacentSameSpeaker(segments: readonly TranscriptSegment[]): TranscriptSegment[] {
  const merged: TranscriptSegment[] = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.speaker === seg.speaker &&
      prev.text.length + 1 + seg.text.length <= SEGMENT_TEXT_MAX_CHARS
    ) {
      merged[merged.length - 1] = {
        speaker: prev.speaker,
        text: `${prev.text} ${seg.text}`,
        ...(prev.startMs !== undefined ? { startMs: prev.startMs } : {}),
        ...(seg.endMs !== undefined
          ? { endMs: prev.startMs !== undefined ? Math.max(prev.startMs, seg.endMs) : seg.endMs }
          : prev.endMs !== undefined
            ? { endMs: prev.endMs }
            : {}),
      };
    } else {
      merged.push(seg);
    }
  }
  return merged;
}
