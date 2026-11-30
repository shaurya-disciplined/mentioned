import { describe, expect, it } from "vitest";
import { onRequest } from "../pages/functions/api/[[path]]";

describe("Pages /api function", () => {
  it("forwards to the API service binding when configured", async () => {
    const req = new Request("https://mentioned-web.pages.dev/api/status");
    const res = await onRequest({
      request: req,
      env: {
        API: {
          fetch: async (input) => {
            const url = typeof input === "string" ? input : input.url;
            return new Response(JSON.stringify({ forwarded: url }), { status: 200 });
          },
        },
      },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ forwarded: "https://mentioned-web.pages.dev/api/status" });
  });

  it("rejects insecure non-localhost HOSTED_API_URL and falls back to 503 ai_busy", async () => {
    const req = new Request("https://mentioned-web.pages.dev/api/status");
    const res = await onRequest({
      request: req,
      env: { HOSTED_API_URL: "http://public.example.com" },
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: { code: "ai_busy", message: "AI is busy. Try again in a moment." },
    });
  });
});
