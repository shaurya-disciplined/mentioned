import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

export function nodeClientIp(c: Context): string | null {
  try {
    const address = getConnInfo(c).remote.address;
    if (!address) return null;
    return address;
  } catch {
    return null;
  }
}
