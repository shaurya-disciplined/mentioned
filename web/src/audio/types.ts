import type { ApiError, TaskResponseOf } from "@mentioned/core/contract";
import type { AudioRecord, Language, TranscriptSegment } from "@mentioned/core/store";

export type CaptureMode = "tell" | "visit" | "session";

export type RecorderStatus =
  | "idle"
  | "starting"
  | "recording"
  | "paused"
  | "stopping"
  | "processing"
  | "ready"
  | "error";

export type AudioErrorCode =
  | "permission_denied"
  | "no_microphone"
  | "device_lost"
  | "mic_unavailable"
  | "insecure_context"
  | "unsupported_browser"
  | "unsupported_format"
  | "empty_file"
  | "too_long"
  | "file_too_large"
  | "storage_error"
  | "encoding_failed"
  | "operation_in_progress";

export interface AudioPipelineError {
  code: AudioErrorCode;
  message: string;
}

export interface AppliedTrackSettings {
  echoCancellation?: boolean | string;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  sampleRate?: number;
  channelCount?: number;
}

export type LiveChunkStatus = "queued" | "sending" | "done" | "failed" | "skipped_silence";

export interface LiveChunkEntry {
  index: number;
  startMs: number;
  endMs: number;
  status: LiveChunkStatus;
  text: string;
  attempts: number;
  error?: ApiError;
}

export interface MissingAudioPart {
  segmentIndex: number;
  startMs: number;
  endMs: number;
  error: ApiError;
}

export interface EmptyAudioSpan {
  segmentIndex: number;
  startMs: number;
  endMs: number;
}

export interface FullPassResult {
  recordingId?: string;
  transcript: TaskResponseOf<"fullStt">;
  segments: TranscriptSegment[];
  missingParts: MissingAudioPart[];
  emptySpans?: EmptyAudioSpan[];
  partial: boolean;
  durationMs: number;
}

export interface AudioControllerState {
  status: RecorderStatus;
  mode: CaptureMode;
  recordingId: string | null;
  elapsedMs: number;
  level: number;
  peakLevel: number;
  appliedTrackSettings: AppliedTrackSettings | null;
  liveChunks: LiveChunkEntry[];
  liveTranscript: string;
  livePendingCount: number;
  liveFailedCount: number;
  fullPassStatus: "idle" | "encoding" | "transcribing" | "done" | "partial" | "failed";
  fullPassProgress: { completed: number; total: number };
  fullPassResult: FullPassResult | null;
  hasRecordedAudio: boolean;
  maxDurationReached: boolean;
  error: AudioPipelineError | null;
}

export interface StartRecordingOptions {
  mode?: CaptureMode;
  language?: Language;
  ownerKind?: AudioRecord["ownerKind"];
  ownerId?: string;
  userMedicineNames?: readonly string[];
  hints?: readonly string[];
  /** Default: true for visit/session, false for tell. */
  enableFullPass?: boolean;
}

export interface UploadTranscribeOptions {
  language?: Language;
  ownerKind?: AudioRecord["ownerKind"];
  ownerId?: string;
  userMedicineNames?: readonly string[];
  hints?: readonly string[];
}

export interface RecoverableRecordingSummary {
  recordingId: string;
  ownerKind: AudioRecord["ownerKind"];
  ownerId: string;
  mode: CaptureMode;
  language: Language;
  durationMs: number;
  createdAt: string;
  updatedAt: string;
  liveTranscript: string;
  fullPassDoneCount: number;
  fullPassTotalCount: number;
  hasPendingFullPass: boolean;
}
