import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FULL_PASS_MAX_SECONDS, LIVE_CHUNK_MAX_SECONDS } from "@mentioned/core/contract";
import { decodeBase64, inspectAudio } from "./inspect";

function wav(seconds: number, rate = 16_000, channels = 1, bits = 16, trailing = 0): Uint8Array {
  const block = channels * (bits / 8);
  const dataBytes = Math.round(seconds * rate) * block;
  const bytes = new Uint8Array(44 + dataBytes + trailing);
  const view = new DataView(bytes.buffer);
  bytes.set([82, 73, 70, 70], 0);
  view.setUint32(4, 36 + dataBytes, true);
  bytes.set([87, 65, 86, 69, 102, 109, 116, 32], 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * block, true);
  view.setUint16(32, block, true);
  view.setUint16(34, bits, true);
  bytes.set([100, 97, 116, 97], 36);
  view.setUint32(40, dataBytes, true);
  if (trailing > 0) bytes[44 + dataBytes] = 1;
  return bytes;
}

function mp3(frames: number, trailing = 0): Uint8Array {
  const frame = 104;
  const bytes = new Uint8Array(frames * frame + trailing);
  for (let index = 0; index < frames; index += 1) {
    const offset = index * frame;
    bytes[offset] = 0xff;
    bytes[offset + 1] = 0xfb;
    bytes[offset + 2] = 0x10;
    bytes[offset + 3] = 0xc0;
  }
  if (trailing > 0) bytes[bytes.length - 1] = 1;
  return bytes;
}

describe("audio inspection", () => {
  it("accepts a short 16 kHz speech wav and rejects malformed or junk audio", () => {
    const ok = inspectAudio(wav(0.2), "wav", LIVE_CHUNK_MAX_SECONDS, "speech");
    expect(ok.ok).toBe(true);
    expect(inspectAudio(new Uint8Array(32), "wav", LIVE_CHUNK_MAX_SECONDS).ok).toBe(false);
    expect(inspectAudio(wav(0.2, 16_000, 1, 16, 4), "wav", LIVE_CHUNK_MAX_SECONDS).ok).toBe(false);
    const odd = wav(0.2);
    odd[20] = 3;
    expect(inspectAudio(odd, "wav", LIVE_CHUNK_MAX_SECONDS, "speech").ok).toBe(false);
    expect(inspectAudio(wav(0.2, 8_000), "wav", LIVE_CHUNK_MAX_SECONDS, "speech").ok).toBe(false);
  });

  it("rejects speech longer than the task even when the bytes fit the cap", () => {
    const live = inspectAudio(wav(15.2), "wav", LIVE_CHUNK_MAX_SECONDS, "speech");
    expect(live).toEqual({ ok: false, reason: "too_long" });
    expect(wav(15.2).byteLength).toBeLessThan(488_192);
    const frames = Math.ceil(181 * 44_100 / 1152);
    const long = inspectAudio(mp3(frames), "mp3", FULL_PASS_MAX_SECONDS);
    expect(long).toEqual({ ok: false, reason: "too_long" });
    expect(mp3(frames).byteLength).toBeLessThan(5_768_192);
    const short = inspectAudio(mp3(2), "mp3", FULL_PASS_MAX_SECONDS);
    expect(short.ok).toBe(true);
    expect(inspectAudio(mp3(2, 8), "mp3", FULL_PASS_MAX_SECONDS).ok).toBe(false);
  });

  it("marks quiet PCM as silent and leaves a real sample for the model", () => {
    const quiet = inspectAudio(wav(0.2), "wav", LIVE_CHUNK_MAX_SECONDS, "speech");
    expect(quiet).toMatchObject({ ok: true, silent: true });
    const loud = wav(0.2);
    new DataView(loud.buffer).setInt16(44, 80, true);
    expect(inspectAudio(loud, "wav", LIVE_CHUNK_MAX_SECONDS, "speech")).toMatchObject({ ok: true, silent: false });
    const edge = wav(0.2);
    new DataView(edge.buffer).setInt16(44, 64, true);
    expect(inspectAudio(edge, "wav", LIVE_CHUNK_MAX_SECONDS, "speech")).toMatchObject({ ok: true, silent: true });
    const repeated = inspectAudio(mp3(12), "mp3", FULL_PASS_MAX_SECONDS);
    expect(repeated).toMatchObject({ ok: true, silent: true });
    const varied = mp3(12);
    for (let index = 0; index < 12; index += 1) varied[index * 104 + 20] = index + 1;
    expect(inspectAudio(varied, "mp3", FULL_PASS_MAX_SECONDS)).toMatchObject({ ok: true, silent: false });
    const speech = inspectAudio(readFileSync(new URL("../../../fixtures/audio/en-full.mp3", import.meta.url)), "mp3", FULL_PASS_MAX_SECONDS);
    expect(speech).toMatchObject({ ok: true, silent: false });
  });

  it("decodes base64 with the platform decoder", () => {
    expect(decodeBase64(Buffer.from("hello").toString("base64"))).toEqual(new Uint8Array([104, 101, 108, 108, 111]));
    expect(decodeBase64("abc")).toBeNull();
    expect(decodeBase64("@@@@")).toBeNull();
  });
});
