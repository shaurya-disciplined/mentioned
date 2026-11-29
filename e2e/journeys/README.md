# Journey Tests

## CI mode (test-only AI stub)

```sh
npm run e2e
```

Starts the app and the test-only stub server (`http://127.0.0.1:3100`), runs the continuous journey (`visit-and-upload.spec.ts`), `after-visit.spec.ts`, and `audio-pipeline.spec.ts`, and saves screenshots under `e2e/screenshots/visit-journeys/`.

## Local real mode (real server and real AI)

Ensure `.env` exists at the repository root with `RAPIDROUTER_API_KEY` set (never commit `.env`), then run:

```sh
node e2e/journeys/run-real.mjs --port 3210 --shots <shots-dir>
```

Omit `--shots` to write screenshots under `e2e/screenshots/visit-journeys-real/`.
