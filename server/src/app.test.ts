import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createApp, type StaticHost } from "./app";
import { contentSecurityPolicy, permissionsPolicy } from "./headers";

const indexHtml = new TextEncoder().encode("<!doctype html><title>Mentioned</title>");

function host(files: Record<string, string>): StaticHost {
  return {
    indexHtml,
    async readAsset(urlPath: string) {
      const key = urlPath.replace(/^\//, "");
      const text = files[key];
      if (text === undefined) return null;
      return { body: new TextEncoder().encode(text), type: "text/plain; charset=utf-8" };
    },
  };
}

function expectSecurity(headers: Headers): void {
  expect(headers.get("content-security-policy")).toBe(contentSecurityPolicy);
  expect(headers.get("content-security-policy")).toContain("default-src 'self'");
  expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(headers.get("content-security-policy")).toContain("object-src 'none'");
  expect(headers.get("content-security-policy")).toContain("base-uri 'self'");
  expect(headers.get("content-security-policy")).toContain("worker-src 'self'");
  expect(headers.get("content-security-policy")).toContain("media-src 'self' blob:");
  expect(headers.get("x-frame-options")).toBe("DENY");
  expect(headers.get("x-content-type-options")).toBe("nosniff");
  expect(headers.get("referrer-policy")).toBe("no-referrer");
  const policy = headers.get("permissions-policy");
  expect(policy).toBe(permissionsPolicy);
  expect(policy).toContain("microphone=(self)");
  expect(policy).toContain("camera=()");
  expect(policy).toContain("geolocation=()");
  expect(headers.get("x-powered-by")).toBeNull();
}

describe("server app", () => {
  it("keeps the app object free of Node imports", () => {
    for (const file of ["app.ts", "headers.ts", "safe-path.ts"]) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      expect(source).not.toMatch(/node:/);
      expect(source).not.toMatch(/from ["']fs["']/);
      expect(source).not.toMatch(/from ["']path["']/);
    }
  });

  it("reports health as JSON", async () => {
    const app = createApp();
    const response = await app.request("http://127.0.0.1/api/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ ok: true });
    expectSecurity(response.headers);
  });

  it("returns JSON for unknown API paths and never HTML", async () => {
    const app = createApp({ staticHost: host({}) });
    for (const path of ["/api/missing", "/api/health/extra", "/api"]) {
      const response = await app.request(`http://127.0.0.1${path}`);
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toContain("application/json");
      const body = await response.text();
      expect(body).not.toContain("<");
      expect(JSON.parse(body)).toEqual({ error: "not_found" });
      expectSecurity(response.headers);
    }
    const posted = await app.request("http://127.0.0.1/api/health", { method: "POST" });
    expect(posted.status).toBe(404);
    expect(await posted.json()).toEqual({ error: "not_found" });
  });

  it("falls back to the app shell for page routes and serves real files", async () => {
    const app = createApp({ staticHost: host({ "assets/app.js": "console.log(1)" }) });
    const page = await app.request("http://127.0.0.1/tell");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("Mentioned");
    expectSecurity(page.headers);

    const root = await app.request("http://127.0.0.1/");
    expect(await root.text()).toContain("Mentioned");

    const asset = await app.request("http://127.0.0.1/assets/app.js");
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe("console.log(1)");
    expectSecurity(asset.headers);

    const missing = await app.request("http://127.0.0.1/assets/missing.js");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).not.toContain("text/html");
  });

  it("does not serve paths that escape the static root", async () => {
    const app = createApp({
      staticHost: host({ "secret.txt": "SECRET" }),
    });
    for (const path of ["/%2e%2e%2fsecret.txt", "/..%2fsecret.txt", "/%5c..%5csecret.txt", "/.env"]) {
      const response = await app.request(`http://127.0.0.1${path}`);
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain("SECRET");
    }
  });
});
