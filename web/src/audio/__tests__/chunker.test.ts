import {
  FULL_PASS_MAX_SECONDS,
  LIVE_CHUNK_MAX_SECONDS,
  WAV_SAMPLE_RATE_HZ,
} from "@mentioned/core/contract";
import { describe, expect, it } from "vitest";
import { fullPassPlanFor, isSilentPcm, LiveChunker, msToSamples, planFullPassSegments, samplesToMs } from "../chunker";

function speechBurst(seconds: number, amplitude = 0.25): Int16Array {
  const len = Math.round(seconds * WAV_SAMPLE_RATE_HZ);
  const out = new Int16Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = Math.round(Math.sin((2 * Math.PI * 300 * i) / WAV_SAMPLE_RATE_HZ) * amplitude * 32_767);
  }
  return out;
}

function silenceSamples(seconds: number): Int16Array {
  return new Int16Array(Math.round(seconds * WAV_SAMPLE_RATE_HZ));
}

function concatInt16(parts: Int16Array[]): Int16Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Int16Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe("LiveChunker and full-pass segmentation", () => {
  it("cuts at pauses between 6s and 8s and reassembles sample-exact with short tail on flush", () => {
    const timeline = concatInt16([
      speechBurst(6.2),
      silenceSamples(0.4),
      speechBurst(6.4),
      silenceSamples(0.4),
      speechBurst(2.1),
    ]);

    const chunker = new LiveChunker();
    const emitted = [];
    for (let i = 0; i < timeline.length; i += 1600) {
      emitted.push(...chunker.push(timeline.subarray(i, Math.min(timeline.length, i + 1600))));
    }
    emitted.push(...chunker.flush());

    expect(emitted.length).toBe(3);
    expect(emitted[0]!.endMs - emitted[0]!.startMs).toBeGreaterThanOrEqual(6_000);
    expect(emitted[0]!.endMs - emitted[0]!.startMs).toBeLessThanOrEqual(7_000);
    expect(emitted[1]!.endMs - emitted[1]!.startMs).toBeGreaterThanOrEqual(6_000);
    expect(emitted[1]!.endMs - emitted[1]!.startMs).toBeLessThanOrEqual(7_000);
    // 160ms trailing pause remainder + 2100ms speech
    expect(emitted[2]!.endMs - emitted[2]!.startMs).toBe(2_260);

    // Verify zero lost or duplicated samples across boundaries
    let prevEnd = 0;
    for (const chunk of emitted) {
      expect(chunk.startSample).toBe(prevEnd);
      prevEnd = chunk.endSample;
      expect(chunk.endMs - chunk.startMs).toBeLessThanOrEqual(LIVE_CHUNK_MAX_SECONDS * 1000);
    }
    const reassembled = concatInt16(emitted.map((c) => c.samples));
    expect(reassembled.length).toBe(timeline.length);
    let mismatches = 0;
    for (let i = 0; i < timeline.length; i += 1) {
      if (reassembled[i] !== timeline[i]) mismatches += 1;
    }
    expect(mismatches).toBe(0);
  });

  it("enforces hard cap strictly below contract 15s limit on continuous speech", () => {
    const continuous = speechBurst(26);
    const chunker = new LiveChunker();
    const emitted = [...chunker.push(continuous), ...chunker.flush()];

    expect(emitted.length).toBe(3);
    for (const chunk of emitted) {
      expect(chunk.endMs - chunk.startMs).toBeLessThanOrEqual(LIVE_CHUNK_MAX_SECONDS * 1000);
    }
    expect(concatInt16(emitted.map((c) => c.samples)).length).toBe(continuous.length);
  });

  it("marks silent chunks as silent without discarding them from sample timeline", () => {
    const silent = silenceSamples(7);
    const loud = speechBurst(7);
    const chunker = new LiveChunker();
    const emitted = [...chunker.push(silent), ...chunker.push(loud), ...chunker.flush()];

    expect(emitted.length).toBeGreaterThanOrEqual(2);
    expect(isSilentPcm(silent)).toBe(true);
    expect(isSilentPcm(loud)).toBe(false);
    expect(emitted[0]!.silent).toBe(true);
    expect(emitted[1]!.silent).toBe(false);
    expect(emitted.reduce((sum, c) => sum + c.samples.length, 0)).toBe(silent.length + loud.length);
  });

  it("keeps quiet speech attenuated by 30 dB while skipping a faint noise floor", () => {
    const atten30dB = Math.pow(10, -30 / 20); // ~0.03162
    const quietSpeech = speechBurst(6, 0.35 * atten30dB); // peak ~0.011, rms ~0.0078
    expect(isSilentPcm(quietSpeech)).toBe(false);

    const len = 6 * WAV_SAMPLE_RATE_HZ;
    const faintNoise = new Int16Array(len);
    for (let i = 0; i < len; i += 1) {
      faintNoise[i] = Math.round(Math.sin(i * 1.7) * 0.0012 * 32_767);
    }
    expect(isSilentPcm(faintNoise)).toBe(true);
  });

  it("plans full-pass segments cut at pauses and within the 180s contract limit", () => {
    // 250s total with a clear pause at 115s..116s
    const part1 = speechBurst(115, 0.2);
    const pause = silenceSamples(1);
    const part2 = speechBurst(134, 0.2);
    const full = concatInt16([part1, pause, part2]);

    const spans = planFullPassSegments(full.length, (start, end) => full.subarray(start, end));
    expect(spans.length).toBe(2);
    expect(spans[0]!.startSample).toBe(0);
    expect(spans[0]!.endSample).toBeGreaterThanOrEqual(msToSamples(114_500));
    expect(spans[0]!.endSample).toBeLessThanOrEqual(msToSamples(116_500));
    expect(spans[1]!.startSample).toBe(spans[0]!.endSample);
    expect(spans[1]!.endSample).toBe(full.length);

    for (const span of spans) {
      expect(samplesToMs(span.endSample - span.startSample)).toBeLessThanOrEqual(
        FULL_PASS_MAX_SECONDS * 1000,
      );
    }
  });
});

describe("fullPassPlanFor", () => {
  const spansFor = (seconds: number) => {
    const total = msToSamples(seconds * 1000);
    return planFullPassSegments(total, (start, end) => new Int16Array(end - start), fullPassPlanFor(total));
  };

  it("keeps a short recording whole and splits a longer one so the parts run side by side", () => {
    expect(spansFor(20)).toHaveLength(1);
    expect(spansFor(45)).toHaveLength(1);
    expect(spansFor(107).length).toBeGreaterThanOrEqual(3);
    expect(spansFor(240).length).toBeLessThanOrEqual(6);
  });

  it("covers every sample once, with no gap or overlap, and never exceeds the contract cap", () => {
    for (const seconds of [46, 107, 240, 480, 1_500]) {
      const spans = spansFor(seconds);
      expect(spans[0]!.startSample).toBe(0);
      expect(spans.at(-1)!.endSample).toBe(msToSamples(seconds * 1000));
      for (let i = 1; i < spans.length; i += 1) {
        expect(spans[i]!.startSample).toBe(spans[i - 1]!.endSample);
      }
      for (const span of spans) expect(span.endMs - span.startMs).toBeLessThanOrEqual(180_000);
    }
  });
});
