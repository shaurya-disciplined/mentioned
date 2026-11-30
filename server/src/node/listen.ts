import { serve, type ServerType } from "@hono/node-server";
import type { Hono } from "hono";

export function listen(app: Hono, port: number, startupLine?: string): ServerType {
  return serve(
    {
      fetch: app.fetch,
      hostname: "0.0.0.0",
      port,
    },
    (info) => {
      console.log(`mentioned listening on ${info.port}`);
      if (startupLine) console.log(startupLine);
    },
  );
}

export function attachShutdown(server: ServerType): void {
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    const timer = setTimeout(() => {
      process.exit(1);
    }, 10_000);
    timer.unref();
    server.close(() => {
      clearTimeout(timer);
      process.exit(0);
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
