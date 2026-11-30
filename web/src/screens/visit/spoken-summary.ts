import type { BriefItem, Language } from "@mentioned/core/store";
import type { ReconciledCatchReport } from "./logic";

/** Soft cap for one spoken summary (about 30 seconds of speech). */
export const SPOKEN_MAX_CHARS = 600;
const ITEM_MAX_CHARS = 110;
const BRIEF_SECTION_MAX_ITEMS = 4;

type Words = {
  and: string;
  catchOpen: string;
  clash: (a: string, b: string) => string;
  never: (list: string) => string;
  meds: (list: string) => string;
  unasked: (list: string) => string;
  catchEmpty: string;
  catchNoSpeech: string;
  catchPartial: string;
  rest: string;
  briefOpen: string;
  briefFirst: (list: string) => string;
  briefChanged: (list: string) => string;
  briefMeds: (list: string) => string;
  briefAsk: (list: string) => string;
  briefEmpty: string;
};

const WORDS: Record<Language, Words> = {
  en: {
    and: "and",
    catchOpen: "Before you leave.",
    clash: (a, b) => `${a} and ${b} may clash. Ask your doctor.`,
    never: (list) => `You logged these but they did not come up: ${list}. Ask your doctor.`,
    meds: (list) => `Medicines not mentioned: ${list}. Ask your doctor.`,
    unasked: (list) => `Questions still unasked: ${list}.`,
    catchEmpty:
      "I found no medicine clash, and nothing left unmentioned or unasked. Your doctor's judgement always comes first.",
    catchNoSpeech: "No speech was heard in this visit, so nothing was checked. Please read the screen.",
    catchPartial: "Part of the recording could not be checked, so please read the screen.",
    rest: "The rest is on screen.",
    briefOpen: "Your visit brief.",
    briefFirst: (list) => `Say first: ${list}.`,
    briefChanged: (list) => `Since your last visit: ${list}.`,
    briefMeds: (list) => `Current medicines: ${list}.`,
    briefAsk: (list) => `Questions to ask: ${list}.`,
    briefEmpty: "Your brief is empty. Add what you want to tell the doctor on screen.",
  },
  hi: {
    and: "और",
    catchOpen: "जाने से पहले।",
    clash: (a, b) => `${a} और ${b} साथ में लेने पर आपस में असर कर सकती हैं। अपने डॉक्टर से पूछिए।`,
    never: (list) => `आपने ये दर्ज किया था, पर बात नहीं हुई: ${list}। अपने डॉक्टर से पूछिए।`,
    meds: (list) => `इन दवाइयों का ज़िक्र नहीं हुआ: ${list}। अपने डॉक्टर से पूछिए।`,
    unasked: (list) => `ये सवाल अभी पूछे नहीं गए: ${list}।`,
    catchEmpty:
      "कोई दवा का टकराव नहीं मिला, और कुछ भी बिना ज़िक्र या बिना पूछे नहीं छूटा। डॉक्टर की राय सबसे ऊपर है।",
    catchNoSpeech: "इस विज़िट में कोई आवाज़ सुनाई नहीं दी, इसलिए कुछ जाँचा नहीं गया। कृपया स्क्रीन देखिए।",
    catchPartial: "रिकॉर्डिंग का कुछ हिस्सा जाँचा नहीं जा सका, कृपया स्क्रीन देखिए।",
    rest: "बाकी स्क्रीन पर है।",
    briefOpen: "आपका विज़िट ब्रीफ।",
    briefFirst: (list) => `सबसे पहले बताइए: ${list}।`,
    briefChanged: (list) => `पिछली विज़िट के बाद: ${list}।`,
    briefMeds: (list) => `अभी की दवाइयाँ: ${list}।`,
    briefAsk: (list) => `पूछने वाले सवाल: ${list}।`,
    briefEmpty: "आपका ब्रीफ खाली है। जो डॉक्टर को बताना है, वह स्क्रीन पर जोड़िए।",
  },
  hinglish: {
    and: "aur",
    catchOpen: "Jaane se pehle.",
    clash: (a, b) => `${a} aur ${b} ek saath lene par clash kar sakti hain. Doctor se poochiye.`,
    never: (list) => `Aapne ye note kiya tha, par baat nahi hui: ${list}. Doctor se poochiye.`,
    meds: (list) => `In dawaiyon ka zikr nahi hua: ${list}. Doctor se poochiye.`,
    unasked: (list) => `Ye sawaal abhi poochhe nahi gaye: ${list}.`,
    catchEmpty:
      "Koi dawa ka clash nahi mila, aur kuch bhi bina zikr ya bina poochhe nahi chhoota. Doctor ki raay sabse upar hai.",
    catchNoSpeech: "Is visit mein koi awaaz nahi suni gayi, isliye kuch check nahi hua. Screen dekhiye.",
    catchPartial: "Recording ka ek hissa check nahi ho paya, screen dekhiye.",
    rest: "Baaki screen par hai.",
    briefOpen: "Aapka visit brief.",
    briefFirst: (list) => `Sabse pehle bataiye: ${list}.`,
    briefChanged: (list) => `Pichhle visit ke baad: ${list}.`,
    briefMeds: (list) => `Abhi ki dawaiyan: ${list}.`,
    briefAsk: (list) => `Doctor se poochne wale sawaal: ${list}.`,
    briefEmpty: "Aapka brief khaali hai. Doctor ko jo batana hai, screen par jodiye.",
  },
};

export function clipForSpeech(text: string, max = ITEM_MAX_CHARS): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}...`;
}

function joinList(items: readonly string[], w: Words, sep: ", " | "; "): string {
  if (items.length <= 1) return items[0] ?? "";
  if (sep === "; ") return items.join("; ");
  return `${items.slice(0, -1).join(", ")} ${w.and} ${items[items.length - 1]}`;
}

function uniqueClipped(texts: readonly string[], limit: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const text of texts) {
    const clipped = clipForSpeech(text);
    const key = clipped.toLowerCase();
    if (!clipped || seen.has(key)) continue;
    seen.add(key);
    out.push(clipped);
    if (out.length >= limit) break;
  }
  return out;
}

type Section = { items: string[]; format: (items: string[]) => string };

/** Fits sections into the cap, dropping trailing items and saying the rest is on screen. */
function compose(open: string, sections: Section[], w: Words, max: number): string {
  const live = sections.filter((s) => s.items.length > 0);
  const full = [open, ...live.map((s) => s.format(s.items))].join(" ");
  if (full.length <= max) return full;

  let acc = open;
  for (const section of live) {
    for (let count = section.items.length; count >= 1; count -= 1) {
      const candidate = `${acc} ${section.format(section.items.slice(0, count))}`;
      if (candidate.length + 1 + w.rest.length <= max) {
        acc = candidate;
        break;
      }
    }
  }
  return `${acc} ${w.rest}`;
}

type CatchSource = Pick<
  ReconciledCatchReport,
  | "clashCheckEnabled"
  | "gradedClashGroups"
  | "neverMentioned"
  | "questionsUnasked"
  | "medicinesNeverMentioned"
  | "noSpeechHeard"
  | "hasUntranscribedParts"
>;

/** Spoken summary of the Catch report, built only from what is already on screen. */
export function catchSpokenText(report: CatchSource, language: Language, max = SPOKEN_MAX_CHARS): string {
  const w = WORDS[language];
  const clashes = report.clashCheckEnabled
    ? report.gradedClashGroups.map((g) => w.clash(clipForSpeech(g.productA, 50), clipForSpeech(g.productB, 50)))
    : [];

  const checked = !report.noSpeechHeard;
  const medNames = checked ? uniqueClipped(report.medicinesNeverMentioned.map((m) => m.name), 6) : [];
  const medKeys = medNames.map((n) => n.toLowerCase());
  const never = checked
    ? uniqueClipped(
        report.neverMentioned
          .filter(
            (item) =>
              item.kind !== "current_medicine" ||
              !medKeys.some((name) => item.text.trim().toLowerCase().startsWith(name)),
          )
          .map((item) => item.text),
        4,
      )
    : [];
  const unasked = checked ? uniqueClipped(report.questionsUnasked.map((q) => q.text), 4) : [];

  if (clashes.length === 0 && never.length === 0 && medNames.length === 0 && unasked.length === 0) {
    if (report.noSpeechHeard) return w.catchNoSpeech;
    if (report.hasUntranscribedParts) return w.catchPartial;
    return w.catchEmpty;
  }

  // Each clash sentence is its own section so the cap can drop later clashes cleanly.
  const sections: Section[] = [
    ...clashes.map((sentence) => ({ items: [sentence], format: (items: string[]) => items[0]! })),
    { items: never, format: (items) => w.never(joinList(items, w, ", ")) },
    { items: medNames, format: (items) => w.meds(joinList(items, w, ", ")) },
    { items: unasked, format: (items) => w.unasked(joinList(items, w, "; ")) },
  ];
  return compose(w.catchOpen, sections, w, max);
}

/** Spoken ~30 second visit brief: what to say first, what changed, current medicines, questions. */
export function briefSpokenText(
  items: readonly Pick<BriefItem, "kind" | "text">[],
  language: Language,
  max = SPOKEN_MAX_CHARS,
): string {
  const w = WORDS[language];
  const pick = (kind: BriefItem["kind"], limit: number) =>
    uniqueClipped(items.filter((i) => i.kind === kind).map((i) => i.text), limit);
  const first = pick("say_first", 2);
  const changed = pick("since_last_visit", BRIEF_SECTION_MAX_ITEMS);
  const meds = pick("current_medicine", 6);
  const questions = pick("question", BRIEF_SECTION_MAX_ITEMS);
  if (first.length + changed.length + meds.length + questions.length === 0) return w.briefEmpty;
  return compose(
    w.briefOpen,
    [
      { items: first, format: (list) => w.briefFirst(joinList(list, w, "; ")) },
      { items: changed, format: (list) => w.briefChanged(joinList(list, w, "; ")) },
      { items: meds, format: (list) => w.briefMeds(joinList(list, w, ", ")) },
      { items: questions, format: (list) => w.briefAsk(joinList(list, w, "; ")) },
    ],
    w,
    max,
  );
}
