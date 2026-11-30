import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, permissionsPolicy } from "./headers";

describe("security headers", () => {
  it("keeps Cloudflare Pages _headers aligned with server headers", () => {
    const file = path.resolve(import.meta.dirname, "../../web/public/_headers");
    const raw = readFileSync(file, "utf8");
    expect(raw).toContain(`Content-Security-Policy: ${contentSecurityPolicy}`);
    expect(raw).toContain(`Permissions-Policy: ${permissionsPolicy}`);
    expect(raw).toContain("X-Frame-Options: DENY");
    expect(raw).toContain("X-Content-Type-Options: nosniff");
    expect(raw).toContain("Referrer-Policy: no-referrer");
  });
});
