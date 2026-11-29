import { apiError, ERROR_STATUS, healthBody, notFoundBody } from "@mentioned/core/contract";
import { Hono } from "hono";
import { readConfig } from "./config";
import { applySecurityHeaders } from "./headers";
import { createMemoryLimits } from "./limits/store";
import { createRuntime, type Runtime } from "./runtime";
import { mountTasks } from "./routes";
import { safeRelativePath } from "./safe-path";

export type Asset = {
  body: Uint8Array;
  type: string;
};

export type StaticHost = {
  indexHtml: Uint8Array;
  readAsset: (urlPath: string) => Promise<Asset | null>;
};

const HTML = "text/html; charset=utf-8";

function bodyBytes(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new ArrayBuffer(data.byteLength);
  new Uint8Array(copy).set(data);
  return new Uint8Array(copy);
}

export function createApp(options?: { staticHost?: StaticHost; runtime?: Runtime }): Hono {
  const runtime =
    options?.runtime ??
    createRuntime({
      config: readConfig({}, false),
      limits: createMemoryLimits(),
      clientIp: () => null,
    });
  const app = new Hono();

  app.use("*", async (c, next) => {
    try {
      await next();
    } finally {
      applySecurityHeaders(c.res.headers);
    }
  });

  app.onError((_err, c) => {
    console.error("unhandled");
    const response = c.json({ error: apiError("ai_busy") }, ERROR_STATUS.ai_busy);
    applySecurityHeaders(response.headers);
    return response;
  });

  app.get("/api/health", (c) => c.json(healthBody()));

  mountTasks(app, runtime);

  app.all("/api/*", (c) => c.json(notFoundBody(), 404));

  const staticHost = options?.staticHost;
  if (staticHost) {
    app.on(["GET", "HEAD"], "*", async (c) => {
      const pathname = new URL(c.req.url).pathname;
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        return c.json(notFoundBody(), 404);
      }
      const relative = safeRelativePath(pathname);
      if (relative === null) return c.text("Bad request", 400);
      if (relative === "" || relative === "index.html") {
        return c.body(bodyBytes(staticHost.indexHtml), 200, { "Content-Type": HTML });
      }
      const asset = await staticHost.readAsset(pathname);
      if (asset) {
        return c.body(bodyBytes(asset.body), 200, { "Content-Type": asset.type });
      }
      if (relative.includes(".")) return c.text("Not found", 404);
      return c.body(bodyBytes(staticHost.indexHtml), 200, { "Content-Type": HTML });
    });
  }

  app.notFound((c) => {
    if (c.req.path === "/api" || c.req.path.startsWith("/api/")) {
      return c.json(notFoundBody(), 404);
    }
    return c.text("Not found", 404);
  });

  return app;
}
