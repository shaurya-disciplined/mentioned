# Mentioned

Voice-first health companion for people in India. It remembers body (symptoms, medicines, visits) and mind (check-ins, themes, therapy), and helps prepare for a doctor or therapy visit. English, Hindi and Hinglish. The product name is Mentioned. The tagline is "Just mention it."

## Hard rules

- Never call the browser speech APIs. The banned names are SpeechRecognition, webkitSpeechRecognition, and speechSynthesis. `npm run ban` fails if any of those appear in tracked source or in the built web bundle. This file, the checker, and the checker's test are the only exclusions.
- No fakes in the product. A control must do the real thing. Do not invent sample people, sample medicines, or stub model output.
- No secrets in git. Placeholders in `.env.example` must not look like real keys. The server logs no request content.
- No real personal health data in the repository or in fixtures.
- The app does not give medical advice. Phrase guidance as asking a doctor or therapist. On any self-harm or crisis signal in Mind or Body, show Tele-MANAS 14416 and emergency 112.
- Health data stays on the device (IndexedDB). The server stores none of it.
- DeepSeek's own China-hosted API is never used.
- `core/` is source only. Do not add a build step for it. Its TypeScript config has no DOM lib and no Node types.
- The Hono app object in `server/src/app.ts` must not import Node. Listening, files, and environment loading stay in `server/src/node/` and `server/src/index.ts`.
- Root typecheck, lint, and test pick up new folders automatically.
- Do not disable a lint rule, skip a test, or hide a failing command to force a green check.

## Content Security Policy

Workers and audio worklets must be same-origin. The policy sets `worker-src 'self'` and allows `blob:` only as media (`media-src 'self' blob:`). `microphone=(self)` is allowed. Camera and geolocation are denied. Do not add `unsafe-inline` or an upgrade-insecure-requests directive. This app is served over HTTP on localhost, so it does not send HSTS.

## Layout

- `core/`: the API contract, medicine data and clash checks, the store, and safety rules. Shared by the app and the server.
- `server/`: the API (Hono), runnable on Node or as a Cloudflare Worker. `pages/` holds the Cloudflare Pages proxy.
- `web/`: the browser app. `web/src/app` composes routes, `web/src/ui` is the shared kit, `web/src/audio` is capture, chunking and transcription, and `web/src/screens` holds one folder per screen.
- `data/`: medicine data build scripts and the speech evaluation. `fixtures/`: synthetic test audio. `e2e/`: Playwright journeys. `scripts/`: build, checks and deploy.
- Each screen folder declares its own routes. The app shell only composes them.

## Commands

- `npm run dev` starts the web dev server on port 3000. It does not serve the API.
- `npm run build` builds the web app and bundles the server.
- `npm start` serves the built app on `PORT` (default 3000).
- `npm run check` runs typecheck, lint, unit tests, build, and the ban check.
- `npm test` runs unit tests. `npm run e2e` builds, then runs Playwright, including `e2e/journeys/` when specs exist.
- `npm run start:test` serves the built app on port 3100 with the test-only model stub. It does not read `.env`. Playwright starts it for `e2e/journeys/` when those specs exist. The screen and mic projects stay on port 3000 and the real server.
- `npm run smoke:real` runs one real provider call per task. It is not part of CI.
- `docker compose up --build` starts the app with no environment file.

`data/**/*.ts` is typechecked with `tsconfig.data.json` when any TypeScript file exists under `data/`. JSON imports are allowed there. Build scripts under `data/` are Node TypeScript.
