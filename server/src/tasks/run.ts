import {
  apiError,
  CANDIDATE_MAX,
  FULL_PASS_MAX_SECONDS,
  LIVE_CHUNK_MAX_SECONDS,
  parseTaskResponse,
  type ApiError,
  type TaskName,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import { decodeBase64, inspectAudio } from "../audio/inspect";
import { FULL_STT_MODEL, LIVE_STT_MODEL, SPEECH_GATE_MODEL, modelsForTask } from "../config";
import { secondsUntilUtcMidnight } from "../limits/ledger";
import { lookupMedicine, type DataCandidate } from "../meds/lookup";
import { extractJson } from "../provider/json";
import { relayTask } from "../relay";
import { lookupResearch } from "../research/lookup";
import { askModels, type AskFail, type Runtime } from "../runtime";
import { speak } from "../voice/sarvam";
import { acceptModel, visitPrepareShortfallNote, type AcceptContext } from "./accept";
import { echoedInstruction, INTERVIEW_MAX_USER_TURNS, thinSpeech } from "./ground";
import {
  dataMessage,
  HINGLISH_ROMAN_TRANSCRIPT,
  recentVisitFacts,
  systemPrompt,
  taskNote,
  visitPrepareUserInstruction,
} from "./prompts";

export type HandlerResult =
  | { ok: true; data: unknown; inTokens: number; outTokens: number }
  | { ok: false; error: ApiError };

export const REQUEST_BUDGET_MS = 82_000;
export const REASON_TIMEOUTS = [45_000, 30_000] as const;
export const LIVE_TIMEOUTS = [25_000, 15_000] as const;
/** A live interview turn is a short JSON reply: a stuck model falls over to the backup quickly. */
export const INTERVIEW_TIMEOUTS = [12_000, 20_000] as const;
export const FULL_TIMEOUTS = [55_000, 25_000] as const;
/** After the interview turn is ready, this is the longest the safety screen may still hold the answer. */
export const SCREEN_GRACE_MS = 3_000;
const GATE_TIMEOUTS = [15_000, 10_000] as const;
const MIN_ATTEMPT_MS = 8_000;
const REASON_TOKENS = 4_096;
/** The longest finished interview entry is about 250 tokens, even in Devanagari. */
const INTERVIEW_TOKENS = 1_000;
const LIVE_TOKENS = 1_200;
const FULL_TOKENS = 8_192;
const GATE_TOKENS = 200;

function busy(retryAfterSeconds?: number): HandlerResult {
  return {
    ok: false,
    error: retryAfterSeconds === undefined ? apiError("ai_busy") : apiError("ai_busy", retryAfterSeconds),
  };
}

function fromAsk(asked: AskFail): HandlerResult {
  return busy(asked.retryAfterSeconds);
}

async function status(runtime: Runtime, signal: AbortSignal): Promise<HandlerResult> {
  if (runtime.config.mode === "relay") {
    const down = { ok: true as const, data: { ai: false, voice: false }, inTokens: 0, outTokens: 0 };
    if (!runtime.config.hosted) return down;
    const relayed = await relayTask(
      runtime,
      "status",
      undefined,
      AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    );
    if (!relayed.ok) return down;
    return { ok: true, data: relayed.data, inTokens: 0, outTokens: 0 };
  }
  let readable: boolean;
  try {
    readable = await runtime.limits.probe();
  } catch {
    readable = false;
  }
  if (!readable) return busy();
  const open = runtime.config.budgetUsd > 0;
  return {
    ok: true,
    data: {
      ai: runtime.config.mode !== "off" && open,
      voice: Boolean(runtime.config.voiceKey) && open,
    },
    inTokens: 0,
    outTokens: 0,
  };
}

function audioOf(
  format: "wav" | "mp3",
  audioBase64: string,
  maxSeconds: number,
): { ok: true; durationMs: number; silent: boolean } | HandlerResult {
  const bytes = decodeBase64(audioBase64);
  if (!bytes) return { ok: false, error: apiError("invalid_request") };
  const inspected = inspectAudio(bytes, format, maxSeconds, "speech");
  if (!inspected.ok) {
    return { ok: false, error: apiError(inspected.reason === "too_long" ? "too_large" : "invalid_request") };
  }
  return { ok: true, durationMs: inspected.durationMs, silent: inspected.silent };
}

type Attempt = {
  runtime: Runtime;
  models: readonly string[];
  system: string;
  user: string;
  audio?: { data: string; format: "wav" | "mp3" };
  maxTokens: number;
  audioSeconds: number;
  timeouts: readonly [number, number];
  deadline: number;
  signal: AbortSignal;
};

async function accepted<N extends TaskName>(
  name: N,
  request: TaskRequestOf<N>,
  attempt: Attempt,
  context: AcceptContext,
): Promise<HandlerResult> {
  let inTokens = 0;
  let outTokens = 0;
  let repair = false;
  let repairNote =
    "The previous reply was unusable. Return one JSON object with the keys this task asked for. Empty arrays are allowed when nothing applies. Nested values must be JSON values, not strings of JSON.";
  for (let tryIndex = 0; tryIndex < 2; tryIndex += 1) {
    const left = attempt.deadline - attempt.runtime.now();
    const timeoutMs = Math.min(attempt.timeouts[tryIndex] ?? attempt.timeouts[0], left);
    if (timeoutMs < MIN_ATTEMPT_MS) return busy();
    const primary = attempt.models[0];
    const backupModel = attempt.models[1] ?? primary;
    const model = tryIndex === 0 ? primary : backupModel;
    if (!model) return busy();
    const asked = await askModels(attempt.runtime, [model], {
      backup: false,
      system: attempt.system,
      user: repair && !attempt.audio ? `${attempt.user}\n${repairNote}` : attempt.user,
      ...(attempt.audio ? { audio: attempt.audio } : {}),
      maxTokens: attempt.maxTokens,
      audioSeconds: attempt.audioSeconds,
      timeoutMs,
      signal: attempt.signal,
    });
    if (!asked.ok) {
      if (asked.aborted || asked.retryAfterSeconds !== undefined || tryIndex === 1) return fromAsk(asked);
      repair = true;
      continue;
    }
    inTokens += asked.inTokens;
    outTokens += asked.outTokens;
    if (asked.truncated) {
      repair = true;
      continue;
    }
    const raw = extractJson(asked.text);
    const data = raw === undefined ? null : acceptModel(name, request, raw, context);
    if (data) return { ok: true, data, inTokens, outTokens };
    if (name === "visitPrepare" && raw !== undefined) {
      const shortfall = visitPrepareShortfallNote(request as TaskRequestOf<"visitPrepare">, raw);
      if (shortfall) repairNote = shortfall;
    }
    repair = true;
  }
  return busy();
}

function failed(result: HandlerResult): HandlerResult | null {
  if (!result.ok) return result;
  if (result.data === null) return busy();
  return null;
}

function userTurns(turns: readonly { role: string; text: string }[]): number {
  return turns.filter((turn) => turn.role === "user").length;
}

function corpus(turns: readonly { role: string; text: string }[]): string {
  return turns
    .filter((turn) => turn.role === "user")
    .map((turn) => turn.text)
    .join("\n");
}

function withCrisis<T extends { safety: { crisis: boolean } }>(data: T, text: string): T {
  if (!crisisKeywords(text)) return data;
  return { ...data, safety: { crisis: true } };
}

function modelReady(runtime: Runtime): HandlerResult | null {
  if (runtime.config.mode === "relay") return null;
  if (runtime.config.mode !== "direct") return busy();
  if (runtime.config.budgetUsd <= 0) return busy(secondsUntilUtcMidnight(runtime.now()));
  return null;
}

async function relayOr<N extends TaskName>(
  runtime: Runtime,
  name: N,
  request: TaskRequestOf<N>,
  signal: AbortSignal,
  direct: () => Promise<HandlerResult>,
): Promise<HandlerResult> {
  if (runtime.config.mode === "relay") {
    const relayed = await relayTask(runtime, name, request, signal);
    return relayed.ok ? { ok: true, data: relayed.data, inTokens: 0, outTokens: 0 } : relayed;
  }
  const blocked = modelReady(runtime);
  if (blocked) return blocked;
  return direct();
}

function reasonModels(runtime: Runtime, task: TaskName): string[] {
  const models = modelsForTask(runtime.config.reasoning, task);
  return [models.primary, models.backup];
}

async function alongsideScreen(
  runtime: Runtime,
  text: string,
  signal: AbortSignal,
  deadline: number,
): Promise<{ crisis: boolean; inTokens: number; outTokens: number }> {
  try {
    const result = await accepted(
      "safetyScreen",
      { text },
      {
        runtime,
        models: reasonModels(runtime, "safetyScreen"),
        system: systemPrompt("safetyScreen", undefined, taskNote("safetyScreen")),
        user: dataMessage({ text }, "Decide only whether this text is a self-harm or crisis signal."),
        maxTokens: 512,
        audioSeconds: 0,
        timeouts: REASON_TIMEOUTS,
        deadline,
        signal,
      },
      {},
    );
    if (!result.ok || !result.data || typeof result.data !== "object") {
      return { crisis: false, inTokens: 0, outTokens: 0 };
    }
    return {
      crisis: Boolean((result.data as { crisis?: boolean }).crisis),
      inTokens: result.inTokens,
      outTokens: result.outTokens,
    };
  } catch {
    return { crisis: false, inTokens: 0, outTokens: 0 };
  }
}

async function screenAfterTurn(
  screenPromise: Promise<{ crisis: boolean; inTokens: number; outTokens: number }>,
  control: AbortController | null,
): Promise<{ crisis: boolean; inTokens: number; outTokens: number }> {
  const empty = { crisis: false, inTokens: 0, outTokens: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  const grace = new Promise<{ crisis: boolean; inTokens: number; outTokens: number }>((resolve) => {
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      control?.abort();
      resolve(empty);
    }, SCREEN_GRACE_MS);
  });
  const finished = screenPromise.then((value) => {
    settled = true;
    if (timer) clearTimeout(timer);
    return value;
  });
  return Promise.race([finished, grace]);
}

function candidateKey(item: { brand?: string; generics: readonly string[] }): string {
  return `${(item.brand ?? "").toLowerCase()}|${item.generics.map((name) => name.toLowerCase()).join(",")}`;
}

function mergeCandidates(
  data: readonly DataCandidate[],
  ai: readonly { brand?: string; generics: readonly string[]; confidence: number; source: "data" | "ai" }[],
) {
  const seen = new Set<string>();
  const out = [];
  for (const item of [...data, ...ai]) {
    const key = candidateKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= CANDIDATE_MAX) break;
  }
  return out;
}

export async function handleTask(
  runtime: Runtime,
  name: TaskName,
  request: TaskRequestOf<TaskName> | undefined,
  signal: AbortSignal,
): Promise<HandlerResult> {
  if (name === "status") return status(runtime, signal);
  if (request === undefined) return { ok: false, error: apiError("invalid_request") };
  if (name === "safetyScreen") return screen(runtime, request as TaskRequestOf<"safetyScreen">, signal);
  if (name === "medicineNormalise") return medicine(runtime, request as TaskRequestOf<"medicineNormalise">, signal);
  if (name === "voice") return voice(runtime, request as TaskRequestOf<"voice">, signal);
  if (name === "researchLookup") return research(runtime, request as TaskRequestOf<"researchLookup">, signal);
  if (name === "liveStt") return speech(runtime, name, request as TaskRequestOf<"liveStt">, signal);
  if (name === "fullStt") return speech(runtime, name, request as TaskRequestOf<"fullStt">, signal);
  return relayOr(runtime, name, request as TaskRequestOf<typeof name>, signal, () =>
    reason(runtime, name, request as Exclude<TaskRequestOf<TaskName>, undefined>, signal),
  );
}

const GATE_SYSTEM = [
  "Listen carefully to the audio.",
  "Transcribe only clearly spoken human words (any language: English, Hindi, Hinglish).",
  "Noise (pink, brown, white), static, hiss, hum, clicks, pops, breathing, or silence are NOT speech.",
  'If there are no clearly spoken words, or you are unsure, return {"speech":false,"sample":""}.',
  'If people are speaking words, return {"speech":true,"sample":"first few words heard"}.',
  "Reply with one JSON object only.",
].join("\n");

async function speechGate(
  runtime: Runtime,
  audioBase64: string,
  format: "wav" | "mp3",
  audioSeconds: number,
  deadline: number,
  signal: AbortSignal,
): Promise<{ ok: true; hasSpeech: boolean; inTokens: number; outTokens: number } | HandlerResult> {
  let inTokens = 0;
  let outTokens = 0;
  for (let tryIndex = 0; tryIndex < 2; tryIndex += 1) {
    const left = deadline - runtime.now();
    const timeoutMs = Math.min(GATE_TIMEOUTS[tryIndex] ?? GATE_TIMEOUTS[0], left);
    if (timeoutMs < MIN_ATTEMPT_MS) return busy();
    const asked = await askModels(runtime, [SPEECH_GATE_MODEL], {
      backup: false,
      system: GATE_SYSTEM,
      user: "Are any words spoken in this audio?",
      audio: { data: audioBase64, format },
      maxTokens: GATE_TOKENS,
      audioSeconds,
      timeoutMs,
      signal,
    });
    if (!asked.ok) {
      if (asked.aborted || asked.retryAfterSeconds !== undefined || tryIndex === 1) return fromAsk(asked);
      continue;
    }
    inTokens += asked.inTokens;
    outTokens += asked.outTokens;
    if (asked.truncated) continue;
    const raw = extractJson(asked.text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const record = raw as Record<string, unknown>;
    if (typeof record.speech !== "boolean") continue;
    if (!record.speech) return { ok: true, hasSpeech: false, inTokens, outTokens };
    if (typeof record.sample === "string" && (thinSpeech(record.sample) || echoedInstruction(record.sample))) {
      return { ok: true, hasSpeech: false, inTokens, outTokens };
    }
    return { ok: true, hasSpeech: true, inTokens, outTokens };
  }
  return busy();
}

async function speech<N extends "liveStt" | "fullStt">(
  runtime: Runtime,
  name: N,
  request: TaskRequestOf<N>,
  signal: AbortSignal,
): Promise<HandlerResult> {
  const live = name === "liveStt";
  const body = request as TaskRequestOf<"liveStt"> | TaskRequestOf<"fullStt">;
  const checked = audioOf(body.format, body.audioBase64, live ? LIVE_CHUNK_MAX_SECONDS : FULL_PASS_MAX_SECONDS);
  if (!("durationMs" in checked)) return checked;
  if (checked.silent) {
    const data = live ? { text: "" } : { segments: [] };
    const parsed = parseTaskResponse(name, request, data);
    return parsed.ok ? { ok: true, data: parsed.data, inTokens: 0, outTokens: 0 } : busy();
  }
  const note = live
    ? `Decide whether a person is speaking. Noise (pink, brown, white), static, hiss, hum, steady tone, clicks, pops, breathing, or silence are NOT speech. A single letter is not speech. If there is no speech, or you are unsure, return {"speech":false,"text":""}. If there is speech, return {"speech":true,"text":"only the words you heard"}. Do not translate. Do not invent words. Do not repeat these instructions. ${HINGLISH_ROMAN_TRANSCRIPT} Hindi stays in Devanagari. Hints are spellings to prefer only if clearly heard, never words to output on their own.`
    : `Transcribe only real human speech you clearly hear in the audio. Silence, noise, hiss, hum, clicks, and pops are not speech. A single letter is not speech. If there is no speech, or you are unsure, return {"speech":false,"segments":[]}. If there is speech, return {"speech":true,"segments":[{"speaker":"doctor"|"patient"|"other","text":"only the words you heard"}]}. Only output segments where a human voice is speaking; leave noise-only stretches untranscribed and never invent dialogue. Add startMs and endMs only when both are trustworthy integers within the audio. Do not translate. Do not invent a visit. Do not repeat these instructions. ${HINGLISH_ROMAN_TRANSCRIPT} Hindi stays in Devanagari. Hints are spellings to prefer only if heard, never words to output on their own.`;
  return relayOr(runtime, name, request, signal, async () => {
    const deadline = runtime.now() + REQUEST_BUDGET_MS;
    const audioSeconds = checked.durationMs / 1000;
    const attempt: Attempt = {
      runtime,
      models: [live ? LIVE_STT_MODEL : FULL_STT_MODEL],
      system: systemPrompt(name, body.language, note),
      user: dataMessage({ language: body.language, hints: body.hints }, "Transcribe the attached audio."),
      audio: { data: body.audioBase64, format: body.format },
      maxTokens: live ? LIVE_TOKENS : FULL_TOKENS,
      audioSeconds,
      timeouts: live ? LIVE_TIMEOUTS : FULL_TIMEOUTS,
      deadline,
      signal,
    };
    const context: AcceptContext = { audioDurationMs: checked.durationMs };

    if (live) {
      const gateAbort = new AbortController();
      const liveSignal = AbortSignal.any([signal, gateAbort.signal]);
      const gatePromise = speechGate(runtime, body.audioBase64, body.format, audioSeconds, deadline, signal).then(
        (gate) => {
          if (!("hasSpeech" in gate) || !gate.hasSpeech) {
            gateAbort.abort();
          }
          return gate;
        },
      );
      const sttPromise = accepted(name, request, { ...attempt, signal: liveSignal }, context);
      const [gate, result] = await Promise.all([gatePromise, sttPromise]);
      if (!("hasSpeech" in gate)) return gate;
      const sttIn = result.ok ? result.inTokens : 0;
      const sttOut = result.ok ? result.outTokens : 0;
      if (!gate.hasSpeech) {
        const parsed = parseTaskResponse(name, request, { text: "" });
        return parsed.ok
          ? { ok: true, data: parsed.data, inTokens: gate.inTokens + sttIn, outTokens: gate.outTokens + sttOut }
          : busy();
      }
      if (!result.ok) return result;
      return {
        ok: true,
        data: result.data,
        inTokens: gate.inTokens + result.inTokens,
        outTokens: gate.outTokens + result.outTokens,
      };
    }

    const gate = await speechGate(runtime, body.audioBase64, body.format, audioSeconds, deadline, signal);
    if (!("hasSpeech" in gate)) return gate;
    if (!gate.hasSpeech) {
      const parsed = parseTaskResponse(name, request, { segments: [] });
      return parsed.ok ? { ok: true, data: parsed.data, inTokens: gate.inTokens, outTokens: gate.outTokens } : busy();
    }
    const result = await accepted(name, request, attempt, context);
    if (!result.ok) return result;
    return {
      ok: true,
      data: result.data,
      inTokens: gate.inTokens + result.inTokens,
      outTokens: gate.outTokens + result.outTokens,
    };
  });
}

function reasonInstruction(name: TaskName, request: Exclude<TaskRequestOf<TaskName>, undefined>): string {
  if (name === "therapyPrepare") {
    const ids = (request as TaskRequestOf<"therapyPrepare">).itemIds.join(", ");
    return `Reply from the data only. Every card id must be one of these item ids: ${ids}. Do not use a check-in id.`;
  }
  if (name === "visitPrepare") {
    const prep = request as TaskRequestOf<"visitPrepare">;
    return visitPrepareUserInstruction(prep.itemIds, recentVisitFacts(prep.history));
  }
  if (name === "visitCatch" || name === "sessionAfter") {
    return 'Reply from the data only. Each id list uses ids from the data, as strings or as {"id":"..."} objects.';
  }
  return "Reply from the data only.";
}

async function reason(
  runtime: Runtime,
  name: TaskName,
  request: Exclude<TaskRequestOf<TaskName>, undefined>,
  signal: AbortSignal,
): Promise<HandlerResult> {
  const note = taskNote(name);
  let mustFinish = false;
  let text = "";
  if (name === "tellTurn" || name === "mindTurn") {
    const turns = (request as TaskRequestOf<"tellTurn">).turns;
    mustFinish = userTurns(turns) >= INTERVIEW_MAX_USER_TURNS;
    text = corpus(turns);
  }
  if (name === "sessionAfter") {
    text = (request as TaskRequestOf<"sessionAfter">).transcript.segments.map((segment) => segment.text).join("\n");
  }
  const finishNote = mustFinish
    ? "The interview is over. Return done true and a complete entry or check-in. Do not ask another question. Write a short title or summary. Do not paste the whole conversation."
    : "";
  const deadline = runtime.now() + REQUEST_BUDGET_MS;
  const interview = name === "tellTurn" || name === "mindTurn";
  const screenControl = interview ? new AbortController() : null;
  const onAbort = () => screenControl?.abort();
  if (screenControl) {
    if (signal.aborted) screenControl.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  const screenPromise = screenControl
    ? alongsideScreen(runtime, text, screenControl.signal, deadline)
    : null;
  try {
    const result = await accepted(
      name,
      request,
      {
        runtime,
        models: reasonModels(runtime, name),
        system: systemPrompt(name, "language" in request ? request.language : undefined, `${note} ${finishNote}`.trim()),
        user: dataMessage(request, reasonInstruction(name, request)),
        maxTokens: interview ? INTERVIEW_TOKENS : REASON_TOKENS,
        audioSeconds: 0,
        timeouts: interview ? INTERVIEW_TIMEOUTS : REASON_TIMEOUTS,
        deadline,
        signal,
      },
      { mustFinish },
    );
    const problem = failed(result);
    if (problem) {
      screenControl?.abort();
      return problem;
    }
    if (!result.ok || result.data === null) {
      screenControl?.abort();
      return busy();
    }
    const screen = screenPromise
      ? await screenAfterTurn(screenPromise, screenControl)
      : { crisis: false, inTokens: 0, outTokens: 0 };
    if (interview || name === "sessionAfter") {
      const data = result.data as { safety: { crisis: boolean } };
      const crisis = data.safety.crisis || screen.crisis;
      return {
        ...result,
        data: withCrisis({ ...data, safety: { crisis } }, text),
        inTokens: result.inTokens + screen.inTokens,
        outTokens: result.outTokens + screen.outTokens,
      };
    }
    return result;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

async function screen(
  runtime: Runtime,
  request: TaskRequestOf<"safetyScreen">,
  signal: AbortSignal,
): Promise<HandlerResult> {
  if (crisisKeywords(request.text)) {
    const parsed = parseTaskResponse("safetyScreen", request, { crisis: true });
    return parsed.ok ? { ok: true, data: parsed.data, inTokens: 0, outTokens: 0 } : busy();
  }
  const result = await relayOr(runtime, "safetyScreen", request, signal, () =>
    accepted(
      "safetyScreen",
      request,
      {
        runtime,
        models: reasonModels(runtime, "safetyScreen"),
        system: systemPrompt("safetyScreen", undefined, taskNote("safetyScreen")),
        user: dataMessage({ text: request.text }, "Decide only whether this text is a self-harm or crisis signal."),
        maxTokens: 512,
        audioSeconds: 0,
        timeouts: REASON_TIMEOUTS,
        deadline: runtime.now() + REQUEST_BUDGET_MS,
        signal,
      },
      {},
    ),
  );
  const problem = failed(result);
  if (problem) return problem;
  if (!result.ok || !result.data || typeof result.data !== "object") return busy();
  const crisis = Boolean((result.data as { crisis?: boolean }).crisis) || crisisKeywords(request.text);
  const parsed = parseTaskResponse("safetyScreen", request, { crisis });
  return parsed.ok ? { ok: true, data: parsed.data, inTokens: result.inTokens, outTokens: result.outTokens } : busy();
}

async function medicine(
  runtime: Runtime,
  request: TaskRequestOf<"medicineNormalise">,
  signal: AbortSignal,
): Promise<HandlerResult> {
  const looked = lookupMedicine(request.phrase);
  if (looked.decisive) {
    const parsed = parseTaskResponse("medicineNormalise", request, { candidates: looked.candidates });
    return parsed.ok ? { ok: true, data: parsed.data, inTokens: 0, outTokens: 0 } : busy();
  }
  const result = await relayOr(runtime, "medicineNormalise", request, signal, () =>
    accepted(
      "medicineNormalise",
      request,
      {
        runtime,
        models: reasonModels(runtime, "medicineNormalise"),
        system: systemPrompt("medicineNormalise", request.language, taskNote("medicineNormalise")),
        user: dataMessage({ phrase: request.phrase, dataCandidates: looked.candidates }, "Normalise this medicine phrase."),
        maxTokens: 1_200,
        audioSeconds: 0,
        timeouts: REASON_TIMEOUTS,
        deadline: runtime.now() + REQUEST_BUDGET_MS,
        signal,
      },
      {},
    ),
  );
  if (!result.ok) {
    if (looked.candidates.length === 0) return result;
    const parsed = parseTaskResponse("medicineNormalise", request, { candidates: looked.candidates });
    return parsed.ok ? { ok: true, data: parsed.data, inTokens: 0, outTokens: 0 } : result;
  }
  const ai = (result.data as TaskResponseOf<"medicineNormalise"> | null)?.candidates ?? [];
  const merged = mergeCandidates(looked.candidates, ai);
  const parsed = parseTaskResponse("medicineNormalise", request, { candidates: merged });
  if (parsed.ok) return { ok: true, data: parsed.data, inTokens: result.inTokens, outTokens: result.outTokens };
  if (looked.candidates.length > 0) {
    const fallback = parseTaskResponse("medicineNormalise", request, { candidates: looked.candidates });
    if (fallback.ok) return { ok: true, data: fallback.data, inTokens: result.inTokens, outTokens: result.outTokens };
  }
  return busy();
}

async function research(
  runtime: Runtime,
  request: TaskRequestOf<"researchLookup">,
  signal: AbortSignal,
): Promise<HandlerResult> {
  if (runtime.config.mode === "relay") {
    const relayed = await relayTask(runtime, "researchLookup", request, signal);
    return relayed.ok ? { ok: true, data: relayed.data, inTokens: 0, outTokens: 0 } : relayed;
  }
  const blocked = modelReady(runtime);
  if (blocked) return blocked;
  const result = await lookupResearch(runtime, request, signal);
  return result.ok ? { ok: true, data: result.data, inTokens: result.inTokens, outTokens: result.outTokens } : result;
}

async function voice(
  runtime: Runtime,
  request: TaskRequestOf<"voice">,
  signal: AbortSignal,
): Promise<HandlerResult> {
  if (!runtime.config.voiceKey && runtime.config.mode === "relay") {
    const relayed = await relayTask(runtime, "voice", request, signal);
    return relayed.ok ? { ok: true, data: relayed.data, inTokens: 0, outTokens: 0 } : relayed;
  }
  const spoken = await speak(runtime, request, signal);
  return spoken.ok ? { ok: true, data: spoken.data, inTokens: 0, outTokens: 0 } : spoken;
}


