import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryLimits } from "./limits/store";
import { readConfig } from "./config";
import { createRuntime } from "./runtime";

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
