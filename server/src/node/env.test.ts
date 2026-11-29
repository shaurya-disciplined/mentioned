import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyEnv, loadLocalEnv, parseEnv } from "./env";

describe("env", () => {
  it("parses assignments, quotes, exports, and comments", () => {
    const parsed = parseEnv(`
# comment
PORT=3001
export AI_PROVIDER_BASE_URL="https://example.invalid/api"
EMPTY=
SARVAM_API_KEY='replace-me'
not a pair
`);
    expect(parsed.get("PORT")).toBe("3001");
    expect(parsed.get("AI_PROVIDER_BASE_URL")).toBe("https://example.invalid/api");
    expect(parsed.get("EMPTY")).toBe("");
    expect(parsed.get("SARVAM_API_KEY")).toBe("replace-me");
    expect(parsed.has("not")).toBe(false);
  });

  it("treats empty values as unset and does not override real values", () => {
    const target: Record<string, string | undefined> = {
      PORT: "4000",
      RAPIDROUTER_API_KEY: "",
    };
    applyEnv(
      target,
      parseEnv("PORT=3001\nRAPIDROUTER_API_KEY=\nHOSTED_API_URL=https://example.invalid\nSARVAM_API_KEY=replace-me\n"),
    );
    expect(target.PORT).toBe("4000");
    expect(target.RAPIDROUTER_API_KEY).toBeUndefined();
    expect(target.HOSTED_API_URL).toBe("https://example.invalid");
    expect(target.SARVAM_API_KEY).toBe("replace-me");
  });

  it("loads an optional file and ignores a missing one", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mentioned-env-"));
    const file = path.join(dir, ".env");
    const target: Record<string, string | undefined> = {};
    loadLocalEnv(path.join(dir, "missing.env"), target);
    expect(target.PORT).toBeUndefined();
    writeFileSync(file, "PORT=\nDAILY_BUDGET_USD=1\n", "utf8");
    loadLocalEnv(file, target);
    expect(target.PORT).toBeUndefined();
    expect(target.DAILY_BUDGET_USD).toBe("1");
  });
});
