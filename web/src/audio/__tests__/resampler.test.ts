import { describe, expect, it } from "vitest";
import { resampleChannelsTo16kMono, StreamingResampler } from "../resampler";

function makeSine(sampleRate: number, seconds: number, freqHz: number, amplitude = 0.5): Float32Array {
  const length = Math.round(sampleRate * seconds);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude;
  }
  return out;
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

function goertzelMagnitude(samples: Int16Array, sampleRate: number, targetFreqHz: number): number {
  const omega = (2 * Math.PI * targetFreqHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = (samples[i] ?? 0) / 32_768;
    const q0 = coeff * q1 - q2 + x;
    q2 = q1;
    q1 = q0;
  }
  const real = q1 - q2 * Math.cos(omega);
  const imag = q2 * Math.sin(omega);
  return (2 * Math.sqrt(real * real + imag * imag)) / samples.length;
}

describe("StreamingResampler", () => {
  it("produces identical output across arbitrary block boundaries vs single-shot", () => {
    const input = makeSine(48_000, 1.0, 440, 0.4);

    const single = new StreamingResampler(48_000, 16_000);
    const refOut = concatInt16([single.process(input), single.flush()]);

    const chunked = new StreamingResampler(48_000, 16_000);
    const parts: Int16Array[] = [];
    const blockSizes = [128, 113, 37, 512, 1024, 97];
    let offset = 0;
    let b = 0;
    while (offset < input.length) {
      const size = blockSizes[b % blockSizes.length]!;
      parts.push(chunked.process(input.subarray(offset, Math.min(input.length, offset + size))));
      offset += size;
      b += 1;
    }
    parts.push(chunked.flush());
    const streamedOut = concatInt16(parts);

    expect(streamedOut.length).toBe(16_000);
    expect(streamedOut.length).toBe(refOut.length);
    let mismatches = 0;
    for (let i = 0; i < refOut.length; i += 1) {
      if (streamedOut[i] !== refOut[i]) mismatches += 1;
    }
    expect(mismatches).toBe(0);
  });

  it("handles 44.1 kHz to 16 kHz across 128-sample AudioWorklet blocks without clicks", () => {
    const input = makeSine(44_100, 0.5, 500, 0.5);
    const resampler = new StreamingResampler(44_100, 16_000);
    const parts: Int16Array[] = [];
    for (let i = 0; i < input.length; i += 128) {
      parts.push(resampler.process(input.subarray(i, Math.min(input.length, i + 128))));
    }
    parts.push(resampler.flush());
    const out = concatInt16(parts);

    expect(out.length).toBe(8_000);
    const mag500 = goertzelMagnitude(out.subarray(400, 7600), 16_000, 500);
    expect(mag500).toBeGreaterThan(0.45);
    expect(mag500).toBeLessThan(0.55);
  });

  it("preserves DC unity gain across fractional offsets", () => {
    const dc = new Float32Array(4_410).fill(0.5);
    const resampler = new StreamingResampler(44_100, 16_000);
    const out = concatInt16([resampler.process(dc), resampler.flush()]);
    const expected = Math.round(0.5 * 32_767);
    for (let i = 32; i < out.length - 32; i += 1) {
      expect(Math.abs((out[i] ?? 0) - expected)).toBeLessThanOrEqual(2);
    }
  });

  it("attenuates above-Nyquist frequencies with its low-pass filter before downsampling", () => {
    // 14 kHz tone at 48 kHz would alias to 2 kHz without low-pass filtering
    const highFreq = makeSine(48_000, 0.5, 14_000, 0.8);
    const out = resampleChannelsTo16kMono([highFreq], 48_000);
    const aliasedMag = goertzelMagnitude(out.subarray(400, out.length - 400), 16_000, 2_000);
    expect(aliasedMag).toBeLessThan(0.005);
  });

  it("passes through 16 kHz audio sample-for-sample and mixes stereo to mono", () => {
    const left = new Float32Array([0.5, -0.5, 0.25, -0.25]);
    const right = new Float32Array([0.5, 0.5, -0.25, -0.25]);
    const mono = resampleChannelsTo16kMono([left, right], 16_000);
    expect(Array.from(mono)).toEqual([
      Math.round(0.5 * 32_767),
      0,
      0,
      Math.round(-0.25 * 32_768),
    ]);
  });
});
