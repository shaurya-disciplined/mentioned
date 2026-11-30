import { readFileSync } from "node:fs";

export const KNOWN_ENV_KEYS = [
  "RAPIDROUTER_API_KEY",
  "AI_PROVIDER_BASE_URL",
  "AI_REASONING_PROVIDER",
  "HOSTED_API_URL",
  "SARVAM_API_KEY",
  "DAILY_BUDGET_USD",
  "IP_DAILY_BUDGET_USD",
  "RATE_LIMIT_PER_MINUTE",
  "PORT",
] as const;

export function parseEnv(text: string): Map<string, string> {
  const parsed = new Map<string, string>();
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const stripped = line.startsWith("export ") ? line.slice("export ".length).trim() : line;
    const eq = stripped.indexOf("=");
    if (eq <= 0) continue;
    const key = stripped.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = stripped.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    parsed.set(key, value);
  }
  return parsed;
}

function blank(value: string | undefined): boolean {
  return value !== undefined && value.trim() === "";
}

export function applyEnv(target: Record<string, string | undefined>, parsed: Map<string, string>): void {
  for (const key of KNOWN_ENV_KEYS) {
    if (blank(target[key])) delete target[key];
  }
  for (const [key, value] of parsed) {
    if (value.trim() === "") {
      if (blank(target[key])) delete target[key];
      continue;
    }
    const current = target[key];
    if (current === undefined || current.trim() === "") target[key] = value;
  }
}

export function loadLocalEnv(filePath: string, target: Record<string, string | undefined> = process.env): void {
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code === "ENOENT") return;
    console.error("Could not read the environment file");
    throw new Error("Could not read the environment file", { cause: error });
  }
  applyEnv(target, parseEnv(text));
}
