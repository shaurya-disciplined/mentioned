# Mentioned

*Just mention it.* A voice-first health companion for people in India. It remembers your **Body** (symptoms, medicines, allergies, reports, doctor visits) and your **Mind** (check-ins, themes, therapy sessions), and helps you prepare for and catch what goes unmentioned during a visit. English, Hindi, and Hinglish.

Mentioned is for adults 18 and older. It does not diagnose or give medical advice — your doctor's or therapist's judgement comes first.

---

## Quick start (Docker, no `.env` required)

```bash
docker compose up --build
```

Open **http://localhost:3000**.

### Local Node commands

```bash
npm ci
npm run check
npm start
```

- `npm start` serves the built app and `/api` on **http://127.0.0.1:3000**.
- `npm run dev` starts the Vite web dev server on `:3000` for UI work only (it does not serve `/api`).
- `npm run check` runs `typecheck`, `lint`, `test` (Node + Web unit tests), `build`, and `ban` (verifies banned browser speech APIs never appear in source or built bundles).

---

## What works with no AI key vs what needs a key

The app starts and loads with no `.env` file and no API keys.

### Works without any key
- **Preloaded made-up sample profile** so you can explore every screen immediately (marked with: *"This is a made-up sample, so you can look around. It is not your record."*).
- **Home** (Body & Mind recent items and next planned visit/session).
- **Memory** (filter by Symptoms, Medicines, Visits, Reports; view, edit, and delete entries, medicines, visits, reports, and allergies).
- **Medicines** (add, edit, delete; instant local lookup across 149 Indian brand products and 107 generics; pairwise **DDInter 2.0** clash checks with severity and *"Ask your doctor..."* framing; duplicate-ingredient warnings).
- **Patterns** check-in timeline (view, edit, delete check-ins) and **Themes over time**.
- **Settings** (switch English / Hindi / Hinglish, toggle voice questions and clash checks, Export JSON, Start fresh, Delete everything, Restore sample, Check again).
- **On-device crisis safety banner:** typing or saving self-harm phrases immediately shows **Tele-MANAS 14416** and **Emergency 112** (`tel:14416`, `tel:112`) and pauses interview/session flows without waiting for a server.

### Needs `RAPIDROUTER_API_KEY` (and what you see without it)
Without `RAPIDROUTER_API_KEY` (or when `HOSTED_API_URL` is unset):
- **Settings → About** displays `"AI is not available right now."`
- **Voice transcription** (`Record` in Tell, Mind check-in, Visit, Therapy session, and `Upload`) returns `"AI is busy. Try again in a moment."` Any words you typed stay on screen, and Tell / Mind check-in offer **Retry** and **Save as a plain note**.
- **AI interviews and summaries** (`Tell` follow-ups, `Mind check-in` follow-ups, `Look for patterns` observations, `Create brief from history` / `Refresh brief`, `Before you leave` Catch, `After the visit`, `Therapy` prepare / Pause check / Session notes, and `Research mode` PubMed/Europe PMC summaries) return `"AI is busy. Try again in a moment."`
- **Adding an unknown medicine** (not in the local 149-brand / 107-generic catalog) shows `"AI is busy. Try again in a moment. You can still save the name as you typed it."` Local catalog brands (such as `Combiflam`, `Dolo 650`, `Ecosprin 75`, `Telma 40`) confirm and save without calling AI.

### Optional voice output (`SARVAM_API_KEY`)
- Without `SARVAM_API_KEY`, **Settings** shows `"Voice is not available. Questions stay on screen as text."`, and Tell / Mind check-in display questions as text.
- With `SARVAM_API_KEY` and **Speak questions when voice is available** enabled in Settings, interview questions are spoken using Sarvam TTS (`bulbul:v3`).

---

## How to provide an API key

1. Copy `.env.example` to `.env` (`.env` is gitignored — never commit keys):
   ```bash
   cp .env.example .env
   ```
2. Set `RAPIDROUTER_API_KEY=<your-key>` in `.env` (and optionally `SARVAM_API_KEY=<your-key>`).
3. Start the app:
   - With Docker: `docker compose up --build`
   - With Node: `npm run build && npm start`

---

## 60-second tour (real screens and buttons)

Navigation is at the **top** of the page: a **Body | Mind** switch on the top right and primary links directly below it.

1. **Home (Body):** Shows *"Just mention it"* (goes to **Tell**), **Recent entries**, and **Next visit** (**Open visit**).
2. **Tell:** Tap **Record** (speak, then **Stop**) or type in **Your words** and tap **Send**. After follow-ups finish, your record saves locally; if you mentioned a medicine not yet on your list, confirm with **Save this match**, **Use \<name\>**, **Save the name as typed**, or **Leave this off the list**. Tap **Another mention** to start a new entry.
3. **Medicines:** View **Listed clash** cards (with **DDInter 2.0** links and *"Ask your doctor..."* guidance) and **Other results (N)** disclosure. Add a medicine and tap **Check this medicine**, or **Edit** / **Delete** existing items.
4. **Memory:** Filter the timeline with **Symptoms**, **Medicines**, **Visits**, and **Reports**, or **View** / **Edit** / **Delete** any record and **Allergies**.
5. **Visit:**
   - **Prepare:** Review **One-page visit brief**, tap **Refresh brief** (or **Create brief from history**), add/edit items, then tap **Consent & record**.
   - **Record:** Tick **"I asked my doctor and they agreed to recording."**, then tap **Start recording**. During the visit you see the live transcript, **Pause** / **Resume**, and **Pause check (N left)**.
   - **Before you leave & After the visit:** Tap **End visit**. Review **Before you leave** (clashes, unmentioned items, unasked questions, better answers from history), edit **After the visit** prescriptions/instructions/follow-up, and tap **Save to memory**. Toggle **Research mode** and tap **Look this up** on an item to query PubMed & Europe PMC.
6. **Upload:** Alternative to live mic recording. Pick an **Audio file**, tick **"I asked my doctor and they agreed to recording."**, choose a **Visit** (or create a new one), and tap **Transcribe and check visit**. Once done, tap **Open in Visit** or save directly below.
7. **Mind (switch to `Mind` at the top):**
   - **Mind check-in:** Speak (**Record** / **Stop**) or type in **Your words** (**Send**). Saves mood, sleep, energy, stress, themes, and summary locally.
   - **Patterns:** Tap **Look for patterns** to see observations with compact check-in date chips (tap **+N more** if an observation links more than 3 check-ins), **Themes over time**, and the full **Check-in timeline** (**View**, **Edit**, **Delete**).
   - **Therapy session:** Create or choose a session (**+ New session** / **Create brief from history**), confirm therapist consent (**"I asked my therapist and they agreed to recording."**), **Start recording**, check **Pause check**, and **End session** for **Session notes**, **Topics not reached**, **What your therapist suggested trying**, and a **Reflection prompt**.
8. **Settings:** Change language (**English**, **Hindi**, **Hinglish**), toggle **Speak questions when voice is available** or **Check medicine clashes**, **Export** JSON, **Start fresh**, **Delete everything**, **Restore sample**, or **Check again**.

---

## Running a Visit with the sample audio clip

### Option A: Live Visit via phone speaker + laptop mic
1. Open **Visit** on your laptop, open the upcoming **Physician follow-up — lab review & BP check** visit (or tap **Refresh brief** first if you added records in Tell), and tap **Consent & record**.
2. Tick **"I asked my doctor and they agreed to recording."** and tap **Start recording**.
3. Play [`fixtures/audio/visit-real.wav`](fixtures/audio/visit-real.wav) from a phone placed next to your laptop microphone (length: **72.95 seconds**).
4. Watch the live transcript and **Pause check (N left)** update during playback. When the clip ends, tap **End visit** to run the full-pass transcription, **Before you leave** catch report, and **After the visit** extraction.

### Option B: Upload screen (no microphone needed)
1. Open **Upload**.
2. Select [`fixtures/audio/visit-real.wav`](fixtures/audio/visit-real.wav) (or [`fixtures/audio/en-full.mp3`](fixtures/audio/en-full.mp3) for a quick 3.5-second test). Accepted formats: M4A, MP3, WAV, WebM, or OGG up to 20 minutes.
3. Tick **"I asked my doctor and they agreed to recording."**, choose the visit, and tap **Transcribe and check visit**.

### What `fixtures/audio/visit-real.wav` contains & what Catch shows
- **Synthetic & made up:** Generated with Windows SAPI voices (`Microsoft David Desktop` and `Microsoft Zira Desktop`); all content is fictional.
- **Dialogue summary:** Patient reports 10 days of neck stiffness, morning lightheadedness twice this week on standing, taking `Thyronorm 50mcg` (empty stomach), `Telma 40` (after breakfast), and `Combiflam` at night, plus a `TSH 4.8` result. Doctor notes BP `132/84`, prescribes `Voveran SR 100` (5 days) and a weekly `Vitamin D3` sachet, continues `Thyronorm`, and asks for follow-up in 2 weeks.
- **What you see on the untouched sample profile (exact AI wording varies; **Refresh brief** changes the brief list):**
  - **Before you leave (`Catch`) checks the visit's saved brief**, not older Body Memory entries (`Pet mein jalan` acidity and `Afternoon thakan` tiredness are not in the default sample brief unless regenerated with **Refresh brief**).
  - **Logged things never mentioned:** left-finger tingling, night calf cramps, Vitamin D 19 ng/mL, LDL 118 mg/dL, and HbA1c 5.5% / fasting glucose 96 mg/dL.
  - **Questions still unasked:** all four open brief questions (`Combiflam` safer option with `Telma 40`, `Thyronorm` timing/dose for `TSH 4.8`, `Vitamin D 19` supplement, and morning `chakkar` vs BP/`Telma 40`).
  - **Clashes shown (3 Moderate clashes in DDInter 2.0):** `Telma 40` + `Combiflam`, `Voveran SR 100` + `Telma 40`, and `Voveran SR 100` + `Combiflam`.

See [`fixtures/README.md`](fixtures/README.md) for the full transcript and all other audio fixtures.

---

## Privacy and data handling

| Data | Where it lives | Sent to server / third-party AI? | Server storage / logging |
| :--- | :--- | :--- | :--- |
| Health records, visits, check-ins, therapy sessions, settings | Browser IndexedDB (`mentioned-health-store`, plus local draft DBs `mentioned-tell-draft`, `mentioned-mind-draft`, `mentioned-therapy-prep`, `mentioned-therapy-after-state`) | **Yes, task-scoped slices when you trigger an AI action** (via our server to Rapid Router):<br>• **Tell (`/api/tell/turn`):** language, turns, and active medicine names (`knownMedicineNames`).<br>• **Mind check-in (`/api/mind/turn`):** language and turns.<br>• **Mind Patterns (`/api/mind/patterns`):** language and up to 90 Mind check-ins (`summary`, `mood`, `sleep`, `energy`, `stress`, `themes`, date).<br>• **Therapy prepare (`/api/therapy/prepare`):** language, topic IDs, Mind check-ins, **and your current (unstopped) medicine list** (name, dose, timing, start date via `buildHistoryDigest("mind")`). Body symptoms, reports, allergies, stopped medicines, and past visits are **excluded (`[]`)**.<br>• **Visit prepare & Catch (`/api/visit/prepare`, `/api/visit/catch`):** language, Body entries & lab reports, active medicines, allergies, and completed past visits (`buildHistoryDigest("body")`; Mind check-ins & stopped medicines excluded). `visitCatch` also sends active medicine names/generics, allergies, brief items, and visit transcript segments. | **None.** Server stores zero health data and logs only JSON metrics (`task`, `bytes`, `ms`, `status`, optional `inTokens`, `outTokens`). |
| Recorded audio & live/saved transcripts | Browser IndexedDB (`mentioned-health-store`) while recording, uploading, or retrying; audio is deleted after full transcription succeeds or when discarded. Saved transcripts stay inside visit/therapy records on-device. | **Yes, when transcribing or checking transcripts:**<br>• **STT (`/api/stt/live`, `/api/stt/full`):** live WAV chunks (`<= 15 s`) and full-pass MP3/WAV segments (`<= 3 min`) plus up to 40 vocabulary hints (`buildSttHints`: your active medicine names — loaded from IndexedDB even on Mind check-in / Therapy audio when explicit names are omitted — plus curated common Indian medicine names).<br>• **Safety screen (`/api/safety/screen`):** user turn/transcript text from Tell, Mind check-in, Visit (live chunks + post-visit), and Therapy (post-session).<br>• **Live/post-visit & session tasks:** transcript segments and brief/topic items go to `visitChecklist`, `visitAfter`, `visitCatch`, `sessionCheck`, and `sessionAfter`. | **None.** Audio and transcripts are not stored on the server. |
| Optional voice output (TTS) | Played via temporary in-memory object URL only while active | **Yes, only when `SARVAM_API_KEY` is set and spoken questions are enabled:** the interview question text and language go to `/api/voice` → Sarvam TTS (`bulbul:v3`). | **None.** |
| Medicine catalog & DDInter clashes | Bundled in the web app (`core/meds/data/`) | **No** for local brand/generic lookup (149 Indian brands, 107 generics) and pairwise DDInter 2.0 / duplicate-ingredient checks. **Only** unmatched medicine names call `/api/meds/normalise` with the typed phrase + language. | **None.** |
| Research mode queries | Displayed on screen in After the visit; server caches abstracts in memory (`CACHE_MAX = 64`) | When **Research mode** is enabled and you click **Look this up**, the **item's claim text** (+ language) goes to our server (`POST /api/research/lookup`) and an AI model to derive 1–3 search terms and later summarise matching abstracts. **Only those derived search terms** go to **NCBI PubMed** and **Europe PMC**. | **In-memory abstract cache only** (keyed by `language\|terms`, up to 64 entries per server instance/isolate). |
| DeepSeek routing | — | Routed via `AI_PROVIDER_BASE_URL` (Rapid Router) to `deepinfra/deepseek-ai/deepseek-v4.1-flash`. **DeepSeek's own China-hosted API is never used.** | **None.** |

---

## AI models and fallbacks

All AI model calls go through Rapid Router (`AI_PROVIDER_BASE_URL`, default `https://rapidrouter.ai/api/v1`) from the server (`server/src/config.ts`):

| Role | Primary model | Backup / gate | Notes |
| :--- | :--- | :--- | :--- |
| Speech activity gate | `google/gemini-3.1-flash-lite` | — | Filters silence/noise before STT runs. |
| Live chunk STT (<= 15 s WAV) | `google/gemini-3.8-flash` | — | Runs in parallel with the speech gate. |
| Full-pass STT (<= 3 min MP3/WAV) | `google/gemini-3.8-flash` | — | Speaker-labelled (`doctor` / `patient` / `other`). |
| `tellTurn` & `mindTurn` | `deepinfra/deepseek-ai/deepseek-v4.1-flash` | `anthropic/claude-haiku-5-5` | Parallel `safetyScreen` has a **3 s** grace window (`SCREEN_GRACE_MS`) once the turn is ready. |
| All other reasoning tasks | `anthropic/claude-haiku-5-5` | `deepinfra/deepseek-ai/deepseek-v4.1-flash` | Includes `visitPrepare`, `visitChecklist`, `visitCatch`, `visitAfter`, `mindPatterns`, `therapyPrepare`, `sessionCheck`, `sessionAfter`, `medicineNormalise`, `safetyScreen`, `researchLookup`. |
| Voice output (optional) | Sarvam `bulbul:v3` (`shubh`) | Text on screen | Active only when `SARVAM_API_KEY` is set. |

- Override primary reasoning model across all tasks with `AI_REASONING_PROVIDER=haiku` or `deepseek`.
- When upstream models are down, rate-limited, or over `DAILY_BUDGET_USD`, the server returns typed `503 ai_busy` (`"AI is busy. Try again in a moment."`) with `Retry-After`, and the UI preserves all user words and audio for retry or plain-note saving.

---

## Sample profile and starting fresh

- On first run in a fresh browser, Mentioned seeds a fictional 6-week diary (`core/store/sample-profile.ts`) in Hinglish:
  - Current medicines: `Thyronorm 50mcg`, `Telma 40`, `Combiflam` (`Telma 40` + `Combiflam` triggers a real Moderate clash).
  - Stopped medicines: `Pan D` (10-day course), `Azithral 500mg` (5-day course).
  - Allergy: `Amoxicillin` (hives).
  - Five symptoms (including morning chakkar, neck stiffness, left finger tingling & night calf cramps, acidity, afternoon fatigue), a routine blood panel report, a past visit, an upcoming planned visit with 4 questions and a brief, 16 Mind check-ins, and 3 therapy sessions (2 completed, 1 planned).
- To clear the sample and enter your own notes: open **Settings** → **Start fresh** (clears records and audio, keeps settings) or **Delete everything** (also resets settings). Use **Restore sample** to bring the sample back.

---

## Cost and budget check (estimates)

Derived from the server price table (`server/src/provider/prices.ts`) using `₹85 = $1 USD`, calibrated against real server logs from running `fixtures/audio/visit-real.wav` (73 s) against the sample profile and from `npm run smoke:real` (`visitPrepare` / short synthetic `mindTurn` baselines):

| Rate table (`server/src/provider/prices.ts`) | Input ($ / 1M tokens) | Output ($ / 1M tokens) |
| :--- | :--- | :--- |
| `google/gemini-3.1-flash-lite` (speech gate) | $0.25 | $1.50 |
| `google/gemini-3.8-flash` (live & full STT) | $0.75 | $3.75 |
| `anthropic/claude-haiku-5-5` | $0.10 | $0.50 |
| `deepinfra/deepseek-ai/deepseek-v4.1-flash` | $0.14 | $0.42 |

**Measured token baselines:**
- **Real 73 s clip + sample profile server logs:**
  - `liveStt` (gate + STT combined, per ~8 s chunk): `866–947` in, `38–54` out (`~$0.00060`/chunk assuming ~50/50 gate/STT input split; `~$0.00085` upper bound at STT rate)
  - `safetyScreen`: `~515` in, `~14` out (`~$0.000059`/call; runs alongside every live Visit chunk and at Visit/Therapy end, plus per Tell/Mind turn inside `alongsideScreen`)
  - `visitChecklist`: `1,170–1,600` in, `310–920` out in the 73 s clip, **growing with cumulative transcript length**
  - `fullStt` (gate + STT combined, 73 s clip): `2,770–2,845` in, `510–680` out (`~$0.0036`/73 s assuming ~50/50 gate/STT input split)
  - `visitAfter`: `1,360–1,570` in, `1,240–1,470` out (`~$0.00082`)
  - `visitCatch`: `6,070–6,260` in, `2,000–2,780` out (`~$0.0018`)
  - `therapyPrepare`: `3,784` in, `1,587` out (`~$0.0012`)
  - `mindPatterns`: `2,184` in, `1,551` out (`~$0.0010`)
  - `tellTurn`: `~890` in, `~125` out (`~$0.00018`/turn)
- **Synthetic `npm run smoke:real` baseline (not 73 s clip):** `visitPrepare` logged `944–955` in, `1,114–1,186` out (`~$0.00067`); `mindTurn` on short smoke prompts logged `598–666` in, `263–573` out (`~$0.00026`).

**Scaling assumptions for 10-minute and 20-minute estimates:**
- `DEFAULT_LIVE_TARGET_CHUNK_MS = 8,000` (`75` chunks in 10 min; `150` chunks in 20 min).
- `fullStt` scales linearly by audio duration from the 73 s measurement (`× 600/73 = 8.22×` for 10 min; `× 16.44×` for 20 min).
- Live Visit runs `safetyScreen` (`LiveSafetyMonitor`, >= 6 s throttle) and `visitChecklist` (`ChecklistScheduler`, >= 6 s throttle) once per ~8 s chunk arrival (`~75` live calls each in 10 min + `1` post-visit `safetyScreen`); cumulative transcript tokens grow at ~400 inTokens/min (`visitChecklist` avg ~`3,000` in / `~750` out over 10 min, `safetyScreen` avg ~`2,000` in / `14` out). Live Therapy runs `sessionCheck` (~`150` calls in 20 min, avg ~`4,500` in / `~500` out) and runs `safetyScreen` once at the end rather than per live chunk.

| Flow | Estimated USD | Estimated INR (₹85/$) | Est. capacity in `$1.00/day` (`₹85`) |
| :--- | :--- | :--- | :--- |
| **1 Tell** (3 typed turns, incl. safety screen) | ~$0.0007 | **~₹0.06** | >1,000 Tells / day |
| **1 Tell** (1 spoken ~10 s + 2 typed turns) | ~$0.0018 | **~₹0.15** | ~550 Tells / day |
| **1 Tell** (3 spoken turns, ~10 s each) | ~$0.004 | **~₹0.34** | ~250 Tells / day |
| **1 Mind check-in** (3 typed turns, smoke+real baseline) | ~$0.0009 | **~₹0.08** | >1,000 check-ins / day |
| **1 Mind check-in** (3 spoken turns) | ~$0.004 | **~₹0.36** | ~230 check-ins / day |
| **Mind Patterns / Therapy prepare** (1 call each, sample profile) | ~$0.0010–$0.0012 | **~₹0.08–₹0.10** | ~850–1,000 calls / day |
| **1 ten-minute Live Visit** (75 live chunks + safety + checklist + 10m fullStt + prepare/after/catch) | ~$0.12–$0.15 | **~₹10–₹13** | **~6–8 live visits / day** |
| **1 ten-minute Upload Visit** (10m fullStt + prepare/after/catch + safety) | ~$0.033 | **~₹2.80** | **~30 uploads / day** |
| **1 twenty-minute Live Therapy session** (at the 20-min live cap; prepare + 150 chunks/checks + 20m fullStt + after) | ~$0.24–$0.27 | **~₹20–₹23** | **~3–4 full 20-min sessions / day** (`~7–8` for 10-min) |

**Public demo suitability (`DAILY_BUDGET_USD=1`, `RATE_LIMIT_PER_MINUTE=60`):**
- **Per-IP rate limit:** A live Visit recording sends **about 3 requests per ~8 s chunk** (`liveStt`, `safetyScreen`, `visitChecklist`), i.e., **~22–25 requests/minute** (up to ~30/min near the 6 s interval floor). At default `RATE_LIMIT_PER_MINUTE=60`, **one public IP supports at most ~2 concurrent live Visit recordings** (a 3rd starts hitting rate-limit `503`/`429` errors). On shared venue Wi-Fi where many judges share one public IP, raise `RATE_LIMIT_PER_MINUTE` (up to `600`, e.g., `240` or `600`).
- **Daily budget:** `DAILY_BUDGET_USD=1` protects against runaway keys and easily covers an individual judge's tour; for a multi-judge demo day with live 10–20 minute recordings, raise `DAILY_BUDGET_USD` (e.g., to `5` or `10`).

---

## Hosted deploy (Cloudflare Workers + Pages)

The Worker config (`wrangler.jsonc`), Pages config (`pages/wrangler.jsonc`), same-origin `/api` Pages Function (`pages/functions/api/[[path]].ts`), CSP `_headers` (`web/public/_headers`), and deploy script (`scripts/deploy-hosted.mjs`) are ready to run when needed.

### Architecture
- **API Worker (`wrangler.jsonc`):** Deploys `server/dist/worker.js` with the `Limits` Durable Object for global daily budget and per-IP rate limiting, and `"keep_vars": true` so dashboard-set plain-text variables are preserved on subsequent deploys unless explicitly overridden with `--var`.
- **Web on Cloudflare Pages (`pages/`):** Serves `web/dist` with `web/dist/_headers` (matching CSP `connect-src 'self'`, `worker-src 'self'`, `media-src 'self' blob:`, and `Permissions-Policy: microphone=(self), camera=(), geolocation=()`).
- **Same-origin `/api/*` routing (Service Binding vs `HOSTED_API_URL`):**
  - **Normal production path:** `pages/wrangler.jsonc` configures the **`API` Service Binding** to Worker `"mentioned"`. Requests to `/api/*` stay edge-internal and preserve each visitor's `cf-connecting-ip` for per-IP rate limiting.
  - **`HOSTED_API_URL` fallback (split-host / local preview):** If `HOSTED_API_URL` is set on Pages instead of using the Service Binding, `pages/functions/api/[[path]].ts` proxies via HTTPS `fetch` to that Worker URL. Because the upstream Worker sees the Pages proxy's address rather than the visitor's `cf-connecting-ip`, **all visitors share a single per-IP rate-limit bucket** under this fallback.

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
   - `DAILY_BUDGET_USD` (defaults to `1`)
   - `RATE_LIMIT_PER_MINUTE` (defaults to `60`, max `600`)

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
Once the Worker is deployed, local Docker can run with **no local AI keys** and relay `/api/*` to the hosted Worker:
```bash
HOSTED_API_URL=https://mentioned.<your-subdomain>.workers.dev docker compose up --build
```

### Verification status
- **Verified locally:**
  - `wrangler dev` (Worker) + `wrangler pages dev` (Pages serving `web/dist`, `_headers`, and `pages/functions/api/[[path]].ts`) tested in headless Chromium: `/` and `/tell` return `200` with full CSP and `Permissions-Policy` headers; browser `fetch('/api/status')` and `/medicines` `/api/meds/normalise` work same-origin through Pages → Worker with zero CSP errors.
  - `node scripts/deploy-hosted.mjs` verified by unit tests (`scripts/deploy-hosted.test.ts`): refuses without `--confirm`, prints the plan, and never prints secrets.
- **Not verified (no real deploy executed):**
  - Live `wrangler deploy` / `wrangler pages deploy` against Cloudflare production, Cloudflare edge `API` Service Binding routing, Durable Object migrations in Cloudflare production, and public `*.pages.dev` HTTPS termination.

---

## Known limits

- **Voice output requires `SARVAM_API_KEY`:** Without it, questions stay on screen as text. Browser-native speech synthesis and speech recognition APIs are intentionally unused and banned.
- **20-minute recording limit:** Live Visit and Therapy recordings are capped at 20 minutes (`VISIT_MAX_MS`), and full-pass MP3 segments are capped at 3 minutes each (`FULL_PASS_MAX_SECONDS`).
- **On-device storage:** Clearing browser site data deletes all stored records unless exported first via **Settings → Export**.

---

## Licences and credits

- **Application code:** MIT License ([`LICENSE`](LICENSE)).
- **Drug-drug interactions:** [DDInter 2.0](https://ddinter2.scbdd.com/) (CBDD, Central South University), licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). `core/meds/data/interactions.json` remains under **CC BY-NC-SA 4.0** ([`data/LICENSES.md`](data/LICENSES.md)).
- **ATC classifications:** U.S. National Library of Medicine (NLM) [RxNav & RxClass](https://rxnav.nlm.nih.gov/) APIs (U.S. Government public domain data, fetched at build time).
- **Indian brand monograph verification:** Public product pages from Netmeds India and PharmEasy India verified at build time ([`data/verification_records.json`](data/verification_records.json)).
- **Evaluated and excluded from the data build:** Jan Aushadhi / NLEM and DailyMed / openFDA (lacked pairwise interaction tables or Indian brand variants; see [`data/README.md`](data/README.md)).
- **Runtime biomedical literature search (Research mode):** [NCBI PubMed](https://pubmed.ncbi.nlm.nih.gov/) and [Europe PMC](https://europepmc.org/).
