import { describe, expect, it } from "vitest";
import { healthBody, notFoundBody, PRODUCT_NAME, TAGLINE } from "./index";

describe("contract", () => {
  it("names the product", () => {
    expect(PRODUCT_NAME).toBe("Mentioned");
    expect(TAGLINE).toBe("Just mention it.");
  });

  it("returns the health body", () => {
    expect(healthBody()).toEqual({ ok: true });
  });

  it("returns the API not-found body", () => {
    expect(notFoundBody()).toEqual({ error: "not_found" });
  });
});
