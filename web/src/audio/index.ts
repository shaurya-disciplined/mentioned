export {
  createAudioController,
  UPLOAD_MAX_FILE_BYTES,
  type AudioController,
  type AudioControllerOptions,
  type CaptureDependencies,
  type CaptureWorkletNodeLike,
  type CaptureWorkletPortLike,
} from "./controller";
export { createAudioError, mapGetUserMediaError } from "./errors";
export { buildSttHints } from "./hints";
export { encodePcmToMp3, MP3_ENCODER_KBPS } from "./mp3-encoder";
export { createMp3WorkerClient, type Mp3EncodeFn, type Mp3WorkerHandle } from "./mp3-worker-client";
export { BoundedQueue, defaultSleep, runWithRetry, type RetryPolicy, type SleepFn } from "./queue";
export {
  listRecoverableRecordings,
  PCM_PAGE_SAMPLES,
  RecordingBuffer,
  VISIT_MAX_SAMPLES,
  type PersistedBlockMeta,
  type PersistedFullPassSegmentMeta,
  type PersistedLiveChunkMeta,
  type RecordingManifest,
} from "./recording-store";
export { resampleChannelsTo16kMono, StreamingResampler } from "./resampler";
export {
  computePcmStats,
  DEFAULT_FULL_MAX_SEGMENT_MS,
  DEFAULT_FULL_TARGET_SEGMENT_MS,
  DEFAULT_LIVE_HARD_CAP_MS,
  DEFAULT_LIVE_MIN_CHUNK_MS,
  DEFAULT_LIVE_TARGET_CHUNK_MS,
  isSilentPcm,
  LiveChunker,
  msToSamples,
  planFullPassSegments,
  samplesToMs,
  type FullPassSegmentSpan,
  type LiveChunkData,
  type LiveChunkerOptions,
} from "./chunker";
export {
  assembleFullTranscript,
  assembleLiveTranscript,
  spanHasLiveActivity,
  type FullPassSegmentOutcome,
} from "./transcript";
export { useAudioController, type UseAudioControllerResult } from "./use-audio-controller";
export { encodeWav16kMono, float32ToInt16Sample, isValidWav16kMono, mixChannelsToMono, WAV_HEADER_BYTES } from "./wav";
export type {
  AppliedTrackSettings,
  AudioControllerState,
  AudioErrorCode,
  AudioPipelineError,
  CaptureMode,
  EmptyAudioSpan,
  FullPassResult,
  LiveChunkEntry,
  LiveChunkStatus,
  MissingAudioPart,
  RecorderStatus,
  RecoverableRecordingSummary,
  StartRecordingOptions,
  UploadTranscribeOptions,
} from "./types";
