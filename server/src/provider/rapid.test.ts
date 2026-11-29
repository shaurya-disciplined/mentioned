import { describe, expect, it } from "vitest";
import { completeChat, UpstreamError } from "./rapid";

const base = {
  baseUrl: "https://rapidrouter.ai/api/v1",
  apiKey: "test-stub-key",
  model: "anthropic/claude-haiku-5-5",
  system: "Task: safetyScreen",
  user: "hello",
  maxTokens: 20,
  signal: AbortSignal.timeout(1000),
};

describe("provider client", () => {
  it("does not put an upstream error body on the thrown error", async () => {
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      urls.push(String(input));
      expect(init?.redirect).toBe("manual");
      expect(String(init?.body)).not.toContain("temperature");
      return new Response(JSON.stringify({ error: "SECRET-UPSTREAM-BODY" }), { status: 500 });
    };
    await expect(completeChat({ ...base, fetchImpl })).rejects.toBeInstanceOf(UpstreamError);
    try {
      await completeChat({ ...base, fetchImpl });
    } catch (error) {
      expect(error).toBeInstanceOf(UpstreamError);
      expect(String(error)).not.toContain("SECRET-UPSTREAM-BODY");
      expect((error as UpstreamError).message).toBe("upstream");
    }
    expect(urls.every((url) => url.startsWith("https://rapidrouter.ai/api/v1/"))).toBe(true);
    expect(urls.join(" ")).not.toContain("api.deepseek.com");
  });

  it("does not follow a redirect", async () => {
    let reads = 0;
    const fetchImpl: typeof fetch = async () => {
      reads += 1;
      return new Response(null, { status: 302, headers: { location: "https://evil.test/secret" } });
    };
    await expect(completeChat({ ...base, fetchImpl })).rejects.toMatchObject({ message: "upstream", status: 302 });
    expect(reads).toBe(1);
  });

  it("omits response_format for Anthropic models and sends it for others", async () => {
    const bodies: string[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      bodies.push(String(init?.body ?? ""));
      return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }), {
        status: 200,
      });
    };
    await completeChat({ ...base, model: "anthropic/claude-haiku-5-5", fetchImpl });
    await completeChat({ ...base, model: "deepinfra/deepseek-ai/deepseek-v4.1-flash", fetchImpl });
    expect(bodies[0]).not.toContain("response_format");
    expect(bodies[1]).toContain("response_format");
  });
});
