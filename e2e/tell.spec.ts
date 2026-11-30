import { expect, test } from "@playwright/test";

const routes = ["/", "/memory", "/medicines", "/settings", "/tell"] as const;

for (const viewport of [
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
] as const) {
  test(`body screens fit at ${viewport.name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const route of routes) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const fits = await page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth <= root.clientWidth + 1;
      });
      expect(fits).toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

test("home tell saves an entry", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expect(page.getByText("Made-up sample data. Not your record.")).toBeVisible();
  await page.getByRole("link", { name: "Just mention it" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tell" })).toBeVisible();
  const record = page.getByRole("button", { name: "Record" });
  await expect(record).toBeEnabled();
  await record.click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/Sir mein dard hai Monday se\.|Headache since Monday\.|सिर में दर्द है।/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("What else should your doctor know?")).toHaveCount(1);

  const answers = ["It started Monday", "Mild", "No change", "Nothing else then", "Evening neck stiffness"];
  const box = page.getByRole("textbox", { name: "Your words" });
  for (let index = 0; index < answers.length; index += 1) {
    const answer = answers[index] ?? "";
    await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
    await box.fill(answer);
    await page.getByRole("button", { name: "Send" }).click();
    if (index < answers.length - 1) {
      await expect(page.getByText("What else should your doctor know?")).toHaveCount(index + 2);
    }
  }

  await expect(page.getByRole("heading", { name: "Evening neck stiffness" })).toBeVisible({ timeout: 30_000 });
  await page.goto("/memory");
  await expect(page.getByRole("main").getByText("Evening neck stiffness", { exact: true })).toBeVisible();

  // The conversation is a thread: it opens from the side panel with its messages, and survives a reload.
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: /^Evening neck stiffness/ }).click();
  await expect(page.getByRole("main").getByText("It started Monday", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("main").getByText("It started Monday", { exact: true })).toBeVisible();
});
