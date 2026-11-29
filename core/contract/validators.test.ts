import { describe, expect, it } from "vitest";
import { encodeBase64 } from "./base64";
import { clashSchema } from "./clash";
import { isoSchema } from "./common";
import {
  apiError,
  apiErrorEnvelopeSchema,
  ERROR_MESSAGES,
  ERROR_STATUS,
} from "./errors";
import {
  FULL_PASS_MAX_BYTES,
  FULL_PASS_MAX_SECONDS,
  FULL_PASS_MP3_MAX_BYTES,
  LIVE_CHUNK_MAX_BYTES,
  LIVE_CHUNK_MAX_SECONDS,
  TEXT_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  WAV_BYTES_PER_SECOND,
  WAV_CONTAINER_HEADROOM_BYTES,
} from "./limits";
import { parseTaskRequest, parseTaskResponse, type ParseResult } from "./parse";
import { tasks, type TaskResponseOf } from "./tasks";

function issue(result: ParseResult<unknown>): string {
  return result.ok ? "ok" : result.issue;
}

function wavBase64(): string {
  const extraBytes = 32;
  const bytes = new Uint8Array(44 + extraBytes);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      bytes[offset + index] = text.charCodeAt(index);
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + extraBytes, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16_000, true);
  view.setUint32(28, WAV_BYTES_PER_SECOND, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, extraBytes, true);
  return encodeBase64(bytes);
}

function mp3Base64(): string {
  return encodeBase64(new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0]));
}

function oversizeAudio(maxBytes: number): string {
  return "A".repeat(Math.ceil(maxBytes / 3) * 4 + 4);
}

function history() {
  return {
    entries: [{ id: "e1", at: "2026-01-02", kind: "symptom", title: "Head pain" }],
    medicines: [{ id: "m1", name: "Examplecin" }],
    allergies: [],
    pastVisits: [{ id: "v1", at: "2025-12-01T09:00:00Z", title: "Clinic" }],
    checkIns: [{ id: "k1", at: "2026-01-03", summary: "Slept badly." }],
  };
}

function pair(id: string) {
  return {
    id,
    medicineA: "Examplecin",
    medicineB: "Samplexin",
    genericA: "example-generic",
    genericB: "sample-generic",
    genericNameA: "Example generic",
    genericNameB: "Sample generic",
  };
}

describe("limits and errors", () => {
  it("sizes a 15 second live chunk and a 3 minute full pass", () => {
    const status: TaskResponseOf<"status"> = { ai: true, voice: false };
    const echoed: { ai: boolean; voice: boolean } = status;
    expect(echoed.voice).toBe(false);
    expect(LIVE_CHUNK_MAX_SECONDS).toBe(15);
    expect(LIVE_CHUNK_MAX_BYTES).toBe(15 * WAV_BYTES_PER_SECOND + WAV_CONTAINER_HEADROOM_BYTES);
    expect(FULL_PASS_MAX_SECONDS).toBe(180);
    expect(FULL_PASS_MP3_MAX_BYTES).toBe((180 * 96_000) / 8);
    expect(FULL_PASS_MAX_BYTES).toBeGreaterThan(FULL_PASS_MP3_MAX_BYTES);
    expect(TRANSCRIPT_MAX_CHARS).toBeGreaterThanOrEqual(20 * 160 * 8);
  });

  it("fixes one status and one message per error code", () => {
    expect(ERROR_STATUS).toEqual({
      ai_busy: 503,
      voice_not_set: 409,
      invalid_request: 400,
      too_large: 413,
    });
    expect(apiError("ai_busy", 12)).toEqual({
      code: "ai_busy",
      message: ERROR_MESSAGES.ai_busy,
      retryAfterSeconds: 12,
    });
    expect(apiError("voice_not_set").message).toBe(ERROR_MESSAGES.voice_not_set);
    expect(apiErrorEnvelopeSchema.safeParse({ error: { code: "nope", message: "x" } }).success).toBe(false);
  });
});

describe("audio and text validators", () => {
  it("accepts a short wav live chunk and an mp3 full pass", () => {
    expect(
      issue(
        parseTaskRequest("liveStt", {
          language: "hi",
          format: "wav",
          audioBase64: wavBase64(),
          hints: ["Examplecin"],
        }),
      ),
    ).toBe("ok");
    expect(
      issue(
        parseTaskRequest("fullStt", {
          language: "hinglish",
          format: "mp3",
          audioBase64: mp3Base64(),
          hints: [],
        }),
      ),
    ).toBe("ok");
    const fullWav = parseTaskRequest("fullStt", {
      language: "en",
      format: "wav",
      audioBase64: wavBase64(),
      hints: [],
    });
    expect(fullWav.ok).toBe(true);
  });

  it("rejects oversize audio, the wrong format, and audio that does not match its format", () => {
    expect(
      issue(
        parseTaskRequest("liveStt", {
          language: "en",
          format: "wav",
          audioBase64: oversizeAudio(LIVE_CHUNK_MAX_BYTES),
          hints: [],
        }),
      ),
    ).toBe("too_large");
    expect(
      issue(
        parseTaskRequest("liveStt", {
          language: "en",
          format: "mp3",
          audioBase64: mp3Base64(),
          hints: [],
        }),
      ),
    ).toBe("invalid_request");
    expect(
      issue(
        parseTaskRequest("fullStt", {
          language: "en",
          format: "wav",
          audioBase64: mp3Base64(),
          hints: [],
        }),
      ),
    ).toBe("invalid_request");
    expect(
      issue(
        parseTaskRequest("fullStt", {
          language: "en",
          format: "webm",
          audioBase64: wavBase64(),
          hints: [],
        }),
      ),
    ).toBe("invalid_request");
  });

  it("rejects text past the cap and an unknown speaker", () => {
    expect(
      issue(
        parseTaskRequest("tellTurn", {
          language: "en",
          turns: [{ role: "user", text: "a".repeat(TEXT_MAX_CHARS + 1) }],
          knownMedicineNames: [],
        }),
      ),
    ).toBe("too_large");
    const request = parseTaskRequest("fullStt", {
      language: "en",
      format: "mp3",
      audioBase64: mp3Base64(),
      hints: [],
    });
    expect(request.ok).toBe(true);
    if (!request.ok) return;
    expect(
      issue(
        parseTaskResponse("fullStt", request.data, {
          segments: [{ speaker: "nurse", text: "hello" }],
        }),
      ),
    ).toBe("invalid_request");
  });

  it("accepts a dated history entry and rejects a phrase in a date field", () => {
    expect(isoSchema.safeParse("2026-01-02").success).toBe(true);
    expect(isoSchema.safeParse("2026-01-02T10:00:00Z").success).toBe(true);
    expect(isoSchema.safeParse("2026-02-31").success).toBe(false);
    expect(isoSchema.safeParse("last March").success).toBe(false);
  });
});

describe("ids and clashes", () => {
  it("accepts ids the caller gave and rejects ids it did not", () => {
    const checklist = parseTaskRequest("visitChecklist", {
      language: "en",
      items: [{ id: "b1", kind: "say_first", text: "Head pain since Monday" }],
      transcript: { segments: [{ speaker: "patient", text: "Head pain since Monday" }] },
    });
    expect(checklist.ok).toBe(true);
    if (!checklist.ok) return;
    expect(
      issue(
        parseTaskResponse("visitChecklist", checklist.data, {
          mentioned: [{ id: "b1", quote: "Head pain since Monday" }],
        }),
      ),
    ).toBe("ok");
    expect(
      issue(
        parseTaskResponse("visitChecklist", checklist.data, {
          mentioned: [{ id: "missing", quote: "Head pain since Monday" }],
        }),
      ),
    ).toBe("invalid_request");
  });

  it("keeps the three clash states distinct and drops advice text", () => {
    const found = clashSchema.parse({
      ...pair("c1"),
      status: "clash_found",
      severity: "Major",
      source: "ddinter",
      sourceUrl: "https://example.test/interaction",
      advice: "do not combine",
      explanationKey: "pair",
      explanationParams: { a: "b" },
    });
    expect(found.status).toBe("clash_found");
    expect(found).not.toHaveProperty("advice");
    expect(found).not.toHaveProperty("explanationKey");

    const none = clashSchema.parse({
      ...pair("c2"),
      status: "checked_none_listed",
      advice: "safe to combine",
    });
    expect(none.status).toBe("checked_none_listed");
    expect(none).not.toHaveProperty("advice");
    expect(none).not.toHaveProperty("severity");

    const uncovered = clashSchema.parse({
      ...pair("c3"),
      status: "not_covered",
      reason: "drug_not_in_ddinter",
      advice: "probably fine",
    });
    expect(uncovered.status).toBe("not_covered");
    if (uncovered.status !== "not_covered") return;
    expect(uncovered.reason).toBe("drug_not_in_ddinter");
    expect(uncovered).not.toHaveProperty("advice");

    expect(clashSchema.safeParse({ ...pair("c4"), status: "safe" }).success).toBe(false);
    expect(clashSchema.safeParse({ ...pair("c5"), status: "not_covered" }).success).toBe(false);
  });

  it("rejects a catch report that explains an id the data did not list as a clash", () => {
    const request = parseTaskRequest("visitCatch", {
      language: "en",
      brief: [
        { id: "q1", kind: "question", text: "Ask about sleep" },
        { id: "s1", kind: "since_last_visit", text: "Head pain" },
      ],
      transcript: { segments: [] },
      history: history(),
      clashes: [
        {
          ...pair("c1"),
          status: "clash_found",
          severity: "Moderate",
          source: "ddinter",
          sourceUrl: "https://example.test/interaction",
        },
        { ...pair("c2"), status: "not_covered", reason: "atc_not_downloaded" },
      ],
    });
    expect(request.ok).toBe(true);
    if (!request.ok) return;
    const good = parseTaskResponse("visitCatch", request.data, {
      neverMentioned: [{ id: "s1" }],
      medicinesNeverMentioned: [{ id: "m1" }],
      clashes: [{ id: "c1", explanation: "The interaction list names this pair." }],
      questionsUnasked: [{ id: "q1" }],
      betterAnswers: [{ questionId: "q1", historyId: "e1", text: "Head pain started in January." }],
    });
    expect(good.ok).toBe(true);
    expect(
      issue(
        parseTaskResponse("visitCatch", request.data, {
          neverMentioned: [],
          medicinesNeverMentioned: [],
          clashes: [{ id: "c2", explanation: "This was not covered." }],
          questionsUnasked: [],
          betterAnswers: [],
        }),
      ),
    ).toBe("invalid_request");
  });

  it("rejects pattern and session ids that were not in the request", () => {
    const patterns = parseTaskRequest("mindPatterns", {
      language: "en",
      checkIns: [{ id: "k1", at: "2026-01-03", summary: "Slept badly." }],
    });
    expect(patterns.ok).toBe(true);
    if (!patterns.ok) return;
    expect(
      issue(
        parseTaskResponse("mindPatterns", patterns.data, {
          observations: [{ text: "Sleep came up.", checkInIds: ["k9"] }],
        }),
      ),
    ).toBe("invalid_request");

    const session = parseTaskRequest("sessionCheck", {
      language: "en",
      topics: [
        { id: "t1", text: "Sleep" },
        { id: "t2", text: "Work" },
      ],
      transcript: { segments: [] },
    });
    expect(session.ok).toBe(true);
    if (!session.ok) return;
    expect(
      issue(
        parseTaskResponse("sessionCheck", session.data, {
          topics: [
            { id: "t1", raised: true, quote: "Sleep" },
            { id: "t2", raised: false },
          ],
        }),
      ),
    ).toBe("ok");
    expect(
      issue(
        parseTaskResponse("sessionCheck", session.data, {
          topics: [{ id: "t1", raised: false }],
        }),
      ),
    ).toBe("invalid_request");
  });
});

describe("response shapes", () => {
  it("leaves unsaid tell fields absent and rejects a diagnosis", () => {
    const request = parseTaskRequest("tellTurn", {
      language: "en",
      turns: [{ role: "user", text: "My head hurts." }],
      knownMedicineNames: [],
    });
    expect(request.ok).toBe(true);
    if (!request.ok) return;
    const parsed = parseTaskResponse("tellTurn", request.data, {
      safety: { crisis: false },
      outcome: { done: true, entry: { kind: "symptom", title: "Head pain" } },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.outcome).toEqual({
      done: true,
      entry: { kind: "symptom", title: "Head pain" },
    });
    expect(
      parseTaskResponse("tellTurn", request.data, {
        safety: { crisis: false },
        outcome: {
          done: true,
          entry: { kind: "symptom", title: "Head pain", diagnosis: "migraine" },
        },
      }).ok,
    ).toBe(false);
  });

  it("accepts an explicit empty research result", () => {
    const request = parseTaskRequest("researchLookup", {
      language: "en",
      claim: "Examplecin and sleep",
    });
    expect(request.ok).toBe(true);
    if (!request.ok) return;
    expect(issue(parseTaskResponse("researchLookup", request.data, { found: false }))).toBe("ok");
    expect(
      issue(parseTaskResponse("researchLookup", request.data, { found: true, summary: "See a paper.", sources: [] })),
    ).toBe("invalid_request");
  });

  it("lists every task once, on a same-origin path", () => {
    const names = Object.keys(tasks);
    expect(names).toHaveLength(17);
    const paths = new Set(names.map((name) => tasks[name as keyof typeof tasks].path));
    expect(paths.size).toBe(names.length);
    for (const name of names) {
      const task = tasks[name as keyof typeof tasks];
      expect(task.path.startsWith("/api/")).toBe(true);
      expect(task.path.includes("://")).toBe(false);
      expect(task.method).toBe(name === "status" ? "GET" : "POST");
    }
  });
});
