import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

function npm(args) {
  const npmExec = process.env.npm_execpath;
  const result = npmExec
    ? spawnSync(process.execPath, [npmExec, ...args], { cwd: root, stdio: "inherit" })
    : spawnSync("npm", args, {
        cwd: root,
        stdio: "inherit",
        shell: process.platform === "win32",
      });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

npm(["run", "typecheck"]);
npm(["run", "lint"]);
npm(["run", "test"]);
npm(["run", "build"]);
npm(["run", "ban"]);
