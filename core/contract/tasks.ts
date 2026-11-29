import { z } from "zod";
import { clashListSchema } from "./clash";
import {
  audioBase64Schema,
  audioMatchesFormat,
  boundedArray,
  boundedString,
  conversationTurnSchema,
  hintsSchema,
  idList,
  idSchema,
  languageSchema,
  quoteSchema,
  rejectDuplicateIds,
  safetySignalSchema,
  transcriptSchema,
} from "./common";
import { INVALID_ISSUE, TOO_LARGE_ISSUE } from "./errors";
import { checkInSchema, entryKindSchema, historyDigestSchema, themeSchema } from "./history";
import { idSet, idsAreSubset } from "./ids";
import {
  BRIEF_ITEM_MAX,
  CANDIDATE_MAX,
  CLASH_MAX,
  CONVERSATION_MAX_TURNS,
  FULL_PASS_MAX_BYTES,
  FULL_PASS_MAX_MS,
  GENERIC_NAME_MAX,
  HISTORY_CHECKIN_MAX,
  HISTORY_MEDICINE_MAX,
  KNOWN_MEDICINE_MAX,
  LIVE_CHUNK_MAX_BYTES,
  OBSERVATION_MAX,
  SHORT_TEXT_MAX_CHARS,
  SOURCE_MAX,
  SOURCE_YEAR_MAX,
  SOURCE_YEAR_MIN,
  SUMMARY_MAX_CHARS,
  TEXT_MAX_CHARS,
  THEME_MAX,
  TITLE_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  URL_MAX_CHARS,
  VISIT_MAX_MS,
  VOICE_MAX_BYTES,
} from "./limits";

const fullPassTranscript = transcriptSchema(FULL_PASS_MAX_MS);
const visitTranscript = transcriptSchema(VISIT_MAX_MS);

const sttTextSchema = boundedString(TEXT_MAX_CHARS, 0);

const briefItemSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(["since_last_visit", "current_medicine", "question", "say_first"]),
  text: boundedString(TEXT_MAX_CHARS),
});

const briefListSchema = z.array(briefItemSchema).superRefine((items, ctx) => {
  if (items.length > BRIEF_ITEM_MAX) {
    ctx.addIssue(TOO_LARGE_ISSUE);
    return;
  }
  rejectDuplicateIds(
    items.map((item) => item.id),
    ctx,
  );
});

const topicSchema = z.strictObject({
  id: idSchema,
  text: boundedString(TEXT_MAX_CHARS),
});

const topicListSchema = z.array(topicSchema).superRefine((topics, ctx) => {
  if (topics.length > BRIEF_ITEM_MAX) {
    ctx.addIssue(TOO_LARGE_ISSUE);
    return;
  }
  rejectDuplicateIds(
    topics.map((topic) => topic.id),
    ctx,
  );
});

const idRefSchema = z.strictObject({ id: idSchema });

const saidMedicineSchema = z.strictObject({
  name: boundedString(TITLE_MAX_CHARS),
  doseAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  timingAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
});

const tellEntrySchema = z.strictObject({
  kind: entryKindSchema,
  title: boundedString(TITLE_MAX_CHARS),
  onsetAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  severityAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  betterWorseAsSaid: boundedString(TEXT_MAX_CHARS).optional(),
  medicines: boundedArray(saidMedicineSchema, HISTORY_MEDICINE_MAX).optional(),
  notes: boundedString(TEXT_MAX_CHARS).optional(),
});

const turnOutcome = <T extends z.ZodType>(done: T) =>
  z.discriminatedUnion("done", [
    z.strictObject({
      done: z.literal(false),
      question: boundedString(TEXT_MAX_CHARS),
    }),
    z.strictObject({
      done: z.literal(true),
      entry: done,
    }),
  ]);

const checkInResultSchema = z.strictObject({
  mood: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  sleep: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  energy: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  stress: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  themes: boundedArray(themeSchema, THEME_MAX).optional(),
  whatHappened: boundedString(TEXT_MAX_CHARS).optional(),
  summary: boundedString(SUMMARY_MAX_CHARS),
});

const mindOutcomeSchema = z.discriminatedUnion("done", [
  z.strictObject({
    done: z.literal(false),
    question: boundedString(TEXT_MAX_CHARS),
  }),
  z.strictObject({
    done: z.literal(true),
    checkIn: checkInResultSchema,
  }),
]);

const candidateSchema = z
  .strictObject({
    brand: boundedString(TITLE_MAX_CHARS).optional(),
    generics: boundedArray(boundedString(TITLE_MAX_CHARS), GENERIC_NAME_MAX),
    confidence: z.number().superRefine((value, ctx) => {
      if (!Number.isFinite(value) || value < 0 || value > 1) ctx.addIssue(INVALID_ISSUE);
    }),
    source: z.enum(["data", "ai"]),
  })
  .superRefine((candidate, ctx) => {
    if (candidate.brand === undefined && candidate.generics.length === 0) ctx.addIssue(INVALID_ISSUE);
  });

const labelledSchema = z.strictObject({
  id: idSchema,
  text: boundedString(TEXT_MAX_CHARS),
});

const labelledListSchema = boundedArray(labelledSchema, BRIEF_ITEM_MAX);

const quoteItemSchema = z.strictObject({
  text: boundedString(TEXT_MAX_CHARS),
  quote: quoteSchema,
});

const heardMedicineSchema = z.strictObject({
  name: boundedString(TITLE_MAX_CHARS),
  doseAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  timingAsSaid: boundedString(SHORT_TEXT_MAX_CHARS).optional(),
  quote: quoteSchema,
});

const sourceSchema = z.strictObject({
  pmid: z.string().superRefine((value, ctx) => {
    if (!/^[1-9]\d{0,8}$/.test(value)) ctx.addIssue(INVALID_ISSUE);
  }),
  title: boundedString(TITLE_MAX_CHARS),
  year: z.number().superRefine((value, ctx) => {
    if (!Number.isInteger(value) || value < SOURCE_YEAR_MIN || value > SOURCE_YEAR_MAX) {
      ctx.addIssue(INVALID_ISSUE);
    }
  }),
  link: z.string().superRefine((value, ctx) => {
    if (value.length > URL_MAX_CHARS) {
      ctx.addIssue(TOO_LARGE_ISSUE);
      return;
    }
    if (!/^https:\/\/\S+$/.test(value)) ctx.addIssue(INVALID_ISSUE);
  }),
});

const statusResponse = z.strictObject({
  ai: z.boolean(),
  voice: z.boolean(),
});

const liveSttRequest = z
  .strictObject({
    language: languageSchema,
    format: z.literal("wav"),
    audioBase64: audioBase64Schema(LIVE_CHUNK_MAX_BYTES),
    hints: hintsSchema,
  })
  .superRefine((value, ctx) => {
    if (!audioMatchesFormat("wav", value.audioBase64)) ctx.addIssue(INVALID_ISSUE);
  });

const liveSttResponse = z.strictObject({ text: sttTextSchema });

const fullSttRequest = z
  .strictObject({
    language: languageSchema,
    format: z.enum(["mp3", "wav"]),
    audioBase64: audioBase64Schema(FULL_PASS_MAX_BYTES),
    hints: hintsSchema,
  })
  .superRefine((value, ctx) => {
    if (!audioMatchesFormat(value.format, value.audioBase64)) ctx.addIssue(INVALID_ISSUE);
  });

const fullSttResponse = fullPassTranscript;

const tellTurnRequest = z.strictObject({
  language: languageSchema,
  turns: boundedArray(conversationTurnSchema, CONVERSATION_MAX_TURNS),
  knownMedicineNames: boundedArray(boundedString(TITLE_MAX_CHARS), KNOWN_MEDICINE_MAX),
});

const tellTurnResponse = z.strictObject({
  safety: safetySignalSchema,
  outcome: turnOutcome(tellEntrySchema),
});

const medicineNormaliseRequest = z.strictObject({
  language: languageSchema,
  phrase: boundedString(TITLE_MAX_CHARS),
});

const medicineNormaliseResponse = z.strictObject({
  candidates: boundedArray(candidateSchema, CANDIDATE_MAX),
});

const visitPrepareRequest = z.strictObject({
  language: languageSchema,
  history: historyDigestSchema,
  itemIds: idList(BRIEF_ITEM_MAX),
});

const visitPrepareResponse = z.strictObject({
  items: briefListSchema,
});

const visitChecklistRequest = z.strictObject({
  language: languageSchema,
  items: briefListSchema,
  transcript: visitTranscript,
});

const visitChecklistResponse = z.strictObject({
  mentioned: boundedArray(
    z.strictObject({
      id: idSchema,
      quote: quoteSchema,
    }),
    BRIEF_ITEM_MAX,
  ),
});

const visitCatchRequest = z.strictObject({
  language: languageSchema,
  brief: briefListSchema,
  transcript: visitTranscript,
  history: historyDigestSchema,
  clashes: clashListSchema,
});

const visitCatchResponse = z.strictObject({
  neverMentioned: boundedArray(idRefSchema, BRIEF_ITEM_MAX),
  medicinesNeverMentioned: boundedArray(idRefSchema, HISTORY_MEDICINE_MAX),
  clashes: boundedArray(
    z.strictObject({
      id: idSchema,
      explanation: boundedString(TEXT_MAX_CHARS),
    }),
    CLASH_MAX,
  ),
  questionsUnasked: boundedArray(idRefSchema, BRIEF_ITEM_MAX),
  betterAnswers: boundedArray(
    z.strictObject({
      questionId: idSchema,
      historyId: idSchema,
      text: boundedString(TEXT_MAX_CHARS),
    }),
    BRIEF_ITEM_MAX,
  ),
});

const visitAfterRequest = z.strictObject({
  language: languageSchema,
  transcript: visitTranscript,
});

const visitAfterResponse = z.strictObject({
  heardPrescriptions: boundedArray(heardMedicineSchema, HISTORY_MEDICINE_MAX),
  heardInstructions: boundedArray(quoteItemSchema, BRIEF_ITEM_MAX),
  followUp: z
    .strictObject({
      whenAsSaid: boundedString(SHORT_TEXT_MAX_CHARS),
      quote: quoteSchema,
    })
    .optional(),
});

const mindTurnRequest = z.strictObject({
  language: languageSchema,
  turns: boundedArray(conversationTurnSchema, CONVERSATION_MAX_TURNS),
});

const mindTurnResponse = z.strictObject({
  safety: safetySignalSchema,
  outcome: mindOutcomeSchema,
});

const mindPatternsRequest = z.strictObject({
  language: languageSchema,
  checkIns: z.array(checkInSchema).superRefine((checkIns, ctx) => {
    if (checkIns.length > HISTORY_CHECKIN_MAX) {
      ctx.addIssue(TOO_LARGE_ISSUE);
      return;
    }
    rejectDuplicateIds(
      checkIns.map((checkIn) => checkIn.id),
      ctx,
    );
  }),
});

const mindPatternsResponse = z.strictObject({
  observations: boundedArray(
    z.strictObject({
      text: boundedString(TEXT_MAX_CHARS),
      checkInIds: idList(HISTORY_CHECKIN_MAX).superRefine((ids, ctx) => {
        if (ids.length < 1) ctx.addIssue(INVALID_ISSUE);
      }),
    }),
    OBSERVATION_MAX,
  ),
});

const therapyPrepareRequest = z.strictObject({
  language: languageSchema,
  history: historyDigestSchema,
  itemIds: idList(BRIEF_ITEM_MAX),
});

const therapyPrepareResponse = z.strictObject({
  bringUp: labelledListSchema,
  sinceLastSession: labelledListSchema,
  tried: labelledListSchema,
});

const sessionCheckRequest = z.strictObject({
  language: languageSchema,
  topics: topicListSchema,
  transcript: visitTranscript,
});

const sessionTopicResultSchema = z.discriminatedUnion("raised", [
  z.strictObject({
    id: idSchema,
    raised: z.literal(true),
    quote: quoteSchema,
  }),
  z.strictObject({
    id: idSchema,
    raised: z.literal(false),
  }),
]);

const sessionCheckResponse = z.strictObject({
  topics: boundedArray(sessionTopicResultSchema, BRIEF_ITEM_MAX),
});

const sessionAfterRequest = z.strictObject({
  language: languageSchema,
  transcript: visitTranscript,
  topics: topicListSchema,
});

const sessionAfterResponse = z.strictObject({
  safety: safetySignalSchema,
  notes: boundedArray(quoteItemSchema, BRIEF_ITEM_MAX),
  topicsNotReached: boundedArray(idRefSchema, BRIEF_ITEM_MAX),
  therapistSaidToTry: boundedArray(quoteItemSchema, BRIEF_ITEM_MAX),
  reflectionPrompt: boundedString(TEXT_MAX_CHARS),
});

const safetyScreenRequest = z.strictObject({
  text: boundedString(TRANSCRIPT_MAX_CHARS),
});

const safetyScreenResponse = z.strictObject({
  crisis: z.boolean(),
});

const researchLookupRequest = z.strictObject({
  language: languageSchema,
  claim: boundedString(TEXT_MAX_CHARS),
});

const researchLookupResponse = z.discriminatedUnion("found", [
  z.strictObject({ found: z.literal(false) }),
  z.strictObject({
    found: z.literal(true),
    summary: boundedString(TEXT_MAX_CHARS),
    sources: z.array(sourceSchema).superRefine((sources, ctx) => {
      if (sources.length > SOURCE_MAX) {
        ctx.addIssue(TOO_LARGE_ISSUE);
        return;
      }
      if (sources.length < 1) ctx.addIssue(INVALID_ISSUE);
    }),
  }),
]);

const voiceRequest = z.strictObject({
  language: languageSchema,
  text: boundedString(TEXT_MAX_CHARS),
});

const voiceResponse = z
  .strictObject({
    mimeType: z.enum(["audio/wav", "audio/mpeg"]),
    audioBase64: audioBase64Schema(VOICE_MAX_BYTES),
  })
  .superRefine((value, ctx) => {
    const format = value.mimeType === "audio/wav" ? "wav" : "mp3";
    if (!audioMatchesFormat(format, value.audioBase64)) ctx.addIssue(INVALID_ISSUE);
  });

function historyIdSet(history: z.infer<typeof historyDigestSchema>): Set<string> {
  return new Set([
    ...history.entries.map((item) => item.id),
    ...history.medicines.map((item) => item.id),
    ...history.allergies.map((item) => item.id),
    ...history.pastVisits.map((item) => item.id),
    ...history.checkIns.map((item) => item.id),
  ]);
}

function sameIdSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  return idsAreSubset(left, new Set(right)) && idsAreSubset(right, new Set(left));
}

export const tasks = {
  status: {
    method: "GET" as const,
    path: "/api/status" as const,
    request: z.undefined(),
    response: statusResponse,
    idsHold: () => true,
  },
  liveStt: {
    method: "POST" as const,
    path: "/api/stt/live" as const,
    request: liveSttRequest,
    response: liveSttResponse,
    idsHold: () => true,
  },
  fullStt: {
    method: "POST" as const,
    path: "/api/stt/full" as const,
    request: fullSttRequest,
    response: fullSttResponse,
    idsHold: () => true,
  },
  tellTurn: {
    method: "POST" as const,
    path: "/api/tell/turn" as const,
    request: tellTurnRequest,
    response: tellTurnResponse,
    idsHold: () => true,
  },
  medicineNormalise: {
    method: "POST" as const,
    path: "/api/meds/normalise" as const,
    request: medicineNormaliseRequest,
    response: medicineNormaliseResponse,
    idsHold: () => true,
  },
  visitPrepare: {
    method: "POST" as const,
    path: "/api/visit/prepare" as const,
    request: visitPrepareRequest,
    response: visitPrepareResponse,
    idsHold: (
      request: z.infer<typeof visitPrepareRequest>,
      response: z.infer<typeof visitPrepareResponse>,
    ) => idsAreSubset(response.items.map((item) => item.id), new Set(request.itemIds)),
  },
  visitChecklist: {
    method: "POST" as const,
    path: "/api/visit/checklist" as const,
    request: visitChecklistRequest,
    response: visitChecklistResponse,
    idsHold: (
      request: z.infer<typeof visitChecklistRequest>,
      response: z.infer<typeof visitChecklistResponse>,
    ) => idsAreSubset(response.mentioned.map((item) => item.id), idSet(request.items)),
  },
  visitCatch: {
    method: "POST" as const,
    path: "/api/visit/catch" as const,
    request: visitCatchRequest,
    response: visitCatchResponse,
    idsHold: (request: z.infer<typeof visitCatchRequest>, response: z.infer<typeof visitCatchResponse>) => {
      const logged = new Set(
        request.brief.filter((item) => item.kind !== "question").map((item) => item.id),
      );
      const questions = new Set(
        request.brief.filter((item) => item.kind === "question").map((item) => item.id),
      );
      const clashes = new Set(
        request.clashes.filter((clash) => clash.status === "clash_found").map((clash) => clash.id),
      );
      const answersOk = response.betterAnswers.every(
        (answer) => questions.has(answer.questionId) && historyIdSet(request.history).has(answer.historyId),
      );
      const answerKeys = response.betterAnswers.map((answer) => `${answer.questionId}\n${answer.historyId}`);
      return (
        idsAreSubset(response.neverMentioned.map((item) => item.id), logged) &&
        idsAreSubset(response.medicinesNeverMentioned.map((item) => item.id), idSet(request.history.medicines)) &&
        idsAreSubset(response.clashes.map((item) => item.id), clashes) &&
        idsAreSubset(response.questionsUnasked.map((item) => item.id), questions) &&
        answersOk &&
        new Set(answerKeys).size === answerKeys.length
      );
    },
  },
  visitAfter: {
    method: "POST" as const,
    path: "/api/visit/after" as const,
    request: visitAfterRequest,
    response: visitAfterResponse,
    idsHold: () => true,
  },
  mindTurn: {
    method: "POST" as const,
    path: "/api/mind/turn" as const,
    request: mindTurnRequest,
    response: mindTurnResponse,
    idsHold: () => true,
  },
  mindPatterns: {
    method: "POST" as const,
    path: "/api/mind/patterns" as const,
    request: mindPatternsRequest,
    response: mindPatternsResponse,
    idsHold: (
      request: z.infer<typeof mindPatternsRequest>,
      response: z.infer<typeof mindPatternsResponse>,
    ) => {
      const allowed = idSet(request.checkIns);
      return response.observations.every((observation) => idsAreSubset(observation.checkInIds, allowed));
    },
  },
  therapyPrepare: {
    method: "POST" as const,
    path: "/api/therapy/prepare" as const,
    request: therapyPrepareRequest,
    response: therapyPrepareResponse,
    idsHold: (
      request: z.infer<typeof therapyPrepareRequest>,
      response: z.infer<typeof therapyPrepareResponse>,
    ) => {
      const ids = [
        ...response.bringUp.map((item) => item.id),
        ...response.sinceLastSession.map((item) => item.id),
        ...response.tried.map((item) => item.id),
      ];
      return idsAreSubset(ids, new Set(request.itemIds));
    },
  },
  sessionCheck: {
    method: "POST" as const,
    path: "/api/session/check" as const,
    request: sessionCheckRequest,
    response: sessionCheckResponse,
    idsHold: (
      request: z.infer<typeof sessionCheckRequest>,
      response: z.infer<typeof sessionCheckResponse>,
    ) => sameIdSet(response.topics.map((topic) => topic.id), request.topics.map((topic) => topic.id)),
  },
  sessionAfter: {
    method: "POST" as const,
    path: "/api/session/after" as const,
    request: sessionAfterRequest,
    response: sessionAfterResponse,
    idsHold: (
      request: z.infer<typeof sessionAfterRequest>,
      response: z.infer<typeof sessionAfterResponse>,
    ) => idsAreSubset(response.topicsNotReached.map((topic) => topic.id), idSet(request.topics)),
  },
  safetyScreen: {
    method: "POST" as const,
    path: "/api/safety/screen" as const,
    request: safetyScreenRequest,
    response: safetyScreenResponse,
    idsHold: () => true,
  },
  researchLookup: {
    method: "POST" as const,
    path: "/api/research/lookup" as const,
    request: researchLookupRequest,
    response: researchLookupResponse,
    idsHold: () => true,
  },
  voice: {
    method: "POST" as const,
    path: "/api/voice" as const,
    request: voiceRequest,
    response: voiceResponse,
    idsHold: () => true,
  },
};

export type TaskName = keyof typeof tasks;
export type TaskRequestOf<N extends TaskName> = z.infer<(typeof tasks)[N]["request"]>;
export type TaskResponseOf<N extends TaskName> = z.infer<(typeof tasks)[N]["response"]>;

export { briefItemSchema, tellEntrySchema };
