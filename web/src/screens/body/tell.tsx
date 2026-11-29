import { useEffect, useMemo, useRef, useState } from "react";
import { KNOWN_MEDICINE_MAX, TITLE_MAX_CHARS, type TaskResponseOf } from "@mentioned/core/contract";
import {
  createStoreId,
  truncateSafe,
  type AllergyRecord,
  type BodyEntry,
  type Language,
  type ReportRecord,
} from "@mentioned/core/store";
import {
  useAudioController,
  type AudioControllerState,
  type FullPassResult,
  type StartRecordingOptions,
} from "../../audio";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { TextField } from "../../ui/field";
import { Screen } from "../../ui/screen";
import { useCrisis } from "../../ui/crisis";
import { useStoreQuery } from "../../store";
import { useScreenServices } from "../services";
import { blankToUndefined, dayLabel } from "./format";
import { MedicineMatch } from "./medicine-match";
import {
  beginTellTurn,
  cancelTellTurns,
  emptyTellSession,
  isCurrentTellTurn,
  loadTellDraft,
  normalizeTellSession,
  noteWords,
  offersFromTell,
  plainNoteEntry,
  readTellSession,
  resetTellSession,
  saveTellDraft,
  typedWithoutSpoken,
  userWords,
  viewWords,
  withAssistant,
  withNotice,
  withUserTurn,
  writeTellSession,
  type MedicineOffer,
  type SavedPointer,
  type TellSession,
} from "./tell-session";

type TellEntry = Extract<TaskResponseOf<"tellTurn">["outcome"], { done: true }>["entry"];

export type TellPass = {
  outcome: "done" | "empty" | "failed";
  transcript: string;
};

export function classifyFullPass(result: FullPassResult | null, state: AudioControllerState): TellPass {
  const preview = state.liveTranscript.trim();
  const text = (result?.segments ?? []).map((segment) => segment.text.trim()).filter(Boolean).join(" ").trim();
  const failed =
    !result ||
    state.fullPassStatus === "failed" ||
    state.fullPassStatus === "partial" ||
    result.partial ||
    result.missingParts.length > 0;
  if (!result && !state.hasRecordedAudio && state.fullPassStatus !== "failed" && state.fullPassStatus !== "partial") {
    return { outcome: "empty", transcript: "" };
  }
  if (failed) return { outcome: "failed", transcript: preview };
  if (!text) return { outcome: "empty", transcript: "" };
  return { outcome: "done", transcript: text };
}

export type TellMic = {
  view: AudioControllerState;
  getSnapshot: () => AudioControllerState;
  start: (options: StartRecordingOptions) => Promise<boolean>;
  stop: () => Promise<TellPass>;
  retryFailed: () => Promise<TellPass>;
  discardRecording?: () => Promise<void>;
  prepareReturn?: () => Promise<TellPass | null>;
};

const KEEP = "Your words are still here. You can retry, type instead, or save them as a plain note.";
const BUSY_RECORDING =
  "AI is busy. Try again in a moment. Your words are still here. You can retry the recording, type instead, or save them as a plain note.";
const RETRYING = "Sending the recording again.";
const RETRY_FAILED =
  "Sending the recording again did not work. Your words are still here. You can retry the recording, type instead, or save them as a plain note.";
const RECOVERED = "The recording was transcribed. The words are in Your words.";
const CHECKING = "Checking the final words.";
const PREVIEW = "Live preview. These words are checked when you stop.";
const UNCHECKED = "Unchecked preview. These words are not the final transcription.";
const FINISHED_RETURN = "The transcription from before you left is in Your words.";

function sessionHasContent(value: TellSession): boolean {
  return (
    value.turns.length > 0 ||
    value.saved !== null ||
    value.notice !== null ||
    value.draft.trim() !== "" ||
    value.spoken.trim() !== "" ||
    value.finished
  );
}

function recordingLive(status: AudioControllerState["status"]): boolean {
  return status === "recording" || status === "starting" || status === "paused" || status === "stopping";
}

function keptDraft(current: TellSession): string {
  if (!current.hold) return current.draft;
  return typedWithoutSpoken(current.draft, current.hold) ?? "";
}

/** Fold every unsent word into the draft so the next recording appends after them, once. */
function commitUnsent(current: TellSession): TellSession {
  const text = viewWords(current, "").trim();
  if (!text) return { ...current, spoken: "", hold: "", retryable: false };
  return {
    ...current,
    draft: text,
    spoken: "",
    hold: "",
    lead: "typed",
    carriedUnchecked: current.unchecked || current.carriedUnchecked,
    retryable: false,
  };
}

function needsAudio(snap: AudioControllerState): boolean {
  return (
    recordingLive(snap.status) ||
    snap.status === "processing" ||
    snap.liveFailedCount > 0 ||
    snap.liveChunks.some((chunk) => chunk.status === "failed" || chunk.status === "queued" || chunk.status === "sending")
  );
}

function isAbort(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function knownNames(phrases: readonly string[]): string[] {
  const names: string[] = [];
  for (const phrase of phrases) {
    const name = truncateSafe(phrase, TITLE_MAX_CHARS).trim();
    if (!name) continue;
    names.push(name);
    if (names.length >= KNOWN_MEDICINE_MAX) break;
  }
  return names;
}

export function TellScreen() {
  const { state, controller } = useAudioController({ mode: "tell" });
  const actions = useMemo<Omit<TellMic, "view">>(
    () => ({
      getSnapshot: () => controller.getState(),
      start: (options) => controller.start({ ...options, mode: "tell", enableFullPass: true }),
      stop: async () => classifyFullPass(await controller.stop(), controller.getState()),
      retryFailed: async () => classifyFullPass(await controller.retryFullPass(), controller.getState()),
      discardRecording: () => controller.cancel(),
      prepareReturn: async () => {
        const list = await controller.listRecoverableRecordings(undefined, "tell");
        if (list.length === 0) return null;
        const sorted = [...list].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
        const latest = sorted[0];
        if (!latest) return null;
        for (const older of sorted.slice(1)) {
          if (await controller.recoverRecording(older.recordingId)) await controller.cancel();
        }
        if (!(await controller.recoverRecording(latest.recordingId))) return null;
        return classifyFullPass(await controller.runFullPass(), controller.getState());
      },
    }),
    [controller],
  );
  return <TellInterview mic={{ view: state, ...actions }} />;
}

export function TellInterview({ mic }: { mic: TellMic }) {
  const { store, api, now } = useScreenServices();
  const crisis = useCrisis();
  const settingsQuery = useStoreQuery("tell-settings", (current) => current.getSettings(), store);
  const medicinesQuery = useStoreQuery(
    "tell-meds",
    (current) => current.listMedicines({ activeOnly: true }),
    store,
  );
  const [session, setSession] = useState<TellSession>(() => normalizeTellSession(readTellSession()));
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState(() => sessionHasContent(readTellSession()));
  const [arming, setArming] = useState(false);
  const [spokenUrl, setSpokenUrl] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const checkRef = useRef(false);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const considerLiveRef = useRef(crisis.considerLive);
  const audioRef = useRef<HTMLAudioElement>(null);
  const micRef = useRef(mic);
  useEffect(() => {
    micRef.current = mic;
  }, [mic]);
  const settingsReady = Boolean(settingsQuery.data) || Boolean(settingsQuery.error);
  const language: Language = settingsQuery.data?.language ?? "en";
  const voiceEnabled = settingsQuery.data?.voiceEnabled ?? false;
  const lastTurn = session.turns[session.turns.length - 1];
  const question = lastTurn?.role === "assistant" ? lastTurn.text : null;
  const status = mic.view.status;
  const micBusy =
    arming ||
    status === "starting" ||
    status === "recording" ||
    status === "paused" ||
    status === "stopping" ||
    status === "processing";
  const liveSpoken = recordingLive(status) ? mic.view.liveTranscript : "";
  const shownDraft = viewWords(session, liveSpoken);

  useEffect(() => {
    if (ready) return;
    let cancel = false;
    void loadTellDraft().then((loaded) => {
      if (cancel) return;
      const current = readTellSession();
      if (loaded && !sessionHasContent(current)) {
        const next = normalizeTellSession(loaded);
        writeTellSession(next);
        setSession(next);
      }
      setReady(true);
    });
    return () => {
      cancel = true;
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const next = normalizeTellSession(session);
    writeTellSession(next);
    void saveTellDraft(next);
  }, [ready, session]);

  useEffect(() => {
    considerLiveRef.current = crisis.considerLive;
  }, [crisis.considerLive]);

  useEffect(() => {
    if (!ready || !micRef.current.prepareReturn) return;
    let cancel = false;
    void Promise.resolve()
      .then(() => {
        if (cancel) return null;
        setFinishing(true);
        return micRef.current.prepareReturn?.() ?? null;
      })
      .then((back) => {
        if (cancel) return;
        setFinishing(false);
        if (!back) return;
        const current = readTellSession();
        const noteLanding = (next: TellSession) => {
          const landed = viewWords(next, "").trim();
          if (landed) considerLiveRef.current(landed);
        };
        if (back.outcome === "failed") {
          const next = {
            ...current,
            spoken: back.transcript.trim() || current.spoken,
            hold: "",
            unchecked: true,
            retryable: true,
            notice: BUSY_RECORDING,
          };
          writeTellSession(next);
          setSession(next);
          noteLanding(next);
          return;
        }
        if (back.outcome === "empty" || !back.transcript.trim()) {
          const words = current.draft.trim();
          const next = {
            ...current,
            spoken: "",
            hold: "",
            unchecked: (current.unchecked || current.carriedUnchecked) && words !== "",
            retryable: false,
            notice: words ? current.notice : "Nothing was heard. Nothing was saved.",
          };
          writeTellSession(next);
          setSession(next);
          if (words) noteLanding(next);
          void micRef.current.discardRecording?.();
          return;
        }
        const kept = keptDraft(current);
        const blocked = current.unchecked || current.carriedUnchecked;
        const next = {
          ...current,
          draft: kept,
          spoken: back.transcript.trim(),
          hold: "",
          unchecked: blocked,
          carriedUnchecked: blocked || current.carriedUnchecked,
          retryable: false,
          lead: current.lead ?? (kept.trim() ? "typed" : "spoken"),
          notice: FINISHED_RETURN,
        };
        writeTellSession(next);
        setSession(next);
        noteLanding(next);
        void micRef.current.discardRecording?.();
      });
    return () => {
      cancel = true;
    };
  }, [ready]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const snap = micRef.current.getSnapshot();
      const current = readTellSession();
      void saveTellDraft(current);
      cancelTellTurns();
      if (!needsAudio(snap) && !current.unchecked) void micRef.current.discardRecording?.();
    };
  }, []);

  useEffect(() => {
    crisis.considerLive(mic.view.liveTranscript);
  }, [crisis, mic.view.liveTranscript]);

  useEffect(() => {
    if (!voiceEnabled || !question) return;
    let cancel = false;
    let url: string | null = null;
    void (async () => {
      const statusResult = await api.status();
      if (cancel || !statusResult.ok || !statusResult.data.voice) return;
      const spoken = await api.voice({ language, text: question });
      if (cancel || !spoken.ok) return;
      try {
        const bytes = decodeBase64(spoken.data.audioBase64);
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: spoken.data.mimeType });
        url = URL.createObjectURL(blob);
      } catch {
        return;
      }
      if (cancel) {
        URL.revokeObjectURL(url);
        return;
      }
      setSpokenUrl(url);
    })();
    return () => {
      cancel = true;
      if (url) URL.revokeObjectURL(url);
      setSpokenUrl(null);
    };
  }, [api, language, question, voiceEnabled]);

  useEffect(() => {
    const element = audioRef.current;
    if (!element || !spokenUrl) return;
    const play = element.play;
    if (typeof play !== "function") return;
    try {
      const result = play.call(element);
      if (result && typeof result.catch === "function") void result.catch(() => undefined);
    } catch {
      // A browser that refuses playback still leaves the question on screen.
    }
  }, [spokenUrl]);

  function publish(next: TellSession) {
    writeTellSession(next);
    setSession(next);
  }

  async function submit(text: string, mode: "append" | "retry") {
    const trimmed = text.trim();
    if (mode === "append" && !trimmed) return;
    if (busyRef.current || readTellSession().finished) return;
    const cleared = {
      ...readTellSession(),
      draft: "",
      spoken: "",
      hold: "",
      unchecked: false,
      carriedUnchecked: false,
      retryable: false,
    };
    const base = mode === "retry" ? cleared : withUserTurn(cleared, trimmed);
    if (userWords(base).length === 0) return;
    busyRef.current = true;
    setPending(true);
    publish(base);
    const corpus = userWords(base).join("\n");
    crisis.considerAnswer(corpus);
    const turn = beginTellTurn();
    try {
      const settings = await store.getSettings();
      const medicines = await store.listMedicines({ activeOnly: true });
      const result = await api.tellTurn(
        {
          language: settings.language,
          turns: base.turns,
          knownMedicineNames: knownNames(medicines.map((medicine) => medicine.phraseAsSaid)),
        },
        { signal: turn.signal },
      );
      if (!isCurrentTellTurn(turn.id)) return;
      if (!result.ok) {
        publish(withNotice(base, `${result.error.message} ${KEEP}`));
        return;
      }
      if (result.data.safety.crisis) crisis.considerAnswer(corpus, true);
      if (!result.data.outcome.done) {
        publish(withAssistant(base, result.data.outcome.question));
        return;
      }
      const savedSession = await persistDone(base, result.data.outcome.entry);
      writeTellSession(savedSession);
      if (!isCurrentTellTurn(turn.id)) return;
      setSession(savedSession);
    } catch (err) {
      if (!isCurrentTellTurn(turn.id) || isAbort(err)) return;
      const message = err instanceof Error ? err.message : "AI is busy. Try again in a moment.";
      publish(withNotice(base, `${message} ${KEEP}`));
    } finally {
      if (isCurrentTellTurn(turn.id)) {
        busyRef.current = false;
        setPending(false);
      }
    }
  }

  async function persistDone(base: TellSession, entry: TellEntry): Promise<TellSession> {
    const clock = now();
    const offers = offersFromTell(userWords(base).join("\n"), entry);
    if (entry.kind === "allergy") {
      const record: AllergyRecord = {
        id: createStoreId("alg"),
        at: clock,
        substance: entry.title,
        ...(entry.notes ? { notes: entry.notes } : {}),
        createdAt: clock,
        updatedAt: clock,
      };
      const saved = await store.putAllergy(record);
      return {
        ...base,
        draft: "",
        finished: true,
        notice: null,
        offers,
        saved: { store: "allergy", id: saved.id, title: saved.substance, at: saved.at },
      };
    }
    if (entry.kind === "report") {
      const record: ReportRecord = {
        id: createStoreId("rep"),
        at: clock,
        title: entry.title,
        ...(entry.notes ? { notes: entry.notes } : {}),
        createdAt: clock,
        updatedAt: clock,
      };
      const saved = await store.putReport(record);
      return {
        ...base,
        draft: "",
        finished: true,
        notice: null,
        offers,
        saved: { store: "report", id: saved.id, title: saved.title, at: saved.at },
      };
    }
    const body: BodyEntry = {
      id: createStoreId("ent"),
      at: clock,
      kind: entry.kind === "symptom" ? "symptom" : "other",
      title: entry.title,
      ...(entry.onsetAsSaid ? { onsetAsSaid: entry.onsetAsSaid } : {}),
      ...(entry.severityAsSaid ? { severityAsSaid: entry.severityAsSaid } : {}),
      ...(entry.betterWorseAsSaid ? { betterWorseAsSaid: entry.betterWorseAsSaid } : {}),
      ...(entry.notes ? { notes: entry.notes } : {}),
      createdAt: clock,
      updatedAt: clock,
    };
    const saved = await store.putEntry(body);
    return {
      ...base,
      draft: "",
      finished: true,
      notice: null,
      offers,
      saved: { store: "entry", id: saved.id, title: saved.title, at: saved.at },
    };
  }

  async function onRecord() {
    if (micBusy || pending || checking || finishing || retrying || readTellSession().finished) return;
    const before = readTellSession();
    publish(commitUnsent(before));
    setArming(true);
    try {
      // A recording held for retry is replaced now. Its words are in the box, so its audio is not kept.
      if (before.retryable) await micRef.current.discardRecording?.();
      const settings = await store.getSettings();
      const medicines = await store.listMedicines({ activeOnly: true });
      await mic.start({
        mode: "tell",
        enableFullPass: true,
        language: settings.language,
        userMedicineNames: knownNames(medicines.map((medicine) => medicine.phraseAsSaid)),
      });
    } finally {
      setArming(false);
    }
  }

  function wordsNow(spoken: string): string {
    const current = readTellSession();
    return viewWords({ ...current, spoken: spoken || current.spoken }, "").trim();
  }

  async function finishRecording(source: "stop" | "send") {
    if (checkRef.current || readTellSession().finished) return;
    checkRef.current = true;
    setChecking(true);
    try {
      const pass = await micRef.current.stop();
      if (!alive.current) return;
      const current = readTellSession();
      const noteLanding = (next: TellSession) => {
        const landed = viewWords(next, "").trim();
        if (landed) crisis.considerLive(landed);
      };
      if (pass.outcome === "failed") {
        const next = current.hold
          ? { ...current, unchecked: true, retryable: true, notice: BUSY_RECORDING }
          : {
              ...current,
              spoken: pass.transcript.trim() || current.spoken,
              unchecked: true,
              retryable: true,
              notice: BUSY_RECORDING,
            };
        publish(next);
        noteLanding(next);
        return;
      }
      const spoken = pass.outcome === "done" ? pass.transcript.trim() : "";
      const draft = keptDraft(current);
      const lead = current.lead ?? (draft.trim() && spoken ? "typed" : spoken ? "spoken" : null);
      if (!spoken) {
        const words = draft.trim();
        publish({
          ...current,
          draft,
          spoken: "",
          hold: "",
          unchecked: (current.unchecked || current.carriedUnchecked) && words !== "",
          retryable: false,
          notice: words ? current.notice : "Nothing was heard. Nothing was saved.",
        });
        if (!alive.current) return;
        await micRef.current.discardRecording?.();
        if (!alive.current) return;
        if (source === "send" && words) await submit(words, "append");
        return;
      }
      const blocked = current.unchecked || current.carriedUnchecked;
      if (blocked) {
        const next = {
          ...current,
          draft,
          spoken,
          hold: "",
          lead,
          unchecked: true,
          retryable: false,
          notice: null,
        };
        publish(next);
        noteLanding(next);
        if (!alive.current) return;
        await micRef.current.discardRecording?.();
        return;
      }
      if (!alive.current) return;
      await micRef.current.discardRecording?.();
      if (!alive.current) return;
      const text = viewWords({ ...current, draft, spoken, hold: "", lead }, "").trim();
      await submit(text, "append");
    } finally {
      checkRef.current = false;
      if (alive.current) setChecking(false);
    }
  }

  async function onRetryRecording() {
    if (retrying || checkRef.current) return;
    setRetrying(true);
    const current = readTellSession();
    publish({ ...current, notice: RETRYING });
    try {
      const pass = await mic.retryFailed();
      if (!alive.current) return;
      const latest = readTellSession();
      const draft = keptDraft(latest);
      const noteLanding = (next: TellSession) => {
        const landed = viewWords(next, "").trim();
        if (landed) crisis.considerLive(landed);
      };
      if (pass.outcome !== "done" || !pass.transcript.trim()) {
        const spoken = pass.outcome === "empty" ? "" : pass.transcript.trim() || latest.spoken;
        const words = draft.trim();
        const next = {
          ...latest,
          draft,
          spoken,
          hold: "",
          unchecked: pass.outcome === "empty" ? (latest.unchecked || latest.carriedUnchecked) && words !== "" : true,
          retryable: pass.outcome !== "empty",
          notice: pass.outcome === "empty" ? (words ? latest.notice : "Nothing was heard. Nothing was saved.") : RETRY_FAILED,
        };
        publish(next);
        if (pass.outcome !== "empty" || words) noteLanding(next);
        if (pass.outcome === "empty" && alive.current) await micRef.current.discardRecording?.();
        return;
      }
      const spoken = pass.transcript.trim();
      const lead = latest.lead ?? (draft.trim() ? "typed" : "spoken");
      const next = {
        ...latest,
        draft,
        spoken,
        hold: "",
        unchecked: latest.carriedUnchecked,
        retryable: false,
        lead,
        notice: RECOVERED,
      };
      publish(next);
      noteLanding(next);
      if (!alive.current) return;
      await micRef.current.discardRecording?.();
    } finally {
      if (alive.current) setRetrying(false);
    }
  }

  async function onSend() {
    if (pending || retrying || checkRef.current || readTellSession().finished) return;
    const live = micRef.current.getSnapshot().status;
    const wasRecording = live === "recording" || live === "starting" || live === "paused";
    if (wasRecording) {
      await finishRecording("send");
      return;
    }
    const current = readTellSession();
    const combined = wordsNow(current.spoken);
    if (!combined) return;
    if (current.unchecked) await micRef.current.discardRecording?.();
    await submit(combined, "append");
  }

  async function savePlain() {
    const current = readTellSession();
    const entry = plainNoteEntry(current, now());
    if (!entry || current.finished) return;
    const saved = await store.putEntry(entry);
    const offers = offersFromTell(noteWords(current).join("\n"), {
      kind: "other",
      title: entry.title,
    });
    publish({
      ...current,
      draft: "",
      spoken: "",
      hold: "",
      unchecked: false,
      carriedUnchecked: false,
      retryable: false,
      finished: true,
      notice: null,
      offers,
      saved: { store: "entry", id: saved.id, title: saved.title, at: saved.at },
    });
    await micRef.current.discardRecording?.();
  }

  async function removeSaved(pointer: SavedPointer) {
    if (pointer.store === "entry") await store.deleteEntry(pointer.id);
    else if (pointer.store === "report") await store.deleteReport(pointer.id);
    else await store.deleteAllergy(pointer.id);
    setConfirmDelete(false);
    publish({ ...readTellSession(), saved: null, finished: true });
  }

  const words = userWords(session);
  const listed = new Set(
    (medicinesQuery.data ?? []).flatMap((medicine) => [
      medicine.phraseAsSaid.trim().toLowerCase(),
      medicine.name.trim().toLowerCase(),
    ]),
  );
  const added = new Set(session.added);
  const pendingOffers = session.offers.filter((offer) => {
    const key = offer.phrase.trim().toLowerCase();
    return !added.has(key) && !listed.has(key);
  });
  const knownOffers = session.offers.filter((offer) => listed.has(offer.phrase.trim().toLowerCase()));
  const currentOffer = pendingOffers[0];
  const laterOffers = pendingOffers.slice(1);

  return (
    <Screen title="Tell">
      <div className="stack">
        {settingsQuery.loading && !settingsQuery.data ? <p role="status">Loading your settings.</p> : null}
        {settingsQuery.error ? <p role="alert">{settingsQuery.error.message}</p> : null}
        <div className="row">
          {micBusy ? (
            <Button
              className="button-primary"
              onClick={() => void finishRecording("stop")}
              disabled={checking || status === "stopping" || status === "processing"}
            >
              Stop
            </Button>
          ) : (
            <Button
              className="button-primary"
              onClick={() => void onRecord()}
              disabled={!settingsReady || pending || session.finished || checking || finishing || retrying}
            >
              Record
            </Button>
          )}
          {session.retryable && !session.finished ? (
            <Button onClick={() => void onRetryRecording()} disabled={retrying || pending || checking || finishing}>
              Send the recording again
            </Button>
          ) : null}
        </div>
        {checking || finishing ? <p role="status">{CHECKING}</p> : null}
        <MicStatus view={mic.view} arming={arming} suppressFinalCheck={checking || finishing} />
        {status === "recording" || status === "paused" ? (
          <>
            <p role="status">{PREVIEW}</p>
            <p aria-live="polite">{mic.view.liveTranscript || "Listening."}</p>
          </>
        ) : null}
        {session.unchecked && (session.spoken.trim() !== "" || session.draft.trim() !== "") ? <p>{UNCHECKED}</p> : null}
        {session.turns.length > 0 ? (
          <ol className="list">
            {session.turns.map((turn, index) => (
              <li key={`${index}-${turn.role}`}>
                <p className="muted">{turn.role === "user" ? "You" : "Question"}</p>
                <p>{turn.text}</p>
              </li>
            ))}
          </ol>
        ) : null}
        {spokenUrl ? <audio ref={audioRef} controls src={spokenUrl} aria-label="Spoken question" /> : null}
        {session.notice ? <p role="status">{session.notice}</p> : null}
        {!pending && !session.finished && (session.notice !== null || lastTurn?.role === "user") && (words.length > 0 || session.draft.trim() !== "") ? (
          <div className="row">
            {words.length > 0 ? (
              <Button onClick={() => void submit("", "retry")} disabled={pending}>
                Retry
              </Button>
            ) : null}
            <Button onClick={() => void savePlain()} disabled={pending}>
              Save as a plain note
            </Button>
          </div>
        ) : null}
        <TextField
          id="tell-words"
          label="Your words"
          value={shownDraft}
          onChange={(value) => {
            const current = readTellSession();
            const live = recordingLive(status) ? mic.view.liveTranscript : "";
            const speech = (live || current.spoken).trim();
            const stripped = typedWithoutSpoken(value, speech);
            const lead = current.lead ?? (speech && !current.draft.trim() ? "spoken" : "typed");
            const nextDraft = stripped ?? value;
            const preview = viewWords({ ...current, draft: nextDraft, spoken: speech || current.spoken, hold: "", lead }, live);
            if (speech && (stripped === null || preview !== value)) {
              publish({ ...current, draft: value, hold: speech, lead });
              return;
            }
            publish({ ...current, draft: nextDraft, hold: "", lead });
          }}
          multiline
        />
        <div className="row">
          <Button
            onClick={() => void onSend()}
            disabled={pending || session.finished || checking || finishing || retrying || status === "processing" || status === "stopping"}
          >
            Send
          </Button>
        </div>
        {session.saved ? (
          <SavedCard
            pointer={session.saved}
            onChange={publish}
            onDelete={() => setConfirmDelete(true)}
          />
        ) : null}
        {confirmDelete && session.saved ? (
          <ConfirmPanel
            title="Delete this record"
            body="This removes the saved record from this browser. The words from this conversation stay on screen until you start another mention."
            confirmLabel="Delete"
            onConfirm={() => {
              const pointer = readTellSession().saved;
              if (!pointer) return;
              void removeSaved(pointer);
            }}
            onCancel={() => setConfirmDelete(false)}
          />
        ) : null}
        {knownOffers.map((offer) => (
          <p key={offer.phrase}>{offer.phrase} is already on your medicine list.</p>
        ))}
        {currentOffer ? (
          <OfferMatch
            offer={currentOffer}
            language={language}
            onDone={(phrase) => {
              publish({ ...readTellSession(), added: [...readTellSession().added, phrase.trim().toLowerCase()] });
            }}
          />
        ) : null}
        {laterOffers.map((offer) => (
          <p key={offer.phrase}>Still to check: {offer.phrase}</p>
        ))}
        {session.finished ? (
          <Button
            onClick={() => {
              resetTellSession();
              setSession(emptyTellSession());
              setSpokenUrl(null);
              void micRef.current.discardRecording?.();
            }}
            disabled={pending}
          >
            Another mention
          </Button>
        ) : null}
      </div>
    </Screen>
  );
}

function MicStatus({
  view,
  arming,
  suppressFinalCheck,
}: {
  view: AudioControllerState;
  arming: boolean;
  suppressFinalCheck: boolean;
}) {
  if (arming || view.status === "starting") return <p role="status">Starting the microphone.</p>;
  const finalCheck =
    view.fullPassStatus === "encoding" ||
    view.fullPassStatus === "transcribing" ||
    view.status === "processing";
  if (!suppressFinalCheck && finalCheck && view.status !== "recording" && view.status !== "paused") {
    return <p role="status">{CHECKING}</p>;
  }
  if (view.livePendingCount > 0 || view.status === "processing") return <p role="status">Transcribing.</p>;
  if (view.status === "stopping") return <p role="status">Stopping.</p>;
  if (view.status === "error") {
    return (
      <>
        {view.error ? <p role="alert">{view.error.message}</p> : null}
        <p role="status">The microphone could not be used. You can type what you want to say.</p>
      </>
    );
  }
  return null;
}

function OfferMatch({
  offer,
  language,
  onDone,
}: {
  offer: MedicineOffer;
  language: Language;
  onDone: (phrase: string) => void;
}) {
  return (
    <div className="stack">
      <MedicineMatch
        phrase={offer.phrase}
        language={language}
        {...(offer.doseAsSaid ? { doseAsSaid: offer.doseAsSaid } : {})}
        {...(offer.timingAsSaid ? { timingAsSaid: offer.timingAsSaid } : {})}
        onSaved={() => onDone(offer.phrase)}
      />
      <Button onClick={() => onDone(offer.phrase)}>Leave this off the list</Button>
    </div>
  );
}

function SavedCard({
  pointer,
  onChange,
  onDelete,
}: {
  pointer: SavedPointer;
  onChange: (next: TellSession) => void;
  onDelete: () => void;
}) {
  const { store, now } = useScreenServices();
  const crisis = useCrisis();
  const record = useStoreQuery(
    ["tell-saved", pointer.store, pointer.id],
    async (current) => {
      if (pointer.store === "entry") return current.getEntry(pointer.id);
      if (pointer.store === "report") return current.getReport(pointer.id);
      return current.getAllergy(pointer.id);
    },
    store,
  );
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(pointer.title);
  const [notes, setNotes] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const entry = pointer.store === "entry" ? (record.data as BodyEntry | undefined) : undefined;
  const report = pointer.store === "report" ? (record.data as ReportRecord | undefined) : undefined;
  const allergy = pointer.store === "allergy" ? (record.data as AllergyRecord | undefined) : undefined;

  async function save() {
    const nextTitle = title.trim();
    if (!nextTitle) {
      setFailure("A title is needed.");
      return;
    }
    setFailure(null);
    crisis.considerAnswer([nextTitle, notes].filter(Boolean).join("\n"));
    const clock = now();
    try {
      if (entry) {
        const next: BodyEntry = { ...entry, title: nextTitle, updatedAt: clock };
        const written = blankToUndefined(notes);
        if (written) next.notes = written;
        else delete next.notes;
        await store.putEntry(next);
      } else if (report) {
        const next: ReportRecord = { ...report, title: nextTitle, updatedAt: clock };
        const written = blankToUndefined(notes);
        if (written) next.notes = written;
        else delete next.notes;
        await store.putReport(next);
      } else if (allergy) {
        const next: AllergyRecord = { ...allergy, substance: nextTitle, updatedAt: clock };
        const written = blankToUndefined(notes);
        if (written) next.notes = written;
        else delete next.notes;
        await store.putAllergy(next);
      }
      onChange({ ...readTellSession(), saved: { ...pointer, title: nextTitle } });
      setEditing(false);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "That record could not be saved.");
    }
  }

  return (
    <Card>
      <div className="stack">
        <h2>{pointer.title}</h2>
        <p>Saved in this browser.</p>
        <p className="muted">{dayLabel(pointer.at)}</p>
        {entry ? (
          <dl className="facts">
            {entry.onsetAsSaid ? (
              <div>
                <dt>Onset</dt>
                <dd>{entry.onsetAsSaid}</dd>
              </div>
            ) : null}
            {entry.severityAsSaid ? (
              <div>
                <dt>Severity</dt>
                <dd>{entry.severityAsSaid}</dd>
              </div>
            ) : null}
            {entry.betterWorseAsSaid ? (
              <div>
                <dt>Better or worse</dt>
                <dd>{entry.betterWorseAsSaid}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {entry?.notes ? <p>{entry.notes}</p> : null}
        {report?.notes ? <p>{report.notes}</p> : null}
        {allergy?.notes ? <p>{allergy.notes}</p> : null}
        {failure ? <p role="alert">{failure}</p> : null}
        {editing ? (
          <>
            <TextField id="saved-title" label={allergy ? "Substance" : "Title"} value={title} onChange={setTitle} />
            <TextField id="saved-notes" label="Notes" value={notes} onChange={setNotes} multiline />
            <div className="row">
              <Button className="button-primary" onClick={() => void save()}>
                Save changes
              </Button>
              <Button onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </>
        ) : (
          <div className="row">
            <Button
              onClick={() => {
                const current = entry ?? report ?? allergy;
                setTitle(current && "substance" in current ? current.substance : current && "title" in current ? current.title : pointer.title);
                setNotes(current && "notes" in current && current.notes ? current.notes : "");
                setEditing(true);
              }}
            >
              Edit this record
            </Button>
            <Button onClick={onDelete}>Delete this record</Button>
          </div>
        )}
      </div>
    </Card>
  );
}
