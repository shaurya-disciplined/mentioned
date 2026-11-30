import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { type ApiError } from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import {
  createStoreId,
  isClashCheckEnabledForVisit,
  type BriefItem,
  type CatchReportRecord,
  type HealthStore,
  type Language,
  type MedicineRecord,
  type UserSettings,
  type VisitBriefRecord,
  type VisitQuestionRecord,
  type VisitRecord,
} from "@mentioned/core/store";
import { createApiClient, type ApiClient } from "../../api/client";
import { useAudioController, type CaptureDependencies, type Mp3EncodeFn } from "../../audio";
import { getAppStore, useStoreQuery } from "../../store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Notice } from "../../ui/notice";
import { Screen } from "../../ui/screen";
import { LiveVisitPanel } from "./components/LiveVisitPanel";
import { PreparePanel } from "./components/PreparePanel";
import { ResearchModeSwitch, useResearchMode } from "./components/ResearchNote";
import { VisitOutcomeSection } from "./components/VisitOutcomeSection";
import {
  appendBriefItem,
  confirmAfterVisit,
  buildChecklistTranscript,
  ChecklistScheduler,
  completeVisitAndGenerateCatch,
  createBriefCandidateIds,
  describeVisitProcessingStep,
  editBriefItem,
  includeOpenQuestionsInBrief,
  LatestRequestGuard,
  LiveSafetyMonitor,
  loadSavedVisitOutcome,
  mergeBriefOnRefresh,
  mergeMentionedItems,
  remapMentionedAfterEdit,
  removeBriefItem,
  saveResearchResult,
  SingleFlightLock,
  type AfterVisitSelection,
  type CompleteVisitOutcome,
  type VisitClashSummary,
  type VisitProcessingStep,
  type VisitStage,
} from "./logic";
import "./visit.css";

export interface VisitScreenProps {
  store?: HealthStore;
  api?: ApiClient;
  captureDeps?: CaptureDependencies;
  mp3Encode?: Mp3EncodeFn;
}

interface VisitLoaderData {
  visits: VisitRecord[];
  settings: UserSettings;
  activeMedicines: MedicineRecord[];
  activeMedicineNames: string[];
  selectedVisit: VisitRecord | null;
  brief: VisitBriefRecord | null;
  questions: VisitQuestionRecord[];
  catchReport: CatchReportRecord | null;
  savedOutcome: Omit<CompleteVisitOutcome, "afterError"> | null;
}

export function VisitScreen({
  store: providedStore,
  api: providedApi,
  captureDeps,
  mp3Encode,
}: VisitScreenProps = {}) {
  const store = useMemo(() => providedStore ?? getAppStore(), [providedStore]);
  const api = useMemo(() => providedApi ?? createApiClient(), [providedApi]);
  const [searchParams, setSearchParams] = useSearchParams();
  const queryVisitId = searchParams.get("id");

  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(queryVisitId);
  const [stageChoice, setStageChoice] = useState<{ visitId: string; stage: VisitStage } | null>(null);
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [briefError, setBriefError] = useState<ApiError | null>(null);
  const [briefNotice, setBriefNotice] = useState<string | null>(null);

  const [sessionConsent, setSessionConsent] = useState<{
    visitId: string | null;
    checked: boolean;
    at?: string;
  }>({ visitId: null, checked: false });
  const [checklistError, setChecklistError] = useState<ApiError | null>(null);
  const [endingVisit, setEndingVisit] = useState(false);
  const [processingStep, setProcessingStep] = useState<VisitProcessingStep | null>(null);
  const [earlyClashes, setEarlyClashes] = useState<VisitClashSummary | null>(null);
  const [retryingMissingParts, setRetryingMissingParts] = useState(false);
  const [retryingReport, setRetryingReport] = useState(false);
  const [pendingClaim, setPendingClaim] = useState<string | null>(null);
  const [researchError, setResearchError] = useState<{ claim: string; error: ApiError } | null>(null);
  const [liveOutcome, setLiveOutcome] = useState<CompleteVisitOutcome | null>(null);

  const requestGuardRef = useRef(new LatestRequestGuard());
  const endLockRef = useRef(new SingleFlightLock());
  const saveMedsLockRef = useRef(new SingleFlightLock());
  const recoveredVisitRef = useRef<string | null>(null);
  const briefRef = useRef<VisitBriefRecord | null>(null);
  const selectedVisitIdRef = useRef<string | null>(queryVisitId);
  const crisisVisitIdsRef = useRef(new Set<string>());
  const [crisisSession, setCrisisSession] = useState<{ visitId: string } | null>(null);

  const { data, loading, error, reload } = useStoreQuery<VisitLoaderData>(
    ["visit-screen", selectedVisitId ?? queryVisitId ?? "auto"],
    async (s) => {
      const [visits, settings, activeMeds] = await Promise.all([
        s.listVisits(),
        s.getSettings(),
        s.listMedicines({ activeOnly: true }),
      ]);

      const activeMedicineNames = activeMeds.map((m) => m.name || m.phraseAsSaid);
      const preferredId = selectedVisitId ?? queryVisitId;
      const selectedVisit =
        (preferredId ? visits.find((v) => v.id === preferredId) : undefined) ??
        visits.find((v) => v.status === "in_progress") ??
        visits.find((v) => v.status === "planned") ??
        visits[0] ??
        null;

      if (!selectedVisit) {
        return {
          visits,
          settings,
          activeMedicines: activeMeds,
          activeMedicineNames,
          selectedVisit: null,
          brief: null,
          questions: [],
          catchReport: null,
          savedOutcome: null,
        };
      }

      const [briefs, questions, catchReports] = await Promise.all([
        s.listVisitBriefs(selectedVisit.id),
        s.listVisitQuestions(selectedVisit.id),
        s.listCatchReports(selectedVisit.id),
      ]);

      const brief = briefs[0] ?? null;
      const catchReport = catchReports[0] ?? null;
      const savedOutcome =
        selectedVisit.status === "completed"
          ? await loadSavedVisitOutcome({
              store: s,
              visit: selectedVisit,
              brief,
              settings,
              catchReport,
            })
          : null;

      return {
        visits,
        settings,
        activeMedicines: activeMeds,
        activeMedicineNames,
        selectedVisit,
        brief,
        questions,
        catchReport,
        savedOutcome,
      };
    },
    store,
  );

  const language: Language = data?.settings.language ?? "en";
  const selectedVisit = data?.selectedVisit ?? null;
  const brief = data?.brief ?? null;
  const defaultStage: VisitStage = selectedVisit?.status === "completed" ? "catch" : "prepare";
  const stage: VisitStage =
    selectedVisit && stageChoice?.visitId === selectedVisit.id ? stageChoice.stage : defaultStage;
  const setStage = useCallback(
    (next: VisitStage, visitIdOverride?: string) => {
      const targetId = visitIdOverride ?? selectedVisit?.id;
      if (targetId) {
        setStageChoice({ visitId: targetId, stage: next });
      }
    },
    [selectedVisit?.id],
  );

  useEffect(() => {
    briefRef.current = brief;
  }, [brief]);

  useEffect(() => {
    selectedVisitIdRef.current = selectedVisit?.id ?? null;
  }, [selectedVisit?.id]);

  const { state: audioState, controller } = useAudioController({
    mode: "visit",
    language,
    api,
    store,
    captureDeps,
    mp3Encode,
  });

  // Recover interrupted or pending full-pass recordings after reload
  const selectedVisitIdForRecovery = selectedVisit?.id ?? null;
  const selectedVisitStatusForRecovery = selectedVisit?.status ?? null;
  useEffect(() => {
    if (!selectedVisitIdForRecovery) return;
    if (recoveredVisitRef.current === selectedVisitIdForRecovery) return;
    const currentStatus = controller.getState().status;
    if (
      currentStatus === "recording" ||
      currentStatus === "paused" ||
      currentStatus === "starting" ||
      currentStatus === "stopping" ||
      currentStatus === "processing"
    ) {
      return;
    }

    let cancelled = false;

    void (async () => {
      const [saved, visit] = await Promise.all([
        controller.listRecoverableRecordings(selectedVisitIdForRecovery, "visit"),
        store.getVisit(selectedVisitIdForRecovery),
      ]);
      if (cancelled) return;
      recoveredVisitRef.current = selectedVisitIdForRecovery;

      const latest = saved[0];
      if (!latest) return;

      const shouldRecover =
        selectedVisitStatusForRecovery === "in_progress" ||
        latest.hasPendingFullPass ||
        visit?.hasUntranscribedParts === true;
      if (!shouldRecover) return;

      const ok = await controller.recoverRecording(latest.recordingId);
      if (!ok || cancelled) return;
      if (selectedVisitStatusForRecovery !== "completed") {
        setStage("live", selectedVisitIdForRecovery);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    selectedVisitIdForRecovery,
    selectedVisitStatusForRecovery,
    controller,
    store,
    setStage,
  ]);

  // Throttled non-overlapping live checklist scheduler
  const schedulerRef = useRef<ChecklistScheduler | null>(null);
  useEffect(() => {
    const scheduler = new ChecklistScheduler({
      callChecklist: (req) => api.visitChecklist(req),
      onError: (err) => setChecklistError(err),
      onMentioned: (merged) => {
        const currentBrief = briefRef.current;
        if (!currentBrief) return;
        const allowed = new Set(currentBrief.items.map((i) => i.id));
        const monotonic = mergeMentionedItems(
          currentBrief.mentionedItems,
          merged,
          allowed,
        );
        const updated: VisitBriefRecord = {
          ...currentBrief,
          mentionedItems: monotonic,
          updatedAt: new Date().toISOString(),
        };
        briefRef.current = updated;
        void store.putVisitBrief(updated);
      },
    });
    schedulerRef.current = scheduler;
    return () => {
      scheduler.dispose();
      schedulerRef.current = null;
    };
  }, [api, store]);

  useEffect(() => {
    if (stage !== "live" || !brief || brief.items.length === 0) return;
    if (audioState.status !== "recording" && audioState.status !== "paused") return;
    const transcript = buildChecklistTranscript(
      audioState.liveChunks,
      audioState.liveTranscript,
    );
    if (transcript.segments.length === 0) return;
    schedulerRef.current?.update({
      language,
      items: brief.items,
      mentioned: brief.mentionedItems,
      transcript,
    });
  }, [
    stage,
    brief,
    language,
    audioState.status,
    audioState.liveChunks,
    audioState.liveTranscript,
  ]);

  const safetyRef = useRef<LiveSafetyMonitor | null>(null);
  useEffect(() => {
    const monitor = new LiveSafetyMonitor({
      callSafetyScreen: (req) => api.safetyScreen(req),
      onCrisis: () => {
        const visitId = selectedVisitIdRef.current;
        if (!visitId) return;
        crisisVisitIdsRef.current.add(visitId);
        setCrisisSession({ visitId });
        void (async () => {
          const current = await store.getVisit(visitId);
          if (!current || current.crisisDetected) return;
          await store.putVisit({
            ...current,
            crisisDetected: true,
            updatedAt: new Date().toISOString(),
          });
        })();
      },
    });
    safetyRef.current = monitor;
    return () => {
      monitor.dispose();
      safetyRef.current = null;
    };
  }, [api, store]);

  useEffect(() => {
    safetyRef.current?.reset();
  }, [selectedVisit?.id]);

  useEffect(() => {
    if (stage !== "live") return;
    const chunkText = audioState.liveChunks
      .filter((chunk) => chunk.status === "done" && chunk.text.trim().length > 0)
      .map((chunk) => chunk.text)
      .join(" ");
    const text = [audioState.liveTranscript, chunkText].filter((part) => part && part.trim()).join(" ");
    if (!text.trim()) return;
    safetyRef.current?.update(text);
  }, [stage, audioState.liveTranscript, audioState.liveChunks]);

  const handleSelectVisit = (visitId: string) => {
    if (
      audioState.status === "recording" ||
      audioState.status === "paused" ||
      audioState.status === "starting"
    ) {
      return;
    }
    requestGuardRef.current.invalidate();
    recoveredVisitRef.current = null;
    setLiveOutcome(null);
    setBriefError(null);
    setBriefNotice(null);
    setSessionConsent({ visitId, checked: false });
    setSelectedVisitId(visitId);
    setSearchParams({ id: visitId });
    setStage("prepare", visitId);
  };

  const generateBriefForVisit = useCallback(
    async (
      visit: VisitRecord,
      existingBrief: VisitBriefRecord | null,
      openQuestions: readonly VisitQuestionRecord[],
      isRefresh: boolean,
    ) => {
      const token = requestGuardRef.current.next();
      setLoadingBrief(true);
      setBriefError(null);
      setBriefNotice(null);

      try {
        const history = await store.getHistoryDigest("body", {
          excludeVisitId: visit.id,
          beforeVisitAt: visit.at,
        });
        const itemIds = createBriefCandidateIds(20);
        const res = await api.visitPrepare({
          language,
          history,
          itemIds,
        });

        if (!requestGuardRef.current.isLatest(token)) return;

        if (!res.ok) {
          setBriefError(res.error);
          return;
        }

        const now = new Date().toISOString();
        const nextItems = isRefresh && existingBrief
          ? mergeBriefOnRefresh({
              existingItems: existingBrief.items,
              freshAiItems: res.data.items,
              openQuestions,
            })
          : includeOpenQuestionsInBrief(res.data.items, openQuestions);

        const nextBrief: VisitBriefRecord = {
          id: existingBrief?.id ?? createStoreId("brf"),
          visitId: visit.id,
          at: now,
          language,
          items: nextItems,
          mentionedItems: existingBrief
            ? mergeMentionedItems(
                existingBrief.mentionedItems,
                [],
                new Set(nextItems.map((i) => i.id)),
              )
            : [],
          createdAt: existingBrief?.createdAt ?? now,
          updatedAt: now,
        };

        await store.putVisitBrief(nextBrief);
        if (!requestGuardRef.current.isLatest(token)) return;
        if (isRefresh) {
          setBriefNotice("Brief refreshed from your Body history. Your own edits and questions were kept.");
        }
      } finally {
        if (requestGuardRef.current.isLatest(token)) {
          setLoadingBrief(false);
        }
      }
    },
    [api, language, store],
  );

  const handleCreateVisit = async (title: string, dateIso: string) => {
    const now = new Date().toISOString();
    const visitId = createStoreId("vis");
    const newVisit: VisitRecord = {
      id: visitId,
      status: "planned",
      at: dateIso,
      scheduledAt: dateIso,
      title,
      consentGiven: false,
      transcriptSegments: [],
      createdAt: now,
      updatedAt: now,
    };
    await store.putVisit(newVisit);
    requestGuardRef.current.invalidate();
    recoveredVisitRef.current = visitId;
    setLiveOutcome(null);
    setSessionConsent({ visitId, checked: false });
    setSelectedVisitId(visitId);
    setSearchParams({ id: visitId });
    setStage("prepare", visitId);
    await generateBriefForVisit(newVisit, null, [], false);
  };

  const saveBriefItems = async (
    nextItems: BriefItem[],
    mentionedOverride?: VisitBriefRecord["mentionedItems"],
  ) => {
    if (!selectedVisit) return;
    const now = new Date().toISOString();
    const nextBrief: VisitBriefRecord = {
      id: brief?.id ?? createStoreId("brf"),
      visitId: selectedVisit.id,
      at: brief?.at ?? now,
      language,
      items: nextItems,
      mentionedItems: mentionedOverride ?? brief?.mentionedItems ?? [],
      createdAt: brief?.createdAt ?? now,
      updatedAt: now,
    };
    await store.putVisitBrief(nextBrief);
  };

  const handleEditBriefItem = async (itemId: string, newText: string) => {
    if (!brief) return;
    const nextItems = editBriefItem(brief.items, itemId, newText);
    const updatedItem = nextItems.find((i) => i.text === newText.trim()) ?? nextItems.find((i) => i.id === itemId);
    const nextMentioned = updatedItem
      ? remapMentionedAfterEdit(brief, itemId, updatedItem.id)
      : brief.mentionedItems;
    await saveBriefItems(nextItems, nextMentioned);
  };

  const handleRemoveBriefItem = async (itemId: string) => {
    if (!brief || !selectedVisit) return;
    const removed = brief.items.find((i) => i.id === itemId);
    const nextItems = removeBriefItem(brief.items, itemId);
    const nextMentioned = brief.mentionedItems.filter((m) => m.id !== itemId);
    await saveBriefItems(nextItems, nextMentioned);

    if (removed && removed.kind === "question") {
      const matchingQs = (data?.questions ?? []).filter(
        (q) => q.id === itemId || q.text.trim().toLowerCase() === removed.text.trim().toLowerCase(),
      );
      for (const q of matchingQs) {
        await store.deleteVisitQuestion(q.id);
      }
    }
  };

  const handleAddBriefItem = async (kind: BriefItem["kind"], text: string) => {
    if (!selectedVisit) return;
    const { items: nextItems, added } = appendBriefItem(brief?.items ?? [], kind, text);
    if (!added) return;
    await saveBriefItems(nextItems);

    if (kind === "question") {
      const now = new Date().toISOString();
      await store.putVisitQuestion({
        id: added.id,
        visitId: selectedVisit.id,
        at: now,
        text: added.text,
        status: "open",
        source: "user",
        createdAt: now,
        updatedAt: now,
      });
    }
  };

  const consentChecked =
    sessionConsent.visitId === (selectedVisit?.id ?? null) && sessionConsent.checked;

  const handleConsentChange = async (checked: boolean) => {
    if (!selectedVisit) return;
    const now = new Date().toISOString();
    setSessionConsent({
      visitId: selectedVisit.id,
      checked,
      at: checked ? now : undefined,
    });
    if (checked) {
      await store.putVisit({
        ...selectedVisit,
        consentGiven: true,
        consentAt: now,
        updatedAt: now,
      });
    }
  };

  const handleClashCheckChange = async (enabled: boolean) => {
    if (!selectedVisit) return;
    await store.putVisit({
      ...selectedVisit,
      clashCheckOverride: enabled,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleStartRecording = async () => {
    if (!selectedVisit || !consentChecked) return;
    const now = new Date().toISOString();
    const consentAt = sessionConsent.at ?? selectedVisit.consentAt ?? now;
    await store.putVisit({
      ...selectedVisit,
      status: "in_progress",
      consentGiven: true,
      consentAt,
      updatedAt: now,
    });

    const started = await controller.start({
      mode: "visit",
      ownerKind: "visit",
      ownerId: selectedVisit.id,
      language,
      userMedicineNames: data?.activeMedicineNames,
    });

    const recId = controller.getState().recordingId;
    if (started && recId) {
      await store.putVisit({
        ...selectedVisit,
        status: "in_progress",
        consentGiven: true,
        consentAt,
        audioId: recId,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const finishAndSaveVisit = async (visit: VisitRecord) => {
    if (!data) return;
    const result = await endLockRef.current.run(async () => {
      const token = requestGuardRef.current.next();
      setEndingVisit(true);
      setProcessingStep(null);
      setEarlyClashes(null);
      try {
        let fullPassResult = controller.getState().fullPassResult;
        if (
          audioState.status === "recording" ||
          audioState.status === "paused" ||
          audioState.status === "starting" ||
          (audioState.status === "error" && audioState.hasRecordedAudio)
        ) {
          fullPassResult = await controller.stop();
        } else if (
          audioState.hasRecordedAudio &&
          audioState.fullPassStatus === "idle"
        ) {
          fullPassResult = await controller.runFullPass();
        } else if (
          audioState.hasRecordedAudio &&
          (audioState.fullPassStatus === "partial" || audioState.fullPassStatus === "failed")
        ) {
          fullPassResult = await controller.retryFullPass();
        }

        const snapshotState = controller.getState();
        const latestVisit = (await store.getVisit(visit.id)) ?? visit;
        const crisisAlready =
          latestVisit.crisisDetected === true || crisisVisitIdsRef.current.has(visit.id);
        const latestBrief = briefRef.current ?? brief;

        const outcome = await completeVisitAndGenerateCatch({
          store,
          api,
          visit: crisisAlready ? { ...latestVisit, crisisDetected: true } : latestVisit,
          brief: latestBrief,
          settings: data.settings,
          language,
          fullPassResult,
          liveChunks: snapshotState.liveChunks,
          hasRecordedAudio: snapshotState.hasRecordedAudio,
          recordingId: snapshotState.recordingId ?? latestVisit.audioId,
          onStep: (step) => {
            if (requestGuardRef.current.isLatest(token)) setProcessingStep(step);
          },
          onLocalClashes: (summary) => {
            if (requestGuardRef.current.isLatest(token)) setEarlyClashes(summary);
          },
        });

        if (!requestGuardRef.current.isLatest(token)) return;
        setLiveOutcome(outcome);
        setStage("catch", visit.id);
      } finally {
        setEndingVisit(false);
        setProcessingStep(null);
        setEarlyClashes(null);
      }
    });
    return result;
  };

  const handleRetryMissingParts = async () => {
    if (!selectedVisit || !data || retryingMissingParts) return;
    setRetryingMissingParts(true);
    setProcessingStep(null);
    try {
      let retried = await controller.retryFullPass();
      if (!retried) {
        const saved = await controller.listRecoverableRecordings(selectedVisit.id, "visit");
        const latest = saved[0];
        if (latest) {
          const recovered = await controller.recoverRecording(latest.recordingId);
          if (recovered) {
            retried = await controller.retryFullPass();
          }
        }
      }
      if (!retried) return;
      const snapshotState = controller.getState();
      const latestVisit = (await store.getVisit(selectedVisit.id)) ?? selectedVisit;
      const outcome = await completeVisitAndGenerateCatch({
        store,
        api,
        visit: latestVisit,
        brief: briefRef.current ?? brief,
        settings: data.settings,
        language,
        fullPassResult: retried,
        liveChunks: snapshotState.liveChunks,
        hasRecordedAudio: snapshotState.hasRecordedAudio,
        recordingId: snapshotState.recordingId ?? latestVisit.audioId,
        onStep: setProcessingStep,
      });
      setLiveOutcome(outcome);
      reload();
    } finally {
      setRetryingMissingParts(false);
      setProcessingStep(null);
    }
  };

  const handleRetryReport = async () => {
    if (!selectedVisit || !data || retryingReport) return;
    setRetryingReport(true);
    setProcessingStep(null);
    try {
      const snapshotState = controller.getState();
      const latestVisit = (await store.getVisit(selectedVisit.id)) ?? selectedVisit;
      const captured = snapshotState.fullPassResult;

      const outcome = await completeVisitAndGenerateCatch({
        store,
        api,
        visit: latestVisit,
        brief: briefRef.current ?? brief,
        settings: data.settings,
        language,
        fullPassResult: captured,
        liveChunks: snapshotState.liveChunks,
        hasRecordedAudio: snapshotState.hasRecordedAudio || latestVisit.transcriptSegments.length > 0,
        recordingId: snapshotState.recordingId ?? latestVisit.audioId,
        reuseStoredTranscript: !captured,
        onStep: setProcessingStep,
      });
      setLiveOutcome(outcome);
    } finally {
      setRetryingReport(false);
      setProcessingStep(null);
    }
  };

  const research = useResearchMode(data?.settings.researchModeEnabled ?? false, (enabled) =>
    store.updateSettings({ researchModeEnabled: enabled }).then(() => undefined),
  );

  const handleConfirmAfter = async (selection: AfterVisitSelection) => {
    if (!selectedVisit) return;
    await saveMedsLockRef.current.run(async () => {
      const saved = await confirmAfterVisit(store, selectedVisit.id, selection);
      setLiveOutcome((prev) =>
        prev && prev.visit.id === selectedVisit.id
          ? { ...prev, visit: saved.visit, activeMedicines: saved.activeMedicines }
          : prev,
      );
      reload();
    });
  };

  const handleResearch = async (claim: string) => {
    if (!selectedVisit || !research.enabled) return;
    const current = await store.getVisit(selectedVisit.id);
    if (current?.researchResults?.some((item) => item.claim === claim)) return;
    setPendingClaim(claim);
    try {
      const result = await api.researchLookup({ language, claim });
      if (!result.ok) {
        setResearchError({ claim, error: result.error });
        return;
      }
      setResearchError(null);
      const next = await saveResearchResult(store, selectedVisit.id, claim, result.data);
      setLiveOutcome((prev) =>
        prev && prev.visit.id === selectedVisit.id ? { ...prev, visit: next } : prev,
      );
      reload();
    } finally {
      setPendingClaim(null);
    }
  };

  const displayedOutcome =
    liveOutcome && liveOutcome.visit.id === selectedVisit?.id
      ? liveOutcome
      : data?.savedOutcome ?? null;

  const canRetryMissingParts =
    audioState.fullPassStatus === "partial" ||
    audioState.fullPassStatus === "failed" ||
    displayedOutcome?.mergedTranscript.hasUntranscribedAudio === true;

  const showLiveCrisis =
    selectedVisit?.crisisDetected === true ||
    (selectedVisit !== null && crisisSession?.visitId === selectedVisit.id) ||
    (selectedVisit !== null &&
      selectedVisit.transcriptSegments.length > 0 &&
      crisisKeywords(selectedVisit.transcriptSegments.map((s) => s.text).join(" ")));

  const processingStepText =
    endingVisit ||
    retryingMissingParts ||
    retryingReport ||
    audioState.status === "stopping" ||
    audioState.status === "processing"
      ? describeVisitProcessingStep({
          fullPassStatus: audioState.fullPassStatus,
          fullPassProgress: audioState.fullPassProgress,
          workflowStep: processingStep,
        })
      : null;

  const clashCheckEnabled = selectedVisit && data
    ? isClashCheckEnabledForVisit(selectedVisit, data.settings)
    : (data?.settings.clashCheckEnabled ?? true);

  return (
    <Screen title="Visit" at={stage === "catch" ? 3 : 2}>
      {error ? (
        <Card>
          <div className="visit-col">
            <Notice>{error.message}</Notice>
            <div className="visit-row">
              <Button className="button-subtle" onClick={reload}>
                Try again
              </Button>
            </div>
          </div>
        </Card>
      ) : loading && !data ? (
        <Card>
          <Notice>Loading your visit...</Notice>
        </Card>
      ) : (
        <div className="visit-stack">
          {selectedVisit ? (
            <div className="visit-tabs" role="tablist" aria-label="Visit steps">
              <button
                type="button"
                role="tab"
                className="visit-tab"
                aria-selected={stage === "prepare"}
                disabled={
                  audioState.status === "recording" ||
                  audioState.status === "paused" ||
                  audioState.status === "starting" ||
                  endingVisit
                }
                onClick={() => setStage("prepare")}
              >
                1. Prepare
              </button>
              {selectedVisit.status !== "completed" ? (
                <button
                  type="button"
                  role="tab"
                  className="visit-tab"
                  aria-selected={stage === "live" || stage === "consent"}
                  onClick={() => setStage("live")}
                >
                  2. Record visit
                </button>
              ) : (
                <span className="visit-tab visit-tab-done" aria-hidden="true">
                  2. Recorded
                </span>
              )}
              {selectedVisit.status === "completed" || displayedOutcome ? (
                <button
                  type="button"
                  role="tab"
                  className="visit-tab"
                  aria-selected={stage === "catch"}
                  onClick={() => setStage("catch")}
                >
                  3. Before you leave
                </button>
              ) : null}
            </div>
          ) : null}

          {stage === "prepare" ? (
            <PreparePanel
              store={store}
              api={api}
              language={language}
              captureDeps={captureDeps}
              visits={data?.visits ?? []}
              selectedVisit={selectedVisit}
              briefItems={brief?.items ?? []}
              loadingBrief={loadingBrief}
              briefError={briefError}
              briefNotice={briefNotice}
              onSelectVisit={handleSelectVisit}
              onCreateVisit={handleCreateVisit}
              onGenerateBrief={(isRefresh) =>
                selectedVisit
                  ? generateBriefForVisit(
                      selectedVisit,
                      brief,
                      data?.questions ?? [],
                      isRefresh,
                    )
                  : Promise.resolve()
              }
              onEditItem={handleEditBriefItem}
              onRemoveItem={handleRemoveBriefItem}
              onAddItem={handleAddBriefItem}
              onContinueToRecord={() => setStage("live")}
            />
          ) : null}

          {(stage === "live" || stage === "consent") && selectedVisit ? (
            <LiveVisitPanel
              visitTitle={selectedVisit.title}
              audioState={audioState}
              briefItems={brief?.items ?? []}
              mentionedItems={brief?.mentionedItems ?? []}
              consentChecked={consentChecked}
              consentAt={sessionConsent.at}
              clashCheckEnabled={clashCheckEnabled}
              checklistError={checklistError}
              endingVisit={endingVisit}
              processingStepText={processingStepText}
              earlyClashes={earlyClashes}
              hasRecoverableAudio={
                audioState.hasRecordedAudio &&
                audioState.status === "ready" &&
                selectedVisit.status !== "completed"
              }
              onConsentChange={(c) => void handleConsentChange(c)}
              onClashCheckChange={(c) => void handleClashCheckChange(c)}
              onStartRecording={() => void handleStartRecording()}
              onPauseRecording={() => void controller.pause()}
              onResumeRecording={() => void controller.resume()}
              onRetryLiveChunks={() => void controller.retryFailedLiveChunks()}
              onEndVisit={() => void finishAndSaveVisit(selectedVisit)}
              onBackToPrepare={() => setStage("prepare")}
              onDiscardRecovered={() => void controller.cancel()}
              crisisDetected={showLiveCrisis}
            />
          ) : null}

          {stage === "catch" && displayedOutcome ? (
            <VisitOutcomeSection
              outcome={displayedOutcome}
              language={language}
              canRetryMissingParts={canRetryMissingParts}
              retryingMissingParts={retryingMissingParts}
              retryProgressText={retryingMissingParts ? (processingStepText ?? "Retrying missing parts...") : null}
              reportProgressText={retryingReport ? (processingStepText ?? "Retrying report...") : null}
              onRetryMissingParts={() => void handleRetryMissingParts()}
              onRetryReport={() => void handleRetryReport()}
              retryingReport={retryingReport}
              onConfirmAfter={handleConfirmAfter}
              activeMedicines={data?.activeMedicines ?? displayedOutcome.activeMedicines}
              researchMode={research.enabled}
              onResearchMode={(enabled) => void research.change(enabled)}
              pendingClaim={pendingClaim}
              researchError={researchError}
              onResearch={handleResearch}
            />
          ) : null}

          {data && stage !== "catch" ? (
            <ResearchModeSwitch enabled={research.enabled} onChange={(enabled) => void research.change(enabled)} />
          ) : null}
        </div>
      )}
    </Screen>
  );
}
