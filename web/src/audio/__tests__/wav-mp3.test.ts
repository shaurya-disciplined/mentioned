import {
  FULL_PASS_MP3_MAX_BYTES,
  LIVE_CHUNK_MAX_BYTES,
  mp3Magic,
  WAV_SAMPLE_RATE_HZ,
  wavMagic,
} from "@mentioned/core/contract";
import { describe, expect, it } from "vitest";
import { encodePcmToMp3 } from "../mp3-encoder";
import { encodeWav16kMono, isValidWav16kMono, mixChannelsToMono, WAV_HEADER_BYTES } from "../wav";

function tonePcm16k(seconds: number, freqHz = 440, amplitude = 0.35): Int16Array {
  const length = Math.round(WAV_SAMPLE_RATE_HZ * seconds);
  const samples = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / WAV_SAMPLE_RATE_HZ) * amplitude * 32_767);
  }
  return samples;
}

describe("WAV and MP3 encoding", () => {
  it("encodes valid 16 kHz mono WAV bytes within contract headroom", () => {
    const pcm = tonePcm16k(1.5);
    const wav = encodeWav16kMono(pcm);
    expect(wavMagic(wav)).toBe(true);
    expect(isValidWav16kMono(wav)).toBe(true);
    expect(wav.byteLength).toBe(WAV_HEADER_BYTES + pcm.length * 2);
    expect(wav.byteLength).toBeLessThanOrEqual(LIVE_CHUNK_MAX_BYTES);

    const view = new DataView(wav.buffer);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(34, true)).toBe(16);
  });

  it("encodes valid MP3 frames within contract caps for full-pass segments", () => {
    const pcm = tonePcm16k(3);
    const mp3 = encodePcmToMp3(pcm);
    expect(mp3Magic(mp3)).toBe(true);
    expect(mp3.byteLength).toBeGreaterThan(100);
    expect(mp3.byteLength).toBeLessThanOrEqual(FULL_PASS_MP3_MAX_BYTES);

    // Every MPEG-2 64 kbps 16 kHz frame starts with 0xFF 0xF3 sync header
    expect(mp3[0]).toBe(0xff);
    expect((mp3[1]! & 0xe0)).toBe(0xe0);
  });

  it("keeps a 165-second MP3 segment strictly within FULL_PASS_MP3_MAX_BYTES", () => {
    const pcm = tonePcm16k(165, 300, 0.2);
    const mp3 = encodePcmToMp3(pcm);
    expect(mp3Magic(mp3)).toBe(true);
    expect(mp3.byteLength).toBeLessThanOrEqual(FULL_PASS_MP3_MAX_BYTES);
  }, 20_000);

  it("rejects empty PCM input when encoding MP3", () => {
    expect(() => encodePcmToMp3(new Int16Array(0))).toThrow();
  });

  it("mixes multi-channel Float32 audio to mono", () => {
    const c0 = new Float32Array([0.8, -0.4]);
    const c1 = new Float32Array([-0.2, -0.4]);
    const mono = mixChannelsToMono([c0, c1]);
    expect(mono[0]).toBeCloseTo(0.3, 5);
    expect(mono[1]).toBeCloseTo(-0.4, 5);
  });
});
