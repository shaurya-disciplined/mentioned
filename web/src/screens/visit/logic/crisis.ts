import { TRANSCRIPT_MAX_CHARS, type TaskRequestOf, type TaskResponseOf } from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import type { ApiResult } from "../../../api/client";
import { DEFAULT_CHECKLIST_THROTTLE_MS } from "./checklist";

function textForSafetyScreen(text: string): string {
  const cleaned = text.replaceAll("\u0000", "").trim();
  if (cleaned.length <= TRANSCRIPT_MAX_CHARS) return cleaned;
  let start = cleaned.length - TRANSCRIPT_MAX_CHARS;
  const code = cleaned.charCodeAt(start);
  if (code >= 0xdc00 && code <= 0xdfff) start += 1;
  return cleaned.slice(start);
}

export interface LiveSafetyMonitorOptions {
  throttleMs?: number;
  now?: () => number;
  keywordCheck?: (text: string) => boolean;
  callSafetyScreen: (
    request: TaskRequestOf<"safetyScreen">,
  ) => Promise<ApiResult<TaskResponseOf<"safetyScreen">>>;
  onCrisis: () => void;
}

/**
 * Runs the client keyword check on every live transcript update, and a
 * throttled non-overlapping safetyScreen call that retries after failure
 * until the same text has been screened. Neither path stops the recording.
 */
export class LiveSafetyMonitor {
  private readonly throttleMs: number;
  private readonly now: () => number;
  private readonly keywordCheck: (text: string) => boolean;
  private readonly callSafetyScreen: LiveSafetyMonitorOptions["callSafetyScreen"];
  private readonly onCrisis: () => void;

  private inFlight = false;
  private disposed = false;
  private crisisTriggered = false;
  private lastCallStartedAt = Number.NEGATIVE_INFINITY;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private latestText = "";
  private lastScreenedText = "";

  constructor(options: LiveSafetyMonitorOptions) {
    this.throttleMs = options.throttleMs ?? DEFAULT_CHECKLIST_THROTTLE_MS;
    this.now = options.now ?? (() => Date.now());
    this.keywordCheck = options.keywordCheck ?? crisisKeywords;
    this.callSafetyScreen = options.callSafetyScreen;
    this.onCrisis = options.onCrisis;
  }

  update(text: string): void {
    if (this.disposed || this.crisisTriggered) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    if (this.keywordCheck(trimmed)) {
      this.trigger();
      return;
    }
    this.latestText = trimmed;
    if (trimmed === this.lastScreenedText) return;
    this.scheduleIfNeeded();
  }

  private trigger(): void {
    if (this.crisisTriggered) return;
    this.crisisTriggered = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.onCrisis();
  }

  private scheduleIfNeeded(minWaitMs = this.throttleMs): void {
    if (this.disposed || this.inFlight || this.crisisTriggered) return;
    if (!this.latestText || this.latestText === this.lastScreenedText) return;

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
    if (this.disposed || this.inFlight || this.crisisTriggered) return;
    const snapshotText = this.latestText;
    if (!snapshotText || snapshotText === this.lastScreenedText) return;
    if (this.keywordCheck(snapshotText)) {
      this.trigger();
      return;
    }

    this.inFlight = true;
    this.lastCallStartedAt = this.now();
    let retryDelayMs = this.throttleMs;

    try {
      const text = textForSafetyScreen(snapshotText);
      if (!text) {
        this.lastScreenedText = snapshotText;
        return;
      }
      const result = await this.callSafetyScreen({ text });
      if (this.disposed) return;

      if (result.ok) {
        this.lastScreenedText = snapshotText;
        if (result.data.crisis) this.trigger();
      } else if (result.error.code === "ai_busy" && result.error.retryAfterSeconds !== undefined) {
        retryDelayMs = Math.max(
          this.throttleMs,
          Math.min(60_000, result.error.retryAfterSeconds * 1000),
        );
      }
    } catch {
      // Never crash or stop recording on a transient safety check failure.
    } finally {
      this.inFlight = false;
      if (
        !this.disposed &&
        !this.crisisTriggered &&
        this.latestText !== this.lastScreenedText
      ) {
        this.scheduleIfNeeded(retryDelayMs);
      }
    }
  }

  reset(): void {
    this.crisisTriggered = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.latestText = "";
    this.lastScreenedText = "";
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.latestText = "";
  }
}
