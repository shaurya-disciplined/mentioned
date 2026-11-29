# API contract

Wire shapes for same-origin `/api`. Zod schemas are the source, and the TypeScript types are inferred from them. `core/` does not call the network. Screens call `web/src/api/client.ts`.

An unknown route still uses `notFoundBody()` (`{ "error": "not_found" }`). That string is not one of the task errors below.

## Tasks

| Task | Method | Path | Request | Response |
| --- | --- | --- | --- | --- |
| `status` | GET | `/api/status` | none | `ai` and `voice` booleans. No budgets or keys. |
| `liveStt` | POST | `/api/stt/live` | WAV, at most 15 s, plus vocabulary hints | text |
| `fullStt` | POST | `/api/stt/full` | MP3 or WAV, at most 3 min, plus hints | segments labelled `doctor`, `patient`, or `other` |
| `tellTurn` | POST | `/api/tell/turn` | conversation and known medicine names | next question, or a structured entry. Safety signal on every turn. |
| `medicineNormalise` | POST | `/api/meds/normalise` | a spoken phrase | candidates with brand, generics, confidence `0..1`, and `data` or `ai` |
| `visitPrepare` | POST | `/api/visit/prepare` | history digest and caller ids | brief items (`since_last_visit`, `current_medicine`, `question`, `say_first`) |
| `visitChecklist` | POST | `/api/visit/checklist` | brief items and the transcript so far | mentioned ids with a quote |
| `visitCatch` | POST | `/api/visit/catch` | brief, transcript, history, clash data | what was never mentioned, clash explanations, unasked questions, better answers |
| `visitAfter` | POST | `/api/visit/after` | transcript | prescriptions and instructions that were heard, each with its quote, and a follow-up if one was said |
| `mindTurn` | POST | `/api/mind/turn` | conversation | next question, or mood, sleep, energy, stress, themes, what happened, and a short summary. Safety signal on every turn. |
| `mindPatterns` | POST | `/api/mind/patterns` | check-ins | observations, each pointing at check-in ids |
| `therapyPrepare` | POST | `/api/therapy/prepare` | history and caller ids | what to bring up, what happened since last time, what was tried |
| `sessionCheck` | POST | `/api/session/check` | planned topic ids and the transcript | each topic raised or not yet raised. Patient reminders only. |
| `sessionAfter` | POST | `/api/session/after` | transcript and planned topics | notes, topics not reached, what the therapist said to try, a reflection prompt, and a safety signal |
| `safetyScreen` | POST | `/api/safety/screen` | text | `crisis` true or false |
| `researchLookup` | POST | `/api/research/lookup` | a claim | a summary plus sources (`pmid`, `title`, `year`, `link`), or `{ "found": false }` |
| `voice` | POST | `/api/voice` | text | base64 audio and `audio/wav` or `audio/mpeg`, or `voice_not_set` |

Language (`en`, `hi`, or `hinglish`) is required on every task that produces text for the user, and on `voice`. `status` and `safetyScreen` do not take one.

Fields a person did not say are absent. Calendar dates the app already knows are ISO (`YYYY-MM-DD` or a full timestamp). Phrases such as `onsetAsSaid` stay as they were said.

No response has a diagnosis or treatment-recommendation field.

The caller chooses every id the interface will refer back to. A response may only contain ids from that request. Visit-catch explanations may only refer to clashes whose status is `clash_found`.

## Clashes

Each medicine pair is one of three states:

- `clash_found`, with `severity` (`Major`, `Moderate`, `Minor`, `Unknown`) and `source`
- `checked_none_listed`
- `not_covered`, with a reason (`atc_not_downloaded` or `drug_not_in_ddinter`)

`not_covered` is missing data. It is not a "safe" result. The wire adds a caller-chosen `id` and does not carry advice text.

## Errors

| Code | Status | Message |
| --- | --- | --- |
| `ai_busy` | 503 | AI is busy. Try again in a moment. |
| `voice_not_set` | 409 | Voice is not set. |
| `invalid_request` | 400 | That request is not valid. |
| `too_large` | 413 | That is too large to send. |

The body is `{ "error": { "code", "message", "retryAfterSeconds"? } }`. `retryAfterSeconds` is only for `ai_busy`. The message is always the sentence in this table. Upstream error text is never copied in.

The client turns network failures, timeouts, non-JSON replies, and schema-invalid replies into `ai_busy`. A caller abort rejects with `AbortError`.

## Limits

Live audio is 16 kHz mono 16-bit WAV: 32,000 bytes a second, plus 8,192 bytes of header room, for 15 seconds. A full pass may be MP3 (budgeted at 96 kbps speech) or the same WAV for 3 minutes. The byte cap is the WAV size, because that is the larger allowed format. A transcript allows 80,000 characters so a 20-minute visit fits. Hint count, hint length, turns, and list sizes are the exported constants in `limits.ts`.

## Calling the client

From `web/src/main.tsx` the import is `./api/client`. Other files use a relative path to the same module.

```ts
import { createApiClient } from "./api/client";

const api = createApiClient();
const result = await api.medicineNormalise({
  language: "hinglish",
  phrase: "Examplecin at night",
});
if (!result.ok) {
  // result.error.message is the fixed sentence for result.error.code.
  return;
}
```

`createApiClient({ fetch })` replaces `fetch` in tests. The client does not log request or response content.

Show `RESEARCH_FRAMING` next to a research summary ("Discuss this with your doctor. This is not a diagnosis.").
