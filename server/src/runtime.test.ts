import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryLimits } from "./limits/store";
import { readConfig } from "./config";
import { askModels, createRuntime } from "./runtime";

describe("default fetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is never called as a method of the runtime, which Workers reject", async () => {
    vi.stubGlobal("fetch", function platformFetch(this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(new Response("ok"));
    });
    const runtime = createRuntime({
      config: readConfig({}, false),
      limits: createMemoryLimits(),
      clientIp: () => null,
    });
    const response = await runtime.fetchImpl("https://example.invalid/");
    expect(await response.text()).toBe("ok");
  });
});

describe("per-IP budget", () => {
  const call = (signal: AbortSignal) => ({
    backup: false,
    system: "s",
    user: "u",
    maxTokens: 100,
    audioSeconds: 0,
    timeoutMs: 1_000,
    signal,
  });

  it("returns busy for one IP only once its share is spent", async () => {
    const now = Date.UTC(2026, 10, 29, 12);
    const limits = createMemoryLimits(now);
    const config = readConfig({ RAPIDROUTER_API_KEY: "k", DAILY_BUDGET_USD: "1", IP_DAILY_BUDGET_USD: "0.01" }, false);
    const completer = async () => ({ text: "ok", truncated: false, inTokens: 1, outTokens: 1, costUsd: 0.01 });
    const make = (ip: string | null) => ({
      ...createRuntime({ config, limits, completer, now: () => now, clientIp: () => ip }),
      ip,
    });
    const signal = new AbortController().signal;
    const model = "anthropic/claude-haiku-5-5";
    expect((await askModels(make("203.0.113.1"), [model], call(signal))).ok).toBe(true);
    const capped = await askModels(make("203.0.113.1"), [model], call(signal));
    expect(capped.ok).toBe(false);
    expect(!capped.ok && capped.retryAfterSeconds).toBe(12 * 3600);
    expect((await askModels(make("203.0.113.2"), [model], call(signal))).ok).toBe(true);
  });
});
