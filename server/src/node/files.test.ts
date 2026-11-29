import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createStaticHost, readPublishedAsset } from "./files";

function layout(): { root: string; outside: string } {
  const root = mkdtempSync(path.join(tmpdir(), "mentioned-web-"));
  const outside = mkdtempSync(path.join(tmpdir(), "mentioned-out-"));
  mkdirSync(path.join(root, "assets"));
  writeFileSync(path.join(root, "index.html"), "<!doctype html><title>Mentioned</title>", "utf8");
  writeFileSync(path.join(root, "assets", "app.js"), "console.log(1)", "utf8");
  writeFileSync(path.join(outside, "secret.txt"), "SECRET", "utf8");
  return { root, outside };
}

describe("static files", () => {
  it("serves files inside the root and the shell for page routes", async () => {
    const { root } = layout();
    const app = createApp({ staticHost: createStaticHost(root) });
    const page = await app.request("http://127.0.0.1/memory");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Mentioned");
    const asset = await app.request("http://127.0.0.1/assets/app.js");
    expect(await asset.text()).toBe("console.log(1)");
    expect(asset.headers.get("content-type")).toContain("text/javascript");
    expect(asset.headers.get("permissions-policy")).toContain("microphone=(self)");
  });

  it("does not read a file outside the root", async () => {
    const { root } = layout();
    expect(await readPublishedAsset(root, "/%2e%2e%2fsecret.txt")).toBeNull();
    expect(await readPublishedAsset(root, "/..%2f..%2fsecret.txt")).toBeNull();
    const app = createApp({ staticHost: createStaticHost(root) });
    const response = await app.request("http://127.0.0.1/..%2f..%2fsecret.txt");
    expect(await response.text()).not.toContain("SECRET");
  });

  it("does not follow a link out of the root", async () => {
    const { root, outside } = layout();
    const link = path.join(root, "linked");
    symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
    expect(await readPublishedAsset(root, "/linked/secret.txt")).toBeNull();
  });

  it("fails clearly when the built app is missing", () => {
    const empty = mkdtempSync(path.join(tmpdir(), "mentioned-empty-"));
    expect(() => createStaticHost(empty)).toThrow(/npm run build/);
  });
});
