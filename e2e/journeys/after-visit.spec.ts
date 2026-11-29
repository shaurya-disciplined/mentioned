import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const syntheticWav = path.join(root, "fixtures", "audio", "synthetic-visit.wav");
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
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    expect(fits, `${baseName} at ${vp.name}px overflowed horizontally`).toBe(true);
    await page.screenshot({ path: path.join(shotsDir, `${baseName}-${vp.name}.png`), fullPage: true });
  }
}

test("after the visit is confirmed into memory, and research runs only when the switch is on", async ({ page }) => {
  test.setTimeout(120_000);
  const researchBodies: string[] = [];
  const prepareBodies: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/research/lookup")) researchBodies.push(req.postData() ?? "");
    if (req.url().endsWith("/api/visit/prepare")) prepareBodies.push(req.postData() ?? "");
  });

  await page.goto("/visit");
  await expect(page.getByRole("heading", { level: 1, name: "Visit" })).toBeVisible();
  await expect(page.getByTestId("research-mode-switch")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Look this up" })).toHaveCount(0);

  await page.getByRole("button", { name: /Consent & record/i }).click();
  await page.getByLabel(/I asked my doctor and they agreed to recording/i).check();
  await page.getByRole("button", { name: "Start recording" }).click();
  await expect(page.getByTestId("listening-badge")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("live-transcript-box")).toContainText("Sir mein dard", { timeout: 25_000 });
  await page.getByRole("button", { name: "End visit" }).click();
  await expect(page.getByTestId("after-visit")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("follow-up-as-said")).toHaveValue("after two weeks");
  await expect(page.getByTestId("follow-up-as-said")).not.toHaveAttribute("type", "date");
  await expect(page.getByRole("button", { name: "Look this up" })).toHaveCount(0);
  expect(researchBodies).toHaveLength(0);

  await page.getByRole("button", { name: "Save to memory" }).click();
  await expect(page.getByTestId("after-saved")).toBeVisible();
  await page.getByRole("button", { name: "Save to memory" }).click();
  await captureBothWidths(page, "after-visit");

  await page.reload();
  await expect(page.getByTestId("after-saved")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("textbox", { name: "Instruction" })).toHaveValue("Walk ten minutes after lunch.");
  await expect(page.getByTestId("follow-up-as-said")).toHaveValue("after two weeks");
  await expect(page.getByRole("textbox", { name: "Medicine name" })).toHaveValue(/Glycomet/i);

  await page.goto("/visit?id=sample-vis-upcoming");
  await expect(page.getByTestId("after-visit")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("research-mode-switch").check();
  const instruction = page.locator(".visit-item", { hasText: "Walk ten minutes after lunch." });
  await instruction.getByRole("button", { name: "Look this up" }).click();
  await expect(page.getByText("Here is what the research says. Discuss it with your doctor.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    page.getByTestId("research-result").getByText("Discuss this with your doctor. This is not a diagnosis.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "PMID 12345678" })).toHaveAttribute(
    "href",
    "https://pubmed.ncbi.nlm.nih.gov/12345678/",
  );
  expect(researchBodies).toHaveLength(1);
  const body = JSON.parse(researchBodies[0] ?? "{}") as { language?: string; claim?: string; transcript?: unknown };
  expect(body).toEqual({ language: "hinglish", claim: "Walk ten minutes after lunch." });
  expect(JSON.stringify(body)).not.toContain("Sir mein");

  await page.reload();
  await expect(page.getByRole("link", { name: "PMID 12345678" })).toBeVisible({ timeout: 15_000 });
  expect(researchBodies).toHaveLength(1);

  await page.getByRole("tab", { name: "1. Prepare" }).click();
  await page.getByRole("button", { name: "+ New visit" }).click();
  await page.getByLabel("Visit title").fill("Follow-up check");
  await page.getByLabel("Date").fill("2026-12-15");
  await page.getByRole("button", { name: "Create visit" }).click();
  await expect.poll(() => prepareBodies.length, { timeout: 20_000 }).toBeGreaterThan(0);
  const history = JSON.parse(prepareBodies.at(-1) ?? "{}") as {
    history?: { pastVisits?: { notes?: string }[]; medicines?: { name?: string }[] };
  };
  const notes = (history.history?.pastVisits ?? []).map((visit) => visit.notes ?? "").join("\n");
  expect(notes).toContain("Walk ten minutes after lunch.");
  expect(notes).toContain("Follow-up: after two weeks");
  expect((history.history?.medicines ?? []).some((medicine) => /glycomet/i.test(medicine.name ?? ""))).toBe(true);
});
