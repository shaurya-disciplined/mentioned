import {
  apiError,
  HINT_MAX_CHARS,
  HINT_MAX_COUNT,
  parseTaskRequest,
  parseTaskResponse,
  SEGMENT_TEXT_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_SEGMENTS,
  VISIT_MAX_MS,
} from "@mentioned/core/contract";
import { describe, expect, it, vi } from "vitest";
import { buildSttHints } from "../hints";
import { BoundedQueue, runWithRetry } from "../queue";
import { assembleFullTranscript, assembleLiveTranscript } from "../transcript";
import { encodeWav16kMono } from "../wav";

describe("STT hints", () => {
  it("puts user medicines first, fills common hints, deduplicates, and stays within contract caps", () => {
    const tooLongName = `A${"x".repeat(120)}`;
    const hints = buildSttHints(["  Dolo 650 ", "", "Metformin\u0000", tooLongName, "dolo 650"]);
    expect(hints[0]).toBe("Dolo 650");
    expect(hints[1]).toBe("Metformin");
    expect(hints[2]!.length).toBeLessThanOrEqual(HINT_MAX_CHARS);
    expect(hints.length).toBe(HINT_MAX_COUNT);

    // Must never contain duplicates (case-insensitive)
    const lower = hints.map((h) => h.toLowerCase());
    expect(new Set(lower).size).toBe(hints.length);

    // Passes contract liveStt request schema
    const wav = encodeWav16kMono(new Int16Array(1600));
    const parsed = parseTaskRequest("liveStt", {
      language: "hinglish",
      format: "wav",
      audioBase64: Buffer.from(wav).toString("base64"),
      hints,
    });
    expect(parsed.ok).toBe(true);
  });
});

describe("Transcript assembly", () => {
  it("assembles live chunks in index order regardless of completion order", () => {
    const text = assembleLiveTranscript([
      { index: 2, startMs: 12000, endMs: 18000, status: "done", text: "since Tuesday.", attempts: 1 },
      { index: 0, startMs: 0, endMs: 6000, status: "done", text: "I have fever", attempts: 1 },
      { index: 1, startMs: 6000, endMs: 12000, status: "failed", text: "", attempts: 3, error: apiError("ai_busy") },
    ]);
    expect(text).toBe("I have fever since Tuesday.");
  });

  it("offsets full-pass timestamps, reports missing parts, and passes contract schema", () => {
    const result = assembleFullTranscript([
      {
        span: { segmentIndex: 1, startSample: 160_000, endSample: 320_000, startMs: 10_000, endMs: 20_000 },
        error: apiError("ai_busy", 5),
      },
      {
        span: { segmentIndex: 0, startSample: 0, endSample: 160_000, startMs: 0, endMs: 10_000 },
        segments: [
          { speaker: "doctor", text: "How long?", startMs: 100, endMs: 1200 },
          { speaker: "patient", text: "   ", startMs: 1300, endMs: 1500 },
        ],
      },
      {
        span: { segmentIndex: 2, startSample: 320_000, endSample: 480_000, startMs: 20_000, endMs: 30_000 },
        segments: [{ speaker: "patient", text: "Three days.", startMs: 500, endMs: 1800 }],
      },
    ]);

    expect(result.partial).toBe(true);
    expect(result.missingParts).toEqual([
      { segmentIndex: 1, startMs: 10_000, endMs: 20_000, error: apiError("ai_busy", 5) },
    ]);
    expect(result.segments).toEqual([
      { speaker: "doctor", text: "How long?", startMs: 100, endMs: 1200 },
      { speaker: "patient", text: "Three days.", startMs: 20_500, endMs: 21_800 },
    ]);

    const parsed = parseTaskResponse(
      "fullStt",
      {
        language: "en",
        format: "mp3",
        audioBase64: "AAA/+4gAAAAAAAB3aXNwcg==",
        hints: [],
      },
      result.transcript,
    );
    expect(parsed.ok).toBe(true);
  });

  it("enforces TRANSCRIPT_MAX_SEGMENTS, SEGMENT_TEXT_MAX_CHARS, TRANSCRIPT_MAX_CHARS, and VISIT_MAX_MS", () => {
    const hugeSegments = Array.from({ length: TRANSCRIPT_MAX_SEGMENTS + 50 }, (_, idx) => ({
      speaker: (idx % 2 === 0 ? "doctor" : "patient") as "doctor" | "patient",
      text: "W".repeat(SEGMENT_TEXT_MAX_CHARS + 200),
      startMs: idx * 5000,
      endMs: idx * 5000 + 2000,
    }));

    const assembled = assembleFullTranscript([
      {
        span: { segmentIndex: 0, startSample: 0, endSample: 1000, startMs: 0, endMs: 1000 },
        segments: hugeSegments,
      },
    ]);

    expect(assembled.segments.length).toBeLessThanOrEqual(TRANSCRIPT_MAX_SEGMENTS);
    let totalChars = 0;
    for (const seg of assembled.segments) {
      expect(seg.text.length).toBeLessThanOrEqual(SEGMENT_TEXT_MAX_CHARS);
      if (seg.startMs !== undefined) expect(seg.startMs).toBeLessThanOrEqual(VISIT_MAX_MS);
      if (seg.endMs !== undefined) expect(seg.endMs).toBeLessThanOrEqual(VISIT_MAX_MS);
      totalChars += seg.text.length;
    }
    expect(totalChars).toBeLessThanOrEqual(TRANSCRIPT_MAX_CHARS);
  });
});

describe("Queue and retry", () => {
  it("bounds concurrency to maxConcurrency", async () => {
    const queue = new BoundedQueue(2);
    let active = 0;
    let peak = 0;

    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        queue.run(async () => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((r) => setTimeout(r, 10 + (i % 2) * 5));
          active -= 1;
        }),
      ),
    );

    expect(peak).toBe(2);
  });

  it("retries ai_busy honouring retryAfterSeconds and exponential backoff", async () => {
    const delays: number[] = [];
    const sleep = vi.fn(async (ms: number) => {
      delays.push(ms);
    });

    let calls = 0;
    const { result, attempts } = await runWithRetry(
      async () => {
        calls += 1;
        if (calls === 1) return { ok: false, error: apiError("ai_busy", 7) };
        if (calls === 2) return { ok: false, error: apiError("ai_busy") };
        return { ok: true, data: { text: "ok" } };
      },
      { policy: { maxRetries: 3, baseBackoffMs: 250, sleep } },
    );

    expect(result).toEqual({ ok: true, data: { text: "ok" } });
    expect(attempts).toBe(3);
    expect(delays).toEqual([7_000, 500]);
  });

  it("does not retry invalid_request or too_large errors", async () => {
    const sleep = vi.fn(async () => undefined);
    const { result, attempts } = await runWithRetry(
      async () => ({ ok: false, error: apiError("invalid_request") }),
      { policy: { maxRetries: 3, sleep } },
    );
    expect(result.ok).toBe(false);
    expect(attempts).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});
