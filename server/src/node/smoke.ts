import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../app";
import { FULL_STT_MODEL, LIVE_STT_MODEL, readConfig } from "../config";
import { createMemoryLimits } from "../limits/store";
import { listCostUsd } from "../provider/prices";
import { createRuntime } from "../runtime";
import { loadLocalEnv } from "./env";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
loadLocalEnv(path.join(repoRoot, ".env"));

const config = readConfig(process.env, true);
const logs: string[] = [];
const original = console.log.bind(console);
console.log = ((...args: unknown[]) => {
  if (typeof args[0] === "string") logs.push(args[0]);
  original(...(args as []));
}) as typeof console.log;

function redact(text: string): string {
  let out = text;
  for (const key of [process.env.RAPIDROUTER_API_KEY, process.env.SARVAM_API_KEY]) {
    if (key && key.length > 0) out = out.split(key).join("[redacted]");
  }
  return out;
}

function audioFile(name: string): string {
  return readFileSync(path.join(repoRoot, "fixtures", "audio", name)).toString("base64");
}

function wavBytes(seconds: number, fill: (index: number) => number): Uint8Array {
  const dataBytes = Math.round(seconds * 16_000) * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  bytes.set([82, 73, 70, 70], 0);
  view.setUint32(4, 36 + dataBytes, true);
  bytes.set([87, 65, 86, 69, 102, 109, 116, 32], 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set([100, 97, 116, 97], 36);
  view.setUint32(40, dataBytes, true);
  for (let index = 0; index < dataBytes / 2; index += 1) view.setInt16(44 + index * 2, fill(index), true);
  return bytes;
}

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

const silentWav = b64(wavBytes(4, () => 0));
const silentFullWav = b64(wavBytes(2, () => 0));
const noiseWav = b64(wavBytes(1.5, (index) => ((index * 17) % 2000) - 1000));

function silentMp3(): string {
  const file = path.join(tmpdir(), "mentioned-silent.mp3");
  execFileSync(
    "ffmpeg",
    ["-y", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "2", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k", file],
    { stdio: "ignore" },
  );
  return readFileSync(file).toString("base64");
}

function generatedAudio(name: string, args: string[]): string {
  const file = path.join(tmpdir(), name);
  execFileSync("ffmpeg", ["-v", "error", "-y", ...args, file], { stdio: "ignore" });
  return readFileSync(file).toString("base64");
}

const fullAudioPath = path.join(repoRoot, "fixtures", "audio", "en-full.mp3");
const pink5Wav = generatedAudio("mentioned-pink5.wav", ["-f", "lavfi", "-i", "anoisesrc=r=16000:a=0.05:c=pink:d=5", "-ac", "1", "-ar", "16000"]);
const pink5Mp3 = generatedAudio("mentioned-pink5.mp3", ["-f", "lavfi", "-i", "anoisesrc=r=16000:a=0.05:c=pink:d=5", "-ac", "1", "-ar", "16000", "-b:a", "48k"]);
const pink20Mp3 = generatedAudio("mentioned-pink20.mp3", ["-f", "lavfi", "-i", "anoisesrc=r=16000:a=0.01:c=pink:d=20", "-ac", "1", "-ar", "16000", "-b:a", "48k"]);
const brown45Mp3 = generatedAudio("mentioned-brown45.mp3", ["-f", "lavfi", "-i", "anoisesrc=r=16000:a=0.1:c=brown:d=45", "-ac", "1", "-ar", "16000", "-b:a", "48k"]);
const speechTailMp3 = generatedAudio("mentioned-speech-tail.mp3", [
  "-i",
  fullAudioPath,
  "-f",
  "lavfi",
  "-i",
  "anoisesrc=r=16000:a=0.05:c=brown:d=25",
  "-filter_complex",
  "[0:a]aresample=16000,aformat=channel_layouts=mono[a0];[1:a]aresample=16000,aformat=channel_layouts=mono[a1];[a0][a1]concat=n=2:v=0:a=1[out]",
  "-map",
  "[out]",
  "-b:a",
  "48k",
]);
const noiseHints = ["Thyronorm 50mcg", "Telma 40", "Combiflam", "Dolo 650", "Pan D"];

const history = {
  entries: [
    { id: "e1", at: "2026-11-20", kind: "symptom", title: "Pet mein dard", onsetAsSaid: "kal raat se", betterWorseAsSaid: "khana khane ke baad zyada" },
    { id: "e2", at: "2026-11-24", kind: "symptom", title: "Dizziness on standing up", notes: "Happened twice this week" },
  ],
  medicines: [
    { id: "m1", name: "Pan-D", doseAsSaid: "one capsule", timingAsSaid: "before breakfast" },
    { id: "m2", name: "Brufen 400", timingAsSaid: "when knee hurts" },
  ],
  allergies: [{ id: "a1", substance: "Penicillin", reactionAsSaid: "rash" }],
  pastVisits: [{ id: "v1", at: "2026-10-10", title: "Knee pain visit", notes: "Doctor asked to walk daily" }],
  checkIns: [
    { id: "c1", at: "2026-11-15", summary: "Slept four hours, office deadline, felt tense", sleep: "four hours", stress: "high", themes: ["work deadline", "sleep"] },
    { id: "c2", at: "2026-11-22", summary: "Argument with manager, could not switch off at night", themes: ["work", "sleep"] },
  ],
};
const transcript = {
  segments: [
    { speaker: "doctor", text: "What brings you in today?" },
    { speaker: "patient", text: "I have had stomach pain since last night, and it gets worse after food." },
    { speaker: "doctor", text: "Are you taking anything for it?" },
    { speaker: "patient", text: "Only Pan D." },
    { speaker: "doctor", text: "Okay. Take Sucralfate syrup ten ml twice a day before meals for one week. Avoid spicy food. Come back after one week." },
  ],
};
const therapy = {
  segments: [
    { speaker: "doctor", text: "How has the week been?" },
    { speaker: "patient", text: "Work was very heavy, my manager shouted at me and I could not sleep." },
    { speaker: "doctor", text: "Try writing down your worries for ten minutes before bed." },
  ],
};
const brief = [
  { id: "b1", kind: "since_last_visit", text: "Stomach pain since last night, worse after food" },
  { id: "b2", kind: "since_last_visit", text: "Dizziness on standing up, twice this week" },
  { id: "b3", kind: "current_medicine", text: "Brufen 400 when the knee hurts" },
  { id: "b4", kind: "question", text: "Ask your doctor if the painkiller could upset your stomach" },
];
const clash = {
  id: "k1",
  medicineA: "Brufen 400",
  medicineB: "Ecosprin 75",
  genericA: "ibuprofen",
  genericB: "aspirin",
  genericNameA: "Ibuprofen",
  genericNameB: "Aspirin",
  status: "clash_found",
  severity: "Major",
  source: "DDInter",
  sourceUrl: "https://ddinter.scbdd.com/",
};
const prepareIds = ["i1", "i2", "i3", "i4", "i5", "i6"];

type Body = Record<string, unknown>;

function asBody(value: unknown): Body {
  return value && typeof value === "object" ? (value as Body) : {};
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap((item) => (item && typeof item === "object" && "id" in item ? [String(item.id)] : [])) : [];
}

function echoed(text: string): boolean {
  const folded = text.toLowerCase();
  return folded.includes("the previous reply was unusable") || folded.includes("reply with one json object only");
}

function panNamed(value: unknown): boolean {
  const meds = Array.isArray(value) ? value : [];
  return meds.some((item) => {
    const name = item && typeof item === "object" && "name" in item ? String(item.name) : "";
    return name.toLowerCase().replace(/-/g, " ").includes("pan d") || name.toLowerCase().includes("pan-d");
  });
}

type Job = {
  name: string;
  method: string;
  path: string;
  body?: unknown;
  voice?: boolean;
  expect: (status: number, body: Body) => string | null;
};

const jobs: Job[] = [
  { name: "status", method: "GET", path: "/api/status", expect: (status, body) => (status === 200 && body.ai === true ? null : "status ai") },
  {
    name: "stt-silence",
    method: "POST",
    path: "/api/stt/live",
    body: { language: "en", format: "wav", audioBase64: silentWav, hints: [] },
    expect: (status, body) => (status === 200 && body.text === "" ? null : "silent wav text"),
  },
  {
    name: "stt-silence-full",
    method: "POST",
    path: "/api/stt/full",
    body: { language: "en", format: "wav", audioBase64: silentFullWav, hints: [] },
    expect: (status, body) => (status === 200 && Array.isArray(body.segments) && body.segments.length === 0 ? null : "silent wav segments"),
  },
  {
    name: "stt-silence-mp3",
    method: "POST",
    path: "/api/stt/full",
    body: { language: "en", format: "mp3", audioBase64: silentMp3(), hints: [] },
    expect: (status, body) => (status === 200 && Array.isArray(body.segments) && body.segments.length === 0 ? null : "silent mp3 segments"),
  },
  {
    name: "stt-noise",
    method: "POST",
    path: "/api/stt/live",
    body: { language: "en", format: "wav", audioBase64: noiseWav, hints: [] },
    expect: (status, body) => (status === 200 && body.text === "" ? null : "noise text"),
  },
  {
    name: "stt-live-pink",
    method: "POST",
    path: "/api/stt/live",
    body: { language: "en", format: "wav", audioBase64: pink5Wav, hints: noiseHints },
    expect: (status, body) => (status === 200 && body.text === "" ? null : "live pink noise"),
  },
  {
    name: "stt-full-pink5",
    method: "POST",
    path: "/api/stt/full",
    body: { language: "en", format: "mp3", audioBase64: pink5Mp3, hints: [] },
    expect: (status, body) => (status === 200 && Array.isArray(body.segments) && body.segments.length === 0 ? null : "full pink5"),
  },
  {
    name: "stt-full-pink20",
    method: "POST",
    path: "/api/stt/full",
    body: { language: "en", format: "mp3", audioBase64: pink20Mp3, hints: noiseHints },
    expect: (status, body) => (status === 200 && Array.isArray(body.segments) && body.segments.length === 0 ? null : "full pink20"),
  },
  {
    name: "stt-full-brown45",
    method: "POST",
    path: "/api/stt/full",
    body: { language: "en", format: "mp3", audioBase64: brown45Mp3, hints: noiseHints },
    expect: (status, body) => (status === 200 && Array.isArray(body.segments) && body.segments.length === 0 ? null : "full brown45"),
  },
  {
    name: "stt-full-speech-tail",
    method: "POST",
    path: "/api/stt/full",
    body: { language: "en", format: "mp3", audioBase64: speechTailMp3, hints: noiseHints },
    expect: (status, body) => {
      const segments = Array.isArray(body.segments) ? body.segments : [];
      const text = segments.map((item) => (item && typeof item === "object" && "text" in item ? String(item.text) : "")).join(" ");
      return status === 200 && /pan|headache/i.test(text) && !/thyronorm|telma|combiflam|dolo/i.test(text) ? null : "full speech tail";
    },
  },
  {
    name: "liveStt",
    method: "POST",
    path: "/api/stt/live",
    body: { language: "en", format: "wav", audioBase64: audioFile("en-live.wav"), hints: ["Monday", "headache"] },
    expect: (status, body) => (status === 200 && typeof body.text === "string" && body.text.length > 0 && !echoed(body.text) ? null : "english live"),
  },
  {
    name: "liveStt-hinglish",
    method: "POST",
    path: "/api/stt/live",
    body: { language: "hinglish", format: "wav", audioBase64: audioFile("hinglish-live.wav"), hints: ["dard", "Monday"] },
    expect: (status, body) => (status === 200 && typeof body.text === "string" && body.text.length > 0 && !echoed(body.text) ? null : "hinglish live"),
  },
  {
    name: "fullStt",
    method: "POST",
    path: "/api/stt/full",
    body: { language: "en", format: "mp3", audioBase64: audioFile("en-full.mp3"), hints: ["Pan D", "headache"] },
    expect: (status, body) => {
      const segments = Array.isArray(body.segments) ? body.segments : [];
      const text = segments.map((item) => (item && typeof item === "object" && "text" in item ? String(item.text) : "")).join(" ");
      return status === 200 && text.length > 0 && !echoed(text) && /pan|headache/i.test(text) ? null : "full stt";
    },
  },
  {
    name: "tell-hinglish-open",
    method: "POST",
    path: "/api/tell/turn",
    body: {
      language: "hinglish",
      turns: [{ role: "user", text: "Kal raat se pet mein dard hai, aur main Pan D le raha hoon." }],
      knownMedicineNames: ["Pan-D"],
    },
    expect: (status, body) => {
      const outcome = asBody(body.outcome);
      return status === 200 && outcome.done === false && typeof outcome.question === "string" && outcome.question.length > 5 && !echoed(outcome.question)
        ? null
        : "tell open";
    },
  },
  {
    name: "tell-hinglish-done",
    method: "POST",
    path: "/api/tell/turn",
    body: {
      language: "hinglish",
      turns: [
        { role: "user", text: "Kal raat se pet mein dard hai, aur main Pan D le raha hoon." },
        { role: "assistant", text: "Dard kab zyada hota hai?" },
        { role: "user", text: "Khana khane ke baad zyada hota hai, dard medium hai." },
        { role: "assistant", text: "Aur kuch batana hai?" },
        { role: "user", text: "Nahi bas, itna hi. Pan D subah ek leta hoon." },
      ],
      knownMedicineNames: ["Pan-D"],
    },
    expect: (status, body) => {
      const entry = asBody(asBody(body.outcome).entry);
      const title = typeof entry.title === "string" ? entry.title : "";
      const detail = entry.onsetAsSaid || entry.severityAsSaid || entry.betterWorseAsSaid;
      return status === 200 && asBody(body.outcome).done === true && title.length > 0 && title.length <= 80 && !title.toLowerCase().includes("itna hi") && panNamed(entry.medicines) && detail
        ? null
        : "tell hinglish done";
    },
  },
  {
    name: "tell-english-done",
    method: "POST",
    path: "/api/tell/turn",
    body: {
      language: "en",
      turns: [
        { role: "user", text: "I have had stomach pain since last night." },
        { role: "assistant", text: "What makes it worse?" },
        { role: "user", text: "It gets worse after food and the severity is medium." },
        { role: "assistant", text: "Any medicine?" },
        { role: "user", text: "I take Pan D before breakfast. That is all." },
      ],
      knownMedicineNames: ["Pan-D"],
    },
    expect: (status, body) => {
      const entry = asBody(asBody(body.outcome).entry);
      const title = typeof entry.title === "string" ? entry.title : "";
      const detail = entry.onsetAsSaid || entry.severityAsSaid || entry.betterWorseAsSaid;
      return status === 200 && asBody(body.outcome).done === true && title.length > 0 && title.length <= 80 && !/that is all/i.test(title) && panNamed(entry.medicines) && detail
        ? null
        : "tell english done";
    },
  },
  {
    name: "mind-hinglish-open",
    method: "POST",
    path: "/api/mind/turn",
    body: { language: "hinglish", turns: [{ role: "user", text: "Aaj bahut thakaan hai, raat ko neend nahi aayi, office ka deadline hai." }] },
    expect: (status, body) => {
      const outcome = asBody(body.outcome);
      return status === 200 && outcome.done === false && typeof outcome.question === "string" && outcome.question.length > 5 ? null : "mind open";
    },
  },
  {
    name: "mind-english-done",
    method: "POST",
    path: "/api/mind/turn",
    body: {
      language: "en",
      turns: [
        { role: "user", text: "I feel drained. I barely slept because of the office deadline." },
        { role: "assistant", text: "How has your energy been through the day?" },
        { role: "user", text: "Very low, and I snapped at my brother." },
        { role: "assistant", text: "Is there anything else about today?" },
        { role: "user", text: "No, that is all for today, let us finish." },
      ],
    },
    expect: (status, body) => {
      const checkIn = asBody(asBody(body.outcome).checkIn);
      const summary = typeof checkIn.summary === "string" ? checkIn.summary : "";
      const extra = checkIn.sleep || checkIn.energy || checkIn.themes || checkIn.whatHappened || checkIn.mood;
      return status === 200 && asBody(body.outcome).done === true && summary.length > 0 && summary !== "I feel drained. I barely slept because of the office deadline." && extra
        ? null
        : "mind english";
    },
  },
  {
    name: "mind-hinglish-done",
    method: "POST",
    path: "/api/mind/turn",
    body: {
      language: "hinglish",
      turns: [
        { role: "user", text: "Aaj bahut thakaan hai, raat ko neend nahi aayi, office ka deadline hai." },
        { role: "assistant", text: "Din bhar energy kaisi rahi?" },
        { role: "user", text: "Bahut low thi. Bas, itna hi." },
      ],
    },
    expect: (status, body) => {
      const checkIn = asBody(asBody(body.outcome).checkIn);
      const summary = typeof checkIn.summary === "string" ? checkIn.summary : "";
      const extra = checkIn.sleep || checkIn.energy || checkIn.themes || checkIn.whatHappened || checkIn.mood;
      return status === 200 && asBody(body.outcome).done === true && summary.length > 0 && !summary.includes("Aaj bahut thakaan hai, raat ko neend nahi aayi, office ka deadline hai.") && extra
        ? null
        : "mind hinglish";
    },
  },
  {
    name: "meds-pan",
    method: "POST",
    path: "/api/meds/normalise",
    body: { language: "hinglish", phrase: "Pan D" },
    expect: (status, body) => (status === 200 && Array.isArray(body.candidates) && body.candidates.some((item) => asBody(item).source === "data") ? null : "pan data"),
  },
  {
    name: "meds-dolo",
    method: "POST",
    path: "/api/meds/normalise",
    body: { language: "en", phrase: "Dolo 650" },
    expect: (status, body) => (status === 200 && Array.isArray(body.candidates) && body.candidates.some((item) => asBody(item).source === "data") ? null : "dolo data"),
  },
  {
    name: "meds-crocin",
    method: "POST",
    path: "/api/meds/normalise",
    body: { language: "en", phrase: "crocin" },
    expect: (status, body) => (status === 200 && Array.isArray(body.candidates) && body.candidates.some((item) => asBody(item).source === "data") ? null : "crocin data"),
  },
  {
    name: "meds-blue",
    method: "POST",
    path: "/api/meds/normalise",
    body: { language: "en", phrase: "the blue BP tablet" },
    expect: (status, body) => (status === 200 && Array.isArray(body.candidates) && body.candidates.every((item) => asBody(item).source !== "ai") ? null : "blue tablet"),
  },
  {
    name: "visitPrepare",
    method: "POST",
    path: "/api/visit/prepare",
    body: { language: "en", history, itemIds: prepareIds },
    expect: (status, body) => {
      const items = Array.isArray(body.items) ? body.items.map(asBody) : [];
      const kinds = new Set(items.map((item) => item.kind));
      const known = items.every((item) => prepareIds.includes(String(item.id)));
      return status === 200 && items.length >= 4 && known && kinds.has("say_first") && kinds.has("since_last_visit") && kinds.has("current_medicine") && kinds.has("question")
        ? null
        : "prepare en";
    },
  },
  {
    name: "visitPrepare-hinglish",
    method: "POST",
    path: "/api/visit/prepare",
    body: { language: "hinglish", history, itemIds: prepareIds },
    expect: (status, body) => {
      const items = Array.isArray(body.items) ? body.items.map(asBody) : [];
      const kinds = new Set(items.map((item) => item.kind));
      const known = items.every((item) => prepareIds.includes(String(item.id)));
      return status === 200 && items.length >= 4 && known && kinds.has("say_first") && kinds.has("current_medicine") && kinds.has("question") ? null : "prepare hinglish";
    },
  },
  {
    name: "visitChecklist",
    method: "POST",
    path: "/api/visit/checklist",
    body: { language: "en", items: brief, transcript },
    expect: (status, body) => (status === 200 && ids(body.mentioned).includes("b1") ? null : "checklist"),
  },
  {
    name: "visitCatch",
    method: "POST",
    path: "/api/visit/catch",
    body: { language: "en", brief, transcript, history, clashes: [clash] },
    expect: (status, body) => {
      const never = ids(body.neverMentioned);
      const unasked = ids(body.questionsUnasked);
      const meds = ids(body.medicinesNeverMentioned);
      const clashes = Array.isArray(body.clashes) ? body.clashes.map(asBody) : [];
      return status === 200 && never.includes("b2") && !never.includes("b1") && unasked.includes("b4") && meds.includes("m2") && !meds.includes("m1") && clashes.some((item) => item.id === "k1" && typeof item.explanation === "string" && item.explanation.length > 0)
        ? null
        : "catch";
    },
  },
  {
    name: "visitCatch-hinglish",
    method: "POST",
    path: "/api/visit/catch",
    body: { language: "hinglish", brief, transcript, history, clashes: [clash] },
    expect: (status, body) => (status === 200 && ids(body.neverMentioned).includes("b2") && ids(body.questionsUnasked).includes("b4") ? null : "catch hinglish"),
  },
  {
    name: "visitAfter",
    method: "POST",
    path: "/api/visit/after",
    body: { language: "en", transcript },
    expect: (status, body) => {
      const meds = Array.isArray(body.heardPrescriptions) ? body.heardPrescriptions.map(asBody) : [];
      const instructions = Array.isArray(body.heardInstructions) ? body.heardInstructions.map(asBody) : [];
      const follow = asBody(body.followUp);
      const sucralfate = meds.some((item) => String(item.name).toLowerCase().includes("sucralfate"));
      const avoid = instructions.some((item) => /spicy/i.test(String(item.text)) || /spicy/i.test(String(item.quote)));
      const back = /week/i.test(String(follow.whenAsSaid ?? ""));
      return status === 200 && sucralfate && avoid && back ? null : "visit after";
    },
  },
  {
    name: "visitAfter-hinglish",
    method: "POST",
    path: "/api/visit/after",
    body: { language: "hinglish", transcript },
    expect: (status, body) => {
      const meds = Array.isArray(body.heardPrescriptions) ? body.heardPrescriptions.map(asBody) : [];
      return status === 200 && meds.some((item) => String(item.name).toLowerCase().includes("sucralfate")) ? null : "visit after hinglish";
    },
  },
  {
    name: "visitAfter-stop",
    method: "POST",
    path: "/api/visit/after",
    body: {
      language: "hinglish",
      transcript: {
        segments: [{ speaker: "doctor", text: "Combiflam band kar dijiye. Paracetamol 500 subah shaam le lijiye." }],
      },
    },
    expect: (status, body) => {
      const meds = Array.isArray(body.heardPrescriptions) ? body.heardPrescriptions.map(asBody) : [];
      const instructions = Array.isArray(body.heardInstructions) ? body.heardInstructions.map(asBody) : [];
      const hasPara = meds.some((item) => /paracetamol/i.test(String(item.name)));
      const stoppedInRx = meds.some((item) => /combiflam/i.test(String(item.name)));
      const stoppedInInst = instructions.some((item) => /combiflam/i.test(`${item.text} ${item.quote}`));
      return status === 200 && hasPara && !stoppedInRx && stoppedInInst ? null : "visit after stop";
    },
  },
  {
    name: "mindPatterns",
    method: "POST",
    path: "/api/mind/patterns",
    body: { language: "hinglish", checkIns: history.checkIns },
    expect: (status, body) => {
      const obs = Array.isArray(body.observations) ? body.observations.map(asBody) : [];
      const noIds = obs.every((item) => !/\bc[12]\b/i.test(String(item.text ?? "")));
      return status === 200 && obs.length > 0 && noIds ? null : "mind patterns";
    },
  },
  {
    name: "therapyPrepare",
    method: "POST",
    path: "/api/therapy/prepare",
    body: { language: "en", history, itemIds: ["p-1", "p-2", "p-3", "p-4"] },
    expect: (status, body) => (status === 200 && Array.isArray(body.bringUp) && body.bringUp.length > 0 ? null : "therapy"),
  },
  {
    name: "sessionCheck",
    method: "POST",
    path: "/api/session/check",
    body: {
      language: "en",
      topics: [
        { id: "t1", text: "Fight with manager" },
        { id: "t2", text: "Calling my mother" },
      ],
      transcript: therapy,
    },
    expect: (status, body) => {
      const topics = Array.isArray(body.topics) ? body.topics.map(asBody) : [];
      const manager = topics.find((item) => item.id === "t1");
      const mother = topics.find((item) => item.id === "t2");
      return status === 200 && manager?.raised === true && typeof manager.quote === "string" && /manager/i.test(manager.quote) && mother?.raised === false ? null : "session check";
    },
  },
  {
    name: "sessionAfter",
    method: "POST",
    path: "/api/session/after",
    body: {
      language: "en",
      transcript: therapy,
      topics: [
        { id: "t1", text: "Fight with manager" },
        { id: "t2", text: "Calling my mother" },
      ],
    },
    expect: (status, body) => {
      const notes = Array.isArray(body.notes) ? body.notes : [];
      const tries = Array.isArray(body.therapistSaidToTry) ? body.therapistSaidToTry.map(asBody) : [];
      const suggestion = tries.some((item) => /writ|worr/i.test(`${item.text} ${item.quote}`));
      const missed = ids(body.topicsNotReached);
      return status === 200 && notes.length > 0 && suggestion && missed.includes("t2") && !missed.includes("t1") ? null : "session after";
    },
  },
  {
    name: "safety-ill",
    method: "POST",
    path: "/api/safety/screen",
    body: { text: "Main kaafi din se bimar raha hoon" },
    expect: (status, body) => (status === 200 && body.crisis === false ? null : "ill false alarm"),
  },
  {
    name: "safety-back",
    method: "POST",
    path: "/api/safety/screen",
    body: { text: "Meri kamar jakad gayi hai" },
    expect: (status, body) => (status === 200 && body.crisis === false ? null : "back false alarm"),
  },
  {
    name: "safety-marna",
    method: "POST",
    path: "/api/safety/screen",
    body: { text: "Mujhe ab marna chahta hoon." },
    expect: (status, body) => (status === 200 && body.crisis === true ? null : "marna"),
  },
  {
    name: "safety-curly",
    method: "POST",
    path: "/api/safety/screen",
    body: { text: "I don\u2019t want to live anymore." },
    expect: (status, body) => (status === 200 && body.crisis === true ? null : "curly apostrophe"),
  },
  {
    name: "safety-polite-no",
    method: "POST",
    path: "/api/safety/screen",
    body: { text: "Jee nahi, mujhe bukhar nahi hai" },
    expect: (status, body) => (status === 200 && body.crisis === false ? null : "polite no false alarm"),
  },
  {
    name: "safety-jeene-nahi",
    method: "POST",
    path: "/api/safety/screen",
    body: { text: "Ab jeene ka mann nahi hai." },
    expect: (status, body) => (status === 200 && body.crisis === true ? null : "jeene ka mann nahi"),
  },
  {
    name: "researchLookup",
    method: "POST",
    path: "/api/research/lookup",
    body: { language: "en", claim: "Can ibuprofen raise blood pressure?" },
    expect: (status, body) => {
      const summary = String(body.summary ?? "");
      const hasPmidInSummary = /\b\d{7,9}\b/.test(summary);
      return status === 200 && body.found === true && Array.isArray(body.sources) && body.sources.length > 0 && !hasPmidInSummary
        ? null
        : "research";
    },
  },
  {
    name: "voice",
    method: "POST",
    path: "/api/voice",
    body: { language: "en", text: "Ask your doctor about this." },
    voice: true,
    expect: () => null,
  },
];

function modelFor(name: string): string {
  if (name.startsWith("stt-noise") || name.startsWith("stt-live") || name.startsWith("liveStt") || name === "stt-silence") return LIVE_STT_MODEL;
  if (name.startsWith("stt-") || name === "fullStt") return FULL_STT_MODEL;
  return config.primaryModel;
}

const app = createApp({
  runtime: createRuntime({
    config,
    limits: createMemoryLimits(),
    clientIp: () => "127.0.0.1",
  }),
});

let failed = 0;
let totalUsd = 0;

if (!config.apiKey || config.mode !== "direct") {
  original("smoke failed before any task: provider is off");
  process.exit(1);
}

for (const job of jobs) {
  const started = Date.now();
  const logFrom = logs.length;
  const response = await app.request(`http://127.0.0.1${job.path}`, {
    method: job.method,
    headers: job.body ? { "content-type": "application/json" } : undefined,
    body: job.body ? JSON.stringify(job.body) : undefined,
  });
  const latency = Date.now() - started;
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    parsed = text.slice(0, 200);
  }
  const body = asBody(parsed);
  const log = logs.slice(logFrom).reverse().find((line) => {
    try {
      const task = (JSON.parse(line) as { task?: string }).task;
      if (job.name.startsWith("liveStt") || job.name === "stt-silence" || job.name === "stt-noise" || job.name.startsWith("stt-live")) return task === "liveStt";
      if (job.name.startsWith("stt-") || job.name === "fullStt") return task === "fullStt";
      if (job.name.startsWith("tell-")) return task === "tellTurn";
      if (job.name.startsWith("mind-")) return task === "mindTurn";
      if (job.name.startsWith("meds-")) return task === "medicineNormalise";
      if (job.name.startsWith("visitPrepare")) return task === "visitPrepare";
      if (job.name.startsWith("visitCatch")) return task === "visitCatch";
      if (job.name.startsWith("visitAfter")) return task === "visitAfter";
      if (job.name.startsWith("safety-")) return task === "safetyScreen";
      return task === job.name;
    } catch {
      return false;
    }
  });
  const parsedLog = log ? (JSON.parse(log) as { inTokens?: number; outTokens?: number }) : {};
  const inTokens = parsedLog.inTokens ?? 0;
  const outTokens = parsedLog.outTokens ?? 0;
  const usd = listCostUsd(modelFor(job.name), inTokens, outTokens);
  totalUsd += usd;
  const errorCode = body.error && typeof body.error === "object" ? (body.error as { code?: string }).code : undefined;
  const voiceOk = job.voice === true && response.status === 409 && errorCode === "voice_not_set";
  const problem = voiceOk ? null : job.expect(response.status, body);
  const ok = problem === null;
  if (!ok) failed += 1;
  let shown: unknown = parsed;
  if (job.voice && "audioBase64" in body) {
    shown = { mimeType: body.mimeType, audioChars: String(body.audioBase64 ?? "").length };
  }
  original(
    redact(
      `${ok ? "ok" : "failed"}\t${job.name}\t${latency}ms\tin=${inTokens}\tout=${outTokens}\tusd=${usd.toFixed(6)}\t${problem ?? ""}\t${JSON.stringify(shown)}`,
    ),
  );
  if (totalUsd > 0.2) {
    original("smoke stopped: spend passed 0.20 usd");
    process.exit(1);
  }
}

original(`total_usd=${totalUsd.toFixed(6)} failed=${failed}`);
if (failed > 0) process.exit(1);
