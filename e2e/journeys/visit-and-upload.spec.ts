import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  captureBothWidths,
  collectConsoleErrors,
  isRealMode,
  realVisitWav,
  shotsDirectory,
  tellWav,
  uploadAudio,
  withPersistentProfile,
} from "./helpers";

const realMode = isRealMode();
const shotsDir = shotsDirectory();

/** Read it to me: the button must be there, and a tap either speaks (Stop) or falls back politely. */
async function expectReadAloud(page: Page, testId: string) {
  const button = page.getByTestId(testId);
  await expect(button).toBeVisible();
  await expect(button).toHaveText("Read it to me");
  await button.click();
  const busy = page.getByText("Voice is busy, read on screen");
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await expect(busy.or(stop).first()).toBeVisible({ timeout: 15_000 });
  // Playback can end between seeing Stop and clicking it. The line below still requires the button to be idle again.
  if (await stop.isVisible()) await stop.click({ timeout: 3_000 }).catch(() => undefined);
  await expect(button).toHaveText("Read it to me");
}

test("continuous journey: sample profile, tell by voice, medicines clash, memory, prepare, visit, pause check, catch, after-visit, and reload", async (
  { browserName },
  testInfo,
) => {
  expect(browserName).toBe("chromium");
  test.setTimeout(realMode ? 480_000 : 180_000);
  const baseURL = testInfo.project.use.baseURL ?? "http://127.0.0.1:3100";
  const profileDir = mkdtempSync(path.join(os.tmpdir(), "mentioned-x5b-"));
  let catchCalls = 0;

  try {
    // Phase 1 (Tell mic): First run -> Tell -> Medicines clash -> Memory -> Prepare
    await withPersistentProfile(profileDir, tellWav, baseURL, async (page, errors) => {
      // 1. Fresh browser profile -> first run (sample profile loads by itself)
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByText("Made-up sample data. Not your record."),
      ).toBeVisible();
      await captureBothWidths(page, shotsDir, "01-home");

      // 2. Tell by voice (fake mic): say a new symptom and a newly taken clashing medicine, answer follow-ups, save
      await page.getByRole("link", { name: "Just mention it" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Tell" })).toBeVisible();
      await page.getByRole("button", { name: "Record" }).click();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await page.waitForTimeout(realMode ? 11_000 : 1_500);
      await page.getByRole("button", { name: "Stop" }).click();

      const savedNotice = page.getByText("Saved in this browser.");
      const sendBtn = page.getByRole("button", { name: "Send" });
      const wordsBox = page.getByRole("textbox", { name: "Your words" });
      const turnsList = page.locator("ol.chat-turns > li");

      await expect(async () => {
        if (await savedNotice.isVisible()) return;
        const turns = await turnsList.count();
        const enabled = (await sendBtn.count()) > 0 && (await sendBtn.isEnabled({ timeout: 1_000 }).catch(() => false));
        expect((await savedNotice.isVisible()) || (turns >= 2 && enabled)).toBe(true);
      }).toPass({ timeout: realMode ? 45_000 : 25_000 });

      const followUpAnswers = [
        "It started yesterday evening",
        "Moderate sharp pain and swelling in my right knee",
        "Resting helps a little, walking makes it worse",
        "I took Ecosprin 75 last night",
        "Right knee swelling and pain",
      ];
      for (const answer of followUpAnswers) {
        if (await savedNotice.isVisible()) break;
        const beforeTurns = await turnsList.count();
        await wordsBox.fill(answer);
        await sendBtn.click();
        await expect(async () => {
          if (await savedNotice.isVisible()) return;
          const turns = await turnsList.count();
          const enabled = (await sendBtn.count()) > 0 && (await sendBtn.isEnabled({ timeout: 1_000 }).catch(() => false));
          expect((await savedNotice.isVisible()) || (turns > beforeTurns + 1 && enabled)).toBe(true);
        }).toPass({ timeout: realMode ? 45_000 : 25_000 });
      }
      await expect(savedNotice).toBeVisible({ timeout: realMode ? 45_000 : 25_000 });

      // Confirm the offered medicine match (skipping stub Glycomet if fullStt stub surfaced it first)
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const offerCard = page.locator(".card.stack", { hasText: "You wrote" }).first();
        if (!(await offerCard.isVisible().catch(() => false))) break;
        const offerText = (await offerCard.textContent()) ?? "";
        if (/glycomet/i.test(offerText)) {
          await page.getByRole("button", { name: "Leave this off the list" }).click();
          continue;
        }
        const saveMatch = offerCard.getByRole("button", { name: "Save this match" });
        const useNamed = offerCard.getByRole("button", { name: /^Use Ecosprin 75$/i });
        const useServer = offerCard.getByRole("button", { name: "Use this match" });
        const saveTyped = offerCard.getByRole("button", { name: "Save the name as typed" });
        if (await saveMatch.isVisible().catch(() => false)) {
          await saveMatch.click();
        } else if (await useNamed.isVisible().catch(() => false)) {
          await useNamed.click();
        } else if (await useServer.isVisible().catch(() => false)) {
          await useServer.click();
        } else {
          await saveTyped.click();
        }
        break;
      }
      await expect(page.getByText(/Added Ecosprin 75 to your medicine list\./i)).toBeVisible({
        timeout: 15_000,
      });
      await captureBothWidths(page, shotsDir, "02-tell-saved");

      // 3. Medicines: new medicine is there and clashes with sample medicine with source & ask-your-doctor wording
      await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Medicines", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Medicines" })).toBeVisible();
      const currentMeds = page.locator("section.stack", {
        has: page.getByRole("heading", { level: 2, name: "Current medicines" }),
      });
      await expect(currentMeds).toContainText("Ecosprin 75", { timeout: 15_000 });
      await expect(page.getByRole("heading", { level: 2, name: "Listed clash" })).toBeVisible();
      const ecosprinClash = page.locator("li.card", { hasText: /Ecosprin/i }).first();
      await expect(ecosprinClash).toBeVisible();
      await expect(ecosprinClash).toContainText(/Combiflam|Telma 40/i);
      await expect(ecosprinClash).toContainText(/Ask your doctor/i);
      await expect(ecosprinClash.getByRole("link", { name: "DDInter 2.0" })).toHaveAttribute(
        "href",
        "https://ddinter2.scbdd.com/",
      );
      await captureBothWidths(page, shotsDir, "03-medicines-clash");

      // 4. Memory: the told entry is there
      await page.goto("/memory");
      await expect(page.getByRole("heading", { level: 1, name: "Memory" })).toBeVisible();
      await expect(page.getByText(/knee/i).first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/^Ecosprin( 75)?$/).first()).toBeVisible();
      await captureBothWidths(page, shotsDir, "04-memory-told");

      // 5. Prepare: refreshed brief includes what was just told
      await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Visit", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Visit" })).toBeVisible();
      await expect(page.getByTestId("brief-sections")).toContainText("Brief tingling in left fingers", {
        timeout: 15_000,
      });
      await expectReadAloud(page, "read-aloud-brief");

      await page.getByRole("button", { name: "Refresh brief" }).click();
      await expect(page.getByText(/Brief refreshed from your Body history/i)).toBeVisible({
        timeout: realMode ? 45_000 : 15_000,
      });
      await expect(page.getByTestId("brief-sections")).toContainText(/knee/i);
      await expect(page.getByTestId("brief-sections")).toContainText(/Ecosprin/i);
      await expect(page.getByTestId("brief-sections")).toContainText(/chakkar|lightheaded/i);
      await expect(page.getByTestId("brief-sections")).toContainText(/tingling|jhunjhuni|cramp/i);
      await expect(page.getByTestId("brief-sections")).toContainText(/acidity|jalan/i);

      if (!realMode) {
        await page.getByText("Add to your brief", { exact: true }).click();
        await page.locator("#add-brief-kind").selectOption("say_first");
        await page.locator("#add-brief-text").fill("Sir mein dard");
        await page.getByRole("button", { name: "Save to brief" }).click();
        await expect(page.getByTestId("brief-sections")).toContainText("Sir mein dard");
      }
      await captureBothWidths(page, shotsDir, "05-visit-prepare");

      expect(errors).toEqual([]);
    });

    // Phase 2 (Visit mic, same browser profile): Visit -> Pause check -> Catch -> After -> Medicines & Memory -> Reload
    await withPersistentProfile(profileDir, realVisitWav, baseURL, async (page, errors) => {
      page.on("request", (req) => {
        if (req.url().endsWith("/api/visit/catch")) {
          catchCalls += 1;
        }
      });

      await page.goto("/visit");
      await expect(page.getByRole("heading", { level: 1, name: "Visit" })).toBeVisible();
      await expect(page.getByTestId("brief-sections")).toContainText(/knee/i, { timeout: 15_000 });

      // 6a. Consent gate
      await page.getByRole("button", { name: /Consent & record/i }).click();
      const startBtn = page.getByRole("button", { name: "Start recording" });
      await expect(startBtn).toBeDisabled();
      await page.getByLabel(/I asked my doctor and they agreed to recording/i).check();
      await expect(startBtn).toBeEnabled();
      await captureBothWidths(page, shotsDir, "06-visit-consent");

      // 6b. Live recording
      await startBtn.click();
      await expect(page.getByTestId("listening-badge")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("heading", { name: "Live draft transcript" })).toBeVisible();
      await expect(page.getByRole("heading", { name: /Provisional checklist/i })).toBeVisible();

      if (realMode) {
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

      // 6c. Pause check
      await page.getByRole("button", { name: /Pause check/i }).click();
      await expect(page.getByTestId("pause-check-panel")).toBeVisible();
      await expect(page.getByTestId("pause-check-panel")).toContainText(/knee/i);
      await expect(page.getByTestId("pause-check-panel")).toContainText(/tingling|jhunjhuni|acidity|jalan/i);
      await captureBothWidths(page, shotsDir, "07-visit-live-pause-check");

      // 6d. End visit -> full pass + Catch + After
      await page.getByRole("button", { name: "End visit" }).click();
      await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: realMode ? 90_000 : 25_000 });
      await expect(page.getByText(/doctor's judgement always comes first/i)).toBeVisible();
      await expectReadAloud(page, "read-aloud-catch");

      // Clashes: sample Telmisartan + Ibuprofen AND newly told Ecosprin/Aspirin
      await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
      await expect(page.getByTestId("clash-list")).toContainText(/Ibuprofen/i);
      await expect(page.getByTestId("clash-list")).toContainText(/Aspirin|Ecosprin/i);

      // Told symptom (never mentioned in visit audio) + sample symptom are flagged
      await expect(page.getByTestId("never-mentioned-list")).toContainText(/knee/i);
      await expect(page.getByTestId("never-mentioned-list")).toContainText(/tingling|jhunjhuni|cramp|acidity|jalan/i);
      await expect(page.getByTestId("questions-unasked-list")).toBeVisible();

      // After-visit prescriptions & instructions
      await expect(page.getByTestId("after-visit")).toBeVisible();
      if (realMode) {
        await expect(page.getByTestId("clash-list")).toContainText(/Diclofenac/i);
        await expect(page.getByTestId("heard-prescriptions-list")).toContainText(/Voveran|Vitamin D/i);
        await expect(page.getByTestId("heard-prescriptions-list")).not.toContainText(/Telma/i);
      } else {
        await expect(page.getByTestId("heard-prescriptions-list")).toContainText(/Glycomet/i);
        await expect(page.getByTestId("follow-up-as-said")).toHaveValue("after two weeks");
      }
      await captureBothWidths(page, shotsDir, "08-visit-catch");

      // Read confirmed instruction / follow-up values before saving so Memory assertions match real model output
      const instructionBoxes = page.getByTestId("after-visit").getByRole("textbox", { name: "Instruction" });
      const instructionCount = await instructionBoxes.count();
      const savedInstructions: string[] = [];
      for (let i = 0; i < instructionCount; i += 1) {
        const val = (await instructionBoxes.nth(i).inputValue()).trim();
        if (val) savedInstructions.push(val);
      }
      const followUpField = page.getByTestId("follow-up-as-said");
      const savedFollowUp = (await followUpField.isVisible().catch(() => false))
        ? (await followUpField.inputValue()).trim()
        : "";

      // 7a. Confirm after-visit items into memory
      await page.getByRole("button", { name: "Save to memory" }).click();
      await expect(page.getByTestId("after-saved")).toBeVisible();
      await captureBothWidths(page, shotsDir, "09-visit-after");

      // Reopen Visit -> saved Catch report, transcript, and confirmed after-visit persist without re-calling Catch
      expect(catchCalls).toBe(1);
      await page.goto("/visit?id=sample-vis-upcoming");
      await expect(page.getByTestId("catch-report")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("clash-list")).toContainText(/Telmisartan/i);
      await expect(page.getByTestId("never-mentioned-list")).toContainText(/knee/i);
      await expect(page.getByTestId("after-saved")).toBeVisible();
      await page.getByText("Visit transcript", { exact: true }).click();
      await expect(page.getByLabel("Transcript segments")).toBeVisible();
      expect(catchCalls).toBe(1);

      // 7b. Medicines: saved medicine from After the visit is visible, and survives reload
      await page.goto("/medicines");
      await expect(page.getByRole("heading", { level: 1, name: "Medicines" })).toBeVisible();
      const savedMedRegex = realMode ? /Voveran|Vitamin D/i : /Glycomet/i;
      const currentMedsSection = page.locator("section.stack", {
        has: page.getByRole("heading", { level: 2, name: "Current medicines" }),
      });
      await expect(currentMedsSection).toContainText(savedMedRegex, { timeout: 15_000 });
      await expect(currentMedsSection).toContainText(/Ecosprin 75/i);
      await captureBothWidths(page, shotsDir, "10-medicines-after-visit");

      await page.reload();
      await expect(currentMedsSection).toContainText(savedMedRegex, { timeout: 15_000 });
      await expect(currentMedsSection).toContainText(/Ecosprin 75/i);

      // 7c. Memory: confirmed instruction/follow-up is visible on the visit record, and survives reload
      await page.goto("/memory");
      await expect(page.getByRole("heading", { level: 1, name: "Memory" })).toBeVisible();
      await page.getByRole("button", { name: /View visit Physician follow-up/i }).click();
      const afterVisitFact = page.locator("dl.facts", { hasText: "After the visit" });
      await expect(afterVisitFact).toBeVisible({ timeout: 15_000 });
      for (const instr of savedInstructions) {
        await expect(afterVisitFact).toContainText(instr);
      }
      if (savedFollowUp) {
        await expect(afterVisitFact).toContainText(savedFollowUp);
      }
      await captureBothWidths(page, shotsDir, "11-memory-after-visit");

      await page.reload();
      await page.getByRole("button", { name: /View visit Physician follow-up/i }).click();
      await expect(afterVisitFact).toBeVisible({ timeout: 15_000 });
      for (const instr of savedInstructions) {
        await expect(afterVisitFact).toContainText(instr);
      }
      if (savedFollowUp) {
        await expect(afterVisitFact).toContainText(savedFollowUp);
      }
      await expect(page.getByText(/knee/i).first()).toBeVisible();
      await captureBothWidths(page, shotsDir, "12-memory-reloaded");

      // Mind join point: Mind screens have merged — continue here in the same browser profile.

      // ── Phase 3: Mind check-in (fake mic) → save → second check-in → Patterns ────────────────

      // 8a. Switch to Mind section and navigate to Mind check-in screen
      await page.getByRole("button", { name: "Mind" }).click();
      await page.goto("/mind");
      await expect(page.getByRole("heading", { level: 1, name: "Mind check-in" })).toBeVisible();
      await captureBothWidths(page, shotsDir, "13-mind-checkin-start");

      // Helper: run one Mind check-in interview and return the saved summary
      async function runMindCheckIn(page: Page, lastAnswer: string): Promise<string> {
        const savedNotice = page.getByText("Saved in this browser.");
        const sendBtn = page.getByRole("button", { name: "Send" });
        const wordsBox = page.getByRole("textbox", { name: "Your words" });
        const turnsList = page.locator("ol.chat-turns > li");

        // Record (fake mic), wait for the stub to reply with the first question
        await page.getByRole("button", { name: "Record" }).click();
        await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
        await page.waitForTimeout(realMode ? 11_000 : 1_500);
        await page.getByRole("button", { name: "Stop" }).click();

        // After stop, the first transcript goes through mindTurn → first question appears
        await expect(async () => {
          if (await savedNotice.isVisible()) return;
          const turns = await turnsList.count();
          const enabled = (await sendBtn.count()) > 0 && (await sendBtn.isEnabled({ timeout: 1_000 }).catch(() => false));
          expect((await savedNotice.isVisible()) || (turns >= 2 && enabled)).toBe(true);
        }).toPass({ timeout: realMode ? 45_000 : 25_000 });

        const mindAnswers = [
          "Feeling okay, a bit stressed",
          "Slept about seven hours",
          "Energy was fine in the morning",
          "Work deadlines piling up",
          lastAnswer,
        ];
        for (const answer of mindAnswers) {
          if (await savedNotice.isVisible()) break;
          const beforeTurns = await turnsList.count();
          await wordsBox.fill(answer);
          await sendBtn.click();
          await expect(async () => {
            if (await savedNotice.isVisible()) return;
            const turns = await turnsList.count();
            const enabled = (await sendBtn.count()) > 0 && (await sendBtn.isEnabled({ timeout: 1_000 }).catch(() => false));
            expect((await savedNotice.isVisible()) || (turns > beforeTurns + 1 && enabled)).toBe(true);
          }).toPass({ timeout: realMode ? 45_000 : 25_000 });
        }

        await expect(savedNotice).toBeVisible({ timeout: realMode ? 45_000 : 25_000 });

        // The saved view shows the summary as the heading above the saved notice.
        const summaryText = await savedNotice.locator("xpath=preceding-sibling::h2[1]").textContent({ timeout: 10_000 });
        expect(summaryText?.trim()).toBeTruthy();
        return (summaryText ?? "").trim();
      }

      // 8b. First check-in
      const summary1 = await runMindCheckIn(page, "Nothing more to add");
      await captureBothWidths(page, shotsDir, "14-mind-checkin-saved");

      // The crisis card must NOT appear for an ordinary check-in
      await expect(page.getByRole("region", { name: "Help is available" })).toHaveCount(0);
      await expect(page.getByText("Tele-MANAS 14416")).toHaveCount(0);
      await expect(page.getByText("Saved in this browser.")).toBeVisible();

      // 8c. Second check-in (Another check-in button)
      await page.getByRole("button", { name: "Another check-in" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Mind check-in" })).toBeVisible();
      await expect(page.getByText("Saved in this browser.")).toHaveCount(0);

      const summary2 = await runMindCheckIn(page, "That is all for today");
      await captureBothWidths(page, shotsDir, "15-mind-checkin-second");

      // ── Patterns ─────────────────────────────────────────────────────────────────────────────

      // 9a. Navigate to Patterns — both check-ins must appear in the timeline
      await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Patterns", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Patterns" })).toBeVisible();

      // The check-in timeline should list both saved check-ins
      await expect(page.getByRole("button", { name: /View check-in/i }).first()).toBeVisible({ timeout: 15_000 });
      const checkInCards = page.locator("section.stack", { hasText: "Check-in timeline" });
      await expect(checkInCards).toContainText(summary1.slice(0, 30));
      await expect(checkInCards).toContainText(summary2.slice(0, 30));
      await captureBothWidths(page, shotsDir, "16-patterns-timeline");

      // 9b. Look for patterns — the button must be enabled (we have ≥ 2 check-ins)
      const lookBtn = page.getByRole("button", { name: /Look for patterns/i });
      await expect(lookBtn).toBeEnabled();
      await lookBtn.click();
      await expect(async () => {
        const enabled = await lookBtn.isEnabled();
        const hasObs = await page.locator("ul.list li").first().isVisible().catch(() => false);
        expect(enabled || hasObs).toBe(true);
      }).toPass({ timeout: realMode ? 45_000 : 25_000 });

      // The observations section must contain text pointing at a real check-in
      if (!realMode) {
        await expect(page.locator("ul.list li").first()).toContainText(/Ask your therapist about this pattern\./i, {
          timeout: 15_000,
        });
        // Each observation card has a "Check-in: <date>" button linking it to a stored check-in
        await expect(
          page.getByRole("button", { name: /Check-in:/i }).first(),
        ).toBeVisible({ timeout: 10_000 });
      } else {
        // Real mode: observations exist and each has at least one check-in link
        const obsList = page.locator("ul.list li");
        await expect(obsList.first()).toBeVisible({ timeout: 60_000 });
        await expect(page.getByRole("button", { name: /Check-in:/i }).first()).toBeVisible();
      }
      await captureBothWidths(page, shotsDir, "17-patterns-observations");

      // 9c. No crisis card shown for ordinary check-ins
      await expect(page.getByRole("region", { name: "Help is available" })).toHaveCount(0);
      await expect(page.getByText("Tele-MANAS 14416")).toHaveCount(0);

      expect(errors).toEqual([]);
    });
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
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
