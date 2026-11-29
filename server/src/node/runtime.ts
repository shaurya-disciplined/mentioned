import { readConfig, type EnvLike } from "../config";
import { createMemoryLimits } from "../limits/store";
import { createRuntime, type Runtime } from "../runtime";
import { nodeClientIp } from "./ip";

export function createNodeRuntime(env: EnvLike): Runtime {
  return createRuntime({
    config: readConfig(env, true),
    limits: createMemoryLimits(),
    clientIp: nodeClientIp,
  });
}
