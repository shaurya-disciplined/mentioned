import { SUMMARY_MAX_CHARS, TEXT_MAX_CHARS, type TaskResponseOf } from "@mentioned/core/contract";
import { createStoreId, truncateSafe, type MindCheckInRecord } from "@mentioned/core/store";
import {
  createInterviewSessionStore,
  type InterviewSession,
} from "../shared/interview-session";

export type MindCheckInResult = Extract<TaskResponseOf<"mindTurn">["outcome"], { done: true }>["checkIn"];

export type SavedCheckInPointer = {
  id: string;
  summary: string;
  at: string;
};

export type MindExtra = Record<string, never>;

export type MindSession = InterviewSession<SavedCheckInPointer, MindCheckInResult, MindExtra>;

function defaultMindExtra(): MindExtra {
  return {};
}

export const mindSessionStore = createInterviewSessionStore<SavedCheckInPointer, MindCheckInResult, MindExtra>({
  dbName: "mentioned-mind-draft",
  defaultExtra: defaultMindExtra,
  normalizeExtra: defaultMindExtra,
});

export function emptyMindSession(): MindSession {
  return mindSessionStore.empty();
}

export function readMindSession(): MindSession {
  return mindSessionStore.read();
}

export function writeMindSession(next: MindSession): void {
  mindSessionStore.write(next);
}

export function resetMindSession(): void {
  mindSessionStore.reset();
}

export function loadMindDraft(): Promise<MindSession | null> {
  return mindSessionStore.loadDraft();
}

export function checkInFromResult(data: MindCheckInResult, clock: string): MindCheckInRecord {
  return {
    id: createStoreId("chk"),
    at: clock,
    ...(data.mood ? { mood: data.mood } : {}),
    ...(data.sleep ? { sleep: data.sleep } : {}),
    ...(data.energy ? { energy: data.energy } : {}),
    ...(data.stress ? { stress: data.stress } : {}),
    themes: data.themes ?? [],
    ...(data.whatHappened ? { whatHappened: data.whatHappened } : {}),
    summary: data.summary,
    createdAt: clock,
    updatedAt: clock,
  };
}

export function plainCheckInRecord(words: readonly string[], clock: string): MindCheckInRecord | null {
  const joined = words.map((w) => w.trim()).filter(Boolean).join("\n");
  if (!joined) return null;
  return {
    id: createStoreId("chk"),
    at: clock,
    themes: [],
    whatHappened: truncateSafe(joined, TEXT_MAX_CHARS),
    summary: truncateSafe(joined, SUMMARY_MAX_CHARS),
    createdAt: clock,
    updatedAt: clock,
  };
}
