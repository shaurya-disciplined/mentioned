import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app";
import { loadLocalEnv } from "./node/env";
import { createStaticHost } from "./node/files";
import { attachShutdown, listen } from "./node/listen";
import { resolvePort } from "./node/port";
import { createNodeRuntime } from "./node/runtime";

const bundleDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(bundleDir, "../..");

loadLocalEnv(path.join(repoRoot, ".env"));

const port = resolvePort(process.env.PORT);
const app = createApp({
  staticHost: createStaticHost(path.join(repoRoot, "web", "dist")),
  runtime: createNodeRuntime(process.env),
});
const server = listen(app, port);
attachShutdown(server);
