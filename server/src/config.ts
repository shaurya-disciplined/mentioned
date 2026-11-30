export const DEFAULT_DAILY_BUDGET_USD = 1;
export const DEFAULT_IP_BUDGET_SHARE = 0.1;
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 60;
export const MAX_RATE_LIMIT_PER_MINUTE = 600;
export const DEFAULT_PROVIDER_BASE = "https://rapidrouter.ai/api/v1";

export const SPEECH_GATE_MODEL = "google/gemini-3.5-flash-lite";
export const LIVE_STT_MODEL = "google/gemini-3.8-flash";
export const FULL_STT_MODEL = "google/gemini-3.8-flash";
export const VISIT_MODEL = "google/gemini-3.8-flash";
export const HAIKU_MODEL = "anthropic/claude-haiku-5-5";
export const DEEPSEEK_MODEL = "deepinfra/deepseek-ai/deepseek-v4.1-flash";

const PLACEHOLDERS = new Set([
  "replace-me",
  "changeme",
  "change-me",
  "placeholder",
  "your-api-key",
  "your-key",
  "todo",
  "xxx",
  "redacted",
  "example",
  "none",
  "null",
  "undefined",
]);

export type EnvLike = Record<string, string | undefined>;

export type ReasoningChoice = "table" | "haiku" | "deepseek";

export type AppConfig = {
  mode: "direct" | "relay" | "off";
  apiKey?: string;
  baseUrl: string;
  reasoning: ReasoningChoice;
  primaryModel: string;
  backupModel: string;
  hosted?: URL;
  voiceKey?: string;
  budgetUsd: number;
  /** Most one client IP may spend per UTC day; never above the global budget. */
  ipBudgetUsd: number;
  rateLimitPerMinute: number;
};

export function configuredValue(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (value === "") return undefined;
  const folded = value.toLowerCase();
  if (PLACEHOLDERS.has(folded)) return undefined;
  if (/^replace[-_ ]?me\b/i.test(value)) return undefined;
  if (/^your[-_ ]/i.test(value)) return undefined;
  return value;
}

function placeholderHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return host === "example.invalid" || host === "example.com" || host === "example.org" || host.endsWith(".example");
}

export function parseHttpUrl(raw: string | undefined, allowHttpLocalhost: boolean): URL | undefined {
  const value = configuredValue(raw);
  if (!value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.username !== "" || url.password !== "") return undefined;
  if (placeholderHost(url.hostname)) return undefined;
  if (url.protocol === "https:") return url;
  if (!allowHttpLocalhost || url.protocol !== "http:") return undefined;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return url;
  return undefined;
}

function parseBudget(raw: string | undefined): number {
  const value = configuredValue(raw);
  if (value === undefined) return DEFAULT_DAILY_BUDGET_USD;
  if (!/^\d+(\.\d+)?$/.test(value)) return DEFAULT_DAILY_BUDGET_USD;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return DEFAULT_DAILY_BUDGET_USD;
  return amount;
}

function parseIpBudget(raw: string | undefined, budgetUsd: number): number {
  const share = budgetUsd * DEFAULT_IP_BUDGET_SHARE;
  const value = configuredValue(raw);
  if (value === undefined) return share;
  if (!/^\d+(\.\d+)?$/.test(value)) return share;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return share;
  return Math.min(amount, budgetUsd);
}

function parseRate(raw: string | undefined): number {
  const value = configuredValue(raw);
  if (value === undefined) return DEFAULT_RATE_LIMIT_PER_MINUTE;
  if (!/^\d+$/.test(value)) return DEFAULT_RATE_LIMIT_PER_MINUTE;
  const rate = Number(value);
  if (!Number.isInteger(rate) || rate < 1) return DEFAULT_RATE_LIMIT_PER_MINUTE;
  return Math.min(rate, MAX_RATE_LIMIT_PER_MINUTE);
}

export function reasoningChoice(raw: string | undefined): ReasoningChoice {
  const value = configuredValue(raw)?.toLowerCase();
  if (!value) return "table";
  if (value === "deepseek" || value === DEEPSEEK_MODEL.toLowerCase()) return "deepseek";
  if (value === "haiku" || value === HAIKU_MODEL.toLowerCase()) return "haiku";
  return "haiku";
}

/** The calls someone waits on in a row after a visit (visitChecklist runs often during one, so it stays on the cheaper model). Haiku's hidden reasoning makes each of them 8 to 12 seconds. */
const VISIT_TASKS = new Set(["visitPrepare", "visitCatch", "visitAfter"]);

/** Empty provider: DeepSeek first for tell and mind, Gemini first for visits, Haiku first for the rest. */
export function modelsForTask(choice: ReasoningChoice, task: string): { primary: string; backup: string } {
  const interview = task === "tellTurn" || task === "mindTurn";
  if (choice === "deepseek" || (choice === "table" && interview)) {
    return { primary: DEEPSEEK_MODEL, backup: HAIKU_MODEL };
  }
  if (choice === "table" && VISIT_TASKS.has(task)) return { primary: VISIT_MODEL, backup: HAIKU_MODEL };
  return { primary: HAIKU_MODEL, backup: DEEPSEEK_MODEL };
}

export function readConfig(env: EnvLike, allowRelay: boolean): AppConfig {
  const apiKey = configuredValue(env.RAPIDROUTER_API_KEY);
  const base = parseHttpUrl(env.AI_PROVIDER_BASE_URL, true) ?? new URL(DEFAULT_PROVIDER_BASE);
  const hosted = allowRelay ? parseHttpUrl(env.HOSTED_API_URL, true) : undefined;
  const reasoning = reasoningChoice(env.AI_REASONING_PROVIDER);
  const models = modelsForTask(reasoning, "visitCatch");
  const voiceKey = configuredValue(env.SARVAM_API_KEY);
  const budgetUsd = parseBudget(env.DAILY_BUDGET_USD);
  let mode: AppConfig["mode"] = "off";
  if (apiKey) mode = "direct";
  else if (hosted) mode = "relay";
  return {
    mode,
    ...(apiKey ? { apiKey } : {}),
    baseUrl: base.toString().replace(/\/$/, ""),
    reasoning,
    primaryModel: models.primary,
    backupModel: models.backup,
    ...(hosted ? { hosted } : {}),
    ...(voiceKey ? { voiceKey } : {}),
    budgetUsd,
    ipBudgetUsd: parseIpBudget(env.IP_DAILY_BUDGET_USD, budgetUsd),
    rateLimitPerMinute: parseRate(env.RATE_LIMIT_PER_MINUTE),
  };
}
