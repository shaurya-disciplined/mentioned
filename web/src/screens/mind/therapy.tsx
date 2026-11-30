import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  BRIEF_ITEM_MAX,
  TRANSCRIPT_MAX_CHARS,
  type ApiError,
} from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import {
  createStoreId,
  truncateSafe,
  type HealthStore,
  type Language,
  type TherapySessionRecord,
  type TherapyTopic,
} from "@mentioned/core/store";
import { createApiClient, type ApiClient } from "../../api/client";
import {
  useAudioController,
  type CaptureDependencies,
  type Mp3EncodeFn,
} from "../../audio";
import { getAppStore, useStoreQuery } from "../../store";
import { useCrisis } from "../../ui/crisis";
import { Screen } from "../../ui/screen";
import "../care.css";
import { dayLabel, timeValue } from "../body/format";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";
import { plainCheckInRecord } from "./mind-session";
import { TherapyAfterPanel } from "./therapy-after";
import { TherapyLivePanel } from "./therapy-live";
import {
  applySessionAfterToRecord,
  buildLiveSessionTranscript,
  classifyTherapyFullPass,
  createTopicIds,
  defaultTherapyAfterState,
  deleteTherapyAfterState,
  deleteTherapyBriefInfo,
  loadTherapyAfterState,
  loadTherapyBriefInfo,
  mergeTherapyPrepareResult,
  mergeTopicChecks,
  saveTherapyAfterState,
  saveTherapyBriefInfo,
  SessionCheckScheduler,
  sessionHappenedDateIso,
  type TherapyAfterState,
  type TherapyBriefInfo,
  type TherapyStage,
  type TopicCheckStatus,
} from "./therapy-logic";
import { TherapyPreparePanel } from "./therapy-prepare";
import "./mind.css";

export interface TherapyScreenProps {
  store?: HealthStore;
  api?: ApiClient;
  captureDeps?: CaptureDependencies;
  mp3Encode?: Mp3EncodeFn;
}

export function TherapyScreen({
  store: providedStore,
  api: providedApi,
  captureDeps,
  mp3Encode,
}: TherapyScreenProps = {}) {
  const services = useScreenServices();
  const store = useMemo(() => providedStore ?? services.store ?? getAppStore(), [providedStore, services.store]);
  const api = useMemo(() => providedApi ?? services.api ?? createApiClient(), [providedApi, services.api]);
  const crisis = useCrisis();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryId = searchParams.get("id");

  const [selectedId, setSelectedId] = useState<string | null>(queryId);
  const [stageChoice, setStageChoice] = useState<{ sessionId: string; stage: TherapyStage } | null>(null);
  const [briefInfoState, setBriefInfoState] = useState<{ sessionId: string; info: TherapyBriefInfo } | null>(null);
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [briefError, setBriefError] = useState<ApiError | null>(null);
  const [briefNotice, setBriefNotice] = useState<string | null>(null);

  const [topicChecks, setTopicChecks] = useState<TopicCheckStatus[]>([]);
  const [checkError, setCheckError] = useState<ApiError | null>(null);
  const [endingSession, setEndingSession] = useState(false);
  const [fullPassError, setFullPassError] = useState<string | null>(null);
  const [fullPassEmptyNotice, setFullPassEmptyNotice] = useState<string | null>(null);

  const [afterError, setAfterError] = useState<ApiError | null>(null);
  const [retryingAfter, setRetryingAfter] = useState(false);
  const [afterStateRecord, setAfterStateRecord] = useState<{ sessionId: string; state: TherapyAfterState } | null>(null);
  const [plainNoteNotice, setPlainNoteNotice] = useState<string | null>(null);

  const seqRef = useRef(0);
  const recoveredSessionRef = useRef<string | null>(null);
  const loadedAfterRef = useRef<string | null>(null);
  const endLockRef = useRef(false);
  const aliveRef = useRef(true);
  const plannedTopicsRef = useRef<readonly TherapyTopic[]>([]);
  const selectedSessionIdRef = useRef<string | null>(null);
  const crisisConsiderAnswerRef = useRef(crisis.considerAnswer);

  useEffect(() => {
    crisisConsiderAnswerRef.current = crisis.considerAnswer;
  }, [crisis.considerAnswer]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      seqRef.current += 1;
    };
  }, []);

  const { data, loading, error } = useStoreQuery(
    ["therapy-screen", selectedId ?? queryId ?? "auto"],
    async (current) => {
      const [meta, settings, rawSessions] = await Promise.all([
        current.getMeta(),
        current.getSettings(),
        current.listTherapySessions(),
      ]);
      const sessions = rawSessions
        .slice()
        .sort((a, b) => timeValue(b.scheduledAt ?? b.at) - timeValue(a.scheduledAt ?? a.at) || a.id.localeCompare(b.id));
      const preferred = selectedId ?? queryId;
      const selectedSession =
        (preferred ? sessions.find((s) => s.id === preferred) : undefined) ??
        sessions.find((s) => s.status === "in_progress") ??
        sessions.find((s) => s.status === "planned") ??
        sessions[0] ??
        null;
      return { meta, settings, sessions, selectedSession };
    },
    store,
  );

  const language: Language = data?.settings.language ?? "en";
  const selectedSession = data?.selectedSession ?? null;
  const briefInfo: TherapyBriefInfo =
    selectedSession && briefInfoState?.sessionId === selectedSession.id
      ? briefInfoState.info
      : { sinceLastSession: [], tried: [] };
  const afterState: TherapyAfterState =
    selectedSession && afterStateRecord?.sessionId === selectedSession.id
      ? afterStateRecord.state
      : defaultTherapyAfterState();
  const defaultStage: TherapyStage = selectedSession?.status === "completed" ? "after" : "prepare";
  const stage: TherapyStage =
    selectedSession && stageChoice?.sessionId === selectedSession.id ? stageChoice.stage : defaultStage;

  useEffect(() => {
    plannedTopicsRef.current = selectedSession?.plannedTopics ?? [];
    selectedSessionIdRef.current = selectedSession?.id ?? null;
  }, [selectedSession?.id, selectedSession?.plannedTopics]);

  const setStage = useCallback(
    (next: TherapyStage, sessionIdOverride?: string) => {
      const targetId = sessionIdOverride ?? selectedSession?.id;
      if (targetId) setStageChoice({ sessionId: targetId, stage: next });
    },
    [selectedSession?.id],
  );

  const { state: audioState, controller } = useAudioController({
    mode: "session",
    language,
    api,
    store,
    captureDeps,
    mp3Encode,
  });

  const runSessionAfterWithSafety = useCallback(
    async (session: TherapySessionRecord, baseState: TherapyAfterState) => {
      if (session.transcriptSegments.length === 0) return;
      const fullText = session.transcriptSegments.map((s) => s.text).join("\n");
      const deviceCrisis = crisisKeywords(fullText);
      const sentTopics = session.plannedTopics.slice(0, BRIEF_ITEM_MAX);
      const sentTopicIds = new Set(sentTopics.map((t) => t.id));

      const preState: TherapyAfterState = {
        ...baseState,
        crisisPaused: deviceCrisis && !baseState.crisisAcknowledged ? true : baseState.crisisPaused,
        pendingAfterCall: true,
      };
      await saveTherapyAfterState(session.id, preState);
      if (aliveRef.current && selectedSessionIdRef.current === session.id) {
        setAfterStateRecord({ sessionId: session.id, state: preState });
        if (deviceCrisis && !baseState.crisisAcknowledged) {
          crisisConsiderAnswerRef.current(fullText, true);
        }
      }

      const afterRes = await api.sessionAfter({
        language,
        transcript: { segments: session.transcriptSegments },
        topics: sentTopics,
      });

      let serverCrisis = afterRes.ok && afterRes.data.safety.crisis;
      if (!deviceCrisis && !serverCrisis) {
        const safetyText = truncateSafe(fullText.replaceAll("\u0000", "").trim(), TRANSCRIPT_MAX_CHARS);
        if (safetyText) {
          const screenRes = await api.safetyScreen({ text: safetyText });
          if (screenRes.ok && screenRes.data.crisis) serverCrisis = true;
        }
      }

      const shouldPause = (deviceCrisis || serverCrisis) && !baseState.crisisAcknowledged;
      if (shouldPause) {
        const pausedState: TherapyAfterState = {
          ...baseState,
          crisisPaused: true,
          stoppedWithoutNotes: false,
          stashedAfter: afterRes.ok ? afterRes.data : baseState.stashedAfter,
          pendingAfterCall: false,
        };
        await saveTherapyAfterState(session.id, pausedState);
        if (aliveRef.current && selectedSessionIdRef.current === session.id) {
          crisisConsiderAnswerRef.current(fullText, true);
          setAfterStateRecord({ sessionId: session.id, state: pausedState });
          setAfterError(afterRes.ok ? null : afterRes.error);
          setStage("after", session.id);
        }
        return;
      }

      if (afterRes.ok) {
        const cleanState: TherapyAfterState = {
          ...baseState,
          crisisPaused: false,
          stashedAfter: null,
          pendingAfterCall: false,
        };
        await saveTherapyAfterState(session.id, cleanState);
        const completed = applySessionAfterToRecord({
          session,
          after: afterRes.data,
          sentTopicIds,
          now: services.now(),
        });
        await store.putTherapySession(completed);
        if (aliveRef.current && selectedSessionIdRef.current === session.id) {
          setAfterStateRecord({ sessionId: session.id, state: cleanState });
          setAfterError(null);
          setStage("after", completed.id);
        }
        return;
      }

      const errState: TherapyAfterState = {
        ...baseState,
        crisisPaused: false,
        pendingAfterCall: false,
      };
      await saveTherapyAfterState(session.id, errState);
      if (aliveRef.current && selectedSessionIdRef.current === session.id) {
        setAfterStateRecord({ sessionId: session.id, state: errState });
        setAfterError(afterRes.error);
        setStage("after", session.id);
      }
    },
    [api, language, services, setStage, store],
  );

  // Load informational brief sections & persisted After crisis state for selected session
  const selectedSessionId = selectedSession?.id ?? null;
  useEffect(() => {
    if (!selectedSessionId) {
      loadedAfterRef.current = null;
      return;
    }
    let cancel = false;
    void loadTherapyBriefInfo(selectedSessionId).then((loaded) => {
      if (!cancel) setBriefInfoState({ sessionId: selectedSessionId, info: loaded });
    });
    if (loadedAfterRef.current !== selectedSessionId && selectedSession) {
      loadedAfterRef.current = selectedSessionId;
      void loadTherapyAfterState(selectedSessionId).then((loadedAfter) => {
        if (cancel) return;
        const fullText = selectedSession.transcriptSegments.map((s) => s.text).join("\n");
        const deviceCrisis = fullText ? crisisKeywords(fullText) : false;
        const mustPause =
          loadedAfter.crisisPaused ||
          (deviceCrisis && !loadedAfter.crisisAcknowledged && !loadedAfter.stoppedWithoutNotes);

        if (mustPause) {
          const synced: TherapyAfterState = loadedAfter.crisisPaused
            ? loadedAfter
            : { ...loadedAfter, crisisPaused: true };
          void saveTherapyAfterState(selectedSessionId, synced);
          setAfterStateRecord({ sessionId: selectedSessionId, state: synced });
          crisisConsiderAnswerRef.current(fullText, true);
          return;
        }

        setAfterStateRecord({ sessionId: selectedSessionId, state: loadedAfter });
        if (
          loadedAfter.pendingAfterCall &&
          !loadedAfter.stoppedWithoutNotes &&
          !loadedAfter.crisisAcknowledged &&
          selectedSession.transcriptSegments.length > 0 &&
          selectedSession.notes.length === 0
        ) {
          void runSessionAfterWithSafety(selectedSession, loadedAfter);
        }
      });
    }
    return () => {
      cancel = true;
    };
  }, [runSessionAfterWithSafety, selectedSession, selectedSessionId]);

  // Recover interrupted or pending full-pass recordings after reload
  const selectedStatus = selectedSession?.status ?? null;
  useEffect(() => {
    if (!selectedSessionId) return;
    if (recoveredSessionRef.current === selectedSessionId) return;
    const status = controller.getState().status;
    if (
      status === "recording" ||
      status === "paused" ||
      status === "starting" ||
      status === "stopping" ||
      status === "processing"
    ) {
      return;
    }
    let cancel = false;
    void (async () => {
      const saved = await controller.listRecoverableRecordings(selectedSessionId, "therapy");
      if (cancel) return;
      recoveredSessionRef.current = selectedSessionId;
      const latest = saved[0];
      if (!latest) return;
      const shouldRecover = selectedStatus === "in_progress" || latest.hasPendingFullPass;
      if (!shouldRecover) return;
      const ok = await controller.recoverRecording(latest.recordingId);
      if (!ok || cancel) return;
      if (selectedStatus !== "completed") {
        setStage("live", selectedSessionId);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [controller, selectedSessionId, selectedStatus, setStage]);

  // Live crisis check on transcript updates
  useEffect(() => {
    if (stage !== "live") return;
    const chunkText = audioState.liveChunks
      .filter((c) => c.status === "done" && c.text.trim().length > 0)
      .map((c) => c.text)
      .join(" ");
    const combined = [audioState.liveTranscript, chunkText].filter((p) => p.trim()).join(" ");
    if (combined.trim()) crisis.considerLive(combined);
  }, [stage, audioState.liveTranscript, audioState.liveChunks, crisis]);

  // Throttled live Pause check scheduler with monotonic topic merging
  const schedulerRef = useRef<SessionCheckScheduler | null>(null);
  useEffect(() => {
    const scheduler = new SessionCheckScheduler({
      callCheck: (req) => api.sessionCheck(req),
      onTopics: (topics) => {
        const allowed = new Set(plannedTopicsRef.current.map((t) => t.id));
        setTopicChecks((prev) => mergeTopicChecks(prev, topics, allowed));
      },
      onError: (err) => setCheckError(err),
    });
    schedulerRef.current = scheduler;
    return () => {
      scheduler.dispose();
      schedulerRef.current = null;
    };
  }, [api]);

  useEffect(() => {
    if (stage !== "live" || !selectedSession || selectedSession.plannedTopics.length === 0) return;
    if (audioState.status !== "recording" && audioState.status !== "paused") return;
    const transcript = buildLiveSessionTranscript(audioState.liveChunks, audioState.liveTranscript);
    if (transcript.segments.length === 0) return;
    schedulerRef.current?.update({
      language,
      topics: selectedSession.plannedTopics,
      transcript,
    });
  }, [stage, selectedSession, language, audioState.status, audioState.liveChunks, audioState.liveTranscript]);

  function handleSelectSession(sessionId: string) {
    if (
      audioState.status === "recording" ||
      audioState.status === "paused" ||
      audioState.status === "starting"
    ) {
      return;
    }
    seqRef.current += 1;
    recoveredSessionRef.current = null;
    loadedAfterRef.current = null;
    setBriefError(null);
    setBriefNotice(null);
    setFullPassError(null);
    setFullPassEmptyNotice(null);
    setAfterError(null);
    setTopicChecks([]);
    setCheckError(null);
    setPlainNoteNotice(null);
    setSelectedId(sessionId);
    setSearchParams({ id: sessionId });
  }

  async function generateBrief(session: TherapySessionRecord, isRefresh: boolean) {
    seqRef.current += 1;
    const token = seqRef.current;
    setLoadingBrief(true);
    setBriefError(null);
    setBriefNotice(null);
    try {
      const history = await store.getHistoryDigest("mind");
      const itemIds = createTopicIds(20);
      const res = await api.therapyPrepare({
        language,
        history,
        itemIds,
      });
      if (!aliveRef.current || seqRef.current !== token) return;
      if (!res.ok) {
        setBriefError(res.error);
        return;
      }
      const merged = mergeTherapyPrepareResult({
        existingPlannedTopics: isRefresh ? session.plannedTopics : [],
        aiResponse: res.data,
        allowedSentIds: new Set(itemIds),
      });
      await saveTherapyBriefInfo(session.id, merged.briefInfo);
      setBriefInfoState({ sessionId: session.id, info: merged.briefInfo });
      await store.putTherapySession({
        ...session,
        plannedTopics: merged.plannedTopics,
        updatedAt: services.now(),
      });
      if (!aliveRef.current || seqRef.current !== token) return;
      if (isRefresh) {
        setBriefNotice("Brief refreshed from your Mind check-ins and current medicine list. Your own topics were kept.");
      }
    } finally {
      if (aliveRef.current && seqRef.current === token) {
        setLoadingBrief(false);
      }
    }
  }

  async function handleCreateSession(title: string, dateIso: string) {
    const clock = services.now();
    const id = createStoreId("th");
    const created: TherapySessionRecord = {
      id,
      status: "planned",
      at: dateIso,
      scheduledAt: dateIso,
      title,
      consentGiven: false,
      plannedTopics: [],
      transcriptSegments: [],
      notes: [],
      suggestedToTry: [],
      topicsNotReached: [],
      createdAt: clock,
      updatedAt: clock,
    };
    await store.putTherapySession(created);
    recoveredSessionRef.current = id;
    loadedAfterRef.current = id;
    setBriefError(null);
    setBriefNotice(null);
    setAfterStateRecord({ sessionId: id, state: defaultTherapyAfterState() });
    setSelectedId(id);
    setSearchParams({ id });
    setStage("prepare", id);
    await generateBrief(created, false);
  }

  async function handleUpdateSessionMeta(session: TherapySessionRecord, title: string, dateIso: string) {
    await store.putTherapySession({
      ...session,
      title,
      at: dateIso,
      scheduledAt: dateIso,
      updatedAt: services.now(),
    });
  }

  async function handleDeleteSession(sessionId: string) {
    const sess = await store.getTherapySession(sessionId);
    if (sess?.audioId) {
      await store.deleteAudio(sess.audioId).catch(() => undefined);
    }
    await Promise.all([deleteTherapyBriefInfo(sessionId), deleteTherapyAfterState(sessionId)]);
    await store.deleteTherapySession(sessionId);
    setAfterStateRecord(null);
    loadedAfterRef.current = null;
    setSelectedId(null);
    setStageChoice(null);
    setSearchParams({});
  }

  async function handleEditTopic(topicId: string, newText: string) {
    if (!selectedSession) return;
    const nextTopics = selectedSession.plannedTopics.map((t) =>
      t.id === topicId ? { ...t, text: newText } : t,
    );
    await store.putTherapySession({
      ...selectedSession,
      plannedTopics: nextTopics,
      updatedAt: services.now(),
    });
  }

  async function handleRemoveTopic(topicId: string) {
    if (!selectedSession) return;
    const nextTopics = selectedSession.plannedTopics.filter((t) => t.id !== topicId);
    await store.putTherapySession({
      ...selectedSession,
      plannedTopics: nextTopics,
      updatedAt: services.now(),
    });
  }

  async function handleAddTopic(text: string) {
    if (!selectedSession || selectedSession.plannedTopics.length >= BRIEF_ITEM_MAX) return;
    const topic: TherapyTopic = { id: createStoreId("top"), text };
    await store.putTherapySession({
      ...selectedSession,
      plannedTopics: [...selectedSession.plannedTopics, topic],
      updatedAt: services.now(),
    });
  }

  async function handleEditBriefInfoItem(section: "sinceLastSession" | "tried", id: string, newText: string) {
    if (!selectedSession) return;
    const nextInfo: TherapyBriefInfo = {
      ...briefInfo,
      [section]: briefInfo[section].map((item) => (item.id === id ? { ...item, text: newText } : item)),
    };
    setBriefInfoState({ sessionId: selectedSession.id, info: nextInfo });
    await saveTherapyBriefInfo(selectedSession.id, nextInfo);
  }

  async function handleRemoveBriefInfoItem(section: "sinceLastSession" | "tried", id: string) {
    if (!selectedSession) return;
    const nextInfo: TherapyBriefInfo = {
      ...briefInfo,
      [section]: briefInfo[section].filter((item) => item.id !== id),
    };
    setBriefInfoState({ sessionId: selectedSession.id, info: nextInfo });
    await saveTherapyBriefInfo(selectedSession.id, nextInfo);
  }

  async function handleTogglePriorTry(sess: TherapySessionRecord, itemId: string, tried: boolean) {
    const nextSuggested = sess.suggestedToTry.map((item) =>
      item.id === itemId ? { ...item, tried } : item,
    );
    await store.putTherapySession({
      ...sess,
      suggestedToTry: nextSuggested,
      updatedAt: services.now(),
    });
  }

  async function handleConsentChange(checked: boolean) {
    if (!selectedSession) return;
    const clock = services.now();
    const next: TherapySessionRecord = {
      ...selectedSession,
      consentGiven: checked,
      updatedAt: clock,
    };
    if (checked) next.consentAt = clock;
    else delete next.consentAt;
    await store.putTherapySession(next);
  }

  async function handleStartRecording() {
    if (!selectedSession || !selectedSession.consentGiven) return;
    setFullPassError(null);
    setFullPassEmptyNotice(null);
    setTopicChecks([]);
    const clock = services.now();
    const consentAt = selectedSession.consentAt ?? clock;
    await store.putTherapySession({
      ...selectedSession,
      status: "in_progress",
      at: clock,
      consentGiven: true,
      consentAt,
      updatedAt: clock,
    });
    const started = await controller.start({
      mode: "session",
      ownerKind: "therapy",
      ownerId: selectedSession.id,
      language,
    });
    const recId = controller.getState().recordingId;
    if (started && recId) {
      await store.putTherapySession({
        ...selectedSession,
        status: "in_progress",
        at: clock,
        consentGiven: true,
        consentAt,
        audioId: recId,
        updatedAt: services.now(),
      });
    }
  }

  async function finalizeWithFullPass(
    session: TherapySessionRecord,
    fullPass: Awaited<ReturnType<typeof controller.stop>>,
  ) {
    const classified = classifyTherapyFullPass(fullPass);
    if (classified.kind === "failed") {
      // Keep audio for retry and save nothing from live preview.
      setFullPassError(
        classified.error?.message ??
          "AI is busy. Try again in a moment. Your recording is still kept safely on this device.",
      );
      return;
    }
    if (classified.kind === "empty") {
      const oldAudioId = session.audioId;
      await controller.cancel();
      if (oldAudioId) await store.deleteAudio(oldAudioId).catch(() => undefined);
      const cleared: TherapySessionRecord = { ...session, updatedAt: services.now() };
      delete cleared.audioId;
      await store.putTherapySession(cleared);
      setFullPassEmptyNotice("Nothing was heard in the recording. Nothing was saved.");
      return;
    }

    // Save transcript FIRST; delete audio ONLY after the save succeeds.
    const oldAudioId = session.audioId;
    const happenedAt = services.now();
    const savedWithTranscript: TherapySessionRecord = {
      ...session,
      status: "completed",
      at: happenedAt,
      transcriptSegments: classified.segments,
      updatedAt: happenedAt,
    };
    delete savedWithTranscript.audioId;
    try {
      await store.putTherapySession(savedWithTranscript);
    } catch {
      if (aliveRef.current) {
        setFullPassError("Could not save the transcript. Your recording is still kept safely on this device.");
      }
      return;
    }

    await controller.cancel().catch(() => undefined);
    if (oldAudioId) await store.deleteAudio(oldAudioId).catch(() => undefined);

    await runSessionAfterWithSafety(savedWithTranscript, defaultTherapyAfterState());
  }

  async function handleEndSession() {
    if (!selectedSession || endLockRef.current) return;
    endLockRef.current = true;
    setEndingSession(true);
    setFullPassError(null);
    setFullPassEmptyNotice(null);
    try {
      let fullPass = controller.getState().fullPassResult;
      const st = controller.getState();
      if (
        st.status === "recording" ||
        st.status === "paused" ||
        st.status === "starting" ||
        (st.status === "error" && st.hasRecordedAudio)
      ) {
        fullPass = await controller.stop();
      } else if (st.hasRecordedAudio && st.fullPassStatus === "idle") {
        fullPass = await controller.runFullPass();
      }
      if (!aliveRef.current) return;
      const latest = (await store.getTherapySession(selectedSession.id)) ?? selectedSession;
      await finalizeWithFullPass(latest, fullPass);
    } finally {
      endLockRef.current = false;
      if (aliveRef.current) setEndingSession(false);
    }
  }

  async function handleRetryFullPass() {
    if (!selectedSession || endLockRef.current) return;
    endLockRef.current = true;
    setEndingSession(true);
    setFullPassError(null);
    setFullPassEmptyNotice(null);
    try {
      const retried = await controller.retryFullPass();
      if (!aliveRef.current) return;
      const latest = (await store.getTherapySession(selectedSession.id)) ?? selectedSession;
      await finalizeWithFullPass(latest, retried);
    } finally {
      endLockRef.current = false;
      if (aliveRef.current) setEndingSession(false);
    }
  }

  async function handleDiscardAudio() {
    if (!selectedSession) return;
    const oldAudioId = selectedSession.audioId;
    await controller.cancel();
    if (oldAudioId) await store.deleteAudio(oldAudioId).catch(() => undefined);
    const updated: TherapySessionRecord = {
      ...selectedSession,
      status: selectedSession.status === "completed" ? "completed" : "planned",
      updatedAt: services.now(),
    };
    delete updated.audioId;
    await store.putTherapySession(updated);
    setFullPassError(null);
    setFullPassEmptyNotice(null);
  }

  async function handleRetryAfter() {
    if (!selectedSession || retryingAfter || selectedSession.transcriptSegments.length === 0) return;
    setRetryingAfter(true);
    setAfterError(null);
    try {
      await runSessionAfterWithSafety(selectedSession, afterState);
    } finally {
      if (aliveRef.current) setRetryingAfter(false);
    }
  }

  async function handleAfterCrisisContinue() {
    if (!selectedSession) return;
    const stashed = afterState.stashedAfter;
    const nextState: TherapyAfterState = {
      ...afterState,
      crisisPaused: false,
      crisisAcknowledged: true,
      stoppedWithoutNotes: false,
      stashedAfter: null,
      pendingAfterCall: false,
    };
    await saveTherapyAfterState(selectedSession.id, nextState);
    setAfterStateRecord({ sessionId: selectedSession.id, state: nextState });
    if (stashed) {
      const sentIds = new Set(selectedSession.plannedTopics.slice(0, BRIEF_ITEM_MAX).map((t) => t.id));
      const completed = applySessionAfterToRecord({
        session: selectedSession,
        after: stashed,
        sentTopicIds: sentIds,
        now: services.now(),
      });
      await store.putTherapySession(completed);
      return;
    }
    if (selectedSession.transcriptSegments.length > 0 && selectedSession.notes.length === 0) {
      setRetryingAfter(true);
      try {
        await runSessionAfterWithSafety(selectedSession, nextState);
      } finally {
        if (aliveRef.current) setRetryingAfter(false);
      }
    }
  }

  async function handleAfterCrisisSavePlainNote() {
    if (!selectedSession) return;
    const words = selectedSession.transcriptSegments.map((s) => s.text.trim()).filter(Boolean);
    const checkIn = plainCheckInRecord(words, services.now());
    let saved = afterState.plainNoteSaved;
    if (checkIn) {
      await store.saveMindCheckIn(checkIn);
      saved = true;
      setPlainNoteNotice("Saved transcript as a plain check-in note.");
    }
    const nextState: TherapyAfterState = {
      ...afterState,
      crisisPaused: false,
      crisisAcknowledged: true,
      stoppedWithoutNotes: true,
      plainNoteSaved: saved,
      stashedAfter: null,
      pendingAfterCall: false,
    };
    await saveTherapyAfterState(selectedSession.id, nextState);
    setAfterStateRecord({ sessionId: selectedSession.id, state: nextState });
  }

  async function handleAfterCrisisStop() {
    if (!selectedSession) return;
    const nextState: TherapyAfterState = {
      ...afterState,
      crisisPaused: false,
      crisisAcknowledged: true,
      stoppedWithoutNotes: true,
      stashedAfter: null,
      pendingAfterCall: false,
    };
    await saveTherapyAfterState(selectedSession.id, nextState);
    setAfterStateRecord({ sessionId: selectedSession.id, state: nextState });
  }

  const sessions = data?.sessions ?? [];

  return (
    <Screen title="Therapy session" at={stage === "after" ? 3 : 2}>
      <div className="stack">
        {loading && !data ? <p className="working" role="status">Loading your sessions.</p> : null}
        {error ? <p role="alert">{error.message}</p> : null}
        {data ? <SampleNotice lifecycle={data.meta?.lifecycle} /> : null}
        <p className="muted">
          Your therapist&apos;s judgement comes first. This is not a diagnosis.
        </p>

        {selectedSession ? (
          <div className="mind-tabs" role="tablist" aria-label="Therapy session steps">
            <button
              type="button"
              role="tab"
              aria-selected={stage === "prepare"}
              className="mind-tab"
              onClick={() => setStage("prepare")}
            >
              Prepare
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={stage === "live"}
              className="mind-tab"
              onClick={() => setStage("live")}
            >
              Session
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={stage === "after"}
              className="mind-tab"
              onClick={() => setStage("after")}
            >
              After ({dayLabel(sessionHappenedDateIso(selectedSession))})
            </button>
          </div>
        ) : null}

        {stage === "prepare" || !selectedSession ? (
          <TherapyPreparePanel
            store={store}
            api={api}
            language={language}
            captureDeps={captureDeps}
            sessions={sessions}
            selectedSession={selectedSession}
            briefInfo={briefInfo}
            loadingBrief={loadingBrief}
            briefError={briefError}
            briefNotice={briefNotice}
            onSelectSession={handleSelectSession}
            onCreateSession={handleCreateSession}
            onUpdateSessionMeta={handleUpdateSessionMeta}
            onDeleteSession={handleDeleteSession}
            onGenerateBrief={(isRefresh) => {
              if (!selectedSession) return Promise.resolve();
              return generateBrief(selectedSession, isRefresh);
            }}
            onEditTopic={handleEditTopic}
            onRemoveTopic={handleRemoveTopic}
            onAddTopic={handleAddTopic}
            onEditBriefInfoItem={handleEditBriefInfoItem}
            onRemoveBriefInfoItem={handleRemoveBriefInfoItem}
            onTogglePriorTry={handleTogglePriorTry}
            onContinueToRecord={() => setStage("live")}
          />
        ) : null}

        {stage === "live" && selectedSession ? (
          <TherapyLivePanel
            sessionTitle={selectedSession.title}
            audioState={audioState}
            plannedTopics={selectedSession.plannedTopics}
            topicChecks={topicChecks}
            consentChecked={selectedSession.consentGiven}
            consentAt={selectedSession.consentAt}
            checkError={checkError}
            endingSession={endingSession}
            fullPassError={fullPassError}
            fullPassEmptyNotice={fullPassEmptyNotice}
            hasRecoverableAudio={
              audioState.hasRecordedAudio &&
              audioState.status !== "recording" &&
              audioState.status !== "paused"
            }
            onConsentChange={(checked) => void handleConsentChange(checked)}
            onStartRecording={() => void handleStartRecording()}
            onPauseRecording={() => void controller.pause()}
            onResumeRecording={() => void controller.resume()}
            onRetryLiveChunks={() => void controller.retryFailedLiveChunks()}
            onEndSession={() => void handleEndSession()}
            onRetryFullPass={() => void handleRetryFullPass()}
            onDiscardAudio={() => void handleDiscardAudio()}
            onBackToPrepare={() => setStage("prepare")}
          />
        ) : null}

        {stage === "after" && selectedSession ? (
          <TherapyAfterPanel
            session={selectedSession}
            language={language}
            afterError={afterError}
            retryingAfter={retryingAfter}
            crisisPaused={afterState.crisisPaused}
            stoppedWithoutNotes={afterState.stoppedWithoutNotes}
            plainNoteSaved={afterState.plainNoteSaved}
            plainNoteNotice={plainNoteNotice}
            onCrisisContinue={() => void handleAfterCrisisContinue()}
            onCrisisSavePlainNote={() => void handleAfterCrisisSavePlainNote()}
            onCrisisStop={() => void handleAfterCrisisStop()}
            onRetryAfter={() => void handleRetryAfter()}
            onUpdateSession={async (next) => {
              await store.putTherapySession(next);
            }}
            onDeleteSession={handleDeleteSession}
            onBackToPrepare={() => setStage("prepare")}
          />
        ) : null}
      </div>
    </Screen>
  );
}
