import { expect, test } from "@playwright/test";

const routes = ["/mind", "/patterns", "/therapy"] as const;

for (const viewport of [
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
] as const) {
  test(`mind screens fit at ${viewport.name}`, async ({ page }) => {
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

test("mind check-in with fake microphone saves a check-in", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Mind" }).click();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Mind check-in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mind check-in" })).toBeVisible();

  const record = page.getByRole("button", { name: "Record" });
  await expect(record).toBeEnabled();
  await record.click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Stop" }).click();

  await expect(page.getByText(/Sir mein dard hai Monday se\.|Headache since Monday\.|सिर में दर्द है।/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("How have sleep and energy been?")).toHaveCount(1);

  const answers = [
    "Slept about 6 hours",
    "Energy felt low in the afternoon",
    "Work stress was high",
    "Had a long team call",
    "Walked for twenty minutes after dinner",
  ];
  const box = page.getByRole("textbox", { name: "Your words" });
  for (let index = 0; index < answers.length; index += 1) {
    const answer = answers[index] ?? "";
    await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
    await box.fill(answer);
    await page.getByRole("button", { name: "Send" }).click();
    if (index < answers.length - 1) {
      await expect(page.getByText("How have sleep and energy been?")).toHaveCount(index + 2);
    }
  }

  await expect(
    page.getByRole("heading", { name: /Check-in noted: Walked for twenty minutes after dinner/ }),
  ).toBeVisible({ timeout: 30_000 });

  await page.goto("/patterns");
  await expect(page.getByText(/Check-in noted: Walked for twenty minutes after dinner/)).toBeVisible();
});
