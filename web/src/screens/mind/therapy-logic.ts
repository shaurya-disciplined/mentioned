import {
  BRIEF_ITEM_MAX,
  SEGMENT_TEXT_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_SEGMENTS,
  VISIT_MAX_MS,
  type ApiError,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import {
  createStoreId,
  truncateSafe,
  type Language,
  type TherapySessionRecord,
  type TherapySuggestedItem,
  type TherapyTopic,
  type TranscriptSegment,
} from "@mentioned/core/store";
import type { ApiResult } from "../../api/client";
import type { FullPassResult, LiveChunkEntry } from "../../audio";

export type TherapyStage = "prepare" | "live" | "after";

export type TherapyBriefInfo = {
  sinceLastSession: TherapyTopic[];
  tried: TherapyTopic[];
};

export type TherapyAfterState = {
  crisisPaused: boolean;
  crisisAcknowledged: boolean;
  stoppedWithoutNotes: boolean;
  plainNoteSaved: boolean;
  stashedAfter: TaskResponseOf<"sessionAfter"> | null;
  pendingAfterCall: boolean;
};

const PREP_DB = "mentioned-therapy-prep";
const PREP_STORE = "briefInfo";
let briefMemory = new Map<string, TherapyBriefInfo>();

const AFTER_DB = "mentioned-therapy-after-state";
const AFTER_STORE = "state";
let afterMemory = new Map<string, TherapyAfterState>();

function openDb(dbName: string, storeName: string): Promise<IDBDatabase | null> {
  const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!factory) return Promise.resolve(null);
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(dbName, 1);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

function emptyBriefInfo(): TherapyBriefInfo {
  return { sinceLastSession: [], tried: [] };
}

function normalizeTopics(raw: unknown): TherapyTopic[] {
  if (!Array.isArray(raw)) return [];
  const out: TherapyTopic[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Partial<TherapyTopic>;
    if (typeof record.id === "string" && typeof record.text === "string" && record.text.trim()) {
      out.push({ id: record.id, text: record.text.trim() });
    }
  }
  return out;
}

export async function loadTherapyBriefInfo(sessionId: string): Promise<TherapyBriefInfo> {
  const cached = briefMemory.get(sessionId);
  const db = await openDb(PREP_DB, PREP_STORE);
  if (!db) return cached ?? emptyBriefInfo();
  const loaded = await new Promise<TherapyBriefInfo | null>((resolve) => {
    const tx = db.transaction(PREP_STORE, "readonly");
    const req = tx.objectStore(PREP_STORE).get(sessionId);
    req.onsuccess = () => {
      const val = req.result as Partial<TherapyBriefInfo> | undefined;
      if (!val || typeof val !== "object") {
        resolve(null);
        return;
      }
      resolve({
        sinceLastSession: normalizeTopics(val.sinceLastSession),
        tried: normalizeTopics(val.tried),
      });
    };
    req.onerror = () => resolve(null);
  });
  if (loaded) {
    briefMemory.set(sessionId, loaded);
    return loaded;
  }
  return cached ?? emptyBriefInfo();
}

export async function saveTherapyBriefInfo(sessionId: string, info: TherapyBriefInfo): Promise<void> {
  briefMemory.set(sessionId, info);
  const db = await openDb(PREP_DB, PREP_STORE);
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(PREP_STORE, "readwrite");
    const store = tx.objectStore(PREP_STORE);
    if (info.sinceLastSession.length === 0 && info.tried.length === 0) store.delete(sessionId);
    else store.put(info, sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

export async function deleteTherapyBriefInfo(sessionId: string): Promise<void> {
  briefMemory.delete(sessionId);
  const db = await openDb(PREP_DB, PREP_STORE);
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(PREP_STORE, "readwrite");
    tx.objectStore(PREP_STORE).delete(sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

export function defaultTherapyAfterState(): TherapyAfterState {
  return {
    crisisPaused: false,
    crisisAcknowledged: false,
    stoppedWithoutNotes: false,
    plainNoteSaved: false,
    stashedAfter: null,
    pendingAfterCall: false,
  };
}

function normalizeAfterState(raw: unknown): TherapyAfterState {
  const base = defaultTherapyAfterState();
  if (!raw || typeof raw !== "object") return base;
  const val = raw as Partial<TherapyAfterState>;
  return {
    crisisPaused: val.crisisPaused === true,
    crisisAcknowledged: val.crisisAcknowledged === true,
    stoppedWithoutNotes: val.stoppedWithoutNotes === true,
    plainNoteSaved: val.plainNoteSaved === true,
    stashedAfter: val.stashedAfter && typeof val.stashedAfter === "object" ? val.stashedAfter : null,
    pendingAfterCall: val.pendingAfterCall === true,
  };
}

export async function loadTherapyAfterState(sessionId: string): Promise<TherapyAfterState> {
  const cached = afterMemory.get(sessionId);
  const db = await openDb(AFTER_DB, AFTER_STORE);
  if (!db) return cached ?? defaultTherapyAfterState();
  const loaded = await new Promise<TherapyAfterState | null>((resolve) => {
    const tx = db.transaction(AFTER_STORE, "readonly");
    const req = tx.objectStore(AFTER_STORE).get(sessionId);
    req.onsuccess = () => {
      resolve(req.result ? normalizeAfterState(req.result) : null);
    };
    req.onerror = () => resolve(null);
  });
  if (loaded) {
    afterMemory.set(sessionId, loaded);
    return loaded;
  }
  return cached ?? defaultTherapyAfterState();
}

export async function saveTherapyAfterState(sessionId: string, state: TherapyAfterState): Promise<void> {
  const next = normalizeAfterState(state);
  afterMemory.set(sessionId, next);
  const db = await openDb(AFTER_DB, AFTER_STORE);
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(AFTER_STORE, "readwrite");
    const store = tx.objectStore(AFTER_STORE);
    const keep =
      next.crisisPaused ||
      next.crisisAcknowledged ||
      next.stoppedWithoutNotes ||
      next.plainNoteSaved ||
      next.stashedAfter !== null ||
      next.pendingAfterCall;
    if (!keep) store.delete(sessionId);
    else store.put(next, sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

export async function deleteTherapyAfterState(sessionId: string): Promise<void> {
  afterMemory.delete(sessionId);
  const db = await openDb(AFTER_DB, AFTER_STORE);
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(AFTER_STORE, "readwrite");
    tx.objectStore(AFTER_STORE).delete(sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

async function clearStore(dbName: string, storeName: string): Promise<void> {
  const db = await openDb(dbName, storeName);
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

export function resetTherapyPrepCache(): void {
  briefMemory = new Map();
  afterMemory = new Map();
  void clearStore(PREP_DB, PREP_STORE);
  void clearStore(AFTER_DB, AFTER_STORE);
}

export function createTopicIds(count = 20): string[] {
  const safeCount = Math.max(1, Math.min(BRIEF_ITEM_MAX, count));
  return Array.from({ length: safeCount }, () => createStoreId("top"));
}

/**
 * Only "What to bring up" items and the person's own existing topics belong in `plannedTopics`.
 * "What happened since last time" and "What was tried" stay in informational `briefInfo`.
 */
export function mergeTherapyPrepareResult(input: {
  existingPlannedTopics: readonly TherapyTopic[];
  aiResponse: TaskResponseOf<"therapyPrepare">;
  allowedSentIds: ReadonlySet<string>;
}): { plannedTopics: TherapyTopic[]; briefInfo: TherapyBriefInfo } {
  const seenIds = new Set<string>();
  const seenPlannedText = new Set<string>();
  const plannedTopics: TherapyTopic[] = [];

  for (const item of input.aiResponse.bringUp) {
    if (!input.allowedSentIds.has(item.id) || seenIds.has(item.id)) continue;
    const text = item.text.trim();
    const key = text.toLowerCase();
    if (!text || seenPlannedText.has(key)) continue;
    seenIds.add(item.id);
    seenPlannedText.add(key);
    plannedTopics.push({ id: item.id, text });
  }

  for (const topic of input.existingPlannedTopics) {
    const text = topic.text.trim();
    const key = text.toLowerCase();
    if (!text || seenIds.has(topic.id) || seenPlannedText.has(key)) continue;
    seenIds.add(topic.id);
    seenPlannedText.add(key);
    plannedTopics.push({ id: topic.id, text });
  }

  const collectInfo = (items: readonly { id: string; text: string }[]): TherapyTopic[] => {
    const out: TherapyTopic[] = [];
    const seenInfoText = new Set<string>();
    for (const item of items) {
      if (!input.allowedSentIds.has(item.id) || seenIds.has(item.id)) continue;
      const text = item.text.trim();
      const key = text.toLowerCase();
      if (!text || seenInfoText.has(key)) continue;
      seenIds.add(item.id);
      seenInfoText.add(key);
      out.push({ id: item.id, text });
    }
    return out;
  };

  return {
    plannedTopics: plannedTopics.slice(0, BRIEF_ITEM_MAX),
    briefInfo: {
      sinceLastSession: collectInfo(input.aiResponse.sinceLastSession),
      tried: collectInfo(input.aiResponse.tried),
    },
  };
}

function clampMs(value: number, min = 0): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(VISIT_MAX_MS, Math.round(value)));
}

export function boundTranscriptSegments(segments: readonly TranscriptSegment[]): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  let charBudget = TRANSCRIPT_MAX_CHARS;
  for (const seg of segments.slice(0, TRANSCRIPT_MAX_SEGMENTS)) {
    if (charBudget <= 0) break;
    const text = truncateSafe(seg.text.replaceAll("\u0000", "").trim(), SEGMENT_TEXT_MAX_CHARS).trim();
    if (!text) continue;
    const startMs = seg.startMs !== undefined ? clampMs(seg.startMs) : undefined;
    const endMs = seg.endMs !== undefined ? clampMs(seg.endMs, startMs ?? 0) : undefined;
    const boundedText = text.length <= charBudget ? text : truncateSafe(text, charBudget);
    if (!boundedText) break;
    out.push({
      speaker: seg.speaker,
      text: boundedText,
      ...(startMs !== undefined ? { startMs } : {}),
      ...(endMs !== undefined ? { endMs } : {}),
    });
    charBudget -= boundedText.length;
  }
  return out;
}

export type FullPassClassification =
  | { kind: "done"; segments: TranscriptSegment[] }
  | { kind: "empty" }
  | { kind: "failed"; error?: ApiError };

export function classifyTherapyFullPass(result: FullPassResult | null): FullPassClassification {
  if (!result || result.partial || result.missingParts.length > 0) {
    const firstError = result?.missingParts.find((part) => part.error)?.error;
    return { kind: "failed", ...(firstError ? { error: firstError } : {}) };
  }
  const bounded = boundTranscriptSegments(result.segments);
  if (bounded.length === 0) return { kind: "empty" };
  return { kind: "done", segments: bounded };
}

export function buildLiveSessionTranscript(
  liveChunks: readonly LiveChunkEntry[],
  liveTranscript: string,
): TaskRequestOf<"sessionCheck">["transcript"] {
  const done = liveChunks
    .filter((chunk) => chunk.status === "done" && chunk.text.trim().length > 0)
    .slice()
    .sort((a, b) => a.index - b.index);
  const rawSegments: TranscriptSegment[] = done.map((chunk) => ({
    speaker: "patient",
    text: chunk.text.trim(),
    startMs: clampMs(chunk.startMs),
    endMs: Math.max(clampMs(chunk.startMs), clampMs(chunk.endMs)),
  }));
  const trimmedLive = liveTranscript.trim();
  const joined = rawSegments.map((s) => s.text).join(" ");
  if (trimmedLive && !joined.includes(trimmedLive)) {
    rawSegments.push({ speaker: "patient", text: trimmedLive });
  }
  return { segments: boundTranscriptSegments(rawSegments) };
}

export function applySessionAfterToRecord(input: {
  session: TherapySessionRecord;
  after: TaskResponseOf<"sessionAfter">;
  sentTopicIds: ReadonlySet<string>;
  now: string;
}): TherapySessionRecord {
  const topicsNotReached = input.after.topicsNotReached
    .filter((ref) => input.sentTopicIds.has(ref.id))
    .map((ref) => ({ id: ref.id }));

  const suggestedToTry: TherapySuggestedItem[] = input.after.therapistSaidToTry.map((item) => ({
    id: createStoreId("try"),
    text: item.text,
    quote: item.quote,
    tried: false,
  }));

  return {
    ...input.session,
    status: "completed",
    notes: input.after.notes.map((n) => ({ text: n.text, quote: n.quote })),
    topicsNotReached,
    suggestedToTry,
    reflectionPrompt: input.after.reflectionPrompt,
    updatedAt: input.now,
  };
}

export function formatSessionDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export type TopicCheckStatus = { id: string; raised: boolean; quote?: string };

/** Once a planned topic is raised in a session (with its quote), it stays raised. */
export function mergeTopicChecks(
  existing: readonly TopicCheckStatus[],
  incoming: readonly TopicCheckStatus[],
  allowedIds: ReadonlySet<string>,
): TopicCheckStatus[] {
  const byId = new Map<string, TopicCheckStatus>();
  for (const item of existing) {
    if (allowedIds.has(item.id) && item.raised) {
      byId.set(item.id, item);
    }
  }
  for (const item of incoming) {
    if (!allowedIds.has(item.id)) continue;
    const prev = byId.get(item.id);
    if (prev?.raised) continue;
    if (item.raised) {
      byId.set(item.id, {
        id: item.id,
        raised: true,
        ...(item.quote ? { quote: item.quote } : {}),
      });
    } else if (!prev) {
      byId.set(item.id, { id: item.id, raised: false });
    }
  }
  return Array.from(byId.values());
}

/** Show a quote only when it differs from the note or suggestion text. */
export function quoteDiffers(text: string, quote: string | undefined): boolean {
  if (!quote || !quote.trim()) return false;
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  return normalize(text) !== normalize(quote);
}

export function sessionHappenedDateIso(session: Pick<TherapySessionRecord, "status" | "at" | "scheduledAt" | "transcriptSegments">): string {
  if (session.status === "completed" || session.transcriptSegments.length > 0) {
    return session.at;
  }
  return session.scheduledAt ?? session.at;
}

/**
 * Throttled, non-overlapping live sessionCheck scheduler for Pause check reminders.
 */
export class SessionCheckScheduler {
  private readonly throttleMs: number;
  private readonly callCheck: (
    request: TaskRequestOf<"sessionCheck">,
  ) => Promise<ApiResult<TaskResponseOf<"sessionCheck">>>;
  private readonly onTopics: (topics: TopicCheckStatus[]) => void;
  private readonly onError: (error: ApiError | null) => void;

  private inFlight = false;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastStartedAt = Number.NEGATIVE_INFINITY;
  private latestPayload: {
    language: Language;
    topics: TherapyTopic[];
    transcript: TaskRequestOf<"sessionCheck">["transcript"];
  } | null = null;
  private lastTranscriptText = "";

  constructor(options: {
    throttleMs?: number;
    callCheck: (
      request: TaskRequestOf<"sessionCheck">,
    ) => Promise<ApiResult<TaskResponseOf<"sessionCheck">>>;
    onTopics: (topics: TopicCheckStatus[]) => void;
    onError: (error: ApiError | null) => void;
  }) {
    this.throttleMs = options.throttleMs ?? 6000;
    this.callCheck = options.callCheck;
    this.onTopics = options.onTopics;
    this.onError = options.onError;
  }

  update(payload: {
    language: Language;
    topics: readonly TherapyTopic[];
    transcript: TaskRequestOf<"sessionCheck">["transcript"];
  }): void {
    if (this.disposed || payload.topics.length === 0 || payload.transcript.segments.length === 0) return;
    const text = payload.transcript.segments.map((s) => s.text).join("\n");
    if (text === this.lastTranscriptText) return;
    this.latestPayload = {
      language: payload.language,
      topics: payload.topics.slice(0, BRIEF_ITEM_MAX),
      transcript: payload.transcript,
    };
    this.schedule(this.throttleMs);
  }

  private schedule(minWaitMs: number): void {
    if (this.disposed || this.inFlight || !this.latestPayload) return;
    const waitMs = Math.max(0, minWaitMs - (Date.now() - this.lastStartedAt));
    if (waitMs === 0) {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      void this.flush();
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, waitMs);
    }
  }

  async flush(): Promise<void> {
    if (this.disposed || this.inFlight || !this.latestPayload) return;
    const snap = this.latestPayload;
    const snapText = snap.transcript.segments.map((s) => s.text).join("\n");
    if (snapText === this.lastTranscriptText) return;

    this.inFlight = true;
    this.lastStartedAt = Date.now();
    try {
      const sentIds = new Set(snap.topics.map((t) => t.id));
      const res = await this.callCheck(snap);
      if (this.disposed) return;
      if (res.ok) {
        this.lastTranscriptText = snapText;
        this.onError(null);
        this.onTopics(
          res.data.topics.filter((topic) => sentIds.has(topic.id)),
        );
      } else {
        this.onError(res.error);
      }
    } catch {
      // Keep recording uninterrupted
    } finally {
      this.inFlight = false;
      if (!this.disposed && this.latestPayload) {
        const currentText = this.latestPayload.transcript.segments.map((s) => s.text).join("\n");
        if (currentText !== this.lastTranscriptText) {
          this.schedule(this.throttleMs);
        }
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.latestPayload = null;
  }
}
