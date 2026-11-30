import { describe, expect, it } from "vitest";
import { readConfig } from "./config";
import { relayTask, RESPONSE_CAP } from "./relay";
import type { Runtime } from "./runtime";

function relayRuntime(reply: () => Response): Runtime {
  return {
    config: readConfig({ HOSTED_API_URL: "https://api.mentioned.test" }, true),
    fetchImpl: async () => reply(),
  } as unknown as Runtime;
}

describe("relayTask", () => {
  it("passes a long spoken reply through, which is well over 1 MB", async () => {
    const pcmBytes = 1_500_000;
    const wav = Buffer.alloc(44 + pcmBytes);
    wav.write("RIFF", 0, "ascii");
    wav.writeUInt32LE(36 + pcmBytes, 4);
    wav.write("WAVEfmt ", 8, "ascii");
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16_000, 24);
    wav.writeUInt32LE(32_000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36, "ascii");
    wav.writeUInt32LE(pcmBytes, 40);
    const audioBase64 = wav.toString("base64");
    const runtime = relayRuntime(
      () => new Response(JSON.stringify({ mimeType: "audio/wav", audioBase64 }), { status: 200, headers: { "content-type": "application/json" } }),
    );
    const result = await relayTask(runtime, "voice", { language: "en", text: "Ask your doctor about this." }, new AbortController().signal);
    expect(result.ok).toBe(true);
  });

  it("still refuses a reply larger than any task may return", async () => {
    const runtime = relayRuntime(() => new Response("x".repeat(RESPONSE_CAP + 10), { status: 200 }));
    const result = await relayTask(runtime, "voice", { language: "en", text: "Ask your doctor about this." }, new AbortController().signal);
    expect(result.ok).toBe(false);
  });
});
