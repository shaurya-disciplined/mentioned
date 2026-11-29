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
  echoedInstruction,
  claimsSafe,
  clashSentence,
  foldText,
  looseFold,
  quoteInSegments,
  textHas,
  thinSpeech,
} from "./ground";
import { recentVisitFacts } from "./prompts";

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

function prepareItems(request: TaskRequestOf<"visitPrepare">, raw: unknown): TaskResponseOf<"visitPrepare"> | null {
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

/** Returns a retry prompt explaining any shortfall in recent symptom/report cards. */
export function visitPrepareShortfallNote(request: TaskRequestOf<"visitPrepare">, raw: unknown): string | null {
  const recent = recentVisitFacts(request.history);
  const required = Math.min(recent.length, new Set(request.itemIds).size);
  if (required === 0) return null;
  const parsed = prepareItems(request, raw);
  if (!parsed) return null;
  const got = parsed.items.filter(
    (item) => item.kind === "since_last_visit" || item.kind === "say_first",
  ).length;
  if (got >= required) return null;
  const list = recent
    .map((fact, index) => `${index + 1}. ${fact.kind} (${fact.at}): ${JSON.stringify(fact.title)}`)
    .join("; ");
  return `Your previous reply returned only ${got} since_last_visit or say_first card(s), which is short of the ${required} required. Write one separate since_last_visit or say_first card for each of these facts logged since the last visit (use given itemIds, do not skip or merge): ${list}.`;
}

function prepare(request: TaskRequestOf<"visitPrepare">, raw: unknown): TaskResponseOf<"visitPrepare"> | null {
  const fitted = prepareItems(request, raw);
  if (!fitted) return null;
  const required = Math.min(recentVisitFacts(request.history).length, new Set(request.itemIds).size);
  if (required > 0) {
    const recentCount = fitted.items.filter(
      (item) => item.kind === "since_last_visit" || item.kind === "say_first",
    ).length;
    if (recentCount < required) return null;
  }
  return fitted;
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
const NON_BREAK_ABBR = new Set([
  "dr",
  "mr",
  "mrs",
  "ms",
  "prof",
  "tab",
  "cap",
  "syp",
  "inj",
  "sr",
  "jr",
  "vs",
  "etc",
  "approx",
  "no",
  "ref",
  "st",
]);

function unwrapQuote(value: string): string {
  return value
    .trim()
    .replace(/^["'“”‘’]+/u, "")
    .replace(/["'“”‘’]+$/u, "")
    .trim();
}

function isAbbreviationBeforeDot(text: string, dotIndex: number): boolean {
  const before = text.slice(0, dotIndex);
  const match = /([A-Za-z.]+)$/.exec(before);
  if (!match) return false;
  const token = match[1]!.toLowerCase();
  if (token.length === 1) return true;
  if (/^(?:[a-z]\.)+[a-z]$/.test(token)) return true;
  return NON_BREAK_ABBR.has(token.replace(/\.+$/, ""));
}

/** Splits transcript or quote text into sentences without breaking common abbreviations or decimals. */
export function splitTranscriptSentences(raw: string): string[] {
  const text = unwrapQuote(raw).replace(/\s+/g, " ").trim();
  if (!text) return [];
  const parts: string[] = [];
  let start = 0;
  const boundary = /([?？؟।!.])\s+/gu;
  for (const match of text.matchAll(boundary)) {
    const idx = match.index ?? 0;
    const punct = match[1]!;
    if (punct === "." && isAbbreviationBeforeDot(text, idx)) continue;
    const end = idx + punct.length;
    const slice = text.slice(start, end).trim();
    if (slice) parts.push(slice);
    start = idx + match[0].length;
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  return parts.length > 0 ? parts : [text];
}

function stripConversationalLead(sentence: string): string {
  return unwrapQuote(sentence)
    .replace(
      /^(?:(?:doctor|patient|d|p)\s*:\s*|(?:okay|ok|alright|so|well|and|acha|accha|achha|haan|ha|ji|theek hai|thik hai|dekho|dekhiye|batao|bataiye|suno|suniye)[,:\s]+)+/iu,
      "",
    )
    .trim();
}

function hasEnglishInstructionCue(text: string): boolean {
  return /\b(?:take|start|continue|stop|avoid|repeat|keep|come\s+back|follow\s+up|apply|use|check|get|drink|eat|walk|reduce|limit|increase|don'?t\s+take|do\s+not\s+take|i\s+am\s+writing|i['’]?m\s+writing|i\s+am\s+prescribing|i['’]?ll\s+prescribe|we\s+will\s+keep|we['’]?ll\s+keep|let['’]?s\s+start|you\s+can\s+take|you\s+should\s+take|you\s+need\s+to)\b/iu.test(
    text,
  );
}

function hasHinglishInstructionCue(text: string): boolean {
  return /\b(?:lijiye|le\s+lijiye|lenge|kijiye|kar\s+dijiye|rakhiye|chalu\s+rakhiye|band\s+kijiye|band\s+karo|band\s+kar\s+do|shuru\s+kijiye|shuru\s+karo|jaari\s+rakhiye|khaiye|lagaiye|aaiye|lena\s+hai|leni\s+hai|lena\s+hoga|chalu\s+karo)\b/iu.test(
    text,
  );
}

function hasHindiInstructionCue(text: string): boolean {
  return /(?:लीजिए|ले\s*लीजिए|लें|करें|करो|कीजिए|रखिए|रखना|रखें|खाइए|लगाइए|बंद\s+कर\s+दीजिए|बंद\s+कीजिए|शुरू\s+कीजिए|शुरू\s+करें|जारी\s+रखिए|आइए|आना)/u.test(
    text,
  );
}

export function sentenceIsQuestion(sentence: string): boolean {
  const text = unwrapQuote(sentence);
  if (!text) return false;
  if (QUESTION_END.test(text) || /[?？؟]$/u.test(text)) return true;

  const body = stripConversationalLead(text);
  const core = body.replace(/[.।!]+$/u, "").trim();
  if (!core) return false;

  // English auxiliary-subject inversion & Wh-questions (even when STT uses a full stop)
  if (/^(?:are|were|have|had|do|did|does)\s+(?:you|u|they|we)\b/iu.test(core)) return true;
  if (/^(?:can|could|will|would)\s+(?:you|u)\b/iu.test(core)) return true;
  if (/^(?:should)\s+(?:we|i)\b/iu.test(core)) return true;
  if (/^(?:should)\s+(?:you|u)\b/iu.test(core) && !/,/.test(core) && !hasEnglishInstructionCue(core)) {
    return true;
  }
  if (/^(?:is|was)\s+(?:it|there|this|that)\b/iu.test(core) && !hasEnglishInstructionCue(core)) return true;
  if (
    /^(?:what|when|where|why|how|which|who)(?:\s+(?:long|often|many|much|old|far))?\s+(?:do|did|does|are|is|was|were|have|had|can|could|will|would|should)\b/iu.test(
      core,
    )
  ) {
    return true;
  }
  if (/^(?:any|still\s+taking|taking\s+any)\b/iu.test(core) && !/,/.test(core) && !hasEnglishInstructionCue(core)) {
    return true;
  }
  if (/,\s*(?:right|isn'?t\s+it|aren'?t\s+you|haven'?t\s+you|don'?t\s+you|did\s+you|didn'?t\s+you)$/iu.test(core)) {
    return true;
  }

  // Hindi (Devanagari) questions written with a danda or full stop
  const hindiImperative = hasHindiInstructionCue(core);
  const hindiCore = core.replace(/\s+(?:या\s+नहीं?|कि\s+नहीं?)$/u, "").trim();
  if (/^क्या(?:\s|$)/u.test(hindiCore) && !hindiImperative) return true;
  if (/(?:^|\s)क्या$/u.test(hindiCore)) return true;
  if (/\s+(?:या\s+नहीं?|कि\s+नहीं?)$/u.test(core) && !hindiImperative) return true;
  if (/,\s*(?:ना|है\s+ना)$/u.test(core)) return true;
  if (/^(?:कब\s+से|कौन\s+सी|कौन\s+सा)\b/u.test(hindiCore) && !hindiImperative) return true;
  if (
    /(?:ले\s+रहे\s+हैं|ले\s+रही\s+हैं|ले\s+रहे\s+हो|ले\s+रही\s+हो|खा\s+रहे\s+हैं|खा\s+रही\s+हैं|खा\s+रहे\s+हो|लेते\s+हैं|लेती\s+हैं|लेते\s+हो|कर\s+रहे\s+हैं|कर\s+रहे\s+हो|चल\s+रही\s+है|चल\s+रहा\s+है)$/u.test(
      hindiCore,
    ) &&
    !hindiImperative
  ) {
    return true;
  }

  // Hinglish questions written with a full stop
  const hinglishImperative = hasHinglishInstructionCue(core) || hasEnglishInstructionCue(core);
  const hinglishCore = core.replace(/\s+(?:ya\s+nahi(?:n)?|ki\s+nahi(?:n)?)$/iu, "").trim();
  if (/^kya\b/iu.test(hinglishCore) && !hinglishImperative) return true;
  if (/(?:^|\s)kya$/iu.test(hinglishCore)) return true;
  if (/\s+(?:ya\s+nahi(?:n)?|ki\s+nahi(?:n)?)$/iu.test(core) && !hinglishImperative) return true;
  if (/,\s*(?:na|hai\s+na|haina)$/iu.test(core)) return true;
  if (/^(?:kab\s+se|kitne\s+din\s+se|kaun\s+si|kaun\s+sa)\b/iu.test(hinglishCore) && !hinglishImperative) return true;
  if (
    /\b(?:le\s+rahe|le\s+rahi|kha\s+rahe|kha\s+rahi|kar\s+rahe|kar\s+rahi|lete|leti|khate|khati|chal\s+rahi|chal\s+raha)\s+(?:hain|ho|hai)$/iu.test(
      hinglishCore,
    ) &&
    !hinglishImperative
  ) {
    return true;
  }

  return false;
}

/** True when the quote is itself a question, including Hindi and Hinglish punctuation. */
export function quoteIsQuestion(quote: string): boolean {
  const parts = splitTranscriptSentences(quote);
  if (parts.length === 0) return false;
  return parts.every(sentenceIsQuestion);
}

/** Coalesce consecutive same-speaker non-patient segments so broken sentences are judged whole. */
function coalesceNonPatientTurns(segments: readonly { speaker: string; text: string }[]): { text: string }[] {
  const turns: { text: string }[] = [];
  let prevSpeaker: string | null = null;
  for (const segment of segments) {
    const trimmed = segment.text.trim();
    if (segment.speaker === "patient") {
      prevSpeaker = "patient";
      continue;
    }
    if (!trimmed) continue;
    if (prevSpeaker === segment.speaker && turns.length > 0) {
      const last = turns[turns.length - 1]!;
      last.text = `${last.text} ${trimmed}`;
    } else {
      turns.push({ text: trimmed });
    }
    prevSpeaker = segment.speaker;
  }
  return turns;
}

function quoteGroundedInDoctorStatement(
  turns: readonly { text: string }[],
  quote: string,
  medicineName?: string,
): boolean {
  if (quoteIsQuestion(quote)) return false;
  const needle = looseFold(quote);
  if (needle.length === 0) return false;

  for (const turn of turns) {
    if (!looseFold(turn.text).includes(needle)) continue;
    const sentences = splitTranscriptSentences(turn.text);

    // 1. Single sentence containing the quote must not be a question.
    for (const sentence of sentences) {
      if (looseFold(sentence).includes(needle) && !sentenceIsQuestion(sentence)) {
        return true;
      }
    }

    // 2. If the quote spans multiple sentences in the same segment, require at least one
    // non-question sentence inside a minimal spanning window (and containing the medicine if named).
    for (let start = 0; start < sentences.length; start += 1) {
      for (let end = start + 1; end < sentences.length; end += 1) {
        const prefix = sentences.slice(start, end).join(" ");
        if (looseFold(prefix).includes(needle)) break;
        const span = sentences.slice(start, end + 1);
        const joined = span.join(" ");
        if (!looseFold(joined).includes(needle)) continue;
        const inner = sentences.slice(start + 1, end + 1).join(" ");
        if (looseFold(inner).includes(needle)) break;
        const nonQuestion = span.filter((sentence) => !sentenceIsQuestion(sentence));
        if (nonQuestion.length === 0) break;
        if (medicineName && textHas(joined, medicineName)) {
          if (nonQuestion.some((sentence) => textHas(sentence, medicineName))) return true;
        } else {
          return true;
        }
        break;
      }
    }
  }
  return false;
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
  const nonPatientTurns = coalesceNonPatientTurns(request.transcript.segments);
  const doctorCorpus = nonPatientTurns.map((turn) => turn.text).join("\n");
  const heardPrescriptions = [];
  for (const item of record.heardPrescriptions) {
    const medicine = row(item);
    const name = clipped(medicine?.name, TITLE_MAX_CHARS);
    const quote = clipped(medicine?.quote, QUOTE_MAX_CHARS);
    if (!name || !quote || echoedInstruction(name) || echoedInstruction(quote)) continue;
    if (!quoteGroundedInDoctorStatement(nonPatientTurns, quote, name) || !textHas(doctorCorpus, name)) continue;
    const doseAsSaid = grounded(doctorCorpus, medicine?.doseAsSaid, SHORT_TEXT_MAX_CHARS);
    const timingAsSaid = grounded(doctorCorpus, medicine?.timingAsSaid, SHORT_TEXT_MAX_CHARS);
    heardPrescriptions.push({
      name,
      quote,
      ...(doseAsSaid ? { doseAsSaid } : {}),
      ...(timingAsSaid ? { timingAsSaid } : {}),
    });
  }
  const heardInstructions = record.heardInstructions.flatMap((item) => {
    const heard = heardQuote(nonPatientTurns, item);
    return heard && quoteGroundedInDoctorStatement(nonPatientTurns, heard.quote) ? [heard] : [];
  });
  const follow = row(record.followUp);
  const whenAsSaid = clipped(follow?.whenAsSaid, SHORT_TEXT_MAX_CHARS);
  const followQuote = clipped(follow?.quote, QUOTE_MAX_CHARS);
  const followUp =
    whenAsSaid &&
    followQuote &&
    quoteGroundedInDoctorStatement(nonPatientTurns, followQuote) &&
    textHas(doctorCorpus, whenAsSaid) &&
    !echoedInstruction(whenAsSaid) &&
    !echoedInstruction(followQuote)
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
