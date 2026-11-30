# Architecture

Mentioned is one TypeScript monorepo (npm workspaces: `core`, `server`, `web`), plus `pages/` for the hosted front door.

```mermaid
flowchart LR
  subgraph Browser["Browser app (web/)"]
    UI["Screens: home, body, mind, visit, upload, settings"] --> Store[("IndexedDB store")]
    UI --> Audio["Audio pipeline: capture worklet, chunker, MP3 worker"]
  end
  Core["core/: contract, meds, safety, store types"]
  Browser -- "same-origin /api" --> Server["server/: Hono on Node (Docker) or Cloudflare Worker"]
  Server --> RR["Rapid Router: Gemini, Haiku, DeepSeek via DeepInfra"]
  Server --> Sarvam["Sarvam voice"]
  Server --> Lit["PubMed, Europe PMC (Research mode)"]
  Core -. shared by .- Browser
  Core -. shared by .- Server
```

## Folders

| Folder | Role |
| :--- | :--- |
| `web/` | The React app (Vite). Screens in `web/src/screens`, shared UI in `web/src/ui`, IndexedDB store in `web/src/store`, voice capture and MP3 encoding in `web/src/audio`. |
| `server/` | The Hono API. `server/src/app.ts` is runtime-neutral; Node listening and env loading live in `server/src/node/`, the Cloudflare entry is `server/src/worker.ts`. Tasks and prompts in `server/src/tasks`, model routing in `server/src/config.ts`, budget and rate limits in `server/src/limits`. |
| `core/` | Source-only shared code: the Zod API contract (`core/contract`, see its README for every route), the medicine catalogue and DDInter clash engine (`core/meds`), the crisis-phrase check (`core/safety`) and the store types and sample profile (`core/store`). |
| `pages/` | Cloudflare Pages Function that forwards `/api/*` to the Worker. |
| `data/` | Build pipeline and audit records for the medicine data, and the speech evaluation set. |
| `fixtures/`, `e2e/` | Synthetic audio and Playwright journeys. |

## Requests

Every AI action is a same-origin `POST /api/<task>` (contract in [`core/contract/README.md`](../core/contract/README.md)). The server picks the model for the task from `modelsForTask` in `server/src/config.ts`, falls back to the backup model on failure, and returns a typed `503 ai_busy` if both fail or a budget is spent. The browser keeps the user's words and audio so they can retry.

Recording runs in the browser: 16 kHz mono capture, WAV chunks (at most 15 s) for live transcription, and MP3 segments (at most 3 min) encoded in a same-origin Web Worker for the full pass.

## Three ways to run the server

- **Direct:** `RAPIDROUTER_API_KEY` set. The server calls Rapid Router itself.
- **Relay:** no key, `HOSTED_API_URL` set (the Docker default). The Node server forwards `/api` calls to the hosted deploy. The Cloudflare Worker never relays.
- **Off:** neither set. Local features work; AI features answer `ai_busy`.

Startup logs which mode is active (`mentioned ai mode: direct`, `relay (<url>)` or `off`).

## Hosted deploy (Cloudflare)

- **API Worker** (`wrangler.jsonc`): runs `server/dist/worker.js` with a `Limits` Durable Object that holds the global daily budget and per-IP limits. `workers_dev` and preview URLs are off, so it is reachable only through Pages. `keep_vars` preserves dashboard-set plain-text variables across deploys.
- **Pages** (`pages/`): serves `web/dist` with the headers in `web/public/_headers` (strict CSP: `connect-src 'self'`, `worker-src 'self'`, `media-src 'self' blob:`; `Permissions-Policy` allows only the microphone for the same origin).
- **`/api/*` routing** (`pages/functions/api/[[path]].ts`): requests carrying an `Origin` header must come from the site itself (or a preview of it); other origins get `403`. Requests with no `Origin`, such as the Docker relay, pass. In production the function uses an `API` service binding to the Worker, which keeps each visitor's IP for per-IP limits. If `HOSTED_API_URL` is set on Pages instead, it proxies by `fetch`, and all visitors then share one per-IP bucket.
- **Deploy script:** `node scripts/deploy-hosted.mjs` prints the ordered plan and refuses to run; `--confirm` builds, deploys the Worker, syncs secrets (`RAPIDROUTER_API_KEY`, optional `SARVAM_API_KEY`) over stdin without printing them, then deploys Pages. It needs your own Cloudflare login.
- **Worker variables:** `AI_PROVIDER_BASE_URL`, `AI_REASONING_PROVIDER`, `DAILY_BUDGET_USD`, `IP_DAILY_BUDGET_USD`, `RATE_LIMIT_PER_MINUTE`. The hosted deploy runs with `DAILY_BUDGET_USD=1.61`, `IP_DAILY_BUDGET_USD=0.54` and `RATE_LIMIT_PER_MINUTE=60`; see [costs-and-limits.md](costs-and-limits.md).
