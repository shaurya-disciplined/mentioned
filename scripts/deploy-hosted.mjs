import { spawnSync } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";

const root = path.resolve(import.meta.dirname, "..");
const pagesDir = path.join(root, "pages");
const wranglerJs = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");

const SECRET_NAMES = ["RAPIDROUTER_API_KEY", "SARVAM_API_KEY"];
const VAR_NAMES = [
  "AI_PROVIDER_BASE_URL",
  "AI_REASONING_PROVIDER",
  "DAILY_BUDGET_USD",
  "IP_DAILY_BUDGET_USD",
  "RATE_LIMIT_PER_MINUTE",
];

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

function configured(raw) {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  const folded = value.toLowerCase();
  if (PLACEHOLDERS.has(folded)) return undefined;
  if (/^replace[-_ ]?me\b/i.test(value)) return undefined;
  if (/^your[-_ ]/i.test(value)) return undefined;
  return value;
}

const { values } = parseArgs({
  options: {
    confirm: { type: "boolean", default: false },
    "pages-project": { type: "string", default: process.env.CF_PAGES_PROJECT || "mentioned-web" },
    branch: { type: "string", default: process.env.CF_PAGES_BRANCH || "" },
  },
  strict: true,
});

const pagesProject = values["pages-project"].trim() || "mentioned-web";
const branch = values.branch.trim();

const secretsToSync = SECRET_NAMES.filter((name) => configured(process.env[name]) !== undefined);
const varsToApply = VAR_NAMES.filter((name) => configured(process.env[name]) !== undefined);

const steps = [
  "1. Build web bundle (web/dist) and Worker bundle (server/dist/worker.js) via `npm run build`.",
  varsToApply.length > 0
    ? `2. Deploy API Worker (\`wrangler.jsonc\`, \`keep_vars: true\`) with environment variables: ${varsToApply.join(", ")}.`
    : "2. Deploy API Worker (`wrangler.jsonc`, `keep_vars: true` preserves dashboard variables and falls back to server defaults).",
  secretsToSync.length > 0
    ? `3. Sync Worker secrets from environment after Worker deploy (values hidden): ${secretsToSync.join(", ")}.`
    : "3. Keep existing Wrangler Worker secrets after Worker deploy (no secret env vars set in current environment).",
  `4. Deploy Cloudflare Pages web build (../web/dist + pages/functions) to project "${pagesProject}"${branch ? ` (branch "${branch}")` : ""}.`,
  `   One-time setup if project "${pagesProject}" does not exist yet: npx wrangler pages project create ${pagesProject} --production-branch main`,
];

console.log("Mentioned hosted deploy plan:");
for (const line of steps) {
  console.log(`  ${line}`);
}

if (!values.confirm) {
  console.error("");
  console.error("Refusing to deploy without --confirm.");
  console.error("Usage: node scripts/deploy-hosted.mjs --confirm [--pages-project <name>] [--branch <branch>]");
  process.exit(2);
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    stdio: options.input !== undefined ? ["pipe", "inherit", "inherit"] : "inherit",
    ...(options.input !== undefined ? { input: options.input } : {}),
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function runNpm(args) {
  const npmExec = process.env.npm_execpath;
  if (npmExec) {
    runCommand(process.execPath, [npmExec, ...args]);
    return;
  }
  const result = spawnSync("npm", args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function runWrangler(args, options = {}) {
  runCommand(process.execPath, [wranglerJs, ...args], options);
}

runNpm(["run", "build"]);

const deployArgs = ["deploy", "--config", "wrangler.jsonc"];
for (const name of varsToApply) {
  const value = configured(process.env[name]);
  if (!value) continue;
  deployArgs.push("--var", `${name}:${value}`);
}
console.log("Deploying API Worker...");
runWrangler(deployArgs);

for (const name of secretsToSync) {
  const value = configured(process.env[name]);
  if (!value) continue;
  console.log(`Syncing Worker secret ${name} via Wrangler stdin...`);
  runWrangler(["secret", "put", name, "--config", "wrangler.jsonc"], { input: `${value}\n` });
}

const pagesArgs = ["pages", "deploy", "../web/dist", "--project-name", pagesProject];
if (branch) {
  pagesArgs.push("--branch", branch);
}
console.log(`Deploying Cloudflare Pages project "${pagesProject}"...`);
runWrangler(pagesArgs, { cwd: pagesDir });

console.log("Hosted deploy complete.");
