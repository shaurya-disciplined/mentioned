# Mentioned

*Just mention it.* A voice companion that helps you catch what you forgot to tell your doctor. Speak or type in English, Hindi or Hinglish; Mentioned keeps a private, dated record of your symptoms, medicines and visits, then asks "Kuch reh toh nahi gaya?" (did anything get left out?) before you walk out of the clinic. Adults 18+.

Built by Shauryavardhan and Tanmay, team **Said & Done**.

- Live app: https://mentioned-web.pages.dev
- Demo video: the link is being added (under 3 minutes, on YouTube).

## Run it in one command

```bash
docker compose up
```

Then open http://localhost:3000. The first run builds the image; add `--build` to rebuild after pulling changes. No `.env` file is needed.

How the AI is reached (see [`docker-compose.yml`](docker-compose.yml), [`.env.example`](.env.example) and `server/src/config.ts`):

| You set | What happens |
| :--- | :--- |
| Nothing | The container relays AI calls to the hosted API (`HOSTED_API_URL` defaults to https://mentioned-web.pages.dev). Hosted use is capped per day and per IP, so "AI is busy. Try again in a moment." can mean the cap was reached. |
| `RAPIDROUTER_API_KEY` | The container calls the models directly through Rapid Router. No hosted relay, no hosted cap. |
| `SARVAM_API_KEY` | Turns on spoken questions and "Read it to me" (Sarvam voice). Without it, questions stay on screen as text. |
| `HOSTED_API_URL=none` | Relay off. Records, medicines and clash checks still work; AI features report "AI is busy". |

To use your own keys: `cp .env.example .env`, fill in the values you need, then `docker compose up --build`. `.env` is gitignored.

Without Docker (Node >= 22.23.4, see `.nvmrc`):

```bash
npm ci
npm run build
npm start      # http://127.0.0.1:3000
```

`npm start` has AI off unless `RAPIDROUTER_API_KEY` or `HOSTED_API_URL` is set in `.env` or your shell. `npm run dev` runs the Vite dev server for UI work only (no `/api`).

On first launch the app opens with a clearly marked made-up sample profile so every screen has something to show. **Settings** has Start fresh, Delete everything and Restore sample. A synthetic visit recording to try is in [`fixtures/audio/visit-real.wav`](fixtures/audio/visit-real.wav) (see [`fixtures/README.md`](fixtures/README.md)).

## What it does

- **Tell (Body):** say or type a symptom, medicine or report ("Talk to Mom"). Mentioned asks short follow-ups, then saves a dated record on your device and asks you to confirm any new medicine.
- **Mind check-in:** the same conversation for mood, sleep, energy and stress. **Patterns** finds themes over time; **Therapy session** prepares a brief and keeps session notes.
- **Visit with live recording:** build a one-page brief of what to raise, record the visit after your doctor agrees, and watch the live transcript.
- **Upload a recording:** no microphone needed. Pick an audio file (M4A, MP3, WAV, WebM or OGG, up to 20 minutes) and run the same check.
- **The Catch report, "Kuch reh toh nahi gaya?":** before you leave, it lists logged things you never mentioned, questions you did not ask, and medicine clashes. **After the visit** extracts prescriptions, instructions and follow-up.
- **Read it to me:** spoken playback of summaries and questions (needs `SARVAM_API_KEY`).
- **Medicine clashes:** pairwise checks against bundled DDInter 2.0 data (149 Indian brands, 107 generics), not an AI guess. Each clash is worded as something to ask your doctor.
- **Crisis safety:** self-harm phrases are caught on the device and show Tele-MANAS 14416 and emergency 112 immediately.

Screens live in [`web/src/screens`](web/src/screens): `home`, `body` (Tell, Memory, Medicines), `mind` (check-in, Patterns, Therapy), `visit`, `upload`, `thread`, `settings`.

## How it fits together

```mermaid
flowchart LR
  subgraph Browser["Browser app (web/)"]
    UI["Screens"] --> Store[("IndexedDB store")]
    UI --> Audio["Audio pipeline: capture, chunk, MP3"]
  end
  Core["core/: API contract, medicine data, safety rules"]
  Browser -- "/api" --> Server["server/: Node (Docker) or Cloudflare Worker"]
  Server --> RR["Rapid Router: Gemini, Haiku, DeepSeek via DeepInfra"]
  Server --> Sarvam["Sarvam voice"]
  Core -. shared by .- Browser
  Core -. shared by .- Server
```

More in [docs/architecture.md](docs/architecture.md).

## Models

Source of truth: `server/src/config.ts` (`modelsForTask`).

| Task | Primary | Backup |
| :--- | :--- | :--- |
| Speech gate | `google/gemini-3.5-flash-lite` | none |
| Live and full speech-to-text | `google/gemini-3.8-flash` | none |
| `tellTurn`, `mindTurn` | `deepinfra/deepseek-ai/deepseek-v4.1-flash` | `anthropic/claude-haiku-5-5` |
| `visitPrepare`, `visitCatch`, `visitAfter` | `google/gemini-3.8-flash` | `anthropic/claude-haiku-5-5` |
| Everything else, including `visitChecklist` | `anthropic/claude-haiku-5-5` | `deepinfra/deepseek-ai/deepseek-v4.1-flash` |
| Voice | Sarvam `bulbul:v3` | text on screen |

Cost and limits (estimates, at ₹93.15 per US$):

- The hosted deploy is capped at about ₹150 a day overall (`DAILY_BUDGET_USD=1.61`), about ₹50 per IP per day (`IP_DAILY_BUDGET_USD=0.54`) and 60 requests per minute per IP (`RATE_LIMIT_PER_MINUTE=60`).
- A 10-minute live visit costs roughly ₹12 to ₹15; a 10-minute upload about ₹3.90. These are estimates from logged token counts, not billing data.
- Full tables: [docs/costs-and-limits.md](docs/costs-and-limits.md).

## Privacy

- Health records, check-ins, visits and settings live in your browser (IndexedDB). The server never stores them and logs only metrics such as task name, byte count and latency.
- Audio is sent only to be transcribed, and is deleted from the device once the full transcript succeeds. Nothing is kept on the server.
- DeepSeek is reached only through DeepInfra-hosted inference on Rapid Router. DeepSeek's own China-hosted API is never used.
- The browser's built-in speech recognition and voice are never used; a CI check fails if they appear in the source or the built bundle.
- With the live site, or Docker with no key, your audio and the task-scoped text for each AI action pass through the hosted deploy to the AI provider. To avoid that, run with your own `RAPIDROUTER_API_KEY` or set `HOSTED_API_URL=none`.

Details, including exactly what each request sends: [docs/privacy-and-safety.md](docs/privacy-and-safety.md).

## Medical disclaimer

Mentioned does not diagnose and does not give medical advice. It helps you remember and ask. Your doctor's (or therapist's) judgement always comes first.

## Tests

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs typecheck, lint, unit tests, build, the speech-API ban check, a secret scan over the full git history, a Docker cold start (relay mode and relay-off mode), and fake-microphone end-to-end tests with Playwright.

```bash
npm run typecheck
npm run lint
npm test              # Node and web unit tests
npm run build
npm run ban           # run after build: scans source and bundles
npm run check         # typecheck, lint, test, build, ban in one go
npm run e2e           # builds, then Playwright fake-mic journeys
```

Speech-to-text accuracy is measured on a small made-up phrase set; see [docs/evaluation.md](docs/evaluation.md).

## Licence and credits

- Code: MIT, see [LICENSE](LICENSE). Copyright (c) 2026 Shauryavardhan and Tanmay.
- Data and third-party components keep their own licences, notably the DDInter 2.0 interaction data (CC BY-NC-SA 4.0, non-commercial) and the LGPL-3.0 MP3 encoder: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [data/LICENSES.md](data/LICENSES.md).
- Credits: team Said & Done. Built by Shauryavardhan and Tanmay.
