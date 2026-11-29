import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");

function runTsc(project) {
  const result = spawnSync(process.execPath, [tsc, "-p", project, "--pretty", "false"], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function hasTypeScript(dir) {
  if (!existsSync(dir)) return false;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) continue;
    for (const name of readdirSync(current)) {
      if (name === "node_modules" || name === "dist") continue;
      const abs = path.join(current, name);
      const info = statSync(abs);
      if (info.isDirectory()) stack.push(abs);
      else if (name.endsWith(".ts") || name.endsWith(".tsx")) return true;
    }
  }
  return false;
}

for (const project of ["core", "server", "web", "tsconfig.scripts.json"]) {
  runTsc(project);
}

if (hasTypeScript(path.join(root, "data"))) {
  runTsc("tsconfig.data.json");
}
