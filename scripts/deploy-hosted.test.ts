import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

describe("deploy-hosted script", () => {
  it("refuses to run without --confirm, describes what it will do, and never prints secrets", () => {
    const secret = "rr-fake-secret-never-print-9f8e7d";
    const voiceSecret = "sv-fake-secret-never-print-1a2b3c";
    const result = spawnSync(process.execPath, ["scripts/deploy-hosted.mjs"], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        RAPIDROUTER_API_KEY: secret,
        SARVAM_API_KEY: voiceSecret,
      },
    });

    expect(result.status).toBe(2);
    const combined = `${result.stdout}\n${result.stderr}`;
    expect(combined).toContain("Mentioned hosted deploy plan:");
    expect(combined).toContain("Refusing to deploy without --confirm.");
    expect(combined).toContain("RAPIDROUTER_API_KEY");
    expect(combined).toContain("SARVAM_API_KEY");
    expect(combined).toContain("npx wrangler pages project create mentioned-web --production-branch main");
    expect(combined).not.toContain(secret);
    expect(combined).not.toContain(voiceSecret);

    const workerStep = combined.indexOf("2. Deploy API Worker");
    const secretStep = combined.indexOf("3. Sync Worker secrets");
    const pagesStep = combined.indexOf("4. Deploy Cloudflare Pages");
    expect(workerStep).toBeGreaterThan(-1);
    expect(secretStep).toBeGreaterThan(workerStep);
    expect(pagesStep).toBeGreaterThan(secretStep);
  });
});
