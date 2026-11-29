import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const marker = "mentioned-test-stub-7f3a9c";
const indexJs = readFileSync(path.join(root, "server", "dist", "index.js"), "utf8");
const workerJs = readFileSync(path.join(root, "server", "dist", "worker.js"), "utf8");
const testServer = readFileSync(path.join(root, "server", "dist", "test-server.js"), "utf8");
const dockerfile = readFileSync(path.join(root, "Dockerfile"), "utf8");

if (indexJs.includes(marker) || workerJs.includes(marker)) {
  console.error("The test stub marker is in a production bundle");
  process.exit(1);
}
if (!testServer.includes(marker)) {
  console.error("The test server bundle is missing the stub marker");
  process.exit(1);
}
if (dockerfile.includes("test-server")) {
  console.error("The Dockerfile copies the test server");
  process.exit(1);
}
