/* global console, document, fetch, URL */
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { startHarnessServer } from "./journeys/build-harness.mjs";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:3000" },
    mic: { type: "string", default: "fixtures/audio/synthetic-visit.wav" },
    upload: { type: "string", default: "fixtures/audio/tone.wav" },
    duration: { type: "string", default: "16" },
    language: { type: "string", default: "hinglish" },
  },
});

const baseUrl = values.url.replace(/\/+$/, "");
const micWav = path.resolve(values.mic);
const uploadFile = path.resolve(values.upload);
const recordSeconds = Math.max(4, Number(values.duration) || 16);
const language = values.language;

const serverProbe = await fetch(baseUrl);
const cspHeader = serverProbe.headers.get("content-security-policy") ?? undefined;
const permissionsHeader = serverProbe.headers.get("permissions-policy") ?? undefined;

const harnessServer = await startHarnessServer(baseUrl, {
  csp: cspHeader,
  permissions: permissionsHeader,
});

const browser = await chromium.launch({
  headless: true,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    `--use-file-for-fake-audio-capture=${micWav}`,
  ],
});

try {
  const context = await browser.newContext();
  const page = await context.newPage();

  const startTimes = new Map();

  page.on("request", (req) => {
    if (req.url().includes("/api/stt/")) {
      startTimes.set(req, Date.now());
    }
  });

  page.on("response", async (res) => {
    const req = res.request();
    if (!req.url().includes("/api/stt/")) return;
    const started = startTimes.get(req) ?? Date.now();
    const latencyMs = Date.now() - started;
    const postData = req.postData();
    let payloadBytes = 0;
    if (postData) {
      try {
        const body = JSON.parse(postData);
        if (typeof body.audioBase64 === "string") {
          payloadBytes = Math.floor((body.audioBase64.length * 3) / 4);
        }
      } catch {
        // Ignore parse error in telemetry print
      }
    }
    console.log(
      `[STT] ${new URL(req.url()).pathname} status=${res.status()} latency=${latencyMs}ms audioBytes=${payloadBytes}`,
    );
  });

  await page.goto(harnessServer.url);
  await page.getByLabel("Language").selectOption(language);
  await page.getByRole("button", { name: "Start recording" }).click();
  await page.getByTestId("status").waitFor({ state: "attached" });

  console.log(`Recording fake mic (${micWav}) for ${recordSeconds}s against ${baseUrl}...`);
  await page.waitForTimeout(recordSeconds * 1000);

  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="status"]');
      return el?.textContent === "ready" || el?.textContent === "error";
    },
    null,
    { timeout: 120_000 },
  );

  const liveTranscript = await page.getByTestId("live-transcript").textContent();
  const fullTranscript = await page.getByTestId("full-transcript").textContent();
  const missingParts = await page.getByTestId("missing-parts").textContent();
  const errorText = (await page.getByTestId("error").count())
    ? await page.getByTestId("error").textContent()
    : null;

  console.log("\n=== LIVE TRANSCRIPT ===");
  console.log(liveTranscript || "(empty)");
  console.log("\n=== FULL-PASS TRANSCRIPT ===");
  console.log(fullTranscript || "[]");
  console.log("\n=== MISSING PARTS ===");
  console.log(missingParts || "[]");
  if (errorText) console.log("\n=== ERROR ===", errorText);

  console.log(`\nUploading ${uploadFile}...`);
  await page.locator("#upload-audio").setInputFiles(uploadFile);
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="full-pass-status"]');
      return el?.textContent === "done" || el?.textContent === "partial" || el?.textContent === "failed";
    },
    null,
    { timeout: 120_000 },
  );

  const uploadTranscript = await page.getByTestId("full-transcript").textContent();
  console.log("\n=== UPLOAD TRANSCRIPT ===");
  console.log(uploadTranscript || "[]");
} finally {
  await browser.close();
  await harnessServer.close();
}
