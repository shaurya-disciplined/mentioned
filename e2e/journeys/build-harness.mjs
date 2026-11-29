import react from "@vitejs/plugin-react";
import { Buffer } from "node:buffer";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import { build } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const harnessRoot = path.join(here, "harness");

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const DEFAULT_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "media-src 'self' blob:",
  "form-action 'self'",
].join("; ");

const DEFAULT_PERMISSIONS = "microphone=(self), camera=(), geolocation=()";

/**
 * Compiles the e2e audio harness in memory using Vite so the test exercises
 * the real production `web/src/audio/` bundle, AudioWorklet, and MP3 Web Worker
 * without polluting `web/dist` or the Docker image.
 */
export async function buildAudioHarness(basePath = "/__e2e__/") {
  const result = await build({
    root: harnessRoot,
    base: basePath,
    plugins: [react()],
    logLevel: "silent",
    build: {
      write: false,
      outDir: "dist-e2e-unused",
      emptyOutDir: false,
      sourcemap: false,
      modulePreload: { polyfill: false },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  const files = new Map();

  for (const out of outputs) {
    if (!("output" in out)) continue;
    for (const item of out.output) {
      const ext = path.extname(item.fileName).toLowerCase();
      const contentType = CONTENT_TYPES[ext] ?? "application/octet-stream";
      const body =
        item.type === "chunk"
          ? Buffer.from(item.code, "utf8")
          : Buffer.from(item.source);
      files.set(item.fileName, { body, contentType });
    }
  }

  return files;
}

/**
 * Starts an ephemeral localhost HTTP server serving the in-memory harness
 * under `/__e2e__/` with strict CSP headers and proxying `/api/*` to `targetOrigin`.
 */
export async function startHarnessServer(targetOrigin, options = {}) {
  const assets = await buildAudioHarness("/__e2e__/");
  const csp = options.csp ?? DEFAULT_CSP;
  const permissions = options.permissions ?? DEFAULT_PERMISSIONS;
  const normalizedOrigin = targetOrigin.replace(/\/+$/, "");

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      if (reqUrl.pathname.startsWith("/__e2e__")) {
        let rel = reqUrl.pathname.replace(/^\/__e2e__\/?/, "");
        if (rel === "") rel = "index.html";
        const asset = assets.get(rel);
        if (!asset) {
          res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        res.writeHead(200, {
          "content-type": asset.contentType,
          "content-security-policy": csp,
          "permissions-policy": permissions,
        });
        res.end(asset.body);
        return;
      }

      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
      const upstream = await globalThis.fetch(`${normalizedOrigin}${reqUrl.pathname}${reqUrl.search}`, {
        method: req.method,
        headers: {
          ...(req.headers["content-type"] ? { "content-type": String(req.headers["content-type"]) } : {}),
          ...(req.headers["accept"] ? { accept: String(req.headers["accept"]) } : {}),
        },
        body: req.method !== "GET" && req.method !== "HEAD" ? body : undefined,
      });
      const respBytes = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, {
        "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
        "content-security-policy": csp,
        "permissions-policy": permissions,
      });
      res.end(respBytes);
    } catch {
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end("Bad gateway");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    url: `http://127.0.0.1:${port}/__e2e__/index.html`,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
