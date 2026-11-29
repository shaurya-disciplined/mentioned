import type { TaskResponseOf } from "@mentioned/core/contract";
import { findMentions } from "@mentioned/core/meds";
import { createStoreId, truncateSafe, type BodyEntry } from "@mentioned/core/store";

export type TellTurn = { role: "user" | "assistant"; text: string };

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

export type TellLead = "typed" | "spoken";

export type TellSession = {
  turns: TellTurn[];
  notice: string | null;
  saved: SavedPointer | null;
  offers: MedicineOffer[];
  added: string[];
  /** Words the person typed. Never the recording transcript. */
  draft: string;
  /** Full-pass transcript, or an unchecked live preview when that check failed. */
  spoken: string;
  /** Which of the two came first. Null until one of them exists. */
  lead: TellLead | null;
  /** Transcript the person edited in the box. Later chunks add only the new tail. */
  hold: string;
  /** The words in the box include a preview that was not a finished transcription. */
  unchecked: boolean;
  /**
   * The committed draft itself contains an earlier unchecked preview.
   * A later successful transcription must not clear `unchecked` or send on its own.
   */
  carriedUnchecked: boolean;
  /** The latest full pass failed and this audio is still the one to retry. */
  retryable: boolean;
  finished: boolean;
};

type TellEntry = Extract<TaskResponseOf<"tellTurn">["outcome"], { done: true }>["entry"];

const DB_NAME = "mentioned-tell-draft";
const STORE = "draft";
const KEY = "current";

let memory: TellSession = emptyTellSession();
let generation = 0;
let activeAbort: AbortController | null = null;

export function emptyTellSession(): TellSession {
  return {
    turns: [],
    notice: null,
    saved: null,
    offers: [],
    added: [],
    draft: "",
    spoken: "",
    lead: null,
    hold: "",
    unchecked: false,
    carriedUnchecked: false,
    retryable: false,
    finished: false,
  };
}

export function normalizeTellSession(value: Partial<TellSession> | null | undefined): TellSession {
  const base = emptyTellSession();
  if (!value) return base;
  const saved = value.saved ?? null;
  return {
    turns: Array.isArray(value.turns) ? value.turns : [],
    notice: typeof value.notice === "string" ? value.notice : null,
    saved,
    offers: Array.isArray(value.offers) ? value.offers : [],
    added: Array.isArray(value.added) ? value.added : [],
    draft: typeof value.draft === "string" ? value.draft : "",
    spoken: typeof value.spoken === "string" ? value.spoken : "",
    lead: value.lead === "spoken" || value.lead === "typed" ? value.lead : null,
    hold: typeof value.hold === "string" ? value.hold : "",
    unchecked: value.unchecked === true,
    carriedUnchecked: value.carriedUnchecked === true,
    retryable: value.retryable === true,
    finished: value.finished === true || saved !== null,
  };
}

function findBlock(value: string, block: string): number | null {
  let from = 0;
  while (from <= value.length) {
    const at = value.indexOf(block, from);
    if (at < 0) return null;
    const end = at + block.length;
    const beforeOk = at === 0 || value[at - 1] === "\n";
    const afterOk = end === value.length || value[end] === "\n";
    if (beforeOk && afterOk) return at;
    from = at + 1;
  }
  return null;
}

/** Typed words with one copy of the current transcript removed. Null when the person edited that transcript. */
export function typedWithoutSpoken(value: string, spoken: string): string | null {
  const speech = spoken.trim();
  if (!speech) return value;
  const at = findBlock(value, speech);
  if (at !== null) {
    const before = value.slice(0, at).replace(/\n$/, "");
    const after = value.slice(at + speech.length);
    if (!before) return after;
    if (!after) return before;
    return after.startsWith("\n") ? `${before}${after}` : `${before}\n${after}`;
  }
  if (value.startsWith(speech)) return value.slice(speech.length);
  return null;
}

export function combineOnce(typed: string, spoken: string, lead: TellLead): string {
  const speech = spoken.trim();
  if (!speech) return typed;
  if (!typed) return speech;
  if (findBlock(typed, speech) !== null) return typed;
  if (lead === "spoken") return typed.startsWith("\n") ? `${speech}${typed}` : `${speech}\n${typed}`;
  return typed.endsWith("\n") ? `${typed}${speech}` : `${typed}\n${speech}`;
}

/** Typed words and the latest transcript, joined once. A longer transcript replaces the previous one. */
export function viewWords(session: Pick<TellSession, "draft" | "spoken" | "lead" | "hold">, liveSpeech: string): string {
  const speech = (liveSpeech.trim() || session.spoken).trim();
  const hold = session.hold.trim();
  let typed = session.draft;
  let spokenPart = speech;
  if (hold && speech === hold) {
    spokenPart = "";
  } else if (hold && speech.startsWith(hold)) {
    const tail = speech.slice(hold.length).trim();
    if (!tail || typed.endsWith(tail)) return typed;
    return typed.endsWith("\n") ? `${typed}${tail}` : `${typed}\n${tail}`;
  } else if (hold && speech) {
    typed = typedWithoutSpoken(typed, hold) ?? typed;
    spokenPart = speech;
  }
  const lead = session.lead ?? (typed.trim() && spokenPart ? "typed" : "spoken");
  return combineOnce(typed, spokenPart, lead);
}

export function readTellSession(): TellSession {
  return memory;
}

export function writeTellSession(next: TellSession): void {
  memory = next;
}

export function tellGenerationNow(): number {
  return generation;
}

export function isCurrentTellTurn(id: number): boolean {
  return id === generation;
}

export function beginTellTurn(): { id: number; signal: AbortSignal } {
  generation += 1;
  activeAbort?.abort();
  activeAbort = new AbortController();
  return { id: generation, signal: activeAbort.signal };
}

export function cancelTellTurns(): void {
  generation += 1;
  activeAbort?.abort();
  activeAbort = null;
}

export function resetTellSession(): void {
  memory = emptyTellSession();
  cancelTellTurns();
  void saveTellDraft(memory);
}

export function withUserTurn(session: TellSession, text: string): TellSession {
  return { ...session, turns: [...session.turns, { role: "user", text }], notice: null };
}

export function withAssistant(session: TellSession, text: string): TellSession {
  return { ...session, turns: [...session.turns, { role: "assistant", text }], notice: null };
}

export function withNotice(session: TellSession, notice: string): TellSession {
  return { ...session, notice };
}

export function userWords(session: TellSession): string[] {
  return session.turns.filter((turn) => turn.role === "user").map((turn) => turn.text.trim()).filter(Boolean);
}

export function noteWords(session: TellSession): string[] {
  const words = userWords(session);
  const extra = viewWords(session, "").trim();
  if (extra && !words.includes(extra)) words.push(extra);
  return words;
}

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

function draftDb(): Promise<IDBDatabase | null> {
  const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!factory) return Promise.resolve(null);
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DB_NAME, 1);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

export async function loadTellDraft(): Promise<TellSession | null> {
  const db = await draftDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(KEY);
    request.onsuccess = () => {
      const value = request.result as Partial<TellSession> | undefined;
      resolve(value && Array.isArray(value.turns) ? normalizeTellSession(value) : null);
    };
    request.onerror = () => resolve(null);
  });
}

export async function saveTellDraft(session: TellSession): Promise<void> {
  const db = await draftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const next = normalizeTellSession(session);
    const keep =
      next.turns.length > 0 ||
      next.saved !== null ||
      next.notice !== null ||
      next.draft.trim() !== "" ||
      next.spoken.trim() !== "" ||
      next.finished;
    if (!keep) store.delete(KEY);
    else store.put(next, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}
