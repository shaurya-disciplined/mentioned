import { describe, expect, it } from "vitest";
import { resolvePort } from "./port";

describe("resolvePort", () => {
  it("defaults when unset or empty", () => {
    expect(resolvePort(undefined)).toBe(3000);
    expect(resolvePort("")).toBe(3000);
    expect(resolvePort("   ")).toBe(3000);
  });

  it("accepts a numeric port and rejects anything else", () => {
    expect(resolvePort("3000")).toBe(3000);
    expect(resolvePort(" 8080 ")).toBe(8080);
    expect(() => resolvePort("0")).toThrow(/PORT/);
    expect(() => resolvePort("65536")).toThrow(/PORT/);
    expect(() => resolvePort("abc")).toThrow(/PORT/);
    expect(() => resolvePort("-1")).toThrow(/PORT/);
  });
});
