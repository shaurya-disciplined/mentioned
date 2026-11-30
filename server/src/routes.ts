import { apiError, ERROR_STATUS, parseTaskRequest, tasks, type TaskName } from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import type { Context, Hono } from "hono";
import { bodyCap, readCappedBody } from "./http/body";
import { logTask } from "./log";
import type { Runtime } from "./runtime";
import { handleTask, REQUEST_BUDGET_MS, type HandlerResult } from "./tasks/run";

function boundSignal(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(REQUEST_BUDGET_MS)]);
}

function send(c: Context, runtime: Runtime, name: string, started: number, bytes: number, result: HandlerResult): Response {
  const status = result.ok ? 200 : ERROR_STATUS[result.error.code];
  logTask({
    task: name,
    bytes,
    ms: Math.max(0, runtime.now() - started),
    status,
    ...(result.ok && result.inTokens + result.outTokens > 0
      ? { inTokens: result.inTokens, outTokens: result.outTokens }
      : {}),
  });
  if (!result.ok) {
    const response = c.json({ error: result.error }, status);
    if (result.error.code === "ai_busy" && result.error.retryAfterSeconds !== undefined) {
      response.headers.set("retry-after", String(result.error.retryAfterSeconds));
    }
    return response;
  }
  return c.json(result.data, 200);
}

async function limited(runtime: Runtime, ip: string | null): Promise<HandlerResult | null> {
  if (!ip) return { ok: false, error: apiError("ai_busy") };
  const taken = await runtime.limits.take(ip, runtime.config.rateLimitPerMinute, runtime.now());
  if (taken.ok) return null;
  if ("unreadable" in taken) return { ok: false, error: apiError("ai_busy") };
  return { ok: false, error: apiError("ai_busy", taken.retryAfterSeconds) };
}

async function handleRoute(c: Context, runtime: Runtime, name: TaskName): Promise<Response> {
  const started = runtime.now();
  try {
    const ip = runtime.clientIp(c);
    const scoped: Runtime = { ...runtime, ip };
    if (name === "status") {
      const blocked = await limited(runtime, ip);
      if (blocked) return send(c, runtime, name, started, 0, blocked);
      const declared = c.req.header("content-length");
      if (typeof declared === "string") {
        if (!/^\d+$/.test(declared)) {
          return send(c, runtime, name, started, 0, { ok: false, error: apiError("invalid_request") });
        }
        if (Number(declared) > 0) {
          return send(c, runtime, name, started, 0, { ok: false, error: apiError("too_large") });
        }
      }
      return send(c, runtime, name, started, 0, await handleTask(scoped, "status", undefined, boundSignal(c.req.raw.signal)));
    }
    const type = (c.req.header("content-type") ?? "").toLowerCase();
    if (!type.startsWith("application/json")) {
      const blocked = await limited(runtime, ip);
      if (blocked) return send(c, runtime, name, started, 0, blocked);
      return send(c, runtime, name, started, 0, { ok: false, error: apiError("invalid_request") });
    }
    const cap = bodyCap(name);
    const declared = c.req.header("content-length");
    if (typeof declared === "string" && /^\d+$/.test(declared) && Number(declared) > cap) {
      const blocked = await limited(runtime, ip);
      if (blocked) return send(c, runtime, name, started, 0, blocked);
      return send(c, runtime, name, started, Number(declared), { ok: false, error: apiError("too_large") });
    }
    const body = await readCappedBody(c.req.raw, cap);
    if (!body.ok) {
      const blocked = await limited(runtime, ip);
      if (blocked) return send(c, runtime, name, started, 0, blocked);
      return send(c, runtime, name, started, 0, { ok: false, error: apiError(body.code) });
    }
    let json: unknown;
    try {
      json = body.text.length === 0 ? undefined : (JSON.parse(body.text) as unknown);
    } catch {
      const blocked = await limited(runtime, ip);
      if (blocked) return send(c, runtime, name, started, body.bytes, blocked);
      return send(c, runtime, name, started, body.bytes, { ok: false, error: apiError("invalid_request") });
    }
    const parsed = parseTaskRequest(name, json);
    if (name === "safetyScreen" && parsed.ok && crisisKeywords((parsed.data as { text: string }).text)) {
      return send(c, runtime, name, started, body.bytes, {
        ok: true,
        data: { crisis: true },
        inTokens: 0,
        outTokens: 0,
      });
    }
    const blocked = await limited(runtime, ip);
    if (blocked) return send(c, runtime, name, started, body.bytes, blocked);
    if (!parsed.ok) return send(c, runtime, name, started, body.bytes, { ok: false, error: apiError(parsed.issue) });
    return send(c, runtime, name, started, body.bytes, await handleTask(scoped, name, parsed.data, boundSignal(c.req.raw.signal)));
  } catch {
    console.error("unhandled");
    return send(c, runtime, name, started, 0, { ok: false, error: apiError("ai_busy") });
  }
}

export function mountTasks(app: Hono, runtime: Runtime): void {
  for (const name of Object.keys(tasks) as TaskName[]) {
    const task = tasks[name];
    app.on(task.method, task.path, (c) => handleRoute(c, runtime, name));
  }
}
