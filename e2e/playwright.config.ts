import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const root = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const tone = path.join(root, "fixtures", "audio", "tone.wav");
const journeysDir = path.join(root, "e2e", "journeys");
const fakeMicArgs = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
  `--use-file-for-fake-audio-capture=${tone}`,
];

function hasJourneySpecs(dir: string): boolean {
  if (!existsSync(dir)) return false;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (hasJourneySpecs(path.join(dir, entry.name))) return true;
    } else if (entry.name.endsWith(".spec.ts") || entry.name.endsWith(".spec.tsx")) {
      return true;
    }
  }
  return false;
}

const journeys = hasJourneySpecs(journeysDir)
  ? [
      {
        name: "journeys",
        testDir: journeysDir,
        testMatch: "**/*.spec.ts",
        use: {
          ...devices["Desktop Chrome"],
          baseURL: "http://127.0.0.1:3100",
          launchOptions: { args: fakeMicArgs },
        },
      },
    ]
  : [];

export default defineConfig({
  testDir: path.join(root, "e2e"),
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:3000",
  },
  webServer: process.env.E2E_NO_SERVER
    ? undefined
    : [
        {
          command: "node server/dist/index.js",
          cwd: root,
          url: "http://127.0.0.1:3000/api/health",
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          command: "node server/dist/test-server.js",
          cwd: root,
          url: "http://127.0.0.1:3100/api/health",
          reuseExistingServer: false,
          timeout: 60_000,
        },
      ],
  projects: [
    {
      name: "screen",
      testMatch: "main-screen.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mic",
      testMatch: "fake-mic.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { args: fakeMicArgs },
      },
    },
    {
      name: "tell",
      testMatch: "tell.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: "http://127.0.0.1:3100",
        launchOptions: { args: fakeMicArgs },
      },
    },
    {
      name: "mind",
      testMatch: "mind.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: "http://127.0.0.1:3100",
        launchOptions: { args: fakeMicArgs },
      },
    },
    ...journeys,
  ],
});
