export type InterviewTurn = { role: "user" | "assistant"; text: string };

export type InterviewLead = "typed" | "spoken";

export type StashedOutcome<TDone> =
  | { done: false; question: string }
  | { done: true; data: TDone };

export type InterviewSession<TSaved, TDone, TExtra> = {
  turns: InterviewTurn[];
  notice: string | null;
  saved: TSaved | null;
  extra: TExtra;
  /** Words the person typed. Never the recording transcript. */
  draft: string;
  /** Full-pass transcript, or an unchecked live preview when that check failed. */
  spoken: string;
  /** Which of the two came first. Null until one of them exists. */
  lead: InterviewLead | null;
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
  /** Interview is paused after a crisis signal until the person chooses how to proceed. */
  crisisPaused: boolean;
  /** User turns before this index were already acknowledged after a crisis pause. */
  acknowledgedTurns: number;
  /** Outcome returned by the server while paused; held until the person chooses Continue. */
  stashedOutcome: StashedOutcome<TDone> | null;
  /** The person chose "Stop for now" at a crisis pause and may still save their words as a plain note. */
  stoppedAtPause: boolean;
};

const STORE = "draft";
const KEY = "current";

export function emptyInterviewSession<TSaved, TDone, TExtra>(
  defaultExtra: () => TExtra,
): InterviewSession<TSaved, TDone, TExtra> {
  return {
    turns: [],
    notice: null,
    saved: null,
    extra: defaultExtra(),
    draft: "",
    spoken: "",
    lead: null,
    hold: "",
    unchecked: false,
    carriedUnchecked: false,
    retryable: false,
    finished: false,
    crisisPaused: false,
    acknowledgedTurns: 0,
    stashedOutcome: null,
    stoppedAtPause: false,
  };
}

export function normalizeInterviewSession<TSaved, TDone, TExtra>(
  value: Partial<InterviewSession<TSaved, TDone, TExtra>> | null | undefined,
  defaultExtra: () => TExtra,
  normalizeExtra: (raw: unknown) => TExtra,
): InterviewSession<TSaved, TDone, TExtra> {
  const base = emptyInterviewSession<TSaved, TDone, TExtra>(defaultExtra);
  if (!value) return base;
  const saved = value.saved ?? null;
  const rawStashed = value.stashedOutcome as Partial<StashedOutcome<TDone>> | null | undefined;
  let stashedOutcome: StashedOutcome<TDone> | null = null;
  if (rawStashed && typeof rawStashed === "object") {
    if (rawStashed.done === false && typeof rawStashed.question === "string") {
      stashedOutcome = { done: false, question: rawStashed.question };
    } else if (rawStashed.done === true && "data" in rawStashed && rawStashed.data !== undefined) {
      stashedOutcome = { done: true, data: rawStashed.data };
    }
  }
  return {
    turns: Array.isArray(value.turns) ? value.turns : [],
    notice: typeof value.notice === "string" ? value.notice : null,
    saved,
    extra: normalizeExtra(value.extra),
    draft: typeof value.draft === "string" ? value.draft : "",
    spoken: typeof value.spoken === "string" ? value.spoken : "",
    lead: value.lead === "spoken" || value.lead === "typed" ? value.lead : null,
    hold: typeof value.hold === "string" ? value.hold : "",
    unchecked: value.unchecked === true,
    carriedUnchecked: value.carriedUnchecked === true,
    retryable: value.retryable === true,
    finished: value.finished === true || saved !== null,
    crisisPaused: value.crisisPaused === true,
    acknowledgedTurns:
      typeof value.acknowledgedTurns === "number" && Number.isFinite(value.acknowledgedTurns) && value.acknowledgedTurns >= 0
        ? Math.floor(value.acknowledgedTurns)
        : 0,
    stashedOutcome,
    stoppedAtPause: value.stoppedAtPause === true && saved === null,
  };
}

export function interviewSessionHasContent<TSaved, TDone, TExtra>(
  value: InterviewSession<TSaved, TDone, TExtra>,
): boolean {
  return (
    value.turns.length > 0 ||
    value.saved !== null ||
    value.notice !== null ||
    value.draft.trim() !== "" ||
    value.spoken.trim() !== "" ||
    value.finished ||
    value.crisisPaused
  );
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

export function combineOnce(typed: string, spoken: string, lead: InterviewLead): string {
  const speech = spoken.trim();
  if (!speech) return typed;
  if (!typed) return speech;
  if (findBlock(typed, speech) !== null) return typed;
  if (lead === "spoken") return typed.startsWith("\n") ? `${speech}${typed}` : `${speech}\n${typed}`;
  return typed.endsWith("\n") ? `${typed}${speech}` : `${typed}\n${speech}`;
}

/** Typed words and the latest transcript, joined once. A longer transcript replaces the previous one. */
export function viewWords(
  session: Pick<InterviewSession<unknown, unknown, unknown>, "draft" | "spoken" | "lead" | "hold">,
  liveSpeech: string,
): string {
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

export function withUserTurn<TSaved, TDone, TExtra>(
  session: InterviewSession<TSaved, TDone, TExtra>,
  text: string,
): InterviewSession<TSaved, TDone, TExtra> {
  return { ...session, turns: [...session.turns, { role: "user", text }], notice: null };
}

export function withAssistant<TSaved, TDone, TExtra>(
  session: InterviewSession<TSaved, TDone, TExtra>,
  text: string,
): InterviewSession<TSaved, TDone, TExtra> {
  return { ...session, turns: [...session.turns, { role: "assistant", text }], notice: null };
}

export function withNotice<TSaved, TDone, TExtra>(
  session: InterviewSession<TSaved, TDone, TExtra>,
  notice: string,
): InterviewSession<TSaved, TDone, TExtra> {
  return { ...session, notice };
}

export function userWords<TSaved, TDone, TExtra>(
  session: Pick<InterviewSession<TSaved, TDone, TExtra>, "turns">,
): string[] {
  return session.turns
    .filter((turn) => turn.role === "user")
    .map((turn) => turn.text.trim())
    .filter(Boolean);
}

export function noteWords<TSaved, TDone, TExtra>(
  session: Pick<InterviewSession<TSaved, TDone, TExtra>, "turns" | "draft" | "spoken" | "lead" | "hold">,
): string[] {
  const words = userWords(session);
  const extra = viewWords(session, "").trim();
  if (extra && !words.includes(extra)) words.push(extra);
  return words;
}

/** The conversation as it happened, plus any words still in the box, to keep with the saved record. */
export function keptTurns<TSaved, TDone, TExtra>(
  session: Pick<InterviewSession<TSaved, TDone, TExtra>, "turns" | "draft" | "spoken" | "lead" | "hold">,
): InterviewTurn[] {
  const turns = session.turns.map((turn) => ({ role: turn.role, text: turn.text }));
  const extra = viewWords(session, "").trim();
  if (extra && !userWords(session).includes(extra)) turns.push({ role: "user", text: extra });
  return turns;
}

/** Words that New chat would throw away: said or typed, and not saved as a record yet. */
export function hasUnsavedWords<TSaved, TDone, TExtra>(
  session: Pick<InterviewSession<TSaved, TDone, TExtra>, "turns" | "draft" | "spoken" | "lead" | "hold" | "saved">,
): boolean {
  return session.saved === null ? noteWords(session).length > 0 : viewWords(session, "").trim() !== "";
}

export function unacknowledgedUserText<TSaved, TDone, TExtra>(
  session: Pick<InterviewSession<TSaved, TDone, TExtra>, "turns" | "acknowledgedTurns">,
): string {
  const start = Math.max(0, Math.min(session.acknowledgedTurns, session.turns.length));
  return session.turns
    .slice(start)
    .filter((turn) => turn.role === "user")
    .map((turn) => turn.text.trim())
    .filter(Boolean)
    .join("\n");
}

function openDraftDb(dbName: string): Promise<IDBDatabase | null> {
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
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

export type InterviewSessionStore<TSaved, TDone, TExtra> = {
  empty: () => InterviewSession<TSaved, TDone, TExtra>;
  normalize: (
    value: Partial<InterviewSession<TSaved, TDone, TExtra>> | null | undefined,
  ) => InterviewSession<TSaved, TDone, TExtra>;
  read: () => InterviewSession<TSaved, TDone, TExtra>;
  write: (next: InterviewSession<TSaved, TDone, TExtra>) => void;
  generationNow: () => number;
  isCurrentTurn: (id: number) => boolean;
  beginTurn: () => { id: number; signal: AbortSignal };
  cancelTurns: () => void;
  reset: () => void;
  loadDraft: () => Promise<InterviewSession<TSaved, TDone, TExtra> | null>;
  saveDraft: (session: InterviewSession<TSaved, TDone, TExtra>) => Promise<void>;
};

export function createInterviewSessionStore<TSaved, TDone, TExtra>(options: {
  dbName: string;
  defaultExtra: () => TExtra;
  normalizeExtra: (raw: unknown) => TExtra;
}): InterviewSessionStore<TSaved, TDone, TExtra> {
  const empty = () => emptyInterviewSession<TSaved, TDone, TExtra>(options.defaultExtra);
  const normalize = (value: Partial<InterviewSession<TSaved, TDone, TExtra>> | null | undefined) =>
    normalizeInterviewSession<TSaved, TDone, TExtra>(value, options.defaultExtra, options.normalizeExtra);

  let memory = empty();
  let generation = 0;
  let activeAbort: AbortController | null = null;

  const saveDraft = async (session: InterviewSession<TSaved, TDone, TExtra>): Promise<void> => {
    const db = await openDraftDb(options.dbName);
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const next = normalize(session);
      if (!interviewSessionHasContent(next)) store.delete(KEY);
      else store.put(next, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  };

  const loadDraft = async (): Promise<InterviewSession<TSaved, TDone, TExtra> | null> => {
    const db = await openDraftDb(options.dbName);
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => {
        const value = request.result as Partial<InterviewSession<TSaved, TDone, TExtra>> | undefined;
        resolve(value && Array.isArray(value.turns) ? normalize(value) : null);
      };
      request.onerror = () => resolve(null);
    });
  };

  const cancelTurns = (): void => {
    generation += 1;
    activeAbort?.abort();
    activeAbort = null;
  };

  return {
    empty,
    normalize,
    read: () => memory,
    write: (next) => {
      memory = next;
    },
    generationNow: () => generation,
    isCurrentTurn: (id) => id === generation,
    beginTurn: () => {
      generation += 1;
      activeAbort?.abort();
      activeAbort = new AbortController();
      return { id: generation, signal: activeAbort.signal };
    },
    cancelTurns,
    reset: () => {
      memory = empty();
      cancelTurns();
      void saveDraft(memory);
    },
    loadDraft,
    saveDraft,
  };
}
