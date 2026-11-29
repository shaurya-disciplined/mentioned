/* global fetch, process, setTimeout */
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

const { values } = parseArgs({
  options: {
    shots: { type: "string" },
    port: { type: "string", default: "3000" },
    "skip-build": { type: "boolean", default: false },
  },
});

const port = Number(values.port) || 3000;
const baseUrl = `http://127.0.0.1:${port}`;
const shotsDir = values.shots
  ? path.resolve(values.shots)
  : path.join(root, "e2e", "screenshots", "visit-journeys-real");

if (!values["skip-build"]) {
  const built = spawnSync(process.execPath, ["scripts/build.mjs"], { cwd: root, stdio: "inherit" });
  if ((built.status ?? 1) !== 0) process.exit(built.status ?? 1);
}

const server = spawn(process.execPath, ["server/dist/index.js"], {
  cwd: root,
  env: { ...process.env, PORT: String(port) },
  stdio: "inherit",
});

async function waitForServer(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/status`);
      if (res.ok) {
        const status = await res.json();
        if (!status.ai) {
          throw new Error("Real server /api/status reports ai=false. Ensure .env has RAPIDROUTER_API_KEY.");
        }
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("ai=false")) throw err;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Real server did not become ready at ${baseUrl}`);
}

try {
  await waitForServer();
  const playwrightCli = path.join(root, "node_modules", "@playwright", "test", "cli.js");
  const pw = spawnSync(
    process.execPath,
    [
      playwrightCli,
      "test",
      "--config",
      "e2e/journeys/playwright.real.config.ts",
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        E2E_REAL: "1",
        E2E_BASE_URL: baseUrl,
        E2E_SHOTS_DIR: shotsDir,
      },
      stdio: "inherit",
    },
  );
  process.exitCode = pw.status ?? 1;
} finally {
  server.kill();
}
