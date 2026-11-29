import { describe, expect, it } from "vitest";
import { DEEPSEEK_MODEL, DEFAULT_DAILY_BUDGET_USD, DEFAULT_PROVIDER_BASE, HAIKU_MODEL, modelsForTask, readConfig } from "./config";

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
      expect(config.primaryModel).toBe(HAIKU_MODEL);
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

  it("uses DeepSeek first for tell and mind, and Haiku first otherwise, unless a provider is named", () => {
    const table = readConfig({}, true);
    expect(table.reasoning).toBe("table");
    expect(modelsForTask(table.reasoning, "tellTurn")).toEqual({ primary: DEEPSEEK_MODEL, backup: HAIKU_MODEL });
    expect(modelsForTask(table.reasoning, "mindTurn").primary).toBe(DEEPSEEK_MODEL);
    expect(modelsForTask(table.reasoning, "safetyScreen").primary).toBe(HAIKU_MODEL);
    expect(modelsForTask(table.reasoning, "visitCatch").backup).toBe(DEEPSEEK_MODEL);
    expect(modelsForTask(table.reasoning, "medicineNormalise").primary).toBe(HAIKU_MODEL);
    const haiku = readConfig({ AI_REASONING_PROVIDER: "haiku" }, true);
    expect(modelsForTask(haiku.reasoning, "tellTurn").primary).toBe(HAIKU_MODEL);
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
});
