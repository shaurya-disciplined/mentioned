import {
  apiError,
  encodeBase64,
  FULL_PASS_MP3_MAX_BYTES,
  LIVE_CHUNK_MAX_BYTES,
  mp3Magic,
  VISIT_MAX_MS,
  WAV_SAMPLE_RATE_HZ,
  wavMagic,
} from "@mentioned/core/contract";
import { createStoreId, type AudioRecord, type HealthStore, type Language } from "@mentioned/core/store";
import { createApiClient, type ApiClient } from "../api/client";
import captureWorkletUrl from "./capture-worklet?worker&url";
import {
  LiveChunker,
  msToSamples,
  fullPassPlanFor,
  planFullPassSegments,
  type LiveChunkData,
  type LiveChunkerOptions,
} from "./chunker";
import { createAudioError, isAbortError, mapGetUserMediaError } from "./errors";
import { buildSttHints } from "./hints";
import { MP3_ENCODER_KBPS } from "./mp3-encoder";
import { createMp3WorkerClient, type Mp3EncodeFn, type Mp3WorkerHandle } from "./mp3-worker-client";
import { BoundedQueue, runWithRetry, type RetryPolicy } from "./queue";
import { listRecoverableRecordings as listSavedRecordings, RecordingBuffer } from "./recording-store";
import { resampleChannelsTo16kMono, StreamingResampler } from "./resampler";
import { assembleFullTranscript, assembleLiveTranscript, spanHasLiveActivity } from "./transcript";
import type {
  AppliedTrackSettings,
  AudioControllerState,
  AudioPipelineError,
  CaptureMode,
  FullPassResult,
  LiveChunkEntry,
  RecoverableRecordingSummary,
  StartRecordingOptions,
  UploadTranscribeOptions,
} from "./types";
import { encodeWav16kMono } from "./wav";

export const UPLOAD_MAX_FILE_BYTES = 100 * 1024 * 1024;
const ELAPSED_TICK_MS = 200;
const WORKLET_STOP_FLUSH_WAIT_MS = 500;

const SUPPORTED_UPLOAD_EXTENSIONS = new Set([
  "m4a",
  "mp4",
  "aac",
  "mp3",
  "mpeg",
  "wav",
  "wave",
  "webm",
  "ogg",
  "oga",
  "opus",
  "flac",
]);

const REJECTED_MIME_PREFIXES = ["image/", "text/", "font/"];
const REJECTED_MIMES = new Set(["application/pdf", "application/json", "application/zip"]);

export interface CaptureWorkletPortLike {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent<{ type?: string; buffer?: ArrayBuffer }>) => void) | null;
}

export interface CaptureWorkletNodeLike {
  port: CaptureWorkletPortLike;
  connect(destination: AudioNode): void;
  disconnect(): void;
}

export interface CaptureDependencies {
  isSecureContext?: () => boolean;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createAudioContext?: () => AudioContext;
  createWorkletNode?: (context: AudioContext, name: string) => CaptureWorkletNodeLike;
  workletUrl?: string;
}

export interface AudioControllerOptions {
  api?: ApiClient;
  store?: HealthStore;
  language?: Language;
  mode?: CaptureMode;
  liveChunking?: LiveChunkerOptions;
  retryPolicy?: Partial<RetryPolicy>;
  maxConcurrency?: number;
  mp3Encode?: Mp3EncodeFn;
  now?: () => number;
  captureDeps?: CaptureDependencies;
}

export interface RecoverRecordingOptions {
  /** Send chunks that were still waiting when the screen was left. A chunk that already failed stays failed. */
  resumePending?: boolean;
}

export interface AudioController {
  getState(): AudioControllerState;
  subscribe(listener: () => void): () => void;
  start(options?: StartRecordingOptions): Promise<boolean>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<FullPassResult | null>;
  cancel(): Promise<void>;
  /** Releases hardware, workers, timers, and network while flushing recorded audio to storage without deleting it. */
  teardown(): Promise<void>;
  retryLiveChunk(chunkIndex: number): Promise<void>;
  retryFailedLiveChunks(): Promise<void>;
  retryFullPass(): Promise<FullPassResult | null>;
  runFullPass(): Promise<FullPassResult | null>;
  listRecoverableRecordings(
    ownerId?: string,
    ownerKind?: AudioRecord["ownerKind"],
  ): Promise<RecoverableRecordingSummary[]>;
  recoverRecording(recordingId: string, options?: RecoverRecordingOptions): Promise<boolean>;
  transcribeUpload(file: Blob & { name?: string }, options?: UploadTranscribeOptions): Promise<FullPassResult | null>;
  dispose(): void;
}

function initialState(mode: CaptureMode): AudioControllerState {
  return {
    status: "idle",
    mode,
    recordingId: null,
    elapsedMs: 0,
    level: 0,
    peakLevel: 0,
    appliedTrackSettings: null,
    liveChunks: [],
    liveTranscript: "",
    livePendingCount: 0,
    liveFailedCount: 0,
    fullPassStatus: "idle",
    fullPassProgress: { completed: 0, total: 0 },
    fullPassResult: null,
    hasRecordedAudio: false,
    maxDurationReached: false,
    error: null,
  };
}

function fileExtension(name: string | undefined): string | null {
  if (!name) return null;
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return null;
  return name.slice(dot + 1).toLowerCase();
}

function isSupportedUploadType(file: Blob & { name?: string }): boolean {
  const mime = (file.type || "").toLowerCase().split(";")[0]?.trim() ?? "";
  if (mime) {
    if (REJECTED_MIMES.has(mime) || REJECTED_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
      return false;
    }
    if (mime.startsWith("audio/") || mime === "video/webm" || mime === "video/mp4") {
      return true;
    }
  }
  const ext = fileExtension(file.name);
  if (ext && SUPPORTED_UPLOAD_EXTENSIONS.has(ext)) {
    return true;
  }
  return !mime && ext === null;
}

function computeBlockLevel(samples: Float32Array): { rms: number; peak: number } {
  if (samples.length === 0) return { rms: 0, peak: 0 };
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i] ?? 0);
    if (abs > peak) peak = abs;
    sumSq += abs * abs;
  }
  const rms = Math.min(1, Math.sqrt(sumSq / samples.length));
  return { rms, peak: Math.min(1, peak) };
}

function readTrackSettings(track: MediaStreamTrack): AppliedTrackSettings {
  const s = typeof track.getSettings === "function" ? track.getSettings() : {};
  return {
    ...(s.echoCancellation !== undefined ? { echoCancellation: s.echoCancellation } : {}),
    ...(s.noiseSuppression !== undefined ? { noiseSuppression: s.noiseSuppression } : {}),
    ...(s.autoGainControl !== undefined ? { autoGainControl: s.autoGainControl } : {}),
    ...(s.sampleRate !== undefined ? { sampleRate: s.sampleRate } : {}),
    ...(s.channelCount !== undefined ? { channelCount: s.channelCount } : {}),
  };
}

function constraintsForMode(mode: CaptureMode): MediaTrackConstraints {
  if (mode === "tell") {
    return {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    };
  }
  return {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
}

/** Full-pass segments sent at the same time. */
const FULL_PASS_CONCURRENCY = 4;

export function createAudioController(options: AudioControllerOptions = {}): AudioController {
  const api = options.api ?? createApiClient();
  const store = options.store;
  const defaultLanguage: Language = options.language ?? "en";
  const defaultMode: CaptureMode = options.mode ?? "visit";
  const maxConcurrency = Math.max(1, options.maxConcurrency ?? 2);
  const nowFn = options.now ?? (() => performance.now());
  const captureDeps = options.captureDeps ?? {};

  const listeners = new Set<() => void>();
  let state = initialState(defaultMode);
  let disposed = false;
  let sessionEpoch = 0;

  let activeLanguage: Language = defaultLanguage;
  let activeHints: string[] = buildSttHints();
  let enableFullPassOnStop = defaultMode !== "tell";

  let mediaStream: MediaStream | null = null;
  let audioTrack: MediaStreamTrack | null = null;
  let audioContext: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let workletNode: CaptureWorkletNodeLike | null = null;
  let silentGain: GainNode | null = null;
  let trackEndedHandler: (() => void) | null = null;
  let elapsedTimer: ReturnType<typeof setInterval> | null = null;

  let resampler: StreamingResampler | null = null;
  let chunker: LiveChunker | null = null;
  let recordingBuffer: RecordingBuffer | null = null;

  let accumulatedActiveMs = 0;
  let activeSegmentStartMs: number | null = null;

  let liveQueue = new BoundedQueue(maxConcurrency);
  let fullPassQueue = new BoundedQueue(maxConcurrency);
  let liveAbortController: AbortController | null = null;
  let fullPassAbortController: AbortController | null = null;
  let activeMp3Worker: Mp3WorkerHandle | null = null;

  const liveAudioByIndex = new Map<number, Uint8Array>();
  const liveChunkPromises = new Map<number, Promise<void>>();
  let workletFlushWaiter: (() => void) | null = null;

  let startPromise: Promise<boolean> | null = null;
  let stopPromise: Promise<FullPassResult | null> | null = null;
  let maxDurationTriggered = false;

  const notify = () => {
    for (const listener of Array.from(listeners)) {
      listener();
    }
  };

  const setState = (patch: Partial<AudioControllerState>) => {
    state = { ...state, ...patch };
    notify();
  };

  const computeElapsedMs = (): number => {
    const runningMs =
      activeSegmentStartMs !== null ? Math.max(0, nowFn() - activeSegmentStartMs) : 0;
    return Math.min(VISIT_MAX_MS, Math.round(accumulatedActiveMs + runningMs));
  };

  const refreshLiveAggregates = (chunks: LiveChunkEntry[]) => {
    const sorted = chunks.slice().sort((a, b) => a.index - b.index);
    const liveTranscript = assembleLiveTranscript(sorted);
    const livePendingCount = sorted.filter(
      (c) => c.status === "queued" || c.status === "sending",
    ).length;
    const liveFailedCount = sorted.filter((c) => c.status === "failed").length;
    recordingBuffer?.setLiveChunks(sorted);
    setState({
      liveChunks: sorted,
      liveTranscript,
      livePendingCount,
      liveFailedCount,
    });
  };

  const updateLiveChunk = (index: number, patch: Partial<LiveChunkEntry>) => {
    const next = state.liveChunks.map((chunk) =>
      chunk.index === index ? { ...chunk, ...patch } : chunk,
    );
    refreshLiveAggregates(next);
  };

  const releaseCaptureHardware = () => {
    if (elapsedTimer !== null) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
    if (audioTrack && trackEndedHandler) {
      audioTrack.removeEventListener("ended", trackEndedHandler);
    }
    trackEndedHandler = null;

    if (workletNode) {
      workletNode.port.onmessage = null;
      try {
        workletNode.disconnect();
      } catch {
        // Ignore already disconnected node.
      }
      workletNode = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // Ignore already disconnected node.
      }
      sourceNode = null;
    }
    if (silentGain) {
      try {
        silentGain.disconnect();
      } catch {
        // Ignore already disconnected node.
      }
      silentGain = null;
    }
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors.
        }
      }
      mediaStream = null;
      audioTrack = null;
    }
    if (audioContext) {
      const ctx = audioContext;
      audioContext = null;
      void ctx.close().catch(() => undefined);
    }
    setState({ level: 0, peakLevel: 0 });
  };

  const abortNetworkAndWorkers = () => {
    if (liveAbortController) {
      liveAbortController.abort();
      liveAbortController = null;
    }
    if (fullPassAbortController) {
      fullPassAbortController.abort();
      fullPassAbortController = null;
    }
    if (activeMp3Worker) {
      activeMp3Worker.terminate();
      activeMp3Worker = null;
    }
  };

  const dispatchLiveChunk = (chunk: LiveChunkData, epoch: number): Promise<void> => {
    if (chunk.silent) {
      const next = [
        ...state.liveChunks,
        {
          index: chunk.index,
          startMs: chunk.startMs,
          endMs: chunk.endMs,
          status: "skipped_silence" as const,
          text: "",
          attempts: 0,
        },
      ];
      refreshLiveAggregates(next);
      return Promise.resolve();
    }

    const wavBytes = encodeWav16kMono(chunk.samples);
    if (wavBytes.byteLength > LIVE_CHUNK_MAX_BYTES || !wavMagic(wavBytes)) {
      const next = [
        ...state.liveChunks,
        {
          index: chunk.index,
          startMs: chunk.startMs,
          endMs: chunk.endMs,
          status: "failed" as const,
          text: "",
          attempts: 0,
          error: apiError("too_large"),
        },
      ];
      refreshLiveAggregates(next);
      return Promise.resolve();
    }

    liveAudioByIndex.set(chunk.index, wavBytes);
    const entry: LiveChunkEntry = {
      index: chunk.index,
      startMs: chunk.startMs,
      endMs: chunk.endMs,
      status: "queued",
      text: "",
      attempts: 0,
    };
    refreshLiveAggregates([...state.liveChunks, entry]);

    const promise = sendLiveChunkWithAudio(chunk.index, wavBytes, epoch);
    liveChunkPromises.set(chunk.index, promise);
    return promise;
  };

  const sendLiveChunkWithAudio = async (
    chunkIndex: number,
    wavBytes: Uint8Array,
    epoch: number,
  ): Promise<void> => {
    const controller = liveAbortController;
    if (!controller || controller.signal.aborted || epoch !== sessionEpoch) return;

    const audioBase64 = encodeBase64(wavBytes);
    try {
      await liveQueue.run(async () => {
        if (controller.signal.aborted || epoch !== sessionEpoch) return;
        updateLiveChunk(chunkIndex, { status: "sending", error: undefined });

        const { result, attempts } = await runWithRetry(
          () =>
            api.liveStt(
              {
                language: activeLanguage,
                format: "wav",
                audioBase64,
                hints: activeHints,
              },
              { signal: controller.signal },
            ),
          {
            signal: controller.signal,
            policy: options.retryPolicy,
            onAttempt: (attempt) => {
              if (epoch === sessionEpoch) {
                updateLiveChunk(chunkIndex, { attempts: attempt });
              }
            },
          },
        );

        if (epoch !== sessionEpoch || controller.signal.aborted) return;

        if (result.ok) {
          liveAudioByIndex.delete(chunkIndex);
          updateLiveChunk(chunkIndex, {
            status: "done",
            text: result.data.text,
            attempts,
            error: undefined,
          });
        } else {
          updateLiveChunk(chunkIndex, {
            status: "failed",
            attempts,
            error: result.error,
          });
        }
      }, controller.signal);
    } catch (err) {
      if (isAbortError(err)) {
        return;
      }
      if (epoch === sessionEpoch) {
        updateLiveChunk(chunkIndex, {
          status: "failed",
          error: apiError("ai_busy"),
        });
      }
    } finally {
      liveChunkPromises.delete(chunkIndex);
      void recordingBuffer?.persistManifest();
    }
  };

  const ingestPcm16k = (samples: Int16Array, epoch: number): void => {
    if (samples.length === 0 || !recordingBuffer || !chunker || epoch !== sessionEpoch) return;
    const { accepted, capped } = recordingBuffer.append(samples);
    if (accepted.length > 0) {
      const emitted = chunker.push(accepted);
      for (const chunk of emitted) {
        void dispatchLiveChunk(chunk, epoch);
      }
      setState({
        hasRecordedAudio: recordingBuffer.getTotalSamples() > 0,
        elapsedMs: Math.max(computeElapsedMs(), recordingBuffer.getDurationMs()),
      });
    }
    if (capped && !maxDurationTriggered) {
      maxDurationTriggered = true;
      setState({ maxDurationReached: true });
      void stopInternal();
    }
  };

  const handleWorkletMessage = (
    event: MessageEvent<{ type?: string; buffer?: ArrayBuffer }>,
    epoch: number,
  ) => {
    if (epoch !== sessionEpoch || !resampler) return;
    if (event.data?.type === "flushed") {
      if (workletFlushWaiter) {
        const wake = workletFlushWaiter;
        workletFlushWaiter = null;
        wake();
      }
      return;
    }
    if (event.data?.type !== "pcm" || !(event.data.buffer instanceof ArrayBuffer)) return;

    const floatSamples = new Float32Array(event.data.buffer);
    const { rms, peak } = computeBlockLevel(floatSamples);
    if (state.status === "recording") {
      setState({ level: rms, peakLevel: peak });
    }
    const resampled = resampler.process(floatSamples);
    ingestPcm16k(resampled, epoch);
  };

  const handleDeviceLost = async (epoch: number) => {
    if (epoch !== sessionEpoch) return;
    if (state.status !== "recording" && state.status !== "paused") return;

    if (activeSegmentStartMs !== null) {
      accumulatedActiveMs += Math.max(0, nowFn() - activeSegmentStartMs);
      activeSegmentStartMs = null;
    }

    releaseCaptureHardware();

    if (resampler) {
      ingestPcm16k(resampler.flush(), epoch);
    }
    if (chunker) {
      for (const chunk of chunker.flush()) {
        void dispatchLiveChunk(chunk, epoch);
      }
    }
    if (recordingBuffer) {
      try {
        await recordingBuffer.flush();
      } catch {
        // Keep in-memory state if persistence failed.
      }
    }

    if (epoch !== sessionEpoch) return;
    setState({
      status: "error",
      elapsedMs: computeElapsedMs(),
      hasRecordedAudio: (recordingBuffer?.getTotalSamples() ?? 0) > 0,
      error: createAudioError("device_lost"),
    });
  };

  const encodeSegmentMp3 = async (samples: Int16Array): Promise<Uint8Array> => {
    if (options.mp3Encode) {
      return options.mp3Encode(samples, WAV_SAMPLE_RATE_HZ, MP3_ENCODER_KBPS);
    }
    if (!activeMp3Worker) {
      activeMp3Worker = createMp3WorkerClient();
    }
    return activeMp3Worker.encode(samples, WAV_SAMPLE_RATE_HZ, MP3_ENCODER_KBPS);
  };

  const runFullPassForBuffer = async (
    buffer: RecordingBuffer,
    language: Language,
    hints: readonly string[],
    epoch: number,
    retryOnlyMissing: boolean,
    /* Live chunks still in flight. They are waited for only when the full pass needs them as evidence or fallback. */
    liveInFlight?: Promise<unknown>,
  ): Promise<FullPassResult | null> => {
    const totalSamples = buffer.getTotalSamples();
    if (totalSamples === 0) {
      const empty: FullPassResult = {
        recordingId: buffer.recordingId,
        transcript: { segments: [] },
        segments: [],
        missingParts: [],
        emptySpans: [],
        partial: false,
        durationMs: 0,
      };
      setState({
        fullPassStatus: "done",
        fullPassProgress: { completed: 0, total: 0 },
        fullPassResult: empty,
      });
      return empty;
    }

    if (fullPassAbortController) {
      fullPassAbortController.abort();
    }
    const controller = new AbortController();
    fullPassAbortController = controller;
    fullPassQueue = new BoundedQueue(options.maxConcurrency ? maxConcurrency : FULL_PASS_CONCURRENCY);

    let persistedMetas = buffer.getFullPassSegments();
    if (!retryOnlyMissing || persistedMetas.length === 0) {
      // Preload contiguous spans for pause scanning when needed.
      const fullSamples = await buffer.readRange(0, totalSamples);
      if (epoch !== sessionEpoch || controller.signal.aborted) return null;
      const spans = planFullPassSegments(
        totalSamples,
        (start, end) => fullSamples.subarray(start, end),
        fullPassPlanFor(totalSamples),
      );
      persistedMetas = spans.map((span) => ({
        span,
        status: "pending",
      }));
      buffer.setFullPassSegments(persistedMetas);
      await buffer.persistManifest().catch(() => undefined);
    }

    const liveChunks = buffer.getLiveChunks();
    const total = persistedMetas.length;
    let completed = persistedMetas.filter((m) => m.status === "done").length;

    setState({
      status: "processing",
      fullPassStatus: "encoding",
      fullPassProgress: { completed, total },
    });

    try {
      const tasks = persistedMetas.map((meta, idx) => async () => {
        const shouldRetryEmptyWithLive =
          retryOnlyMissing &&
          meta.status === "done" &&
          (meta.segments?.length ?? 0) === 0 &&
          !meta.confirmedEmpty &&
          spanHasLiveActivity(meta.span, liveChunks);
        if (meta.status === "done" && meta.segments && !shouldRetryEmptyWithLive) return;
        if (controller.signal.aborted || epoch !== sessionEpoch) return;

        const segmentSamples = await buffer.readRange(meta.span.startSample, meta.span.endSample);
        if (controller.signal.aborted || epoch !== sessionEpoch) return;

        let mp3Bytes: Uint8Array;
        try {
          mp3Bytes = await encodeSegmentMp3(segmentSamples);
        } catch {
          persistedMetas[idx] = {
            ...meta,
            status: "failed",
            error: apiError("invalid_request"),
          };
          return;
        }

        if (
          mp3Bytes.byteLength > FULL_PASS_MP3_MAX_BYTES ||
          !mp3Magic(mp3Bytes)
        ) {
          persistedMetas[idx] = {
            ...meta,
            status: "failed",
            error: apiError("too_large"),
          };
          return;
        }

        if (epoch === sessionEpoch) {
          setState({ fullPassStatus: "transcribing" });
        }

        const audioBase64 = encodeBase64(mp3Bytes);
        await fullPassQueue.run(async () => {
          if (controller.signal.aborted || epoch !== sessionEpoch) return;
          const { result } = await runWithRetry(
            () =>
              api.fullStt(
                {
                  language,
                  format: "mp3",
                  audioBase64,
                  hints: hints.slice(),
                },
                { signal: controller.signal },
              ),
            {
              signal: controller.signal,
              policy: options.retryPolicy,
            },
          );

          if (controller.signal.aborted || epoch !== sessionEpoch) return;

          if (result.ok) {
            const confirmedEmpty =
              retryOnlyMissing &&
              meta.status === "done" &&
              (meta.segments?.length ?? 0) === 0 &&
              result.data.segments.length === 0;
            persistedMetas[idx] = {
              span: meta.span,
              status: "done",
              segments: result.data.segments,
              ...(confirmedEmpty ? { confirmedEmpty: true } : {}),
            };
            completed = persistedMetas.filter((m) => m.status === "done").length;
            setState({ fullPassProgress: { completed, total } });
          } else {
            persistedMetas[idx] = {
              span: meta.span,
              status: "failed",
              error: result.error,
            };
          }
          buffer.setFullPassSegments(persistedMetas);
          await buffer.persistManifest().catch(() => undefined);
        }, controller.signal);
      });

      await Promise.all(tasks.map((fn) => fn()));
      if (epoch !== sessionEpoch || controller.signal.aborted) return null;

      const assembled = assembleFullTranscript(
        persistedMetas.map((m) => ({
          span: m.span,
          segments: m.status === "done" ? m.segments : undefined,
          error: m.status === "failed" ? m.error : undefined,
          confirmedEmpty: m.confirmedEmpty,
        })),
      );

      const result: FullPassResult = {
        recordingId: buffer.recordingId,
        transcript: assembled.transcript,
        segments: assembled.segments,
        missingParts: assembled.missingParts,
        emptySpans: assembled.emptySpans,
        partial: assembled.partial,
        durationMs: buffer.getDurationMs(),
      };

      if (liveInFlight && (assembled.missingParts.length > 0 || assembled.emptySpans.length > 0 || assembled.segments.length === 0)) {
        await liveInFlight;
        if (epoch !== sessionEpoch || controller.signal.aborted) return null;
      }
      const liveEvidence = liveInFlight ? buffer.getLiveChunks() : liveChunks;
      const hasUnconfirmedEmptyWithLive = assembled.emptySpans.some((span) =>
        spanHasLiveActivity(span, liveEvidence),
      );
      const fullPassStatus =
        assembled.missingParts.length === 0 && !hasUnconfirmedEmptyWithLive
          ? "done"
          : assembled.segments.length > 0 || hasUnconfirmedEmptyWithLive
            ? "partial"
            : "failed";

      setState({
        status: "ready",
        fullPassStatus,
        fullPassProgress: { completed: total - assembled.missingParts.length, total },
        fullPassResult: result,
      });

      return result;
    } catch (err) {
      if (isAbortError(err)) {
        return null;
      }
      if (epoch === sessionEpoch) {
        setState({
          status: "ready",
          fullPassStatus: "failed",
          error: createAudioError("encoding_failed"),
        });
      }
      return null;
    } finally {
      if (activeMp3Worker) {
        activeMp3Worker.terminate();
        activeMp3Worker = null;
      }
      if (fullPassAbortController === controller) {
        fullPassAbortController = null;
      }
    }
  };

  const stopInternal = async (): Promise<FullPassResult | null> => {
    if (stopPromise) return stopPromise;
    const canFinishFromError =
      state.status === "error" && recordingBuffer !== null && recordingBuffer.getTotalSamples() > 0;
    if (
      state.status !== "recording" &&
      state.status !== "paused" &&
      state.status !== "starting" &&
      !canFinishFromError
    ) {
      return state.fullPassResult;
    }

    const epoch = sessionEpoch;
    stopPromise = (async () => {
      if (activeSegmentStartMs !== null) {
        accumulatedActiveMs += Math.max(0, nowFn() - activeSegmentStartMs);
        activeSegmentStartMs = null;
      }

      setState({
        status: "stopping",
        elapsedMs: Math.max(computeElapsedMs(), recordingBuffer?.getDurationMs() ?? 0),
        level: 0,
        peakLevel: 0,
        error: null,
      });

      if (workletNode) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            workletFlushWaiter = null;
            resolve();
          };
          workletFlushWaiter = finish;
          try {
            workletNode?.port.postMessage({ type: "stop" });
          } catch {
            finish();
            return;
          }
          setTimeout(finish, WORKLET_STOP_FLUSH_WAIT_MS);
        });
      }

      releaseCaptureHardware();
      if (epoch !== sessionEpoch || disposed) return null;

      if (!canFinishFromError) {
        if (resampler) {
          ingestPcm16k(resampler.flush(), epoch);
        }
        if (chunker) {
          for (const chunk of chunker.flush()) {
            void dispatchLiveChunk(chunk, epoch);
          }
        }
      }

      if (recordingBuffer) {
        try {
          await recordingBuffer.flush();
        } catch {
          setState({ error: createAudioError("storage_error") });
        }
      }

      const liveInFlight = Promise.all(Array.from(liveChunkPromises.values()));
      /* A short chat recording goes straight to its full pass. Visits and sessions keep waiting for live first. */
      const straightToFull =
        state.mode === "tell" && enableFullPassOnStop && recordingBuffer !== null && recordingBuffer.getTotalSamples() > 0;
      if (!straightToFull) await liveInFlight;
      if (epoch !== sessionEpoch || disposed) return null;

      if (!enableFullPassOnStop || !recordingBuffer || recordingBuffer.getTotalSamples() === 0) {
        setState({ status: "ready" });
        return state.fullPassResult;
      }

      return runFullPassForBuffer(
        recordingBuffer,
        activeLanguage,
        activeHints,
        epoch,
        false,
        straightToFull ? liveInFlight : undefined,
      );
    })();

    try {
      return await stopPromise;
    } finally {
      stopPromise = null;
    }
  };

  const loadUserMedicineHints = async (
    explicitNames: readonly string[] | undefined,
    extraHints: readonly string[] | undefined,
  ): Promise<string[]> => {
    let names = explicitNames ? explicitNames.slice() : [];
    if (names.length === 0 && store) {
      try {
        const meds = await store.listMedicines({ activeOnly: true });
        names = meds.map((m) => m.name || m.phraseAsSaid);
      } catch {
        // Store unavailability should never block recording.
      }
    }
    const mergedUser = extraHints ? [...names, ...extraHints] : names;
    return buildSttHints(mergedUser);
  };

  const isCaptureActive = (): boolean =>
    state.status === "starting" ||
    state.status === "recording" ||
    state.status === "paused" ||
    state.status === "stopping";

  const isBusy = (): boolean => isCaptureActive() || state.status === "processing";

  const start = async (startOpts: StartRecordingOptions = {}): Promise<boolean> => {
    if (disposed) return false;
    if (state.status === "starting" || state.status === "recording" || state.status === "paused") {
      return startPromise ?? true;
    }
    if (stopPromise) {
      await stopPromise;
      if (disposed) return false;
    }
    if (state.status === "processing") {
      setState({
        error: createAudioError(
          "operation_in_progress",
          "Wait for transcription to finish before starting a new recording.",
        ),
      });
      return false;
    }

    const mode: CaptureMode = startOpts.mode ?? defaultMode;
    const language: Language = startOpts.language ?? defaultLanguage;
    enableFullPassOnStop = startOpts.enableFullPass ?? mode !== "tell";
    activeLanguage = language;

    sessionEpoch += 1;
    const epoch = sessionEpoch;
    maxDurationTriggered = false;
    liveAudioByIndex.clear();
    liveChunkPromises.clear();
    accumulatedActiveMs = 0;
    activeSegmentStartMs = null;

    if (liveAbortController) liveAbortController.abort();
    if (fullPassAbortController) fullPassAbortController.abort();
    liveAbortController = new AbortController();
    fullPassAbortController = null;
    liveQueue = new BoundedQueue(maxConcurrency);

    const isSecure =
      captureDeps.isSecureContext?.() ??
      (typeof window !== "undefined" ? window.isSecureContext : true);
    if (!isSecure) {
      setState({
        ...initialState(mode),
        status: "error",
        error: createAudioError("insecure_context"),
      });
      return false;
    }

    const getUserMedia =
      captureDeps.getUserMedia ??
      (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia
        ? (c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c)
        : null);
    const hasAudioContext =
      Boolean(captureDeps.createAudioContext) || typeof AudioContext !== "undefined";
    const hasWorklet =
      Boolean(captureDeps.createWorkletNode) || typeof AudioWorkletNode !== "undefined";

    if (!getUserMedia || !hasAudioContext || !hasWorklet) {
      setState({
        ...initialState(mode),
        status: "error",
        error: createAudioError("unsupported_browser"),
      });
      return false;
    }

    const ownerKind =
      startOpts.ownerKind ??
      (mode === "session" ? "therapy" : mode === "tell" ? "tell" : "visit");
    const ownerId = startOpts.ownerId ?? createStoreId("rec");

    setState({
      ...initialState(mode),
      status: "starting",
    });

    const runStart = (async (): Promise<boolean> => {
      activeHints = await loadUserMedicineHints(startOpts.userMedicineNames, startOpts.hints);
      if (disposed || epoch !== sessionEpoch) return false;

      let stream: MediaStream;
      try {
        stream = await getUserMedia({ audio: constraintsForMode(mode) });
      } catch (err) {
        if (disposed || epoch !== sessionEpoch) return false;
        setState({
          status: "error",
          error: mapGetUserMediaError(err),
        });
        return false;
      }

      if (disposed || epoch !== sessionEpoch) {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }

      const track = stream.getAudioTracks()[0] ?? null;
      if (!track) {
        for (const t of stream.getTracks()) t.stop();
        setState({
          status: "error",
          error: createAudioError("no_microphone"),
        });
        return false;
      }

      let ctx: AudioContext;
      try {
        ctx = captureDeps.createAudioContext
          ? captureDeps.createAudioContext()
          : new AudioContext();
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
        await ctx.audioWorklet.addModule(captureDeps.workletUrl ?? captureWorkletUrl);
      } catch {
        for (const t of stream.getTracks()) t.stop();
        if (disposed || epoch !== sessionEpoch) return false;
        setState({
          status: "error",
          error: createAudioError("unsupported_browser"),
        });
        return false;
      }

      if (disposed || epoch !== sessionEpoch) {
        for (const t of stream.getTracks()) t.stop();
        void ctx.close().catch(() => undefined);
        return false;
      }

      mediaStream = stream;
      audioTrack = track;
      audioContext = ctx;

      const appliedTrackSettings = readTrackSettings(track);
      resampler = new StreamingResampler(ctx.sampleRate || 48_000, WAV_SAMPLE_RATE_HZ);
      chunker = new LiveChunker(options.liveChunking);
      recordingBuffer = new RecordingBuffer({
        ownerKind,
        ownerId,
        mode,
        language,
        store,
      });

      const node = captureDeps.createWorkletNode
        ? captureDeps.createWorkletNode(ctx, "mentioned-pcm-capture")
        : new AudioWorkletNode(ctx, "mentioned-pcm-capture", {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            channelCount: 1,
          });
      workletNode = node;
      node.port.onmessage = (event: MessageEvent<{ type?: string; buffer?: ArrayBuffer }>) =>
        handleWorkletMessage(event, epoch);

      if (!captureDeps.createWorkletNode) {
        sourceNode = ctx.createMediaStreamSource(stream);
        silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        sourceNode.connect(node as unknown as AudioNode);
        node.connect(silentGain);
        silentGain.connect(ctx.destination);
      }

      trackEndedHandler = () => {
        void handleDeviceLost(epoch);
      };
      track.addEventListener("ended", trackEndedHandler);

      activeSegmentStartMs = nowFn();
      elapsedTimer = setInterval(() => {
        if (epoch !== sessionEpoch || state.status !== "recording") return;
        setState({ elapsedMs: computeElapsedMs() });
      }, ELAPSED_TICK_MS);

      setState({
        status: "recording",
        recordingId: recordingBuffer.recordingId,
        appliedTrackSettings,
        elapsedMs: 0,
        error: null,
      });

      return true;
    })();

    startPromise = runStart;
    try {
      return await runStart;
    } finally {
      if (startPromise === runStart) startPromise = null;
    }
  };

  const pause = async (): Promise<void> => {
    if (state.status !== "recording") return;
    if (activeSegmentStartMs !== null) {
      accumulatedActiveMs += Math.max(0, nowFn() - activeSegmentStartMs);
      activeSegmentStartMs = null;
    }
    workletNode?.port.postMessage({ type: "pause" });
    setState({
      status: "paused",
      elapsedMs: computeElapsedMs(),
      level: 0,
      peakLevel: 0,
    });
    await recordingBuffer?.persistManifest().catch(() => undefined);
  };

  const resume = async (): Promise<void> => {
    if (state.status !== "paused") return;
    activeSegmentStartMs = nowFn();
    workletNode?.port.postMessage({ type: "resume" });
    setState({
      status: "recording",
      elapsedMs: computeElapsedMs(),
    });
  };

  const cancel = async (): Promise<void> => {
    sessionEpoch += 1;
    const wasIdle = state.status === "idle" && recordingBuffer === null && !state.hasRecordedAudio;
    releaseCaptureHardware();
    abortNetworkAndWorkers();
    liveAudioByIndex.clear();
    liveChunkPromises.clear();
    const buf = recordingBuffer;
    recordingBuffer = null;
    resampler = null;
    chunker = null;
    accumulatedActiveMs = 0;
    activeSegmentStartMs = null;
    if (!wasIdle) {
      setState(initialState(state.mode));
    }
    if (buf) {
      await buf.deletePersisted().catch(() => undefined);
    }
  };

  const teardown = async (): Promise<void> => {
    sessionEpoch += 1;
    const wasIdle = state.status === "idle" && recordingBuffer === null && !state.hasRecordedAudio;
    const wasCaptureRunning =
      state.status === "recording" || state.status === "paused" || state.status === "starting";
    const buf = recordingBuffer;
    const activeResampler = resampler;
    const activeChunker = chunker;

    releaseCaptureHardware();
    abortNetworkAndWorkers();
    liveAudioByIndex.clear();
    liveChunkPromises.clear();
    recordingBuffer = null;
    resampler = null;
    chunker = null;
    accumulatedActiveMs = 0;
    activeSegmentStartMs = null;

    if (buf) {
      if (wasCaptureRunning && activeResampler) {
        const tail = activeResampler.flush();
        if (tail.length > 0) {
          buf.append(tail);
        }
        if (activeChunker) {
          const flushed = activeChunker.flush();
          const current = state.liveChunks.slice();
          for (const chunk of flushed) {
            current.push({
              index: chunk.index,
              startMs: chunk.startMs,
              endMs: chunk.endMs,
              status: chunk.silent ? "skipped_silence" : "queued",
              text: "",
              attempts: 0,
            });
          }
          buf.setLiveChunks(current);
        }
      }
      await buf.flush().catch(() => undefined);
    }

    if (!wasIdle) {
      setState(initialState(state.mode));
    }
  };

  const retryLiveChunk = async (chunkIndex: number): Promise<void> => {
    const chunk = state.liveChunks.find((c) => c.index === chunkIndex);
    const wavBytes = liveAudioByIndex.get(chunkIndex);
    if (!chunk || chunk.status !== "failed" || !wavBytes) return;
    if (!liveAbortController || liveAbortController.signal.aborted) {
      liveAbortController = new AbortController();
    }
    updateLiveChunk(chunkIndex, { status: "queued", error: undefined });
    await sendLiveChunkWithAudio(chunkIndex, wavBytes, sessionEpoch);
  };

  const retryFailedLiveChunks = async (): Promise<void> => {
    const failedIndices = state.liveChunks
      .filter((c) => c.status === "failed" && liveAudioByIndex.has(c.index))
      .map((c) => c.index);
    await Promise.all(failedIndices.map((idx) => retryLiveChunk(idx)));
  };

  const runFullPass = async (): Promise<FullPassResult | null> => {
    if (!recordingBuffer || recordingBuffer.getTotalSamples() === 0) return null;
    return runFullPassForBuffer(recordingBuffer, activeLanguage, activeHints, sessionEpoch, false);
  };

  const retryFullPass = async (): Promise<FullPassResult | null> => {
    if (!recordingBuffer || recordingBuffer.getTotalSamples() === 0) return null;
    const hasPlan = recordingBuffer.getFullPassSegments().length > 0;
    return runFullPassForBuffer(recordingBuffer, activeLanguage, activeHints, sessionEpoch, hasPlan);
  };

  const listRecoverableRecordings = async (
    ownerId?: string,
    ownerKind?: AudioRecord["ownerKind"],
  ): Promise<RecoverableRecordingSummary[]> => {
    if (!store) return [];
    return listSavedRecordings(store, ownerId, ownerKind);
  };

  const rehydrateFailedChunks = (
    buffer: RecordingBuffer,
    chunks: LiveChunkEntry[],
    resumePending = false,
  ): LiveChunkEntry[] => {
    const next = chunks.map((chunk) => {
      if (
        !resumePending &&
        (chunk.status === "queued" || chunk.status === "sending") &&
        chunk.text.trim() === ""
      ) {
        return { ...chunk, status: "failed" as const, error: chunk.error ?? apiError("ai_busy") };
      }
      return chunk;
    });
    for (const chunk of next) {
      const waiting = chunk.status === "queued" || chunk.status === "sending";
      if (chunk.status !== "failed" && !waiting) continue;
      if (chunk.text.trim() || liveAudioByIndex.has(chunk.index)) continue;
      let samples: Int16Array;
      try {
        samples = buffer.readRangeSync(msToSamples(chunk.startMs), msToSamples(chunk.endMs));
      } catch {
        continue;
      }
      if (samples.length === 0) continue;
      const wavBytes = encodeWav16kMono(samples);
      if (wavBytes.byteLength === 0 || wavBytes.byteLength > LIVE_CHUNK_MAX_BYTES || !wavMagic(wavBytes)) continue;
      liveAudioByIndex.set(chunk.index, wavBytes);
    }
    return next;
  };

  const transcribePendingChunks = async (epoch: number): Promise<void> => {
    const pending = state.liveChunks.filter(
      (chunk) => (chunk.status === "queued" || chunk.status === "sending") && chunk.text.trim() === "",
    );
    if (pending.length === 0) return;
    if (!liveAbortController || liveAbortController.signal.aborted) {
      liveAbortController = new AbortController();
    }
    setState({ status: "processing" });
    await Promise.all(
      pending.map(async (chunk) => {
        const wav = liveAudioByIndex.get(chunk.index);
        if (!wav) {
          updateLiveChunk(chunk.index, { status: "failed", error: apiError("ai_busy") });
          return;
        }
        await sendLiveChunkWithAudio(chunk.index, wav, epoch);
      }),
    );
    if (epoch === sessionEpoch) setState({ status: "ready" });
  };

  const recoverRecording = async (
    recordingId: string,
    options?: RecoverRecordingOptions,
  ): Promise<boolean> => {
    if (!store) return false;
    if (isBusy()) {
      setState({
        error: createAudioError(
          "operation_in_progress",
          "Finish or cancel the active audio operation before recovering a recording.",
        ),
      });
      return false;
    }
    const loaded = await RecordingBuffer.loadFromStore(store, recordingId);
    if (!loaded) return false;
    sessionEpoch += 1;
    const epoch = sessionEpoch;
    const resumePending = options?.resumePending === true;
    recordingBuffer = loaded;
    activeLanguage = loaded.language;
    activeHints = await loadUserMedicineHints(undefined, undefined);
    liveAudioByIndex.clear();
    const liveChunks = rehydrateFailedChunks(loaded, loaded.getLiveChunks(), resumePending);
    const persistedSegs = loaded.getFullPassSegments();
    const assembled =
      persistedSegs.length > 0
        ? assembleFullTranscript(
            persistedSegs.map((m) => ({
              span: m.span,
              segments: m.status === "done" ? m.segments : undefined,
              error: m.status === "failed" ? m.error : undefined,
              confirmedEmpty: m.confirmedEmpty,
            })),
          )
        : null;
    const hasUnconfirmedEmptyWithLive =
      assembled?.emptySpans.some((span) => spanHasLiveActivity(span, liveChunks)) ?? false;

    setState({
      ...initialState(loaded.mode),
      status: "ready",
      recordingId: loaded.recordingId,
      elapsedMs: loaded.getDurationMs(),
      hasRecordedAudio: loaded.getTotalSamples() > 0,
      liveChunks,
      liveTranscript: assembleLiveTranscript(liveChunks),
      liveFailedCount: liveChunks.filter((c) => c.status === "failed").length,
      fullPassStatus:
        assembled === null
          ? "idle"
          : assembled.missingParts.length === 0 && !hasUnconfirmedEmptyWithLive
            ? "done"
            : assembled.segments.length > 0 || hasUnconfirmedEmptyWithLive
              ? "partial"
              : "failed",
      fullPassProgress: {
        completed: persistedSegs.filter((s) => s.status === "done").length,
        total: persistedSegs.length,
      },
      fullPassResult: assembled
        ? {
            recordingId: loaded.recordingId,
            transcript: assembled.transcript,
            segments: assembled.segments,
            missingParts: assembled.missingParts,
            emptySpans: assembled.emptySpans,
            partial: assembled.partial,
            durationMs: loaded.getDurationMs(),
          }
        : null,
      livePendingCount: liveChunks.filter((chunk) => chunk.status === "queued" || chunk.status === "sending").length,
    });
    if (resumePending) await transcribePendingChunks(epoch);
    return true;
  };

  const transcribeUpload = async (
    file: Blob & { name?: string },
    uploadOpts: UploadTranscribeOptions = {},
  ): Promise<FullPassResult | null> => {
    if (disposed) return null;
    if (isBusy()) {
      setState({
        error: createAudioError(
          "operation_in_progress",
          "Finish or cancel the active audio operation before uploading a file.",
        ),
      });
      return null;
    }
    if (file.size === 0) {
      const error = createAudioError("empty_file");
      setState({ status: "error", fullPassStatus: "failed", error });
      return null;
    }
    if (file.size > UPLOAD_MAX_FILE_BYTES) {
      const error = createAudioError("file_too_large");
      setState({ status: "error", fullPassStatus: "failed", error });
      return null;
    }
    if (!isSupportedUploadType(file)) {
      const error = createAudioError("unsupported_format");
      setState({ status: "error", fullPassStatus: "failed", error });
      return null;
    }

    sessionEpoch += 1;
    const epoch = sessionEpoch;
    const language = uploadOpts.language ?? defaultLanguage;
    activeLanguage = language;

    setState({
      ...initialState("visit"),
      status: "processing",
      fullPassStatus: "encoding",
      error: null,
    });

    const decodeCtx = captureDeps.createAudioContext
      ? captureDeps.createAudioContext()
      : typeof AudioContext !== "undefined"
        ? new AudioContext()
        : null;

    if (!decodeCtx) {
      const error = createAudioError("unsupported_browser");
      setState({ status: "error", fullPassStatus: "failed", error });
      return null;
    }

    let decoded: AudioBuffer;
    try {
      const rawBuffer = await file.arrayBuffer();
      if (disposed || epoch !== sessionEpoch) return null;
      decoded = await decodeCtx.decodeAudioData(rawBuffer.slice(0));
    } catch {
      if (disposed || epoch !== sessionEpoch) return null;
      setState({
        status: "error",
        fullPassStatus: "failed",
        error: createAudioError("unsupported_format"),
      });
      return null;
    } finally {
      void decodeCtx.close().catch(() => undefined);
    }

    if (disposed || epoch !== sessionEpoch) return null;
    if (decoded.length === 0 || decoded.duration <= 0) {
      setState({
        status: "error",
        fullPassStatus: "failed",
        error: createAudioError("empty_file"),
      });
      return null;
    }
    if (Math.round(decoded.duration * 1000) > VISIT_MAX_MS) {
      setState({
        status: "error",
        fullPassStatus: "failed",
        error: createAudioError("too_long"),
      });
      return null;
    }

    const channels: Float32Array[] = [];
    for (let ch = 0; ch < decoded.numberOfChannels; ch += 1) {
      channels.push(decoded.getChannelData(ch));
    }
    const pcm16k = resampleChannelsTo16kMono(channels, decoded.sampleRate);
    if (pcm16k.length === 0) {
      setState({
        status: "error",
        fullPassStatus: "failed",
        error: createAudioError("empty_file"),
      });
      return null;
    }

    activeHints = await loadUserMedicineHints(uploadOpts.userMedicineNames, uploadOpts.hints);
    if (disposed || epoch !== sessionEpoch) return null;

    const buffer = new RecordingBuffer({
      ownerKind: uploadOpts.ownerKind ?? "visit",
      ownerId: uploadOpts.ownerId ?? createStoreId("upl"),
      mode: "visit",
      language,
      store,
    });
    buffer.append(pcm16k);
    await buffer.flush().catch(() => undefined);
    recordingBuffer = buffer;

    setState({
      recordingId: buffer.recordingId,
      elapsedMs: buffer.getDurationMs(),
      hasRecordedAudio: true,
    });

    return runFullPassForBuffer(buffer, language, activeHints, epoch, false);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    sessionEpoch += 1;
    releaseCaptureHardware();
    abortNetworkAndWorkers();
    liveAudioByIndex.clear();
    liveChunkPromises.clear();
    listeners.clear();
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    pause,
    resume,
    stop: stopInternal,
    cancel,
    teardown,
    retryLiveChunk,
    retryFailedLiveChunks,
    retryFullPass,
    runFullPass,
    listRecoverableRecordings,
    recoverRecording,
    transcribeUpload,
    dispose,
  };
}

export type { AudioPipelineError };
