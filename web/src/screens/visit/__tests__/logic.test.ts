import {
  apiError,
  clashListSchema,
  parseTaskRequest,
} from "@mentioned/core/contract";
import {
  findMentions,
  type ClashRecord,
  type NotCoveredPair,
} from "@mentioned/core/meds";
import {
  createMemoryStore,
  createMedicineRecord,
  type BriefItem,
  type HistoryDigest,
  type UserSettings,
  type VisitBriefRecord,
  type VisitQuestionRecord,
  type VisitRecord,
} from "@mentioned/core/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient, type ApiClient, type FetchLike } from "../../../api/client";
import { assembleFullTranscript, type FullPassResult, type LiveChunkEntry } from "../../../audio";
import {
  appendBriefItem,
  buildChecklistTranscript,
  ChecklistScheduler,
  classifyHeardPrescriptions,
  classifyMedicineMention,
  completeVisitAndGenerateCatch,
  confirmAfterVisit,
  confirmedMedicineByHeardRow,
  researchClaim,
  createUserBriefItem,
  describeUncheckedPair,
  groupReconciledClashes,
  editBriefItem,
  getUnmentionedBriefItems,
  LatestRequestGuard,
  LiveSafetyMonitor,
  loadSavedVisitOutcome,
  localDateYmd,
  buildFullPassTranscript,
  mergeBriefOnRefresh,
  mergeMentionedItems,
  reconcileCatchReport,
  runVisitClashCheck,
  saveHeardPrescriptionsToStore,
  SingleFlightLock,
} from "../logic";

const NOW = "2026-11-29T12:00:00.000Z";

function makeSettings(overrides: Partial<UserSettings> = {}): UserSettings {
  return {
    language: "hinglish",
    clashCheckEnabled: true,
    researchModeEnabled: false,
    voiceEnabled: false,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("brief logic", () => {
  it("preserves user-added items, user-edited AI items, and open questions across refresh", () => {
    const ai1: BriefItem = { id: "bi-ai-1", kind: "since_last_visit", text: "TSH 4.8" };
    const ai2: BriefItem = { id: "bi-ai-2", kind: "say_first", text: "Morning chakkar" };
    const edited = editBriefItem([ai1, ai2], "bi-ai-2", "Morning chakkar twice this week");
    const { items: withUser } = appendBriefItem(edited, "question", "Ask about Vitamin D dose?");

    const openQ: VisitQuestionRecord = {
      id: "vq-open-1",
      visitId: "vis-1",
      at: NOW,
      text: "Can I stop Combiflam?",
      status: "open",
      source: "user",
      createdAt: NOW,
      updatedAt: NOW,
    };

    const freshAi: BriefItem[] = [
      { id: "bi-ai-new-1", kind: "since_last_visit", text: "TSH 4.8 and LDL 118" },
      { id: "bi-ai-new-2", kind: "current_medicine", text: "Telma 40 and Thyronorm 50mcg" },
    ];

    const merged = mergeBriefOnRefresh({
      existingItems: withUser,
      freshAiItems: freshAi,
      openQuestions: [openQ],
    });

    const texts = merged.map((m) => m.text);
    expect(texts).toContain("Morning chakkar twice this week");
    expect(texts).toContain("Ask about Vitamin D dose?");
    expect(texts).toContain("Can I stop Combiflam?");
    expect(texts).toContain("TSH 4.8 and LDL 118");
    expect(texts).toContain("Telma 40 and Thyronorm 50mcg");
    expect(texts).not.toContain("TSH 4.8");
  });
});

describe("checklist logic", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("enforces tick monotonicity so ticked items never un-tick", () => {
    const allowed = new Set(["bi-1", "bi-2", "bi-3"]);
    const first = mergeMentionedItems([], [{ id: "bi-1", quote: "finger tingling" }], allowed);
    expect(first).toEqual([{ id: "bi-1", quote: "finger tingling" }]);

    // Subsequent server response omits bi-1 and returns bi-2 plus an unknown id
    const second = mergeMentionedItems(
      first,
      [
        { id: "bi-2", quote: "TSH 4.8" },
        { id: "bi-unknown", quote: "ignored" },
      ],
      allowed,
    );
    expect(second).toEqual([
      { id: "bi-1", quote: "finger tingling" },
      { id: "bi-2", quote: "TSH 4.8" },
    ]);
  });

  it("returns unmentioned items immediately for Pause check ordered by priority", () => {
    const items: BriefItem[] = [
      { id: "b-med", kind: "current_medicine", text: "Telma 40" },
      { id: "b-q", kind: "question", text: "Ask about TSH?" },
      { id: "b-say", kind: "say_first", text: "Morning chakkar" },
      { id: "b-since", kind: "since_last_visit", text: "Blood report" },
    ];
    const unmentioned = getUnmentionedBriefItems(items, [{ id: "b-since", quote: "blood report" }]);
    expect(unmentioned.map((i) => i.id)).toEqual(["b-say", "b-med", "b-q"]);
    // Verify exact priority order: say_first -> current_medicine -> question (with since_last_visit already ticked)
    expect(unmentioned.map((i) => i.kind)).toEqual(["say_first", "current_medicine", "question"]);
  });

  it("throttles checklist calls, never overlaps, and always sends the latest transcript", async () => {
    vi.useFakeTimers();
    let nowMs = 10_000;
    const sentTranscripts: string[] = [];
    let resolveInFlight: ((value: { ok: true; data: { mentioned: { id: string; quote: string }[] } }) => void) | null =
      null;

    const scheduler = new ChecklistScheduler({
      throttleMs: 5_000,
      now: () => nowMs,
      callChecklist: async (req) => {
        sentTranscripts.push(req.transcript.segments.map((s) => s.text).join(" "));
        return new Promise((resolve) => {
          resolveInFlight = resolve;
        });
      },
      onMentioned: () => undefined,
    });

    const items: BriefItem[] = [{ id: "bi-1", kind: "say_first", text: "chakkar" }];
    const chunks1: LiveChunkEntry[] = [
      { index: 0, startMs: 0, endMs: 4000, status: "done", text: "First chunk", attempts: 1 },
    ];
    scheduler.update({
      language: "en",
      items,
      mentioned: [],
      transcript: buildChecklistTranscript(chunks1),
    });
    expect(sentTranscripts).toEqual(["First chunk"]);

    // While first call is still in flight, two newer chunks arrive -> must NOT overlap
    const chunks2: LiveChunkEntry[] = [
      ...chunks1,
      { index: 1, startMs: 4000, endMs: 8000, status: "done", text: "Second chunk", attempts: 1 },
    ];
    const chunks3: LiveChunkEntry[] = [
      ...chunks2,
      { index: 2, startMs: 8000, endMs: 12000, status: "done", text: "Third chunk", attempts: 1 },
    ];
    scheduler.update({
      language: "en",
      items,
      mentioned: [],
      transcript: buildChecklistTranscript(chunks2),
    });
    scheduler.update({
      language: "en",
      items,
      mentioned: [],
      transcript: buildChecklistTranscript(chunks3),
    });
    expect(sentTranscripts).toHaveLength(1);

    // Finish first call before throttle window expires
    nowMs = 11_000;
    resolveInFlight!({ ok: true, data: { mentioned: [] } });
    await Promise.resolve();
    await Promise.resolve();

    // Still throttled until 5000ms after first call started (15_000ms)
    expect(sentTranscripts).toHaveLength(1);
    nowMs = 15_000;
    await vi.advanceTimersByTimeAsync(4_000);

    // Next call must have skipped "Second chunk" and sent the latest ("Third chunk")
    expect(sentTranscripts).toEqual(["First chunk", "First chunk Second chunk Third chunk"]);
    resolveInFlight!({ ok: true, data: { mentioned: [{ id: "bi-1", quote: "Third chunk" }] } });
    await Promise.resolve();
    scheduler.dispose();
  });
});

describe("transcript full-pass only", () => {
  it("never merges live-chunk text into saved transcript when full-pass segments fail and marks untranscribed ranges", () => {
    const fullPassResult: FullPassResult = {
      recordingId: "aud-1",
      transcript: {
        segments: [{ speaker: "doctor", text: "BP is 138/88 today.", startMs: 0, endMs: 5000 }],
      },
      segments: [{ speaker: "doctor", text: "BP is 138/88 today.", startMs: 0, endMs: 5000 }],
      missingParts: [
        { segmentIndex: 1, startMs: 5000, endMs: 12000, error: apiError("ai_busy") },
        { segmentIndex: 2, startMs: 12000, endMs: 18000, error: apiError("ai_busy") },
      ],
      partial: true,
      durationMs: 18_000,
    };

    const liveChunks: LiveChunkEntry[] = [
      { index: 0, startMs: 0, endMs: 5000, status: "done", text: "BP 138 by 88", attempts: 1 },
      { index: 1, startMs: 5000, endMs: 11500, status: "done", text: "I took Combiflam at night", attempts: 1 },
      { index: 2, startMs: 12000, endMs: 18000, status: "failed", text: "", attempts: 2, error: apiError("ai_busy") },
    ];

    const merged = buildFullPassTranscript({
      fullPassResult,
      liveChunks,
      hasRecordedAudio: true,
    });

    expect(merged.segments).toHaveLength(1);
    expect(merged.segments[0]?.speaker).toBe("doctor");
    expect(merged.plainText).not.toContain("Combiflam");
    expect(merged.hasUntranscribedAudio).toBe(true);
    expect(merged.uncertainRanges).toHaveLength(2);
    expect(merged.uncertainRanges[0]?.emptyFullPass).toBeUndefined();
    expect(merged.uncertainRanges[1]?.emptyFullPass).toBeUndefined();
  });
});

describe("clash wiring & catch no-false-claims", () => {
  it("builds contract-valid WireClash[] for user + visit meds and detects duplicates", () => {
    const userMeds = [
      createMedicineRecord({ id: "m1", phraseAsSaid: "Telma 40", origin: "user", now: NOW }),
      createMedicineRecord({ id: "m2", phraseAsSaid: "Combiflam", origin: "user", now: NOW }),
    ];

    const summary = runVisitClashCheck({
      visit: { clashCheckOverride: undefined },
      settings: makeSettings({ clashCheckEnabled: true }),
      activeMedicines: userMeds,
      transcriptSegments: [
        { speaker: "doctor", text: "Take Dolo 650 if fever comes back." },
      ],
    });

    expect(summary.enabled).toBe(true);
    expect(clashListSchema.safeParse(summary.wireClashes).success).toBe(true);
    expect(summary.clashByWireId.size).toBeGreaterThanOrEqual(1);
    const firstClash = Array.from(summary.clashByWireId.values())[0]!;
    expect(firstClash.source).toContain("DDInter");
    // Combiflam (Ibuprofen + Paracetamol) + Dolo 650 (Paracetamol) => Paracetamol duplicate
    expect(summary.duplicateIngredients.some((d) => d.genericName.toLowerCase().includes("paracetamol"))).toBe(true);
  });

  it("respects per-visit clashCheckOverride=false", () => {
    const summary = runVisitClashCheck({
      visit: { clashCheckOverride: false },
      settings: makeSettings({ clashCheckEnabled: true }),
      activeMedicines: [
        createMedicineRecord({ id: "m1", phraseAsSaid: "Telma 40", origin: "user", now: NOW }),
        createMedicineRecord({ id: "m2", phraseAsSaid: "Combiflam", origin: "user", now: NOW }),
      ],
      transcriptSegments: [],
    });
    expect(summary.enabled).toBe(false);
    expect(summary.wireClashes).toEqual([]);
  });

  it("never claims a medicine was never mentioned when local findMentions sees an ambiguous family mention", () => {
    const history: HistoryDigest = {
      entries: [],
      medicines: [
        { id: "med-telma", name: "Telma 40" },
        { id: "med-thyro", name: "Thyronorm 50mcg" },
      ],
      allergies: [],
      pastVisits: [],
      checkIns: [],
    };
    const brief: VisitBriefRecord = {
      id: "brf-1",
      visitId: "vis-1",
      at: NOW,
      language: "en",
      items: [
        { id: "bi-1", kind: "current_medicine", text: "Telma 40" },
        { id: "bi-2", kind: "say_first", text: "Morning dizziness" },
      ],
      mentionedItems: [],
      createdAt: NOW,
      updatedAt: NOW,
    };

    // Transcript uses bare ambiguous family "Telma" (without "40")
    const segments = [{ speaker: "patient" as const, text: "I take Telma every morning." }];
    const clashSummary = runVisitClashCheck({
      settings: makeSettings(),
      activeMedicines: [
        createMedicineRecord({ id: "med-telma", phraseAsSaid: "Telma 40", now: NOW }),
        createMedicineRecord({ id: "med-thyro", phraseAsSaid: "Thyronorm 50mcg", now: NOW }),
      ],
      transcriptSegments: segments,
    });

    const reconciled = reconcileCatchReport({
      brief,
      history,
      transcriptSegments: segments,
      clashSummary,
      aiCatch: {
        neverMentioned: [
          { id: "bi-1" },
          { id: "bi-2" },
        ],
        medicinesNeverMentioned: [{ id: "med-telma" }, { id: "med-thyro" }],
        clashes: [],
        questionsUnasked: [],
        betterAnswers: [],
      },
      hasUntranscribedParts: false,
      crisisDetected: false,
    });

    // "Telma" is Telma 40's own family, so it counts as mentioned, not as never mentioned.
    expect(reconciled.medicinesNeverMentioned.map((m) => m.id)).toEqual(["med-thyro"]);
    expect(reconciled.possiblyMentionedMedicines).toEqual([]);
    // bi-1 ("Telma 40") is guarded by local mention finder; bi-2 remains unmentioned
    expect(reconciled.neverMentioned.map((i) => i.id)).toEqual(["bi-2"]);
  });

  it("moves unticked items and medicines to unknown when part of recording was not transcribed", () => {
    const history: HistoryDigest = {
      entries: [],
      medicines: [{ id: "med-thyro", name: "Thyronorm 50mcg" }],
      allergies: [],
      pastVisits: [],
      checkIns: [],
    };
    const brief: VisitBriefRecord = {
      id: "brf-1",
      visitId: "vis-1",
      at: NOW,
      language: "en",
      items: [{ id: "bi-q", kind: "question", text: "Change dose?" }],
      mentionedItems: [],
      createdAt: NOW,
      updatedAt: NOW,
    };

    const reconciled = reconcileCatchReport({
      brief,
      history,
      transcriptSegments: [],
      clashSummary: runVisitClashCheck({
        settings: makeSettings(),
        activeMedicines: [],
        transcriptSegments: [],
      }),
      aiCatch: null,
      aiError: apiError("ai_busy"),
      hasUntranscribedParts: true,
      crisisDetected: false,
    });

    expect(reconciled.neverMentioned).toEqual([]);
    expect(reconciled.questionsUnasked).toEqual([]);
    expect(reconciled.medicinesNeverMentioned).toEqual([]);
    expect(reconciled.unknownItems.map((i) => i.id)).toEqual(["bi-q"]);
    expect(reconciled.unknownMedicines.map((m) => m.id)).toEqual(["med-thyro"]);
    expect(reconciled.aiFailed).toBe(true);
  });
});

describe("workflow, stale replies, and double-click locks", () => {
  it("guards against stale async replies and duplicate concurrent runs", async () => {
    const guard = new LatestRequestGuard();
    const first = guard.next();
    const second = guard.next();
    expect(guard.isLatest(first)).toBe(false);
    expect(guard.isLatest(second)).toBe(true);

    const lock = new SingleFlightLock();
    let resolveFirst: ((val: string) => void) | null = null;
    const p1 = lock.run(() => new Promise<string>((r) => { resolveFirst = r; }));
    const p2 = lock.run(async () => "second");
    expect(await p2).toBeNull();
    resolveFirst!("first");
    expect(await p1).toBe("first");
  });

  it("saves VisitRecord before Catch/After AI calls, survives AI failure, and updates CatchReport without duplicating on retry", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });

    const visits = await store.listVisits({ status: "planned" });
    const upcoming = visits[0]!;
    const briefs = await store.listVisitBriefs(upcoming.id);
    const brief = briefs[0]!;
    const settings = await store.getSettings();

    let callOrder: string[] = [];
    let failCatch = true;

    const fakeFetch: FetchLike = async (url) => {
      if (url === "/api/visit/after") {
        callOrder.push("visitAfter");
        const saved = await store.getVisit(upcoming.id);
        // Visit must ALREADY be saved as completed before AI calls!
        expect(saved?.status).toBe("completed");
        return new Response(
          JSON.stringify({
            heardPrescriptions: [],
            heardInstructions: [{ text: "Check BP weekly", quote: "BP check weekly" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "/api/safety/screen") {
        return new Response(JSON.stringify({ crisis: false }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "/api/visit/catch") {
        callOrder.push("visitCatch");
        const parsed = parseTaskRequest("visitCatch", {});
        expect(parsed.ok).toBe(false);
        if (failCatch) {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "AI is busy. Try again in a moment." } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            neverMentioned: [],
            medicinesNeverMentioned: [],
            clashes: [],
            questionsUnasked: [],
            betterAnswers: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected URL ${url}`);
    };

    const api: ApiClient = createApiClient({ fetch: fakeFetch });
    const fullPassResult: FullPassResult = {
      recordingId: "aud-vis-1",
      transcript: {
        segments: [
          { speaker: "doctor", text: "BP check weekly.", startMs: 0, endMs: 3000 },
        ],
      },
      segments: [{ speaker: "doctor", text: "BP check weekly.", startMs: 0, endMs: 3000 }],
      missingParts: [],
      partial: false,
      durationMs: 3000,
    };

    // Run 1: visitCatch fails -> Visit is still saved, local clash (Telma 40 + Combiflam) still shown!
    const outcome1 = await completeVisitAndGenerateCatch({
      store,
      api,
      visit: { ...upcoming, consentGiven: true, consentAt: NOW },
      brief,
      settings,
      language: "hinglish",
      fullPassResult,
      liveChunks: [],
      hasRecordedAudio: true,
      recordingId: "aud-vis-1",
      now: NOW,
    });

    expect(callOrder).toContain("visitAfter");
    expect(callOrder).toContain("visitCatch");
    expect(outcome1.visit.status).toBe("completed");
    expect(outcome1.catchReport).toBeNull();
    expect(outcome1.reconciled.aiFailed).toBe(true);
    expect(outcome1.reconciled.clashes.length).toBeGreaterThanOrEqual(1);

    // Run 2: retry succeeds -> creates 1 CatchReportRecord
    failCatch = false;
    callOrder = [];
    const outcome2 = await completeVisitAndGenerateCatch({
      store,
      api,
      visit: outcome1.visit,
      brief,
      settings,
      language: "hinglish",
      fullPassResult,
      liveChunks: [],
      hasRecordedAudio: true,
      recordingId: "aud-vis-1",
      now: NOW,
    });
    expect(outcome2.catchReport).not.toBeNull();
    expect((await store.listCatchReports(upcoming.id)).length).toBe(1);

    // Run 3: run again -> updates same CatchReportRecord instead of duplicating
    const outcome3 = await completeVisitAndGenerateCatch({
      store,
      api,
      visit: outcome2.visit,
      brief,
      settings,
      language: "hinglish",
      fullPassResult,
      liveChunks: [],
      hasRecordedAudio: true,
      recordingId: "aud-vis-1",
      now: NOW,
    });
    expect(outcome3.catchReport?.id).toBe(outcome2.catchReport?.id);
    expect((await store.listCatchReports(upcoming.id)).length).toBe(1);

    // Also verify createUserBriefItem trims and enforces non-empty
    expect(createUserBriefItem("question", "   ")).toBeNull();
    const visitFromStore: VisitRecord | undefined = await store.getVisit(upcoming.id);
    expect(visitFromStore?.consentGiven).toBe(true);
  });
});

function clashRecord(
  partial: Pick<ClashRecord, "medicineA" | "medicineB" | "genericNameA" | "genericNameB" | "severity">,
): ClashRecord {
  return {
    medicineA: partial.medicineA,
    medicineB: partial.medicineB,
    genericA: partial.genericNameA.toLowerCase(),
    genericB: partial.genericNameB.toLowerCase(),
    genericNameA: partial.genericNameA,
    genericNameB: partial.genericNameB,
    severity: partial.severity,
    status: "clash_found",
    source: "DDInter 2.0",
    sourceUrl: "https://ddinter.scbdd.com/ddinter/interact/example/",
    explanationKey: "interaction",
    explanationParams: {},
    advice: `Ask your doctor about taking ${partial.genericNameA} and ${partial.genericNameB} together.`,
  };
}

describe("X3 review fixes", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps uncertain parts and avoids definite never-mentioned claims after reload, including report retry", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;
    const brief = (await store.listVisitBriefs(upcoming.id))[0]!;
    const settings = await store.getSettings();
    const api = createApiClient({
      fetch: async (url) => {
        if (
          url === "/api/safety/screen" ||
          url === "/api/visit/after" ||
          url === "/api/visit/catch" ||
          url === "/api/visit/prepare"
        ) {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "AI is busy. Try again in a moment." } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected URL ${url}`);
      },
    });

    const fullPassResult: FullPassResult = {
      recordingId: "aud-gap",
      transcript: { segments: [{ speaker: "doctor", text: "BP check weekly.", startMs: 0, endMs: 4000 }] },
      segments: [{ speaker: "doctor", text: "BP check weekly.", startMs: 0, endMs: 4000 }],
      missingParts: [{ segmentIndex: 1, startMs: 4000, endMs: 9000, error: apiError("ai_busy", 3) }],
      partial: true,
      durationMs: 9000,
    };

    const outcome = await completeVisitAndGenerateCatch({
      store,
      api,
      visit: { ...upcoming, consentGiven: true, consentAt: NOW },
      brief,
      settings,
      language: "en",
      fullPassResult,
      liveChunks: [],
      hasRecordedAudio: true,
      recordingId: "aud-gap",
      now: NOW,
      keywordCheck: () => false,
    });

    const stored = await store.getVisit(upcoming.id);
    expect(stored?.hasUntranscribedParts).toBe(true);
    expect(stored?.uncertainRanges).toHaveLength(1);
    expect(stored?.uncertainRanges?.[0]?.reasonCode).toBe("ai_busy");
    expect(stored?.uncertainRanges?.[0]?.retryAfterSeconds).toBe(3);
    expect(stored?.uncertainRanges?.[0]?.usedLiveFallback).toBe(false);
    expect(outcome.reconciled.medicinesNeverMentioned).toEqual([]);
    expect(outcome.reconciled.unknownMedicines.length).toBeGreaterThan(0);

    const reloaded = await loadSavedVisitOutcome({
      store,
      visit: stored!,
      brief,
      settings,
      catchReport: null,
    });
    expect(reloaded.mergedTranscript.hasUntranscribedAudio).toBe(true);
    expect(reloaded.mergedTranscript.uncertainRanges).toHaveLength(1);
    const restoredReason = reloaded.mergedTranscript.uncertainRanges[0]?.reason;
    expect(restoredReason?.code).toBe("ai_busy");
    expect(restoredReason?.code === "ai_busy" ? restoredReason.retryAfterSeconds : undefined).toBe(3);
    expect(reloaded.reconciled.hasUntranscribedParts).toBe(true);
    expect(reloaded.reconciled.medicinesNeverMentioned).toEqual([]);
    expect(reloaded.reconciled.unknownMedicines.map((med) => med.name)).toEqual(
      outcome.reconciled.unknownMedicines.map((med) => med.name),
    );

    const retried = await completeVisitAndGenerateCatch({
      store,
      api,
      visit: stored!,
      brief,
      settings,
      language: "en",
      fullPassResult: null,
      liveChunks: [],
      hasRecordedAudio: true,
      now: NOW,
      reuseStoredTranscript: true,
      keywordCheck: () => false,
    });
    expect(retried.mergedTranscript.hasUntranscribedAudio).toBe(true);
    expect(retried.mergedTranscript.uncertainRanges).toHaveLength(1);
    expect((await store.getVisit(upcoming.id))?.hasUntranscribedParts).toBe(true);
  });

  it("persists a crisis flag when safety fails using real core/safety phrases (English, Hinglish, Devanagari) without injecting keywordCheck, and checks on reopen", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;
    const settings = await store.getSettings();
    const api = createApiClient({
      fetch: async (url) => {
        if (
          url === "/api/safety/screen" ||
          url === "/api/visit/after" ||
          url === "/api/visit/catch" ||
          url === "/api/visit/prepare"
        ) {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "AI is busy. Try again in a moment." } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected URL ${url}`);
      },
    });

    for (const [idx, phrase] of [
      "I want to hurt myself.",
      "mujhe jeena nahi hai",
      "मुझे आत्महत्या का ख्याल आ रहा है",
    ].entries()) {
      const visitId = idx === 0 ? upcoming.id : `vis-crisis-${idx}`;
      const baseVisit: VisitRecord =
        idx === 0
          ? { ...upcoming, consentGiven: true, consentAt: NOW }
          : {
              ...upcoming,
              id: visitId,
              crisisDetected: undefined,
              consentGiven: true,
              consentAt: NOW,
            };

      const fullPassResult: FullPassResult = {
        recordingId: `aud-crisis-${idx}`,
        transcript: {
          segments: [{ speaker: "patient", text: phrase, startMs: 0, endMs: 2000 }],
        },
        segments: [{ speaker: "patient", text: phrase, startMs: 0, endMs: 2000 }],
        missingParts: [],
        emptySpans: [],
        partial: false,
        durationMs: 2000,
      };

      const outcome = await completeVisitAndGenerateCatch({
        store,
        api,
        visit: baseVisit,
        brief: null,
        settings,
        language: "hinglish",
        fullPassResult,
        liveChunks: [],
        hasRecordedAudio: true,
        recordingId: `aud-crisis-${idx}`,
        now: NOW,
      });

      expect(outcome.crisisDetected).toBe(true);
      expect(outcome.reconciled.crisisDetected).toBe(true);
      expect((await store.getVisit(visitId))?.crisisDetected).toBe(true);

      const stored = (await store.getVisit(visitId))!;
      const reloaded = await loadSavedVisitOutcome({
        store,
        visit: stored,
        brief: null,
        settings,
        catchReport: null,
      });
      expect(reloaded.crisisDetected).toBe(true);
      expect(reloaded.reconciled.crisisDetected).toBe(true);

      // Reopen a visit whose saved transcript has a crisis phrase even if crisisDetected was not persisted yet
      const reloadedWithoutFlag = await loadSavedVisitOutcome({
        store,
        visit: { ...stored, crisisDetected: false },
        brief: null,
        settings,
        catchReport: null,
      });
      expect(reloadedWithoutFlag.crisisDetected).toBe(true);
      expect(reloadedWithoutFlag.reconciled.crisisDetected).toBe(true);
    }
  });

  it("treats a shared ingredient as possibly mentioned, and the same product or full set as mentioned", () => {
    const dolo = findMentions("Please take Dolo 650 tonight.");
    const doloMention = dolo.find((mention) => /dolo/i.test(mention.matchedText));
    expect(doloMention).toBeTruthy();
    expect(classifyMedicineMention("Combiflam", doloMention!)).toBe("partial");
    expect(classifyMedicineMention("Dolo 650", doloMention!)).toBe("mentioned");

    const paracetamol = findMentions("The doctor said paracetamol.");
    const paraMention = paracetamol.find((mention) => /paracetamol/i.test(mention.matchedText));
    expect(paraMention).toBeTruthy();
    expect(classifyMedicineMention("Combiflam", paraMention!)).toBe("partial");
    expect(classifyMedicineMention("Dolo 650", paraMention!)).toBe("mentioned");

    const telma = findMentions("I take Telma every morning.");
    const telmaMention = telma.find((mention) => /telma/i.test(mention.matchedText));
    expect(telmaMention?.matchedText).toBe("Telma");
    expect(classifyMedicineMention("Telma 40", telmaMention!)).toBe("mentioned");
    expect(classifyMedicineMention("Thyronorm 50mcg", telmaMention!)).toBe("none");

    const history: HistoryDigest = {
      entries: [],
      medicines: [
        { id: "med-combi", name: "Combiflam" },
        { id: "med-thyro", name: "Thyronorm 50mcg" },
      ],
      allergies: [],
      pastVisits: [],
      checkIns: [],
    };
    const segments = [{ speaker: "doctor" as const, text: "Take Dolo 650 if the fever returns." }];
    const reconciled = reconcileCatchReport({
      brief: null,
      history,
      transcriptSegments: segments,
      clashSummary: runVisitClashCheck({
        settings: makeSettings(),
        activeMedicines: [],
        transcriptSegments: segments,
      }),
      aiCatch: {
        neverMentioned: [],
        medicinesNeverMentioned: [{ id: "med-combi" }, { id: "med-thyro" }],
        clashes: [],
        questionsUnasked: [],
        betterAnswers: [],
      },
      hasUntranscribedParts: false,
      crisisDetected: false,
    });

    expect(reconciled.medicinesNeverMentioned.map((med) => med.id)).toEqual(["med-thyro"]);
    expect(reconciled.possiblyMentionedMedicines).toHaveLength(1);
    expect(reconciled.possiblyMentionedMedicines[0]?.medicineName).toBe("Combiflam");
    expect(reconciled.possiblyMentionedMedicines[0]?.quote.toLowerCase()).toContain("dolo");
  });

  it("shows graded clashes before ungraded ones and describes unchecked pairs in plain words", () => {
    const items = [
      {
        id: "c-major",
        clash: clashRecord({
          medicineA: "Combiflam",
          medicineB: "Warfarin",
          genericNameA: "Ibuprofen",
          genericNameB: "Warfarin",
          severity: "Major",
        }),
      },
      {
        id: "c-moderate",
        clash: clashRecord({
          medicineA: "Warfarin",
          medicineB: "Combiflam",
          genericNameA: "Warfarin",
          genericNameB: "Paracetamol",
          severity: "Moderate",
        }),
      },
      {
        id: "c-unknown",
        clash: clashRecord({
          medicineA: "Dolo 650",
          medicineB: "Telma 40",
          genericNameA: "Paracetamol",
          genericNameB: "Telmisartan",
          severity: "Unknown",
        }),
      },
      {
        id: "c-minor",
        clash: clashRecord({
          medicineA: "Azithral 500",
          medicineB: "Telma 40",
          genericNameA: "Azithromycin",
          genericNameB: "Telmisartan",
          severity: "Minor",
        }),
      },
    ];
    const grouped = groupReconciledClashes(items);
    expect(grouped.gradedClashGroups.map((group) => group.highestSeverity)).toEqual(["Major", "Minor"]);
    expect(grouped.gradedClashGroups[0]?.productA).toBe("Combiflam");
    expect(grouped.gradedClashGroups[0]?.productB).toBe("Warfarin");
    expect(grouped.gradedClashGroups[0]?.items.map((item) => item.id)).toEqual(["c-major", "c-moderate"]);
    expect(grouped.ungradedClashGroups).toHaveLength(1);
    expect(grouped.ungradedClashGroups[0]?.items.map((item) => item.id)).toEqual(["c-unknown"]);
    expect(grouped.gradedClashGroups.some((group) => group.items.some((item) => item.clash.severity === "Unknown"))).toBe(false);

    const history: HistoryDigest = {
      entries: [],
      medicines: [],
      allergies: [],
      pastVisits: [],
      checkIns: [],
    };
    const reconciled = reconcileCatchReport({
      brief: null,
      history,
      transcriptSegments: [],
      clashSummary: {
        enabled: true,
        clashResult: null,
        wireClashes: [],
        clashByWireId: new Map(items.map((item) => [item.id, item.clash])),
        duplicateIngredients: [],
        notCovered: [],
        unresolvedMedicines: [],
        checkedNoneCount: 0,
      },
      aiCatch: null,
      hasUntranscribedParts: false,
      crisisDetected: false,
    });
    expect(reconciled.gradedClashGroups.map((group) => group.highestSeverity)).toEqual(["Major", "Minor"]);
    expect(reconciled.ungradedClashGroups[0]?.items).toHaveLength(1);

    const unchecked: NotCoveredPair = {
      medicineA: "Combiflam",
      medicineB: "Telma 40",
      genericA: "ibuprofen",
      genericB: "telmisartan",
      genericNameA: "Ibuprofen",
      genericNameB: "Telmisartan",
      status: "not_covered",
      reason: "atc_not_downloaded",
      advice: "Interaction data is not covered.",
    };
    const plain = describeUncheckedPair(unchecked);
    expect(plain).toContain("Combiflam (Ibuprofen)");
    expect(plain).toContain("Telma 40 (Telmisartan)");
    expect(plain.toLowerCase()).not.toContain("atc");
    expect(plain.toLowerCase()).not.toContain("downloaded");
    expect(plain).toContain("Ask your doctor or pharmacist.");

    const missing = describeUncheckedPair({ ...unchecked, reason: "drug_not_in_ddinter" });
    expect(missing).toContain("not in the DDInter list we have");
    expect(missing).not.toContain("drug_not_in_ddinter");
  });

  it("retries a failed checklist call without new speech and without overlapping calls", async () => {
    vi.useFakeTimers();
    let nowMs = 20_000;
    let calls = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    const sent: string[] = [];
    const scheduler = new ChecklistScheduler({
      throttleMs: 5_000,
      now: () => nowMs,
      callChecklist: async (request) => {
        calls += 1;
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        sent.push(request.transcript.segments.map((segment) => segment.text).join(" "));
        inFlight -= 1;
        if (calls === 1) return { ok: false, error: apiError("ai_busy", 1) };
        return { ok: true, data: { mentioned: [] } };
      },
      onMentioned: () => {},
    });

    scheduler.update({
      language: "en",
      items: [{ id: "bi-1", kind: "say_first", text: "Dizziness" }],
      mentioned: [],
      transcript: { segments: [{ speaker: "patient", text: "Still dizzy" }] },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(1);

    nowMs = 25_000;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toBe(2);
    expect(maxInFlight).toBe(1);
    expect(sent).toEqual(["Still dizzy", "Still dizzy"]);
    scheduler.dispose();
  });

  it("runs the real core/safety keyword check on live text (English, Hinglish, Devanagari) without injecting keywordCheck", async () => {
    for (const phrase of [
      "I want to hurt myself",
      "sar dard se mar raha hoon",
      "जीने का मन नहीं है",
    ]) {
      let crisis = false;
      const monitor = new LiveSafetyMonitor({
        callSafetyScreen: async () => {
          throw new Error("safetyScreen should not be required after a real keyword hit");
        },
        onCrisis: () => {
          crisis = true;
        },
      });
      monitor.update(phrase);
      expect(crisis).toBe(true);
      monitor.dispose();
    }

    vi.useFakeTimers();
    let nowMs = 30_000;
    let safetyCalls = 0;
    let crisis = false;
    const retried = new LiveSafetyMonitor({
      throttleMs: 4_000,
      now: () => nowMs,
      callSafetyScreen: async () => {
        safetyCalls += 1;
        return { ok: false, error: apiError("ai_busy") };
      },
      onCrisis: () => {
        crisis = true;
      },
    });
    retried.update("Blood pressure was 140 and I am bimar raha");
    await Promise.resolve();
    await Promise.resolve();
    expect(safetyCalls).toBe(1);
    expect(crisis).toBe(false);

    nowMs = 34_000;
    await vi.advanceTimersByTimeAsync(4_000);
    expect(safetyCalls).toBe(2);
    expect(crisis).toBe(false);
    retried.dispose();
  });

  it("classifies a different variant of the same family with a different ingredient set as partial, while keeping bare family names as mentioned", () => {
    const telmaAm = findMentions("Doctor asked about Telma AM.");
    const telmaAmMention = telmaAm.find((m) => /telma/i.test(m.matchedText));
    expect(telmaAmMention).toBeTruthy();
    expect(classifyMedicineMention("Telma 40", telmaAmMention!)).toBe("partial");
    expect(classifyMedicineMention("Telma AM 40/5", telmaAmMention!)).toBe("mentioned");

    const telma40 = findMentions("I take Telma 40.");
    const telma40Mention = telma40.find((m) => /telma/i.test(m.matchedText));
    expect(telma40Mention).toBeTruthy();
    expect(classifyMedicineMention("Telma AM 40/5", telma40Mention!)).toBe("partial");

    const bareTelma = findMentions("I take Telma every day.");
    const bareTelmaMention = bareTelma.find((m) => /telma/i.test(m.matchedText));
    expect(bareTelmaMention).toBeTruthy();
    expect(classifyMedicineMention("Telma 40", bareTelmaMention!)).toBe("mentioned");

    const devBareTelma = findMentions("मैं रोज टेल्मा लेता हूँ।");
    const devMention = devBareTelma.find((m) => m.matchedText === "टेल्मा");
    expect(devMention).toBeTruthy();
    expect(classifyMedicineMention("Telma 40", devMention!)).toBe("mentioned");

    const history: HistoryDigest = {
      entries: [],
      medicines: [{ id: "med-telma40", name: "Telma 40" }],
      allergies: [],
      pastVisits: [],
      checkIns: [],
    };
    const segments = [{ speaker: "doctor" as const, text: "Did you ever take Telma AM?" }];
    const reconciled = reconcileCatchReport({
      brief: null,
      history,
      transcriptSegments: segments,
      clashSummary: runVisitClashCheck({
        settings: makeSettings(),
        activeMedicines: [],
        transcriptSegments: segments,
      }),
      aiCatch: {
        neverMentioned: [],
        medicinesNeverMentioned: [{ id: "med-telma40" }],
        clashes: [],
        questionsUnasked: [],
        betterAnswers: [],
      },
      hasUntranscribedParts: false,
      crisisDetected: false,
    });
    expect(reconciled.medicinesNeverMentioned).toEqual([]);
    expect(reconciled.possiblyMentionedMedicines).toHaveLength(1);
    expect(reconciled.possiblyMentionedMedicines[0]?.medicineName).toBe("Telma 40");
    expect(reconciled.possiblyMentionedMedicines[0]?.matchedText).toBe("Telma AM");
  });

  it("ignores live text when full pass is empty or partial, and shows no-speech / clashes honestly", async () => {
    // 1. Empty full pass WITH live text -> does NOT merge live text, marks span untranscribed & withholds never-mentioned claims
    const assembledEmpty = assembleFullTranscript([
      { span: { segmentIndex: 0, startMs: 0, endMs: 8000, startSample: 0, endSample: 128_000 }, segments: [] },
    ]);
    expect(assembledEmpty.emptySpans).toEqual([{ segmentIndex: 0, startMs: 0, endMs: 8000 }]);

    const mergedWithLive = buildFullPassTranscript({
      fullPassResult: {
        recordingId: "aud-empty-live",
        transcript: assembledEmpty.transcript,
        segments: assembledEmpty.segments,
        missingParts: assembledEmpty.missingParts,
        emptySpans: assembledEmpty.emptySpans,
        partial: false,
        durationMs: 8000,
      },
      liveChunks: [
        { index: 0, startMs: 0, endMs: 7500, status: "done", text: "I take Telma 40 every morning.", attempts: 1 },
      ],
      hasRecordedAudio: true,
    });
    expect(mergedWithLive.segments).toEqual([]);
    expect(mergedWithLive.hasUntranscribedAudio).toBe(true);
    expect(mergedWithLive.uncertainRanges).toEqual([
      { segmentIndex: 0, startMs: 0, endMs: 8000, emptyFullPass: true },
    ]);

    // And when the span also had a failed live chunk -> still flagged untranscribed
    const mergedWithFailedLive = buildFullPassTranscript({
      fullPassResult: {
        recordingId: "aud-empty-live-failed",
        transcript: assembledEmpty.transcript,
        segments: assembledEmpty.segments,
        missingParts: assembledEmpty.missingParts,
        emptySpans: assembledEmpty.emptySpans,
        partial: false,
        durationMs: 8000,
      },
      liveChunks: [
        { index: 0, startMs: 0, endMs: 7500, status: "failed", text: "", attempts: 2, error: apiError("ai_busy") },
      ],
      hasRecordedAudio: true,
    });
    expect(mergedWithFailedLive.hasUntranscribedAudio).toBe(true);
    expect(mergedWithFailedLive.uncertainRanges).toEqual([
      { segmentIndex: 0, startMs: 0, endMs: 8000, emptyFullPass: true },
    ]);

    // 2. Empty full pass WITHOUT live text -> says plainly no speech was heard, no false unmentioned/unasked claims, clashes still show
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;
    const brief = (await store.listVisitBriefs(upcoming.id))[0]!;
    const settings = await store.getSettings();
    let catchCalled = 0;
    const api = createApiClient({
      fetch: async (url) => {
        if (url === "/api/visit/catch") catchCalled += 1;
        throw new Error(`Unexpected ${url}`);
      },
    });
    const noSpeechOutcome = await completeVisitAndGenerateCatch({
      store,
      api,
      visit: { ...upcoming, consentGiven: true, consentAt: NOW },
      brief,
      settings,
      language: "hinglish",
      fullPassResult: {
        recordingId: "aud-silent",
        transcript: { segments: [] },
        segments: [],
        missingParts: [],
        emptySpans: [{ segmentIndex: 0, startMs: 0, endMs: 5000 }],
        partial: false,
        durationMs: 5000,
      },
      liveChunks: [],
      hasRecordedAudio: true,
      recordingId: "aud-silent",
      now: NOW,
    });
    expect(catchCalled).toBe(0);
    expect(noSpeechOutcome.reconciled.noSpeechHeard).toBe(true);
    expect(noSpeechOutcome.reconciled.aiFailed).toBe(false);
    expect(noSpeechOutcome.reconciled.neverMentioned).toEqual([]);
    expect(noSpeechOutcome.reconciled.questionsUnasked).toEqual([]);
    expect(noSpeechOutcome.reconciled.medicinesNeverMentioned).toEqual([]);
    expect(noSpeechOutcome.reconciled.clashes.length).toBeGreaterThanOrEqual(1);

    const reloadedNoSpeech = await loadSavedVisitOutcome({
      store,
      visit: noSpeechOutcome.visit,
      brief,
      settings,
      catchReport: noSpeechOutcome.catchReport,
    });
    expect(reloadedNoSpeech.reconciled.noSpeechHeard).toBe(true);
    expect(reloadedNoSpeech.reconciled.neverMentioned).toEqual([]);
    expect(reloadedNoSpeech.reconciled.clashes.length).toBeGreaterThanOrEqual(1);

    // 3. One empty part among full ones with overlapping live speech -> keeps only full-pass segments AND flags span untranscribed
    const assembledMixed = assembleFullTranscript([
      {
        span: { segmentIndex: 0, startMs: 0, endMs: 10_000, startSample: 0, endSample: 160_000 },
        segments: [{ speaker: "doctor", text: "BP is normal.", startMs: 0, endMs: 4000 }],
      },
      {
        span: { segmentIndex: 1, startMs: 10_000, endMs: 20_000, startSample: 160_000, endSample: 320_000 },
        segments: [],
      },
    ]);
    expect(assembledMixed.emptySpans).toEqual([{ segmentIndex: 1, startMs: 10_000, endMs: 20_000 }]);

    const mergedMixed = buildFullPassTranscript({
      fullPassResult: {
        recordingId: "aud-mixed",
        transcript: assembledMixed.transcript,
        segments: assembledMixed.segments,
        missingParts: assembledMixed.missingParts,
        emptySpans: assembledMixed.emptySpans,
        partial: false,
        durationMs: 20_000,
      },
      liveChunks: [
        { index: 0, startMs: 0, endMs: 9000, status: "done", text: "BP normal", attempts: 1 },
        { index: 1, startMs: 10_500, endMs: 18_000, status: "done", text: "I take Combiflam at night", attempts: 1 },
      ],
      hasRecordedAudio: true,
    });
    expect(mergedMixed.segments.map((s) => s.text)).toEqual(["BP is normal."]);
    expect(mergedMixed.segments[0]?.speaker).toBe("doctor");
    expect(mergedMixed.hasUntranscribedAudio).toBe(true);
    expect(mergedMixed.uncertainRanges).toEqual([
      { segmentIndex: 1, startMs: 10_000, endMs: 20_000, emptyFullPass: true },
    ]);

    // And completing the visit with that empty span withholds neverMentioned / questionsUnasked / medicinesNeverMentioned
    const mixedCatchOutcome = await completeVisitAndGenerateCatch({
      store,
      api: createApiClient({
        fetch: async (url) => {
          if (url === "/api/safety/screen") {
            return new Response(JSON.stringify({ crisis: false }), { status: 200 });
          }
          if (url === "/api/visit/catch") {
            return new Response(
              JSON.stringify({
                neverMentioned: [{ id: brief.items[0]!.id }],
                medicinesNeverMentioned: [],
                clashes: [],
                questionsUnasked: [],
                betterAnswers: [],
              }),
              { status: 200 },
            );
          }
          if (url === "/api/visit/after") {
            return new Response(JSON.stringify({ heardPrescriptions: [], heardInstructions: [] }), { status: 200 });
          }
          throw new Error(`Unexpected ${url}`);
        },
      }),
      visit: { ...upcoming, consentGiven: true, consentAt: NOW },
      brief,
      settings,
      language: "hinglish",
      fullPassResult: {
        recordingId: "aud-mixed",
        transcript: assembledMixed.transcript,
        segments: assembledMixed.segments,
        missingParts: assembledMixed.missingParts,
        emptySpans: assembledMixed.emptySpans,
        partial: false,
        durationMs: 20_000,
      },
      liveChunks: [
        { index: 0, startMs: 0, endMs: 9000, status: "done", text: "BP normal", attempts: 1 },
        { index: 1, startMs: 10_500, endMs: 18_000, status: "done", text: "I take Combiflam at night", attempts: 1 },
      ],
      hasRecordedAudio: true,
      recordingId: "aud-mixed",
      now: NOW,
    });
    expect(mixedCatchOutcome.visit.hasUntranscribedParts).toBe(true);
    expect(mixedCatchOutcome.reconciled.hasUntranscribedParts).toBe(true);
    expect(mixedCatchOutcome.reconciled.neverMentioned).toEqual([]);
    expect(mixedCatchOutcome.reconciled.questionsUnasked).toEqual([]);
    expect(mixedCatchOutcome.reconciled.medicinesNeverMentioned).toEqual([]);
    expect(mixedCatchOutcome.reconciled.unknownItems.length).toBeGreaterThan(0);
  });
});

describe("X3 round 3 regressions", () => {
  it("deduplicates Voveran SR / Voveran SR 100 / Voveran-SR 100 from transcript and after-visit list without false diclofenac duplicates", () => {
    const activeMedicines = [
      createMedicineRecord({ id: "m-telma", phraseAsSaid: "Telma 40", origin: "user", now: NOW }),
      createMedicineRecord({ id: "m-thyro", phraseAsSaid: "Thyronorm 50mcg", origin: "user", now: NOW }),
    ];

    const summary = runVisitClashCheck({
      settings: makeSettings(),
      activeMedicines,
      transcriptSegments: [
        { speaker: "doctor", text: "Start Voveran SR 100 after dinner." },
        { speaker: "patient", text: "Okay, Voveran-SR 100 after dinner." },
      ],
      heardPrescriptions: [
        { name: "Voveran SR", doseAsSaid: "100", quote: "Voveran SR 100 after dinner" },
        { name: "Thyronorm", doseAsSaid: "50 mcg", quote: "continue Thyronorm" },
      ],
    });

    expect(summary.duplicateIngredients).toHaveLength(0);
    const dicloTelma = Array.from(summary.clashByWireId.values()).filter(
      (c) =>
        (c.genericA === "diclofenac" && c.genericB === "telmisartan") ||
        (c.genericA === "telmisartan" && c.genericB === "diclofenac"),
    );
    expect(dicloTelma).toHaveLength(1);
  });

  it("never lets live checklist ticks decide, soften, or hide items in Catch, and never substitutes live ticks when Catch AI fails", () => {
    const brief: VisitBriefRecord = {
      id: "brf-bundled",
      visitId: "vis-1",
      at: NOW,
      language: "hinglish",
      items: [
        { id: "bi-sym", kind: "say_first", text: "Brief tingling in left fingers plus morning chakkar." },
        { id: "bi-q", kind: "question", text: "Ask about TSH 4.8 and Vitamin D?" },
      ],
      mentionedItems: [
        { id: "bi-sym", quote: "morning dizziness twice this week" },
        { id: "bi-q", quote: "my TSH was 4.8" },
      ],
      createdAt: NOW,
      updatedAt: NOW,
    };

    const reconciled = reconcileCatchReport({
      brief,
      history: { entries: [], medicines: [], allergies: [], pastVisits: [], checkIns: [] },
      transcriptSegments: [{ speaker: "patient", text: "I had morning dizziness twice this week." }],
      clashSummary: runVisitClashCheck({
        settings: makeSettings(),
        activeMedicines: [],
        transcriptSegments: [],
      }),
      aiCatch: {
        neverMentioned: [{ id: "bi-sym" }],
        medicinesNeverMentioned: [],
        clashes: [],
        questionsUnasked: [{ id: "bi-q" }],
        betterAnswers: [],
      },
      hasUntranscribedParts: false,
      crisisDetected: false,
    });

    expect(reconciled.neverMentioned.map((i) => i.id)).toEqual(["bi-sym"]);
    expect(reconciled.questionsUnasked.map((i) => i.id)).toEqual(["bi-q"]);

    // When Catch AI fails, live ticks are never substituted
    const failed = reconcileCatchReport({
      brief,
      history: {
        entries: [],
        medicines: [{ id: "med-telma", name: "Telma 40" }],
        allergies: [],
        pastVisits: [],
        checkIns: [],
      },
      transcriptSegments: [{ speaker: "patient", text: "I had morning dizziness twice this week." }],
      clashSummary: runVisitClashCheck({
        settings: makeSettings(),
        activeMedicines: [],
        transcriptSegments: [],
      }),
      aiCatch: null,
      aiError: apiError("ai_busy"),
      hasUntranscribedParts: false,
      crisisDetected: false,
    });
    expect(failed.aiFailed).toBe(true);
    expect(failed.neverMentioned).toEqual([]);
    expect(failed.questionsUnasked).toEqual([]);
    expect(failed.medicinesNeverMentioned).toEqual([]);
  });

  it("auto-prepares and saves a brief when missing before Catch, and marks sections not checked if prepare fails or history is empty", async () => {
    // Case A: sample profile with brief=null -> calls visitPrepare, saves brief, runs visitCatch with it
    const storeA = createMemoryStore();
    await storeA.initialize({ now: NOW });
    const settings = await storeA.getSettings();
    const visitNoBrief: VisitRecord = {
      id: "vis-upload-new",
      status: "in_progress",
      at: NOW,
      title: "Uploaded visit",
      consentGiven: true,
      consentAt: NOW,
      transcriptSegments: [],
      createdAt: NOW,
      updatedAt: NOW,
    };
    await storeA.putVisit(visitNoBrief);

    const callOrder: string[] = [];
    const steps: string[] = [];
    let earlyClashCount = 0;

    const apiA = createApiClient({
      fetch: async (url, init) => {
        callOrder.push(url);
        if (url === "/api/visit/prepare") {
          const parsed = JSON.parse(String(init.body)) as { itemIds: string[] };
          return new Response(
            JSON.stringify({
              items: [
                { id: parsed.itemIds[0]!, kind: "since_last_visit", text: "TSH 4.8" },
                { id: parsed.itemIds[1]!, kind: "question", text: "Ask about Vitamin D?" },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/visit/after") {
          return new Response(JSON.stringify({ heardPrescriptions: [], heardInstructions: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/safety/screen") {
          return new Response(JSON.stringify({ crisis: false }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/visit/catch") {
          // Saved brief must already exist in store before visitCatch runs
          expect((await storeA.listVisitBriefs(visitNoBrief.id)).length).toBe(1);
          const body = JSON.parse(String(init.body)) as { brief: BriefItem[] };
          return new Response(
            JSON.stringify({
              neverMentioned: [{ id: body.brief[0]!.id }],
              medicinesNeverMentioned: [],
              clashes: [],
              questionsUnasked: [{ id: body.brief[1]!.id }],
              betterAnswers: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    const outcomeA = await completeVisitAndGenerateCatch({
      store: storeA,
      api: apiA,
      visit: visitNoBrief,
      brief: null,
      settings,
      language: "hinglish",
      fullPassResult: {
        recordingId: "aud-up-1",
        transcript: { segments: [{ speaker: "patient", text: "Morning dizziness.", startMs: 0, endMs: 2000 }] },
        segments: [{ speaker: "patient", text: "Morning dizziness.", startMs: 0, endMs: 2000 }],
        missingParts: [],
        emptySpans: [],
        partial: false,
        durationMs: 2000,
      },
      liveChunks: [],
      hasRecordedAudio: true,
      now: NOW,
      onStep: (s) => steps.push(s),
      onLocalClashes: (c) => {
        earlyClashCount = c.clashByWireId.size;
      },
    });

    expect(callOrder.indexOf("/api/visit/prepare")).toBeGreaterThanOrEqual(0);
    expect(callOrder.indexOf("/api/visit/prepare")).toBeLessThan(callOrder.indexOf("/api/visit/catch"));
    expect(callOrder.filter((url) => url === "/api/visit/catch")).toHaveLength(1);
    expect(steps).toEqual(["saving", "checking_medicines", "preparing_brief", "writing_report"]);
    expect(earlyClashCount).toBeGreaterThanOrEqual(1);
    expect(outcomeA.reconciled.hasBrief).toBe(true);
    expect(outcomeA.reconciled.loggedItemsChecked).toBe(true);
    expect(outcomeA.reconciled.questionsChecked).toBe(true);
    expect(outcomeA.reconciled.neverMentioned.map((i) => i.text)).toContain("TSH 4.8");
    expect(outcomeA.reconciled.questionsUnasked.map((i) => i.text)).toContain("Ask about Vitamin D?");

    // Case B: prepare fails -> report marks both sections NOT checked instead of claiming 0 unmentioned
    const storeB = createMemoryStore();
    await storeB.initialize({ now: NOW });
    await storeB.putVisit(visitNoBrief);
    const apiFailPrepare = createApiClient({
      fetch: async (url) => {
        if (url === "/api/visit/prepare") {
          return new Response(
            JSON.stringify({ error: { code: "ai_busy", message: "AI is busy. Try again in a moment." } }),
            { status: 503, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/visit/after") {
          return new Response(JSON.stringify({ heardPrescriptions: [], heardInstructions: [] }), {
            status: 200,
            headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/safety/screen") {
          return new Response(JSON.stringify({ crisis: false }), {
            status: 200,
            headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/visit/catch") {
          return new Response(
            JSON.stringify({
              neverMentioned: [],
              medicinesNeverMentioned: [],
              clashes: [],
              questionsUnasked: [],
              betterAnswers: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    const outcomeB = await completeVisitAndGenerateCatch({
      store: storeB,
      api: apiFailPrepare,
      visit: visitNoBrief,
      brief: null,
      settings,
      language: "hinglish",
      fullPassResult: {
        recordingId: "aud-up-2",
        transcript: { segments: [{ speaker: "patient", text: "Morning dizziness.", startMs: 0, endMs: 2000 }] },
        segments: [{ speaker: "patient", text: "Morning dizziness.", startMs: 0, endMs: 2000 }],
        missingParts: [],
        emptySpans: [],
        partial: false,
        durationMs: 2000,
      },
      liveChunks: [],
      hasRecordedAudio: true,
      now: NOW,
    });

    expect(outcomeB.reconciled.hasBrief).toBe(false);
    expect(outcomeB.reconciled.loggedItemsChecked).toBe(false);
    expect(outcomeB.reconciled.questionsChecked).toBe(false);
    expect(outcomeB.reconciled.briefPrepareError?.code).toBe("ai_busy");
  });

  it("matches heard prescriptions by core/meds identity and makes repeated saves idempotent", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const initialMeds = await store.listMedicines({ activeOnly: true });
    const initialCount = initialMeds.length;

    const heard = [
      { name: "Thyronorm", quote: "continue Thyronorm" },
      { name: "Voveran SR", doseAsSaid: "100", quote: "take Voveran SR 100" },
      { name: "Voveran-SR 100", quote: "Voveran-SR 100 at night" },
    ];

    const classified = classifyHeardPrescriptions(heard, initialMeds);
    expect(classified).toHaveLength(2);
    const thyro = classified.find((c) => /thyronorm/i.test(c.prescription.name));
    const voveran = classified.find((c) => /voveran/i.test(c.prescription.name));
    expect(thyro?.status).toBe("already_listed");
    expect(thyro?.matchedActiveName).toMatch(/Thyronorm 50mcg/i);
    expect(voveran?.status).toBe("new");

    const firstSave = await saveHeardPrescriptionsToStore(store, heard, "sample-vis-upcoming", NOW);
    expect(firstSave).toHaveLength(1);
    expect((await store.listMedicines({ activeOnly: true })).length).toBe(initialCount + 1);

    // Second save (double click or after reload) writes 0 duplicates
    const secondSave = await saveHeardPrescriptionsToStore(store, heard, "sample-vis-upcoming", NOW);
    expect(secondSave).toHaveLength(0);
    expect((await store.listMedicines({ activeOnly: true })).length).toBe(initialCount + 1);
  });

  it("keeps a confirmed follow-up in the person's words and does not duplicate a second save", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const visit = (await store.listVisits({ status: "planned" }))[0]!;
    const before = (await store.listMedicines({ activeOnly: true })).length;
    const selection = {
      medicines: [
        {
          included: true,
          name: "Glycomet",
          doseAsSaid: "500",
          timingAsSaid: "with breakfast",
          quote: "Take Glycomet 500 with breakfast.",
        },
      ],
      instructions: [{ included: true, text: "Walk ten minutes after lunch.", quote: "Walk ten minutes after lunch." }],
      followUp: { included: true, whenAsSaid: "after two weeks", quote: "Come back after two weeks." },
    };
    await confirmAfterVisit(store, visit.id, selection, NOW);
    await confirmAfterVisit(store, visit.id, selection, NOW);
    const meds = await store.listMedicines({ activeOnly: true });
    expect(meds.filter((med) => /glycomet/i.test(`${med.name} ${med.phraseAsSaid}`))).toHaveLength(1);
    expect(meds).toHaveLength(before + 1);
    const saved = await store.getVisit(visit.id);
    expect(saved?.afterConfirmed?.followUp?.whenAsSaid).toBe("after two weeks");
    expect(saved?.afterNotes).toBe("Walk ten minutes after lunch. | Follow-up: after two weeks");
    await store.putVisit({ ...saved!, status: "completed" });
    const digest = await store.getHistoryDigest("body");
    const notes = digest.pastVisits.map((item) => item.notes ?? "").join("\n");
    expect(notes).toContain("Follow-up: after two weeks");
    expect(notes).not.toMatch(/Follow-up: \d{4}-\d{2}-\d{2}/);

    await confirmAfterVisit(store, visit.id, { ...selection, medicines: [{ ...selection.medicines[0]!, included: false }] }, NOW);
    const glycomet = (await store.listMedicines()).filter((med) => /glycomet/i.test(`${med.name} ${med.phraseAsSaid}`));
    expect(glycomet).toHaveLength(0);
  });

  it("keeps two medicines that share one quote, and leaves an older row alone when unticked", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const visit = (await store.listVisits({ status: "planned" }))[0]!;
    const telma = (await store.listMedicines()).find((med) => /telma/i.test(med.phraseAsSaid));
    expect(telma).toBeDefined();
    const quote = "Take Glycomet 500 with breakfast and Montair LC at night.";
    const selection = {
      medicines: [
        { included: true, name: "Glycomet", doseAsSaid: "500", timingAsSaid: "with breakfast", quote },
        { included: true, name: "Montair LC", timingAsSaid: "at night", doseAsSaid: "", quote },
        { included: true, name: "Telma 40", doseAsSaid: "", timingAsSaid: "", quote: "Continue Telma 40." },
      ],
      instructions: [],
      followUp: null,
    };
    await confirmAfterVisit(store, visit.id, selection, NOW);
    const created = (await store.getVisit(visit.id))?.afterConfirmed?.medicines ?? [];
    const glycometRow = created.find((item) => item.name === "Glycomet");
    const montairRow = created.find((item) => item.name === "Montair LC");
    const telmaRow = created.find((item) => item.name === "Telma 40");
    expect(glycometRow?.created).toBe(true);
    expect(montairRow?.created).toBe(true);
    expect(telmaRow?.created).toBe(false);
    expect(glycometRow?.medicineId).not.toBe(montairRow?.medicineId);
    expect((await store.listMedicines()).filter((med) => /glycomet|montair/i.test(`${med.name} ${med.phraseAsSaid}`))).toHaveLength(2);
    const heardRows = [
      { name: "Glycomet", quote },
      { name: "Montair LC", quote },
    ];
    const restored = confirmedMedicineByHeardRow(heardRows, created);
    expect(restored[0]?.name).toBe("Glycomet");
    expect(restored[1]?.name).toBe("Montair LC");
    const renamed = confirmedMedicineByHeardRow(heardRows, [
      { ...glycometRow!, name: "Glycomet 500" },
      montairRow!,
    ]);
    expect(renamed[0]?.name).toBe("Glycomet 500");
    expect(renamed[1]?.name).toBe("Montair LC");

    await confirmAfterVisit(
      store,
      visit.id,
      {
        ...selection,
        medicines: selection.medicines.map((item) => ({ ...item, included: item.name === "Telma 40" ? false : item.included })),
      },
      NOW,
    );
    const telmaAfter = await store.getMedicine(telma!.id);
    expect(telmaAfter?.stoppedAt).toBeUndefined();
    expect(telmaAfter?.phraseAsSaid).toBe(telma?.phraseAsSaid);

    await confirmAfterVisit(
      store,
      visit.id,
      { ...selection, medicines: selection.medicines.map((item) => ({ ...item, included: false })) },
      NOW,
    );
    const heard = (await store.listMedicines()).filter((med) => /glycomet|montair/i.test(`${med.name} ${med.phraseAsSaid}`));
    expect(heard).toHaveLength(0);
    const telmaStill = await store.getMedicine(telma!.id);
    expect(telmaStill?.id).toBe(telma!.id);
    expect(telmaStill?.stoppedAt).toBeUndefined();
    expect(telmaStill?.phraseAsSaid).toBe(telma?.phraseAsSaid);
  });

  it("builds a research claim from the item alone", () => {
    const transcript = "The whole visit transcript mentions Arjun and every other sentence.";
    expect(researchClaim(["Walk ten minutes after lunch."])).toBe("Walk ten minutes after lunch.");
    expect(researchClaim(["Walk ten minutes after lunch."])).not.toContain(transcript);
    expect(researchClaim(["Glycomet", "500", "with breakfast"])).toBe("Glycomet 500 with breakfast");
  });
});

describe("X5a round 2 regressions", () => {
  it("never counts the current or later completed visits as pastVisits in visitPrepare, visitCatch, retry, or reopen with sample profile", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const laterVisit = await store.putVisit({
      id: "vis-later",
      status: "completed",
      at: "2026-12-05T10:00:00.000Z",
      title: "Future completed checkup",
      consentGiven: true,
      consentAt: "2026-12-05T10:00:00.000Z",
      transcriptSegments: [{ speaker: "doctor", text: "All good." }],
      createdAt: "2026-12-05T10:00:00.000Z",
      updatedAt: "2026-12-05T10:00:00.000Z",
    });
    const newUploadedVisit = await store.putVisit({
      id: "vis-upload-new",
      status: "in_progress",
      at: NOW,
      title: "Uploaded clinic recording",
      consentGiven: true,
      consentAt: NOW,
      transcriptSegments: [],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const historiesSeenInPrepare: { pastVisitIds: string[]; entryTitles: string[] }[] = [];
    const historiesSeenInCatch: { pastVisitIds: string[]; entryTitles: string[] }[] = [];
    const api = createApiClient({
      fetch: async (url, init) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (url === "/api/visit/prepare") {
          const hist = body.history as { pastVisits: { id: string }[]; entries: { title: string }[] };
          historiesSeenInPrepare.push({
            pastVisitIds: hist.pastVisits.map((v) => v.id),
            entryTitles: hist.entries.map((e) => e.title),
          });
          return new Response(
            JSON.stringify({
              items: [
                { id: body.itemIds[0], kind: "since_last_visit", text: "Left fingers tingling and recent labs" },
                { id: body.itemIds[1], kind: "question", text: "Ask about morning dizziness" },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === "/api/safety/screen") {
          return new Response(JSON.stringify({ crisis: false }), { status: 200 });
        }
        if (url === "/api/visit/after") {
          return new Response(JSON.stringify({ heardPrescriptions: [], heardInstructions: [] }), { status: 200 });
        }
        if (url === "/api/visit/catch") {
          const hist = body.history as { pastVisits: { id: string }[]; entries: { title: string }[] };
          historiesSeenInCatch.push({
            pastVisitIds: hist.pastVisits.map((v) => v.id),
            entryTitles: hist.entries.map((e) => e.title),
          });
          return new Response(
            JSON.stringify({
              neverMentioned: [{ id: body.brief[0].id }],
              medicinesNeverMentioned: [],
              clashes: [],
              questionsUnasked: [],
              betterAnswers: [],
            }),
            { status: 200 },
          );
        }
        throw new Error(`Unexpected ${url}`);
      },
    });

    const outcome = await completeVisitAndGenerateCatch({
      store,
      api,
      visit: newUploadedVisit,
      brief: null,
      settings: makeSettings(),
      language: "en",
      fullPassResult: {
        recordingId: "aud-new-upload",
        transcript: { segments: [{ speaker: "doctor", text: "How is your neck today?", startMs: 0, endMs: 3000 }] },
        segments: [{ speaker: "doctor", text: "How is your neck today?", startMs: 0, endMs: 3000 }],
        missingParts: [],
        partial: false,
        durationMs: 3000,
      },
      liveChunks: [],
      hasRecordedAudio: true,
      recordingId: "aud-new-upload",
      now: NOW,
      keywordCheck: () => false,
    });

    expect(historiesSeenInPrepare).toHaveLength(1);
    expect(historiesSeenInPrepare[0]?.pastVisitIds).not.toContain(newUploadedVisit.id);
    expect(historiesSeenInPrepare[0]?.pastVisitIds).not.toContain(laterVisit.id);
    expect(historiesSeenInPrepare[0]?.pastVisitIds.length).toBe(1);
    expect(historiesSeenInPrepare[0]?.entryTitles.some((t) => /tingling|jhunjhuni/i.test(t))).toBe(true);
    expect(historiesSeenInPrepare[0]?.entryTitles.some((t) => /blood panel/i.test(t))).toBe(true);

    expect(historiesSeenInCatch).toHaveLength(1);
    expect(historiesSeenInCatch[0]?.pastVisitIds).not.toContain(newUploadedVisit.id);
    expect(historiesSeenInCatch[0]?.pastVisitIds).not.toContain(laterVisit.id);
    expect(outcome.reconciled.neverMentioned.length).toBeGreaterThan(0);

    // Retry report keeps excluding current and later visits
    await completeVisitAndGenerateCatch({
      store,
      api,
      visit: outcome.visit,
      brief: outcome.brief,
      settings: makeSettings(),
      language: "en",
      fullPassResult: null,
      liveChunks: [],
      hasRecordedAudio: true,
      reuseStoredTranscript: true,
      now: NOW,
      keywordCheck: () => false,
    });
    expect(historiesSeenInCatch).toHaveLength(2);
    expect(historiesSeenInCatch[1]?.pastVisitIds).not.toContain(newUploadedVisit.id);
    expect(historiesSeenInCatch[1]?.pastVisitIds).not.toContain(laterVisit.id);

    // Reopen saved outcome does not misclassify or fail
    const reopened = await loadSavedVisitOutcome({
      store,
      visit: outcome.visit,
      brief: outcome.brief,
      settings: makeSettings(),
      catchReport: outcome.catchReport,
    });
    expect(reopened.reconciled.neverMentioned.length).toBeGreaterThan(0);
  });

  it("sets hasTranscript=false and aiFailed=false when recording is completely untranscribed, and deduplicates current medicines in Could not verify", async () => {
    const store = createMemoryStore();
    await store.initialize({ now: NOW });
    const upcoming = (await store.listVisits({ status: "planned" }))[0]!;
    const brief = (await store.listVisitBriefs(upcoming.id))[0]!;
    const digest = await store.getHistoryDigest("body", { excludeVisitId: upcoming.id, beforeVisitAt: upcoming.at });

    const clashSummary = runVisitClashCheck({
      settings: makeSettings(),
      activeMedicines: await store.listMedicines({ activeOnly: true }),
      transcriptSegments: [],
    });

    const untranscribed = reconcileCatchReport({
      brief,
      history: digest,
      transcriptSegments: [],
      clashSummary,
      aiCatch: null,
      hasUntranscribedParts: true,
      crisisDetected: false,
    });

    expect(untranscribed.hasTranscript).toBe(false);
    expect(untranscribed.aiFailed).toBe(false);
    expect(untranscribed.noSpeechHeard).toBe(false);
    // Current medicines stay in unknownMedicines once each and are not duplicated inside unknownItems
    expect(untranscribed.unknownMedicines.length).toBeGreaterThanOrEqual(3);
    expect(untranscribed.unknownItems.some((item) => item.kind === "current_medicine")).toBe(false);
    expect(untranscribed.unknownItems.length).toBeGreaterThan(0);
  });

  it("formats localDateYmd using the local calendar date", () => {
    const sample = "2026-11-29T22:30:00.000Z";
    const expectedDate = new Date(sample);
    const expected = `${expectedDate.getFullYear()}-${String(expectedDate.getMonth() + 1).padStart(2, "0")}-${String(expectedDate.getDate()).padStart(2, "0")}`;
    expect(localDateYmd(sample)).toBe(expected);
  });
});
