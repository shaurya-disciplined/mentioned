# Costs and limits

All money is shown in rupees at **₹93.15 per US dollar** (ExchangeRate-API, rate dated 30 November 2026). The server's price table (`server/src/provider/prices.ts`) and its budget variables are in US dollars, so the numbers you put in the variables below count dollars.

Everything on this page is an **estimate**, calibrated against server logs from running `fixtures/audio/visit-real.wav` (73 s) against the sample profile and from `npm run smoke:real`. It is not billing data.

## Limits

| Setting | Server default | Hosted deploy |
| :--- | :--- | :--- |
| `DAILY_BUDGET_USD` (global, per UTC day) | `1` (about ₹93) | `1.61` (about ₹150) |
| `IP_DAILY_BUDGET_USD` (per client IP, per UTC day) | 10% of the daily budget, never above it | `0.54` (about ₹50) |
| `RATE_LIMIT_PER_MINUTE` (per client IP) | `60`, capped at `600` | `60` |

- When a budget is spent or a limit is hit, the server answers a typed `503 ai_busy` and the UI keeps the user's words and audio for retry.
- A live visit sends about 3 requests per ~8 s chunk (live transcription, safety screen, checklist), roughly 22 to 25 requests a minute. At 60 a minute, one IP supports about two live visits at once. Where many people share one public IP, raise `RATE_LIMIT_PER_MINUTE`.
- Recordings are capped at 20 minutes (`VISIT_MAX_MS`), and full-pass MP3 segments at 3 minutes (`FULL_PASS_MAX_SECONDS`), both in `core/contract/limits.ts`.

## Rate table

From `server/src/provider/prices.ts`.

| Model | Input (₹ per 1M tokens) | Output (₹ per 1M tokens) |
| :--- | :--- | :--- |
| `google/gemini-3.5-flash-lite` (speech gate) | ₹27.95 | ₹232.88 |
| `google/gemini-3.8-flash` (speech-to-text, visit tasks) | ₹69.86 | ₹349.31 |
| `anthropic/claude-haiku-5-5` | ₹9.32 | ₹46.58 |
| `deepinfra/deepseek-ai/deepseek-v4.1-flash` | ₹13.04 | ₹39.12 |

## Measured token baselines (73 s clip, sample profile)

| Task | Tokens in | Tokens out | About |
| :--- | :--- | :--- | :--- |
| `liveStt` (gate plus STT, per ~8 s chunk) | 866 to 947 | 38 to 54 | ₹0.056 per chunk |
| `safetyScreen` | ~515 | ~14 | ₹0.0055 per call |
| `visitChecklist` | 1,170 to 1,600 | 310 to 920 | grows with transcript length |
| `fullStt` (gate plus STT, 73 s) | 2,770 to 2,845 | 510 to 680 | ₹0.34 per 73 s |
| `visitAfter` | 1,360 to 1,570 | 1,240 to 1,470 | ₹0.076 |
| `visitCatch` | 6,070 to 6,260 | 2,000 to 2,780 | ₹0.17 |
| `therapyPrepare` | 3,784 | 1,587 | ₹0.11 |
| `mindPatterns` | 2,184 | 1,551 | ₹0.093 |
| `tellTurn` | ~890 | ~125 | ₹0.017 per turn |

Gate and STT costs assume an even input split between the two models.

## Per-flow estimates

| Flow | Estimated cost | Rough capacity of ₹93.15 |
| :--- | :--- | :--- |
| Tell, 3 typed turns (with safety screen) | ~₹0.07 | over 1,000 a day |
| Tell, 1 spoken turn (~10 s) and 2 typed | ~₹0.16 | ~550 a day |
| Tell, 3 spoken turns (~10 s each) | ~₹0.37 | ~250 a day |
| Mind check-in, 3 typed turns | ~₹0.09 | over 1,000 a day |
| Mind check-in, 3 spoken turns | ~₹0.39 | ~230 a day |
| Mind Patterns or Therapy prepare (one call) | ~₹0.09 to ₹0.11 | ~850 to 1,000 a day |
| 10-minute live visit (live chunks, safety, checklist, full pass, prepare, after, catch) | ~₹12 to ₹15 | ~6 to 7 a day |
| 10-minute upload (full pass, prepare, after, catch, safety) | ~₹3.90 | ~23 a day |
| 20-minute live therapy session (at the cap) | ~₹22 to ₹25 | ~3 to 4 a day |

## Assumptions behind the long-recording numbers

- Live chunks target 8 s (`DEFAULT_LIVE_TARGET_CHUNK_MS = 8000`): 75 chunks in 10 minutes, 150 in 20.
- `fullStt` cost scales linearly with audio length from the 73 s measurement.
- Live visits run `safetyScreen` and `visitChecklist` about once per chunk (each throttled to at least 6 s apart); the transcript grows by roughly 400 input tokens a minute, so later calls cost more. Live therapy runs `sessionCheck` about 150 times in 20 minutes and runs `safetyScreen` once at the end.

## Demo-day advice

The default budget protects against a runaway key and covers one person's tour. For a day with many judges recording 10 to 20 minute visits, raise `DAILY_BUDGET_USD` (for example `5` is about ₹466, `10` is about ₹932) and, on shared Wi-Fi, `RATE_LIMIT_PER_MINUTE`.
