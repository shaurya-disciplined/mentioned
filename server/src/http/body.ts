import {
  BRIEF_ITEM_MAX,
  CONVERSATION_MAX_TURNS,
  FULL_PASS_MAX_BYTES,
  HINT_MAX_CHARS,
  HINT_MAX_COUNT,
  HISTORY_ALLERGY_MAX,
  HISTORY_CHECKIN_MAX,
  HISTORY_ENTRY_MAX,
  HISTORY_MEDICINE_MAX,
  HISTORY_VISIT_MAX,
  KNOWN_MEDICINE_MAX,
  LIVE_CHUNK_MAX_BYTES,
  TEXT_MAX_CHARS,
  TITLE_MAX_CHARS,
  TRANSCRIPT_MAX_CHARS,
  TRANSCRIPT_MAX_SEGMENTS,
  type TaskName,
} from "@mentioned/core/contract";

export type ReadBodyResult =
  | { ok: true; text: string; bytes: number }
  | { ok: false; code: "too_large" | "invalid_request" };

function escapedChars(chars: number): number {
  return chars * 6 + 64;
}

function base64Chars(bytes: number): number {
  return Math.ceil(bytes / 3) * 4;
}

const FULL_CAP =
  base64Chars(FULL_PASS_MAX_BYTES) + escapedChars(HINT_MAX_COUNT * HINT_MAX_CHARS) + 1024;

function capped(bytes: number): number {
  return Math.min(bytes, FULL_CAP);
}

const HISTORY_CAP = capped(
  HISTORY_ENTRY_MAX * escapedChars(TITLE_MAX_CHARS + TEXT_MAX_CHARS * 2) +
    HISTORY_MEDICINE_MAX * escapedChars(TITLE_MAX_CHARS * 2) +
    HISTORY_ALLERGY_MAX * escapedChars(TITLE_MAX_CHARS + TEXT_MAX_CHARS) +
    HISTORY_VISIT_MAX * escapedChars(TITLE_MAX_CHARS + TEXT_MAX_CHARS) +
    HISTORY_CHECKIN_MAX * escapedChars(TEXT_MAX_CHARS),
);

const TRANSCRIPT_CAP = capped(escapedChars(TRANSCRIPT_MAX_CHARS) + TRANSCRIPT_MAX_SEGMENTS * 80);

export function bodyCap(name: TaskName): number {
  switch (name) {
    case "status":
      return 0;
    case "liveStt":
      return base64Chars(LIVE_CHUNK_MAX_BYTES) + escapedChars(HINT_MAX_COUNT * HINT_MAX_CHARS) + 1024;
    case "fullStt":
      return FULL_CAP;
    case "medicineNormalise":
      return escapedChars(TITLE_MAX_CHARS) + 1024;
    case "safetyScreen":
      return capped(escapedChars(TRANSCRIPT_MAX_CHARS) + 256);
    case "voice":
    case "researchLookup":
      return escapedChars(TEXT_MAX_CHARS) + 1024;
    case "tellTurn":
      return capped(
        CONVERSATION_MAX_TURNS * escapedChars(TEXT_MAX_CHARS) +
          KNOWN_MEDICINE_MAX * escapedChars(TITLE_MAX_CHARS) +
          2048,
      );
    case "mindTurn":
      return capped(CONVERSATION_MAX_TURNS * escapedChars(TEXT_MAX_CHARS) + 2048);
    case "mindPatterns":
      return capped(HISTORY_CHECKIN_MAX * escapedChars(TEXT_MAX_CHARS) + 2048);
    case "visitPrepare":
    case "therapyPrepare":
      return capped(HISTORY_CAP + BRIEF_ITEM_MAX * 128);
    case "visitCatch":
      return FULL_CAP;
    case "visitChecklist":
    case "visitAfter":
    case "sessionCheck":
    case "sessionAfter":
      return capped(TRANSCRIPT_CAP + BRIEF_ITEM_MAX * escapedChars(TEXT_MAX_CHARS));
    default:
      return capped(escapedChars(TEXT_MAX_CHARS) + 2048);
  }
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readCappedBody(request: Request, cap: number): Promise<ReadBodyResult> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) return { ok: false, code: "invalid_request" };
    if (Number(declared) > cap) return { ok: false, code: "too_large" };
  }
  if (!request.body) return { ok: true, text: "", bytes: 0 };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > cap) {
        await reader.cancel();
        return { ok: false, code: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, code: "invalid_request" };
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(concat(chunks, total));
  } catch {
    return { ok: false, code: "invalid_request" };
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return { ok: true, text, bytes: total };
}
