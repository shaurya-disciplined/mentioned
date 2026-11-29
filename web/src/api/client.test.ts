import { encodeBase64, ERROR_MESSAGES, LIVE_CHUNK_MAX_BYTES } from "@mentioned/core/contract";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type FetchLike } from "./client";

const MARKER = "MARKER_PRIVATE_TEXT";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function wavBase64(): string {
  const bytes = new Uint8Array(44);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      bytes[offset + index] = text.charCodeAt(index);
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, 0, true);
  return encodeBase64(bytes);
}

function liveBody() {
  return {
    language: "en" as const,
    format: "wav" as const,
    audioBase64: wavBase64(),
    hints: [] as string[],
  };
}

describe("api client", () => {
  it("returns typed data from a same-origin path", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => jsonResponse(200, { ai: true, voice: false }));
    const api = createApiClient({ fetch: fetchImpl });
    const result = await api.status();
    expect(result).toEqual({ ok: true, data: { ai: true, voice: false } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/api/status");
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(String(url).includes("://")).toBe(false);
  });

  it("checks size and shape before sending", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const api = createApiClient({ fetch: fetchImpl });
    const tooBig = await api.liveStt({
      ...liveBody(),
      audioBase64: "A".repeat(Math.ceil(LIVE_CHUNK_MAX_BYTES / 3) * 4 + 4),
    });
    expect(tooBig).toEqual({ ok: false, error: { code: "too_large", message: ERROR_MESSAGES.too_large } });
    const wrongFormat = await api.liveStt({ ...liveBody(), format: "mp3" as "wav" });
    expect(wrongFormat.ok).toBe(false);
    if (wrongFormat.ok) return;
    expect(wrongFormat.error.code).toBe("invalid_request");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("maps network, timeout, non-JSON, and invalid payloads to ai_busy without the body", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const network = createApiClient({
        fetch: vi.fn<FetchLike>(async () => {
          throw new Error(MARKER);
        }),
      });
      const failed = await network.status();
      expect(failed).toEqual({ ok: false, error: { code: "ai_busy", message: ERROR_MESSAGES.ai_busy } });
      expect(JSON.stringify(failed)).not.toContain(MARKER);

      const hanging: FetchLike = (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      const timedOut = await createApiClient({ fetch: hanging, timeoutMs: 20 }).status();
      expect(timedOut).toEqual({ ok: false, error: { code: "ai_busy", message: ERROR_MESSAGES.ai_busy } });

      const messy = createApiClient({
        fetch: vi.fn<FetchLike>(async () => new Response(MARKER, { status: 200 })),
      });
      const nonJson = await messy.liveStt(liveBody());
      expect(nonJson.ok).toBe(false);
      if (!nonJson.ok) expect(JSON.stringify(nonJson)).not.toContain(MARKER);

      const invalid = createApiClient({
        fetch: vi.fn<FetchLike>(async () => jsonResponse(200, { text: 5, diagnosis: MARKER })),
      });
      const badSchema = await invalid.liveStt(liveBody());
      expect(badSchema).toEqual({ ok: false, error: { code: "ai_busy", message: ERROR_MESSAGES.ai_busy } });

      expect(log).not.toHaveBeenCalled();
      expect(err).not.toHaveBeenCalled();
      expect(info).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
      err.mockRestore();
      info.mockRestore();
      warn.mockRestore();
    }
  });

  it("uses the envelope code and replaces the message", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      jsonResponse(503, {
        error: { code: "ai_busy", message: MARKER, retryAfterSeconds: 9 },
      }),
    );
    const busy = await createApiClient({ fetch: fetchImpl }).status();
    expect(busy).toEqual({
      ok: false,
      error: { code: "ai_busy", message: ERROR_MESSAGES.ai_busy, retryAfterSeconds: 9 },
    });
    expect(JSON.stringify(busy)).not.toContain(MARKER);

    const voice = await createApiClient({
      fetch: vi.fn<FetchLike>(async () =>
        jsonResponse(409, { error: { code: "voice_not_set", message: MARKER } }),
      ),
    }).voice({ language: "hi", text: "Hello" });
    expect(voice).toEqual({
      ok: false,
      error: { code: "voice_not_set", message: ERROR_MESSAGES.voice_not_set },
    });

    const large = await createApiClient({
      fetch: vi.fn<FetchLike>(async () => new Response(MARKER, { status: 413 })),
    }).status();
    expect(large).toEqual({ ok: false, error: { code: "too_large", message: ERROR_MESSAGES.too_large } });

    const invalid = await createApiClient({
      fetch: vi.fn<FetchLike>(async () => jsonResponse(400, { error: MARKER })),
    }).status();
    expect(invalid).toEqual({
      ok: false,
      error: { code: "invalid_request", message: ERROR_MESSAGES.invalid_request },
    });
  });

  it("treats a response id the caller did not give as ai_busy", async () => {
    const result = await createApiClient({
      fetch: vi.fn<FetchLike>(async () =>
        jsonResponse(200, { mentioned: [{ id: "missing", quote: "head" }] }),
      ),
    }).visitChecklist({
      language: "en",
      items: [{ id: "b1", kind: "say_first", text: "Head pain" }],
      transcript: { segments: [] },
    });
    expect(result).toEqual({ ok: false, error: { code: "ai_busy", message: ERROR_MESSAGES.ai_busy } });
  });

  it("rejects with AbortError when the caller aborts", async () => {
    const fetchImpl = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );
    const api = createApiClient({ fetch: fetchImpl, timeoutMs: 5_000 });
    const controller = new AbortController();
    const pending = api.status({ signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    controller.abort();
    await expect(api.status({ signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
