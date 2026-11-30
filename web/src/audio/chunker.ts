import {
  FULL_PASS_MAX_SECONDS,
  LIVE_CHUNK_MAX_SECONDS,
  WAV_SAMPLE_RATE_HZ,
} from "@mentioned/core/contract";

export const DEFAULT_LIVE_MIN_CHUNK_MS = 6_000;
export const DEFAULT_LIVE_TARGET_CHUNK_MS = 8_000;
export const DEFAULT_LIVE_HARD_CAP_MS = 12_000;
export const LIVE_CONTRACT_CAP_MS = LIVE_CHUNK_MAX_SECONDS * 1000;

export const DEFAULT_FULL_TARGET_SEGMENT_MS = 120_000;
export const DEFAULT_FULL_MAX_SEGMENT_MS = 165_000;
export const FULL_CONTRACT_CAP_MS = FULL_PASS_MAX_SECONDS * 1000;

const FULL_PARALLEL_SEGMENTS = 4;
const MIN_FULL_TARGET_SEGMENT_MS = 30_000;
/** Recordings up to this long are one segment: splitting them would save little. */
const SINGLE_FULL_SEGMENT_MS = 45_000;

/** Splits a recording into about four segments that transcribe side by side, without sending more of them for long ones. */
export function fullPassPlanFor(totalSamples: number): { targetMs: number; maxMs: number } {
  const totalMs = samplesToMs(totalSamples);
  const targetMs = Math.min(
    DEFAULT_FULL_TARGET_SEGMENT_MS,
    Math.max(MIN_FULL_TARGET_SEGMENT_MS, Math.ceil(totalMs / FULL_PARALLEL_SEGMENTS)),
  );
  const maxMs = Math.min(DEFAULT_FULL_MAX_SEGMENT_MS, Math.round(targetMs * 1.375));
  return { targetMs, maxMs: Math.max(maxMs, SINGLE_FULL_SEGMENT_MS) };
}

const FRAME_MS = 20;
const SAMPLES_PER_FRAME = (WAV_SAMPLE_RATE_HZ * FRAME_MS) / 1000; // 320 samples
const PAUSE_RMS_THRESHOLD = 0.012;
const PAUSE_MIN_FRAMES = 12; // 240 ms pause
const SOFT_PAUSE_MIN_FRAMES = 5; // 100 ms dip after soft target
// Tuned to keep quiet speech (including -30 dB distant phone/room speech) while skipping faint noise floors.
const SILENCE_PEAK_THRESHOLD = 0.003;
const SILENCE_RMS_THRESHOLD = 0.0008;
const SILENCE_ACTIVE_FRAME_RMS = 0.0015;

export interface LiveChunkData {
  index: number;
  startSample: number;
  endSample: number;
  startMs: number;
  endMs: number;
  samples: Int16Array;
  silent: boolean;
}

export interface LiveChunkerOptions {
  minChunkMs?: number;
  targetChunkMs?: number;
  maxChunkMs?: number;
}

export function msToSamples(ms: number): number {
  return Math.round((ms * WAV_SAMPLE_RATE_HZ) / 1000);
}

export function samplesToMs(samples: number): number {
  return Math.round((samples * 1000) / WAV_SAMPLE_RATE_HZ);
}

export function computePcmStats(samples: Int16Array): { rms: number; peak: number; activeFrameRatio: number } {
  if (samples.length === 0) return { rms: 0, peak: 0, activeFrameRatio: 0 };

  let sumSq = 0;
  let peak = 0;
  let frameSq = 0;
  let frameCount = 0;
  let activeFrames = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const norm = (samples[i] ?? 0) / 32_768;
    const abs = Math.abs(norm);
    if (abs > peak) peak = abs;
    const sq = norm * norm;
    sumSq += sq;
    frameSq += sq;

    if ((i + 1) % SAMPLES_PER_FRAME === 0) {
      const frameRms = Math.sqrt(frameSq / SAMPLES_PER_FRAME);
      if (frameRms >= SILENCE_ACTIVE_FRAME_RMS) activeFrames += 1;
      frameCount += 1;
      frameSq = 0;
    }
  }

  const remainder = samples.length % SAMPLES_PER_FRAME;
  if (remainder > 0) {
    const frameRms = Math.sqrt(frameSq / remainder);
    if (frameRms >= SILENCE_ACTIVE_FRAME_RMS) activeFrames += 1;
    frameCount += 1;
  }

  return {
    rms: Math.sqrt(sumSq / samples.length),
    peak,
    activeFrameRatio: frameCount > 0 ? activeFrames / frameCount : 0,
  };
}

/** Returns true when a 16 kHz PCM chunk contains no meaningful speech energy. */
export function isSilentPcm(samples: Int16Array): boolean {
  if (samples.length === 0) return true;
  const stats = computePcmStats(samples);
  if (stats.peak < SILENCE_PEAK_THRESHOLD) return true;
  return stats.rms < SILENCE_RMS_THRESHOLD && stats.activeFrameRatio < 0.02;
}

/**
 * Splits incoming 16 kHz mono PCM into ~6-8s live chunks cut at pauses when available,
 * never exceeding the contract's 15s limit and never losing or duplicating a single sample.
 */
export class LiveChunker {
  private readonly minSamples: number;
  private readonly targetSamples: number;
  private readonly maxSamples: number;

  private pending: Int16Array;
  private pendingLength = 0;
  private chunkStartSample = 0;
  private nextIndex = 0;
  private consecutivePauseFrames = 0;
  private scanOffset = 0;

  constructor(options?: LiveChunkerOptions) {
    const maxMs = Math.min(options?.maxChunkMs ?? DEFAULT_LIVE_HARD_CAP_MS, LIVE_CONTRACT_CAP_MS);
    const targetMs = Math.min(options?.targetChunkMs ?? DEFAULT_LIVE_TARGET_CHUNK_MS, maxMs);
    const minMs = Math.min(options?.minChunkMs ?? DEFAULT_LIVE_MIN_CHUNK_MS, targetMs);

    this.minSamples = Math.max(SAMPLES_PER_FRAME, msToSamples(minMs));
    this.targetSamples = Math.max(this.minSamples, msToSamples(targetMs));
    this.maxSamples = Math.max(this.targetSamples, msToSamples(maxMs));
    this.pending = new Int16Array(this.maxSamples + WAV_SAMPLE_RATE_HZ);
  }

  push(samples: Int16Array): LiveChunkData[] {
    if (samples.length === 0) return [];
    const needed = this.pendingLength + samples.length;
    if (needed > this.pending.length) {
      const next = new Int16Array(Math.max(needed, this.pending.length * 2));
      next.set(this.pending.subarray(0, this.pendingLength));
      this.pending = next;
    }
    this.pending.set(samples, this.pendingLength);
    this.pendingLength = needed;

    const emitted: LiveChunkData[] = [];
    while (this.pendingLength >= this.minSamples) {
      const cutSample = this.findCutPoint();
      if (cutSample === null) break;
      emitted.push(this.sliceChunk(cutSample));
    }
    return emitted;
  }

  flush(): LiveChunkData[] {
    const emitted: LiveChunkData[] = [];
    while (this.pendingLength >= this.minSamples) {
      const cutSample = this.findCutPoint();
      if (cutSample !== null) {
        emitted.push(this.sliceChunk(cutSample));
      } else {
        break;
      }
    }
    if (this.pendingLength > 0) {
      emitted.push(this.sliceChunk(this.pendingLength));
    }
    return emitted;
  }

  private findCutPoint(): number | null {
    while (this.scanOffset + SAMPLES_PER_FRAME <= this.pendingLength) {
      const frameEnd = this.scanOffset + SAMPLES_PER_FRAME;
      let sumSq = 0;
      for (let i = this.scanOffset; i < frameEnd; i += 1) {
        const norm = (this.pending[i] ?? 0) / 32_768;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / SAMPLES_PER_FRAME);
      this.consecutivePauseFrames = rms < PAUSE_RMS_THRESHOLD ? this.consecutivePauseFrames + 1 : 0;
      this.scanOffset = frameEnd;

      if (
        this.scanOffset >= this.minSamples &&
        this.consecutivePauseFrames >= PAUSE_MIN_FRAMES
      ) {
        return this.scanOffset;
      }
      if (
        this.scanOffset >= this.targetSamples &&
        this.consecutivePauseFrames >= SOFT_PAUSE_MIN_FRAMES
      ) {
        return this.scanOffset;
      }
      if (this.scanOffset >= this.maxSamples) {
        return this.maxSamples;
      }
    }

    if (this.pendingLength >= this.maxSamples) {
      return this.maxSamples;
    }
    return null;
  }

  private sliceChunk(sampleCount: number): LiveChunkData {
    const count = Math.min(sampleCount, this.pendingLength);
    const slice = this.pending.slice(0, count);
    const remaining = this.pendingLength - count;
    if (remaining > 0) {
      this.pending.copyWithin(0, count, this.pendingLength);
    }
    this.pendingLength = remaining;
    this.scanOffset = 0;
    this.consecutivePauseFrames = 0;

    const startSample = this.chunkStartSample;
    const endSample = startSample + count;
    this.chunkStartSample = endSample;

    const chunk: LiveChunkData = {
      index: this.nextIndex,
      startSample,
      endSample,
      startMs: samplesToMs(startSample),
      endMs: samplesToMs(endSample),
      samples: slice,
      silent: isSilentPcm(slice),
    };
    this.nextIndex += 1;
    return chunk;
  }
}

export interface FullPassSegmentSpan {
  segmentIndex: number;
  startSample: number;
  endSample: number;
  startMs: number;
  endMs: number;
}

/**
 * Plans sample-exact full-pass segment boundaries cut at pauses near the target duration,
 * strictly within the contract's 180s full-pass cap.
 */
export function planFullPassSegments(
  totalSamples: number,
  readWindow: (startSample: number, endSample: number) => Int16Array,
  options?: { targetMs?: number; maxMs?: number },
): FullPassSegmentSpan[] {
  if (totalSamples <= 0) return [];

  const maxMs = Math.min(options?.maxMs ?? DEFAULT_FULL_MAX_SEGMENT_MS, FULL_CONTRACT_CAP_MS);
  const targetMs = Math.min(options?.targetMs ?? DEFAULT_FULL_TARGET_SEGMENT_MS, maxMs);
  const targetSamples = Math.max(SAMPLES_PER_FRAME, msToSamples(targetMs));
  const maxSamples = Math.max(targetSamples, msToSamples(maxMs));
  const searchBeforeTarget = msToSamples(Math.min(20_000, targetMs / 4));

  const spans: FullPassSegmentSpan[] = [];
  let start = 0;
  let segmentIndex = 0;

  while (start < totalSamples) {
    const remaining = totalSamples - start;
    if (remaining <= maxSamples) {
      spans.push({
        segmentIndex,
        startSample: start,
        endSample: totalSamples,
        startMs: samplesToMs(start),
        endMs: samplesToMs(totalSamples),
      });
      break;
    }

    const searchStart = start + Math.max(SAMPLES_PER_FRAME, targetSamples - searchBeforeTarget);
    const searchEnd = Math.min(totalSamples, start + maxSamples);
    const window = readWindow(searchStart, searchEnd);
    const cutOffset = findBestPauseOffset(window);
    const end = Math.min(totalSamples, searchStart + cutOffset);
    const safeEnd = end > start ? end : Math.min(totalSamples, start + maxSamples);

    spans.push({
      segmentIndex,
      startSample: start,
      endSample: safeEnd,
      startMs: samplesToMs(start),
      endMs: samplesToMs(safeEnd),
    });

    start = safeEnd;
    segmentIndex += 1;
  }

  return spans;
}

function findBestPauseOffset(window: Int16Array): number {
  if (window.length < SAMPLES_PER_FRAME) return window.length;

  let quietestEnd = window.length;
  let quietestRms = Number.POSITIVE_INFINITY;
  let pauseRun = 0;
  let bestPauseEnd = -1;
  let bestPauseRun = 0;

  for (let offset = 0; offset + SAMPLES_PER_FRAME <= window.length; offset += SAMPLES_PER_FRAME) {
    let sumSq = 0;
    for (let i = offset; i < offset + SAMPLES_PER_FRAME; i += 1) {
      const norm = (window[i] ?? 0) / 32_768;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / SAMPLES_PER_FRAME);
    const frameEnd = offset + SAMPLES_PER_FRAME;

    if (rms < quietestRms) {
      quietestRms = rms;
      quietestEnd = frameEnd;
    }

    if (rms < PAUSE_RMS_THRESHOLD) {
      pauseRun += 1;
      if (pauseRun >= PAUSE_MIN_FRAMES && pauseRun >= bestPauseRun) {
        bestPauseRun = pauseRun;
        bestPauseEnd = frameEnd - Math.floor((pauseRun * SAMPLES_PER_FRAME) / 2);
      }
    } else {
      pauseRun = 0;
    }
  }

  return bestPauseEnd > 0 ? bestPauseEnd : quietestEnd;
}
