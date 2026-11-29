import { spawnSync } from "node:child_process";
import path from "node:path";
import esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function npm(args) {
  const npmExec = process.env.npm_execpath;
  if (npmExec) {
    run(process.execPath, [npmExec, ...args]);
    return;
  }
  const result = spawnSync("npm", args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

npm(["run", "build", "-w", "@mentioned/web"]);

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["server/src/index.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: "server/dist/index.js",
  legalComments: "none",
});
