import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEEPSEEK_MODEL, DEFAULT_DAILY_BUDGET_USD, DEFAULT_PROVIDER_BASE, HAIKU_MODEL,
  VISIT_MODEL, modelsForTask, readConfig } from "./config";
import { startupModeLine } from "./log";

const root = path.resolve(import.meta.dirname, "../..");

function resolveComposeVar(expression: string, env: Record<string, string | undefined>): string {
  const match = /^\$\{([A-Z0-9_]+):-(.*)\}$/.exec(expression.trim());
  if (!match) return expression.trim();
  const [, name, fallback] = match;
  if (!name) return "";
  const raw = env[name];
  return raw !== undefined && raw !== "" ? raw : (fallback ?? "");
}

describe("configuration", () => {
  it("treats an empty env, empty strings, and placeholders as no provider", () => {
    for (const env of [
      {},
      {
        RAPIDROUTER_API_KEY: "",
        AI_PROVIDER_BASE_URL: "",
        AI_REASONING_PROVIDER: "",
        HOSTED_API_URL: "",
        SARVAM_API_KEY: "",
        DAILY_BUDGET_USD: "",
      },
      {
        RAPIDROUTER_API_KEY: "replace-me",
        AI_PROVIDER_BASE_URL: "https://example.invalid/api",
        AI_REASONING_PROVIDER: "replace-me",
        HOSTED_API_URL: "https://example.invalid",
        SARVAM_API_KEY: "your-api-key",
      },
    ]) {
      const config = readConfig(env, true);
      expect(config.mode).toBe("off");
      expect(config.apiKey).toBeUndefined();
      expect(config.voiceKey).toBeUndefined();
      expect(config.hosted).toBeUndefined();
      expect(config.baseUrl).toBe(DEFAULT_PROVIDER_BASE);
      expect(config.primaryModel).toBe(VISIT_MODEL);
      expect(config.budgetUsd).toBe(DEFAULT_DAILY_BUDGET_USD);
    }
  });

  it("uses a local key directly and treats 0 as no spend", () => {
    const config = readConfig(
      {
        RAPIDROUTER_API_KEY: "local-test-key",
        HOSTED_API_URL: "https://api.mentioned.test",
        DAILY_BUDGET_USD: "0",
        AI_REASONING_PROVIDER: "deepseek",
      },
      true,
    );
    expect(config.mode).toBe("direct");
    expect(config.budgetUsd).toBe(0);
    expect(config.primaryModel).toContain("deepseek");
    expect(config.backupModel).toBe(HAIKU_MODEL);
  });

  it("uses DeepSeek first for tell and mind, Gemini first for visits, and Haiku first otherwise, unless a provider is named", () => {
    const table = readConfig({}, true);
    expect(table.reasoning).toBe("table");
    expect(modelsForTask(table.reasoning, "tellTurn")).toEqual({ primary: DEEPSEEK_MODEL, backup: HAIKU_MODEL });
    expect(modelsForTask(table.reasoning, "mindTurn").primary).toBe(DEEPSEEK_MODEL);
    expect(modelsForTask(table.reasoning, "safetyScreen").primary).toBe(HAIKU_MODEL);
    for (const task of ["visitPrepare", "visitCatch", "visitAfter"]) {
      expect(modelsForTask(table.reasoning, task)).toEqual({ primary: VISIT_MODEL, backup: HAIKU_MODEL });
    }
    expect(modelsForTask(table.reasoning, "visitChecklist").primary).toBe(HAIKU_MODEL);
    expect(modelsForTask(table.reasoning, "sessionAfter")).toEqual({ primary: HAIKU_MODEL, backup: DEEPSEEK_MODEL });
    expect(modelsForTask(table.reasoning, "medicineNormalise").primary).toBe(HAIKU_MODEL);
    const haiku = readConfig({ AI_REASONING_PROVIDER: "haiku" }, true);
    expect(modelsForTask(haiku.reasoning, "tellTurn").primary).toBe(HAIKU_MODEL);
    expect(modelsForTask(haiku.reasoning, "visitCatch").primary).toBe(HAIKU_MODEL);
    const deepseek = readConfig({ AI_REASONING_PROVIDER: "deepseek" }, true);
    expect(modelsForTask(deepseek.reasoning, "visitAfter").primary).toBe(DEEPSEEK_MODEL);
  });

  it("relays only when allowed and the hosted URL is a real https origin", () => {
    const relay = readConfig({ HOSTED_API_URL: "https://api.mentioned.test/mention" }, true);
    expect(relay.mode).toBe("relay");
    expect(relay.hosted?.hostname).toBe("api.mentioned.test");
    const worker = readConfig({ HOSTED_API_URL: "https://api.mentioned.test" }, false);
    expect(worker.mode).toBe("off");
    expect(worker.hosted).toBeUndefined();
    const httpPublic = readConfig({ HOSTED_API_URL: "http://public.test" }, true);
    expect(httpPublic.mode).toBe("off");
    const localhost = readConfig({ HOSTED_API_URL: "http://127.0.0.1:8787" }, true);
    expect(localhost.mode).toBe("relay");
  });

  it("defaults docker-compose HOSTED_API_URL to the hosted Pages origin and honours overrides and relay-off", () => {
    const compose = readFileSync(path.join(root, "docker-compose.yml"), "utf8");
    const line = compose.split(/\r?\n/).find((entry) => /^\s*HOSTED_API_URL:\s*/.test(entry));
    expect(line).toBeDefined();
    const expr = line!.replace(/^\s*HOSTED_API_URL:\s*/, "").trim();

    const defaulted = resolveComposeVar(expr, {});
    expect(defaulted).toBe("https://mentioned-web.pages.dev");
    expect(resolveComposeVar(expr, { HOSTED_API_URL: "" })).toBe("https://mentioned-web.pages.dev");

    const explicit = resolveComposeVar(expr, { HOSTED_API_URL: "https://custom.mentioned.test" });
    expect(explicit).toBe("https://custom.mentioned.test");

    const relayOff = resolveComposeVar(expr, { HOSTED_API_URL: "none" });
    expect(relayOff).toBe("none");
    expect(readConfig({ HOSTED_API_URL: relayOff }, true).mode).toBe("off");

    const directWithDefault = readConfig({ RAPIDROUTER_API_KEY: "local-key", HOSTED_API_URL: defaulted }, true);
    expect(directWithDefault.mode).toBe("direct");
  });

  it("formats the startup mode line without leaking keys or paths", () => {
    const secret = "rr-secret-should-not-appear";
    const direct = readConfig({ RAPIDROUTER_API_KEY: secret, HOSTED_API_URL: "https://mentioned-web.pages.dev" }, true);
    expect(direct.mode).toBe("direct");
    const directLine = startupModeLine(direct);
    expect(directLine).toContain("direct");
    expect(directLine).not.toContain(secret);

    const relay = readConfig({ HOSTED_API_URL: "https://mentioned-web.pages.dev/some/path?token=abc" }, true);
    const relayLine = startupModeLine(relay);
    expect(relayLine).toBe("mentioned ai mode: relay (https://mentioned-web.pages.dev)");
    expect(relayLine).not.toContain("some/path");
    expect(relayLine).not.toContain("token=abc");

    const off = readConfig({ HOSTED_API_URL: "none" }, true);
    expect(off.mode).toBe("off");
    expect(startupModeLine(off)).toBe("mentioned ai mode: off");
  });

  it("defaults the per-IP daily budget to 10% of the global one and falls back safely", () => {
    expect(readConfig({}, false).ipBudgetUsd).toBeCloseTo(0.1);
    expect(readConfig({ DAILY_BUDGET_USD: "3" }, false).ipBudgetUsd).toBeCloseTo(0.3);
    expect(readConfig({ DAILY_BUDGET_USD: "0" }, false).ipBudgetUsd).toBe(0);
    for (const bad of ["", "  ", "replace-me", "abc", "-1", "1e3", "NaN", "Infinity", "0x10", "1,5"]) {
      expect(readConfig({ DAILY_BUDGET_USD: "5", IP_DAILY_BUDGET_USD: bad }, false).ipBudgetUsd).toBeCloseTo(0.5);
    }
    expect(readConfig({ DAILY_BUDGET_USD: "5", IP_DAILY_BUDGET_USD: "0.25" }, false).ipBudgetUsd).toBe(0.25);
    expect(readConfig({ DAILY_BUDGET_USD: "5", IP_DAILY_BUDGET_USD: "0" }, false).ipBudgetUsd).toBe(0);
    expect(readConfig({ DAILY_BUDGET_USD: "5", IP_DAILY_BUDGET_USD: "50" }, false).ipBudgetUsd).toBe(5);
  });
});
