import type { Context } from "hono";
import type { AppConfig } from "./config";
import { secondsUntilUtcMidnight } from "./limits/ledger";
import type { LimitStore } from "./limits/store";
import { estimateCallUsd, listCostUsd } from "./provider/prices";
import { completeChat, UpstreamError, type CompleteArgs, type Completion } from "./provider/rapid";

export type Completer = (args: CompleteArgs) => Promise<Completion>;

export type Runtime = {
  config: AppConfig;
  limits: LimitStore;
  fetchImpl: typeof fetch;
  completer: Completer;
  now: () => number;
  clientIp: (c: Context) => string | null;
  /** The caller's IP for the request in flight; null when unknown. Set by the routes. */
  ip?: string | null;
};

export function createRuntime(input: {
  config: AppConfig;
  limits: LimitStore;
  fetchImpl?: typeof fetch;
  completer?: Completer;
  now?: () => number;
  clientIp: (c: Context) => string | null;
}): Runtime {
  return {
    config: input.config,
    limits: input.limits,
    // Workers reject the platform fetch when it is called as a method of another object.
    fetchImpl: input.fetchImpl ?? ((resource, init) => fetch(resource, init)),
    completer: input.completer ?? completeChat,
    now: input.now ?? Date.now,
    clientIp: input.clientIp,
  };
}

export type AskOk = {
  ok: true;
  text: string;
  truncated: boolean;
  inTokens: number;
  outTokens: number;
};

export type AskFail = { ok: false; retryAfterSeconds?: number; aborted?: boolean };

export async function askModels(
  runtime: Runtime,
  models: readonly string[],
  call: {
    backup: boolean;
    system: string;
    user: string;
    audio?: { data: string; format: "wav" | "mp3" };
    maxTokens: number;
    audioSeconds: number;
    timeoutMs: number;
    signal: AbortSignal;
  },
): Promise<AskOk | AskFail> {
  if (runtime.config.mode !== "direct" || !runtime.config.apiKey) return { ok: false };
  if (runtime.config.budgetUsd <= 0) {
    return { ok: false, retryAfterSeconds: secondsUntilUtcMidnight(runtime.now()) };
  }
  const list = call.backup ? models.slice(0, 2) : models.slice(0, 1);
  for (let index = 0; index < list.length; index += 1) {
    const model = list[index];
    if (!model) return { ok: false };
    const estimate = estimateCallUsd(
      model,
      call.system.length + call.user.length,
      call.maxTokens,
      call.audioSeconds,
    );
    let reserved: Awaited<ReturnType<LimitStore["reserve"]>>;
    try {
      reserved = await runtime.limits.reserve(estimate, runtime.config.budgetUsd, runtime.now(), {
        ip: runtime.ip ?? null,
        budgetUsd: runtime.config.ipBudgetUsd,
      });
    } catch {
      return { ok: false };
    }
    if (!reserved.ok) {
      if ("unreadable" in reserved) return { ok: false };
      return { ok: false, retryAfterSeconds: reserved.retryAfterSeconds };
    }
    if (call.signal.aborted) {
      try {
        await runtime.limits.settle(reserved.id, 0, runtime.now());
      } catch {
        return { ok: false, aborted: true };
      }
      return { ok: false, aborted: true };
    }
    const signal = AbortSignal.any([call.signal, AbortSignal.timeout(call.timeoutMs)]);
    try {
      const completion = await runtime.completer({
        baseUrl: runtime.config.baseUrl,
        apiKey: runtime.config.apiKey,
        model,
        system: call.system,
        user: call.user,
        ...(call.audio ? { audio: call.audio } : {}),
        maxTokens: call.maxTokens,
        signal,
        fetchImpl: runtime.fetchImpl,
      });
      const cost = completion.costUsd ?? listCostUsd(model, completion.inTokens, completion.outTokens);
      try {
        await runtime.limits.settle(reserved.id, cost, runtime.now());
      } catch {
        // The reservation stays so a failed settle cannot free the budget.
      }
      return {
        ok: true,
        text: completion.text,
        truncated: completion.truncated,
        inTokens: completion.inTokens,
        outTokens: completion.outTokens,
      };
    } catch (error) {
      const upstream = error instanceof UpstreamError ? error : new UpstreamError(null);
      const hadUsage = upstream.costUsd !== undefined || upstream.inTokens > 0 || upstream.outTokens > 0;
      const cost = hadUsage ? (upstream.costUsd ?? listCostUsd(model, upstream.inTokens, upstream.outTokens)) : estimate;
      try {
        await runtime.limits.settle(reserved.id, cost, runtime.now());
      } catch {
        return { ok: false };
      }
      if (call.signal.aborted) return { ok: false, aborted: true };
      if (index === list.length - 1) return { ok: false };
    }
  }
  return { ok: false };
}
