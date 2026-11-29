import { expect, test } from "@playwright/test";
import {
  captureBothWidths,
  collectConsoleErrors,
  fakeMicArgs,
  isRealMode,
  realVisitWav,
  shotsDirectory,
  uploadAudio,
} from "./helpers";

const realMode = isRealMode();
const shotsDir = shotsDirectory();

test.use({
  launchOptions: {
    args: fakeMicArgs(realVisitWav),
  },
});

test("visit journey: first run, prepare and refresh, consent, fake-mic live, pause check, end, catch, after-visit save, and reload", async ({
  page,
}) => {
  test.setTimeout(realMode ? 210_000 : 90_000);
  const errors = collectConsoleErrors(page);
  let catchCalls = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/api/visit/catch")) {
      catchCalls += 1;
    }
  });

  // 1. Fresh browser profile -> first run (sample profile loads by itself)
  // NOTE: Tell -> Medicines (/tell, /medicines) and Mind -> Patterns (/mind, /patterns)
  // are not merged yet; when Lane P lands those screens, this continuous journey will join
  // from Tell -> Medicines into /visit and verify Mind -> Patterns alongside Body memory.
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible({ timeout: 15_000 });
  await captureBothWidths(page, shotsDir, "01-home");

  // 2. Navigate to Visit -> Prepare & Refresh brief
  await page.goto("/visit");
  await expect(page.getByRole("heading", { level: 1, name: "Visit" })).toBeVisible();
  await expect(page.getByTestId("brief-sections")).toContainText("Brief tingling in left fingers", {
    timeout: 15_000,
  });

  await page.getByRole("button", { name: "Refresh brief" }).click();
  await expect(page.getByText(/Brief refreshed from your Body history/i)).toBeVisible({
    timeout: realMode ? 45_000 : 15_000,
  });
  // Refreshed brief must retain recent symptoms & report (never drop what was logged)
  await expect(page.getByTestId("brief-sections")).toContainText(/chakkar|lightheaded/i);
  await expect(page.getByTestId("brief-sections")).toContainText(/tingling|jhunjhuni|cramp/i);
  await expect(page.getByTestId("brief-sections")).toContainText(/acidity|jalan/i);

  if (!realMode) {
    // Add a brief item matching the stub server's Hinglish STT phrase so live checklist ticking is exercised
    await page.locator("#add-brief-kind").selectOption("say_first");
    await page.locator("#add-brief-text").fill("Sir mein dard");
    await page.getByRole("button", { name: "Save to brief" }).click();
    await expect(page.getByTestId("brief-sections")).toContainText("Sir mein dard");
  }
  await captureBothWidths(page, shotsDir, "02-visit-prepare");

  // 3. Consent gate
  await page.getByRole("button", { name: /Consent & record/i }).click();
  const startBtn = page.getByRole("button", { name: "Start recording" });
  await expect(startBtn).toBeDisabled();
  await page.getByLabel(/I asked my doctor and they agreed to recording/i).check();
  await expect(startBtn).toBeEnabled();
  await captureBothWidths(page, shotsDir, "03-visit-consent");

  // 4. Live recording (draft transcript + provisional checklist)
  await startBtn.click();
  await expect(page.getByTestId("listening-badge")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Live draft transcript" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Provisional checklist/i })).toBeVisible();

  if (realMode) {
    // Wait for first draft chunk and let the ~73s synthetic visit audio play through completely
    await expect(page.getByTestId("live-transcript-box")).not.toContainText("Waiting for first speech chunk", {
      timeout: 30_000,
    });
    await expect
      .poll(
        async () => {
          const text = (await page.getByTestId("visit-timer").textContent()) ?? "00:00";
          const [mm, ss] = text.split(":").map(Number);
          return (mm ?? 0) * 60 + (ss ?? 0);
        },
        { timeout: 90_000 },
      )
      .toBeGreaterThanOrEqual(74);
  } else {
    await expect(page.getByTestId("live-transcript-box")).toContainText("Sir mein dard", {
      timeout: 25_000,
    });
    await expect(page.getByTestId("live-checklist")).toContainText("Mentioned", {
      timeout: 15_000,
    });
    await expect(page.getByTestId("live-checklist")).toContainText("Sir mein dard");
  }

  // 5. Pause check (provisional unmentioned list without stopping recording)
  await page.getByRole("button", { name: /Pause check/i }).click();
  await expect(page.getByTestId("pause-check-panel")).toBeVisible();
  await expect(page.getByTestId("pause-check-panel")).toContainText(/tingling|jhunjhuni|acidity|jalan/i);
  await captureBothWidths(page, shotsDir, "04-visit-live-pause-check");

  // 6. End visit -> full pass + Catch + After
  await page.getByRole("button", { name: "End visit" }).click();
  await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: realMode ? 90_000 : 25_000 });
  await expect(page.getByText(/doctor's judgement always comes first/i)).toBeVisible();

  // Planted medicine clash (Telmisartan + Ibuprofen / Diclofenac)
  await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
  await expect(page.getByTestId("clash-list")).toContainText(/Ibuprofen/i);

  // Logged symptom nobody mentioned (e.g., tingling/calf cramp or burning acidity)
  await expect(page.getByTestId("never-mentioned-list")).toContainText(/tingling|jhunjhuni|cramp|acidity|jalan/i);

  // Unasked question from the brief
  await expect(page.getByTestId("questions-unasked-list")).toBeVisible();

  // After-visit prescriptions: doctor's question ("Are you still taking Telma forty...?") must NOT become a prescription
  await expect(page.getByTestId("after-visit")).toBeVisible();
  if (realMode) {
    await expect(page.getByTestId("clash-list")).toContainText(/Diclofenac/i);
    await expect(page.getByTestId("heard-prescriptions-list")).toContainText(/Voveran|Vitamin D/i);
    await expect(page.getByTestId("heard-prescriptions-list")).not.toContainText(/Telma/i);
  } else {
    await expect(page.getByTestId("heard-prescriptions-list")).toContainText(/Glycomet/i);
    await expect(page.getByTestId("follow-up-as-said")).toHaveValue("after two weeks");
  }
  await captureBothWidths(page, shotsDir, "05-visit-catch");

  // 7. Confirm after-visit items into memory
  await page.getByRole("button", { name: "Save to memory" }).click();
  await expect(page.getByTestId("after-saved")).toBeVisible();
  await captureBothWidths(page, shotsDir, "06-visit-after");

  // 8. Reload and reopen -> saved Catch report, transcript, and confirmed after-visit item persist without re-calling Catch
  expect(catchCalls).toBe(1);
  await page.goto("/visit?id=sample-vis-upcoming");
  await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
  await expect(page.getByTestId("never-mentioned-list")).toContainText(/tingling|jhunjhuni|cramp|acidity|jalan/i);
  await expect(page.getByTestId("after-saved")).toBeVisible();
  await expect(page.getByLabel("Transcript segments")).toBeVisible();
  expect(catchCalls).toBe(1);
  await captureBothWidths(page, shotsDir, "07-visit-reloaded");

  expect(errors).toEqual([]);
});

test("upload journey: pick file, confirm consent, create visit, transcribe and catch", async ({ page }) => {
  test.setTimeout(realMode ? 180_000 : 90_000);
  const errors = collectConsoleErrors(page);

  await page.goto("/upload");
  await expect(page.getByRole("heading", { level: 1, name: "Upload" })).toBeVisible();
  await expect(page.locator("#upload-visit-choice")).toHaveValue("sample-vis-upcoming");

  const submitBtn = page.getByRole("button", { name: "Transcribe and check visit" });
  await expect(submitBtn).toBeDisabled();

  await page.locator("#upload-recording-input").setInputFiles(realMode ? realVisitWav : uploadAudio);
  await page.getByLabel(/I asked my doctor and they agreed to recording/i).check();
  await page.locator("#upload-visit-choice").selectOption("new");
  await page.getByLabel("New visit title").fill("Uploaded clinic follow-up");
  await expect(submitBtn).toBeEnabled();
  await captureBothWidths(page, shotsDir, "upload-ready");

  await submitBtn.click();

  await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: realMode ? 90_000 : 25_000 });
  await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
  if (realMode) {
    await expect(page.getByTestId("never-mentioned-list")).toBeVisible();
    await expect(page.getByTestId("never-mentioned-list")).toContainText(
      /tingling|jhunjhuni|calf cramp|acidity|jalan/i,
    );
  } else {
    await expect(page.getByTestId("questions-unasked-list")).toContainText("Ask your doctor about this.");
  }
  await expect(page.getByText("Uploaded clinic follow-up", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in Visit" })).toBeVisible();
  await captureBothWidths(page, shotsDir, "upload-catch");

  expect(errors).toEqual([]);
});
