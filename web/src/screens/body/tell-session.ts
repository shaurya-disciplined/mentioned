import type { TaskResponseOf } from "@mentioned/core/contract";
import { findMentions } from "@mentioned/core/meds";
import { createStoreId, truncateSafe, type BodyEntry } from "@mentioned/core/store";
import {
  combineOnce,
  createInterviewSessionStore,
  keptTurns,
  noteWords,
  typedWithoutSpoken,
  userWords,
  viewWords,
  withAssistant,
  withNotice,
  withUserTurn,
  type InterviewLead,
  type InterviewSession,
  type InterviewTurn,
} from "../shared/interview-session";

export type TellTurn = InterviewTurn;

export type SavedPointer = {
  store: "entry" | "report" | "allergy";
  id: string;
  title: string;
  at: string;
};

export type MedicineOffer = {
  phrase: string;
  doseAsSaid?: string;
  timingAsSaid?: string;
};

export type TellLead = InterviewLead;

export type TellExtra = {
  offers: MedicineOffer[];
  added: string[];
};

type TellEntry = Extract<TaskResponseOf<"tellTurn">["outcome"], { done: true }>["entry"];

export type TellSession = InterviewSession<SavedPointer, TellEntry, TellExtra>;

function defaultTellExtra(): TellExtra {
  return { offers: [], added: [] };
}

function normalizeTellExtra(raw: unknown): TellExtra {
  if (!raw || typeof raw !== "object") return defaultTellExtra();
  const record = raw as Partial<TellExtra>;
  return {
    offers: Array.isArray(record.offers) ? record.offers : [],
    added: Array.isArray(record.added) ? record.added : [],
  };
}

export const tellSessionStore = createInterviewSessionStore<SavedPointer, TellEntry, TellExtra>({
  dbName: "mentioned-tell-draft",
  defaultExtra: defaultTellExtra,
  normalizeExtra: normalizeTellExtra,
});

export function emptyTellSession(): TellSession {
  return tellSessionStore.empty();
}

export function normalizeTellSession(value: Partial<TellSession> | null | undefined): TellSession {
  return tellSessionStore.normalize(value);
}

export function readTellSession(): TellSession {
  return tellSessionStore.read();
}

export function writeTellSession(next: TellSession): void {
  tellSessionStore.write(next);
}

export function tellGenerationNow(): number {
  return tellSessionStore.generationNow();
}

export function isCurrentTellTurn(id: number): boolean {
  return tellSessionStore.isCurrentTurn(id);
}

export function beginTellTurn(): { id: number; signal: AbortSignal } {
  return tellSessionStore.beginTurn();
}

export function cancelTellTurns(): void {
  tellSessionStore.cancelTurns();
}

export function resetTellSession(): void {
  tellSessionStore.reset();
}

export function loadTellDraft(): Promise<TellSession | null> {
  return tellSessionStore.loadDraft();
}

export function saveTellDraft(session: TellSession): Promise<void> {
  return tellSessionStore.saveDraft(session);
}

export {
  combineOnce,
  noteWords,
  typedWithoutSpoken,
  userWords,
  viewWords,
  withAssistant,
  withNotice,
  withUserTurn,
};

export function plainNoteEntry(session: TellSession, now: string): BodyEntry | null {
  const words = noteWords(session);
  const first = words[0];
  if (!first) return null;
  return {
    id: createStoreId("ent"),
    at: now,
    kind: "other",
    title: truncateSafe(first, 200),
    notes: words.join("\n"),
    conversation: keptTurns(session),
    createdAt: now,
    updatedAt: now,
  };
}

export function offersFromTell(userText: string, entry: TellEntry): MedicineOffer[] {
  const offers: MedicineOffer[] = [];
  const seen = new Set<string>();
  const push = (phrase: string, doseAsSaid?: string, timingAsSaid?: string) => {
    const cleaned = phrase.trim();
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) return;
    seen.add(key);
    offers.push({
      phrase: cleaned,
      ...(doseAsSaid ? { doseAsSaid } : {}),
      ...(timingAsSaid ? { timingAsSaid } : {}),
    });
  };
  for (const medicine of entry.medicines ?? []) {
    push(medicine.name, medicine.doseAsSaid, medicine.timingAsSaid);
  }
  for (const mention of findMentions(userText)) {
    push(mention.name);
  }
  return offers;
}
