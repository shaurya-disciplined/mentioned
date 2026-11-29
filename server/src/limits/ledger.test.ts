import { describe, expect, it } from "vitest";
import { reserveOn, settleOn, takeOn, emptyLedger } from "./ledger";
import { createMemoryLimits } from "./store";

describe("spend ledger", () => {
  it("stops a second parallel reservation from crossing the cap", async () => {
    const limits = createMemoryLimits(Date.UTC(2026, 10, 29, 12));
    const now = Date.UTC(2026, 10, 29, 12);
    const [first, second] = await Promise.all([
      limits.reserve(0.000002, 0.000002, now),
      limits.reserve(0.000002, 0.000002, now),
    ]);
    const ok = [first, second].filter((item) => item.ok);
    expect(ok).toHaveLength(1);
    const denied = [first, second].find((item) => !item.ok);
    expect(denied && "retryAfterSeconds" in denied && denied.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("releases a reservation on settle and resets after the UTC day", () => {
    const now = Date.UTC(2026, 10, 29, 12);
    const reserved = reserveOn(emptyLedger(now), 0.5, 1, now);
    expect(reserved.result.ok).toBe(true);
    if (!reserved.result.ok) return;
    const settled = settleOn(reserved.ledger, reserved.result.id, 0.25, now);
    expect(settled.reserved).toBe(0);
    expect(settled.spent).toBe(250_000);
    const nextDay = settleOn(reserved.ledger, reserved.result.id, 0.25, now + 86_400_000);
    expect(nextDay.spent).toBe(0);
    expect(nextDay.reserved).toBe(0);
  });

  it("returns retryAfterSeconds when one address is over the window", () => {
    let ledger = emptyLedger(1_000);
    for (let index = 0; index < 2; index += 1) {
      const next = takeOn(ledger, "203.0.113.10", 2, 1_000 + index);
      ledger = next.ledger;
      expect(next.result.ok).toBe(true);
    }
    const blocked = takeOn(ledger, "203.0.113.10", 2, 1_500);
    expect(blocked.result.ok).toBe(false);
    if (blocked.result.ok) return;
    expect(blocked.result.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(takeOn(blocked.ledger, "203.0.113.11", 2, 1_500).result.ok).toBe(true);
  });
});
