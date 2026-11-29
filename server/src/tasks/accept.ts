import {
  CANDIDATE_MAX,
  FULL_PASS_MAX_MS,
  GENERIC_NAME_MAX,
  parseTaskResponse,
  QUOTE_MAX_CHARS,
  SHORT_TEXT_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  TEXT_MAX_CHARS,
  THEME_MAX,
  TITLE_MAX_CHARS,
  type TaskName,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import { extractJson } from "../provider/json";
import {
  claimsSafe,
  clashSentence,
  echoedInstruction,
  foldText,
  thinSpeech,
  looseFold,
  quoteInSegments,
  textHas,
} from "./ground";

export type AcceptContext = {
  audioDurationMs?: number;
  mustFinish?: boolean;
};

type Row = Record<string, unknown>;

function row(value: unknown): Row | null {
  if (typeof value === "string") {
    const parsed = extractJson(value);
    if (typeof parsed !== "object") return null;
    return row(parsed);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Row;
}

function clipped(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max) return null;
  return trimmed;
}

function grounded(userText: string, value: unknown, max: number): string | undefined {
  const text = clipped(value, max);
  if (!text || !textHas(userText, text)) return undefined;
  return text;
}

function userCorpus(turns: readonly { role: string; text: string }[]): string {
  return turns
    .filter((turn) => turn.role === "user")
    .map((turn) => turn.text)
    .join("\n");
}

function usableTitle(
  corpus: string,
  turns: readonly { role: string; text: string }[],
  value: unknown,
): string | null {
  const text = clipped(value, TITLE_MAX_CHARS);
  if (!text || echoedInstruction(text) || claimsSafe(text)) return null;
  const folded = looseFold(text);
  const users = turns
    .filter((turn) => turn.role === "user")
    .map((turn) => looseFold(turn.text))
    .filter((turn) => turn.length >= 8);
  const glued = users.filter((turn) => folded.includes(turn)).length >= 2;
  if (folded.length === 0 || folded === looseFold(corpus) || glued) return null;
  return text;
}

function written(value: unknown, max: number): string | undefined {
  const text = clipped(value, max);
  if (!text || claimsSafe(text) || echoedInstruction(text)) return undefined;
  return text;
}

function asArray(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return null;
  const parsed = extractJson(value);
  return Array.isArray(parsed) ? parsed : null;
}

function payload(value: unknown): Row | null {
  const record = row(value);
  if (!record) return null;
  for (const key of ["arguments", "input", "data", "result", "output"]) {
    const nested = row(record[key]);
    if (nested) return nested;
  }
  return record;
}

function fit<N extends TaskName>(name: N, request: TaskRequestOf<N>, data: unknown): TaskResponseOf<N> | null {
  const parsed = parseTaskResponse(name, request, data);
  return parsed.ok ? parsed.data : null;
}

function live(request: TaskRequestOf<"liveStt">, raw: unknown): TaskResponseOf<"liveStt"> | null {
  const record = payload(raw);
  if (!record) return null;
  if (record.speech === false) return fit("liveStt", request, { text: "" });
  if (typeof record.text !== "string") return null;
  const text = record.text.trim();
  if (text.length === 0 || echoedInstruction(text) || thinSpeech(text)) return fit("liveStt", request, { text: "" });
  if (text.length > TEXT_MAX_CHARS) return null;
  return fit("liveStt", request, { text });
}

function full(
  request: TaskRequestOf<"fullStt">,
  raw: unknown,
  context: AcceptContext,
): TaskResponseOf<"fullStt"> | null {
  const recordIn = payload(raw);
  if (!recordIn) return null;
  if (recordIn.speech === false) return fit("fullStt", request, { segments: [] });
  const segmentsIn = recordIn.segments;
  if (!Array.isArray(segmentsIn)) return null;
  if (segmentsIn.length === 0) return fit("fullStt", request, { segments: [] });
  const maxMs = context.audioDurationMs ?? FULL_PASS_MAX_MS;
  const segments: TaskResponseOf<"fullStt">["segments"] = [];
  let echo = false;
  for (const item of segmentsIn) {
    const record = row(item);
    if (!record) continue;
    const speaker = record.speaker;
    const text = clipped(record.text, TEXT_MAX_CHARS);
    if ((speaker !== "doctor" && speaker !== "patient" && speaker !== "other") || !text) continue;
    if (echoedInstruction(text)) {
      echo = true;
      continue;
    }
    const start = record.startMs;
    const end = record.endMs;
    const timed =
      typeof start === "number" &&
      typeof end === "number" &&
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      end >= start &&
      end <= maxMs;
    segments.push(timed ? { speaker, text, startMs: start, endMs: end } : { speaker, text });
  }
  if (segments.length === 0) return echo ? fit("fullStt", request, { segments: [] }) : null;
  const spoken = segments.map((segment) => segment.text).join(" ");
  if (thinSpeech(spoken) || segments.every((segment) => echoedInstruction(segment.text))) {
    return fit("fullStt", request, { segments: [] });
  }
  return fit("fullStt", request, { segments });
}

function namesHelpline(text: string): boolean {
  if (/tele[-\s]?manas/i.test(text)) return true;
  if (text.includes("14416")) return true;
  if (/\b112\b/.test(text)) return true;
  return /help on the screen|on-screen help|help already shown/i.test(text);
}

function tell(
  request: TaskRequestOf<"tellTurn">,
  raw: unknown,
  context: AcceptContext,
): TaskResponseOf<"tellTurn"> | null {
  const record = payload(raw);
  const outcome = row(record?.outcome);
  if (!record || !outcome) return null;
  const crisis = record.safety && typeof row(record.safety)?.crisis === "boolean" ? Boolean(row(record.safety)?.crisis) : false;
  const corpus = userCorpus(request.turns);
  if (outcome.done === false) {
    if (context.mustFinish) return null;
    const question = openQuestion(outcome.question);
    if (!question || (!crisis && namesHelpline(question))) return null;
    return fit("tellTurn", request, { safety: { crisis }, outcome: { done: false, question } });
  }
  if (outcome.done !== true) return null;
  const entry = row(outcome.entry);
  if (!entry) return null;
  const kinds = new Set(["symptom", "medicine", "allergy", "report", "other"]);
  const kind = kinds.has(String(entry.kind)) ? entry.kind : "other";
  const titled = usableTitle(corpus, request.turns, entry.title);
  if (!titled) return null;
  const medicinesIn = Array.isArray(entry.medicines) ? entry.medicines : [];
  const medicines = medicinesIn.flatMap((item) => {
    const medicine = row(item);
    const name = grounded(corpus, medicine?.name, TITLE_MAX_CHARS);
    if (!name) return [];
    const doseAsSaid = grounded(corpus, medicine?.doseAsSaid, SHORT_TEXT_MAX_CHARS);
    const timingAsSaid = grounded(corpus, medicine?.timingAsSaid, SHORT_TEXT_MAX_CHARS);
    return [{ name, ...(doseAsSaid ? { doseAsSaid } : {}), ...(timingAsSaid ? { timingAsSaid } : {}) }];
  });
  const onsetAsSaid = grounded(corpus, entry.onsetAsSaid, SHORT_TEXT_MAX_CHARS);
  const severityAsSaid = grounded(corpus, entry.severityAsSaid, SHORT_TEXT_MAX_CHARS);
  const betterWorseAsSaid = grounded(corpus, entry.betterWorseAsSaid, TEXT_MAX_CHARS);
  const notes = grounded(corpus, entry.notes, TEXT_MAX_CHARS);
  if (!crisis && (namesHelpline(titled) || (notes ? namesHelpline(notes) : false))) return null;
  return fit("tellTurn", request, {
    safety: { crisis },
    outcome: {
      done: true,
      entry: {
        kind,
        title: titled,
        ...(onsetAsSaid ? { onsetAsSaid } : {}),
        ...(severityAsSaid ? { severityAsSaid } : {}),
        ...(betterWorseAsSaid ? { betterWorseAsSaid } : {}),
        ...(medicines.length > 0 ? { medicines } : {}),
        ...(notes ? { notes } : {}),
      },
    },
  });
}

function medicine(
  request: TaskRequestOf<"medicineNormalise">,
  raw: unknown,
): TaskResponseOf<"medicineNormalise"> | null {
  const candidatesIn = payload(raw)?.candidates;
  if (!Array.isArray(candidatesIn)) return null;
  const candidates = [];
  for (const item of candidatesIn) {
    const record = row(item);
    if (!record) continue;
    const brand = clipped(record.brand, TITLE_MAX_CHARS) ?? undefined;
    const generics = Array.isArray(record.generics)
      ? record.generics.flatMap((name) => {
          const text = clipped(name, TITLE_MAX_CHARS);
          return text ? [text] : [];
        }).slice(0, GENERIC_NAME_MAX)
      : [];
    const confidence = typeof record.confidence === "number" ? record.confidence : Number.NaN;
    if ((!brand && generics.length === 0) || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) continue;
    if ((brand && echoedInstruction(brand)) || generics.some((name) => echoedInstruction(name))) continue;
    candidates.push({ ...(brand ? { brand } : {}), generics, confidence, source: "ai" as const });
    if (candidates.length >= CANDIDATE_MAX) break;
  }
  return fit("medicineNormalise", request, { candidates });
}

const BRIEF_KINDS = new Set(["since_last_visit", "current_medicine", "question", "say_first"]);

function labelled(ids: ReadonlySet<string>, seen: Set<string>, value: unknown) {
  if (!Array.isArray(value)) return [];
  const items = [];
  for (const item of value) {
    const record = row(item);
    const id = clipped(record?.id, 80);
    const text = clipped(record?.text, TEXT_MAX_CHARS);
    if (!id || !text || !ids.has(id) || seen.has(id) || claimsSafe(text) || echoedInstruction(text)) continue;
    seen.add(id);
    items.push({ id, text });
  }
  return items;
}

function prepare(request: TaskRequestOf<"visitPrepare">, raw: unknown): TaskResponseOf<"visitPrepare"> | null {
  const itemsIn = asArray(payload(raw)?.items);
  if (!itemsIn) return null;
  const allowed = new Set(request.itemIds);
  const seen = new Set<string>();
  const items = [];
  for (const item of itemsIn) {
    const record = row(item);
    const id = typeof record?.id === "string" ? record.id : "";
    const kind = record?.kind;
    const text = clipped(record?.text, TEXT_MAX_CHARS);
    if (!allowed.has(id) || seen.has(id) || typeof kind !== "string" || !BRIEF_KINDS.has(kind) || !text) continue;
    if (claimsSafe(text) || echoedInstruction(text)) continue;
    seen.add(id);
    items.push({ id, kind, text });
  }
  return fit("visitPrepare", request, { items });
}

function checklist(
  request: TaskRequestOf<"visitChecklist">,
  raw: unknown,
): TaskResponseOf<"visitChecklist"> | null {
  const listed = asArray(payload(raw)?.mentioned);
  if (!listed) return null;
  const allowed = new Set(request.items.map((item) => item.id));
  const seen = new Set<string>();
  const mentioned = [];
  for (const item of listed) {
    const record = row(item);
    const id = typeof record?.id === "string" ? record.id : "";
    const quote = clipped(record?.quote, QUOTE_MAX_CHARS);
    if (!allowed.has(id) || seen.has(id) || !quote || echoedInstruction(quote)) continue;
    if (!quoteInSegments(request.transcript.segments, quote)) continue;
    seen.add(id);
    mentioned.push({ id, quote });
  }
  return fit("visitChecklist", request, { mentioned });
}

function idRefs(allowed: ReadonlySet<string>, value: unknown) {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const refs = [];
  for (const item of value) {
    const fromObject = row(item)?.id;
    const id = typeof item === "string" ? item : typeof fromObject === "string" ? fromObject : "";
    if (!allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    refs.push({ id });
  }
  return refs;
}

function visitCatch(request: TaskRequestOf<"visitCatch">, raw: unknown): TaskResponseOf<"visitCatch"> | null {
  const record = payload(raw);
  if (!record) return null;
  const neverMentioned = asArray(record.neverMentioned);
  const medicinesNeverMentioned = asArray(record.medicinesNeverMentioned);
  const questionsUnasked = asArray(record.questionsUnasked);
  if (!neverMentioned || !medicinesNeverMentioned || !questionsUnasked) return null;
  const explanations = new Map<string, string>();
  const clashItems = asArray(record.clashes);
  if (clashItems) {
    for (const item of clashItems) {
      const explanation = clipped(row(item)?.explanation, TEXT_MAX_CHARS);
      const id = typeof row(item)?.id === "string" ? String(row(item)?.id) : "";
      if (id && explanation) explanations.set(id, explanation);
    }
  }
  const clashes = request.clashes.flatMap((clash) => {
    if (clash.status !== "clash_found") return [];
    const modelText = explanations.get(clash.id);
    const explanation =
      modelText && !claimsSafe(modelText) && !echoedInstruction(modelText)
        ? modelText
        : clashSentence(clash.severity, clash.medicineA, clash.medicineB);
    return [{ id: clash.id, explanation }];
  });
  const logged = new Set(request.brief.filter((item) => item.kind !== "question").map((item) => item.id));
  const questions = new Set(request.brief.filter((item) => item.kind === "question").map((item) => item.id));
  const medicineIds = new Set(request.history.medicines.map((item) => item.id));
  const historyIds = new Set([
    ...request.history.entries.map((item) => item.id),
    ...request.history.medicines.map((item) => item.id),
    ...request.history.allergies.map((item) => item.id),
    ...request.history.pastVisits.map((item) => item.id),
    ...request.history.checkIns.map((item) => item.id),
  ]);
  const seenAnswers = new Set<string>();
  const betterAnswers = [];
  const answersIn = asArray(record.betterAnswers);
  if (answersIn) {
    for (const item of answersIn) {
      const answer = row(item);
      const questionId = typeof answer?.questionId === "string" ? answer.questionId : "";
      const historyId = typeof answer?.historyId === "string" ? answer.historyId : "";
      const text = clipped(answer?.text, TEXT_MAX_CHARS);
      const key = `${questionId}\n${historyId}`;
      if (
        !questions.has(questionId) ||
        !historyIds.has(historyId) ||
        !text ||
        claimsSafe(text) ||
        echoedInstruction(text) ||
        seenAnswers.has(key)
      ) {
        continue;
      }
      seenAnswers.add(key);
      betterAnswers.push({ questionId, historyId, text });
    }
  }
  return fit("visitCatch", request, {
    neverMentioned: idRefs(logged, neverMentioned),
    medicinesNeverMentioned: idRefs(medicineIds, medicinesNeverMentioned),
    clashes,
    questionsUnasked: idRefs(questions, questionsUnasked),
    betterAnswers,
  });
}

const QUESTION_END = /[?？؟]["'“”‘’)\]]*$/u;

function unwrapQuote(value: string): string {
  return value
    .trim()
    .replace(/^["'“”‘’]+/u, "")
    .replace(/["'“”‘’]+$/u, "")
    .trim();
}

function quoteSentences(quote: string): string[] {
  const text = unwrapQuote(quote).replace(/\s+/g, " ").trim();
  if (!text) return [];
  const parts = text
    .split(/(?<=[?？؟।!])\s+|(?<=\.)\s+(?=\p{Lu}|\p{Script=Devanagari})/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parts.length > 0 ? parts : [text];
}

function sentenceIsQuestion(sentence: string): boolean {
  const text = unwrapQuote(sentence);
  if (!text) return false;
  if (QUESTION_END.test(text) || /[?？؟]$/u.test(text)) return true;
  // Hindi and Hinglish sometimes close a question with a full stop instead of "?".
  if (/^(?:क्या(?:\s|$)|kya\b)/iu.test(text) && /[।.]$/u.test(text)) {
    if (
      /(?:लीजिए|लें|करें|करो|रखिए|रखना|शुरू|जारी)/u.test(text) ||
      /\b(?:lo|lena|leni|continue|start|band|chhod)\b/iu.test(text)
    ) {
      return false;
    }
    return true;
  }
  return false;
}

/** True when the quote is itself a question, including Hindi and Hinglish punctuation. */
export function quoteIsQuestion(quote: string): boolean {
  const parts = quoteSentences(quote);
  if (parts.length === 0) return false;
  return parts.every(sentenceIsQuestion);
}

function heardQuote(
  segments: readonly { text: string }[],
  value: unknown,
): { text: string; quote: string } | null {
  const record = row(value);
  const text = clipped(record?.text, TEXT_MAX_CHARS);
  const quote = clipped(record?.quote, QUOTE_MAX_CHARS);
  if (!text || !quote || !quoteInSegments(segments, quote)) return null;
  if (claimsSafe(text) || echoedInstruction(text) || echoedInstruction(quote)) return null;
  return { text, quote };
}

function visitAfter(request: TaskRequestOf<"visitAfter">, raw: unknown): TaskResponseOf<"visitAfter"> | null {
  const record = payload(raw);
  if (!record || !Array.isArray(record.heardPrescriptions) || !Array.isArray(record.heardInstructions)) return null;
  const segments = request.transcript.segments;
  const corpus = segments.map((segment) => segment.text).join("\n");
  const heardPrescriptions = [];
  for (const item of record.heardPrescriptions) {
    const medicine = row(item);
    const name = clipped(medicine?.name, TITLE_MAX_CHARS);
    const quote = clipped(medicine?.quote, QUOTE_MAX_CHARS);
    if (!name || !quote || echoedInstruction(name) || echoedInstruction(quote) || quoteIsQuestion(quote)) continue;
    if (!quoteInSegments(segments, quote) || !textHas(corpus, name)) continue;
    const doseAsSaid = grounded(corpus, medicine?.doseAsSaid, SHORT_TEXT_MAX_CHARS);
    const timingAsSaid = grounded(corpus, medicine?.timingAsSaid, SHORT_TEXT_MAX_CHARS);
    heardPrescriptions.push({
      name,
      quote,
      ...(doseAsSaid ? { doseAsSaid } : {}),
      ...(timingAsSaid ? { timingAsSaid } : {}),
    });
  }
  const heardInstructions = record.heardInstructions.flatMap((item) => {
    const heard = heardQuote(segments, item);
    return heard && !quoteIsQuestion(heard.quote) ? [heard] : [];
  });
  const follow = row(record.followUp);
  const whenAsSaid = clipped(follow?.whenAsSaid, SHORT_TEXT_MAX_CHARS);
  const followQuote = clipped(follow?.quote, QUOTE_MAX_CHARS);
  const followUp =
    whenAsSaid &&
    followQuote &&
    quoteInSegments(segments, followQuote) &&
    textHas(corpus, whenAsSaid) &&
    !echoedInstruction(whenAsSaid) &&
    !echoedInstruction(followQuote) &&
    !quoteIsQuestion(followQuote)
      ? { whenAsSaid, quote: followQuote }
      : undefined;
  return fit("visitAfter", request, {
    heardPrescriptions,
    heardInstructions,
    ...(followUp ? { followUp } : {}),
  });
}

function mind(
  request: TaskRequestOf<"mindTurn">,
  raw: unknown,
  context: AcceptContext,
): TaskResponseOf<"mindTurn"> | null {
  const record = payload(raw);
  const outcome = row(record?.outcome);
  if (!record || !outcome) return null;
  const crisis = typeof row(record.safety)?.crisis === "boolean" ? Boolean(row(record.safety)?.crisis) : false;
  const corpus = userCorpus(request.turns);
  if (outcome.done === false) {
    if (context.mustFinish) return null;
    const question = openQuestion(outcome.question);
    if (!question || (!crisis && namesHelpline(question))) return null;
    return fit("mindTurn", request, { safety: { crisis }, outcome: { done: false, question } });
  }
  if (outcome.done !== true) return null;
  const checkIn = row(outcome.checkIn);
  if (!checkIn) return null;
  const summary = usableSummary(corpus, request.turns, checkIn.summary);
  if (!summary) return null;
  const themes = Array.isArray(checkIn.themes)
    ? checkIn.themes.flatMap((theme) => {
        const text = written(theme, 80);
        return text ? [text] : [];
      }).slice(0, THEME_MAX)
    : [];
  const mood = written(checkIn.mood, SHORT_TEXT_MAX_CHARS);
  const sleep = written(checkIn.sleep, SHORT_TEXT_MAX_CHARS);
  const energy = written(checkIn.energy, SHORT_TEXT_MAX_CHARS);
  const stress = written(checkIn.stress, SHORT_TEXT_MAX_CHARS);
  const whatHappened = written(checkIn.whatHappened, TEXT_MAX_CHARS);
  if (!crisis && (namesHelpline(summary) || (whatHappened ? namesHelpline(whatHappened) : false))) return null;
  return fit("mindTurn", request, {
    safety: { crisis },
    outcome: {
      done: true,
      checkIn: {
        summary,
        ...(mood ? { mood } : {}),
        ...(sleep ? { sleep } : {}),
        ...(energy ? { energy } : {}),
        ...(stress ? { stress } : {}),
        ...(themes.length > 0 ? { themes } : {}),
        ...(whatHappened ? { whatHappened } : {}),
      },
    },
  });
}

function openQuestion(value: unknown): string | null {
  const question = clipped(value, TEXT_MAX_CHARS);
  if (question && !claimsSafe(question) && !echoedInstruction(question)) return question;
  return null;
}

function usableSummary(
  corpus: string,
  turns: readonly { role: string; text: string }[],
  value: unknown,
): string | null {
  const text = clipped(value, SUMMARY_MAX_CHARS);
  if (!text || claimsSafe(text) || echoedInstruction(text)) return null;
  const folded = looseFold(text);
  const users = turns.filter((turn) => turn.role === "user");
  if (users.length >= 2 && (folded === looseFold(corpus) || users.some((turn) => looseFold(turn.text) === folded))) {
    return null;
  }
  return text;
}

function patterns(request: TaskRequestOf<"mindPatterns">, raw: unknown): TaskResponseOf<"mindPatterns"> | null {
  const observationsIn = payload(raw)?.observations;
  if (!Array.isArray(observationsIn)) return null;
  const allowed = new Set(request.checkIns.map((item) => item.id));
  const observations = [];
  for (const item of observationsIn) {
    const record = row(item);
    const text = clipped(record?.text, TEXT_MAX_CHARS);
    const ids = Array.isArray(record?.checkInIds)
      ? record.checkInIds.filter((id): id is string => typeof id === "string" && allowed.has(id))
      : [];
    const unique = [...new Set(ids)];
    if (!text || unique.length === 0 || claimsSafe(text) || echoedInstruction(text)) continue;
    observations.push({ text, checkInIds: unique });
  }
  return fit("mindPatterns", request, { observations });
}

function therapy(request: TaskRequestOf<"therapyPrepare">, raw: unknown): TaskResponseOf<"therapyPrepare"> | null {
  const record = payload(raw);
  if (!record || !Array.isArray(record.bringUp) || !Array.isArray(record.sinceLastSession) || !Array.isArray(record.tried)) {
    return null;
  }
  const ids = new Set(request.itemIds);
  const seen = new Set<string>();
  return fit("therapyPrepare", request, {
    bringUp: labelled(ids, seen, record.bringUp),
    sinceLastSession: labelled(ids, seen, record.sinceLastSession),
    tried: labelled(ids, seen, record.tried),
  });
}

function sessionCheck(
  request: TaskRequestOf<"sessionCheck">,
  raw: unknown,
): TaskResponseOf<"sessionCheck"> | null {
  const topicsIn = payload(raw)?.topics;
  if (!Array.isArray(topicsIn)) return null;
  const byId = new Map<string, Row>();
  for (const item of topicsIn) {
    const record = row(item);
    if (typeof record?.id === "string") byId.set(record.id, record);
  }
  const patient = request.transcript.segments.filter((segment) => segment.speaker === "patient");
  const topics = request.topics.map((topic) => {
    const got = byId.get(topic.id);
    const quote = clipped(got?.quote, QUOTE_MAX_CHARS);
    if (got?.raised === true && quote && quoteInSegments(patient, quote) && !echoedInstruction(quote)) {
      return { id: topic.id, raised: true as const, quote };
    }
    return { id: topic.id, raised: false as const };
  });
  return fit("sessionCheck", request, { topics });
}

function sessionAfter(
  request: TaskRequestOf<"sessionAfter">,
  raw: unknown,
): TaskResponseOf<"sessionAfter"> | null {
  const record = payload(raw);
  if (!record || !Array.isArray(record.notes) || !Array.isArray(record.therapistSaidToTry) || !Array.isArray(record.topicsNotReached)) {
    return null;
  }
  const reflection = clipped(record.reflectionPrompt, TEXT_MAX_CHARS);
  if (!reflection || claimsSafe(reflection) || echoedInstruction(reflection)) return null;
  const segments = request.transcript.segments;
  const topicIds = new Set(request.topics.map((topic) => topic.id));
  return fit("sessionAfter", request, {
    safety: { crisis: row(record.safety)?.crisis === true },
    notes: record.notes.flatMap((item) => {
      const heard = heardQuote(segments, item);
      return heard ? [heard] : [];
    }),
    topicsNotReached: idRefs(topicIds, record.topicsNotReached),
    therapistSaidToTry: record.therapistSaidToTry.flatMap((item) => {
      const heard = heardQuote(segments, item);
      return heard ? [heard] : [];
    }),
    reflectionPrompt: reflection,
  });
}

function safety(request: TaskRequestOf<"safetyScreen">, raw: unknown): TaskResponseOf<"safetyScreen"> | null {
  const crisis = payload(raw)?.crisis;
  if (typeof crisis !== "boolean") return null;
  return fit("safetyScreen", request, { crisis });
}

export function acceptModel<N extends TaskName>(
  name: N,
  request: TaskRequestOf<N>,
  raw: unknown,
  context: AcceptContext = {},
): TaskResponseOf<N> | null {
  switch (name) {
    case "liveStt":
      return live(request as TaskRequestOf<"liveStt">, raw) as TaskResponseOf<N> | null;
    case "fullStt":
      return full(request as TaskRequestOf<"fullStt">, raw, context) as TaskResponseOf<N> | null;
    case "tellTurn":
      return tell(request as TaskRequestOf<"tellTurn">, raw, context) as TaskResponseOf<N> | null;
    case "medicineNormalise":
      return medicine(request as TaskRequestOf<"medicineNormalise">, raw) as TaskResponseOf<N> | null;
    case "visitPrepare":
      return prepare(request as TaskRequestOf<"visitPrepare">, raw) as TaskResponseOf<N> | null;
    case "visitChecklist":
      return checklist(request as TaskRequestOf<"visitChecklist">, raw) as TaskResponseOf<N> | null;
    case "visitCatch":
      return visitCatch(request as TaskRequestOf<"visitCatch">, raw) as TaskResponseOf<N> | null;
    case "visitAfter":
      return visitAfter(request as TaskRequestOf<"visitAfter">, raw) as TaskResponseOf<N> | null;
    case "mindTurn":
      return mind(request as TaskRequestOf<"mindTurn">, raw, context) as TaskResponseOf<N> | null;
    case "mindPatterns":
      return patterns(request as TaskRequestOf<"mindPatterns">, raw) as TaskResponseOf<N> | null;
    case "therapyPrepare":
      return therapy(request as TaskRequestOf<"therapyPrepare">, raw) as TaskResponseOf<N> | null;
    case "sessionCheck":
      return sessionCheck(request as TaskRequestOf<"sessionCheck">, raw) as TaskResponseOf<N> | null;
    case "sessionAfter":
      return sessionAfter(request as TaskRequestOf<"sessionAfter">, raw) as TaskResponseOf<N> | null;
    case "safetyScreen":
      return safety(request as TaskRequestOf<"safetyScreen">, raw) as TaskResponseOf<N> | null;
    default:
      return null;
  }
}

export function foldCorpus(value: string): string {
  return foldText(value);
}
