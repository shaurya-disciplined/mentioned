# Evaluation

What is measured, and where the full write-ups live.

## Speech and interview evaluation set

[`data/eval/README.md`](../data/eval/README.md) describes 48 made-up spoken phrases (16 English, 16 Hinglish, 16 Hindi) covering sound-alike brand names, combination brands, allergies, lab values and mental-wellness check-ins, plus the scoring rules for live transcription, safety screening, medicine normalisation, `tellTurn` and `mindTurn`. The audio is synthesised with text-to-speech voices; the Hindi and Hinglish rows use English-accented voices reading romanised Hindi, so those rows compare models with each other and say nothing about real speech accuracy.

Run it from the repo root (it needs your own `RAPIDROUTER_API_KEY`):

```bash
node data/eval/run.mjs --dry-run                       # prints the spend estimate, calls nothing
node data/eval/run.mjs --report <path-outside-the-repo>
```

Related local scripts: `node scripts/interview-eval.mjs <label> <out.json>` replays interview scenarios against the real model with a spend cap, and `npm run smoke:real` exercises the server against a real provider.

## Medicine data

[`data/README.md`](../data/README.md) explains how the catalogue and clash data were built: which datasets were weighed and why DDInter 2.0 was chosen, how every Indian brand was verified against public product pages, the matching rules that keep ambiguous names unresolved, and the build-time check that no interaction row pairs two drugs the coverage model calls uncovered. Counts there: 149 verified brands, 107 generics (91 mapped to DDInter), 1,537 interaction pairs.

## Software tests

Unit tests (Vitest, Node and web), Playwright fake-microphone journeys and the Docker cold-start check are described in the root README under Tests. The sample visit recording and the exact output a judge should expect from it are documented in [`fixtures/README.md`](../fixtures/README.md).
