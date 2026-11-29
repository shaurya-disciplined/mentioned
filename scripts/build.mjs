import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");

const tsFromJs = {
  name: "ts-from-js",
  setup(build) {
    build.onResolve({ filter: /\.js$/ }, (args) => {
      if (!args.path.startsWith(".")) return null;
      const candidate = path.resolve(path.dirname(args.importer), args.path.slice(0, -3) + ".ts");
      if (!existsSync(candidate)) return null;
      return { path: candidate };
    });
  },
};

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
  plugins: [tsFromJs],
});

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["server/src/worker.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  outfile: "server/dist/worker.js",
  legalComments: "none",
  plugins: [tsFromJs],
});

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["server/src/node/test-server.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: "server/dist/test-server.js",
  legalComments: "none",
  plugins: [tsFromJs],
});

run(process.execPath, ["scripts/assert-bundles.mjs"]);
