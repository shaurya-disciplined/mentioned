import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const shots = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "screenshots");

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

for (const viewport of [
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
] as const) {
  test(`main screen at ${viewport.name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    try {
      await page.goto("/");
      await expect(page.getByText("Mentioned").first()).toBeVisible();
      await expect(page.getByText("Just mention it.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Body" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Mind" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Talk to Mom" })).toHaveAttribute("href", "/tell");
      await page.getByRole("button", { name: "Mind" }).click();
      await expect(page.getByRole("link", { name: "Talk to Mom" })).toHaveAttribute("href", "/mind");
      await page.getByRole("link", { name: "Talk to Mom" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Mind check-in" })).toBeAttached();
      await expect(page.getByRole("button", { name: "Record" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Your words" })).toBeVisible();
      if (viewport.width < 800) await page.getByRole("button", { name: "Open the side panel" }).click();
      const primary = page.getByRole("navigation", { name: "Primary" });
      await expect(primary.getByRole("link", { name: "Therapy session" })).toBeVisible();
      await expect(primary.getByRole("link", { name: "Patterns" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Tell" })).toHaveCount(0);
      const fits = await page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth <= root.clientWidth + 1;
      });
      expect(fits).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await page.screenshot({ path: path.join(shots, `main-${viewport.name}.png`), fullPage: true });
    }
  });
}

test("deep link and unknown route", async ({ page }) => {
  await page.goto("/tell");
  await expect(page.getByRole("heading", { name: "Tell" })).toBeVisible();
  await page.goto("/medicines");
  await expect(page.getByRole("heading", { level: 1, name: "Medicines" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Listed clash" })).toBeVisible();
  await expect(page.getByRole("link", { name: "DDInter 2.0" }).first()).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start fresh" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete everything" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Restore sample" })).toBeVisible();
  await page.goto("/this-page-is-not-real");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  await expect(page.getByText("This page doesn't exist.")).toBeVisible();
});
