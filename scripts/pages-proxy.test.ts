import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiErrorEnvelopeSchema } from "../core/contract";
import { onRequest } from "../pages/functions/api/[[path]]";

const root = path.resolve(import.meta.dirname, "..");

const ALLOWED_CASES = [
  { name: "no Origin header", url: "https://mentioned-web.pages.dev/api/status", origin: undefined },
  {
    name: "request's own origin (wrangler pages dev)",
    url: "http://127.0.0.1:8788/api/tell/turn",
    origin: "http://127.0.0.1:8788",
  },
  {
    name: "production Pages origin",
    url: "https://mentioned-web.pages.dev/api/tell/turn",
    origin: "https://mentioned-web.pages.dev",
  },
  {
    name: "preview Pages subdomain origin",
    url: "https://mentioned-web.pages.dev/api/tell/turn",
    origin: "https://preview-123.mentioned-web.pages.dev",
  },
] as const;

const REFUSED_CASES = [
  { name: "null Origin", url: "https://mentioned-web.pages.dev/api/status", origin: "null" },
  { name: "empty Origin", url: "https://mentioned-web.pages.dev/api/status", origin: "" },
  {
    name: "look-alike prefix",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "https://evil-mentioned-web.pages.dev",
  },
  {
    name: "look-alike suffix",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "https://mentioned-web.pages.dev.evil.com",
  },
  {
    name: "plain http of real host on https request",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "http://mentioned-web.pages.dev",
  },
  {
    name: "plain http of real host even on http request",
    url: "http://mentioned-web.pages.dev/api/status",
    origin: "http://mentioned-web.pages.dev",
  },
  {
    name: "plain http of preview subdomain",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "http://preview-123.mentioned-web.pages.dev",
  },
  {
    name: "other pages.dev project",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "https://other-project.pages.dev",
  },
  {
    name: "unrelated origin",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "https://evil.example",
  },
  {
    name: "non-standard port on Pages host",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "https://mentioned-web.pages.dev:8443",
  },
  {
    name: "Origin with path",
    url: "https://mentioned-web.pages.dev/api/status",
    origin: "https://mentioned-web.pages.dev/api",
  },
] as const;

describe("Pages /api function", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("forwards allowed origins to the API service binding", async () => {
    for (const item of ALLOWED_CASES) {
      const bindingFetch = vi.fn(async (input: Request | string) => {
        const url = typeof input === "string" ? input : input.url;
        return new Response(JSON.stringify({ forwarded: url }), { status: 200 });
      });
      const req = new Request(item.url, {
        headers: item.origin === undefined ? {} : { origin: item.origin },
      });
      const res = await onRequest({
        request: req,
        env: { API: { fetch: bindingFetch } },
      });
      expect(res.status, item.name).toBe(200);
      expect(await res.json(), item.name).toEqual({ forwarded: item.url });
      expect(bindingFetch, item.name).toHaveBeenCalledTimes(1);
    }
  });

  it("forwards allowed origins via HOSTED_API_URL fetch", async () => {
    for (const item of ALLOWED_CASES) {
      const globalFetch = vi.fn(async (input: RequestInfo | URL) => {
        return new Response(JSON.stringify({ forwarded: String(input) }), { status: 200 });
      });
      vi.stubGlobal("fetch", globalFetch);
      const req = new Request(item.url, {
        headers: item.origin === undefined ? {} : { origin: item.origin },
      });
      const res = await onRequest({
        request: req,
        env: { HOSTED_API_URL: "https://api.example.test" },
      });
      expect(res.status, item.name).toBe(200);
      const pathAndQuery = `${new URL(item.url).pathname}${new URL(item.url).search}`;
      expect(await res.json(), item.name).toEqual({ forwarded: `https://api.example.test${pathAndQuery}` });
      expect(globalFetch, item.name).toHaveBeenCalledTimes(1);
    }
  });

  it("refuses cross-site and malformed origins with 403 before forwarding on both paths", async () => {
    for (const item of REFUSED_CASES) {
      for (const pathKind of ["binding", "hosted"] as const) {
        const bindingFetch = vi.fn(async () => new Response("unexpected", { status: 200 }));
        const globalFetch = vi.fn(async () => new Response("unexpected", { status: 200 }));
        vi.stubGlobal("fetch", globalFetch);

        const req = new Request(item.url, { headers: { origin: item.origin } });
        const env =
          pathKind === "binding"
            ? { API: { fetch: bindingFetch } }
            : { HOSTED_API_URL: "https://api.example.test" };
        const res = await onRequest({ request: req, env });

        expect(res.status, `${item.name} (${pathKind})`).toBe(403);
        expect(res.headers.get("content-type"), `${item.name} (${pathKind})`).toContain("application/json");
        expect(res.headers.get("x-content-type-options"), `${item.name} (${pathKind})`).toBe("nosniff");
        expect(res.headers.get("referrer-policy"), `${item.name} (${pathKind})`).toBe("no-referrer");

        const body: unknown = await res.json();
        const parsed = apiErrorEnvelopeSchema.safeParse(body);
        expect(parsed.success, `${item.name} (${pathKind})`).toBe(true);
        if (parsed.success) {
          expect(parsed.data.error.code).toBe("invalid_request");
        }
        expect(bindingFetch, `${item.name} (${pathKind})`).not.toHaveBeenCalled();
        expect(globalFetch, `${item.name} (${pathKind})`).not.toHaveBeenCalled();
      }
    }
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

  it("disables public workers.dev and preview URLs in wrangler.jsonc", () => {
    const raw = readFileSync(path.join(root, "wrangler.jsonc"), "utf8");
    const config = JSON.parse(raw) as { workers_dev?: boolean; preview_urls?: boolean };
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
  });
});
