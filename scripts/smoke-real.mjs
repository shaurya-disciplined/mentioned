import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["server/src/node/smoke.ts"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: "server/dist/smoke.js",
  legalComments: "none",
  plugins: [
    {
      name: "ts-from-js",
      setup(build) {
        build.onResolve({ filter: /\.js$/ }, (args) => {
          if (!args.path.startsWith(".")) return null;
          const candidate = path.resolve(path.dirname(args.importer), args.path.slice(0, -3) + ".ts");
          if (!existsSync(candidate)) return null;
          return { path: candidate };
        });
      },
    },
  ],
});

const result = spawnSync(process.execPath, ["server/dist/smoke.js"], { cwd: root, stdio: "inherit" });
process.exit(result.status ?? 1);
