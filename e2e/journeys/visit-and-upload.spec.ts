import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const syntheticWav = path.join(root, "fixtures", "audio", "synthetic-visit.wav");
const uploadAudio = path.join(root, "fixtures", "audio", "en-full.mp3");
const shotsDir = path.join(root, "e2e", "screenshots", "visit-journeys");

test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      `--use-file-for-fake-audio-capture=${syntheticWav}`,
    ],
  },
});

test.beforeAll(() => {
  mkdirSync(shotsDir, { recursive: true });
});

async function captureBothWidths(page: Page, baseName: string) {
  for (const vp of [
    { name: "390", width: 390, height: 844 },
    { name: "1440", width: 1440, height: 900 },
  ] as const) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const fits = await page.evaluate(() => {
      const el = document.documentElement;
      return el.scrollWidth <= el.clientWidth + 1;
    });
    expect(fits, `${baseName} at ${vp.name}px overflowed horizontally`).toBe(true);
    await page.screenshot({
      path: path.join(shotsDir, `${baseName}-${vp.name}.png`),
      fullPage: true,
    });
  }
}

test("visit journey: prepare, consent, fake-mic live, pause check, end, catch, reload and reopen", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  let catchCalls = 0;
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("request", (req) => {
    if (req.url().endsWith("/api/visit/catch")) {
      catchCalls += 1;
    }
  });

  // 1. Sample profile -> Prepare
  await page.goto("/visit");
  await expect(page.getByRole("heading", { level: 1, name: "Visit" })).toBeVisible();
  await expect(page.getByTestId("brief-sections")).toContainText(
    "Brief tingling in left fingers",
    { timeout: 15_000 },
  );

  // Add a brief item matching the stub server's Hinglish STT phrase so checklist ticking is exercised end-to-end
  await page.locator("#add-brief-kind").selectOption("say_first");
  await page.locator("#add-brief-text").fill("Sir mein dard");
  await page.getByRole("button", { name: "Save to brief" }).click();
  await expect(page.getByTestId("brief-sections")).toContainText("Sir mein dard");
  await captureBothWidths(page, "visit-prepare");

  // 2. Consent gate
  await page.getByRole("button", { name: /Consent & record/i }).click();
  const startBtn = page.getByRole("button", { name: "Start recording" });
  await expect(startBtn).toBeDisabled();
  await page.getByLabel(/I asked my doctor and they agreed to recording/i).check();
  await expect(startBtn).toBeEnabled();
  await captureBothWidths(page, "visit-consent");

  // 3. Start recording with fake mic -> hits start:test stub server
  await startBtn.click();
  await expect(page.getByTestId("listening-badge")).toBeVisible({ timeout: 15_000 });

  // Wait for live transcript chunk and checklist item to tick off with quote from start:test
  await expect(page.getByTestId("live-transcript-box")).toContainText("Sir mein dard", {
    timeout: 25_000,
  });
  await expect(page.getByTestId("live-checklist")).toContainText("Mentioned", {
    timeout: 15_000,
  });
  await expect(page.getByTestId("live-checklist")).toContainText("Sir mein dard");

  // 4. Pause check (without stopping recording)
  await page.getByRole("button", { name: /Pause check/i }).click();
  await expect(page.getByTestId("pause-check-panel")).toBeVisible();
  await expect(page.getByTestId("pause-check-panel")).toContainText("TSH 4.8");
  await captureBothWidths(page, "visit-live-pause-check");

  // 5. End visit -> full pass + Catch report via start:test
  await page.getByRole("button", { name: "End visit" }).click();
  await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: 25_000 });

  // Assert DDInter clash (Telmisartan + Ibuprofen) and unmentioned item
  await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
  await expect(page.getByTestId("clash-list")).toContainText(/Ibuprofen/i);
  await expect(page.getByTestId("never-mentioned-list")).toContainText("TSH 4.8");
  await expect(page.getByText(/doctor's judgement always comes first/i)).toBeVisible();
  await captureBothWidths(page, "visit-catch");

  // 6. Reload and reopen the completed visit -> saved report & transcript show without re-calling AI
  expect(catchCalls).toBe(1);
  await page.goto("/visit?id=sample-vis-upcoming");
  await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
  await expect(page.getByTestId("never-mentioned-list")).toContainText("TSH 4.8");
  expect(catchCalls).toBe(1);

  expect(errors).toEqual([]);
});

test("upload journey: pick file, confirm consent, create visit, transcribe and catch", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await page.goto("/upload");
  await expect(page.getByRole("heading", { level: 1, name: "Upload" })).toBeVisible();

  // Upcoming unrecorded visit is selected by default
  await expect(page.locator("#upload-visit-choice")).toHaveValue("sample-vis-upcoming");

  const submitBtn = page.getByRole("button", { name: "Transcribe and check visit" });
  await expect(submitBtn).toBeDisabled();

  await page.locator("#upload-recording-input").setInputFiles(uploadAudio);
  await page.getByLabel(/I asked my doctor and they agreed to recording/i).check();
  await page.locator("#upload-visit-choice").selectOption("new");
  await page.getByLabel("New visit title").fill("Uploaded clinic follow-up");
  await expect(submitBtn).toBeEnabled();
  await captureBothWidths(page, "upload-ready");

  await submitBtn.click();

  await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
  await expect(page.getByTestId("questions-unasked-list")).toContainText(
    "Ask your doctor about this.",
  );
  await expect(page.getByText("Uploaded clinic follow-up", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in Visit" })).toBeVisible();
  await captureBothWidths(page, "upload-catch");

  expect(errors).toEqual([]);
});
