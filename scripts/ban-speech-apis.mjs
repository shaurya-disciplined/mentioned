import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

const excluded = new Set([
  "scripts/ban-speech-apis.mjs",
  "scripts/ban-speech-apis.test.ts",
  "AGENTS.md",
]);

export function findViolations(text) {
  const hits = [];
  if (/(?<![A-Za-z])SpeechRecognition/.test(text)) hits.push("SpeechRecognition");
  if (text.includes("webkitSpeechRecognition")) hits.push("webkitSpeechRecognition");
  if (text.includes("speechSynthesis")) hits.push("speechSynthesis");
  return hits;
}

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    const info = statSync(abs);
    if (info.isDirectory()) files.push(...walk(abs));
    else files.push(abs);
  }
  return files;
}

export function scanFiles(files) {
  const violations = [];
  for (const file of files) {
    const rel = file.rel.replaceAll("\\", "/");
    if (excluded.has(rel)) continue;
    const bytes = readFileSync(file.abs);
    if (bytes.includes(0)) continue;
    const hits = findViolations(bytes.toString("utf8"));
    if (hits.length > 0) violations.push({ file: rel, hits });
  }
  return violations;
}

export function scanListed(entries) {
  return entries.flatMap((entry) => {
    const rel = entry.rel.replaceAll("\\", "/");
    if (excluded.has(rel)) return [];
    const hits = findViolations(entry.text);
    return hits.length > 0 ? [{ file: rel, hits }] : [];
  });
}

function trackedFiles() {
  const output = execFileSync("git", ["ls-files", "-z", "-c", "-o", "--exclude-standard"], { cwd: root });
  return output
    .toString("utf8")
    .split("\0")
    .filter((rel) => rel !== "")
    .map((rel) => ({ rel, abs: path.join(root, rel) }));
}

export function bundleFiles(distDir, requireDist) {
  if (!existsSync(distDir)) {
    if (requireDist) {
      throw new Error("Built web bundle is missing. Run npm run build before the ban check.");
    }
    return [];
  }
  return walk(distDir).map((abs) => ({ rel: path.relative(root, abs), abs }));
}

export function scanTrackedTree(options) {
  const files = trackedFiles();
  if (options.requireDist) {
    files.push(...bundleFiles(path.join(root, "web", "dist"), true));
  }
  return scanFiles(files);
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(entry) === path.resolve(import.meta.filename);
}

if (isDirectRun()) {
  let violations;
  try {
    violations = scanTrackedTree({ requireDist: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ban check failed";
    console.error(message);
    process.exit(1);
  }
  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(`${violation.file}: ${violation.hits.join(", ")}`);
    }
    process.exit(1);
  }
}
