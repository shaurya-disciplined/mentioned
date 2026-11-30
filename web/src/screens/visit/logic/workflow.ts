import { TRANSCRIPT_MAX_CHARS, type ApiError } from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import {
  createMedicineRecord,
  createStoreId,
  truncateSafe,
  type BriefItem,
  type CatchReportRecord,
  type HealthStore,
  type Language,
  type MedicineRecord,
  type UserSettings,
  type VisitAfterData,
  type VisitBriefRecord,
  type VisitCatchData,
  type VisitRecord,
} from "@mentioned/core/store";
import type { ApiClient } from "../../../api/client";
import type { FullPassResult, LiveChunkEntry } from "../../../audio";
import { localDateYmd } from "./after";
import {
  createBriefCandidateIds,
  includeOpenQuestionsInBrief,
  sanitizeBriefItemsForWire,
} from "./brief";
import { runVisitClashCheck } from "./clash";
import { reconcileCatchReport } from "./catch";
import {
  buildFullPassTranscript,
  enforceTranscriptBounds,
  toStoredUncertainRanges,
  transcriptFromStoredVisit,
} from "./transcript";
import type {
  CompleteVisitOutcome,
  VisitClashSummary,
  VisitProcessingStep,
} from "./types";

/**
 * Tracks monotonically increasing request IDs so slow/stale replies
 * never overwrite state from a newer request or navigation.
 */
export class LatestRequestGuard {
  private seq = 0;

  next(): number {
    this.seq += 1;
    return this.seq;
  }

  isLatest(token: number): boolean {
    return token === this.seq;
  }

  invalidate(): void {
    this.seq += 1;
  }
}

/**
 * Prevents duplicate concurrent execution of actions like "End visit" or "Save".
 */
export class SingleFlightLock {
  private activePromise: Promise<unknown> | null = null;

  isRunning(): boolean {
    return this.activePromise !== null;
  }

  async run<T>(fn: () => Promise<T>): Promise<T | null> {
    if (this.activePromise) {
      return null;
    }
    const promise = fn();
    this.activePromise = promise;
    try {
      return await promise;
    } finally {
      if (this.activePromise === promise) {
        this.activePromise = null;
      }
    }
  }
}

/**
 * Shared End-Visit + Catch completion flow used identically by BOTH
 * live visit ending and uploaded recording completion.
 *
 * Guarantees:
 * 1. Saves `VisitRecord` (transcript with speakers, consent, recordingId) BEFORE calling Catch/After AI.
 * 2. Runs `core/meds` clashes on current user medicines + transcript/heard medicines.
 * 3. Runs `visitCatch` and `visitAfter` and `safetyScreen` without failing the save if AI is down.
 * 4. Persists at most one `CatchReportRecord` per visit (updating existing if retried).
 */
export async function completeVisitAndGenerateCatch(input: {
  store: HealthStore;
  api: ApiClient;
  visit: VisitRecord;
  brief: VisitBriefRecord | null;
  settings: UserSettings;
  language: Language;
  fullPassResult: FullPassResult | null;
  liveChunks: readonly LiveChunkEntry[];
  hasRecordedAudio: boolean;
  recordingId?: string | null;
  now?: string;
  /** Keep the saved transcript and its uncertain parts. Used when retrying the report after reload. */
  reuseStoredTranscript?: boolean;
  /** Defaults to the client keyword check. Tests can pass a stand-in. */
  keywordCheck?: (text: string) => boolean;
  onStep?: (step: VisitProcessingStep) => void;
  onLocalClashes?: (summary: VisitClashSummary) => void;
}): Promise<CompleteVisitOutcome> {
  const now = input.now ?? new Date().toISOString();
  const keywordCheck = input.keywordCheck ?? crisisKeywords;
  const mergedTranscript = input.reuseStoredTranscript
    ? transcriptFromStoredVisit(input.visit)
    : buildFullPassTranscript({
        fullPassResult: input.fullPassResult,
        liveChunks: input.liveChunks,
        hasRecordedAudio: input.hasRecordedAudio,
      });

  const boundedSegments = enforceTranscriptBounds(mergedTranscript.segments);
  const plainText = mergedTranscript.plainText;
  const safeSafetyText = truncateSafe(
    plainText.replaceAll("\u0000", "").trim(),
    TRANSCRIPT_MAX_CHARS,
  );
  let crisisDetected =
    input.visit.crisisDetected === true ||
    (plainText.length > 0 && keywordCheck(plainText));

  // 1. Save completed VisitRecord BEFORE asking for Catch / After AI reports.
  input.onStep?.("saving");
  let savedVisit: VisitRecord = {
    ...input.visit,
    status: "completed",
    transcriptSegments: boundedSegments,
    uncertainRanges: toStoredUncertainRanges(mergedTranscript.uncertainRanges),
    hasUntranscribedParts: mergedTranscript.hasUntranscribedAudio,
    crisisDetected,
    ...(input.recordingId ? { audioId: input.recordingId } : {}),
    updatedAt: now,
  };
  await input.store.putVisit(savedVisit);

  // 2. Load body-scoped history (excluding the current visit or any later visits) + active medicines + existing catch report + open questions
  const [history, activeMedicines, existingCatchReports, visitQuestions] = await Promise.all([
    input.store.getHistoryDigest("body", {
      excludeVisitId: savedVisit.id,
      beforeVisitAt: savedVisit.at,
    }),
    input.store.listMedicines({ activeOnly: true }),
    input.store.listCatchReports(savedVisit.id),
    input.store.listVisitQuestions(savedVisit.id),
  ]);

  let afterData: VisitAfterData | null = savedVisit.afterExtracted ?? null;
  let afterError: ApiError | null = null;

  // 3. Deterministic local core/meds clash check right away so clashes are known early
  input.onStep?.("checking_medicines");
  const preliminaryClashSummary = runVisitClashCheck({
    visit: savedVisit,
    settings: input.settings,
    activeMedicines,
    transcriptSegments: boundedSegments,
    heardPrescriptions: afterData?.heardPrescriptions,
  });
  input.onLocalClashes?.(preliminaryClashSummary);

  // The after-visit and safety calls need only the transcript, so they start now, alongside the brief.
  const needsAfter = boundedSegments.length > 0 && safeSafetyText.length > 0;
  let afterSettled = !needsAfter;
  const afterCalls = needsAfter
    ? Promise.all([
        input.api.visitAfter({ language: input.language, transcript: { segments: boundedSegments } }),
        input.api.safetyScreen({ text: safeSafetyText }),
      ])
    : null;
  // Both outcomes are read again at step 5; this only notes that they have arrived.
  const noteSettled = () => {
    afterSettled = true;
  };
  void afterCalls?.then(noteSettled, noteSettled);

  // 4. If the visit has no brief yet and there is speech + Body history/open questions, prepare & save one before Catch
  let effectiveBrief: VisitBriefRecord | null = input.brief;
  let briefPrepareError: ApiError | undefined;
  if (boundedSegments.length > 0 && (!effectiveBrief || effectiveBrief.items.length === 0)) {
    const openQuestions = visitQuestions.filter((q) => q.status !== "answered");
    const hasHistoryToPrepare =
      history.entries.length > 0 ||
      history.medicines.length > 0 ||
      history.allergies.length > 0 ||
      history.pastVisits.length > 0 ||
      openQuestions.length > 0;

    if (hasHistoryToPrepare) {
      input.onStep?.("preparing_brief");
      const prepRes = await input.api.visitPrepare({
        language: input.language,
        history,
        itemIds: createBriefCandidateIds(20),
      });
      if (prepRes.ok) {
        const nextItems = includeOpenQuestionsInBrief(prepRes.data.items, openQuestions);
        if (nextItems.length > 0) {
          const briefNow = new Date().toISOString();
          const builtBrief: VisitBriefRecord = {
            id: effectiveBrief?.id ?? createStoreId("brf"),
            visitId: savedVisit.id,
            at: briefNow,
            language: input.language,
            items: nextItems,
            mentionedItems: effectiveBrief?.mentionedItems ?? [],
            createdAt: effectiveBrief?.createdAt ?? briefNow,
            updatedAt: briefNow,
          };
          await input.store.putVisitBrief(builtBrief);
          effectiveBrief = builtBrief;
        }
      } else {
        briefPrepareError = prepRes.error;
      }
    }
  }

  // 5. Start Catch with the clashes known so far, unless the after-visit answer is already here to add to them.
  const briefForWire: BriefItem[] = sanitizeBriefItemsForWire(effectiveBrief?.items ?? []);
  const askCatch = (clashes: VisitClashSummary["wireClashes"]) =>
    input.api.visitCatch({
      language: input.language,
      brief: briefForWire,
      transcript: { segments: boundedSegments },
      history,
      clashes,
    });
  const earlyCatch = afterCalls && !afterSettled ? askCatch(preliminaryClashSummary.wireClashes) : null;
  earlyCatch?.catch(() => undefined);

  // Read the visitAfter + safetyScreen answers.
  // The keyword check above already ran. A failed safety call must not clear it.
  input.onStep?.("writing_report");
  if (afterCalls) {
    const [afterRes, safetyRes] = await afterCalls;

    if (afterRes.ok) {
      afterData = afterRes.data;
      savedVisit = {
        ...savedVisit,
        afterExtracted: afterData,
        updatedAt: new Date().toISOString(),
      };
      await input.store.putVisit(savedVisit);
    } else {
      afterError = afterRes.error;
    }

    if (safetyRes.ok && safetyRes.data.crisis) {
      crisisDetected = true;
    }
    if (crisisDetected && savedVisit.crisisDetected !== true) {
      savedVisit = {
        ...savedVisit,
        crisisDetected: true,
        updatedAt: new Date().toISOString(),
      };
      await input.store.putVisit(savedVisit);
    }
  }

  // 6. Re-run deterministic core/meds clash check if visitAfter added heard prescriptions
  const clashSummary =
    afterData && afterData.heardPrescriptions.length > 0
      ? runVisitClashCheck({
          visit: savedVisit,
          settings: input.settings,
          activeMedicines,
          transcriptSegments: boundedSegments,
          heardPrescriptions: afterData.heardPrescriptions,
        })
      : preliminaryClashSummary;

  // 7. Call visitCatch only when we have transcript text (never send empty transcript to fabricate gaps).
  // The early answer stands only if the after-visit answer left the clash list exactly as it was.
  let aiCatch: VisitCatchData | null = null;
  let catchError: ApiError | undefined;

  if (boundedSegments.length > 0) {
    const clashesUnchanged =
      JSON.stringify(clashSummary.wireClashes) === JSON.stringify(preliminaryClashSummary.wireClashes);
    const catchRes = await (earlyCatch && clashesUnchanged ? earlyCatch : askCatch(clashSummary.wireClashes));
    if (catchRes.ok) {
      aiCatch = catchRes.data;
    } else {
      catchError = catchRes.error;
    }
  }

  let savedCatchReport: CatchReportRecord | null = existingCatchReports[0] ?? null;
  if (aiCatch) {
    const reportRecord: CatchReportRecord = {
      id: existingCatchReports[0]?.id ?? createStoreId("cat"),
      visitId: savedVisit.id,
      ...(effectiveBrief?.id ? { briefId: effectiveBrief.id } : {}),
      at: now,
      language: input.language,
      report: aiCatch,
      clashesChecked: clashSummary.wireClashes,
      createdAt: existingCatchReports[0]?.createdAt ?? now,
      updatedAt: now,
    };
    await input.store.putCatchReport(reportRecord);
    savedCatchReport = reportRecord;
  }

  const reconciled = reconcileCatchReport({
    brief: effectiveBrief,
    history,
    transcriptSegments: boundedSegments,
    clashSummary,
    aiCatch,
    aiError: catchError,
    briefPrepareError,
    hasUntranscribedParts: mergedTranscript.hasUntranscribedAudio,
    crisisDetected,
  });

  return {
    visit: savedVisit,
    brief: effectiveBrief,
    activeMedicines,
    mergedTranscript,
    clashSummary,
    catchReport: savedCatchReport,
    reconciled,
    afterData,
    afterError,
    ...(briefPrepareError ? { briefPrepareError } : {}),
    crisisDetected,
  };
}

/**
 * Rebuilds Catch view state when reopening a completed visit (without calling AI again
 * if a saved CatchReportRecord already exists).
 */
export async function loadSavedVisitOutcome(input: {
  store: HealthStore;
  visit: VisitRecord;
  brief: VisitBriefRecord | null;
  settings: UserSettings;
  catchReport: CatchReportRecord | null;
}): Promise<Omit<CompleteVisitOutcome, "afterError">> {
  const [history, activeMedicines] = await Promise.all([
    input.store.getHistoryDigest("body", {
      excludeVisitId: input.visit.id,
      beforeVisitAt: input.visit.at,
    }),
    input.store.listMedicines({ activeOnly: true }),
  ]);

  const mergedTranscript = transcriptFromStoredVisit(input.visit);
  const crisisDetected =
    input.visit.crisisDetected === true ||
    (mergedTranscript.plainText.length > 0 && crisisKeywords(mergedTranscript.plainText));

  const clashSummary = runVisitClashCheck({
    visit: input.visit,
    settings: input.settings,
    activeMedicines,
    transcriptSegments: mergedTranscript.segments,
    heardPrescriptions: input.visit.afterExtracted?.heardPrescriptions,
  });

  const reconciled = reconcileCatchReport({
    brief: input.brief,
    history,
    transcriptSegments: mergedTranscript.segments,
    clashSummary,
    aiCatch: input.catchReport?.report ?? null,
    hasUntranscribedParts: mergedTranscript.hasUntranscribedAudio,
    crisisDetected,
  });

  return {
    visit: input.visit,
    brief: input.brief,
    activeMedicines,
    mergedTranscript,
    clashSummary,
    catchReport: input.catchReport,
    reconciled,
    afterData: input.visit.afterExtracted ?? null,
    crisisDetected,
  };
}

export function buildMedicineRecordsFromHeard(
  heard: VisitAfterData["heardPrescriptions"],
  visitId: string,
  now = new Date().toISOString(),
): MedicineRecord[] {
  return heard.map((rx) =>
    createMedicineRecord({
      id: createStoreId("med"),
      phraseAsSaid: rx.name,
      doseAsSaid: rx.doseAsSaid,
      timingAsSaid: rx.timingAsSaid,
      startedAt: localDateYmd(now),
      origin: "visit",
      visitId,
      now,
    }),
  );
}

export function describeVisitProcessingStep(input: {
  fullPassStatus: "idle" | "encoding" | "transcribing" | "done" | "partial" | "failed";
  fullPassProgress: { completed: number; total: number };
  workflowStep: VisitProcessingStep | null;
}): string {
  if (input.workflowStep === "saving") return "Saving visit transcript...";
  if (input.workflowStep === "checking_medicines") return "Checking medicines for clashes...";
  if (input.workflowStep === "preparing_brief") return "Preparing visit brief from history...";
  if (input.workflowStep === "writing_report") return "Writing your Before you leave report...";
  if (input.fullPassStatus === "encoding") return "Preparing audio for full transcription...";
  if (input.fullPassStatus === "transcribing") {
    const { completed, total } = input.fullPassProgress;
    return total > 0
      ? `Transcribing audio (${completed} of ${total} parts)...`
      : "Transcribing audio...";
  }
  return "Saving and checking visit...";
}
