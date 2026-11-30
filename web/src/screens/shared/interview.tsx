import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TaskResponseOf } from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import type { Language, UserSettings } from "@mentioned/core/store";
import type { ApiResult } from "../../api/client";
import {
  useAudioController,
  type AudioControllerState,
  type FullPassResult,
  type StartRecordingOptions,
} from "../../audio";
import { useStoreQuery } from "../../store";
import { Button } from "../../ui/button";
import { ConfirmPanel } from "../../ui/confirm";
import { useCrisis } from "../../ui/crisis";
import { TextField } from "../../ui/field";
import { DEMO_WORDS_TEXT_MAX } from "../../ui/limits";
import { MicIcon } from "../../ui/icons";
import { MomAvatar } from "../../ui/mom";
import { useScreenServices } from "../services";
import { CrisisPausePanel } from "./crisis-copy";
import {
  interviewSessionHasContent,
  noteWords,
  typedWithoutSpoken,
  unacknowledgedUserText,
  userWords,
  viewWords,
  withAssistant,
  withNotice,
  withUserTurn,
  type InterviewSession,
  type InterviewSessionStore,
  type InterviewTurn,
  type StashedOutcome,
} from "./interview-session";

export type InterviewPass = {
  outcome: "done" | "empty" | "failed";
  transcript: string;
};

export function classifyFullPass(result: FullPassResult | null, state: AudioControllerState): InterviewPass {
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

export type InterviewMic = {
  view: AudioControllerState;
  getSnapshot: () => AudioControllerState;
  start: (options: StartRecordingOptions) => Promise<boolean>;
  stop: () => Promise<InterviewPass>;
  retryFailed: () => Promise<InterviewPass>;
  discardRecording?: () => Promise<void>;
  prepareReturn?: () => Promise<InterviewPass | null>;
};

export function useInterviewMic(ownerKind: "tell" | "mind"): InterviewMic {
  const { state, controller } = useAudioController({ mode: "tell" });
  const actions = useMemo<Omit<InterviewMic, "view">>(
    () => ({
      getSnapshot: () => controller.getState(),
      start: (options) => controller.start({ ...options, mode: "tell", ownerKind, enableFullPass: true }),
      stop: async () => classifyFullPass(await controller.stop(), controller.getState()),
      retryFailed: async () => classifyFullPass(await controller.retryFullPass(), controller.getState()),
      discardRecording: () => controller.cancel(),
      prepareReturn: async () => {
        const list = await controller.listRecoverableRecordings(undefined, ownerKind);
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
    [controller, ownerKind],
  );
  return useMemo(() => ({ view: state, ...actions }), [state, actions]);
}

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

function recordingLive(status: AudioControllerState["status"]): boolean {
  return status === "recording" || status === "starting" || status === "paused" || status === "stopping";
}

function keptDraft<TSaved, TDone, TExtra>(current: InterviewSession<TSaved, TDone, TExtra>): string {
  if (!current.hold) return current.draft;
  return typedWithoutSpoken(current.draft, current.hold) ?? "";
}

/** Fold every unsent word into the draft so the next recording appends after them, once. */
function commitUnsent<TSaved, TDone, TExtra>(
  current: InterviewSession<TSaved, TDone, TExtra>,
): InterviewSession<TSaved, TDone, TExtra> {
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

export type TurnStepResult<TDone> = ApiResult<{
  safety: TaskResponseOf<"safetyScreen"> extends never ? never : { crisis: boolean };
  outcome: { done: false; question: string } | { done: true; data: TDone };
}>;

export type InterviewViewProps<TSaved, TDone, TExtra> = {
  title: string;
  anotherLabel: string;
  deleteTitle: string;
  deleteBody: string;
  ownerKind: "tell" | "mind";
  queryKeyPrefix: string;
  mic: InterviewMic;
  sessionStore: InterviewSessionStore<TSaved, TDone, TExtra>;
  header?: ReactNode;
  /* The empty chat: Mom's opening line and one short prompt. */
  greeting?: { title: string; line: string };
  /* Extra buttons in the composer (the upload button on Body). */
  composerExtra?: ReactNode;
  getStartOptions?: (settings: UserSettings) => Promise<Partial<StartRecordingOptions>>;
  submitTurn: (input: {
    settings: UserSettings;
    turns: InterviewTurn[];
    signal: AbortSignal;
  }) => Promise<TurnStepResult<TDone>>;
  persistDone: (
    base: InterviewSession<TSaved, TDone, TExtra>,
    data: TDone,
    clock: string,
  ) => Promise<InterviewSession<TSaved, TDone, TExtra>>;
  persistPlain: (
    current: InterviewSession<TSaved, TDone, TExtra>,
    words: string[],
    clock: string,
  ) => Promise<InterviewSession<TSaved, TDone, TExtra> | null>;
  removeSaved: (saved: TSaved) => Promise<void>;
  renderSaved: (context: {
    session: InterviewSession<TSaved, TDone, TExtra>;
    saved: TSaved;
    language: Language;
    publish: (next: InterviewSession<TSaved, TDone, TExtra>) => void;
    onDelete: () => void;
  }) => ReactNode;
  onReset?: () => void;
};

export function InterviewView<TSaved, TDone, TExtra>({
  title,
  anotherLabel,
  deleteTitle,
  deleteBody,
  ownerKind,
  queryKeyPrefix,
  mic,
  sessionStore,
  header,
  greeting,
  composerExtra,
  getStartOptions,
  submitTurn,
  persistDone,
  persistPlain,
  removeSaved,
  renderSaved,
  onReset,
}: InterviewViewProps<TSaved, TDone, TExtra>) {
  const { store, api, now } = useScreenServices();
  const crisis = useCrisis();
  const settingsQuery = useStoreQuery(`${queryKeyPrefix}-settings`, (current) => current.getSettings(), store);
  const [session, setSession] = useState<InterviewSession<TSaved, TDone, TExtra>>(() =>
    sessionStore.normalize(sessionStore.read()),
  );
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState(() => interviewSessionHasContent(sessionStore.read()));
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
  const considerAnswerRef = useRef(crisis.considerAnswer);
  const audioRef = useRef<HTMLAudioElement>(null);
  const micRef = useRef(mic);
  useEffect(() => {
    micRef.current = mic;
  }, [mic]);
  const settingsReady = Boolean(settingsQuery.data) || Boolean(settingsQuery.error);
  const language: Language = settingsQuery.data?.language ?? "en";
  const voiceEnabled = settingsQuery.data?.voiceEnabled ?? false;
  const lastTurn = session.turns[session.turns.length - 1];
  const question = lastTurn?.role === "assistant" && !session.crisisPaused ? lastTurn.text : null;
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
  const hasUnsentWords = shownDraft.trim() !== "";

  useEffect(() => {
    if (ready) return;
    let cancel = false;
    void sessionStore.loadDraft().then((loaded) => {
      if (cancel) return;
      const current = sessionStore.read();
      if (loaded && !interviewSessionHasContent(current)) {
        const next = sessionStore.normalize(loaded);
        sessionStore.write(next);
        setSession(next);
      }
      setReady(true);
    });
    return () => {
      cancel = true;
    };
  }, [ready, sessionStore]);

  useEffect(() => {
    if (!ready) return;
    const next = sessionStore.normalize(session);
    sessionStore.write(next);
    void sessionStore.saveDraft(next);
  }, [ready, session, sessionStore]);

  useEffect(() => {
    considerLiveRef.current = crisis.considerLive;
    considerAnswerRef.current = crisis.considerAnswer;
  }, [crisis.considerAnswer, crisis.considerLive]);

  useEffect(() => {
    if (!ready) return;
    const current = sessionStore.read();
    if (current.crisisPaused) {
      considerAnswerRef.current(unacknowledgedUserText(current), true);
    }
  }, [ready, sessionStore]);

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
        const current = sessionStore.read();
        const noteLanding = (next: InterviewSession<TSaved, TDone, TExtra>) => {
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
          sessionStore.write(next);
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
          sessionStore.write(next);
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
        sessionStore.write(next);
        setSession(next);
        noteLanding(next);
        void micRef.current.discardRecording?.();
      })
      /* If an unfinished recording can't be looked up (storage blocked), there is simply nothing to bring back. */
      .catch(() => {
        if (!cancel) setFinishing(false);
      });
    return () => {
      cancel = true;
    };
  }, [ready, sessionStore]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const snap = micRef.current.getSnapshot();
      const current = sessionStore.read();
      void sessionStore.saveDraft(current);
      sessionStore.cancelTurns();
      if (!needsAudio(snap) && !current.unchecked) void micRef.current.discardRecording?.();
    };
  }, [sessionStore]);

  useEffect(() => {
    crisis.considerLive(mic.view.liveTranscript);
  }, [crisis, mic.view.liveTranscript]);

  useEffect(() => {
    if (!voiceEnabled || !question || session.crisisPaused || session.finished) return;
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
  }, [api, language, question, session.crisisPaused, session.finished, voiceEnabled]);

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

  const endingRef = useRef(false);
  const [ending, setEnding] = useState(false);
  const turnCount = session.turns.length;
  const isSaved = session.saved !== null;

  function publish(next: InterviewSession<TSaved, TDone, TExtra>) {
    sessionStore.write(next);
    setSession(next);
  }

  /* A reply must not wipe what the person typed while it was on its way. */
  function keepBox(next: InterviewSession<TSaved, TDone, TExtra>): InterviewSession<TSaved, TDone, TExtra> {
    const { draft, spoken, hold, lead } = sessionStore.read();
    return { ...next, draft, spoken, hold, lead };
  }

  async function submit(text: string, mode: "append" | "retry") {
    const trimmed = text.trim();
    if (mode === "append" && !trimmed) return;
    const latest = sessionStore.read();
    if (busyRef.current || latest.finished || latest.crisisPaused) return;
    const cleared: InterviewSession<TSaved, TDone, TExtra> = {
      ...latest,
      draft: "",
      spoken: "",
      hold: "",
      unchecked: false,
      carriedUnchecked: false,
      retryable: false,
    };
    const base = mode === "retry" ? latest : withUserTurn(cleared, trimmed);
    if (userWords(base).length === 0) return;

    const unack = unacknowledgedUserText(base);
    const deviceCrisis = crisisKeywords(unack);
    if (deviceCrisis) crisis.considerAnswer(unack);
    const basePublished: InterviewSession<TSaved, TDone, TExtra> = deviceCrisis
      ? { ...base, crisisPaused: true, stashedOutcome: null }
      : base;

    busyRef.current = true;
    setPending(true);
    publish(basePublished);
    const turn = sessionStore.beginTurn();
    try {
      const settings = await store.getSettings();
      const result = await submitTurn({ settings, turns: base.turns, signal: turn.signal });
      if (!sessionStore.isCurrentTurn(turn.id)) return;
      if (!result.ok) {
        publish(keepBox(withNotice(basePublished, `${result.error.message} ${KEEP}`)));
        return;
      }

      let newCrisis = deviceCrisis;
      if (!newCrisis && result.data.safety.crisis) {
        if (base.acknowledgedTurns === 0) {
          newCrisis = true;
        } else if (unack) {
          const screened = await api.safetyScreen({ text: unack }, { signal: turn.signal });
          if (!sessionStore.isCurrentTurn(turn.id)) return;
          if (screened.ok && screened.data.crisis) {
            newCrisis = true;
          }
        }
      }

      if (newCrisis) {
        crisis.considerAnswer(unack, true);
        const stashed: StashedOutcome<TDone> = result.data.outcome.done
          ? { done: true, data: result.data.outcome.data }
          : { done: false, question: result.data.outcome.question };
        publish(
          keepBox({
            ...base,
            crisisPaused: true,
            stashedOutcome: stashed,
            notice: null,
          }),
        );
        return;
      }

      if (!result.data.outcome.done) {
        publish(keepBox(withAssistant(base, result.data.outcome.question)));
        return;
      }
      const savedSession = keepBox(await persistDone(base, result.data.outcome.data, now()));
      sessionStore.write(savedSession);
      if (!sessionStore.isCurrentTurn(turn.id)) return;
      setSession(savedSession);
    } catch (err) {
      if (!sessionStore.isCurrentTurn(turn.id) || isAbort(err)) return;
      const message = err instanceof Error ? err.message : "AI is busy. Try again in a moment.";
      publish(keepBox(withNotice(basePublished, `${message} ${KEEP}`)));
    } finally {
      if (sessionStore.isCurrentTurn(turn.id)) {
        busyRef.current = false;
        setPending(false);
      }
    }
  }

  /* Like any chat, the newest message is the one in view. */
  useEffect(() => {
    if (turnCount === 0) return;
    const view = document.querySelector<HTMLElement>(".app-main");
    if (view) view.scrollTop = view.scrollHeight;
  }, [turnCount, pending, isSaved]);

  async function onRecord() {
    const before = sessionStore.read();
    if (micBusy || pending || checking || finishing || retrying || before.finished || before.crisisPaused) return;
    publish(commitUnsent(before));
    setArming(true);
    try {
      // A recording held for retry is replaced now. Its words are in the box, so its audio is not kept.
      if (before.retryable) await micRef.current.discardRecording?.();
      const settings = await store.getSettings();
      const extraOptions = getStartOptions ? await getStartOptions(settings) : {};
      await mic.start({
        mode: "tell",
        ownerKind,
        enableFullPass: true,
        language: settings.language,
        ...extraOptions,
      });
    } finally {
      setArming(false);
    }
  }

  function wordsNow(spoken: string): string {
    const current = sessionStore.read();
    return viewWords({ ...current, spoken: spoken || current.spoken }, "").trim();
  }

  async function finishRecording(source: "stop" | "send") {
    const before = sessionStore.read();
    if (checkRef.current || before.finished || before.crisisPaused) return;
    checkRef.current = true;
    setChecking(true);
    try {
      const pass = await micRef.current.stop();
      if (!alive.current) return;
      const current = sessionStore.read();
      const noteLanding = (next: InterviewSession<TSaved, TDone, TExtra>) => {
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
    const current = sessionStore.read();
    publish({ ...current, notice: RETRYING });
    try {
      const pass = await mic.retryFailed();
      if (!alive.current) return;
      const latest = sessionStore.read();
      const draft = keptDraft(latest);
      const noteLanding = (next: InterviewSession<TSaved, TDone, TExtra>) => {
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
    const snapshot = sessionStore.read();
    if (pending || retrying || checkRef.current || snapshot.finished || snapshot.crisisPaused) return;
    const live = micRef.current.getSnapshot().status;
    const wasRecording = live === "recording" || live === "starting" || live === "paused";
    if (wasRecording) {
      await finishRecording("send");
      return;
    }
    const current = sessionStore.read();
    const combined = wordsNow(current.spoken);
    if (!combined) return;
    if (current.unchecked) await micRef.current.discardRecording?.();
    await submit(combined, "append");
  }

  async function savePlain() {
    const current = sessionStore.read();
    const words = noteWords(current);
    if (words.length === 0 || (current.finished && !current.stoppedAtPause) || current.saved !== null) return;
    sessionStore.cancelTurns();
    busyRef.current = false;
    setPending(false);
    const saved = await persistPlain(
      {
        ...current,
        crisisPaused: false,
        stashedOutcome: null,
        stoppedAtPause: false,
      },
      words,
      now(),
    );
    if (!saved) return;
    publish({
      ...saved,
      draft: "",
      spoken: "",
      hold: "",
      unchecked: false,
      carriedUnchecked: false,
      retryable: false,
      finished: true,
      crisisPaused: false,
      stashedOutcome: null,
      stoppedAtPause: false,
      notice: null,
    });
    await micRef.current.discardRecording?.();
  }

  /* End the conversation here: everything said so far becomes the record, with no more questions. */
  async function endAndSave() {
    if (endingRef.current) return;
    endingRef.current = true;
    setEnding(true);
    const unsent = viewWords(sessionStore.read(), "").trim();
    try {
      await savePlain();
    } catch {
      publish(withNotice(sessionStore.read(), "It could not be saved. Your words are still here. Try again."));
      return;
    } finally {
      endingRef.current = false;
      setEnding(false);
    }
    if (!unsent) return;
    /* Words that were never sent were never screened, so they are screened now. */
    crisis.considerAnswer(unsent);
    const screened = await api.safetyScreen({ text: unsent }).catch(() => null);
    if (screened?.ok && screened.data.crisis) crisis.considerAnswer(unsent, true);
  }

  async function onCrisisContinue() {
    const current = sessionStore.read();
    if (!current.crisisPaused) return;
    sessionStore.cancelTurns();
    busyRef.current = false;
    setPending(false);
    const stashed = current.stashedOutcome;
    const resumed: InterviewSession<TSaved, TDone, TExtra> = {
      ...current,
      crisisPaused: false,
      acknowledgedTurns: current.turns.length,
      stashedOutcome: null,
      notice: null,
    };
    if (stashed) {
      if (!stashed.done) {
        publish(withAssistant(resumed, stashed.question));
        return;
      }
      busyRef.current = true;
      setPending(true);
      publish(resumed);
      const turn = sessionStore.beginTurn();
      try {
        const savedSession = await persistDone(resumed, stashed.data, now());
        sessionStore.write(savedSession);
        if (!sessionStore.isCurrentTurn(turn.id)) return;
        setSession(savedSession);
      } finally {
        if (sessionStore.isCurrentTurn(turn.id)) {
          busyRef.current = false;
          setPending(false);
        }
      }
      return;
    }
    publish(resumed);
    if (userWords(resumed).length > 0 && resumed.turns[resumed.turns.length - 1]?.role === "user") {
      await submit("", "retry");
    }
  }

  async function onCrisisStop() {
    const current = sessionStore.read();
    sessionStore.cancelTurns();
    busyRef.current = false;
    setPending(false);
    publish({
      ...current,
      crisisPaused: false,
      acknowledgedTurns: current.turns.length,
      stashedOutcome: null,
      notice: null,
      finished: true,
      stoppedAtPause: true,
    });
    await micRef.current.discardRecording?.();
  }

  async function onDeleteSaved(pointer: TSaved) {
    await removeSaved(pointer);
    setConfirmDelete(false);
    publish({ ...sessionStore.read(), saved: null, finished: true });
  }

  const words = userWords(session);

  /* Stop was pressed: the microphone is off and the words are being checked. Say so at once. */
  const wrappingUp = (checking && !pending) || status === "stopping" || status === "processing";
  /* Offered from the first message on. The retry row has its own save button, and so does the crisis pause. */
  const canEnd =
    session.turns.length > 0 &&
    !session.finished &&
    !session.saved &&
    !session.crisisPaused &&
    !micBusy &&
    !checking &&
    !finishing &&
    (pending || (session.notice === null && lastTurn?.role === "assistant"));
  /* Until the microphone is really on, nothing is captured, so the button must not say Stop yet. */
  const starting = (arming || status === "starting") && status !== "recording" && status !== "paused";
  const empty = session.turns.length === 0 && !session.saved && !micBusy && !checking;
  return (
    <section className="screen chat" data-live={micBusy ? "true" : "false"}>
      <h1 className="visually-hidden">{title}</h1>
      <div className="chat-log">
        {header}
        {greeting && empty ? (
          <div className="chat-hello">
            <MomAvatar size="lg" state={micBusy ? "listening" : "idle"} />
            <p className="chat-hello-title">{greeting.title}</p>
            <p className="chat-hello-line">{greeting.line}</p>
          </div>
        ) : null}
        {micBusy || (checking && session.turns.length === 0) ? (
          <div className="chat-listening">
            <MomAvatar size="lg" state={wrappingUp || starting ? "thinking" : "listening"} />
          </div>
        ) : null}
        {settingsQuery.loading && !settingsQuery.data ? <p className="working" role="status">Loading your settings.</p> : null}
        {settingsQuery.error ? <p role="alert">{settingsQuery.error.message}</p> : null}
        {checking || finishing ? <p className="working" role="status">{CHECKING}</p> : null}
        <MicStatus view={mic.view} arming={arming} suppressFinalCheck={checking || finishing} />
        {status === "recording" || status === "paused" ? (
          <>
            <p role="status">{PREVIEW}</p>
            <p aria-live="polite">{mic.view.liveTranscript || "Listening."}</p>
          </>
        ) : null}
        {session.unchecked && (session.spoken.trim() !== "" || session.draft.trim() !== "") ? <p>{UNCHECKED}</p> : null}
        {session.turns.length > 0 ? (
          <ol className="chat-turns">
            {session.turns.map((turn, index) => (
              <li key={`${index}-${turn.role}`} className={turn.role === "user" ? "turn turn-you" : "turn turn-asked"}>
                {turn.role === "user" ? null : <MomAvatar />}
                <div className="turn-body">
                  <p className="visually-hidden">{turn.role === "user" ? "You" : "Question"}</p>
                  <p>{turn.text}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {pending ? (
          <div className="chat-thinking">
            <MomAvatar state="thinking" />
            <span className="chat-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="visually-hidden">Thinking</span>
          </div>
        ) : null}
        {spokenUrl ? <audio ref={audioRef} controls src={spokenUrl} aria-label="Spoken question" /> : null}
        {session.crisisPaused ? (
          <CrisisPausePanel
            language={language}
            onContinue={() => void onCrisisContinue()}
            onSaveNote={() => void savePlain()}
            onStop={() => void onCrisisStop()}
          />
        ) : null}
        {session.notice ? <p role="status">{session.notice}</p> : null}
        {!pending &&
        !session.finished &&
        !session.crisisPaused &&
        (session.notice !== null || lastTurn?.role === "user") &&
        (words.length > 0 || session.draft.trim() !== "") ? (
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
        {session.saved
          ? renderSaved({
              session,
              saved: session.saved,
              language,
              publish,
              onDelete: () => setConfirmDelete(true),
            })
          : null}
        {confirmDelete && session.saved ? (
          <ConfirmPanel
            title={deleteTitle}
            body={deleteBody}
            confirmLabel="Delete"
            onConfirm={() => {
              const pointer = sessionStore.read().saved;
              if (!pointer) return;
              void onDeleteSaved(pointer);
            }}
            onCancel={() => setConfirmDelete(false)}
          />
        ) : null}
        {session.finished ? (
          <div className="row">
            {session.stoppedAtPause && !session.saved && noteWords(session).length > 0 ? (
              <Button onClick={() => void savePlain()} disabled={pending}>
                Save as a plain note
              </Button>
            ) : null}
            <Button
              onClick={() => {
                sessionStore.reset();
                setSession(sessionStore.empty());
                setSpokenUrl(null);
                onReset?.();
                void micRef.current.discardRecording?.();
              }}
              disabled={pending}
            >
              {anotherLabel}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="composer">
        {canEnd ? (
          <div className="composer-end">
            <Button onClick={() => void endAndSave()} disabled={pending || ending || retrying}>
              {ending ? "Saving..." : "End and save"}
            </Button>
          </div>
        ) : null}
        {!session.finished || hasUnsentWords ? (
          <>
            <TextField
              id={`${queryKeyPrefix}-words`}
              label="Your words"
              placeholder="Or type it here"
              value={shownDraft}
              maxLength={DEMO_WORDS_TEXT_MAX}
              onChange={(value) => {
                const current = sessionStore.read();
                const live = recordingLive(status) ? mic.view.liveTranscript : "";
                const speech = (live || current.spoken).trim();
                const stripped = typedWithoutSpoken(value, speech);
                const lead = current.lead ?? (speech && !current.draft.trim() ? "spoken" : "typed");
                const nextDraft = stripped ?? value;
                const preview = viewWords(
                  { ...current, draft: nextDraft, spoken: speech || current.spoken, hold: "", lead },
                  live,
                );
                if (speech && (stripped === null || preview !== value)) {
                  publish({ ...current, draft: value, hold: speech, lead });
                  return;
                }
                publish({ ...current, draft: nextDraft, hold: "", lead });
              }}
              multiline
            />

          </>
        ) : null}
        <div className="composer-actions">
          {composerExtra}
            {!session.finished ? (
              <div className="composer-send">
                <Button
                  onClick={() => void onSend()}
                  disabled={
                    pending ||
                    session.crisisPaused ||
                    checking ||
                    finishing ||
                    retrying ||
                    status === "processing" ||
                    status === "stopping"
                  }
                >
                  Send
                </Button>
              </div>
            ) : null}
        {!session.finished || micBusy ? (
          <div className="row talk-controls">
            {wrappingUp ? (
              <Button className="mic-button is-checking" disabled>
                Checking...
              </Button>
            ) : starting ? (
              <Button className="mic-button is-checking" disabled>
                Starting...
              </Button>
            ) : micBusy ? (
              <Button
                className="button-primary mic-button is-live"
                onClick={() => void finishRecording("stop")}
                disabled={checking}
              >
                <VoiceBars level={mic.view.level} />
                <span className="mic-word">Stop</span>
                <VoiceBars level={mic.view.level} flip />
              </Button>
            ) : (
              <Button
                className="mic-button"
                onClick={() => void onRecord()}
                disabled={
                  /* Wait for the saved draft too: the check for an unfinished recording starts right after it. */
                  !ready ||
                  !settingsReady ||
                  pending ||
                  session.crisisPaused ||
                  checking ||
                  finishing ||
                  retrying
                }
              >
                <VoiceBars />
                <MicIcon className="mic-link-icon" />
                <span className="mic-word">Record</span>
                <VoiceBars flip />
              </Button>
            )}
            <p className="talk-hint">
              {micBusy ? "Listening. Tap Stop when you are done." : "Tap to talk, or type."}
            </p>
            {session.retryable && !session.crisisPaused ? (
              <Button onClick={() => void onRetryRecording()} disabled={retrying || pending || checking || finishing}>
                Send the recording again
              </Button>
            ) : null}
          </div>
        ) : null}
        </div>
        <p className="composer-note">Never diagnoses or prescribes. Your doctor or therapist decides.</p>
      </div>
    </section>
  );
}

const BAR_SHAPE = [0.3, 0.55, 0.9, 0.5, 1, 0.65, 0.4];

/* Sound bars beside the mic word. Still when idle; while recording they follow the real microphone level. */
function VoiceBars({ level, flip = false }: { level?: number; flip?: boolean }) {
  const shape = flip ? [...BAR_SHAPE].reverse() : BAR_SHAPE;
  const loud = level === undefined ? 0 : Math.min(1, Math.max(0, level) * 7);
  return (
    <span className={level === undefined ? "voice-bars" : "voice-bars is-on"} aria-hidden="true">
      {shape.map((peak, index) => (
        <i key={index} style={{ transform: `scaleY(${(0.22 + (level === undefined ? 0.3 : 0.78 * loud) * peak).toFixed(2)})` }} />
      ))}
    </span>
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
  if (arming || view.status === "starting") return <p className="working" role="status">Starting the microphone.</p>;
  const finalCheck =
    view.fullPassStatus === "encoding" ||
    view.fullPassStatus === "transcribing" ||
    view.status === "processing";
  if (!suppressFinalCheck && finalCheck && view.status !== "recording" && view.status !== "paused") {
    return <p className="working" role="status">{CHECKING}</p>;
  }
  if (view.livePendingCount > 0 || view.status === "processing") return <p className="working" role="status">Transcribing.</p>;
  if (view.status === "stopping") return <p className="working" role="status">Stopping.</p>;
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
