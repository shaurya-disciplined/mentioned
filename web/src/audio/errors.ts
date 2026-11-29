import type { AudioErrorCode, AudioPipelineError } from "./types";

const MESSAGES: Record<AudioErrorCode, string> = {
  permission_denied: "Microphone access was denied. Allow microphone permission and try again.",
  no_microphone: "No microphone was found on this device.",
  device_lost: "The microphone disconnected during recording. What was recorded so far has been kept.",
  mic_unavailable: "The microphone could not be started because it is busy or unavailable.",
  insecure_context: "Microphone recording requires a secure connection (HTTPS or localhost).",
  unsupported_browser: "This browser does not support audio recording.",
  unsupported_format: "This audio file format could not be decoded.",
  empty_file: "This audio file is empty.",
  too_long: "This audio file is longer than the 20-minute visit limit.",
  file_too_large: "This audio file is too large to process in the browser.",
  storage_error: "Could not save audio locally on this device.",
  encoding_failed: "Could not encode the audio recording.",
  operation_in_progress: "Another audio recording or transcription is already in progress.",
};

export function createAudioError(code: AudioErrorCode, message?: string): AudioPipelineError {
  return {
    code,
    message: message ?? MESSAGES[code],
  };
}

export function getErrorName(error: unknown): string {
  if (typeof error === "object" && error !== null && "name" in error) {
    return String((error as { name: unknown }).name);
  }
  return "";
}

export function isAbortError(error: unknown): boolean {
  return getErrorName(error) === "AbortError";
}

export function mapGetUserMediaError(error: unknown): AudioPipelineError {
  const name = getErrorName(error);
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return createAudioError("permission_denied");
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return createAudioError("no_microphone");
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return createAudioError("mic_unavailable");
  }
  return createAudioError("mic_unavailable");
}
