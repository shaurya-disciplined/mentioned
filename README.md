# Mentioned

*Just mention it.* Voice-first health companion for India: remembers **Body** (symptoms, medicines, allergies, reports, visits) and **Mind** (check-ins, themes, therapy) to help you prepare for a visit and catch what goes unmentioned during it. English, Hindi, Hinglish. Adults 18+; no diagnosis or medical advice — your doctor's or therapist's judgement comes first.

## Quick start (live link or one command)

- **Fastest judge path (live deploy):** Open **[https://mentioned-web.pages.dev](https://mentioned-web.pages.dev)** — no Docker or local keys needed.
- **Local Docker (one command):**

```bash
docker compose up --build
```

Open **http://localhost:3000**. With no `.env` or local keys, Docker relays AI requests to `https://mentioned-web.pages.dev`, so keyless Docker uses the hosted AI. If `"AI is busy. Try again in a moment."` appears there, the hosted daily cap or rate limit was reached.

- **Use your own keys:** `cp .env.example .env` (gitignored — never commit keys), set `RAPIDROUTER_API_KEY=<your-key>` (and optional `SARVAM_API_KEY` for spoken questions), and re-run `docker compose up --build`.
- **Turn the relay off in Docker (local-only, AI off):** `HOSTED_API_URL=none docker compose up --build` (or set `HOSTED_API_URL=none` in `.env`).
- **Privacy:** On the live site, and in Docker with no local key, AI actions send audio, transcripts, and the task-scoped slices listed in [Privacy and data handling](#privacy-and-data-handling) through the hosted Cloudflare deploy to the AI provider. Health records themselves remain in your browser's IndexedDB.

## 5-minute judge path

1. **Home, threads & Medicines *(on-device)*:** On **Home**, tap **Talk to Mom**. The side panel (the menu button on a phone) lists every past conversation as a thread. Open one, and **Edit or delete** takes you to its record in **Memory**. Then open **Medicines** from the side panel.
   See recent entries, **Next visit**, and **Listed clash** cards (`Telma 40` + `Combiflam` Moderate clash via **DDInter 2.0**).
2. **Upload + Visit *(uses AI; no microphone needed)*:** Tap the **paperclip** in the Body chat to open **Upload**, pick [`fixtures/audio/visit-real.wav`](fixtures/audio/visit-real.wav), tick **"I asked my doctor and they agreed to recording."**, choose **Physician follow-up — lab review & BP check**, tap **Transcribe and check visit** → **Open in Visit**.
   See **Before you leave** (3 Moderate clashes, unmentioned items, all 4 open brief questions; wording varies) and **After the visit** notes.
3. **Talk *(uses AI for voice/follow-ups)*:** In the Body chat (**New chat**), tap **Record**/**Stop** or type in **Your words** → **Send**.
   After the follow-ups, the record saves on your device and you confirm any new medicine. If AI is busy or off: **Retry** or **Save as a plain note**.
4. **Mind *(timeline is on-device; check-in, Patterns, and Therapy use AI)*:** Tap **Mind** (the Body / Mind switch in the side panel; on a phone, open it with the menu button) to start a **Mind check-in**, or open **Patterns** (**Look for patterns**), or **Therapy session**.
   See the check-in conversation, observations with **Themes over time**, and the therapy brief.
5. **Settings *(on-device)*:** Open **Settings** to switch **English** / **Hindi** / **Hinglish**, toggle voice/clash checks, or **Export** / **Restore sample**.
   See AI/voice availability, JSON export, and sample reset controls.

---

## What works on-device vs when AI is off

### Works on-device even when AI is off
- **Preloaded made-up sample profile** so you can explore every screen immediately.
- **Home** (Body & Mind recent items and next planned visit/session) and **Memory** (filter, view, edit, and delete symptoms, medicines, visits, reports, and allergies).
- **Medicines** (add, edit, delete; instant local lookup across 149 Indian brand products and 107 generics such as `Combiflam`, `Dolo 650`, `Ecosprin 75`, `Telma 40`; pairwise **DDInter 2.0** clash checks with severity and *"Ask your doctor..."* framing; duplicate-ingredient warnings).
- **Patterns** check-in timeline (view, edit, delete) and **Themes over time**.
- **Settings** (language switch, voice/clash toggles, Export JSON, Start fresh, Delete everything, Restore sample, Check again).
- **On-device crisis safety banner:** typing or saving self-harm phrases immediately shows **Tele-MANAS 14416** and **Emergency 112** (`tel:14416`, `tel:112`) and pauses interview/session flows without waiting for a server.

### When AI is off or capped
In Docker Compose, `HOSTED_API_URL` defaults to `https://mentioned-web.pages.dev` so keyless runs relay to the hosted AI; set `HOSTED_API_URL=none` to keep AI off in Docker. When running `npm start` directly without Docker, AI is off when neither `RAPIDROUTER_API_KEY` nor `HOSTED_API_URL` is set. On the live site or keyless Docker, `"AI is busy. Try again in a moment."` means the hosted daily cap or rate limit was reached (or upstream is temporarily unavailable). When AI is off:
- **Settings → About** displays `"AI is not available right now."`
- **Voice transcription** (`Record` in Tell, Mind check-in, Visit, Therapy session, and `Upload`) and **AI interviews/summaries** (`Tell` follow-ups, `Mind check-in` follow-ups, `Look for patterns`, `Create brief from history` / `Refresh brief`, `Before you leave` Catch, `After the visit`, `Therapy` prepare / `Pause check` / `Session notes`, and `Research mode` PubMed/Europe PMC summaries) return `"AI is busy. Try again in a moment."` Only **Tell** and **Mind check-in** offer **Retry** and **Save as a plain note** for typed words.
- **Adding an unknown medicine** (not in the 149-brand / 107-generic catalog) shows `"AI is busy. Try again in a moment. You can still save the name as you typed it."` Local catalog brands confirm and save without calling AI.

### Optional voice output (`SARVAM_API_KEY`)
- Without `SARVAM_API_KEY` on the serving server, **Settings** shows `"Voice is not available. Questions stay on screen as text."`, and Tell / Mind check-in display questions as text.
- With `SARVAM_API_KEY` and **Speak questions** enabled in Settings, interview questions are spoken using Sarvam TTS (`bulbul:v3`).

---

## Live Visit via phone speaker and sample clip details

### Live Visit via phone speaker + laptop mic
If you already ran **Upload** on the sample's upcoming visit (which marks it `completed`, no longer upcoming), or changed the sample, first use **Settings → Restore sample**.

1. Open **Visit**, select the upcoming **Physician follow-up — lab review & BP check** visit, review **One-page visit brief** (tap **Refresh brief** or **Create brief from history**, and add/edit items if needed), and tap **Consent & record**.
2. Tick **"I asked my doctor and they agreed to recording."** and tap **Start recording**.
3. Play [`fixtures/audio/visit-real.wav`](fixtures/audio/visit-real.wav) (**72.95 seconds**) from a phone placed next to your laptop microphone. Watch the live transcript, **Pause** / **Resume**, and **Pause check (N left)** update during playback.
4. When the clip ends, tap **End visit** to run full-pass transcription, **Before you leave** catch report, and **After the visit** extraction.

### What `fixtures/audio/visit-real.wav` contains & what Catch shows
- **Synthetic & made up:** Generated with Windows SAPI voices (`Microsoft David Desktop` and `Microsoft Zira Desktop`); all content is fictional.
- **Dialogue summary:** Patient reports 10 days of neck stiffness, morning lightheadedness twice this week on standing, taking `Thyronorm 50mcg` (empty stomach), `Telma 40` (after breakfast), and `Combiflam` at night, plus a `TSH 4.8` result. Doctor notes BP `132/84`, prescribes `Voveran SR 100` (5 days) and a weekly `Vitamin D3` sachet, continues `Thyronorm`, and asks for follow-up in 2 weeks.
- **What you see on the untouched sample profile** (exact AI wording varies; **Refresh brief** changes the brief list):
  - **Before you leave (`Catch`) checks the visit's saved brief**, not older Body Memory entries (`Pet mein jalan` acidity and `Afternoon thakan` tiredness are not in the default sample brief unless regenerated with **Refresh brief**).
  - **Logged things never mentioned:** left-finger tingling, night calf cramps, Vitamin D 19 ng/mL, LDL 118 mg/dL, and HbA1c 5.5% / fasting glucose 96 mg/dL.
  - **Questions still unasked:** all four open brief questions (`Combiflam` safer option with `Telma 40`, `Thyronorm` timing/dose for `TSH 4.8`, `Vitamin D 19` supplement, and morning `chakkar` vs BP/`Telma 40`).
  - **Clashes shown (3 Moderate clashes in DDInter 2.0):** `Telma 40` + `Combiflam`, `Voveran SR 100` + `Telma 40`, and `Voveran SR 100` + `Combiflam`.

See [`fixtures/README.md`](fixtures/README.md) for the full transcript and all other audio fixtures.

---

## Every screen

Navigation is at the **top** of the page: the **Body | Mind** switch on the top right updates the primary links directly below it (tapping **Mind** only changes those links; it does not open a Mind page).

- **Home (Body):** The story of one visit on a thread, holding your real records: *"Just mention it"* or **Talk to Mom** (both open the chat), your latest entries, and the next visit (**Open visit**).
- **Threads:** Every chat that saves a record keeps its messages on that record, on this device. Open it from the side panel. Deleting the record deletes its messages. **New chat** asks first if something isn't saved.
- **Tell:** Tap **Record** (speak, then **Stop**) or type in **Your words** and tap **Send**. After follow-ups finish, your record saves locally; if you mentioned a medicine not yet on your list, confirm with **Save this match**, **Use \<name\>**, **Save the name as typed**, or **Leave this off the list**. Tap **Another mention** to start a new entry.
- **Medicines:** View **Listed clash** cards (with **DDInter 2.0** links and *"Ask your doctor..."* guidance) and **Other results (N)** disclosure. Add a medicine and tap **Check this medicine**, or **Edit** / **Delete** existing items.
- **Memory:** Filter the timeline with **Symptoms**, **Medicines**, **Visits**, and **Reports**, or **View** / **Edit** / **Delete** any record and **Allergies**.
- **Visit:**
  - **Prepare:** Review **One-page visit brief**, tap **Refresh brief** (or **Create brief from history**), add/edit items, then tap **Consent & record**.
  - **Record:** Tick **"I asked my doctor and they agreed to recording."**, then tap **Start recording**. During the visit you see the live transcript, **Pause** / **Resume**, and **Pause check (N left)**.
  - **Before you leave & After the visit:** Tap **End visit**. Review **Before you leave** (clashes, unmentioned items, unasked questions, **better answers from history**), edit **After the visit** prescriptions/instructions/follow-up, and tap **Save to memory**. Toggle **Research mode** and tap **Look this up** on an item to query PubMed & Europe PMC.
- **Upload:** Alternative to live mic recording (no microphone needed). Pick an **Audio file** (accepted formats: M4A, MP3, WAV, WebM, or OGG up to 20 minutes; [`fixtures/audio/en-full.mp3`](fixtures/audio/en-full.mp3) is included for a quick 3.5-second test), tick **"I asked my doctor and they agreed to recording."**, choose a **Visit** (or create a new one), and tap **Transcribe and check visit**. Once done, tap **Open in Visit** or save directly below.
- **Mind (tap `Mind` at the top, then choose a link below):**
  - **Mind check-in:** Speak (**Record** / **Stop**) or type in **Your words** (**Send**). Saves mood, sleep, energy, stress, themes, and summary locally.
  - **Patterns:** Tap **Look for patterns** to see observations with compact check-in date chips (tap **+N more** if an observation links more than 3 check-ins), **Themes over time**, and the full **Check-in timeline** (**View**, **Edit**, **Delete**).
  - **Therapy session:** Create or choose a session (**+ New session** / **Create brief from history**), confirm therapist consent (**"I asked my therapist and they agreed to recording."**), **Start recording**, check **Pause check**, and **End session** for **Session notes**, **Topics not reached**, **What your therapist suggested trying**, and a **Reflection prompt**.
- **Settings:** Change language (**English**, **Hindi**, **Hinglish**), toggle **Speak questions** or **Check medicine clashes**, **Export** JSON, **Start fresh**, **Delete everything**, **Restore sample**, or **Check again**.

---

## Sample profile and starting fresh

- On first run in a fresh browser, Mentioned seeds a fictional 6-week diary (`core/store/sample-profile.ts`) in Hinglish, marked with: *"Made-up sample data. Not your record."* Sample threads show a summary only, because there was no real conversation to keep.
  - Current medicines: `Thyronorm 50mcg`, `Telma 40`, `Combiflam` (`Telma 40` + `Combiflam` triggers a real Moderate clash).
  - Stopped medicines: `Pan D` (10-day course), `Azithral 500mg` (5-day course).
  - Allergy: `Amoxicillin` (hives).
  - Five symptoms (including morning chakkar, neck stiffness, left finger tingling & night calf cramps, acidity, afternoon fatigue), a routine blood panel report, a past visit, an upcoming planned visit with 4 questions and a brief, 16 Mind check-ins, and 3 therapy sessions (2 completed, 1 planned).
- To clear the sample and enter your own notes: open **Settings** → **Start fresh** (clears records and audio, keeps settings) or **Delete everything** (also resets settings). Use **Restore sample** to bring the sample back.

---

## Known limits

- **Voice output requires `SARVAM_API_KEY`:** Without it on the serving server, questions stay on screen as text. Browser-native speech synthesis and speech recognition APIs are intentionally unused and banned.
- **20-minute recording limit:** Live Visit and Therapy recordings are capped at 20 minutes (`VISIT_MAX_MS`), and full-pass MP3 segments are capped at 3 minutes each (`FULL_PASS_MAX_SECONDS`).
- **On-device storage:** Clearing browser site data deletes all stored records unless exported first via **Settings → Export**.

---

## AI models and fallbacks

All AI model calls go through Rapid Router (`AI_PROVIDER_BASE_URL`, default `https://rapidrouter.ai/api/v1`) from the server (`server/src/config.ts`):

| Role | Primary model | Backup / gate | Notes |
| :--- | :--- | :--- | :--- |
| Speech activity gate | `google/gemini-3.5-flash-lite` | — | Runs beside STT. A "no speech" answer stops the transcription and discards its text. |
| Live chunk STT (<= 15 s WAV) | `google/gemini-3.8-flash` | — | Runs in parallel with the speech gate. |
| Full-pass STT (<= 3 min MP3/WAV) | `google/gemini-3.8-flash` | — | The browser splits a recording into about four parts and sends them together. Speaker-labelled (`doctor` / `patient` / `other`). |
| `tellTurn` & `mindTurn` | `deepinfra/deepseek-ai/deepseek-v4.1-flash` | `anthropic/claude-haiku-5-5` | Parallel `safetyScreen` has a **3 s** grace window (`SCREEN_GRACE_MS`) once the turn is ready. |
| `visitPrepare`, `visitCatch` & `visitAfter` | `google/gemini-3.8-flash` | `anthropic/claude-haiku-5-5` | Someone is waiting on these after a visit, so they use the faster model. |
| All other reasoning tasks | `anthropic/claude-haiku-5-5` | `deepinfra/deepseek-ai/deepseek-v4.1-flash` | Includes `visitChecklist`, `mindPatterns`, `therapyPrepare`, `sessionCheck`, `sessionAfter`, `medicineNormalise`, `safetyScreen`, `researchLookup`. |
| Voice output (optional) | Sarvam `bulbul:v3` (`shubh`) | Text on screen | Active only when `SARVAM_API_KEY` is set. |

- Override primary reasoning model across all tasks with `AI_REASONING_PROVIDER=haiku` or `deepseek`.
- When upstream models are down, rate-limited, or over `DAILY_BUDGET_USD`, the server returns typed `503 ai_busy` (`"AI is busy. Try again in a moment."`) with `Retry-After`, and the UI preserves all user words and audio for retry (**Tell** and **Mind check-in** also offer **Save as a plain note**).

---

## Local Node commands

```bash
npm ci
npm run check
npm start
```

- `npm start` serves the built app and `/api` on **http://127.0.0.1:3000** (after editing `.env`, run `npm run build && npm start`). Unlike Docker Compose, `npm start` leaves `HOSTED_API_URL` unset unless you set it in `.env` or your shell.
- `npm run dev` starts the Vite web dev server on `:3000` for UI work only (it does not serve `/api`).
- `npm run check` runs `typecheck`, `lint`, `test` (Node + Web unit tests), `build`, and `ban` (verifies banned browser speech APIs never appear in source or built bundles).

---

## Privacy and data handling

The live site (`https://mentioned-web.pages.dev`), and keyless Docker (`docker compose up --build` with **no local `RAPIDROUTER_API_KEY`**), send your audio, transcripts, and the task-scoped slices listed below from your machine through the hosted Cloudflare deploy (Pages + Worker) to the AI provider (Rapid Router) when you trigger an AI action. To run Docker with no hosted relay, run `HOSTED_API_URL=none docker compose up --build` (or set `RAPIDROUTER_API_KEY` in `.env` so your local container calls Rapid Router directly).

| Data | Where it lives | Sent to server / third-party AI? | Server storage / logging |
| :--- | :--- | :--- | :--- |
| Health records, visits, check-ins, therapy sessions, settings | Browser IndexedDB (`mentioned-health-store`, plus local draft DBs `mentioned-tell-draft`, `mentioned-mind-draft`, `mentioned-therapy-prep`, `mentioned-therapy-after-state`) | **Yes, task-scoped slices when you trigger an AI action** (via our server — or, in keyless Docker, via the hosted Cloudflare deploy — to Rapid Router):<br>• **Tell (`/api/tell/turn`):** language, turns, and active medicine names (`knownMedicineNames`).<br>• **Mind check-in (`/api/mind/turn`):** language and turns.<br>• **Mind Patterns (`/api/mind/patterns`):** language and up to 90 Mind check-ins (`summary`, `mood`, `sleep`, `energy`, `stress`, `themes`, date).<br>• **Therapy prepare (`/api/therapy/prepare`):** language, topic IDs, Mind check-ins, **and your current (unstopped) medicine list** (name, dose, timing, start date via `buildHistoryDigest("mind")`). Body symptoms, reports, allergies, stopped medicines, and past visits are **excluded (`[]`)**.<br>• **Visit prepare & Catch (`/api/visit/prepare`, `/api/visit/catch`):** language, Body entries & lab reports, active medicines, allergies, and completed past visits (`buildHistoryDigest("body")`; Mind check-ins & stopped medicines excluded). `visitCatch` also sends active medicine names/generics, allergies, brief items, and visit transcript segments. | **None.** Server stores zero health data and logs only JSON metrics (`task`, `bytes`, `ms`, `status`, optional `inTokens`, `outTokens`). |
| Recorded audio & live/saved transcripts | Browser IndexedDB (`mentioned-health-store`) while recording, uploading, or retrying; audio is deleted after full transcription succeeds or when discarded. Saved transcripts stay inside visit/therapy records on-device. | **Yes, when transcribing or checking transcripts** (via our server — or, in keyless Docker, via the hosted Cloudflare deploy — to Rapid Router):<br>• **STT (`/api/stt/live`, `/api/stt/full`):** live WAV chunks (`<= 15 s`) and full-pass MP3/WAV segments (`<= 3 min`) plus up to 40 vocabulary hints (`buildSttHints`: your active medicine names — loaded from IndexedDB even on Mind check-in / Therapy audio when explicit names are omitted — plus curated common Indian medicine names).<br>• **Safety screen (`/api/safety/screen`):** user turn/transcript text from Tell, Mind check-in, Visit (live chunks + post-visit), and Therapy (post-session).<br>• **Live/post-visit & session tasks:** transcript segments and brief/topic items go to `visitChecklist`, `visitAfter`, `visitCatch`, `sessionCheck`, and `sessionAfter`. | **None.** Audio and transcripts are not stored on the server. |
| Optional voice output (TTS) | Played via temporary in-memory object URL only while active | **Yes, only when `SARVAM_API_KEY` is set on the serving server and spoken questions are enabled:** the interview question text and language go to `/api/voice` → Sarvam TTS (`bulbul:v3`). | **None.** |
| Medicine catalog & DDInter clashes | Bundled in the web app (`core/meds/data/`) | **No** for local brand/generic lookup (149 Indian brands, 107 generics) and pairwise DDInter 2.0 / duplicate-ingredient checks. **Only** unmatched medicine names call `/api/meds/normalise` with the typed phrase + language. | **None.** |
| Research mode queries | Displayed on screen in After the visit; server caches abstracts in memory (`CACHE_MAX = 64`) | When **Research mode** is enabled and you click **Look this up**, the **item's claim text** (+ language) goes to our server (or hosted Cloudflare deploy in keyless Docker) (`POST /api/research/lookup`) and an AI model to derive 1–3 search terms and later summarise matching abstracts. **Only those derived search terms** go to **NCBI PubMed** and **Europe PMC**. | **In-memory abstract cache only** (keyed by `language\|terms`, up to 64 entries per server instance/isolate). |
| DeepSeek routing | — | Routed via `AI_PROVIDER_BASE_URL` (Rapid Router) to `deepinfra/deepseek-ai/deepseek-v4.1-flash`. **DeepSeek's own China-hosted API is never used.** | **None.** |

---

## Cost and budget check (estimates)

Derived from the server price table (`server/src/provider/prices.ts`) at **₹93.15 per US dollar** ([ExchangeRate-API](https://www.exchangerate-api.com), `https://open.er-api.com/v6/latest/USD`, rate dated **30 November 2026**), calibrated against real server logs from running `fixtures/audio/visit-real.wav` (73 s) against the sample profile and from `npm run smoke:real` (`visitPrepare` / short synthetic `mindTurn` baselines):

| Rate table (`server/src/provider/prices.ts`) | Input (₹ / 1M tokens) | Output (₹ / 1M tokens) |
| :--- | :--- | :--- |
| `google/gemini-3.5-flash-lite` (speech gate) | ₹27.95 | ₹232.88 |
| `google/gemini-3.8-flash` (live & full STT, visit tasks) | ₹69.86 | ₹349.31 |
| `anthropic/claude-haiku-5-5` | ₹9.32 | ₹46.58 |
| `deepinfra/deepseek-ai/deepseek-v4.1-flash` | ₹13.04 | ₹39.12 |

**Measured token baselines:**
- **Real 73 s clip + sample profile server logs:**
  - `liveStt` (gate + STT combined, per ~8 s chunk): `866–947` in, `38–54` out (`~₹0.056`/chunk assuming ~50/50 gate/STT input split; `~₹0.079` upper bound at STT rate)
  - `safetyScreen`: `~515` in, `~14` out (`~₹0.0055`/call; runs alongside every live Visit chunk and at Visit/Therapy end, plus per Tell/Mind turn inside `alongsideScreen`)
  - `visitChecklist`: `1,170–1,600` in, `310–920` out in the 73 s clip, **growing with cumulative transcript length**
  - `fullStt` (gate + STT combined, 73 s clip): `2,770–2,845` in, `510–680` out (`~₹0.34`/73 s assuming ~50/50 gate/STT input split)
  - `visitAfter`: `1,360–1,570` in, `1,240–1,470` out (`~₹0.076`)
  - `visitCatch`: `6,070–6,260` in, `2,000–2,780` out (`~₹0.17`)
  - `therapyPrepare`: `3,784` in, `1,587` out (`~₹0.11`)
  - `mindPatterns`: `2,184` in, `1,551` out (`~₹0.093`)
  - `tellTurn`: `~890` in, `~125` out (`~₹0.017`/turn)
- **Synthetic `npm run smoke:real` baseline (not 73 s clip):** `visitPrepare` logged `944–955` in, `1,114–1,186` out (`~₹0.062`); `mindTurn` on short smoke prompts logged `598–666` in, `263–573` out (`~₹0.024`).

**Scaling assumptions for 10-minute and 20-minute estimates:**
- `DEFAULT_LIVE_TARGET_CHUNK_MS = 8,000` (`75` chunks in 10 min; `150` chunks in 20 min).
- `fullStt` scales linearly by audio duration from the 73 s measurement (`× 600/73 = 8.22×` for 10 min; `× 16.44×` for 20 min).
- Live Visit runs `safetyScreen` (`LiveSafetyMonitor`, >= 6 s throttle) and `visitChecklist` (`ChecklistScheduler`, >= 6 s throttle) once per ~8 s chunk arrival (`~75` live calls each in 10 min + `1` post-visit `safetyScreen`); cumulative transcript tokens grow at ~400 inTokens/min (`visitChecklist` avg ~`3,000` in / `~750` out over 10 min, `safetyScreen` avg ~`2,000` in / `14` out). Live Therapy runs `sessionCheck` (~`150` calls in 20 min, avg ~`4,500` in / `~500` out) and runs `safetyScreen` once at the end rather than per live chunk.

| Flow | Estimated INR | Est. capacity at ₹93.15/day |
| :--- | :--- | :--- |
| **1 Tell** (3 typed turns, incl. safety screen) | **~₹0.07** | >1,000 Tells / day |
| **1 Tell** (1 spoken ~10 s + 2 typed turns) | **~₹0.16** | ~550 Tells / day |
| **1 Tell** (3 spoken turns, ~10 s each) | **~₹0.37** | ~250 Tells / day |
| **1 Mind check-in** (3 typed turns, smoke+real baseline) | **~₹0.09** | >1,000 check-ins / day |
| **1 Mind check-in** (3 spoken turns) | **~₹0.39** | ~230 check-ins / day |
| **Mind Patterns / Therapy prepare** (1 call each, sample profile) | **~₹0.09–₹0.11** | ~850–1,000 calls / day |
| **1 ten-minute Live Visit** (75 live chunks + safety + checklist + 10m fullStt + prepare/after/catch) | **~₹12–₹15** | **~6–7 live visits / day** |
| **1 ten-minute Upload Visit** (10m fullStt + prepare/after/catch + safety) | **~₹3.90** | **~23 uploads / day** |
| **1 twenty-minute Live Therapy session** (at the 20-min live cap; prepare + 150 chunks/checks + 20m fullStt + after) | **~₹22–₹25** | **~3–4 full 20-min sessions / day** (`~7–8` for 10-min) |

**Public demo suitability (`DAILY_BUDGET_USD=1`, `RATE_LIMIT_PER_MINUTE=60`):**

These are the server defaults. The hosted Worker runs with `DAILY_BUDGET_USD=1.61` (about **₹150** a day), `IP_DAILY_BUDGET_USD=0.54` (about **₹50** per IP per day) and `RATE_LIMIT_PER_MINUTE=60`.

- **Per-IP rate limit:** A live Visit recording sends **about 3 requests per ~8 s chunk** (`liveStt`, `safetyScreen`, `visitChecklist`), i.e., **~22–25 requests/minute** (up to ~30/min near the 6 s interval floor). At default `RATE_LIMIT_PER_MINUTE=60`, **one public IP supports at most ~2 concurrent live Visit recordings** (a 3rd starts hitting rate-limit `503`/`429` errors). On shared venue Wi-Fi where many judges share one public IP, raise `RATE_LIMIT_PER_MINUTE` (up to `600`, e.g., `240` or `600`).
- **Daily budget:** `DAILY_BUDGET_USD=1` (the default) is a cap of **₹93.15** a day at that rate — the number you put in the variable counts US dollars. It protects against runaway keys and easily covers an individual judge's tour; for a multi-judge demo day with live 10–20 minute recordings, raise `DAILY_BUDGET_USD` (e.g., to `5` = **₹465.75** or `10` = **₹931.50**).

---

## Hosted deploy (Cloudflare Workers + Pages)

Live app: **[https://mentioned-web.pages.dev](https://mentioned-web.pages.dev)** (`/api/health` returns `ok`).

### Architecture
- **API Worker (`wrangler.jsonc`):** Deploys `server/dist/worker.js` with the `Limits` Durable Object for global daily budget and per-IP rate limiting, `"workers_dev": false` and `"preview_urls": false` (public `workers.dev` and preview URLs disabled so the Worker is only reachable through Pages), and `"keep_vars": true` so dashboard-set plain-text variables are preserved on subsequent deploys unless explicitly overridden with `--var`.
- **Web on Cloudflare Pages (`pages/`):** Serves `web/dist` with `web/dist/_headers` (matching CSP `connect-src 'self'`, `worker-src 'self'`, `media-src 'self' blob:`, and `Permissions-Policy: microphone=(self), camera=(), geolocation=()`).
- **Same-origin `/api/*` routing and `Origin` guard (`pages/functions/api/[[path]].ts`):**
  - Before forwarding on either path, the Pages Function checks any `Origin` header: requests with no `Origin` (such as the Docker relay or `curl`) and requests from `https://mentioned-web.pages.dev`, `https://<preview>.mentioned-web.pages.dev`, or the request's own origin (for local `wrangler pages dev`) pass; cross-site or `null` origins receive `403` (`invalid_request`).
  - **Production path:** `pages/wrangler.jsonc` configures the **`API` Service Binding** to Worker `"mentioned"`. Requests to `/api/*` stay edge-internal and preserve each visitor's `cf-connecting-ip` for per-IP rate limiting.
  - **`HOSTED_API_URL` fallback (split-host / local preview):** If `HOSTED_API_URL` is set on Pages, it is used instead of the Service Binding and `pages/functions/api/[[path]].ts` proxies via `fetch` to that origin. Because the upstream Worker then sees the Pages proxy's address rather than the visitor's `cf-connecting-ip`, **all visitors share a single per-IP rate-limit bucket** under this fallback.
- **Hosted Worker limits:** Deployed with `DAILY_BUDGET_USD=1.61` (counting US dollars — about **₹150** at the **₹93.15** rate above), `IP_DAILY_BUDGET_USD=0.54` (about **₹50**) and `RATE_LIMIT_PER_MINUTE=60`.

### Secrets, variables, and one-time Pages project setup
1. Authenticate Wrangler (`npx wrangler login` or `CLOUDFLARE_API_TOKEN` in your shell).
2. **One-time Pages project creation (required before the first non-interactive Pages deploy):**
   ```bash
   npx wrangler pages project create mentioned-web --production-branch main
   ```
3. Set Worker secrets in your shell environment when running `scripts/deploy-hosted.mjs --confirm` (they are uploaded via `wrangler secret put` **after** the Worker is deployed so non-interactive deploys never prompt to create the Worker):
   - `RAPIDROUTER_API_KEY` (required for AI)
   - `SARVAM_API_KEY` (optional, for TTS voice output)
4. Optional non-secret Worker variables (set in the deploy shell so `--var` passes them, or in the Cloudflare Worker dashboard where `"keep_vars": true` in `wrangler.jsonc` preserves them across future deploys):
   - `AI_PROVIDER_BASE_URL` (defaults to `https://rapidrouter.ai/api/v1`)
   - `AI_REASONING_PROVIDER` (empty = task table; `haiku` or `deepseek`)
   - `DAILY_BUDGET_USD` (server default `1`; hosted Worker set to `3`)
   - `IP_DAILY_BUDGET_USD` (most one client IP may spend per UTC day; default 10% of `DAILY_BUDGET_USD`, never above it)
   - `RATE_LIMIT_PER_MINUTE` (server default `60`, max `600`; hosted Worker set to `60`)

### Deploy command
Running without `--confirm` prints the full ordered plan (including the one-time `pages project create` command) and refuses to deploy:
```bash
node scripts/deploy-hosted.mjs
```
When ready to deploy for real, pass `--confirm` (and optional `--pages-project` / `--branch`):
```bash
node scripts/deploy-hosted.mjs --confirm --pages-project mentioned-web
```
Order executed with `--confirm`: build (`npm run build`) → deploy API Worker (`wrangler.jsonc`, `"keep_vars": true`) → sync Worker secrets via `wrangler secret put` stdin (never prints secret values) → deploy Cloudflare Pages (`pages/`).

### Pointing Docker at the hosted API
With no `.env` or overrides, `docker compose up --build` already sets `HOSTED_API_URL` to `https://mentioned-web.pages.dev` (through Pages, since `workers_dev` is off on the Worker). To point Docker at a different origin or turn the relay off:
```bash
HOSTED_API_URL=none docker compose up --build
```

### Verification status
- **Hosted deploy (30 November 2026):** Deployed Cloudflare Pages (`https://mentioned-web.pages.dev`) and Worker `mentioned` connected via the `API` Service Binding with `DAILY_BUDGET_USD=1.61`, `IP_DAILY_BUDGET_USD=0.54` and `RATE_LIMIT_PER_MINUTE=60`; `/api/health` returns `ok`.
- **Verified locally:**
  - `wrangler dev` (Worker) + `wrangler pages dev` (Pages serving `web/dist`, `_headers`, and `pages/functions/api/[[path]].ts`) tested in headless Chromium: `/` and `/tell` return `200` with full CSP and `Permissions-Policy` headers; same-origin browser `fetch('/api/...')` succeeds through Pages → Worker with zero CSP errors, while cross-site `Origin` requests return `403`.
  - `node scripts/deploy-hosted.mjs` verified by unit tests (`scripts/deploy-hosted.test.ts`): refuses without `--confirm`, prints the plan, and never prints secrets.

---

## Licences and credits

- **Application code:** MIT License ([`LICENSE`](LICENSE)).
- **Fonts (self-hosted):** [Eczar](https://github.com/rosettatype/eczar) (Rosetta Type) for display, [Anek Latin](https://github.com/EkType/Anek) (Ek Type) for text and [Noto Sans Devanagari](https://github.com/notofonts/devanagari) (Google) for Hindi text, all under the SIL Open Font License 1.1, files and licence texts in [`web/src/assets/fonts`](web/src/assets/fonts) (packaged by Fontsource). The thread line, mark and icons are drawn for this project in SVG and CSS; no stock or third-party images ship.
- **Drug-drug interactions:** [DDInter 2.0](https://ddinter2.scbdd.com/) (CBDD, Central South University), licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). `core/meds/data/interactions.json` remains under **CC BY-NC-SA 4.0** ([`data/LICENSES.md`](data/LICENSES.md)).
- **ATC classifications:** U.S. National Library of Medicine (NLM) [RxNav & RxClass](https://rxnav.nlm.nih.gov/) APIs (U.S. Government public domain data, fetched at build time).
- **Indian brand monograph verification:** Public product pages from Netmeds India and PharmEasy India verified at build time ([`data/verification_records.json`](data/verification_records.json)).
- **Evaluated and excluded from the data build:** Jan Aushadhi / NLEM and DailyMed / openFDA (lacked pairwise interaction tables or Indian brand variants; see [`data/README.md`](data/README.md)).
- **Runtime biomedical literature search (Research mode):** [NCBI PubMed](https://pubmed.ncbi.nlm.nih.gov/) and [Europe PMC](https://europepmc.org/).
