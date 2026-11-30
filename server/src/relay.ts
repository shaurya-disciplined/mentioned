import {
  apiError,
  apiErrorEnvelopeSchema,
  parseTaskResponse,
  tasks,
  type ApiError,
  type TaskName,
  type TaskRequestOf,
  type TaskResponseOf,
  VOICE_MAX_BYTES,
} from "@mentioned/core/contract";
import type { Runtime } from "./runtime";

const RELAY_MS = 75_000;
/** The largest reply any task may return: a voice clip at its byte cap, base64 encoded, plus JSON room. */
export const RESPONSE_CAP = Math.ceil((VOICE_MAX_BYTES * 4) / 3) + 64_000;

export type RelayResult =
  | { ok: true; data: unknown }
  | { ok: false; error: ApiError };

function busy(retryAfterSeconds?: number): RelayResult {
  return {
    ok: false,
    error: retryAfterSeconds === undefined ? apiError("ai_busy") : apiError("ai_busy", retryAfterSeconds),
  };
}

async function readCap(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > RESPONSE_CAP) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function relayTask<N extends TaskName>(
  runtime: Runtime,
  name: N,
  request: TaskRequestOf<N> | undefined,
  signal: AbortSignal,
): Promise<RelayResult> {
  const hosted = runtime.config.hosted;
  if (!hosted || runtime.config.mode !== "relay") return busy();
  const task = tasks[name];
  const url = new URL(task.path, hosted.origin);
  if (url.host !== hosted.host || url.protocol !== hosted.protocol) return busy();
  const payload = request === undefined ? "" : JSON.stringify(request);
  let response: Response;
  try {
    response = await runtime.fetchImpl(url, {
      method: task.method,
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(RELAY_MS)]),
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      ...(task.method === "GET" ? {} : { body: payload }),
    });
  } catch {
    return busy();
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    return busy();
  }
  const raw = await readCap(response);
  if (raw === null) return busy();
  let body: unknown;
  try {
    body = raw.length === 0 ? {} : (JSON.parse(raw) as unknown);
  } catch {
    return busy();
  }
  if (response.status === 200) {
    if (request === undefined && name === "status") {
      const parsed = parseTaskResponse("status", undefined, body);
      return parsed.ok ? { ok: true, data: parsed.data } : busy();
    }
    const parsed = parseTaskResponse(name, request as TaskRequestOf<N>, body);
    return parsed.ok ? { ok: true, data: parsed.data as TaskResponseOf<N> } : busy();
  }
  const envelope = apiErrorEnvelopeSchema.safeParse(body);
  if (!envelope.success) return busy();
  const code = envelope.data.error.code;
  if (code === "ai_busy") return { ok: false, error: apiError("ai_busy", envelope.data.error.retryAfterSeconds) };
  return { ok: false, error: apiError(code) };
}
