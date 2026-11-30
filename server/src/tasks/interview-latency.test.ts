import { describe, expect, it } from "vitest";
import { DEEPSEEK_MODEL, HAIKU_MODEL, readConfig } from "../config";
import { createMemoryLimits } from "../limits/store";
import { createRuntime, type Completer } from "../runtime";
import { handleTask, INTERVIEW_TIMEOUTS, REASON_TIMEOUTS } from "./run";

function runtimeWith(completer: Completer) {
  const config = readConfig({ RAPIDROUTER_API_KEY: "test-stub-key", DAILY_BUDGET_USD: "5" }, false);
  return createRuntime({ config, limits: createMemoryLimits(), completer, clientIp: () => null });
}

const question = { safety: { crisis: false }, outcome: { done: false, question: "Dard kab se hai?" } };

describe("interview turn latency settings", () => {
  it("keeps the interview reply small and fails over to the backup quickly", () => {
    expect(INTERVIEW_TIMEOUTS[0]).toBeLessThan(REASON_TIMEOUTS[0]);
    expect(INTERVIEW_TIMEOUTS[0]).toBeGreaterThanOrEqual(8_000);
  });

  it("asks the fast model once, with a small token budget, and no backup call when it answers", async () => {
    const seen: { model: string; maxTokens: number; system: string }[] = [];
    const completer: Completer = async (args) => {
      seen.push({ model: args.model, maxTokens: args.maxTokens, system: args.system });
      const text = args.system.startsWith("Task: safetyScreen") ? { crisis: false } : question;
      return { text: JSON.stringify(text), inTokens: 10, outTokens: 10, truncated: false };
    };
    const result = await handleTask(
      runtimeWith(completer),
      "tellTurn",
      { language: "hinglish", turns: [{ role: "user", text: "Sar dard hai" }], knownMedicineNames: [] },
      new AbortController().signal,
    );
    expect(result.ok).toBe(true);
    const turn = seen.filter((call) => call.system.startsWith("Task: tellTurn"));
    expect(turn).toHaveLength(1);
    expect(turn[0]?.model).toBe(DEEPSEEK_MODEL);
    expect(turn[0]?.maxTokens).toBeLessThanOrEqual(1_000);
    expect(seen.some((call) => call.model === HAIKU_MODEL && call.system.startsWith("Task: tellTurn"))).toBe(false);
  });

  it("falls over to the backup model once when the first reply is unusable", async () => {
    const models: string[] = [];
    const completer: Completer = async (args) => {
      if (args.system.startsWith("Task: safetyScreen")) {
        return { text: JSON.stringify({ crisis: false }), inTokens: 1, outTokens: 1, truncated: false };
      }
      models.push(args.model);
      const text = models.length === 1 ? "not json" : JSON.stringify(question);
      return { text, inTokens: 10, outTokens: 10, truncated: false };
    };
    const result = await handleTask(
      runtimeWith(completer),
      "mindTurn",
      { language: "en", turns: [{ role: "user", text: "Feeling low" }] },
      new AbortController().signal,
    );
    expect(result.ok).toBe(true);
    expect(models).toEqual([DEEPSEEK_MODEL, HAIKU_MODEL]);
  });
});
