import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect, type Page } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "../..");
export const syntheticWav = path.join(repoRoot, "fixtures", "audio", "synthetic-visit.wav");
export const tellWav = path.join(repoRoot, "fixtures", "audio", "tell-real.wav");
export const realVisitWav = path.join(repoRoot, "fixtures", "audio", "visit-real.wav");
export const uploadAudio = path.join(repoRoot, "fixtures", "audio", "en-full.mp3");

export function isRealMode(): boolean {
  return process.env.E2E_REAL === "1";
}

export function shotsDirectory(): string {
  const fromEnv = process.env.E2E_SHOTS_DIR?.trim();
  const dir = fromEnv ? path.resolve(fromEnv) : path.join(repoRoot, "e2e", "screenshots", "visit-journeys");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function fakeMicArgs(wavPath: string): string[] {
  return [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    `--use-file-for-fake-audio-capture=${wavPath}`,
  ];
}

export function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  return errors;
}

export async function withPersistentProfile<T>(
  userDataDir: string,
  wavPath: string,
  baseURL: string,
  fn: (page: Page, errors: string[]) => Promise<T>,
): Promise<T> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    baseURL,
    args: fakeMicArgs(wavPath),
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const errors = collectConsoleErrors(page);
    return await fn(page, errors);
  } finally {
    await context.close();
  }
}

export async function captureBothWidths(page: Page, shotsDir: string, baseName: string): Promise<void> {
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
