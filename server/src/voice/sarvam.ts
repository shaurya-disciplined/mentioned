import {
  apiError,
  parseTaskResponse,
  VOICE_MAX_SECONDS,
  type ApiError,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import { concatWav, inspectAudio } from "../audio/inspect";
import { secondsUntilUtcMidnight } from "../limits/ledger";
import type { Runtime } from "../runtime";

const SARVAM_URL = "https://api.sarvam.ai/text-to-speech";
const PART_CHARS = 2_400;
const CALL_MS = 20_000;
const ESTIMATE_USD = 0.002;

function encodeBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    out += alphabet[(triple >> 18) & 63];
    out += alphabet[(triple >> 12) & 63];
    out += index + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : "=";
    out += index + 2 < bytes.length ? alphabet[triple & 63] : "=";
  }
  return out;
}

function parts(text: string): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > PART_CHARS) {
    const window = rest.slice(0, PART_CHARS);
    const breaks = [window.lastIndexOf("."), window.lastIndexOf("।"), window.lastIndexOf("?"), window.lastIndexOf("!")];
    const at = Math.max(...breaks);
    const cut = at > 400 ? at + 1 : PART_CHARS;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest.length > 0) out.push(rest);
  return out;
}

function languageCode(language: string): string {
  return language === "en" ? "en-IN" : "hi-IN";
}

async function onePart(runtime: Runtime, text: string, language: string, signal: AbortSignal): Promise<Uint8Array | null> {
  const key = runtime.config.voiceKey;
  if (!key) return null;
  let response: Response;
  try {
    response = await runtime.fetchImpl(SARVAM_URL, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(CALL_MS)]),
      headers: {
        "api-subscription-key": key,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        text,
        language_code: languageCode(language),
        model: "bulbul:v3",
        speaker: "shubh",
        output_audio_codec: "wav",
        speech_sample_rate: 16000,
      }),
    });
  } catch {
    return null;
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  const audios = body && typeof body === "object" && "audios" in body ? body.audios : undefined;
  if (!Array.isArray(audios)) return null;
  const decoded: Uint8Array[] = [];
  for (const item of audios) {
    if (typeof item !== "string") return null;
    const bytes = decodeWav(item);
    if (!bytes) return null;
    decoded.push(bytes);
  }
  if (decoded.length === 0) return null;
  return decoded.length === 1 ? (decoded[0] ?? null) : concatWav(decoded);
}

function decodeWav(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const inspected = inspectAudio(bytes, "wav", VOICE_MAX_SECONDS, "voice");
    return inspected.ok ? bytes : null;
  } catch {
    return null;
  }
}

export async function speak(
  runtime: Runtime,
  request: TaskRequestOf<"voice">,
  signal: AbortSignal,
): Promise<{ ok: true; data: TaskResponseOf<"voice"> } | { ok: false; error: ApiError }> {
  if (!runtime.config.voiceKey) return { ok: false, error: apiError("voice_not_set") };
  if (runtime.config.budgetUsd <= 0) {
    return { ok: false, error: apiError("ai_busy", secondsUntilUtcMidnight(runtime.now())) };
  }
  const chunks = parts(request.text);
  const estimate = ESTIMATE_USD * chunks.length;
  let reserved: Awaited<ReturnType<Runtime["limits"]["reserve"]>>;
  try {
    reserved = await runtime.limits.reserve(estimate, runtime.config.budgetUsd, runtime.now(), {
      ip: runtime.ip ?? null,
      budgetUsd: runtime.config.ipBudgetUsd,
    });
  } catch {
    return { ok: false, error: apiError("ai_busy") };
  }
  if (!reserved.ok) {
    if ("unreadable" in reserved) return { ok: false, error: apiError("ai_busy") };
    return { ok: false, error: apiError("ai_busy", reserved.retryAfterSeconds) };
  }
  const wavs: Uint8Array[] = [];
  for (const chunk of chunks) {
    const wav = await onePart(runtime, chunk, request.language, signal);
    if (!wav) {
      try {
        await runtime.limits.settle(reserved.id, estimate, runtime.now());
      } catch {
        return { ok: false, error: apiError("ai_busy") };
      }
      return { ok: false, error: apiError("ai_busy") };
    }
    wavs.push(wav);
  }
  const joined = wavs.length === 1 ? wavs[0] : concatWav(wavs);
  if (!joined) {
    try {
      await runtime.limits.settle(reserved.id, estimate, runtime.now());
    } catch {
      return { ok: false, error: apiError("ai_busy") };
    }
    return { ok: false, error: apiError("ai_busy") };
  }
  const inspected = inspectAudio(joined, "wav", VOICE_MAX_SECONDS, "voice");
  if (!inspected.ok) {
    try {
      await runtime.limits.settle(reserved.id, estimate, runtime.now());
    } catch {
      return { ok: false, error: apiError("ai_busy") };
    }
    if (inspected.reason === "too_long") return { ok: false, error: apiError("too_large") };
    return { ok: false, error: apiError("ai_busy") };
  }
  try {
    await runtime.limits.settle(reserved.id, estimate, runtime.now());
  } catch {
    // Keep the reservation. The audio itself is still returned.
  }
  const parsed = parseTaskResponse("voice", request, { mimeType: "audio/wav", audioBase64: encodeBase64(joined) });
  return parsed.ok ? { ok: true, data: parsed.data } : { ok: false, error: apiError("ai_busy") };
}
