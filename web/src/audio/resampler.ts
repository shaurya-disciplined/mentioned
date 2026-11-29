import { WAV_SAMPLE_RATE_HZ } from "@mentioned/core/contract";
import { float32ToInt16Sample, mixChannelsToMono } from "./wav";

const DEFAULT_HALF_TAPS = 32;

/**
 * Stateful Blackman-windowed sinc FIR resampler.
 * Preserves filter history and fractional phase across arbitrary block boundaries.
 */
export class StreamingResampler {
  readonly inputRate: number;
  readonly outputRate: number;
  private readonly step: number;
  private readonly cutoff: number;
  private readonly halfTaps: number;

  private buffer: Float32Array;
  private filled: number;
  private pos: number;
  private totalInputSamples = 0;
  private emittedInputSamples = 0;
  private flushed = false;

  constructor(inputRate: number, outputRate: number = WAV_SAMPLE_RATE_HZ) {
    if (!Number.isFinite(inputRate) || inputRate <= 0) {
      throw new RangeError("inputRate must be a positive finite number");
    }
    if (!Number.isFinite(outputRate) || outputRate <= 0) {
      throw new RangeError("outputRate must be a positive finite number");
    }
    this.inputRate = inputRate;
    this.outputRate = outputRate;
    this.step = inputRate / outputRate;
    this.halfTaps = DEFAULT_HALF_TAPS;
    // Cutoff placed below output Nyquist so transition band reaches strong stopband attenuation by Nyquist.
    this.cutoff = inputRate > outputRate ? Math.min(0.45, (0.375 * outputRate) / inputRate) : 0.45;

    this.buffer = new Float32Array(this.halfTaps * 2 + 4096);
    this.filled = this.halfTaps;
    this.pos = this.halfTaps;
  }

  process(input: Float32Array): Int16Array {
    if (this.flushed) {
      throw new Error("Cannot process samples after flush()");
    }
    if (input.length === 0) return new Int16Array(0);

    if (this.inputRate === this.outputRate) {
      this.totalInputSamples += input.length;
      this.emittedInputSamples += input.length;
      const direct = new Int16Array(input.length);
      for (let i = 0; i < input.length; i += 1) {
        direct[i] = float32ToInt16Sample(input[i] ?? 0);
      }
      return direct;
    }

    this.totalInputSamples += input.length;
    this.appendSamples(input);

    const maxPos = this.filled - this.halfTaps - 1;
    if (this.pos > maxPos) {
      return new Int16Array(0);
    }

    const estimatedCount = Math.floor((maxPos - this.pos) / this.step) + 1;
    const out = new Int16Array(Math.max(0, estimatedCount));
    let written = 0;

    while (this.pos <= maxPos && this.emittedInputSamples < this.totalInputSamples) {
      out[written] = float32ToInt16Sample(this.interpolateAt(this.pos));
      written += 1;
      this.pos += this.step;
      this.emittedInputSamples += this.step;
    }

    this.compact();
    return written === out.length ? out : out.subarray(0, written);
  }

  flush(): Int16Array {
    if (this.flushed) return new Int16Array(0);
    this.flushed = true;

    if (this.inputRate === this.outputRate || this.totalInputSamples === 0) {
      return new Int16Array(0);
    }

    const tail = new Float32Array(this.halfTaps + 2);
    this.appendSamples(tail);

    const maxPos = this.filled - this.halfTaps - 1;
    const outList: number[] = [];
    while (this.pos <= maxPos && this.emittedInputSamples < this.totalInputSamples - 1e-6) {
      outList.push(float32ToInt16Sample(this.interpolateAt(this.pos)));
      this.pos += this.step;
      this.emittedInputSamples += this.step;
    }

    return Int16Array.from(outList);
  }

  private appendSamples(samples: Float32Array): void {
    const needed = this.filled + samples.length;
    if (needed > this.buffer.length) {
      const nextCap = Math.max(needed, this.buffer.length * 2);
      const next = new Float32Array(nextCap);
      next.set(this.buffer.subarray(0, this.filled));
      this.buffer = next;
    }
    this.buffer.set(samples, this.filled);
    this.filled += samples.length;
  }

  private compact(): void {
    const keepFrom = Math.max(0, Math.floor(this.pos) - this.halfTaps);
    if (keepFrom <= 0) return;
    const remaining = this.filled - keepFrom;
    this.buffer.copyWithin(0, keepFrom, this.filled);
    this.filled = remaining;
    this.pos -= keepFrom;
  }

  private interpolateAt(position: number): number {
    const center = Math.floor(position);
    const start = center - this.halfTaps;
    const end = center + this.halfTaps;
    const span = this.halfTaps * 2;
    const twoFc = 2 * this.cutoff;

    let acc = 0;
    let weightSum = 0;

    for (let idx = start; idx <= end; idx += 1) {
      const delta = idx - position;
      let sincVal: number;
      if (Math.abs(delta) < 1e-8) {
        sincVal = twoFc;
      } else {
        const piDelta = Math.PI * delta;
        sincVal = Math.sin(2 * Math.PI * this.cutoff * delta) / piDelta;
      }
      const u = (delta + this.halfTaps) / span;
      const win =
        u >= 0 && u <= 1
          ? 0.42 - 0.5 * Math.cos(2 * Math.PI * u) + 0.08 * Math.cos(4 * Math.PI * u)
          : 0;
      const weight = sincVal * win;
      acc += (this.buffer[idx] ?? 0) * weight;
      weightSum += weight;
    }

    return weightSum === 0 ? 0 : acc / weightSum;
  }
}

/** Resamples multi-channel Float32 PCM at `inputRate` into 16 kHz mono Int16 PCM in bounded blocks. */
export function resampleChannelsTo16kMono(
  channels: readonly Float32Array[],
  inputRate: number,
  blockSize = 16_384,
): Int16Array {
  const mono = mixChannelsToMono(channels);
  if (mono.length === 0) return new Int16Array(0);
  const resampler = new StreamingResampler(inputRate, WAV_SAMPLE_RATE_HZ);
  const pieces: Int16Array[] = [];
  let total = 0;

  for (let offset = 0; offset < mono.length; offset += blockSize) {
    const chunk = mono.subarray(offset, Math.min(mono.length, offset + blockSize));
    const resampled = resampler.process(chunk);
    if (resampled.length > 0) {
      pieces.push(resampled);
      total += resampled.length;
    }
  }

  const tail = resampler.flush();
  if (tail.length > 0) {
    pieces.push(tail);
    total += tail.length;
  }

  const combined = new Int16Array(total);
  let writeOffset = 0;
  for (const piece of pieces) {
    combined.set(piece, writeOffset);
    writeOffset += piece.length;
  }
  return combined;
}
