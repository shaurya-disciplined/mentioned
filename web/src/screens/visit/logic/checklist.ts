import {
  BRIEF_ITEM_MAX,
  QUOTE_MAX_CHARS,
  SEGMENT_TEXT_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_SEGMENTS,
  VISIT_MAX_MS,
  type ApiError,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import { truncateSafe, type BriefItem, type Language, type TranscriptSegment } from "@mentioned/core/store";
import type { ApiResult } from "../../../api/client";
import type { LiveChunkEntry } from "../../../audio";
import { BRIEF_KIND_ORDER, sanitizeBriefItemsForWire } from "./brief";

export const DEFAULT_CHECKLIST_THROTTLE_MS = 6_000;

export type MentionedItem = { id: string; quote: string };

/**
 * Monotonic merge: once a brief item is ticked, it NEVER un-ticks.
 * Only IDs present in `allowedItemIds` are accepted.
 */
export function mergeMentionedItems(
  existing: readonly MentionedItem[],
  incoming: readonly MentionedItem[],
  allowedItemIds: ReadonlySet<string>,
): MentionedItem[] {
  const byId = new Map<string, MentionedItem>();
  for (const item of existing) {
    if (!allowedItemIds.has(item.id)) continue;
    byId.set(item.id, {
      id: item.id,
      quote: truncateSafe(item.quote.replaceAll("\u0000", "").trim(), QUOTE_MAX_CHARS) || "Mentioned",
    });
  }
  for (const item of incoming) {
    if (!allowedItemIds.has(item.id)) continue;
    if (byId.has(item.id)) continue;
    const cleanQuote = truncateSafe(item.quote.replaceAll("\u0000", "").trim(), QUOTE_MAX_CHARS);
    if (!cleanQuote) continue;
    byId.set(item.id, {
      id: item.id,
      quote: cleanQuote,
    });
  }
  return Array.from(byId.values());
}

/**
 * Instant Pause check: returns brief items that have not been ticked off yet,
 * ordered by priority (say these first -> your questions -> current medicines -> since last visit).
 */
export function getUnmentionedBriefItems(
  items: readonly BriefItem[],
  mentioned: readonly MentionedItem[],
): BriefItem[] {
  const mentionedIds = new Set(mentioned.map((m) => m.id));
  const rank = new Map<BriefItem["kind"], number>(
    BRIEF_KIND_ORDER.map((kind, idx) => [kind, idx]),
  );
  return items
    .filter((item) => !mentionedIds.has(item.id))
    .slice()
    .sort((a, b) => (rank.get(a.kind) ?? 99) - (rank.get(b.kind) ?? 99));
}

function clampMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(VISIT_MAX_MS, Math.round(value)));
}

/**
 * Builds a contract-valid transcript payload from live audio chunks for `/api/visit/checklist`.
 */
export function buildChecklistTranscript(
  liveChunks: readonly LiveChunkEntry[],
  fallbackText?: string,
): { segments: TranscriptSegment[] } {
  const doneChunks = liveChunks
    .filter((c) => c.status === "done" && c.text.trim().length > 0)
    .slice()
    .sort((a, b) => a.index - b.index);

  const rawSegments: TranscriptSegment[] = [];
  for (const chunk of doneChunks) {
    const text = truncateSafe(chunk.text.replaceAll("\u0000", "").trim(), SEGMENT_TEXT_MAX_CHARS);
    if (!text) continue;
    const startMs = clampMs(chunk.startMs);
    const endMs = Math.max(startMs, clampMs(chunk.endMs));
    rawSegments.push({
      speaker: "other",
      text,
      startMs,
      endMs,
    });
  }

  if (rawSegments.length === 0 && fallbackText && fallbackText.trim().length > 0) {
    const text = truncateSafe(fallbackText.replaceAll("\u0000", "").trim(), SEGMENT_TEXT_MAX_CHARS);
    if (text) {
      rawSegments.push({ speaker: "other", text });
    }
  }

  const boundedSegments: TranscriptSegment[] = [];
  let charBudget = TRANSCRIPT_MAX_CHARS;
  for (const seg of rawSegments.slice(-TRANSCRIPT_MAX_SEGMENTS)) {
    if (charBudget <= 0) break;
    if (seg.text.length <= charBudget) {
      boundedSegments.push(seg);
      charBudget -= seg.text.length;
    } else {
      const clipped = truncateSafe(seg.text, charBudget);
      if (clipped) {
        boundedSegments.push({ ...seg, text: clipped });
      }
      break;
    }
  }

  return { segments: boundedSegments };
}

export interface ChecklistSchedulerOptions {
  throttleMs?: number;
  now?: () => number;
  callChecklist: (
    request: TaskRequestOf<"visitChecklist">,
  ) => Promise<ApiResult<TaskResponseOf<"visitChecklist">>>;
  onMentioned: (mentioned: MentionedItem[]) => void;
  onError?: (error: ApiError | null) => void;
}

/**
 * Throttled, non-overlapping checklist runner that always dispatches the latest
 * transcript and never lets a stale response overwrite or untick newer state.
 */
export class ChecklistScheduler {
  private readonly throttleMs: number;
  private readonly now: () => number;
  private readonly callChecklist: ChecklistSchedulerOptions["callChecklist"];
  private readonly onMentioned: ChecklistSchedulerOptions["onMentioned"];
  private readonly onError?: ChecklistSchedulerOptions["onError"];

  private inFlight = false;
  private disposed = false;
  private lastCallStartedAt = Number.NEGATIVE_INFINITY;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private latestInput: {
    language: Language;
    items: readonly BriefItem[];
    mentioned: readonly MentionedItem[];
    transcript: { segments: TranscriptSegment[] };
  } | null = null;
  private latestTranscriptText = "";
  private lastEvaluatedText = "";

  constructor(options: ChecklistSchedulerOptions) {
    this.throttleMs = options.throttleMs ?? DEFAULT_CHECKLIST_THROTTLE_MS;
    this.now = options.now ?? (() => Date.now());
    this.callChecklist = options.callChecklist;
    this.onMentioned = options.onMentioned;
    this.onError = options.onError;
  }

  update(input: {
    language: Language;
    items: readonly BriefItem[];
    mentioned: readonly MentionedItem[];
    transcript: { segments: TranscriptSegment[] };
  }): void {
    if (this.disposed) return;

    const text = input.transcript.segments.map((s) => s.text).join(" ").trim();
    const boundedItems = sanitizeBriefItemsForWire(input.items).slice(0, BRIEF_ITEM_MAX);
    if (!text || boundedItems.length === 0) return;

    // If every brief item is already ticked, no need to call AI again.
    const mentionedIds = new Set(input.mentioned.map((m) => m.id));
    if (boundedItems.every((item) => mentionedIds.has(item.id))) return;

    this.latestInput = {
      language: input.language,
      items: boundedItems,
      mentioned: input.mentioned.slice(),
      transcript: input.transcript,
    };
    this.latestTranscriptText = text;

    if (text === this.lastEvaluatedText) return;
    this.scheduleIfNeeded();
  }

  private scheduleIfNeeded(minWaitMs = this.throttleMs): void {
    if (this.disposed || this.inFlight || !this.latestInput) return;
    if (this.latestTranscriptText === this.lastEvaluatedText) return;

    const elapsed = this.now() - this.lastCallStartedAt;
    const waitMs = Math.max(0, minWaitMs - elapsed);

    if (waitMs === 0) {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      void this.flush();
      return;
    }

    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, waitMs);
    }
  }

  async flush(): Promise<void> {
    if (this.disposed || this.inFlight || !this.latestInput) return;
    const snapshot = this.latestInput;
    const snapshotText = this.latestTranscriptText;
    if (!snapshotText || snapshotText === this.lastEvaluatedText) return;

    this.inFlight = true;
    this.lastCallStartedAt = this.now();
    let retryDelayMs = this.throttleMs;

    try {
      const result = await this.callChecklist({
        language: snapshot.language,
        items: snapshot.items.slice(),
        transcript: snapshot.transcript,
      });
      if (this.disposed) return;

      if (result.ok) {
        this.lastEvaluatedText = snapshotText;
        this.onError?.(null);
        const currentItems = this.latestInput?.items ?? snapshot.items;
        const currentMentioned = this.latestInput?.mentioned ?? snapshot.mentioned;
        const allowedIds = new Set(currentItems.map((i) => i.id));
        const merged = mergeMentionedItems(
          currentMentioned,
          result.data.mentioned,
          allowedIds,
        );
        if (this.latestInput) {
          this.latestInput = { ...this.latestInput, mentioned: merged };
        }
        this.onMentioned(merged);
      } else {
        if (result.error.code === "ai_busy" && result.error.retryAfterSeconds !== undefined) {
          retryDelayMs = Math.max(
            this.throttleMs,
            Math.min(60_000, result.error.retryAfterSeconds * 1000),
          );
        }
        this.onError?.(result.error);
      }
    } catch {
      // Never crash or stop recording on transient checklist errors; retry after throttleMs.
    } finally {
      this.inFlight = false;
      if (!this.disposed && this.latestTranscriptText !== this.lastEvaluatedText) {
        this.scheduleIfNeeded(retryDelayMs);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.latestInput = null;
  }
}
