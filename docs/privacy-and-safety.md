# Privacy and safety

## Principles

- Health data stays on the device. Records, check-ins, visits, therapy sessions and settings live in the browser's IndexedDB (`mentioned-health-store`, plus small draft stores). Clearing site data deletes them unless you exported first (**Settings, Export**).
- The server stores no health data. It logs only JSON metrics: task, byte count, latency, status and token counts. It does not log request content.
- No account, no sign-in.
- DeepSeek is reached only as `deepinfra/deepseek-ai/deepseek-v4.1-flash` through Rapid Router. DeepSeek's own China-hosted API is never used.
- The browser's built-in speech recognition and voice are never used. `npm run ban` (part of CI) fails if the banned browser API names appear in tracked source or in the built bundle.
- Recording needs consent: the app asks you to confirm that your doctor or therapist agreed before recording starts.

## What leaves the device

Nothing leaves the device until you trigger an AI action. On the live site, or in Docker with no key, requests go through the hosted Cloudflare deploy to the AI provider (Rapid Router). With your own `RAPIDROUTER_API_KEY` they go from your container straight to Rapid Router; with `HOSTED_API_URL=none` and no key, nothing is sent.

| Data | Where it lives | Sent for AI actions | Server storage |
| :--- | :--- | :--- | :--- |
| Health records and settings | IndexedDB | Task-scoped slices only. **Tell** (`/api/tell/turn`): language, turns, active medicine names. **Mind check-in** (`/api/mind/turn`): language, turns. **Patterns** (`/api/mind/patterns`): up to 90 check-ins. **Therapy prepare** (`/api/therapy/prepare`): check-ins and current medicines; body symptoms, reports, allergies, stopped medicines and past visits are excluded. **Visit prepare and Catch**: body entries, lab reports, active medicines, allergies and completed past visits; Mind check-ins are excluded. | None |
| Recorded audio and transcripts | IndexedDB while recording, uploading or retrying; audio is deleted after the full transcript succeeds or when discarded | Live WAV chunks (up to 15 s) and full-pass MP3/WAV segments (up to 3 min) with up to 40 vocabulary hints (your active medicine names plus common Indian medicine names). Transcript text goes to the safety screen and to the visit and session tasks. | None |
| Spoken output | In-memory audio only while playing | Question or summary text and language, to Sarvam, only when `SARVAM_API_KEY` is set and voice is on | None |
| Medicine catalogue and clash checks | Bundled in the app (`core/meds/data/`) | Nothing for a catalogue match or a clash check. Only an unmatched medicine name goes to `/api/meds/normalise` | None |
| Research mode | On screen; server keeps up to 64 abstracts in memory | The item's text goes to an AI model to derive 1 to 3 search terms; only those terms go to NCBI PubMed and Europe PMC | In-memory cache only |

## Safety behaviour

- **Crisis check on the device.** `core/safety` runs the same pure-TypeScript phrase check in the browser and on the server. Typing or saying a self-harm phrase shows Tele-MANAS 14416 and emergency 112 and pauses the interview or session flow without waiting for the server. The check errs toward showing help.
- **Clashes come from data, not AI.** Pairwise checks use DDInter 2.0 severity labels as published, and every result is framed as "ask your doctor". The AI may explain a clash but does not decide it.
- **No advice.** The app never says to start, stop or change a medicine, and never says a combination is safe. Matching is exact on variant and strength, so an ambiguous brand name stays unresolved instead of guessed.
- **Honest failure.** If AI is unavailable the app says so, keeps your words and audio, and offers retry (and **Save as a plain note** for Tell and Mind).
- **Not for everyone.** Mentioned is for adults 18 and over.

See [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) for the data licences, including the non-commercial DDInter 2.0 terms.
