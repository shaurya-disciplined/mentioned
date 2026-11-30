import { readConfig } from "./config";
import { createDurableLimits, type LimitsNamespace } from "./limits/object";
import { createApp } from "./app";
import { createRuntime } from "./runtime";

export { Limits } from "./limits/object";

type WorkerEnv = {
  LIMITS?: LimitsNamespace;
  RAPIDROUTER_API_KEY?: string;
  AI_PROVIDER_BASE_URL?: string;
  AI_REASONING_PROVIDER?: string;
  HOSTED_API_URL?: string;
  SARVAM_API_KEY?: string;
  DAILY_BUDGET_USD?: string;
  IP_DAILY_BUDGET_USD?: string;
  RATE_LIMIT_PER_MINUTE?: string;
};

function platformIp(request: Request): string | null {
  const header = request.headers.get("cf-connecting-ip");
  if (header) {
    const value = header.trim();
    if (value.length > 0 && value.length <= 64 && !/[\s,]/.test(value)) return value;
  }
  const hostname = new URL(request.url).hostname.toLowerCase();
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") return "127.0.0.1";
  return null;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const config = readConfig(
      {
        RAPIDROUTER_API_KEY: env.RAPIDROUTER_API_KEY,
        AI_PROVIDER_BASE_URL: env.AI_PROVIDER_BASE_URL,
        AI_REASONING_PROVIDER: env.AI_REASONING_PROVIDER,
        HOSTED_API_URL: env.HOSTED_API_URL,
        SARVAM_API_KEY: env.SARVAM_API_KEY,
        DAILY_BUDGET_USD: env.DAILY_BUDGET_USD,
        IP_DAILY_BUDGET_USD: env.IP_DAILY_BUDGET_USD,
        RATE_LIMIT_PER_MINUTE: env.RATE_LIMIT_PER_MINUTE,
      },
      false,
    );
    const app = createApp({
      runtime: createRuntime({
        config,
        limits: createDurableLimits(env.LIMITS),
        clientIp: () => platformIp(request),
      }),
    });
    return await app.fetch(request);
  },
};
